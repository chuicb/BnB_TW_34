/**
 * CLI utility to inspect .ssd ("ssi1") files and generate a local `multisvr.ssd`
 * pointing CA.exe to a custom login server endpoint (without overwriting the original file).
 *
 * Usage:
 *   bun run src/tools/makeMultisvr.ts --inspect ../multisvr.ssd
 *   bun run src/tools/makeMultisvr.ts --host 127.0.0.1 --port 3838 --out data/multisvr.local.ssd
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { decodeSsdFile, encodeSsdFile, SmartStreamReader, SmartStreamWriter } from "../codec/smartStream.ts";
import { ipv4ToNetBytes } from "../config.ts";

export interface MultiSvrEntry {
  host: string;
  port: number;
  groupIdx: number;
}

export function buildMultiSvrSsd(entries: MultiSvrEntry[]): Uint8Array {
  const w = new SmartStreamWriter(64 + entries.length * 7);
  w.u8(0); // groupCount = 0 (TW convention)
  w.u16(entries.length);
  for (const e of entries) {
    if (!Number.isInteger(e.port) || e.port < 1 || e.port > 65535) {
      throw new RangeError(`Invalid multisvr port (must be 1..65535): ${e.port}`);
    }
    w.raw(ipv4ToNetBytes(e.host));
    w.u16(e.port);
    w.u8(e.groupIdx & 0xff);
  }
  w.u8(0); // trailerFlag = 0
  return encodeSsdFile(w.toRaw(), true);
}

export function parseMultiSvrSsd(bytes: Uint8Array): MultiSvrEntry[] {
  const { raw } = decodeSsdFile(bytes);
  const r = new SmartStreamReader(raw);
  const groupCount = r.u8();
  for (let i = 0; i < groupCount; i++) {
    r.str();
    r.str();
    r.u32();
  }
  const serverCount = r.u16();
  const out: MultiSvrEntry[] = [];
  for (let i = 0; i < serverCount; i++) {
    const ip = r.raw(4);
    const port = r.u16();
    const groupIdx = r.u8();
    out.push({ host: `${ip[0]}.${ip[1]}.${ip[2]}.${ip[3]}`, port, groupIdx });
  }
  return out;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const getArg = (flag: string, fallback?: string): string | undefined => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
  };

  const inspectPath = getArg("--inspect");
  if (inspectPath) {
    const buf = new Uint8Array(readFileSync(inspectPath));
    const decoded = decodeSsdFile(buf);
    console.log(
      `File: ${inspectPath} (${buf.length} B, raw=${decoded.raw.length} B, adler32=0x${decoded.fileAdler32.toString(16)})`,
    );
    if (inspectPath.toLowerCase().includes("multisvr")) {
      const entries = parseMultiSvrSsd(buf);
      for (const [i, e] of entries.entries()) {
        console.log(`  [${i}] ${e.host}:${e.port} (group=${e.groupIdx})`);
      }
    }
    process.exit(0);
  }

  const host = getArg("--host", "127.0.0.1")!;
  const port = Number(getArg("--port", "3838"));
  const outPath = getArg("--out", "data/multisvr.local.ssd")!;
  const ssd = buildMultiSvrSsd([{ host, port, groupIdx: 0 }]);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, ssd);
  console.log(`Wrote ${outPath} (${ssd.length} B) -> ${host}:${port}`);
}
