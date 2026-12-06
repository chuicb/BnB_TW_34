import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import dgram from "node:dgram";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Socket } from "bun";
import { encodeCp950, truncateCp950 } from "../src/codec/cp950.ts";
import { oleDateToUnixMs, PacketReader, PacketWriter, unixMsToOleDate } from "../src/codec/packet.ts";
import { decodeSmartStream, SmartStreamReader, SmartStreamWriter } from "../src/codec/smartStream.ts";
import {
  buildSlotAccessoryFromInventory,
  formatDateStr,
  formatDateTimeTw,
  computeGuildTier,
  DEFAULT_GUILD_TIER_THRESHOLDS,
  type PlayerResultEntry,
  validateGuildTierThresholds,
  writeGameResultForMode,
  writeGameResultStandard,
  writeInventoryItem,
  writeMarketItem,
  writeSlotAccessory,
  writeStockContainer,
} from "../src/codec/structs.ts";
import {
  ENC_STR_KEY_PASS,
  ENC_STR_KEY_USER,
  ipv4ToHostU32,
  ipv4ToNetBytes,
  loadConfig,
  PROTOCOL_VERSION,
} from "../src/config.ts";
import { adler32, crc32, crc8 } from "../src/crypto/crc.ts";
import {
  ClientFrameCodec,
  computeLeadByte,
  encodeConnectFrame,
  FramingError,
  LEN_MASK_32,
  MAX_RX_BUFFER_BYTES,
  MAX_RX_PACKET_LEN,
  SC_LEAD_BASE,
  ServerFrameCodec,
  tryDecodeConnectFrame,
} from "../src/crypto/framing.ts";
import {
  encryptPackIndex,
  inspectClientAssets,
  PACK_KEY_FX,
  readPackEntriesRaw,
  readPackEntryRaw,
  readZipMemberSlice,
  readZipMemberSlices,
} from "../src/crypto/packArchive.ts";
import { sboxDec, sboxEnc } from "../src/crypto/sbox.ts";
import { sendSystemNotice } from "../src/handlers/common.ts";
import { sendRoomListPage } from "../src/handlers/lobby.ts";
import { sendChannelUserCounts } from "../src/handlers/login.ts";
import { broadcastRoomDelete } from "../src/handlers/room.ts";
import {
  DEFAULT_SHOP_ITEMS,
  encodePackageMapStream,
  expandPackageItems,
  itemCategoryToMarketTab,
  MAX_PACKAGE_EXPAND_DEPTH,
  MAX_PACKAGE_EXPAND_ITEMS,
  MAX_WEIGHTED_POOL_ENTRIES,
  mergeServerCatalogs,
  pickWeightedShopItem,
  SHOP_ITEM_MAP,
  validateAndResolveWeightedPool,
} from "../src/data/catalogs.ts";
import { parseExternalConfigJson, validateChargeUrl } from "../src/data/externalConfig.ts";
import { createLogger } from "../src/util/logger.ts";
import { formatUrlHost, normIp, stripIpv6Brackets } from "../src/util/net.ts";
import {
  handleChangeTeam,
  handleLeaveRoom,
  handleToggleReady,
  handleUpdateRoomTitle,
  syncBattleRoomMaxPlayers,
} from "../src/handlers/room.ts";
import { checkAndSettleMatch } from "../src/handlers/game.ts";
import { ClientSession, type SessionSocketData } from "../src/net/session.ts";
import {
  GameDatabase,
  MAX_U32,
  PERMANENT_BAN_SENTINEL_MS,
  PERMANENT_BAN_THRESHOLD_MS,
} from "../src/db/database.ts";
import {
  decodeMtUdpFrame,
  encodeMtUdpFrame,
  LOGIN_PROBE_REQUEST,
  LOGIN_PROBE_RESPONSE,
  startLoginUdpProbe,
  startUdpRelay,
} from "../src/net/udp.ts";
import { formatSmokeReport, parseSmokeCliArgs, runSmokeProbe } from "../src/tools/smokeProbe.ts";
import { parseMakeMultisvrArgs, parseMultiSvrSsd } from "../src/tools/makeMultisvr.ts";
import { type RunningServer, startBnbServer } from "../src/server.ts";
import { AUTH_TOKEN_TTL_MS, SQUARE_RESERVATION_TTL_MS } from "../src/state/world.ts";
import { DOMINO_IGNITED_TTL_MS, pruneExpiredDominoes } from "../src/handlers/square.ts";
import {
  buildBanChiefWarningPacket,
  HOST_IDLE_TRANSFER_GRACE_MS,
  HOST_IDLE_WARN_MS,
  sweepIdleRoomHosts,
} from "../src/handlers/room.ts";
import { runAdminCommand, runCheckConfig, runInspectAssets } from "../src/tools/adminCli.ts";
import { buildMultiSvrSsd } from "../src/tools/makeMultisvr.ts";

interface ReceivedPacket {
  isConnect: boolean;
  opcode: number;
  reader: PacketReader;
  raw: Uint8Array;
}

/** Simulated CA.exe TW v34 TCP client speaking exact wire crypto & framing. */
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
    expect(r.u8()).toBe(0);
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

  public waitFor(pred: (p: ReceivedPacket) => boolean, timeoutMs = 3000): Promise<ReceivedPacket> {
    const idx = this.queue.findIndex(pred);
    if (idx >= 0) {
      return Promise.resolve(this.queue.splice(idx, 1)[0]!);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.findIndex((w) => w.resolve === resolve);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(
          new Error(
            `Timed out waiting for packet (queued opcodes: [${this.queue.map((q) => (q.isConnect ? "CONN" : q.opcode)).join(", ")}])`,
          ),
        );
      }, timeoutMs);
      this.waiters.push({ pred, resolve, reject, timer });
    });
  }

  public waitOpcode(opcode: number, timeoutMs = 3000): Promise<ReceivedPacket> {
    return this.waitFor((p) => !p.isConnect && p.opcode === opcode, timeoutMs);
  }

  public nextPacket(timeoutMs = 3000): Promise<ReceivedPacket> {
    return this.waitFor(() => true, timeoutMs);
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

/** Exact TW v34 CA.exe sub_5D346B S->C 4 login-success parser (verifies remaining === 0 & real field offsets!). */
function parseSc4LoginOk(
  r: PacketReader,
): Array<{
  authKey: number;
  level: number;
  guildId: number;
  guildState: number;
  guildGrade: number;
  nickname: string;
  accountName: string;
}> {
  expect(r.u8()).toBe(0); // result = 0
  expect(r.u16()).toBe(1); // serverFlag != 0 (0 triggers ForbiddenAuthenForOne/TwoPlayer lookup!)
  const playerCount = r.u8();
  const out: Array<{
    authKey: number;
    level: number;
    guildId: number;
    guildState: number;
    guildGrade: number;
    nickname: string;
    accountName: string;
  }> = [];
  for (let i = 0; i < playerCount; i++) {
    expect(r.u32()).toBe(0); // f1: permissionId (sub_676AC0 — bit 10 controls SC 80!)
    expect(r.u32()).toBe(0); // f2: restrictionId (sub_676ADA)
    expect(r.u16()).toBe(0); // f3: restrictionMonth
    expect(r.u16()).toBe(0); // f4: restrictionDay
    expect(r.u32()).toBe(0); // f5: permOverride (sub_676B6D)
    const authKey = r.u32(); // f6: authKey (sub_662276 — echoed in C->S 6 & C->S 37!)
    const nickname = r.str(); // f7: nickname (sub_66229B)
    r.u8(); // f8: gender / subFlag (sub_6623CD)
    const accountName = r.str(); // f9: accountName (sub_6622D2, unconditional!)
    expect(r.u32()).toBe(0); // f10: vipHours (sub_676A78)
    expect(r.u8()).toBe(0); // f11: vipAllMapPass (sub_5CD8AE)
    const level = r.u16(); // f12: level (sub_676A5F)
    r.u8(); // f13: flagA (sub_676A06)
    // HasFlag(30) TW=True: 2 x u16 (f14a=sub_4DC7EC guildState, f14b=sub_4DC7A6 guildGrade)
    const guildState = r.u16(); // f14a: guildState (0=none, 1=pending request, 2=member)
    const guildGrade = r.u16(); // f14b: guildGrade (3=master, 2=submaster, 1=officer, 0=member)
    const guildId = r.u32(); // f15: guildId (sub_6623E7 -> sub_662547)
    r.u8(); // f16: (sub_662440)
    r.u8(); // f17: (sub_66245A)
    r.u32(); // f18: (sub_662426)
    r.u8(); // f19: (sub_5D24D8)
    out.push({ authKey, level, guildId, guildState, guildGrade, nickname, accountName });
  }
  // Trailer: 4 x u8, u16, u8
  r.u8();
  r.u8();
  r.u8();
  r.u8();
  r.u16();
  r.u8();
  // HasFlag(8) TW=True: sub_6631A6 u32 badgeCount
  expect(r.u32()).toBe(0);
  expect(r.remaining).toBe(0);
  return out;
}

/** Exact TW v34 CA.exe sub_676FA7 S->C 19 parser (verifies exact 17 fields, SINGLE trailing u32 & remaining === 0!). */
function parseSc19UserInfoMan(r: PacketReader): number {
  const cnt = r.u8();
  for (let i = 0; i < cnt; i++) {
    r.u16(); // f1: level (sub_676A5F)
    r.u8(); // f2: gender (sub_676879)
    r.u32(); // f3: exp (sub_676895)
    r.u8(); // f4: (sub_6768B1)
    r.u8(); // f5: (sub_60F067)
    r.u32(); // f6: lucci (sub_676CD1)
    expect(r.u32()).toBe(0); // f7: vipHours (sub_676A78)
    expect(r.u8()).toBe(0); // f8: vipAllMapPass (sub_5CD8AE)
    expect(r.u32()).toBe(0); // f9: permissionId (sub_676AC0)
    r.u8(); // f10: selectedCharId (sub_676B16)
    r.u16(); // f11: (sub_60D76B)
    r.u8(); // f12: (sub_60D785)
    expect(r.u8()).toBe(1); // f13: walletMult (sub_5848BD; 1 -> 3M Lucci cap)
    r.str(); // f14: nickname (sub_676F6B)
    r.u8(); // f15: coupleRingLevel (+560)
    r.u8(); // f16: coupleState (+562)
    r.u32(); // f17: guild_id (sub_676BB6)
  }
  expect(r.u32()).toBe(0); // single HasFlag(46) trailing u32 outside loop (sub_676BD0)!
  expect(r.remaining).toBe(0);
  return cnt;
}

async function loginAndEnterChannel(
  srv: RunningServer,
  username: string,
  password: string,
  channelId = 1,
): Promise<{ authKey: number; nickname: string; chClient: TestClient }> {
  const lc = await TestClient.open(srv.ports.loginTcp);
  expect(lc.connectInfo.ver2).toBe(PROTOCOL_VERSION);
  expect(lc.connectInfo.isLogin).toBe(true);

  // C->S 0: version sync
  const sync = PacketWriter.withOpcode(0, 2);
  sync.u32(0);
  sync.u32(0);
  sync.u32(0);
  sync.u32(0);
  lc.send(sync);

  const ops = [
    (await lc.nextPacket()).opcode,
    (await lc.nextPacket()).opcode,
    (await lc.nextPacket()).opcode,
    (await lc.nextPacket()).opcode,
  ];
  expect(ops).toEqual([192, 2, 1, 51]); // NO 67 in TW v34!

  // C->S 2: login
  const auth = PacketWriter.withOpcode(2, 2);
  auth.u8(1);
  auth.encStr(username, ENC_STR_KEY_USER);
  auth.encStr(password, ENC_STR_KEY_PASS);
  auth.raw(new Uint8Array(16));
  auth.u32(0);
  auth.u32(ipv4ToHostU32("127.0.0.1"));
  lc.send(auth);

  const p4 = await lc.waitOpcode(4);
  const players = parseSc4LoginOk(p4.reader);
  expect(players.length).toBe(1);
  const { authKey, nickname } = players[0]!;

  // S->C 10 (sub_65CE39): u8 needUpdate + direct SmartStream (NO u32 ver!)
  const p10 = await lc.waitOpcode(10);
  expect(p10.reader.u8()).toBe(1);
  const chStream = decodeSmartStream(p10.reader.smartStream());
  expect(p10.reader.remaining).toBe(0);
  const sr = new SmartStreamReader(chStream.raw);
  expect(sr.u16()).toBe(srv.config.channels.length);
  expect(sr.str()).toBe("自由頻道 1");

  // S->C 12 (sub_65D0EF): u16 chCnt + chCnt * u16 userCount
  const p12 = await lc.waitOpcode(12);
  const chCnt = p12.reader.u16();
  expect(chCnt).toBe(4);
  for (let i = 0; i < chCnt; i++) p12.reader.u16();
  expect(p12.reader.remaining).toBe(0);

  // C->S 5: select channel -> S->C 7 (host-order u32 IPv4!)
  const sel = PacketWriter.withOpcode(5, 2);
  sel.u8(1);
  sel.u32(channelId);
  lc.send(sel);

  const p7 = await lc.waitOpcode(7);
  expect(p7.reader.u8()).toBe(1);
  p7.reader.u8(); // chType
  expect(p7.reader.u32()).toBe(channelId);
  expect(p7.reader.u32()).toBe(0x7f000001); // 127.0.0.1 host byte order!
  const chPort = p7.reader.u16();
  expect(chPort).toBe(srv.ports.channelTcp);
  lc.close();

  // Connect to Channel server & authenticate via C->S 6 Variant C
  const chClient = await TestClient.open(chPort);
  expect(chClient.connectInfo.isLogin).toBe(false);

  const c6 = PacketWriter.withOpcode(6, 2);
  c6.u8(1);
  c6.str(username);
  c6.u32(authKey);
  c6.u32(0); // guildId
  c6.u8(0);
  c6.u32(0);
  c6.u32(0);
  chClient.send(c6);

  // Verify exact bootstrap sequence (S->C 263 unlocks Shop; S->C 16 belongs in Shop C->S 37!)
  const p263 = await chClient.waitOpcode(263);
  expect(p263.reader.u8()).toBe(1);
  expect(p263.reader.u32()).toBe(srv.world.shopStockStream.streamHash);
  expect(p263.reader.remaining).toBe(0);
  const p19 = await chClient.waitOpcode(19);
  expect(parseSc19UserInfoMan(p19.reader)).toBe(1);
  await chClient.waitOpcode(48);

  const p208 = await chClient.waitOpcode(208);
  expect(p208.reader.u8()).toBe(1);
  const expectedMapHash = p208.reader.u32();

  const p206 = await chClient.waitOpcode(206);
  const mapStream = decodeSmartStream(p206.reader.smartStream());
  expect(mapStream.streamHash).toBe(expectedMapHash);
  const mr = new SmartStreamReader(mapStream.raw);
  expect(mr.u16()).toBe(srv.world.maps.length);

  // S->C 64 (sub_61D6AF): direct SmartStream (NO u32 ver!)
  const p64 = await chClient.waitOpcode(64);
  decodeSmartStream(p64.reader.smartStream());
  expect(p64.reader.remaining).toBe(0);

  // S->C 196 (sub_619550): u8 playerCnt + u32 itemCnt!
  const p196 = await chClient.waitOpcode(196);
  expect(p196.reader.u8()).toBe(1);
  expect(p196.reader.u32()).toBeGreaterThanOrEqual(3);

  // S->C 198 (sub_61B9DB): u8 playerCnt + 8 * (u32, str)
  const p198 = await chClient.waitOpcode(198);
  expect(p198.reader.u8()).toBe(1);
  for (let i = 0; i < 8; i++) {
    p198.reader.u32();
    p198.reader.str();
  }
  expect(p198.reader.remaining).toBe(0);

  const p13 = await chClient.waitOpcode(13);
  expect(p13.reader.u8()).toBe(1); // HasFlag(17)
  expect(p13.reader.u8()).toBe(1); // HasFlag(23)
  p13.reader.u8();
  expect(p13.reader.u8()).toBe(0); // CLobbyStage (11)

  // S->C 78 (sub_4DB48D -> sub_6631B1: u32 cnt)
  const p78 = await chClient.waitOpcode(78);
  expect(p78.reader.u32()).toBe(0);
  expect(p78.reader.remaining).toBe(0);

  // C->S 82 init ready -> S->C 256 (self info), S->C 70 (clear list), S->C 21 (u8 type + MOTD str)
  chClient.send(PacketWriter.withOpcode(82, 2));
  await chClient.waitOpcode(256);
  await chClient.waitOpcode(70);
  const motd = await chClient.waitOpcode(21);
  expect(motd.reader.u8()).toBe(0); // noticeType
  expect(motd.reader.str().length).toBeGreaterThan(0);

  return { authKey, nickname, chClient };
}

let srv: RunningServer;

beforeAll(async () => {
  const cfg = loadConfig({
    bindHost: "127.0.0.1",
    publicIp: "127.0.0.1",
    dbPath: ":memory:",
    loginPort: 0,
    loginUdpPort: 0,
    channelPort: 0,
    shopPort: 0,
    squarePort: 0,
    udpRelayPort: 0,
  });
  srv = await startBnbServer(cfg);
});

afterAll(() => {
  srv.stop();
});

describe("UDP Probe & P2P Relay", () => {
  test("Login UDP Probe replies 03 00 02 b3 to 03 00 05 a6", async () => {
    const reply = await new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("UDP probe timeout")), 2000);
      void Bun.udpSocket({
        hostname: "127.0.0.1",
        port: 0,
        socket: {
          data(sock, buf) {
            clearTimeout(timer);
            const copy = new Uint8Array(buf);
            sock.close();
            resolve(copy);
          },
        },
      }).then((sock) => {
        sock.send(LOGIN_PROBE_REQUEST, srv.ports.loginUdp, "127.0.0.1");
      });
    });
    expect([...reply]).toEqual([...LOGIN_PROBE_RESPONSE]);
  });

  test("UDP P2P Relay forwards 8-byte header datagrams between room peers", async () => {
    const receivedByB: Uint8Array[] = [];
    let resolveB!: () => void;
    const gotB = new Promise<void>((r) => {
      resolveB = r;
    });

    const sockA = await Bun.udpSocket({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
    const sockB = await Bun.udpSocket({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        data(_s, buf) {
          receivedByB.push(new Uint8Array(buf));
          resolveB();
        },
      },
    });

    // CA.exe CUDPPeer::sub_675A06 -> sub_71E510: outer MTUDPBase wraps [u32_be srcAuthKey][u32_be dstAuthKey][payload]
    const wrapRelay = (srcAuthKey: number, dstAuthKey: number, payload: Uint8Array): Uint8Array => {
      const inner = new Uint8Array(8 + payload.length);
      const dv = new DataView(inner.buffer);
      dv.setUint32(0, srcAuthKey, false); // big-endian (sub_6F2630)
      dv.setUint32(4, dstAuthKey, false); // big-endian (sub_6F2630)
      inner.set(payload, 8);
      return encodeMtUdpFrame(inner);
    };

    // Authenticate two real peers and join them into the same room (required by authenticated UDP relay)
    const udpPeerA = await loginAndEnterChannel(srv, "udp_peer_a", "pass1234", 1);
    const udpPeerB = await loginAndEnterChannel(srv, "udp_peer_b", "pass1234", 1);
    try {
      const mk = PacketWriter.withOpcode(75, 2);
      mk.str("UDPRelayRm");
      mk.str("");
      mk.u8(0);
      mk.u8(1);
      mk.u8(0);
      mk.u32(1);
      udpPeerA.chClient.send(mk);
      const r82 = (await udpPeerA.chClient.waitOpcode(82)).reader;
      expect(r82.u8()).toBe(0);
      const rid = r82.u16();
      const rkey = r82.u32();

      const jn = PacketWriter.withOpcode(76, 2);
      jn.u16(rid);
      jn.u32(rkey);
      jn.u8(0);
      jn.u8(1);
      jn.u8(0);
      udpPeerB.chClient.send(jn);
      expect((await udpPeerB.chClient.waitOpcode(83)).reader.u8()).toBe(0);

      // B registers its endpoint with type=4 keep-alive (not forwarded)
      sockB.send(wrapRelay(udpPeerB.authKey, udpPeerA.authKey, new Uint8Array([4, 0, 1])), srv.ports.udpRelay, "127.0.0.1");
      await Bun.sleep(40);
      // A sends type=1 game datagram targeted to B's authKey
      sockA.send(wrapRelay(udpPeerA.authKey, udpPeerB.authKey, new Uint8Array([1, 0xaa, 0xbb, 0xcc])), srv.ports.udpRelay, "127.0.0.1");
      await gotB;

      // CUDPPeerManBase::sub_675FE5 expects 8-byte header STRIPPED inside outer MTUDPBase frame!
      expect(receivedByB.length).toBe(1);
      const innerPayload = decodeMtUdpFrame(receivedByB[0]!);
      expect([...innerPayload!]).toEqual([1, 0xaa, 0xbb, 0xcc]);
    } finally {
      udpPeerA.chClient.close();
      udpPeerB.chClient.close();
      sockA.close();
      sockB.close();
      await Bun.sleep(25);
    }
  });
});

describe("End-to-End Phases 1–4 (Byte-Exact CA.exe TW v34 Wire Protocol)", () => {
  test("explicit registration, duplicate check (u8 status), and wrong password rejection (code 1)", async () => {
    const lc = await TestClient.open(srv.ports.loginTcp);

    // C->S 3 -> S->C 5 (sub_5D2FD8: single u8 status)
    const chk1 = PacketWriter.withOpcode(3, 2);
    chk1.str("reguser");
    lc.send(chk1);
    const p5a = await lc.waitOpcode(5);
    expect(p5a.reader.u8()).toBe(0);
    expect(p5a.reader.remaining).toBe(0);

    // C->S 4 -> S->C 6 (sub_5D4D12: single u8 status)
    const reg = PacketWriter.withOpcode(4, 2);
    reg.str("reguser");
    reg.str("secret123");
    reg.str("");
    reg.str("");
    reg.str("");
    reg.u8(1);
    lc.send(reg);
    const p6 = await lc.waitOpcode(6);
    expect(p6.reader.u8()).toBe(0);
    expect(p6.reader.remaining).toBe(0);

    // Duplicate check -> 1 (taken)
    const chk2 = PacketWriter.withOpcode(3, 2);
    chk2.str("reguser");
    lc.send(chk2);
    const p5b = await lc.waitOpcode(5);
    expect(p5b.reader.u8()).toBe(1);

    // Wrong password -> S->C 4 code 1 (ErrLoginNotRegistered, sub_5D5042)
    const bad = PacketWriter.withOpcode(2, 2);
    bad.u8(1);
    bad.encStr("reguser", ENC_STR_KEY_USER);
    bad.encStr("wrongpw", ENC_STR_KEY_PASS);
    bad.raw(new Uint8Array(16));
    bad.u32(0);
    bad.u32(0);
    lc.send(bad);
    const p4 = await lc.waitOpcode(4);
    expect(p4.reader.u8()).toBe(1);
    expect(p4.reader.remaining).toBe(0);
    lc.close();
  });

  test("full 2-player flow: login -> lobby/chat/profile -> room -> battle -> settlement -> social -> shop -> market -> square", async () => {
    const p1 = await loginAndEnterChannel(srv, "bazzi", "pw1");
    const p2 = await loginAndEnterChannel(srv, "dao", "pw2");

    // Ping (C->S 13 -> S->C 18: serverTimeMs first, clientEchoMs second!)
    const ping = PacketWriter.withOpcode(13, 2);
    ping.u32(12345);
    p1.chClient.send(ping);
    const pong = await p1.chClient.waitOpcode(18);
    expect(pong.reader.u32()).toBeGreaterThan(0); // serverTimeMs
    expect(pong.reader.u32()).toBe(12345); // clientEchoMs

    // Lobby public chat (C->S 16 -> S->C 20)
    const chat = PacketWriter.withOpcode(16, 2);
    chat.u8(1);
    chat.str("大家好！來玩爆爆王！");
    p1.chClient.send(chat);
    const chatRecv = await p2.chClient.waitOpcode(20);
    expect(chatRecv.reader.str()).toBe("bazzi : 大家好！來玩爆爆王！");

    // Whisper (C->S 20 -> S->C 22 single str to p2, S->C 23 u8 1 to p1)
    const wh = PacketWriter.withOpcode(20, 2);
    wh.str("dao");
    wh.str("開房囉");
    p1.chClient.send(wh);
    const whIn = await p2.chClient.waitOpcode(22);
    expect(whIn.reader.str()).toBe("[bazzi] 開房囉");
    expect(whIn.reader.remaining).toBe(0);
    const whEcho = await p1.chClient.waitOpcode(23);
    expect(whEcho.reader.u8()).toBe(1);
    expect(whEcho.reader.remaining).toBe(0);

    // Megaphone (C->S 72 -> S->C 80: u8 megaType, u8 lineCnt, str[])
    const mega = PacketWriter.withOpcode(72, 2);
    mega.u8(0);
    mega.u8(2);
    mega.u8(1);
    mega.str("收裝備");
    p1.chClient.send(mega);
    const p80 = await p2.chClient.waitOpcode(80);
    expect(p80.reader.u8()).toBe(2);
    expect(p80.reader.u8()).toBe(1);
    expect(p80.reader.str()).toBe("bazzi : 收裝備");

    // PUserInfoResult (C->S 66 -> S->C 73)
    const uiq = PacketWriter.withOpcode(66, 2);
    uiq.str("dao");
    uiq.u8(0);
    p1.chClient.send(uiq);
    const p73 = await p1.chClient.waitOpcode(73);
    expect(p73.reader.u32()).toBe(1);
    expect(p73.reader.u32()).toBe(0);
    expect(p73.reader.str()).toBe("dao");

    // Shop redirect (C->S 319 -> S->C 261: u8 1 = ok!)
    const srReq = PacketWriter.withOpcode(319, 2);
    srReq.u8(0);
    p1.chClient.send(srReq);
    expect((await p1.chClient.waitOpcode(261)).reader.u8()).toBe(1);

    // Square redirect (C->S 388 -> S->C 373: u8 1, u8 chType, u32 chId, u32 ip_host, u16 port)
    p1.chClient.send(PacketWriter.withOpcode(388, 2));
    const p373 = await p1.chClient.waitOpcode(373);
    expect(p373.reader.u8()).toBe(1);
    p373.reader.u8();
    p373.reader.u32();
    expect(p373.reader.u32()).toBe(0x7f000001);
    expect(p373.reader.u16()).toBe(srv.ports.squareTcp);

    // Create room (C->S 75 -> S->C 82 u8 0 + room info to p1, S->C 87 to p2!)
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("村莊十高手房");
    cr.str("");
    cr.u8(0);
    cr.u8(1);
    cr.u8(2);
    cr.u32(1);
    p1.chClient.send(cr);

    const p82 = await p1.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0); // resultCode = 0 (sub_4E52D1)!
    const roomId = p82.reader.u16();
    const roomKey = p82.reader.u32();
    expect(p82.reader.u8()).toBe(0); // roomOption (sub_62B5CA)
    expect(p82.reader.u8()).toBe(0); // gameMode (sub_62A785)
    expect(p82.reader.u8()).toBe(0); // hostSlot = 0 (sub_62A5B7)
    expect(p82.reader.remaining).toBe(0);
    await p1.chClient.waitOpcode(103);

    // S->C 85 ('U', sub_4E37F7 -> 4E3583): full RoomListEntry_Battle (includes isPlaying & mapCode!)
    const p85List = await p2.chClient.waitOpcode(85);
    expect(p85List.reader.u16()).toBe(roomId);
    expect(p85List.reader.u32()).toBe(roomKey);
    expect(p85List.reader.str()).toBe("村莊十高手房");

    // Room detail query (C->S 67 -> S->C 86 'V': sub_4E51B3 u8 1 = ok, 8 slots, u32 mapId; 0 = NotValidRoomInfo!)
    const rd = PacketWriter.withOpcode(67, 2);
    rd.u16(roomId);
    rd.u32(roomKey);
    p2.chClient.send(rd);
    const p86 = await p2.chClient.waitOpcode(86);
    expect(p86.reader.u8()).toBe(1);
    expect(p86.reader.u8()).toBe(1); // slot 0 occupied
    p86.reader.u8(); // char
    expect(p86.reader.str()).toBe("bazzi");

    // P2 joins room (C->S 76 -> S->C 83: sub_4F2C4B u8 hostSlot + sub_4E3FD9 u16 roomId, u8 gameMode, u8 roomOption!)
    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(roomId);
    jr.u32(roomKey);
    jr.str("");
    jr.u8(1);
    jr.u8(4);
    p2.chClient.send(jr);
    const j83 = await p2.chClient.waitOpcode(83);
    expect(j83.reader.u8()).toBe(0); // success
    expect(j83.reader.u8()).toBe(0); // hostSlot (sub_4F2C4B -> sub_62A5B7)
    expect(j83.reader.u16()).toBe(roomId); // sub_4E3FD9
    expect(j83.reader.u8()).toBe(0); // gameMode
    expect(j83.reader.u8()).toBe(0); // roomOption
    expect(j83.reader.remaining).toBe(0);
    const j111 = await p2.chClient.waitOpcode(111);
    expect(j111.reader.u16()).toBe(1);
    await p1.chClient.waitOpcode(103);

    // Room title change (C->S 83 -> S->C 94: sub_4FE0FE normal channel str title, str pwd, u8 opt1, u8 opt2!)
    const rt = PacketWriter.withOpcode(83, 2);
    rt.str("高手對決房");
    rt.str("");
    p1.chClient.send(rt);
    const p94 = await p2.chClient.waitOpcode(94);
    expect(p94.reader.str()).toBe("高手對決房");
    expect(p94.reader.str()).toBe("");
    p94.reader.u8(); // roomOption
    p94.reader.u8(); // gameMode
    expect(p94.reader.remaining).toBe(0);

    // Speech bubble (C->S 22 -> S->C 25: sub_4CB8F4 str text, u8 flag!)
    const bub = PacketWriter.withOpcode(22, 2);
    bub.u8(0);
    bub.str("衝啊！");
    p1.chClient.send(bub);
    const p25 = await p2.chClient.waitOpcode(25);
    expect(p25.reader.str()).toBe("衝啊！");
    expect(p25.reader.u8()).toBe(0);
    expect(p25.reader.remaining).toBe(0);

    // /find online + missing (C->S 68 -> S->C 74: sub_4CDD43 exact layout!)
    const findOk = PacketWriter.withOpcode(68, 2);
    findOk.str("dao");
    p1.chClient.send(findOk);
    const p74ok = await p1.chClient.waitOpcode(74);
    expect(p74ok.reader.u8()).toBe(1);
    expect(p74ok.reader.str()).toBe("dao");
    expect(p74ok.reader.u8()).toBe(1); // channel/room state
    expect(p74ok.reader.u32()).toBeGreaterThan(0);
    expect(p74ok.reader.str().length).toBeGreaterThan(0);
    expect(p74ok.reader.u16()).toBeGreaterThan(0);
    expect(p74ok.reader.str()).toBe("高手對決房");
    expect(p74ok.reader.u8()).toBe(0);
    expect(p74ok.reader.remaining).toBe(0);

    const findMiss = PacketWriter.withOpcode(68, 2);
    findMiss.str("no_such_user_xyz");
    p1.chClient.send(findMiss);
    const p74miss = await p1.chClient.waitOpcode(74);
    expect(p74miss.reader.u8()).toBe(0);
    expect(p74miss.reader.remaining).toBe(0);

    // Room emoticon (C->S 95 -> S->C 117!)
    const emo = PacketWriter.withOpcode(95, 2);
    emo.u8(1);
    emo.u8(2);
    emo.u8(3);
    emo.u16(0);
    p2.chClient.send(emo);
    const p117 = await p1.chClient.waitOpcode(117);
    expect(p117.reader.u8()).toBe(1);
    expect(p117.reader.u8()).toBe(2);

    // P2 switches team to 1 (C->S 87 -> S->C 107)
    const tm = PacketWriter.withOpcode(87, 2);
    tm.u8((0 << 4) | 1);
    p2.chClient.send(tm);
    expect((await p1.chClient.waitOpcode(107)).reader.u8()).toBe((1 << 4) | 1);

    // P2 switches char to 5 (C->S 88 -> S->C 108)
    const chg = PacketWriter.withOpcode(88, 2);
    chg.u8(0);
    chg.u8(5);
    p2.chClient.send(chg);
    const p108 = await p1.chClient.waitOpcode(108);
    expect(p108.reader.u8()).toBe(1);
    expect(p108.reader.u8()).toBe(5);

    // P2 toggles ready (C->S 85 -> S->C 105 SlotState3 update; bit 0 = isClosed=0, bit 2 = 0x04 READY!)
    const rdy = PacketWriter.withOpcode(85, 2);
    rdy.u8(1);
    rdy.u32(0);
    p2.chClient.send(rdy);
    const p105 = await p1.chClient.waitOpcode(105);
    expect(p105.reader.u8()).toBe(1); // slot 1
    const s3 = p105.reader.raw(3);
    expect(s3[0]).toBe(0x04); // isClosed=0, isHost=0, READY=0x04
    expect(s3[1]! & 0x3f).toBe(5); // selected charId
    p105.reader.u8(); // colorIdx (CPrepareStage L225942)
    expect(p105.reader.remaining).toBe(0);

    // P1 changes map to 2 (C->S 86 -> S->C 111)
    const sm = PacketWriter.withOpcode(86, 2);
    sm.u16(2);
    sm.u32(2);
    p1.chClient.send(sm);
    const p111 = await p2.chClient.waitOpcode(111);
    expect(p111.reader.u16()).toBe(2);
    expect(p111.reader.u32()).toBe(2);

    // P1 starts game (C->S 93 -> S->C 115)
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(2);
    sg.u32(0);
    sg.u8(0);
    sg.u32(2);
    p1.chClient.send(sg);
    await p1.chClient.waitOpcode(115);
    await p2.chClient.waitOpcode(115);

    // Both finish map load (C->S 130 -> S->C 137)
    p1.chClient.send(PacketWriter.withOpcode(130, 2));
    p2.chClient.send(PacketWriter.withOpcode(130, 2));

    const p137 = await p1.chClient.waitOpcode(137);
    p137.reader.u32(); // randSeed
    p137.reader.u32(); // roundId
    expect(p137.reader.u32()).toBe(180);
    expect(p137.reader.u32()).toBe(120);
    expect(p137.reader.u8()).toBe(0);
    expect(p137.reader.u32()).toBe(0x7f000001);
    expect(p137.reader.u16()).toBe(srv.ports.udpRelay);
    expect(p137.reader.u8()).toBe(0);
    // Slots 0 & 1 are occupied players -> hasPeer=1 + 3*(u32 0, u16 0) forces relay without sub_62D253 wipe!
    for (let i = 0; i < 10; i++) {
      const hasPeer = p137.reader.u8();
      if (i === 0 || i === 1) {
        expect(hasPeer).toBe(1);
        for (let ep = 0; ep < 3; ep++) {
          expect(p137.reader.u32()).toBe(0);
          expect(p137.reader.u16()).toBe(0);
        }
      } else {
        expect(hasPeer).toBe(0);
      }
    }
    expect(p137.reader.remaining).toBe(0);
    await p2.chClient.waitOpcode(137);

    // P1 places bomb (C->S 107 -> S->C 140!)
    const pb = PacketWriter.withOpcode(107, 2);
    pb.u16(1);
    pb.u8(0);
    pb.u32(99);
    pb.u8(5);
    pb.u8(6);
    pb.u8(1);
    pb.u8(3);
    p1.chClient.send(pb);
    const p140 = await p2.chClient.waitOpcode(140);
    expect(p140.reader.u16()).toBe(1);
    expect(p140.reader.u8()).toBe(0);
    expect(p140.reader.u32()).toBe(99);
    const srvBombId = p140.reader.u32();

    // P1 explodes bomb (C->S 109 -> S->C 139 sub_51791E! NOT S->C 141 which cancels unconfirmed clientBombId!)
    const ex = PacketWriter.withOpcode(109, 2);
    ex.u16(srvBombId);
    ex.u8(3); // tileX
    ex.u8(4); // tileY
    ex.u16(300); // delay/param
    p1.chClient.send(ex);
    const p139 = await p2.chClient.waitOpcode(139);
    expect(p139.reader.u8()).toBe(1); // cnt = 1
    expect(p139.reader.u16()).toBe(srvBombId); // serverBombId (*(bomb+144))
    expect(p139.reader.u8()).toBe(0); // action = 0 (explode via sub_52D9BE)
    expect(p139.reader.u32()).toBe(300); // a4 (only present when action === 0)
    expect(p139.reader.remaining).toBe(0);

    // Timebomb event (C->S 147 -> S->C 186 PTimebombServer!)
    const tb = PacketWriter.withOpcode(147, 2);
    tb.u32(2); // subType=2 (has param!)
    tb.u32(1); // targetSlot=1
    p1.chClient.send(tb);
    const p186 = await p2.chClient.waitOpcode(186);
    expect(p186.reader.u32()).toBe(2);
    expect(p186.reader.u32()).toBe(1);
    expect(p186.reader.remaining).toBe(0);

    // Dart throw (C->S 124 -> S->C 149!) & CNetSyncMan (C->S 138 -> S->C 180!)
    const dart = PacketWriter.withOpcode(124, 2);
    dart.u8(3);
    dart.u8(4);
    dart.u8(0x10);
    p1.chClient.send(dart);
    const p149 = await p2.chClient.waitOpcode(149);
    expect(p149.reader.u8()).toBe(3);

    const ns = PacketWriter.withOpcode(138, 2);
    ns.u16(42);
    ns.u32(0x1234);
    p1.chClient.send(ns);
    const p180 = await p2.chClient.waitOpcode(180);
    expect(p180.reader.u16()).toBe(42);
    expect(p180.reader.u32()).toBe(0x1234);

    // Structured C->S 113 -> S->C 147 (sub_51F086) branch coverage (subType 0, 2, 3, 5, 13, 14)
    const ev0 = PacketWriter.withOpcode(113, 2);
    ev0.u8((0x0 << 4) | 0); ev0.u16(40); ev0.u16(80); ev0.u8(1); ev0.u8(2); ev0.u8(3);
    p1.chClient.send(ev0);
    await p1.chClient.waitOpcode(147);
    const r147_0 = await p2.chClient.waitOpcode(147);
    expect([r147_0.reader.u8(), r147_0.reader.u16(), r147_0.reader.u16()]).toEqual([0, 40, 80]);
    expect([r147_0.reader.u8(), r147_0.reader.u8(), r147_0.reader.u8()]).toEqual([1, 2, 3]);
    expect(r147_0.reader.remaining).toBe(0);

    const ev2 = PacketWriter.withOpcode(113, 2);
    ev2.u8((0x2 << 4) | 1); ev2.u16(120); ev2.u16(160);
    p2.chClient.send(ev2);
    await p2.chClient.waitOpcode(147);
    const r147_2 = await p1.chClient.waitOpcode(147);
    expect([r147_2.reader.u8(), r147_2.reader.u16(), r147_2.reader.u16()]).toEqual([0x21, 120, 160]);
    expect(r147_2.reader.remaining).toBe(0);

    const ev3 = PacketWriter.withOpcode(113, 2);
    ev3.u8((0x3 << 4) | 1); ev3.u16(120); ev3.u16(160); ev3.u8(0);
    p1.chClient.send(ev3);
    await p1.chClient.waitOpcode(147);
    const r147_3 = await p2.chClient.waitOpcode(147);
    expect([r147_3.reader.u8(), r147_3.reader.u16(), r147_3.reader.u16(), r147_3.reader.u8()]).toEqual([0x31, 120, 160, 0]);
    expect(r147_3.reader.remaining).toBe(0);

    const ev5 = PacketWriter.withOpcode(113, 2);
    ev5.u8((0x5 << 4) | 0); ev5.u16(40); ev5.u16(80); ev5.u8(1); ev5.u8(7); ev5.u16(100); ev5.u16(200);
    p1.chClient.send(ev5);
    await p1.chClient.waitOpcode(147);
    const r147_5 = await p2.chClient.waitOpcode(147);
    expect([r147_5.reader.u8(), r147_5.reader.u16(), r147_5.reader.u16()]).toEqual([0x50, 40, 80]);
    expect([r147_5.reader.u8(), r147_5.reader.u8(), r147_5.reader.u16(), r147_5.reader.u16()]).toEqual([1, 7, 100, 200]);
    expect(r147_5.reader.remaining).toBe(0);

    const ev13 = PacketWriter.withOpcode(113, 2);
    ev13.u8((0xd << 4) | 0); ev13.u16(40); ev13.u16(80); ev13.u8(9); ev13.u8(10);
    p1.chClient.send(ev13);
    await p1.chClient.waitOpcode(147);
    const r147_13 = await p2.chClient.waitOpcode(147);
    expect([r147_13.reader.u8(), r147_13.reader.u16(), r147_13.reader.u16(), r147_13.reader.u8(), r147_13.reader.u8()]).toEqual([0xd0, 40, 80, 9, 10]);
    expect(r147_13.reader.remaining).toBe(0);

    // C->S 103 (sub_593DFD): MyPage close preference save (persists status_flag, no bogus S->C 134)
    const mpOpt = PacketWriter.withOpcode(103, 2);
    mpOpt.u8(0);
    mpOpt.u8(5);
    p1.chClient.send(mpOpt);

    const ev14 = PacketWriter.withOpcode(113, 2);
    ev14.u8((0xe << 4) | 0); ev14.u16(40); ev14.u16(80); ev14.u8(1); ev14.u32(0xbeef);
    p1.chClient.send(ev14);
    await p1.chClient.waitOpcode(147);
    const r147_14 = await p2.chClient.waitOpcode(147);
    expect([r147_14.reader.u8(), r147_14.reader.u16(), r147_14.reader.u16(), r147_14.reader.u8(), r147_14.reader.u32()]).toEqual([0xe0, 40, 80, 1, 0xbeef]);
    expect(r147_14.reader.remaining).toBe(0);
    expect(srv.db.getCharacterByNickname("bazzi")!.status_flag).toBe(5);

    // P2 dies by P1 (C->S 113 subType=4 -> S->C 147 + S->C 151 GameResultData!)
    const die = PacketWriter.withOpcode(113, 2);
    die.u8((0x4 << 4) | 1);
    die.u16(200);
    die.u16(240);
    die.u8(0); // killerSlot = P1
    die.u8(1); // dropCnt = 1
    die.u8(5); die.u8(6); die.u8(2); // dropped item (x=5, y=6, itemId=2)
    p2.chClient.send(die);

    const r147_4 = await p1.chClient.waitOpcode(147);
    expect([r147_4.reader.u8(), r147_4.reader.u16(), r147_4.reader.u16()]).toEqual([0x41, 200, 240]);
    expect([r147_4.reader.u8(), r147_4.reader.u8()]).toEqual([0, 1]);
    expect([r147_4.reader.u8(), r147_4.reader.u8(), r147_4.reader.u8()]).toEqual([5, 6, 2]);
    expect(r147_4.reader.remaining).toBe(0);

    const p151 = await p1.chClient.waitOpcode(151);
    expect(p151.reader.u8()).toBe(0);
    p151.reader.u8();
    expect(p151.reader.u8()).toBe(0);
    await p2.chClient.waitOpcode(151);

    const bazziRow = srv.db.getCharacterByNickname("bazzi")!;
    const daoRow = srv.db.getCharacterByNickname("dao")!;
    expect(bazziRow.wins).toBe(1);
    expect(bazziRow.kills).toBe(1);
    expect(bazziRow.exp).toBe(145);
    expect(daoRow.losses).toBe(1);

    // Both ack match end (C->S 146(u8 1) -> S->C 156 back to prepare stage; NEVER echo S->C 185 to avoid 2^N loop!)
    const ack1 = PacketWriter.withOpcode(146, 2);
    ack1.u8(1);
    const ack2 = PacketWriter.withOpcode(146, 2);
    ack2.u8(1);
    p1.chClient.send(ack1);
    p2.chClient.send(ack2);
    const p156 = await p1.chClient.waitOpcode(156);
    expect(p156.reader.u8()).toBe(0);
    await p2.chClient.waitOpcode(156);

    // ---- Phase 4: Social (Memo 242..246, Couple 250..254, Guild 292..315) ----
    // Self-send rejected with code 12 (CannotSendMsgMySelf), unknown with 11 (WrongIDForSMS)
    const selfMemo = PacketWriter.withOpcode(300, 2);
    selfMemo.str("bazzi");
    selfMemo.str("bazzi");
    selfMemo.str("self");
    p1.chClient.send(selfMemo);
    const p242self = await p1.chClient.waitOpcode(242);
    expect(p242self.reader.u8()).toBe(12);
    expect(p242self.reader.remaining).toBe(0);

    const badMemo = PacketWriter.withOpcode(300, 2);
    badMemo.str("bazzi");
    badMemo.str("nobody_xyz");
    badMemo.str("hi");
    p1.chClient.send(badMemo);
    const p242bad = await p1.chClient.waitOpcode(242);
    expect(p242bad.reader.u8()).toBe(11);
    expect(p242bad.reader.remaining).toBe(0);

    const memo = PacketWriter.withOpcode(300, 2);
    memo.str("bazzi");
    memo.str("dao");
    memo.str("剛剛那場讚喔！");
    p1.chClient.send(memo);
    const p242ok = await p1.chClient.waitOpcode(242);
    expect(p242ok.reader.u8()).toBe(10); // MessageSuccess (sub_49C1ED)
    expect(p242ok.reader.remaining).toBe(0);
    expect((await p2.chClient.waitOpcode(246)).reader.u8()).toBe(1);

    // Memo list (C->S 301 -> S->C 243: u8 15, u8 cnt, ...) + delete single memo (C->S 302 -> S->C 244: u8 only!)
    const mlist = PacketWriter.withOpcode(301, 2);
    mlist.str("dao");
    mlist.u8(0);
    p2.chClient.send(mlist);
    const p243 = await p2.chClient.waitOpcode(243);
    expect(p243.reader.u8()).toBe(15);
    expect(p243.reader.u8()).toBe(1);
    const memoId = p243.reader.u32();
    expect(p243.reader.str()).toBe("bazzi");
    expect(p243.reader.str()).toBe("剛剛那場讚喔！");
    p243.reader.u16();
    p243.reader.u16();
    p243.reader.u16();
    p243.reader.u16();
    p243.reader.u8();
    expect(p243.reader.remaining).toBe(0);

    const mdel = PacketWriter.withOpcode(302, 2);
    mdel.str("dao");
    mdel.u32(memoId);
    p2.chClient.send(mdel);
    const p244 = await p2.chClient.waitOpcode(244);
    expect(p244.reader.u8()).toBe(0);
    expect(p244.reader.remaining).toBe(0);

    // Couple propose -> S->C 253(pIdx, 2, target) + S->C 251 -> accept -> S->C 252(pIdx, 13, partner, "", ring)
    const prop = PacketWriter.withOpcode(307, 2);
    prop.u8(0);
    prop.str("dao");
    prop.str("當我情侶吧");
    p1.chClient.send(prop);
    const propAck = await p1.chClient.waitOpcode(253);
    expect(propAck.reader.u8()).toBe(0); // playerIdx
    expect(propAck.reader.u8()).toBe(2); // pending OK (sub_63FC3C)
    expect(propAck.reader.str()).toBe("dao");
    expect(propAck.reader.remaining).toBe(0);
    const ask = await p2.chClient.waitOpcode(251);
    expect(ask.reader.u8()).toBe(0);
    expect(ask.reader.str()).toBe("bazzi");

    const accCp = PacketWriter.withOpcode(308, 2);
    accCp.u8(0);
    accCp.u8(1);
    p2.chClient.send(accCp);
    const cpRes1 = await p1.chClient.waitOpcode(252);
    expect(cpRes1.reader.u8()).toBe(0); // playerIdx FIRST (sub_63FD1D)
    expect(cpRes1.reader.u8()).toBe(13); // 13 = CoupleSuccess (NOT 0!)
    expect(cpRes1.reader.str()).toBe("dao"); // partnerNick for bazzi
    expect(cpRes1.reader.str()).toBe("");
    expect(cpRes1.reader.u8()).toBe(1); // ringLevel (1..6), read ONLY when code == 13
    expect(cpRes1.reader.remaining).toBe(0);
    const cpRes2 = await p2.chClient.waitOpcode(252);
    expect(cpRes2.reader.u8()).toBe(0);
    expect(cpRes2.reader.u8()).toBe(13);
    expect(cpRes2.reader.str()).toBe("bazzi"); // partnerNick for dao
    expect(cpRes2.reader.str()).toBe("");
    expect(cpRes2.reader.u8()).toBe(1);
    expect(cpRes2.reader.remaining).toBe(0);
    expect(srv.db.getCouple(bazziRow.id)?.partner_name).toBe("dao");

    p1.chClient.send(PacketWriter.withOpcode(306, 2));
    const p250 = await p1.chClient.waitOpcode(250);
    expect(p250.reader.u8()).toBe(1);
    expect(p250.reader.u8()).toBe(1);
    expect(p250.reader.u8()).toBeGreaterThanOrEqual(1); // ringLv
    expect(p250.reader.str()).toBe("dao");
    expect(p250.reader.u16()).toBe(0); // anniversaryDays (sub_63FA88)
    expect(p250.reader.remaining).toBe(0);

    // Guild create (C->S 342 -> S->C 296: u8 1=MakeGuildSuccess, str name, u32 guildId!)
    const gc = PacketWriter.withOpcode(342, 2);
    gc.str("bazzi");
    gc.str("爆爆戰隊");
    gc.str("歡迎高手");
    gc.str("每日團戰");
    gc.str("TW");
    p1.chClient.send(gc);
    const p296 = await p1.chClient.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1); // 1 = MakeGuildSuccess (sub_5AEFAE)!
    expect(p296.reader.str()).toBe("爆爆戰隊");
    const guildId = p296.reader.u32();

    // Guild list (C->S 336 -> S->C 292: u16 cnt, entries, u32 total AT END!)
    const gl = PacketWriter.withOpcode(336, 2);
    gl.str("bazzi");
    gl.u32(0);
    p1.chClient.send(gl);
    const p292 = await p1.chClient.waitOpcode(292);
    expect(p292.reader.u16()).toBe(1);

    // Pending/self guild summary (C->S 353 L399525 -> S->C 310: str guildName, str masterName, u32 guildId)
    const gs353 = PacketWriter.withOpcode(353, 2);
    gs353.str("bazzi");
    gs353.str("bazzi");
    p1.chClient.send(gs353);
    const p310 = await p1.chClient.waitOpcode(310);
    expect(p310.reader.str()).toBe("爆爆戰隊");
    expect(p310.reader.str()).toBe("bazzi");
    expect(p310.reader.u32()).toBe(guildId);

    // Apply (C->S 340 ConfirmGuildJoin -> S->C 298 code=2 GuildWaitRequest!) + pending count (S->C 314!) + request list (S->C 303: msg then date!) + approve (S->C 300 + push 298 code=1!)
    const ga = PacketWriter.withOpcode(340, 2);
    ga.str("dao");
    ga.u32(guildId);
    p2.chClient.send(ga);
    const p298Wait = await p2.chClient.waitOpcode(298);
    expect(p298Wait.reader.u8()).toBe(2); // GuildWaitRequest -> sub_4DC7EC(pIdx, 1)
    expect(p298Wait.reader.u8()).toBe(0);
    expect(p298Wait.reader.str()).toBe("爆爆戰隊");
    expect(p298Wait.reader.remaining).toBe(0);

    const gpc = PacketWriter.withOpcode(356, 2);
    gpc.u32(guildId);
    p1.chClient.send(gpc);
    expect((await p1.chClient.waitOpcode(314)).reader.u32()).toBe(1);

    const grq = PacketWriter.withOpcode(347, 2);
    grq.str("bazzi");
    grq.u32(guildId);
    p1.chClient.send(grq);
    const p303 = await p1.chClient.waitOpcode(303);
    expect(p303.reader.u16()).toBe(1);
    expect(p303.reader.str()).toBe("dao");
    expect(p303.reader.u32()).toBeGreaterThanOrEqual(1);
    p303.reader.str(); // msg
    expect(p303.reader.str()).toMatch(/^\d{4}-\d{2}-\d{2}$/); // date

    const gApp = PacketWriter.withOpcode(339, 2);
    gApp.u8(0);
    gApp.u32(guildId);
    gApp.u16(1);
    gApp.str("dao");
    p1.chClient.send(gApp);
    expect((await p1.chClient.waitOpcode(300)).reader.u8()).toBe(1); // sub_5B1317: 1 = JobSuccess
    // Online applicant receives S->C 298 (code=1 joined, pIdx=0, guildName, guildId, mark)
    const p298Join = await p2.chClient.waitOpcode(298);
    expect(p298Join.reader.u8()).toBe(1);
    expect(p298Join.reader.u8()).toBe(0);
    expect(p298Join.reader.str()).toBe("爆爆戰隊");
    expect(p298Join.reader.u32()).toBe(guildId);
    p298Join.reader.u32(); // mark
    expect(p298Join.reader.remaining).toBe(0);

    const gChat = PacketWriter.withOpcode(47, 2);
    gChat.u32(guildId);
    gChat.u8(1);
    gChat.str("公會大家好！");
    p1.chClient.send(gChat);
    const gRecv = await p2.chClient.waitOpcode(17);
    expect(gRecv.reader.str()).toBe("[公會] bazzi : 公會大家好！");
    expect(gRecv.reader.u32()).toBe(guildId);

    // ---- Phase 4: Quests (43,44 -> S->C 248) & Reports (105) ----
    const qAdv = PacketWriter.withOpcode(43, 2);
    qAdv.u8(0);
    qAdv.u32(101);
    qAdv.u32(1);
    p1.chClient.send(qAdv);
    const q248a = await p1.chClient.waitOpcode(248);
    expect(q248a.reader.u8()).toBe(0);
    expect(q248a.reader.u32()).toBe(101);
    expect(q248a.reader.u32()).toBe(0); // sub_64AEF9: recordCnt = 0 (unconditional; HasFlag(34) TW=False)
    expect(q248a.reader.u8()).toBe(0); // hasActive = 0
    expect(q248a.reader.remaining).toBe(0);

    const lucciBeforeQ = srv.db.getCharacterById(bazziRow.id)!.lucci;
    const qDone = PacketWriter.withOpcode(44, 2);
    qDone.u8(0);
    qDone.u32(101);
    qDone.u32(0);
    p1.chClient.send(qDone);
    const q248b = await p1.chClient.waitOpcode(248);
    expect(q248b.reader.u8()).toBe(0);
    expect(q248b.reader.u32()).toBe(101);
    expect(q248b.reader.u32()).toBe(0); // sub_64AEF9: recordCnt = 0
    expect(q248b.reader.u8()).toBe(1); // hasActive = 1 -> sub_64AC4E
    expect(q248b.reader.u32()).toBe(1);
    expect(q248b.reader.u32()).toBe(101);
    expect(q248b.reader.u8()).toBe(0);
    for (let i = 0; i < 6; i++) expect(q248b.reader.u32()).toBe(0); // sub_64AC4E reads 6*u32 in BOTH branches!
    expect(q248b.reader.remaining).toBe(0);
    expect(srv.db.getCharacterById(bazziRow.id)!.lucci).toBe(lucciBeforeQ + 300);

    // C->S 105 (sub_488713): str target, u16 reasonCode, u8 subCode, str desc, u8 hasFlag32
    const rep = PacketWriter.withOpcode(105, 2);
    rep.str("dao");
    rep.u16(301);
    rep.u8(0);
    rep.str("測試檢舉");
    rep.u8(0);
    p1.chClient.send(rep);
    await p1.chClient.waitOpcode(21);
    const repRow = srv.db.db.query("SELECT reason_code, description FROM reports ORDER BY id DESC LIMIT 1").get() as {
      reason_code: number;
      description: string;
    };
    expect(repRow.reason_code).toBe(301);
    expect(repRow.description).toBe("測試檢舉");

    // ---- Phase 4: Shop + Coupon + Gift + Macro + Basket + Gacha + UserMarket ----
    const shopP1 = await TestClient.open(srv.ports.shopTcp);
    const s37 = PacketWriter.withOpcode(37, 2);
    s37.u8(1);
    s37.u8(1);
    s37.str("bazzi");
    s37.u32(p1.authKey);
    s37.u8(0);
    s37.u32(0);
    shopP1.send(s37);
    await shopP1.waitOpcode(198);
    // S->C 16 (sub_4DD3B1): EnterShopStageNew (4th field = lucci, NOT cash_balance; NEVER S->C 202!)
    const p16Shop = await shopP1.waitOpcode(16);
    expect(p16Shop.reader.u8()).toBe(0);
    expect(p16Shop.reader.u8()).toBe(0);
    expect(p16Shop.reader.u32()).toBe(0);
    expect(p16Shop.reader.u32()).toBe(srv.db.getCharacterById(bazziRow.id)!.lucci);
    expect(p16Shop.reader.u32()).toBe(srv.world.shopStockStream.streamHash);
    expect(p16Shop.reader.u32()).toBe(srv.world.shopStringTableStream.streamHash);
    expect(p16Shop.reader.u32()).toBe(srv.world.packageMapStream.streamHash);
    expect(p16Shop.reader.str()).toBe("");
    expect(p16Shop.reader.u32()).toBe(0);
    expect(p16Shop.reader.remaining).toBe(0);

    // Buy Lucci item 1001 -> S->C 200 (sub_587D68 rewinds a2[7]=0; R_u16 -> sub_612C03: direct u8 0, raw(8) oleDate) + S->C 196
    const buy = PacketWriter.withOpcode(273, 2);
    buy.u32(1001);
    buy.u32(0);
    shopP1.send(buy);
    const p200 = await shopP1.waitOpcode(200);
    expect(p200.reader.u8()).toBe(0); // BuyResult status = 0 (ok, NO leading playerIdx/itemId!)
    p200.reader.raw(8); // expireTime64
    expect(p200.reader.remaining).toBe(0);
    await shopP1.waitOpcode(196);
    const boughtUid = srv.db.getInventory(bazziRow.id).find((it) => it.item_id === 1001)!.uid;
    expect(boughtUid).toBeGreaterThan(0);

    // Sell back bought item -> S->C 212 (sub_59967C!)
    // C->S 286 (L468604): u32 itemId, u32 slotIdxOrUid -> S->C 212 (sub_59967C case 0: str nick, u32 itemId [sub_606E15], u32 uid, u32 deltaPayout)
    const sell = PacketWriter.withOpcode(286, 2);
    sell.u32(1001);
    sell.u32(boughtUid);
    shopP1.send(sell);
    const p212 = await shopP1.waitOpcode(212);
    expect(p212.reader.u8()).toBe(0);
    expect(p212.reader.str()).toBe("bazzi");
    expect(p212.reader.u32()).toBe(1001); // item_id passed to sub_606E15
    expect(p212.reader.u32()).toBe(boughtUid);
    expect(p212.reader.u32()).toBeGreaterThan(0); // delta payout added to local Lucci
    expect(p212.reader.remaining).toBe(0);

    // Target intro (C->S 292 -> S->C 222: str) & wardrobe preview (C->S 293 -> S->C 221: SlotAppearanceCompact, u32, u32)
    const qIntro = PacketWriter.withOpcode(292, 2);
    qIntro.str("bazzi");
    shopP1.send(qIntro);
    const p222 = await shopP1.waitOpcode(222);
    p222.reader.str();
    expect(p222.reader.remaining).toBe(0);

    const qWard = PacketWriter.withOpcode(293, 2);
    qWard.str("bazzi");
    shopP1.send(qWard);
    const p221 = await shopP1.waitOpcode(221);
    expect(p221.reader.u8()).toBe(0); // baseCount
    p221.reader.u16(); // charId
    p221.reader.u8();
    const wCnt = p221.reader.u16();
    for (let i = 0; i < wCnt; i++) p221.reader.u32();
    p221.reader.u16();
    p221.reader.u32();
    p221.reader.u32();
    expect(p221.reader.remaining).toBe(0);

    // Real CBasketDlg (驚喜蛋): C->S 318 add -> S->C 258, C->S 316 open pool -> S->C 259,
    // C->S 317 list -> S->C 258, C->S 318(0) clear -> S->C 258(0), C->S 315 break egg -> S->C 257 (loc_6469F7)!
    const bAdd = PacketWriter.withOpcode(318, 2);
    bAdd.u32(1002);
    bAdd.u8(0);
    shopP1.send(bAdd);
    const p258a = await shopP1.waitOpcode(258);
    expect(p258a.reader.u32()).toBe(1);
    expect(p258a.reader.u32()).toBe(1002);
    p258a.reader.u32(); p258a.reader.u32();
    expect(p258a.reader.str()).toBe("盾牌 (10個)");
    expect(p258a.reader.remaining).toBe(0);

    shopP1.send(PacketWriter.withOpcode(316, 2));
    const p259 = await shopP1.waitOpcode(259);
    expect(p259.reader.u32()).toBe(0);
    expect(p259.reader.remaining).toBe(0);

    const bClr = PacketWriter.withOpcode(318, 2);
    bClr.u32(0);
    bClr.u8(0);
    shopP1.send(bClr);
    const p258clr = await shopP1.waitOpcode(258);
    expect(p258clr.reader.u32()).toBe(0);
    expect(p258clr.reader.remaining).toBe(0);

    const bList = PacketWriter.withOpcode(317, 2);
    bList.u8(0);
    shopP1.send(bList);
    const p258b = await shopP1.waitOpcode(258);
    expect(p258b.reader.u32()).toBe(0);
    expect(p258b.reader.remaining).toBe(0);

    shopP1.send(PacketWriter.withOpcode(315, 2));
    const p257Fail = await shopP1.waitOpcode(257);
    expect(p257Fail.reader.u8()).toBe(0); // ErrorBuying (1B exact — loc_6469F7 calls R_u8 at 0x646A0E!)
    expect(p257Fail.reader.remaining).toBe(0);

    // Redeem coupon WELCOME2026 -> S->C 205 (sub_58A45C: u8 1, u32 cnt=1, raw(8) now, 4*u32!)
    const cpn = PacketWriter.withOpcode(284, 2);
    cpn.str("WELCOME2026");
    cpn.str("");
    shopP1.send(cpn);
    const p205 = await shopP1.waitOpcode(205);
    expect(p205.reader.u8()).toBe(1);
    expect(p205.reader.u32()).toBe(1); // cnt = 1 (NOT itemId!)
    p205.reader.raw(8); // serverNowOleDate
    expect(p205.reader.u32()).toBeGreaterThan(0); // itemId
    p205.reader.u32(); // qty
    p205.reader.u32(); // days
    expect(p205.reader.u32()).toBeGreaterThan(0); // uid
    expect(p205.reader.remaining).toBe(0);

    const cpn2 = PacketWriter.withOpcode(284, 2);
    cpn2.str("WELCOME2026");
    cpn2.str("");
    shopP1.send(cpn2);
    expect((await shopP1.waitOpcode(205)).reader.u8()).toBe(2); // TW sub_588A62 L354520: UsedCoupon

    // Save macro slot 0
    const mac = PacketWriter.withOpcode(278, 2);
    mac.u8(0);
    mac.u8(0);
    mac.u32(0);
    mac.str("GG!");
    shopP1.send(mac);
    const macRes = await shopP1.waitOpcode(198);
    expect(macRes.reader.u8()).toBe(1);
    macRes.reader.u32();
    expect(macRes.reader.str()).toBe("GG!");

    // Save equipment (C->S 277 -> S->C 197)
    const invBeforeEq = srv.db.getInventory(bazziRow.id);
    const eqItem = invBeforeEq[0]!;
    const eq = PacketWriter.withOpcode(277, 2);
    eq.u8(0);
    eq.u8(0);
    eq.u16(1);
    eq.u8(3);
    eq.u32(eqItem.uid);
    shopP1.send(eq);
    expect((await shopP1.waitOpcode(197)).reader.u8()).toBe(0);
    expect(srv.db.getInventoryItem(bazziRow.id, eqItem.uid)?.equip_slot).toBe(3);

    // Gachapon spin (C->S 310 -> S->C 255: sub_58739C u8 1=ok, u32 ticketId, str name, ShopItem SmartStream, 4*(u32,u32))
    const gacha = PacketWriter.withOpcode(310, 2);
    gacha.u32(4001);
    shopP1.send(gacha);
    const p255 = await shopP1.waitOpcode(255);
    expect(p255.reader.u8()).toBe(1); // 1 = ok (0 = ErrorBuying!)
    expect(p255.reader.u32()).toBe(4001); // consumed ticket itemId
    const gachaName = p255.reader.str();
    const gachaStream = new SmartStreamReader(decodeSmartStream(p255.reader.smartStream()).raw);
    // Verify sub_60C05D (ShopItem::Deserialize) exact 21 fields
    const sShopId = gachaStream.u32();
    expect(sShopId).toBeGreaterThan(0);
    gachaStream.u8(); // category
    expect(gachaStream.str()).toBe(gachaName);
    gachaStream.u16();
    gachaStream.u16();
    expect(gachaStream.u32()).toBe(sShopId); // +104 base itemId
    gachaStream.u32();
    gachaStream.str(); // desc
    gachaStream.u32();
    gachaStream.u32();
    gachaStream.u16(); // days
    gachaStream.u8(); // currency
    gachaStream.u16(); // quantity
    gachaStream.u16(); // minLevel
    gachaStream.u16(); // maxLevel
    gachaStream.u32(); // price
    gachaStream.u8();
    gachaStream.u8();
    gachaStream.u32();
    gachaStream.u16();
    gachaStream.u32();
    expect(gachaStream.remaining).toBe(0);
    for (let i = 0; i < 4; i++) {
      p255.reader.u32();
      p255.reader.u32();
    }
    expect(p255.reader.remaining).toBe(0);

    // Gift send P1 -> P2 -> S->C 238 (with BuyResult raw(8) oleDate!) + S->C 204 (sub_619D29 exact!)
    const gift = PacketWriter.withOpcode(283, 2);
    gift.u32(1002);
    gift.str("dao");
    gift.str("送你盾牌！");
    shopP1.send(gift);
    const p238 = await shopP1.waitOpcode(238);
    expect(p238.reader.str()).toBe("dao");
    expect(p238.reader.u32()).toBe(1002);
    p238.reader.raw(8); // oleDate
    expect(p238.reader.u8()).toBe(0);
    p238.reader.raw(8); // BuyResult expireTime64
    expect(p238.reader.remaining).toBe(0);

    const p204Push = await p2.chClient.waitOpcode(204); // online gift push!
    expect(p204Push.reader.u8()).toBe(1); // cnt = 1
    expect(p204Push.reader.u8()).toBe(1); // flag != 0
    expect(p204Push.reader.u32()).toBeGreaterThan(0); // giftId
    expect(p204Push.reader.u8()).toBe(200); // giftType = 200
    expect(p204Push.reader.u32()).toBe(1002); // itemId
    p204Push.reader.u32(); p204Push.reader.u8(); p204Push.reader.u8(); p204Push.reader.u16();
    expect(p204Push.reader.str()).toBe("bazzi");
    expect(p204Push.reader.str()).toBe("送你盾牌！");
    expect(p204Push.reader.remaining).toBe(0);

    // UserMarket: P1 lists (S->C 284 u16 res, u32 id), P2 browses (S->C 283) & buys (S->C 288), P1 claims (S->C 287)
    const bazziInv = srv.db.getInventory(bazziRow.id);
    const toSell = bazziInv.find((it) => it.equip_slot === 0xff)!;
    const ml = PacketWriter.withOpcode(329, 2);
    ml.u32(toSell.uid);
    ml.u32(1234);
    shopP1.send(ml);
    const p284 = await shopP1.waitOpcode(284);
    expect(p284.reader.u16()).toBe(0);
    expect(p284.reader.u32()).toBe(toSell.item_id); // sub_5E08D6: itemId for sub_604DAE + sub_61C8CF
    expect(p284.reader.remaining).toBe(0);

    const shopP2 = await TestClient.open(srv.ports.shopTcp);
    const s37b = PacketWriter.withOpcode(37, 2);
    s37b.u8(2);
    s37b.u8(1);
    s37b.str("dao");
    s37b.u32(p2.authKey);
    s37b.u8(0);
    s37b.u32(srv.world.itemCatalogStream.streamHash); // matching hash skips S->C 64!
    shopP2.send(s37b);
    const p16b = await shopP2.waitOpcode(16);
    expect(p16b.reader.u8()).toBe(0);
    expect(p16b.reader.u8()).toBe(0);
    expect(p16b.reader.u32()).toBe(0);
    p16b.reader.u32(); // lucci
    p16b.reader.u32(); // fxstock hash
    p16b.reader.u32(); // stringtable hash
    p16b.reader.u32(); // packagemap hash
    expect(p16b.reader.str()).toBe("");
    expect(p16b.reader.u32()).toBe(0);
    expect(p16b.reader.remaining).toBe(0);

    // P2 checks (C->S 288 -> S->C 204) & claims gift from P1 (C->S 289 -> S->C 214)
    shopP2.send(PacketWriter.withOpcode(288, 2));
    const p204List = await shopP2.waitOpcode(204);
    expect(p204List.reader.u8()).toBe(1); // cnt
    expect(p204List.reader.u8()).toBe(1); // flag
    const giftId = p204List.reader.u32();
    expect(p204List.reader.u8()).toBe(200);
    expect(p204List.reader.u32()).toBe(1002);
    p204List.reader.u32(); p204List.reader.u8(); p204List.reader.u8(); p204List.reader.u16();
    expect(p204List.reader.str()).toBe("bazzi");
    expect(p204List.reader.str()).toBe("送你盾牌！");
    expect(p204List.reader.remaining).toBe(0);

    const clm = PacketWriter.withOpcode(289, 2);
    clm.u32(giftId);
    shopP2.send(clm);
    const p214 = await shopP2.waitOpcode(214);
    expect(p214.reader.u32()).toBe(0); // rewardKind 0 = safe ack (never grants giftId as Lucci via sub_58991E!)
    expect(p214.reader.remaining).toBe(0);

    // Real QMark roulette stop when no unclaimed gifts remain: C->S 288 -> S->C 214 (u32 2, u32 500, u32 0)
    shopP2.send(PacketWriter.withOpcode(288, 2));
    const q214 = await shopP2.waitOpcode(214);
    expect(q214.reader.u32()).toBe(2); // rewardKind 2 = Lucci
    expect(q214.reader.u32()).toBe(500);
    expect(q214.reader.u32()).toBe(0);
    expect(q214.reader.remaining).toBe(0);

    // Enter market -> S->C 281 (u32 lucci) + 282 (u32 claimable, exact 4B!) + 291 (u32 cnt + u32[])
    shopP2.send(PacketWriter.withOpcode(327, 2));
    const m281 = await shopP2.waitOpcode(281);
    m281.reader.u32();
    expect(m281.reader.remaining).toBe(0);
    const m282 = await shopP2.waitOpcode(282);
    m282.reader.u32();
    expect(m282.reader.remaining).toBe(0);
    const m291 = await shopP2.waitOpcode(291);
    expect(m291.reader.u32()).toBe(0);
    expect(m291.reader.remaining).toBe(0);

    // Browse -> S->C 283 (u8 mainCat, u8 subCat, u16 cnt)
    const mbr = PacketWriter.withOpcode(328, 2);
    mbr.u8(0);
    mbr.u8(0);
    mbr.u16(0);
    shopP2.send(mbr);
    const p283 = await shopP2.waitOpcode(283);
    expect(p283.reader.u8()).toBe(0);
    expect(p283.reader.u8()).toBe(0);
    expect(p283.reader.u16()).toBeGreaterThanOrEqual(1);
    const listingId = p283.reader.u32();
    expect(p283.reader.u32()).toBe(toSell.item_id);

    // Buy -> S->C 288 (sub_5E0DBC: u16 res, u32 itemId, u32 newBuyerLucci, raw(8) oleDate)
    const mb = PacketWriter.withOpcode(333, 2);
    mb.u32(listingId);
    shopP2.send(mb);
    const p288 = await shopP2.waitOpcode(288);
    expect(p288.reader.u16()).toBe(0);
    expect(p288.reader.u32()).toBe(toSell.item_id); // sub_61C8CF catalog lookup
    const buyerLucciAfter = p288.reader.u32();
    expect(buyerLucciAfter).toBe(srv.db.getCharacterByNickname("dao")!.lucci);
    p288.reader.raw(8);
    expect(p288.reader.remaining).toBe(0);

    // Claim -> S->C 287 (sub_5E0CBA: u16 res, u32 newPlayerLucci, u32 remainMarketLucci)
    const sellerBefore = srv.db.getCharacterById(bazziRow.id)!.lucci;
    const claim = PacketWriter.withOpcode(332, 2);
    claim.u8(0);
    claim.u32(1234); // CA.exe CS 332 sends withdrawAmount!
    shopP1.send(claim);
    const p287 = await shopP1.waitOpcode(287);
    expect(p287.reader.u16()).toBe(0);
    expect(p287.reader.u32()).toBe(sellerBefore + 1234); // sub_58441F wallet Lucci
    expect(p287.reader.u32()).toBe(0); // remainMarketLucci (this+23657)
    expect(p287.reader.remaining).toBe(0);

    shopP1.close();
    shopP2.close();

    // ---- Phase 4: Square (Secret Garden :3842, exact S->C 327..352!) ----
    const sq1 = await TestClient.open(srv.ports.squareTcp);
    const sq2 = await TestClient.open(srv.ports.squareTcp);
    const sqAuth = (name: string, key: number) => {
      const w = PacketWriter.withOpcode(6, 2);
      w.u8(1);
      w.str(name);
      w.u32(key);
      return w;
    };
    sq1.send(sqAuth("bazzi", p1.authKey));
    const p327a = await sq1.waitOpcode(327);
    expect(p327a.reader.str()).toBe("Square01");
    expect(p327a.reader.str()).toBe("Square");
    p327a.reader.u32();

    // sq1 requests full snapshot -> S->C 328 (sub_5F08BF: u16 cnt, SquarePlayer[])
    sq1.send(PacketWriter.withOpcode(366, 2));
    const p328 = await sq1.waitOpcode(328);
    expect(p328.reader.u16()).toBe(1);
    const slot1 = p328.reader.u16();

    // sq2 enters -> sq1 notified via S->C 330 (sub_5F0878)!
    sq2.send(sqAuth("dao", p2.authKey));
    await sq2.waitOpcode(327);
    const p330 = await sq1.waitOpcode(330);
    const slot2 = p330.reader.u16();

    // sq1 moves -> sq2 receives S->C 332 (u16 cnt=1, raw(8))!
    const mv = PacketWriter.withOpcode(372, 2);
    const raw8 = new Uint8Array(8);
    const dv = new DataView(raw8.buffer);
    dv.setUint32(0, (slot1 & 0xffff) | (400 << 16), true);
    dv.setUint32(4, 300 | (2 << 16), true);
    mv.raw(raw8);
    sq1.send(mv);
    const mvRecv = await sq2.waitOpcode(332);
    expect(mvRecv.reader.u16()).toBe(1);
    expect(mvRecv.reader.raw(8)).toEqual(raw8);

    // Square place bomb (C->S 369 10B -> S->C 340 sub_5E8DB5 23B base with serverBombId & serverTickMs!)
    const sqBomb = PacketWriter.withOpcode(369, 2);
    sqBomb.u16(slot1);
    sqBomb.u32(101); // clientBombId
    sqBomb.u8(5); // tileX
    sqBomb.u8(7); // tileY
    sqBomb.u8(2); // bombStyle
    sqBomb.u8(3); // power=3, no throw flag
    sq1.send(sqBomb);
    const p340 = await sq2.waitOpcode(340);
    expect(p340.reader.u16()).toBe(slot1);
    expect(p340.reader.u32()).toBe(101);
    const sqSrvBombId = p340.reader.u32();
    expect(sqSrvBombId).toBeGreaterThanOrEqual(1);
    p340.reader.u32(); // serverTickMs
    expect(p340.reader.u8()).toBe(5);
    expect(p340.reader.u8()).toBe(7);
    expect(p340.reader.u8()).toBe(2);
    expect(p340.reader.u8()).toBe(3);
    expect(p340.reader.u16()).toBe(sqSrvBombId & 0xffff);
    expect(p340.reader.u16()).toBe(0);
    expect(p340.reader.u8()).toBe(0);
    expect(p340.reader.remaining).toBe(0);

    // Square pick item (C->S 370 -> S->C 341 sub_5E98A9 exact 6B!)
    const sqPick = PacketWriter.withOpcode(370, 2);
    sqPick.u16(slot1);
    sqPick.u8(5);
    sqPick.u8(7);
    sqPick.u8(9); // itemObjId
    sqPick.u8(1); // itemId
    sq1.send(sqPick);
    const p341 = await sq2.waitOpcode(341);
    expect(p341.reader.u16()).toBe(slot1);
    expect(p341.reader.u8()).toBe(5);
    expect(p341.reader.u8()).toBe(7);
    expect(p341.reader.u8()).toBe(9);
    expect(p341.reader.u8()).toBe(1);
    expect(p341.reader.remaining).toBe(0);

    // Square domino placement (C->S 375 sub_5EBB42: u16 slotIdx, u8 tileX, u8 tileY -> S->C 346 sub_5E87C8)
    const sqDet = PacketWriter.withOpcode(375, 2);
    sqDet.u16(slot1);
    sqDet.u8(12);
    sqDet.u8(7);
    sq1.send(sqDet);
    const p346 = await sq2.waitOpcode(346);
    expect(p346.reader.u32()).toBeGreaterThanOrEqual(1);
    expect(p346.reader.u8()).toBe(12);
    expect(p346.reader.u8()).toBe(7);
    expect(p346.reader.remaining).toBe(0);

    // Square item use (C->S 376: u16, u32, u8, u8 -> S->C 347: sub_5E8B8B u16, u32, u8)
    const sqUse = PacketWriter.withOpcode(376, 2);
    sqUse.u16(slot1);
    sqUse.u32(9001);
    sqUse.u8(1);
    sqUse.u8(2);
    sq1.send(sqUse);
    const p347 = await sq2.waitOpcode(347);
    expect(p347.reader.u16()).toBe(slot1);
    expect(p347.reader.u32()).toBe(9001);
    expect(p347.reader.u8()).toBe(1);
    expect(p347.reader.remaining).toBe(0);

    // PK challenge -> S->C 350, reject (code 3) -> S->C 351(3), accept (code 0) -> S->C 351(0) + S->C 352!
    const pk = PacketWriter.withOpcode(379, 2);
    pk.u16(slot1);
    pk.u16(slot2);
    sq1.send(pk);
    expect((await sq2.waitOpcode(350)).reader.u16()).toBe(slot1);

    const pkRej = PacketWriter.withOpcode(380, 2);
    pkRej.u16(slot2);
    pkRej.u16(slot1);
    pkRej.u8(3); // PlayWithReject (sub_5EF20B)
    sq2.send(pkRej);
    const p351rej = await sq1.waitOpcode(351);
    expect(p351rej.reader.u16()).toBe(slot2);
    expect(p351rej.reader.u8()).toBe(3);
    expect(p351rej.reader.remaining).toBe(0);

    // Re-challenge before accept (prior C->S 379 was consumed by reject)
    sq1.send(pk);
    expect((await sq2.waitOpcode(350)).reader.u16()).toBe(slot1);

    const pkRep = PacketWriter.withOpcode(380, 2);
    pkRep.u16(slot2);
    pkRep.u16(slot1);
    pkRep.u8(0); // 0 = ACCEPT (sub_5EF20B / sub_5EEA6F case 0)
    sq2.send(pkRep);
    const p351 = await sq1.waitOpcode(351);
    expect(p351.reader.u16()).toBe(slot2);
    expect(p351.reader.u8()).toBe(0);
    expect(p351.reader.remaining).toBe(0);
    const p352 = await sq1.waitOpcode(352);
    expect(p352.reader.u16()).toBeGreaterThan(0);
    expect(p352.reader.u32()).toBeGreaterThan(0);
    expect(p352.reader.remaining).toBe(0);

    // sq1 leaves -> sq2 receives S->C 331 (sub_5EAE0D)!
    sq1.send(PacketWriter.withOpcode(368, 2));
    const left = await sq2.waitOpcode(331);
    expect(left.reader.u16()).toBe(slot1);

    sq1.close();
    sq2.close();
    p1.chClient.close();
    p2.chClient.close();
  });

  test("2P dual-account login, practice room (S->C 90), password room (S->C 83 code 1), quick join (S->C 84), delete (S->C 89)", async () => {
    const lc = await TestClient.open(srv.ports.loginTcp);
    const auth = PacketWriter.withOpcode(2, 2);
    auth.u8(2);
    auth.encStr("duo1", ENC_STR_KEY_USER);
    auth.encStr("pass1", ENC_STR_KEY_PASS);
    auth.encStr("duo2", ENC_STR_KEY_USER);
    auth.encStr("pass2", ENC_STR_KEY_PASS);
    auth.raw(new Uint8Array(16));
    auth.u32(0);
    auth.u32(0x7f000001);
    lc.send(auth);

    const p4 = await lc.waitOpcode(4);
    const duoPlayers = parseSc4LoginOk(p4.reader);
    expect(duoPlayers.length).toBe(2);
    const keys = duoPlayers.map((p) => p.authKey);
    lc.close();

    // Connect both players on one channel TCP socket via C->S 6 Variant A
    const ch = await TestClient.open(srv.ports.channelTcp);
    const c6 = PacketWriter.withOpcode(6, 2);
    c6.u8(2);
    c6.str("duo1");
    c6.u32(keys[0]!);
    c6.str("duo2");
    c6.u32(keys[1]!);
    ch.send(c6);

    const p19 = await ch.waitOpcode(19);
    expect(parseSc19UserInfoMan(p19.reader)).toBe(2);
    const p196 = await ch.waitOpcode(196);
    expect(p196.reader.u8()).toBe(2);
    const p198 = await ch.waitOpcode(198);
    expect(p198.reader.u8()).toBe(2);
    for (let i = 0; i < 16; i++) {
      p198.reader.u32();
      p198.reader.str();
    }
    expect(p198.reader.remaining).toBe(0);
    await ch.waitOpcode(78);

    // Practice room (C->S 80 -> S->C 90: u8 0, u16 roomId, u32 roomKey -> stage 18!)
    const pr = PacketWriter.withOpcode(80, 2);
    pr.u8(2);
    pr.u8(0);
    pr.u8(1);
    pr.u32(3);
    ch.send(pr);
    const p90 = await ch.waitOpcode(90);
    expect(p90.reader.u8()).toBe(0);
    expect(p90.reader.u16()).toBeGreaterThan(0);

    // Leave practice room -> S->C 70 clear list
    ch.send(PacketWriter.withOpcode(78, 2));
    await ch.waitOpcode(70);

    // Password-protected room rejects wrong password with S->C 83 code 1 (WrongPassword, sub_4E5BAD!)
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("密碼房");
    cr.str("9999");
    cr.u8(0);
    cr.u8(2);
    cr.u8(0);
    cr.u8(1);
    cr.u32(1);
    ch.send(cr);
    const r82 = await ch.waitOpcode(82);
    expect(r82.reader.u8()).toBe(0);
    const rid = r82.reader.u16();
    const rkey = r82.reader.u32();

    const guest = await loginAndEnterChannel(srv, "cappi", "pw3");
    const badJoin = PacketWriter.withOpcode(76, 2);
    badJoin.u16(rid);
    badJoin.u32(rkey);
    badJoin.str("0000");
    badJoin.u8(1);
    badJoin.u8(0);
    guest.chClient.send(badJoin);
    expect((await guest.chClient.waitOpcode(83)).reader.u8()).toBe(1); // WrongPassword!

    // Creator leaves -> guest in lobby receives S->C 89 (0x59, sub_4E3FA0 -> 4E3B2F: u16 roomId, u32 roomKey)!
    ch.send(PacketWriter.withOpcode(78, 2));
    const p89 = await guest.chClient.waitOpcode(89);
    expect(p89.reader.u16()).toBe(rid);
    expect(p89.reader.u32()).toBe(rkey);

    // Change password (C->S 36 -> S->C 37) + Rename character (C->S 287 -> S->C 240)
    const chpw = PacketWriter.withOpcode(36, 2);
    chpw.str("pw3");
    chpw.str("newpw3");
    guest.chClient.send(chpw);
    expect((await guest.chClient.waitOpcode(37)).reader.u8()).toBe(0);

    const guestChar = srv.db.getCharacterByNickname(guest.nickname)!;
    srv.db.addInventoryItem(guestChar.id, 3003, 1, 0); // Rename Card required by C->S 287
    const ren = PacketWriter.withOpcode(287, 2);
    ren.u8(0); // playerIdx (CA.exe sub_4DF000 layout)
    ren.str("cappiTW");
    guest.chClient.send(ren);
    const p213 = await guest.chClient.waitOpcode(213);
    expect(p213.reader.u8()).toBe(1); // sub_4DE4F2: 1 = ok
    expect(p213.reader.u8()).toBe(0); // playerIdx
    expect(p213.reader.str()).toBe("cappiTW");
    expect(p213.reader.remaining).toBe(0);

    // Direct invite (C->S 70: u8 kind FIRST, str targetName SECOND -> S->C 76: sub_4D185E)
    const dinv = PacketWriter.withOpcode(70, 2);
    dinv.u8(0);
    dinv.str("duo1");
    guest.chClient.send(dinv);
    const p76 = await ch.waitOpcode(76);
    expect(p76.reader.u8()).toBe(0);
    expect(p76.reader.str()).toBe("cappiTW");
    expect(p76.reader.u8()).toBe(0);
    expect(p76.reader.remaining).toBe(0);

    ch.close();
    guest.chClient.close();
  });

  test("quick join (S->C 84), host delegate (S->C 136), kick (S->C 112+104), and atomic CExchangeStage swap (S->C 129/130)", async () => {
    const a = await loginAndEnterChannel(srv, "exA", "pwA");
    const b = await loginAndEnterChannel(srv, "exB", "pwB");

    // Quick join with specific unused mode 9 -> S->C 84 code 2 (CantFindEmptyRoom)
    const qf = PacketWriter.withOpcode(77, 2);
    qf.u8(1);
    qf.u8(0);
    qf.u8(9);
    b.chClient.send(qf);
    expect((await b.chClient.waitOpcode(84)).reader.u8()).toBe(2);

    // exA creates mode-9 open room
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("交易測試房");
    cr.str("");
    cr.u8(9);
    cr.u8(1);
    cr.u8(0);
    cr.u32(1);
    a.chClient.send(cr);
    const p82 = await a.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0);
    const rid = p82.reader.u16();
    const rkey = p82.reader.u32();

    // exB quick-joins mode 9 -> S->C 84 (u8 0, u16 id, u32 key, u8 mode, u8 hostSlot)
    const qok = PacketWriter.withOpcode(77, 2);
    qok.u8(1);
    qok.u8(1);
    qok.u8(9);
    b.chClient.send(qok);
    const p84 = await b.chClient.waitOpcode(84);
    expect(p84.reader.u8()).toBe(0);
    expect(p84.reader.u16()).toBe(rid);
    expect(p84.reader.u32()).toBe(rkey);
    expect(p84.reader.u8()).toBe(9);
    expect(p84.reader.u8()).toBe(0);

    // Atomic CExchangeStage swap: exA offers 500 lucci + 1 item, exB offers 200 lucci
    srv.world.getRoom(1, rid)!.kind = "exchange";
    const rowA0 = srv.db.getCharacterByNickname("exA")!;
    const rowB0 = srv.db.getCharacterByNickname("exB")!;
    const itemA = srv.db.getInventory(rowA0.id)[0]!;

    const offA = PacketWriter.withOpcode(100, 2);
    offA.u8(3); // submit offer
    offA.u32(500);
    offA.u8(1);
    offA.u32(itemA.uid);
    offA.systemTime(new Date(0));
    a.chClient.send(offA);
    // S->C 130 (sub_5C2D9C): u8 slotIdx, StockContainer (NOT S->C 129!)
    expect((await a.chClient.waitOpcode(130)).reader.u8()).toBe(0);
    expect((await b.chClient.waitOpcode(130)).reader.u8()).toBe(0);

    const offB = PacketWriter.withOpcode(100, 2);
    offB.u8(3);
    offB.u32(200);
    offB.u8(0);
    b.chClient.send(offB);
    expect((await a.chClient.waitOpcode(130)).reader.u8()).toBe(1);
    expect((await b.chClient.waitOpcode(130)).reader.u8()).toBe(1);

    const cfmA = PacketWriter.withOpcode(100, 2);
    cfmA.u8(4);
    a.chClient.send(cfmA);
    // S->C 129 case 4 (sub_5C6916): ExConfirm ("%s玩家確認了要交換的道具")
    const cfmA1 = await a.chClient.waitOpcode(129);
    expect(cfmA1.reader.u8()).toBe(4);
    cfmA1.reader.str();
    expect(cfmA1.reader.remaining).toBe(0);
    const cfmB1 = await b.chClient.waitOpcode(129);
    expect(cfmB1.reader.u8()).toBe(4);
    cfmB1.reader.str();
    expect(cfmB1.reader.remaining).toBe(0);

    const cfmB = PacketWriter.withOpcode(100, 2);
    cfmB.u8(4);
    b.chClient.send(cfmB);
    // S->C 129 case 10 (sub_5C6916): u8 10 + 2 x StockContainer (slot 0 received, slot 1 received)
    for (const cli of [a.chClient, b.chClient]) {
      const done = await cli.waitOpcode(129);
      expect(done.reader.u8()).toBe(10);
      // slot 0 received offB (200 lucci, 0 items)
      expect(done.reader.u32()).toBe(200);
      expect(done.reader.u8()).toBe(0);
      // slot 1 received offA (500 lucci, 1 item — CStockInfo carries item_id)
      expect(done.reader.u32()).toBe(500);
      expect(done.reader.u8()).toBe(1);
      expect(done.reader.u32()).toBe(itemA.item_id);
      done.reader.raw(16); // SYSTEMTIME
      expect(done.reader.remaining).toBe(0);
    }

    expect(srv.db.getCharacterById(rowA0.id)!.lucci).toBe(rowA0.lucci - 300);
    expect(srv.db.getCharacterById(rowB0.id)!.lucci).toBe(rowB0.lucci + 300);
    expect(srv.db.getInventoryItem(rowA0.id, itemA.uid)).toBeNull();

    // Host delegation (C->S 94 -> S->C 136): exA gives host to exB
    const del = PacketWriter.withOpcode(94, 2);
    del.str("exB");
    a.chClient.send(del);
    expect((await b.chClient.waitOpcode(136)).reader.u8()).toBe(1);

    // exB kicks exA (C->S 91 -> S->C 112 sub_502AE6 + S->C 104 with authKey!)
    const kick = PacketWriter.withOpcode(91, 2);
    kick.u32(a.authKey);
    kick.u8(2);
    b.chClient.send(kick);
    const p112 = await a.chClient.waitOpcode(112);
    expect(p112.reader.u32()).toBe(a.authKey);
    expect(p112.reader.str()).toBe("exA");
    expect(p112.reader.remaining).toBe(0);
    const p104 = await b.chClient.waitOpcode(104);
    expect(p104.reader.u8()).toBe(0);
    expect(p104.reader.u32()).toBe(a.authKey);
    expect(p104.reader.u8()).toBe(1);

    a.chClient.close();
    b.chClient.close();
  });

  test("extended battle mode relays, Lucci brick (+10), guild board/invite, couple break, item extend/delete, market cancel", async () => {
    const h = await loginAndEnterChannel(srv, "modH", "pwH");
    const m = await loginAndEnterChannel(srv, "modM", "pwM");

    // Secondary auth (C->S 29 sub_4778C7: str userId, str password -> S->C 33 sub_4779BB)
    const sec29 = PacketWriter.withOpcode(29, 2);
    sec29.str("modH");
    sec29.str("pwH");
    h.chClient.send(sec29);
    expect((await h.chClient.waitOpcode(33)).reader.u8()).toBe(0);

    // Create + start battle room
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("模式測試房");
    cr.str("");
    cr.u8(0);
    cr.u8(1);
    cr.u8(0);
    cr.u32(1);
    h.chClient.send(cr);
    const r82 = await h.chClient.waitOpcode(82);
    expect(r82.reader.u8()).toBe(0);
    const rid = r82.reader.u16();
    const rkey = r82.reader.u32();

    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(rid);
    jr.u32(rkey);
    jr.str("");
    jr.u8(1);
    jr.u8(1);
    m.chClient.send(jr);
    await m.chClient.waitOpcode(83);

    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(1);
    h.chClient.send(sg);
    await h.chClient.waitOpcode(115);
    await m.chClient.waitOpcode(115);

    // Verify EVERY battle mode handler emits byte-exact CA.exe.c S->C layout with remaining === 0!
    // 1) C->S 114 (StageClear items) -> S->C 154 (sub_51EED5, NOT S->C 153 infinite loop!)
    const sc114 = PacketWriter.withOpcode(114, 2);
    sc114.u16(10); sc114.u16(20); sc114.u16(1); sc114.u8(3); sc114.u8(4);
    h.chClient.send(sc114);
    const p154 = await m.chClient.waitOpcode(154);
    expect(p154.reader.u16()).toBe(10);
    expect(p154.reader.u16()).toBe(20);
    expect(p154.reader.u8()).toBe(0);
    expect(p154.reader.remaining).toBe(0);

    // 2) C->S 115 (host NPC state) -> S->C 179 (CNetSyncMan::sub_5FD97C: u16, u8)
    const sc115 = PacketWriter.withOpcode(115, 2);
    sc115.u16(50); sc115.u16(2);
    h.chClient.send(sc115);
    const p179 = await m.chClient.waitOpcode(179);
    expect(p179.reader.u16()).toBe(50);
    expect(p179.reader.u8()).toBe(2);
    expect(p179.reader.remaining).toBe(0);

    // 3) C->S 116 (NPC attack) -> S->C 152 (sub_518A17: u16 npcId)
    const sc116 = PacketWriter.withOpcode(116, 2);
    sc116.u16(50); sc116.u16(1);
    h.chClient.send(sc116);
    const p152 = await m.chClient.waitOpcode(152);
    expect(p152.reader.u16()).toBe(50);
    expect(p152.reader.remaining).toBe(0);

    // 4) C->S 117/118/120 (NPC/monster/rabbit actions) parsed cleanly WITHOUT emitting destructive S->C 180
    //    (sub_5FCBA1 deletes live CSyncGameObject — only C->S 138 maps to S->C 180!)
    const sc117 = PacketWriter.withOpcode(117, 2);
    sc117.u16(51); sc117.u16(1); sc117.u8(3);
    h.chClient.send(sc117);
    const sc118 = PacketWriter.withOpcode(118, 2);
    sc118.u16(51); sc118.u8(1); sc118.u8(1); sc118.u8(2); sc118.u8(3); sc118.u8(4);
    h.chClient.send(sc118);
    const sc120 = PacketWriter.withOpcode(120, 2);
    sc120.u16(2); sc120.u16(51);
    h.chClient.send(sc120);

    // 5) C->S 121 (interactive tile) -> S->C 148 (sub_5177BC: u8 0, u16, u16, u8, u16)
    const sc121 = PacketWriter.withOpcode(121, 2);
    sc121.u8(0); sc121.u16(1); sc121.u16(2); sc121.u8(3); sc121.u16(4);
    h.chClient.send(sc121);
    const p148 = await m.chClient.waitOpcode(148);
    expect(p148.reader.u8()).toBe(0);
    expect(p148.reader.u16()).toBe(1);
    expect(p148.reader.u16()).toBe(2);
    expect(p148.reader.u8()).toBe(3);
    expect(p148.reader.u16()).toBe(4);
    expect(p148.reader.remaining).toBe(0);

    // 6) C->S 122 (block damage) -> S->C 184 (sub_51BC2E: 4*u8)
    const sc122 = PacketWriter.withOpcode(122, 2);
    sc122.u8(0); sc122.u8(1); sc122.u8(5); sc122.u8(6);
    h.chClient.send(sc122);
    const p184a = await m.chClient.waitOpcode(184);
    expect([p184a.reader.u8(), p184a.reader.u8(), p184a.reader.u8(), p184a.reader.u8()]).toEqual([0, 1, 5, 6]);
    expect(p184a.reader.remaining).toBe(0);

    // 7) C->S 126 (portal trigger: x, y, slot, flag) -> S->C 184 (slot, flag, x, y)
    const sc126 = PacketWriter.withOpcode(126, 2);
    sc126.u8(7); sc126.u8(8); sc126.u8(1); sc126.u8(2);
    h.chClient.send(sc126);
    const p184b = await m.chClient.waitOpcode(184);
    expect([p184b.reader.u8(), p184b.reader.u8(), p184b.reader.u8(), p184b.reader.u8()]).toEqual([1, 2, 7, 8]);
    expect(p184b.reader.remaining).toBe(0);

    // 8) C->S 127 (NPC death) -> S->C 160 (sub_51A12A: u8 npcSlot)
    const sc127 = PacketWriter.withOpcode(127, 2);
    sc127.u8(3);
    h.chClient.send(sc127);
    const p160 = await m.chClient.waitOpcode(160);
    expect(p160.reader.u8()).toBe(3);
    expect(p160.reader.remaining).toBe(0);

    // 9) C->S 128 (next stage) -> S->C 169 (sub_520917: u8 mode=1, u32 roundId, u16 stageVal, 8*u8)
    const sc128 = PacketWriter.withOpcode(128, 2);
    sc128.u8(1);
    h.chClient.send(sc128);
    const p169 = await m.chClient.waitOpcode(169);
    expect(p169.reader.u8()).toBe(1);
    p169.reader.u32();
    expect(p169.reader.u16()).toBe(1);
    for (let i = 0; i < 8; i++) expect(p169.reader.u8()).toBe(0);
    expect(p169.reader.remaining).toBe(0);

    // 10) C->S 129 (combo action) -> S->C 157 (sub_517974: 3*u8)
    const sc129 = PacketWriter.withOpcode(129, 2);
    sc129.u8(0); sc129.u8(4); sc129.u8(2);
    h.chClient.send(sc129);
    const p157 = await m.chClient.waitOpcode(157);
    expect([p157.reader.u8(), p157.reader.u8(), p157.reader.u8()]).toEqual([0, 4, 2]);
    expect(p157.reader.remaining).toBe(0);

    // 11) C->S 131 (StageClear wave start) -> S->C 171 (sub_5209CD L255089..255114: 3*u32 + single u8 = 13 B)
    const sc131 = PacketWriter.withOpcode(131, 2);
    sc131.u32(0x12345678);
    h.chClient.send(sc131);
    const p171 = await m.chClient.waitOpcode(171);
    expect(p171.reader.u32()).toBe(0x12345678);
    p171.reader.u32();
    p171.reader.u32();
    expect(p171.reader.u8()).toBe(0);
    expect(p171.reader.remaining).toBe(0);

    // 12) C->S 133 (host bonus reward scatter) -> S->C 176 (sub_51ACB4)
    const sc133 = PacketWriter.withOpcode(133, 2);
    sc133.u8(1); sc133.u16(0x0001); sc133.u16(0x0002); sc133.u8(5); sc133.u16(99);
    sc133.u8(4); sc133.u8(9);
    h.chClient.send(sc133);
    const p176 = await m.chClient.waitOpcode(176);
    expect(p176.reader.u32()).toBe(0x00010002);
    expect(p176.reader.u32()).toBe(99);
    expect(p176.reader.u8()).toBe(5);
    expect(p176.reader.u8()).toBe(1);
    expect([p176.reader.u8(), p176.reader.u8()]).toEqual([4, 9]);
    expect(p176.reader.remaining).toBe(0);

    // 13) C->S 139 (Paint tiles: slot, cnt, cnt*(x,y)) -> S->C 181 (sub_5310DF: cnt, cnt*(x,y,slot))
    const sc139 = PacketWriter.withOpcode(139, 2);
    sc139.u8(1); sc139.u8(2); sc139.u8(3); sc139.u8(4); sc139.u8(5); sc139.u8(6);
    h.chClient.send(sc139);
    const p181 = await m.chClient.waitOpcode(181);
    expect(p181.reader.u8()).toBe(2);
    expect([p181.reader.u8(), p181.reader.u8(), p181.reader.u8()]).toEqual([3, 4, 1]);
    expect([p181.reader.u8(), p181.reader.u8(), p181.reader.u8()]).toEqual([5, 6, 1]);
    expect(p181.reader.remaining).toBe(0);

    // 14) C->S 140 (Territory capture) -> S->C 182 (sub_531842: +scorePerTile, +objId per item!)
    const sc140 = PacketWriter.withOpcode(140, 2);
    sc140.u8(0); sc140.u8(1); sc140.u8(2); sc140.u8(3); // slot 0, 1 tile (y=2,x=3)
    sc140.u8(1); sc140.u8(11); sc140.u8(4); sc140.u8(5); // 1 obj (type=11,x=4,y=5)
    h.chClient.send(sc140);
    const p182 = await m.chClient.waitOpcode(182);
    expect(p182.reader.u8()).toBe(0);
    expect(p182.reader.u8()).toBe(1);
    expect([p182.reader.u8(), p182.reader.u8()]).toEqual([2, 3]);
    expect(p182.reader.u8()).toBe(1); // scorePerTile
    expect(p182.reader.u8()).toBe(1); // objCnt
    expect(p182.reader.u8()).toBeGreaterThanOrEqual(1); // objId
    expect([p182.reader.u8(), p182.reader.u8(), p182.reader.u8()]).toEqual([11, 4, 5]);
    expect(p182.reader.remaining).toBe(0);

    // 15) C->S 143 (special interact) -> S->C 183 (sub_517F13: 4*u8)
    const sc143 = PacketWriter.withOpcode(143, 2);
    sc143.u8(0); sc143.u8(10); sc143.u8(20); sc143.u8(30);
    h.chClient.send(sc143);
    const p183 = await m.chClient.waitOpcode(183);
    expect([p183.reader.u8(), p183.reader.u8(), p183.reader.u8(), p183.reader.u8()]).toEqual([0, 10, 20, 30]);
    expect(p183.reader.remaining).toBe(0);

    // 16) C->S 145 (respawn) -> S->C 155 (sub_540C4B: 5*u8 exact!)
    const sc145 = PacketWriter.withOpcode(145, 2);
    sc145.u8(0);
    h.chClient.send(sc145);
    const p155 = await m.chClient.waitOpcode(155);
    expect([p155.reader.u8(), p155.reader.u8(), p155.reader.u8(), p155.reader.u8(), p155.reader.u8()]).toEqual([0xff, 0, 0, 0, 0]);
    expect(p155.reader.remaining).toBe(0);

    // 17) C->S 154 (AI battle sync subType=4) -> S->C 278 (sub_523AB4)
    const sc154 = PacketWriter.withOpcode(154, 2);
    sc154.u16(0); sc154.u16(4); sc154.u16(1); sc154.u16(10); sc154.u16(20); sc154.u16(30);
    h.chClient.send(sc154);
    const p278 = await m.chClient.waitOpcode(278);
    expect([p278.reader.u16(), p278.reader.u16(), p278.reader.u16()]).toEqual([0, 4, 1]);
    expect([p278.reader.u16(), p278.reader.u16(), p278.reader.u16()]).toEqual([10, 20, 30]);
    expect(p278.reader.remaining).toBe(0);

    // 18) C->S 155 (script bomb 14B) -> S->C 270 (sub_518045 12B: type first, objId stripped!)
    const sc155 = PacketWriter.withOpcode(155, 2);
    sc155.u16(88); sc155.u8(4); sc155.u8(6); sc155.u8(9);
    sc155.u8(1); sc155.u8(2); sc155.u8(3); sc155.u8(4); sc155.u8(5); sc155.u32(1000);
    h.chClient.send(sc155);
    const p270 = await m.chClient.waitOpcode(270);
    expect([p270.reader.u8(), p270.reader.u8(), p270.reader.u8()]).toEqual([9, 4, 6]);
    expect([p270.reader.u8(), p270.reader.u8(), p270.reader.u8(), p270.reader.u8(), p270.reader.u8()]).toEqual([1, 2, 3, 4, 5]);
    expect(p270.reader.u32()).toBe(1000);
    expect(p270.reader.remaining).toBe(0);

    // 19) C->S 156 (AI battle voice) -> S->C 272 (sub_56299E: 3*u16)
    const sc156 = PacketWriter.withOpcode(156, 2);
    sc156.u16(0); sc156.u16(3); sc156.u16(42);
    h.chClient.send(sc156);
    const p272 = await m.chClient.waitOpcode(272);
    expect([p272.reader.u16(), p272.reader.u16(), p272.reader.u16()]).toEqual([0, 3, 42]);
    expect(p272.reader.remaining).toBe(0);

    // 20) C->S 159 (AI battle special item 5B) -> S->C 279 (sub_562191 structured reply!)
    const sc159 = PacketWriter.withOpcode(159, 2);
    sc159.u8(0); sc159.u16(5); sc159.u16(9);
    h.chClient.send(sc159);
    const p279 = await m.chClient.waitOpcode(279);
    expect(p279.reader.u8()).toBe(0);
    expect(p279.reader.u8()).toBe(1);
    expect(p279.reader.u16()).toBe(5);
    expect(p279.reader.u16()).toBe(9);
    expect([p279.reader.u32(), p279.reader.u32(), p279.reader.u32()]).toEqual([0, 0, 0]);
    expect(p279.reader.str()).toBe("");
    expect(p279.reader.remaining).toBe(0);

    // Verify safe no-ops C->S 141, 142, 144, 158 do not crash or error
    const n141 = PacketWriter.withOpcode(141, 2); n141.u8(0); h.chClient.send(n141);
    const n142 = PacketWriter.withOpcode(142, 2); n142.u8(0); n142.u8(1); n142.u8(2); h.chClient.send(n142);
    const n144 = PacketWriter.withOpcode(144, 2); n144.str("pet"); n144.u8(0); n144.u8(1); h.chClient.send(n144);
    h.chClient.send(PacketWriter.withOpcode(158, 2));

    // Host random item drop (C->S 132 -> S->C 172 sub_52463F: +ownerSlot, +serverTickMs, 4B/item)
    const drop = PacketWriter.withOpcode(132, 2);
    drop.u16(1); // mapSeq
    drop.u16(10); // mapCode
    drop.u8(1); // cnt
    drop.u8(2); // itemId
    drop.u8(6); // tileY
    drop.u8(8); // tileX
    h.chClient.send(drop);
    const p172 = await m.chClient.waitOpcode(172);
    expect(p172.reader.u16()).toBe(1);
    expect(p172.reader.u16()).toBe(10);
    expect(p172.reader.u8()).toBe(0); // ownerSlot
    p172.reader.u32(); // serverTickMs
    expect(p172.reader.u8()).toBe(1);
    expect(p172.reader.u8()).toBe(2); // itemId
    expect(p172.reader.u8()).toBeGreaterThanOrEqual(1); // itemObjId
    expect(p172.reader.u8()).toBe(6); // tileY
    expect(p172.reader.u8()).toBe(8); // tileX
    expect(p172.reader.remaining).toBe(0);

    // Slide bomb (C->S 135 8B -> S->C 174 sub_519A3A exact 6B without durationMs)
    const slide = PacketWriter.withOpcode(135, 2);
    slide.u8(0x10);
    slide.u8(1);
    slide.u8(2);
    slide.u8(3);
    slide.u8(4);
    slide.u8(5);
    slide.u16(500); // durationMs (stripped)
    h.chClient.send(slide);
    const p174 = await m.chClient.waitOpcode(174);
    expect(p174.reader.u8()).toBe(0x10);
    expect(p174.reader.u8()).toBe(1);
    expect(p174.reader.u8()).toBe(2);
    expect(p174.reader.u8()).toBe(3);
    expect(p174.reader.u8()).toBe(4);
    expect(p174.reader.u8()).toBe(5);
    expect(p174.reader.remaining).toBe(0);

    // Lucci brick (C->S 134 -> S->C 173 sub_51788F 12B fixed + SQLite +10 lucci!)
    const hRow0 = srv.db.getCharacterByNickname("modH")!;
    const lb = PacketWriter.withOpcode(134, 2);
    lb.u8(2); // kind
    lb.u32(100); // lucciA
    lb.u32(200); // lucciB
    lb.u8(3); // tileY
    lb.u8(4); // tileX
    h.chClient.send(lb);
    const p173 = await m.chClient.waitOpcode(173);
    expect(p173.reader.u8()).toBeGreaterThanOrEqual(1); // brickId
    expect(p173.reader.u8()).toBe(2); // kind
    expect(p173.reader.u32()).toBe(100);
    expect(p173.reader.u32()).toBe(200);
    expect(p173.reader.u8()).toBe(3); // tileY
    expect(p173.reader.u8()).toBe(4); // tileX
    expect(p173.reader.remaining).toBe(0);
    expect(srv.db.getCharacterById(hRow0.id)!.lucci).toBe(hRow0.lucci + 10);

    // Chatting room display items (C->S 99 -> S->C 123 sub_4D533A: no duplicate slotIdx!) — must run in a real chatting room
    const chatH = await loginAndEnterChannel(srv, "modChatH", "pass1234", 4);
    const chatM = await loginAndEnterChannel(srv, "modChatM", "pass1234", 4);
    try {
      const mkChat = PacketWriter.withOpcode(75, 2);
      mkChat.u8(1); // chatting room
      mkChat.str("ModChat");
      mkChat.str("");
      mkChat.u8(1);
      mkChat.u8(0);
      chatH.chClient.send(mkChat);
      const c82 = (await chatH.chClient.waitOpcode(82)).reader;
      expect(c82.u8()).toBe(0);
      expect(c82.u8()).toBe(1);
      const cRid = c82.u16();
      const cRkey = c82.u32();
      const jnChat = PacketWriter.withOpcode(76, 2);
      jnChat.u16(cRid); jnChat.u32(cRkey); jnChat.u8(0); jnChat.u8(1); jnChat.u8(0);
      chatM.chClient.send(jnChat);
      expect((await chatM.chClient.waitOpcode(83)).reader.u8()).toBe(0);

      const disp = PacketWriter.withOpcode(99, 2);
      disp.u8(0);
      disp.u16(1);
      disp.u32(1001);
      disp.u32(2);
      disp.u32(3);
      chatH.chClient.send(disp);
      const p123 = await chatM.chClient.waitOpcode(123);
      expect(p123.reader.u8()).toBe(0);
      expect(p123.reader.u16()).toBe(1);
      expect(p123.reader.u32()).toBe(1001);
      expect(p123.reader.u32()).toBe(2);
      expect(p123.reader.u32()).toBe(3);
      expect(p123.reader.remaining).toBe(0);

      // Leave chatting room and create a real exchange room for C->S 101 SSN confirm
      chatH.chClient.send(PacketWriter.withOpcode(78, 2));
      const lvPing = PacketWriter.withOpcode(13, 2); lvPing.u32(1);
      chatH.chClient.send(lvPing);
      await chatH.chClient.waitOpcode(18);
      const mkEx = PacketWriter.withOpcode(75, 2);
      mkEx.u8(0); // exchange room
      mkEx.str("ModEx");
      mkEx.u8(1);
      mkEx.u8(0);
      chatH.chClient.send(mkEx);
      expect((await chatH.chClient.waitOpcode(82)).reader.u8()).toBe(0);

      // Exchange SSN confirm (C->S 101 -> S->C 132 sub_5C4352: u8 1=ok, 0=SSNMismatched)
      const ssn = PacketWriter.withOpcode(101, 2);
      ssn.str("A123456789");
      chatH.chClient.send(ssn);
      const p132 = await chatH.chClient.waitOpcode(132);
      expect(p132.reader.u8()).toBe(1);
      expect(p132.reader.remaining).toBe(0);
    } finally {
      chatH.chClient.close();
      chatM.chClient.close();
    }

    // Guild check name (349->304), create (342->296), board CRUD (338->302, 337->294), invite/decline (353->311, 357->315)
    const gchk = PacketWriter.withOpcode(349, 2);
    gchk.str("modH");
    gchk.str("測試公會");
    h.chClient.send(gchk);
    expect((await h.chClient.waitOpcode(304)).reader.u8()).toBe(0);

    const gc = PacketWriter.withOpcode(342, 2);
    gc.str("modH");
    gc.str("測試公會");
    gc.str("簡介");
    gc.str("公告");
    gc.str("TST");
    h.chClient.send(gc);
    const g296 = await h.chClient.waitOpcode(296);
    expect(g296.reader.u8()).toBe(1);
    g296.reader.str();
    const gid = g296.reader.u32();

    // Verify S->C 295 (sub_5BDDF3: u32 myGrade=3, u8 hasGuild=1, exact 16 fields!)
    const g335 = PacketWriter.withOpcode(335, 2);
    g335.u8(0);
    g335.u32(gid);
    h.chClient.send(g335);
    const p295 = await h.chClient.waitOpcode(295);
    expect(p295.reader.u32()).toBe(3); // master grade == 3 in sub_5BDDF3
    expect(p295.reader.u8()).toBe(1);
    expect(p295.reader.u32()).toBe(gid);
    expect(p295.reader.str()).toBe("測試公會");
    expect(p295.reader.str()).toBe("modH");
    p295.reader.u8(); // joinMode
    expect(p295.reader.str()).toBe("簡介");
    expect(p295.reader.u32()).toBe(1); // memberCount (+3948: "%d / %d" numerator, L395723)
    expect(p295.reader.u16()).toBe(1); // minLevel (+3952: "%dLevel Above", L395803)
    expect(p295.reader.str()).toBe("公告");
    p295.reader.u32(); // points (+4052)
    p295.reader.u8(); // flag (+4056)
    expect(p295.reader.u16()).toBe(1); // guildTier 1-based (+4096: GuildGrade(tier-1), L392097)
    p295.reader.u32(); // mark (+4060)
    p295.reader.u32(); // rank (+4064)
    expect(p295.reader.u32()).toBe(3); // myGrade3 (+4068)
    expect(p295.reader.str()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(p295.reader.u32()).toBe(50); // memberLimit (+4104: "%d / %d" denominator, L395723)
    expect(p295.reader.remaining).toBe(0);

    // Verify C->S 350 -> S->C 306 (sub_5B78E7: 12-field GuildDetail directly, NO leading u8!)
    const g350 = PacketWriter.withOpcode(350, 2);
    g350.str("modH");
    g350.u32(gid);
    h.chClient.send(g350);
    const p306 = await h.chClient.waitOpcode(306);
    expect(p306.reader.u32()).toBe(gid);
    expect(p306.reader.str()).toBe("測試公會");
    expect(p306.reader.str()).toBe("modH");
    expect(p306.reader.str()).toBe("簡介");
    p306.reader.u8(); // joinMode
    expect(p306.reader.u32()).toBe(1); // memberCount (+2272, L392118)
    expect(p306.reader.u16()).toBe(1); // minLevel (+2276, L392212)
    expect(p306.reader.str()).toBe("公告");
    p306.reader.u32(); // points (+2376)
    expect(p306.reader.u16()).toBe(1); // guildTier 1-based (+2384, L392097)
    p306.reader.u32(); // mark (+2380)
    expect(p306.reader.u32()).toBe(50); // memberLimit (+2392, L392118)
    expect(p306.reader.remaining).toBe(0);

    // Verify S->C 293 (sub_5AC8D6: NO trailing u32 total!)
    const g343 = PacketWriter.withOpcode(343, 2);
    g343.str("modH");
    g343.str("測試");
    h.chClient.send(g343);
    const p293 = await h.chClient.waitOpcode(293);
    expect(p293.reader.u16()).toBe(1);
    expect(p293.reader.u32()).toBe(gid);
    p293.reader.str(); p293.reader.str(); p293.reader.u8(); p293.reader.u16();
    p293.reader.u32(); p293.reader.str(); p293.reader.u32(); p293.reader.u32(); p293.reader.u16();
    expect(p293.reader.remaining).toBe(0);

    // Verify C->S 345 -> S->C 301 and C->S 346 -> S->C 302 (admin member list)
    for (const [cs, sc] of [[345, 301], [346, 302]] as const) {
      const gm = PacketWriter.withOpcode(cs, 2);
      gm.u32(gid);
      gm.u32(0);
      gm.u32(10);
      h.chClient.send(gm);
      const rep = await h.chClient.waitOpcode(sc);
      expect(rep.reader.u16()).toBe(1);
      expect(rep.reader.str()).toBe("modH");
      rep.reader.u32(); rep.reader.str(); rep.reader.u32(); rep.reader.u8(); rep.reader.str();
      expect(rep.reader.remaining).toBe(0);
    }

    // Verify C->S 352 -> S->C 312 (sub_5BD11B: u8 ok=1 GuildInfoChangeSuccess, u8 joinMode, u32 minLevel!)
    const g352 = PacketWriter.withOpcode(352, 2);
    g352.u32(gid);
    g352.u8(1);
    g352.str("新簡介");
    g352.u32(1);
    g352.str("新公告");
    h.chClient.send(g352);
    const p312 = await h.chClient.waitOpcode(312);
    expect(p312.reader.u8()).toBe(1);
    expect(p312.reader.u8()).toBe(1); // joinMode (+4100)
    expect(p312.reader.u32()).toBe(1); // minLevel (+3952)
    expect(p312.reader.remaining).toBe(0);

    // Verify C->S 338 -> S->C 309 (sub_5BC7C1: u8 action, u8 ok=1; action 2..4 triggers C->S 348 notice refresh!)
    const post = PacketWriter.withOpcode(338, 2);
    post.u8(2); // add notice
    post.u32(gid);
    post.str("標題");
    post.str("內容測試");
    h.chClient.send(post);
    const p309 = await h.chClient.waitOpcode(309);
    expect(p309.reader.u8()).toBe(2);
    expect(p309.reader.u8()).toBe(1);
    expect(p309.reader.remaining).toBe(0);

    // Verify C->S 348 -> S->C 305 (sub_5BE8B7: notice board entries for this+4187!)
    const g348 = PacketWriter.withOpcode(348, 2);
    g348.str("modH");
    g348.u32(gid);
    h.chClient.send(g348);
    const p305 = await h.chClient.waitOpcode(305);
    expect(p305.reader.u16()).toBe(1);
    p305.reader.u32(); // noticeId
    expect(p305.reader.str()).toBe("標題");
    expect(p305.reader.str()).toBe("內容測試");
    expect(p305.reader.str()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(p305.reader.remaining).toBe(0);

    // Verify S->C 294 (sub_5B735C: str titleOrBody BEFORE str date!)
    const blist = PacketWriter.withOpcode(337, 2);
    blist.u32(gid);
    blist.u16(0);
    h.chClient.send(blist);
    const p294 = await h.chClient.waitOpcode(294);
    expect(p294.reader.u32()).toBe(1);
    expect(p294.reader.u16()).toBe(1);
    p294.reader.u32(); // postId
    expect(p294.reader.str()).toBe("modH");
    expect(p294.reader.str()).toBe("[標題] 內容測試");
    expect(p294.reader.str()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(p294.reader.remaining).toBe(0);

    // Invite via C->S 354 (sub_5C173B ConfirmInviteToGuild) -> S->C 311 to target
    const ginv = PacketWriter.withOpcode(354, 2);
    ginv.str("modH");
    ginv.str("modM");
    ginv.u32(gid);
    ginv.u32(0);
    h.chClient.send(ginv);
    const p311 = await m.chClient.waitOpcode(311);
    expect(p311.reader.str()).toBe("modH");
    expect(p311.reader.str().length).toBeGreaterThan(0);
    expect(p311.reader.u32()).toBe(gid);
    p311.reader.u32(); // mark_code
    expect(p311.reader.str()).toBe("modM");
    expect(p311.reader.remaining).toBe(0);

    // Decline guild invite (C->S 357 -> S->C 315 to inviter: sub_4E092D u8 reason, str targetName)
    const ginvRef = PacketWriter.withOpcode(357, 2);
    ginvRef.u8(1); // RefuseGuildInvite
    ginvRef.str("modM");
    ginvRef.str("modH");
    m.chClient.send(ginvRef);
    const p315 = await h.chClient.waitOpcode(315);
    expect(p315.reader.u8()).toBe(1);
    expect(p315.reader.str()).toBe("modM");
    expect(p315.reader.remaining).toBe(0);

    // Switch back to PrivateGuild (join_mode=0) so C->S 340 queues approval request instead of auto-joining
    const g352Priv = PacketWriter.withOpcode(352, 2);
    g352Priv.u32(gid);
    g352Priv.u8(0);
    g352Priv.str("新簡介");
    g352Priv.u32(1);
    g352Priv.str("新公告");
    h.chClient.send(g352Priv);
    expect((await h.chClient.waitOpcode(312)).reader.u8()).toBe(1);

    // Then join via standard C->S 340 apply (S->C 298 code=2 GuildWaitRequest) + C->S 339 approve (S->C 298 code=1)
    const gapp = PacketWriter.withOpcode(340, 2);
    gapp.str("modM");
    gapp.u32(gid);
    m.chClient.send(gapp);
    const p298Apply = await m.chClient.waitOpcode(298);
    expect(p298Apply.reader.u8()).toBe(2); // GuildWaitRequest
    expect(p298Apply.reader.u8()).toBe(0);
    expect(p298Apply.reader.str()).toBe("測試公會");
    expect(p298Apply.reader.remaining).toBe(0);
    const gappr = PacketWriter.withOpcode(339, 2);
    gappr.u8(0);
    gappr.u32(gid);
    gappr.u16(1);
    gappr.str("modM");
    h.chClient.send(gappr);
    expect((await h.chClient.waitOpcode(300)).reader.u8()).toBe(1); // sub_5B1317: 1 = JobSuccess
    await m.chClient.waitOpcode(298);
    expect(srv.db.getCharacterByNickname("modM")!.guild_id).toBe(gid);

    // Member quit (C->S 341 ConfirmQuit -> S->C 299 sub_5BC339: u32 ok=1 GuildQuitSuccess!)
    const glv = PacketWriter.withOpcode(341, 2);
    glv.str("modM");
    glv.u32(gid);
    m.chClient.send(glv);
    const p299Lv = await m.chClient.waitOpcode(299);
    expect(p299Lv.reader.u32()).toBe(1);
    expect(p299Lv.reader.remaining).toBe(0);
    expect(srv.db.getCharacterByNickname("modM")!.guild_id).toBe(0);

    // Verify authentic TW v34 map catalog (12 maps across 11 themes matching csysstr.ssd keys)
    expect(srv.world.mapListStream.encoded.byteLength).toBeGreaterThan(200);
    expect(srv.world.mapListStream.compressed).toBe(true);
    expect(srv.world.mapListStream.streamHash).not.toBe(0);

    // Couple propose + accept + break (S->C 253, 251, 252, 254)
    const cp = PacketWriter.withOpcode(307, 2);
    cp.u8(0);
    cp.str("modM");
    cp.str("hi");
    h.chClient.send(cp);
    const cpAck = await h.chClient.waitOpcode(253);
    expect(cpAck.reader.u8()).toBe(0);
    expect(cpAck.reader.u8()).toBe(2);
    expect(cpAck.reader.str()).toBe("modM");
    expect(cpAck.reader.remaining).toBe(0);
    await m.chClient.waitOpcode(251);
    const cpa = PacketWriter.withOpcode(308, 2);
    cpa.u8(0);
    cpa.u8(1);
    m.chClient.send(cpa);
    const cpOk = await h.chClient.waitOpcode(252);
    expect(cpOk.reader.u8()).toBe(0);
    expect(cpOk.reader.u8()).toBe(13);
    expect(cpOk.reader.str()).toBe("modM");
    expect(cpOk.reader.str()).toBe("");
    expect(cpOk.reader.u8()).toBe(1);
    expect(cpOk.reader.remaining).toBe(0);
    await m.chClient.waitOpcode(252);
    const cpb = PacketWriter.withOpcode(309, 2);
    cpb.u8(0);
    h.chClient.send(cpb);
    expect((await h.chClient.waitOpcode(254)).reader.u8()).toBe(0);
    expect((await m.chClient.waitOpcode(254)).reader.u8()).toBe(0);

    // Item extend (285->200 status=2 on timed item), market list + cancel (329->284, 330->285), item delete (274->203)
    const timedItem = srv.db.addInventoryItem(hRow0.id, 2001, 1, Date.now() + 24 * 3_600_000);
    const invItem = srv.db.getInventory(hRow0.id)[0]!;
    const ext = PacketWriter.withOpcode(285, 2);
    ext.u32(timedItem.uid);
    h.chClient.send(ext);
    const extRes = await h.chClient.waitOpcode(200);
    expect(extRes.reader.u8()).toBe(2); // sub_59998F -> sub_612C03 direct BuyResult (NO leading playerIdx/itemId!)
    extRes.reader.raw(8); // expireTime64
    expect(extRes.reader.remaining).toBe(0);

    const ml = PacketWriter.withOpcode(329, 2);
    ml.u32(invItem.uid);
    ml.u32(999);
    h.chClient.send(ml);
    const mlRes = await h.chClient.waitOpcode(284);
    expect(mlRes.reader.u16()).toBe(0);
    expect(mlRes.reader.u32()).toBe(invItem.item_id);
    const lid = srv.db.getSellerActiveListingIds(hRow0.id)[0]!;

    const mc = PacketWriter.withOpcode(330, 2);
    mc.u32(lid);
    h.chClient.send(mc);
    const mcRes = await h.chClient.waitOpcode(285);
    expect(mcRes.reader.u16()).toBe(0);
    expect(mcRes.reader.u32()).toBe(invItem.item_id);
    expect(mcRes.reader.remaining).toBe(0);

    // Guild mark item (C->S 377 -> S->C 353: sub_596A60 u8 0, u32 itemId [sub_606E15], u8 playerIdx=0)
    const markIt = srv.db.addInventoryItem(hRow0.id, 3002, 1);
    const gmUse = PacketWriter.withOpcode(377, 2);
    gmUse.u32(markIt.uid);
    gmUse.u32(0x4242);
    h.chClient.send(gmUse);
    const p353 = await h.chClient.waitOpcode(353);
    expect(p353.reader.u8()).toBe(0);
    expect(p353.reader.u32()).toBe(3002);
    expect(p353.reader.u8()).toBe(0); // playerIdx (1P = 0)
    expect(p353.reader.remaining).toBe(0);
    expect(srv.db.getGuildById(gid)!.mark).toBe(0x4242);

    // Guild member-limit item (C->S 383 -> S->C 356: sub_596D8D u8 0, u32 itemId [sub_606E15], u8 playerIdx=0)
    const limIt = srv.db.addInventoryItem(hRow0.id, 3004, 1);
    const glUse = PacketWriter.withOpcode(383, 2);
    glUse.u32(limIt.uid);
    h.chClient.send(glUse);
    const p356 = await h.chClient.waitOpcode(356);
    expect(p356.reader.u8()).toBe(0);
    expect(p356.reader.u32()).toBe(3004);
    expect(p356.reader.u8()).toBe(0);
    expect(p356.reader.remaining).toBe(0);

    // Invalid item UID returns error code 27 (UseInvalidItem)
    const glBad = PacketWriter.withOpcode(383, 2);
    glBad.u32(99999999);
    h.chClient.send(glBad);
    const p356Bad = await h.chClient.waitOpcode(356);
    expect(p356Bad.reader.u8()).toBe(27);
    expect(p356Bad.reader.remaining).toBe(0);

    // Rename character (C->S 287 requires Rename Card 3003 -> S->C 213: u8 ok=1, u8 pIdx, str newName)
    srv.db.addInventoryItem(hRow0.id, 3003, 1, 0);
    const ren = PacketWriter.withOpcode(287, 2);
    ren.u8(0);
    ren.str("modHRenamed");
    h.chClient.send(ren);
    const p213 = await h.chClient.waitOpcode(213);
    expect(p213.reader.u8()).toBe(1);
    expect(p213.reader.u8()).toBe(0);
    expect(p213.reader.str()).toBe("modHRenamed");
    expect(p213.reader.remaining).toBe(0);

    const returnedItem = srv.db.getInventory(hRow0.id)[0]!;
    const delIt = PacketWriter.withOpcode(274, 2);
    delIt.u32(returnedItem.uid);
    delIt.str(""); // confirm string (sub_602373)
    delIt.u32(0);
    h.chClient.send(delIt);
    // S->C 203 (sub_595DA6): 2 = SUCCESS (+ u32 itemId [sub_606E15], u32 uid), 0 = ErrorWhileDeletingItems!
    const delRes = await h.chClient.waitOpcode(203);
    expect(delRes.reader.u8()).toBe(2);
    expect(delRes.reader.u32()).toBe(returnedItem.item_id);
    expect(delRes.reader.u32()).toBe(returnedItem.uid);
    expect(delRes.reader.remaining).toBe(0);

    // Self lobby summary refresh (C->S 314 sub_4C48B5 -> S->C 256 sub_4C51BC clears CUserMap[2572]=0)
    h.chClient.send(PacketWriter.withOpcode(314, 2));
    const p256 = await h.chClient.waitOpcode(256);
    expect(p256.reader.u8()).toBe(1); // 1P present

    // Lobby top-3 podium (C->S 299 sub_4C487E -> S->C 240 sub_4C5168, strictly clamped <= 3 slots)
    h.chClient.send(PacketWriter.withOpcode(299, 2));
    const p240 = await h.chClient.waitOpcode(240);
    const topCnt = p240.reader.u8();
    expect(topCnt).toBeGreaterThanOrEqual(1);
    expect(topCnt).toBeLessThanOrEqual(3);

    h.chClient.close();
    m.chClient.close();
  });

  test("C->S 0 dynamic .ssd hot-sync maps 192=fxdynimginfo, 2=csysstr, 1=multisvr(self), 51=filterstr", async () => {
    expect(srv.world.ssdAssets.fxdynimginfo?.fileAdler32).toBe(0x74e84256);
    expect(srv.world.ssdAssets.csysstr?.fileAdler32).toBe(0xc240d0ce);
    expect(srv.world.ssdAssets.multisvr).toBeDefined();
    expect(srv.world.ssdAssets.filterstr?.fileAdler32).toBe(0x76064a25);

    // Check authentic TW v34 shop items (incl. 8001 Starter Bundle, 3004 Guild Limit, 4002 Egg Hammer) decode cleanly
    const itemRaw = decodeSmartStream(srv.world.itemCatalogStream.encoded).raw;
    expect(new SmartStreamReader(itemRaw).u16()).toBe(19);

    const c = await TestClient.open(srv.ports.loginTcp);
    const sync = PacketWriter.withOpcode(0, 2);
    sync.u32(0x11111111); // mismatch -> S->C 192 streams real fxdynimginfo.ssd!
    sync.u32(srv.world.ssdAssets.csysstr!.streamHash); // exact match -> S->C 2 up-to-date
    sync.u32(0xdeadbeef); // mismatch -> S->C 1 streams self-pointing multisvr.ssd!
    sync.u32(0x12345678); // mismatch -> S->C 51 streams real filterstr.ssd!
    c.send(sync);

    const p192 = await c.waitOpcode(192);
    expect(p192.reader.u8()).toBe(1);
    expect(decodeSmartStream(p192.reader.smartStream()).streamHash).toBe(
      srv.world.ssdAssets.fxdynimginfo!.streamHash,
    );
    expect(p192.reader.remaining).toBe(0);

    const p2 = await c.waitOpcode(2);
    expect(p2.reader.u8()).toBe(0); // matched csysstr hash!
    expect(p2.reader.remaining).toBe(0);

    const p1 = await c.waitOpcode(1);
    expect(p1.reader.u8()).toBe(1); // streamed self-pointing multisvr.ssd (NOT Nexon prod IP!)
    const mDec = decodeSmartStream(p1.reader.smartStream());
    expect(mDec.streamHash).toBe(srv.world.ssdAssets.multisvr!.streamHash);
    const mr = new SmartStreamReader(mDec.raw);
    expect(mr.u8()).toBe(0); // groupCount
    expect(mr.u16()).toBe(1); // serverCount
    expect(Array.from(mr.raw(4))).toEqual([127, 0, 0, 1]);
    expect(mr.u16()).toBe(srv.world.config.loginPort);
    expect(p1.reader.remaining).toBe(0);

    const p51 = await c.waitOpcode(51);
    expect(p51.reader.u8()).toBe(1); // streamed filterstr.ssd!
    const fDec = decodeSmartStream(p51.reader.smartStream());
    expect(fDec.streamHash).toBe(srv.world.ssdAssets.filterstr!.streamHash);
    expect(p51.reader.remaining).toBe(0);

    c.close();
  });

  test("Phase 10 deep-audit regressions: ban date S->C 4, C->S 64->72, C->S 326->280, S->C 86/203 polarity, C->S 280/281/282, C->S 277 short, C->S 354/382", async () => {
    // 1. Default channels: 1 (normal 8-slot), 10 (normal 8-slot), 43 (10-slot ladder), 128 (12-slot exchange)
    expect(srv.world.config.channels.map((c) => c.channelType)).toEqual([1, 10, 43, 128]);

    // 2. S->C 4 result==4 (sub_5D5042) includes u8 slot, u16 month, u16 day for timed & permanent bans
    const timedBan = await srv.db.createAccount("p10ban", "pw", "p10ban", 0);
    const targetDate = new Date(Date.now() + 48 * 3600 * 1000);
    srv.db.db.query("UPDATE accounts SET ban_until = ? WHERE id = ?").run(targetDate.getTime(), timedBan.account.id);
    const bc1 = await TestClient.open(srv.ports.loginTcp);
    const ba1 = PacketWriter.withOpcode(2, 2);
    ba1.u8(1);
    ba1.encStr("p10ban", ENC_STR_KEY_USER);
    ba1.encStr("pw", ENC_STR_KEY_PASS);
    ba1.raw(new Uint8Array(16));
    ba1.u32(0);
    ba1.u32(ipv4ToHostU32("127.0.0.1"));
    bc1.send(ba1);
    const bp1 = await bc1.waitOpcode(4);
    expect(bp1.reader.u8()).toBe(4);
    expect(bp1.reader.u8()).toBe(0);
    const targetTw = new Date(targetDate.getTime() + 8 * 3_600_000);
    expect(bp1.reader.u16()).toBe(targetTw.getUTCMonth() + 1);
    expect(bp1.reader.u16()).toBe(targetTw.getUTCDate());
    expect(bp1.reader.remaining).toBe(0);
    bc1.close();

    // Permanent ban (>= 10y out) -> (0, 0)
    srv.db.db
      .query("UPDATE accounts SET ban_until = ? WHERE id = ?")
      .run(Date.now() + 50 * 365 * 86400 * 1000, timedBan.account.id);
    const bc2 = await TestClient.open(srv.ports.loginTcp);
    bc2.send(ba1);
    const bp2 = await bc2.waitOpcode(4);
    expect(bp2.reader.u8()).toBe(4);
    expect(bp2.reader.u8()).toBe(0);
    expect(bp2.reader.u16()).toBe(0);
    expect(bp2.reader.u16()).toBe(0);
    expect(bp2.reader.remaining).toBe(0);
    bc2.close();

    // 3. Channel session checks: C->S 64 -> S->C 72, C->S 326 -> S->C 280, missing room S->C 85 -> 0,
    //    C->S 280 -> S->C 65, C->S 281 -> S->C 202, C->S 282 -> S->C 201, missing delete S->C 203 -> 0,
    //    short C->S 277 (sub_474790), C->S 70 reject (kind=2 -> SC 76 case 2), C->S 354 [selfNick, targetNick]
    const u1 = await loginAndEnterChannel(srv, "p10u1", "pw");
    const u2 = await loginAndEnterChannel(srv, "p10u2", "pw");

    // C->S 64 -> S->C 72 (all channel users page)
    const allReq = PacketWriter.withOpcode(64, 2);
    allReq.u16(0);
    u1.chClient.send(allReq);
    const p72 = await u1.chClient.waitOpcode(72);
    expect(p72.reader.u16()).toBe(0);
    expect(p72.reader.u8()).toBeGreaterThanOrEqual(2);

    // C->S 326 -> S->C 280 (u8 1 = enter stage 19 CUserMarketStage, NOT S->C 261!)
    u1.chClient.send(PacketWriter.withOpcode(326, 2));
    const p280 = await u1.chClient.waitOpcode(280);
    expect(p280.reader.u8()).toBe(1);
    expect(p280.reader.remaining).toBe(0);

    // S->C 85 missing room -> 0 (NotValidRoomInfo)
    const badRd = PacketWriter.withOpcode(67, 2);
    badRd.u16(9999);
    badRd.u32(0);
    u1.chClient.send(badRd);
    const p86Miss = await u1.chClient.waitOpcode(86);
    expect(p86Miss.reader.u8()).toBe(0);
    expect(p86Miss.reader.remaining).toBe(0);

    // C->S 70 reject (u8 2, str targetName) -> S->C 76 case 2 (str fromName)
    const rej = PacketWriter.withOpcode(70, 2);
    rej.u8(2);
    rej.str("p10u1");
    u2.chClient.send(rej);
    const p76Rej = await u1.chClient.waitOpcode(76);
    expect(p76Rej.reader.u8()).toBe(2);
    expect(p76Rej.reader.str()).toBe("p10u2");
    expect(p76Rej.reader.remaining).toBe(0);

    // C->S 280 -> S->C 65 (fxstock.ini), C->S 281 -> S->C 202 (charge URL), C->S 282 -> S->C 201 (stringtable.ini)
    u1.chClient.send(PacketWriter.withOpcode(280, 2));
    const p65 = await u1.chClient.waitOpcode(65);
    decodeSmartStream(p65.reader.smartStream());
    expect(p65.reader.remaining).toBe(0);

    u1.chClient.send(PacketWriter.withOpcode(281, 2));
    const p202 = await u1.chClient.waitOpcode(202);
    expect(p202.reader.u8()).toBe(0);
    expect(p202.reader.u32()).toBe(0);
    expect(p202.reader.u32()).toBe(0);
    expect(p202.reader.remaining).toBe(0);

    u1.chClient.send(PacketWriter.withOpcode(282, 2));
    const p201 = await u1.chClient.waitOpcode(201);
    decodeSmartStream(p201.reader.smartStream());
    expect(p201.reader.remaining).toBe(0);

    // C->S 274 missing item -> S->C 203 status 0 (ErrorWhileDeletingItems)
    const delMiss = PacketWriter.withOpcode(274, 2);
    delMiss.u32(99999999);
    u1.chClient.send(delMiss);
    const p203Miss = await u1.chClient.waitOpcode(203);
    expect(p203Miss.reader.u8()).toBe(0);
    expect(p203Miss.reader.remaining).toBe(0);

    // C->S 277 short 2-byte call (sub_474790) must not throw RangeError
    const eqShort = PacketWriter.withOpcode(277, 2);
    eqShort.u8(0);
    eqShort.u8(0);
    u1.chClient.send(eqShort);
    const p197 = await u1.chClient.waitOpcode(197);
    expect(p197.reader.u8()).toBe(0);

    // C->S 22 speech bubble from slot 1 emits S->C 25 strMode=0 (literal, NOT 1!)
    const bub1 = PacketWriter.withOpcode(22, 2);
    bub1.u8(1);
    bub1.str("字面字串測試");
    u1.chClient.send(bub1);
    const p25Lit = await u2.chClient.waitOpcode(25);
    expect(p25Lit.reader.str()).toBe("字面字串測試");
    expect(p25Lit.reader.u8()).toBe(0);
    expect(p25Lit.reader.remaining).toBe(0);

    // C->S 354 guild invite with real CA.exe [selfNick, targetNick, u32, u32]
    const gCreate = PacketWriter.withOpcode(342, 2);
    gCreate.str("p10u1");
    gCreate.str("P10Guild");
    gCreate.str("intro");
    gCreate.str("notice");
    gCreate.str("tag");
    u1.chClient.send(gCreate);
    expect((await u1.chClient.waitOpcode(296)).reader.u8()).toBe(1);

    const gInv = PacketWriter.withOpcode(354, 2);
    gInv.str("p10u1");
    gInv.str("p10u2");
    gInv.u32(0);
    gInv.u32(0);
    u1.chClient.send(gInv);
    const p311 = await u2.chClient.waitOpcode(311);
    expect(p311.reader.str()).toBe("p10u1");
    expect(p311.reader.str()).toBe("P10Guild");
    p311.reader.u32(); // guildId
    p311.reader.u32(); // guildMark
    expect(p311.reader.str()).toBe("p10u2");
    expect(p311.reader.remaining).toBe(0);

    // C->S 98 (shop/busy flag) in room must NOT emit S->C 118 (BanChiefWarning)
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("p10room");
    cr.str("");
    cr.u8(0);
    cr.u8(1);
    cr.u8(2);
    u1.chClient.send(cr);
    await u1.chClient.waitOpcode(82);
    const busy = PacketWriter.withOpcode(98, 2);
    busy.u8(1);
    u1.chClient.send(busy);
    // C->S 96 (sub_4F7858): u8 slotIdx, u8 isInc [0=dec, 1=inc] -> S->C 110 ('n', sub_4F7693: u8 slot, u16 level)
    const prac = PacketWriter.withOpcode(96, 2);
    prac.u8(2);
    prac.u8(1); // increment from default 1 -> 2
    u1.chClient.send(prac);
    const p110a = await u1.chClient.waitOpcode(110);
    expect(p110a.reader.u8()).toBe(2);
    expect(p110a.reader.u16()).toBe(2);
    expect(p110a.reader.remaining).toBe(0);

    const pracDec = PacketWriter.withOpcode(96, 2);
    pracDec.u8(2);
    pracDec.u8(0); // decrement 2 -> 1
    u1.chClient.send(pracDec);
    const p110b = await u1.chClient.waitOpcode(110);
    expect(p110b.reader.u8()).toBe(2);
    expect(p110b.reader.u16()).toBe(1);
    expect(p110b.reader.remaining).toBe(0);

    // C->S 382 (sub_5EB200) routed to Square handler, NOT shop.handleUseGuildMarkItem
    const sq382 = PacketWriter.withOpcode(382, 2);
    sq382.u8(1);
    sq382.u8(2);
    sq382.u16(1);
    sq382.u8(3);
    sq382.u8(4);
    u1.chClient.send(sq382);
    // Ping right after confirms connection is clean and neither S->C 118 nor spurious S->C 213 fired
    const ping = PacketWriter.withOpcode(13, 2);
    ping.u32(0x10203040);
    u1.chClient.send(ping);
    const seenOps: number[] = [];
    const pong = await u1.chClient.waitFor((p) => {
      if (!p.isConnect) seenOps.push(p.opcode);
      return !p.isConnect && p.opcode === 18;
    });
    expect(seenOps).not.toContain(118);
    expect(seenOps).not.toContain(213);
    pong.reader.u32(); // serverTick
    expect(pong.reader.u32()).toBe(0x10203040); // echoed clientTick
    expect(pong.reader.remaining).toBe(0);

    u1.chClient.close();
    u2.chClient.close();
  });

  test("GM / Admin CLI (src/tools/adminCli.ts) executes all 12 management commands safely on WAL DB", async () => {
    const ch = srv.db.getCharacterByNickname("bazzi")!;
    const acc0 = srv.db.getAccountById(ch.account_id)!;
    const inv0 = srv.db.getInventory(ch.id).length;

    expect(await runAdminCommand(srv.db, ["help"])).toContain("give-lucci");
    expect(await runAdminCommand(srv.db, ["stats"])).toContain("accounts");
    expect(await runAdminCommand(srv.db, ["list-users", "--limit", "10"])).toContain("bazzi");

    const lucciOut = await runAdminCommand(srv.db, ["give-lucci", "bazzi", "1234"]);
    expect(lucciOut).toContain("+1234");
    expect(srv.db.getCharacterById(ch.id)!.lucci).toBe(ch.lucci + 1234);

    const cashOut = await runAdminCommand(srv.db, ["give-cash", "bazzi", "500"]);
    expect(cashOut).toContain("+500");
    expect(srv.db.getAccountById(acc0.id)!.cash_balance).toBe(acc0.cash_balance + 500);

    const itemOut = await runAdminCommand(srv.db, ["give-item", "bazzi", "2001", "--qty", "3", "--days", "7"]);
    expect(itemOut).toContain("itemId=2001");
    expect(srv.db.getInventory(ch.id).length).toBe(inv0 + 1);

    await runAdminCommand(srv.db, ["set-level", "bazzi", "42", "--exp", "99999"]);
    const chLv = srv.db.getCharacterById(ch.id)!;
    expect(chLv.level).toBe(42);
    expect(chLv.exp).toBe(99999);

    const cpnOut = await runAdminCommand(srv.db, [
      "create-coupon",
      "gmtest2026",
      "3001",
      "--qty",
      "2",
      "--days",
      "0",
      "--max-uses",
      "5",
    ]);
    expect(cpnOut).toContain("GMTEST2026");

    const memoOut = await runAdminCommand(srv.db, ["send-memo", "bazzi", "系統獎勵", "--from", "AdminGM"]);
    expect(memoOut).toContain("AdminGM");

    await runAdminCommand(srv.db, ["ban", acc0.username, "--hours", "12"]);
    expect(srv.db.getAccountById(acc0.id)!.ban_until).toBeGreaterThan(Date.now());
    expect(await runAdminCommand(srv.db, ["inspect", "bazzi"])).toContain("BANNED");

    await runAdminCommand(srv.db, ["unban", acc0.username]);
    expect(srv.db.getAccountById(acc0.id)!.ban_until).toBeNull();

    await runAdminCommand(srv.db, ["reset-password", acc0.username, "newSecret99"]);
    const verified = await srv.db.verifyLogin(acc0.username, "newSecret99", false);
    expect(verified.ok).toBe(true);
  });

  test("Phase 11 CA.exe TW v34 audit regressions (SC 199 flag=1, SC 373 chType=120, CS 111->144 order, CS 123->25 literal mode, SC 353/356 err 24)", async () => {
    const a = await loginAndEnterChannel(srv, "p11a", "pw");
    const b = await loginAndEnterChannel(srv, "p11b", "pw");

    // 1. S->C 199 (sub_586535): okFlag MUST be 1 (0 triggers Sleep(5) + CS 272 retry-spam loop!)
    const qb = PacketWriter.withOpcode(272, 2);
    qb.u8(1);
    a.chClient.send(qb);
    const p199 = await a.chClient.waitOpcode(199);
    p199.reader.u32(); // cashBalance
    expect(p199.reader.u8()).toBe(1);
    expect(p199.reader.remaining).toBe(0);

    // 2. C->S 388 -> S->C 373 (sub_4E789C): fallback channelType must be 120 (sub_6214E9 Square predicate)
    a.chClient.send(PacketWriter.withOpcode(388, 2));
    const p373 = await a.chClient.waitOpcode(373);
    expect(p373.reader.u8()).toBe(1);
    expect(p373.reader.u8()).toBe(120);
    p373.reader.u32(); // channelId
    expect(p373.reader.u32()).toBe(0x7f000001);
    expect(p373.reader.u16()).toBe(srv.ports.squareTcp);
    expect(p373.reader.remaining).toBe(0);

    // 3. C->S 377 / 383 error code 24 (NotGuildMember) for players without a guild
    const noGuildMark = PacketWriter.withOpcode(377, 2);
    noGuildMark.u32(1);
    noGuildMark.u32(0x1111);
    a.chClient.send(noGuildMark);
    const p353Err = await a.chClient.waitOpcode(353);
    expect(p353Err.reader.u8()).toBe(24);
    expect(p353Err.reader.remaining).toBe(0);

    const noGuildLim = PacketWriter.withOpcode(383, 2);
    noGuildLim.u32(1);
    a.chClient.send(noGuildLim);
    const p356Err = await a.chClient.waitOpcode(356);
    expect(p356Err.reader.u8()).toBe(24);
    expect(p356Err.reader.remaining).toBe(0);

    // 4. In-match regressions: CS 111 -> SC 144 non-swapped (slot, tileY, tileX, objIdx, itemId)
    //    and CS 123 -> SC 25 literal strMode=0 even when sender slotIdx != 0
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("p11room");
    cr.str("");
    cr.u8(0);
    cr.u8(1);
    cr.u8(2);
    a.chClient.send(cr);
    const p82 = await a.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0);
    const roomId = p82.reader.u16();

    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(roomId);
    jr.u32(0); // roomKey
    jr.str("");
    jr.u8(1); // playerCount
    jr.u8(2); // selectedChar
    b.chClient.send(jr);
    expect((await b.chClient.waitOpcode(83)).reader.u8()).toBe(0);

    // Ready + Start + MapLoaded (CS 85 -> SC 105)
    const rdy = PacketWriter.withOpcode(85, 2);
    rdy.u8(1);
    rdy.u32(0);
    b.chClient.send(rdy);
    await a.chClient.waitOpcode(105);
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(2);
    sg.u32(0);
    a.chClient.send(sg);
    await a.chClient.waitOpcode(115);
    await b.chClient.waitOpcode(115);
    a.chClient.send(PacketWriter.withOpcode(130, 2));
    b.chClient.send(PacketWriter.withOpcode(130, 2));
    await a.chClient.waitOpcode(137);
    await b.chClient.waitOpcode(137);

    // CS 111 (sub_511A79): (slot=1, tileY=4, tileX=9, objIdx=33, itemId=7)
    const pk = PacketWriter.withOpcode(111, 2);
    pk.u8(1);
    pk.u8(4);
    pk.u8(9);
    pk.u8(33); // objIdx
    pk.u8(7); // itemId
    b.chClient.send(pk);
    const p144 = await a.chClient.waitOpcode(144);
    expect(p144.reader.u8()).toBe(1);
    expect(p144.reader.u8()).toBe(4);
    expect(p144.reader.u8()).toBe(9);
    expect(p144.reader.u8()).toBe(33); // MUST NOT be swapped with itemId!
    expect(p144.reader.u8()).toBe(7);
    expect(p144.reader.remaining).toBe(0);

    // CS 123 (L80308): slotIdx=1, text="小心水球！" -> SC 25 (str text, u8 strMode=0!)
    const bub = PacketWriter.withOpcode(123, 2);
    bub.u8(1);
    bub.str("小心水球！");
    b.chClient.send(bub);
    const p25 = await a.chClient.waitOpcode(25);
    expect(p25.reader.str()).toBe("小心水球！");
    expect(p25.reader.u8()).toBe(0); // 0 = literal string (NOT slotIdx=1!)
    expect(p25.reader.remaining).toBe(0);

    a.chClient.close();
    b.chClient.close();
  });

  test("Phase 12 TW v34 audit regressions: CS 109->SC 139, SlotState3 bits, CS 85/89/90, SC 82/83/84 per-strategy, SC 85/86/89 lobby, SC 24 invite, SC 156 roomOption", async () => {
    // 1. Normal channel (id=1, chType=1): SC 82 field order, SC 103 host bit (0x02), SC 85/86/89, CS 90->SC 109, CS 89->SC 106, CS 85->SC 105, CS 21->SC 24, host transfer SC 136+105, CS 109->SC 139, SC 156 roomOption
    const h = await loginAndEnterChannel(srv, "p12h", "pw", 1);
    const g = await loginAndEnterChannel(srv, "p12g", "pw", 1);

    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("P12Normal");
    cr.str("");
    cr.u8(3); // gameMode = 3
    cr.u8(1); // playerCount = 1
    cr.u8(2); // charId = 2
    cr.u8(7); // roomOption = 7 (distinct from gameMode=3 and hostSlot=0!)
    cr.u32(2); // mapId = 2
    h.chClient.send(cr);

    // SC 82 (CNormalLobbyStrategy::sub_4F2EA6): u8 0, u16 id, u32 key, u8 roomOption(7), u8 gameMode(3), u8 hostSlot(0)
    const p82 = await h.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0);
    const rid = p82.reader.u16();
    const rkey = p82.reader.u32();
    expect(p82.reader.u8()).toBe(7); // roomOption (NOT hostSlot!)
    expect(p82.reader.u8()).toBe(3); // gameMode
    expect(p82.reader.u8()).toBe(0); // hostSlot (NOT roomOption!)
    expect(p82.reader.remaining).toBe(0);

    // SC 103 CSetPlayerPacket: host slotState3 byte 0 MUST be 0x02 (isClosed=0, isHost=1, ready=0)
    const h103 = await h.chClient.waitOpcode(103);
    expect(h103.reader.u8()).toBe(0); // slotIdx
    h103.reader.u32(); // authKey
    expect(h103.reader.u8()).toBe(0); // isSub
    h103.reader.u8(); // teamId
    expect(h103.reader.u8()).toBe(2); // charId
    h103.reader.u8(); // reserved
    const hostS3 = h103.reader.raw(3);
    expect(hostS3[0]).toBe(0x02); // bit0(isClosed)=0, bit1(isHost)=1, bit2(ready)=0!
    expect(hostS3[1]! & 0x3f).toBe(2);

    // Normal lobby receives SC 85 full room entry (NOT SC 87)
    let g85 = await g.chClient.waitOpcode(85);
    let g85Rid = g85.reader.u16();
    while (g85Rid !== rid) {
      g85 = await g.chClient.waitOpcode(85);
      g85Rid = g85.reader.u16();
    }
    expect(g85Rid).toBe(rid);
    expect(g85.reader.u32()).toBe(rkey);
    expect(g85.reader.str()).toBe("P12Normal");
    expect(g85.reader.u8()).toBe(3); // gameMode
    expect(g85.reader.u8()).toBe(0); // hasPwd
    expect(g85.reader.u8()).toBe(0); // isPlaying
    expect(g85.reader.u16()).toBe(2); // mapCode
    expect(g85.reader.u8()).toBe(1); // curPlayers
    expect(g85.reader.u8()).toBe(8); // maxPlayers

    // CS 21 room invite on normal channel -> SC 24 WITHOUT extra u8 before/after title!
    const inv = PacketWriter.withOpcode(21, 2);
    inv.u16(rid);
    inv.u32(rkey);
    inv.str("p12g");
    h.chClient.send(inv);
    const g24 = await g.chClient.waitOpcode(24);
    expect(g24.reader.u16()).toBe(rid);
    expect(g24.reader.u32()).toBe(rkey);
    expect(g24.reader.str()).toBe("p12h");
    expect(g24.reader.str()).toBe("P12Normal");
    expect(g24.reader.remaining).toBe(0);

    // CS 90 slot lock -> SC 109 (u8 ((slot<<4)|closedBit), NOT SC 105!)
    const lk = PacketWriter.withOpcode(90, 2);
    lk.u8((5 << 4) | 1); // close slot 5
    h.chClient.send(lk);
    const p109 = await h.chClient.waitOpcode(109);
    expect(p109.reader.u8()).toBe((5 << 4) | 1);
    expect(p109.reader.remaining).toBe(0);

    // CS 89 AI Battle bot slot -> SC 106 (sub_505D3A: u16 slot, u8 enabled, u16 hostSlot, u16 aiLv; NOT SC 110!)
    const aiAdd = PacketWriter.withOpcode(89, 2);
    aiAdd.u8(0); // hostSlot
    aiAdd.u8(3); // targetSlot
    aiAdd.u8(2); // levelOrAction (add lv 2)
    aiAdd.u8(0x31); // team 1, diff 3
    h.chClient.send(aiAdd);
    const p106a = await h.chClient.waitOpcode(106);
    expect(p106a.reader.u16()).toBe(3);
    expect(p106a.reader.u8()).toBe(1); // enabled
    expect(p106a.reader.u16()).toBe(0); // hostSlot
    expect(p106a.reader.u16()).toBe(3); // aiLevel
    expect(p106a.reader.remaining).toBe(0);

    const aiDel = PacketWriter.withOpcode(89, 2);
    aiDel.u8(0);
    aiDel.u8(3);
    aiDel.u8(0xff); // remove
    aiDel.u8(0);
    h.chClient.send(aiDel);
    const p106b = await h.chClient.waitOpcode(106);
    expect(p106b.reader.u16()).toBe(3);
    expect(p106b.reader.u8()).toBe(0); // disabled
    expect(p106b.reader.u16()).toBe(0);
    p106b.reader.u16();
    expect(p106b.reader.remaining).toBe(0);

    // Guest joins -> SC 83 normal: u8 0, u8 hostSlot(0), u16 rid, u8 gameMode(3), u8 roomOption(7)
    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(rid);
    jr.u32(rkey);
    jr.str("");
    jr.u8(1);
    jr.u8(4);
    g.chClient.send(jr);
    const g83 = await g.chClient.waitOpcode(83);
    expect(g83.reader.u8()).toBe(0);
    expect(g83.reader.u8()).toBe(0); // hostSlot
    expect(g83.reader.u16()).toBe(rid); // sub_4E3FD9
    expect(g83.reader.u8()).toBe(3); // gameMode
    expect(g83.reader.u8()).toBe(7); // roomOption
    expect(g83.reader.remaining).toBe(0);

    // CS 94 host delegate -> emits SC 136 + SC 105 flipping isHost (0x02) from slot 0 to slot 1!
    const del = PacketWriter.withOpcode(94, 2);
    del.str("p12g");
    h.chClient.send(del);
    expect((await g.chClient.waitOpcode(136)).reader.u8()).toBe(1);
    const d105old = await g.chClient.waitOpcode(105);
    expect(d105old.reader.u8()).toBe(0);
    expect(d105old.reader.raw(3)[0]! & 0x02).toBe(0); // old host cleared
    const d105new = await g.chClient.waitOpcode(105);
    expect(d105new.reader.u8()).toBe(1);
    expect(d105new.reader.raw(3)[0]! & 0x02).toBe(0x02); // new host set (enables PRE_Bt_Start!)

    // Former host h (slot 0) readies up -> SC 105 (b0=0x04 READY), then new host g (slot 1) starts -> SC 156 returns roomOption (7), NOT hostSlot (1)!
    const hrdy = PacketWriter.withOpcode(85, 2);
    hrdy.u8(1);
    hrdy.u32(0);
    h.chClient.send(hrdy);
    const h105r = await g.chClient.waitOpcode(105);
    expect(h105r.reader.u8()).toBe(0);
    expect(h105r.reader.raw(3)[0]).toBe(0x04); // isClosed=0, isHost=0, READY=0x04
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(2);
    sg.u32(0);
    g.chClient.send(sg);
    await h.chClient.waitOpcode(115);
    await g.chClient.waitOpcode(115);
    h.chClient.send(PacketWriter.withOpcode(130, 2));
    g.chClient.send(PacketWriter.withOpcode(130, 2));
    await h.chClient.waitOpcode(137);
    await g.chClient.waitOpcode(137);

    // End match via kill + CS 146 -> SC 156 first byte === roomOption (7, NOT hostSlot=1)
    const kill = PacketWriter.withOpcode(113, 2);
    kill.u8((4 << 4) | 0); // death on slot 0
    kill.u16(40);
    kill.u16(40);
    kill.u8(1); // killer slot 1
    kill.u8(0); // dropCnt
    g.chClient.send(kill);
    await h.chClient.waitOpcode(151);
    await g.chClient.waitOpcode(151);
    h.chClient.send(PacketWriter.withOpcode(146, 2));
    g.chClient.send(PacketWriter.withOpcode(146, 2));
    const p156 = await g.chClient.waitOpcode(156);
    expect(p156.reader.u8()).toBe(7); // roomOption (sub_62B5CA), NOT hostSlot=1!

    // 2. Practice room (CS 80): CS 90 open slot -> SC 109 appends u16 aiLevel (sub_4F76FB)!
    h.chClient.send(PacketWriter.withOpcode(78, 2));
    const pr = PacketWriter.withOpcode(80, 2);
    pr.u8(1);
    pr.u8(0);
    pr.u32(1);
    h.chClient.send(pr);
    expect((await h.chClient.waitOpcode(90)).reader.u8()).toBe(0);
    const pOpen = PacketWriter.withOpcode(90, 2);
    pOpen.u8((2 << 4) | 0); // open AI slot 2
    h.chClient.send(pOpen);
    const p109pr = await h.chClient.waitOpcode(109);
    expect(p109pr.reader.u8()).toBe((2 << 4) | 0);
    expect(p109pr.reader.u16()).toBeGreaterThanOrEqual(1); // aiLevel appended for Practice!
    expect(p109pr.reader.remaining).toBe(0);

    // 3. Ladder channel (id=3, chType=43): SC 82 is 8B (no mode/hostSlot), SC 83 omits hostSlot (4F15BF + 4E3FD9)!
    const lh = await loginAndEnterChannel(srv, "p12lh", "pw", 3);
    const lg = await loginAndEnterChannel(srv, "p12lg", "pw", 3);
    const lcr = PacketWriter.withOpcode(75, 2);
    lcr.str("P12Ladder");
    lcr.str("");
    lcr.u8(1); // gameMode
    lcr.u8(1);
    lcr.u8(0);
    lcr.u8(5); // roomOption
    lcr.u32(1);
    lh.chClient.send(lcr);
    const l82 = await lh.chClient.waitOpcode(82);
    expect(l82.reader.u8()).toBe(0);
    const lrid = l82.reader.u16();
    const lrkey = l82.reader.u32();
    expect(l82.reader.u8()).toBe(5); // roomOption
    expect(l82.reader.remaining).toBe(0); // CLadderLobbyStrategy::sub_4F15CF stops here!

    const ljr = PacketWriter.withOpcode(76, 2);
    ljr.u16(lrid);
    ljr.u32(lrkey);
    ljr.str("");
    ljr.u8(1);
    ljr.u8(0);
    lg.chClient.send(ljr);
    const l83 = await lg.chClient.waitOpcode(83);
    expect(l83.reader.u8()).toBe(0);
    expect(l83.reader.u16()).toBe(lrid); // NO hostSlot byte in Ladder SC 83 (sub_4F15BF)!
    expect(l83.reader.u8()).toBe(1); // gameMode
    expect(l83.reader.u8()).toBe(5); // roomOption
    expect(l83.reader.remaining).toBe(0);

    // 4. Exchange channel (id=4, chType=128): CS 75 subFlag=0 -> exchange room (stage 17), SC 82/83 prefix u8 isChatting, SC 24 includes u8 before & after title!
    const eh = await loginAndEnterChannel(srv, "p12eh", "pw", 4);
    const eg = await loginAndEnterChannel(srv, "p12eg", "pw", 4);
    const ecr = PacketWriter.withOpcode(75, 2);
    ecr.u8(0); // subFlag=0 -> Exchange trade room (NO password!)
    ecr.str("P12Trade");
    ecr.u8(1);
    ecr.u8(0);
    eh.chClient.send(ecr);
    const e82 = await eh.chClient.waitOpcode(82);
    expect(e82.reader.u8()).toBe(0);
    expect(e82.reader.u8()).toBe(0); // isChatting=0 -> stage 17 (CExchangeStage)!
    const erid = e82.reader.u16();
    const erkey = e82.reader.u32();
    expect(e82.reader.remaining).toBe(0);

    // Exchange invite CS 21 -> SC 24 (chType==128: u8 isChatting BEFORE title + u8 roomKind AFTER!)
    const einv = PacketWriter.withOpcode(21, 2);
    einv.u16(erid);
    einv.u32(erkey);
    einv.str("p12eg");
    einv.u8(0); // 0 = exchange
    eh.chClient.send(einv);
    const e24 = await eg.chClient.waitOpcode(24);
    expect(e24.reader.u16()).toBe(erid);
    expect(e24.reader.u32()).toBe(erkey);
    expect(e24.reader.str()).toBe("p12eh");
    expect(e24.reader.u8()).toBe(0); // isChatting before title (sub_4EA384 + sub_621479)!
    expect(e24.reader.str()).toBe("P12Trade");
    expect(e24.reader.u8()).toBe(0); // roomKind after title
    expect(e24.reader.remaining).toBe(0);

    // Exchange join -> SC 83: u8 0, u8 isChatting(0), u16 erid, u8 mode, u8 opt
    const ejr = PacketWriter.withOpcode(76, 2);
    ejr.u16(erid);
    ejr.u32(erkey);
    ejr.u8(0); // mode=0 (exchange, no pwd)
    ejr.u8(1);
    ejr.u8(0);
    eg.chClient.send(ejr);
    const e83 = await eg.chClient.waitOpcode(83);
    expect(e83.reader.u8()).toBe(0);
    expect(e83.reader.u8()).toBe(0); // isChatting=0 -> stage 17
    expect(e83.reader.u16()).toBe(erid);
    e83.reader.u8(); // gameMode
    e83.reader.u8(); // roomOption
    expect(e83.reader.remaining).toBe(0);

    // Both leave -> verify empty Exchange room cleanup & SC 86 miss + SC 89 delete
    for (const c of [h, g, lh, lg, eh, eg]) c.chClient.close();
  });

  test("Phase 13 audit: SC 200 direct BuyResult, SC 255 polarity + ShopItem SmartStream, SC 248 sub_64AEF9/64AC4E, CS 275 safe ack, SC 238 NotRegisteredUser", async () => {
    const u = await loginAndEnterChannel(srv, "p13user", "pass1234", 1);
    const chRow = srv.db.getCharacterByNickname(u.nickname)!;
    const accRow = srv.db.getAccountById(chRow.account_id)!;

    // 1. SC 248 (CStage::sub_4DBE62 / CQuestDlg::sub_5A45D7 -> sub_64AEF9 + sub_64AC4E) exact byte lengths
    const qa = PacketWriter.withOpcode(43, 2);
    qa.u8(0);
    qa.u32(777);
    qa.u32(2);
    u.chClient.send(qa);
    const r248a = await u.chClient.waitOpcode(248);
    expect(r248a.reader.remaining).toBe(10); // u8 + u32 + u32(recCnt=0) + u8(hasActive=0)
    expect(r248a.reader.u8()).toBe(0);
    expect(r248a.reader.u32()).toBe(777);
    expect(r248a.reader.u32()).toBe(0);
    expect(r248a.reader.u8()).toBe(0);
    expect(r248a.reader.remaining).toBe(0);

    const qc = PacketWriter.withOpcode(44, 2);
    qc.u8(0);
    qc.u32(777);
    qc.u32(0);
    u.chClient.send(qc);
    const r248c = await u.chClient.waitOpcode(248);
    expect(r248c.reader.remaining).toBe(43); // 10 + u32(1) + u32(777) + u8(0) + 6*u32(0)
    expect(r248c.reader.u8()).toBe(0);
    expect(r248c.reader.u32()).toBe(777);
    expect(r248c.reader.u32()).toBe(0);
    expect(r248c.reader.u8()).toBe(1);
    expect(r248c.reader.u32()).toBe(1);
    expect(r248c.reader.u32()).toBe(777);
    expect(r248c.reader.u8()).toBe(0);
    for (let i = 0; i < 6; i++) expect(r248c.reader.u32()).toBe(0);
    expect(r248c.reader.remaining).toBe(0);

    // 2. SC 200 direct BuyResult failure codes (1B payload, NOT [0, lo, hi, code]!)
    const buyBad = PacketWriter.withOpcode(273, 2);
    buyBad.u32(999999);
    buyBad.u32(0);
    u.chClient.send(buyBad);
    const r200Bad = await u.chClient.waitOpcode(200);
    expect(r200Bad.reader.remaining).toBe(1);
    expect(r200Bad.reader.u8()).toBe(1); // ErrorBuying

    // Drain cash & lucci to 0 -> buy fails with 1B status=5, extend missing fails with 1B status=1
    srv.db.adjustCash(accRow.id, -accRow.cash_balance);
    const curLucci = srv.db.getCharacterById(chRow.id)!.lucci;
    srv.db.adjustLucci(chRow.id, -curLucci);

    const buyPoor = PacketWriter.withOpcode(273, 2);
    buyPoor.u32(1001);
    buyPoor.u32(0);
    u.chClient.send(buyPoor);
    const r200Poor = await u.chClient.waitOpcode(200);
    expect(r200Poor.reader.remaining).toBe(1);
    expect(r200Poor.reader.u8()).toBe(5); // ErrorBuying (insufficient lucci)

    const extMiss = PacketWriter.withOpcode(285, 2);
    extMiss.u32(88888888);
    u.chClient.send(extMiss);
    const r200ExtMiss = await u.chClient.waitOpcode(200);
    expect(r200ExtMiss.reader.remaining).toBe(1);
    expect(r200ExtMiss.reader.u8()).toBe(1);

    // 3. SC 255 gachapon fail polarity: u8 0 = ErrorBuying (1B, NO trailing bytes!)
    const gachaFail = PacketWriter.withOpcode(310, 2);
    gachaFail.u32(4001);
    u.chClient.send(gachaFail);
    const r255Fail = await u.chClient.waitOpcode(255);
    expect(r255Fail.reader.remaining).toBe(1);
    expect(r255Fail.reader.u8()).toBe(0);

    // 4. SC 238 gift to nonexistent user -> BuyResult status 3 (NotRegisteredUser)
    const giftMiss = PacketWriter.withOpcode(283, 2);
    giftMiss.u32(1001);
    giftMiss.str("nobody_p13_xyz");
    giftMiss.str("hi");
    u.chClient.send(giftMiss);
    const r238Miss = await u.chClient.waitOpcode(238);
    expect(r238Miss.reader.str()).toBe("nobody_p13_xyz");
    expect(r238Miss.reader.u32()).toBe(1001);
    r238Miss.reader.raw(8);
    expect(r238Miss.reader.u8()).toBe(3); // NotRegisteredUser
    expect(r238Miss.reader.remaining).toBe(0);

    // 5. CS 275 gift-notification receipt ack (sub_619D29 L477382) must NOT emit bogus SC 267 OOM packet
    const ack275 = PacketWriter.withOpcode(275, 2);
    ack275.u8(0); // playerIdx
    ack275.u16(1); // count = 1
    ack275.u32(123456); // key
    ack275.u32(200); // val
    u.chClient.send(ack275);
    // Send CS 272 balance probe; first matching reply must be SC 199, NOT SC 267
    u.chClient.send(PacketWriter.withOpcode(272, 2));
    const rNext = await u.chClient.waitFor((p) => p.opcode === 199 || p.opcode === 267);
    expect(rNext.opcode).toBe(199);
    expect(rNext.reader.u32()).toBe(0);
    expect(rNext.reader.u8()).toBe(1);
    expect(rNext.reader.remaining).toBe(0);

    // Also verify CS 284 single-string form does not throw
    const cpn = PacketWriter.withOpcode(284, 2);
    cpn.str("NO-SUCH-CODE-P13");
    u.chClient.send(cpn);
    const r205 = await u.chClient.waitOpcode(205);
    expect(r205.reader.u8()).not.toBe(1);
    expect(r205.reader.remaining).toBe(0);

    u.chClient.close();
  });

  test("30. Phase 14 C->S reverse-audit: CS 285->SC 206, SC 257 (loc_6469F7), CS 325 no-op, CS 147 u8 forms, CS 4 TW, CS 328/331 sort/page, CS 342 mark, CS 291 batch, CS 131 u8", async () => {
    // 1. CS 4 TW Beanfun/Gamania nickname create (L159158: u8 mode, str nick1, u8 gender1 [, str nick2, u8 gender2])
    const regClient = await TestClient.open(srv.ports.loginTcp);
    const reg1 = PacketWriter.withOpcode(4, 2);
    reg1.u8(1); // 1P mode
    reg1.str("p14_tw_nick1");
    reg1.u8(1); // gender
    regClient.send(reg1);
    const r6a = await regClient.waitOpcode(6);
    expect(r6a.reader.u8()).toBe(0);
    expect(r6a.reader.remaining).toBe(0);

    // Duplicate TW nick returns SC 6(1)
    const regDup = PacketWriter.withOpcode(4, 2);
    regDup.u8(0);
    regDup.str("p14_tw_nick1");
    regDup.u8(0);
    regClient.send(regDup);
    expect((await regClient.waitOpcode(6)).reader.u8()).toBe(1);

    // 2P TW mode (mode=2) creates both characters
    const reg2 = PacketWriter.withOpcode(4, 2);
    reg2.u8(2);
    reg2.str("p14_tw_2p_a");
    reg2.u8(0);
    reg2.str("p14_tw_2p_b");
    reg2.u8(1);
    regClient.send(reg2);
    expect((await regClient.waitOpcode(6)).reader.u8()).toBe(0);
    expect(srv.db.isNicknameTaken("p14_tw_2p_a")).toBe(true);
    expect(srv.db.isNicknameTaken("p14_tw_2p_b")).toBe(true);

    // CS 35 full CA.exe L163788 layout (5*str, u8, 2*str)
    const extReg = PacketWriter.withOpcode(35, 2);
    extReg.str("p14_ext_u");
    extReg.str("pass123");
    extReg.str("email@test");
    extReg.str("0912345678");
    extReg.str("ssn");
    extReg.u8(1);
    extReg.str("extra1");
    extReg.str("extra2");
    regClient.send(extReg);
    expect((await regClient.waitOpcode(36)).reader.u8()).toBe(0);
    regClient.close();

    // 2. Empty CS 285 (sub_50903B: fxdynmapinfo.ssd resend) -> SC 206 SmartStream, NOT SC 200(1)!
    const u = await loginAndEnterChannel(srv, "p14_user", "pw14");
    const uChar = srv.db.getCharacterByNickname("p14_user")!;
    u.chClient.send(PacketWriter.withOpcode(285, 2));
    const r206 = await u.chClient.waitFor((p) => p.opcode === 206 || p.opcode === 200);
    expect(r206.opcode).toBe(206);
    const mapDec = decodeSmartStream(r206.reader.smartStream());
    expect(mapDec.streamHash).toBe(srv.world.mapListStream.streamHash);
    expect(r206.reader.remaining).toBe(0);

    // 3. CS 36 with trailing u8 flag (L164195: str old, str new, u8 flag)
    const chPwd = PacketWriter.withOpcode(36, 2);
    chPwd.str("pw14");
    chPwd.str("pw14_new");
    chPwd.u8(1);
    u.chClient.send(chPwd);
    expect((await u.chClient.waitOpcode(37)).reader.u8()).toBe(0);

    // 4. CS 315 CBasketDlg break egg -> SC 257 (loc_6469F7 PE disasm): fail without hammer, ok with hammer!
    const brkFail = PacketWriter.withOpcode(315, 2);
    brkFail.u8(0);
    brkFail.u32(1);
    brkFail.u32(4002); // hammerItemId not owned yet (starter inv has 1001..1003)
    brkFail.u32(1);
    brkFail.u32(5);
    u.chClient.send(brkFail);
    const r257No = await u.chClient.waitOpcode(257);
    expect(r257No.reader.u8()).toBe(0);
    expect(r257No.reader.remaining).toBe(0);

    // Grant hammer item 4002 and break egg -> SC 257(1, consumedItemId=4002, str name, 21-field ShopItem stream, u32 1)
    srv.db.addInventoryItem(uChar.id, 4002, 1);
    const brkOk = PacketWriter.withOpcode(315, 2);
    brkOk.u8(0);
    brkOk.u32(1);
    brkOk.u32(4002);
    brkOk.u32(1);
    brkOk.u32(4);
    u.chClient.send(brkOk);
    const r257Ok = await u.chClient.waitOpcode(257);
    expect(r257Ok.reader.u8()).toBe(1);
    expect(r257Ok.reader.u32()).toBe(4002);
    expect(r257Ok.reader.str().length).toBeGreaterThan(0);
    const prizeStream = decodeSmartStream(r257Ok.reader.smartStream());
    expect(prizeStream.raw.length).toBeGreaterThan(40);
    expect(r257Ok.reader.u32()).toBe(1); // dec eax == 0 -> 0 extra pairs
    expect(r257Ok.reader.remaining).toBe(0);
    await u.chClient.waitOpcode(196); // inventory refresh

    // 5. CS 325 GM command must NOT emit malformed SC 257
    const gm325 = PacketWriter.withOpcode(325, 2);
    gm325.str("p14_user");
    gm325.str("/test");
    u.chClient.send(gm325);
    u.chClient.send(PacketWriter.withOpcode(272, 2));
    const after325 = await u.chClient.waitFor((p) => p.opcode === 199 || p.opcode === 257);
    expect(after325.opcode).toBe(199);

    // 6. CS 291 multi-entry shop sync (sub_585EFA L352438) -> SC 214(u32 0)
    const sync291 = PacketWriter.withOpcode(291, 2);
    sync291.u32(0); // playerIdx
    sync291.u32(2); // count = 2
    sync291.u32(1001); sync291.u32(10); sync291.u32(20);
    sync291.u32(1002); sync291.u32(30); sync291.u32(40);
    u.chClient.send(sync291);
    const r214 = await u.chClient.waitOpcode(214);
    expect(r214.reader.u32()).toBe(0);
    expect(r214.reader.remaining).toBe(0);

    // 7. CS 342 trailing u32 mark code persisted on guild
    const gCreate = PacketWriter.withOpcode(342, 2);
    gCreate.str("p14_user");
    gCreate.str("P14Guild");
    gCreate.str("intro");
    gCreate.str("notice");
    gCreate.str("P14");
    gCreate.u32(0x12345);
    u.chClient.send(gCreate);
    const r296 = await u.chClient.waitOpcode(296);
    expect(r296.reader.u8()).toBe(1);
    expect(r296.reader.str()).toBe("P14Guild");
    const gid = r296.reader.u32();
    expect(srv.db.getGuildById(gid)?.mark).toBe(0x12345);

    // 8. CS 328 & CS 331 market sort byte (1=price ASC, 2=price DESC) & pagination
    const mi1 = srv.db.addInventoryItem(uChar.id, 1001, 1);
    const mi2 = srv.db.addInventoryItem(uChar.id, 1001, 1);
    const mi3 = srv.db.addInventoryItem(uChar.id, 1001, 1);
    srv.db.createMarketListing(uChar.id, mi1.uid, 500, 1, 0);
    srv.db.createMarketListing(uChar.id, mi2.uid, 100, 1, 0);
    srv.db.createMarketListing(uChar.id, mi3.uid, 900, 1, 0);

    const mbAsc = PacketWriter.withOpcode(328, 2);
    mbAsc.u8(1); mbAsc.u8(0); mbAsc.u16(0); mbAsc.u8(1); // price ASC
    u.chClient.send(mbAsc);
    const r283 = await u.chClient.waitOpcode(283);
    r283.reader.u8(); r283.reader.u8();
    const ascCnt = r283.reader.u16();
    expect(ascCnt).toBeGreaterThanOrEqual(3);
    const ascPrices: number[] = [];
    for (let i = 0; i < ascCnt; i++) {
      r283.reader.u32(); r283.reader.u32(); r283.reader.str();
      ascPrices.push(r283.reader.u32());
      r283.reader.u16();
    }
    expect(r283.reader.remaining).toBe(0);
    for (let i = 1; i < ascPrices.length; i++) expect(ascPrices[i]!).toBeGreaterThanOrEqual(ascPrices[i - 1]!);

    const msDesc = PacketWriter.withOpcode(331, 2);
    msDesc.str("p14_user"); msDesc.u16(0); msDesc.u8(2); // price DESC
    u.chClient.send(msDesc);
    const r286 = await u.chClient.waitOpcode(286);
    const descCnt = r286.reader.u16();
    expect(descCnt).toBe(3);
    const descPrices: number[] = [];
    for (let i = 0; i < descCnt; i++) {
      r286.reader.u32(); r286.reader.u32(); r286.reader.str();
      descPrices.push(r286.reader.u32());
      r286.reader.u16();
    }
    expect(r286.reader.remaining).toBe(0);
    expect(descPrices).toEqual([900, 500, 100]);

    // Verify page=1 returns empty page cleanly
    const msP1 = PacketWriter.withOpcode(331, 2);
    msP1.str("p14_user"); msP1.u16(1); msP1.u8(2);
    u.chClient.send(msP1);
    const r286p1 = await u.chClient.waitOpcode(286);
    expect(r286p1.reader.u16()).toBe(0);
    expect(r286p1.reader.remaining).toBe(0);

    // 9. CS 147 real CA.exe W_u8 forms (3+u8, 4, 5+u32, 6+str) -> SC 186 exact & CS 131 u8(1) -> SC 171
    const u2 = await loginAndEnterChannel(srv, "p14_user2", "pw14");
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("P14 TB Room"); cr.str(""); cr.u8(0); cr.u8(2); cr.u8(0); cr.u8(1); cr.u32(1);
    u.chClient.send(cr);
    const r82 = await u.chClient.waitOpcode(82);
    expect(r82.reader.u8()).toBe(0);
    const rid = r82.reader.u16();
    const rkey = r82.reader.u32();
    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(rid); jr.u32(rkey); jr.str(""); jr.u8(1); jr.u8(0);
    u2.chClient.send(jr);
    await u2.chClient.waitOpcode(83);
    const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(0);
    u2.chClient.send(rdy);
    await u.chClient.waitOpcode(105);
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(2); sg.u32(0); sg.u8(0); sg.u32(2);
    u.chClient.send(sg);
    await u.chClient.waitOpcode(115);
    await u2.chClient.waitOpcode(115);
    u.chClient.send(PacketWriter.withOpcode(130, 2));
    u2.chClient.send(PacketWriter.withOpcode(130, 2));
    await u.chClient.waitOpcode(137);
    await u2.chClient.waitOpcode(137);

    // CS 147(u8 3, u8 5) — previously dropped 2nd u8 and substituted slotIdx=0!
    const tb3 = PacketWriter.withOpcode(147, 2);
    tb3.u8(3); tb3.u8(5);
    u.chClient.send(tb3);
    const s186_3 = await u2.chClient.waitOpcode(186);
    expect(s186_3.reader.u32()).toBe(3);
    expect(s186_3.reader.u32()).toBe(5);
    expect(s186_3.reader.remaining).toBe(0);

    // CS 147(u8 4)
    const tb4 = PacketWriter.withOpcode(147, 2); tb4.u8(4);
    u.chClient.send(tb4);
    const s186_4 = await u2.chClient.waitOpcode(186);
    expect(s186_4.reader.u32()).toBe(4);
    expect(s186_4.reader.remaining).toBe(0);

    // CS 147(u8 5, u32 9999) — previously misread byte 0 + 3 bytes of 9999 as garbage u32 subType!
    const tb5 = PacketWriter.withOpcode(147, 2); tb5.u8(5); tb5.u32(9999);
    u.chClient.send(tb5);
    const s186_5 = await u2.chClient.waitOpcode(186);
    expect(s186_5.reader.u32()).toBe(5);
    expect(s186_5.reader.remaining).toBe(0);

    // CS 147(u8 6, str "boom") — previously misread byte 0 + len as garbage u32 subType!
    const tb6 = PacketWriter.withOpcode(147, 2); tb6.u8(6); tb6.str("boom");
    u.chClient.send(tb6);
    const s186_6 = await u2.chClient.waitOpcode(186);
    expect(s186_6.reader.u32()).toBe(6);
    expect(s186_6.reader.remaining).toBe(0);

    // CS 131(u8 1) -> SC 171 (sub_5209CD: 3*u32 + single trailing u8 = 13 B exact!)
    const c131 = PacketWriter.withOpcode(131, 2); c131.u8(1);
    u.chClient.send(c131);
    const s171 = await u2.chClient.waitOpcode(171);
    s171.reader.u32(); s171.reader.u32(); s171.reader.u32();
    expect(s171.reader.u8()).toBe(0);
    expect(s171.reader.remaining).toBe(0);

    u.chClient.close();
    u2.chClient.close();
  });

  test("31. Phase 15 audit: Square Domino SC 343 snapshot + dword_8C81BC dir + SC 344/345 errors, CS 146 no-SC 185 loop, CS 117/118/120 no-SC 180 destroy, CS 111 special tail", async () => {
    // ---- A) Square Domino board persistence, SC 343 snapshot, dword_8C81BC (dx,dy)->dir, SC 344/345 errors ----
    const s1Login = await loginAndEnterChannel(srv, "p15sq1", "pw", 1);
    const s2Login = await loginAndEnterChannel(srv, "p15sq2", "pw", 1);
    const sqAuth = (name: string, key: number) => {
      const w = PacketWriter.withOpcode(6, 2);
      w.u8(1);
      w.str(name);
      w.u32(key);
      return w;
    };

    const sq1 = await TestClient.open(srv.ports.squareTcp);
    sq1.send(sqAuth("p15sq1", s1Login.authKey));
    await sq1.waitOpcode(327);

    // CS 366 emits SC 328 followed immediately by SC 343 (clears DominoNotInit via sub_5F5A20)
    sq1.send(PacketWriter.withOpcode(366, 2));
    const init328 = await sq1.waitOpcode(328);
    expect(init328.reader.u16()).toBeGreaterThanOrEqual(1);
    const slot1 = init328.reader.u16();
    const init343 = await sq1.waitOpcode(343);
    expect(init343.reader.u16()).toBe(0); // empty board
    expect(init343.reader.remaining).toBe(0);

    // Start chain at (10, 10) via CS 375 -> SC 346
    const startPkt = PacketWriter.withOpcode(375, 2);
    startPkt.u16(slot1);
    startPkt.u8(10);
    startPkt.u8(10);
    sq1.send(startPkt);
    const p346 = await sq1.waitOpcode(346);
    const chainId = p346.reader.u32();
    expect(p346.reader.u8()).toBe(10);
    expect(p346.reader.u8()).toBe(10);
    expect(p346.reader.remaining).toBe(0);

    // Walk all 4 dword_8C81BC directions without reversing: right(2)->down(3)->left(0)->up(1)
    const steps: Array<[number, number, number]> = [
      [11, 10, 2], // dx=+1, dy=0  -> dir 2
      [11, 11, 3], // dx=0,  dy=+1 -> dir 3
      [10, 11, 0], // dx=-1, dy=0  -> dir 0
      [10, 10, 1], // dx=0,  dy=-1 -> dir 1
    ];
    for (const [tx, ty, expectedDir] of steps) {
      const ext = PacketWriter.withOpcode(376, 2);
      ext.u16(slot1);
      ext.u32(chainId);
      ext.u8(tx);
      ext.u8(ty);
      sq1.send(ext);
      const p347 = await sq1.waitOpcode(347);
      expect(p347.reader.u16()).toBe(slot1);
      expect(p347.reader.u32()).toBe(chainId);
      expect(p347.reader.u8()).toBe(expectedDir);
      expect(p347.reader.remaining).toBe(0);
    }

    // Reverse move (from dir 1 up -> dir 3 down, |3-1|==2) -> SC 345(1) DominoInvalid
    const rev = PacketWriter.withOpcode(376, 2);
    rev.u16(slot1); rev.u32(chainId); rev.u8(10); rev.u8(11);
    sq1.send(rev);
    const errRev = await sq1.waitOpcode(345);
    expect(errRev.reader.u8()).toBe(1);
    expect(errRev.reader.remaining).toBe(0);

    // Non-adjacent diagonal move -> SC 345(1) DominoInvalid
    const diag = PacketWriter.withOpcode(376, 2);
    diag.u16(slot1); diag.u32(chainId); diag.u8(15); diag.u8(15);
    sq1.send(diag);
    const errDiag = await sq1.waitOpcode(345);
    expect(errDiag.reader.u8()).toBe(1);
    expect(errDiag.reader.remaining).toBe(0);

    // Late joiner sq2 receives full chain in SC 343 on CS 366 AND on CS 367 ready ack!
    const sq2 = await TestClient.open(srv.ports.squareTcp);
    sq2.send(sqAuth("p15sq2", s2Login.authKey));
    await sq2.waitOpcode(327);
    sq2.send(PacketWriter.withOpcode(366, 2));
    await sq2.waitOpcode(328);
    const snap343 = await sq2.waitOpcode(343);
    expect(snap343.reader.u16()).toBe(1);
    expect(snap343.reader.u32()).toBe(chainId);
    expect(snap343.reader.u8()).toBe(10);
    expect(snap343.reader.u8()).toBe(10);
    expect(snap343.reader.u16()).toBe(4);
    expect([
      snap343.reader.u8(),
      snap343.reader.u8(),
      snap343.reader.u8(),
      snap343.reader.u8(),
    ]).toEqual([2, 3, 0, 1]);
    expect(snap343.reader.u8()).toBe(0); // state=idle (no trailing u32)
    expect(snap343.reader.remaining).toBe(0);

    // Mark chain state=2 (toppling) in WorldState and verify CS 367 snapshot emits trailing u32 tick + CS 376 returns SC 345(3)
    const chainObj = srv.world.squareDominoes.get(chainId)!;
    chainObj.state = 2;
    chainObj.igniteTick = 0x12345678;
    sq2.send(PacketWriter.withOpcode(367, 2));
    const snapIgn = await sq2.waitOpcode(343);
    expect(snapIgn.reader.u16()).toBe(1);
    expect(snapIgn.reader.u32()).toBe(chainId);
    snapIgn.reader.u8(); snapIgn.reader.u8();
    expect(snapIgn.reader.u16()).toBe(4);
    snapIgn.reader.raw(4);
    expect(snapIgn.reader.u8()).toBe(2);
    expect(snapIgn.reader.u32()).toBe(0x12345678);
    expect(snapIgn.reader.remaining).toBe(0);

    const extIgn = PacketWriter.withOpcode(376, 2);
    extIgn.u16(slot1); extIgn.u32(chainId); extIgn.u8(10); extIgn.u8(9);
    sq1.send(extIgn);
    expect((await sq1.waitOpcode(345)).reader.u8()).toBe(3); // DominoAlreadyIgnite

    // Leave Square -> when empty, dominoes map resets cleanly
    sq1.send(PacketWriter.withOpcode(368, 2));
    sq2.send(PacketWriter.withOpcode(368, 2));
    await sq2.waitOpcode(331);
    sq1.close();
    sq2.close();
    await new Promise((res) => setTimeout(res, 25));
    expect(srv.world.squareDominoes.size).toBe(0);

    // ---- B) Battle: CS 111 special item tail, CS 117/118/120 no-SC 180 destroy, CS 146 no-SC 185 loop ----
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("P15Battle"); cr.str(""); cr.u8(1); cr.u8(1); cr.u8(0); cr.u8(0); cr.u32(1);
    s1Login.chClient.send(cr);
    const p82 = await s1Login.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0);
    const rid = p82.reader.u16();
    const rkey = p82.reader.u32();

    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(rid); jr.u32(rkey); jr.str(""); jr.u8(1); jr.u8(0);
    s2Login.chClient.send(jr);
    expect((await s2Login.chClient.waitOpcode(83)).reader.u8()).toBe(0);

    const rd = PacketWriter.withOpcode(85, 2); rd.u8(1);
    s2Login.chClient.send(rd);
    await s1Login.chClient.waitOpcode(105);
    s1Login.chClient.send(PacketWriter.withOpcode(93, 2));
    await s1Login.chClient.waitOpcode(115);
    await s2Login.chClient.waitOpcode(115);
    s1Login.chClient.send(PacketWriter.withOpcode(130, 2));
    s2Login.chClient.send(PacketWriter.withOpcode(130, 2));
    await s1Login.chClient.waitOpcode(137);
    await s2Login.chClient.waitOpcode(137);

    // 1) CS 111 full CA.exe format (5*u8 + 3*u32 + str): normal (0,0,0) -> 5B SC 144; coin/event -> 11B SC 144
    const pickNorm = PacketWriter.withOpcode(111, 2);
    pickNorm.u8(0); pickNorm.u8(3); pickNorm.u8(4); pickNorm.u8(9); pickNorm.u8(1);
    pickNorm.u32(0); pickNorm.u32(0); pickNorm.u32(0); pickNorm.str("balloon");
    s1Login.chClient.send(pickNorm);
    const s144a = await s2Login.chClient.waitOpcode(144);
    expect([s144a.reader.u8(), s144a.reader.u8(), s144a.reader.u8(), s144a.reader.u8(), s144a.reader.u8()]).toEqual([0, 3, 4, 9, 1]);
    expect(s144a.reader.remaining).toBe(0);

    const pickCoin = PacketWriter.withOpcode(111, 2);
    pickCoin.u8(0); pickCoin.u8(5); pickCoin.u8(6); pickCoin.u8(10); pickCoin.u8(97);
    pickCoin.u32(2); pickCoin.u32(1); pickCoin.u32(500); pickCoin.str("lucci");
    s1Login.chClient.send(pickCoin);
    const s144b = await s2Login.chClient.waitOpcode(144);
    expect([s144b.reader.u8(), s144b.reader.u8(), s144b.reader.u8(), s144b.reader.u8(), s144b.reader.u8()]).toEqual([0, 5, 6, 10, 97]);
    expect(s144b.reader.u8()).toBe(2);
    expect(s144b.reader.u8()).toBe(1);
    expect(s144b.reader.u32()).toBe(500);
    expect(s144b.reader.remaining).toBe(0);

    // 2) CS 117 (all variants), CS 118 (subCmd 1..4, 6), CS 120 (subType 0..4) MUST NOT emit SC 180;
    //    only CS 138 emits SC 180 (verified by sentinel CS 138 arriving FIRST with exact id 777!)
    const c117_0 = PacketWriter.withOpcode(117, 2); c117_0.u16(100); c117_0.u16(0); c117_0.str("hi");
    const c117_2 = PacketWriter.withOpcode(117, 2); c117_2.u16(101); c117_2.u16(2); c117_2.u32(9); c117_2.u16(6); c117_2.u16(1); c117_2.u16(2);
    const c117_9 = PacketWriter.withOpcode(117, 2); c117_9.u16(102); c117_9.u16(9); c117_9.u16(3); c117_9.u16(4);
    const c117_11 = PacketWriter.withOpcode(117, 2); c117_11.u16(103); c117_11.u16(11); c117_11.u8(0); c117_11.u8(5);
    const c118_3 = PacketWriter.withOpcode(118, 2); c118_3.u16(104); c118_3.u8(3); c118_3.u8(0x21); c118_3.u8(1); c118_3.u8(2); c118_3.u8(0); c118_3.u16(2000); c118_3.u8(5); c118_3.u8(6);
    const c118_6 = PacketWriter.withOpcode(118, 2); c118_6.u16(105); c118_6.u8(6); c118_6.u8(1); c118_6.u8(7); c118_6.u8(8);
    const c120_3 = PacketWriter.withOpcode(120, 2); c120_3.u16(3); c120_3.u16(106); c120_3.u32(42); c120_3.u16(2); c120_3.u16(3);
    const c138 = PacketWriter.withOpcode(138, 2); c138.u16(777); c138.u32(0xdead);
    for (const pkt of [c117_0, c117_2, c117_9, c117_11, c118_3, c118_6, c120_3, c138]) {
      s1Login.chClient.send(pkt);
    }
    const only180 = await s2Login.chClient.waitOpcode(180);
    expect(only180.reader.u16()).toBe(777); // proves none of CS 117/118/120 emitted SC 180!
    expect(only180.reader.u32()).toBe(0xdead);

    // 3) Match finish + CS 146(u8 1): MUST return SC 156 and NEVER echo SC 185 (infinite loop fix!)
    const kill = PacketWriter.withOpcode(113, 2);
    kill.u8((4 << 4) | 1); kill.u16(40); kill.u16(40); kill.u8(0); kill.u8(0);
    s1Login.chClient.send(kill);
    await s1Login.chClient.waitOpcode(151);
    await s2Login.chClient.waitOpcode(151);

    // Verify one-shot return timer was armed in GameRoom and gets cleared on CS 146 completion
    const roomObj = srv.world.getRoom(1, rid)!;
    expect(roomObj.matchReturnTimer).toBeDefined();

    const a1 = PacketWriter.withOpcode(146, 2); a1.u8(1);
    const a2 = PacketWriter.withOpcode(146, 2); a2.u8(1);
    s1Login.chClient.send(a1);
    s2Login.chClient.send(a2);
    const got156a = await s1Login.chClient.waitOpcode(156);
    expect(got156a.reader.u8()).toBe(0);
    await s2Login.chClient.waitOpcode(156);
    expect(roomObj.matchReturnTimer).toBeUndefined();
    expect(roomObj.isPlaying).toBe(false);

    // Confirm NO SC 185 was echoed into either client's queue (even after sending duplicate late CS 146!)
    s1Login.chClient.send(PacketWriter.withOpcode(146, 2));
    let saw185 = false;
    try {
      await s1Login.chClient.waitOpcode(185, 60);
      saw185 = true;
    } catch {
      saw185 = false;
    }
    expect(saw185).toBe(false);

    s1Login.chClient.close();
    s2Login.chClient.close();
  });

  test("32. Phase 16 audit: S->C 4 guildState/guildGrade, 6 guild opcode fixes, CS 339 grade map, SC 169 mode=2, SC 171 13B & mid-match disconnect settle", async () => {
    const fetchSc4Guild = async (username: string, password: string) => {
      const lc = await TestClient.open(srv.ports.loginTcp);
      const sync = PacketWriter.withOpcode(0, 2);
      sync.u32(0); sync.u32(0); sync.u32(0); sync.u32(0);
      lc.send(sync);
      await lc.nextPacket(); await lc.nextPacket(); await lc.nextPacket(); await lc.nextPacket();
      const auth = PacketWriter.withOpcode(2, 2);
      auth.u8(1);
      auth.encStr(username, ENC_STR_KEY_USER);
      auth.encStr(password, ENC_STR_KEY_PASS);
      auth.raw(new Uint8Array(16));
      auth.u32(0);
      auth.u32(ipv4ToHostU32("127.0.0.1"));
      lc.send(auth);
      const p4 = await lc.waitOpcode(4);
      const [me] = parseSc4LoginOk(p4.reader);
      lc.close();
      return me!;
    };

    // 1) Create guild (CS 342 -> SC 296), then verify S->C 4 before/after guild via clean relogin
    const pre1 = await fetchSc4Guild("p16gm", "pass1234");
    expect(pre1.guildState).toBe(0);
    expect(pre1.guildGrade).toBe(0);

    let g1 = await loginAndEnterChannel(srv, "p16gm", "pass1234", 1);
    let g2 = await loginAndEnterChannel(srv, "p16mem", "pass1234", 1);

    const mk = PacketWriter.withOpcode(342, 2);
    mk.str("p16gm"); mk.str("十六公會"); mk.str("簡介16"); mk.str("公告16"); mk.str("P16"); mk.u32(0);
    g1.chClient.send(mk);
    const p296 = await g1.chClient.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    expect(p296.reader.str()).toBe("十六公會");
    const gid = p296.reader.u32();

    // Master relogin S->C 4: f14a guildState MUST be 2 (member), f14b guildGrade MUST be 3 (master)!
    g1.chClient.close();
    const masterSc4 = await fetchSc4Guild("p16gm", "pass1234");
    expect(masterSc4.guildId).toBe(gid);
    expect(masterSc4.guildState).toBe(2);
    expect(masterSc4.guildGrade).toBe(3);
    g1 = await loginAndEnterChannel(srv, "p16gm", "pass1234", 1);

    // 2) Raise min_level via CS 352 -> SC 312(ok=1, joinMode=1, minLevel=99)
    const setHi = PacketWriter.withOpcode(352, 2);
    setHi.u32(gid); setHi.u8(1); setHi.str("高門檻"); setHi.u32(99); setHi.str("限99");
    g1.chClient.send(setHi);
    const p312Hi = await g1.chClient.waitOpcode(312);
    expect(p312Hi.reader.u8()).toBe(1);
    expect(p312Hi.reader.u8()).toBe(1);
    expect(p312Hi.reader.u32()).toBe(99);
    expect(p312Hi.reader.remaining).toBe(0);

    // Apply below min_level -> CS 340 -> SC 298 code=4 (CannotJoinLevellimit)
    const apFail = PacketWriter.withOpcode(340, 2);
    apFail.str("p16mem"); apFail.u32(gid);
    g2.chClient.send(apFail);
    const p298LvLim = await g2.chClient.waitOpcode(298);
    expect(p298LvLim.reader.u8()).toBe(4);
    expect(p298LvLim.reader.u8()).toBe(0);
    expect(p298LvLim.reader.str()).toBe("十六公會");
    expect(p298LvLim.reader.remaining).toBe(0);

    // Lower min_level back to 1 -> CS 340 apply -> SC 298 code=2 (GuildWaitRequest)
    const setLo = PacketWriter.withOpcode(352, 2);
    setLo.u32(gid); setLo.u8(0); setLo.str("歡迎"); setLo.u32(1); setLo.str("公會公告");
    g1.chClient.send(setLo);
    await g1.chClient.waitOpcode(312);

    const apOk = PacketWriter.withOpcode(340, 2);
    apOk.str("p16mem"); apOk.u32(gid);
    g2.chClient.send(apOk);
    const p298Wait = await g2.chClient.waitOpcode(298);
    expect(p298Wait.reader.u8()).toBe(2);
    expect(p298Wait.reader.u8()).toBe(0);
    expect(p298Wait.reader.str()).toBe("十六公會");
    expect(p298Wait.reader.remaining).toBe(0);

    // Pending applicant relogin S->C 4: f14a guildState MUST be 1 (pending wait), f14b=0!
    g2.chClient.close();
    const waitSc4 = await fetchSc4Guild("p16mem", "pass1234");
    expect(waitSc4.guildId).toBe(0);
    expect(waitSc4.guildState).toBe(1);
    expect(waitSc4.guildGrade).toBe(0);
    g2 = await loginAndEnterChannel(srv, "p16mem", "pass1234", 1);

    // CS 353 (MPGuildWaitMessage) -> SC 310 returns the pending guild summary
    const wq = PacketWriter.withOpcode(353, 2);
    wq.str("p16mem"); wq.str("");
    g2.chClient.send(wq);
    const p310Wait = await g2.chClient.waitOpcode(310);
    expect(p310Wait.reader.str()).toBe("十六公會");
    expect(p310Wait.reader.str()).toBe("p16gm");
    expect(p310Wait.reader.u32()).toBe(gid);
    expect(p310Wait.reader.remaining).toBe(0);

    // CS 355 (WannaCancelGuildJoinWait) -> SC 313(u8 1), second cancel -> SC 313(u8 0)
    const cancel1 = PacketWriter.withOpcode(355, 2);
    cancel1.str("p16mem");
    g2.chClient.send(cancel1);
    const p313a = await g2.chClient.waitOpcode(313);
    expect(p313a.reader.u8()).toBe(1);
    expect(p313a.reader.remaining).toBe(0);

    const cancel2 = PacketWriter.withOpcode(355, 2);
    cancel2.str("p16mem");
    g2.chClient.send(cancel2);
    expect((await g2.chClient.waitOpcode(313)).reader.u8()).toBe(0);

    g2.chClient.close();
    expect((await fetchSc4Guild("p16mem", "pass1234")).guildState).toBe(0);
    g2 = await loginAndEnterChannel(srv, "p16mem", "pass1234", 1);

    // Re-apply + approve -> S->C 4 member has guildState=2, guildGrade=0 (regular member)
    const ap2 = PacketWriter.withOpcode(340, 2);
    ap2.str("p16mem"); ap2.u32(gid);
    g2.chClient.send(ap2);
    expect((await g2.chClient.waitOpcode(298)).reader.u8()).toBe(2);

    const appr = PacketWriter.withOpcode(339, 2);
    appr.u8(0); appr.u32(gid); appr.u16(1); appr.str("p16mem");
    g1.chClient.send(appr);
    expect((await g1.chClient.waitOpcode(300)).reader.u8()).toBe(1);
    const p298Joined = await g2.chClient.waitOpcode(298);
    expect(p298Joined.reader.u8()).toBe(1);
    expect(p298Joined.reader.u8()).toBe(0);
    expect(p298Joined.reader.str()).toBe("十六公會");
    expect(p298Joined.reader.u32()).toBe(gid);
    p298Joined.reader.u32();
    expect(p298Joined.reader.remaining).toBe(0);

    g2.chClient.close();
    const memSc4 = await fetchSc4Guild("p16mem", "pass1234");
    expect(memSc4.guildState).toBe(2);
    expect(memSc4.guildGrade).toBe(0);

    // 3) CS 339 action=2 dword_8C59D8 grade mapping: 1=officer(db 3), 2=submaster(db 2), 3=transfer master(db 1)!
    const setOfficer = PacketWriter.withOpcode(339, 2);
    setOfficer.u8(2); setOfficer.u32(gid); setOfficer.str("p16mem"); setOfficer.u16(1);
    g1.chClient.send(setOfficer);
    await g1.chClient.waitOpcode(300);
    expect(srv.db.getCharacterByNickname("p16mem")!.guild_grade).toBe(3);
    expect((await fetchSc4Guild("p16mem", "pass1234")).guildGrade).toBe(1);

    g2 = await loginAndEnterChannel(srv, "p16mem", "pass1234", 1);
    const xfer = PacketWriter.withOpcode(339, 2);
    xfer.u8(2); xfer.u32(gid); xfer.str("p16mem"); xfer.u16(3);
    g1.chClient.send(xfer);
    await g1.chClient.waitOpcode(300);
    expect(srv.db.getCharacterByNickname("p16mem")!.guild_grade).toBe(1);
    expect(srv.db.getCharacterByNickname("p16gm")!.guild_grade).toBe(2);
    expect(srv.db.getGuildById(gid)!.master_name).toBe("p16mem");

    // 4) CS 338 notice post -> SC 309(action=2, ok=1) -> CS 348 -> SC 305 notice list
    const nPost = PacketWriter.withOpcode(338, 2);
    nPost.u8(2); nPost.u32(gid); nPost.str("重要公告"); nPost.str("測試內文16");
    g2.chClient.send(nPost);
    const p309n = await g2.chClient.waitOpcode(309);
    expect(p309n.reader.u8()).toBe(2);
    expect(p309n.reader.u8()).toBe(1);

    const nList = PacketWriter.withOpcode(348, 2);
    nList.str("p16mem"); nList.u32(gid);
    g2.chClient.send(nList);
    const p305n = await g2.chClient.waitOpcode(305);
    expect(p305n.reader.u16()).toBe(1);
    p305n.reader.u32();
    expect(p305n.reader.str()).toBe("重要公告");
    expect(p305n.reader.str()).toBe("測試內文16");
    expect(p305n.reader.str()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(p305n.reader.remaining).toBe(0);

    // 5) Old master quits via CS 341 -> SC 299(u32 1); new master disbands via CS 341 -> SC 299(u32 1)
    const q1 = PacketWriter.withOpcode(341, 2); q1.str("p16gm"); q1.u32(gid);
    g1.chClient.send(q1);
    expect((await g1.chClient.waitOpcode(299)).reader.u32()).toBe(1);

    const q2 = PacketWriter.withOpcode(341, 2); q2.str("p16mem"); q2.u32(gid);
    g2.chClient.send(q2);
    expect((await g2.chClient.waitOpcode(299)).reader.u32()).toBe(1);
    expect(srv.db.getGuildById(gid)).toBeNull();

    g1.chClient.close();
    expect((await fetchSc4Guild("p16gm", "pass1234")).guildState).toBe(0);
    g1 = await loginAndEnterChannel(srv, "p16gm", "pass1234", 1);

    // 6) SC 169 mode=2 (sub_51A83A: +u16, +u8 = 10 B), SC 171 (13 B), & mid-match disconnect auto-settle (SC 151)
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("P16房"); cr.str(""); cr.u8(0); cr.u8(0); cr.u16(0); cr.u32(1);
    g1.chClient.send(cr);
    const p82 = await g1.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0);
    const rid = p82.reader.u16();
    const rkey = p82.reader.u32();

    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(rid); jn.u32(rkey); jn.u8(0); jn.u8(1); jn.u8(0);
    g2.chClient.send(jn);
    expect((await g2.chClient.waitOpcode(83)).reader.u8()).toBe(0);

    const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(1);
    g2.chClient.send(rdy);
    await g1.chClient.waitOpcode(105);

    g1.chClient.send(PacketWriter.withOpcode(93, 2));
    await g1.chClient.waitOpcode(115);
    await g2.chClient.waitOpcode(115);

    g1.chClient.send(PacketWriter.withOpcode(130, 2));
    g2.chClient.send(PacketWriter.withOpcode(130, 2));
    await g1.chClient.waitOpcode(137);
    await g2.chClient.waitOpcode(137);

    // SC 169 mode=0 (7B) and mode=2 (10B: u8 mode, u32 roundId, u16 stageVal, u16, u8)
    const m0 = PacketWriter.withOpcode(128, 2); m0.u8(0);
    g1.chClient.send(m0);
    const s169m0 = await g2.chClient.waitOpcode(169);
    expect(s169m0.reader.u8()).toBe(0);
    s169m0.reader.u32();
    expect(s169m0.reader.u16()).toBe(0);
    expect(s169m0.reader.remaining).toBe(0);

    const m2 = PacketWriter.withOpcode(128, 2); m2.u8(2);
    g1.chClient.send(m2);
    const s169m2 = await g2.chClient.waitOpcode(169);
    expect(s169m2.reader.u8()).toBe(2);
    s169m2.reader.u32();
    expect(s169m2.reader.u16()).toBe(2);
    expect(s169m2.reader.u16()).toBe(0);
    expect(s169m2.reader.u8()).toBe(0);
    expect(s169m2.reader.remaining).toBe(0);

    // SC 171 exact 13B even in 2-player match
    const wv = PacketWriter.withOpcode(131, 2); wv.u8(1);
    g1.chClient.send(wv);
    const s171 = await g2.chClient.waitOpcode(171);
    s171.reader.u32(); s171.reader.u32(); s171.reader.u32();
    expect(s171.reader.u8()).toBe(0);
    expect(s171.reader.remaining).toBe(0);

    // Mid-match disconnect of g2 MUST auto-settle match for surviving g1 (SC 104 + SC 151!)
    const winsBefore = srv.db.getCharacterByNickname("p16gm")!.wins;
    g2.chClient.close();
    await g1.chClient.waitOpcode(104);
    await g1.chClient.waitOpcode(151);
    expect(srv.db.getCharacterByNickname("p16gm")!.wins).toBe(winsBefore + 1);

    g1.chClient.close();
  });

  test("33. Phase 17 audit: Couple SC 252/253/254 layouts & sub_63ECE0 error codes, CS 70 -> SC 76(5/8) native errors, SC 73 4-tier guild grade strings", async () => {
    const a = await loginAndEnterChannel(srv, "p17cpA", "pw", 1);
    const b = await loginAndEnterChannel(srv, "p17cpB", "pw", 1);
    const c = await loginAndEnterChannel(srv, "p17cpC", "pw", 2); // different channel
    const d = await loginAndEnterChannel(srv, "p17cpD", "pw", 1);

    const sendProp = (cli: TestClient, target: string, msg = "hi", ring?: number) => {
      const w = PacketWriter.withOpcode(307, 2);
      w.u8(0);
      w.str(target);
      w.str(msg);
      if (ring !== undefined) w.u8(ring);
      cli.send(w);
    };

    // 1) SC 253 error codes (sub_63FC3C + sub_63ECE0): u8 playerIdx, u8 code, str targetName
    // code 4 = InvalidID (unknown nickname)
    sendProp(a.chClient, "noSuchP17User");
    const e4 = await a.chClient.waitOpcode(253);
    expect(e4.reader.u8()).toBe(0);
    expect(e4.reader.u8()).toBe(4);
    expect(e4.reader.str()).toBe("noSuchP17User");
    expect(e4.reader.remaining).toBe(0);

    // code 5 = CanNotProposeSelf
    sendProp(a.chClient, "p17cpA");
    const e5 = await a.chClient.waitOpcode(253);
    expect(e5.reader.u8()).toBe(0);
    expect(e5.reader.u8()).toBe(5);
    expect(e5.reader.str()).toBe("p17cpA");
    expect(e5.reader.remaining).toBe(0);

    // code 6 = NotSameChennel (cross-channel)
    sendProp(a.chClient, "p17cpC");
    const e6ch = await a.chClient.waitOpcode(253);
    expect(e6ch.reader.u8()).toBe(0);
    expect(e6ch.reader.u8()).toBe(6);
    expect(e6ch.reader.str()).toBe("p17cpC");
    expect(e6ch.reader.remaining).toBe(0);

    // code 6 = NotSameChennel (offline existing user)
    c.chClient.close();
    await new Promise((r) => setTimeout(r, 40));
    sendProp(a.chClient, "p17cpC");
    const e6off = await a.chClient.waitOpcode(253);
    expect(e6off.reader.u8()).toBe(0);
    expect(e6off.reader.u8()).toBe(6);
    expect(e6off.reader.str()).toBe("p17cpC");
    expect(e6off.reader.remaining).toBe(0);

    // code 12 = CannotProposeToSquareUser (target online in Square)
    const sqD = await TestClient.open(srv.ports.squareTcp);
    const sqAuth = PacketWriter.withOpcode(6, 2);
    sqAuth.u8(1);
    sqAuth.str("p17cpD");
    sqAuth.u32(d.authKey);
    sqD.send(sqAuth);
    await sqD.waitOpcode(327);
    sendProp(a.chClient, "p17cpD");
    const e12 = await a.chClient.waitOpcode(253);
    expect(e12.reader.u8()).toBe(0);
    expect(e12.reader.u8()).toBe(12);
    expect(e12.reader.str()).toBe("p17cpD");
    expect(e12.reader.remaining).toBe(0);

    // Bonus: CS 68 (/find) -> SC 74 reports state=10 (square) when target has active square session!
    const fSq = PacketWriter.withOpcode(68, 2);
    fSq.str("p17cpD");
    a.chClient.send(fSq);
    const p74Sq = await a.chClient.waitOpcode(74);
    expect(p74Sq.reader.u8()).toBe(1); // found
    expect(p74Sq.reader.str()).toBe("p17cpD");
    expect(p74Sq.reader.u8()).toBe(10); // 10 = square (was dead code due to findOnlineByCharId fallback!)

    sqD.close();
    await new Promise((r) => setTimeout(r, 40));

    // 2) Reject path: CS 307 -> SC 253(0, 2, target) + SC 251 -> CS 308(0, 0) -> SC 252(0, 15, target, "") NO trailing u8!
    sendProp(a.chClient, "p17cpB", "will you?", 4);
    const pend1 = await a.chClient.waitOpcode(253);
    expect(pend1.reader.u8()).toBe(0);
    expect(pend1.reader.u8()).toBe(2);
    expect(pend1.reader.str()).toBe("p17cpB");
    expect(pend1.reader.remaining).toBe(0);
    const ask1 = await b.chClient.waitOpcode(251);
    expect(ask1.reader.u8()).toBe(0);
    expect(ask1.reader.str()).toBe("p17cpA");
    expect(ask1.reader.str()).toBe("will you?");
    expect(ask1.reader.u8()).toBe(4);
    expect(ask1.reader.remaining).toBe(0);

    const rej = PacketWriter.withOpcode(308, 2);
    rej.u8(0);
    rej.u8(0); // reject
    b.chClient.send(rej);
    const resRej = await a.chClient.waitOpcode(252);
    expect(resRej.reader.u8()).toBe(0); // playerIdx FIRST
    expect(resRej.reader.u8()).toBe(15); // 15 = ProposeRejected
    expect(resRej.reader.str()).toBe("p17cpB");
    expect(resRej.reader.str()).toBe("");
    expect(resRej.reader.remaining).toBe(0); // NO trailing u8 when code != 13!

    // 3) Accept path with ring clamping (99 -> 6): SC 252(pIdx, 13, OTHER_partnerNick, "", 6)
    sendProp(a.chClient, "p17cpB", "ring6", 99);
    await a.chClient.waitOpcode(253);
    const ask2 = await b.chClient.waitOpcode(251);
    expect(ask2.reader.u8()).toBe(0);
    expect(ask2.reader.str()).toBe("p17cpA");
    expect(ask2.reader.str()).toBe("ring6");
    expect(ask2.reader.u8()).toBe(6); // clamped to 1..6

    const acc = PacketWriter.withOpcode(308, 2);
    acc.u8(0);
    acc.u8(1); // accept
    b.chClient.send(acc);
    const okA = await a.chClient.waitOpcode(252);
    expect(okA.reader.u8()).toBe(0);
    expect(okA.reader.u8()).toBe(13); // 13 = CoupleSuccess
    expect(okA.reader.str()).toBe("p17cpB"); // A sees B
    expect(okA.reader.str()).toBe(""); // partnerAltId empty (TW_FLAG 1 fallback)
    expect(okA.reader.u8()).toBe(6);
    expect(okA.reader.remaining).toBe(0);

    const okB = await b.chClient.waitOpcode(252);
    expect(okB.reader.u8()).toBe(0);
    expect(okB.reader.u8()).toBe(13);
    expect(okB.reader.str()).toBe("p17cpA"); // B sees A
    expect(okB.reader.str()).toBe("");
    expect(okB.reader.u8()).toBe(6);
    expect(okB.reader.remaining).toBe(0);

    // code 10 = CanNotCoupleCouple (proposer already coupled)
    sendProp(a.chClient, "p17cpD");
    const e10 = await a.chClient.waitOpcode(253);
    expect(e10.reader.u8()).toBe(0);
    expect(e10.reader.u8()).toBe(10);
    expect(e10.reader.str()).toBe("p17cpD");
    expect(e10.reader.remaining).toBe(0);

    // code 7 = AlreadyCouple (target already coupled)
    sendProp(d.chClient, "p17cpB");
    const e7 = await d.chClient.waitOpcode(253);
    expect(e7.reader.u8()).toBe(0);
    expect(e7.reader.u8()).toBe(7);
    expect(e7.reader.str()).toBe("p17cpB");
    expect(e7.reader.remaining).toBe(0);

    // 4) Break couple -> SC 254(playerIdx) to both; second break when uncoupled emits NO SC 254(1)!
    const brk1 = PacketWriter.withOpcode(309, 2);
    brk1.u8(0);
    a.chClient.send(brk1);
    const b254A = await a.chClient.waitOpcode(254);
    expect(b254A.reader.u8()).toBe(0);
    expect(b254A.reader.remaining).toBe(0);
    const b254B = await b.chClient.waitOpcode(254);
    expect(b254B.reader.u8()).toBe(0);
    expect(b254B.reader.remaining).toBe(0);

    const brk2 = PacketWriter.withOpcode(309, 2);
    brk2.u8(0);
    a.chClient.send(brk2);
    // Barrier via CS 306 -> SC 250; verify no stray SC 254 arrived in between
    a.chClient.send(PacketWriter.withOpcode(306, 2));
    const seen: number[] = [];
    while (true) {
      const pkt = await a.chClient.nextPacket(2000);
      seen.push(pkt.opcode);
      if (pkt.opcode === 250) break;
    }
    expect(seen).not.toContain(254);

    // 5) CS 70 direct invite -> native SC 76(5, name) AskExNoUser & SC 76(8, name) AskExBusy
    const invMiss = PacketWriter.withOpcode(70, 2);
    invMiss.u8(0);
    invMiss.str("p17cpC"); // offline
    a.chClient.send(invMiss);
    const p76Miss = await a.chClient.waitOpcode(76);
    expect(p76Miss.reader.u8()).toBe(5); // AskExNoUser
    expect(p76Miss.reader.str()).toBe("p17cpC");
    expect(p76Miss.reader.remaining).toBe(0);

    // Put B + D into an active playing room so B is busy -> SC 76(8, "p17cpB")
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("p17busy");
    cr.str("");
    cr.u8(0);
    cr.u8(0);
    cr.u16(0);
    cr.u32(1);
    b.chClient.send(cr);
    const p82 = await b.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0);
    const rid = p82.reader.u16();
    const rkey = p82.reader.u32();
    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(rid);
    jn.u32(rkey);
    jn.u8(0);
    jn.u8(1);
    jn.u8(0);
    d.chClient.send(jn);
    await d.chClient.waitOpcode(83);
    const rdy = PacketWriter.withOpcode(85, 2);
    rdy.u8(0);
    d.chClient.send(rdy);
    await b.chClient.waitOpcode(105);
    b.chClient.send(PacketWriter.withOpcode(93, 2));
    await b.chClient.waitOpcode(115);

    const invBusy = PacketWriter.withOpcode(70, 2);
    invBusy.u8(0);
    invBusy.str("p17cpB");
    a.chClient.send(invBusy);
    const p76Busy = await a.chClient.waitOpcode(76);
    expect(p76Busy.reader.u8()).toBe(8); // AskExBusy
    expect(p76Busy.reader.str()).toBe("p17cpB");
    expect(p76Busy.reader.remaining).toBe(0);

    // 6) SC 73 (writeUserInfoResult) exposes all 4 guild grade strings (會長 / 副會長 / 幹部 / 成員)
    const chA = srv.db.getCharacterByNickname("p17cpA")!;
    const gRow = srv.db.createGuild(chA.id, "P17Gld", "intro", "notice", "P17")!;
    const expectGrade = async (dbGrade: number, title: string) => {
      srv.db.db.query("UPDATE characters SET guild_id = ?, guild_grade = ? WHERE id = ?").run(gRow.id, dbGrade, chA.id);
      const q = PacketWriter.withOpcode(66, 2);
      q.str("p17cpA");
      q.u8(1);
      a.chClient.send(q);
      const rr = (await a.chClient.waitOpcode(73)).reader;
      expect(rr.u32()).toBe(1); // found
      expect(rr.u32()).toBe(1); // isSelf
      expect(rr.u8()).toBe(0); // playerIdx
      expect(rr.str()).toBe("p17cpA");
      rr.u8(); // gender
      rr.str(); rr.str(); rr.u8();
      for (let i = 0; i < 6; i++) rr.u32(); // exp,wins,losses,level,draws,kills
      rr.u8(); rr.u32(); rr.str(); rr.u16(); rr.str(); // online/ch/room
      rr.u32(); rr.u32(); rr.u8();
      for (let i = 0; i < 7; i++) rr.u32();
      for (let i = 0; i < 10; i++) { rr.u32(); rr.u8(); rr.u32(); }
      rr.u32(); rr.u32();
      rr.str(); rr.u16(); rr.str(); rr.str(); rr.str();
      for (let i = 0; i < 4; i++) rr.u32();
      rr.u8();
      expect(rr.u32()).toBe(0); // uncoupled
      rr.u32(); rr.u32(); rr.u8();
      rr.str(); rr.u32();
      expect(rr.str()).toBe("P17Gld");
      expect(rr.str()).toBe(title);
      expect(rr.u32()).toBe(gRow.id);
      expect(rr.u32()).toBe(gRow.mark);
      expect(rr.remaining).toBe(0);
    };
    await expectGrade(1, "會長");
    await expectGrade(2, "副會長");
    await expectGrade(3, "幹部");
    await expectGrade(5, "成員");

    a.chClient.close();
    b.chClient.close();
    d.chClient.close();
  });

  test("34. Phase 18 audit: TW 8B CS 274 no-str delete, CS 277 0xFF unequip & itemId lookup, CS 286/279/377/383 itemId, Market SC 284/285/287/288 & partial CS 332, Guild invite SC 315(2) in Square", async () => {
    const u1 = await loginAndEnterChannel(srv, "p18u1", "pw", 1);
    const u2 = await loginAndEnterChannel(srv, "p18u2", "pw", 1);
    const ch1 = srv.db.getCharacterByNickname("p18u1")!;
    const ch2 = srv.db.getCharacterByNickname("p18u2")!;
    srv.db.adjustLucci(ch2.id, 50000);

    // 1) TW v34 exact 8-byte CS 274 (HasFlag(21)==false: u32 itemId, u32 slotIdx — NO str!)
    //    Previously triggered RangeError: Packet underflow via r.str() on slotIdx!
    const itDel = srv.db.addInventoryItem(ch1.id, 4011, 1);
    const d8 = PacketWriter.withOpcode(274, 2);
    d8.u32(4011); // item_id from sub_6000F5 (*(entry+0))
    d8.u32(0x12340000); // slotIdx bytes whose lower u16 would explode r.str()!
    u1.chClient.send(d8);
    const r203 = await u1.chClient.waitOpcode(203);
    expect(r203.reader.u8()).toBe(2); // delete OK
    expect(r203.reader.u32()).toBe(4011); // item_id for sub_606E15
    expect(r203.reader.u32()).toBe(itDel.uid);
    expect(r203.reader.remaining).toBe(0);
    expect(srv.db.getInventoryItem(ch1.id, itDel.uid)).toBeNull();

    // 2) CS 277 saveMode=1 (shop exit + trailing u8 localCnt, u8 isShop), itemId lookup & 0xFF unequip
    const eqA = srv.db.addInventoryItem(ch1.id, 4012, 1);
    const eqB = srv.db.addInventoryItem(ch1.id, 4013, 1);
    const eqOn = PacketWriter.withOpcode(277, 2);
    eqOn.u8(1); // saveMode=1 (shop exit)
    eqOn.u8(0); // playerIdx
    eqOn.u16(2); // 2 dirty items
    eqOn.u8(3); eqOn.u32(4012); // equip by item_id into slot 3
    eqOn.u8(5); eqOn.u32(4013); // equip by item_id into slot 5
    eqOn.u8(1); eqOn.u8(1); // trailing localPlayerCnt, isShop
    u1.chClient.send(eqOn);
    await u1.chClient.waitOpcode(197);
    expect(srv.db.getInventoryItem(ch1.id, eqA.uid)!.equip_slot).toBe(3);
    expect(srv.db.getInventoryItem(ch1.id, eqB.uid)!.equip_slot).toBe(5);

    const eqOff = PacketWriter.withOpcode(277, 2);
    eqOff.u8(3); // saveMode=3 (MyPage close)
    eqOff.u8(0);
    eqOff.u16(1);
    eqOff.u8(0xff); eqOff.u32(4012); // 0xFF = CA.exe unequip sentinel!
    eqOff.u8(1); eqOff.u8(0);
    u1.chClient.send(eqOff);
    await u1.chClient.waitOpcode(197);
    expect(srv.db.getInventoryItem(ch1.id, eqA.uid)!.equip_slot).toBe(0xff); // unequipped sentinel (0 is valid slot 0!)
    expect(srv.db.getInventoryItem(ch1.id, eqB.uid)!.equip_slot).toBe(5); // untouched!

    // 3) CS 279 batch text update by item_id (sub_604DAE compares *(entry+0))
    const tx = PacketWriter.withOpcode(279, 2);
    tx.u8(0); tx.u8(1); tx.u32(4013); tx.str("HelloBNB");
    u1.chClient.send(tx);
    await u1.chClient.waitOpcode(196);
    expect(srv.db.getInventoryItem(ch1.id, eqB.uid)!.custom_text).toBe("HelloBNB");

    // 4) CS 286 resell by (item_id, slotIdx=0) -> SC 212(0, nick, itemId, uid, delta)
    const itSell = srv.db.addInventoryItem(ch1.id, 4014, 1);
    const rs = PacketWriter.withOpcode(286, 2);
    rs.u32(4014);
    rs.u32(0); // 0-based slot index from real CA.exe
    u1.chClient.send(rs);
    const r212 = await u1.chClient.waitOpcode(212);
    expect(r212.reader.u8()).toBe(0);
    expect(r212.reader.str()).toBe("p18u1");
    expect(r212.reader.u32()).toBe(4014); // item_id for sub_606E15
    expect(r212.reader.u32()).toBe(itSell.uid);
    expect(r212.reader.u32()).toBeGreaterThan(0);
    expect(r212.reader.remaining).toBe(0);

    // 5) CS 377 & CS 383 by item_id -> SC 353(0, itemId, 0) & SC 356(0, itemId, 0)
    const gc = PacketWriter.withOpcode(342, 2);
    gc.str("P18Gld"); gc.str("18"); gc.str("intro"); gc.str("notice"); gc.str(""); gc.u32(0);
    u1.chClient.send(gc);
    const p296 = await u1.chClient.waitOpcode(296);
    expect(p296.reader.u8()).toBe(1);
    const g18 = srv.db.getGuildById(srv.db.getCharacterById(ch1.id)!.guild_id)!;
    srv.db.addInventoryItem(ch1.id, 3002, 1);
    srv.db.addInventoryItem(ch1.id, 3004, 1);
    const m377 = PacketWriter.withOpcode(377, 2);
    m377.u32(3002); m377.u32(0x7788);
    u1.chClient.send(m377);
    const r353 = await u1.chClient.waitOpcode(353);
    expect(r353.reader.u8()).toBe(0);
    expect(r353.reader.u32()).toBe(3002);
    expect(r353.reader.u8()).toBe(0);
    expect(r353.reader.remaining).toBe(0);
    expect(srv.db.getGuildById(g18.id)!.mark).toBe(0x7788);

    const m383 = PacketWriter.withOpcode(383, 2);
    m383.u32(3004);
    u1.chClient.send(m383);
    const r356 = await u1.chClient.waitOpcode(356);
    expect(r356.reader.u8()).toBe(0);
    expect(r356.reader.u32()).toBe(3004);
    expect(r356.reader.u8()).toBe(0);
    expect(r356.reader.remaining).toBe(0);

    // 6) Market: CS 329 by item_id -> SC 284(0, itemId), CS 333 -> SC 288(0, itemId, newBuyerLucci, ole8),
    //    CS 332 partial withdraw -> SC 287(0, newPlayerLucci, remainMarketLucci) + SC 282(remain)
    srv.db.addInventoryItem(ch1.id, 2001, 1);
    const list1 = PacketWriter.withOpcode(329, 2);
    list1.u32(2001); list1.u32(1000);
    u1.chClient.send(list1);
    const r284 = await u1.chClient.waitOpcode(284);
    expect(r284.reader.u16()).toBe(0);
    expect(r284.reader.u32()).toBe(2001); // item_id, NOT listingId!
    expect(r284.reader.remaining).toBe(0);
    const lid1 = srv.db.getSellerActiveListingIds(ch1.id)[0]!;

    const buyBefore = srv.db.getCharacterById(ch2.id)!.lucci;
    const buyP = PacketWriter.withOpcode(333, 2);
    buyP.u32(lid1);
    u2.chClient.send(buyP);
    const r288 = await u2.chClient.waitOpcode(288);
    expect(r288.reader.u16()).toBe(0);
    expect(r288.reader.u32()).toBe(2001); // item_id for sub_61C8CF
    expect(r288.reader.u32()).toBe(buyBefore - 1000); // newBuyerLucci for sub_58441F
    r288.reader.raw(8);
    expect(r288.reader.remaining).toBe(0);

    // Withdraw 400 first, then remaining 600 via CS 332
    const wBefore = srv.db.getCharacterById(ch1.id)!.lucci;
    const wd1 = PacketWriter.withOpcode(332, 2);
    wd1.u8(0); wd1.u32(400);
    u1.chClient.send(wd1);
    const r287a = await u1.chClient.waitOpcode(287);
    expect(r287a.reader.u16()).toBe(0);
    expect(r287a.reader.u32()).toBe(wBefore + 400);
    expect(r287a.reader.u32()).toBe(600);
    expect(r287a.reader.remaining).toBe(0);
    const r282a = await u1.chClient.waitOpcode(282);
    expect(r282a.reader.u32()).toBe(600);

    const wd2 = PacketWriter.withOpcode(332, 2);
    wd2.u8(0); wd2.u32(600);
    u1.chClient.send(wd2);
    const r287b = await u1.chClient.waitOpcode(287);
    expect(r287b.reader.u16()).toBe(0);
    expect(r287b.reader.u32()).toBe(wBefore + 1000);
    expect(r287b.reader.u32()).toBe(0);
    expect(r287b.reader.remaining).toBe(0);

    // Cancel by item_id fallback -> SC 285(0, itemId)
    srv.db.addInventoryItem(ch1.id, 2002, 1);
    const list2 = PacketWriter.withOpcode(329, 2);
    list2.u32(2002); list2.u32(555);
    u1.chClient.send(list2);
    const r284b = await u1.chClient.waitOpcode(284);
    expect(r284b.reader.u16()).toBe(0);
    expect(r284b.reader.u32()).toBe(2002);
    const can2 = PacketWriter.withOpcode(330, 2);
    can2.u32(2002);
    u1.chClient.send(can2);
    const r285b = await u1.chClient.waitOpcode(285);
    expect(r285b.reader.u16()).toBe(0);
    expect(r285b.reader.u32()).toBe(2002);
    expect(r285b.reader.remaining).toBe(0);

    // 7) Guild invite while target is in Square -> SC 315(2, targetName) RefuseGuildInviteBySquare!
    //    (Previously unreachable dead code because findOnlineByNickname fell back to square!)
    const sq2 = await TestClient.open(srv.ports.squareTcp);
    const sa = PacketWriter.withOpcode(6, 2);
    sa.u8(1); sa.str("p18u2"); sa.u32(u2.authKey);
    sq2.send(sa);
    await sq2.waitOpcode(327);
    const ginv = PacketWriter.withOpcode(354, 2);
    ginv.str("p18u1"); ginv.str("p18u2"); ginv.u32(g18.id); ginv.u32(g18.mark);
    u1.chClient.send(ginv);
    const r315 = await u1.chClient.waitOpcode(315);
    expect(r315.reader.u8()).toBe(2); // RefuseGuildInviteBySquare
    expect(r315.reader.str()).toBe("p18u2");
    expect(r315.reader.remaining).toBe(0);

    // Also verify CS 70 direct invite does NOT fall back to Square when target left Channel
    u2.chClient.close();
    await new Promise((res) => setTimeout(res, 25));
    const ask70 = PacketWriter.withOpcode(70, 2);
    ask70.u8(0); ask70.str("p18u2");
    u1.chClient.send(ask70);
    const r76 = await u1.chClient.waitOpcode(76);
    expect(r76.reader.u8()).toBe(5); // AskExNoUser (not leaked to Square socket!)
    expect(r76.reader.str()).toBe("p18u2");

    sq2.close();
    u1.chClient.close();
  });

  test("35. Phase 19 audit: SC 196 InventoryItem (0xFF unequipped + remainHours not uid), SC 64 display name & minLevel=0, Market sub_5DFE6D neg i16 errors + SC 290 live sold push + SC 291 no DB ids, /notice SC 21 type=0, empty memo SC 242(13)", async () => {
    const s1 = await loginAndEnterChannel(srv, "p19s1", "pw", 1);
    const s2 = await loginAndEnterChannel(srv, "p19s2", "pw", 1);
    const c1 = srv.db.getCharacterByNickname("p19s1")!;
    const c2 = srv.db.getCharacterByNickname("p19s2")!;

    // 1) SC 196 writeInventoryItem (sub_6190FB):
    //    - unequipped row (DB equip_slot=0) encodes wire 0xFF (-1, sub_6082BE L459868!)
    //    - equipped row (DB equip_slot=4) encodes wire 4
    //    - permanent row (expire_ms=0) encodes remainHours=0 (NOT DB uid!)
    //    - timed row (+48h) encodes remainHours ~ 48 (47..49)
    const permIt = srv.db.addInventoryItem(c1.id, 2001, 1);
    const timedIt = srv.db.addInventoryItem(c1.id, 4022, 1, Date.now() + 48 * 3_600_000); // +48h
    srv.db.updateInventoryEquip(c1.id, timedIt.uid, 4);
    const trig = PacketWriter.withOpcode(279, 2);
    trig.u8(0); trig.u8(1); trig.u32(permIt.item_id); trig.str("perm");
    s1.chClient.send(trig);
    const p196 = await s1.chClient.waitOpcode(196);
    expect(p196.reader.u8()).toBe(1);
    const cnt = p196.reader.u32();
    const parsed = new Map<number, { slot: number; qty: number; txt: string; hours: number; flags: number }>();
    for (let i = 0; i < cnt; i++) {
      const itemId = p196.reader.u32();
      const slot = p196.reader.u8();
      const qty = p196.reader.u32();
      const txt = p196.reader.str();
      p196.reader.raw(8); // oleDate
      const hours = p196.reader.u32();
      const flags = p196.reader.u8();
      parsed.set(itemId, { slot, qty, txt, hours, flags });
    }
    expect(p196.reader.remaining).toBe(0);
    expect(parsed.get(2001)!.slot).toBe(0xff); // unequipped sentinel -1
    expect(parsed.get(2001)!.hours).toBe(0); // permanent (NOT permIt.uid!)
    expect(parsed.get(4022)!.slot).toBe(4); // equipped slot preserved
    expect(parsed.get(4022)!.hours).toBeGreaterThanOrEqual(47);
    expect(parsed.get(4022)!.hours).toBeLessThanOrEqual(49);

    // 2) SC 64 encodeItemCatalogStream (sub_61C007): +92 is item display name, +116 minLevel=0
    const { decodeSmartStream, SmartStreamReader } = await import("../src/codec/smartStream.ts");
    const sr = new SmartStreamReader(decodeSmartStream(srv.world.itemCatalogStream.encoded).raw);
    const catCnt = sr.u16();
    expect(catCnt).toBeGreaterThan(0);
    const firstId = sr.u32();
    sr.u8(); // category
    const resKey = sr.str(); // +32
    sr.u32(); sr.u32(); sr.u32();
    const dispName = sr.str(); // +92 display name (NOT multi-sentence description!)
    const minLevel = sr.u16(); // +116 minLevel (must be 0, NOT it.days!)
    expect(firstId).toBeGreaterThan(0);
    expect(resKey).toMatch(/^[A-Za-z0-9_/]+$/); // +32 ASCII Fx.idx resource key (e.g. "Item/Niddle")
    expect(dispName.length).toBeGreaterThan(0); // +92 CP950 display name
    expect(minLevel).toBe(0);

    // 3) Connect s1 & s2 to Shop TCP (:3841) and test Market negative i16 sub_5DFE6D error codes,
    //    SC 291 clean count=0 (no DB listing IDs), and live SC 290 UMItemSold1 seller push!
    const openShop = async (nick: string, key: number) => {
      const cli = await TestClient.open(srv.ports.shopTcp);
      const a = PacketWriter.withOpcode(37, 2);
      a.u8(2); a.u8(1); a.str(nick); a.u32(key); a.u8(0);
      a.u32(srv.world.itemCatalogStream.streamHash);
      cli.send(a);
      await cli.waitOpcode(16);
      return cli;
    };
    const sh1 = await openShop("p19s1", s1.authKey);
    const sh2 = await openShop("p19s2", s2.authKey);

    // CS 329 invalid price=0 -> SC 284(-10 = 0xFFF6 UMErrInvalidPrice)
    const badPrice = PacketWriter.withOpcode(329, 2);
    badPrice.u32(2001); badPrice.u32(0);
    sh1.send(badPrice);
    const e284a = await sh1.waitOpcode(284);
    expect((e284a.reader.u16() << 16) >> 16).toBe(-10);

    // CS 329 missing item -> SC 284(-14 = 0xFFF2 UMErrInvalidItem)
    const badItem = PacketWriter.withOpcode(329, 2);
    badItem.u32(999999); badItem.u32(500);
    sh1.send(badItem);
    const e284b = await sh1.waitOpcode(284);
    expect((e284b.reader.u16() << 16) >> 16).toBe(-14);

    // CS 330 cancel nonexistent -> SC 285(-21 = 0xFFEB UMErrInvalidSellingItem)
    const badCan = PacketWriter.withOpcode(330, 2);
    badCan.u32(999999);
    sh1.send(badCan);
    const e285 = await sh1.waitOpcode(285);
    expect((e285.reader.u16() << 16) >> 16).toBe(-21);

    // CS 332 withdraw with 0 claimable -> SC 287(-32 = 0xFFE0 UMErrInsufficientLucci)
    const badWd = PacketWriter.withOpcode(332, 2);
    badWd.u8(0); badWd.u32(100);
    sh1.send(badWd);
    const e287 = await sh1.waitOpcode(287);
    expect((e287.reader.u16() << 16) >> 16).toBe(-32);

    // Valid listing for 800000 Lucci (more than s2 wallet)
    const goodList = PacketWriter.withOpcode(329, 2);
    goodList.u32(2001); goodList.u32(800000);
    sh1.send(goodList);
    const ok284 = await sh1.waitOpcode(284);
    expect(ok284.reader.u16()).toBe(0);
    const lid = srv.db.getSellerActiveListingIds(c1.id)[0]!;

    // Re-enter Market (CS 327) while seller HAS an active listing -> SC 291 MUST be 0 (never DB listing ID!)
    sh1.send(PacketWriter.withOpcode(327, 2));
    const p291 = await sh1.waitOpcode(291);
    expect(p291.reader.u32()).toBe(0);
    expect(p291.reader.remaining).toBe(0);

    // Self-buy -> SC 288(-41 UMErrInvalidSeller)
    const selfBuy = PacketWriter.withOpcode(333, 2);
    selfBuy.u32(lid);
    sh1.send(selfBuy);
    const e288a = await sh1.waitOpcode(288);
    expect((e288a.reader.u16() << 16) >> 16).toBe(-41);

    // Insufficient Lucci -> SC 288(-43 UMErrNotEnoughLucci)
    const poorBuy = PacketWriter.withOpcode(333, 2);
    poorBuy.u32(lid);
    sh2.send(poorBuy);
    const e288b = await sh2.waitOpcode(288);
    expect((e288b.reader.u16() << 16) >> 16).toBe(-43);

    // Fund buyer & purchase -> live SC 290 (sub_589F59 UMItemSold1) pushed to seller's Shop socket!
    srv.db.adjustLucci(c2.id, 1_000_000);
    const realBuy = PacketWriter.withOpcode(333, 2);
    realBuy.u32(lid);
    sh2.send(realBuy);
    const ok288 = await sh2.waitOpcode(288);
    expect(ok288.reader.u16()).toBe(0);
    expect(ok288.reader.u32()).toBe(2001);

    const p290 = await sh1.waitOpcode(290);
    expect(p290.reader.str()).toBe("p19s1");
    expect(p290.reader.u32()).toBe(1);
    expect(p290.reader.u32()).toBe(2001);
    expect(p290.reader.u32()).toBe(800000);
    expect(p290.reader.remaining).toBe(0);

    // Buying already-sold listing -> SC 288(-45 UMErrAlreadySoldOut)
    const dupBuy = PacketWriter.withOpcode(333, 2);
    dupBuy.u32(lid);
    sh2.send(dupBuy);
    const e288c = await sh2.waitOpcode(288);
    expect((e288c.reader.u16() << 16) >> 16).toBe(-45);

    // 4) GM /notice (CS 364: str cmd, str args; requires is_gm=1) emits SC 21 with noticeType=0 (NOT 1 which expects u32 mins!)
    srv.db.setAccountGm(srv.db.findAccountByUsername("p19s1")!.id, true);
    const notice = PacketWriter.withOpcode(364, 2);
    notice.str("/notice");
    notice.str("伺服器維護測試");
    s1.chClient.send(notice);
    const p21 = await s2.chClient.waitOpcode(21);
    expect(p21.reader.u8()).toBe(0);
    expect(p21.reader.str()).toBe("[公告] 伺服器維護測試");
    expect(p21.reader.remaining).toBe(0);

    // 5) Empty memo (CS 300) -> SC 242(13 = WrongLengthSMS)
    const emptyMemo = PacketWriter.withOpcode(300, 2);
    emptyMemo.str("p19s1"); emptyMemo.str("p19s2"); emptyMemo.str("");
    s1.chClient.send(emptyMemo);
    const p242 = await s1.chClient.waitOpcode(242);
    expect(p242.reader.u8()).toBe(13);

    sh1.close();
    sh2.close();
    s1.chClient.close();
    s2.chClient.close();
  });

  test("36. Phase 20: real fxstock.ini SC 65 shelf + sub_60C05D 21-field semantics, SC 64 tab attrs, TW SC 205 sub_588A62 codes, CS 100 item_id trade, guild grade cache sync", async () => {
    const { decodeSmartStream, SmartStreamReader } = await import("../src/codec/smartStream.ts");
    const { DEFAULT_SHOP_ITEMS, encodeSingleShopItemStream } = await import("../src/data/catalogs.ts");

    // 1) Decode SC 64 fxitem.ini (+56/+68 attrs required by sub_60B9BE for cat 10, 20, 34)
    const fxItemMap = new Map<number, { cat: number; attr1: number; attr2: number }>();
    const r64 = new SmartStreamReader(decodeSmartStream(srv.world.itemCatalogStream.encoded).raw);
    const n64 = r64.u16();
    expect(n64).toBe(DEFAULT_SHOP_ITEMS.length);
    for (let i = 0; i < n64; i++) {
      const id = r64.u32();
      const cat = r64.u8();
      r64.str(); // +32
      const attr1 = r64.u32(); // +56
      const attr2 = r64.u32(); // +68
      r64.u32(); // +80
      r64.str(); // +92
      expect(r64.u16()).toBe(0); // +116 minLevel
      r64.u8(); // +140
      r64.u8(); // +168 marketable
      fxItemMap.set(id, { cat, attr1, attr2 });
    }
    expect(r64.remaining).toBe(0);
    expect(fxItemMap.get(2001)?.attr2).toBe(1); // cat 10 -> subTab 0
    expect(fxItemMap.get(2002)?.attr2).toBe(1); // cat 10 -> subTab 0
    expect(fxItemMap.get(4001)?.attr2).toBe(0); // cat 20 -> subTab 1
    expect(fxItemMap.get(7001)?.attr1).toBe(0); // cat 34 -> subTab 3

    // 2) Connect p20a & request live SC 65 via CS 280; simulate sub_60C05D + sub_60B8BE + sub_60B9BE + sub_617DFD bounds
    const a = await loginAndEnterChannel(srv, "p20u1", "pw");
    const b = await loginAndEnterChannel(srv, "p20u2", "pw");

    a.chClient.send(PacketWriter.withOpcode(280, 2));
    const p65 = await a.chClient.waitOpcode(65);
    const r65 = new SmartStreamReader(decodeSmartStream(p65.reader.smartStream()).raw);
    expect(p65.reader.remaining).toBe(0);

    const shelfLimits = [8, 3, 5, 7, 7]; // sub_617DFD L474288..474308 for mainTab 0..4
    const n65 = r65.u16();
    expect(n65).toBe(DEFAULT_SHOP_ITEMS.length);
    let visibleCash = 0;
    let visibleLucci = 0;
    for (let i = 0; i < n65; i++) {
      const def = DEFAULT_SHOP_ITEMS[i]!;
      const shopId = r65.u32(); // +8
      const cat = r65.u8(); // +20
      const name = r65.str(); // +32
      expect(r65.u16()).toBe(0); // +80
      expect(r65.u16()).toBe(0); // +92
      const baseId = r65.u32(); // +104
      const qty = r65.u32(); // +116
      const desc = r65.str(); // +128
      const salePrice = r65.u32(); // +152
      const listPrice = r65.u32(); // +164
      const levelLimit = r65.u16(); // +176
      const levelCmpMode = r65.u8(); // +188
      const dailyLimit = r65.u16(); // +200
      const durationHours = r65.u16(); // +212
      expect(r65.u16()).toBe(0); // +224
      const sortOrder = r65.u32(); // +236
      expect(r65.u8()).toBe(0); // +248
      const currencyTab = r65.u8(); // +260 (0=Cash, 1=Lucci)
      expect(r65.u32()).toBe(0); // +272
      expect(r65.u16()).toBe(0); // +284
      expect(r65.u32()).toBe(0); // +296

      expect(shopId).toBe(def.itemId);
      expect(cat).toBe(def.category);
      expect(name).toBe(def.name);
      expect(baseId).toBe(def.itemId);
      expect(qty).toBe(Math.max(1, def.quantity));
      expect(desc).toBe(def.desc);
      expect(salePrice).toBe(def.price);
      expect(listPrice).toBe(def.price); // matches salePrice -> no bogus blue "0" discount
      expect(levelLimit).toBe(0); // unlocked for lv 1
      expect(levelCmpMode).toBe(0); // minLevel (NOT currency!)
      expect(dailyLimit).toBe(0);
      expect(durationHours).toBe(def.days > 0 ? Math.min(0xffff, def.days * 24) : 0);
      expect(sortOrder).toBe(i);
      expect(currencyTab).toBe(def.currency === "lucci" ? 1 : 0);

      // Exact sub_60B8BE mainTab + sub_60B9BE subTab check
      const fx = fxItemMap.get(baseId)!;
      expect(fx).toBeDefined();
      if (cat === 13) continue; // mainTab 6 (package), skipped at L474422
      let mainTab = -1;
      let subTab = -1;
      if (cat === 34) {
        mainTab = 0;
        subTab = fx.attr1 === 0 ? 3 : fx.attr1 === 1 ? 4 : -1;
      } else if ([1, 9, 15, 17, 36, 37, 39].includes(cat)) {
        mainTab = 1;
        subTab = cat === 1 ? 1 : cat === 9 || cat === 36 ? 0 : 2;
      } else if (cat === 11) {
        mainTab = 2;
        subTab = 1; // sub_60B9BE L462934 -> LABEL_23 (< 5)
      } else if (cat === 20) {
        mainTab = 3;
        subTab = fx.attr2 <= 1 ? 1 : 5;
      } else if (cat === 10) {
        mainTab = 4;
        subTab = fx.attr2 === 1 ? 0 : fx.attr2 === 4 ? 1 : fx.attr2 === 6 ? 2 : fx.attr2 === 7 ? 3 : -1;
      }
      expect(mainTab).toBeGreaterThanOrEqual(0);
      expect(subTab).toBeGreaterThanOrEqual(0);
      expect(subTab).toBeLessThan(shelfLimits[mainTab]!);
      if (currencyTab === 0) visibleCash++;
      else visibleLucci++;
    }
    expect(r65.remaining).toBe(0);
    expect(visibleCash).toBeGreaterThan(0);
    expect(visibleLucci).toBeGreaterThan(0);

    // 3) encodeSingleShopItemStream (SC 255 / SC 258) parity check on a timed Lucci item (2001)
    const timedDef = DEFAULT_SHOP_ITEMS.find((x) => x.itemId === 2001)!;
    const rs = new SmartStreamReader(decodeSmartStream(encodeSingleShopItemStream(timedDef).encoded).raw);
    expect(rs.u32()).toBe(2001);
    expect(rs.u8()).toBe(timedDef.category);
    rs.str(); rs.u16(); rs.u16();
    expect(rs.u32()).toBe(2001);
    rs.u32(); rs.str();
    expect(rs.u32()).toBe(timedDef.price); // +152 salePrice
    expect(rs.u32()).toBe(timedDef.price); // +164 listPrice
    expect(rs.u16()).toBe(0); // +176 levelLimit
    expect(rs.u8()).toBe(0); // +188 levelCmpMode
    expect(rs.u16()).toBe(0); // +200 dailyLimit
    expect(rs.u16()).toBe(timedDef.days * 24); // +212 durationHours
    rs.u16(); rs.u32(); rs.u8();
    expect(rs.u8()).toBe(1); // +260 currencyTab (1=Lucci)
    rs.u32(); rs.u16(); rs.u32();
    expect(rs.remaining).toBe(0);

    // 4) SC 205 (CS 284 coupon redeem) exact TW sub_588A62 error codes
    srv.db.db
      .query("INSERT OR REPLACE INTO coupons (code, item_id, quantity, days, max_uses, used_count) VALUES (?, ?, ?, ?, ?, ?)")
      .run("P20_ONEUSE", 4002, 1, 7, 1, 0);
    const sendCpn = (cli: TestClient, code: string, target = "") => {
      const w = PacketWriter.withOpcode(284, 2);
      w.str(code);
      w.str(target);
      cli.send(w);
    };
    sendCpn(a.chClient, "P20_ONEUSE", "no_such_nick_p20");
    expect((await a.chClient.waitOpcode(205)).reader.u8()).toBe(17); // NotRegisteredUser

    sendCpn(a.chClient, "NO_SUCH_CODE_P20");
    expect((await a.chClient.waitOpcode(205)).reader.u8()).toBe(6); // WrongCouponNo

    sendCpn(a.chClient, "P20_ONEUSE");
    expect((await a.chClient.waitOpcode(205)).reader.u8()).toBe(1); // success

    // Different account redeeming exhausted coupon -> 5 (ExpiredCoupon)
    sendCpn(b.chClient, "P20_ONEUSE");
    expect((await b.chClient.waitOpcode(205)).reader.u8()).toBe(5); // ExpiredCoupon

    // Same account redeeming multi-use coupon twice -> 2 (UsedCoupon)
    srv.db.db
      .query("INSERT OR REPLACE INTO coupons (code, item_id, quantity, days, max_uses, used_count) VALUES (?, ?, ?, ?, ?, ?)")
      .run("P20_MULTI", 4003, 1, 0, 5, 0);
    sendCpn(a.chClient, "P20_MULTI");
    expect((await a.chClient.waitOpcode(205)).reader.u8()).toBe(1);
    sendCpn(a.chClient, "P20_MULTI");
    expect((await a.chClient.waitOpcode(205)).reader.u8()).toBe(2); // UsedCoupon

    // 5) CS 100 CExchangeStage: real CA.exe item_id lookup + two distinct stacks + expire_ms preservation + lucci cache sync
    const chA = srv.db.getCharacterByNickname("p20u1")!;
    const chB = srv.db.getCharacterByNickname("p20u2")!;
    srv.db.adjustLucci(chA.id, 5000);
    srv.db.adjustLucci(chB.id, 5000);
    const expFuture = Date.now() + 72 * 3_600_000;
    const row1 = srv.db.addInventoryItem(chA.id, 4001, 1, expFuture);
    const row2 = srv.db.addInventoryItem(chA.id, 4001, 1, expFuture);
    expect(row1.uid).not.toBe(row2.uid);

    // Create exchange room (CS 75: mode=7 / isExchange) or join regular room and execute CS 100 directly
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("p20ex"); mk.str(""); mk.u8(2); mk.u8(1); mk.u16(0); mk.u32(0);
    a.chClient.send(mk);
    const r82 = await a.chClient.waitOpcode(82);
    expect(r82.reader.u8()).toBe(0);
    const exRoomId = r82.reader.u16();
    const exRoomKey = r82.reader.u32();
    srv.world.getRoom(1, exRoomId)!.kind = "exchange";

    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(exRoomId); jn.u32(exRoomKey); jn.u8(0); jn.u8(1); jn.u8(1);
    b.chClient.send(jn);
    await b.chClient.waitOpcode(83);

    // A offers 2x item_id=4001 (NOT DB uid!) + 300 lucci
    const offA = PacketWriter.withOpcode(100, 2);
    offA.u8(3);
    offA.u32(300);
    offA.u8(2);
    offA.u32(4001); offA.systemTime(new Date(expFuture));
    offA.u32(4001); offA.systemTime(new Date(expFuture));
    a.chClient.send(offA);
    const p130a = await a.chClient.waitOpcode(130);
    expect(p130a.reader.u8()).toBe(0);
    expect(p130a.reader.u32()).toBe(300);
    expect(p130a.reader.u8()).toBe(2); // BOTH stacks resolved by item_id without uid collision!
    expect(p130a.reader.u32()).toBe(4001);
    p130a.reader.raw(16);
    expect(p130a.reader.u32()).toBe(4001);
    p130a.reader.raw(16);
    await b.chClient.waitOpcode(130);

    const offB = PacketWriter.withOpcode(100, 2);
    offB.u8(3); offB.u32(100); offB.u8(0);
    b.chClient.send(offB);
    await a.chClient.waitOpcode(130);
    await b.chClient.waitOpcode(130);

    const cfmA = PacketWriter.withOpcode(100, 2); cfmA.u8(4);
    a.chClient.send(cfmA);
    await a.chClient.waitOpcode(129);
    await b.chClient.waitOpcode(129);

    const cfmB = PacketWriter.withOpcode(100, 2); cfmB.u8(4);
    b.chClient.send(cfmB);
    const doneA = await a.chClient.waitOpcode(129);
    expect(doneA.reader.u8()).toBe(10);
    await b.chClient.waitOpcode(129);

    // Both stacks transferred from A to B with expire_ms preserved!
    expect(srv.db.getInventory(chA.id).filter((x) => x.item_id === 4001).length).toBe(0);
    const bItems = srv.db.getInventory(chB.id).filter((x) => x.item_id === 4001);
    expect(bItems.length).toBe(2);
    expect(Math.abs(bItems[0]!.expire_ms - expFuture)).toBeLessThan(1000);
    expect(Math.abs(bItems[1]!.expire_ms - expFuture)).toBeLessThan(1000);
    // Cached character.lucci updated on live sessions
    const sessA = srv.world.findOnlineOnService(chA.id, "channel")!;
    const sessB = srv.world.findOnlineOnService(chB.id, "channel")!;
    expect(sessA.primary!.character.lucci).toBe(srv.db.getCharacterById(chA.id)!.lucci);
    expect(sessB.primary!.character.lucci).toBe(srv.db.getCharacterById(chB.id)!.lucci);

    // 6) Guild grade change (CS 339 action=2) refreshes cached character across ALL services (channel + shop)
    const g = srv.db.createGuild(chA.id, "P20Guild", "intro", "notice", "P20")!;
    srv.db.db.query("UPDATE characters SET guild_id = ?, guild_grade = 4 WHERE id = ?").run(g.id, chB.id);
    sessA.primary!.character = srv.db.getCharacterById(chA.id)!;
    sessB.primary!.character = srv.db.getCharacterById(chB.id)!;
    const shB = await TestClient.open(srv.ports.shopTcp);
    const authB = PacketWriter.withOpcode(37, 2);
    authB.u8(1); authB.u8(1); authB.str("p20u2"); authB.u32(b.authKey); authB.u8(0);
    authB.u32(srv.world.itemCatalogStream.streamHash);
    shB.send(authB);
    await shB.waitOpcode(16);

    const promote = PacketWriter.withOpcode(339, 2);
    promote.u8(2); // action 2 = change member grade
    promote.u32(g.id);
    promote.str("p20u2");
    promote.u16(2); // clientGrade 2 = submaster -> DB guild_grade 2
    a.chClient.send(promote);
    await a.chClient.waitOpcode(300);

    const shopSessB = srv.world.findOnlineOnService(chB.id, "shop")!;
    expect(sessB.primary!.character.guild_grade).toBe(2);
    expect(shopSessB.primary!.character.guild_grade).toBe(2);

    shB.close();
    a.chClient.close();
    b.chClient.close();
  });

  test("37. Phase 21: non-zero packagemap.ini (SC 66 / CS 258) & stringtable.ini (SC 201 / CS 282), proactive SC 201, package 8001 buy expansion, CS 285 item_id extend, cross-service balance cache sync", async () => {
    const { decodeSmartStream, SmartStreamReader } = await import("../src/codec/smartStream.ts");
    const { DEFAULT_SHOP_ITEMS, DEFAULT_SHOP_PACKAGES, SHOP_ITEM_MAP } = await import("../src/data/catalogs.ts");

    // 1) All 3 Shop SmartStreams have non-zero Adler-32 (seed=0) hashes so CA.exe hits on-disk ssi1 cache
    expect(srv.world.shopStockStream.streamHash).not.toBe(0);
    expect(srv.world.packageMapStream.streamHash).not.toBe(0);
    expect(srv.world.shopStringTableStream.streamHash).not.toBe(0);

    // 2) Login p21u1 & p21u2, connect p21u1 to Shop (:3841) and confirm proactive SC 65, SC 66, SC 201 before SC 16
    const u1 = await loginAndEnterChannel(srv, "p21u1", "pw");
    const u2 = await loginAndEnterChannel(srv, "p21u2", "pw");
    const ch1 = srv.db.getCharacterByNickname("p21u1")!;
    srv.db.adjustLucci(ch1.id, 10000);
    srv.db.adjustCash(ch1.account_id, 500);

    const sh1 = await TestClient.open(srv.ports.shopTcp);
    const auth = PacketWriter.withOpcode(37, 2);
    auth.u8(1); auth.u8(1); auth.str("p21u1"); auth.u32(u1.authKey); auth.u8(0);
    auth.u32(srv.world.itemCatalogStream.streamHash);
    sh1.send(auth);

    const p65 = await sh1.waitOpcode(65);
    decodeSmartStream(p65.reader.smartStream());
    const p66 = await sh1.waitOpcode(66);
    const r66 = new SmartStreamReader(decodeSmartStream(p66.reader.smartStream()).raw);
    expect(p66.reader.remaining).toBe(0);
    const pkgCnt = r66.u16();
    expect(pkgCnt).toBe(DEFAULT_SHOP_PACKAGES.length);
    for (const expected of DEFAULT_SHOP_PACKAGES) {
      expect(r66.u32()).toBe(expected.packageItemId);
      const childId = r66.u32();
      expect(childId).toBe(expected.childItemId);
      expect(SHOP_ITEM_MAP.has(childId)).toBe(true); // resolvable by sub_60E931
      expect(r66.u32()).toBe(expected.repeatCount);
      expect(r66.u32()).toBe(expected.flags ?? 0);
    }
    expect(r66.remaining).toBe(0);

    const p201 = await sh1.waitOpcode(201);
    const r201 = new SmartStreamReader(decodeSmartStream(p201.reader.smartStream()).raw);
    expect(p201.reader.remaining).toBe(0);
    const strCnt = r201.u16();
    expect(strCnt).toBe(DEFAULT_SHOP_ITEMS.length);
    for (const def of DEFAULT_SHOP_ITEMS) {
      expect(r201.u32()).toBe(def.itemId);
      expect(r201.str()).toBe(def.name);
    }
    expect(r201.remaining).toBe(0);

    const p16 = await sh1.waitOpcode(16);
    p16.reader.u8(); p16.reader.u8(); p16.reader.u32(); p16.reader.u32();
    expect(p16.reader.u32()).toBe(srv.world.shopStockStream.streamHash);
    expect(p16.reader.u32()).toBe(srv.world.shopStringTableStream.streamHash);
    expect(p16.reader.u32()).toBe(srv.world.packageMapStream.streamHash);

    // 3) Explicit on-demand CS 258 (sub_6186BD) -> SC 66 & CS 282 (sub_61875C) -> SC 201
    sh1.send(PacketWriter.withOpcode(258, 2));
    const req66 = await sh1.waitOpcode(66);
    expect(new SmartStreamReader(decodeSmartStream(req66.reader.smartStream()).raw).u16()).toBe(
      DEFAULT_SHOP_PACKAGES.length,
    );
    sh1.send(PacketWriter.withOpcode(282, 2));
    const req201 = await sh1.waitOpcode(201);
    expect(new SmartStreamReader(decodeSmartStream(req201.reader.smartStream()).raw).u16()).toBe(
      DEFAULT_SHOP_ITEMS.length,
    );

    // 4) Buying package 8001 (category 11) via CS 273 atomically expands child items 1001 & 1002 + syncs channel session lucci
    const before1001 = srv.db.getInventory(ch1.id).filter((r) => r.item_id === 1001).reduce((s, r) => s + r.quantity, 0);
    const before1002 = srv.db.getInventory(ch1.id).filter((r) => r.item_id === 1002).reduce((s, r) => s + r.quantity, 0);
    const beforeLucci = srv.db.getCharacterById(ch1.id)!.lucci;
    const buyPkg = PacketWriter.withOpcode(273, 2);
    buyPkg.u32(8001);
    buyPkg.u32(0);
    sh1.send(buyPkg);
    const p200 = await sh1.waitOpcode(200);
    expect(p200.reader.u8()).toBe(0);
    p200.reader.raw(8);
    expect(p200.reader.remaining).toBe(0);

    const after1001 = srv.db.getInventory(ch1.id).filter((r) => r.item_id === 1001).reduce((s, r) => s + r.quantity, 0);
    const after1002 = srv.db.getInventory(ch1.id).filter((r) => r.item_id === 1002).reduce((s, r) => s + r.quantity, 0);
    expect(after1001).toBe(before1001 + SHOP_ITEM_MAP.get(1001)!.quantity);
    expect(after1002).toBe(before1002 + SHOP_ITEM_MAP.get(1002)!.quantity);
    expect(srv.db.getInventory(ch1.id).some((r) => r.item_id === 8001)).toBe(false);
    const chSess1 = srv.world.findOnlineOnService(ch1.id, "channel")!;
    expect(chSess1.primary!.character.lucci).toBe(beforeLucci - 1200);

    // 5) CS 283 gift updates cached cash/lucci on BOTH shop and channel sessions
    const lucciPreGift = chSess1.primary!.character.lucci;
    const giftPkt = PacketWriter.withOpcode(283, 2);
    giftPkt.u32(1001);
    giftPkt.str("p21u2");
    giftPkt.str("送你針！");
    sh1.send(giftPkt);
    const p238 = await sh1.waitOpcode(238);
    expect(p238.reader.str()).toBe("p21u2");
    expect(p238.reader.u32()).toBe(1001);
    p238.reader.raw(8);
    expect(p238.reader.u8()).toBe(0);
    expect(chSess1.primary!.character.lucci).toBe(lucciPreGift - SHOP_ITEM_MAP.get(1001)!.price);
    await u2.chClient.waitOpcode(204);

    // 6) CS 285 item extend accepts item_id fallback (not only SQLite uid)
    const timed = srv.db.addInventoryItem(ch1.id, 4060, 1, Date.now() + 86_400_000);
    const ext = PacketWriter.withOpcode(285, 2);
    ext.u32(4060); // item_id instead of timed.uid!
    sh1.send(ext);
    const p200Ext = await sh1.waitOpcode(200);
    expect(p200Ext.reader.u8()).toBe(2);
    p200Ext.reader.raw(8);
    expect(srv.db.getInventoryItem(ch1.id, timed.uid)!.expire_ms).toBeGreaterThan(timed.expire_ms + 29 * 86_400_000);

    sh1.close();
    u1.chClient.close();
    u2.chClient.close();
  });

  test("38. Phase 22 hardening: RX buffer cap, TX partial-write drain queue & 4 MiB limit, FIFO async dispatch order, stale authToken pruning", async () => {
    const { FramingError, MAX_RX_BUFFER_BYTES, ServerFrameCodec } = await import("../src/crypto/framing.ts");
    const { ClientSession, MAX_PENDING_TX_BYTES } = await import("../src/net/session.ts");

    // 1) RX buffer overflow guard rejects oversized chunk before unbounded buffering
    const codec = new ServerFrameCodec(3);
    codec.encodeConnect(new Uint8Array(12), 0x123456);
    expect(() => codec.pushClientBytes(new Uint8Array(MAX_RX_BUFFER_BYTES + 1))).toThrow(FramingError);

    // 2) TX partial-write backpressure queue preserves exact byte order across drain() cycles
    const writtenChunks: Uint8Array[] = [];
    let maxBytesPerWrite = 3;
    let ended = false;
    const fakeSocket = {
      remoteAddress: "127.0.0.1",
      write(data: Uint8Array) {
        if (maxBytesPerWrite <= 0) return 0;
        const n = Math.min(data.length, maxBytesPerWrite);
        writtenChunks.push(data.slice(0, n));
        return n;
      },
      end() {
        ended = true;
      },
    } as unknown as ConstructorParameters<typeof ClientSession>[1];

    const sess = new ClientSession("channel", fakeSocket, 5);
    sess.sendConnect(0x223344, "");
    const pkt = PacketWriter.withOpcode(18, 3);
    pkt.u32(111);
    pkt.u32(222);
    sess.send(pkt);
    expect(sess.queuedTxBytes).toBeGreaterThan(0);

    // Verify drain flushes exact remainder without dropping or reordering bytes
    maxBytesPerWrite = 4;
    while (sess.queuedTxBytes > 0) sess.flushPending();
    expect(ended).toBe(false);
    const totalOut = writtenChunks.reduce((s, c) => s + c.length, 0);
    // Connect frame = 15B (3B hdr + 12B channel body); Mode-3 SC 18 = 7B hdr + 10B body (u16 op + 2*u32) = 17B
    expect(totalOut).toBe(15 + 17);

    // 3) Stalled peer exceeding 4 MiB pending TX cap is cleanly disconnected (each packet fits 17-bit Mode-3 cap)
    maxBytesPerWrite = 0;
    const chunkPayload = 120 * 1024;
    const big = PacketWriter.withOpcode(20, 3);
    big.raw(new Uint8Array(chunkPayload));
    for (let i = 0; i <= Math.ceil(MAX_PENDING_TX_BYTES / chunkPayload) + 1; i++) {
      sess.send(big);
    }
    expect(sess.closed).toBe(true);
    expect(ended).toBe(true);
    expect(sess.queuedTxBytes).toBe(0);

    // 4) Per-session FIFO async dispatch prevents packet #2 from overtaking slow async packet #1
    const order: string[] = [];
    const sess2 = new ClientSession("login", { ...fakeSocket, write: (d: Uint8Array) => d.length, end() {} } as unknown as ConstructorParameters<typeof ClientSession>[1], 1);
    await new Promise<void>((resolve) => {
      sess2.enqueueDispatch(
        async () => {
          order.push("start-1");
          await new Promise((r) => setTimeout(r, 25));
          order.push("end-1");
        },
        () => {},
      );
      sess2.enqueueDispatch(
        () => {
          order.push("run-2");
          resolve();
        },
        () => {},
      );
    });
    expect(order).toEqual(["start-1", "end-1", "run-2"]);

    // 5) pruneStaleAuthTokens removes expired idle tokens while preserving live active sessions' tokens
    const uLive = await loginAndEnterChannel(srv, "p22live", "pw");
    const liveTok = srv.world.authTokens.get(uLive.authKey)!;
    liveTok.issuedAt = Date.now() - 48 * 3_600_000; // artificially aged >24h while online
    const idleTok = srv.world.issueAuthToken({
      accountId: 999999,
      charId: 999999,
      username: "p22idle",
      nickname: "p22idle",
      targetChannelId: 0,
      targetChannelType: 43,
    });
    idleTok.issuedAt = Date.now() - 48 * 3_600_000;
    const pruned = srv.world.pruneStaleAuthTokens(Date.now(), 86_400_000);
    expect(pruned).toBeGreaterThanOrEqual(1);
    expect(srv.world.authTokens.has(idleTok.authKey)).toBe(false);
    expect(srv.world.authTokens.has(uLive.authKey)).toBe(true); // active session protected!
    uLive.chClient.close();
  });

  test("39. Phase 23 full-stack audit regressions: GM gate, rename card, permanent extend, Q-mark/quest anti-farm, gift batch/bundle, exchange/market guards, slot 0 equip, guild RBAC/join_mode/expand/disband, Square PK auth, brick dedup, invite bypass, UDP auth, DB migration", async () => {
    const { formatDateStr } = await import("../src/codec/structs.ts");
    const { FramingError, MAX_RX_PACKET_LEN, ServerFrameCodec } = await import("../src/crypto/framing.ts");
    const { GameDatabase } = await import("../src/db/database.ts");
    const { SHOP_ITEM_MAP } = await import("../src/data/catalogs.ts");
    const { Database } = await import("bun:sqlite");

    // 1) Config eager IPv4 validation, bundle 8001 text fix, UTC+8 display date, Mode-3 17-bit cap, SmartStreamReader bounds
    expect(() => loadConfig({ publicIp: "example.com" })).toThrow(/Invalid IPv4/);
    expect(SHOP_ITEM_MAP.get(8001)!.desc).toContain("盾牌");
    // 2026-06-01T18:00:00Z is 2026-06-02 02:00:00 UTC+8 (Asia/Taipei)
    expect(formatDateStr(Date.UTC(2026, 5, 1, 18, 0, 0))).toBe("2026-06-02");
    const scCodec = new ServerFrameCodec();
    scCodec.encodeConnect(new Uint8Array(12), 5);
    expect(() => scCodec.encodeServerPacket(new Uint8Array(MAX_RX_PACKET_LEN + 1))).toThrow(FramingError);
    expect(() => new SmartStreamReader(new Uint8Array([1, 2])).u32()).toThrow(/out of bounds/);

    // 2) Unauthenticated pre-auth router gate drops protected opcodes silently without crashing
    const rawConn = await TestClient.open(srv.ports.channelTcp);
    const badRoom = PacketWriter.withOpcode(75, 2);
    badRoom.str("unauth"); badRoom.str(""); badRoom.u8(0); badRoom.u8(1); badRoom.u8(0);
    rawConn.send(badRoom);
    const ping = PacketWriter.withOpcode(13, 2);
    ping.u32(42);
    rawConn.send(ping);
    const pong = await rawConn.waitOpcode(18);
    pong.reader.u32(); // serverTickMs
    expect(pong.reader.u32()).toBe(42);
    rawConn.close();

    // 3) GM command gating (CS 364 denied when is_gm=0, enabled via adminCli set-gm)
    const uA = await loginAndEnterChannel(srv, "p23u1", "pw1", 4);
    const uB = await loginAndEnterChannel(srv, "p23u2", "pw2", 4);
    const accA = srv.db.findAccountByUsername("p23u1")!;
    const chA0 = srv.db.getCharacterByNickname("p23u1")!;
    const chB0 = srv.db.getCharacterByNickname("p23u2")!;
    expect(accA.is_gm).toBe(0);

    const tryLucci = PacketWriter.withOpcode(364, 2);
    tryLucci.str("/lucci"); tryLucci.str("99999");
    uA.chClient.send(tryLucci);
    await Bun.sleep(30);
    expect(srv.db.getCharacterById(chA0.id)!.lucci).toBe(chA0.lucci);

    const gmOut = await runAdminCommand(srv.db, ["set-gm", "p23u1", "1"]);
    expect(gmOut).toContain("0 -> 1");
    expect(srv.db.findAccountByUsername("p23u1")!.is_gm).toBe(1);
    const okLucci = PacketWriter.withOpcode(364, 2);
    okLucci.str("/lucci"); okLucci.str("2000");
    uA.chClient.send(okLucci);
    await Bun.sleep(30);
    expect(srv.db.getCharacterById(chA0.id)!.lucci).toBe(chA0.lucci + 2000);

    // 4) CS 287 requires & consumes Rename Card 3003
    const renFail = PacketWriter.withOpcode(287, 2);
    renFail.u8(0); renFail.str("p23fail");
    uA.chClient.send(renFail);
    expect((await uA.chClient.waitOpcode(213)).reader.u8()).toBe(0);
    expect(srv.db.getCharacterById(chA0.id)!.nickname).toBe("p23u1");

    const card = srv.db.addInventoryItem(chA0.id, 3003, 1, 0);
    const renOk = PacketWriter.withOpcode(287, 2);
    renOk.u8(0); renOk.str("p23u1R");
    uA.chClient.send(renOk);
    expect((await uA.chClient.waitOpcode(213)).reader.u8()).toBe(1);
    expect(srv.db.getInventoryItem(chA0.id, card.uid)).toBeNull();

    // 5) CS 285 rejects permanent item (expire_ms=0 -> SC 200 status=1 fail), extends timed item & deducts fee
    const perm = srv.db.addInventoryItem(chA0.id, 1001, 1, 0);
    const extPerm = PacketWriter.withOpcode(285, 2);
    extPerm.u32(perm.uid);
    uA.chClient.send(extPerm);
    expect((await uA.chClient.waitOpcode(200)).reader.u8()).toBe(1);

    const timed = srv.db.addInventoryItem(chA0.id, 2001, 1, Date.now() + 24 * 3_600_000);
    const lucciBeforeExt = srv.db.getCharacterById(chA0.id)!.lucci;
    const extTimed = PacketWriter.withOpcode(285, 2);
    extTimed.u32(timed.uid);
    uA.chClient.send(extTimed);
    expect((await uA.chClient.waitOpcode(200)).reader.u8()).toBe(2);
    expect(srv.db.getCharacterById(chA0.id)!.lucci).toBeLessThan(lucciBeforeExt);

    // 6) CS 288 Q-mark 5s cooldown & CS 44 quest completion once per unique questId
    const lucciPreQ = srv.db.getCharacterById(chA0.id)!.lucci;
    uA.chClient.send(PacketWriter.withOpcode(288, 2));
    const q1 = await uA.chClient.waitOpcode(214);
    expect(q1.reader.u32()).toBe(2);
    expect(q1.reader.u32()).toBe(500);
    uA.chClient.send(PacketWriter.withOpcode(288, 2)); // throttled within 5s
    expect((await uA.chClient.waitOpcode(214)).reader.u32()).toBe(0);
    expect(srv.db.getCharacterById(chA0.id)!.lucci).toBe(lucciPreQ + 500);

    const lucciPreQuest = srv.db.getCharacterById(chA0.id)!.lucci;
    const sendQ44 = (qid: number) => {
      const w = PacketWriter.withOpcode(44, 2);
      w.u8(0); // playerIdx
      w.u32(qid);
      uA.chClient.send(w);
    };
    sendQ44(0); // invalid questId ignored
    sendQ44(1234);
    await uA.chClient.waitOpcode(248);
    sendQ44(1234); // duplicate replay does not grant Lucci twice
    await uA.chClient.waitOpcode(248);
    expect(srv.db.getCharacterById(chA0.id)!.lucci).toBe(lucciPreQuest + 300);

    // 7) CS 291 gift reject (fixed to_char_id column, no SQLITE_ERROR!) + CS 289 bundle 8001 expansion
    const gRej = srv.db.addGift(chA0.id, "GM", 3001, 2, "reject-me");
    const b291 = PacketWriter.withOpcode(291, 2);
    b291.u32(gRej.id);
    uA.chClient.send(b291);
    expect((await uA.chClient.waitOpcode(214)).reader.u32()).toBe(0);
    expect(srv.db.getUnclaimedGifts(chA0.id).some((g) => g.id === gRej.id)).toBe(false);

    const gBundle = srv.db.addGift(chB0.id, "GM", 8001, 1, "pkg");
    const preNeedle = srv.db.getInventory(chB0.id).filter((i) => i.item_id === 1001).reduce((s, i) => s + i.quantity, 0);
    const preShield = srv.db.getInventory(chB0.id).filter((i) => i.item_id === 1002).reduce((s, i) => s + i.quantity, 0);
    const b289 = PacketWriter.withOpcode(289, 2);
    b289.u32(gBundle.id);
    uB.chClient.send(b289);
    expect((await uB.chClient.waitOpcode(214)).reader.u32()).toBe(0);
    const postNeedle = srv.db.getInventory(chB0.id).filter((i) => i.item_id === 1001).reduce((s, i) => s + i.quantity, 0);
    const postShield = srv.db.getInventory(chB0.id).filter((i) => i.item_id === 1002).reduce((s, i) => s + i.quantity, 0);
    expect(postNeedle).toBeGreaterThan(preNeedle);
    expect(postShield).toBeGreaterThan(preShield);

    // 8) CS 277 equips slot 0 cleanly (distinct from 0xff unequipped sentinel)
    const slot0Item = srv.db.addInventoryItem(chA0.id, 1001, 1, 0);
    const eq0 = PacketWriter.withOpcode(277, 2);
    eq0.u8(1); eq0.u8(0); eq0.u16(1); eq0.u8(0); eq0.u32(slot0Item.uid); eq0.u8(1); eq0.u8(0);
    uA.chClient.send(eq0);
    expect((await uA.chClient.waitOpcode(197)).reader.u8()).toBe(0);
    expect(srv.db.getInventoryItem(chA0.id, slot0Item.uid)!.equip_slot).toBe(0);

    // 9) Market CS 329 rejects non-marketable item 3003 (-42) + LIKE wildcard escaping in searchMarket
    const nmCard = srv.db.addInventoryItem(chA0.id, 3003, 1, 0);
    const badList = PacketWriter.withOpcode(329, 2);
    badList.u32(nmCard.uid); badList.u32(500);
    uA.chClient.send(badList);
    const r284 = await uA.chClient.waitOpcode(284);
    expect((r284.reader.u16() << 16) >> 16).toBe(-14); // non-marketable item rejected
    expect(srv.db.searchMarket("%_NO_MATCH_%", []).length).toBe(0);

    // 10) Real channel-4 exchange room (channelType=128): partner confirm reset on offer edit & stack qty preserved
    const stackTrade = srv.db.addInventoryItem(chA0.id, 1002, 7, 0);
    const mkEx = PacketWriter.withOpcode(75, 2);
    mkEx.u8(0); mkEx.str("Ch4交易"); mkEx.u8(1); mkEx.u8(0);
    uA.chClient.send(mkEx);
    const ex82 = await uA.chClient.waitOpcode(82);
    expect(ex82.reader.u8()).toBe(0);
    expect(ex82.reader.u8()).toBe(0); // CExchangeLobbyStrategy SC 82: subFlag (0 = exchange)
    const exRid = ex82.reader.u16();
    const exKey = ex82.reader.u32();
    expect(srv.world.getRoom(4, exRid)!.kind).toBe("exchange");
    const jEx = PacketWriter.withOpcode(76, 2);
    jEx.u16(exRid); jEx.u32(exKey); jEx.u8(0); jEx.u8(1); jEx.u8(1);
    uB.chClient.send(jEx);
    expect((await uB.chClient.waitOpcode(83)).reader.u8()).toBe(0);

    // uA submits valid stack (qty=7) + non-marketable 3003 (stripped!), uB submits 0 & confirms, then uA edits offer -> uB confirmation resets!
    const subA1 = PacketWriter.withOpcode(100, 2);
    subA1.u8(3); subA1.u32(100); subA1.u8(2);
    subA1.u32(stackTrade.uid); subA1.raw(new Uint8Array(16));
    subA1.u32(nmCard.uid); subA1.raw(new Uint8Array(16));
    uA.chClient.send(subA1);
    await uB.chClient.waitOpcode(130);
    await uA.chClient.waitOpcode(130);
    expect(srv.world.getRoom(4, exRid)!.slots[0]!.exchangeOffer!.items.map((x) => x.itemId)).toEqual([1002]);

    const subB = PacketWriter.withOpcode(100, 2);
    subB.u8(3); subB.u32(0); subB.u8(0);
    uB.chClient.send(subB);
    await uA.chClient.waitOpcode(130);
    await uB.chClient.waitOpcode(130);

    const cfmB = PacketWriter.withOpcode(100, 2); cfmB.u8(4);
    uB.chClient.send(cfmB);
    await uA.chClient.waitOpcode(129);
    await uB.chClient.waitOpcode(129);
    expect(srv.world.getRoom(4, exRid)!.slots[1]!.exchangeOffer?.confirmed).toBe(true);

    const subA2 = PacketWriter.withOpcode(100, 2);
    subA2.u8(3); subA2.u32(50); subA2.u8(1);
    subA2.u32(stackTrade.uid); subA2.raw(new Uint8Array(16));
    uA.chClient.send(subA2);
    await uB.chClient.waitOpcode(130);
    await uA.chClient.waitOpcode(130);
    // Partner's earlier confirmation MUST be reset when uA modifies offer!
    expect(srv.world.getRoom(4, exRid)!.slots[1]!.exchangeOffer?.confirmed).toBe(false);
    // Re-confirm both and verify full qty=7 moved to uB
    const cA = PacketWriter.withOpcode(100, 2); cA.u8(4); uA.chClient.send(cA);
    await uB.chClient.waitOpcode(129);
    await uA.chClient.waitOpcode(129);
    const cB2 = PacketWriter.withOpcode(100, 2); cB2.u8(4); uB.chClient.send(cB2);
    const done129 = await uA.chClient.waitOpcode(129);
    expect(done129.reader.u8()).toBe(10);
    expect(srv.db.getInventoryItem(chA0.id, stackTrade.uid)).toBeNull();
    expect(srv.db.getInventoryItem(chA0.id, nmCard.uid)).not.toBeNull(); // non-marketable stayed with uA
    expect(srv.db.getInventory(chB0.id).some((i) => i.item_id === 1002 && i.quantity === 7)).toBe(true);
    uA.chClient.send(PacketWriter.withOpcode(78, 2));
    uB.chClient.send(PacketWriter.withOpcode(78, 2));
    await Bun.sleep(20);

    // 11) Guild RBAC, join_mode=1 (PublicGuild auto-join), CS 383 member_limit expansion, master disband SC 316
    const gCreate = PacketWriter.withOpcode(342, 2);
    gCreate.str("p23u1R"); gCreate.str("p23公會"); gCreate.str("intro"); gCreate.str("hi");
    uA.chClient.send(gCreate);
    const g296 = await uA.chClient.waitOpcode(296);
    expect(g296.reader.u8()).toBe(1);
    const gId = srv.db.getCharacterById(chA0.id)!.guild_id;
    expect(srv.db.getGuildById(gId)!.member_limit).toBe(50);

    // Switch guild to join_mode=1 (PublicGuild)
    const gPub = PacketWriter.withOpcode(352, 2);
    gPub.u32(gId); gPub.u8(1); gPub.str("intro"); gPub.u32(1); gPub.str("hi");
    uA.chClient.send(gPub);
    expect((await uA.chClient.waitOpcode(312)).reader.u8()).toBe(1);

    // Expand member_limit via CS 383 (50 -> 60) -> SC 356
    const expTicket = srv.db.addInventoryItem(chA0.id, 3004, 1, 0);
    const ex383 = PacketWriter.withOpcode(383, 2);
    ex383.u32(expTicket.uid);
    uA.chClient.send(ex383);
    expect((await uA.chClient.waitOpcode(356)).reader.u8()).toBe(0);
    expect(srv.db.getGuildById(gId)!.member_limit).toBe(60);

    // join_mode=1 (PublicGuild) auto-joins uB immediately (SC 298 code=1)
    const gJoin = PacketWriter.withOpcode(340, 2);
    gJoin.str("p23u2"); gJoin.u32(gId);
    uB.chClient.send(gJoin);
    expect((await uB.chClient.waitOpcode(298)).reader.u8()).toBe(1);

    // Regular member uB cannot post guild notice (action 2 -> SC 309 ok=0)
    const badNotice = PacketWriter.withOpcode(338, 2);
    badNotice.u8(2); badNotice.u32(gId); badNotice.str("hack"); badNotice.str("body");
    uB.chClient.send(badNotice);
    const r309 = await uB.chClient.waitOpcode(309);
    expect(r309.reader.u8()).toBe(2);
    expect(r309.reader.u8()).toBe(0);

    // Master uA disbands -> online member uB gets SC 316 and cleared cache
    const gQuit = PacketWriter.withOpcode(341, 2);
    gQuit.str("p23u1R"); gQuit.u32(gId);
    uA.chClient.send(gQuit);
    expect((await uA.chClient.waitOpcode(299)).reader.u32()).toBe(1);
    await uB.chClient.waitOpcode(316);
    expect(srv.db.getCharacterById(chB0.id)!.guild_id).toBe(0);

    // 12) Password-protected room invite bypass via CS 21 + reject non-invited + CS 100 blocked in battle room
    const uC = await loginAndEnterChannel(srv, "p23u3", "pw3", 1);
    const uD = await loginAndEnterChannel(srv, "p23u4", "pw4", 1);
    const uE = await loginAndEnterChannel(srv, "p23u5", "pw5", 1);
    const mkPw = PacketWriter.withOpcode(75, 2);
    mkPw.str("密碼房"); mkPw.str("sec99"); mkPw.u8(0); mkPw.u8(1); mkPw.u8(0);
    uC.chClient.send(mkPw);
    const pw82 = await uC.chClient.waitOpcode(82);
    expect(pw82.reader.u8()).toBe(0);
    const pwRid = pw82.reader.u16();
    const pwKey = pw82.reader.u32();

    // Uninvited uE with empty password -> rejected (SC 83 code=1)
    const jFail = PacketWriter.withOpcode(76, 2);
    jFail.u16(pwRid); jFail.u32(pwKey); jFail.u8(0); jFail.u8(1); jFail.u8(1);
    uE.chClient.send(jFail);
    expect((await uE.chClient.waitOpcode(83)).reader.u8()).toBe(1);

    // uC invites uD via CS 21 -> uD joins without knowing password!
    const inv = PacketWriter.withOpcode(21, 2);
    inv.u16(pwRid); inv.u32(pwKey); inv.str("p23u4"); inv.u8(0);
    uC.chClient.send(inv);
    await uD.chClient.waitOpcode(24);
    const jInv = PacketWriter.withOpcode(76, 2);
    jInv.u16(pwRid); jInv.u32(pwKey); jInv.u8(0); jInv.u8(1); jInv.u8(1);
    uD.chClient.send(jInv);
    expect((await uD.chClient.waitOpcode(83)).reader.u8()).toBe(0);

    // 13) Battle: CS 134 Lucci brick dedup (same tile only awards +10 once) & CS 113 subType=4 3rd-party kill spoof blocked
    const jEok = PacketWriter.withOpcode(76, 2);
    jEok.u16(pwRid); jEok.u32(pwKey); jEok.str("sec99"); jEok.u8(1); jEok.u8(1);
    uE.chClient.send(jEok);
    expect((await uE.chClient.waitOpcode(83)).reader.u8()).toBe(0);
    const rdD = PacketWriter.withOpcode(85, 2); rdD.u8(1); uD.chClient.send(rdD);
    const rdE = PacketWriter.withOpcode(85, 2); rdE.u8(1); uE.chClient.send(rdE);
    await Bun.sleep(20);
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(1); sg.u32(0); sg.u8(0); sg.u32(1);
    uC.chClient.send(sg);
    await uC.chClient.waitOpcode(115);
    for (const cli of [uC.chClient, uD.chClient, uE.chClient]) {
      cli.send(PacketWriter.withOpcode(130, 2));
    }
    await uC.chClient.waitOpcode(137);

    const chC0 = srv.db.getCharacterByNickname("p23u3")!;
    const brk = PacketWriter.withOpcode(134, 2);
    brk.u8(0); brk.u8(3); brk.u8(4); brk.u8(1);
    uC.chClient.send(brk);
    uC.chClient.send(brk); // duplicate same tile (3,4)
    await Bun.sleep(30);
    expect(srv.db.getCharacterById(chC0.id)!.lucci).toBe(chC0.lucci + 10);

    // 3rd party uE (slot 2) tries to spoof uD (slot 1) killing uC (slot 0) -> dropped!
    const spoofKill = PacketWriter.withOpcode(113, 2);
    spoofKill.u8((4 << 4) | 0); // subType=4, victim=slot 0
    spoofKill.u16(100); spoofKill.u16(100);
    spoofKill.u8(1); // killer=slot 1 (neither uE nor host)
    spoofKill.u8(0);
    uE.chClient.send(spoofKill);
    await Bun.sleep(30);
    expect(srv.world.getRoom(1, pwRid)!.slots[0]!.alive).toBe(true);

    // 14) Square PK CS 380 rejects unsolicited accept with SC 351 code=2
    const sqA = await TestClient.open(srv.ports.squareTcp);
    const sqB = await TestClient.open(srv.ports.squareTcp);
    const mkSqAuth = (user: string, key: number) => {
      const w = PacketWriter.withOpcode(6, 2);
      w.u8(1);
      w.str(user);
      w.u32(key);
      return w;
    };
    sqA.send(mkSqAuth("p23u1", uA.authKey));
    sqB.send(mkSqAuth("p23u2", uB.authKey));
    await sqA.waitOpcode(327);
    await sqB.waitOpcode(327);
    const badPk = PacketWriter.withOpcode(380, 2);
    badPk.u16(0); badPk.u16(1); badPk.u8(0); // unsolicited accept
    sqA.send(badPk);
    const pkDeny = await sqA.waitOpcode(351);
    pkDeny.reader.u16();
    expect(pkDeny.reader.u8()).toBe(2); // PlayWithInvalidReqUser

    // 15) Unauthenticated UDP relay datagrams with unknown authKey are dropped
    let rogueGot = false;
    const rogueB = await Bun.udpSocket({
      hostname: "127.0.0.1",
      port: 0,
      socket: { data() { rogueGot = true; } },
    });
    const rogueA = await Bun.udpSocket({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
    const wrapUdp = (src: number, dst: number, body: Uint8Array) => {
      const buf = new Uint8Array(8 + body.length);
      const dv = new DataView(buf.buffer);
      dv.setUint32(0, src, false); dv.setUint32(4, dst, false);
      buf.set(body, 8);
      return encodeMtUdpFrame(buf);
    };
    rogueB.send(wrapUdp(0xdeadbeef, 0xcafebabe, new Uint8Array([4, 0, 1])), srv.ports.udpRelay, "127.0.0.1");
    await Bun.sleep(20);
    rogueA.send(wrapUdp(0xcafebabe, 0xdeadbeef, new Uint8Array([1, 9, 9])), srv.ports.udpRelay, "127.0.0.1");
    await Bun.sleep(40);
    expect(rogueGot).toBe(false);
    rogueA.close();
    rogueB.close();

    // 16) Schema migration upgrades legacy DB lacking is_gm / member_limit / item_expire_ms & backfills equip_slot 0 -> 255
    const migPath = `/tmp/bnb_mig_${Date.now()}.db`;
    const rawDb = new Database(migPath);
    rawDb.exec(`
      CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, cash INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, last_login_at INTEGER NOT NULL DEFAULT 0, ban_until INTEGER);
      CREATE TABLE characters (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, slot INTEGER NOT NULL DEFAULT 0, nickname TEXT UNIQUE NOT NULL, gender INTEGER NOT NULL DEFAULT 0, char_id INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1, exp INTEGER NOT NULL DEFAULT 0, lucci INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0, kills INTEGER NOT NULL DEFAULT 0, status_flag INTEGER NOT NULL DEFAULT 0, guild_id INTEGER NOT NULL DEFAULT 0, guild_grade INTEGER NOT NULL DEFAULT 0, guild_joined_at INTEGER NOT NULL DEFAULT 0, profile_intro TEXT NOT NULL DEFAULT '', profile_region TEXT NOT NULL DEFAULT '', profile_age INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
      CREATE TABLE inventory (uid INTEGER PRIMARY KEY AUTOINCREMENT, char_id INTEGER NOT NULL, item_id INTEGER NOT NULL, quantity INTEGER NOT NULL DEFAULT 1, equip_slot INTEGER NOT NULL DEFAULT 0, expire_ms INTEGER NOT NULL DEFAULT 0, acquired_at INTEGER NOT NULL);
      CREATE TABLE guilds (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, master_id INTEGER NOT NULL, master_name TEXT NOT NULL, intro TEXT NOT NULL DEFAULT '', notice TEXT NOT NULL DEFAULT '', join_mode INTEGER NOT NULL DEFAULT 0, min_level INTEGER NOT NULL DEFAULT 1, mark INTEGER NOT NULL DEFAULT 0, points INTEGER NOT NULL DEFAULT 0, member_count INTEGER NOT NULL DEFAULT 1, tag TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
      CREATE TABLE market_listings (id INTEGER PRIMARY KEY AUTOINCREMENT, seller_id INTEGER NOT NULL, item_id INTEGER NOT NULL, main_cat INTEGER NOT NULL DEFAULT 0, sub_cat INTEGER NOT NULL DEFAULT 0, price INTEGER NOT NULL, quantity INTEGER NOT NULL DEFAULT 1, status INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
      INSERT INTO accounts (username, password_hash, created_at) VALUES ('leg', 'h', 1);
      INSERT INTO characters (account_id, nickname, created_at) VALUES (1, 'leg', 1);
      INSERT INTO inventory (char_id, item_id, quantity, equip_slot, acquired_at) VALUES (1, 1001, 1, 0, 1), (1, 2001, 1, 3, 1);
    `);
    rawDb.close();
    const migrated = new GameDatabase(migPath);
    expect(migrated.findAccountByUsername("leg")!.is_gm).toBe(0);
    const legInv = migrated.getInventory(1);
    expect(legInv.find((i) => i.item_id === 1001)!.equip_slot).toBe(255);
    expect(legInv.find((i) => i.item_id === 2001)!.equip_slot).toBe(3);
    const gCols = (migrated.db.query("PRAGMA table_info(guilds)").all() as Array<{ name: string }>).map((c) => c.name);
    const mCols = (migrated.db.query("PRAGMA table_info(market_listings)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(gCols).toContain("member_limit");
    expect(mCols).toContain("item_expire_ms");
    migrated.close();
    for (const suf of ["", "-wal", "-shm"]) {
      try { (await import("node:fs")).unlinkSync(migPath + suf); } catch {}
    }

    sqA.close();
    sqB.close();
    uA.chClient.close();
    uB.chClient.close();
    uC.chClient.close();
    uD.chClient.close();
    uE.chClient.close();
    await Bun.sleep(25);
  });

  test("40. Phase 24 deep hardening: CS 293 wardrobe slot 0/0xff, stack-safe consumeOne, SC 295/306 CA.exe fields, basket/memo caps, guild invite binding, Square & battle anti-spoof", async () => {
    const pA = await loginAndEnterChannel(srv, "p24_a", "pw", 1);
    const pB = await loginAndEnterChannel(srv, "p24_b", "pw", 1);
    const pC = await loginAndEnterChannel(srv, "p24_c", "pw", 1);
    const chA = srv.world.db.getCharacterByNickname("p24_a")!;
    const chB = srv.world.db.getCharacterByNickname("p24_b")!;
    const chC = srv.world.db.getCharacterByNickname("p24_c")!;

    // Helper: drain queue & check an opcode is NOT received within ms
    const expectNoOpcode = async (client: TestClient, op: number, ms = 60): Promise<void> => {
      let got = false;
      try {
        await client.waitOpcode(op, ms);
        got = true;
      } catch {
        got = false;
      }
      expect(got).toBe(false);
    };

    // 1) CS 293 wardrobe preview: includes slot 0 & slot 3, excludes unequipped 0xff (Phase 23 regression fix)
    srv.world.db.addInventoryItem(chA.id, 1001, 1, 0, "", 0); // equipped in slot 0
    srv.world.db.addInventoryItem(chA.id, 1002, 1, 0, "", 3); // equipped in slot 3
    srv.world.db.addInventoryItem(chA.id, 2001, 1, 0, "", 0xff); // unequipped -> MUST be omitted
    const q293 = PacketWriter.withOpcode(293, 2);
    q293.str("p24_a");
    pB.chClient.send(q293);
    const s221 = await pB.chClient.waitOpcode(221);
    expect(s221.reader.u8()).toBe(0); // baseCount
    s221.reader.u16(); // charId
    expect(s221.reader.u8()).toBe(0);
    const wCnt = s221.reader.u16();
    const wIds: number[] = [];
    for (let i = 0; i < wCnt; i++) wIds.push(s221.reader.u32());
    expect(s221.reader.u16()).toBe(0);
    expect(s221.reader.u32()).toBe(0);
    expect(s221.reader.u32()).toBe(0);
    expect(s221.reader.remaining).toBe(0);
    expect(wIds).toEqual([1001, 1002]); // slot 0 & slot 3 included; unequipped 0xff (2001) excluded!

    // 2) Stack-safe consumeOneInventoryItem across CS 287 (rename), CS 310 (gacha), CS 315 (basket hammer), CS 377 (guild mark), CS 383 (guild limit)
    const renameStack = srv.world.db.addInventoryItem(chA.id, 3003, 3);
    // Duplicate nickname -> atomic rollback preserves quantity 3
    const renDup = PacketWriter.withOpcode(287, 2);
    renDup.u8(0);
    renDup.str("p24_b");
    pA.chClient.send(renDup);
    const s213Fail = await pA.chClient.waitOpcode(213);
    expect(s213Fail.reader.u8()).toBe(0);
    expect(srv.world.db.getInventoryItem(chA.id, renameStack.uid)!.quantity).toBe(3);

    // Valid rename -> decrements quantity 3 -> 2 (not wiped!)
    const renOk = PacketWriter.withOpcode(287, 2);
    renOk.u8(0);
    renOk.str("p24_a2");
    pA.chClient.send(renOk);
    const s213Ok = await pA.chClient.waitOpcode(213);
    expect(s213Ok.reader.u8()).toBe(1);
    expect(srv.world.db.getInventoryItem(chA.id, renameStack.uid)!.quantity).toBe(2);

    // CS 310 gachapon ticket stack x3 -> x2 (and no cash deducted)
    const accABefore = srv.world.db.getAccountById(chA.account_id)!.cash_balance;
    const ticketStack = srv.world.db.addInventoryItem(chA.id, 4001, 3);
    const gacha = PacketWriter.withOpcode(310, 2);
    gacha.u32(4001);
    pA.chClient.send(gacha);
    const s255 = await pA.chClient.waitOpcode(255);
    expect(s255.reader.u8()).toBe(1);
    expect(srv.world.db.getInventoryItem(chA.id, ticketStack.uid)!.quantity).toBe(2);
    expect(srv.world.db.getAccountById(chA.account_id)!.cash_balance).toBe(accABefore);

    // CS 315 basket hammer stack x3 -> x2
    const hammerStack = srv.world.db.addInventoryItem(chA.id, 4002, 3);
    const brk = PacketWriter.withOpcode(315, 2);
    brk.u8(0);
    brk.u32(1);
    brk.u32(4002);
    brk.u32(1);
    brk.u32(0);
    pA.chClient.send(brk);
    const s257 = await pA.chClient.waitOpcode(257);
    expect(s257.reader.u8()).toBe(1);
    expect(srv.world.db.getInventoryItem(chA.id, hammerStack.uid)!.quantity).toBe(2);

    // Create guild + CS 377 guild mark stack x2 -> x1 + CS 383 guild limit stack x2 -> x1
    const mkG = PacketWriter.withOpcode(342, 2);
    mkG.str("p24_a2");
    mkG.str("P24公會");
    mkG.str("簡介24");
    mkG.str("公告24");
    mkG.str("P24");
    mkG.u32(0);
    pA.chClient.send(mkG);
    const s296 = await pA.chClient.waitOpcode(296);
    expect(s296.reader.u8()).toBe(1);
    expect(s296.reader.str()).toBe("P24公會");
    const gid = s296.reader.u32();

    const markStack = srv.world.db.addInventoryItem(chA.id, 3002, 2);
    const useMark = PacketWriter.withOpcode(377, 2);
    useMark.u32(3002);
    useMark.u32(0x1234);
    pA.chClient.send(useMark);
    const s353 = await pA.chClient.waitOpcode(353);
    expect(s353.reader.u8()).toBe(0);
    expect(s353.reader.u32()).toBe(3002);
    expect(srv.world.db.getInventoryItem(chA.id, markStack.uid)!.quantity).toBe(1);

    const limStack = srv.world.db.addInventoryItem(chA.id, 3004, 2);
    const useLim = PacketWriter.withOpcode(383, 2);
    useLim.u32(3004);
    pA.chClient.send(useLim);
    const s356 = await pA.chClient.waitOpcode(356);
    expect(s356.reader.u8()).toBe(0);
    expect(s356.reader.u32()).toBe(3004);
    expect(srv.world.db.getInventoryItem(chA.id, limStack.uid)!.quantity).toBe(1);

    // Update min_level = 5 via CS 352 and verify exact SC 295 & SC 306 CA.exe field layout
    const updG = PacketWriter.withOpcode(352, 2);
    updG.u32(gid);
    updG.u8(1); // PublicGuild
    updG.str("簡介24");
    updG.u32(5); // min_level = 5
    updG.str("公告24");
    pA.chClient.send(updG);
    expect((await pA.chClient.waitOpcode(312)).reader.u8()).toBe(1);

    const q295 = PacketWriter.withOpcode(335, 2);
    q295.u8(0);
    q295.u32(gid);
    pA.chClient.send(q295);
    const r295 = (await pA.chClient.waitOpcode(295)).reader;
    expect(r295.u32()).toBe(3);
    expect(r295.u8()).toBe(1);
    expect(r295.u32()).toBe(gid);
    expect(r295.str()).toBe("P24公會");
    expect(r295.str()).toBe("p24_a2");
    expect(r295.u8()).toBe(1); // join_mode
    expect(r295.str()).toBe("簡介24");
    expect(r295.u32()).toBe(1); // member_count (NOT mark 0x1234!)
    expect(r295.u16()).toBe(5); // min_level (NOT member_count 1!)
    expect(r295.str()).toBe("公告24");
    expect(r295.u32()).toBe(0); // points
    expect(r295.u8()).toBe(0); // flag
    expect(r295.u16()).toBe(1); // 1-based guildTier (GuildGrade0)
    expect(r295.u32()).toBe(0x1234); // guild mark
    expect(r295.u32()).toBe(1); // rank
    expect(r295.u32()).toBe(3); // myClientGrade
    expect(r295.str()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r295.u32()).toBe(60); // expanded member_limit!
    expect(r295.remaining).toBe(0);

    const q306 = PacketWriter.withOpcode(350, 2);
    q306.str("p24_a2");
    q306.u32(gid);
    pA.chClient.send(q306);
    const r306 = (await pA.chClient.waitOpcode(306)).reader;
    expect(r306.u32()).toBe(gid);
    expect(r306.str()).toBe("P24公會");
    expect(r306.str()).toBe("p24_a2");
    expect(r306.str()).toBe("簡介24");
    expect(r306.u8()).toBe(1);
    expect(r306.u32()).toBe(1); // member_count
    expect(r306.u16()).toBe(5); // min_level
    expect(r306.str()).toBe("公告24");
    expect(r306.u32()).toBe(0); // points
    expect(r306.u16()).toBe(1); // guildTier
    expect(r306.u32()).toBe(0x1234); // mark
    expect(r306.u32()).toBe(60); // member_limit (NOT unix timestamp!)
    expect(r306.remaining).toBe(0);

    // 3) CS 318 basket item cap at 64 + clear with itemId=0
    for (let i = 0; i < 68; i++) {
      expect(srv.world.db.addBasketItem(chA.id, 1001, "x") > 0).toBe(i < 64);
    }
    const addExtra = PacketWriter.withOpcode(318, 2);
    addExtra.u32(1002);
    addExtra.u8(0);
    pA.chClient.send(addExtra);
    const s258Full = await pA.chClient.waitOpcode(258);
    expect(s258Full.reader.u32()).toBe(64);
    const clr = PacketWriter.withOpcode(318, 2);
    clr.u32(0);
    clr.u8(0);
    pA.chClient.send(clr);
    expect((await pA.chClient.waitOpcode(258)).reader.u32()).toBe(0);

    // 4) CS 286 atomic sell-back + double-sell rejection & cache sync
    const sellRow = srv.world.db.addInventoryItem(chB.id, 1001, 1);
    const lucciBeforeSell = srv.world.db.getCharacterById(chB.id)!.lucci;
    const sellPkt = PacketWriter.withOpcode(286, 2);
    sellPkt.u32(1001);
    sellPkt.u32(sellRow.uid);
    pB.chClient.send(sellPkt);
    const s212Ok = await pB.chClient.waitOpcode(212);
    expect(s212Ok.reader.u8()).toBe(0);
    expect(s212Ok.reader.str()).toBe("p24_b");
    expect(s212Ok.reader.u32()).toBe(1001);
    expect(s212Ok.reader.u32()).toBe(sellRow.uid);
    const payout = s212Ok.reader.u32();
    expect(srv.world.db.getCharacterById(chB.id)!.lucci).toBe(lucciBeforeSell + payout);
    // Double sell same uid fails cleanly with status=1 and no extra Lucci
    const sellAgain = PacketWriter.withOpcode(286, 2);
    sellAgain.u32(sellRow.uid);
    sellAgain.u32(sellRow.uid);
    pB.chClient.send(sellAgain);
    expect((await pB.chClient.waitOpcode(212)).reader.u8()).toBe(1);
    expect(srv.world.db.getCharacterById(chB.id)!.lucci).toBe(lucciBeforeSell + payout);

    // 4b) CS 283 atomic gift debit + SC 238 ack + SC 204 live push + cache sync
    const gLucciBefore = srv.world.db.getCharacterById(chA.id)!.lucci;
    const gCashBefore = srv.world.db.getAccountById(chA.account_id)!.cash_balance;
    const gPkt = PacketWriter.withOpcode(283, 2);
    gPkt.u32(1001); // catalog item 1001
    gPkt.str("p24_b");
    gPkt.str("禮物測試");
    pA.chClient.send(gPkt);
    const s238Gift = await pA.chClient.waitOpcode(238);
    expect(s238Gift.reader.str()).toBe("p24_b");
    expect(s238Gift.reader.u32()).toBe(1001);
    s238Gift.reader.raw(8); // oleDate
    expect(s238Gift.reader.u8()).toBe(0);
    const s204Push = await pB.chClient.waitOpcode(204);
    expect(s204Push.reader.u8()).toBe(1);
    const gLucciAfter = srv.world.db.getCharacterById(chA.id)!.lucci;
    const gCashAfter = srv.world.db.getAccountById(chA.account_id)!.cash_balance;
    expect(gLucciAfter < gLucciBefore || gCashAfter < gCashBefore).toBe(true);
    const sessA = [...srv.world.sessions].find((s) => s.primary?.character.id === chA.id && s.service === "channel")!;
    expect(sessA.primary!.character.lucci).toBe(gLucciAfter);
    expect(sessA.primary!.account.cash_balance).toBe(gCashAfter);

    // 5) CS 300 memo inbox cap (100 -> code 14 BoxFull)
    for (let i = 0; i < 100; i++) {
      srv.world.db.addMemo(chC.id, "seed", `m${i}`);
    }
    const mFull = PacketWriter.withOpcode(300, 2);
    mFull.str("p24_b");
    mFull.str("p24_c");
    mFull.str("overflow");
    pB.chClient.send(mFull);
    expect((await pB.chClient.waitOpcode(242)).reader.u8()).toBe(14); // BoxFull

    // 6) CS 354 / CS 357 pendingGuildInvite binding & anti-spoof
    // Unsolicited CS 357 from pC claiming inviter pA must NOT deliver SC 315 to pA or pC
    const spoof357 = PacketWriter.withOpcode(357, 2);
    spoof357.u8(1);
    spoof357.str("fakeVictim");
    spoof357.str("p24_a2");
    pC.chClient.send(spoof357);
    await expectNoOpcode(pA.chClient, 315, 60);

    // Self-invite rejected
    const selfInv = PacketWriter.withOpcode(354, 2);
    selfInv.str("p24_a2");
    selfInv.str("p24_a2");
    pA.chClient.send(selfInv);
    await expectNoOpcode(pA.chClient, 311, 50);

    // Legitimate CS 354 pA -> pB sets pendingGuildInvite
    const realInv = PacketWriter.withOpcode(354, 2);
    realInv.str("p24_a2");
    realInv.str("p24_b");
    pA.chClient.send(realInv);
    const s311 = await pB.chClient.waitOpcode(311);
    expect(s311.reader.str()).toBe("p24_a2");

    // pB replies with spoofed targetName & inviterName -> delivered ONLY to real inviter pA with real nick "p24_b"
    const replySpoof = PacketWriter.withOpcode(357, 2);
    replySpoof.u8(3);
    replySpoof.str("impersonated");
    replySpoof.str("p24_c");
    pB.chClient.send(replySpoof);
    const s315 = await pA.chClient.waitOpcode(315);
    expect(s315.reader.u8()).toBe(3);
    expect(s315.reader.str()).toBe("p24_b");
    await expectNoOpcode(pC.chClient, 315, 50);

    // Replaying CS 357 after consumption is ignored
    const replyReplay = PacketWriter.withOpcode(357, 2);
    replyReplay.u8(1);
    replyReplay.str("p24_b");
    replyReplay.str("p24_a2");
    pB.chClient.send(replyReplay);
    await expectNoOpcode(pA.chClient, 315, 50);

    // 7) CS 71 & CS 103 status_flag persisted via DB helper
    const st71 = PacketWriter.withOpcode(71, 2);
    st71.u8(7);
    pB.chClient.send(st71);
    await Bun.sleep(25);
    expect(srv.world.db.getCharacterById(chB.id)!.status_flag).toBe(7);

    // 8) Square anti-spoof (CS 372/370/373/374/375) + leaveSquare PK challenge cleanup on slot reuse
    const joinSq = async (user: string, authKey: number, charId: number): Promise<{ c: TestClient; slot: number }> => {
      const c = await TestClient.open(srv.ports.squareTcp);
      const auth = PacketWriter.withOpcode(6, 2);
      auth.u8(1);
      auth.str(user);
      auth.u32(authKey);
      c.send(auth);
      await c.waitOpcode(327);
      const entry = [...srv.world.squarePlayers.entries()].find(([, sp]) => sp.session.primary?.character.id === charId);
      expect(entry).toBeDefined();
      return { c, slot: entry![0] };
    };
    const sqA = await joinSq("p24_a", pA.authKey, chA.id);
    const sqB = await joinSq("p24_b", pB.authKey, chB.id);
    await sqA.c.waitOpcode(330);

    // CS 372 movement with spoofed low u16 slot (999) -> SC 332 rewrites low u16 to sqA.slot
    const mv = PacketWriter.withOpcode(372, 2);
    const raw8 = new Uint8Array(8);
    const dv = new DataView(raw8.buffer);
    dv.setUint16(0, 999, true);
    dv.setUint16(2, 120, true);
    dv.setUint16(4, 240, true);
    dv.setUint8(6, 2);
    mv.raw(raw8);
    sqA.c.send(mv);
    const s332 = await sqB.c.waitOpcode(332);
    expect(s332.reader.u16()).toBe(1);
    const out8 = s332.reader.raw(8);
    const outDv = new DataView(out8.buffer, out8.byteOffset, 8);
    expect(outDv.getUint16(0, true)).toBe(sqA.slot);
    expect(outDv.getUint16(2, true)).toBe(120);

    // CS 370 pick item, CS 373 emoticon, CS 374 state, CS 375 domino link all ignore spoofed slot
    const spPick = PacketWriter.withOpcode(370, 2);
    spPick.u16(sqB.slot); spPick.u8(2); spPick.u8(3); spPick.u8(4); spPick.u8(1);
    sqA.c.send(spPick);
    expect((await sqB.c.waitOpcode(341)).reader.u16()).toBe(sqA.slot);

    const spEmo = PacketWriter.withOpcode(373, 2);
    spEmo.u16(sqB.slot); spEmo.u8(5); spEmo.u16(0);
    sqA.c.send(spEmo);
    expect((await sqB.c.waitOpcode(333)).reader.u16()).toBe(sqA.slot);

    const spState = PacketWriter.withOpcode(374, 2);
    spState.u16(sqB.slot); spState.u8(2);
    sqA.c.send(spState);
    expect((await sqB.c.waitOpcode(334)).reader.u16()).toBe(sqA.slot);

    const spDom = PacketWriter.withOpcode(376, 2);
    spDom.u16(sqB.slot); spDom.u32(77777); spDom.u8(1); spDom.u8(1);
    sqA.c.send(spDom);
    expect((await sqB.c.waitOpcode(347)).reader.u16()).toBe(sqA.slot);

    // PK challenge from sqA -> sqB, then sqA leaves & sqC reuses sqA's freed slot -> stale accept must fail!
    const pkAsk = PacketWriter.withOpcode(379, 2);
    pkAsk.u16(sqA.slot);
    pkAsk.u16(sqB.slot);
    sqA.c.send(pkAsk);
    expect((await sqB.c.waitOpcode(350)).reader.u16()).toBe(sqA.slot);

    const departedSlot = sqA.slot;
    const sqBSess = srv.world.squarePlayers.get(sqB.slot)!.session;
    expect(sqBSess.pendingPkChallenges.has(departedSlot)).toBe(true);
    sqA.c.close();
    expect((await sqB.c.waitOpcode(331)).reader.u16()).toBe(departedSlot);
    expect(sqBSess.pendingPkChallenges.has(departedSlot)).toBe(false);

    const sqC = await joinSq("p24_c", pC.authKey, chC.id);
    const staleReply = PacketWriter.withOpcode(380, 2);
    staleReply.u16(sqB.slot);
    staleReply.u16(departedSlot);
    staleReply.u8(0); // accept stale challenge from departed slot
    sqB.c.send(staleReply);
    const staleDeny = await sqB.c.waitOpcode(351);
    staleDeny.reader.u16();
    expect(staleDeny.reader.u8()).toBe(2); // PlayWithInvalidReqUser (cleared when sqA departed!)
    await expectNoOpcode(sqC.c, 351, 50);
    await expectNoOpcode(sqC.c, 352, 40);

    // 9) Battle slotIdx anti-spoof on CS 110 (push block) & CS 111 (pick item)
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("p24_room"); cr.str(""); cr.u8(0); cr.u8(0); cr.u8(0); cr.u8(0);
    pA.chClient.send(cr);
    const s82 = await pA.chClient.waitOpcode(82);
    expect(s82.reader.u8()).toBe(0);
    const rId = s82.reader.u16();
    const rKey = s82.reader.u32();

    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(rId); jn.u32(rKey); jn.str(""); jn.u8(1); jn.u8(0);
    pB.chClient.send(jn);
    await pB.chClient.waitOpcode(83);

    const rdy = PacketWriter.withOpcode(85, 2);
    rdy.u8(1);
    pB.chClient.send(rdy);
    await Bun.sleep(20);

    const stG = PacketWriter.withOpcode(93, 2);
    stG.u32(1); stG.u32(0); stG.u8(0); stG.u32(1);
    pA.chClient.send(stG);
    await pA.chClient.waitOpcode(115);
    await pB.chClient.waitOpcode(115);

    const ack130 = PacketWriter.withOpcode(130, 2);
    ack130.u8(0);
    pA.chClient.send(ack130);
    pB.chClient.send(ack130);
    await pA.chClient.waitOpcode(137);
    await pB.chClient.waitOpcode(137);

    // pB (slot 1) spoofing slot 0 on CS 110 & CS 111 -> silently dropped!
    const badPush = PacketWriter.withOpcode(110, 2);
    badPush.u8(1); badPush.u8(1); badPush.u8(2); badPush.u8(1); badPush.u8(0); badPush.u8(0);
    pB.chClient.send(badPush);
    await expectNoOpcode(pA.chClient, 143, 50);

    const badPick = PacketWriter.withOpcode(111, 2);
    badPick.u8(0); badPick.u8(2); badPick.u8(3); badPick.u8(1); badPick.u8(1);
    pB.chClient.send(badPick);
    await expectNoOpcode(pA.chClient, 144, 50);

    // pB (slot 1) using its own slot 1 -> succeeds!
    const goodPush = PacketWriter.withOpcode(110, 2);
    goodPush.u8(1); goodPush.u8(1); goodPush.u8(2); goodPush.u8(1); goodPush.u8(0); goodPush.u8(1);
    pB.chClient.send(goodPush);
    const s143 = await pA.chClient.waitOpcode(143);
    s143.reader.raw(5);
    expect(s143.reader.u8()).toBe(1);

    sqB.c.close();
    sqC.c.close();
    pA.chClient.close();
    pB.chClient.close();
    pC.chClient.close();
    await Bun.sleep(25);
  });

  test("41. Phase 25 deep hardening: SC 292/293 GuildBrief fields, master rename JOIN consistency, input/pwd caps, exchange stack bait-and-switch, orphan room reaper, reverse disconnect cleanup, battle bomb/respawn/paint spoof & cap, market enter reclaim", async () => {
    const a = await loginAndEnterChannel(srv, "p25_a", "pw", 1);
    const b = await loginAndEnterChannel(srv, "p25_b", "pw", 1);
    const chA = srv.world.db.getCharacterByNickname("p25_a")!;
    const chB = srv.world.db.getCharacterByNickname("p25_b")!;

    const expectNoOp = async (client: TestClient, op: number, ms = 55): Promise<void> => {
      let got = false;
      try {
        await client.waitOpcode(op, ms);
        got = true;
      } catch {
        got = false;
      }
      expect(got).toBe(false);
    };

    // 1) SC 292 / SC 293 GuildBrief CA.exe field order: u16 min_level (+0x54), u32 member_count (+0x38), u16 guildTier (+0x60)
    const mkG = PacketWriter.withOpcode(342, 2);
    mkG.str("p25_a");
    mkG.str("P25精準會");
    mkG.str("簡介25");
    mkG.str("公告25");
    mkG.str("P25");
    mkG.u32(0x5678); // non-zero mark that MUST NOT appear in member_count!
    a.chClient.send(mkG);
    const s296 = await a.chClient.waitOpcode(296);
    expect(s296.reader.u8()).toBe(1);
    s296.reader.str();
    const gid = s296.reader.u32();

    const updG = PacketWriter.withOpcode(352, 2);
    updG.u32(gid); updG.u8(1); updG.str("簡介25"); updG.u32(12); updG.str("公告25"); // min_level=12
    a.chClient.send(updG);
    expect((await a.chClient.waitOpcode(312)).reader.u8()).toBe(1);

    const srch = PacketWriter.withOpcode(343, 2);
    srch.str("p25_a");
    srch.str("P25精準會");
    a.chClient.send(srch);
    const s293 = await a.chClient.waitOpcode(293);
    expect(s293.reader.u16()).toBe(1);
    expect(s293.reader.u32()).toBe(gid);
    expect(s293.reader.str()).toBe("P25精準會");
    expect(s293.reader.str()).toBe("p25_a");
    expect(s293.reader.u8()).toBe(1); // join_mode
    expect(s293.reader.u16()).toBe(12); // min_level (+0x54, NOT member_count!)
    expect(s293.reader.u32()).toBe(1); // member_count (+0x38, NOT mark 0x5678!)
    expect(s293.reader.str()).toBe("簡介25");
    expect(s293.reader.u32()).toBe(0); // points
    expect(s293.reader.u32()).toBe(1); // rank
    expect(s293.reader.u16()).toBe(1); // 1-based guildTier (GuildGrade0)
    expect(s293.reader.remaining).toBe(0);

    // 2) Guild master rename cascades to guilds.master_name + rejects control chars
    expect(srv.world.db.renameCharacter(chA.id, "bad\nname")).toBe(false);
    const renCard = srv.world.db.addInventoryItem(chA.id, 3003, 2);
    const ren = PacketWriter.withOpcode(287, 2);
    ren.u8(0);
    ren.str("p25_master");
    a.chClient.send(ren);
    expect((await a.chClient.waitOpcode(213)).reader.u8()).toBe(1);
    expect(srv.world.db.getInventoryItem(chA.id, renCard.uid)!.quantity).toBe(1);
    expect(srv.world.db.getGuildById(gid)!.master_name).toBe("p25_master");

    // 3) CS 4 & CS 35 & CS 2 & CS 36 enforce username length/control chars & 128-char password cap
    const rawLogin = await TestClient.open(srv.ports.loginTcp);
    const longId = PacketWriter.withOpcode(4, 2);
    longId.str("a".repeat(30)); longId.str("pw"); longId.str(""); longId.str(""); longId.str(""); longId.u8(0);
    rawLogin.send(longId);
    expect((await rawLogin.waitOpcode(6)).reader.u8()).toBe(1);

    const ctrlId = PacketWriter.withOpcode(4, 2);
    ctrlId.str("bad\x07id"); ctrlId.str("pw"); ctrlId.str(""); ctrlId.str(""); ctrlId.str(""); ctrlId.u8(0);
    rawLogin.send(ctrlId);
    expect((await rawLogin.waitOpcode(6)).reader.u8()).toBe(1);

    const longPwd35 = PacketWriter.withOpcode(35, 2);
    longPwd35.str("p25_longpw"); longPwd35.str("x".repeat(200)); longPwd35.str(""); longPwd35.str(""); longPwd35.str(""); longPwd35.u8(0);
    rawLogin.send(longPwd35);
    const s36 = await rawLogin.waitOpcode(36);
    expect(s36.reader.u8()).toBe(1);

    const longPwdLogin = PacketWriter.withOpcode(2, 2);
    longPwdLogin.u8(1);
    longPwdLogin.encStr("p25_a", ENC_STR_KEY_USER);
    longPwdLogin.encStr("x".repeat(200), ENC_STR_KEY_PASS);
    rawLogin.send(longPwdLogin);
    expect((await rawLogin.waitOpcode(4)).reader.u8()).toBe(1);
    rawLogin.close();

    // CS 36 password change rejects >128 chars
    const chgBad = PacketWriter.withOpcode(36, 2);
    chgBad.str("pw");
    chgBad.str("z".repeat(130));
    a.chClient.send(chgBad);
    expect((await a.chClient.waitOpcode(37)).reader.u8()).toBe(1);

    // 4) CS 339 truncated batch request (cnt=50000 with 0 strings) returns SC 300(0) cleanly without throwing
    const bad339 = PacketWriter.withOpcode(339, 2);
    bad339.u8(0);
    bad339.u32(gid);
    bad339.u16(50000);
    a.chClient.send(bad339);
    const s300 = await a.chClient.waitOpcode(300);
    expect(s300.reader.u8()).toBe(0);

    // 5) Reverse disconnect cleanup: departing proposer & guild inviter clear pending state on target
    const c = await loginAndEnterChannel(srv, "p25_c", "pw", 1);
    const prop = PacketWriter.withOpcode(307, 2);
    prop.u8(0); prop.str("p25_b"); prop.str("hi"); prop.u8(1);
    c.chClient.send(prop);
    await b.chClient.waitOpcode(251);
    const inv = PacketWriter.withOpcode(354, 2);
    inv.str("p25_master"); inv.str("p25_b");
    a.chClient.send(inv);
    await b.chClient.waitOpcode(311);
    const sessB = [...srv.world.sessions].find((s) => s.primary?.character.id === chB.id && s.service === "channel")!;
    expect(sessB.pendingProposals.has(chB.id)).toBe(true);
    expect(sessB.pendingGuildInvite).not.toBeNull();
    c.chClient.close();
    await Bun.sleep(40);
    expect(sessB.pendingProposals.has(chB.id)).toBe(false);

    // 6) Cross-socket CExchangeStage (CS 100) stack bait-and-switch blocked on commit
    const exA = await loginAndEnterChannel(srv, "p25_exa", "pw", 4);
    const exB = await loginAndEnterChannel(srv, "p25_exb", "pw", 4);
    const chExA = srv.world.db.getCharacterByNickname("p25_exa")!;
    const chExB = srv.world.db.getCharacterByNickname("p25_exb")!;
    const stackRow = srv.world.db.addInventoryItem(chExA.id, 1002, 5);
    srv.world.db.adjustLucci(chExB.id, 1000);
    const exBLucciStart = srv.world.db.getCharacterById(chExB.id)!.lucci;

    const mkEx = PacketWriter.withOpcode(75, 2);
    mkEx.u8(0); mkEx.str("P25交易"); mkEx.u8(1); mkEx.u8(0);
    exA.chClient.send(mkEx);
    const s82Ex = await exA.chClient.waitOpcode(82);
    expect(s82Ex.reader.u8()).toBe(0);
    s82Ex.reader.u8(); // isChatting
    const exRid = s82Ex.reader.u16();
    const exRkey = s82Ex.reader.u32();

    const jnEx = PacketWriter.withOpcode(76, 2);
    jnEx.u16(exRid); jnEx.u32(exRkey); jnEx.u8(0); jnEx.u8(1); jnEx.u8(0);
    exB.chClient.send(jnEx);
    await exB.chClient.waitOpcode(83);

    const offA = PacketWriter.withOpcode(100, 2);
    offA.u8(3); offA.u32(0); offA.u8(1); offA.u32(stackRow.uid); offA.raw(new Uint8Array(16));
    exA.chClient.send(offA);
    const s130A = await exB.chClient.waitOpcode(130);
    expect(s130A.reader.u8()).toBe(0); // slot 0
    expect(s130A.reader.u32()).toBe(0); // lucci
    expect(s130A.reader.u8()).toBe(1); // 1 offered stack item

    const offB = PacketWriter.withOpcode(100, 2);
    offB.u8(3); offB.u32(500); offB.u8(0);
    exB.chClient.send(offB);
    await exA.chClient.waitOpcode(130);

    // exB confirms first, then exA consumes 1 unit from stack via another socket before confirming!
    const cfm = PacketWriter.withOpcode(100, 2);
    cfm.u8(4);
    exB.chClient.send(cfm);
    await exA.chClient.waitOpcode(129);
    await exB.chClient.waitOpcode(129); // exB's own ExConfirm (4) echo
    expect(srv.world.db.consumeOneInventoryItem(chExA.id, stackRow.uid)).toBe(true);
    exA.chClient.send(cfm);
    const aborted = await exB.chClient.waitOpcode(129);
    expect(aborted.reader.u8()).toBe(6); // ExCanceled — bait-and-switch blocked!
    expect(srv.world.db.getCharacterById(chExB.id)!.lucci).toBe(exBLucciStart);
    expect(srv.world.db.getInventoryItem(chExA.id, stackRow.uid)!.quantity).toBe(4);
    exA.chClient.close();
    exB.chClient.close();

    // 7) Orphan 0-player room reaper reclaims stale empty rooms without harming active rooms
    const orphan = srv.world.createRoom({
      channelId: 2,
      channelType: 10,
      kind: "battle",
      title: "orphan_pk",
      password: "",
      gameMode: 0,
      roomOption: 0,
      mapId: 1,
    })!;
    orphan.createdAt = Date.now() - 120_000;
    expect(srv.world.reapOrphanRooms(60_000)).toBeGreaterThanOrEqual(1);
    expect(srv.world.getRoom(2, orphan.roomId)).toBeUndefined();

    // 8) handleMarketEnter auto-reclaims expired listings + claimable Lucci clamped to u32 max
    const expInv = srv.world.db.addInventoryItem(chB.id, 1002, 1);
    const expListing = srv.world.db.createMarketListing(chB.id, expInv.uid, 300, 1, 0)!;
    srv.world.db.db.query("UPDATE market_listings SET expires_at = ? WHERE id = ?").run(Date.now() - 1000, expListing.id);
    const shopB = await TestClient.open(srv.ports.shopTcp);
    const sa = PacketWriter.withOpcode(6, 2);
    sa.u8(1); sa.str("p25_b"); sa.u32(b.authKey);
    shopB.send(sa);
    await shopB.waitOpcode(64);
    shopB.send(PacketWriter.withOpcode(321, 2));
    await shopB.waitOpcode(291);
    const afterReclaim = srv.world.db.getInventory(chB.id).filter((it) => it.item_id === 1002);
    expect(afterReclaim.length).toBeGreaterThanOrEqual(1);
    shopB.close();

    // 9) Battle anti-spoof: CS 107 empty/closed slot bomb, room.bombs cap (<=512), CS 145 respawn, CS 139/140 paint/capture
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("p25_battle"); cr.str(""); cr.u8(0); cr.u8(0); cr.u8(0); cr.u8(0);
    a.chClient.send(cr);
    const s82 = await a.chClient.waitOpcode(82);
    expect(s82.reader.u8()).toBe(0);
    const rid = s82.reader.u16();
    const rkey = s82.reader.u32();

    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(rid); jn.u32(rkey); jn.str(""); jn.u8(1); jn.u8(0);
    b.chClient.send(jn);
    await b.chClient.waitOpcode(83);

    const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(1);
    b.chClient.send(rdy);
    await Bun.sleep(20);

    const stG = PacketWriter.withOpcode(93, 2);
    stG.u32(1); stG.u32(0); stG.u8(0); stG.u32(1);
    a.chClient.send(stG);
    await a.chClient.waitOpcode(115);
    await b.chClient.waitOpcode(115);

    const ack = PacketWriter.withOpcode(130, 2); ack.u8(0);
    a.chClient.send(ack); b.chClient.send(ack);
    await a.chClient.waitOpcode(137);
    await b.chClient.waitOpcode(137);

    // Spoof empty slot 5 on CS 107 -> dropped!
    const badBomb = PacketWriter.withOpcode(107, 2);
    badBomb.u16(1); badBomb.u8(5); badBomb.u32(1); badBomb.u8(3); badBomb.u8(3); badBomb.u8(0); badBomb.u8(1);
    b.chClient.send(badBomb);
    await expectNoOp(a.chClient, 140, 50);

    // Spoof opponent slot 0 on CS 145 (respawn), CS 139 (paint), CS 140 (territory) -> all dropped!
    const badResp = PacketWriter.withOpcode(145, 2); badResp.u8(0);
    b.chClient.send(badResp);
    await expectNoOp(a.chClient, 155, 45);

    const badPaint = PacketWriter.withOpcode(139, 2); badPaint.u8(0); badPaint.u8(1); badPaint.u8(2); badPaint.u8(2);
    b.chClient.send(badPaint);
    await expectNoOp(a.chClient, 181, 45);

    const badCap = PacketWriter.withOpcode(140, 2); badCap.u8(0); badCap.u8(1); badCap.u8(2); badCap.u8(2); badCap.u8(0);
    b.chClient.send(badCap);
    await expectNoOp(a.chClient, 182, 45);

    // Legitimate CS 139 paint on own slot 1 succeeds
    const okPaint = PacketWriter.withOpcode(139, 2); okPaint.u8(1); okPaint.u8(1); okPaint.u8(4); okPaint.u8(5);
    b.chClient.send(okPaint);
    const s181 = await a.chClient.waitOpcode(181);
    expect(s181.reader.u8()).toBe(1);
    expect([s181.reader.u8(), s181.reader.u8(), s181.reader.u8()]).toEqual([4, 5, 1]);

    // Bomb tracking cap: verify room.bombs never exceeds 512
    const rm = srv.world.getRoom(1, rid)!;
    for (let i = 1; i <= 512; i++) {
      rm.bombs.set(i + 1000, { bombId: i + 1000, ownerSlot: 0, x: 1, y: 1, style: 0, flags: 1, placedAt: Date.now() });
    }
    const okBomb = PacketWriter.withOpcode(107, 2);
    okBomb.u16(1); okBomb.u8(0); okBomb.u32(99); okBomb.u8(2); okBomb.u8(2); okBomb.u8(0); okBomb.u8(1);
    a.chClient.send(okBomb);
    await b.chClient.waitOpcode(140);
    expect(rm.bombs.size).toBe(512);

    a.chClient.close();
    await Bun.sleep(40);
    expect(sessB.pendingGuildInvite).toBeNull();
    b.chClient.close();
    await Bun.sleep(25);
  });

  test("42. Phase 26 audit remediation: item roles, quest/qmark/mega/couple/guild guards, CS 81 pwd, CS 113/145/146/134, service isolation, token TTL & dupe kick, Square PK/bomb/domino/389, market tabs & custom_text, SC 73 PII, 10-slot & anti-suicide, MAX_U32, NaN env", async () => {
    const expectNoOp = async (cli: TestClient, op: number, ms = 45) => {
      let saw = false;
      try {
        await cli.waitOpcode(op, ms);
        saw = true;
      } catch {
        saw = false;
      }
      expect(saw).toBe(false);
    };

    // 1) Catalog metadata invariants: 19 items, 2003 cat=10, guild tickets 3002(attr1=0)/3004(attr1=2), ASCII resourceName
    expect(DEFAULT_SHOP_ITEMS.length).toBe(19);
    expect(SHOP_ITEM_MAP.get(2003)?.category).toBe(10);
    expect(SHOP_ITEM_MAP.get(3002)?.category).toBe(39);
    expect(SHOP_ITEM_MAP.get(3002)?.attr1).toBe(0);
    expect(SHOP_ITEM_MAP.get(3002)?.role).toBe("guild_mark");
    expect(SHOP_ITEM_MAP.get(3004)?.category).toBe(39);
    expect(SHOP_ITEM_MAP.get(3004)?.attr1).toBe(2);
    expect(SHOP_ITEM_MAP.get(3004)?.role).toBe("guild_limit");
    expect(SHOP_ITEM_MAP.get(4001)?.role).toBe("gacha_ticket");
    expect(SHOP_ITEM_MAP.get(4002)?.role).toBe("egg_hammer");
    for (const it of DEFAULT_SHOP_ITEMS) {
      expect(it.resourceName).toMatch(/^[A-Za-z0-9_/.-]+$/);
    }
    expect(itemCategoryToMarketTab(9).mainCat).toBe(1);
    expect(itemCategoryToMarketTab(10).mainCat).toBe(1);
    expect(itemCategoryToMarketTab(1).mainCat).toBe(2);

    // 2) config.ts NaN env var safety
    const oldMax = process.env.BNB_MAX_CONNECTIONS;
    process.env.BNB_MAX_CONNECTIONS = "not_a_number";
    try {
      expect(loadConfig().maxConnections).toBe(2048);
    } finally {
      if (oldMax === undefined) delete process.env.BNB_MAX_CONNECTIONS;
      else process.env.BNB_MAX_CONNECTIONS = oldMax;
    }

    // 3) writeMarketItem emits remainHours=0 for expired listings
    const mw = PacketWriter.withOpcode(283, 3);
    writeMarketItem(mw, {
      id: 1,
      seller_id: 1,
      seller_name: "s",
      item_id: 2001,
      main_cat: 1,
      sub_cat: 9,
      price: 500,
      quantity: 1,
      item_expire_ms: 0,
      status: 0,
      expires_at: Date.now() - 10_000,
      created_at: Date.now() - 20_000,
    });
    const mr = new PacketReader(mw.toBytes(), 3);
    mr.u16(); // opcode
    mr.u32(); // id
    mr.u32(); // item_id
    mr.str(); // seller_name
    mr.u32(); // price
    expect(mr.u16()).toBe(0); // remainHours == 0 when expired

    const a = await loginAndEnterChannel(srv, "p26_a", "pw26a");
    const b = await loginAndEnterChannel(srv, "p26_b", "pw26b");
    const chA = srv.db.getCharacterByNickname("p26_a")!;
    const chB = srv.db.getCharacterByNickname("p26_b")!;

    // 4) Arbitrary-item consumption blocked in CS 310/315/377/383 + expired ticket rejected
    const needle = srv.db.addInventoryItem(chA.id, 5001, 5);
    const badGacha = PacketWriter.withOpcode(310, 2);
    badGacha.u32(needle.uid);
    a.chClient.send(badGacha);
    expect((await a.chClient.waitOpcode(255)).reader.u8()).toBe(0);
    expect(srv.db.getInventoryItem(chA.id, needle.uid)!.quantity).toBe(5);

    const badEgg = PacketWriter.withOpcode(315, 2);
    badEgg.u8(0); badEgg.u32(1); badEgg.u32(needle.uid); badEgg.u32(1); badEgg.u32(0);
    a.chClient.send(badEgg);
    expect((await a.chClient.waitOpcode(257)).reader.u8()).toBe(0);
    expect(srv.db.getInventoryItem(chA.id, needle.uid)!.quantity).toBe(5);

    // Expired gacha ticket rejected
    const expTicket = srv.db.addInventoryItem(chA.id, 4001, 1, Date.now() - 5_000);
    const expGacha = PacketWriter.withOpcode(310, 2);
    expGacha.u32(expTicket.uid);
    a.chClient.send(expGacha);
    expect((await a.chClient.waitOpcode(255)).reader.u8()).toBe(0);

    // CS 352 rejects guildId=0 for guildless player
    const badG352 = PacketWriter.withOpcode(352, 2);
    badG352.u32(0); badG352.u8(1); badG352.str("x"); badG352.u32(1); badG352.str("y");
    a.chClient.send(badG352);
    expect((await a.chClient.waitOpcode(312)).reader.u8()).toBe(0);

    // CS 342 guild create rejects control chars, charges 1000 Lucci on success
    const badGName = PacketWriter.withOpcode(342, 2);
    badGName.str("p26_a"); badGName.str("bad\x07guild"); badGName.str(""); badGName.str(""); badGName.str("");
    a.chClient.send(badGName);
    expect((await a.chClient.waitOpcode(296)).reader.u8()).toBe(0);

    const lucciBeforeGuild = srv.db.getCharacterById(chA.id)!.lucci;
    const mkG = PacketWriter.withOpcode(342, 2);
    mkG.str("p26_a"); mkG.str("P26護衛"); mkG.str("簡介"); mkG.str("公告"); mkG.str("P26");
    a.chClient.send(mkG);
    const g296 = await a.chClient.waitOpcode(296);
    expect(g296.reader.u8()).toBe(1);
    g296.reader.str();
    const gid = g296.reader.u32();
    expect(srv.db.getCharacterById(chA.id)!.lucci).toBe(lucciBeforeGuild - 1_000);

    // Arbitrary item (5001) rejected by CS 377 & CS 383
    const badMark = PacketWriter.withOpcode(377, 2);
    badMark.u32(needle.uid); badMark.u32(0x1111);
    a.chClient.send(badMark);
    expect((await a.chClient.waitOpcode(353)).reader.u8()).toBe(27);

    const badLim = PacketWriter.withOpcode(383, 2);
    badLim.u32(needle.uid);
    a.chClient.send(badLim);
    expect((await a.chClient.waitOpcode(356)).reader.u8()).toBe(27);

    // Guild internal RBAC: non-member B gets empty notice/board/members/search/pending-count
    srv.db.addGuildPost(gid, true, "p26_a", "密件", "僅限會員");
    const bNotice = PacketWriter.withOpcode(348, 2);
    bNotice.str("p26_b"); bNotice.u32(gid);
    b.chClient.send(bNotice);
    expect((await b.chClient.waitOpcode(305)).reader.u16()).toBe(0);

    const bBoard = PacketWriter.withOpcode(337, 2);
    bBoard.u32(gid); bBoard.u16(0);
    b.chClient.send(bBoard);
    const b294 = await b.chClient.waitOpcode(294);
    expect(b294.reader.u32()).toBe(0);
    expect(b294.reader.u16()).toBe(0);

    const bMem = PacketWriter.withOpcode(345, 2);
    bMem.u32(gid); bMem.u32(0); bMem.u32(10);
    b.chClient.send(bMem);
    expect((await b.chClient.waitOpcode(301)).reader.u16()).toBe(0);

    const bPend = PacketWriter.withOpcode(356, 2);
    bPend.u32(gid);
    b.chClient.send(bPend);
    expect((await b.chClient.waitOpcode(314)).reader.u32()).toBe(0);

    // 5) CS 44 unwhitelisted quest gives 0 Lucci; CS 72 megaphone charges 100 Lucci + 3s cooldown
    const lPreQ = srv.db.getCharacterById(chA.id)!.lucci;
    const fakeQ = PacketWriter.withOpcode(44, 2);
    fakeQ.u8(0); fakeQ.u32(9876); fakeQ.u32(0);
    a.chClient.send(fakeQ);
    await a.chClient.waitOpcode(248);
    expect(srv.db.getCharacterById(chA.id)!.lucci).toBe(lPreQ);

    const mega1 = PacketWriter.withOpcode(72, 2);
    mega1.u8(0); mega1.u8(1); mega1.u8(1); mega1.str("第一則");
    a.chClient.send(mega1);
    await b.chClient.waitOpcode(80);
    expect(srv.db.getCharacterById(chA.id)!.lucci).toBe(lPreQ - 100);
    // Second megaphone within 3s cooldown is dropped (and not charged)
    const mega2 = PacketWriter.withOpcode(72, 2);
    mega2.u8(0); mega2.u8(1); mega2.u8(1); mega2.str("洗頻");
    a.chClient.send(mega2);
    await expectNoOp(b.chClient, 80, 45);
    expect(srv.db.getCharacterById(chA.id)!.lucci).toBe(lPreQ - 100);

    // 6) CS 288 QMark 5s cooldown blocks back-to-back farming
    const lPreQm = srv.db.getCharacterById(chA.id)!.lucci;
    const qm1 = PacketWriter.withOpcode(288, 2);
    qm1.u8(0); qm1.u8(1);
    a.chClient.send(qm1);
    await a.chClient.waitOpcode(214);
    const lMidQm = srv.db.getCharacterById(chA.id)!.lucci;
    expect(lMidQm).toBeGreaterThan(lPreQm);
    const qm2 = PacketWriter.withOpcode(288, 2);
    qm2.u8(0); qm2.u8(1);
    a.chClient.send(qm2);
    await Bun.sleep(30);
    expect(srv.db.getCharacterById(chA.id)!.lucci).toBe(lMidQm);

    // 7) CS 66 -> SC 73 masks email when another player spoofs isSelf=1, shows email to true self
    const readEmailFrom73 = (pr: PacketReader): string => {
      expect(pr.u32()).toBe(1); // found
      const isSelfFlag = pr.u32();
      if (isSelfFlag) pr.u8(); // playerIdx
      pr.str(); pr.u8(); pr.str(); pr.str(); pr.u8();
      for (let i = 0; i < 6; i++) pr.u32();
      pr.u8(); pr.u32(); pr.str(); pr.u16(); pr.str();
      pr.u32(); pr.u32(); pr.u8();
      for (let i = 0; i < 7; i++) pr.u32();
      for (let i = 0; i < 10; i++) { pr.u32(); pr.u8(); pr.u32(); }
      pr.u32(); pr.u32();
      pr.str(); // region
      pr.u16();
      pr.str(); // intro
      return pr.str(); // email
    };
    srv.db.updateCharacterProfile(chA.id, { email: "secret_p26@example.com" });
    const spy = PacketWriter.withOpcode(66, 2);
    spy.str("p26_a"); spy.u8(1); spy.u8(0);
    b.chClient.send(spy);
    expect(readEmailFrom73((await b.chClient.waitOpcode(73)).reader)).toBe("");

    const selfQ = PacketWriter.withOpcode(66, 2);
    selfQ.str("p26_a"); selfQ.u8(1); selfQ.u8(0);
    a.chClient.send(selfQ);
    expect(readEmailFrom73((await a.chClient.waitOpcode(73)).reader)).toBe("secret_p26@example.com");

    // 8) CS 284 coupon brute-force sliding window (6 attempts allowed, 7th returns 3=InvalidForAWhileCoupon)
    let sawThrottle = false;
    for (let i = 0; i < 7; i++) {
      const cw = PacketWriter.withOpcode(284, 2);
      cw.str(`BAD_BRUTE_${i}`); cw.str("");
      b.chClient.send(cw);
      const code = (await b.chClient.waitOpcode(205)).reader.u8();
      if (i === 6) sawThrottle = code === 3;
    }
    expect(sawThrottle).toBe(true);

    // 9) CS 286 rejects expired & non-resellable items; CS 293 skips expired equipped items
    const expHat = srv.db.addInventoryItem(chA.id, 2001, 1, Date.now() - 10_000, "", 2);
    const sellExp = PacketWriter.withOpcode(286, 2);
    sellExp.u32(expHat.uid); sellExp.u32(expHat.item_id);
    a.chClient.send(sellExp);
    expect((await a.chClient.waitOpcode(212)).reader.u8()).toBe(1); // ResellItemFail
    expect(srv.db.getInventoryItem(chA.id, expHat.uid)).not.toBeNull();

    const w293 = PacketWriter.withOpcode(293, 2);
    w293.str("p26_a");
    b.chClient.send(w293);
    const r221 = await b.chClient.waitOpcode(221);
    r221.reader.u8(); // baseCount
    r221.reader.u16(); // charId
    r221.reader.u8(); // 0
    expect(r221.reader.u16()).toBe(0); // expired equipped hat excluded!

    // 10) UserMarket rejects unknown item ID (-14), maps mainCat to CA.exe 1/2, preserves custom_text on buy/cancel/reclaim
    const synth = srv.db.addInventoryItem(chA.id, 9988, 1);
    const badList = PacketWriter.withOpcode(329, 2);
    badList.u32(synth.uid); badList.u32(500);
    a.chClient.send(badList);
    expect(((await a.chClient.waitOpcode(284)).reader.u16() << 16) >> 16).toBe(-14);

    const tagged = srv.db.addInventoryItem(chA.id, 2001, 1, 0, "簽名帽子");
    const okList = PacketWriter.withOpcode(329, 2);
    okList.u32(tagged.uid); okList.u32(500);
    a.chClient.send(okList);
    expect((await a.chClient.waitOpcode(284)).reader.u16()).toBe(0);
    const lid = srv.db.getSellerActiveListingIds(chA.id)[0]!;
    expect(srv.db.getMarketListingById(lid)!.main_cat).toBe(1); // cat=9 -> tab 1 (Char)
    const buyM = PacketWriter.withOpcode(333, 2);
    buyM.u32(lid);
    b.chClient.send(buyM);
    expect((await b.chClient.waitOpcode(288)).reader.u16()).toBe(0);
    const bought = srv.db.getInventory(chB.id).find((r) => r.item_id === 2001 && r.custom_text === "簽名帽子");
    expect(bought).toBeDefined();

    // Cancel preserves custom_text
    const tagged2 = srv.db.addInventoryItem(chA.id, 2002, 1, 0, "取消保留");
    const l2 = srv.db.createMarketListing(chA.id, tagged2.uid, 1, 9, 300)!;
    expect(srv.db.cancelMarketListing(chA.id, l2.id).ok).toBe(true);
    expect(srv.db.getInventory(chA.id).some((r) => r.item_id === 2002 && r.custom_text === "取消保留")).toBe(true);

    // Expire reclaim preserves custom_text
    const tagged3 = srv.db.addInventoryItem(chA.id, 2002, 1, 0, "過期保留");
    const l3 = srv.db.createMarketListing(chA.id, tagged3.uid, 1, 9, 300)!;
    srv.db.db.query("UPDATE market_listings SET expires_at = ? WHERE id = ?").run(Date.now() - 1000, l3.id);
    expect(srv.db.reclaimExpiredMarketListings()).toBeGreaterThanOrEqual(1);
    expect(srv.db.getInventory(chA.id).some((r) => r.item_id === 2002 && r.custom_text === "過期保留")).toBe(true);

    // claimMarketProceeds protects against MAX_U32 overflow
    const savedLucci = srv.db.getCharacterById(chA.id)!.lucci;
    srv.db.db.query("UPDATE characters SET lucci = ? WHERE id = ?").run(MAX_U32 - 100, chA.id);
    const partial = srv.db.claimMarketProceeds(chA.id, 500);
    expect(partial.claimed).toBe(0);
    expect(partial.remaining).toBe(500);
    srv.db.db.query("UPDATE characters SET lucci = ? WHERE id = ?").run(savedLucci, chA.id);

    // 11) CS 81 password room bypass blocked; CS 113 subType=4 instakill spoof blocked; CS 146 pre-settle & CS 145 dead non-host respawn blocked
    const mkRoom = PacketWriter.withOpcode(75, 2);
    mkRoom.str("密碼房26"); mkRoom.str("secret"); mkRoom.u8(0); mkRoom.u8(1); mkRoom.u8(0); mkRoom.u32(1);
    a.chClient.send(mkRoom);
    const r82 = await a.chClient.waitOpcode(82);
    r82.reader.u8();
    const rid = r82.reader.u16();
    const rkey = r82.reader.u32();

    // Uninvited B cannot bypass password via CS 81!
    const bypass = PacketWriter.withOpcode(81, 2);
    bypass.u16(rid); bypass.u32(rkey);
    b.chClient.send(bypass);
    await expectNoOp(b.chClient, 83, 45);
    const rm = srv.world.getRoom(1, rid)!;
    expect(rm.slots.filter((s) => s.state === "player").length).toBe(1);

    // B joins legitimately with password
    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(rid); jr.u32(rkey); jr.str("secret"); jr.u8(1); jr.u8(1);
    b.chClient.send(jr);
    await b.chClient.waitOpcode(83);

    // Start game
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(1); sg.u32(0); sg.u8(0); sg.u32(1);
    a.chClient.send(sg);
    await a.chClient.waitOpcode(115);
    await b.chClient.waitOpcode(115);

    // Non-host B spoofing CS 113 subType=4 to instakill host slot 0 is dropped!
    const spoofKill = PacketWriter.withOpcode(113, 2);
    spoofKill.u8((4 << 4) | 0); spoofKill.u16(10); spoofKill.u16(10); spoofKill.u8(1); spoofKill.u8(0);
    b.chClient.send(spoofKill);
    await expectNoOp(a.chClient, 147, 45);
    expect(rm.slots[0]!.alive).toBe(true);
    expect(rm.matchSettled).toBe(false);

    // Premature CS 146 before settlement is ignored
    const earlyAck = PacketWriter.withOpcode(146, 2); earlyAck.u8(1);
    a.chClient.send(earlyAck);
    b.chClient.send(earlyAck);
    await expectNoOp(a.chClient, 156, 45);
    expect(rm.isPlaying).toBe(true);

    // CS 134 rejects out-of-bounds tileX >= 32
    const badBrick = PacketWriter.withOpcode(134, 2);
    badBrick.u8(1); badBrick.u32(0); badBrick.u32(0); badBrick.u8(2); badBrick.u8(99);
    a.chClient.send(badBrick);
    await expectNoOp(b.chClient, 173, 45);

    // Non-host dead player cannot self-respawn via CS 145 in normal mode (gameMode=0)
    rm.slots[1]!.alive = false;
    const selfResp = PacketWriter.withOpcode(145, 2); selfResp.u8(1);
    b.chClient.send(selfResp);
    await expectNoOp(a.chClient, 155, 45);
    expect(rm.slots[1]!.alive).toBe(false);
    rm.slots[1]!.alive = true;

    // 10-slot match reward applies DB reward to slot 8 while SC 151 stays 8 entries
    const c = await loginAndEnterChannel(srv, "p26_c", "pw26c");
    const chC = srv.db.getCharacterByNickname("p26_c")!;
    const expCBefore = srv.db.getCharacterById(chC.id)!.exp;
    if (rm.slots.length > 8) {
      rm.slots[8]!.state = "player";
      rm.slots[8]!.charId = chC.id;
      rm.slots[8]!.authKey = c.authKey;
      rm.slots[8]!.teamId = 0;
      rm.slots[8]!.alive = true;
    }
    const realKill = PacketWriter.withOpcode(113, 2);
    realKill.u8((4 << 4) | 1); realKill.u16(10); realKill.u16(10); realKill.u8(0); realKill.u8(0);
    b.chClient.send(realKill); // victim self-report -> settles!
    await a.chClient.waitOpcode(151);
    if (rm.slots.length > 8) {
      expect(srv.db.getCharacterById(chC.id)!.exp).toBeGreaterThan(expCBefore);
    }
    a.chClient.send(PacketWriter.withOpcode(78, 2));
    b.chClient.send(PacketWriter.withOpcode(78, 2));
    await Bun.sleep(20);

    // Solo single-player instant suicide earns 0 EXP/Lucci
    const expSolo0 = srv.db.getCharacterById(chC.id)!.exp;
    const lucciSolo0 = srv.db.getCharacterById(chC.id)!.lucci;
    const mkSolo = PacketWriter.withOpcode(75, 2);
    mkSolo.str("單人自殺"); mkSolo.str(""); mkSolo.u8(0); mkSolo.u8(1); mkSolo.u8(0); mkSolo.u32(1);
    c.chClient.send(mkSolo);
    await c.chClient.waitOpcode(82);
    const sgSolo = PacketWriter.withOpcode(93, 2);
    sgSolo.u32(1); sgSolo.u32(0); sgSolo.u8(0); sgSolo.u32(1);
    c.chClient.send(sgSolo);
    await c.chClient.waitOpcode(115);
    const dieSolo = PacketWriter.withOpcode(113, 2);
    dieSolo.u8((4 << 4) | 0); dieSolo.u16(5); dieSolo.u16(5); dieSolo.u8(0xff); dieSolo.u8(0);
    c.chClient.send(dieSolo);
    await c.chClient.waitOpcode(151);
    expect(srv.db.getCharacterById(chC.id)!.exp).toBe(expSolo0);
    expect(srv.db.getCharacterById(chC.id)!.lucci).toBe(lucciSolo0);
    c.chClient.send(PacketWriter.withOpcode(78, 2));

    // 12) Service isolation: login rejects CS 75; channel rejects CS 3 & CS 366; shop rejects CS 75
    const rawLogin = await TestClient.open(srv.ports.loginTcp);
    const badOnLogin = PacketWriter.withOpcode(75, 2);
    badOnLogin.str("x"); badOnLogin.str(""); badOnLogin.u8(0); badOnLogin.u8(1); badOnLogin.u8(0); badOnLogin.u32(1);
    rawLogin.send(badOnLogin);
    await expectNoOp(rawLogin, 82, 40);
    rawLogin.close();

    const badDupOnCh = PacketWriter.withOpcode(3, 2); badDupOnCh.str("p26_a");
    a.chClient.send(badDupOnCh);
    await expectNoOp(a.chClient, 5, 40);

    a.chClient.send(PacketWriter.withOpcode(366, 2));
    await expectNoOp(a.chClient, 328, 40);

    // 13) Auth token TTL expiry check + duplicate same-service session kick
    const d = await loginAndEnterChannel(srv, "p26_d", "pw26d");
    const dTok = srv.world.authTokens.get(d.authKey)!;
    dTok.issuedAt = Date.now() - AUTH_TOKEN_TTL_MS - 10_000;
    const staleSock = await TestClient.open(srv.ports.channelTcp);
    const s6 = PacketWriter.withOpcode(6, 2);
    s6.u8(1); s6.str("p26_d"); s6.u32(d.authKey);
    staleSock.send(s6);
    expect((await staleSock.waitOpcode(14)).reader.u8()).toBe(2);
    staleSock.close();
    d.chClient.close();

    // 14) Square: redirect saves previousChannelId, double CS 6 doesn't leak slots, unsolicited CS 380 reject dropped,
    //     CS 375 overlap -> SC 344(1), CS 369 registers bomb fuse timer, CS 390 cooldown + reserved room, CS 389 leaves Square
    a.chClient.send(PacketWriter.withOpcode(388, 2));
    await a.chClient.waitOpcode(373);
    expect(srv.world.authTokens.get(a.authKey)!.previousChannelId).toBe(1);

    const sqA = await TestClient.open(srv.ports.squareTcp);
    const authSq = (cli: TestClient, nick: string, key: number) => {
      const w = PacketWriter.withOpcode(6, 2);
      w.u8(1); w.str(nick); w.u32(key);
      cli.send(w);
    };
    const sqCount0 = srv.world.squarePlayers.size;
    authSq(sqA, "p26_a", a.authKey);
    await sqA.waitOpcode(327);
    expect(srv.world.squarePlayers.size).toBe(sqCount0 + 1);
    // Double CS 6 on same socket does NOT leak a slot
    authSq(sqA, "p26_a", a.authKey);
    await sqA.waitOpcode(327);
    expect(srv.world.squarePlayers.size).toBe(sqCount0 + 1);

    const sqB = await TestClient.open(srv.ports.squareTcp);
    authSq(sqB, "p26_b", b.authKey);
    await sqB.waitOpcode(327);
    const slotA = [...srv.world.squarePlayers.values()].find((s) => s.charId === chA.id)!.slotIdx;
    const slotB = [...srv.world.squarePlayers.values()].find((s) => s.charId === chB.id)!.slotIdx;

    // Unsolicited CS 380 reject spam (no pending CS 379) is dropped silently
    const spamRej = PacketWriter.withOpcode(380, 2);
    spamRej.u16(slotB); spamRej.u16(slotA); spamRej.u8(3);
    sqB.send(spamRej);
    await expectNoOp(sqA, 351, 45);

    // Overlapping domino start -> SC 344(1)
    const dom1 = PacketWriter.withOpcode(375, 2); dom1.u16(slotA); dom1.u8(12); dom1.u8(13);
    sqA.send(dom1);
    await sqA.waitOpcode(346);
    const domDup = PacketWriter.withOpcode(375, 2); domDup.u16(slotA); domDup.u8(12); domDup.u8(13);
    sqA.send(domDup);
    expect((await sqA.waitOpcode(344)).reader.u8()).toBe(1);

    // CS 369 registers Square bomb detonation timer
    const sqBomb = PacketWriter.withOpcode(369, 2);
    sqBomb.u16(slotA); sqBomb.u32(77); sqBomb.u8(12); sqBomb.u8(13); sqBomb.u8(0); sqBomb.u8(1);
    sqA.send(sqBomb);
    await sqA.waitOpcode(340);
    expect(srv.world.squareBombTimers.size).toBeGreaterThanOrEqual(1);

    // CS 390 room shortcut emits SC 352, records reservation, and throttles immediate repeat
    sqA.send(PacketWriter.withOpcode(390, 2));
    const p352 = await sqA.waitOpcode(352);
    const pkRid = p352.reader.u16();
    const pkRkey = p352.reader.u32();
    expect(srv.world.squareReservedRooms.has(`${pkRid}:${pkRkey}`)).toBe(true);
    sqA.send(PacketWriter.withOpcode(390, 2));
    await expectNoOp(sqA, 352, 45);

    // CS 389 leaves Square cleanly and broadcasts SC 331 to sqB
    sqA.send(PacketWriter.withOpcode(389, 2));
    await sqA.waitOpcode(13);
    expect((await sqB.waitOpcode(331)).reader.u16()).toBe(slotA);

    // 15) adminCli reset-password produces Argon2id parity
    await runAdminCommand(srv.db, ["reset-password", "p26_a", "newArgonPw99"]);
    const freshAccA = srv.db.getAccountById(chA.account_id)!;
    expect(freshAccA.password_hash.startsWith("$argon2id$")).toBe(true);
    expect(await srv.db.verifyAccountPassword(chA.account_id, "newArgonPw99")).toBe(true);

    sqA.close();
    sqB.close();
    a.chClient.close();
    b.chClient.close();
    c.chClient.close();
    srv.world.clearSquareBombTimers();
    await Bun.sleep(25);
  });

  test("43. Phase 27 hardening: market >u32 proceeds, UDP relay idle block, 2P login atomicity/rate-limit, 2P host delegation, bomb/kill auth, truncated frames & tracker pruning", async () => {
    const expectNoOp = async (cli: TestClient, op: number, ms = 45): Promise<void> => {
      let saw = false;
      try {
        await cli.waitOpcode(op, ms);
        saw = true;
      } catch {
        saw = false;
      }
      expect(saw).toBe(false);
    };

    const a = await loginAndEnterChannel(srv, "p27_a", "passA123");
    const b = await loginAndEnterChannel(srv, "p27_b", "passB123");
    const chA = srv.db.getCharacterByNickname("p27_a")!;
    const chB = srv.db.getCharacterByNickname("p27_b")!;

    // 1) Database null guards & claimMarketProceeds > MAX_U32 preservation
    expect(srv.db.adjustCash(999_999_999, 500)).toBe(0);
    expect(srv.db.adjustLucci(999_999_999, 500)).toBe(0);
    expect(srv.db.applyMatchReward(999_999_999, "win", 100, 100, 1)).toBeNull();

    const nowMs = Date.now();
    srv.db.db.query("UPDATE characters SET lucci = 0 WHERE id = ?").run(chA.id);
    srv.db.db
      .query(
        `INSERT INTO market_listings (seller_id, item_id, main_cat, sub_cat, price, status, expires_at, created_at)
         VALUES (?, 1001, 2, 1, 3000000000, 1, ?, ?), (?, 1001, 2, 1, 3000000000, 1, ?, ?)`,
      )
      .run(chA.id, nowMs + 86_400_000, nowMs, chA.id, nowMs + 86_400_000, nowMs);

    const claim1 = srv.db.claimMarketProceeds(chA.id, 0);
    expect(claim1.claimed).toBe(MAX_U32);
    // Remaining proceeds MUST NOT be wiped: 6_000_000_000 - 4_294_967_295 = 1_705_032_705
    const rawRem = (
      srv.db.db
        .query("SELECT COALESCE(SUM(price), 0) AS s FROM market_listings WHERE seller_id = ? AND status = 1")
        .get(chA.id) as { s: number }
    ).s;
    expect(rawRem).toBe(6_000_000_000 - MAX_U32);
    expect(claim1.remaining).toBe(rawRem);
    // Clean up test listings & restore normal wallet
    srv.db.db.query("DELETE FROM market_listings WHERE seller_id = ?").run(chA.id);
    srv.db.db.query("UPDATE characters SET lucci = 50000 WHERE id = ?").run(chA.id);

    // 2) UDP relay blocks idle Lobby/Square peers and >2048 B packets; permits same-room peers
    const wrapRelay = (srcKey: number, dstKey: number, payload: Uint8Array): Uint8Array => {
      const inner = new Uint8Array(8 + payload.length);
      const dv = new DataView(inner.buffer);
      dv.setUint32(0, srcKey, false);
      dv.setUint32(4, dstKey, false);
      inner.set(payload, 8);
      return encodeMtUdpFrame(inner);
    };
    const rxB: Uint8Array[] = [];
    const sockA = await Bun.udpSocket({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
    const sockB = await Bun.udpSocket({
      hostname: "127.0.0.1",
      port: 0,
      socket: { data(_s, buf) { rxB.push(new Uint8Array(buf)); } },
    });
    // Register peer B endpoint via self-ping
    sockB.send(wrapRelay(b.authKey, b.authKey, new Uint8Array([1])), srv.ports.udpRelay, "127.0.0.1");
    await Bun.sleep(25);
    rxB.length = 0;
    // Neither A nor B is in a room -> idle-peer relay MUST be dropped
    sockA.send(wrapRelay(a.authKey, b.authKey, new Uint8Array([0xaa, 0xbb])), srv.ports.udpRelay, "127.0.0.1");
    await Bun.sleep(40);
    expect(rxB.length).toBe(0);

    // 3) Create room & test pre-parse eviction guard + mid-match title edit + control-char stripping
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("P27\x07Room"); mk.str(""); mk.u8(0); mk.u8(1); mk.u8(0); mk.u32(1);
    a.chClient.send(mk);
    const p82 = await a.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0);
    const rid = p82.reader.u16();
    const rkey = p82.reader.u32();
    const room = srv.world.getRoom(1, rid)!;
    expect(room.title).toBe("P27Room");

    // Truncated CS 75 & CS 80 must NOT evict A from room
    a.chClient.send(PacketWriter.withOpcode(75, 2));
    a.chClient.send(PacketWriter.withOpcode(80, 2));
    await Bun.sleep(25);
    const sessA = [...srv.world.sessions].find((s) => s.service === "channel" && s.primary?.authKey === a.authKey)!;
    expect(sessA.roomId).toBe(rid);

    // Pre-match CS 83 strips control chars
    const upPre = PacketWriter.withOpcode(83, 2);
    upPre.str("Clean\x1bTitle\x01"); upPre.str("");
    a.chClient.send(upPre);
    await a.chClient.waitOpcode(94);
    expect(room.title).toBe("CleanTitle");

    // B joins same room -> UDP relay now succeeds for small packets, drops >2048 B
    const jn = PacketWriter.withOpcode(76, 2);
    jn.u16(rid); jn.u32(rkey); jn.str(""); jn.u8(1); jn.u8(1);
    b.chClient.send(jn);
    await b.chClient.waitOpcode(83);
    sockA.send(wrapRelay(a.authKey, b.authKey, new Uint8Array([0xde, 0xad])), srv.ports.udpRelay, "127.0.0.1");
    await Bun.sleep(40);
    expect(rxB.length).toBeGreaterThanOrEqual(1);
    const countAfterValid = rxB.length;
    const oversized = new Uint8Array(2050);
    oversized.set(wrapRelay(a.authKey, b.authKey, new Uint8Array([0xfe])), 0);
    sockA.send(oversized, srv.ports.udpRelay, "127.0.0.1");
    await Bun.sleep(40);
    expect(rxB.length).toBe(countAfterValid);
    sockA.close();
    sockB.close();

    // 4) Start match: mid-match CS 83 ignored; non-host CS 109 blocked; delegated 2P host works; kill credit requires opposing occupied slot
    const rdyB = PacketWriter.withOpcode(85, 2);
    rdyB.u8((1 << 4) | 1);
    b.chClient.send(rdyB);
    await Bun.sleep(20);
    const sg = PacketWriter.withOpcode(93, 2);
    sg.u32(1); sg.u32(0); sg.u8(0); sg.u32(1);
    a.chClient.send(sg);
    await a.chClient.waitOpcode(115);
    await b.chClient.waitOpcode(115);
    expect(room.isPlaying).toBe(true);

    // Mid-match CS 83 must be rejected
    const upMid = PacketWriter.withOpcode(83, 2);
    upMid.str("HackedMidMatch"); upMid.str("");
    a.chClient.send(upMid);
    await expectNoOp(a.chClient, 94, 40);
    expect(room.title).toBe("CleanTitle");

    // Place a bomb owned by slot 0 (A) -> non-host B cannot explode it via CS 109
    room.bombs.set(555, { bombId: 555, ownerSlot: 0, x: 3, y: 3, style: 0, flags: 2, placedAt: Date.now() });
    const badPop = PacketWriter.withOpcode(109, 2);
    badPop.u16(555);
    b.chClient.send(badPop);
    await expectNoOp(a.chClient, 139, 40);
    expect(room.bombs.has(555)).toBe(true);

    // Simulate 2P delegated host: session A owns slot 2 as room.hostSlot while sessA.slotIdx remains 0
    const origSlot2 = { ...room.slots[2]! };
    room.slots[2]!.state = "player";
    room.slots[2]!.session = sessA;
    room.slots[2]!.playerIdx = 1;
    room.slots[2]!.charId = chA.id;
    room.slots[2]!.teamId = 0; // same team as slot 0
    room.slots[2]!.alive = true;
    room.hostSlot = 2;

    // Delegated host session A CAN send CS 132 (drop items -> SC 172 with ownerSlot = room.hostSlot = 2)
    const drop = PacketWriter.withOpcode(132, 2);
    drop.u16(1); drop.u16(1); drop.u8(1); drop.u8(1); drop.u8(4); drop.u8(5);
    a.chClient.send(drop);
    const p172 = await a.chClient.waitOpcode(172);
    expect(p172.reader.u16()).toBe(1);
    expect(p172.reader.u16()).toBe(1);
    expect(p172.reader.u8()).toBe(2);

    // Delegated host session A CAN explode bomb 555
    const okPop = PacketWriter.withOpcode(109, 2);
    okPop.u16(555);
    a.chClient.send(okPop);
    await a.chClient.waitOpcode(139);
    expect(room.bombs.has(555)).toBe(false);

    // Same-team kill (slot 2 killed by slot 0, both team 0) must NOT credit killer.kills
    const killsBefore = room.slots[0]!.kills;
    const tk = PacketWriter.withOpcode(113, 2);
    tk.u8((4 << 4) | 2); // subType=4 (die), victim=slot 2
    tk.u16(100); tk.u16(100);
    tk.u8(0); tk.u8(0); // killerSlot = 0 (same team 0!), dropCnt = 0
    a.chClient.send(tk);
    await a.chClient.waitOpcode(147);
    expect(room.slots[0]!.kills).toBe(killsBefore);

    // Restore slot 2 & hostSlot before settling opposing kill (slot 1 killed by slot 0, team 1 vs team 0)
    Object.assign(room.slots[2]!, origSlot2);
    room.hostSlot = 0;
    const oppKill = PacketWriter.withOpcode(113, 2);
    oppKill.u8((4 << 4) | 1); // subType=4 (die), victim=slot 1 (team 1)
    oppKill.u16(120); oppKill.u16(120);
    oppKill.u8(0); oppKill.u8(0); // killerSlot = 0 (team 0), dropCnt = 0
    a.chClient.send(oppKill);
    await a.chClient.waitOpcode(151);
    expect(room.slots[0]!.kills).toBe(killsBefore + 1);

    // Leave room cleanly (CS 78)
    a.chClient.send(PacketWriter.withOpcode(78, 2));
    b.chClient.send(PacketWriter.withOpcode(78, 2));
    await Bun.sleep(25);

    // 5) CS 287 rename card length cap (>24 chars rejected in BOTH [u8, str] and [u32 uid, str] forms, no RangeError, card NOT consumed)
    const renCard = srv.db.addInventoryItem(chA.id, 3003, 1, 0);
    const longRenUid = PacketWriter.withOpcode(287, 2);
    longRenUid.u32(renCard.uid); longRenUid.str("a".repeat(25));
    a.chClient.send(longRenUid);
    expect((await a.chClient.waitOpcode(213)).reader.u8()).toBe(0);
    const longRenIdx = PacketWriter.withOpcode(287, 2);
    longRenIdx.u8(0); longRenIdx.str("b".repeat(25));
    a.chClient.send(longRenIdx);
    expect((await a.chClient.waitOpcode(213)).reader.u8()).toBe(0);
    expect(srv.db.getInventoryItem(chA.id, renCard.uid)).not.toBeNull();

    // 6) Byte-budget cap on SC 243 (memos) & SC 204 (gifts) — always < MAX_RX_PACKET_LEN (actively triggers truncation)
    const bigMsg = "漢".repeat(300); // 600 CP950 bytes each -> 230 rows ~= 138 KB > 130 KB cap
    for (let i = 0; i < 40; i++) {
      srv.db.addMemo(chA.id, "sender", bigMsg);
    }
    for (let i = 0; i < 230; i++) {
      srv.db.addGift(chA.id, "sender", 1001, 1, bigMsg);
    }
    const reqMemos = PacketWriter.withOpcode(301, 2);
    reqMemos.str(chA.nickname); reqMemos.u8(0);
    a.chClient.send(reqMemos);
    const p243 = await a.chClient.waitOpcode(243);
    expect(p243.raw.byteLength).toBeLessThan(MAX_RX_PACKET_LEN);
    a.chClient.send(PacketWriter.withOpcode(288, 2));
    const p204 = await a.chClient.waitOpcode(204);
    expect(p204.raw.byteLength).toBeLessThan(MAX_RX_PACKET_LEN);
    // sub_619D29 (L476242): outer u8 is localPlayerCnt (1|2), inner u8 is giftCnt for that player
    expect(p204.reader.u8()).toBe(1);
    const giftCnt204 = p204.reader.u8();
    expect(giftCnt204).toBeGreaterThan(0);
    expect(giftCnt204).toBeLessThan(230);
    srv.db.deleteAllMemos(chA.id);
    srv.db.db.query("DELETE FROM gifts WHERE to_char_id = ?").run(chA.id);

    // 7) Square bomb timer cap (MAX_SQUARE_BOMBS = 256) + auto-clear on empty Square
    const sq = await TestClient.open(srv.ports.squareTcp);
    const authSq = PacketWriter.withOpcode(6, 2);
    authSq.u8(1); authSq.str("p27_a"); authSq.u32(a.authKey);
    sq.send(authSq);
    await sq.waitOpcode(327);
    const sqSlot = [...srv.world.squarePlayers.values()].find((s) => s.charId === chA.id)!.slotIdx;
    // Pre-fill 256 synthetic timer handles to verify cap drops #257
    srv.world.clearSquareBombTimers();
    for (let i = 1; i <= 256; i++) {
      const t = setTimeout(() => {}, 60_000);
      t.unref?.();
      srv.world.squareBombTimers.set(900_000 + i, t);
    }
    const bomb257 = PacketWriter.withOpcode(369, 2);
    bomb257.u16(sqSlot); bomb257.u32(1); bomb257.u8(5); bomb257.u8(5); bomb257.u8(0); bomb257.u8(1);
    sq.send(bomb257);
    await expectNoOp(sq, 340, 40);
    expect(srv.world.squareBombTimers.size).toBe(256);
    // Truncated CS 371 in Square does not crash socket
    sq.send(PacketWriter.withOpcode(371, 2));
    // Leaving Square when last player clears all bomb timers
    sq.send(PacketWriter.withOpcode(389, 2));
    await sq.waitOpcode(13);
    expect(srv.world.squareBombTimers.size).toBe(0);
    sq.close();

    // 8) Truncated 0-byte frames across hardened Channel opcodes keep session alive without RangeError
    for (const op of [25, 29, 70, 71, 83, 89, 90, 109, 123, 124, 138, 300, 301, 302, 307, 308, 309, 336, 338, 339, 343, 347, 393]) {
      a.chClient.send(PacketWriter.withOpcode(op, 2));
    }
    await Bun.sleep(30);
    expect(sessA.closed).toBe(false);

    // 9) 2P partial login failure must NOT kick live P1 or leak P1 authToken; fresh login revokes stale token
    const tokenCountBefore = srv.world.authTokens.size;
    const oldKeyA = a.authKey;
    const loginCli = await TestClient.open(srv.ports.loginTcp);
    const bad2p = PacketWriter.withOpcode(2, 2);
    bad2p.u8(2);
    bad2p.encStr("p27_a", ENC_STR_KEY_USER);
    bad2p.encStr("passA123", ENC_STR_KEY_PASS);
    bad2p.encStr("p27_b", ENC_STR_KEY_USER);
    bad2p.encStr("WRONG_PW", ENC_STR_KEY_PASS);
    loginCli.send(bad2p);
    const fail4 = await loginCli.waitOpcode(4);
    expect(fail4.reader.u8()).toBe(1);
    expect(sessA.closed).toBe(false);
    expect(srv.world.authTokens.has(oldKeyA)).toBe(true);
    expect(srv.world.authTokens.size).toBe(tokenCountBefore);

    // Truncated CS 2 on login socket safely ignored
    loginCli.send(PacketWriter.withOpcode(2, 2));
    await Bun.sleep(20);

    // Successful re-login revokes oldKeyA and issues fresh authKey
    const ok1p = PacketWriter.withOpcode(2, 2);
    ok1p.u8(1);
    ok1p.encStr("p27_a", ENC_STR_KEY_USER);
    ok1p.encStr("passA123", ENC_STR_KEY_PASS);
    loginCli.send(ok1p);
    const ok4 = await loginCli.waitOpcode(4);
    expect(ok4.reader.u8()).toBe(0);
    expect(srv.world.authTokens.has(oldKeyA)).toBe(false);

    // 10) Per-IP failed login rate limit & WorldState.pruneRateLimitTrackers()
    const nowT = Date.now();
    const loginSess = [...srv.world.sessions].find((s) => s.service === "login")!;
    const ip = loginSess.remoteAddress || "unknown";
    srv.world.loginFailuresByIp.set(ip, Array.from({ length: 30 }, () => nowT));
    const throttled = PacketWriter.withOpcode(2, 2);
    throttled.u8(1);
    throttled.encStr("p27_a", ENC_STR_KEY_USER);
    throttled.encStr("passA123", ENC_STR_KEY_PASS);
    loginCli.send(throttled);
    expect((await loginCli.waitOpcode(4)).reader.u8()).toBe(1);

    srv.world.lastQmarkByCharId.set(chA.id, nowT - 120_000);
    srv.world.dailyQmarkByCharId.set(chA.id, { day: 1, count: 5 });
    srv.world.lastMegaphoneByCharId.set(chA.id, nowT - 120_000);
    srv.world.couponAttemptsByAccount.set(chA.account_id, [nowT - 20_000]);
    srv.world.pruneRateLimitTrackers(nowT + 120_000);
    expect(srv.world.loginFailuresByIp.size).toBe(0);
    expect(srv.world.lastQmarkByCharId.has(chA.id)).toBe(false);
    expect(srv.world.dailyQmarkByCharId.has(chA.id)).toBe(false);
    expect(srv.world.lastMegaphoneByCharId.has(chA.id)).toBe(false);
    expect(srv.world.couponAttemptsByAccount.has(chA.account_id)).toBe(false);

    loginCli.close();
    a.chClient.close();
    b.chClient.close();
    await Bun.sleep(25);
  });

  test("44. Phase 28 hardening: exchange partner-swap hijack, unknown item/20-cap, CS 103 persist, market 50-cap, gift 255-cap, CS 4 expired card & race/rate-limit, router CS 335/350, guild clamp, PK cap, 10-slot expired filter", async () => {
    const expectNoOp = async (cli: TestClient, op: number, ms = 45): Promise<void> => {
      let saw = false;
      try {
        await cli.waitOpcode(op, ms);
        saw = true;
      } catch {
        saw = false;
      }
      expect(saw).toBe(false);
    };

    const a = await loginAndEnterChannel(srv, "p28_a", "passA123");
    const b = await loginAndEnterChannel(srv, "p28_b", "passB123");
    const c = await loginAndEnterChannel(srv, "p28_c", "passC123");
    const chA = srv.db.getCharacterByNickname("p28_a")!;
    const chB = srv.db.getCharacterByNickname("p28_b")!;

    // 1) P0 Exchange partner-swap hijack blocked when partner departs
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("P28Ex"); mk.str(""); mk.u8(0); mk.u8(1); mk.u8(0); mk.u32(1);
    a.chClient.send(mk);
    const p82 = await a.chClient.waitOpcode(82);
    expect(p82.reader.u8()).toBe(0);
    const exRid = p82.reader.u16();
    const exRkey = p82.reader.u32();
    const exRoom = srv.world.getRoom(1, exRid)!;
    exRoom.kind = "exchange";

    const jnB = PacketWriter.withOpcode(76, 2);
    jnB.u16(exRid); jnB.u32(exRkey); jnB.str(""); jnB.u8(1); jnB.u8(1);
    b.chClient.send(jnB);
    await b.chClient.waitOpcode(83);

    // Alice offers 1000 Lucci + confirms
    const lucciA0 = srv.db.getCharacterById(chA.id)!.lucci;
    const offA = PacketWriter.withOpcode(100, 2);
    offA.u8(3); offA.u32(1000); offA.u8(0);
    a.chClient.send(offA);
    await a.chClient.waitOpcode(130);
    const cfmA = PacketWriter.withOpcode(100, 2);
    cfmA.u8(4);
    a.chClient.send(cfmA);
    await a.chClient.waitOpcode(129);
    expect(exRoom.slots[0]!.exchangeOffer?.confirmed).toBe(true);

    // Bob leaves -> Alice's exchangeOffer MUST be wiped immediately
    b.chClient.send(PacketWriter.withOpcode(78, 2));
    await Bun.sleep(25);
    expect(exRoom.slots[0]!.exchangeOffer).toBeUndefined();

    // Charlie joins vacated slot, offers 0 Lucci, clicks confirm -> MUST NOT complete trade
    const jnC = PacketWriter.withOpcode(76, 2);
    jnC.u16(exRid); jnC.u32(exRkey); jnC.str(""); jnC.u8(1); jnC.u8(2);
    c.chClient.send(jnC);
    await c.chClient.waitOpcode(83);
    const offC = PacketWriter.withOpcode(100, 2);
    offC.u8(3); offC.u32(0); offC.u8(0);
    c.chClient.send(offC);
    await c.chClient.waitOpcode(130);
    await a.chClient.waitOpcode(130); // drain Charlie's broadcast SC 130 on Alice's socket
    const cfmC = PacketWriter.withOpcode(100, 2);
    cfmC.u8(4);
    c.chClient.send(cfmC);
    await Bun.sleep(35);
    expect(srv.db.getCharacterById(chA.id)!.lucci).toBe(lucciA0);

    // 2) Exchange CS 100 rejects unknown item_id (default-deny) & caps at 20 items
    const unknownRow = srv.db.addInventoryItem(chA.id, 99999, 1, 0);
    const offUnk = PacketWriter.withOpcode(100, 2);
    offUnk.u8(3); offUnk.u32(0); offUnk.u8(1);
    offUnk.u32(unknownRow.uid); offUnk.systemTime(new Date(0));
    a.chClient.send(offUnk);
    await a.chClient.waitOpcode(130);
    expect(exRoom.slots[0]!.exchangeOffer!.items.length).toBe(0);

    const addedUids: number[] = [];
    for (let i = 0; i < 25; i++) {
      addedUids.push(srv.db.addInventoryItem(chA.id, 1001, 1, 0).uid);
    }
    const off25 = PacketWriter.withOpcode(100, 2);
    off25.u8(3); off25.u32(0); off25.u8(25);
    for (const uid of addedUids) {
      off25.u32(uid); off25.systemTime(new Date(0));
    }
    a.chClient.send(off25);
    await a.chClient.waitOpcode(130);
    expect(exRoom.slots[0]!.exchangeOffer!.items.length).toBe(20);
    for (const uid of addedUids) srv.db.deleteInventoryItem(chA.id, uid);
    srv.db.deleteInventoryItem(chA.id, unknownRow.uid);

    // 3) CS 103 persists status_flag to SQLite
    const opt103 = PacketWriter.withOpcode(103, 2);
    opt103.u8(0); opt103.u8(7);
    a.chClient.send(opt103);
    await Bun.sleep(25);
    expect(srv.db.getCharacterById(chA.id)!.status_flag).toBe(7);

    a.chClient.send(PacketWriter.withOpcode(78, 2));
    c.chClient.send(PacketWriter.withOpcode(78, 2));
    await Bun.sleep(25);

    // 4) Market per-seller active listing cap (50) + auto-reclaim of expired slot
    const nowMs = Date.now();
    for (let i = 0; i < 50; i++) {
      const row = srv.db.addInventoryItem(chA.id, 1001, 1, 0);
      expect(srv.db.createMarketListing(chA.id, row.uid, 100, 2, 1)).not.toBeNull();
    }
    const extra51 = srv.db.addInventoryItem(chA.id, 1001, 1, 0);
    expect(srv.db.createMarketListing(chA.id, extra51.uid, 100, 2, 1)).toBeNull();
    // Item 51 must still be in inventory (not deleted on rejection)
    expect(srv.db.getInventoryItem(chA.id, extra51.uid)).not.toBeNull();
    // Expire one listing -> next createMarketListing auto-reclaims it and succeeds
    srv.db.db
      .query("UPDATE market_listings SET expires_at = ? WHERE id = (SELECT id FROM market_listings WHERE seller_id = ? AND status = 0 LIMIT 1)")
      .run(nowMs - 1000, chA.id);
    expect(srv.db.createMarketListing(chA.id, extra51.uid, 100, 2, 1)).not.toBeNull();
    srv.db.db.query("DELETE FROM market_listings WHERE seller_id = ?").run(chA.id);

    // 5) Gift box spam cap (255 unclaimed gifts -> SC 238 status 1, no balance charge)
    for (let i = 0; i < 255; i++) {
      srv.db.addGift(chB.id, "gm", 1001, 1, "x");
    }
    const lucciPreGift = srv.db.getCharacterById(chA.id)!.lucci;
    const cashPreGift = srv.db.getAccountById(chA.account_id)!.cash_balance;
    const g283 = PacketWriter.withOpcode(283, 2);
    g283.u32(1001); g283.str("p28_b"); g283.str("overflow");
    a.chClient.send(g283);
    const p238 = await a.chClient.waitOpcode(238);
    p238.reader.str(); p238.reader.u32(); p238.reader.raw(8);
    expect(p238.reader.u8()).toBe(1);
    expect(srv.db.getCharacterById(chA.id)!.lucci).toBe(lucciPreGift);
    expect(srv.db.getAccountById(chA.account_id)!.cash_balance).toBe(cashPreGift);
    srv.db.db.query("DELETE FROM gifts WHERE to_char_id = ?").run(chB.id);

    // 6) Guild settings clamp (CS 352) + case-insensitive self-invite rejection (CS 354)
    const mkG = PacketWriter.withOpcode(342, 2);
    mkG.str("p28_a"); mkG.str("P28公會"); mkG.str("intro"); mkG.str("notice"); mkG.str("P28");
    a.chClient.send(mkG);
    const g296 = await a.chClient.waitOpcode(296);
    expect(g296.reader.u8()).toBe(1);
    g296.reader.str();
    const gid = g296.reader.u32();

    const set352 = PacketWriter.withOpcode(352, 2);
    set352.u32(gid); set352.u8(99); set352.str("hi"); set352.u32(50000); set352.str("nt");
    a.chClient.send(set352);
    const p312 = await a.chClient.waitOpcode(312);
    expect(p312.reader.u8()).toBe(1);
    expect(p312.reader.u8()).toBe(2); // joinMode clamped to 2
    expect(p312.reader.u32()).toBe(999); // minLevel clamped to 999

    const selfInv = PacketWriter.withOpcode(354, 2);
    selfInv.str("p28_a"); selfInv.str("P28_A"); selfInv.u32(gid); selfInv.u32(0);
    a.chClient.send(selfInv);
    await expectNoOp(a.chClient, 311, 40);

    // 7) Inline router guards (CS 335, CS 350), sequential r.str() truncation & malformed str length prefix
    for (const op of [20, 36, 283, 335, 342, 349, 350, 352]) {
      a.chClient.send(PacketWriter.withOpcode(op, 2));
    }
    const partial350 = PacketWriter.withOpcode(350, 2);
    partial350.str("p28_a"); // missing trailing u32 guildId
    a.chClient.send(partial350);
    const badLen20 = PacketWriter.withOpcode(20, 2);
    badLen20.u16(0xffff); badLen20.u16(0); // bogus string length -> RangeError suppressed cleanly
    a.chClient.send(badLen20);
    await Bun.sleep(30);
    const sessA = [...srv.world.sessions].find((s) => s.service === "channel" && s.primary?.authKey === a.authKey)!;
    expect(sessA.closed).toBe(false);

    // 8) Square pendingPkChallenges FIFO cap (32)
    const sqA = await TestClient.open(srv.ports.squareTcp);
    const authSqA = PacketWriter.withOpcode(6, 2);
    authSqA.u8(1); authSqA.str("p28_a"); authSqA.u32(a.authKey);
    sqA.send(authSqA);
    await sqA.waitOpcode(327);
    const sqSlotA = [...srv.world.squarePlayers.values()].find((s) => s.charId === chA.id)!.slotIdx;
    const sqSessA = srv.world.squarePlayers.get(sqSlotA)!.session;
    for (let i = 100; i < 134; i++) sqSessA.pendingPkChallenges.add(i);
    const sqB = await TestClient.open(srv.ports.squareTcp);
    const authSqB = PacketWriter.withOpcode(6, 2);
    authSqB.u8(1); authSqB.str("p28_b"); authSqB.u32(b.authKey);
    sqB.send(authSqB);
    await sqB.waitOpcode(327);
    const sqSlotB = [...srv.world.squarePlayers.values()].find((s) => s.charId === chB.id)!.slotIdx;
    const pkReq = PacketWriter.withOpcode(379, 2);
    pkReq.u16(sqSlotB); pkReq.u16(sqSlotA);
    sqB.send(pkReq);
    await sqA.waitOpcode(350);
    expect(sqSessA.pendingPkChallenges.has(sqSlotB)).toBe(true);
    expect(sqSessA.pendingPkChallenges.size).toBe(34); // trimmed 1 oldest on insert past 32
    sqSessA.pendingPkChallenges.clear();
    for (let i = 0; i < 32; i++) sqSessA.pendingPkChallenges.add(500 + i);
    sqB.send(pkReq);
    await sqA.waitOpcode(350);
    expect(sqSessA.pendingPkChallenges.size).toBe(32);
    expect(sqSessA.pendingPkChallenges.has(500)).toBe(false);
    expect(sqSessA.pendingPkChallenges.has(sqSlotB)).toBe(true);
    sqA.close();
    sqB.close();

    // 9) CS 4 TW Beanfun authenticated rename rejects EXPIRED rename card (3003)
    const expCard = srv.db.addInventoryItem(chA.id, 3003, 1, nowMs - 10_000);
    const lLogin = await TestClient.open(srv.ports.loginTcp);
    const authL = PacketWriter.withOpcode(2, 2);
    authL.u8(1); authL.encStr("p28_a", ENC_STR_KEY_USER); authL.encStr("passA123", ENC_STR_KEY_PASS);
    lLogin.send(authL);
    expect((await lLogin.waitOpcode(4)).reader.u8()).toBe(0);
    const twRen = PacketWriter.withOpcode(4, 2);
    twRen.u8(1); twRen.str("p28_aNew"); twRen.u8(0);
    lLogin.send(twRen);
    expect((await lLogin.waitOpcode(6)).reader.u8()).toBe(1);
    expect(srv.db.getCharacterById(chA.id)!.nickname).toBe("p28_a");
    expect(srv.db.getInventoryItem(chA.id, expCard.uid)).not.toBeNull();
    srv.db.deleteInventoryItem(chA.id, expCard.uid);
    lLogin.close();

    // 10) Concurrent CS 4 registration race returns clean SC 6(0) + SC 6(1) & IP rate-limit blocks #21
    srv.world.registerAttemptsByIp.clear();
    const rCli1 = await TestClient.open(srv.ports.loginTcp);
    const rCli2 = await TestClient.open(srv.ports.loginTcp);
    const makeReg = (name: string) => {
      const w = PacketWriter.withOpcode(4, 2);
      w.str(name); w.str("pw1234"); w.str(""); w.str(""); w.str(""); w.u8(0);
      return w;
    };
    rCli1.send(makeReg("p28_race"));
    rCli2.send(makeReg("p28_race"));
    const [res1, res2] = await Promise.all([rCli1.waitOpcode(6), rCli2.waitOpcode(6)]);
    const codes = [res1.reader.u8(), res2.reader.u8()].sort((x, y) => x - y);
    expect(codes).toEqual([0, 1]);

    // Pre-seed 20 recent registration timestamps -> #21 rejected for CS 4 and CS 35
    const nowR = Date.now();
    const regSess = [...srv.world.sessions].find((s) => s.service === "login")!;
    const regIp = regSess.remoteAddress || "unknown";
    srv.world.registerAttemptsByIp.set(regIp, Array.from({ length: 20 }, () => nowR));
    rCli1.send(makeReg("p28_blocked4"));
    expect((await rCli1.waitOpcode(6)).reader.u8()).toBe(1);
    const reg35 = PacketWriter.withOpcode(35, 2);
    reg35.str("p28_blocked35"); reg35.str("pw1234");
    rCli1.send(reg35);
    expect((await rCli1.waitOpcode(36)).reader.u8()).toBe(1);
    expect(srv.db.findAccountByUsername("p28_blocked4")).toBeNull();
    expect(srv.db.findAccountByUsername("p28_blocked35")).toBeNull();
    srv.world.pruneRateLimitTrackers(nowR + 120_000);
    expect(srv.world.registerAttemptsByIp.size).toBe(0);

    // 11) 10-slot ladder channel SC 115 filters expired equipped accessories
    const lad = await loginAndEnterChannel(srv, "p28_lad", "passL123");
    const chLad = srv.db.getCharacterByNickname("p28_lad")!;
    srv.db.addInventoryItem(chLad.id, 2001, 1, nowMs - 60_000, "", 1); // expired equipped hat slot 1
    const ladSess = [...srv.world.sessions].find((s) => s.service === "channel" && s.primary?.authKey === lad.authKey)!;
    ladSess.channelId = 3;
    ladSess.channelType = 43; // 10-slot ladder
    const mkL = PacketWriter.withOpcode(75, 2);
    mkL.str("Lad10"); mkL.str(""); mkL.u8(0); mkL.u8(1); mkL.u8(0); mkL.u32(1);
    lad.chClient.send(mkL);
    await lad.chClient.waitOpcode(82);
    const sgL = PacketWriter.withOpcode(93, 2);
    sgL.u32(1); sgL.u32(0); sgL.u8(0); sgL.u32(1);
    lad.chClient.send(sgL);
    const p115 = await lad.chClient.waitOpcode(115);
    // Decode first occupied slot's accessory array (item_id 2001 must NOT appear!)
    const bytes115 = p115.raw;
    const view115 = new DataView(bytes115.buffer, bytes115.byteOffset, bytes115.byteLength);
    let foundExpired2001 = false;
    for (let off = 0; off + 4 <= bytes115.byteLength; off++) {
      if (view115.getUint32(off, true) === 2001) {
        foundExpired2001 = true;
        break;
      }
    }
    expect(foundExpired2001).toBe(false);

    rCli1.close();
    rCli2.close();
    lad.chClient.close();
    a.chClient.close();
    b.chClient.close();
    c.chClient.close();
    await Bun.sleep(25);
  });

  test("45. Phase 29 hardening: strict IPv4/port validation, CS 339 bounds, guild post/request caps, transferGuildMaster grade guard, mid-match host delegate lock, chat control-char strip, framing rxBuf reset, adminCli bounds", async () => {
    // (1) Strict IPv4 validation rejects trailing garbage, signs, ports, and leading zeros
    expect(() => ipv4ToHostU32("127.0.0.1abc")).toThrow();
    expect(() => ipv4ToHostU32("127.0.0.1:3838")).toThrow();
    expect(() => ipv4ToHostU32("+127.0.0.1")).toThrow();
    expect(() => ipv4ToNetBytes("01.2.3.4")).toThrow();
    expect(ipv4ToHostU32("127.0.0.1")).toBe(0x7f000001);
    expect(loadConfig({ loginPort: 65535 }).loginUdpPort).toBe(0);

    // (2) makeMultisvr rejects out-of-range / NaN ports
    expect(() => buildMultiSvrSsd([{ host: "127.0.0.1", port: 0, groupIdx: 0 }])).toThrow();
    expect(() => buildMultiSvrSsd([{ host: "127.0.0.1", port: 65536, groupIdx: 0 }])).toThrow();
    expect(() => buildMultiSvrSsd([{ host: "127.0.0.1", port: Number.NaN, groupIdx: 0 }])).toThrow();

    // (3) ServerFrameCodec clears buffered rxBuf after framing error
    const fc = new ServerFrameCodec(0);
    expect(() => fc.pushClientBytes(new Uint8Array([0xff, 0x00, 0x00, 0x00, 0x00]))).toThrow();
    expect(fc.pushClientBytes(new Uint8Array(0))).toEqual([]);

    // (4) Guild CS 339 action 2/3 truncated payloads return SC 307(0) cleanly; board/request caps & master transfer guard
    const gm = await loginAndEnterChannel(srv, "p29_m", "p29pass");
    const g2 = await loginAndEnterChannel(srv, "p29_g", "p29pass");
    const mRow = srv.db.getCharacterByNickname("p29_m")!;
    const gRow = srv.db.getCharacterByNickname("p29_g")!;
    const guild = srv.db.createGuild(mRow.id, "P29Guard", "intro", "notice", "P29")!;
    srv.db.addGuildMemberDirect(guild.id, gRow.id);
    srv.world.syncCharacterCache(mRow.id);
    srv.world.syncCharacterCache(gRow.id);

    // Non-master cannot invoke transferGuildMaster directly in DAL
    expect(srv.db.transferGuildMaster(guild.id, gRow.id, "p29_m")).toBe(false);
    expect(srv.db.getCharacterById(mRow.id)!.guild_grade).toBe(1);

    // Truncated CS 339 action=2 (no name/grade) and action=3 (no name) reply SC 300(0, action) without disconnect
    const t2 = PacketWriter.withOpcode(339, 2);
    t2.u8(2);
    t2.u32(guild.id);
    gm.chClient.send(t2);
    const r2 = (await gm.chClient.waitOpcode(300)).reader;
    expect(r2.u8()).toBe(0);
    expect(r2.u8()).toBe(2);

    const t2Half = PacketWriter.withOpcode(339, 2);
    t2Half.u8(2);
    t2Half.u32(guild.id);
    t2Half.str("p29_g"); // missing u16 grade
    gm.chClient.send(t2Half);
    const r2h = (await gm.chClient.waitOpcode(300)).reader;
    expect(r2h.u8()).toBe(0);
    expect(r2h.u8()).toBe(2);

    const t3 = PacketWriter.withOpcode(339, 2);
    t3.u8(3);
    t3.u32(guild.id);
    gm.chClient.send(t3);
    const r3 = (await gm.chClient.waitOpcode(300)).reader;
    expect(r3.u8()).toBe(0);
    expect(r3.u8()).toBe(3);

    // Guild post cap (default 200; verify custom cap=2 and CS 338 response)
    expect(srv.db.addGuildPost(guild.id, false, "p29_m", "", "post1", 2)).not.toBeNull();
    expect(srv.db.addGuildPost(guild.id, false, "p29_m", "", "post2", 2)).not.toBeNull();
    expect(srv.db.addGuildPost(guild.id, false, "p29_m", "", "post3", 2)).toBeNull();

    // Guild request cap per guild (idempotent re-apply still succeeds)
    const app1 = await loginAndEnterChannel(srv, "p29_a1", "p29pass");
    const app2 = await loginAndEnterChannel(srv, "p29_a2", "p29pass");
    const a1Row = srv.db.getCharacterByNickname("p29_a1")!;
    const a2Row = srv.db.getCharacterByNickname("p29_a2")!;
    expect(srv.db.addGuildRequest(guild.id, a1Row.id, "", 1, 10)).toBe(true);
    expect(srv.db.addGuildRequest(guild.id, a1Row.id, "updated", 1, 10)).toBe(true); // idempotent
    expect(srv.db.addGuildRequest(guild.id, a2Row.id, "", 1, 10)).toBe(false); // guild queue full

    // (5) Public chat (CS 16 -> SC 20) strips ASCII control characters (\r\n\x00) to prevent multiline notice spoofing
    const chat = PacketWriter.withOpcode(16, 2);
    chat.u8(1);
    chat.str("hello\r\n[GM] fake\x00!");
    gm.chClient.send(chat);
    const sc20 = await gm.chClient.waitOpcode(20);
    const chatLine = sc20.reader.str();
    expect(chatLine).toBe("p29_m : hello[GM] fake!");

    // (6) CS 94 host delegation is blocked while a match is in progress (room.isPlaying === true)
    const cr = PacketWriter.withOpcode(75, 2);
    cr.str("P29Room");
    cr.str("");
    cr.u8(0);
    cr.u8(1);
    cr.u8(0);
    cr.u32(1);
    gm.chClient.send(cr);
    const sc82 = await gm.chClient.waitOpcode(82);
    expect(sc82.reader.u8()).toBe(0);
    const roomId = sc82.reader.u16();
    const roomKey = sc82.reader.u32();
    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(roomId);
    jr.u32(roomKey);
    jr.str("");
    g2.chClient.send(jr);
    expect((await g2.chClient.waitOpcode(83)).reader.u8()).toBe(0);
    const rdy = PacketWriter.withOpcode(85, 2);
    rdy.u8(1);
    g2.chClient.send(rdy);
    await gm.chClient.waitOpcode(105);

    const start = PacketWriter.withOpcode(93, 2);
    start.u32(1); start.u32(0); start.u8(0); start.u32(1);
    gm.chClient.send(start);
    await gm.chClient.waitOpcode(115);
    await g2.chClient.waitOpcode(115);

    const roomObj = srv.world.getRoom(1, roomId)!;
    expect(roomObj.hostSlot).toBe(0);
    const del = PacketWriter.withOpcode(94, 2);
    del.str("p29_g");
    gm.chClient.send(del);
    await Bun.sleep(30);
    expect(roomObj.hostSlot).toBe(0); // unchanged during active match

    // (7) adminCli clamps huge --hours (no Invalid Date) and huge --exp (<= MAX_U32)
    const expOut = await runAdminCommand(srv.db, ["set-level", "p29_a2", "50", "--exp", "999999999999"]);
    expect(expOut).toContain(`EXP=${MAX_U32}`);
    expect(srv.db.getCharacterById(a2Row.id)!.exp).toBe(MAX_U32);
    const banOut = await runAdminCommand(srv.db, ["ban", "p29_a2", "--hours", "999999999999"]);
    expect(banOut).toContain("Banned account p29_a2 until ");
    await runAdminCommand(srv.db, ["unban", "p29_a2"]);

    gm.chClient.close();
    g2.chClient.close();
    app1.chClient.close();
    app2.chClient.close();
    await Bun.sleep(25);
  });

  test("46. Phase 30 hardening: exchange 2-slot cap & CS 89/96 lock, expired-item non-shadowing, same-channel CS 21 & CS 104 invite auth, CS 336 page u32 clamp, reconnect-proof CS 105 cooldown & cap, whisper/profile/notice sanitization", async () => {
    // (1) world.createRoom hard-caps exchange rooms to maxPlayers=2 even if caller passes maxPlayers=8
    const exCapRoom = srv.world.createRoom({
      channelId: 1,
      channelType: 128,
      kind: "exchange",
      title: "CapEx",
      password: "",
      gameMode: 0,
      roomOption: 0,
      mapId: 1,
      maxPlayers: 8,
    })!;
    expect(exCapRoom.maxPlayers).toBe(2);
    expect(exCapRoom.slots[1]!.state).toBe("open");
    expect(exCapRoom.slots[2]!.state).toBe("closed");
    srv.world.deleteRoomIfEmpty(exCapRoom);

    const a = await loginAndEnterChannel(srv, "p30_a", "p30pass");
    const b = await loginAndEnterChannel(srv, "p30_b", "p30pass");
    const c = await loginAndEnterChannel(srv, "p30_c", "p30pass");
    const chA = srv.db.getCharacterByNickname("p30_a")!;
    const chB = srv.db.getCharacterByNickname("p30_b")!;

    // (2) getInventoryByItemId prefers non-expired rows over older expired rows (still falls back if only expired)
    const pastMs = Date.now() - 60_000;
    const futureMs = Date.now() + 86_400_000;
    const expOnly = srv.db.addInventoryItem(chA.id, 2002, 1, pastMs);
    expect(srv.db.getInventoryByItemId(chA.id, 2002)?.uid).toBe(expOnly.uid);

    const expRow = srv.db.addInventoryItem(chA.id, 4001, 1, pastMs);
    const validRow = srv.db.addInventoryItem(chA.id, 4001, 1, futureMs);
    expect(srv.db.getInventoryByItemId(chA.id, 4001)?.uid).toBe(validRow.uid);
    // Explicit uid lookup still finds expired row
    expect(srv.db.getInventoryItem(chA.id, expRow.uid)?.uid).toBe(expRow.uid);

    // (3) Exchange room: CS 89 cannot add AI or reopen closed slot 2; CS 100 selects valid copy over expired copy
    const mk = PacketWriter.withOpcode(75, 2);
    mk.str("P30Ex"); mk.str(""); mk.u8(0); mk.u8(1); mk.u8(0); mk.u32(1);
    a.chClient.send(mk);
    const sc82 = await a.chClient.waitOpcode(82);
    expect(sc82.reader.u8()).toBe(0);
    const rid = sc82.reader.u16();
    const rkey = sc82.reader.u32();
    const room = srv.world.getRoom(1, rid)!;
    room.kind = "exchange";
    room.maxPlayers = 2;
    for (let i = 2; i < room.slots.length; i++) room.slots[i]!.state = "closed";

    // Attempt to reopen slot 2 via CS 89 (0xff) and add AI bot on slot 1
    const aiReopen = PacketWriter.withOpcode(89, 2);
    aiReopen.u8(0); aiReopen.u8(2); aiReopen.u8(0xff); aiReopen.u8(0);
    a.chClient.send(aiReopen);
    const aiAdd = PacketWriter.withOpcode(89, 2);
    aiAdd.u8(0); aiAdd.u8(1); aiAdd.u8(2); aiAdd.u8(0x11);
    a.chClient.send(aiAdd);
    await Bun.sleep(25);
    expect(room.slots[2]!.state).toBe("closed");
    expect(room.slots[1]!.state).toBe("open");

    // b joins slot 1, then a offers item_id 4001 -> must pick validRow, NOT be shadowed by expRow
    const jr = PacketWriter.withOpcode(76, 2);
    jr.u16(rid); jr.u32(rkey); jr.str("");
    b.chClient.send(jr);
    expect((await b.chClient.waitOpcode(83)).reader.u8()).toBe(0);

    const off = PacketWriter.withOpcode(100, 2);
    off.u8(3); off.u32(0); off.u8(1);
    off.u32(4001); off.systemTime(new Date(0));
    a.chClient.send(off);
    await a.chClient.waitOpcode(130);
    expect(room.slots[0]!.exchangeOffer?.items.length).toBe(1);
    expect(room.slots[0]!.exchangeOffer?.items[0]!.itemUid).toBe(validRow.uid);

    // (4) Unsolicited CS 104 invite decline from non-invited c does NOT spam host a with SC 21
    const fakeDec = PacketWriter.withOpcode(104, 2);
    fakeDec.u16(rid); fakeDec.u32(rkey); fakeDec.u8(1);
    c.chClient.send(fakeDec);
    expect(await a.chClient.waitOpcode(21, 60).then(() => true, () => false)).toBe(false);

    // Real invite CS 21 -> c declines CS 104 -> host receives SC 21 once, and invite is consumed
    const inv = PacketWriter.withOpcode(21, 2);
    inv.u16(rid); inv.u32(rkey); inv.str("p30_c"); inv.u8(0);
    a.chClient.send(inv);
    await c.chClient.waitOpcode(24);
    const realDec = PacketWriter.withOpcode(104, 2);
    realDec.u16(rid); realDec.u32(rkey); realDec.u8(1);
    c.chClient.send(realDec);
    const sc21 = await a.chClient.waitOpcode(21);
    expect(sc21.reader.u8()).toBe(0);
    expect(sc21.reader.str()).toContain("p30_c");
    // Replaying CS 104 after consume is ignored
    const replayDec = PacketWriter.withOpcode(104, 2);
    replayDec.u16(rid); replayDec.u32(rkey); replayDec.u8(1);
    c.chClient.send(replayDec);
    expect(await a.chClient.waitOpcode(21, 60).then(() => true, () => false)).toBe(false);

    // Cross-channel CS 21 is ignored (simulate c in channel 2)
    const cSess = srv.world.findOnlineByNicknameOnService("p30_c", "channel")!;
    const origCh = cSess.channelId;
    cSess.channelId = 2;
    const xInv = PacketWriter.withOpcode(21, 2);
    xInv.u16(rid); xInv.u32(rkey); xInv.str("p30_c"); xInv.u8(0);
    a.chClient.send(xInv);
    expect(await c.chClient.waitOpcode(24, 60).then(() => true, () => false)).toBe(false);
    cSess.channelId = origCh;

    // (5) Battle room: CS 89 cannot reopen a closed slot without it being an AI slot
    room.kind = "battle";
    room.maxPlayers = 4;
    room.slots[2]!.state = "closed";
    const reopenClosed = PacketWriter.withOpcode(89, 2);
    reopenClosed.u8(0); reopenClosed.u8(2); reopenClosed.u8(0xff); reopenClosed.u8(0);
    a.chClient.send(reopenClosed);
    await Bun.sleep(25);
    expect(room.slots[2]!.state).toBe("closed");

    // (6) CS 336 guild list with page=0xFFFFFFFF clamps safely instead of overflowing u32 rank
    const gl = PacketWriter.withOpcode(336, 2);
    gl.str("p30_a");
    gl.u32(0xffffffff);
    a.chClient.send(gl);
    const sc292 = await a.chClient.waitOpcode(292);
    expect(sc292.reader.u16()).toBe(0);

    // (7) Whisper strips ASCII control characters
    const wh = PacketWriter.withOpcode(20, 2);
    wh.str("p30_b");
    wh.str("hi\r\n[SYS] spoof\x00!");
    a.chClient.send(wh);
    const sc22 = await b.chClient.waitOpcode(22);
    expect(sc22.reader.str()).toBe("[p30_a] hi[SYS] spoof!");

    // (8) Report CS 105 cooldown persists in world.lastReportByCharId across reconnect, prunes cleanly, & addReport caps rows
    const rep1 = PacketWriter.withOpcode(105, 2);
    rep1.str("p30_b\r\n"); rep1.u16(1); rep1.u8(0); rep1.str("bad\x00desc"); rep1.u8(0);
    c.chClient.send(rep1);
    const repAck = await c.chClient.waitOpcode(21);
    expect(repAck.reader.u8()).toBe(0);
    expect(repAck.reader.str()).toBe("已收到檢舉回報 (p30_b)");
    const chC = srv.db.getCharacterByNickname("p30_c")!;
    expect(srv.world.lastReportByCharId.has(chC.id)).toBe(true);
    // Second report after clearing session.lastReportAt (simulating reconnect) is still blocked by world map
    cSess.lastReportAt = 0;
    const beforeCnt = (srv.db.db.query("SELECT COUNT(*) AS c FROM reports WHERE reporter_id = ?").get(chC.id) as { c: number }).c;
    const rep2 = PacketWriter.withOpcode(105, 2);
    rep2.str("p30_b"); rep2.u16(1); rep2.u8(0); rep2.str("spam"); rep2.u8(0);
    c.chClient.send(rep2);
    await Bun.sleep(25);
    const afterCnt = (srv.db.db.query("SELECT COUNT(*) AS c FROM reports WHERE reporter_id = ?").get(chC.id) as { c: number }).c;
    expect(afterCnt).toBe(beforeCnt);
    // DB per-reporter cap enforcement
    expect(srv.db.addReport(chC.id, "p30_b", 1, 0, "over", beforeCnt, 10_000)).toBeNull();
    // Tracker pruning clears old report timestamp
    const nowT = Date.now();
    srv.world.lastReportByCharId.set(chC.id, nowT - 120_000);
    srv.world.pruneRateLimitTrackers(nowT);
    expect(srv.world.lastReportByCharId.has(chC.id)).toBe(false);

    // Unused variable guard check
    expect(chB.id).toBeGreaterThan(0);

    a.chClient.close();
    b.chClient.close();
    c.chClient.close();
    await Bun.sleep(25);
  });

  test("47. Phase 31 P1/P2 remediation: duplicate CS 130 lock, map-load timeout, BNB_MAX_CONNECTIONS=0, per-IP conn cap, seedWelcomeCoupon=false, persisted daily QMark, CS 283 self-gift/guild-ticket block, CS 318 catalog check, CS 285 balance push, CS 36/6 rate limit, remaining control-char strip", async () => {
    // (1) BNB_MAX_CONNECTIONS=0 now honors 0 (unlimited) instead of falling back to 2048
    const prevMaxConn = process.env.BNB_MAX_CONNECTIONS;
    const prevPerIp = process.env.BNB_MAX_CONNECTIONS_PER_IP;
    try {
      process.env.BNB_MAX_CONNECTIONS = "0";
      process.env.BNB_MAX_CONNECTIONS_PER_IP = "0";
      const cfg0 = loadConfig();
      expect(cfg0.maxConnections).toBe(0);
      expect(cfg0.maxConnectionsPerIp).toBe(0);
    } finally {
      if (prevMaxConn === undefined) delete process.env.BNB_MAX_CONNECTIONS;
      else process.env.BNB_MAX_CONNECTIONS = prevMaxConn;
      if (prevPerIp === undefined) delete process.env.BNB_MAX_CONNECTIONS_PER_IP;
      else process.env.BNB_MAX_CONNECTIONS_PER_IP = prevPerIp;
    }

    // (2) seedWelcomeCoupon=false skips auto-seeding WELCOME2026
    const cleanDb = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    expect(cleanDb.db.query("SELECT 1 FROM coupons WHERE code = 'WELCOME2026'").get()).toBeNull();
    cleanDb.close();

    // (3) Per-IP TCP connection limit rejects excess connections cleanly
    const capSrv = await startBnbServer(
      loadConfig({
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        dbPath: ":memory:",
        assetsDir: "",
        maxConnections: 100,
        maxConnectionsPerIp: 2,
        matchLoadTimeoutMs: 120,
      }),
    );
    try {
      const s1 = await TestClient.open(capSrv.ports.loginTcp);
      const s2 = await TestClient.open(capSrv.ports.loginTcp);
      await Bun.sleep(25);
      expect(capSrv.world.sessions.size).toBe(2);
      let s3Closed = false;
      let s3Bytes = 0;
      const s3 = await Bun.connect({
        hostname: "127.0.0.1",
        port: capSrv.ports.loginTcp,
        socket: {
          data(_sock, data) { s3Bytes += data.byteLength; },
          close() { s3Closed = true; },
          error() { s3Closed = true; },
        },
      });
      await Bun.sleep(50);
      expect(capSrv.world.sessions.size).toBe(2);
      expect(s3Closed).toBe(true);
      expect(s3Bytes).toBe(0);
      s1.close();
      s2.close();
      s3.end();
      await Bun.sleep(25);
      // Raise per-IP limit so loginAndEnterChannel can hold login+channel handoff sockets for u1 & u2
      capSrv.config.maxConnectionsPerIp = 16;

      // (4) Map-load timeout auto-emits S->C 137 when a player stalls without sending C->S 130
      const u1 = await loginAndEnterChannel(capSrv, "p31_t1", "p31pass");
      const u2 = await loginAndEnterChannel(capSrv, "p31_t2", "p31pass");
      const mkT = PacketWriter.withOpcode(75, 2);
      mkT.str("LoadTimeout"); mkT.str(""); mkT.u8(0); mkT.u8(1); mkT.u8(0); mkT.u32(1);
      u1.chClient.send(mkT);
      const r82 = await u1.chClient.waitOpcode(82);
      expect(r82.reader.u8()).toBe(0);
      const trid = r82.reader.u16();
      const trkey = r82.reader.u32();
      const jT = PacketWriter.withOpcode(76, 2);
      jT.u16(trid); jT.u32(trkey); jT.str("");
      u2.chClient.send(jT);
      expect((await u2.chClient.waitOpcode(83)).reader.u8()).toBe(0);
      const sgT = PacketWriter.withOpcode(93, 2);
      sgT.u32(1); sgT.u32(0); sgT.u8(0); sgT.u32(1);
      u1.chClient.send(sgT);
      await u1.chClient.waitOpcode(115);
      await u2.chClient.waitOpcode(115);
      // Only u1 loads; u2 intentionally withholds C->S 130 -> matchLoadTimeoutMs (120ms) auto-starts!
      u1.chClient.send(PacketWriter.withOpcode(130, 2));
      await u1.chClient.waitOpcode(137, 1500);
      await u2.chClient.waitOpcode(137, 1500);
      const tRoom = capSrv.world.getRoom(1, trid)!;
      expect(tRoom.matchStarted).toBe(true);

      // Duplicate C->S 130 must NOT re-emit S->C 137 or reset matchTimeoutTimer
      const origTimer = tRoom.matchTimeoutTimer;
      u1.chClient.send(PacketWriter.withOpcode(130, 2));
      expect(await u1.chClient.waitOpcode(137, 80).then(() => true, () => false)).toBe(false);
      expect(tRoom.matchTimeoutTimer).toBe(origTimer);

      // (5) CS 123 in-game bubble strips ASCII control chars
      const gb = PacketWriter.withOpcode(123, 2);
      gb.u8(0);
      gb.str("boom\r\n[GM]\x00!");
      u1.chClient.send(gb);
      const sc25 = await u2.chClient.waitOpcode(25);
      expect(sc25.reader.str()).toBe("boom[GM]!");

      u1.chClient.close();
      u2.chClient.close();
      await Bun.sleep(25);
    } finally {
      capSrv.stop();
    }

    // (6) CS 283 blocks self-gift & guild ticket gifts, strips control chars in giftMsg
    const a = await loginAndEnterChannel(srv, "p31_a", "p31pass");
    const b = await loginAndEnterChannel(srv, "p31_b", "p31pass");
    const chA = srv.db.getCharacterByNickname("p31_a")!;
    const chB = srv.db.getCharacterByNickname("p31_b")!;

    const selfGift = PacketWriter.withOpcode(283, 2);
    selfGift.u32(1001); selfGift.str("p31_a"); selfGift.str("self");
    a.chClient.send(selfGift);
    const sg238 = (await a.chClient.waitOpcode(238)).reader;
    sg238.str(); sg238.u32(); sg238.raw(8);
    expect(sg238.u8()).toBe(1);

    const guildGift = PacketWriter.withOpcode(283, 2);
    guildGift.u32(3002); guildGift.str("p31_b"); guildGift.str("mark");
    a.chClient.send(guildGift);
    const gg238 = (await a.chClient.waitOpcode(238)).reader;
    gg238.str(); gg238.u32(); gg238.raw(8);
    expect(gg238.u8()).toBe(1);

    const okGift = PacketWriter.withOpcode(283, 2);
    okGift.u32(1001); okGift.str("p31_b"); okGift.str("hi\r\nfake\x00msg");
    a.chClient.send(okGift);
    const og238 = (await a.chClient.waitOpcode(238)).reader;
    og238.str(); og238.u32(); og238.raw(8);
    expect(og238.u8()).toBe(0);
    expect(srv.db.getUnclaimedGifts(chB.id)[0]!.message).toBe("hifakemsg");

    // (7) CS 318 ignores uncataloged itemId
    const badBsk = PacketWriter.withOpcode(318, 2);
    badBsk.u32(9999999); badBsk.u8(0);
    a.chClient.send(badBsk);
    expect((await a.chClient.waitOpcode(258)).reader.u32()).toBe(0);

    // (8) CS 285 extend pushes balance update (SC 199) after SC 200
    const timed = srv.db.addInventoryItem(chA.id, 2001, 1, Date.now() + 86_400_000);
    const ext = PacketWriter.withOpcode(285, 2);
    ext.u32(timed.uid);
    a.chClient.send(ext);
    expect((await a.chClient.waitOpcode(200)).reader.u8()).toBe(2);
    const bal199 = (await a.chClient.waitOpcode(199)).reader;
    expect(bal199.u32()).toBe(srv.db.getAccountById(chA.account_id)!.cash_balance);
    expect(bal199.u8()).toBe(1);

    // (9) SQLite-persisted daily QMark cap survives clearing in-memory dailyQmarkByCharId
    const twDay = Math.floor((Date.now() + 8 * 3_600_000) / 86_400_000);
    for (let i = 0; i < 20; i++) {
      expect(srv.db.tryConsumeDailyQmark(chA.id, twDay, 20)).toBe(i + 1);
    }
    expect(srv.db.tryConsumeDailyQmark(chA.id, twDay, 20)).toBeNull();
    srv.world.dailyQmarkByCharId.delete(chA.id);
    srv.world.lastQmarkByCharId.delete(chA.id);
    a.chClient.send(PacketWriter.withOpcode(288, 2));
    expect((await a.chClient.waitOpcode(214)).reader.u32()).toBe(0);

    // (10) CS 300 memo body strips control chars
    const memo = PacketWriter.withOpcode(300, 2);
    memo.str("p31_a"); memo.str("p31_b"); memo.str("line1\r\nline2\x00");
    a.chClient.send(memo);
    expect((await a.chClient.waitOpcode(242)).reader.u8()).toBe(10);
    expect(srv.db.getMemos(chB.id)[0]!.body).toBe("line1line2");

    // (11) CS 36 wrong old password, CS 6 invalid authKey, and CS 37 invalid authKey record into loginFailuresByIp
    srv.world.loginFailuresByIp.clear();
    const badPw = PacketWriter.withOpcode(36, 2);
    badPw.str("wrong_old_pw"); badPw.str("new_pw_123");
    a.chClient.send(badPw);
    expect((await a.chClient.waitOpcode(37)).reader.u8()).toBe(1);
    const countFails = () => [...srv.world.loginFailuresByIp.values()].reduce((s, arr) => s + arr.length, 0);
    expect(countFails()).toBe(1);

    const probeCh = await TestClient.open(srv.ports.channelTcp);
    const badCs6 = PacketWriter.withOpcode(6, 2);
    badCs6.u8(1); badCs6.str("p31_a"); badCs6.u32(0xdeadbeef);
    probeCh.send(badCs6);
    expect((await probeCh.waitOpcode(14)).reader.u8()).toBe(2);
    expect(countFails()).toBe(2);
    probeCh.close();

    const probeShop = await TestClient.open(srv.ports.shopTcp);
    const badCs37 = PacketWriter.withOpcode(37, 2);
    badCs37.u8(1); badCs37.u8(1); badCs37.str("p31_a"); badCs37.u32(0xdeadbeef);
    probeShop.send(badCs37);
    expect((await probeShop.waitOpcode(14)).reader.u8()).toBe(2);
    expect(countFails()).toBe(3);
    probeShop.close();

    srv.world.loginFailuresByIp.clear();

    // (12) CS 352 guild intro/notice & CS 338 guild board strip ASCII control chars
    const gP31 = srv.db.createGuild(chA.id, "P31Gld", "init", "init", "P31")!;
    const updG = PacketWriter.withOpcode(352, 2);
    updG.u32(gP31.id); updG.u8(0); updG.str("in\r\ntro\x00"); updG.u32(1); updG.str("no\tice\x1f");
    a.chClient.send(updG);
    expect((await a.chClient.waitOpcode(312)).reader.u8()).toBe(1);
    const gRow = srv.db.getGuildById(gP31.id)!;
    expect(gRow.intro).toBe("intro");
    expect(gRow.notice).toBe("noice");

    const addPost = PacketWriter.withOpcode(338, 2);
    addPost.u8(2); addPost.u32(gP31.id); addPost.str("sub\r\nj"); addPost.str("bod\x00y\n!");
    a.chClient.send(addPost);
    const p309 = (await a.chClient.waitOpcode(309)).reader;
    expect(p309.u8()).toBe(2);
    expect(p309.u8()).toBe(1);
    const posts = srv.db.getGuildNotices(gP31.id);
    expect(posts[0]!.title).toBe("subj");
    expect(posts[0]!.body).toBe("body!");

    // (13) CS 371 square bubble strips ASCII control chars
    const sq1 = await TestClient.open(srv.ports.squareTcp);
    const sq2 = await TestClient.open(srv.ports.squareTcp);
    const sqAuth1 = PacketWriter.withOpcode(6, 2);
    sqAuth1.u8(1); sqAuth1.str("p31_a"); sqAuth1.u32(a.authKey);
    sq1.send(sqAuth1);
    await sq1.waitOpcode(327);
    const sqAuth2 = PacketWriter.withOpcode(6, 2);
    sqAuth2.u8(1); sqAuth2.str("p31_b"); sqAuth2.u32(b.authKey);
    sq2.send(sqAuth2);
    await sq2.waitOpcode(327);
    const sqBub = PacketWriter.withOpcode(371, 2);
    sqBub.u8(0); sqBub.str("sq\r\n[SYS]\x00hi");
    sq1.send(sqBub);
    const sq25 = (await sq2.waitOpcode(25)).reader;
    expect(sq25.str()).toBe("sq[SYS]hi");
    sq1.close();
    sq2.close();

    a.chClient.close();
    b.chClient.close();
    await Bun.sleep(25);
  });

  test("48. Phase 32 P2 hardening & ops: matchForceReturnTimer, CS 6 maxUsers/level recheck, CS 3/34 dup-check rate-limit, minPasswordLength + legacy login, configurable Argon2id, UDP issuedIp binding, cross-service/in-room 388/389/37 guards, opt-in filterstr.ssd masking, adminCli maintenance", async () => {
    // (1) Configurable Argon2id memoryCost & timeCost encoded in stored hash
    const strongDb = new GameDatabase(":memory:", {
      seedWelcomeCoupon: false,
      argon2MemoryKb: 8192,
      argon2TimeCost: 2,
    });
    const strongAcc = await strongDb.createAccount("argon_u", "StrongPass!1");
    expect(strongAcc.account.password_hash).toContain("$argon2id$");
    expect(strongAcc.account.password_hash).toContain("m=8192,t=2");
    expect(await strongDb.verifyAccountPassword(strongAcc.account.id, "StrongPass!1")).toBe(true);
    strongDb.close();

    // (2) Dedicated server with fast post-match return timers, minPasswordLength=8, enableChatFilter=true, channel capacity=2
    const p32Srv = await startBnbServer(
      loadConfig({
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        dbPath: ":memory:",
        assetsDir: "..",
        autoRegister: true,
        minPasswordLength: 8,
        enableChatFilter: true,
        matchReturnProbeMs: 80,
        matchForceReturnMs: 100,
      }),
    );
    p32Srv.config.channels[0]!.maxUsers = 2;
    p32Srv.config.channels[0]!.maxLevel = 10;
    try {
      // Loaded all 30 TW v34 filterstr.ssd phrases without modifying repo file
      expect(p32Srv.world.chatFilterWords.length).toBe(30);

      // (3) minPasswordLength=8 blocks CS 4, CS 35, and CS 2 auto-register with short password,
      //     while allowing an existing legacy account with a 4-char password to log in!
      await p32Srv.db.createAccount("legacy4", "abcd");
      const lgCli = await TestClient.open(p32Srv.ports.loginTcp);
      const shortReg = PacketWriter.withOpcode(4, 2);
      shortReg.str("short_u1"); shortReg.str("1234567"); shortReg.str(""); shortReg.str(""); shortReg.str(""); shortReg.u8(0);
      lgCli.send(shortReg);
      expect((await lgCli.waitOpcode(6)).reader.u8()).toBe(1);
      expect(p32Srv.db.findAccountByUsername("short_u1")).toBeNull();

      const shortExt = PacketWriter.withOpcode(35, 2);
      shortExt.str("short_u2"); shortExt.str("1234567"); shortExt.str(""); shortExt.str(""); shortExt.str(""); shortExt.u8(0);
      lgCli.send(shortExt);
      expect((await lgCli.waitOpcode(36)).reader.u8()).toBe(1);
      expect(p32Srv.db.findAccountByUsername("short_u2")).toBeNull();

      const shortAuto = PacketWriter.withOpcode(2, 2);
      shortAuto.u8(1);
      shortAuto.encStr("short_u3", ENC_STR_KEY_USER);
      shortAuto.encStr("1234567", ENC_STR_KEY_PASS);
      lgCli.send(shortAuto);
      expect((await lgCli.waitOpcode(4)).reader.u8()).toBe(1);
      expect(p32Srv.db.findAccountByUsername("short_u3")).toBeNull();

      // Legacy 4-char password still authenticates
      const legLogin = PacketWriter.withOpcode(2, 2);
      legLogin.u8(1);
      legLogin.encStr("legacy4", ENC_STR_KEY_USER);
      legLogin.encStr("abcd", ENC_STR_KEY_PASS);
      lgCli.send(legLogin);
      expect((await lgCli.waitOpcode(4)).reader.u8()).toBe(0);

      // CS 36 rejects short new password
      const shortChg = PacketWriter.withOpcode(36, 2);
      shortChg.str("abcd"); shortChg.str("1234567");
      lgCli.send(shortChg);
      expect((await lgCli.waitOpcode(37)).reader.u8()).toBe(1);

      // (4) CS 3 & CS 34 IP rate-limiting (60/60s) fails closed with taken=1 and prunes cleanly
      p32Srv.world.dupCheckAttemptsByIp.clear();
      p32Srv.world.dupCheckAttemptsByIp.set(
        "127.0.0.1",
        Array.from({ length: 60 }, () => Date.now()),
      );
      const d3 = PacketWriter.withOpcode(3, 2);
      d3.str("brand_new_unused_name_3");
      lgCli.send(d3);
      expect((await lgCli.waitOpcode(5)).reader.u8()).toBe(1);

      const d34 = PacketWriter.withOpcode(34, 2);
      d34.u8(0); d34.str("brand_new_unused_name_34");
      lgCli.send(d34);
      const r35 = (await lgCli.waitOpcode(35)).reader;
      expect(r35.u8()).toBe(0);
      expect(r35.u8()).toBe(1);

      // Aging timestamps past 60s prunes the map entry
      p32Srv.world.dupCheckAttemptsByIp.set("127.0.0.1", [Date.now() - 120_000]);
      p32Srv.world.pruneRateLimitTrackers();
      expect(p32Srv.world.dupCheckAttemptsByIp.size).toBe(0);
      lgCli.close();

      // (5) CS 6 channel capacity (maxUsers=2) & level bounds (1..10) re-validation
      const u1 = await loginAndEnterChannel(p32Srv, "p32_u1", "LongPass123");
      const u2 = await loginAndEnterChannel(p32Srv, "p32_u2", "LongPass123");
      // Verify real login token recorded issuedIp
      expect(p32Srv.world.authTokens.get(u1.authKey)?.issuedIp).toBeTruthy();

      // Reconnecting u1 into full channel (2/2) succeeds because u1 replaces its own slot
      const u1Recon = await TestClient.open(p32Srv.ports.channelTcp);
      const rAuth = PacketWriter.withOpcode(6, 2);
      rAuth.u8(1); rAuth.str("p32_u1"); rAuth.u32(u1.authKey);
      u1Recon.send(rAuth);
      await u1Recon.waitOpcode(13);
      u1.chClient.close();
      await Bun.sleep(20);

      // Third user u3 bypassing CS 5 with a forged/stale token targeting channel 1 is denied with SC 14(2)
      const acc3 = await p32Srv.db.createAccount("p32_u3", "LongPass123");
      const tok3 = p32Srv.world.issueAuthToken({
        accountId: acc3.account.id,
        charId: acc3.character.id,
        username: acc3.account.username,
        nickname: acc3.character.nickname,
        targetChannelId: 1,
        targetChannelType: 1,
        issuedIp: "198.51.100.7",
      });
      const u3Ch = await TestClient.open(p32Srv.ports.channelTcp);
      const u3Auth = PacketWriter.withOpcode(6, 2);
      u3Auth.u8(1); u3Auth.str("p32_u3"); u3Auth.u32(tok3.authKey);
      u3Ch.send(u3Auth);
      expect((await u3Ch.waitOpcode(14)).reader.u8()).toBe(2);

      // (6) Unattached UDP token with issuedIp="198.51.100.7" cannot be hijacked from 127.0.0.1
      const udpHijack = dgram.createSocket("udp4");
      const udpVictim = dgram.createSocket("udp4");
      await new Promise<void>((res) => udpHijack.bind(0, "127.0.0.1", () => res()));
      await new Promise<void>((res) => udpVictim.bind(0, "127.0.0.1", () => res()));
      let hijackedBytes = 0;
      udpVictim.on("message", (m) => { hijackedBytes += m.length; });
      const wrapU = (src: number, dst: number, body: Uint8Array) => {
        const b = new Uint8Array(8 + body.length);
        const dv = new DataView(b.buffer);
        dv.setUint32(0, src, false); dv.setUint32(4, dst, false);
        b.set(body, 8);
        return encodeMtUdpFrame(b);
      };
      udpVictim.send(wrapU(u2.authKey, tok3.authKey, new Uint8Array([4, 0, 1])), p32Srv.ports.udpRelay, "127.0.0.1");
      await Bun.sleep(20);
      udpHijack.send(wrapU(tok3.authKey, u2.authKey, new Uint8Array([1, 0xde, 0xad])), p32Srv.ports.udpRelay, "127.0.0.1");
      await Bun.sleep(40);
      expect(hijackedBytes).toBe(0);
      udpHijack.close();
      udpVictim.close();

      // Out-of-range level (50 > maxLevel 10) denied on CS 6 even when room exists
      p32Srv.config.channels[0]!.maxUsers = 10;
      p32Srv.db.db.query("UPDATE characters SET level = 50 WHERE id = ?").run(acc3.character.id);
      const u3AuthLvl = PacketWriter.withOpcode(6, 2);
      u3AuthLvl.u8(1); u3AuthLvl.str("p32_u3"); u3AuthLvl.u32(tok3.authKey);
      u3Ch.send(u3AuthLvl);
      expect((await u3Ch.waitOpcode(14)).reader.u8()).toBe(2);
      u3Ch.close();

      // (7) Opt-in filterstr.ssd server-side chat masking (public chat CS 16 -> SC 20 & bubble CS 22 -> SC 25)
      const sampleBad = p32Srv.world.chatFilterWords[0]!;
      const chatPkt = PacketWriter.withOpcode(16, 2);
      chatPkt.u8(1); chatPkt.str(`hello ${sampleBad} world`);
      u1Recon.send(chatPkt);
      const sc20 = (await u2.chClient.waitOpcode(20)).reader.str();
      expect(sc20).toBe(`p32_u1 : hello ${"*".repeat(sampleBad.length)} world`);

      const bubPkt = PacketWriter.withOpcode(22, 2);
      bubPkt.u8(0); bubPkt.str(`x${sampleBad}y`);
      u1Recon.send(bubPkt);
      expect((await u2.chClient.waitOpcode(25)).reader.str()).toBe(`x${"*".repeat(sampleBad.length)}y`);

      // (8) Cross-service isolation: CS 37 ignored on channel; CS 388/389 ignored on shop; CS 388/389 ignored in room
      const bad37OnCh = PacketWriter.withOpcode(37, 2);
      bad37OnCh.u8(1); bad37OnCh.u8(1); bad37OnCh.str("p32_u1"); bad37OnCh.u32(0x1111);
      u1Recon.send(bad37OnCh);
      expect(await u1Recon.waitOpcode(14, 60).then(() => true, () => false)).toBe(false);

      const mkR = PacketWriter.withOpcode(75, 2);
      mkR.str("ForceRet"); mkR.str(""); mkR.u8(0); mkR.u8(1); mkR.u8(0); mkR.u32(1);
      u1Recon.send(mkR);
      const p82 = (await u1Recon.waitOpcode(82)).reader;
      expect(p82.u8()).toBe(0);
      const rid = p82.u16();
      const rkey = p82.u32();

      // While in room, CS 388 and CS 389 must be silently ignored (no SC 373 / SC 13)
      u1Recon.send(PacketWriter.withOpcode(388, 2));
      expect(await u1Recon.waitOpcode(373, 50).then(() => true, () => false)).toBe(false);
      u1Recon.send(PacketWriter.withOpcode(389, 2));
      expect(await u1Recon.waitOpcode(13, 50).then(() => true, () => false)).toBe(false);

      // (9) matchForceReturnTimer: when players settle and withhold CS 146, server probes SC 185 and forces SC 156 return
      const jR = PacketWriter.withOpcode(76, 2);
      jR.u16(rid); jR.u32(rkey); jR.str("");
      u2.chClient.send(jR);
      expect((await u2.chClient.waitOpcode(83)).reader.u8()).toBe(0);
      const sg = PacketWriter.withOpcode(93, 2);
      sg.u32(1); sg.u32(0); sg.u8(0); sg.u32(1);
      u1Recon.send(sg);
      await u1Recon.waitOpcode(115);
      await u2.chClient.waitOpcode(115);
      u1Recon.send(PacketWriter.withOpcode(130, 2));
      u2.chClient.send(PacketWriter.withOpcode(130, 2));
      await u1Recon.waitOpcode(137);
      await u2.chClient.waitOpcode(137);
      // u2 gets trapped & killed by u1 -> match settles (SC 151)
      const trap = PacketWriter.withOpcode(113, 2);
      trap.u8((0x2 << 4) | 1); trap.u16(120); trap.u16(160);
      u2.chClient.send(trap);
      await u1Recon.waitOpcode(147);
      const die = PacketWriter.withOpcode(113, 2);
      die.u8((0x4 << 4) | 1); die.u16(120); die.u16(160); die.u8(0); die.u8(0);
      u1Recon.send(die);
      await u1Recon.waitOpcode(151);
      await u2.chClient.waitOpcode(151);
      // Neither sends CS 146 -> SC 185 probe at 80ms, forced SC 156 return at +100ms!
      await u1Recon.waitOpcode(185, 1000);
      await u1Recon.waitOpcode(156, 1000);
      await u2.chClient.waitOpcode(156, 1000);
      const fRoom = p32Srv.world.getRoom(1, rid)!;
      expect(fRoom.isPlaying).toBe(false);
      expect(fRoom.matchStarted).toBe(false);
      expect(fRoom.matchSettled).toBe(false);

      // Shop socket ignores CS 388 & CS 389
      const shopCli = await TestClient.open(p32Srv.ports.shopTcp);
      const sAuth = PacketWriter.withOpcode(37, 2);
      sAuth.u8(1); sAuth.u8(1); sAuth.str("p32_u1"); sAuth.u32(u1.authKey);
      shopCli.send(sAuth);
      await shopCli.waitOpcode(16);
      shopCli.send(PacketWriter.withOpcode(388, 2));
      shopCli.send(PacketWriter.withOpcode(389, 2));
      expect(await shopCli.waitOpcode(373, 50).then(() => true, () => false)).toBe(false);
      expect(await shopCli.waitOpcode(13, 50).then(() => true, () => false)).toBe(false);
      shopCli.close();

      u1Recon.close();
      u2.chClient.close();
      await Bun.sleep(25);

      // (10) adminCli maintenance commands: list-coupons, delete-coupon, prune-expired-items, prune-old-memos, prune-qmark
      expect(await runAdminCommand(p32Srv.db, ["list-coupons"])).toContain("WELCOME2026");
      expect(await runAdminCommand(p32Srv.db, ["delete-coupon", "WELCOME2026"])).toContain("Deleted");
      expect(await runAdminCommand(p32Srv.db, ["list-coupons"])).toBe("(no coupons)");

      p32Srv.db.addInventoryItem(acc3.character.id, 2001, 1, Date.now() - 5000);
      p32Srv.db.addInventoryItem(acc3.character.id, 2002, 1, Date.now() + 86_400_000);
      expect(await runAdminCommand(p32Srv.db, ["prune-expired-items"])).toContain("Pruned 1");

      const oldMemo = p32Srv.db.addMemo(acc3.character.id, "GM", "old-read");
      p32Srv.db.db
        .query("UPDATE memos SET is_read = 1, created_at = ? WHERE id = ?")
        .run(Date.now() - 40 * 86_400_000, oldMemo.id);
      p32Srv.db.addMemo(acc3.character.id, "GM", "fresh-unread");
      expect(await runAdminCommand(p32Srv.db, ["prune-old-memos", "30"])).toContain("Pruned 1");

      const prevTwDay = Math.floor((Date.now() + 8 * 3_600_000) / 86_400_000) - 2;
      p32Srv.db.tryConsumeDailyQmark(acc3.character.id, prevTwDay, 20);
      expect(await runAdminCommand(p32Srv.db, ["prune-qmark"])).toContain("Pruned 1");
    } finally {
      p32Srv.stop();
    }
  });

  test("49. Phase 33 P3 architecture & economy: external JSON config validation/loading, per-instance extraShopItems/extraMaps, custom starter/fees/rates, marketTaxBps, giftExpireDays + prune-expired-gifts, structured JSON logger, HTTP /health & /metrics (?format=prom)", async () => {
    // (1) Strict validation rejects malformed JSON, invalid tax bps, duplicate channel IDs
    expect(() => parseExternalConfigJson("{bad", 3840, 3842)).toThrow(/Invalid JSON/);
    expect(() => parseExternalConfigJson("[]", 3840, 3842)).toThrow(/JSON object/);
    expect(() => parseExternalConfigJson(JSON.stringify({ economy: { marketTaxBps: 9999 } }), 3840, 3842)).toThrow(
      /marketTaxBps/,
    );
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          channels: [
            { id: 1, name: "A", channelType: 1, maxUsers: 10, minLevel: 0, maxLevel: 99 },
            { id: 1, name: "B", channelType: 1, maxUsers: 10, minLevel: 0, maxLevel: 99 },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/Duplicate channel id/);

    // (2) Valid example file server/config.example.json loads cleanly via configFile
    const cfgFromExample = loadConfig({
      configFile: "config.example.json",
      loginPort: 0,
      loginUdpPort: 0,
      channelPort: 0,
      shopPort: 0,
      squarePort: 0,
      udpRelayPort: 0,
      metricsPort: 0,
      dbPath: ":memory:",
      assetsDir: "",
      logFormat: "json",
      economy: {
        starterLucci: 77_000,
        starterCash: 22_000,
        megaphoneFee: 250,
        coupleRingFee: 800,
        guildCreateFee: 2_500,
        marketTaxBps: 1000, // 10% seller tax
        giftExpireDays: 7,
        expRate: 2.0,
        lucciRate: 3.0,
      },
      extraMaps: [
        {
          id: 999,
          code: 999,
          themeType: 1,
          name: "活動地圖",
          desc: "JSON 掛載",
          fileName: "Village10",
          themeFile: "Village",
          rgbColor: 0x33aa55,
          modeFlags: 1,
          minPlayers: 1,
          maxPlayers: 8,
        },
      ],
    });
    expect(cfgFromExample.motd).toContain("自訂伺服器");
    expect(cfgFromExample.extraShopItems.some((i) => i.itemId === 9001)).toBe(true);

    const p33Srv = await startBnbServer(cfgFromExample);
    try {
      // Per-instance catalogs merged without polluting the shared `srv` instance
      expect(p33Srv.world.shopItemMap.has(9001)).toBe(true);
      expect(srv.world.shopItemMap.has(9001)).toBe(false);
      expect(p33Srv.world.mapDefMap.has(999)).toBe(true);
      expect(srv.world.mapDefMap.has(999)).toBe(false);

      // (3) Custom starterLucci & starterCash applied to new accounts
      const u1 = await loginAndEnterChannel(p33Srv, "p33_u1", "pass33");
      const u2 = await loginAndEnterChannel(p33Srv, "p33_u2", "pass33");
      const acc1 = p33Srv.db.findAccountByUsername("p33_u1")!;
      const ch1 = p33Srv.db.getCharacterByNickname("p33_u1")!;
      const ch2 = p33Srv.db.getCharacterByNickname("p33_u2")!;
      expect(acc1.cash_balance).toBe(22_000);
      expect(ch1.lucci).toBe(77_000);

      // (4) Extra shop item 9001 from config.example.json is actually purchasable via CS 273!
      const buy9001 = PacketWriter.withOpcode(273, 2);
      buy9001.u32(9001);
      u1.chClient.send(buy9001);
      expect((await u1.chClient.waitOpcode(200)).reader.u8()).toBe(0);
      expect(p33Srv.db.getCharacterById(ch1.id)!.lucci).toBe(77_000 - 1_500);
      expect(p33Srv.db.getInventory(ch1.id).some((it) => it.item_id === 9001)).toBe(true);

      // (5) Custom megaphoneFee (250) & guildCreateFee (2500)
      const mega = PacketWriter.withOpcode(72, 2);
      mega.u8(0); mega.u8(0); mega.u8(1); mega.str("hello p33");
      u1.chClient.send(mega);
      await u1.chClient.waitOpcode(80);
      expect(p33Srv.db.getCharacterById(ch1.id)!.lucci).toBe(77_000 - 1_500 - 250);

      const mkG = PacketWriter.withOpcode(342, 2);
      mkG.str("p33_u1"); mkG.str("P33Guild"); mkG.str("intro"); mkG.str("notice"); mkG.str("TAG"); mkG.u32(0);
      u1.chClient.send(mkG);
      expect((await u1.chClient.waitOpcode(296)).reader.u8()).toBe(1);
      expect(p33Srv.db.getCharacterById(ch1.id)!.lucci).toBe(77_000 - 1_500 - 250 - 2_500);

      // (6) Market tax (1000 bps = 10%): buyer pays 1000, seller receives 900 claimable, tax metric += 100
      const listInv = p33Srv.db.addInventoryItem(ch1.id, 9001, 1);
      const listing = p33Srv.db.createMarketListing(ch1.id, listInv.uid, 1_000, 1, 0)!;
      const buyMkt = PacketWriter.withOpcode(333, 2);
      buyMkt.u32(listing.id);
      u2.chClient.send(buyMkt);
      expect((await u2.chClient.waitOpcode(288)).reader.u16()).toBe(0);
      expect(p33Srv.db.getCharacterById(ch2.id)!.lucci).toBe(77_000 - 1_000);
      expect(p33Srv.db.getClaimableMarketLucci(ch1.id)).toBe(900);
      expect(p33Srv.world.metrics.marketTrades).toBe(1);
      expect(p33Srv.world.metrics.marketTaxCollectedLucci).toBe(100);

      // (7) Gift expiry (giftExpireDays=7): newly sent gift has expire_at > now; expired gift hidden, unclaimable, and pruned by adminCli
      const gSend = PacketWriter.withOpcode(283, 2);
      gSend.u32(1001); gSend.str("p33_u2"); gSend.str("expiring gift");
      u1.chClient.send(gSend);
      const g238 = (await u1.chClient.waitOpcode(238)).reader;
      g238.str(); g238.u32(); g238.raw(8);
      expect(g238.u8()).toBe(0);
      const gifts = p33Srv.db.getUnclaimedGifts(ch2.id);
      expect(gifts.length).toBe(1);
      expect(gifts[0]!.expire_at).toBeGreaterThan(Date.now() + 6 * 86_400_000);

      // Force expire gift -> excluded from getUnclaimedGifts & rejected by claimGift & deleted by prune-expired-gifts
      p33Srv.db.db.query("UPDATE gifts SET expire_at = ? WHERE id = ?").run(Date.now() - 1000, gifts[0]!.id);
      expect(p33Srv.db.getUnclaimedGifts(ch2.id).length).toBe(0);
      expect(p33Srv.db.claimGift(ch2.id, gifts[0]!.id)).toBeNull();
      expect(await runAdminCommand(p33Srv.db, ["prune-expired-gifts"])).toContain("Pruned 1");

      // (8) Custom expRate (2.0) & lucciRate (3.0) + match metrics
      const preLucci1 = p33Srv.db.getCharacterById(ch1.id)!.lucci;
      const preExp1 = p33Srv.db.getCharacterById(ch1.id)!.exp;
      const mkR = PacketWriter.withOpcode(75, 2);
      mkR.str("RateRoom"); mkR.str(""); mkR.u8(0); mkR.u8(1); mkR.u8(0); mkR.u32(1);
      u1.chClient.send(mkR);
      const p82 = (await u1.chClient.waitOpcode(82)).reader;
      expect(p82.u8()).toBe(0);
      const rid = p82.u16();
      const rkey = p82.u32();
      const jR = PacketWriter.withOpcode(76, 2);
      jR.u16(rid); jR.u32(rkey); jR.str("");
      u2.chClient.send(jR);
      expect((await u2.chClient.waitOpcode(83)).reader.u8()).toBe(0);
      const sg = PacketWriter.withOpcode(93, 2);
      sg.u32(1); sg.u32(0); sg.u8(0); sg.u32(1);
      u1.chClient.send(sg);
      await u1.chClient.waitOpcode(115);
      await u2.chClient.waitOpcode(115);
      u1.chClient.send(PacketWriter.withOpcode(130, 2));
      u2.chClient.send(PacketWriter.withOpcode(130, 2));
      await u1.chClient.waitOpcode(137);
      await u2.chClient.waitOpcode(137);
      const trap = PacketWriter.withOpcode(113, 2);
      trap.u8((0x2 << 4) | 1); trap.u16(120); trap.u16(160);
      u2.chClient.send(trap);
      await u1.chClient.waitOpcode(147);
      const die = PacketWriter.withOpcode(113, 2);
      die.u8((0x4 << 4) | 1); die.u16(120); die.u16(160); die.u8(0); die.u8(0);
      u1.chClient.send(die);
      await u1.chClient.waitOpcode(151);
      await u2.chClient.waitOpcode(151);
      // Win + 1 kill: baseExp = 120+25 = 145 (*2 = 290), baseLucci = 250+50 = 300 (*3 = 900)
      const post1 = p33Srv.db.getCharacterById(ch1.id)!;
      expect(post1.exp - preExp1).toBe(290);
      expect(post1.lucci - preLucci1).toBe(900);

      // (9) HTTP /health, /metrics (JSON), and /metrics?format=prom (Prometheus text)
      expect(p33Srv.ports.metricsHttp).toBeGreaterThan(0);
      const base = `http://127.0.0.1:${p33Srv.ports.metricsHttp}`;
      const hRes = await fetch(`${base}/health`);
      expect(hRes.status).toBe(200);
      const hJson = (await hRes.json()) as { status: string; protocolVersion: number; sessions: number };
      expect(hJson.status).toBe("ok");
      expect(hJson.protocolVersion).toBe(34);
      expect(hJson.sessions).toBe(2);

      const mRes = await fetch(`${base}/metrics`);
      expect(mRes.status).toBe(200);
      const mJson = (await mRes.json()) as {
        catalogItems: number;
        catalogMaps: number;
        counters: { matchesStarted: number; matchesSettled: number; marketTaxCollectedLucci: number };
      };
      expect(mJson.catalogItems).toBe(DEFAULT_SHOP_ITEMS.length + cfgFromExample.extraShopItems.length); // 19 default + config.example.json (9001, 9002)
      expect(mJson.catalogMaps).toBe(13); // 12 default + 999
      expect(mJson.counters.matchesStarted).toBe(1);
      expect(mJson.counters.matchesSettled).toBe(1);
      expect(mJson.counters.marketTaxCollectedLucci).toBe(100);

      const pRes = await fetch(`${base}/metrics?format=prom`);
      expect(pRes.status).toBe(200);
      const pText = await pRes.text();
      expect(pText).toContain("bnb_matches_settled_total 1");
      expect(pText).toContain("bnb_market_tax_collected_lucci_total 100");
      expect((await fetch(`${base}/missing`)).status).toBe(404);

      // (10) Structured JSON logger emits valid NDJSON
      const logged: string[] = [];
      const origLog = console.log;
      console.log = (msg: string) => logged.push(msg);
      try {
        const jl = createLogger({ format: "json", verbose: false });
        jl.debug("ignored.debug");
        jl.info("test.event", { count: 42 });
      } finally {
        console.log = origLog;
      }
      expect(logged.length).toBe(1);
      const parsedLog = JSON.parse(logged[0]!) as { level: string; event: string; count: number; ts: string };
      expect(parsedLog.level).toBe("info");
      expect(parsedLog.event).toBe("test.event");
      expect(parsedLog.count).toBe(42);
      expect(parsedLog.ts.length).toBeGreaterThan(10);

      u1.chClient.close();
      u2.chClient.close();
      await Bun.sleep(25);
    } finally {
      p33Srv.stop();
    }
  });

  test("50. Phase 34 CA.exe protocol fixes & full catalog externalization: extraPackages/extraQuests/chargeUrl, adminCli check-config, CS 275 gift popup accept/reject, CS 29 Argon2id secondary auth, CS 296->SC 222, CS 297/304 silent, CS 298/305->SC 224, CS 299->SC 240 (<=3), CS 314->SC 256", async () => {
    // (1) Strict chargeUrl validation (guards CA.exe ShellExecuteA("open", lpFile))
    expect(validateChargeUrl("")).toBe("");
    expect(validateChargeUrl("https://pay.example.com/charge")).toBe("https://pay.example.com/charge");
    expect(validateChargeUrl("http://127.0.0.1:8080/topup")).toBe("http://127.0.0.1:8080/topup");
    for (const bad of [
      "file:///C:/Windows/System32/calc.exe",
      "javascript:alert(1)",
      "ftp://example.com/x",
      'https://example.com/?a=1"calc',
      "https://example.com/with space",
      "https://example.com/\r\nbad",
      `https://example.com/${"a".repeat(250)}`,
    ]) {
      expect(() => validateChargeUrl(bad)).toThrow();
    }

    // (2) Duplicate detection in extraShopItems/extraMaps/extraQuests & package reference integrity
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          extraShopItems: [
            { itemId: 9100, category: 10, name: "A", price: 10, currency: "lucci" },
            { itemId: 9100, category: 10, name: "B", price: 20, currency: "lucci" },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/Duplicate itemId 9100/);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          extraQuests: [
            { questId: 9100, rewardLucci: 100 },
            { questId: 9100, rewardLucci: 200 },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/Duplicate questId 9100/);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          extraPackages: [{ packageItemId: 8001, childItemId: 8001, repeatCount: 1 }],
        }),
        3840,
        3842,
      ),
    ).toThrow(/cannot be identical/);
    expect(() =>
      mergeServerCatalogs({
        extraPackages: [{ packageItemId: 99999, childItemId: 1001, repeatCount: 1 }],
      }),
    ).toThrow(/unknown packageItemId 99999/);
    expect(() =>
      mergeServerCatalogs({
        extraPackages: [{ packageItemId: 8001, childItemId: 99998, repeatCount: 1 }],
      }),
    ).toThrow(/unknown childItemId 99998/);

    // (3) adminCli check-config validates config.example.json offline without creating any DB file
    const checkSummary = runCheckConfig("config.example.json");
    expect(checkSummary).toContain("Config OK (config.example.json)");
    expect(checkSummary).toContain("shopItems     : 21 (+2 override/extra)");
    expect(checkSummary).toContain("packages      : 2 bundles / 4 entries (+2 override/extra)");
    expect(checkSummary).toContain("quests        : 13 (+1 override/extra)");
    expect(await runAdminCommand(srv.db, ["check-config", "config.example.json"])).toContain("Config OK");

    const ghostDbPath = `/tmp/bnb_p34_should_not_exist_${Date.now()}.db`;
    const cliProc = Bun.spawnSync(
      [process.execPath, "run", "src/tools/adminCli.ts", "--db", ghostDbPath, "check-config", "config.example.json"],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(cliProc.exitCode).toBe(0);
    expect(cliProc.stdout.toString()).toContain("Config OK (config.example.json)");
    expect(await Bun.file(ghostDbPath).exists()).toBe(false);

    // (4) Boot isolated server from config.example.json + custom safe chargeUrl
    const chargeUrl = "https://pay.example.com/bnb/charge";
    const p34Srv = await startBnbServer(
      loadConfig({
        configFile: "config.example.json",
        chargeUrl,
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        dbPath: ":memory:",
        assetsDir: "",
      }),
    );
    try {
      // Isolated per-instance packages & quests do not leak into shared `srv`
      expect(p34Srv.world.packageMap.has(9002)).toBe(true);
      expect(srv.world.packageMap.has(9002)).toBe(false);
      expect(p34Srv.world.questMap.get(9001)).toEqual({ questId: 9001, rewardLucci: 800, rewardExp: 120 });
      expect(srv.world.questMap.has(9001)).toBe(false);

      const u1 = await loginAndEnterChannel(p34Srv, "p34_u1", "secret34");
      const u2 = await loginAndEnterChannel(p34Srv, "p34_u2", "secret34_b");
      const ch1 = p34Srv.db.getCharacterByNickname("p34_u1")!;
      const ch2 = p34Srv.db.getCharacterByNickname("p34_u2")!;

      // (5) Shop auth S->C 16 carries configured chargeUrl; C->S 258 streams merged packagemap.ini incl. 9002
      const shopC = await TestClient.open(p34Srv.ports.shopTcp);
      const auth37 = PacketWriter.withOpcode(37, 2);
      auth37.u8(1); // shop
      auth37.u8(1); // count
      auth37.str("p34_u1");
      auth37.u32(u1.authKey);
      shopC.send(auth37);
      const p16 = await shopC.waitOpcode(16);
      p16.reader.u8(); // playerIdx
      p16.reader.u8(); // flag
      p16.reader.u32(); // unused
      p16.reader.u32(); // lucci
      const fxHash = p16.reader.u32();
      const strHash = p16.reader.u32();
      const pkgHash = p16.reader.u32();
      expect(p16.reader.str()).toBe(chargeUrl);

      shopC.send(PacketWriter.withOpcode(258, 2));
      const p66 = await shopC.waitOpcode(66);
      const pkgRaw = decodeSmartStream(p66.reader.smartStream()).raw;
      const pkgReader = new SmartStreamReader(pkgRaw);
      const pkgCnt = pkgReader.u16();
      expect(pkgCnt).toBe(4);
      const pkgPairs: Array<[number, number]> = [];
      for (let i = 0; i < pkgCnt; i++) {
        const pid = pkgReader.u32();
        const cid = pkgReader.u32();
        pkgReader.u32(); // repeatCount
        pkgReader.u32(); // flags
        pkgPairs.push([pid, cid]);
      }
      expect(pkgPairs).toContainEqual([9002, 9001]);
      expect(pkgPairs).toContainEqual([9002, 1001]);

      // Buy external bundle 9002 -> expands atomically into child 9001 + 1001
      const needleBefore = p34Srv.db
        .getInventory(ch1.id)
        .filter((r) => r.item_id === 1001)
        .reduce((sum, r) => sum + r.quantity, 0);
      const buy9002 = PacketWriter.withOpcode(273, 2);
      buy9002.u32(9002);
      buy9002.u32(0);
      shopC.send(buy9002);
      const r200 = await shopC.waitOpcode(200);
      expect(r200.reader.u8()).toBe(0); // BuyResult OK
      expect(p34Srv.db.getInventory(ch1.id).some((r) => r.item_id === 9001)).toBe(true);
      const needleAfter = p34Srv.db
        .getInventory(ch1.id)
        .filter((r) => r.item_id === 1001)
        .reduce((sum, r) => sum + r.quantity, 0);
      expect(needleAfter).toBe(needleBefore + 10);

      // (6) External quest 9001 grants both rewardLucci (800) AND rewardExp (120) once
      const lucciPreQ = p34Srv.db.getCharacterById(ch1.id)!.lucci;
      const expPreQ = p34Srv.db.getCharacterById(ch1.id)!.exp;
      const sendQ9001 = () => {
        const q = PacketWriter.withOpcode(44, 2);
        q.u8(0);
        q.u32(9001);
        q.u32(0);
        u1.chClient.send(q);
      };
      sendQ9001();
      await u1.chClient.waitOpcode(248);
      sendQ9001(); // replay must not double-grant
      await u1.chClient.waitOpcode(248);
      const ch1AfterQ = p34Srv.db.getCharacterById(ch1.id)!;
      expect(ch1AfterQ.lucci).toBe(lucciPreQ + 800);
      expect(ch1AfterQ.exp).toBe(expPreQ + 120);

      // (7) Real CA.exe C->S 275 gift popup decision batch (sub_619D29 L477382)
      const gAcceptBundle = p34Srv.db.addGift(ch2.id, "p34_u1", 9002, 1, "bundle gift");
      const gRejectItem = p34Srv.db.addGift(ch2.id, "p34_u1", 3001, 2, "declined gift");
      const gExpired = p34Srv.db.addGift(ch2.id, "p34_u1", 4001, 1, "expired gift", 200, Date.now() - 10_000);
      const cs275 = PacketWriter.withOpcode(275, 2);
      cs275.u8(0); // playerIdx
      cs275.u16(3); // count
      cs275.u32(gAcceptBundle.id);
      cs275.u32(1); // OK -> claim & expand 9002
      cs275.u32(gRejectItem.id);
      cs275.u32(0); // Cancel -> reject
      cs275.u32(gExpired.id);
      cs275.u32(1); // Expired -> must NOT claim
      u2.chClient.send(cs275);
      // Must receive S->C 196 inventory push and NEVER S->C 267
      const invOrBad = await u2.chClient.waitFor((p) => p.opcode === 196 || p.opcode === 267);
      expect(invOrBad.opcode).toBe(196);
      const inv2 = p34Srv.db.getInventory(ch2.id);
      expect(inv2.some((r) => r.item_id === 9001)).toBe(true); // expanded from 9002!
      expect(inv2.some((r) => r.item_id === 3001)).toBe(false); // rejected!
      expect(inv2.some((r) => r.item_id === 4001)).toBe(false); // expired!
      expect(p34Srv.db.getUnclaimedGifts(ch2.id).length).toBe(0);

      // (8) C->S 29 real Argon2id secondary auth -> S->C 33 (sub_4779BB)
      const sendSec29 = async (user?: string, pass?: string): Promise<number> => {
        const w = PacketWriter.withOpcode(29, 2);
        if (user !== undefined) w.str(user);
        if (pass !== undefined) w.str(pass);
        u1.chClient.send(w);
        const r33 = await u1.chClient.waitOpcode(33);
        const code = r33.reader.u8();
        expect(r33.reader.remaining).toBe(0);
        return code;
      };
      expect(await sendSec29()).toBe(7); // empty -> NCFailed
      expect(await sendSec29("no_such_user_p34", "pw")).toBe(1); // NCNotExistUser
      expect(await sendSec29("p34_u1", "wrong_pw")).toBe(2); // NCPWNotMatch
      const bannedAcc = await p34Srv.db.createAccount("p34_banned", "banpw", "p34_banned");
      p34Srv.db.db.query("UPDATE accounts SET ban_until = ? WHERE id = ?").run(Date.now() + 3_600_000, bannedAcc.account.id);
      expect(await sendSec29("p34_banned", "banpw")).toBe(4); // NCBlockByWarning
      expect(await sendSec29("p34_u1", "secret34")).toBe(0); // OK (preserves IP fail window)

      // Rate-limit check -> SC 33(3) NCBlackByFail
      const ipKey = [...p34Srv.world.sessions].find((s) => s.primary?.character.id === ch1.id)?.remoteAddress || "unknown";
      p34Srv.world.loginFailuresByIp.set(ipKey, Array.from({ length: 30 }, () => Date.now()));
      expect(await sendSec29("p34_u1", "secret34")).toBe(3);
      p34Srv.world.loginFailuresByIp.delete(ipKey);

      // (9) C->S 296 -> S->C 222 (target intro), C->S 298/305 -> S->C 224(1, hashes, chargeUrl, 0), C->S 297/304 silent
      p34Srv.db.updateCharacterProfile(ch2.id, { intro: "哈囉爆爆王P34" });
      const q296 = PacketWriter.withOpcode(296, 2);
      q296.str("p34_u2");
      u1.chClient.send(q296);
      const r222 = await u1.chClient.waitOpcode(222);
      expect(r222.reader.str()).toBe("哈囉爆爆王P34");
      expect(r222.reader.remaining).toBe(0);

      for (const syncOp of [298, 305] as const) {
        const sw = PacketWriter.withOpcode(syncOp, 2);
        if (syncOp === 298) sw.u8(0);
        u1.chClient.send(sw);
        const r224 = await u1.chClient.waitOpcode(224);
        expect(r224.reader.u8()).toBe(1);
        expect(r224.reader.u32()).toBe(fxHash);
        expect(r224.reader.u32()).toBe(strHash);
        expect(r224.reader.u32()).toBe(pkgHash);
        expect(r224.reader.str()).toBe(chargeUrl);
        expect(r224.reader.u32()).toBe(0);
        expect(r224.reader.remaining).toBe(0);
      }

      // CS 297 & CS 304 must NOT emit spurious SC 224
      u1.chClient.send(PacketWriter.withOpcode(297, 2));
      u1.chClient.send(PacketWriter.withOpcode(304, 2));
      const pingProbe = PacketWriter.withOpcode(13, 2);
      pingProbe.u32(0x3434);
      u1.chClient.send(pingProbe);
      const nextAfterSilent = await u1.chClient.waitFor((p) => p.opcode === 18 || p.opcode === 224);
      expect(nextAfterSilent.opcode).toBe(18);

      // (10) C->S 314 -> S->C 256 (self summary refresh) & C->S 299 -> S->C 240 (top-3 podium strictly <= 3)
      await p34Srv.db.createAccount("p34_top1", "pw", "冠軍玩家");
      await p34Srv.db.createAccount("p34_top2", "pw", "亞軍玩家");
      await p34Srv.db.createAccount("p34_top3", "pw", "季軍玩家");
      p34Srv.db.addCharacterExp(p34Srv.db.getCharacterByNickname("冠軍玩家")!.id, 90_000);
      p34Srv.db.addCharacterExp(p34Srv.db.getCharacterByNickname("亞軍玩家")!.id, 50_000);
      p34Srv.db.addCharacterExp(p34Srv.db.getCharacterByNickname("季軍玩家")!.id, 25_000);

      u1.chClient.send(PacketWriter.withOpcode(299, 2));
      const r240 = await u1.chClient.waitOpcode(240);
      expect(r240.reader.u8()).toBe(3); // strictly clamped to 3 despite 6 accounts in DB!
      expect(r240.reader.str()).toBe("冠軍玩家"); // rank #1 first

      u1.chClient.send(PacketWriter.withOpcode(314, 2));
      const r256 = await u1.chClient.waitOpcode(256);
      expect(r256.reader.u8()).toBe(1);
      expect(r256.reader.str()).toBe("p34_u1");

      shopC.close();
      u1.chClient.close();
      u2.chClient.close();
      await Bun.sleep(25);
    } finally {
      p34Srv.stop();
    }
  });

  test("51. Phase 35: S->C 204 nested 1P/2P gift layout (sub_619D29), mode-aware S->C 151 (Survival/Captain/StageClear/isDraw), CS 311/313/317/318 2P & CS 320 stage preservation", async () => {
    // Helper: parse exact CA.exe sub_619D29 (L476242..477408) S->C 204 packet down to remaining === 0
    const parseSc204 = (r: PacketReader) => {
      const playerCnt = r.u8();
      const players: Array<
        Array<{
          giftId: number;
          giftType: number;
          itemId: number;
          days: number;
          f1: number;
          f2: number;
          qty: number;
          sender: string;
          msg: string;
        }>
      > = [];
      for (let p = 0; p < playerCnt; p++) {
        const giftCnt = r.u8();
        const list = [];
        for (let g = 0; g < giftCnt; g++) {
          list.push({
            giftId: r.u32(),
            giftType: r.u8(),
            itemId: r.u32(),
            days: r.u32(),
            f1: r.u8(),
            f2: r.u8(),
            qty: r.u16(),
            sender: r.str(),
            msg: r.str(),
          });
        }
        players.push(list);
      }
      expect(r.remaining).toBe(0);
      return players;
    };

    // Helper: parse exact CA.exe CGameResultDocument S->C 151 packet down to remaining === 0
    const parseSc151 = (r: PacketReader, gameMode: number) => {
      const winTeam = r.u8();
      const f1 = r.u8();
      const isDraw = r.u8() !== 0;
      const f3 = r.u8();
      const f4 = r.u8();
      const effective = isDraw ? 0 : gameMode;
      const slots: Array<{
        kind: number;
        authKey?: number;
        kills?: number;
        survivalA?: number;
        survivalB?: number;
        captainFlag?: number;
        captainKillerSlot?: number;
      }> = [];
      for (let i = 0; i < 8; i++) {
        const kind = r.u8();
        if (kind === 2) {
          r.u8(); r.bool(); r.u8();
          slots.push({ kind, kills: r.u16() });
        } else if (kind === 1) {
          const authKey = r.u32();
          r.u8(); r.bool(); r.u8();
          const kills = r.u8();
          r.u32(); r.bool(); r.u32();
          r.u16(); r.u16(); r.u16(); r.u8();
          r.u8(); r.u16(); r.u16(); r.u32(); r.u8();
          let survivalA: number | undefined;
          let survivalB: number | undefined;
          let captainFlag: number | undefined;
          let captainKillerSlot: number | undefined;
          if (effective === 10) {
            survivalA = r.u8();
            survivalB = r.u8();
          } else if (effective === 12) {
            captainFlag = r.u8();
            captainKillerSlot = r.u32();
          }
          slots.push({ kind, authKey, kills, survivalA, survivalB, captainFlag, captainKillerSlot });
        } else {
          slots.push({ kind });
        }
      }
      const tails: number[] = [];
      for (const s of slots) {
        if (s.kind === 1) tails.push(r.u8());
      }
      const stageClearScore = effective === 14 ? r.u32() : undefined;
      expect(r.remaining).toBe(0);
      return { winTeam, f1, isDraw, f3, f4, slots, tails, stageClearScore };
    };

    // (1) Unit verification of all 6 specialized CGameResultDocument subclasses + isDraw fallback + 10-slot cap
    const sampleSlots: PlayerResultEntry[] = [
      {
        kind: 1,
        authKey: 101,
        teamId: 0,
        isWinner: true,
        rank: 1,
        kills: 3,
        totalExp: 500,
        totalLucci: 1000,
        gainedExp: 195,
        gainedLucci: 400,
        survivalA: 3,
        survivalB: 0,
        captainFlag: 1,
        captainKillerSlot: 0,
        tailByte: 7,
      },
      {
        kind: 1,
        authKey: 202,
        teamId: 1,
        isWinner: false,
        rank: 2,
        kills: 1,
        totalExp: 200,
        totalLucci: 800,
        gainedExp: 65,
        gainedLucci: 130,
        survivalA: 1,
        survivalB: 1,
        captainFlag: 0,
        captainKillerSlot: 0,
        tailByte: 2,
      },
      { kind: 2, teamId: 1, isWinner: false, rank: 3, kills: 0 },
      { kind: 0 }, { kind: 0 }, { kind: 0 }, { kind: 0 }, { kind: 0 },
      // Extra ladder slots 8..9 must NEVER be serialized (CA.exe loops strictly 0..7)
      { kind: 1, authKey: 901, kills: 9 },
      { kind: 1, authKey: 902, kills: 8 },
    ];
    const encodeMode = (mode: number, isDraw: boolean, stageClearScore = 0): Uint8Array => {
      const w = new PacketWriter();
      writeGameResultForMode(w, mode, { winTeam: 0, isDraw, stageClearScore }, sampleSlots);
      return w.toBytes();
    };
    const wStd = new PacketWriter();
    writeGameResultStandard(wStd, { winTeam: 0, isDraw: false }, sampleSlots);
    const stdBytes = wStd.toBytes();

    // Standard / Kart(1) / Bula(2) / Event2004(3) / RabbitCatch(4) / Hedgehog(11) / Timebomb(13) / Tutorial(15) / AIBattle(16)
    for (const mode of [0, 1, 2, 3, 4, 11, 13, 15, 16]) {
      const buf = encodeMode(mode, false);
      expect(buf.byteLength).toBe(stdBytes.byteLength);
      const parsed = parseSc151(new PacketReader(buf), mode);
      expect(parsed.slots.length).toBe(8);
      expect(parsed.tails).toEqual([7, 2]);
    }
    // Survival(10): +2 bytes per kind===1 slot (2 human slots -> +4 bytes)
    const survBuf = encodeMode(10, false);
    expect(survBuf.byteLength).toBe(stdBytes.byteLength + 4);
    const survParsed = parseSc151(new PacketReader(survBuf), 10);
    expect(survParsed.slots[0]?.survivalA).toBe(3);
    expect(survParsed.slots[0]?.survivalB).toBe(0);
    expect(survParsed.slots[1]?.survivalA).toBe(1);
    expect(survParsed.slots[1]?.survivalB).toBe(1);

    // Captain(12): +5 bytes per kind===1 slot (2 human slots -> +10 bytes)
    const capBuf = encodeMode(12, false);
    expect(capBuf.byteLength).toBe(stdBytes.byteLength + 10);
    const capParsed = parseSc151(new PacketReader(capBuf), 12);
    expect(capParsed.slots[0]?.captainFlag).toBe(1);
    expect(capParsed.slots[0]?.captainKillerSlot).toBe(0);
    expect(capParsed.slots[1]?.captainFlag).toBe(0);
    expect(capParsed.slots[1]?.captainKillerSlot).toBe(0);

    // StageClear(14): +4 trailing bytes after sub_442C4E tail
    const scBuf = encodeMode(14, false, 45600);
    expect(scBuf.byteLength).toBe(stdBytes.byteLength + 4);
    const scParsed = parseSc151(new PacketReader(scBuf), 14);
    expect(scParsed.stageClearScore).toBe(45600);

    // isDraw=true forces standard sub_444D0B byte length even for modes 10, 12, 14 (CA.exe L257492)
    for (const mode of [10, 12, 14]) {
      const drawBuf = encodeMode(mode, true, 9999);
      expect(drawBuf.byteLength).toBe(stdBytes.byteLength);
      const drawParsed = parseSc151(new PacketReader(drawBuf), mode);
      expect(drawParsed.isDraw).toBe(true);
      expect(drawParsed.stageClearScore).toBeUndefined();
    }

    // (2) Live server: 1P with 4 gifts (heap-overflow regression — outer u8 MUST be 1, inner u8 MUST be 4!)
    const p35Srv = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        dbPath: ":memory:",
        assetsDir: "..",
        matchReturnProbeMs: 100,
      }),
    );
    try {
      const sender = await loginAndEnterChannel(p35Srv, "p35_send", "pw");
      const solo = await loginAndEnterChannel(p35Srv, "p35_solo", "pw");
      const soloChar = p35Srv.db.getCharacterByNickname("p35_solo")!;
      for (let i = 1; i <= 4; i++) {
        p35Srv.db.addGift(soloChar.id, "p35_send", 1001, 1, `禮物#${i}`);
      }
      solo.chClient.send(PacketWriter.withOpcode(288, 2));
      const solo204 = parseSc204((await solo.chClient.waitOpcode(204)).reader);
      expect(solo204.length).toBe(1); // localPlayerCnt === 1 (NOT 4!)
      expect(solo204[0]!.length).toBe(4); // giftCnt === 4
      expect(solo204[0]!.map((g) => g.msg).sort()).toEqual(["禮物#1", "禮物#2", "禮物#3", "禮物#4"]);

      // (3) 2P dual-account: online gift push to 2P places gift in bucket [1], list returns both buckets,
      //     and C->S 275(playerIdx=1) claims into 2P's inventory!
      const lc = await TestClient.open(p35Srv.ports.loginTcp);
      const auth2p = PacketWriter.withOpcode(2, 2);
      auth2p.u8(2);
      auth2p.encStr("p35_1p", ENC_STR_KEY_USER);
      auth2p.encStr("pw", ENC_STR_KEY_PASS);
      auth2p.encStr("p35_2p", ENC_STR_KEY_USER);
      auth2p.encStr("pw", ENC_STR_KEY_PASS);
      auth2p.raw(new Uint8Array(16));
      auth2p.u32(0);
      auth2p.u32(0x7f000001);
      lc.send(auth2p);
      const duoAuth = parseSc4LoginOk((await lc.waitOpcode(4)).reader);
      expect(duoAuth.length).toBe(2);
      lc.close();

      const duoCh = await TestClient.open(p35Srv.ports.channelTcp);
      const c6 = PacketWriter.withOpcode(6, 2);
      c6.u8(2);
      c6.str("p35_1p"); c6.u32(duoAuth[0]!.authKey);
      c6.str("p35_2p"); c6.u32(duoAuth[1]!.authKey);
      duoCh.send(c6);
      await duoCh.waitOpcode(196);
      await duoCh.waitOpcode(78);

      const giftTo2p = PacketWriter.withOpcode(283, 2);
      giftTo2p.u32(1002);
      giftTo2p.str("p35_2p");
      giftTo2p.str("給2P的盾牌");
      sender.chClient.send(giftTo2p);
      await sender.chClient.waitOpcode(238);

      const push2p = parseSc204((await duoCh.waitOpcode(204)).reader);
      expect(push2p.length).toBe(2); // localPlayerCnt === 2
      expect(push2p[0]!.length).toBe(0); // 1P has 0
      expect(push2p[1]!.length).toBe(1); // 2P has 1!
      const gift2pId = push2p[1]![0]!.giftId;
      expect(push2p[1]![0]!.itemId).toBe(1002);
      expect(push2p[1]![0]!.msg).toBe("給2P的盾牌");

      // Add an offline gift for 1P -> C->S 288 returns [[1P gift], [2P gift]]
      const char1p = p35Srv.db.getCharacterByNickname("p35_1p")!;
      const char2p = p35Srv.db.getCharacterByNickname("p35_2p")!;
      p35Srv.db.addGift(char1p.id, "p35_send", 1003, 1, "給1P的道具");
      duoCh.send(PacketWriter.withOpcode(288, 2));
      const both204 = parseSc204((await duoCh.waitOpcode(204)).reader);
      expect(both204.length).toBe(2);
      expect(both204[0]!.length).toBe(1);
      expect(both204[0]![0]!.itemId).toBe(1003);
      expect(both204[1]!.length).toBe(1);
      expect(both204[1]![0]!.giftId).toBe(gift2pId);

      // 2P accepts via C->S 275(playerIdx=1, cnt=1, giftId, 1) -> inventory lands in 2P only
      const qtyOf = (charId: number, itemId: number) =>
        p35Srv.db.getInventory(charId).filter((i) => i.item_id === itemId).reduce((s, i) => s + i.quantity, 0);
      const qty2pBefore = qtyOf(char2p.id, 1002);
      const qty1pBefore = qtyOf(char1p.id, 1002);
      const ack275 = PacketWriter.withOpcode(275, 2);
      ack275.u8(1); // playerIdx = 1 (2P)
      ack275.u16(1);
      ack275.u32(gift2pId);
      ack275.u32(1); // accept
      duoCh.send(ack275);
      await duoCh.waitOpcode(196);
      expect(qtyOf(char2p.id, 1002)).toBeGreaterThan(qty2pBefore);
      expect(qtyOf(char1p.id, 1002)).toBe(qty1pBefore);

      // (4) C->S 317/318 2P basket isolation & C->S 311/313 silent no-ops
      const bAdd2p = PacketWriter.withOpcode(318, 2);
      bAdd2p.u32(1001);
      bAdd2p.u8(1); // playerIdx = 1 (2P)
      duoCh.send(bAdd2p);
      const b258_2p = await duoCh.waitOpcode(258);
      expect(b258_2p.reader.u32()).toBe(1);
      expect(b258_2p.reader.u32()).toBe(1001);

      const bList1p = PacketWriter.withOpcode(317, 2);
      bList1p.u8(0); // playerIdx = 0 (1P) — must stay empty!
      duoCh.send(bList1p);
      const b258_1p = await duoCh.waitOpcode(258);
      expect(b258_1p.reader.u32()).toBe(0);

      duoCh.send(PacketWriter.withOpcode(311, 2)); // close gacha/basket notify -> silent
      const p313 = PacketWriter.withOpcode(313, 2);
      p313.u8(1); // subType 35 notify -> silent
      duoCh.send(p313);
      // Confirm no spurious packets via immediate ping C->S 13 -> S->C 18
      const ping35 = PacketWriter.withOpcode(13, 2);
      ping35.u32(0x3535);
      duoCh.send(ping35);
      const afterSilent = await duoCh.waitFor((p) => p.opcode === 18 || p.opcode === 261 || p.opcode === 258);
      expect(afterSilent.opcode).toBe(18);

      // (5) Live E2E matches in gameMode 10 (Survival), 12 (Captain), and 14 (StageClear) + C->S 320 in waiting room
      for (const mode of [10, 12, 14] as const) {
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str(`mode_${mode}`);
        cr.str("");
        cr.u8(mode); // gameMode
        cr.u8(1); // pCnt = 1
        cr.u8(0); // charId = 0
        cr.u32(1); // mapId = 1
        sender.chClient.send(cr);
        const r82 = await sender.chClient.waitOpcode(82);
        expect(r82.reader.u8()).toBe(0);
        const roomId = r82.reader.u16();
        const roomKey = r82.reader.u32();

        const jn = PacketWriter.withOpcode(76, 2);
        jn.u16(roomId);
        jn.u32(roomKey);
        jn.str("");
        solo.chClient.send(jn);
        expect((await solo.chClient.waitOpcode(83)).reader.u8()).toBe(0);

        // Verify C->S 320 inside waiting room returns S->C 261(1) WITHOUT stomping session.stage === "prepare"!
        if (mode === 10) {
          const senderSess = [...p35Srv.world.sessions].find(
            (s) => s.primary?.character.nickname === "p35_send" && s.service === "channel",
          )!;
          expect(senderSess.stage).toBe("prepare");
          const c320 = PacketWriter.withOpcode(320, 2);
          c320.u8(0);
          sender.chClient.send(c320);
          expect((await sender.chClient.waitOpcode(261)).reader.u8()).toBe(1);
          expect(senderSess.stage).toBe("prepare");
        }

        // Put guest on team 1 & ready up, start match
        const tm = PacketWriter.withOpcode(87, 2);
        tm.u8((0 << 4) | 1);
        solo.chClient.send(tm);
        await sender.chClient.waitOpcode(107);
        const rdy = PacketWriter.withOpcode(85, 2);
        rdy.u8(1);
        rdy.u32(0);
        solo.chClient.send(rdy);
        await sender.chClient.waitOpcode(105);

        const start = PacketWriter.withOpcode(93, 2);
        start.u32(1);
        start.u32(0);
        start.u8(0);
        start.u32(1);
        sender.chClient.send(start);
        await sender.chClient.waitOpcode(115);
        await solo.chClient.waitOpcode(115);

        // Both report loaded (C->S 130) -> S->C 137
        sender.chClient.send(PacketWriter.withOpcode(130, 2));
        solo.chClient.send(PacketWriter.withOpcode(130, 2));
        await sender.chClient.waitOpcode(137);
        await solo.chClient.waitOpcode(137);

        // Eliminate guest (slot 1 dies by host slot 0 via C->S 113 subType=4) -> triggers S->C 151!
        const die = PacketWriter.withOpcode(113, 2);
        die.u8((0x4 << 4) | 1);
        die.u16(200);
        die.u16(240);
        die.u8(0); // killerSlot = host slot 0
        die.u8(0); // dropCnt = 0
        solo.chClient.send(die);

        const res151 = parseSc151((await sender.chClient.waitOpcode(151)).reader, mode);
        await solo.chClient.waitOpcode(151);
        expect(res151.isDraw).toBe(false);
        if (mode === 10) {
          expect(res151.slots[0]?.survivalA).toBe(1);
          expect(res151.slots[0]?.survivalB).toBe(0);
          expect(res151.slots[1]?.survivalB).toBe(1);
        } else if (mode === 12) {
          expect(res151.slots[0]?.captainFlag).toBe(1);
          expect(res151.slots[0]?.captainKillerSlot).toBe(0);
          expect(res151.slots[1]?.captainKillerSlot).toBe(0);
        } else if (mode === 14) {
          expect(res151.stageClearScore).toBe(100);
        }

        // Wait for post-match S->C 185 probe, answer C->S 146(1), verify S->C 156 return to room & leave
        await sender.chClient.waitOpcode(185);
        await solo.chClient.waitOpcode(185);
        const ack146 = PacketWriter.withOpcode(146, 2);
        ack146.u8(1);
        sender.chClient.send(ack146);
        solo.chClient.send(ack146);
        await sender.chClient.waitOpcode(156);
        await solo.chClient.waitOpcode(156);
        solo.chClient.send(PacketWriter.withOpcode(78, 2));
        sender.chClient.send(PacketWriter.withOpcode(78, 2));
        await solo.chClient.waitOpcode(70);
        await sender.chClient.waitOpcode(70);
      }

      // Verify C->S 320 on "shop" stage DOES reset back to "lobby"
      const senderSess = [...p35Srv.world.sessions].find(
        (s) => s.primary?.character.nickname === "p35_send" && s.service === "channel",
      )!;
      senderSess.stage = "shop";
      const c320Shop = PacketWriter.withOpcode(320, 2);
      c320Shop.u8(0);
      sender.chClient.send(c320Shop);
      expect((await sender.chClient.waitOpcode(261)).reader.u8()).toBe(1);
      expect(String(senderSess.stage)).toBe("lobby");

      duoCh.close();
      sender.chClient.close();
      solo.chClient.close();
      await Bun.sleep(25);
    } finally {
      p35Srv.stop();
    }
  });

  test("52. Phase 36: CS 287 2-string sub_4DF000 rename, 2P memo & guild isolation (CS 300..303/393/335..357, SC 298 pIdx), adminCli inspect-assets & Fx.idx cross-check", async () => {
    const p36Srv = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        publicIp: "127.0.0.1",
        assetsDir: "..",
      }),
    );

    const openDuo = async (u1: string, u2: string): Promise<TestClient> => {
      const lc = await TestClient.open(p36Srv.ports.loginTcp);
      const auth = PacketWriter.withOpcode(2, 2);
      auth.u8(2);
      auth.encStr(u1, ENC_STR_KEY_USER);
      auth.encStr("pw", ENC_STR_KEY_PASS);
      auth.encStr(u2, ENC_STR_KEY_USER);
      auth.encStr("pw", ENC_STR_KEY_PASS);
      auth.raw(new Uint8Array(16));
      auth.u32(0);
      auth.u32(0x7f000001);
      lc.send(auth);
      const res = parseSc4LoginOk((await lc.waitOpcode(4)).reader);
      expect(res.length).toBe(2);
      lc.close();

      const ch = await TestClient.open(p36Srv.ports.channelTcp);
      const c6 = PacketWriter.withOpcode(6, 2);
      c6.u8(2);
      c6.str(u1);
      c6.u32(res[0]!.authKey);
      c6.str(u2);
      c6.u32(res[1]!.authKey);
      ch.send(c6);
      await ch.waitOpcode(196);
      await ch.waitOpcode(78);
      return ch;
    };

    try {
      const duoA = await openDuo("p36_a1", "p36_a2");
      const duoB = await openDuo("p36_b1", "p36_b2");
      const outsider = await loginAndEnterChannel(p36Srv, "p36_out", "pw");

      const chA1 = p36Srv.db.getCharacterByNickname("p36_a1")!;
      const chA2 = p36Srv.db.getCharacterByNickname("p36_a2")!;
      const chB1 = p36Srv.db.getCharacterByNickname("p36_b1")!;
      const chB2 = p36Srv.db.getCharacterByNickname("p36_b2")!;

      // (1) C->S 287: real CA.exe sub_4DF000 2-string layout (u8 pIdx, str newName, str extra) for 2P & 1P,
      //     plus legacy (u32 itemUid, str newName) non-collision!
      p36Srv.db.addInventoryItem(chA2.id, 3003, 1, 0);
      const ren2p = PacketWriter.withOpcode(287, 2);
      ren2p.u8(1); // 2P
      ren2p.str("p36_a2_new");
      ren2p.str("extraPassField");
      duoA.send(ren2p);
      const p213_2p = (await duoA.waitOpcode(213)).reader;
      expect(p213_2p.u8()).toBe(1);
      expect(p213_2p.u8()).toBe(1);
      expect(p213_2p.str()).toBe("p36_a2_new");
      expect(p36Srv.db.getCharacterById(chA1.id)!.nickname).toBe("p36_a1");
      expect(p36Srv.db.getCharacterById(chA2.id)!.nickname).toBe("p36_a2_new");

      // Empty newName with 2nd string must fail cleanly (not misparsed as legacy)
      p36Srv.db.addInventoryItem(chA1.id, 3003, 1, 0);
      const renEmpty = PacketWriter.withOpcode(287, 2);
      renEmpty.u8(0);
      renEmpty.str("   ");
      renEmpty.str("extra");
      duoA.send(renEmpty);
      expect((await duoA.waitOpcode(213)).reader.u8()).toBe(0);

      // Legacy (u32 itemUid, str newName) with itemUid <= 1 still works (s1 len=0 falls back cleanly)
      const a1Card = p36Srv.db.getInventoryByItemId(chA1.id, 3003, Date.now())!;
      const renLegacy = PacketWriter.withOpcode(287, 2);
      renLegacy.u32(a1Card.uid);
      renLegacy.str("p36_a1_leg");
      duoA.send(renLegacy);
      const p213_leg = (await duoA.waitOpcode(213)).reader;
      expect(p213_leg.u8()).toBe(1);
      expect(p213_leg.u8()).toBe(0);
      expect(p213_leg.str()).toBe("p36_a1_leg");

      // Rename A1 back via 1-string (u8 0, str) to verify all 3 layouts stay intact
      p36Srv.db.addInventoryItem(chA1.id, 3003, 1, 0);
      const ren1s = PacketWriter.withOpcode(287, 2);
      ren1s.u8(0);
      ren1s.str("p36_a1");
      duoA.send(ren1s);
      expect((await duoA.waitOpcode(213)).reader.u8()).toBe(1);
      const a2Nick = "p36_a2_new";

      // (2) 2P Memo isolation (CS 300, 301, 302, 303, 393) + cross-session anti-spoof
      const sendMemo = (cl: TestClient, from: string, to: string, body: string): void => {
        const w = PacketWriter.withOpcode(300, 2);
        w.str(from);
        w.str(to);
        w.str(body);
        cl.send(w);
      };
      // 2P sends memo to B2
      sendMemo(duoA, a2Nick, "p36_b2", "hello from A2");
      expect((await duoA.waitOpcode(242)).reader.u8()).toBe(10);
      expect((await duoB.waitOpcode(246)).reader.u8()).toBe(1);
      // Cross-session spoof attempt ("p36_out" is NOT on duoA) must authenticate as A1 (session.primary)
      sendMemo(duoA, "p36_out", "p36_b1", "spoof check");
      expect((await duoA.waitOpcode(242)).reader.u8()).toBe(10);
      expect((await duoB.waitOpcode(246)).reader.u8()).toBe(1);
      // Add second memo to B2 so we can test CS 302 (delete single) + CS 303 (delete all)
      sendMemo(outsider.chClient, "p36_out", "p36_b2", "second for B2");
      expect((await outsider.chClient.waitOpcode(242)).reader.u8()).toBe(10);
      expect((await duoB.waitOpcode(246)).reader.u8()).toBe(2);

      // List B1 inbox -> 1 memo from p36_a1 (NOT p36_out!)
      const listB1 = PacketWriter.withOpcode(301, 2);
      listB1.str("p36_b1");
      listB1.u8(0);
      duoB.send(listB1);
      const r243_b1 = (await duoB.waitOpcode(243)).reader;
      expect(r243_b1.u8()).toBe(15);
      expect(r243_b1.u8()).toBe(1);
      const b1MemoId = r243_b1.u32();
      expect(r243_b1.str()).toBe("p36_a1");
      expect(r243_b1.str()).toBe("spoof check");

      // List B2 inbox -> 2 memos, one from p36_a2_new
      const listB2 = PacketWriter.withOpcode(301, 2);
      listB2.str("p36_b2");
      listB2.u8(0);
      duoB.send(listB2);
      const r243_b2 = (await duoB.waitOpcode(243)).reader;
      expect(r243_b2.u8()).toBe(15);
      expect(r243_b2.u8()).toBe(2);
      const b2Memos: { id: number; from: string; body: string }[] = [];
      for (let i = 0; i < 2; i++) {
        const id = r243_b2.u32();
        const from = r243_b2.str();
        const body = r243_b2.str();
        r243_b2.u16(); r243_b2.u16(); r243_b2.u16(); r243_b2.u16(); r243_b2.u8();
        b2Memos.push({ id, from, body });
      }
      expect(b2Memos.map((m) => m.from).sort()).toEqual([a2Nick, "p36_out"]);

      // Mark one B2 memo read (CS 393) -> B2 unread drops 2 -> 1, B1 stays 1
      const readB2 = PacketWriter.withOpcode(393, 2);
      readB2.str("p36_b2");
      readB2.u32(b2Memos[0]!.id);
      duoB.send(readB2);
      expect((await duoB.waitOpcode(246)).reader.u8()).toBe(1);
      expect(p36Srv.db.countUnreadMemos(chB1.id)).toBe(1);

      // Delete B2's first memo (CS 302) — trying to delete B1's memo as B2 fails (1)
      const delCross = PacketWriter.withOpcode(302, 2);
      delCross.str("p36_b2");
      delCross.u32(b1MemoId);
      duoB.send(delCross);
      expect((await duoB.waitOpcode(244)).reader.u8()).toBe(1);

      const delB2One = PacketWriter.withOpcode(302, 2);
      delB2One.str("p36_b2");
      delB2One.u32(b2Memos[0]!.id);
      duoB.send(delB2One);
      expect((await duoB.waitOpcode(244)).reader.u8()).toBe(0);
      expect(p36Srv.db.countMemos(chB2.id)).toBe(1);
      expect(p36Srv.db.countMemos(chB1.id)).toBe(1);

      // Delete ALL memos for B2 (CS 303 with str "p36_b2") -> wipes B2 ONLY, B1 stays intact!
      const delAllB2 = PacketWriter.withOpcode(303, 2);
      delAllB2.str("p36_b2");
      duoB.send(delAllB2);
      expect((await duoB.waitOpcode(245)).reader.u8()).toBe(0);
      expect(p36Srv.db.countMemos(chB2.id)).toBe(0);
      expect(p36Srv.db.countMemos(chB1.id)).toBe(1);

      // (3) 2P Guild isolation (CS 342, 335, 338, 348, 337, 345, 344, 352, 354, 357, 340, 353, 355, 347, 356, 339, 341)
      p36Srv.db.adjustLucci(chA2.id, 100_000);
      const createG = PacketWriter.withOpcode(342, 2);
      createG.str(a2Nick);
      createG.str("DuoGuild36");
      createG.str("intro");
      createG.str("notice0");
      createG.str("DG36");
      duoA.send(createG);
      const r296 = (await duoA.waitOpcode(296)).reader;
      expect(r296.u8()).toBe(1);
      expect(r296.str()).toBe("DuoGuild36");
      const gId = r296.u32();
      expect(p36Srv.db.getCharacterById(chA1.id)!.guild_id).toBe(0);
      expect(p36Srv.db.getCharacterById(chA2.id)!.guild_id).toBe(gId);

      // CS 335: playerIdx=1 (A2 master) -> myGrade=3; playerIdx=0 (A1 non-member) -> myGrade=0
      const q335_p2 = PacketWriter.withOpcode(335, 2);
      q335_p2.u8(1);
      q335_p2.u32(gId);
      duoA.send(q335_p2);
      const r295_p2 = (await duoA.waitOpcode(295)).reader;
      expect(r295_p2.u32()).toBe(3); // client grade 3 = master
      expect(r295_p2.u8()).toBe(1);

      const q335_p1 = PacketWriter.withOpcode(335, 2);
      q335_p1.u8(0);
      q335_p1.u32(gId);
      duoA.send(q335_p1);
      const r295_p1 = (await duoA.waitOpcode(295)).reader;
      expect(r295_p1.u32()).toBe(0);
      expect(r295_p1.u8()).toBe(1);

      // Board post & notice CRUD by 2P master while 1P is NOT in the guild
      const postBbs = PacketWriter.withOpcode(338, 2);
      postBbs.u8(0);
      postBbs.u32(gId);
      postBbs.str("2P board hello");
      duoA.send(postBbs);
      const r309_0 = (await duoA.waitOpcode(309)).reader;
      expect(r309_0.u8()).toBe(0);
      expect(r309_0.u8()).toBe(1);

      const postNotice = PacketWriter.withOpcode(338, 2);
      postNotice.u8(2);
      postNotice.u32(gId);
      postNotice.str("T1");
      postNotice.str("Notice body");
      duoA.send(postNotice);
      const r309_2 = (await duoA.waitOpcode(309)).reader;
      expect(r309_2.u8()).toBe(2);
      expect(r309_2.u8()).toBe(1);

      // List notices as A2 (1 notice) vs A1 (0 notices — non-member!)
      const nA2 = PacketWriter.withOpcode(348, 2);
      nA2.str(a2Nick);
      nA2.u32(gId);
      duoA.send(nA2);
      expect((await duoA.waitOpcode(305)).reader.u16()).toBe(1);

      const nA1 = PacketWriter.withOpcode(348, 2);
      nA1.str("p36_a1");
      nA1.u32(gId);
      duoA.send(nA1);
      expect((await duoA.waitOpcode(305)).reader.u16()).toBe(0);

      // Board list (CS 337: includes both BBS post + notice = 2), member list (CS 345) & search members (CS 344)
      const bList = PacketWriter.withOpcode(337, 2);
      bList.u32(gId);
      bList.u16(0);
      duoA.send(bList);
      expect((await duoA.waitOpcode(294)).reader.u32()).toBe(2);

      const mList = PacketWriter.withOpcode(345, 2);
      mList.u32(gId);
      mList.u32(0);
      mList.u32(10);
      duoA.send(mList);
      expect((await duoA.waitOpcode(301)).reader.u16()).toBe(1);

      const mSearch = PacketWriter.withOpcode(344, 2);
      mSearch.u32(gId);
      mSearch.str("a2_new");
      duoA.send(mSearch);
      expect((await duoA.waitOpcode(297)).reader.u16()).toBe(1);

      // 2P master (A2) invites duoB's 2P (p36_b2); duoB declines with spoofed names -> SC 315 echoes "p36_b2"!
      const inv = PacketWriter.withOpcode(354, 2);
      inv.str(a2Nick);
      inv.str("p36_b2");
      inv.u32(gId);
      inv.u32(0);
      duoA.send(inv);
      const r311 = (await duoB.waitOpcode(311)).reader;
      expect(r311.str()).toBe(a2Nick);
      expect(r311.str()).toBe("DuoGuild36");
      expect(r311.u32()).toBe(gId);
      r311.u32();
      expect(r311.str()).toBe("p36_b2");

      const decline = PacketWriter.withOpcode(357, 2);
      decline.u8(1);
      decline.str("spoofed_target");
      decline.str("spoofed_inviter");
      duoB.send(decline);
      const r315 = (await duoA.waitOpcode(315)).reader;
      expect(r315.u8()).toBe(1);
      expect(r315.str()).toBe("p36_b2"); // exact invited 2P nickname!

      // Ensure approval join_mode=0, B2 applies -> SC 298(code=2, pIdx=1, "DuoGuild36")
      const applyB2 = PacketWriter.withOpcode(340, 2);
      applyB2.str("p36_b2");
      applyB2.u32(gId);
      duoB.send(applyB2);
      const r298_wait = (await duoB.waitOpcode(298)).reader;
      expect(r298_wait.u8()).toBe(2); // GuildWaitRequest
      expect(r298_wait.u8()).toBe(1); // playerIdx === 1 (2P!)
      expect(r298_wait.str()).toBe("DuoGuild36");

      // Wait summary (CS 353): B2 shows gId, B1 shows 0
      const wB2 = PacketWriter.withOpcode(353, 2);
      wB2.str("p36_b2");
      wB2.str("");
      duoB.send(wB2);
      const r310_b2 = (await duoB.waitOpcode(310)).reader;
      expect(r310_b2.str()).toBe("DuoGuild36");
      expect(r310_b2.str()).toBe(a2Nick);
      expect(r310_b2.u32()).toBe(gId);

      const wB1 = PacketWriter.withOpcode(353, 2);
      wB1.str("p36_b1");
      wB1.str("");
      duoB.send(wB1);
      const r310_b1 = (await duoB.waitOpcode(310)).reader;
      expect(r310_b1.str()).toBe("");
      expect(r310_b1.str()).toBe("");
      expect(r310_b1.u32()).toBe(0);

      // Cancel B2 wait (CS 355) -> ok=1
      const cWait = PacketWriter.withOpcode(355, 2);
      cWait.str("p36_b2");
      duoB.send(cWait);
      expect((await duoB.waitOpcode(313)).reader.u8()).toBe(1);

      // Re-apply B2, verify CS 356 pending count=1 & CS 347 list=1 as A2, approve via CS 339 -> push SC 298(1, pIdx=1)!
      const applyB2Again = PacketWriter.withOpcode(340, 2);
      applyB2Again.str("p36_b2");
      applyB2Again.u32(gId);
      duoB.send(applyB2Again);
      expect((await duoB.waitOpcode(298)).reader.u8()).toBe(2);

      const pCnt = PacketWriter.withOpcode(356, 2);
      pCnt.u32(gId);
      duoA.send(pCnt);
      expect((await duoA.waitOpcode(314)).reader.u32()).toBe(1);

      const reqList = PacketWriter.withOpcode(347, 2);
      reqList.str(a2Nick);
      reqList.u32(gId);
      duoA.send(reqList);
      const r303 = (await duoA.waitOpcode(303)).reader;
      expect(r303.u16()).toBe(1);
      expect(r303.str()).toBe("p36_b2");

      const approve = PacketWriter.withOpcode(339, 2);
      approve.u8(0);
      approve.u32(gId);
      approve.u16(1);
      approve.str("p36_b2");
      duoA.send(approve);
      expect((await duoA.waitOpcode(300)).reader.u8()).toBe(1);
      const push298 = (await duoB.waitOpcode(298)).reader;
      expect(push298.u8()).toBe(1); // GuildJoinSuccess
      expect(push298.u8()).toBe(1); // approvedIdx === 1 (2P!)
      expect(push298.str()).toBe("DuoGuild36");
      expect(push298.u32()).toBe(gId);

      // Switch guild to open recruitment (CS 352) as 2P master -> B1 joins directly with pIdx=0
      const upd = PacketWriter.withOpcode(352, 2);
      upd.u32(gId);
      upd.u8(1); // open
      upd.str("open intro");
      upd.u32(1);
      upd.str("open notice");
      duoA.send(upd);
      expect((await duoA.waitOpcode(312)).reader.u8()).toBe(1);

      const applyB1 = PacketWriter.withOpcode(340, 2);
      applyB1.str("p36_b1");
      applyB1.u32(gId);
      duoB.send(applyB1);
      const r298_b1 = (await duoB.waitOpcode(298)).reader;
      expect(r298_b1.u8()).toBe(1);
      expect(r298_b1.u8()).toBe(0); // playerIdx === 0 (1P)
      expect(r298_b1.str()).toBe("DuoGuild36");

      // B2 quits (CS 341) -> B1 stays in guild!
      const quitB2 = PacketWriter.withOpcode(341, 2);
      quitB2.str("p36_b2");
      quitB2.u32(gId);
      duoB.send(quitB2);
      expect((await duoB.waitOpcode(299)).reader.u32()).toBe(1);
      expect(p36Srv.db.getCharacterById(chB2.id)!.guild_id).toBe(0);
      expect(p36Srv.db.getCharacterById(chB1.id)!.guild_id).toBe(gId);

      // A2 disbands (CS 341) -> guild gone and B1 receives SC 316
      const disband = PacketWriter.withOpcode(341, 2);
      disband.str(a2Nick);
      disband.u32(gId);
      duoA.send(disband);
      expect((await duoA.waitOpcode(299)).reader.u32()).toBe(1);
      await duoB.waitOpcode(316);
      expect(p36Srv.db.getGuildById(gId)).toBeNull();
      expect(p36Srv.db.getCharacterById(chB1.id)!.guild_id).toBe(0);

      // (4) Offline adminCli check-config (with Fx.idx check) & inspect-assets (--json & human)
      const chkOut = runCheckConfig();
      expect(chkOut).toContain("fxAssets      : OK (12/12 maps & themes present in Fx.idx)");
      const inspJson = await runInspectAssets("..", { json: true });
      expect(inspJson.ok).toBe(true);
      const parsed = JSON.parse(inspJson.output) as {
        ok: boolean;
        fxMapCount: number;
        bomberCount: number;
        shipCount: number;
        dropItemCount: number;
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.fxMapCount).toBe(570);
      expect(parsed.bomberCount).toBe(16);
      expect(parsed.shipCount).toBe(12);
      expect(parsed.dropItemCount).toBe(116);

      // runAdminCommand supports `--json` BEFORE positional path (boolean flag guard!)
      const viaCli = await runAdminCommand(p36Srv.db, ["inspect-assets", "--json", ".."]);
      expect(JSON.parse(viaCli).ok).toBe(true);

      // Verify missing map/theme warning in check-config and failure in inspect-assets
      const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
      const { tmpdir } = await import("node:os");
      const { join } = await import("node:path");
      const tmpDir = mkdtempSync(join(tmpdir(), "bnb-p36-"));
      try {
        const badCfgPath = join(tmpDir, "bad-map.json");
        writeFileSync(
          badCfgPath,
          JSON.stringify({
            extraMaps: [
              {
                id: 99,
                code: 99,
                themeType: 0,
                name: "幽靈測試圖",
                desc: "test",
                fileName: "GhostMap99",
                themeFile: "GhostTheme",
                rgbColor: 0x112233,
                modeFlags: 0,
                minPlayers: 1,
                maxPlayers: 8,
              },
            ],
          }),
        );
        const badChk = runCheckConfig(badCfgPath);
        expect(badChk).toContain("WARN 2 missing in Fx.idx");
        expect(badChk).toContain("Map/GhostMap99");
        expect(badChk).toContain("Theme/GhostTheme");
        const badInsp = await runInspectAssets("..", { configPath: badCfgPath });
        expect(badInsp.ok).toBe(false);
        expect(badInsp.output).toContain("FAILED (2 issue(s))");
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }

      duoA.close();
      duoB.close();
      outsider.chClient.close();
      await Bun.sleep(25);
    } finally {
      p36Srv.stop();
    }
  });

  test("53) Phase 37: 2P guild chat/items/gifts/market cancel, configurable uncataloged economy fallbacks & inspect-assets --maps", async () => {
    const p37Srv = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        dbPath: ":memory:",
        assetsDir: "..",
        economy: {
          uncatalogedExtendPrice: 777,
          uncatalogedExtendDays: 14,
          uncatalogedSellLucci: 250,
        },
      }),
    );

    const openDuoWithTokens = async (u1: string, u2: string) => {
      const lc = await TestClient.open(p37Srv.ports.loginTcp);
      const auth = PacketWriter.withOpcode(2, 2);
      auth.u8(2);
      auth.encStr(u1, ENC_STR_KEY_USER);
      auth.encStr("pw", ENC_STR_KEY_PASS);
      auth.encStr(u2, ENC_STR_KEY_USER);
      auth.encStr("pw", ENC_STR_KEY_PASS);
      auth.raw(new Uint8Array(16));
      auth.u32(0);
      auth.u32(0x7f000001);
      lc.send(auth);
      const res = parseSc4LoginOk((await lc.waitOpcode(4)).reader);
      expect(res.length).toBe(2);
      lc.close();

      const ch = await TestClient.open(p37Srv.ports.channelTcp);
      const c6 = PacketWriter.withOpcode(6, 2);
      c6.u8(2);
      c6.str(u1);
      c6.u32(res[0]!.authKey);
      c6.str(u2);
      c6.u32(res[1]!.authKey);
      ch.send(c6);
      await ch.waitOpcode(196);
      await ch.waitOpcode(78);
      return { ch, k1: res[0]!.authKey, k2: res[1]!.authKey };
    };

    try {
      const duoA = await openDuoWithTokens("p37_a1", "p37_a2");
      const duoB = await openDuoWithTokens("p37_b1", "p37_b2");
      const soloAlpha = await loginAndEnterChannel(p37Srv, "p37_sa", "pw");
      const soloBeta = await loginAndEnterChannel(p37Srv, "p37_sb", "pw");
      const soloNone = await loginAndEnterChannel(p37Srv, "p37_sn", "pw");

      const chA1 = p37Srv.db.getCharacterByNickname("p37_a1")!;
      const chA2 = p37Srv.db.getCharacterByNickname("p37_a2")!;
      const chB1 = p37Srv.db.getCharacterByNickname("p37_b1")!;
      const chB2 = p37Srv.db.getCharacterByNickname("p37_b2")!;
      const chSA = p37Srv.db.getCharacterByNickname("p37_sa")!;
      const chSB = p37Srv.db.getCharacterByNickname("p37_sb")!;

      // Create GuildAlpha with master = p37_a2 (2P on duoA; 1P p37_a1 stays guildless!)
      // Add p37_b2 (2P on duoB) and p37_sa to GuildAlpha.
      // Create GuildBeta with master = p37_b1 (1P on duoB) and member p37_sb.
      const gAlpha = p37Srv.db.createGuild(chA2.id, "Alpha37", "", "", "A37")!;
      expect(gAlpha).not.toBeNull();
      p37Srv.db.addGuildMemberDirect(gAlpha.id, chB2.id);
      p37Srv.db.addGuildMemberDirect(gAlpha.id, chSA.id);
      const gBeta = p37Srv.db.createGuild(chB1.id, "Beta37", "", "", "B37")!;
      expect(gBeta).not.toBeNull();
      p37Srv.db.addGuildMemberDirect(gBeta.id, chSB.id);
      for (const id of [chA2.id, chB1.id, chB2.id, chSA.id, chSB.id]) {
        p37Srv.world.syncCharacterCache(id);
      }

      // (1) C->S 47 2P guild chat routing + anti-spoof
      // 1a) duoA (1P guildless, 2P in GuildAlpha) sends guildId=0 -> resolves to 2P (p37_a2)
      const gc1 = PacketWriter.withOpcode(47, 2);
      gc1.u32(0);
      gc1.u8(1);
      gc1.str("hello from A2");
      duoA.ch.send(gc1);
      for (const cl of [duoA.ch, duoB.ch, soloAlpha.chClient]) {
        const p17 = (await cl.waitOpcode(17)).reader;
        expect(p17.str()).toBe("[公會] p37_a2 : hello from A2");
        expect(p17.u32()).toBe(gAlpha.id);
        expect(p17.u8()).toBe(0);
      }
      expect(await soloBeta.chClient.waitOpcode(17, 60).then(() => true, () => false)).toBe(false);

      // 1b) duoB (1P in GuildBeta, 2P in GuildAlpha) sends guildId=gAlpha.id -> resolves to p37_b2!
      const gc2 = PacketWriter.withOpcode(47, 2);
      gc2.u32(gAlpha.id);
      gc2.u8(1);
      gc2.str("B2 alpha msg");
      duoB.ch.send(gc2);
      const p17b = (await soloAlpha.chClient.waitOpcode(17)).reader;
      expect(p17b.str()).toBe("[公會] p37_b2 : B2 alpha msg");
      expect(p17b.u32()).toBe(gAlpha.id);
      await duoA.ch.waitOpcode(17);
      await duoB.ch.waitOpcode(17);
      expect(await soloBeta.chClient.waitOpcode(17, 60).then(() => true, () => false)).toBe(false);

      // 1c) duoA tries to spoof GuildBeta (neither 1P nor 2P is a member) -> dropped
      const gcSpoof = PacketWriter.withOpcode(47, 2);
      gcSpoof.u32(gBeta.id);
      gcSpoof.u8(1);
      gcSpoof.str("spoof beta");
      duoA.ch.send(gcSpoof);
      expect(await soloBeta.chClient.waitOpcode(17, 60).then(() => true, () => false)).toBe(false);

      // (2) C->S 377 (SC 353) & C->S 383 (SC 356): 2P guild master consumes own items & emits playerIdx=1
      p37Srv.db.addInventoryItem(chA2.id, 3002, 1, 0); // guild_mark
      p37Srv.db.addInventoryItem(chA2.id, 3004, 1, 0); // guild_limit
      const beforeLimit = p37Srv.db.getGuildById(gAlpha.id)!.member_limit;

      const useMark = PacketWriter.withOpcode(377, 2);
      useMark.u32(3002);
      useMark.u32(0x13579);
      duoA.ch.send(useMark);
      const r353 = (await duoA.ch.waitOpcode(353)).reader;
      expect(r353.u8()).toBe(0);
      expect(r353.u32()).toBe(3002);
      expect(r353.u8()).toBe(1); // 2P playerIdx!
      expect(p37Srv.db.getGuildById(gAlpha.id)!.mark).toBe(0x13579);
      expect(p37Srv.db.getInventory(chA2.id).some((i) => i.item_id === 3002)).toBe(false);

      const useLim = PacketWriter.withOpcode(383, 2);
      useLim.u32(3004);
      duoA.ch.send(useLim);
      const r356 = (await duoA.ch.waitOpcode(356)).reader;
      expect(r356.u8()).toBe(0);
      expect(r356.u32()).toBe(3004);
      expect(r356.u8()).toBe(1); // 2P playerIdx!
      expect(p37Srv.db.getGuildById(gAlpha.id)!.member_limit).toBe(beforeLimit + 10);
      expect(p37Srv.db.getInventory(chA2.id).some((i) => i.item_id === 3004)).toBe(false);

      // Error code precedence preserved: 27 (master missing item), 25 (non-master member), 24 (not member)
      const useMarkAgain = PacketWriter.withOpcode(377, 2);
      useMarkAgain.u32(3002);
      useMarkAgain.u32(0x99);
      duoA.ch.send(useMarkAgain);
      expect((await duoA.ch.waitOpcode(353)).reader.u8()).toBe(27);

      const nonMasterMark = PacketWriter.withOpcode(377, 2);
      nonMasterMark.u32(3002);
      nonMasterMark.u32(0x99);
      soloAlpha.chClient.send(nonMasterMark);
      expect((await soloAlpha.chClient.waitOpcode(353)).reader.u8()).toBe(25);

      const noGuildLim = PacketWriter.withOpcode(383, 2);
      noGuildLim.u32(3004);
      soloNone.chClient.send(noGuildLim);
      expect((await soloNone.chClient.waitOpcode(356)).reader.u8()).toBe(24);

      // (3) C->S 289 (claim) & C->S 291 (reject) for 2P pending gifts + cross-session protection
      const gClaim = p37Srv.db.addGift(chA2.id, "p37_sa", 1001, 1, "for 2P claim");
      const gReject = p37Srv.db.addGift(chA2.id, "p37_sa", 1001, 1, "for 2P reject");
      const gOther = p37Srv.db.addGift(chSA.id, "p37_sb", 1001, 1, "for SA only");
      const a1InvBefore = p37Srv.db.getInventory(chA1.id).length;
      const a2InvBefore = p37Srv.db.getInventory(chA2.id).length;

      const claimW = PacketWriter.withOpcode(289, 2);
      claimW.u32(gClaim.id);
      duoA.ch.send(claimW);
      await duoA.ch.waitOpcode(196);
      expect((await duoA.ch.waitOpcode(214)).reader.u32()).toBe(0);
      expect(p37Srv.db.getInventory(chA1.id).length).toBe(a1InvBefore);
      expect(p37Srv.db.getInventory(chA2.id).length).toBe(a2InvBefore + 1);

      const rejW = PacketWriter.withOpcode(291, 2);
      rejW.u32(gReject.id);
      duoA.ch.send(rejW);
      expect((await duoA.ch.waitOpcode(214)).reader.u32()).toBe(0);
      expect(p37Srv.db.getUnclaimedGifts(chA2.id).length).toBe(0);
      expect(p37Srv.db.getInventory(chA2.id).length).toBe(a2InvBefore + 1);

      // Cross-session claim & reject attempts cannot touch soloAlpha's gift
      const stealClaim = PacketWriter.withOpcode(289, 2);
      stealClaim.u32(gOther.id);
      duoA.ch.send(stealClaim);
      expect((await duoA.ch.waitOpcode(214)).reader.u32()).toBe(0);
      const stealRej = PacketWriter.withOpcode(291, 2);
      stealRej.u32(gOther.id);
      duoA.ch.send(stealRej);
      expect((await duoA.ch.waitOpcode(214)).reader.u32()).toBe(0);
      expect(p37Srv.db.getUnclaimedGifts(chSA.id).some((g) => g.id === gOther.id)).toBe(true);

      // (4) C->S 330 (SC 285): 2P can cancel own UserMarket listing on shared duo Shop session
      const a2Item = p37Srv.db.addInventoryItem(chA2.id, 1001, 1, 0);
      const a2List = p37Srv.db.createMarketListing(chA2.id, a2Item.uid, 1234, 0, 0)!;
      const saItem = p37Srv.db.addInventoryItem(chSA.id, 1001, 1, 0);
      const saList = p37Srv.db.createMarketListing(chSA.id, saItem.uid, 2345, 0, 0)!;
      expect(a2List).not.toBeNull();
      expect(saList).not.toBeNull();

      const duoShop = await TestClient.open(p37Srv.ports.shopTcp);
      const s6 = PacketWriter.withOpcode(6, 2);
      s6.u8(2);
      s6.str("p37_a1");
      s6.u32(duoA.k1);
      s6.str("p37_a2");
      s6.u32(duoA.k2);
      duoShop.send(s6);
      await duoShop.waitOpcode(196);

      const can2P = PacketWriter.withOpcode(330, 2);
      can2P.u32(a2List.id);
      duoShop.send(can2P);
      const r285ok = (await duoShop.waitOpcode(285)).reader;
      expect(r285ok.u16()).toBe(0);
      expect(r285ok.u32()).toBe(1001);
      await duoShop.waitOpcode(196);

      // Cannot cancel another session's listing
      const canOther = PacketWriter.withOpcode(330, 2);
      canOther.u32(saList.id);
      duoShop.send(canOther);
      const r285fail = (await duoShop.waitOpcode(285)).reader;
      expect(r285fail.u16()).toBe(-21 & 0xffff);
      expect(r285fail.u32()).toBe(0);
      duoShop.close();

      // (5) Configurable uncataloged fallbacks (CS 285: 777L/14d, CS 286: 250L)
      const uncatExp0 = Date.now() + 2 * 86400_000;
      const uncatInv = p37Srv.db.addInventoryItem(chSA.id, 999001, 1, uncatExp0);
      const lucci0 = p37Srv.db.getCharacterById(chSA.id)!.lucci;

      const extW = PacketWriter.withOpcode(285, 2);
      extW.u32(uncatInv.uid);
      soloAlpha.chClient.send(extW);
      expect((await soloAlpha.chClient.waitOpcode(200)).reader.u8()).toBe(2);
      expect(p37Srv.db.getCharacterById(chSA.id)!.lucci).toBe(lucci0 - 777);
      const uncatAfterExt = p37Srv.db.getInventoryItem(chSA.id, uncatInv.uid)!;
      expect(uncatAfterExt.expire_ms).toBe(uncatExp0 + 14 * 86400_000);

      const sellW = PacketWriter.withOpcode(286, 2);
      sellW.u32(999001);
      sellW.u32(uncatInv.uid);
      soloAlpha.chClient.send(sellW);
      const r212 = (await soloAlpha.chClient.waitOpcode(212)).reader;
      expect(r212.u8()).toBe(0);
      expect(r212.str()).toBe("p37_sa");
      expect(r212.u32()).toBe(999001);
      expect(r212.u32()).toBe(uncatInv.uid);
      expect(r212.u32()).toBe(250);
      expect(p37Srv.db.getCharacterById(chSA.id)!.lucci).toBe(lucci0 - 777 + 250);

      // (5b) Strict lockdown (uncatalogedExtendPrice=0, uncatalogedSellLucci=0) rejects safely
      const strictSrv = await startBnbServer(
        loadConfig({
          bindHost: "127.0.0.1",
          publicIp: "127.0.0.1",
          loginPort: 0,
          loginUdpPort: 0,
          channelPort: 0,
          shopPort: 0,
          squarePort: 0,
          udpRelayPort: 0,
          dbPath: ":memory:",
          assetsDir: "..",
          economy: {
            uncatalogedExtendPrice: 0,
            uncatalogedSellLucci: 0,
          },
        }),
      );
      try {
        const su = await loginAndEnterChannel(strictSrv, "p37_strict", "pw");
        const sCh = strictSrv.db.getCharacterByNickname("p37_strict")!;
        const sInv = strictSrv.db.addInventoryItem(sCh.id, 999002, 1, Date.now() + 86400_000);
        const sLucci0 = strictSrv.db.getCharacterById(sCh.id)!.lucci;

        const se = PacketWriter.withOpcode(285, 2);
        se.u32(sInv.uid);
        su.chClient.send(se);
        expect((await su.chClient.waitOpcode(200)).reader.u8()).toBe(1);

        const ss = PacketWriter.withOpcode(286, 2);
        ss.u32(999002);
        ss.u32(sInv.uid);
        su.chClient.send(ss);
        expect((await su.chClient.waitOpcode(212)).reader.u8()).toBe(1);
        expect(strictSrv.db.getCharacterById(sCh.id)!.lucci).toBe(sLucci0);
        expect(strictSrv.db.getInventoryItem(sCh.id, sInv.uid)).not.toBeNull();
        su.chClient.close();
      } finally {
        strictSrv.stop();
      }

      // (6) External JSON validation & runInspectAssets --maps CLI output
      const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
      const { tmpdir } = await import("node:os");
      const { join } = await import("node:path");
      const tmpDir = mkdtempSync(join(tmpdir(), "bnb-p37-"));
      try {
        const cfgPath = join(tmpDir, "econ.json");
        writeFileSync(
          cfgPath,
          JSON.stringify({
            economy: {
              uncatalogedExtendPrice: 0,
              uncatalogedExtendDays: 7,
              uncatalogedSellLucci: 0,
            },
          }),
        );
        const chk = runCheckConfig(cfgPath);
        expect(chk).toContain("uncatExt=0L/7d uncatSell=0L");
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }

      const mapAudit = await runInspectAssets("..", { verifyMaps: true });
      expect(mapAudit.ok).toBe(true);
      expect(mapAudit.output).toContain("ObjTables : CharTE=726");
      expect(mapAudit.output).toContain("MapHeaders: 12/12 server maps CRC+header verified");
      expect(mapAudit.output).toContain("Map/Camp01");
      expect(mapAudit.output).toContain("teams=2x4 spawns=8");
      expect(mapAudit.output).toContain("[WARN] Map #");

      duoA.ch.close();
      duoB.ch.close();
      soloAlpha.chClient.close();
      soloBeta.chClient.close();
      soloNone.chClient.close();
      await Bun.sleep(25);
    } finally {
      p37Srv.stop();
    }
  });

  test("54) Phase 38: pre-auth CS 29 guard, CS 5 strict channelId, authTokens cap, map maxPlayers, searchMarket json_each, expanded filterChat & economy config", async () => {
    const p38Srv = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        dbPath: ":memory:",
        assetsDir: "..",
        enableChatFilter: true,
        extraMaps: [
          {
            id: 9,
            code: 9,
            themeType: 8,
            name: "沙漠 01",
            desc: "4-spawn override",
            fileName: "Desert01",
            themeFile: "Desert",
            rgbColor: 0xddaa55,
            modeFlags: 0,
            minPlayers: 1,
            maxPlayers: 4,
          },
        ],
        economy: {
          lucciRate: 2,
          gachaCashPrice: 120,
          qmarkLucciReward: 250,
          lucciBrickReward: 15,
          marketListingDays: 7,
        },
      }),
    );
    try {
      const u1 = await loginAndEnterChannel(p38Srv, "p38_u1", "pw1234");
      const u2 = await loginAndEnterChannel(p38Srv, "p38_u2", "pw1234");
      const ch1 = p38Srv.db.getCharacterByNickname("p38_u1")!;
      const ch2 = p38Srv.db.getCharacterByNickname("p38_u2")!;
      const acc1 = p38Srv.db.getAccountById(ch1.account_id)!;

      // (1) Unauthenticated C->S 29 is blocked on channel/shop/square sockets, allowed on login & authenticated channel
      for (const port of [p38Srv.ports.channelTcp, p38Srv.ports.shopTcp, p38Srv.ports.squareTcp]) {
        const raw = await TestClient.open(port);
        const w29 = PacketWriter.withOpcode(29, 2);
        w29.str("p38_u1");
        w29.str("pw1234");
        raw.send(w29);
        expect(await raw.waitOpcode(33, 60).then(() => true, () => false)).toBe(false);
        raw.close();
      }
      // Login socket pre-auth C->S 29 still responds S->C 33(0)
      const loginRaw = await TestClient.open(p38Srv.ports.loginTcp);
      const l29 = PacketWriter.withOpcode(29, 2);
      l29.str("p38_u1");
      l29.str("pw1234");
      loginRaw.send(l29);
      expect((await loginRaw.waitOpcode(33)).reader.u8()).toBe(0);

      // (2) C->S 5 with invalid channelId=9999 returns S->C 7(0) failure (no silent fallback to channel 1)
      const authW = PacketWriter.withOpcode(2, 2);
      authW.u8(1);
      authW.encStr("p38_ch", ENC_STR_KEY_USER);
      authW.encStr("pw1234", ENC_STR_KEY_PASS);
      authW.raw(new Uint8Array(16));
      authW.u32(0);
      authW.u32(0x7f000001);
      loginRaw.send(authW);
      await loginRaw.waitOpcode(4);
      const badSel = PacketWriter.withOpcode(5, 2);
      badSel.u8(1);
      badSel.u32(9999);
      loginRaw.send(badSel);
      const p7 = (await loginRaw.waitOpcode(7)).reader;
      expect(p7.u8()).toBe(0);
      expect(p7.u8()).toBe(1);
      expect(p7.u32()).toBe(9999);
      loginRaw.close();

      // (3) authTokens hard cap evicts oldest inactive tokens while keeping active session tokens
      const activeKey = u1.authKey;
      const inactiveFirst = p38Srv.world.issueAuthToken({
        accountId: acc1.id,
        username: "p38_u1",
        charId: ch1.id,
        nickname: "p38_u1",
        targetChannelId: 1,
        targetChannelType: 1,
      });
      for (let i = 0; i < 6; i++) {
        p38Srv.world.issueAuthToken(
          {
            accountId: acc1.id,
            username: "p38_u1",
            charId: ch1.id,
            nickname: "p38_u1",
            targetChannelId: 1,
            targetChannelType: 1,
          },
          5, // explicit small maxTokens cap for unit check
        );
      }
      expect(p38Srv.world.authTokens.has(activeKey)).toBe(true);
      expect(p38Srv.world.authTokens.has(inactiveFirst.authKey)).toBe(false);
      expect(p38Srv.world.authTokens.size).toBeLessThanOrEqual(5);

      // (4) handleCreateRoom adopts overridden map maxPlayers (Desert01 = 4) & applies filterChat to room title
      const badWord = p38Srv.world.chatFilterWords[0]!;
      expect(badWord.length).toBeGreaterThan(0);
      const cr = PacketWriter.withOpcode(75, 2);
      cr.str(`room ${badWord} test`);
      cr.str("");
      cr.u8(0); // gameMode 0
      cr.u8(1); // pCnt
      cr.u8(0); // charId
      cr.u32(9); // Desert01 (overridden maxPlayers: 4)
      u1.chClient.send(cr);
      const r82 = (await u1.chClient.waitOpcode(82)).reader;
      expect(r82.u8()).toBe(0); // ok
      const rid = r82.u16();
      const createdRoom = p38Srv.world.getRoom(1, rid)!;
      expect(createdRoom.maxPlayers).toBe(4);
      expect(createdRoom.slots[3]!.state).toBe("open");
      expect(createdRoom.slots[4]!.state).toBe("closed");
      expect(createdRoom.title).not.toContain(badWord);
      expect(createdRoom.title).toContain("*".repeat(badWord.length));

      // C->S 81 update room title also masks via filterChat
      const upd = PacketWriter.withOpcode(81, 2);
      upd.str(`new ${badWord} title`);
      upd.str("");
      u1.chClient.send(upd);
      await Bun.sleep(20);
      expect(createdRoom.title).not.toContain(badWord);

      // (4b) C->S 134 Lucci brick uses lucciBrickReward (15) * lucciRate (2) = +30 Lucci!
      const jr = PacketWriter.withOpcode(76, 2);
      jr.u16(rid);
      jr.u32(createdRoom.roomKey);
      jr.str("");
      jr.u8(1);
      jr.u8(0);
      u2.chClient.send(jr);
      await u2.chClient.waitOpcode(83);
      const rdy = PacketWriter.withOpcode(85, 2);
      rdy.u8(1);
      rdy.u32(0);
      u2.chClient.send(rdy);
      await u1.chClient.waitOpcode(105);
      const startW = PacketWriter.withOpcode(93, 2);
      startW.u8(0);
      u1.chClient.send(startW);
      await u1.chClient.waitOpcode(115);
      await u2.chClient.waitOpcode(115);
      u1.chClient.send(PacketWriter.withOpcode(130, 2));
      u2.chClient.send(PacketWriter.withOpcode(130, 2));
      await u1.chClient.waitOpcode(137);
      const lucciBeforeBrick = p38Srv.db.getCharacterById(ch1.id)!.lucci;
      const brk = PacketWriter.withOpcode(134, 2);
      brk.u8(0);
      brk.u32(10);
      brk.u32(0);
      brk.u8(2);
      brk.u8(3);
      u1.chClient.send(brk);
      await u1.chClient.waitOpcode(173);
      expect(p38Srv.db.getCharacterById(ch1.id)!.lucci).toBe(lucciBeforeBrick + 30);

      // Leave room cleanly
      u1.chClient.send(PacketWriter.withOpcode(78, 2));
      u2.chClient.send(PacketWriter.withOpcode(78, 2));
      await u1.chClient.waitOpcode(70);
      await u2.chClient.waitOpcode(70);

      // (5) Expanded filterChat & control-char stripping on memo, gift msg, intro & guild create/post/settings
      const mw = PacketWriter.withOpcode(300, 2);
      mw.str("p38_u1");
      mw.str("p38_u2");
      mw.str(`memo ${badWord}!`);
      u1.chClient.send(mw);
      expect((await u1.chClient.waitOpcode(242)).reader.u8()).toBe(10);
      expect(p38Srv.db.getMemos(ch2.id)[0]!.body).not.toContain(badWord);

      const gw = PacketWriter.withOpcode(283, 2);
      gw.u32(1001);
      gw.str("p38_u2");
      gw.str(`gift ${badWord}!`);
      u1.chClient.send(gw);
      await u1.chClient.waitOpcode(238);
      expect(p38Srv.db.getUnclaimedGifts(ch2.id)[0]!.message).not.toContain(badWord);

      const iw = PacketWriter.withOpcode(295, 2);
      iw.u8(0);
      iw.str(`hi\x07 ${badWord}`);
      u1.chClient.send(iw);
      await Bun.sleep(20);
      const fresh1 = p38Srv.db.getCharacterById(ch1.id)!;
      expect(fresh1.intro).not.toContain("\x07");
      expect(fresh1.intro).not.toContain(badWord);

      const cg = PacketWriter.withOpcode(342, 2);
      cg.str("p38_u1");
      cg.str("FilterG38");
      cg.str(`intro\x01 ${badWord}`);
      cg.str(`notice\x02 ${badWord}`);
      cg.str("TAG");
      u1.chClient.send(cg);
      expect((await u1.chClient.waitOpcode(296)).reader.u8()).toBe(1);
      const guild = p38Srv.db.getGuildById(p38Srv.db.getCharacterById(ch1.id)!.guild_id)!;
      expect(guild.name).toBe("FilterG38");
      expect(guild.intro).not.toContain("\x01");
      expect(guild.intro).not.toContain(badWord);
      expect(guild.notice).not.toContain("\x02");
      expect(guild.notice).not.toContain(badWord);

      const gp = PacketWriter.withOpcode(338, 2);
      gp.u8(0);
      gp.u32(guild.id);
      gp.str(`post ${badWord}`);
      u1.chClient.send(gp);
      await u1.chClient.waitOpcode(309);
      expect(p38Srv.db.getGuildPosts(guild.id).items[0]!.body).not.toContain(badWord);

      const gs = PacketWriter.withOpcode(352, 2);
      gs.u32(guild.id);
      gs.u8(0); // joinMode
      gs.str(`updIntro ${badWord}`);
      gs.u32(1); // minLevel
      gs.str(`updNotice ${badWord}`);
      u1.chClient.send(gs);
      await u1.chClient.waitOpcode(312);
      const updGuild = p38Srv.db.getGuildById(guild.id)!;
      expect(updGuild.intro).not.toContain(badWord);
      expect(updGuild.notice).not.toContain(badWord);

      // (6) searchMarket json_each handles > 1,500 itemIds without SQLITE_MAX_VARIABLE_NUMBER error
      const invM = p38Srv.db.addInventoryItem(ch1.id, 1001, 1, 0);
      const shopCl = await TestClient.open(p38Srv.ports.shopTcp);
      const s6 = PacketWriter.withOpcode(6, 2);
      s6.u8(1);
      s6.str("p38_u1");
      s6.u32(u1.authKey);
      shopCl.send(s6);
      await shopCl.waitOpcode(196);
      const nowBeforeList = Date.now();
      const ml = PacketWriter.withOpcode(329, 2);
      ml.u32(invM.uid);
      ml.u32(555);
      shopCl.send(ml);
      expect((await shopCl.waitOpcode(284)).reader.u16()).toBe(0);
      const hugeIds = Array.from({ length: 1500 }, (_, i) => i + 1);
      const foundHuge = p38Srv.db.searchMarket("nomatch_xyz", hugeIds, 0, 20, 0);
      expect(foundHuge.length).toBe(1);
      // Verify custom marketListingDays = 7 applied!
      const daysDiff = (foundHuge[0]!.expires_at - nowBeforeList) / 86_400_000;
      expect(daysDiff).toBeGreaterThan(6.9);
      expect(daysDiff).toBeLessThan(7.1);

      // (7) Custom gachaCashPrice (120) & qmarkLucciReward (250)
      const cash0 = p38Srv.db.getAccountById(acc1.id)!.cash_balance;
      const gSpin = PacketWriter.withOpcode(310, 2);
      gSpin.u32(0); // cash spin
      shopCl.send(gSpin);
      expect((await shopCl.waitOpcode(255)).reader.u8()).toBe(1);
      expect(p38Srv.db.getAccountById(acc1.id)!.cash_balance).toBe(cash0 - 120);
      shopCl.close();

      const lucci0 = p38Srv.db.getCharacterById(ch1.id)!.lucci;
      u1.chClient.send(PacketWriter.withOpcode(288, 2));
      const r214 = (await u1.chClient.waitOpcode(214)).reader;
      expect(r214.u32()).toBe(2);
      expect(r214.u32()).toBe(250);
      expect(p38Srv.db.getCharacterById(ch1.id)!.lucci).toBe(lucci0 + 250);

      // (7b) gachaCashPrice=0 enforces ticket-only gachapon & qmarkLucciReward=0 returns no-op 0
      const zeroSrv = await startBnbServer(
        loadConfig({
          bindHost: "127.0.0.1",
          publicIp: "127.0.0.1",
          loginPort: 0,
          loginUdpPort: 0,
          channelPort: 0,
          shopPort: 0,
          squarePort: 0,
          udpRelayPort: 0,
          dbPath: ":memory:",
          assetsDir: "..",
          economy: { gachaCashPrice: 0, qmarkLucciReward: 0 },
        }),
      );
      try {
        const zu = await loginAndEnterChannel(zeroSrv, "p38_zero", "pw1234");
        const zCh = zeroSrv.db.getCharacterByNickname("p38_zero")!;
        const zLucci = zCh.lucci;
        const zg = PacketWriter.withOpcode(310, 2);
        zg.u32(0);
        zu.chClient.send(zg);
        expect((await zu.chClient.waitOpcode(255)).reader.u8()).toBe(0);
        zu.chClient.send(PacketWriter.withOpcode(288, 2));
        expect((await zu.chClient.waitOpcode(214)).reader.u32()).toBe(0);
        expect(zeroSrv.db.getCharacterById(zCh.id)!.lucci).toBe(zLucci);
        zu.chClient.close();
      } finally {
        zeroSrv.stop();
      }

      // (8) CLI inspect-assets reports ShopCheck advisory summary with ok=true
      const insp = await runInspectAssets("..");
      expect(insp.ok).toBe(true);
      expect(insp.output).toContain("ShopCheck : 19 shop resourceNames checked (exact=19, prefixed=0, missing=0)");
      const chk = runCheckConfig("config.example.json");
      expect(chk).toContain("listDays=3d");
      expect(chk).toContain("gacha=50C qmark=500L brick=10L");

      u1.chClient.close();
      u2.chClient.close();
      await Bun.sleep(25);
    } finally {
      p38Srv.stop();
    }
  });

  test("55) Phase 39: metrics Bearer auth & headers, full text filterChat, opt-in name guard, CS 86 map maxPlayers sync, settlement/starterItems/expPerLevel/roundTime", async () => {
    const secretToken = "s3cr3t-p39-metrics-tok!";
    const p39Srv = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: 0,
        metricsHost: "127.0.0.1",
        metricsToken: secretToken,
        dbPath: ":memory:",
        assetsDir: "..",
        enableChatFilter: true,
        extraMaps: [
          {
            id: 9,
            code: 9,
            themeType: 8,
            name: "沙漠 01",
            desc: "4-spawn map",
            fileName: "Desert01",
            themeFile: "Desert",
            rgbColor: 0xddaa55,
            modeFlags: 0,
            minPlayers: 1,
            maxPlayers: 4,
          },
        ],
        economy: {
          expPerLevel: 200,
          matchTimeLimitSec: 240,
        },
        settlement: {
          winExp: 300,
          drawExp: 150,
          loseExp: 90,
          killExp: 50,
          winLucci: 777,
          drawLucci: 333,
          loseLucci: 111,
          killLucci: 80,
          guildMatchBonus: 25,
        },
        starterItems: [
          { itemId: 1002, quantity: 7 },
          { itemId: 1003, quantity: 5 },
          { itemId: 1001, quantity: 3 },
        ],
      }),
    );
    try {
      // (1) HTTP /metrics Bearer auth, method restriction (405), security headers, /health unauthenticated
      const mPort = p39Srv.ports.metricsHttp!;
      const base = `http://127.0.0.1:${mPort}`;
      const hRes = await fetch(`${base}/health`);
      expect(hRes.status).toBe(200);
      expect(hRes.headers.get("cache-control")).toBe("no-store");
      expect(hRes.headers.get("x-content-type-options")).toBe("nosniff");

      const postRes = await fetch(`${base}/health`, { method: "POST" });
      expect(postRes.status).toBe(405);
      expect(postRes.headers.get("allow")).toBe("GET, HEAD");

      const noAuth = await fetch(`${base}/metrics`);
      expect(noAuth.status).toBe(401);
      expect(noAuth.headers.get("www-authenticate")).toContain("Bearer");

      const wrongLen = await fetch(`${base}/metrics`, {
        headers: { authorization: "Bearer short" },
      });
      expect(wrongLen.status).toBe(401);

      const wrongTok = await fetch(`${base}/metrics`, {
        headers: { authorization: `Bearer ${"x".repeat(secretToken.length)}` },
      });
      expect(wrongTok.status).toBe(401);

      const okJson = await fetch(`${base}/metrics`, {
        headers: { authorization: `Bearer ${secretToken}` },
      });
      expect(okJson.status).toBe(200);
      expect(okJson.headers.get("cache-control")).toBe("no-store");
      expect(((await okJson.json()) as { status: string }).status).toBe("ok");

      const okProm = await fetch(`${base}/metrics?format=prom`, {
        headers: { authorization: `Bearer ${secretToken}` },
      });
      expect(okProm.status).toBe(200);
      expect(await okProm.text()).toContain("bnb_sessions_active");

      // (2) Custom starterItems (1002x7, 1003x5, 1001x3 — distinct from defaults 1001x20/1002x10/1003x10)
      const u1 = await loginAndEnterChannel(p39Srv, "p39_u1", "pw1234");
      const u2 = await loginAndEnterChannel(p39Srv, "p39_u2", "pw1234");
      const ch1 = p39Srv.db.getCharacterByNickname("p39_u1")!;
      const inv1 = p39Srv.db.getInventory(ch1.id);
      expect(inv1.map((r) => `${r.item_id}x${r.quantity}`)).toEqual(["1002x7", "1003x5", "1001x3"]);

      const badWord = p39Srv.world.chatFilterWords[0]!;
      expect(badWord.length).toBeGreaterThan(0);

      // (3) Remaining user text gaps: CS 65 profile, CS 273 cat-36 title, CS 278 macro, CS 279 item text, CS 307 couple msg
      const sp = PacketWriter.withOpcode(65, 2);
      sp.u8(0);
      sp.str("p39_u1");
      sp.str("");
      sp.u8(1);
      sp.str(`reg ${badWord}`);
      sp.u8(0);
      sp.str("a@b.tw");
      sp.str(`intro ${badWord}`);
      u1.chClient.send(sp);
      await Bun.sleep(20);
      const prof = p39Srv.db.getCharacterById(ch1.id)!;
      expect(prof.region).not.toContain(badWord);
      expect(prof.intro).not.toContain(badWord);

      const buyTitle = PacketWriter.withOpcode(273, 2);
      buyTitle.u32(3001); // category 36 title ticket
      buyTitle.u32(0); // periodOrOpt
      buyTitle.str(`t\x02 ${badWord}`);
      u1.chClient.send(buyTitle);
      expect((await u1.chClient.waitOpcode(200)).reader.u8()).toBe(0);
      const titleInv = p39Srv.db.getInventoryByItemId(ch1.id, 3001)!;
      expect(titleInv.custom_text).not.toContain("\x02");
      expect(titleInv.custom_text).not.toContain(badWord);

      const mac = PacketWriter.withOpcode(278, 2);
      mac.u8(0);
      mac.u8(0);
      mac.u32(1002);
      mac.str(`hi\x07 ${badWord}`);
      u1.chClient.send(mac);
      await u1.chClient.waitOpcode(198);
      const m0 = p39Srv.db.getMacros(ch1.id)[0]!;
      expect(m0.text).not.toContain("\x07");
      expect(m0.text).not.toContain(badWord);

      const bt = PacketWriter.withOpcode(279, 2);
      bt.u8(0);
      bt.u8(1);
      bt.u32(1002);
      bt.str(`lbl\x01 ${badWord}`);
      u1.chClient.send(bt);
      await u1.chClient.waitOpcode(196);
      const updInv = p39Srv.db.getInventoryByItemId(ch1.id, 1002)!;
      expect(updInv.custom_text).not.toContain("\x01");
      expect(updInv.custom_text).not.toContain(badWord);

      const prop = PacketWriter.withOpcode(307, 2);
      prop.u8(0);
      prop.str("p39_u2");
      prop.str(`love\x03 ${badWord}`);
      prop.u8(1);
      u1.chClient.send(prop);
      const ask251 = (await u2.chClient.waitOpcode(251)).reader;
      ask251.u8(); // targetIdx
      expect(ask251.str()).toBe("p39_u1");
      const propMsg = ask251.str();
      expect(propMsg).not.toContain("\x03");
      expect(propMsg).not.toContain(badWord);

      // (4) Opt-in identity name rejection (CS 3, 34, 4, 35, 287, 349, 342)
      const regCl = await TestClient.open(p39Srv.ports.loginTcp);
      const badNick = `x${badWord}y`.slice(0, 20);
      const c3 = PacketWriter.withOpcode(3, 2);
      c3.str(badNick);
      regCl.send(c3);
      expect((await regCl.waitOpcode(5)).reader.u8()).toBe(1);

      const c34 = PacketWriter.withOpcode(34, 2);
      c34.u8(0);
      c34.str(badNick);
      regCl.send(c34);
      const r35 = (await regCl.waitOpcode(35)).reader;
      r35.u8();
      expect(r35.u8()).toBe(1);

      const c4 = PacketWriter.withOpcode(4, 2);
      c4.str(badNick);
      c4.str("pw1234");
      c4.str("");
      c4.str("");
      c4.str("");
      c4.u8(0);
      regCl.send(c4);
      expect((await regCl.waitOpcode(6)).reader.u8()).toBe(1);

      const c35 = PacketWriter.withOpcode(35, 2);
      c35.str(badNick);
      c35.str("pw1234");
      c35.str("");
      c35.str("");
      c35.str("");
      c35.u8(0);
      regCl.send(c35);
      expect((await regCl.waitOpcode(36)).reader.u8()).toBe(1);
      regCl.close();

      // CS 287 rename card rejects filtered name WITHOUT consuming card
      const card = p39Srv.db.addInventoryItem(ch1.id, 3003, 1, 0);
      const rn = PacketWriter.withOpcode(287, 2);
      rn.u8(0);
      rn.u32(card.uid);
      rn.str(badNick);
      u1.chClient.send(rn);
      expect((await u1.chClient.waitOpcode(213)).reader.u8()).toBe(0);
      expect(p39Srv.db.getInventoryItem(ch1.id, card.uid)).not.toBeNull();
      expect(p39Srv.db.getCharacterById(ch1.id)!.nickname).toBe("p39_u1");

      // CS 349 guild check & CS 342 guild create reject filtered guildName WITHOUT charging fee
      const lucciBeforeGuild = p39Srv.db.getCharacterById(ch1.id)!.lucci;
      const gChk = PacketWriter.withOpcode(349, 2);
      gChk.str("p39_u1");
      gChk.str(badNick);
      u1.chClient.send(gChk);
      expect((await u1.chClient.waitOpcode(304)).reader.u8()).toBe(1);

      const gBad = PacketWriter.withOpcode(342, 2);
      gBad.str("p39_u1");
      gBad.str(badNick);
      gBad.str("ok");
      gBad.str("ok");
      gBad.str("OK");
      u1.chClient.send(gBad);
      expect((await u1.chClient.waitOpcode(296)).reader.u8()).toBe(0);
      expect(p39Srv.db.getCharacterById(ch1.id)!.lucci).toBe(lucciBeforeGuild);

      // Create clean guild to also verify custom guildMatchBonus (25)
      const gOk = PacketWriter.withOpcode(342, 2);
      gOk.str("p39_u1");
      gOk.str("CleanGuild39");
      gOk.str("hi");
      gOk.str("hi");
      gOk.str("CG");
      u1.chClient.send(gOk);
      expect((await u1.chClient.waitOpcode(296)).reader.u8()).toBe(1);
      const gId = p39Srv.db.getCharacterById(ch1.id)!.guild_id;

      // (5) CS 86 handleSelectMap dynamically adjusts room.maxPlayers (8 -> 4 -> 6 w/ occupant -> 8)
      const cr = PacketWriter.withOpcode(75, 2);
      cr.str("MapSync39");
      cr.str("");
      cr.u8(0);
      cr.u8(1);
      cr.u8(0);
      cr.u32(1); // Village10 (maxPlayers 8)
      u1.chClient.send(cr);
      const r82 = (await u1.chClient.waitOpcode(82)).reader;
      expect(r82.u8()).toBe(0);
      const rid = r82.u16();
      await u1.chClient.waitOpcode(111); // drain initial map-sync S->C 111 emitted by C->S 75
      const rm = p39Srv.world.getRoom(1, rid)!;
      expect(rm.maxPlayers).toBe(8);
      expect(rm.timeLimitSec).toBe(240);

      // Switch to Desert01 (4 spawns) -> shrinks to 4 & closes slots 4..7
      const sm4 = PacketWriter.withOpcode(86, 2);
      sm4.u16(9);
      sm4.u32(9);
      u1.chClient.send(sm4);
      await u1.chClient.waitOpcode(111);
      expect(rm.maxPlayers).toBe(4);
      expect(rm.slots[3]!.state).toBe("open");
      expect(rm.slots[4]!.state).toBe("closed");

      // Switch back to Village10 (8) -> expands back to 8 & re-opens slots 4..7
      const sm8 = PacketWriter.withOpcode(86, 2);
      sm8.u16(1);
      sm8.u32(1);
      u1.chClient.send(sm8);
      await u1.chClient.waitOpcode(111);
      expect(rm.maxPlayers).toBe(8);
      expect(rm.slots[5]!.state).toBe("open");

      // Simulate AI seated at slot 5 (index 5 => requires >= 6 slots): switching to Desert01 clamps to 6!
      rm.slots[5]!.state = "ai";
      const smClamp = PacketWriter.withOpcode(86, 2);
      smClamp.u16(9);
      smClamp.u32(9);
      u1.chClient.send(smClamp);
      await u1.chClient.waitOpcode(111);
      expect(rm.maxPlayers).toBe(6);
      expect(rm.slots[5]!.state).toBe("ai");
      expect(rm.slots[6]!.state).toBe("closed");
      rm.slots[5]!.state = "open";

      // (6) Match start emits custom timeLimitSec=240 in S->C 137 & settlement uses custom base rewards + expPerLevel=200 + guildMatchBonus=25
      const jr = PacketWriter.withOpcode(76, 2);
      jr.u16(rid);
      jr.u32(rm.roomKey);
      jr.str("");
      jr.u8(1);
      jr.u8(0);
      u2.chClient.send(jr);
      await u2.chClient.waitOpcode(83);
      const rdy = PacketWriter.withOpcode(85, 2);
      rdy.u8(1);
      rdy.u32(0);
      u2.chClient.send(rdy);
      await u1.chClient.waitOpcode(105);
      const lucci1Before = p39Srv.db.getCharacterById(ch1.id)!.lucci;
      const stW = PacketWriter.withOpcode(93, 2);
      stW.u8(0);
      u1.chClient.send(stW);
      await u1.chClient.waitOpcode(115);
      await u2.chClient.waitOpcode(115);
      u1.chClient.send(PacketWriter.withOpcode(130, 2));
      u2.chClient.send(PacketWriter.withOpcode(130, 2));
      const p137 = (await u1.chClient.waitOpcode(137)).reader;
      p137.u32(); // randSeed
      p137.u32(); // roundId
      expect(p137.u32()).toBe(240); // custom matchTimeLimitSec!
      expect(p137.u32()).toBe(180); // sudden death = 240 - 60

      // u2 (slot 1) dies by u1 (slot 0) -> winExp(300)+killExp(50)=350 EXP -> level floor(350/200)+1=2; winLucci(777)+killLucci(80)=857
      const deadW = PacketWriter.withOpcode(113, 2);
      deadW.u8((4 << 4) | 1); // death on slot 1 (u2)
      deadW.u16(40);
      deadW.u16(40);
      deadW.u8(0); // killer slot 0 (u1)
      deadW.u8(0); // dropCnt
      u2.chClient.send(deadW);
      await u1.chClient.waitOpcode(151);
      await u2.chClient.waitOpcode(151);
      const after1 = p39Srv.db.getCharacterById(ch1.id)!;
      expect(after1.exp).toBe(350);
      expect(after1.level).toBe(2); // 350 / 200 + 1 = 2 (would be 1 at default 1000!)
      expect(after1.lucci).toBe(lucci1Before + 857);
      expect(p39Srv.db.getGuildById(gId)!.points).toBe(25);

      // (7) runCheckConfig includes starterItems/settlement/expLv/round & NEVER leaks BNB_METRICS_TOKEN
      const prevTok = process.env.BNB_METRICS_TOKEN;
      const prevPort = process.env.BNB_METRICS_PORT;
      try {
        process.env.BNB_METRICS_PORT = "9100";
        process.env.BNB_METRICS_TOKEN = secretToken;
        const chk = runCheckConfig("config.example.json");
        expect(chk).toContain("(bearer-auth)");
        expect(chk).not.toContain(secretToken);
        expect(chk).toContain("expLv=1000 round=180s");
        expect(chk).toContain("starterItems  : 1001x20, 1002x10, 1003x10");
        expect(chk).toContain("settlement    : exp=120/60/40+25/k lucci=250/120/80+50/k guildBonus=10");
      } finally {
        if (prevTok === undefined) delete process.env.BNB_METRICS_TOKEN;
        else process.env.BNB_METRICS_TOKEN = prevTok;
        if (prevPort === undefined) delete process.env.BNB_METRICS_PORT;
        else process.env.BNB_METRICS_PORT = prevPort;
      }

      u1.chClient.close();
      u2.chClient.close();
      await Bun.sleep(25);
    } finally {
      p39Srv.stop();
    }
  });

  test("56) Phase 40: CS 2 auto-register name guard, strictMapValidation, battle room maxPlayers re-tightening & SQLite db-check/backup", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const tmpDir = mkdtempSync(join(tmpdir(), "bnb-p40-"));
    const dbFile = join(tmpDir, "live.db");
    const backupFile = join(tmpDir, "snap", "live-backup.db");

    const p40Srv = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        dbPath: dbFile,
        assetsDir: "..",
        autoRegister: true,
        enableChatFilter: true,
        strictMapValidation: true,
        extraMaps: [
          {
            id: 9,
            code: 9,
            themeType: 8,
            name: "沙漠 01",
            desc: "4-spawn map",
            fileName: "Desert01",
            themeFile: "Desert",
            rgbColor: 0xddaa55,
            modeFlags: 0,
            minPlayers: 1,
            maxPlayers: 4,
          },
        ],
      }),
    );
    try {
      const badWord = p40Srv.world.chatFilterWords[0]!;
      expect(badWord.length).toBeGreaterThan(0);

      // (1) C->S 2 auto-register blocks filtered word & >24-char username, while pre-existing legacy account still logs in
      const sendLogin = async (user: string, pass: string): Promise<number> => {
        const cl = await TestClient.open(p40Srv.ports.loginTcp);
        const w = PacketWriter.withOpcode(2, 2);
        w.u8(1);
        w.encStr(user, ENC_STR_KEY_USER);
        w.encStr(pass, ENC_STR_KEY_PASS);
        w.raw(new Uint8Array(16));
        w.u32(0);
        w.u32(0x7f000001);
        cl.send(w);
        const code = (await cl.waitOpcode(4)).reader.u8();
        cl.close();
        return code;
      };
      const newBadUser = `a${badWord}z`.slice(0, 20);
      expect(await sendLogin(newBadUser, "pw1234")).toBe(1);
      expect(p40Srv.db.findAccountByUsername(newBadUser)).toBeNull();
      expect(await sendLogin("a".repeat(25), "pw1234")).toBe(1);

      // Seed a legacy account whose name matches badWord — must STILL be allowed to authenticate!
      const legacyBad = `leg_${badWord}`.slice(0, 20);
      await p40Srv.db.createAccount(legacyBad, "pw1234", legacyBad, 0);
      expect(await sendLogin(legacyBad, "pw1234")).toBe(0);

      // (2) strictMapValidation rejects unknown mapId in C->S 75 (without leaving existing room) & ignores unknown C->S 86
      const u1 = await loginAndEnterChannel(p40Srv, "p40_u1", "pw1234");
      const u2 = await loginAndEnterChannel(p40Srv, "p40_u2", "pw1234");

      const badCr = PacketWriter.withOpcode(75, 2);
      badCr.str("BadMapRoom");
      badCr.str("");
      badCr.u8(0);
      badCr.u8(1);
      badCr.u8(0);
      badCr.u32(99999);
      u1.chClient.send(badCr);
      expect((await u1.chClient.waitOpcode(82)).reader.u8()).toBe(1);

      const okCr = PacketWriter.withOpcode(75, 2);
      okCr.str("GoodMapRoom");
      okCr.str("");
      okCr.u8(0);
      okCr.u8(1);
      okCr.u8(0);
      okCr.u32(1); // Village10 (maxPlayers 8)
      u1.chClient.send(okCr);
      const r82 = (await u1.chClient.waitOpcode(82)).reader;
      expect(r82.u8()).toBe(0);
      const rid = r82.u16();
      await u1.chClient.waitOpcode(111);
      const rm = p40Srv.world.getRoom(1, rid)!;

      // C->S 86 with unknown mapId=99999 does NOT change room.mapId
      const badSm = PacketWriter.withOpcode(86, 2);
      badSm.u16(9999);
      badSm.u32(99999);
      u1.chClient.send(badSm);
      await Bun.sleep(20);
      expect(rm.mapId).toBe(1);

      // (3) Battle room maxPlayers re-tightening on AI removal (C->S 89) & player leave (C->S 78) + C->S 90 guard
      const addAi = PacketWriter.withOpcode(89, 2);
      addAi.u8(0); // hostSlot
      addAi.u8(5); // targetSlot 5 (requires 6 slots)
      addAi.u8(1); // char/level
      addAi.u8(1); // team
      u1.chClient.send(addAi);
      await u1.chClient.waitOpcode(106);
      expect(rm.slots[5]!.state).toBe("ai");

      const sm4 = PacketWriter.withOpcode(86, 2);
      sm4.u16(9);
      sm4.u32(9); // Desert01 (4 spawns) -> clamped to 6 because AI is at slot 5
      u1.chClient.send(sm4);
      await u1.chClient.waitOpcode(111);
      expect(rm.maxPlayers).toBe(6);

      // Removing AI at slot 5 auto-tightens maxPlayers from 6 -> 4 & closes slots 4..5!
      const remAi = PacketWriter.withOpcode(89, 2);
      remAi.u8(0);
      remAi.u8(5);
      remAi.u8(0xff); // remove AI
      remAi.u8(0);
      u1.chClient.send(remAi);
      await u1.chClient.waitOpcode(106);
      expect(rm.maxPlayers).toBe(4);
      expect(rm.slots[4]!.state).toBe("closed");
      expect(rm.slots[5]!.state).toBe("closed");

      // C->S 90 cannot re-open slot 5 when maxPlayers is 4
      const open5 = PacketWriter.withOpcode(90, 2);
      open5.u8((5 << 4) | 0);
      u1.chClient.send(open5);
      await Bun.sleep(15);
      expect(rm.slots[5]!.state).toBe("closed");

      // Expand to 8, seat u2 at slot 5, switch to Desert01 (clamps to 6), then u2 leaves -> tightens back to 4!
      const sm8 = PacketWriter.withOpcode(86, 2);
      sm8.u16(1);
      sm8.u32(1);
      u1.chClient.send(sm8);
      await u1.chClient.waitOpcode(111);
      expect(rm.maxPlayers).toBe(8);
      for (const idx of [1, 2, 3, 4]) rm.slots[idx]!.state = "closed";
      const jr = PacketWriter.withOpcode(76, 2);
      jr.u16(rid);
      jr.u32(rm.roomKey);
      jr.str("");
      jr.u8(1);
      jr.u8(0);
      u2.chClient.send(jr);
      await u2.chClient.waitOpcode(83);
      expect(rm.slots[5]!.state).toBe("player");
      for (const idx of [1, 2, 3, 4]) rm.slots[idx]!.state = "open";

      const sm4b = PacketWriter.withOpcode(86, 2);
      sm4b.u16(9);
      sm4b.u32(9);
      u1.chClient.send(sm4b);
      await u1.chClient.waitOpcode(111);
      expect(rm.maxPlayers).toBe(6);

      u2.chClient.send(PacketWriter.withOpcode(78, 2));
      await u2.chClient.waitOpcode(70);
      await u1.chClient.waitOpcode(104);
      expect(rm.maxPlayers).toBe(4);
      expect(rm.slots[4]!.state).toBe("closed");
      expect(rm.slots[5]!.state).toBe("closed");

      // (4) Online WAL adminCli `db-check` & `backup` (VACUUM INTO) + refuse overwrite
      const chkOut = await runAdminCommand(p40Srv.db, ["db-check"]);
      expect(chkOut).toContain("DB Integrity : OK (ok)");
      expect(chkOut).toContain("Foreign Keys : 0 violation(s)");
      expect(chkOut).toContain("Journal Mode : wal");

      const bakOut = await runAdminCommand(p40Srv.db, ["backup", backupFile]);
      expect(bakOut).toContain("Backup written:");
      // Refuses to overwrite an existing snapshot
      await expect(runAdminCommand(p40Srv.db, ["backup", backupFile])).rejects.toThrow("already exists");

      // Independently open snapshot and confirm data & integrity
      const snapDb = new GameDatabase(backupFile, { seedWelcomeCoupon: false });
      try {
        expect(snapDb.checkIntegrity().ok).toBe(true);
        expect(snapDb.findAccountByUsername("p40_u1")).not.toBeNull();
        expect(snapDb.findAccountByUsername(legacyBad)).not.toBeNull();
      } finally {
        snapDb.close();
      }

      u1.chClient.close();
      u2.chClient.close();
      await Bun.sleep(25);
    } finally {
      p40Srv.stop(); // also exercises clean WAL checkpoint in db.close()
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("57) Phase 41: CS 80 strictMapValidation, post-match maxPlayers re-tightening & periodic/CLI DB maintenance", async () => {
    const p41Srv = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: 0,
        metricsHost: "127.0.0.1",
        dbPath: ":memory:",
        assetsDir: "..",
        strictMapValidation: true,
        matchReturnProbeMs: 60,
        matchForceReturnMs: 120,
        maintenanceIntervalMs: 60,
        extraMaps: [
          {
            id: 9,
            code: 9,
            themeType: 8,
            name: "沙漠 01",
            desc: "4-spawn map",
            fileName: "Desert01",
            themeFile: "Desert",
            rgbColor: 0xddaa55,
            modeFlags: 0,
            minPlayers: 1,
            maxPlayers: 4,
          },
        ],
      }),
    );
    try {
      const u1 = await loginAndEnterChannel(p41Srv, "p41_u1", "pw1234");
      const u2 = await loginAndEnterChannel(p41Srv, "p41_u2", "pw1234");
      const ch1 = p41Srv.db.getCharacterByNickname("p41_u1")!;

      // (1) C->S 80 practice room with unknown mapId returns S->C 90(1) when strictMapValidation=true
      const badPrac = PacketWriter.withOpcode(80, 2);
      badPrac.u8(1); // pCnt
      badPrac.u8(0); // charId
      badPrac.u32(77777); // unknown mapId
      u1.chClient.send(badPrac);
      expect((await u1.chClient.waitOpcode(90)).reader.u8()).toBe(1);

      // (2) Mid-match disconnect from a clamped tail slot re-tightens maxPlayers upon return to waiting room (S->C 156)
      const cr = PacketWriter.withOpcode(75, 2);
      cr.str("PostMatchClamp");
      cr.str("");
      cr.u8(0);
      cr.u8(1);
      cr.u8(0);
      cr.u32(1); // Village10 (maxPlayers 8)
      u1.chClient.send(cr);
      const r82 = (await u1.chClient.waitOpcode(82)).reader;
      expect(r82.u8()).toBe(0);
      const rid = r82.u16();
      await u1.chClient.waitOpcode(111);
      const rm = p41Srv.world.getRoom(1, rid)!;

      // Seat u2 into slot 5 (index 5 => 6 slots needed)
      for (const idx of [1, 2, 3, 4]) rm.slots[idx]!.state = "closed";
      const jr = PacketWriter.withOpcode(76, 2);
      jr.u16(rid);
      jr.u32(rm.roomKey);
      jr.str("");
      jr.u8(1);
      jr.u8(0);
      u2.chClient.send(jr);
      await u2.chClient.waitOpcode(83);
      expect(rm.slots[5]!.state).toBe("player");
      for (const idx of [1, 2, 3, 4]) rm.slots[idx]!.state = "open";

      // Switch to Desert01 (4 spawns) -> clamped to 6 while u2 occupies slot 5
      const sm4 = PacketWriter.withOpcode(86, 2);
      sm4.u16(9);
      sm4.u32(9);
      u1.chClient.send(sm4);
      await u1.chClient.waitOpcode(111);
      expect(rm.maxPlayers).toBe(6);

      // Start match, both finish map load
      const rdy = PacketWriter.withOpcode(85, 2);
      rdy.u8(1);
      rdy.u32(0);
      u2.chClient.send(rdy);
      await u1.chClient.waitOpcode(105);
      const stW = PacketWriter.withOpcode(93, 2);
      stW.u8(0);
      u1.chClient.send(stW);
      await u1.chClient.waitOpcode(115);
      await u2.chClient.waitOpcode(115);
      u1.chClient.send(PacketWriter.withOpcode(130, 2));
      u2.chClient.send(PacketWriter.withOpcode(130, 2));
      await u1.chClient.waitOpcode(137);

      // u2 leaves MID-MATCH -> settles match -> returns u1 to waiting room -> maxPlayers tightens 6 -> 4!
      u2.chClient.close();
      await u1.chClient.waitOpcode(151);
      await u1.chClient.waitOpcode(156);
      expect(rm.isPlaying).toBe(false);
      expect(rm.maxPlayers).toBe(4);
      expect(rm.slots[4]!.state).toBe("closed");
      expect(rm.slots[5]!.state).toBe("closed");

      // (3) Periodic maintenance timer executes, increments metric & cleans expired rows
      const past = Date.now() - 10_000;
      const expItem = p41Srv.db.addInventoryItem(ch1.id, 1001, 1, past);
      const giftExp = p41Srv.db.addGift(ch1.id, "GM", 1002, 1, "expired", 200, past);
      expect(giftExp.id).toBeGreaterThan(0);
      const listItem = p41Srv.db.addInventoryItem(ch1.id, 1003, 2, 0);
      const listing = p41Srv.db.createMarketListing(ch1.id, listItem.uid, 100, 1, 0, 1)!;
      p41Srv.db.db.query("UPDATE market_listings SET expires_at = ? WHERE id = ?").run(past, listing.id);
      p41Srv.db.tryConsumeDailyQmark(ch1.id, 1, 10);

      await Bun.sleep(150);
      expect(p41Srv.world.metrics.maintenanceRuns).toBeGreaterThanOrEqual(1);
      expect(p41Srv.db.getInventoryItem(ch1.id, expItem.uid)).toBeNull();
      expect(p41Srv.db.getUnclaimedGifts(ch1.id).length).toBe(0);
      const listingRow = p41Srv.db.db
        .query("SELECT status FROM market_listings WHERE id = ?")
        .get(listing.id) as { status: number };
      expect(listingRow.status).toBe(2); // reclaimed back to seller

      // Prometheus exposes bnb_maintenance_runs_total
      const prom = await (await fetch(`http://127.0.0.1:${p41Srv.ports.metricsHttp!}/metrics?format=prom`)).text();
      expect(prom).toContain("bnb_maintenance_runs_total ");

      // (4) adminCli `reclaim-expired-market`, `run-maintenance`, & `check-config` guards line
      expect(await runAdminCommand(p41Srv.db, ["reclaim-expired-market"])).toContain("Reclaimed 0 expired");
      expect(await runAdminCommand(p41Srv.db, ["run-maintenance"])).toContain("Maintenance OK:");
      expect(runCheckConfig("config.example.json")).toContain(
        "guards        : chatFilter=OFF strictMap=OFF maintenance=OFF",
      );

      u1.chClient.close();
      await Bun.sleep(25);
    } finally {
      p41Srv.stop();
    }
  });

  test("58) Phase 42: externalized rateLimits validation, runtime enforcement & pruneRateLimitTrackers window", async () => {
    // (1) Strict JSON schema validation for `rateLimits`
    const parsed = parseExternalConfigJson(
      JSON.stringify({
        rateLimits: {
          loginWindowMs: 15_000,
          maxLoginFailsPerIp: 2,
          maxDupChecksPerIp: 2,
          maxRegistersPerIp: 3,
          megaphoneCooldownMs: 60_000,
          reportCooldownMs: 60_000,
          maxDailyQmarkClaims: 1,
          qmarkCooldownMs: 0,
          couponWindowMs: 5_000,
          maxCouponsPerWindow: 1,
          guildInviteTtlMs: 10_000,
          squareRoomCooldownMs: 60_000,
        },
      }),
      3840,
      3842,
    );
    expect(parsed.rateLimits?.maxLoginFailsPerIp).toBe(2);
    expect(parsed.rateLimits?.maxDailyQmarkClaims).toBe(1);
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ rateLimits: { bogusKey: 123 } }), 3840, 3842),
    ).toThrow(/Unknown key rateLimits\.bogusKey/);
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ rateLimits: { maxLoginFailsPerIp: 0 } }), 3840, 3842),
    ).toThrow();

    // (2) Runtime enforcement with tight rateLimits overrides
    const p42Srv = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
        rateLimits: {
          loginWindowMs: 120_000,
          maxLoginFailsPerIp: 2,
          maxDupChecksPerIp: 2,
          maxDailyQmarkClaims: 1,
          qmarkCooldownMs: 0,
          maxCouponsPerWindow: 1,
          megaphoneCooldownMs: 60_000,
        },
      }),
    );
    try {
      // Seed account for password fail test + QMark/coupon/megaphone test
      const u = await loginAndEnterChannel(p42Srv, "p42_user", "goodpass");
      const ch = p42Srv.db.getCharacterByNickname("p42_user")!;

      // (2a) Dup-check (C->S 3) allows 2 checks, rejects 3rd (status = 1 = busy/unavailable)
      const dcClient = await TestClient.open(p42Srv.ports.loginTcp);
      for (const idx of [1, 2, 3]) {
        const w = PacketWriter.withOpcode(3, 2);
        w.str(`fresh_name_${idx}`);
        dcClient.send(w);
        const status = (await dcClient.waitOpcode(5)).reader.u8();
        expect(status).toBe(idx <= 2 ? 0 : 1);
      }
      dcClient.close();

      // (2b) Coupon rate limit (C->S 284 -> S->C 205, maxCouponsPerWindow = 1): 1st succeeds (0), 2nd throttled (3)
      const shopClient = await TestClient.open(p42Srv.ports.shopTcp);
      const authKey = p42Srv.world.allocateAuthKey();
      p42Srv.world.authTokens.set(authKey, {
        authKey,
        accountId: ch.account_id,
        charId: ch.id,
        username: "p42_user",
        nickname: "p42_user",
        targetChannelId: 1,
        targetChannelType: 1,
        issuedIp: "127.0.0.1",
        issuedAt: Date.now(),
      });
      const sa = PacketWriter.withOpcode(37, 2);
      sa.u8(1);
      sa.u8(1);
      sa.str("p42_user");
      sa.u32(authKey);
      sa.u8(0);
      sa.u32(0);
      shopClient.send(sa);
      await shopClient.waitOpcode(198);
      const c1 = PacketWriter.withOpcode(284, 2);
      c1.str("WELCOME2026");
      shopClient.send(c1);
      expect((await shopClient.waitOpcode(205)).reader.u8()).not.toBe(3); // 1st attempt enters DB lookup (not throttled)
      const c2 = PacketWriter.withOpcode(284, 2);
      c2.str("WELCOME2026");
      shopClient.send(c2);
      expect((await shopClient.waitOpcode(205)).reader.u8()).toBe(3); // InvalidForAWhileCoupon (throttled)

      // (2c) QMark daily cap = 1 (C->S 288 -> S->C 214 with qmarkCooldownMs = 0)
      const beforeLucci = p42Srv.db.getCharacterById(ch.id)!.lucci;
      const q1 = PacketWriter.withOpcode(288, 2);
      q1.u8(0);
      shopClient.send(q1);
      await shopClient.waitOpcode(214);
      expect(p42Srv.db.getCharacterById(ch.id)!.lucci).toBe(beforeLucci + 500);
      const q2 = PacketWriter.withOpcode(288, 2);
      q2.u8(0);
      shopClient.send(q2);
      await shopClient.waitOpcode(214);
      expect(p42Srv.db.getCharacterById(ch.id)!.lucci).toBe(beforeLucci + 500);
      shopClient.close();

      // (2d) Login fail limit = 2: 2 wrong passwords trigger rate limit, blocking even correct password
      const badClient = await TestClient.open(p42Srv.ports.loginTcp);
      for (const pw of ["wrong1", "wrong2", "goodpass"]) {
        const lw = PacketWriter.withOpcode(2, 2);
        lw.u8(1);
        lw.encStr("p42_user", ENC_STR_KEY_USER);
        lw.encStr(pw, ENC_STR_KEY_PASS);
        lw.raw(new Uint8Array(16));
        lw.u32(0);
        lw.u32(ipv4ToHostU32("127.0.0.1"));
        badClient.send(lw);
        const code = (await badClient.waitOpcode(4)).reader.u8();
        expect(code).not.toBe(0);
      }
      badClient.close();

      // (2e) pruneRateLimitTrackers honors custom loginWindowMs = 120_000 (keeps 90s-old entry, drops 130s-old)
      const now = Date.now();
      p42Srv.world.loginFailuresByIp.set("10.9.9.9", [now - 90_000]);
      p42Srv.world.pruneRateLimitTrackers(now);
      expect(p42Srv.world.loginFailuresByIp.has("10.9.9.9")).toBe(true);
      p42Srv.world.pruneRateLimitTrackers(now + 40_000);
      expect(p42Srv.world.loginFailuresByIp.has("10.9.9.9")).toBe(false);

      // (3) check-config displays rateLimits summary line
      expect(runCheckConfig("config.example.json")).toContain("rateLimits    : loginWin=60000ms");

      u.chClient.close();
      await Bun.sleep(25);
    } finally {
      p42Srv.stop();
    }
  });

  test("59) Phase 43: strict externalConfig unknown-key checks, SQLite expiry indexes & live smokeProbe", async () => {
    // (1) Strict unknown-key validation across root, economy, and settlement (while permitting $schema/_comment)
    const okMeta = parseExternalConfigJson(
      JSON.stringify({ $schema: "https://example.invalid/schema.json", _comment: "prod", motd: "hi" }),
      3840,
      3842,
    );
    expect(okMeta.motd).toBe("hi");
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ extraMap: [] }), 3840, 3842),
    ).toThrow(/Unknown key root\.extraMap/);
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ economy: { marketTax: 500 } }), 3840, 3842),
    ).toThrow(/Unknown key economy\.marketTax/);
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ settlement: { winEXP: 200 } }), 3840, 3842),
    ).toThrow(/Unknown key settlement\.winEXP/);

    // (2) SQLite schema includes the 3 maintenance/expiry indexes
    const idxRows = srv.db.db
      .query("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
      .all() as Array<{ name: string }>;
    const idxNames = new Set(idxRows.map((r) => r.name));
    expect(idxNames.has("idx_inventory_expire")).toBe(true);
    expect(idxNames.has("idx_gifts_claimed_expire")).toBe(true);
    expect(idxNames.has("idx_market_listings_status_expires")).toBe(true);
    expect(idxNames.size).toBeGreaterThanOrEqual(12);

    // (3) Live deployment smoke probe verifies UDP probe, all 4 TCP services (ver=34), C->S 0 ssdSync & Bearer /metrics
    const probeSrv = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: 0,
        metricsHost: "127.0.0.1",
        metricsToken: "smoke-secret-tok",
        dbPath: ":memory:",
        assetsDir: "..",
      }),
    );
    try {
      const okReport = await runSmokeProbe({
        host: "127.0.0.1",
        loginPort: probeSrv.ports.loginTcp,
        loginUdpPort: probeSrv.ports.loginUdp,
        channelPort: probeSrv.ports.channelTcp,
        shopPort: probeSrv.ports.shopTcp,
        squarePort: probeSrv.ports.squareTcp,
        metricsPort: probeSrv.ports.metricsHttp,
        metricsToken: "smoke-secret-tok",
        timeoutMs: 2000,
      });
      expect(okReport.ok).toBe(true);
      expect(okReport.checks.length).toBe(7);
      const formatted = formatSmokeReport(okReport);
      expect(formatted).toContain("7/7 checks passed (HEALTHY)");
      expect(formatted).toContain("ssdSync=[192,2,1,51]");

      // Wrong Bearer token fails only the /metrics check
      const badTok = await runSmokeProbe({
        host: "127.0.0.1",
        loginPort: probeSrv.ports.loginTcp,
        loginUdpPort: probeSrv.ports.loginUdp,
        channelPort: probeSrv.ports.channelTcp,
        shopPort: probeSrv.ports.shopTcp,
        squarePort: probeSrv.ports.squareTcp,
        metricsPort: probeSrv.ports.metricsHttp,
        metricsToken: "wrong-token",
        timeoutMs: 2000,
      });
      expect(badTok.ok).toBe(false);
      expect(badTok.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual([
        `http-metrics:${probeSrv.ports.metricsHttp}`,
      ]);
    } finally {
      probeSrv.stop();
    }
  });

  test("60) Phase 44: array-element JSON key whitelists, GM report CLI & smokeProbe strict CLI flags", async () => {
    // (1) Unknown-key rejection across all 6 nested array element schemas
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          channels: [{ id: 1, name: "C1", channelType: 1, maxUsers: 100, minLevel: 0, maxLevel: 99, typo: 1 }],
        }),
        3840,
        3842,
      ),
    ).toThrow(/Unknown key channels\[0\]\.typo/);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({ starterItems: [{ itemId: 1001, quantity: 5, extra: true }] }),
        3840,
        3842,
      ),
    ).toThrow(/Unknown key starterItems\[0\]\.extra/);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          extraShopItems: [
            { itemId: 9100, category: 10, name: "X", price: 1, currency: "lucci", badField: 0 },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/Unknown key extraShopItems\[0\]\.badField/);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          extraMaps: [
            {
              id: 50,
              code: 50,
              themeType: 1,
              name: "M",
              fileName: "F",
              themeFile: "T",
              minPlayers: 1,
              maxPlayers: 4,
              oops: 1,
            },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/Unknown key extraMaps\[0\]\.oops/);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({ extraPackages: [{ packageItemId: 8001, childItemId: 1001, nope: 1 }] }),
        3840,
        3842,
      ),
    ).toThrow(/Unknown key extraPackages\[0\]\.nope/);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({ extraQuests: [{ questId: 99, rewardLucci: 100, wrong: 1 }] }),
        3840,
        3842,
      ),
    ).toThrow(/Unknown key extraQuests\[0\]\.wrong/);

    // (2) GM player-report moderation CLI (list-reports, delete-report, prune-old-reports)
    const rdb = new GameDatabase(":memory:");
    try {
      const acc = await rdb.createAccount("p44_rep", "pw1234", "Reporter44");
      const r1 = rdb.addReport(acc.character.id, "GrieferA", 1, 2, "spam chat")!;
      const r2 = rdb.addReport(acc.character.id, "GrieferB", 3, 0, "afk match")!;
      const oldTs = Date.now() - 45 * 86_400_000;
      rdb.db.query("UPDATE reports SET created_at = ? WHERE id = ?").run(oldTs, r1);

      const allOut = await runAdminCommand(rdb, ["list-reports", "10"]);
      expect(allOut).toContain("Reporter44");
      expect(allOut).toContain("GrieferA");
      expect(allOut).toContain("GrieferB");

      const filtOut = await runAdminCommand(rdb, ["list-reports", "10", "GrieferB"]);
      expect(filtOut).toContain("GrieferB");
      expect(filtOut).not.toContain("GrieferA");

      expect(await runAdminCommand(rdb, ["prune-old-reports", "30"])).toContain("Pruned 1 player report(s)");
      expect(await runAdminCommand(rdb, ["delete-report", String(r2)])).toBe(`Deleted report #${r2}`);
      await expect(runAdminCommand(rdb, ["delete-report", String(r2)])).rejects.toThrow(/Report not found/);
      expect(await runAdminCommand(rdb, ["list-reports"])).toBe("No player reports");
    } finally {
      rdb.close();
    }

    // (3) smokeProbe CLI parser: supports --json & rejects unknown options / invalid timeouts
    const okArgs = parseSmokeCliArgs(["--host", "10.0.0.5", "--metrics-port", "9090", "--timeout-ms", "1500", "--json"], {});
    expect(okArgs.json).toBe(true);
    expect(okArgs.options.host).toBe("10.0.0.5");
    expect(okArgs.options.metricsPort).toBe(9090);
    expect(okArgs.options.timeoutMs).toBe(1500);
    expect(() => parseSmokeCliArgs(["--hos", "10.0.0.5"], {})).toThrow(/Unknown option: --hos/);
    expect(() => parseSmokeCliArgs(["--timeout-ms", "50"], {})).toThrow(/Invalid --timeout-ms/);
  });

  test("61) Phase 45: strict int parsing, list-guilds/list-market CLI & makeMultisvr multi-entry CLI", async () => {
    // (1) makeMultisvr strict CLI parsing + multi-entry round-trip
    const multi = parseMakeMultisvrArgs([
      "--entry",
      "10.0.0.1:3838:0",
      "--entry",
      "10.0.0.2:3848:2",
      "--out",
      "tmp/multi.ssd",
    ]);
    expect(multi.mode).toBe("build");
    expect(multi.entries).toEqual([
      { host: "10.0.0.1", port: 3838, groupIdx: 0 },
      { host: "10.0.0.2", port: 3848, groupIdx: 2 },
    ]);
    const ssdBytes = buildMultiSvrSsd(multi.entries!);
    expect(parseMultiSvrSsd(ssdBytes)).toEqual(multi.entries!);
    expect(() => parseMakeMultisvrArgs(["--bogus", "1"])).toThrow(/Unknown option/);
    expect(() => parseMakeMultisvrArgs(["--host"])).toThrow(/Missing value/);
    expect(() => parseMakeMultisvrArgs(["--port", "3838abc"])).toThrow(/Invalid --port/);
    expect(() => parseMakeMultisvrArgs(["--entry", "not-an-ip:3838"])).toThrow();

    // (2) adminCli list-guilds, list-market & strict prune-old-memos integer guard
    const gdb = new GameDatabase(":memory:");
    try {
      expect(await runAdminCommand(gdb, ["list-guilds"])).toBe("No guilds");
      expect(await runAdminCommand(gdb, ["list-market"])).toBe("No active market listings");
      const a1 = await gdb.createAccount("p45_m1", "pw1234", "GuildBoss45");
      const g = gdb.createGuild(a1.character.id, "AlphaTW", "desc", "notice", "tw")!;
      expect(g.id).toBeGreaterThan(0);
      const it = gdb.addInventoryItem(a1.character.id, 1001, 5, 0);
      gdb.createMarketListing(a1.character.id, it.uid, 777, 2, 0, 1);

      const gOut = await runAdminCommand(gdb, ["list-guilds", "10"]);
      expect(gOut).toContain("AlphaTW");
      expect(gOut).toContain("GuildBoss45");
      const mOut = await runAdminCommand(gdb, ["list-market", "10"]);
      expect(mOut).toContain("GuildBoss45");
      expect(mOut).toContain("777");

      await expect(runAdminCommand(gdb, ["prune-old-memos", "30abc"])).rejects.toThrow(/Usage: prune-old-memos/);
      await expect(runAdminCommand(gdb, ["list-guilds", "0"])).rejects.toThrow(/Usage: list-guilds/);
    } finally {
      gdb.close();
    }

    // (3) GM slash command /lucci rejects trailing junk ("100abc") without crediting balance
    const gmSrv = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
        enableOpenGmCommands: true,
      }),
    );
    try {
      const u = await loginAndEnterChannel(gmSrv, "p45_gm", "pw1234");
      const ch = gmSrv.db.getCharacterByNickname("p45_gm")!;
      const before = ch.lucci;
      const badCmd = PacketWriter.withOpcode(364, 2);
      badCmd.str("/lucci");
      badCmd.str("100abc");
      u.chClient.send(badCmd);
      await Bun.sleep(25);
      expect(gmSrv.db.getCharacterById(ch.id)!.lucci).toBe(before);

      const okCmd = PacketWriter.withOpcode(364, 2);
      okCmd.str("/lucci");
      okCmd.str("250");
      u.chClient.send(okCmd);
      await Bun.sleep(25);
      expect(gmSrv.db.getCharacterById(ch.id)!.lucci).toBe(before + 250);
      u.chClient.close();
      await Bun.sleep(20);
    } finally {
      gmSrv.stop();
    }
  });

  test("62) Phase 46 audit fixes: empty env -> BNB_CONFIG_FILE fallback, password-before-ban, normIp/formatUrlHost, atomic QMark + disabled early-return, SC 151 saturation, strict adminCli flags, CS 75/83 password & gameMode guards, reports indexes", async () => {
    const { mkdtempSync, readFileSync, rmSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");

    // (1) Empty-string env vars fall back to BNB_CONFIG_FILE; non-empty env & explicit overrides still win; invalid numeric env warns
    const tmpDir = mkdtempSync(join(tmpdir(), "bnb-p46-"));
    const cfgPath = join(tmpDir, "ext.json");
    writeFileSync(
      cfgPath,
      JSON.stringify({
        chargeUrl: "https://pay.example.tw/charge",
        motd: "JSON 自訂公告",
        economy: { marketTaxBps: 500, expRate: 2.5, qmarkLucciReward: 999 },
      }),
      "utf8",
    );
    const envKeys = [
      "BNB_CHARGE_URL",
      "BNB_MOTD",
      "BNB_MARKET_TAX_BPS",
      "BNB_EXP_RATE",
      "BNB_QMARK_LUCCI_REWARD",
      "BNB_METRICS_HOST",
    ] as const;
    const savedEnv = new Map<string, string | undefined>(envKeys.map((k) => [k, process.env[k]]));
    const origWarn = console.warn;
    const warnings: string[] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
    };
    try {
      process.env.BNB_CHARGE_URL = "";
      process.env.BNB_MOTD = "   ";
      process.env.BNB_MARKET_TAX_BPS = "";
      process.env.BNB_EXP_RATE = "";
      process.env.BNB_QMARK_LUCCI_REWARD = "";
      process.env.BNB_METRICS_HOST = "";
      const loaded = loadConfig({ configFile: cfgPath });
      expect(loaded.chargeUrl).toBe("https://pay.example.tw/charge");
      expect(loaded.motd).toBe("JSON 自訂公告");
      expect(loaded.economy.marketTaxBps).toBe(500);
      expect(loaded.economy.expRate).toBe(2.5);
      expect(loaded.economy.qmarkLucciReward).toBe(999);
      expect(loaded.metricsHost).toBe("127.0.0.1");

      // Explicit non-empty env still overrides JSON; explicit empty override clears chargeUrl
      process.env.BNB_CHARGE_URL = "https://env.example.tw/topup";
      process.env.BNB_MOTD = "ENV 公告";
      const envWin = loadConfig({ configFile: cfgPath });
      expect(envWin.chargeUrl).toBe("https://env.example.tw/topup");
      expect(envWin.motd).toBe("ENV 公告");
      expect(loadConfig({ configFile: cfgPath, chargeUrl: "" }).chargeUrl).toBe("");

      // Invalid numeric env warns and falls back without throwing
      process.env.BNB_EXP_RATE = "not_a_float";
      const badNum = loadConfig({ configFile: cfgPath });
      expect(badNum.economy.expRate).toBe(2.5);
      expect(warnings.some((w) => w.includes("BNB_EXP_RATE"))).toBe(true);
    } finally {
      console.warn = origWarn;
      for (const [k, v] of savedEnv) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      rmSync(tmpDir, { recursive: true, force: true });
    }

    // docker-compose.yml keeps all 15 BNB_CONFIG_FILE-overridable vars defaulted to empty (`:-}`)
    const composeText = readFileSync(join(import.meta.dir, "..", "docker-compose.yml"), "utf8");
    for (const v of [
      "BNB_CHARGE_URL",
      "BNB_MARKET_TAX_BPS",
      "BNB_MARKET_LISTING_DAYS",
      "BNB_GIFT_EXPIRE_DAYS",
      "BNB_EXP_RATE",
      "BNB_LUCCI_RATE",
      "BNB_EXP_PER_LEVEL",
      "BNB_MATCH_TIME_LIMIT_SEC",
      "BNB_GACHA_CASH_PRICE",
      "BNB_QMARK_LUCCI_REWARD",
      "BNB_LUCCI_BRICK_REWARD",
      "BNB_UNCATALOGED_EXTEND_PRICE",
      "BNB_UNCATALOGED_EXTEND_DAYS",
      "BNB_UNCATALOGED_SELL_LUCCI",
      "BNB_MOTD",
    ]) {
      expect(composeText).toContain(`${v}: "\${${v}:-}"`);
    }

    // (2) normIp & formatUrlHost helpers
    expect(normIp("::ffff:192.168.1.5")).toBe("192.168.1.5");
    expect(normIp("::FFFF:10.0.0.1")).toBe("10.0.0.1");
    expect(normIp(" 127.0.0.1 ")).toBe("127.0.0.1");
    expect(normIp("::1")).toBe("::1");
    expect(normIp("")).toBe("");
    expect(formatUrlHost("::1")).toBe("[::1]");
    expect(formatUrlHost("[::1]")).toBe("[::1]");
    expect(formatUrlHost("fe80::1")).toBe("[fe80::1]");
    expect(formatUrlHost("127.0.0.1")).toBe("127.0.0.1");
    expect(formatUrlHost("metrics.local")).toBe("metrics.local");

    // (3) verifyLogin checks password before ban status (no unauthenticated ban enumeration) + reports indexes (14 total)
    const db = new GameDatabase(":memory:");
    try {
      const idxRows = db.db
        .query("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
        .all() as Array<{ name: string }>;
      const idxNames = new Set(idxRows.map((r) => r.name));
      expect(idxNames.has("idx_reports_target_name")).toBe(true);
      expect(idxNames.has("idx_reports_created_at")).toBe(true);
      expect(idxNames.size).toBe(14);

      const acc = await db.createAccount("p46_banned", "secret99", "BannedP46");
      const banUntil = Date.now() + 3_600_000;
      db.db.query("UPDATE accounts SET ban_until = ? WHERE id = ?").run(banUntil, acc.account.id);

      const wrongPw = await db.verifyLogin("p46_banned", "wrongpw", false);
      expect(wrongPw).toEqual({ ok: false, code: "wrong_password" });

      const rightPw = await db.verifyLogin("p46_banned", "secret99", false);
      expect(rightPw).toEqual({ ok: false, code: "banned", banUntil });

      // (4) Strict adminCli flag validation
      await expect(runAdminCommand(db, ["stats", "--bogus"])).rejects.toThrow(/Unknown flag: --bogus/);
      await expect(runAdminCommand(db, ["stats", "--bogus=1"])).rejects.toThrow(/Unknown flag: --bogus/);
      await expect(runAdminCommand(db, ["inspect-assets", "--json=true"])).rejects.toThrow(/does not accept a value/);
      await expect(runAdminCommand(db, ["list-users", "--limit"])).rejects.toThrow(/Missing value for flag: --limit/);
      await expect(runAdminCommand(db, ["stats", "--hours", "5"])).rejects.toThrow(/not supported for command 'stats'/);
      expect(await runAdminCommand(db, ["stats", "--help"])).toContain("Usage:");
    } finally {
      db.close();
    }

    // (5) S->C 151 saturating clamp on survivalA/survivalB/captainFlag/stageClearScore
    const baseSlot: PlayerResultEntry = {
      kind: 1,
      authKey: 1,
      teamId: 0,
      isWinner: true,
      rank: 1,
      kills: 300,
      totalExp: 100,
      leveledUp: false,
      totalLucci: 500,
      gainedExp: 50,
      bonusExp: 0,
      gainedLucci: 100,
      bonusFlags: 0,
      guildBonus: 0,
      tailByte: 0,
      survivalA: 300,
      survivalB: -5,
      captainFlag: 999,
      captainKillerSlot: 0,
    };
    const skipSlotCommon = (rd: PacketReader) => {
      rd.u16(); // opcode
      rd.u8(); rd.u8(); rd.u8(); rd.u8(); rd.u8(); // header
      expect(rd.u8()).toBe(1); // kind
      rd.u32(); // authKey
      rd.u8(); rd.u8(); rd.u8(); // teamId, isWinner, rank
      expect(rd.u8()).toBe(255); // kills clamped
      rd.u32(); rd.u8(); rd.u32(); // totalExp, leveledUp, totalLucci
      rd.u16(); rd.u16(); rd.u16(); // gainedExp, bonusExp, gainedLucci
      rd.u8(); rd.u8(); rd.u16(); rd.u16(); rd.u32(); rd.u8(); // bonusFlags, emblem(1+2+2+4), guildBonus
    };

    const sw = PacketWriter.withOpcode(151, 3);
    writeGameResultForMode(sw, 10, { winTeam: 0, isDraw: false }, [baseSlot]);
    const sr = new PacketReader(sw.toBytes(), 3);
    skipSlotCommon(sr);
    expect(sr.u8()).toBe(255); // survivalA saturated (not 300 & 0xff = 44)
    expect(sr.u8()).toBe(0); // survivalB saturated (not -5 & 0xff = 251)

    const cw = PacketWriter.withOpcode(151, 3);
    writeGameResultForMode(cw, 12, { winTeam: 0, isDraw: false }, [baseSlot]);
    const crd = new PacketReader(cw.toBytes(), 3);
    skipSlotCommon(crd);
    expect(crd.u8()).toBe(255); // captainFlag saturated
    expect(crd.u32()).toBe(0);

    const stw = PacketWriter.withOpcode(151, 3);
    writeGameResultForMode(stw, 14, { winTeam: 0, isDraw: false, stageClearScore: 0x1_0000_0005 }, [baseSlot]);
    const strd = new PacketReader(stw.toBytes(), 3);
    skipSlotCommon(strd);
    for (let i = 1; i < 8; i++) expect(strd.u8()).toBe(0);
    strd.u8(); // tailByte for slot 0
    expect(strd.u32()).toBe(0xffffffff); // stageClearScore saturated (not 5)

    // (6) QMark disabled (qmarkLucciReward=0) does NOT consume daily quota or cooldown
    const qzSrv = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
        economy: { qmarkLucciReward: 0 },
      }),
    );
    try {
      const u = await loginAndEnterChannel(qzSrv, "p46_qz", "pw1234");
      const ch = qzSrv.db.getCharacterByNickname("p46_qz")!;
      u.chClient.send(PacketWriter.withOpcode(288, 2));
      expect((await u.chClient.waitOpcode(214)).reader.u32()).toBe(0);
      const qRow = qzSrv.db.db.query("SELECT count FROM qmark_daily WHERE char_id = ?").get(ch.id);
      expect(qRow).toBeNull();
      expect(qzSrv.world.lastQmarkByCharId.has(ch.id)).toBe(false);
      expect(qzSrv.world.dailyQmarkByCharId.has(ch.id)).toBe(false);
      u.chClient.close();
      await Bun.sleep(20);
    } finally {
      qzSrv.stop();
    }

    // (7) CS 75/83 password control-char strip, CS 83 gameMode validation, atomic QMark reward & single-tx survival settle
    const rSrv = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
        economy: { qmarkLucciReward: 333 },
      }),
    );
    try {
      const p1 = await loginAndEnterChannel(rSrv, "p46_r1", "pw1234");
      const c1 = rSrv.db.getCharacterByNickname("p46_r1")!;
      const lucci0 = c1.lucci;
      p1.chClient.send(PacketWriter.withOpcode(288, 2));
      const qAck = await p1.chClient.waitOpcode(214);
      expect(qAck.reader.u32()).toBe(2);
      expect(qAck.reader.u32()).toBe(333);
      expect(rSrv.db.getCharacterById(c1.id)!.lucci).toBe(lucci0 + 333);
      const qRec = rSrv.db.db.query("SELECT count FROM qmark_daily WHERE char_id = ?").get(c1.id) as { count: number };
      expect(qRec.count).toBe(1);

      const mk = PacketWriter.withOpcode(75, 2);
      mk.str("P46Room");
      mk.str("ab\x00\x1fcd\x7f");
      mk.u8(0); // gameMode = 0
      mk.u8(1); // pCnt = 1
      mk.u8(0); // charId
      mk.u32(1); // mapId
      p1.chClient.send(mk);
      const p82 = await p1.chClient.waitOpcode(82);
      expect(p82.reader.u8()).toBe(0);
      const rid = p82.reader.u16();
      const room = rSrv.world.getRoom(1, rid)!;
      expect(room.password).toBe("abcd");

      // CS 83 with ctrl chars in password + invalid gameMode 99 -> password stripped, mode stays 0
      const upBad = PacketWriter.withOpcode(83, 2);
      upBad.str("P46Room");
      upBad.str("xy\x1b\x07z");
      upBad.u8(2); // roomOption
      upBad.u8(99); // invalid gameMode
      p1.chClient.send(upBad);
      const r94a = await p1.chClient.waitOpcode(94);
      expect(r94a.reader.str()).toBe("P46Room");
      expect(r94a.reader.str()).toBe("xyz");
      expect(r94a.reader.u8()).toBe(2);
      expect(r94a.reader.u8()).toBe(0);
      expect(room.password).toBe("xyz");
      expect(room.gameMode).toBe(0);

      // CS 83 cannot flip a battle room into practice mode 15
      const upPrac = PacketWriter.withOpcode(83, 2);
      upPrac.str("P46Room");
      upPrac.str("xyz");
      upPrac.u8(2);
      upPrac.u8(15);
      p1.chClient.send(upPrac);
      const r94b = await p1.chClient.waitOpcode(94);
      r94b.reader.str(); r94b.reader.str(); r94b.reader.u8();
      expect(r94b.reader.u8()).toBe(0);

      // CS 83 accepts valid TW v34 mode 12 (Captain)
      const upOk = PacketWriter.withOpcode(83, 2);
      upOk.str("P46Room");
      upOk.str("");
      upOk.u8(0);
      upOk.u8(12);
      p1.chClient.send(upOk);
      const r94c = await p1.chClient.waitOpcode(94);
      r94c.reader.str();
      expect(r94c.reader.str()).toBe("");
      expect(r94c.reader.u8()).toBe(0);
      expect(r94c.reader.u8()).toBe(12);
      expect(room.gameMode).toBe(12);

      // Wrong password on banned account via live C->S 2 must return wrong_password (not SC 4 status 4 ban expiry)
      const bAcc = await rSrv.db.createAccount("p46_liveban", "realpw", "LiveBan46");
      rSrv.db.db.query("UPDATE accounts SET ban_until = ? WHERE id = ?").run(Date.now() + 86_400_000, bAcc.account.id);
      const sendCs2 = async (pw: string): Promise<number> => {
        const lc = await TestClient.open(rSrv.ports.loginTcp);
        try {
          const w = PacketWriter.withOpcode(2, 2);
          w.u8(1);
          w.encStr("p46_liveban", ENC_STR_KEY_USER);
          w.encStr(pw, ENC_STR_KEY_PASS);
          w.raw(new Uint8Array(16));
          w.u32(0);
          w.u32(ipv4ToHostU32("127.0.0.1"));
          lc.send(w);
          const sc4 = await lc.waitOpcode(4);
          return sc4.reader.u8();
        } finally {
          lc.close();
        }
      };
      const badStatus = await sendCs2("wrongpw");
      expect(badStatus).not.toBe(0);
      expect(badStatus).not.toBe(4);
      expect(await sendCs2("realpw")).toBe(4);

      p1.chClient.close();
      await Bun.sleep(20);
    } finally {
      rSrv.stop();
    }
  });

  test("63) Phase 47: channel slot-cap guard in syncBattleRoomMaxPlayers, CS 90 AI-close re-tighten, CS 80 practice map maxPlayers, Prometheus TYPE line, truncateCp950, duplicate starterItems, dummy Argon2id missing-user guard, disconnect-safe auth failure/revoke, IPv6 bracket strip & disband-guild/cancel-market CLI", async () => {
    // (1) truncateCp950 never splits multi-byte Big5 characters or UTF-16 surrogate pairs
    expect(truncateCp950("abcdef", 4)).toBe("abcd");
    expect(truncateCp950("爆爆王測試", 4)).toBe("爆爆");
    expect(truncateCp950("爆爆王測試", 5)).toBe("爆爆"); // 3rd char needs 2 bytes (6 > 5)
    expect(encodeCp950(truncateCp950("爆爆王測試", 5)).length).toBeLessThanOrEqual(5);
    expect(truncateCp950("A爆B王", 4)).toBe("A爆B");
    expect(truncateCp950("爆", 1)).toBe("");
    expect(truncateCp950("abc", 0)).toBe("");
    expect(truncateCp950("abc", -3)).toBe("");
    const withSurrogate = truncateCp950("😀爆王", 3);
    expect(encodeCp950(withSurrogate).length).toBeLessThanOrEqual(3);
    expect(withSurrogate.isWellFormed()).toBe(true);
    expect(truncateCp950("爆😀", 2)).toBe("爆");

    // (2) stripIpv6Brackets & duplicate starterItems rejection
    expect(stripIpv6Brackets("[::1]")).toBe("::1");
    expect(stripIpv6Brackets("::1")).toBe("::1");
    expect(stripIpv6Brackets(" 127.0.0.1 ")).toBe("127.0.0.1");
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          starterItems: [
            { itemId: 1001, quantity: 5 },
            { itemId: 1001, quantity: 3 },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/Duplicate itemId 1001 in root\.starterItems/);

    // (3) verifyLogin missing-user timing guard & adminCli disband-guild / cancel-market / --config help
    const db = new GameDatabase(":memory:");
    try {
      expect(await db.verifyLogin("nobody_p47_a", "pw1", false)).toEqual({ ok: false, code: "not_found" });
      expect(await db.verifyLogin("nobody_p47_b", "pw2", false)).toEqual({ ok: false, code: "not_found" });

      const helpOut = await runAdminCommand(db, ["help"]);
      expect(helpOut).toContain("[--config path]");
      expect(helpOut).toContain("disband-guild <guildId>");
      expect(helpOut).toContain("cancel-market <listingId>");

      const a1 = await db.createAccount("p47_gm1", "pw1234", "OwnerP47");
      const a2 = await db.createAccount("p47_gm2", "pw1234", "MemberP47");
      const g = db.createGuild(a1.character.id, "GuildP47", "intro", "notice", "p47")!;
      db.addGuildMemberDirect(g.id, a2.character.id);
      const disOut = await runAdminCommand(db, ["disband-guild", String(g.id)]);
      expect(disOut).toContain(`Disbanded guild #${g.id} (GuildP47)`);
      expect(disOut).toContain("cleared 2 member(s)");
      expect(db.getGuildById(g.id)).toBeNull();
      expect(db.getCharacterById(a1.character.id)!.guild_id).toBe(0);
      expect(db.getCharacterById(a2.character.id)!.guild_id).toBe(0);
      await expect(runAdminCommand(db, ["disband-guild", String(g.id)])).rejects.toThrow(/Guild not found/);
      await expect(runAdminCommand(db, ["disband-guild", "12abc"])).rejects.toThrow(/Usage: disband-guild/);

      const customExp = Date.now() + 86_400_000;
      const item = db.addInventoryItem(a1.character.id, 2001, 4, customExp, "RareTitle");
      const listing = db.createMarketListing(a1.character.id, item.uid, 1234, 1, 9, 3)!;
      expect(listing.id).toBeGreaterThan(0);
      const canOut = await runAdminCommand(db, ["cancel-market", String(listing.id)]);
      expect(canOut).toContain(`Cancelled market listing #${listing.id}`);
      expect(canOut).toContain("item #2001 x4");
      expect(db.getMarketListingById(listing.id)!.status).toBe(3);
      const returned = db.getInventory(a1.character.id).find((r) => r.item_id === 2001 && r.custom_text === "RareTitle");
      expect(returned).toBeDefined();
      expect(returned!.quantity).toBe(4);
      expect(returned!.expire_ms).toBe(customExp);
      await expect(runAdminCommand(db, ["cancel-market", String(listing.id)])).rejects.toThrow(
        /Active market listing not found/,
      );
      await expect(runAdminCommand(db, ["cancel-market", "0"])).rejects.toThrow(/Usage: cancel-market/);
    } finally {
      db.close();
    }

    // (4) Channel slot-cap guard (10P map on 8-slot vs 10-slot channel), CS 90 AI-close re-tighten, CS 80 practice map maxPlayers & Prometheus TYPE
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
        dbPath: ":memory:",
        assetsDir: "..",
        extraMaps: [
          {
            id: 901,
            code: 901,
            themeType: 0,
            name: "TenSlotArena",
            desc: "",
            fileName: "Map/Village10",
            themeFile: "Theme/Village",
            rgbColor: 0xffffff,
            modeFlags: 1,
            minPlayers: 2,
            maxPlayers: 10,
          },
          {
            id: 902,
            code: 902,
            themeType: 0,
            name: "FourSlotArena",
            desc: "",
            fileName: "Map/Desert01",
            themeFile: "Theme/Desert",
            rgbColor: 0xffffff,
            modeFlags: 1,
            minPlayers: 1,
            maxPlayers: 4,
          },
        ],
      }),
    );
    try {
      // Prometheus exposition includes explicit # TYPE for bnb_sessions_by_service
      const prom = srv.world.formatPrometheusMetrics();
      expect(prom).toContain('# TYPE bnb_sessions_by_service gauge\nbnb_sessions_by_service{service="login"}');

      // Defensive createRoom control-char stripping
      const rawRm = srv.world.createRoom({
        channelId: 1,
        channelType: 1,
        kind: "battle",
        title: "Bad\x1bTitle\x00",
        password: "pw\x07\x7f1",
        gameMode: 0,
        roomOption: 0,
        mapId: 1,
      })!;
      expect(rawRm.title).toBe("BadTitle");
      expect(rawRm.password).toBe("pw1");
      srv.world.deleteRoomIfEmpty(rawRm);

      // 10-slot channel DOES expand to 10 for map 901
      const tenRm = srv.world.createRoom({
        channelId: 99,
        channelType: 43,
        kind: "battle",
        title: "TenSlot",
        password: "",
        gameMode: 0,
        roomOption: 0,
        mapId: 1,
      })!;
      expect(tenRm.maxPlayers).toBe(8);
      tenRm.mapId = 901;
      syncBattleRoomMaxPlayers(srv.world, tenRm, true);
      expect(tenRm.maxPlayers).toBe(10);
      expect(tenRm.slots[8]!.state).toBe("open");
      expect(tenRm.slots[9]!.state).toBe("open");
      srv.world.deleteRoomIfEmpty(tenRm);

      const u = await loginAndEnterChannel(srv, "p47_host", "pw1234");
      const cr = PacketWriter.withOpcode(75, 2);
      cr.str("CapTest");
      cr.str("");
      cr.u8(0);
      cr.u8(1);
      cr.u8(0);
      cr.u32(1);
      u.chClient.send(cr);
      const p82 = await u.chClient.waitOpcode(82);
      expect(p82.reader.u8()).toBe(0);
      const rid = p82.reader.u16();
      await u.chClient.waitOpcode(111); // drain initial map ack
      const room = srv.world.getRoom(1, rid)!;
      expect(room.maxPlayers).toBe(8);

      // Normal 8-slot channel switching to 10-player map 901 stays capped at 8 (slots 8..9 stay closed)
      const sm10 = PacketWriter.withOpcode(86, 2);
      sm10.u16(901);
      sm10.u32(901);
      u.chClient.send(sm10);
      await u.chClient.waitOpcode(111);
      expect(room.maxPlayers).toBe(8);
      expect(room.slots[8]!.state).toBe("closed");
      expect(room.slots[9]!.state).toBe("closed");

      // Add AI at slot 5, switch to 4P map 902 -> clamped to 6, then close slot 5 via C->S 90 -> auto-tightens to 4!
      const aiAdd = PacketWriter.withOpcode(89, 2);
      aiAdd.u8(0);
      aiAdd.u8(5);
      aiAdd.u8(2);
      aiAdd.u8(0x21);
      u.chClient.send(aiAdd);
      await u.chClient.waitOpcode(106);
      expect(room.slots[5]!.state).toBe("ai");

      const sm4 = PacketWriter.withOpcode(86, 2);
      sm4.u16(902);
      sm4.u32(902);
      u.chClient.send(sm4);
      await u.chClient.waitOpcode(111);
      expect(room.maxPlayers).toBe(6);

      const closeSlot5 = PacketWriter.withOpcode(90, 2);
      closeSlot5.u8((5 << 4) | 1);
      u.chClient.send(closeSlot5);
      await u.chClient.waitOpcode(109);
      expect(room.slots[5]!.state).toBe("closed");
      expect(room.slots[5]!.ready).toBe(false);
      expect(room.maxPlayers).toBe(4);
      expect(room.slots[4]!.state).toBe("closed");

      // C->S 80 practice room adopts map 902 maxPlayers = 4, and CS 86 to 901 clamps to 8 on 8-slot channel
      const pr = PacketWriter.withOpcode(80, 2);
      pr.u8(1);
      pr.u8(0);
      pr.u32(902);
      u.chClient.send(pr);
      const p90 = await u.chClient.waitOpcode(90);
      expect(p90.reader.u8()).toBe(0);
      const prid = p90.reader.u16();
      await u.chClient.waitOpcode(111); // drain initial map ack
      const pRoom = srv.world.getRoom(1, prid)!;
      expect(pRoom.kind).toBe("practice");
      expect(pRoom.maxPlayers).toBe(4);

      const pSm10 = PacketWriter.withOpcode(86, 2);
      pSm10.u16(901);
      pSm10.u32(901);
      u.chClient.send(pSm10);
      await u.chClient.waitOpcode(111);
      expect(pRoom.maxPlayers).toBe(8);

      // (5) Disconnect-mid-Argon2id still records login failure against client IP
      await srv.db.createAccount("p47_race", "correctpw", "RaceP47");
      srv.world.loginFailuresByIp.clear();
      const lc = await TestClient.open(srv.ports.loginTcp);
      const badLogin = PacketWriter.withOpcode(2, 2);
      badLogin.u8(1);
      badLogin.encStr("p47_race", ENC_STR_KEY_USER);
      badLogin.encStr("wrongpw", ENC_STR_KEY_PASS);
      badLogin.raw(new Uint8Array(16));
      badLogin.u32(0);
      badLogin.u32(ipv4ToHostU32("127.0.0.1"));
      lc.send(badLogin);
      await Bun.sleep(1);
      lc.close();
      await Bun.sleep(80);
      expect((srv.world.loginFailuresByIp.get("127.0.0.1") ?? []).length).toBeGreaterThanOrEqual(1);

      u.chClient.close();
      await Bun.sleep(20);
    } finally {
      srv.stop();
    }

    // (6) Optional live IPv6 ::1 dual-stack smokeProbe check (only when OS loopback supports ::1)
    let v6Srv: RunningServer | null = null;
    try {
      v6Srv = await startBnbServer(
        loadConfig({
          bindHost: "::1",
          publicIp: "127.0.0.1",
          loginPort: 0,
          loginUdpPort: 0,
          channelPort: 0,
          shopPort: 0,
          squarePort: 0,
          udpRelayPort: 0,
          metricsHost: "::1",
          metricsPort: 0,
          dbPath: ":memory:",
          assetsDir: "..",
        }),
      );
    } catch {
      v6Srv = null;
    }
    if (v6Srv) {
      try {
        const rep = await runSmokeProbe({
          host: "::1",
          loginPort: v6Srv.ports.loginTcp,
          loginUdpPort: v6Srv.ports.loginUdp,
          channelPort: v6Srv.ports.channelTcp,
          shopPort: v6Srv.ports.shopTcp,
          squarePort: v6Srv.ports.squareTcp,
          metricsHost: "::1",
          metricsPort: v6Srv.ports.metricsHttp,
          timeoutMs: 3000,
        });
        expect(rep.ok).toBe(true);
        expect(rep.checks.length).toBe(7);
      } finally {
        v6Srv.stop();
      }
    }
  });

  test("64) Phase 48: startup EADDRINUSE cleanup, idempotent stop, 2P market cancel precedence, ZIP overrun guard, cross-service guild invite & CLI strictness", async () => {
    // (1) startBnbServer cleans up already-bound TCP/UDP sockets & DB if a later listener fails (EADDRINUSE),
    //     and stop() is safely idempotent when called multiple times.
    const blocker = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        data() {},
      },
    });
    const probeFree = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        data() {},
      },
    });
    const reservedLoginPort = probeFree.port;
    probeFree.stop(true);
    try {
      let failed = false;
      try {
        await startBnbServer(
          loadConfig({
            bindHost: "127.0.0.1",
            publicIp: "127.0.0.1",
            loginPort: reservedLoginPort,
            loginUdpPort: 0,
            channelPort: blocker.port, // guaranteed EADDRINUSE after loginTcp binds!
            shopPort: 0,
            squarePort: 0,
            udpRelayPort: 0,
            metricsPort: -1,
            dbPath: ":memory:",
            assetsDir: "..",
          }),
        );
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);
      // Verify loginTcp was immediately released and can be rebound without EADDRINUSE
      const rebind = Bun.listen({
        hostname: "127.0.0.1",
        port: reservedLoginPort,
        socket: {
          data() {},
        },
      });
      expect(rebind.port).toBe(reservedLoginPort);
      rebind.stop(true);
    } finally {
      blocker.stop(true);
    }

    // Idempotent double stop()
    const ephemeralSrv = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
      }),
    );
    ephemeralSrv.stop();
    expect(() => ephemeralSrv.stop()).not.toThrow();

    // (2) 2P C->S 330 market cancel checks exact listing.id across ALL local players before falling back to item_id
    const mktSrv = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
        autoRegister: true,
        argon2MemoryKb: 1024,
        argon2TimeCost: 1,
      }),
    );
    try {
      const p1 = await mktSrv.db.createAccount("p48mkt1", "pass1234", "P48Mkt1");
      const p2 = await mktSrv.db.createAccount("p48mkt2", "pass1234", "P48Mkt2");
      // Force p2's listing primary key id to equal p1's item_id to trigger the exact collision
      const inv2 = mktSrv.db.addInventoryItem(p2.character.id, 3001, 1, 0, "");
      const l2 = mktSrv.db.createMarketListing(p2.character.id, inv2.uid, 1, 0, 500, 7)!;
      expect(l2).not.toBeNull();
      const collisionId = l2.id;
      const inv1 = mktSrv.db.addInventoryItem(p1.character.id, collisionId, 1, 0, "");
      const l1 = mktSrv.db.createMarketListing(p1.character.id, inv1.uid, 1, 0, 500, 7)!;
      expect(l1).not.toBeNull();
      expect(l1.item_id).toBe(l2.id);

      // Register 1P + 2P auth tokens and open a 2P shop/market session via C->S 6 Variant C
      const tok1 = mktSrv.world.issueAuthToken({
        accountId: p1.account.id,
        charId: p1.character.id,
        username: p1.account.username,
        nickname: p1.character.nickname,
        targetChannelId: 1,
        targetChannelType: 2,
      });
      const tok2 = mktSrv.world.issueAuthToken({
        accountId: p2.account.id,
        charId: p2.character.id,
        username: p2.account.username,
        nickname: p2.character.nickname,
        targetChannelId: 1,
        targetChannelType: 2,
      });
      const shopCli = await TestClient.open(mktSrv.ports.shopTcp);
      try {
        const auth = PacketWriter.withOpcode(6, 2);
        auth.u8(2);
        auth.str(p1.account.username);
        auth.u32(tok1.authKey);
        auth.u32(0);
        auth.str(p2.account.username);
        auth.u32(tok2.authKey);
        auth.u32(0);
        auth.u8(0);
        auth.u32(0);
        auth.u32(0);
        shopCli.send(auth);
        await shopCli.waitOpcode(78);

        // Cancel `collisionId` (= p2's listing.id AND p1's item_id): MUST cancel p2's listing, NOT p1's!
        const cancel = PacketWriter.withOpcode(330, 2);
        cancel.u32(collisionId);
        shopCli.send(cancel);
        const sc285 = await shopCli.waitOpcode(285);
        expect(sc285.reader.u16()).toBe(0); // ok
        expect(sc285.reader.u32()).toBe(3001); // 2P's item_id

        expect(mktSrv.db.getMarketListingById(l2.id)!.status).toBe(3); // 2P exact listing cancelled (status=3)
        expect(mktSrv.db.getMarketListingById(l1.id)!.status).toBe(0); // 1P item_id collision untouched!

        // Now repeat cancel with `collisionId`: exact PK is no longer active, so legacy item_id fallback cancels 1P's listing
        const cancel2 = PacketWriter.withOpcode(330, 2);
        cancel2.u32(collisionId);
        shopCli.send(cancel2);
        const sc285b = await shopCli.waitOpcode(285);
        expect(sc285b.reader.u16()).toBe(0);
        expect(sc285b.reader.u32()).toBe(collisionId);
        expect(mktSrv.db.getMarketListingById(l1.id)!.status).toBe(3);
      } finally {
        shopCli.close();
      }

      // (3) Cross-service pendingGuildInvite reply & disconnect cleanup when inviter is on shop socket
      const invMaster = await mktSrv.db.createAccount("p48gm", "pass1234", "P48GM");
      const invTarget = await mktSrv.db.createAccount("p48tgt", "pass1234", "P48Tgt");
      mktSrv.db.createGuild(invMaster.character.id, "P48Guild", "", "", "");
      const tgtTok = mktSrv.world.issueAuthToken({
        accountId: invTarget.account.id,
        charId: invTarget.character.id,
        username: invTarget.account.username,
        nickname: invTarget.character.nickname,
        targetChannelId: 1,
        targetChannelType: 0,
      });
      const gmTok = mktSrv.world.issueAuthToken({
        accountId: invMaster.account.id,
        charId: invMaster.character.id,
        username: invMaster.account.username,
        nickname: invMaster.character.nickname,
        targetChannelId: 1,
        targetChannelType: 0,
      });
      const tgtCli = await TestClient.open(mktSrv.ports.channelTcp);
      const gmShopCli = await TestClient.open(mktSrv.ports.shopTcp);
      try {
        const aT = PacketWriter.withOpcode(6, 2);
        aT.u8(1);
        aT.str(invTarget.account.username);
        aT.u32(tgtTok.authKey);
        aT.u32(0);
        aT.u8(0);
        aT.u32(0);
        aT.u32(0);
        tgtCli.send(aT);
        await tgtCli.waitOpcode(78);

        const aG = PacketWriter.withOpcode(6, 2);
        aG.u8(1);
        aG.str(invMaster.account.username);
        aG.u32(gmTok.authKey);
        aG.u32(0);
        aG.u8(0);
        aG.u32(0);
        aG.u32(0);
        gmShopCli.send(aG);
        await gmShopCli.waitOpcode(78);

        // Send C->S 354 guild invite from shop socket -> target declines via C->S 357 -> shop inviter receives S->C 315!
        const invPkt1 = PacketWriter.withOpcode(354, 2);
        invPkt1.str("P48Tgt");
        gmShopCli.send(invPkt1);
        await tgtCli.waitOpcode(311);
        const decPkt = PacketWriter.withOpcode(357, 2);
        decPkt.u8(1);
        decPkt.str("P48Tgt");
        decPkt.str("P48GM");
        tgtCli.send(decPkt);
        const sc315 = await gmShopCli.waitOpcode(315);
        expect(sc315.reader.u8()).toBe(1);
        expect(sc315.reader.str()).toBe("P48Tgt");

        // Re-invite from shop socket and disconnect inviter -> target's pendingGuildInvite must be cleared
        const invPkt2 = PacketWriter.withOpcode(354, 2);
        invPkt2.str("P48Tgt");
        gmShopCli.send(invPkt2);
        await tgtCli.waitOpcode(311);

        const tgtSess = mktSrv.world.findOnlineOnService(invTarget.character.id, "channel");
        expect(tgtSess?.pendingGuildInvite?.fromCharId).toBe(invMaster.character.id);

        gmShopCli.close();
        for (let i = 0; i < 30 && tgtSess?.pendingGuildInvite !== null; i++) {
          await Bun.sleep(10);
        }
        expect(tgtSess?.pendingGuildInvite).toBeNull();
      } finally {
        tgtCli.close();
        gmShopCli.close();
      }
    } finally {
      mktSrv.stop();
    }

    // (4) smokeProbe CLI parser: empty env vars fall back to defaults, loginUdpPort defaults to loginPort + 1, strict digits
    const emptyEnv = parseSmokeCliArgs(["--login-port", "4000"], {
      BNB_LOGIN_PORT: "",
      BNB_LOGIN_UDP_PORT: "   ",
      BNB_CHANNEL_PORT: "",
      BNB_SHOP_PORT: "",
      BNB_SQUARE_PORT: "",
      BNB_METRICS_HOST: "",
      BNB_METRICS_PORT: "",
      BNB_METRICS_TOKEN: " ",
    });
    expect(emptyEnv.options.loginPort).toBe(4000);
    expect(emptyEnv.options.loginUdpPort).toBe(4001);
    expect(emptyEnv.options.channelPort).toBe(3840);
    expect(emptyEnv.options.metricsHost).toBeUndefined();
    expect(emptyEnv.options.metricsPort).toBeUndefined();
    expect(emptyEnv.options.metricsToken).toBeUndefined();
    const overrideUdp = parseSmokeCliArgs(["--login-port", "4000", "--login-udp-port", "4999"], {});
    expect(overrideUdp.options.loginUdpPort).toBe(4999);
    expect(() => parseSmokeCliArgs(["--login-port", "1e3"], {})).toThrow(/Invalid port/);
    expect(() => parseSmokeCliArgs(["--login-port", "0x100"], {})).toThrow(/Invalid port/);
    expect(() => parseSmokeCliArgs(["--timeout-ms", "1e3"], {})).toThrow(/Invalid --timeout-ms/);

    // (5) makeMultisvr CLI rejects mixing --entry with --host/--port/--group and >256 entries
    expect(() =>
      parseMakeMultisvrArgs(["--entry", "10.0.0.1:3838:0", "--host", "10.0.0.2", "--out", "x.ssd"]),
    ).toThrow(/Cannot combine --entry/);
    expect(() =>
      parseMakeMultisvrArgs(["--entry", "10.0.0.1:3838:0", "--port", "3840", "--out", "x.ssd"]),
    ).toThrow(/Cannot combine --entry/);
    const tooMany: string[] = [];
    for (let i = 0; i < 257; i++) tooMany.push("--entry", "127.0.0.1:3838:0");
    expect(() => parseMakeMultisvrArgs(tooMany)).toThrow(/Too many --entry/);

    // (6) packArchive ZIP slice readers reject deflate streams exceeding declared uncompressedSize (zip-bomb guard)
    const { deflateRawSync } = await import("node:zlib");
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const rawPayload = Buffer.alloc(64, 0x41);
    const deflated = deflateRawSync(rawPayload);
    const nameBuf = Buffer.from("bomb.bin", "utf8");
    const declaredUncompressed = 16; // forged smaller than actual 64 B deflate stream!
    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8); // deflate
    lfh.writeUInt32LE(deflated.length, 18);
    lfh.writeUInt32LE(declaredUncompressed, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lfh, 30);
    const cdOffset = lfh.length + deflated.length;
    const cdh = Buffer.alloc(46 + nameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(8, 10); // deflate
    cdh.writeUInt32LE(deflated.length, 20);
    cdh.writeUInt32LE(declaredUncompressed, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(0, 42);
    nameBuf.copy(cdh, 46);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdh.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    const tmpDir = mkdtempSync(join(tmpdir(), "bnb-p48-zip-"));
    try {
      const zipFile = join(tmpDir, "forged.zip");
      writeFileSync(zipFile, Buffer.concat([lfh, deflated, cdh, eocd]));
      await expect(readZipMemberSlice(zipFile, "bomb.bin", 0, 8)).rejects.toThrow(
        /exceeds declared uncompressedSize/,
      );
      await expect(
        readZipMemberSlices(zipFile, "bomb.bin", [{ offset: 0, length: 8 }]),
      ).rejects.toThrow(/exceeds declared uncompressedSize/);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("65) Phase 49: UDP relay bind-fail/idempotent close, quest C->S 43 whitelist, /notice & SC 73 login isolation, cross-service couple lifecycle, QMark MAX_U32 delta & SmartStream flag/inflate cap", async () => {
    // (1) startUdpRelay: failed bind (EADDRINUSE) leaves no leaked timer, and close() is idempotent
    const r1 = await startUdpRelay("127.0.0.1", 0);
    try {
      await expect(startUdpRelay("127.0.0.1", r1.port)).rejects.toThrow();
    } finally {
      r1.close();
      expect(() => r1.close()).not.toThrow();
    }

    // (2) decodeSmartStream: invalid compression flag rejected + tight maxOutputLength bound
    const badFlag = new Uint8Array([0x18, 0x02, 0x00, 0x00, 0x00, 0x02, 0x41]);
    expect(() => decodeSmartStream(badFlag)).toThrow(/invalid compression flag: 2/);
    const { deflateSync } = await import("node:zlib");
    const bigRaw = Buffer.alloc(2048, 0x5a);
    const zBig = deflateSync(bigRaw, { level: 9 });
    const forgedSs = new Uint8Array(10 + zBig.length);
    const fdv = new DataView(forgedSs.buffer);
    forgedSs[0] = 0x18;
    fdv.setUint32(1, zBig.length + 5, true);
    forgedSs[5] = 1; // compressed
    fdv.setUint32(6, 16, true); // forged expectedRawLen << 2048
    forgedSs.set(zBig, 10);
    expect(() => decodeSmartStream(forgedSs)).toThrow();

    // (3) Live server checks: C->S 43 quest whitelist, /notice excludes login TCP, SC 73 excludes login TCP,
    //     cross-service couple lifecycle (shop <-> channel), and QMark MAX_U32 saturation / delta reporting
    const srv49 = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
        argon2MemoryKb: 1024,
        argon2TimeCost: 1,
        enableOpenGmCommands: true,
        economy: { qmarkLucciReward: 500, coupleRingFee: 0 },
        rateLimits: { qmarkCooldownMs: 0, maxDailyQmarkClaims: 3 },
      }),
    );
    try {
      const a = await srv49.db.createAccount("p49alice", "pass1234", "P49Alice");
      const b = await srv49.db.createAccount("p49bob", "pass1234", "P49Bob");
      const c = await srv49.db.createAccount("p49login", "pass1234", "P49Login");

      const authC6 = (cli: TestClient, username: string, authKey: number): void => {
        const w = PacketWriter.withOpcode(6, 2);
        w.u8(1);
        w.str(username);
        w.u32(authKey);
        w.u32(0);
        w.u8(0);
        w.u32(0);
        w.u32(0);
        cli.send(w);
      };

      const tokA = srv49.world.issueAuthToken({
        accountId: a.account.id,
        charId: a.character.id,
        username: a.account.username,
        nickname: a.character.nickname,
        targetChannelId: 1,
        targetChannelType: 0,
      });
      const tokB = srv49.world.issueAuthToken({
        accountId: b.account.id,
        charId: b.character.id,
        username: b.account.username,
        nickname: b.character.nickname,
        targetChannelId: 1,
        targetChannelType: 0,
      });

      // Connect c ONLY on Login TCP (pre-channel)
      const loginOnlyCli = await TestClient.open(srv49.ports.loginTcp);
      const aShopCli = await TestClient.open(srv49.ports.shopTcp);
      const bChCli = await TestClient.open(srv49.ports.channelTcp);
      let bChCli2: TestClient | null = null;
      let aShopCli2: TestClient | null = null;
      try {
        const lcAuth = PacketWriter.withOpcode(2, 2);
        lcAuth.u8(1);
        lcAuth.encStr("p49login", ENC_STR_KEY_USER);
        lcAuth.encStr("pass1234", ENC_STR_KEY_PASS);
        lcAuth.raw(new Uint8Array(16));
        lcAuth.u32(0);
        lcAuth.u32(ipv4ToHostU32("127.0.0.1"));
        loginOnlyCli.send(lcAuth);
        await loginOnlyCli.waitOpcode(4);
        await loginOnlyCli.waitOpcode(10);
        await loginOnlyCli.waitOpcode(12);

        authC6(aShopCli, a.account.username, tokA.authKey);
        await aShopCli.waitOpcode(78);
        authC6(bChCli, b.account.username, tokB.authKey);
        await bChCli.waitOpcode(78);

        // (3a) C->S 66 user info & findOnlineGameplay treat login-only user as offline
        expect(srv49.world.findOnlineGameplay(c.character.id)).toBeUndefined();
        expect(srv49.world.findOnlineGameplay(a.character.id)?.service).toBe("shop");
        const q66 = PacketWriter.withOpcode(66, 2);
        q66.str("P49Login");
        q66.u8(0);
        q66.u8(0);
        bChCli.send(q66);
        const sc73 = await bChCli.waitOpcode(73);
        expect(sc73.reader.u32()).toBe(1); // found
        expect(sc73.reader.u32()).toBe(0); // isSelf
        expect(sc73.reader.str()).toBe("P49Login");
        sc73.reader.u8(); // gender
        sc73.reader.str(); // custom_title
        sc73.reader.str(); // ""
        sc73.reader.u8(); // 0
        sc73.reader.u32(); // exp
        sc73.reader.u32(); // wins
        sc73.reader.u32(); // losses
        sc73.reader.u32(); // level
        sc73.reader.u32(); // draws
        sc73.reader.u32(); // kills
        expect(sc73.reader.u8()).toBe(0); // online === false on login-only socket!

        // (3b) /notice reaches channel & shop sockets, NOT login TCP socket
        const notice = PacketWriter.withOpcode(364, 2);
        notice.str("/notice");
        notice.str("HelloWorld");
        bChCli.send(notice);
        const sc21Ch = await bChCli.waitOpcode(21);
        expect(sc21Ch.reader.u8()).toBe(0);
        expect(sc21Ch.reader.str()).toContain("HelloWorld");
        const sc21Shop = await aShopCli.waitOpcode(21);
        expect(sc21Shop.reader.u8()).toBe(0);
        // Send ping on login socket and verify no S->C 21 arrived before S->C 18
        const ping = PacketWriter.withOpcode(13, 2);
        ping.u32(4949);
        loginOnlyCli.send(ping);
        const pLogin = await loginOnlyCli.nextPacket();
        expect(pLogin.opcode).toBe(18);

        // (3c) C->S 43 quest advance rejects persisting unwhitelisted quest IDs (still sends S->C 248)
        const badQuest = PacketWriter.withOpcode(43, 2);
        badQuest.u8(0);
        badQuest.u32(999_999);
        badQuest.u32(1);
        bChCli.send(badQuest);
        const qAckBad = await bChCli.waitOpcode(248);
        qAckBad.reader.u8();
        expect(qAckBad.reader.u32()).toBe(999_999);
        expect(srv49.db.getQuest(b.character.id, 999_999)).toBeNull();

        const validQuestId = [...srv49.world.questMap.keys()][0]!;
        const goodQuest = PacketWriter.withOpcode(43, 2);
        goodQuest.u8(0);
        goodQuest.u32(validQuestId);
        goodQuest.u32(2);
        bChCli.send(goodQuest);
        await bChCli.waitOpcode(248);
        expect(srv49.db.getQuest(b.character.id, validQuestId)?.step).toBe(2);

        // (3d) Cross-service couple proposal (Alice on shop -> Bob on channel):
        //      - Target disconnect delivers S->C 252(15) to Alice on shop
        const prop1 = PacketWriter.withOpcode(307, 2);
        prop1.u8(0);
        prop1.str("P49Bob");
        prop1.str("hi");
        prop1.u8(1);
        aShopCli.send(prop1);
        await aShopCli.waitOpcode(253);
        await bChCli.waitOpcode(251);
        bChCli.close();
        const sc252Disc = await aShopCli.waitOpcode(252);
        expect(sc252Disc.reader.u8()).toBe(0);
        expect(sc252Disc.reader.u8()).toBe(15); // target disconnected

        //      - Reconnect Bob; Alice proposes from shop then disconnects -> Bob's pendingProposals cleared
        bChCli2 = await TestClient.open(srv49.ports.channelTcp);
        authC6(bChCli2, b.account.username, tokB.authKey);
        await bChCli2.waitOpcode(78);
        const prop2 = PacketWriter.withOpcode(307, 2);
        prop2.u8(0);
        prop2.str("P49Bob");
        prop2.str("hi2");
        prop2.u8(1);
        aShopCli.send(prop2);
        await bChCli2.waitOpcode(251);
        const bobSess = srv49.world.findOnlineOnService(b.character.id, "channel")!;
        expect(bobSess.pendingProposals.size).toBe(1);
        aShopCli.close();
        for (let i = 0; i < 30 && bobSess.pendingProposals.size > 0; i++) await Bun.sleep(10);
        expect(bobSess.pendingProposals.size).toBe(0);

        //      - Reconnect Alice on shop; propose -> Bob accepts via C->S 308 -> Alice receives S->C 252(13)!
        aShopCli2 = await TestClient.open(srv49.ports.shopTcp);
        authC6(aShopCli2, a.account.username, tokA.authKey);
        await aShopCli2.waitOpcode(78);
        const prop3 = PacketWriter.withOpcode(307, 2);
        prop3.u8(0);
        prop3.str("P49Bob");
        prop3.str("marry");
        prop3.u8(2);
        aShopCli2.send(prop3);
        await bChCli2.waitOpcode(251);
        const accept = PacketWriter.withOpcode(308, 2);
        accept.u8(0);
        accept.u8(1);
        bChCli2.send(accept);
        const sc252Shop = await aShopCli2.waitOpcode(252);
        expect(sc252Shop.reader.u8()).toBe(0);
        expect(sc252Shop.reader.u8()).toBe(13); // married!

        //      - Bob breaks couple -> Alice on shop receives live S->C 254!
        const brk = PacketWriter.withOpcode(309, 2);
        brk.u8(0);
        bChCli2.send(brk);
        await aShopCli2.waitOpcode(254);

        // (3e) QMark C->S 288 near/at MAX_U32: no quota burned at MAX_U32, exact delta reported when clamped
        srv49.db.db.query("UPDATE characters SET lucci = ? WHERE id = ?").run(MAX_U32, b.character.id);
        srv49.world.syncCharacterCache(b.character.id);
        bChCli2.send(PacketWriter.withOpcode(288, 2));
        const qmFull = await bChCli2.waitOpcode(214);
        expect(qmFull.reader.u32()).toBe(0); // no-op when already at MAX_U32
        const usedAtFull = srv49.db.db
          .query("SELECT count FROM qmark_daily WHERE char_id = ?")
          .get(b.character.id) as { count: number } | null;
        expect(usedAtFull).toBeNull(); // daily quota was NOT burned!

        srv49.db.db.query("UPDATE characters SET lucci = ? WHERE id = ?").run(MAX_U32 - 100, b.character.id);
        srv49.world.syncCharacterCache(b.character.id);
        bChCli2.send(PacketWriter.withOpcode(288, 2));
        const qmClamp = await bChCli2.waitOpcode(214);
        expect(qmClamp.reader.u32()).toBe(2); // rewardKind=Lucci
        expect(qmClamp.reader.u32()).toBe(100); // exact credited delta (not 500!)
        expect(srv49.db.getCharacterById(b.character.id)!.lucci).toBe(MAX_U32);
      } finally {
        loginOnlyCli.close();
        aShopCli.close();
        bChCli.close();
        bChCli2?.close();
        aShopCli2?.close();
      }
    } finally {
      srv49.stop();
    }
  });

  test("66) Phase 50: private Square PK room ACL (C->S 76/77/390), deleteRoom reservation cleanup, couple proposal supersede notify & safe logger", async () => {
    // (1) createLogger safely handles bigint, Error, circular references & escapes newlines in text mode
    const captured: string[] = [];
    const origLog = console.log;
    console.log = (...args: unknown[]) => {
      captured.push(args.map(String).join(" "));
    };
    try {
      const circ: Record<string, unknown> = { ok: true };
      circ.self = circ;
      const jsonLog = createLogger({ format: "json", verbose: true });
      expect(() =>
        jsonLog.info("test.event", { big: 12345678901234567890n, err: new Error("boom"), circ }),
      ).not.toThrow();
      const parsed = JSON.parse(captured[0]!) as { big: string; err: { message: string }; circ: { self: string } };
      expect(parsed.big).toBe("12345678901234567890");
      expect(parsed.err.message).toBe("boom");
      expect(parsed.circ.self).toBe("[Circular]");

      const txtLog = createLogger({ format: "text", verbose: false });
      txtLog.info("line\ninject", { msg: "hello\r\nfake=1", big: 42n });
      expect(captured[1]).not.toContain("\n");
      expect(captured[1]).not.toContain("\r");
      expect(captured[1]).toContain("big=42");
    } finally {
      console.log = origLog;
    }

    // (2) Live server: private Square PK room ACL enforced across C->S 76 (same-channel), C->S 77 (QuickJoin)
    //     and C->S 390 (Square shortcut), plus reservation cleanup on deleteRoomIfEmpty & superseded couple proposal
    const srv50 = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
        argon2MemoryKb: 1024,
        argon2TimeCost: 1,
      }),
    );
    try {
      const alice = await srv50.db.createAccount("p50alice", "pass1234", "P50Alice");
      const bob = await srv50.db.createAccount("p50bob", "pass1234", "P50Bob");
      const eve = await srv50.db.createAccount("p50eve", "pass1234", "P50Eve");

      const issue = (u: typeof alice) =>
        srv50.world.issueAuthToken({
          accountId: u.account.id,
          charId: u.character.id,
          username: u.account.username,
          nickname: u.character.nickname,
          targetChannelId: 1,
          targetChannelType: 0,
        });
      const tokA = issue(alice);
      const tokB = issue(bob);
      const tokE = issue(eve);

      const sendC6 = (cli: TestClient, username: string, authKey: number) => {
        const w = PacketWriter.withOpcode(6, 2);
        w.u8(1);
        w.str(username);
        w.u32(authKey);
        w.u32(0);
        w.u8(0);
        w.u32(0);
        w.u32(0);
        cli.send(w);
      };

      const sqA = await TestClient.open(srv50.ports.squareTcp);
      const sqB = await TestClient.open(srv50.ports.squareTcp);
      const sqE = await TestClient.open(srv50.ports.squareTcp);
      const chE = await TestClient.open(srv50.ports.channelTcp);
      const chA = await TestClient.open(srv50.ports.channelTcp);
      const chB = await TestClient.open(srv50.ports.channelTcp);
      try {
        sendC6(sqA, alice.account.username, tokA.authKey);
        await sqA.waitOpcode(327);
        sendC6(sqB, bob.account.username, tokB.authKey);
        await sqB.waitOpcode(327);
        sendC6(sqE, eve.account.username, tokE.authKey);
        await sqE.waitOpcode(327);

        sendC6(chE, eve.account.username, tokE.authKey);
        await chE.waitOpcode(78);
        sendC6(chA, alice.account.username, tokA.authKey);
        await chA.waitOpcode(78);
        sendC6(chB, bob.account.username, tokB.authKey);
        await chB.waitOpcode(78);

        const slotA = [...srv50.world.squarePlayers.values()].find((s) => s.charId === alice.character.id)!.slotIdx;
        const slotB = [...srv50.world.squarePlayers.values()].find((s) => s.charId === bob.character.id)!.slotIdx;

        // Alice challenges Bob -> Bob accepts -> private PK room created on channel 1
        const chal = PacketWriter.withOpcode(379, 2);
        chal.u16(slotA);
        chal.u16(slotB);
        sqA.send(chal);
        await sqB.waitOpcode(350);

        const accPk = PacketWriter.withOpcode(380, 2);
        accPk.u16(slotB);
        accPk.u16(slotA);
        accPk.u8(0); // accept
        sqB.send(accPk);
        const goA = await sqA.waitOpcode(352);
        const pkRoomId = goA.reader.u16();
        const pkRoomKey = goA.reader.u32();
        const pkResKey = `${pkRoomId}:${pkRoomKey}`;
        expect(srv50.world.squareReservedRooms.get(pkResKey)?.allowedCharIds.size).toBe(2);

        // (2a) Eve on SAME channel CANNOT hijack private PK room via direct C->S 76 join
        const joinEve = PacketWriter.withOpcode(76, 2);
        joinEve.u16(pkRoomId);
        joinEve.u32(pkRoomKey);
        joinEve.str("");
        joinEve.u8(1);
        joinEve.u8(0);
        chE.send(joinEve);
        const sc83Eve = await chE.waitOpcode(83);
        expect(sc83Eve.reader.u8()).toBe(2); // CantJoinRoom

        // (2b) Eve on SAME channel CANNOT land in private PK room via C->S 77 QuickJoin
        const qj = PacketWriter.withOpcode(77, 2);
        qj.u8(1);
        qj.u8(0);
        qj.u8(0xff);
        chE.send(qj);
        const sc84Eve = await chE.waitOpcode(84);
        expect(sc84Eve.reader.u8()).toBe(2); // CantFindEmptyRoom

        // (2c) Eve in Square sending C->S 390 MUST NOT match or overwrite Alice/Bob's private PK room ACL!
        sqE.send(PacketWriter.withOpcode(390, 2));
        const goEve = await sqE.waitOpcode(352);
        const eveRoomId = goEve.reader.u16();
        const eveRoomKey = goEve.reader.u32();
        expect(eveRoomId).not.toBe(pkRoomId);
        expect(srv50.world.squareReservedRooms.get(pkResKey)?.allowedCharIds.size).toBe(2);
        expect(srv50.world.squareReservedRooms.get(pkResKey)?.allowedCharIds.has(alice.character.id)).toBe(true);

        // Clean up Eve's created room -> deleteRoomIfEmpty removes its squareReservedRooms entry immediately
        const eveRoom = srv50.world.getRoom(1, eveRoomId)!;
        expect(srv50.world.squareReservedRooms.has(`${eveRoomId}:${eveRoomKey}`)).toBe(true);
        expect(srv50.world.deleteRoomIfEmpty(eveRoom)).toBe(true);
        expect(srv50.world.squareReservedRooms.has(`${eveRoomId}:${eveRoomKey}`)).toBe(false);

        // (2d) Allowed participant (Alice) using C->S 390 keeps private PK room ACL intact (never wiped to empty Set)
        sqA.send(PacketWriter.withOpcode(390, 2));
        const goA2 = await sqA.waitOpcode(352);
        expect(goA2.reader.u16()).toBe(pkRoomId);
        expect(srv50.world.squareReservedRooms.get(pkResKey)?.allowedCharIds.size).toBe(2);

        // (2e) Allowed participant (Alice) joins private PK room cleanly via C->S 76
        const joinA = PacketWriter.withOpcode(76, 2);
        joinA.u16(pkRoomId);
        joinA.u32(pkRoomKey);
        joinA.str("");
        joinA.u8(1);
        joinA.u8(0);
        chA.send(joinA);
        const sc83A = await chA.waitOpcode(83);
        expect(sc83A.reader.u8()).toBe(0); // success!

        // (2f) Reaping/leaving room removes its squareReservedRooms entry immediately
        chA.send(PacketWriter.withOpcode(78, 2)); // leave room (C->S 78)
        for (let i = 0; i < 30 && srv50.world.getRoom(1, pkRoomId); i++) await Bun.sleep(10);
        expect(srv50.world.getRoom(1, pkRoomId)).toBeUndefined();
        expect(srv50.world.squareReservedRooms.has(pkResKey)).toBe(false);

        // (3) Couple proposal overwrite: close Square sockets first (Square users cannot receive proposals),
        //     then Alice proposes to Bob, and Eve also proposes to Bob -> Alice MUST receive S->C 252(15)!
        sqA.close();
        sqB.close();
        sqE.close();
        for (let i = 0; i < 30 && srv50.world.squarePlayers.size > 0; i++) await Bun.sleep(10);

        const pA = PacketWriter.withOpcode(307, 2);
        pA.u8(0);
        pA.str("P50Bob");
        pA.str("first");
        pA.u8(1);
        chA.send(pA);
        await chA.waitOpcode(253);
        await chB.waitOpcode(251);

        const pE = PacketWriter.withOpcode(307, 2);
        pE.u8(0);
        pE.str("P50Bob");
        pE.str("second");
        pE.u8(1);
        chE.send(pE);
        await chE.waitOpcode(253);
        await chB.waitOpcode(251);

        const sc252Superseded = await chA.waitOpcode(252);
        expect(sc252Superseded.reader.u8()).toBe(0);
        expect(sc252Superseded.reader.u8()).toBe(15); // superseded/cancelled
        expect(sc252Superseded.reader.str()).toBe("P50Bob");
      } finally {
        sqA.close();
        sqB.close();
        sqE.close();
        chE.close();
        chA.close();
        chB.close();
      }
    } finally {
      srv50.stop();
    }
  });

  test("67) Phase 51: CS 81 PK ACL, Square CS 76 ghost cleanup, same-room & cross-channel CS 76/77/81, CS 93 strictMap, guild chat login isolation, CS 4 token rename & cache sync", async () => {
    const srv51 = await startBnbServer(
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
        dbPath: ":memory:",
        assetsDir: "..",
        strictMapValidation: true,
        argon2MemoryKb: 1024,
        argon2TimeCost: 1,
      }),
    );
    try {
      const alice = await srv51.db.createAccount("p51alice", "pass1234", "P51Alice");
      const bob = await srv51.db.createAccount("p51bob", "pass1234", "P51Bob");
      const eve = await srv51.db.createAccount("p51eve", "pass1234", "P51Eve");

      const guild = srv51.db.createGuild(bob.character.id, "P51Guild", "intro", "notice", "P51")!;
      srv51.db.addGuildMemberDirect(guild.id, eve.character.id);
      const renameCardId = srv51.world.getShopItemIdsByRole("rename_card")[0]!;
      srv51.db.addInventoryItem(eve.character.id, renameCardId, 1, 0);

      const tokA = srv51.world.issueAuthToken({
        accountId: alice.account.id,
        charId: alice.character.id,
        username: alice.account.username,
        nickname: alice.character.nickname,
        targetChannelId: 1,
        targetChannelType: 43,
      });
      const tokB = srv51.world.issueAuthToken({
        accountId: bob.account.id,
        charId: bob.character.id,
        username: bob.account.username,
        nickname: bob.character.nickname,
        targetChannelId: 1,
        targetChannelType: 43,
      });

      const sendC6 = (cli: TestClient, idOrNick: string, authKey: number) => {
        const w = PacketWriter.withOpcode(6, 2);
        w.u8(1);
        w.str(idOrNick);
        w.u32(authKey);
        w.u32(0);
        w.u8(0);
        w.u32(0);
        w.u32(0);
        cli.send(w);
      };

      const sendJoin = (cli: TestClient, roomId: number, roomKey: number) => {
        const w = PacketWriter.withOpcode(76, 2);
        w.u16(roomId);
        w.u32(roomKey);
        w.str("");
        w.u8(1);
        w.u8(0);
        cli.send(w);
      };

      // Log Eve in via real C->S 2 on loginTcp so we can test guild chat login isolation & C->S 4 rename token sync.
      const loginE = await TestClient.open(srv51.ports.loginTcp);
      const sqA = await TestClient.open(srv51.ports.squareTcp);
      const chB = await TestClient.open(srv51.ports.channelTcp);
      const chE = await TestClient.open(srv51.ports.channelTcp);
      let shopE: TestClient | null = null;
      try {
        const lAuth = PacketWriter.withOpcode(2, 2);
        lAuth.u8(1);
        lAuth.encStr("p51eve", ENC_STR_KEY_USER);
        lAuth.encStr("pass1234", ENC_STR_KEY_PASS);
        lAuth.raw(new Uint8Array(16));
        lAuth.u32(0);
        lAuth.u32(ipv4ToHostU32("127.0.0.1"));
        loginE.send(lAuth);
        const sc4 = await loginE.waitOpcode(4);
        const eveAuthKey = parseSc4LoginOk(sc4.reader)[0]!.authKey;

        sendC6(sqA, alice.account.username, tokA.authKey);
        await sqA.waitOpcode(327);
        sendC6(chB, bob.account.username, tokB.authKey);
        await chB.waitOpcode(78);
        sendC6(chE, eve.account.username, eveAuthKey);
        await chE.waitOpcode(78);

        // (1) C->S 81 (handleReturnToRoom) MUST enforce private Square PK room ACL for uninvited players.
        const pkRoom = srv51.world.createRoom({
          channelId: 1,
          channelType: 43,
          kind: "battle",
          title: "P51 Private PK",
          password: "",
          gameMode: 0,
          roomOption: 0,
          mapId: 1,
        })!;
        const pkResKey = `${pkRoom.roomId}:${pkRoom.roomKey}`;
        srv51.world.squareReservedRooms.set(pkResKey, {
          channelId: 1,
          allowedCharIds: new Set([alice.character.id]),
          createdAt: Date.now(),
        });
        const retBypass = PacketWriter.withOpcode(81, 2);
        retBypass.u16(pkRoom.roomId);
        retBypass.u32(pkRoom.roomKey);
        chE.send(retBypass);
        await chE.waitOpcode(70); // sent lobby room list instead of joining
        expect(srv51.world.countRoomPlayers(pkRoom)).toBe(0);

        // (2) Square TCP socket joining reserved PK room via C->S 76 (CA.exe sub_5EC6B5):
        //     leaves squarePlayers, keeps session.channelId=99 (no channel privilege expansion),
        //     and cleans up room + reservation cleanly on disconnect (no ghost slot!).
        expect(srv51.world.squarePlayers.size).toBe(1);
        sendJoin(sqA, pkRoom.roomId, pkRoom.roomKey);
        const sqJoinReply = await sqA.waitOpcode(83);
        expect(sqJoinReply.reader.u8()).toBe(0);
        expect(srv51.world.squarePlayers.size).toBe(0);
        expect(srv51.world.countRoomPlayers(pkRoom)).toBe(1);
        const sqSess = [...srv51.world.sessions].find((s) => s.service === "square")!;
        expect(sqSess.channelId).toBe(99);
        expect(sqSess.roomChannelId).toBe(1);
        sqA.close();
        for (let i = 0; i < 40 && srv51.world.getRoom(1, pkRoom.roomId); i++) await Bun.sleep(10);
        expect(srv51.world.getRoom(1, pkRoom.roomId)).toBeUndefined();
        expect(srv51.world.squareReservedRooms.has(pkResKey)).toBe(false);

        // (3) Same-room re-join via C->S 76 / 77 / 81 MUST NOT delete solo room into a detached zombie!
        const mk = PacketWriter.withOpcode(75, 2);
        mk.str("P51Solo");
        mk.str("");
        mk.u8(0);
        mk.u8(1);
        mk.u8(0);
        mk.u32(1);
        chB.send(mk);
        const p82 = await chB.waitOpcode(82);
        expect(p82.reader.u8()).toBe(0);
        const soloRid = p82.reader.u16();
        const soloKey = p82.reader.u32();
        const soloRoom = srv51.world.getRoom(1, soloRid)!;

        sendJoin(chB, soloRid, soloKey);
        expect((await chB.waitOpcode(83)).reader.u8()).toBe(2);
        expect(srv51.world.getRoom(1, soloRid)).toBe(soloRoom);
        expect(srv51.world.countRoomPlayers(soloRoom)).toBe(1);

        const qj = PacketWriter.withOpcode(77, 2);
        qj.u8(1);
        qj.u8(0);
        qj.u8(0xff);
        chB.send(qj);
        expect((await chB.waitOpcode(84)).reader.u8()).toBe(2);
        expect(srv51.world.getRoom(1, soloRid)).toBe(soloRoom);

        const r81 = PacketWriter.withOpcode(81, 2);
        r81.u16(soloRid);
        r81.u32(soloKey);
        chB.send(r81);
        await Bun.sleep(25);
        expect(srv51.world.getRoom(1, soloRid)).toBe(soloRoom);
        expect(srv51.world.countRoomPlayers(soloRoom)).toBe(1);

        // (4) C->S 93 strictMapValidation: unregistered mapId=999999 MUST be rejected!
        const badStart = PacketWriter.withOpcode(93, 2);
        badStart.u32(999999);
        badStart.u32(0);
        badStart.u8(0);
        badStart.u32(999999);
        chB.send(badStart);
        await Bun.sleep(30);
        expect(soloRoom.isPlaying).toBe(false);
        expect(soloRoom.mapId).toBe(1);

        // (5) Cross-channel C->S 76: failed join MUST NOT mutate session.channelId;
        //     successful join MUST leave prior Channel 1 room cleanly before moving to Channel 2.
        const pkCh2 = srv51.world.createRoom({
          channelId: 2,
          channelType: 43,
          kind: "battle",
          title: "P51 Ch2 PK",
          password: "",
          gameMode: 0,
          roomOption: 0,
          mapId: 1,
        })!;
        pkCh2.isPlaying = true;
        srv51.world.squareReservedRooms.set(`${pkCh2.roomId}:${pkCh2.roomKey}`, {
          channelId: 2,
          allowedCharIds: new Set([bob.character.id]),
          createdAt: Date.now(),
        });
        const bobSess = srv51.world.findOnlineOnService(bob.character.id, "channel")!;
        sendJoin(chB, pkCh2.roomId, pkCh2.roomKey);
        expect((await chB.waitOpcode(83)).reader.u8()).toBe(2);
        expect(bobSess.channelId).toBe(1);
        expect(srv51.world.getRoom(1, soloRid)).toBe(soloRoom);
        expect(srv51.world.countRoomPlayers(soloRoom)).toBe(1);

        pkCh2.isPlaying = false;
        sendJoin(chB, pkCh2.roomId, pkCh2.roomKey);
        expect((await chB.waitOpcode(83)).reader.u8()).toBe(0);
        expect(bobSess.channelId).toBe(2);
        expect(bobSess.roomChannelId).toBe(2);
        expect(srv51.world.getRoom(1, soloRid)).toBeUndefined();
        expect(srv51.world.countRoomPlayers(pkCh2)).toBe(1);

        // Valid C->S 93 start with mapId=1 succeeds on pkCh2, then leave room back to channel 1.
        pkCh2.hostSlot = bobSess.slotIdx;
        const okStart = PacketWriter.withOpcode(93, 2);
        okStart.u32(1);
        okStart.u32(0);
        okStart.u8(0);
        okStart.u32(1);
        chB.send(okStart);
        await chB.waitOpcode(115);
        expect(pkCh2.isPlaying).toBe(true);
        chB.send(PacketWriter.withOpcode(78, 2));
        await chB.waitOpcode(70);
        bobSess.channelId = 1;

        // (6) Guild chat S->C 17 MUST reach Eve's channelTcp, NEVER Eve's pre-channel loginTcp!
        const gChat = PacketWriter.withOpcode(47, 2);
        gChat.u32(guild.id);
        gChat.u8(1);
        gChat.str("hello guild 51");
        chB.send(gChat);
        const sc17 = await chE.waitOpcode(17);
        expect(sc17.reader.str()).toContain("hello guild 51");
        await Bun.sleep(40);
        let loginGot17 = false;
        try {
          await loginE.waitOpcode(17, 50);
          loginGot17 = true;
        } catch {
          loginGot17 = false;
        }
        expect(loginGot17).toBe(false);

        // (7) Authenticated C->S 4 rename MUST update authTokens.nickname so C->S 6 with new nick succeeds.
        const ren4 = PacketWriter.withOpcode(4, 2);
        ren4.u8(1); // TW mode 1 (1P rename)
        ren4.str("P51EveNew");
        ren4.u8(0);
        loginE.send(ren4);
        const sc6 = await loginE.waitOpcode(6);
        expect(sc6.reader.u8()).toBe(0);
        expect(srv51.world.authTokens.get(eveAuthKey)?.nickname).toBe("P51EveNew");

        shopE = await TestClient.open(srv51.ports.shopTcp);
        sendC6(shopE, "P51EveNew", eveAuthKey);
        await shopE.waitOpcode(78);

        // (8) Cross-service character cache sync for C->S 295 (intro), C->S 73 (char_id), and C->S 103 (status_flag).
        const eveChSess = srv51.world.findOnlineOnService(eve.character.id, "channel")!;
        const eveShopSess = srv51.world.findOnlineOnService(eve.character.id, "shop")!;

        const uIntro = PacketWriter.withOpcode(295, 2);
        uIntro.u8(0);
        uIntro.str("synced-intro-51");
        shopE.send(uIntro);
        const uChar = PacketWriter.withOpcode(73, 2);
        uChar.u8(1);
        uChar.u8(5);
        shopE.send(uChar);
        const uStatus = PacketWriter.withOpcode(103, 2);
        uStatus.u8(0);
        uStatus.u8(7);
        chE.send(uStatus);
        for (let i = 0; i < 30 && (eveChSess.primary!.character.char_id !== 5 || eveShopSess.primary!.character.status_flag !== 7); i++) {
          await Bun.sleep(10);
        }
        expect(eveChSess.primary!.character.intro).toBe("synced-intro-51");
        expect(eveChSess.primary!.character.char_id).toBe(5);
        expect(eveShopSess.primary!.character.status_flag).toBe(7);

        // (9) Couple accept S->C 252(13) uses fresh proposer nickname after post-proposal rename.
        const prop = PacketWriter.withOpcode(307, 2);
        prop.u8(0);
        prop.str("P51EveNew");
        prop.str("marry me");
        prop.u8(2);
        chB.send(prop);
        await chB.waitOpcode(253);
        await chE.waitOpcode(251);

        expect(srv51.db.renameCharacter(bob.character.id, "P51BobNew")).toBe(true);
        srv51.world.syncCharacterCache(bob.character.id);

        const acc = PacketWriter.withOpcode(308, 2);
        acc.u8(0);
        acc.u8(1);
        chE.send(acc);
        const sc252E = await chE.waitOpcode(252);
        expect(sc252E.reader.u8()).toBe(0);
        expect(sc252E.reader.u8()).toBe(13);
        expect(sc252E.reader.str()).toBe("P51BobNew");
      } finally {
        shopE?.close();
        loginE.close();
        sqA.close();
        chB.close();
        chE.close();
      }
    } finally {
      srv51.stop();
    }
  });

  test("68) Phase 52: guild notice RBAC & empty-text guard, Square-in-PK chat/find/kick, CS 12 square leave, CS 5 2P cap, CS 37 atomic auth, dupe-kick SC 252(15), post-settlement CS 113, CS 70 self-invite & ClientFrameCodec RX bounds", async () => {
    const baseCfg = loadConfig({
      bindHost: "127.0.0.1",
      publicIp: "127.0.0.1",
      loginPort: 0,
      loginUdpPort: 0,
      channelPort: 0,
      shopPort: 0,
      squarePort: 0,
      dbPath: ":memory:",
      assetsDir: "..",
      autoRegister: false,
      argon2MemoryKb: 1024,
      argon2TimeCost: 1,
    });
    // Set Channel 1 maxUsers = 2 so we can test 2P overflow on C->S 5.
    const ch1Def = baseCfg.channels.find((c) => !c.isSquare && c.id === 1)!;
    ch1Def.maxUsers = 2;
    const srv52 = await startBnbServer(baseCfg);
    try {
      const a = await srv52.db.createAccount("p52_a", "pass1234", "P52Alpha");
      const b = await srv52.db.createAccount("p52_b", "pass1234", "P52Beta");
      const c = await srv52.db.createAccount("p52_c", "pass1234", "P52Gamma");
      const d = await srv52.db.createAccount("p52_d", "pass1234", "P52Delta");
      srv52.db.adjustLucci(d.character.id, 50_000);

      const tokA = srv52.world.issueAuthToken({
        accountId: a.account.id,
        charId: a.character.id,
        username: "p52_a",
        nickname: "P52Alpha",
        targetChannelId: 1,
        targetChannelType: 43,
      });
      const tokB = srv52.world.issueAuthToken({
        accountId: b.account.id,
        charId: b.character.id,
        username: "p52_b",
        nickname: "P52Beta",
        targetChannelId: 1,
        targetChannelType: 43,
      });
      const tokD = srv52.world.issueAuthToken({
        accountId: d.account.id,
        charId: d.character.id,
        username: "p52_d",
        nickname: "P52Delta",
        targetChannelId: 2,
        targetChannelType: 43,
      });

      const sendC6 = (cli: TestClient, idOrNick: string, authKey: number) => {
        const w = PacketWriter.withOpcode(6, 2);
        w.u8(1);
        w.str(idOrNick);
        w.u32(authKey);
        w.u32(0);
        w.u8(0);
        w.u32(0);
        w.u32(0);
        cli.send(w);
      };

      const sendJoin = (cli: TestClient, roomId: number, roomKey: number) => {
        const w = PacketWriter.withOpcode(76, 2);
        w.u16(roomId);
        w.u32(roomKey);
        w.str("");
        w.u8(1);
        w.u8(0);
        cli.send(w);
      };

      const chA = await TestClient.open(srv52.ports.channelTcp);
      const chB = await TestClient.open(srv52.ports.channelTcp);
      const sqA = await TestClient.open(srv52.ports.squareTcp);
      const sqC = await TestClient.open(srv52.ports.squareTcp);
      const shopD = await TestClient.open(srv52.ports.shopTcp);
      let chB2: TestClient | null = null;
      let loginDual: TestClient | null = null;
      let loginKickA: TestClient | null = null;
      let chD: TestClient | null = null;
      try {
        sendC6(chA, "p52_a", tokA.authKey);
        await chA.waitOpcode(78);
        sendC6(chB, "p52_b", tokB.authKey);
        await chB.waitOpcode(78);

        // (1) Guild board: demoted ex-officer CANNOT delete their own official is_notice=1 post via action=1;
        //     empty/whitespace-only board post (action=0), notice (action=2), and edit (action=4) are rejected.
        const g = srv52.db.createGuild(a.character.id, "P52Guild", "intro", "notice", "P52")!;
        srv52.db.addGuildMemberDirect(g.id, b.character.id);
        expect(srv52.db.setGuildMemberGrade(g.id, "P52Beta", 2)).toBe(true); // promote B to officer
        srv52.world.syncCharacterCache(a.character.id);
        srv52.world.syncCharacterCache(b.character.id);

        // Empty board post / notice rejected
        const emptyBoard = PacketWriter.withOpcode(338, 2);
        emptyBoard.u8(0);
        emptyBoard.u32(g.id);
        emptyBoard.str("   \r\n\t  ");
        chB.send(emptyBoard);
        const rEmptyB = (await chB.waitOpcode(309)).reader;
        expect(rEmptyB.u8()).toBe(0);
        expect(rEmptyB.u8()).toBe(0);

        const emptyNotice = PacketWriter.withOpcode(338, 2);
        emptyNotice.u8(2);
        emptyNotice.u32(g.id);
        emptyNotice.str("  ");
        emptyNotice.str("\n");
        chB.send(emptyNotice);
        const rEmptyN = (await chB.waitOpcode(309)).reader;
        expect(rEmptyN.u8()).toBe(2);
        expect(rEmptyN.u8()).toBe(0);

        // B creates an official notice + a regular board post as officer
        const addNot = PacketWriter.withOpcode(338, 2);
        addNot.u8(2);
        addNot.u32(g.id);
        addNot.str("官宣");
        addNot.str("重要內容");
        chB.send(addNot);
        const rAddN = (await chB.waitOpcode(309)).reader;
        expect(rAddN.u8()).toBe(2);
        expect(rAddN.u8()).toBe(1);
        const noticeId = (
          srv52.db.db
            .query("SELECT id FROM guild_posts WHERE guild_id = ? AND is_notice = 1 ORDER BY id DESC LIMIT 1")
            .get(g.id) as { id: number }
        ).id;

        // Empty notice edit (action=4) rejected
        const emptyEdit = PacketWriter.withOpcode(338, 2);
        emptyEdit.u8(4);
        emptyEdit.u32(g.id);
        emptyEdit.u32(noticeId);
        emptyEdit.str(" ");
        emptyEdit.str(" ");
        chB.send(emptyEdit);
        const rEmptyE = (await chB.waitOpcode(309)).reader;
        expect(rEmptyE.u8()).toBe(4);
        expect(rEmptyE.u8()).toBe(0);

        const addPost = PacketWriter.withOpcode(338, 2);
        addPost.u8(0);
        addPost.u32(g.id);
        addPost.str("一般留言");
        chB.send(addPost);
        const rAddP = (await chB.waitOpcode(309)).reader;
        expect(rAddP.u8()).toBe(0);
        expect(rAddP.u8()).toBe(1);
        const boardPostId = (
          srv52.db.db
            .query("SELECT id FROM guild_posts WHERE guild_id = ? AND is_notice = 0 ORDER BY id DESC LIMIT 1")
            .get(g.id) as { id: number }
        ).id;

        // Demote B back to regular member (grade 3)
        expect(srv52.db.setGuildMemberGrade(g.id, "P52Beta", 3)).toBe(true);
        srv52.world.syncCharacterCache(b.character.id);

        // Demoted B tries to delete their own official notice via action=1 -> DENIED!
        const delNotice = PacketWriter.withOpcode(338, 2);
        delNotice.u8(1);
        delNotice.u32(g.id);
        delNotice.u32(noticeId);
        chB.send(delNotice);
        const rDelN = (await chB.waitOpcode(309)).reader;
        expect(rDelN.u8()).toBe(1);
        expect(rDelN.u8()).toBe(0);
        expect(srv52.db.getGuildPostById(g.id, noticeId)).not.toBeNull();

        // Demoted B CAN still delete their own regular board post via action=1 -> ALLOWED!
        const delPost = PacketWriter.withOpcode(338, 2);
        delPost.u8(1);
        delPost.u32(g.id);
        delPost.u32(boardPostId);
        chB.send(delPost);
        const rDelP = (await chB.waitOpcode(309)).reader;
        expect(rDelP.u8()).toBe(1);
        expect(rDelP.u8()).toBe(1);
        expect(srv52.db.getGuildPostById(g.id, boardPostId)).toBeNull();

        // Clamped page (C->S 345) & capped search keyword (C->S 344)
        const memBig = PacketWriter.withOpcode(345, 2);
        memBig.u32(g.id);
        memBig.u32(0xffffffff);
        memBig.u32(10);
        chA.send(memBig);
        expect((await chA.waitOpcode(301)).reader.u16()).toBe(0);

        const memSrch = PacketWriter.withOpcode(344, 2);
        memSrch.u32(g.id);
        memSrch.str("X".repeat(200));
        chA.send(memSrch);
        expect((await chA.waitOpcode(297)).reader.u16()).toBe(0);

        // (2) C->S 70 self-invite returns S->C 76(5) AskExNoUser
        const selfInv = PacketWriter.withOpcode(70, 2);
        selfInv.u8(0);
        selfInv.str("P52Alpha");
        chA.send(selfInv);
        const rSelf = (await chA.waitOpcode(76)).reader;
        expect(rSelf.u8()).toBe(5);
        expect(rSelf.str()).toBe("P52Alpha");

        // (3) Duplicate C->S 6 session kick aborts incoming pendingProposals with S->C 252(15)
        const prop = PacketWriter.withOpcode(307, 2);
        prop.u8(0);
        prop.str("P52Beta");
        prop.str("be mine");
        prop.u8(2);
        chA.send(prop);
        await chA.waitOpcode(253);
        await chB.waitOpcode(251);

        chB2 = await TestClient.open(srv52.ports.channelTcp);
        sendC6(chB2, "p52_b", tokB.authKey);
        await chB2.waitOpcode(78);
        const sc252Abort = (await chA.waitOpcode(252)).reader;
        expect(sc252Abort.u8()).toBe(0);
        expect(sc252Abort.u8()).toBe(15);
        expect(sc252Abort.str()).toBe("P52Beta");

        // (4) C->S 113 post-settlement guard: subType=0 needle use does NOT consume real needle (1001) or hat (5001) after matchSettled
        const startNeedleQty = srv52.db.getInventoryByItemId(a.character.id, 1001)?.quantity ?? 0;
        srv52.db.addInventoryItem(a.character.id, 5001, 3, 0);
        const mk = PacketWriter.withOpcode(75, 2);
        mk.str("P52Needle");
        mk.str("");
        mk.u8(0);
        mk.u8(2);
        mk.u8(0);
        mk.u32(1);
        chA.send(mk);
        const p82 = (await chA.waitOpcode(82)).reader;
        expect(p82.u8()).toBe(0);
        const nRid = p82.u16();
        const nRoom = srv52.world.getRoom(1, nRid)!;
        nRoom.isPlaying = true;
        nRoom.matchSettled = true;
        const useNeedle = PacketWriter.withOpcode(113, 2);
        useNeedle.u8(0x00); // subType=0 (active item), slot=0
        useNeedle.u16(100);
        useNeedle.u16(100);
        useNeedle.u8(0); // freeCnt = 0
        useNeedle.u8(0); // slotIdx = 0
        useNeedle.u8(1); // shopCnt = 1
        useNeedle.u32(1001); // real Needle itemId (CA.exe.c:77276)
        chA.send(useNeedle);
        await Bun.sleep(40);
        expect(srv52.db.getInventoryByItemId(a.character.id, 1001)?.quantity ?? 0).toBe(startNeedleQty);
        expect(srv52.db.getInventoryByItemId(a.character.id, 5001)?.quantity).toBe(3);
        // Leave room cleanly
        nRoom.isPlaying = false;
        chA.send(PacketWriter.withOpcode(78, 2));
        for (let i = 0; i < 40 && srv52.world.getRoom(1, nRid); i++) await Bun.sleep(10);
        expect(srv52.world.getRoom(1, nRid)).toBeUndefined();

        // (5) C->S 342 handleGuildCreate clears stale pendingGuildInvite for creator across sessions
        chD = await TestClient.open(srv52.ports.channelTcp);
        sendC6(chD, "p52_d", tokD.authKey);
        await chD.waitOpcode(78);
        const dSess = srv52.world.findOnlineOnService(d.character.id, "channel")!;
        dSess.pendingGuildInvite = {
          guildId: g.id,
          fromCharId: a.character.id,
          fromName: "P52Alpha",
          targetCharId: d.character.id,
          targetName: "P52Delta",
          issuedAt: Date.now(),
        };
        const mkG = PacketWriter.withOpcode(342, 2);
        mkG.str("P52Delta");
        mkG.str("P52SoloGuild");
        mkG.str("hi");
        mkG.str("no");
        mkG.str("SG");
        chD.send(mkG);
        const r296 = (await chD.waitOpcode(296)).reader;
        expect(r296.u8()).toBe(1);
        expect(dSess.pendingGuildInvite).toBeNull();

        // (6) C->S 37 atomic 2P validation: valid 1P (ch 2) + invalid 2P leaves session.channelId unchanged
        const shopDSess = [...srv52.world.sessions].find((s) => s.service === "shop")!;
        const origChId = shopDSess.channelId;
        const origChType = shopDSess.channelType;
        const bad37 = PacketWriter.withOpcode(37, 2);
        bad37.u8(1); // shop
        bad37.u8(2); // 2P
        bad37.str("p52_d");
        bad37.u32(tokD.authKey);
        bad37.str("p52_bogus");
        bad37.u32(0xdeadbeef);
        shopD.send(bad37);
        expect((await shopD.waitOpcode(14)).reader.u8()).toBe(2);
        expect(shopDSess.channelId).toBe(origChId);
        expect(shopDSess.channelType).toBe(origChType);

        // (7) C->S 5 2P capacity guard: ch1 maxUsers=2, keep only B on ch1 (1/2 used) -> 2P (C+D) denied on ch1, ok on ch2
        chA.close();
        for (let i = 0; i < 40 && srv52.world.countChannelUsers(1) !== 1; i++) await Bun.sleep(10);
        expect(srv52.world.countChannelUsers(1)).toBe(1);

        loginDual = await TestClient.open(srv52.ports.loginTcp);
        const dualLogin = PacketWriter.withOpcode(2, 2);
        dualLogin.u8(2);
        dualLogin.encStr("p52_c", ENC_STR_KEY_USER);
        dualLogin.encStr("pass1234", ENC_STR_KEY_PASS);
        dualLogin.encStr("p52_d", ENC_STR_KEY_USER);
        dualLogin.encStr("pass1234", ENC_STR_KEY_PASS);
        dualLogin.raw(new Uint8Array(16));
        dualLogin.u32(0);
        dualLogin.u32(ipv4ToHostU32("127.0.0.1"));
        loginDual.send(dualLogin);
        expect((await loginDual.waitOpcode(4)).reader.u8()).toBe(0);

        const selDual = PacketWriter.withOpcode(5, 2);
        selDual.u8(1);
        selDual.u32(1); // ch1 has 1/2 -> 2P needs 2 slots (1+2=3 > 2)!
        loginDual.send(selDual);
        expect((await loginDual.waitOpcode(7)).reader.u8()).toBe(0);

        // Channel 2 has plenty of space -> 2P succeeds there
        const selDualOk = PacketWriter.withOpcode(5, 2);
        selDualOk.u8(1);
        selDualOk.u32(2);
        loginDual.send(selDualOk);
        expect((await loginDual.waitOpcode(7)).reader.u8()).toBe(1);

        // (8) Square socket in reserved PK room: chat goes to room peer (not Square bystander),
        //     C->S 68 reports state=1 & ch1 roomId, C->S 12 leaves Square slot, and C->S 2 kick leaves PK room!
        const tokA2 = srv52.world.issueAuthToken({
          accountId: a.account.id,
          charId: a.character.id,
          username: "p52_a",
          nickname: "P52Alpha",
          targetChannelId: 99,
          targetChannelType: 120,
        });
        const tokC2 = srv52.world.issueAuthToken({
          accountId: c.account.id,
          charId: c.character.id,
          username: "p52_c",
          nickname: "P52Gamma",
          targetChannelId: 99,
          targetChannelType: 120,
        });
        sendC6(sqA, "p52_a", tokA2.authKey);
        await sqA.waitOpcode(327);
        sendC6(sqC, "p52_c", tokC2.authKey);
        await sqC.waitOpcode(327);
        expect(srv52.world.squarePlayers.size).toBe(2);

        // Create reserved PK room on Channel 1 for A & B
        const pkRoom = srv52.world.createRoom({
          channelId: 1,
          channelType: 43,
          kind: "battle",
          title: "P52PK",
          password: "",
          gameMode: 0,
          roomOption: 0,
          mapId: 1,
        })!;
        const pkKey = `${pkRoom.roomId}:${pkRoom.roomKey}`;
        srv52.world.squareReservedRooms.set(pkKey, {
          channelId: 1,
          allowedCharIds: new Set([a.character.id, b.character.id]),
          createdAt: Date.now(),
        });

        sendJoin(sqA, pkRoom.roomId, pkRoom.roomKey);
        expect((await sqA.waitOpcode(83)).reader.u8()).toBe(0);

        sendJoin(chB2, pkRoom.roomId, pkRoom.roomKey);
        expect((await chB2.waitOpcode(83)).reader.u8()).toBe(0);

        const chat16 = PacketWriter.withOpcode(16, 2);
        chat16.u8(1);
        chat16.str("secret-pk-chat-52");
        sqA.send(chat16);
        const peerChat = await chB2.waitOpcode(20);
        const peerText = peerChat.reader.str();
        const peerText2 = peerChat.reader.remaining >= 2 ? peerChat.reader.str() : "";
        expect(`${peerText} ${peerText2}`).toContain("secret-pk-chat-52");
        let leakedToSquare = false;
        try {
          await sqC.waitOpcode(20, 80);
          leakedToSquare = true;
        } catch {
          // expected: Square bystander does NOT receive PK room chat!
        }
        expect(leakedToSquare).toBe(false);

        // C->S 68 (/find) for A reports state=1 (channel/room, NOT 10=square), channelId=1, roomId=pkRoom.roomId
        const findA = PacketWriter.withOpcode(68, 2);
        findA.str("P52Alpha");
        chB2.send(findA);
        const p74 = (await chB2.waitOpcode(74)).reader;
        expect(p74.u8()).toBe(1);
        expect(p74.str()).toBe("P52Alpha");
        expect(p74.u8()).toBe(1);
        expect(p74.u32()).toBe(1);
        p74.str(); // chName
        expect(p74.u16()).toBe(pkRoom.roomId);
        expect(p74.str()).toBe("P52PK");

        // C->S 12 (handleLeaveChannel) on Square socket sqC removes C from world.squarePlayers
        expect(srv52.world.squarePlayers.size).toBe(1);
        sqC.send(PacketWriter.withOpcode(12, 2));
        await sqC.waitOpcode(12);
        expect(srv52.world.squarePlayers.size).toBe(0);

        // B leaves PK room so A is solo in PK room via Square socket, then duplicate login kicks A synchronously
        chB2.send(PacketWriter.withOpcode(78, 2));
        for (let i = 0; i < 40 && srv52.world.countRoomPlayers(pkRoom) !== 1; i++) await Bun.sleep(10);
        expect(srv52.world.countRoomPlayers(pkRoom)).toBe(1);

        loginKickA = await TestClient.open(srv52.ports.loginTcp);
        const reLoginA = PacketWriter.withOpcode(2, 2);
        reLoginA.u8(1);
        reLoginA.encStr("p52_a", ENC_STR_KEY_USER);
        reLoginA.encStr("pass1234", ENC_STR_KEY_PASS);
        reLoginA.raw(new Uint8Array(16));
        reLoginA.u32(0);
        reLoginA.u32(ipv4ToHostU32("127.0.0.1"));
        loginKickA.send(reLoginA);
        expect((await loginKickA.waitOpcode(4)).reader.u8()).toBe(0);
        // PK room & reservation cleaned up immediately by kickDuplicateSessions!
        expect(srv52.world.getRoom(1, pkRoom.roomId)).toBeUndefined();
        expect(srv52.world.squareReservedRooms.has(pkKey)).toBe(false);

        // (9) ClientFrameCodec.pushServerBytes rejects oversized Mode 3 length & buffer overflow
        const fc1 = new ClientFrameCodec();
        fc1.setSessionKey(0x2a);
        const badHdr = new Uint8Array(7);
        badHdr[0] = computeLeadByte(SC_LEAD_BASE, 0, 0x2a);
        badHdr[1] = 0;
        new DataView(badHdr.buffer).setUint32(2, ((MAX_RX_PACKET_LEN + 1) ^ LEN_MASK_32) >>> 0, false);
        expect(() => fc1.pushServerBytes(badHdr)).toThrow(FramingError);

        const fc2 = new ClientFrameCodec();
        fc2.setSessionKey(0x2a);
        expect(() => fc2.pushServerBytes(new Uint8Array(MAX_RX_BUFFER_BYTES * 2 + 1))).toThrow(FramingError);
      } finally {
        chD?.close();
        loginKickA?.close();
        loginDual?.close();
        chB2?.close();
        shopD.close();
        sqC.close();
        sqA.close();
        chB.close();
        chA.close();
      }
    } finally {
      srv52.stop();
    }
  });

  test("69) Phase 53: CS 29 rate-limit bypass & pwd cap, Beanfun TW mode=2 case-collision/1P/gender/CS 3+34, CS 389 Square-PK guard, CS 21 reserved-PK block, CS 324 stage guard, closed-session skip, externalConfig isSquare/extraPackages dup & PacketReader negative raw", async () => {
    // (1) externalConfig strict boolean `isSquare` & duplicate `extraPackages` pair rejection
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          channels: [
            {
              id: 1,
              name: "BadSq",
              channelType: 120,
              maxUsers: 50,
              minLevel: 0,
              maxLevel: 99,
              isSquare: "false",
            },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/channels\[0\]\.isSquare must be boolean/);

    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          extraPackages: [
            { packageItemId: 8001, childItemId: 1001, repeatCount: 1 },
            { packageItemId: 8001, childItemId: 1001, repeatCount: 2 },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/Duplicate package entry \(8001 -> 1001\)/);

    // (2) PacketReader.raw(-1) throws RangeError instead of backtracking offset
    const pr = new PacketReader(new Uint8Array([1, 2, 3, 4]), 0);
    pr.u16();
    expect(() => pr.raw(-1)).toThrow(RangeError);
    expect(pr.offset).toBe(2);

    // (3) Boot server with Square channel first in channels[] to verify CS 389 non-Square fallback
    const baseCfg = loadConfig({
      bindHost: "127.0.0.1",
      publicIp: "127.0.0.1",
      loginPort: 0,
      loginUdpPort: 0,
      channelPort: 0,
      shopPort: 0,
      squarePort: 0,
      dbPath: ":memory:",
      assetsDir: "..",
      autoRegister: false,
      argon2MemoryKb: 1024,
      argon2TimeCost: 1,
    });
    const sqDef = baseCfg.channels.find((c) => c.isSquare) ?? {
      id: 99,
      name: "秘密花園",
      serverGroup: 0,
      channelType: 120,
      maxUsers: 200,
      minLevel: 0,
      maxLevel: 999,
      port: 0,
      isSquare: true,
    };
    const chDefs = baseCfg.channels.filter((c) => !c.isSquare);
    baseCfg.channels = [sqDef, ...chDefs];
    const srv53 = await startBnbServer(baseCfg);
    try {
      const a = await srv53.db.createAccount("p53_a", "pass1234", "P53Alpha");
      const b = await srv53.db.createAccount("p53_b", "pass1234", "P53Beta");
      const e = await srv53.db.createAccount("p53_e", "pass1234", "P53Eve");
      const renameCardId = srv53.world.getShopItemIdsByRole("rename_card")[0]!;
      srv53.db.addInventoryItem(a.character.id, renameCardId, 1, 0);

      const loginCli = await TestClient.open(srv53.ports.loginTcp);
      const sqA = await TestClient.open(srv53.ports.squareTcp);
      const sqE = await TestClient.open(srv53.ports.squareTcp);
      const chB = await TestClient.open(srv53.ports.channelTcp);
      const chE = await TestClient.open(srv53.ports.channelTcp);
      const shopB = await TestClient.open(srv53.ports.shopTcp);
      try {
        // (4) C->S 29 MUST NOT clear loginFailuresByIp on success, and rejects >128B pwd / control-char user
        const send29 = async (user: string, pass: string): Promise<number> => {
          const w = PacketWriter.withOpcode(29, 2);
          w.str(user);
          w.str(pass);
          loginCli.send(w);
          return (await loginCli.waitOpcode(33)).reader.u8();
        };
        expect(await send29("p53_a", "x".repeat(129))).toBe(7); // NCFailed (no Argon2id DoS)
        expect(await send29("bad\nuser", "pass1234")).toBe(7);
        expect(await send29("u".repeat(33), "pass1234")).toBe(7);

        expect(await send29("p53_a", "wrong_pw")).toBe(2);
        const failCountBefore = [...srv53.world.loginFailuresByIp.values()].reduce(
          (sum, arr) => sum + arr.length,
          0,
        );
        expect(failCountBefore).toBe(1);
        expect(await send29("p53_a", "pass1234")).toBe(0); // valid auth succeeds
        const failCountAfter = [...srv53.world.loginFailuresByIp.values()].reduce(
          (sum, arr) => sum + arr.length,
          0,
        );
        expect(failCountAfter).toBe(1); // failure window preserved!

        // (5) C->S 3 & C->S 34 reject len > 24 & control characters (aligned with C->S 4 / 35)
        for (const badName of ["a".repeat(25), "bad\nname"]) {
          const dup3 = PacketWriter.withOpcode(3, 2);
          dup3.str(badName);
          loginCli.send(dup3);
          expect((await loginCli.waitOpcode(5)).reader.u8()).toBe(1);

          const dup34 = PacketWriter.withOpcode(34, 2);
          dup34.u8(1);
          dup34.str(badName);
          loginCli.send(dup34);
          const r35 = (await loginCli.waitOpcode(35)).reader;
          expect(r35.u8()).toBe(1);
          expect(r35.u8()).toBe(1);
        }

        // (6) Beanfun TW C->S 4 mode=2 case-insensitive collision rejects WITHOUT leaving orphan 1P account
        const bfDup = PacketWriter.withOpcode(4, 2);
        bfDup.u8(2);
        bfDup.str("P53CaseDup");
        bfDup.u8(0);
        bfDup.str("p53casedup");
        bfDup.u8(1);
        loginCli.send(bfDup);
        expect((await loginCli.waitOpcode(6)).reader.u8()).toBe(1);
        expect(srv53.db.findAccountByUsername("P53CaseDup")).toBeNull();

        // Standard C->S 4 & C->S 35 normalize out-of-range gender (0xff -> 0, 1 -> 1)
        const reg4 = PacketWriter.withOpcode(4, 2);
        reg4.str("p53_stdg");
        reg4.str("pass1234");
        reg4.str("");
        reg4.str("");
        reg4.str("");
        reg4.u8(0xff);
        loginCli.send(reg4);
        expect((await loginCli.waitOpcode(6)).reader.u8()).toBe(0);
        const stdAcc = srv53.db.findAccountByUsername("p53_stdg")!;
        expect(
          (srv53.db.db.query("SELECT gender FROM characters WHERE account_id = ?").get(stdAcc.id) as { gender: number })
            .gender,
        ).toBe(0);

        const reg35 = PacketWriter.withOpcode(35, 2);
        reg35.str("p53_extg");
        reg35.str("pass1234");
        reg35.str("");
        reg35.str("");
        reg35.str("");
        reg35.u8(42);
        loginCli.send(reg35);
        expect((await loginCli.waitOpcode(36)).reader.u8()).toBe(0);
        const extAcc = srv53.db.findAccountByUsername("p53_extg")!;
        expect(
          (srv53.db.db.query("SELECT gender FROM characters WHERE account_id = ?").get(extAcc.id) as { gender: number })
            .gender,
        ).toBe(0);

        // Authenticated 1P session sending Beanfun TW C->S 4 mode=2 rejects & does NOT consume rename card
        const lAuth = PacketWriter.withOpcode(2, 2);
        lAuth.u8(1);
        lAuth.encStr("p53_a", ENC_STR_KEY_USER);
        lAuth.encStr("pass1234", ENC_STR_KEY_PASS);
        lAuth.raw(new Uint8Array(16));
        lAuth.u32(0);
        lAuth.u32(ipv4ToHostU32("127.0.0.1"));
        loginCli.send(lAuth);
        const sc4 = await loginCli.waitOpcode(4);
        expect(parseSc4LoginOk(sc4.reader).length).toBe(1);

        const bf1pMode2 = PacketWriter.withOpcode(4, 2);
        bf1pMode2.u8(2);
        bf1pMode2.str("P53RenA");
        bf1pMode2.u8(0);
        bf1pMode2.str("P53RenB");
        bf1pMode2.u8(1);
        loginCli.send(bf1pMode2);
        expect((await loginCli.waitOpcode(6)).reader.u8()).toBe(1);
        expect(srv53.db.getCharacterById(a.character.id)?.nickname).toBe("P53Alpha");
        expect(srv53.db.getInventoryByItemId(a.character.id, renameCardId)?.quantity).toBe(1);

        // (7) Square PK room: CS 389 blocked while Square socket is inside PK room;
        //     CS 21 blocks inviting uninvited outsider Eve; CS 324 preserves shop/in-room stage;
        //     CS 389 on idle Square socket picks first non-Square channel even when channels[0] isSquare!
        const sendC6 = (cli: TestClient, id: string, key: number) => {
          const w = PacketWriter.withOpcode(6, 2);
          w.u8(1);
          w.str(id);
          w.u32(key);
          w.u32(0);
          w.u8(0);
          w.u32(0);
          w.u32(0);
          cli.send(w);
        };
        const tokA = srv53.world.issueAuthToken({
          accountId: a.account.id,
          charId: a.character.id,
          username: "p53_a",
          nickname: "P53Alpha",
          targetChannelId: sqDef.id,
          targetChannelType: sqDef.channelType,
        });
        const tokB = srv53.world.issueAuthToken({
          accountId: b.account.id,
          charId: b.character.id,
          username: "p53_b",
          nickname: "P53Beta",
          targetChannelId: chDefs[0]!.id,
          targetChannelType: chDefs[0]!.channelType,
        });
        const tokE = srv53.world.issueAuthToken({
          accountId: e.account.id,
          charId: e.character.id,
          username: "p53_e",
          nickname: "P53Eve",
          targetChannelId: chDefs[0]!.id,
          targetChannelType: chDefs[0]!.channelType,
        });
        const tokESq = srv53.world.issueAuthToken({
          accountId: e.account.id,
          charId: e.character.id,
          username: "p53_e",
          nickname: "P53Eve",
          targetChannelId: sqDef.id,
          targetChannelType: sqDef.channelType,
        });

        sendC6(sqA, "p53_a", tokA.authKey);
        await sqA.waitOpcode(327);
        sendC6(sqE, "p53_e", tokESq.authKey);
        await sqE.waitOpcode(327);
        sendC6(chB, "p53_b", tokB.authKey);
        await chB.waitOpcode(78);
        sendC6(chE, "p53_e", tokE.authKey);
        await chE.waitOpcode(78);

        const s37 = PacketWriter.withOpcode(37, 2);
        s37.u8(1);
        s37.u8(1);
        s37.str("p53_b");
        s37.u32(tokB.authKey);
        s37.u8(0);
        s37.u32(0);
        shopB.send(s37);
        await shopB.waitOpcode(16);

        const pkRoom = srv53.world.createRoom({
          channelId: chDefs[0]!.id,
          channelType: chDefs[0]!.channelType,
          kind: "battle",
          title: "P53PK",
          password: "",
          gameMode: 0,
          roomOption: 0,
          mapId: 1,
        })!;
        srv53.world.squareReservedRooms.set(`${pkRoom.roomId}:${pkRoom.roomKey}`, {
          channelId: chDefs[0]!.id,
          allowedCharIds: new Set([a.character.id, b.character.id]),
          createdAt: Date.now(),
        });
        const joinPk = (cli: TestClient) => {
          const w = PacketWriter.withOpcode(76, 2);
          w.u16(pkRoom.roomId);
          w.u32(pkRoom.roomKey);
          w.str("");
          w.u8(1);
          w.u8(0);
          cli.send(w);
        };
        joinPk(sqA);
        expect((await sqA.waitOpcode(83)).reader.u8()).toBe(0);
        joinPk(chB);
        expect((await chB.waitOpcode(83)).reader.u8()).toBe(0);

        // CS 389 while Square socket sqA is inside PK room must be ignored (no S->C 13)
        sqA.send(PacketWriter.withOpcode(389, 2));
        let got13 = false;
        try {
          await sqA.waitOpcode(13, 80);
          got13 = true;
        } catch {
          // expected
        }
        expect(got13).toBe(false);
        expect(srv53.world.countRoomPlayers(pkRoom)).toBe(2);

        // CS 389 on idle Square socket sqE updates token to first non-Square channel (not channels[0]=sqDef)
        sqE.send(PacketWriter.withOpcode(389, 2));
        await sqE.waitOpcode(13);
        expect(srv53.world.authTokens.get(tokESq.authKey)?.targetChannelId).toBe(chDefs[0]!.id);

        // CS 21 invite from B to uninvited outsider Eve for reserved PK room is dropped
        const eveSess = srv53.world.findOnlineOnService(e.character.id, "channel")!;
        const inv21 = PacketWriter.withOpcode(21, 2);
        inv21.u16(pkRoom.roomId);
        inv21.u32(pkRoom.roomKey);
        inv21.str("P53Eve");
        inv21.u8(0);
        chB.send(inv21);
        let got24 = false;
        try {
          await chE.waitOpcode(24, 80);
          got24 = true;
        } catch {
          // expected
        }
        expect(got24).toBe(false);
        expect(eveSess.invitedRooms.size).toBe(0);

        // CS 324 does not corrupt stage on shop socket or in-room channel socket
        const shopBSess = srv53.world.findOnlineOnService(b.character.id, "shop")!;
        const chBSess = srv53.world.findOnlineOnService(b.character.id, "channel")!;
        const origChBStage = chBSess.stage;
        shopB.send(PacketWriter.withOpcode(324, 2));
        chB.send(PacketWriter.withOpcode(324, 2));
        await Bun.sleep(40);
        expect(shopBSess.stage).toBe("shop");
        expect(chBSess.stage).toBe(origChBStage);

        // (8) WorldState skips half-closed sessions (`closed=true`) & countRoomPlayers scans all slots
        eveSess.closed = true;
        try {
          expect(srv53.world.findOnlineOnService(e.character.id, "channel")).toBeUndefined();
          expect(srv53.world.findOnlineByNicknameOnService("P53Eve", "channel")).toBeUndefined();
          expect(srv53.world.countChannelUsers(chDefs[0]!.id)).toBe(1); // only B
        } finally {
          eveSess.closed = false;
        }
      } finally {
        shopB.close();
        chE.close();
        chB.close();
        sqE.close();
        sqA.close();
        loginCli.close();
      }
    } finally {
      srv53.stop();
    }
  });

  test("70) Phase 54: shop invariants (qty>=1, cat-39 gift block, CS 277 expired/cap, CS 285 expire cap, CS 287 1P pIdx, CS 284 cap), package DAG cycles, remainHours clamp, adminCli bounds", async () => {
    // (1) Multi-hop package cycle detection (A -> B -> A and A -> B -> C -> A)
    const cycleItems = [
      { itemId: 95401, name: "PkgA", desc: "A", category: 1, price: 10, currency: "lucci" as const, days: 0, quantity: 1, marketable: false, sellBackLucci: 0 },
      { itemId: 95402, name: "PkgB", desc: "B", category: 1, price: 10, currency: "lucci" as const, days: 0, quantity: 1, marketable: false, sellBackLucci: 0 },
      { itemId: 95403, name: "PkgC", desc: "C", category: 1, price: 10, currency: "lucci" as const, days: 0, quantity: 1, marketable: false, sellBackLucci: 0 },
    ];
    expect(() =>
      mergeServerCatalogs({
        extraShopItems: cycleItems,
        extraPackages: [
          { packageItemId: 95401, childItemId: 95402, repeatCount: 1 },
          { packageItemId: 95402, childItemId: 95401, repeatCount: 1 },
        ],
      }),
    ).toThrow(/package cycle/);
    expect(() =>
      mergeServerCatalogs({
        extraShopItems: cycleItems,
        extraPackages: [
          { packageItemId: 95401, childItemId: 95402, repeatCount: 1 },
          { packageItemId: 95402, childItemId: 95403, repeatCount: 1 },
          { packageItemId: 95403, childItemId: 95401, repeatCount: 1 },
        ],
      }),
    ).toThrow(/package cycle/);

    // (2) writeInventoryItem clamps extreme expire_ms remainHours to u32 max (never wraps to 0)
    const invW = new PacketWriter();
    writeInventoryItem(invW, {
      uid: 1,
      char_id: 1,
      item_id: 4001,
      equip_slot: 0xff,
      quantity: 1,
      custom_text: "",
      expire_ms: Date.now() + 0x1_0000_0000 * 3_600_000,
      flags: 0,
    });
    const invR = new PacketReader(invW.toBytes());
    expect(invR.u32()).toBe(4001);
    expect(invR.u8()).toBe(0xff);
    expect(invR.u32()).toBe(1);
    expect(invR.str()).toBe("");
    invR.u32();
    invR.u32(); // oleDate float64 (8 bytes)
    expect(invR.u32()).toBe(0xffff_ffff);
    expect(invR.u8()).toBe(0);

    // (3) Ephemeral server with quantity:0 shop item & role-less category:39 guild mark item
    const srv54 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "..",
        loginPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        argon2MemoryKb: 1024,
        argon2TimeCost: 1,
        extraShopItems: [
          { itemId: 95410, name: "ZeroQtyItem", desc: "Z", category: 1, price: 100, currency: "lucci", days: 0, quantity: 0, marketable: false, sellBackLucci: 0 },
          { itemId: 95411, name: "RawCat39Mark", desc: "M", category: 39, price: 100, currency: "lucci", days: 0, quantity: 1, marketable: false, sellBackLucci: 0 },
        ],
      }),
    );
    try {
      const a = await srv54.db.createAccount("p54a", "pw54", "P54Alice", 0);
      const b = await srv54.db.createAccount("p54b", "pw54", "P54Bob", 1);
      srv54.db.adjustLucci(a.character.id, 10_000);
      const ch0 = srv54.config.channels[0]!;
      const tokA = srv54.world.issueAuthToken({
        accountId: a.account.id,
        charId: a.character.id,
        username: "p54a",
        nickname: a.character.nickname,
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });

      const chA = await TestClient.open(srv54.ports.channelTcp);
      try {
        const enter = PacketWriter.withOpcode(6, 2);
        enter.u8(1);
        enter.str("p54a");
        enter.u32(tokA.authKey);
        enter.u32(0);
        enter.u8(0);
        enter.u32(0);
        enter.u32(0);
        chA.send(enter);
        await chA.waitOpcode(78);

        // (4) C->S 273 buying extraShopItem with quantity:0 stores quantity=1 (not 0)
        const buy = PacketWriter.withOpcode(273, 2);
        buy.u32(95410);
        chA.send(buy);
        const p200Buy = await chA.waitOpcode(200);
        expect(p200Buy.reader.u8()).toBe(0);
        const boughtRow = srv54.db.getInventoryByItemId(a.character.id, 95410);
        expect(boughtRow).not.toBeNull();
        expect(boughtRow!.quantity).toBe(1);

        // (5) C->S 283 blocks gifting role-less category=39 guild-mark item
        const lucciBeforeGift = srv54.db.getCharacterById(a.character.id)!.lucci;
        const gift = PacketWriter.withOpcode(283, 2);
        gift.u32(95411);
        gift.str("P54Bob");
        gift.str("hi");
        chA.send(gift);
        const p238 = await chA.waitOpcode(238);
        expect(p238.reader.str()).toBe("P54Bob");
        expect(p238.reader.u32()).toBe(95411);
        p238.reader.u32();
        p238.reader.u32(); // oleDate
        expect(p238.reader.u8()).toBe(1);
        expect(srv54.db.getCharacterById(a.character.id)!.lucci).toBe(lucciBeforeGift);
        expect(srv54.db.getUnclaimedGifts(b.character.id).length).toBe(0);

        // (6) C->S 277 refuses equipping expired item (preserves valid slot), allows unequipping expired, and caps dirtyCnt at 64
        const validItem = srv54.db.addInventoryItem(a.character.id, 4001, 1, 0, "", 3);
        const expiredItem = srv54.db.addInventoryItem(a.character.id, 4002, 1, Date.now() - 60_000, "", 0xff);
        const expiredEquipped = srv54.db.addInventoryItem(a.character.id, 4003, 1, Date.now() - 60_000, "", 4);
        const extraValid = srv54.db.addInventoryItem(a.character.id, 4004, 1, 0, "", 0xff);
        const eq = PacketWriter.withOpcode(277, 2);
        eq.u8(0); // saveMode
        eq.u8(0); // playerIdx
        eq.u16(66); // > 64 cap: entry #0 expired equip, #1 expired unequip, #2..64 padding, #65 ignored by cap
        eq.u8(3);
        eq.u32(expiredItem.uid);
        eq.u8(0xff);
        eq.u32(expiredEquipped.uid);
        for (let i = 0; i < 63; i++) {
          eq.u8(99); // invalid slot no-op
          eq.u32(0);
        }
        eq.u8(5);
        eq.u32(extraValid.uid); // index 65 >= 64 -> must be ignored
        chA.send(eq);
        await chA.waitOpcode(197);
        expect(srv54.db.getInventoryItem(a.character.id, validItem.uid)!.equip_slot).toBe(3);
        expect(srv54.db.getInventoryItem(a.character.id, expiredItem.uid)!.equip_slot).toBe(0xff);
        expect(srv54.db.getInventoryItem(a.character.id, expiredEquipped.uid)!.equip_slot).toBe(0xff);
        expect(srv54.db.getInventoryItem(a.character.id, extraValid.uid)!.equip_slot).toBe(0xff);

        // (7) C->S 285 rejects extending timed item past ~100-year maxExpireMs cap (status=1)
        const farExp = Date.now() + 36_495 * 86_400_000;
        const farItem = srv54.db.addInventoryItem(a.character.id, 4010, 1, farExp);
        const lucciBeforeExt = srv54.db.getCharacterById(a.character.id)!.lucci;
        const ext = PacketWriter.withOpcode(285, 2);
        ext.u32(farItem.uid);
        chA.send(ext);
        const p200Ext = await chA.waitOpcode(200);
        expect(p200Ext.reader.u8()).toBe(1);
        expect(srv54.db.getCharacterById(a.character.id)!.lucci).toBe(lucciBeforeExt);
        expect(srv54.db.getInventoryItem(a.character.id, farItem.uid)!.expire_ms).toBe(farExp);

        // (8) C->S 287 rejects playerIdx=1 on a 1P session without renaming 1P or consuming card
        const renameCardId = srv54.world.getShopItemIdsByRole("rename_card")[0]!;
        const renameCard = srv54.db.addInventoryItem(a.character.id, renameCardId, 1, 0);
        const ren = PacketWriter.withOpcode(287, 2);
        ren.u8(1); // 2P slot does not exist on 1P session
        ren.str("HackedName");
        ren.str("");
        chA.send(ren);
        const p213 = await chA.waitOpcode(213);
        expect(p213.reader.u8()).toBe(0);
        expect(p213.reader.u8()).toBe(1);
        expect(srv54.db.getCharacterById(a.character.id)!.nickname).toBe("P54Alice");
        expect(srv54.db.getInventoryItem(a.character.id, renameCard.uid)).not.toBeNull();

        // (9) C->S 284 safely handles oversized (>64-char) coupon code
        const cpn = PacketWriter.withOpcode(284, 2);
        cpn.str("X".repeat(200));
        cpn.str("P54Alice");
        chA.send(cpn);
        const p205 = await chA.waitOpcode(205);
        expect(p205.reader.u8()).not.toBe(0);
      } finally {
        chA.close();
      }

      // (10) adminCli bounds: itemId > MAX_U32 rejected, --days clamped to 36500 (inspect succeeds), reset-password > 128 rejected
      await expect(runAdminCommand(srv54.db, ["give-item", "P54Alice", "5000000000"])).rejects.toThrow(/Invalid itemId/);
      await expect(runAdminCommand(srv54.db, ["create-coupon", "BIGID", "5000000000"])).rejects.toThrow(/Invalid itemId/);
      const grantOut = await runAdminCommand(srv54.db, ["give-item", "P54Alice", "4020", "--days", "999999999"]);
      expect(grantOut).toContain("days=36500");
      const inspectOut = await runAdminCommand(srv54.db, ["inspect", "P54Alice"]);
      expect(inspectOut).toContain("itemId=4020");
      const couponOut = await runAdminCommand(srv54.db, ["create-coupon", "LONG54", "4020", "--days", "999999999"]);
      expect(couponOut).toContain("days=36500");
      await expect(runAdminCommand(srv54.db, ["reset-password", "p54a", "z".repeat(129)])).rejects.toThrow(/too long/i);
    } finally {
      srv54.stop();
    }
  });

  test("71) Phase 55: cross-channel roomChannelId lookup in room.ts & UDP relay, idempotent login UDP close, 2P maxPlayers=1 room expand, multi-socket cleanupSession, CS 67 PK ACL, CS 307..309 1P pIdx, CS 65 gender, CS 43/44 replyIdx, DB master/coupon/couple guards", async () => {
    // (1) startLoginUdpProbe().close() is idempotent (double-close never throws)
    const probe = await startLoginUdpProbe("127.0.0.1", 0);
    probe.close();
    expect(() => probe.close()).not.toThrow();

    const baseCfg = loadConfig({
      bindHost: "127.0.0.1",
      publicIp: "127.0.0.1",
      loginPort: 0,
      loginUdpPort: 0,
      channelPort: 0,
      shopPort: 0,
      squarePort: 0,
      udpRelayPort: 0,
      dbPath: ":memory:",
      assetsDir: "..",
      argon2MemoryKb: 1024,
      argon2TimeCost: 1,
      extraMaps: [
        {
          id: 9551,
          code: 9551,
          themeType: 0,
          name: "SoloTestMap",
          desc: "max 1",
          fileName: "map01",
          themeFile: "theme01",
          rgbColor: 0,
          modeFlags: 1,
          minPlayers: 1,
          maxPlayers: 1,
        },
      ],
    });
    const sqDef = {
      id: 99,
      name: "秘密花園55",
      serverGroup: 0,
      channelType: 120,
      maxUsers: 200,
      minLevel: 0,
      maxLevel: 999,
      port: 0,
      isSquare: true,
    };
    const ch0 = baseCfg.channels.find((c) => !c.isSquare)!;
    baseCfg.channels = [ch0, sqDef];

    const srv55 = await startBnbServer(baseCfg);
    try {
      const a = await srv55.db.createAccount("p55a", "pw55", "P55Alice", 0);
      const b = await srv55.db.createAccount("p55b", "pw55", "P55Bob", 1);
      const c = await srv55.db.createAccount("p55c", "pw55", "P55Carol", 0);
      const d = await srv55.db.createAccount("p55d", "pw55", "P55Dave", 1);

      // (2) DB guards: removeGuildMember refuses guild master (grade 1); redeemCoupon clamps legacy qty=0/days=9999999; breakCouple atomic
      const g = srv55.db.createGuild(a.character.id, "P55Guild", "intro", "notice", "P55")!;
      expect(srv55.db.removeGuildMember(g.id, "P55Alice")).toBeNull();
      expect(srv55.db.getCharacterById(a.character.id)!.guild_id).toBe(g.id);
      srv55.db.db
        .query("INSERT INTO coupons (code, item_id, quantity, days, max_uses, used_count) VALUES (?, ?, 0, 9999999, 5, 0)")
        .run("LEGACY55", 4001);
      const red = srv55.db.redeemCoupon(a.account.id, a.character.id, "LEGACY55");
      expect(red.ok).toBe(true);
      if (red.ok) {
        expect(red.item.quantity).toBe(1);
        expect(red.days).toBe(36_500);
        expect(() => new Date(red.item.expire_ms).toISOString()).not.toThrow();
      }
      expect(srv55.db.createCouple(c.character.id, d.character.id, 1)).toBe(true);
      expect(srv55.db.breakCouple(c.character.id)).toBe(d.character.id);
      expect(srv55.db.breakCouple(c.character.id)).toBeNull();

      const sendC6 = (cli: TestClient, username: string, authKey: number, p2?: { user: string; key: number }) => {
        const w = PacketWriter.withOpcode(6, 2);
        w.u8(p2 ? 2 : 1);
        w.str(username);
        w.u32(authKey);
        if (p2) {
          w.str(p2.user);
          w.u32(p2.key);
        }
        w.u32(0);
        w.u8(0);
        w.u32(0);
        w.u32(0);
        cli.send(w);
      };

      const tokA = srv55.world.issueAuthToken({
        accountId: a.account.id,
        charId: a.character.id,
        username: "p55a",
        nickname: "P55Alice",
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });
      const tokB = srv55.world.issueAuthToken({
        accountId: b.account.id,
        charId: b.character.id,
        username: "p55b",
        nickname: "P55Bob",
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });
      const tokBSq = srv55.world.issueAuthToken({
        accountId: b.account.id,
        charId: b.character.id,
        username: "p55b",
        nickname: "P55Bob",
        targetChannelId: sqDef.id,
        targetChannelType: sqDef.channelType,
      });
      const tokC = srv55.world.issueAuthToken({
        accountId: c.account.id,
        charId: c.character.id,
        username: "p55c",
        nickname: "P55Carol",
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });
      const tokD = srv55.world.issueAuthToken({
        accountId: d.account.id,
        charId: d.character.id,
        username: "p55d",
        nickname: "P55Dave",
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });

      const chA = await TestClient.open(srv55.ports.channelTcp);
      const shopA = await TestClient.open(srv55.ports.shopTcp);
      const chB = await TestClient.open(srv55.ports.channelTcp);
      const chCD = await TestClient.open(srv55.ports.channelTcp);
      let sqB: TestClient | null = null;
      let udpA: dgram.Socket | null = null;
      let udpB: dgram.Socket | null = null;
      try {
        sendC6(chA, "p55a", tokA.authKey);
        await chA.waitOpcode(78);
        sendC6(shopA, "p55a", tokA.authKey);
        await shopA.waitOpcode(78);
        sendC6(chB, "p55b", tokB.authKey);
        await chB.waitOpcode(78);
        sendC6(chCD, "p55c", tokC.authKey, { user: "p55d", key: tokD.authKey });
        await chCD.waitOpcode(78);

        // (3) Multi-socket cleanupSession: closing Alice's secondary shop socket MUST preserve Bob's pending proposal & guild invite
        const prop = PacketWriter.withOpcode(307, 2);
        prop.u8(0);
        prop.str("P55Bob");
        prop.str("stay");
        prop.u8(1);
        chA.send(prop);
        await chA.waitOpcode(253);
        await chB.waitOpcode(251);

        const gInv = PacketWriter.withOpcode(354, 2);
        gInv.str("P55Alice");
        gInv.str("P55Bob");
        chA.send(gInv);
        await chB.waitOpcode(311);

        const bobSess = srv55.world.findOnlineOnService(b.character.id, "channel")!;
        expect(bobSess.pendingProposals.has(b.character.id)).toBe(true);
        expect(bobSess.pendingGuildInvite?.fromCharId).toBe(a.character.id);

        shopA.close();
        await Bun.sleep(40);
        // Alice is still online on channel -> pending proposal & guild invite survive!
        expect(bobSess.pendingProposals.has(b.character.id)).toBe(true);
        expect(bobSess.pendingGuildInvite?.fromCharId).toBe(a.character.id);

        // (4) CS 307/308/309 reject out-of-bounds playerIdx=1 on 1P sessions
        const badReply = PacketWriter.withOpcode(308, 2);
        badReply.u8(1); // 1P session has no slot 1
        badReply.u8(1);
        chB.send(badReply);
        await Bun.sleep(30);
        expect(srv55.db.getCouple(b.character.id)).toBeNull();
        expect(bobSess.pendingProposals.has(b.character.id)).toBe(true); // untouched!

        // Now accept legitimately as slot 0, then verify CS 309 playerIdx=1 does NOT break 1P's couple
        const okReply = PacketWriter.withOpcode(308, 2);
        okReply.u8(0);
        okReply.u8(1);
        chB.send(okReply);
        await chB.waitOpcode(252);
        await chA.waitOpcode(252);
        expect(srv55.db.getCouple(a.character.id)).not.toBeNull();

        const badBreak = PacketWriter.withOpcode(309, 2);
        badBreak.u8(1);
        chA.send(badBreak);
        await Bun.sleep(30);
        expect(srv55.db.getCouple(a.character.id)).not.toBeNull();

        const badProp = PacketWriter.withOpcode(307, 2);
        badProp.u8(2);
        badProp.str("P55Carol");
        badProp.str("nope");
        chA.send(badProp);
        await Bun.sleep(30);
        expect(srv55.world.findOnlineOnService(c.character.id, "channel")!.pendingProposals.size).toBe(0);

        // (5) CS 65 normalizes gender (0xff -> 0, 1 -> 1); CS 43/44 clamp out-of-range replyIdx to 0 on 1P
        const sp = PacketWriter.withOpcode(65, 2);
        sp.u8(0);
        sp.str("P55Alice");
        sp.str("");
        sp.u8(0xff);
        sp.str("TW");
        sp.u8(0);
        sp.str("a@example.com");
        sp.str("hi");
        chA.send(sp);
        await chA.waitOpcode(21);
        expect(srv55.db.getCharacterById(a.character.id)!.gender).toBe(0);

        const qAdv = PacketWriter.withOpcode(43, 2);
        qAdv.u8(1); // 1P session has no playerIdx=1 -> replyIdx should be 0
        qAdv.u32(1);
        qAdv.u32(1);
        chA.send(qAdv);
        expect((await chA.waitOpcode(248)).reader.u8()).toBe(0);

        const qDone = PacketWriter.withOpcode(44, 2);
        qDone.u8(1);
        qDone.u32(1);
        qDone.u32(0);
        chA.send(qDone);
        expect((await chA.waitOpcode(248)).reader.u8()).toBe(0);

        // (6) 2P session creating battle (CS 75) & practice (CS 80) rooms on maxPlayers=1 custom map seats BOTH 1P & 2P
        const mk75 = PacketWriter.withOpcode(75, 2);
        mk75.str("2POnSoloMap");
        mk75.str("");
        mk75.u8(0); // mode
        mk75.u8(2); // pCnt=2
        mk75.u8(0);
        mk75.u8(1);
        mk75.u32(9551);
        chCD.send(mk75);
        const r82 = (await chCD.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const cdRoomId = r82.u16();
        const cdRoom = srv55.world.getRoom(ch0.id, cdRoomId)!;
        expect(cdRoom.maxPlayers).toBe(2);
        expect(srv55.world.countRoomPlayers(cdRoom)).toBe(2);

        const mk80 = PacketWriter.withOpcode(80, 2);
        mk80.u8(2);
        mk80.u8(0);
        mk80.u8(1);
        mk80.u32(9551);
        chCD.send(mk80);
        const r90 = (await chCD.waitOpcode(90)).reader;
        expect(r90.u8()).toBe(0);
        const prRoomId = r90.u16();
        const prRoom = srv55.world.getRoom(ch0.id, prRoomId)!;
        expect(prRoom.maxPlayers).toBe(2);
        expect(srv55.world.countRoomPlayers(prRoom)).toBe(2);
        chCD.send(PacketWriter.withOpcode(78, 2));
        await Bun.sleep(30);

        // (7) Cross-channel Square PK room: CS 67 ACL, room.ts roomChannelId lookup, kick/leave stage="square", UDP relay
        const pkRoom = srv55.world.createRoom({
          channelId: ch0.id,
          channelType: ch0.channelType,
          kind: "battle",
          title: "PrivatePK55",
          password: "",
          gameMode: 0,
          roomOption: 0,
          mapId: 1,
        })!;
        srv55.world.squareReservedRooms.set(`${pkRoom.roomId}:${pkRoom.roomKey}`, {
          channelId: ch0.id,
          allowedCharIds: new Set([a.character.id, b.character.id]),
          createdAt: Date.now(),
        });

        // Uninvited stranger C on same channel gets S->C 86(0) on CS 67
        const q67Bad = PacketWriter.withOpcode(67, 2);
        q67Bad.u16(pkRoom.roomId);
        q67Bad.u32(pkRoom.roomKey);
        chCD.send(q67Bad);
        expect((await chCD.waitOpcode(86)).reader.u8()).toBe(0);

        // Authorized participant A gets S->C 86(1) on CS 67
        const q67Ok = PacketWriter.withOpcode(67, 2);
        q67Ok.u16(pkRoom.roomId);
        q67Ok.u32(pkRoom.roomKey);
        chA.send(q67Ok);
        expect((await chA.waitOpcode(86)).reader.u8()).toBe(1);

        // A joins PK room on channel; B connects to Square (ch 99) and joins PK room cross-channel (roomChannelId=ch0.id)
        const joinA = PacketWriter.withOpcode(76, 2);
        joinA.u16(pkRoom.roomId);
        joinA.u32(pkRoom.roomKey);
        joinA.u8(0);
        joinA.u8(1);
        joinA.u8(0);
        chA.send(joinA);
        expect((await chA.waitOpcode(83)).reader.u8()).toBe(0);

        chB.close();
        await Bun.sleep(20);
        sqB = await TestClient.open(srv55.ports.squareTcp);
        sendC6(sqB, "p55b", tokBSq.authKey);
        await sqB.waitOpcode(327);
        const joinBSq = PacketWriter.withOpcode(76, 2);
        joinBSq.u16(pkRoom.roomId);
        joinBSq.u32(pkRoom.roomKey);
        joinBSq.u8(0);
        joinBSq.u8(1);
        joinBSq.u8(0);
        sqB.send(joinBSq);
        expect((await sqB.waitOpcode(83)).reader.u8()).toBe(0);

        const sqBSess = srv55.world.findOnlineOnService(b.character.id, "square")!;
        expect(sqBSess.channelId).toBe(sqDef.id);
        expect(sqBSess.roomChannelId).toBe(ch0.id);

        // room.ts getSessionRoom / getHostRoom resolve cross-channel roomChannelId correctly
        const rdyW = new PacketWriter();
        rdyW.u8(1);
        handleToggleReady(srv55.world, sqBSess, new PacketReader(rdyW.toBytes()));
        expect(pkRoom.slots[sqBSess.slotIdx]!.ready).toBe(true);

        const teamW = new PacketWriter();
        teamW.u8((0 << 4) | 3);
        handleChangeTeam(srv55.world, sqBSess, new PacketReader(teamW.toBytes()));
        expect(pkRoom.slots[sqBSess.slotIdx]!.teamId).toBe(3);

        // Temporarily make sqB host to verify getHostRoom also uses roomChannelId
        const origHost = pkRoom.hostSlot;
        pkRoom.hostSlot = sqBSess.slotIdx;
        const titleW = new PacketWriter();
        titleW.str("RenamedBySqHost");
        titleW.str("");
        handleUpdateRoomTitle(srv55.world, sqBSess, new PacketReader(titleW.toBytes()));
        expect(pkRoom.title).toBe("RenamedBySqHost");
        pkRoom.hostSlot = origHost;

        // UDP P2P relay forwards datagrams between channel peer A and cross-channel Square PK peer B
        udpA = dgram.createSocket("udp4");
        udpB = dgram.createSocket("udp4");
        await Promise.all([
          new Promise<void>((res) => udpA!.bind(0, "127.0.0.1", res)),
          new Promise<void>((res) => udpB!.bind(0, "127.0.0.1", res)),
        ]);
        const makeRelayFrame = (srcKey: number, dstKey: number, body: Uint8Array) => {
          const inner = new Uint8Array(8 + body.length);
          const dv = new DataView(inner.buffer);
          dv.setUint32(0, srcKey, false);
          dv.setUint32(4, dstKey, false);
          inner.set(body, 8);
          return encodeMtUdpFrame(inner);
        };
        const relayPort = srv55.ports.udpRelay;
        // Register both peers via type=4 keep-alive
        udpA.send(makeRelayFrame(tokA.authKey, 0, new Uint8Array([4])), relayPort, "127.0.0.1");
        udpB.send(makeRelayFrame(tokBSq.authKey, 0, new Uint8Array([4])), relayPort, "127.0.0.1");
        await Bun.sleep(25);
        const receivedByB = new Promise<Uint8Array>((resolve, reject) => {
          const t = setTimeout(() => reject(new Error("UDP relay timeout for Square PK peer")), 1000);
          udpB!.once("message", (msg) => {
            clearTimeout(t);
            resolve(new Uint8Array(msg.buffer, msg.byteOffset, msg.byteLength));
          });
        });
        udpA.send(makeRelayFrame(tokA.authKey, tokBSq.authKey, new Uint8Array([9, 0x55, 0xaa])), relayPort, "127.0.0.1");
        const decoded = decodeMtUdpFrame(await receivedByB);
        expect(decoded).toEqual(new Uint8Array([9, 0x55, 0xaa]));

        // Host A kicks sqB (CS 91) -> sqB.stage returns to "square" (NOT "lobby")
        const kick = PacketWriter.withOpcode(91, 2);
        kick.u32(tokBSq.authKey);
        chA.send(kick);
        await sqB.waitOpcode(112);
        expect(sqBSess.roomId).toBeNull();
        expect(sqBSess.stage).toBe("square");

        // Re-join and call handleLeaveRoom on square socket -> stage stays "square"
        const joinBSq2 = PacketWriter.withOpcode(76, 2);
        joinBSq2.u16(pkRoom.roomId);
        joinBSq2.u32(pkRoom.roomKey);
        joinBSq2.u8(0);
        joinBSq2.u8(1);
        joinBSq2.u8(0);
        sqB.send(joinBSq2);
        expect((await sqB.waitOpcode(83)).reader.u8()).toBe(0);
        handleLeaveRoom(srv55.world, sqBSess);
        expect(sqBSess.roomId).toBeNull();
        expect(sqBSess.stage).toBe("square");
      } finally {
        udpA?.close();
        udpB?.close();
        sqB?.close();
        chCD.close();
        chB.close();
        shopA.close();
        chA.close();
      }
    } finally {
      srv55.stop();
    }
  });

  test("72) Phase 56: zero-cap writer growth, negative socket.write() stream guard, empty-env config fallbacks, game.ts nextBombId wrap, CS 113 empty-slot drop, CS 129/143/154/156/159 slot ownership, truncated CS 154 subType=4 & idle checkAndSettleMatch", async () => {
    // (1) PacketWriter(0) and SmartStreamWriter(0) expand cleanly without infinite loop
    const pw0 = new PacketWriter(0);
    pw0.u32(0x12345678);
    expect(pw0.toBytes().length).toBe(4);
    const sw0 = new SmartStreamWriter(0);
    sw0.u32(42);
    expect(sw0.toRaw().length).toBe(4);

    // (2) ClientSession closes cleanly instead of queueing data.subarray(-1) when socket.write() returns -1
    let endCalls = 0;
    const fakeSock = {
      remoteAddress: "127.0.0.1",
      write: () => -1,
      end: () => {
        endCalls++;
      },
    } as unknown as Socket<SessionSocketData>;
    const badSess = new ClientSession("channel", fakeSock, 0);
    badSess.send(PacketWriter.withOpcode(18, 3));
    expect(badSess.closed).toBe(true);
    expect(badSess.queuedTxBytes).toBe(0);
    expect(endCalls).toBe(1);

    // (3) loadConfig() treats empty/whitespace BNB_BIND_HOST / BNB_DB_PATH / BNB_ASSETS_DIR / BNB_LOG_FORMAT as unset
    const savedEnv = {
      BNB_BIND_HOST: process.env.BNB_BIND_HOST,
      BNB_DB_PATH: process.env.BNB_DB_PATH,
      BNB_ASSETS_DIR: process.env.BNB_ASSETS_DIR,
      BNB_LOG_FORMAT: process.env.BNB_LOG_FORMAT,
    };
    try {
      process.env.BNB_BIND_HOST = "   ";
      process.env.BNB_DB_PATH = "";
      process.env.BNB_ASSETS_DIR = "  ";
      process.env.BNB_LOG_FORMAT = "  ";
      const cfgEmpty = loadConfig();
      expect(cfgEmpty.bindHost).toBe("0.0.0.0");
      expect(cfgEmpty.dbPath).toBe("data/bnb_tw34.db");
      expect(cfgEmpty.assetsDir).toBe("..");
      expect(cfgEmpty.logFormat).toBe("text");

      process.env.BNB_LOG_FORMAT = " JSON ";
      expect(loadConfig().logFormat).toBe("json");
    } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // (4) Battle invariants inside an ephemeral server
    const srv56 = await startBnbServer(
      loadConfig({
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        dbPath: ":memory:",
        assetsDir: "..",
        argon2MemoryKb: 1024,
        argon2TimeCost: 1,
      }),
    );
    try {
      const ch0 = srv56.config.channels[0]!;
      const host = await srv56.db.createAccount("p56h", "pw56", "P56Host", 0);
      const guest = await srv56.db.createAccount("p56g", "pw56", "P56Guest", 1);
      const tokH = srv56.world.issueAuthToken({
        accountId: host.account.id,
        charId: host.character.id,
        username: "p56h",
        nickname: "P56Host",
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });
      const tokG = srv56.world.issueAuthToken({
        accountId: guest.account.id,
        charId: guest.character.id,
        username: "p56g",
        nickname: "P56Guest",
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });
      const sendC6 = (cli: TestClient, u: string, k: number) => {
        const w = PacketWriter.withOpcode(6, 2);
        w.u8(1);
        w.str(u);
        w.u32(k);
        w.u32(0);
        w.u8(0);
        w.u32(0);
        w.u32(0);
        cli.send(w);
      };

      const cliH = await TestClient.open(srv56.ports.channelTcp);
      const cliG = await TestClient.open(srv56.ports.channelTcp);
      try {
        sendC6(cliH, "p56h", tokH.authKey);
        await cliH.waitOpcode(78);
        sendC6(cliG, "p56g", tokG.authKey);
        await cliG.waitOpcode(78);

        const mk = PacketWriter.withOpcode(75, 2);
        mk.str("P56Room");
        mk.str("");
        mk.u8(0);
        mk.u8(1);
        mk.u8(0);
        mk.u32(1);
        cliH.send(mk);
        const r82 = (await cliH.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const roomId = r82.u16();
        const roomKey = r82.u32();
        const room = srv56.world.getRoom(ch0.id, roomId)!;

        // checkAndSettleMatch returns false while room.isPlaying === false
        expect(checkAndSettleMatch(srv56.world, room, true)).toBe(false);
        expect(room.matchSettled).toBe(false);

        const jn = PacketWriter.withOpcode(76, 2);
        jn.u16(roomId);
        jn.u32(roomKey);
        jn.u8(0);
        jn.u8(1);
        jn.u8(1);
        cliG.send(jn);
        expect((await cliG.waitOpcode(83)).reader.u8()).toBe(0);

        // Start match
        cliH.send(PacketWriter.withOpcode(93, 2));
        await cliH.waitOpcode(115);
        await cliG.waitOpcode(115);
        cliH.send(PacketWriter.withOpcode(130, 2));
        cliG.send(PacketWriter.withOpcode(130, 2));
        await cliH.waitOpcode(137);
        await cliG.waitOpcode(137);

        // (5) nextBombId wraps 0xFFFE -> 1 across CS 132 / CS 140 / CS 134 (never enters 0xFFFF sentinel)
        room.nextBombId = 0xfffe;
        const drop = PacketWriter.withOpcode(132, 2);
        drop.u16(room.mapSeq);
        drop.u16(room.mapCode);
        drop.u8(1);
        drop.u8(1);
        drop.u8(2);
        drop.u8(3);
        cliH.send(drop);
        await cliH.waitOpcode(172);
        expect(room.nextBombId).toBe(1);

        room.nextBombId = 0xfffe;
        const brick = PacketWriter.withOpcode(134, 2);
        brick.u8(1);
        brick.u32(10);
        brick.u32(0);
        brick.u8(4);
        brick.u8(5);
        cliH.send(brick);
        await cliH.waitOpcode(173);
        expect(room.nextBombId).toBe(1);

        room.nextBombId = 0xfffe;
        const cap = PacketWriter.withOpcode(140, 2);
        cap.u8(0); // host slot
        cap.u8(0); // tileCnt
        cap.u8(1); // objCnt
        cap.u8(1);
        cap.u8(6);
        cap.u8(7);
        cliH.send(cap);
        await cliH.waitOpcode(182);
        expect(room.nextBombId).toBe(1);

        // (6) CS 113 targeting empty slot 5 is dropped; guest spoofing host slot 0 on CS 129/143/154/156/159 is dropped;
        //     truncated CS 154 subType=4 (missing u16 cnt) is dropped; valid guest own-slot (1) succeeds with marker order.
        const emptyEvt = PacketWriter.withOpcode(113, 2);
        emptyEvt.u8((2 << 4) | 5); // subType=2 (trap) on empty slot 5
        emptyEvt.u16(10);
        emptyEvt.u16(20);
        cliH.send(emptyEvt);

        const spoof129 = PacketWriter.withOpcode(129, 2);
        spoof129.u8(0); // host slot spoofed by guest
        spoof129.u8(9);
        spoof129.u8(9);
        cliG.send(spoof129);

        const spoof143 = PacketWriter.withOpcode(143, 2);
        spoof143.u8(0);
        spoof143.u8(1);
        spoof143.u8(2);
        spoof143.u8(3);
        cliG.send(spoof143);

        const spoof156 = PacketWriter.withOpcode(156, 2);
        spoof156.u16(0);
        spoof156.u16(1);
        spoof156.u16(1);
        cliG.send(spoof156);

        const spoof159 = PacketWriter.withOpcode(159, 2);
        spoof159.u8(0);
        spoof159.u16(1);
        spoof159.u16(2);
        cliG.send(spoof159);

        const spoof154 = PacketWriter.withOpcode(154, 2);
        spoof154.u16(0);
        spoof154.u16(1);
        cliG.send(spoof154);

        const trunc154 = PacketWriter.withOpcode(154, 2);
        trunc154.u16(1); // guest's own slot, but subType=4 missing mandatory u16 cnt!
        trunc154.u16(4);
        cliG.send(trunc154);

        // Send a legitimate own-slot CS 129 (slot 1) and CS 154 (slot 1, subType=4, cnt=0) right after — must arrive first!
        const ok129 = PacketWriter.withOpcode(129, 2);
        ok129.u8(1);
        ok129.u8(7);
        ok129.u8(3);
        cliG.send(ok129);
        const r157 = (await cliH.waitOpcode(157)).reader;
        expect(r157.u8()).toBe(1);
        expect(r157.u8()).toBe(7);
        expect(r157.u8()).toBe(3);

        const ok154 = PacketWriter.withOpcode(154, 2);
        ok154.u16(1);
        ok154.u16(4);
        ok154.u16(0);
        cliG.send(ok154);
        const r278 = (await cliH.waitOpcode(278)).reader;
        expect(r278.u16()).toBe(1);
        expect(r278.u16()).toBe(4);
        expect(r278.u16()).toBe(0);

        // Confirm valid own-slot CS 143 / 156 / 159 echo slot=1 (none of the earlier spoofed slot=0 packets leaked)
        const ok143 = PacketWriter.withOpcode(143, 2);
        ok143.u8(1);
        ok143.u8(5);
        ok143.u8(6);
        ok143.u8(7);
        cliG.send(ok143);
        expect((await cliH.waitOpcode(183)).reader.u8()).toBe(1);

        const ok156 = PacketWriter.withOpcode(156, 2);
        ok156.u16(1);
        ok156.u16(2);
        ok156.u16(9);
        cliG.send(ok156);
        expect((await cliH.waitOpcode(272)).reader.u16()).toBe(1);

        const ok159 = PacketWriter.withOpcode(159, 2);
        ok159.u8(1);
        ok159.u16(3);
        ok159.u16(4);
        cliG.send(ok159);
        expect((await cliH.waitOpcode(279)).reader.u8()).toBe(1);

        // And send valid CS 113 trap on slot 1 -> must be slot 1 (empty slot 5 was dropped!)
        const ok113 = PacketWriter.withOpcode(113, 2);
        ok113.u8((2 << 4) | 1);
        ok113.u16(11);
        ok113.u16(22);
        cliG.send(ok113);
        expect((await cliH.waitOpcode(147)).reader.u8()).toBe((2 << 4) | 1);
      } finally {
        cliG.close();
        cliH.close();
      }
    } finally {
      srv56.stop();
    }
  });

  test("73) Phase 57: ZIP bounds & empty deflate, inspectClientAssets error capture, Connect FramingError, session flushPending/sendConnect, bool env & NaN starterItems, externalConfig qty>=1, smokeProbe host, NDJSON logger integrity, game tick skew / dead & settled CS 107 / short CS 134", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");

    // Helper to build a minimal single-member ZIP archive with customizable header fields
    const buildSyntheticZip = (opts: {
      name: string;
      method: number;
      compressedSize: number;
      uncompressedSize: number;
      localHeaderOffsetOverride?: number;
      truncateCdBy?: number;
      payload?: Uint8Array;
    }): Uint8Array => {
      const nameBytes = new TextEncoder().encode(opts.name);
      const data = opts.payload ?? new Uint8Array(0);
      const lh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(8, opts.method, true);
      ldv.setUint32(18, opts.compressedSize, true);
      ldv.setUint32(22, opts.uncompressedSize, true);
      ldv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);

      const cdOffset = lh.length + data.length;
      const fullCd = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(fullCd.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(10, opts.method, true);
      cdv.setUint32(20, opts.compressedSize, true);
      cdv.setUint32(24, opts.uncompressedSize, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint32(42, opts.localHeaderOffsetOverride ?? 0, true);
      fullCd.set(nameBytes, 46);
      const cd = opts.truncateCdBy ? fullCd.subarray(0, fullCd.length - opts.truncateCdBy) : fullCd;

      const eocd = new Uint8Array(22);
      const edv = new DataView(eocd.buffer);
      edv.setUint32(0, 0x06054b50, true);
      edv.setUint16(8, 1, true);
      edv.setUint16(10, 1, true);
      edv.setUint32(12, cd.length, true);
      edv.setUint32(16, cdOffset, true);

      const out = new Uint8Array(lh.length + data.length + cd.length + eocd.length);
      out.set(lh, 0);
      out.set(data, lh.length);
      out.set(cd, cdOffset);
      out.set(eocd, cdOffset + cd.length);
      return out;
    };

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bnb-p57-"));
    try {
      // (1) packArchive ZIP boundary & empty-deflate checks
      const emptyDeflateZip = path.join(tmpDir, "empty-deflate.zip");
      fs.writeFileSync(
        emptyDeflateZip,
        buildSyntheticZip({ name: "Fx.idd", method: 8, compressedSize: 0, uncompressedSize: 16 }),
      );
      await expect(readZipMemberSlice(emptyDeflateZip, "Fx.idd", -1, 0)).rejects.toThrow(/Invalid ZIP slice bounds/);
      await expect(readZipMemberSlice(emptyDeflateZip, "Fx.idd", 0, 1.5)).rejects.toThrow(/Invalid ZIP slice bounds/);
      await expect(readZipMemberSlice(emptyDeflateZip, "Fx.idd", 0, 4)).rejects.toThrow(/empty deflate stream/);
      await expect(readZipMemberSlices(emptyDeflateZip, "Fx.idd", [{ offset: 0, length: 4 }])).rejects.toThrow(
        /empty deflate stream/,
      );

      const truncCdZip = path.join(tmpDir, "trunc-cd.zip");
      fs.writeFileSync(
        truncCdZip,
        buildSyntheticZip({ name: "Fx.idd", method: 0, compressedSize: 0, uncompressedSize: 0, truncateCdBy: 2 }),
      );
      await expect(readZipMemberSlice(truncCdZip, "Fx.idd", 0, 1)).rejects.toThrow(/Truncated ZIP central directory/);

      const badLhZip = path.join(tmpDir, "bad-lh.zip");
      fs.writeFileSync(
        badLhZip,
        buildSyntheticZip({
          name: "Fx.idd",
          method: 0,
          compressedSize: 4,
          uncompressedSize: 4,
          localHeaderOffsetOverride: 99999,
        }),
      );
      await expect(readZipMemberSlice(badLhZip, "Fx.idd", 0, 4)).rejects.toThrow(/local header out of range/);

      const overrunDataZip = path.join(tmpDir, "overrun.zip");
      fs.writeFileSync(
        overrunDataZip,
        buildSyntheticZip({ name: "Fx.idd", method: 8, compressedSize: 5000, uncompressedSize: 16 }),
      );
      await expect(readZipMemberSlice(overrunDataZip, "Fx.idd", 0, 4)).rejects.toThrow(/data range exceeds file size/);

      // (2) inspectClientAssets captures corrupt Fx.idd.zip in report.errors instead of throwing
      const assetDir = path.join(tmpDir, "assets");
      fs.mkdirSync(assetDir);
      const entryName = new TextEncoder().encode("Attr/BomberAttr");
      const plainIdx = new Uint8Array(12 + 4 + entryName.length + 16);
      const idv = new DataView(plainIdx.buffer);
      idv.setUint32(0, 0, true); // v15 marker
      idv.setUint32(4, 15, true); // version 15
      idv.setUint32(8, 1, true); // count = 1
      idv.setUint32(12, entryName.length, true);
      plainIdx.set(entryName, 16);
      const metaOff = 16 + entryName.length;
      idv.setUint32(metaOff, 0, true); // offset
      idv.setUint32(metaOff + 4, 8, true); // size
      idv.setUint32(metaOff + 8, 0, true); // key
      idv.setUint32(metaOff + 12, 0, true); // crc
      fs.writeFileSync(path.join(assetDir, "Fx.idx"), encryptPackIndex(plainIdx, PACK_KEY_FX));
      fs.writeFileSync(path.join(assetDir, "Fx.idd.zip"), new Uint8Array([1, 2, 3, 4])); // invalid zip
      const assetReport = await inspectClientAssets(assetDir);
      expect(assetReport.ok).toBe(false);
      expect(assetReport.errors.some((e) => e.includes("Fx data (zip):"))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // (3) tryDecodeConnectFrame throws FramingError on len=0 or initKey>15; ClientFrameCodec clears rxBuf
    const validLead = computeLeadByte(SC_LEAD_BASE, 40, 3);
    expect(() => tryDecodeConnectFrame(new Uint8Array([validLead, 0, 0]))).toThrow(FramingError);
    const badKeyLead = computeLeadByte(SC_LEAD_BASE, 40, 20);
    expect(() => tryDecodeConnectFrame(new Uint8Array([badKeyLead, 0, 2, 0xaa, 0xbb]))).toThrow(FramingError);
    const cfc = new ClientFrameCodec();
    expect(() => cfc.pushServerBytes(new Uint8Array([badKeyLead, 0, 2, 0xaa, 0xbb]))).toThrow(FramingError);
    // rxBuf must be cleared so a subsequent valid Connect frame decodes cleanly
    const goodFrame = encodeConnectFrame(new Uint8Array([0, 1, 2, 3]), 5, 40);
    const decoded = cfc.pushServerBytes(goodFrame);
    expect(decoded.length).toBe(1);
    expect(decoded[0]!.isConnect).toBe(true);
    expect(Array.from(decoded[0]!.payload)).toEqual([0, 1, 2, 3]);

    // (4) ClientSession: sendConnect no-op when closed; flushPending closes on written < 0 (keeps open on 0)
    let writeCalls = 0;
    let closeCalls = 0;
    let nextWriteReturn = 0;
    const mockSock = {
      remoteAddress: "127.0.0.1",
      write(_data: Uint8Array): number {
        writeCalls++;
        return nextWriteReturn;
      },
      end(): void {
        closeCalls++;
      },
      terminate(): void {
        closeCalls++;
      },
    } as unknown as Socket<SessionSocketData>;

    const closedSess = new ClientSession("login", mockSock, 2);
    closedSess.close();
    const seqBefore = closedSess.codec.scSeq;
    const keyBefore = closedSess.codec.sessionKey;
    closedSess.sendConnect(99, "hi");
    expect(writeCalls).toBe(0);
    expect(closedSess.codec.scSeq).toBe(seqBefore);
    expect(closedSess.codec.sessionKey).toBe(keyBefore);

    const drainSess = new ClientSession("channel", mockSock, 0);
    nextWriteReturn = 0; // backpressure: queues frame, stays open
    drainSess.sendEmpty(10);
    expect(drainSess.closed).toBe(false);
    expect(drainSess.queuedTxBytes).toBeGreaterThan(0);
    drainSess.flushPending(); // still 0 -> stays open & queued
    expect(drainSess.closed).toBe(false);
    expect(drainSess.queuedTxBytes).toBeGreaterThan(0);
    nextWriteReturn = -1; // socket error on drain -> MUST close & drop queue
    drainSess.flushPending();
    expect(drainSess.closed).toBe(true);
    expect(drainSess.queuedTxBytes).toBe(0);
    expect(closeCalls).toBeGreaterThanOrEqual(2);

    // (5) config.ts: case/whitespace-insensitive boolean env vars + NaN/Infinity starterItems rejection
    const savedEnv = {
      BNB_AUTO_REGISTER: process.env.BNB_AUTO_REGISTER,
      BNB_VERBOSE: process.env.BNB_VERBOSE,
      BNB_ENABLE_CHAT_FILTER: process.env.BNB_ENABLE_CHAT_FILTER,
      BNB_SEED_WELCOME_COUPON: process.env.BNB_SEED_WELCOME_COUPON,
    };
    try {
      process.env.BNB_AUTO_REGISTER = "  FALSE ";
      process.env.BNB_VERBOSE = " TRUE\r";
      process.env.BNB_ENABLE_CHAT_FILTER = "   ";
      process.env.BNB_SEED_WELCOME_COUPON = "False";
      const cfgBool = loadConfig({ dbPath: ":memory:" });
      expect(cfgBool.autoRegister).toBe(false);
      expect(cfgBool.verbose).toBe(true);
      expect(cfgBool.enableChatFilter).toBe(false);
      expect(cfgBool.seedWelcomeCoupon).toBe(false);
    } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    expect(() =>
      loadConfig({ dbPath: ":memory:", starterItems: [{ itemId: Number.NaN, quantity: 1 }] }),
    ).toThrow(RangeError);
    expect(() =>
      loadConfig({ dbPath: ":memory:", starterItems: [{ itemId: 1001, quantity: Number.POSITIVE_INFINITY }] }),
    ).toThrow(RangeError);

    // (6) externalConfig.ts: rejects extraShopItems quantity: 0
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          extraShopItems: [
            { itemId: 99001, category: 1, name: "Zero", price: 100, currency: "lucci", quantity: 0 },
          ],
        }),
        3840,
        3842,
      ),
    ).toThrow(/quantity must be an integer in \[1, 65535\]/);

    // (7) smokeProbe.ts: rejects blank --host / --metrics-host and trims valid values
    expect(() => parseSmokeCliArgs(["--host", "   "], {})).toThrow(/Invalid --host/);
    expect(() => parseSmokeCliArgs(["--metrics-host", ""], {})).toThrow(/Invalid --metrics-host/);
    const trimmedSmoke = parseSmokeCliArgs(["--host", " 10.1.2.3 ", "--metrics-host", " ::1 "], {});
    expect(trimmedSmoke.options.host).toBe("10.1.2.3");
    expect(trimmedSmoke.options.metricsHost).toBe("::1");

    // (8) util/logger.ts: NDJSON preserves canonical ts/level/event and survives throwing toJSON()
    const origLog = console.log;
    const captured: string[] = [];
    console.log = (...args: unknown[]) => {
      captured.push(args.map(String).join(" "));
    };
    try {
      const jl = createLogger({ format: "json", verbose: false });
      jl.info("real.event", { ts: "spoof-ts", level: "debug", event: "spoof.event", user: "alice" });
      jl.info("bad.payload", {
        boom: {
          toJSON() {
            throw new Error("boom");
          },
        },
      });
    } finally {
      console.log = origLog;
    }
    expect(captured.length).toBe(2);
    const parsed0 = JSON.parse(captured[0]!) as Record<string, unknown>;
    expect(parsed0.level).toBe("info");
    expect(parsed0.event).toBe("real.event");
    expect(parsed0.ts).not.toBe("spoof-ts");
    expect(parsed0.user).toBe("alice");
    const parsed1 = JSON.parse(captured[1]!) as Record<string, unknown>;
    expect(parsed1.level).toBe("info");
    expect(parsed1.event).toBe("bad.payload");
    expect(parsed1.error).toBe("unserializable log payload");

    // (9) game.ts: backward clock skew clamped to 0, dead/settled CS 107 dropped, truncated CS 134 dropped
    const srv57 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "..",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        autoRegister: false,
      }),
    );
    try {
      const ch0 = srv57.config.channels[0]!;
      const hAcc = await srv57.db.createAccount("p57host", "pass123", "p57host", 0);
      const gAcc = await srv57.db.createAccount("p57guest", "pass123", "p57guest", 1);
      const hTok = srv57.world.issueAuthToken({
        accountId: hAcc.account.id,
        charId: hAcc.character.id,
        username: "p57host",
        nickname: "p57host",
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });
      const gTok = srv57.world.issueAuthToken({
        accountId: gAcc.account.id,
        charId: gAcc.character.id,
        username: "p57guest",
        nickname: "p57guest",
        targetChannelId: ch0.id,
        targetChannelType: ch0.channelType,
      });

      const expectNoOpLocal = async (cli: TestClient, opcode: number, ms = 40): Promise<void> => {
        let got = false;
        try {
          await cli.waitOpcode(opcode, ms);
          got = true;
        } catch {
          // expected timeout
        }
        expect(got).toBe(false);
      };

      const cliH = await TestClient.open(srv57.ports.channelTcp);
      const cliG = await TestClient.open(srv57.ports.channelTcp);
      try {
        const enterCh = (cli: TestClient, user: string, key: number) => {
          const w = PacketWriter.withOpcode(6, 2);
          w.u8(1);
          w.str(user);
          w.u32(key);
          w.u32(0);
          w.u8(0);
          w.u32(0);
          w.u32(0);
          cli.send(w);
        };
        enterCh(cliH, "p57host", hTok.authKey);
        await cliH.waitOpcode(78);
        enterCh(cliG, "p57guest", gTok.authKey);
        await cliG.waitOpcode(78);

        const mk = PacketWriter.withOpcode(75, 2);
        mk.str("P57Room");
        mk.str("");
        mk.u8(0);
        mk.u8(1);
        mk.u8(0);
        mk.u32(1);
        cliH.send(mk);
        const r82 = (await cliH.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const roomId = r82.u16();
        const roomKey = r82.u32();
        const room = srv57.world.getRoom(ch0.id, roomId)!;

        const jn = PacketWriter.withOpcode(76, 2);
        jn.u16(roomId);
        jn.u32(roomKey);
        jn.u8(0);
        jn.u8(1);
        jn.u8(1);
        cliG.send(jn);
        expect((await cliG.waitOpcode(83)).reader.u8()).toBe(0);

        cliH.send(PacketWriter.withOpcode(93, 2));
        await cliH.waitOpcode(115);
        await cliG.waitOpcode(115);
        cliH.send(PacketWriter.withOpcode(130, 2));
        cliG.send(PacketWriter.withOpcode(130, 2));
        await cliH.waitOpcode(137);
        await cliG.waitOpcode(137);

        // Simulate backward NTP jump (matchStartedAt 60s in the future) -> serverTickMs clamped to 0!
        room.matchStartedAt = Date.now() + 60_000;

        const pb = PacketWriter.withOpcode(107, 2);
        pb.u16(1);
        pb.u8(0);
        pb.u32(101);
        pb.u8(2);
        pb.u8(3);
        pb.u8(0);
        pb.u8(1);
        cliH.send(pb);
        const sc140 = await cliG.waitOpcode(140);
        await cliH.waitOpcode(140); // drain host's own broadcast copy of bomb 101
        sc140.reader.u16(); // mapSeq
        sc140.reader.u8(); // ownerSlot
        sc140.reader.u32(); // clientBombId
        sc140.reader.u32(); // serverBombId
        expect(sc140.reader.u32()).toBe(0); // clamped (not ~4294907296)!

        const drop = PacketWriter.withOpcode(132, 2);
        drop.u16(1);
        drop.u16(1);
        drop.u8(1);
        drop.u8(5);
        drop.u8(2);
        drop.u8(4);
        cliH.send(drop);
        const sc172 = await cliG.waitOpcode(172);
        sc172.reader.u16();
        sc172.reader.u16();
        sc172.reader.u8();
        expect(sc172.reader.u32()).toBe(0);

        const wave = PacketWriter.withOpcode(131, 2);
        wave.u8(1);
        cliH.send(wave);
        const sc171 = await cliG.waitOpcode(171);
        sc171.reader.u32(); // seed
        sc171.reader.u32(); // timeLimitSec
        expect(sc171.reader.u32()).toBe(0);

        // Truncated CS 134 (0, 1, 2 bytes) dropped -> no free Lucci at tile (0, 0)
        const lucciBefore = srv57.db.getCharacterById(hAcc.character.id)!.lucci;
        cliH.send(PacketWriter.withOpcode(134, 2)); // 0 B
        const b1 = PacketWriter.withOpcode(134, 2);
        b1.u8(1);
        cliH.send(b1); // 1 B
        const b2 = PacketWriter.withOpcode(134, 2);
        b2.u8(1);
        b2.u8(0);
        cliH.send(b2); // 2 B
        await expectNoOpLocal(cliG, 173, 40);
        expect(srv57.db.getCharacterById(hAcc.character.id)!.lucci).toBe(lucciBefore);

        // Valid full CS 134 awards brick reward and broadcasts SC 173
        const bOk = PacketWriter.withOpcode(134, 2);
        bOk.u8(1);
        bOk.u32(10);
        bOk.u32(0);
        bOk.u8(0);
        bOk.u8(0);
        cliH.send(bOk);
        await cliG.waitOpcode(173);
        expect(srv57.db.getCharacterById(hAcc.character.id)!.lucci).toBe(lucciBefore + 10);

        // Dead slot CS 107 dropped (no SC 140)
        room.slots[1]!.alive = false;
        const deadBomb = PacketWriter.withOpcode(107, 2);
        deadBomb.u16(1);
        deadBomb.u8(1);
        deadBomb.u32(202);
        deadBomb.u8(5);
        deadBomb.u8(5);
        deadBomb.u8(0);
        deadBomb.u8(1);
        cliG.send(deadBomb);
        await expectNoOpLocal(cliH, 140, 40);

        // Post-settlement CS 107 dropped even for alive host slot
        room.matchSettled = true;
        const settledBomb = PacketWriter.withOpcode(107, 2);
        settledBomb.u16(1);
        settledBomb.u8(0);
        settledBomb.u32(303);
        settledBomb.u8(1);
        settledBomb.u8(1);
        settledBomb.u8(0);
        settledBomb.u8(1);
        cliH.send(settledBomb);
        await expectNoOpLocal(cliG, 140, 40);
      } finally {
        cliG.close();
        cliH.close();
      }
    } finally {
      srv57.stop();
    }
  });

  test("74) Phase 58: codec NaN/negative/invalid-Date guards, structs u8/u16 cap & date guard, Square-first channel fallback, same-account dual-token dupe kick, closed session metrics/capacity, nextRoundId wrap, expired reservation sweep, detached CS 390, full-channel CS 380 & structured NDJSON runtime logs", async () => {
    // (1) PacketWriter / SmartStreamWriter / PacketReader edge guards
    const pwNeg = new PacketWriter(3, -5);
    pwNeg.u16(0x1234).zeros(-3).zeros(Number.NaN).systemTime(new Date(Number.NaN));
    const prNeg = new PacketReader(pwNeg.toBytes(), 3);
    expect(prNeg.u16()).toBe(0x1234);
    expect(Array.from(prNeg.systemTime())).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(prNeg.remaining).toBe(0);

    const pwNan = new PacketWriter(3, Number.NaN);
    pwNan.u8(7);
    expect(new PacketReader(pwNan.toBytes(), 3).u8()).toBe(7);

    const sswNan = new SmartStreamWriter(Number.NaN);
    sswNan.u32(42);
    expect(sswNan.toRaw().length).toBe(4);
    const ssrCheck = new SmartStreamReader(sswNan.toRaw());
    expect(() => ssrCheck.raw(Number.NaN)).toThrow(RangeError);
    expect(ssrCheck.u32()).toBe(42);

    expect(unixMsToOleDate(Number.NaN)).toBe(0);
    expect(unixMsToOleDate(Number.POSITIVE_INFINITY)).toBe(0);
    expect(oleDateToUnixMs(Number.NaN)).toBe(0);
    expect(oleDateToUnixMs(Number.NEGATIVE_INFINITY)).toBe(0);

    const prCheck = new PacketReader(new Uint8Array([1, 2, 3, 4]), 0);
    expect(() => prCheck.raw(Number.NaN)).toThrow(RangeError);
    expect(() => prCheck.raw(1.5)).toThrow(RangeError);
    expect(() => prCheck.raw(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(prCheck.offset).toBe(0);
    prCheck.offset = Number.NaN;
    expect(prCheck.offset).toBe(0);
    prCheck.seek(Number.POSITIVE_INFINITY);
    expect(prCheck.offset).toBe(0);
    prCheck.seek(2.9);
    expect(prCheck.offset).toBe(2);

    // (2) structs.ts u8 length capping & non-finite date formatting
    const accW = new PacketWriter(0, 64);
    const manyEquips = Array.from({ length: 260 }, (_, i) => ({ itemId: 1000 + i, paramA: 0, paramB: 0 }));
    writeSlotAccessory(accW, { equips: manyEquips });
    const accR = new PacketReader(accW.toBytes(), 0);
    accR.u16(); // unknownHeader
    expect(accR.u8()).toBe(0); // shorts
    const eqCnt = accR.u8();
    expect(eqCnt).toBe(255); // capped instead of wrapping 260 -> 4!
    for (let i = 0; i < eqCnt; i++) {
      accR.u32();
      accR.u32();
      accR.u32();
    }
    accR.u8();
    accR.u8();
    accR.u32();
    expect(accR.u8()).toBe(0);
    expect(accR.remaining).toBe(0);

    const stW = new PacketWriter(0, 64);
    const manyStock = Array.from({ length: 260 }, (_, i) => ({ itemId: i + 1 }));
    writeStockContainer(stW, 500, manyStock);
    const stR = new PacketReader(stW.toBytes(), 0);
    expect(stR.u32()).toBe(500);
    expect(stR.u8()).toBe(255); // capped at 255 matching exact body length
    expect(stR.remaining).toBe(255 * 20);

    expect(formatDateStr(Number.NaN)).toBe("1970-01-01");
    expect(formatDateTimeTw(Number.POSITIVE_INFINITY)).toBe("1970-01-01 00:00");

    // (3) Live server with Square at channels[0] + battle channel at channels[1], JSON verbose logger
    const capturedLogs: string[] = [];
    const origLog = console.log;
    console.log = (...args: unknown[]) => {
      capturedLogs.push(args.map(String).join(" "));
    };
    const srv58 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "..",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        autoRegister: false,
        logFormat: "json",
        verbose: true,
        channels: [
          {
            id: 99,
            name: "廣場先排",
            serverGroup: 0,
            channelType: 120,
            maxUsers: 100,
            minLevel: 0,
            maxLevel: 999,
            port: 0,
            isSquare: true,
          },
          {
            id: 2,
            name: "自由對戰",
            serverGroup: 0,
            channelType: 1,
            maxUsers: 2,
            minLevel: 0,
            maxLevel: 999,
            port: 0,
          },
        ],
      }),
    );
    try {
      // (3a) nextRoundNumber wraps cleanly 0xFFFF_FFFF -> 1 (never 0 or > u32)
      (srv58.world as unknown as { nextRoundId: number }).nextRoundId = 0xffff_ffff;
      expect(srv58.world.nextRoundNumber()).toBe(0xffff_ffff);
      expect(srv58.world.nextRoundNumber()).toBe(1);

      // (3b) reapOrphanRooms sweeps expired squareReservedRooms even when room is occupied/gone
      const now = Date.now();
      srv58.world.squareReservedRooms.set("9:999999", {
        channelId: 2,
        allowedCharIds: new Set([1]),
        createdAt: now - SQUARE_RESERVATION_TTL_MS - 1_000,
      });
      srv58.world.squareReservedRooms.set("10:1000000", {
        channelId: 2,
        allowedCharIds: new Set([1]),
        createdAt: now,
      });
      srv58.world.reapOrphanRooms(60_000, now);
      expect(srv58.world.squareReservedRooms.has("9:999999")).toBe(false);
      expect(srv58.world.squareReservedRooms.has("10:1000000")).toBe(true);
      srv58.world.squareReservedRooms.clear();

      // (3c) CS 6 with Square targetChannelId falls back to channels[1] (non-Square), NOT channels[0] (Square)!
      const aAcc = await srv58.db.createAccount("p58a", "pass123", "p58a", 0);
      const bAcc = await srv58.db.createAccount("p58b", "pass123", "p58b", 1);
      // Issue TWO distinct tokens for p58a to test same-account different-authKey duplicate kick
      const tokA1 = srv58.world.issueAuthToken({
        accountId: aAcc.account.id,
        charId: aAcc.character.id,
        username: "p58a",
        nickname: "p58a",
        targetChannelId: 99, // Square sentinel
        targetChannelType: 120,
      });
      const tokA2 = srv58.world.issueAuthToken({
        accountId: aAcc.account.id,
        charId: aAcc.character.id,
        username: "p58a",
        nickname: "p58a",
        targetChannelId: 2,
        targetChannelType: 1,
      });
      const tokB = srv58.world.issueAuthToken({
        accountId: bAcc.account.id,
        charId: bAcc.character.id,
        username: "p58b",
        nickname: "p58b",
        targetChannelId: 99,
        targetChannelType: 120,
      });

      const sendC6 = (cli: TestClient, u: string, k: number) => {
        const w = PacketWriter.withOpcode(6, 2);
        w.u8(1);
        w.str(u);
        w.u32(k);
        w.u32(0);
        w.u8(0);
        w.u32(0);
        w.u32(0);
        cli.send(w);
      };

      const chA1 = await TestClient.open(srv58.ports.channelTcp);
      const chA2 = await TestClient.open(srv58.ports.channelTcp);
      const sqA = await TestClient.open(srv58.ports.squareTcp);
      const sqB = await TestClient.open(srv58.ports.squareTcp);
      try {
        // Fallback from Square channel #99 (channels[0]) -> battle channel #2 (channels[1])!
        sendC6(chA1, "p58a", tokA1.authKey);
        await chA1.waitOpcode(78);
        const sessA1 = [...srv58.world.sessions].find(
          (s) => s.service === "channel" && s.primary?.authKey === tokA1.authKey,
        )!;
        expect(sessA1.channelId).toBe(2);

        // Send an unhandled opcode to trigger structured NDJSON log in router.ts
        chA1.send(PacketWriter.withOpcode(999, 2));

        // Second socket with DIFFERENT authKey for SAME account MUST kick chA1 on channel service!
        sendC6(chA2, "p58a", tokA2.authKey);
        await chA2.waitOpcode(78);
        expect(sessA1.closed).toBe(true);
        expect(srv58.world.countChannelUsers(2)).toBe(1);

        // getMetricsSnapshot skips closed sessions
        const ghostSess = new ClientSession("channel", {
          remoteAddress: "127.0.0.1",
          write: () => 0,
          end: () => {},
          terminate: () => {},
        } as unknown as Socket<SessionSocketData>);
        ghostSess.close();
        srv58.world.sessions.add(ghostSess);
        const snapBefore = srv58.world.getMetricsSnapshot();
        srv58.world.sessions.delete(ghostSess);
        const snapAfter = srv58.world.getMetricsSnapshot();
        expect(snapBefore.sessions).toBe(snapAfter.sessions);
        expect(snapBefore.sessionsByService.channel).toBe(snapAfter.sessionsByService.channel);

        // (3d) Square CS 380 returns S->C 351 code=1 when all 255 room slots are full (no hang!)
        sendC6(sqA, "p58a", tokA2.authKey);
        await sqA.waitOpcode(327);
        sendC6(sqB, "p58b", tokB.authKey);
        await sqB.waitOpcode(327);
        const slotA = [...srv58.world.squarePlayers.values()].find((sp) => sp.charId === aAcc.character.id)!.slotIdx;
        const slotB = [...srv58.world.squarePlayers.values()].find((sp) => sp.charId === bAcc.character.id)!.slotIdx;

        // Fill all 255 room IDs on channel #2 with active rooms (createdAt=now so reaper won't reclaim)
        const ch2Rooms = srv58.world.getChannelRooms(2);
        for (let id = 1; id <= 255; id++) {
          srv58.world.createRoom({
            channelId: 2,
            channelType: 1,
            kind: "battle",
            title: `Full${id}`,
            password: "",
            gameMode: 0,
            roomOption: 0,
            mapId: 1,
          });
        }
        expect(ch2Rooms.size).toBe(255);

        const chall = PacketWriter.withOpcode(379, 2);
        chall.u16(slotA);
        chall.u16(slotB);
        sqA.send(chall);
        await sqB.waitOpcode(350);

        const accPk = PacketWriter.withOpcode(380, 2);
        accPk.u16(slotB);
        accPk.u16(slotA);
        accPk.u8(0); // accept
        sqB.send(accPk);
        const r351 = (await sqB.waitOpcode(351)).reader;
        expect(r351.u16()).toBe(slotB);
        expect(r351.u8()).toBe(1); // code 1 instead of code 0 hang when channel has 0 free room IDs!
        ch2Rooms.clear();

        // (3e) Square socket that already left Square (CS 368) CANNOT trigger CS 390 room shortcut
        sqA.send(PacketWriter.withOpcode(368, 2));
        await sqB.waitOpcode(331);
        sqA.send(PacketWriter.withOpcode(390, 2));
        let got352 = false;
        try {
          await sqA.waitOpcode(352, 40);
          got352 = true;
        } catch {
          // expected
        }
        expect(got352).toBe(false);
        expect(ch2Rooms.size).toBe(0);
      } finally {
        chA1.close();
        chA2.close();
        sqA.close();
        sqB.close();
      }
    } finally {
      srv58.stop();
      console.log = origLog;
    }

    // (4) Every single verbose runtime log emitted under logFormat="json" is valid NDJSON!
    expect(capturedLogs.length).toBeGreaterThan(0);
    const events = new Set<string>();
    for (const line of capturedLogs) {
      const obj = JSON.parse(line) as { event?: string; level?: string; ts?: string };
      expect(typeof obj.ts).toBe("string");
      expect(typeof obj.level).toBe("string");
      if (obj.event) events.add(obj.event);
    }
    expect(events.has("tcp.connected")).toBe(true);
    expect(events.has("packet.unhandled")).toBe(true);
  });

  test("75) Phase 59: DB NaN/overflow/pagination/guild-master/rename guards, catalog u16 cap, writeU*At bounds, adminCli safety & login SC 4/12/CS 5 + getRoom leak fix", async () => {
    // (1) PacketWriter.writeU8At / writeU16At / writeU32At bounds & NaN protection
    const pw = PacketWriter.withOpcode(42, 3);
    pw.u8(1).u16(2).u32(3);
    expect(() => pw.writeU8At(-1, 9)).toThrow(RangeError);
    expect(() => pw.writeU8At(Number.NaN, 9)).toThrow(RangeError);
    expect(() => pw.writeU8At(1.5, 9)).toThrow(RangeError);
    expect(() => pw.writeU8At(pw.length, 9)).toThrow(RangeError);
    expect(() => pw.writeU16At(Number.NaN, 0x1234)).toThrow(RangeError); // must NOT coerce NaN -> offset 0 opcode!
    expect(() => pw.writeU16At(pw.length - 1, 0x1234)).toThrow(RangeError);
    expect(() => pw.writeU32At(pw.length - 3, 0xdeadbeef)).toThrow(RangeError);
    pw.writeU8At(2, 0x77).writeU16At(3, 0x3456).writeU32At(5, 0x11223344);
    const pr = new PacketReader(pw.toBytes(), 3);
    expect(pr.u16()).toBe(42); // opcode intact
    expect(pr.u8()).toBe(0x77);
    expect(pr.u16()).toBe(0x3456);
    expect(pr.u32()).toBe(0x11223344);

    // (2) Catalog SmartStream u16 cap (> 65535 entries never wraps header mod 65536)
    const manyPkgs = Array.from({ length: 65_540 }, (_, i) => ({
      packageItemId: 8001,
      childItemId: 1001 + (i % 3),
      repeatCount: 1,
      flags: 0,
    }));
    const pkgStream = encodePackageMapStream(manyPkgs);
    const decPkg = decodeSmartStream(pkgStream.encoded);
    const psr = new SmartStreamReader(decPkg.raw);
    expect(psr.u16()).toBe(0xffff);
    expect(psr.remaining).toBe(0xffff * 16);

    // (3) GameDatabase NaN/overflow/atomicity/master-grade/rename/pagination/prune guards
    const db59 = new GameDatabase(":memory:", {
      seedWelcomeCoupon: false,
      argon2MemoryKb: Number.NaN,
      argon2TimeCost: Number.POSITIVE_INFINITY,
      starterLucci: Number.NaN,
      starterCash: Number.NEGATIVE_INFINITY,
      expPerLevel: Number.NaN,
      starterItems: [
        { itemId: Number.NaN, quantity: 5 },
        { itemId: 1001, quantity: Number.NaN },
      ],
    });
    try {
      const a = await db59.createAccount("p59_a", "pass1234", "P59Alice", 0);
      const b = await db59.createAccount("p59_b", "pass1234", "P59Bob", 1);
      expect(a.character.lucci).toBe(50_000);
      expect(a.account.cash_balance).toBe(10_000);
      const invA = db59.getInventory(a.character.id);
      expect(invA.length).toBe(1);
      expect(invA[0]!.item_id).toBe(1001);
      expect(invA[0]!.quantity).toBe(1);

      // adjustCash / adjustLucci ignore NaN/Infinity and saturate extreme finite deltas to 0..MAX_U32
      expect(db59.adjustCash(a.account.id, Number.NaN)).toBe(10_000);
      expect(db59.adjustCash(a.account.id, Number.POSITIVE_INFINITY)).toBe(10_000);
      expect(db59.adjustCash(a.account.id, Number.MAX_SAFE_INTEGER)).toBe(MAX_U32);
      expect(db59.adjustCash(a.account.id, -Number.MAX_SAFE_INTEGER)).toBe(0);
      expect(db59.adjustLucci(a.character.id, Number.NaN)).toBe(50_000);
      expect(db59.adjustLucci(a.character.id, Number.NEGATIVE_INFINITY)).toBe(50_000);
      expect(db59.adjustLucci(a.character.id, Number.MAX_SAFE_INTEGER)).toBe(MAX_U32);
      expect(db59.adjustLucci(a.character.id, -Number.MAX_SAFE_INTEGER)).toBe(0);
      db59.adjustLucci(b.character.id, 10_000);

      // addCharacterExp / applyMatchReward handle NaN safely
      const expRes = db59.addCharacterExp(a.character.id, Number.NaN);
      expect(expRes?.exp).toBe(0);
      const mr = db59.applyMatchReward(a.character.id, "win", Number.NaN, Number.NaN, Number.NaN);
      expect(mr?.character.wins).toBe(1);
      expect(mr?.character.kills).toBe(0);
      expect(mr?.character.lucci).toBe(0);

      // addInventoryItem clamps invalid quantity/expireMs; consumeOneInventoryItem decrements then deletes
      const clampedInv = db59.addInventoryItem(a.character.id, 1002, 0, Number.NaN);
      expect(clampedInv.quantity).toBe(1);
      expect(clampedInv.expire_ms).toBe(0);
      const stackInv = db59.addInventoryItem(a.character.id, 1003, 2, -500);
      expect(stackInv.expire_ms).toBe(0);
      expect(db59.consumeOneInventoryItem(a.character.id, stackInv.uid)).toBe(true);
      expect(db59.getInventoryItem(a.character.id, stackInv.uid)?.quantity).toBe(1);
      expect(db59.consumeOneInventoryItem(a.character.id, stackInv.uid)).toBe(true);
      expect(db59.getInventoryItem(a.character.id, stackInv.uid)).toBeNull();

      // claimGift clamps huge timed days & bundle days to <= 36_500 (valid ISO Date)
      const hugeGift = db59.addGift(a.character.id, "GM", 2001, MAX_U32, "huge days");
      expect(db59.claimGift(a.character.id, hugeGift.id, { isTimed: true })).not.toBeNull();
      const timedRow = db59.getInventory(a.character.id).find((r) => r.item_id === 2001)!;
      expect(Number.isFinite(new Date(timedRow.expire_ms).getTime())).toBe(true);
      expect(timedRow.expire_ms - Date.now()).toBeLessThanOrEqual(36_500 * 86_400_000 + 5_000);

      // claimMarketProceeds rejects NaN/Infinity without corrupting DB; buyMarketListing handles taxBps=NaN
      const listItem = db59.addInventoryItem(a.character.id, 1002, 1, 0);
      const listing = db59.createMarketListing(a.character.id, listItem.uid, 1000, 1, 0, 3)!;
      const bought = db59.buyMarketListing(b.character.id, listing.id, Number.NaN);
      expect(bought.ok).toBe(true);
      if (bought.ok) expect(bought.tax).toBe(0);
      expect(db59.claimMarketProceeds(a.character.id, Number.NaN)).toEqual({ claimed: 0, remaining: 1000 });
      expect(db59.claimMarketProceeds(a.character.id, Number.POSITIVE_INFINITY)).toEqual({
        claimed: 0,
        remaining: 1000,
      });
      expect(db59.getClaimableMarketLucci(a.character.id)).toBe(1000);
      expect(db59.claimMarketProceeds(a.character.id, 400)).toEqual({ claimed: 400, remaining: 600 });

      // renameCharacter returns false for nonexistent charId
      expect(db59.renameCharacter(999_999, "GhostNick")).toBe(false);

      // Guild: addGuildPoints(NaN), expandGuildMemberLimit(NaN), setGuildMemberGrade master protection
      const g = db59.createGuild(a.character.id, "P59Guild", "intro", "notice", "P59")!;
      db59.addGuildMemberDirect(g.id, b.character.id);
      db59.addGuildPoints(g.id, Number.NaN);
      db59.addGuildPoints(g.id, Number.POSITIVE_INFINITY);
      expect(db59.getGuildById(g.id)?.points).toBe(0);
      expect(db59.expandGuildMemberLimit(g.id, Number.NaN)).toBeNull();
      expect(db59.setGuildMemberGrade(g.id, "P59Alice", 2)).toBe(false); // cannot demote master
      expect(db59.setGuildMemberGrade(g.id, "P59Bob", 1)).toBe(false); // cannot assign master grade
      expect(db59.setGuildMemberGrade(g.id, "P59Bob", 0)).toBe(false);
      expect(db59.setGuildMemberGrade(g.id, "P59Bob", 6)).toBe(false);
      expect(db59.setGuildMemberGrade(g.id, "P59Bob", Number.NaN)).toBe(false);
      expect(db59.setGuildMemberGrade(g.id, "P59Bob", 2)).toBe(true);

      // Pagination & prune NaN/negative bounds (never triggers SQLite LIMIT -1 / LIMIT NULL)
      expect(db59.listGuilds(Number.NaN, -1).items.length).toBe(1);
      expect(db59.getGuildMembers(g.id, Number.NaN, 0).length).toBe(1);
      expect(db59.getGuildPosts(g.id, -5, Number.NaN).items.length).toBe(0);
      expect(db59.getTopCharacters(Number.NaN).length).toBe(2);
      expect(db59.browseMarket(0, 0, Number.NaN, -1).length).toBe(0);
      db59.addReport(a.character.id, "P59Bob", 1, 0, "test");
      expect(db59.pruneOldReports(Number.NaN)).toBe(0);
      expect(db59.listReports(10).length).toBe(1);
      const memo = db59.addMemo(a.character.id, "GM", "read-me");
      db59.markMemoRead(a.character.id, memo.id);
      expect(db59.pruneOldReadMemos(Number.NaN)).toBe(0);
      expect(db59.countMemos(a.character.id)).toBe(1);

      // verifyLogin missing-character recovery uses configured starterLucci
      const customDb = new GameDatabase(":memory:", { seedWelcomeCoupon: false, starterLucci: 77_777 });
      try {
        const cAcc = await customDb.createAccount("p59_rec", "pass1234", "P59Rec", 0);
        customDb.db.query("DELETE FROM characters WHERE account_id = ?").run(cAcc.account.id);
        const recLogin = await customDb.verifyLogin("p59_rec", "pass1234", false);
        expect(recLogin.ok).toBe(true);
        if (recLogin.ok) expect(recLogin.character.lucci).toBe(77_777);
      } finally {
        customDb.close();
      }

      // (4) adminCli guards: unsafe integer rejection, coupon/memo control-char check, corrupt timestamp formatting
      await expect(runAdminCommand(db59, ["give-lucci", "P59Alice", "99999999999999999999"])).rejects.toThrow(
        /Invalid integer/,
      );
      await expect(runAdminCommand(db59, ["create-coupon", "BAD\nCODE", "1001"])).rejects.toThrow(
        /Invalid coupon code/,
      );
      await expect(runAdminCommand(db59, ["create-coupon", "A".repeat(65), "1001"])).rejects.toThrow(
        /Invalid coupon code/,
      );
      const memoClean = await runAdminCommand(db59, ["send-memo", "P59Alice", "hello\nworld", "--from", " \t\n "]);
      expect(memoClean).toContain("from GM");
      expect(db59.getMemos(a.character.id)[0]!.body).toBe("hello world");

      // Inject out-of-range JS Date timestamps (9e15) and confirm inspect / list-market / list-reports never throw
      db59.db.query("UPDATE accounts SET ban_until = 9000000000000000 WHERE id = ?").run(a.account.id);
      db59.db.query("UPDATE inventory SET expire_ms = 9000000000000000 WHERE uid = ?").run(invA[0]!.uid);
      const mBad = db59.addInventoryItem(b.character.id, 1001, 1, 0);
      const badList = db59.createMarketListing(b.character.id, mBad.uid, 500, 1, 0, 3)!;
      db59.db.query("UPDATE market_listings SET expires_at = 9000000000000000 WHERE id = ?").run(badList.id);
      db59.db.query("UPDATE reports SET created_at = 9000000000000000").run();
      expect(await runAdminCommand(db59, ["inspect", "P59Alice"])).toContain("invalid(");
      expect(await runAdminCommand(db59, ["list-market"])).toContain("invalid(");
      expect(await runAdminCommand(db59, ["list-reports"])).toContain("invalid(");
    } finally {
      db59.close();
    }

    // CLI subprocess `--help` does NOT create SQLite DB file on disk
    const helpDir = mkdtempSync(join(tmpdir(), "bnb-p59-help-"));
    try {
      const ghostDb = join(helpDir, "must_not_exist.db");
      const proc = Bun.spawnSync([process.execPath, "run", "src/tools/adminCli.ts", "--db", ghostDb, "--help"], {
        cwd: join(import.meta.dir, ".."),
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(proc.exitCode).toBe(0);
      expect(new TextDecoder().decode(proc.stdout)).toContain("BnB TW v34 GM / Admin CLI");
      expect(existsSync(ghostDb)).toBe(false);
    } finally {
      rmSync(helpDir, { recursive: true, force: true });
    }

    // (5) Live E2E: world.getRoom() no Map leak, Square-first default token, SC 4 level u16 clamp, SC 12 Square count, CS 5 closed session skip
    const cfg59 = loadConfig({
      dbPath: ":memory:",
      assetsDir: "..",
      bindHost: "127.0.0.1",
      publicIp: "127.0.0.1",
      loginPort: 0,
      loginUdpPort: 0,
      channelPort: 0,
      shopPort: 0,
      squarePort: 0,
      udpRelayPort: 0,
      metricsPort: -1,
      seedWelcomeCoupon: false,
      channels: [
        { id: 9, name: "廣場優先", serverGroup: 0, channelType: 120, maxUsers: 50, minLevel: 1, maxLevel: 999999, port: 0, isSquare: true },
        { id: 2, name: "單人實戰", serverGroup: 0, channelType: 1, maxUsers: 1, minLevel: 1, maxLevel: 999999, port: 0 },
      ],
    });
    const srv59 = await startBnbServer(cfg59);
    try {
      // getRoom on unknown channel does NOT leak empty Map entries into roomsByChannel
      expect(srv59.world.roomsByChannel.has(88888)).toBe(false);
      expect(srv59.world.getRoom(88888, 1)).toBeUndefined();
      expect(srv59.world.roomsByChannel.has(88888)).toBe(false);

      const u1 = await srv59.db.createAccount("p59_u1", "pass1234", "P59One", 0);
      const u2 = await srv59.db.createAccount("p59_u2", "pass1234", "P59Two", 0);
      // Set extreme level > 65535 directly in DB to verify SC 4 u16 clamp (65535 instead of wrap!)
      srv59.db.db.query("UPDATE characters SET level = 99999 WHERE id = ?").run(u1.character.id);

      const sqCli = await TestClient.open(srv59.ports.squareTcp);
      const lc = await TestClient.open(srv59.ports.loginTcp);
      try {
        // Put u2 into Square so world.squarePlayers.size === 1
        const tok2 = srv59.world.issueAuthToken({
          accountId: u2.account.id,
          charId: u2.character.id,
          username: u2.account.username,
          nickname: u2.character.nickname,
          targetChannelId: 9,
          targetChannelType: 120,
        });
        const sqAuth = PacketWriter.withOpcode(6, 2);
        sqAuth.u8(1).str(u2.character.nickname).u32(tok2.authKey).u32(0).u8(0).u32(0).u32(0);
        sqCli.send(sqAuth);
        await sqCli.waitOpcode(327);
        expect(srv59.world.squarePlayers.size).toBe(1);

        // Login u1 via C->S 2 -> verify SC 4 level clamped to 65535, token targets ch #2 (non-Square!), SC 12 shows Square=1
        const loginPkt = PacketWriter.withOpcode(2, 2);
        loginPkt.u8(1).encStr("p59_u1", ENC_STR_KEY_USER).encStr("pass1234", ENC_STR_KEY_PASS);
        lc.send(loginPkt);
        const r4 = (await lc.waitOpcode(4)).reader;
        expect(r4.u8()).toBe(0); // ok
        r4.u16(); // serverFlag
        expect(r4.u8()).toBe(1); // playerCount
        r4.u32(); r4.u32(); r4.u16(); r4.u16(); r4.u32();
        const authKey1 = r4.u32();
        expect(r4.str()).toBe("P59One");
        r4.u8(); // gender
        expect(r4.str()).toBe("p59_u1");
        r4.u32(); r4.u8();
        expect(r4.u16()).toBe(0xffff); // clamped from 99999 (not 34463 wrap!)
        expect(srv59.world.authTokens.get(authKey1)?.targetChannelId).toBe(2); // first !isSquare channel!

        await lc.waitOpcode(10);
        const r12 = (await lc.waitOpcode(12)).reader;
        expect(r12.u16()).toBe(2);
        expect(r12.u16()).toBe(1); // Square channel count == world.squarePlayers.size!
        expect(r12.u16()).toBe(0); // Battle channel count

        // Inject a closed ghost session in maxUsers=1 battle channel #2 -> C->S 5 must ignore s.closed!
        const fakeSock = {
          remoteAddress: "127.0.0.1",
          write: () => 0,
          end: () => {},
          data: {} as SessionSocketData,
        } as unknown as Socket<SessionSocketData>;
        const ghost = new ClientSession("channel", fakeSock, 0);
        ghost.channelId = 2;
        ghost.players = [{ authKey: 7777, account: u2.account, character: u2.character }];
        ghost.closed = true;
        srv59.world.sessions.add(ghost);

        const sel = PacketWriter.withOpcode(5, 2);
        sel.u8(1).u32(2);
        lc.send(sel);
        const r7 = (await lc.waitOpcode(7)).reader;
        expect(r7.u8()).toBe(1); // accepted despite closed ghost filling maxUsers=1!
        srv59.world.sessions.delete(ghost);
      } finally {
        sqCli.close();
        lc.close();
      }
    } finally {
      srv59.stop();
    }
  });

  test("76) Phase 60: sbox/framing integer key guards, makeMultisvr bounds, setMacro/equip_slot integer guards, closed-session TCP caps & token pruning, read-only room scans", async () => {
    // (1) sboxEnc / sboxDec / encodeConnectFrame / ServerFrameCodec reject NaN & fractional keys
    for (const badKey of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, -1, 16]) {
      expect(() => sboxEnc(badKey, 0x41)).toThrow(RangeError);
      expect(() => sboxDec(badKey, 0x41)).toThrow(RangeError);
      expect(() => encodeConnectFrame(new Uint8Array([1, 2]), badKey)).toThrow(RangeError);
      expect(() => new ServerFrameCodec(badKey)).toThrow(RangeError);
    }
    expect(sboxDec(5, sboxEnc(5, 0xab))).toBe(0xab);

    // (2) buildMultiSvrSsd rejects invalid groupIdx and > 65535 entries
    for (const badGroup of [-1, 256, 1.5, Number.NaN]) {
      expect(() => buildMultiSvrSsd([{ host: "127.0.0.1", port: 3838, groupIdx: badGroup }])).toThrow(RangeError);
    }
    const fakeTooMany = new Array<{ host: string; port: number; groupIdx: number }>(65_536);
    expect(() => buildMultiSvrSsd(fakeTooMany)).toThrow(RangeError);

    // (3) setMacro rejects NaN/fractional slotIdx without throwing SQLITE_CONSTRAINT_CHECK;
    //     buildSlotAccessoryFromInventory skips NaN/fractional equip_slot
    const db60 = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const u = await db60.createAccount("p60_u", "pass1234", "P60User", 0);
      db60.setMacro(u.character.id, Number.NaN, 1001, "bad-nan");
      db60.setMacro(u.character.id, 1.5, 1001, "bad-frac");
      db60.setMacro(u.character.id, -1, 1001, "bad-neg");
      db60.setMacro(u.character.id, 8, 1001, "bad-hi");
      db60.setMacro(u.character.id, 2, 1001, "ok-slot");
      const macros = db60.getMacros(u.character.id);
      expect(macros.filter((m) => m.text !== "").map((m) => [m.slot_idx, m.text])).toEqual([[2, "ok-slot"]]);
    } finally {
      db60.close();
    }

    const accData = buildSlotAccessoryFromInventory([
      { uid: 1, char_id: 1, item_id: 1001, equip_slot: Number.NaN, quantity: 1, custom_text: "", expire_ms: 0, flags: 0 },
      { uid: 2, char_id: 1, item_id: 1002, equip_slot: 2.5, quantity: 1, custom_text: "", expire_ms: 0, flags: 0 },
      { uid: 3, char_id: 1, item_id: 1003, equip_slot: 3, quantity: 1, custom_text: "", expire_ms: 0, flags: 0 },
    ]);
    expect(accData.equips?.map((e) => e.itemId)).toEqual([1003]);

    // (4) Closed sessions do NOT count against maxConnections / maxConnectionsPerIp,
    //     do NOT pin expired authTokens in pruneStaleAuthTokens, and read-only room list
    //     scans (sendRoomListPage) do NOT leak empty Maps into roomsByChannel.
    const srv60 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "..",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        maxConnections: 1,
        maxConnectionsPerIp: 1,
        seedWelcomeCoupon: false,
      }),
    );
    try {
      const u1 = await srv60.db.createAccount("p60_live", "pass1234", "P60Live", 0);
      const staleTok = srv60.world.issueAuthToken({
        accountId: u1.account.id,
        charId: u1.character.id,
        username: u1.account.username,
        nickname: u1.character.nickname,
        targetChannelId: 1,
        targetChannelType: 1,
      });
      staleTok.issuedAt = Date.now() - AUTH_TOKEN_TTL_MS - 10_000;

      const closedSock = {
        remoteAddress: "127.0.0.1",
        write: () => 0,
        end: () => {},
        data: {} as SessionSocketData,
      } as unknown as Socket<SessionSocketData>;
      const closedGhost = new ClientSession("login", closedSock, 0);
      closedGhost.players = [{ authKey: staleTok.authKey, account: u1.account, character: u1.character }];
      closedGhost.closed = true;
      closedGhost.channelId = 77777;
      srv60.world.sessions.add(closedGhost);

      // Expired authToken held only by a closed session MUST be pruned
      expect(srv60.world.pruneStaleAuthTokens(Date.now(), AUTH_TOKEN_TTL_MS)).toBe(1);
      expect(srv60.world.authTokens.has(staleTok.authKey)).toBe(false);

      // sendRoomListPage with negative/NaN pageIdx on unknown channel does NOT leak empty Map
      expect(srv60.world.roomsByChannel.has(77777)).toBe(false);
      sendRoomListPage(srv60.world, closedGhost, -3);
      sendRoomListPage(srv60.world, closedGhost, Number.NaN);
      expect(srv60.world.roomsByChannel.has(77777)).toBe(false);

      // Real TCP connection succeeds under maxConnections=1 & maxConnectionsPerIp=1 despite closedGhost!
      const liveCli = await TestClient.open(srv60.ports.loginTcp);
      try {
        expect(srv60.world.metrics.tcpConnectionsAccepted).toBe(1);
        expect(srv60.world.metrics.tcpConnectionsRejected).toBe(0);
      } finally {
        liveCli.close();
      }
      srv60.world.sessions.delete(closedGhost);
    } finally {
      srv60.stop();
    }
  });

  test("77) Phase 61: C->S 113 subType 0x0/0xB/0xE real CA.exe wire & consumable guards, recursive package DAG buy/gift expansion, exact Fx.idx shop keys, permanent-ban constants", async () => {
    // (1) Shared permanent-ban sentinel/threshold sanity + consumeInventoryQuantity edge cases
    expect(PERMANENT_BAN_SENTINEL_MS).toBe(Date.UTC(2099, 0, 1));
    expect(PERMANENT_BAN_SENTINEL_MS - Date.now()).toBeGreaterThan(PERMANENT_BAN_THRESHOLD_MS);
    const dbUnit = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const acc = await dbUnit.createAccount("p61_u", "pass1234", "P61Unit", 0);
      const stack = dbUnit.addInventoryItem(acc.character.id, 1001, 5, 0);
      expect(dbUnit.consumeInventoryQuantity(acc.character.id, stack.uid, 0)).toBe(0);
      expect(dbUnit.consumeInventoryQuantity(acc.character.id, stack.uid, -2)).toBe(0);
      expect(dbUnit.consumeInventoryQuantity(acc.character.id, stack.uid, 1.5)).toBe(0);
      expect(dbUnit.consumeInventoryQuantity(acc.character.id, stack.uid, Number.NaN)).toBe(0);
      expect(dbUnit.consumeInventoryQuantity(acc.character.id, stack.uid, 2)).toBe(2);
      expect(dbUnit.getInventoryItem(acc.character.id, stack.uid)?.quantity).toBe(3);
      expect(dbUnit.consumeInventoryQuantity(acc.character.id, stack.uid, 10)).toBe(3);
      expect(dbUnit.getInventoryItem(acc.character.id, stack.uid)).toBeNull();
    } finally {
      dbUnit.close();
    }

    // (2) ShopCheck built-in keys match Fx.idx directly (Item/Niddle, Item/Shield, Item/Dart)
    expect(SHOP_ITEM_MAP.get(1001)?.resourceName).toBe("Item/Niddle");
    expect(SHOP_ITEM_MAP.get(1002)?.resourceName).toBe("Item/Shield");
    expect(SHOP_ITEM_MAP.get(1003)?.resourceName).toBe("Item/Dart");

    // (3) mergeServerCatalogs rejects excessive package nesting depth (> MAX_PACKAGE_EXPAND_DEPTH)
    //     and exponential leaf fan-out (> MAX_PACKAGE_EXPAND_ITEMS)
    const deepItems = Array.from({ length: MAX_PACKAGE_EXPAND_DEPTH + 2 }, (_, idx) => ({
      itemId: 9500 + idx,
      category: 11,
      name: `DeepPkg${idx}`,
      resourceName: "Icon/Set_defaulticon",
      desc: "deep",
      price: 100,
      currency: "lucci" as const,
      quantity: 1,
      days: 0,
      marketable: false,
      sellBackLucci: 0,
    }));
    const deepPkgs = Array.from({ length: MAX_PACKAGE_EXPAND_DEPTH + 1 }, (_, idx) => ({
      packageItemId: 9500 + idx,
      childItemId: 9500 + idx + 1,
      repeatCount: 1,
      flags: 0,
    }));
    expect(() => mergeServerCatalogs({ extraShopItems: deepItems, extraPackages: deepPkgs })).toThrow(
      /exceeded max nesting depth/,
    );

    const fanoutItems = [9600, 9601, 9602].map((id) => ({
      itemId: id,
      category: 11,
      name: `Fan${id}`,
      resourceName: "Icon/Set_defaulticon",
      desc: "fanout",
      price: 100,
      currency: "lucci" as const,
      quantity: 1,
      days: 0,
      marketable: false,
      sellBackLucci: 0,
    }));
    expect(() =>
      mergeServerCatalogs({
        extraShopItems: fanoutItems,
        extraPackages: [
          { packageItemId: 9600, childItemId: 9601, repeatCount: 12, flags: 0 },
          { packageItemId: 9601, childItemId: 1001, repeatCount: Math.ceil(MAX_PACKAGE_EXPAND_ITEMS / 10), flags: 0 },
        ],
      }),
    ).toThrow(/exceeded max expanded items/);

    // (4) Boot server with nested 3-level DAG package: 9100 -> 2x 9101 + 1x 1003; 9101 -> 3x 1002 + 1x 2001
    const srv61 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "..",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        seedWelcomeCoupon: false,
        extraShopItems: [
          {
            itemId: 9100,
            category: 11,
            name: "OuterDAG",
            resourceName: "Icon/Set_defaulticon",
            desc: "outer",
            price: 1000,
            currency: "lucci",
            quantity: 1,
            days: 0,
            marketable: false,
            sellBackLucci: 0,
          },
          {
            itemId: 9101,
            category: 11,
            name: "InnerDAG",
            resourceName: "Icon/Set_defaulticon",
            desc: "inner",
            price: 500,
            currency: "lucci",
            quantity: 1,
            days: 0,
            marketable: false,
            sellBackLucci: 0,
          },
        ],
        extraPackages: [
          { packageItemId: 9100, childItemId: 9101, repeatCount: 2, flags: 0 },
          { packageItemId: 9100, childItemId: 1003, repeatCount: 1, flags: 0 },
          { packageItemId: 9101, childItemId: 1002, repeatCount: 3, flags: 0 },
          { packageItemId: 9101, childItemId: 2001, repeatCount: 1, flags: 0 },
        ],
      }),
    );
    try {
      // Direct expandPackageItems check: 2*(3x1002 + 1x2001) + 1x1003 = 9 leaf rows, zero wrapper 9100/9101
      const leaves = expandPackageItems(srv61.world.packageMap, srv61.world.shopItemMap, 9100)!;
      expect(leaves.length).toBe(9);
      expect(leaves.some((l) => l.itemId === 9100 || l.itemId === 9101)).toBe(false);
      expect(leaves.filter((l) => l.itemId === 1002).length).toBe(6);
      expect(leaves.filter((l) => l.itemId === 2001).length).toBe(2);
      expect(leaves.filter((l) => l.itemId === 1003).length).toBe(1);
      expect(expandPackageItems(srv61.world.packageMap, srv61.world.shopItemMap, 1001)).toBeNull();

      const pA = await loginAndEnterChannel(srv61, "p61_a", "pass1234");
      const pB = await loginAndEnterChannel(srv61, "p61_b", "pass1234");
      const chA = srv61.db.getCharacterByNickname("p61_a")!;
      const chB = srv61.db.getCharacterByNickname("p61_b")!;

      try {
        // Connect pA to Shop socket and buy nested package 9100 via C->S 273
        const shopA = await TestClient.open(srv61.ports.shopTcp);
        try {
          const auth = PacketWriter.withOpcode(6, 2);
          auth.u8(1);
          auth.str(chA.nickname);
          auth.u32(pA.authKey);
          auth.u32(0);
          auth.u8(0);
          auth.u32(0);
          auth.u32(0);
          shopA.send(auth);
          await shopA.waitOpcode(13);

          const before1002 = srv61.db.getInventory(chA.id).filter((r) => r.item_id === 1002).length;
          const before2001 = srv61.db.getInventory(chA.id).filter((r) => r.item_id === 2001).length;
          const before1003 = srv61.db.getInventory(chA.id).filter((r) => r.item_id === 1003).length;

          const buy = PacketWriter.withOpcode(273, 2);
          buy.u32(9100);
          buy.u32(0);
          shopA.send(buy);
          const p200 = await shopA.waitOpcode(200);
          expect(p200.reader.u8()).toBe(0); // ok

          const invAfterBuy = srv61.db.getInventory(chA.id);
          expect(invAfterBuy.some((r) => r.item_id === 9100 || r.item_id === 9101)).toBe(false);
          expect(invAfterBuy.filter((r) => r.item_id === 1002).length).toBe(before1002 + 6);
          expect(invAfterBuy.filter((r) => r.item_id === 2001).length).toBe(before2001 + 2);
          expect(invAfterBuy.filter((r) => r.item_id === 1003).length).toBe(before1003 + 1);
        } finally {
          shopA.close();
        }

        // Claim nested package 9100 gift for pB via C->S 275 popup accept
        const giftRow = srv61.db.addGift(chB.id, "GM", 9100, 1, "nested gift");
        const bBefore1002 = srv61.db.getInventory(chB.id).filter((r) => r.item_id === 1002).length;
        const bBefore2001 = srv61.db.getInventory(chB.id).filter((r) => r.item_id === 2001).length;
        const bBefore1003 = srv61.db.getInventory(chB.id).filter((r) => r.item_id === 1003).length;
        const claim = PacketWriter.withOpcode(275, 2);
        claim.u8(0); // playerIdx
        claim.u16(1); // count
        claim.u32(giftRow.id);
        claim.u32(1); // accept
        pB.chClient.send(claim);
        await pB.chClient.waitOpcode(196);
        const bInv = srv61.db.getInventory(chB.id);
        expect(bInv.some((r) => r.item_id === 9100 || r.item_id === 9101)).toBe(false);
        expect(bInv.filter((r) => r.item_id === 1002).length).toBe(bBefore1002 + 6);
        expect(bInv.filter((r) => r.item_id === 2001).length).toBe(bBefore2001 + 2);
        expect(bInv.filter((r) => r.item_id === 1003).length).toBe(bBefore1003 + 1);

        // (5) Start a 2-player battle room for C->S 113 -> S->C 147 subType 0x0, 0xB, 0xE verification
        const mk = PacketWriter.withOpcode(75, 2);
        mk.str("P61Battle");
        mk.str("");
        mk.u8(0);
        mk.u8(2);
        mk.u8(0);
        mk.u32(1);
        pA.chClient.send(mk);
        const p82 = (await pA.chClient.waitOpcode(82)).reader;
        expect(p82.u8()).toBe(0);
        const rid = p82.u16();

        const room = srv61.world.getRoom(1, rid)!;
        const jn = PacketWriter.withOpcode(76, 2);
        jn.u16(rid);
        jn.u32(room.roomKey);
        pB.chClient.send(jn);
        expect((await pB.chClient.waitOpcode(83)).reader.u8()).toBe(0);

        room.isPlaying = true;
        room.matchSettled = false;

        // Seed chA: clear existing 1001, add two split stacks (1 + 2 = 3), plus cosmetics 5001 (hat) & 5002 (flag)
        for (const r of srv61.db.getInventory(chA.id).filter((row) => row.item_id === 1001)) {
          srv61.db.deleteInventoryItem(chA.id, r.uid);
        }
        srv61.db.addInventoryItem(chA.id, 1001, 1, 0);
        srv61.db.addInventoryItem(chA.id, 1001, 2, 0);
        srv61.db.addInventoryItem(chA.id, 5001, 1, Date.now() + 86_400_000);
        srv61.db.addInventoryItem(chA.id, 5002, 1, Date.now() + 86_400_000);
        srv61.db.addInventoryItem(chA.id, 1099, 2, 0); // uncataloged permanent couple needle
        srv61.db.addInventoryItem(chA.id, 1098, 2, 0); // uncataloged permanent rescue coin
        srv61.db.addInventoryItem(chA.id, 1097, 2, Date.now() + 86_400_000); // uncataloged timed cosmetic (must NOT be consumed)

        const totalQty = (itemId: number): number =>
          srv61.db
            .getInventory(chA.id)
            .filter((r) => r.item_id === itemId)
            .reduce((s, r) => s + r.quantity, 0);

        // 5a) subType 0x0 with b0=1 (free map pickup) MUST NOT consume hat 5001 or needle 1001
        const evFree1 = PacketWriter.withOpcode(113, 2);
        evFree1.u8(0x00); evFree1.u16(10); evFree1.u16(20);
        evFree1.u8(1); evFree1.u8(0); evFree1.u8(0);
        pA.chClient.send(evFree1);
        await pA.chClient.waitOpcode(147);
        const rFree1 = (await pB.chClient.waitOpcode(147)).reader;
        expect([rFree1.u8(), rFree1.u16(), rFree1.u16(), rFree1.u8(), rFree1.u8(), rFree1.u8()]).toEqual([
          0x00, 10, 20, 1, 0, 0,
        ]);
        expect(rFree1.remaining).toBe(0);
        expect(totalQty(5001)).toBe(1);
        expect(totalQty(5002)).toBe(1);
        expect(totalQty(1001)).toBe(3);

        // 5b) subType 0x0 with b0=2 (free map pickup) MUST NOT consume flag 5002
        const evFree2 = PacketWriter.withOpcode(113, 2);
        evFree2.u8(0x00); evFree2.u16(12); evFree2.u16(24);
        evFree2.u8(2); evFree2.u8(0); evFree2.u8(0);
        pA.chClient.send(evFree2);
        await pA.chClient.waitOpcode(147);
        await pB.chClient.waitOpcode(147);
        expect(totalQty(5002)).toBe(1);

        // 5c) subType 0x0 real CA.exe shop use (shopCnt=2, u32 itemId=1001) spans both stacks (1+2 -> 1 left)
        const evShop = PacketWriter.withOpcode(113, 2);
        evShop.u8(0x00); evShop.u16(30); evShop.u16(40);
        evShop.u8(0); evShop.u8(1); evShop.u8(2); evShop.u32(1001);
        pA.chClient.send(evShop);
        await pA.chClient.waitOpcode(147);
        const rShop = (await pB.chClient.waitOpcode(147)).reader;
        expect([rShop.u8(), rShop.u16(), rShop.u16(), rShop.u8(), rShop.u8(), rShop.u8()]).toEqual([
          0x00, 30, 40, 0, 1, 2,
        ]);
        expect(rShop.remaining).toBe(0); // S->C 147 case 0 emits 3*u8 (CA.exe.c:253955)
        expect(totalQty(1001)).toBe(1);

        // 5d) Forged subType 0x0 requesting non-consumable hat (5001), timed uncataloged (1097),
        //     or more needles than owned (shopCnt=2 when 1 left) are dropped without mutating inventory
        for (const [cnt, badId] of [
          [1, 5001],
          [1, 1097],
          [2, 1001],
        ] as const) {
          const bad = PacketWriter.withOpcode(113, 2);
          bad.u8(0x00); bad.u16(1); bad.u16(2);
          bad.u8(0); bad.u8(0); bad.u8(cnt); bad.u32(badId);
          pA.chClient.send(bad);
        }
        await Bun.sleep(40);
        expect(totalQty(5001)).toBe(1);
        expect(totalQty(1097)).toBe(2);
        expect(totalQty(1001)).toBe(1);

        // 5e) subType 0xB (Couple Needle, CGOCoupleNeedleEffect): forged hat rejected; real itemId relayed (u8 + u32!) & consumed
        const badCp = PacketWriter.withOpcode(113, 2);
        badCp.u8(0xb0); badCp.u16(50); badCp.u16(60);
        badCp.u8(1); badCp.u32(5001);
        pA.chClient.send(badCp);

        const okCp = PacketWriter.withOpcode(113, 2);
        okCp.u8(0xb0); okCp.u16(50); okCp.u16(60);
        okCp.u8(1); // partnerSlot
        okCp.u32(1099); // real couple needle itemId
        pA.chClient.send(okCp);
        const rCpSelf = (await pA.chClient.waitOpcode(147)).reader;
        const rCpPeer = (await pB.chClient.waitOpcode(147)).reader;
        expect([rCpSelf.u8(), rCpSelf.u16(), rCpSelf.u16(), rCpSelf.u8(), rCpSelf.u32()]).toEqual([
          0xb0, 50, 60, 1, 1099,
        ]);
        expect(rCpSelf.remaining).toBe(0);
        expect([rCpPeer.u8(), rCpPeer.u16(), rCpPeer.u16(), rCpPeer.u8(), rCpPeer.u32()]).toEqual([
          0xb0, 50, 60, 1, 1099,
        ]);
        expect(totalQty(1099)).toBe(1);
        expect(totalQty(5001)).toBe(1);

        // 5f) subType 0xE (Rescue Coin, CGORescueCoinEffect) — all 3 real CA.exe.c:81516 formats!
        //   (i) 3-byte free coin (freeCnt=1, slot=0, shopCnt=0) -> S->C 147 `u8 0`
        const rcFree = PacketWriter.withOpcode(113, 2);
        rcFree.u8(0xe0); rcFree.u16(70); rcFree.u16(80);
        rcFree.u8(1); rcFree.u8(0); rcFree.u8(0);
        pA.chClient.send(rcFree);
        const rRcFree = (await pA.chClient.waitOpcode(147)).reader;
        await pB.chClient.waitOpcode(147);
        expect([rRcFree.u8(), rRcFree.u16(), rRcFree.u16(), rRcFree.u8()]).toEqual([0xe0, 70, 80, 0]);
        expect(rRcFree.remaining).toBe(0);
        expect(totalQty(1098)).toBe(2);

        //   (ii) 8-byte shop coin w/ voiceIdx=0xFF -> S->C 147 `u8 1, u32 1098` + DB decrement 2 -> 1
        const rcShop = PacketWriter.withOpcode(113, 2);
        rcShop.u8(0xe0); rcShop.u16(71); rcShop.u16(81);
        rcShop.u8(0); rcShop.u8(2); rcShop.u8(1); rcShop.u32(1098); rcShop.u8(0xff);
        pA.chClient.send(rcShop);
        const rRcShop = (await pA.chClient.waitOpcode(147)).reader;
        await pB.chClient.waitOpcode(147);
        expect([rRcShop.u8(), rRcShop.u16(), rRcShop.u16(), rRcShop.u8(), rRcShop.u32()]).toEqual([
          0xe0, 71, 81, 1, 1098,
        ]);
        expect(rRcShop.remaining).toBe(0);
        expect(totalQty(1098)).toBe(1);

        //   (iii) >=10-byte shop coin w/ macro voice text -> S->C 147 `u8 1, u32 1098` + DB decrement 1 -> 0
        const rcVoice = PacketWriter.withOpcode(113, 2);
        rcVoice.u8(0xe0); rcVoice.u16(72); rcVoice.u16(82);
        rcVoice.u8(0); rcVoice.u8(2); rcVoice.u8(1); rcVoice.u32(1098);
        rcVoice.u8(0); rcVoice.str("復活救我!");
        pA.chClient.send(rcVoice);
        const rRcVoice = (await pA.chClient.waitOpcode(147)).reader;
        await pB.chClient.waitOpcode(147);
        expect([rRcVoice.u8(), rRcVoice.u16(), rRcVoice.u16(), rRcVoice.u8(), rRcVoice.u32()]).toEqual([
          0xe0, 72, 82, 1, 1098,
        ]);
        expect(rRcVoice.remaining).toBe(0);
        expect(totalQty(1098)).toBe(0);

        //   (iv) Now that 1098 is depleted, a forged shop coin is dropped (no S->C 147 emitted)
        const rcEmpty = PacketWriter.withOpcode(113, 2);
        rcEmpty.u8(0xe0); rcEmpty.u16(73); rcEmpty.u16(83);
        rcEmpty.u8(0); rcEmpty.u8(2); rcEmpty.u8(1); rcEmpty.u32(1098); rcEmpty.u8(0xff);
        pA.chClient.send(rcEmpty);
        // Send sentinel subType 0x6 to verify rcEmpty was dropped before sentinel arrived
        const sentinel = PacketWriter.withOpcode(113, 2);
        sentinel.u8(0x60); sentinel.u16(99); sentinel.u16(100);
        pA.chClient.send(sentinel);
        const rSent = (await pA.chClient.waitOpcode(147)).reader;
        await pB.chClient.waitOpcode(147);
        expect([rSent.u8(), rSent.u16(), rSent.u16()]).toEqual([0x60, 99, 100]);

        room.isPlaying = false;
      } finally {
        pA.chClient.close();
        pB.chClient.close();
        await Bun.sleep(25);
      }
    } finally {
      srv61.stop();
    }
  });

  test("78) Phase 62: weighted gachaPool/eggPool + live S->C 259 preview, configurable guild expand/tier thresholds, broadcastNotice & gracefulStop drain", async () => {
    // (1) validateGuildTierThresholds & computeGuildTier
    expect(DEFAULT_GUILD_TIER_THRESHOLDS).toEqual([2_000, 10_000, 30_000, 100_000]);
    expect(validateGuildTierThresholds([10, 20, 30, 40])).toEqual([10, 20, 30, 40]);
    for (const bad of [
      [1, 2, 3],
      [1, 2, 3, 4, 5],
      [0, 10, 20, 30],
      [10, 10, 20, 30],
      [10, 30, 20, 40],
      [1.5, 2, 3, 4],
      "nope",
    ]) {
      expect(() => validateGuildTierThresholds(bad)).toThrow();
    }
    const customTiers = [10, 20, 30, 40] as const;
    expect(computeGuildTier(0, customTiers)).toBe(1);
    expect(computeGuildTier(9, customTiers)).toBe(1);
    expect(computeGuildTier(10, customTiers)).toBe(2);
    expect(computeGuildTier(20, customTiers)).toBe(3);
    expect(computeGuildTier(30, customTiers)).toBe(4);
    expect(computeGuildTier(40, customTiers)).toBe(5);

    // (2) validateAndResolveWeightedPool & deterministic pickWeightedShopItem boundaries
    const baseMerged = mergeServerCatalogs({});
    expect(validateAndResolveWeightedPool("gachaPool", [], baseMerged.shopItemMap, baseMerged.packageMap)).toBeNull();
    expect(() =>
      validateAndResolveWeightedPool("gachaPool", [{ itemId: 99999, weight: 10 }], baseMerged.shopItemMap, baseMerged.packageMap),
    ).toThrow(/unknown itemId/);
    expect(() =>
      validateAndResolveWeightedPool("gachaPool", [{ itemId: 8001, weight: 10 }], baseMerged.shopItemMap, baseMerged.packageMap),
    ).toThrow(/package wrapper/);
    expect(() =>
      validateAndResolveWeightedPool(
        "gachaPool",
        [
          { itemId: 1001, weight: 10 },
          { itemId: 1001, weight: 5 },
        ],
        baseMerged.shopItemMap,
        baseMerged.packageMap,
      ),
    ).toThrow(/duplicate itemId/);
    expect(() =>
      validateAndResolveWeightedPool("gachaPool", [{ itemId: 1001, weight: 0 }], baseMerged.shopItemMap, baseMerged.packageMap),
    ).toThrow(/weight must be an integer/);
    const tooMany = Array.from({ length: MAX_WEIGHTED_POOL_ENTRIES + 1 }, (_, i) => ({ itemId: 1001 + i, weight: 1 }));
    expect(() =>
      validateAndResolveWeightedPool("gachaPool", tooMany, baseMerged.shopItemMap, baseMerged.packageMap),
    ).toThrow(/exceeds max entries/);

    const resolvedPool = validateAndResolveWeightedPool(
      "gachaPool",
      [
        { itemId: 1001, weight: 2 },
        { itemId: 2002, weight: 3 },
        { itemId: 5001, weight: 5 },
      ],
      baseMerged.shopItemMap,
      baseMerged.packageMap,
    )!;
    expect(resolvedPool.totalWeight).toBe(10);
    expect(pickWeightedShopItem(resolvedPool, baseMerged.shopItems, () => 0).itemId).toBe(1001);
    expect(pickWeightedShopItem(resolvedPool, baseMerged.shopItems, () => 1).itemId).toBe(1001);
    expect(pickWeightedShopItem(resolvedPool, baseMerged.shopItems, () => 2).itemId).toBe(2002);
    expect(pickWeightedShopItem(resolvedPool, baseMerged.shopItems, () => 4).itemId).toBe(2002);
    expect(pickWeightedShopItem(resolvedPool, baseMerged.shopItems, () => 5).itemId).toBe(5001);
    expect(pickWeightedShopItem(resolvedPool, baseMerged.shopItems, () => 9).itemId).toBe(5001);

    // (3) Strict externalConfig JSON whitelist & loadConfig override bounds
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ gachaPool: [{ itemId: 1001, weight: 10, extra: 1 }] }), 3840, 3842),
    ).toThrow(/Unknown key gachaPool\[0\]\.extra/);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({ eggPool: [{ itemId: 1001, weight: 1 }, { itemId: 1001, weight: 2 }] }),
        3840,
        3842,
      ),
    ).toThrow(/Duplicate itemId 1001 in root\.eggPool/);
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ guildTierThresholds: [100, 50, 200, 300] }), 3840, 3842),
    ).toThrow(/strictly ascending/);
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ economy: { guildExpandStep: 0 } }), 3840, 3842),
    ).toThrow();
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ economy: { guildMaxMemberLimit: 49 } }), 3840, 3842),
    ).toThrow();
    for (const badStep of [0, 101, 1.5, Number.NaN]) {
      expect(() => loadConfig({ economy: { guildExpandStep: badStep } })).toThrow(RangeError);
    }
    for (const badMax of [49, 501, 75.5, Number.NaN]) {
      expect(() => loadConfig({ economy: { guildMaxMemberLimit: badMax } })).toThrow(RangeError);
    }

    // (4) Offline check-config prints guild & prizePools lines for config.example.json
    const chk = runCheckConfig("config.example.json");
    expect(chk).toContain("guild         : expand=+10 max=100 tiers=[2000,10000,30000,100000]");
    expect(chk).toContain("prizePools    : gacha=5 items (w=100) egg=5 items (w=100)");

    // (5) Live E2E server with custom gachaPool, eggPool, guildExpandStep=15, guildMaxMemberLimit=70, guildTierThresholds=[10,20,30,40]
    const srv62 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "..",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        seedWelcomeCoupon: false,
        economy: { guildExpandStep: 15, guildMaxMemberLimit: 70 },
        guildTierThresholds: [10, 20, 30, 40],
        gachaPool: [{ itemId: 2002, weight: 100 }],
        eggPool: [
          { itemId: 2003, weight: 70 },
          { itemId: 5001, weight: 30 },
        ],
      }),
    );
    try {
      const u = await loginAndEnterChannel(srv62, "p62_u", "pass1234");
      const ch = srv62.db.getCharacterByNickname("p62_u")!;
      // Login socket (should NOT receive broadcastNotice)
      const loginSock = await TestClient.open(srv62.ports.loginTcp);
      try {
        // 5a) C->S 316 -> S->C 259 emits exact configured eggPool entries
        u.chClient.send(PacketWriter.withOpcode(316, 2));
        const p259 = (await u.chClient.waitOpcode(259)).reader;
        expect(p259.u32()).toBe(2);
        expect([p259.u32(), p259.u32()]).toEqual([2003, 1]);
        expect([p259.u32(), p259.u32()]).toEqual([5001, 1]);
        expect(p259.remaining).toBe(0);

        // 5b) C->S 310 draws strictly from custom gachaPool (only itemId 2002)
        srv62.db.addInventoryItem(ch.id, 4001, 2, 0);
        for (let i = 0; i < 2; i++) {
          const spin = PacketWriter.withOpcode(310, 2);
          spin.u32(4001);
          u.chClient.send(spin);
          const p255 = (await u.chClient.waitOpcode(255)).reader;
          expect(p255.u8()).toBe(1);
          expect(p255.u32()).toBe(4001);
          p255.str(); // name
          p255.smartStream(); // ShopItem
          expect(p255.u32()).toBe(2002);
        }

        // 5c) C->S 315 draws strictly from custom eggPool ({2003, 5001})
        srv62.db.addInventoryItem(ch.id, 4002, 3, 0);
        for (let i = 0; i < 3; i++) {
          const brk = PacketWriter.withOpcode(315, 2);
          brk.u8(0); brk.u32(1); brk.u32(4002); brk.u32(1); brk.u32(i);
          u.chClient.send(brk);
          const p257 = (await u.chClient.waitOpcode(257)).reader;
          expect(p257.u8()).toBe(1);
          expect(p257.u32()).toBe(4002);
          const prizeName = p257.str();
          expect(["愛心水球", "海盜船長帽"]).toContain(prizeName);
          await u.chClient.waitOpcode(196);
        }

        // 5d) Custom guildExpandStep (+15) & guildMaxMemberLimit (70): 50 -> 65 -> 70 -> err 27
        const mkG = PacketWriter.withOpcode(342, 2);
        mkG.str(ch.nickname); mkG.str("P62公會"); mkG.str("intro"); mkG.str("notice"); mkG.str("P62"); mkG.u32(0);
        u.chClient.send(mkG);
        await u.chClient.waitOpcode(296);
        const guildId = srv62.db.getCharacterById(ch.id)!.guild_id;
        expect(srv62.db.getGuildById(guildId)!.member_limit).toBe(50);

        srv62.db.addInventoryItem(ch.id, 3004, 3, 0);
        for (const expectedLimit of [65, 70]) {
          const ex = PacketWriter.withOpcode(383, 2);
          ex.u32(3004);
          u.chClient.send(ex);
          expect((await u.chClient.waitOpcode(356)).reader.u8()).toBe(0);
          expect(srv62.db.getGuildById(guildId)!.member_limit).toBe(expectedLimit);
        }
        const exMax = PacketWriter.withOpcode(383, 2);
        exMax.u32(3004);
        u.chClient.send(exMax);
        expect((await u.chClient.waitOpcode(356)).reader.u8()).toBe(27);
        expect(srv62.db.getInventoryByItemId(ch.id, 3004)!.quantity).toBe(1); // unconsumed!

        // 5e) Custom guildTierThresholds [10,20,30,40] reflected in S->C 306 detail & S->C 292 list
        srv62.db.db.query("UPDATE guilds SET points = 35 WHERE id = ?").run(guildId);
        const qInfo = PacketWriter.withOpcode(350, 2);
        qInfo.str(ch.nickname);
        qInfo.u32(guildId);
        u.chClient.send(qInfo);
        const p306 = (await u.chClient.waitOpcode(306)).reader;
        expect(p306.u32()).toBe(guildId);
        p306.str(); p306.str(); p306.str(); // name, master, intro
        p306.u8(); p306.u32(); p306.u16(); p306.str(); // join_mode, cnt, min_lv, notice
        expect(p306.u32()).toBe(35);
        expect(p306.u16()).toBe(4); // 35 >= 30 -> tier 4 under custom thresholds (would be tier 1 under defaults!)

        const qList = PacketWriter.withOpcode(336, 2);
        qList.str(ch.nickname);
        qList.u32(0);
        u.chClient.send(qList);
        const p292 = (await u.chClient.waitOpcode(292)).reader;
        expect(p292.u16()).toBe(1);
        p292.u32(); p292.str(); p292.str(); p292.u8(); p292.u16(); p292.u32(); p292.str();
        expect(p292.u32()).toBe(35);
        p292.u32(); // rank
        expect(p292.u16()).toBe(4);

        const qSearch = PacketWriter.withOpcode(343, 2);
        qSearch.str(ch.nickname);
        qSearch.str("P62");
        u.chClient.send(qSearch);
        const p293 = (await u.chClient.waitOpcode(293)).reader;
        expect(p293.u16()).toBe(1);
        p293.u32(); p293.str(); p293.str(); p293.u8(); p293.u16(); p293.u32(); p293.str();
        expect(p293.u32()).toBe(35);
        p293.u32();
        expect(p293.u16()).toBe(4);

        // 5f) broadcastNotice strips control chars, skips login socket, delivers S->C 21(0) to channel client
        expect(srv62.broadcastNotice("   \x00\x1f  ")).toBe(0);
        expect(srv62.broadcastNotice("維護\x07公告")).toBe(1);
        const p21 = (await u.chClient.waitOpcode(21)).reader;
        expect(p21.u8()).toBe(0);
        expect(p21.str()).toBe("維護公告");

        // 5g) gracefulStop sends notice, shares promise idempotently, and completes after short drain
        const g1 = srv62.gracefulStop({ notice: "關機倒數", drainMs: 40 });
        const g2 = srv62.gracefulStop({ notice: "忽略重複", drainMs: 40 });
        expect(g1).toBe(g2);
        const p21Shut = (await u.chClient.waitOpcode(21)).reader;
        expect(p21Shut.u8()).toBe(0);
        expect(p21Shut.str()).toBe("關機倒數");
        await g1;
        // Post-stop broadcastNotice returns 0 & gracefulStop resolves immediately
        expect(srv62.broadcastNotice("after-stop")).toBe(0);
        await srv62.gracefulStop({ notice: "after", drainMs: 500 });
      } finally {
        loginSock.close();
        u.chClient.close();
      }
    } finally {
      srv62.stop();
    }

    // (6) Calling synchronous stop() during pending gracefulStop immediately resolves gracefulStop()
    const srv62b = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        seedWelcomeCoupon: false,
      }),
    );
    const cli = await TestClient.open(srv62b.ports.channelTcp);
    try {
      const t0 = Date.now();
      const pending = srv62b.gracefulStop({ drainMs: 4_000 });
      srv62b.stop();
      await pending;
      expect(Date.now() - t0).toBeLessThan(1_000);
    } finally {
      cli.close();
      srv62b.stop();
    }
  });

  test("79) Phase 63: GM slash audit logs + /cash SC 199, Captain 2v2 early victory, StageClear NPC+wave score, timeout survival preservation & adminCli emblem/ring/redemption commands", async () => {
    const parseSc151 = (r: PacketReader, gameMode: number) => {
      const winTeam = r.u8();
      r.u8();
      const isDraw = r.u8() !== 0;
      r.u8();
      r.u8();
      const effective = isDraw ? 0 : gameMode;
      const slots: Array<{
        kind: number;
        survivalA?: number;
        survivalB?: number;
        captainFlag?: number;
        captainKillerSlot?: number;
      }> = [];
      for (let i = 0; i < 8; i++) {
        const kind = r.u8();
        if (kind === 2) {
          r.u8(); r.bool(); r.u8(); r.u16();
          slots.push({ kind });
        } else if (kind === 1) {
          r.u32(); r.u8(); r.bool(); r.u8(); r.u8();
          r.u32(); r.bool(); r.u32();
          r.u16(); r.u16(); r.u16(); r.u8();
          r.u8(); r.u16(); r.u16(); r.u32(); r.u8();
          let survivalA: number | undefined;
          let survivalB: number | undefined;
          let captainFlag: number | undefined;
          let captainKillerSlot: number | undefined;
          if (effective === 10) {
            survivalA = r.u8();
            survivalB = r.u8();
          } else if (effective === 12) {
            captainFlag = r.u8();
            captainKillerSlot = r.u32();
          }
          slots.push({ kind, survivalA, survivalB, captainFlag, captainKillerSlot });
        } else {
          slots.push({ kind });
        }
      }
      for (const s of slots) {
        if (s.kind === 1) r.u8();
      }
      const stageClearScore = effective === 14 ? r.u32() : undefined;
      expect(r.remaining).toBe(0);
      return { winTeam, isDraw, slots, stageClearScore };
    };

    const srv63 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        logFormat: "json",
        seedWelcomeCoupon: true,
        economy: { matchTimeLimitSec: 30 },
      }),
    );
    const captured: Array<Record<string, unknown>> = [];
    const origLog = console.log;
    const origWarn = console.warn;
    const hook = (fn: typeof console.log) => (...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].startsWith("{")) {
        try {
          captured.push(JSON.parse(args[0]) as Record<string, unknown>);
          return;
        } catch {
          // fall through
        }
      }
      fn(...args);
    };
    console.log = hook(origLog);
    console.warn = hook(origWarn);
    try {
      const cA = await loginAndEnterChannel(srv63, "p63_a", "pass1234");
      const cB = await loginAndEnterChannel(srv63, "p63_b", "pass1234");
      const cC = await loginAndEnterChannel(srv63, "p63_c", "pass1234");
      const cD = await loginAndEnterChannel(srv63, "p63_d", "pass1234");
      try {
        const chA = srv63.db.getCharacterByNickname("p63_a")!;
        const chB = srv63.db.getCharacterByNickname("p63_b")!;

        // (1) GM audit logging (denied, /lucci, /cash + SC 199, /notice)
        const deny = PacketWriter.withOpcode(364, 2);
        deny.str("/lucci");
        deny.str("500");
        cA.chClient.send(deny);
        await cA.chClient.waitOpcode(21);
        expect(captured.some((e) => e.event === "gm.command.denied" && e.cmd === "/lucci" && e.level === "warn" && e.nickname === "p63_a")).toBe(true);

        srv63.db.setAccountGm(chA.account_id, true);
        const addL = PacketWriter.withOpcode(364, 2);
        addL.str("/lucci");
        addL.str("1234");
        cA.chClient.send(addL);
        await cA.chClient.waitOpcode(21);
        const lucciLog = captured.find((e) => e.event === "gm.lucci.grant");
        expect(lucciLog?.amount).toBe(1234);
        expect(lucciLog?.balance).toBe(chA.lucci + 1234);
        expect(lucciLog?.openGmMode).toBe(false);

        const cashBefore = srv63.db.getAccountById(chA.account_id)!.cash_balance;
        const addC = PacketWriter.withOpcode(364, 2);
        addC.str("/cash");
        addC.str("777");
        cA.chClient.send(addC);
        const p199 = (await cA.chClient.waitOpcode(199)).reader;
        expect(p199.u32()).toBe(cashBefore + 777);
        expect(p199.u8()).toBe(1);
        await cA.chClient.waitOpcode(21);
        expect(captured.some((e) => e.event === "gm.cash.grant" && e.amount === 777 && e.balance === cashBefore + 777)).toBe(true);

        const ann = PacketWriter.withOpcode(364, 2);
        ann.str("/notice");
        ann.str("稽核公告");
        cA.chClient.send(ann);
        await cA.chClient.waitOpcode(21);
        await cB.chClient.waitOpcode(21);
        await cC.chClient.waitOpcode(21);
        await cD.chClient.waitOpcode(21);
        const noticeLog = captured.find((e) => e.event === "gm.notice.broadcast");
        expect(noticeLog?.recipients).toBe(4);
        expect(noticeLog?.text).toBe("稽核公告");

        // (2) Captain 2v2 (gameMode === 12): Team 0 (slot 0 Captain, slot 1 Guard) vs Team 1 (slot 2 Captain, slot 3 Guard)
        const crCap = PacketWriter.withOpcode(75, 2);
        crCap.str("cap2v2"); crCap.str(""); crCap.u8(12); crCap.u8(1); crCap.u8(0); crCap.u32(1);
        cA.chClient.send(crCap);
        const r82Cap = (await cA.chClient.waitOpcode(82)).reader;
        expect(r82Cap.u8()).toBe(0);
        const capRoomId = r82Cap.u16();
        const capRoomKey = r82Cap.u32();
        for (const [cli, team] of [[cB, 0], [cC, 1], [cD, 1]] as const) {
          const jn = PacketWriter.withOpcode(76, 2);
          jn.u16(capRoomId); jn.u32(capRoomKey); jn.str("");
          cli.chClient.send(jn);
          expect((await cli.chClient.waitOpcode(83)).reader.u8()).toBe(0);
          const tm = PacketWriter.withOpcode(87, 2);
          tm.u8((0 << 4) | team);
          cli.chClient.send(tm);
          const rdy = PacketWriter.withOpcode(85, 2);
          rdy.u8(1); rdy.u32(0);
          cli.chClient.send(rdy);
        }
        await Bun.sleep(25);
        const stCap = PacketWriter.withOpcode(93, 2);
        stCap.u32(1); stCap.u32(0); stCap.u8(0); stCap.u32(1);
        cA.chClient.send(stCap);
        for (const cli of [cA, cB, cC, cD]) {
          await cli.chClient.waitOpcode(115);
          cli.chClient.send(PacketWriter.withOpcode(130, 2));
        }
        for (const cli of [cA, cB, cC, cD]) await cli.chClient.waitOpcode(137);

        const capRoom = srv63.world.getRoom(1, capRoomId)!;
        expect(capRoom.captainTeamsAssigned).toBe(2);
        expect(capRoom.slots[0]!.isCaptain).toBe(true);
        expect(capRoom.slots[1]!.isCaptain).toBe(false);
        expect(capRoom.slots[2]!.isCaptain).toBe(true);
        expect(capRoom.slots[3]!.isCaptain).toBe(false);

        // Guard slot 1 kills Enemy Captain slot 2 while Enemy Guard slot 3 is still alive -> immediate win for Team 0!
        const killCap = PacketWriter.withOpcode(113, 2);
        killCap.u8((0x4 << 4) | 2); killCap.u16(120); killCap.u16(160);
        killCap.u8(1); // killerSlot = Guard slot 1
        killCap.u8(0); // dropCnt
        cC.chClient.send(killCap);
        const capRes = parseSc151((await cA.chClient.waitOpcode(151)).reader, 12);
        expect(capRes.isDraw).toBe(false);
        expect(capRes.winTeam).toBe(0);
        expect(capRes.slots[0]?.captainFlag).toBe(1); // Team 0 Captain
        expect(capRes.slots[1]?.captainFlag).toBe(0); // Team 0 Guard (not captain)
        expect(capRes.slots[0]?.captainKillerSlot).toBe(1); // Guard slot 1 struck the captain kill
        expect(capRes.slots[2]?.captainFlag).toBe(0);
        expect(capRoom.slots[3]!.alive).toBe(true);
        for (const cli of [cA, cB, cC, cD]) {
          cli.chClient.send(PacketWriter.withOpcode(78, 2));
          await cli.chClient.waitOpcode(70);
        }

        // (3) Captain 2v2 mid-match captain disconnect settles immediately for opposing captain team
        const crCap2 = PacketWriter.withOpcode(75, 2);
        crCap2.str("capDc"); crCap2.str(""); crCap2.u8(12); crCap2.u8(1); crCap2.u8(0); crCap2.u32(1);
        cA.chClient.send(crCap2);
        const r82Cap2 = (await cA.chClient.waitOpcode(82)).reader;
        expect(r82Cap2.u8()).toBe(0);
        const cap2Id = r82Cap2.u16();
        const cap2Key = r82Cap2.u32();
        for (const [cli, team] of [[cB, 0], [cC, 1], [cD, 1]] as const) {
          const jn = PacketWriter.withOpcode(76, 2);
          jn.u16(cap2Id); jn.u32(cap2Key); jn.str("");
          cli.chClient.send(jn);
          await cli.chClient.waitOpcode(83);
          const tm = PacketWriter.withOpcode(87, 2); tm.u8(team); cli.chClient.send(tm);
          const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(1); rdy.u32(0); cli.chClient.send(rdy);
        }
        await Bun.sleep(25);
        const stCap2 = PacketWriter.withOpcode(93, 2);
        stCap2.u32(1); stCap2.u32(0); stCap2.u8(0); stCap2.u32(1);
        cA.chClient.send(stCap2);
        for (const cli of [cA, cB, cC, cD]) {
          await cli.chClient.waitOpcode(115);
          cli.chClient.send(PacketWriter.withOpcode(130, 2));
        }
        for (const cli of [cA, cB, cC, cD]) await cli.chClient.waitOpcode(137);
        // Team 1 Captain (cC) leaves while Team 1 Guard (cD) remains -> Team 0 immediately wins
        cC.chClient.send(PacketWriter.withOpcode(78, 2));
        await cC.chClient.waitOpcode(70);
        const capDcRes = parseSc151((await cA.chClient.waitOpcode(151)).reader, 12);
        expect(capDcRes.isDraw).toBe(false);
        expect(capDcRes.winTeam).toBe(0);
        for (const cli of [cA, cB, cD]) {
          cli.chClient.send(PacketWriter.withOpcode(78, 2));
          await cli.chClient.waitOpcode(70);
        }

        // (4) StageClear (gameMode === 14): NPC kill dedup (CS 138) + wave advance (CS 128) score
        const crSc = PacketWriter.withOpcode(75, 2);
        crSc.str("sc14"); crSc.str(""); crSc.u8(14); crSc.u8(1); crSc.u8(0); crSc.u32(1);
        cA.chClient.send(crSc);
        const r82Sc = (await cA.chClient.waitOpcode(82)).reader;
        expect(r82Sc.u8()).toBe(0);
        const scId = r82Sc.u16();
        const scKey = r82Sc.u32();
        const jnSc = PacketWriter.withOpcode(76, 2);
        jnSc.u16(scId); jnSc.u32(scKey); jnSc.str("");
        cB.chClient.send(jnSc);
        await cB.chClient.waitOpcode(83);
        const tmSc = PacketWriter.withOpcode(87, 2); tmSc.u8(1); cB.chClient.send(tmSc);
        const rdySc = PacketWriter.withOpcode(85, 2); rdySc.u8(1); rdySc.u32(0); cB.chClient.send(rdySc);
        await Bun.sleep(20);
        const stSc = PacketWriter.withOpcode(93, 2);
        stSc.u32(1); stSc.u32(0); stSc.u8(0); stSc.u32(1);
        cA.chClient.send(stSc);
        await cA.chClient.waitOpcode(115); await cB.chClient.waitOpcode(115);
        cA.chClient.send(PacketWriter.withOpcode(130, 2));
        cB.chClient.send(PacketWriter.withOpcode(130, 2));
        await cA.chClient.waitOpcode(137); await cB.chClient.waitOpcode(137);

        for (const objId of [101, 101, 102]) {
          const npc = PacketWriter.withOpcode(138, 2);
          npc.u16(objId); npc.u32(1);
          cA.chClient.send(npc);
          await cA.chClient.waitOpcode(180);
        }
        for (const stageVal of [0, 1, 2]) {
          const wv = PacketWriter.withOpcode(128, 2);
          wv.u8(stageVal);
          cA.chClient.send(wv);
          await cA.chClient.waitOpcode(169);
        }
        const dieSc = PacketWriter.withOpcode(113, 2);
        dieSc.u8((0x4 << 4) | 1); dieSc.u16(80); dieSc.u16(80); dieSc.u8(0); dieSc.u8(0);
        cB.chClient.send(dieSc);
        const scRes = parseSc151((await cA.chClient.waitOpcode(151)).reader, 14);
        // 1 human kill (100) + 2 unique NPC kills (200) + 2 wave advances (1000) = 1300
        expect(scRes.stageClearScore).toBe(1300);
        cA.chClient.send(PacketWriter.withOpcode(78, 2)); await cA.chClient.waitOpcode(70);
        cB.chClient.send(PacketWriter.withOpcode(78, 2)); await cB.chClient.waitOpcode(70);

        // (5) Timeout settlement preserves `alive` (`survivalB === 0`) & CS 141 rejects premature trigger
        const crTo = PacketWriter.withOpcode(75, 2);
        crTo.str("survTo"); crTo.str(""); crTo.u8(10); crTo.u8(1); crTo.u8(0); crTo.u32(1);
        cA.chClient.send(crTo);
        const r82To = (await cA.chClient.waitOpcode(82)).reader;
        expect(r82To.u8()).toBe(0);
        const toId = r82To.u16();
        const toKey = r82To.u32();
        const jnTo = PacketWriter.withOpcode(76, 2);
        jnTo.u16(toId); jnTo.u32(toKey); jnTo.str("");
        cB.chClient.send(jnTo);
        await cB.chClient.waitOpcode(83);
        const tmTo = PacketWriter.withOpcode(87, 2); tmTo.u8(1); cB.chClient.send(tmTo);
        const rdyTo = PacketWriter.withOpcode(85, 2); rdyTo.u8(1); rdyTo.u32(0); cB.chClient.send(rdyTo);
        await Bun.sleep(20);
        const stTo = PacketWriter.withOpcode(93, 2);
        stTo.u32(1); stTo.u32(0); stTo.u8(0); stTo.u32(1);
        cA.chClient.send(stTo);
        await cA.chClient.waitOpcode(115); await cB.chClient.waitOpcode(115);
        cA.chClient.send(PacketWriter.withOpcode(130, 2));
        cB.chClient.send(PacketWriter.withOpcode(130, 2));
        await cA.chClient.waitOpcode(137); await cB.chClient.waitOpcode(137);

        const toRoom = srv63.world.getRoom(1, toId)!;
        const early141 = PacketWriter.withOpcode(141, 2); early141.u8(0);
        cA.chClient.send(early141);
        await Bun.sleep(25);
        expect(toRoom.matchSettled).toBe(false);

        toRoom.matchStartedAt = Date.now() - 29_000;
        const late141 = PacketWriter.withOpcode(141, 2); late141.u8(0);
        cA.chClient.send(late141);
        const toRes = parseSc151((await cA.chClient.waitOpcode(151)).reader, 10);
        expect(toRes.isDraw).toBe(true);
        // Timeout draw must NOT wipe actual `alive` flags on survivors
        expect(toRoom.slots[0]!.alive).toBe(true);
        expect(toRoom.slots[1]!.alive).toBe(true);
        cA.chClient.send(PacketWriter.withOpcode(78, 2)); await cA.chClient.waitOpcode(70);
        cB.chClient.send(PacketWriter.withOpcode(78, 2)); await cB.chClient.waitOpcode(70);

        // Solo room timeout yields draw with 0 EXP / 0 Lucci (anti-AFK-farm)
        const crSolo = PacketWriter.withOpcode(75, 2);
        crSolo.str("soloTo"); crSolo.str(""); crSolo.u8(0); crSolo.u8(1); crSolo.u8(0); crSolo.u32(1);
        cA.chClient.send(crSolo);
        const soloId = (await cA.chClient.waitOpcode(82)).reader;
        expect(soloId.u8()).toBe(0);
        const sRoom = srv63.world.getRoom(1, soloId.u16())!;
        const stSolo = PacketWriter.withOpcode(93, 2);
        stSolo.u32(1); stSolo.u32(0); stSolo.u8(0); stSolo.u32(1);
        cA.chClient.send(stSolo);
        await cA.chClient.waitOpcode(115);
        const expBeforeSolo = srv63.db.getCharacterById(chA.id)!.exp;
        const lucciBeforeSolo = srv63.db.getCharacterById(chA.id)!.lucci;
        expect(checkAndSettleMatch(srv63.world, sRoom, { forceSingleSurvivor: true, reason: "timeout" })).toBe(true);
        await cA.chClient.waitOpcode(151);
        expect(srv63.db.getCharacterById(chA.id)!.exp).toBe(expBeforeSolo);
        expect(srv63.db.getCharacterById(chA.id)!.lucci).toBe(lucciBeforeSolo);
        cA.chClient.send(PacketWriter.withOpcode(78, 2)); await cA.chClient.waitOpcode(70);

        // (6) adminCli: set-emblem, set-ring-level, list-coupon-redemptions & inspect Emblems line
        expect(await runAdminCommand(srv63.db, ["set-emblem", "p63_a", "11", "22", "33"])).toContain("(11, 22, 33)");
        expect(await runAdminCommand(srv63.db, ["inspect", "p63_a"])).toContain("Emblems   : 11, 22, 33");
        await expect(runAdminCommand(srv63.db, ["set-emblem", "p63_a", "65536", "0", "0"])).rejects.toThrow();
        await expect(runAdminCommand(srv63.db, ["set-emblem", "p63_a", "-1", "0", "0"])).rejects.toThrow();

        await expect(runAdminCommand(srv63.db, ["set-ring-level", "p63_a", "3"])).rejects.toThrow(/active couple/);
        expect(srv63.db.createCouple(chA.id, chB.id, 1)).toBe(true);
        expect(await runAdminCommand(srv63.db, ["set-ring-level", "p63_a", "5"])).toContain("1 -> 5");
        expect(await runAdminCommand(srv63.db, ["inspect", "p63_a"])).toContain("ringLv=5");
        await expect(runAdminCommand(srv63.db, ["set-ring-level", "p63_a", "0"])).rejects.toThrow();
        await expect(runAdminCommand(srv63.db, ["set-ring-level", "p63_a", "7"])).rejects.toThrow();

        expect(await runAdminCommand(srv63.db, ["list-coupon-redemptions"])).toBe("(no coupon redemptions)");
        expect(srv63.db.redeemCoupon(chA.account_id, chA.id, "WELCOME2026").ok).toBe(true);
        const redOut = await runAdminCommand(srv63.db, ["list-coupon-redemptions", "welcome2026", "--limit", "10"]);
        expect(redOut).toContain("WELCOME2026");
        expect(redOut).toContain(`account=p63_a#${chA.account_id}`);
        expect(redOut).toContain("redeemed=");
        await expect(runAdminCommand(srv63.db, ["list-coupon-redemptions", "--limit", "0"])).rejects.toThrow();
      } finally {
        cA.chClient.close();
        cB.chClient.close();
        cC.chClient.close();
        cD.chClient.close();
      }
    } finally {
      console.log = origLog;
      console.warn = origWarn;
      srv63.stop();
    }
  });

  test("80) Phase 64: gracefulStop drain TCP reject + /health 503, eager loadConfig pool validation, DB NaN guards, Captain 0-kill killerSlot, StageClear pre-start guard & adminCli strict arity", async () => {
    // (1) Eager loadConfig structural validation for gachaPool / eggPool overrides
    for (const badPool of [
      "nope",
      [null],
      [{ itemId: 0, weight: 10 }],
      [{ itemId: 1001, weight: 0 }],
      [{ itemId: 1001, weight: 1.5 }],
      [{ itemId: 1001, weight: Number.NaN }],
      [{ itemId: 1001, weight: 1 }, { itemId: 1001, weight: 2 }],
      Array.from({ length: MAX_WEIGHTED_POOL_ENTRIES + 1 }, (_, i) => ({ itemId: i + 1, weight: 1 })),
    ]) {
      expect(() => loadConfig({ gachaPool: badPool as never })).toThrow(RangeError);
      expect(() => loadConfig({ eggPool: badPool as never })).toThrow(RangeError);
    }

    // (2) GameDatabase NaN / Infinity / negative / float guards (no SQLITE_CONSTRAINT_NOTNULL)
    const srv64 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: 0,
        metricsHost: "127.0.0.1",
        seedWelcomeCoupon: false,
      }),
    );
    try {
      const u1 = await loginAndEnterChannel(srv64, "p64_a", "pass1234");
      const u2 = await loginAndEnterChannel(srv64, "p64_b", "pass1234");
      try {
        const ch1 = srv64.db.getCharacterByNickname("p64_a")!;
        const it = srv64.db.addInventoryItem(ch1.id, 2001, 1, 0);
        srv64.db.updateInventoryEquip(ch1.id, it.uid, Number.NaN);
        srv64.db.updateInventoryEquip(ch1.id, it.uid, 1.5);
        srv64.db.updateInventoryEquip(ch1.id, it.uid, 256);
        expect(srv64.db.getInventoryItem(ch1.id, it.uid)!.equip_slot).toBe(255);
        srv64.db.updateInventoryEquip(ch1.id, it.uid, 2);
        srv64.db.clearInventoryEquipSlot(ch1.id, Number.NaN);
        expect(srv64.db.getInventoryItem(ch1.id, it.uid)!.equip_slot).toBe(2);
        expect(srv64.db.updateInventoryExpire(ch1.id, it.uid, Number.NaN)).toBe(false);
        expect(srv64.db.updateInventoryExpire(ch1.id, it.uid, -100)).toBe(false);
        expect(srv64.db.updateInventoryExpire(ch1.id, it.uid, Number.POSITIVE_INFINITY)).toBe(false);

        srv64.db.updateCharacterProfile(ch1.id, { gender: Number.NaN, titleStyle: Number.NaN });
        const ch1After = srv64.db.getCharacterById(ch1.id)!;
        expect(ch1After.gender).toBe(ch1.gender);
        expect(ch1After.title_style).toBe(ch1.title_style);

        const g = srv64.db.createGuild(ch1.id, "P64Guild", "i", "n", "P64")!;
        srv64.db.updateGuildSettings(g.id, Number.NaN, "intro2", Number.NaN, "notice2");
        const gAfter = srv64.db.getGuildById(g.id)!;
        expect(gAfter.join_mode).toBe(0);
        expect(gAfter.min_level).toBe(1);

        expect(srv64.db.advanceQuest(ch1.id, Number.NaN, 1)).toBe(0);
        expect(srv64.db.advanceQuest(ch1.id, 1, Number.NaN)).toBe(1);
        expect(srv64.db.getQuest(ch1.id, 1)!.step).toBe(0);

        const repId = srv64.db.addReport(ch1.id, "p64_b", Number.NaN, Number.POSITIVE_INFINITY, "desc");
        expect(repId).not.toBeNull();
        expect(srv64.db.addBasketItem(ch1.id, Number.NaN, "bad")).toBe(0);
        const itM = srv64.db.addInventoryItem(ch1.id, 2002, 1, 0);
        const ml = srv64.db.createMarketListing(ch1.id, itM.uid, 100, Number.NaN, Number.NaN, 3);
        expect(ml).not.toBeNull();
        expect(ml!.main_cat).toBe(0);
        expect(ml!.sub_cat).toBe(0);

        expect(srv64.db.reclaimExpiredMarketListings(Number.NaN)).toBe(0);
        expect(srv64.db.pruneExpiredInventory(Number.NaN)).toBe(0);
        expect(srv64.db.pruneStaleQmarkDaily(Number.NaN)).toBe(0);
        expect(srv64.db.pruneExpiredGifts(Number.NaN)).toBe(0);

        // (3) adminCli strict trailing positional arg rejection on Phase 63 commands
        await expect(runAdminCommand(srv64.db, ["set-emblem", "p64_a", "1", "2", "3", "extra"])).rejects.toThrow();
        await expect(runAdminCommand(srv64.db, ["set-ring-level", "p64_a", "2", "extra"])).rejects.toThrow();
        await expect(runAdminCommand(srv64.db, ["list-coupon-redemptions", "CODE", "extra"])).rejects.toThrow();

        // (4) Captain 0-kill victory (enemy captain disconnects with 0 kills) -> captainKillerSlot === 0xffffffff
        const crCap = PacketWriter.withOpcode(75, 2);
        crCap.str("cap0k"); crCap.str(""); crCap.u8(12); crCap.u8(1); crCap.u8(0); crCap.u32(1);
        u1.chClient.send(crCap);
        const r82c = (await u1.chClient.waitOpcode(82)).reader;
        expect(r82c.u8()).toBe(0);
        const capId = r82c.u16();
        const capKey = r82c.u32();
        const jnC = PacketWriter.withOpcode(76, 2);
        jnC.u16(capId); jnC.u32(capKey); jnC.str("");
        u2.chClient.send(jnC);
        await u2.chClient.waitOpcode(83);
        const tmC = PacketWriter.withOpcode(87, 2); tmC.u8(1); u2.chClient.send(tmC);
        const rdC = PacketWriter.withOpcode(85, 2); rdC.u8(1); rdC.u32(0); u2.chClient.send(rdC);
        await Bun.sleep(20);
        const stC = PacketWriter.withOpcode(93, 2);
        stC.u32(1); stC.u32(0); stC.u8(0); stC.u32(1);
        u1.chClient.send(stC);
        await u1.chClient.waitOpcode(115); await u2.chClient.waitOpcode(115);
        u1.chClient.send(PacketWriter.withOpcode(130, 2));
        u2.chClient.send(PacketWriter.withOpcode(130, 2));
        await u1.chClient.waitOpcode(137); await u2.chClient.waitOpcode(137);
        // u2 quits with 0 kills on either side
        u2.chClient.send(PacketWriter.withOpcode(78, 2));
        await u2.chClient.waitOpcode(70);
        const p151 = (await u1.chClient.waitOpcode(151)).reader;
        expect(p151.u8()).toBe(0); // winTeam
        p151.u8();
        expect(p151.u8()).toBe(0); // isDraw = false
        p151.u8(); p151.u8();
        expect(p151.u8()).toBe(1); // slot 0 kind=1
        p151.u32(); p151.u8(); p151.bool(); p151.u8(); p151.u8();
        p151.u32(); p151.bool(); p151.u32();
        p151.u16(); p151.u16(); p151.u16(); p151.u8();
        p151.u8(); p151.u16(); p151.u16(); p151.u32(); p151.u8();
        expect(p151.u8()).toBe(1); // captainFlag
        expect(p151.u32()).toBe(0xffffffff); // NO false killer badge on 0-kill win!
        u1.chClient.send(PacketWriter.withOpcode(78, 2));
        await u1.chClient.waitOpcode(70);

        // (5) StageClear ignores pre-start (before C->S 130 / S->C 137) C->S 138 & C->S 128 packets
        const crSc = PacketWriter.withOpcode(75, 2);
        crSc.str("scPre"); crSc.str(""); crSc.u8(14); crSc.u8(1); crSc.u8(0); crSc.u32(1);
        u1.chClient.send(crSc);
        const r82s = (await u1.chClient.waitOpcode(82)).reader;
        expect(r82s.u8()).toBe(0);
        const scId = r82s.u16();
        const scKey = r82s.u32();
        const jnS = PacketWriter.withOpcode(76, 2);
        jnS.u16(scId); jnS.u32(scKey); jnS.str("");
        u2.chClient.send(jnS);
        await u2.chClient.waitOpcode(83);
        const rdS = PacketWriter.withOpcode(85, 2); rdS.u8(1); rdS.u32(0); u2.chClient.send(rdS);
        await Bun.sleep(20);
        const stS = PacketWriter.withOpcode(93, 2);
        stS.u32(1); stS.u32(0); stS.u8(0); stS.u32(1);
        u1.chClient.send(stS);
        await u1.chClient.waitOpcode(115); await u2.chClient.waitOpcode(115);
        const scRoom = srv64.world.getRoom(1, scId)!;
        expect(scRoom.matchStarted).toBe(false);
        const preNpc = PacketWriter.withOpcode(138, 2); preNpc.u16(55); preNpc.u32(1);
        u1.chClient.send(preNpc);
        const preWv = PacketWriter.withOpcode(128, 2); preWv.u8(1);
        u1.chClient.send(preWv);
        await Bun.sleep(25);
        expect(scRoom.stageClearNpcKills.size).toBe(0);
        expect(scRoom.stageClearWave).toBe(0);

        // (6) gracefulStop sets /health -> 503 draining & rejects new TCP connections during drain window
        const okRes = await fetch(`http://127.0.0.1:${srv64.ports.metricsHttp}/health`);
        expect(okRes.status).toBe(200);
        const rejectedBefore = srv64.world.metrics.tcpConnectionsRejected;
        const drainPromise = srv64.gracefulStop({ notice: "draining", drainMs: 2_000 });
        const drainRes = await fetch(`http://127.0.0.1:${srv64.ports.metricsHttp}/health`);
        expect(drainRes.status).toBe(503);
        const drainBody = (await drainRes.json()) as { status: string };
        expect(drainBody.status).toBe("draining");

        const probeSock = await Bun.connect({
          hostname: "127.0.0.1",
          port: srv64.ports.loginTcp,
          socket: { data() {} },
        });
        await Bun.sleep(30);
        probeSock.end();
        expect(srv64.world.metrics.tcpConnectionsRejected).toBeGreaterThan(rejectedBefore);
        srv64.stop();
        await drainPromise;
      } finally {
        u1.chClient.close();
        u2.chClient.close();
      }
    } finally {
      srv64.stop();
    }
  });

  test("81) Phase 65: block host C->S 113 cross-player consumable drain, couple/coin trapped reset, matchStartedAt sync on S->C 137, elapsedMatchMs saturation, DB NaN/cap guards & CLI strictness", async () => {
    // (1) makeMultisvr rejects combining --inspect with build options
    expect(() => parseMakeMultisvrArgs(["--inspect", "../multisvr.ssd", "--host", "127.0.0.1"])).toThrow(
      /Cannot combine --inspect/,
    );
    expect(() => parseMakeMultisvrArgs(["--inspect", "../multisvr.ssd", "--out", "x.ssd"])).toThrow(
      /Cannot combine --inspect/,
    );
    expect(() => parseMakeMultisvrArgs(["--inspect", "../multisvr.ssd", "--entry", "127.0.0.1:3838"])).toThrow(
      /Cannot combine --inspect/,
    );

    const srv65 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        seedWelcomeCoupon: false,
        economy: { matchTimeLimitSec: 30 },
      }),
    );
    try {
      // (2) adminCli check-config / inspect-assets reject trailing extra positional args
      await expect(runAdminCommand(srv65.db, ["check-config", "a.json", "extra"])).rejects.toThrow(/Usage: check-config/);
      await expect(runAdminCommand(srv65.db, ["inspect-assets", "..", "extra"])).rejects.toThrow(
        /Usage: inspect-assets/,
      );

      const host = await loginAndEnterChannel(srv65, "p65_h", "pass1234");
      const guest = await loginAndEnterChannel(srv65, "p65_g", "pass1234");
      try {
        const chH = srv65.db.getCharacterByNickname("p65_h")!;
        const chG = srv65.db.getCharacterByNickname("p65_g")!;

        // (3) Remaining DB NaN / equipSlot / cap-bypass guards
        const invNanSlot = srv65.db.addInventoryItem(chH.id, 2001, 1, 0, "", Number.NaN);
        expect(invNanSlot.equip_slot).toBe(0xff); // MUST stay unequipped (not NaN & 0xff === 0!)
        const invNanId = srv65.db.addInventoryItem(chH.id, Number.NaN, 1, 0);
        expect(invNanId.item_id).toBe(0);
        srv65.db.setMacro(chH.id, 0, Number.NaN, "bad");
        expect(srv65.db.getMacros(chH.id)[0]!.item_id).toBe(0);

        const futureExp = Date.now() + 3_600_000;
        const pastExp = Date.now() - 3_600_000;
        const expInv = srv65.db.addInventoryItem(chH.id, 2099, 1, pastExp);
        const liveInv = srv65.db.addInventoryItem(chH.id, 2099, 1, futureExp);
        expect(expInv.uid).toBeLessThan(liveInv.uid);
        // Passing NaN `now` must fall back to Date.now() and still prefer unexpired row!
        expect(srv65.db.getInventoryByItemId(chH.id, 2099, Number.NaN)!.uid).toBe(liveInv.uid);

        const gRow = srv65.db.addGift(chH.id, "p65_g", Number.NaN, 1, "hi", Number.NaN, futureExp);
        expect(gRow.item_id).toBe(0);
        expect(gRow.gift_type).toBe(200);
        expect(srv65.db.getUnclaimedGifts(chH.id, Number.NaN).some((x) => x.id === gRow.id)).toBe(true);

        const gd = srv65.db.createGuild(chH.id, "P65G", "i", "n", "P65")!;
        expect(srv65.db.addGuildPost(gd.id, false, "p65_h", "", "p1", Number.NaN)).not.toBeNull();
        expect(srv65.db.addGuildPost(gd.id, false, "p65_h", "", "p2", 1)).toBeNull(); // cap=1 enforced
        expect(srv65.db.addGuildRequest(gd.id, chG.id, "join", 0, 10)).toBe(false);
        expect(srv65.db.addGuildRequest(gd.id, chG.id, "join", Number.NaN, Number.NaN)).toBe(true);

        expect(srv65.db.tryConsumeDailyQmark(chH.id, Number.NaN, 5)).toBeNull();
        expect(srv65.db.tryConsumeDailyQmark(chH.id, 20000, Number.NaN)).toBeNull();
        expect(srv65.db.tryConsumeDailyQmark(chH.id, 20000, 1)).toBe(1);
        expect(srv65.db.tryConsumeDailyQmark(chH.id, 20000, 1)).toBeNull();

        // (4) Seed guest consumables & start 2P match
        for (const r of srv65.db.getInventory(chG.id).filter((row) => row.item_id === 1001)) {
          srv65.db.deleteInventoryItem(chG.id, r.uid);
        }
        srv65.db.addInventoryItem(chG.id, 1001, 5, 0); // needle
        srv65.db.addInventoryItem(chG.id, 1099, 3, 0); // couple needle
        srv65.db.addInventoryItem(chG.id, 1098, 4, 0); // rescue coin
        srv65.db.addInventoryItem(chH.id, 1099, 2, 0); // host's own couple needle

        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("p65room"); cr.str(""); cr.u8(0); cr.u8(1); cr.u8(0); cr.u32(1);
        host.chClient.send(cr);
        const r82 = (await host.chClient.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16();
        const rkey = r82.u32();

        const jn = PacketWriter.withOpcode(76, 2);
        jn.u16(rid); jn.u32(rkey); jn.str("");
        guest.chClient.send(jn);
        await guest.chClient.waitOpcode(83);

        const tm = PacketWriter.withOpcode(87, 2); tm.u8(1); guest.chClient.send(tm);
        const rd = PacketWriter.withOpcode(85, 2); rd.u8(1); rd.u32(0); guest.chClient.send(rd);
        await Bun.sleep(20);

        const st = PacketWriter.withOpcode(93, 2);
        st.u32(1); st.u32(0); st.u8(0); st.u32(1);
        host.chClient.send(st);
        await host.chClient.waitOpcode(115);
        await guest.chClient.waitOpcode(115);

        const room = srv65.world.getRoom(1, rid)!;
        // Simulate 29s map-loading stall BEFORE S->C 137 emits; maybeEmitMatchStart MUST reset matchStartedAt!
        room.matchStartedAt = Date.now() - 29_000;
        host.chClient.send(PacketWriter.withOpcode(130, 2));
        guest.chClient.send(PacketWriter.withOpcode(130, 2));
        await host.chClient.waitOpcode(137);
        await guest.chClient.waitOpcode(137);
        expect(Date.now() - room.matchStartedAt).toBeLessThan(2_000);

        // Immediate C->S 141 right after S->C 137 must NOT prematurely settle after long map load!
        const early141 = PacketWriter.withOpcode(141, 2); early141.u8(0);
        host.chClient.send(early141);
        await Bun.sleep(25);
        expect(room.matchSettled).toBe(false);

        // Malicious host attempting C->S 113 subType 0x0 / 0xB / 0xE on guest slot 1 MUST be dropped!
        const drain0 = PacketWriter.withOpcode(113, 2);
        drain0.u8((0x0 << 4) | 1); drain0.u16(10); drain0.u16(10);
        drain0.u8(0); drain0.u8(0); drain0.u8(3); drain0.u32(1001);
        host.chClient.send(drain0);

        const drainB = PacketWriter.withOpcode(113, 2);
        drainB.u8((0xb << 4) | 1); drainB.u16(10); drainB.u16(10);
        drainB.u8(0); drainB.u32(1099);
        host.chClient.send(drainB);

        const drainE = PacketWriter.withOpcode(113, 2);
        drainE.u8((0xe << 4) | 1); drainE.u16(10); drainE.u16(10);
        drainE.u8(0); drainE.u8(1); drainE.u8(2); drainE.u32(1098); drainE.u8(0xff);
        host.chClient.send(drainE);

        // Send valid host-own sentinel subType 0x6 to flush FIFO order
        const sent = PacketWriter.withOpcode(113, 2);
        sent.u8((0x6 << 4) | 0); sent.u16(9); sent.u16(9);
        host.chClient.send(sent);
        expect((await guest.chClient.waitOpcode(147)).reader.u8()).toBe(0x60);
        await host.chClient.waitOpcode(147);

        const qty = (cid: number, iid: number) =>
          srv65.db.getInventory(cid).filter((x) => x.item_id === iid).reduce((s, x) => s + x.quantity, 0);
        expect(qty(chG.id, 1001)).toBe(5);
        expect(qty(chG.id, 1099)).toBe(3);
        expect(qty(chG.id, 1098)).toBe(4);

        // (5) Bubble rescue state updates: 0xB clears partnerSlot.trapped; 0xE clears self victim.trapped
        room.slots[1]!.trapped = true;
        const cpRescue = PacketWriter.withOpcode(113, 2);
        cpRescue.u8((0xb << 4) | 0); cpRescue.u16(20); cpRescue.u16(20);
        cpRescue.u8(1); cpRescue.u32(1099);
        host.chClient.send(cpRescue);
        await host.chClient.waitOpcode(147);
        await guest.chClient.waitOpcode(147);
        expect(room.slots[1]!.trapped).toBe(false);
        expect(qty(chH.id, 1099)).toBe(1);

        room.slots[1]!.trapped = true;
        const coinSelf = PacketWriter.withOpcode(113, 2);
        coinSelf.u8((0xe << 4) | 1); coinSelf.u16(30); coinSelf.u16(30);
        coinSelf.u8(0); coinSelf.u8(1); coinSelf.u8(1); coinSelf.u32(1098); coinSelf.u8(0xff);
        guest.chClient.send(coinSelf);
        await host.chClient.waitOpcode(147);
        await guest.chClient.waitOpcode(147);
        expect(room.slots[1]!.trapped).toBe(false);
        expect(qty(chG.id, 1098)).toBe(3);

        // (6) elapsedMatchMs saturates at 0xFFFFFFFF instead of wrapping via >>> 0 on >49.7d jump
        room.matchStartedAt = Date.now() - 5_000_000_000;
        const wv = PacketWriter.withOpcode(131, 2); wv.u8(1);
        host.chClient.send(wv);
        const r171 = (await host.chClient.waitOpcode(171)).reader;
        r171.u32(); r171.u32();
        expect(r171.u32()).toBe(0xffff_ffff);
      } finally {
        host.chClient.close();
        guest.chClient.close();
      }
    } finally {
      srv65.stop();
    }
  });

  test("82) Phase 66: Square C->S 6 maxUsers/level guard, exchange pre-confirm & join reset, dead CS 134 anti-farm, settled CS 108/109, truncated CS 147 str & adminCli global arity", async () => {
    const srv66 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        seedWelcomeCoupon: false,
        channels: [
          {
            id: 1,
            name: "自由頻道 1",
            serverGroup: 0,
            channelType: 43,
            maxUsers: 50,
            minLevel: 1,
            maxLevel: 99,
            port: 0,
            isSquare: false,
          },
          {
            id: 2,
            name: "Trade",
            serverGroup: 0,
            channelType: 128,
            maxUsers: 50,
            minLevel: 1,
            maxLevel: 99,
            port: 0,
            isSquare: false,
          },
          {
            id: 3,
            name: "Ch3",
            serverGroup: 0,
            channelType: 10,
            maxUsers: 50,
            minLevel: 1,
            maxLevel: 99,
            port: 0,
            isSquare: false,
          },
          {
            id: 99,
            name: "Square1Cap",
            serverGroup: 0,
            channelType: 120,
            maxUsers: 1,
            minLevel: 5,
            maxLevel: 99,
            port: 0,
            isSquare: true,
          },
        ],
      }),
    );
    try {
      // (1) Global adminCli positional arity catches dangerous missing-flag typos (e.g. `ban alice 12`!)
      await srv66.db.createAccount("p66_adm", "pass1234", "p66_adm", 0);
      for (const badArgs of [
        ["stats", "extra"],
        ["list-users", "10"],
        ["inspect", "p66_adm", "extra"],
        ["give-lucci", "p66_adm", "100", "200"],
        ["give-cash", "p66_adm", "100", "200"],
        ["give-item", "p66_adm", "1001", "5"],
        ["set-level", "p66_adm", "10", "9999"],
        ["create-coupon", "CP66", "1001", "10"],
        ["list-coupons", "extra"],
        ["delete-coupon", "CP66", "extra"],
        ["ban", "p66_adm", "12"],
        ["unban", "p66_adm", "extra"],
        ["set-gm", "p66_adm", "1", "extra"],
        ["reset-password", "p66_adm", "newpw123", "extra"],
        ["list-guilds", "10", "extra"],
        ["disband-guild", "1", "extra"],
        ["list-market", "10", "extra"],
        ["cancel-market", "1", "extra"],
        ["list-reports", "10", "nick", "extra"],
        ["delete-report", "1", "extra"],
        ["prune-old-reports", "30", "extra"],
        ["prune-expired-items", "extra"],
        ["prune-old-memos", "30", "extra"],
        ["prune-qmark", "extra"],
        ["prune-expired-gifts", "extra"],
        ["reclaim-expired-market", "extra"],
        ["run-maintenance", "extra"],
        ["db-check", "extra"],
        ["backup", "/tmp/p66.db", "extra"],
      ]) {
        await expect(runAdminCommand(srv66.db, badArgs)).rejects.toThrow(/Too many arguments/);
      }
      // Verify `ban p66_adm 12` did NOT silently apply a permanent ban!
      expect(srv66.db.findAccountByUsername("p66_adm")!.ban_until).toBeNull();
      // Multi-word `send-memo` MUST continue to work!
      expect(await runAdminCommand(srv66.db, ["send-memo", "p66_adm", "hello", "multi", "word"])).toContain(
        "Delivered memo",
      );

      // (2) Direct Square TCP C->S 6 enforces minLevel & maxUsers (blocks bypassing C->S 5)
      const uLow = await loginAndEnterChannel(srv66, "p66_low", "pass1234", 1);
      const uHi1 = await loginAndEnterChannel(srv66, "p66_hi1", "pass1234", 1);
      const uHi2 = await loginAndEnterChannel(srv66, "p66_hi2", "pass1234", 1);
      const sqLow = await TestClient.open(srv66.ports.squareTcp);
      const sqHi1 = await TestClient.open(srv66.ports.squareTcp);
      const sqHi2 = await TestClient.open(srv66.ports.squareTcp);
      try {
        const sendSqAuth = (cli: TestClient, user: string, key: number) => {
          const w = PacketWriter.withOpcode(6, 2);
          w.u8(1); w.str(user); w.u32(key);
          cli.send(w);
        };
        // Level 1 < minLevel 5 -> denied with S->C 14(2)
        sendSqAuth(sqLow, "p66_low", uLow.authKey);
        expect((await sqLow.waitOpcode(14)).reader.u8()).toBe(2);

        // Promote hi1 & hi2 to level 10; hi1 enters Square (cap=1), hi2 is denied S->C 14(2)
        const cHi2 = srv66.db.getCharacterByNickname("p66_hi2")!;
        await runAdminCommand(srv66.db, ["set-level", "p66_hi1", "10"]);
        await runAdminCommand(srv66.db, ["set-level", "p66_hi2", "10"]);
        sendSqAuth(sqHi1, "p66_hi1", uHi1.authKey);
        await sqHi1.waitOpcode(327);
        expect(srv66.world.squarePlayers.size).toBe(1);

        sendSqAuth(sqHi2, "p66_hi2", uHi2.authKey);
        expect((await sqHi2.waitOpcode(14)).reader.u8()).toBe(2);
        expect(srv66.world.squarePlayers.size).toBe(1);

        // (3) Exchange room: cannot pre-confirm without a partner, and joining resets prior stale offer
        const trA = await loginAndEnterChannel(srv66, "p66_ta", "pass1234", 2);
        const trB = await loginAndEnterChannel(srv66, "p66_tb", "pass1234", 2);
        try {
          const crEx = PacketWriter.withOpcode(75, 2);
          crEx.u8(0); crEx.str("ex66"); crEx.u8(1); crEx.u8(0); // CExchangeLobbyStrategy: subFlag=0, title, pCnt=1, charId=0
          trA.chClient.send(crEx);
          const r82e = (await trA.chClient.waitOpcode(82)).reader;
          expect(r82e.u8()).toBe(0);
          const exRoom = srv66.world.getRoom(2, 1)!;
          expect(exRoom.kind).toBe("exchange");
          const exId = exRoom.roomId;
          const exKey = exRoom.roomKey;
          // Offer 100 Lucci while alone
          const off = PacketWriter.withOpcode(100, 2);
          off.u8(3); off.u32(100); off.u8(0);
          trA.chClient.send(off);
          await Bun.sleep(20);
          expect(exRoom.slots[0]!.exchangeOffer?.lucci).toBe(100);
          // Attempt confirm (action=4) while alone -> MUST remain unconfirmed!
          const cfm = PacketWriter.withOpcode(100, 2); cfm.u8(4);
          trA.chClient.send(cfm);
          await Bun.sleep(20);
          expect(exRoom.slots[0]!.exchangeOffer?.confirmed).toBe(false);
          // Truncated exchange C->S 76 (mode=1 without password str) must NOT increment handlerErrors
          const errEx0 = srv66.world.metrics.handlerErrors + srv66.world.metrics.malformedPackets;
          const badJnEx = PacketWriter.withOpcode(76, 2);
          badJnEx.u16(exId); badJnEx.u32(exKey); badJnEx.u8(1);
          trB.chClient.send(badJnEx);
          await Bun.sleep(15);
          expect(srv66.world.metrics.handlerErrors + srv66.world.metrics.malformedPackets).toBe(errEx0);

          // When trB joins via CExchangeLobbyStrategy CS 76 (mode=0, pCnt=1, charId=0), trA's stale offer MUST be cleared!
          const jnEx = PacketWriter.withOpcode(76, 2);
          jnEx.u16(exId); jnEx.u32(exKey); jnEx.u8(0); jnEx.u8(1); jnEx.u8(0);
          trB.chClient.send(jnEx);
          await trB.chClient.waitOpcode(83);
          expect(exRoom.slots[0]!.exchangeOffer).toBeUndefined();
          expect(exRoom.slots[1]!.exchangeOffer).toBeUndefined();
        } finally {
          trA.chClient.close();
          trB.chClient.close();
        }

        // (4) Dead player C->S 134 does NOT earn free Lucci; truncated C->S 147 subType=6 string does not throw;
        //     settled C->S 108/109 bomb packets are dropped.
        const crB = PacketWriter.withOpcode(75, 2);
        crB.str("b66"); crB.str(""); crB.u8(0); crB.u8(1); crB.u8(0); crB.u32(1);
        uHi1.chClient.send(crB);
        const r82b = (await uHi1.chClient.waitOpcode(82)).reader;
        expect(r82b.u8()).toBe(0);
        const bid = r82b.u16();
        const bkey = r82b.u32();
        const jnB = PacketWriter.withOpcode(76, 2);
        jnB.u16(bid); jnB.u32(bkey); jnB.str("");
        uHi2.chClient.send(jnB);
        await uHi2.chClient.waitOpcode(83);
        const tmB = PacketWriter.withOpcode(87, 2); tmB.u8(1); uHi2.chClient.send(tmB);
        const rdB = PacketWriter.withOpcode(85, 2); rdB.u8(1); rdB.u32(0); uHi2.chClient.send(rdB);
        await Bun.sleep(20);
        const stB = PacketWriter.withOpcode(93, 2);
        stB.u32(1); stB.u32(0); stB.u8(0); stB.u32(1);
        uHi1.chClient.send(stB);
        await uHi1.chClient.waitOpcode(115); await uHi2.chClient.waitOpcode(115);
        uHi1.chClient.send(PacketWriter.withOpcode(130, 2));
        uHi2.chClient.send(PacketWriter.withOpcode(130, 2));
        await uHi1.chClient.waitOpcode(137); await uHi2.chClient.waitOpcode(137);

        const bRoom = srv66.world.getRoom(1, bid)!;
        // Mark hi2 slot 1 dead; CS 134 must NOT credit hi2 Lucci or mark tile broken!
        bRoom.slots[1]!.alive = false;
        const hi2LucciBefore = srv66.db.getCharacterById(cHi2.id)!.lucci;
        const deadBrk = PacketWriter.withOpcode(134, 2);
        deadBrk.u8(1); deadBrk.u32(10); deadBrk.u32(0); deadBrk.u8(4); deadBrk.u8(5);
        uHi2.chClient.send(deadBrk);
        await uHi1.chClient.waitOpcode(173);
        await uHi2.chClient.waitOpcode(173);
        expect(srv66.db.getCharacterById(cHi2.id)!.lucci).toBe(hi2LucciBefore);
        expect(bRoom.brokenBricks.size).toBe(0);

        // Truncated CS 147 subType=6 string safely relays SC 186 without throwing packet error
        const errBefore = srv66.world.metrics.handlerErrors + srv66.world.metrics.malformedPackets;
        const tb = PacketWriter.withOpcode(147, 2);
        tb.u8(6); tb.u16(99); // claims 99-byte string with 0 bytes following
        uHi1.chClient.send(tb);
        await uHi1.chClient.waitOpcode(186);
        expect(srv66.world.metrics.handlerErrors + srv66.world.metrics.malformedPackets).toBe(errBefore);

        // Settled CS 108/109 bomb kick/explode dropped (no mutation to room.bombs)
        bRoom.bombs.set(7, { bombId: 7, ownerSlot: 0, x: 1, y: 1, style: 0, flags: 0, placedAt: Date.now() });
        bRoom.matchSettled = true;
        const kick = PacketWriter.withOpcode(108, 2);
        kick.u8(0); kick.u16(7); kick.u8(1); kick.u8(1); kick.u8(9); kick.u8(9);
        uHi1.chClient.send(kick);
        const expB = PacketWriter.withOpcode(109, 2);
        expB.u16(7);
        uHi1.chClient.send(expB);
        await Bun.sleep(25);
        expect(bRoom.bombs.get(7)?.x).toBe(1);
      } finally {
        sqLow.close();
        sqHi1.close();
        sqHi2.close();
        uLow.chClient.close();
        uHi1.chClient.close();
        uHi2.chClient.close();
      }
    } finally {
      srv66.stop();
    }
  });

  test("83) Phase 67: Square PK/shortcut avoids Exchange channel, CS 388 cap/level SC 373(0) + fresh DB level, truncateCp950 NaN, readPackEntryRaw NaN, DB gender/charId/statusFlag clamp & closed-session notice/chat guards", async () => {
    // (1) truncateCp950 guards NaN / Infinity / fractional maxBytes
    expect(truncateCp950("爆爆王abc", Number.NaN)).toBe("");
    expect(truncateCp950("爆爆王abc", Number.POSITIVE_INFINITY)).toBe("");
    expect(truncateCp950("爆爆王abc", Number.NEGATIVE_INFINITY)).toBe("");
    expect(truncateCp950("abc", 0.9)).toBe("");
    expect(truncateCp950("爆爆王", 3.9)).toBe("爆");
    expect(truncateCp950("爆爆王", 4)).toBe("爆爆");

    // (2) readPackEntryRaw / readPackEntriesRaw reject NaN / Infinity / fractional offset & size on .idd files
    const tmpPackDir = mkdtempSync(join(tmpdir(), "bnb-p67-pack-"));
    try {
      writeFileSync(join(tmpPackDir, "Mini.idd"), new Uint8Array(64));
      for (const bad of [
        { name: "nan_off", offset: Number.NaN, size: 8, key: 0, crc: 0 },
        { name: "nan_sz", offset: 0, size: Number.NaN, key: 0, crc: 0 },
        { name: "inf_off", offset: Number.POSITIVE_INFINITY, size: 8, key: 0, crc: 0 },
        { name: "frac_off", offset: 1.5, size: 4, key: 0, crc: 0 },
        { name: "frac_sz", offset: 0, size: 2.5, key: 0, crc: 0 },
      ]) {
        await expect(readPackEntryRaw(tmpPackDir, "Mini", bad)).rejects.toThrow(/exceeds/);
        await expect(readPackEntriesRaw(tmpPackDir, "Mini", [bad])).rejects.toThrow(/exceeds/);
      }
    } finally {
      rmSync(tmpPackDir, { recursive: true, force: true });
    }

    const srv67 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        assetsDir: "",
        bindHost: "127.0.0.1",
        publicIp: "127.0.0.1",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: -1,
        seedWelcomeCoupon: false,
        channels: [
          {
            id: 1,
            name: "自由頻道 1",
            serverGroup: 0,
            channelType: 43,
            maxUsers: 50,
            minLevel: 1,
            maxLevel: 99,
            port: 0,
            isSquare: false,
          },
          {
            id: 2,
            name: "交換頻道",
            serverGroup: 0,
            channelType: 128,
            maxUsers: 50,
            minLevel: 1,
            maxLevel: 99,
            port: 0,
            isSquare: false,
          },
          {
            id: 3,
            name: "高手頻道",
            serverGroup: 0,
            channelType: 10,
            maxUsers: 50,
            minLevel: 5,
            maxLevel: 99,
            port: 0,
            isSquare: false,
          },
          {
            id: 99,
            name: "Square1Cap",
            serverGroup: 0,
            channelType: 120,
            maxUsers: 2,
            minLevel: 5,
            maxLevel: 99,
            port: 0,
            isSquare: true,
          },
        ],
      }),
    );
    try {
      // (3) DB createAccount gender clamp & updateCharacterCharId / updateCharacterStatusFlag NaN/clamp (no & 0xff wrap)
      const gNan = await srv67.db.createAccount("p67_gnan", "pass1234", "p67_gnan", Number.NaN);
      const gNeg = await srv67.db.createAccount("p67_gneg", "pass1234", "p67_gneg", -5);
      const gBig = await srv67.db.createAccount("p67_gbig", "pass1234", "p67_gbig", 99);
      expect(gNan.character.gender).toBe(0);
      expect(gNeg.character.gender).toBe(0);
      expect(gBig.character.gender).toBe(2);

      srv67.db.updateCharacterCharId(gNan.character.id, 7);
      srv67.db.updateCharacterCharId(gNan.character.id, Number.NaN);
      srv67.db.updateCharacterCharId(gNan.character.id, Number.POSITIVE_INFINITY);
      expect(srv67.db.getCharacterById(gNan.character.id)!.char_id).toBe(7);
      srv67.db.updateCharacterCharId(gNan.character.id, 300);
      expect(srv67.db.getCharacterById(gNan.character.id)!.char_id).toBe(255);
      srv67.db.updateCharacterCharId(gNan.character.id, -3);
      expect(srv67.db.getCharacterById(gNan.character.id)!.char_id).toBe(0);

      srv67.db.updateCharacterStatusFlag(gNan.character.id, 3);
      srv67.db.updateCharacterStatusFlag(gNan.character.id, Number.NaN);
      expect(srv67.db.getCharacterById(gNan.character.id)!.status_flag).toBe(3);
      srv67.db.updateCharacterStatusFlag(gNan.character.id, 260);
      expect(srv67.db.getCharacterById(gNan.character.id)!.status_flag).toBe(255);
      srv67.db.updateCharacterStatusFlag(gNan.character.id, -1);
      expect(srv67.db.getCharacterById(gNan.character.id)!.status_flag).toBe(0);

      // (4) C->S 5 fresh DB level check: lv1 user promoted via adminCli while on Login socket passes immediately
      const lc = await TestClient.open(srv67.ports.loginTcp);
      try {
        const syn = PacketWriter.withOpcode(0, 2);
        syn.u32(0); syn.u32(0); syn.u32(0); syn.u32(0);
        lc.send(syn);
        for (let i = 0; i < 4; i++) await lc.nextPacket();
        const lg = PacketWriter.withOpcode(2, 2);
        lg.u8(1);
        lg.encStr("p67_gnan", ENC_STR_KEY_USER);
        lg.encStr("pass1234", ENC_STR_KEY_PASS);
        lg.raw(new Uint8Array(16));
        lg.u32(0);
        lg.u32(ipv4ToHostU32("127.0.0.1"));
        lc.send(lg);
        await lc.waitOpcode(12);
        // lv1 denied on ch 3 (minLevel=5)
        const s5a = PacketWriter.withOpcode(5, 2); s5a.u8(10); s5a.u32(3);
        lc.send(s5a);
        expect((await lc.waitOpcode(7)).reader.u8()).toBe(0);
        // Promote via adminCli without re-login -> ch 3 now allowed!
        await runAdminCommand(srv67.db, ["set-level", "p67_gnan", "10"]);
        const s5b = PacketWriter.withOpcode(5, 2); s5b.u8(10); s5b.u32(3);
        lc.send(s5b);
        expect((await lc.waitOpcode(7)).reader.u8()).toBe(1);
      } finally {
        lc.close();
      }

      // (5) C->S 388 enforces Square minLevel & maxUsers with native S->C 373(0) without mutating authTokens
      const uExA = await loginAndEnterChannel(srv67, "p67_exa", "pass1234", 2); // Exchange channelType=128!
      const uExB = await loginAndEnterChannel(srv67, "p67_exb", "pass1234", 2); // Exchange channelType=128!
      const uExC = await loginAndEnterChannel(srv67, "p67_exc", "pass1234", 1);
      const sqA = await TestClient.open(srv67.ports.squareTcp);
      const sqB = await TestClient.open(srv67.ports.squareTcp);
      try {
        // Low-level uExA (lv1 < 5) gets S->C 373(0) and keeps targetChannelId === 2
        uExA.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uExA.chClient.waitOpcode(373)).reader.u8()).toBe(0);
        expect(srv67.world.authTokens.get(uExA.authKey)!.targetChannelId).toBe(2);

        // Promote all three via adminCli (tests fresh DB level read in C->S 388 without re-login!)
        await runAdminCommand(srv67.db, ["set-level", "p67_exa", "10"]);
        await runAdminCommand(srv67.db, ["set-level", "p67_exb", "10"]);
        await runAdminCommand(srv67.db, ["set-level", "p67_exc", "10"]);

        uExA.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uExA.chClient.waitOpcode(373)).reader.u8()).toBe(1);
        expect(srv67.world.authTokens.get(uExA.authKey)!.previousChannelId).toBe(2);

        uExB.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uExB.chClient.waitOpcode(373)).reader.u8()).toBe(1);
        expect(srv67.world.authTokens.get(uExB.authKey)!.previousChannelId).toBe(2);

        const sqAuth = (cli: TestClient, u: string, k: number) => {
          const w = PacketWriter.withOpcode(6, 2);
          w.u8(1); w.str(u); w.u32(k);
          cli.send(w);
        };
        sqAuth(sqA, "p67_exa", uExA.authKey);
        await sqA.waitOpcode(327);
        sqAuth(sqB, "p67_exb", uExB.authKey);
        await sqB.waitOpcode(327);
        expect(srv67.world.squarePlayers.size).toBe(2);

        // Square is now full (maxUsers=2): uExC gets S->C 373(0) and keeps targetChannelId === 1
        uExC.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uExC.chClient.waitOpcode(373)).reader.u8()).toBe(0);
        expect(srv67.world.authTokens.get(uExC.authKey)!.targetChannelId).toBe(1);

        // Same-account reconnect (uExA already inside Square) is STILL allowed via C->S 388!
        uExA.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uExA.chClient.waitOpcode(373)).reader.u8()).toBe(1);

        // (6) Square players coming from Exchange channel (id=2, chType=128) MUST get battle rooms in ch 1 (chType=43)!
        sqA.send(PacketWriter.withOpcode(390, 2));
        const sc352Short = (await sqA.waitOpcode(352)).reader;
        const shortRid = sc352Short.u16();
        sc352Short.u32();
        expect(srv67.world.getRoom(2, shortRid)).toBeUndefined();
        const shortRoom = srv67.world.getRoom(1, shortRid)!;
        expect(shortRoom.kind).toBe("battle");
        expect(shortRoom.channelType).toBe(43);

        // PK challenge accept (C->S 379 -> C->S 380 code=0) also lands in battle channel 1, NOT exchange channel 2!
        const spA = [...srv67.world.squarePlayers.values()].find((s) => s.authKey === uExA.authKey)!;
        const spB = [...srv67.world.squarePlayers.values()].find((s) => s.authKey === uExB.authKey)!;
        const chal = PacketWriter.withOpcode(379, 2);
        chal.u16(spA.slotIdx); chal.u16(spB.slotIdx);
        sqA.send(chal);
        await sqB.waitOpcode(350);
        const acc = PacketWriter.withOpcode(380, 2);
        acc.u16(spB.slotIdx); acc.u16(spA.slotIdx); acc.u8(0);
        sqB.send(acc);
        const pk352 = (await sqB.waitOpcode(352)).reader;
        const pkRid = pk352.u16();
        pk352.u32();
        expect((await sqA.waitOpcode(352)).reader.u16()).toBe(pkRid);
        expect(srv67.world.getRoom(2, pkRid)).toBeUndefined();
        const pkRoom = srv67.world.getRoom(1, pkRid)!;
        expect(pkRoom.kind).toBe("battle");
        expect(pkRoom.channelType).toBe(43);

        // (7) C->S 390 ignored when Square session already holds roomId !== null
        spA.session.roomId = shortRid;
        spA.session.lastSquareRoomAt = 0;
        const roomsBefore = srv67.world.roomsByChannel.get(1)?.size ?? 0;
        sqA.send(PacketWriter.withOpcode(390, 2));
        expect(await sqA.waitOpcode(352, 40).then(() => true, () => false)).toBe(false);
        expect(srv67.world.roomsByChannel.get(1)?.size ?? 0).toBe(roomsBefore);
        spA.session.roomId = null;

        // (8) Closed-session guard in sendSystemNotice & Square C->S 16 public chat
        let sendCalled = false;
        const origSend = spB.session.send.bind(spB.session);
        spB.session.send = (pkt: PacketWriter) => {
          sendCalled = true;
          origSend(pkt);
        };
        spB.session.closed = true;
        sendSystemNotice(spB.session, "should-skip");
        const chat = PacketWriter.withOpcode(16, 2);
        chat.u8(1); chat.str("hi square");
        sqA.send(chat);
        await sqA.waitOpcode(20);
        expect(sendCalled).toBe(false);
        spB.session.closed = false;
        spB.session.send = origSend;
      } finally {
        sqA.close();
        sqB.close();
        uExA.chClient.close();
        uExB.chClient.close();
        uExC.chClient.close();
      }
    } finally {
      srv67.stop();
    }
  });

  test("84) Phase 68: CRC slice bounds, createRoom/package/pool NaN guards, countSquarePlayers, orphan reap S->C 89, metricsHost trim", async () => {
    // (1) crc32 / crc8 / adler32 strict slice bounds (reject OOB / negative / NaN / Infinity / fractional)
    const sample = new Uint8Array([0x11, 0x22, 0x33, 0x44]);
    expect(crc32(0, sample, 1, 2)).toBe(crc32(0, sample.subarray(1, 3)));
    expect(crc8(0, sample, 1, 2)).toBe(crc8(0, sample.subarray(1, 3)));
    expect(adler32(sample, 0, 1, 2)).toBe(adler32(sample.subarray(1, 3), 0));
    expect(crc32(0x1234, sample, 4, 0)).toBe(0x1234);
    expect(crc8(0x5a, sample, 4, 0)).toBe(0x5a);
    expect(adler32(sample, 1, 4, 0)).toBe(1);
    const badSlices: Array<[number, number]> = [
      [-1, 1],
      [0, -1],
      [2, 3],
      [5, 0],
      [Number.NaN, 1],
      [0, Number.NaN],
      [0, Number.POSITIVE_INFINITY],
      [0.5, 1],
      [0, 1.5],
    ];
    for (const [off, len] of badSlices) {
      expect(() => crc32(0, sample, off, len)).toThrow(RangeError);
      expect(() => crc8(0, sample, off, len)).toThrow(RangeError);
      expect(() => adler32(sample, 0, off, len)).toThrow(RangeError);
    }

    // (2) loadConfig trims metricsHost
    const trimmedCfg = loadConfig({ metricsHost: "  127.0.0.1  " });
    expect(trimmedCfg.metricsHost).toBe("127.0.0.1");

    // (3) pickWeightedShopItem handles non-finite rollFn in both weighted and uniform modes
    const resolvedPool = validateAndResolveWeightedPool(
      "gachaPool",
      [
        { itemId: 1001, weight: 10 },
        { itemId: 1002, weight: 90 },
      ],
      SHOP_ITEM_MAP,
      new Map(),
    );
    expect(pickWeightedShopItem(resolvedPool, DEFAULT_SHOP_ITEMS, () => Number.NaN).itemId).toBe(1001);
    expect(pickWeightedShopItem(resolvedPool, DEFAULT_SHOP_ITEMS, () => Number.POSITIVE_INFINITY).itemId).toBe(1001);
    expect(pickWeightedShopItem(resolvedPool, DEFAULT_SHOP_ITEMS, () => 999999).itemId).toBe(1002);
    const firstUniform = DEFAULT_SHOP_ITEMS.find((it) => it.category <= 10)!;
    const allUniform = DEFAULT_SHOP_ITEMS.filter((it) => it.category <= 10);
    expect(pickWeightedShopItem(null, DEFAULT_SHOP_ITEMS, () => Number.NaN).itemId).toBe(firstUniform.itemId);
    expect(pickWeightedShopItem(null, DEFAULT_SHOP_ITEMS, () => Number.NEGATIVE_INFINITY).itemId).toBe(firstUniform.itemId);
    expect(pickWeightedShopItem(null, DEFAULT_SHOP_ITEMS, () => 999999).itemId).toBe(allUniform[allUniform.length - 1]!.itemId);

    // (4) expandPackageItems guards NaN maxDepth/maxItems/repeatCount; mergeServerCatalogs validates repeatCount 1..99
    const nanPkgMap = new Map([[8001, [{ packageItemId: 8001, childItemId: 1001, repeatCount: Number.NaN }]]]);
    const expandedNan = expandPackageItems(nanPkgMap, SHOP_ITEM_MAP, 8001, {
      maxDepth: Number.NaN,
      maxItems: Number.NaN,
    });
    expect(expandedNan).not.toBeNull();
    expect(expandedNan!.length).toBe(1);
    expect(expandedNan![0]!.itemId).toBe(1001);

    const infPkgMap = new Map([[8001, [{ packageItemId: 8001, childItemId: 1001, repeatCount: Number.POSITIVE_INFINITY }]]]);
    expect(expandPackageItems(infPkgMap, SHOP_ITEM_MAP, 8001, { maxItems: 5 })?.length).toBe(1);
    const hugePkgMap = new Map([[8001, [{ packageItemId: 8001, childItemId: 1001, repeatCount: 999 }]]]);
    expect(() => expandPackageItems(hugePkgMap, SHOP_ITEM_MAP, 8001, { maxItems: 5 })).toThrow(/max expanded items/);

    for (const badRepeat of [0, -1, 100, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        mergeServerCatalogs({
          extraPackages: [{ packageItemId: 8001, childItemId: 1001, repeatCount: badRepeat }],
        }),
      ).toThrow(/repeatCount/);
    }

    // (5) Live server: createRoom NaN/invalid guards, orphan reap callback + S->C 89 broadcast, countSquarePlayers closed filter
    const srv68 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        metricsPort: 0,
        metricsHost: "  127.0.0.1  ",
        channels: [
          { id: 1, name: "自由頻道 1", serverGroup: 0, channelType: 1, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
          { id: 2, name: "自由廣場", serverGroup: 0, channelType: 1, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0, isSquare: true },
          { id: 3, name: "激戰頻道 1", serverGroup: 0, channelType: 43, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
          { id: 4, name: "交易頻道", serverGroup: 0, channelType: 128, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
        ],
      }),
    );
    try {
      expect(srv68.config.metricsHost).toBe("127.0.0.1");
      const healthRes = await fetch(`http://127.0.0.1:${srv68.ports.metricsHttp}/health`);
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");

      // createRoom NaN maxPlayers / invalid mapId fall back cleanly
      const rNan = srv68.world.createRoom({
        channelId: 1,
        channelType: 1,
        kind: "battle",
        title: "NaNGuard",
        password: "",
        gameMode: 0,
        roomOption: 0,
        mapId: Number.NaN,
        maxPlayers: Number.NaN,
      })!;
      expect(rNan.maxPlayers).toBe(8);
      expect(rNan.mapId).toBe(1);
      expect(rNan.mapCode).toBe(1);
      expect(rNan.slots.filter((s) => s.state === "open").length).toBe(8);

      const rFrac = srv68.world.createRoom({
        channelId: 1,
        channelType: 1,
        kind: "battle",
        title: "FracGuard",
        password: "",
        gameMode: 0,
        roomOption: 0,
        mapId: -5,
        maxPlayers: 3.9,
      })!;
      expect(rFrac.maxPlayers).toBe(3);
      expect(rFrac.mapId).toBe(1);
      expect(rFrac.slots.filter((s) => s.state === "open").length).toBe(3);

      const rInf = srv68.world.createRoom({
        channelId: 1,
        channelType: 1,
        kind: "exchange",
        title: "InfGuard",
        password: "",
        gameMode: 0,
        roomOption: 0,
        mapId: Number.POSITIVE_INFINITY,
        maxPlayers: Number.POSITIVE_INFINITY,
      })!;
      expect(rInf.maxPlayers).toBe(2);
      expect(rInf.mapId).toBe(1);

      // Clean up rFrac / rInf; keep rNan aged for orphan reap + S->C 89 check
      srv68.world.deleteRoomIfEmpty(rFrac);
      srv68.world.deleteRoomIfEmpty(rInf);

      const uLobby = await loginAndEnterChannel(srv68, "p68lobby", "pass1234", 1);
      const uSq = await loginAndEnterChannel(srv68, "p68sq", "pass1234", 1);
      const sqClient = await TestClient.open(srv68.ports.squareTcp);
      try {
        // Reap aged orphan rNan with broadcastRoomDelete callback -> lobby receives S->C 89
        rNan.createdAt = Date.now() - 120_000;
        const freshRoom = srv68.world.createRoom({
          channelId: 1,
          channelType: 1,
          kind: "battle",
          title: "Fresh",
          password: "",
          gameMode: 0,
          roomOption: 0,
          mapId: 2,
        })!;
        const reapedIds: number[] = [];
        const count = srv68.world.reapOrphanRooms(60_000, Date.now(), (rm) => {
          reapedIds.push(rm.roomId);
          broadcastRoomDelete(srv68.world, rm.channelId, rm.roomId, rm.roomKey);
        });
        expect(count).toBe(1);
        expect(reapedIds).toEqual([rNan.roomId]);
        expect(srv68.world.getRoom(1, rNan.roomId)).toBeUndefined();
        expect(srv68.world.getRoom(1, freshRoom.roomId)).toBeDefined();
        const delPkt = await uLobby.chClient.waitOpcode(89);
        expect(delPkt.reader.u16()).toBe(rNan.roomId);
        expect(delPkt.reader.u32()).toBe(rNan.roomKey);
        srv68.world.deleteRoomIfEmpty(freshRoom);

        // Square user enters -> countSquarePlayers=1; mark closed -> count=0 across snapshot, Prometheus & S->C 12
        uSq.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uSq.chClient.waitOpcode(373)).reader.u8()).toBe(1);
        const cs6 = PacketWriter.withOpcode(6, 2);
        cs6.u8(1);
        cs6.str("p68sq");
        cs6.u32(uSq.authKey);
        sqClient.send(cs6);
        await sqClient.waitOpcode(327);
        expect(srv68.world.countSquarePlayers()).toBe(1);
        expect(srv68.world.getMetricsSnapshot().squarePlayers).toBe(1);
        expect(srv68.world.getMetricsSnapshot().channels.find((c) => c.id === 2)?.users).toBe(1);

        const sp = [...srv68.world.squarePlayers.values()][0]!;
        sp.session.closed = true;
        expect(srv68.world.countSquarePlayers()).toBe(0);
        expect(srv68.world.getMetricsSnapshot().squarePlayers).toBe(0);
        expect(srv68.world.getMetricsSnapshot().channels.find((c) => c.id === 2)?.users).toBe(0);
        expect(srv68.world.formatPrometheusMetrics()).toContain("bnb_square_players 0\n");

        // Verify live S->C 12 channel user counts reflect countSquarePlayers() (0 while closed, 1 when open)
        const lobbySess = [...srv68.world.sessions].find((s) => !s.closed && s.service === "channel" && s.players[0]?.account.username === "p68lobby")!;
        sendChannelUserCounts(srv68.world, lobbySess);
        const sc12Closed = await uLobby.chClient.waitOpcode(12);
        expect(sc12Closed.reader.u16()).toBe(4);
        sc12Closed.reader.u16(); // ch 1
        expect(sc12Closed.reader.u16()).toBe(0); // ch 2 (Square)

        sp.session.closed = false;
        sendChannelUserCounts(srv68.world, lobbySess);
        const sc12Open = await uLobby.chClient.waitOpcode(12);
        expect(sc12Open.reader.u16()).toBe(4);
        sc12Open.reader.u16(); // ch 1
        expect(sc12Open.reader.u16()).toBe(1); // ch 2 (Square)
      } finally {
        sqClient.close();
        uSq.chClient.close();
        uLobby.chClient.close();
      }
    } finally {
      srv68.stop();
    }
  });

  test("85) Phase 69: out-of-range Date formatting, writeInventoryItem equipSlot, smokeProbe token/UDP guard, CS 277 unowned preserve, CS 379/380 in-room guard, cross-service guild invite clear & memo date guard", async () => {
    // (1) formatDateStr / formatDateTimeTw reject finite timestamps beyond JS Date ±8.64e15ms (no "NaN-NaN-NaN")
    for (const oob of [1e16, -1e16, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, 8.64e15, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatDateStr(oob)).toBe("1970-01-01");
      expect(formatDateTimeTw(oob)).toBe("1970-01-01 00:00");
    }
    expect(formatDateStr(Date.UTC(2026, 0, 1, 16, 0, 0))).toBe("2026-01-02");
    expect(formatDateTimeTw(Date.UTC(2026, 0, 1, 16, 30, 0))).toBe("2026-01-02 00:30");

    // (2) writeInventoryItem normalizes fractional/NaN/OOB equip_slot to 0xff
    for (const [slot, expected] of [
      [0, 0],
      [5, 5],
      [2.5, 0xff],
      [Number.NaN, 0xff],
      [-1, 0xff],
      [255, 0xff],
      [256, 0xff],
    ] as const) {
      const pw = new PacketWriter(3);
      writeInventoryItem(pw, {
        uid: 1,
        char_id: 1,
        item_id: 1001,
        equip_slot: slot,
        quantity: 1,
        custom_text: "",
        expire_ms: 0,
        flags: 0,
      });
      const pr = new PacketReader(pw.toBytes(), 3);
      expect(pr.u32()).toBe(1001);
      expect(pr.u8()).toBe(expected);
    }

    // (3) smokeProbe parseSmokeCliArgs trims --metrics-token & honors explicit empty override
    expect(parseSmokeCliArgs(["--metrics-token", "  tok123  "], { BNB_METRICS_TOKEN: "envTok" }).options.metricsToken).toBe("tok123");
    expect(parseSmokeCliArgs(["--metrics-token", "   "], { BNB_METRICS_TOKEN: "envTok" }).options.metricsToken).toBeUndefined();
    expect(parseSmokeCliArgs([], { BNB_METRICS_TOKEN: "  envTok  " }).options.metricsToken).toBe("envTok");

    // (4) Live server regressions
    const srv69 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        channels: [
          { id: 1, name: "自由頻道 1", serverGroup: 0, channelType: 1, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
          { id: 2, name: "自由廣場", serverGroup: 0, channelType: 1, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0, isSquare: true },
          { id: 3, name: "激戰頻道 1", serverGroup: 0, channelType: 43, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
          { id: 4, name: "交易頻道", serverGroup: 0, channelType: 128, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
        ],
      }),
    );
    try {
      // runSmokeProbe catches synchronous dgram sock.send RangeError on invalid port cleanly
      const badUdpRep = await runSmokeProbe({
        host: "127.0.0.1",
        loginPort: srv69.ports.loginTcp,
        loginUdpPort: 70000,
        channelPort: srv69.ports.channelTcp,
        shopPort: srv69.ports.shopTcp,
        squarePort: srv69.ports.squareTcp,
        timeoutMs: 500,
      });
      expect(badUdpRep.ok).toBe(false);
      expect(badUdpRep.checks[0]!.name).toBe("udp-probe:70000");
      expect(badUdpRep.checks[0]!.ok).toBe(false);

      const uA = await loginAndEnterChannel(srv69, "p69_a", "pass1234", 1);
      const uB = await loginAndEnterChannel(srv69, "p69_b", "pass1234", 1);
      const sqA = await TestClient.open(srv69.ports.squareTcp);
      const sqB = await TestClient.open(srv69.ports.squareTcp);
      try {
        const chA = srv69.db.getCharacterByNickname("p69_a")!;
        const chB = srv69.db.getCharacterByNickname("p69_b")!;

        // (4a) C->S 277 preserves existing equipped item when given non-zero unowned itemId; 0 still clears slot
        const ownedHat = srv69.db.addInventoryItem(chA.id, 5001, 1, 0, "", 3);
        const eqUnowned = PacketWriter.withOpcode(277, 2);
        eqUnowned.u8(0); eqUnowned.u8(0); eqUnowned.u16(1); eqUnowned.u8(3); eqUnowned.u32(999999);
        uA.chClient.send(eqUnowned);
        await uA.chClient.waitOpcode(197);
        expect(srv69.db.getInventoryItem(chA.id, ownedHat.uid)!.equip_slot).toBe(3);

        const eqClear = PacketWriter.withOpcode(277, 2);
        eqClear.u8(0); eqClear.u8(0); eqClear.u16(1); eqClear.u8(3); eqClear.u32(0);
        uA.chClient.send(eqClear);
        await uA.chClient.waitOpcode(197);
        expect(srv69.db.getInventoryItem(chA.id, ownedHat.uid)!.equip_slot).toBe(0xff);

        // (4b) C->S 301 memo with out-of-range created_at emits safe 1970-01-01 08:00 (not 0/0/0/0)
        srv69.db.db
          .query("INSERT INTO memos (to_char_id, from_name, body, is_read, created_at) VALUES (?, ?, ?, 0, ?)")
          .run(chA.id, "sys", "oob-date", 1e16);
        const listMemo = PacketWriter.withOpcode(301, 2);
        listMemo.str(chA.nickname); listMemo.u8(0);
        uA.chClient.send(listMemo);
        const sc243 = await uA.chClient.waitOpcode(243);
        expect(sc243.reader.u8()).toBe(15);
        expect(sc243.reader.u8()).toBe(1);
        sc243.reader.u32(); // id
        expect(sc243.reader.str()).toBe("sys");
        expect(sc243.reader.str()).toBe("oob-date");
        expect(sc243.reader.u16()).toBe(1970);
        expect(sc243.reader.u16()).toBe(1);
        expect(sc243.reader.u16()).toBe(1);
        expect(sc243.reader.u16()).toBe(8);

        // Both enter Square
        uA.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uA.chClient.waitOpcode(373)).reader.u8()).toBe(1);
        uB.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uB.chClient.waitOpcode(373)).reader.u8()).toBe(1);
        for (const [cli, user, key] of [
          [sqA, "p69_a", uA.authKey],
          [sqB, "p69_b", uB.authKey],
        ] as const) {
          const w = PacketWriter.withOpcode(6, 2);
          w.u8(1); w.str(user); w.u32(key);
          cli.send(w);
          await cli.waitOpcode(327);
        }
        const spA = [...srv69.world.squarePlayers.values()].find((p) => p.session.players[0]?.character.id === chA.id)!;
        const spB = [...srv69.world.squarePlayers.values()].find((p) => p.session.players[0]?.character.id === chB.id)!;

        // (4c) C->S 339 action=0 (approve guild request) clears pendingGuildInvite on Square session too
        const guild = srv69.db.createGuild(chA.id, "P69公會", "intro", "notice", "P69")!;
        srv69.world.syncCharacterCache(chA.id);
        srv69.db.addGuildRequest(guild.id, chB.id, "hello");
        spB.session.pendingGuildInvite = {
          guildId: guild.id + 99,
          fromCharId: 999,
          fromName: "other",
          targetCharId: chB.id,
          issuedAt: Date.now(),
        };
        const approve = PacketWriter.withOpcode(339, 2);
        approve.u8(0); approve.u32(guild.id); approve.u16(1); approve.str(chB.nickname);
        uA.chClient.send(approve);
        const sc300 = await uA.chClient.waitOpcode(300);
        expect(sc300.reader.u8()).toBe(1);
        expect(spB.session.pendingGuildInvite).toBeNull();

        // (4d) C->S 379 ignored when challenger or target already has roomId !== null
        spA.session.roomId = 77;
        const inv1 = PacketWriter.withOpcode(379, 2);
        inv1.u16(spA.slotIdx); inv1.u16(spB.slotIdx);
        sqA.send(inv1);
        expect(await sqB.waitOpcode(350, 40).then(() => true, () => false)).toBe(false);
        expect(spB.session.pendingPkChallenges.size).toBe(0);
        spA.session.roomId = null;

        spB.session.roomId = 78;
        const inv2 = PacketWriter.withOpcode(379, 2);
        inv2.u16(spA.slotIdx); inv2.u16(spB.slotIdx);
        sqA.send(inv2);
        expect(await sqB.waitOpcode(350, 40).then(() => true, () => false)).toBe(false);
        expect(spB.session.pendingPkChallenges.size).toBe(0);
        spB.session.roomId = null;

        // (4e) C->S 380 accept when challenger became busy (roomId !== null) returns S->C 351(code=1), no S->C 352, no orphan room
        const invOk = PacketWriter.withOpcode(379, 2);
        invOk.u16(spA.slotIdx); invOk.u16(spB.slotIdx);
        sqA.send(invOk);
        expect((await sqB.waitOpcode(350)).reader.u16()).toBe(spA.slotIdx);

        spA.session.roomId = 79;
        const roomsBefore = srv69.world.roomsByChannel.get(1)?.size ?? 0;
        const prevTarget = srv69.world.authTokens.get(uB.authKey)!.targetChannelId;
        const accBusy = PacketWriter.withOpcode(380, 2);
        accBusy.u16(spB.slotIdx); accBusy.u16(spA.slotIdx); accBusy.u8(0);
        sqB.send(accBusy);
        const r351B = await sqB.waitOpcode(351);
        expect(r351B.reader.u16()).toBe(spB.slotIdx);
        expect(r351B.reader.u8()).toBe(1);
        const r351A = await sqA.waitOpcode(351);
        expect(r351A.reader.u16()).toBe(spB.slotIdx);
        expect(r351A.reader.u8()).toBe(1);
        expect(await sqB.waitOpcode(352, 40).then(() => true, () => false)).toBe(false);
        expect(srv69.world.roomsByChannel.get(1)?.size ?? 0).toBe(roomsBefore);
        expect(srv69.world.authTokens.get(uB.authKey)!.targetChannelId).toBe(prevTarget);
        spA.session.roomId = null;

        // (4f) adminCli ban uses formatIsoSafe cleanly
        const banOut = await runAdminCommand(srv69.db, ["ban", "p69_b", "--hours", "2"]);
        expect(banOut).toMatch(/^Banned account p69_b until \d{4}-\d{2}-\d{2}T/);
      } finally {
        sqA.close();
        sqB.close();
        uA.chClient.close();
        uB.chClient.close();
      }
    } finally {
      srv69.stop();
    }
  });

  test("86) Phase 70: timed stackable gift qty, non-giftable package child block, join_mode=1 invite clear, post-marriage proposal purge, pre-start CS 141 anti-farm & resolveInventoryItem(now)", async () => {
    const srv70 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        extraShopItems: [
          {
            itemId: 9701,
            category: 1,
            name: "限時水球包",
            resourceName: "Icon/Slot000",
            desc: "timed stackable gift test",
            price: 100,
            currency: "lucci",
            quantity: 12,
            days: 7,
            marketable: false,
            sellBackLucci: 0,
          },
          {
            itemId: 9702,
            category: 39,
            name: "公會徽章券",
            resourceName: "Icon/Slot000",
            role: "guild_mark",
            desc: "non-giftable guild mark",
            price: 100,
            currency: "lucci",
            quantity: 1,
            days: 0,
            marketable: false,
            sellBackLucci: 0,
          },
          {
            itemId: 9703,
            category: 11,
            name: "含公會券禮包",
            resourceName: "Icon/Set_defaulticon",
            desc: "wrapper containing non-giftable guild mark",
            price: 200,
            currency: "lucci",
            quantity: 1,
            days: 0,
            marketable: false,
            sellBackLucci: 0,
          },
        ],
        extraPackages: [
          { packageItemId: 9703, childItemId: 1001, repeatCount: 1, flags: 0 },
          { packageItemId: 9703, childItemId: 9702, repeatCount: 1, flags: 0 },
        ],
        channels: [
          { id: 1, name: "自由頻道 1", serverGroup: 0, channelType: 1, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
          { id: 2, name: "自由廣場", serverGroup: 0, channelType: 1, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0, isSquare: true },
          { id: 3, name: "激戰頻道 1", serverGroup: 0, channelType: 43, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
          { id: 4, name: "交易頻道", serverGroup: 0, channelType: 128, maxUsers: 50, minLevel: 0, maxLevel: 999, port: 0 },
        ],
      }),
    );
    try {
      const uA = await loginAndEnterChannel(srv70, "p70_a", "pass1234", 1);
      const uB = await loginAndEnterChannel(srv70, "p70_b", "pass1234", 1);
      const uC = await loginAndEnterChannel(srv70, "p70_c", "pass1234", 1);
      const sqB = await TestClient.open(srv70.ports.squareTcp);
      try {
        const chA = srv70.db.getCharacterByNickname("p70_a")!;
        const chB = srv70.db.getCharacterByNickname("p70_b")!;
        const chC = srv70.db.getCharacterByNickname("p70_c")!;

        // (1) resolveInventoryItem forwards explicit `now` timestamp to prefer unexpired stack at that instant
        const tBase = 1_700_000_000_000;
        const expRow = srv70.db.addInventoryItem(chA.id, 9701, 1, tBase - 1_000);
        const liveRow = srv70.db.addInventoryItem(chA.id, 9701, 5, tBase + 60_000);
        expect(srv70.db.resolveInventoryItem(chA.id, 9701, tBase)?.uid).toBe(liveRow.uid);
        expect(srv70.db.resolveInventoryItem(chA.id, 9701, tBase - 5_000)?.uid).toBe(expRow.uid);
        expect(srv70.db.resolveInventoryItem(chA.id, 0, tBase)).toBeNull();

        // (2) Timed stackable gift preserves full def.quantity (12, not 1) on C->S 275 claim
        const giftOk = PacketWriter.withOpcode(283, 2);
        giftOk.u32(9701); giftOk.str(chB.nickname); giftOk.str("enjoy 12x");
        uA.chClient.send(giftOk);
        const sc238Ok = await uA.chClient.waitOpcode(238);
        expect(sc238Ok.reader.str()).toBe(chB.nickname);
        expect(sc238Ok.reader.u32()).toBe(9701);
        sc238Ok.reader.raw(8);
        expect(sc238Ok.reader.u8()).toBe(0);

        await uB.chClient.waitOpcode(204);
        const pendingGifts = srv70.db.getUnclaimedGifts(chB.id);
        expect(pendingGifts.length).toBe(1);
        const claim = PacketWriter.withOpcode(275, 2);
        claim.u8(0); claim.u16(1); claim.u32(pendingGifts[0]!.id); claim.u32(1);
        uB.chClient.send(claim);
        await uB.chClient.waitOpcode(196);
        const claimedInv = srv70.db.getInventory(chB.id).find((i) => i.item_id === 9701)!;
        expect(claimedInv.quantity).toBe(12);
        expect(claimedInv.expire_ms).toBeGreaterThan(Date.now());

        // (3) Package wrapping a non-giftable guild_mark child (9703 -> 9702) is blocked by C->S 283 (status=1)
        const lucciBeforeBadGift = srv70.db.getCharacterById(chA.id)!.lucci;
        const giftBadPkg = PacketWriter.withOpcode(283, 2);
        giftBadPkg.u32(9703); giftBadPkg.str(chB.nickname); giftBadPkg.str("sneak");
        uA.chClient.send(giftBadPkg);
        const sc238Bad = await uA.chClient.waitOpcode(238);
        expect(sc238Bad.reader.str()).toBe(chB.nickname);
        expect(sc238Bad.reader.u32()).toBe(9703);
        sc238Bad.reader.raw(8);
        expect(sc238Bad.reader.u8()).toBe(1);
        expect(srv70.db.getCharacterById(chA.id)!.lucci).toBe(lucciBeforeBadGift);
        expect(srv70.db.getUnclaimedGifts(chB.id).length).toBe(0);

        // (4) Open-recruitment guild join (join_mode=1) clears pendingGuildInvite across ALL active sessions (incl. Square)
        uB.chClient.send(PacketWriter.withOpcode(388, 2));
        expect((await uB.chClient.waitOpcode(373)).reader.u8()).toBe(1);
        const sqAuth = PacketWriter.withOpcode(6, 2);
        sqAuth.u8(1); sqAuth.str("p70_b"); sqAuth.u32(uB.authKey);
        sqB.send(sqAuth);
        await sqB.waitOpcode(327);
        const spB = [...srv70.world.squarePlayers.values()][0]!;
        const openGuild = srv70.db.createGuild(chA.id, "P70開放公會", "hi", "note", "P70")!;
        srv70.db.db.query("UPDATE guilds SET join_mode = 1 WHERE id = ?").run(openGuild.id);
        srv70.world.syncCharacterCache(chA.id);
        spB.session.pendingGuildInvite = {
          guildId: openGuild.id + 55,
          fromCharId: chC.id,
          fromName: chC.nickname,
          targetCharId: chB.id,
          issuedAt: Date.now(),
        };
        const applyOpen = PacketWriter.withOpcode(340, 2);
        applyOpen.str(chB.nickname); applyOpen.u32(openGuild.id);
        uB.chClient.send(applyOpen);
        const sc298 = await uB.chClient.waitOpcode(298);
        expect(sc298.reader.u8()).toBe(1);
        expect(spB.session.pendingGuildInvite).toBeNull();

        // (5) Accepting a couple proposal (C->S 308) purges stale inbound/outbound proposals for both newlyweds
        const sessA = [...srv70.world.sessions].find((s) => !s.closed && s.service === "channel" && s.players[0]?.character.id === chA.id)!;
        const sessB = [...srv70.world.sessions].find((s) => !s.closed && s.service === "channel" && s.players[0]?.character.id === chB.id)!;
        const sessC = [...srv70.world.sessions].find((s) => !s.closed && s.service === "channel" && s.players[0]?.character.id === chC.id)!;
        sessB.pendingProposals.set(chB.id, { fromCharId: chA.id, fromName: chA.nickname, fromPlayerIdx: 0, ringType: 1, message: "marry" });
        sessC.pendingProposals.set(chC.id, { fromCharId: chA.id, fromName: chA.nickname, fromPlayerIdx: 0, ringType: 1, message: "stale-out" });
        sessA.pendingProposals.set(chA.id, { fromCharId: chC.id, fromName: chC.nickname, fromPlayerIdx: 0, ringType: 1, message: "stale-in" });
        const accCouple = PacketWriter.withOpcode(308, 2);
        accCouple.u8(0); accCouple.u8(1);
        uB.chClient.send(accCouple);
        await uB.chClient.waitOpcode(252);
        await uA.chClient.waitOpcode(252);
        expect(sessB.pendingProposals.size).toBe(0);
        expect(sessC.pendingProposals.size).toBe(0);
        expect(sessA.pendingProposals.size).toBe(0);

        // (1b) Direct DB claimGift with isTimed clamps default / NaN quantity to 1
        const gDef = srv70.db.addGift(chC.id, chA.nickname, 9701, 5, "default qty", 200, Date.now() + 86_400_000);
        expect(srv70.db.claimGift(chC.id, gDef.id, { isTimed: true })?.id).toBe(gDef.id);
        expect(srv70.db.getInventory(chC.id).find((i) => i.item_id === 9701)?.quantity).toBe(1);
        const gNan = srv70.db.addGift(chC.id, chA.nickname, 1001, 3, "nan qty", 200, Date.now() + 86_400_000);
        expect(srv70.db.claimGift(chC.id, gNan.id, { isTimed: true, quantity: Number.NaN })?.id).toBe(gNan.id);
        expect(
          srv70.db
            .getInventory(chC.id)
            .some((i) => i.item_id === 1001 && i.expire_ms > 0 && i.quantity === 1),
        ).toBe(true);

        // (6) Pre-match-start (before S->C 137) C->S 141 must NOT prematurely settle same-team co-op room
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("P70Coop"); cr.str(""); cr.u8(14); cr.u8(1); cr.u8(0); cr.u32(1);
        uA.chClient.send(cr);
        const sc82 = await uA.chClient.waitOpcode(82);
        expect(sc82.reader.u8()).toBe(0);
        const rid = sc82.reader.u16();
        const rkey = sc82.reader.u32();

        const jr = PacketWriter.withOpcode(76, 2);
        jr.u16(rid); jr.u32(rkey); jr.str(""); jr.u8(0);
        uC.chClient.send(jr);
        await uC.chClient.waitOpcode(83);

        // Put both on team 0 (same team), mark C ready, start game (do NOT send C->S 104 map loaded yet)
        const room = srv70.world.getRoom(1, rid)!;
        room.slots[0]!.teamId = 0;
        room.slots[1]!.teamId = 0;
        room.slots[1]!.ready = true;
        const st93 = PacketWriter.withOpcode(93, 2);
        st93.u8(1);
        uA.chClient.send(st93);
        await uA.chClient.waitOpcode(115);
        expect(room.isPlaying).toBe(true);
        expect(room.matchStarted).toBe(false);

        const expBefore = srv70.db.getCharacterById(chA.id)!.exp;
        const lucciBefore = srv70.db.getCharacterById(chA.id)!.lucci;
        const pre141 = PacketWriter.withOpcode(141, 2); pre141.u8(0);
        uA.chClient.send(pre141);
        await Bun.sleep(40);
        expect(room.matchSettled).toBe(false);
        expect(srv70.db.getCharacterById(chA.id)!.exp).toBe(expBefore);
        expect(srv70.db.getCharacterById(chA.id)!.lucci).toBe(lucciBefore);

        // Once both finish map load (C->S 130 -> S->C 137), matchStarted becomes true
        uA.chClient.send(PacketWriter.withOpcode(130, 2));
        uC.chClient.send(PacketWriter.withOpcode(130, 2));
        await uA.chClient.waitOpcode(137);
        expect(room.matchStarted).toBe(true);
      } finally {
        sqB.close();
        uA.chClient.close();
        uB.chClient.close();
        uC.chClient.close();
      }
    } finally {
      srv70.stop();
    }
  });

  test("87) Phase 71: CS 277 dup-item unequip & replyIdx, CS 279 expiry, equipped delete/sell/market/exchange protection, guild_posts author_char_id rename safety, package/expiring coupon redeem, CS 95/151 isPlaying guard & /lucci shop SC 281 sync", async () => {
    const srv71 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        extraShopItems: [
          {
            itemId: 9711,
            category: 9,
            name: "可交易測試帽",
            resourceName: "Icon/Slot000",
            desc: "marketable hat",
            price: 500,
            currency: "lucci",
            quantity: 1,
            days: 0,
            marketable: true,
            sellBackLucci: 200,
          },
          {
            itemId: 9712,
            category: 11,
            name: "序號測試禮包",
            resourceName: "Icon/Set_defaulticon",
            desc: "coupon bundle",
            price: 1000,
            currency: "lucci",
            quantity: 1,
            days: 0,
            marketable: false,
            sellBackLucci: 0,
          },
        ],
        extraPackages: [
          { packageItemId: 9712, childItemId: 1001, repeatCount: 1, flags: 0 },
          { packageItemId: 9712, childItemId: 1002, repeatCount: 2, flags: 0 },
        ],
      }),
    );
    try {
      const uA = await loginAndEnterChannel(srv71, "p71_a", "pass1234", 1);
      const uB = await loginAndEnterChannel(srv71, "p71_b", "pass1234", 1);
      const uC = await loginAndEnterChannel(srv71, "p71_c", "pass1234", 1);
      const shopA = await TestClient.open(srv71.ports.shopTcp);
      try {
        const chA = srv71.db.getCharacterByNickname("p71_a")!;
        const chB = srv71.db.getCharacterByNickname("p71_b")!;
        const chC = srv71.db.getCharacterByNickname("p71_c")!;

        // Authenticate uA on Shop TCP (C->S 37) to verify /lucci live S->C 281 push
        const shAuth = PacketWriter.withOpcode(37, 2);
        shAuth.u8(1); shAuth.u8(1); shAuth.str("p71_a"); shAuth.u32(uA.authKey); shAuth.u8(0);
        shAuth.u32(srv71.world.itemCatalogStream.streamHash);
        shopA.send(shAuth);
        await shopA.waitOpcode(196);

        // (1) C->S 277: duplicate item_id unequip (0xFF) targets the actually-equipped row (even with higher uid),
        //     and out-of-range playerIdx replies with normalized replyIdx=0 in S->C 197
        const hatLoose = srv71.db.addInventoryItem(chA.id, 9711, 1, 0, "", 0xff);
        const hatWorn = srv71.db.addInventoryItem(chA.id, 9711, 1, 0, "", 3);
        const unEq = PacketWriter.withOpcode(277, 2);
        unEq.u8(0); // saveMode
        unEq.u8(5); // out-of-range playerIdx on 1P session
        unEq.u16(1);
        unEq.u8(0xff); // unequip
        unEq.u32(9711); // item_id (matches both hatLoose and hatWorn)
        uA.chClient.send(unEq);
        const sc197 = await uA.chClient.waitOpcode(197);
        expect(sc197.reader.u8()).toBe(0);
        expect(sc197.reader.u8()).toBe(0);
        expect(sc197.reader.u8()).toBe(0); // normalized replyIdx (NOT 5!)
        expect(srv71.db.getInventoryItem(chA.id, hatWorn.uid)!.equip_slot).toBe(0xff);
        expect(srv71.db.getInventoryItem(chA.id, hatLoose.uid)!.equip_slot).toBe(0xff);

        // (2) Equipped item protection across delete (274), sell (286), market list (329) & DB createMarketListing:
        //     - Re-equip hatWorn, delete hatLoose by item_id -> deletes hatLoose, keeps hatWorn!
        //     - Deleting/selling/listing when only hatWorn (equipped, unexpired) remains -> rejected!
        srv71.db.updateInventoryEquip(chA.id, hatWorn.uid, 3);
        const del1 = PacketWriter.withOpcode(274, 2);
        del1.u32(9711); del1.u32(0);
        uA.chClient.send(del1);
        const sc203ok = await uA.chClient.waitOpcode(203);
        expect(sc203ok.reader.u8()).toBe(2);
        expect(sc203ok.reader.u32()).toBe(9711);
        expect(sc203ok.reader.u32()).toBe(hatLoose.uid);
        expect(srv71.db.getInventoryItem(chA.id, hatWorn.uid)?.equip_slot).toBe(3);

        // Delete remaining live equipped hatWorn -> rejected (status 0)
        const del2 = PacketWriter.withOpcode(274, 2);
        del2.u32(9711); del2.u32(0);
        uA.chClient.send(del2);
        expect((await uA.chClient.waitOpcode(203)).reader.u8()).toBe(0);
        expect(srv71.db.getInventoryItem(chA.id, hatWorn.uid)).not.toBeNull();

        // Sell remaining live equipped hatWorn -> rejected (status 1)
        const sellEq = PacketWriter.withOpcode(286, 2);
        sellEq.u32(9711); sellEq.u32(0);
        uA.chClient.send(sellEq);
        expect((await uA.chClient.waitOpcode(212)).reader.u8()).toBe(1);
        expect(srv71.db.getInventoryItem(chA.id, hatWorn.uid)).not.toBeNull();

        // List remaining live equipped hatWorn on market -> rejected (-14) + DB-level null
        expect(srv71.db.createMarketListing(chA.id, hatWorn.uid, 300, 0, 0, 3)).toBeNull();
        const mList = PacketWriter.withOpcode(329, 2);
        mList.u32(9711); mList.u32(300);
        shopA.send(mList);
        const sc284 = await shopA.waitOpcode(284);
        expect(sc284.reader.i16()).toBe(-14);

        // Expired equipped item MAY still be discarded via C->S 274
        const expWorn = srv71.db.addInventoryItem(chA.id, 9711, 1, Date.now() - 10_000, "", 6);
        const delExp = PacketWriter.withOpcode(274, 2);
        delExp.u32(9711); delExp.u32(expWorn.uid);
        uA.chClient.send(delExp);
        expect((await uA.chClient.waitOpcode(203)).reader.u8()).toBe(2);
        expect(srv71.db.getInventoryItem(chA.id, expWorn.uid)).toBeNull();

        // (3) C->S 279 ignores expired item text updates while allowing active items
        const expTextRow = srv71.db.addInventoryItem(chA.id, 4022, 1, Date.now() - 5_000, "orig");
        const updTxt = PacketWriter.withOpcode(279, 2);
        updTxt.u8(0); updTxt.u8(1); updTxt.u32(expTextRow.uid); updTxt.str("mutated");
        uA.chClient.send(updTxt);
        await uA.chClient.waitOpcode(196);
        expect(srv71.db.getInventoryItem(chA.id, expTextRow.uid)!.custom_text).toBe("orig");

        // (4) CExchangeStage (C->S 100): blocks offering equipped items AND aborts swap if equipped after lock
        const exA = await loginAndEnterChannel(srv71, "p71_exa", "pass1234", 4);
        const exB = await loginAndEnterChannel(srv71, "p71_exb", "pass1234", 4);
        try {
          const chExA = srv71.db.getCharacterByNickname("p71_exa")!;
          const exWorn = srv71.db.addInventoryItem(chExA.id, 9711, 1, 0, "", 2);
          const exFree = srv71.db.addInventoryItem(chExA.id, 9711, 1, 0, "", 0xff);
          const crEx = PacketWriter.withOpcode(75, 2);
          crEx.u8(0); // exchangeSubFlag=0 (trade room)
          crEx.str("P71Ex"); crEx.u8(1); crEx.u8(0);
          exA.chClient.send(crEx);
          const r82 = (await exA.chClient.waitOpcode(82)).reader;
          expect(r82.u8()).toBe(0);
          expect(r82.u8()).toBe(0); // subFlag=0 (exchange)
          const exRid = r82.u16();
          const exRkey = r82.u32();
          const jrEx = PacketWriter.withOpcode(76, 2);
          jrEx.u16(exRid); jrEx.u32(exRkey); jrEx.u8(0); jrEx.u8(1); jrEx.u8(0);
          exB.chClient.send(jrEx);
          expect((await exB.chClient.waitOpcode(83)).reader.u8()).toBe(0);

          // Lock offer with 2x itemId 9711 -> only unequipped exFree accepted (exWorn skipped!)
          const offerA = PacketWriter.withOpcode(100, 2);
          offerA.u8(3); offerA.u32(0); offerA.u8(2);
          offerA.u32(9711); offerA.zeros(16);
          offerA.u32(9711); offerA.zeros(16);
          exA.chClient.send(offerA);
          const sc130 = (await exA.chClient.waitOpcode(130)).reader;
          sc130.u8(); // slotIdx
          expect(sc130.u32()).toBe(0); // lucci
          expect(sc130.u8()).toBe(1); // only 1 unequipped hat!
          await exB.chClient.waitOpcode(130); // drain offerA broadcast on exB

          // Equip exFree after lock -> confirm swap must cancel (S->C 129 case 6) without transferring!
          const offerB = PacketWriter.withOpcode(100, 2);
          offerB.u8(3); offerB.u32(10); offerB.u8(0);
          exB.chClient.send(offerB);
          await exB.chClient.waitOpcode(130);
          srv71.db.updateInventoryEquip(chExA.id, exFree.uid, 4);
          const cfmA = PacketWriter.withOpcode(100, 2); cfmA.u8(4); exA.chClient.send(cfmA);
          await exA.chClient.waitOpcode(129);
          expect((await exB.chClient.waitOpcode(129)).reader.u8()).toBe(4); // cfmA notice
          const cfmB = PacketWriter.withOpcode(100, 2); cfmB.u8(4); exB.chClient.send(cfmB);
          const cancel129 = (await exB.chClient.waitOpcode(129)).reader;
          expect(cancel129.u8()).toBe(6); // ExCanceled
          expect(srv71.db.getInventoryItem(chExA.id, exFree.uid)).not.toBeNull();
          expect(srv71.db.getInventoryItem(chExA.id, exWorn.uid)).not.toBeNull();
        } finally {
          exA.chClient.close();
          exB.chClient.close();
        }

        // (5) guild_posts.author_char_id: renamed author keeps delete right, nickname hijacker denied!
        const g71 = srv71.db.createGuild(chA.id, "P71公會", "hi", "note", "P71")!;
        srv71.db.db.query("UPDATE characters SET guild_id = ?, guild_grade = 4 WHERE id IN (?, ?)").run(g71.id, chB.id, chC.id);
        srv71.world.syncCharacterCache(chA.id);
        srv71.world.syncCharacterCache(chB.id);
        srv71.world.syncCharacterCache(chC.id);
        const postPkt = PacketWriter.withOpcode(338, 2);
        postPkt.u8(0); postPkt.u32(g71.id); postPkt.str("hello from B");
        uB.chClient.send(postPkt);
        const sc309p = (await uB.chClient.waitOpcode(309)).reader;
        expect(sc309p.u8()).toBe(0);
        expect(sc309p.u8()).toBe(1);
        const createdPost = srv71.db.getGuildPosts(g71.id).items[0]!;
        expect(createdPost.author_char_id).toBe(chB.id);

        // Rename B -> p71_b_new, then rename C -> p71_b (takes B's old nickname!)
        srv71.db.db.query("UPDATE characters SET nickname = ? WHERE id = ?").run("p71_b_new", chB.id);
        srv71.db.db.query("UPDATE characters SET nickname = ? WHERE id = ?").run("p71_b", chC.id);
        srv71.world.syncCharacterCache(chB.id);
        srv71.world.syncCharacterCache(chC.id);

        // C (now named "p71_b") must NOT be able to delete B's post
        const hijackDel = PacketWriter.withOpcode(338, 2);
        hijackDel.u8(1); hijackDel.u32(g71.id); hijackDel.u32(createdPost.id);
        uC.chClient.send(hijackDel);
        const sc309c = (await uC.chClient.waitOpcode(309)).reader;
        expect(sc309c.u8()).toBe(1);
        expect(sc309c.u8()).toBe(0); // denied!

        // B (renamed to "p71_b_new") MUST still be able to delete its own post
        const ownDel = PacketWriter.withOpcode(338, 2);
        ownDel.u8(1); ownDel.u32(g71.id); ownDel.u32(createdPost.id);
        uB.chClient.send(ownDel);
        const sc309b = (await uB.chClient.waitOpcode(309)).reader;
        expect(sc309b.u8()).toBe(1);
        expect(sc309b.u8()).toBe(1); // allowed!

        // (6) Coupons: expired coupon returns status 5; package coupon (9712) expands DAG into 2 entries
        //     and pushes S->C 196 to remote online recipient without pushing extra S->C 196 to caller!
        await runAdminCommand(srv71.db, ["create-coupon", "EXP71", "1001", "--qty", "5"]);
        expect(srv71.db.setCouponExpiry("EXP71", Date.now() - 1_000)).toBe(true);
        const listOut = await runAdminCommand(srv71.db, ["list-coupons"]);
        expect(listOut).toContain("EXP71");
        expect(listOut).toContain("exp=");
        const tryExp = PacketWriter.withOpcode(284, 2);
        tryExp.str("EXP71");
        uA.chClient.send(tryExp);
        expect((await uA.chClient.waitOpcode(205)).reader.u8()).toBe(5);

        await runAdminCommand(srv71.db, ["create-coupon", "PKG71", "9712", "--qty", "1"]);
        const tryPkg = PacketWriter.withOpcode(284, 2);
        tryPkg.str("PKG71"); tryPkg.str("p71_b_new");
        uA.chClient.send(tryPkg);
        const sc205 = (await uA.chClient.waitOpcode(205)).reader;
        expect(sc205.u8()).toBe(1);
        expect(sc205.u32()).toBe(3); // expanded DAG: 1001 (x1) + 1002 (repeatCount=2)
        sc205.raw(8); // serverNowOleDate
        const grantedIds: number[] = [];
        for (let i = 0; i < 3; i++) {
          grantedIds.push(sc205.u32());
          expect(sc205.u32()).toBeGreaterThanOrEqual(1); // qty
          expect(sc205.u32()).toBe(0); // days
          expect(sc205.u32()).toBeGreaterThan(0); // uid
        }
        expect(sc205.remaining).toBe(0);
        expect(grantedIds).toEqual([1001, 1002, 1002]);
        await uB.chClient.waitOpcode(196); // recipient gets live inventory refresh!
        const bInv = srv71.db.getInventory(chB.id);
        expect(bInv.some((i) => i.item_id === 9712)).toBe(false); // wrapper NOT stored raw
        // Caller must NOT receive an unexpected S->C 196 push
        let callerGot196 = false;
        try { await uA.chClient.waitOpcode(196, 40); callerGot196 = true; } catch { callerGot196 = false; }
        expect(callerGot196).toBe(false);

        // Runtime migration safety check: legacy DB missing guild_posts.author_char_id & coupons.expires_at upgrades cleanly
        const tmpMig = `/tmp/bnb_p71_mig_${Date.now()}_${Math.floor(performance.now())}.db`;
        try {
          const { Database } = await import("bun:sqlite");
          const rawLegacy = new Database(tmpMig, { create: true });
          rawLegacy.exec(`
            CREATE TABLE guilds (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, master_id INTEGER NOT NULL, intro TEXT NOT NULL DEFAULT '', notice TEXT NOT NULL DEFAULT '', join_mode INTEGER NOT NULL DEFAULT 0, mark_id INTEGER NOT NULL DEFAULT 0, emblem_a INTEGER NOT NULL DEFAULT 0, emblem_b INTEGER NOT NULL DEFAULT 0, emblem_c INTEGER NOT NULL DEFAULT 0, points INTEGER NOT NULL DEFAULT 0, member_limit INTEGER NOT NULL DEFAULT 50, created_at INTEGER NOT NULL);
            CREATE TABLE guild_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER NOT NULL, is_notice INTEGER NOT NULL DEFAULT 0, author_name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, created_at INTEGER NOT NULL);
            CREATE TABLE coupons (code TEXT PRIMARY KEY COLLATE NOCASE, item_id INTEGER NOT NULL, quantity INTEGER NOT NULL DEFAULT 1, days INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 1000, used_count INTEGER NOT NULL DEFAULT 0);
            INSERT INTO coupons VALUES ('LEG71', 1001, 1, 0, 5, 0);
          `);
          rawLegacy.close();
          const { GameDatabase } = await import("../src/db/database.ts");
          const migrated = new GameDatabase(tmpMig);
          try {
            const c = migrated.getCouponByCode("LEG71");
            expect(c?.expires_at).toBe(0);
            const gpCols = migrated.db.query("PRAGMA table_info(guild_posts)").all() as Array<{ name: string }>;
            expect(gpCols.some((col) => col.name === "author_char_id")).toBe(true);
            const idxCount = (
              migrated.db
                .query("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
                .get() as { c: number }
            ).c;
            expect(idxCount).toBe(14);
          } finally {
            migrated.close();
          }
        } finally {
          for (const sfx of ["", "-wal", "-shm"]) {
            try { require("node:fs").unlinkSync(tmpMig + sfx); } catch { /* ignore */ }
          }
        }

        // (7) GM /lucci pushes live S->C 281 balance update to online Shop socket
        srv71.db.setAccountGm(chA.account_id, true);
        const beforeLucci = srv71.db.getCharacterById(chA.id)!.lucci;
        const gmL = PacketWriter.withOpcode(364, 2);
        gmL.str("/lucci"); gmL.str("777");
        uA.chClient.send(gmL);
        await uA.chClient.waitOpcode(21);
        const sc281 = (await shopA.waitOpcode(281)).reader;
        expect(sc281.u32()).toBe(beforeLucci + 777);

        // (8) C->S 95 (room emoticon) & C->S 151 (room resync) dropped during active match (isPlaying === true)
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("P71Play"); cr.str(""); cr.u8(0); cr.u8(1); cr.u8(0); cr.u32(1);
        uA.chClient.send(cr);
        const sc82 = (await uA.chClient.waitOpcode(82)).reader;
        expect(sc82.u8()).toBe(0);
        const rid = sc82.u16();
        const rkey = sc82.u32();
        const jr = PacketWriter.withOpcode(76, 2);
        jr.u16(rid); jr.u32(rkey); jr.str(""); jr.u8(0);
        uC.chClient.send(jr);
        await uC.chClient.waitOpcode(83);
        const rm = srv71.world.getRoom(1, rid)!;
        rm.slots[1]!.ready = true;
        const st93 = PacketWriter.withOpcode(93, 2); st93.u8(1);
        uA.chClient.send(st93);
        await uA.chClient.waitOpcode(115);
        expect(rm.isPlaying).toBe(true);
        // Drain any pre-match S->C 103 / 117 on uC first, then verify C->S 95 & C->S 151 are dropped during match
        while (true) {
          try { await uC.chClient.nextPacket(20); } catch { break; }
        }
        const emo95 = PacketWriter.withOpcode(95, 2); emo95.u8(0); emo95.u8(1); emo95.u8(2);
        uA.chClient.send(emo95);
        uC.chClient.send(PacketWriter.withOpcode(151, 2));
        let got117 = false;
        try { await uC.chClient.waitOpcode(117, 50); got117 = true; } catch { got117 = false; }
        expect(got117).toBe(false);
        let got103 = false;
        try { await uC.chClient.waitOpcode(103, 50); got103 = true; } catch { got103 = false; }
        expect(got103).toBe(false);
      } finally {
        shopA.close();
        uA.chClient.close();
        uB.chClient.close();
        uC.chClient.close();
      }
    } finally {
      srv71.stop();
    }
  });

  test("88) Phase 72: per-slot bomb cap, CS 112/122/126 slot ownership, post-settlement relay guards, kickVote cleanup, DB .all() LIMIT & adminCli remove-item/rename-char/divorce/delete-account/--expire-hours", async () => {
    const srv72 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
      }),
    );
    try {
      const host = await loginAndEnterChannel(srv72, "p72_host", "pass1234", 1);
      const guest = await loginAndEnterChannel(srv72, "p72_guest", "pass1234", 1);
      try {
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("P72Room"); cr.str(""); cr.u8(0); cr.u8(1); cr.u8(0); cr.u32(1);
        host.chClient.send(cr);
        const r82 = (await host.chClient.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16();
        const rkey = r82.u32();

        const jr = PacketWriter.withOpcode(76, 2);
        jr.u16(rid); jr.u32(rkey); jr.str(""); jr.u8(1); jr.u8(0);
        guest.chClient.send(jr);
        expect((await guest.chClient.waitOpcode(83)).reader.u8()).toBe(0);

        const rm = srv72.world.getRoom(1, rid)!;
        expect("kickVote" in rm).toBe(false);

        // C->S 92 vote reply safely ignored without error
        const v92 = PacketWriter.withOpcode(92, 2);
        v92.u32(guest.authKey); v92.u8(1);
        host.chClient.send(v92);

        // Start match
        rm.slots[1]!.ready = true;
        const st93 = PacketWriter.withOpcode(93, 2); st93.u8(1);
        host.chClient.send(st93);
        await host.chClient.waitOpcode(115);
        await guest.chClient.waitOpcode(115);

        // (1) Per-slot bomb quota (64): guest (slot 1) places 1 bomb, host (slot 0) spams 70 bombs ->
        //     slot 0 capped at 64, guest's bomb NEVER evicted!
        const gb = PacketWriter.withOpcode(107, 2);
        gb.u16(1); gb.u8(1); gb.u32(1); gb.u8(5); gb.u8(5); gb.u8(0); gb.u8(1);
        guest.chClient.send(gb);
        const g140 = (await host.chClient.waitOpcode(140)).reader;
        g140.u16(); g140.u8(); g140.u32();
        const guestBombId = g140.u32();
        expect(rm.bombs.has(guestBombId)).toBe(true);

        for (let i = 1; i <= 70; i++) {
          const hb = PacketWriter.withOpcode(107, 2);
          hb.u16(1); hb.u8(0); hb.u32(i); hb.u8(1); hb.u8(1); hb.u8(0); hb.u8(1);
          host.chClient.send(hb);
        }
        for (let i = 1; i <= 70; i++) {
          await host.chClient.waitOpcode(140);
        }
        expect(rm.bombs.has(guestBombId)).toBe(true);
        const slot0Bombs = [...rm.bombs.values()].filter((b) => b.ownerSlot === 0).length;
        expect(slot0Bombs).toBe(64);
        expect(rm.bombs.size).toBe(65);

        // Drain guest socket before checking spoofing
        while (true) {
          try { await guest.chClient.nextPacket(15); } catch { break; }
        }
        while (true) {
          try { await host.chClient.nextPacket(15); } catch { break; }
        }

        // (2) Slot ownership guard on CS 112 / CS 122 / CS 126:
        //     non-host guest (slot 1) spoofing slot 0 must be dropped!
        const sp112 = PacketWriter.withOpcode(112, 2); sp112.u8(0); sp112.u8(3); sp112.u8(4);
        guest.chClient.send(sp112);
        const sp122 = PacketWriter.withOpcode(122, 2); sp122.u8(0); sp122.u8(1); sp122.u8(3); sp122.u8(4);
        guest.chClient.send(sp122);
        const sp126 = PacketWriter.withOpcode(126, 2); sp126.u8(3); sp126.u8(4); sp126.u8(0); sp126.u8(1);
        guest.chClient.send(sp126);
        let spoofGot = false;
        try { await host.chClient.waitFor((p) => p.opcode === 145 || p.opcode === 184, 50); spoofGot = true; } catch { spoofGot = false; }
        expect(spoofGot).toBe(false);

        // Own slot 1 by guest succeeds!
        const ok112 = PacketWriter.withOpcode(112, 2); ok112.u8(1); ok112.u8(3); ok112.u8(4);
        guest.chClient.send(ok112);
        const p145 = (await host.chClient.waitOpcode(145)).reader;
        expect([p145.u8(), p145.u8(), p145.u8()]).toEqual([1, 3, 4]);

        // Host relaying slot 1 succeeds (preserves host authority for map triggers)!
        const ok126 = PacketWriter.withOpcode(126, 2); ok126.u8(7); ok126.u8(8); ok126.u8(1); ok126.u8(2);
        host.chClient.send(ok126);
        const p184 = (await guest.chClient.waitOpcode(184)).reader;
        expect([p184.u8(), p184.u8(), p184.u8(), p184.u8()]).toEqual([1, 2, 7, 8]);

        // (3) Post-settlement matchSettled guard drops gameplay relays (CS 110..156), while CS 123 chat still works!
        rm.matchSettled = true;
        while (true) {
          try { await guest.chClient.nextPacket(15); } catch { break; }
        }
        const postRelays: PacketWriter[] = [
          (() => { const w = PacketWriter.withOpcode(110, 2); w.u8(1); w.u8(1); w.u8(2); w.u8(1); w.u8(1); w.u8(0); return w; })(),
          (() => { const w = PacketWriter.withOpcode(111, 2); w.u8(0); w.u8(1); w.u8(1); w.u8(1); w.u8(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(112, 2); w.u8(0); w.u8(1); w.u8(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(114, 2); w.u16(1); w.u16(1); w.u16(0); return w; })(),
          (() => { const w = PacketWriter.withOpcode(115, 2); w.u16(1); w.u16(2); return w; })(),
          (() => { const w = PacketWriter.withOpcode(116, 2); w.u16(1); w.u16(0); return w; })(),
          (() => { const w = PacketWriter.withOpcode(121, 2); w.u8(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(122, 2); w.u8(0); w.u8(1); w.u8(2); w.u8(3); return w; })(),
          (() => { const w = PacketWriter.withOpcode(124, 2); w.u8(1); w.u8(2); w.u8(3); return w; })(),
          (() => { const w = PacketWriter.withOpcode(126, 2); w.u8(1); w.u8(2); w.u8(0); w.u8(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(127, 2); w.u8(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(128, 2); w.u8(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(129, 2); w.u8(0); w.u8(1); w.u8(2); return w; })(),
          (() => { const w = PacketWriter.withOpcode(131, 2); w.u8(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(132, 2); w.u16(1); w.u16(1); w.u8(0); return w; })(),
          (() => { const w = PacketWriter.withOpcode(133, 2); w.u8(0); w.u16(1); w.u16(1); w.u8(0); w.u16(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(139, 2); w.u8(0); w.u8(0); return w; })(),
          (() => { const w = PacketWriter.withOpcode(140, 2); w.u8(0); w.u8(0); return w; })(),
          (() => { const w = PacketWriter.withOpcode(143, 2); w.u8(0); w.u8(1); w.u8(2); w.u8(3); return w; })(),
          (() => { const w = PacketWriter.withOpcode(147, 2); w.u8(1); w.u32(0); return w; })(),
          (() => { const w = PacketWriter.withOpcode(154, 2); w.u16(0); w.u16(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(155, 2); w.u16(1); w.u8(2); w.u8(3); w.u8(1); return w; })(),
          (() => { const w = PacketWriter.withOpcode(156, 2); w.u16(0); w.u16(1); w.u16(2); return w; })(),
        ];
        for (const pkt of postRelays) host.chClient.send(pkt);
        // Send CS 123 chat bubble as a FIFO barrier — if any relay emitted a packet, it would arrive BEFORE S->C 25!
        const bbl = PacketWriter.withOpcode(123, 2); bbl.u8(0); bbl.str("GG!");
        host.chClient.send(bbl);
        const firstAfter = await guest.chClient.nextPacket(1000);
        expect(firstAfter.opcode).toBe(25);
        expect(firstAfter.reader.str()).toBe("GG!");

        // (4) adminCli Phase 72 expansion (create-coupon --expire-hours, remove-item, rename-char, divorce, delete-account)
        //     + DB listCoupons(limit) guard
        const expOut = await runAdminCommand(srv72.db, ["create-coupon", "P72EXP", "1001", "--expire-hours", "24"]);
        expect(expOut).toContain("expiresAt=");
        expect(srv72.db.getCouponByCode("P72EXP")!.expires_at).toBeGreaterThan(Date.now());
        await runAdminCommand(srv72.db, ["create-coupon", "P72EXP", "1001", "--expire-hours", "0"]);
        expect(srv72.db.getCouponByCode("P72EXP")!.expires_at).toBe(0);
        await expect(runAdminCommand(srv72.db, ["create-coupon", "P72BAD", "1001", "--expire-hours", "-1"])).rejects.toThrow();
        await expect(runAdminCommand(srv72.db, ["create-coupon", "P72BAD", "1001", "--expire-hours", "999999"])).rejects.toThrow();
        expect(srv72.db.listCoupons(1).length).toBe(1);

        // remove-item
        const chH = srv72.db.getCharacterByNickname("p72_host")!;
        const extra = srv72.db.addInventoryItem(chH.id, 1002, 3, 0);
        const remOut = await runAdminCommand(srv72.db, ["remove-item", "p72_host", String(extra.uid)]);
        expect(remOut).toContain(`Removed uid=${extra.uid}`);
        expect(srv72.db.getInventoryItem(chH.id, extra.uid)).toBeNull();
        await expect(runAdminCommand(srv72.db, ["remove-item", "p72_host", String(extra.uid)])).rejects.toThrow();
        await expect(runAdminCommand(srv72.db, ["remove-item", "p72_host", "1", "extra"])).rejects.toThrow(/Usage: remove-item/);

        // rename-char
        const renOut = await runAdminCommand(srv72.db, ["rename-char", "p72_host", "p72_king"]);
        expect(renOut).toContain("p72_host -> p72_king");
        expect(srv72.db.getCharacterByNickname("p72_king")?.id).toBe(chH.id);
        await expect(runAdminCommand(srv72.db, ["rename-char", "p72_king", "p72_guest"])).rejects.toThrow(/already in use/i);
        await expect(runAdminCommand(srv72.db, ["rename-char", "p72_king", "x"])).rejects.toThrow(/Invalid newNickname/);

        // divorce
        const chG = srv72.db.getCharacterByNickname("p72_guest")!;
        await expect(runAdminCommand(srv72.db, ["divorce", "p72_king"])).rejects.toThrow(/no active couple/i);
        srv72.db.createCouple(chH.id, chG.id);
        const divOut = await runAdminCommand(srv72.db, ["divorce", "p72_king"]);
        expect(divOut).toContain("Dissolved couple for p72_king");
        expect(divOut).toContain("p72_guest");
        expect(srv72.db.getCouple(chH.id)).toBeNull();
        expect(srv72.db.getCouple(chG.id)).toBeNull();

        // delete-account: requires --confirm, blocks guild masters, cleans partner couple row on cascade!
        await expect(runAdminCommand(srv72.db, ["delete-account", "p72_host"])).rejects.toThrow(/--confirm/);
        const g72 = srv72.db.createGuild(chH.id, "P72盟", "intro", "notice", "P72")!;
        await expect(runAdminCommand(srv72.db, ["delete-account", "p72_host", "--confirm"])).rejects.toThrow(/disband-guild/);
        await runAdminCommand(srv72.db, ["disband-guild", String(g72.id)]);
        srv72.db.createCouple(chH.id, chG.id);
        const delAccOut = await runAdminCommand(srv72.db, ["delete-account", "p72_host", "--confirm"]);
        expect(delAccOut).toContain("Deleted account p72_host");
        expect(delAccOut).toContain("p72_king");
        expect(srv72.db.findAccountByUsername("p72_host")).toBeNull();
        expect(srv72.db.getCharacterById(chH.id)).toBeNull();
        expect(srv72.db.getCouple(chG.id)).toBeNull(); // partner cleaned cleanly!
        const checkOut = await runAdminCommand(srv72.db, ["db-check"]);
        expect(checkOut).toContain("OK");
      } finally {
        host.chClient.close();
        guest.chClient.close();
      }
    } finally {
      srv72.stop();
    }
  });

  test("89) Phase 73: chat/memo/invite burst rate limits & tracker pruning, plus atomic economy.maxInventoryItems cap across buy/package/coupon/gift/gacha/egg/market/exchange", async () => {
    // (1) Strict externalConfig validation for new economy & rateLimits fields
    const parsed = parseExternalConfigJson(
      JSON.stringify({
        economy: { maxInventoryItems: 50 },
        rateLimits: {
          chatWindowMs: 2_000,
          maxChatPerWindow: 0,
          socialWindowMs: 3_000,
          maxMemosPerWindow: 5,
          maxInvitesPerWindow: 0,
        },
      }),
      3840,
      3842,
    );
    expect(parsed.economy?.maxInventoryItems).toBe(50);
    expect(parsed.rateLimits?.chatWindowMs).toBe(2_000);
    expect(parsed.rateLimits?.maxChatPerWindow).toBe(0);
    expect(parsed.rateLimits?.socialWindowMs).toBe(3_000);
    expect(parsed.rateLimits?.maxMemosPerWindow).toBe(5);
    expect(parsed.rateLimits?.maxInvitesPerWindow).toBe(0);
    expect(() => parseExternalConfigJson(JSON.stringify({ economy: { maxInventoryItems: 0 } }), 3840, 3842)).toThrow();
    expect(() => parseExternalConfigJson(JSON.stringify({ economy: { maxInventoryItems: 5001 } }), 3840, 3842)).toThrow();
    expect(() => parseExternalConfigJson(JSON.stringify({ rateLimits: { chatWindowMs: 500 } }), 3840, 3842)).toThrow();
    expect(() => parseExternalConfigJson(JSON.stringify({ rateLimits: { maxMemosPerWindow: -1 } }), 3840, 3842)).toThrow();

    const srv73 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        economy: { maxInventoryItems: 5, gachaCashPrice: 50 },
        rateLimits: {
          chatWindowMs: 10_000,
          maxChatPerWindow: 2,
          socialWindowMs: 10_000,
          maxMemosPerWindow: 2,
          maxInvitesPerWindow: 2,
        },
        extraShopItems: [
          {
            itemId: 9731,
            category: 11,
            name: "測試轉蛋券",
            resourceName: "Icon/Slot000",
            desc: "gacha ticket",
            price: 100,
            currency: "lucci",
            quantity: 1,
            days: 0,
            marketable: false,
            sellBackLucci: 0,
            role: "gacha_ticket",
          },
          {
            itemId: 9732,
            category: 11,
            name: "測試彩蛋槌",
            resourceName: "Icon/Slot000",
            desc: "egg hammer",
            price: 100,
            currency: "lucci",
            quantity: 1,
            days: 0,
            marketable: false,
            sellBackLucci: 0,
            role: "egg_hammer",
          },
        ],
      }),
    );
    try {
      const uA = await loginAndEnterChannel(srv73, "p73_a", "pass1234", 1);
      const uB = await loginAndEnterChannel(srv73, "p73_b", "pass1234", 1);
      const shopA = await TestClient.open(srv73.ports.shopTcp);
      try {
        const chA = srv73.db.getCharacterByNickname("p73_a")!;
        const chB = srv73.db.getCharacterByNickname("p73_b")!;

        // Auth shopA
        const s37 = PacketWriter.withOpcode(37, 2);
        s37.u8(1); s37.u8(1); s37.str("p73_a"); s37.u32(uA.authKey); s37.u8(0);
        s37.u32(srv73.world.itemCatalogStream.streamHash);
        shopA.send(s37);
        await shopA.waitOpcode(196);

        // (2) Chat burst limiter (maxChatPerWindow=2): 1st public chat + 2nd whisper succeed, 3rd dropped!
        while (true) {
          try { await uB.chClient.nextPacket(15); } catch { break; }
        }
        const c1 = PacketWriter.withOpcode(16, 2); c1.u8(1); c1.str("msg1");
        uA.chClient.send(c1);
        expect((await uB.chClient.waitOpcode(20)).reader.str()).toContain("msg1");

        const w2 = PacketWriter.withOpcode(20, 2); w2.str("p73_b"); w2.str("whisp2");
        uA.chClient.send(w2);
        expect((await uB.chClient.waitOpcode(22)).reader.str()).toContain("whisp2");
        expect((await uA.chClient.waitOpcode(23)).reader.u8()).toBe(1);

        // 3rd (bubble C->S 22) & 4th (public chat C->S 16) within window -> dropped!
        const b3 = PacketWriter.withOpcode(22, 2); b3.u8(0); b3.str("dropped_bubble");
        uA.chClient.send(b3);
        const c4 = PacketWriter.withOpcode(16, 2); c4.u8(1); c4.str("dropped_chat");
        uA.chClient.send(c4);
        const ping1 = PacketWriter.withOpcode(13, 2); ping1.u32(123);
        uA.chClient.send(ping1);
        await uA.chClient.waitOpcode(18);
        let gotExtraChat = false;
        try { await uB.chClient.waitFor((p) => p.opcode === 20 || p.opcode === 25, 40); gotExtraChat = true; } catch { gotExtraChat = false; }
        expect(gotExtraChat).toBe(false);
        expect(srv73.world.chatAttemptsByAccount.has(chA.account_id)).toBe(true);

        // (3) Memo burst limiter (maxMemosPerWindow=2): 1st & 2nd ok (10), 3rd throttled (14)
        for (let i = 1; i <= 3; i++) {
          const m = PacketWriter.withOpcode(300, 2);
          m.str("p73_a"); m.str("p73_b"); m.str(`memo_${i}`);
          uA.chClient.send(m);
          const code = (await uA.chClient.waitOpcode(242)).reader.u8();
          expect(code).toBe(i <= 2 ? 10 : 14);
        }
        expect(srv73.db.countMemos(chB.id)).toBe(2);

        // (4) Invite burst limiter (maxInvitesPerWindow=2): 2 direct invites allowed, 3rd dropped!
        while (true) {
          try { await uB.chClient.nextPacket(15); } catch { break; }
        }
        for (let i = 1; i <= 3; i++) {
          const inv = PacketWriter.withOpcode(70, 2);
          inv.u8(1); inv.str("p73_b");
          uA.chClient.send(inv);
        }
        await uB.chClient.waitOpcode(76);
        await uB.chClient.waitOpcode(76);
        let gotThirdInv = false;
        try { await uB.chClient.waitOpcode(76, 50); gotThirdInv = true; } catch { gotThirdInv = false; }
        expect(gotThirdInv).toBe(false);

        // pruneRateLimitTrackers cleans all 3 new sliding-window maps once window expires
        srv73.world.pruneRateLimitTrackers(Date.now() + 20_000);
        expect(srv73.world.chatAttemptsByAccount.size).toBe(0);
        expect(srv73.world.memoAttemptsByAccount.size).toBe(0);
        expect(srv73.world.inviteAttemptsByAccount.size).toBe(0);

        // maxCount=0 disables limiter
        expect(srv73.world.consumeSlidingWindow(srv73.world.chatAttemptsByAccount, chA.account_id, 5_000, 0)).toBe(true);

        // (5) Inventory row cap protection (maxInventoryItems=5; starter has 3 rows)
        expect(srv73.db.countInventoryItems(chA.id)).toBe(3);

        // Buy 1 single item (1001) -> 4 rows succeeds
        const buyOk = PacketWriter.withOpcode(273, 2);
        buyOk.u32(1001); buyOk.u32(0);
        shopA.send(buyOk);
        expect((await shopA.waitOpcode(200)).reader.u8()).toBe(0);
        expect(srv73.db.countInventoryItems(chA.id)).toBe(4);

        // Package 8001 expands to >=2 items (4 + n > 5) -> rejected without charging Cash/Lucci!
        const lucciBeforePkg = srv73.db.getCharacterById(chA.id)!.lucci;
        const cashBeforePkg = srv73.db.getAccountById(chA.account_id)!.cash_balance;
        const buyPkg = PacketWriter.withOpcode(273, 2);
        buyPkg.u32(8001); buyPkg.u32(0);
        shopA.send(buyPkg);
        expect((await shopA.waitOpcode(200)).reader.u8()).toBe(1);
        expect(srv73.db.getCharacterById(chA.id)!.lucci).toBe(lucciBeforePkg);
        expect(srv73.db.getAccountById(chA.account_id)!.cash_balance).toBe(cashBeforePkg);
        expect(srv73.db.countInventoryItems(chA.id)).toBe(4);

        // Fill to exact cap = 5 with a single-qty gacha_ticket (9731)
        const ticketRow = srv73.db.addInventoryItem(chA.id, 9731, 1, 0);
        expect(srv73.db.countInventoryItems(chA.id)).toBe(5);

        // Single buy at cap 5 -> rejected, wallet untouched
        const buyFull = PacketWriter.withOpcode(273, 2);
        buyFull.u32(1001); buyFull.u32(0);
        shopA.send(buyFull);
        expect((await shopA.waitOpcode(200)).reader.u8()).toBe(1);
        expect(srv73.db.getCharacterById(chA.id)!.lucci).toBe(lucciBeforePkg);

        // Coupon redeem at cap 5 -> rejected (status 99), coupon NOT consumed!
        await runAdminCommand(srv73.db, ["create-coupon", "CAP73", "1001", "--max-uses", "1"]);
        const redFull = PacketWriter.withOpcode(284, 2); redFull.str("CAP73");
        shopA.send(redFull);
        expect((await shopA.waitOpcode(205)).reader.u8()).toBe(99);
        expect(srv73.db.getCouponByCode("CAP73")!.used_count).toBe(0);

        // Gift claim at cap 5 -> gift stays unclaimed!
        const gift = srv73.db.addGift(chA.id, "p73_b", 1001, 1, "hi");
        const clm = PacketWriter.withOpcode(289, 2); clm.u32(gift.id);
        shopA.send(clm);
        await shopA.waitOpcode(214);
        expect(srv73.db.getUnclaimedGifts(chA.id).some((g) => g.id === gift.id)).toBe(true);

        // Cash gacha spin at cap 5 -> rejected (0), Cash intact!
        const gCash = PacketWriter.withOpcode(310, 2); gCash.u32(0);
        shopA.send(gCash);
        expect((await shopA.waitOpcode(255)).reader.u8()).toBe(0);
        expect(srv73.db.getAccountById(chA.account_id)!.cash_balance).toBe(cashBeforePkg);

        // Single-qty gacha_ticket spin at exact cap 5 (netDelta = 0) -> SUCCEEDS!
        const gTkt = PacketWriter.withOpcode(310, 2); gTkt.u32(9731);
        shopA.send(gTkt);
        expect((await shopA.waitOpcode(255)).reader.u8()).toBe(1);
        expect(srv73.db.getInventoryItem(chA.id, ticketRow.uid)).toBeNull();
        expect(srv73.db.countInventoryItems(chA.id)).toBe(5);

        // Egg hammer break at cap 5: stack qty=2 (netDelta=1) REJECTED without consuming hammer; qty=1 (netDelta=0) SUCCEEDS!
        const lastRow = srv73.db.getInventory(chA.id).at(-1)!;
        srv73.db.deleteInventoryItem(chA.id, lastRow.uid);
        const hStack = srv73.db.addInventoryItem(chA.id, 9732, 2, 0);
        expect(srv73.db.countInventoryItems(chA.id)).toBe(5);
        const eggFail = PacketWriter.withOpcode(315, 2);
        eggFail.u8(0); eggFail.u32(1); eggFail.u32(9732); eggFail.u32(0); eggFail.u32(0);
        shopA.send(eggFail);
        expect((await shopA.waitOpcode(257)).reader.u8()).toBe(0);
        expect(srv73.db.getInventoryItem(chA.id, hStack.uid)!.quantity).toBe(2);

        srv73.db.consumeOneInventoryItem(chA.id, hStack.uid); // now qty=1
        const eggOk = PacketWriter.withOpcode(315, 2);
        eggOk.u8(0); eggOk.u32(1); eggOk.u32(9732); eggOk.u32(0); eggOk.u32(0);
        shopA.send(eggOk);
        expect((await shopA.waitOpcode(257)).reader.u8()).toBe(1);
        expect(srv73.db.countInventoryItems(chA.id)).toBe(5);

        // UserMarket buy at cap 5 -> rejected (-14), listing still active; seller cancel at cap STILL recovers item!
        const bSellItem = srv73.db.getInventory(chB.id)[0]!;
        const listing = srv73.db.createMarketListing(chB.id, bSellItem.uid, 100, 0, 0, 3)!;
        const mBuy = PacketWriter.withOpcode(333, 2); mBuy.u32(listing.id);
        shopA.send(mBuy);
        expect((await shopA.waitOpcode(288)).reader.i16()).toBe(-14);
        expect(srv73.db.getMarketListingById(listing.id)!.status).toBe(0);

        // Fill chB to cap 5 and verify cancelMarketListing still returns seller's own item safely!
        while (srv73.db.countInventoryItems(chB.id) < 5) srv73.db.addInventoryItem(chB.id, 1001, 1, 0);
        expect(srv73.db.cancelMarketListing(chB.id, listing.id)).not.toBeNull();
        expect(srv73.db.countInventoryItems(chB.id)).toBe(6);

        // Face-to-face exchange (C->S 100): asymmetric 0-for-1 into capped A cancels (case 6); symmetric 1-for-1 succeeds (case 10)!
        const exA = await loginAndEnterChannel(srv73, "p73_exa", "pass1234", 4);
        const exB = await loginAndEnterChannel(srv73, "p73_exb", "pass1234", 4);
        try {
          const chExA = srv73.db.getCharacterByNickname("p73_exa")!;
          const chExB = srv73.db.getCharacterByNickname("p73_exb")!;
          while (srv73.db.countInventoryItems(chExA.id) < 5) srv73.db.addInventoryItem(chExA.id, 1001, 1, 0);
          const crEx = PacketWriter.withOpcode(75, 2);
          crEx.u8(0); crEx.str("P73Ex"); crEx.u8(1); crEx.u8(0);
          exA.chClient.send(crEx);
          const r82 = (await exA.chClient.waitOpcode(82)).reader;
          expect(r82.u8()).toBe(0); expect(r82.u8()).toBe(0);
          const exRid = r82.u16(); const exRkey = r82.u32();
          const jrEx = PacketWriter.withOpcode(76, 2);
          jrEx.u16(exRid); jrEx.u32(exRkey); jrEx.u8(0); jrEx.u8(1); jrEx.u8(0);
          exB.chClient.send(jrEx);
          expect((await exB.chClient.waitOpcode(83)).reader.u8()).toBe(0);

          // Asymmetric: A offers 0 items, B offers 1 item -> A would hit 6 > 5 -> canceled!
          const oa1 = PacketWriter.withOpcode(100, 2); oa1.u8(3); oa1.u32(0); oa1.u8(0); exA.chClient.send(oa1);
          await exA.chClient.waitOpcode(130); await exB.chClient.waitOpcode(130);
          const ob1 = PacketWriter.withOpcode(100, 2); ob1.u8(3); ob1.u32(0); ob1.u8(1); ob1.u32(1001); ob1.zeros(16); exB.chClient.send(ob1);
          await exA.chClient.waitOpcode(130); await exB.chClient.waitOpcode(130);
          const ca1 = PacketWriter.withOpcode(100, 2); ca1.u8(4); exA.chClient.send(ca1);
          await exA.chClient.waitOpcode(129); await exB.chClient.waitOpcode(129);
          const cb1 = PacketWriter.withOpcode(100, 2); cb1.u8(4); exB.chClient.send(cb1);
          expect((await exB.chClient.waitOpcode(129)).reader.u8()).toBe(6);
          await exA.chClient.waitOpcode(129);
          expect(srv73.db.countInventoryItems(chExA.id)).toBe(5);

          // Symmetric: A offers 1 item, B offers 1 item -> netDelta=0 -> succeeds!
          const oa2 = PacketWriter.withOpcode(100, 2); oa2.u8(3); oa2.u32(0); oa2.u8(1); oa2.u32(1002); oa2.zeros(16); exA.chClient.send(oa2);
          await exA.chClient.waitOpcode(130); await exB.chClient.waitOpcode(130);
          const ob2 = PacketWriter.withOpcode(100, 2); ob2.u8(3); ob2.u32(0); ob2.u8(1); ob2.u32(1001); ob2.zeros(16); exB.chClient.send(ob2);
          await exA.chClient.waitOpcode(130); await exB.chClient.waitOpcode(130);
          const ca2 = PacketWriter.withOpcode(100, 2); ca2.u8(4); exA.chClient.send(ca2);
          await exA.chClient.waitOpcode(129); await exB.chClient.waitOpcode(129);
          const cb2 = PacketWriter.withOpcode(100, 2); cb2.u8(4); exB.chClient.send(cb2);
          expect((await exB.chClient.waitOpcode(129)).reader.u8()).toBe(10);
          expect(srv73.db.countInventoryItems(chExA.id)).toBe(5);
          expect(srv73.db.countInventoryItems(chExB.id)).toBe(3);
        } finally {
          exA.chClient.close();
          exB.chClient.close();
        }
      } finally {
        shopA.close();
        uA.chClient.close();
        uB.chClient.close();
      }
    } finally {
      srv73.stop();
    }
  });

  test("90) Phase 74: close 24h unattached UDP relay bypass, room/square/guild invite & BBS burst limits, CS 99/101 room-kind/cap guards, Square PK ghost guards & CS 114/291 read caps", async () => {
    const srv74 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        rateLimits: {
          chatWindowMs: 10_000,
          maxChatPerWindow: 2,
          socialWindowMs: 10_000,
          maxMemosPerWindow: 2,
          maxInvitesPerWindow: 2,
        },
      }),
    );
    const wrapUdp = (src: number, dst: number, payload: Uint8Array): Uint8Array => {
      const inner = new Uint8Array(8 + payload.length);
      const dv = new DataView(inner.buffer);
      dv.setUint32(0, src, false);
      dv.setUint32(4, dst, false);
      inner.set(payload, 8);
      return encodeMtUdpFrame(inner);
    };
    const drain = async (c: TestClient) => {
      while (true) {
        try { await c.nextPacket(15); } catch { break; }
      }
    };
    const pingSync = async (c: TestClient) => {
      const p = PacketWriter.withOpcode(13, 2); p.u32(74);
      c.send(p);
      await c.waitOpcode(18);
    };

    try {
      // (1) Unattached 24h authTokens with NO active TCP sessions MUST NOT relay UDP datagrams
      const u1 = await loginAndEnterChannel(srv74, "p74_u1", "pass1234", 1);
      const u2 = await loginAndEnterChannel(srv74, "p74_u2", "pass1234", 1);
      const key1 = u1.authKey;
      const key2 = u2.authKey;
      u1.chClient.close();
      u2.chClient.close();
      await Bun.sleep(30);
      expect(srv74.world.getValidAuthToken(key1)).toBeDefined();
      expect(srv74.world.getValidAuthToken(key2)).toBeDefined();

      const rxOff: Uint8Array[] = [];
      const offA = await Bun.udpSocket({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
      const offB = await Bun.udpSocket({
        hostname: "127.0.0.1",
        port: 0,
        socket: { data(_s, b) { rxOff.push(new Uint8Array(b)); } },
      });
      try {
        offB.send(wrapUdp(key2, key1, new Uint8Array([4, 0, 1])), srv74.ports.udpRelay, "127.0.0.1");
        await Bun.sleep(25);
        offA.send(wrapUdp(key1, key2, new Uint8Array([1, 0xde, 0xad])), srv74.ports.udpRelay, "127.0.0.1");
        await Bun.sleep(40);
        expect(rxOff.length).toBe(0);
      } finally {
        offA.close();
        offB.close();
      }

      // Standalone startUdpRelay without world still forwards directly
      const standalone = await startUdpRelay("127.0.0.1", 0);
      const stRx: Uint8Array[] = [];
      const stA = await Bun.udpSocket({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
      const stB = await Bun.udpSocket({
        hostname: "127.0.0.1",
        port: 0,
        socket: { data(_s, b) { stRx.push(new Uint8Array(b)); } },
      });
      try {
        stB.send(wrapUdp(0x1111, 0x2222, new Uint8Array([4])), standalone.port, "127.0.0.1");
        await Bun.sleep(20);
        stA.send(wrapUdp(0x2222, 0x1111, new Uint8Array([7, 42])), standalone.port, "127.0.0.1");
        await Bun.sleep(30);
        expect(stRx.length).toBe(1);
        expect([...decodeMtUdpFrame(stRx[0]!)!]).toEqual([7, 42]);
      } finally {
        stA.close();
        stB.close();
        standalone.close();
      }

      // (2) C->S 21 room invite burst limit + C->S 99/101 rejected in battle room + C->S 114/291 read caps
      const bA = await loginAndEnterChannel(srv74, "p74_ba", "pass1234", 1);
      const bB = await loginAndEnterChannel(srv74, "p74_bb", "pass1234", 1);
      const shopA = await TestClient.open(srv74.ports.shopTcp);
      try {
        const s37 = PacketWriter.withOpcode(37, 2);
        s37.u8(1); s37.u8(1); s37.str("p74_ba"); s37.u32(bA.authKey); s37.u8(0);
        s37.u32(srv74.world.itemCatalogStream.streamHash);
        shopA.send(s37);
        await shopA.waitOpcode(196);

        // Large C->S 291 count (500 entries) capped safely at 256 & acked with S->C 214(0)
        const r291 = PacketWriter.withOpcode(291, 2);
        r291.u32(0); r291.u32(500);
        for (let i = 0; i < 500; i++) { r291.u32(1001); r291.u32(0); r291.u32(0); }
        shopA.send(r291);
        expect((await shopA.waitOpcode(214)).reader.u32()).toBe(0);

        const mkB = PacketWriter.withOpcode(75, 2);
        mkB.str("P74Battle"); mkB.str(""); mkB.u8(0); mkB.u8(1); mkB.u8(0); mkB.u32(1);
        bA.chClient.send(mkB);
        const r82b = (await bA.chClient.waitOpcode(82)).reader;
        expect(r82b.u8()).toBe(0);
        const bRid = r82b.u16(); const bRkey = r82b.u32();

        // C->S 21 room invite: first 2 succeed (S->C 24), 3rd silently dropped!
        await drain(bB.chClient);
        for (let i = 0; i < 3; i++) {
          const ri = PacketWriter.withOpcode(21, 2);
          ri.u16(bRid); ri.u32(bRkey); ri.str("p74_bb"); ri.u8(0);
          bA.chClient.send(ri);
        }
        await bB.chClient.waitOpcode(24);
        await bB.chClient.waitOpcode(24);
        await pingSync(bA.chClient);
        let got3rdRoomInv = false;
        try { await bB.chClient.waitOpcode(24, 40); got3rdRoomInv = true; } catch { got3rdRoomInv = false; }
        expect(got3rdRoomInv).toBe(false);

        // bB joins battle room -> C->S 99 & C->S 101 MUST be dropped in battle room!
        const jnB = PacketWriter.withOpcode(76, 2);
        jnB.u16(bRid); jnB.u32(bRkey); jnB.u8(0); jnB.u8(1); jnB.u8(0);
        bB.chClient.send(jnB);
        expect((await bB.chClient.waitOpcode(83)).reader.u8()).toBe(0);
        await drain(bA.chClient); await drain(bB.chClient);

        const bad99 = PacketWriter.withOpcode(99, 2);
        bad99.u8(0); bad99.u16(1); bad99.u32(1001); bad99.u32(1); bad99.u32(1);
        bA.chClient.send(bad99);
        const bad101 = PacketWriter.withOpcode(101, 2);
        bad101.str("A123456789");
        bA.chClient.send(bad101);
        await pingSync(bA.chClient);
        let leaked99 = false;
        try { await bB.chClient.waitOpcode(123, 35); leaked99 = true; } catch { leaked99 = false; }
        let leaked101 = false;
        try { await bA.chClient.waitOpcode(132, 35); leaked101 = true; } catch { leaked101 = false; }
        expect(leaked99).toBe(false);
        expect(leaked101).toBe(false);

        // Start battle match -> large C->S 114 (cnt=800) capped safely at 512 & returns S->C 154
        const rdy = PacketWriter.withOpcode(88, 2); rdy.u8(1); rdy.u8(1);
        bB.chClient.send(rdy);
        await Bun.sleep(20);
        bA.chClient.send(PacketWriter.withOpcode(93, 2));
        await bA.chClient.waitOpcode(115);
        await bB.chClient.waitOpcode(115);
        const c114 = PacketWriter.withOpcode(114, 2);
        c114.u16(7); c114.u16(9); c114.u16(800);
        for (let i = 0; i < 800; i++) { c114.u8(i & 0xf); c114.u8((i >> 4) & 0xf); }
        bA.chClient.send(c114);
        const p154 = (await bB.chClient.waitOpcode(154)).reader;
        expect(p154.u16()).toBe(7);
        expect(p154.u16()).toBe(9);
        expect(p154.u8()).toBe(0);

        // (3) Guild BBS post burst (C->S 338 action=0/2) & Guild apply burst (C->S 340)
        srv74.world.pruneRateLimitTrackers(Date.now() + 20_000);
        const gc = PacketWriter.withOpcode(342, 2);
        gc.str("p74_ba"); gc.str("P74Guild"); gc.str("intro"); gc.str("notice"); gc.str("TW");
        bA.chClient.send(gc);
        const gRes = (await bA.chClient.waitOpcode(296)).reader;
        expect(gRes.u8()).toBe(1);
        const guildId = srv74.db.getCharacterByNickname("p74_ba")!.guild_id;
        expect(guildId).toBeGreaterThan(0);

        for (let i = 1; i <= 3; i++) {
          const bp = PacketWriter.withOpcode(338, 2);
          bp.u8(0); bp.u32(guildId); bp.str(`post_${i}`);
          bA.chClient.send(bp);
          const r309 = (await bA.chClient.waitOpcode(309)).reader;
          expect(r309.u8()).toBe(0);
          expect(r309.u8()).toBe(i <= 2 ? 1 : 0);
        }
        // Notice post (action=2) also shares memo burst tracker -> rejected until window pruned!
        const bn = PacketWriter.withOpcode(338, 2);
        bn.u8(2); bn.u32(guildId); bn.str("T"); bn.str("B");
        bA.chClient.send(bn);
        const r309n = (await bA.chClient.waitOpcode(309)).reader;
        expect(r309n.u8()).toBe(2);
        expect(r309n.u8()).toBe(0);

        // Guild apply burst (maxInvitesPerWindow=2): 3rd apply returns S->C 298(0) cleanly
        for (let i = 1; i <= 3; i++) {
          const ga = PacketWriter.withOpcode(340, 2);
          ga.str("p74_bb"); ga.u32(guildId);
          bB.chClient.send(ga);
          const r298 = (await bB.chClient.waitOpcode(298)).reader;
          expect(r298.u8()).toBe(i <= 2 ? 2 : 0);
        }
      } finally {
        shopA.close();
        bA.chClient.close();
        bB.chClient.close();
      }

      // (4) C->S 99 cnt clamp (80 -> 64) + chat burst limit in chatting room, & cross-kind rejection vs C->S 101
      const cA = await loginAndEnterChannel(srv74, "p74_ca", "pass1234", 4);
      const cB = await loginAndEnterChannel(srv74, "p74_cb", "pass1234", 4);
      try {
        const mkChat = PacketWriter.withOpcode(75, 2);
        mkChat.u8(1); mkChat.str("P74Chat"); mkChat.str(""); mkChat.u8(1); mkChat.u8(0);
        cA.chClient.send(mkChat);
        const cr = (await cA.chClient.waitOpcode(82)).reader;
        expect(cr.u8()).toBe(0); expect(cr.u8()).toBe(1);
        const cRid = cr.u16(); const cRkey = cr.u32();
        const jnC = PacketWriter.withOpcode(76, 2);
        jnC.u16(cRid); jnC.u32(cRkey); jnC.u8(0); jnC.u8(1); jnC.u8(0);
        cB.chClient.send(jnC);
        expect((await cB.chClient.waitOpcode(83)).reader.u8()).toBe(0);
        await drain(cA.chClient); await drain(cB.chClient);

        // C->S 101 rejected in chatting room
        const bad101c = PacketWriter.withOpcode(101, 2); bad101c.str("X");
        cA.chClient.send(bad101c);
        await pingSync(cA.chClient);
        let got132InChat = false;
        try { await cA.chClient.waitOpcode(132, 30); got132InChat = true; } catch { got132InChat = false; }
        expect(got132InChat).toBe(false);

        // C->S 99 with cnt=80 clamped to 64!
        const big99 = PacketWriter.withOpcode(99, 2);
        big99.u8(0); big99.u16(80);
        for (let i = 0; i < 80; i++) { big99.u32(1001 + i); big99.u32(i); big99.u32(1); }
        cA.chClient.send(big99);
        const r123 = (await cB.chClient.waitOpcode(123)).reader;
        expect(r123.u8()).toBe(0);
        expect(r123.u16()).toBe(64);
        expect(r123.remaining).toBe(64 * 12);

        // 2nd C->S 99 succeeds, 3rd dropped by maxChatPerWindow=2!
        for (let i = 0; i < 2; i++) {
          const sm99 = PacketWriter.withOpcode(99, 2);
          sm99.u8(0); sm99.u16(0);
          cA.chClient.send(sm99);
        }
        await cB.chClient.waitOpcode(123);
        await pingSync(cA.chClient);
        let got3rd99 = false;
        try { await cB.chClient.waitOpcode(123, 35); got3rd99 = true; } catch { got3rd99 = false; }
        expect(got3rd99).toBe(false);

        // Switch cA to exchange room -> C->S 99 rejected, C->S 101 accepted!
        cA.chClient.send(PacketWriter.withOpcode(78, 2));
        await pingSync(cA.chClient);
        const mkEx = PacketWriter.withOpcode(75, 2);
        mkEx.u8(0); mkEx.str("P74Ex"); mkEx.u8(1); mkEx.u8(0);
        cA.chClient.send(mkEx);
        expect((await cA.chClient.waitOpcode(82)).reader.u8()).toBe(0);
        srv74.world.pruneRateLimitTrackers(Date.now() + 20_000);
        await drain(cA.chClient);

        const bad99ex = PacketWriter.withOpcode(99, 2); bad99ex.u8(0); bad99ex.u16(0);
        cA.chClient.send(bad99ex);
        const ok101 = PacketWriter.withOpcode(101, 2); ok101.str("A123456789");
        cA.chClient.send(ok101);
        expect((await cA.chClient.waitOpcode(132)).reader.u8()).toBe(1);
        let got123InEx = false;
        try { await cA.chClient.waitOpcode(123, 30); got123InEx = true; } catch { got123InEx = false; }
        expect(got123InEx).toBe(false);
      } finally {
        cA.chClient.close();
        cB.chClient.close();
      }

      // (5) Square PK challenge C->S 379 burst limit + Square PK-room ghost action guards (369..375, 386)
      const sU1 = await loginAndEnterChannel(srv74, "p74_sq1", "pass1234", 1);
      const sU2 = await loginAndEnterChannel(srv74, "p74_sq2", "pass1234", 1);
      const sq1 = await TestClient.open(srv74.ports.squareTcp);
      const sq2 = await TestClient.open(srv74.ports.squareTcp);
      try {
        const authSq = async (c: TestClient, nick: string, key: number) => {
          const w = PacketWriter.withOpcode(6, 2);
          w.u8(1); w.str(nick); w.u32(key);
          c.send(w);
          await c.waitOpcode(327);
          c.send(PacketWriter.withOpcode(367, 2));
          await c.waitOpcode(343);
        };
        await authSq(sq1, "p74_sq1", sU1.authKey);
        await authSq(sq2, "p74_sq2", sU2.authKey);
        const sess1 = [...srv74.world.sessions].find((s) => s.service === "square" && s.primary?.authKey === sU1.authKey)!;
        const sess2 = [...srv74.world.sessions].find((s) => s.service === "square" && s.primary?.authKey === sU2.authKey)!;
        await drain(sq1); await drain(sq2);

        // C->S 379: 2 challenges forwarded (S->C 350), 3rd silently dropped!
        for (let i = 0; i < 3; i++) {
          const ch = PacketWriter.withOpcode(379, 2);
          ch.u16(sess1.squareSlot); ch.u16(sess2.squareSlot);
          sq1.send(ch);
        }
        await sq2.waitOpcode(350);
        await sq2.waitOpcode(350);
        await pingSync(sq1);
        let got3rdPk = false;
        try { await sq2.waitOpcode(350, 40); got3rdPk = true; } catch { got3rdPk = false; }
        expect(got3rdPk).toBe(false);

        // Simulate sess1 entering a PK battle room (roomId !== null) -> all 8 Plaza actions MUST be ignored!
        srv74.world.pruneRateLimitTrackers(Date.now() + 20_000);
        sess1.roomId = 999;
        await drain(sq2);
        const mv = PacketWriter.withOpcode(372, 2); mv.zeros(8); sq1.send(mv);
        const bm = PacketWriter.withOpcode(369, 2); bm.u16(0); bm.u32(1); bm.u8(2); bm.u8(2); bm.u8(0); bm.u8(1); sq1.send(bm);
        const pk = PacketWriter.withOpcode(370, 2); pk.u16(0); pk.u8(2); pk.u8(2); pk.u8(1); pk.u8(1); sq1.send(pk);
        const bb = PacketWriter.withOpcode(371, 2); bb.u8(0); bb.str("ghost"); sq1.send(bb);
        const em = PacketWriter.withOpcode(373, 2); em.u16(0); em.u8(1); em.u16(0); sq1.send(em);
        const st = PacketWriter.withOpcode(374, 2); st.u16(0); st.u8(2); sq1.send(st);
        const d1 = PacketWriter.withOpcode(375, 2); d1.u16(0); d1.u8(5); d1.u8(5); sq1.send(d1);
        const d2 = PacketWriter.withOpcode(386, 2); d2.u16(0); d2.u32(1); d2.u8(0); d2.u8(0); sq1.send(d2);
        await pingSync(sq1);
        let ghostPacket = false;
        try { await sq2.nextPacket(40); ghostPacket = true; } catch { ghostPacket = false; }
        expect(ghostPacket).toBe(false);
        expect(srv74.world.squareBombTimers.size).toBe(0);
        expect(srv74.world.squareDominoes.size).toBe(0);
        sess1.roomId = null;
      } finally {
        sq1.close();
        sq2.close();
        sU1.chClient.close();
        sU2.chClient.close();
      }
    } finally {
      srv74.stop();
    }
  });

  test("91) Phase 75: Square per-player bomb/domino caps & ignited domino TTL prune, CS 382 guard/cap, characters/couples points + ring_level auto-tier, MAX_U32 counter clamps, live SC 281 Shop Lucci sync & CS 338 edit burst", async () => {
    const srv75 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        economy: { megaphoneFee: 150, lucciBrickReward: 25 },
        rateLimits: {
          socialWindowMs: 10_000,
          maxMemosPerWindow: 2,
          megaphoneCooldownMs: 0,
        },
      }),
    );
    const drain = async (c: TestClient) => {
      while (true) {
        try { await c.nextPacket(15); } catch { break; }
      }
    };
    const pingSync = async (c: TestClient) => {
      const p = PacketWriter.withOpcode(13, 2); p.u32(75);
      c.send(p);
      await c.waitOpcode(18);
    };
    try {
      // (1) Square per-player bomb cap (16), per-player domino cap (8), ignited TTL prune, CS 382 cap/guard
      const u1 = await loginAndEnterChannel(srv75, "p75_s1", "pass1234", 1);
      const u2 = await loginAndEnterChannel(srv75, "p75_s2", "pass1234", 1);
      const sq1 = await TestClient.open(srv75.ports.squareTcp);
      const sq2 = await TestClient.open(srv75.ports.squareTcp);
      try {
        const authSq = async (c: TestClient, nick: string, key: number) => {
          const w = PacketWriter.withOpcode(6, 2);
          w.u8(1); w.str(nick); w.u32(key);
          c.send(w);
          await c.waitOpcode(327);
          c.send(PacketWriter.withOpcode(367, 2));
          await c.waitOpcode(343);
        };
        await authSq(sq1, "p75_s1", u1.authKey);
        await authSq(sq2, "p75_s2", u2.authKey);
        await drain(sq1); await drain(sq2);

        // Player 1 places 18 bombs -> only 16 accepted (MAX_SQUARE_BOMBS_PER_PLAYER=16)
        for (let i = 0; i < 18; i++) {
          const bm = PacketWriter.withOpcode(369, 2);
          bm.u16(0); bm.u32(i + 1); bm.u8(i % 15); bm.u8(Math.floor(i / 15)); bm.u8(0); bm.u8(1);
          sq1.send(bm);
        }
        await pingSync(sq1);
        expect(srv75.world.squareBombTimers.size).toBe(16);
        expect(srv75.world.squareBombOwnerById.size).toBe(16);

        // Player 2 is NOT starved -> can still place a bomb (17 total)
        const bm2 = PacketWriter.withOpcode(369, 2);
        bm2.u16(0); bm2.u32(99); bm2.u8(10); bm2.u8(10); bm2.u8(0); bm2.u8(1);
        sq2.send(bm2);
        await pingSync(sq2);
        expect(srv75.world.squareBombTimers.size).toBe(17);
        srv75.world.clearSquareBombTimers();
        expect(srv75.world.squareBombTimers.size).toBe(0);
        expect(srv75.world.squareBombOwnerById.size).toBe(0);

        // Player 1 starts 9 domino chains -> 8 succeed (SC 346), 9th fails with SC 344(4) DominoFull
        await drain(sq1); await drain(sq2);
        for (let i = 0; i < 8; i++) {
          const dm = PacketWriter.withOpcode(375, 2);
          dm.u16(0); dm.u8(i + 1); dm.u8(1);
          sq1.send(dm);
          await sq1.waitOpcode(346);
        }
        const dm9 = PacketWriter.withOpcode(375, 2);
        dm9.u16(0); dm9.u8(9); dm9.u8(1);
        sq1.send(dm9);
        expect((await sq1.waitOpcode(344)).reader.u8()).toBe(4);
        expect(srv75.world.squareDominoes.size).toBe(8);

        // Player 2 can still start a chain at (1, 2)
        await drain(sq2);
        const dmP2 = PacketWriter.withOpcode(375, 2);
        dmP2.u16(0); dmP2.u8(1); dmP2.u8(2);
        sq2.send(dmP2);
        await sq2.waitOpcode(346);
        expect(srv75.world.squareDominoes.size).toBe(9);

        // Ignited TTL pruning: evict expired state=2 w/ ignitedAtMs, keep legacy state=2 (no ignitedAtMs) & state=0
        const chains = [...srv75.world.squareDominoes.values()];
        const baseNow = Date.now();
        chains[0]!.state = 2;
        chains[0]!.ignitedAtMs = baseNow - DOMINO_IGNITED_TTL_MS - 1;
        chains[1]!.state = 2; // manual test override without ignitedAtMs -> MUST remain
        chains[1]!.ignitedAtMs = undefined;
        chains[2]!.state = 2;
        chains[2]!.ignitedAtMs = baseNow - 1_000; // fresh -> MUST remain
        expect(pruneExpiredDominoes(srv75.world, baseNow)).toBe(1);
        expect(srv75.world.squareDominoes.has(chains[0]!.id)).toBe(false);
        expect(srv75.world.squareDominoes.has(chains[1]!.id)).toBe(true);
        expect(srv75.world.squareDominoes.has(chains[2]!.id)).toBe(true);

        // Now player 1 is back to 7 owned chains -> can place at (9, 1)!
        const dm9ok = PacketWriter.withOpcode(375, 2);
        dm9ok.u16(0); dm9ok.u8(9); dm9ok.u8(1);
        sq1.send(dm9ok);
        await sq1.waitOpcode(346);

        // C->S 382 large count (1000) capped safely & ignored when in PK room
        const c382 = PacketWriter.withOpcode(382, 2);
        c382.u8(1); c382.u8(2); c382.u16(1000);
        for (let i = 0; i < 1000; i++) { c382.u8(i & 0xff); c382.u8(0); }
        sq1.send(c382);
        await pingSync(sq1);
        const sess1 = [...srv75.world.sessions].find((s) => s.service === "square" && s.primary?.authKey === u1.authKey)!;
        sess1.roomId = 123;
        sq1.send(c382);
        await pingSync(sq1);
        sess1.roomId = null;
      } finally {
        sq1.close();
        sq2.close();
        u1.chClient.close();
        u2.chClient.close();
      }

      // (2) DB MAX_U32 saturation on advanceQuest, redeemCoupon, applyMatchReward, & addCouplePoints + monotonic ring_level
      const chA = srv75.db.getCharacterByNickname("p75_s1")!;
      const chB = srv75.db.getCharacterByNickname("p75_s2")!;
      const MAX_U32 = 0xffff_ffff;

      expect(srv75.db.createCouple(chA.id, chB.id, 1)).toBe(true);
      const cp0 = srv75.db.getCouple(chA.id)!;
      expect(cp0.points).toBe(0);
      expect(cp0.ring_level).toBe(1);

      expect(srv75.db.addCouplePoints(cp0.id, Number.NaN)).toBeNull();
      expect(srv75.db.addCouplePoints(cp0.id, 0)).toBeNull();
      expect(srv75.db.addCouplePoints(cp0.id, 100)).toEqual({ points: 100, ringLevel: 2 });
      expect(srv75.db.addCouplePoints(cp0.id, 200)).toEqual({ points: 300, ringLevel: 3 });

      // Admin bumps ring_level to 5 -> adding points below 1500 MUST NOT demote ring_level!
      srv75.db.setCoupleRingLevel(chA.id, 5);
      expect(srv75.db.addCouplePoints(cp0.id, 50)).toEqual({ points: 350, ringLevel: 5 });
      expect(srv75.db.addCouplePoints(cp0.id, MAX_U32)).toEqual({ points: MAX_U32, ringLevel: 6 });

      // advanceQuest progress saturation
      srv75.db.advanceQuest(chA.id, 101, 1, false);
      srv75.db.db.query("UPDATE quests SET progress = ? WHERE char_id = ? AND quest_id = 101").run(MAX_U32, chA.id);
      expect(srv75.db.advanceQuest(chA.id, 101, 2, false)).toBe(MAX_U32);

      // redeemCoupon used_count saturation even if legacy DB has max_uses > MAX_U32
      await runAdminCommand(srv75.db, ["create-coupon", "SAT75", "1001", "--max-uses", "10"]);
      srv75.db.db.query("UPDATE coupons SET max_uses = ?, used_count = ? WHERE code = 'SAT75'").run(MAX_U32 + 10, MAX_U32);
      const redRes = srv75.db.redeemCoupon(chA.account_id, chA.id, "SAT75");
      expect(redRes.ok).toBe(true);
      expect(srv75.db.getCouponByCode("SAT75")!.used_count).toBe(MAX_U32);

      // applyMatchReward points saturation
      srv75.db.db.query("UPDATE characters SET points = ? WHERE id = ?").run(MAX_U32 - 1, chA.id);
      const rewSat = srv75.db.applyMatchReward(chA.id, "win", 0, 0, 0, 10)!;
      expect(rewSat.character.points).toBe(MAX_U32);

      // (3) Live match settlement: characters.points, same-team couples.points (deduped once), opposing-team NO couple points, & live SC 281 Shop Lucci sync
      const m1 = await loginAndEnterChannel(srv75, "p75_m1", "pass1234", 1);
      const m2 = await loginAndEnterChannel(srv75, "p75_m2", "pass1234", 1);
      const m3 = await loginAndEnterChannel(srv75, "p75_m3", "pass1234", 1);
      const shopM1 = await TestClient.open(srv75.ports.shopTcp);
      try {
        const cm1 = srv75.db.getCharacterByNickname("p75_m1")!;
        const cm2 = srv75.db.getCharacterByNickname("p75_m2")!;
        const cm3 = srv75.db.getCharacterByNickname("p75_m3")!;
        expect(srv75.db.createCouple(cm1.id, cm2.id, 1)).toBe(true);

        const s37 = PacketWriter.withOpcode(37, 2);
        s37.u8(1); s37.u8(1); s37.str("p75_m1"); s37.u32(m1.authKey); s37.u8(0);
        s37.u32(srv75.world.itemCatalogStream.streamHash);
        shopM1.send(s37);
        await shopM1.waitOpcode(196);
        await drain(shopM1);

        // Live SC 281 on C->S 44 quest completion (quest 101 rewards Lucci)
        const qDef = srv75.world.questMap.get(101)!;
        const l0 = srv75.db.getCharacterById(cm1.id)!.lucci;
        const q44 = PacketWriter.withOpcode(44, 2); q44.u8(0); q44.u32(101); q44.u32(0);
        m1.chClient.send(q44);
        await m1.chClient.waitOpcode(248);
        if (qDef.rewardLucci > 0) {
          expect((await shopM1.waitOpcode(281)).reader.u32()).toBe(l0 + qDef.rewardLucci);
        }

        // Live SC 281 on C->S 72 megaphone fee (-150)
        const l1 = srv75.db.getCharacterById(cm1.id)!.lucci;
        const mg = PacketWriter.withOpcode(72, 2); mg.u8(0); mg.u8(0); mg.u8(1); mg.str("hello75");
        m1.chClient.send(mg);
        await m1.chClient.waitOpcode(80);
        expect((await shopM1.waitOpcode(281)).reader.u32()).toBe(l1 - 150);

        // Create 2v1 match: married pair (m1 + m2) both on team 0 vs m3 on team 1
        const mk = PacketWriter.withOpcode(75, 2);
        mk.str("P75Team"); mk.str(""); mk.u8(0); mk.u8(1); mk.u8(0); mk.u32(1);
        m1.chClient.send(mk);
        const r82 = (await m1.chClient.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16(); const rkey = r82.u32();

        for (const cli of [m2, m3]) {
          const jn = PacketWriter.withOpcode(76, 2);
          jn.u16(rid); jn.u32(rkey); jn.u8(0); jn.u8(1); jn.u8(0);
          cli.chClient.send(jn);
          expect((await cli.chClient.waitOpcode(83)).reader.u8()).toBe(0);
        }
        const room = srv75.world.getRoom(1, rid)!;
        room.slots[0]!.teamId = 0; // m1
        room.slots[1]!.teamId = 0; // m2 (spouse on same team!)
        room.slots[2]!.teamId = 1; // m3 (opponent)
        room.slots[1]!.ready = true;
        room.slots[2]!.ready = true;
        m1.chClient.send(PacketWriter.withOpcode(93, 2));
        await m1.chClient.waitOpcode(115);

        // Live SC 281 on C->S 134 Lucci brick (+25)
        const l2 = srv75.db.getCharacterById(cm1.id)!.lucci;
        const br = PacketWriter.withOpcode(134, 2);
        br.u8(2); br.u32(1); br.u32(2); br.u8(4); br.u8(5);
        m1.chClient.send(br);
        await m1.chClient.waitOpcode(173);
        expect((await shopM1.waitOpcode(281)).reader.u32()).toBe(l2 + 25);

        // Eliminate m3 (slot 2) via C->S 113 packed=(0x4<<4)|victim, u16 x, u16 y, u8 killer, u8 dropCnt
        const die = PacketWriter.withOpcode(113, 2);
        die.u8((0x04 << 4) | 2); die.u16(100); die.u16(100); die.u8(0); die.u8(0);
        m3.chClient.send(die);
        await m1.chClient.waitOpcode(151);

        // Verify live SC 281 Lucci push on match settlement
        const lAfter = srv75.db.getCharacterById(cm1.id)!.lucci;
        expect(lAfter).toBeGreaterThan(l2 + 25);
        expect((await shopM1.waitOpcode(281)).reader.u32()).toBe(lAfter);

        // Verify characters.points (+3 win, 0 loss) & couples.points (+20 ONCE, not +40!)
        expect(srv75.db.getCharacterById(cm1.id)!.points).toBe(3);
        expect(srv75.db.getCharacterById(cm2.id)!.points).toBe(3);
        expect(srv75.db.getCharacterById(cm3.id)!.points).toBe(0);
        expect(srv75.db.getCouple(cm1.id)!.points).toBe(20);

        // Second match: married pair on OPPOSING teams -> couples.points stays 20!
        srv75.world.clearRoomTimers(room);
        room.isPlaying = false;
        room.matchStarted = false;
        room.matchSettled = false;
        room.slots[0]!.teamId = 0;
        room.slots[1]!.teamId = 1;
        room.slots[2]!.teamId = 1;
        room.slots[1]!.ready = true;
        room.slots[2]!.ready = true;
        await drain(m1.chClient);
        m1.chClient.send(PacketWriter.withOpcode(93, 2));
        await m1.chClient.waitOpcode(115);
        const die0 = PacketWriter.withOpcode(113, 2);
        die0.u8((0x04 << 4) | 0); die0.u16(100); die0.u16(100); die0.u8(1); die0.u8(0);
        m1.chClient.send(die0);
        await m1.chClient.waitOpcode(151);
        expect(srv75.db.getCouple(cm1.id)!.points).toBe(20); // opposing teams -> unchanged!
        expect(srv75.db.getCharacterById(cm2.id)!.points).toBe(6);

        // Return to lobby before guild creation & C->S 338 notice edit burst test
        m1.chClient.send(PacketWriter.withOpcode(78, 2));
        await pingSync(m1.chClient);

        // (4) C->S 338 action=4 (guild notice edit) obeys allowMemoBurst (maxMemosPerWindow=2)
        const gc = PacketWriter.withOpcode(342, 2);
        gc.str("p75_m1"); gc.str("P75Guild"); gc.str("i"); gc.str("n"); gc.str("TW");
        m1.chClient.send(gc);
        expect((await m1.chClient.waitOpcode(296)).reader.u8()).toBe(1);
        const gId = srv75.db.getCharacterById(cm1.id)!.guild_id;
        const postId = srv75.db.addGuildPost(gId, true, "p75_m1", "T0", "B0", 200, cm1.id)!;
        for (let i = 1; i <= 3; i++) {
          const ed = PacketWriter.withOpcode(338, 2);
          ed.u8(4); ed.u32(gId); ed.u32(postId); ed.str(`T${i}`); ed.str(`B${i}`);
          m1.chClient.send(ed);
          const r309 = (await m1.chClient.waitOpcode(309)).reader;
          expect(r309.u8()).toBe(4);
          expect(r309.u8()).toBe(i <= 2 ? 1 : 0);
        }
      } finally {
        shopM1.close();
        m1.chClient.close();
        m2.chClient.close();
        m3.chClient.close();
      }
    } finally {
      srv75.stop();
    }
  });

  test("92) Phase 76: AFK host S->C 118 BanChiefWarning + auto host transfer (S->C 136), CS 87 team bounds/room-kind guard, CS 352 guild settings burst limit, full SC 281 Shop Lucci parity (exchange/couple/guild/QMark) & adminCli inspect points", async () => {
    // (0) Exact CA.exe.c sub_502D04 wire layout for S->C 118 kinds 0..4
    for (const kind of [0, 1] as const) {
      const r = new PacketReader(buildBanChiefWarningPacket(kind, 15).toBytes(), 3);
      expect(r.u16()).toBe(118);
      expect(r.u8()).toBe(kind);
      expect(r.u16()).toBe(15);
      expect(r.remaining).toBe(0);
    }
    for (const kind of [2, 3, 4] as const) {
      const r = new PacketReader(buildBanChiefWarningPacket(kind, 99).toBytes(), 3);
      expect(r.u16()).toBe(118);
      expect(r.u8()).toBe(kind);
      expect(r.remaining).toBe(0);
    }

    const srv76 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        economy: {
          coupleRingFee: 400,
          guildCreateFee: 600,
          qmarkLucciReward: 320,
        },
        rateLimits: {
          socialWindowMs: 10_000,
          maxMemosPerWindow: 2,
          qmarkCooldownMs: 0,
        },
      }),
    );
    const drain = async (c: TestClient) => {
      while (true) {
        try { await c.nextPacket(15); } catch { break; }
      }
    };
    const pingSync = async (c: TestClient) => {
      const p = PacketWriter.withOpcode(13, 2); p.u32(76);
      c.send(p);
      await c.waitOpcode(18);
    };
    const openShop = async (nick: string, authKey: number): Promise<TestClient> => {
      const sc = await TestClient.open(srv76.ports.shopTcp);
      const s37 = PacketWriter.withOpcode(37, 2);
      s37.u8(1); s37.u8(1); s37.str(nick); s37.u32(authKey); s37.u8(0);
      s37.u32(srv76.world.itemCatalogStream.streamHash);
      sc.send(s37);
      await sc.waitOpcode(196);
      await drain(sc);
      return sc;
    };
    try {
      // (1) AFK host warning (SC 118 kind=0, sec=15) & auto-transfer (SC 118 kind=2 + SC 136), plus CS 87 team bounds
      const h = await loginAndEnterChannel(srv76, "p76_h", "pass1234", 1);
      const g1 = await loginAndEnterChannel(srv76, "p76_g1", "pass1234", 1);
      const g2 = await loginAndEnterChannel(srv76, "p76_g2", "pass1234", 1);
      try {
        const mk = PacketWriter.withOpcode(75, 2);
        mk.str("P76Host"); mk.str(""); mk.u8(0); mk.u8(1); mk.u8(0); mk.u32(1);
        h.chClient.send(mk);
        const r82 = (await h.chClient.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16(); const rkey = r82.u32();

        for (const cli of [g1, g2]) {
          const jn = PacketWriter.withOpcode(76, 2);
          jn.u16(rid); jn.u32(rkey); jn.u8(0); jn.u8(1); jn.u8(0);
          cli.chClient.send(jn);
          expect((await cli.chClient.waitOpcode(83)).reader.u8()).toBe(0);
        }
        const room = srv76.world.getRoom(1, rid)!;
        expect(room.hostSlot).toBe(0);
        expect(room.allReadySinceMs).toBeUndefined();

        // Only g1 ready -> allReadySinceMs must remain undefined
        const rdy1 = PacketWriter.withOpcode(85, 2); rdy1.u8(1); g1.chClient.send(rdy1);
        await pingSync(g1.chClient);
        expect(room.allReadySinceMs).toBeUndefined();

        // g2 also ready -> allReadySinceMs starts
        const rdy2 = PacketWriter.withOpcode(85, 2); rdy2.u8(1); g2.chClient.send(rdy2);
        await pingSync(g2.chClient);
        expect(room.allReadySinceMs).toBeDefined();
        const t0 = room.allReadySinceMs!;

        // Unready clears timer; re-ready restarts it
        const unrdy2 = PacketWriter.withOpcode(85, 2); unrdy2.u8(0); g2.chClient.send(unrdy2);
        await pingSync(g2.chClient);
        expect(room.allReadySinceMs).toBeUndefined();
        const rdy2b = PacketWriter.withOpcode(85, 2); rdy2b.u8(1); g2.chClient.send(rdy2b);
        await pingSync(g2.chClient);
        expect(room.allReadySinceMs).toBeDefined();

        // Host selecting map resets AFK warning clock
        await drain(h.chClient);
        room.allReadySinceMs = t0 - 25_000;
        room.hostWarnedAtMs = t0 - 1_000;
        const sm = PacketWriter.withOpcode(86, 2); sm.u16(2); sm.u32(2);
        h.chClient.send(sm);
        await h.chClient.waitOpcode(111);
        expect(room.hostWarnedAtMs).toBeUndefined();
        expect(room.allReadySinceMs!).toBeGreaterThanOrEqual(t0);

        await drain(h.chClient); await drain(g1.chClient); await drain(g2.chClient);
        const startT = room.allReadySinceMs!;

        // Before 30s -> no warning
        expect(sweepIdleRoomHosts(srv76.world, startT + HOST_IDLE_WARN_MS - 1)).toEqual({ warned: 0, transferred: 0 });
        // At 30s -> host receives SC 118(0, 15) once; repeated sweep before +15s is a no-op
        expect(sweepIdleRoomHosts(srv76.world, startT + HOST_IDLE_WARN_MS)).toEqual({ warned: 1, transferred: 0 });
        const warnPkt = (await h.chClient.waitOpcode(118)).reader;
        expect(warnPkt.u8()).toBe(0);
        expect(warnPkt.u16()).toBe(15);
        expect(warnPkt.remaining).toBe(0);
        expect(sweepIdleRoomHosts(srv76.world, startT + HOST_IDLE_WARN_MS + 5_000)).toEqual({ warned: 0, transferred: 0 });
        let guestGotWarn = false;
        try { await g1.chClient.waitOpcode(118, 25); guestGotWarn = true; } catch { guestGotWarn = false; }
        expect(guestGotWarn).toBe(false);

        // At 30s + 15s -> old host gets SC 118(2) BanChiefNotStart; room gets SC 136(1); slot 1 ready=false
        expect(
          sweepIdleRoomHosts(srv76.world, startT + HOST_IDLE_WARN_MS + HOST_IDLE_TRANSFER_GRACE_MS),
        ).toEqual({ warned: 0, transferred: 1 });
        const kickPkt = (await h.chClient.waitOpcode(118)).reader;
        expect(kickPkt.u8()).toBe(2);
        expect(kickPkt.remaining).toBe(0);
        expect((await h.chClient.waitOpcode(136)).reader.u8()).toBe(1);
        expect((await g1.chClient.waitOpcode(136)).reader.u8()).toBe(1);
        expect(room.hostSlot).toBe(1);
        expect(room.slots[1]!.ready).toBe(false);
        expect(room.allReadySinceMs).toBeUndefined();
        expect(room.hostWarnedAtMs).toBeUndefined();

        // Host leaving while other guest is already ready gives new host a fresh timer
        const rdy0 = PacketWriter.withOpcode(85, 2); rdy0.u8(1); h.chClient.send(rdy0);
        await pingSync(h.chClient);
        expect(room.allReadySinceMs).toBeDefined();
        room.allReadySinceMs = Date.now() - 28_000;
        room.hostWarnedAtMs = Date.now() - 10_000;
        g1.chClient.send(PacketWriter.withOpcode(78, 2)); // host g1 leaves -> slot 0 becomes host while slot 2 is ready
        await pingSync(g1.chClient);
        expect(room.hostSlot).toBe(0);
        expect(room.hostWarnedAtMs).toBeUndefined();
        expect(room.allReadySinceMs!).toBeGreaterThan(Date.now() - 5_000);

        // 2P sibling on host's own session does NOT trigger AFK host transfer
        g2.chClient.send(PacketWriter.withOpcode(78, 2));
        await pingSync(g2.chClient);
        const hostSess = room.slots[0]!.session!;
        room.slots[1]!.state = "player";
        room.slots[1]!.session = hostSess;
        room.slots[1]!.ready = true;
        expect(sweepIdleRoomHosts(srv76.world, Date.now() + 999_999)).toEqual({ warned: 0, transferred: 0 });
        expect(room.hostSlot).toBe(0);
        room.slots[1]!.state = "open";
        room.slots[1]!.session = null;
        room.slots[1]!.ready = false;

        // C->S 87 team bounds: teamId 8..15 rejected, 0..7 accepted
        await drain(h.chClient);
        const badTeam = PacketWriter.withOpcode(87, 2); badTeam.u8(0x08); // playerIdx=0, team=8 (invalid!)
        h.chClient.send(badTeam);
        await pingSync(h.chClient);
        expect(room.slots[0]!.teamId).toBe(0);
        const okTeam = PacketWriter.withOpcode(87, 2); okTeam.u8(0x07); // playerIdx=0, team=7 (max valid)
        h.chClient.send(okTeam);
        expect((await h.chClient.waitOpcode(107)).reader.u8() & 0x0f).toBe(7);
        expect(room.slots[0]!.teamId).toBe(7);
      } finally {
        h.chClient.close();
        g1.chClient.close();
        g2.chClient.close();
      }

      // (2) Live SC 281 Shop Lucci sync parity: guild create, couple accept, QMark (channel->shop), exchange trade + CS 87 exchange guard + CS 352 burst limit + adminCli inspect points
      const a = await loginAndEnterChannel(srv76, "p76_a", "pass1234", 4); // exchange channel (type=128)
      const b = await loginAndEnterChannel(srv76, "p76_b", "pass1234", 4);
      const shopA = await openShop("p76_a", a.authKey);
      const shopB = await openShop("p76_b", b.authKey);
      try {
        const chA = srv76.db.getCharacterByNickname("p76_a")!;
        const chB = srv76.db.getCharacterByNickname("p76_b")!;

        // 2a) Guild create fee (-600) pushes live SC 281 to shopA
        const l0 = srv76.db.getCharacterById(chA.id)!.lucci;
        const gc = PacketWriter.withOpcode(342, 2);
        gc.str("p76_a"); gc.str("P76Clan"); gc.str("intro"); gc.str("notice"); gc.str("TW");
        a.chClient.send(gc);
        expect((await a.chClient.waitOpcode(296)).reader.u8()).toBe(1);
        expect((await shopA.waitOpcode(281)).reader.u32()).toBe(l0 - 600);
        const gId = srv76.db.getCharacterById(chA.id)!.guild_id;

        // 2b) C->S 352 (guild update settings) obeys allowMemoBurst (maxMemosPerWindow=2)
        for (let i = 1; i <= 3; i++) {
          const us = PacketWriter.withOpcode(352, 2);
          us.u32(gId); us.u8(0); us.str(`I${i}`); us.u32(1); us.str(`N${i}`);
          a.chClient.send(us);
          const r312 = (await a.chClient.waitOpcode(312)).reader;
          expect(r312.u8()).toBe(i <= 2 ? 1 : 0);
        }

        // 2c) Couple accept fee (-400 charged to proposer chA) pushes live SC 281 to shopA
        const l1 = srv76.db.getCharacterById(chA.id)!.lucci;
        const sessB = [...srv76.world.sessions].find((s) => !s.closed && s.service === "channel" && s.players[0]?.character.id === chB.id)!;
        sessB.pendingProposals.set(chB.id, { fromCharId: chA.id, fromName: "p76_a", fromPlayerIdx: 0, ringType: 1, message: "hi" });
        const acc = PacketWriter.withOpcode(308, 2); acc.u8(0); acc.u8(1);
        b.chClient.send(acc);
        await b.chClient.waitOpcode(252);
        await a.chClient.waitOpcode(252);
        expect((await shopA.waitOpcode(281)).reader.u32()).toBe(l1 - 400);

        // 2d) Cross-service QMark C->S 288 on channel pushes live SC 281 (+320) to shopA
        const l2 = srv76.db.getCharacterById(chA.id)!.lucci;
        a.chClient.send(PacketWriter.withOpcode(288, 2));
        expect((await a.chClient.waitOpcode(214)).reader.u32()).toBe(2);
        expect((await shopA.waitOpcode(281)).reader.u32()).toBe(l2 + 320);

        // 2e) Exchange room C->S 100 Lucci swap pushes live SC 281 to BOTH shopA and shopB; C->S 87 blocked in exchange room
        const mkEx = PacketWriter.withOpcode(75, 2);
        mkEx.u8(0); mkEx.str("P76Ex"); mkEx.u8(1); mkEx.u8(0);
        a.chClient.send(mkEx);
        const ex82 = (await a.chClient.waitOpcode(82)).reader;
        expect(ex82.u8()).toBe(0);
        expect(ex82.u8()).toBe(0); // subFlag=0 (exchange)
        const exId = ex82.u16(); const exKey = ex82.u32();
        const jnEx = PacketWriter.withOpcode(76, 2);
        jnEx.u16(exId); jnEx.u32(exKey); jnEx.u8(0); jnEx.u8(1); jnEx.u8(0);
        b.chClient.send(jnEx);
        expect((await b.chClient.waitOpcode(83)).reader.u8()).toBe(0);

        const exRoom = srv76.world.getRoom(4, exId)!;
        const exTeam = PacketWriter.withOpcode(87, 2); exTeam.u8(0x03);
        a.chClient.send(exTeam);
        await pingSync(a.chClient);
        expect(exRoom.slots[0]!.teamId).toBe(0);

        const lA0 = srv76.db.getCharacterById(chA.id)!.lucci;
        const lB0 = srv76.db.getCharacterById(chB.id)!.lucci;
        const oa = PacketWriter.withOpcode(100, 2); oa.u8(3); oa.u32(500); oa.u8(0);
        a.chClient.send(oa);
        await a.chClient.waitOpcode(130); await b.chClient.waitOpcode(130);
        const ob = PacketWriter.withOpcode(100, 2); ob.u8(3); ob.u32(100); ob.u8(0);
        b.chClient.send(ob);
        await a.chClient.waitOpcode(130); await b.chClient.waitOpcode(130);
        const ca = PacketWriter.withOpcode(100, 2); ca.u8(4); a.chClient.send(ca);
        await a.chClient.waitOpcode(129); await b.chClient.waitOpcode(129);
        const cb = PacketWriter.withOpcode(100, 2); cb.u8(4); b.chClient.send(cb);
        expect((await b.chClient.waitOpcode(129)).reader.u8()).toBe(10);
        expect((await shopA.waitOpcode(281)).reader.u32()).toBe(lA0 - 400);
        expect((await shopB.waitOpcode(281)).reader.u32()).toBe(lB0 + 400);

        // 2f) adminCli `inspect` prints live characters.points and couples.points
        srv76.db.applyMatchReward(chA.id, "win", 0, 0, 2, 9);
        const cp = srv76.db.getCouple(chA.id)!;
        srv76.db.addCouplePoints(cp.id, 120);
        const out = await runAdminCommand(srv76.db, ["inspect", "p76_a"]);
        expect(out).toContain("kills=2, points=9");
        expect(out).toContain("ringLv=2, points=120");
      } finally {
        shopA.close();
        shopB.close();
        a.chClient.close();
        b.chClient.close();
      }
    } finally {
      srv76.stop();
    }
  });

  test("93) Phase 77: post-settlement CS 135/138/159 guards, CS 156 AI voice burst, mid-match CS 319/326 & CS 21 invite guards, full cross-service SC 199/281 Shop balance sync, CS 65 burst, CS 73 cap/mask, CS 278 slot bounds & atomic CS 279 batch text", async () => {
    const srv77 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        enableOpenGmCommands: true,
        economy: {
          starterLucci: 20_000,
          starterCash: 500,
          gachaCashPrice: 50,
        },
        rateLimits: {
          chatWindowMs: 60_000,
          maxChatPerWindow: 2,
          socialWindowMs: 60_000,
          maxMemosPerWindow: 2,
          maxInvitesPerWindow: 20,
        },
      }),
    );
    const drain = async (c: TestClient) => {
      for (let i = 0; i < 40; i++) {
        try { await c.nextPacket(15); } catch { break; }
      }
    };
    const collectOpcodesUntilPing = async (c: TestClient, tag: number): Promise<number[]> => {
      const seen: number[] = [];
      const ping = PacketWriter.withOpcode(13, 2);
      ping.u32(tag);
      c.send(ping);
      for (let i = 0; i < 50; i++) {
        const pkt = await c.nextPacket(1000);
        if (pkt.opcode === 18) break;
        seen.push(pkt.opcode);
      }
      return seen;
    };
    const openShop = async (nick: string, authKey: number): Promise<TestClient> => {
      const sc = await TestClient.open(srv77.ports.shopTcp);
      const s37 = PacketWriter.withOpcode(37, 2);
      s37.u8(1); s37.u8(1); s37.str(nick); s37.u32(authKey); s37.u8(0);
      s37.u32(srv77.world.itemCatalogStream.streamHash);
      sc.send(s37);
      await sc.waitOpcode(196);
      await drain(sc);
      return sc;
    };
    try {
      // (1) Playing room guards: CS 319/326 mid-match redirect -> 0, CS 21 invites, CS 156 burst, post-settlement CS 135/138/159
      const h = await loginAndEnterChannel(srv77, "p77_h", "pass1234", 1);
      const g = await loginAndEnterChannel(srv77, "p77_g", "pass1234", 1);
      const o = await loginAndEnterChannel(srv77, "p77_o", "pass1234", 1);
      try {
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("P77Room"); cr.str(""); cr.u8(8); cr.u8(0);
        h.chClient.send(cr);
        const r82 = (await h.chClient.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16();
        const rkey = r82.u32();
        await drain(h.chClient);

        // Waiting room allows CS 319 -> SC 261(1) and CS 326 -> SC 280(1) and saves prevRoomId
        const r319Wait = PacketWriter.withOpcode(319, 2); r319Wait.u8(0);
        h.chClient.send(r319Wait);
        expect((await h.chClient.waitOpcode(261)).reader.u8()).toBe(1);
        const hSess = srv77.world.findOnlineByNicknameOnService("p77_h", "channel")!;
        expect(hSess.prevRoomId).toBe(rid);
        expect(hSess.prevRoomKey).toBe(rkey);
        hSess.prevRoomId = 0;
        hSess.prevRoomKey = 0;
        h.chClient.send(PacketWriter.withOpcode(326, 2));
        expect((await h.chClient.waitOpcode(280)).reader.u8()).toBe(1);
        expect(hSess.prevRoomId).toBe(rid);

        // Join guest g into room
        const jn = PacketWriter.withOpcode(76, 2);
        jn.u16(rid); jn.u32(rkey); jn.u8(0); jn.u8(1); jn.u8(0);
        g.chClient.send(jn);
        expect((await g.chClient.waitOpcode(83)).reader.u8()).toBe(0);
        await drain(h.chClient);
        await drain(g.chClient);
        await drain(o.chClient);

        // CS 21: cannot invite g who is already in the same room
        const invSame = PacketWriter.withOpcode(21, 2);
        invSame.u16(rid); invSame.u32(rkey); invSame.str("p77_g"); invSame.u8(0);
        h.chClient.send(invSame);
        expect(await collectOpcodesUntilPing(g.chClient, 1)).not.toContain(24);

        // CS 21: can invite lobby player o into waiting room
        const invOk = PacketWriter.withOpcode(21, 2);
        invOk.u16(rid); invOk.u32(rkey); invOk.str("p77_o"); invOk.u8(0);
        h.chClient.send(invOk);
        const p24 = (await o.chClient.waitOpcode(24)).reader;
        expect(p24.u16()).toBe(rid);
        expect(p24.u32()).toBe(rkey);
        expect(p24.str()).toBe("p77_h");

        // Start match (ready g, start h)
        const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(0); rdy.u8(1);
        g.chClient.send(rdy);
        await h.chClient.waitOpcode(105);
        h.chClient.send(PacketWriter.withOpcode(93, 2));
        await h.chClient.waitOpcode(115);
        await g.chClient.waitOpcode(115);
        await drain(h.chClient);
        await drain(g.chClient);
        await drain(o.chClient);

        const room = srv77.world.getRoom(1, rid)!;
        expect(room.isPlaying).toBe(true);
        room.matchStarted = true;
        room.gameMode = 14; // verify stageClearNpcKills mutation guard on CS 138

        // Mid-match CS 319 -> SC 261(0) & CS 326 -> SC 280(0) without clobbering prevRoomId
        hSess.prevRoomId = 999;
        hSess.prevRoomKey = 888;
        const r319Play = PacketWriter.withOpcode(319, 2); r319Play.u8(0);
        h.chClient.send(r319Play);
        expect((await h.chClient.waitOpcode(261)).reader.u8()).toBe(0);
        expect(hSess.prevRoomId).toBe(999);
        expect(hSess.prevRoomKey).toBe(888);
        h.chClient.send(PacketWriter.withOpcode(326, 2));
        expect((await h.chClient.waitOpcode(280)).reader.u8()).toBe(0);
        expect(hSess.prevRoomId).toBe(999);
        expect(hSess.prevRoomKey).toBe(888);

        // CS 21: cannot invite lobby player o into a playing room
        const invPlaying = PacketWriter.withOpcode(21, 2);
        invPlaying.u16(rid); invPlaying.u32(rkey); invPlaying.str("p77_o"); invPlaying.u8(0);
        h.chClient.send(invPlaying);
        expect(await collectOpcodesUntilPing(o.chClient, 2)).not.toContain(24);

        // CS 21: lobby player o creates a waiting room and tries to invite playing player g -> blocked
        const crO = PacketWriter.withOpcode(75, 2);
        crO.str("P77Wait"); crO.str(""); crO.u8(8); crO.u8(0);
        o.chClient.send(crO);
        const r82o = (await o.chClient.waitOpcode(82)).reader;
        expect(r82o.u8()).toBe(0);
        const oRid = r82o.u16();
        const oRkey = r82o.u32();
        await drain(g.chClient);
        const invBusy = PacketWriter.withOpcode(21, 2);
        invBusy.u16(oRid); invBusy.u32(oRkey); invBusy.str("p77_g"); invBusy.u8(0);
        o.chClient.send(invBusy);
        expect(await collectOpcodesUntilPing(g.chClient, 3)).not.toContain(24);

        // Pre-settlement: CS 135 (SC 174), CS 138 (SC 180 + npc kill), CS 159 (SC 279) succeed
        const s135 = PacketWriter.withOpcode(135, 2);
        for (let i = 1; i <= 6; i++) s135.u8(i);
        h.chClient.send(s135);
        expect((await g.chClient.waitOpcode(174)).reader.u8()).toBe(1);

        const s138 = PacketWriter.withOpcode(138, 2);
        s138.u16(42); s138.u32(1);
        h.chClient.send(s138);
        expect((await g.chClient.waitOpcode(180)).reader.u16()).toBe(42);
        expect(room.stageClearNpcKills.has(42)).toBe(true);

        const s159 = PacketWriter.withOpcode(159, 2);
        s159.u8(0); s159.u16(10); s159.u16(20);
        h.chClient.send(s159);
        const p279 = (await g.chClient.waitOpcode(279)).reader;
        expect(p279.u8()).toBe(0);
        expect(p279.u8()).toBe(1);

        // CS 156 AI Battle voice obeys allowChatBurst (maxChatPerWindow = 2)
        await drain(g.chClient);
        for (let i = 0; i < 3; i++) {
          const v = PacketWriter.withOpcode(156, 2);
          v.u16(0); v.u16(1); v.u16(100 + i);
          h.chClient.send(v);
        }
        const gotVoice = (await collectOpcodesUntilPing(g.chClient, 4)).filter((op) => op === 272);
        expect(gotVoice.length).toBe(2);

        // Post-settlement: CS 135, CS 138, CS 159 all dropped silently (no broadcast, no npc kill mutation)
        room.matchSettled = true;
        await drain(h.chClient);
        await drain(g.chClient);

        const s135Post = PacketWriter.withOpcode(135, 2);
        for (let i = 1; i <= 6; i++) s135Post.u8(i);
        h.chClient.send(s135Post);
        const s138Post = PacketWriter.withOpcode(138, 2);
        s138Post.u16(99); s138Post.u32(1);
        h.chClient.send(s138Post);
        const s159Post = PacketWriter.withOpcode(159, 2);
        s159Post.u8(0); s159Post.u16(30); s159Post.u16(40);
        h.chClient.send(s159Post);

        const postOps = await collectOpcodesUntilPing(g.chClient, 5);
        expect(postOps).not.toContain(174);
        expect(postOps).not.toContain(180);
        expect(postOps).not.toContain(279);
        expect(room.stageClearNpcKills.has(99)).toBe(false);
      } finally {
        h.chClient.close();
        g.chClient.close();
        o.chClient.close();
      }

      // (2) Cross-service SC 199 (Cash) & SC 281 (Lucci) live Shop sync + CS 65 burst + CS 73 cap/mask + CS 278/279
      const a = await loginAndEnterChannel(srv77, "p77_a", "pass1234", 1);
      const b = await loginAndEnterChannel(srv77, "p77_b", "pass1234", 1);
      const shopA = await openShop("p77_a", a.authKey);
      try {
        const accA = srv77.db.findAccountByUsername("p77_a")!;
        const chA = srv77.db.getCharacterByNickname("p77_a")!;
        const waitCash = async (c: TestClient) => {
          const r = (await c.waitOpcode(199)).reader;
          const bal = r.u32();
          expect(r.u8()).toBe(1);
          return bal;
        };

        // 2a) GM `/cash 500` on Channel pushes SC 199(1000, 1) to open shopA
        const gmCh = PacketWriter.withOpcode(364, 2);
        gmCh.str("/cash"); gmCh.str("500");
        a.chClient.send(gmCh);
        expect(await waitCash(a.chClient)).toBe(1000);
        expect(await waitCash(shopA)).toBe(1000);

        // GM `/cash 100` directly on shopA sends ONLY ONE SC 199 (no duplicate via excludeSession)
        await drain(shopA);
        const gmShop = PacketWriter.withOpcode(364, 2);
        gmShop.str("/cash"); gmShop.str("100");
        shopA.send(gmShop);
        const shopCashPkts: number[] = [];
        const pSync = PacketWriter.withOpcode(13, 2); pSync.u32(77);
        shopA.send(pSync);
        for (let i = 0; i < 20; i++) {
          const pkt = await shopA.nextPacket(1000);
          if (pkt.opcode === 18) break;
          if (pkt.opcode === 199) shopCashPkts.push(pkt.reader.u32());
        }
        expect(shopCashPkts).toEqual([1100]);

        // 2b) CS 273 Buy on Channel: Cash item 2002 (120 cash, 30d) -> SC 199; Lucci item 2001 (2000 lucci, 30d) -> SC 281
        const buyCash = PacketWriter.withOpcode(273, 2); buyCash.u32(2002); buyCash.u32(0);
        a.chClient.send(buyCash);
        expect((await a.chClient.waitOpcode(200)).reader.u8()).toBe(0);
        expect(await waitCash(shopA)).toBe(980);

        const buyLucci = PacketWriter.withOpcode(273, 2); buyLucci.u32(2001); buyLucci.u32(0);
        a.chClient.send(buyLucci);
        expect((await a.chClient.waitOpcode(200)).reader.u8()).toBe(0);
        expect((await shopA.waitOpcode(281)).reader.u32()).toBe(18_000);

        // 2c) CS 283 Gift on Channel: Cash gift 2002 (-120 cash) -> SC 199; Lucci gift 1001 (-500 lucci) -> SC 281
        const giftCash = PacketWriter.withOpcode(283, 2);
        giftCash.u32(2002); giftCash.str("p77_b"); giftCash.str("hi cash");
        a.chClient.send(giftCash);
        await a.chClient.waitOpcode(238);
        expect(await waitCash(shopA)).toBe(860);

        const giftLucci = PacketWriter.withOpcode(283, 2);
        giftLucci.u32(1001); giftLucci.str("p77_b"); giftLucci.str("hi lucci");
        a.chClient.send(giftLucci);
        await a.chClient.waitOpcode(238);
        expect((await shopA.waitOpcode(281)).reader.u32()).toBe(17_500);

        // 2d) CS 285 Extend on Channel: Cash item 2002 (-120 cash) -> SC 199; Lucci item 2001 (-2000 lucci) -> SC 281
        const inv2002 = srv77.db.getInventoryByItemId(chA.id, 2002)!;
        const inv2001 = srv77.db.getInventoryByItemId(chA.id, 2001)!;
        const extCash = PacketWriter.withOpcode(285, 2); extCash.u32(inv2002.uid);
        a.chClient.send(extCash);
        expect((await a.chClient.waitOpcode(200)).reader.u8()).toBe(2);
        expect(await waitCash(shopA)).toBe(740);

        const extLucci = PacketWriter.withOpcode(285, 2); extLucci.u32(inv2001.uid);
        a.chClient.send(extLucci);
        expect((await a.chClient.waitOpcode(200)).reader.u8()).toBe(2);
        expect((await shopA.waitOpcode(281)).reader.u32()).toBe(15_500);

        // 2e) CS 286 Sell on Channel: Lucci item 2001 (+1000 lucci) -> SC 281
        const sell = PacketWriter.withOpcode(286, 2); sell.u32(inv2001.item_id); sell.u32(inv2001.uid);
        a.chClient.send(sell);
        expect((await a.chClient.waitOpcode(212)).reader.u8()).toBe(0);
        expect((await shopA.waitOpcode(281)).reader.u32()).toBe(16_500);

        // 2f) CS 310 Gacha on Channel: cash draw (-50 cash) -> SC 199; ticket draw (4001) -> no spurious SC 199
        const gCash = PacketWriter.withOpcode(310, 2); gCash.u32(0);
        a.chClient.send(gCash);
        expect((await a.chClient.waitOpcode(255)).reader.u8()).toBe(1);
        expect(await waitCash(shopA)).toBe(690);
        expect(srv77.db.getAccountById(accA.id)!.cash_balance).toBe(690);

        srv77.db.addInventoryItem(chA.id, 4001, 1, 0);
        await drain(shopA);
        const gTicket = PacketWriter.withOpcode(310, 2); gTicket.u32(4001);
        a.chClient.send(gTicket);
        expect((await a.chClient.waitOpcode(255)).reader.u8()).toBe(1);
        expect(await collectOpcodesUntilPing(shopA, 6)).not.toContain(199);

        // 2g) CS 65 handleSaveProfile obeys allowMemoBurst (maxMemosPerWindow = 2)
        await drain(a.chClient);
        for (let i = 1; i <= 3; i++) {
          const sp = PacketWriter.withOpcode(65, 2);
          sp.u8(0); sp.str("p77_a"); sp.str(""); sp.u8(1);
          sp.str("TW"); sp.u8(0); sp.str(`p${i}@example.com`); sp.str(`intro-${i}`);
          a.chClient.send(sp);
        }
        const profOps = (await collectOpcodesUntilPing(a.chClient, 7)).filter((op) => op === 21);
        expect(profOps.length).toBe(2);
        expect(srv77.db.getCharacterById(chA.id)!.intro).toBe("intro-2");

        // 2h) CS 73 handleSyncSelectedChar caps count to 2 and masks char_id & 0x3f
        const s73 = PacketWriter.withOpcode(73, 2);
        s73.u8(200); // oversized count
        s73.u8(0xc5); // 0xc5 & 0x3f === 5
        for (let i = 0; i < 10; i++) s73.u8(0x09);
        a.chClient.send(s73);
        await collectOpcodesUntilPing(a.chClient, 8);
        expect(srv77.db.getCharacterById(chA.id)!.char_id).toBe(5);

        // 2i) CS 278 rejects macroSlot > 7; valid slot 7 succeeds; CS 279 atomically batch-updates texts
        await drain(a.chClient);
        const badMac = PacketWriter.withOpcode(278, 2);
        badMac.u8(0); badMac.u8(8); badMac.u32(1001); badMac.str("badslot");
        a.chClient.send(badMac);
        expect(await collectOpcodesUntilPing(a.chClient, 9)).not.toContain(198);

        const okMac = PacketWriter.withOpcode(278, 2);
        okMac.u8(0); okMac.u8(7); okMac.u32(1001); okMac.str("slot7ok");
        a.chClient.send(okMac);
        await a.chClient.waitOpcode(198);
        expect(srv77.db.getMacros(chA.id)[7]!.text).toBe("slot7ok");

        const t1 = srv77.db.addInventoryItem(chA.id, 3001, 1, 0, "old1");
        const t2 = srv77.db.addInventoryItem(chA.id, 3001, 1, 0, "old2");
        const bt = PacketWriter.withOpcode(279, 2);
        bt.u8(0); bt.u8(2);
        bt.u32(t1.uid); bt.str("newA");
        bt.u32(t2.uid); bt.str("newB");
        a.chClient.send(bt);
        await a.chClient.waitOpcode(196);
        const rows = srv77.db.getInventory(chA.id);
        expect(rows.find((r) => r.uid === t1.uid)!.custom_text).toBe("newA");
        expect(rows.find((r) => r.uid === t2.uid)!.custom_text).toBe("newB");
      } finally {
        shopA.close();
        a.chClient.close();
        b.chClient.close();
      }
    } finally {
      srv77.stop();
    }
  });

  test("94) Phase 78: Mode 2 CBulaComponent tile-ownership timeout victory, Mode 10 CSurvivalComponent respawn/deaths/timeout kill-lead victory, cross-service Market SC 281/282 sync, CS 338 notice type separation & CS 295 intro burst limit", async () => {
    const srv78 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        economy: {
          starterLucci: 20_000,
          marketTaxBps: 500, // 5%
          guildCreateFee: 500,
        },
        rateLimits: {
          socialWindowMs: 60_000,
          maxMemosPerWindow: 2,
        },
      }),
    );
    const drain = async (c: TestClient) => {
      for (let i = 0; i < 40; i++) {
        try { await c.nextPacket(15); } catch { break; }
      }
    };
    const pingSync = async (c: TestClient, tag: number) => {
      const p = PacketWriter.withOpcode(13, 2); p.u32(tag);
      c.send(p);
      await c.waitOpcode(18);
    };
    const openShop = async (nick: string, authKey: number): Promise<TestClient> => {
      const sc = await TestClient.open(srv78.ports.shopTcp);
      const s37 = PacketWriter.withOpcode(37, 2);
      s37.u8(1); s37.u8(1); s37.str(nick); s37.u32(authKey); s37.u8(0);
      s37.u32(srv78.world.itemCatalogStream.streamHash);
      sc.send(s37);
      await sc.waitOpcode(196);
      await drain(sc);
      return sc;
    };
    const parseSurvivalSc151 = (r: PacketReader) => {
      const winTeam = r.u8();
      r.u8();
      const isDraw = r.u8() !== 0;
      r.u8();
      r.u8();
      const slots: Array<{ kind: number; teamId?: number; isWinner?: boolean; kills?: number; survivalA?: number; survivalB?: number }> = [];
      for (let i = 0; i < 8; i++) {
        const kind = r.u8();
        if (kind === 1) {
          r.u32(); // authKey
          const teamId = r.u8();
          const isWinner = r.u8() !== 0;
          r.u8(); // rank
          const kills = r.u8();
          r.u32(); r.u8(); r.u32(); // exp, leveledUp, lucci
          r.u16(); r.u16(); r.u16(); r.u8(); // gainedExp, bonusExp, gainedLucci, bonusFlags
          r.u8(); r.u16(); r.u16(); r.u32(); // emblem
          r.u8(); // guildBonus
          const survivalA = !isDraw ? r.u8() : undefined;
          const survivalB = !isDraw ? r.u8() : undefined;
          slots.push({ kind, teamId, isWinner, kills, survivalA, survivalB });
        } else {
          slots.push({ kind });
        }
      }
      return { winTeam, isDraw, slots };
    };
    try {
      // (1) Mode 2 (CBulaComponent) tile ownership tracking (paint + overwrite capture), tie->draw, lead->win, cap & cleanup
      const a = await loginAndEnterChannel(srv78, "p78_a", "pass1234", 1);
      const b = await loginAndEnterChannel(srv78, "p78_b", "pass1234", 1);
      try {
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("P78Bula"); cr.str(""); cr.u8(2); cr.u8(1); cr.u8(0); // gameMode=2 CBulaComponent
        a.chClient.send(cr);
        const r82 = (await a.chClient.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16();
        const rkey = r82.u32();
        const jn = PacketWriter.withOpcode(76, 2);
        jn.u16(rid); jn.u32(rkey); jn.u8(0); jn.u8(1); jn.u8(0);
        b.chClient.send(jn);
        expect((await b.chClient.waitOpcode(83)).reader.u8()).toBe(0);

        const room = srv78.world.getRoom(1, rid)!;
        expect(room.gameMode).toBe(2);
        expect(room.slots[0]!.teamId).toBe(0);
        expect(room.slots[1]!.teamId).toBe(1);

        // Start Round 1
        const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(0); rdy.u8(1);
        b.chClient.send(rdy);
        await a.chClient.waitOpcode(105);
        a.chClient.send(PacketWriter.withOpcode(93, 2));
        await a.chClient.waitOpcode(115);
        await b.chClient.waitOpcode(115);
        await drain(a.chClient);
        await drain(b.chClient);

        // Team 0 paints 3 tiles via CS 139: (1,1), (2,1), (3,1)
        const p139 = PacketWriter.withOpcode(139, 2);
        p139.u8(0); p139.u8(3);
        p139.u8(1); p139.u8(1);
        p139.u8(2); p139.u8(1);
        p139.u8(3); p139.u8(1);
        a.chClient.send(p139);
        await a.chClient.waitOpcode(181);
        await b.chClient.waitOpcode(181);
        expect(room.bulaTiles.size).toBe(3);

        // Team 1 captures 2 tiles via CS 140 (wire order y, x): (y=1,x=2) [overwrites Team 0!] and (y=4,x=4) -> tied 2 vs 2!
        const p140 = PacketWriter.withOpcode(140, 2);
        p140.u8(1); p140.u8(2);
        p140.u8(1); p140.u8(2);
        p140.u8(4); p140.u8(4);
        p140.u8(0);
        b.chClient.send(p140);
        await a.chClient.waitOpcode(182);
        await b.chClient.waitOpcode(182);
        expect(room.bulaTiles.size).toBe(4);
        expect(room.bulaTiles.get((1 << 8) | 2)).toBe(1);

        // Tied 2-2 on timeout -> draw (isDraw=1, wire winTeam=0)
        expect(checkAndSettleMatch(srv78.world, room, { forceSingleSurvivor: true, reason: "timeout" })).toBe(true);
        const r151Tie = (await a.chClient.waitOpcode(151)).reader;
        expect(r151Tie.u8()).toBe(0);
        r151Tie.u8();
        expect(r151Tie.u8()).toBe(1);

        // Both ack CS 146 -> return to prepare room clears bulaTiles
        a.chClient.send(PacketWriter.withOpcode(146, 2));
        b.chClient.send(PacketWriter.withOpcode(146, 2));
        await a.chClient.waitOpcode(156);
        await b.chClient.waitOpcode(156);
        expect(room.bulaTiles.size).toBe(0);
        await drain(a.chClient);
        await drain(b.chClient);

        // Start Round 2: Team 1 strictly leads 3 vs 1 -> Team 1 wins on timeout!
        const rdy2 = PacketWriter.withOpcode(85, 2); rdy2.u8(0); rdy2.u8(1);
        b.chClient.send(rdy2);
        await a.chClient.waitOpcode(105);
        a.chClient.send(PacketWriter.withOpcode(93, 2));
        await a.chClient.waitOpcode(115);
        await b.chClient.waitOpcode(115);
        await drain(a.chClient);
        await drain(b.chClient);

        const aPaint = PacketWriter.withOpcode(139, 2);
        aPaint.u8(0); aPaint.u8(1); aPaint.u8(0); aPaint.u8(0);
        a.chClient.send(aPaint);
        await a.chClient.waitOpcode(181);
        await b.chClient.waitOpcode(181);

        const bPaint = PacketWriter.withOpcode(139, 2);
        bPaint.u8(1); bPaint.u8(3);
        bPaint.u8(5); bPaint.u8(5);
        bPaint.u8(6); bPaint.u8(5);
        bPaint.u8(7); bPaint.u8(5);
        b.chClient.send(bPaint);
        await a.chClient.waitOpcode(181);
        await b.chClient.waitOpcode(181);

        // Verify 1024-tile cap allows overwriting existing tile while ignoring 1025th new tile
        for (let k = 0; k < 1030; k++) {
          if (room.bulaTiles.size >= 1024) break;
          if (!room.bulaTiles.has(0x8000 + k)) room.bulaTiles.set(0x8000 + k, 9); // inactive team 9 ignored on tally!
        }
        expect(room.bulaTiles.size).toBe(1024);
        const capTest = PacketWriter.withOpcode(139, 2);
        capTest.u8(0); capTest.u8(2);
        capTest.u8(99); capTest.u8(99); // new -> rejected by 1024 cap
        capTest.u8(0); capTest.u8(0);   // existing -> allowed
        a.chClient.send(capTest);
        await b.chClient.waitOpcode(181);
        expect(room.bulaTiles.size).toBe(1024);
        expect(room.bulaTiles.has((99 << 8) | 99)).toBe(false);

        expect(checkAndSettleMatch(srv78.world, room, { forceSingleSurvivor: true, reason: "timeout" })).toBe(true);
        const r151Win = (await a.chClient.waitOpcode(151)).reader;
        expect(r151Win.u8()).toBe(1); // Team 1 wins! (inactive team 9's tiles ignored)
        r151Win.u8();
        expect(r151Win.u8()).toBe(0); // NOT a draw
      } finally {
        a.chClient.close();
        b.chClient.close();
      }

      // (2) Mode 10 (CSurvivalComponent): non-host respawn (CS 145 -> SC 155 death counter), SC 151 survivalB & timeout kill-lead victory
      const s0 = await loginAndEnterChannel(srv78, "p78_s0", "pass1234", 1);
      const s1 = await loginAndEnterChannel(srv78, "p78_s1", "pass1234", 1);
      const s2 = await loginAndEnterChannel(srv78, "p78_s2", "pass1234", 1);
      try {
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("P78Surv"); cr.str(""); cr.u8(10); cr.u8(1); cr.u8(0); // gameMode=10 CSurvivalComponent
        s0.chClient.send(cr);
        const r82 = (await s0.chClient.waitOpcode(82)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16();
        const rkey = r82.u32();
        for (const g of [s1, s2]) {
          const jn = PacketWriter.withOpcode(76, 2);
          jn.u16(rid); jn.u32(rkey); jn.u8(0); jn.u8(1); jn.u8(0);
          g.chClient.send(jn);
          expect((await g.chClient.waitOpcode(83)).reader.u8()).toBe(0);
        }
        // Put s2 on Team 1 as well so killing s1 leaves Team 1 alive during respawn
        const tm = PacketWriter.withOpcode(87, 2); tm.u8(0x01);
        s2.chClient.send(tm);
        await s0.chClient.waitOpcode(107);
        for (const g of [s1, s2]) {
          const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(0); rdy.u8(1);
          g.chClient.send(rdy);
        }
        await pingSync(s2.chClient, 10);
        s0.chClient.send(PacketWriter.withOpcode(93, 2));
        await s0.chClient.waitOpcode(115);
        await s1.chClient.waitOpcode(115);
        await s2.chClient.waitOpcode(115);
        await drain(s0.chClient); await drain(s1.chClient); await drain(s2.chClient);

        const sRoom = srv78.world.getRoom(1, rid)!;
        expect(sRoom.gameMode).toBe(10);
        sRoom.matchStarted = true;

        // Kill s1 (slot 1) by s0 (slot 0) TWICE; non-host s1 self-respawns via CS 145 each time
        for (let d = 1; d <= 2; d++) {
          const die = PacketWriter.withOpcode(113, 2);
          die.u8((0x04 << 4) | 1); die.u16(100); die.u16(100); die.u8(0); die.u8(0);
          s1.chClient.send(die);
          await s0.chClient.waitOpcode(147);
          expect(sRoom.slots[1]!.alive).toBe(false);
          expect(sRoom.slots[1]!.deaths).toBe(d);

          const resp = PacketWriter.withOpcode(145, 2); resp.u8(1);
          s1.chClient.send(resp);
          const p155 = (await s0.chClient.waitOpcode(155)).reader;
          expect([p155.u8(), p155.u8(), p155.u8(), p155.u8(), p155.u8()]).toEqual([0xff, 1, 0, 0, d]);
          expect(sRoom.slots[1]!.alive).toBe(true);
        }

        // Timeout with all 3 alive: Team 0 (2 kills) strictly beats Team 1 (0 kills)
        expect(checkAndSettleMatch(srv78.world, sRoom, { forceSingleSurvivor: true, reason: "timeout" })).toBe(true);
        const res10 = parseSurvivalSc151((await s0.chClient.waitOpcode(151)).reader);
        expect(res10.isDraw).toBe(false);
        expect(res10.winTeam).toBe(0);
        expect(res10.slots[0]!.survivalA).toBe(2);
        expect(res10.slots[0]!.survivalB).toBe(0);
        expect(res10.slots[1]!.survivalA).toBe(0);
        expect(res10.slots[1]!.survivalB).toBe(2);

        // Return to prepare room clears sl.deaths
        for (const c of [s0, s1, s2]) c.chClient.send(PacketWriter.withOpcode(146, 2));
        await s0.chClient.waitOpcode(156);
        expect(sRoom.slots[1]!.deaths).toBe(0);

        // Round 2: tied kills (1-1) on timeout -> draw
        await drain(s0.chClient); await drain(s1.chClient); await drain(s2.chClient);
        for (const g of [s1, s2]) {
          const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(0); rdy.u8(1);
          g.chClient.send(rdy);
        }
        await pingSync(s2.chClient, 11);
        s0.chClient.send(PacketWriter.withOpcode(93, 2));
        await s0.chClient.waitOpcode(115);
        await drain(s0.chClient);
        sRoom.slots[0]!.kills = 1;
        sRoom.slots[2]!.kills = 1;
        expect(checkAndSettleMatch(srv78.world, sRoom, { forceSingleSurvivor: true, reason: "timeout" })).toBe(true);
        const tie10 = parseSurvivalSc151((await s0.chClient.waitOpcode(151)).reader);
        expect(tie10.isDraw).toBe(true);
        expect(tie10.winTeam).toBe(0);
      } finally {
        s0.chClient.close();
        s1.chClient.close();
        s2.chClient.close();
      }

      // (3) Cross-service Market SC 281/282 sync + CS 338 notice type separation + CS 295 intro burst limit
      const seller = await loginAndEnterChannel(srv78, "p78_sel", "pass1234", 1);
      const buyer = await loginAndEnterChannel(srv78, "p78_buy", "pass1234", 1);
      const shopS = await openShop("p78_sel", seller.authKey);
      const shopB = await openShop("p78_buy", buyer.authKey);
      try {
        const chS = srv78.db.getCharacterByNickname("p78_sel")!;
        const chB = srv78.db.getCharacterByNickname("p78_buy")!;
        const item = srv78.db.addInventoryItem(chS.id, 2001, 1, Date.now() + 86_400_000);

        // Seller lists item via channel
        const ls = PacketWriter.withOpcode(329, 2); ls.u32(item.uid); ls.u32(1000);
        seller.chClient.send(ls);
        expect((await seller.chClient.waitOpcode(284)).reader.u16()).toBe(0);
        const listings = srv78.db.searchMarket("", [2001], 0, 10, 0);
        expect(listings.length).toBe(1);
        const listingId = listings[0]!.id;

        // Buyer buys via channel -> buyer's open shopB gets live SC 281(19_000); seller's shopS gets SC 290 + SC 282(950)
        const buy = PacketWriter.withOpcode(333, 2); buy.u32(listingId);
        buyer.chClient.send(buy);
        expect((await buyer.chClient.waitOpcode(288)).reader.u16()).toBe(0);
        expect((await shopB.waitOpcode(281)).reader.u32()).toBe(19_000);
        await shopS.waitOpcode(290);
        expect((await shopS.waitOpcode(282)).reader.u32()).toBe(950);

        // Seller claims proceeds via channel -> seller's open shopS gets live SC 281(20_950) + SC 282(0)
        const cl = PacketWriter.withOpcode(332, 2); cl.u8(0); cl.u32(950);
        seller.chClient.send(cl);
        expect((await seller.chClient.waitOpcode(287)).reader.u16()).toBe(0);
        expect((await shopS.waitOpcode(281)).reader.u32()).toBe(20_950);
        expect((await shopS.waitOpcode(282)).reader.u32()).toBe(0);
        expect(srv78.db.getCharacterById(chS.id)!.lucci).toBe(20_950);
        expect(srv78.db.getCharacterById(chB.id)!.lucci).toBe(19_000);

        // CS 338 notice type separation: action=4 (edit) and action=3 (delete) reject regular BBS post (is_notice=0)
        const gc = PacketWriter.withOpcode(342, 2);
        gc.str("p78_sel"); gc.str("P78Guild"); gc.str("intro"); gc.str("notice"); gc.str("TW");
        seller.chClient.send(gc);
        expect((await seller.chClient.waitOpcode(296)).reader.u8()).toBe(1);
        const gId = srv78.db.getCharacterById(chS.id)!.guild_id;
        const bbsId = srv78.db.addGuildPost(gId, false, "p78_sel", "", "regular bbs", 200, chS.id)!;
        const noticeId = srv78.db.addGuildPost(gId, true, "p78_sel", "OrigT", "OrigB", 200, chS.id)!;

        const badEdit = PacketWriter.withOpcode(338, 2);
        badEdit.u8(4); badEdit.u32(gId); badEdit.u32(bbsId); badEdit.str("HackedT"); badEdit.str("HackedB");
        seller.chClient.send(badEdit);
        const rBadEdit = (await seller.chClient.waitOpcode(309)).reader;
        expect([rBadEdit.u8(), rBadEdit.u8()]).toEqual([4, 0]);
        expect(srv78.db.getGuildPostById(gId, bbsId)!.body).toBe("regular bbs");

        const badDel = PacketWriter.withOpcode(338, 2);
        badDel.u8(3); badDel.u32(gId); badDel.u32(bbsId);
        seller.chClient.send(badDel);
        const rBadDel = (await seller.chClient.waitOpcode(309)).reader;
        expect([rBadDel.u8(), rBadDel.u8()]).toEqual([3, 0]);
        expect(srv78.db.getGuildPostById(gId, bbsId)).not.toBeNull();

        // Legitimate notice edit & delete succeed
        const okEdit = PacketWriter.withOpcode(338, 2);
        okEdit.u8(4); okEdit.u32(gId); okEdit.u32(noticeId); okEdit.str("NewT"); okEdit.str("NewB");
        seller.chClient.send(okEdit);
        const rOkEdit = (await seller.chClient.waitOpcode(309)).reader;
        expect([rOkEdit.u8(), rOkEdit.u8()]).toEqual([4, 1]);
        expect(srv78.db.getGuildPostById(gId, noticeId)!.title).toBe("NewT");

        const okDel = PacketWriter.withOpcode(338, 2);
        okDel.u8(3); okDel.u32(gId); okDel.u32(noticeId);
        seller.chClient.send(okDel);
        const rOkDel = (await seller.chClient.waitOpcode(309)).reader;
        expect([rOkDel.u8(), rOkDel.u8()]).toEqual([3, 1]);
        expect(srv78.db.getGuildPostById(gId, noticeId)).toBeNull();

        // CS 295 handleUpdateIntro obeys allowMemoBurst (maxMemosPerWindow=2 on buyer account)
        for (let i = 1; i <= 3; i++) {
          const ui = PacketWriter.withOpcode(295, 2);
          ui.u8(0); ui.str(`bio-${i}`);
          buyer.chClient.send(ui);
        }
        await pingSync(buyer.chClient, 12);
        expect(srv78.db.getCharacterById(chB.id)!.intro).toBe("bio-2");
      } finally {
        shopS.close();
        shopB.close();
        seller.chClient.close();
        buyer.chClient.close();
      }
    } finally {
      srv78.stop();
    }
  });

  test("95) Phase 79: Prepare-room AI teamId/lobby sync/AFK timer reset/exchange slot lock/practice AI ready/self-delegate guard, guild pending-invite cleanup & CS 357 reason clamp, and dead-player ghost action guards", async () => {
    const srv79 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        economy: {
          starterLucci: 10_000,
          guildCreateFee: 0,
        },
        rateLimits: {
          socialWindowMs: 60_000,
          maxInvitesPerWindow: 20,
        },
      }),
    );
    const hasOpcode = async (c: TestClient, op: number, ms = 40): Promise<boolean> =>
      c.waitOpcode(op, ms).then(() => true, () => false);
    const drainOps = async (c: TestClient) => {
      while (await c.nextPacket(15).then(() => true, () => false)) {
        // drain
      }
    };
    const pingSync = async (c: TestClient, seq: number) => {
      const p = PacketWriter.withOpcode(13, 2);
      p.u32(seq);
      c.send(p);
      await c.waitOpcode(18, 1000);
    };

    try {
      // --- Part A: Prepare-room CS 89 / CS 90 / CS 94 & AFK host timer ---
      const host = await loginAndEnterChannel(srv79, "p79_host", "pw1234");
      const guest = await loginAndEnterChannel(srv79, "p79_guest", "pw1234");
      const watcher = await loginAndEnterChannel(srv79, "p79_watch", "pw1234");
      const { character: p2Char } = await srv79.db.createAccount("p79_h2p", "pw1234", "p79_h2p", 0);
      try {
        await drainOps(watcher.chClient);
        // Host creates Mode 2 (CBulaComponent) battle room
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("p79room"); cr.str(""); cr.u8(2); cr.u8(1); cr.u8(0);
        host.chClient.send(cr);
        const sc82 = await host.chClient.waitOpcode(82, 1000);
        expect(sc82.reader.u8()).toBe(0);
        const rid = sc82.reader.u16();
        const rkey = sc82.reader.u32();
        await watcher.chClient.waitOpcode(85, 1000); // SC 85 room create/update in lobby
        await drainOps(watcher.chClient);

        // Guest joins and readies up so allReadySinceMs arms
        const jr = PacketWriter.withOpcode(76, 2);
        jr.u16(rid); jr.u32(rkey); jr.u8(0); jr.u8(1); jr.u8(0);
        guest.chClient.send(jr);
        expect((await guest.chClient.waitOpcode(83, 1000)).reader.u8()).toBe(0);
        await host.chClient.waitOpcode(103, 1000);
        await drainOps(watcher.chClient);

        const rdy = PacketWriter.withOpcode(85, 2);
        rdy.u8((0 << 4) | 1);
        guest.chClient.send(rdy);
        await host.chClient.waitOpcode(105, 1000);
        const rm = srv79.world.getRoom(1, rid)!;
        expect(rm.allReadySinceMs).toBeDefined();

        // (A1) Self-delegation (CS 94 to own host nick) is a no-op and must NOT reset allReadySinceMs or emit SC 136
        const staleTs = Date.now() - 25_000;
        rm.allReadySinceMs = staleTs;
        rm.hostWarnedAtMs = staleTs + 20_000;
        const selfDel = PacketWriter.withOpcode(94, 2);
        selfDel.str("p79_host");
        host.chClient.send(selfDel);
        await pingSync(host.chClient, 1);
        expect(rm.hostSlot).toBe(0);
        expect(rm.allReadySinceMs).toBe(staleTs);
        expect(rm.hostWarnedAtMs).toBe(staleTs + 20_000);
        expect(await hasOpcode(guest.chClient, 136, 30)).toBe(false);

        // (A2) CS 89 AI add clamps teamId (& 0x07), broadcasts SC 85 to lobby watcher, and refreshes allReadySinceMs
        await drainOps(watcher.chClient);
        const aiAdd = PacketWriter.withOpcode(89, 2);
        aiAdd.u8(0); // hostSlot
        aiAdd.u8(2); // targetSlot
        aiAdd.u8(1); // char/level
        aiAdd.u8(0x2b); // diff=2, raw low nibble=11 (0x0b) -> clamped to 3 (0x0b & 0x07)
        host.chClient.send(aiAdd);
        await host.chClient.waitOpcode(106, 1000);
        await watcher.chClient.waitOpcode(85, 1000);
        expect(rm.slots[2]!.state).toBe("ai");
        expect(rm.slots[2]!.teamId).toBe(3);
        expect(rm.slots[2]!.ready).toBe(true);
        expect(rm.allReadySinceMs!).toBeGreaterThan(staleTs);
        expect(rm.hostWarnedAtMs).toBeUndefined();

        // Remove AI before further tests
        const aiDel = PacketWriter.withOpcode(89, 2);
        aiDel.u8(0); aiDel.u8(2); aiDel.u8(0xff); aiDel.u8(0);
        host.chClient.send(aiDel);
        await host.chClient.waitOpcode(106, 1000);

        // (A3) CS 90 slot close resets AFK timer for active host
        rm.allReadySinceMs = staleTs;
        const close3 = PacketWriter.withOpcode(90, 2);
        close3.u8((3 << 4) | 1);
        host.chClient.send(close3);
        await host.chClient.waitOpcode(109, 1000);
        expect(rm.slots[3]!.state).toBe("closed");
        expect(rm.allReadySinceMs!).toBeGreaterThan(staleTs);

        // (A4) CS 90 in practice mode sets re-opened AI slot ready = true
        rm.kind = "practice";
        const open3 = PacketWriter.withOpcode(90, 2);
        open3.u8((3 << 4) | 0);
        host.chClient.send(open3);
        await host.chClient.waitOpcode(109, 1000);
        expect(rm.slots[3]!.state).toBe("ai");
        expect(rm.slots[3]!.ready).toBe(true);

        // (A5) CS 90 in exchange room is rejected (cannot lock seat)
        rm.kind = "exchange";
        rm.slots[3]!.state = "open";
        const lockEx = PacketWriter.withOpcode(90, 2);
        lockEx.u8((3 << 4) | 1);
        host.chClient.send(lockEx);
        await pingSync(host.chClient, 2);
        expect(rm.slots[3]!.state).toBe("open");
        rm.kind = "battle";

        // (A6) Delegating to host's own 2P sibling slot keeps AFK timer armed with a fresh timestamp
        const hostSess = rm.slots[0]!.session!;
        rm.slots[4]!.state = "player";
        rm.slots[4]!.session = hostSess;
        rm.slots[4]!.charId = p2Char.id;
        rm.slots[4]!.teamId = 0;
        rm.slots[4]!.ready = false;
        rm.allReadySinceMs = staleTs;
        const del2p = PacketWriter.withOpcode(94, 2);
        del2p.str("p79_h2p");
        host.chClient.send(del2p);
        await host.chClient.waitOpcode(136, 1000);
        expect(rm.hostSlot).toBe(4);
        expect(rm.allReadySinceMs).toBeDefined();
        expect(rm.allReadySinceMs!).toBeGreaterThan(staleTs);
        // Restore host to slot 0 & clear synthetic 2P slot 4
        const delBack = PacketWriter.withOpcode(94, 2);
        delBack.str("p79_host");
        host.chClient.send(delBack);
        await host.chClient.waitOpcode(136, 1000);
        rm.slots[4]!.state = "open";
        rm.slots[4]!.session = null;
        rm.slots[4]!.charId = 0;
        rm.slots[4]!.ready = false;

        // --- Part B: Dead-player ghost action guards in Mode 2 match ---
        // Watcher joins slot 2 on team 1 alongside guest (slot 1, team 1) vs host (slot 0, team 0)
        const jrW = PacketWriter.withOpcode(76, 2);
        jrW.u16(rid); jrW.u32(rkey); jrW.u8(0); jrW.u8(1); jrW.u8(0);
        watcher.chClient.send(jrW);
        await watcher.chClient.waitOpcode(83, 1000);
        await host.chClient.waitOpcode(103, 1000);
        const tmH = PacketWriter.withOpcode(87, 2); tmH.u8((0 << 4) | 0); host.chClient.send(tmH);
        const tmG = PacketWriter.withOpcode(87, 2); tmG.u8((0 << 4) | 1); guest.chClient.send(tmG);
        const tmW = PacketWriter.withOpcode(87, 2); tmW.u8((0 << 4) | 1); watcher.chClient.send(tmW);
        const rdyW = PacketWriter.withOpcode(85, 2); rdyW.u8((0 << 4) | 1); watcher.chClient.send(rdyW);
        await pingSync(watcher.chClient, 3);
        await pingSync(guest.chClient, 4);

        const st = PacketWriter.withOpcode(93, 2);
        host.chClient.send(st);
        await host.chClient.waitOpcode(115, 1000);
        await guest.chClient.waitOpcode(115, 1000);
        await watcher.chClient.waitOpcode(115, 1000);
        expect(rm.isPlaying).toBe(true);
        expect(rm.slots[0]!.teamId).toBe(0);
        expect(rm.slots[1]!.teamId).toBe(1);
        expect(rm.slots[2]!.teamId).toBe(1);

        // Eliminate guest (slot 1) -> match continues because watcher (slot 2) is still alive on team 1
        const killG = PacketWriter.withOpcode(113, 2);
        killG.u8((0x04 << 4) | 1);
        killG.u16(100); killG.u16(100); killG.u8(0); killG.u8(0);
        host.chClient.send(killG);
        await host.chClient.waitOpcode(147, 1000);
        expect(rm.slots[1]!.alive).toBe(false);
        expect(rm.slots[2]!.alive).toBe(true);
        expect(rm.matchSettled).toBe(false);
        await drainOps(host.chClient);
        await drainOps(guest.chClient);
        await drainOps(watcher.chClient);

        // Dead guest ghost actions must ALL be dropped silently (no broadcast, no bulaTiles mutation)
        const gPush = PacketWriter.withOpcode(110, 2);
        gPush.u8(1); gPush.u8(1); gPush.u8(2); gPush.u8(1); gPush.u8(1); gPush.u8(1);
        guest.chClient.send(gPush);
        const gPick = PacketWriter.withOpcode(111, 2);
        gPick.u8(1); gPick.u8(2); gPick.u8(3); gPick.u8(1); gPick.u8(1);
        guest.chClient.send(gPick);
        const gKick = PacketWriter.withOpcode(108, 2);
        gKick.u8(0x11); gKick.u16(1); gKick.u8(1); gKick.u8(1); gKick.u8(3); gKick.u8(1);
        guest.chClient.send(gKick);
        const gDart = PacketWriter.withOpcode(124, 2);
        gDart.u8(2); gDart.u8(2); gDart.u8(0x11);
        guest.chClient.send(gDart);
        const gPaint = PacketWriter.withOpcode(139, 2);
        gPaint.u8(1); gPaint.u8(1); gPaint.u8(4); gPaint.u8(5);
        guest.chClient.send(gPaint);
        const gCap = PacketWriter.withOpcode(140, 2);
        gCap.u8(1); gCap.u8(1); gCap.u8(6); gCap.u8(7); gCap.u8(0);
        guest.chClient.send(gCap);
        await pingSync(guest.chClient, 5);
        expect(rm.bulaTiles.size).toBe(0);
        expect(await host.chClient.nextPacket(30).then((pkt) => pkt.opcode, () => null)).toBeNull();

        // Alive watcher (slot 2) actions ALL succeed normally
        const wPush = PacketWriter.withOpcode(110, 2);
        wPush.u8(1); wPush.u8(1); wPush.u8(2); wPush.u8(1); wPush.u8(1); wPush.u8(2);
        watcher.chClient.send(wPush);
        await host.chClient.waitOpcode(143, 1000);
        const wPick = PacketWriter.withOpcode(111, 2);
        wPick.u8(2); wPick.u8(2); wPick.u8(3); wPick.u8(1); wPick.u8(1);
        watcher.chClient.send(wPick);
        await host.chClient.waitOpcode(144, 1000);
        const wKick = PacketWriter.withOpcode(108, 2);
        wKick.u8(0x12); wKick.u16(1); wKick.u8(1); wKick.u8(1); wKick.u8(3); wKick.u8(1);
        watcher.chClient.send(wKick);
        await host.chClient.waitOpcode(142, 1000);
        const wDart = PacketWriter.withOpcode(124, 2);
        wDart.u8(2); wDart.u8(2); wDart.u8(0x12);
        watcher.chClient.send(wDart);
        await host.chClient.waitOpcode(149, 1000);
        const wPaint = PacketWriter.withOpcode(139, 2);
        wPaint.u8(2); wPaint.u8(1); wPaint.u8(4); wPaint.u8(5);
        watcher.chClient.send(wPaint);
        await host.chClient.waitOpcode(181, 1000);
        const wCap = PacketWriter.withOpcode(140, 2);
        wCap.u8(2); wCap.u8(1); wCap.u8(6); wCap.u8(7); wCap.u8(0);
        watcher.chClient.send(wCap);
        await host.chClient.waitOpcode(182, 1000);
        expect(rm.bulaTiles.size).toBe(2);
      } finally {
        host.chClient.close();
        guest.chClient.close();
        watcher.chClient.close();
      }

      // --- Part C: Guild pending-invite lifecycle cleanup & CS 357 reason normalization ---
      const master = await loginAndEnterChannel(srv79, "p79_gm", "pw1234");
      const officer = await loginAndEnterChannel(srv79, "p79_off", "pw1234");
      const target = await loginAndEnterChannel(srv79, "p79_tgt", "pw1234");
      try {
        const chGm = srv79.db.getCharacterByNickname("p79_gm")!;
        const chOff = srv79.db.getCharacterByNickname("p79_off")!;
        const chTgt = srv79.db.getCharacterByNickname("p79_tgt")!;
        const g1 = srv79.db.createGuild(chGm.id, "P79Guild", "intro", "notice", "TW")!;
        const seatOfficer = () => {
          srv79.db.addGuildRequest(g1.id, chOff.id);
          srv79.db.approveGuildRequest(g1.id, "p79_off");
          srv79.db.setGuildMemberGrade(g1.id, "p79_off", 2);
          srv79.world.syncCharacterCache(chOff.id);
        };
        seatOfficer();
        srv79.world.syncCharacterCache(chGm.id);
        const tgtSess = srv79.world.findOnlineOnService(chTgt.id, "channel")!;

        const sendInvite = async (from: TestClient, fromNick: string) => {
          const inv = PacketWriter.withOpcode(354, 2);
          inv.str(fromNick); inv.str("p79_tgt");
          from.send(inv);
          await target.chClient.waitOpcode(311, 1000);
          expect(tgtSess.pendingGuildInvite?.guildId).toBe(g1.id);
        };

        // (C1) Demoting officer below grade 2 clears pending invite they sent
        await sendInvite(officer.chClient, "p79_off");
        const dem = PacketWriter.withOpcode(339, 2);
        dem.u8(2); dem.u32(g1.id); dem.str("p79_off"); dem.u16(0); // clientGrade 0 = member (dbGrade 4)
        master.chClient.send(dem);
        const demAck = await master.chClient.waitOpcode(300, 1000);
        expect(demAck.reader.u8()).toBe(1);
        expect(tgtSess.pendingGuildInvite).toBeNull();

        // (C2) Kicking officer clears pending invite they sent
        srv79.db.setGuildMemberGrade(g1.id, "p79_off", 2);
        srv79.world.syncCharacterCache(chOff.id);
        await sendInvite(officer.chClient, "p79_off");
        const kick = PacketWriter.withOpcode(339, 2);
        kick.u8(3); kick.u32(g1.id); kick.str("p79_off");
        master.chClient.send(kick);
        const kickAck = await master.chClient.waitOpcode(300, 1000);
        expect(kickAck.reader.u8()).toBe(1);
        await officer.chClient.waitOpcode(316, 1000);
        expect(tgtSess.pendingGuildInvite).toBeNull();

        // (C3) Officer quitting clears pending invite they sent
        seatOfficer();
        await sendInvite(officer.chClient, "p79_off");
        const quitOff = PacketWriter.withOpcode(341, 2);
        quitOff.str("p79_off"); quitOff.u32(g1.id);
        officer.chClient.send(quitOff);
        await officer.chClient.waitOpcode(299, 1000);
        expect(tgtSess.pendingGuildInvite).toBeNull();

        // (C4) CS 357 decline with invalid reason=99 clamps to 1 (RefuseGuildInvite)
        await sendInvite(master.chClient, "p79_gm");
        const dec = PacketWriter.withOpcode(357, 2);
        dec.u8(99); dec.str("spoofed"); dec.str("spoofed_inviter");
        target.chClient.send(dec);
        const sc315 = await master.chClient.waitOpcode(315, 1000);
        expect(sc315.reader.u8()).toBe(1);
        expect(sc315.reader.str()).toBe("p79_tgt");
        expect(tgtSess.pendingGuildInvite).toBeNull();

        // (C5) Disbanding guild clears all dangling pending invites for that guild
        await sendInvite(master.chClient, "p79_gm");
        const disband = PacketWriter.withOpcode(341, 2);
        disband.str("p79_gm"); disband.u32(g1.id);
        master.chClient.send(disband);
        await master.chClient.waitOpcode(299, 1000);
        expect(tgtSess.pendingGuildInvite).toBeNull();
      } finally {
        master.chClient.close();
        officer.chClient.close();
        target.chClient.close();
      }
    } finally {
      srv79.stop();
    }
  });

  test("96) Phase 80: Host-only CS 114/127/155, Mode 14 CS 128/138 score anti-inflation, CS 145 alive bubble-escape block, dead-player ghost guards (CS 116/121/122/126/129/135/138/143/147/159), CS 70 kind/mid-match AskExBusy guard & duplicate CS 100 confirm dedup", async () => {
    const srv80 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        economy: { starterLucci: 5_000 },
        rateLimits: { socialWindowMs: 60_000, maxInvitesPerWindow: 20 },
      }),
    );
    const drainOps = async (c: TestClient) => {
      while (await c.nextPacket(15).then(() => true, () => false)) {
        // drain
      }
    };
    const pingSync = async (c: TestClient, seq: number) => {
      const p = PacketWriter.withOpcode(13, 2);
      p.u32(seq);
      c.send(p);
      await c.waitOpcode(18, 1000);
    };
    try {
      // --- Part A + B: Mode 14 battle anti-cheat & CS 70 direct-invite mid-match guards ---
      const h = await loginAndEnterChannel(srv80, "p80_h", "pw1234", 1);
      const g1 = await loginAndEnterChannel(srv80, "p80_g1", "pw1234", 1);
      const g2 = await loginAndEnterChannel(srv80, "p80_g2", "pw1234", 1);
      const idle = await loginAndEnterChannel(srv80, "p80_idle", "pw1234", 1);
      try {
        const cr = PacketWriter.withOpcode(75, 2);
        cr.str("p80mode14"); cr.str(""); cr.u8(14); cr.u8(1); cr.u8(0);
        h.chClient.send(cr);
        const r82 = (await h.chClient.waitOpcode(82, 1000)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16();
        const rkey = r82.u32();

        for (const g of [g1, g2]) {
          const jr = PacketWriter.withOpcode(76, 2);
          jr.u16(rid); jr.u32(rkey); jr.u8(0); jr.u8(1); jr.u8(0);
          g.chClient.send(jr);
          expect((await g.chClient.waitOpcode(83, 1000)).reader.u8()).toBe(0);
          await h.chClient.waitOpcode(103, 1000);
        }
        const tmH = PacketWriter.withOpcode(87, 2); tmH.u8(0x00); h.chClient.send(tmH);
        const tm1 = PacketWriter.withOpcode(87, 2); tm1.u8(0x01); g1.chClient.send(tm1);
        const tm2 = PacketWriter.withOpcode(87, 2); tm2.u8(0x01); g2.chClient.send(tm2);
        for (const g of [g1, g2]) {
          const rdy = PacketWriter.withOpcode(85, 2); rdy.u8(1);
          g.chClient.send(rdy);
        }
        await pingSync(h.chClient, 10);
        await pingSync(g1.chClient, 11);
        await pingSync(g2.chClient, 1);

        h.chClient.send(PacketWriter.withOpcode(93, 2));
        await h.chClient.waitOpcode(115, 1000);
        await g1.chClient.waitOpcode(115, 1000);
        await g2.chClient.waitOpcode(115, 1000);
        for (const c of [h, g1, g2]) c.chClient.send(PacketWriter.withOpcode(130, 2));
        await h.chClient.waitOpcode(137, 1000);
        await g1.chClient.waitOpcode(137, 1000);
        await g2.chClient.waitOpcode(137, 1000);
        await drainOps(h.chClient);
        await drainOps(g1.chClient);
        await drainOps(g2.chClient);
        await drainOps(idle.chClient);

        const rm = srv80.world.getRoom(1, rid)!;
        expect(rm.matchStarted).toBe(true);

        // (A1) Non-host alive trapped player cannot free themselves with CS 145 in single-life OR Survival mode
        rm.slots[1]!.trapped = true;
        const esc14 = PacketWriter.withOpcode(145, 2); esc14.u8(1);
        g1.chClient.send(esc14);
        await pingSync(g1.chClient, 2);
        expect(rm.slots[1]!.trapped).toBe(true);
        expect(await h.chClient.nextPacket(25).then((p) => p.opcode, () => null)).toBeNull();

        rm.gameMode = 10; // Survival
        const esc10 = PacketWriter.withOpcode(145, 2); esc10.u8(1);
        g1.chClient.send(esc10);
        await pingSync(g1.chClient, 3);
        expect(rm.slots[1]!.trapped).toBe(true);
        expect(await h.chClient.nextPacket(25).then((p) => p.opcode, () => null)).toBeNull();
        rm.gameMode = 14;
        rm.slots[1]!.trapped = false;

        // (A2) Non-host CS 114 / CS 127 / CS 155 are strictly rejected (host-only script/NPC authority)
        const nh114 = PacketWriter.withOpcode(114, 2);
        nh114.u16(1); nh114.u16(2); nh114.u16(0);
        g1.chClient.send(nh114);
        const nh127 = PacketWriter.withOpcode(127, 2); nh127.u8(3);
        g1.chClient.send(nh127);
        const nh155 = PacketWriter.withOpcode(155, 2);
        nh155.u16(99); nh155.u8(4); nh155.u8(5); nh155.u8(1);
        g1.chClient.send(nh155);
        await pingSync(g1.chClient, 4);
        expect(await h.chClient.nextPacket(25).then((p) => p.opcode, () => null)).toBeNull();

        // (A3) Non-host CS 138 & CS 128 still relay SC 180 / SC 169, but must NOT inflate Mode 14 score counters
        const nh138 = PacketWriter.withOpcode(138, 2); nh138.u16(901); nh138.u32(1);
        g1.chClient.send(nh138);
        expect((await h.chClient.waitOpcode(180, 1000)).reader.u16()).toBe(901);
        expect(rm.stageClearNpcKills.size).toBe(0);

        const nh128 = PacketWriter.withOpcode(128, 2); nh128.u8(1);
        g1.chClient.send(nh128);
        expect((await h.chClient.waitOpcode(169, 1000)).reader.u8()).toBe(1);
        expect(rm.stageClearWave).toBe(0);

        // (A4) Host CS 114 / 127 / 155 / 138 / 128 all succeed and record Mode 14 counters
        await drainOps(g2.chClient);
        const h114 = PacketWriter.withOpcode(114, 2); h114.u16(7); h114.u16(8); h114.u16(0);
        h.chClient.send(h114);
        await g2.chClient.waitOpcode(154, 1000);
        const h127 = PacketWriter.withOpcode(127, 2); h127.u8(4);
        h.chClient.send(h127);
        await g2.chClient.waitOpcode(160, 1000);
        const h155 = PacketWriter.withOpcode(155, 2); h155.u16(55); h155.u8(2); h155.u8(3); h155.u8(1);
        h.chClient.send(h155);
        await g2.chClient.waitOpcode(270, 1000);
        const h138 = PacketWriter.withOpcode(138, 2); h138.u16(902); h138.u32(1);
        h.chClient.send(h138);
        await g2.chClient.waitOpcode(180, 1000);
        const h128 = PacketWriter.withOpcode(128, 2); h128.u8(1);
        h.chClient.send(h128);
        await g2.chClient.waitOpcode(169, 1000);
        expect([...rm.stageClearNpcKills]).toEqual([902]);
        expect(rm.stageClearWave).toBe(1);

        // (A5) Eliminate g1 (slot 1); all 10 dead-player ghost actions are dropped silently
        const kill1 = PacketWriter.withOpcode(113, 2);
        kill1.u8((0x04 << 4) | 1); kill1.u16(50); kill1.u16(50); kill1.u8(0); kill1.u8(0);
        h.chClient.send(kill1);
        await h.chClient.waitOpcode(147, 1000);
        expect(rm.slots[1]!.alive).toBe(false);
        expect(rm.matchSettled).toBe(false);
        await drainOps(h.chClient);
        await drainOps(g1.chClient);
        await drainOps(g2.chClient);

        const sendBattleBatch = (c: TestClient, slot: number) => {
          const p116 = PacketWriter.withOpcode(116, 2); p116.u16(10); p116.u16(slot); c.send(p116);
          const p121 = PacketWriter.withOpcode(121, 2); p121.u8(1); c.send(p121);
          const p122 = PacketWriter.withOpcode(122, 2); p122.u8(slot); p122.u8(1); p122.u8(2); p122.u8(3); c.send(p122);
          const p126 = PacketWriter.withOpcode(126, 2); p126.u8(4); p126.u8(5); p126.u8(slot); p126.u8(1); c.send(p126);
          const p129 = PacketWriter.withOpcode(129, 2); p129.u8(slot); p129.u8(2); p129.u8(3); c.send(p129);
          const p135 = PacketWriter.withOpcode(135, 2); for (let i = 0; i < 6; i++) p135.u8(i + 1); c.send(p135);
          const p138 = PacketWriter.withOpcode(138, 2); p138.u16(903); p138.u32(7); c.send(p138);
          const p143 = PacketWriter.withOpcode(143, 2); p143.u8(slot); p143.u8(1); p143.u8(2); p143.u8(3); c.send(p143);
          const p147 = PacketWriter.withOpcode(147, 2); p147.u8(4); c.send(p147);
          const p159 = PacketWriter.withOpcode(159, 2); p159.u8(slot); p159.u16(1); p159.u16(2); c.send(p159);
        };
        sendBattleBatch(g1.chClient, 1);
        await pingSync(g1.chClient, 5);
        expect(await h.chClient.nextPacket(30).then((p) => p.opcode, () => null)).toBeNull();

        // Alive g2 (slot 2) sends the exact same 10 packets -> all 10 succeed!
        sendBattleBatch(g2.chClient, 2);
        for (const expectedOp of [152, 148, 184, 184, 157, 174, 180, 183, 186, 279]) {
          await h.chClient.waitOpcode(expectedOp, 1000);
        }
        expect(rm.stageClearNpcKills.has(903)).toBe(false); // g2 is non-host

        // (B) CS 70 direct invite: non-0 kind=3 cannot bypass target AskExBusy, and playing sender gets AskExBusy
        await drainOps(g2.chClient);
        await drainOps(idle.chClient);
        const bypass70 = PacketWriter.withOpcode(70, 2);
        bypass70.u8(3); bypass70.str("p80_g2");
        idle.chClient.send(bypass70);
        const bRes = (await idle.chClient.waitOpcode(76, 1000)).reader;
        expect(bRes.u8()).toBe(8); // AskExBusy
        expect(bRes.str()).toBe("p80_g2");
        expect(await g2.chClient.nextPacket(25).then((p) => p.opcode, () => null)).toBeNull();

        for (const k of [0, 5]) {
          const fromMatch = PacketWriter.withOpcode(70, 2);
          fromMatch.u8(k); fromMatch.str("p80_idle");
          g2.chClient.send(fromMatch);
          const sRes = (await g2.chClient.waitOpcode(76, 1000)).reader;
          expect(sRes.u8()).toBe(8); // AskExBusy
          expect(sRes.str()).toBe("p80_idle");
        }
        expect(await idle.chClient.nextPacket(25).then((p) => p.opcode, () => null)).toBeNull();

        // Decline reply (kind=2) remains allowed
        const dec70 = PacketWriter.withOpcode(70, 2);
        dec70.u8(2); dec70.str("p80_idle");
        g2.chClient.send(dec70);
        const dRes = (await idle.chClient.waitOpcode(76, 1000)).reader;
        expect(dRes.u8()).toBe(2);
        expect(dRes.str()).toBe("p80_g2");
      } finally {
        h.chClient.close();
        g1.chClient.close();
        g2.chClient.close();
        idle.chClient.close();
      }

      // --- Part C: C->S 100 duplicate exchange confirm dedup (channel 4, type=128) ---
      const exA = await loginAndEnterChannel(srv80, "p80_exa", "pw1234", 4);
      const exB = await loginAndEnterChannel(srv80, "p80_exb", "pw1234", 4);
      try {
        const crEx = PacketWriter.withOpcode(75, 2);
        crEx.u8(0); crEx.str("p80trade"); crEx.u8(1); crEx.u8(0); // subFlag=0 (CExchangeStage, no password)
        exA.chClient.send(crEx);
        const ex82 = (await exA.chClient.waitOpcode(82, 1000)).reader;
        expect(ex82.u8()).toBe(0);
        expect(ex82.u8()).toBe(0); // isChatting=0
        const exRid = ex82.u16();
        const exRkey = ex82.u32();

        const jrEx = PacketWriter.withOpcode(76, 2);
        jrEx.u16(exRid); jrEx.u32(exRkey); jrEx.u8(0); jrEx.u8(1); jrEx.u8(0);
        exB.chClient.send(jrEx);
        expect((await exB.chClient.waitOpcode(83, 1000)).reader.u8()).toBe(0);
        await exA.chClient.waitOpcode(103, 1000);
        await drainOps(exA.chClient);
        await drainOps(exB.chClient);

        // exA locks 100 Lucci offer
        const offA = PacketWriter.withOpcode(100, 2);
        offA.u8(3); offA.u32(100); offA.u8(0);
        exA.chClient.send(offA);
        await exB.chClient.waitOpcode(130, 1000);
        await drainOps(exB.chClient);

        // exA sends action=4 (confirm) TWICE -> exB sees exactly ONE SC 129(4, "p80_exa")
        const cfmA1 = PacketWriter.withOpcode(100, 2); cfmA1.u8(4); exA.chClient.send(cfmA1);
        const cfmA2 = PacketWriter.withOpcode(100, 2); cfmA2.u8(4); exA.chClient.send(cfmA2);
        const first129 = (await exB.chClient.waitOpcode(129, 1000)).reader;
        expect(first129.u8()).toBe(4);
        expect(first129.str()).toBe("p80_exa");
        await pingSync(exA.chClient, 6);
        expect(await exB.chClient.nextPacket(25).then((p) => p.opcode, () => null)).toBeNull();

        // exB locks 0 Lucci and confirms -> atomic trade completes (SC 129 case 10)
        const offB = PacketWriter.withOpcode(100, 2);
        offB.u8(3); offB.u32(0); offB.u8(0);
        exB.chClient.send(offB);
        await exA.chClient.waitOpcode(130, 1000);
        // exB changing offer resets exA's confirm (anti-bait-and-switch), so both confirm cleanly now
        const cfmA3 = PacketWriter.withOpcode(100, 2); cfmA3.u8(4); exA.chClient.send(cfmA3);
        await exB.chClient.waitOpcode(129, 1000);
        await drainOps(exA.chClient);
        const cfmB = PacketWriter.withOpcode(100, 2); cfmB.u8(4); exB.chClient.send(cfmB);
        const done129 = (await exA.chClient.waitOpcode(129, 1000)).reader;
        expect(done129.u8()).toBe(10);
        expect(srv80.db.getCharacterByNickname("p80_exa")!.lucci).toBe(4_900);
        expect(srv80.db.getCharacterByNickname("p80_exb")!.lucci).toBe(5_100);
      } finally {
        exA.chClient.close();
        exB.chClient.close();
      }
    } finally {
      srv80.stop();
    }
  });

  test("97) Phase 81: rename social propagation, couple single-outgoing & 3rd-party unlock, equipped-item guard, Square PK code/dedup, CS 154 alive guard & pref write dedup", async () => {
    const srv81 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        economy: { starterLucci: 10_000, starterCash: 500, gachaCashPrice: 100 },
        rateLimits: { maxInvitesPerWindow: 0, maxMemosPerWindow: 0, maxChatPerWindow: 0 },
      }),
    );
    const pingSync = async (cli: TestClient, seq = 81): Promise<number[]> => {
      const p = PacketWriter.withOpcode(13, 2);
      p.u32(seq);
      cli.send(p);
      const ops: number[] = [];
      for (let i = 0; i < 40; i++) {
        const pkt = await cli.nextPacket(1000);
        if (pkt.opcode === 18) break;
        ops.push(pkt.opcode);
      }
      return ops;
    };
    const drainOps = async (cli: TestClient): Promise<void> => {
      await pingSync(cli, 8199);
    };
    try {
      const a = await loginAndEnterChannel(srv81, "p81_a", "pw1234", 1);
      const b = await loginAndEnterChannel(srv81, "p81_b", "pw1234", 1);
      const c = await loginAndEnterChannel(srv81, "p81_c", "pw1234", 1);
      const chA = srv81.db.getCharacterByNickname("p81_a")!;
      const chB = srv81.db.getCharacterByNickname("p81_b")!;
      const chC = srv81.db.getCharacterByNickname("p81_c")!;
      const sessA = [...srv81.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chA.id)!;
      const sessB = [...srv81.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chB.id)!;
      const sessC = [...srv81.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chC.id)!;

      let sq1: TestClient | null = null;
      let sq2: TestClient | null = null;
      try {
        // A) Guild invite + couple proposal nickname propagation across CS 287 rename & equipped rename_card guard
        const guild = srv81.db.createGuild(chA.id, "p81G", "desc", "", "P81")!;
        const origMemberLimit = guild.member_limit;
        srv81.world.syncCharacterCache(chA.id);

        const gInv = PacketWriter.withOpcode(354, 2);
        gInv.str("p81_a"); gInv.str("p81_b"); gInv.u32(guild.id); gInv.u32(0);
        a.chClient.send(gInv);
        await b.chClient.waitOpcode(311, 1000);
        expect(sessB.pendingGuildInvite?.fromName).toBe("p81_a");
        expect(sessB.pendingGuildInvite?.targetName).toBe("p81_b");

        const propAC = PacketWriter.withOpcode(307, 2);
        propAC.u8(0); propAC.str("p81_c"); propAC.str("marry me"); propAC.u8(1);
        a.chClient.send(propAC);
        expect((await a.chClient.waitOpcode(253, 1000)).reader.u8()).toBe(0);
        await c.chClient.waitOpcode(251, 1000);
        expect(sessC.pendingProposals.get(chC.id)?.fromName).toBe("p81_a");

        // Equipped Rename Card (3003) MUST be rejected without consumption
        const rcA = srv81.db.addInventoryItem(chA.id, 3003, 1, 0);
        srv81.db.db.query("UPDATE inventory SET equip_slot = 1 WHERE uid = ?").run(rcA.uid);
        const renFail = PacketWriter.withOpcode(287, 2);
        renFail.u8(0); renFail.str("p81_a2");
        a.chClient.send(renFail);
        const r213f = (await a.chClient.waitOpcode(213, 1000)).reader;
        expect(r213f.u8()).toBe(0);
        expect(srv81.db.getCharacterById(chA.id)!.nickname).toBe("p81_a");
        expect(srv81.db.getInventoryItem(chA.id, rcA.uid)?.quantity).toBe(1);

        // Unequip and rename p81_a -> p81_a2: pending guild invite & couple proposal update live
        srv81.db.db.query("UPDATE inventory SET equip_slot = 255 WHERE uid = ?").run(rcA.uid);
        const renOkA = PacketWriter.withOpcode(287, 2);
        renOkA.u8(0); renOkA.str("p81_a2");
        a.chClient.send(renOkA);
        const r213a = (await a.chClient.waitOpcode(213, 1000)).reader;
        expect(r213a.u8()).toBe(1);
        expect(r213a.u8()).toBe(0);
        expect(r213a.str()).toBe("p81_a2");
        expect(sessB.pendingGuildInvite?.fromName).toBe("p81_a2");
        expect(sessC.pendingProposals.get(chC.id)?.fromName).toBe("p81_a2");

        // Rename p81_b -> p81_b2 and decline guild invite -> SC 315 delivers fresh "p81_b2"
        srv81.db.addInventoryItem(chB.id, 3003, 1, 0);
        const renOkB = PacketWriter.withOpcode(287, 2);
        renOkB.u8(0); renOkB.str("p81_b2");
        b.chClient.send(renOkB);
        expect((await b.chClient.waitOpcode(213, 1000)).reader.u8()).toBe(1);
        expect(sessB.pendingGuildInvite?.targetName).toBe("p81_b2");

        const gRef = PacketWriter.withOpcode(357, 2);
        gRef.u8(1); gRef.str("p81_b2"); gRef.str("p81_a2");
        b.chClient.send(gRef);
        const p315 = (await a.chClient.waitOpcode(315, 1000)).reader;
        expect(p315.u8()).toBe(1);
        expect(p315.str()).toBe("p81_b2");

        // B) Single active outgoing couple proposal per proposer + third-party SC 252(15) unblock on marriage
        const propAB = PacketWriter.withOpcode(307, 2);
        propAB.u8(0); propAB.str("p81_b2"); propAB.str("now you"); propAB.u8(2);
        a.chClient.send(propAB);
        await a.chClient.waitOpcode(253, 1000);
        await b.chClient.waitOpcode(251, 1000);
        // Earlier outgoing proposal from a -> c MUST be cleared
        expect(sessC.pendingProposals.has(chC.id)).toBe(false);
        expect(sessB.pendingProposals.get(chB.id)?.fromCharId).toBe(chA.id);

        // Third-party c proposes to a while a -> b is pending
        const propCA = PacketWriter.withOpcode(307, 2);
        propCA.u8(0); propCA.str("p81_a2"); propCA.str("wait!"); propCA.u8(1);
        c.chClient.send(propCA);
        await c.chClient.waitOpcode(253, 1000);
        await a.chClient.waitOpcode(251, 1000);
        expect(sessA.pendingProposals.get(chA.id)?.fromCharId).toBe(chC.id);

        await drainOps(a.chClient);
        await drainOps(b.chClient);
        await drainOps(c.chClient);

        // b accepts a's proposal -> a & b marry (13), AND displaced third-party c receives SC 252(0, 15, "p81_a2")
        const accB = PacketWriter.withOpcode(308, 2);
        accB.u8(0); accB.u8(1);
        b.chClient.send(accB);
        const r252b = (await b.chClient.waitOpcode(252, 1000)).reader;
        expect(r252b.u8()).toBe(0);
        expect(r252b.u8()).toBe(13);
        const r252a = (await a.chClient.waitOpcode(252, 1000)).reader;
        expect(r252a.u8()).toBe(0);
        expect(r252a.u8()).toBe(13);
        const r252c = (await c.chClient.waitOpcode(252, 1000)).reader;
        expect(r252c.u8()).toBe(0);
        expect(r252c.u8()).toBe(15);
        expect(r252c.str()).toBe("p81_a2");
        expect(sessA.pendingProposals.size).toBe(0);

        // C) Equipped consumable guards on CS 310 (gacha_ticket), CS 315 (egg_hammer), CS 377 (guild_mark), CS 383 (guild_limit)
        const cashBefore = srv81.db.getAccountById(chA.account_id)!.cash_balance;
        expect(cashBefore).toBe(500);

        const gt = srv81.db.addInventoryItem(chA.id, 4001, 1, 0);
        srv81.db.db.query("UPDATE inventory SET equip_slot = 2 WHERE uid = ?").run(gt.uid);
        const gSpin = PacketWriter.withOpcode(310, 2); gSpin.u32(4001);
        a.chClient.send(gSpin);
        expect((await a.chClient.waitOpcode(255, 1000)).reader.u8()).toBe(0);
        expect(srv81.db.getInventoryItem(chA.id, gt.uid)?.quantity).toBe(1);
        expect(srv81.db.getAccountById(chA.account_id)!.cash_balance).toBe(500); // must NOT charge cash fallback

        const eh = srv81.db.addInventoryItem(chA.id, 4002, 1, 0);
        srv81.db.db.query("UPDATE inventory SET equip_slot = 3 WHERE uid = ?").run(eh.uid);
        const eBrk = PacketWriter.withOpcode(315, 2);
        eBrk.u8(0); eBrk.u32(1); eBrk.u32(4002); eBrk.u32(1); eBrk.u32(1);
        a.chClient.send(eBrk);
        expect((await a.chClient.waitOpcode(257, 1000)).reader.u8()).toBe(0);
        expect(srv81.db.getInventoryItem(chA.id, eh.uid)?.quantity).toBe(1);

        const gm = srv81.db.addInventoryItem(chA.id, 3002, 1, 0);
        srv81.db.db.query("UPDATE inventory SET equip_slot = 4 WHERE uid = ?").run(gm.uid);
        const useMarkBad = PacketWriter.withOpcode(377, 2); useMarkBad.u32(3002); useMarkBad.u32(0x1234);
        a.chClient.send(useMarkBad);
        expect((await a.chClient.waitOpcode(353, 1000)).reader.u8()).toBe(27);
        expect(srv81.db.getGuildById(guild.id)!.mark).toBe(0);

        const gl = srv81.db.addInventoryItem(chA.id, 3004, 1, 0);
        srv81.db.db.query("UPDATE inventory SET equip_slot = 5 WHERE uid = ?").run(gl.uid);
        const useLimBad = PacketWriter.withOpcode(383, 2); useLimBad.u32(3004);
        a.chClient.send(useLimBad);
        expect((await a.chClient.waitOpcode(356, 1000)).reader.u8()).toBe(27);
        expect(srv81.db.getGuildById(guild.id)!.member_limit).toBe(origMemberLimit);

        // Unequip guild_mark ticket -> CS 377 succeeds normally
        srv81.db.db.query("UPDATE inventory SET equip_slot = 255 WHERE uid = ?").run(gm.uid);
        const useMarkOk = PacketWriter.withOpcode(377, 2); useMarkOk.u32(3002); useMarkOk.u32(0x1234);
        a.chClient.send(useMarkOk);
        const r353ok = (await a.chClient.waitOpcode(353, 1000)).reader;
        expect(r353ok.u8()).toBe(0);
        expect(r353ok.u32()).toBe(3002);
        expect(srv81.db.getGuildById(guild.id)!.mark).toBe(0x1234);

        // D) Square PK CS 380 reply code normalization (>7 -> 3) & reciprocal challenge clear on mutual accept
        sq1 = await TestClient.open(srv81.ports.squareTcp);
        sq2 = await TestClient.open(srv81.ports.squareTcp);
        const mkSq = (user: string, key: number) => {
          const w = PacketWriter.withOpcode(6, 2);
          w.u8(1); w.str(user); w.u32(key);
          return w;
        };
        sq1.send(mkSq("p81_a", a.authKey));
        sq2.send(mkSq("p81_b", b.authKey));
        await sq1.waitOpcode(327, 1000);
        await sq2.waitOpcode(327, 1000);
        const sqSp1 = [...srv81.world.squarePlayers.values()].find((sp) => sp.charId === chA.id)!;
        const sqSp2 = [...srv81.world.squarePlayers.values()].find((sp) => sp.charId === chB.id)!;
        const slot1 = sqSp1.slotIdx;
        const slot2 = sqSp2.slotIdx;

        // Invalid code=99 normalized to 3 (PlayWithReject)
        const pk12 = PacketWriter.withOpcode(379, 2); pk12.u16(slot1); pk12.u16(slot2);
        sq1.send(pk12);
        expect((await sq2.waitOpcode(350, 1000)).reader.u16()).toBe(slot1);
        const pkBad = PacketWriter.withOpcode(380, 2); pkBad.u16(slot2); pkBad.u16(slot1); pkBad.u8(99);
        sq2.send(pkBad);
        const r351norm = (await sq1.waitOpcode(351, 1000)).reader;
        expect(r351norm.u16()).toBe(slot2);
        expect(r351norm.u8()).toBe(3);
        await sq2.waitOpcode(351, 1000);

        // Mutual PK challenges: sq2 accepts first -> reciprocal entry on sq1 cleared, no duplicate reserved room
        const beforeRes = srv81.world.squareReservedRooms.size;
        const pk12b = PacketWriter.withOpcode(379, 2); pk12b.u16(slot1); pk12b.u16(slot2);
        const pk21b = PacketWriter.withOpcode(379, 2); pk21b.u16(slot2); pk21b.u16(slot1);
        sq1.send(pk12b);
        sq2.send(pk21b);
        await sq2.waitOpcode(350, 1000);
        await sq1.waitOpcode(350, 1000);
        expect(sqSp1.session.pendingPkChallenges.has(slot2)).toBe(true);
        expect(sqSp2.session.pendingPkChallenges.has(slot1)).toBe(true);

        const accSq2 = PacketWriter.withOpcode(380, 2); accSq2.u16(slot2); accSq2.u16(slot1); accSq2.u8(0);
        sq2.send(accSq2);
        await sq1.waitOpcode(352, 1000);
        await sq2.waitOpcode(352, 1000);
        expect(srv81.world.squareReservedRooms.size).toBe(beforeRes + 1);
        expect(sqSp1.session.pendingPkChallenges.has(slot2)).toBe(false);

        // Simultaneous second accept from sq1 -> SC 351(slot1, 2) without allocating a duplicate room
        await drainOps(sq1);
        const accSq1 = PacketWriter.withOpcode(380, 2); accSq1.u16(slot1); accSq1.u16(slot2); accSq1.u8(0);
        sq1.send(accSq1);
        const r351dup = (await sq1.waitOpcode(351, 1000)).reader;
        expect(r351dup.u16()).toBe(slot1);
        expect(r351dup.u8()).toBe(2);
        expect(srv81.world.squareReservedRooms.size).toBe(beforeRes + 1);

        // E) CS 154 handleBattleSyncGeneric rejects out-of-range & dead slots while relaying alive slots
        const mkRoom = PacketWriter.withOpcode(75, 2);
        mkRoom.str("P81戰鬥"); mkRoom.str(""); mkRoom.u8(0); mkRoom.u8(1); mkRoom.u8(0);
        a.chClient.send(mkRoom);
        const s82 = (await a.chClient.waitOpcode(82, 1000)).reader;
        expect(s82.u8()).toBe(0);
        const rid = s82.u16();
        const rkey = s82.u32();
        const joinB = PacketWriter.withOpcode(76, 2);
        joinB.u16(rid); joinB.u32(rkey); joinB.u8(0); joinB.u8(1); joinB.u8(0);
        b.chClient.send(joinB);
        expect((await b.chClient.waitOpcode(83, 1000)).reader.u8()).toBe(0);
        await a.chClient.waitOpcode(103, 1000);
        const rdyB = PacketWriter.withOpcode(85, 2); rdyB.u8(1);
        b.chClient.send(rdyB);
        await drainOps(a.chClient);
        await drainOps(b.chClient);
        const startP = PacketWriter.withOpcode(93, 2); startP.u32(1);
        a.chClient.send(startP);
        await a.chClient.waitOpcode(115, 1000);
        await b.chClient.waitOpcode(115, 1000);
        a.chClient.send(PacketWriter.withOpcode(130, 2));
        b.chClient.send(PacketWriter.withOpcode(130, 2));
        await a.chClient.waitOpcode(137, 1000);
        await b.chClient.waitOpcode(137, 1000);
        await drainOps(a.chClient);
        await drainOps(b.chClient);

        const room = srv81.world.getRoom(1, rid)!;
        // Out-of-range slot 99 by host -> dropped
        const badSlot154 = PacketWriter.withOpcode(154, 2);
        badSlot154.u16(99); badSlot154.u16(4); badSlot154.u16(0);
        a.chClient.send(badSlot154);
        await drainOps(a.chClient);
        expect(await pingSync(b.chClient, 811)).not.toContain(278);

        // Dead guest slot 1 -> dropped
        room.slots[1]!.alive = false;
        const dead154 = PacketWriter.withOpcode(154, 2);
        dead154.u16(1); dead154.u16(4); dead154.u16(0);
        b.chClient.send(dead154);
        await drainOps(b.chClient);
        expect(await pingSync(a.chClient, 812)).not.toContain(278);

        // Alive host slot 0 -> relayed cleanly as SC 278(0, 4, 0)
        const ok154 = PacketWriter.withOpcode(154, 2);
        ok154.u16(0); ok154.u16(4); ok154.u16(0);
        a.chClient.send(ok154);
        const p278 = (await b.chClient.waitOpcode(278, 1000)).reader;
        expect(p278.u16()).toBe(0);
        expect(p278.u16()).toBe(4);
        expect(p278.u16()).toBe(0);

        // F) No-op preference write deduplication on CS 71, CS 73, and CS 103
        let statusWrites = 0;
        let charWrites = 0;
        const origStatus = srv81.db.updateCharacterStatusFlag.bind(srv81.db);
        const origChar = srv81.db.updateCharacterCharId.bind(srv81.db);
        srv81.db.updateCharacterStatusFlag = (cid: number, flag: number) => {
          statusWrites++;
          return origStatus(cid, flag);
        };
        srv81.db.updateCharacterCharId = (cid: number, charId: number) => {
          charWrites++;
          return origChar(cid, charId);
        };
        for (let i = 0; i < 3; i++) {
          const s71 = PacketWriter.withOpcode(71, 2); s71.u8(7);
          c.chClient.send(s71);
        }
        const s103same = PacketWriter.withOpcode(103, 2); s103same.u8(0); s103same.u8(7);
        c.chClient.send(s103same);
        const s103new = PacketWriter.withOpcode(103, 2); s103new.u8(0); s103new.u8(9);
        c.chClient.send(s103new);
        for (let i = 0; i < 3; i++) {
          const s73 = PacketWriter.withOpcode(73, 2); s73.u8(1); s73.u8(4);
          c.chClient.send(s73);
        }
        await drainOps(c.chClient);
        expect(statusWrites).toBe(2); // 0->7 (once), 7->9 (once); repeated 7 skipped on both CS 71 & CS 103
        expect(charWrites).toBe(1); // 0->4 (once); repeats skipped
        expect(srv81.db.getCharacterById(chC.id)!.status_flag).toBe(9);
        expect(srv81.db.getCharacterById(chC.id)!.char_id).toBe(4);
      } finally {
        sq1?.close();
        sq2?.close();
        a.chClient.close();
        b.chClient.close();
        c.chClient.close();
      }
    } finally {
      srv81.stop();
    }
  });

  test("98) Phase 82: CS 5 Square capacity & mid-match block, CS 12/6/37 pending cleanup, guild_posts live nickname JOIN, CS 96 human guard & AFK reset, battle OOB slot guards & CS 318 burst limit", async () => {
    const baseChannels = loadConfig().channels;
    const srv82 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        channels: [
          ...baseChannels.slice(0, 3).map((ch) => ({ ...ch, port: 0 })),
          {
            id: 9,
            name: "廣場1",
            serverGroup: 0,
            channelType: 120,
            maxUsers: 1,
            minLevel: 0,
            maxLevel: 999,
            port: 0,
            isSquare: true,
          },
        ],
        rateLimits: {
          socialWindowMs: 60_000,
          maxMemosPerWindow: 2,
          maxInvitesPerWindow: 0,
          maxChatPerWindow: 0,
        },
      }),
    );
    const pingSync = async (cli: TestClient, seq = 82): Promise<number[]> => {
      const p = PacketWriter.withOpcode(13, 2);
      p.u32(seq);
      cli.send(p);
      const ops: number[] = [];
      for (let i = 0; i < 40; i++) {
        const pkt = await cli.nextPacket(1000);
        if (pkt.opcode === 18) break;
        ops.push(pkt.opcode);
      }
      return ops;
    };
    const drainOps = async (cli: TestClient): Promise<void> => {
      await pingSync(cli, 8299);
    };
    try {
      const a = await loginAndEnterChannel(srv82, "p82_a", "pw1234", 1);
      const b = await loginAndEnterChannel(srv82, "p82_b", "pw1234", 1);
      const c = await loginAndEnterChannel(srv82, "p82_c", "pw1234", 1);
      const chA = srv82.db.getCharacterByNickname("p82_a")!;
      const chB = srv82.db.getCharacterByNickname("p82_b")!;
      const chC = srv82.db.getCharacterByNickname("p82_c")!;
      const sessA = [...srv82.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chA.id)!;
      const sessB = [...srv82.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chB.id)!;
      const sessC = [...srv82.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chC.id)!;
      let sqA: TestClient | null = null;
      try {
        // A) CS 5 Square capacity parity even when direct CS 6 Square session retained origin channelId=1
        sqA = await TestClient.open(srv82.ports.squareTcp);
        const sqAuth = PacketWriter.withOpcode(6, 2);
        sqAuth.u8(1); sqAuth.str("p82_a"); sqAuth.u32(a.authKey);
        sqA.send(sqAuth);
        await sqA.waitOpcode(327, 1000);
        const sqSessA = [...srv82.world.sessions].find((s) => !s.closed && s.service === "square" && s.primary?.character.id === chA.id)!;
        // Simulate a Square TCP session carrying a mismatched origin channelId (e.g. direct/multi-Square)
        sqSessA.channelId = 1;

        const selSqFull = PacketWriter.withOpcode(5, 2);
        selSqFull.u8(120); selSqFull.u32(9);
        b.chClient.send(selSqFull);
        expect((await b.chClient.waitOpcode(7, 1000)).reader.u8()).toBe(0); // rejected: Square full (1/1)

        sqA.close();
        sqA = null;
        await Bun.sleep(40);

        const selSqOk = PacketWriter.withOpcode(5, 2);
        selSqOk.u8(120); selSqOk.u32(9);
        b.chClient.send(selSqOk);
        expect((await b.chClient.waitOpcode(7, 1000)).reader.u8()).toBe(1); // now allowed

        // B) CS 12 handleLeaveChannel resets channelId=0, notifies incoming proposer (SC 252(15)),
        //    clears pendingGuildInvite & clears outgoing proposals
        expect(srv82.world.countChannelUsers(1)).toBe(3);
        const g82 = srv82.db.createGuild(chA.id, "p82G", "intro", "notice", "P82")!;
        srv82.world.syncCharacterCache(chA.id);

        const gInv = PacketWriter.withOpcode(354, 2);
        gInv.str("p82_a"); gInv.str("p82_b"); gInv.u32(g82.id); gInv.u32(0);
        a.chClient.send(gInv);
        await b.chClient.waitOpcode(311, 1000);
        expect(sessB.pendingGuildInvite).not.toBeNull();

        const pAB = PacketWriter.withOpcode(307, 2);
        pAB.u8(0); pAB.str("p82_b"); pAB.str("hi"); pAB.u8(1);
        a.chClient.send(pAB);
        await a.chClient.waitOpcode(253, 1000);
        await b.chClient.waitOpcode(251, 1000);

        const pBC = PacketWriter.withOpcode(307, 2);
        pBC.u8(0); pBC.str("p82_c"); pBC.str("yo"); pBC.u8(1);
        b.chClient.send(pBC);
        await b.chClient.waitOpcode(253, 1000);
        await c.chClient.waitOpcode(251, 1000);
        expect(sessC.pendingProposals.has(chC.id)).toBe(true);

        b.chClient.send(PacketWriter.withOpcode(12, 2));
        await b.chClient.waitOpcode(12, 1000);
        expect(sessB.channelId).toBe(0);
        expect(srv82.world.countChannelUsers(1)).toBe(2);
        expect(sessB.pendingGuildInvite).toBeNull();
        expect(sessC.pendingProposals.has(chC.id)).toBe(false);
        const r252a = (await a.chClient.waitOpcode(252, 1000)).reader;
        expect(r252a.u8()).toBe(0);
        expect(r252a.u8()).toBe(15);
        expect(r252a.str()).toBe("p82_b");

        // C) Re-authenticating same socket via CS 6 clears stale pendingGuildInvite & pendingPkChallenges
        sessA.pendingGuildInvite = {
          guildId: g82.id,
          fromCharId: chC.id,
          fromName: "p82_c",
          targetCharId: chA.id,
          targetName: "p82_a",
          issuedAt: Date.now(),
        };
        sessA.pendingPkChallenges.add(7);
        const reAuth = PacketWriter.withOpcode(6, 2);
        reAuth.u8(1); reAuth.str("p82_a"); reAuth.u32(a.authKey);
        a.chClient.send(reAuth);
        await a.chClient.waitOpcode(78, 1000);
        expect(sessA.pendingGuildInvite).toBeNull();
        expect(sessA.pendingPkChallenges.size).toBe(0);
        await drainOps(a.chClient);

        // D) guild_posts live author_name JOIN after renameCharacter + deleted-author COALESCE fallback
        const postId = srv82.db.addGuildPost(g82.id, false, "p82_a", "t1", "body1", 200, chA.id)!;
        const noticeId = srv82.db.addGuildPost(g82.id, true, "p82_a", "n1", "nbody", 200, chA.id)!;
        const legacyId = srv82.db.addGuildPost(g82.id, false, "ghost_author", "old", "oldb", 200, 0)!;
        expect(srv82.db.renameCharacter(chA.id, "p82_a_new")).toBe(true);
        srv82.world.syncCharacterCache(chA.id);
        srv82.world.updateAuthTokenNickname(chA.id, "p82_a_new");
        expect(srv82.db.getGuildPostById(g82.id, postId)?.author_name).toBe("p82_a_new");
        expect(srv82.db.getGuildNotices(g82.id).find((n) => n.id === noticeId)?.author_name).toBe("p82_a_new");
        expect(srv82.db.getGuildPosts(g82.id).items.find((p) => p.id === legacyId)?.author_name).toBe("ghost_author");

        // E) CS 96 rejects human slot & refreshes AFK host allReadySinceMs on valid non-human slot
        const mkRm = PacketWriter.withOpcode(75, 2);
        mkRm.str("P82房"); mkRm.str(""); mkRm.u8(0); mkRm.u8(1); mkRm.u8(0);
        a.chClient.send(mkRm);
        const s82 = (await a.chClient.waitOpcode(82, 1000)).reader;
        expect(s82.u8()).toBe(0);
        const rid = s82.u16();
        const rkey = s82.u32();
        const joinC = PacketWriter.withOpcode(76, 2);
        joinC.u16(rid); joinC.u32(rkey); joinC.u8(0); joinC.u8(1); joinC.u8(0);
        c.chClient.send(joinC);
        expect((await c.chClient.waitOpcode(83, 1000)).reader.u8()).toBe(0);
        await a.chClient.waitOpcode(103, 1000);
        const rdyC = PacketWriter.withOpcode(85, 2); rdyC.u8(1);
        c.chClient.send(rdyC);
        await drainOps(a.chClient);
        await drainOps(c.chClient);

        const room = srv82.world.getRoom(1, rid)!;
        const staleTs = Date.now() - 20_000;
        room.allReadySinceMs = staleTs;

        // Target human slot 1 -> dropped, timer unchanged
        const badPrac = PacketWriter.withOpcode(96, 2); badPrac.u8(1); badPrac.u8(1);
        a.chClient.send(badPrac);
        expect(await pingSync(a.chClient, 821)).not.toContain(110);
        expect(room.allReadySinceMs).toBe(staleTs);

        // Target open slot 2 -> accepted (level 1->2), timer refreshed
        const okPrac = PacketWriter.withOpcode(96, 2); okPrac.u8(2); okPrac.u8(1);
        a.chClient.send(okPrac);
        const p110 = (await a.chClient.waitOpcode(110, 1000)).reader;
        expect(p110.u8()).toBe(2);
        expect(p110.u16()).toBe(2);
        expect(room.allReadySinceMs).toBeGreaterThan(staleTs);

        // F) Mid-match CS 5 redirect rejected without mutating token + OOB slot guards on CS 122/126/129/143/156/159
        const startP = PacketWriter.withOpcode(93, 2); startP.u32(1);
        a.chClient.send(startP);
        await a.chClient.waitOpcode(115, 1000);
        await c.chClient.waitOpcode(115, 1000);
        a.chClient.send(PacketWriter.withOpcode(130, 2));
        c.chClient.send(PacketWriter.withOpcode(130, 2));
        await a.chClient.waitOpcode(137, 1000);
        await c.chClient.waitOpcode(137, 1000);
        await drainOps(a.chClient);
        await drainOps(c.chClient);

        const tokA = srv82.world.authTokens.get(a.authKey)!;
        expect(tokA.targetChannelId).toBe(1);
        const midSel = PacketWriter.withOpcode(5, 2); midSel.u8(43); midSel.u32(2);
        a.chClient.send(midSel);
        expect((await a.chClient.waitOpcode(7, 1000)).reader.u8()).toBe(0);
        expect(tokA.targetChannelId).toBe(1);

        // Host OOB slot relays must all be dropped
        const oob122 = PacketWriter.withOpcode(122, 2); oob122.u8(99); oob122.u8(1); oob122.u8(2); oob122.u8(3);
        const oob126 = PacketWriter.withOpcode(126, 2); oob126.u8(1); oob126.u8(2); oob126.u8(99); oob126.u8(3);
        const oob129 = PacketWriter.withOpcode(129, 2); oob129.u8(99); oob129.u8(1); oob129.u8(2);
        const oob143 = PacketWriter.withOpcode(143, 2); oob143.u8(99); oob143.u8(1); oob143.u8(2); oob143.u8(3);
        const oob156 = PacketWriter.withOpcode(156, 2); oob156.u16(99); oob156.u16(1); oob156.u16(2);
        const empty156 = PacketWriter.withOpcode(156, 2); empty156.u16(5); empty156.u16(1); empty156.u16(2);
        const oob159 = PacketWriter.withOpcode(159, 2); oob159.u8(99); oob159.u16(1); oob159.u16(2);
        for (const pkt of [oob122, oob126, oob129, oob143, oob156, empty156, oob159]) a.chClient.send(pkt);
        await drainOps(a.chClient);
        const relOps = await pingSync(c.chClient, 822);
        for (const op of [184, 157, 183, 272, 279]) expect(relOps).not.toContain(op);

        // Valid occupied slot 0 CS 156 still relays SC 272 cleanly
        const ok156 = PacketWriter.withOpcode(156, 2); ok156.u16(0); ok156.u16(3); ok156.u16(42);
        a.chClient.send(ok156);
        const p272 = (await c.chClient.waitOpcode(272, 1000)).reader;
        expect([p272.u16(), p272.u16(), p272.u16()]).toEqual([0, 3, 42]);

        // G) CS 318 basket DB writes throttled by allowMemoBurst (maxMemosPerWindow=2), still replying SC 258
        const counts: number[] = [];
        for (let i = 0; i < 4; i++) {
          const bAdd = PacketWriter.withOpcode(318, 2); bAdd.u32(1001); bAdd.u8(0);
          c.chClient.send(bAdd);
          counts.push((await c.chClient.waitOpcode(258, 1000)).reader.u32());
        }
        expect(counts).toEqual([1, 2, 2, 2]);
        expect(srv82.db.listBasket(chC.id).length).toBe(2);
      } finally {
        sqA?.close();
        a.chClient.close();
        b.chClient.close();
        c.chClient.close();
      }
    } finally {
      srv82.stop();
    }
  });

  test("99) Phase 83: CS 91 kick ACL revocation & AFK reset, CS 75/77/80 channel/exchange guards, charId mask, CS 81 mid-match block, CS 85/97 exchange/slot guards, CS 87/88 AFK+dedup & CS 16/20 blank chat quota", async () => {
    const srv83 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        rateLimits: {
          chatWindowMs: 60_000,
          maxChatPerWindow: 1,
          maxInvitesPerWindow: 0,
          maxMemosPerWindow: 0,
        },
      }),
    );
    const pingSync = async (cli: TestClient, seq = 83): Promise<number[]> => {
      const p = PacketWriter.withOpcode(13, 2);
      p.u32(seq);
      cli.send(p);
      const ops: number[] = [];
      for (let i = 0; i < 40; i++) {
        const pkt = await cli.nextPacket(1000);
        if (pkt.opcode === 18) break;
        ops.push(pkt.opcode);
      }
      return ops;
    };
    const drainOps = async (cli: TestClient): Promise<void> => {
      await pingSync(cli, 8399);
    };
    try {
      const a = await loginAndEnterChannel(srv83, "p83_a", "pw1234", 1);
      const b = await loginAndEnterChannel(srv83, "p83_b", "pw1234", 1);
      const c = await loginAndEnterChannel(srv83, "p83_c", "pw1234", 1);
      const ex = await loginAndEnterChannel(srv83, "p83_ex", "pw1234", 4);
      const chB = srv83.db.getCharacterByNickname("p83_b")!;
      const chC = srv83.db.getCharacterByNickname("p83_c")!;
      const sessB = [...srv83.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chB.id)!;
      const sessC = [...srv83.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chC.id)!;
      try {
        // A) Password room + charId 0xc5 -> masked to 5 + Square PK reservation + CS 91 kick ACL revoke & AFK reset
        const mk = PacketWriter.withOpcode(75, 2);
        mk.str("P83密室"); mk.str("secret"); mk.u8(0); mk.u8(1); mk.u8(0xc5);
        a.chClient.send(mk);
        const r82 = (await a.chClient.waitOpcode(82, 1000)).reader;
        expect(r82.u8()).toBe(0);
        const rid = r82.u16();
        const rkey = r82.u32();
        const room = srv83.world.getRoom(1, rid)!;
        expect(room.slots[0]!.selectedChar).toBe(5); // 0xc5 & 0x3f === 5

        const invKey = `1:${rid}:${rkey}`;
        for (const guest of [b, c]) {
          const inv = PacketWriter.withOpcode(21, 2);
          inv.u16(rid); inv.u32(rkey); inv.str(guest === b ? "p83_b" : "p83_c");
          a.chClient.send(inv);
          await guest.chClient.waitOpcode(24, 1000);
          const jr = PacketWriter.withOpcode(76, 2);
          jr.u16(rid); jr.u32(rkey); jr.u8(0); jr.u8(1); jr.u8(0);
          guest.chClient.send(jr);
          expect((await guest.chClient.waitOpcode(83, 1000)).reader.u8()).toBe(0);
          await a.chClient.waitOpcode(103, 1000);
        }
        // Simulate B still holding prevRoomId & a fresh invitedRooms entry prior to kick
        sessB.prevRoomId = rid;
        sessB.prevRoomKey = rkey;
        sessB.invitedRooms.add(invKey);
        const rdyC = PacketWriter.withOpcode(85, 2); rdyC.u8(1);
        c.chClient.send(rdyC);
        await drainOps(a.chClient);
        await drainOps(b.chClient);
        await drainOps(c.chClient);

        const staleTs = Date.now() - 25_000;
        room.allReadySinceMs = staleTs;
        const kickB = PacketWriter.withOpcode(91, 2);
        kickB.u32(b.authKey);
        a.chClient.send(kickB);
        await b.chClient.waitOpcode(112, 1000);
        await drainOps(b.chClient);
        expect(sessB.roomId).toBeNull();
        expect(sessB.invitedRooms.has(invKey)).toBe(false);
        expect(sessB.prevRoomId).toBe(0);
        expect(sessB.prevRoomKey).toBe(0);
        expect(room.allReadySinceMs).toBeGreaterThan(staleTs);

        // Kicked B cannot bypass password via CS 81 (cleared prevRoomId) or CS 76 invited-join (revoked invitedRooms)
        const retB = PacketWriter.withOpcode(81, 2); retB.u16(rid); retB.u32(rkey);
        b.chClient.send(retB);
        await b.chClient.waitOpcode(70, 1000); // fallback room list (SC 70 + SC 85), NOT joined
        await b.chClient.waitOpcode(85, 1000);
        expect(sessB.roomId).toBeNull();
        const rejoinB = PacketWriter.withOpcode(76, 2);
        rejoinB.u16(rid); rejoinB.u32(rkey); rejoinB.u8(0); rejoinB.u8(1); rejoinB.u8(0);
        b.chClient.send(rejoinB);
        expect((await b.chClient.waitOpcode(83, 1000)).reader.u8()).toBe(1); // WrongPwd without active invite!
        expect(sessB.roomId).toBeNull();

        // B) Detached channelId=0 (after CS 12) blocks CS 75/77/80; Exchange channel blocks CS 80, CS 85 & CS 97
        b.chClient.send(PacketWriter.withOpcode(12, 2));
        await b.chClient.waitOpcode(10, 1000);
        expect(sessB.channelId).toBe(0);
        const mk0 = PacketWriter.withOpcode(75, 2);
        mk0.str("phantom"); mk0.str(""); mk0.u8(0); mk0.u8(1); mk0.u8(0);
        b.chClient.send(mk0);
        expect((await b.chClient.waitOpcode(82, 1000)).reader.u8()).toBe(1);
        const pr0 = PacketWriter.withOpcode(80, 2); pr0.u8(1); pr0.u8(0);
        b.chClient.send(pr0);
        expect((await b.chClient.waitOpcode(90, 1000)).reader.u8()).toBe(1);
        const qj0 = PacketWriter.withOpcode(77, 2); qj0.u8(1); qj0.u8(0);
        b.chClient.send(qj0);
        expect((await b.chClient.waitOpcode(84, 1000)).reader.u8()).toBe(2);
        expect(srv83.world.roomsByChannel.get(0)?.size ?? 0).toBe(0);

        // Exchange channel (id=4, type=128) rejects CS 80 practice room
        const prEx = PacketWriter.withOpcode(80, 2); prEx.u8(1); prEx.u8(0);
        ex.chClient.send(prEx);
        expect((await ex.chClient.waitOpcode(90, 1000)).reader.u8()).toBe(1);

        // Inside an exchange room, CS 85 (ready) & CS 97 (team chat) are silently rejected
        const mkEx = PacketWriter.withOpcode(75, 2);
        mkEx.u8(0); mkEx.str("P83交易"); mkEx.u8(1); mkEx.u8(0);
        ex.chClient.send(mkEx);
        expect((await ex.chClient.waitOpcode(82, 1000)).reader.u8()).toBe(0);
        await drainOps(ex.chClient);
        const rdyEx = PacketWriter.withOpcode(85, 2); rdyEx.u8(1);
        const tcEx = PacketWriter.withOpcode(97, 2); tcEx.str("nope");
        ex.chClient.send(rdyEx);
        ex.chClient.send(tcEx);
        const exOps = await pingSync(ex.chClient, 831);
        expect(exOps).not.toContain(105);
        expect(exOps).not.toContain(20);

        // C) Host CS 87 team change & CS 88 char change AFK reset + CS 88 no-op DB write dedup
        await drainOps(a.chClient);
        const t1 = Date.now() - 20_000;
        room.allReadySinceMs = t1;
        const sameTeam = PacketWriter.withOpcode(87, 2); sameTeam.u8(room.slots[0]!.teamId);
        a.chClient.send(sameTeam);
        await a.chClient.waitOpcode(107, 1000);
        expect(room.allReadySinceMs).toBe(t1); // unchanged team does not refresh AFK timer

        const newTeam = (room.slots[0]!.teamId + 1) % 8;
        const diffTeam = PacketWriter.withOpcode(87, 2); diffTeam.u8(newTeam);
        a.chClient.send(diffTeam);
        await a.chClient.waitOpcode(107, 1000);
        expect(room.allReadySinceMs).toBeGreaterThan(t1);

        let charWrites = 0;
        const origCharUp = srv83.db.updateCharacterCharId.bind(srv83.db);
        srv83.db.updateCharacterCharId = (cid: number, chId: number) => {
          charWrites++;
          return origCharUp(cid, chId);
        };
        const t2 = Date.now() - 20_000;
        room.allReadySinceMs = t2;
        const chg1 = PacketWriter.withOpcode(88, 2); chg1.u8(0); chg1.u8(6);
        a.chClient.send(chg1);
        await a.chClient.waitOpcode(108, 1000);
        expect(charWrites).toBe(1);
        expect(room.allReadySinceMs).toBeGreaterThan(t2);

        const t3 = Date.now() - 20_000;
        room.allReadySinceMs = t3;
        const chg2 = PacketWriter.withOpcode(88, 2); chg2.u8(0); chg2.u8(6); // repeat same charId
        a.chClient.send(chg2);
        await a.chClient.waitOpcode(108, 1000); // still broadcasts SC 108
        expect(charWrites).toBe(1); // skipped redundant SQLite UPDATE!
        expect(room.allReadySinceMs).toBe(t3);

        // D) CS 81 blocked mid-match (no teleport out, no SC 86 injected into CGameStage)
        const waitRm = srv83.world.createRoom({
          channelId: 1,
          channelType: 43,
          kind: "battle",
          title: "wait",
          password: "",
          gameMode: 0,
          roomOption: 0,
          mapId: 1,
        })!;
        await drainOps(a.chClient);
        await drainOps(c.chClient);
        const startP = PacketWriter.withOpcode(93, 2); startP.u32(1);
        a.chClient.send(startP);
        await a.chClient.waitOpcode(115, 1000);
        await c.chClient.waitOpcode(115, 1000);
        a.chClient.send(PacketWriter.withOpcode(130, 2));
        c.chClient.send(PacketWriter.withOpcode(130, 2));
        await a.chClient.waitOpcode(137, 1000);
        await c.chClient.waitOpcode(137, 1000);
        await drainOps(a.chClient);
        await drainOps(c.chClient);

        sessC.prevRoomId = waitRm.roomId;
        sessC.prevRoomKey = waitRm.roomKey;
        const midRet = PacketWriter.withOpcode(81, 2);
        midRet.u16(waitRm.roomId); midRet.u32(waitRm.roomKey);
        c.chClient.send(midRet);
        const midOps = await pingSync(c.chClient, 832);
        expect(midOps).not.toContain(83);
        expect(midOps).not.toContain(70);
        expect(midOps).not.toContain(85);
        expect(sessC.roomId).toBe(rid);

        // E) Blank CS 16 / CS 20 do not burn chat burst quota (maxChatPerWindow=1) & CS 97 invalid slotIdx guard
        const savedSlot = sessC.slotIdx;
        sessC.slotIdx = -1;
        const badTc = PacketWriter.withOpcode(97, 2); badTc.str("ghost-team");
        c.chClient.send(badTc);
        await drainOps(c.chClient);
        expect(await pingSync(a.chClient, 833)).not.toContain(20);
        sessC.slotIdx = savedSlot;

        for (let i = 0; i < 3; i++) {
          const ws16 = PacketWriter.withOpcode(16, 2); ws16.u8(1); ws16.str("   \t  ");
          c.chClient.send(ws16);
          const ws20 = PacketWriter.withOpcode(20, 2); ws20.str("p83_a"); ws20.str("   ");
          c.chClient.send(ws20);
        }
        await drainOps(c.chClient);
        expect(await pingSync(a.chClient, 834)).not.toContain(20);
        // Real message still succeeds because whitespace-only packets did NOT consume the 1-msg window
        const ok16 = PacketWriter.withOpcode(16, 2); ok16.u8(1); ok16.str("real-msg");
        c.chClient.send(ok16);
        const p20 = (await a.chClient.waitOpcode(20, 1000)).reader;
        expect(p20.str()).toContain("real-msg");
        // Second real message IS now throttled (maxChatPerWindow=1)
        const dup16 = PacketWriter.withOpcode(16, 2); dup16.u8(1); dup16.str("throttled");
        c.chClient.send(dup16);
        await drainOps(c.chClient);
        expect(await pingSync(a.chClient, 835)).not.toContain(20);
      } finally {
        a.chClient.close();
        b.chClient.close();
        c.chClient.close();
        ex.chClient.close();
      }
    } finally {
      srv83.stop();
    }
  });

  test("100) Phase 84: duplicate equipped+unequipped consumables (CS 4/287/310/315/377/383), CS 295/65/43 write+quota dedup, Square bomb slot recycle & blank CS 371, kickDuplicateSessions pending cleanup", async () => {
    const srv84 = await startBnbServer(
      loadConfig({
        dbPath: ":memory:",
        loginPort: 0,
        loginUdpPort: 0,
        channelPort: 0,
        shopPort: 0,
        squarePort: 0,
        udpRelayPort: 0,
        rateLimits: {
          chatWindowMs: 60_000,
          maxChatPerWindow: 1,
          maxInvitesPerWindow: 0,
          socialWindowMs: 60_000,
          maxMemosPerWindow: 2,
        },
      }),
    );
    const pingSync = async (cli: TestClient, seq = 84): Promise<number[]> => {
      const p = PacketWriter.withOpcode(13, 2);
      p.u32(seq);
      cli.send(p);
      const ops: number[] = [];
      for (let i = 0; i < 60; i++) {
        const pkt = await cli.nextPacket(1000);
        if (pkt.opcode === 18) break;
        ops.push(pkt.opcode);
      }
      return ops;
    };
    const connectLogin = async (user: string, pass: string): Promise<TestClient> => {
      const lc = await TestClient.open(srv84.ports.loginTcp);
      const auth = PacketWriter.withOpcode(2, 2);
      auth.u8(1);
      auth.encStr(user, 0x11223344);
      auth.encStr(pass, 0x44332211);
      lc.send(auth);
      expect((await lc.waitOpcode(4, 1000)).reader.u8()).toBe(0);
      await lc.waitOpcode(10, 1000);
      return lc;
    };
    const connectSquare = async (nick: string, authKey: number): Promise<TestClient> => {
      const sc = await TestClient.open(srv84.ports.squareTcp);
      const auth = PacketWriter.withOpcode(6, 2);
      auth.u8(1); auth.str(nick); auth.u32(authKey);
      sc.send(auth);
      await sc.waitOpcode(327, 1000);
      return sc;
    };
    try {
      const renameId = srv84.world.getShopItemIdsByRole("rename_card")[0]!;
      const gachaId = srv84.world.getShopItemIdsByRole("gacha_ticket")[0]!;
      const hammerId = srv84.world.getShopItemIdsByRole("egg_hammer")[0]!;
      const markId = srv84.world.getShopItemIdsByRole("guild_mark")[0]!;
      const limitId = srv84.world.getShopItemIdsByRole("guild_limit")[0]!;

      // 1) C->S 4 authenticated TW Beanfun rename: rejects equipped-only card, prefers unequipped duplicate
      const lcR = await connectLogin("p84_r", "pw1234");
      const chR = srv84.db.getCharacterByNickname("p84_r")!;
      let lcDupe: TestClient | null = null;
      let sq1: TestClient | null = null;
      let sqKeep: TestClient | null = null;
      let sq2: TestClient | null = null;
      const a = await loginAndEnterChannel(srv84, "p84_a", "pw1234", 1);
      const k = await loginAndEnterChannel(srv84, "p84_k", "pw1234", 1);
      const b = await loginAndEnterChannel(srv84, "p84_b", "pw1234", 1);
      try {
        const eqR = srv84.db.addInventoryItem(chR.id, renameId, 1, 0);
        srv84.db.updateInventoryEquip(chR.id, eqR.uid, 0);
        const r4Fail = PacketWriter.withOpcode(4, 2);
        r4Fail.u8(1); r4Fail.str("p84_r_new"); r4Fail.u8(0);
        lcR.send(r4Fail);
        expect((await lcR.waitOpcode(6, 1000)).reader.u8()).toBe(1);
        expect(srv84.db.getCharacterById(chR.id)!.nickname).toBe("p84_r");
        expect(srv84.db.getInventoryItem(chR.id, eqR.uid)).not.toBeNull();

        const unR = srv84.db.addInventoryItem(chR.id, renameId, 1, 0);
        const r4Ok = PacketWriter.withOpcode(4, 2);
        r4Ok.u8(1); r4Ok.str("p84_r_new"); r4Ok.u8(0);
        lcR.send(r4Ok);
        expect((await lcR.waitOpcode(6, 1000)).reader.u8()).toBe(0);
        expect(srv84.db.getCharacterById(chR.id)!.nickname).toBe("p84_r_new");
        expect(srv84.db.getInventoryItem(chR.id, eqR.uid)).not.toBeNull(); // equipped preserved
        expect(srv84.db.getInventoryItem(chR.id, unR.uid)).toBeNull(); // unequipped consumed

        // 2) Duplicate equipped+unequipped consumables across CS 287, 310, 315, 377, 383
        const chA = srv84.db.getCharacterByNickname("p84_a")!;
        const guild = srv84.db.createGuild(chA.id, "P84Guild", "intro", "notice", "P84")!;
        const origLimit = guild.member_limit;
        const origCash = srv84.db.getAccountById(chA.account_id)!.cash_balance;
        srv84.world.syncCharacterCache(chA.id);

        // 2a) CS 287 rename_card
        const eqRen = srv84.db.addInventoryItem(chA.id, renameId, 1, 0);
        srv84.db.updateInventoryEquip(chA.id, eqRen.uid, 0);
        const ren1 = PacketWriter.withOpcode(287, 2); ren1.u8(0); ren1.str("p84_a2");
        a.chClient.send(ren1);
        expect((await a.chClient.waitOpcode(213, 1000)).reader.u8()).toBe(0);
        const unRen = srv84.db.addInventoryItem(chA.id, renameId, 1, 0);
        const ren2 = PacketWriter.withOpcode(287, 2); ren2.u8(0); ren2.str("p84_a2");
        a.chClient.send(ren2);
        expect((await a.chClient.waitOpcode(213, 1000)).reader.u8()).toBe(1);
        expect(srv84.db.getCharacterById(chA.id)!.nickname).toBe("p84_a2");
        expect(srv84.db.getInventoryItem(chA.id, eqRen.uid)).not.toBeNull();
        expect(srv84.db.getInventoryItem(chA.id, unRen.uid)).toBeNull();

        // 2b) CS 310 gacha_ticket (no Cash fallback on equipped-only; uses unequipped when both exist)
        const eqG = srv84.db.addInventoryItem(chA.id, gachaId, 1, 0);
        srv84.db.updateInventoryEquip(chA.id, eqG.uid, 1);
        const g1 = PacketWriter.withOpcode(310, 2); g1.u32(gachaId);
        a.chClient.send(g1);
        expect((await a.chClient.waitOpcode(255, 1000)).reader.u8()).toBe(0);
        expect(srv84.db.getAccountById(chA.account_id)!.cash_balance).toBe(origCash);
        const unG = srv84.db.addInventoryItem(chA.id, gachaId, 1, 0);
        const g2 = PacketWriter.withOpcode(310, 2); g2.u32(gachaId);
        a.chClient.send(g2);
        expect((await a.chClient.waitOpcode(255, 1000)).reader.u8()).toBe(1);
        expect(srv84.db.getAccountById(chA.account_id)!.cash_balance).toBe(origCash);
        expect(srv84.db.getInventoryItem(chA.id, eqG.uid)).not.toBeNull();
        expect(srv84.db.getInventoryItem(chA.id, unG.uid)).toBeNull();

        // 2c) CS 315 egg_hammer
        const eqH = srv84.db.addInventoryItem(chA.id, hammerId, 1, 0);
        srv84.db.updateInventoryEquip(chA.id, eqH.uid, 2);
        const h1 = PacketWriter.withOpcode(315, 2);
        h1.u8(0); h1.u32(1); h1.u32(hammerId); h1.u32(1); h1.u32(1);
        a.chClient.send(h1);
        expect((await a.chClient.waitOpcode(257, 1000)).reader.u8()).toBe(0);
        const unH = srv84.db.addInventoryItem(chA.id, hammerId, 1, 0);
        const h2 = PacketWriter.withOpcode(315, 2);
        h2.u8(0); h2.u32(1); h2.u32(hammerId); h2.u32(1); h2.u32(1);
        a.chClient.send(h2);
        expect((await a.chClient.waitOpcode(257, 1000)).reader.u8()).toBe(1);
        expect(srv84.db.getInventoryItem(chA.id, eqH.uid)).not.toBeNull();
        expect(srv84.db.getInventoryItem(chA.id, unH.uid)).toBeNull();

        // 2d) CS 377 guild_mark
        const eqM = srv84.db.addInventoryItem(chA.id, markId, 1, 0);
        srv84.db.updateInventoryEquip(chA.id, eqM.uid, 3);
        const m1 = PacketWriter.withOpcode(377, 2); m1.u32(markId); m1.u32(0x1234);
        a.chClient.send(m1);
        expect((await a.chClient.waitOpcode(353, 1000)).reader.u8()).toBe(27);
        const unM = srv84.db.addInventoryItem(chA.id, markId, 1, 0);
        const m2 = PacketWriter.withOpcode(377, 2); m2.u32(markId); m2.u32(0x1234);
        a.chClient.send(m2);
        expect((await a.chClient.waitOpcode(353, 1000)).reader.u8()).toBe(0);
        expect(srv84.db.getGuildById(guild.id)!.mark).toBe(0x1234);
        expect(srv84.db.getInventoryItem(chA.id, eqM.uid)).not.toBeNull();
        expect(srv84.db.getInventoryItem(chA.id, unM.uid)).toBeNull();

        // 2e) CS 383 guild_limit
        const eqL = srv84.db.addInventoryItem(chA.id, limitId, 1, 0);
        srv84.db.updateInventoryEquip(chA.id, eqL.uid, 4);
        const l1 = PacketWriter.withOpcode(383, 2); l1.u32(limitId);
        a.chClient.send(l1);
        expect((await a.chClient.waitOpcode(356, 1000)).reader.u8()).toBe(27);
        const unL = srv84.db.addInventoryItem(chA.id, limitId, 1, 0);
        const l2 = PacketWriter.withOpcode(383, 2); l2.u32(limitId);
        a.chClient.send(l2);
        expect((await a.chClient.waitOpcode(356, 1000)).reader.u8()).toBe(0);
        expect(srv84.db.getGuildById(guild.id)!.member_limit).toBeGreaterThan(origLimit);
        expect(srv84.db.getInventoryItem(chA.id, eqL.uid)).not.toBeNull();
        expect(srv84.db.getInventoryItem(chA.id, unL.uid)).toBeNull();

        // 3) CS 295 unchanged intro & CS 65 truncated + unchanged profile dedup & CS 43 post-complete skip
        await pingSync(a.chClient, 840);
        let profileWrites = 0;
        const origProf = srv84.db.updateCharacterProfile.bind(srv84.db);
        srv84.db.updateCharacterProfile = (cid, fields) => {
          profileWrites++;
          return origProf(cid, fields);
        };
        const u1 = PacketWriter.withOpcode(295, 2); u1.u8(0); u1.str("hello84");
        a.chClient.send(u1);
        for (let i = 0; i < 4; i++) {
          const dup = PacketWriter.withOpcode(295, 2); dup.u8(0); dup.str("hello84");
          a.chClient.send(dup); // unchanged -> no DB write, no burst consumed
        }
        for (let i = 0; i < 3; i++) {
          const trunc65 = PacketWriter.withOpcode(65, 2);
          trunc65.u8(0); trunc65.str("p84_a2"); trunc65.str("x"); trunc65.u8(0); trunc65.str("TW");
          // truncated before email/intro -> must NOT burn memo quota (remaining slot = 1 of 2)
          a.chClient.send(trunc65);
        }
        await pingSync(a.chClient, 841);
        expect(profileWrites).toBe(1);
        const curA = srv84.db.getCharacterById(chA.id)!;
        const same65 = PacketWriter.withOpcode(65, 2);
        same65.u8(0); same65.str(curA.nickname); same65.str(""); same65.u8(curA.gender);
        same65.str(curA.region); same65.u8(0); same65.str(curA.email); same65.str("hello84");
        a.chClient.send(same65);
        await a.chClient.waitOpcode(21, 1000); // quota still available -> reply sent
        expect(profileWrites).toBe(1); // unchanged fields skipped SQLite UPDATE!

        const qId = [...srv84.world.questMap.keys()][0]!;
        const qComp = PacketWriter.withOpcode(44, 2); qComp.u8(0); qComp.u32(qId); qComp.u32(0);
        a.chClient.send(qComp);
        await a.chClient.waitOpcode(248, 1000);
        let qWrites = 0;
        const origAdv = srv84.db.advanceQuest.bind(srv84.db);
        srv84.db.advanceQuest = (cid, q, st, comp) => {
          qWrites++;
          return origAdv(cid, q, st, comp);
        };
        const qPost = PacketWriter.withOpcode(43, 2); qPost.u8(0); qPost.u32(qId); qPost.u32(5);
        a.chClient.send(qPost);
        await a.chClient.waitOpcode(248, 1000);
        expect(qWrites).toBe(0); // already-completed quest skips redundant write

        // 4) Square leaveSquare detaches bomb ownership on recycled slotIdx + blank CS 371 skips chat burst
        sq1 = await connectSquare("p84_b", b.authKey);
        sqKeep = await connectSquare("p84_k", k.authKey);
        const sq1Sess = [...srv84.world.sessions].find((s) => !s.closed && s.service === "square" && s.primary?.authKey === b.authKey)!;
        const recycledSlot = sq1Sess.squareSlot;
        expect(recycledSlot).toBeGreaterThanOrEqual(0);
        for (let i = 0; i < 16; i++) {
          const bm = PacketWriter.withOpcode(369, 2);
          bm.u16(recycledSlot); bm.u32(i + 1); bm.u8(i % 10); bm.u8(2); bm.u8(0); bm.u8(1);
          sq1.send(bm);
          await sq1.waitOpcode(340, 1000);
        }
        await pingSync(sqKeep, 842);
        sq1.send(PacketWriter.withOpcode(368, 2)); // leaveSquare while sqKeep keeps timers armed
        await sqKeep.waitOpcode(331, 1000);
        expect(srv84.world.squareBombTimers.size).toBe(16);
        expect([...srv84.world.squareBombOwnerById.values()].filter((v) => v === recycledSlot).length).toBe(0);

        sq2 = await connectSquare("p84_a2", a.authKey);
        const sq2Sess = [...srv84.world.sessions].find((s) => !s.closed && s.service === "square" && s.primary?.authKey === a.authKey)!;
        // Simulate counter wrap recycling sq1's slotIdx while sq1's 16 bombs are still ticking
        const sp2 = srv84.world.squarePlayers.get(sq2Sess.squareSlot)!;
        srv84.world.squarePlayers.delete(sq2Sess.squareSlot);
        sp2.slotIdx = recycledSlot;
        sq2Sess.squareSlot = recycledSlot;
        srv84.world.squarePlayers.set(recycledSlot, sp2);
        await pingSync(sq2, 843);
        const bmNew = PacketWriter.withOpcode(369, 2);
        bmNew.u16(recycledSlot); bmNew.u32(99); bmNew.u8(1); bmNew.u8(1); bmNew.u8(0); bmNew.u8(1);
        sq2.send(bmNew);
        await sq2.waitOpcode(340, 1000); // NOT blocked by sq1's pending bombs!

        await pingSync(sqKeep, 844);
        for (let i = 0; i < 3; i++) {
          const blankBub = PacketWriter.withOpcode(371, 2); blankBub.u8(0); blankBub.str("  \t  ");
          sq2.send(blankBub);
        }
        await pingSync(sq2, 845);
        expect(await pingSync(sqKeep, 846)).not.toContain(25);
        const realBub = PacketWriter.withOpcode(371, 2); realBub.u8(0); realBub.str("hi-sq84");
        sq2.send(realBub);
        expect((await sqKeep.waitOpcode(25, 1000)).reader.str()).toBe("hi-sq84");
        const overBub = PacketWriter.withOpcode(371, 2); overBub.u8(0); overBub.str("throttled");
        sq2.send(overBub);
        await pingSync(sq2, 847);
        expect(await pingSync(sqKeep, 848)).not.toContain(25);

        // 5) kickDuplicateSessions clears pendingGuildInvite & pendingPkChallenges
        const sessA = [...srv84.world.sessions].find((s) => !s.closed && s.service === "channel" && s.primary?.character.id === chA.id)!;
        sessA.pendingGuildInvite = {
          guildId: guild.id,
          fromCharId: 999,
          fromName: "inviter",
          targetCharId: chA.id,
          targetName: "p84_a2",
          issuedAt: Date.now(),
        };
        sessA.pendingPkChallenges.add(7);
        lcDupe = await connectLogin("p84_a", "pw1234");
        await a.chClient.waitOpcode(14, 1000);
        expect(sessA.pendingGuildInvite).toBeNull();
        expect(sessA.pendingPkChallenges.size).toBe(0);
      } finally {
        lcR.close();
        lcDupe?.close();
        sq1?.close();
        sqKeep?.close();
        sq2?.close();
        a.chClient.close();
        k.chClient.close();
        b.chClient.close();
      }
    } finally {
      srv84.stop();
    }
  });
});
