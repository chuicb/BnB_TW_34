/**
 * Phase 219: sprite/PNG decoder guard clauses — synthetic corruption cases for the binary
 * parsers in crypto/spritePng.ts. Every case feeds a hand-built buffer or descriptor that
 * trips exactly one validator; no real client pack is required.
 */
import { describe, expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import {
  decompressMinimap,
  parseSpriteV2,
  decodeSpriteV2Atlas,
  decodeSpriteV2Frame,
  decodeSpriteV2Sheet,
  decodeSpriteV2AlignedFrames,
  encodeRgbaToPng,
  encodeRgbaFramesToApng,
  type ParsedSpriteV2,
  type SpriteV2Atlas,
} from "../src/crypto/spritePng.ts";

/** Build a minimal valid Sprite v2 container: 1 frame, 1 empty atlas (2x2). */
const mkMinimalSprite = (): { raw: Uint8Array; parsed: ParsedSpriteV2 } => {
  const raw = new Uint8Array(16 + 8 + 48 + 4);
  const dv = new DataView(raw.buffer);
  dv.setUint32(0, 1, true); // frameCount
  dv.setUint32(4, 2, true); // version
  dv.setUint32(8, 1, true); // atlasCount
  dv.setUint32(12, 0, true); // reserved
  dv.setUint32(16, 2, true); // atlas height (stored first, matches CA.exe)
  dv.setUint32(20, 2, true); // atlas width
  const f = 24;
  dv.setInt32(f + 12, 0, true); // atlasIndex
  dv.setInt32(f + 16, 0, true); // left
  dv.setInt32(f + 20, 0, true); // top
  dv.setInt32(f + 24, 2, true); // right
  dv.setInt32(f + 28, 2, true); // bottom
  dv.setInt32(f + 32, 2, true); // canvasWidth
  dv.setInt32(f + 36, 2, true); // canvasHeight
  dv.setUint32(72, 0, true); // atlas table: dataLength = 0 (empty atlas)
  return { raw, parsed: parseSpriteV2(raw) };
};

describe("Phase 219: sprite v2 / minimap decoder guards", () => {
  test("decompressMinimap rejects short buffers and bad compressed sizes", () => {
    expect(() => decompressMinimap(new Uint8Array(4))).toThrow(/too short/);
    const zeroComp = new Uint8Array(12);
    new DataView(zeroComp.buffer).setUint32(4, 4, true); // compSize stays 0
    expect(() => decompressMinimap(zeroComp)).toThrow(/Invalid minimap compressed size/);
    const overrun = new Uint8Array(12);
    const dv = new DataView(overrun.buffer);
    dv.setUint32(0, 99, true); // compSize way past the buffer
    dv.setUint32(4, 4, true);
    expect(() => decompressMinimap(overrun)).toThrow(/Invalid minimap compressed size/);
  });

  test("decompressMinimap rejects a declared uncompressed size that does not match the payload", () => {
    const z = deflateSync("ABC");
    const mm = new Uint8Array(8 + z.length);
    const dv = new DataView(mm.buffer);
    dv.setUint32(0, z.length, true);
    dv.setUint32(4, 4, true); // claims 4 raw bytes; inflate yields 3
    mm.set(z, 8);
    expect(() => decompressMinimap(mm)).toThrow(/uncompressed size mismatch/);
  });

  test("parseSpriteV2 rejects truncated/invalid headers", () => {
    expect(() => parseSpriteV2(new Uint8Array(8))).toThrow(/too short/);
    const mk = (frameCount: number, version: number, atlasCount: number): Uint8Array => {
      const raw = new Uint8Array(16);
      const dv = new DataView(raw.buffer);
      dv.setUint32(0, frameCount, true);
      dv.setUint32(4, version, true);
      dv.setUint32(8, atlasCount, true);
      return raw;
    };
    expect(() => parseSpriteV2(mk(1, 3, 1))).toThrow(/Unsupported sprite version/);
    expect(() => parseSpriteV2(mk(0, 2, 1))).toThrow(/Invalid sprite frameCount/);
    expect(() => parseSpriteV2(mk(1, 2, 0))).toThrow(/Invalid sprite atlasCount/);
    expect(() => parseSpriteV2(mk(1, 2, 1))).toThrow(/tables truncated/);
  });

  test("parseSpriteV2 rejects truncated atlas tables, truncated payloads and trailing bytes", () => {
    const { raw } = mkMinimalSprite();
    // strip the atlas table entirely -> atlas #0 length truncated
    expect(() => parseSpriteV2(raw.subarray(0, 72))).toThrow(/atlas #0 length truncated/);
    // atlas table claims 10 payload bytes that are not present
    const truncated = new Uint8Array(raw.length);
    truncated.set(raw);
    new DataView(truncated.buffer).setUint32(72, 10, true);
    expect(() => parseSpriteV2(truncated)).toThrow(/payload truncated/);
    // extra junk after the last atlas
    const trailing = new Uint8Array(raw.length + 3);
    trailing.set(raw);
    expect(() => parseSpriteV2(trailing)).toThrow(/trailing bytes/);
  });

  test("decodeSpriteV2Atlas rejects out-of-bounds dimensions and slices", () => {
    const { raw } = mkMinimalSprite();
    const huge: SpriteV2Atlas = { index: 0, width: 5000, height: 5000, dataOffset: 0, dataLength: 0, encoding: "empty" };
    expect(() => decodeSpriteV2Atlas(raw, huge)).toThrow(/out of bounds/);
    const slice: SpriteV2Atlas = { index: 0, width: 2, height: 2, dataOffset: 10, dataLength: 100, encoding: "empty" };
    expect(() => decodeSpriteV2Atlas(raw, slice)).toThrow(/slice out of bounds/);
  });

  test("decodeSpriteV2Frame rejects out-of-range indices and bad atlas references", () => {
    const { raw, parsed } = mkMinimalSprite();
    expect(() => decodeSpriteV2Frame(raw, parsed, 5)).toThrow(/out of range/);
    const badAtlas: ParsedSpriteV2 = { ...parsed, frames: [{ ...parsed.frames[0]!, atlasIndex: 9 }] };
    expect(() => decodeSpriteV2Frame(raw, badAtlas, 0)).toThrow(/invalid atlasIndex/);
    const emptyFrame: ParsedSpriteV2 = { ...parsed, frames: [{ ...parsed.frames[0]!, left: 1, right: 1, width: 0 }] };
    const zero = decodeSpriteV2Frame(raw, emptyFrame, 0);
    expect(zero.width).toBe(0);
    expect(zero.rgba.length).toBe(0);
    const cropped: ParsedSpriteV2 = { ...parsed, frames: [{ ...parsed.frames[0]!, left: -1 }] };
    expect(() => decodeSpriteV2Frame(raw, cropped, 0)).toThrow(/exceeds atlas/);
  });

  test("decodeSpriteV2Sheet rejects zero-frame sprites and out-of-range padding", () => {
    const { raw, parsed } = mkMinimalSprite();
    const none: ParsedSpriteV2 = { ...parsed, frames: [] };
    expect(() => decodeSpriteV2Sheet(raw, none)).toThrow(/zero frames/);
    expect(() => decodeSpriteV2Sheet(raw, parsed, { padding: 33 })).toThrow(/Invalid sprite sheet padding/);
  });

  test("decodeSpriteV2AlignedFrames rejects zero-frame sprites", () => {
    const { raw, parsed } = mkMinimalSprite();
    const none: ParsedSpriteV2 = { ...parsed, frameCount: 0, frames: [] };
    expect(() => decodeSpriteV2AlignedFrames(raw, none)).toThrow(/has 0 frames/);
  });

  test("encodeRgbaToPng rejects invalid dimensions and mismatched buffers", () => {
    expect(() => encodeRgbaToPng(0, 4, new Uint8Array(0))).toThrow(/Invalid PNG dimensions/);
    expect(() => encodeRgbaToPng(5000, 5000, new Uint8Array(5000 * 5000 * 4))).toThrow(/exceed limit/);
    expect(() => encodeRgbaToPng(2, 2, new Uint8Array(3))).toThrow(/RGBA buffer size mismatch/);
  });

  test("encodeRgbaFramesToApng rejects invalid dimensions, limits and loop counts", () => {
    const frame = new Uint8Array(4 * 4 * 4);
    expect(() => encodeRgbaFramesToApng(0, 4, [{ rgba: frame, delayNum: 1, delayDen: 10 }])).toThrow(
      /Invalid APNG dimensions/,
    );
    expect(() =>
      encodeRgbaFramesToApng(5000, 5000, [{ rgba: new Uint8Array(5000 * 5000 * 4), delayNum: 1, delayDen: 10 }]),
    ).toThrow(/exceed limit/);
    expect(() => encodeRgbaFramesToApng(4, 4, [], {})).toThrow(/at least 1 frame/);
    expect(() =>
      encodeRgbaFramesToApng(4, 4, [{ rgba: frame, delayNum: 1, delayDen: 10 }], { loopCount: 0x100000000 }),
    ).toThrow(/Invalid APNG loopCount/);
  });
});

import {
  validateSpriteV2AtlasRle,
  rgbToHlsBnb,
  applyBnbHlsTintRgba,
  parseOggVorbisHeader,
  compositeLayeredSpriteV2AlignedFrames,
} from "../src/crypto/spritePng.ts";

const mkAtlas = (encoding: "bgr24-rle" | "rgb565-rle", payload: number[], width = 2, height = 1): SpriteV2Atlas => ({
  index: 0,
  width,
  height,
  dataOffset: 0,
  dataLength: payload.length,
  encoding,
});

describe("Phase 222: sprite v2 RLE decoder guards", () => {
  test("BGR24 RLE rejects truncated streams, bad tags, and overflows", () => {
    expect(() => decodeSpriteV2Atlas(new Uint8Array([0x00]), mkAtlas("bgr24-rle", [0x00]))).toThrow(
      /BGR24 RLE truncated/,
    );
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x00, 0xc0]), mkAtlas("bgr24-rle", [0x00, 0xc0], 1, 1)),
    ).toThrow(/Invalid Sprite v2 BGR24 RLE tag/);
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x00, 0x47, 0x00]), mkAtlas("bgr24-rle", [0x00, 0x47, 0x00], 4, 1)),
    ).toThrow(/repeat pixel truncated/);
    expect(() =>
      decodeSpriteV2Atlas(
        new Uint8Array([0x00, 0x43, 0x01, 0x02, 0x03]),
        mkAtlas("bgr24-rle", [0x00, 0x43, 0x01, 0x02, 0x03], 2, 1),
      ),
    ).toThrow(/row overflow/);
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x00, 0x05, 0x01]), mkAtlas("bgr24-rle", [0x00, 0x05, 0x01], 8, 1)),
    ).toThrow(/literal run truncated/);
    expect(() =>
      decodeSpriteV2Atlas(
        new Uint8Array([0x00, 0x03, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
        mkAtlas("bgr24-rle", [0x00, 0x03, 1, 2, 3, 4, 5, 6, 7, 8, 9], 2, 1),
      ),
    ).toThrow(/row overflow/);
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x00, 0x85]), mkAtlas("bgr24-rle", [0x00, 0x85], 2, 1)),
    ).toThrow(/skip overflow/);
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x00, 0x81, 0xff, 0xff]), mkAtlas("bgr24-rle", [0x00, 0x81, 0xff, 0xff], 1, 1)),
    ).toThrow(/trailing bytes/);
  });

  test("RGB565 RLE rejects truncated streams, bad tags, and overflows", () => {
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x81, 0x81]), mkAtlas("rgb565-rle", [0x81, 0x81], 2, 2)),
    ).toThrow(/RGB565 RLE truncated/);
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0xc0]), mkAtlas("rgb565-rle", [0xc0], 1, 1)),
    ).toThrow(/Invalid Sprite v2 RGB565 RLE tag/);
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x47, 0x00]), mkAtlas("rgb565-rle", [0x47, 0x00], 16, 1)),
    ).toThrow(/repeat pixel truncated/);
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x43, 0x00, 0x00]), mkAtlas("rgb565-rle", [0x43, 0x00, 0x00], 2, 1)),
    ).toThrow(/row overflow/);
    expect(() =>
      decodeSpriteV2Atlas(new Uint8Array([0x05, 0x01]), mkAtlas("rgb565-rle", [0x05, 0x01], 8, 1)),
    ).toThrow(/literal run truncated/);
    expect(() =>
      decodeSpriteV2Atlas(
        new Uint8Array([0x03, 1, 0, 2, 0, 3, 0]),
        mkAtlas("rgb565-rle", [0x03, 1, 0, 2, 0, 3, 0], 2, 1),
      ),
    ).toThrow(/row overflow/);
    expect(() => decodeSpriteV2Atlas(new Uint8Array([0x85]), mkAtlas("rgb565-rle", [0x85], 2, 1))).toThrow(
      /skip overflow/,
    );
  });

  test("validateSpriteV2AtlasRle returns false on skip overflow", () => {
    expect(validateSpriteV2AtlasRle(new Uint8Array([0x85]), mkAtlas("rgb565-rle", [0x85], 2, 1))).toBe(false);
  });

  test("decodeSpriteV2Sheet rejects all-empty frames and oversized sheets", () => {
    const emptyFrame = {
      index: 0, hotX: 0, hotY: 0, flag: 0, atlasIndex: 0,
      left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0,
      canvasWidth: 0, canvasHeight: 0, trimX: 0, trimY: 0,
    };
    const emptySprite: ParsedSpriteV2 = { version: 2, frameCount: 1, atlasCount: 0, headerReserved: 0, atlases: [], frames: [emptyFrame] };
    expect(() => decodeSpriteV2Sheet(new Uint8Array(0), emptySprite)).toThrow(/All Sprite v2 frames are empty/);

    const hugeFrame = { ...emptyFrame, right: 5000, bottom: 4000, width: 5000, height: 4000, canvasWidth: 5000, canvasHeight: 4000 };
    const hugeSprite: ParsedSpriteV2 = { version: 2, frameCount: 1, atlasCount: 0, headerReserved: 0, atlases: [], frames: [hugeFrame] };
    expect(() => decodeSpriteV2Sheet(new Uint8Array(0), hugeSprite)).toThrow(/exceed .* pixel limit/);

    const badAtlasFrame = { ...emptyFrame, width: 1, height: 1, right: 1, bottom: 1, canvasWidth: 1, canvasHeight: 1 };
    const badSprite: ParsedSpriteV2 = { version: 2, frameCount: 1, atlasCount: 0, headerReserved: 0, atlases: [], frames: [badAtlasFrame] };
    expect(() => decodeSpriteV2Sheet(new Uint8Array(0), badSprite)).toThrow(/references invalid atlasIndex/);
  });

  test("decodeSpriteV2AlignedFrames rejects all-empty frames and oversized canvases", () => {
    const emptyFrame = {
      index: 0, hotX: 0, hotY: 0, flag: 0, atlasIndex: 0,
      left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0,
      canvasWidth: 0, canvasHeight: 0, trimX: 0, trimY: 0,
    };
    const emptySprite: ParsedSpriteV2 = { version: 2, frameCount: 1, atlasCount: 0, headerReserved: 0, atlases: [], frames: [emptyFrame] };
    expect(() => decodeSpriteV2AlignedFrames(new Uint8Array(0), emptySprite)).toThrow(/no non-empty frames/);

    const hugeFrame = { ...emptyFrame, width: 5000, height: 4000, right: 5000, bottom: 4000, canvasWidth: 5000, canvasHeight: 4000 };
    const hugeSprite: ParsedSpriteV2 = { version: 2, frameCount: 1, atlasCount: 0, headerReserved: 0, atlases: [], frames: [hugeFrame] };
    expect(() => decodeSpriteV2AlignedFrames(new Uint8Array(0), hugeSprite)).toThrow(/canvas exceeds limit/);
  });

  test("compositeLayeredSpriteV2AlignedFrames requires at least one layer", () => {
    expect(() => compositeLayeredSpriteV2AlignedFrames(null, null)).toThrow(/at least one layer/);
  });

  test("parseOggVorbisHeader returns null when the vorbis magic is wrong", () => {
    const raw = new Uint8Array(64);
    raw.set([0x4f, 0x67, 0x67, 0x53, 0], 0); // "OggS" v0
    raw[26] = 0; // segCount0 = 0 -> body0 = 27
    raw.set([0x4f, 0x4e, 0x4f, 0x54, 0x56, 0x4f, 0x52], 27); // "ONOT VOR" wrong magic
    expect(parseOggVorbisHeader(raw)).toBeNull();
  });

  test("rgbToHlsBnb covers green-dominant and blue-dominant hues", () => {
    const [hg] = rgbToHlsBnb(0, 255, 0);
    expect(hg).toBeCloseTo(120, 5);
    const [hb] = rgbToHlsBnb(0, 0, 255);
    expect(hb).toBeCloseTo(240, 5);
  });

  test("applyBnbHlsTintRgba copies the input when deltas are all zero", () => {
    const rgba = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
    const out = applyBnbHlsTintRgba(rgba, 0, 0, 0);
    expect(out).toEqual(rgba);
    expect(out).not.toBe(rgba);
  });
});
