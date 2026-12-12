/**
 * PacketWriter & PacketReader matching CSendPacketBase / CReceivedPacketBase in CA.exe TW v34.
 *
 * All scalar integers are Big-Endian on wire.
 * In Mode 1 / 2 / 3, fixed XOR masks are applied before BE serialization:
 *   u8  : v ^ 0x5A
 *   u16 : v ^ 0xA569
 *   u32 : v ^ 0x96CA5395
 *   u64 : v ^ 0x0000000071B18589n  (high 32 bits unchanged; verified via objdump)
 *   raw : greedy 4/2/1-byte chunks: LE read -> XOR -> BE write (sub_6F2900 / sub_6F2AB0)
 *   str : u16(len) + raw(cp950Bytes)  (len > 0x7FFF writes u16(0))
 *   encStr(key) : u16(len) + xorCbcEncrypt(cp950Bytes, key)  (bypasses raw!)
 */

import type { PacketMode } from "../crypto/framing.ts";
import { xorCbcDecrypt, xorCbcEncrypt } from "../crypto/xorCbc.ts";
import { decodeCp950, encodeCp950 } from "./cp950.ts";

export const MASK_U8 = 0x5a;
export const MASK_U16 = 0xa569;
export const MASK_U32 = 0x96ca5395;
export const MASK_U64 = 0x0000000071b18589n;

/** Convert a JS Date (or unix ms; 0 = permanent/zero) to OLE Automation DATE (days since 1899-12-30 UTC). */
export function unixMsToOleDate(unixMs: number): number {
  if (!Number.isFinite(unixMs) || unixMs <= 0) return 0;
  // 1899-12-30T00:00:00Z is -2209161600000 ms
  return (unixMs + 2209161600000) / 86400000;
}

export function oleDateToUnixMs(oleDate: number): number {
  if (!Number.isFinite(oleDate) || oleDate === 0) return 0;
  const ms = Math.round(oleDate * 86400000 - 2209161600000);
  return Number.isFinite(ms) ? ms : 0;
}

/** Transform raw bytes matching sub_6F2900 (write) / sub_6F2AB0 (read) for Mode 1..3. */
export function transformRawEncode(src: Uint8Array, dst: Uint8Array, dstOffset: number): void {
  const sv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const dv = new DataView(dst.buffer, dst.byteOffset, dst.byteLength);
  let i = 0;
  const n = src.length;
  while (n - i >= 4) {
    const v = (sv.getUint32(i, true) ^ MASK_U32) >>> 0;
    dv.setUint32(dstOffset + i, v, false);
    i += 4;
  }
  if (n - i >= 2) {
    const v = (sv.getUint16(i, true) ^ MASK_U16) & 0xffff;
    dv.setUint16(dstOffset + i, v, false);
    i += 2;
  }
  if (n - i === 1) {
    dst[dstOffset + i] = src[i]! ^ MASK_U8;
  }
}

export function transformRawDecode(src: Uint8Array, srcOffset: number, len: number): Uint8Array {
  const out = new Uint8Array(len);
  const sv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const ov = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let i = 0;
  while (len - i >= 4) {
    const v = (sv.getUint32(srcOffset + i, false) ^ MASK_U32) >>> 0;
    ov.setUint32(i, v, true);
    i += 4;
  }
  if (len - i >= 2) {
    const v = (sv.getUint16(srcOffset + i, false) ^ MASK_U16) & 0xffff;
    ov.setUint16(i, v, true);
    i += 2;
  }
  if (len - i === 1) {
    out[i] = src[srcOffset + i]! ^ MASK_U8;
  }
  return out;
}

export class PacketWriter {
  private buf: Uint8Array;
  private dv: DataView;
  private pos = 0;
  public readonly mode: PacketMode;

  constructor(mode: PacketMode = 3, initialCapacity = 128) {
    this.mode = mode;
    const cap = Number.isFinite(initialCapacity) ? Math.max(0, Math.trunc(initialCapacity)) : 128;
    this.buf = new Uint8Array(cap);
    this.dv = new DataView(this.buf.buffer);
  }

  /** Create a writer pre-populated with a 16-bit opcode. */
  public static withOpcode(opcode: number, mode: PacketMode = 3, initialCapacity = 128): PacketWriter {
    const w = new PacketWriter(mode, initialCapacity);
    w.u16(opcode);
    return w;
  }

  public get length(): number {
    return this.pos;
  }

  private ensure(extra: number): void {
    const needed = this.pos + extra;
    if (needed <= this.buf.length) return;
    let nextCap = Math.max(16, this.buf.length * 2);
    while (nextCap < needed) nextCap *= 2;
    const next = new Uint8Array(nextCap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.dv = new DataView(this.buf.buffer);
  }

  public u8(v: number): this {
    this.ensure(1);
    this.buf[this.pos++] = this.mode === 0 ? v & 0xff : (v ^ MASK_U8) & 0xff;
    return this;
  }

  public bool(v: boolean): this {
    return this.u8(v ? 1 : 0);
  }

  public i8(v: number): this {
    return this.u8(v & 0xff);
  }

  public u16(v: number): this {
    this.ensure(2);
    const masked = this.mode === 0 ? v & 0xffff : (v ^ MASK_U16) & 0xffff;
    this.dv.setUint16(this.pos, masked, false);
    this.pos += 2;
    return this;
  }

  public i16(v: number): this {
    return this.u16(v & 0xffff);
  }

  public u32(v: number): this {
    this.ensure(4);
    const masked = this.mode === 0 ? v >>> 0 : (v ^ MASK_U32) >>> 0;
    this.dv.setUint32(this.pos, masked, false);
    this.pos += 4;
    return this;
  }

  public i32(v: number): this {
    return this.u32(v >>> 0);
  }

  public u64(v: bigint): this {
    this.ensure(8);
    const u = BigInt.asUintN(64, v);
    const masked = this.mode === 0 ? u : u ^ MASK_U64;
    this.dv.setBigUint64(this.pos, masked, false);
    this.pos += 8;
    return this;
  }

  private checkPatchOffset(offset: number, size: number): void {
    if (!Number.isInteger(offset) || offset < 0 || offset + size > this.pos) {
      throw new RangeError(`PacketWriter patch out of bounds: offset=${offset}, size=${size}, written=${this.pos}`);
    }
  }

  public writeU8At(offset: number, v: number): this {
    this.checkPatchOffset(offset, 1);
    this.buf[offset] = this.mode === 0 ? v & 0xff : (v ^ MASK_U8) & 0xff;
    return this;
  }

  public writeU16At(offset: number, v: number): this {
    this.checkPatchOffset(offset, 2);
    const masked = this.mode === 0 ? v & 0xffff : (v ^ MASK_U16) & 0xffff;
    this.dv.setUint16(offset, masked, false);
    return this;
  }

  public writeU32At(offset: number, v: number): this {
    this.checkPatchOffset(offset, 4);
    const masked = this.mode === 0 ? v >>> 0 : (v ^ MASK_U32) >>> 0;
    this.dv.setUint32(offset, masked, false);
    return this;
  }

  public raw(bytes: Uint8Array): this {
    if (bytes.length === 0) return this;
    this.ensure(bytes.length);
    if (this.mode === 0) {
      this.buf.set(bytes, this.pos);
    } else {
      transformRawEncode(bytes, this.buf, this.pos);
    }
    this.pos += bytes.length;
    return this;
  }

  public zeros(count: number): this {
    if (!Number.isFinite(count) || count <= 0) return this;
    return this.raw(new Uint8Array(Math.trunc(count)));
  }

  public str(text: string): this {
    const encoded = encodeCp950(text);
    // A CP950 payload longer than 0x7fff bytes cannot carry a bounded u16 length this protocol expects,
    // so we deliberately emit u16(0) (empty string) instead of a corrupt frame — the packet stays
    // structurally valid and the client renders "". This silent-empty-string rule is intentional and is
    // covered by the e2e suite (Phase 163: a >0x7fff custom_title inside the Square player snapshot).
    // Every server-originated string is far below this bound; the fallback is a safety net, NOT a
    // truncation mechanism — callers must never rely on it to shorten legitimate text.
    if (encoded.length > 0x7fff) {
      return this.u16(0);
    }
    this.u16(encoded.length);
    return this.raw(encoded);
  }

  /** Write XOR-CBC encrypted string (bypasses WriteRaw — matches sub_722EE0). */
  public encStr(text: string, key: number): this {
    const encoded = encodeCp950(text);
    // Same 0x7fff bound as str(): over-length payloads degrade to an empty encrypted string.
    if (encoded.length > 0x7fff) {
      return this.u16(0);
    }
    this.u16(encoded.length);
    if (encoded.length > 0) {
      const cipher = xorCbcEncrypt(encoded, key);
      this.ensure(cipher.length);
      this.buf.set(cipher, this.pos);
      this.pos += cipher.length;
    }
    return this;
  }

  /** Write OLE Automation DATE (8-byte IEEE-754 float64_LE via WriteRaw; matches sub_6190FB). */
  public oleDate(unixMs: number): this {
    const tmp = new Uint8Array(8);
    new DataView(tmp.buffer).setFloat64(0, unixMsToOleDate(unixMs), true);
    return this.raw(tmp);
  }

  /** Write Win32 SYSTEMTIME (8 x u16 = 16 bytes; matches sub_720B20). */
  public systemTime(date: Date | null): this {
    if (!date || !Number.isFinite(date.getTime())) {
      for (let i = 0; i < 8; i++) this.u16(0);
      return this;
    }
    const year = date.getUTCFullYear();
    if (year < 0 || year > 9999) {
      for (let i = 0; i < 8; i++) this.u16(0);
      return this;
    }
    this.u16(year);
    this.u16(date.getUTCMonth() + 1);
    this.u16(date.getUTCDay());
    this.u16(date.getUTCDate());
    this.u16(date.getUTCHours());
    this.u16(date.getUTCMinutes());
    this.u16(date.getUTCSeconds());
    this.u16(date.getUTCMilliseconds());
    return this;
  }

  /** Write an already-encoded SmartStream buffer (u32 len + raw(encodedBuf) in Mode 1..3). */
  public smartStream(encodedStream: Uint8Array): this {
    if (this.mode === 0) {
      return this.raw(encodedStream);
    }
    this.u32(encodedStream.length);
    return this.raw(encodedStream);
  }

  public toBytes(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

export class PacketReader {
  private readonly buf: Uint8Array;
  private readonly dv: DataView;
  private pos = 0;
  public readonly mode: PacketMode;

  constructor(buf: Uint8Array, mode: PacketMode = 2) {
    this.buf = buf;
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    this.mode = mode;
  }

  public get offset(): number {
    return this.pos;
  }

  public set offset(v: number) {
    if (!Number.isFinite(v)) return;
    this.pos = Math.max(0, Math.min(Math.trunc(v), this.buf.length));
  }

  public get length(): number {
    return this.buf.length;
  }

  public get remaining(): number {
    return this.buf.length - this.pos;
  }

  public seek(pos: number): void {
    if (!Number.isFinite(pos)) return;
    this.pos = Math.max(0, Math.min(Math.trunc(pos), this.buf.length));
  }

  public reset(): void {
    this.pos = 0;
  }

  private check(n: number): void {
    if (!Number.isInteger(n) || n < 0 || this.pos + n > this.buf.length) {
      throw new RangeError(
        `Packet underflow: need ${n} bytes at offset ${this.pos}, length=${this.buf.length}`,
      );
    }
  }

  public u8(): number {
    this.check(1);
    const b = this.buf[this.pos++]!;
    return this.mode === 0 ? b : (b ^ MASK_U8) & 0xff;
  }

  public i8(): number {
    const v = this.u8();
    return v >= 0x80 ? v - 0x100 : v;
  }

  public bool(): boolean {
    return this.u8() !== 0;
  }

  public u16(): number {
    this.check(2);
    const v = this.dv.getUint16(this.pos, false);
    this.pos += 2;
    return this.mode === 0 ? v : (v ^ MASK_U16) & 0xffff;
  }

  public i16(): number {
    const v = this.u16();
    return v >= 0x8000 ? v - 0x10000 : v;
  }

  public u32(): number {
    this.check(4);
    const v = this.dv.getUint32(this.pos, false);
    this.pos += 4;
    return this.mode === 0 ? v : (v ^ MASK_U32) >>> 0;
  }

  public i32(): number {
    return this.u32() | 0;
  }

  public u64(): bigint {
    this.check(8);
    const v = this.dv.getBigUint64(this.pos, false);
    this.pos += 8;
    return this.mode === 0 ? v : v ^ MASK_U64;
  }

  public raw(len: number): Uint8Array {
    if (len === 0) return new Uint8Array(0);
    this.check(len);
    const out =
      this.mode === 0
        ? this.buf.slice(this.pos, this.pos + len)
        : transformRawDecode(this.buf, this.pos, len);
    this.pos += len;
    return out;
  }

  public str(): string {
    const len = this.u16();
    if (len === 0) return "";
    const bytes = this.raw(len);
    return decodeCp950(bytes);
  }

  /** Read XOR-CBC encrypted string (bypasses ReadRaw — matches sub_723300). */
  public encStr(key: number): string {
    const len = this.u16();
    if (len === 0) return "";
    this.check(len);
    const cipher = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    const plain = xorCbcDecrypt(cipher, key);
    return decodeCp950(plain);
  }

  public oleDate(): number {
    const b = this.raw(8);
    return oleDateToUnixMs(new DataView(b.buffer).getFloat64(0, true));
  }

  public systemTime(): Uint16Array {
    const out = new Uint16Array(8);
    for (let i = 0; i < 8; i++) out[i] = this.u16();
    return out;
  }

  public smartStream(): Uint8Array {
    if (this.mode === 0) {
      return this.raw(this.remaining);
    }
    const len = this.u32();
    return this.raw(len);
  }
}
