/**
 * Plaintext-feedback XOR-CBC cipher matching CA.exe sub_720F10 (encrypt) & sub_720FB0 (decrypt).
 * Operates on 32-bit little-endian blocks with 1..3-byte tail XOR.
 */

const XOR_CBC_INIT = 0x53351d9c;
const XOR_CBC_STEP = 0x63caace3;

export function xorCbcEncrypt(plain: Uint8Array, key: number): Uint8Array {
  const out = new Uint8Array(plain.length);
  const pv = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const ov = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const blocks = plain.length >>> 2;
  const rem = plain.length & 3;
  let k = (key ^ XOR_CBC_INIT) >>> 0;
  let tailKey = k;

  if (blocks > 0) {
    let prev = pv.getUint32(0, true);
    ov.setUint32(0, (prev ^ k) >>> 0, true);
    for (let i = 1; i < blocks; i++) {
      const cur = pv.getUint32(i * 4, true);
      k = (k - XOR_CBC_STEP) >>> 0;
      ov.setUint32(i * 4, (cur ^ prev ^ k) >>> 0, true);
      prev = cur;
    }
    tailKey = prev;
  }

  const base = blocks * 4;
  for (let j = 0; j < rem; j++) {
    out[base + j] = plain[base + j]! ^ ((tailKey >>> (8 * j)) & 0xff);
  }
  return out;
}

export function xorCbcDecrypt(cipher: Uint8Array, key: number): Uint8Array {
  const out = new Uint8Array(cipher.length);
  const cv = new DataView(cipher.buffer, cipher.byteOffset, cipher.byteLength);
  const ov = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const blocks = cipher.length >>> 2;
  const rem = cipher.length & 3;
  let k = (key ^ XOR_CBC_INIT) >>> 0;
  let tailKey = k;

  if (blocks > 0) {
    let prev = (cv.getUint32(0, true) ^ k) >>> 0;
    ov.setUint32(0, prev, true);
    for (let i = 1; i < blocks; i++) {
      const c = cv.getUint32(i * 4, true);
      k = (k - XOR_CBC_STEP) >>> 0;
      const cur = (c ^ prev ^ k) >>> 0;
      ov.setUint32(i * 4, cur, true);
      prev = cur;
    }
    tailKey = prev;
  }

  const base = blocks * 4;
  for (let j = 0; j < rem; j++) {
    out[base + j] = cipher[base + j]! ^ ((tailKey >>> (8 * j)) & 0xff);
  }
  return out;
}
