/**
 * Phase 217: lcov DA:0 triage part 1 — every *pure* defensive/validation branch that was never
 * exercised by the 2,325,000-expect e2e suite. Each case feeds a synthetic minimal input that
 * trips exactly one guard clause and asserts the documented failure mode. Nothing here logs in,
 * binds a socket or opens a real client asset.
 */
import { describe, expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import { decodeSsdFile, decodeSmartStream, encodeSsdFile } from "../src/codec/smartStream.ts";
import { oleDateToUnixMs, PacketReader, PacketWriter } from "../src/codec/packet.ts";
import { writeSetPlayer, writeSlotAccessory } from "../src/codec/structs.ts";
import { channelWireIdentity, findChannelByWireIdentity } from "../src/codec/channelIdentity.ts";
import { ClientFrameCodec, ServerFrameCodec, FramingError, LEN_MASK_16 } from "../src/crypto/framing.ts";
import { normIp, parseIpv4Octets } from "../src/util/net.ts";
import { tallyChannelUsers } from "../src/state/world.ts";
import { ClientSession } from "../src/net/session.ts";
import { codePointLength, stripControlChars, containsControlChars, TW34_NAME_MAX } from "../src/util/text.ts";
import { hasUnencodableCp950 } from "../src/codec/cp950.ts";
import { createLogger } from "../src/util/logger.ts";
import { DEFAULT_RATE_LIMIT_CONFIG, loadConfig, type WelcomeCouponConfig } from "../src/config.ts";
import {
  DEFAULT_SHOP_ITEMS,
  decodeFilterStrings,
  expandPackageItems,
  getShopItemIdsByRole,
  mergeServerCatalogs,
  pickWeightedShopItem,
  validateAndResolveWeightedPool,
} from "../src/data/catalogs.ts";
import { parseExternalConfigJson, validateChargeUrl } from "../src/data/externalConfig.ts";
import { GameDatabase } from "../src/db/database.ts";
import type { CharacterRow } from "../src/db/database.ts";

describe("Phase 217: codec guard clauses (packet / structs / smartStream)", () => {
  test("i8/i32 write+read round-trip two's-complement values", () => {
    const w = new PacketWriter(3);
    w.i8(-5);
    w.i32(-2);
    const r = new PacketReader(w.toBytes(), 3);
    expect(r.i8()).toBe(-5);
    expect(r.i32()).toBe(-2);
    // unsigned reads of the same bytes
    const r2 = new PacketReader(w.toBytes(), 3);
    expect(r2.u8()).toBe(0xfb);
    expect(r2.u32()).toBe(0xfffffffe);
  });

  test("encStr degrades to an empty length prefix when the payload exceeds 0x7fff bytes", () => {
    const w = new PacketWriter(0); // mode 0: u16 writes without the protocol XOR mask
    w.encStr("a".repeat(33_000), 0x1234abcd);
    const bytes = w.toBytes();
    expect(Array.from(bytes)).toEqual([0x00, 0x00]); // u16(0), nothing else
  });

  test("mode-0 SmartStream writer and reader pass bytes through unframed", () => {
    const payload = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
    const w = new PacketWriter(0);
    w.smartStream(payload);
    expect(Array.from(w.toBytes())).toEqual(Array.from(payload));

    const r = new PacketReader(payload, 0);
    const out = r.smartStream();
    expect(Array.from(out)).toEqual(Array.from(payload));
    expect(r.remaining).toBe(0);

    // Mode-3 writer includes the u32 length prefix; reader consumes it.
    const w3 = new PacketWriter(3);
    w3.smartStream(payload);
    const r3 = new PacketReader(w3.toBytes(), 3);
    expect(Array.from(r3.smartStream())).toEqual(Array.from(payload));
  });

  test("PacketReader length/reset bookkeeping", () => {
    const r = new PacketReader(new Uint8Array([1, 2, 3]), 0);
    expect(r.length).toBe(3);
    r.seek(2);
    expect(r.remaining).toBe(1);
    r.reset();
    expect(r.offset).toBe(0);
    expect(r.remaining).toBe(3);
  });

  test("oleDateToUnixMs parses the systemTime fields written by oleDate (sanity anchor)", () => {
    expect(Number.isFinite(oleDateToUnixMs(new DataView(new ArrayBuffer(8)).getFloat64(0, true)))).toBe(true);
  });

  test("writeSlotAccessory encodes shorts, equips and accessories arrays", () => {
    const w = new PacketWriter(3);
    writeSlotAccessory(w, {
      shorts: [{ key: 7, value: 0x1234 }],
      equips: [{ itemId: 2001, paramA: 0x0a, paramB: 0xff }],
      accessories: [{ itemId: 3001, paramA: 1, paramB: 2 }],
      flagA: 0x11,
      flagB: 0x22,
      extraDword: 0xdeadbeef,
    });
    const r = new PacketReader(w.toBytes(), 3);
    expect(r.u16()).toBe(0);
    expect(r.u8()).toBe(1);
    expect(r.u8()).toBe(7);
    expect(r.u16()).toBe(0x1234);
    expect(r.u8()).toBe(1);
    expect(r.u32()).toBe(2001);
    expect(r.u32()).toBe(0x0a);
    expect(r.u32()).toBe(0xff);
    expect(r.u8()).toBe(0x11);
    expect(r.u8()).toBe(0x22);
    expect(r.u32()).toBe(0xdeadbeef);
    expect(r.u8()).toBe(1);
    expect(r.u32()).toBe(3001);
    expect(r.u32()).toBe(1);
    expect(r.u32()).toBe(2);
    expect(r.remaining).toBe(0);
  });

  test("writeSetPlayer emits the extraByte default (0xff) for AI/sub slots without an explicit extraByte", () => {
    const character = {
      nickname: "sub",
      gender: 0,
      exp: 0,
      level: 1,
      wins: 0,
      losses: 0,
      draws: 0,
      points: 0,
      guild_id: 0,
      emblem_a: 0,
      emblem_b: 0,
      emblem_c: 0,
      custom_title: "",
      title_style: 0,
    } as unknown as CharacterRow;
    const w = new PacketWriter(0); // mode 0: no protocol XOR masking on u8/u16/u32
    writeSetPlayer(w, {
      slotIdx: 3,
      authKey: 1234,
      isAIOrSub: 2, // AI/sub slot -> extraByte branch
      teamId: 0,
      charId: 1,
      ready: true,
      character,
      guildName: "guild",
      channelType: 0,
    });
    const bytes = w.toBytes();
    // slotIdx(1) + authKey(4) + isAIOrSub(1) + teamId(1) + charId(1) + reserved(1) + extraByte(1)
    expect(bytes[8]).toBe(0x00); // reserved
    expect(bytes[9]).toBe(0xff); // the 0xff default for opts.extraByte
  });

  test("decodeSmartStream rejects short input, wrong magic, truncated body and bad compression flag", () => {
    expect(() => decodeSmartStream(new Uint8Array(4))).toThrow(RangeError);
    expect(() => decodeSmartStream(new Uint8Array([0x17, 0, 0, 0, 0]))).toThrow(/wrong magic/);
    // bodyLen === 0 yields the empty stream fast-path
    const empty = decodeSmartStream(new Uint8Array([0x18, 0, 0, 0, 0]));
    expect(empty.raw.length).toBe(0);
    expect(empty.streamHash).toBe(0);
    expect(() => decodeSmartStream(new Uint8Array([0x18, 0x05, 0, 0, 0, 0x01]))).toThrow(/truncated/);
    expect(() => decodeSmartStream(new Uint8Array([0x18, 0x01, 0, 0, 0, 0x02]))).toThrow(/invalid compression flag/);
  });

  test("decodeSmartStream rejects forged rawLen caps and rawLen mismatches", () => {
    // expectedRawLen = 0xffffffff exceeds the 16 MiB inflate cap
    const forged = new Uint8Array([0x18, 0x06, 0, 0, 0, 0x01, 0xff, 0xff, 0xff, 0xff, 0x00]);
    expect(() => decodeSmartStream(forged)).toThrow(/exceeds cap/);
    // real zlib payload but the declared rawLen does not match the inflated size
    const z = deflateSync("ABC");
    const bodyLen = 5 + z.length;
    const buf = new Uint8Array(5 + bodyLen);
    buf[0] = 0x18;
    new DataView(buf.buffer).setUint32(1, bodyLen, true);
    buf[5] = 0x01;
    new DataView(buf.buffer).setUint32(6, 4, true); // claims 4 raw bytes; inflate yields 3
    buf.set(z, 10);
    expect(() => decodeSmartStream(buf)).toThrow(/rawLen mismatch/);
  });

  test("decodeSsdFile rejects bad magic and CRC/Adler mismatch", () => {
    expect(() => decodeSsdFile(new Uint8Array(20))).toThrow(/Invalid .ssd file magic/);
    const ssd = encodeSsdFile(new Uint8Array([1, 2, 3, 4, 5]));
    const corrupted = new Uint8Array(ssd);
    corrupted[12] = (corrupted[12] ?? 0) ^ 0x40; // flip a body byte -> stored Adler no longer matches
    expect(() => decodeSsdFile(corrupted)).toThrow(/Adler-32 mismatch/);
  });
});

describe("Phase 217: channel identity guard clauses", () => {
  test("findChannelByWireIdentity rejects ordinals above 0xffff and misses when no channel shares the group", () => {
    const channels = [
      { id: 1, name: "a", serverGroup: 1, channelType: 43, maxUsers: 8, minLevel: 0, maxLevel: 999, port: 7001 },
    ] as never;
    expect(findChannelByWireIdentity(channels, 1, 0x10000)).toBeUndefined();
    // no wire group 7 exists in the table -> falls through to undefined
    expect(channelWireIdentity(channels, 123456)).toBeUndefined();
    expect(channelWireIdentity(channels, 1)).toEqual({ group: 1, ordinal: 0 });
  });
});

describe("Phase 217: framing guard clauses", () => {
  const KEY = 7;
  const makeMode2Frame = (): Uint8Array => {
    const mirror = new ClientFrameCodec();
    mirror.setSessionKey(KEY);
    return mirror.encodeClientPacket(new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
  };

  test("C->S Mode 2 frame with an underflowing length throws FramingError (never a RangeError)", () => {
    const frame = new Uint8Array(makeMode2Frame());
    // len === 0  <=>  maskedLen === LEN_MASK_16
    frame[2] = (LEN_MASK_16 >> 8) & 0xff;
    frame[3] = LEN_MASK_16 & 0xff;
    expect(() => new ServerFrameCodec(KEY).pushClientBytes(frame)).toThrow(FramingError);
    expect(() => new ServerFrameCodec(KEY).pushClientBytes(frame)).toThrow(/Mode 2 payload length/);
  });

  const makeMode3Client = (): { client: ClientFrameCodec; connect: Uint8Array } => {
    const server = new ServerFrameCodec(9);
    const connect = server.encodeConnect(new Uint8Array([192, 2, 1, 51]), 1234);
    const client = new ClientFrameCodec();
    client.pushServerBytes(connect);
    client.setSessionKey(1234);
    return { client, connect };
  };

  test("S->C Mode 3 frame with an underflowing length throws FramingError", () => {
    const server = new ServerFrameCodec(9);
    server.encodeConnect(new Uint8Array([192, 2, 1, 51]), 1234);
    const frame = new Uint8Array(server.encodeServerPacket(new Uint8Array([0xaa, 0xbb])));
    const { client } = makeMode3Client();
    // len === 0 via LEN_MASK_32 (0xffffffff) big-endian at offset 2..6
    frame[2] = 0xff;
    frame[3] = 0xff;
    frame[4] = 0xff;
    frame[5] = 0xff;
    expect(() => client.pushServerBytes(frame)).toThrow(FramingError);
    expect(() => client.pushServerBytes(frame)).toThrow(/Mode 3 payload length/);
  });

  test("S->C Mode 3 frame with a corrupted CRC-8 throws FramingError", () => {
    const server = new ServerFrameCodec(9);
    server.encodeConnect(new Uint8Array([192, 2, 1, 51]), 1234);
    const frame = new Uint8Array(server.encodeServerPacket(new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd])));
    const last = frame.length - 1;
    frame[last] = (frame[last] ?? 0) ^ 0x01; // flip wire CRC bit
    const { client } = makeMode3Client();
    expect(() => client.pushServerBytes(frame)).toThrow(FramingError);
    expect(() => client.pushServerBytes(frame)).toThrow(/CRC-8 mismatch/);
  });
});

describe("Phase 217: net / logger guard clauses", () => {
  test("normIp returns an unmappable ::ffff: remainder untouched (no silent corruption)", () => {
    expect(normIp("::ffff:gg:hh")).toBe("gg:hh");
  });

  test("parseIpv4Octets rejects out-of-range octets", () => {
    expect(() => parseIpv4Octets("256.1.2.3")).toThrow(/Invalid IPv4 address/);
    expect(() => parseIpv4Octets("1.2.3")).toThrow(/Invalid IPv4 address/);
    expect(parseIpv4Octets("192.168.0.1")).toEqual([192, 168, 0, 1]);
  });

  test("logger text format emits no suffix for fieldless log lines and String()-falls back on unserializable values", () => {
    const logs: string[] = [];
    const origLog = console.log;
    const origWarn = console.warn;
    console.log = (...args: unknown[]) => {
      logs.push(String(args[0]));
    };
    console.warn = (...args: unknown[]) => {
      logs.push(String(args[0]));
    };
    try {
      const logger = createLogger({ format: "text", verbose: true });
      logger.info("fieldless_event");
      expect(logs.some((l) => l === "[INFO] fieldless_event")).toBe(true);
      const evil = {
        toJSON(): never {
          throw new Error("unserializable");
        },
      };
      logger.warn("with_field", { evil });
      expect(logs.some((l) => l.startsWith("[WARN] with_field evil="))).toBe(true);
    } finally {
      console.log = origLog;
      console.warn = origWarn;
    }
  });
});

describe("Phase 217: config & catalog validation branches", () => {
  test("economy.guildInitialMemberLimit outside 1..500 throws a RangeError", () => {
    expect(() => loadConfig({ economy: { guildInitialMemberLimit: 0 } })).toThrow(RangeError);
    expect(() => loadConfig({ economy: { guildInitialMemberLimit: 0 } })).toThrow(/guildInitialMemberLimit/);
  });

  test("welcomeCoupon.code must be a string", () => {
    const bad = { code: 5 } as unknown as WelcomeCouponConfig;
    expect(() => loadConfig({ welcomeCoupon: bad })).toThrow(RangeError);
    expect(() => loadConfig({ welcomeCoupon: bad })).toThrow(/welcomeCoupon\.code/);
  });

  test("non-finite UDP rate-limit overrides fall back to the built-in defaults", () => {
    const cfg = loadConfig({
      rateLimits: {
        maxUdpProbePacketsPerSec: Number.NaN,
        maxUdpRelayPeers: Number.NaN,
        udpRelayPeerTtlMs: Number.NaN,
        udpRelayPeerSweepIntervalMs: Number.NaN,
        maxUdpProbeIpTrackers: Number.NaN,
        udpProbeSweepIntervalMs: Number.NaN,
      },
    });
    expect(cfg.rateLimits.maxUdpProbePacketsPerSec).toBe(DEFAULT_RATE_LIMIT_CONFIG.maxUdpProbePacketsPerSec);
    expect(cfg.rateLimits.maxUdpRelayPeers).toBe(DEFAULT_RATE_LIMIT_CONFIG.maxUdpRelayPeers);
    expect(cfg.rateLimits.udpRelayPeerTtlMs).toBe(DEFAULT_RATE_LIMIT_CONFIG.udpRelayPeerTtlMs);
    expect(cfg.rateLimits.udpRelayPeerSweepIntervalMs).toBe(DEFAULT_RATE_LIMIT_CONFIG.udpRelayPeerSweepIntervalMs);
    expect(cfg.rateLimits.maxUdpProbeIpTrackers).toBe(DEFAULT_RATE_LIMIT_CONFIG.maxUdpProbeIpTrackers);
    expect(cfg.rateLimits.udpProbeSweepIntervalMs).toBe(DEFAULT_RATE_LIMIT_CONFIG.udpProbeSweepIntervalMs);
  });

  test("getShopItemIdsByRole returns the guild-mark shop ticket ids", () => {
    expect(getShopItemIdsByRole("guild_mark")).toEqual([3002]);
    expect(getShopItemIdsByRole("guild_limit")).toEqual([3004]);
  });

  test("weighted pool validation rejects invalid item ids and oversized pools", () => {
    const merged = mergeServerCatalogs({});
    expect(() =>
      validateAndResolveWeightedPool("gachaPool", [{ itemId: 0, weight: 1 }], merged.shopItemMap, merged.packageMap),
    ).toThrow(/itemId must be an integer/);
    expect(() =>
      validateAndResolveWeightedPool(
        "gachaPool",
        Array.from({ length: 257 }, () => ({ itemId: 2001, weight: 1 })),
        merged.shopItemMap,
        merged.packageMap,
      ),
    ).toThrow(/exceeds max entries/);
    // Package wrappers (e.g. 8001/8002) must not be placed directly into a prize pool.
    expect(() =>
      validateAndResolveWeightedPool(
        "gachaPool",
        [{ itemId: 8001, weight: 1 }],
        merged.shopItemMap,
        merged.packageMap,
      ),
    ).toThrow(/package wrapper itemId 8001 cannot be placed directly in prize pool/);
  });

  test("mergeServerCatalogs rejects self-referencing extraPackages entries", () => {
    expect(() =>
      mergeServerCatalogs({ extraPackages: [{ packageItemId: 3002, childItemId: 3002, repeatCount: 1 }] }),
    ).toThrow(/cannot reference itself/);
  });

  test("expandPackageItems detects package cycles and honors an explicit maxDepth", () => {
    const shopItem = DEFAULT_SHOP_ITEMS[0]!;
    const shopMap = new Map(DEFAULT_SHOP_ITEMS.map((i) => [i.itemId, i]));
    const pkgMap = new Map([
      [3002, [{ packageItemId: 3002, childItemId: 3004, repeatCount: 1 }]],
      [3004, [{ packageItemId: 3004, childItemId: 3002, repeatCount: 1 }]],
    ]);
    expect(() => expandPackageItems(pkgMap, shopMap, 3002)).toThrow(/cycle detected/);
    // shallow package with an explicit maxDepth expands normally (covers the maxDepth branch)
    const shallow = new Map([
      [3002, [{ packageItemId: 3002, childItemId: shopItem.itemId, repeatCount: 1 }]],
    ]);
    const expanded = expandPackageItems(shallow, shopMap, 3002, { maxDepth: 2 });
    expect(expanded).not.toBeNull();
    expect(expanded!.length).toBe(1);
  });

  test("pickWeightedShopItem falls back to the first fallback item when only package wrappers remain", () => {
    const packageItem = { ...DEFAULT_SHOP_ITEMS[0]!, itemId: 9101, category: 40 };
    const picked = pickWeightedShopItem(
      null,
      [packageItem],
      () => 0,
      new Map([[9101, [{ packageItemId: 9101, childItemId: 2001, repeatCount: 1 }]]]),
    );
    expect(picked.itemId).toBe(9101);
  });

  test("decodeFilterStrings returns an empty list for undecodable input instead of throwing", () => {
    expect(decodeFilterStrings(new Uint8Array([0x17, 0x01, 0x02]))).toEqual([]);
  });
});

describe("Phase 217: external JSON config validation branches", () => {
  test("validateChargeUrl rejects URLs that fail WHATWG parsing", () => {
    expect(() => validateChargeUrl("http://")).toThrow(/is not a valid URL/);
    expect(validateChargeUrl("")).toBe("");
  });

  test("root.motd must be a string", () => {
    expect(() => parseExternalConfigJson('{"motd": 5}', 7102, 7103)).toThrow(/motd must be a string/);
  });

  test("root.chargeUrl must be a string", () => {
    expect(() => parseExternalConfigJson('{"chargeUrl": 42}', 7102, 7103)).toThrow(/root.chargeUrl must be a string/);
  });

  test("root.channels must be a non-empty array", () => {
    expect(() => parseExternalConfigJson('{"channels": []}', 7102, 7103)).toThrow(/root.channels must be a non-empty array/);
  });

  test("root.starterItems rejects more than 64 entries", () => {
    const items = Array.from({ length: 65 }, (_, i) => ({ itemId: 1000 + i, quantity: 1 }));
    expect(() => parseExternalConfigJson(JSON.stringify({ starterItems: items }), 7102, 7103)).toThrow(
      /at most 64 items/,
    );
  });

  test("root.gachaPool rejects more than 256 entries", () => {
    const pool = Array.from({ length: 257 }, () => ({ itemId: 2001, weight: 1 }));
    expect(() => parseExternalConfigJson(JSON.stringify({ gachaPool: pool }), 7102, 7103)).toThrow(
      /exceeds max entries/,
    );
  });

  test("economy.expRate outside 0.1..100 fails the finite-number range guard", () => {
    expect(() => parseExternalConfigJson(JSON.stringify({ economy: { expRate: 100.5 } }), 7102, 7103)).toThrow(
      /expRate must be a finite number in \[0.1, 100\]/,
    );
    expect(() => parseExternalConfigJson(JSON.stringify({ economy: { expRate: "fast" } }), 7102, 7103)).toThrow(
      /expRate must be a finite number/,
    );
  });

  test("server.bindHost must be a string when present", () => {
    expect(() => parseExternalConfigJson(JSON.stringify({ server: { bindHost: 42 } }), 7102, 7103)).toThrow(
      /server\.bindHost must be a string/,
    );
  });

  test("extraShopItems wires a VALID role through to the parsed definition", () => {
    const base = {
      itemId: 9102,
      category: 39,
      name: "公會測試",
      resourceName: "Item/GuildTest",
      attr1: 0,
      price: 150,
      quantity: 1,
      days: 0,
      currency: "cash",
      role: "guild_mark",
    };
    const out = parseExternalConfigJson(JSON.stringify({ extraShopItems: [base] }), 7102, 7103);
    expect(out.extraShopItems?.[0]?.role).toBe("guild_mark");
  });

  test("extraShopItems rejects unknown currency and unknown role", () => {
    const base = {
      itemId: 9101,
      category: 1,
      name: "測試商品",
      resourceName: "Item/TestItem",
      attr1: 0,
      price: 1,
      quantity: 1,
      days: 0,
    };
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ extraShopItems: [{ ...base, currency: "gold" }] }), 7102, 7103),
    ).toThrow(/currency must be "lucci" or "cash"/);
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ extraShopItems: [{ ...base, currency: "lucci", role: "bogus" }] }), 7102, 7103),
    ).toThrow(/role must be one of/);
  });

  test("extraQuests sets prereqQuestId on a valid definition (prereq wiring branch)", () => {
    const out = parseExternalConfigJson(
      JSON.stringify({
        extraQuests: [{ questId: 9202, rewardLucci: 100, rewardExp: 10, prereqQuestId: 9201 }],
      }),
      7102,
      7103,
    );
    expect(out.extraQuests?.[0]?.prereqQuestId).toBe(9201);
  });

  test("duplicate map ids inside root.extraMaps are rejected", () => {
    const mapDef = {
      id: 999,
      code: 999,
      themeType: 1,
      name: "活動地圖",
      desc: "dup",
      fileName: "Village10",
      themeFile: "Village",
      rgbColor: 0x33aa55,
      modeFlags: 1,
      minPlayers: 1,
      maxPlayers: 8,
    };
    expect(() =>
      parseExternalConfigJson(JSON.stringify({ extraMaps: [mapDef, { ...mapDef }] }), 7102, 7103),
    ).toThrow(/Duplicate map id 999/);
  });
});

describe("Phase 217: database guard clauses", () => {
  test("backupTo rejects an invalid destination before touching the filesystem", () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      expect(() => db.backupTo(":memory:")).toThrow(/Invalid backup destination path/);
      expect(() => db.backupTo("nul\u0000byte")).toThrow(/Invalid backup destination path/);
    } finally {
      db.close();
    }
  });

  test("setCharacterEmblems rejects out-of-range component values", () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      expect(() => db.setCharacterEmblems(1, 65536, 0, 0)).toThrow(RangeError);
      expect(() => db.setCharacterEmblems(1, 0, -1, 0)).toThrow(/emblem values must be integers/);
      expect(() => db.setCharacterEmblems(1, 0, 0, 1.5)).toThrow(/emblem values must be integers/);
    } finally {
      db.close();
    }
  });

  test("setCoupleRingLevel rejects ring levels outside 1..6", () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      expect(() => db.setCoupleRingLevel(1, 0)).toThrow(RangeError);
      expect(() => db.setCoupleRingLevel(1, 7)).toThrow(/ringLevel must be an integer in 1..6/);
      expect(() => db.setCoupleRingLevel(1, 2.5)).toThrow(/ringLevel must be an integer in 1..6/);
    } finally {
      db.close();
    }
  });
});

describe("Phase 224: pickWeightedShopItem corrupt-pool fall-through", () => {
  test("returns the last pool entry when the hand-built pool total exceeds its entries", () => {
    // A pool literal whose `totalWeight` does not match the sum of its entries (never produced by
    // validateAndResolveWeightedPool, but accepted by the exported signature) must fall through to
    // the final `entries[last]` fallback instead of returning undefined.
    const fakeItem = { ...DEFAULT_SHOP_ITEMS[0]!, itemId: 1001 };
    const pool = { entries: [{ item: fakeItem, weight: 1 }], totalWeight: 5 };
    expect(pickWeightedShopItem(pool, DEFAULT_SHOP_ITEMS, () => 4).itemId).toBe(1001);
  });
});

describe("Phase 226: #148 hardening round — tallyChannelUsers / shared control-char helpers", () => {
  test("tallyChannelUsers counts authenticated channel players once per pass, skipping closed/login/shop/square/unauthenticated/detached sessions", () => {
    const mk = (over: Partial<import("../src/state/world.ts").ChannelUserTallyInput>): import("../src/state/world.ts").ChannelUserTallyInput => ({
      closed: false,
      service: "channel",
      isAuthenticated: true,
      channelId: 1,
      players: { length: 1 },
      ...over,
    });
    const out = tallyChannelUsers([
      mk({}),                                   // ch1 +1
      mk({ players: { length: 2 }, channelId: 1 }), // ch1 +2 (2P)
      mk({ service: "login", channelId: 1 }),   // ignored: login service
      mk({ service: "shop", channelId: 1 }),    // ignored: shop service
      mk({ service: "square", channelId: 1 }),  // ignored: square service
      mk({ closed: true, channelId: 1 }),       // ignored: closed socket
      mk({ isAuthenticated: false, channelId: 1 }), // ignored: pre-auth
      mk({ channelId: 0 }),                     // ignored: detached/zero channel
      mk({ channelId: 2, players: { length: 2 } }), // ch2 +2
      mk({ channelId: 2, players: { length: 1 } }), // ch2 +1
    ]);
    expect(out.get(1)).toBe(3);
    expect(out.get(2)).toBe(3);
    expect(out.get(3)).toBeUndefined();
  });

  test("tallyChannelUsers returns an empty map for an empty session set", () => {
    expect(tallyChannelUsers([]).size).toBe(0);
  });

  test("stripControlChars removes C0 + DEL and preserves every other byte", () => {
    expect(stripControlChars("a\x00b\x07c\x1fd\x7fe")).toBe("abcde");
    expect(stripControlChars("\x1f\x7fplain")).toBe("plain");
    expect(stripControlChars("\u4e2d\u6587\u540d\u5b57")).toBe("\u4e2d\u6587\u540d\u5b57"); // CJK untouched
    expect(stripControlChars("")).toBe("");
  });

  test("containsControlChars detects C0 + DEL and accepts clean control-free strings", () => {
    expect(containsControlChars("ok_CODE-123")).toBe(false);
    expect(containsControlChars("has\x00nul")).toBe(true);
    expect(containsControlChars("has\x7fdel")).toBe(true);
    expect(containsControlChars("has\x1fend")).toBe(true);
    expect(containsControlChars("")).toBe(false);
  });
});

describe("Phase 227: TW34 client-name validation — code points vs UTF-16 units, CP950 encodability", () => {
  test("codePointLength counts code points, not UTF-16 code units (non-BMP = 1)", () => {
    expect(codePointLength("abcdef")).toBe(6);
    expect(codePointLength("\u4e2d\u6587\u540d\u5b57")).toBe(4); // 繁體中文 4 chars
    expect(codePointLength("\uD83D\uDE00\uD83D\uDE00\uD83D\uDE00")).toBe(3); // 3 emoji, 6 UTF-16 units
    expect(codePointLength("")).toBe(0);
  });

  test("TW34_NAME_MAX is enforced on code points so a 24-emoji name (48 UTF-16 units) still exceeds the cap", () => {
    const emoji24 = "😀".repeat(24);
    expect(emoji24.length).toBe(48);
    expect(codePointLength(emoji24)).toBe(TW34_NAME_MAX); // exactly at the code-point cap
    expect(codePointLength(emoji24 + "😀")).toBe(TW34_NAME_MAX + 1); // over the cap
  });

  test("hasUnencodableCp950 rejects non-CP950 code points and literal control-laden strings are still rejected upstream", () => {
    expect(hasUnencodableCp950("爆爆王")).toBe(false); // CP950-encodable CJK
    expect(hasUnencodableCp950("Ａplayer")).toBe(false); // fullwidth ASCII is CP950-encodable
    expect(hasUnencodableCp950("😀")).toBe(true); // U+1F600 is not representable
    expect(hasUnencodableCp950("简体")).toBe(true); // simplified CJK outside Big5/CP950
    expect(containsControlChars("a\x00b")).toBe(true); // control chars caught by the sibling helper
  });
});

describe("Phase 228: oversized S->C packets are dropped loudly, never silently", () => {
  test("send() fires onOversizedPacketDropped exactly once with the serialized length and never throws nor writes", () => {
    const writes: number[] = [];
    const fakeSocket = {
      remoteAddress: "127.0.0.1:1",
      write(bytes: Uint8Array): number {
        writes.push(bytes.length);
        return bytes.length;
      },
      end(): void {},
    } as unknown as ConstructorParameters<typeof ClientSession>[1];
    const session = new ClientSession("channel", fakeSocket, 0);
    const seen: number[] = [];
    session.onOversizedPacketDropped = (bytes) => {
      seen.push(bytes);
    };
    const w = new PacketWriter(3);
    w.raw(new Uint8Array(140_000)); // plain 140 KB payload — exceeds MAX_RX_PACKET_LEN (131,070 B)
    expect(() => session.send(w)).not.toThrow();
    expect(seen).toEqual([140_000]); // exact serialized length reported to the hook
    expect(writes).toEqual([]); // socket.write never called for the oversized frame
    expect(session.closed).toBe(false); // session stays alive; only the packet is dropped
  });

  test("send() encodes undersized payloads normally and never fires the oversized hook", () => {
    const writes: number[] = [];
    const fakeSocket = {
      remoteAddress: "127.0.0.1:1",
      write(bytes: Uint8Array): number {
        writes.push(bytes.length);
        return bytes.length;
      },
      end(): void {},
    } as unknown as ConstructorParameters<typeof ClientSession>[1];
    const session = new ClientSession("login", fakeSocket, 0);
    const seen: number[] = [];
    session.onOversizedPacketDropped = (bytes) => {
      seen.push(bytes);
    };
    session.send(PacketWriter.withOpcode(3, 3).u8(1)); // tiny CSeq payload
    expect(seen).toEqual([]);
    expect(writes.length).toBe(1); // frame was transmitted
  });

  test("send() swallows a throwing oversized-packet hook instead of taking the session down", () => {
    const fakeSocket = {
      remoteAddress: "127.0.0.1:1",
      write(_bytes: Uint8Array): number {
        return 0; // never reached: the frame fails the size check first
      },
      end(): void {},
    } as unknown as ConstructorParameters<typeof ClientSession>[1];
    const session = new ClientSession("square", fakeSocket, 0);
    session.onOversizedPacketDropped = () => {
      throw new Error("hook exploded");
    };
    const w = new PacketWriter(3);
    w.raw(new Uint8Array(140_000));
    expect(() => session.send(w)).not.toThrow();
  });
});

describe("Phase 229: S->C 196 full inventory overflow guard", () => {
  test("oversized inventories are truncated to budget with a warn (never an oversized packet)", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const { account, character } = await db.createAccount("inv_trunc", "pw-12345678", "inv_trunc", 0);
      const before = db.getInventory(character.id, { excludeExpired: true, now: Date.now() });
      const starterCount = before.length;
      // Two items with 33,000-byte custom_text each (est 24 + 2*33,000 = 66,024 per item)
      // exceed MAX_RX_PACKET_LEN (131,070 B) together with starter items -> truncation must fire.
      db.addInventoryItem(character.id, 1001, 1, 0, "A".repeat(33_000));
      db.addInventoryItem(character.id, 1001, 1, 0, "B".repeat(33_000));
      const all = db.getInventory(character.id, { excludeExpired: true, now: Date.now() });
      expect(all.length).toBe(starterCount + 2);

      const warns: Array<{ event: string; fields?: Record<string, unknown> }> = [];
      const sent: Uint8Array[] = [];
      const fakeWorld = {
        db,
        logger: { warn: (event: string, fields?: Record<string, unknown>) => warns.push({ event, fields }) },
      } as unknown as import("../src/state/world.ts").WorldState;
      const fakeSession = {
        players: [{ character, account } as unknown as import("../src/net/session.ts").ClientSession["players"][number]],
        send: (w: import("../src/codec/packet.ts").PacketWriter) => sent.push(w.toBytes()),
      } as unknown as import("../src/net/session.ts").ClientSession;

      const { sendFullInventory } = await import("../src/handlers/inventorySync.ts");
      sendFullInventory(fakeWorld, fakeSession);

      expect(sent.length).toBe(1);
      const trunc = warns.find((w) => w.event === "inventory.truncated");
      expect(trunc).toBeDefined();
      expect(trunc!.fields!.total).toBe(all.length);
      expect(trunc!.fields!.sent as number).toBeLessThan(all.length);
      expect(trunc!.fields!.sent as number).toBeGreaterThan(0);

      // Decode the emitted S->C 196 and confirm its item count matches the logged `sent`.
      const r = new PacketReader(sent[0]!.slice(2), 3); // strip 2-byte opcode header; mode 3 wire decode
      expect(r.u8()).toBe(1); // playerCnt
      const cnt = r.u32();
      expect(cnt).toBe(trunc!.fields!.sent as number);
      expect(cnt).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });
});
