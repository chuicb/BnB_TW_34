/**
 * Phase 231: lcov DA:0 triage part 3 — synthetic corrupt-pack fixtures & CLI guard arms.
 *
 * Covers the failure/entry-guard arms of the pack/zip/binary parsers and the admin CLI
 * exporters that the happy-path real-asset suite never reaches: corrupt `.idx`/`.idd`/`.zip`
 * fixtures, out-of-bounds slices, truncated containers, pre-pack flag guards and CRC-mismatch
 * throws. Everything here is either a hand-built buffer or a tiny synthetic tmpdir fixture —
 * no official asset is modified, no network/socket is touched, and no official operational
 * data is invented (fixtures are throwaway synthetic structures, not reconstructed real data).
 *
 * Note: several DA:0 arms (e.g. `validateFontFftBounds` inner plane/block re-checks) are
 * unreachable defense-in-depth — the underlying `parseLegacyFontFftBlocks`/`parseFontFftHeader`
 * already enforce the same bounds, so the outer arms can never fire. Those stay untested and
 * are documented as dead defense code in docs/inventory.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync, deflateSync } from "node:zlib";
import {
  buildFullMapCatalogFromAssets,
  composeAlignedFramesToSheet,
  encryptPackIndex,
  inspectClientAssets,
  listPackAssets,
  loadMapDestructibleGridsFromAssets,
  MAX_FFT_TEXT_CODE_UNITS,
  PACK_KEY_FX,
  PACK_KEY_TE,
  parseAllObjectTableLeaves,
  parseBomberAttr,
  parseFxLangIstf,
  parseItemAttr,
  parseLegacyFontFftBlocks,
  parseMapBinary,
  parseMapGroup,
  parseMapHeader,
  parseObjectTableIndex,
  parsePack0001,
  parsePackIndex,
  parseTileInfoList,
  parseFontFftHeader,
  readPack0001Entry,
  readPackEntriesRaw,
  readPackEntryRaw,
  readQualifiedPackAsset,
  readZipMemberSlice,
  readZipMemberSlices,
  renderFftTextToRgba,
  renderMapAnimatedFromAssets,
  renderMapTexturedFromAssets,
  resolveObjectTableAnimation,
  resolvePack0001ObjectTableAnimation,
  validateJpegStructure,
  validateOggPagesCrc,
  resolveObjectTableLeafFromAssets,
  type PackIndexEntry,
} from "../src/crypto/packArchive.ts";
import {
  runAdminCommand,
  runCliEntry,
  runExportAsset,
  runExportMapCatalog,
  runInspectAssets,
  runListAssets,
  runRenderFont,
} from "../src/tools/adminCli.ts";
import { GameDatabase, PERMANENT_BAN_SENTINEL_MS } from "../src/db/database.ts";
import { MAX_ASSET_FILE_BYTES, MAX_PACK_INDEX_BYTES } from "../src/util/file.ts";

const REPO_ROOT = join(import.meta.dir, "..", "..");

const tmpDirs: string[] = [];
const freshTmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "bnb-da0-"));
  tmpDirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

const concatBytes = (parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
};

const pushU32 = (parts: number[], v: number): void => {
  parts.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
};

/** Build a v15 (`w0 == 0`) encrypted pack index from plain entries. */
function buildIdxV15(
  entries: Array<{ name: string; offset: number; size: number; key: number; crc: number }>,
  key: number,
): Uint8Array {
  const enc = new TextEncoder();
  const parts: number[] = [];
  pushU32(parts, 0);
  pushU32(parts, 15);
  pushU32(parts, entries.length);
  for (const e of entries) {
    const nb = enc.encode(e.name);
    pushU32(parts, nb.length);
    for (const b of nb) parts.push(b);
    pushU32(parts, e.offset);
    pushU32(parts, e.size);
    pushU32(parts, e.key);
    pushU32(parts, e.crc);
  }
  return encryptPackIndex(new Uint8Array(parts), key);
}

/** Minimal valid modern (ver >= 1000) Map/* binary header + one spawn point. */
function mkMapBinary(spawnCount = 1): Uint8Array {
  const headerDwords = 19;
  const buf = new Uint8Array(headerDwords * 4 + spawnCount * 8 + 4);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, 1000, true); // version
  dv.setUint32(4, 2, true); // teamCount
  dv.setUint32(8, 1, true); // perTeam
  dv.setUint32(12, 4, true); // width
  dv.setUint32(16, 3, true); // height
  dv.setUint32(20, spawnCount, true); // spawnCount
  dv.setUint32(40, 60_000, true); // extraTimerMs
  dv.setUint32(44, 300_000, true); // hurryUpMs
  dv.setUint32(48, 0, true); // suddenDeathMs
  const pos = headerDwords * 4;
  for (let i = 0; i < spawnCount; i++) {
    dv.setUint32(pos + i * 8, i, true);
    dv.setUint32(pos + i * 8 + 4, 0, true);
  }
  dv.setUint32(pos + spawnCount * 8, 0, true); // extraCount
  return buf;
}

/** Build an `.idx`/`.idd` pair for a pack. Payloads are stored unencrypted at `key = 0, crc = 0` unless specified. */
function buildPackFixture(
  packKey: number,
  entries: Array<{ name: string; payload: Uint8Array; key?: number; crc?: number }>,
): { idxBytes: Uint8Array; iddBytes: Uint8Array } {
  const iddParts: Uint8Array[] = [];
  let offset = 0;
  const meta: Array<{ name: string; offset: number; size: number; key: number; crc: number }> = [];
  for (const e of entries) {
    iddParts.push(e.payload);
    meta.push({ name: e.name, offset, size: e.payload.length, key: e.key ?? 0, crc: e.crc ?? 0 });
    offset += e.payload.length;
  }
  return { idxBytes: buildIdxV15(meta, packKey), iddBytes: concatBytes(iddParts) };
}

/** Build a minimal one-member ZIP (STORE or DEFLATE) that `locateZipMember` accepts. CRC is left 0 (the reader never checks member CRCs). */
function buildZip(members: Array<{ name: string; data: Uint8Array; method: 0 | 8 | 99 }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const m of members) {
    const nameBytes = enc.encode(m.name);
    const comp = m.method === 8 ? new Uint8Array(deflateRawSync(m.data)) : m.data;
    const lh = new Uint8Array(30 + nameBytes.length);
    const dv = new DataView(lh.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true); // version needed
    dv.setUint16(6, 0, true); // flags
    dv.setUint16(8, m.method, true);
    dv.setUint16(10, 0, true); // mod time
    dv.setUint16(12, 0x21, true); // mod date (1980-01-01)
    dv.setUint32(14, 0, true); // crc (unchecked by reader)
    dv.setUint32(18, comp.length, true);
    dv.setUint32(22, m.data.length, true);
    dv.setUint16(26, nameBytes.length, true);
    dv.setUint16(28, 0, true); // extra len
    lh.set(nameBytes, 30);
    localParts.push(lh, comp);
    const cd = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cd.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true); // version made by
    cdv.setUint16(6, 20, true); // version needed
    cdv.setUint16(8, 0, true); // flags
    cdv.setUint16(10, m.method, true);
    cdv.setUint16(12, 0, true); // mod time
    cdv.setUint16(14, 0x21, true); // mod date
    cdv.setUint32(16, 0, true); // crc
    cdv.setUint32(20, comp.length, true);
    cdv.setUint32(24, m.data.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint16(30, 0, true); // extra len
    cdv.setUint16(32, 0, true); // comment len
    cdv.setUint16(34, 0, true); // disk start
    cdv.setUint16(36, 0, true); // internal attrs
    cdv.setUint32(38, 0, true); // external attrs
    cdv.setUint32(42, offset, true); // local header offset
    cd.set(nameBytes, 46);
    centralParts.push(cd);
    offset += lh.length + comp.length;
  }
  const cdStart = offset;
  const cdSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true); // disk number
  edv.setUint16(6, 0, true); // central dir disk
  edv.setUint16(8, members.length, true);
  edv.setUint16(10, members.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, cdStart, true);
  edv.setUint16(20, 0, true); // comment len
  return concatBytes([...localParts, ...centralParts, eocd]);
}

/** Hand-built PACK0001 nested archive around one PACK_KEY_TE `.idx` entry and one `.idd` payload. */
function mkPack0001(innerName = "foo/bar", innerIdd = new TextEncoder().encode("HELLO_INNER")): Uint8Array {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(innerName);
  const idxPlainLen = 12 + 4 + nameBytes.length + 16;
  const idxPlain = new Uint8Array(idxPlainLen);
  const idv = new DataView(idxPlain.buffer);
  idv.setUint32(0, 0, true);
  idv.setUint32(4, 15, true);
  idv.setUint32(8, 1, true);
  idv.setUint32(12, nameBytes.length, true);
  idxPlain.set(nameBytes, 16);
  idv.setUint32(16 + nameBytes.length + 4, innerIdd.length, true); // size (offset/key/crc stay 0)
  const c1 = deflateSync(encryptPackIndex(idxPlain, PACK_KEY_TE));
  const c2 = deflateSync(innerIdd);
  const p01 = new Uint8Array(8 + 8 + c1.length + 8 + c2.length);
  p01.set(enc.encode("PACK0001"), 0);
  const pdv = new DataView(p01.buffer);
  pdv.setUint32(8, c1.length, true);
  pdv.setUint32(12, idxPlain.length, true);
  p01.set(c1, 16);
  pdv.setUint32(16 + c1.length, c2.length, true);
  pdv.setUint32(20 + c1.length, innerIdd.length, true);
  p01.set(c2, 24 + c1.length);
  return p01;
}

const mkEntry = (name: string, offset: number, size: number, key = 0, crc = 0): PackIndexEntry => ({
  name,
  offset,
  size,
  key,
  crc,
});

describe("Phase 231: pack index & binary parser guard arms", () => {
  test("parsePackIndex rejects an oversized buffer and a too-short buffer", () => {
    expect(() => parsePackIndex(new Uint8Array(MAX_PACK_INDEX_BYTES + 1), PACK_KEY_FX)).toThrow(RangeError);
    expect(() => parsePackIndex(new Uint8Array(3), PACK_KEY_FX)).toThrow(/too short/);
  });

  test("parsePackIndex rejects absurd entry counts (v0 and v15)", () => {
    // v0: w0 is the entry count directly
    const v0 = encryptPackIndex(new Uint8Array([0xff, 0xff, 0xff, 0x7f]), PACK_KEY_FX);
    expect(() => parsePackIndex(v0, PACK_KEY_FX)).toThrow(/entry count .* exceeds buffer capacity/);
    // v15: w0 = 0, ver = 15, count = 0xffffff
    const v15 = encryptPackIndex(new Uint8Array([0, 0, 0, 0, 15, 0, 0, 0, 0xff, 0xff, 0xff, 0x7f]), PACK_KEY_FX);
    expect(() => parsePackIndex(v15, PACK_KEY_FX)).toThrow(/entry count .* exceeds buffer capacity/);
  });

  test("parsePackIndex rejects zero and oversized name lengths", () => {
    const build = (nameLen: number): Uint8Array => {
      const parts: number[] = [];
      pushU32(parts, 1); // count = 1
      pushU32(parts, nameLen);
      parts.push(0x41); // one name byte ('A')
      for (let i = 0; i < 13; i++) parts.push(0); // meta bytes so capacity >= 1
      return encryptPackIndex(new Uint8Array(parts), PACK_KEY_FX);
    };
    expect(() => parsePackIndex(build(0), PACK_KEY_FX)).toThrow(/Invalid pack entry name length 0/);
    expect(() => parsePackIndex(build(0x81), PACK_KEY_FX)).toThrow(/Invalid pack entry name length 129/);
  });

  test("parsePackIndex rejects a truncated trailing entry", () => {
    const parts: number[] = [];
    pushU32(parts, 1); // count = 1
    pushU32(parts, 10); // nameLen = 10 (< 0x80)
    for (const b of new TextEncoder().encode("Short")) parts.push(b); // only 5 of the promised 10 name bytes
    for (let i = 0; i < 8; i++) parts.push(0); // keep capacity >= 1 so we reach the truncation arm
    expect(() => parsePackIndex(encryptPackIndex(new Uint8Array(parts), PACK_KEY_FX), PACK_KEY_FX)).toThrow(
      /truncated at entry 0/,
    );
  });

  test("parseObjectTableIndex rejects short/garbage buffers", () => {
    expect(() => parseObjectTableIndex(new Uint8Array(2))).toThrow(/too short/);
    const count = new Uint8Array(4);
    new DataView(count.buffer).setUint32(0, 0x0fffffff, true);
    expect(() => parseObjectTableIndex(count)).toThrow(/exceeds buffer capacity/);
    // count=1, nameLen=0 (buffer padded to capacity 1)
    const badName = new Uint8Array(13);
    const bdv = new DataView(badName.buffer);
    bdv.setUint32(0, 1, true); // count = 1
    bdv.setUint32(4, 0, true); // nameLen = 0
    expect(() => parseObjectTableIndex(badName)).toThrow(/Invalid ObjectTable name length 0/);
    // count=1, nameLen=1, name='A', offset far beyond the buffer
    const badOff = new Uint8Array(13);
    const dv = new DataView(badOff.buffer);
    dv.setUint32(0, 1, true);
    dv.setUint32(4, 1, true);
    badOff[8] = 0x41;
    dv.setInt32(9, 0x7fff0000, true);
    expect(() => parseObjectTableIndex(badOff)).toThrow(/Invalid ObjectTable offset/);
  });

  test("parseBomberAttr rejects a zero name length", () => {
    const buf = new Uint8Array(48); // count capacity fine; nameLen (first dword) == 0
    expect(() => parseBomberAttr(buf)).toThrow(/Invalid BomberAttr name length 0/);
  });

  test("parseItemAttr rejects invalid ship name and drop sprite/icon lengths", () => {
    // shipCount = 1, ship nameLen = 0
    const ship = new Uint8Array(20);
    const sdv = new DataView(ship.buffer);
    sdv.setUint32(8, 1, true); // shipCount = 1
    // id (12) = 0, nameLen (16) = 0
    expect(() => parseItemAttr(ship)).toThrow(/Invalid ItemAttr ship name length 0/);

    // shipCount = 0, then an items section with spriteLen = 0
    const sprite = new Uint8Array(16);
    const spriteDv = new DataView(sprite.buffer);
    spriteDv.setUint32(8, 0, true); // shipCount = 0
    // spriteLen (12) = 0
    expect(() => parseItemAttr(sprite)).toThrow(/Invalid ItemAttr drop sprite length 0/);

    // shipCount = 0, spriteLen valid, iconLen = 0
    const icon = new Uint8Array(24);
    const iconDv = new DataView(icon.buffer);
    iconDv.setUint32(8, 0, true); // shipCount = 0
    iconDv.setUint32(12, 2, true); // spriteLen = 2
    icon.set([0x61, 0x62], 16); // "ab"
    // iconLen (at 18) = 0
    expect(() => parseItemAttr(icon)).toThrow(/Invalid ItemAttr drop icon length 0/);
  });

  test("parseMapGroup rejects bad name/map lengths and trailing garbage", () => {
    // groupCount = 1, nameLen = 0
    const g0 = new Uint8Array(8);
    new DataView(g0.buffer).setUint32(0, 1, true); // groupCount = 1
    expect(() => parseMapGroup(g0)).toThrow(/Invalid MapGroup 0 name length 0/);

    // groupCount = 1, nameLen valid ("G"), mapCount = 1, map length 0
    const map0 = new Uint8Array(17);
    const mdv = new DataView(map0.buffer);
    mdv.setUint32(0, 1, true); // groupCount = 1
    mdv.setUint32(4, 1, true); // nameLen = 1
    map0[8] = 0x47; // "G"
    mdv.setUint32(9, 1, true); // mapCount = 1
    // mLen (at 13) = 0
    expect(() => parseMapGroup(map0)).toThrow(/Invalid MapGroup G map length 0/);

    // valid empty group (mapCount = 0) followed by one junk byte -> trailing bytes arm
    const trailing = new Uint8Array(14);
    const tdv = new DataView(trailing.buffer);
    tdv.setUint32(0, 1, true); // groupCount = 1
    tdv.setUint32(4, 1, true); // nameLen = 1
    trailing[8] = 0x47; // "G"
    tdv.setUint32(9, 0, true); // mapCount = 0
    trailing[13] = 0x00; // unexpected trailing byte
    expect(() => parseMapGroup(trailing)).toThrow(/unexpected trailing bytes/);
  });

  test("parseMapHeader rejects a truncated binary and a truncated modern header", () => {
    expect(() => parseMapHeader(new Uint8Array(67))).toThrow(/too short/);
    const shortModern = new Uint8Array(70);
    new DataView(shortModern.buffer).setUint32(0, 1000, true); // modern -> needs >= 80 B
    expect(() => parseMapHeader(shortModern)).toThrow(/Map header truncated/);
  });

  test("parsePack0001 rejects bad magic, tiny buffers, cap violations and chunk mismatch", () => {
    expect(() => parsePack0001(new Uint8Array(10))).toThrow(/buffer too short/);
    const badMagic = new Uint8Array(64);
    badMagic.set(new TextEncoder().encode("PACK0002"), 0);
    expect(() => parsePack0001(badMagic)).toThrow(/Invalid PACK0001 magic/);

    // Tiny maxUncompBytes -> idx cap arm
    expect(() => parsePack0001(mkPack0001(), PACK_KEY_TE, 4)).toThrow(/idx uncompressed size .* exceeds cap/);
    // Declared idd uncompressed size > cap while idx still fits
    const p01 = mkPack0001();
    const idxUncomp = new DataView(p01.buffer, 16 - 8, 8).getUint32(4, true); // bytes 12..15 = idxUncompressedSize
    new DataView(p01.buffer).setUint32(20 + new DataView(p01.buffer).getUint32(8, true), 0x7fffffff, true); // iddUncompressedSize
    expect(() => parsePack0001(p01, PACK_KEY_TE, idxUncomp + 1)).toThrow(/idd uncompressed size .* exceeds cap/);
    // Truncated trailing idd chunk -> chunk size mismatch arm
    const p01b = mkPack0001().subarray(0, mkPack0001().length - 1);
    expect(() => parsePack0001(p01b, PACK_KEY_TE)).toThrow(/idd chunk size mismatch/);
  });

  test("readPack0001Entry returns null for unknown entries and decrypted bytes for known ones", () => {
    const parsed = parsePack0001(mkPack0001(), PACK_KEY_TE);
    expect(readPack0001Entry(parsed, "nope/missing")).toBeNull();
    expect(new TextDecoder().decode(readPack0001Entry(parsed, "foo/bar")!)).toBe("HELLO_INNER");
  });
});

describe("Phase 231: TileInfo / FxLang / legacy-fft / JPEG / Ogg validators", () => {
  test("parseTileInfoList rejects short buffers, bad length prefixes and bad hex", () => {
    expect(() => parseTileInfoList(new Uint8Array(3))).toThrow(/too short/);
    const prefix = new Uint8Array(4);
    new DataView(prefix.buffer).setUint32(0, 99, true); // claims 99 B of XML, buffer holds none
    expect(() => parseTileInfoList(prefix)).toThrow(/exceeds buffer/);

    const xmlBytes = new TextEncoder().encode('<TileInfo><Tile Name="Tile/Ground" Data="abcd" /></TileInfo>');
    const xml = new Uint8Array(4 + xmlBytes.length);
    new DataView(xml.buffer).setUint32(0, xmlBytes.length, true);
    xml.set(xmlBytes, 4);
    expect(() => parseTileInfoList(xml)).toThrow(/hex length 4 != 104/);
  });

  test("parseFxLangIstf rejects short, bad-magic, bad-version and truncated-LCID inputs", () => {
    expect(() => parseFxLangIstf(new Uint8Array(10))).toThrow(/too short/);
    const badMagic = new Uint8Array(16);
    expect(() => parseFxLangIstf(badMagic)).toThrow(/magic mismatch/);
    const v2 = new Uint8Array(16);
    v2.set([0x49, 0x53, 0x54, 0x46], 0); // ISTF
    new DataView(v2.buffer).setUint32(4, 2, true); // unsupported version 2
    expect(() => parseFxLangIstf(v2)).toThrow(/Unsupported FxLang ISTF version/);
    const lcid = new Uint8Array(16);
    lcid.set([0x49, 0x53, 0x54, 0x46], 0);
    const dv = new DataView(lcid.buffer);
    dv.setUint32(4, 1, true); // version 1
    dv.setUint16(10, 0xffff, true); // lcidCount = 65535 -> header truncated
    expect(() => parseFxLangIstf(lcid)).toThrow(/LCID header truncated/);
  });

  test("parseLegacyFontFftBlocks rejects short buffers, truncated trailing bytes and overflows", () => {
    expect(() => parseLegacyFontFftBlocks(new Uint8Array(4))).toThrow(/too short/);
    // One valid block (1 glyph, 1 B of body) followed by 4 stray trailing bytes
    const buf = new Uint8Array(13);
    const dv = new DataView(buf.buffer);
    dv.setUint16(0, 0x0041, true); // startCp 'A'
    dv.setUint16(2, 0x0041, true); // endCp 'A'
    dv.setUint32(4, 1, true); // glyphHeight = 1
    expect(() => parseLegacyFontFftBlocks(buf)).toThrow(/block header truncated/);
    // Block whose body overflows EOF
    const overflow = new Uint8Array(10);
    const odv = new DataView(overflow.buffer);
    odv.setUint16(0, 0x0041, true); // startCp 'A'
    odv.setUint16(2, 0x0042, true); // endCp 'B' -> 2 glyphs x 4 px x 1 B = 8 B body
    odv.setUint32(4, 4, true); // glyphHeight = 4
    expect(() => parseLegacyFontFftBlocks(overflow)).toThrow(/overflows EOF/);
  });

  test("validateJpegStructure rejects non-SOI, truncated lengths and bogus segment lengths", () => {
    const soi = validateJpegStructure(new Uint8Array([0x01, 0x02, 0x03, 0x04]));
    expect(soi.ok).toBe(false);
    expect(soi.reason).toMatch(/missing SOI marker/);

    const truncated = validateJpegStructure(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x01]));
    expect(truncated.ok).toBe(false);
    expect(truncated.reason).toMatch(/truncated marker length/);

    const badSeg = validateJpegStructure(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x00]));
    expect(badSeg.ok).toBe(false);
    expect(badSeg.reason).toMatch(/invalid segment length/);
  });

  test("validateOggPagesCrc rejects bad sync, truncated lacing/body and CRC mismatches", () => {
    const bad = validateOggPagesCrc(new Uint8Array(64).fill(0x41));
    expect(bad.ok).toBe(false);
    expect(bad.reason).toMatch(/missing OggS sync/);

    const lacing = new Uint8Array(30);
    lacing.set([0x4f, 0x67, 0x67, 0x53, 0], 0);
    lacing[26] = 200; // nSeg = 200 -> runs past EOF
    const badLacing = validateOggPagesCrc(lacing);
    expect(badLacing.ok).toBe(false);
    expect(badLacing.reason).toMatch(/truncated lacing table/);

    const body = new Uint8Array(28);
    body.set([0x4f, 0x67, 0x67, 0x53, 0], 0);
    body[26] = 1;
    body[27] = 99; // one segment claiming 99 bytes, none present
    const badBody = validateOggPagesCrc(body);
    expect(badBody.ok).toBe(false);
    expect(badBody.reason).toMatch(/truncated page body/);

    // Structurally complete page whose CRC field does not match its contents
    const page = new Uint8Array(27);
    page.set([0x4f, 0x67, 0x67, 0x53, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0);
    page[26] = 0; // nSeg = 0 -> pageLen = 27
    const badCrc = validateOggPagesCrc(page);
    expect(badCrc.ok).toBe(false);
    expect(badCrc.failedPages).toBe(1);
    expect(badCrc.reason).toMatch(/CRC mismatch/);
  });

  test("renderFftTextToRgba enforces MAX_FFT_TEXT_CODE_UNITS and honors an explicit background fill", () => {
    const legacyRaw = new Uint8Array(readFileSync(join(REPO_ROOT, "CxDefault.fft")));
    expect(() => renderFftTextToRgba(legacyRaw, "x".repeat(MAX_FFT_TEXT_CODE_UNITS + 1))).toThrow(RangeError);
    const legacy = renderFftTextToRgba(legacyRaw, "A", { bg: [10, 20, 30, 40], outline: null });
    expect(legacy.rgba[0]).toBe(10);
    expect(legacy.rgba[1]).toBe(20);
    expect(legacy.rgba[2]).toBe(30);
    expect(legacy.rgba[3]).toBe(40);
    const uniRaw = new Uint8Array(readFileSync(join(REPO_ROOT, "CxUni.fft")));
    const uni = renderFftTextToRgba(uniRaw, "A", { bg: [50, 60, 70, 80], outline: null });
    expect(uni.rgba[0]).toBe(50);
    expect(uni.rgba[1]).toBe(60);
    expect(uni.rgba[2]).toBe(70);
    expect(uni.rgba[3]).toBe(80);
  });

  test("composeAlignedFramesToSheet rejects an empty frame list and invalid cell sizes", () => {
    expect(() => composeAlignedFramesToSheet(8, 8, [])).toThrow(/0 frames/);
    const frame = new Uint8Array(8 * 8 * 4);
    expect(() => composeAlignedFramesToSheet(0, 8, [frame])).toThrow(RangeError);
    expect(() => composeAlignedFramesToSheet(8, 8, [frame], 0)).toThrow(RangeError);
  });

  test("buildFullMapCatalogFromAssets throws when Fx.idx is missing", async () => {
    const dir = freshTmp();
    await expect(buildFullMapCatalogFromAssets(dir)).rejects.toThrow(/Missing Fx\.idx/);
  });

  test("loadMapDestructibleGridsFromAssets early-returns on missing/empty fixtures", async () => {
    expect((await loadMapDestructibleGridsFromAssets("   ", ["Map/X"])).size).toBe(0);
    const dir = freshTmp(); // no Fx.idx at all
    expect((await loadMapDestructibleGridsFromAssets(dir, ["Map/X"])).size).toBe(0);
    expect((await loadMapDestructibleGridsFromAssets(dir, [])).size).toBe(0);
  });

  test("renderMapAnimatedFromAssets renders Map/Bonus01 frames from real TW v34 assets", async () => {
    const res = await renderMapAnimatedFromAssets(REPO_ROOT, "Map/Bonus01", {
      drawItems: true,
      maxFrames: 2,
    });
    expect(res.frames.length).toBe(2);
    expect(res.fixedItemsDrawn).toBeGreaterThan(0);
    expect(res.animatedItemCount).toBeGreaterThan(0);
  }, 30000);
});

describe("Phase 231: pack read path — synthetic .idx/.idd/.idd.zip fixtures", () => {
  test("readPackEntriesRaw / readPackEntryRaw round-trip through a synthetic .idd", async () => {
    const payload = new TextEncoder().encode("synthetic-idd-payload");
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [{ name: "Etc/Blob", payload }]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const parsed = parsePackIndex(idxBytes, PACK_KEY_FX);
    const entry = parsed.entries[0]!;
    const batch = await readPackEntriesRaw(dir, "Fx", [entry]);
    expect(new TextDecoder().decode(batch[0]!)).toBe("synthetic-idd-payload");
    const single = await readPackEntryRaw(dir, "Fx", entry);
    expect(new TextDecoder().decode(single)).toBe("synthetic-idd-payload");
    expect(entry.offset + entry.size).toBe(iddBytes.length);
  });

  test("readPackEntriesRaw rejects aggregate entry sizes above the read cap", async () => {
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idd"), new Uint8Array(1)); // exists; the cap must fire before any read
    const entry = mkEntry("Etc/Huge", 0, MAX_ASSET_FILE_BYTES - 10);
    await expect(readPackEntriesRaw(dir, "Fx", [entry, entry])).rejects.toThrow(RangeError);
  });

  test("readPackEntriesRaw / readPackEntryRaw throw when neither .idd nor .idd.zip exists", async () => {
    const dir = freshTmp();
    const entry = mkEntry("Etc/Blob", 0, 1);
    await expect(readPackEntriesRaw(dir, "Fx", [entry])).rejects.toThrow(/Neither Fx\.idd nor Fx\.idd\.zip exists/);
    await expect(readPackEntryRaw(dir, "Fx", entry)).rejects.toThrow(/Neither Fx\.idd nor Fx\.idd\.zip exists/);
  });

  test("readPackEntriesRaw rejects entries whose ranges exceed the .idd size", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Etc/Blob", payload: new TextEncoder().encode("tiny") },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    await expect(readPackEntriesRaw(dir, "Fx", [mkEntry("Etc/Blob", 0, iddBytes.length + 1)])).rejects.toThrow(
      /exceeds/,
    );
  });

  test("readZipMemberSlice streams exact slices out of a synthetic DEFLATE zip", async () => {
    const payload = new Uint8Array(1000);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 7) & 0xff;
    const dir = freshTmp();
    const zipPath = join(dir, "Fx.idd.zip");
    writeFileSync(zipPath, buildZip([{ name: "Fx.idd", data: payload, method: 8 }]));

    const head = await readZipMemberSlice(zipPath, "Fx.idd", 0, 100);
    expect([...head]).toEqual([...payload.subarray(0, 100)]);
    const mid = await readZipMemberSlice(zipPath, "Fx.idd", 250, 500);
    expect([...mid]).toEqual([...payload.subarray(250, 750)]);
    await expect(readZipMemberSlice(zipPath, "Fx.idd", 900, 200)).rejects.toThrow(/out of range/);
    await expect(readZipMemberSlice(zipPath, "Nope.bin", 0, 1)).rejects.toThrow(/not found/);

    const slices = await readZipMemberSlices(zipPath, "Fx.idd", [
      { offset: 0, length: 10 },
      { offset: 500, length: 20 },
    ]);
    expect([...slices[0]!]).toEqual([...payload.subarray(0, 10)]);
    expect([...slices[1]!]).toEqual([...payload.subarray(500, 520)]);
    expect(await readZipMemberSlices(zipPath, "Fx.idd", [])).toEqual([]);
    await expect(readZipMemberSlices(zipPath, "Fx.idd", [{ offset: 999, length: 10 }])).rejects.toThrow(
      /out of range/,
    );
  });

  test("readZipMemberSlice handles STORED members and rejects unsupported methods / bad archives", async () => {
    const payload = new TextEncoder().encode("STORED-MEMBER-BYTES-0123456789");
    const dir = freshTmp();
    const storedPath = join(dir, "Stored.zip");
    writeFileSync(storedPath, buildZip([{ name: "M.bin", data: payload, method: 0 }]));
    const slice = await readZipMemberSlice(storedPath, "M.bin", 0, payload.length);
    expect([...slice]).toEqual([...payload]);

    const method99Path = join(dir, "Method99.zip");
    writeFileSync(method99Path, buildZip([{ name: "M.bin", data: payload, method: 99 }]));
    await expect(readZipMemberSlice(method99Path, "M.bin", 0, 1)).rejects.toThrow(/Unsupported ZIP compression method 99/);

    const tooSmall = join(dir, "Tiny.zip");
    writeFileSync(tooSmall, new Uint8Array(10));
    await expect(readZipMemberSlice(tooSmall, "M.bin", 0, 1)).rejects.toThrow(/too small/);

    const noEocd = join(dir, "NoEocd.zip");
    writeFileSync(noEocd, new Uint8Array(64).fill(0x41));
    await expect(readZipMemberSlice(noEocd, "M.bin", 0, 1)).rejects.toThrow(/EOCD/);
  });

  test("readPackEntriesRaw reads slices through <pack>.idd.zip when .idd is absent", async () => {
    const payload = new TextEncoder().encode("zip-backed-entry-payload");
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [{ name: "Etc/Blob", payload }]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    // NOTE: no Fx.idd — only the zip carrying the same member bytes
    writeFileSync(join(dir, "Fx.idd.zip"), buildZip([{ name: "Fx.idd", data: iddBytes, method: 8 }]));
    const parsed = parsePackIndex(idxBytes, PACK_KEY_FX);
    const entry = parsed.entries[0]!;
    const batch = await readPackEntriesRaw(dir, "Fx", [entry]);
    expect(new TextDecoder().decode(batch[0]!)).toBe("zip-backed-entry-payload");
  });

  test("readPackEntryRaw rejects ranges that exceed the .idd size", async () => {
    const { iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Etc/Blob", payload: new TextEncoder().encode("tiny") },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    await expect(readPackEntryRaw(dir, "Fx", mkEntry("Etc/Blob", 0, iddBytes.length + 1))).rejects.toThrow(/exceeds/);
  });
});

describe("Phase 231: inspectClientAssets — synthetic failure/fixture arms", () => {
  test("empty assetsDir short-circuits with an error", async () => {
    const report = await inspectClientAssets("   ", []);
    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toMatch(/assetsDir is empty/);
  });

  test("corrupt Fx.idx produces an error instead of a crash", async () => {
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), new Uint8Array([1, 2, 3, 4]));
    const report = await inspectClientAssets(dir, []);
    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toMatch(/Fx\.idx: /);
  });

  test("valid-but-empty Fx.idx with configured maps reports cross-check errors", async () => {
    const { idxBytes } = buildPackFixture(PACK_KEY_FX, []);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes); // no .idd either -> dataSource "missing"
    const report = await inspectClientAssets(dir, [
      { id: 7, name: "Ghost", fileName: "Ghost01", themeFile: "GhostTheme" },
    ]);
    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toMatch(/Map #7 \(Ghost\) missing Map\/Ghost01 in Fx\.idx/);
    expect(report.errors.join("\n")).toMatch(/missing Theme\/GhostTheme in Fx\.idx/);
    expect(report.mapCrossCheck?.checked).toBe(1);
  });

  test("advisory shop cross-check warns (not errors) on unresolved resourceNames", async () => {
    const { idxBytes } = buildPackFixture(PACK_KEY_FX, []);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    const report = await inspectClientAssets(dir, [], {
      shopItems: [{ itemId: 42, name: "Wand", resourceName: "Nonexistent/Thing" }],
    });
    expect(report.ok).toBe(true); // advisory only — warnings never flip ok
    expect(report.warnings.join("\n")).toMatch(/Shop item #42 \(Wand\).*not found in Fx\/CharTE\/EmoTE\.idx/);
    expect(report.shopCrossCheck?.checked).toBe(1);
    expect(report.shopCrossCheck?.exactMatches).toBe(0);
  });

  test("verifyMaps reports crcOk/header and the maxPlayers-vs-spawnCount advisory warning", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Test01", payload: mkMapBinary(1) },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const report = await inspectClientAssets(
      dir,
      [{ id: 1, name: "Test", fileName: "Test01", themeFile: "Test01Theme", maxPlayers: 8 }],
      { verifyMaps: true },
    );
    expect(report.mapBinaryChecks).toHaveLength(1);
    const check = report.mapBinaryChecks[0]!;
    expect(check.crcOk).toBe(true);
    expect(check.header?.spawnCount).toBe(1);
    expect(report.warnings.join("\n")).toMatch(
      /Map #1 \(Test \/ Map\/Test01\): configured maxPlayers=8 exceeds binary spawnCount=1/,
    );
    // theme missing from the synthetic pack -> cross-check error, so ok stays false
    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toMatch(/missing Theme\/Test01Theme in Fx\.idx/);
  });

  test("verifyAllMaps aggregates the synthetic Map/* entries", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Test01", payload: mkMapBinary(1) },
      { name: "Map/Test02", payload: mkMapBinary(2) },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const report = await inspectClientAssets(dir, [], { verifyAllMaps: true });
    expect(report.allMapsSummary?.total).toBe(2);
    expect(report.allMapsSummary?.crcOk).toBe(2);
    expect(report.allMapsSummary?.parseFailed).toBe(0);
    expect(report.allMapsSummary?.maxSpawns).toBe(2);
  });

  test("CharTE synthetic pack exposes an empty ObjectTable in the report", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_TE, [
      { name: "ObjectTable/CharTEObjectTable", payload: new Uint8Array(4) }, // count = 0
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "CharTE.idx"), idxBytes);
    writeFileSync(join(dir, "CharTE.idd"), iddBytes);
    const report = await inspectClientAssets(dir, []);
    expect(report.errors).toEqual([]);
    expect(report.objectTables).toHaveLength(1);
    expect(report.objectTables[0]!.entryCount).toBe(0);
    expect(report.objectTables[0]!.leafCount).toBe(0);
  });
});

describe("Phase 231: adminCli pre-pack flag guards and synthetic-pack arms", () => {
  const outIn = (dir: string, name = "out.bin"): string => join(dir, name);

  test("runExportAsset validates spec/outPath/mode exclusivity before touching disk", async () => {
    const dir = freshTmp();
    const out = outIn(dir);
    await expect(runExportAsset(undefined, { outPath: out })).rejects.toThrow(/Usage: export-asset/);
    await expect(runExportAsset("Fx:Foo/Bar", {})).rejects.toThrow(/Missing required flag: --out/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, png: true, apng: true }),
    ).rejects.toThrow(/mutually exclusive/);
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, fps: 10, png: true })).rejects.toThrow(
      /--fps requires --apng/,
    );
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, delayMs: 10, png: true }),
    ).rejects.toThrow(/--delay-ms requires --apng/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, tickMs: 30, png: true }),
    ).rejects.toThrow(/--tick-ms requires --apng/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, maxFrames: 2, png: true }),
    ).rejects.toThrow(/--max-frames requires --apng/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, itemAnimTicks: 2, apng: true }),
    ).rejects.toThrow(/--item-anim-ticks requires --apng --items/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, maxCycleTicks: 2, png: true }),
    ).rejects.toThrow(/--max-cycle-ticks requires --apng/);
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, loop: 0, png: true })).rejects.toThrow(
      /--loop requires --apng/,
    );
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, fps: 10, delayMs: 20 }),
    ).rejects.toThrow(/--fps, --delay-ms, and --tick-ms are mutually exclusive/);
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, state: "idle" })).rejects.toThrow(
      /--state requires --png or --apng/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, color: 1 })).rejects.toThrow(
      /--color requires --png or --apng/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, scale: 2 })).rejects.toThrow(
      /--scale requires --png or --apng/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, sheet: true })).rejects.toThrow(
      /--sheet requires --png/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, png: true, cols: 2 })).rejects.toThrow(
      /--cols requires --sheet/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, textured: true })).rejects.toThrow(
      /--textured requires --png/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, spawns: true, png: true })).rejects.toThrow(
      /--spawns requires --textured or --apng/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, items: true, png: true })).rejects.toThrow(
      /--items requires --textured or --apng/,
    );
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, textured: true, png: true, sheet: true }),
    ).rejects.toThrow(/--textured cannot be combined with --sheet, --frame, or --cell-size/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, png: true, cellSize: 16, apng: false, scale: 2 }),
    ).rejects.toThrow(/--cell-size cannot be combined with --sheet, --frame, or --scale/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, png: true, sheet: true, frame: 3 }),
    ).rejects.toThrow(/--sheet and --frame are mutually exclusive/);
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, frame: 2 })).rejects.toThrow(
      /--frame requires --png/,
    );
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, png: true, sheet: true, cols: 257 }),
    ).rejects.toThrow(/Invalid --cols value/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, png: true, sheet: true, cols: 2.5 }),
    ).rejects.toThrow(/Invalid --cols value/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, png: true, cellSize: 3 }),
    ).rejects.toThrow(/Invalid --cell-size value/);
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, png: true, scale: 9 })).rejects.toThrow(
      /Invalid --scale value/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, fps: 121 })).rejects.toThrow(
      /Invalid --fps value/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, delayMs: 0 })).rejects.toThrow(
      /Invalid --delay-ms value/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, tickMs: 1001 })).rejects.toThrow(
      /Invalid --tick-ms value/,
    );
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, maxFrames: 121 })).rejects.toThrow(
      /Invalid --max-frames value/,
    );
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, items: true, itemAnimTicks: 61 }),
    ).rejects.toThrow(/Invalid --item-anim-ticks value/);
    await expect(
      runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, maxCycleTicks: 65536 }),
    ).rejects.toThrow(/Invalid --max-cycle-ticks value/);
    await expect(runExportAsset("Fx:Foo/Bar", { outPath: out, apng: true, loop: 65536 })).rejects.toThrow(
      /Invalid --loop value/,
    );
  });

  test("runExportAsset rejects an empty assetsDir at the config layer", async () => {
    const dir = freshTmp();
    await expect(
      runExportAsset("Fx:Etc/Blob", { outPath: outIn(dir), png: true, assetsDir: "   " }),
    ).rejects.toThrow(/assetsDir is empty/);
  });

  test("runExportAsset rejects ObjectTable leaf exports without --png/--apng/--json", async () => {
    const dir = freshTmp();
    const out = outIn(dir);
    await expect(
      runExportAsset("Fx:ObjectTable/ObjectTable!Leaf", { outPath: out, assetsDir: dir }),
    ).rejects.toThrow(/requires --apng, --png, or --json/);
    await expect(
      runExportAsset("Fx:ObjectTable/ObjectTable!Leaf", { outPath: out, assetsDir: dir, cellSize: 16, png: true }),
    ).rejects.toThrow(/--cell-size and --textured are only valid for Fx:Map\/\* --png exports/);
    await expect(
      runExportAsset("Fx:ObjectTable/ObjectTable!Leaf", { outPath: out, assetsDir: dir, spawns: true, apng: true }),
    ).rejects.toThrow(/--spawns, --items, and --max-frames are only valid for Fx:Map\/\* exports/);
  });

  test("runExportAsset rejects --state/--tick-ms/--max-frames on non-ObjectTable, non-Fx:Map specs", async () => {
    const dir = freshTmp();
    const out = outIn(dir);
    await expect(
      runExportAsset("Fx:Etc/Blob", { outPath: out, assetsDir: dir, apng: true, state: "idle" }),
    ).rejects.toThrow(/--state, --color, and --tick-ms are only valid for <pack>:ObjectTable/);
    await expect(
      runExportAsset("Fx:Etc/Blob", { outPath: out, assetsDir: dir, apng: true, tickMs: 30 }),
    ).rejects.toThrow(/--state, --color, and --tick-ms are only valid for <pack>:ObjectTable/);
    await expect(
      runExportAsset("Fx:Etc/Blob", { outPath: out, assetsDir: dir, apng: true, maxFrames: 2 }),
    ).rejects.toThrow(/--max-frames, --item-anim-ticks, and --max-cycle-ticks are only valid for Fx:Map\/\* exports/);
  });

  test("runExportAsset throws CRC-32 mismatch for a corrupted synthetic pack entry", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Etc/Blob", payload: new TextEncoder().encode("tampered"), crc: 0xdeadbeef },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    await expect(
      runExportAsset("Fx:Etc/Blob", { outPath: outIn(dir), assetsDir: dir, json: true }),
    ).rejects.toThrow(/CRC-32 mismatch for Fx:Etc\/Blob/);
  });

  test("runRenderFont validates inputs and renders with the real repo-root CxDefault.fft", () => {
    const dir = freshTmp();
    const out = outIn(dir, "font.png");
    expect(() => runRenderFont(undefined, "Hi", {})).toThrow(/Usage: render-font/);
    expect(() => runRenderFont("CxDefault.fft", "", { outPath: out })).toThrow(/Invalid text length/);
    expect(() => runRenderFont("CxDefault.fft", "x".repeat(513), { outPath: out })).toThrow(/Invalid text length/);
    expect(() => runRenderFont("CxDefault.fft", "Hi", {})).toThrow(/Missing required flag/);
    expect(() => runRenderFont("CxDefault.fft", "Hi", { outPath: out, scale: 17 })).toThrow(/Invalid --scale value/);
    expect(() => runRenderFont("CxDefault.fft", "Hi", { outPath: out, padding: 65 })).toThrow(/Invalid --padding value/);
    expect(() => runRenderFont("definitely-not-a-font-xyz.fft", "Hi", { outPath: out, assetsDir: dir })).toThrow(
      /Font file not found/,
    );
    const result = runRenderFont("CxDefault", "Hi", { outPath: out, assetsDir: REPO_ROOT });
    expect(result).toMatch(/Rendered Font PNG: /);
    expect(result).toMatch(/legacy-fft/);
  });

  test("runExportMapCatalog validates --out/--start-id and the assetsDir guard", async () => {
    const dir = freshTmp();
    const out = outIn(dir, "catalog.json");
    await expect(runExportMapCatalog({})).rejects.toThrow(/Usage: export-map-catalog/);
    await expect(runExportMapCatalog({ outPath: out, startId: 0 })).rejects.toThrow(/Invalid --start-id value/);
    await expect(runExportMapCatalog({ outPath: out, startId: 65001 })).rejects.toThrow(
      /Invalid --start-id value/,
    );
    await expect(runExportMapCatalog({ outPath: out, startId: 2.5 })).rejects.toThrow(
      /Invalid --start-id value/,
    );
    await expect(runExportMapCatalog({ outPath: out, assetsDir: "   " })).rejects.toThrow(/assetsDir is empty/);
  });

  test("runListAssets validates the --limit range", async () => {
    const dir = freshTmp();
    await expect(runListAssets(undefined, { limit: 0, assetsDir: dir })).rejects.toThrow(/Invalid --limit/);
    await expect(runListAssets(undefined, { limit: 20001, assetsDir: dir })).rejects.toThrow(/Invalid --limit/);
  });

  test("listPackAssets on a synthetic fixture lists entries with CRC verdicts", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Etc/Blob", payload: new TextEncoder().encode("list-me") },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const res = await listPackAssets(dir, { packs: ["Fx"], limit: 10 });
    expect(res.totalMatched).toBe(1);
    expect(res.entries[0]!.name).toBe("Etc/Blob");
    expect(res.entries[0]!.crcHex).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Phase 231b: remaining cheap DA:0 arms — synthetic map/ObjectTable binaries,
// ZIP streaming error arms, inspectClientAssets failure arms, admin CLI dispatch
// arms (in-memory DB), and real-asset nested PACK0001 ObjectTable resolution.
// ---------------------------------------------------------------------------

describe("Phase 231b: pack index & ZIP streaming arms", () => {
  test("parsePackIndex rejects a v15 header truncated below 12 bytes and an unsupported version", () => {
    expect(() => parsePackIndex(encryptPackIndex(new Uint8Array(8), PACK_KEY_FX), PACK_KEY_FX)).toThrow(
      /v15 header truncated/,
    );
    const v14 = encryptPackIndex(new Uint8Array([0, 0, 0, 0, 14, 0, 0, 0, 0, 0, 0, 0]), PACK_KEY_FX);
    expect(() => parsePackIndex(v14, PACK_KEY_FX)).toThrow(/Unsupported pack index version 14/);
  });

  test("parsePackIndex rejects a second entry whose name-length field runs past EOF", () => {
    const parts: number[] = [];
    pushU32(parts, 2); // count = 2
    pushU32(parts, 17); // e0 nameLen = 17
    for (let i = 0; i < 17; i++) parts.push(0x41);
    for (let i = 0; i < 13; i++) parts.push(0); // 12 meta bytes + 1 to keep capacity >= 2
    expect(() =>
      parsePackIndex(encryptPackIndex(new Uint8Array(parts), PACK_KEY_FX), PACK_KEY_FX),
    ).toThrow(/truncated reading name length at entry 1/);
  });

  test("parseObjectTableIndex rejects a second entry whose name-length field runs past EOF", () => {
    const buf = new Uint8Array(22);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, 2, true); // count = 2
    dv.setUint32(4, 9, true); // e0 nameLen = 9
    buf.fill(0x41, 8, 17); // 9 name bytes
    dv.setInt32(17, 5, true); // e0 offset (valid: < len)
    expect(() => parseObjectTableIndex(buf)).toThrow(/truncated reading name length at entry 1/);
  });

  test("readZipMemberSlice rejects a zip whose central directory lies past EOF", async () => {
    const payload = new TextEncoder().encode("cd-lies");
    const dir = freshTmp();
    const zipPath = join(dir, "Bad.zip");
    const buf = buildZip([{ name: "M.bin", data: payload, method: 8 }]);
    const dv = new DataView(buf.buffer);
    dv.setUint32(buf.length - 22 + 16, 0x00ffffff, true); // EOCD cdOffset
    writeFileSync(zipPath, buf);
    await expect(readZipMemberSlice(zipPath, "M.bin", 0, 1)).rejects.toThrow(
      /Unsupported Zip64 or invalid central directory/,
    );
  });

  test("readZipMemberSlice rejects a Zip64 member record", async () => {
    const payload = new TextEncoder().encode("zip64-member");
    const dir = freshTmp();
    const zipPath = join(dir, "Zip64.zip");
    const buf = buildZip([{ name: "M.bin", data: payload, method: 8 }]);
    const cdSig = [0x50, 0x4b, 0x01, 0x02];
    let cdOff = -1;
    for (let i = 0; i + 4 <= buf.length; i++) {
      if (buf[i] === cdSig[0] && buf[i + 1] === cdSig[1] && buf[i + 2] === cdSig[2] && buf[i + 3] === cdSig[3]) {
        cdOff = i;
        break;
      }
    }
    expect(cdOff).toBeGreaterThanOrEqual(0);
    new DataView(buf.buffer).setUint32(cdOff + 20, 0xffffffff, true); // compressedSize -> Zip64 sentinel
    writeFileSync(zipPath, buf);
    await expect(readZipMemberSlice(zipPath, "M.bin", 0, 1)).rejects.toThrow(/Zip64 member M\.bin is not supported/);
  });

  test("readZipMemberSlice rejects a forged local header signature", async () => {
    const payload = new TextEncoder().encode("forged-local-header");
    const dir = freshTmp();
    const zipPath = join(dir, "Forged.zip");
    const buf = buildZip([{ name: "M.bin", data: payload, method: 8 }]);
    buf.set([0xde, 0xad, 0xbe, 0xef], 0); // poison the local file header signature
    writeFileSync(zipPath, buf);
    await expect(readZipMemberSlice(zipPath, "M.bin", 0, 1)).rejects.toThrow(/Invalid ZIP local header for M\.bin/);
  });

  test("readZipMemberSlice surfaces Unexpected EOF when declared size exceeds the inflated bytes", async () => {
    const payload = new Uint8Array(100).map((_, i) => (i * 13) & 0xff);
    const dir = freshTmp();
    const zipPath = join(dir, "InflatedLies.zip");
    const buf = buildZip([{ name: "M.bin", data: payload, method: 8 }]);
    const cdSig = [0x50, 0x4b, 0x01, 0x02];
    let cdOff = -1;
    for (let i = 0; i + 4 <= buf.length; i++) {
      if (buf[i] === cdSig[0] && buf[i + 1] === cdSig[1] && buf[i + 2] === cdSig[2] && buf[i + 3] === cdSig[3]) {
        cdOff = i;
        break;
      }
    }
    new DataView(buf.buffer).setUint32(cdOff + 24, 1000, true); // declared uncompressedSize > actual 100
    writeFileSync(zipPath, buf);
    await expect(readZipMemberSlice(zipPath, "M.bin", 0, 1000)).rejects.toThrow(/Unexpected EOF reading M\.bin/);
    // The multi-slice variant reports the same condition with a slice counter
    await expect(readZipMemberSlices(zipPath, "M.bin", [{ offset: 500, length: 100 }])).rejects.toThrow(
      /Unexpected EOF reading M\.bin/,
    );
  });

  test("readZipMemberSlices rejects an unsupported compression method", async () => {
    const payload = new TextEncoder().encode("method-99-slices");
    const dir = freshTmp();
    const zipPath = join(dir, "Method99b.zip");
    writeFileSync(zipPath, buildZip([{ name: "M.bin", data: payload, method: 99 }]));
    await expect(readZipMemberSlices(zipPath, "M.bin", [{ offset: 0, length: 4 }])).rejects.toThrow(
      /Unsupported ZIP compression method 99/,
    );
  });
});

interface SynLeafState {
  stateName: string;
  spritePath: string;
  steps: Array<readonly [number, number]>;
}

interface SynLeaf {
  name: string;
  stateName: string;
  spritePath: string;
  steps: Array<readonly [number, number]>;
  gap?: number;
  /** Multi-state leaf blob (empty array = 0 states). Overrides stateName/spritePath/steps. */
  states?: SynLeafState[];
}

function buildLeafBlob(stateCount: number, steps: Array<readonly [number, number]>, stateName: string, spritePath: string): Uint8Array {
  const enc = new TextEncoder();
  const parts: number[] = [];
  pushU32(parts, stateCount);
  const sn = enc.encode(stateName);
  pushU32(parts, sn.length);
  for (const b of sn) parts.push(b);
  const sp = enc.encode(spritePath);
  pushU32(parts, sp.length);
  for (const b of sp) parts.push(b);
  pushU32(parts, steps.length);
  for (const [fi, dt] of steps) {
    pushU32(parts, fi >>> 0);
    pushU32(parts, dt >>> 0);
  }
  return new Uint8Array(parts);
}

/** Build a leaf blob with several (or zero) states. */
function buildMultiStateLeafBlob(states: SynLeafState[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: number[] = [];
  pushU32(parts, states.length);
  for (const st of states) {
    const sn = enc.encode(st.stateName);
    pushU32(parts, sn.length);
    for (const b of sn) parts.push(b);
    const sp = enc.encode(st.spritePath);
    pushU32(parts, sp.length);
    for (const b of sp) parts.push(b);
    pushU32(parts, st.steps.length);
    for (const [fi, dt] of st.steps) {
      pushU32(parts, fi >>> 0);
      pushU32(parts, dt >>> 0);
    }
  }
  return new Uint8Array(parts);
}

/** Build a leaf blob whose payload is raw (unvalidated) bytes — used to poison a single leaf. */
function buildPoisonedLeafBlob(): Uint8Array {
  // stateCount = 2 followed by a huge nameLen → parseObjectTableLeaf throws "state #0 nameLen invalid".
  const parts: number[] = [];
  pushU32(parts, 2);
  pushU32(parts, 0xffffffff);
  return new Uint8Array(parts);
}

function buildObjectTable(leaves: SynLeaf[]): { buf: Uint8Array; leafOffsets: number[] } {
  const enc = new TextEncoder();
  const nameBytes = leaves.map((l) => enc.encode(l.name));
  const blobs = leaves.map((l) =>
    l.states ? buildMultiStateLeafBlob(l.states) : buildLeafBlob(1, l.steps, l.stateName, l.spritePath),
  );
  const tableEnd = 4 + nameBytes.reduce((sum, nb) => sum + 4 + nb.length + 4, 0);
  const offsets: number[] = [];
  let cursor = tableEnd;
  for (let i = 0; i < leaves.length; i++) {
    cursor += leaves[i]!.gap ?? 0;
    offsets.push(cursor);
    cursor += blobs[i]!.length;
  }
  const parts: number[] = [];
  pushU32(parts, leaves.length);
  for (let i = 0; i < leaves.length; i++) {
    const nb = nameBytes[i]!;
    pushU32(parts, nb.length);
    for (const b of nb) parts.push(b);
    pushU32(parts, offsets[i]! >>> 0);
  }
  // Emit gap zero-bytes between blobs so declared offsets remain valid but non-contiguous.
  const fileParts: Uint8Array[] = [new Uint8Array(parts)];
  for (let i = 0; i < leaves.length; i++) {
    const gap = leaves[i]!.gap ?? 0;
    if (gap > 0) fileParts.push(new Uint8Array(gap));
    fileParts.push(blobs[i]!);
  }
  return { buf: concatBytes(fileParts), leafOffsets: offsets };
}


function buildSyntheticMapBinary(
  script?: string,
  opts?: {
    dropOverrides?: Array<{ name: string; weight: number }>;
    groundTile?: number;
    /** Exactly 12 cell ground indices (overrides `groundTile` per cell). */
    tileIds?: number[];
    /** Directional extraRects emitted right after the extraRect count field. */
    extraRects?: Array<readonly [number, number, number, number]>;
    /** Fixed-item spawn cell (default [5,7], out of a 4x3 board). */
    fixedItemAt?: readonly [number, number];
  },
): Uint8Array {
  const enc = new TextEncoder();
  const parts: number[] = [];
  const u32 = (v: number): void => pushU32(parts, v >>> 0);
  const headerDwords = [1000, 2, 1, 4, 3, 1, 0, 0, 0, 0, 60000, 300000, 0, 0, 0, 0, 0, 0, 0];
  for (const d of headerDwords) u32(d);
  u32(0); // spawn x
  u32(0); // spawn y
  // NOTE: parseMapBinary reuses the u32 at offset 84 (the spawn-area extraCount field) as the
  // map-level extraRect count; there is no separate field.
  const extraRects = opts?.extraRects ?? [];
  u32(extraRects.length); // extraRect count
  for (const [x0, y0, x1, y1] of extraRects) {
    u32(x0 | 0);
    u32(y0 | 0);
    u32(x1 | 0);
    u32(y1 | 0);
  }
  const gridFill = opts?.groundTile !== undefined ? opts.groundTile >>> 0 : 0xffffffff;
  for (let i = 0; i < 12; i++) {
    const cell = opts?.tileIds?.[i] !== undefined ? opts.tileIds[i]! >>> 0 : gridFill;
    u32(cell); // groundIdx (or -1)
    u32(0xffffffff); // blockIdx -1
  }
  const drops = opts?.dropOverrides ?? [];
  u32(drops.length); // dropOverrides count
  for (const dr of drops) {
    const nb = enc.encode(dr.name);
    u32(nb.length);
    for (const b of nb) parts.push(b);
    u32(dr.weight >>> 0);
  }
  u32(100); // dropRatePct
  u32(1); // fixedCount
  u32(4); // fixedItem nameLen
  for (const b of enc.encode("Bomb")) parts.push(b);
  const [fiX, fiY] = opts?.fixedItemAt ?? [5, 7];
  parts.push(fiX, fiY, 100); // x, y, prob
  u32(0); // pathCount
  u32(0); // npcCount
  const scriptBytes = script !== undefined ? enc.encode(script) : new Uint8Array(0);
  u32(scriptBytes.length); // scriptLen (exact-to-EOF enforced)
  return concatBytes([new Uint8Array(parts), scriptBytes]);
}

describe("Phase 231b: synthetic full Map binary arms", () => {
  test("parseMapBinary parses a complete synthetic binary and resolves unique names", () => {
    const buf = buildSyntheticMapBinary("<map/>");
    const parsed = parseMapBinary(buf, ["Tile/Ground", "Tile/Box"]);
    expect(parsed.header.width).toBe(4);
    expect(parsed.mode).toBe(0);
    expect(parsed.fixedItems).toEqual([{ name: "Bomb", x: 5, y: 7, prob: 100 }]);
    expect(parsed.dropRatePct).toBe(100);
    expect(parsed.groundIdx[0]).toBe(-1);
    expect(parsed.scriptText).toBe("<map/>");
    expect(parsed.bytesConsumed).toBe(buf.length);
  });

  test("parseMapBinary rejects truncated grids and unreasonable section counts", () => {
    const buf = buildSyntheticMapBinary();
    expect(() => parseMapBinary(buf.subarray(0, 100))).toThrow(/Map tile grid truncated/);

    const at = (off: number, v: number): Uint8Array => {
      const patched = buf.slice();
      new DataView(patched.buffer).setUint32(off, v >>> 0, true);
      return patched;
    };
    // extraRect count lives at 84 (76 header + 8 spawn bytes)
    expect(() => parseMapBinary(at(84, 5000))).toThrow(/extraRects invalid\/truncated/);
    // dropOverrides count at 84 + 4 + 12*8 = 184
    expect(() => parseMapBinary(at(184, 5000))).toThrow(/dropOverrides count unreasonable/);
    // fixedCount at 192
    expect(() => parseMapBinary(at(192, 5000))).toThrow(/fixedCount unreasonable/);
    // pathCount follows the single fixedItem record: 196(nameLen) + 4(name) + 3(bytes) + 4 = 207
    const pathOff = 196 + 4 + 4 + 3;
    expect(() => parseMapBinary(at(pathOff, 5000))).toThrow(/pathCount unreasonable/);
    const npcOff = pathOff + 4;
    expect(() => parseMapBinary(at(npcOff, 5000))).toThrow(/npcCount unreasonable/);
  });

  test("parseMapBinary rejects trailing bytes after the declared script length", () => {
    const buf = buildSyntheticMapBinary();
    const withTail = concatBytes([buf, new Uint8Array([0])]);
    expect(() => parseMapBinary(withTail)).toThrow(/Map binary size mismatch after script/);
  });
});

describe("Phase 231b: synthetic ObjectTable leaf arms", () => {
  const leafA: SynLeaf = {
    name: "Leaf/A",
    stateName: "00 Default",
    spritePath: "Spr/A",
    steps: [
      [0, 6],
      [1, -1],
    ],
  };

  test("parseAllObjectTableLeaves parses a synthetic table (incl. -1 hold sentinel)", () => {
    const { buf } = buildObjectTable([leafA]);
    const parsed = parseAllObjectTableLeaves(buf);
    expect(parsed.leaves).toHaveLength(1);
    expect(parsed.totalStates).toBe(1);
    expect(parsed.totalSteps).toBe(2);
    expect(parsed.exactContiguous).toBe(true);
    expect(parsed.leaves[0]!.states[0]!.steps[1]!.delayTicks).toBe(-1);
    const idx = parseObjectTableIndex(buf);
    expect(idx.leafCount).toBe(1);
    expect(idx.directoryCount).toBe(0);
  });

  test("parseAllObjectTableLeaves flags exactContiguous=false when a gap separates leaves", () => {
    const { buf } = buildObjectTable([leafA, { ...leafA, name: "Leaf/B", gap: 4 }]);
    const parsed = parseAllObjectTableLeaves(buf);
    expect(parsed.leaves).toHaveLength(2);
    expect(parsed.exactContiguous).toBe(false);
  });

  test("parseAllObjectTableLeaves rejects an out-of-bounds leaf offset", () => {
    const { buf } = buildObjectTable([leafA]);
    const index = parseObjectTableIndex(buf);
    // Forge a pre-validated index carrying an out-of-bounds leaf offset (the index parameter exists
    // precisely so callers can skip re-parsing; the leaf parser still re-checks bounds).
    const forged = { ...index, entries: index.entries.map((e) => ({ ...e, offset: 9999 })) };
    expect(() => parseAllObjectTableLeaves(buf, forged)).toThrow(/offset 9999 out of bounds/);
  });

  test("parseAllObjectTableLeaves rejects an unreasonable stateCount", () => {
    const { buf, leafOffsets } = buildObjectTable([leafA]);
    new DataView(buf.buffer).setUint32(leafOffsets[0]!, 5000, true);
    expect(() => parseAllObjectTableLeaves(buf)).toThrow(/unreasonable stateCount=5000/);
  });

  test("parseAllObjectTableLeaves rejects a truncated state name length", () => {
    const { buf, leafOffsets } = buildObjectTable([leafA]);
    const truncated = buf.subarray(0, leafOffsets[0]! + 6); // stateCount(4) + 2 bytes of the snLen dword
    expect(() => parseAllObjectTableLeaves(truncated)).toThrow(/state #0 nameLen truncated/);
  });

  test("parseAllObjectTableLeaves rejects invalid spriteLen and stepCount", () => {
    const { buf, leafOffsets } = buildObjectTable([leafA]);
    const off = leafOffsets[0]!;
    const dv = new DataView(buf.buffer);
    // locate spriteLen: stateCount(4) + snLen(4) + stateName bytes
    const stateNameLen = dv.getUint32(off + 4, true);
    const spriteLenField = off + 8 + stateNameLen;
    dv.setUint32(spriteLenField, 600, true);
    expect(() => parseAllObjectTableLeaves(buf)).toThrow(/spriteLen invalid/);
    dv.setUint32(spriteLenField, new TextEncoder().encode(leafA.spritePath).length, true);
    // locate stepCount: spriteLen(4) + spritePath bytes
    const spritePathLen = dv.getUint32(spriteLenField, true);
    const stepCountField = spriteLenField + 4 + spritePathLen;
    dv.setUint32(stepCountField, 20000, true);
    expect(() => parseAllObjectTableLeaves(buf)).toThrow(/steps truncated/);
  });

  test("loadMapDestructibleGridsFromAssets returns empty when Fx.idx exists but no .idd/.idd.zip does", async () => {
    const { idxBytes } = buildPackFixture(PACK_KEY_FX, []);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    expect((await loadMapDestructibleGridsFromAssets(dir, ["Map/X"])).size).toBe(0);
  });
});

describe("Phase 231b: remaining parser arms & real-asset nested resolution", () => {
  test("parseFontFftHeader rejects a short buffer", () => {
    expect(() => parseFontFftHeader(new Uint8Array(16))).toThrow(/Font \.fft buffer too short/);
  });

  test("parsePack0001 rejects an idx chunk that runs past EOF and inflated-size mismatches", () => {
    const p01 = mkPack0001();
    const idxCS = new DataView(p01.buffer).getUint32(8, true);
    // idx chunk past EOF
    const badChunk = p01.slice();
    new DataView(badChunk.buffer).setUint32(8, 0x7ffff000, true);
    expect(() => parsePack0001(badChunk, PACK_KEY_TE)).toThrow(/idx chunk out of bounds/);
    // declared idx uncompressed size one byte larger than the actual inflated length
    const badIdxSize = p01.slice();
    const idxUncomp = new DataView(badIdxSize.buffer).getUint32(12, true);
    new DataView(badIdxSize.buffer).setUint32(12, idxUncomp + 1, true);
    expect(() => parsePack0001(badIdxSize, PACK_KEY_TE)).toThrow(/idx inflated size .* != /);
    // declared idd uncompressed size one byte larger -> passes caps but fails the inflated-size check
    const badIddSize = p01.slice();
    const iddUncompField = 20 + idxCS;
    const iddUncomp = new DataView(badIddSize.buffer).getUint32(iddUncompField, true);
    new DataView(badIddSize.buffer).setUint32(iddUncompField, iddUncomp + 1, true);
    expect(() => parsePack0001(badIddSize, PACK_KEY_TE)).toThrow(/idd inflated size .* != /);
  });

  test("renderMapAnimatedFromAssets validates its option ranges", async () => {
    const repoRoot = REPO_ROOT;
    await expect(renderMapAnimatedFromAssets(repoRoot, "Map/Bonus01", { tileSize: 7 })).rejects.toThrow(
      /Invalid textured map tileSize/,
    );
    await expect(renderMapAnimatedFromAssets(repoRoot, "Map/Bonus01", { tickMs: 0 })).rejects.toThrow(
      /Invalid tickMs/,
    );
    await expect(renderMapAnimatedFromAssets(repoRoot, "Map/Bonus01", { maxFrames: 0 })).rejects.toThrow(
      /Invalid maxFrames/,
    );
    await expect(renderMapAnimatedFromAssets(repoRoot, "Map/Bonus01", { itemAnimTicks: 0 })).rejects.toThrow(
      /Invalid itemAnimTicks/,
    );
    await expect(renderMapAnimatedFromAssets(repoRoot, "Map/Bonus01", { maxCycleTicks: 0 })).rejects.toThrow(
      /Invalid maxCycleTicks/,
    );
  });

  test("renderMapTexturedFromAssets renders Map/Bonus01 from real TW v34 assets", async () => {
    const tex = await renderMapTexturedFromAssets(REPO_ROOT, "Map/Bonus01", { drawItems: true });
    expect(tex.width).toBeGreaterThan(0);
    expect(tex.height).toBeGreaterThan(0);
    expect(tex.spritesLoaded).toBeGreaterThan(0);
    expect(tex.fixedItemsDrawn).toBeGreaterThan(0);
  }, 30000);

  test("resolvePack0001ObjectTableAnimation resolves a nested PACK0001 ObjectTable (real assets)", async () => {
    const anim = await resolvePack0001ObjectTableAnimation(
      REPO_ROOT,
      "CharTE",
      "IDDX/A06_20_0005",
      "ObjectTable/A06_20_0005",
    );
    expect(anim.steps.length).toBeGreaterThanOrEqual(1);
    expect(anim.layerMode).toBe("layered");
    await expect(
      resolvePack0001ObjectTableAnimation(REPO_ROOT, "CharTE", "IDDX/A06_20_0005", "ObjectTable/A06_20_0005", {
        tickMs: 0,
      }),
    ).rejects.toThrow(/Invalid tickMs/);
    await expect(
      resolvePack0001ObjectTableAnimation(REPO_ROOT, "CharTE", "IDDX/A06_20_0005", "ObjectTable/A06_20_0005", {
        holdMs: 0,
      }),
    ).rejects.toThrow(/Invalid holdMs/);
    await expect(
      resolvePack0001ObjectTableAnimation(REPO_ROOT, "CharTE", "IDDX/A06_20_0005", "ObjectTable/Nope"),
    ).rejects.toThrow(/Inner ObjectTable not found/);
  }, 30000);

  test("resolveObjectTableAnimation rejects an out-of-range color index", async () => {
    await expect(
      resolveObjectTableAnimation(REPO_ROOT, "Fx", "Bomb/Bomb", { color: 99 }),
    ).rejects.toThrow(/Invalid player color index/);
  });
});

describe("Phase 231b: read/list qualified assets — synthetic nested fixtures", () => {
  const mkNestedFixture = (outerCrc = 0): { dir: string } => {
    const dir = freshTmp();
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_TE, [
      { name: "IDDX/Pack", payload: mkPack0001(), crc: outerCrc },
    ]);
    writeFileSync(join(dir, "CharTE.idx"), idxBytes);
    writeFileSync(join(dir, "CharTE.idd"), iddBytes);
    return { dir };
  };

  test("readQualifiedPackAsset resolves nested PACK0001 inner entries", async () => {
    const { dir } = mkNestedFixture();
    const res = await readQualifiedPackAsset(dir, "CharTE", "IDDX/Pack!foo/bar");
    expect(new TextDecoder().decode(res.data)).toBe("HELLO_INNER");
    expect(res.crcOk).toBe(true);
    expect(res.entryName).toBe("IDDX/Pack!foo/bar");
  });

  test("readQualifiedPackAsset reports missing packs/entries and malformed nested paths", async () => {
    const { dir } = mkNestedFixture();
    await expect(readQualifiedPackAsset(freshTmp(), "CharTE", "Foo/Bar")).rejects.toThrow(/Pack index not found/);
    await expect(readQualifiedPackAsset(dir, "CharTE", "No/Such")).rejects.toThrow(/Asset not found in CharTE\.idx/);
    await expect(readQualifiedPackAsset(dir, "CharTE", "IDDX/Pack!")).rejects.toThrow(
      /Invalid nested PACK0001 path/,
    );
    await expect(readQualifiedPackAsset(dir, "CharTE", "IDDX/Pack!no/such")).rejects.toThrow(
      /Inner asset not found in CharTE:IDDX\/Pack/,
    );
  });

  test("readQualifiedPackAsset reports a corrupted outer archive", async () => {
    const { dir } = mkNestedFixture(0xdeadbeef);
    await expect(readQualifiedPackAsset(dir, "CharTE", "IDDX/Pack!foo/bar")).rejects.toThrow(
      /CRC-32 mismatch for outer archive CharTE:IDDX\/Pack/,
    );
  });

  test("listPackAssets lists real nested ObjectTable leaves and CharTE PACK0001 members", async () => {
    const leafListing = await listPackAssets(REPO_ROOT, {
      nestedPack0001: { pack: "Fx", outerEntry: "ObjectTable/ObjectTable" },
      limit: 5,
    });
    expect(leafListing.totalMatched).toBeGreaterThan(5);
    expect(leafListing.entries).toHaveLength(5);
    expect(leafListing.entries[0]!.name).toContain("ObjectTable/ObjectTable!");

    const innerListing = await listPackAssets(REPO_ROOT, {
      nestedPack0001: { pack: "CharTE", outerEntry: "IDDX/A06_20_0005" },
      limit: 3,
    });
    expect(innerListing.totalMatched).toBeGreaterThanOrEqual(5);
    expect(innerListing.entries).toHaveLength(3);
    expect(innerListing.entries.map((e) => e.name).join(",")).toContain(
      "IDDX/A06_20_0005!AvatarDeco/A06_20_0005_0LayerAdjust",
    );
  }, 30000);

  test("listPackAssets validates assetsDir and pack presence; nested outer CRC mismatch throws", async () => {
    await expect(listPackAssets("   ", {})).rejects.toThrow(/assetsDir is empty/);
    await expect(listPackAssets(freshTmp(), {})).rejects.toThrow(/No pack \.idx files found/);
    const { dir } = mkNestedFixture(0xdeadbeef);
    await expect(
      listPackAssets(dir, { nestedPack0001: { pack: "CharTE", outerEntry: "IDDX/Pack" } }),
    ).rejects.toThrow(/CRC-32 mismatch for CharTE:IDDX\/Pack/);
  });
});

describe("Phase 231b: inspectClientAssets deep-check failure arms", () => {
  test("attr entry CRC mismatch is reported, not thrown", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Attr/BomberAttr", payload: new Uint8Array(48), crc: 0xdeadbeef },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const report = await inspectClientAssets(dir, []);
    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toMatch(/Fx\/Attr\/BomberAttr: CRC mismatch/);
  });

  test("attr entry that passes CRC but fails to parse is reported", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Attr/BomberAttr", payload: new Uint8Array(48).fill(0xff) }, // crc=0 -> skipped; parse throws
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const report = await inspectClientAssets(dir, []);
    expect(report.ok).toBe(false);
    expect(report.errors.join("\n")).toMatch(/Fx\/Attr\/BomberAttr: Invalid BomberAttr name length/);
  });

  test("verifyMaps reports CRC failure for a corrupted map entry", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Test01", payload: mkMapBinary(1), crc: 0xdeadbeef },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const report = await inspectClientAssets(
      dir,
      [{ id: 1, name: "Test", fileName: "Test01", themeFile: "Test01Theme" }],
      { verifyMaps: true },
    );
    expect(report.mapBinaryChecks[0]!.crcOk).toBe(false);
    expect(report.errors.join("\n")).toMatch(/Map #1 \(Map\/Test01\): CRC mismatch/);
  });

  test("verifyMaps warns when maxPlayers exceeds maxTeamSlots but not spawnCount", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Test01", payload: mkMapBinary(3) }, // 2 teams x 1 slot, 3 spawns
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const report = await inspectClientAssets(
      dir,
      [{ id: 1, name: "Test", fileName: "Test01", themeFile: "Test01Theme", maxPlayers: 3 }],
      { verifyMaps: true },
    );
    expect(report.warnings.join("\n")).toMatch(/exceeds binary maxTeamSlots=2 \(2x1\)/);
  });

  test("verifyAllMaps counts CRC failures and parse failures separately", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Good", payload: mkMapBinary(1) },
      { name: "Map/Bad", payload: mkMapBinary(1), crc: 0xdeadbeef },
      { name: "Map/Broken", payload: new Uint8Array(67) }, // too short for parseMapHeader
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const report = await inspectClientAssets(dir, [], { verifyAllMaps: true });
    expect(report.allMapsSummary?.total).toBe(3);
    expect(report.allMapsSummary?.crcOk).toBe(2);
    expect(report.allMapsSummary?.crcFailed).toBe(1);
    expect(report.allMapsSummary?.parseFailed).toBe(1);
    expect(report.errors.join("\n")).toMatch(/Fx\/Map\/Bad: CRC mismatch/);
    expect(report.errors.join("\n")).toMatch(/Fx\/Map\/Broken: Map binary too short/);
  });

  test("CharTE ObjectTable CRC mismatch and parse failure are reported", async () => {
    const bad = buildPackFixture(PACK_KEY_TE, [
      { name: "ObjectTable/CharTEObjectTable", payload: new Uint8Array(4), crc: 0xdeadbeef },
    ]);
    const badDir = freshTmp();
    writeFileSync(join(badDir, "CharTE.idx"), bad.idxBytes);
    writeFileSync(join(badDir, "CharTE.idd"), bad.iddBytes);
    const badReport = await inspectClientAssets(badDir, []);
    expect(badReport.errors.join("\n")).toMatch(/CharTE\/ObjectTable\/CharTEObjectTable: CRC mismatch/);

    const garbage = buildPackFixture(PACK_KEY_TE, [
      { name: "ObjectTable/CharTEObjectTable", payload: new Uint8Array([0xff, 0xff, 0xff, 0x7f]) },
    ]);
    const garbageDir = freshTmp();
    writeFileSync(join(garbageDir, "CharTE.idx"), garbage.idxBytes);
    writeFileSync(join(garbageDir, "CharTE.idd"), garbage.iddBytes);
    const garbageReport = await inspectClientAssets(garbageDir, []);
    expect(garbageReport.errors.join("\n")).toMatch(
      /CharTE\/ObjectTable\/CharTEObjectTable: ObjectTable entry count/,
    );
  });

  test("shop cross-check reports prefixed matches as advisory warnings", async () => {
    const { idxBytes } = buildPackFixture(PACK_KEY_FX, [{ name: "Item/Shield", payload: new Uint8Array(0) }]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes); // no .idd -> dataSource "missing"
    const report = await inspectClientAssets(dir, [], {
      shopItems: [{ itemId: 9, name: "Shield", resourceName: "Shield" }],
    });
    expect(report.warnings.join("\n")).toMatch(
      /Shop item #9 \(Shield\): resourceName "Shield" not found literally in \.idx \(closest: Fx:Item\/Shield\)/,
    );
  });
});

describe("Phase 231b: admin CLI DB-command dispatch arms (in-memory DB)", () => {
  let memDb: GameDatabase | null = null;
  const makeDb = (): GameDatabase => {
    memDb = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    return memDb;
  };
  afterEach(() => {
    try {
      memDb?.close();
    } catch {
      /* close race */
    }
    memDb = null;
  });

  test("stats renders the table-count summary", async () => {
    const d = makeDb();
    const out = await runAdminCommand(d, ["stats"]);
    expect(out).toMatch(/accounts\s+: \d+/);
    expect(out).toMatch(/characters\s+: \d+/);
  });

  test("set-title with a nickname but no text prints the usage line", async () => {
    const d = makeDb();
    await d.createAccount("title_user2", "pass1234", "titlenick2", 0);
    await expect(runAdminCommand(d, ["set-title", "titlenick2"])).rejects.toThrow(/Usage: set-title/);
  });

  test("delete-account on a missing account reports the not-found error", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["delete-account", "no_such_account", "--confirm"])).rejects.toThrow(
      /Account not found: no_such_account/,
    );
  });

  test("set-gm validates its flag and unknown accounts", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["set-gm"])).rejects.toThrow(/Usage: set-gm/);
    await expect(runAdminCommand(d, ["set-gm", "user", "2"])).rejects.toThrow(/Usage: set-gm/);
    await expect(runAdminCommand(d, ["set-gm", "no_such_user", "1"])).rejects.toThrow(
      /Account not found: no_such_user/,
    );
  });

  test("reset-password enforces the configured minimum length before touching the DB", async () => {
    const d = makeDb();
    const prev = process.env.BNB_MIN_PASSWORD_LEN;
    process.env.BNB_MIN_PASSWORD_LEN = "8";
    try {
      await expect(runAdminCommand(d, ["reset-password", "someone", "abc"])).rejects.toThrow(/Password too short/);
    } finally {
      if (prev === undefined) delete process.env.BNB_MIN_PASSWORD_LEN;
      else process.env.BNB_MIN_PASSWORD_LEN = prev;
    }
  });

  test("list-coupon-redemptions rejects extra positionals", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["list-coupon-redemptions", "a", "b", "c"])).rejects.toThrow(
      /Usage: list-coupon-redemptions/,
    );
  });

  test("list-reports rejects non-numeric and out-of-range limits", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["list-reports", "abc"])).rejects.toThrow(/Usage: list-reports/);
    await expect(runAdminCommand(d, ["list-reports", "501"])).rejects.toThrow(/Usage: list-reports/);
    await expect(runAdminCommand(d, ["list-reports", "0"])).rejects.toThrow(/Usage: list-reports/);
  });

  test("delete-report validates its id argument", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["delete-report"])).rejects.toThrow(/Usage: delete-report/);
    await expect(runAdminCommand(d, ["delete-report", "abc"])).rejects.toThrow(/Usage: delete-report/);
  });

  test("prune-old-reports validates its days argument", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["prune-old-reports", "0"])).rejects.toThrow(/Usage: prune-old-reports/);
    await expect(runAdminCommand(d, ["prune-old-reports", "3651"])).rejects.toThrow(/Usage: prune-old-reports/);
    await expect(runAdminCommand(d, ["prune-old-reports", "abc"])).rejects.toThrow(/Usage: prune-old-reports/);
    expect(await runAdminCommand(d, ["prune-old-reports", "30"])).toMatch(/Pruned \d+ player report/);
  });
});

const IDD_XOR_CONST = 0x9c6c95ce; // CA.exe IDD decrypt constant (mirrors packArchive.ts)
/**
 * Inverse of `decryptPackEntry`: encrypt a known plaintext with a per-entry key so deep-audit
 * fixtures can exercise the key !== 0 paths (packArchive decrypt is a chained-dword XOR stream).
 * Verified by round-tripping `decryptPackEntry(encryptPackEntry(p, k), k) === p` for len 1..1024.
 */
function encryptPackEntry(plain: Uint8Array, key: number): Uint8Array {
  const k = key >>> 0;
  const out = new Uint8Array(plain.length);
  const n4 = plain.length >>> 2;
  const rem = plain.length & 3;
  const inView = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const outView = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const poly = (i: number): number => {
    const i2 = Math.imul(i, i);
    return Math.imul(Math.imul(i2, i + 966), i + 2020) >>> 0;
  };
  if (n4 > 0) {
    outView.setUint32(0, (inView.getUint32(0, true) ^ k ^ IDD_XOR_CONST) >>> 0, true);
    for (let i = 1; i < n4; i++) {
      outView.setUint32(
        i * 4,
        (inView.getUint32(i * 4, true) ^ inView.getUint32((i - 1) * 4, true) ^ poly(i) ^ IDD_XOR_CONST) >>> 0,
        true,
      );
    }
    const last = inView.getUint32((n4 - 1) * 4, true);
    const tb = n4 * 4;
    for (let j = 0; j < rem; j++) {
      out[tb + j] = (plain[tb + j]! ^ ((last >>> (j * 8)) & 0xff)) & 0xff;
    }
  } else {
    for (let j = 0; j < rem; j++) {
      out[j] = (plain[j]! ^ ((k >>> (j * 8)) & 0xff)) & 0xff;
    }
  }
  return out;
}

// ============================================================================
// Phase 231c: runCliEntry shim, export-asset payload/PNG arms, non-JSON audit output
// ============================================================================

describe("Phase 231c: runCliEntry (extracted import.meta.main shim, in-process)", () => {
  const savedExitCode = process.exitCode;
  const savedBnbConfigFile = process.env.BNB_CONFIG_FILE;

  afterEach(() => {
    process.exitCode = savedExitCode ?? 0;
    if (savedBnbConfigFile === undefined) delete process.env.BNB_CONFIG_FILE;
    else process.env.BNB_CONFIG_FILE = savedBnbConfigFile;
  });

  async function invoke(
    argv: string[],
  ): Promise<{ code: number | null; out: string; err: string }> {
    const outBuf: string[] = [];
    const errBuf: string[] = [];
    const origLog = console.log;
    const origErr = console.error;
    console.log = (...a: unknown[]) => {
      outBuf.push(a.map(String).join(" "));
    };
    console.error = (...a: unknown[]) => {
      errBuf.push(a.map(String).join(" "));
    };
    let code: number | null = null;
    try {
      await runCliEntry(argv, (c) => {
        code = c;
      });
    } finally {
      console.log = origLog;
      console.error = origErr;
    }
    return { code, out: outBuf.join("\n"), err: errBuf.join("\n") };
  }

  test("empty argv prints the help text and exits 0", async () => {
    const r = await invoke([]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("BnB TW v34 GM / Admin CLI");
  });

  test("bare help, --help, and a pre-command --help all short-circuit to exit 0", async () => {
    expect((await invoke(["help"])).code).toBe(0);
    expect((await invoke(["--help"])).code).toBe(0);
    const pre = await invoke(["check-config", "--help"]);
    expect(pre.code).toBe(0);
    expect(pre.out).toContain("BnB TW v34 GM / Admin CLI");
  });

  test("--db without a value exits 1 with a clear stderr message", async () => {
    const r = await invoke(["--db"]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/Missing value for flag: --db/);
    const r2 = await invoke(["--db="]);
    expect(r2.code).toBe(1);
    expect(r2.err).toMatch(/Missing value for flag: --db/);
  });

  test("invalid flags exit 1 through the pre-validation catch", async () => {
    const r = await invoke(["stats", "--bogus=1"]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/Unknown flag: --bogus/);
    const r2 = await invoke(["stats", "--json=1"]);
    expect(r2.code).toBe(1);
    expect(r2.err).toMatch(/Flag --json does not accept a value/);
  });

  test("an unknown command exits 1 via the isKnownAdminCommand guard", async () => {
    const r = await invoke(["frobnicate"]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/Unknown command: frobnicate/);
  });

  test("check-config entry branch runs offline and exits 0", async () => {
    const r = await invoke(["check-config"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Config OK");
  });

  test("list-assets entry branch lists entries without opening SQLite", async () => {
    const r = await invoke([
      "list-assets",
      "--assets-dir",
      REPO_ROOT,
      "--prefix",
      "Bomb/",
      "--limit",
      "2",
    ]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Assets matched:");
  });

  test("render-font entry branch renders a PNG from the shipped font", async () => {
    const dir = freshTmp();
    const out = join(dir, "entry.png");
    const r = await invoke(["render-font", "CxDefault", "Hi", "--out", out, "--assets-dir", REPO_ROOT]);
    expect(r.code).toBe(0);
    expect(existsSync(out)).toBe(true);
  });

  test("export-asset entry branch writes a real PNG without opening SQLite", async () => {
    const dir = freshTmp();
    const out = join(dir, "entry.png");
    const r = await invoke([
      "export-asset",
      "Fx:Bomb/Bomb00",
      "--png",
      "--out",
      out,
      "--assets-dir",
      REPO_ROOT,
    ]);
    expect(r.code).toBe(0);
    expect(existsSync(out)).toBe(true);
  });

  test("export-map-catalog entry branch writes a catalog file", async () => {
    const dir = freshTmp();
    const out = join(dir, "catalog.json");
    const r = await invoke(["export-map-catalog", "--out", out, "--assets-dir", REPO_ROOT]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Exported Map Catalog: /);
    expect(existsSync(out)).toBe(true);
  }, 60_000);

  test("inspect-assets entry reports a non-ok audit via exit code 1", async () => {
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), new Uint8Array([1, 2, 3, 4])); // corrupt -> errors
    const r = await invoke(["inspect-assets", dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAILED/);
  });

  test("DB-backed command opens the --db path and prints stats", async () => {
    const dir = freshTmp();
    const dbPath = join(dir, "entry.db");
    const r = await invoke(["--db", dbPath, "stats"]);
    expect(r.code).toBeNull(); // DB success path returns without calling injected exit
    expect(r.out).toContain("schema_version");
    expect(r.out).toContain("accounts");
  });

  test("DB-backed command failure sets process.exitCode=1 without calling injected exit", async () => {
    const dir = freshTmp();
    const dbPath = join(dir, "entry-fail.db");
    const r = await invoke(["--db", dbPath, "delete-account", "ghost_user_phase231c", "--confirm"]);
    expect(r.code).toBeNull();
    expect(r.err).toMatch(/Account not found/);
    expect(process.exitCode).toBe(1);
  });

  test("invalid BNB_CONFIG_FILE exits 1 before SQLite is touched", async () => {
    const dir = freshTmp();
    const cfgPath = join(dir, "broken.json");
    writeFileSync(cfgPath, "{ not json", "utf8");
    process.env.BNB_CONFIG_FILE = cfgPath;
    const r = await invoke(["stats"]);
    expect(r.code).toBe(1);
    expect(r.err.length).toBeGreaterThan(0);
  });
});

describe("Phase 231c: export-asset JSON payload arms", () => {
  test("--json on Fx:MP3/Village emits the ogg-vorbis payload", async () => {
    const out = join(freshTmp(), "village.json");
    const msg = await runExportAsset("Fx:MP3/Village", { assetsDir: REPO_ROOT, outPath: out, json: true });
    expect(msg).toContain("Exported JSON: Fx:MP3/Village");
    const parsed = JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>;
    expect(parsed.format).toBe("ogg-vorbis");
    expect(parsed.sampleRate).toBe(44100);
    expect(parsed.channels).toBe(2);
    expect(String(parsed.vendor)).toContain("libVorbis");
  });

  test("--json on Fx:Map/Bonus01 emits the map payload with resolved names", async () => {
    const out = join(freshTmp(), "bonus01.json");
    await runExportAsset("Fx:Map/Bonus01", { assetsDir: REPO_ROOT, outPath: out, json: true });
    const parsed = JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>;
    expect(parsed.header).toBeTruthy();
    expect(Array.isArray(parsed.dropOverrides)).toBe(true);
    expect(Array.isArray(parsed.groundIdx)).toBe(true);
    expect(typeof parsed.scriptByteLength).toBe("number");
  });

  test("--json on a synthetic map without ObjectTable still emits the payload (optional name resolution)", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Test01", payload: buildSyntheticMapBinary("<map/>") },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const out = join(dir, "test01.json");
    await runExportAsset("Fx:Map/Test01", { assetsDir: dir, outPath: out, json: true });
    const parsed = JSON.parse(readFileSync(out, "utf8")) as {
      header: { spawnCount: number };
      scriptText: string;
    };
    expect(parsed.header.spawnCount).toBe(1);
    expect(parsed.scriptText).toBe("<map/>");
  });

  test("--json on the Fx attr tables emits parseable attr payloads", async () => {
    const bomber = join(freshTmp(), "bomber.json");
    await runExportAsset("Fx:Attr/BomberAttr", { assetsDir: REPO_ROOT, outPath: bomber, json: true });
    const bomberParsed = JSON.parse(readFileSync(bomber, "utf8")) as unknown;
    expect(Array.isArray(bomberParsed)).toBe(true);
    expect((bomberParsed as unknown[]).length).toBeGreaterThan(0);

    const item = join(freshTmp(), "item.json");
    await runExportAsset("Fx:Attr/ItemAttr", { assetsDir: REPO_ROOT, outPath: item, json: true });
    const itemParsed = JSON.parse(readFileSync(item, "utf8")) as Record<string, unknown>;
    expect(itemParsed.dropRate).toBeDefined();

    const group = join(freshTmp(), "group.json");
    await runExportAsset("Fx:Attr/MapGroup", { assetsDir: REPO_ROOT, outPath: group, json: true });
    const groupParsed = JSON.parse(readFileSync(group, "utf8")) as unknown;
    expect(Array.isArray(groupParsed)).toBe(true);
  });

  test("--json on Fx:ObjectTable/ObjectTable emits the index/leaf payload", async () => {
    const out = join(freshTmp(), "ot.json");
    await runExportAsset("Fx:ObjectTable/ObjectTable", { assetsDir: REPO_ROOT, outPath: out, json: true });
    const parsed = JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>;
    expect(parsed.entryCount).toBeGreaterThan(0);
    expect(parsed.leafCount).toBeGreaterThan(0);
    expect(Array.isArray(parsed.leaves)).toBe(true);
    expect(parsed.exactContiguous).toBe(true);
  });

  test("--json on localization entries emits the tileinfo/clientstring/fxlang/text payloads", async () => {
    const specs: Array<[string, (parsed: unknown) => void]> = [
      ["TileInfo/TileInfoList", (p) => expect(Array.isArray(p)).toBe(true)],
      ["ClientData/ClientString", (p) => expect(p).toBeTruthy()],
      ["Xml/Init", (p) => expect((p as Record<string, unknown>).nation).toBeTruthy()],
      ["Etc/FxLang", (p) => expect((p as Record<string, unknown>).totalKeys).toBeGreaterThan(0)],
      ["StageCredit/Credit", (p) => expect(String((p as Record<string, unknown>).text).length).toBeGreaterThan(0)],
      ["Help/Help", (p) => expect(String((p as Record<string, unknown>).text).length).toBeGreaterThan(0)],
      ["NoticeImg/Contract", (p) => expect(String((p as Record<string, unknown>).text).length).toBeGreaterThan(0)],
    ];
    for (const [entry, assert] of specs) {
      const out = join(freshTmp(), "loc.json");
      await runExportAsset(`Fx:${entry}`, { assetsDir: REPO_ROOT, outPath: out, json: true });
      assert(JSON.parse(readFileSync(out, "utf8")));
    }
  });

  test("--json on the nested PACK0001 entry emits the nested archive payload", async () => {
    const out = join(freshTmp(), "nested.json");
    await runExportAsset("CharTE:IDDX/A06_20_0005", { assetsDir: REPO_ROOT, outPath: out, json: true });
    const parsed = JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>;
    expect(parsed.magic).toBe("PACK0001");
    expect(Array.isArray(parsed.entries)).toBe(true);
    expect((parsed.entries as unknown[]).length).toBeGreaterThan(0);
    expect(parsed.version).toBe(15);
  });

  test("--json on a minimap entry emits the minimap-zlib-sprite-v2 payload", async () => {
    const out = join(freshTmp(), "mm.json");
    await runExportAsset("Fx:Etc/Bonus01_mm", { assetsDir: REPO_ROOT, outPath: out, json: true });
    const parsed = JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>;
    expect(parsed.format).toBe("minimap-zlib-sprite-v2");
    expect(parsed.uncompressedSize).toBeGreaterThan(0);
  });

  test("--json on an unrecognized binary entry falls back to the binary payload", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Misc/Blob", payload: new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04]) },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const out = join(dir, "blob.json");
    await runExportAsset("Fx:Misc/Blob", { assetsDir: dir, outPath: out, json: true });
    const parsed = JSON.parse(readFileSync(out, "utf8")) as Record<string, unknown>;
    expect(parsed.format).toBe("binary");
    expect(parsed.magicHex).toBe("deadbeef01020304");
    expect(parsed.encrypted).toBe(false);
    expect(parsed.crcOk).toBe(true);
  });
});

describe("Phase 231c: export-asset PNG/APNG render arms (real assets & synthetic fixtures)", () => {
  test("--png --sheet --scale 2 on a plain sprite scales the composed sheet", async () => {
    const out = join(freshTmp(), "sheet.png");
    const msg = await runExportAsset("Fx:Bomb/Bomb00", {
      assetsDir: REPO_ROOT,
      outPath: out,
      png: true,
      sheet: true,
      scale: 2,
    });
    expect(msg).toMatch(/Exported Sprite Sheet PNG/);
  });

  test("--png --frame 1 --scale 2 exports a scaled single frame", async () => {
    const out = join(freshTmp(), "frame.png");
    const msg = await runExportAsset("Fx:Bomb/Bomb00", {
      assetsDir: REPO_ROOT,
      outPath: out,
      png: true,
      frame: 1,
      scale: 2,
    });
    expect(msg).toMatch(/Exported PNG: Fx:Bomb\/Bomb00 frame 1\//);
  });

  test("--apng --scale 2 on a plain sprite scales frames", async () => {
    const out = join(freshTmp(), "bomb.apng");
    const msg = await runExportAsset("Fx:Bomb/Bomb00", {
      assetsDir: REPO_ROOT,
      outPath: out,
      apng: true,
      scale: 2,
    });
    expect(msg).toMatch(/Exported APNG/);
  });

  test("--apng --fps and --apng --delay-ms produce the fps / ms-per-step timing labels", async () => {
    const outFps = join(freshTmp(), "fps.apng");
    const msgFps = await runExportAsset("Fx:ObjectTable/ObjectTable!Bomb/Bomb", {
      assetsDir: REPO_ROOT,
      outPath: outFps,
      apng: true,
      fps: 10,
    });
    expect(msgFps).toMatch(/10fps/);
    const outMs = join(freshTmp(), "ms.apng");
    const msgMs = await runExportAsset("Fx:ObjectTable/ObjectTable!Bomb/Bomb", {
      assetsDir: REPO_ROOT,
      outPath: outMs,
      apng: true,
      delayMs: 33,
    });
    expect(msgMs).toMatch(/33ms\/step/);
  });

  test("--apng --scale 2 on an ObjectTable leaf scales frames", async () => {
    const out = join(freshTmp(), "bomb-scaled.apng");
    const msg = await runExportAsset("Fx:ObjectTable/ObjectTable!Bomb/Bomb", {
      assetsDir: REPO_ROOT,
      outPath: out,
      apng: true,
      scale: 2,
    });
    expect(msg).toMatch(/Exported ObjectTable APNG/);
    expect(msg).toContain("[0 Default]");
  });

  test("--png --frame beyond the step range rejects with a clear error", async () => {
    const out = join(freshTmp(), "oob.png");
    await expect(
      runExportAsset("Fx:ObjectTable/ObjectTable!Bomb/Bomb", {
        assetsDir: REPO_ROOT,
        outPath: out,
        png: true,
        frame: 99,
      }),
    ).rejects.toThrow(/Step index #99 out of range/);
  });

  test("--png --sheet --scale 2 on an ObjectTable leaf scales the sheet", async () => {
    const out = join(freshTmp(), "box-sheet.png");
    const msg = await runExportAsset("Fx:ObjectTable/ObjectTable!Tile00_Box/BoxOrange", {
      assetsDir: REPO_ROOT,
      outPath: out,
      png: true,
      sheet: true,
      scale: 2,
      state: "Broken",
    });
    expect(msg).toMatch(/Exported ObjectTable Sheet PNG/);
  });

  test("--apng on Fx:Map/Bonus01 renders the animated map arm", async () => {
    const out = join(freshTmp(), "bonus.apng");
    const msg = await runExportAsset("Fx:Map/Bonus01", {
      assetsDir: REPO_ROOT,
      outPath: out,
      apng: true,
      maxFrames: 2,
      spawns: true,
      items: true,
      itemAnimTicks: 2,
      maxCycleTicks: 24,
      scale: 2,
    });
    expect(msg).toMatch(/Exported Animated Map APNG/);
    expect(msg).toContain("items=");
  });

  test("--png --textured --items --spawns renders the 2.5D map textured arm", async () => {
    const out = join(freshTmp(), "bonus-tex.png");
    const msg = await runExportAsset("Fx:Map/Bonus01", {
      assetsDir: REPO_ROOT,
      outPath: out,
      png: true,
      textured: true,
      items: true,
      spawns: true,
      scale: 2,
    });
    expect(msg).toMatch(/Exported Textured Map PNG/);
    expect(msg).toContain("items=");
  });

  test("--png --scale 2 on a map renders the collision grid scaled", async () => {
    const out = join(freshTmp(), "bonus-grid.png");
    const msg = await runExportAsset("Fx:Map/Bonus01", {
      assetsDir: REPO_ROOT,
      outPath: out,
      png: true,
      scale: 2,
    });
    expect(msg).toMatch(/Exported Map Grid PNG/);
  });

  test("--png on a synthetic map without ObjectTable/TileInfo rejects with a clear error", async () => {
    const { idxBytes, iddBytes } = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Test01", payload: mkMapBinary(1) },
    ]);
    const dir = freshTmp();
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), iddBytes);
    const out = join(dir, "test.png");
    await expect(
      runExportAsset("Fx:Map/Test01", { assetsDir: dir, outPath: out, png: true }),
    ).rejects.toThrow(/missing ObjectTable\/ObjectTable or TileInfo\/TileInfoList/);
  });

  test("runListAssets() with no options exercises the default-parameter arm", async () => {
    const out = await runListAssets(undefined);
    expect(out).toContain("Assets matched:");
  });

  test("runAdminCommand wires export-asset flags through to runExportAsset", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const out = join(freshTmp(), "dispatch.png");
      const msg = await runAdminCommand(db, [
        "export-asset",
        "Fx:Bomb/Bomb00",
        "--png",
        "--out",
        out,
        "--assets-dir",
        REPO_ROOT,
      ]);
      expect(msg).toContain("Exported PNG:");
      expect(existsSync(out)).toBe(true);
    } finally {
      db.close();
    }
  });

  test("runAdminCommand inspect-assets surfaces a non-ok audit as an error", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const dir = freshTmp();
      writeFileSync(join(dir, "Fx.idx"), new Uint8Array([1, 2, 3, 4]));
      await expect(runAdminCommand(db, ["inspect-assets", dir])).rejects.toThrow(/FAILED/);
    } finally {
      db.close();
    }
  });

  test("runAdminCommand rejects boolean-flag=value and unknown --key=value before dispatch", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      await expect(runAdminCommand(db, ["stats", "--json=1"])).rejects.toThrow(
        /Flag --json does not accept a value/,
      );
      await expect(runAdminCommand(db, ["stats", "--bogus=1"])).rejects.toThrow(/Unknown flag: --bogus/);
    } finally {
      db.close();
    }
  });
});

describe("Phase 231c: runInspectAssets non-JSON audit output arms", () => {
  test("empty synthetic pack prints 'none checked' plus cross-check [ERROR] lines", async () => {
    const dir = freshTmp();
    const { idxBytes } = buildPackFixture(PACK_KEY_FX, []);
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    const res = await runInspectAssets(dir, {});
    expect(res.ok).toBe(false);
    expect(res.output).toContain("none checked");
    expect(res.output).toMatch(/\[ERROR\] Map #/);
  });

  test("a Village10 entry with garbage bytes reports MapHeaders 0/1 and the FAILED line", async () => {
    const dir = freshTmp();
    const bogus = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Village10", payload: new Uint8Array([0xde, 0xad, 0xbe, 0xef]) },
    ]);
    writeFileSync(join(dir, "Fx.idx"), bogus.idxBytes);
    writeFileSync(join(dir, "Fx.idd"), bogus.iddBytes);
    const res = await runInspectAssets(dir, { verifyMaps: true });
    expect(res.output).toContain("MapHeaders: 0/1");
    expect(res.output).toMatch(/FAILED: /);
    expect(res.output).toMatch(/\[ERROR\]/);
  });

  test("a valid Village10 spawnCount=1 map prints the header line and the maxPlayers [WARN]", async () => {
    const dir = freshTmp();
    const good = buildPackFixture(PACK_KEY_FX, [
      { name: "Map/Village10", payload: mkMapBinary(1) },
    ]);
    writeFileSync(join(dir, "Fx.idx"), good.idxBytes);
    writeFileSync(join(dir, "Fx.idd"), good.iddBytes);
    const res = await runInspectAssets(dir, { verifyMaps: true });
    expect(res.output).toContain("MapHeaders: 1/1");
    expect(res.output).toContain("#1");
    expect(res.output).toContain("Map/Village10");
    expect(res.output).toMatch(/\[WARN\].*maxPlayers=6 exceeds binary spawnCount=1/);
  });
});

describe("Phase 231c.1: residual adminCli guard arms", () => {
  test("--db=PATH (equals form) opens that database", async () => {
    const dir = freshTmp();
    const dbPath = join(dir, "equals.db");
    const logs: string[] = [];
    const origLog = console.log;
    console.log = (...a: unknown[]) => {
      logs.push(a.map(String).join(" "));
    };
    try {
      const box: { code: number | null } = { code: null };
      await runCliEntry([`--db=${dbPath}`, "stats"], (c) => {
        box.code = c;
      });
      expect(box.code).toBeNull(); // DB success path does not call injected exit
    } finally {
      console.log = origLog;
    }
    expect(logs.join("\n")).toContain("schema_version");
  });

  test("arguments after a bare -- pass through verbatim", async () => {
    const dir = freshTmp();
    const dbPath = join(dir, "dashdash.db");
    const logs: string[] = [];
    const origLog = console.log;
    console.log = (...a: unknown[]) => {
      logs.push(a.map(String).join(" "));
    };
    try {
      const box: { code: number | null } = { code: null };
      await runCliEntry(["--db", dbPath, "--", "stats"], (c) => {
        box.code = c;
      });
      expect(box.code).toBeNull();
    } finally {
      console.log = origLog;
    }
    expect(logs.join("\n")).toContain("schema_version");
  });

  test("a command after the double-dash short-circuits to help exit 0", async () => {
    const logs: string[] = [];
    const origLog = console.log;
    console.log = (...a: unknown[]) => {
      logs.push(a.map(String).join(" "));
    };
    try {
      const box: { code: number | null } = { code: null };
      await runCliEntry(["--", "help"], (c) => {
        box.code = c;
      });
      expect(box.code).toBe(0);
    } finally {
      console.log = origLog;
    }
    expect(logs.join("\n")).toContain("BnB TW v34 GM / Admin CLI");
  });

  test("runCliSubcommand reports command failures with exit code 1", async () => {
    const errs: string[] = [];
    const origLog = console.log;
    const origErr = console.error;
    console.log = () => undefined;
    console.error = (...a: unknown[]) => {
      errs.push(a.map(String).join(" "));
    };
    try {
      const box: { code: number | null } = { code: null };
      // --limit out of range makes runListAssets throw inside the subcommand wrapper
      await runCliEntry(["list-assets", "--assets-dir", REPO_ROOT, "--limit", "99999"], (c) => {
        box.code = c;
      });
      expect(box.code).toBe(1);
      expect(errs.join("\n")).toMatch(/Invalid --limit/);
    } finally {
      console.log = origLog;
      console.error = origErr;
      process.exitCode = 0;
    }
  });

  test("runAdminCommand accepts VALUE flags in --key=value form", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const out = await runAdminCommand(db, ["list-coupon-redemptions", "--limit=50"]);
      expect(typeof out).toBe("string"); // empty coupon table -> empty output, no flag error
    } finally {
      db.close();
    }
  });

  test("list-coupon-redemptions rejects --limit above 500", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      await expect(runAdminCommand(db, ["list-coupon-redemptions", "--limit", "501"])).rejects.toThrow(
        /Usage: list-coupon-redemptions/,
      );
      // positional overflow arm: code + two extra positional args
      await expect(runAdminCommand(db, ["list-coupon-redemptions", "AAA", "BBB", "CCC"])).rejects.toThrow(
        /Usage: list-coupon-redemptions/,
      );
    } finally {
      db.close();
    }
  });

  test("db-check surfaces a foreign-key violation as an error summary", async () => {
    const dir = freshTmp();
    const dbPath = join(dir, "fk-violation.db");
    // Fabricate a dangling child row with FK enforcement disabled, then re-enable it.
    const setup = new GameDatabase(dbPath, { seedWelcomeCoupon: false });
    setup.db.exec("PRAGMA foreign_keys = OFF");
    setup.db.query("INSERT INTO characters (account_id, nickname) VALUES (?, ?)").run(999_999, "GhostNick999");
    setup.db.exec("PRAGMA foreign_keys = ON");
    setup.close();
    const db = new GameDatabase(dbPath, { seedWelcomeCoupon: false });
    try {
      await expect(runAdminCommand(db, ["db-check"])).rejects.toThrow(/Foreign Keys/);
    } finally {
      db.close();
    }
  });

  test("render-font with an explicit hex outline exercises the parseHexRgba arm", () => {
    const dir = freshTmp();
    const out = join(dir, "outline.png");
    const msg = runRenderFont("CxDefault", "Hi", {
      assetsDir: REPO_ROOT,
      outPath: out,
      outline: "#ff8800",
      fg: "#001122",
      bg: "#ffffff",
    });
    expect(msg).toContain("Rendered Font PNG");
    expect(existsSync(out)).toBe(true);
  });

  test("render-font accepts an absolute font path (slash-containing font spec)", () => {
    const dir = freshTmp();
    const out = join(dir, "abs.png");
    const msg = runRenderFont(join(REPO_ROOT, "CxDefault.fft"), "Hi", { outPath: out });
    expect(msg).toContain("Rendered Font PNG");
    expect(existsSync(out)).toBe(true);
  });

  test("runAdminCommand dispatches export-map-catalog end to end", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const dir = freshTmp();
      const out = join(dir, "dispatched.json");
      const msg = await runAdminCommand(db, [
        "export-map-catalog",
        "--out",
        out,
        "--assets-dir",
        REPO_ROOT,
      ]);
      expect(msg).toContain("Exported Map Catalog:");
      expect(existsSync(out)).toBe(true);
    } finally {
      db.close();
    }
  }, 60_000);

  test("runAdminCommand dispatches render-font end to end", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const dir = freshTmp();
      const out = join(dir, "font.png");
      const msg = await runAdminCommand(db, [
        "render-font",
        "CxDefault",
        "Hi",
        "--out",
        out,
        "--assets-dir",
        REPO_ROOT,
      ]);
      expect(msg).toContain("Rendered Font PNG");
      expect(existsSync(out)).toBe(true);
    } finally {
      db.close();
    }
  });

  test("ObjectTable frame PNG without --scale exercises the scale=1 arm", async () => {
    const out = join(freshTmp(), "frame.png");
    const msg = await runExportAsset("Fx:ObjectTable/ObjectTable!Bomb/Bomb", {
      assetsDir: REPO_ROOT,
      outPath: out,
      png: true,
    });
    expect(msg).toMatch(/Exported ObjectTable Frame PNG/);
  });

  test("Fx:Map APNG --fps produces the fps timing label and scale=1 rgba arm", async () => {
    const out = join(freshTmp(), "map-fps.apng");
    const msg = await runExportAsset("Fx:Map/Bonus01", {
      assetsDir: REPO_ROOT,
      outPath: out,
      apng: true,
      maxFrames: 2,
      fps: 12,
    });
    expect(msg).toMatch(/12fps/);
    expect(msg).not.toContain("items="); // items label omitted without --items
  });

  test("Fx:Map APNG --delay-ms produces the ms/frame timing label", async () => {
    const out = join(freshTmp(), "map-ms.apng");
    const msg = await runExportAsset("Fx:Map/Bonus01", {
      assetsDir: REPO_ROOT,
      outPath: out,
      apng: true,
      maxFrames: 2,
      delayMs: 17,
    });
    expect(msg).toMatch(/17ms\/frame/);
  });
});

/** Parameterized mkPack0001 with inner entry offset/key/crc control (CharTE pack → TE keys). */
function mkPack0001v(opts: {
  innerName?: string;
  innerIdd?: Uint8Array;
  innerOffset?: number;
  innerKey?: number;
  innerCrc?: number;
}): Uint8Array {
  const enc = new TextEncoder();
  const innerName = opts.innerName ?? "foo/bar";
  const innerIdd = opts.innerIdd ?? enc.encode("HELLO_INNER");
  const nameBytes = enc.encode(innerName);
  const idxPlainLen = 12 + 4 + nameBytes.length + 16;
  const idxPlain = new Uint8Array(idxPlainLen);
  const idv = new DataView(idxPlain.buffer);
  idv.setUint32(0, 0, true);
  idv.setUint32(4, 15, true);
  idv.setUint32(8, 1, true);
  idv.setUint32(12, nameBytes.length, true);
  idxPlain.set(nameBytes, 16);
  idv.setUint32(16 + nameBytes.length, opts.innerOffset ?? 0, true);
  idv.setUint32(16 + nameBytes.length + 4, innerIdd.length, true);
  idv.setUint32(16 + nameBytes.length + 8, opts.innerKey ?? 0, true);
  idv.setUint32(16 + nameBytes.length + 12, opts.innerCrc ?? 0, true);
  const c1 = deflateSync(encryptPackIndex(idxPlain, PACK_KEY_TE));
  const c2 = deflateSync(innerIdd);
  const p01 = new Uint8Array(8 + 8 + c1.length + 8 + c2.length);
  p01.set(enc.encode("PACK0001"), 0);
  const pdv = new DataView(p01.buffer);
  pdv.setUint32(8, c1.length, true);
  pdv.setUint32(12, idxPlain.length, true);
  p01.set(c1, 16);
  pdv.setUint32(16 + c1.length, c2.length, true);
  pdv.setUint32(20 + c1.length, innerIdd.length, true);
  p01.set(c2, 24 + c1.length);
  return p01;
}

describe("Phase 231d: deep-audit corrupt-fixture arms (encrypted fixtures)", () => {
  /** One mega corrupt fixture; every entry fails exactly one deep-audit arm on purpose. */
  function buildDeepAuditFixture(): string {
    const enc = new TextEncoder();
    const dir = freshTmp();
    const otPlain = buildObjectTable([
      {
        name: "Tile/Ground0",
        stateName: "Default",
        spritePath: "Sprite/BogusMissing",
        steps: [[0, 10]],
      },
    ]).buf;
    const fxEntries = [
      // encrypted entries: decrypt -> garbage -> parser throws
      {
        name: "Map/Bad01",
        payload: encryptPackEntry(new Uint8Array(64).fill(0x77), 101),
        key: 101,
        crc: 0xdeadbeef, // CRC mismatch arm (deep-audit outerCrcFailed)
      },
      {
        name: "Map/ScriptBad",
        payload: encryptPackEntry(buildSyntheticMapBinary("<unclosed>"), 102),
        key: 102,
        crc: 0xdeadbeef, // CRC mismatch arm for this encrypted entry too
      },
      {
        name: "Map/Cross01",
        payload: encryptPackEntry(
          buildSyntheticMapBinary(undefined, {
            groundTile: 0,
            dropOverrides: [{ name: "UnknownDrop", weight: 7 }],
          }),
          103,
        ),
        key: 103,
      },
      {
        name: "Attr/BomberAttr",
        payload: encryptPackEntry(new Uint8Array([0xff, 0xff, 0xff, 0x7f, 1, 2, 3, 4]), 104),
        key: 104,
      },
      {
        name: "Attr/MapGroup",
        payload: encryptPackEntry(new Uint8Array(32).fill(0xee), 105),
        key: 105,
      },
      { name: "Attr/ItemAttr", payload: encryptPackEntry(new Uint8Array(12), 106), key: 106 },
      { name: "ObjectTable/ObjectTable", payload: encryptPackEntry(otPlain, 107), key: 107 },
      // unencrypted text/XML entries: garbage -> parser throws
      { name: "TileInfo/TileInfoList", payload: new Uint8Array(16).fill(0xff) },
      { name: "ClientData/ClientString", payload: new Uint8Array(16).fill(0xff) },
      { name: "Xml/Init", payload: new Uint8Array(16).fill(0xff) },
      { name: "Etc/FxLang", payload: new Uint8Array(16).fill(0xff) },
      { name: "StageCredit/Credit", payload: new Uint8Array([0x41, 0x00, 0x42]) },
      { name: "NoticeImg/Bad", payload: new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]) },
      { name: "MP3/Bad", payload: new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x01, 0x02, 0x03]) },
      { name: "Etc/Thumbs.db", payload: new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]) },
      { name: "Etc/Bad_mm", payload: new Uint8Array([0x78, 0x9c, 0xff, 0xff, 0xff]) },
      { name: "Trail/Space ", payload: new Uint8Array([0x41]) },
      { name: "Zero/Empty", payload: new Uint8Array(0) },
    ];
    const fx = buildPackFixture(PACK_KEY_FX, fxEntries);
    writeFileSync(join(dir, "Fx.idx"), fx.idxBytes);
    writeFileSync(join(dir, "Fx.idd"), fx.iddBytes);

    const teEntries = [
      { name: "TRAIL/Space ", payload: new Uint8Array([0x41]) }, // same lowercased name as Fx -> collision
      { name: "IDDX/Bad", payload: new Uint8Array([...enc.encode("PACK0001"), 0, 0, 0, 0, 0, 0, 0, 0]) },
      { name: "IDDX/InnerOOB", payload: mkPack0001v({ innerOffset: 9999 }) },
      { name: "IDDX/InnerCrc", payload: mkPack0001v({ innerKey: 500, innerCrc: 0xdeadbeef }) },
    ];
    const te = buildPackFixture(PACK_KEY_TE, teEntries);
    writeFileSync(join(dir, "CharTE.idx"), te.idxBytes);
    writeFileSync(join(dir, "CharTE.idd"), te.iddBytes);

    // corrupt companion font + ssd present in assetsDir -> fontsFailed / ssdFailed arms
    writeFileSync(join(dir, "CxDefault.fft"), new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
    writeFileSync(join(dir, "csysstr.ssd"), new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
    return dir;
  }

  test("deep audit reports every injected failure arm with matching counters", async () => {
    const dir = buildDeepAuditFixture();
    const report = await inspectClientAssets(dir, [], { deep: true });
    expect(report.ok).toBe(false);
    const errs = report.errors.join("\n");
    expect(errs).toMatch(/deep Fx:Map\/Bad01/);
    expect(errs).toMatch(/invalid XML script/);
    expect(errs).toMatch(/deep Fx:Attr\/BomberAttr/);
    expect(errs).toMatch(/deep Fx:Attr\/MapGroup/);
    expect(errs).toMatch(/deep Fx:TileInfo\/TileInfoList/);
    expect(errs).toMatch(/deep Fx:ClientData\/ClientString/);
    expect(errs).toMatch(/deep Fx:Xml\/Init/);
    expect(errs).toMatch(/deep Fx:Etc\/FxLang/);
    expect(errs).toMatch(/invalid CP950 text document/);
    expect(errs).toMatch(/invalid JPEG/);
    expect(errs).toMatch(/invalid Ogg Vorbis/);
    expect(errs).toMatch(/deep CharTE:IDDX\/Bad/);
    expect(errs).toMatch(/slice out of bounds/);
    expect(errs).toMatch(/CRC-32 mismatch/);
    expect(errs).toMatch(/deep Fx:Etc\/Bad_mm/);
    expect(errs).toMatch(/deep mapTile Tile\/Ground0: missing sprite/);
    expect(errs).toMatch(/deep mapFixedItem Bomb: missing ItemAttr\/sprite/);
    expect(errs).toMatch(/deep font CxDefault\.fft/);
    expect(errs).toMatch(/deep ssd csysstr\.ssd/);

    const d = report.deepAudit!;
    expect(d).toBeDefined();
    expect(d.mapsFullFailed).toBe(1);
    expect(d.mapsFullOk).toBe(2); // ScriptBad + Cross01 parse fine
    expect(d.mapScriptsFailed).toBe(1);
    expect(d.bomberAttrCount).toBeNull();
    expect(d.mapGroupCount).toBeNull();
    expect(d.itemAttrCount).toBe(0);
    expect(d.mapFixedItemsFailed).toBe(1);
    expect(d.mapDropOverridesUnknown).toEqual(["Map/Cross01:UnknownDrop"]);
    expect(d.mapTileLeavesFailed).toBe(1);
    expect(d.objectTableLeavesOk).toBe(1);
    expect(d.textDocsFailed).toBe(1);
    expect(d.jpegFailed).toBe(1);
    expect(d.oggFailed).toBe(1);
    expect(d.minimapsFailed).toBe(1);
    expect(d.pack0001Failed).toBe(1);
    expect(d.pack0001InnerFilesFailed).toBe(2);
    expect(d.tileInfoCount).toBeNull();
    expect(d.clientStringCount).toBeNull();
    expect(d.xmlInitNation).toBeNull();
    expect(d.fxLangKeys).toBeNull();
    expect(d.zeroByteEntries).toContain("Fx:Zero/Empty");
    expect(d.trailingSpaceEntries).toContain("Fx:Trail/Space ");
    expect(d.crossPackCollisions).toEqual(["trail/space  (Fx, CharTE)"]);
    expect(d.thumbsDbEntries).toEqual(["Fx:Etc/Thumbs.db"]);
    expect(d.fontsFailed).toBe(1);
    expect(d.ssdFailed).toBe(1);
    expect(d.outerCrcFailed).toBe(2); // injected mismatches on Map/Bad01 + Map/ScriptBad
    expect(d.outerCrcOk).toBeGreaterThan(0);
  });

  test("deep audit flags a gap-containing (non-contiguous) ObjectTable as failed", async () => {
    const dir = freshTmp();
    const gapped = buildObjectTable([
      {
        name: "Tile/Ground0",
        stateName: "Default",
        spritePath: "Sprite/BogusMissing",
        steps: [[0, 10]],
      },
      {
        name: "Tile/Ground1",
        stateName: "Default",
        spritePath: "Sprite/BogusMissing",
        steps: [[0, 10]],
        gap: 16, // gap before the second leaf -> endOffset[0] != offset[1]
      },
    ]).buf;
    const fx = buildPackFixture(PACK_KEY_FX, [
      { name: "ObjectTable/ObjectTable", payload: encryptPackEntry(gapped, 201), key: 201 },
    ]);
    writeFileSync(join(dir, "Fx.idx"), fx.idxBytes);
    writeFileSync(join(dir, "Fx.idd"), fx.iddBytes);
    const report = await inspectClientAssets(dir, [], { deep: true });
    const errs = report.errors.join("\n");
    expect(errs).toMatch(/non-contiguous leaf layout/);
    expect(report.deepAudit!.objectTableLeavesFailed).toBe(1);
  });
});


/** Minimal valid Sprite v2 container: 1 frame 2x2 over one empty 2x2 atlas. */
function minimalSpriteV2(): Uint8Array {
  const raw = new Uint8Array(16 + 8 + 48 + 4);
  const dv = new DataView(raw.buffer);
  dv.setUint32(0, 1, true); // frameCount
  dv.setUint32(4, 2, true); // version
  dv.setUint32(8, 1, true); // atlasCount
  dv.setUint32(12, 0, true); // reserved
  dv.setUint32(16, 2, true); // atlas height (stored first)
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
  return raw;
}

/** Same shape but the single frame is 0x0 (left == right) — for the adminCli 0x0 PNG arm. */
function zeroFrameSpriteV2(): Uint8Array {
  const raw = minimalSpriteV2();
  const dv = new DataView(raw.buffer);
  dv.setInt32(24 + 16, 1, true); // left = 1
  dv.setInt32(24 + 24, 1, true); // right = 1
  dv.setInt32(24 + 20, 0, true); // top = 0
  dv.setInt32(24 + 28, 0, true); // bottom = 0
  return raw;
}

/** Frame crop exceeds the 2x2 atlas — parseSpriteV2 accepts it; decoders must reject it. */
function cropExceedsAtlasSpriteV2(): Uint8Array {
  const raw = minimalSpriteV2();
  const dv = new DataView(raw.buffer);
  dv.setInt32(24 + 24, 5, true); // right = 5 (> atlas width 2)
  dv.setInt32(24 + 32, 5, true); // canvasWidth
  return raw;
}

/** Parses as Sprite v2 but fails RLE scanline validation (rgb565 row overflow). */
function badRleSpriteV2(): Uint8Array {
  const raw = minimalSpriteV2();
  const grown = new Uint8Array(raw.length + 3);
  grown.set(raw);
  const dv = new DataView(grown.buffer);
  dv.setUint32(72, 3, true); // atlas dataLength = 3
  grown.set([0x42, 0x11, 0x22], 76); // tag 0x42: repeat-pixel run of 2 at row 0 col 0, then EOF mid-row
  return grown;
}

/** PACK0001 with multiple inner entries (TE keys, unencrypted inner payloads, crc=0). */
function mkPack0001Multi(entries: Array<{ name: string; data: Uint8Array; crc?: number }>): Uint8Array {
  const iddParts: Uint8Array[] = [];
  const meta: Array<{ name: string; offset: number; size: number; crc: number }> = [];
  let offset = 0;
  for (const e of entries) {
    iddParts.push(e.data);
    meta.push({ name: e.name, offset, size: e.data.length, crc: e.crc ?? 0 });
    offset += e.data.length;
  }
  const idxPlainLen = 12 + meta.reduce((sum, m) => sum + 4 + enc.encode(m.name).length + 16, 0);
  const idxPlain = new Uint8Array(idxPlainLen);
  const dv = new DataView(idxPlain.buffer);
  dv.setUint32(0, 0, true); // version
  dv.setUint32(4, 15, true); // indexFormat
  dv.setUint32(8, meta.length, true);
  let pos = 12;
  for (const m of meta) {
    const nb = enc.encode(m.name);
    dv.setUint32(pos, nb.length, true);
    idxPlain.set(nb, pos + 4);
    dv.setUint32(pos + 4 + nb.length, m.offset, true);
    dv.setUint32(pos + 4 + nb.length + 4, m.size, true);
    dv.setUint32(pos + 4 + nb.length + 8, 0, true); // key (plaintext)
    dv.setUint32(pos + 4 + nb.length + 12, m.crc >>> 0, true); // crc
    pos += 4 + nb.length + 16;
  }
  const c1 = deflateSync(encryptPackIndex(idxPlain, PACK_KEY_TE));
  const idd = concatBytes(iddParts);
  const c2 = deflateSync(idd);
  const out = new Uint8Array(8 + 8 + c1.length + 8 + c2.length);
  out.set(enc.encode("PACK0001"), 0);
  const odv = new DataView(out.buffer);
  odv.setUint32(8, c1.length, true);
  odv.setUint32(12, idxPlain.length, true);
  out.set(c1, 16);
  odv.setUint32(16 + c1.length, c2.length, true);
  odv.setUint32(20 + c1.length, idd.length, true);
  out.set(c2, 24 + c1.length);
  return out;
}

function writeFx(dir: string, entries: Array<{ name: string; payload: Uint8Array; key?: number; crc?: number }>): void {
  const fx = buildPackFixture(PACK_KEY_FX, entries);
  writeFileSync(join(dir, "Fx.idx"), fx.idxBytes);
  writeFileSync(join(dir, "Fx.idd"), fx.iddBytes);
}

function objectTableBytes(leaves: SynLeaf[]): Uint8Array {
  return buildObjectTable(leaves).buf;
}

const enc = new TextEncoder();

describe("Phase 231f: residual DA:0 arms", () => {


  const goodLeaf = (spritePath = "Sprite/MissingTile"): SynLeaf => ({
    name: "Tile/Ground0",
    stateName: "Default",
    spritePath,
    steps: [[0, 10]],
  });

  test("parseMapBinary: truncated section arms throw exact errors", () => {
    const buf = buildSyntheticMapBinary();
    // drops count at 184, dropRatePct at 188, fixedCount at 192, fixedItem nameLen at 196,
    // pathCount at 207, npcCount at 211, scriptLen at 215 (unscripted map).
    const at = (off: number, v: number): Uint8Array => {
      const b = buf.slice();
      new DataView(b.buffer).setUint32(off, v >>> 0, true);
      return b;
    };
    // NOTE: the bare "extraRect count truncated" arm is unreachable — parseMapHeader
    // pre-checks the same 88-byte bound before parseMapBinary runs (dead defense-in-depth).
    expect(() => parseMapBinary(at(84, 3).subarray(0, 100))).toThrow(/Map extraRects invalid\/truncated/);
    expect(() => parseMapBinary(buf.subarray(0, 184))).toThrow(/Map dropOverrides count truncated at offset 184/);
    expect(() => parseMapBinary(withDropCount1(buf).subarray(0, 192))).toThrow(/Map drop #0 invalid length 300/);
    expect(() => parseMapBinary(buf.subarray(0, 188))).toThrow(/Map dropRatePct\/fixedCount truncated at offset 188/);
    expect(() => parseMapBinary(at(196, 300).subarray(0, 200))).toThrow(/Map fixedItem #0 invalid length 300/);
    expect(() => parseMapBinary(buf.subarray(0, 207))).toThrow(/Map pathCount truncated at offset 207/);
    const onePath = at(207, 1).subarray(0, 215);
    onePath.set(new Uint8Array([0x88, 0x13, 0x00, 0x00]), 211); // ptCount = 5000
    expect(() => parseMapBinary(onePath)).toThrow(/Map path #0 points truncated \(ptCount=5000\)/);
    expect(() => parseMapBinary(buf.subarray(0, 211))).toThrow(/Map npcCount truncated at offset 211/);
    const oneNpc = at(211, 1).subarray(0, 219);
    oneNpc.set(new Uint8Array([0x2c, 0x01, 0x00, 0x00]), 215); // npc nameLen = 300
    expect(() => parseMapBinary(oneNpc)).toThrow(/Map npc #0 invalid length 300/);
    expect(() => parseMapBinary(buf.subarray(0, 215))).toThrow(/Map scriptLen truncated at offset 215/);
    // ExtraRects success arm: parsed values come through untouched
    const withRect = buildSyntheticMapBinary(undefined, { extraRects: [[10, 20, 110, 220]] });
    const parsed = parseMapBinary(withRect);
    expect(parsed.extraRects).toEqual([{ x0: 10, y0: 20, x1: 110, y1: 220 }]);
  });

  function withDropCount1(buf: Uint8Array): Uint8Array {
    const b = buf.slice();
    new DataView(b.buffer).setUint32(184, 1, true); // dropOverrides count = 1
    new DataView(b.buffer).setUint32(188, 300, true); // drop nameLen = 300 (> 256)
    return b;
  }

  test("parseAllObjectTableLeaves rejects a leaf with an invalid state nameLen", () => {
    const parts: number[] = [];
    pushU32(parts, 1); // 1 leaf
    const name = enc.encode("Tile/G");
    pushU32(parts, name.length);
    for (const b of name) parts.push(b);
    pushU32(parts, 18); // leaf offset right after the table
    const head = new Uint8Array(parts);
    const badBlob = buildPoisonedLeafBlob(); // stateCount=2, snLen=0xffffffff
    const buf = concatBytes([head, badBlob]);
    expect(() => parseAllObjectTableLeaves(buf)).toThrow(/nameLen invalid/);
  });

  test("deep audit: ObjectTable parse failure flips objectTableLeavesFailed and reports the pack error", async () => {
    const dir = freshTmp();
    const good = goodLeaf();
    const bad: SynLeaf = { ...good, name: "Tile/BadLeaf", steps: [[0, 10]] };
    // Craft the OT manually so the BadLeaf blob is unparsable while the index stays valid.
    const goodBlob = buildLeafBlob(1, good.steps, good.stateName, good.spritePath);
    const badBlob = buildPoisonedLeafBlob();
    const encL = new TextEncoder();
    const gb = encL.encode(good.name);
    const bb = encL.encode(bad.name);
    const tableLen = 4 + (4 + gb.length + 4) + (4 + bb.length + 4);
    const bodyParts: number[] = [];
    pushU32(bodyParts, 2);
    pushU32(bodyParts, gb.length);
    for (const b of gb) bodyParts.push(b);
    pushU32(bodyParts, tableLen);
    pushU32(bodyParts, bb.length);
    for (const b of bb) bodyParts.push(b);
    pushU32(bodyParts, tableLen + goodBlob.length);
    const buf = concatBytes([new Uint8Array(bodyParts), goodBlob, badBlob]);
    // deep-audit fixture entries must be ENCRYPTED — the objecttable/ arms only run for key !== 0 payloads
    writeFx(dir, [{ name: "ObjectTable/ObjectTable", payload: encryptPackEntry(buf, 201), key: 201 }]);
    const report = await inspectClientAssets(dir, [], { deep: true });
    expect(report.deepAudit!.objectTableLeavesFailed).toBe(1);
    expect(report.errors.join("\n")).toMatch(/deep Fx:ObjectTable\/ObjectTable/);
  });

  test("deep audit: out-of-range tile ObjectTable index increments mapTileLeavesFailed", async () => {
    const dir = freshTmp();
    const otBuf = objectTableBytes([goodLeaf()]);
    const tileIds = new Array(12).fill(9999);
    const mapBuf = buildSyntheticMapBinary(undefined, { tileIds });
    writeFx(dir, [
      { name: "ObjectTable/ObjectTable", payload: encryptPackEntry(otBuf, 201), key: 201 },
      { name: "Map/TileOob", payload: encryptPackEntry(mapBuf, 202), key: 202 },
    ]);
    const report = await inspectClientAssets(dir, [], { deep: true });
    expect(report.deepAudit!.mapTileLeavesFailed).toBe(1);
    expect(report.errors.join("\n")).toMatch(/deep mapTile #9999: invalid ObjectTable index/);
  });

  test("deep audit: malformed ItemAttr table reports the parse error and keeps count at zero", async () => {
    const dir = freshTmp();
    const otBuf = objectTableBytes([goodLeaf()]);
    // header: dropRate=0, reserved=0, shipCount=1 -> "ItemAttr ship 0 header truncated"
    const badItemAttr = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]);
    writeFx(dir, [
      { name: "ObjectTable/ObjectTable", payload: encryptPackEntry(otBuf, 201), key: 201 },
      { name: "Attr/ItemAttr", payload: encryptPackEntry(badItemAttr, 203), key: 203 },
    ]);
    const report = await inspectClientAssets(dir, [], { deep: true });
    expect(report.errors.join("\n")).toMatch(/deep Fx:Attr\/ItemAttr: ItemAttr ship 0 header truncated/);
    expect(report.deepAudit!.itemAttrCount).toBeNull();
  });

  test("deep audit: outer entry larger than Fx.idd reports 'exceeds Fx.idd length'", async () => {
    const dir = freshTmp();
    const idxBytes = buildIdxV15(
      [{ name: "Etc/Oob", offset: 0, size: 10_000, key: 0, crc: 0 }],
      PACK_KEY_FX,
    );
    writeFileSync(join(dir, "Fx.idx"), idxBytes);
    writeFileSync(join(dir, "Fx.idd"), new Uint8Array(16));
    const report = await inspectClientAssets(dir, [], { deep: true });
    expect(report.errors.join("\n")).toMatch(/deep Fx:Etc\/Oob: exceeds Fx\.idd length/);
  });

  test("deep audit: nested PACK0001 inner arms (gapped inner ObjectTable, live LayerAdjust pair, invalid inner RLE, outer RLE)", async () => {
    const dir = freshTmp();
    // CharTE fixture with three nested archives
    const gappedInnerOt = buildObjectTable([
      { name: "A/B", stateName: "Default", spritePath: "Sprite/MissingPair", steps: [[0, 4]] },
      { name: "C/D", stateName: "Default", spritePath: "Sprite/MissingPair", steps: [[0, 4]], gap: 8 },
    ]).buf;
    const pairInnerOt = buildObjectTable([
      { name: "AvatarDeco/Pair", stateName: "Default", spritePath: "Sprite/Pair", steps: [[0, 4]] },
    ]).buf;
    const innerGapped = mkPack0001Multi([{ name: "ObjectTable/CharTEObjectTable", data: gappedInnerOt }]);
    const innerOk = mkPack0001Multi([
      { name: "ObjectTable/CharTEObjectTable", data: pairInnerOt },
      { name: "Sprite/PairLayerAdjust", data: minimalSpriteV2() },
    ]);
    const innerBadRle = mkPack0001Multi([{ name: "Sprite/BadRle", data: badRleSpriteV2() }]);
    const te = buildPackFixture(PACK_KEY_TE, [
      { name: "IDDX/InnerGapped", payload: innerGapped },
      { name: "IDDX/InnerOk", payload: innerOk },
      { name: "IDDX/InnerBadRle", payload: innerBadRle },
    ]);
    writeFileSync(join(dir, "CharTE.idx"), te.idxBytes);
    writeFileSync(join(dir, "CharTE.idd"), te.iddBytes);
    // Fx fixture: valid ObjectTable + outer sprite whose atlas fails RLE validation
    writeFx(dir, [
      { name: "ObjectTable/ObjectTable", payload: objectTableBytes([goodLeaf()]) },
      { name: "Etc/BadRle", payload: badRleSpriteV2() },
    ]);
    const report = await inspectClientAssets(dir, [], { deep: true });
    const errs = report.errors.join("\n");
    expect(errs).toMatch(/InnerGapped!ObjectTable\/CharTEObjectTable: non-contiguous inner ObjectTable leaf layout/);
    expect(errs).toMatch(/InnerBadRle!Sprite\/BadRle: inner atlas #0 RLE invalid/);
    expect(errs).toMatch(/Etc\/BadRle: atlas #0 \(2x2\) RLE invalid/);
    const d = report.deepAudit!;
    expect(d.pack0001InnerFilesFailed).toBe(2);
    expect(d.pack0001InnerObjectTablesOk).toBe(1);
    expect(d.pack0001InnerLiveStates).toBe(1);
    expect(d.spritesFailed).toBe(1);
  });
});

describe("Phase 231f-2: render/resolve arms (textured + animated + ObjectTable resolvers)", () => {
  const goodLeafTile: SynLeaf = {
    name: "Tile/Ground0",
    stateName: "Default",
    spritePath: "Sprite/MissingTile",
    steps: [[0, 10]],
  };
  const badLeafTile: SynLeaf = {
    name: "Tile/BadLeaf",
    stateName: "Default",
    spritePath: "Sprite/BadLeaf",
    steps: [[0, 10]],
  };
  const flairLeaf: SynLeaf = {
    name: "Tile/Flair",
    stateName: "Tile Default", // endsWith(" default") — covers the `??` endsWith finder arm
    spritePath: "Sprite/MissingFlair",
    steps: [[0, 10]],
  };
  const idleLeaf: SynLeaf = {
    name: "Tile/Idle",
    stateName: "Idle", // neither exact nor suffix " default" — covers the `leaf.states[0]` fallback arm
    spritePath: "Sprite/MissingIdle",
    steps: [[0, 10]],
  };
  const cropLeafFx: SynLeaf = {
    name: "Tile/CropLeaf",
    stateName: "Default",
    spritePath: "Sprite/SpriteFrameOob",
    steps: [[0, 10]],
  };

  /** Fx fixture with a poisoned second leaf and an empty ItemAttr table (valid, parses to 0 rows). */
  function buildRenderFixture(dir: string, opts: { withBombSprite?: boolean; withCropLeaf?: boolean }): void {
    const encL = new TextEncoder();
    const leaves = [goodLeafTile, badLeafTile, flairLeaf, idleLeaf];
    if (opts.withCropLeaf) leaves.push(cropLeafFx);
    const goodBlob = buildLeafBlob(1, goodLeafTile.steps, goodLeafTile.stateName, goodLeafTile.spritePath);
    const badBlob = buildPoisonedLeafBlob();
    const flairBlob = buildLeafBlob(1, flairLeaf.steps, flairLeaf.stateName, flairLeaf.spritePath);
    const idleBlob = buildLeafBlob(1, idleLeaf.steps, idleLeaf.stateName, idleLeaf.spritePath);
    const cropBlob = opts.withCropLeaf
      ? buildLeafBlob(1, cropLeafFx.steps, cropLeafFx.stateName, cropLeafFx.spritePath)
      : null;
    const blobs = [goodBlob, badBlob, flairBlob, idleBlob];
    if (cropBlob) blobs.push(cropBlob);
    const offsets: number[] = [];
    let cursor = 4 + leaves.reduce((sum, l) => sum + 4 + encL.encode(l.name).length + 4, 0);
    for (const b of blobs) {
      offsets.push(cursor);
      cursor += b.length;
    }
    const parts: number[] = [];
    pushU32(parts, leaves.length);
    for (let i = 0; i < leaves.length; i++) {
      const nb = encL.encode(leaves[i]!.name);
      pushU32(parts, nb.length);
      for (const b of nb) parts.push(b);
      pushU32(parts, offsets[i]! >>> 0);
    }
    const otBuf = concatBytes([new Uint8Array(parts), ...blobs]);
    const tileIds = [0, 1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0];
    if (opts.withCropLeaf) tileIds[0] = 4;
    const mapBuf = buildSyntheticMapBinary(undefined, { tileIds, fixedItemAt: [1, 1] });
    const entries: Array<{ name: string; payload: Uint8Array }> = [
      { name: "ObjectTable/ObjectTable", payload: otBuf },
      { name: "Map/TexMap", payload: mapBuf },
      // valid empty ItemAttr table (dropRate=0, shipCount=0) so the fixedItem sprite lookup runs
      { name: "Attr/ItemAttr", payload: new Uint8Array(12) },
    ];
    if (opts.withBombSprite) {
      entries.push({ name: "Bomb", payload: minimalSpriteV2() }); // fixedItem sprite lookup uses the bare item name
    }
    if (opts.withCropLeaf) {
      entries.push({ name: "Sprite/SpriteFrameOob", payload: cropExceedsAtlasSpriteV2() });
    }
    writeFx(dir, entries);
  }

  test("textured map render: missing sprite accounting incl. poisoned leaf and unmatched fixedItem", async () => {
    const dir = freshTmp();
    buildRenderFixture(dir, {});
    const tex = await renderMapTexturedFromAssets(dir, "Map/TexMap", { drawItems: true });
    // Ground0 missing (1) + BadLeaf throw (1) + Flair missing (1) + Idle missing (1) + fixedItem Bomb missing (1)
    expect(tex.missingSprites).toHaveLength(5);
    expect(tex.missingSprites.join("\n")).toMatch(/Tile\/Ground0 -> Sprite\/MissingTile/);
    expect(tex.missingSprites.join("\n")).toMatch(/Tile\/Flair -> Sprite\/MissingFlair/);
    expect(tex.missingSprites.join("\n")).toMatch(/Tile\/Idle -> Sprite\/MissingIdle/);
    expect(tex.missingSprites.join("\n")).toMatch(/Tile\/BadLeaf/);
    expect(tex.missingSprites.join("\n")).toMatch(/FixedItem:Bomb/);
  });

  test("animated map render: missing sprite accounting incl. poisoned leaf and unmatched fixedItem", async () => {
    const dir = freshTmp();
    buildRenderFixture(dir, {});
    const res = await renderMapAnimatedFromAssets(dir, "Map/TexMap", {
      drawItems: true,
      tickMs: 30,
      maxFrames: 1,
    });
    expect(res.missingSprites).toHaveLength(5);
    expect(res.missingSprites.join("\n")).toMatch(/Tile\/Ground0 -> Sprite\/MissingTile/);
    expect(res.missingSprites.join("\n")).toMatch(/Tile\/Flair -> Sprite\/MissingFlair/);
    expect(res.missingSprites.join("\n")).toMatch(/Tile\/Idle -> Sprite\/MissingIdle/);
    expect(res.missingSprites.join("\n")).toMatch(/Tile\/BadLeaf/);
    expect(res.missingSprites.join("\n")).toMatch(/FixedItem:Bomb/);
  });

  test("animated map render: live fixedItem sprite exercises the itemsAtTick arm", async () => {
    const dir = freshTmp();
    buildRenderFixture(dir, { withBombSprite: true });
    const res = await renderMapAnimatedFromAssets(dir, "Map/TexMap", {
      drawItems: true,
      tickMs: 30,
      maxFrames: 1,
    });
    // Bomb sprite now resolves: only the four leaf misses remain
    expect(res.missingSprites).toHaveLength(4);
    expect(res.fixedItemsDrawn).toBe(1);
  });

  test("textured map PNG: frame crop exceeding the atlas rejects with RangeError", async () => {
    const dir = freshTmp();
    buildRenderFixture(dir, { withCropLeaf: true });
    const out = join(dir, "crop.png");
    await expect(
      runExportAsset("Fx:Map/TexMap", {
        assetsDir: dir,
        outPath: out,
        png: true,
        textured: true,
      }),
    ).rejects.toThrow(/exceeds atlas/);
  });

  test("animated map APNG: frame crop exceeding the atlas rejects with RangeError", async () => {
    const dir = freshTmp();
    buildRenderFixture(dir, { withCropLeaf: true });
    const out = join(dir, "crop.apng");
    await expect(
      runExportAsset("Fx:Map/TexMap", {
        assetsDir: dir,
        outPath: out,
        apng: true,
        tickMs: 30,
        maxFrames: 1,
      }),
    ).rejects.toThrow(/exceeds atlas/);
  });

  /** Build an Fx pack holding just an ObjectTable (crca 0) + optional extra entries. */
  function otFixture(
    leaves: SynLeaf[],
    opts?: { otCrc?: number; extra?: Array<{ name: string; payload: Uint8Array; crc?: number }> },
  ): string {
    const dir = freshTmp();
    const entries: Array<{ name: string; payload: Uint8Array; crc?: number }> = [
      { name: "ObjectTable/ObjectTable", payload: objectTableBytes(leaves), crc: opts?.otCrc },
      ...(opts?.extra ?? []),
    ];
    writeFx(dir, entries);
    return dir;
  }

  test("resolveObjectTableAnimation: holdMs validation rejects non-positive hold", async () => {
    const dir = otFixture([goodLeafTile]);
    await expect(resolveObjectTableAnimation(dir, "Fx", "Tile/Ground0", { holdMs: 0 })).rejects.toThrow(
      /Invalid holdMs/,
    );
  });

  test("resolveObjectTableLeafFromAssets: blank leaf name rejects before any I/O", async () => {
    const dir = freshTmp();
    await expect(resolveObjectTableLeafFromAssets(dir, "Fx", "   ")).rejects.toThrow(
      /Empty ObjectTable leaf name/,
    );
  });

  test("resolveObjectTableLeafFromAssets: CRC mismatch on the ObjectTable entry throws", async () => {
    const dir = otFixture([goodLeafTile], { otCrc: 0xdeadbeef });
    await expect(resolveObjectTableLeafFromAssets(dir, "Fx", "Tile/Ground0")).rejects.toThrow(
      /CRC-32 mismatch for Fx:ObjectTable\/ObjectTable/,
    );
  });

  test("resolveObjectTableAnimation: a leaf with zero states throws", async () => {
    const dir = otFixture([{ ...goodLeafTile, states: [] }]);
    await expect(resolveObjectTableAnimation(dir, "Fx", "Tile/Ground0")).rejects.toThrow(/has 0 states/);
  });

  test("resolveObjectTableAnimation: ambiguous --state listing matches throws", async () => {
    const dir = otFixture([
      {
        ...goodLeafTile,
        states: [
          { stateName: "Default A", spritePath: "Sprite/MissingTile", steps: [[0, 10]] },
          { stateName: "Default B", spritePath: "Sprite/MissingTile", steps: [[0, 10]] },
        ],
      },
    ]);
    await expect(
      resolveObjectTableAnimation(dir, "Fx", "Tile/Ground0", { state: "default" }),
    ).rejects.toThrow(/Ambiguous --state "default" on Tile\/Ground0; matches: Default A, Default B/);
  });

  test("resolveObjectTableAnimation: a state with an empty spritePath throws", async () => {
    const dir = otFixture([
      { ...goodLeafTile, states: [{ stateName: "Default", spritePath: "", steps: [[0, 10]] }] },
    ]);
    await expect(resolveObjectTableAnimation(dir, "Fx", "Tile/Ground0")).rejects.toThrow(
      /has an empty spritePath/,
    );
  });

  test("resolveObjectTableAnimation: sprite missing from every pack throws", async () => {
    const dir = otFixture([goodLeafTile]);
    await expect(resolveObjectTableAnimation(dir, "Fx", "Tile/Ground0")).rejects.toThrow(
      /not found in available packs/,
    );
  });

  test("resolveObjectTableAnimation: LayerStatic-only and LayerAdjust-only sprite pairs resolve", async () => {
    const staticDir = otFixture([{ ...goodLeafTile, spritePath: "Sprite/Layered" }], {
      extra: [{ name: "Sprite/LayeredLayerStatic", payload: minimalSpriteV2() }],
    });
    const staticRes = await resolveObjectTableAnimation(staticDir, "Fx", "Tile/Ground0");
    expect(staticRes.layerMode).toBe("static-only");
    expect(staticRes.spritePath).toBe("Sprite/LayeredLayerStatic");

    const adjustDir = otFixture([{ ...goodLeafTile, spritePath: "Sprite/Uni" }], {
      extra: [{ name: "Sprite/UniLayerAdjust", payload: minimalSpriteV2() }],
    });
    const adjustRes = await resolveObjectTableAnimation(adjustDir, "Fx", "Tile/Ground0");
    expect(adjustRes.layerMode).toBe("adjust-only");
    expect(adjustRes.spritePath).toBe("Sprite/UniLayerAdjust");
  });

  test("resolveObjectTableAnimation: a state with no steps falls back to aligned-frame ordering", async () => {
    const dir = otFixture([
      { ...goodLeafTile, spritePath: "Sprite/Pic", states: [{ stateName: "Default", spritePath: "Sprite/Pic", steps: [] }] },
    ], { extra: [{ name: "Sprite/Pic", payload: minimalSpriteV2() }] });
    const res = await resolveObjectTableAnimation(dir, "Fx", "Tile/Ground0");
    expect(res.steps.length).toBe(1);
    expect(res.steps[0]!.delayTicks).toBe(4);
  });

  test("resolveObjectTableAnimation: out-of-range step frameIndex yields a transparent canvas", async () => {
    const dir = otFixture([
      { ...goodLeafTile, spritePath: "Sprite/Pic", states: [{ stateName: "Default", spritePath: "Sprite/Pic", steps: [[99, 4]] }] },
    ], { extra: [{ name: "Sprite/Pic", payload: minimalSpriteV2() }] });
    const res = await resolveObjectTableAnimation(dir, "Fx", "Tile/Ground0");
    expect(res.steps[0]!.frameIndex).toBe(99);
    expect(res.steps[0]!.rgba.every((b) => b === 0)).toBe(true);
  });
});

describe("Phase 231f-3: DB-level, ZIP and DataView arms", () => {
  test("verifyLogin auto-register TOCTOU race: both concurrent calls resolve once, one created", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const username = "toctou_race_user";
      const [a, b] = await Promise.all([
        db.verifyLogin(username, "same-password-1", true),
        db.verifyLogin(username, "same-password-1", true),
      ]);
      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
      const createdCount = [a, b].filter((r) => r.ok && r.created).length;
      expect(createdCount).toBe(1);
    } finally {
      db.close();
    }
  });

  test("setAccountBan with a non-finite banUntil stores the permanent sentinel", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const login = await db.verifyLogin("ban_sentinel_user", "pw-sentinel", true);
      if (!login.ok) throw new Error("setup failed");
      expect(db.setAccountBan(login.account.id, Number.POSITIVE_INFINITY)).toBe(true);
      expect(db.getAccountById(login.account.id)!.ban_until).toBe(PERMANENT_BAN_SENTINEL_MS);
      expect(db.setAccountBan(login.account.id, null)).toBe(true);
      expect(db.getAccountById(login.account.id)!.ban_until).toBeNull();
    } finally {
      db.close();
    }
  });

  test("readZipMemberSlices reads stored (method 0) members slice-by-slice", async () => {
    const payload = new TextEncoder().encode("stored-payload-0123456789");
    const dir = freshTmp();
    const zipPath = join(dir, "Stored.zip");
    writeFileSync(zipPath, buildZip([{ name: "M.bin", data: payload, method: 0 }]));
    const slices = await readZipMemberSlices(zipPath, "M.bin", [
      { offset: 0, length: 6 },
      { offset: 7, length: 8 },
    ]);
    expect(new TextDecoder().decode(slices[0])).toBe("stored");
    expect(new TextDecoder().decode(slices[1])).toBe("payload-");
  });

  test("readZipMemberSlices rejects a stored member whose data range lies beyond EOF", async () => {
    const payload = new TextEncoder().encode("abc");
    const dir = freshTmp();
    const zipPath = join(dir, "Short.zip");
    const buf = buildZip([{ name: "M.bin", data: payload, method: 0 }]);
    new DataView(buf.buffer).setUint16(28, 0xffff, true); // local header extra length -> dataOffset way past EOF
    let cdOff = -1;
    for (let i = 0; i + 4 <= buf.length; i++) {
      if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x01 && buf[i + 3] === 0x02) {
        cdOff = i;
        break;
      }
    }
    expect(cdOff).toBeGreaterThanOrEqual(0);
    const dv = new DataView(buf.buffer);
    dv.setUint32(cdOff + 24, 70000, true); // central directory: claim 70,000 uncompressed bytes
    writeFileSync(zipPath, buf);
    // locateZipMember's preflight rejects the impossible range before any short read can happen
    // (the fd.readSync short-read arm is unreachable: uncompressedSize is preflighted against EOF).
    await expect(readZipMemberSlices(zipPath, "M.bin", [{ offset: 0, length: 70000 }])).rejects.toThrow(
      /data range exceeds file size/,
    );
  });

  test("listPackAssets without options exercises the default options object", async () => {
    const dir = freshTmp();
    writeFx(dir, [{ name: "Etc/Something", payload: new TextEncoder().encode("hello") }]);
    const res = await listPackAssets(dir);
    expect(res.totalMatched).toBe(1);
  });

  test("readQualifiedPackAsset: outer entry missing reports 'Asset not found'", async () => {
    const dir = freshTmp();
    writeFx(dir, [{ name: "Etc/X", payload: new TextEncoder().encode("x") }]);
    await expect(readQualifiedPackAsset(dir, "Fx", "NoSuch!Inner")).rejects.toThrow(
      /Asset not found in Fx\.idx: NoSuch/,
    );
  });

  test("readQualifiedPackAsset: nested PACK0001 inner entry beyond .idd bounds throws", async () => {
    const dir = freshTmp();
    const outer = mkPack0001v({ innerOffset: 99999 });
    const te = buildPackFixture(PACK_KEY_TE, [{ name: "IDDX/Outer", payload: outer }]);
    writeFileSync(join(dir, "CharTE.idx"), te.idxBytes);
    writeFileSync(join(dir, "CharTE.idd"), te.iddBytes);
    await expect(readQualifiedPackAsset(dir, "CharTE", "IDDX/Outer!foo/bar")).rejects.toThrow(
      /exceeds PACK0001 \.idd bounds/,
    );
  });

  test("readPack0001Entry throws when the inner entry lies beyond the PACK0001 image", () => {
    const packed = mkPack0001v({ innerOffset: 99999 });
    const parsed = parsePack0001(packed, PACK_KEY_TE);
    expect(() => readPack0001Entry(parsed, "foo/bar")).toThrow(/out of bounds/);
  });

  test("export-asset --png --frame 0 on a 0x0 frame rejects with the cannot-encode error", async () => {
    const dir = freshTmp();
    writeFx(dir, [{ name: "Etc/ZeroFrame", payload: zeroFrameSpriteV2() }]);
    const out = join(dir, "zero.png");
    await expect(
      runExportAsset("Fx:Etc/ZeroFrame", { assetsDir: dir, outPath: out, png: true, frame: 0 }),
    ).rejects.toThrow(/is empty \(0x0\); cannot encode PNG/);
  });
});

describe("Phase 231f-4: nested PACK0001 ObjectTable resolver arms (CharTE)", () => {
  function writeTeFixture(dir: string, entries: Array<{ name: string; payload: Uint8Array; crc?: number }>): void {
    const te = buildPackFixture(PACK_KEY_TE, entries);
    writeFileSync(join(dir, "CharTE.idx"), te.idxBytes);
    writeFileSync(join(dir, "CharTE.idd"), te.iddBytes);
  }

  const innerPairLeaf = (spritePath: string, states?: SynLeafState[]): SynLeaf => ({
    name: "AvatarDeco/Pair",
    stateName: "Default",
    spritePath,
    steps: [[0, 4]],
    states,
  });

  function writeOuter(
    dir: string,
    innerEntries: Array<{ name: string; data: Uint8Array; crc?: number }>,
    outerCrc?: number,
  ): void {
    const outer = mkPack0001Multi(innerEntries);
    writeTeFixture(dir, [{ name: "IDDX/Outer", payload: outer, crc: outerCrc }]);
  }

  const OT_NAME = "ObjectTable/CharTEObjectTable";

  test("outer archive CRC mismatch rejects before opening the nested PACK0001", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([innerPairLeaf("Sprite/Direct")]).buf;
    writeOuter(dir, [{ name: OT_NAME, data: ot }], 0xdeadbeef);
    await expect(
      resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME),
    ).rejects.toThrow(/CRC-32 mismatch for outer archive CharTE:IDDX\/Outer/);
  });

  test("inner ObjectTable CRC mismatch rejects", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([innerPairLeaf("Sprite/Direct")]).buf;
    writeOuter(dir, [{ name: OT_NAME, data: ot, crc: 0xdeadbeef }]);
    await expect(
      resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME),
    ).rejects.toThrow(/CRC-32 mismatch for CharTE:IDDX\/Outer!ObjectTable\/CharTEObjectTable/);
  });

  test("inner ObjectTable whose first leaf has zero states throws", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([innerPairLeaf("Sprite/Direct", [])]).buf;
    writeOuter(dir, [{ name: OT_NAME, data: ot }]);
    await expect(
      resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME),
    ).rejects.toThrow(/has 0 states/);
  });

  test("inner resolver: partial state with exactly one match is accepted", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([
      innerPairLeaf("Sprite/Direct", [
        { stateName: "Default A", spritePath: "Sprite/Direct", steps: [[0, 4]] },
      ]),
    ]).buf;
    writeOuter(dir, [
      { name: OT_NAME, data: ot },
      { name: "Sprite/Direct", data: minimalSpriteV2() },
    ]);
    const res = await resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME, {
      state: "Default",
    });
    expect(res.stateName).toBe("Default A");
  });

  test("inner resolver: ambiguous --state lists the matches and throws", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([
      innerPairLeaf("Sprite/Direct", [
        { stateName: "Default A", spritePath: "Sprite/Direct", steps: [[0, 4]] },
        { stateName: "Default B", spritePath: "Sprite/Direct", steps: [[0, 4]] },
      ]),
    ]).buf;
    writeOuter(dir, [{ name: OT_NAME, data: ot }]);
    await expect(
      resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME, { state: "default" }),
    ).rejects.toThrow(/Ambiguous --state "default" on AvatarDeco\/Pair; matches: Default A, Default B/);
  });

  test("inner resolver: unknown --state lists available states and throws", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([innerPairLeaf("Sprite/Direct")]).buf;
    writeOuter(dir, [{ name: OT_NAME, data: ot }]);
    await expect(
      resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME, { state: "zzz" }),
    ).rejects.toThrow(/State "zzz" not found on AvatarDeco\/Pair; available: Default/);
  });

  test("inner resolver: CRC mismatch on the referenced inner sprite throws", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([innerPairLeaf("Sprite/Direct")]).buf;
    writeOuter(dir, [
      { name: OT_NAME, data: ot },
      { name: "Sprite/Direct", data: minimalSpriteV2(), crc: 0xdeadbeef },
    ]);
    await expect(
      resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME),
    ).rejects.toThrow(/CRC-32 mismatch for CharTE:IDDX\/Outer!Sprite\/Direct/);
  });

  test("inner resolver: direct inner sprite resolves and returns aligned frames", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([innerPairLeaf("Sprite/Direct")]).buf;
    writeOuter(dir, [
      { name: OT_NAME, data: ot },
      { name: "Sprite/Direct", data: minimalSpriteV2() },
    ]);
    const res = await resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME);
    expect(res.spritePath).toBe("IDDX/Outer!Sprite/Direct");
    expect(res.layerMode).toBe("single");
    expect(res.steps).toHaveLength(1);
  });

  test("inner resolver: missing inner sprite (and LayerStatic/LayerAdjust pair) throws", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([innerPairLeaf("Sprite/Nope")]).buf;
    writeOuter(dir, [{ name: OT_NAME, data: ot }]);
    await expect(
      resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME),
    ).rejects.toThrow(/not found inside PACK0001/);
  });

  test("inner resolver: a state with no steps falls back to aligned-frame ordering (delayTicks 4)", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([
      innerPairLeaf("Sprite/Direct", [{ stateName: "Default", spritePath: "Sprite/Direct", steps: [] }]),
    ]).buf;
    writeOuter(dir, [
      { name: OT_NAME, data: ot },
      { name: "Sprite/Direct", data: minimalSpriteV2() },
    ]);
    const res = await resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME);
    expect(res.steps).toHaveLength(1);
    expect(res.steps[0]!.delayTicks).toBe(4);
  });

  test("inner resolver: out-of-range step frameIndex yields a transparent canvas", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([
      innerPairLeaf("Sprite/Direct", [{ stateName: "Default", spritePath: "Sprite/Direct", steps: [[99, 4]] }]),
    ]).buf;
    writeOuter(dir, [
      { name: OT_NAME, data: ot },
      { name: "Sprite/Direct", data: minimalSpriteV2() },
    ]);
    const res = await resolvePack0001ObjectTableAnimation(dir, "CharTE", "IDDX/Outer", OT_NAME);
    expect(res.steps[0]!.frameIndex).toBe(99);
    expect(res.steps[0]!.rgba.every((b) => b === 0)).toBe(true);
  });
});

describe("Phase 231f-5: remaining direct arms", () => {
  test("textured map PNG: Fx.idx without ObjectTable rejects with a clear error", async () => {
    const dir = freshTmp();
    writeFx(dir, [
      {
        name: "Map/TexMap",
        payload: buildSyntheticMapBinary(undefined, { tileIds: new Array(12).fill(0) }),
      },
    ]);
    const out = join(dir, "noot.png");
    await expect(
      runExportAsset("Fx:Map/TexMap", { assetsDir: dir, outPath: out, png: true, textured: true }),
    ).rejects.toThrow(/Fx\.idx missing ObjectTable\/ObjectTable/);
  });

  test("resolveObjectTableAnimation: CRC mismatch on the referenced sprite throws", async () => {
    const dir = freshTmp();
    const ot = buildObjectTable([
      { name: "Tile/Ground0", stateName: "Default", spritePath: "Sprite/TestCrc", steps: [[0, 4]] },
    ]).buf;
    writeFx(dir, [
      { name: "ObjectTable/ObjectTable", payload: ot },
      { name: "Sprite/TestCrc", payload: minimalSpriteV2(), crc: 0xdeadbeef },
    ]);
    await expect(resolveObjectTableAnimation(dir, "Fx", "Tile/Ground0")).rejects.toThrow(
      /CRC-32 mismatch for Fx:Sprite\/TestCrc/,
    );
  });
});
