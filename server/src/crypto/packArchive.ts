/**
 * Read-only TW v34 client pack archive (.idx / .idd / .idd.zip) decoder.
 *
 * Verified directly against CA.exe (TW v34):
 * - CPackSysMan::sub_6FD940 (CA.exe.c:680670): opens `<name>.idd` + `<name>.idx`
 * - Pack keys (CA.exe.c:489224..489231):
 *   - `Fx`:     0x719CAB30 (`5,115` entries: `Attr/*`, `Map/*`, `Theme/*`, `ObjectTable/*`, sprites, audio)
 *   - `CharTE`: 0x05B201FC (`3,695` entries: avatar layers + `ObjectTable/CharTEObjectTable`)
 *   - `EmoTE`:  0x05B201FC (`3,541` entries: emotion layers + `ObjectTable/EmoTEObjectTable`)
 * - sub_6FBE50 (CA.exe.c:679330): `.idx` 32-bit LE XOR-CBC decryption (feedback = plaintext dword)
 * - sub_6FBEE0 (CA.exe.c:679391): `.idd` per-entry polynomial XOR-CBC decryption
 *     out[0] = entryKey ^ in[0] ^ 0x9C6C95CE
 *     out[i] = out[i-1] ^ in[i] ^ (i * i * (i + 966) * (i + 2020)) ^ 0x9C6C95CE   (mod 2^32)
 * - sub_6F2400 (CA.exe.c:669910) + CPackData::Load (CA.exe.c:680517..680566):
 *     when entryKey == 0 payload is unencrypted; when entryCrc != 0 verifies MSB-first CRC-32
 *     seeded with entryKey (entryCrc == 1 is the client sentinel matching actual <= 1).
 * - Attr table loaders:
 *   - `Attr/BomberAttr`: CA.exe.c:522707 (16 characters in TW v34, 912 B)
 *   - `Attr/ItemAttr`:   CA.exe.c:462487 (12 mounts/ships + 116 battle drop items, 8,569 B)
 *   - `Attr/MapGroup`:   map group playlists (PraticeMapGroup, LadderMapGroup, ReBirthMapGroup, 663 B)
 */

import { closeSync, createReadStream, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInflateRaw } from "node:zlib";
import { decodeCp950 } from "../codec/cp950.ts";
import { crc32 } from "./crc.ts";

/** Pack index decryption key for `Fx.idx` (CA.exe.c:489224). */
export const PACK_KEY_FX = 0x719cab30;
/** Pack index decryption key for `CharTE.idx` and `EmoTE.idx` (CA.exe.c:489230..489231). */
export const PACK_KEY_TE = 0x05b201fc;
/** Constant XOR mask inside `sub_6FBEE0` (CA.exe.c:679421). */
export const IDD_XOR_CONST = 0x9c6c95ce;

export type KnownPackName = "Fx" | "CharTE" | "EmoTE";

export interface PackIndexEntry {
  name: string;
  offset: number;
  size: number;
  /** Per-entry polynomial XOR-CBC seed (`0` = unencrypted payload). */
  key: number;
  /** Expected MSB-first CRC-32 seeded with `key` (`0` = unchecked, `1` = sentinel for `<= 1`). */
  crc: number;
}

export interface PackIndex {
  version: 0 | 15;
  entries: PackIndexEntry[];
  /** Case-insensitive lookup map matching CA.exe `_mbsicmp` (CA.exe.c:679669). */
  byLowerName: Map<string, PackIndexEntry>;
}

export interface PackCrcCheck {
  ok: boolean;
  skipped: boolean;
  expected: number;
  actual: number;
}

export interface BomberAttrEntry {
  name: string;
  /** Character tier/group flag at struct offset +412 (`3` indexes slots `20+`, CA.exe.c:522741). */
  tier: number;
  /** 9 trailing u32 attributes (base/max stats & parameters, CA.exe.c:522754..522775). */
  stats: readonly [number, number, number, number, number, number, number, number, number];
}

export interface ItemAttrShip {
  id: number;
  name: string;
  attrs: readonly [number, number, number, number, number, number, number, number];
}

export interface ItemAttrDrop {
  spritePath: string;
  iconPath: string;
  attrs: readonly [number, number, number, number, number, number, number, number];
}

export interface ItemAttrTable {
  dropRate: number;
  reserved: number;
  ships: ItemAttrShip[];
  items: ItemAttrDrop[];
}

export interface MapGroupEntry {
  name: string;
  maps: string[];
}

export interface MapAssetCheckTarget {
  id: number;
  name: string;
  fileName: string;
  themeFile: string;
}

export interface MapAssetCrossCheck {
  checked: number;
  missingFiles: { id: number; name: string; fileName: string; expected: string }[];
  missingThemes: { id: number; name: string; themeFile: string; expected: string }[];
}

export interface PackSummary {
  pack: KnownPackName;
  idxPresent: boolean;
  dataSource: "idd" | "zip" | "missing";
  version: 0 | 15 | null;
  entryCount: number;
  encryptedCount: number;
  verifiedEntries: { name: string; size: number; crcOk: boolean; expected: number; actual: number }[];
}

export interface ClientAssetReport {
  assetsDir: string;
  ok: boolean;
  packs: PackSummary[];
  fxMapCount: number;
  fxThemeCount: number;
  bomberCount: number | null;
  shipCount: number | null;
  dropItemCount: number | null;
  mapGroups: { name: string; count: number }[];
  mapCrossCheck: MapAssetCrossCheck | null;
  errors: string[];
}

/**
 * Decrypt a `.idx` index file using exact CA.exe `sub_6FBE50` (CA.exe.c:679330).
 * Uses plaintext-feedback 32-bit LE XOR-CBC; trailing 1..3 bytes XOR with low bytes of last dword.
 */
export function decryptPackIndex(raw: Uint8Array, key: number): Uint8Array {
  const out = new Uint8Array(raw.length);
  const n4 = raw.length >>> 2;
  const rem = raw.length & 3;
  const inView = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const outView = new DataView(out.buffer, out.byteOffset, out.byteLength);

  let prev = key >>> 0;
  for (let i = 0; i < n4; i++) {
    const off = i * 4;
    const plain = (inView.getUint32(off, true) ^ prev) >>> 0;
    outView.setUint32(off, plain, true);
    prev = plain;
  }
  const tailBase = n4 * 4;
  for (let j = 0; j < rem; j++) {
    out[tailBase + j] = (raw[tailBase + j]! ^ ((prev >>> (j * 8)) & 0xff)) & 0xff;
  }
  return out;
}

/**
 * Encrypt a `.idx` buffer (inverse of `sub_6FBE50`), useful for round-trip unit testing.
 */
export function encryptPackIndex(plain: Uint8Array, key: number): Uint8Array {
  const out = new Uint8Array(plain.length);
  const n4 = plain.length >>> 2;
  const rem = plain.length & 3;
  const inView = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const outView = new DataView(out.buffer, out.byteOffset, out.byteLength);

  let prev = key >>> 0;
  for (let i = 0; i < n4; i++) {
    const off = i * 4;
    const p = inView.getUint32(off, true);
    outView.setUint32(off, (p ^ prev) >>> 0, true);
    prev = p;
  }
  const tailBase = n4 * 4;
  for (let j = 0; j < rem; j++) {
    out[tailBase + j] = (plain[tailBase + j]! ^ ((prev >>> (j * 8)) & 0xff)) & 0xff;
  }
  return out;
}

/**
 * Decrypt and parse a `.idx` archive directory matching `CPackSysMan::sub_6FD940` (CA.exe.c:680766..680834).
 */
export function parsePackIndex(raw: Uint8Array, key: number): PackIndex {
  if (raw.length < 4) {
    throw new Error(`Pack index too short: ${raw.length} bytes`);
  }
  const dec = decryptPackIndex(raw, key);
  const dv = new DataView(dec.buffer, dec.byteOffset, dec.byteLength);

  const w0 = dv.getUint32(0, true);
  let version: 0 | 15;
  let count: number;
  let pos: number;

  if (w0 === 0) {
    if (dec.length < 12) {
      throw new Error(`Pack index v15 header truncated: ${dec.length} bytes`);
    }
    const ver = dv.getUint32(4, true);
    if (ver !== 15) {
      throw new Error(`Unsupported pack index version ${ver} (wrong decryption key?)`);
    }
    version = 15;
    count = dv.getUint32(8, true);
    pos = 12;
  } else {
    version = 0;
    count = w0;
    pos = 4;
  }

  const metaBytes = version === 15 ? 16 : 12;
  // Minimum entry size is 4 (nameLen) + 1 (name) + metaBytes.
  if (count > Math.floor((dec.length - pos) / (5 + metaBytes))) {
    throw new Error(`Pack index entry count ${count} exceeds buffer capacity (${dec.length} B)`);
  }

  const entries: PackIndexEntry[] = [];
  const byLowerName = new Map<string, PackIndexEntry>();
  for (let i = 0; i < count; i++) {
    if (pos + 4 > dec.length) {
      throw new Error(`Pack index truncated reading name length at entry ${i}`);
    }
    const nameLen = dv.getUint32(pos, true);
    pos += 4;
    // Matches CA.exe.c:680804: if (v19 <= 0 || v19 >= 0x80) return 0;
    if (nameLen === 0 || nameLen >= 0x80) {
      throw new Error(`Invalid pack entry name length ${nameLen} at entry ${i}`);
    }
    if (pos + nameLen + metaBytes > dec.length) {
      throw new Error(`Pack index truncated at entry ${i} (need ${nameLen + metaBytes} B)`);
    }
    const name = decodeCp950(dec.subarray(pos, pos + nameLen));
    pos += nameLen;
    const offset = dv.getUint32(pos, true);
    const size = dv.getUint32(pos + 4, true);
    const entryKey = dv.getUint32(pos + 8, true);
    const entryCrc = version === 15 ? dv.getUint32(pos + 12, true) : 0;
    pos += metaBytes;

    const entry: PackIndexEntry = { name, offset, size, key: entryKey, crc: entryCrc };
    entries.push(entry);
    byLowerName.set(name.toLowerCase(), entry);
  }

  return { version, entries, byLowerName };
}

/**
 * Decrypt a `.idd` entry payload matching CA.exe `sub_6FBEE0` (CA.exe.c:679391..679456).
 * When `entryKey === 0`, returns an unmodified copy (matching `CPackData::Load` at CA.exe.c:680517).
 * Uses `Math.imul` so `i * i * (i + 966) * (i + 2020)` stays exact mod 2^32 beyond 2^53 (files >39 KB).
 */
export function decryptPackEntry(raw: Uint8Array, entryKey: number): Uint8Array {
  const k = entryKey >>> 0;
  if (k === 0) {
    return raw.slice();
  }
  const out = new Uint8Array(raw.length);
  const n4 = raw.length >>> 2;
  const rem = raw.length & 3;
  const inView = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const outView = new DataView(out.buffer, out.byteOffset, out.byteLength);

  let last = k;
  if (n4 > 0) {
    let prev = (k ^ inView.getUint32(0, true) ^ IDD_XOR_CONST) >>> 0;
    outView.setUint32(0, prev, true);
    for (let i = 1; i < n4; i++) {
      const i2 = Math.imul(i, i);
      const poly = Math.imul(Math.imul(i2, i + 966), i + 2020) >>> 0;
      prev = (prev ^ inView.getUint32(i * 4, true) ^ poly ^ IDD_XOR_CONST) >>> 0;
      outView.setUint32(i * 4, prev, true);
    }
    last = prev;
  }
  const tailBase = n4 * 4;
  for (let j = 0; j < rem; j++) {
    out[tailBase + j] = (raw[tailBase + j]! ^ ((last >>> (j * 8)) & 0xff)) & 0xff;
  }
  return out;
}

/**
 * Verify a decrypted `.idd` payload against `entry.crc` matching `CPackData::Load` (CA.exe.c:680547..680566).
 * - `crc === 0`: checksum skipped (always `ok: true, skipped: true`).
 * - `crc === 1`: client sentinel accepting `actual <= 1`.
 * - otherwise: exact `crc32(entry.key, decrypted) === entry.crc`.
 */
export function verifyPackEntryCrc(decrypted: Uint8Array, entry: Pick<PackIndexEntry, "key" | "crc">): PackCrcCheck {
  const expected = entry.crc >>> 0;
  if (expected === 0) {
    return { ok: true, skipped: true, expected: 0, actual: 0 };
  }
  const actual = crc32(entry.key >>> 0, decrypted);
  const ok = expected === 1 ? actual <= 1 : actual === expected;
  return { ok, skipped: false, expected, actual };
}

/** Parse decrypted `Attr/BomberAttr` binary table (CA.exe.c:522707..522778). */
export function parseBomberAttr(data: Uint8Array): BomberAttrEntry[] {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: BomberAttrEntry[] = [];
  let pos = 0;
  while (pos < data.length) {
    if (pos + 4 > data.length) throw new Error("BomberAttr truncated at nameLen");
    const nameLen = dv.getUint32(pos, true);
    pos += 4;
    if (nameLen === 0 || nameLen > 0x35) {
      throw new Error(`Invalid BomberAttr name length ${nameLen}`);
    }
    if (pos + nameLen + 40 > data.length) {
      throw new Error(`BomberAttr truncated at entry ${out.length}`);
    }
    const name = decodeCp950(data.subarray(pos, pos + nameLen));
    pos += nameLen;
    const tier = dv.getUint32(pos, true);
    const stats = [
      dv.getUint32(pos + 4, true),
      dv.getUint32(pos + 8, true),
      dv.getUint32(pos + 12, true),
      dv.getUint32(pos + 16, true),
      dv.getUint32(pos + 20, true),
      dv.getUint32(pos + 24, true),
      dv.getUint32(pos + 28, true),
      dv.getUint32(pos + 32, true),
      dv.getUint32(pos + 36, true),
    ] as const;
    pos += 40;
    out.push({ name, tier, stats });
  }
  return out;
}

/** Parse decrypted `Attr/ItemAttr` binary table (CA.exe.c:462487..462605). */
export function parseItemAttr(data: Uint8Array): ItemAttrTable {
  if (data.length < 12) throw new Error("ItemAttr header truncated");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const dropRate = dv.getUint32(0, true);
  const reserved = dv.getUint32(4, true);
  const shipCount = dv.getUint32(8, true);
  let pos = 12;

  const ships: ItemAttrShip[] = [];
  for (let i = 0; i < shipCount; i++) {
    if (pos + 8 > data.length) throw new Error(`ItemAttr ship ${i} header truncated`);
    const id = dv.getUint32(pos, true);
    const nameLen = dv.getUint32(pos + 4, true);
    pos += 8;
    if (nameLen === 0 || nameLen >= 64) {
      throw new Error(`Invalid ItemAttr ship name length ${nameLen}`);
    }
    if (pos + nameLen + 32 > data.length) throw new Error(`ItemAttr ship ${i} body truncated`);
    const name = decodeCp950(data.subarray(pos, pos + nameLen));
    pos += nameLen;
    const attrs = [
      dv.getUint32(pos, true),
      dv.getUint32(pos + 4, true),
      dv.getUint32(pos + 8, true),
      dv.getUint32(pos + 12, true),
      dv.getUint32(pos + 16, true),
      dv.getUint32(pos + 20, true),
      dv.getUint32(pos + 24, true),
      dv.getUint32(pos + 28, true),
    ] as const;
    pos += 32;
    ships.push({ id, name, attrs });
  }

  const items: ItemAttrDrop[] = [];
  while (pos < data.length) {
    if (pos + 4 > data.length) throw new Error(`ItemAttr drop ${items.length} spriteLen truncated`);
    const spriteLen = dv.getUint32(pos, true);
    pos += 4;
    if (spriteLen === 0 || spriteLen >= 64 || pos + spriteLen + 4 > data.length) {
      throw new Error(`Invalid ItemAttr drop sprite length ${spriteLen}`);
    }
    const spritePath = decodeCp950(data.subarray(pos, pos + spriteLen));
    pos += spriteLen;
    const iconLen = dv.getUint32(pos, true);
    pos += 4;
    if (iconLen === 0 || iconLen >= 64 || pos + iconLen + 32 > data.length) {
      throw new Error(`Invalid ItemAttr drop icon length ${iconLen}`);
    }
    const iconPath = decodeCp950(data.subarray(pos, pos + iconLen));
    pos += iconLen;
    const attrs = [
      dv.getUint32(pos, true),
      dv.getUint32(pos + 4, true),
      dv.getUint32(pos + 8, true),
      dv.getUint32(pos + 12, true),
      dv.getUint32(pos + 16, true),
      dv.getUint32(pos + 20, true),
      dv.getUint32(pos + 24, true),
      dv.getUint32(pos + 28, true),
    ] as const;
    pos += 32;
    items.push({ spritePath, iconPath, attrs });
  }

  return { dropRate, reserved, ships, items };
}

/** Parse decrypted `Attr/MapGroup` binary table. */
export function parseMapGroup(data: Uint8Array): MapGroupEntry[] {
  if (data.length < 4) throw new Error("MapGroup header truncated");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const groupCount = dv.getUint32(0, true);
  let pos = 4;
  const groups: MapGroupEntry[] = [];
  for (let g = 0; g < groupCount; g++) {
    if (pos + 4 > data.length) throw new Error(`MapGroup ${g} nameLen truncated`);
    const nameLen = dv.getUint32(pos, true);
    pos += 4;
    if (nameLen === 0 || nameLen >= 128 || pos + nameLen + 4 > data.length) {
      throw new Error(`Invalid MapGroup ${g} name length ${nameLen}`);
    }
    const name = decodeCp950(data.subarray(pos, pos + nameLen));
    pos += nameLen;
    const mapCount = dv.getUint32(pos, true);
    pos += 4;
    const maps: string[] = [];
    for (let m = 0; m < mapCount; m++) {
      if (pos + 4 > data.length) throw new Error(`MapGroup ${name} map ${m} len truncated`);
      const mLen = dv.getUint32(pos, true);
      pos += 4;
      if (mLen === 0 || mLen >= 128 || pos + mLen > data.length) {
        throw new Error(`Invalid MapGroup ${name} map length ${mLen}`);
      }
      maps.push(decodeCp950(data.subarray(pos, pos + mLen)));
      pos += mLen;
    }
    groups.push({ name, maps });
  }
  if (pos !== data.length) {
    throw new Error(`MapGroup has ${data.length - pos} unexpected trailing bytes`);
  }
  return groups;
}

interface ZipMemberMeta {
  dataOffset: number;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
}

function locateZipMember(zipPath: string, memberName: string): ZipMemberMeta {
  const fileSize = statSync(zipPath).size;
  const fd = openSync(zipPath, "r");
  try {
    const tailLen = Math.min(fileSize, 65557);
    if (tailLen < 22) throw new Error(`ZIP too small: ${zipPath}`);
    const tail = new Uint8Array(tailLen);
    readSync(fd, tail, 0, tailLen, fileSize - tailLen);
    const tdv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);

    let eocdPos = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tdv.getUint32(i, true) === 0x06054b50) {
        const commentLen = tdv.getUint16(i + 20, true);
        if (i + 22 + commentLen === tailLen) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos < 0) throw new Error(`ZIP EOCD signature not found in ${zipPath}`);

    const cdSize = tdv.getUint32(eocdPos + 12, true);
    const cdOffset = tdv.getUint32(eocdPos + 16, true);
    if (cdSize === 0xffffffff || cdOffset === 0xffffffff || cdOffset + cdSize > fileSize) {
      throw new Error(`Unsupported Zip64 or invalid central directory in ${zipPath}`);
    }

    const cd = new Uint8Array(cdSize);
    readSync(fd, cd, 0, cdSize, cdOffset);
    const cdv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const targetLower = memberName.toLowerCase();

    let pos = 0;
    while (pos + 46 <= cd.length) {
      if (cdv.getUint32(pos, true) !== 0x02014b50) break;
      const method = cdv.getUint16(pos + 10, true);
      const compressedSize = cdv.getUint32(pos + 20, true);
      const uncompressedSize = cdv.getUint32(pos + 24, true);
      const nameLen = cdv.getUint16(pos + 28, true);
      const extraLen = cdv.getUint16(pos + 30, true);
      const commentLen = cdv.getUint16(pos + 32, true);
      const localHeaderOffset = cdv.getUint32(pos + 42, true);
      const name = decodeCp950(cd.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;

      if (name.toLowerCase() === targetLower) {
        if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
          throw new Error(`Zip64 member ${name} is not supported`);
        }
        const lh = new Uint8Array(30);
        readSync(fd, lh, 0, 30, localHeaderOffset);
        const ldv = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
        if (ldv.getUint32(0, true) !== 0x04034b50) {
          throw new Error(`Invalid ZIP local header for ${name}`);
        }
        const lhNameLen = ldv.getUint16(26, true);
        const lhExtraLen = ldv.getUint16(28, true);
        return {
          dataOffset: localHeaderOffset + 30 + lhNameLen + lhExtraLen,
          compressedSize,
          uncompressedSize,
          method,
        };
      }
    }
    throw new Error(`ZIP member ${memberName} not found in ${zipPath}`);
  } finally {
    closeSync(fd);
  }
}

/**
 * Stream a byte range `[offset, offset + length)` directly out of a ZIP member without
 * extracting the full archive to disk. Stops decompressing as soon as the requested slice completes.
 */
export async function readZipMemberSlice(
  zipPath: string,
  memberName: string,
  offset: number,
  length: number,
): Promise<Uint8Array> {
  if (length === 0) return new Uint8Array(0);
  const meta = locateZipMember(zipPath, memberName);
  const end = offset + length;
  if (offset < 0 || length < 0 || end > meta.uncompressedSize) {
    throw new Error(`ZIP slice [${offset}, ${end}) out of range for ${memberName} (${meta.uncompressedSize} B)`);
  }

  if (meta.method === 0) {
    const out = new Uint8Array(length);
    const fd = openSync(zipPath, "r");
    try {
      const n = readSync(fd, out, 0, length, meta.dataOffset + offset);
      if (n !== length) throw new Error(`Short read from stored ZIP member ${memberName}`);
      return out;
    } finally {
      closeSync(fd);
    }
  }

  if (meta.method !== 8) {
    throw new Error(`Unsupported ZIP compression method ${meta.method} for ${memberName}`);
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    const out = new Uint8Array(length);
    let streamPos = 0;
    let written = 0;
    let settled = false;

    const src = createReadStream(zipPath, {
      start: meta.dataOffset,
      end: meta.dataOffset + meta.compressedSize - 1,
      highWaterMark: 32 * 1024,
    });
    const inf = createInflateRaw();

    const finishOk = (): void => {
      if (settled) return;
      settled = true;
      src.unpipe(inf);
      src.destroy();
      inf.destroy();
      resolve(out);
    };

    const finishErr = (err: Error): void => {
      if (settled) return;
      settled = true;
      src.destroy();
      inf.destroy();
      reject(err);
    };

    inf.on("data", (chunk: Buffer) => {
      if (settled) return;
      const chunkStart = streamPos;
      const chunkEnd = chunkStart + chunk.length;
      streamPos = chunkEnd;

      if (chunkEnd > offset && chunkStart < end) {
        const copyStart = Math.max(0, offset - chunkStart);
        const copyEnd = Math.min(chunk.length, end - chunkStart);
        const count = copyEnd - copyStart;
        out.set(chunk.subarray(copyStart, copyEnd), written);
        written += count;
        if (written >= length) {
          finishOk();
        }
      }
    });

    inf.on("end", () => {
      if (!settled) {
        if (written >= length) finishOk();
        else finishErr(new Error(`Unexpected EOF reading ${memberName} (got ${written}/${length} B)`));
      }
    });
    inf.on("error", (err) => finishErr(err));
    src.on("error", (err) => finishErr(err));
    src.pipe(inf);
  });
}

/**
 * Read raw (still encrypted if `entry.key !== 0`) bytes for a pack entry from `<pack>.idd`,
 * or stream directly from `<pack>.idd.zip` when `<pack>.idd` is absent.
 */
export async function readPackEntryRaw(
  assetsDir: string,
  packName: string,
  entry: PackIndexEntry,
): Promise<Uint8Array> {
  const iddPath = join(assetsDir, `${packName}.idd`);
  if (existsSync(iddPath)) {
    const size = statSync(iddPath).size;
    if (entry.offset + entry.size > size) {
      throw new Error(`Pack entry ${entry.name} [${entry.offset}+${entry.size}] exceeds ${iddPath} (${size} B)`);
    }
    const out = new Uint8Array(entry.size);
    const fd = openSync(iddPath, "r");
    try {
      const n = readSync(fd, out, 0, entry.size, entry.offset);
      if (n !== entry.size) throw new Error(`Short read for ${entry.name} from ${iddPath}`);
      return out;
    } finally {
      closeSync(fd);
    }
  }

  const zipPath = join(assetsDir, `${packName}.idd.zip`);
  if (existsSync(zipPath)) {
    return readZipMemberSlice(zipPath, `${packName}.idd`, entry.offset, entry.size);
  }
  throw new Error(`Neither ${packName}.idd nor ${packName}.idd.zip exists in ${assetsDir}`);
}

/** Read, decrypt, and verify CRC-32 for a single pack entry. */
export async function readAndVerifyPackEntry(
  assetsDir: string,
  packName: string,
  entry: PackIndexEntry,
): Promise<{ data: Uint8Array; crc: PackCrcCheck }> {
  const raw = await readPackEntryRaw(assetsDir, packName, entry);
  const data = decryptPackEntry(raw, entry.key);
  const crc = verifyPackEntryCrc(data, entry);
  return { data, crc };
}

/** Cross-check server map definitions (`Map/<fileName>` and `Theme/<themeFile>`) against `Fx.idx`. */
export function crossCheckMapsAgainstFxIndex(
  maps: readonly MapAssetCheckTarget[],
  fxIndex: PackIndex,
): MapAssetCrossCheck {
  const missingFiles: MapAssetCrossCheck["missingFiles"] = [];
  const missingThemes: MapAssetCrossCheck["missingThemes"] = [];
  for (const m of maps) {
    const expectedMap = `Map/${m.fileName}`;
    if (!fxIndex.byLowerName.has(expectedMap.toLowerCase())) {
      missingFiles.push({ id: m.id, name: m.name, fileName: m.fileName, expected: expectedMap });
    }
    const expectedTheme = `Theme/${m.themeFile}`;
    if (!fxIndex.byLowerName.has(expectedTheme.toLowerCase())) {
      missingThemes.push({ id: m.id, name: m.name, themeFile: m.themeFile, expected: expectedTheme });
    }
  }
  return { checked: maps.length, missingFiles, missingThemes };
}

/**
 * Inspect TW v34 client pack archives in `assetsDir` (read-only), verify encrypted attribute and
 * object-table CRC-32 checksums, decode `Attr/{BomberAttr,ItemAttr,MapGroup}`, and cross-check
 * merged server maps against `Fx.idx`.
 */
export async function inspectClientAssets(
  assetsDir: string,
  maps: readonly MapAssetCheckTarget[] = [],
): Promise<ClientAssetReport> {
  const packSpecs: readonly { pack: KnownPackName; key: number }[] = [
    { pack: "Fx", key: PACK_KEY_FX },
    { pack: "CharTE", key: PACK_KEY_TE },
    { pack: "EmoTE", key: PACK_KEY_TE },
  ];

  const packs: PackSummary[] = [];
  const errors: string[] = [];
  let fxMapCount = 0;
  let fxThemeCount = 0;
  let bomberCount: number | null = null;
  let shipCount: number | null = null;
  let dropItemCount: number | null = null;
  let mapGroups: { name: string; count: number }[] = [];
  let mapCrossCheck: MapAssetCrossCheck | null = null;

  for (const spec of packSpecs) {
    const idxPath = join(assetsDir, `${spec.pack}.idx`);
    const iddPath = join(assetsDir, `${spec.pack}.idd`);
    const zipPath = join(assetsDir, `${spec.pack}.idd.zip`);
    const dataSource: PackSummary["dataSource"] = existsSync(iddPath)
      ? "idd"
      : existsSync(zipPath)
        ? "zip"
        : "missing";

    if (!existsSync(idxPath)) {
      packs.push({
        pack: spec.pack,
        idxPresent: false,
        dataSource,
        version: null,
        entryCount: 0,
        encryptedCount: 0,
        verifiedEntries: [],
      });
      continue;
    }

    let index: PackIndex;
    try {
      index = parsePackIndex(new Uint8Array(readFileSync(idxPath)), spec.key);
    } catch (err) {
      errors.push(`${spec.pack}.idx: ${err instanceof Error ? err.message : String(err)}`);
      packs.push({
        pack: spec.pack,
        idxPresent: true,
        dataSource,
        version: null,
        entryCount: 0,
        encryptedCount: 0,
        verifiedEntries: [],
      });
      continue;
    }

    const encryptedCount = index.entries.filter((e) => e.key !== 0).length;
    const verifiedEntries: PackSummary["verifiedEntries"] = [];

    if (spec.pack === "Fx") {
      fxMapCount = index.entries.filter((e) => e.name.toLowerCase().startsWith("map/")).length;
      fxThemeCount = index.entries.filter((e) => e.name.toLowerCase().startsWith("theme/")).length;
      if (maps.length > 0) {
        mapCrossCheck = crossCheckMapsAgainstFxIndex(maps, index);
        for (const mf of mapCrossCheck.missingFiles) {
          errors.push(`Map #${mf.id} (${mf.name}) missing ${mf.expected} in Fx.idx`);
        }
        for (const mt of mapCrossCheck.missingThemes) {
          errors.push(`Map #${mt.id} (${mt.name}) missing ${mt.expected} in Fx.idx`);
        }
      }

      if (dataSource !== "missing") {
        // Read the three contiguous Attr/* entries in one prefix slice when streaming from Fx.idd.zip.
        const attrNames = ["Attr/BomberAttr", "Attr/ItemAttr", "Attr/MapGroup"] as const;
        const foundAttrs = attrNames
          .map((n) => index.byLowerName.get(n.toLowerCase()))
          .filter((e): e is PackIndexEntry => e !== undefined);
        let prefixBuf: Uint8Array | null = null;
        if (dataSource === "zip" && foundAttrs.length > 0) {
          const maxEnd = Math.max(...foundAttrs.map((e) => e.offset + e.size));
          if (maxEnd <= 256 * 1024) {
            prefixBuf = await readZipMemberSlice(zipPath, "Fx.idd", 0, maxEnd);
          }
        }
        for (const entry of foundAttrs) {
          try {
            const raw = prefixBuf
              ? prefixBuf.subarray(entry.offset, entry.offset + entry.size)
              : await readPackEntryRaw(assetsDir, "Fx", entry);
            const dec = decryptPackEntry(raw, entry.key);
            const crc = verifyPackEntryCrc(dec, entry);
            verifiedEntries.push({
              name: entry.name,
              size: entry.size,
              crcOk: crc.ok,
              expected: crc.expected,
              actual: crc.actual,
            });
            if (!crc.ok) {
              errors.push(`Fx/${entry.name}: CRC mismatch (expected 0x${crc.expected.toString(16)}, got 0x${crc.actual.toString(16)})`);
              continue;
            }
            const low = entry.name.toLowerCase();
            if (low === "attr/bomberattr") {
              bomberCount = parseBomberAttr(dec).length;
            } else if (low === "attr/itemattr") {
              const tbl = parseItemAttr(dec);
              shipCount = tbl.ships.length;
              dropItemCount = tbl.items.length;
            } else if (low === "attr/mapgroup") {
              mapGroups = parseMapGroup(dec).map((g) => ({ name: g.name, count: g.maps.length }));
            }
          } catch (err) {
            errors.push(`Fx/${entry.name}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    } else if (dataSource === "idd") {
      // Unpacked CharTE.idd / EmoTE.idd: O(1) slice read of the encrypted ObjectTable entry (~200-480 KB).
      const tableName = `ObjectTable/${spec.pack}ObjectTable`;
      const entry = index.byLowerName.get(tableName.toLowerCase());
      if (entry) {
        try {
          const { crc } = await readAndVerifyPackEntry(assetsDir, spec.pack, entry);
          verifiedEntries.push({
            name: entry.name,
            size: entry.size,
            crcOk: crc.ok,
            expected: crc.expected,
            actual: crc.actual,
          });
          if (!crc.ok) {
            errors.push(`${spec.pack}/${entry.name}: CRC mismatch (expected 0x${crc.expected.toString(16)}, got 0x${crc.actual.toString(16)})`);
          }
        } catch (err) {
          errors.push(`${spec.pack}/${entry.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    packs.push({
      pack: spec.pack,
      idxPresent: true,
      dataSource,
      version: index.version,
      entryCount: index.entries.length,
      encryptedCount,
      verifiedEntries,
    });
  }

  return {
    assetsDir,
    ok: errors.length === 0,
    packs,
    fxMapCount,
    fxThemeCount,
    bomberCount,
    shipCount,
    dropItemCount,
    mapGroups,
    mapCrossCheck,
    errors,
  };
}
