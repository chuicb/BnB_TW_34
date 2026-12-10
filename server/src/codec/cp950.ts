/**
 * Windows Code Page 950 (Big5 / Traditional Chinese) codec matching CA.exe TW v34 (sub_653B88).
 */

import iconv from "iconv-lite";

export function encodeCp950(text: string): Uint8Array {
  if (text.length === 0) return new Uint8Array(0);
  const buf = iconv.encode(text, "cp950");
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

export function decodeCp950(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  return iconv.decode(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), "cp950");
}

/**
 * Truncate a UTF-16 string so its CP950 (Big5) byte length never exceeds `maxBytes`,
 * without splitting multi-byte Big5 sequences or UTF-16 surrogate pairs.
 */
export function truncateCp950(text: string, maxBytes: number): string {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0 || text.length === 0) return "";
  const limit = Math.floor(maxBytes);
  if (limit <= 0) return "";
  if (encodeCp950(text).length <= limit) return text;
  let out = "";
  let used = 0;
  for (const ch of text) {
    const len = encodeCp950(ch).length;
    if (used + len > limit) break;
    out += ch;
    used += len;
  }
  return out;
}

/**
 * Return `true` if `text` contains any Unicode code point that cannot be represented
 * in Windows CP950 (Big5) without lossy replacement (`?` / `0x3F`). Literal `?` returns `false`.
 */
export function hasUnencodableCp950(text: string): boolean {
  if (text.length === 0) return false;
  for (const ch of text) {
    if (ch === "?") continue;
    const encoded = encodeCp950(ch);
    if (encoded.length === 1 && encoded[0] === 0x3f) return true;
  }
  return false;
}
