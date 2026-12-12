/**
 * Phase 220: smoke probe guard clauses — cap enforcement, CLI arg parsing, and host
 * normalization helpers in tools/smokeProbe.ts. No network listeners are bound here;
 * TCP/UDP probe paths are exercised separately in e2e.
 */
import { describe, expect, test } from "bun:test";
import {
  MAX_SMOKE_RESPONSE_BYTES,
  readSmokeResponseBodyCapped,
  resolveProbeHost,
  parseSmokeCliArgs,
  formatSmokeReport,
} from "../src/tools/smokeProbe.ts";

describe("Phase 220: smokeProbe guards", () => {
  test("readSmokeResponseBodyCapped rejects an invalid cap", async () => {
    const res = new Response("hi");
    await expect(readSmokeResponseBodyCapped(res, 0)).rejects.toThrow(/Invalid HTTP response cap/);
    await expect(readSmokeResponseBodyCapped(new Response("hi"), Number.NaN)).rejects.toThrow(
      /Invalid HTTP response cap/,
    );
  });

  test("readSmokeResponseBodyCapped rejects an oversized Content-Length without reading the body", async () => {
    const res = new Response("x".repeat(100), { headers: { "content-length": "100" } });
    await expect(readSmokeResponseBodyCapped(res, 10)).rejects.toThrow(/content-length=100/);
  });

  test("readSmokeResponseBodyCapped rejects a streamed body that grows past the cap", async () => {
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new Uint8Array(64));
        controller.enqueue(new Uint8Array(64));
        controller.close();
      },
    });
    const res = new Response(stream);
    await expect(readSmokeResponseBodyCapped(res, 100)).rejects.toThrow(/exceeds 100 B cap/);
  });

  test("readSmokeResponseBodyCapped returns a body at exactly the cap", async () => {
    const res = new Response("abcd");
    await expect(readSmokeResponseBodyCapped(res, 4)).resolves.toBe("abcd");
    expect(MAX_SMOKE_RESPONSE_BYTES).toBe(1024 * 1024);
  });

  test("resolveProbeHost normalizes wildcard binds and honors a routable fallback", () => {
    expect(resolveProbeHost("0.0.0.0")).toBe("127.0.0.1");
    expect(resolveProbeHost("::")).toBe("::1");
    expect(resolveProbeHost("[::]")).toBe("::1");
    expect(resolveProbeHost("0.0.0.0", "10.0.0.5")).toBe("10.0.0.5");
    expect(resolveProbeHost("0.0.0.0", "0.0.0.0")).toBe("127.0.0.1"); // fallback also wildcard -> ignored
    expect(resolveProbeHost("example.com")).toBe("example.com");
  });

  test("parseSmokeCliArgs rejects bad ports and reports the offending flag", () => {
    expect(() => parseSmokeCliArgs(["--login-port", "abc"], {})).toThrow(/Invalid port for --login-port/);
    expect(() => parseSmokeCliArgs(["--login-port", "0"], {})).toThrow(/Invalid port for --login-port/);
    expect(() => parseSmokeCliArgs(["--login-port", "65536"], {})).toThrow(/Invalid port for --login-port/);
    expect(() => parseSmokeCliArgs(["--metrics-port", "nope"], {})).toThrow(/Invalid port for --metrics-port/);
    expect(() => parseSmokeCliArgs(["--channel-port", ""], {})).toThrow(/Invalid port for --channel-port/);
  });

  test("parseSmokeCliArgs rejects bad timeouts and missing values", () => {
    expect(() => parseSmokeCliArgs(["--timeout-ms", "50"], {})).toThrow(/Invalid --timeout-ms/);
    expect(() => parseSmokeCliArgs(["--timeout-ms", "abc"], {})).toThrow(/Invalid --timeout-ms/);
    expect(() => parseSmokeCliArgs(["--timeout-ms", "60001"], {})).toThrow(/Invalid --timeout-ms/);
    expect(() => parseSmokeCliArgs(["--host"], {})).toThrow(/Missing value for --host/);
    expect(() => parseSmokeCliArgs(["--bogus"], {})).toThrow(/Unknown option/);
    expect(() => parseSmokeCliArgs(["--host", "   "], {})).toThrow(/Invalid --host/);
    expect(() => parseSmokeCliArgs(["--metrics-host", "  "], {})).toThrow(/Invalid --metrics-host/);
  });

  test("parseSmokeCliArgs honors BNB_METRICS_PORT when present and valid", () => {
    const parsed = parseSmokeCliArgs([], { BNB_METRICS_PORT: "9100" });
    expect(parsed.options.metricsPort).toBe(9100);
    const bogus = parseSmokeCliArgs([], { BNB_METRICS_PORT: "nope" });
    expect(bogus.options.metricsPort).toBeUndefined();
    expect(parseSmokeCliArgs([], {}).options.metricsPort).toBeUndefined();
  });

  test("formatSmokeReport renders ok and failing reports", () => {
    const okText = formatSmokeReport({
      ok: true,
      checks: [{ name: "tcp-probe:1", ok: true, ms: 1.5, detail: "open" }],
    });
    expect(okText).toContain("tcp-probe:1");
    const failText = formatSmokeReport({
      ok: false,
      checks: [{ name: "http:metrics", ok: false, ms: 0.5, detail: "refused" }],
    });
    expect(failText).toContain("http:metrics");
    expect(failText.length).toBeGreaterThan(0);
  });
});

import { runSmokeProbe } from "../src/tools/smokeProbe.ts";
import { createServer } from "node:net";

describe("Phase 223: smokeProbe against dead ports", () => {
  test("readSmokeResponseBodyCapped resolves an empty body when there is none", async () => {
    await expect(readSmokeResponseBodyCapped(new Response(null))).resolves.toBe("");
  });

  test("runSmokeProbe reports failures for unreachable services without throwing", async () => {
    const closedPort = await new Promise<number>((resolve) => {
      const srv = createServer();
      srv.listen(0, "127.0.0.1", () => {
        const port = (srv.address() as { port: number }).port;
        srv.close(() => resolve(port));
      });
    });
    const report = await runSmokeProbe({
      host: "127.0.0.1",
      loginPort: closedPort,
      loginUdpPort: closedPort,
      channelPort: closedPort,
      shopPort: closedPort,
      squarePort: closedPort,
      metricsHost: "127.0.0.1",
      metricsPort: closedPort,
      timeoutMs: 1000,
    });
    expect(report.ok).toBe(false);
    expect(report.checks.length).toBe(7);
    expect(report.checks.every((c) => !c.ok)).toBe(true);
    expect(report.checks[0]!.name.startsWith("udp-probe:")).toBe(true);
  });
});
