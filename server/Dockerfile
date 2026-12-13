FROM oven/bun:1.4.5-slim AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.4.5-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    BNB_BIND_HOST=0.0.0.0 \
    BNB_PUBLIC_IP=127.0.0.1 \
    BNB_LOGIN_PORT=3838 \
    BNB_LOGIN_UDP_PORT=3839 \
    BNB_CHANNEL_PORT=3840 \
    BNB_SHOP_PORT=3841 \
    BNB_SQUARE_PORT=3842 \
    BNB_UDP_RELAY_PORT=3850 \
    BNB_DB_PATH=/app/data/bnb_tw34.db \
    BNB_SEED_WELCOME_COUPON=false \
    BNB_ASSETS_DIR=/assets \
    BNB_AUTO_REGISTER=false \
    BNB_ALLOW_BEANFUN_AUTO_LOGIN=false \
    BNB_OPEN_GM_COMMANDS=false \
    BNB_MIN_PASSWORD_LEN=8 \
    BNB_ARGON2_MEMORY_KB=19456 \
    BNB_ARGON2_TIME_COST=2 \
    BNB_MAX_LOGINS_PER_IP_WINDOW=30 \
    BNB_IDLE_TIMEOUT_MS=300000 \
    BNB_MAINTENANCE_INTERVAL_MS=300000 \
    BNB_ORPHAN_REAP_INTERVAL_MS=15000 \
    BNB_ENABLE_CHAT_FILTER=false \
    BNB_STRICT_MAP_VALIDATION=false \
    BNB_STRICT_MAP_TILE_VALIDATION=false \
    BNB_STRICT_START_VALIDATION=false

COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src

# Generate the self-pointing local multisvr.ssd at build time (25 B; host 127.0.0.1 port 3838).
# Avoids depending on untracked local files; the server itself hot-syncs S->C 1 from runtime config.
RUN mkdir -p /app/data /assets \
    && bun run src/tools/makeMultisvr.ts --host 127.0.0.1 --port 3838 --out /app/data/multisvr.local.ssd \
    && chown -R bun:bun /app /assets
USER bun

EXPOSE 3838/tcp 3839/udp 3840/tcp 3841/tcp 3842/tcp 3850/udp

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD bun -e 'import dgram from "node:dgram"; import net from "node:net"; const raw = (process.env.BNB_BIND_HOST ?? "").trim().replace(/^\[|\]$/g, ""); const v6 = raw.includes(":"); const h = !raw || raw === "0.0.0.0" ? "127.0.0.1" : raw === "::" ? "::1" : raw; const tcpEnv = (process.env.BNB_LOGIN_PORT ?? "").trim(); const lp = Number(tcpEnv || 3838); const udpEnv = (process.env.BNB_LOGIN_UDP_PORT ?? "").trim(); const up = udpEnv ? Number(udpEnv) : lp + 1; if (!Number.isInteger(lp) || lp < 1 || lp > 65535 || !Number.isInteger(up) || up < 1 || up > 65535) process.exit(1); const tcpOk = await new Promise((res) => { const c = net.createConnection({ host: h, port: lp }, () => { c.destroy(); res(true); }); c.setTimeout(2000, () => { c.destroy(); res(false); }); c.once("error", () => res(false)); }); if (!tcpOk) process.exit(1); const udpOk = await new Promise((res) => { const s = dgram.createSocket(v6 ? "udp6" : "udp4"); const t = setTimeout(() => { s.close(); res(false); }, 2000); s.once("error", () => { clearTimeout(t); res(false); }); s.once("message", (m) => { clearTimeout(t); s.close(); res(m.toString("hex") === "030002b3"); }); s.send(Buffer.from([3,0,5,0xa6]), up, h); }); if (!udpOk) process.exit(1); const mp = Number((process.env.BNB_METRICS_PORT ?? "-1").trim()); if (Number.isInteger(mp) && mp > 0 && mp <= 65535) { const mr = (process.env.BNB_METRICS_HOST ?? "127.0.0.1").trim().replace(/^\[|\]$/g, ""); const mh = !mr || mr === "0.0.0.0" ? "127.0.0.1" : mr === "::" ? "::1" : mr; const hostFmt = mh.includes(":") ? `[${mh}]` : mh; const r = await fetch(`http://${hostFmt}:${mp}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => null); if (!r || !r.ok) process.exit(1); }'

CMD ["bun", "run", "src/index.ts"]
