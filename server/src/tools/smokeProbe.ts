/**
 * Live deployment smoke-probe CLI for BnB TW v34 (`bun run smoke`).
 *
 * Verifies against a running server instance (LAN, Docker, or local host):
 *   1. Login UDP probe (03 00 05 a6 -> 03 00 02 b3)
 *   2. Mode-0 encrypted TCP Connect handshake across login/channel/shop/square (`ver2 === 34`)
 *   3. Login `C->S 0` dynamic `.ssd` hot-sync sequence (`S->C 192, 2, 1, 51`)
 *   4. Optional HTTP `/health` and `/metrics` (with Bearer token when configured)
 */

import dgram from "node:dgram";
import { isIPv6 } from "node:net";
import { PacketReader, PacketWriter } from "../codec/packet.ts";
import { PROTOCOL_VERSION } from "../config.ts";
import { ClientFrameCodec } from "../crypto/framing.ts";
import { LOGIN_PROBE_REQUEST, LOGIN_PROBE_RESPONSE } from "../net/udp.ts";
import { formatUrlHost, stripIpv6Brackets } from "../util/net.ts";

/** Maximum HTTP body accepted by the smoke probe before failing the check (1 MiB). */
export const MAX_SMOKE_RESPONSE_BYTES = 1024 * 1024;

/** Read an HTTP response body with a hard byte cap (cancels the stream instead of trusting Content-Length). */
export async function readSmokeResponseBodyCapped(
  res: Response,
  maxBytes = MAX_SMOKE_RESPONSE_BYTES,
): Promise<string> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError(`Invalid HTTP response cap ${maxBytes}`);
  }
  const advertised = Number(res.headers.get("content-length") ?? 0);
  if (Number.isFinite(advertised) && advertised > maxBytes) {
    await res.body?.cancel();
    throw new Error(`HTTP response exceeds ${maxBytes} B cap (content-length=${advertised})`);
  }
  if (!res.body) {
    const fallback = await res.text();
    if (fallback.length > maxBytes) throw new Error(`HTTP response exceeds ${maxBytes} B cap`);
    return fallback;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`HTTP response exceeds ${maxBytes} B cap`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(out);
}

export interface SmokeProbeOptions {
  host: string;
  loginPort: number;
  loginUdpPort: number;
  channelPort: number;
  shopPort: number;
  squarePort: number;
  metricsHost?: string;
  metricsPort?: number;
  metricsToken?: string;
  timeoutMs: number;
}

export interface SmokeCheckResult {
  name: string;
  ok: boolean;
  ms: number;
  detail: string;
}

export interface SmokeProbeReport {
  ok: boolean;
  checks: SmokeCheckResult[];
}

function nowMs(): number {
  return performance.now();
}

function roundMs(start: number): number {
  return Math.round((nowMs() - start) * 10) / 10;
}

/**
 * Normalize wildcard bind addresses (`0.0.0.0`, `::`, `[::]`) to a routable probe host.
 * When `fallbackHost` is provided and non-wildcard (e.g. `--host 10.0.0.5` with `BNB_METRICS_HOST=0.0.0.0`),
 * probes the target host instead of sending requests to `0.0.0.0` or `[::]`.
 */
export function resolveProbeHost(host: string, fallbackHost?: string): string {
  const bare = stripIpv6Brackets(host.trim());
  if (bare === "0.0.0.0" || bare === "::") {
    if (fallbackHost !== undefined) {
      const fb = stripIpv6Brackets(fallbackHost.trim());
      if (fb.length > 0 && fb !== "0.0.0.0" && fb !== "::") {
        return fb;
      }
    }
    return bare === "::" ? "::1" : "127.0.0.1";
  }
  return bare;
}

async function probeLoginUdp(host: string, port: number, timeoutMs: number): Promise<SmokeCheckResult> {
  const start = nowMs();
  const name = `udp-probe:${port}`;
  const rawHost = stripIpv6Brackets(host);
  return new Promise((resolve) => {
    const sock = dgram.createSocket(isIPv6(rawHost) ? "udp6" : "udp4");
    let settled = false;
    const done = (ok: boolean, detail: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sock.close();
      } catch {
        // ignore close race
      }
      resolve({ name, ok, ms: roundMs(start), detail });
    };
    const timer = setTimeout(() => done(false, `timed out after ${timeoutMs}ms`), timeoutMs);
    timer.unref?.();
    sock.on("error", (err) => done(false, err.message));
    sock.on("message", (msg) => {
      const match =
        msg.length === LOGIN_PROBE_RESPONSE.length &&
        LOGIN_PROBE_RESPONSE.every((b, i) => msg[i] === b);
      done(match, match ? "030002b3 OK" : `unexpected reply (${Buffer.from(msg).toString("hex")})`);
    });
    try {
      sock.send(LOGIN_PROBE_REQUEST, port, rawHost, (err) => {
        if (err) done(false, err.message);
      });
    } catch (err) {
      done(false, err instanceof Error ? err.message : String(err));
    }
  });
}

async function probeTcpService(
  label: string,
  host: string,
  port: number,
  expectLogin: boolean,
  checkSsdSync: boolean,
  timeoutMs: number,
): Promise<SmokeCheckResult> {
  const start = nowMs();
  const name = `tcp-${label}:${port}`;
  const codec = new ClientFrameCodec();

  return new Promise((resolve) => {
    let settled = false;
    let sockRef: { write(data: Uint8Array): number; end(): void } | undefined;
    let connectChecked = false;
    const syncOps: number[] = [];

    const done = (ok: boolean, detail: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sockRef?.end();
      } catch {
        // ignore close race
      }
      resolve({ name, ok, ms: roundMs(start), detail });
    };

    const timer = setTimeout(() => done(false, `timed out after ${timeoutMs}ms`), timeoutMs);
    timer.unref?.();

    try {
      Bun.connect({
        hostname: stripIpv6Brackets(host),
        port,
        socket: {
        open(sock) {
          if (settled) {
            sock.end();
            return;
          }
          sockRef = sock;
        },
        data(sock, chunk) {
          if (settled) return;
          try {
            const bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
            const frames = codec.pushServerBytes(bytes);
            for (const f of frames) {
              if (!connectChecked) {
                if (!f.isConnect) {
                  done(false, "expected Mode-0 Connect frame first");
                  return;
                }
                const r = new PacketReader(f.payload, 0);
                const status = r.u8();
                const ver1 = r.i16();
                const ver2 = r.i16();
                const newKey = r.u32();
                r.str(); // banner message
                const isLogin = r.u8() !== 0;
                if (status !== 0 || ver2 !== PROTOCOL_VERSION) {
                  done(false, `bad connect status=${status} ver=${ver1}/${ver2}`);
                  return;
                }
                if (isLogin !== expectLogin) {
                  done(false, `isLogin=${isLogin} (expected ${expectLogin})`);
                  return;
                }
                connectChecked = true;
                codec.setSessionKey(newKey);
                if (!checkSsdSync) {
                  done(true, `ver=${ver1}/${ver2} isLogin=${isLogin}`);
                  return;
                }
                // Send TW v34 C->S 0 with 4 zero hashes -> expect S->C 192, 2, 1, 51
                const w = PacketWriter.withOpcode(0, 2);
                w.u32(0);
                w.u32(0);
                w.u32(0);
                w.u32(0);
                const written = sock.write(codec.encodeClientPacket(w.toBytes()));
                if (written < 0) {
                  done(false, "socket write failed sending C->S 0");
                  return;
                }
              } else {
                const r = new PacketReader(f.payload, 3);
                syncOps.push(r.u16());
                if (syncOps.length === 4) {
                  const expected = [192, 2, 1, 51];
                  const match = expected.every((op, i) => syncOps[i] === op);
                  done(
                    match,
                    match
                      ? `ver=${PROTOCOL_VERSION} ssdSync=[192,2,1,51]`
                      : `unexpected ssdSync=[${syncOps.join(",")}]`,
                  );
                  return;
                }
              }
            }
          } catch (err) {
            done(false, err instanceof Error ? err.message : String(err));
          }
        },
        error(_sock, err) {
          done(false, err.message);
        },
        close() {
          if (!settled) done(false, "connection closed before handshake completed");
        },
      },
      }).catch((err) => done(false, err instanceof Error ? err.message : String(err)));
    } catch (err) {
      done(false, err instanceof Error ? err.message : String(err));
    }
  });
}

async function probeHttp(
  label: string,
  url: string,
  token: string | undefined,
  timeoutMs: number,
  expectHealth = false,
): Promise<SmokeCheckResult> {
  const start = nowMs();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  timer.unref?.();
  try {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(url, { signal: ac.signal, headers });
    const body = await readSmokeResponseBodyCapped(res);
    if (!res.ok) {
      return { name: label, ok: false, ms: roundMs(start), detail: `HTTP ${res.status}` };
    }
    if (expectHealth) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(body);
      } catch {
        return { name: label, ok: false, ms: roundMs(start), detail: `HTTP ${res.status} (invalid /health JSON)` };
      }
      const obj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
      if (!obj || obj.status !== "ok" || obj.protocolVersion !== PROTOCOL_VERSION) {
        return {
          name: label,
          ok: false,
          ms: roundMs(start),
          detail: `HTTP ${res.status} (unexpected /health status=${String(obj?.status)} ver=${String(obj?.protocolVersion)})`,
        };
      }
    }
    return { name: label, ok: true, ms: roundMs(start), detail: `HTTP ${res.status} (${body.length}B)` };
  } catch (err) {
    return { name: label, ok: false, ms: roundMs(start), detail: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export async function runSmokeProbe(opts: SmokeProbeOptions): Promise<SmokeProbeReport> {
  const targetHost = resolveProbeHost(opts.host);
  const checks: SmokeCheckResult[] = [
    await probeLoginUdp(targetHost, opts.loginUdpPort, opts.timeoutMs),
    await probeTcpService("login", targetHost, opts.loginPort, true, true, opts.timeoutMs),
    await probeTcpService("channel", targetHost, opts.channelPort, false, false, opts.timeoutMs),
    await probeTcpService("shop", targetHost, opts.shopPort, false, false, opts.timeoutMs),
    await probeTcpService("square", targetHost, opts.squarePort, false, false, opts.timeoutMs),
  ];

  if (opts.metricsPort !== undefined && opts.metricsPort > 0) {
    const rawMetricsHost = opts.metricsHost && opts.metricsHost.trim().length > 0 ? opts.metricsHost : opts.host;
    const mHost = formatUrlHost(resolveProbeHost(rawMetricsHost, opts.host));
    checks.push(
      await probeHttp(
        `http-health:${opts.metricsPort}`,
        `http://${mHost}:${opts.metricsPort}/health`,
        undefined,
        opts.timeoutMs,
        true,
      ),
    );
    checks.push(
      await probeHttp(
        `http-metrics:${opts.metricsPort}`,
        `http://${mHost}:${opts.metricsPort}/metrics`,
        opts.metricsToken,
        opts.timeoutMs,
      ),
    );
  }

  return { ok: checks.every((c) => c.ok), checks };
}

export function formatSmokeReport(report: SmokeProbeReport): string {
  const lines = report.checks.map(
    (c) => `[${c.ok ? "OK" : "FAIL"}] ${c.name.padEnd(20)} ${c.ms.toFixed(1).padStart(6)}ms  ${c.detail}`,
  );
  const passed = report.checks.filter((c) => c.ok).length;
  lines.push(`Summary: ${passed}/${report.checks.length} checks passed (${report.ok ? "HEALTHY" : "FAILED"})`);
  return lines.join("\n");
}

function nonEmpty(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parsePort(raw: string, label: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid port for ${label}: ${raw}`);
  }
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`Invalid port for ${label}: ${raw}`);
  }
  return n;
}

const VALUE_FLAGS = new Set([
  "--host",
  "--login-port",
  "--login-udp-port",
  "--channel-port",
  "--shop-port",
  "--square-port",
  "--metrics-host",
  "--metrics-port",
  "--metrics-token",
  "--timeout-ms",
]);

export function parseSmokeCliArgs(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): { options: SmokeProbeOptions; json: boolean } {
  const vals = new Map<string, string>();
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const tok = args[i]!;
    if (tok === "--json") {
      json = true;
      continue;
    }
    if (VALUE_FLAGS.has(tok)) {
      if (i + 1 >= args.length) throw new Error(`Missing value for ${tok}`);
      vals.set(tok, args[++i]!);
      continue;
    }
    throw new Error(`Unknown option: ${tok} (use --help for usage)`);
  }

  const rawTimeout = vals.get("--timeout-ms") ?? "3000";
  const timeoutTrim = rawTimeout.trim();
  const timeoutMs = /^\d+$/.test(timeoutTrim) ? Number(timeoutTrim) : Number.NaN;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000) {
    throw new Error(`Invalid --timeout-ms (expected integer 100..60000): ${rawTimeout}`);
  }

  const rawEnvMetrics = nonEmpty(env.BNB_METRICS_PORT);
  const envMetrics = rawEnvMetrics !== undefined && /^\d+$/.test(rawEnvMetrics) ? Number(rawEnvMetrics) : -1;
  const rawMetricsPort = vals.get("--metrics-port");
  const metricsPort =
    rawMetricsPort !== undefined
      ? parsePort(rawMetricsPort, "--metrics-port")
      : Number.isInteger(envMetrics) && envMetrics >= 1 && envMetrics <= 65535
        ? envMetrics
        : undefined;

  const loginPort = parsePort(vals.get("--login-port") ?? nonEmpty(env.BNB_LOGIN_PORT) ?? "3838", "--login-port");
  const defaultLoginUdpPort = String(loginPort < 65535 ? loginPort + 1 : 65535);

  const rawHost = vals.get("--host");
  const host = rawHost === undefined ? "127.0.0.1" : rawHost.trim();
  if (host.length === 0) {
    throw new Error("Invalid --host: cannot be empty");
  }
  const rawMetricsHost = vals.get("--metrics-host");
  if (rawMetricsHost !== undefined && rawMetricsHost.trim().length === 0) {
    throw new Error("Invalid --metrics-host: cannot be empty");
  }
  const metricsHost = rawMetricsHost !== undefined ? rawMetricsHost.trim() : nonEmpty(env.BNB_METRICS_HOST);

  const rawMetricsTok = vals.get("--metrics-token");
  return {
    json,
    options: {
      host,
      loginPort,
      loginUdpPort: parsePort(
        vals.get("--login-udp-port") ?? nonEmpty(env.BNB_LOGIN_UDP_PORT) ?? defaultLoginUdpPort,
        "--login-udp-port",
      ),
      channelPort: parsePort(vals.get("--channel-port") ?? nonEmpty(env.BNB_CHANNEL_PORT) ?? "3840", "--channel-port"),
      shopPort: parsePort(vals.get("--shop-port") ?? nonEmpty(env.BNB_SHOP_PORT) ?? "3841", "--shop-port"),
      squarePort: parsePort(vals.get("--square-port") ?? nonEmpty(env.BNB_SQUARE_PORT) ?? "3842", "--square-port"),
      metricsHost,
      metricsPort,
      metricsToken: rawMetricsTok !== undefined ? nonEmpty(rawMetricsTok) : nonEmpty(env.BNB_METRICS_TOKEN),
      timeoutMs,
    },
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      [
        "BnB TW v34 Live Deployment Smoke Probe",
        "Usage: bun run smoke -- [options]",
        "  --host <ip>            Target host (default: 127.0.0.1)",
        "  --login-port <p>       Login TCP port (default: BNB_LOGIN_PORT or 3838)",
        "  --login-udp-port <p>   Login UDP probe port (default: BNB_LOGIN_UDP_PORT or 3839)",
        "  --channel-port <p>     Channel TCP port (default: BNB_CHANNEL_PORT or 3840)",
        "  --shop-port <p>        Shop TCP port (default: BNB_SHOP_PORT or 3841)",
        "  --square-port <p>      Square TCP port (default: BNB_SQUARE_PORT or 3842)",
        "  --metrics-host <host>  Optional HTTP metrics host (default: same as --host)",
        "  --metrics-port <p>     Optional HTTP /health & /metrics port (default: BNB_METRICS_PORT if > 0)",
        "  --metrics-token <tok>  Optional Bearer token for /metrics (default: BNB_METRICS_TOKEN)",
        "                         NOTE: argv is visible in the process list & shell history;",
        "                         prefer the BNB_METRICS_TOKEN env var on shared/production hosts",
        "  --timeout-ms <ms>      Per-check timeout in ms, 100..60000 (default: 3000)",
        "  --json                 Emit machine-readable JSON output",
      ].join("\n"),
    );
    process.exit(0);
  }

  try {
    const { options, json } = parseSmokeCliArgs(args);
    const report = await runSmokeProbe(options);
    console.log(json ? JSON.stringify(report, null, 2) : formatSmokeReport(report));
    process.exit(report.ok ? 0 : 1);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
