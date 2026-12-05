/**
 * CLI entrypoint for the Crazy Arcade (爆爆王) TW v34 Server Suite.
 */

import { loadConfig, PROTOCOL_VERSION } from "./config.ts";
import { startBnbServer } from "./server.ts";

const config = loadConfig();
const running = await startBnbServer(config);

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
    console.log(`  Metrics HTTP    : http://${config.metricsHost}:${running.ports.metricsHttp}/metrics`);
  }
  console.log(`  SQLite DB       : ${config.dbPath}`);
  console.log(`  Auto-Register   : ${config.autoRegister ? "ON" : "OFF"}`);
  if (config.configFile) {
    console.log(`  Config File     : ${config.configFile}`);
  }
}

let stopping = false;
const shutdown = (sig: string) => {
  if (stopping) return;
  stopping = true;
  running.world.logger.info("server.stopping", { signal: sig });
  running.stop();
  process.exit(0);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
