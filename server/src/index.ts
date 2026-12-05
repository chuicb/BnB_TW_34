/**
 * CLI entrypoint for the Crazy Arcade (爆爆王) TW v34 Server Suite.
 */

import { loadConfig, PROTOCOL_VERSION } from "./config.ts";
import { startBnbServer } from "./server.ts";

const config = loadConfig();
const running = await startBnbServer(config);

console.log(`=== BnB TW v${PROTOCOL_VERSION} Server (Bun ${Bun.version}) ===`);
console.log(`  Bind Host       : ${config.bindHost} (public IP: ${config.publicIp})`);
console.log(`  Login TCP       : :${running.ports.loginTcp}`);
console.log(`  Login UDP Probe : :${running.ports.loginUdp}`);
console.log(`  Channel/Game TCP: :${running.ports.channelTcp}`);
console.log(`  Shop/Market TCP : :${running.ports.shopTcp}`);
console.log(`  Square TCP      : :${running.ports.squareTcp}`);
console.log(`  P2P UDP Relay   : :${running.ports.udpRelay}`);
console.log(`  SQLite DB       : ${config.dbPath}`);
console.log(`  Auto-Register   : ${config.autoRegister ? "ON" : "OFF"}`);

let stopping = false;
const shutdown = (sig: string) => {
  if (stopping) return;
  stopping = true;
  console.log(`\nReceived ${sig}, shutting down cleanly...`);
  running.stop();
  process.exit(0);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
