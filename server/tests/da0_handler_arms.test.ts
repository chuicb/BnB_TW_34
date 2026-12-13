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
import { mkdtempSync, rmSync } from "node:fs";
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

describe("Phase 231g: handler/server-level DA:0 arms", () => {
  let t: TestServer;
  beforeEach(async () => {
    t = await startSrv();
  });
  afterEach(async () => {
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
