/**
 * CLI utility to inspect .ssd ("ssi1") files and generate a local `multisvr.ssd`
 * pointing CA.exe to a custom login server endpoint (without overwriting the original file).
 *
 * Usage:
 *   bun run src/tools/makeMultisvr.ts --inspect ../multisvr.ssd
 *   bun run src/tools/makeMultisvr.ts --host 127.0.0.1 --port 3838 --out data/multisvr.local.ssd
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { decodeSsdFile, encodeSsdFile, SmartStreamReader, SmartStreamWriter } from "../codec/smartStream.ts";
import { ipv4ToNetBytes } from "../util/net.ts";
import { readFileCappedSync, MAX_SSD_TOOL_BYTES } from "../util/file.ts";
import { errorMessage } from "../util/error.ts";

interface MultiSvrEntry {
  host: string;
  port: number;
  groupIdx: number;
}

export function buildMultiSvrSsd(entries: MultiSvrEntry[]): Uint8Array {
  if (entries.length > 0xffff) {
    throw new RangeError(`Too many multisvr entries (max 65535, got ${entries.length})`);
  }
  const w = new SmartStreamWriter(64 + entries.length * 7);
  w.u8(0); // groupCount = 0 (TW convention)
  w.u16(entries.length);
  for (const e of entries) {
    if (!Number.isInteger(e.port) || e.port < 1 || e.port > 65535) {
      throw new RangeError(`Invalid multisvr port (must be 1..65535): ${e.port}`);
    }
    if (!Number.isInteger(e.groupIdx) || e.groupIdx < 0 || e.groupIdx > 255) {
      throw new RangeError(`Invalid multisvr groupIdx (must be 0..255): ${e.groupIdx}`);
    }
    w.raw(ipv4ToNetBytes(e.host));
    w.u16(e.port);
    w.u8(e.groupIdx);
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

interface MakeMultisvrCliAction {
  mode: "inspect" | "build";
  inspectPath?: string;
  entries?: MultiSvrEntry[];
  outPath?: string;
}

const MULTISVR_FLAGS = new Set(["--inspect", "--host", "--ip", "--port", "--group", "--entry", "--out"]);

export function parseMakeMultisvrArgs(args: readonly string[]): MakeMultisvrCliAction {
  let inspectPath: string | undefined;
  let host: string | undefined;
  let portStr: string | undefined;
  let groupStr: string | undefined;
  let outPath: string | undefined;
  const entries: MultiSvrEntry[] = [];

  for (let i = 0; i < args.length; i++) {
    const tok = args[i]!;
    if (!MULTISVR_FLAGS.has(tok)) {
      throw new Error(`Unknown option: ${tok} (use --help for usage)`);
    }
    if (i + 1 >= args.length) {
      throw new Error(`Missing value for ${tok}`);
    }
    const val = args[++i]!;
    if (tok === "--inspect") inspectPath = val;
    else if (tok === "--host" || tok === "--ip") host = val;
    else if (tok === "--port") portStr = val;
    else if (tok === "--group") groupStr = val;
    else if (tok === "--out") outPath = val;
    else if (tok === "--entry") {
      const parts = val.split(":");
      if (parts.length < 2 || parts.length > 3) {
        throw new Error(`Invalid --entry "${val}" (expected <ipv4>:<port>[:<group>])`);
      }
      const pRaw = parts[1]!;
      const port = /^\d+$/.test(pRaw) ? Number(pRaw) : Number.NaN;
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`Invalid port in --entry "${val}" (must be 1..65535)`);
      }
      const gRaw = parts[2] ?? "0";
      const groupIdx = /^\d+$/.test(gRaw) ? Number(gRaw) : Number.NaN;
      if (!Number.isInteger(groupIdx) || groupIdx < 0 || groupIdx > 255) {
        throw new Error(`Invalid group in --entry "${val}" (must be 0..255)`);
      }
      ipv4ToNetBytes(parts[0]!); // eager IPv4 validation
      entries.push({ host: parts[0]!, port, groupIdx });
    }
  }

  if (inspectPath !== undefined) {
    if (!inspectPath.trim()) throw new Error("--inspect path cannot be empty");
    if (
      entries.length > 0 ||
      host !== undefined ||
      portStr !== undefined ||
      groupStr !== undefined ||
      outPath !== undefined
    ) {
      throw new Error("Cannot combine --inspect with build options (--host/--ip/--port/--group/--entry/--out)");
    }
    return { mode: "inspect", inspectPath };
  }

  if (entries.length > 0 && (host !== undefined || portStr !== undefined || groupStr !== undefined)) {
    throw new Error("Cannot combine --entry with --host/--ip/--port/--group");
  }
  if (entries.length > 256) {
    throw new Error(`Too many --entry records (${entries.length} > 256)`);
  }

  if (entries.length === 0) {
    const finalHost = host ?? "127.0.0.1";
    ipv4ToNetBytes(finalHost);
    const pRaw = portStr ?? "3838";
    const port = /^\d+$/.test(pRaw) ? Number(pRaw) : Number.NaN;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid --port "${pRaw}" (must be 1..65535)`);
    }
    const gRaw = groupStr ?? "0";
    const groupIdx = /^\d+$/.test(gRaw) ? Number(gRaw) : Number.NaN;
    if (!Number.isInteger(groupIdx) || groupIdx < 0 || groupIdx > 255) {
      throw new Error(`Invalid --group "${gRaw}" (must be 0..255)`);
    }
    entries.push({ host: finalHost, port, groupIdx });
  }

  const finalOutPath = outPath ?? "data/multisvr.local.ssd";
  if (!finalOutPath.trim()) throw new Error("--out path cannot be empty");
  return { mode: "build", entries, outPath: finalOutPath };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      [
        "BnB TW v34 multisvr.ssd Inspector & Generator",
        "Usage:",
        "  bun run make-multisvr -- --inspect ../multisvr.ssd",
        "  bun run make-multisvr -- --host 127.0.0.1 --port 3838 [--group 0] --out data/multisvr.local.ssd",
        "  bun run make-multisvr -- --entry 10.0.0.1:3838:0 --entry 10.0.0.2:3838:1 --out data/multisvr.local.ssd",
      ].join("\n"),
    );
    process.exit(0);
  }

  try {
    const action = parseMakeMultisvrArgs(args);
    if (action.mode === "inspect") {
      const inspectPath = action.inspectPath!;
      const buf = new Uint8Array(readFileCappedSync(inspectPath, MAX_SSD_TOOL_BYTES, ".ssd inspect"));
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

    const entries = action.entries!;
    const outPath = action.outPath!;
    const ssd = buildMultiSvrSsd(entries);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, ssd);
    const summary = entries.map((e) => `${e.host}:${e.port}(g=${e.groupIdx})`).join(", ");
    console.log(`Wrote ${outPath} (${ssd.length} B) -> ${summary}`);
  } catch (err) {
    console.error(`Error: ${errorMessage(err)}`);
    process.exit(1);
  }
}
