/**
 * Pure-TypeScript decoders for Crazy Arcade / BnB TW v34 custom sprite (`CDataI16` v2 RLE),
 * zlib-compressed minimap (`Etc/*_mm`), Ogg Vorbis audio headers (`MP3/*`, `Wave/*`), and a
 * zero-dependency RGBA8888 -> PNG encoder using `node:zlib`.
 *
 * Verified directly against `CA.exe.c`:
 * - Sprite v2 container header / atlas & frame tables: `CA.exe.c:683555..683674` (GDI),
 *   `CA.exe.c:685015..685134` (`CDataI16`).
 * - RLE pixel unpacker (`0xC0` BGR24 & RGB565): `sub_6F44F0` (`CA.exe.c:671984`),
 *   `sub_6FADE0` (`CA.exe.c:678700`), `sub_6F8BA0` (`CA.exe.c:676170`), `sub_6F7030` (`CA.exe.c:674325`).
 * - RGB565 -> 8-bit RGB expansion: `sub_71B7B0` (`CA.exe.c:705507`).
 * - `_mm` minimap zlib wrapper (`u32 compSize, u32 uncompSize, zlib`): `CPackData::Load` (`CA.exe.c:680515..680527`).
 */
import { deflateSync, inflateSync } from "node:zlib";

export type SpriteV2Encoding = "bgr24-rle" | "rgb565-rle" | "empty";

export interface SpriteV2Atlas {
  /** 0-based atlas index inside the sprite container. */
  index: number;
  /** Atlas width in pixels (`v17[1]` in `CA.exe` `sub_6F44F0`). */
  width: number;
  /** Atlas height in pixels (`v17[0]` in `CA.exe` `sub_6F44F0`). */
  height: number;
  /** Byte offset of the RLE payload inside the sprite buffer. */
  dataOffset: number;
  /** Byte length of the RLE payload. */
  dataLength: number;
  /** Pixel encoding (`0xC0` prefix -> 24-bit BGR RLE; otherwise 16-bit RGB565 RLE). */
  encoding: SpriteV2Encoding;
}

export interface SpriteV2Frame {
  /** 0-based frame index. */
  index: number;
  /** Anchor / hotspot X offset (`i32[0]`). */
  hotX: number;
  /** Anchor / hotspot Y offset (`i32[1]`). */
  hotY: number;
  /** Frame flag dword (`i32[2]`, typically `-1`). */
  flag: number;
  /** Source atlas index (`i32[3]`). */
  atlasIndex: number;
  /** Source crop left pixel inclusive (`i32[4]`). */
  left: number;
  /** Source crop top pixel inclusive (`i32[5]`). */
  top: number;
  /** Source crop right pixel exclusive (`i32[6]`). */
  right: number;
  /** Source crop bottom pixel exclusive (`i32[7]`). */
  bottom: number;
  /** Cropped frame width (`Math.max(0, right - left)`). */
  width: number;
  /** Cropped frame height (`Math.max(0, bottom - top)`). */
  height: number;
  /** Logical / untrimmed canvas width (`i32[8]`). */
  canvasWidth: number;
  /** Logical / untrimmed canvas height (`i32[9]`). */
  canvasHeight: number;
  /** Trim X offset (`i32[10]`). */
  trimX: number;
  /** Trim Y offset (`i32[11]`). */
  trimY: number;
}

export interface ParsedSpriteV2 {
  version: 2;
  frameCount: number;
  atlasCount: number;
  /** Header `dword[3]` (`CA.exe` leaves XP stack memory such as `0x7C93D9DA` in tool output). */
  headerReserved: number;
  atlases: SpriteV2Atlas[];
  frames: SpriteV2Frame[];
}

export interface DecodedRgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

export interface ParsedOggVorbisHeader {
  channels: number;
  sampleRate: number;
  bitrateMax: number;
  bitrateNominal: number;
  bitrateMin: number;
  blocksize0: number;
  blocksize1: number;
  vendor: string | null;
  commentCount: number;
}

const MAX_SPRITE_FRAMES = 65_536;
const MAX_SPRITE_ATLASES = 65_536;
export const MAX_SPRITE_PIXELS = 4096 * 4096;
/**
 * Hard cap on nearest-neighbor upscaled output pixels (bytes = px*4). Generous headroom for the
 * largest legitimate CLI renders (512-char FFT text at 16x ≈ 44M px); blocks accidental
 * `--scale 16` on multi-megapixel atlases from demanding >256 MiB allocations.
 */
export const MAX_SCALED_PIXELS = 64 * 1024 * 1024;
const DEFAULT_MAX_MINIMAP_BYTES = 16 * 1024 * 1024;
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let ieeeCrc32Table: Uint32Array | null = null;

function getIeeeCrc32Table(): Uint32Array {
  if (ieeeCrc32Table) return ieeeCrc32Table;
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
    }
    tbl[i] = c;
  }
  ieeeCrc32Table = tbl;
  return tbl;
}

/** Standard IEEE 802.3 reflected CRC-32 used by PNG chunks (distinct from Nexon's MSB-first `sub_6F2400`). */
export function computeIeeeCrc32(parts: readonly Uint8Array[]): number {
  const tbl = getIeeeCrc32Table();
  let c = 0xffffffff;
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      c = (tbl[(c ^ part[i]!) & 0xff]! ^ (c >>> 8)) >>> 0;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Decompress a zlib-wrapped `Etc/*_mm` minimap entry (`u32 compSize, u32 uncompSize, zlib`). */
export function decompressMinimap(
  raw: Uint8Array,
  maxUncompBytes = DEFAULT_MAX_MINIMAP_BYTES,
): Uint8Array {
  if (raw.length < 8) {
    throw new Error(`Minimap entry too short (${raw.length} B < 8 B header)`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const compSize = dv.getUint32(0, true);
  const uncompSize = dv.getUint32(4, true);
  if (compSize === 0 || 8 + compSize > raw.length) {
    throw new Error(`Invalid minimap compressed size (${compSize} B in ${raw.length} B buffer)`);
  }
  if (uncompSize > maxUncompBytes) {
    throw new Error(`Minimap uncompressed size (${uncompSize} B) exceeds limit (${maxUncompBytes} B)`);
  }
  const inflated = inflateSync(raw.subarray(8, 8 + compSize), {
    maxOutputLength: maxUncompBytes,
  });
  const out = new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
  if (out.length !== uncompSize) {
    throw new Error(`Minimap uncompressed size mismatch (expected ${uncompSize} B, got ${out.length} B)`);
  }
  return out;
}

/** Quick non-throwing heuristic checking whether a buffer starts with a valid Sprite v2 header. */
export function looksLikeSpriteV2(raw: Uint8Array): boolean {
  if (raw.length < 16) return false;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const frameCount = dv.getUint32(0, true);
  const version = dv.getUint32(4, true);
  const atlasCount = dv.getUint32(8, true);
  if (version !== 2 || frameCount === 0 || atlasCount === 0) return false;
  if (frameCount > MAX_SPRITE_FRAMES || atlasCount > MAX_SPRITE_ATLASES) return false;
  return 16 + atlasCount * 8 + frameCount * 48 <= raw.length;
}

/** Parse a BnB `CDataI16` v2 sprite container header, atlas directory, and 48-byte frame descriptors. */
export function parseSpriteV2(raw: Uint8Array): ParsedSpriteV2 {
  if (raw.length < 16) {
    throw new Error(`Sprite v2 buffer too short (${raw.length} B < 16 B header)`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const frameCount = dv.getUint32(0, true);
  const version = dv.getUint32(4, true);
  const atlasCount = dv.getUint32(8, true);
  const headerReserved = dv.getUint32(12, true);
  if (version !== 2) {
    throw new Error(`Unsupported sprite version: ${version} (expected 2)`);
  }
  if (frameCount === 0 || frameCount > MAX_SPRITE_FRAMES) {
    throw new Error(`Invalid sprite frameCount: ${frameCount}`);
  }
  if (atlasCount === 0 || atlasCount > MAX_SPRITE_ATLASES) {
    throw new Error(`Invalid sprite atlasCount: ${atlasCount}`);
  }
  const headerAndTablesSize = 16 + atlasCount * 8 + frameCount * 48;
  if (headerAndTablesSize > raw.length) {
    throw new Error(
      `Sprite v2 tables truncated (need ${headerAndTablesSize} B, got ${raw.length} B)`,
    );
  }

  let pos = 16;
  const dims: { height: number; width: number }[] = [];
  for (let i = 0; i < atlasCount; i++) {
    // CA.exe stores height first, width second: sub_6F44F0(dst, 3 * v17[1], src, v17[1], v17[0])
    const height = dv.getUint32(pos, true);
    const width = dv.getUint32(pos + 4, true);
    pos += 8;
    dims.push({ height, width });
  }

  const frames: SpriteV2Frame[] = [];
  for (let i = 0; i < frameCount; i++) {
    const hotX = dv.getInt32(pos, true);
    const hotY = dv.getInt32(pos + 4, true);
    const flag = dv.getInt32(pos + 8, true);
    const atlasIndex = dv.getInt32(pos + 12, true);
    const left = dv.getInt32(pos + 16, true);
    const top = dv.getInt32(pos + 20, true);
    const right = dv.getInt32(pos + 24, true);
    const bottom = dv.getInt32(pos + 28, true);
    const canvasWidth = dv.getInt32(pos + 32, true);
    const canvasHeight = dv.getInt32(pos + 36, true);
    const trimX = dv.getInt32(pos + 40, true);
    const trimY = dv.getInt32(pos + 44, true);
    pos += 48;
    frames.push({
      index: i,
      hotX,
      hotY,
      flag,
      atlasIndex,
      left,
      top,
      right,
      bottom,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
      canvasWidth,
      canvasHeight,
      trimX,
      trimY,
    });
  }

  const atlases: SpriteV2Atlas[] = [];
  for (let i = 0; i < atlasCount; i++) {
    if (pos + 4 > raw.length) {
      throw new Error(`Sprite v2 atlas #${i} length truncated at offset ${pos}`);
    }
    const dataLength = dv.getUint32(pos, true);
    pos += 4;
    if (pos + dataLength > raw.length) {
      throw new Error(
        `Sprite v2 atlas #${i} payload truncated (${pos}+${dataLength} > ${raw.length})`,
      );
    }
    const dim = dims[i]!;
    const encoding: SpriteV2Encoding =
      dataLength === 0
        ? "empty"
        : (raw[pos]! & 0xc0) === 0xc0
          ? "bgr24-rle"
          : "rgb565-rle";
    atlases.push({
      index: i,
      width: dim.width,
      height: dim.height,
      dataOffset: pos,
      dataLength,
      encoding,
    });
    pos += dataLength;
  }

  if (pos !== raw.length) {
    throw new Error(`Sprite v2 trailing bytes (${raw.length - pos} B remaining after offset ${pos})`);
  }

  return {
    version: 2,
    frameCount,
    atlasCount,
    headerReserved,
    atlases,
    frames,
  };
}

/**
 * Decode one Sprite v2 RLE atlas into straight RGBA8888 (`width * height * 4` bytes).
 * Transparent skip runs (`tag & 0x80`) decode to `(0, 0, 0, 0)`.
 * Opaque pixels decode with exact `CA.exe` `sub_6F44F0` / `sub_6F7030` / `sub_71B7B0` math.
 */
export function decodeSpriteV2Atlas(raw: Uint8Array, atlas: SpriteV2Atlas): Uint8Array {
  const { width, height, dataOffset, dataLength, encoding } = atlas;
  if (width < 0 || height < 0 || width * height > MAX_SPRITE_PIXELS) {
    throw new Error(`Sprite v2 atlas dimensions out of bounds: ${width}x${height}`);
  }
  const end = dataOffset + dataLength;
  if (dataOffset < 0 || dataLength < 0 || end > raw.length) {
    throw new Error(`Sprite v2 atlas slice out of bounds: [${dataOffset}+${dataLength}] / ${raw.length}`);
  }
  const rgba = new Uint8Array(width * height * 4);
  if (dataLength === 0 || width === 0 || height === 0 || encoding === "empty") {
    return rgba;
  }

  let pos = encoding === "bgr24-rle" ? dataOffset + 1 : dataOffset;
  let x = 0;
  let y = 0;
  const rowStride = width * 4;

  if (encoding === "bgr24-rle") {
    while (y < height) {
      if (pos >= end) {
        throw new Error(`Sprite v2 BGR24 RLE truncated at row ${y}/${height}, col ${x}/${width}`);
      }
      const tag = raw[pos++]!;
      if ((tag & 0x80) !== 0) {
        if ((tag & 0x40) !== 0) {
          throw new Error(`Invalid Sprite v2 BGR24 RLE tag 0x${tag.toString(16)} at offset ${pos - 1}`);
        }
        x += tag & 0x3f;
      } else if ((tag & 0x40) !== 0) {
        const cnt = tag & 0x3f;
        if (pos + 3 > end) {
          throw new Error(`Sprite v2 BGR24 RLE repeat pixel truncated at offset ${pos}`);
        }
        if (x + cnt > width) {
          throw new Error(`Sprite v2 BGR24 RLE row overflow (${x}+${cnt} > ${width}) at row ${y}`);
        }
        const b = raw[pos]!;
        const g = raw[pos + 1]!;
        const r = raw[pos + 2]!;
        pos += 3;
        let outPos = y * rowStride + x * 4;
        for (let k = 0; k < cnt; k++) {
          rgba[outPos] = r;
          rgba[outPos + 1] = g;
          rgba[outPos + 2] = b;
          rgba[outPos + 3] = 255;
          outPos += 4;
        }
        x += cnt;
      } else {
        const cnt = tag;
        if (pos + cnt * 3 > end) {
          throw new Error(`Sprite v2 BGR24 RLE literal run truncated at offset ${pos}`);
        }
        if (x + cnt > width) {
          throw new Error(`Sprite v2 BGR24 RLE row overflow (${x}+${cnt} > ${width}) at row ${y}`);
        }
        let outPos = y * rowStride + x * 4;
        for (let k = 0; k < cnt; k++) {
          rgba[outPos] = raw[pos + 2]!;
          rgba[outPos + 1] = raw[pos + 1]!;
          rgba[outPos + 2] = raw[pos]!;
          rgba[outPos + 3] = 255;
          pos += 3;
          outPos += 4;
        }
        x += cnt;
      }
      if (x === width) {
        x = 0;
        y++;
      } else if (x > width) {
        throw new Error(`Sprite v2 BGR24 RLE skip overflow (${x} > ${width}) at row ${y}`);
      }
    }
  } else {
    while (y < height) {
      if (pos >= end) {
        throw new Error(`Sprite v2 RGB565 RLE truncated at row ${y}/${height}, col ${x}/${width}`);
      }
      const tag = raw[pos++]!;
      if ((tag & 0x80) !== 0) {
        if ((tag & 0x40) !== 0) {
          throw new Error(`Invalid Sprite v2 RGB565 RLE tag 0x${tag.toString(16)} at offset ${pos - 1}`);
        }
        x += tag & 0x3f;
      } else if ((tag & 0x40) !== 0) {
        const cnt = tag & 0x3f;
        if (pos + 2 > end) {
          throw new Error(`Sprite v2 RGB565 RLE repeat pixel truncated at offset ${pos}`);
        }
        if (x + cnt > width) {
          throw new Error(`Sprite v2 RGB565 RLE row overflow (${x}+${cnt} > ${width}) at row ${y}`);
        }
        const px = raw[pos]! | (raw[pos + 1]! << 8);
        pos += 2;
        // Exact sub_71B7B0 bit replication
        const r5 = (px >>> 8) & 0xf8;
        const g6 = (px >>> 3) & 0xfc;
        const b5 = (px & 0x1f) << 3;
        const r = r5 + (r5 >>> 5);
        const g = g6 + (g6 >>> 6);
        const b = b5 + (b5 >>> 5);
        let outPos = y * rowStride + x * 4;
        for (let k = 0; k < cnt; k++) {
          rgba[outPos] = r;
          rgba[outPos + 1] = g;
          rgba[outPos + 2] = b;
          rgba[outPos + 3] = 255;
          outPos += 4;
        }
        x += cnt;
      } else {
        const cnt = tag;
        if (pos + cnt * 2 > end) {
          throw new Error(`Sprite v2 RGB565 RLE literal run truncated at offset ${pos}`);
        }
        if (x + cnt > width) {
          throw new Error(`Sprite v2 RGB565 RLE row overflow (${x}+${cnt} > ${width}) at row ${y}`);
        }
        let outPos = y * rowStride + x * 4;
        for (let k = 0; k < cnt; k++) {
          const px = raw[pos]! | (raw[pos + 1]! << 8);
          pos += 2;
          const r5 = (px >>> 8) & 0xf8;
          const g6 = (px >>> 3) & 0xfc;
          const b5 = (px & 0x1f) << 3;
          rgba[outPos] = r5 + (r5 >>> 5);
          rgba[outPos + 1] = g6 + (g6 >>> 6);
          rgba[outPos + 2] = b5 + (b5 >>> 5);
          rgba[outPos + 3] = 255;
          outPos += 4;
        }
        x += cnt;
      }
      if (x === width) {
        x = 0;
        y++;
      } else if (x > width) {
        throw new Error(`Sprite v2 RGB565 RLE skip overflow (${x} > ${width}) at row ${y}`);
      }
    }
  }

  if (pos !== end) {
    throw new Error(`Sprite v2 RLE trailing bytes (${end - pos} B unconsumed in ${encoding})`);
  }
  return rgba;
}

/**
 * Fast validator for a Sprite v2 RLE atlas payload (verifies exact scanline & byte bounds
 * without allocating an RGBA image buffer).
 */
export function validateSpriteV2AtlasRle(raw: Uint8Array, atlas: SpriteV2Atlas): boolean {
  const { width, height, dataOffset, dataLength, encoding } = atlas;
  if (width < 0 || height < 0 || width * height > MAX_SPRITE_PIXELS) return false;
  const end = dataOffset + dataLength;
  if (dataOffset < 0 || dataLength < 0 || end > raw.length) return false;
  if (dataLength === 0 || encoding === "empty") return true;
  if (width === 0 || height === 0) return false;

  const bpp = encoding === "bgr24-rle" ? 3 : 2;
  let pos = encoding === "bgr24-rle" ? dataOffset + 1 : dataOffset;
  let x = 0;
  let y = 0;
  while (y < height) {
    if (pos >= end) return false;
    const tag = raw[pos++]!;
    if ((tag & 0x80) !== 0) {
      if ((tag & 0x40) !== 0) return false;
      x += tag & 0x3f;
    } else if ((tag & 0x40) !== 0) {
      x += tag & 0x3f;
      pos += bpp;
      if (pos > end) return false;
    } else {
      x += tag;
      pos += tag * bpp;
      if (pos > end) return false;
    }
    if (x === width) {
      x = 0;
      y++;
    } else if (x > width) {
      return false;
    }
  }
  return pos === end;
}

/** Decode and crop a single frame from a parsed Sprite v2 container into RGBA8888. */
export function decodeSpriteV2Frame(
  raw: Uint8Array,
  sprite: ParsedSpriteV2,
  frameIndex: number,
  preDecodedAtlas?: Uint8Array,
): DecodedRgbaImage & { frame: SpriteV2Frame } {
  if (!Number.isInteger(frameIndex) || frameIndex < 0 || frameIndex >= sprite.frames.length) {
    throw new Error(`Frame index ${frameIndex} out of range (0..${sprite.frames.length - 1})`);
  }
  const frame = sprite.frames[frameIndex]!;
  if (frame.atlasIndex < 0 || frame.atlasIndex >= sprite.atlases.length) {
    throw new Error(`Frame #${frameIndex} references invalid atlasIndex ${frame.atlasIndex}`);
  }
  const atlas = sprite.atlases[frame.atlasIndex]!;
  if (frame.width === 0 || frame.height === 0 || atlas.width === 0 || atlas.height === 0) {
    return { width: 0, height: 0, rgba: new Uint8Array(0), frame };
  }
  if (
    frame.left < 0 ||
    frame.top < 0 ||
    frame.right > atlas.width ||
    frame.bottom > atlas.height
  ) {
    throw new Error(
      `Frame #${frameIndex} crop [${frame.left},${frame.top}..${frame.right},${frame.bottom}] exceeds atlas ${atlas.width}x${atlas.height}`,
    );
  }
  const atlasRgba = preDecodedAtlas ?? decodeSpriteV2Atlas(raw, atlas);
  if (
    frame.left === 0 &&
    frame.top === 0 &&
    frame.width === atlas.width &&
    frame.height === atlas.height
  ) {
    return { width: atlas.width, height: atlas.height, rgba: atlasRgba, frame };
  }
  const out = new Uint8Array(frame.width * frame.height * 4);
  const srcStride = atlas.width * 4;
  const dstStride = frame.width * 4;
  for (let row = 0; row < frame.height; row++) {
    const srcStart = (frame.top + row) * srcStride + frame.left * 4;
    out.set(atlasRgba.subarray(srcStart, srcStart + dstStride), row * dstStride);
  }
  return { width: frame.width, height: frame.height, rgba: out, frame };
}

export interface SpriteV2SheetOptions {
  /** Number of columns in the sprite sheet grid (default: `Math.min(frameCount, 8)`). */
  cols?: number;
  /** Transparent pixel padding between cells (default: `1`, range `0..32`). */
  padding?: number;
}

export interface DecodedSpriteV2Sheet extends DecodedRgbaImage {
  cols: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  frameCount: number;
}

/**
 * Decode every frame of a Sprite v2 container into a single uniform-cell RGBA8888 grid sprite sheet,
 * caching decoded atlases so shared texture atlases are unpacked only once.
 */
export function decodeSpriteV2Sheet(
  raw: Uint8Array,
  sprite: ParsedSpriteV2,
  options: SpriteV2SheetOptions = {},
): DecodedSpriteV2Sheet {
  const frameCount = sprite.frames.length;
  if (frameCount === 0) {
    throw new Error("Sprite v2 has zero frames");
  }
  const cols = options.cols ?? Math.min(frameCount, 8);
  if (!Number.isInteger(cols) || cols < 1 || cols > 256) {
    throw new Error(`Invalid sprite sheet --cols: ${cols} (expected 1..256)`);
  }
  const padding = options.padding ?? 1;
  if (!Number.isInteger(padding) || padding < 0 || padding > 32) {
    throw new Error(`Invalid sprite sheet padding: ${padding} (expected 0..32)`);
  }

  let cellWidth = 0;
  let cellHeight = 0;
  for (const f of sprite.frames) {
    if (f.width > cellWidth) cellWidth = f.width;
    if (f.height > cellHeight) cellHeight = f.height;
  }
  if (cellWidth === 0 || cellHeight === 0) {
    throw new Error("All Sprite v2 frames are empty (0x0); cannot compose sprite sheet");
  }

  const effectiveCols = Math.min(cols, frameCount);
  const rows = Math.ceil(frameCount / effectiveCols);
  const sheetWidth = effectiveCols * cellWidth + Math.max(0, effectiveCols - 1) * padding;
  const sheetHeight = rows * cellHeight + Math.max(0, rows - 1) * padding;
  if (sheetWidth * sheetHeight > MAX_SPRITE_PIXELS) {
    throw new Error(
      `Sprite sheet dimensions ${sheetWidth}x${sheetHeight} exceed ${MAX_SPRITE_PIXELS} pixel limit`,
    );
  }

  const sheetRgba = new Uint8Array(sheetWidth * sheetHeight * 4);
  const atlasCache = new Map<number, Uint8Array>();

  for (let i = 0; i < frameCount; i++) {
    const f = sprite.frames[i]!;
    if (f.width === 0 || f.height === 0) continue;
    let atlasRgba = atlasCache.get(f.atlasIndex);
    if (!atlasRgba) {
      const atlas = sprite.atlases[f.atlasIndex];
      if (!atlas) {
        throw new Error(`Frame #${i} references invalid atlasIndex ${f.atlasIndex}`);
      }
      atlasRgba = decodeSpriteV2Atlas(raw, atlas);
      atlasCache.set(f.atlasIndex, atlasRgba);
    }
    const decoded = decodeSpriteV2Frame(raw, sprite, i, atlasRgba);
    const col = i % effectiveCols;
    const row = Math.floor(i / effectiveCols);
    // Center each trimmed frame inside its uniform cell
    const dstX = col * (cellWidth + padding) + Math.floor((cellWidth - decoded.width) / 2);
    const dstY = row * (cellHeight + padding) + Math.floor((cellHeight - decoded.height) / 2);
    const srcStride = decoded.width * 4;
    const dstStride = sheetWidth * 4;
    for (let y = 0; y < decoded.height; y++) {
      const dstOff = (dstY + y) * dstStride + dstX * 4;
      sheetRgba.set(decoded.rgba.subarray(y * srcStride, (y + 1) * srcStride), dstOff);
    }
  }

  return {
    width: sheetWidth,
    height: sheetHeight,
    rgba: sheetRgba,
    cols: effectiveCols,
    rows,
    cellWidth,
    cellHeight,
    frameCount,
  };
}

function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) typeBytes[i] = type.charCodeAt(i) & 0xff;
  const chunk = new Uint8Array(12 + data.length);
  const dv = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  dv.setUint32(0, data.length, false);
  chunk.set(typeBytes, 4);
  if (data.length > 0) chunk.set(data, 8);
  const crc = computeIeeeCrc32([typeBytes, data]);
  dv.setUint32(8 + data.length, crc, false);
  return chunk;
}

/**
 * Encode a straight RGBA8888 pixel buffer into a standard 8-bit PNG (`colorType = 6`).
 * Uses filter type `0` (None) per scanline and `node:zlib.deflateSync`.
 */
export function encodeRgbaToPng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid PNG dimensions: ${width}x${height}`);
  }
  if (width * height > MAX_SPRITE_PIXELS) {
    throw new Error(`PNG dimensions exceed limit: ${width}x${height}`);
  }
  const expected = width * height * 4;
  if (rgba.length !== expected) {
    throw new Error(`RGBA buffer size mismatch: expected ${expected} B, got ${rgba.length} B`);
  }

  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, width, false);
  idv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // deflate compression
  ihdr[11] = 0; // standard filter method
  ihdr[12] = 0; // non-interlaced

  const rowBytes = width * 4;
  const scanlines = new Uint8Array(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    const dst = y * (1 + rowBytes);
    scanlines[dst] = 0; // filter: None
    scanlines.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), dst + 1);
  }
  const compressed = deflateSync(scanlines, { level: 6 });
  const idatPayload = new Uint8Array(
    compressed.buffer,
    compressed.byteOffset,
    compressed.byteLength,
  );

  const ihdrChunk = buildPngChunk("IHDR", ihdr);
  const idatChunk = buildPngChunk("IDAT", idatPayload);
  const iendChunk = buildPngChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let off = 0;
  out.set(PNG_SIGNATURE, off);
  off += PNG_SIGNATURE.length;
  out.set(ihdrChunk, off);
  off += ihdrChunk.length;
  out.set(idatChunk, off);
  off += idatChunk.length;
  out.set(iendChunk, off);
  return out;
}

export interface ApngFrameInput {
  rgba: Uint8Array;
  /** Frame delay numerator (default: `delayMs` option, e.g. `100`). */
  delayNum?: number;
  /** Frame delay denominator (default: `1000`, so `delayNum` is milliseconds). */
  delayDen?: number;
}

export interface ApngEncodeOptions {
  /** Default per-frame delay in milliseconds when `frame.delayNum` is omitted. Default `100` (10 fps). */
  delayMs?: number;
  /** Number of animation loops (`0` = infinite loop). Default `0`. */
  loopCount?: number;
}

export interface DecodedAlignedSpriteFrames {
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  frameCount: number;
  frames: Uint8Array[];
}

/**
 * Decode all frames of a `Sprite v2` onto a uniform `hotX`/`hotY`-aligned transparent RGBA8888 canvas
 * (sharing decoded atlas buffers across frames so multi-frame sprites never jitter when animated).
 */
export function decodeSpriteV2AlignedFrames(
  raw: Uint8Array,
  parsed: ParsedSpriteV2 = parseSpriteV2(raw),
): DecodedAlignedSpriteFrames {
  if (parsed.frameCount === 0) {
    throw new Error("Sprite v2 has 0 frames");
  }
  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  let hasNonEmpty = false;
  for (const f of parsed.frames) {
    if (f.width <= 0 || f.height <= 0) continue;
    const x0 = -f.hotX;
    const y0 = -f.hotY;
    const x1 = x0 + f.width;
    const y1 = y0 + f.height;
    if (!hasNonEmpty) {
      minX = x0;
      minY = y0;
      maxX = x1;
      maxY = y1;
      hasNonEmpty = true;
    } else {
      if (x0 < minX) minX = x0;
      if (y0 < minY) minY = y0;
      if (x1 > maxX) maxX = x1;
      if (y1 > maxY) maxY = y1;
    }
  }
  if (!hasNonEmpty) {
    throw new Error("Sprite v2 has no non-empty frames");
  }
  const width = maxX - minX;
  const height = maxY - minY;
  if (width * height > MAX_SPRITE_PIXELS) {
    throw new Error(`Aligned sprite canvas exceeds limit: ${width}x${height}`);
  }
  const anchorX = -minX;
  const anchorY = -minY;
  const atlasCache = new Map<number, Uint8Array>();
  const frames: Uint8Array[] = [];
  for (const f of parsed.frames) {
    const canvas = new Uint8Array(width * height * 4);
    if (f.width > 0 && f.height > 0) {
      const atlas = parsed.atlases[f.atlasIndex];
      if (atlas) {
        let atlasRgba = atlasCache.get(f.atlasIndex);
        if (!atlasRgba) {
          atlasRgba = decodeSpriteV2Atlas(raw, atlas);
          atlasCache.set(f.atlasIndex, atlasRgba);
        }
        const dstX = anchorX - f.hotX;
        const dstY = anchorY - f.hotY;
        const copyCols = Math.min(f.width, atlas.width - f.left);
        if (copyCols > 0 && f.left >= 0) {
          for (let row = 0; row < f.height; row++) {
            const ay = f.top + row;
            if (ay < 0 || ay >= atlas.height) continue;
            const srcOff = (ay * atlas.width + f.left) * 4;
            const dstOff = ((dstY + row) * width + dstX) * 4;
            canvas.set(atlasRgba.subarray(srcOff, srcOff + copyCols * 4), dstOff);
          }
        }
      }
    }
    frames.push(canvas);
  }
  return { width, height, anchorX, anchorY, frameCount: frames.length, frames };
}

/**
 * Pure-TypeScript lossless 32-bit RGBA8888 Animated PNG (W3C APNG 1.0) encoder.
 * Emits standard `IHDR` + `acTL` + `fcTL(0)` + `IDAT` + `[fcTL(seq) + fdAT(seq)]*` + `IEND`
 * so legacy PNG viewers show frame 0 cleanly while browsers play the full alpha-blended animation.
 */
export function encodeRgbaFramesToApng(
  width: number,
  height: number,
  frames: readonly ApngFrameInput[],
  options: ApngEncodeOptions = {},
): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid APNG dimensions: ${width}x${height}`);
  }
  if (width * height > MAX_SPRITE_PIXELS) {
    throw new Error(`APNG dimensions exceed limit: ${width}x${height}`);
  }
  if (frames.length === 0) {
    throw new Error("APNG requires at least 1 frame");
  }
  const defaultDelayMs = options.delayMs ?? 100;
  if (!Number.isInteger(defaultDelayMs) || defaultDelayMs < 1 || defaultDelayMs > 65535) {
    throw new Error(`Invalid APNG delayMs: ${defaultDelayMs} (expected 1..65535)`);
  }
  const loopCount = options.loopCount ?? 0;
  if (!Number.isInteger(loopCount) || loopCount < 0 || loopCount > 0xffffffff) {
    throw new Error(`Invalid APNG loopCount: ${loopCount}`);
  }
  const expected = width * height * 4;
  const rowBytes = width * 4;

  const compressFrame = (rgba: Uint8Array): Uint8Array => {
    if (rgba.length !== expected) {
      throw new Error(`APNG frame RGBA mismatch: expected ${expected} B, got ${rgba.length} B`);
    }
    const scanlines = new Uint8Array(height * (1 + rowBytes));
    for (let y = 0; y < height; y++) {
      const dst = y * (1 + rowBytes);
      scanlines[dst] = 0; // filter: None
      scanlines.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), dst + 1);
    }
    const z = deflateSync(scanlines, { level: 6 });
    return new Uint8Array(z.buffer, z.byteOffset, z.byteLength);
  };

  const makeFcTl = (seq: number, delayNum: number, delayDen: number): Uint8Array => {
    const body = new Uint8Array(26);
    const dv = new DataView(body.buffer);
    dv.setUint32(0, seq >>> 0, false);
    dv.setUint32(4, width, false);
    dv.setUint32(8, height, false);
    dv.setUint32(12, 0, false); // x_offset
    dv.setUint32(16, 0, false); // y_offset
    dv.setUint16(20, Math.min(65535, Math.max(0, Math.trunc(delayNum))), false);
    dv.setUint16(22, Math.min(65535, Math.max(1, Math.trunc(delayDen))), false);
    body[24] = 1; // APNG_DISPOSE_OP_BACKGROUND (clear full canvas before next frame)
    body[25] = 0; // APNG_BLEND_OP_SOURCE
    return buildPngChunk("fcTL", body);
  };

  const ihdr = new Uint8Array(13);
  const idv = new DataView(ihdr.buffer);
  idv.setUint32(0, width, false);
  idv.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA8888
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const actl = new Uint8Array(8);
  const adv = new DataView(actl.buffer);
  adv.setUint32(0, frames.length >>> 0, false);
  adv.setUint32(4, loopCount >>> 0, false);

  const chunks: Uint8Array[] = [
    PNG_SIGNATURE,
    buildPngChunk("IHDR", ihdr),
    buildPngChunk("acTL", actl),
  ];

  let seq = 0;
  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i]!;
    const delayNum = fr.delayNum ?? defaultDelayMs;
    const delayDen = fr.delayDen ?? 1000;
    chunks.push(makeFcTl(seq++, delayNum, delayDen));
    const z = compressFrame(fr.rgba);
    if (i === 0) {
      chunks.push(buildPngChunk("IDAT", z));
    } else {
      const fdat = new Uint8Array(4 + z.length);
      new DataView(fdat.buffer).setUint32(0, seq++ >>> 0, false);
      fdat.set(z, 4);
      chunks.push(buildPngChunk("fdAT", fdat));
    }
  }
  chunks.push(buildPngChunk("IEND", new Uint8Array(0)));

  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** Parse the Ogg Vorbis identification header (and optional Vorbis comment vendor) from `MP3/*` or `Wave/*`. */
export function parseOggVorbisHeader(raw: Uint8Array): ParsedOggVorbisHeader | null {
  if (raw.length < 58) return null;
  // Page 0: "OggS" version 0
  if (
    raw[0] !== 0x4f ||
    raw[1] !== 0x67 ||
    raw[2] !== 0x67 ||
    raw[3] !== 0x53 ||
    raw[4] !== 0
  ) {
    return null;
  }
  const segCount0 = raw[26]!;
  const body0 = 27 + segCount0;
  if (body0 + 30 > raw.length) return null;
  // Identification packet header: 0x01 "vorbis"
  if (
    raw[body0] !== 0x01 ||
    raw[body0 + 1] !== 0x76 ||
    raw[body0 + 2] !== 0x6f ||
    raw[body0 + 3] !== 0x72 ||
    raw[body0 + 4] !== 0x62 ||
    raw[body0 + 5] !== 0x69 ||
    raw[body0 + 6] !== 0x73
  ) {
    return null;
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const vorbisVersion = dv.getUint32(body0 + 7, true);
  if (vorbisVersion !== 0) return null;
  const channels = raw[body0 + 11]!;
  const sampleRate = dv.getUint32(body0 + 12, true);
  const bitrateMax = dv.getInt32(body0 + 16, true);
  const bitrateNominal = dv.getInt32(body0 + 20, true);
  const bitrateMin = dv.getInt32(body0 + 24, true);
  const bsByte = raw[body0 + 28]!;
  const framing = raw[body0 + 29]!;
  if (channels === 0 || sampleRate === 0 || (framing & 1) !== 1) return null;

  let page0BodyLen = 0;
  for (let i = 0; i < segCount0; i++) page0BodyLen += raw[27 + i]!;

  // Optional page 1: 0x03 "vorbis" comment header
  let vendor: string | null = null;
  let commentCount = 0;
  const p1 = body0 + page0BodyLen;
  if (
    p1 + 27 < raw.length &&
    raw[p1] === 0x4f &&
    raw[p1 + 1] === 0x67 &&
    raw[p1 + 2] === 0x67 &&
    raw[p1 + 3] === 0x53
  ) {
    const segCount1 = raw[p1 + 26]!;
    const body1 = p1 + 27 + segCount1;
    if (
      body1 + 11 <= raw.length &&
      raw[body1] === 0x03 &&
      raw[body1 + 1] === 0x76 &&
      raw[body1 + 2] === 0x6f &&
      raw[body1 + 3] === 0x72 &&
      raw[body1 + 4] === 0x62 &&
      raw[body1 + 5] === 0x69 &&
      raw[body1 + 6] === 0x73
    ) {
      const vLen = dv.getUint32(body1 + 7, true);
      if (body1 + 11 + vLen + 4 <= raw.length) {
        vendor = new TextDecoder("utf-8", { fatal: false }).decode(
          raw.subarray(body1 + 11, body1 + 11 + vLen),
        );
        commentCount = dv.getUint32(body1 + 11 + vLen, true);
      }
    }
  }

  return {
    channels,
    sampleRate,
    bitrateMax,
    bitrateNominal,
    bitrateMin,
    blocksize0: 1 << (bsByte & 0x0f),
    blocksize1: 1 << ((bsByte >>> 4) & 0x0f),
    vendor,
    commentCount,
  };
}

/**
 * Parse a CSS-style hex color (`#RGB`, `#RGBA`, `#RRGGBB`, or `#RRGGBBAA`, leading `#` optional)
 * into a straight RGBA8888 4-tuple (`0..255`).
 */
export function parseHexRgba(spec: string): readonly [number, number, number, number] {
  const s = spec.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]+$/.test(s)) {
    throw new Error(`Invalid hex color ${JSON.stringify(spec)} (expected #RGB, #RGBA, #RRGGBB, or #RRGGBBAA)`);
  }
  if (s.length === 3 || s.length === 4) {
    const r = Number.parseInt(s[0]! + s[0]!, 16);
    const g = Number.parseInt(s[1]! + s[1]!, 16);
    const b = Number.parseInt(s[2]! + s[2]!, 16);
    const a = s.length === 4 ? Number.parseInt(s[3]! + s[3]!, 16) : 255;
    return [r, g, b, a];
  }
  if (s.length === 6 || s.length === 8) {
    const r = Number.parseInt(s.slice(0, 2), 16);
    const g = Number.parseInt(s.slice(2, 4), 16);
    const b = Number.parseInt(s.slice(4, 6), 16);
    const a = s.length === 8 ? Number.parseInt(s.slice(6, 8), 16) : 255;
    return [r, g, b, a];
  }
  throw new Error(`Invalid hex color ${JSON.stringify(spec)} (expected 3, 4, 6, or 8 hex digits)`);
}

/**
 * Nearest-neighbor integer upscaling for crisp pixel-art sprites, maps, and bitmap fonts.
 */
export function scaleRgbaNearest(img: DecodedRgbaImage, scale: number): DecodedRgbaImage {
  if (!Number.isInteger(scale) || scale < 1 || scale > 16) {
    throw new Error(`Invalid --scale factor: ${scale} (expected integer 1..16)`);
  }
  if (scale === 1) return img;
  const w = img.width * scale;
  const h = img.height * scale;
  if (w * h > MAX_SCALED_PIXELS) {
    throw new RangeError(`Scaled output exceeds pixel budget: ${w}x${h} (max ${MAX_SCALED_PIXELS} px)`);
  }
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.floor(y / scale) * img.width;
    const dyRow = y * w;
    for (let x = 0; x < w; x++) {
      const si = (sy + Math.floor(x / scale)) * 4;
      const di = (dyRow + x) * 4;
      out[di] = img.rgba[si]!;
      out[di + 1] = img.rgba[si + 1]!;
      out[di + 2] = img.rgba[si + 2]!;
      out[di + 3] = img.rgba[si + 3]!;
    }
  }
  return { width: w, height: h, rgba: out };
}

/**
 * Official TW v34 `CA.exe` 9-color HLS tint definition for `LayerAdjust` character, avatar, and
 * emote sprites, extracted verbatim from `dbl_8C6D20` (`0x008C6D20`, 3×9 `float64`; used by
 * `CDataI16Character::sub_61EE6C` and `CDataI16Avatar::sub_61E47A`).
 */
export interface BnbPlayerColor {
  readonly index: number;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly hueDelta: number;
  readonly lightDelta: number;
  readonly satDelta: number;
}

export const BNB_PLAYER_COLORS: readonly BnbPlayerColor[] = [
  { index: 0, name: "red", aliases: ["0", "red", "default"], hueDelta: 0, lightDelta: 0, satDelta: 0 },
  { index: 1, name: "yellow", aliases: ["1", "yellow"], hueDelta: 45, lightDelta: 5, satDelta: 0 },
  { index: 2, name: "orange", aliases: ["2", "orange"], hueDelta: 27, lightDelta: 5, satDelta: 20 },
  { index: 3, name: "green", aliases: ["3", "green"], hueDelta: 128, lightDelta: 0, satDelta: -50 },
  { index: 4, name: "cyan", aliases: ["4", "cyan", "sky"], hueDelta: -178, lightDelta: 0, satDelta: -30 },
  { index: 5, name: "blue", aliases: ["5", "blue"], hueDelta: -155, lightDelta: 0, satDelta: 0 },
  { index: 6, name: "purple", aliases: ["6", "purple", "violet"], hueDelta: -77, lightDelta: 0, satDelta: 0 },
  { index: 7, name: "pink", aliases: ["7", "pink", "magenta"], hueDelta: -40, lightDelta: 0, satDelta: 0 },
  { index: 8, name: "gray", aliases: ["8", "gray", "grey", "black", "mono"], hueDelta: 0, lightDelta: 5, satDelta: -100 },
] as const;

/** Resolve a player color index (`0..8`) or name (`red`, `yellow`, `orange`, `green`, `cyan`/`sky`, `blue`, `purple`, `pink`, `gray`/`black`). */
export function resolveBnbPlayerColor(spec: number | string | undefined): BnbPlayerColor {
  if (spec === undefined) return BNB_PLAYER_COLORS[0]!;
  if (typeof spec === "number") {
    if (Number.isInteger(spec) && spec >= 0 && spec < BNB_PLAYER_COLORS.length) {
      return BNB_PLAYER_COLORS[spec]!;
    }
    throw new Error(
      `Invalid player color index: ${spec} (expected 0..8 or ${BNB_PLAYER_COLORS.map((c) => c.name).join(", ")})`,
    );
  }
  const low = spec.trim().toLowerCase();
  const found = BNB_PLAYER_COLORS.find((c) => c.aliases.includes(low));
  if (!found) {
    throw new Error(
      `Invalid --color ${JSON.stringify(spec)} (expected 0..8 or ${BNB_PLAYER_COLORS.map((c) => c.name).join(", ")})`,
    );
  }
  return found;
}

/** Exact `CA.exe` `sub_71D560` RGB (0..255) -> HLS (`h` 0..360, `l` 0..1, `s` 0..1). */
export function rgbToHlsBnb(r: number, g: number, b: number): [number, number, number] {
  const max = r >= g ? (r >= b ? r : b) : g >= b ? g : b;
  const min = r <= g ? (r <= b ? r : b) : g <= b ? g : b;
  const sum = max + min;
  const l = sum / 510;
  if (max === min) return [0, l, 0];
  const d = max - min;
  const s = sum > 255 ? d / (510 - sum) : d / sum;
  let h: number;
  if (max === r) {
    h = ((g - b) / d + 6) * 60;
    if (h > 360) h -= 360;
  } else if (max === g) {
    h = ((b - r) / d + 2) * 60;
  } else {
    h = ((r - g) / d + 4) * 60;
  }
  return [h, l, s];
}

/** Exact `CA.exe` `sub_71CF30` Photoshop-style relative HLS adjustment. */
export function adjustHlsBnb(
  h: number,
  l: number,
  s: number,
  hueDelta: number,
  lightDelta: number,
  satDelta: number,
): [number, number, number] {
  let nh = h + hueDelta;
  let nl = l + (lightDelta * (lightDelta < 0 ? l : 1 - l)) / 100;
  let ns = s + (satDelta * (satDelta < 0 ? s : 1 - s)) / 100;
  if (nh < 0) nh += 360;
  else if (nh > 360) nh -= 360;
  if (nl < 0) nl = 0;
  else if (nl > 1) nl = 1;
  if (ns < 0) ns = 0;
  else if (ns > 1) ns = 1;
  return [nh, nl, ns];
}

function hlsChannelBnb(m1: number, m2: number, hue: number): number {
  let h = hue;
  if (h > 360) h -= 360;
  else if (h < 0) h += 360;
  let v: number;
  if (h < 60) v = m1 + (h * (m2 - m1)) / 60;
  else if (h < 180) v = m2;
  else if (h < 240) v = m1 + ((240 - h) * (m2 - m1)) / 60;
  else v = m1;
  return Math.max(0, Math.min(255, Math.trunc(v * 255)));
}

/** Exact `CA.exe` `sub_71D220` + `sub_71D000` HLS -> RGB (0..255). */
export function hlsToRgbBnb(h: number, l: number, s: number): [number, number, number] {
  if (s === 0) {
    const v = Math.max(0, Math.min(255, Math.trunc(l * 255)));
    return [v, v, v];
  }
  const m2 = l > 0.5 ? l + s - l * s : l * s + l;
  const m1 = 2 * l - m2;
  return [hlsChannelBnb(m1, m2, h + 120), hlsChannelBnb(m1, m2, h), hlsChannelBnb(m1, m2, h - 120)];
}

/**
 * Apply `CA.exe`'s exact `sub_6F4CC0` HLS color adjustment to all non-transparent pixels of a
 * straight RGBA8888 buffer (returns a new buffer; preserves alpha channel).
 */
export function applyBnbHlsTintRgba(
  rgba: Uint8Array,
  hueDelta: number,
  lightDelta: number,
  satDelta: number,
): Uint8Array {
  const out = new Uint8Array(rgba.length);
  if (hueDelta === 0 && lightDelta === 0 && satDelta === 0) {
    out.set(rgba);
    return out;
  }
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a === 0) continue;
    const [h, l, s] = rgbToHlsBnb(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!);
    const [nh, nl, ns] = adjustHlsBnb(h, l, s, hueDelta, lightDelta, satDelta);
    const [nr, ng, nb] = hlsToRgbBnb(nh, nl, ns);
    out[i] = nr;
    out[i + 1] = ng;
    out[i + 2] = nb;
    out[i + 3] = a;
  }
  return out;
}

function blitStraightAlphaOver(
  dst: Uint8Array,
  dstW: number,
  dstH: number,
  src: Uint8Array,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  tint?: Pick<BnbPlayerColor, "hueDelta" | "lightDelta" | "satDelta">,
): void {
  const doTint = Boolean(tint && (tint.hueDelta !== 0 || tint.lightDelta !== 0 || tint.satDelta !== 0));
  const sx0 = dx < 0 ? -dx : 0;
  const sy0 = dy < 0 ? -dy : 0;
  const sx1 = Math.min(srcW, dstW - dx);
  const sy1 = Math.min(srcH, dstH - dy);
  for (let sy = sy0; sy < sy1; sy++) {
    const srcRow = sy * srcW;
    const dstRow = (dy + sy) * dstW;
    for (let sx = sx0; sx < sx1; sx++) {
      const si = (srcRow + sx) * 4;
      const sa = src[si + 3]!;
      if (sa === 0) continue;
      let sr = src[si]!;
      let sg = src[si + 1]!;
      let sb = src[si + 2]!;
      if (doTint && tint) {
        const [h, l, s] = rgbToHlsBnb(sr, sg, sb);
        const [nh, nl, ns] = adjustHlsBnb(h, l, s, tint.hueDelta, tint.lightDelta, tint.satDelta);
        [sr, sg, sb] = hlsToRgbBnb(nh, nl, ns);
      }
      const di = (dstRow + dx + sx) * 4;
      if (sa === 255 || dst[di + 3] === 0) {
        dst[di] = sr;
        dst[di + 1] = sg;
        dst[di + 2] = sb;
        dst[di + 3] = sa;
      } else {
        const da = dst[di + 3]!;
        const inv = 255 - sa;
        const outA = sa + Math.floor((da * inv + 127) / 255);
        if (outA > 0) {
          dst[di] = Math.floor((sr * sa * 255 + dst[di]! * da * inv + outA * 127) / (outA * 255));
          dst[di + 1] = Math.floor((sg * sa * 255 + dst[di + 1]! * da * inv + outA * 127) / (outA * 255));
          dst[di + 2] = Math.floor((sb * sa * 255 + dst[di + 2]! * da * inv + outA * 127) / (outA * 255));
          dst[di + 3] = outA;
        }
      }
    }
  }
}

/**
 * Decode and composite a TW v34 `LayerStatic` + `LayerAdjust` `Sprite v2` pair onto a single
 * shared `hotX`/`hotY`-aligned transparent RGBA8888 canvas sequence, applying `CA.exe`'s exact
 * `sub_6F4CC0` HLS team-color transform to `LayerAdjust` (`CDataI16Character::sub_61EE6C`:
 * `LayerStatic` rendered first, tinted `LayerAdjust` composited on top).
 * Supports both layers present, `LayerStatic`-only (e.g. ghosts), or `LayerAdjust`-only sprites.
 */
export function compositeLayeredSpriteV2AlignedFrames(
  staticRaw: Uint8Array | null,
  adjustRaw: Uint8Array | null,
  tint?: Pick<BnbPlayerColor, "hueDelta" | "lightDelta" | "satDelta">,
): DecodedAlignedSpriteFrames {
  if (!staticRaw && !adjustRaw) {
    throw new Error("compositeLayeredSpriteV2AlignedFrames requires at least one layer");
  }
  const spStatic = staticRaw ? parseSpriteV2(staticRaw) : null;
  const spAdjust = adjustRaw ? parseSpriteV2(adjustRaw) : null;
  const frameCount = Math.max(spStatic?.frameCount ?? 0, spAdjust?.frameCount ?? 0);
  if (frameCount === 0) {
    throw new Error("Layered Sprite v2 has 0 frames");
  }

  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  let hasNonEmpty = false;
  for (const sp of [spStatic, spAdjust]) {
    if (!sp) continue;
    for (const f of sp.frames) {
      if (f.width <= 0 || f.height <= 0) continue;
      const x0 = -f.hotX;
      const y0 = -f.hotY;
      const x1 = x0 + f.width;
      const y1 = y0 + f.height;
      if (!hasNonEmpty) {
        minX = x0;
        minY = y0;
        maxX = x1;
        maxY = y1;
        hasNonEmpty = true;
      } else {
        if (x0 < minX) minX = x0;
        if (y0 < minY) minY = y0;
        if (x1 > maxX) maxX = x1;
        if (y1 > maxY) maxY = y1;
      }
    }
  }
  const width = hasNonEmpty ? Math.max(1, maxX - minX) : 1;
  const height = hasNonEmpty ? Math.max(1, maxY - minY) : 1;
  // Bound the per-frame canvas before allocating: `hotX`/`hotY` are unvalidated int32 values,
  // so hostile/corrupt layer pairs could otherwise demand multi-gigabyte canvases. Mirrors the
  // `MAX_SPRITE_PIXELS` guard in `decodeSpriteV2AlignedFrames` (frame extents themselves are
  // crop-bounded only once an atlas is decoded, which happens after this allocation).
  if (width * height > MAX_SPRITE_PIXELS) {
    throw new RangeError(`Layered aligned sprite canvas exceeds limit: ${width}x${height} (max ${MAX_SPRITE_PIXELS} px)`);
  }
  const anchorX = hasNonEmpty ? -minX : 0;
  const anchorY = hasNonEmpty ? -minY : 0;

  const staticAtlasCache = new Map<number, Uint8Array>();
  const adjustAtlasCache = new Map<number, Uint8Array>();
  const getAtlas = (
    raw: Uint8Array,
    sp: ParsedSpriteV2,
    cache: Map<number, Uint8Array>,
    atlasIdx: number,
  ): Uint8Array => {
    const cached = cache.get(atlasIdx);
    if (cached) return cached;
    const atlas = sp.atlases[atlasIdx];
    if (!atlas) throw new Error(`Atlas index ${atlasIdx} out of range`);
    const decoded = decodeSpriteV2Atlas(raw, atlas);
    cache.set(atlasIdx, decoded);
    return decoded;
  };

  const frames: Uint8Array[] = [];
  for (let i = 0; i < frameCount; i++) {
    const canvas = new Uint8Array(width * height * 4);
    if (spStatic && staticRaw && i < spStatic.frameCount) {
      const f = spStatic.frames[i]!;
      if (f.width > 0 && f.height > 0 && f.atlasIndex >= 0 && f.atlasIndex < spStatic.atlasCount) {
        const atlasRgba = getAtlas(staticRaw, spStatic, staticAtlasCache, f.atlasIndex);
        const fr = decodeSpriteV2Frame(staticRaw, spStatic, i, atlasRgba);
        blitStraightAlphaOver(canvas, width, height, fr.rgba, fr.width, fr.height, anchorX - f.hotX, anchorY - f.hotY);
      }
    }
    if (spAdjust && adjustRaw && i < spAdjust.frameCount) {
      const f = spAdjust.frames[i]!;
      if (f.width > 0 && f.height > 0 && f.atlasIndex >= 0 && f.atlasIndex < spAdjust.atlasCount) {
        const atlasRgba = getAtlas(adjustRaw, spAdjust, adjustAtlasCache, f.atlasIndex);
        const fr = decodeSpriteV2Frame(adjustRaw, spAdjust, i, atlasRgba);
        blitStraightAlphaOver(
          canvas,
          width,
          height,
          fr.rgba,
          fr.width,
          fr.height,
          anchorX - f.hotX,
          anchorY - f.hotY,
          tint,
        );
      }
    }
    frames.push(canvas);
  }
  return { width, height, anchorX, anchorY, frameCount, frames };
}


