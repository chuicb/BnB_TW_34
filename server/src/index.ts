/**
 * CLI entrypoint for the Crazy Arcade (爆爆王) TW v34 Server Suite.
 */

import { collectInsecureConfigWarnings, collectLoginUdpPortWarnings, findShadowedServerConfigKeys, loadConfig, PROTOCOL_VERSION, type ServerConfig } from "./config.ts";
import { startBnbServer } from "./server.ts";
import { formatUrlHost, isLoopbackHost } from "./util/net.ts";

let config: ServerConfig;
try {
  config = loadConfig();
} catch (err) {
  // Fail-fast with an actionable single-line message (no stack traces for config mistakes).
  console.error(`Configuration error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
let running: Awaited<ReturnType<typeof startBnbServer>>;
try {
  running = await startBnbServer(config);
} catch (err) {
  // startBnbServer already closed any partially bound listeners/sockets/DB (see its internal stopAll()).
  console.error(`Startup failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

if (config.logFormat === "json") {
  running.world.logger.info("server.started", {
    protocolVersion: PROTOCOL_VERSION,
    bunVersion: Bun.version,
    bindHost: config.bindHost,
    publicIp: config.publicIp,
    ports: running.ports,
    dbPath: config.dbPath,
    autoRegister: config.autoRegister,
    configFile: config.configFile || null,
    economy: config.economy,
  });
} else {
  console.log(`=== BnB TW v${PROTOCOL_VERSION} Server (Bun ${Bun.version}) ===`);
  console.log(`  Bind Host       : ${config.bindHost} (public IP: ${config.publicIp})`);
  console.log(`  Login TCP       : :${running.ports.loginTcp}`);
  console.log(`  Login UDP Probe : :${running.ports.loginUdp}`);
  console.log(`  Channel/Game TCP: :${running.ports.channelTcp}`);
  console.log(`  Shop/Market TCP : :${running.ports.shopTcp}`);
  console.log(`  Square TCP      : :${running.ports.squareTcp}`);
  console.log(`  P2P UDP Relay   : :${running.ports.udpRelay}`);
  if (running.ports.metricsHttp !== undefined) {
    const authTag = config.metricsToken ? "bearer-auth" : "unauthenticated";
    console.log(
      `  Metrics HTTP    : http://${formatUrlHost(config.metricsHost)}:${running.ports.metricsHttp}/metrics (${authTag})`,
    );
  }
  console.log(`  SQLite DB       : ${config.dbPath}`);
  console.log(`  Auto-Register   : ${config.autoRegister ? "ON" : "OFF"}`);
  if (config.configFile) {
    console.log(`  Config File     : ${config.configFile}`);
  }
}

if (running.ports.metricsHttp !== undefined && !config.metricsToken && !isLoopbackHost(config.metricsHost)) {
  running.world.logger.warn("metrics.unauthenticated_non_loopback", {
    metricsHost: config.metricsHost,
    metricsPort: running.ports.metricsHttp,
    hint: "Set BNB_METRICS_TOKEN or bind BNB_METRICS_HOST=127.0.0.1 in production.",
  });
}

const insecureWarnings = collectInsecureConfigWarnings(config);
if (insecureWarnings.length > 0) {
  running.world.logger.warn("server.insecure_defaults", {
    bindHost: config.bindHost,
    publicIp: config.publicIp,
    warnings: insecureWarnings,
  });
}

const loginUdpWarnings = collectLoginUdpPortWarnings(config);
if (loginUdpWarnings.length > 0) {
  running.world.logger.warn("login_udp.port_mismatch", {
    loginPort: config.loginPort,
    loginUdpPort: config.loginUdpPort,
    warnings: loginUdpWarnings,
  });
}

if (config.configFile) {
  const shadowed = findShadowedServerConfigKeys(config.configFile);
  if (shadowed.length > 0) {
    running.world.logger.warn("config.server_keys_shadowed", {
      configFile: config.configFile,
      count: shadowed.length,
      keys: shadowed.map((s) => ({ key: s.key, envVar: s.envVar })),
      hint: "Non-empty BNB_* env vars (including Docker/compose defaults) take precedence over JSON server.*.",
    });
  }
}

let stopping = false;
const shutdown = (sig: string) => {
  if (stopping) {
    running.world.logger.warn("server.force_stopping", { signal: sig });
    running.stop();
    process.exit(sig === "SIGINT" ? 130 : 143);
  }
  stopping = true;
  running.world.logger.info("server.stopping", { signal: sig });
  void running
    .gracefulStop({
      notice: "[系統] 伺服器即將關閉維護，請稍後再連線。",
      drainMs: 150,
    })
    .catch(() => {
      running.stop();
    })
    .finally(() => {
      process.exit(0);
    });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  running.world.logger.error("server.unhandled_rejection", {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});
process.on("uncaughtException", (err) => {
  running.world.logger.error("server.fatal_uncaught_exception", {
    error: err instanceof Error ? err.message : String(err),
  });
  if (!stopping) {
    stopping = true;
    try {
      running.stop();
    } catch {
      // ignore secondary shutdown error during fatal exit
    }
  }
  process.exit(1);
});
