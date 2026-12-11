/**
 * Pure-TypeScript sub-format parsers for TW v34 client pack archives (`Fx`, `CharTE`, `EmoTE`)
 * and companion `Cx*.fft` bitmap font files.
 *
 * Verified directly against `CA.exe.c` and all 12,351 entries across `Fx`, `CharTE`, and `EmoTE`:
 * - `Map/*` full binary body (`570/570` exact-to-EOF): `sub_52CD14` (`CA.exe.c:266481..266759`),
 *   `sub_60967B` (`CA.exe.c:460940`, random drops), patrol paths + NPC tail (`26` Bula + `2` Event2004),
 *   and embedded CP949 `<mapscript>` XML (`213` maps).
 * - `TileInfo/TileInfoList` (`1,589` `<Tile>` x 52-byte struct): `sub_64E00E` (`CA.exe.c:523780`),
 *   `sub_52649A`/`sub_5264B6`/`sub_5264D5`/`sub_526512`/`sub_52652F`/`sub_52654B` (`CA.exe.c:259699..259812`),
 *   `sub_5298E8` (`CA.exe.c:263645`).
 * - `ObjectTable/*` leaf animation state machines (`4,239/4,239` exact across `Fx`, `CharTE`, `EmoTE`).
 * - `ClientData/ClientString` (`4,920` CP950 `<Elem>` entries, `u32` byte-length prefix).
 * - `XML/init` (`u32` byte-length prefix + `<init>` XML).
 * - `Etc/FxLang` (`ISTF` v1 UTF-16LE localization table, `53,836 B` exact-to-EOF, `579` keys).
 * - `StageCredit/Credit` & `Help/Help` (CP949 plain text), `NoticeImg/Contract` (CP950 plain text).
 * - `PACK0001` nested archive (`CharTE/IDDX/*`, `12/12` exact-to-EOF, `CA.exe.c:543810`).
 * - `CxUni*.fft` / `CxDefault.fft` bitmap font headers.
 */
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { decodeCp950 } from "../codec/cp950.ts";
import { decodeSsdFile, MAX_SSD_FILE_BYTES } from "../codec/smartStream.ts";
import {
  type KnownPackName,
  PACK_KEY_FX,
  PACK_KEY_TE,
  type ObjectTableIndex,
  type PackIndex,
  type PackIndexEntry,
  type ParsedMapHeader,
  decryptPackEntry,
  parseBomberAttr,
  parseItemAttr,
  parseMapGroup,
  parseMapHeader,
  parseObjectTableIndex,
  parsePackIndex,
  readAndVerifyPackEntry,
  readPackEntriesRaw,
  verifyPackEntryCrc,
} from "./packArchive.ts";
import {
  type DecodedAlignedSpriteFrames,
  type DecodedRgbaImage,
  MAX_SCALED_PIXELS,
  compositeLayeredSpriteV2AlignedFrames,
  decodeSpriteV2AlignedFrames,
  decodeSpriteV2Atlas,
  decompressMinimap,
  looksLikeSpriteV2,
  parseOggVorbisHeader,
  parseSpriteV2,
  resolveBnbPlayerColor,
  validateSpriteV2AtlasRle,
} from "./spritePng.ts";
import { readFileCappedSync, MAX_ASSET_FILE_BYTES, MAX_FONT_FILE_BYTES, MAX_PACK_INDEX_BYTES } from "../util/file.ts";

/**
 * Exact TW v34 `CA.exe` fixed logic & ObjectTable animation tick interval in milliseconds
 * (`CA.exe.c:187886..187909`: `v3 < 0x1E`, `dword_9218D8 += 30 * v2` -> `30 ms` / `33.33 Hz`).
 */
export const BNB_ANIM_TICK_MS = 30;

/** Canonical ObjectTable index entry path inside each official TW v34 pack archive. */
export const DEFAULT_OBJECT_TABLE_BY_PACK: Readonly<Record<KnownPackName, string>> = {
  Fx: "ObjectTable/ObjectTable",
  CharTE: "ObjectTable/CharTEObjectTable",
  EmoTE: "ObjectTable/EmoTEObjectTable",
};

const MAX_PACK0001_UNCOMP_BYTES = 32 * 1024 * 1024;

let eucKrDecoder: TextDecoder | null | undefined;
function decodeCp949(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  if (eucKrDecoder === undefined) {
    try {
      eucKrDecoder = new TextDecoder("euc-kr", { fatal: false });
    } catch {
      eucKrDecoder = null;
    }
  }
  if (eucKrDecoder) {
    return eucKrDecoder.decode(bytes);
  }
  return new TextDecoder("latin1", { fatal: false }).decode(bytes);
}

function decodeUtf16Le(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  return new TextDecoder("utf-16le", { fatal: false }).decode(bytes);
}

function decodeAsciiTrimNull(bytes: Uint8Array): string {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return decodeCp950(bytes.subarray(0, end));
}

function stripXmlLengthPrefix(raw: Uint8Array, label: string): Uint8Array {
  if (raw.length < 4) {
    throw new Error(`${label} too short (${raw.length} B < 4 B length prefix)`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const byteLen = dv.getUint32(0, true);
  if (4 + byteLen > raw.length) {
    throw new Error(`${label} length prefix (${byteLen} B) exceeds buffer (${raw.length - 4} B)`);
  }
  return raw.subarray(4, 4 + byteLen);
}

function unescapeXmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

// ---------------------------------------------------------------------------
// 1. TileInfo/TileInfoList (52-byte hex struct per tile)
// ---------------------------------------------------------------------------

export type TileInfoKind = 0 | 1 | 2 | 3;

export interface TileInfoEntry {
  /** ObjectTable path (e.g. `"Tile00_Box/BoxGray"`). */
  name: string;
  /** `dword[0]`: `0` = ground, `1` = static obstacle, `2` = destructible box, `3` = passable/bush. */
  kind: TileInfoKind | number;
  /** Width in grid tiles (`sub_52652F`: `dword[1]` when `kind < 2`, else `1`). */
  widthTiles: number;
  /** Height in grid tiles (`sub_52654B`: `dword[2]` when `kind < 2`, else `1`). */
  heightTiles: number;
  /** True when `kind === 2` and `dword[2] !== 0` (`CGOTileMovableBox`, pushable box). */
  isMovable: boolean;
  /** True when `kind === 2` (`CGOTileFixedBox` or `CGOTileMovableBox`). */
  isDestructible: boolean;
  /** True when tile blocks movement (`sub_52649A`: `kind === 1 || kind === 2 || (kind === 0 && dword[6] !== 0)`). */
  isBlocked: boolean;
  /** True when `kind === 0` and `byte[40] !== 0` (`CGOTileLap`, Kart finish/lap line). */
  isLapTile: boolean;
  /** True when `kind === 0` and `i16[21] >= 10000` (`sub_526512`, special ground/conveyor/hazard). */
  isSpecialGround: boolean;
  /** `sub_5264B6`: `dword[3]` for `kind === 1`, `dword[6]` for `kind === 3`, `0` for `0/2`. */
  subFlag: number;
  /** Directional edge flags `byte[20..23]` for `kind === 1` (`sub_5264D5`). */
  edgeFlags: readonly [number, number, number, number];
  /** `dword[5]` (`+20`) raw signed int32 (`-1` marks default ground candidate when `kind === 0`). */
  groundParam: number;
  /** Raw 104-character lowercase hex string encoding the 52-byte (`0x34`) struct. */
  rawHex: string;
}

/** Parse a single 52-byte (`0x34`) `TileInfo` binary record (`sub_64E00E`, `CA.exe.c:523780`). */
export function decodeTileInfoStruct(name: string, bytes: Uint8Array, rawHex?: string): TileInfoEntry {
  if (bytes.length !== 52) {
    throw new Error(`TileInfo struct for "${name}" must be 52 bytes (got ${bytes.length})`);
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = dv.getInt32(0, true);
  const d1 = dv.getInt32(4, true);
  const d2 = dv.getInt32(8, true);
  const d3 = dv.getInt32(12, true);
  const d5 = dv.getInt32(20, true);
  const d6 = dv.getInt32(24, true);
  const lapByte = bytes[40]!;
  const specialI16 = dv.getInt16(42, true);

  const widthTiles = kind === 0 || kind === 1 ? Math.max(1, d1) : 1;
  const heightTiles = kind === 0 || kind === 1 ? Math.max(1, d2) : 1;
  const isDestructible = kind === 2;
  const isMovable = kind === 2 && d2 !== 0;
  const isBlocked = kind === 1 || kind === 2 || (kind === 0 && d6 !== 0);
  const isLapTile = kind === 0 && lapByte !== 0;
  const isSpecialGround = kind === 0 && specialI16 >= 10_000;
  const subFlag = kind === 1 ? d3 : kind === 3 ? d6 : kind === 0 || kind === 2 ? 0 : 1;
  const edgeFlags: [number, number, number, number] =
    kind === 1 ? [bytes[20]!, bytes[21]!, bytes[22]!, bytes[23]!] : [0, 0, 0, 0];

  const hex =
    rawHex ??
    Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

  return {
    name,
    kind,
    widthTiles,
    heightTiles,
    isMovable,
    isDestructible,
    isBlocked,
    isLapTile,
    isSpecialGround,
    subFlag,
    edgeFlags,
    groundParam: d5,
    rawHex: hex,
  };
}

/** Parse `Fx:TileInfo/TileInfoList` (`u32 xmlByteLen` + XML `<Tile Name="..." Data="104 hex" />`). */
export function parseTileInfoList(raw: Uint8Array): TileInfoEntry[] {
  const xmlBytes = stripXmlLengthPrefix(raw, "TileInfoList");
  const xml = decodeCp950(xmlBytes);
  const out: TileInfoEntry[] = [];
  const re = /<Tile\s+Name="([^"]+)"\s+Data="([0-9a-fA-F]+)"\s*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const name = m[1]!;
    const hex = m[2]!;
    if (hex.length !== 104) {
      throw new Error(`TileInfo "${name}" hex length ${hex.length} != 104`);
    }
    const bytes = new Uint8Array(52);
    for (let i = 0; i < 52; i++) {
      bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    out.push(decodeTileInfoStruct(name, bytes, hex.toLowerCase()));
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Full Map/* binary body + <mapscript> summary + destructible tile grid
// ---------------------------------------------------------------------------

export interface MapExtraRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface MapDropOverride {
  name: string;
  weight: number;
}

export interface MapFixedItem {
  name: string;
  x: number;
  y: number;
  prob: number;
}

export interface MapPatrolPath {
  points: { x: number; y: number }[];
}

export interface MapNpcSpawn {
  name: string;
  x: number;
  y: number;
  param0: number;
  param1: number;
  pathIndex: number;
}

export interface MapScriptSummary {
  /** Top-level script block tag names inside `<mapscript>` (e.g. `StageClearScript`, `SquareScript`). */
  blockTypes: string[];
  /** Trigger name counts (`<trigger name="...">` or trigger attributes). */
  triggerCount: number;
  /** Action tag counts (`say`, `setState`, `pattern`, `wait`, `playAnim`, ...). */
  actionCount: number;
}

export interface ParsedMapBinary {
  header: ParsedMapHeader;
  /** Mode field `hdr[13]` (`0`=std, `1`=Kart, `2`=Bula, `3`=Event, `4`=Rabbit). */
  mode: number;
  extraRects: MapExtraRect[];
  /** Row-major (`y * width + x`) `ObjectTable` ground indices (`-1` = none/default). */
  groundIdx: Int32Array;
  /** Row-major (`y * width + x`) `ObjectTable` block/obstacle indices (`-1` = empty). */
  blockIdx: Int32Array;
  /** Random drop table overrides (`sub_60967B`, `CA.exe.c:460940`). */
  dropOverrides: MapDropOverride[];
  /** Map-wide drop rate percentage (`100` std, `60`/`70` Bula). */
  dropRatePct: number;
  /** Fixed coordinate item spawns `(name, x, y, prob)`. */
  fixedItems: MapFixedItem[];
  /** Mode patrol paths (`26` Bula + `2` Event2004 maps). */
  paths: MapPatrolPath[];
  /** Mode NPC/soul spawns (`26` Bula + `2` Event2004 maps). */
  npcs: MapNpcSpawn[];
  /** Embedded CP949 `<mapscript>` XML byte length (`0` when absent). */
  scriptByteLength: number;
  /** Raw bytes of embedded `<mapscript>` XML (slice of input buffer). */
  scriptRaw: Uint8Array;
  /** Decoded CP949 `<mapscript>` text (`""` when absent). */
  scriptText: string;
  /** Unique resolved ground `ObjectTable` names (when `objectTableNames` passed). */
  uniqueGroundNames?: string[];
  /** Unique resolved block `ObjectTable` names (when `objectTableNames` passed). */
  uniqueBlockNames?: string[];
  /** Total bytes consumed (always equals `plain.length`). */
  bytesConsumed: number;
}

/**
 * Summarize an embedded CP949 `<mapscript>` XML document (`213/570` TW v34 maps).
 */
export function summarizeMapScript(scriptText: string): MapScriptSummary {
  if (!scriptText.trim()) {
    return { blockTypes: [], triggerCount: 0, actionCount: 0 };
  }
  const blockSet = new Set<string>();
  const blockRe = /<([A-Za-z][A-Za-z0-9_]*Script)\b/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(scriptText)) !== null) {
    blockSet.add(m[1]!);
  }
  const triggerMatches = scriptText.match(/<(?:trigger|Trigger|event|Event)\b/g);
  const actionMatches = scriptText.match(
    /<(?:say|setState|pattern|wait|playAnim|move|attack|turn|createObj|removeObj|setPos|camera|sound|bgm|effect|warp|timer|flag)\b/gi,
  );
  return {
    blockTypes: [...blockSet].sort(),
    triggerCount: triggerMatches ? triggerMatches.length : 0,
    actionCount: actionMatches ? actionMatches.length : 0,
  };
}

/**
 * Parse a complete decrypted `Map/*` binary file (`570/570` exact-to-EOF in TW v34 `Fx.idd`).
 * Verified against `CA.exe` `sub_52CD14` (`CA.exe.c:266481`) and `sub_60967B` (`CA.exe.c:460940`).
 */
export function parseMapBinary(
  plain: Uint8Array,
  objectTableNames?: readonly string[],
): ParsedMapBinary {
  const header = parseMapHeader(plain);
  const dv = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const isModern = dv.getUint32(0, true) >= 1000;
  const headerBytes = (isModern ? 19 : 16) * 4;
  const mode = isModern ? dv.getUint32(13 * 4, true) : dv.getUint32(10 * 4, true);
  let pos = headerBytes + header.spawnCount * 8;

  if (pos + 4 > plain.length) {
    throw new Error(`Map extraRect count truncated at offset ${pos}`);
  }
  const extraCount = dv.getUint32(pos, true);
  pos += 4;
  if (extraCount > 1024 || pos + extraCount * 16 > plain.length) {
    throw new Error(`Map extraRects invalid/truncated (count=${extraCount} at ${pos})`);
  }
  const extraRects: MapExtraRect[] = [];
  for (let i = 0; i < extraCount; i++) {
    extraRects.push({
      x0: dv.getInt32(pos, true),
      y0: dv.getInt32(pos + 4, true),
      x1: dv.getInt32(pos + 8, true),
      y1: dv.getInt32(pos + 12, true),
    });
    pos += 16;
  }

  const cellCount = header.width * header.height;
  if (pos + cellCount * 8 > plain.length) {
    throw new Error(
      `Map tile grid truncated (${cellCount} cells need ${cellCount * 8} B at ${pos}, len=${plain.length})`,
    );
  }
  const groundIdx = new Int32Array(cellCount);
  const blockIdx = new Int32Array(cellCount);
  for (let i = 0; i < cellCount; i++) {
    groundIdx[i] = dv.getInt32(pos, true);
    blockIdx[i] = dv.getInt32(pos + 4, true);
    pos += 8;
  }

  // Random drop overrides (sub_60967B)
  if (pos + 4 > plain.length) {
    throw new Error(`Map dropOverrides count truncated at offset ${pos}`);
  }
  const dropCount = dv.getUint32(pos, true);
  pos += 4;
  if (dropCount > 4096) {
    throw new Error(`Map dropOverrides count unreasonable: ${dropCount}`);
  }
  const dropOverrides: MapDropOverride[] = [];
  for (let i = 0; i < dropCount; i++) {
    if (pos + 4 > plain.length) throw new Error(`Map drop #${i} nameLen truncated`);
    const sl = dv.getUint32(pos, true);
    pos += 4;
    if (sl > 256 || pos + sl + 4 > plain.length) {
      throw new Error(`Map drop #${i} invalid length ${sl}`);
    }
    const name = decodeAsciiTrimNull(plain.subarray(pos, pos + sl));
    pos += sl;
    const weight = dv.getUint32(pos, true);
    pos += 4;
    dropOverrides.push({ name, weight });
  }

  // Drop rate percentage + fixed item records (u32 len, cstr, u8 x, u8 y, u8 prob)
  if (pos + 8 > plain.length) {
    throw new Error(`Map dropRatePct/fixedCount truncated at offset ${pos}`);
  }
  const dropRatePct = dv.getUint32(pos, true);
  const fixedCount = dv.getUint32(pos + 4, true);
  pos += 8;
  if (fixedCount > 4096) {
    throw new Error(`Map fixedCount unreasonable: ${fixedCount}`);
  }
  const fixedItems: MapFixedItem[] = [];
  for (let i = 0; i < fixedCount; i++) {
    if (pos + 4 > plain.length) throw new Error(`Map fixedItem #${i} nameLen truncated`);
    const sl = dv.getUint32(pos, true);
    pos += 4;
    if (sl > 256 || pos + sl + 3 > plain.length) {
      throw new Error(`Map fixedItem #${i} invalid length ${sl}`);
    }
    const name = decodeAsciiTrimNull(plain.subarray(pos, pos + sl));
    pos += sl;
    const x = plain[pos]!;
    const y = plain[pos + 1]!;
    const prob = plain[pos + 2]!;
    pos += 3;
    fixedItems.push({ name, x, y, prob });
  }

  // Patrol paths + mode NPC spawns (Bula & Event2004 non-empty; 0,0 in other modes)
  if (pos + 4 > plain.length) {
    throw new Error(`Map pathCount truncated at offset ${pos}`);
  }
  const pathCount = dv.getUint32(pos, true);
  pos += 4;
  if (pathCount > 1024) {
    throw new Error(`Map pathCount unreasonable: ${pathCount}`);
  }
  const paths: MapPatrolPath[] = [];
  for (let i = 0; i < pathCount; i++) {
    if (pos + 4 > plain.length) throw new Error(`Map path #${i} pointCount truncated`);
    const ptCount = dv.getUint32(pos, true);
    pos += 4;
    if (ptCount > 4096 || pos + ptCount * 8 > plain.length) {
      throw new Error(`Map path #${i} points truncated (ptCount=${ptCount})`);
    }
    const points: { x: number; y: number }[] = [];
    for (let j = 0; j < ptCount; j++) {
      points.push({
        x: dv.getUint32(pos, true),
        y: dv.getUint32(pos + 4, true),
      });
      pos += 8;
    }
    paths.push({ points });
  }

  if (pos + 4 > plain.length) {
    throw new Error(`Map npcCount truncated at offset ${pos}`);
  }
  const npcCount = dv.getUint32(pos, true);
  pos += 4;
  if (npcCount > 1024) {
    throw new Error(`Map npcCount unreasonable: ${npcCount}`);
  }
  const npcs: MapNpcSpawn[] = [];
  for (let i = 0; i < npcCount; i++) {
    if (pos + 4 > plain.length) throw new Error(`Map npc #${i} nameLen truncated`);
    const sl = dv.getUint32(pos, true);
    pos += 4;
    if (sl > 256 || pos + sl + 14 > plain.length) {
      throw new Error(`Map npc #${i} invalid length ${sl}`);
    }
    const name = decodeAsciiTrimNull(plain.subarray(pos, pos + sl));
    pos += sl;
    const x = plain[pos]!;
    const y = plain[pos + 1]!;
    const param0 = dv.getUint32(pos + 2, true);
    const param1 = dv.getUint32(pos + 6, true);
    const pathIndex = dv.getUint32(pos + 10, true);
    pos += 14;
    npcs.push({ name, x, y, param0, param1, pathIndex });
  }

  // Embedded CP949 <mapscript> XML
  if (pos + 4 > plain.length) {
    throw new Error(`Map scriptLen truncated at offset ${pos}`);
  }
  const scriptByteLength = dv.getUint32(pos, true);
  pos += 4;
  if (pos + scriptByteLength !== plain.length) {
    throw new Error(
      `Map binary size mismatch after script (pos=${pos} + scriptLen=${scriptByteLength} != ${plain.length})`,
    );
  }
  const scriptRaw = plain.subarray(pos, pos + scriptByteLength);
  const scriptText = scriptByteLength > 0 ? decodeCp949(scriptRaw) : "";
  pos += scriptByteLength;

  const result: ParsedMapBinary = {
    header,
    mode,
    extraRects,
    groundIdx,
    blockIdx,
    dropOverrides,
    dropRatePct,
    fixedItems,
    paths,
    npcs,
    scriptByteLength,
    scriptRaw,
    scriptText,
    bytesConsumed: pos,
  };

  if (objectTableNames) {
    const gSet = new Set<string>();
    const bSet = new Set<string>();
    for (let i = 0; i < cellCount; i++) {
      const gi = groundIdx[i]!;
      if (gi >= 0 && gi < objectTableNames.length) gSet.add(objectTableNames[gi]!);
      const bi = blockIdx[i]!;
      if (bi >= 0 && bi < objectTableNames.length) bSet.add(objectTableNames[bi]!);
    }
    result.uniqueGroundNames = [...gSet].sort();
    result.uniqueBlockNames = [...bSet].sort();
  }

  return result;
}

/**
 * Hard cap on rendered map-bitmap pixels (defense-in-depth against corrupt/hostile map binaries:
 * `renderMapCollisionGridToRgba` & `compositeTexturedMapToRgba` historically trusted
 * `cols*tileSize + pad` blindly — a 256x256 map at tileSize 128 + pad could demand ~5 GB).
 * 8192x8192 px RGBA = 256 MiB; every stock TW v34 map is far below this.
 */
export const MAX_MAP_RENDER_PIXELS = 8192 * 8192;

/**
 * Hard cap on code units accepted by `renderFftTextToRgba` (defense-in-depth: the admin CLI limits
 * text to 512 chars, but the renderer itself had no bound and each unit can advance the pen up to
 * ~32 px). 2048 code units ≈ 64k px wide max — far above any legitimate render.
 */
export const MAX_FFT_TEXT_CODE_UNITS = 2048;

export interface MapDestructibleGrid {
  /** Map basename (lowercased, without `"Map/"` prefix). */
  fileNameLower: string;
  width: number;
  height: number;
  /** Row-major (`y * width + x`): `0` = not destructible, `1` = fixed box, `2` = movable box. */
  destructibleMask: Uint8Array;
  /** Row-major (`y * width + x`): `1` = indestructible static obstacle (`kind === 1`) or solid ground. */
  staticMask: Uint8Array;
  /** Row-major (`y * width + x`): `1` = passable/hideable bush tile (`kind === 3`). */
  passableMask?: Uint8Array;
  fixedBoxCount: number;
  movableBoxCount: number;
  totalDestructible: number;
  /** Number of `kind === 1` static obstacle anchor placements (`blockIdx`). */
  staticCount: number;
  /** Total expanded solid cells in `staticMask` (includes multi-tile footprints & blocked ground). */
  staticCellCount?: number;
  passableCount: number;
}

/**
 * Derive a server-authoritative tile / destructible-box collision grid from a parsed `Map/*` binary,
 * the `Fx` `ObjectTable` name list, and `TileInfo/TileInfoList` (matching `CA.exe` `sub_52CD14`
 * multi-tile footprint expansion upward `y - h + 1 .. y` and rightward `x .. x + w - 1`).
 */
export function buildMapDestructibleGrid(
  fileName: string,
  map: ParsedMapBinary,
  objectTableNames: readonly string[],
  tileInfoByLowerName: ReadonlyMap<string, TileInfoEntry>,
): MapDestructibleGrid {
  const { width, height } = map.header;
  const destructibleMask = new Uint8Array(width * height);
  const staticMask = new Uint8Array(width * height);
  const passableMask = new Uint8Array(width * height);
  let fixedBoxCount = 0;
  let movableBoxCount = 0;
  let staticCount = 0;
  let passableCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = y * width + x;
      const gi = map.groundIdx[cell]!;
      if (gi >= 0 && gi < objectTableNames.length) {
        const gInfo = tileInfoByLowerName.get(objectTableNames[gi]!.toLowerCase());
        if (gInfo && gInfo.kind === 0 && gInfo.isBlocked) {
          staticMask[cell] = 1;
        }
      }
      const bi = map.blockIdx[cell]!;
      if (bi < 0 || bi >= objectTableNames.length) continue;
      const bName = objectTableNames[bi]!;
      const bInfo = tileInfoByLowerName.get(bName.toLowerCase());
      if (!bInfo) continue;

      if (bInfo.kind === 2) {
        if (bInfo.isMovable) {
          destructibleMask[cell] = 2;
          movableBoxCount++;
        } else {
          destructibleMask[cell] = 1;
          fixedBoxCount++;
        }
      } else if (bInfo.kind === 1) {
        staticCount++;
        // Match sub_52CD14 footprint (CA.exe.c:266810): rows (y - h + 1)..y, cols x..(x + w - 1)
        const y0 = Math.max(0, y - bInfo.heightTiles + 1);
        const x1 = Math.min(width - 1, x + bInfo.widthTiles - 1);
        for (let ry = y0; ry <= y; ry++) {
          for (let rx = x; rx <= x1; rx++) {
            staticMask[ry * width + rx] = 1;
          }
        }
      } else if (bInfo.kind === 3) {
        passableMask[cell] = 1;
        passableCount++;
      }
    }
  }

  let staticCellCount = 0;
  for (let i = 0; i < staticMask.length; i++) {
    if (staticMask[i] !== 0) staticCellCount++;
  }

  return {
    fileNameLower: fileName.replace(/^Map\//i, "").trim().toLowerCase(),
    width,
    height,
    destructibleMask,
    staticMask,
    passableMask,
    fixedBoxCount,
    movableBoxCount,
    totalDestructible: fixedBoxCount + movableBoxCount,
    staticCount,
    staticCellCount,
    passableCount,
  };
}

/**
 * Render an authoritative color-coded diagnostic collision map PNG (RGBA8888):
 * - Open ground: pale sage checkerboard
 * - Static obstacle (`kind=1` / blocked ground): slate blue-gray
 * - Fixed destructible box (`kind=2, movable=0`): terracotta orange
 * - Movable destructible box (`kind=2, movable=1`): warm gold with cross border
 * - Passable bush (`kind=3`): emerald green
 * - Player spawn points: bright royal blue circles/squares with white core
 * - Patrol path waypoints (`Bula`/`Event2004`): magenta markers
 * - Mode NPC spawns: bright cyan diamonds/squares
 * - Fixed item placements: small yellow corner pip
 */
export function renderMapCollisionGridToRgba(
  map: ParsedMapBinary,
  grid: MapDestructibleGrid,
  cellSize = 16,
): DecodedRgbaImage {
  if (!Number.isInteger(cellSize) || cellSize < 4 || cellSize > 64) {
    throw new Error(`Invalid map render cellSize: ${cellSize} (expected 4..64)`);
  }
  const imgW = grid.width * cellSize;
  const imgH = grid.height * cellSize;
  if (imgW * imgH > MAX_MAP_RENDER_PIXELS) {
    throw new RangeError(`Map render exceeds pixel budget: ${imgW}x${imgH} (max ${MAX_MAP_RENDER_PIXELS} px)`);
  }
  const rgba = new Uint8Array(imgW * imgH * 4);

  const fillRect = (
    x0: number,
    y0: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number,
    a = 255,
  ) => {
    const rx0 = Math.max(0, x0);
    const ry0 = Math.max(0, y0);
    const rx1 = Math.min(imgW, x0 + w);
    const ry1 = Math.min(imgH, y0 + h);
    for (let y = ry0; y < ry1; y++) {
      let p = (y * imgW + rx0) * 4;
      for (let x = rx0; x < rx1; x++) {
        rgba[p] = r;
        rgba[p + 1] = g;
        rgba[p + 2] = b;
        rgba[p + 3] = a;
        p += 4;
      }
    }
  };

  for (let ty = 0; ty < grid.height; ty++) {
    for (let tx = 0; tx < grid.width; tx++) {
      const cell = ty * grid.width + tx;
      const px = tx * cellSize;
      const py = ty * cellSize;
      const checker = ((tx + ty) & 1) === 0;
      if (grid.staticMask[cell] !== 0) {
        fillRect(px, py, cellSize, cellSize, 52, 62, 82);
        fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2, 74, 88, 114);
      } else if (grid.destructibleMask[cell] === 2) {
        // Movable box (gold crate with X/inset frame)
        fillRect(px, py, cellSize, cellSize, 138, 92, 18);
        fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2, 238, 188, 62);
        if (cellSize >= 8) {
          fillRect(px + 3, py + 3, cellSize - 6, cellSize - 6, 198, 142, 34);
          fillRect(px + 4, py + 4, cellSize - 8, cellSize - 8, 245, 206, 86);
        }
      } else if (grid.destructibleMask[cell] === 1) {
        // Fixed destructible box (orange brick)
        fillRect(px, py, cellSize, cellSize, 152, 54, 24);
        fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2, 228, 102, 46);
      } else if (grid.passableMask && grid.passableMask[cell] !== 0) {
        // Passable bush (emerald green)
        fillRect(px, py, cellSize, cellSize, 26, 108, 48);
        fillRect(px + 1, py + 1, cellSize - 2, cellSize - 2, 54, 168, 78);
      } else if (checker) {
        fillRect(px, py, cellSize, cellSize, 198, 218, 178);
      } else {
        fillRect(px, py, cellSize, cellSize, 186, 208, 166);
      }
    }
  }

  // Fixed item placements (yellow top-right pip)
  const pip = Math.max(2, Math.floor(cellSize / 4));
  for (const fi of map.fixedItems) {
    if (fi.x < grid.width && fi.y < grid.height) {
      fillRect(fi.x * cellSize + cellSize - pip - 1, fi.y * cellSize + 1, pip, pip, 255, 248, 82);
    }
  }

  // Patrol paths (magenta waypoint pip)
  const wp = Math.max(2, Math.floor(cellSize / 3));
  for (const path of map.paths) {
    for (const pt of path.points) {
      if (pt.x < grid.width && pt.y < grid.height) {
        const cx = pt.x * cellSize + Math.floor((cellSize - wp) / 2);
        const cy = pt.y * cellSize + Math.floor((cellSize - wp) / 2);
        fillRect(cx, cy, wp, wp, 218, 56, 212);
      }
    }
  }

  // Mode NPCs (bright cyan square with dark border)
  const ns = Math.max(4, Math.floor(cellSize * 0.55));
  for (const npc of map.npcs) {
    if (npc.x < grid.width && npc.y < grid.height) {
      const cx = npc.x * cellSize + Math.floor((cellSize - ns) / 2);
      const cy = npc.y * cellSize + Math.floor((cellSize - ns) / 2);
      fillRect(cx, cy, ns, ns, 0, 92, 118);
      fillRect(cx + 1, cy + 1, Math.max(1, ns - 2), Math.max(1, ns - 2), 48, 232, 255);
    }
  }

  // Player spawn points (royal blue marker with white core)
  const sp = Math.max(4, Math.floor(cellSize * 0.6));
  for (const s of map.header.spawns) {
    if (s.x < grid.width && s.y < grid.height) {
      const cx = s.x * cellSize + Math.floor((cellSize - sp) / 2);
      const cy = s.y * cellSize + Math.floor((cellSize - sp) / 2);
      fillRect(cx, cy, sp, sp, 22, 88, 232);
      if (sp >= 6) {
        fillRect(cx + 2, cy + 2, sp - 4, sp - 4, 255, 255, 255);
      }
    }
  }

  return { width: imgW, height: imgH, rgba };
}

export interface TexturedTileSprite {
  width: number;
  height: number;
  hotX: number;
  hotY: number;
  rgba: Uint8Array;
}

/**
 * Default tick step (`4` ticks = `120 ms/frame` at `30 ms/tick`) for multi-frame `Fx:Item` sprites
 * (e.g. 8-frame `CoinGold`/`CoinSilver`/`CoinBronze`/`CoinPocket*`, 12-frame `SuperMan`, 6-frame `ItemGoldFlag`).
 */
export const BNB_ITEM_ANIM_TICKS = 4;

/**
 * Normalize an `ItemAttr` / `Map` fixed-item or drop-override name identically to `CA.exe` `sub_6094C0`
 * (`CA.exe.c:460838..460890`): strip leading `"Item/Item"` (9 chars) or `"Item/"` (5 chars) case-insensitively.
 */
export function normalizeItemAttrKey(name: string): string {
  const norm = name.replace(/\\/g, "/").replace(/^\/+/, "");
  const low = norm.toLowerCase();
  if (low.startsWith("item/item")) return low.slice(9);
  if (low.startsWith("item/")) return low.slice(5);
  return low;
}

/** Build a case-insensitive `sub_6094C0`-compatible lookup map from `Fx:Attr/ItemAttr` records. */
export function buildItemAttrLookup(
  itemAttr: ReturnType<typeof parseItemAttr>,
): Map<string, ReturnType<typeof parseItemAttr>["items"][number]> {
  const map = new Map<string, ReturnType<typeof parseItemAttr>["items"][number]>();
  for (const item of itemAttr.items) {
    const exact = item.spritePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    const stripped = normalizeItemAttrKey(item.spritePath);
    if (exact && !map.has(exact)) map.set(exact, item);
    if (stripped && !map.has(stripped)) map.set(stripped, item);
  }
  return map;
}

export interface TexturedMapRenderOptions {
  /** Pixel pitch per tile (CA.exe standard is `40`). Default `40`. */
  tileSize?: number;
  /** Automatically add canvas margins so overhanging roofs/trees/multi-tile buildings aren't clipped. Default `true`. */
  autoPad?: boolean;
  /** Overlay crisp blue/white spawn markers on player spawn tiles. Default `false`. */
  drawSpawns?: boolean;
  /** Overlay `map.fixedItems` sprites resolved via `Attr/ItemAttr` (`CA.exe` `sub_6094C0`). Default `false`. */
  drawItems?: boolean;
  /** Pre-decoded fixed-item sprites keyed by `normalizeItemAttrKey(item.name)` (populated by asset loaders). */
  fixedItemSprites?: ReadonlyMap<string, TexturedTileSprite>;
  /** Opacity (`0..1`, default `0.78`) used for X-ray fixed items hidden inside destructible/static blocks. */
  fixedItemBoxAlpha?: number;
  /** Maximum automatic margin in pixels on each edge when `autoPad` is enabled (`0..1024`, default `256`). */
  maxAutoPad?: number;
  /** Optional explicit uniform margin override (used by animated map compositing so every frame shares one exact canvas). */
  fixedPad?: { left: number; top: number; right: number; bottom: number };
}

export interface AnimatedMapFrame {
  tick: number;
  delayTicks: number;
  delayMs: number;
  rgba: Uint8Array;
}

export interface AnimatedMapRenderOptions extends Omit<TexturedMapRenderOptions, "fixedPad" | "fixedItemSprites"> {
  /** Milliseconds per `ObjectTable` `delayTicks` tick (`BNB_ANIM_TICK_MS = 30`). */
  tickMs?: number;
  /** Maximum distinct timeline frames to render (`1..120`, default `24`). */
  maxFrames?: number;
  /** Ticks per animated fixed-item sprite frame (`1..60`, default `BNB_ITEM_ANIM_TICKS = 4`). */
  itemAnimTicks?: number;
  /** LCM timeline cycle cap in ticks (`1..65535`, default `4096`). */
  maxCycleTicks?: number;
}

export interface AnimatedMapRenderResult {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  padLeft: number;
  padTop: number;
  padRight: number;
  padBottom: number;
  spritesLoaded: number;
  fixedItemsDrawn: number;
  animatedTileCount: number;
  animatedItemCount: number;
  tickMs: number;
  cycleTicks: number;
  truncated: boolean;
  missingSprites: string[];
  frames: AnimatedMapFrame[];
}

export interface TexturedMapRenderResult extends DecodedRgbaImage {
  tileWidth: number;
  tileHeight: number;
  padLeft: number;
  padTop: number;
  padRight: number;
  padBottom: number;
  spritesLoaded: number;
  fixedItemsDrawn: number;
  missingSprites: string[];
}

/**
 * Pure 2.5D painter's-algorithm compositor for a parsed `Map/*` binary using decoded tile sprites.
 * Anchors each sprite at `(tx * tileSize - hotX, ty * tileSize + (tileSize - 1) - hotY)` matching
 * `CA.exe` bottom-left tile alignment (`hotY=39` for `40x40` ground, `hotY=56` for `40x57` houses, etc.).
 */
export function compositeTexturedMapToRgba(
  map: ParsedMapBinary,
  tilesByObjIdx: ReadonlyMap<number, TexturedTileSprite>,
  options: TexturedMapRenderOptions = {},
): TexturedMapRenderResult {
  const tileSize = options.tileSize ?? 40;
  if (!Number.isInteger(tileSize) || tileSize < 8 || tileSize > 128) {
    throw new Error(`Invalid textured map tileSize: ${tileSize} (expected 8..128)`);
  }
  const autoPad = options.autoPad !== false;
  const cols = map.header.width;
  const rows = map.header.height;
  const boardW = cols * tileSize;
  const boardH = rows * tileSize;

  let minX = 0;
  let minY = 0;
  let maxX = boardW;
  let maxY = boardH;

  if (autoPad) {
    const expandBounds = (layer: Int32Array) => {
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const objIdx = layer[y * cols + x] ?? -1;
          if (objIdx < 0) continue;
          const sp = tilesByObjIdx.get(objIdx);
          if (!sp || sp.width <= 0 || sp.height <= 0) continue;
          const dx = x * tileSize - sp.hotX;
          const dy = y * tileSize + (tileSize - 1) - sp.hotY;
          if (dx < minX) minX = dx;
          if (dy < minY) minY = dy;
          if (dx + sp.width > maxX) maxX = dx + sp.width;
          if (dy + sp.height > maxY) maxY = dy + sp.height;
        }
      }
    };
    expandBounds(map.groundIdx);
    expandBounds(map.blockIdx);
    if (options.drawItems && options.fixedItemSprites && map.fixedItems.length > 0) {
      for (const fi of map.fixedItems) {
        if (fi.x < 0 || fi.y < 0 || fi.x >= cols || fi.y >= rows) continue;
        const sp = options.fixedItemSprites.get(normalizeItemAttrKey(fi.name));
        if (!sp || sp.width <= 0 || sp.height <= 0) continue;
        const dx = fi.x * tileSize - sp.hotX;
        const dy = fi.y * tileSize + (tileSize - 1) - sp.hotY;
        if (dx < minX) minX = dx;
        if (dy < minY) minY = dy;
        if (dx + sp.width > maxX) maxX = dx + sp.width;
        if (dy + sp.height > maxY) maxY = dy + sp.height;
      }
    }
  }

  const maxAutoPad = Math.max(0, Math.min(1024, Math.floor(options.maxAutoPad ?? 256)));
  const padLeft = options.fixedPad ? options.fixedPad.left : Math.min(maxAutoPad, Math.max(0, -minX));
  const padTop = options.fixedPad ? options.fixedPad.top : Math.min(maxAutoPad, Math.max(0, -minY));
  const padRight = options.fixedPad ? options.fixedPad.right : Math.min(maxAutoPad, Math.max(0, maxX - boardW));
  const padBottom = options.fixedPad ? options.fixedPad.bottom : Math.min(maxAutoPad, Math.max(0, maxY - boardH));
  const width = boardW + padLeft + padRight;
  const height = boardH + padTop + padBottom;
  if (width * height > MAX_MAP_RENDER_PIXELS) {
    throw new RangeError(`Textured map render exceeds pixel budget: ${width}x${height} (max ${MAX_MAP_RENDER_PIXELS} px)`);
  }
  const rgba = new Uint8Array(width * height * 4);

  const blitOver = (sp: TexturedTileSprite, dstX0: number, dstY0: number, alphaScale = 1) => {
    const sx0 = dstX0 < 0 ? -dstX0 : 0;
    const sy0 = dstY0 < 0 ? -dstY0 : 0;
    const sx1 = Math.min(sp.width, width - dstX0);
    const sy1 = Math.min(sp.height, height - dstY0);
    if (sx0 >= sx1 || sy0 >= sy1 || alphaScale <= 0) return;
    const fullOpacity = alphaScale >= 1;
    for (let sy = sy0; sy < sy1; sy++) {
      const sRow = sy * sp.width;
      const dRow = (dstY0 + sy) * width;
      for (let sx = sx0; sx < sx1; sx++) {
        const si = (sRow + sx) * 4;
        const rawA = sp.rgba[si + 3] ?? 0;
        if (rawA === 0) continue;
        const sa = fullOpacity ? rawA : Math.round(rawA * alphaScale);
        if (sa === 0) continue;
        const di = (dRow + dstX0 + sx) * 4;
        if (sa === 255) {
          rgba[di] = sp.rgba[si] ?? 0;
          rgba[di + 1] = sp.rgba[si + 1] ?? 0;
          rgba[di + 2] = sp.rgba[si + 2] ?? 0;
          rgba[di + 3] = 255;
        } else {
          const da = rgba[di + 3] ?? 0;
          const invA = 255 - sa;
          const outA = sa + Math.round((da * invA) / 255);
          if (outA > 0) {
            rgba[di] = Math.round(((sp.rgba[si] ?? 0) * sa + (rgba[di] ?? 0) * da * (invA / 255)) / outA);
            rgba[di + 1] = Math.round(((sp.rgba[si + 1] ?? 0) * sa + (rgba[di + 1] ?? 0) * da * (invA / 255)) / outA);
            rgba[di + 2] = Math.round(((sp.rgba[si + 2] ?? 0) * sa + (rgba[di + 2] ?? 0) * da * (invA / 255)) / outA);
            rgba[di + 3] = outA;
          }
        }
      }
    }
  };

  // Pass 1: ground layer
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const objIdx = map.groundIdx[y * cols + x] ?? -1;
      if (objIdx < 0) continue;
      const sp = tilesByObjIdx.get(objIdx);
      if (!sp) continue;
      blitOver(sp, padLeft + x * tileSize - sp.hotX, padTop + y * tileSize + (tileSize - 1) - sp.hotY);
    }
  }

  // Optional index of fixed items by tile cell for painter's-order open-floor rendering & X-ray hidden-box rendering
  const openItemsByCell = new Map<number, TexturedTileSprite[]>();
  const hiddenBoxItems: Array<{ x: number; y: number; sp: TexturedTileSprite }> = [];
  let fixedItemsDrawn = 0;
  if (options.drawItems && options.fixedItemSprites && map.fixedItems.length > 0) {
    for (const fi of map.fixedItems) {
      if (fi.x < 0 || fi.y < 0 || fi.x >= cols || fi.y >= rows) continue;
      const sp = options.fixedItemSprites.get(normalizeItemAttrKey(fi.name));
      if (!sp) continue;
      const cell = fi.y * cols + fi.x;
      const hasBlock = (map.blockIdx[cell] ?? -1) >= 0;
      if (hasBlock) {
        hiddenBoxItems.push({ x: fi.x, y: fi.y, sp });
      } else {
        const arr = openItemsByCell.get(cell);
        if (arr) arr.push(sp);
        else openItemsByCell.set(cell, [sp]);
      }
    }
  }

  // Pass 2: block / static / bush layer + open-floor fixed items in strict top-to-bottom 2.5D painter's order
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const cell = y * cols + x;
      const objIdx = map.blockIdx[cell] ?? -1;
      if (objIdx >= 0) {
        const sp = tilesByObjIdx.get(objIdx);
        if (sp) {
          blitOver(sp, padLeft + x * tileSize - sp.hotX, padTop + y * tileSize + (tileSize - 1) - sp.hotY);
        }
      } else if (openItemsByCell.size > 0) {
        const items = openItemsByCell.get(cell);
        if (items) {
          for (const sp of items) {
            blitOver(sp, padLeft + x * tileSize - sp.hotX, padTop + y * tileSize + (tileSize - 1) - sp.hotY, 1);
            fixedItemsDrawn++;
          }
        }
      }
    }
  }

  // Pass 2b: X-ray overlay for fixed items hidden inside destructible/static blocks
  if (hiddenBoxItems.length > 0) {
    const rawAlpha = options.fixedItemBoxAlpha ?? 0.78;
    const boxAlpha = Math.max(0.05, Math.min(1, Number.isFinite(rawAlpha) ? rawAlpha : 0.78));
    for (const hi of hiddenBoxItems) {
      blitOver(
        hi.sp,
        padLeft + hi.x * tileSize - hi.sp.hotX,
        padTop + hi.y * tileSize + (tileSize - 1) - hi.sp.hotY,
        boxAlpha,
      );
      // Small gold-bordered corner pip indicating item is hidden inside a block
      const px0 = padLeft + hi.x * tileSize + 2;
      const py0 = padTop + hi.y * tileSize + 2;
      for (let yy = Math.max(0, py0); yy < Math.min(height, py0 + 5); yy++) {
        for (let xx = Math.max(0, px0); xx < Math.min(width, px0 + 5); xx++) {
          const border = yy === py0 || yy === py0 + 4 || xx === px0 || xx === px0 + 4;
          const p = (yy * width + xx) * 4;
          rgba[p] = border ? 40 : 255;
          rgba[p + 1] = border ? 24 : 212;
          rgba[p + 2] = border ? 8 : 40;
          rgba[p + 3] = 255;
        }
      }
      fixedItemsDrawn++;
    }
  }

  // Optional player spawn overlay markers
  if (options.drawSpawns) {
    const marker = Math.max(6, Math.floor(tileSize * 0.35));
    const fillBox = (x0: number, y0: number, bw: number, bh: number, r: number, g: number, b: number) => {
      for (let yy = Math.max(0, y0); yy < Math.min(height, y0 + bh); yy++) {
        for (let xx = Math.max(0, x0); xx < Math.min(width, x0 + bw); xx++) {
          const p = (yy * width + xx) * 4;
          rgba[p] = r;
          rgba[p + 1] = g;
          rgba[p + 2] = b;
          rgba[p + 3] = 255;
        }
      }
    };
    for (const s of map.header.spawns) {
      if (s.x < 0 || s.y < 0 || s.x >= cols || s.y >= rows) continue;
      const cx = padLeft + s.x * tileSize + Math.floor((tileSize - marker) / 2);
      const cy = padTop + s.y * tileSize + Math.floor((tileSize - marker) / 2);
      fillBox(cx, cy, marker, marker, 22, 88, 232);
      if (marker >= 6) fillBox(cx + 2, cy + 2, marker - 4, marker - 4, 255, 255, 255);
    }
  }

  return {
    width,
    height,
    rgba,
    tileWidth: cols,
    tileHeight: rows,
    padLeft,
    padTop,
    padRight,
    padBottom,
    spritesLoaded: tilesByObjIdx.size,
    fixedItemsDrawn,
    missingSprites: [],
  };
}

/**
 * Render a real TW v34 `Fx:Map` binary into a full-color 2.5D textured RGBA8888 image by
 * resolving unique tile leaves through `ObjectTable/ObjectTable` and streaming only the needed
 * `Tile` Sprite v2 blobs directly from `Fx.idd` or `Fx.idd.zip` (never unpacking to disk).
 */
export async function renderMapTexturedFromAssets(
  assetsDir: string,
  mapEntryName: string,
  options: TexturedMapRenderOptions = {},
): Promise<TexturedMapRenderResult> {
  const fxIdx = parsePackIndex(new Uint8Array(readFileCappedSync(join(assetsDir, "Fx.idx"), MAX_PACK_INDEX_BYTES, "Fx.idx")), PACK_KEY_FX);
  const otEntry = fxIdx.byLowerName.get("objecttable/objecttable");
  if (!otEntry) {
    throw new Error("Fx.idx missing ObjectTable/ObjectTable");
  }
  const normMap = mapEntryName.replace(/\\/g, "/").replace(/^\/+/, "");
  const mapKey = normMap.toLowerCase().startsWith("map/") ? normMap.toLowerCase() : `map/${normMap.toLowerCase()}`;
  const mapEntry = fxIdx.byLowerName.get(mapKey);
  if (!mapEntry) {
    throw new Error(`Map entry not found in Fx.idx: ${JSON.stringify(mapEntryName)}`);
  }

  const itemAttrEntry = options.drawItems ? fxIdx.byLowerName.get("attr/itemattr") : undefined;
  const headerEntries = itemAttrEntry ? [otEntry, mapEntry, itemAttrEntry] : [otEntry, mapEntry];
  const headerRaws = await readPackEntriesRaw(assetsDir, "Fx", headerEntries);
  const otRaw = headerRaws[0];
  const mapRaw = headerRaws[1];
  const itemAttrRaw = itemAttrEntry ? headerRaws[2] : undefined;
  if (!otRaw || !mapRaw) {
    throw new Error(`Failed to stream ObjectTable or ${mapEntry.name} from Fx pack`);
  }
  const otPlain = decryptPackEntry(otRaw, otEntry.key);
  const otIdx = parseObjectTableIndex(otPlain);
  const otNames = otIdx.entries.map((e) => e.name);
  const map = parseMapBinary(decryptPackEntry(mapRaw, mapEntry.key), otNames);

  const uniqueObjIds = new Set<number>();
  for (let i = 0; i < map.groundIdx.length; i++) {
    const id = map.groundIdx[i] ?? -1;
    if (id >= 0) uniqueObjIds.add(id);
  }
  for (let i = 0; i < map.blockIdx.length; i++) {
    const id = map.blockIdx[i] ?? -1;
    if (id >= 0) uniqueObjIds.add(id);
  }

  const objRequests: Array<{ objIdx: number; spriteLower: string; frameIndex: number }> = [];
  const itemRequests: Array<{ key: string; spriteLower: string }> = [];
  const uniqueSpriteEntries = new Map<string, PackIndexEntry>();
  const missingSprites: string[] = [];

  if (options.drawItems && map.fixedItems.length > 0 && itemAttrEntry && itemAttrRaw) {
    const itemLookup = buildItemAttrLookup(parseItemAttr(decryptPackEntry(itemAttrRaw, itemAttrEntry.key)));
    const seenItemKeys = new Set<string>();
    for (const fi of map.fixedItems) {
      const key = normalizeItemAttrKey(fi.name);
      if (seenItemKeys.has(key)) continue;
      seenItemKeys.add(key);
      const exactLow = fi.name.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
      const attr = itemLookup.get(exactLow) ?? itemLookup.get(key);
      const candidate = (attr?.iconPath ?? fi.name).replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
      const se = fxIdx.byLowerName.get(candidate) ?? fxIdx.byLowerName.get(exactLow);
      if (!se) {
        missingSprites.push(`FixedItem:${fi.name} -> ${attr?.iconPath ?? fi.name}`);
        continue;
      }
      const spKey = se.name.toLowerCase();
      itemRequests.push({ key, spriteLower: spKey });
      if (!uniqueSpriteEntries.has(spKey)) uniqueSpriteEntries.set(spKey, se);
    }
  }

  for (const objIdx of uniqueObjIds) {
    const ent = otIdx.entries[objIdx];
    if (!ent || ent.offset < 0) continue;
    try {
      const leaf = parseObjectTableLeaf(otPlain, ent.name, ent.offset);
      const st = leaf.states.find((s) => s.name.toLowerCase() === "default") ?? leaf.states[0];
      if (!st || !st.spritePath) continue;
      const spriteLower = st.spritePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
      const se = fxIdx.byLowerName.get(spriteLower);
      if (!se) {
        missingSprites.push(`${ent.name} -> ${st.spritePath}`);
        continue;
      }
      const frameIndex = st.steps[0]?.frameIndex ?? 0;
      objRequests.push({ objIdx, spriteLower, frameIndex });
      if (!uniqueSpriteEntries.has(spriteLower)) {
        uniqueSpriteEntries.set(spriteLower, se);
      }
    } catch {
      missingSprites.push(ent.name);
    }
  }

  const spritePairs = [...uniqueSpriteEntries.entries()];
  const spriteKeys = spritePairs.map(([k]) => k);
  const spriteEntryList = spritePairs.map(([, se]) => se);
  const spriteRawBlobs =
    spriteEntryList.length > 0 ? await readPackEntriesRaw(assetsDir, "Fx", spriteEntryList) : [];

  const parsedSprites = new Map<
    string,
    { plain: Uint8Array; parsed: ReturnType<typeof parseSpriteV2>; atlasCache: Map<number, Uint8Array> }
  >();
  for (let i = 0; i < spriteKeys.length; i++) {
    const key = spriteKeys[i];
    const se = spriteEntryList[i];
    const blob = spriteRawBlobs[i];
    if (!key || !se || !blob) continue;
    const plain = decryptPackEntry(blob, se.key);
    if (!looksLikeSpriteV2(plain)) continue;
    parsedSprites.set(key, {
      plain,
      parsed: parseSpriteV2(plain),
      atlasCache: new Map(),
    });
  }

  const decodeStaticFrame = (spriteLower: string, frameIndex: number): TexturedTileSprite | null => {
    const holder = parsedSprites.get(spriteLower);
    if (!holder || holder.parsed.frameCount === 0) return null;
    const safeIdx = frameIndex >= 0 && frameIndex < holder.parsed.frameCount ? frameIndex : 0;
    const frame = holder.parsed.frames[safeIdx];
    if (!frame || frame.width <= 0 || frame.height <= 0) return null;
    const atlas = holder.parsed.atlases[frame.atlasIndex];
    if (!atlas) return null;
    // Defense-in-depth: reject crops that exceed the atlas before allocating `frame.width * frame.height * 4`
    // (frame bounds are unvalidated int32 diffs; `decodeSpriteV2Frame` applies the same check).
    if (frame.left < 0 || frame.top < 0 || frame.right > atlas.width || frame.bottom > atlas.height) {
      throw new RangeError(
        `FX frame #${safeIdx} crop [${frame.left},${frame.top}..${frame.right},${frame.bottom}] exceeds atlas ${atlas.width}x${atlas.height}`,
      );
    }
    let atlasRgba = holder.atlasCache.get(frame.atlasIndex);
    if (!atlasRgba) {
      atlasRgba = decodeSpriteV2Atlas(holder.plain, atlas);
      holder.atlasCache.set(frame.atlasIndex, atlasRgba);
    }
    const cropped = new Uint8Array(frame.width * frame.height * 4);
    for (let row = 0; row < frame.height; row++) {
      const ay = frame.top + row;
      if (ay < 0 || ay >= atlas.height) continue;
      const srcOff = (ay * atlas.width + frame.left) * 4;
      const copyCols = Math.min(frame.width, atlas.width - frame.left);
      if (copyCols <= 0 || frame.left < 0) continue;
      cropped.set(atlasRgba.subarray(srcOff, srcOff + copyCols * 4), row * frame.width * 4);
    }
    return {
      width: frame.width,
      height: frame.height,
      hotX: frame.hotX,
      hotY: frame.hotY,
      rgba: cropped,
    };
  };

  const tilesByObjIdx = new Map<number, TexturedTileSprite>();
  for (const req of objRequests) {
    const decoded = decodeStaticFrame(req.spriteLower, req.frameIndex);
    if (decoded) tilesByObjIdx.set(req.objIdx, decoded);
  }

  const fixedItemSprites = new Map<string, TexturedTileSprite>();
  for (const req of itemRequests) {
    const decoded = decodeStaticFrame(req.spriteLower, 0);
    if (decoded) fixedItemSprites.set(req.key, decoded);
  }

  const result = compositeTexturedMapToRgba(map, tilesByObjIdx, {
    ...options,
    fixedItemSprites: options.drawItems ? fixedItemSprites : options.fixedItemSprites,
  });
  result.missingSprites = missingSprites.sort();
  return result;
}

function gcdInt(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

function lcmCapped(a: number, b: number, cap: number): number {
  if (a >= cap || b >= cap) return cap;
  const prod = (a / gcdInt(a, b)) * b;
  return prod >= cap ? cap : Math.trunc(prod);
}

/**
 * Render an event-driven animated 2.5D textured `Fx:Map` sequence using each tile's authentic
 * `ObjectTable` default-state `steps` & `delayTicks` (`30 ms/tick`, `BNB_ANIM_TICK_MS`).
 * Computes a single union canvas across all frames of all animated tiles so APNG export never jitters.
 */
export async function renderMapAnimatedFromAssets(
  assetsDir: string,
  mapEntryName: string,
  options: AnimatedMapRenderOptions = {},
): Promise<AnimatedMapRenderResult> {
  const tileSize = options.tileSize ?? 40;
  if (!Number.isInteger(tileSize) || tileSize < 8 || tileSize > 128) {
    throw new Error(`Invalid textured map tileSize: ${tileSize} (expected 8..128)`);
  }
  const tickMs = options.tickMs ?? BNB_ANIM_TICK_MS;
  if (!Number.isInteger(tickMs) || tickMs < 1 || tickMs > 1000) {
    throw new Error(`Invalid tickMs: ${tickMs} (expected 1..1000)`);
  }
  const maxFrames = options.maxFrames ?? 24;
  if (!Number.isInteger(maxFrames) || maxFrames < 1 || maxFrames > 120) {
    throw new Error(`Invalid maxFrames: ${maxFrames} (expected 1..120)`);
  }
  const itemAnimTicks = options.itemAnimTicks ?? BNB_ITEM_ANIM_TICKS;
  if (!Number.isInteger(itemAnimTicks) || itemAnimTicks < 1 || itemAnimTicks > 60) {
    throw new Error(`Invalid itemAnimTicks: ${itemAnimTicks} (expected 1..60)`);
  }
  const maxCycleTicks = options.maxCycleTicks ?? 4096;
  if (!Number.isInteger(maxCycleTicks) || maxCycleTicks < 1 || maxCycleTicks > 65535) {
    throw new Error(`Invalid maxCycleTicks: ${maxCycleTicks} (expected 1..65535)`);
  }
  const maxAutoPad = Math.max(0, Math.min(1024, Math.floor(options.maxAutoPad ?? 256)));
  const fxIdx = parsePackIndex(new Uint8Array(readFileCappedSync(join(assetsDir, "Fx.idx"), MAX_PACK_INDEX_BYTES, "Fx.idx")), PACK_KEY_FX);
  const otEntry = fxIdx.byLowerName.get("objecttable/objecttable");
  if (!otEntry) throw new Error("Fx.idx missing ObjectTable/ObjectTable");
  const normMap = mapEntryName.replace(/\\/g, "/").replace(/^\/+/, "");
  const mapKey = normMap.toLowerCase().startsWith("map/") ? normMap.toLowerCase() : `map/${normMap.toLowerCase()}`;
  const mapEntry = fxIdx.byLowerName.get(mapKey);
  if (!mapEntry) throw new Error(`Map entry not found in Fx.idx: ${JSON.stringify(mapEntryName)}`);

  const itemAttrEntry = options.drawItems ? fxIdx.byLowerName.get("attr/itemattr") : undefined;
  const hdrEntries = itemAttrEntry ? [otEntry, mapEntry, itemAttrEntry] : [otEntry, mapEntry];
  const hdrRaws = await readPackEntriesRaw(assetsDir, "Fx", hdrEntries);
  const otRaw = hdrRaws[0];
  const mapRaw = hdrRaws[1];
  const itemAttrRaw = itemAttrEntry ? hdrRaws[2] : undefined;
  if (!otRaw || !mapRaw) throw new Error(`Failed to stream ObjectTable or ${mapEntry.name} from Fx pack`);
  const otPlain = decryptPackEntry(otRaw, otEntry.key);
  const otIdx = parseObjectTableIndex(otPlain);
  const otNames = otIdx.entries.map((e) => e.name);
  const map = parseMapBinary(decryptPackEntry(mapRaw, mapEntry.key), otNames);

  const uniqueObjIds = new Set<number>();
  for (let i = 0; i < map.groundIdx.length; i++) {
    const id = map.groundIdx[i] ?? -1;
    if (id >= 0) uniqueObjIds.add(id);
  }
  for (let i = 0; i < map.blockIdx.length; i++) {
    const id = map.blockIdx[i] ?? -1;
    if (id >= 0) uniqueObjIds.add(id);
  }

  interface TileTimeline {
    objIdx: number;
    spriteLower: string;
    steps: Array<{ startTick: number; endTick: number; frameIndex: number }>;
    periodTicks: number;
    animated: boolean;
  }
  const timelines: TileTimeline[] = [];
  const itemRequests: Array<{ key: string; spriteLower: string }> = [];
  const uniqueSpriteEntries = new Map<string, PackIndexEntry>();
  const missingSprites: string[] = [];

  if (options.drawItems && map.fixedItems.length > 0 && itemAttrEntry && itemAttrRaw) {
    const itemLookup = buildItemAttrLookup(parseItemAttr(decryptPackEntry(itemAttrRaw, itemAttrEntry.key)));
    const seenItemKeys = new Set<string>();
    for (const fi of map.fixedItems) {
      const key = normalizeItemAttrKey(fi.name);
      if (seenItemKeys.has(key)) continue;
      seenItemKeys.add(key);
      const exactLow = fi.name.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
      const attr = itemLookup.get(exactLow) ?? itemLookup.get(key);
      const candidate = (attr?.iconPath ?? fi.name).replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
      const se = fxIdx.byLowerName.get(candidate) ?? fxIdx.byLowerName.get(exactLow);
      if (!se) {
        missingSprites.push(`FixedItem:${fi.name} -> ${attr?.iconPath ?? fi.name}`);
        continue;
      }
      const spKey = se.name.toLowerCase();
      itemRequests.push({ key, spriteLower: spKey });
      if (!uniqueSpriteEntries.has(spKey)) uniqueSpriteEntries.set(spKey, se);
    }
  }

  for (const objIdx of uniqueObjIds) {
    const ent = otIdx.entries[objIdx];
    if (!ent || ent.offset < 0) continue;
    try {
      const leaf = parseObjectTableLeaf(otPlain, ent.name, ent.offset);
      const st =
        leaf.states.find((s) => s.name.toLowerCase() === "default") ??
        leaf.states.find((s) => s.name.toLowerCase().endsWith(" default")) ??
        leaf.states[0];
      if (!st || !st.spritePath) continue;
      const spriteLower = st.spritePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
      const se = fxIdx.byLowerName.get(spriteLower);
      if (!se) {
        missingSprites.push(`${ent.name} -> ${st.spritePath}`);
        continue;
      }
      if (!uniqueSpriteEntries.has(spriteLower)) uniqueSpriteEntries.set(spriteLower, se);
      const rawSteps = st.steps.length > 0 ? st.steps : [{ frameIndex: 0, delayTicks: 1 }];
      const steps: TileTimeline["steps"] = [];
      let cur = 0;
      for (const s of rawSteps) {
        const dur = s.delayTicks > 0 ? Math.min(s.delayTicks, 10_000) : 100;
        steps.push({ startTick: cur, endTick: cur + dur, frameIndex: s.frameIndex });
        cur += dur;
        if (s.delayTicks <= 0) break; // hold sentinel terminates cycle progression
      }
      const distinctFrames = new Set(steps.map((s) => s.frameIndex));
      const animated = steps.length > 1 && distinctFrames.size > 1;
      timelines.push({ objIdx, spriteLower, steps, periodTicks: Math.max(1, cur), animated });
    } catch {
      missingSprites.push(ent.name);
    }
  }

  const spritePairs = [...uniqueSpriteEntries.entries()];
  const spriteEntryList = spritePairs.map(([, se]) => se);
  const spriteRawBlobs =
    spriteEntryList.length > 0 ? await readPackEntriesRaw(assetsDir, "Fx", spriteEntryList) : [];

  const parsedSprites = new Map<
    string,
    {
      plain: Uint8Array;
      parsed: ReturnType<typeof parseSpriteV2>;
      atlasCache: Map<number, Uint8Array>;
      frameCache: Map<number, TexturedTileSprite>;
    }
  >();
  for (let i = 0; i < spritePairs.length; i++) {
    const pair = spritePairs[i];
    const blob = spriteRawBlobs[i];
    if (!pair || !blob) continue;
    const [key, se] = pair;
    const plain = decryptPackEntry(blob, se.key);
    if (!looksLikeSpriteV2(plain)) continue;
    parsedSprites.set(key, {
      plain,
      parsed: parseSpriteV2(plain),
      atlasCache: new Map(),
      frameCache: new Map(),
    });
  }

  const getTileFrame = (spriteLower: string, frameIdx: number): TexturedTileSprite | null => {
    const holder = parsedSprites.get(spriteLower);
    if (!holder || holder.parsed.frameCount === 0) return null;
    const safeIdx = frameIdx >= 0 && frameIdx < holder.parsed.frameCount ? frameIdx : 0;
    const cached = holder.frameCache.get(safeIdx);
    if (cached) return cached;
    const frame = holder.parsed.frames[safeIdx];
    if (!frame || frame.width <= 0 || frame.height <= 0) return null;
    const atlas = holder.parsed.atlases[frame.atlasIndex];
    if (!atlas) return null;
    // Defense-in-depth: reject crops that exceed the atlas before allocating `frame.width * frame.height * 4`
    // (frame bounds are unvalidated int32 diffs; `decodeSpriteV2Frame` applies the same check).
    if (frame.left < 0 || frame.top < 0 || frame.right > atlas.width || frame.bottom > atlas.height) {
      throw new RangeError(
        `FX frame #${safeIdx} crop [${frame.left},${frame.top}..${frame.right},${frame.bottom}] exceeds atlas ${atlas.width}x${atlas.height}`,
      );
    }
    let atlasRgba = holder.atlasCache.get(frame.atlasIndex);
    if (!atlasRgba) {
      atlasRgba = decodeSpriteV2Atlas(holder.plain, atlas);
      holder.atlasCache.set(frame.atlasIndex, atlasRgba);
    }
    const cropped = new Uint8Array(frame.width * frame.height * 4);
    for (let row = 0; row < frame.height; row++) {
      const ay = frame.top + row;
      if (ay < 0 || ay >= atlas.height) continue;
      const srcOff = (ay * atlas.width + frame.left) * 4;
      const copyCols = Math.min(frame.width, atlas.width - frame.left);
      if (copyCols <= 0 || frame.left < 0) continue;
      cropped.set(atlasRgba.subarray(srcOff, srcOff + copyCols * 4), row * frame.width * 4);
    }
    const out: TexturedTileSprite = {
      width: frame.width,
      height: frame.height,
      hotX: frame.hotX,
      hotY: frame.hotY,
      rgba: cropped,
    };
    holder.frameCache.set(safeIdx, out);
    return out;
  };

  // Pre-compute union padding across all referenced animation frames so every output frame has identical dimensions.
  const cols = map.header.width;
  const rows = map.header.height;
  const boardW = cols * tileSize;
  const boardH = rows * tileSize;
  let minX = 0;
  let minY = 0;
  let maxX = boardW;
  let maxY = boardH;
  const allFramesByObj = new Map<number, TexturedTileSprite[]>();
  for (const tl of timelines) {
    const seenIdx = new Set<number>();
    const list: TexturedTileSprite[] = [];
    for (const s of tl.steps) {
      if (seenIdx.has(s.frameIndex)) continue;
      seenIdx.add(s.frameIndex);
      const tf = getTileFrame(tl.spriteLower, s.frameIndex);
      if (tf) list.push(tf);
    }
    if (list.length > 0) allFramesByObj.set(tl.objIdx, list);
  }
  interface ItemTimeline {
    key: string;
    spriteLower: string;
    frameCount: number;
    periodTicks: number;
    animated: boolean;
  }
  const itemTimelines: ItemTimeline[] = [];
  const allFramesByItem = new Map<string, TexturedTileSprite[]>();
  for (const req of itemRequests) {
    const holder = parsedSprites.get(req.spriteLower);
    if (!holder || holder.parsed.frameCount === 0) continue;
    const list: TexturedTileSprite[] = [];
    for (let f = 0; f < holder.parsed.frameCount; f++) {
      const tf = getTileFrame(req.spriteLower, f);
      if (tf) list.push(tf);
    }
    if (list.length === 0) continue;
    allFramesByItem.set(req.key, list);
    const animated = list.length > 1;
    itemTimelines.push({
      key: req.key,
      spriteLower: req.spriteLower,
      frameCount: list.length,
      periodTicks: animated ? list.length * itemAnimTicks : 1,
      animated,
    });
  }

  if (options.autoPad !== false) {
    const expandAll = (layer: Int32Array) => {
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const objIdx = layer[y * cols + x] ?? -1;
          if (objIdx < 0) continue;
          const list = allFramesByObj.get(objIdx);
          if (!list) continue;
          for (const sp of list) {
            const dx = x * tileSize - sp.hotX;
            const dy = y * tileSize + (tileSize - 1) - sp.hotY;
            if (dx < minX) minX = dx;
            if (dy < minY) minY = dy;
            if (dx + sp.width > maxX) maxX = dx + sp.width;
            if (dy + sp.height > maxY) maxY = dy + sp.height;
          }
        }
      }
    };
    expandAll(map.groundIdx);
    expandAll(map.blockIdx);
    if (options.drawItems && allFramesByItem.size > 0) {
      for (const fi of map.fixedItems) {
        if (fi.x < 0 || fi.y < 0 || fi.x >= cols || fi.y >= rows) continue;
        const list = allFramesByItem.get(normalizeItemAttrKey(fi.name));
        if (!list) continue;
        for (const sp of list) {
          const dx = fi.x * tileSize - sp.hotX;
          const dy = fi.y * tileSize + (tileSize - 1) - sp.hotY;
          if (dx < minX) minX = dx;
          if (dy < minY) minY = dy;
          if (dx + sp.width > maxX) maxX = dx + sp.width;
          if (dy + sp.height > maxY) maxY = dy + sp.height;
        }
      }
    }
  }
  const fixedPad = {
    left: Math.min(maxAutoPad, Math.max(0, -minX)),
    top: Math.min(maxAutoPad, Math.max(0, -minY)),
    right: Math.min(maxAutoPad, Math.max(0, maxX - boardW)),
    bottom: Math.min(maxAutoPad, Math.max(0, maxY - boardH)),
  };

  const animatedTimelines = timelines.filter((t) => t.animated && (allFramesByObj.get(t.objIdx)?.length ?? 0) > 1);
  const animatedItemTimelines = itemTimelines.filter((it) => it.animated);
  let cycleTicks = 1;
  for (const tl of animatedTimelines) {
    cycleTicks = lcmCapped(cycleTicks, tl.periodTicks, maxCycleTicks);
  }
  for (const it of animatedItemTimelines) {
    cycleTicks = lcmCapped(cycleTicks, it.periodTicks, maxCycleTicks);
  }

  // Event-driven transition ticks in [0, cycleTicks) where at least one animated tile or item advances steps.
  const changeTicks = new Set<number>([0]);
  for (const tl of animatedTimelines) {
    for (let base = 0; base < cycleTicks; base += tl.periodTicks) {
      for (const s of tl.steps) {
        const t = base + s.startTick;
        if (t < cycleTicks) changeTicks.add(t);
      }
    }
  }
  if (animatedItemTimelines.length > 0) {
    for (let t = 0; t < cycleTicks; t += itemAnimTicks) {
      changeTicks.add(t);
    }
  }
  const sortedTicks = [...changeTicks].sort((a, b) => a - b);
  const truncated = sortedTicks.length > maxFrames;
  const usedTicks = truncated ? sortedTicks.slice(0, maxFrames) : sortedTicks;

  const sampleFrameAt = (tl: TileTimeline, tick: number): number => {
    const local = tick % tl.periodTicks;
    for (const s of tl.steps) {
      if (local >= s.startTick && local < s.endTick) return s.frameIndex;
    }
    return tl.steps[0]?.frameIndex ?? 0;
  };

  const frames: AnimatedMapFrame[] = [];
  const tilesAtTick = new Map<number, TexturedTileSprite>();
  for (const tl of timelines) {
    if (!tl.animated) {
      const sp = getTileFrame(tl.spriteLower, tl.steps[0]?.frameIndex ?? 0);
      if (sp) tilesAtTick.set(tl.objIdx, sp);
    }
  }

  const itemsAtTick = new Map<string, TexturedTileSprite>();
  for (const it of itemTimelines) {
    if (!it.animated) {
      const sp = allFramesByItem.get(it.key)?.[0];
      if (sp) itemsAtTick.set(it.key, sp);
    }
  }

  let outW = boardW + fixedPad.left + fixedPad.right;
  let outH = boardH + fixedPad.top + fixedPad.bottom;
  let fixedItemsDrawn = 0;
  for (let i = 0; i < usedTicks.length; i++) {
    const tick = usedTicks[i]!;
    const nextTick = i + 1 < usedTicks.length ? usedTicks[i + 1]! : (truncated ? (sortedTicks[maxFrames] ?? cycleTicks) : cycleTicks);
    const delayTicks = Math.max(1, nextTick - tick);
    for (const tl of animatedTimelines) {
      const sp = getTileFrame(tl.spriteLower, sampleFrameAt(tl, tick));
      if (sp) tilesAtTick.set(tl.objIdx, sp);
    }
    for (const it of animatedItemTimelines) {
      const list = allFramesByItem.get(it.key);
      if (!list || list.length === 0) continue;
      const fi = Math.floor(tick / itemAnimTicks) % list.length;
      const sp = list[fi];
      if (sp) itemsAtTick.set(it.key, sp);
    }
    const comp = compositeTexturedMapToRgba(map, tilesAtTick, {
      tileSize,
      autoPad: false,
      drawSpawns: options.drawSpawns,
      drawItems: options.drawItems,
      fixedItemSprites: options.drawItems ? itemsAtTick : undefined,
      fixedItemBoxAlpha: options.fixedItemBoxAlpha,
      fixedPad,
    });
    outW = comp.width;
    outH = comp.height;
    fixedItemsDrawn = comp.fixedItemsDrawn;
    frames.push({
      tick,
      delayTicks,
      delayMs: Math.max(1, Math.min(65535, delayTicks * tickMs)),
      rgba: comp.rgba,
    });
  }

  return {
    width: outW,
    height: outH,
    tileWidth: cols,
    tileHeight: rows,
    padLeft: fixedPad.left,
    padTop: fixedPad.top,
    padRight: fixedPad.right,
    padBottom: fixedPad.bottom,
    spritesLoaded: allFramesByObj.size,
    fixedItemsDrawn,
    animatedTileCount: animatedTimelines.length,
    animatedItemCount: animatedItemTimelines.length,
    tickMs,
    cycleTicks,
    truncated,
    missingSprites: missingSprites.sort(),
    frames,
  };
}

/**
 * Load destructible-tile collision grids for a list of map file names in a single streaming pass
 * over `Fx.idd` or `Fx.idd.zip` (never unpacking `Fx.idd` to disk).
 */
export async function loadMapDestructibleGridsFromAssets(
  assetsDir: string,
  mapFileNames: readonly string[],
): Promise<Map<string, MapDestructibleGrid>> {
  const result = new Map<string, MapDestructibleGrid>();
  if (!assetsDir.trim() || mapFileNames.length === 0) return result;
  const idxPath = join(assetsDir, "Fx.idx");
  if (!existsSync(idxPath)) return result;
  if (!existsSync(join(assetsDir, "Fx.idd")) && !existsSync(join(assetsDir, "Fx.idd.zip"))) {
    return result;
  }

  const fxIndex = parsePackIndex(new Uint8Array(readFileCappedSync(idxPath, MAX_PACK_INDEX_BYTES, "Fx.idx")), PACK_KEY_FX);
  const otEntry = fxIndex.byLowerName.get("objecttable/objecttable");
  const tiEntry = fxIndex.byLowerName.get("tileinfo/tileinfolist");
  if (!otEntry || !tiEntry) return result;

  const uniqueLower = new Set<string>();
  const mapEntries = [];
  for (const rawName of mapFileNames) {
    const base = rawName.replace(/^Map\//i, "").trim().toLowerCase();
    if (!base || uniqueLower.has(base)) continue;
    uniqueLower.add(base);
    const entry = fxIndex.byLowerName.get(`map/${base}`);
    if (entry) mapEntries.push({ base, entry });
  }
  if (mapEntries.length === 0) return result;

  const batch = [otEntry, tiEntry, ...mapEntries.map((m) => m.entry)];
  const rawSlices = await readPackEntriesRaw(assetsDir, "Fx", batch);
  const otPlain = decryptPackEntry(rawSlices[0]!, otEntry.key);
  const tiPlain = decryptPackEntry(rawSlices[1]!, tiEntry.key);

  const otIndex = parseObjectTableIndex(otPlain);
  const objectTableNames = otIndex.entries.map((e) => e.name);
  const tileInfos = parseTileInfoList(tiPlain);
  const tileInfoByLowerName = new Map<string, TileInfoEntry>();
  for (const ti of tileInfos) {
    tileInfoByLowerName.set(ti.name.toLowerCase(), ti);
  }

  for (let i = 0; i < mapEntries.length; i++) {
    const item = mapEntries[i]!;
    const plain = decryptPackEntry(rawSlices[i + 2]!, item.entry.key);
    const parsed = parseMapBinary(plain);
    result.set(
      item.base,
      buildMapDestructibleGrid(item.base, parsed, objectTableNames, tileInfoByLowerName),
    );
  }
  return result;
}

// ---------------------------------------------------------------------------
// 3. ObjectTable leaf animation state machines (4,239/4,239 exact across 3 packs)
// ---------------------------------------------------------------------------

export interface ObjectTableAnimStep {
  frameIndex: number;
  delayTicks: number;
}

export interface ObjectTableAnimState {
  name: string;
  spritePath: string;
  steps: ObjectTableAnimStep[];
}

export interface ObjectTableLeaf {
  name: string;
  offset: number;
  endOffset: number;
  states: ObjectTableAnimState[];
}

/** Parse one leaf animation state machine record inside a decrypted `ObjectTable` binary. */
export function parseObjectTableLeaf(
  plain: Uint8Array,
  name: string,
  offset: number,
): ObjectTableLeaf {
  if (offset < 0 || offset + 4 > plain.length) {
    throw new Error(`ObjectTable leaf "${name}" offset ${offset} out of bounds (${plain.length})`);
  }
  const dv = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  let pos = offset;
  const stateCount = dv.getUint32(pos, true);
  pos += 4;
  if (stateCount > 4096) {
    throw new Error(`ObjectTable leaf "${name}" unreasonable stateCount=${stateCount}`);
  }
  const states: ObjectTableAnimState[] = [];
  for (let s = 0; s < stateCount; s++) {
    if (pos + 4 > plain.length) throw new Error(`ObjectTable "${name}" state #${s} nameLen truncated`);
    const snLen = dv.getUint32(pos, true);
    pos += 4;
    if (snLen > 512 || pos + snLen + 4 > plain.length) {
      throw new Error(`ObjectTable "${name}" state #${s} nameLen invalid: ${snLen}`);
    }
    const stateName = decodeAsciiTrimNull(plain.subarray(pos, pos + snLen));
    pos += snLen;

    const spLen = dv.getUint32(pos, true);
    pos += 4;
    if (spLen > 512 || pos + spLen + 4 > plain.length) {
      throw new Error(`ObjectTable "${name}" state #${s} spriteLen invalid: ${spLen}`);
    }
    const spritePath = decodeAsciiTrimNull(plain.subarray(pos, pos + spLen));
    pos += spLen;

    const stepCount = dv.getUint32(pos, true);
    pos += 4;
    if (stepCount > 16_384 || pos + stepCount * 8 > plain.length) {
      throw new Error(`ObjectTable "${name}" state #${s} steps truncated (stepCount=${stepCount})`);
    }
    const steps: ObjectTableAnimStep[] = [];
    for (let k = 0; k < stepCount; k++) {
      steps.push({
        frameIndex: dv.getUint32(pos, true),
        delayTicks: dv.getInt32(pos + 4, true),
      });
      pos += 8;
    }
    states.push({ name: stateName, spritePath, steps });
  }
  return { name, offset, endOffset: pos, states };
}

/** Parse and verify every leaf record in a decrypted `ObjectTable` binary (`offset >= 0`). */
export function parseAllObjectTableLeaves(
  plain: Uint8Array,
  existingIndex?: ObjectTableIndex,
): { leaves: ObjectTableLeaf[]; totalStates: number; totalSteps: number; exactContiguous: boolean } {
  const index = existingIndex ?? parseObjectTableIndex(plain);
  const rawLeaves = index.entries
    .filter((e) => e.offset >= 0)
    .sort((a, b) => a.offset - b.offset);

  const leaves: ObjectTableLeaf[] = [];
  let totalStates = 0;
  let totalSteps = 0;
  let exactContiguous = true;

  for (let i = 0; i < rawLeaves.length; i++) {
    const cur = rawLeaves[i]!;
    const expectedEnd = i + 1 < rawLeaves.length ? rawLeaves[i + 1]!.offset : plain.length;
    const leaf = parseObjectTableLeaf(plain, cur.name, cur.offset);
    if (leaf.endOffset !== expectedEnd) {
      exactContiguous = false;
    }
    totalStates += leaf.states.length;
    for (const st of leaf.states) totalSteps += st.steps.length;
    leaves.push(leaf);
  }

  return { leaves, totalStates, totalSteps, exactContiguous };
}

// ---------------------------------------------------------------------------
// 4. ClientData/ClientString, XML/init, Etc/FxLang (ISTF v1), plain CP949/CP950
// ---------------------------------------------------------------------------

export interface ClientStringEntry {
  langId: number;
  key: string;
  text: string;
}

/** Parse `Fx:ClientData/ClientString` (`u32 xmlByteLen` + CP950 `<DocumentElement><Elem>...`). */
export function parseClientStringXml(raw: Uint8Array): ClientStringEntry[] {
  const xmlBytes = stripXmlLengthPrefix(raw, "ClientString");
  const xml = decodeCp950(xmlBytes);
  const out: ClientStringEntry[] = [];
  const re =
    /<Elem>\s*<LangID>(\d+)<\/LangID>\s*<key>([\s\S]*?)<\/key>\s*(?:<string(?:\s+[^>/]*)?>([\s\S]*?)<\/string>|<string(?:\s+[^>]*)?\/>)\s*<\/Elem>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push({
      langId: Number.parseInt(m[1]!, 10),
      key: unescapeXmlEntities(m[2]!),
      text: m[3] !== undefined ? unescapeXmlEntities(m[3]) : "",
    });
  }
  return out;
}

export interface ParsedXmlInit {
  nation: string;
  flags: Record<string, string>;
}

/** Parse `Fx:XML/init` (`u32 xmlByteLen` + `<init>` XML). */
export function parseXmlInit(raw: Uint8Array): ParsedXmlInit {
  const xmlBytes = stripXmlLengthPrefix(raw, "XML/init");
  const xml = decodeCp950(xmlBytes);
  const nationMatch = /<nation\s+name="([^"]*)"\s*\/>/.exec(xml);
  const flags: Record<string, string> = {};
  const infoRe = /<info\s+name="([^"]+)"\s+attr0="([^"]*)"\s*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = infoRe.exec(xml)) !== null) {
    flags[m[1]!] = m[2]!;
  }
  return {
    nation: nationMatch ? nationMatch[1]! : "",
    flags,
  };
}

export interface FxLangEntry {
  key: string;
  /** Map from Windows LCID (e.g. `1042` ko-KR, `2052` zh-CN) to decoded UTF-16LE string. */
  strings: Record<number, string>;
}

export interface FxLangSubgroup {
  name: string;
  entries: FxLangEntry[];
}

export interface FxLangGroup {
  name: string;
  subgroups: FxLangSubgroup[];
}

export interface ParsedFxLang {
  version: number;
  flags: number;
  lcids: number[];
  primaryLcid: number;
  secondaryLcid: number;
  groups: FxLangGroup[];
  totalKeys: number;
  lcidStringCounts: Record<number, number>;
}

/** Parse `Fx:Etc/FxLang` (`ISTF` v1 UTF-16LE binary localization table, `53,836 B` exact-to-EOF). */
export function parseFxLangIstf(raw: Uint8Array): ParsedFxLang {
  if (raw.length < 16) {
    throw new Error(`FxLang too short (${raw.length} B)`);
  }
  if (raw[0] !== 0x49 || raw[1] !== 0x53 || raw[2] !== 0x54 || raw[3] !== 0x46) {
    throw new Error("FxLang magic mismatch (expected 'ISTF')");
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const version = dv.getUint32(4, true);
  if (version !== 1) {
    throw new Error(`Unsupported FxLang ISTF version: ${version}`);
  }
  const flags = dv.getUint16(8, true);
  const lcidCount = dv.getUint16(10, true);
  let pos = 12;
  if (pos + lcidCount * 4 + 4 > raw.length) {
    throw new Error(`FxLang LCID header truncated (lcidCount=${lcidCount})`);
  }
  const lcids: number[] = [];
  for (let i = 0; i < lcidCount; i++) {
    lcids.push(dv.getUint32(pos, true));
    pos += 4;
  }
  const primaryLcid = dv.getUint16(pos, true);
  const secondaryLcid = dv.getUint16(pos + 2, true);
  pos += 4;

  const groups: FxLangGroup[] = [];
  let totalKeys = 0;
  const lcidStringCounts: Record<number, number> = {};

  while (pos < raw.length) {
    if (pos + 2 > raw.length) throw new Error(`FxLang group nameLen truncated at ${pos}`);
    const gLen = dv.getUint16(pos, true);
    pos += 2;
    if (pos + gLen + 2 > raw.length) throw new Error(`FxLang group name truncated at ${pos}`);
    const gName = decodeAsciiTrimNull(raw.subarray(pos, pos + gLen));
    pos += gLen;
    const subCount = dv.getUint16(pos, true);
    pos += 2;

    const subgroups: FxLangSubgroup[] = [];
    for (let s = 0; s < subCount; s++) {
      if (pos + 2 > raw.length) throw new Error(`FxLang subgroup nameLen truncated at ${pos}`);
      const sLen = dv.getUint16(pos, true);
      pos += 2;
      if (pos + sLen + 2 > raw.length) throw new Error(`FxLang subgroup name truncated at ${pos}`);
      const sName = decodeAsciiTrimNull(raw.subarray(pos, pos + sLen));
      pos += sLen;
      const entryCount = dv.getUint16(pos, true);
      pos += 2;

      const entries: FxLangEntry[] = [];
      for (let e = 0; e < entryCount; e++) {
        if (pos + 2 > raw.length) throw new Error(`FxLang keyLen truncated at ${pos}`);
        const kLen = dv.getUint16(pos, true);
        pos += 2;
        if (pos + kLen > raw.length) throw new Error(`FxLang key truncated at ${pos}`);
        const key = decodeAsciiTrimNull(raw.subarray(pos, pos + kLen));
        pos += kLen;

        const strings: Record<number, string> = {};
        while (true) {
          if (pos + 2 > raw.length) throw new Error(`FxLang LCID tag truncated at ${pos}`);
          const lcid = dv.getUint16(pos, true);
          pos += 2;
          if (lcid === 0) break;
          if (pos + 2 > raw.length) throw new Error(`FxLang string byteLen truncated at ${pos}`);
          const bLen = dv.getUint16(pos, true);
          pos += 2;
          if (pos + bLen > raw.length) throw new Error(`FxLang string bytes truncated at ${pos}`);
          strings[lcid] = decodeUtf16Le(raw.subarray(pos, pos + bLen));
          pos += bLen;
          lcidStringCounts[lcid] = (lcidStringCounts[lcid] ?? 0) + 1;
        }
        entries.push({ key, strings });
        totalKeys++;
      }
      subgroups.push({ name: sName, entries });
    }
    groups.push({ name: gName, subgroups });
  }

  return {
    version,
    flags,
    lcids,
    primaryLcid,
    secondaryLcid,
    groups,
    totalKeys,
    lcidStringCounts,
  };
}

/** Decode CP949 plain-text entries (`StageCredit/Credit`, `Help/Help`). */
export function decodeCreditText(raw: Uint8Array): string {
  return decodeCp949(raw);
}

// ---------------------------------------------------------------------------
// 5. PACK0001 nested archive (`CharTE/IDDX/*`, 12/12 exact-to-EOF, CA.exe.c:543810)
// ---------------------------------------------------------------------------

export interface ParsedPack0001 {
  magic: "PACK0001";
  idxCompressedSize: number;
  idxUncompressedSize: number;
  iddCompressedSize: number;
  iddUncompressedSize: number;
  index: PackIndex;
  idd: Uint8Array;
}

/** Parse a `PACK0001` nested archive (`"PACK0001"` + zlib enc `.idx` + zlib `.idd`). */
export function parsePack0001(
  raw: Uint8Array,
  idxKey = PACK_KEY_TE,
  maxUncompBytes = MAX_PACK0001_UNCOMP_BYTES,
): ParsedPack0001 {
  if (raw.length < 24) {
    throw new Error(`PACK0001 buffer too short (${raw.length} B < 24 B)`);
  }
  const magic = String.fromCharCode(
    raw[0]!, raw[1]!, raw[2]!, raw[3]!, raw[4]!, raw[5]!, raw[6]!, raw[7]!,
  );
  if (magic !== "PACK0001") {
    throw new Error(`Invalid PACK0001 magic: ${JSON.stringify(magic)}`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const idxCompressedSize = dv.getUint32(8, true);
  const idxUncompressedSize = dv.getUint32(12, true);
  const off2 = 16 + idxCompressedSize;
  if (idxCompressedSize === 0 || off2 + 8 > raw.length) {
    throw new Error(`PACK0001 .idx chunk out of bounds (${idxCompressedSize} B)`);
  }
  if (idxUncompressedSize > maxUncompBytes) {
    throw new Error(`PACK0001 .idx uncompressed size (${idxUncompressedSize}) exceeds cap`);
  }
  const idxInflated = inflateSync(raw.subarray(16, off2), { maxOutputLength: maxUncompBytes });
  const idxEnc = new Uint8Array(idxInflated.buffer, idxInflated.byteOffset, idxInflated.byteLength);
  if (idxEnc.length !== idxUncompressedSize) {
    throw new Error(`PACK0001 .idx inflated size ${idxEnc.length} != ${idxUncompressedSize}`);
  }

  const iddCompressedSize = dv.getUint32(off2, true);
  const iddUncompressedSize = dv.getUint32(off2 + 4, true);
  const end = off2 + 8 + iddCompressedSize;
  if (iddCompressedSize === 0 || end !== raw.length) {
    throw new Error(`PACK0001 .idd chunk size mismatch (end=${end}, total=${raw.length})`);
  }
  if (iddUncompressedSize > maxUncompBytes) {
    throw new Error(`PACK0001 .idd uncompressed size (${iddUncompressedSize}) exceeds cap`);
  }
  const iddInflated = inflateSync(raw.subarray(off2 + 8, end), { maxOutputLength: maxUncompBytes });
  const idd = new Uint8Array(iddInflated.buffer, iddInflated.byteOffset, iddInflated.byteLength);
  if (idd.length !== iddUncompressedSize) {
    throw new Error(`PACK0001 .idd inflated size ${idd.length} != ${iddUncompressedSize}`);
  }

  const index = parsePackIndex(idxEnc, idxKey);
  return {
    magic: "PACK0001",
    idxCompressedSize,
    idxUncompressedSize,
    iddCompressedSize,
    iddUncompressedSize,
    index,
    idd,
  };
}

/** Extract and decrypt one named file from an already-parsed `PACK0001` archive. */
export function readPack0001Entry(pack: ParsedPack0001, entryName: string): Uint8Array | null {
  const entry = pack.index.byLowerName.get(entryName.toLowerCase());
  if (!entry) return null;
  if (entry.offset < 0 || entry.size < 0 || entry.offset + entry.size > pack.idd.length) {
    throw new Error(`PACK0001 inner entry "${entry.name}" out of bounds`);
  }
  return decryptPackEntry(pack.idd.subarray(entry.offset, entry.offset + entry.size), entry.key);
}

// ---------------------------------------------------------------------------
// 6. CxUni*.fft two-plane bitmap font parser & RGBA8888 text renderer
// ---------------------------------------------------------------------------

export const UNICODE_FFT_GLYPH_COUNT = 65_535;
export const UNICODE_FFT_FILL_RECORD_BYTES = 19; // 1B advanceWidth + 18B (12x12 MSB-first 1bpp)
export const UNICODE_FFT_OUTLINE_RECORD_BYTES = 26; // 1B advanceWidth + 25B (14x14 MSB-first 1bpp)
export const UNICODE_FFT_FILL_PLANE_OFFSET = 32;
export const UNICODE_FFT_OUTLINE_PLANE_OFFSET =
  UNICODE_FFT_FILL_PLANE_OFFSET + UNICODE_FFT_GLYPH_COUNT * UNICODE_FFT_FILL_RECORD_BYTES; // 1,245,197
export const UNICODE_FFT_TOTAL_BYTES =
  UNICODE_FFT_OUTLINE_PLANE_OFFSET + UNICODE_FFT_GLYPH_COUNT * UNICODE_FFT_OUTLINE_RECORD_BYTES; // 2,949,107

export interface LegacyFftBlock {
  startCodePoint: number;
  endCodePoint: number;
  glyphHeight: number;
  /** `1` for half-width `<= U+00FF` (`6x12` LSB-first `u8` rows), `2` for full-width (`12x12` LSB-first `u16 LE` rows). */
  bytesPerRow: 1 | 2;
  glyphCount: number;
  /** Byte offset of the first glyph bitmap immediately after the 8-byte block header. */
  dataOffset: number;
}

export interface ParsedFontFftHeader {
  kind: "unicode-fft" | "legacy-fft";
  fileSize: number;
  glyphWidth: number;
  glyphHeight: number;
  ascent: number;
  descent: number;
  /** Combined bytes per glyph across both planes (`19 + 26 = 45` for `CxUni*.fft`). */
  glyphRecordBytes: number;
  /** Plane 0 byte offset (`32`: `65,535 x 19 B`, `1B width + 18B` 12x12 fill bitmap). */
  fillPlaneOffset: number;
  fillRecordBytes: number;
  /** Plane 1 byte offset (`1,245,197`: `65,535 x 26 B`, `1B width + 25B` 14x14 1px outline bitmap). */
  outlinePlaneOffset: number;
  outlineRecordBytes: number;
  glyphCount: number;
  /** Chunked Unicode range blocks parsed from legacy `CxDefault.fft` (`278,144 B`, 4 blocks, `11,652` glyphs). */
  blocks?: LegacyFftBlock[];
}

/**
 * Parse a legacy chunked Nexon `CxDefault.fft` bitmap font (`278,144 B` exact):
 * consecutive blocks of `[u16 startCp, u16 endCp, u32 glyphHeight]` followed by
 * `(endCp - startCp + 1) * glyphHeight * bytesPerRow` bytes of LSB-first 1bpp rows
 * (`1 B/row` for half-width `endCp <= 0x00FF`, `2 B/row` LE `u16` for full-width Hangul/Jamo).
 */
export function parseLegacyFontFftBlocks(raw: Uint8Array): LegacyFftBlock[] {
  if (raw.length < 8) {
    throw new Error(`Legacy .fft buffer too short (${raw.length} B < 8 B)`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const blocks: LegacyFftBlock[] = [];
  let off = 0;
  while (off < raw.length) {
    if (off + 8 > raw.length) {
      throw new Error(`Legacy .fft block header truncated at offset ${off}/${raw.length}`);
    }
    const startCodePoint = dv.getUint16(off, true);
    const endCodePoint = dv.getUint16(off + 2, true);
    const glyphHeight = dv.getUint32(off + 4, true);
    if (endCodePoint < startCodePoint) {
      throw new Error(
        `Legacy .fft invalid range U+${startCodePoint.toString(16)}..U+${endCodePoint.toString(16)} at offset ${off}`,
      );
    }
    if (glyphHeight === 0 || glyphHeight > 32) {
      throw new Error(`Legacy .fft invalid glyphHeight=${glyphHeight} at offset ${off}`);
    }
    const bytesPerRow: 1 | 2 = endCodePoint <= 0x00ff ? 1 : 2;
    const glyphCount = endCodePoint - startCodePoint + 1;
    const bodyBytes = glyphCount * glyphHeight * bytesPerRow;
    const dataOffset = off + 8;
    if (dataOffset + bodyBytes > raw.length) {
      throw new Error(
        `Legacy .fft block U+${startCodePoint.toString(16)}..U+${endCodePoint.toString(16)} overflows EOF (${dataOffset + bodyBytes} > ${raw.length})`,
      );
    }
    blocks.push({ startCodePoint, endCodePoint, glyphHeight, bytesPerRow, glyphCount, dataOffset });
    off = dataOffset + bodyBytes;
  }
  if (blocks.length === 0) {
    throw new Error("Legacy .fft contains no glyph blocks");
  }
  return blocks;
}

/**
 * Inspect header metadata of a `CxUni*.fft` two-plane UCS-2 font
 * (`32 B` header + `65,535 x 19 B` 12x12 fill plane + `65,535 x 26 B` 14x14 outline plane = `2,949,107 B`)
 * or legacy chunked `CxDefault.fft` (`278,144 B`, 4 Unicode range blocks, `11,652` LSB-first glyphs).
 */
export function parseFontFftHeader(raw: Uint8Array): ParsedFontFftHeader {
  if (raw.length < 32) {
    throw new Error(`Font .fft buffer too short (${raw.length} B < 32 B)`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const d0 = dv.getUint32(0, true);
  const rangeStart = dv.getUint32(4, true);
  const rangeEnd = dv.getUint32(8, true);
  if (
    d0 === 0xffff0000 &&
    rangeStart === 0 &&
    rangeEnd === 0xffff &&
    raw.length === UNICODE_FFT_TOTAL_BYTES
  ) {
    return {
      kind: "unicode-fft",
      fileSize: raw.length,
      glyphWidth: dv.getUint32(12, true),
      glyphHeight: dv.getUint32(16, true),
      ascent: dv.getUint32(20, true),
      descent: dv.getUint32(24, true),
      glyphRecordBytes: UNICODE_FFT_FILL_RECORD_BYTES + UNICODE_FFT_OUTLINE_RECORD_BYTES,
      fillPlaneOffset: UNICODE_FFT_FILL_PLANE_OFFSET,
      fillRecordBytes: UNICODE_FFT_FILL_RECORD_BYTES,
      outlinePlaneOffset: UNICODE_FFT_OUTLINE_PLANE_OFFSET,
      outlineRecordBytes: UNICODE_FFT_OUTLINE_RECORD_BYTES,
      glyphCount: UNICODE_FFT_GLYPH_COUNT,
    };
  }
  const blocks = parseLegacyFontFftBlocks(raw);
  const glyphCount = blocks.reduce((acc, b) => acc + b.glyphCount, 0);
  const glyphHeight = blocks[0]?.glyphHeight ?? 12;
  return {
    kind: "legacy-fft",
    fileSize: raw.length,
    glyphWidth: glyphHeight,
    glyphHeight,
    ascent: Math.max(1, glyphHeight - 2),
    descent: Math.min(2, glyphHeight),
    glyphRecordBytes: glyphHeight * 2,
    fillPlaneOffset: 0,
    fillRecordBytes: 0,
    outlinePlaneOffset: 0,
    outlineRecordBytes: 0,
    glyphCount,
    blocks,
  };
}

export interface RenderFftTextOptions {
  /** Fill RGBA color (default: opaque white `[255, 255, 255, 255]`). */
  fg?: readonly [number, number, number, number];
  /** 1px outline RGBA color from Plane 1, or `null` to skip outline (default: `[0, 0, 0, 255]`). */
  outline?: readonly [number, number, number, number] | null;
  /** Optional solid background RGBA color (default: transparent `[0, 0, 0, 0]`). */
  bg?: readonly [number, number, number, number];
  /** Uniform pixel padding around the rendered text (default: `2`). */
  padding?: number;
  /** Extra horizontal pixels between glyphs (default: `0`). */
  letterSpacing?: number;
}

/**
 * Render a UCS-2 text string into straight RGBA8888 pixels using either:
 * - `CxUni*.fft` two-plane bitmap font (Traditional Chinese, Korean, Japanese, ASCII; authentic Plane 1 1px outline), or
 * - `CxDefault.fft` legacy chunked font (ASCII `6x12` + Hangul Jamo/Syllables `12x12` LSB-first; synthesized 1px 8-neighbor outline when enabled).
 */
export function renderFftTextToRgba(
  fftRaw: Uint8Array,
  text: string,
  options: RenderFftTextOptions = {},
): DecodedRgbaImage {
  if (text.length > MAX_FFT_TEXT_CODE_UNITS) {
    throw new RangeError(`FFT text exceeds MAX_FFT_TEXT_CODE_UNITS (${text.length} > ${MAX_FFT_TEXT_CODE_UNITS})`);
  }
  const hdr = parseFontFftHeader(fftRaw);
  const fg: readonly [number, number, number, number] = options.fg ?? [255, 255, 255, 255];
  const outline: readonly [number, number, number, number] | null =
    options.outline === undefined ? [0, 0, 0, 255] : options.outline;
  const bg: readonly [number, number, number, number] = options.bg ?? [0, 0, 0, 0];
  const padding = Math.max(0, Math.min(64, Math.trunc(options.padding ?? 2)));
  const letterSpacing = Math.max(0, Math.min(16, Math.trunc(options.letterSpacing ?? 0)));

  if (hdr.kind === "legacy-fft" && hdr.blocks) {
    const blocks = hdr.blocks;
    const glyphH = hdr.glyphHeight;
    const findGlyph = (
      cp: number,
    ): { block: LegacyFftBlock; offset: number; adv: number; bitsW: number } | null => {
      for (const b of blocks) {
        if (cp >= b.startCodePoint && cp <= b.endCodePoint) {
          const offset = b.dataOffset + (cp - b.startCodePoint) * b.glyphHeight * b.bytesPerRow;
          return {
            block: b,
            offset,
            adv: b.bytesPerRow === 1 ? 6 : Math.min(16, b.glyphHeight),
            bitsW: b.bytesPerRow === 1 ? 8 : Math.min(16, b.glyphHeight),
          };
        }
      }
      return null;
    };
    const fallbackGlyph = findGlyph(0x3130) ?? findGlyph(0x3f);
    const glyphs: Array<{ block: LegacyFftBlock; offset: number; adv: number; bitsW: number } | null> = [];
    let totalAdvance = 0;
    for (let i = 0; i < text.length; i++) {
      const cp = text.charCodeAt(i);
      const g = cp === 0x20 ? null : (findGlyph(cp) ?? fallbackGlyph);
      glyphs.push(g);
      totalAdvance += (g ? g.adv : 6) + (i + 1 < text.length ? letterSpacing : 0);
    }
    const border = outline ? 1 : 0;
    const width = Math.max(1, totalAdvance + border * 2 + padding * 2);
    const height = Math.max(1, glyphH + border * 2 + padding * 2);
    const fillMask = new Uint8Array(width * height);
    const dv = new DataView(fftRaw.buffer, fftRaw.byteOffset, fftRaw.byteLength);
    let penX = padding + border;
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      if (g) {
        const rows = Math.min(glyphH, g.block.glyphHeight);
        for (let row = 0; row < rows; row++) {
          const rowBits =
            g.block.bytesPerRow === 1
              ? (fftRaw[g.offset + row] ?? 0)
              : dv.getUint16(g.offset + row * 2, true);
          for (let col = 0; col < g.bitsW; col++) {
            if ((rowBits & (1 << col)) !== 0) {
              const px = penX + col;
              const py = padding + border + row;
              if (px >= 0 && px < width && py >= 0 && py < height) {
                fillMask[py * width + px] = 1;
              }
            }
          }
        }
        penX += g.adv + letterSpacing;
      } else {
        penX += 6 + letterSpacing;
      }
    }
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const p = idx * 4;
        if (fillMask[idx] === 1) {
          rgba[p] = fg[0];
          rgba[p + 1] = fg[1];
          rgba[p + 2] = fg[2];
          rgba[p + 3] = fg[3];
        } else if (outline) {
          let hit = false;
          for (let dy = -1; dy <= 1 && !hit; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= height) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              if (nx >= 0 && nx < width && fillMask[ny * width + nx] === 1) {
                hit = true;
                break;
              }
            }
          }
          const c = hit ? outline : bg;
          rgba[p] = c[0];
          rgba[p + 1] = c[1];
          rgba[p + 2] = c[2];
          rgba[p + 3] = c[3];
        } else if (bg[3] !== 0) {
          rgba[p] = bg[0];
          rgba[p + 1] = bg[1];
          rgba[p + 2] = bg[2];
          rgba[p + 3] = bg[3];
        }
      }
    }
    return { width, height, rgba };
  }

  const codeUnits: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const cp = text.charCodeAt(i);
    codeUnits.push(cp < UNICODE_FFT_GLYPH_COUNT ? cp : 0x3f); // '?' fallback for U+FFFF
  }

  let totalAdvance = 0;
  const advances: number[] = [];
  for (let i = 0; i < codeUnits.length; i++) {
    const cp = codeUnits[i]!;
    const rawAdv = fftRaw[UNICODE_FFT_FILL_PLANE_OFFSET + cp * UNICODE_FFT_FILL_RECORD_BYTES]!;
    const adv = rawAdv > 0 && rawAdv <= 12 ? rawAdv : cp === 0x20 ? 6 : 12;
    advances.push(adv);
    totalAdvance += adv + (i + 1 < codeUnits.length ? letterSpacing : 0);
  }

  const border = outline ? 1 : 0;
  const width = Math.max(1, totalAdvance + border * 2 + padding * 2);
  const height = Math.max(1, 12 + border * 2 + padding * 2);
  const rgba = new Uint8Array(width * height * 4);
  if (bg[3] !== 0) {
    for (let p = 0; p < rgba.length; p += 4) {
      rgba[p] = bg[0];
      rgba[p + 1] = bg[1];
      rgba[p + 2] = bg[2];
      rgba[p + 3] = bg[3];
    }
  }

  const plot = (x: number, y: number, c: readonly [number, number, number, number]) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = (y * width + x) * 4;
    rgba[p] = c[0];
    rgba[p + 1] = c[1];
    rgba[p + 2] = c[2];
    rgba[p + 3] = c[3];
  };

  // Pass 1: 14x14 outline plane (if enabled) so fill never gets overwritten by adjacent glyph border
  if (outline) {
    let penX = padding;
    for (let i = 0; i < codeUnits.length; i++) {
      const cp = codeUnits[i]!;
      const bitsBase =
        UNICODE_FFT_OUTLINE_PLANE_OFFSET + cp * UNICODE_FFT_OUTLINE_RECORD_BYTES + 1;
      for (let row = 0; row < 14; row++) {
        for (let col = 0; col < 14; col++) {
          const bitIdx = row * 14 + col;
          const byteVal = fftRaw[bitsBase + (bitIdx >>> 3)]!;
          if ((byteVal & (0x80 >>> (bitIdx & 7))) !== 0) {
            plot(penX + col, padding + row, outline);
          }
        }
      }
      penX += advances[i]! + letterSpacing;
    }
  }

  // Pass 2: 12x12 fill plane offset by (+border, +border)
  let penX = padding + border;
  for (let i = 0; i < codeUnits.length; i++) {
    const cp = codeUnits[i]!;
    const bitsBase = UNICODE_FFT_FILL_PLANE_OFFSET + cp * UNICODE_FFT_FILL_RECORD_BYTES + 1;
    for (let row = 0; row < 12; row++) {
      for (let col = 0; col < 12; col++) {
        const bitIdx = row * 12 + col;
        const byteVal = fftRaw[bitsBase + (bitIdx >>> 3)]!;
        if ((byteVal & (0x80 >>> (bitIdx & 7))) !== 0) {
          plot(penX + col, padding + border + row, fg);
        }
      }
    }
    penX += advances[i]! + letterSpacing;
  }

  return { width, height, rgba };
}

// ---------------------------------------------------------------------------
// 7. Deep single-pass archive audit (`adminCli inspect-assets --deep`)
// ---------------------------------------------------------------------------

export interface DeepAssetAuditResult {
  outerCrcOk: number;
  outerCrcFailed: number;
  outerEncryptedCrcOk: number;
  mapsFullOk: number;
  mapsFullFailed: number;
  mapTotalDrops: number;
  mapTotalFixedItems: number;
  mapTotalPaths: number;
  mapTotalNpcs: number;
  mapScriptedCount: number;
  mapScriptsOk: number;
  mapScriptsFailed: number;
  minimapsOk: number;
  minimapsFailed: number;
  spritesOk: number;
  spritesFailed: number;
  spriteTotalFrames: number;
  spriteTotalAtlases: number;
  spriteEncodings: Record<string, number>;
  oggOk: number;
  oggFailed: number;
  oggPagesOk: number;
  oggPagesFailed: number;
  jpegCount: number;
  jpegOk: number;
  jpegFailed: number;
  objectTableLeavesOk: number;
  objectTableLeavesFailed: number;
  objectTableTotalStates: number;
  objectTableLiveStates: number;
  objectTableLayeredStates: number;
  objectTableTotalSteps: number;
  mapTileLeavesOk: number;
  mapTileLeavesFailed: number;
  bomberAttrCount: number | null;
  mapGroupCount: number | null;
  itemAttrCount: number | null;
  itemAttrSpritesOk: number;
  mapFixedItemsOk: number;
  mapFixedItemsFailed: number;
  mapDropOverridesOk: number;
  mapDropOverridesUnknown: string[];
  tileInfoCount: number | null;
  clientStringCount: number | null;
  xmlInitNation: string | null;
  fxLangKeys: number | null;
  textDocsOk: number;
  textDocsFailed: number;
  pack0001Ok: number;
  pack0001Failed: number;
  pack0001InnerFilesOk: number;
  pack0001InnerFilesFailed: number;
  pack0001InnerSpritesOk: number;
  pack0001InnerObjectTablesOk: number;
  pack0001InnerLiveStates: number;
  fontsOk: number;
  fontsFailed: number;
  ssdOk: number;
  ssdFailed: number;
  thumbsDbEntries: string[];
  trailingSpaceEntries: string[];
  crossPackCollisions: string[];
  zeroByteEntries: string[];
}

const OGG_CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) {
      r = (r & 0x80000000) !== 0 ? (r << 1) ^ 0x04c11db7 : r << 1;
    }
    table[i] = r >>> 0;
  }
  return table;
})();

function computeOggPageCrc32(bytes: Uint8Array, start: number, len: number): number {
  let crc = 0;
  for (let i = 0; i < len; i++) {
    const b = i >= 22 && i < 26 ? 0 : bytes[start + i]!;
    crc = ((crc << 8) ^ OGG_CRC32_TABLE[((crc >>> 24) ^ b) & 0xff]!) >>> 0;
  }
  return crc >>> 0;
}

/** Validate JPEG SOI (`FF D8`), marker-segment walk (SOF + SOS), and trailing EOI (`FF D9`). */
export function validateJpegStructure(raw: Uint8Array): { ok: boolean; reason?: string } {
  if (raw.length < 4 || raw[0] !== 0xff || raw[1] !== 0xd8 || raw[2] !== 0xff) {
    return { ok: false, reason: "missing SOI marker" };
  }
  let pos = 2;
  let foundSof = false;
  let foundSos = false;
  while (pos + 1 < raw.length) {
    while (pos < raw.length && raw[pos] === 0xff) pos++;
    if (pos >= raw.length) break;
    const marker = raw[pos++]!;
    if (marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > raw.length) return { ok: false, reason: "truncated marker length" };
    const segLen = (raw[pos]! << 8) | raw[pos + 1]!;
    if (segLen < 2 || pos + segLen > raw.length) {
      return { ok: false, reason: `invalid segment length ${segLen} at 0x${pos.toString(16)}` };
    }
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      foundSof = true;
    }
    pos += segLen;
    if (marker === 0xda) {
      foundSos = true;
      break;
    }
  }
  let end = raw.length;
  while (end > 2 && raw[end - 1] === 0) end--;
  const hasEoi = end >= 4 && raw[end - 2] === 0xff && raw[end - 1] === 0xd9;
  if (!foundSof) return { ok: false, reason: "missing SOF frame header" };
  if (!foundSos) return { ok: false, reason: "missing SOS scan header" };
  if (!hasEoi) return { ok: false, reason: "missing EOI marker (FF D9)" };
  return { ok: true };
}

/** Validate full RFC 3533 Ogg page segment framing and MSB-first CRC-32 (`0x04C11DB7`) across all pages. */
export function validateOggPagesCrc(raw: Uint8Array): { ok: boolean; pages: number; failedPages: number; reason?: string } {
  if (raw.length < 27) return { ok: false, pages: 0, failedPages: 1, reason: "truncated Ogg stream" };
  let pos = 0;
  let pages = 0;
  let failedPages = 0;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  while (pos < raw.length) {
    if (
      pos + 27 > raw.length ||
      raw[pos] !== 0x4f ||
      raw[pos + 1] !== 0x67 ||
      raw[pos + 2] !== 0x67 ||
      raw[pos + 3] !== 0x53
    ) {
      return { ok: false, pages, failedPages: failedPages + 1, reason: `missing OggS sync at offset ${pos}` };
    }
    const nSeg = raw[pos + 26]!;
    if (pos + 27 + nSeg > raw.length) {
      return { ok: false, pages, failedPages: failedPages + 1, reason: `truncated lacing table at page ${pages}` };
    }
    let bodyLen = 0;
    for (let s = 0; s < nSeg; s++) bodyLen += raw[pos + 27 + s]!;
    const pageLen = 27 + nSeg + bodyLen;
    if (pos + pageLen > raw.length) {
      return { ok: false, pages, failedPages: failedPages + 1, reason: `truncated page body at page ${pages}` };
    }
    const expected = dv.getUint32(pos + 22, true);
    const actual = computeOggPageCrc32(raw, pos, pageLen);
    pages++;
    if (actual !== expected) {
      failedPages++;
    }
    pos += pageLen;
  }
  if (pages === 0) return { ok: false, pages: 0, failedPages: 1, reason: "no Ogg pages" };
  return failedPages === 0
    ? { ok: true, pages, failedPages: 0 }
    : { ok: false, pages, failedPages, reason: `${failedPages}/${pages} Ogg page CRC mismatch` };
}

/** Validate that a map script XML document begins with `<` and has balanced open/close tags. */
export function validateBalancedXmlTags(xml: string): { ok: boolean; reason?: string } {
  const trimmed = xml.trim();
  if (trimmed.length === 0) return { ok: false, reason: "empty XML script" };
  if (!trimmed.startsWith("<")) return { ok: false, reason: "XML script does not start with '<'" };
  const cleaned = trimmed.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "");
  const stack: string[] = [];
  let sawTag = false;
  for (const m of cleaned.matchAll(/<(\/?)([A-Za-z_][A-Za-z0-9_:-]*)(?:\s[^<>]*?)?(\/?)>/g)) {
    sawTag = true;
    if (m[3] === "/") continue;
    const tag = m[2]!.toLowerCase();
    if (m[1] === "/") {
      const top = stack.pop();
      if (top !== tag) {
        return { ok: false, reason: `mismatched </${m[2]}> (expected ${top ? `</${top}>` : "EOF"})` };
      }
    } else {
      stack.push(tag);
    }
  }
  if (!sawTag) return { ok: false, reason: "no XML tags found" };
  if (stack.length > 0) return { ok: false, reason: `unclosed tag(s): ${stack.join(", ")}` };
  return { ok: true };
}

/** Verify full glyph plane / block byte bounds for `CxUni*.fft` and `CxDefault.fft` bitmap fonts. */
export function validateFontFftBounds(bytes: Uint8Array): ReturnType<typeof parseFontFftHeader> {
  const hdr = parseFontFftHeader(bytes);
  if (hdr.kind === "unicode-fft") {
    const fillEnd = hdr.fillPlaneOffset + hdr.glyphCount * hdr.fillRecordBytes;
    const outlineEnd = hdr.outlinePlaneOffset + hdr.glyphCount * hdr.outlineRecordBytes;
    if (hdr.fillPlaneOffset < 0 || fillEnd > bytes.length) {
      throw new Error(`unicode-fft fill plane exceeds file (${fillEnd} > ${bytes.length})`);
    }
    if (hdr.outlinePlaneOffset < fillEnd || outlineEnd > bytes.length) {
      throw new Error(`unicode-fft outline plane invalid (${hdr.outlinePlaneOffset}..${outlineEnd} vs ${bytes.length})`);
    }
  } else {
    const blocks = hdr.blocks ?? [];
    if (blocks.length === 0) throw new Error("legacy-fft has no glyph blocks");
    for (let i = 0; i < blocks.length; i++) {
      const blk = blocks[i]!;
      const end = blk.dataOffset + blk.glyphCount * blk.glyphHeight * blk.bytesPerRow;
      if (blk.dataOffset < 0 || end > bytes.length) {
        throw new Error(`legacy-fft block #${i} exceeds file (${end} > ${bytes.length})`);
      }
    }
  }
  return hdr;
}

/**
 * Perform a full read-only deep audit across all available `Fx`, `CharTE`, and `EmoTE` archives
 * (streams directly from `Fx.idd.zip` without unpacking to disk).
 */
export async function runDeepAssetAudit(
  assetsDir: string,
  loadedIndices: Partial<Record<KnownPackName, PackIndex>>,
  errors: string[],
): Promise<DeepAssetAuditResult> {
  const out: DeepAssetAuditResult = {
    outerCrcOk: 0,
    outerCrcFailed: 0,
    outerEncryptedCrcOk: 0,
    mapsFullOk: 0,
    mapsFullFailed: 0,
    mapTotalDrops: 0,
    mapTotalFixedItems: 0,
    mapTotalPaths: 0,
    mapTotalNpcs: 0,
    mapScriptedCount: 0,
    mapScriptsOk: 0,
    mapScriptsFailed: 0,
    minimapsOk: 0,
    minimapsFailed: 0,
    spritesOk: 0,
    spritesFailed: 0,
    spriteTotalFrames: 0,
    spriteTotalAtlases: 0,
    spriteEncodings: {},
    oggOk: 0,
    oggFailed: 0,
    oggPagesOk: 0,
    oggPagesFailed: 0,
    jpegCount: 0,
    jpegOk: 0,
    jpegFailed: 0,
    objectTableLeavesOk: 0,
    objectTableLeavesFailed: 0,
    objectTableTotalStates: 0,
    objectTableLiveStates: 0,
    objectTableLayeredStates: 0,
    objectTableTotalSteps: 0,
    mapTileLeavesOk: 0,
    mapTileLeavesFailed: 0,
    bomberAttrCount: null,
    mapGroupCount: null,
    itemAttrCount: null,
    itemAttrSpritesOk: 0,
    mapFixedItemsOk: 0,
    mapFixedItemsFailed: 0,
    mapDropOverridesOk: 0,
    mapDropOverridesUnknown: [],
    tileInfoCount: null,
    clientStringCount: null,
    xmlInitNation: null,
    fxLangKeys: null,
    textDocsOk: 0,
    textDocsFailed: 0,
    pack0001Ok: 0,
    pack0001Failed: 0,
    pack0001InnerFilesOk: 0,
    pack0001InnerFilesFailed: 0,
    pack0001InnerSpritesOk: 0,
    pack0001InnerObjectTablesOk: 0,
    pack0001InnerLiveStates: 0,
    fontsOk: 0,
    fontsFailed: 0,
    ssdOk: 0,
    ssdFailed: 0,
    thumbsDbEntries: [],
    trailingSpaceEntries: [],
    crossPackCollisions: [],
    zeroByteEntries: [],
  };

  // Cross-pack collision, trailing space, and zero-byte entry checks from loaded .idx tables
  const seenByLower = new Map<string, KnownPackName[]>();
  const packOrder: readonly KnownPackName[] = ["Fx", "CharTE", "EmoTE"];
  for (const pack of packOrder) {
    const idx = loadedIndices[pack];
    if (!idx) continue;
    for (const e of idx.entries) {
      if (e.name.endsWith(" ")) out.trailingSpaceEntries.push(`${pack}:${e.name}`);
      if (e.size === 0) out.zeroByteEntries.push(`${pack}:${e.name}`);
      const low = e.name.toLowerCase();
      const list = seenByLower.get(low);
      if (list) list.push(pack);
      else seenByLower.set(low, [pack]);
    }
  }
  for (const [low, packs] of seenByLower) {
    if (packs.length > 1) {
      out.crossPackCollisions.push(`${low} (${packs.join(", ")})`);
    }
  }
  out.crossPackCollisions.sort();
  out.trailingSpaceEntries.sort();
  out.zeroByteEntries.sort();

  const usedFxMapTileIds = new Set<number>();
  const usedFxFixedItems = new Set<string>();
  const usedFxDropOverrides = new Map<string, string>();
  let fxObjectTablePlain: Uint8Array | null = null;
  let fxItemAttrPlain: Uint8Array | null = null;

  const inspectBlob = (pack: KnownPackName, entry: PackIndexEntry, raw: Uint8Array): void => {
    const { name, key } = entry;
    const dec = key !== 0 ? decryptPackEntry(raw, key) : raw;
    const crc = verifyPackEntryCrc(dec, entry);
    if (crc.ok) {
      out.outerCrcOk++;
      if (key !== 0) out.outerEncryptedCrcOk++;
    } else {
      out.outerCrcFailed++;
      errors.push(
        `deep ${pack}:${name}: CRC mismatch (expected 0x${crc.expected.toString(16)}, got 0x${crc.actual.toString(16)})`,
      );
    }
    if (raw.length === 0) return;
    const low = name.toLowerCase();
    if (key !== 0) {
      const plain = dec;
      if (pack === "Fx" && low === "attr/itemattr") {
        fxItemAttrPlain = plain;
        return;
      }
      if (pack === "Fx" && low === "attr/bomberattr") {
        try {
          out.bomberAttrCount = parseBomberAttr(plain).length;
        } catch (err) {
          errors.push(`deep Fx:${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      if (pack === "Fx" && low === "attr/mapgroup") {
        try {
          out.mapGroupCount = parseMapGroup(plain).length;
        } catch (err) {
          errors.push(`deep Fx:${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      if (low.startsWith("map/")) {
        try {
          const mb = parseMapBinary(plain);
          out.mapsFullOk++;
          out.mapTotalDrops += mb.dropOverrides.length;
          out.mapTotalFixedItems += mb.fixedItems.length;
          out.mapTotalPaths += mb.paths.length;
          out.mapTotalNpcs += mb.npcs.length;
          if (mb.scriptByteLength > 0) {
            out.mapScriptedCount++;
            const xmlCheck = validateBalancedXmlTags(mb.scriptText ?? "");
            if (xmlCheck.ok) out.mapScriptsOk++;
            else {
              out.mapScriptsFailed++;
              errors.push(`deep ${pack}:${name}: invalid XML script (${xmlCheck.reason})`);
            }
          }
          if (pack === "Fx") {
            for (let k = 0; k < mb.groundIdx.length; k++) {
              const id = mb.groundIdx[k] ?? -1;
              if (id >= 0) usedFxMapTileIds.add(id);
            }
            for (let k = 0; k < mb.blockIdx.length; k++) {
              const id = mb.blockIdx[k] ?? -1;
              if (id >= 0) usedFxMapTileIds.add(id);
            }
            for (const fi of mb.fixedItems) {
              usedFxFixedItems.add(fi.name);
            }
            for (const dr of mb.dropOverrides) {
              if (!usedFxDropOverrides.has(dr.name)) {
                usedFxDropOverrides.set(dr.name, name);
              }
            }
          }
        } catch (err) {
          out.mapsFullFailed++;
          errors.push(`deep ${pack}:${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      } else if (low.startsWith("objecttable/")) {
        try {
          const parsed = parseAllObjectTableLeaves(plain);
          if (!parsed.exactContiguous) {
            out.objectTableLeavesFailed++;
            errors.push(`deep ${pack}:${name}: non-contiguous leaf layout`);
          } else {
            out.objectTableLeavesOk += parsed.leaves.length;
            out.objectTableTotalStates += parsed.totalStates;
            out.objectTableTotalSteps += parsed.totalSteps;
            const packIdx = loadedIndices[pack];
            if (packIdx) {
              for (const lf of parsed.leaves) {
                for (const st of lf.states) {
                  const sk = st.spritePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
                  if (!sk) continue;
                  if (packIdx.byLowerName.has(sk)) {
                    out.objectTableLiveStates++;
                  } else if (
                    packIdx.byLowerName.has(`${sk}layerstatic`) ||
                    packIdx.byLowerName.has(`${sk}layeradjust`)
                  ) {
                    out.objectTableLiveStates++;
                    out.objectTableLayeredStates++;
                  }
                }
              }
            }
            if (pack === "Fx" && low === "objecttable/objecttable") {
              fxObjectTablePlain = plain;
            }
          }
        } catch (err) {
          out.objectTableLeavesFailed++;
          errors.push(`deep ${pack}:${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      return;
    }

    // Special unencrypted text/XML/localization entries
    if (pack === "Fx") {
      if (low === "tileinfo/tileinfolist") {
        try {
          out.tileInfoCount = parseTileInfoList(raw).length;
        } catch (err) {
          errors.push(`deep Fx:${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      if (low === "clientdata/clientstring") {
        try {
          out.clientStringCount = parseClientStringXml(raw).length;
        } catch (err) {
          errors.push(`deep Fx:${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      if (low === "xml/init") {
        try {
          out.xmlInitNation = parseXmlInit(raw).nation;
        } catch (err) {
          errors.push(`deep Fx:${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      if (low === "etc/fxlang") {
        try {
          out.fxLangKeys = parseFxLangIstf(raw).totalKeys;
        } catch (err) {
          errors.push(`deep Fx:${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
        return;
      }
      if (low === "stagecredit/credit" || low === "noticeimg/contract" || low === "help/help") {
        const hasNul = raw.includes(0);
        const text = decodeCp950(raw).trim();
        if (!hasNul && text.length > 0) {
          out.textDocsOk++;
        } else {
          out.textDocsFailed++;
          errors.push(`deep Fx:${name}: invalid CP950 text document (${hasNul ? "contains NUL" : "empty"})`);
        }
        return;
      }
    }

    // OLE2 Thumbs.db
    if (
      raw.length >= 4 &&
      raw[0] === 0xd0 &&
      raw[1] === 0xcf &&
      raw[2] === 0x11 &&
      raw[3] === 0xe0
    ) {
      out.thumbsDbEntries.push(`${pack}:${name}`);
      return;
    }

    // JFIF JPEG (SOI + SOF/SOS marker walk + trailing EOI FF D9)
    if (raw.length >= 3 && raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff) {
      out.jpegCount++;
      const jc = validateJpegStructure(raw);
      if (jc.ok) out.jpegOk++;
      else {
        out.jpegFailed++;
        errors.push(`deep ${pack}:${name}: invalid JPEG (${jc.reason})`);
      }
      return;
    }

    // Ogg Vorbis audio (identification header + full RFC 3533 multi-page framing & CRC-32)
    if (
      raw.length >= 4 &&
      raw[0] === 0x4f &&
      raw[1] === 0x67 &&
      raw[2] === 0x67 &&
      raw[3] === 0x53
    ) {
      const hdrOk = Boolean(parseOggVorbisHeader(raw));
      const pg = validateOggPagesCrc(raw);
      out.oggPagesOk += pg.pages - pg.failedPages;
      out.oggPagesFailed += pg.failedPages;
      if (hdrOk && pg.ok) out.oggOk++;
      else {
        out.oggFailed++;
        errors.push(`deep ${pack}:${name}: invalid Ogg Vorbis (${hdrOk ? pg.reason : "bad identification header"})`);
      }
      return;
    }

    // Nested PACK0001 archive (CharTE/IDDX/*)
    if (
      raw.length >= 8 &&
      raw[0] === 0x50 &&
      raw[1] === 0x41 &&
      raw[2] === 0x43 &&
      raw[3] === 0x4b &&
      raw[4] === 0x30 &&
      raw[5] === 0x30 &&
      raw[6] === 0x30 &&
      raw[7] === 0x31
    ) {
      try {
        const inner = parsePack0001(raw, pack === "Fx" ? PACK_KEY_FX : PACK_KEY_TE);
        out.pack0001Ok++;
        for (const ie of inner.index.entries) {
          if (ie.offset < 0 || ie.size < 0 || ie.offset + ie.size > inner.idd.length) {
            out.pack0001InnerFilesFailed++;
            errors.push(`deep ${pack}:${name}!${ie.name}: slice out of bounds`);
            continue;
          }
          try {
            const plainInner = decryptPackEntry(
              inner.idd.subarray(ie.offset, ie.offset + ie.size),
              ie.key,
            );
            const crc = verifyPackEntryCrc(plainInner, ie);
            if (!crc.ok) {
              out.pack0001InnerFilesFailed++;
              errors.push(`deep ${pack}:${name}!${ie.name}: CRC-32 mismatch`);
              continue;
            }
            const ilow = ie.name.replace(/\\/g, "/").toLowerCase();
            if (ilow.startsWith("objecttable/")) {
              const parsedOt = parseAllObjectTableLeaves(plainInner);
              if (!parsedOt.exactContiguous) {
                throw new Error("non-contiguous inner ObjectTable leaf layout");
              }
              out.pack0001InnerObjectTablesOk += parsedOt.leaves.length;
              for (const lf of parsedOt.leaves) {
                for (const st of lf.states) {
                  const sk = st.spritePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
                  if (
                    sk &&
                    (inner.index.byLowerName.has(sk) ||
                      inner.index.byLowerName.has(`${sk}layerstatic`) ||
                      inner.index.byLowerName.has(`${sk}layeradjust`))
                  ) {
                    out.pack0001InnerLiveStates++;
                  }
                }
              }
            } else if (looksLikeSpriteV2(plainInner)) {
              const sp = parseSpriteV2(plainInner);
              for (const atlas of sp.atlases) {
                if (!validateSpriteV2AtlasRle(plainInner, atlas)) {
                  throw new Error(`inner atlas #${atlas.index} RLE invalid`);
                }
              }
              out.pack0001InnerSpritesOk++;
            }
            out.pack0001InnerFilesOk++;
          } catch (innerErr) {
            out.pack0001InnerFilesFailed++;
            errors.push(
              `deep ${pack}:${name}!${ie.name}: ${innerErr instanceof Error ? innerErr.message : String(innerErr)}`,
            );
          }
        }
      } catch (err) {
        out.pack0001Failed++;
        errors.push(`deep ${pack}:${name}: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    // Minimap zlib wrapper -> Sprite v2
    let spriteBytes = raw;
    if (name.includes("_mm")) {
      try {
        spriteBytes = decompressMinimap(raw);
        out.minimapsOk++;
      } catch (err) {
        out.minimapsFailed++;
        errors.push(`deep ${pack}:${name}: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }

    // Sprite v2 container + RLE scanline validation
    if (looksLikeSpriteV2(spriteBytes)) {
      try {
        const sp = parseSpriteV2(spriteBytes);
        for (const atlas of sp.atlases) {
          out.spriteEncodings[atlas.encoding] = (out.spriteEncodings[atlas.encoding] ?? 0) + 1;
          if (!validateSpriteV2AtlasRle(spriteBytes, atlas)) {
            throw new Error(`atlas #${atlas.index} (${atlas.width}x${atlas.height}) RLE invalid`);
          }
        }
        out.spritesOk++;
        out.spriteTotalFrames += sp.frameCount;
        out.spriteTotalAtlases += sp.atlasCount;
      } catch (err) {
        out.spritesFailed++;
        errors.push(`deep ${pack}:${name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };

  for (const pack of packOrder) {
    const idx = loadedIndices[pack];
    if (!idx) continue;
    const iddPath = join(assetsDir, `${pack}.idd`);
    const zipPath = join(assetsDir, `${pack}.idd.zip`);
    if (existsSync(iddPath)) {
      const fullBuf = new Uint8Array(readFileCappedSync(iddPath, MAX_ASSET_FILE_BYTES, `${pack}.idd`));
      for (const e of idx.entries) {
        if (e.offset + e.size > fullBuf.length) {
          errors.push(`deep ${pack}:${e.name}: exceeds ${pack}.idd length`);
          continue;
        }
        inspectBlob(pack, e, fullBuf.subarray(e.offset, e.offset + e.size));
      }
    } else if (existsSync(zipPath)) {
      // Single streaming pass over Fx.idd.zip without writing Fx.idd to disk
      const slices = await readPackEntriesRaw(assetsDir, pack, idx.entries);
      for (let i = 0; i < idx.entries.length; i++) {
        const e = idx.entries[i]!;
        inspectBlob(pack, e, slices[i]!);
      }
    }
  }

  // Cross-verify every unique tile ObjectTable leaf referenced by Fx:Map/* resolves to a live Fx.idx sprite
  const fxIndex = loadedIndices.Fx;
  const fxOtPlain = fxObjectTablePlain as Uint8Array | null;
  if (fxIndex && fxOtPlain && usedFxMapTileIds.size > 0) {
    const otIndex = parseObjectTableIndex(fxOtPlain);
    for (const tileObjId of usedFxMapTileIds) {
      const ent = otIndex.entries[tileObjId];
      if (!ent || ent.offset < 0) {
        out.mapTileLeavesFailed++;
        errors.push(`deep mapTile #${tileObjId}: invalid ObjectTable index`);
        continue;
      }
      try {
        const leaf = parseObjectTableLeaf(fxOtPlain, ent.name, ent.offset);
        const st = leaf.states.find((s) => s.name.toLowerCase() === "default") ?? leaf.states[0];
        const spriteKey = st?.spritePath?.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase() ?? "";
        if (!spriteKey || !fxIndex.byLowerName.has(spriteKey)) {
          out.mapTileLeavesFailed++;
          errors.push(`deep mapTile ${leaf.name}: missing sprite ${JSON.stringify(st?.spritePath ?? "")}`);
        } else {
          out.mapTileLeavesOk++;
        }
      } catch (err) {
        out.mapTileLeavesFailed++;
        errors.push(`deep mapTile ${ent.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // Cross-verify Fx:Attr/ItemAttr & every unique fixedItem / dropOverride across all Fx:Map/* via CA.exe sub_6094C0
  const fxIaPlain = fxItemAttrPlain as Uint8Array | null;
  if (fxIndex && fxIaPlain) {
    try {
      const ia = parseItemAttr(fxIaPlain);
      out.itemAttrCount = ia.items.length;
      const iaLookup = buildItemAttrLookup(ia);
      for (const rec of ia.items) {
        const iconLow = rec.iconPath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
        if (iconLow && fxIndex.byLowerName.has(iconLow)) out.itemAttrSpritesOk++;
      }
      for (const fiName of usedFxFixedItems) {
        const exactLow = fiName.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
        const attr = iaLookup.get(exactLow) ?? iaLookup.get(normalizeItemAttrKey(fiName));
        const iconLow = (attr?.iconPath ?? "").replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
        if (!attr || !iconLow || !fxIndex.byLowerName.has(iconLow)) {
          out.mapFixedItemsFailed++;
          errors.push(`deep mapFixedItem ${fiName}: missing ItemAttr/sprite`);
        } else {
          out.mapFixedItemsOk++;
        }
      }
      for (const [drName, mapName] of usedFxDropOverrides) {
        const exactLow = drName.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
        const attr = iaLookup.get(exactLow) ?? iaLookup.get(normalizeItemAttrKey(drName));
        if (attr) {
          out.mapDropOverridesOk++;
        } else {
          out.mapDropOverridesUnknown.push(`${mapName}:${drName}`);
        }
      }
      out.mapDropOverridesUnknown.sort();
    } catch (err) {
      errors.push(`deep Fx:Attr/ItemAttr: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  out.thumbsDbEntries.sort();

  // Audit companion Cx*.fft bitmap fonts when present in assetsDir
  for (const fontName of [
    "CxUni.fft",
    "CxUniBold.fft",
    "CxUniGulim.fft",
    "CxUniGulimBold.fft",
    "CxDefault.fft",
  ]) {
    const fPath = join(assetsDir, fontName);
    if (!existsSync(fPath)) continue;
    try {
      validateFontFftBounds(new Uint8Array(readFileCappedSync(fPath, MAX_FONT_FILE_BYTES, fontName)));
      out.fontsOk++;
    } catch (err) {
      out.fontsFailed++;
      errors.push(`deep font ${fontName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Audit companion *.ssd ("ssi1" + zlib SmartStream) files when present in assetsDir
  for (const ssdName of ["multisvr.ssd", "fxdynimginfo.ssd", "filterstr.ssd", "csysstr.ssd"]) {
    const sPath = join(assetsDir, ssdName);
    if (!existsSync(sPath)) continue;
    try {
      if (statSync(sPath).size > MAX_SSD_FILE_BYTES) {
        throw new Error(`.ssd exceeds ${MAX_SSD_FILE_BYTES} B read cap (refusing to load into memory)`);
      }
      decodeSsdFile(new Uint8Array(readFileCappedSync(sPath, MAX_SSD_FILE_BYTES, ssdName)));
      out.ssdOk++;
    } catch (err) {
      out.ssdFailed++;
      errors.push(`deep ssd ${ssdName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return out;
}

export interface ListedPackAsset {
  pack: KnownPackName;
  name: string;
  size: number;
  encrypted: boolean;
  crcHex: string;
}

export interface ListPackAssetsResult {
  totalMatched: number;
  truncated: boolean;
  entries: ListedPackAsset[];
}

/**
 * List/filter asset entries across `Fx`, `CharTE`, and `EmoTE` `.idx` tables (or inside a
 * nested `PACK0001` archive when `packArchiveEntry` is specified, e.g. `IDDX/A06_20_0005`).
 */
export async function listPackAssets(
  assetsDir: string,
  options: {
    packs?: readonly KnownPackName[];
    prefix?: string;
    encryptedOnly?: boolean;
    limit?: number;
    nestedPack0001?: { pack: KnownPackName; outerEntry: string };
  } = {},
): Promise<ListPackAssetsResult> {
  if (!assetsDir.trim()) {
    throw new Error("assetsDir is empty (pass --assets-dir <dir> or set BNB_ASSETS_DIR)");
  }
  const prefixLower = (options.prefix ?? "").replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  const encryptedOnly = Boolean(options.encryptedOnly);
  const limit = Math.max(1, Math.min(20_000, Math.trunc(options.limit ?? 100)));
  const entries: ListedPackAsset[] = [];
  let totalMatched = 0;

  if (options.nestedPack0001) {
    const { pack, outerEntry } = options.nestedPack0001;
    const outer = await readQualifiedPackAsset(assetsDir, pack, outerEntry);
    if (!outer.crcOk) {
      throw new Error(`CRC-32 mismatch for ${pack}:${outer.entryName}`);
    }
    if (outer.entryName.toLowerCase().startsWith("objecttable/")) {
      const parsed = parseAllObjectTableLeaves(outer.data);
      for (const leaf of parsed.leaves) {
        if (encryptedOnly) continue;
        if (prefixLower && !leaf.name.toLowerCase().startsWith(prefixLower)) continue;
        totalMatched++;
        if (entries.length < limit) {
          entries.push({
            pack,
            name: `${outer.entryName}!${leaf.name}`,
            size: Math.max(0, leaf.endOffset - leaf.offset),
            encrypted: false,
            crcHex: `0x${(leaf.offset >>> 0).toString(16).padStart(8, "0")}`,
          });
        }
      }
      return { totalMatched, truncated: totalMatched > entries.length, entries };
    }
    const inner = parsePack0001(outer.data, pack === "Fx" ? PACK_KEY_FX : PACK_KEY_TE);
    for (const e of inner.index.entries) {
      if (encryptedOnly && e.key === 0) continue;
      if (prefixLower && !e.name.toLowerCase().startsWith(prefixLower)) continue;
      totalMatched++;
      if (entries.length < limit) {
        entries.push({
          pack,
          name: `${outer.entryName}!${e.name}`,
          size: e.size,
          encrypted: e.key !== 0,
          crcHex: `0x${e.crc.toString(16).padStart(8, "0")}`,
        });
      }
    }
    return { totalMatched, truncated: totalMatched > entries.length, entries };
  }

  const targetPacks: readonly KnownPackName[] =
    options.packs && options.packs.length > 0 ? options.packs : ["Fx", "CharTE", "EmoTE"];
  let foundAnyIdx = false;
  for (const pack of targetPacks) {
    const idxPath = join(assetsDir, `${pack}.idx`);
    if (!existsSync(idxPath)) continue;
    foundAnyIdx = true;
    const key = pack === "Fx" ? PACK_KEY_FX : PACK_KEY_TE;
    const idx = parsePackIndex(new Uint8Array(readFileCappedSync(idxPath, MAX_PACK_INDEX_BYTES, `${pack}.idx`)), key);
    for (const e of idx.entries) {
      if (encryptedOnly && e.key === 0) continue;
      if (prefixLower && !e.name.toLowerCase().startsWith(prefixLower)) continue;
      totalMatched++;
      if (entries.length < limit) {
        entries.push({
          pack,
          name: e.name,
          size: e.size,
          encrypted: e.key !== 0,
          crcHex: `0x${e.crc.toString(16).padStart(8, "0")}`,
        });
      }
    }
  }
  if (!foundAnyIdx) {
    throw new Error(`No pack .idx files found in ${assetsDir} for [${targetPacks.join(", ")}]`);
  }
  return { totalMatched, truncated: totalMatched > entries.length, entries };
}

/**
 * Convenience helper to look up, read, decrypt, and CRC-verify a `"Pack:Entry/Path"` asset.
 * Also supports nested `PACK0001` inner paths separated by `"!"`
 * (e.g. `CharTE`, `"IDDX/A06_20_0005!AvatarDeco/A06_20_0005_0LayerAdjust"`).
 */
export async function readQualifiedPackAsset(
  assetsDir: string,
  pack: KnownPackName,
  entryName: string,
): Promise<{
  pack: KnownPackName;
  entryName: string;
  key: number;
  size: number;
  crcOk: boolean;
  expectedCrc: number;
  actualCrc: number;
  data: Uint8Array;
}> {
  const idxPath = join(assetsDir, `${pack}.idx`);
  if (!existsSync(idxPath)) {
    throw new Error(`Pack index not found: ${idxPath}`);
  }
  const packKey = pack === "Fx" ? PACK_KEY_FX : PACK_KEY_TE;
  const idx = parsePackIndex(new Uint8Array(readFileCappedSync(idxPath, MAX_PACK_INDEX_BYTES, `${pack}.idx`)), packKey);

  const bang = entryName.indexOf("!");
  if (bang >= 0) {
    const outerName = entryName.slice(0, bang).trim();
    const innerName = entryName.slice(bang + 1).replace(/\\/g, "/").replace(/^\/+/, "");
    if (!outerName || !innerName) {
      throw new Error(
        `Invalid nested PACK0001 path ${JSON.stringify(entryName)} (expected <outer>!<inner>)`,
      );
    }
    const outerEntry = idx.byLowerName.get(outerName.toLowerCase());
    if (!outerEntry) {
      throw new Error(`Asset not found in ${pack}.idx: ${outerName}`);
    }
    const outer = await readAndVerifyPackEntry(assetsDir, pack, outerEntry);
    if (!outer.crc.ok) {
      throw new Error(
        `CRC-32 mismatch for outer archive ${pack}:${outerEntry.name} (expected 0x${outer.crc.expected.toString(16)}, got 0x${outer.crc.actual.toString(16)})`,
      );
    }
    const innerPack = parsePack0001(outer.data, packKey);
    const innerEntry = innerPack.index.byLowerName.get(innerName.toLowerCase());
    if (!innerEntry) {
      throw new Error(`Inner asset not found in ${pack}:${outerEntry.name}: ${innerName}`);
    }
    if (
      innerEntry.offset < 0 ||
      innerEntry.size < 0 ||
      innerEntry.offset + innerEntry.size > innerPack.idd.length
    ) {
      throw new Error(`Inner asset ${innerEntry.name} exceeds PACK0001 .idd bounds`);
    }
    const data = decryptPackEntry(
      innerPack.idd.subarray(innerEntry.offset, innerEntry.offset + innerEntry.size),
      innerEntry.key,
    );
    const crc = verifyPackEntryCrc(data, innerEntry);
    return {
      pack,
      entryName: `${outerEntry.name}!${innerEntry.name}`,
      key: innerEntry.key,
      size: innerEntry.size,
      crcOk: crc.ok,
      expectedCrc: crc.expected,
      actualCrc: crc.actual,
      data,
    };
  }

  // Note: preserve trailing spaces for the 5 official entries that end in ASCII space!
  const lookupName = entryName.replace(/^\s+/, "");
  const entry =
    idx.byLowerName.get(lookupName.toLowerCase()) ??
    idx.byLowerName.get(lookupName.trimEnd().toLowerCase());
  if (!entry) {
    throw new Error(`Asset not found in ${pack}.idx: ${entryName}`);
  }
  const { data, crc } = await readAndVerifyPackEntry(assetsDir, pack, entry);
  return {
    pack,
    entryName: entry.name,
    key: entry.key,
    size: entry.size,
    crcOk: crc.ok,
    expectedCrc: crc.expected,
    actualCrc: crc.actual,
    data,
  };
}

export interface ResolvedObjectTableStep {
  stepIndex: number;
  frameIndex: number;
  delayTicks: number;
  delayMs: number;
  isHoldSentinel: boolean;
  rgba: Uint8Array;
}

export type ObjectTableLayerMode = "single" | "layered" | "static-only" | "adjust-only";

export interface ResolvedObjectTableAnimation {
  pack: KnownPackName;
  objectTableEntry: string;
  leafName: string;
  availableStates: string[];
  stateName: string;
  spritePack: KnownPackName;
  spritePath: string;
  layerMode: ObjectTableLayerMode;
  colorIndex: number;
  colorName: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  tickMs: number;
  /** `1` when the state contains a negative `delayTicks` hold sentinel (e.g. `-1`), else `0` (infinite loop). */
  defaultLoopCount: number;
  steps: ResolvedObjectTableStep[];
}

/**
 * Resolve one `ObjectTableLeaf` by name (case-insensitive) from a pack's `ObjectTable` entry.
 */
export async function resolveObjectTableLeafFromAssets(
  assetsDir: string,
  pack: KnownPackName,
  leafName: string,
  objectTableEntry = DEFAULT_OBJECT_TABLE_BY_PACK[pack],
): Promise<{ objectTableEntry: string; leaf: ObjectTableLeaf }> {
  const target = leafName.replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (!target) {
    throw new Error(`Empty ObjectTable leaf name for ${pack}:${objectTableEntry}`);
  }
  const otAsset = await readQualifiedPackAsset(assetsDir, pack, objectTableEntry);
  if (!otAsset.crcOk) {
    throw new Error(`CRC-32 mismatch for ${pack}:${otAsset.entryName}`);
  }
  const otIndex = parseObjectTableIndex(otAsset.data);
  const targetLow = target.toLowerCase();
  const match = otIndex.entries.find(
    (e) => e.offset >= 0 && e.name.replace(/\\/g, "/").toLowerCase() === targetLow,
  );
  if (!match) {
    throw new Error(`ObjectTable leaf not found in ${pack}:${otAsset.entryName}: ${target}`);
  }
  return {
    objectTableEntry: otAsset.entryName,
    leaf: parseObjectTableLeaf(otAsset.data, match.name, match.offset),
  };
}

/**
 * Resolve an `ObjectTable` animation state into `hotX`/`hotY`-aligned RGBA8888 frames ordered by
 * its authentic `steps` sequence and timed using `CA.exe`'s `30 ms` fixed tick (`BNB_ANIM_TICK_MS`).
 */
export async function resolveObjectTableAnimation(
  assetsDir: string,
  pack: KnownPackName,
  leafName: string,
  options: {
    objectTableEntry?: string;
    state?: string;
    /** Milliseconds per `delayTicks` unit (default: `BNB_ANIM_TICK_MS = 30`). */
    tickMs?: number;
    /** Display hold duration in ms for negative sentinel steps (`delayTicks <= 0`). Default `500`. */
    holdMs?: number;
    /** TW v34 player color index (`0..8`) or name (`red`, `yellow`, `orange`, `green`, `cyan`, `blue`, `purple`, `pink`, `gray`) for `LayerAdjust` HLS tinting. Default `0` (`red`). */
    color?: number | string;
  } = {},
): Promise<ResolvedObjectTableAnimation> {
  const playerColor = resolveBnbPlayerColor(options.color);
  const tickMs = options.tickMs ?? BNB_ANIM_TICK_MS;
  if (!Number.isInteger(tickMs) || tickMs < 1 || tickMs > 1000) {
    throw new Error(`Invalid tickMs: ${tickMs} (expected 1..1000)`);
  }
  const holdMs = options.holdMs ?? 500;
  if (!Number.isInteger(holdMs) || holdMs < 1 || holdMs > 65535) {
    throw new Error(`Invalid holdMs: ${holdMs} (expected 1..65535)`);
  }
  const { objectTableEntry, leaf } = await resolveObjectTableLeafFromAssets(
    assetsDir,
    pack,
    leafName,
    options.objectTableEntry,
  );
  if (leaf.states.length === 0) {
    throw new Error(`ObjectTable leaf ${pack}:${objectTableEntry}!${leaf.name} has 0 states`);
  }
  const availableStates = leaf.states.map((s) => s.name);
  let chosen = leaf.states[0]!;
  if (options.state !== undefined && options.state.trim() !== "") {
    const q = options.state.trim().toLowerCase();
    const exact = leaf.states.find((s) => s.name.toLowerCase() === q);
    if (exact) {
      chosen = exact;
    } else {
      const partial = leaf.states.filter((s) => s.name.toLowerCase().includes(q));
      if (partial.length === 1) {
        chosen = partial[0]!;
      } else if (partial.length > 1) {
        throw new Error(
          `Ambiguous --state ${JSON.stringify(options.state)} on ${leaf.name}; matches: ${partial.map((s) => s.name).join(", ")}`,
        );
      } else {
        throw new Error(
          `State ${JSON.stringify(options.state)} not found on ${leaf.name}; available: ${availableStates.join(", ")}`,
        );
      }
    }
  } else {
    chosen =
      leaf.states.find((s) => s.name.toLowerCase() === "default") ??
      leaf.states.find((s) => s.name.toLowerCase().endsWith(" default")) ??
      leaf.states[0]!;
  }

  const spritePathNorm = chosen.spritePath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!spritePathNorm) {
    throw new Error(`State ${JSON.stringify(chosen.name)} on ${leaf.name} has an empty spritePath`);
  }
  const searchOrder: KnownPackName[] = [
    pack,
    ...(["Fx", "CharTE", "EmoTE"] as const).filter((p) => p !== pack),
  ];
  const tryLoadOptional = async (
    candidatePack: KnownPackName,
    entryPath: string,
  ): Promise<{ entryName: string; data: Uint8Array } | null> => {
    try {
      const loaded = await readQualifiedPackAsset(assetsDir, candidatePack, entryPath);
      if (!loaded.crcOk) {
        throw new Error(`CRC-32 mismatch for ${candidatePack}:${loaded.entryName}`);
      }
      return { entryName: loaded.entryName, data: loaded.data };
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Asset not found")) return null;
      throw err;
    }
  };

  let spritePack: KnownPackName | null = null;
  let resolvedSpriteName = spritePathNorm;
  let layerMode: ObjectTableLayerMode = "single";
  let aligned: DecodedAlignedSpriteFrames | null = null;

  for (const candidatePack of searchOrder) {
    const idxPath = join(assetsDir, `${candidatePack}.idx`);
    if (!existsSync(idxPath)) continue;
    const direct = await tryLoadOptional(candidatePack, spritePathNorm);
    if (direct) {
      spritePack = candidatePack;
      resolvedSpriteName = direct.entryName;
      layerMode = "single";
      const spriteRaw = resolvedSpriteName.includes("_mm") ? decompressMinimap(direct.data) : direct.data;
      aligned = decodeSpriteV2AlignedFrames(spriteRaw);
      break;
    }
    // CA.exe CDataI16Character::sub_61EE6C (`off_8C6D18` = ["LayerStatic", "LayerAdjust"]):
    // characters, AvatarDeco cosmetics, and EmoTE emotes split base & team-colored layers.
    const [staticLayer, adjustLayer] = await Promise.all([
      tryLoadOptional(candidatePack, `${spritePathNorm}LayerStatic`),
      tryLoadOptional(candidatePack, `${spritePathNorm}LayerAdjust`),
    ]);
    if (staticLayer || adjustLayer) {
      spritePack = candidatePack;
      resolvedSpriteName = staticLayer && adjustLayer
        ? `${spritePathNorm}Layer{Static,Adjust}`
        : (staticLayer?.entryName ?? adjustLayer!.entryName);
      layerMode = staticLayer && adjustLayer ? "layered" : staticLayer ? "static-only" : "adjust-only";
      aligned = compositeLayeredSpriteV2AlignedFrames(
        staticLayer ? staticLayer.data : null,
        adjustLayer ? adjustLayer.data : null,
        playerColor,
      );
      break;
    }
  }
  if (!spritePack || !aligned) {
    throw new Error(
      `Sprite ${JSON.stringify(spritePathNorm)} (or LayerStatic/LayerAdjust pair) referenced by ${leaf.name} [${chosen.name}] not found in available packs`,
    );
  }
  const emptyCanvas = new Uint8Array(aligned.width * aligned.height * 4);
  const sourceSteps =
    chosen.steps.length > 0
      ? chosen.steps
      : aligned.frames.map((_, idx) => ({ frameIndex: idx, delayTicks: 4 }));
  let hasHoldSentinel = false;
  const steps: ResolvedObjectTableStep[] = sourceSteps.map((st, stepIndex) => {
    const isHold = st.delayTicks <= 0;
    if (isHold) hasHoldSentinel = true;
    const rawMs = isHold ? holdMs : st.delayTicks * tickMs;
    const delayMs = Math.max(1, Math.min(65535, Math.trunc(rawMs)));
    const rgba =
      st.frameIndex >= 0 && st.frameIndex < aligned.frames.length
        ? aligned.frames[st.frameIndex]!
        : emptyCanvas;
    return {
      stepIndex,
      frameIndex: st.frameIndex,
      delayTicks: st.delayTicks,
      delayMs,
      isHoldSentinel: isHold,
      rgba,
    };
  });

  return {
    pack,
    objectTableEntry,
    leafName: leaf.name,
    availableStates,
    stateName: chosen.name,
    spritePack,
    spritePath: resolvedSpriteName,
    layerMode,
    colorIndex: playerColor.index,
    colorName: playerColor.name,
    width: aligned.width,
    height: aligned.height,
    anchorX: aligned.anchorX,
    anchorY: aligned.anchorY,
    tickMs,
    defaultLoopCount: hasHoldSentinel ? 1 : 0,
    steps,
  };
}

/**
 * Resolve an embedded `ObjectTable` entry inside a nested `PACK0001` archive (e.g.
 * `CharTE:IDDX/A06_20_0005!ObjectTable/A06_20_0005`) into `hotX`/`hotY`-aligned dual-layer
 * RGBA8888 frames, loading & HLS-tinting its co-packaged `LayerStatic` + `LayerAdjust` sprites.
 */
export async function resolvePack0001ObjectTableAnimation(
  assetsDir: string,
  pack: KnownPackName,
  outerEntryName: string,
  innerObjectTableName: string,
  options: {
    state?: string;
    tickMs?: number;
    holdMs?: number;
    color?: number | string;
  } = {},
): Promise<ResolvedObjectTableAnimation> {
  const playerColor = resolveBnbPlayerColor(options.color);
  const tickMs = options.tickMs ?? BNB_ANIM_TICK_MS;
  if (!Number.isInteger(tickMs) || tickMs < 1 || tickMs > 1000) {
    throw new Error(`Invalid tickMs: ${tickMs} (expected 1..1000)`);
  }
  const holdMs = options.holdMs ?? 500;
  if (!Number.isInteger(holdMs) || holdMs < 1 || holdMs > 65535) {
    throw new Error(`Invalid holdMs: ${holdMs} (expected 1..65535)`);
  }
  const outer = await readQualifiedPackAsset(assetsDir, pack, outerEntryName);
  if (!outer.crcOk) {
    throw new Error(`CRC-32 mismatch for outer archive ${pack}:${outer.entryName}`);
  }
  const innerPack = parsePack0001(outer.data, pack === "Fx" ? PACK_KEY_FX : PACK_KEY_TE);
  const normInner = innerObjectTableName.replace(/\\/g, "/").replace(/^\/+/, "");
  const otEntry = innerPack.index.byLowerName.get(normInner.toLowerCase());
  if (!otEntry) {
    throw new Error(`Inner ObjectTable not found in ${pack}:${outer.entryName}: ${normInner}`);
  }
  const otPlain = decryptPackEntry(
    innerPack.idd.subarray(otEntry.offset, otEntry.offset + otEntry.size),
    otEntry.key,
  );
  if (!verifyPackEntryCrc(otPlain, otEntry).ok) {
    throw new Error(`CRC-32 mismatch for ${pack}:${outer.entryName}!${otEntry.name}`);
  }
  const parsedOt = parseAllObjectTableLeaves(otPlain);
  const leaf = parsedOt.leaves[0];
  if (!leaf || leaf.states.length === 0) {
    throw new Error(`Inner ObjectTable ${pack}:${outer.entryName}!${otEntry.name} has 0 states`);
  }
  const availableStates = leaf.states.map((s) => s.name);
  let chosen = leaf.states[0]!;
  if (options.state !== undefined && options.state.trim() !== "") {
    const q = options.state.trim().toLowerCase();
    const exact = leaf.states.find((s) => s.name.toLowerCase() === q);
    if (exact) {
      chosen = exact;
    } else {
      const partial = leaf.states.filter((s) => s.name.toLowerCase().includes(q));
      if (partial.length === 1) chosen = partial[0]!;
      else if (partial.length > 1) {
        throw new Error(
          `Ambiguous --state ${JSON.stringify(options.state)} on ${leaf.name}; matches: ${partial.map((s) => s.name).join(", ")}`,
        );
      } else {
        throw new Error(
          `State ${JSON.stringify(options.state)} not found on ${leaf.name}; available: ${availableStates.join(", ")}`,
        );
      }
    }
  }
  const spritePathNorm = chosen.spritePath.replace(/\\/g, "/").replace(/^\/+/, "");
  const readInnerOpt = (p: string): { name: string; data: Uint8Array } | null => {
    const ent = innerPack.index.byLowerName.get(p.toLowerCase());
    if (!ent) return null;
    const data = decryptPackEntry(innerPack.idd.subarray(ent.offset, ent.offset + ent.size), ent.key);
    if (!verifyPackEntryCrc(data, ent).ok) {
      throw new Error(`CRC-32 mismatch for ${pack}:${outer.entryName}!${ent.name}`);
    }
    return { name: ent.name, data };
  };
  let resolvedSpriteName = spritePathNorm;
  let layerMode: ObjectTableLayerMode = "single";
  let aligned: DecodedAlignedSpriteFrames | null = null;
  const direct = readInnerOpt(spritePathNorm);
  if (direct) {
    resolvedSpriteName = `${outer.entryName}!${direct.name}`;
    aligned = decodeSpriteV2AlignedFrames(direct.data);
  } else {
    const staticL = readInnerOpt(`${spritePathNorm}LayerStatic`);
    const adjustL = readInnerOpt(`${spritePathNorm}LayerAdjust`);
    if (staticL || adjustL) {
      layerMode = staticL && adjustL ? "layered" : staticL ? "static-only" : "adjust-only";
      resolvedSpriteName =
        staticL && adjustL
          ? `${outer.entryName}!${spritePathNorm}Layer{Static,Adjust}`
          : `${outer.entryName}!${(staticL ?? adjustL)!.name}`;
      aligned = compositeLayeredSpriteV2AlignedFrames(
        staticL ? staticL.data : null,
        adjustL ? adjustL.data : null,
        playerColor,
      );
    }
  }
  if (!aligned) {
    throw new Error(
      `Inner sprite ${JSON.stringify(spritePathNorm)} referenced by ${outer.entryName}!${otEntry.name} [${chosen.name}] not found inside PACK0001`,
    );
  }
  const emptyCanvas = new Uint8Array(aligned.width * aligned.height * 4);
  const sourceSteps =
    chosen.steps.length > 0
      ? chosen.steps
      : aligned.frames.map((_, idx) => ({ frameIndex: idx, delayTicks: 4 }));
  let hasHoldSentinel = false;
  const steps: ResolvedObjectTableStep[] = sourceSteps.map((st, stepIndex) => {
    const isHold = st.delayTicks <= 0;
    if (isHold) hasHoldSentinel = true;
    const rawMs = isHold ? holdMs : st.delayTicks * tickMs;
    const delayMs = Math.max(1, Math.min(65535, Math.trunc(rawMs)));
    const rgba =
      st.frameIndex >= 0 && st.frameIndex < aligned.frames.length
        ? aligned.frames[st.frameIndex]!
        : emptyCanvas;
    return { stepIndex, frameIndex: st.frameIndex, delayTicks: st.delayTicks, delayMs, isHoldSentinel: isHold, rgba };
  });
  return {
    pack,
    objectTableEntry: `${outer.entryName}!${otEntry.name}`,
    leafName: leaf.name,
    availableStates,
    stateName: chosen.name,
    spritePack: pack,
    spritePath: resolvedSpriteName,
    layerMode,
    colorIndex: playerColor.index,
    colorName: playerColor.name,
    width: aligned.width,
    height: aligned.height,
    anchorX: aligned.anchorX,
    anchorY: aligned.anchorY,
    tickMs,
    defaultLoopCount: hasHoldSentinel ? 1 : 0,
    steps,
  };
}

/**
 * Tile an array of equal-sized RGBA8888 frames into a grid sprite sheet (used for
 * `ObjectTable` state step-sequence sheets).
 */
export function composeAlignedFramesToSheet(
  cellWidth: number,
  cellHeight: number,
  frames: readonly Uint8Array[],
  colsOpt?: number,
): { width: number; height: number; cols: number; rows: number; rgba: Uint8Array } {
  if (frames.length === 0) {
    throw new Error("Cannot build sprite sheet from 0 frames");
  }
  if (
    !Number.isInteger(cellWidth) ||
    !Number.isInteger(cellHeight) ||
    cellWidth < 1 ||
    cellHeight < 1 ||
    cellWidth * cellHeight > MAX_SCALED_PIXELS
  ) {
    throw new RangeError(`Invalid sprite sheet cell size: ${cellWidth}x${cellHeight} (expected integers >= 1, area <= ${MAX_SCALED_PIXELS} px)`);
  }
  if (colsOpt !== undefined && (!Number.isInteger(colsOpt) || colsOpt < 1)) {
    throw new RangeError(`Invalid --cols grid size: ${colsOpt} (expected an integer >= 1)`);
  }
  const cols = Math.max(
    1,
    Math.min(frames.length, colsOpt ?? Math.ceil(Math.sqrt(frames.length))),
  );
  const rows = Math.ceil(frames.length / cols);
  const width = cols * cellWidth;
  const height = rows * cellHeight;
  // Fail with a clear error instead of an opaque typed-array-length overflow / multi-GB allocation
  // when callers pass an extreme grid (e.g. `--cols 256` on gigantic aligned frames).
  if (width * height > MAX_SCALED_PIXELS) {
    throw new RangeError(`Sprite sheet exceeds pixel budget: ${width}x${height} (max ${MAX_SCALED_PIXELS} px)`);
  }
  const rgba = new Uint8Array(width * height * 4);
  const rowBytes = cellWidth * 4;
  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i]!;
    const cx = (i % cols) * cellWidth;
    const cy = Math.floor(i / cols) * cellHeight;
    for (let y = 0; y < cellHeight; y++) {
      const srcOff = y * rowBytes;
      const dstOff = ((cy + y) * width + cx) * 4;
      rgba.set(fr.subarray(srcOff, srcOff + rowBytes), dstOff);
    }
  }
  return { width, height, cols, rows, rgba };
}

export interface ExportedMapCatalogEntry {
  id: number;
  code: number;
  themeType: number;
  name: string;
  desc: string;
  fileName: string;
  themeFile: string;
  rgbColor: number;
  modeFlags: number;
  minPlayers: number;
  maxPlayers: number;
  fxMapIdx: number;
}

export interface BuildMapCatalogOptions {
  /** Built-in default maps used to preserve canonical IDs/names/themes and filter `--exclude-defaults`. */
  defaultMaps?: readonly ExportedMapCatalogEntry[];
  /** Omit maps whose `fileName` already appears in `defaultMaps` (ideal for `BNB_CONFIG_FILE` `extraMaps`). */
  excludeDefaults?: boolean;
  /** Starting numeric map `id` assigned to non-default maps (default `100`). */
  startId?: number;
}

export interface BuildMapCatalogResult {
  totalFxMaps: number;
  exportedCount: number;
  defaultMatches: number;
  maps: ExportedMapCatalogEntry[];
}

/**
 * Scan every `Map/` entry in `Fx.idx` + `Fx.idd(.zip)` in a single streaming pass (never writing `Fx.idd`)
 * and build verified `BNB_CONFIG_FILE` `extraMaps`-compatible catalog entries with exact `fxMapIdx` & dimensions.
 */
export async function buildFullMapCatalogFromAssets(
  assetsDir: string,
  options: BuildMapCatalogOptions = {},
): Promise<BuildMapCatalogResult> {
  const fxIdxPath = join(assetsDir, "Fx.idx");
  if (!existsSync(fxIdxPath)) {
    throw new Error(`Missing Fx.idx in ${assetsDir}`);
  }
  const fxIdx = parsePackIndex(new Uint8Array(readFileCappedSync(fxIdxPath, MAX_PACK_INDEX_BYTES, "Fx.idx")), PACK_KEY_FX);
  const mapEntries = fxIdx.entries.filter((e) => e.name.toLowerCase().startsWith("map/"));

  // Build available Fx Theme basenames for clean prefix matching.
  const themeByLower = new Map<string, string>();
  for (const e of fxIdx.entries) {
    if (e.name.toLowerCase().startsWith("theme/")) {
      const rest = e.name.slice(6);
      const base = rest.split("/")[0]?.trim();
      if (base && !themeByLower.has(base.toLowerCase())) {
        themeByLower.set(base.toLowerCase(), base);
      }
    }
  }

  const defaults = options.defaultMaps ?? [];
  const defaultByFile = new Map<string, ExportedMapCatalogEntry>();
  const defaultByPrefix = new Map<string, ExportedMapCatalogEntry>();
  const usedIds = new Set<number>();
  for (const dm of defaults) {
    defaultByFile.set(dm.fileName.toLowerCase(), dm);
    usedIds.add(dm.id);
    const pref = dm.fileName.replace(/[0-9_]+.*$/, "").toLowerCase();
    if (pref && !defaultByPrefix.has(pref)) defaultByPrefix.set(pref, dm);
  }

  const hasData = existsSync(join(assetsDir, "Fx.idd")) || existsSync(join(assetsDir, "Fx.idd.zip"));
  const rawBlobs = hasData ? await readPackEntriesRaw(assetsDir, "Fx", mapEntries) : null;

  let nextId = Math.max(1, Math.floor(options.startId ?? 100));
  const allocateId = (): number => {
    while (usedIds.has(nextId)) nextId++;
    const id = nextId++;
    usedIds.add(id);
    return id;
  };

  let defaultMatches = 0;
  const maps: ExportedMapCatalogEntry[] = [];
  for (let fxMapIdx = 0; fxMapIdx < mapEntries.length; fxMapIdx++) {
    const entry = mapEntries[fxMapIdx]!;
    const fileName = entry.name.slice(4);
    if (!fileName || fileName.length > 128) continue;
    const lowFile = fileName.toLowerCase();
    const existing = defaultByFile.get(lowFile);
    if (existing) {
      defaultMatches++;
      if (options.excludeDefaults) continue;
      maps.push({
        id: existing.id,
        code: existing.code,
        themeType: existing.themeType,
        name: existing.name,
        desc: existing.desc,
        fileName,
        themeFile: existing.themeFile,
        rgbColor: existing.rgbColor,
        modeFlags: existing.modeFlags,
        minPlayers: existing.minPlayers,
        maxPlayers: existing.maxPlayers,
        fxMapIdx,
      });
      continue;
    }

    let hdr: ParsedMapHeader | null = null;
    if (rawBlobs && rawBlobs[fxMapIdx]) {
      const dec = decryptPackEntry(rawBlobs[fxMapIdx]!, entry.key);
      hdr = parseMapHeader(dec);
    }
    const alphaPrefix = fileName.replace(/[^A-Za-z].*$/, "").toLowerCase();
    const peer = defaultByPrefix.get(alphaPrefix);
    const matchedTheme = themeByLower.get(alphaPrefix) ?? peer?.themeFile ?? "Village";
    const id = allocateId();
    const minPlayers = 1;
    const rawMax = hdr?.effectiveMaxPlayers ?? 8;
    const maxPlayers = Math.max(minPlayers, Math.min(10, rawMax >= 1 ? rawMax : 8));
    const desc = hdr ? `${hdr.width}x${hdr.height} (${hdr.spawnCount} spawns)` : fileName;

    maps.push({
      id,
      code: id & 0xffff,
      themeType: peer?.themeType ?? 0,
      name: fileName.slice(0, 64),
      desc: desc.slice(0, 256),
      fileName,
      themeFile: matchedTheme.slice(0, 128),
      rgbColor: peer?.rgbColor ?? 0xffffff,
      modeFlags: peer?.modeFlags ?? 1,
      minPlayers,
      maxPlayers,
      fxMapIdx,
    });
  }

  return {
    totalFxMaps: mapEntries.length,
    exportedCount: maps.length,
    defaultMatches,
    maps,
  };
}
