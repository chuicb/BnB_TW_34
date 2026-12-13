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
 * - Map binary loader:
 *   - `Map/*`: `sub_52CD14` (CA.exe.c:266481..266540) + bulk scanner (CA.exe.c:268335..268418)
 *     (570 encrypted maps in TW v34 `Fx.idx`: 569 × 15×13 + `Map/Square01` 49×37, all ver=1000)
 * - ObjectTable directory index:
 *   - `ObjectTable/{ObjectTable,CharTEObjectTable,EmoTEObjectTable}`:
 *     `u32 count, count * (u32 nameLen, cp950 name, i32 offset [-1 = dir])`
 */

import { closeSync, createReadStream, existsSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInflateRaw } from "node:zlib";
import { decodeCp950 } from "../codec/cp950.ts";
import { crc32 } from "./crc.ts";
import type { DeepAssetAuditResult } from "./packSubformats.ts";
import { readFileCappedSync, MAX_ASSET_FILE_BYTES, MAX_PACK_INDEX_BYTES } from "../util/file.ts";
import { errorMessage } from "../util/error.ts";

/** Hard cap for an authentic or hostile ZIP central directory (authentic .idd container has 1 entry ≈ 88 B). */
export const MAX_ZIP_CENTRAL_DIRECTORY_BYTES = 16 * 1024 * 1024;

export * from "./packSubformats.ts";
export * from "./spritePng.ts";

/** Pack index decryption key for `Fx.idx` (CA.exe.c:489224). */
export const PACK_KEY_FX = 0x719cab30;
/** Pack index decryption key for `CharTE.idx` and `EmoTE.idx` (CA.exe.c:489230..489231). */
export const PACK_KEY_TE = 0x05b201fc;
/** Constant XOR mask inside `sub_6FBEE0` (CA.exe.c:679421). */
const IDD_XOR_CONST = 0x9c6c95ce;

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

interface PackCrcCheck {
  ok: boolean;
  skipped: boolean;
  expected: number;
  actual: number;
}

interface BomberAttrEntry {
  name: string;
  /** Character tier/group flag at struct offset +412 (`3` indexes slots `20+`, CA.exe.c:522741). */
  tier: number;
  /** 9 trailing u32 attributes (base/max stats & parameters, CA.exe.c:522754..522775). */
  stats: readonly [number, number, number, number, number, number, number, number, number];
}

interface ItemAttrShip {
  id: number;
  name: string;
  attrs: readonly [number, number, number, number, number, number, number, number];
}

interface ItemAttrDrop {
  spritePath: string;
  iconPath: string;
  attrs: readonly [number, number, number, number, number, number, number, number];
}

interface ItemAttrTable {
  dropRate: number;
  reserved: number;
  ships: ItemAttrShip[];
  items: ItemAttrDrop[];
}

interface MapGroupEntry {
  name: string;
  maps: string[];
}

interface MapSpawnPoint {
  x: number;
  y: number;
}

/** Decoded `Map/*` binary header matching `sub_52CD14` (CA.exe.c:266481..266540). */
export interface ParsedMapHeader {
  /** Format version (`1000` in all 570 TW v34 maps; legacy `<1000` normalized to `232`). */
  version: number;
  /** Number of team groups (`hdr[1]` for ver>=1000, `8` for legacy). */
  teamCount: number;
  /** Players per team group (`hdr[2]` for ver>=1000, `1` for legacy). */
  perTeam: number;
  /** `teamCount * perTeam`. */
  maxTeamSlots: number;
  width: number;
  height: number;
  spawnCount: number;
  /** `Math.min(maxTeamSlots, spawnCount)`. */
  effectiveMaxPlayers: number;
  /** Unseeded MSB-first CRC-32 `sub_6F2400(0, plain)` computed by `sub_52CD14` (CA.exe.c:266483). */
  mapCrc0: number;
  /** `hdr[10]` (ver>=1000): timer scalar loaded into `this+409268` at CA.exe.c:266511. */
  extraTimerMs: number;
  /** `hdr[11]` (ver>=1000): hurry-up threshold in ms (typically `60000`). */
  hurryUpMs: number;
  /** `hdr[12]` (ver>=1000): sudden-death threshold in ms (typically `22000`). */
  suddenDeathMs: number;
  /** `hdr[13..16]` (ver>=1000): map attributes stored at `this+492812..492815`. */
  flags: readonly [number, number, number, number];
  spawns: MapSpawnPoint[];
  /** `u32` trailing section count immediately following the spawn coordinate array. */
  extraCount: number;
}

interface ObjectTableEntry {
  name: string;
  /** Byte offset into the ObjectTable payload, or `-1` for a directory node. */
  offset: number;
}

export interface ObjectTableIndex {
  entryCount: number;
  directoryCount: number;
  leafCount: number;
  tableEndOffset: number;
  entries: ObjectTableEntry[];
}

interface MapAssetCheckTarget {
  id: number;
  name: string;
  fileName: string;
  themeFile: string;
  /** Optional configured room maxPlayers for advisory comparison against binary spawn/team counts. */
  maxPlayers?: number;
}

interface MapAssetCrossCheck {
  checked: number;
  missingFiles: { id: number; name: string; fileName: string; expected: string }[];
  missingThemes: { id: number; name: string; themeFile: string; expected: string }[];
}

interface ShopAssetCheckTarget {
  itemId: number;
  name: string;
  resourceName?: string;
}

interface ShopAssetCrossCheck {
  checked: number;
  exactMatches: number;
  /** Matched only after prepending `Item/` or `Icon/` (e.g. `Shield` -> `Fx:Item/Shield`). */
  prefixedMatches: { itemId: number; name: string; resourceName: string; matched: string }[];
  /** Not found directly or with `Item/`/`Icon/` prefix in Fx/CharTE/EmoTE `.idx` directories. */
  missingResources: { itemId: number; name: string; resourceName: string }[];
}

interface MapBinaryCheckResult {
  id: number;
  name: string;
  entryName: string;
  size: number;
  crcOk: boolean;
  expectedCrc: number;
  actualCrc: number;
  configuredMaxPlayers: number | null;
  header: ParsedMapHeader | null;
  error?: string;
}

interface AllMapsAuditSummary {
  total: number;
  crcOk: number;
  crcFailed: number;
  parseFailed: number;
  versions: Record<string, number>;
  dimensions: Record<string, number>;
  minSpawns: number;
  maxSpawns: number;
}

interface ObjectTableSummary {
  pack: KnownPackName;
  name: string;
  entryCount: number;
  directoryCount: number;
  leafCount: number;
}

interface InspectClientAssetsOptions {
  /** Decrypt, CRC-32 verify, and parse binary headers for every configured server map (single streaming pass). */
  verifyMaps?: boolean;
  /** Decrypt, CRC-32 verify, and parse binary headers for ALL `Map/*` entries in `Fx.idx`. */
  verifyAllMaps?: boolean;
  /** Full single-pass deep validation of all maps, minimaps, Sprite v2 RLE atlases, Ogg headers, ObjectTable leaves, TileInfoList, ClientString, FxLang & PACK0001 archives. */
  deep?: boolean;
  /** Optional shop item definitions whose `resourceName` keys are cross-checked against loaded `.idx` packs (advisory). */
  shopItems?: readonly ShopAssetCheckTarget[];
}

interface PackSummary {
  pack: KnownPackName;
  idxPresent: boolean;
  dataSource: "idd" | "zip" | "missing";
  version: 0 | 15 | null;
  entryCount: number;
  encryptedCount: number;
  verifiedEntries: { name: string; size: number; crcOk: boolean; expected: number; actual: number }[];
}

interface ClientAssetReport {
  assetsDir: string;
  ok: boolean;
  packs: PackSummary[];
  fxMapCount: number;
  fxThemeCount: number;
  bomberCount: number | null;
  shipCount: number | null;
  dropItemCount: number | null;
  mapGroups: { name: string; count: number }[];
  objectTables: ObjectTableSummary[];
  mapCrossCheck: MapAssetCrossCheck | null;
  shopCrossCheck: ShopAssetCrossCheck | null;
  mapBinaryChecks: MapBinaryCheckResult[];
  allMapsSummary: AllMapsAuditSummary | null;
  /** Populated when `options.deep` is true. */
  deepAudit?: DeepAssetAuditResult;
  warnings: string[];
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
  if (raw.byteLength > MAX_PACK_INDEX_BYTES) {
    throw new RangeError(`Pack index exceeds ${MAX_PACK_INDEX_BYTES} B cap (${raw.byteLength} B)`);
  }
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

/**
 * Max entries in the fixed `CBomberAttr` table (`dword_8D181C`, stride 412 B; `CA.exe.c:522522, 522557`).
 * TW v34 ships 16 populated entries; anything beyond 32 is off-binary garbage. Enforced here so a
 * forged/corrupt table never yields more entries than the client array can hold.
 * (Documents the same invariant as `TW_V34_BOMBER_ATTR_COUNT` in `codec/clientLimits.ts`.)
 */
export const MAX_BOMBER_ATTR_ENTRIES = 32;

/** Parse decrypted `Attr/BomberAttr` binary table (CA.exe.c:522707..522778). */
export function parseBomberAttr(data: Uint8Array): BomberAttrEntry[] {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: BomberAttrEntry[] = [];
  let pos = 0;
  while (pos < data.length) {
    if (out.length >= MAX_BOMBER_ATTR_ENTRIES) {
      throw new Error(`BomberAttr exceeds fixed ${MAX_BOMBER_ATTR_ENTRIES}-entry CBomberAttr table`);
    }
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

/**
 * Parse a decrypted `Map/*` binary file header and spawn coordinates matching
 * `sub_52CD14` (CA.exe.c:266481..266540) and the bulk scanner (CA.exe.c:268335..268418).
 */
export function parseMapHeader(data: Uint8Array): ParsedMapHeader {
  if (data.length < 68) {
    throw new Error(`Map binary too short: ${data.length} B`);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const mapCrc0 = crc32(0, data);
  const w0 = dv.getUint32(0, true);
  const isModern = w0 >= 1000;
  const base = isModern ? 3 : 0; // dwords shifted when (ver, teamCount, perTeam) prefix is present
  const headerDwords = base + 16; // 19 for ver>=1000 (76 B), 16 for legacy (64 B)
  if (data.length < headerDwords * 4 + 4) {
    throw new Error(`Map header truncated: ${data.length} B (need >= ${headerDwords * 4 + 4} B)`);
  }

  const version = isModern ? w0 : 232;
  const teamCount = isModern ? dv.getUint32(4, true) : 8;
  const perTeam = isModern ? dv.getUint32(8, true) : 1;
  const width = dv.getUint32(base * 4, true);
  const height = dv.getUint32((base + 1) * 4, true);
  const spawnCount = dv.getUint32((base + 2) * 4, true);

  if (width === 0 || width > 256 || height === 0 || height > 256) {
    throw new Error(`Invalid map dimensions ${width}x${height}`);
  }
  if (spawnCount > 64) {
    throw new Error(`Invalid map spawn count ${spawnCount}`);
  }

  const extraTimerMs = dv.getUint32((base + 7) * 4, true);
  const hurryUpMs = dv.getUint32((base + 8) * 4, true);
  const suddenDeathMs = dv.getUint32((base + 9) * 4, true);
  const flags = [
    dv.getUint32((base + 10) * 4, true),
    dv.getUint32((base + 11) * 4, true),
    dv.getUint32((base + 12) * 4, true),
    dv.getUint32((base + 13) * 4, true),
  ] as const;

  let pos = headerDwords * 4;
  if (pos + spawnCount * 8 + 4 > data.length) {
    throw new Error(`Map spawns truncated: need ${pos + spawnCount * 8 + 4} B, got ${data.length} B`);
  }
  const spawns: MapSpawnPoint[] = [];
  for (let i = 0; i < spawnCount; i++) {
    spawns.push({
      x: dv.getUint32(pos, true),
      y: dv.getUint32(pos + 4, true),
    });
    pos += 8;
  }
  const extraCount = dv.getUint32(pos, true);
  const maxTeamSlots = teamCount * perTeam;
  return {
    version,
    teamCount,
    perTeam,
    maxTeamSlots,
    width,
    height,
    spawnCount,
    effectiveMaxPlayers: Math.min(maxTeamSlots, spawnCount),
    mapCrc0,
    extraTimerMs,
    hurryUpMs,
    suddenDeathMs,
    flags,
    spawns,
    extraCount,
  };
}

/**
 * Parse a decrypted `ObjectTable/{ObjectTable,CharTEObjectTable,EmoTEObjectTable}` header index:
 * `u32 count`, followed by `count * (u32 nameLen, cp950 name, i32 offset [-1 = directory])`.
 */
export function parseObjectTableIndex(data: Uint8Array): ObjectTableIndex {
  if (data.length < 4) {
    throw new Error(`ObjectTable too short: ${data.length} B`);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = dv.getUint32(0, true);
  if (count > Math.floor((data.length - 4) / 9)) {
    throw new Error(`ObjectTable entry count ${count} exceeds buffer capacity (${data.length} B)`);
  }
  let pos = 4;
  let directoryCount = 0;
  let leafCount = 0;
  const entries: ObjectTableEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (pos + 4 > data.length) {
      throw new Error(`ObjectTable truncated reading name length at entry ${i}`);
    }
    const nameLen = dv.getUint32(pos, true);
    pos += 4;
    if (nameLen === 0 || nameLen >= 256 || pos + nameLen + 4 > data.length) {
      throw new Error(`Invalid ObjectTable name length ${nameLen} at entry ${i}`);
    }
    const name = decodeCp950(data.subarray(pos, pos + nameLen));
    pos += nameLen;
    const offset = dv.getInt32(pos, true);
    pos += 4;
    if (offset === -1) {
      directoryCount++;
    } else if (offset >= 0 && offset < data.length) {
      leafCount++;
    } else {
      throw new Error(`Invalid ObjectTable offset ${offset} at entry ${i} (${name})`);
    }
    entries.push({ name, offset });
  }
  return {
    entryCount: entries.length,
    directoryCount,
    leafCount,
    tableEndOffset: pos,
    entries,
  };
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
    const tailRead = readSync(fd, tail, 0, tailLen, fileSize - tailLen);
    if (tailRead !== tailLen) {
      throw new Error(`Short read of ZIP tail in ${zipPath} (${tailRead}/${tailLen} B)`);
    }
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
    if (cdSize > MAX_ZIP_CENTRAL_DIRECTORY_BYTES) {
      throw new RangeError(
        `ZIP central directory exceeds ${MAX_ZIP_CENTRAL_DIRECTORY_BYTES} B cap (${cdSize} B) in ${zipPath}`,
      );
    }

    const cd = new Uint8Array(cdSize);
    const cdRead = readSync(fd, cd, 0, cdSize, cdOffset);
    if (cdRead !== cdSize) {
      throw new Error(`Short read of ZIP central directory in ${zipPath} (${cdRead}/${cdSize} B)`);
    }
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
      const entryEnd = pos + 46 + nameLen + extraLen + commentLen;
      if (entryEnd > cd.length) {
        throw new Error(`Truncated ZIP central directory entry in ${zipPath}`);
      }
      const name = decodeCp950(cd.subarray(pos + 46, pos + 46 + nameLen));
      pos = entryEnd;

      if (name.toLowerCase() === targetLower) {
        if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
          throw new Error(`Zip64 member ${name} is not supported`);
        }
        if (uncompressedSize > MAX_ASSET_FILE_BYTES) {
          throw new RangeError(
            `ZIP member ${name} uncompressed size exceeds ${MAX_ASSET_FILE_BYTES} B cap (${uncompressedSize} B) in ${zipPath}`,
          );
        }
        if (localHeaderOffset + 30 > fileSize) {
          throw new Error(`ZIP local header out of range for ${name} in ${zipPath}`);
        }
        const lh = new Uint8Array(30);
        const lhRead = readSync(fd, lh, 0, 30, localHeaderOffset);
        if (lhRead !== 30) {
          throw new Error(`Short read of ZIP local header for ${name} in ${zipPath}`);
        }
        const ldv = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
        if (ldv.getUint32(0, true) !== 0x04034b50) {
          throw new Error(`Invalid ZIP local header for ${name}`);
        }
        const lhNameLen = ldv.getUint16(26, true);
        const lhExtraLen = ldv.getUint16(28, true);
        const dataOffset = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        if (dataOffset + compressedSize > fileSize || (method === 0 && dataOffset + uncompressedSize > fileSize)) {
          throw new Error(`ZIP member ${name} data range exceeds file size in ${zipPath}`);
        }
        return {
          dataOffset,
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
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0) {
    throw new Error(`Invalid ZIP slice bounds [${offset}, len=${length}) for ${memberName}`);
  }
  if (length > MAX_ASSET_FILE_BYTES) {
    throw new RangeError(`ZIP slice length ${length} B exceeds ${MAX_ASSET_FILE_BYTES} B read cap for ${memberName}`);
  }
  if (length === 0) return new Uint8Array(0);
  const meta = locateZipMember(zipPath, memberName);
  const end = offset + length;
  if (end > meta.uncompressedSize) {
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
  if (meta.compressedSize === 0) {
    throw new Error(`ZIP member ${memberName} has empty deflate stream (expected ${meta.uncompressedSize} B)`);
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
      src.unpipe(inf);
      src.destroy();
      inf.destroy();
      reject(err);
    };

    inf.on("data", (chunk: Buffer) => {
      if (settled) return;
      const chunkStart = streamPos;
      const chunkEnd = chunkStart + chunk.length;
      if (chunkEnd > meta.uncompressedSize) {
        finishErr(
          new Error(
            `ZIP member ${memberName} deflate stream exceeds declared uncompressedSize (${chunkEnd} > ${meta.uncompressedSize})`,
          ),
        );
        return;
      }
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
 * Stream multiple arbitrary byte ranges `[offset, offset + length)` out of a ZIP member in a
 * single forward decompression pass (stops immediately once the highest slice ends).
 * Returned array preserves the caller's input order.
 */
export async function readZipMemberSlices(
  zipPath: string,
  memberName: string,
  slices: readonly { offset: number; length: number }[],
): Promise<Uint8Array[]> {
  if (slices.length === 0) return [];
  const meta = locateZipMember(zipPath, memberName);
  const results: Uint8Array[] = slices.map((s) => {
    if (
      !Number.isInteger(s.offset) ||
      !Number.isInteger(s.length) ||
      s.offset < 0 ||
      s.length < 0 ||
      s.length > MAX_ASSET_FILE_BYTES ||
      s.offset + s.length > meta.uncompressedSize
    ) {
      throw new Error(
        `ZIP slice [${s.offset}, ${s.offset + s.length}) out of range for ${memberName} (${meta.uncompressedSize} B)`,
      );
    }
    return new Uint8Array(s.length);
  });

  const active = slices
    .map((s, idx) => ({ idx, start: s.offset, end: s.offset + s.length, written: 0 }))
    .filter((t) => t.end > t.start)
    .sort((a, b) => a.start - b.start);

  const totalSliceBytes = active.reduce((sum, t) => sum + (t.end - t.start), 0);
  if (totalSliceBytes > MAX_ASSET_FILE_BYTES) {
    throw new RangeError(
      `ZIP slices total ${totalSliceBytes} B (> ${MAX_ASSET_FILE_BYTES} B read cap) for ${memberName}`,
    );
  }

  if (active.length === 0) return results;

  if (meta.method === 0) {
    const fd = openSync(zipPath, "r");
    try {
      for (const t of active) {
        const len = t.end - t.start;
        const n = readSync(fd, results[t.idx]!, 0, len, meta.dataOffset + t.start);
        if (n !== len) throw new Error(`Short read from stored ZIP member ${memberName}`);
      }
      return results;
    } finally {
      closeSync(fd);
    }
  }

  if (meta.method !== 8) {
    throw new Error(`Unsupported ZIP compression method ${meta.method} for ${memberName}`);
  }
  if (meta.compressedSize === 0) {
    throw new Error(`ZIP member ${memberName} has empty deflate stream (expected ${meta.uncompressedSize} B)`);
  }

  let maxEnd = 0;
  for (const t of active) {
    if (t.end > maxEnd) maxEnd = t.end;
  }
  return new Promise<Uint8Array[]>((resolve, reject) => {
    let streamPos = 0;
    let firstPending = 0;
    let completed = 0;
    let settled = false;

    const src = createReadStream(zipPath, {
      start: meta.dataOffset,
      end: meta.dataOffset + meta.compressedSize - 1,
      highWaterMark: 64 * 1024,
    });
    const inf = createInflateRaw();

    const finishOk = (): void => {
      if (settled) return;
      settled = true;
      src.unpipe(inf);
      src.destroy();
      inf.destroy();
      resolve(results);
    };

    const finishErr = (err: Error): void => {
      if (settled) return;
      settled = true;
      src.unpipe(inf);
      src.destroy();
      inf.destroy();
      reject(err);
    };

    inf.on("data", (chunk: Buffer) => {
      if (settled) return;
      const chunkStart = streamPos;
      const chunkEnd = chunkStart + chunk.length;
      if (chunkEnd > meta.uncompressedSize) {
        finishErr(
          new Error(
            `ZIP member ${memberName} deflate stream exceeds declared uncompressedSize (${chunkEnd} > ${meta.uncompressedSize})`,
          ),
        );
        return;
      }
      streamPos = chunkEnd;

      for (let i = firstPending; i < active.length; i++) {
        const t = active[i]!;
        if (t.start >= chunkEnd) break;
        if (t.written >= t.end - t.start) {
          if (i === firstPending) firstPending++;
          continue;
        }
        if (chunkEnd > t.start && chunkStart < t.end) {
          const copyStart = Math.max(0, t.start - chunkStart);
          const copyEnd = Math.min(chunk.length, t.end - chunkStart);
          const dstOff = Math.max(0, chunkStart - t.start);
          results[t.idx]!.set(chunk.subarray(copyStart, copyEnd), dstOff);
          t.written += copyEnd - copyStart;
          if (t.written >= t.end - t.start) {
            completed++;
            if (i === firstPending) firstPending++;
          }
        }
      }

      if (completed >= active.length) {
        finishOk();
      } else if (streamPos >= maxEnd) {
        finishErr(new Error(`Incomplete slice copy for ${memberName} (${completed}/${active.length} slices)`));
      }
    });

    inf.on("end", () => {
      if (!settled) {
        if (completed >= active.length) finishOk();
        else finishErr(new Error(`Unexpected EOF reading ${memberName} (${completed}/${active.length} slices)`));
      }
    });
    inf.on("error", (err) => finishErr(err));
    src.on("error", (err) => finishErr(err));
    src.pipe(inf);
  });
}

/**
 * Batch-read raw (still encrypted if `entry.key !== 0`) payloads for multiple pack entries in
 * either one file descriptor (`.idd`) or a single forward decompression pass (`.idd.zip`).
 */
export async function readPackEntriesRaw(
  assetsDir: string,
  packName: string,
  entries: readonly PackIndexEntry[],
): Promise<Uint8Array[]> {
  if (entries.length === 0) return [];
  const totalEntryBytes = entries.reduce((sum, entry) => {
    if (
      !Number.isSafeInteger(entry.offset) ||
      !Number.isSafeInteger(entry.size) ||
      entry.offset < 0 ||
      entry.size < 0 ||
      !Number.isSafeInteger(sum + entry.size)
    ) {
      throw new Error(`Pack entry ${entry.name} in ${packName} exceeds safe integer bounds`);
    }
    return sum + entry.size;
  }, 0);
  if (totalEntryBytes > MAX_ASSET_FILE_BYTES) {
    throw new RangeError(
      `Pack ${packName} entries total ${totalEntryBytes} B (> ${MAX_ASSET_FILE_BYTES} B read cap)`,
    );
  }
  const iddPath = join(assetsDir, `${packName}.idd`);
  if (existsSync(iddPath)) {
    const fileSize = statSync(iddPath).size;
    if (fileSize > MAX_ASSET_FILE_BYTES) {
      throw new RangeError(`${iddPath} exceeds ${MAX_ASSET_FILE_BYTES} B .idd read cap (${fileSize} B)`);
    }
    const fd = openSync(iddPath, "r");
    try {
      return entries.map((entry) => {
        if (
          !Number.isInteger(entry.offset) ||
          !Number.isInteger(entry.size) ||
          entry.offset < 0 ||
          entry.size < 0 ||
          entry.offset + entry.size > fileSize
        ) {
          throw new Error(
            `Pack entry ${entry.name} [${entry.offset}+${entry.size}] exceeds ${iddPath} (${fileSize} B)`,
          );
        }
        const out = new Uint8Array(entry.size);
        if (entry.size > 0) {
          const n = readSync(fd, out, 0, entry.size, entry.offset);
          if (n !== entry.size) throw new Error(`Short read for ${entry.name} from ${iddPath}`);
        }
        return out;
      });
    } finally {
      closeSync(fd);
    }
  }

  const zipPath = join(assetsDir, `${packName}.idd.zip`);
  if (existsSync(zipPath)) {
    return readZipMemberSlices(
      zipPath,
      `${packName}.idd`,
      entries.map((e) => ({ offset: e.offset, length: e.size })),
    );
  }
  throw new Error(`Neither ${packName}.idd nor ${packName}.idd.zip exists in ${assetsDir}`);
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
    if (size > MAX_ASSET_FILE_BYTES) {
      throw new RangeError(`${iddPath} exceeds ${MAX_ASSET_FILE_BYTES} B .idd read cap (${size} B)`);
    }
    if (
      !Number.isInteger(entry.offset) ||
      !Number.isInteger(entry.size) ||
      entry.offset < 0 ||
      entry.size < 0 ||
      entry.offset + entry.size > size
    ) {
      throw new Error(`Pack entry ${entry.name} [${entry.offset}+${entry.size}] exceeds ${iddPath} (${size} B)`);
    }
    const out = new Uint8Array(entry.size);
    if (entry.size === 0) return out;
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
 * Advisory cross-check of shop item `resourceName` asset keys against parsed pack `.idx` indices.
 * Recognizes exact matches (`Fx:Icon/Slot000`) and `Item/` / `Icon/` prefixed matches (`Shield` -> `Fx:Item/Shield`).
 */
export function crossCheckShopItemsAgainstPacks(
  items: readonly ShopAssetCheckTarget[],
  packIndices: Partial<Record<KnownPackName, PackIndex>>,
): ShopAssetCrossCheck {
  const ordered: [KnownPackName, PackIndex][] = [];
  for (const name of ["Fx", "CharTE", "EmoTE"] as const) {
    const idx = packIndices[name];
    if (idx) ordered.push([name, idx]);
  }
  let exactMatches = 0;
  const prefixedMatches: ShopAssetCrossCheck["prefixedMatches"] = [];
  const missingResources: ShopAssetCrossCheck["missingResources"] = [];

  for (const it of items) {
    const res = (it.resourceName ?? "").trim();
    if (!res) continue;
    const low = res.toLowerCase();
    let foundExact = false;
    for (const [, idx] of ordered) {
      if (idx.byLowerName.has(low)) {
        foundExact = true;
        break;
      }
    }
    if (foundExact) {
      exactMatches++;
      continue;
    }
    let foundPrefixed: string | null = null;
    for (const prefix of ["item/", "icon/"]) {
      const candidate = `${prefix}${low}`;
      for (const [packName, idx] of ordered) {
        const hit = idx.byLowerName.get(candidate);
        if (hit) {
          foundPrefixed = `${packName}:${hit.name}`;
          break;
        }
      }
      if (foundPrefixed) break;
    }
    if (foundPrefixed) {
      prefixedMatches.push({ itemId: it.itemId, name: it.name, resourceName: res, matched: foundPrefixed });
    } else {
      missingResources.push({ itemId: it.itemId, name: it.name, resourceName: res });
    }
  }

  return {
    checked: exactMatches + prefixedMatches.length + missingResources.length,
    exactMatches,
    prefixedMatches,
    missingResources,
  };
}

/**
 * Inspect TW v34 client pack archives in `assetsDir` (read-only), verify encrypted attribute and
 * object-table CRC-32 checksums, decode `Attr/{BomberAttr,ItemAttr,MapGroup}`, and cross-check
 * merged server maps against `Fx.idx`.
 */
export async function inspectClientAssets(
  assetsDir: string,
  maps: readonly MapAssetCheckTarget[] = [],
  options: InspectClientAssetsOptions = {},
): Promise<ClientAssetReport> {
  const packSpecs: readonly { pack: KnownPackName; key: number }[] = [
    { pack: "Fx", key: PACK_KEY_FX },
    { pack: "CharTE", key: PACK_KEY_TE },
    { pack: "EmoTE", key: PACK_KEY_TE },
  ];

  const packs: PackSummary[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const objectTables: ObjectTableSummary[] = [];
  const mapBinaryChecks: MapBinaryCheckResult[] = [];
  const loadedIndices: Partial<Record<KnownPackName, PackIndex>> = {};
  let allMapsSummary: AllMapsAuditSummary | null = null;
  let fxMapCount = 0;
  let fxThemeCount = 0;
  let bomberCount: number | null = null;
  let shipCount: number | null = null;
  let dropItemCount: number | null = null;
  let mapGroups: { name: string; count: number }[] = [];
  let mapCrossCheck: MapAssetCrossCheck | null = null;
  let shopCrossCheck: ShopAssetCrossCheck | null = null;

  if (!assetsDir.trim()) {
    errors.push("assetsDir is empty (pass an explicit path or set BNB_ASSETS_DIR)");
    return {
      assetsDir,
      ok: false,
      packs,
      fxMapCount,
      fxThemeCount,
      bomberCount,
      shipCount,
      dropItemCount,
      mapGroups,
      objectTables,
      mapCrossCheck,
      shopCrossCheck,
      mapBinaryChecks,
      allMapsSummary,
      warnings,
      errors,
    };
  }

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
      index = parsePackIndex(new Uint8Array(readFileCappedSync(idxPath, MAX_PACK_INDEX_BYTES, `${spec.pack}.idx`)), spec.key);
      loadedIndices[spec.pack] = index;
    } catch (err) {
      errors.push(`${spec.pack}.idx: ${errorMessage(err)}`);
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
        // Combine Attr/* + optional Map/* entries into ONE streaming pass when reading from Fx.idd.zip!
        const attrNames = ["Attr/BomberAttr", "Attr/ItemAttr", "Attr/MapGroup"] as const;
        const foundAttrs = attrNames
          .map((n) => index.byLowerName.get(n.toLowerCase()))
          .filter((e): e is PackIndexEntry => e !== undefined);

        const configuredMapPairs =
          options.verifyMaps || options.verifyAllMaps
            ? maps
                .map((m) => ({
                  map: m,
                  entry: index.byLowerName.get(`map/${m.fileName}`.toLowerCase()),
                }))
                .filter((p): p is { map: MapAssetCheckTarget; entry: PackIndexEntry } => p.entry !== undefined)
            : [];

        const allMapEntries = options.verifyAllMaps
          ? index.entries.filter((e) => e.name.toLowerCase().startsWith("map/"))
          : [];

        // Deduplicate entries by lowercase name so a single streaming pass handles everything.
        const uniqueEntries: PackIndexEntry[] = [];
        const rawIdxByLower = new Map<string, number>();
        const enqueue = (entry: PackIndexEntry): void => {
          const low = entry.name.toLowerCase();
          if (!rawIdxByLower.has(low)) {
            rawIdxByLower.set(low, uniqueEntries.length);
            uniqueEntries.push(entry);
          }
        };
        for (const e of foundAttrs) enqueue(e);
        for (const p of configuredMapPairs) enqueue(p.entry);
        for (const e of allMapEntries) enqueue(e);

        let rawPayloads: Uint8Array[] | null = null;
        if (uniqueEntries.length > 0) {
          try {
            rawPayloads = await readPackEntriesRaw(assetsDir, "Fx", uniqueEntries);
          } catch (err) {
            errors.push(`Fx data (${dataSource}): ${errorMessage(err)}`);
          }
        } else {
          rawPayloads = [];
        }

        if (rawPayloads !== null) {
        for (const entry of foundAttrs) {
          try {
            const rawIdx = rawIdxByLower.get(entry.name.toLowerCase());
            const raw = rawIdx !== undefined ? rawPayloads[rawIdx] : undefined;
            if (!raw) {
              errors.push(`Fx/${entry.name}: missing prefetched payload slice`);
              continue;
            }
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
            errors.push(`Fx/${entry.name}: ${errorMessage(err)}`);
          }
        }

        const decodedMapCache = new Map<
          string,
          { crc: PackCrcCheck; header: ParsedMapHeader | null; error?: string }
        >();
        const decodeMapEntry = (entry: PackIndexEntry) => {
          const low = entry.name.toLowerCase();
          const cached = decodedMapCache.get(low);
          if (cached) return cached;
          const rawIdx = rawIdxByLower.get(low);
          const raw = rawIdx !== undefined ? rawPayloads[rawIdx] : undefined;
          if (!raw) {
            const miss = {
              crc: { ok: false, expected: entry.crc, actual: 0, skipped: false },
              header: null,
              error: "missing prefetched payload slice",
            };
            decodedMapCache.set(low, miss);
            return miss;
          }
          const dec = decryptPackEntry(raw, entry.key);
          const crc = verifyPackEntryCrc(dec, entry);
          let header: ParsedMapHeader | null = null;
          let error: string | undefined;
          if (!crc.ok) {
            error = `CRC mismatch (expected 0x${crc.expected.toString(16)}, got 0x${crc.actual.toString(16)})`;
          } else {
            try {
              header = parseMapHeader(dec);
            } catch (err) {
              error = errorMessage(err);
            }
          }
          const rec = { crc, header, error };
          decodedMapCache.set(low, rec);
          return rec;
        };

        for (const { map, entry } of configuredMapPairs) {
          const rec = decodeMapEntry(entry);
          mapBinaryChecks.push({
            id: map.id,
            name: map.name,
            entryName: entry.name,
            size: entry.size,
            crcOk: rec.crc.ok,
            expectedCrc: rec.crc.expected,
            actualCrc: rec.crc.actual,
            configuredMaxPlayers: map.maxPlayers ?? null,
            header: rec.header,
            ...(rec.error ? { error: rec.error } : {}),
          });
          if (rec.error) {
            errors.push(`Map #${map.id} (${entry.name}): ${rec.error}`);
          } else if (rec.header && map.maxPlayers !== undefined) {
            if (map.maxPlayers > rec.header.spawnCount) {
              warnings.push(
                `Map #${map.id} (${map.name} / ${entry.name}): configured maxPlayers=${map.maxPlayers} exceeds binary spawnCount=${rec.header.spawnCount} (teams=${rec.header.teamCount}x${rec.header.perTeam})`,
              );
            } else if (map.maxPlayers > rec.header.maxTeamSlots) {
              warnings.push(
                `Map #${map.id} (${map.name} / ${entry.name}): configured maxPlayers=${map.maxPlayers} exceeds binary maxTeamSlots=${rec.header.maxTeamSlots} (${rec.header.teamCount}x${rec.header.perTeam})`,
              );
            }
          }
        }

        if (options.verifyAllMaps) {
          let crcOkCount = 0;
          let crcFailed = 0;
          let parseFailed = 0;
          let minSpawns = Number.POSITIVE_INFINITY;
          let maxSpawns = 0;
          const versions: Record<string, number> = {};
          const dimensions: Record<string, number> = {};
          for (const entry of allMapEntries) {
            const rec = decodeMapEntry(entry);
            if (!rec.crc.ok) {
              crcFailed++;
              errors.push(`Fx/${entry.name}: ${rec.error}`);
            } else {
              crcOkCount++;
              if (!rec.header) {
                parseFailed++;
                errors.push(`Fx/${entry.name}: ${rec.error}`);
              } else {
                const vk = String(rec.header.version);
                versions[vk] = (versions[vk] ?? 0) + 1;
                const dk = `${rec.header.width}x${rec.header.height}`;
                dimensions[dk] = (dimensions[dk] ?? 0) + 1;
                if (rec.header.spawnCount < minSpawns) minSpawns = rec.header.spawnCount;
                if (rec.header.spawnCount > maxSpawns) maxSpawns = rec.header.spawnCount;
              }
            }
          }
          allMapsSummary = {
            total: allMapEntries.length,
            crcOk: crcOkCount,
            crcFailed,
            parseFailed,
            versions,
            dimensions,
            minSpawns: Number.isFinite(minSpawns) ? minSpawns : 0,
            maxSpawns,
          };
        }
        }
      }
    } else if (dataSource === "idd") {
      // Unpacked CharTE.idd / EmoTE.idd: O(1) slice read of the encrypted ObjectTable entry (~200-480 KB).
      const tableName = `ObjectTable/${spec.pack}ObjectTable`;
      const entry = index.byLowerName.get(tableName.toLowerCase());
      if (entry) {
        try {
          const { data, crc } = await readAndVerifyPackEntry(assetsDir, spec.pack, entry);
          verifiedEntries.push({
            name: entry.name,
            size: entry.size,
            crcOk: crc.ok,
            expected: crc.expected,
            actual: crc.actual,
          });
          if (!crc.ok) {
            errors.push(`${spec.pack}/${entry.name}: CRC mismatch (expected 0x${crc.expected.toString(16)}, got 0x${crc.actual.toString(16)})`);
          } else {
            const ot = parseObjectTableIndex(data);
            objectTables.push({
              pack: spec.pack,
              name: entry.name,
              entryCount: ot.entryCount,
              directoryCount: ot.directoryCount,
              leafCount: ot.leafCount,
            });
          }
        } catch (err) {
          errors.push(`${spec.pack}/${entry.name}: ${errorMessage(err)}`);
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

  if (options.shopItems && options.shopItems.length > 0 && Object.keys(loadedIndices).length > 0) {
    shopCrossCheck = crossCheckShopItemsAgainstPacks(options.shopItems, loadedIndices);
    for (const pm of shopCrossCheck.prefixedMatches) {
      warnings.push(
        `Shop item #${pm.itemId} (${pm.name}): resourceName "${pm.resourceName}" not found literally in .idx (closest: ${pm.matched})`,
      );
    }
    for (const mr of shopCrossCheck.missingResources) {
      warnings.push(
        `Shop item #${mr.itemId} (${mr.name}): resourceName "${mr.resourceName}" not found in Fx/CharTE/EmoTE.idx`,
      );
    }
  }

  let deepAudit: DeepAssetAuditResult | undefined;
  if (options.deep && Object.keys(loadedIndices).length > 0) {
    // Lazy-import the heavy sub-format parsers only when a deep audit is actually requested
    // (keeps the archive↔subformats module graph acyclic; static imports are one-directional).
    const { runDeepAssetAudit } = await import("./packSubformats.ts");
    deepAudit = await runDeepAssetAudit(assetsDir, loadedIndices, errors);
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
    objectTables,
    mapCrossCheck,
    shopCrossCheck,
    mapBinaryChecks,
    allMapsSummary,
    ...(deepAudit ? { deepAudit } : {}),
    warnings,
    errors,
  };
}
