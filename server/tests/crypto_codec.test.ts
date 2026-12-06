import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeCp950, encodeCp950 } from "../src/codec/cp950.ts";
import { oleDateToUnixMs, PacketReader, PacketWriter, unixMsToOleDate } from "../src/codec/packet.ts";
import { decodeSsdFile, decodeSmartStream, encodeSmartStream, SmartStreamReader, SmartStreamWriter } from "../src/codec/smartStream.ts";
import { buildConnectPayload, writeGameResultForMode } from "../src/codec/structs.ts";
import { ENC_STR_KEY_PASS, ENC_STR_KEY_USER } from "../src/config.ts";
import { adler32, crc8, crc32 } from "../src/crypto/crc.ts";
import { ClientFrameCodec, ServerFrameCodec } from "../src/crypto/framing.ts";
import {
  crossCheckMapsAgainstFxIndex,
  crossCheckShopItemsAgainstPacks,
  decryptPackEntry,
  decryptPackIndex,
  encryptPackIndex,
  inspectClientAssets,
  PACK_KEY_FX,
  PACK_KEY_TE,
  parseBomberAttr,
  parseItemAttr,
  parseMapGroup,
  parseMapHeader,
  parseObjectTableIndex,
  parsePackIndex,
  readAndVerifyPackEntry,
  verifyPackEntryCrc,
} from "../src/crypto/packArchive.ts";
import { S_DEC, S_ENC, sboxDec, sboxEnc } from "../src/crypto/sbox.ts";
import { xorCbcDecrypt, xorCbcEncrypt } from "../src/crypto/xorCbc.ts";
import {
  DEFAULT_MAPS,
  DEFAULT_SHOP_ITEMS,
  applyCompiledChatFilter,
  compileChatFilter,
  containsChatFilterMatch,
} from "../src/data/catalogs.ts";
import { decodeMtUdpFrame, encodeMtUdpFrame, LOGIN_PROBE_REQUEST, LOGIN_PROBE_RESPONSE } from "../src/net/udp.ts";
import { buildMultiSvrSsd, parseMultiSvrSsd } from "../src/tools/makeMultisvr.ts";

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(" ");
}

function fromHex(hex: string): Uint8Array {
  const parts = hex.trim().split(/\s+/);
  return new Uint8Array(parts.map((p) => Number.parseInt(p, 16)));
}

const REPO_ROOT = join(import.meta.dir, "..", "..");

describe("S-Box tables (CA.exe 0x008CE480 / 0x008CF480)", () => {
  test("exact lengths and SHA-256 digests", () => {
    expect(S_ENC.length).toBe(4096);
    expect(S_DEC.length).toBe(4096);
    const encHash = createHash("sha256").update(S_ENC).digest("hex");
    const decHash = createHash("sha256").update(S_DEC).digest("hex");
    expect(encHash).toBe("6eee0700c7096c57a992b1cf787e06d2b661cfb0fd8871c481e089c3a55fabfe");
    expect(decHash).toBe("89a66b67ca44457bc782c85cffff41abb45930c723983fd03bd9f2bc20b331d7");
  });

  test("all 16 tables are exact inverse bijections", () => {
    for (let key = 0; key < 16; key++) {
      for (let v = 0; v < 256; v++) {
        expect(sboxDec(key, sboxEnc(key, v))).toBe(v);
        expect(sboxEnc(key, sboxDec(key, v))).toBe(v);
      }
    }
  });
});

describe("Checksums (TV6, TV7, Adler-32)", () => {
  test("TV6: MSB-first CRC-32 (0x04C11DB7)", () => {
    const data = new TextEncoder().encode("123456789");
    expect(crc32(40, data)).toBe(0x38a36b66);
    expect(crc32(0, data)).toBe(0x89a1897f);
  });

  test("TV7: MSB-first CRC-8 (0x07) & MTUDPBase login probe", () => {
    expect(crc8(0, new Uint8Array([0x03, 0x00, 0x00]))).toBe(0xbd);
    expect(crc8(0, new Uint8Array([0x03, 0x00, 0x00, 0xbd]))).toBe(0x00);
    expect(crc8(0, new Uint8Array([0x03, 0x00, 0x05]))).toBe(0xa6);
    expect(crc8(0, new Uint8Array([0x03, 0x00, 0x02]))).toBe(0xb3);

    const req = encodeMtUdpFrame(new Uint8Array([0x00, 0x05]));
    const res = encodeMtUdpFrame(new Uint8Array([0x00, 0x02]));
    expect(toHex(req)).toBe(toHex(LOGIN_PROBE_REQUEST));
    expect(toHex(res)).toBe(toHex(LOGIN_PROBE_RESPONSE));
    expect(toHex(decodeMtUdpFrame(req)!)).toBe("00 05");
    expect(toHex(decodeMtUdpFrame(res)!)).toBe("00 02");

    // Corrupted byte fails CRC8 check
    const bad = req.slice();
    bad[2] = (bad[2] ?? 0) ^ 0x01;
    expect(decodeMtUdpFrame(bad)).toBeNull();
  });
});

describe("Wire Test Vectors (TV1..TV5)", () => {
  test("TV1: S->C Connect packet (Mode 0, initKey=0, seq=40, newKey=5, ver=34)", () => {
    const server = new ServerFrameCodec(0);
    const payload = buildConnectPayload({
      newSessionKey: 5,
      isLoginServer: true,
      serverMsg: "",
      url: "",
      dynImgVer: 0,
      patchFlag: false,
      ver1: 0,
      ver2: 34,
    });
    const wire = server.encodeConnect(payload, 5);
    expect(wire.length).toBe(23);
    expect(toHex(wire)).toBe(
      "69 00 14 00 00 00 00 22 00 00 00 05 00 00 01 00 00 00 00 00 00 00 00",
    );

    // Client decodes TV1 byte-for-byte
    const client = new ClientFrameCodec();
    const frames = client.pushServerBytes(wire);
    expect(frames.length).toBe(1);
    expect(frames[0]!.isConnect).toBe(true);
    const r = new PacketReader(frames[0]!.payload, 0);
    expect(r.u8()).toBe(0);
    expect(r.i16()).toBe(0);
    expect(r.i16()).toBe(34);
    expect(r.u32()).toBe(5);
    expect(r.str()).toBe("");
    expect(r.u8()).toBe(1);
  });

  test("TV2: C->S opcode 0 (Mode 2, sendSeq=40, key=5, 4x u32(0))", () => {
    const w = PacketWriter.withOpcode(0, 2);
    w.u32(0);
    w.u32(0);
    w.u32(0);
    w.u32(0);
    const plain = w.toBytes();
    expect(plain.length).toBe(18);
    expect(toHex(plain)).toBe(
      "a5 69 96 ca 53 95 96 ca 53 95 96 ca 53 95 96 ca 53 95",
    );

    const client = new ClientFrameCodec();
    // Receive TV1 first to establish sessionKey=5 WITHOUT resetting sendSeq (stays 40!)
    const server = new ServerFrameCodec(0);
    const connectWire = server.encodeConnect(
      buildConnectPayload({ newSessionKey: 5, isLoginServer: true }),
      5,
    );
    client.pushServerBytes(connectWire);
    client.setSessionKey(5);

    const wire = client.encodeClientPacket(plain);
    expect(wire.length).toBe(23);
    expect(toHex(wire)).toBe(
      "04 00 a5 7b 11 74 a3 99 27 8c 6a ef ee c3 9f 8b 0b 17 d5 27 00 00 ed",
    );

    // Server decodes TV2
    const decoded = server.pushClientBytes(wire);
    expect(decoded.length).toBe(1);
    expect(toHex(decoded[0]!)).toBe(toHex(plain));
  });

  test("TV3: S->C opcode 192 after Connect (Mode 3, seq=43, key=5, u8(0))", () => {
    const server = new ServerFrameCodec(0);
    server.encodeConnect(buildConnectPayload({ newSessionKey: 5, isLoginServer: true }), 5);

    const w = PacketWriter.withOpcode(192, 3);
    w.u8(0);
    const plain = w.toBytes();
    expect(toHex(plain)).toBe("a5 a9 5a");

    const wire = server.encodeServerPacket(plain);
    expect(wire.length).toBe(10);
    expect(toHex(wire)).toBe("7d 00 96 ca 53 96 12 b4 6f 03");

    // Client decodes TV3 via 1-byte-at-a-time drip feeding
    const client = new ClientFrameCodec();
    client.pushServerBytes(
      fromHex("69 00 14 00 00 00 00 22 00 00 00 05 00 00 01 00 00 00 00 00 00 00 00"),
    );
    client.setSessionKey(5);

    const got = [];
    for (let i = 0; i < wire.length; i++) {
      got.push(...client.pushServerBytes(wire.subarray(i, i + 1)));
    }
    expect(got.length).toBe(1);
    expect(toHex(got[0]!.payload)).toBe("a5 a9 5a");
  });

  test("TV4: WriteString('ABCDE') in Mode 1..3", () => {
    const w = new PacketWriter(2);
    w.str("ABCDE");
    expect(toHex(w.toBytes())).toBe("a5 6c d2 89 11 d4 1f");
    const r = new PacketReader(w.toBytes(), 2);
    expect(r.str()).toBe("ABCDE");
  });

  test("TV5: WriteEncString('test', 0x11223344) in Mode 1..3", () => {
    const w = new PacketWriter(2);
    w.encStr("test", ENC_STR_KEY_USER);
    expect(toHex(w.toBytes())).toBe("a5 6d ac 4b 64 36");
    const r = new PacketReader(w.toBytes(), 2);
    expect(r.encStr(ENC_STR_KEY_USER)).toBe("test");
  });

  test("XOR-CBC round-trip across arbitrary lengths 0..64", () => {
    for (let len = 0; len <= 64; len++) {
      const src = new Uint8Array(len);
      for (let i = 0; i < len; i++) src[i] = (i * 37 + 13) & 0xff;
      const enc = xorCbcEncrypt(src, ENC_STR_KEY_PASS);
      const dec = xorCbcDecrypt(enc, ENC_STR_KEY_PASS);
      expect(toHex(dec)).toBe(toHex(src));
    }
  });
});

describe("Packet codec types (u64 mask, CP950, OLE DATE, SYSTEMTIME)", () => {
  test("u64 XOR mask 0x0000000071B18589n (high 32 bits unchanged, low 32 bits XORed)", () => {
    const w = new PacketWriter(3);
    const val = 0x123456789abcdef0n;
    w.u64(val);
    const bytes = w.toBytes();
    const dv = new DataView(bytes.buffer, bytes.byteOffset, 8);
    expect(dv.getUint32(0, false)).toBe(0x12345678);
    expect(dv.getUint32(4, false)).toBe((0x9abcdef0 ^ 0x71b18589) >>> 0);
    const r = new PacketReader(bytes, 3);
    expect(r.u64()).toBe(val);
  });

  test("CP950 / Big5 Traditional Chinese strings", () => {
    const samples = ["爆爆王", "村莊 10", "繁體中文測試123", "藍寶 & 睏寶", ""];
    for (const s of samples) {
      expect(decodeCp950(encodeCp950(s))).toBe(s);
      const w = new PacketWriter(3);
      w.str(s);
      expect(new PacketReader(w.toBytes(), 3).str()).toBe(s);
    }
  });

  test("OLE Automation DATE float64 round-trip", () => {
    expect(unixMsToOleDate(0)).toBe(0);
    expect(oleDateToUnixMs(0)).toBe(0);
    const ms = Date.UTC(2026, 11, 5, 12, 30, 0);
    const w = new PacketWriter(3);
    w.oleDate(ms);
    const outMs = new PacketReader(w.toBytes(), 3).oleDate();
    expect(Math.abs(outMs - ms)).toBeLessThan(1000);
  });

  test("Windows SYSTEMTIME (16 B) round-trip", () => {
    const d = new Date(Date.UTC(2026, 11, 5, 8, 15, 30, 250));
    const w = new PacketWriter(3);
    w.systemTime(d);
    const st = new PacketReader(w.toBytes(), 3).systemTime();
    expect([...st]).toEqual([2026, 12, d.getUTCDay(), 5, 8, 15, 30, 250]);
  });
});

describe("SmartStream & real repository .ssd files", () => {
  test("decode all 4 original .ssd files without modifying them", () => {
    const multi = new Uint8Array(readFileSync(join(REPO_ROOT, "multisvr.ssd")));
    const dMulti = decodeSsdFile(multi);
    expect(multi.length).toBe(74);
    expect(dMulti.raw.length).toBe(116);
    expect(dMulti.fileAdler32).toBe(0xcf451835);
    expect(adler32(dMulti.encoded, 0)).toBe(0xcf451835);

    const entries = parseMultiSvrSsd(multi);
    expect(entries.length).toBe(16);
    expect(entries[0]).toEqual({ host: "210.208.92.71", port: 3838, groupIdx: 0 });
    expect(entries[1]).toEqual({ host: "210.208.92.72", port: 3838, groupIdx: 0 });
    expect(entries[8]).toEqual({ host: "210.208.92.71", port: 3848, groupIdx: 0 });

    const csys = decodeSsdFile(new Uint8Array(readFileSync(join(REPO_ROOT, "csysstr.ssd"))));
    expect(csys.raw.length).toBe(226599);

    const filt = decodeSsdFile(new Uint8Array(readFileSync(join(REPO_ROOT, "filterstr.ssd"))));
    expect(filt.raw.length).toBe(410);

    const fxd = decodeSsdFile(new Uint8Array(readFileSync(join(REPO_ROOT, "fxdynimginfo.ssd"))));
    expect(fxd.raw.length).toBe(281);
  });

  test("buildMultiSvrSsd round-trip and SmartStream streamHash", () => {
    const localSsd = buildMultiSvrSsd([
      { host: "127.0.0.1", port: 3838, groupIdx: 0 },
      { host: "192.168.1.10", port: 3848, groupIdx: 1 },
    ]);
    const parsed = parseMultiSvrSsd(localSsd);
    expect(parsed).toEqual([
      { host: "127.0.0.1", port: 3838, groupIdx: 0 },
      { host: "192.168.1.10", port: 3848, groupIdx: 1 },
    ]);

    const sw = new SmartStreamWriter();
    sw.u16(2);
    sw.str("自由頻道 1");
    sw.u32(0xdeadbeef);
    const enc = sw.finish(true);
    const dec = decodeSmartStream(enc.encoded);
    expect(dec.streamHash).toBe(enc.streamHash);
    expect(dec.streamHash).toBe(adler32(enc.encoded.subarray(5), 0));
    const sr = new SmartStreamReader(dec.raw);
    expect(sr.u16()).toBe(2);
    expect(sr.str()).toBe("自由頻道 1");
    expect(sr.u32()).toBe(0xdeadbeef);

    // Uncompressed path
    const rawEnc = encodeSmartStream(new Uint8Array([1, 2, 3]), false);
    expect(rawEnc.compressed).toBe(false);
    expect(toHex(decodeSmartStream(rawEnc.encoded).raw)).toBe("01 02 03");
  });
});

describe("Pack archive (.idx / .idd / .idd.zip) decoder (CA.exe sub_6FBE50 / sub_6FBEE0 / sub_6FD940)", () => {
  test("decryptPackIndex / encryptPackIndex round-trip across aligned & trailing lengths", () => {
    for (const len of [0, 1, 2, 3, 4, 5, 7, 12, 31, 64]) {
      const plain = new Uint8Array(len);
      for (let i = 0; i < len; i++) plain[i] = (i * 37 + 11) & 0xff;
      const enc = encryptPackIndex(plain, PACK_KEY_FX);
      const dec = decryptPackIndex(enc, PACK_KEY_FX);
      expect(dec).toEqual(plain);
    }
  });

  test("parsePackIndex supports legacy v0 format and rejects bad keys / invalid headers", () => {
    // Build minimal v0 index: count=1, name="A/B", off=10, size=20, key=0
    const nameBytes = encodeCp950("A/B");
    const buf = new Uint8Array(4 + 4 + nameBytes.length + 12);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, 1, true);
    dv.setUint32(4, nameBytes.length, true);
    buf.set(nameBytes, 8);
    const meta = 8 + nameBytes.length;
    dv.setUint32(meta, 10, true);
    dv.setUint32(meta + 4, 20, true);
    dv.setUint32(meta + 8, 0, true);

    const enc = encryptPackIndex(buf, PACK_KEY_TE);
    const idx = parsePackIndex(enc, PACK_KEY_TE);
    expect(idx.version).toBe(0);
    expect(idx.entries.length).toBe(1);
    expect(idx.byLowerName.get("a/b")).toEqual({ name: "A/B", offset: 10, size: 20, key: 0, crc: 0 });

    // Wrong key must throw
    expect(() => parsePackIndex(enc, PACK_KEY_FX)).toThrow();
    expect(() => parsePackIndex(new Uint8Array(2), PACK_KEY_FX)).toThrow();
  });

  test("verifyPackEntryCrc handles skip (crc=0), sentinel (crc=1), exact match, and mismatch", () => {
    const sample = new Uint8Array([1, 2, 3, 4, 5]);
    expect(verifyPackEntryCrc(sample, { key: 0x1234, crc: 0 })).toEqual({
      ok: true,
      skipped: true,
      expected: 0,
      actual: 0,
    });
    const exact = crc32(0x1234, sample);
    expect(verifyPackEntryCrc(sample, { key: 0x1234, crc: exact }).ok).toBe(true);
    expect(verifyPackEntryCrc(sample, { key: 0x1234, crc: (exact ^ 1) >>> 0 }).ok).toBe(false);
    // Sentinel crc=1 rejects non-{0,1} actual CRC; accepts empty buffer seeded with 0 or 1.
    expect(verifyPackEntryCrc(sample, { key: 0x1234, crc: 1 }).ok).toBe(false);
    expect(verifyPackEntryCrc(new Uint8Array(0), { key: 0, crc: 1 }).ok).toBe(true);
    expect(verifyPackEntryCrc(new Uint8Array(0), { key: 1, crc: 1 }).ok).toBe(true);
    // Unencrypted entry (key=0) returns copy unchanged
    const unenc = decryptPackEntry(sample, 0);
    expect(unenc).toEqual(sample);
    expect(unenc).not.toBe(sample);
  });

  test("decodes real TW v34 Fx/CharTE/EmoTE archives, Attr tables & >40KB ObjectTables (Math.imul)", async () => {
    const fxIdx = parsePackIndex(new Uint8Array(readFileSync(join(REPO_ROOT, "Fx.idx"))), PACK_KEY_FX);
    expect(fxIdx.version).toBe(15);
    expect(fxIdx.entries.length).toBe(5115);

    // Cross-check all 12 built-in DEFAULT_MAPS (Map/* and Theme/*) + verify synthetic missing detection
    const okCheck = crossCheckMapsAgainstFxIndex(DEFAULT_MAPS, fxIdx);
    expect(okCheck.checked).toBe(DEFAULT_MAPS.length);
    expect(okCheck.missingFiles).toEqual([]);
    expect(okCheck.missingThemes).toEqual([]);

    const badCheck = crossCheckMapsAgainstFxIndex(
      [{ id: 999, name: "Fake", fileName: "NoSuchMap99", themeFile: "NoSuchTheme" }],
      fxIdx,
    );
    expect(badCheck.missingFiles.length).toBe(1);
    expect(badCheck.missingThemes.length).toBe(1);

    // Stream Attr/* directly from Fx.idd.zip (no disk extraction) and verify CRC-32 & parsed records
    const bomberEntry = fxIdx.byLowerName.get("attr/bomberattr")!;
    const bomberRes = await readAndVerifyPackEntry(REPO_ROOT, "Fx", bomberEntry);
    expect(bomberRes.crc.ok).toBe(true);
    expect(bomberRes.crc.actual).toBe(0x94d19963);
    const bombers = parseBomberAttr(bomberRes.data);
    expect(bombers.length).toBe(16);
    expect(bombers[0]!.name).toBe("Character/C00");
    expect(bombers[15]!.name).toBe("Character/N05");

    const itemEntry = fxIdx.byLowerName.get("attr/itemattr")!;
    const itemRes = await readAndVerifyPackEntry(REPO_ROOT, "Fx", itemEntry);
    expect(itemRes.crc.ok).toBe(true);
    expect(itemRes.crc.actual).toBe(0x26e0660c);
    const itemAttr = parseItemAttr(itemRes.data);
    expect(itemAttr.dropRate).toBe(60);
    expect(itemAttr.ships.length).toBe(12);
    expect(itemAttr.ships[0]!.name).toBe("Ship/Airship");
    expect(itemAttr.items.length).toBe(116);
    expect(itemAttr.items[0]!.spritePath).toBe("Item/ItemBomb");

    const mgEntry = fxIdx.byLowerName.get("attr/mapgroup")!;
    const mgRes = await readAndVerifyPackEntry(REPO_ROOT, "Fx", mgEntry);
    expect(mgRes.crc.ok).toBe(true);
    expect(mgRes.crc.actual).toBe(0xcd7f27e1);
    const groups = parseMapGroup(mgRes.data);
    expect(groups.map((g) => [g.name, g.maps.length])).toEqual([
      ["PraticeMapGroup", 45],
      ["LadderMapGroup", 6],
      ["ReBirthMapGroup", 2],
    ]);

    // Full inspectClientAssets also verifies 204 KB CharTEObjectTable & 478 KB EmoTEObjectTable
    // (dword indices up to 119,688 — proves Math.imul wraps i^2*(i+966)*(i+2020) mod 2^32 beyond 2^53!)
    const report = await inspectClientAssets(REPO_ROOT, DEFAULT_MAPS);
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.fxMapCount).toBe(570);
    expect(report.bomberCount).toBe(16);
    expect(report.shipCount).toBe(12);
    expect(report.dropItemCount).toBe(116);
    const charTe = report.packs.find((p) => p.pack === "CharTE")!;
    expect(charTe.entryCount).toBe(3695);
    expect(charTe.verifiedEntries[0]).toEqual({
      name: "ObjectTable/CharTEObjectTable",
      size: 204713,
      crcOk: true,
      expected: 0x4d163299,
      actual: 0x4d163299,
    });
    const emoTe = report.packs.find((p) => p.pack === "EmoTE")!;
    expect(emoTe.entryCount).toBe(3541);
    expect(emoTe.verifiedEntries[0]).toEqual({
      name: "ObjectTable/EmoTEObjectTable",
      size: 478753,
      crcOk: true,
      expected: 0xc86f4c4c,
      actual: 0xc86f4c4c,
    });
    expect(report.objectTables).toEqual([
      {
        pack: "CharTE",
        name: "ObjectTable/CharTEObjectTable",
        entryCount: 726,
        directoryCount: expect.any(Number),
        leafCount: expect.any(Number),
      },
      {
        pack: "EmoTE",
        name: "ObjectTable/EmoTEObjectTable",
        entryCount: 1668,
        directoryCount: expect.any(Number),
        leafCount: expect.any(Number),
      },
    ]);
    for (const ot of report.objectTables) {
      expect(ot.directoryCount + ot.leafCount).toBe(ot.entryCount);
    }
    expect(report.warnings).toEqual([]);
  });

  test("parseMapHeader & parseObjectTableIndex synthetic + bounds checks", () => {
    // Legacy map header (w0 < 1000 -> version=232, teamCount=8, perTeam=1)
    const legacy = new Uint8Array((16 + 2 * 2 + 1) * 4);
    const ldv = new DataView(legacy.buffer);
    ldv.setUint32(0, 15, true); // width
    ldv.setUint32(4, 13, true); // height
    ldv.setUint32(8, 2, true); // spawnCount
    ldv.setUint32(7 * 4, 500, true); // extraTimerMs
    ldv.setUint32(8 * 4, 60000, true); // hurryUpMs
    ldv.setUint32(9 * 4, 22000, true); // suddenDeathMs
    ldv.setUint32(10 * 4, 11, true);
    ldv.setUint32(13 * 4, 44, true);
    ldv.setUint32(16 * 4, 1, true);
    ldv.setUint32(17 * 4, 2, true);
    ldv.setUint32(18 * 4, 13, true);
    ldv.setUint32(19 * 4, 11, true);
    ldv.setUint32(20 * 4, 7, true); // extraCount
    const parsed = parseMapHeader(legacy);
    expect(parsed.version).toBe(232);
    expect(parsed.teamCount).toBe(8);
    expect(parsed.perTeam).toBe(1);
    expect(parsed.maxTeamSlots).toBe(8);
    expect(parsed.width).toBe(15);
    expect(parsed.height).toBe(13);
    expect(parsed.spawnCount).toBe(2);
    expect(parsed.effectiveMaxPlayers).toBe(2);
    expect(parsed.extraTimerMs).toBe(500);
    expect(parsed.hurryUpMs).toBe(60000);
    expect(parsed.suddenDeathMs).toBe(22000);
    expect(parsed.flags).toEqual([11, 0, 0, 44]);
    expect(parsed.spawns).toEqual([
      { x: 1, y: 2 },
      { x: 13, y: 11 },
    ]);
    expect(parsed.extraCount).toBe(7);
    expect(parsed.mapCrc0).toBe(crc32(0, legacy));

    // Error boundaries
    expect(() => parseMapHeader(new Uint8Array(32))).toThrow();
    const badDims = legacy.slice();
    new DataView(badDims.buffer).setUint32(0, 0, true);
    expect(() => parseMapHeader(badDims)).toThrow();
    const badSpawns = legacy.slice();
    new DataView(badSpawns.buffer).setUint32(8, 65, true);
    expect(() => parseMapHeader(badSpawns)).toThrow();
    expect(() => parseMapHeader(legacy.subarray(0, legacy.length - 4))).toThrow();

    // Synthetic ObjectTable index (1 dir + 1 leaf + 4 payload bytes)
    const dirName = encodeCp950("Dir");
    const leafName = encodeCp950("Dir/Item");
    const tblEnd = 4 + (4 + dirName.length + 4) + (4 + leafName.length + 4);
    const otBuf = new Uint8Array(tblEnd + 4);
    const odv = new DataView(otBuf.buffer);
    let p = 0;
    odv.setUint32(p, 2, true); p += 4;
    odv.setUint32(p, dirName.length, true); p += 4;
    otBuf.set(dirName, p); p += dirName.length;
    odv.setInt32(p, -1, true); p += 4;
    odv.setUint32(p, leafName.length, true); p += 4;
    otBuf.set(leafName, p); p += leafName.length;
    odv.setInt32(p, tblEnd, true);
    const ot = parseObjectTableIndex(otBuf);
    expect(ot.entryCount).toBe(2);
    expect(ot.directoryCount).toBe(1);
    expect(ot.leafCount).toBe(1);
    expect(ot.tableEndOffset).toBe(tblEnd);
    expect(ot.entries).toEqual([
      { name: "Dir", offset: -1 },
      { name: "Dir/Item", offset: tblEnd },
    ]);
    // Out-of-bounds leaf offset rejected
    odv.setInt32(tblEnd - 4, otBuf.length + 10, true);
    expect(() => parseObjectTableIndex(otBuf)).toThrow();
  });

  test("real TW v34 ObjectTable indices (CharTE/EmoTE) & Map/* binary streaming audit (Fx.idd.zip)", async () => {
    const assetsDir = join(import.meta.dir, "..", "..");
    // CharTE & EmoTE ObjectTables match exact tableEndOffset === first leaf offset
    const charIdx = parsePackIndex(new Uint8Array(readFileSync(join(assetsDir, "CharTE.idx"))), PACK_KEY_TE);
    const charEnt = charIdx.byLowerName.get("objecttable/charteobjecttable")!;
    const charDec = await readAndVerifyPackEntry(assetsDir, "CharTE", charEnt);
    expect(charDec.crc.ok).toBe(true);
    const charOt = parseObjectTableIndex(charDec.data);
    expect(charOt.entryCount).toBe(726);
    expect(charOt.tableEndOffset).toBe(21851);
    expect(charOt.entries[0]).toEqual({ name: "_ForITE", offset: -1 });
    expect(charOt.entries[1]).toEqual({ name: "_ForITE/C00", offset: 21851 });

    const emoIdx = parsePackIndex(new Uint8Array(readFileSync(join(assetsDir, "EmoTE.idx"))), PACK_KEY_TE);
    const emoEnt = emoIdx.byLowerName.get("objecttable/emoteobjecttable")!;
    const emoDec = await readAndVerifyPackEntry(assetsDir, "EmoTE", emoEnt);
    expect(emoDec.crc.ok).toBe(true);
    const emoOt = parseObjectTableIndex(emoDec.data);
    expect(emoOt.entryCount).toBe(1668);
    expect(emoOt.tableEndOffset).toBe(45779);
    expect(emoOt.entries[1]).toEqual({ name: "_ForITE/C00", offset: 45779 });

    // Single streaming pass over Fx.idd.zip for all 12 DEFAULT_MAPS
    const report = await inspectClientAssets(assetsDir, DEFAULT_MAPS, { verifyMaps: true });
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.mapBinaryChecks.length).toBe(DEFAULT_MAPS.length);
    for (const m of report.mapBinaryChecks) {
      expect(m.crcOk).toBe(true);
      expect(m.header).not.toBeNull();
      expect(m.header!.version).toBe(1000);
      expect(m.header!.width).toBe(15);
      expect(m.header!.height).toBe(13);
    }
    const byEntry = new Map(report.mapBinaryChecks.map((m) => [m.entryName, m.header!]));
    expect(byEntry.get("Map/Camp01")!.teamCount).toBe(2);
    expect(byEntry.get("Map/Camp01")!.perTeam).toBe(4);
    expect(byEntry.get("Map/Camp01")!.spawnCount).toBe(8);
    expect(byEntry.get("Map/Village10")!.spawnCount).toBe(6);
    expect(byEntry.get("Map/Village10")!.spawns).toEqual([
      { x: 0, y: 0 },
      { x: 13, y: 1 },
      { x: 14, y: 12 },
      { x: 1, y: 11 },
      { x: 7, y: 0 },
      { x: 6, y: 12 },
    ]);
    expect(byEntry.get("Map/Desert01")!.spawnCount).toBe(4);
    expect(byEntry.get("Map/Ice01")!.spawnCount).toBe(4);
    expect(byEntry.get("Map/Mine01")!.spawnCount).toBe(6);
    expect(byEntry.get("Map/Patrit14")!.spawnCount).toBe(8);
    // 4 advisory warnings where DEFAULT_MAPS maxPlayers=8 exceeds binary spawnCount (4 or 6)
    expect(report.warnings.length).toBe(4);
  });

  test("crossCheckShopItemsAgainstPacks & S->C 151 u8/u16 saturation (Phase 38)", async () => {
    const assetsDir = join(import.meta.dir, "..", "..");
    const fxIdx = parsePackIndex(new Uint8Array(readFileSync(join(assetsDir, "Fx.idx"))), PACK_KEY_FX);
    const charIdx = parsePackIndex(new Uint8Array(readFileSync(join(assetsDir, "CharTE.idx"))), PACK_KEY_TE);
    const emoIdx = parsePackIndex(new Uint8Array(readFileSync(join(assetsDir, "EmoTE.idx"))), PACK_KEY_TE);

    const sc = crossCheckShopItemsAgainstPacks(DEFAULT_SHOP_ITEMS, {
      Fx: fxIdx,
      CharTE: charIdx,
      EmoTE: emoIdx,
    });
    expect(sc.checked).toBe(19);
    // All 19 built-in shop items match real Fx.idx keys exactly (#1001 Item/Niddle, #1002 Item/Shield, #1003 Item/Dart)
    expect(sc.exactMatches).toBe(19);
    expect(sc.prefixedMatches).toEqual([]);
    expect(sc.missingResources).toEqual([]);

    // Exercise prefixed & missing detection branches with synthetic unprefixed / nonexistent entries
    const syntheticCheck = crossCheckShopItemsAgainstPacks(
      [
        { itemId: 9901, name: "SynShield", resourceName: "Shield" },
        { itemId: 9902, name: "SynDart", resourceName: "Dart" },
        { itemId: 9903, name: "SynMissing", resourceName: "Needle" },
      ],
      { Fx: fxIdx, CharTE: charIdx, EmoTE: emoIdx },
    );
    expect(syntheticCheck.exactMatches).toBe(0);
    expect(syntheticCheck.prefixedMatches.map((m) => `${m.resourceName}->${m.matched}`).sort()).toEqual([
      "Dart->Fx:Item/Dart",
      "Shield->Fx:Item/Shield",
    ]);
    expect(syntheticCheck.missingResources.map((m) => m.resourceName)).toEqual(["Needle"]);

    // Verify S->C 151 writeGameResultForMode saturates kills (u8) & gainedLucci (u16) instead of wrapping modulo
    const w = PacketWriter.withOpcode(151, 3);
    writeGameResultForMode(
      w,
      0,
      { winTeam: 0, isDraw: false },
      [
        {
          kind: 1,
          authKey: 42,
          teamId: 0,
          isWinner: true,
          rank: 1,
          kills: 300,
          totalExp: 999999,
          leveledUp: true,
          totalLucci: 999999,
          gainedExp: 12000,
          bonusExp: 5000,
          gainedLucci: 70000,
          guildBonus: 10,
        },
      ],
    );
    const r = new PacketReader(w.toBytes(), 3);
    expect(r.u16()).toBe(151); // opcode
    r.u8(); r.u8(); r.u8(); r.u8(); r.u8(); // 5B header
    expect(r.u8()).toBe(1); // kind
    expect(r.u32()).toBe(42); // authKey
    expect(r.u8()).toBe(0); // teamId
    expect(r.u8()).toBe(1); // isWinner
    expect(r.u8()).toBe(1); // rank
    expect(r.u8()).toBe(255); // kills saturated to u8 max (NOT 44!)
    expect(r.u32()).toBe(999999); // totalExp
    expect(r.u8()).toBe(1); // leveledUp
    expect(r.u32()).toBe(999999); // totalLucci
    expect(r.u16()).toBe(999); // gainedExp CA.exe cap
    expect(r.u16()).toBe(999); // bonusExp CA.exe cap
    expect(r.u16()).toBe(65535); // gainedLucci saturated to u16 max (NOT 4464!)
  });

  test("compileChatFilter (longest-first, metachar escape) & SC 151 AI kind=2 kills u16 clamp (Phase 39)", () => {
    expect(compileChatFilter([])).toBeNull();
    expect(compileChatFilter(["", ""])).toBeNull();
    expect(containsChatFilterMatch("hello", null)).toBe(false);

    const re = compileChatFilter(["foo", "foobar", "a+b[0]", "FOO"]);
    expect(re).not.toBeNull();
    // "foobar" (len 6) must match as a single 6-star span rather than "***bar"
    expect(applyCompiledChatFilter("say FoObAr and a+b[0]!", re)).toBe("say ****** and ******!");
    expect(containsChatFilterMatch("clean text", re)).toBe(false);
    expect(containsChatFilterMatch("xFOOy", re)).toBe(true);
    // Repeated test() must reset lastIndex cleanly
    expect(containsChatFilterMatch("xFOOy", re)).toBe(true);

    // SC 151 AI bot slot (kind === 2) saturates kills to u16 (0..65535)
    const w = PacketWriter.withOpcode(151, 3);
    writeGameResultForMode(
      w,
      0,
      { winTeam: 0, isDraw: false },
      [
        { kind: 2, teamId: 1, isWinner: false, rank: 2, kills: 99_999 },
        { kind: 2, teamId: 0, isWinner: true, rank: 1, kills: -5 },
      ],
    );
    const r = new PacketReader(w.toBytes(), 3);
    expect(r.u16()).toBe(151);
    r.u8(); r.u8(); r.u8(); r.u8(); r.u8();
    expect(r.u8()).toBe(2);
    r.u8(); r.u8(); r.u8();
    expect(r.u16()).toBe(65535);
    expect(r.u8()).toBe(2);
    r.u8(); r.u8(); r.u8();
    expect(r.u16()).toBe(0);
  });
});
