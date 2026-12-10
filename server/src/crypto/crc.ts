/**
 * Checksum primitives matching CA.exe (TW v34):
 * - CRC-32: sub_6F2400 / sub_6F2360 (poly 0x04C11DB7, MSB-first, no final XOR)
 * - CRC-8:  sub_6F2590 / sub_6F24F0 (poly 0x07, MSB-first, no final XOR)
 * - Adler-32: sub_6E12D0 (NOTE: CA.exe passes initial value 0, NOT 1!)
 */

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = (i << 24) >>> 0;
  for (let b = 0; b < 8; b++) {
    c = (c & 0x80000000) !== 0 ? ((c << 1) ^ 0x04c11db7) >>> 0 : (c << 1) >>> 0;
  }
  CRC32_TABLE[i] = c;
}

const CRC8_TABLE = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let b = 0; b < 8; b++) {
    c = (c & 0x80) !== 0 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  }
  CRC8_TABLE[i] = c;
}

function checkSliceBounds(dataLen: number, offset: number, length: number): number {
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > dataLen) {
    throw new RangeError(`Checksum slice out of bounds: offset=${offset}, length=${length}, dataLen=${dataLen}`);
  }
  return offset + length;
}

/** MSB-first CRC-32 matching CA.exe sub_6F2400. */
export function crc32(seed: number, data: Uint8Array, offset = 0, length = data.length - offset): number {
  let c = seed >>> 0;
  const end = checkSliceBounds(data.length, offset, length);
  for (let i = offset; i < end; i++) {
    const idx = ((c >>> 24) ^ data[i]!) & 0xff;
    c = (CRC32_TABLE[idx]! ^ (c << 8)) >>> 0;
  }
  return c;
}

/** MSB-first CRC-8 matching CA.exe sub_6F2590. */
export function crc8(seed: number, data: Uint8Array, offset = 0, length = data.length - offset): number {
  let c = seed & 0xff;
  const end = checkSliceBounds(data.length, offset, length);
  for (let i = offset; i < end; i++) {
    c = CRC8_TABLE[c ^ data[i]!]!;
  }
  return c;
}

/**
 * Standard zlib Adler-32 with configurable initial accumulator.
 * CA.exe SmartStream / .ssd containers call adler32(0, buf, len) (seed = 0!).
 */
export function adler32(data: Uint8Array, initial = 0, offset = 0, length = data.length - offset): number {
  const MOD = 65521;
  let s1 = initial & 0xffff;
  let s2 = (initial >>> 16) & 0xffff;
  const end = checkSliceBounds(data.length, offset, length);
  let i = offset;
  while (i < end) {
    const chunkEnd = Math.min(i + 5552, end);
    for (; i < chunkEnd; i++) {
      s1 += data[i]!;
      s2 += s1;
    }
    s1 %= MOD;
    s2 %= MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}
