import { readFileSync, statSync } from "node:fs";

/**
 * Hard caps for synchronous file reads in the local BnB server. The authentic v34 assets tree is
 * tiny (.idx < 1 MB, .fft < 3 MB, .ssd < 100 KB, .idd < 90 MB); these bounds defend against a
 * misconfigured/hostile assets directory without changing behavior for real client data.
 */

/** Cap for JSON/text config and schema-like files (external config, schema.sql). */
export const MAX_TEXT_FILE_BYTES = 4 * 1024 * 1024;
/** Cap for encrypted pack index files (authentic `.idx` ≈ 200 KB). */
export const MAX_PACK_INDEX_BYTES = 32 * 1024 * 1024;
/** Cap for font `.fft` files (largest authentic TW v34 font ≈ 2.9 MB). */
export const MAX_FONT_FILE_BYTES = 16 * 1024 * 1024;
/** Cap for whole pack data files read by the deep-asset auditor (authentic `.idd` ≈ 86 MB). */
export const MAX_ASSET_FILE_BYTES = 256 * 1024 * 1024;
/** Cap for local `.ssd` companions read by inspection tools (authentic < 100 KB). */
export const MAX_SSD_TOOL_BYTES = 4 * 1024 * 1024;

/**
 * Read a file synchronously after a fresh `statSync` size check. Throws `RangeError` when the
 * size is missing/unsafe or exceeds `maxBytes`, so callers never allocate an unbounded Buffer.
 */
export function readFileCappedSync(path: string, maxBytes: number, label?: string): Buffer {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError(`Invalid read cap ${maxBytes} for ${label ?? path}`);
  }
  const size = statSync(path).size;
  if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes) {
    const which = label ?? path;
    throw new RangeError(`${which} exceeds ${maxBytes} B read cap (${size} B)`);
  }
  return readFileSync(path);
}
