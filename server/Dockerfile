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
    BNB_ASSETS_DIR=/assets \
    BNB_AUTO_REGISTER=true

COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
COPY data/multisvr.local.ssd ./data/multisvr.local.ssd

RUN mkdir -p /app/data /assets && chown -R bun:bun /app /assets
USER bun

EXPOSE 3838/tcp 3839/udp 3840/tcp 3841/tcp 3842/tcp 3850/udp

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD bun -e 'import dgram from "node:dgram"; const s = dgram.createSocket("udp4"); const t = setTimeout(() => process.exit(1), 2000); s.once("message", (m) => { clearTimeout(t); process.exit(m.toString("hex") === "030002b3" ? 0 : 1); }); const p = process.env.BNB_LOGIN_UDP_PORT ? Number(process.env.BNB_LOGIN_UDP_PORT) : Number(process.env.BNB_LOGIN_PORT ?? 3838) + 1; s.send(Buffer.from([3,0,5,0xa6]), p, "127.0.0.1");'

CMD ["bun", "run", "src/index.ts"]
