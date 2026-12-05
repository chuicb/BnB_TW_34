/**
 * Central configuration for the BnB TW v34 server.
 */

export const PROTOCOL_VERSION = 34; // TW v34 (verified in CA.exe sub_62EE5B)
export const NATION_TW = 8;

export const ENC_KEY_ACCOUNT = 0x11223344;
export const ENC_KEY_PASSWORD = 0x44332211;
export const ENC_STR_KEY_USER = ENC_KEY_ACCOUNT;
export const ENC_STR_KEY_PASS = ENC_KEY_PASSWORD;

export interface ChannelDef {
  id: number;
  name: string;
  /** Server group index in select-server UI. */
  serverGroup: number;
  /** Channel type read by sub_62132B() (e.g. 43 = standard battle, 128 = exchange/chat). */
  channelType: number;
  maxUsers: number;
  minLevel: number;
  maxLevel: number;
  /** Port hosting this channel TCP endpoint. */
  port: number;
  /** True when entering this channel routes directly to CSquareStage (stage 20). */
  isSquare?: boolean;
}

export interface ServerConfig {
  bindHost: string;
  /** Public IPv4 announced to clients in S->C 7 / S->C 278 / S->C 350 / S->C 137 (e.g. "127.0.0.1"). */
  publicIp: string;
  loginPort: number;
  /** Login UDP probe listens on loginPort + 1 (3839 by default). */
  loginUdpPort: number;
  channelPort: number;
  shopPort: number;
  squarePort: number;
  udpRelayPort: number;
  dbPath: string;
  /** Optional directory containing client .ssd files (csysstr.ssd, filterstr.ssd, fxdynimginfo.ssd) for C->S 0 diff sync. */
  assetsDir: string;
  /** Auto-create accounts on first login if unknown (handy for private/dev servers). */
  autoRegister: boolean;
  /** Allow any logged-in account to invoke /lucci, /cash, /notice (default: false, requires accounts.is_gm = 1). */
  enableOpenGmCommands: boolean;
  /** Maximum concurrent TCP connections across all services (0 = unlimited). */
  maxConnections: number;
  /** Maximum concurrent TCP connections allowed from a single client IP (0 = unlimited). */
  maxConnectionsPerIp: number;
  /** Idle TCP session disconnect timeout in ms (0 = disabled). */
  idleTimeoutMs: number;
  /** Seed the default WELCOME2026 coupon on database startup (set false in production if removed). */
  seedWelcomeCoupon: boolean;
  /** Wait timeout (ms) before starting a round if a player stalls without sending C->S 130. */
  matchLoadTimeoutMs: number;
  /** Delay (ms) after match settlement before broadcasting S->C 185 return probe. */
  matchReturnProbeMs: number;
  /** Wait timeout (ms) after S->C 185 probe before forcing return to prepare room. */
  matchForceReturnMs: number;
  /** Minimum password length enforced on new registration, auto-register, and password changes (1..128). */
  minPasswordLength: number;
  /** Argon2id memory cost in KiB for newly hashed passwords (4096..1048576). */
  argon2MemoryKb: number;
  /** Argon2id iteration/time cost for newly hashed passwords (1..20). */
  argon2TimeCost: number;
  /** Enable server-side chat/bubble masking using unmodified `filterstr.ssd` phrases (opt-in; default false). */
  enableChatFilter: boolean;
  motd: string;
  verbose: boolean;
  channels: ChannelDef[];
}

const IPV4_OCTET_RE = /^(?:0|[1-9]\d{0,2})$/;

function parseIpv4Octets(ip: string): [number, number, number, number] {
  const raw = ip.split(".");
  if (raw.length !== 4 || raw.some((p) => !IPV4_OCTET_RE.test(p))) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }
  const parts = raw.map((p) => Number(p));
  if (parts.some((n) => n < 0 || n > 255)) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }
  return [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
}

export function ipv4ToHostU32(ip: string): number {
  const [a, b, c, d] = parseIpv4Octets(ip);
  return (((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
}

export function ipv4ToNetBytes(ip: string): Uint8Array {
  return new Uint8Array(parseIpv4Octets(ip));
}

function parseIntEnv(name: string, fallback: number, min = 0, max = 0x7fffffff): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const loginPort = overrides.loginPort ?? parseIntEnv("BNB_LOGIN_PORT", 3838, 0, 65535);
  const channelPort = overrides.channelPort ?? parseIntEnv("BNB_CHANNEL_PORT", 3840, 0, 65535);
  const shopPort = overrides.shopPort ?? parseIntEnv("BNB_SHOP_PORT", 3841, 0, 65535);
  const squarePort = overrides.squarePort ?? parseIntEnv("BNB_SQUARE_PORT", 3842, 0, 65535);
  const udpRelayPort = overrides.udpRelayPort ?? parseIntEnv("BNB_UDP_RELAY_PORT", 3850, 0, 65535);

  const publicIp = (
    overrides.publicIp ??
    process.env.BNB_PUBLIC_IP ??
    process.env.BNB_PUBLIC_HOST ??
    "127.0.0.1"
  ).trim();
  // Validate eagerly at startup so hostnames fail fast with a clear message (CA.exe wire fields require IPv4).
  ipv4ToHostU32(publicIp);

  return {
    bindHost: overrides.bindHost ?? process.env.BNB_BIND_HOST ?? "0.0.0.0",
    publicIp,
    loginPort,
    loginUdpPort:
      overrides.loginUdpPort ??
      parseIntEnv("BNB_LOGIN_UDP_PORT", loginPort === 0 || loginPort >= 65535 ? 0 : loginPort + 1, 0, 65535),
    channelPort,
    shopPort,
    squarePort,
    udpRelayPort,
    dbPath: overrides.dbPath ?? process.env.BNB_DB_PATH ?? "data/bnb_tw34.db",
    assetsDir: overrides.assetsDir ?? process.env.BNB_ASSETS_DIR ?? "..",
    autoRegister: overrides.autoRegister ?? (process.env.BNB_AUTO_REGISTER ?? "true") !== "false",
    enableOpenGmCommands:
      overrides.enableOpenGmCommands ?? process.env.BNB_OPEN_GM_COMMANDS === "true",
    maxConnections:
      overrides.maxConnections ?? parseIntEnv("BNB_MAX_CONNECTIONS", 2048, 0, 65535),
    maxConnectionsPerIp:
      overrides.maxConnectionsPerIp ?? parseIntEnv("BNB_MAX_CONNECTIONS_PER_IP", 64, 0, 65535),
    idleTimeoutMs:
      overrides.idleTimeoutMs ?? parseIntEnv("BNB_IDLE_TIMEOUT_MS", 0, 0, 86_400_000),
    seedWelcomeCoupon:
      overrides.seedWelcomeCoupon ?? (process.env.BNB_SEED_WELCOME_COUPON ?? "true") !== "false",
    matchLoadTimeoutMs:
      overrides.matchLoadTimeoutMs ?? parseIntEnv("BNB_MATCH_LOAD_TIMEOUT_MS", 30_000, 100, 300_000),
    matchReturnProbeMs:
      overrides.matchReturnProbeMs ?? parseIntEnv("BNB_MATCH_RETURN_PROBE_MS", 6_000, 50, 60_000),
    matchForceReturnMs:
      overrides.matchForceReturnMs ?? parseIntEnv("BNB_MATCH_FORCE_RETURN_MS", 15_000, 100, 300_000),
    minPasswordLength:
      overrides.minPasswordLength ?? parseIntEnv("BNB_MIN_PASSWORD_LEN", 1, 1, 128),
    argon2MemoryKb:
      overrides.argon2MemoryKb ?? parseIntEnv("BNB_ARGON2_MEMORY_KB", 4096, 4096, 1_048_576),
    argon2TimeCost:
      overrides.argon2TimeCost ?? parseIntEnv("BNB_ARGON2_TIME_COST", 1, 1, 20),
    enableChatFilter:
      overrides.enableChatFilter ?? process.env.BNB_ENABLE_CHAT_FILTER === "true",
    motd: overrides.motd ?? process.env.BNB_MOTD ?? "歡迎來到爆爆王 TW v34 伺服器！",
    verbose: overrides.verbose ?? process.env.BNB_VERBOSE === "true",
    channels: overrides.channels ?? [
      {
        id: 1,
        name: "自由頻道 1",
        serverGroup: 0,
        channelType: 1, // Normal 8-slot battle channel (sub_6214B3: allows all maps incl. rookie)
        maxUsers: 500,
        minLevel: 0,
        maxLevel: 999,
        port: channelPort,
      },
      {
        id: 2,
        name: "自由頻道 2",
        serverGroup: 0,
        channelType: 10, // Normal 8-slot battle channel
        maxUsers: 500,
        minLevel: 0,
        maxLevel: 999,
        port: channelPort,
      },
      {
        id: 3,
        name: "激戰頻道 1",
        serverGroup: 0,
        channelType: 43, // 10-slot ladder/team battle channel (sub_62136D: 43..71)
        maxUsers: 300,
        minLevel: 0,
        maxLevel: 999,
        port: channelPort,
      },
      {
        id: 4,
        name: "交易聊天頻道",
        serverGroup: 0,
        channelType: 128, // 12-slot exchange/chat channel (sub_621479)
        maxUsers: 300,
        minLevel: 0,
        maxLevel: 999,
        port: channelPort,
      },
    ],
  };
}
