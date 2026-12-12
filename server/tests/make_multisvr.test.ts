/**
 * Phase 221: makeMultisvr guard clauses — SSD round-trip builders plus CLI parsing paths
 * in tools/makeMultisvr.ts. The `import.meta.main` CLI block is not exercised here.
 */
import { describe, expect, test } from "bun:test";
import {
  buildMultiSvrSsd,
  parseMultiSvrSsd,
  parseMakeMultisvrArgs,
} from "../src/tools/makeMultisvr.ts";

describe("Phase 221: makeMultisvr guards", () => {
  test("buildMultiSvrSsd rejects out-of-range ports and group indices", () => {
    expect(() => buildMultiSvrSsd([{ host: "127.0.0.1", port: 0, groupIdx: 0 }])).toThrow(
      /Invalid multisvr port/,
    );
    expect(() => buildMultiSvrSsd([{ host: "127.0.0.1", port: 65536, groupIdx: 0 }])).toThrow(
      /Invalid multisvr port/,
    );
    expect(() => buildMultiSvrSsd([{ host: "127.0.0.1", port: 3838, groupIdx: 256 }])).toThrow(
      /Invalid multisvr groupIdx/,
    );
    expect(() => buildMultiSvrSsd([{ host: "127.0.0.1", port: 3838, groupIdx: -1 }])).toThrow(
      /Invalid multisvr groupIdx/,
    );
  });

  test("buildMultiSvrSsd round-trips entries through parseMultiSvrSsd", () => {
    const entries = [
      { host: "127.0.0.1", port: 3838, groupIdx: 0 },
      { host: "10.1.2.3", port: 4000, groupIdx: 7 },
    ];
    const bytes = buildMultiSvrSsd(entries);
    const parsed = parseMultiSvrSsd(bytes);
    expect(parsed).toEqual(entries);
  });

  test("parseMakeMultisvrArgs rejects unknown options and missing values", () => {
    expect(() => parseMakeMultisvrArgs(["--bogus", "x"])).toThrow(/Unknown option/);
    expect(() => parseMakeMultisvrArgs(["--inspect"])).toThrow(/Missing value/);
    expect(() => parseMakeMultisvrArgs(["--out"])).toThrow(/Missing value/);
  });

  test("parseMakeMultisvrArgs --entry requires an ipv4:port[:group] shape", () => {
    expect(() => parseMakeMultisvrArgs(["--entry", "127.0.0.1"])).toThrow(/Invalid --entry/);
    expect(() => parseMakeMultisvrArgs(["--entry", "127.0.0.1:80:1:9"])).toThrow(/Invalid --entry/);
    expect(() => parseMakeMultisvrArgs(["--entry", "127.0.0.1:abc"])).toThrow(/Invalid port/);
    expect(() => parseMakeMultisvrArgs(["--entry", "127.0.0.1:0"])).toThrow(/Invalid port/);
    expect(() => parseMakeMultisvrArgs(["--entry", "127.0.0.1:65536"])).toThrow(/Invalid port/);
    expect(() => parseMakeMultisvrArgs(["--entry", "127.0.0.1:80:abc"])).toThrow(/Invalid group/);
    expect(() => parseMakeMultisvrArgs(["--entry", "127.0.0.1:80:256"])).toThrow(/Invalid group/);
    expect(() => parseMakeMultisvrArgs(["--entry", "999.0.0.1:80"])).toThrow(); // invalid IPv4
  });

  test("parseMakeMultisvrArgs rejects --inspect combined with build options", () => {
    expect(() => parseMakeMultisvrArgs(["--inspect", "x.ssd", "--host", "127.0.0.1"])).toThrow(
      /Cannot combine --inspect/,
    );
    expect(() => parseMakeMultisvrArgs(["--inspect", "  "])).toThrow(/cannot be empty/);
  });

  test("parseMakeMultisvrArgs rejects --entry mixed with --host/--port and too many entries", () => {
    expect(() => parseMakeMultisvrArgs(["--entry", "127.0.0.1:80", "--host", "10.0.0.1"])).toThrow(
      /Cannot combine --entry/,
    );
    const many = Array.from({ length: 257 }, (_, i) => ["--entry", `127.0.0.${(i % 254) + 1}:${8000 + (i % 1000)}`]).flat();
    expect(() => parseMakeMultisvrArgs(many)).toThrow(/Too many --entry/);
  });

  test("parseMakeMultisvrArgs rejects invalid default --port/--group", () => {
    expect(() => parseMakeMultisvrArgs(["--port", "nope"])).toThrow(/Invalid --port/);
    expect(() => parseMakeMultisvrArgs(["--port", "70000"])).toThrow(/Invalid --port/);
    expect(() => parseMakeMultisvrArgs(["--group", "nope"])).toThrow(/Invalid --group/);
    expect(() => parseMakeMultisvrArgs(["--group", "300"])).toThrow(/Invalid --group/);
  });

  test("parseMakeMultisvrArgs accepts a valid build with defaults and an explicit --out", () => {
    const def = parseMakeMultisvrArgs([]);
    expect(def.mode).toBe("build");
    expect(def.entries).toEqual([{ host: "127.0.0.1", port: 3838, groupIdx: 0 }]);
    expect(def.outPath).toBe("data/multisvr.local.ssd");

    const explicit = parseMakeMultisvrArgs(["--host", "192.168.1.9", "--port", "3999", "--group", "3", "--out", "out.ssd"]);
    expect(explicit.mode).toBe("build");
    expect(explicit.entries).toEqual([{ host: "192.168.1.9", port: 3999, groupIdx: 3 }]);
    expect(explicit.outPath).toBe("out.ssd");

    expect(() => parseMakeMultisvrArgs(["--out", "   "])).toThrow(/--out path cannot be empty/);
    const inspect = parseMakeMultisvrArgs(["--inspect", "multisvr.ssd"]);
    expect(inspect).toEqual({ mode: "inspect", inspectPath: "multisvr.ssd" });
  });
});
