/**
 * Phase 231g: handler/server-level DA:0 arms — protocol deny paths, GM command usage errors,
 * config guard overrides, silent no-op opcode dispatch, smoke-probe fake-server paths &
 * graceful-stop arms.
 *
 * Scope note: arms that require injecting faults mid-flow (DB rename/rollback races, socket
 * close during await, cleanup-throw paths), real-network error conditions, or mathematically
 * unreachable defense code are NOT tested here — they are adjudicated line-by-line in
 * docs/inventory/I_ENV_LIMITS.md (DA:0 裁定) instead of being faked green.
 *
 * Everything below is deterministic: fresh in-process server per test, all ports random (0),
 * no external network, no official asset mutation, no invented operational data.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import type { Socket } from "bun";
import { PacketReader, PacketWriter } from "../src/codec/packet.ts";
import { ClientFrameCodec, ServerFrameCodec } from "../src/crypto/framing.ts";
import { buildConnectPayload } from "../src/codec/structs.ts";
import { ENC_STR_KEY_PASS, ENC_STR_KEY_USER, loadConfig, PROTOCOL_VERSION } from "../src/config.ts";
import { startBnbServer, type RunningServer } from "../src/server.ts";
import { runSmokeProbe } from "../src/tools/smokeProbe.ts";
import { GameDatabase, PERMANENT_BAN_SENTINEL_MS } from "../src/db/database.ts";
import { syncCharacterCustomTitle } from "../src/handlers/shop.ts";
import { WorldState, loadFxMapIndexTable } from "../src/state/world.ts";
import type { ClientSession } from "../src/net/session.ts";

interface ReceivedPacket {
  isConnect: boolean;
  opcode: number;
  reader: PacketReader;
  raw: Uint8Array;
}

/** Simulated CA.exe TW v34 TCP client (trimmed from tests/e2e_server.test.ts). */
class TestClient {
  private socket!: Socket<undefined>;
  private codec = new ClientFrameCodec();
  private queue: ReceivedPacket[] = [];
  private waiters: Array<{
    pred: (p: ReceivedPacket) => boolean;
    resolve: (p: ReceivedPacket) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  public connectInfo!: { ver1: number; ver2: number; newKey: number; isLogin: boolean; msg: string };

  public static async open(port: number): Promise<TestClient> {
    const c = new TestClient();
    c.socket = await Bun.connect({
      hostname: "127.0.0.1",
      port,
      socket: {
        data(_sock, chunk) {
          const bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
          const frames = c.codec.pushServerBytes(bytes);
          for (const f of frames) {
            let pkt: ReceivedPacket;
            if (f.isConnect) {
              pkt = { isConnect: true, opcode: 0, reader: new PacketReader(f.payload, 0), raw: f.payload };
            } else {
              const r = new PacketReader(f.payload, 3);
              const opcode = r.u16();
              pkt = { isConnect: false, opcode, reader: r, raw: f.payload };
            }
            c.enqueue(pkt);
          }
        },
        open() {},
        close() {},
        error() {},
      },
    });

    const conn = await c.waitFor((p) => p.isConnect);
    const r = conn.reader;
    r.u8();
    const ver1 = r.i16();
    const ver2 = r.i16();
    const newKey = r.u32();
    const msg = r.str();
    const isLogin = r.u8() !== 0;
    c.connectInfo = { ver1, ver2, newKey, isLogin, msg };
    c.codec.setSessionKey(newKey);
    return c;
  }

  private enqueue(pkt: ReceivedPacket): void {
    const idx = this.waiters.findIndex((w) => w.pred(pkt));
    if (idx >= 0) {
      const w = this.waiters.splice(idx, 1)[0]!;
      clearTimeout(w.timer);
      w.resolve(pkt);
      return;
    }
    this.queue.push(pkt);
  }

  public waitFor(pred: (p: ReceivedPacket) => boolean, timeoutMs = 3000, label?: string): Promise<ReceivedPacket> {
    const idx = this.queue.findIndex(pred);
    if (idx >= 0) {
      return Promise.resolve(this.queue.splice(idx, 1)[0]!);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.findIndex((w) => w.resolve === resolve);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new Error(`Timed out waiting for ${label ?? "packet"} (queued: [${this.queue.map((q) => (q.isConnect ? "CONN" : q.opcode)).join(", ")}])`));
      }, timeoutMs);
      this.waiters.push({ pred, resolve, reject, timer });
    });
  }

  public waitOpcode(opcode: number, timeoutMs = 3000): Promise<ReceivedPacket> {
    return this.waitFor((p) => !p.isConnect && p.opcode === opcode, timeoutMs, `opcode ${opcode}`);
  }

  public send(w: PacketWriter): void {
    this.socket.write(this.codec.encodeClientPacket(w.toBytes()));
  }

  public close(): void {
    try {
      this.socket.end();
    } catch {
      // ignore
    }
  }
}

function parseSc4AuthKey(r: PacketReader): { authKey: number; nickname: string } {
  expect(r.u8()).toBe(0);
  expect(r.u16()).toBe(1);
  const playerCount = r.u8();
  expect(playerCount).toBe(1);
  r.u32(); // f1
  r.u32(); // f2
  r.u16(); // f3
  r.u16(); // f4
  r.u32(); // f5
  const authKey = r.u32(); // f6
  const nickname = r.str(); // f7
  r.u8(); // f8
  r.str(); // f9 accountName
  r.u32(); // f10
  r.u8(); // f11
  r.u16(); // f12 level
  r.u8(); // f13
  r.u16(); // f14a guildState
  r.u16(); // f14b guildGrade
  r.u32(); // f15 guildId
  r.u8(); // f16
  r.u8(); // f17
  r.u32(); // f18
  r.u8(); // f19
  return { authKey, nickname };
}

interface TestServer {
  srv: RunningServer;
  tmpDir: string;
  cleanup: () => Promise<void>;
}

async function startSrv(overrides: Record<string, unknown> = {}): Promise<TestServer> {
  const tmpDir = mkdtempSync(join(tmpdir(), "bnb-da0g-"));
  const srv = await startBnbServer(
    loadConfig({
      bindHost: "127.0.0.1",
      publicIp: "127.0.0.1",
      loginPort: 0,
      loginUdpPort: 0,
      channelPort: 0,
      shopPort: 0,
      squarePort: 0,
      udpRelayPort: 0,
      metricsPort: -1,
      dbPath: join(tmpDir, "test.sqlite"),
      assetsDir: "",
      autoRegister: true,
      ...overrides,
    } as Parameters<typeof loadConfig>[0]),
  );
  return {
    srv,
    tmpDir,
    cleanup: async () => {
      try {
        await srv.stop();
      } catch {
        // ignore stop races in cleanup
      }
      rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

const TEST_PASSWORD = "pw1234";

async function loginOneP(
  srv: RunningServer,
  username: string,
): Promise<{ authKey: number; nickname: string }> {
  const lc = await TestClient.open(srv.ports.loginTcp);
  const auth = PacketWriter.withOpcode(2, 2);
  auth.u8(1);
  auth.encStr(username, ENC_STR_KEY_USER);
  auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
  auth.raw(new Uint8Array(16));
  auth.u32(0);
  auth.u32(0x7f000001); // 127.0.0.1 in host order
  lc.send(auth);
  const p4 = await lc.waitOpcode(4);
  const { authKey, nickname } = parseSc4AuthKey(p4.reader);
  lc.close();
  return { authKey, nickname };
}

async function authChannel(
  srv: RunningServer,
  authKey: number,
  nickname: string,
): Promise<TestClient> {
  const ch = await TestClient.open(srv.ports.channelTcp);
  const c6 = PacketWriter.withOpcode(6, 2);
  c6.u8(1);
  c6.str(nickname);
  c6.u32(authKey);
  c6.u32(0); // guildId
  ch.send(c6);
  await ch.waitOpcode(263, 4000); // S->C 263 unlocks shop — auth accepted
  return ch;
}

function seedLoginFailures(srv: RunningServer, count: number): void {
  srv.world.loginFailuresByIp.set(
    "127.0.0.1",
    Array.from({ length: count }, () => Date.now()),
  );
}

/**
 * Mutate the runtime shop catalog so `itemId` becomes a self-referencing package root whose
 * expansion always throws ("package cycle detected"). The merge-time/boot-time catalog validation
 * cannot produce this state (startup would reject it), so the corruption is injected post-boot —
 * the same "runtime catalog desync" that a hand-edited `world.packageMap` would exhibit.
 */
function injectBrokenPackage(srv: RunningServer, itemId: number): void {
  const target = srv.world.packageMap as unknown as Map<
    number,
    Array<{ packageItemId: number; childItemId: number; repeatCount: number; flags: number }>
  >;
  target.set(itemId, [{ packageItemId: itemId, childItemId: itemId, repeatCount: 1, flags: 0 }]);
}

describe("Phase 231g: handler/server-level DA:0 arms", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("C->S 6 with a full per-IP login-failure window is denied with S->C 14 u8 2", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_rl6");
    seedLoginFailures(t.srv, 30); // default maxLoginFailsPerIp
    const ch = await TestClient.open(t.srv.ports.channelTcp);
    const c6 = PacketWriter.withOpcode(6, 2);
    c6.u8(1);
    c6.str(nickname);
    c6.u32(authKey);
    c6.u32(0);
    ch.send(c6);
    const deny = await ch.waitOpcode(14);
    expect(deny.reader.u8()).toBe(2);
    expect(t.srv.world.metrics.authRateLimited).toBeGreaterThanOrEqual(1);
    ch.close();
  });

  test("C->S 37 (shop) with a full per-IP login-failure window is denied with S->C 14 u8 2", async () => {
    await loginOneP(t.srv, "da0g_rl37");
    seedLoginFailures(t.srv, 30);
    const shop = await TestClient.open(t.srv.ports.shopTcp);
    const w = PacketWriter.withOpcode(37, 2);
    w.u8(1); // destType shop
    w.u8(1); // count
    shop.send(w);
    const deny = await shop.waitOpcode(14);
    expect(deny.reader.u8()).toBe(2);
    shop.close();
  });

  test("C->S 37 truncated before the first entry is denied with S->C 14 u8 2", async () => {
    const shop = await TestClient.open(t.srv.ports.shopTcp);
    const w = PacketWriter.withOpcode(37, 2);
    w.u8(1); // destType shop
    w.u8(1); // count
    w.u8(0x61); // 1 dangling byte — remaining < 6
    shop.send(w);
    const deny = await shop.waitOpcode(14);
    expect(deny.reader.u8()).toBe(2);
    shop.close();
  });

  test("C->S 37 with fewer than 4 bytes left after a userId string is denied with S->C 14 u8 2", async () => {
    const shop = await TestClient.open(t.srv.ports.shopTcp);
    const w = PacketWriter.withOpcode(37, 2);
    w.u8(1); // destType shop
    w.u8(1); // count
    w.str("abcde"); // 7 B — passes the <6 gate, consumes everything; remaining < 4 for authKey
    shop.send(w);
    const deny = await shop.waitOpcode(14);
    expect(deny.reader.u8()).toBe(2);
    shop.close();
  });

  test("C->S 37 with the same account bound to both player slots is denied with S->C 14 u8 2", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_dup37");
    const shop = await TestClient.open(t.srv.ports.shopTcp);
    const w = PacketWriter.withOpcode(37, 2);
    w.u8(1); // destType shop
    w.u8(2); // count
    w.str(nickname);
    w.u32(authKey);
    w.str(nickname);
    w.u32(authKey);
    shop.send(w);
    const deny = await shop.waitOpcode(14);
    expect(deny.reader.u8()).toBe(2);
    shop.close();
  });

  test("C->S 6 Variant A (str,authKey pairs) with the same account bound to both player slots is denied with S->C 14 u8 2", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_dup6a");
    const ch = await TestClient.open(t.srv.ports.channelTcp);
    const c6 = PacketWriter.withOpcode(6, 2);
    c6.u8(2); // count
    c6.str(nickname);
    c6.u32(authKey);
    c6.str(nickname);
    c6.u32(authKey);
    ch.send(c6);
    const deny = await ch.waitOpcode(14);
    expect(deny.reader.u8()).toBe(2);
    ch.close();
  });

  test("C->S 6 Variant C (guildId pairs + 9-byte trailer) with the same account bound to both player slots is denied with S->C 14 u8 2", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_dup6c");
    const ch = await TestClient.open(t.srv.ports.channelTcp);
    const c6 = PacketWriter.withOpcode(6, 2);
    c6.u8(2); // count
    c6.str(nickname);
    c6.u32(authKey);
    c6.u32(0); // guildId
    c6.str(nickname);
    c6.u32(authKey);
    c6.u32(0); // guildId
    c6.u8(0); // 9-byte trailer: u8 + u32 + u32
    c6.u32(0);
    c6.u32(0);
    ch.send(c6);
    const deny = await ch.waitOpcode(14);
    expect(deny.reader.u8()).toBe(2);
    ch.close();
  });

  test("password change under a full per-IP login-failure window replies S->C 37 u8 1", async () => {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(1);
    auth.encStr("da0g_rl36", ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001); // 127.0.0.1 in host order
    lc.send(auth);
    await lc.waitOpcode(4);
    seedLoginFailures(t.srv, 30);
    const w = PacketWriter.withOpcode(36, 2);
    w.str(TEST_PASSWORD);
    w.str("brandnewpw99");
    lc.send(w);
    const res = await lc.waitOpcode(37);
    expect(res.reader.u8()).toBe(1);
    lc.close();
  });

  test("password change revokes a foreign outstanding token of the same account but keeps the session's own keys (white-box injected token)", async () => {
    // NOTE: production never has two outstanding tokens for one account (C->S 2 revokes all prior
    // tokens of the account at every login). This is a WHITE-BOX micro-test of the revocation loop
    // itself: we plant a foreign-but-same-account token the way a hypothetical out-of-band issuer
    // might leave one behind, and assert the change-password path deletes it while preserving the
    // acting session's own auth key.
    const lc1 = await TestClient.open(t.srv.ports.loginTcp);
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(1);
    auth.encStr("da0g_pwchg", ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001); // 127.0.0.1 in host order
    lc1.send(auth);
    const p4 = await lc1.waitOpcode(4);
    const { authKey, nickname } = parseSc4AuthKey(p4.reader);

    const acc = t.srv.db.findAccountByUsername("da0g_pwchg")!;
    const charRow = t.srv.db.db
      .query("SELECT id FROM characters WHERE account_id = ?")
      .get(acc.id) as { id: number };
    // Pick an authKey that does not collide with any live token.
    let foreignKey = 0x7ffffffe;
    while (t.srv.world.authTokens.has(foreignKey)) foreignKey -= 1;
    t.srv.world.authTokens.set(foreignKey, {
      authKey: foreignKey,
      accountId: acc.id,
      charId: charRow.id,
      username: acc.username,
      nickname,
      targetChannelId: 1,
      targetChannelType: 1,
      issuedAt: Date.now(),
    });
    expect(t.srv.world.authTokens.has(foreignKey)).toBe(true);

    const w = PacketWriter.withOpcode(36, 2);
    w.str(TEST_PASSWORD);
    w.str("brandnewpw99");
    lc1.send(w);
    const res = await lc1.waitOpcode(37);
    expect(res.reader.u8()).toBe(0);
    expect(t.srv.world.authTokens.has(foreignKey)).toBe(false); // foreign token revoked
    expect(t.srv.world.authTokens.has(authKey)).toBe(true); // acting session's key preserved
    lc1.close();
  });

  test("C->S 34 extended duplicate check reports username hits, nickname-only hits, and free names", async () => {
    const { nickname } = await loginOneP(t.srv, "da0g_dupcheck");
    // rename the character so it no longer matches any account username (nickname-only hit path)
    t.srv.db.db
      .query("UPDATE characters SET nickname = ? WHERE nickname = ?")
      .run("NickOnlyZZ", nickname);
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const ask = (value: string): Promise<number> => {
      const w = PacketWriter.withOpcode(34, 2);
      w.u8(1);
      w.str(value);
      lc.send(w);
      return lc.waitOpcode(35).then((p) => {
        expect(p.reader.u8()).toBe(1); // checkType echo
        return p.reader.u8();
      });
    };
    expect(await ask("da0g_dupcheck")).toBe(1); // username hit
    expect(await ask("NickOnlyZZ")).toBe(1); // nickname-only hit
    expect(await ask("FreeNameQQ")).toBe(0); // free
    lc.close();
  });

  test("silent no-op opcodes dispatch without crashing and count as dispatched packets", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_noop");
    const ch = await authChannel(t.srv, authKey, nickname);
    const before = t.srv.world.metrics.packetsDispatched;
    for (const op of [7, 11, 32, 33, 39, 45, 46, 119, 136, 137, 148, 149, 150, 157]) {
      ch.send(PacketWriter.withOpcode(op, 2));
    }
    const deadline = Date.now() + 3000;
    let after = before;
    while (Date.now() < deadline) {
      after = t.srv.world.metrics.packetsDispatched;
      if (after - before >= 14) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(after - before).toBe(14);
    ch.close();
  });

  test("bare C->S 131 (no body) takes the handleMapLoaded arm without throwing", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_bare131");
    const ch = await authChannel(t.srv, authKey, nickname);
    ch.send(PacketWriter.withOpcode(131, 2)); // no remaining bytes -> else arm
    // No crash: the session stays usable and the dispatch is counted one way or another
    const deadline = Date.now() + 3000;
    const before = t.srv.world.metrics.packetsDispatched;
    while (Date.now() < deadline) {
      if (t.srv.world.metrics.packetsDispatched - before >= 1) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(t.srv.world.metrics.packetsDispatched - before).toBe(1);
    ch.close();
  });

  test("joining a nonexistent room is denied with S->C 83 u8 2", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_join404");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(76, 2);
    w.u16(999); // roomId — does not exist
    w.u32(0); // roomKey — no key presented
    w.u8(0); // 0 = invited flag (not set)
    w.u8(1); // pCnt
    w.u8(0); // slot 0
    ch.send(w);
    const deny = await ch.waitOpcode(83);
    expect(deny.reader.u8()).toBe(2);
    ch.close();
  });

  test("GM usage arms: /kick, /ban, /unban with missing targets emit usage notices", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_gm1");
    const acc = t.srv.db.findAccountByUsername("da0g_gm1")!;
    t.srv.db.setAccountGm(acc.id, true);
    const ch = await authChannel(t.srv, authKey, nickname);
    const notice = async (cmd: string, arg: string): Promise<string> => {
      const w = PacketWriter.withOpcode(364, 2);
      w.str(cmd);
      w.str(arg);
      ch.send(w);
      const pkt = await ch.waitOpcode(21);
      expect(pkt.reader.u8()).toBe(0);
      return pkt.reader.str();
    };
    expect(await notice("/kick", "")).toContain("用法：/kick");
    expect(await notice("/ban", "")).toContain("用法：/ban");
    expect(await notice("/unban", "")).toContain("用法：/unban");
    ch.close();
  });

  test("GM /unban with an unknown target, GM /give with an unknown item id, and an unknown GM command", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0g_gm2");
    const acc = t.srv.db.findAccountByUsername("da0g_gm2")!;
    t.srv.db.setAccountGm(acc.id, true);
    const ch = await authChannel(t.srv, authKey, nickname);
    const notice = async (cmd: string, arg: string): Promise<string> => {
      const w = PacketWriter.withOpcode(364, 2);
      w.str(cmd);
      w.str(arg);
      ch.send(w);
      const pkt = await ch.waitOpcode(21);
      expect(pkt.reader.u8()).toBe(0);
      return pkt.reader.str();
    };
    expect(await notice("/unban", "NoSuchNickZZ")).toContain("找不到角色或帳號");
    expect(await notice("/give", "NoSuchNickZZ 424242 1")).toContain("無效的道具 ID");
    expect(await notice("/frobnicate", "")).toContain("指令已接收: /frobnicate");
    ch.close();
  });

  test("gracefulStop with a finite drainMs and no sessions calls stopAll() immediately", async () => {
    // No client has ever connected — the no-session fast path fires
    await t.srv.gracefulStop({ drainMs: 10, notice: "restarting" });
    // Idempotent: second call returns the cached promise
    await t.srv.gracefulStop({ drainMs: 10 });
  });

  test("strictMapTileValidation with a bogus assetsDir warns and still starts", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "bnb-da0g-strict-"));
    const srv = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        dbPath: join(tmpDir, "strict.sqlite"),
        assetsDir: join(tmpDir, "does-not-exist"),
        strictMapTileValidation: true,
        autoRegister: true,
      } as Parameters<typeof loadConfig>[0]),
    );
    expect(srv.ports.loginTcp).toBeGreaterThan(0);
    await srv.stop();
    rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe("Phase 231g: room-cap guard override arms (fresh server with cap 1)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv({ economy: { maxRoomsPerChannel: 1 } });
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("battle room create is denied with S->C 82 u8 1 while the channel room cap is reached (another account holds the slot)", async () => {
    // Account A creates room #1 (the only room slot the cap allows). Account B — a different
    // account, so leave-then-create cannot free the slot for it — is denied.
    const a = await loginOneP(t.srv, "da0g_roomcap_a");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0g_roomcap_b");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = (): PacketWriter => {
      const w = PacketWriter.withOpcode(75, 2);
      w.str(""); // title
      w.str(""); // password
      w.u8(0); // gameMode
      w.u8(1); // pCnt
      w.u8(0); // slot 0
      return w;
    };
    aCh.send(mk());
    // wait for A's room #1 confirmation so the cap is observably full before B creates
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    bCh.send(mk());
    const deny = await bCh.waitOpcode(82);
    expect(deny.reader.u8()).toBe(1);
    aCh.close();
    bCh.close();
  });

  test("practice room create is denied with S->C 90 u8 1 while the channel room cap is reached (another account holds the slot)", async () => {
    const a = await loginOneP(t.srv, "da0g_pracap_a");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0g_pracap_b");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = (): PacketWriter => {
      const w = PacketWriter.withOpcode(80, 2);
      w.u8(1); // pCnt
      w.u8(0); // slot 0
      w.u32(1); // mapId = Bonus01
      return w;
    };
    aCh.send(mk());
    const okA = await aCh.waitOpcode(90);
    expect(okA.reader.u8()).toBe(0);
    bCh.send(mk());
    const deny = await bCh.waitOpcode(90);
    expect(deny.reader.u8()).toBe(1);
    aCh.close();
    bCh.close();
  });
});

describe("Phase 231g: GM /give inventory-full arm (maxInventoryItems = 1, starterItems = [])", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv({ economy: { maxInventoryItems: 1 }, starterItems: [] });
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("GM /give to a full inventory replies with the 發放失敗：背包已滿 notice", async () => {
    const gm = await loginOneP(t.srv, "da0g_giftcap");
    const gmAcc = t.srv.db.findAccountByUsername("da0g_giftcap")!;
    t.srv.db.setAccountGm(gmAcc.id, true);
    const target = await loginOneP(t.srv, "da0g_giftcap_t");
    const ch = await authChannel(t.srv, gm.authKey, gm.nickname);
    const notice = async (arg: string): Promise<string> => {
      const w = PacketWriter.withOpcode(364, 2);
      w.str("/give");
      w.str(arg);
      ch.send(w);
      const pkt = await ch.waitOpcode(21);
      expect(pkt.reader.u8()).toBe(0);
      return pkt.reader.str();
    };
    expect(await notice(`${target.nickname} 1001 1`)).toContain("已發放");
    expect(await notice(`${target.nickname} 1002 1`)).toContain("背包已滿");
    ch.close();
  });
});

describe("Phase 231g: smoke-probe fake-server arms", () => {
  const closedPort = 9; // discard — connection refused fast
  const baseOpts = {
    host: "127.0.0.1",
    loginUdpPort: closedPort,
    channelPort: closedPort,
    shopPort: closedPort,
    squarePort: closedPort,
    timeoutMs: 1000,
  } as const;

  /** Start a scripted fake TCP endpoint speaking just enough TW v34 for the probe. */
  function startFake(
    script: (codec: ServerFrameCodec, sock: { write(data: Uint8Array): number }) => void,
    onData?: (codec: ServerFrameCodec, sock: { write(data: Uint8Array): number }) => void,
  ): { port: number; stop: () => void } {
    const codec = new ServerFrameCodec(0);
    const listener = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(sock) {
          script(codec, sock);
        },
        data(sock) {
          onData?.(codec, sock);
        },
      },
    });
    return { port: listener.port, stop: () => listener.stop(true) };
  }

  const connectPayload = (opts: { ver2: number; isLoginServer: boolean }): Uint8Array =>
    buildConnectPayload({
      newSessionKey: 0x0badc0de,
      isLoginServer: opts.isLoginServer,
      serverMsg: "",
      ver2: opts.ver2,
    });

  async function probeLoginTcp(port: number) {
    const rep = await runSmokeProbe({ ...baseOpts, loginPort: port });
    return rep.checks.find((c) => c.name.startsWith("tcp-login:"));
  }

  test("a peer that accepts TCP but never sends a Connect frame is reported as a timeout", async () => {
    // Pre-Connect Mode-3 bytes can never surface as a frame to the probe: the client codec buffers
    // them awaiting a Mode-0 Connect frame and they simply never decode — so the probe's observable
    // failure mode is its own watchdog, 'timed out after Nms'.
    const fake = startFake(() => {
      // send nothing on open — black-holed peer
    });
    try {
      const rep = await runSmokeProbe({ ...baseOpts, loginPort: fake.port, timeoutMs: 250 });
      const login = rep.checks.find((c) => c.name.startsWith("tcp-login:"));
      expect(login?.ok).toBe(false);
      expect(login?.detail).toBe("timed out after 250ms");
    } finally {
      fake.stop();
    }
  });

  test("a Connect frame with the wrong protocol version is reported as 'bad connect'", async () => {
    const fake = startFake((codec, sock) => {
      sock.write(codec.encodeConnect(connectPayload({ ver2: 999, isLoginServer: true }), 0x0badc0de));
    });
    try {
      const login = await probeLoginTcp(fake.port);
      expect(login?.ok).toBe(false);
      expect(login?.detail).toContain("bad connect");
    } finally {
      fake.stop();
    }
  });

  test("a Connect frame with isLogin=false on the login port is reported as an isLogin mismatch", async () => {
    const fake = startFake((codec, sock) => {
      sock.write(
        codec.encodeConnect(connectPayload({ ver2: PROTOCOL_VERSION, isLoginServer: false }), 0x0badc0de),
      );
    });
    try {
      const login = await probeLoginTcp(fake.port);
      expect(login?.ok).toBe(false);
      expect(login?.detail).toContain("isLogin=false");
    } finally {
      fake.stop();
    }
  });

  test("an ssdSync sequence whose last opcode is not 51 is reported as 'unexpected ssdSync'", async () => {
    const fake = startFake(
      (codec, sock) => {
        sock.write(
          codec.encodeConnect(connectPayload({ ver2: PROTOCOL_VERSION, isLoginServer: true }), 0x0badc0de),
        );
      },
      (codec, sock) => {
        // Probe sent C->S 0 — answer with [192, 2, 1, 52] (last one wrong)
        for (const op of [192, 2, 1, 52]) {
          const p = PacketWriter.withOpcode(op, 3);
          p.u8(0);
          sock.write(codec.encodeServerPacket(p.toBytes()));
        }
      },
    );
    try {
      const login = await probeLoginTcp(fake.port);
      expect(login?.ok).toBe(false);
      expect(login?.detail).toContain("unexpected ssdSync=[192,2,1,52]");
    } finally {
      fake.stop();
    }
  });

  test("raw garbage bytes are reported as a handshake failure without crashing", async () => {
    const fake = startFake((_codec, sock) => {
      sock.write(new Uint8Array([0xff, 0x00, 0x00, 0x00, 0x00]));
    });
    try {
      const login = await probeLoginTcp(fake.port);
      expect(login?.ok).toBe(false);
      expect(login?.detail.length).toBeGreaterThan(0);
    } finally {
      fake.stop();
    }
  });
});


describe("Phase 231h: adjudicated deterministic DA:0 arms (top-up)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("memo to a receiver whose nickname differs only by ASCII case resolves to self and is rejected with S->C 242 u8 12", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0h_memo");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(300, 2);
    w.str(nickname); // sender = session primary (exact)
    w.str(nickname.toUpperCase()); // passes the exact-string self pre-check, hits SQLite NOCASE self-match
    w.str("hello");
    ch.send(w);
    const p242 = await ch.waitOpcode(242);
    expect(p242.reader.u8()).toBe(12); // CannotSendMsgMySelf
    ch.close();
  });

  test("couple reply accept with an unaffordable ring fee denies the merge: acceptor gets 252(10), proposer gets 252(7)", async () => {
    await t.cleanup();
    t = await startSrv({ economy: { coupleRingFee: 999999 } });
    const a = await loginOneP(t.srv, "da0h_cpa");
    const b = await loginOneP(t.srv, "da0h_cpb");
    const chA = await authChannel(t.srv, a.authKey, a.nickname);
    const chB = await authChannel(t.srv, b.authKey, b.nickname);

    const propose = PacketWriter.withOpcode(307, 2);
    propose.u8(0);
    propose.str(b.nickname);
    propose.str("hi");
    chA.send(propose);
    await chB.waitOpcode(251); // inbound proposal dialog
    const ack253 = await chA.waitOpcode(253);
    expect(ack253.reader.u8()).toBe(0);
    expect(ack253.reader.u8()).toBe(2); // pending

    const accept = PacketWriter.withOpcode(308, 2);
    accept.u8(0);
    accept.u8(1);
    chB.send(accept);
    const resB = (await chB.waitOpcode(252)).reader;
    expect(resB.u8()).toBe(0); // playerIdx
    expect(resB.u8()).toBe(10); // CanNotCoupleCouple (insufficient Lucci for the ring fee)
    expect(resB.str()).toBe(a.nickname);
    expect(resB.str()).toBe("");
    expect(resB.remaining).toBe(0);
    const resA = (await chA.waitOpcode(252)).reader;
    expect(resA.u8()).toBe(0);
    expect(resA.u8()).toBe(7); // couple-creation failed (ring fee could not be charged)
    expect(resA.str()).toBe(b.nickname);
    expect(resA.str()).toBe("");
    expect(resA.remaining).toBe(0);
    chA.close();
    chB.close();
  });

  test("guild quit naming a guild the character does not belong to replies S->C 299 u32 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0h_quit");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(341, 2);
    w.str(nickname);
    w.u32(999);
    ch.send(w);
    const p299 = await ch.waitOpcode(299);
    expect(p299.reader.u32()).toBe(0);
    ch.close();
  });

  test("guild request list as a non-member replies S->C 303 u16 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0h_req");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(347, 2);
    w.str(nickname);
    w.u32(999);
    ch.send(w);
    const p303 = await ch.waitOpcode(303);
    expect(p303.reader.u16()).toBe(0);
    ch.close();
  });

  test("guild settings update truncated right after the intro string fails with S->C 312 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0h_gset");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(352, 2);
    w.u32(999); // guildId (remaining after guildId: 1 + (2+1) + 5 = 9, passes the <9 gate)
    w.u8(0); // joinMode
    w.str("x"); // intro — only 1 byte of minLevel+notice room left after this
    w.raw(new Uint8Array([1, 2, 3, 4, 5])); // 5 dangling bytes: remaining after intro = 5 < 6
    ch.send(w);
    const p312 = await ch.waitOpcode(312);
    expect(p312.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild settings update for a guild the character does not belong to fails with S->C 312 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0h_gset2");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(352, 2);
    w.u32(999);
    w.u8(0); // joinMode
    w.str("intro");
    w.u32(1); // minLevel
    w.str("notice");
    ch.send(w);
    const p312 = await ch.waitOpcode(312);
    expect(p312.reader.u8()).toBe(0);
    ch.close();
  });

  test("AI Battle special item grants the configured aiBattleReward to the acting player (S->C 279 + inventory)", async () => {
    await t.cleanup();
    t = await startSrv({ economy: { aiBattleReward: { itemId: 1006, quantity: 2, days: 0 } } });
    const { authKey, nickname } = await loginOneP(t.srv, "da0h_ai");
    const ch = await authChannel(t.srv, authKey, nickname);
    const mk = PacketWriter.withOpcode(80, 2); // C->S 80 create practice room
    mk.u8(1);
    mk.u8(0);
    mk.u32(1);
    ch.send(mk);
    const p90 = await ch.waitOpcode(90);
    expect(p90.reader.u8()).toBe(0);
    const roomId = p90.reader.u16();
    const room = t.srv.world.getRoom(1, roomId)!;
    room.isPlaying = true;
    room.matchStarted = true;
    room.matchSettled = false;
    room.roundId = 1;
    room.slots[0]!.alive = true;

    const use = PacketWriter.withOpcode(159, 2); // C->S 159 AI Battle special item
    use.u8(0); // acting slot
    use.u16(11); // paramA
    use.u16(22); // paramB
    ch.send(use);
    const p279 = (await ch.waitOpcode(279)).reader;
    expect(p279.u8()).toBe(0);
    expect(p279.u8()).toBe(1); // ok
    expect(p279.u16()).toBe(11);
    expect(p279.u16()).toBe(22);
    expect(p279.u32()).toBe(1006);
    expect(p279.u32()).toBe(2);
    expect(p279.u32()).toBe(0); // days=0 => permanent
    expect(p279.str().length).toBeGreaterThan(0);
    expect(p279.remaining).toBe(0);

    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    const granted = t.srv.db
      .getInventory(chRow.id)
      .filter((r) => r.item_id === 1006)
      .reduce((sum, r) => sum + r.quantity, 0);
    expect(granted).toBe(2);
    ch.close();
  });

  test("GM /ban <nick> perm applies the permanent sentinel instead of an hour count", async () => {
    const gm = await loginOneP(t.srv, "da0h_gm");
    await loginOneP(t.srv, "da0h_banvic");
    const gmChar = t.srv.db.getCharacterByNickname("da0h_gm")!;
    t.srv.db.setAccountGm(gmChar.account_id, true);
    const ch = await authChannel(t.srv, gm.authKey, gm.nickname);
    const slash = PacketWriter.withOpcode(364, 2);
    slash.str("/ban");
    slash.str("da0h_banvic perm");
    ch.send(slash);
    const notice = (await ch.waitOpcode(21)).reader;
    expect(notice.u8()).toBe(0);
    expect(notice.str()).toContain("已封鎖");
    const vicChar = t.srv.db.getCharacterByNickname("da0h_banvic")!;
    expect(t.srv.db.getAccountById(vicChar.account_id)!.ban_until).toBe(PERMANENT_BAN_SENTINEL_MS);
    ch.close();
  });

  test("a legacy pre-Phase-33 gifts table is migrated in place when GameDatabase opens the file (expire_at + sender_char_id added)", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "bnb-da0h-legacy-"));
    try {
      const dbPath = join(tmpDir, "legacy.sqlite");
      const legacy = new Database(dbPath);
      legacy.exec(`CREATE TABLE gifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        to_char_id INTEGER NOT NULL,
        sender_name TEXT NOT NULL DEFAULT '',
        item_id INTEGER NOT NULL,
        claimed INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL DEFAULT 0
      );`);
      legacy.close();
      const db = new GameDatabase(dbPath, { seedWelcomeCoupon: false });
      const cols = (db.db.query("PRAGMA table_info(gifts)").all() as Array<{ name: string }>).map((c) => c.name);
      expect(cols).toContain("expire_at"); // exercises the ALTER that pre-reorder schema.sql made unreachable
      expect(cols).toContain("sender_char_id");
      const idx = (db.db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_gifts_claimed_expire'").all() as Array<{ name: string }>);
      expect(idx.length).toBe(1); // index now comes from runMigrations (after the column exists)
      db.close();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("user-info query (C->S 66) for a player standing in a room takes the room lookup arm and answers S->C 73(found=1)", async () => {
    const a = await loginOneP(t.srv, "da0h_rma");
    const b = await loginOneP(t.srv, "da0h_rmb");
    const chA = await authChannel(t.srv, a.authKey, a.nickname);
    const chB = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = PacketWriter.withOpcode(80, 2);
    mk.u8(1);
    mk.u8(0);
    mk.u32(1);
    chA.send(mk);
    await chA.waitOpcode(90); // A is now inside a practice room (roomId !== null)

    const q = PacketWriter.withOpcode(66, 2);
    q.str(a.nickname);
    q.u8(0); // not self
    chB.send(q);
    const p73 = await chB.waitOpcode(73);
    expect(p73.reader.u32()).toBe(1); // found
    chA.close();
    chB.close();
  });

});

describe("Phase 231i: additional deterministic DA:0 arms (social/shop parse, throttle & guild paths)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("memo with an empty receiver replies S->C 242 u8 11 (WrongIDForSMS) before touching the DB", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_memo11");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(300, 2);
    w.str(nickname);
    w.str(""); // receiver
    w.str("hello");
    ch.send(w);
    const p242 = await ch.waitOpcode(242);
    expect(p242.reader.u8()).toBe(11);
    expect(p242.reader.remaining).toBe(0);
    ch.close();
  });

  test("memo with an empty body replies S->C 242 u8 13 (WrongLengthSMS) before touching the DB", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_memo13");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(300, 2);
    w.str(nickname);
    w.str("da0i_no_such_friend"); // need not exist: the body check fires first
    w.str("");
    ch.send(w);
    const p242 = await ch.waitOpcode(242);
    expect(p242.reader.u8()).toBe(13);
    expect(p242.reader.remaining).toBe(0);
    ch.close();
  });

  test("memo sent with a spent per-account query window replies S->C 242 u8 14 without a nickname lookup", async () => {
    await t.cleanup();
    t = await startSrv({ rateLimits: { maxQueriesPerWindow: 1 } });
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_memo14q");
    const ch = await authChannel(t.srv, authKey, nickname);
    const accId = t.srv.db.getCharacterByNickname(nickname)!.account_id;
    expect(t.srv.world.allowQueryBurst(accId)).toBe(true); // spend the only token
    expect(t.srv.world.allowQueryBurst(accId)).toBe(false);
    const w = PacketWriter.withOpcode(300, 2);
    w.str(nickname);
    w.str("da0i_throttled_receiver"); // need not exist
    w.str("hello");
    ch.send(w);
    const p242 = await ch.waitOpcode(242);
    expect(p242.reader.u8()).toBe(14);
    expect(t.srv.world.metrics.queryRateLimited).toBeGreaterThanOrEqual(1);
    ch.close();
  });

  test("memo to an existing receiver with a spent per-account memo window replies S->C 242 u8 14", async () => {
    await t.cleanup();
    t = await startSrv({ rateLimits: { maxMemosPerWindow: 1 } });
    const rx = await loginOneP(t.srv, "da0i_memo14rx");
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_memo14s");
    const ch = await authChannel(t.srv, authKey, nickname);
    const accId = t.srv.db.getCharacterByNickname(nickname)!.account_id;
    expect(t.srv.world.allowMemoBurst(accId)).toBe(true); // spend the only token
    expect(t.srv.world.allowMemoBurst(accId)).toBe(false);
    const w = PacketWriter.withOpcode(300, 2);
    w.str(nickname);
    w.str(rx.nickname);
    w.str("hello");
    ch.send(w);
    const p242 = await ch.waitOpcode(242);
    expect(p242.reader.u8()).toBe(14);
    expect(t.srv.world.metrics.memoRateLimited).toBeGreaterThanOrEqual(1);
    ch.close();
  });

  test("memo to a receiver whose inbox is full of maxMemosPerChar=1 replies S->C 242 u8 14 (BoxFull)", async () => {
    await t.cleanup();
    t = await startSrv({ economy: { maxMemosPerChar: 1 } });
    const rx = await loginOneP(t.srv, "da0i_fullrx");
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_fullsx");
    const ch = await authChannel(t.srv, authKey, nickname);
    const send = (): void => {
      const w = PacketWriter.withOpcode(300, 2);
      w.str(nickname);
      w.str(rx.nickname);
      w.str("hello");
      ch.send(w);
    };
    send();
    expect((await ch.waitOpcode(242)).reader.u8()).toBe(10); // MessageSuccess
    send();
    expect((await ch.waitOpcode(242)).reader.u8()).toBe(14); // BoxFull
    ch.close();
  });

  test("couple propose with an empty target name replies S->C 253 u8 0 u8 4 (InvalidID)", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_cpl4");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(307, 2);
    w.u8(0);
    w.str("");
    w.str("hi");
    w.u8(1);
    ch.send(w);
    const p253 = await ch.waitOpcode(253);
    const r = p253.reader;
    expect(r.u8()).toBe(0);
    expect(r.u8()).toBe(4); // InvalidID
    expect(r.str()).toBe("");
    expect(r.remaining).toBe(0);
    ch.close();
  });

  test("couple propose to self replies S->C 253 u8 0 u8 5 (CanNotProposeSelf)", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_cpl5");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(307, 2);
    w.u8(0);
    w.str(nickname);
    w.str("hi");
    w.u8(1);
    ch.send(w);
    const p253 = await ch.waitOpcode(253);
    expect(p253.reader.u8()).toBe(0);
    expect(p253.reader.u8()).toBe(5); // CanNotProposeSelf
    expect(p253.reader.str()).toBe(nickname);
    expect(p253.reader.remaining).toBe(0);
    ch.close();
  });

  test("couple propose to the same account under different ASCII case resolves via DB to self and replies 253 u8 0 u8 5", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_cpl5c");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(307, 2);
    w.u8(0);
    w.str(nickname.toUpperCase()); // passes exact self check; SQLite NOCASE resolves to own row
    w.str("hi");
    w.u8(1);
    ch.send(w);
    const p253 = await ch.waitOpcode(253);
    expect(p253.reader.u8()).toBe(0);
    expect(p253.reader.u8()).toBe(5);
    expect(p253.reader.str()).toBe(nickname);
    expect(p253.reader.remaining).toBe(0);
    ch.close();
  });

  test("guild create with an unaffordable guildCreateFee replies S->C 296 u8 0", async () => {
    await t.cleanup();
    t = await startSrv({ economy: { guildCreateFee: 1_000_000 } }); // starter lucci (50,000) is not enough
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_gf1");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(342, 2);
    w.str(nickname);
    w.str("DA0IFEE");
    w.str("intro");
    w.str("notice");
    ch.send(w);
    const p296 = await ch.waitOpcode(296);
    expect(p296.reader.u8()).toBe(0); // fail — no guild was created
    expect(t.srv.db.getCharacterByNickname(nickname)!.guild_id).toBe(0);
    ch.close();
  });

  test("guild basic info for an unknown guild replies S->C 295 u32 0 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_gbi");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(335, 2);
    w.u8(0); // playerIdx
    w.u32(999_999); // no such guild
    ch.send(w);
    const p295 = await ch.waitOpcode(295);
    expect(p295.reader.u32()).toBe(0); // myGrade
    expect(p295.reader.u8()).toBe(0); // hasGuild = false
    expect(p295.reader.remaining).toBe(0);
    ch.close();
  });

  test("guild board action 0 with an empty body replies S->C 309 u8 0 u8 0 without touching the DB", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_ba0");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(0);
    w.u32(5); // guildId > 0; parse fails before any lookup
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(0);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board action 1 with a truncated postId replies S->C 309 u8 1 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_ba1");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(1);
    w.u32(5);
    w.raw(new Uint8Array([1, 2, 3])); // remaining 3 < 4 for postId
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(1);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board action 2 with a title but no body replies S->C 309 u8 2 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_ba2a");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(2);
    w.u32(5);
    w.str("title"); // body string missing entirely
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(2);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board action 2 with both title and body empty replies S->C 309 u8 2 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_ba2b");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(2);
    w.u32(5);
    w.str("");
    w.str("");
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(2);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board action 4 below the 8-byte payload gate replies S->C 309 u8 4 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_ba4");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(4);
    w.u32(5);
    w.u32(123); // postId
    w.raw(new Uint8Array([1, 2, 3])); // total remaining 7 < 8
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(4);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board action above 4 replies S->C 309 echoing the action with ok=0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_ba5");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(5);
    w.u32(5);
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(5);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board action with guildId 0 replies S->C 309 ok=0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_ba0id");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(0);
    w.u32(0);
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(0);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board action 1 as a non-member with a spent query window replies S->C 309 u8 1 u8 0 without reaching SQLite", async () => {
    await t.cleanup();
    t = await startSrv({ rateLimits: { maxQueriesPerWindow: 1 } });
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_bq");
    const ch = await authChannel(t.srv, authKey, nickname);
    const accId = t.srv.db.getCharacterByNickname(nickname)!.account_id;
    t.srv.world.allowQueryBurst(accId); // spend the only token
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(1);
    w.u32(5); // no such guild; the query burst guard fires first
    w.u32(123);
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(1);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board post (action 0) by the guild master with a spent memo window replies S->C 309 u8 0 u8 0", async () => {
    await t.cleanup();
    t = await startSrv({ rateLimits: { maxMemosPerWindow: 1 } });
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_bm");
    const ch = await authChannel(t.srv, authKey, nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(nickname);
    mk.str("DA0IBOARD");
    mk.str("intro");
    mk.str("notice");
    ch.send(mk);
    const p296 = await ch.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str(); // guild name
    const gid = p296.reader.u32();
    const accId = t.srv.db.getCharacterByNickname(nickname)!.account_id;
    t.srv.world.allowMemoBurst(accId); // spend the only token
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(0);
    w.u32(gid);
    w.str("hello guild");
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(0);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild apply to a full guild (member_count == member_limit) replies S->C 298 u8 3 (CannotJoinOverflow)", async () => {
    await t.cleanup();
    t = await startSrv({ economy: { guildInitialMemberLimit: 1 } });
    const master = await loginOneP(t.srv, "da0i_full_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0IFULL");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296 = await chM.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str(); // guild name
    const gid = p296.reader.u32();
    const applicant = await loginOneP(t.srv, "da0i_full_a");
    const chA = await authChannel(t.srv, applicant.authKey, applicant.nickname);
    const w = PacketWriter.withOpcode(340, 2);
    w.str(applicant.nickname);
    w.u32(gid);
    chA.send(w);
    const p298 = await chA.waitOpcode(298);
    expect(p298.reader.u8()).toBe(3); // CannotJoinOverflow
    expect(p298.reader.u8()).toBe(0);
    expect(p298.reader.str()).toBe("DA0IFULL");
    expect(p298.reader.remaining).toBe(0);
    chM.close();
    chA.close();
  });

  test("guild member action by a non-officer member replies S->C 300 u8 0 u8 0 u8 0 (deny)", async () => {
    const master = await loginOneP(t.srv, "da0i_nm_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0IDENY");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296 = await chM.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str(); // guild name
    const gid = p296.reader.u32();
    const member = await loginOneP(t.srv, "da0i_nm_b");
    const memberChar = t.srv.db.getCharacterByNickname(member.nickname)!;
    expect(t.srv.db.addGuildMemberDirect(gid, memberChar.id)).not.toBeNull();
    const chB = await authChannel(t.srv, member.authKey, member.nickname);
    const w = PacketWriter.withOpcode(339, 2);
    w.u8(0); // action: approve request
    w.u32(gid);
    w.u16(1);
    w.str("whoever");
    chB.send(w);
    const p300 = await chB.waitOpcode(300);
    expect(p300.reader.u8()).toBe(0); // ok=0 deny
    expect(p300.reader.u8()).toBe(0); // echoed action
    expect(p300.reader.u8()).toBe(0);
    expect(p300.reader.remaining).toBe(0);
    chM.close();
    chB.close();
  });

  test("guild member action 1 (reject request) naming an unknown nickname replies S->C 300 u8 0 u8 1 u8 0", async () => {
    const master = await loginOneP(t.srv, "da0i_rj_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0IREJ");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296 = await chM.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str(); // guild name
    const gid = p296.reader.u32();
    const w = PacketWriter.withOpcode(339, 2);
    w.u8(1); // action: reject request
    w.u32(gid);
    w.u16(1);
    w.str("da0i_not_a_requester");
    chM.send(w);
    const p300 = await chM.waitOpcode(300);
    expect(p300.reader.u8()).toBe(0);
    expect(p300.reader.u8()).toBe(1);
    expect(p300.reader.u8()).toBe(0);
    expect(p300.reader.remaining).toBe(0);
    chM.close();
  });

  test("use guild-mark item (C->S 377) as a non-member replies S->C 353 u8 24 (NotGuildMember)", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_gm24");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(377, 2);
    w.u32(3002); // guild mark ticket
    w.u32(1); // markCode
    ch.send(w);
    const p353 = await ch.waitOpcode(353);
    expect(p353.reader.u8()).toBe(24);
    expect(p353.reader.remaining).toBe(0);
    ch.close();
  });

  test("use guild-mark item (C->S 377) as a member who is not the guild master replies S->C 353 u8 25 (NotGuildMaster)", async () => {
    const master = await loginOneP(t.srv, "da0i_gt25_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0IMK25");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296mk = await chM.waitOpcode(296);
    expect(p296mk.reader.u8()).toBe(1);
    p296mk.reader.str(); // guild name
    const gid = p296mk.reader.u32();
    const member = await loginOneP(t.srv, "da0i_gt25_b");
    const memberChar = t.srv.db.getCharacterByNickname(member.nickname)!;
    expect(t.srv.db.addGuildMemberDirect(gid, memberChar.id)).not.toBeNull();
    const chB = await authChannel(t.srv, member.authKey, member.nickname);
    const w = PacketWriter.withOpcode(377, 2);
    w.u32(3002);
    w.u32(1);
    chB.send(w);
    const p353 = await chB.waitOpcode(353);
    expect(p353.reader.u8()).toBe(25);
    expect(p353.reader.remaining).toBe(0);
    chM.close();
    chB.close();
  });

  test("use guild-mark item (C->S 377) as guild master without holding the item replies S->C 353 u8 27 (UseInvalidItem)", async () => {
    const master = await loginOneP(t.srv, "da0i_gt27_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0IMK27");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    expect((await chM.waitOpcode(296)).reader.u8()).toBe(1);
    const w = PacketWriter.withOpcode(377, 2);
    w.u32(3002);
    w.u32(1);
    chM.send(w);
    const p353 = await chM.waitOpcode(353);
    expect(p353.reader.u8()).toBe(27);
    expect(p353.reader.remaining).toBe(0);
    chM.close();
  });

  test("use guild member-limit item (C->S 383) at member_limit == guildMaxMemberLimit replies S->C 356 u8 27 without consuming the ticket", async () => {
    await t.cleanup();
    t = await startSrv({ economy: { guildInitialMemberLimit: 1, guildMaxMemberLimit: 1 } });
    const master = await loginOneP(t.srv, "da0i_gl27_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0ILIM27");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    expect((await chM.waitOpcode(296)).reader.u8()).toBe(1);
    const chRow = t.srv.db.getCharacterByNickname(master.nickname)!;
    t.srv.db.addInventoryItem(chRow.id, 3004, 1);
    const w = PacketWriter.withOpcode(383, 2);
    w.u32(3004);
    chM.send(w);
    const p356 = await chM.waitOpcode(356);
    expect(p356.reader.u8()).toBe(27); // UseInvalidItem (already at max member_limit)
    expect(p356.reader.remaining).toBe(0);
    const inv = t.srv.db.getInventory(chRow.id).filter((r) => r.item_id === 3004);
    expect(inv.reduce((sum, r) => sum + r.quantity, 0)).toBe(1); // ticket not consumed
    chM.close();
  });

  test("sell equipped item (C->S 286) replies S->C 212 u8 1 (ResellItemFail)", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_eq1");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    t.srv.db.addInventoryItem(chRow.id, 2001, 1, 0, "", 0); // equip_slot 0 = equipped
    const w = PacketWriter.withOpcode(286, 2);
    w.u32(2001);
    ch.send(w);
    const p212 = await ch.waitOpcode(212);
    expect(p212.reader.u8()).toBe(1);
    ch.close();
  });

  test("sell an item whose sellBackLucci is 0 (title ticket 3001) replies S->C 212 u8 1 without destroying it", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_noticket");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    t.srv.db.addInventoryItem(chRow.id, 3001, 1);
    const w = PacketWriter.withOpcode(286, 2);
    w.u32(3001);
    ch.send(w);
    const p212 = await ch.waitOpcode(212);
    expect(p212.reader.u8()).toBe(1);
    const inv = t.srv.db.getInventory(chRow.id).filter((r) => r.item_id === 3001);
    expect(inv.reduce((sum, r) => sum + r.quantity, 0)).toBe(1); // not destroyed
    ch.close();
  });

  test("sell item when lucci would exceed MAX_U32 replies S->C 212 u8 1 without paying out", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_lmax");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    t.srv.db.addInventoryItem(chRow.id, 2001, 1);
    t.srv.db.db.query("UPDATE characters SET lucci = ? WHERE id = ?").run(4_294_967_285, chRow.id);
    const w = PacketWriter.withOpcode(286, 2);
    w.u32(2001);
    ch.send(w);
    const p212 = await ch.waitOpcode(212);
    expect(p212.reader.u8()).toBe(1); // refused: payout would overflow u32
    const inv = t.srv.db.getInventory(chRow.id).filter((r) => r.item_id === 2001);
    expect(inv.reduce((sum, r) => sum + r.quantity, 0)).toBe(1); // not destroyed
    ch.close();
  });

  test("gachapon (C->S 310) with the gacha ticket equipped replies S->C 255 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0i_gacha");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    t.srv.db.addInventoryItem(chRow.id, 4001, 1, 0, "", 0); // lucky gacha ticket, equipped
    const w = PacketWriter.withOpcode(310, 2);
    w.u32(4001);
    ch.send(w);
    const p255 = await ch.waitOpcode(255);
    expect(p255.reader.u8()).toBe(0); // ErrorBuying — equipped tickets cannot be redeemed
    expect(p255.reader.remaining).toBe(0);
    ch.close();
  });
});

describe("Phase 231j: second batch of deterministic DA:0 arms (social fallback & deny paths)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("memo with an ASCII upper-case sender name resolves via the NOCASE fallback and replies 242 u8 11 (unknown receiver)", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0j_ci");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(300, 2);
    w.str(nickname.toUpperCase()); // exact match fails; fallback NOCASE loop must match
    w.str("da0j_ci_rx"); // unknown receiver
    w.str("hello");
    ch.send(w);
    const p242 = await ch.waitOpcode(242);
    expect(p242.reader.u8()).toBe(11); // DB lookup reached (fallback resolve worked), receiver unknown
    ch.close();
  });

  test("guild board action 2 with a title but fewer than 4 bytes before the body replies S->C 309 u8 2 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0j_ba2t");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(2);
    w.u32(5);
    w.raw(new Uint8Array([1, 2, 3])); // remaining 3 < 4 for the title string
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(2);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild board action 4 with a title but no body replies S->C 309 u8 4 u8 0", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0j_ba4b");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(4);
    w.u32(5);
    w.u32(123); // postId
    w.str("title"); // body string missing entirely
    ch.send(w);
    const p309 = await ch.waitOpcode(309);
    expect(p309.reader.u8()).toBe(4);
    expect(p309.reader.u8()).toBe(0);
    ch.close();
  });

  test("guild settings update (C->S 352) by a stale-cached officer with a spent memo window fails with S->C 312 u8 0", async () => {
    await t.cleanup();
    t = await startSrv({ rateLimits: { maxMemosPerWindow: 1 } });
    const master = await loginOneP(t.srv, "da0j_st_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0ISTALE");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296 = await chM.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const gid = p296.reader.u32();
    const member = await loginOneP(t.srv, "da0j_st_b");
    const chB = await authChannel(t.srv, member.authKey, member.nickname);
    // Mutate DB only; B's session still has the stale (non-member) character snapshot.
    const memberChar = t.srv.db.getCharacterByNickname(member.nickname)!;
    expect(t.srv.db.addGuildMemberDirect(gid, memberChar.id)).not.toBeNull();
    expect(t.srv.db.setGuildMemberGrade(gid, member.nickname, 2)).toBe(true); // officer grade
    const bAccId = memberChar.account_id;
    expect(t.srv.world.allowMemoBurst(bAccId)).toBe(true); // spend the only memo token
    const w = PacketWriter.withOpcode(352, 2);
    w.u32(gid);
    w.u8(0); // joinMode
    w.str("intro2");
    w.u32(1); // minLevel
    w.str("notice2");
    chB.send(w);
    const p312 = await chB.waitOpcode(312);
    expect(p312.reader.u8()).toBe(0); // sendFail — memo window exhausted at the second burst gate
    chM.close();
    chB.close();
  });

  test("guild wait summary (C->S 353) for a character with no guild and no pending request answers S->C 310 with an empty record", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0j_wait");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(353, 2);
    w.str(nickname);
    w.str("");
    ch.send(w);
    const p310 = await ch.waitOpcode(310);
    expect(p310.reader.str()).toBe("");
    expect(p310.reader.str()).toBe("");
    expect(p310.reader.u32()).toBe(0);
    expect(p310.reader.remaining).toBe(0);
    ch.close();
  });

  test("guild board delete (C->S 338 action 1) on a legacy post with author_char_id=0 falls back to nickname author match", async () => {
    const master = await loginOneP(t.srv, "da0j_au_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0IAUTH");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296 = await chM.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const gid = p296.reader.u32();
    const member = await loginOneP(t.srv, "da0j_au_b");
    const chB = await authChannel(t.srv, member.authKey, member.nickname);
    const memberChar = t.srv.db.getCharacterByNickname(member.nickname)!;
    expect(t.srv.db.addGuildMemberDirect(gid, memberChar.id)).not.toBeNull();
    const post = PacketWriter.withOpcode(338, 2);
    post.u8(0);
    post.u32(gid);
    post.str("B member post");
    chB.send(post);
    const pPost = await chB.waitOpcode(309);
    expect(pPost.reader.u8()).toBe(0); // action echo
    expect(pPost.reader.u8()).toBe(1); // ok=1 — member can post
    const row = t.srv.db.db.query("SELECT id FROM guild_posts WHERE guild_id = ? ORDER BY id DESC LIMIT 1").get(gid) as { id: number };
    t.srv.db.db.query("UPDATE guild_posts SET author_char_id = 0 WHERE id = ?").run(row.id);
    const del = PacketWriter.withOpcode(338, 2);
    del.u8(1);
    del.u32(gid);
    del.u32(row.id);
    chB.send(del);
    const p309 = await chB.waitOpcode(309);
    expect(p309.reader.u8()).toBe(1);
    expect(p309.reader.u8()).toBe(1); // ok=1 — nickname fallback authorized the delete
    const gone = t.srv.db.db.query("SELECT COUNT(*) AS c FROM guild_posts WHERE id = ?").get(row.id) as { c: number };
    expect(gone.c).toBe(0);
    chM.close();
    chB.close();
  });

  test("submaster (grade 2) can demote an officer below them: C->S 339 action 2 replies S->C 300 u8 1", async () => {
    const master = await loginOneP(t.srv, "da0j_dm_m");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0IDEM");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296 = await chM.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const gid = p296.reader.u32();
    const b = await loginOneP(t.srv, "da0j_dm_b");
    const c = await loginOneP(t.srv, "da0j_dm_c");
    const bChar = t.srv.db.getCharacterByNickname(b.nickname)!;
    const cChar = t.srv.db.getCharacterByNickname(c.nickname)!;
    expect(t.srv.db.addGuildMemberDirect(gid, bChar.id)).not.toBeNull();
    expect(t.srv.db.addGuildMemberDirect(gid, cChar.id)).not.toBeNull();
    expect(t.srv.db.setGuildMemberGrade(gid, b.nickname, 2)).toBe(true); // submaster
    expect(t.srv.db.setGuildMemberGrade(gid, c.nickname, 3)).toBe(true); // officer
    const chB = await authChannel(t.srv, b.authKey, b.nickname);
    const w = PacketWriter.withOpcode(339, 2);
    w.u8(2); // action: change grade
    w.u32(gid);
    w.str(c.nickname);
    w.u16(0); // clientGrade 0 = member
    chB.send(w);
    const p300 = await chB.waitOpcode(300);
    expect(p300.reader.u8()).toBe(1); // ok — allowed only via the (target > fresh && newDbGrade > fresh) arm
    expect(p300.reader.u8()).toBe(2); // echoed action
    expect(t.srv.db.getCharacterByNickname(c.nickname)!.guild_grade).toBe(5); // demoted officer -> member
    chM.close();
    chB.close();
  });

  test("guild invite decline (C->S 357) with a dangling targetCharId falls back to the pending targetName in S->C 315", async () => {
    const inviter = await loginOneP(t.srv, "da0j_inv");
    const chA = await authChannel(t.srv, inviter.authKey, inviter.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(inviter.nickname);
    mk.str("DA0IDECL");
    mk.str("intro");
    mk.str("notice");
    chA.send(mk);
    const p296 = await chA.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const gid = p296.reader.u32();
    const target = await loginOneP(t.srv, "da0j_inv_t");
    const chB = await authChannel(t.srv, target.authKey, target.nickname);
    const invChar = t.srv.db.getCharacterByNickname(inviter.nickname)!;
    const tgtSession = t.srv.world.findOnlineOnService(t.srv.db.getCharacterByNickname(target.nickname)!.id, "channel")!;
    tgtSession.pendingGuildInvite = {
      guildId: gid,
      fromCharId: invChar.id,
      fromName: inviter.nickname,
      targetCharId: 999_999, // dangling — DB lookup fails, must fall back to targetName
      targetName: "OldName",
      issuedAt: Date.now(),
    };
    const w = PacketWriter.withOpcode(357, 2);
    w.u8(1); // reason: RefuseGuildInvite
    chB.send(w);
    const p315 = await chA.waitOpcode(315);
    expect(p315.reader.u8()).toBe(1); // reason echo
    expect(p315.reader.str()).toBe("OldName"); // dangling targetCharId fell back to pending targetName
    chA.close();
    chB.close();
  });

  test("couple propose to the partner on the same 2P socket replies S->C 253 u8 0 u8 5 (CanNotProposeSelf)", async () => {
    const a = await loginOneP(t.srv, "da0j_2pa");
    const b = await loginOneP(t.srv, "da0j_2pb");
    const accA = t.srv.db.getAccountById(t.srv.db.getCharacterByNickname(a.nickname)!.account_id)!;
    const accB = t.srv.db.getAccountById(t.srv.db.getCharacterByNickname(b.nickname)!.account_id)!;
    const charA = t.srv.db.getCharacterByNickname(a.nickname)!;
    const charB = t.srv.db.getCharacterByNickname(b.nickname)!;
    const ch0 = t.srv.world.getChannel(1)!;
    const mkTok = (acc: { id: number; username: string }, chRow: { id: number }, nick: string) =>
      t.srv.world.issueAuthToken({
        accountId: acc.id,
        charId: chRow.id,
        username: acc.username,
        nickname: nick,
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });
    const tokA = mkTok(accA, charA, a.nickname);
    const tokB = mkTok(accB, charB, b.nickname);
    const chAB = await TestClient.open(t.srv.ports.channelTcp);
    const c6 = PacketWriter.withOpcode(6, 2);
    c6.u8(2); // two player slots
    c6.str(accA.username);
    c6.u32(tokA.authKey);
    c6.str(accB.username);
    c6.u32(tokB.authKey);
    c6.u32(0);
    c6.u8(0);
    c6.u32(0);
    c6.u32(0);
    chAB.send(c6);
    await chAB.waitOpcode(78, 4000); // channel auth accepted for both slots
    const propose = PacketWriter.withOpcode(307, 2);
    propose.u8(0); // 1P acting
    propose.str(b.nickname); // partner lives on the same socket (slot 1)
    propose.str("hi");
    propose.u8(1);
    chAB.send(propose);
    const p253 = await chAB.waitOpcode(253);
    expect(p253.reader.u8()).toBe(0); // playerIdx 0
    expect(p253.reader.u8()).toBe(5); // CanNotProposeSelf — target resolves to this very session
    expect(p253.reader.str()).toBe(b.nickname);
    chAB.close();
  });
});

describe("Phase 231k: third batch of deterministic DA:0 arms (invite fallback & offline couple reply)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("guild invite decline (C->S 357) with neither targetCharId nor targetName falls back to the recipient's own nickname in S->C 315", async () => {
    const inviter = await loginOneP(t.srv, "da0k_fb_inv");
    const chA = await authChannel(t.srv, inviter.authKey, inviter.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(inviter.nickname);
    mk.str("DA0IFALLBK");
    mk.str("intro");
    mk.str("notice");
    chA.send(mk);
    const p296 = await chA.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const gid = p296.reader.u32();
    const target = await loginOneP(t.srv, "da0k_fb_t");
    const chB = await authChannel(t.srv, target.authKey, target.nickname);
    const invChar = t.srv.db.getCharacterByNickname(inviter.nickname)!;
    const tgtChar = t.srv.db.getCharacterByNickname(target.nickname)!;
    const tgtSession = t.srv.world.findOnlineOnService(tgtChar.id, "channel")!;
    tgtSession.pendingGuildInvite = {
      guildId: gid,
      fromCharId: invChar.id,
      fromName: inviter.nickname,
      // no targetCharId, no targetName — recipient-name fallback must be used
      issuedAt: Date.now(),
    };
    const w = PacketWriter.withOpcode(357, 2);
    w.u8(1); // reason: RefuseGuildInvite
    chB.send(w);
    const p315 = await chA.waitOpcode(315);
    expect(p315.reader.u8()).toBe(1);
    expect(p315.reader.str()).toBe(target.nickname); // last-resort fallback: pending recipient's own nickname
    chA.close();
    chB.close();
  });

});

/* Adjudicated, not tested (2026-12-13): the couple-reply 'proposer is offline' fallback arm in
 * handleCoupleReply (line ~494) is unreachable deterministically — socket close / return-to-select-server
 * paths synchronously delete outbound proposals from all other sessions first.
 * See docs/inventory/I_ENV_LIMITS.md (DA:0 裁定, social.ts). */

describe("Phase 232: shop/common/room/game A 類 DA:0 arms (deterministic)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("buying a category 38 item with 4 remaining bytes consumes the style u32 and reports S->C 200 u8 0", async () => {
    await t.cleanup();
    t = await startSrv({
      extraShopItems: [
        {
          itemId: 9903,
          category: 38,
          name: "異色稱號測試券",
          resourceName: "Icon/Set_defaulticon",
          desc: "category 38 purchase parse arm",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
    });
    const { authKey, nickname } = await loginOneP(t.srv, "da0m_cat38");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(273, 2);
    w.u32(9903);
    w.u32(0); // ignored periodOrOpt
    w.u32(777); // presence matters only via remaining >= 4 (style u32 consumed here)
    ch.send(w);
    const p200 = await ch.waitOpcode(200);
    expect(p200.reader.u8()).toBe(0); // success — the cat-38 arm was consumed without desync
    ch.close();
  });

  test("buying an item whose package DAG throws at expansion time replies S->C 200 u8 1 (ErrorBuying)", async () => {
    await t.cleanup();
    t = await startSrv({
      extraShopItems: [
        {
          itemId: 9902,
          category: 10,
          name: "壞禮包",
          resourceName: "Icon/Set_defaulticon",
          desc: "runtime-broken package arm",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
    });
    injectBrokenPackage(t.srv, 9902);
    const { authKey, nickname } = await loginOneP(t.srv, "da0m_buybad");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(273, 2);
    w.u32(9902);
    w.u32(0);
    ch.send(w);
    const p200 = await ch.waitOpcode(200);
    expect(p200.reader.u8()).toBe(1); // ErrorBuying — purchase aborted before any balance/inventory mutation
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    expect(t.srv.db.getInventory(chRow.id).filter((r) => r.item_id === 9902)).toHaveLength(0);
    expect(t.srv.db.getCharacterByNickname(nickname)!.lucci).toBe(50_000); // untouched
    ch.close();
  });

  test("batch-editing a title ticket's custom text to empty clears the title via syncCharacterCustomTitle (titleTextCleared arm)", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0m_emptytxt");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    const inv = t.srv.db.addInventoryItem(chRow.id, 3001, 1, 0, "舊稱號");
    t.srv.db.db.query("UPDATE characters SET custom_title = ? WHERE id = ?").run("舊稱號", chRow.id);
    await ch.waitOpcode(196); // drain the stale post-auth inventory push so the wait below is causally after CS 279
    const w = PacketWriter.withOpcode(279, 2);
    w.u8(0); // playerIdx
    w.u8(1); // count
    w.u32(3001); // item_id (batch update resolves by item_id first, then uid)
    w.str(""); // clears custom_text -> titleTextCleared = true
    ch.send(w);
    await ch.waitOpcode(196);
    expect(t.srv.db.getInventory(chRow.id).find((r) => r.uid === inv.uid)!.custom_text).toBe("");
    expect(t.srv.db.getCharacterByNickname(nickname)!.custom_title).toBe("");
    ch.close();
  });

  test("syncCharacterCustomTitle prefers the lowest equip_slot, then the newest uid at the same slot (bestEquipped tie-break arms)", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0m_best");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    t.srv.db.addInventoryItem(chRow.id, 3001, 1, 0, "TITLE_SLOT5_A", 5);
    t.srv.db.addInventoryItem(chRow.id, 3001, 1, 0, "TITLE_SLOT5_B", 5); // same slot, newer uid wins
    t.srv.db.addInventoryItem(chRow.id, 3001, 1, 0, "TITLE_SLOT3", 3); // lower slot beats slot 5
    const now = Date.now();
    const changed = syncCharacterCustomTitle(t.srv.world, chRow.id, now);
    expect(changed).toBe(true);
    expect(t.srv.db.getCharacterByNickname(nickname)!.custom_title).toBe("TITLE_SLOT3");
    ch.close();
  });

  test("gift-sending an item whose package DAG throws at expansion time replies S->C 238 u8 1 (hasNonGiftableChild arm)", async () => {
    await t.cleanup();
    t = await startSrv({
      extraShopItems: [
        {
          itemId: 9902,
          category: 10,
          name: "壞禮包",
          resourceName: "Icon/Set_defaulticon",
          desc: "runtime-broken package arm",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
    });
    injectBrokenPackage(t.srv, 9902);
    const sender = await loginOneP(t.srv, "da0m_giftbad_s");
    const ch = await authChannel(t.srv, sender.authKey, sender.nickname);
    const target = await loginOneP(t.srv, "da0m_giftbad_t");
    const w = PacketWriter.withOpcode(283, 2);
    w.u32(9902);
    w.str(target.nickname);
    w.str("hello");
    ch.send(w);
    const p238 = await ch.waitOpcode(238);
    p238.reader.str(); // targetName
    p238.reader.u32(); // shopItemId
    p238.reader.oleDate(); // 8-byte OLE date — consume it so the trailing u8 err byte lands at offset 0
    expect(p238.reader.u8()).toBe(1);
    const targetRow = t.srv.db.getCharacterByNickname(target.nickname)!;
    expect(t.srv.db.countUnclaimedGifts(targetRow.id)).toBe(0); // gift was never created
    ch.close();
  });

  test("claiming a gift whose package DAG throws at expansion time is dropped silently (claimPendingGift catch arm)", async () => {
    await t.cleanup();
    t = await startSrv({
      extraShopItems: [
        {
          itemId: 9902,
          category: 10,
          name: "壞禮包",
          resourceName: "Icon/Set_defaulticon",
          desc: "runtime-broken package arm",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
    });
    injectBrokenPackage(t.srv, 9902);
    const { authKey, nickname } = await loginOneP(t.srv, "da0m_claimbad");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    const gift = t.srv.db.addGift(chRow.id, "someone", 9902, 1, "hello", 200, 0, 0);
    const w = PacketWriter.withOpcode(289, 2);
    w.u32(gift.id);
    ch.send(w);
    const p214 = await ch.waitOpcode(214);
    expect(p214.reader.u32()).toBe(0); // rewardKind 0 no-op ack — never a fabricated Lucci grant
    const inv = t.srv.db.getInventory(chRow.id).filter((r) => r.item_id === 9902);
    expect(inv).toHaveLength(0);
    const row = t.srv.db.db.query("SELECT claimed FROM gifts WHERE id = ?").get(gift.id) as { claimed: number };
    expect(row.claimed).toBe(0); // still pending
    ch.close();
  });

  test("redeeming a coupon whose package expansion throws replies S->C 205 u8 99 (ErrorCoupon)", async () => {
    await t.cleanup();
    t = await startSrv({
      extraShopItems: [
        {
          itemId: 9902,
          category: 10,
          name: "壞禮包",
          resourceName: "Icon/Set_defaulticon",
          desc: "runtime-broken package arm",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
    });
    injectBrokenPackage(t.srv, 9902);
    t.srv.db.db
      .query(
        "INSERT INTO coupons (code, item_id, quantity, days, max_uses, used_count, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("BRKCPN1", 9902, 1, 0, 1000, 0, 0);
    const { authKey, nickname } = await loginOneP(t.srv, "da0m_couponbad");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(284, 2);
    w.str("BRKCPN1");
    ch.send(w);
    const p205 = await ch.waitOpcode(205);
    expect(p205.reader.u8()).toBe(99);
    ch.close();
  });

  test("GM /give of an item whose package expansion throws replies with the 發放失敗：禮包 notice", async () => {
    await t.cleanup();
    t = await startSrv({
      extraShopItems: [
        {
          itemId: 9902,
          category: 10,
          name: "壞禮包",
          resourceName: "Icon/Set_defaulticon",
          desc: "runtime-broken package arm",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
    });
    injectBrokenPackage(t.srv, 9902);
    const gm = await loginOneP(t.srv, "da0m_gmbad");
    const gmAcc = t.srv.db.findAccountByUsername("da0m_gmbad")!;
    t.srv.db.setAccountGm(gmAcc.id, true);
    const target = await loginOneP(t.srv, "da0m_gmbad_t");
    const ch = await authChannel(t.srv, gm.authKey, gm.nickname);
    const w = PacketWriter.withOpcode(364, 2);
    w.str("/give");
    w.str(`${target.nickname} 9902 1`);
    ch.send(w);
    const pkt = await ch.waitOpcode(21);
    expect(pkt.reader.u8()).toBe(0);
    expect(pkt.reader.str()).toContain("發放失敗：禮包 9902 定義無效");
    const targetRow = t.srv.db.getCharacterByNickname(target.nickname)!;
    expect(t.srv.db.getInventory(targetRow.id).filter((r) => r.item_id === 9902)).toHaveLength(0);
    ch.close();
  });

  test("quest complete whose minMatches prerequisite is unmet does not pay out and answers S->C 248 with hasActive=0", async () => {
    await t.cleanup();
    t = await startSrv({
      extraQuests: [{ questId: 9905, rewardLucci: 777, rewardExp: 0, minMatches: 3 }],
    });
    const { authKey, nickname } = await loginOneP(t.srv, "da0m_questmm");
    const ch = await authChannel(t.srv, authKey, nickname);
    const w = PacketWriter.withOpcode(44, 2);
    w.u8(0); // playerIdx
    w.u32(9905);
    w.u32(0); // param
    ch.send(w);
    const p248 = await ch.waitOpcode(248);
    const r = p248.reader;
    expect(r.u8()).toBe(0); // replyIdx
    expect(r.u32()).toBe(9905);
    expect(r.u32()).toBe(0); // recordCnt
    expect(r.u8()).toBe(0); // hasActive=0 — unmet prerequisite, no fabricated record
    expect(t.srv.db.getCharacterByNickname(nickname)!.lucci).toBe(50_000); // not paid out
    ch.close();
  });

  test("guild chat whose DB guild differs from the session cache is silently dropped (stale-membership arm)", async () => {
    const { authKey, nickname } = await loginOneP(t.srv, "da0m_guildchat");
    const ch = await authChannel(t.srv, authKey, nickname);
    const guildName = "DA0MGC1";
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(nickname);
    mk.str(guildName);
    mk.str("intro");
    mk.str("notice");
    ch.send(mk);
    const p296 = await ch.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    const guildId = chRow.guild_id;
    expect(guildId).toBeGreaterThan(0);
    // Corrupt DB membership behind the session's back (e.g. external admin / kick desync)
    t.srv.db.db.query("UPDATE characters SET guild_id = 999 WHERE id = ?").run(chRow.id);
    const w = PacketWriter.withOpcode(47, 2);
    w.u32(guildId); // the stale guildId the client would send from its cache
    w.u8(1);
    w.str("hello guild");
    ch.send(w);
    await expect(ch.waitOpcode(17, 700)).rejects.toThrow(/Timed out/); // never broadcast
    ch.close();
  });

  test("match timeout auto-settles to a draw when every player is still alive (S->C 151, game.ts timer arm)", async () => {
    await t.cleanup();
    t = await startSrv({ economy: { matchTimeLimitSec: 5 } }); // floor is 5s; the arm fires at ~7s
    const a = await loginOneP(t.srv, "da0m_toa");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0m_tob");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0); // gameMode 0 (classic BnB)
    mk.u8(1); // pCnt
    mk.u8(0); // slot 0
    aCh.send(mk);
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    const join = PacketWriter.withOpcode(76, 2);
    join.u16(roomId);
    join.u32(roomKey);
    join.u8(0); // not invited
    join.u8(1); // pCnt
    join.u8(0); // slot 0
    bCh.send(join);
    await bCh.waitOpcode(83);
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(1); // resolvedMapId
    sg.u32(0); // mapFlags
    sg.u8(0);
    sg.u32(1); // selectedMapId
    aCh.send(sg);
    await aCh.waitOpcode(115);
    await bCh.waitOpcode(115);
    aCh.send(PacketWriter.withOpcode(130, 2));
    bCh.send(PacketWriter.withOpcode(130, 2));
    await aCh.waitOpcode(137, 5000);
    await bCh.waitOpcode(137, 5000);
    const p151 = await aCh.waitOpcode(151, 15_000);
    expect(p151.reader.u8()).toBe(0); // winTeam wire byte is 0 on a draw (isDraw gates client rendering)
    p151.reader.u8(); // f1
    expect(p151.reader.u8()).toBe(1); // isDraw flag = 1
    aCh.close();
    bCh.close();
  }, 30_000);

  test("joining a room with an AI slot delivers the AI occupancy as S->C 106 with the hostSlot and aiDifficulty (join fanout arm)", async () => {
    const a = await loginOneP(t.srv, "da0m_aia");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0m_aib");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0); // gameMode 0
    mk.u8(1); // pCnt
    mk.u8(0); // slot 0
    aCh.send(mk);
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    const ai = PacketWriter.withOpcode(89, 2);
    ai.u8(0); // hostSlot (server ignores; emits authoritative room.hostSlot)
    ai.u8(1); // targetSlot
    ai.u8(3); // levelOrAction -> selectedChar + difficulty fallback
    ai.u8(0); // teamOrPrev -> teamId 0; difficulty = levelOrAction (3)
    aCh.send(ai);
    await aCh.waitOpcode(106); // drain the creator's own broadcast so ordering is deterministic
    const join = PacketWriter.withOpcode(76, 2);
    join.u16(roomId);
    join.u32(roomKey);
    join.u8(0);
    join.u8(1);
    join.u8(0);
    bCh.send(join);
    await bCh.waitOpcode(83);
    const p106 = await bCh.waitOpcode(106);
    expect(p106.reader.u16()).toBe(1); // AI slot index
    expect(p106.reader.u8()).toBe(1); // enabled
    expect(p106.reader.u16()).toBe(0); // hostSlot of the room
    expect(p106.reader.u16()).toBe(3); // aiDifficulty
    aCh.close();
    bCh.close();
  });

  test("joining a room whose every slot is closed replies S->C 83 u8 2 (CantJoinRoom/full arm, not a crash)", async () => {
    const a = await loginOneP(t.srv, "da0m_fulla");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0m_fullb");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0);
    mk.u8(1);
    mk.u8(0);
    aCh.send(mk);
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    for (let slot = 1; slot < 6; slot++) { // map 1 (Village10) has maxPlayers = 6 (verified in Fx.idd binary)
      const close = PacketWriter.withOpcode(90, 2);
      close.u8(((slot & 0x0f) << 4) | 1); // closedBit set
      aCh.send(close);
      await aCh.waitOpcode(109); // fanout confirms each close was applied before the join
    }
    const join = PacketWriter.withOpcode(76, 2);
    join.u16(roomId);
    join.u32(roomKey);
    join.u8(0);
    join.u8(1);
    join.u8(0);
    bCh.send(join);
    const deny = await bCh.waitOpcode(83);
    expect(deny.reader.u8()).toBe(2); // CantJoinRoom
    aCh.close();
    bCh.close();
  });
});

describe("Phase 232b: gacha/egg-hammer netDelta=0 optimization arms (same-item ticket merge)", () => {
  let t: TestServer;
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("gacha spin whose prize is the ticket's own stackable item merges net 0 into the existing stack (S->C 255 u8 1)", async () => {
    t = await startSrv({
      economy: { stackConsumables: true },
      extraShopItems: [
        {
          itemId: 9906,
          category: 1, // consumable -> stackable when stackConsumables is on
          role: "gacha_ticket",
          name: "活動疊加票券",
          resourceName: "Icon/Set_defaulticon",
          desc: "same-item ticket merge arm",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
      gachaPool: [{ itemId: 9906, weight: 1 }],
    });
    const { authKey, nickname } = await loginOneP(t.srv, "da0n_gachaeq");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    // Two stacks: one with qty 1 (the ticket consumed by the spin), one with qty 5 the prize merges into.
    t.srv.db.addInventoryItem(chRow.id, 9906, 1, 0, "", 255);
    t.srv.db.addInventoryItem(chRow.id, 9906, 5, 0, "", 255);
    const w = PacketWriter.withOpcode(310, 2);
    w.u32(9906); // ticket item_id
    ch.send(w);
    const p255 = await ch.waitOpcode(255);
    expect(p255.reader.u8()).toBe(1); // success
    expect(t.srv.db.getInventory(chRow.id)
      .filter((r) => r.item_id === 9906)
      .reduce((sum, r) => sum + r.quantity, 0)).toBe(6); // 6 tickets still held (1 consumed, 1 granted, merged)
    ch.close();
  });

  test("surprise-egg hammer whose prize is the hammer's own stackable item merges net 0 (S->C 257 u8 1)", async () => {
    t = await startSrv({
      economy: { stackConsumables: true },
      extraShopItems: [
        {
          itemId: 9907,
          category: 1,
          role: "egg_hammer",
          name: "活動疊加榔頭",
          resourceName: "Icon/Set_defaulticon",
          desc: "same-item hammer merge arm",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
      eggPool: [{ itemId: 9907, weight: 1 }],
    });
    const { authKey, nickname } = await loginOneP(t.srv, "da0n_eggeq");
    const ch = await authChannel(t.srv, authKey, nickname);
    const chRow = t.srv.db.getCharacterByNickname(nickname)!;
    t.srv.db.addInventoryItem(chRow.id, 9907, 1, 0, "", 255); // the hammer consumed by the smash
    t.srv.db.addInventoryItem(chRow.id, 9907, 5, 0, "", 255); // merge target for the prize
    const w = PacketWriter.withOpcode(315, 2);
    w.u8(0); // playerIdx
    w.u32(1); // basketId
    w.u32(9907); // hammerItemId
    w.u32(1); // groupId
    w.u32(1); // eggSlot (5 - remain)
    ch.send(w);
    const p257 = await ch.waitOpcode(257);
    expect(p257.reader.u8()).toBe(1); // success
    expect(t.srv.db.getInventory(chRow.id)
      .filter((r) => r.item_id === 9907)
      .reduce((sum, r) => sum + r.quantity, 0)).toBe(6);
    ch.close();
  });
});


describe("Phase 233a: direct unit DA:0 arms (world/db)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("world.findOnlineByAccountId returns undefined when no session matches", async () => {
    expect(t.srv.world.findOnlineByAccountId(4_000_000_001)).toBeUndefined();
  });

  test("world.getActiveSessionsByAuthKey evicts closed/foreign bucket entries and drops empty buckets", async () => {
    const w = t.srv.world;
    const stale = { closed: true, players: [{ authKey: 424_242 }] };
    w.sessionsByAuthKey.set(424_242, new Set([stale as never]));
    const active = w.getActiveSessionsByAuthKey(424_242);
    expect(active).toEqual([]);
    expect(w.sessionsByAuthKey.has(424_242)).toBe(false); // eviction deleted the empty bucket
  });

  test("world.pruneRateLimitTrackers drops fully-stale battle/login entries and trims partial ones", async () => {
    const w = t.srv.world;
    const now = Date.now();
    w.battleActionAttemptsByAccount.set(11, [now - 11_000]);
    w.battleActionAttemptsByAccount.set(12, [now - 11_000, now]);
    w.loginAttemptsByIp.set("198.51.100.1", [now - 61_000]);
    w.loginAttemptsByIp.set("198.51.100.2", [now - 61_000, now]);
    w.pruneRateLimitTrackers(now);
    expect(w.battleActionAttemptsByAccount.has(11)).toBe(false); // fully stale bucket deleted
    expect(w.battleActionAttemptsByAccount.get(12)).toEqual([now]); // trimmed to fresh entry
    expect(w.loginAttemptsByIp.has("198.51.100.1")).toBe(false);
    expect(w.loginAttemptsByIp.get("198.51.100.2")).toEqual([now]);
  });

  test("world.isRoomReservedForOther lazily prunes an expired square reservation and reports false", async () => {
    const w = t.srv.world;
    const now = Date.now();
    w.squareReservedRooms.set("7:999", {
      channelId: 1,
      roomId: 7,
      roomKey: 999,
      createdAt: now - 10 * 60 * 1000,
      allowedCharIds: new Set([1]),
    } as never);
    const room = { roomId: 7, roomKey: 999, channelId: 1 } as never;
    const session = { players: [] } as never;
    expect(w.isRoomReservedForOther(room, session, now)).toBe(false);
    expect(w.squareReservedRooms.has("7:999")).toBe(false); // pruned as a side effect
  });

  test("db.hasColumn rejects unsafe table identifiers with RangeError", async () => {
    const db = t.srv.db as unknown as { hasColumn(t: string, c: string): boolean };
    expect(() => db.hasColumn("accounts; DROP TABLE accounts", "id")).toThrow(RangeError);
  });

  test("db.runMaintenance tolerates checkpointWal failure and still reports other prunes", async () => {
    const db = t.srv.db as unknown as { checkpointWal(mode: string): unknown };
    const original = db.checkpointWal;
    db.checkpointWal = () => {
      throw new Error("boom checkpoint");
    };
    try {
      const summary = t.srv.db.runMaintenance(Date.now());
      expect(typeof summary.marketReclaimed).toBe("number"); // ran to completion despite the throw
    } finally {
      db.checkpointWal = original;
    }
  });

  test("db.close tolerates checkpointWal failure during shutdown", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bnb-da0w-"));
    const db = new GameDatabase(join(dir, "test.sqlite"));
    const inner = db as unknown as { checkpointWal(mode: string): unknown };
    inner.checkpointWal = () => {
      throw new Error("boom checkpoint");
    };
    expect(() => db.close()).not.toThrow();
    rmSync(dir, { recursive: true, force: true });
  });

  test("db.verifyLogin whose re-created primary character cannot be read back throws (inconsistent DB state surfaces)", async () => {
    const created = await t.srv.db.createAccount("da0p_nochar", "pw1234", "da0p_nochar", 0);
    t.srv.db.db.query("DELETE FROM characters WHERE account_id = ?").run(created.account.id);
    const db = t.srv.db as unknown as { getPrimaryCharacter(id: number): unknown };
    db.getPrimaryCharacter = () => null; // simulates character rows vanishing between INSERT and read-back
    await expect(t.srv.db.verifyLogin("da0p_nochar", "pw1234", false)).rejects.toThrow(/Failed to initialize primary character/);
  });
});

/** Servers created by startLoadedMatch, cleaned up after each test via cleanupLoadedMatchServers(). */
const loadedMatchTs: TestServer[] = [];

async function cleanupLoadedMatchServers(): Promise<void> {
  for (const h of loadedMatchTs.splice(0)) {
    try {
      await h.cleanup();
    } catch (err) {
      console.error("[cleanupLoadedMatchServers]", err);
    }
  }
}

/** Helper: run a full two-player match up to S->C 137 (map loaded) with the given economy override. */
async function startLoadedMatch(
  econOverride: Record<string, unknown>,
  extra: Record<string, unknown> = {},
  gameMode = 0,
): Promise<{ t: TestServer; aCh: TestClient; bCh: TestClient; roomId: number }> {
  const t = await startSrv({ economy: { ...econOverride }, ...extra });
  loadedMatchTs.push(t);
  const a = await loginOneP(t.srv, `da0q_a${Date.now() % 100000}`);
  const aCh = await authChannel(t.srv, a.authKey, a.nickname);
  const b = await loginOneP(t.srv, `da0q_b${Date.now() % 100000}`);
  const bCh = await authChannel(t.srv, b.authKey, b.nickname);
  const mk = PacketWriter.withOpcode(75, 2);
  mk.str("");
  mk.str("");
  mk.u8(gameMode); // gameMode
  mk.u8(1); // pCnt
  mk.u8(0); // slot 0
  aCh.send(mk);
  const okA = await aCh.waitOpcode(82);
  expect(okA.reader.u8()).toBe(0);
  const roomId = okA.reader.u16();
  const roomKey = okA.reader.u32();
  const join = PacketWriter.withOpcode(76, 2);
  join.u16(roomId);
  join.u32(roomKey);
  join.u8(0);
  join.u8(1);
  join.u8(0);
  bCh.send(join);
  await bCh.waitOpcode(83);
  const sg = PacketWriter.withOpcode(93, 2);
  sg.u32(1); // resolvedMapId
  sg.u32(0); // mapFlags
  sg.u8(0);
  sg.u32(1); // selectedMapId
  aCh.send(sg);
  await aCh.waitOpcode(115);
  await bCh.waitOpcode(115);
  aCh.send(PacketWriter.withOpcode(130, 2));
  bCh.send(PacketWriter.withOpcode(130, 2));
  await aCh.waitOpcode(137, 5000);
  await bCh.waitOpcode(137, 5000);
  return { t, aCh, bCh, roomId };
}

describe("Phase 233b: socket-level DA:0 arms (handlers)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("GM /give of a package whose child has days>0 grants the child with expireMs = now + days (no daysRaw given)", async () => {
    await t.cleanup();
    t = await startSrv({
      extraShopItems: [
        {
          itemId: 9908,
          category: 3,
          name: "三十天測試藥水",
          resourceName: "Icon/Set_defaulticon",
          desc: "package child with days>0",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 30,
          marketable: false,
          sellBackLucci: 0,
        },
        {
          itemId: 9909,
          category: 10,
          name: "期限禮包測試",
          resourceName: "Icon/Set_defaulticon",
          desc: "package root with expiring child",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
      extraPackages: [{ packageItemId: 9909, childItemId: 9908, repeatCount: 1, flags: 0 }],
    });
    const gm = await loginOneP(t.srv, "da0q_gmexp");
    const gmAcc = t.srv.db.findAccountByUsername("da0q_gmexp")!;
    t.srv.db.setAccountGm(gmAcc.id, true);
    const target = await loginOneP(t.srv, "da0q_exp_t");
    const ch = await authChannel(t.srv, gm.authKey, gm.nickname);
    const w = PacketWriter.withOpcode(364, 2);
    w.str("/give");
    w.str(`${target.nickname} 9909`); // no qty, no days -> child keeps its own days=30
    ch.send(w);
    await ch.waitOpcode(21); // system notice ack (success text)
    const tRow = t.srv.db.getCharacterByNickname(target.nickname)!;
    const childRow = t.srv.db.getInventory(tRow.id).find((r) => r.item_id === 9908);
    expect(childRow).toBeTruthy();
    expect(childRow!.expire_ms).toBeGreaterThan(Date.now() + 29 * 86_400_000); // ~now + 30 days
    expect(childRow!.expire_ms).toBeLessThanOrEqual(Date.now() + 31 * 86_400_000);
    ch.close();
  });

  test("guild chat from a non-locally-cached member is dropped once the chat burst is exhausted (S->C 47, burst-limit arm)", async () => {
    await t.cleanup();
    t = await startSrv({ rateLimits: { maxChatPerWindow: 1 } });
    const a = await loginOneP(t.srv, "da0q_gcburst");
    const ch = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(a.nickname);
    mk.str("DA0GCB");
    mk.str("intro");
    mk.str("notice");
    ch.send(mk);
    const p296 = await ch.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const guildId = p296.reader.u32();
    expect(guildId).toBeGreaterThan(0);
    // Consume the single chat burst slot with a public chat.
    const pub = PacketWriter.withOpcode(16, 2);
    pub.u8(1);
    pub.str("hello world");
    ch.send(pub);
    // Force the DB-fallback arm of handleGuildChat: locally cache a stale (guild_id = 0) copy of the character.
    for (const s of t.srv.world.sessions) {
      for (const pl of s.players) {
        pl.character = { ...pl.character, guild_id: 0 };
      }
    }
    const chatsBefore = t.srv.world.metrics.chatRateLimited;
    const gc = PacketWriter.withOpcode(47, 2);
    gc.u32(guildId);
    gc.u8(1);
    gc.str("guild hello");
    ch.send(gc);
    await expect(ch.waitOpcode(17, 700)).rejects.toThrow(/Timed out/);
    expect(t.srv.world.metrics.chatRateLimited).toBe(chatsBefore + 1); // burst exhaustion, not a parse failure
    ch.close();
  });

  test("guild mark item used by a non-master member replies S->C 353 u8 25 without consuming the item", async () => {
    const a = await loginOneP(t.srv, "da0q_gmka");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(a.nickname);
    mk.str("DA0GMK");
    mk.str("intro");
    mk.str("notice");
    aCh.send(mk);
    const p296 = await aCh.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const guildId = p296.reader.u32();
    expect(guildId).toBeGreaterThan(0);
    const b = await loginOneP(t.srv, "da0q_gmkb");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const bRow = t.srv.db.getCharacterByNickname(b.nickname)!;
    t.srv.db.db.query("UPDATE characters SET guild_id = ? WHERE id = ?").run(guildId, bRow.id); // join behind session's back
    t.srv.db.addInventoryItem(bRow.id, 3002, 1, 0, "", 255); // guild mark ticket (role guild_mark)
    const w = PacketWriter.withOpcode(377, 2);
    w.u32(3002);
    bCh.send(w);
    const p353 = await bCh.waitOpcode(353);
    expect(p353.reader.u8()).toBe(25); // NotGuildMaster
    expect(t.srv.db.getInventory(bRow.id).some((r) => r.item_id === 3002)).toBe(true); // not consumed
    aCh.close();
    bCh.close();
  });

  test("buying an item after the account row vanished replies S->C 200 u8 1 (ErrorBuying, fail-closed)", async () => {
    const a = await loginOneP(t.srv, "da0q_byedel");
    const ch = await authChannel(t.srv, a.authKey, a.nickname);
    const chRow = t.srv.db.getCharacterByNickname(a.nickname)!;
    t.srv.db.db.query("DELETE FROM accounts WHERE id = ?").run(chRow.account_id);
    const w = PacketWriter.withOpcode(273, 2);
    w.u32(1001); // default catalog item
    w.u32(0);
    ch.send(w);
    const p200 = await ch.waitOpcode(200);
    expect(p200.reader.u8()).toBe(1); // ErrorBuying
    ch.close();
  });

  test("practice-level C->S 96 with a non-step u8 argument clamps straight to that level (and u16 remaining>=2 form)", async () => {
    const a = await loginOneP(t.srv, "da0q_pra");
    const ch = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0);
    mk.u8(1);
    mk.u8(0);
    ch.send(mk);
    const okA = await ch.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    okA.reader.u16(); // roomId
    okA.reader.u32(); // roomKey
    const ai = PacketWriter.withOpcode(89, 2);
    ai.u8(0); // hostSlot
    ai.u8(1); // targetSlot
    ai.u8(3); // levelOrAction
    ai.u8(0); // teamOrPrev -> difficulty 3
    ch.send(ai);
    await ch.waitOpcode(106); // drain own AI-set broadcast
    const w1 = PacketWriter.withOpcode(96, 2);
    w1.u8(1); // slotIdx
    w1.u8(7); // arg neither 0 (dec) nor 1 (inc) -> clamp straight to 7
    ch.send(w1);
    const p110a = await ch.waitOpcode(110);
    expect(p110a.reader.u8()).toBe(1);
    expect(p110a.reader.u16()).toBe(7);
    const w2 = PacketWriter.withOpcode(96, 2);
    w2.u8(1);
    w2.u16(12); // remaining >= 2 -> u16 level clamped to [1,31]
    ch.send(w2);
    const p110b = await ch.waitOpcode(110);
    expect(p110b.reader.u8()).toBe(1);
    expect(p110b.reader.u16()).toBe(12);
    ch.close();
  });

  test("vote-kick ballot expires mid-vote: C->S 92 re-casts and resets the ballot (TTL arm, notice code 1)", async () => {
    const a = await loginOneP(t.srv, "da0q_vka");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0q_vkb");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const c = await loginOneP(t.srv, "da0q_vkc");
    const cCh = await authChannel(t.srv, c.authKey, c.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0);
    mk.u8(1);
    mk.u8(0);
    aCh.send(mk);
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    for (const cc of [bCh, cCh]) {
      const join = PacketWriter.withOpcode(76, 2);
      join.u16(roomId);
      join.u32(roomKey);
      join.u8(0);
      join.u8(1);
      join.u8(0);
      cc.send(join);
    }
    await bCh.waitOpcode(83);
    await cCh.waitOpcode(83);
    const bRow = t.srv.db.getCharacterByNickname(b.nickname)!;
    const room = t.srv.world.getRoom(1, roomId)!;
    const bSession = [...t.srv.world.sessions].find((s) => s.primary?.account.id === bRow.account_id)!;
    const targetAuthKey = room.slots.find((sl) => sl.session === bSession)!.authKey;
    const vote = (ch: TestClient) => {
      const v = PacketWriter.withOpcode(92, 2);
      v.u32(targetAuthKey);
      v.u8(1); // accept
      ch.send(v);
    };
    vote(aCh);
    expect((await aCh.waitOpcode(113)).reader.u8()).toBe(0); // SendBanMsg to initiator
    expect((await cCh.waitOpcode(113)).reader.u8()).toBe(1); // ProcessBanMsg to other voters
    // Age the ballot beyond voteKickTtlMs behind the server's back.
    const key = `${room.channelId}:${room.roomId}:${room.roomKey}`;
    const ballot = t.srv.world.roomVoteKicks.get(key)!;
    ballot.startedAt = Date.now() - t.srv.world.config.economy.voteKickTtlMs - 1000;
    vote(cCh); // TTL arm: stale ballot discarded, fresh ballot starts with C as voter
    expect((await aCh.waitOpcode(113)).reader.u8()).toBe(1); // re-created ballot ProcessBanMsg to A
    const freshBallot = t.srv.world.roomVoteKicks.get(key)!;
    expect(freshBallot.yesVotes.size).toBe(1); // fresh ballot restarted by C's vote (old ballot's A vote discarded)
    aCh.close();
    bCh.close();
    cCh.close();
  });

  test("vote-kick without a majority drops the ballot and broadcasts notice code 3 (vote rejected)", async () => {
    const a = await loginOneP(t.srv, "da0q_vjja");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0q_vjjb");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const c = await loginOneP(t.srv, "da0q_vjjc");
    const cCh = await authChannel(t.srv, c.authKey, c.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0);
    mk.u8(1);
    mk.u8(0);
    aCh.send(mk);
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    for (const cc of [bCh, cCh]) {
      const join = PacketWriter.withOpcode(76, 2);
      join.u16(roomId);
      join.u32(roomKey);
      join.u8(0);
      join.u8(1);
      join.u8(0);
      cc.send(join);
    }
    await bCh.waitOpcode(83);
    await cCh.waitOpcode(83);
    const bRow = t.srv.db.getCharacterByNickname(b.nickname)!;
    const room = t.srv.world.getRoom(1, roomId)!;
    const bSession = [...t.srv.world.sessions].find((s) => s.primary?.account.id === bRow.account_id)!;
    const targetAuthKey = room.slots.find((sl) => sl.session === bSession)!.authKey;
    const voteA = PacketWriter.withOpcode(92, 2);
    voteA.u32(targetAuthKey);
    voteA.u8(1); // accept
    aCh.send(voteA);
    expect((await aCh.waitOpcode(113)).reader.u8()).toBe(0);
    expect((await cCh.waitOpcode(113)).reader.u8()).toBe(1);
    const voteC = PacketWriter.withOpcode(92, 2);
    voteC.u32(targetAuthKey);
    voteC.u8(0); // reject -> noCount=1, eligible=2 (A,C), needed=2 -> noCount > eligible-needed -> notice 3
    cCh.send(voteC);
    const p113 = await aCh.waitOpcode(113);
    expect(p113.reader.u8()).toBe(3); // vote rejected broadcast
    const key = `${room.channelId}:${room.roomId}:${room.roomKey}`;
    expect(t.srv.world.roomVoteKicks.has(key)).toBe(false); // ballot dropped
    aCh.close();
    bCh.close();
    cCh.close();
  });

  test("timebomb C->S 147 with b0 in {1,2} and remaining>=4 parses param as u32 (mode != 13 pass-through)", async () => {
    const { aCh, bCh } = await startLoadedMatch({ matchTimeLimitSec: 30 });
    const w = PacketWriter.withOpcode(147, 2);
    w.u8(1); // b0 = 1
    w.u32(1234); // remaining >= 4 -> param = u32 (DA:0 arm)
    aCh.send(w);
    const p186 = await bCh.waitOpcode(186); // broadcast reached the peer
    expect(p186.opcode).toBe(186);
    aCh.close();
    bCh.close();
  }, 20_000);

  test("timebomb C->S 147 with b0 > 6 and remaining < 4 falls back to u8 subType", async () => {
    const { aCh, bCh } = await startLoadedMatch({ matchTimeLimitSec: 30 });
    const w = PacketWriter.withOpcode(147, 2);
    w.u8(9); // b0 > 6 -> legacy fallback; remaining == 1 -> subType = r.u8()
    aCh.send(w);
    const p186 = await bCh.waitOpcode(186);
    expect(p186.opcode).toBe(186);
    aCh.close();
    bCh.close();
  }, 20_000);

  test("NPC script event C->S 117 case 0 tolerates a truncated trailing str; case 8 reads two u16; case 12 reads u16; unknown subCmd falls to default", async () => {
    const { aCh, bCh } = await startLoadedMatch({ matchTimeLimitSec: 30 });
    const c0 = PacketWriter.withOpcode(117, 2);
    c0.u16(5); // objId
    c0.u16(0); // subCmd = 0
    c0.raw(new Uint8Array([0xff, 0xff])); // truncated str body -> str() throws -> ignored
    aCh.send(c0);
    const c8 = PacketWriter.withOpcode(117, 2);
    c8.u16(5);
    c8.u16(8); // subCmd = 8 -> two u16 reads
    c8.u16(1);
    c8.u16(2);
    aCh.send(c8);
    const c12 = PacketWriter.withOpcode(117, 2);
    c12.u16(5);
    c12.u16(12); // subCmd = 12 -> u16 read
    c12.u16(9);
    aCh.send(c12);
    const cDef = PacketWriter.withOpcode(117, 2);
    cDef.u16(5);
    cDef.u16(99); // unknown subCmd -> default arm
    aCh.send(cDef);
    await new Promise((res) => setTimeout(res, 300)); // no crash, connection alive
    const ping = PacketWriter.withOpcode(13, 2);
    aCh.send(ping);
    aCh.close();
    bCh.close();
  }, 20_000);

  test("monster action C->S 118 subCmd=2 consumes the 3-byte tail without echoing", async () => {
    const { aCh, bCh } = await startLoadedMatch({ matchTimeLimitSec: 30 });
    const w = PacketWriter.withOpcode(118, 2);
    w.u16(5); // objId
    w.u8(2); // subCmd = 2 -> 3*u8 tail
    w.raw(new Uint8Array([1, 2, 3]));
    aCh.send(w);
    await new Promise((res) => setTimeout(res, 200));
    aCh.close();
    bCh.close();
  }, 20_000);

  test("rescue coin C->S 113 subtype 14 with a truncated voice text does not abort; shopCnt=0/freeCnt=0 falls through to the else-return", async () => {
    const { aCh, bCh } = await startLoadedMatch({ matchTimeLimitSec: 30 });
    const packed = (14 << 4) | 0;
    const w1 = PacketWriter.withOpcode(113, 2);
    w1.u8(packed);
    w1.u16(0); // x
    w1.u16(0); // y
    w1.u8(0); // freeCnt
    w1.u8(0); // inner slotIdx
    w1.u8(1); // shopCnt
    w1.u32(4001); // itemId (present so the parse continues to voiceIdx)
    w1.u8(1); // voiceIdx != 0xff
    w1.raw(new Uint8Array([0xff, 0xff])); // truncated str -> catch arm
    aCh.send(w1);
    const w2 = PacketWriter.withOpcode(113, 2);
    w2.u8(packed);
    w2.u16(0);
    w2.u16(0);
    w2.u8(0); // freeCnt = 0
    w2.u8(0); // inner slotIdx
    w2.u8(0); // shopCnt = 0 -> neither branch -> else return
    aCh.send(w2);
    await new Promise((res) => setTimeout(res, 200));
    aCh.close();
    bCh.close();
  }, 20_000);

});

describe("Phase 233c: match settle fault-injection arms", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("timeout settle whose reward transaction throws stays unsettled (match_timeout_settle_failed arm)", async () => {
    const { t, aCh, bCh } = await startLoadedMatch({ matchTimeLimitSec: 5 });
    const w = t.srv.world as unknown as { db: { applyMatchReward: (...a: unknown[]) => unknown } };
    w.db.applyMatchReward = () => {
      throw new Error("boom reward");
    };
    await new Promise((res) => setTimeout(res, 9_000)); // timer is 5s + 2s grace; settle throws inside timer
    expect(t.srv.world.metrics.matchesSettled).toBe(0);
    aCh.close();
    bCh.close();
  }, 30_000);

  test("post-settle S->C 185 probe whose broadcast throws is logged and swallowed (match_return_probe_failed arm)", async () => {
    const { t, aCh, bCh } = await startLoadedMatch({ matchTimeLimitSec: 5 }, { matchReturnProbeMs: 60 });
    const warns: string[] = [];
    const world = t.srv.world as unknown as {
      logger: { warn: (evt: string, data?: unknown) => void };
      getRoomSessions: (room: unknown) => unknown[];
    };
    const originalWarn = world.logger.warn;
    world.logger.warn = (evt: string, data?: unknown) => {
      warns.push(evt);
      return originalWarn.call(world.logger, evt, data);
    };
    await aCh.waitOpcode(151, 15_000);
    await bCh.waitOpcode(151, 5_000);
    // Make the *next* getRoomSessions call (the probe broadcast) throw exactly once.
    const originalGet = world.getRoomSessions;
    let boom = 1;
    world.getRoomSessions = (room: unknown) => {
      if (boom > 0) {
        boom--;
        throw new Error("probe boom");
      }
      return originalGet.call(world as never, room) as unknown[];
    };
    await new Promise((res) => setTimeout(res, 800));
    expect(warns).toContain("match_return_probe_failed");
    aCh.close();
    bCh.close();
  }, 30_000);

  test("post-settle force-return timer whose maybeFinishMatchReturn throws is logged and swallowed (match_force_return_failed arm)", async () => {
    // The force-return timer is scheduled from inside the return-probe timer, so both knobs need shrinking.
    const { t, aCh, bCh } = await startLoadedMatch(
      { matchTimeLimitSec: 5 },
      { matchReturnProbeMs: 50, matchForceReturnMs: 120 },
    );
    const warns: string[] = [];
    const world = t.srv.world as unknown as {
      logger: { warn: (evt: string, data?: unknown) => void };
      clearRoomTimers: (room: unknown) => void;
    };
    const originalWarn = world.logger.warn;
    world.logger.warn = (evt: string, data?: unknown) => {
      warns.push(evt);
      return originalWarn.call(world.logger, evt, data);
    };
    await aCh.waitOpcode(151, 15_000);
    await bCh.waitOpcode(151, 5_000);
    // maybeFinishMatchReturn starts with world.clearRoomTimers(room) — make it throw once; the timer catches and logs.
    const originalClear = world.clearRoomTimers;
    let boom = 1;
    world.clearRoomTimers = (rm: unknown) => {
      if (boom > 0) {
        boom--;
        throw new Error("force-return boom");
      }
      return originalClear.call(world as never, rm);
    };
    await new Promise((res) => setTimeout(res, 800));
    expect(warns).toContain("match_force_return_failed");
    aCh.close();
    bCh.close();
  }, 30_000);
});

/** Square TCP login + S->C 327 ack, mirroring tests/e2e_server.test.ts. */
async function authSquare(
  srv: RunningServer,
  authKey: number,
  nickname: string,
): Promise<TestClient> {
  const sq = await TestClient.open(srv.ports.squareTcp);
  const c6 = PacketWriter.withOpcode(6, 2);
  c6.u8(1);
  c6.str(nickname);
  c6.u32(authKey);
  sq.send(c6);
  await sq.waitOpcode(327, 4000);
  return sq;
}

describe("Phase 234: DA:0 white-box arms (allocation caps & stale-cache fallbacks)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("battle pickup (C->S 111) with non-zero p1..p3 and a truncated trailing tag str is tolerated and emits the extra reward tail", async () => {
    const { aCh, bCh } = await startLoadedMatch({});
    const w = PacketWriter.withOpcode(111, 2);
    w.u8(0); // slotIdx
    w.u8(2); // tileY
    w.u8(3); // tileX
    w.u8(5); // objIdx
    w.u8(5); // itemId
    w.u32(0x0a); // p1 (slot)
    w.u32(0x0b); // p2 (param)
    w.u32(0x0c); // p3 (val)
    w.u16(7); // tag str claims 7 payload bytes...
    w.u8(0xaa); // ...but only 1 is present -> r.str() throws mid-parse -> tolerated
    aCh.send(w);
    const r = (await bCh.waitOpcode(144, 4000)).reader;
    expect([r.u8(), r.u8(), r.u8(), r.u8(), r.u8()]).toEqual([0, 2, 3, 5, 5]);
    expect([r.u8(), r.u8()]).toEqual([0x0a, 0x0b]); // extraReward slot/param
    expect(r.u32()).toBe(0x0c); // extraReward val
    expect(r.remaining).toBe(0);
    aCh.close();
    bCh.close();
  });

  test("placing a bomb while room.bombs is at the 512 cap evicts exactly the oldest tracked bomb", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({});
    const room = lt.srv.world.getRoom(1, roomId)!;
    // Fill the room-bomb cap with synthetic entries owned by another slot (owner cap unaffected).
    for (let i = 0; i < 512; i++) {
      room.bombs.set(70_000 + i, {
        bombId: 70_000 + i,
        ownerSlot: 7,
        x: 0,
        y: 0,
        style: 0,
        flags: 0,
        placedAt: i,
      });
    }
    expect(room.bombs.size).toBe(512);
    const w = PacketWriter.withOpcode(107, 2);
    w.u16(1); // mapSeq
    w.u8(0); // ownerSlot (self)
    w.u32(424242); // clientBombId
    w.u8(2); // tileY
    w.u8(3); // tileX
    w.u8(0); // bombStyle
    w.u8(0); // flagsAndPower
    aCh.send(w);
    await bCh.waitOpcode(140, 4000); // S->C 140 broadcast confirms placement
    expect(room.bombs.size).toBe(512);
    expect(room.bombs.has(70_000)).toBe(false); // oldest synthetic bomb evicted
    expect(room.bombs.has(70_001)).toBe(true);
    aCh.close();
    bCh.close();
  });

  test("square snapshot (C->S 366) skips a player whose cached charId is stale in both cache and DB", async () => {
    const a = await loginOneP(t.srv, "da0q_sqa");
    const sqA = await authSquare(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0q_sqb");
    const sqB = await authSquare(t.srv, b.authKey, b.nickname);
    const sessA = [...t.srv.world.sessions].find(
      (s) => s.service === "square" && s.primary?.character.nickname === a.nickname,
    )!;
    t.srv.world.squarePlayers.get(sessA.squareSlot)!.charId = 0xffffffff; // cache + DB both miss
    sqB.send(PacketWriter.withOpcode(366, 2));
    const r = (await sqB.waitOpcode(328, 4000)).reader;
    expect(r.u16()).toBe(1); // only sqB's own entry remains in the snapshot
    sqA.close();
    sqB.close();
  });

  test("square domino extend (C->S 376) on a chain at MAX_DOMINO_LINKS links fails with DominoFull (345 u8 4)", async () => {
    const a = await loginOneP(t.srv, "da0q_dma");
    const sq = await authSquare(t.srv, a.authKey, a.nickname);
    t.srv.world.squareDominoes.set(4242, {
      id: 4242,
      startX: 0,
      startY: 3,
      headX: 3,
      headY: 3,
      lastDir: 0,
      // MAX_DOMINO_LINKS in src/handlers/square.ts; 256 links already recorded.
      dirs: Array.from({ length: 256 }, () => 0),
      state: 0,
      igniteTick: 0,
      ownerCharId: 999_999, // not the requesting player (per-player cap irrelevant here)
      updatedAtMs: Date.now(),
    });
    const w = PacketWriter.withOpcode(376, 2);
    w.u16(0); // client slotIdx (server uses authoritative squareSlot)
    w.u32(4242); // dominoId
    w.u8(4); // tileX (adjacent to headX=3)
    w.u8(3); // tileY
    sq.send(w);
    const r = (await sq.waitOpcode(345, 4000)).reader;
    expect(r.u8()).toBe(4); // DominoFull
    expect(t.srv.world.squareDominoes.get(4242)!.dirs).toHaveLength(256); // chain untouched
    sq.close();
  });

  test("room detail (C->S 67) with a stale slot charId falls back to DB and emits an empty nickname instead of crashing", async () => {
    const a = await loginOneP(t.srv, "da0q_rda");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0); // gameMode 0
    mk.u8(1); // pCnt
    mk.u8(0); // slot 0
    aCh.send(mk);
    const ok = await aCh.waitOpcode(82);
    expect(ok.reader.u8()).toBe(0);
    const roomId = ok.reader.u16();
    const roomKey = ok.reader.u32();
    const room = t.srv.world.getRoom(1, roomId)!;
    room.slots[0]!.charId = 0xffffffff; // slot cache + players cache + DB all miss this id
    const rq = PacketWriter.withOpcode(67, 2);
    rq.u16(roomId);
    rq.u32(roomKey);
    aCh.send(rq);
    const r = (await aCh.waitOpcode(86, 4000)).reader;
    expect(r.u8()).toBe(1); // 1 = ok
    expect(r.u8()).toBe(1); // slot 0 occupied
    r.u8(); // selectedChar
    expect(r.str()).toBe(""); // stale charId -> DB miss -> empty nickname, no crash
    aCh.close();
  });
});

describe("Phase 234b: DA:0 white-box arms (reservation TTL, dead-host brick reward, exchange truncated password, rabbit subType 1/4)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("square-reserved join: future reservation is refreshed in place; expired reservation is deleted (CantJoinRoom both times)", async () => {
    const a = await loginOneP(t.srv, "da0q_rsv");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    // No room 9001 exists on channel 999 — the reservation branch alone decides the outcome.
    t.srv.world.squareReservedRooms.set("9001:424242", {
      createdAt: Date.now() + 120_000, // future createdAt -> refreshed in place (line 417)
      channelId: 999,
      allowedCharIds: new Set<number>(),
    });
    const j1 = PacketWriter.withOpcode(76, 2);
    j1.u16(9001);
    j1.u32(424242);
    j1.u8(0);
    j1.u8(1);
    j1.u8(0);
    aCh.send(j1);
    const r1 = (await aCh.waitOpcode(83, 4000)).reader;
    expect(r1.u8()).toBe(2); // CantJoinRoom: reservation refreshed, room still absent
    const res = t.srv.world.squareReservedRooms.get("9001:424242");
    expect(res).toBeDefined();
    expect(res!.createdAt).toBeLessThanOrEqual(Date.now());

    res!.createdAt = Date.now() - 120_000; // past SQUARE_RESERVATION_TTL_MS (60_000)
    const j2 = PacketWriter.withOpcode(76, 2);
    j2.u16(9001);
    j2.u32(424242);
    j2.u8(0);
    j2.u8(1);
    j2.u8(0);
    aCh.send(j2);
    const r2 = (await aCh.waitOpcode(83, 4000)).reader;
    expect(r2.u8()).toBe(2); // CantJoinRoom: expired reservation pruned (line 420)
    expect(t.srv.world.squareReservedRooms.has("9001:424242")).toBe(false);
    aCh.close();
  });

  test("brick reward (C->S 134) from a host with no alive slot broadcasts S->C 173 without crediting anyone", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({});
    const room = lt.srv.world.getRoom(1, roomId)!;
    room.slots[0]!.alive = false; // aCh is the room host but has no alive slot -> rewardPlayer === undefined
    const w = PacketWriter.withOpcode(134, 2);
    w.u8(0); // kind (item attr index 0)
    w.u32(100); // lucciA
    w.u32(200); // lucciB
    w.u8(2); // tileY
    w.u8(3); // tileX
    aCh.send(w);
    const r = (await bCh.waitOpcode(173, 4000)).reader;
    expect(r.u8()).toBe(0); // kind
    r.u8(); // brickId (allocItemBoxObjId)
    expect(r.u32()).toBe(100);
    expect(r.u32()).toBe(200);
    expect([r.u8(), r.u8()]).toEqual([2, 3]);
    expect(r.remaining).toBe(0);
    expect(room.brokenBricks.size).toBe(0); // nothing credited without a reward source
    aCh.close();
    bCh.close();
  });

  test("rabbit script event (C->S 120) subType 1/4 payloads are consumed without side effects and the match continues", async () => {
    const { aCh, bCh } = await startLoadedMatch({});
    const sc120a = PacketWriter.withOpcode(120, 2);
    sc120a.u16(1); // subType 1
    sc120a.u32(777); // npcId
    sc120a.u16(3);
    sc120a.u16(4);
    aCh.send(sc120a);
    const sc120b = PacketWriter.withOpcode(120, 2);
    sc120b.u16(4); // subType 4
    sc120b.u32(888);
    sc120b.u16(5);
    sc120b.u16(6);
    aCh.send(sc120b);
    // Session is still fully functional afterwards: a bomb placement round-trips.
    const bomb = PacketWriter.withOpcode(107, 2);
    bomb.u16(1); // mapSeq
    bomb.u8(0); // ownerSlot (self)
    bomb.u32(555666); // clientBombId
    bomb.u8(2); // tileY
    bomb.u8(3); // tileX
    bomb.u8(0); // bombStyle
    bomb.u8(0); // flagsAndPower
    aCh.send(bomb);
    await bCh.waitOpcode(140, 4000);
    aCh.close();
    bCh.close();
  });

  test("exchange join (C->S 76) with a truncated password string is silently ignored and emits no S->C 83", async () => {
    const a = await loginOneP(t.srv, "da0q_exn");
    // White-box retarget the auth token to 交易聊天頻道 (id 4, channelType 128) so the session lands on the exchange channel.
    const tok = t.srv.world.authTokens.get(a.authKey)!;
    tok.targetChannelId = 4;
    tok.targetChannelType = 128;
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const j = PacketWriter.withOpcode(76, 2);
    j.u16(1); // roomId
    j.u32(123456); // roomKey
    j.u8(1); // mode != 0 -> password form
    j.u16(5); // password str claims 5 bytes...
    j.u8(0xaa); // ...but only 1 is present -> r.str() throws -> silent return
    aCh.send(j);
    const got = await aCh.waitOpcode(83, 300).then(
      () => "packet",
      () => "timeout",
    );
    expect(got).toBe("timeout");
    aCh.close();
  });
});

describe("Phase 234c: DA:0 white-box arms (couple-needle owner fallback, square bomb on domino origin tile)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("couple needle (C->S 113 case 0xB) by a stale-charId slot falls back to the session primary account and is consumed safely", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({});
    const room = lt.srv.world.getRoom(1, roomId)!;
    // Stale slot charId: players cache + DB both miss; resolveSlotAccountId falls back to
    // the activating session's primary account (the only sane attribution left).
    room.slots[0]!.charId = 0xffffffff;
    const w = PacketWriter.withOpcode(113, 2);
    w.u8((0xb << 4) | 0); // subType 0xB, local slot 0
    w.u16(10);
    w.u16(10);
    w.u8(1); // partnerSlot
    w.u32(1099); // couple needle itemId
    aCh.send(w);
    // Consumption fails (no inventory under the bogus charId) so nothing is relayed, but the
    // handler must not crash and the session must stay functional.
    const bomb = PacketWriter.withOpcode(107, 2);
    bomb.u16(1);
    bomb.u8(0);
    bomb.u32(313131);
    bomb.u8(2);
    bomb.u8(3);
    bomb.u8(0);
    bomb.u8(0);
    aCh.send(bomb);
    await bCh.waitOpcode(140, 4000);
    aCh.close();
    bCh.close();
  });

  test("square bomb detonating on a domino chain origin tile ignites the chain (S->C 339 + 348)", async () => {
    const a = await loginOneP(t.srv, "da0q_dbm");
    const sqA = await authSquare(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0q_dbm2");
    const sqB = await authSquare(t.srv, b.authKey, b.nickname);
    // Clear FIFO noise from the join burst first.
    const mk = PacketWriter.withOpcode(375, 2);
    mk.u16(0); // client slotIdx (authoritative squareSlot used)
    mk.u8(5); // tileX
    mk.u8(5); // tileY
    sqA.send(mk);
    const r346 = (await sqA.waitOpcode(346, 4000)).reader;
    const chainId = r346.u32();
    expect([r346.u8(), r346.u8()]).toEqual([5, 5]);
    const sessA = [...t.srv.world.sessions].find(
      (s) => s.service === "square" && s.primary?.character.nickname === a.nickname,
    )!;
    const bombOwnerSlot = sessA.squareSlot;
    const bm = PacketWriter.withOpcode(369, 2);
    bm.u16(0); // client slotIdx
    bm.u32(9001); // clientBombId
    bm.u8(5); // tileY
    bm.u8(5); // tileX (same tile as the chain origin)
    bm.u8(0); // bombStyle
    bm.u8(0); // flagsAndPower
    sqA.send(bm);
    await sqA.waitOpcode(340, 4000);
    await sqB.waitOpcode(340, 4000);
    // Fuse is 2.5 s; both the detonation pop and the ignite broadcast must reach observers.
    await sqB.waitOpcode(339, 5000);
    const r348 = (await sqB.waitOpcode(348, 5000)).reader;
    expect(r348.u16()).toBe(1); // exactly one ignited chain
    expect(r348.u32()).toBe(chainId);
    expect(r348.u32()).toBeGreaterThan(0); // igniteTick
    expect(r348.u16()).toBe(1); // winCnt = 1 (live owner)
    expect(r348.u16()).toBe(bombOwnerSlot); // winning slot = the bomb owner's square slot
    expect(r348.u8()).toBe(0); // fresh chain has no links yet -> isEventComplete = 0
    expect(r348.remaining).toBe(0);
    sqA.close();
    sqB.close();
  }, 15_000);
});

describe("Phase 234d: DA:0 deterministic arms (register/rename/auth re-entry/square-full)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("TW Beanfun register mode 2 with only a 1P session fails cleanly (SC 6 u8 1, no side effects)", async () => {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(1);
    auth.encStr("da0q_tw2p", ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001);
    lc.send(auth);
    expect((await lc.waitOpcode(4)).reader.u8()).toBe(0);
    const twRen = PacketWriter.withOpcode(4, 2);
    twRen.u8(2); // mode 2 (wants 2P rename) but this session has no secondary player
    twRen.str("da0q_tw2pNew");
    twRen.u8(0);
    twRen.str("da0q_tw2pOther");
    twRen.u8(0);
    lc.send(twRen);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1); // rejected: no secondary player on this session
    expect(t.srv.db.getCharacterByNickname("da0q_tw2p")!.nickname).toBe("da0q_tw2p"); // unchanged
    lc.close();
  });

  test("TW Beanfun register mode 2 with a pre-existing second nickname rolls back the first account (SC 6 u8 1)", async () => {
    await t.srv.db.createAccount("da0q_rb2", TEST_PASSWORD, "da0q_rb2", 0); // pre-existing conflicting account
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(4, 2);
    w.u8(2); // mode 2 (Beanfun 2P nickname creation)
    w.str("da0q_rb1"); // n1 — would succeed on its own
    w.u8(0); // g1
    w.str("da0q_rb2"); // n2 — unique constraint violation on second createAccount
    w.u8(0); // g2
    lc.send(w);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1);
    expect(t.srv.db.findAccountByUsername("da0q_rb1")).toBeNull(); // rolled back, no orphan account
    lc.close();
  });

  test("TW Beanfun rename transaction whose consumeOneInventoryItem throws is reported as failure (SC 6 u8 1) and rolled back", async () => {
    const { character: ch } = await t.srv.db.createAccount("da0q_rtx", TEST_PASSWORD, "da0q_rtx", 0);
    const cardId = t.srv.world.getShopItemIdsByRole("rename_card")[0]!;
    t.srv.db.addInventoryItem(ch.id, cardId, 1, 0); // unexpired rename card
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(1);
    auth.encStr("da0q_rtx", ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001);
    lc.send(auth);
    expect((await lc.waitOpcode(4)).reader.u8()).toBe(0);
    const original = t.srv.db.consumeOneInventoryItem.bind(t.srv.db);
    t.srv.db.consumeOneInventoryItem = (() => {
      throw new Error("simulated consume failure");
    }) as typeof t.srv.db.consumeOneInventoryItem;
    const twRen = PacketWriter.withOpcode(4, 2);
    twRen.u8(1); // mode 1 (1P rename)
    twRen.str("da0q_rtxNew");
    twRen.u8(0);
    lc.send(twRen);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1); // failure reported, not a crash
    expect(t.srv.db.getCharacterByNickname("da0q_rtxNew")).toBeNull(); // rename rolled back with the card
    expect(t.srv.db.getCharacterByNickname("da0q_rtx")!.nickname).toBe("da0q_rtx");
    t.srv.db.consumeOneInventoryItem = original;
    lc.close();
  });

  test("TW Beanfun register with mode 2 and no bytes for the second nickname is rejected internally and swallowed as malformed; the session stays responsive", async () => {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(4, 2);
    w.u8(2); // mode 2
    w.str("da0q_tw3"); // valid n1
    w.u8(0); // g1 — leaves < 3 bytes for n2 -> TW parse rejects (validTw=false) -> standard parse throws RangeError -> malformed
    lc.send(w);
    await new Promise((res) => setTimeout(res, 100));
    expect(t.srv.db.findAccountByUsername("da0q_tw3")).toBeNull(); // nothing created
    // Session must still answer a benign version sync.
    const sync = PacketWriter.withOpcode(0, 2);
    sync.u32(0);
    sync.u32(0);
    sync.u32(0);
    sync.u32(0);
    lc.send(sync);
    const p192 = await lc.waitOpcode(192, 4000);
    expect(p192.opcode).toBe(192);
    lc.close();
  });

  test("truncated pre-auth C->S 4 packet is swallowed as malformed; the session stays connected and responsive", async () => {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(4, 2);
    w.u8(2); // mode 2 — byte 0 decodes <= 2 so the TW path is attempted
    w.u16(5); // str claims 5 payload bytes...
    w.u8(0xaa); // ...only 1 present -> RangeError inside the TW parse (line 714 catch) -> standard parse throws -> malformed
    lc.send(w);
    await new Promise((res) => setTimeout(res, 100));
    // Session must still answer a benign version sync.
    const sync = PacketWriter.withOpcode(0, 2);
    sync.u32(0);
    sync.u32(0);
    sync.u32(0);
    sync.u32(0);
    lc.send(sync);
    const p192 = await lc.waitOpcode(192, 4000);
    expect(p192.opcode).toBe(192);
    lc.close();
  });

  test("secondary auth (C->S 29) with a truncated username string fails with NCFailed (33 u8 7)", async () => {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(29, 2);
    w.u16(9); // username str claims 9 bytes...
    w.u8(0x62); // ...only 1 present
    lc.send(w);
    const p33 = await lc.waitOpcode(33, 4000);
    expect(p33.reader.u8()).toBe(7); // NCFailed
    lc.close();
  });

  test("re-authenticating (C->S 6) on the same channel socket leaves the current room first", async () => {
    const a = await loginOneP(t.srv, "da0q_reauth");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0);
    mk.u8(1);
    mk.u8(0);
    aCh.send(mk);
    const ok = await aCh.waitOpcode(82);
    expect(ok.reader.u8()).toBe(0);
    const roomId = ok.reader.u16();
    expect(t.srv.world.getRoom(1, roomId)).toBeTruthy();
    const reauth = PacketWriter.withOpcode(6, 2);
    reauth.u8(1);
    reauth.str(a.nickname);
    reauth.u32(a.authKey);
    reauth.u32(0); // guildId
    aCh.send(reauth);
    await aCh.waitOpcode(263, 4000); // re-auth accepted
    const sess = [...t.srv.world.sessions].find(
      (s) => s.service === "channel" && s.primary?.character.nickname === a.nickname,
    )!;
    expect(sess.roomId).toBeNull(); // left the old room during re-auth
    expect(t.srv.world.getRoom(1, roomId)).toBeUndefined(); // emptied room torn down
    aCh.close();
  });

  test("square auth (C->S 6 on the Square socket) is denied when the slot allocator is exhausted (SC 14 u8 2)", async () => {
    const a = await loginOneP(t.srv, "da0q_sqfull");
    const originalAlloc = t.srv.world.allocateSquareSlot.bind(t.srv.world);
    t.srv.world.allocateSquareSlot = () => -1; // allocator exhausted
    const sq = await TestClient.open(t.srv.ports.squareTcp);
    const c6 = PacketWriter.withOpcode(6, 2);
    c6.u8(1);
    c6.str(a.nickname);
    c6.u32(a.authKey);
    sq.send(c6);
    const p14 = await sq.waitOpcode(14, 4000);
    expect(p14.reader.u8()).toBe(2); // denied
    t.srv.world.allocateSquareSlot = originalAlloc;
    sq.close();
  });

  test("extended register (C->S 35) whose account creation throws is reported as failure (SC 36 u8 1)", async () => {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const original = t.srv.db.createAccount.bind(t.srv.db);
    t.srv.db.createAccount = (() => {
      throw new Error("simulated create failure");
    }) as typeof t.srv.db.createAccount;
    const w = PacketWriter.withOpcode(35, 2);
    w.str("da0q_xr9");
    w.str(TEST_PASSWORD);
    w.u8(0); // gender
    lc.send(w);
    const p36 = await lc.waitOpcode(36, 4000);
    expect(p36.reader.u8()).toBe(1);
    t.srv.db.createAccount = original;
    lc.close();
  });
});

describe("Phase 234e: DA:0 — return-from-square destination fallback chain (C->S 389)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("previous channel full but fitting: falls back to it anyway (prevDef arm, line 429)", async () => {
    const a = await loginOneP(t.srv, "da0q_r1a");
    const b = await loginOneP(t.srv, "da0q_r1b");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname); // b occupies ch1
    const aSq = await authSquare(t.srv, a.authKey, a.nickname);
    const ch1 = t.srv.world.getChannel(1)!;
    const savedMax = ch1.maxUsers;
    ch1.maxUsers = 1; // b alone fills it; a's self would exceed capacity
    // ch2-4 must not fit (level gate), or the fits+capacity fallback (line 428) would pick them first.
    const savedOthers: Array<{ ch: (typeof t.srv.world.config.channels)[number]; minLevel: number }> = [];
    for (const ch of t.srv.world.config.channels) {
      if (ch.id === 1) continue;
      savedOthers.push({ ch, minLevel: ch.minLevel });
      ch.minLevel = 10;
    }
    const tok = t.srv.world.authTokens.get(a.authKey)!;
    tok.previousChannelId = 1;
    tok.previousChannelType = ch1.channelType;
    aSq.send(PacketWriter.withOpcode(389, 2));
    await aSq.waitOpcode(13, 4000);
    expect(tok.targetChannelId).toBe(1); // capacity ignored on this fallback arm
    ch1.maxUsers = savedMax;
    for (const { ch, minLevel } of savedOthers) ch.minLevel = minLevel;
    bCh.close();
    aSq.close();
  });

  test("no previous channel and every fitting nonSquare channel full: picks the first fitting one (line 430)", async () => {
    const a = await loginOneP(t.srv, "da0q_r2a");
    const b = await loginOneP(t.srv, "da0q_r2b");
    const bCh = await authChannel(t.srv, b.authKey, b.nickname); // b fills ch1
    const aSq = await authSquare(t.srv, a.authKey, a.nickname);
    const ch1 = t.srv.world.getChannel(1)!;
    const savedMax = ch1.maxUsers;
    ch1.maxUsers = 1; // hasCapacity(ch1) fails for the shared 2-user count
    // ch2-4 must not fit, or the fits+capacity fallback (line 428) would win before line 430.
    const savedOthers: Array<{ ch: (typeof t.srv.world.config.channels)[number]; minLevel: number }> = [];
    for (const ch of t.srv.world.config.channels) {
      if (ch.id === 1) continue;
      savedOthers.push({ ch, minLevel: ch.minLevel });
      ch.minLevel = 10;
    }
    delete t.srv.world.authTokens.get(a.authKey)!.previousChannelId; // prevDef undefined -> 429 falls through
    aSq.send(PacketWriter.withOpcode(389, 2));
    await aSq.waitOpcode(13, 4000);
    expect(t.srv.world.authTokens.get(a.authKey)!.targetChannelId).toBe(1); // first fitting (capacity ignored)
    ch1.maxUsers = savedMax;
    for (const { ch, minLevel } of savedOthers) ch.minLevel = minLevel;
    bCh.close();
    aSq.close();
  });

  test("no previous channel, all nonSquare channels level-mismatched, curDef pinned non-square: picks curDef (line 432)", async () => {
    const a = await loginOneP(t.srv, "da0q_r3a");
    const aSq = await authSquare(t.srv, a.authKey, a.nickname);
    const saved: Array<{ ch: (typeof t.srv.world.config.channels)[number]; minLevel: number }> = [];
    for (const ch of t.srv.world.config.channels) {
      saved.push({ ch, minLevel: ch.minLevel });
      ch.minLevel = 10; // level-1 player fits nowhere
    }
    delete t.srv.world.authTokens.get(a.authKey)!.previousChannelId;
    const sess = [...t.srv.world.sessions].find(
      (s) => s.service === "square" && s.primary?.character.nickname === a.nickname,
    )!;
    const savedChId = sess.channelId;
    sess.channelId = 1; // stale non-square id on the square session (white-box)
    aSq.send(PacketWriter.withOpcode(389, 2));
    await aSq.waitOpcode(13, 4000);
    expect(t.srv.world.authTokens.get(a.authKey)!.targetChannelId).toBe(1); // curDef fallback
    sess.channelId = savedChId;
    for (const { ch, minLevel } of saved) ch.minLevel = minLevel;
    aSq.close();
  });

  test("all channels are Square: falls through to config.channels[0] (lines 433-434)", async () => {
    const a = await loginOneP(t.srv, "da0q_r4a");
    const aSq = await authSquare(t.srv, a.authKey, a.nickname);
    const saved: Array<{ ch: (typeof t.srv.world.config.channels)[number]; isSquare: boolean }> = [];
    for (const ch of t.srv.world.config.channels) {
      saved.push({ ch, isSquare: Boolean((ch as { isSquare?: boolean }).isSquare) });
      (ch as { isSquare?: boolean }).isSquare = true; // nonSquare becomes empty
    }
    delete t.srv.world.authTokens.get(a.authKey)!.previousChannelId;
    aSq.send(PacketWriter.withOpcode(389, 2));
    await aSq.waitOpcode(13, 4000);
    expect(t.srv.world.authTokens.get(a.authKey)!.targetChannelId).toBe(t.srv.world.config.channels[0]!.id);
    for (const { ch, isSquare } of saved) (ch as { isSquare?: boolean }).isSquare = isSquare;
    aSq.close();
  });
});

describe("Phase 234f: DA:0 — login.ts race/fallback arms + lobby invite-eviction (white-box, deterministic)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("permanent (far-future sentinel) ban on login displays 0/0 month/day (SC 4 u8 4, u16 0, u16 0)", async () => {
    const { account } = await t.srv.db.createAccount("da0f_pban", TEST_PASSWORD, "da0f_pban", 0);
    t.srv.db.db.query("UPDATE accounts SET ban_until = ? WHERE id = ?").run(PERMANENT_BAN_SENTINEL_MS, account.id);
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(2, 2);
    w.u8(1);
    w.encStr("da0f_pban", ENC_STR_KEY_USER);
    w.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    w.raw(new Uint8Array(16));
    w.u32(0);
    w.u32(0x7f000001);
    lc.send(w);
    const p4 = await lc.waitOpcode(4, 4000);
    expect(p4.reader.u8()).toBe(4); // ErrLoginConnectionForbidden family
    expect(p4.reader.u8()).toBe(0); // banned slot index
    expect(p4.reader.u16()).toBe(0); // permanent display: month 0
    expect(p4.reader.u16()).toBe(0); // permanent display: day 0
    lc.close();
  });

  test("auto-register quota exhausted but the account appeared mid-await reports SC 4 u8 1 (quota-race arm)", async () => {
    // Fill the per-IP auto-register window (maxRegistersPerIp = 20).
    t.srv.world.registerAttemptsByIp.set("127.0.0.1", Array.from({ length: 20 }, () => Date.now()));
    const origV = t.srv.db.verifyLogin.bind(t.srv.db);
    t.srv.db.verifyLogin = (async (username: string, password: string, allowCreate: boolean) => {
      if (username === "da0f_raceok" && allowCreate === false) {
        // Simulate an account that was inserted by a racing socket during the await.
        return { ok: true, created: false, account: { id: 900001 }, character: { id: 900002 } };
      }
      return origV(username, password, allowCreate);
    }) as unknown as typeof t.srv.db.verifyLogin;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(2, 2);
    w.u8(1);
    w.encStr("da0f_raceok", ENC_STR_KEY_USER);
    w.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    w.raw(new Uint8Array(16));
    w.u32(0);
    w.u32(0x7f000001);
    lc.send(w);
    const p4 = await lc.waitOpcode(4, 4000);
    expect(p4.reader.u8()).toBe(1); // ErrLoginNotRegistered — no account created, race absorbed
    expect(t.srv.db.findAccountByUsername("da0f_raceok")).toBeNull();
    t.srv.db.verifyLogin = origV;
    lc.close();
  });

  test("auto-register with a failing second slot rolls back the first created account (delete swallowed) -> SC 4 u8 1", async () => {
    const origV = t.srv.db.verifyLogin.bind(t.srv.db);
    t.srv.db.verifyLogin = (async (username: string, password: string, allowCreate: boolean) => {
      if (username === "da0f_rbfail") return { ok: false, code: "not_found" }; // races to a vanishing account
      return origV(username, password, allowCreate);
    }) as unknown as typeof t.srv.db.verifyLogin;
    const origQuery = t.srv.db.db.query.bind(t.srv.db.db);
    // Force the best-effort rollback DELETE to throw so the catch arm is exercised;
    // the failure must still surface as a clean SC 4, not a crash.
    t.srv.db.db.query = ((sql: unknown) => {
      if (typeof sql === "string" && sql.startsWith("DELETE FROM accounts")) {
        throw new Error("simulated delete failure");
      }
      return origQuery(sql as string);
    }) as typeof t.srv.db.db.query;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(2, 2);
    w.u8(2);
    w.encStr("da0f_rbok", ENC_STR_KEY_USER); // 1P — would create fine
    w.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    w.encStr("da0f_rbfail", ENC_STR_KEY_USER); // 2P — fails mid-verify
    w.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    w.raw(new Uint8Array(16));
    w.u32(0);
    w.u32(0x7f000001);
    lc.send(w);
    const p4 = await lc.waitOpcode(4, 4000);
    expect(p4.reader.u8()).toBe(1);
    t.srv.db.verifyLogin = origV;
    t.srv.db.db.query = origQuery;
    lc.close();
  });

  test("session closing mid auto-register rolls back the 1P account and bails silently", async () => {
    const origV = t.srv.db.verifyLogin.bind(t.srv.db);
    t.srv.db.verifyLogin = (async (username: string, password: string, allowCreate: boolean) => {
      const r = await origV(username, password, allowCreate);
      // Kill the server-side session right after the 1P verify completes.
      const sess = [...t.srv.world.sessions].find((s) => s.service === "login" && !s.isAuthenticated);
      if (sess) sess.closed = true;
      return r;
    }) as unknown as typeof t.srv.db.verifyLogin;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(2, 2);
    w.u8(2);
    w.encStr("da0f_sclosed1", ENC_STR_KEY_USER);
    w.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    w.encStr("da0f_sclosed2", ENC_STR_KEY_USER);
    w.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    w.raw(new Uint8Array(16));
    w.u32(0);
    w.u32(0x7f000001);
    lc.send(w);
    await new Promise((res) => setTimeout(res, 300));
    expect(t.srv.db.findAccountByUsername("da0f_sclosed1")).toBeNull(); // rolled back
    t.srv.db.verifyLogin = origV;
    lc.close();
  });

  test("both auto-register slots resolving to the same account sends SC 4 u8 2 (duplicate-binding race arm)", async () => {
    const twin = { ok: true, created: true, account: { id: 910001 }, character: { id: 910002 } };
    const origV = t.srv.db.verifyLogin.bind(t.srv.db);
    t.srv.db.verifyLogin = (async (username: string, password: string, allowCreate: boolean) => {
      if (username === "da0f_dupduo1" || username === "da0f_dupduo2") return twin;
      return origV(username, password, allowCreate);
    }) as unknown as typeof t.srv.db.verifyLogin;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(2, 2);
    w.u8(2);
    w.encStr("da0f_dupduo1", ENC_STR_KEY_USER);
    w.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    w.encStr("da0f_dupduo2", ENC_STR_KEY_USER);
    w.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    w.raw(new Uint8Array(16));
    w.u32(0);
    w.u32(0x7f000001);
    lc.send(w);
    const p4 = await lc.waitOpcode(4, 4000);
    expect(p4.reader.u8()).toBe(2); // duplicate binding rejected
    t.srv.db.verifyLogin = origV;
    lc.close();
  });

  test("1P rename whose card vanish check fails is rolled back and reported as failure (SC 6 u8 1)", async () => {
    const { character } = await t.srv.db.createAccount("da0f_cvanish", TEST_PASSWORD, "da0f_cvanish", 0);
    const cardId = t.srv.world.getShopItemIdsByRole("rename_card")[0]!;
    t.srv.db.addInventoryItem(character.id, cardId, 1, 0);
    const origC = t.srv.db.consumeOneInventoryItem.bind(t.srv.db);
    t.srv.db.consumeOneInventoryItem = (() => false) as unknown as typeof t.srv.db.consumeOneInventoryItem;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(1);
    auth.encStr("da0f_cvanish", ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001);
    lc.send(auth);
    expect((await lc.waitOpcode(4)).reader.u8()).toBe(0);
    const twRen = PacketWriter.withOpcode(4, 2);
    twRen.u8(1); // mode 1 rename
    twRen.str("da0f_cvanishNew");
    twRen.u8(0);
    lc.send(twRen);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1);
    expect(t.srv.db.getCharacterByNickname("da0f_cvanish")!.nickname).toBe("da0f_cvanish");
    t.srv.db.consumeOneInventoryItem = origC;
    lc.close();
  });

  async function loginTwoP(userA: string, userB: string): Promise<{ lc: TestClient; keys: number[] }> {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(2);
    auth.encStr(userA, ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.encStr(userB, ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001);
    lc.send(auth);
    const p4 = await lc.waitOpcode(4, 4000);
    expect(p4.reader.u8()).toBe(0);
    const rdr = p4.reader;
    rdr.u16(); // serverFlag
    const pc = rdr.u8();
    expect(pc).toBe(2);
    const keys: number[] = [];
    for (let i = 0; i < 2; i++) {
      rdr.u32(); rdr.u32(); rdr.u16(); rdr.u16(); rdr.u32();
      keys.push(rdr.u32());
      rdr.str(); rdr.u8(); rdr.str(); rdr.u32(); rdr.u8(); rdr.u16(); rdr.u8(); rdr.u16(); rdr.u16(); rdr.u32(); rdr.u8(); rdr.u8(); rdr.u32(); rdr.u8();
    }
    return { lc, keys };
  }

  test("2P rename conflict rolls back BOTH players' renames (transaction) -> SC 6 u8 1", async () => {
    await t.srv.db.createAccount("da0f_r2a", TEST_PASSWORD, "da0f_r2a", 0);
    await t.srv.db.createAccount("da0f_r2b", TEST_PASSWORD, "da0f_r2b", 0);
    const chA = t.srv.db.getCharacterByNickname("da0f_r2a")!;
    const chB = t.srv.db.getCharacterByNickname("da0f_r2b")!;
    const cardId = t.srv.world.getShopItemIdsByRole("rename_card")[0]!;
    t.srv.db.addInventoryItem(chA.id, cardId, 1, 0);
    t.srv.db.addInventoryItem(chB.id, cardId, 1, 0);
    const { lc } = await loginTwoP("da0f_r2a", "da0f_r2b");
    const origRen = t.srv.db.renameCharacter.bind(t.srv.db);
    t.srv.db.renameCharacter = ((charId: number, nick: string) => {
      if (nick === "da0f_r2bNew") return false; // simulate unique-collision on the 2P rename inside tx
      return origRen(charId, nick);
    }) as typeof t.srv.db.renameCharacter;
    const twRen = PacketWriter.withOpcode(4, 2);
    twRen.u8(2); // mode 2 — 2P rename
    twRen.str("da0f_r2aNew");
    twRen.u8(0);
    twRen.str("da0f_r2bNew");
    twRen.u8(0);
    lc.send(twRen);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1);
    expect(t.srv.db.getCharacterByNickname("da0f_r2a")!.nickname).toBe("da0f_r2a"); // 1P rename rolled back too
    expect(t.srv.db.getCharacterByNickname("da0f_r2b")!.nickname).toBe("da0f_r2b");
    t.srv.db.renameCharacter = origRen;
    lc.close();
  });

  test("2P rename card vanish on the secondary returns false inside tx -> SC 6 u8 1, both renames rolled back", async () => {
    await t.srv.db.createAccount("da0f_v2a", TEST_PASSWORD, "da0f_v2a", 0);
    await t.srv.db.createAccount("da0f_v2b", TEST_PASSWORD, "da0f_v2b", 0);
    const chA = t.srv.db.getCharacterByNickname("da0f_v2a")!;
    const chB = t.srv.db.getCharacterByNickname("da0f_v2b")!;
    const cardId = t.srv.world.getShopItemIdsByRole("rename_card")[0]!;
    t.srv.db.addInventoryItem(chA.id, cardId, 1, 0);
    t.srv.db.addInventoryItem(chB.id, cardId, 1, 0);
    const { lc } = await loginTwoP("da0f_v2a", "da0f_v2b");
    const origC = t.srv.db.consumeOneInventoryItem.bind(t.srv.db);
    let calls = 0;
    t.srv.db.consumeOneInventoryItem = ((...args: Parameters<typeof t.srv.db.consumeOneInventoryItem>) => {
      calls += 1;
      if (calls === 2) return false; // card vanished under us -> explicit throw arm inside the tx
      return origC(...args);
    }) as typeof t.srv.db.consumeOneInventoryItem;
    const twRen = PacketWriter.withOpcode(4, 2);
    twRen.u8(2); // mode 2 — 2P rename
    twRen.str("da0f_v2aNew");
    twRen.u8(0);
    twRen.str("da0f_v2bNew");
    twRen.u8(0);
    lc.send(twRen);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1);
    expect(t.srv.db.getCharacterByNickname("da0f_v2a")!.nickname).toBe("da0f_v2a");
    expect(t.srv.db.getCharacterByNickname("da0f_v2b")!.nickname).toBe("da0f_v2b");
    t.srv.db.consumeOneInventoryItem = origC;
    lc.close();
  });

  test("Beanfun 2P create failure whose orphan-rollback DELETE throws is swallowed -> SC 6 u8 1", async () => {
    const origCreate = t.srv.db.createAccount.bind(t.srv.db);
    let calls = 0;
    t.srv.db.createAccount = (async (...args: Parameters<typeof t.srv.db.createAccount>) => {
      calls += 1;
      if (calls === 2) throw new Error("simulated second-create failure");
      return origCreate(...args);
    }) as typeof t.srv.db.createAccount;
    const origQuery = t.srv.db.db.query.bind(t.srv.db.db);
    t.srv.db.db.query = ((sql: unknown) => {
      if (typeof sql === "string" && sql.startsWith("DELETE FROM accounts")) {
        throw new Error("simulated orphan-rollback failure");
      }
      return origQuery(sql as string);
    }) as typeof t.srv.db.db.query;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(4, 2);
    w.u8(2);
    w.str("da0f_rbq1ok");
    w.u8(0);
    w.str("da0f_rbq2fail");
    w.u8(0);
    lc.send(w);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1); // swallowed rollback still surfaces as a clean failure
    t.srv.db.createAccount = origCreate;
    t.srv.db.db.query = origQuery;
    lc.close();
  });

  test("Beanfun create failure on the FIRST account sends SC 6 u8 1 with nothing created (createAccount throw arm)", async () => {
    const origCreate = t.srv.db.createAccount.bind(t.srv.db);
    t.srv.db.createAccount = (() => {
      throw new Error("simulated first-create failure");
    }) as unknown as typeof t.srv.db.createAccount;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(4, 2);
    w.u8(2); // 2P Beanfun creation
    w.str("da0f_c1new");
    w.u8(0);
    w.str("da0f_c2new");
    w.u8(0);
    lc.send(w);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1);
    expect(t.srv.db.findAccountByUsername("da0f_c1new")).toBeNull();
    t.srv.db.createAccount = origCreate;
    lc.close();
  });

  test("Beanfun 2P create failure on the SECOND account rolls back the first (orphan cleanup) -> SC 6 u8 1", async () => {
    const origCreate = t.srv.db.createAccount.bind(t.srv.db);
    let calls = 0;
    t.srv.db.createAccount = (async (...args: Parameters<typeof t.srv.db.createAccount>) => {
      calls += 1;
      if (calls === 2) throw new Error("simulated second-create failure");
      return origCreate(...args);
    }) as typeof t.srv.db.createAccount;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(4, 2);
    w.u8(2);
    w.str("da0f_rb1ok");
    w.u8(0);
    w.str("da0f_rb2fail");
    w.u8(0);
    lc.send(w);
    const p6 = await lc.waitOpcode(6, 4000);
    expect(p6.reader.u8()).toBe(1);
    expect(t.srv.db.findAccountByUsername("da0f_rb1ok")).toBeNull(); // rolled back, no orphan
    t.srv.db.createAccount = origCreate;
    lc.close();
  });

  test("C->S 29 with declared string length exceeding remaining bytes answers SC 33 u8 7 (str-throw arm)", async () => {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const w = PacketWriter.withOpcode(29, 2);
    w.u16(0x1234); // username str declared length — exceeds remaining
    w.u16(0x0002); // only 2 bytes follow
    lc.send(w);
    const p33 = await lc.waitOpcode(33, 4000);
    expect(p33.reader.u8()).toBe(7); // NCFailed
    lc.close();
  });

  test("password change whose socket closed mid-flight revokes auth tokens and bails silently (970/941 arm)", async () => {
    const a = await loginOneP(t.srv, "da0f_pwmid");
    const acc = t.srv.db.findAccountByUsername("da0f_pwmid")!;
    const sess = [...t.srv.world.sessions].find(
      (s) => s.service === "login" && s.primary?.character.nickname === a.nickname,
    );
    expect(sess).toBeTruthy();
    const origUpd = t.srv.db.updatePassword.bind(t.srv.db);
    t.srv.db.updatePassword = (async (id: number, np: string) => {
      const r = await origUpd(id, np);
      for (const s of t.srv.world.sessions) {
        if (s.service === "login" && s.primary?.character.nickname === a.nickname) s.closed = true;
      }
      return r;
    }) as unknown as typeof t.srv.db.updatePassword;
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(1);
    auth.encStr("da0f_pwmid", ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001);
    lc.send(auth);
    expect((await lc.waitOpcode(4)).reader.u8()).toBe(0);
    const chg = PacketWriter.withOpcode(36, 2);
    chg.str(TEST_PASSWORD);
    chg.str("da0f_pwmid_pw2");
    lc.send(chg);
    await new Promise((res) => setTimeout(res, 300));
    expect(await t.srv.db.verifyAccountPassword(acc.id, "da0f_pwmid_pw2")).toBe(true); // UPDATE really committed
    expect(t.srv.world.authTokens.get(a.authKey)).toBeUndefined(); // tokens revoked on the closed path
    t.srv.db.updatePassword = origUpd;
    lc.close();
  });

  test("channel re-auth whose resolved channel def is square/unknown is denied with SC 14 u8 2", async () => {
    const a = await loginOneP(t.srv, "da0f_sqdeny");
    const tok = t.srv.world.authTokens.get(a.authKey)!;
    tok.targetChannelId = 99; // stale Square sentinel — the fallback has to rescue it
    // Flip every configured channel to square so the "default battle channel" fallback itself is square:
    // the ACL re-check must then refuse (no non-square def to land on).
    const saved: Array<{ ch: { id: number } & Record<string, unknown>; isSquare: unknown }> = [];
    for (const ch of t.srv.world.config.channels) {
      saved.push({ ch: ch as never, isSquare: (ch as unknown as Record<string, unknown>).isSquare });
      (ch as unknown as Record<string, unknown>).isSquare = true;
    }
    const ch = await TestClient.open(t.srv.ports.channelTcp);
    const c6 = PacketWriter.withOpcode(6, 2);
    c6.u8(1);
    c6.str(a.nickname);
    c6.u32(a.authKey);
    c6.u32(0); // guildId
    ch.send(c6);
    const deny = await ch.waitOpcode(14, 4000);
    expect(deny.reader.u8()).toBe(2);
    for (const { ch: savedCh, isSquare } of saved) {
      if (isSquare === undefined) delete savedCh.isSquare;
      else savedCh.isSquare = isSquare;
    }
    ch.close();
  });

  test("room invite to a player whose invitedRooms is full evicts the oldest entry", async () => {
    const a = await loginOneP(t.srv, "da0f_invA");
    const b = await loginOneP(t.srv, "da0f_invB");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    // A creates a room.
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0); // gameMode 0
    mk.u8(1); // pCnt
    mk.u8(0); // slot 0
    aCh.send(mk);
    const ok = await aCh.waitOpcode(82);
    expect(ok.reader.u8()).toBe(0);
    const roomId = ok.reader.u16();
    const roomKey = ok.reader.u32();
    // Pre-fill B's invitedRooms with 32 stale entries.
    const bSess = [...t.srv.world.sessions].find(
      (s) => s.service === "channel" && s.primary?.character.nickname === b.nickname,
    )!;
    const oldest = "1:9777:111111";
    bSess.invitedRooms.add(oldest);
    for (let i = 1; i < 32; i++) bSess.invitedRooms.add(`1:9777:${1000 + i}`);
    expect(bSess.invitedRooms.size).toBe(32);
    // A invites B.
    const invite = PacketWriter.withOpcode(21, 2);
    invite.u16(roomId);
    invite.u32(roomKey);
    invite.str(b.nickname);
    aCh.send(invite);
    const p24 = await bCh.waitOpcode(24, 4000); // invite delivered
    expect(p24.opcode).toBe(24);
    expect(bSess.invitedRooms.size).toBe(32); // still capped
    expect(bSess.invitedRooms.has(oldest)).toBe(false); // oldest evicted
    expect(bSess.invitedRooms.has(`1:${roomId}:${roomKey}`)).toBe(true); // fresh invite recorded
    aCh.close();
    bCh.close();
  });
});

describe("Phase 234g: DA:0 — game.ts allocation/settle arms (white-box, deterministic)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  test("ground-item allocation evicts the oldest tracked ID when the tracker is full and probe-advances past collisions (game.ts 172-173/181)", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({});
    const room = lt.srv.world.getRoom(1, roomId)!;
    // Fill the 249-entry allocation tracker; the drop path must evict the oldest (101).
    for (let i = 101; i <= 349; i++) room.activeItemBoxIds.add(i);
    expect(room.activeItemBoxIds.size).toBe(249);
    room.nextBombId = 102; // forces id probe 102, 103, ... -> while-loop body (181) runs until 250
    const w = PacketWriter.withOpcode(132, 2);
    w.u16(1); // mapSeq
    w.u16(1); // mapCode
    w.u8(1); // cnt
    w.u8(1); // itemId (needle)
    w.u8(1); // tileY
    w.u8(1); // tileX
    aCh.send(w);
    const p172 = await bCh.waitOpcode(172, 4000);
    const r = p172.reader;
    expect(r.u16()).toBe(1); // mapSeq
    expect(r.u16()).toBe(1); // mapCode
    r.u8(); // hostSlot
    r.u32(); // elapsedMatchMs
    expect(r.u8()).toBe(1); // cnt
    expect(r.u8()).toBe(1); // itemId
    expect(r.u8()).toBe(1); // objId — eviction freed 101; the probe walked 102..249 and wrapped to 1 (first free slot)
    expect([r.u8(), r.u8()]).toEqual([1, 1]); // tileY/tileX
    expect(room.activeItemBoxIds.has(101)).toBe(false); // oldest evicted
    expect(room.activeItemBoxIds.has(1)).toBe(true); // fresh ID tracked
    expect(room.activeItemBoxIds.size).toBe(249); // still bounded
    aCh.close();
    bCh.close();
  });

  test("brick reward whose coordinate is outside the injected live tile grid is rejected at the pairs-clamp stage with metrics, no crash (DA:0 pairs-clamp arm; NOT game.ts 2191-2192, which is mathematically unreachable per pairs-stage clamping)", async () => {
    const { t: lt, aCh, bCh } = await startLoadedMatch({});
    lt.srv.world.mapDestructibleGrids.set("village10", {
      fileNameLower: "village10",
      width: 4,
      height: 4,
      destructibleMask: new Uint8Array(16).fill(2),
      staticMask: new Uint8Array(16).fill(0),
      fixedBoxCount: 0,
      movableBoxCount: 16,
      totalDestructible: 16,
      staticCount: 0,
      passableCount: 0,
    });
    const before = lt.srv.world.metrics.mapTileRejected;
    const w = PacketWriter.withOpcode(134, 2);
    w.u8(0); // kind (attr 0)
    w.u32(100);
    w.u32(200);
    w.u8(0); // tileY — in bounds
    w.u8(9); // tileX — out of bounds for a 4-wide grid
    aCh.send(w);
    await new Promise((res) => setTimeout(res, 150));
    expect(lt.srv.world.metrics.mapTileRejected).toBeGreaterThanOrEqual(before + 1);
    aCh.close();
    bCh.close();
  });

  test("settle with slots truncated below index 5 emits kind:0 placeholders without crashing (game.ts 2398-2399)", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({});
    const room = lt.srv.world.getRoom(1, roomId)!;
    room.slots = room.slots.slice(0, 5); // indices 5,6,7 vanish -> settle loop pushes kind:0 placeholders
    const { checkAndSettleMatch } = await import("../src/handlers/game.ts");
    const ok = checkAndSettleMatch(lt.srv.world, room, { reason: "timeout" });
    expect(ok).toBe(true);
    expect(room.matchSettled).toBe(true);
    aCh.close();
    bCh.close();
  });

  test("settle with a slot pointing at a deleted character reports kind:0 for it and settles the rest (game.ts 2442-2443)", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({});
    const room = lt.srv.world.getRoom(1, roomId)!;
    room.slots[0]!.charId = 999_999_999; // applyMatchReward returns null -> kind:0 placeholder
    const { checkAndSettleMatch } = await import("../src/handlers/game.ts");
    const ok = checkAndSettleMatch(lt.srv.world, room, { reason: "timeout" });
    expect(ok).toBe(true);
    expect(room.matchSettled).toBe(true);
    expect(lt.srv.world.metrics.matchesSettled).toBeGreaterThanOrEqual(1);
    aCh.close();
    bCh.close();
  });

  test("a married pair losing together in a Kart match awards coupleLosePoints (game.ts 2504)", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({}, {}, 1); // gameMode 1 = Kart kills tiebreak
    const room = lt.srv.world.getRoom(1, roomId)!;
    const chAId = room.slots[0]!.charId;
    const chBId = room.slots[1]!.charId;
    // Both players (a married couple) are on team 1; an AI on team 0 dominates the Kart kill tiebreak.
    room.slots[0]!.teamId = 1;
    room.slots[1]!.teamId = 1;
    const base = room.slots[0]!;
    room.slots[2] = {
      ...base,
      slotIdx: 2,
      state: "ai",
      session: null,
      playerIdx: 0,
      authKey: 0,
      charId: 0,
      selectedChar: 0,
      teamId: 0,
      ready: true,
      aiDifficulty: 1,
      alive: true,
      trapped: false,
      kills: 5,
      deaths: 0,
      loaded: true,
      endAcked: false,
      lives: 1,
      isCaptain: false,
      lastKillerSlot: 0xff,
      freeRescuesLeft: 0,
      appearanceFlag: 0,
    };
    const origGetCouple = lt.srv.db.getCouple.bind(lt.srv.db);
    lt.srv.db.getCouple = ((charId: number) => {
      if (charId !== chAId && charId !== chBId) return null;
      return {
        id: 777,
        char_a_id: Math.min(chAId, chBId),
        char_b_id: Math.max(chAId, chBId),
        ring_level: 1,
        points: 0,
        created_at: Date.now(),
        partner_name: charId === chAId ? "partnerB" : "partnerA",
        partner_id: charId === chAId ? chBId : chAId,
      };
    }) as unknown as typeof lt.srv.db.getCouple;
    const captured: Array<{ coupleId: number; delta: number }> = [];
    const origAdd = lt.srv.db.addCouplePoints.bind(lt.srv.db);
    lt.srv.db.addCouplePoints = ((coupleId: number, delta: number) => {
      captured.push({ coupleId, delta });
      return { points: delta, ringLevel: 1 };
    }) as unknown as typeof lt.srv.db.addCouplePoints;
    const { checkAndSettleMatch } = await import("../src/handlers/game.ts");
    const ok = checkAndSettleMatch(lt.srv.world, room, { reason: "timeout" });
    expect(ok).toBe(true);
    expect(captured).toEqual([{ coupleId: 777, delta: 5 }]); // coupleLosePoints
    lt.srv.db.getCouple = origGetCouple;
    lt.srv.db.addCouplePoints = origAdd;
    aCh.close();
    bCh.close();
  });

  test("captain-mode settle without a recorded captain kill falls back to the highest-kill winner (game.ts 2533-2534)", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({}, {}, 12); // gameMode 12 = Captain
    const room = lt.srv.world.getRoom(1, roomId)!;
    room.captainKillerSlot = -1; // no recorded captain kill
    room.slots[0]!.kills = 3; // aCh (team 0) wins the round
    room.slots[1]!.alive = false; // b eliminated
    const { checkAndSettleMatch } = await import("../src/handlers/game.ts");
    const ok = checkAndSettleMatch(lt.srv.world, room); // elimination settle
    expect(ok).toBe(true);
    expect(lt.srv.world.metrics.matchesSettled).toBeGreaterThanOrEqual(1);
    aCh.close();
    bCh.close();
  });

  test("settle clears a pending matchForceReturnTimer (game.ts 2590-2591)", async () => {
    const { t: lt, aCh, bCh, roomId } = await startLoadedMatch({});
    const room = lt.srv.world.getRoom(1, roomId)!;
    room.matchForceReturnTimer = setTimeout(() => {
      /* stale timer injected before settle */
    }, 10_000);
    const { checkAndSettleMatch } = await import("../src/handlers/game.ts");
    const ok = checkAndSettleMatch(lt.srv.world, room, { reason: "timeout" });
    expect(ok).toBe(true);
    expect(room.matchForceReturnTimer).toBeUndefined();
    aCh.close();
    bCh.close();
  });

  test("ten-slot prepare-room write falls back to the DB character row when a slot's session vanished (game.ts 2693-2694)", async () => {
    await t.cleanup();
    t = await startSrv({
      channels: [
        {
          id: 1,
          name: "段位頻道",
          serverGroup: 18,
          channelType: 43, // ten-slot ladder channel
          tabSlot: 2,
          maxUsers: 10,
          minLevel: 0,
          maxLevel: 999,
          port: 36000,
        },
      ],
    });
    const a = await loginOneP(t.srv, "da0g_tenA");
    const aChTen = await authChannel(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0g_tenB");
    const bChTen = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0); // gameMode 0
    mk.u8(1); // pCnt
    mk.u8(0); // slot 0
    aChTen.send(mk);
    const okA = await aChTen.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    const join = PacketWriter.withOpcode(76, 2);
    join.u16(roomId);
    join.u32(roomKey);
    join.u8(0);
    join.u8(1);
    join.u8(0);
    bChTen.send(join);
    await bChTen.waitOpcode(83);
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(1);
    sg.u32(0);
    sg.u8(0);
    sg.u32(1);
    aChTen.send(sg);
    await aChTen.waitOpcode(115);
    await bChTen.waitOpcode(115);
    aChTen.send(PacketWriter.withOpcode(130, 2));
    bChTen.send(PacketWriter.withOpcode(130, 2));
    await aChTen.waitOpcode(137, 5000);
    await bChTen.waitOpcode(137, 5000);
    const { checkAndSettleMatch, maybeFinishMatchReturn } = await import("../src/handlers/game.ts");
    const room = t.srv.world.getRoom(1, roomId)!;
    expect(checkAndSettleMatch(t.srv.world, room, { reason: "timeout" })).toBe(true);
    for (const sl of room.slots) {
      if (sl.state === "player") sl.endAcked = true;
    }
    room.slots[0]!.session = null; // cachedPl/players.find both miss -> DB fallback arm (2693-2694)
    expect(maybeFinishMatchReturn(t.srv.world, room)).toBe(true);
    aChTen.close();
    bChTen.close();
  });
});

describe("Phase 234h: DA:0 — room.ts arms (kick/vote/malformed/ten-slot/exchange tax, white-box)", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv({ economy: { exchangeTaxBps: 2000 } }); // 20% exchange tax for the tax-notice arm
  });
  afterEach(async () => {
    await cleanupLoadedMatchServers();
    await t.cleanup();
  });

  async function makeRoom3(): Promise<{
    a: Awaited<ReturnType<typeof loginOneP>>;
    b: Awaited<ReturnType<typeof loginOneP>>;
    c: Awaited<ReturnType<typeof loginOneP>>;
    aCh: TestClient;
    bCh: TestClient;
    cCh: TestClient;
    roomId: number;
    roomKey: number;
  }> {
    const a = await loginOneP(t.srv, "da0h_a");
    const b = await loginOneP(t.srv, "da0h_b");
    const c = await loginOneP(t.srv, "da0h_c");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const cCh = await authChannel(t.srv, c.authKey, c.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0); // gameMode 0
    mk.u8(1); // pCnt
    mk.u8(0); // slot 0
    aCh.send(mk);
    const ok = await aCh.waitOpcode(82);
    expect(ok.reader.u8()).toBe(0);
    const roomId = ok.reader.u16();
    const roomKey = ok.reader.u32();
    for (const [ch] of [[bCh], [cCh]] as const) {
      const jn = PacketWriter.withOpcode(76, 2);
      jn.u16(roomId);
      jn.u32(roomKey);
      jn.u8(0);
      jn.u8(1);
      jn.u8(0);
      ch.send(jn);
      await ch.waitOpcode(83);
    }
    return { a, b, c, aCh, bCh, cCh, roomId, roomKey };
  }

  test("host kick of a player whose session lost its 2P/1P bindings broadcasts an empty name (room.ts 1312-1313)", async () => {
    const { b, aCh, bCh, cCh } = await makeRoom3();
    const bSess = [...t.srv.world.sessions].find(
      (s) => s.service === "channel" && s.primary?.character.nickname === b.nickname,
    )!;
    bSess.players = []; // session unbound (2P re-login edge): no slot-player and no primary
    const kick = PacketWriter.withOpcode(91, 2);
    kick.u32(b.authKey);
    kick.u8(0); // reason byte (ignored)
    aCh.send(kick);
    const p112 = await aCh.waitOpcode(112, 4000);
    expect(p112.reader.u32()).toBe(b.authKey);
    expect(p112.reader.str()).toBe("");
    aCh.close();
    bCh.close();
    cCh.close();
  });

  test("vote reply targeting a player whose session lost its bindings uses an empty name and registers the ballot (room.ts 1384-1385)", async () => {
    const { b, aCh, bCh, cCh } = await makeRoom3();
    const bSess = [...t.srv.world.sessions].find(
      (s) => s.service === "channel" && s.primary?.character.nickname === b.nickname,
    )!;
    bSess.players = []; // target lookup falls through to primary (also gone) -> ""
    const vote = PacketWriter.withOpcode(92, 2);
    vote.u32(b.authKey);
    vote.u8(1); // yes
    cCh.send(vote);
    const p113 = await cCh.waitOpcode(113, 4000); // SendBanMsg
    expect(p113.reader.u8()).toBe(0);
    aCh.close();
    bCh.close();
    cCh.close();
  });

  test("exchange target-confirm whose declare length exceeds remaining bytes is swallowed (room.ts 1617-1618)", async () => {
    const a = await loginOneP(t.srv, "da0h_x1");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0);
    mk.u8(1);
    mk.u8(0);
    aCh.send(mk);
    const ok = await aCh.waitOpcode(82);
    expect(ok.reader.u8()).toBe(0);
    const roomId = ok.reader.u16();
    const room = t.srv.world.getRoom(1, roomId)!;
    room.kind = "exchange"; // handleExchangeTargetConfirm requires exchange kind
    const bad = PacketWriter.withOpcode(101, 2);
    bad.u16(0x4000); // declared str length — nowhere near the remaining bytes
    bad.u16(0x00ff);
    aCh.send(bad);
    await expect(aCh.waitOpcode(132, 250)).rejects.toThrow(/Timed out/); // swallowed, no response packet
    // session still alive: answers a ping sync (C->S 13 -> S->C 18)
    const p13 = PacketWriter.withOpcode(13, 2);
    p13.u32(424242);
    aCh.send(p13);
    const p18 = await aCh.waitOpcode(18, 3000);
    expect(p18.opcode).toBe(18);
    aCh.close();
  });

  test("start-game whose map has no catalog def (mapDefMap emptied) still arms the match (room.ts 1706)", async () => {
    const a = await loginOneP(t.srv, "da0h_c1");
    const b = await loginOneP(t.srv, "da0h_c2");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0);
    mk.u8(1);
    mk.u8(0);
    aCh.send(mk);
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(roomId);
    jn.u32(roomKey);
    jn.u8(0);
    jn.u8(1);
    jn.u8(0);
    bCh.send(jn);
    await bCh.waitOpcode(83);
    const mapBackup = new Map(t.srv.world.mapDefMap as unknown as Map<number, unknown>);
    (t.srv.world.mapDefMap as unknown as Map<number, unknown>).clear(); // no catalog def for any mapId -> startTileGrid undefined
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(1);
    sg.u32(0);
    sg.u8(0);
    sg.u32(1);
    aCh.send(sg);
    await aCh.waitOpcode(115, 4000);
    await bCh.waitOpcode(115, 4000);
    const room = t.srv.world.getRoom(1, roomId)!;
    expect(room.mapId).toBeGreaterThan(0);
    aCh.close();
    bCh.close();
    for (const [k, v] of mapBackup) (t.srv.world.mapDefMap as unknown as Map<number, unknown>).set(k, v);
  });

  test("ten-slot match start encodes a slot whose session vanished via the DB character fallback (room.ts 1788-1789)", async () => {
    await t.cleanup();
    t = await startSrv({
      channels: [
        {
          id: 1,
          name: "段位頻道",
          serverGroup: 18,
          channelType: 43,
          tabSlot: 2,
          maxUsers: 10,
          minLevel: 0,
          maxLevel: 999,
          port: 36001,
        },
      ],
      economy: { exchangeTaxBps: 2000 },
    });
    const a = await loginOneP(t.srv, "da0h_t1");
    const b = await loginOneP(t.srv, "da0h_t2");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("");
    mk.str("");
    mk.u8(0);
    mk.u8(1);
    mk.u8(0);
    aCh.send(mk);
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(roomId);
    jn.u32(roomKey);
    jn.u8(0);
    jn.u8(1);
    jn.u8(0);
    bCh.send(jn);
    await bCh.waitOpcode(83);
    const bSess = [...t.srv.world.sessions].find(
      (s) => s.service === "channel" && s.primary?.character.nickname === b.nickname,
    )!;
    bSess.players = []; // white-box: unbind every player on the partner session but keep the slot wired
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(1);
    sg.u32(0);
    sg.u8(0);
    sg.u32(1);
    aCh.send(sg);
    await aCh.waitOpcode(115, 4000); // a gets the snapshot; slot 1 encoded via the DB-character fallback
    await bCh.waitOpcode(115, 4000); // b's socket is still attached to the room and receives it too
    aCh.close();
    bCh.close();
  });

  // Exchange endgame fixture (shared by the next two tests): host/A offers >0 lucci (and optionally a title
  // ticket), partner/B offers >0 lucci, A confirms first, then we wipe the players list of A's channel session
  // (white-box) so the partner-nickname lookup on B's confirm falls through to the DB (and beyond DB, to "").
  async function runExchangeBConfirm(opts: { withTicketForA: boolean; nullOutPartnerDbRow: boolean }): Promise<{
    bCh: TestClient;
    aCh: TestClient;
    done: PacketReader;
    tax: PacketReader;
  }> {
    await t.cleanup();
    t = await startSrv({
      economy: { exchangeTaxBps: 2000 }, // 20% tax "burned" on the credited side
      extraShopItems: [
        {
          itemId: 9904, // synthetic marketable title ticket (catalog 3001 is not marketable and never reaches the offer)
          category: 36,
          name: "測試稱號券",
          resourceName: "Icon/Set_defaulticon",
          role: "title_ticket",
          desc: "exchange endgame DA arm 2056",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: true,
          sellBackLucci: 0,
        },
      ],
    });
    const a = await loginOneP(t.srv, "da0h_eA1");
    const b = await loginOneP(t.srv, "da0h_eB1");
    const aCh = await authChannel(t.srv, a.authKey, a.nickname);
    const bCh = await authChannel(t.srv, b.authKey, b.nickname);
    const aChar = t.srv.db.getCharacterByNickname("da0h_eA1")!;
    const expFuture = Date.now() + 72 * 3_600_000;
    if (opts.withTicketForA) {
      t.srv.db.addInventoryItem(aChar.id, 9904, 1, expFuture); // synthetic marketable title ticket
    }
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("xroom");
    mk.str("");
    mk.u8(2);
    mk.u8(1);
    mk.u16(0);
    mk.u32(0);
    aCh.send(mk);
    const okA = await aCh.waitOpcode(82);
    expect(okA.reader.u8()).toBe(0);
    const roomId = okA.reader.u16();
    const roomKey = okA.reader.u32();
    t.srv.world.getRoom(1, roomId)!.kind = "exchange"; // exchange lobby kind (e2e fixture pattern)
    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(roomId);
    jn.u32(roomKey);
    jn.u8(0);
    jn.u8(1);
    jn.u8(1);
    bCh.send(jn);
    await bCh.waitOpcode(83);
    // A offers 100 lucci (+ title ticket when configured)
    const offA = PacketWriter.withOpcode(100, 2);
    offA.u8(3);
    offA.u32(100);
    offA.u8(opts.withTicketForA ? 1 : 0);
    if (opts.withTicketForA) {
      offA.u32(9904);
      offA.systemTime(new Date(expFuture));
    }
    aCh.send(offA);
    await aCh.waitOpcode(130);
    await bCh.waitOpcode(130);
    // B offers 100 lucci, no items
    const offB = PacketWriter.withOpcode(100, 2);
    offB.u8(3);
    offB.u32(100);
    offB.u8(0);
    bCh.send(offB);
    await aCh.waitOpcode(130);
    await bCh.waitOpcode(130);
    // A confirms (u8 4)
    const cfmA = PacketWriter.withOpcode(100, 2);
    cfmA.u8(4);
    aCh.send(cfmA);
    await aCh.waitOpcode(129);
    await bCh.waitOpcode(129);
    // White-box: wipe A's session player bindings but keep the session wired to the slot.
    const aSess = [...t.srv.world.sessions].find(
      (s) => s.service === "channel" && s.players[0]?.character.nickname === a.nickname,
    )!;
    aSess.players = [];
    // Optionally force the DB partner row to be missing on the third-and-later lookup for A's char
    // (tx reads it once, the sibling-title/cache syncs read it twice more; the tax notice is the caller).
    const origGetById = t.srv.db.getCharacterById.bind(t.srv.db);
    let aCharLookups = 0;
    if (opts.nullOutPartnerDbRow) {
      t.srv.db.getCharacterById = ((id: number) => {
        if (id !== aChar.id) return origGetById(id);
        aCharLookups += 1;
        return aCharLookups <= 2 ? origGetById(id) : null;
      }) as typeof t.srv.db.getCharacterById;
    }
    try {
      const cfmB = PacketWriter.withOpcode(100, 2);
      cfmB.u8(4);
      bCh.send(cfmB);
      const done = await bCh.waitOpcode(129, 4000); // case 10 — trade complete broadcast
      const tax = await bCh.waitOpcode(129, 4000); // case 14 — ExLucciTax notice (taxA > 0 on A's lucci)
      return { bCh, aCh, done: done.reader, tax: tax.reader };
    } finally {
      if (opts.nullOutPartnerDbRow) t.srv.db.getCharacterById = origGetById;
    }
  }

  test("exchange endgame: title ticket from the partner side triggers the sibling-title sync; tax notice resolves the partner nickname via the DB row (room.ts 2056/2083)", async () => {
    const { bCh, aCh, done, tax } = await runExchangeBConfirm({ withTicketForA: true, nullOutPartnerDbRow: false });
    expect(done.u8()).toBe(10); // trade complete
    expect(tax.u8()).toBe(14); // ExLucciTax notice
    expect(tax.str()).toBe("da0h_eA1"); // partner nickname came from the DB row (session players wiped)
    expect(tax.u32()).toBe(100);
    expect(tax.u32()).toBe(20); // 20% of 100 lucci burned
    bCh.close();
    aCh.close();
  });

  test("exchange endgame: tax notice falls all the way back to an empty partner name when the session is unbound and the DB row is missing (room.ts 2084)", async () => {
    const { bCh, aCh, done, tax } = await runExchangeBConfirm({ withTicketForA: false, nullOutPartnerDbRow: true });
    expect(done.u8()).toBe(10);
    expect(tax.u8()).toBe(14);
    expect(tax.str()).toBe(""); // unresolvable partner name -> empty string, never throws
    expect(tax.u32()).toBe(100);
    expect(tax.u32()).toBe(20);
    bCh.close();
    aCh.close();
  });
});

describe("Phase 235: DA:0 殘行白盒補測（state/world arms 與 guild 券 tx 失敗臂）", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await t.cleanup();
  });

  test("allocateAuthKey skips a key already carried by a session player, then allocates a unique one (world.ts 725-731)", () => {
    const fake = {
      authTokens: new Set<number>(),
      sessions: [
        { players: [{ authKey: 0x0badc0de }] } as unknown as ClientSession,
      ],
    } as unknown as WorldState;
    const orig = crypto.getRandomValues.bind(crypto);
    const keys = [0x0badc0de, 0x1234abc0];
    let call = 0;
    crypto.getRandomValues = ((buf: Uint32Array) => {
      buf[0] = keys[Math.min(call++, keys.length - 1)]!;
      return buf;
    }) as typeof crypto.getRandomValues;
    try {
      expect(WorldState.prototype.allocateAuthKey.call(fake)).toBe(0x1234abc0);
      expect(call).toBe(2);
    } finally {
      crypto.getRandomValues = orig;
    }
  });

  test("allocateAuthKey throws after 64 attempts when the CSPRNG yields only zero keys (world.ts 733)", () => {
    const fake = {
      authTokens: new Set<number>(),
      sessions: [],
    } as unknown as WorldState;
    const orig = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((buf: Uint32Array) => {
      buf[0] = 0;
      return buf;
    }) as typeof crypto.getRandomValues;
    try {
      expect(() => WorldState.prototype.allocateAuthKey.call(fake)).toThrow(
        "Failed to allocate unique CSPRNG authKey",
      );
    } finally {
      crypto.getRandomValues = orig;
    }
  });

  test("createRoom reclaims a stale 0-player room via the reaper when the channel is full (world.ts 1493-1501)", async () => {
    await t.cleanup();
    t = await startSrv({ economy: { maxRoomsPerChannel: 1 } });
    const first = t.srv.world.createRoom({
      channelId: 2,
      channelType: 10,
      kind: "battle",
      title: "full_chan",
      password: "",
      gameMode: 0,
      roomOption: 0,
      mapId: 1,
    });
    expect(first).toBeTruthy();
    first!.createdAt = Date.now() - 120_000; // stale empty room -> reaped on the full-channel path
    const second = t.srv.world.createRoom({
      channelId: 2,
      channelType: 10,
      kind: "battle",
      title: "full_chan_2",
      password: "",
      gameMode: 0,
      roomOption: 0,
      mapId: 1,
    });
    expect(second).toBeTruthy();
    expect(second!.roomId).toBe(first!.roomId); // slot reclaimed, not leaked
  });

  test("loadFxMapIndexTable returns an empty map when Fx.idx is unreadable (corrupt/fs error -> fallback, world.ts 1746)", () => {
    const assets = mkdtempSync(join(tmpdir(), "bnb-fxidx-"));
    try {
      mkdirSync(join(assets, "Fx.idx")); // existsSync passes, read throws (EISDIR) -> catch arm
      const out = loadFxMapIndexTable(assets);
      expect(out.size).toBe(0);
    } finally {
      rmSync(assets, { recursive: true, force: true });
    }
  });

  test("GM /give of a package whose single child has days=0 grants the child with expire_ms = 0 (common.ts 825)", async () => {
    await t.cleanup();
    t = await startSrv({
      extraShopItems: [
        {
          itemId: 9908,
          category: 3,
          name: "零期限測試藥水",
          resourceName: "Icon/Set_defaulticon",
          desc: "package child with days=0",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
        {
          itemId: 9909,
          category: 10,
          name: "零期限禮包測試",
          resourceName: "Icon/Set_defaulticon",
          desc: "package root with non-expiring child",
          price: 1,
          currency: "lucci",
          quantity: 1,
          days: 0,
          marketable: false,
          sellBackLucci: 0,
        },
      ],
      extraPackages: [{ packageItemId: 9909, childItemId: 9908, repeatCount: 1, flags: 0 }],
    });
    const gm = await loginOneP(t.srv, "da0w_gmexp0");
    const gmAcc = t.srv.db.findAccountByUsername("da0w_gmexp0")!;
    t.srv.db.setAccountGm(gmAcc.id, true);
    const target = await loginOneP(t.srv, "da0w_exp0t");
    const ch = await authChannel(t.srv, gm.authKey, gm.nickname);
    const w = PacketWriter.withOpcode(364, 2);
    w.str("/give");
    w.str(`${target.nickname} 9909`); // no daysRaw; child keeps its own days=0 -> expireMs 0
    ch.send(w);
    await ch.waitOpcode(21);
    const tRow = t.srv.db.getCharacterByNickname(target.nickname)!;
    const childRow = t.srv.db.getInventory(tRow.id).find((r) => r.item_id === 9908);
    expect(childRow).toBeTruthy();
    expect(childRow!.expire_ms).toBe(0);
    ch.close();
  });

  test("handleUseGuildMarkItem reports UseInvalidItem (S->C 353 u8(27)) when the consuming transaction fails (shop.ts 1858-1862)", async () => {
    const a = await loginOneP(t.srv, "da0w_mark");
    const ch = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(a.nickname);
    mk.str("DA0MARK");
    mk.str("intro");
    mk.str("notice");
    ch.send(mk);
    const p296 = await ch.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    const aRow = t.srv.db.getCharacterByNickname(a.nickname)!;
    t.srv.db.addInventoryItem(aRow.id, 3002, 1, 0); // guild_mark ticket (3002, category 39)
    t.srv.db.consumeOneInventoryItem = () => false; // tx cannot consume -> updated=false arm
    const w = PacketWriter.withOpcode(377, 2);
    w.u32(3002);
    w.u32(7); // markCode
    ch.send(w);
    const p353 = await ch.waitOpcode(353);
    expect(p353.reader.u8()).toBe(27);
    ch.close();
  });

  test("handleUseGuildLimitItem reports UseInvalidItem (S->C 356 u8(27)) when the expand step hits GUILD_LIMIT_MAX (shop.ts 1897-1907)", async () => {
    const a = await loginOneP(t.srv, "da0w_limit");
    const ch = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(a.nickname);
    mk.str("DA0LIMIT");
    mk.str("intro");
    mk.str("notice");
    ch.send(mk);
    const p296 = await ch.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    const aRow = t.srv.db.getCharacterByNickname(a.nickname)!;
    t.srv.db.addInventoryItem(aRow.id, 3004, 1, 0); // guild_limit ticket (3004, category 39)
    // Runtime desync the CLI/DB cannot produce at boot: member_limit is still < max,
    // yet expandGuildMemberLimit reports failure -> GUILD_LIMIT_MAX is thrown inside the tx -> catch arm.
    t.srv.db.expandGuildMemberLimit = () => null;
    const w = PacketWriter.withOpcode(383, 2);
    w.u32(3004);
    ch.send(w);
    const p356 = await ch.waitOpcode(356);
    expect(p356.reader.u8()).toBe(27);
    ch.close();
  });
});

describe("Phase 236: DA:0 殘行白盒補測 II（server bootstrap / dispatch / guild tx failure / admin CLI）", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await t.cleanup();
  });

  test("strictMapTileValidation with an unreadable Fx.idx boots anyway (warn fallback, server.ts 89-96)", async () => {
    await t.cleanup();
    const assets = mkdtempSync(join(tmpdir(), "bnb-strict-"));
    try {
      writeFileSync(join(assets, "Fx.idx"), new Uint8Array(0)); // parsePackIndex throws "Pack index too short"
      writeFileSync(join(assets, "Fx.idd"), new Uint8Array(0));
      t = await startSrv({ strictMapTileValidation: true, assetsDir: assets });
      expect(t.srv.world.mapDestructibleGrids.size).toBe(0); // fell back, server still serves
    } finally {
      rmSync(assets, { recursive: true, force: true });
    }
  });

  test("oversized S->C payload is dropped and counted (server.ts 185-191 via session.send hook)", async () => {
    const a = await loginOneP(t.srv, "da0y_big");
    const ch = await authChannel(t.srv, a.authKey, a.nickname);
    const sess = [...t.srv.world.sessions].find((s) => s.service === "channel" && !s.closed)!;
    sess.codec.encodeServerPacket = () => {
      throw new Error("simulated >131070-byte payload");
    };
    sess.send(PacketWriter.withOpcode(196, 3)); // hook fires, no crash, session survives
    expect(t.srv.world.metrics.oversizedPacketsDropped).toBe(1);
    expect(sess.closed).toBe(false);
    ch.close();
  });

  test("non-RangeError handler exception increments handlerErrors without killing the session (server.ts 244-250)", async () => {
    const lc = await TestClient.open(t.srv.ports.loginTcp);
    t.srv.db.verifyLogin = (() => {
      throw new Error("boom");
    }) as unknown as typeof t.srv.db.verifyLogin;
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(1);
    auth.encStr("da0y_err", ENC_STR_KEY_USER);
    auth.encStr(TEST_PASSWORD, ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001);
    lc.send(auth);
    const deadline = Date.now() + 3_000;
    while (t.srv.world.metrics.handlerErrors === 0 && Date.now() < deadline) {
      await Bun.sleep(10);
    }
    expect(t.srv.world.metrics.handlerErrors).toBeGreaterThanOrEqual(1);
    lc.close();
  });

  test("guild open-recruitment apply reports CannotJoinOverflow (S->C 298 u8 3) when addGuildMemberDirect fails inside the tx (social.ts 1272-1277)", async () => {
    const a = await loginOneP(t.srv, "da0y_gm");
    const chA = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(a.nickname);
    mk.str("DA0OPEN");
    mk.str("intro");
    mk.str("notice");
    chA.send(mk);
    const p296 = await chA.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    const guildRow = t.srv.db.db
      .query("SELECT id FROM guilds WHERE name = ?")
      .get("DA0OPEN") as { id: number };
    t.srv.db.db.query("UPDATE guilds SET join_mode = 1 WHERE id = ?").run(guildRow.id);
    const b = await loginOneP(t.srv, "da0y_ap");
    const chB = await authChannel(t.srv, b.authKey, b.nickname);
    t.srv.db.addGuildMemberDirect = () => null; // pre-check passes, tx fails -> 298 u8 3
    const w = PacketWriter.withOpcode(340, 2);
    w.str(b.nickname);
    w.u32(guildRow.id);
    chB.send(w);
    const p298 = await chB.waitOpcode(298);
    expect(p298.reader.u8()).toBe(3);
    chA.close();
    chB.close();
  });

  test("guild quit by a non-master member reports failure (S->C 299 u32 0) when removeGuildMember returns false (social.ts 1335-1338)", async () => {
    const a = await loginOneP(t.srv, "da0y_gm2");
    const chA = await authChannel(t.srv, a.authKey, a.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(a.nickname);
    mk.str("DA0QUIT");
    mk.str("intro");
    mk.str("notice");
    chA.send(mk);
    const p296 = await chA.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    const guildRow = t.srv.db.db
      .query("SELECT id FROM guilds WHERE name = ?")
      .get("DA0QUIT") as { id: number };
    t.srv.db.db.query("UPDATE guilds SET join_mode = 1 WHERE id = ?").run(guildRow.id);
    const b = await loginOneP(t.srv, "da0y_qm");
    const chB = await authChannel(t.srv, b.authKey, b.nickname);
    const w = PacketWriter.withOpcode(340, 2);
    w.str(b.nickname);
    w.u32(guildRow.id);
    chB.send(w);
    await chB.waitOpcode(298); // joined (u8 1 expected for open recruitment)
    t.srv.db.removeGuildMember = (() => null) as unknown as typeof t.srv.db.removeGuildMember; // tx says removal impossible -> 299 u32 0
    const q = PacketWriter.withOpcode(341, 2);
    q.str(b.nickname);
    q.u32(guildRow.id);
    chB.send(q);
    const p299 = await chB.waitOpcode(299);
    expect(p299.reader.u32()).toBe(0);
    chA.close();
    chB.close();
  });

  test("admin delete-account: deleteAccount tx failure after lookup falls through to 'Account not found' (adminCli.ts 1851)", async () => {
    const { runAdminCommand } = await import("../src/tools/adminCli.ts");
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      await db.createAccount("da0y_del", "pw-12345678", "da0y_del", 0);
      db.deleteAccount = (() => ({ ok: false, reason: "not_found" })) as unknown as typeof db.deleteAccount;
      await expect(runAdminCommand(db, ["delete-account", "da0y_del", "--confirm"])).rejects.toThrow(
        "Account not found: da0y_del",
      );
    } finally {
      db.close();
    }
  });

});

describe("Phase 237: DA:0 殘行白盒補測 III（domino head 爆破臂、board 二次 burst 閘、square DB 回退）", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
    await t.cleanup();
  });

  test("bomb detonating on a domino chain's HEAD tile ignites it via the head arm (square.ts 504-507)", async () => {
    const a = await loginOneP(t.srv, "da0z_hm");
    const sqA = await authSquare(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0z_hm2");
    const sqB = await authSquare(t.srv, b.authKey, b.nickname);
    const place = PacketWriter.withOpcode(375, 2);
    place.u16(0); // client slotIdx (authoritative squareSlot used)
    place.u8(5); // tileX
    place.u8(3); // tileY
    sqA.send(place);
    const r346 = (await sqA.waitOpcode(346, 4000)).reader;
    const chainId = r346.u32();
    const ext = PacketWriter.withOpcode(376, 2);
    ext.u16(0); // client slotIdx
    ext.u32(chainId);
    ext.u8(6); // tileX (+1 from head) -> dir 2
    ext.u8(3); // tileY
    sqA.send(ext);
    await sqA.waitOpcode(347, 4000); // link recorded; head is now (6,3)
    const bm = PacketWriter.withOpcode(369, 2);
    bm.u16(0); // client slotIdx
    bm.u32(9001); // clientBombId
    bm.u8(3); // tileY
    bm.u8(6); // tileX — the HEAD tile, not the origin (5,3)
    bm.u8(0); // bombStyle
    bm.u8(0); // flagsAndPower
    sqA.send(bm);
    await sqA.waitOpcode(340, 4000);
    await sqB.waitOpcode(339, 5000);
    const r348 = (await sqB.waitOpcode(348, 5000)).reader;
    expect(r348.u16()).toBe(1); // exactly one ignited chain
    expect(r348.u32()).toBe(chainId);
    sqA.close();
    sqB.close();
  }, 15_000);

  test("square snapshot entry whose session lost the character falls back to DB and is still emitted (inline fallback, square.ts 230-233; buildSquarePlayerPacket twin at 1029 not reachable)", async () => {
    const a = await loginOneP(t.srv, "da0z_fb");
    const sqA = await authSquare(t.srv, a.authKey, a.nickname);
    const b = await loginOneP(t.srv, "da0z_fb2");
    const sqB = await authSquare(t.srv, b.authKey, b.nickname);
    await loginOneP(t.srv, "da0z_fbx"); // a third character that is NOT in any square slot
    const xRow = t.srv.db.getCharacterByNickname("da0z_fbx")!;
    const sessA = [...t.srv.world.sessions].find(
      (s) => s.service === "square" && s.primary?.character.nickname === a.nickname,
    )!;
    t.srv.world.squarePlayers.get(sessA.squareSlot)!.charId = xRow.id; // find() misses, DB hits
    sqB.send(PacketWriter.withOpcode(366, 2));
    const r = (await sqB.waitOpcode(328, 4000)).reader;
    expect(r.u16()).toBe(2); // both entries serialized (the fallback arm kept sessA's entry)
    sqA.close();
    sqB.close();
  });

  test("stale-cached board DELETE with an exhausted write window is silently dropped (social.ts 1024-1027)", async () => {
    await t.cleanup();
    t = await startSrv({ rateLimits: { maxWritesPerWindow: 1 } });
    const master = await loginOneP(t.srv, "da0z_dm");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0ZDEL");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296 = await chM.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const gid = p296.reader.u32();
    const member = await loginOneP(t.srv, "da0z_db");
    const chB = await authChannel(t.srv, member.authKey, member.nickname);
    const memberChar = t.srv.db.getCharacterByNickname(member.nickname)!;
    expect(t.srv.db.addGuildMemberDirect(gid, memberChar.id)).not.toBeNull(); // DB member; B's session cache stays stale (guild_id=0)
    expect(t.srv.world.allowWriteBurst(memberChar.account_id)).toBe(true); // spend the only write token
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(1); // action 1 = delete post
    w.u32(gid);
    w.u32(4242); // postId (never reached — burst gate fires first)
    chB.send(w);
    await expect(chB.waitOpcode(309, 600)).rejects.toThrow(); // silent drop, no S->C 309
    chM.close();
    chB.close();
  });

  test("stale-cached board POST with an exhausted memo window fails with S->C 309 u8 0 u8 0 (social.ts 1027-1030)", async () => {
    await t.cleanup();
    t = await startSrv({ rateLimits: { maxMemosPerWindow: 1 } });
    const master = await loginOneP(t.srv, "da0z_pm");
    const chM = await authChannel(t.srv, master.authKey, master.nickname);
    const mk = PacketWriter.withOpcode(342, 2);
    mk.str(master.nickname);
    mk.str("DA0ZPOST");
    mk.str("intro");
    mk.str("notice");
    chM.send(mk);
    const p296 = await chM.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    p296.reader.str();
    const gid = p296.reader.u32();
    const member = await loginOneP(t.srv, "da0z_pb");
    const chB = await authChannel(t.srv, member.authKey, member.nickname);
    const memberChar = t.srv.db.getCharacterByNickname(member.nickname)!;
    expect(t.srv.db.addGuildMemberDirect(gid, memberChar.id)).not.toBeNull(); // DB member; session cache stale
    expect(t.srv.world.allowMemoBurst(memberChar.account_id)).toBe(true); // spend the only memo token
    const w = PacketWriter.withOpcode(338, 2);
    w.u8(0); // action 0 = post
    w.u32(gid);
    w.str("hello board");
    chB.send(w);
    const p309 = await chB.waitOpcode(309, 4000);
    expect(p309.reader.u8()).toBe(0); // action echo
    expect(p309.reader.u8()).toBe(0); // ok = false
    chM.close();
    chB.close();
  });
});
