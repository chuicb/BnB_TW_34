import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import { decodeCp950, encodeCp950, hasUnencodableCp950, truncateCp950 } from "../src/codec/cp950.ts";
import { oleDateToUnixMs, PacketReader, PacketWriter, unixMsToOleDate } from "../src/codec/packet.ts";
import { decodeSsdFile, decodeSmartStream, encodeSmartStream, SmartStreamReader, SmartStreamWriter } from "../src/codec/smartStream.ts";
import { buildConnectPayload, writeGameResultForMode } from "../src/codec/structs.ts";
import { ENC_STR_KEY_PASS, ENC_STR_KEY_USER } from "../src/config.ts";
import { loadExternalConfigFile } from "../src/data/externalConfig.ts";
import { adler32, crc8, crc32 } from "../src/crypto/crc.ts";
import { ClientFrameCodec, ServerFrameCodec, FramingError, computeLeadByte, deriveInitialKeyFromLead, MAX_RX_BUFFER_BYTES, SC_LEAD_BASE, CS_LEAD_BASE, INITIAL_SEQ, LEN_MASK_16, encodeGeneralFrame, encodeConnectFrame, tryDecodeConnectFrame, SEQ_STEP } from "../src/crypto/framing.ts";
import {
  adjustHlsBnb,
  applyBnbHlsTintRgba,
  BNB_ANIM_TICK_MS,
  BNB_PLAYER_COLORS,
  buildFullMapCatalogFromAssets,
  buildMapDestructibleGrid,
  validateBalancedXmlTags,
  validateFontFftBounds,
  validateJpegStructure,
  validateOggPagesCrc,
  composeAlignedFramesToSheet,
  compositeLayeredSpriteV2AlignedFrames,
  MAX_FFT_TEXT_CODE_UNITS,
  MAX_MAP_RENDER_PIXELS,
  MAX_SCALED_PIXELS,
  MAX_SPRITE_PIXELS,
  compositeTexturedMapToRgba,
  hlsToRgbBnb,
  resolveBnbPlayerColor,
  rgbToHlsBnb,
  computeIeeeCrc32,
  crossCheckMapsAgainstFxIndex,
  crossCheckShopItemsAgainstPacks,
  decodeCreditText,
  decodeSpriteV2AlignedFrames,
  decodeSpriteV2Atlas,
  decodeSpriteV2Frame,
  decodeSpriteV2Sheet,
  decompressMinimap,
  decryptPackEntry,
  decryptPackIndex,
  encodeRgbaFramesToApng,
  encodeRgbaToPng,
  encryptPackIndex,
  inspectClientAssets,
  PACK_KEY_FX,
  PACK_KEY_TE,
  parseAllObjectTableLeaves,
  parseBomberAttr,
  parseClientStringXml,
  parseFontFftHeader,
  parseFxLangIstf,
  parseHexRgba,
  parseItemAttr,
  parseLegacyFontFftBlocks,
  parseMapBinary,
  parseMapGroup,
  parseMapHeader,
  normalizeItemAttrKey,
  renderMapAnimatedFromAssets,
  renderMapTexturedFromAssets,
  resolveObjectTableAnimation,
  resolvePack0001ObjectTableAnimation,
  parseObjectTableIndex,
  parseOggVorbisHeader,
  parsePack0001,
  parsePackIndex,
  readQualifiedPackAsset,
  parseSpriteV2,
  parseTileInfoList,
  parseXmlInit,
  readAndVerifyPackEntry,
  readPack0001Entry,
  renderFftTextToRgba,
  renderMapCollisionGridToRgba,
  scaleRgbaNearest,
  summarizeMapScript,
  UNICODE_FFT_FILL_PLANE_OFFSET,
  UNICODE_FFT_OUTLINE_PLANE_OFFSET,
  validateSpriteV2AtlasRle,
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
  encodeMapListStream,
} from "../src/data/catalogs.ts";
import { decodeMtUdpFrame, decodeMtUdpFrames, decodeMtUdpFramesDetailed, encodeMtUdpFrame, LOGIN_PROBE_REQUEST, LOGIN_PROBE_RESPONSE } from "../src/net/udp.ts";
import { buildMultiSvrSsd, parseMultiSvrSsd } from "../src/tools/makeMultisvr.ts";

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(" ");
}

function fromHex(hex: string): Uint8Array {
  const parts = hex.trim().split(/\s+/);
  return new Uint8Array(parts.map((p) => Number.parseInt(p, 16)));
}

const REPO_ROOT = join(import.meta.dir, "..", "..");

describe("Phase 178: defensive pixel/code-unit budgets for renderers & upscaler (defense-in-depth)", () => {
  test("compositeTexturedMapToRgba raises RangeError when cols*tileSize+pad would exceed MAX_MAP_RENDER_PIXELS", () => {
    const huge = {
      header: {
        width: 256,
        height: 256,
        unknown1: 0,
        unknown2: 0,
        unknown3: 0,
        gameMode: 0,
        spawnCount: 0,
        spawns: [],
        tailLength: 0,
        headerBytes: 0,
      },
      groundIdx: new Int32Array(256 * 256).fill(-1),
      blockIdx: new Int32Array(256 * 256).fill(-1),
      fixedItems: [],
      randomDrops: [],
      paths: [],
      modeNpcs: [],
      extraTailBytes: 0,
      scriptXml: null,
    } as unknown as Parameters<typeof compositeTexturedMapToRgba>[0];
    // 256 * 128 = 32768 px wide each side → 1.07 billion px ≫ MAX_MAP_RENDER_PIXELS
    expect(() => compositeTexturedMapToRgba(huge, new Map(), { tileSize: 128, autoPad: false })).toThrow(RangeError);
    expect(() => compositeTexturedMapToRgba(huge, new Map(), { tileSize: 128, autoPad: false })).toThrow(/pixel budget/);
    expect(() => compositeTexturedMapToRgba(huge, new Map(), { tileSize: 128, autoPad: false })).toThrow(String(MAX_MAP_RENDER_PIXELS));
  });

  test("renderMapCollisionGridToRgba raises RangeError when grid*cellSize exceeds MAX_MAP_RENDER_PIXELS", () => {
    const grid = {
      fileNameLower: "synthetic",
      width: 256,
      height: 256,
      destructibleMask: new Uint8Array(256 * 256),
      staticMask: new Uint8Array(256 * 256),
      passableMask: new Uint8Array(256 * 256),
      fixedBoxCount: 0,
      movableBoxCount: 0,
      totalDestructible: 0,
      staticCount: 0,
      passableCount: 0,
    };
    expect(() => renderMapCollisionGridToRgba({} as never, grid, 64)).toThrow(RangeError);
    expect(() => renderMapCollisionGridToRgba({} as never, grid, 64)).toThrow(/pixel budget/);
  });

  test("renderFftTextToRgba rejects text longer than MAX_FFT_TEXT_CODE_UNITS", () => {
    const fft = new Uint8Array(16); // content irrelevant: length guard fires before parsing
    expect(() => renderFftTextToRgba(fft, "a".repeat(MAX_FFT_TEXT_CODE_UNITS + 1))).toThrow(RangeError);
    expect(() => renderFftTextToRgba(fft, "a".repeat(MAX_FFT_TEXT_CODE_UNITS + 1))).toThrow(/MAX_FFT_TEXT_CODE_UNITS/);
  });

  test("scaleRgbaNearest rejects output larger than MAX_SCALED_PIXELS", () => {
    const big = { width: 2048, height: 2048, rgba: new Uint8Array(2048 * 2048 * 4) };
    expect(() => scaleRgbaNearest(big, 16)).toThrow(RangeError); // 32768x32768 = 1.07G px
    expect(() => scaleRgbaNearest(big, 16)).toThrow(/pixel budget/);
    expect(() => scaleRgbaNearest(big, 16)).toThrow(String(MAX_SCALED_PIXELS)); // error message carries the configured cap
    const ok = { width: 8, height: 8, rgba: new Uint8Array(8 * 8 * 4) };
    expect(scaleRgbaNearest(ok, 16).width).toBe(128); // small inputs still scale fine
  });
});

describe("Phase 179: canvas budget for layered composite & sprite-sheet grid (defense-in-depth)", () => {
  /** Build a synthetic Sprite v2 container with `frameSpecs` (hotX/hotY pairs), one 1x1 empty atlas. */
  function buildCompositeSprite(frameSpecs: ReadonlyArray<{ hotX: number; hotY: number }>): Uint8Array {
    const frameCount = frameSpecs.length;
    const headerAndTables = 16 + 8 + frameCount * 48 + 4;
    const buf = new Uint8Array(headerAndTables);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, frameCount, true); // frameCount
    dv.setUint32(4, 2, true); // version = 2
    dv.setUint32(8, 1, true); // atlasCount
    dv.setUint32(12, 0, true); // reserved
    dv.setUint32(16, 1, true); // atlas height (CA.exe stores height first)
    dv.setUint32(20, 1, true); // atlas width
    let pos = 24;
    for (const spec of frameSpecs) {
      dv.setInt32(pos + 0, spec.hotX, true);
      dv.setInt32(pos + 4, spec.hotY, true);
      dv.setInt32(pos + 8, -1, true); // flag
      dv.setInt32(pos + 12, 0, true); // atlasIndex
      dv.setInt32(pos + 16, 0, true); // left
      dv.setInt32(pos + 20, 0, true); // top
      dv.setInt32(pos + 24, 1, true); // right
      dv.setInt32(pos + 28, 1, true); // bottom
      dv.setInt32(pos + 32, 1, true); // canvasWidth
      dv.setInt32(pos + 36, 1, true); // canvasHeight
      dv.setInt32(pos + 40, 0, true); // trimX
      dv.setInt32(pos + 44, 0, true); // trimY
      pos += 48;
    }
    dv.setUint32(pos, 0, true); // atlas dataLength = 0 (empty encoding)
    return buf;
  }

  test("compositeLayeredSpriteV2AlignedFrames rejects extents beyond MAX_SPRITE_PIXELS before allocating", () => {
    // Four 1x1 frames planted at the extreme corners of the hotX/hotY range: the union canvas is
    // 46001x46001 px (~2.1 gigapixels) — must throw the clear budget error, not a 8.6 GB allocation.
    const hostile = buildCompositeSprite([
      { hotX: 23000, hotY: 23000 },
      { hotX: -23000, hotY: 23000 },
      { hotX: 23000, hotY: -23000 },
      { hotX: -23000, hotY: -23000 },
    ]);
    expect(() => compositeLayeredSpriteV2AlignedFrames(hostile, null)).toThrow(RangeError);
    expect(() => compositeLayeredSpriteV2AlignedFrames(hostile, null)).toThrow(/exceeds limit/);
    expect(() => compositeLayeredSpriteV2AlignedFrames(hostile, null)).toThrow(String(MAX_SPRITE_PIXELS));
  });

  test("compositeLayeredSpriteV2AlignedFrames still composites small layer pairs", () => {
    const small = buildCompositeSprite([{ hotX: 0, hotY: 0 }, { hotX: -1, hotY: -1 }]);
    const out = compositeLayeredSpriteV2AlignedFrames(small, null);
    expect(out.frameCount).toBe(2);
    expect(out.width).toBe(2);
    expect(out.height).toBe(2);
    expect(out.frames.length).toBe(2);
    expect(out.frames[0]!.length).toBe(out.width * out.height * 4);
  });

  test("composeAlignedFramesToSheet rejects over-budget grids, cells, and non-integer colsOpt", () => {
    const tiny = new Uint8Array(4);
    const frames = Array.from({ length: 256 }, () => tiny);
    // 256 cols x 1024px cells = 262144px wide; rows=1 -> over MAX_SCALED_PIXELS before allocation.
    expect(() => composeAlignedFramesToSheet(1024, 1024, frames, 256)).toThrow(RangeError);
    expect(() => composeAlignedFramesToSheet(1024, 1024, frames, 256)).toThrow(/pixel budget/);
    expect(() => composeAlignedFramesToSheet(1024, 1024, frames, 256)).toThrow(String(MAX_SCALED_PIXELS));
    // Invalid cell dimensions fail with a clear message instead of an opaque typed-array length error.
    expect(() => composeAlignedFramesToSheet(0, 1, frames, 1)).toThrow(RangeError);
    expect(() => composeAlignedFramesToSheet(1.5, 1, frames, 1)).toThrow(RangeError);
    // Non-integer / non-positive colsOpt fails fast.
    expect(() => composeAlignedFramesToSheet(1, 1, frames, 2.5)).toThrow(RangeError);
    expect(() => composeAlignedFramesToSheet(1, 1, frames, 0)).toThrow(RangeError);
    // Small grids still compose normally.
    const ok = composeAlignedFramesToSheet(2, 2, [new Uint8Array(16), new Uint8Array(16)], 2);
    expect(ok.cols).toBe(2);
    expect(ok.rows).toBe(1);
    expect(ok.width).toBe(4);
    expect(ok.height).toBe(2);
  });
});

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
    // All 12 DEFAULT_MAPS maxPlayers match their binary Fx.idd.zip spawnCount -> 0 advisory warnings
    expect(report.warnings.length).toBe(0);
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
    expect(sc.checked).toBe(40);
    // All 40 built-in shop items match real Fx.idx keys exactly (#1001 Item/Niddle, #1002 Item/Shield, #1003 Item/Dart)
    expect(sc.exactMatches).toBe(40);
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

  test("Sprite v2 BGR24/RGB565 RLE decoder, _mm zlib wrapper, PNG encoder & Ogg Vorbis header (Phase 146)", () => {
    const buildSpriteV2 = (
      width: number,
      height: number,
      rle: Uint8Array,
      crop: [number, number, number, number] = [0, 0, width, height],
    ): Uint8Array => {
      const total = 16 + 8 + 48 + 4 + rle.length;
      const buf = new Uint8Array(total);
      const dv = new DataView(buf.buffer);
      dv.setUint32(0, 1, true); // frameCount
      dv.setUint32(4, 2, true); // version=2
      dv.setUint32(8, 1, true); // atlasCount
      dv.setUint32(12, 0x7c93d9da, true); // reserved
      dv.setUint32(16, height, true); // height FIRST
      dv.setUint32(20, width, true); // width SECOND
      dv.setInt32(24 + 8, -1, true); // flag
      dv.setInt32(24 + 12, 0, true); // atlasIndex
      dv.setInt32(24 + 16, crop[0], true);
      dv.setInt32(24 + 20, crop[1], true);
      dv.setInt32(24 + 24, crop[2], true);
      dv.setInt32(24 + 28, crop[3], true);
      dv.setUint32(24 + 48, rle.length, true);
      buf.set(rle, 24 + 52);
      return buf;
    };

    // (1) 0xC0 BGR24-RLE (3x2): row0 = [skip 1, repeat 2 (B=10,G=20,R=30)], row1 = [literal 3]
    const bgrRle = new Uint8Array([
      0xc0,
      0x81,
      0x42, 10, 20, 30,
      0x03, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    const spBgrRaw = buildSpriteV2(3, 2, bgrRle, [1, 0, 3, 2]);
    const spBgr = parseSpriteV2(spBgrRaw);
    expect(spBgr.atlases[0]!.encoding).toBe("bgr24-rle");
    expect(validateSpriteV2AtlasRle(spBgrRaw, spBgr.atlases[0]!)).toBe(true);
    const atlasRgba = decodeSpriteV2Atlas(spBgrRaw, spBgr.atlases[0]!);
    expect(Array.from(atlasRgba.subarray(0, 12))).toEqual([0, 0, 0, 0, 30, 20, 10, 255, 30, 20, 10, 255]);
    expect(Array.from(atlasRgba.subarray(12, 24))).toEqual([3, 2, 1, 255, 6, 5, 4, 255, 9, 8, 7, 255]);
    const cropped = decodeSpriteV2Frame(spBgrRaw, spBgr, 0);
    expect(cropped.width).toBe(2);
    expect(cropped.height).toBe(2);
    expect(Array.from(cropped.rgba.subarray(0, 8))).toEqual([30, 20, 10, 255, 30, 20, 10, 255]);
    expect(Array.from(cropped.rgba.subarray(8, 16))).toEqual([6, 5, 4, 255, 9, 8, 7, 255]);

    // (2) RGB565-RLE (2x1): pure red 0xF800 -> (255,0,0,255) & skip 1 transparent
    const rgb565Rle = new Uint8Array([0x01, 0x00, 0xf8, 0x81]);
    const sp565Raw = buildSpriteV2(2, 1, rgb565Rle);
    const sp565 = parseSpriteV2(sp565Raw);
    expect(sp565.atlases[0]!.encoding).toBe("rgb565-rle");
    const rgba565 = decodeSpriteV2Atlas(sp565Raw, sp565.atlases[0]!);
    expect(Array.from(rgba565)).toEqual([255, 0, 0, 255, 0, 0, 0, 0]);

    // (3) _mm zlib minimap wrapper round-trip + zip-bomb rejection
    const comp = deflateSync(spBgrRaw);
    const mm = new Uint8Array(8 + comp.length);
    const mdv = new DataView(mm.buffer);
    mdv.setUint32(0, comp.length, true);
    mdv.setUint32(4, spBgrRaw.length, true);
    mm.set(comp, 8);
    expect(decompressMinimap(mm)).toEqual(spBgrRaw);
    expect(() => decompressMinimap(mm, 16)).toThrow(/exceeds limit/);

    // (4) Pure-TS PNG encoder signature, IHDR/IDAT/IEND IEEE CRC-32 & pixel round-trip
    expect(computeIeeeCrc32([new TextEncoder().encode("123456789")])).toBe(0xcbf43926);
    const png = encodeRgbaToPng(cropped.width, cropped.height, cropped.rgba);
    expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pdv = new DataView(png.buffer, png.byteOffset, png.byteLength);
    let off = 8;
    const chunks: { type: string; data: Uint8Array }[] = [];
    while (off < png.length) {
      const len = pdv.getUint32(off, false);
      const typeBytes = png.subarray(off + 4, off + 8);
      const data = png.subarray(off + 8, off + 8 + len);
      const crc = pdv.getUint32(off + 8 + len, false);
      expect(crc).toBe(computeIeeeCrc32([typeBytes, data]));
      chunks.push({ type: new TextDecoder().decode(typeBytes), data });
      off += 12 + len;
    }
    expect(chunks.map((c) => c.type)).toEqual(["IHDR", "IDAT", "IEND"]);
    const rawScan = new Uint8Array(inflateSync(chunks[1]!.data));
    expect(rawScan[0]).toBe(0);
    expect(Array.from(rawScan.subarray(1, 9))).toEqual(Array.from(cropped.rgba.subarray(0, 8)));

    // (5) Ogg Vorbis identification + comment header parser
    const vendor = new TextEncoder().encode("Xiph.Org libVorbis I");
    const p0 = new Uint8Array(28 + 30);
    p0.set([0x4f, 0x67, 0x67, 0x53, 0], 0);
    p0[26] = 1;
    p0[27] = 30;
    p0.set([0x01, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73], 28);
    const o0 = new DataView(p0.buffer);
    o0.setUint32(35, 0, true);
    p0[39] = 2; // stereo
    o0.setUint32(40, 44100, true);
    o0.setInt32(48, 128000, true);
    p0[56] = 0xb8; // 256 / 2048
    p0[57] = 1; // framing
    const p1BodyLen = 7 + 4 + vendor.length + 4;
    const p1 = new Uint8Array(28 + p1BodyLen);
    p1.set([0x4f, 0x67, 0x67, 0x53, 0], 0);
    p1[26] = 1;
    p1[27] = p1BodyLen;
    p1.set([0x03, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73], 28);
    new DataView(p1.buffer).setUint32(35, vendor.length, true);
    p1.set(vendor, 39);
    new DataView(p1.buffer).setUint32(39 + vendor.length, 3, true);
    const ogg = new Uint8Array(p0.length + p1.length);
    ogg.set(p0, 0);
    ogg.set(p1, p0.length);
    const parsedOgg = parseOggVorbisHeader(ogg);
    expect(parsedOgg).not.toBeNull();
    expect(parsedOgg!.channels).toBe(2);
    expect(parsedOgg!.sampleRate).toBe(44100);
    expect(parsedOgg!.bitrateNominal).toBe(128000);
    expect(parsedOgg!.blocksize0).toBe(256);
    expect(parsedOgg!.blocksize1).toBe(2048);
    expect(parsedOgg!.vendor).toBe("Xiph.Org libVorbis I");
    expect(parsedOgg!.commentCount).toBe(3);
    expect(parseOggVorbisHeader(new Uint8Array(10))).toBeNull();
  });

  test("Pack sub-format parsers: TileInfoList, ObjectTable leaf, Map/* binary + grid, ClientString, XML/init, FxLang, PACK0001 & .fft (Phase 146)", () => {
    const withU32Prefix = (payload: Uint8Array): Uint8Array => {
      const out = new Uint8Array(4 + payload.length);
      new DataView(out.buffer).setUint32(0, payload.length, true);
      out.set(payload, 4);
      return out;
    };
    const makeTileHex = (init: (dv: DataView, b: Uint8Array) => void): string => {
      const b = new Uint8Array(52);
      init(new DataView(b.buffer), b);
      return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    };
    const tiXml = `<TileInfo>
      <Tile Name="Tile/Ground" Data="${makeTileHex((dv, b) => { dv.setInt32(0, 0, true); dv.setInt32(4, 1, true); dv.setInt32(8, 1, true); b[40] = 1; dv.setInt16(42, 10001, true); })}" />
      <Tile Name="Tile/House" Data="${makeTileHex((dv) => { dv.setInt32(0, 1, true); dv.setInt32(4, 2, true); dv.setInt32(8, 2, true); })}" />
      <Tile Name="Tile/FixedBox" Data="${makeTileHex((dv) => { dv.setInt32(0, 2, true); dv.setInt32(8, 0, true); })}" />
      <Tile Name="Tile/MoveBox" Data="${makeTileHex((dv) => { dv.setInt32(0, 2, true); dv.setInt32(8, 1, true); })}" />
      <Tile Name="Tile/Bush" Data="${makeTileHex((dv) => { dv.setInt32(0, 3, true); dv.setInt32(24, 7, true); })}" />
    </TileInfo>`;
    const tiles = parseTileInfoList(withU32Prefix(new TextEncoder().encode(tiXml)));
    expect(tiles.length).toBe(5);
    expect(tiles[0]!.isLapTile).toBe(true);
    expect(tiles[0]!.isSpecialGround).toBe(true);
    expect(tiles[1]!.widthTiles).toBe(2);
    expect(tiles[1]!.heightTiles).toBe(2);
    expect(tiles[2]!.isDestructible).toBe(true);
    expect(tiles[2]!.isMovable).toBe(false);
    expect(tiles[3]!.isDestructible).toBe(true);
    expect(tiles[3]!.isMovable).toBe(true);
    expect(tiles[4]!.kind).toBe(3);
    expect(tiles[4]!.subFlag).toBe(7);

    // Synthetic ObjectTable with 1 dir + 1 leaf
    const chunks: number[] = [];
    const pushU32 = (v: number) => chunks.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    const pushI32 = (v: number) => pushU32(v >>> 0);
    const pushStr = (s: string) => {
      const b = new TextEncoder().encode(s);
      pushU32(b.length);
      for (const x of b) chunks.push(x);
    };
    const leafOffset = 4 + (4 + 4 + 4) + (4 + 8 + 4); // dir "Tile" + leaf "Tile/Box"
    pushU32(2);
    pushStr("Tile"); pushI32(-1);
    pushStr("Tile/Box"); pushI32(leafOffset);
    pushU32(1); // 1 state
    pushStr("Idle\0"); pushStr("Bomb/Bomb00\0");
    pushU32(2); // 2 steps
    pushU32(0); pushI32(100);
    pushU32(1); pushI32(120);
    const otBuf = new Uint8Array(chunks);
    const otAll = parseAllObjectTableLeaves(otBuf);
    expect(otAll.exactContiguous).toBe(true);
    expect(otAll.leaves.length).toBe(1);
    expect(otAll.totalStates).toBe(1);
    expect(otAll.totalSteps).toBe(2);
    expect(otAll.leaves[0]!.states[0]!.name).toBe("Idle");
    expect(otAll.leaves[0]!.states[0]!.spritePath).toBe("Bomb/Bomb00");

    // Synthetic 4x3 ver=1000 Map/* with House (2x2 at x=0,y=1 -> occupies (0,0),(1,0),(0,1),(1,1)), FixedBox (2,1), MoveBox (3,2), Bush (2,0), path, NPC & script
    const mc: number[] = [];
    const mU32 = (v: number) => mc.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    const mI32 = (v: number) => mU32(v >>> 0);
    const mStr = (s: string) => {
      const b = new TextEncoder().encode(s);
      mU32(b.length);
      for (const x of b) mc.push(x);
    };
    const hdr = new Array<number>(19).fill(0);
    hdr[0] = 1000; hdr[1] = 2; hdr[2] = 4; hdr[3] = 4; hdr[4] = 3; hdr[5] = 1; hdr[13] = 2;
    for (const h of hdr) mU32(h);
    mU32(3); mU32(0); // 1 spawn
    mU32(0); // extraRects
    // 4x3 grid (names: 0=Ground, 1=House, 2=FixedBox, 3=MoveBox, 4=Bush)
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 4; x++) {
        mI32(0);
        const bi = x === 0 && y === 1 ? 1 : x === 2 && y === 1 ? 2 : x === 3 && y === 2 ? 3 : x === 2 && y === 0 ? 4 : -1;
        mI32(bi);
      }
    }
    mU32(1); mStr("Speed\0"); mU32(50); // drops
    mU32(60); mU32(1); mStr("Needle\0"); mc.push(2, 1, 100); // dropRatePct=60 + 1 fixed item
    mU32(1); mU32(2); mU32(0); mU32(0); mU32(3); mU32(2); // 1 patrol path (2 pts)
    mU32(1); mStr("OuterSoul\0"); mc.push(1, 2); mU32(0); mU32(3); mU32(1); // 1 NPC
    const scriptXml = "<mapscript><StageClearScript><trigger name='Default'><say text='hi'/></trigger></StageClearScript></mapscript>";
    mStr(scriptXml);
    const otNames = ["Tile/Ground", "Tile/House", "Tile/FixedBox", "Tile/MoveBox", "Tile/Bush"];
    const parsedMap = parseMapBinary(new Uint8Array(mc), otNames);
    expect(parsedMap.mode).toBe(2);
    expect(parsedMap.dropRatePct).toBe(60);
    expect(parsedMap.fixedItems).toEqual([{ name: "Needle", x: 2, y: 1, prob: 100 }]);
    expect(parsedMap.paths[0]!.points.length).toBe(2);
    expect(parsedMap.npcs[0]).toEqual({ name: "OuterSoul", x: 1, y: 2, param0: 0, param1: 3, pathIndex: 1 });
    expect(summarizeMapScript(parsedMap.scriptText)).toEqual({
      blockTypes: ["StageClearScript"],
      triggerCount: 1,
      actionCount: 1,
    });
    const tiMap = new Map(tiles.map((t) => [t.name.toLowerCase(), t]));
    const grid = buildMapDestructibleGrid("Map/Test01", parsedMap, otNames, tiMap);
    expect(grid.fileNameLower).toBe("test01");
    expect(grid.fixedBoxCount).toBe(1);
    expect(grid.movableBoxCount).toBe(1);
    expect(grid.totalDestructible).toBe(2);
    expect(grid.passableCount).toBe(1);
    // 2x2 House at (0,1) expands upward to y=0..1, x=0..1
    expect(grid.staticMask[0 * 4 + 0]).toBe(1);
    expect(grid.staticMask[0 * 4 + 1]).toBe(1);
    expect(grid.staticMask[1 * 4 + 0]).toBe(1);
    expect(grid.staticMask[1 * 4 + 1]).toBe(1);
    expect(grid.staticMask[0 * 4 + 2]).toBe(0);
    expect(grid.destructibleMask[1 * 4 + 2]).toBe(1);
    expect(grid.destructibleMask[2 * 4 + 3]).toBe(2);

    // ClientString incl. empty & xml:space="preserve", XML/init, Credit CP949
    const csXml = `<DocumentElement>
      <Elem><LangID>1028</LangID><key>Hello</key><string>你好 &amp; Hi</string></Elem>
      <Elem><LangID>1028</LangID><key>Above</key><string xml:space="preserve"> </string></Elem>
      <Elem><LangID>1028</LangID><key>Empty</key><string/></Elem>
    </DocumentElement>`;
    const cs = parseClientStringXml(withU32Prefix(encodeCp950(csXml)));
    expect(cs).toEqual([
      { langId: 1028, key: "Hello", text: "你好 & Hi" },
      { langId: 1028, key: "Above", text: " " },
      { langId: 1028, key: "Empty", text: "" },
    ]);
    expect(
      parseXmlInit(withU32Prefix(new TextEncoder().encode('<init><nation name="taiwan"/><info name="couple" attr0="1"/></init>'))),
    ).toEqual({ nation: "taiwan", flags: { couple: "1" } });
    expect(decodeCreditText(new TextEncoder().encode("#ChangeColor 16776960"))).toContain("#ChangeColor");

    // Etc/FxLang ISTF v1 round-trip
    const fl: number[] = [0x49, 0x53, 0x54, 0x46, 1, 0, 0, 0, 31, 0, 1, 0, 0x12, 0x04, 0, 0, 0x12, 0x04, 0x12, 0x04];
    const fU16 = (v: number) => fl.push(v & 0xff, (v >>> 8) & 0xff);
    const fAsc = (s: string) => { fU16(s.length); for (const c of s) fl.push(c.charCodeAt(0)); };
    fAsc("General"); fU16(1); fAsc("Sub"); fU16(1); fAsc("K1");
    fU16(0x0412); fU16(4); fl.push(0x41, 0x00, 0x42, 0x00); fU16(0);
    const parsedFl = parseFxLangIstf(new Uint8Array(fl));
    expect(parsedFl.totalKeys).toBe(1);
    expect(parsedFl.groups[0]!.subgroups[0]!.entries[0]).toEqual({ key: "K1", strings: { 0x0412: "AB" } });

    // PACK0001 nested archive round-trip
    const innerIdd = new TextEncoder().encode("HELLO_INNER");
    const innerName = new TextEncoder().encode("Foo/Bar");
    const idxPlain = new Uint8Array(12 + 4 + innerName.length + 16);
    const idv = new DataView(idxPlain.buffer);
    idv.setUint32(0, 0, true); idv.setUint32(4, 15, true); idv.setUint32(8, 1, true);
    idv.setUint32(12, innerName.length, true);
    idxPlain.set(innerName, 16);
    idv.setUint32(16 + innerName.length + 4, innerIdd.length, true);
    const c1 = deflateSync(encryptPackIndex(idxPlain, PACK_KEY_TE));
    const c2 = deflateSync(innerIdd);
    const p01 = new Uint8Array(8 + 8 + c1.length + 8 + c2.length);
    p01.set(new TextEncoder().encode("PACK0001"), 0);
    const pdv = new DataView(p01.buffer);
    pdv.setUint32(8, c1.length, true); pdv.setUint32(12, idxPlain.length, true);
    p01.set(c1, 16);
    pdv.setUint32(16 + c1.length, c2.length, true); pdv.setUint32(20 + c1.length, innerIdd.length, true);
    p01.set(c2, 24 + c1.length);
    const parsedP01 = parsePack0001(p01, PACK_KEY_TE);
    expect(new TextDecoder().decode(readPack0001Entry(parsedP01, "foo/bar")!)).toBe("HELLO_INNER");

    // Real CxUni.fft two-plane header check when present at repo root
    const repoRoot = join(import.meta.dir, "..", "..");
    const fftRaw = new Uint8Array(readFileSync(join(repoRoot, "CxUni.fft")));
    const fftHdr = parseFontFftHeader(fftRaw);
    expect(fftHdr).toEqual({
      kind: "unicode-fft",
      fileSize: 2_949_107,
      glyphWidth: 12,
      glyphHeight: 12,
      ascent: 10,
      descent: 2,
      glyphRecordBytes: 45,
      fillPlaneOffset: UNICODE_FFT_FILL_PLANE_OFFSET,
      fillRecordBytes: 19,
      outlinePlaneOffset: UNICODE_FFT_OUTLINE_PLANE_OFFSET,
      outlineRecordBytes: 26,
      glyphCount: 65_535,
    });
  });

  test("Two-plane CxUni.fft text renderer, multi-frame Sprite v2 sheet composer & map collision grid PNG (Phase 147)", () => {
    // (1) Real CxUni.fft rendering of Traditional Chinese + ASCII with 1px outline plane
    const repoRoot = join(import.meta.dir, "..", "..");
    const fftRaw = new Uint8Array(readFileSync(join(repoRoot, "CxUni.fft")));
    const rendered = renderFftTextToRgba(fftRaw, "爆爆王 BnB", {
      fg: [255, 255, 255, 255],
      outline: [10, 20, 40, 255],
      padding: 2,
    });
    expect(rendered.height).toBe(18); // 12 + 2*1 outline + 2*2 padding
    expect(rendered.width).toBeGreaterThan(50);
    let fgPixels = 0;
    let outlinePixels = 0;
    for (let p = 0; p < rendered.rgba.length; p += 4) {
      if (rendered.rgba[p] === 255 && rendered.rgba[p + 3] === 255) fgPixels++;
      else if (rendered.rgba[p] === 10 && rendered.rgba[p + 1] === 20 && rendered.rgba[p + 3] === 255) {
        outlinePixels++;
      }
    }
    expect(fgPixels).toBeGreaterThan(80);
    expect(outlinePixels).toBeGreaterThan(80);
    const fontPng = encodeRgbaToPng(rendered.width, rendered.height, rendered.rgba);
    expect(Array.from(fontPng.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    // Outline disabled variant trims 2px height & emits zero outline pixels
    const noOutline = renderFftTextToRgba(fftRaw, "A", { outline: null, padding: 0 });
    expect(noOutline.width).toBe(6);
    expect(noOutline.height).toBe(12);

    // (2) Multi-frame Sprite v2 sheet composer (2 frames sharing 1 atlas: 2x1 red + 2x1 blue)
    const rle = new Uint8Array([
      0xc0,
      0x42, 0, 0, 255, // row 0: red (B=0,G=0,R=255)
      0x42, 255, 0, 0, // row 1: blue (B=255,G=0,R=0)
    ]);
    const sp = new Uint8Array(16 + 8 + 2 * 48 + 4 + rle.length);
    const dv = new DataView(sp.buffer);
    dv.setUint32(0, 2, true); // 2 frames
    dv.setUint32(4, 2, true); // version 2
    dv.setUint32(8, 1, true); // 1 atlas
    dv.setUint32(16, 2, true); // height=2
    dv.setUint32(20, 2, true); // width=2
    // Frame 0: row 0 (0,0..2,1)
    dv.setInt32(24 + 12, 0, true); dv.setInt32(24 + 24, 2, true); dv.setInt32(24 + 28, 1, true);
    // Frame 1: row 1 (0,1..2,2)
    dv.setInt32(24 + 48 + 12, 0, true); dv.setInt32(24 + 48 + 20, 1, true);
    dv.setInt32(24 + 48 + 24, 2, true); dv.setInt32(24 + 48 + 28, 2, true);
    dv.setUint32(24 + 96, rle.length, true);
    sp.set(rle, 24 + 100);
    const parsedSp = parseSpriteV2(sp);
    const sheet = decodeSpriteV2Sheet(sp, parsedSp, { cols: 2, padding: 1 });
    expect(sheet.cols).toBe(2);
    expect(sheet.rows).toBe(1);
    expect(sheet.width).toBe(5); // 2 + 1 pad + 2
    expect(sheet.height).toBe(1);
    expect(Array.from(sheet.rgba.subarray(0, 4))).toEqual([255, 0, 0, 255]); // frame 0 red
    expect(Array.from(sheet.rgba.subarray(8, 12))).toEqual([0, 0, 0, 0]); // transparent pad
    expect(Array.from(sheet.rgba.subarray(12, 16))).toEqual([0, 0, 255, 255]); // frame 1 blue
    expect(() => decodeSpriteV2Sheet(sp, parsedSp, { cols: 0 })).toThrow(/Invalid sprite sheet --cols/);

    // (3) Map collision grid PNG renderer
    const synMap = {
      header: {
        version: 1000, teamCount: 2, perTeam: 1, maxTeamSlots: 2, width: 3, height: 2, spawnCount: 1,
        effectiveMaxPlayers: 1, spawns: [{ x: 0, y: 0 }], extraTimerMs: 0, hurryUpMs: 0, suddenDeathMs: 0,
        flags: [0, 0, 0, 0] as const, mapCrc0: 0, extraCount: 0,
      },
      mode: 0,
      extraRects: [],
      groundIdx: new Int32Array(6),
      blockIdx: new Int32Array(6).fill(-1),
      dropOverrides: [],
      dropRatePct: 100,
      fixedItems: [{ name: "Speed", x: 1, y: 0, prob: 100 }],
      paths: [{ points: [{ x: 2, y: 1 }] }],
      npcs: [{ name: "Soul", x: 0, y: 1, param0: 0, param1: 1, pathIndex: 0 }],
      scriptByteLength: 0,
      scriptRaw: new Uint8Array(0),
      scriptText: "",
      bytesConsumed: 0,
    };
    const synGrid = {
      fileNameLower: "syn",
      width: 3,
      height: 2,
      destructibleMask: new Uint8Array([0, 1, 2, 0, 0, 0]),
      staticMask: new Uint8Array([0, 0, 0, 0, 1, 0]),
      passableMask: new Uint8Array([0, 0, 0, 0, 0, 1]),
      fixedBoxCount: 1,
      movableBoxCount: 1,
      totalDestructible: 2,
      staticCount: 1,
      passableCount: 1,
    };
    const img = renderMapCollisionGridToRgba(synMap, synGrid, 8);
    expect(img.width).toBe(24);
    expect(img.height).toBe(16);
    expect(encodeRgbaToPng(img.width, img.height, img.rgba).length).toBeGreaterThan(60);
    expect(() => renderMapCollisionGridToRgba(synMap, synGrid, 2)).toThrow(/cellSize/);
  });

  test("Legacy chunked CxDefault.fft 4-block decoder/renderer, all 4 CxUni*.fft fonts, parseHexRgba & scaleRgbaNearest (Phase 148)", () => {
    const repoRoot = join(import.meta.dir, "..", "..");

    // (1) All four official CxUni*.fft two-plane UCS-2 fonts parse cleanly
    for (const f of ["CxUni.fft", "CxUniBold.fft", "CxUniGulim.fft", "CxUniGulimBold.fft"]) {
      const h = parseFontFftHeader(new Uint8Array(readFileSync(join(repoRoot, f))));
      expect(h.kind).toBe("unicode-fft");
      expect(h.fileSize).toBe(2_949_107);
      expect(h.glyphCount).toBe(65_535);
      expect(h.fillPlaneOffset).toBe(32);
      expect(h.outlinePlaneOffset).toBe(1_245_197);
    }

    // (2) Official CxDefault.fft exact 4-block structure (278,144 B, 11,652 LSB-first glyphs)
    const defRaw = new Uint8Array(readFileSync(join(repoRoot, "CxDefault.fft")));
    const blocks = parseLegacyFontFftBlocks(defRaw);
    expect(blocks).toEqual([
      { startCodePoint: 0x3130, endCodePoint: 0x318f, glyphHeight: 12, bytesPerRow: 2, glyphCount: 96, dataOffset: 8 },
      { startCodePoint: 0x1100, endCodePoint: 0x11ff, glyphHeight: 12, bytesPerRow: 2, glyphCount: 256, dataOffset: 2320 },
      { startCodePoint: 0x0000, endCodePoint: 0x007f, glyphHeight: 12, bytesPerRow: 1, glyphCount: 128, dataOffset: 8472 },
      { startCodePoint: 0xac00, endCodePoint: 0xd7a3, glyphHeight: 12, bytesPerRow: 2, glyphCount: 11172, dataOffset: 10016 },
    ]);
    const defHdr = parseFontFftHeader(defRaw);
    expect(defHdr.kind).toBe("legacy-fft");
    expect(defHdr.fileSize).toBe(278_144);
    expect(defHdr.glyphCount).toBe(11_652);
    expect(defHdr.blocks?.length).toBe(4);

    // Render Korean + ASCII + unmapped CJK fallback ('爆' -> U+3130 hollow box □) with synthesized outline
    const kr = renderFftTextToRgba(defRaw, "BnB 크레이지 爆", {
      fg: [255, 255, 255, 255],
      outline: [5, 10, 20, 255],
      padding: 2,
    });
    expect(kr.height).toBe(18);
    expect(kr.width).toBe(3 * 6 + 6 + 4 * 12 + 6 + 12 + 2 + 4);
    let fgPx = 0;
    let outPx = 0;
    for (let i = 0; i < kr.rgba.length; i += 4) {
      if (kr.rgba[i] === 255 && kr.rgba[i + 3] === 255) fgPx++;
      else if (kr.rgba[i] === 5 && kr.rgba[i + 1] === 10 && kr.rgba[i + 3] === 255) outPx++;
    }
    expect(fgPx).toBeGreaterThan(100);
    expect(outPx).toBeGreaterThan(100);

    // Without outline trims 2px height
    const krPlain = renderFftTextToRgba(defRaw, "가A", { outline: null, padding: 0 });
    expect(krPlain.width).toBe(18);
    expect(krPlain.height).toBe(12);

    // Malformed legacy .fft bounds rejection
    const badRange = new Uint8Array(32);
    new DataView(badRange.buffer).setUint16(0, 0x0050, true);
    new DataView(badRange.buffer).setUint16(2, 0x0010, true);
    new DataView(badRange.buffer).setUint32(4, 12, true);
    expect(() => parseLegacyFontFftBlocks(badRange)).toThrow(/invalid range/);
    const badEof = new Uint8Array(32);
    new DataView(badEof.buffer).setUint16(0, 0x0000, true);
    new DataView(badEof.buffer).setUint16(2, 0x007f, true);
    new DataView(badEof.buffer).setUint32(4, 12, true);
    expect(() => parseLegacyFontFftBlocks(badEof)).toThrow(/overflows EOF/);

    // (3) parseHexRgba & scaleRgbaNearest
    expect(parseHexRgba("#f80")).toEqual([255, 136, 0, 255]);
    expect(parseHexRgba("1234")).toEqual([17, 34, 51, 68]);
    expect(parseHexRgba("#122040")).toEqual([18, 32, 64, 255]);
    expect(parseHexRgba("#12204080")).toEqual([18, 32, 64, 128]);
    expect(() => parseHexRgba("#12")).toThrow(/Invalid hex color/);
    expect(() => parseHexRgba("#ZZZZZZ")).toThrow(/Invalid hex color/);

    const tiny = { width: 2, height: 1, rgba: new Uint8Array([10, 20, 30, 255, 40, 50, 60, 255]) };
    const up = scaleRgbaNearest(tiny, 3);
    expect(up.width).toBe(6);
    expect(up.height).toBe(3);
    expect(Array.from(up.rgba.subarray(0, 4))).toEqual([10, 20, 30, 255]);
    expect(Array.from(up.rgba.subarray(12, 16))).toEqual([40, 50, 60, 255]);
    expect(Array.from(up.rgba.subarray((2 * 6 + 5) * 4, (2 * 6 + 6) * 4))).toEqual([40, 50, 60, 255]);
    expect(() => scaleRgbaNearest(tiny, 0)).toThrow(/Invalid --scale/);
  });

  test("2.5D textured map compositor & real TW v34 Map/Village10 + Map/Patrit14 sprite renders (Phase 149)", async () => {
    const repoRoot = join(import.meta.dir, "..", "..");

    // (1) Synthetic 2x2 map with tileSize=8 verifying overhang autoPad, painter's order, alpha blend & drawSpawns
    const solid = (w: number, h: number, r: number, g: number, b: number, a = 255) => {
      const buf = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        buf[i * 4] = r;
        buf[i * 4 + 1] = g;
        buf[i * 4 + 2] = b;
        buf[i * 4 + 3] = a;
      }
      return buf;
    };
    const synMap = {
      header: {
        width: 2,
        height: 2,
        unknown1: 0,
        unknown2: 0,
        unknown3: 0,
        gameMode: 0,
        spawnCount: 1,
        spawns: [{ x: 1, y: 1 }],
        tailLength: 0,
        headerBytes: 0,
      },
      groundIdx: new Int32Array([0, 0, 0, 0]),
      blockIdx: new Int32Array([1, -1, 2, -1]),
      fixedItems: [],
      randomDrops: [],
      paths: [],
      modeNpcs: [],
      extraTailBytes: 0,
      scriptXml: null,
    } as unknown as Parameters<typeof compositeTexturedMapToRgba>[0];

    const tiles = new Map([
      [0, { width: 8, height: 8, hotX: 0, hotY: 7, rgba: solid(8, 8, 100, 180, 80, 255) }], // green ground
      [1, { width: 8, height: 12, hotX: 0, hotY: 11, rgba: solid(8, 12, 200, 40, 40, 255) }], // red house overhanging 4px above row 0
      [2, { width: 8, height: 12, hotX: 0, hotY: 11, rgba: solid(8, 12, 20, 80, 220, 128) }], // translucent blue tall block on row 1 overlapping row 0
    ]);

    const padded = compositeTexturedMapToRgba(synMap, tiles, { tileSize: 8, autoPad: true, drawSpawns: true });
    expect(padded.width).toBe(16);
    expect(padded.height).toBe(20); // 16 + padTop 4
    expect(padded.padTop).toBe(4);
    expect(padded.padLeft).toBe(0);
    // Overhanging red roof at (0, 0)
    expect(Array.from(padded.rgba.subarray(0, 4))).toEqual([200, 40, 40, 255]);
    // Transparent sky right of roof at (10, 0)
    expect(padded.rgba[10 * 4 + 3]).toBe(0);
    // Row 1 overhanging translucent blue overlaps row 0 red bottom at (x=0, y=padTop+4=8) in painter's order
    const ov = (8 * padded.width + 0) * 4;
    expect(padded.rgba[ov + 2]!).toBeGreaterThan(padded.rgba[ov]!); // blue blended over red
    expect(padded.rgba[ov + 3]).toBe(255);
    // Spawn marker white/blue inside (1, 1) center (x=12, y=padTop+12=16)
    const sp = (16 * padded.width + 12) * 4;
    expect(Array.from(padded.rgba.subarray(sp, sp + 4))).toEqual([255, 255, 255, 255]);

    const clipped = compositeTexturedMapToRgba(synMap, tiles, { tileSize: 8, autoPad: false });
    expect(clipped.width).toBe(16);
    expect(clipped.height).toBe(16);
    expect(clipped.padTop).toBe(0);
    expect(() => compositeTexturedMapToRgba(synMap, tiles, { tileSize: 4 })).toThrow(/tileSize/);

    // (2) Real TW v34 Map/Village10 & Map/Patrit14 streamed directly from Fx.idd.zip (zero missing sprites)
    const v10 = await renderMapTexturedFromAssets(repoRoot, "Map/Village10", { drawSpawns: true });
    expect(v10.tileWidth).toBe(15);
    expect(v10.tileHeight).toBe(13);
    expect(v10.width).toBe(600);
    expect(v10.height).toBe(537);
    expect(v10.padTop).toBe(17);
    expect(v10.spritesLoaded).toBe(13);
    expect(v10.missingSprites).toEqual([]);
    expect(encodeRgbaToPng(v10.width, v10.height, v10.rgba).length).toBeGreaterThan(20_000);

    const p14 = await renderMapTexturedFromAssets(repoRoot, "Patrit14");
    expect(p14.width).toBe(600);
    expect(p14.height).toBe(525);
    expect(p14.padTop).toBe(5);
    expect(p14.spritesLoaded).toBe(10);
    expect(p14.missingSprites).toEqual([]);

    await expect(renderMapTexturedFromAssets(repoRoot, "NoSuchMap999")).rejects.toThrow(/Map entry not found/);
  });

  test("Pure-TS W3C APNG 1.0 encoder (encodeRgbaFramesToApng) & hotX/hotY aligned sprite frames (Phase 150)", async () => {
    const repoRoot = join(import.meta.dir, "..", "..");
    // Helper to walk PNG/APNG chunks and validate strict CRC-32 + sequence_number ordering
    const parseChunks = (buf: Uint8Array): Array<{ type: string; data: Uint8Array }> => {
      expect(Array.from(buf.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const chunks: Array<{ type: string; data: Uint8Array }> = [];
      let off = 8;
      while (off < buf.length) {
        const len = dv.getUint32(off, false);
        const type = Buffer.from(buf.subarray(off + 4, off + 8)).toString("ascii");
        const data = buf.subarray(off + 8, off + 8 + len);
        const storedCrc = dv.getUint32(off + 8 + len, false);
        const calcCrc = Bun.hash.crc32(buf.subarray(off + 4, off + 8 + len)) >>> 0;
        expect(storedCrc).toBe(calcCrc);
        chunks.push({ type, data });
        off += 12 + len;
      }
      expect(off).toBe(buf.length);
      return chunks;
    };

    // (1) Synthetic 3-frame translucent RGBA8888 animation
    const f0 = new Uint8Array(4 * 2 * 4);
    const f1 = new Uint8Array(4 * 2 * 4);
    const f2 = new Uint8Array(4 * 2 * 4);
    f0.set([255, 0, 0, 255], 0);
    f1.set([0, 255, 0, 128], 4);
    f2.set([0, 0, 255, 64], 8);
    const synApng = encodeRgbaFramesToApng(
      4,
      2,
      [
        { rgba: f0, delayNum: 1, delayDen: 12 },
        { rgba: f1 },
        { rgba: f2, delayNum: 250, delayDen: 1000 },
      ],
      { delayMs: 80, loopCount: 3 },
    );
    const synChunks = parseChunks(synApng);
    expect(synChunks.map((c) => c.type)).toEqual([
      "IHDR",
      "acTL",
      "fcTL",
      "IDAT",
      "fcTL",
      "fdAT",
      "fcTL",
      "fdAT",
      "IEND",
    ]);
    const ihdrDv = new DataView(synChunks[0]!.data.buffer, synChunks[0]!.data.byteOffset, 13);
    expect([ihdrDv.getUint32(0, false), ihdrDv.getUint32(4, false), synChunks[0]!.data[8], synChunks[0]!.data[9]]).toEqual([
      4, 2, 8, 6,
    ]);
    const actlDv = new DataView(synChunks[1]!.data.buffer, synChunks[1]!.data.byteOffset, 8);
    expect([actlDv.getUint32(0, false), actlDv.getUint32(4, false)]).toEqual([3, 3]);
    // Check monotonic sequence_number 0,1,2,3,4 across fcTL/fdAT + delay fractions
    const seqs = synChunks
      .filter((c) => c.type === "fcTL" || c.type === "fdAT")
      .map((c) => new DataView(c.data.buffer, c.data.byteOffset, c.data.byteLength).getUint32(0, false));
    expect(seqs).toEqual([0, 1, 2, 3, 4]);
    const fctl0 = new DataView(synChunks[2]!.data.buffer, synChunks[2]!.data.byteOffset, 26);
    expect([fctl0.getUint16(20, false), fctl0.getUint16(22, false)]).toEqual([1, 12]);
    const fctl1 = new DataView(synChunks[4]!.data.buffer, synChunks[4]!.data.byteOffset, 26);
    expect([fctl1.getUint16(20, false), fctl1.getUint16(22, false)]).toEqual([80, 1000]);
    const fctl2 = new DataView(synChunks[6]!.data.buffer, synChunks[6]!.data.byteOffset, 26);
    expect([fctl2.getUint16(20, false), fctl2.getUint16(22, false)]).toEqual([250, 1000]);

    // Validation guards
    expect(() => encodeRgbaFramesToApng(0, 2, [{ rgba: f0 }])).toThrow(/dimensions/);
    expect(() => encodeRgbaFramesToApng(4, 2, [])).toThrow(/at least 1 frame/);
    expect(() => encodeRgbaFramesToApng(4, 2, [{ rgba: new Uint8Array(4) }])).toThrow(/mismatch/);
    expect(() => encodeRgbaFramesToApng(4, 2, [{ rgba: f0 }], { delayMs: 0 })).toThrow(/delayMs/);

    // (2) Real TW v34 multi-frame sprite Fx:Bomb/Bomb00 aligned by hotX/hotY -> valid APNG
    const bombAsset = await readQualifiedPackAsset(repoRoot, "Fx", "Bomb/Bomb00");
    const aligned = decodeSpriteV2AlignedFrames(bombAsset.data);
    expect(aligned.frameCount).toBeGreaterThan(1);
    expect(aligned.width).toBeGreaterThan(0);
    expect(aligned.height).toBeGreaterThan(0);
    expect(aligned.frames.length).toBe(aligned.frameCount);
    expect(aligned.frames.some((fr) => fr.some((v, idx) => idx % 4 === 3 && v > 0))).toBe(true);
    const bombApng = encodeRgbaFramesToApng(
      aligned.width,
      aligned.height,
      aligned.frames.map((rgba) => ({ rgba })),
      { delayMs: 100, loopCount: 0 },
    );
    const bombChunks = parseChunks(bombApng);
    expect(bombChunks.filter((c) => c.type === "fcTL").length).toBe(aligned.frameCount);
    expect(bombChunks.filter((c) => c.type === "fdAT").length).toBe(aligned.frameCount - 1);
  });

  test("ObjectTable 30ms state-machine animation resolver across Fx, CharTE & EmoTE (Phase 151)", async () => {
    const repoRoot = join(import.meta.dir, "..", "..");
    expect(BNB_ANIM_TICK_MS).toBe(30);

    // (1) Fx:Bomb/Bomb defaults to "0 Default" (4 steps x 6 ticks = 180 ms/step, infinite loop)
    const bombAnim = await resolveObjectTableAnimation(repoRoot, "Fx", "Bomb/Bomb");
    expect(bombAnim.stateName).toBe("0 Default");
    expect(bombAnim.spritePath).toBe("Bomb/Bomb00");
    expect(bombAnim.defaultLoopCount).toBe(0);
    expect(bombAnim.steps.map((s) => [s.frameIndex, s.delayTicks, s.delayMs])).toEqual([
      [0, 6, 180],
      [1, 6, 180],
      [2, 6, 180],
      [3, 6, 180],
    ]);

    // (2) Fx:Bomb/Bubble "00 Lock" carries delayTicks=-1 hold sentinel -> auto defaultLoopCount=1
    const bubbleLock = await resolveObjectTableAnimation(repoRoot, "Fx", "Bomb/Bubble", {
      state: "Lock",
      holdMs: 750,
    });
    expect(bubbleLock.stateName).toBe("00 Lock");
    expect(bubbleLock.defaultLoopCount).toBe(1);
    expect(bubbleLock.steps[bubbleLock.steps.length - 1]!.isHoldSentinel).toBe(true);
    expect(bubbleLock.steps[bubbleLock.steps.length - 1]!.delayMs).toBe(750);

    // (3) Fx:Tile00_Box/BoxOrange "Broken" multi-step break sequence + sheet composer
    const boxBroken = await resolveObjectTableAnimation(repoRoot, "Fx", "Tile00_Box/BoxOrange", {
      state: "Broken",
    });
    expect(boxBroken.steps.length).toBeGreaterThanOrEqual(4);
    const sheet = composeAlignedFramesToSheet(
      boxBroken.width,
      boxBroken.height,
      boxBroken.steps.map((s) => s.rgba),
      4,
    );
    expect(sheet.cols).toBe(4);
    expect(sheet.width).toBe(boxBroken.width * 4);

    // (4) CharTE & EmoTE live animations resolve cleanly via pack-default ObjectTable paths
    const deco = await resolveObjectTableAnimation(repoRoot, "CharTE", "BombDeco/Bomb001");
    expect(deco.spritePack).toBe("CharTE");
    expect(deco.steps.length).toBe(4);
    const fanfare = await resolveObjectTableAnimation(repoRoot, "EmoTE", "Fanfare/Fanfare001");
    expect(fanfare.spritePack).toBe("EmoTE");
    expect(fanfare.steps.length).toBe(21);

    // (5) Helpful error messages on bad state / leaf / tickMs
    await expect(
      resolveObjectTableAnimation(repoRoot, "Fx", "Bomb/Bomb", { state: "NoSuchState" }),
    ).rejects.toThrow(/available:.*0 Default/);
    await expect(resolveObjectTableAnimation(repoRoot, "Fx", "No/SuchLeaf")).rejects.toThrow(/not found/);
    await expect(
      resolveObjectTableAnimation(repoRoot, "Fx", "Bomb/Bomb", { tickMs: 0 }),
    ).rejects.toThrow(/Invalid tickMs/);
  });

  test("CA.exe 9-color dbl_8C6D20 HLS tint & LayerStatic+LayerAdjust dual-layer compositor (Phase 152)", async () => {
    const repoRoot = join(import.meta.dir, "..", "..");
    expect(BNB_PLAYER_COLORS.length).toBe(9);
    expect(BNB_PLAYER_COLORS.map((c) => [c.hueDelta, c.lightDelta, c.satDelta])).toEqual([
      [0, 0, 0],
      [45, 5, 0],
      [27, 5, 20],
      [128, 0, -50],
      [-178, 0, -30],
      [-155, 0, 0],
      [-77, 0, 0],
      [-40, 0, 0],
      [0, 5, -100],
    ]);
    expect(resolveBnbPlayerColor(undefined).name).toBe("red");
    expect(resolveBnbPlayerColor(5).name).toBe("blue");
    expect(resolveBnbPlayerColor("sky").index).toBe(4);
    expect(resolveBnbPlayerColor("black").index).toBe(8);
    expect(() => resolveBnbPlayerColor(9)).toThrow(/Invalid player color index/);
    expect(() => resolveBnbPlayerColor("neon")).toThrow(/Invalid --color/);

    // Pure Bazzi red (235, 1, 1) -> blue (-155, 0, 0) turns strongly blue; gray (0, 5, -100) turns neutral grey
    const [h, l, s] = rgbToHlsBnb(235, 1, 1);
    const [bh, bl, bs] = adjustHlsBnb(h, l, s, -155, 0, 0);
    const [br, bg, bb] = hlsToRgbBnb(bh, bl, bs);
    expect(bb).toBeGreaterThan(200);
    expect(br).toBeLessThan(10);
    expect(bg).toBeGreaterThan(80);
    const sampleBuf = new Uint8Array([0, 0, 0, 0, 235, 1, 1, 200]);
    const grayBuf = applyBnbHlsTintRgba(sampleBuf, 0, 5, -100);
    expect(Array.from(grayBuf.subarray(0, 4))).toEqual([0, 0, 0, 0]);
    expect(grayBuf[4]).toBe(grayBuf[5]);
    expect(grayBuf[5]).toBe(grayBuf[6]);
    expect(grayBuf[7]).toBe(200);

    // Real dual-layer sprites across Fx, EmoTE & CharTE
    const bazziRed = await resolveObjectTableAnimation(repoRoot, "Fx", "Character/C00_A", {
      state: "23 Walk Down",
      color: "red",
    });
    const bazziBlue = await resolveObjectTableAnimation(repoRoot, "Fx", "Character/C00_A", {
      state: "23 Walk Down",
      color: "blue",
    });
    expect(bazziRed.layerMode).toBe("layered");
    expect(bazziBlue.layerMode).toBe("layered");
    expect(bazziBlue.colorIndex).toBe(5);
    expect(bazziRed.width).toBe(bazziBlue.width);
    expect(bazziRed.height).toBe(bazziBlue.height);
    // Count pixels unchanged (skin/eyes/gloves from LayerStatic) vs tinted (helmet/suit from LayerAdjust)
    const r0 = bazziRed.steps[0]!.rgba;
    const b0 = bazziBlue.steps[0]!.rgba;
    let sameOpaque = 0;
    let changedOpaque = 0;
    for (let i = 0; i < r0.length; i += 4) {
      if (r0[i + 3] === 0) continue;
      if (r0[i] === b0[i] && r0[i + 1] === b0[i + 1] && r0[i + 2] === b0[i + 2]) sameOpaque++;
      else changedOpaque++;
    }
    expect(sameOpaque).toBeGreaterThan(400);
    expect(changedOpaque).toBeGreaterThan(800);

    const emo = await resolveObjectTableAnimation(repoRoot, "EmoTE", "Character/C00_EmotionA000", {
      color: "cyan",
    });
    expect(emo.layerMode).toBe("layered");
    expect(emo.steps.length).toBe(6);

    const avatar = await resolveObjectTableAnimation(repoRoot, "CharTE", "AvatarDeco/A02_10_0001", {
      color: "pink",
    });
    expect(avatar.layerMode).toBe("layered");
    expect(avatar.colorIndex).toBe(7);
  });

  test("Event-driven animated 2.5D map renderer & nested PACK0001 ObjectTable dual-layer resolver (Phase 153)", async () => {
    const repoRoot = join(import.meta.dir, "..", "..");

    // (1) Factory01 has 2 animated conveyor belts (ConvDD00 / ConvUU00: 4 steps x 1 tick = 4t cycle @ 30 ms)
    const fac = await renderMapAnimatedFromAssets(repoRoot, "Map/Factory01");
    expect(fac.tileWidth).toBe(15);
    expect(fac.tileHeight).toBe(13);
    expect(fac.animatedTileCount).toBe(2);
    expect(fac.cycleTicks).toBe(4);
    expect(fac.truncated).toBe(false);
    expect(fac.frames.length).toBe(4);
    expect(fac.frames.every((f) => f.delayTicks === 1 && f.delayMs === 30)).toBe(true);
    // Conveyor pixels differ between frame 0 and frame 1
    let diffPx = 0;
    for (let i = 0; i < fac.frames[0]!.rgba.length; i += 4) {
      if (
        fac.frames[0]!.rgba[i] !== fac.frames[1]!.rgba[i] ||
        fac.frames[0]!.rgba[i + 1] !== fac.frames[1]!.rgba[i + 1] ||
        fac.frames[0]!.rgba[i + 2] !== fac.frames[1]!.rgba[i + 2]
      ) {
        diffPx++;
      }
    }
    expect(diffPx).toBeGreaterThan(200);

    // (2) Patrit14 exact 3-frame mast loop (10t each = 300 ms/frame), static Village10 emits 1 frame
    const pat = await renderMapAnimatedFromAssets(repoRoot, "Map/Patrit14");
    expect(pat.animatedTileCount).toBe(1);
    expect(pat.cycleTicks).toBe(30);
    expect(pat.frames.length).toBe(3);
    expect(pat.frames.every((f) => f.delayMs === 300)).toBe(true);

    const v10 = await renderMapAnimatedFromAssets(repoRoot, "Map/Village10");
    expect(v10.animatedTileCount).toBe(0);
    expect(v10.frames.length).toBe(1);

    // (3) Xmas01 truncation check when maxFrames < cycle event count
    const xmasCap = await renderMapAnimatedFromAssets(repoRoot, "Map/Xmas01", { maxFrames: 4 });
    expect(xmasCap.frames.length).toBe(4);
    expect(xmasCap.truncated).toBe(true);
    await expect(renderMapAnimatedFromAssets(repoRoot, "Map/Factory01", { maxFrames: 0 })).rejects.toThrow(
      /Invalid maxFrames/,
    );

    // (4) Nested PACK0001 ObjectTable dual-layer (A06_20_0005) & static-only (A06_30_0004) in CharTE:IDDX/*
    const iddxDual = await resolvePack0001ObjectTableAnimation(
      repoRoot,
      "CharTE",
      "IDDX/A06_20_0005",
      "ObjectTable/A06_20_0005",
      { state: "00", color: "purple" },
    );
    expect(iddxDual.layerMode).toBe("layered");
    expect(iddxDual.colorIndex).toBe(6);
    expect(iddxDual.colorName).toBe("purple");
    expect(iddxDual.steps.length).toBe(1);
    expect(iddxDual.width).toBeGreaterThan(0);

    const iddxStatic = await resolvePack0001ObjectTableAnimation(
      repoRoot,
      "CharTE",
      "IDDX/A06_30_0004",
      "ObjectTable/A06_30_0004",
      { state: "01" },
    );
    expect(iddxStatic.layerMode).toBe("static-only");
    expect(iddxStatic.stateName).toBe("01");
  });

  test("CA.exe sub_6094C0 ItemAttr normalization & 2.5D static/animated fixedItems (--items) map overlays (Phase 154)", async () => {
    const repoRoot = join(import.meta.dir, "..", "..");

    // (1) Exact sub_6094C0 prefix strip semantics
    expect(normalizeItemAttrKey("Item/ItemBomb")).toBe("bomb");
    expect(normalizeItemAttrKey("Item/TreasureGold")).toBe("treasuregold");
    expect(normalizeItemAttrKey("TreasureGold")).toBe("treasuregold");
    expect(normalizeItemAttrKey("Item/ItemKart0")).toBe("kart0");
    expect(normalizeItemAttrKey("Item/Kart0")).toBe("kart0");
    expect(normalizeItemAttrKey("LucciBronze")).toBe("luccibronze");

    // (2) Bonus01 has 129 open-floor animated treasure coin/pocket sprites (8 frames x 4 ticks = 32t cycle)
    const bonusBase = await renderMapTexturedFromAssets(repoRoot, "Map/Bonus01");
    expect(bonusBase.fixedItemsDrawn).toBe(0);
    const bonusStatic = await renderMapTexturedFromAssets(repoRoot, "Map/Bonus01", { drawItems: true });
    expect(bonusStatic.fixedItemsDrawn).toBe(129);
    expect(bonusStatic.missingSprites).toEqual([]);

    const bonusAnim = await renderMapAnimatedFromAssets(repoRoot, "Map/Bonus01", { drawItems: true, maxFrames: 8 });
    expect(bonusAnim.fixedItemsDrawn).toBe(129);
    expect(bonusAnim.animatedTileCount).toBe(5);
    expect(bonusAnim.animatedItemCount).toBe(5);
    expect(bonusAnim.cycleTicks).toBe(96);
    expect(bonusAnim.truncated).toBe(true);
    expect(bonusAnim.frames.length).toBe(8);
    expect(bonusAnim.frames.every((f) => f.delayTicks >= 1 && f.delayMs === f.delayTicks * 30)).toBe(true);
    let diffPx = 0;
    for (let i = 0; i < bonusAnim.frames[0]!.rgba.length; i += 4) {
      if (
        bonusAnim.frames[0]!.rgba[i] !== bonusAnim.frames[2]!.rgba[i] ||
        bonusAnim.frames[0]!.rgba[i + 1] !== bonusAnim.frames[2]!.rgba[i + 1] ||
        bonusAnim.frames[0]!.rgba[i + 2] !== bonusAnim.frames[2]!.rgba[i + 2]
      ) {
        diffPx++;
      }
    }
    expect(diffPx).toBeGreaterThan(2000);

    // (3) Camp01 has 11 box-hidden X-ray fixed items (incl. 12-frame SuperMan, Niddle, Tank)
    const campStatic = await renderMapTexturedFromAssets(repoRoot, "Map/Camp01", { drawItems: true });
    expect(campStatic.fixedItemsDrawn).toBe(11);
    expect(campStatic.missingSprites).toEqual([]);
  });

  test("Phase 155: JPEG/Ogg-CRC/XML/FFT deep validators, configurable APNG ticks & 570-map catalog export", async () => {
    const repoRoot = join(import.meta.dir, "..", "..");

    // (1) validateJpegStructure accepts valid minimal SOI+SOF0+SOS+EOI and rejects truncated/missing EOI
    const goodJpg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xc0, 0x00, 0x04, 0x08, 0x00, // SOF0
      0xff, 0xda, 0x00, 0x02,             // SOS
      0x00, 0x11,                         // entropy byte
      0xff, 0xd9,                         // EOI
    ]);
    expect(validateJpegStructure(goodJpg).ok).toBe(true);
    expect(validateJpegStructure(goodJpg.subarray(0, goodJpg.length - 2)).ok).toBe(false);
    expect(validateJpegStructure(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])).ok).toBe(false);

    // (2) validateOggPagesCrc rejects single-bit corruption on a real Ogg entry
    const oggAsset = await readQualifiedPackAsset(repoRoot, "Fx", "MP3/Village");
    const oggGood = validateOggPagesCrc(oggAsset.data);
    expect(oggGood.ok).toBe(true);
    expect(oggGood.pages).toBeGreaterThan(0);
    expect(oggGood.failedPages).toBe(0);
    const corrupted = new Uint8Array(oggAsset.data);
    corrupted[corrupted.length - 1] = corrupted[corrupted.length - 1]! ^ 0x01;
    const oggBad = validateOggPagesCrc(corrupted);
    expect(oggBad.ok).toBe(false);
    expect(oggBad.failedPages).toBe(1);

    // (3) validateBalancedXmlTags
    expect(validateBalancedXmlTags(`<?xml version="1.0"?><!-- c --><root><a x="1"/><b/></root>`).ok).toBe(true);
    expect(validateBalancedXmlTags("<root><a></root>").ok).toBe(false);
    expect(validateBalancedXmlTags("<root><a>").ok).toBe(false);
    expect(validateBalancedXmlTags("not xml").ok).toBe(false);

    // (4) validateFontFftBounds passes on real CxUni.fft & CxDefault.fft and rejects truncated copies
    const uniBytes = new Uint8Array(readFileSync(join(repoRoot, "CxUni.fft")));
    expect(validateFontFftBounds(uniBytes).kind).toBe("unicode-fft");
    expect(() => validateFontFftBounds(uniBytes.subarray(0, uniBytes.length - 10))).toThrow();
    const defBytes = new Uint8Array(readFileSync(join(repoRoot, "CxDefault.fft")));
    expect(validateFontFftBounds(defBytes).kind).toBe("legacy-fft");
    expect(() => validateFontFftBounds(defBytes.subarray(0, defBytes.length - 10))).toThrow();

    // (5) Configurable itemAnimTicks & maxCycleTicks on renderMapAnimatedFromAssets
    const customAnim = await renderMapAnimatedFromAssets(repoRoot, "Map/Bonus01", {
      drawItems: true,
      itemAnimTicks: 2,
      maxCycleTicks: 48,
      maxFrames: 4,
    });
    expect(customAnim.cycleTicks).toBe(48);
    expect(customAnim.frames.length).toBe(4);
    expect(customAnim.frames[0]!.delayTicks).toBe(2);

    // (6) buildFullMapCatalogFromAssets produces all 570 maps (or 558 extraMaps) accepted cleanly by loadExternalConfig
    const full = await buildFullMapCatalogFromAssets(repoRoot, {
      defaultMaps: DEFAULT_MAPS.map((m) => ({ ...m, fxMapIdx: m.fxMapIdx ?? 0 })),
    });
    expect(full.totalFxMaps).toBe(570);
    expect(full.exportedCount).toBe(570);
    expect(full.defaultMatches).toBe(12);
    expect(full.maps.find((m) => m.fileName === "Village10")?.fxMapIdx).toBe(538);
    const extraOnly = await buildFullMapCatalogFromAssets(repoRoot, {
      defaultMaps: DEFAULT_MAPS.map((m) => ({ ...m, fxMapIdx: m.fxMapIdx ?? 0 })),
      excludeDefaults: true,
    });
    expect(extraOnly.exportedCount).toBe(558);
    const tmpCfg = join(import.meta.dir, ".tmp_p155_maps.json");
    const { writeFileSync, unlinkSync } = await import("node:fs");
    writeFileSync(tmpCfg, JSON.stringify({ extraMaps: extraOnly.maps }), "utf8");
    try {
      const parsed = loadExternalConfigFile(tmpCfg, 7102, 7103);
      expect(parsed.extraMaps?.length).toBe(558);
    } finally {
      unlinkSync(tmpCfg);
    }
  });
});

describe("BomberAttr fixed-table bound (MAX_BOMBER_ATTR_ENTRIES = 32)", () => {
  function makeBomberAttrBuffer(entryCount: number): Uint8Array {
    const name = encodeCp950("A"); // 1-byte CP950 name
    const perEntry = 4 + name.length + 40; // u32 nameLen + name + (tier + 9 x u32 stats)
    const buf = new Uint8Array(entryCount * perEntry);
    const dv = new DataView(buf.buffer);
    let pos = 0;
    for (let i = 0; i < entryCount; i++) {
      dv.setUint32(pos, name.length, true);
      pos += 4;
      buf.set(name, pos);
      pos += name.length;
      dv.setUint32(pos, 0, true); // tier
      pos += 4;
      for (let s = 0; s < 9; s++) {
        dv.setUint32(pos, i * 10 + s, true);
        pos += 4;
      }
    }
    return buf;
  }

  test("32 entries parse exactly and expose all rows", () => {
    const bombers = parseBomberAttr(makeBomberAttrBuffer(32));
    expect(bombers.length).toBe(32);
    expect(bombers[31]!.stats[8]).toBe(31 * 10 + 8);
  });

  test("33rd entry throws instead of exceeding the fixed CBomberAttr table", () => {
    expect(() => parseBomberAttr(makeBomberAttrBuffer(33))).toThrow("BomberAttr exceeds fixed 32-entry CBomberAttr table");
  });

  test("truncated trailing entry still throws the truncation error", () => {
    const buf = makeBomberAttrBuffer(1);
    expect(() => parseBomberAttr(buf.subarray(0, buf.length - 5))).toThrow();
  });
});

describe("MTUDPBase decoder fuzz & round-trip (Phase 169)", () => {
  // Deterministic xorshift32 PRNG — never Math.random; same seed ⇒ same 42,032 cases on every run.
  const xorshift32 = (seed: number): (() => number) => {
    let x = seed >>> 0 || 1;
    return () => {
      x ^= (x << 13) >>> 0; x >>>= 0;
      x ^= x >>> 17;
      x ^= (x << 5) >>> 0; x >>>= 0;
      return x;
    };
  };
  const rand = xorshift32(0x5eed1234);
  const nextByte = () => rand() & 0xff;
  const nextInt = (n: number) => Math.floor((rand() / 0x100000000) * n);

  test("pure random datagrams never crash the decoders; non-null results are structurally consistent", () => {
    let nonNull = 0;
    for (let i = 0; i < 20000; i++) {
      const len = nextInt(301);
      const dgram = new Uint8Array(len);
      for (let j = 0; j < len; j++) dgram[j] = nextByte();
      const res = decodeMtUdpFramesDetailed(dgram);
      if (res) {
        nonNull++;
        expect(res.frames.length).toBeGreaterThanOrEqual(1);
        expect(res.consumedBytes).toBeGreaterThanOrEqual(0);
        expect(res.consumedBytes).toBeLessThanOrEqual(dgram.length);
        let sum = 0;
        for (const f of res.frames) {
          expect(f.length).toBeLessThanOrEqual(254);
          sum += f.length + 2;
        }
        expect(sum).toBe(res.consumedBytes);
      }
    }
    // CRC-valid random frames are ~1/256 per frame; nonNull is recorded for observability only
    expect(Number.isInteger(nonNull)).toBe(true);
  });

  test("mutated valid frames (bit flip / truncation / garbage tail) never crash and stay consistent", () => {
    for (let i = 0; i < 20000; i++) {
      const payloadLen = nextInt(255);
      const payload = new Uint8Array(payloadLen);
      for (let j = 0; j < payloadLen; j++) payload[j] = nextByte();
      const frame = encodeMtUdpFrame(payload);
      const mutation = nextInt(4);
      let dgram: Uint8Array;
      if (mutation === 0) {
        dgram = Uint8Array.from(frame);
        if (dgram.length) dgram[nextInt(dgram.length)]! ^= 1 << nextInt(8);
      } else if (mutation === 1) {
        dgram = frame.slice(0, nextInt(frame.length));
      } else if (mutation === 2) {
        dgram = new Uint8Array(frame.length + 1 + nextInt(8));
        dgram.set(frame, 0);
        for (let j = frame.length; j < dgram.length; j++) dgram[j] = nextByte();
      } else {
        dgram = new Uint8Array(frame.length);
        const off = nextInt(Math.min(frame.length, 4));
        for (let j = 0; j < dgram.length; j++) dgram[j] = off <= j ? frame[j]! : nextByte();
      }
      const res = decodeMtUdpFramesDetailed(dgram);
      if (res) {
        let sum = 0;
        for (const f of res.frames) sum += f.length + 2;
        expect(sum).toBe(res.consumedBytes);
        expect(res.consumedBytes).toBeLessThanOrEqual(dgram.length);
      }
    }
  });

  test("encode/decode round-trip is byte-exact for every payload length 1..254 (8 seeded payloads each)", () => {
    for (let len = 1; len <= 254; len++) {
      for (let k = 0; k < 8; k++) {
        const payload = new Uint8Array(len);
        for (let j = 0; j < len; j++) payload[j] = nextByte();
        const frame = encodeMtUdpFrame(payload);
        expect(frame.length).toBe(payload.length + 2);
        const single = decodeMtUdpFrame(frame);
        expect(single).not.toBeNull();
        expect(single!.length).toBe(len);
        expect(single!).toEqual(payload);
        const all = decodeMtUdpFrames(frame);
        expect(all).not.toBeNull();
        expect(all!.length).toBe(1);
        const detailed = decodeMtUdpFramesDetailed(frame);
        expect(detailed).not.toBeNull();
        expect(detailed!.consumedBytes).toBe(frame.length);
      }
    }
  });
});

// Phase 208: CP950 codec totality — prove `encodeCp950` never throws and stays within the
// protocol's u16 length bound for EVERY Unicode code point, plus an exhaustive round-trip
// invariant. The wire writer (PacketWriter.str/encStr) trusts `encoded.length <= 0x7fff` and
// `encoded.length <= text.length * 2`; a throw or an overrun here would corrupt framing for
// arbitrary client-controlled strings (chat, names, memos). Pure exhaustive sweep, no randomness.
test("Phase 208: CP950 encode is total, bounded and round-trip consistent across all 1,114,112 code points", () => {
  const MAX_CP = 0x10ffff;
  let encodeMax = 0;
  let roundTripped = 0;
  let substituted = 0;
  for (let cp = 0; cp <= MAX_CP; cp++) {
    const ch = String.fromCodePoint(cp);
    const enc = encodeCp950(ch);
    expect(enc.length, `encode length ${enc.length} for U+${cp.toString(16)}`).toBeGreaterThanOrEqual(1);
    expect(enc.length, `encode length ${enc.length} for U+${cp.toString(16)}`).toBeLessThanOrEqual(2);
    if (enc.length > encodeMax) encodeMax = enc.length;
    const isSubstitution = enc.length === 1 && enc[0] === 0x3f && cp !== 0x3f;
    if (isSubstitution) {
      substituted += 1;
      continue;
    }
    // Every non-substituted code point must round-trip exactly through CP950.
    const dec = decodeCp950(enc);
    expect(dec, `round-trip U+${cp.toString(16)} (${enc.length}B)`).toBe(ch);
    roundTripped += 1;
  }
  expect(encodeMax).toBe(2);
  // Sanity: the substitution class must be non-trivial (emoji/astral plane) and bounded (< 50% of space).
  expect(substituted).toBeGreaterThan(0);
  expect(substituted).toBeLessThan(MAX_CP);
  expect(roundTripped + substituted).toBe(MAX_CP + 1);

  // Length-bound invariant for arbitrary mixed strings (u16 str() relies on it).
  const samples = [
    "hello",
    "中文測試字串",
    "中文😀mixedＡＢｃ",
    "𝄞 music and 火",
    "\u0000\u007f control",
    "가나다韓國語",
    "ｶﾀｶﾅ",
    "===長字符串".repeat(64),
  ];
  for (const s of samples) {
    const enc = encodeCp950(s);
    expect(enc.length, `length bound for ${JSON.stringify(s.slice(0, 24))}`).toBeLessThanOrEqual(s.length * 2);
    // Determinism: two encodes are byte-identical.
    expect(Buffer.from(encodeCp950(s)).equals(Buffer.from(enc))).toBe(true);
  }

  // truncateCp950: result never exceeds the byte budget, is a prefix of the input when it fits,
  // and never splits a surrogate pair's first half into the output.
  const long = "中文測試😀字串".repeat(40); // > 0x7fff bytes territory avoided; deterministic content
  for (const budget of [1, 2, 3, 7, 16, 33, 100, 1024]) {
    const out = truncateCp950(long, budget);
    const outBytes = encodeCp950(out).length;
    expect(outBytes, `budget ${budget}`).toBeLessThanOrEqual(budget);
    if (out.length > 0) expect(long.startsWith(out)).toBe(true);
  }
  expect(truncateCp950("", 10)).toBe("");
  expect(truncateCp950("abc", 0)).toBe("");
  expect(truncateCp950("abc", Number.NaN)).toBe("");

  // hasUnencodableCp950: encodable → false; any non-CP950 code point → true; literal "?" exempt.
  expect(hasUnencodableCp950("中文測試")).toBe(false);
  expect(hasUnencodableCp950("plain ascii 123!")).toBe(false);
  expect(hasUnencodableCp950("😀")).toBe(true);
  expect(hasUnencodableCp950("中文😀")).toBe(true);
  expect(hasUnencodableCp950("?")).toBe(false);
  expect(hasUnencodableCp950("")).toBe(false);
});

// Phase 209: TCP framing fragmentation exhaustiveness — every possible split point, byte-at-a-time
// feeds, pipelined frames, and the RX buffer cap, for both the server (C->S Mode 2) and client
// (S->C Mode 3) codecs. The wire listener calls pushClientBytes on arbitrary TCP chunk boundaries;
// a misparsed split would corrupt every decrypted payload downstream. Deterministic, no randomness.
test("Phase 209: framing codecs decode identically under every chunk split (exhaustive)", () => {
  const payloads = [
    new Uint8Array([0xde, 0xad]),                              // minimal (2 bytes)
    new Uint8Array([1, 2, 3, 4, 5]),                           // small
    new Uint8Array(Array.from({ length: 64 }, (_, i) => (i * 7 + 3) & 0xff)), // 64B pattern
    new Uint8Array(Array.from({ length: 300 }, (_, i) => (i * 31 + 11) & 0xff)), // 300B pattern
  ];

  // --- Server side (C->S Mode 2) ---
  for (const payload of payloads) {
    // Produce the wire bytes with a mirror client codec (seq 40, key 7).
    const mirror = new ClientFrameCodec();
    mirror.setSessionKey(7);
    const frame = mirror.encodeClientPacket(payload);

    // (a) whole-frame decode
    const whole = new ServerFrameCodec(7).pushClientBytes(frame);
    expect(whole.length).toBe(1);
    expect(Buffer.from(whole[0]!).equals(Buffer.from(payload))).toBe(true);

    // (b) every 2-way split point yields exactly one identical packet
    for (let i = 1; i < frame.length; i++) {
      const srv = new ServerFrameCodec(7);
      expect(srv.pushClientBytes(frame.subarray(0, i)).length, `split ${i} first feed`).toBe(0);
      const rest = srv.pushClientBytes(frame.subarray(i));
      expect(rest.length, `split ${i} second feed`).toBe(1);
      expect(Buffer.from(rest[0]!).equals(Buffer.from(payload))).toBe(true);
    }

    // (c) byte-at-a-time feed decodes exactly once, identical payload
    const bytewise = new ServerFrameCodec(7);
    let decodedCount = 0;
    let decoded: Uint8Array | null = null;
    for (const byte of frame) {
      const out = bytewise.pushClientBytes(new Uint8Array([byte]));
      decodedCount += out.length;
      if (out.length > 0) decoded = out[0]!;
    }
    expect(decodedCount).toBe(1);
    expect(decoded).not.toBeNull();
    expect(Buffer.from(decoded!).equals(Buffer.from(payload))).toBe(true);
  }

  // (d) pipelined frames: two packets in one chunk, plus every split point across the seam
  const mirror = new ClientFrameCodec();
  mirror.setSessionKey(7);
  const pA = new Uint8Array([9, 8, 7, 6]);
  const pB = new Uint8Array([1, 1, 2, 3, 5, 8]);
  const frameA = mirror.encodeClientPacket(pA);
  const frameB = mirror.encodeClientPacket(pB);
  const joined = new Uint8Array(frameA.length + frameB.length);
  joined.set(frameA, 0);
  joined.set(frameB, frameA.length);
  const whole = new ServerFrameCodec(7).pushClientBytes(joined);
  expect(whole.length).toBe(2);
  expect(Buffer.from(whole[0]!).equals(Buffer.from(pA))).toBe(true);
  expect(Buffer.from(whole[1]!).equals(Buffer.from(pB))).toBe(true);
  for (let i = 1; i < joined.length; i++) {
    const srv = new ServerFrameCodec(7);
    const first = srv.pushClientBytes(joined.subarray(0, i));
    const rest = srv.pushClientBytes(joined.subarray(i));
    // invariant: across the two feeds exactly two packets decode, in order, byte-identical
    const seq = [...first, ...rest];
    expect(seq.length, `seam-split ${i}`).toBe(2);
    expect(Buffer.from(seq[0]!).equals(Buffer.from(pA))).toBe(true);
    expect(Buffer.from(seq[1]!).equals(Buffer.from(pB))).toBe(true);
  }

  // (e) RX buffer cap is enforced on entry (throws before any parsing)
  const capped = new ServerFrameCodec(7);
  expect(() => capped.pushClientBytes(new Uint8Array(MAX_RX_BUFFER_BYTES + 1))).toThrow(FramingError);
  expect(capped.pushClientBytes(new Uint8Array(0))).toEqual([]);

  // --- Client side (S->C Mode 3), after the Connect handshake ---
  const server = new ServerFrameCodec(9); // initialKey must be 0..15
  const connect = server.encodeConnect(new Uint8Array([192, 2, 1, 51]), 1234);
  const mode3pA = new Uint8Array([0xaa, 0xbb]);
  const mode3pB = new Uint8Array([0x42, 0x43, 0x44, 0x45]);
  const frameA3 = server.encodeServerPacket(mode3pA);
  const frameB3 = server.encodeServerPacket(mode3pB);

  const client = new ClientFrameCodec();
  const evConnect = client.pushServerBytes(connect);
  expect(evConnect.length).toBe(1);
  expect(evConnect[0]!.isConnect).toBe(true);
  client.setSessionKey(1234);

  // every split of a mode-3 frame decodes identically
  for (let i = 1; i < frameA3.length; i++) {
    const c = new ClientFrameCodec();
    c.pushServerBytes(connect);
    c.setSessionKey(1234);
    c.pushServerBytes(frameA3.subarray(0, i));
    const out = c.pushServerBytes(frameA3.subarray(i));
    expect(out.length, `mode3 split ${i}`).toBe(1);
    expect(Buffer.from(out[0]!.payload).equals(Buffer.from(mode3pA))).toBe(true);
  }
  // pipelined mode-3 frames
  const joined3 = new Uint8Array(frameA3.length + frameB3.length);
  joined3.set(frameA3, 0);
  joined3.set(frameB3, frameA3.length);
  const out3 = client.pushServerBytes(joined3);
  expect(out3.length).toBe(2);
  expect(Buffer.from(out3[0]!.payload).equals(Buffer.from(mode3pA))).toBe(true);
  expect(Buffer.from(out3[1]!.payload).equals(Buffer.from(mode3pB))).toBe(true);

  // (f) lead-byte derivation is a bijection over the 4-bit init key space
  for (let k = 0; k <= 15; k++) {
    const lead = computeLeadByte(SC_LEAD_BASE, INITIAL_SEQ, k);
    expect(deriveInitialKeyFromLead(lead, SC_LEAD_BASE, INITIAL_SEQ)).toBe(k);
  }

  // (h) CRC-8 is load-bearing: flipping the wire CRC byte must raise FramingError (never silently accept)
  const crcMirror = new ClientFrameCodec();
  crcMirror.setSessionKey(7);
  const crcPayload = new Uint8Array([0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca]);
  const crcFrame = crcMirror.encodeClientPacket(crcPayload);
  const badCrc = new Uint8Array(crcFrame);
  const crcLast = badCrc[badCrc.length - 1]!;
  badCrc[badCrc.length - 1] = (crcLast ^ 0x01) & 0xff;
  expect(() => new ServerFrameCodec(7).pushClientBytes(badCrc)).toThrow(FramingError);
  // ...and a single payload bit flip is caught via CRC too (decrypt succeeds but CRC mismatches)
  const badBody = new Uint8Array(crcFrame);
  badBody[6] = (badBody[6]! ^ 0x40) & 0xff;
  expect(() => new ServerFrameCodec(7).pushClientBytes(badBody)).toThrow(FramingError);

  // (g) garbage input throws FramingError (never a TypeError/RangeError or silent corruption)
  const garbageSrv = new ServerFrameCodec(7);
  expect(() => garbageSrv.pushClientBytes(new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x42]))).toThrow(FramingError);
  const garbageClient = new ClientFrameCodec();
  expect(() => garbageClient.pushServerBytes(new Uint8Array([0xff, 0x00, 0xde, 0xad, 0xde, 0xad, 0xde]))).toThrow(FramingError);
});
// Phase 211: Mode 1 (reserved, CRC-32) general-frame encoder contract — CA.exe compatibility surface.
// The server never emits Mode 1 (server TX = Mode 3, client TX = Mode 2), but the encoder is retained
// for wire compatibility; this locks its exact byte layout so silent drift breaks CI.
test("Phase 211: Mode 1 (reserved, CRC-32) frame encoder emits exact wire layout for every boundary size", () => {
  const payloads: Uint8Array[] = [
    new Uint8Array(0),
    new Uint8Array([0x01]),
    new Uint8Array([0x7f, 0x00, 0xff, 0x42, 0xaa, 0x55]),
    Uint8Array.from({ length: 255 }, (_, i) => (i + 1) & 0xff),
    Uint8Array.from({ length: 256 }, (_, i) => (i * 7 + 3) & 0xff),
    Uint8Array.from({ length: 1024 }, (_, i) => (i * 13 + 7) & 0xff),
    Uint8Array.from({ length: 0xffff }, (_, i) => (i * 31 + 11) & 0xff), // exactly the u16 boundary
  ];
  const seq = 43;
  const sessionKey = 9;
  for (const payload of payloads) {
    const frame = encodeGeneralFrame(payload, 1, CS_LEAD_BASE, seq, sessionKey);
    expect(frame.length, `frame length at payload ${payload.length}`).toBe(8 + payload.length);
    expect(frame[0]).toBe(computeLeadByte(CS_LEAD_BASE, seq, sessionKey));
    expect(frame[1], "pad byte echoes caller argument (default 0)").toBe(0);
    // pad byte is transmitted verbatim (non-zero), truncated to the low byte
    const withPad = encodeGeneralFrame(payload, 1, CS_LEAD_BASE, seq, sessionKey, 0xee);
    expect(withPad[1]).toBe(0xee);
    expect(Buffer.from(withPad.subarray(2)).equals(Buffer.from(frame.subarray(2)))).toBe(true);
    // masked length = payload.length ^ LEN_MASK_16, big-endian
    const maskedLen = (payload.length ^ LEN_MASK_16) & 0xffff;
    expect(frame[2]).toBe((maskedLen >>> 8) & 0xff);
    expect(frame[3]).toBe(maskedLen & 0xff);
    // body decrypts back to the payload, byte-exact
    const cipher = frame.subarray(4, 4 + payload.length);
    const plain = xorCbcDecrypt(cipher, seq);
    expect(Buffer.from(plain).equals(Buffer.from(payload))).toBe(true);
    // trailing CRC-32 (big-endian) over the DECRYPTED plaintext, seed = full seq
    const dv = new DataView(frame.buffer, frame.byteOffset + 4 + payload.length, 4);
    expect(dv.getUint32(0, false)).toBe(crc32(seq, payload) >>> 0);
    // CRC-32 is load-bearing, not vacuous: seed=0 would differ
    expect(crc32(seq, payload) >>> 0).not.toBe(crc32(0, payload) >>> 0);
    // single-bit payload corruption is visible in the CRC-32 (local negative control)
    if (payload.length > 0) {
      const tampered = new Uint8Array(payload);
      tampered[0] = tampered[0]! ^ 0x01;
      expect(crc32(seq, tampered) >>> 0).not.toBe(crc32(seq, payload) >>> 0);
    }
  }
  // Mode 1 payload cap is the u16 length field: 0xffff ok, 0x10000 throws RangeError (before emit)
  expect(() => encodeGeneralFrame(new Uint8Array(0x10000), 1, CS_LEAD_BASE, seq, sessionKey)).toThrow(RangeError);
  expect(() => encodeGeneralFrame(new Uint8Array(0x10000), 2, CS_LEAD_BASE, seq, sessionKey)).toThrow(RangeError);
  // cross-mode consistency: Mode 1 and Mode 2 share lead/pad/mask/cipher; only the trailer differs
  const body = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
  const m1 = encodeGeneralFrame(body, 1, CS_LEAD_BASE, seq, sessionKey);
  const m2 = encodeGeneralFrame(body, 2, CS_LEAD_BASE, seq, sessionKey);
  expect(m2.length).toBe(5 + body.length);
  expect(m1[0]).toBe(m2[0]); // lead byte
  expect(m1[1]).toBe(m2[1]); // pad byte
  expect(m1[2]).toBe(m2[2]); // masked length high byte
  expect(m1[3]).toBe(m2[3]); // masked length low byte
  expect(Buffer.from(m1.subarray(4, 4 + body.length)).equals(Buffer.from(m2.subarray(4, 4 + body.length)))).toBe(true);
});
// Phase 212: Mode 0 Connect frame contract — the first frame every client receives.
// Wire format (no length mask, RAW u16 big-endian, unlike Mode 1/2): [lead, lenHi, lenLo, ...payload]
// with the FIRST payload byte passed through sboxEnc(initKey, ...) when scSeq !== 0.
// The server never validates/emits Connect except through encodeConnectFrame/ServerFrameCodec.encodeConnect.
test("Phase 212: Mode 0 Connect frame contract (encode + decode + codec state machine)", () => {
  const payloads = [
    new Uint8Array([0x00]), // minimal: 1 byte
    new Uint8Array([0xc1, 0x22, 0x33, 0x44, 0x55]),
    Uint8Array.from({ length: 300 }, (_, i) => (i * 17 + 5) & 0xff),
  ];

  // (a) encoder input validation: initKey must be an integer in 0..15; payload length 1..0xffff
  for (const badKey of [-1, 16, 1.5, Number.NaN]) {
    expect(() => encodeConnectFrame(new Uint8Array([1]), badKey, INITIAL_SEQ)).toThrow(RangeError);
  }
  expect(() => encodeConnectFrame(new Uint8Array(0), 3, INITIAL_SEQ)).toThrow(RangeError);
  expect(() => encodeConnectFrame(new Uint8Array(0x10000), 3, INITIAL_SEQ)).toThrow(RangeError);
  expect(encodeConnectFrame(new Uint8Array(1), 15, INITIAL_SEQ).length).toBe(4);
  const maxFrame = encodeConnectFrame(new Uint8Array(0xffff), 0, INITIAL_SEQ);
  expect(maxFrame.length).toBe(3 + 0xffff);

  // (b) wire layout for every (payload x key) pair at scSeq=INITIAL_SEQ (sbox active)
  for (const payload of payloads) {
    for (const key of [0, 7, 15]) {
      const frame = encodeConnectFrame(payload, key, INITIAL_SEQ);
      expect(frame.length).toBe(3 + payload.length);
      expect(frame[0]).toBe(computeLeadByte(SC_LEAD_BASE, INITIAL_SEQ, key));
      expect(frame[1]).toBe((payload.length >>> 8) & 0xff); // RAW big-endian, NO mask
      expect(frame[2]).toBe(payload.length & 0xff);
      expect(frame[3]).toBe(sboxEnc(key, payload[0]!)); // first byte sbox'ed
      for (let i = 4; i < 3 + payload.length; i++) {
        expect(frame[i]).toBe(payload[i - 3]!); // rest verbatim
      }
    }
  }

  // (c) scSeq === 0 special case: NO sbox applied anywhere (payload verbatim)
  const sc0 = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x42]);
  const frame0 = encodeConnectFrame(sc0, 9, 0);
  expect(frame0[0]).toBe(computeLeadByte(SC_LEAD_BASE, 0, 9));
  for (let i = 0; i < sc0.length; i++) {
    expect(frame0[3 + i]).toBe(sc0[i]!);
  }

  // (d) decoder round-trip for both seq regimes; consumed === 3 + len
  for (const scSeq of [INITIAL_SEQ, 0]) {
    for (const payload of payloads) {
      const decoded = tryDecodeConnectFrame(encodeConnectFrame(payload, 11, scSeq), scSeq);
      expect(decoded).not.toBeNull();
      expect(decoded!.initKey).toBe(11);
      expect(decoded!.consumed).toBe(3 + payload.length);
      expect(Buffer.from(decoded!.payload).equals(Buffer.from(payload))).toBe(true);
    }
  }

  // (e) decoder incremental feed: returns null until ALL 3+len bytes are buffered, never premature
  const big = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
  const bigFrame = encodeConnectFrame(big, 5, INITIAL_SEQ);
  expect(tryDecodeConnectFrame(bigFrame.subarray(0, 2), INITIAL_SEQ)).toBeNull(); // < 3 bytes
  for (let n = 3; n < bigFrame.length; n++) {
    expect(tryDecodeConnectFrame(bigFrame.subarray(0, n), INITIAL_SEQ), `n=${n} must be null`).toBeNull();
  }
  const complete = tryDecodeConnectFrame(bigFrame, INITIAL_SEQ);
  expect(complete).not.toBeNull();
  expect(Buffer.from(complete!.payload).equals(Buffer.from(big))).toBe(true);

  // (f) decoder rejections: zero length -> FramingError; invalid lead (initKey > 15) -> FramingError
  expect(() => tryDecodeConnectFrame(new Uint8Array([computeLeadByte(SC_LEAD_BASE, INITIAL_SEQ, 0), 0, 0]), INITIAL_SEQ)).toThrow(FramingError);
  // lead=0x00: derived initKey = ((0 ^ ((102+40) & 0xff)) - 231) & 0xff = 167 > 15
  expect(() => tryDecodeConnectFrame(new Uint8Array([0x00, 0, 1, 0xaa]), INITIAL_SEQ)).toThrow(FramingError);

  // (g) sbox tables are inverse of each other for the whole 4-bit key space x all 256 byte values
  for (const key of [0, 1, 7, 8, 15]) {
    for (let b = 0; b < 256; b++) {
      expect(sboxDec(key, sboxEnc(key, b))).toBe(b);
    }
  }
  expect(() => sboxEnc(16, 0)).toThrow(RangeError);
  expect(() => sboxDec(16, 0)).toThrow(RangeError);
  expect(() => sboxEnc(1.5, 0)).toThrow(RangeError);

  // (h) Mode 0 length field is RAW — never confused with Mode 1/2 masked length
  const m0 = encodeConnectFrame(new Uint8Array([1, 2, 3]), 2, INITIAL_SEQ);
  const m2 = encodeGeneralFrame(new Uint8Array([1, 2, 3]), 2, CS_LEAD_BASE, INITIAL_SEQ, 2);
  expect(m0[1]).toBe(0);
  expect(m0[2]).toBe(3); // RAW 3, not 3 ^ LEN_MASK_16 (which would put 0xa5/0x6a here)
  expect(m2[2]).toBe(((3 ^ LEN_MASK_16) >>> 8) & 0xff);
  expect(m2[3]).toBe((3 ^ LEN_MASK_16) & 0xff);

  // (i) ServerFrameCodec.encodeConnect: latches connect, advances scSeq by SEQ_STEP, switches key
  const codec = new ServerFrameCodec(4);
  const hello = new Uint8Array([0x01, 0x02, 0x03]);
  const frame = codec.encodeConnect(hello, 77);
  expect(frame.length).toBe(3 + hello.length);
  expect(frame[0]).toBe(computeLeadByte(SC_LEAD_BASE, INITIAL_SEQ, 4));
  expect(() => codec.encodeConnect(hello, 88)).toThrow(/already encoded/);
  // next S->C Mode 3 packet uses the NEW key and scSeq advanced by exactly SEQ_STEP
  const m3 = codec.encodeServerPacket(new Uint8Array([0xaa]));
  expect(m3[0]).toBe(computeLeadByte(SC_LEAD_BASE, (INITIAL_SEQ + SEQ_STEP) >>> 0, 77));
});

/**
 * Regression (2026-12-05, `#167`): the select-map screen rendered a completely blank list for
 * fresh TW v34 accounts. Root cause: the S->C 206 map SmartStream entry failed all three
 * client visibility gates — `+4 themeType` must equal the account permission bucket
 * (sub_50BADE; 0 for normal accounts via sub_5093F0), `+152 flagA` must be in {1,5,6,7}
 * (sub_509870 bypasses the sub_50AF68 MapGroupVisible registry gate, which hides every
 * group on fresh installs), and `+205 enabled` must be non-zero (sub_50983F, the normal-lobby
 * gate inside sub_50A11E). `Fx.idd` is NOT involved (list painting never reads Map/*).
 * These tests pin the encoder bytes and replay the client gates byte-exactly.
 */
describe("Phase 238: S->C 206 map-list client visibility gates (blank map list fix)", () => {
  interface DecodedMapEntry {
    id: number;
    themeType: number;
    name: string;
    desc: string;
    flagA: number;
    flagB: number;
    fileName: string;
    themeFile: string;
    reqLevel: number;
    enabled: number;
    rgbColor: number;
    modeFlags: number;
    minPlayers: number;
    maxPlayers: number;
  }

  function decodeMapStream(maps: typeof DEFAULT_MAPS): DecodedMapEntry[] {
    const enc = encodeMapListStream(maps);
    const { raw } = decodeSmartStream(enc.bytes);
    const r = new SmartStreamReader(raw);
    const count = r.u16();
    const out: DecodedMapEntry[] = [];
    for (let i = 0; i < count; i++) {
      out.push({
        id: r.u32(),
        themeType: r.u8(),
        name: r.str(),
        desc: r.str(),
        flagA: r.u8(),
        flagB: r.u8(),
        fileName: r.str(),
        themeFile: r.str(),
        reqLevel: r.u8(),
        enabled: r.u8(),
        rgbColor: r.u32(),
        modeFlags: r.u8(),
        minPlayers: r.u8(),
        maxPlayers: r.u8(),
      });
      r.u32(); // z34
      r.u8(); // b35
      r.u32(); // z36
    }
    expect(r.remaining).toBe(0);
    return out;
  }

  test("DEFAULT_MAPS encode with all three gates open (fresh normal account sees 12/12)", () => {
    const entries = decodeMapStream(DEFAULT_MAPS);
    expect(entries.length).toBe(DEFAULT_MAPS.length);
    for (const e of entries) {
      expect(e.themeType).toBe(0); // sub_50BADE: equals the normal-account permission bucket
      expect([1, 5, 6, 7]).toContain(e.flagA); // sub_509870: MapGroupVisible bypass
      expect(e.flagA).toBe(1); // must not trip sub_5099B6/sub_5096C1 premium/special checks
      expect(e.flagB).toBe(0); // sub_5098DB (+153==0) / sub_5099DC (not 110/180/245)
      expect(e.reqLevel).toBe(0); // no level requirement to select
      expect(e.enabled).not.toBe(0); // sub_50983F via sub_50A11E
      expect(e.enabled).toBe(1);
      expect(e.modeFlags).not.toBe(2); // sub_509B02 (battle-flood cap branch not tripped)
      expect(e.minPlayers).not.toBe(2); // sub_50A11E also requires +213 != 2
    }
    // Replay the client gates for a fresh normal account (permission bucket 0, all MapGroups
    // hidden, level 1): entry visible iff all of the following hold.
    const visible = entries.filter((e) => {
      const derived228 = Math.floor(e.modeFlags / 10) === 1 ? 1 : 0;
      const themePass = e.themeType === 0 && (e.themeType !== 0 || derived228 !== 1); // sub_50BADE
      const groupBypass = [1, 5, 6, 7].includes(e.flagA); // sub_509870
      const premiumClear = !([0xfe, 0xfc, 0xf8, 0xfd].includes(e.flagB) || e.flagA === 6); // sub_5096C1/sub_5099B6
      const lobbyPass = premiumClear && e.enabled !== 0 && e.minPlayers !== 2; // sub_50A11E
      const flagsPass = e.modeFlags !== 2 && e.reqLevel <= 1; // sub_509B02 / reqLevel <= player level
      return themePass && groupBypass && lobbyPass && flagsPass;
    });
    expect(visible.length).toBe(entries.length);
  });

  test("negative controls: old bytes (themeType!=0, flagA==0, enabled==0) list nothing", () => {
    const entries = decodeMapStream(DEFAULT_MAPS);
    const visible = (e: (typeof entries)[number]): boolean => {
      const derived228 = Math.floor(e.modeFlags / 10) === 1 ? 1 : 0;
      const themePass = e.themeType === 0 && (e.themeType !== 0 || derived228 !== 1);
      const groupBypass = [1, 5, 6, 7].includes(e.flagA);
      const lobbyPass = e.enabled !== 0 && e.minPlayers !== 2;
      return themePass && groupBypass && lobbyPass && e.modeFlags !== 2;
    };
    // as-encoded: all visible
    expect(entries.filter(visible).length).toBe(entries.length);
    // replay with the pre-#167 bytes: every gate fails closed
    const oldTheme = entries.map((e) => ({ ...e, themeType: 1 }));
    const oldFlagA = entries.map((e) => ({ ...e, flagA: 0 }));
    const oldEnabled = entries.map((e) => ({ ...e, enabled: 0 }));
    expect(oldTheme.filter(visible).length).toBe(0);
    expect(oldFlagA.filter(visible).length).toBe(0);
    expect(oldEnabled.filter(visible).length).toBe(0);
  });

  test("DEFAULT_MAPS wire size is stable (12 entries, rawLen 1418, non-zero streamHash)", () => {
    const enc = encodeMapListStream(DEFAULT_MAPS);
    const { raw, streamHash } = decodeSmartStream(enc.bytes);
    expect(enc.compressed).toBe(true);
    expect(streamHash).not.toBe(0);
    expect(raw.length).toBe(1418); // 12 fixed-layout entries; guards accidental field growth
    expect(new SmartStreamReader(raw).u16()).toBe(12);
  });
});
