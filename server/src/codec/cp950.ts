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
