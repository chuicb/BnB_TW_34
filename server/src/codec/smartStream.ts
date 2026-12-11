/**
 * SmartStream (CISmartStream / COSmartStream, sub_7239D0 / sub_724640) and .ssd ("ssi1") codec.
 *
 * All integers inside a SmartStream payload are Little-Endian with NO XOR masking.
 * Strings inside SmartStream use a u32_le byte length prefix + CP950 bytes (sub_724C30).
 *
 * Wire encodedBuf layout (verified directly against CA.exe sub_7239D0 & multisvr.ssd):
 *   Compressed (zlibLen + 4 < rawLen && rawLen > 0):
 *     +0  u8      0x18 (magic 24)
 *     +1  u32_le  zlibLen + 5
 *     +5  u8      1 (compressed)
 *     +6  u32_le  rawLen
 *     +10 bytes   zlib(raw, level=9)
 *   Uncompressed:
 *     +0  u8      0x18 (magic 24)
 *     +1  u32_le  rawLen + 1
 *     +5  u8      0 (raw)
 *     +6  bytes   raw
 *
 * Stream hash (sub_7238C0):
 *   adler32(encodedBuf.subarray(5), 0)  (0 when rawLen == 0)
 *
 * .ssd file layout (sub_723DD0):
 *   +0  4B      "ssi1"
 *   +4  u32_le  adler32(encodedBuf, 0)
 *   +8  bytes   encodedBuf
 */

import { deflateSync, inflateSync } from "node:zlib";
import { adler32 } from "../crypto/crc.ts";
import { decodeCp950, encodeCp950 } from "./cp950.ts";

export const SMART_STREAM_MAGIC = 0x18;
export const SSD_MAGIC = new Uint8Array([0x73, 0x73, 0x69, 0x31]); // "ssi1"

export interface EncodedSmartStream {
  /** Encoded buffer starting with 0x18 magic (for PacketWriter.smartStream or .ssd body). */
  bytes: Uint8Array;
  /** Alias for `bytes`. */
  encoded: Uint8Array;
  /** Whether zlib compression was used. */
  compressed: boolean;
  /** Adler-32(bytes[5..], init=0) matching sub_7238C0 (used in S->C 208 -> S->C 206). */
  streamHash: number;
}

export function encodeSmartStream(raw: Uint8Array, compress = true): EncodedSmartStream {
  const rawLen = raw.length;
  let bytes: Uint8Array;

  if (compress && rawLen > 0) {
    const z = new Uint8Array(deflateSync(raw, { level: 9 }));
    if (z.length + 4 < rawLen) {
      bytes = new Uint8Array(10 + z.length);
      const dv = new DataView(bytes.buffer);
      bytes[0] = SMART_STREAM_MAGIC;
      dv.setUint32(1, z.length + 5, true);
      bytes[5] = 1;
      dv.setUint32(6, rawLen, true);
      bytes.set(z, 10);
      return { bytes, encoded: bytes, compressed: true, streamHash: adler32(bytes, 0, 5) };
    }
  }

  bytes = new Uint8Array(6 + rawLen);
  const dv = new DataView(bytes.buffer);
  bytes[0] = SMART_STREAM_MAGIC;
  dv.setUint32(1, rawLen + 1, true);
  bytes[5] = 0;
  bytes.set(raw, 6);
  const streamHash = rawLen === 0 ? 0 : adler32(bytes, 0, 5);
  return { bytes, encoded: bytes, compressed: false, streamHash };
}

export function decodeSmartStream(encoded: Uint8Array): { raw: Uint8Array; streamHash: number } {
  if (encoded.length < 5) {
    throw new RangeError(`SmartStream too short: ${encoded.length}`);
  }
  if (encoded[0] !== SMART_STREAM_MAGIC) {
    throw new Error(`SmartStream wrong magic: 0x${encoded[0]!.toString(16)} (expected 0x18)`);
  }
  const dv = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
  const bodyLen = dv.getUint32(1, true);
  if (bodyLen === 0) {
    return { raw: new Uint8Array(0), streamHash: 0 };
  }
  if (encoded.length < 5 + bodyLen) {
    throw new RangeError(`SmartStream truncated: need ${5 + bodyLen}, got ${encoded.length}`);
  }
  const streamHash = adler32(encoded, 0, 5, bodyLen);
  const isCompressed = encoded[5]!;
  if (isCompressed !== 0 && isCompressed !== 1) {
    throw new Error(`SmartStream invalid compression flag: ${isCompressed} (expected 0 or 1)`);
  }
  if (isCompressed === 1) {
    if (bodyLen < 5) throw new RangeError("Compressed SmartStream missing rawLen");
    const MAX_INFLATE_BYTES = 16 * 1024 * 1024;
    const expectedRawLen = dv.getUint32(6, true);
    if (expectedRawLen > MAX_INFLATE_BYTES) {
      throw new RangeError(`SmartStream rawLen exceeds cap: ${expectedRawLen} > ${MAX_INFLATE_BYTES}`);
    }
    const zData = encoded.subarray(10, 5 + bodyLen);
    // Bound inflate output tightly to expectedRawLen (min 1) so forged streams cannot allocate 16 MiB.
    const inflated = new Uint8Array(inflateSync(zData, { maxOutputLength: Math.max(1, expectedRawLen) }));
    if (inflated.length !== expectedRawLen) {
      throw new Error(`SmartStream rawLen mismatch: expected ${expectedRawLen}, got ${inflated.length}`);
    }
    return { raw: inflated, streamHash };
  }
  return { raw: encoded.slice(6, 5 + bodyLen), streamHash };
}

export function encodeSsdFile(raw: Uint8Array, compress = true): Uint8Array {
  const { bytes } = encodeSmartStream(raw, compress);
  const out = new Uint8Array(8 + bytes.length);
  out.set(SSD_MAGIC, 0);
  const dv = new DataView(out.buffer);
  dv.setUint32(4, adler32(bytes, 0), true);
  out.set(bytes, 8);
  return out;
}

/**
 * Hard cap on an on-disk `.ssd` file size we are willing to read into memory at startup.
 * Authentic TW v34 companions are tiny (csysstr.ssd 82,481 B / filterstr.ssd 173 B / fxdynimginfo.ssd 166 B);
 * 64 MiB leaves four orders of magnitude of headroom while bounding misconfigured/hostile assets directories.
 */
export const MAX_SSD_FILE_BYTES = 64 * 1024 * 1024;

export function decodeSsdFile(fileBytes: Uint8Array): {
  raw: Uint8Array;
  encoded: Uint8Array;
  fileAdler32: number;
  streamHash: number;
} {
  if (fileBytes.byteLength > MAX_SSD_FILE_BYTES) {
    throw new RangeError(`.ssd input exceeds ${MAX_SSD_FILE_BYTES} B cap (${fileBytes.byteLength} B)`);
  }
  if (
    fileBytes.length < 13 ||
    fileBytes[0] !== 0x73 ||
    fileBytes[1] !== 0x73 ||
    fileBytes[2] !== 0x69 ||
    fileBytes[3] !== 0x31
  ) {
    throw new Error("Invalid .ssd file magic (expected 'ssi1')");
  }
  const dv = new DataView(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength);
  const storedAdler = dv.getUint32(4, true);
  const body = fileBytes.subarray(8);
  const calcAdler = adler32(body, 0);
  if (storedAdler !== calcAdler) {
    throw new Error(
      `.ssd Adler-32 mismatch: stored=0x${storedAdler.toString(16)}, calc=0x${calcAdler.toString(16)}`,
    );
  }
  const { raw, streamHash } = decodeSmartStream(body);
  return { raw, encoded: body, fileAdler32: storedAdler, streamHash };
}

export class SmartStreamWriter {
  private buf: Uint8Array;
  private dv: DataView;
  private pos = 0;

  constructor(initialCapacity = 256) {
    const cap = Number.isFinite(initialCapacity) ? Math.max(0, Math.trunc(initialCapacity)) : 256;
    this.buf = new Uint8Array(cap);
    this.dv = new DataView(this.buf.buffer);
  }

  private ensure(extra: number): void {
    const needed = this.pos + extra;
    if (needed <= this.buf.length) return;
    let cap = Math.max(16, this.buf.length * 2);
    while (cap < needed) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.dv = new DataView(this.buf.buffer);
  }

  public u8(v: number): this {
    this.ensure(1);
    this.buf[this.pos++] = v & 0xff;
    return this;
  }

  public u16(v: number): this {
    this.ensure(2);
    this.dv.setUint16(this.pos, v & 0xffff, true);
    this.pos += 2;
    return this;
  }

  public u32(v: number): this {
    this.ensure(4);
    this.dv.setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
    return this;
  }

  public raw(bytes: Uint8Array): this {
    if (bytes.length === 0) return this;
    this.ensure(bytes.length);
    this.buf.set(bytes, this.pos);
    this.pos += bytes.length;
    return this;
  }

  /** Write SmartStream string: u32_le byte length + CP950 bytes (matches sub_724C30). */
  public str(text: string): this {
    const bytes = encodeCp950(text);
    this.u32(bytes.length);
    return this.raw(bytes);
  }

  public toRaw(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }

  public finish(compress = true): EncodedSmartStream {
    return encodeSmartStream(this.toRaw(), compress);
  }
}

export class SmartStreamReader {
  private readonly buf: Uint8Array;
  private readonly dv: DataView;
  private pos = 0;

  constructor(raw: Uint8Array) {
    this.buf = raw;
    this.dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  }

  public get remaining(): number {
    return this.buf.length - this.pos;
  }

  private ensure(n: number): void {
    if (!Number.isInteger(n) || n < 0 || this.pos + n > this.buf.length) {
      throw new RangeError(
        `SmartStreamReader out of bounds: need ${n} byte(s) at offset ${this.pos}/${this.buf.length}`,
      );
    }
  }

  public u8(): number {
    this.ensure(1);
    return this.buf[this.pos++]!;
  }

  public u16(): number {
    this.ensure(2);
    const v = this.dv.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  public u32(): number {
    this.ensure(4);
    const v = this.dv.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  public raw(len: number): Uint8Array {
    this.ensure(len);
    const slice = this.buf.slice(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }

  public str(): string {
    const len = this.u32();
    return decodeCp950(this.raw(len));
  }
}
