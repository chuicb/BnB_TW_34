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
    BNB_OPEN_GM_COMMANDS=false \
    BNB_MIN_PASSWORD_LEN=6 \
    BNB_ARGON2_MEMORY_KB=19456 \
    BNB_ARGON2_TIME_COST=2 \
    BNB_ENABLE_CHAT_FILTER=false

COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
COPY data/multisvr.local.ssd ./data/multisvr.local.ssd

RUN mkdir -p /app/data /assets && chown -R bun:bun /app /assets
USER bun

EXPOSE 3838/tcp 3839/udp 3840/tcp 3841/tcp 3842/tcp 3850/udp

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD bun -e 'import dgram from "node:dgram"; const raw = (process.env.BNB_BIND_HOST ?? "").trim().replace(/^\[|\]$/g, ""); const v6 = raw.includes(":"); const h = !raw || raw === "0.0.0.0" ? "127.0.0.1" : raw === "::" ? "::1" : raw; const udpEnv = (process.env.BNB_LOGIN_UDP_PORT ?? "").trim(); const tcpEnv = (process.env.BNB_LOGIN_PORT ?? "").trim(); const p = udpEnv ? Number(udpEnv) : Number(tcpEnv || 3838) + 1; if (!Number.isInteger(p) || p < 1 || p > 65535) process.exit(1); const s = dgram.createSocket(v6 ? "udp6" : "udp4"); const t = setTimeout(() => process.exit(1), 2000); s.once("error", () => process.exit(1)); s.once("message", (m) => { clearTimeout(t); process.exit(m.toString("hex") === "030002b3" ? 0 : 1); }); s.send(Buffer.from([3,0,5,0xa6]), p, h);'

CMD ["bun", "run", "src/index.ts"]
