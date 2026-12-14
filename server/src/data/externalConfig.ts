/**
 * Strict, type-safe loader for optional external JSON server overrides (`BNB_CONFIG_FILE`).
 * Allows customizing MOTD, channels, economy rates/fees, extra shop items, and extra maps
 * without editing TypeScript source files. Fails loudly with descriptive errors on invalid data.
 */

import { readFileCappedSync, MAX_TEXT_FILE_BYTES } from "../util/file.ts";
import { MAX_CLIENT_CHANNELS } from "../codec/channelIdentity.ts";
import { MAX_SQUARE_PLAYER_SLOTS } from "../codec/clientLimits.ts";
import { validateCoupleRingThresholds, validateGuildTierThresholds } from "../codec/structs.ts";
import type {
  ChannelDef,
  EconomyConfig,
  RateLimitConfig,
  SettlementConfig,
  StarterItemDef,
  WelcomeCouponConfig,
} from "../config.ts";
import type { LogFormat } from "../util/logger.ts";
import { isValidIpv4 } from "../util/net.ts";
import {
  MAX_WEIGHTED_POOL_ENTRIES,
  MAX_WEIGHTED_POOL_WEIGHT,
  type MapDef,
  type QuestDef,
  type ShopItemDef,
  type ShopItemRole,
  type ShopPackageEntry,
  type WeightedPoolEntry,
} from "./catalogs.ts";
import { errorMessage } from "../util/error.ts";

const MAX_U32_VAL = 0xffff_ffff;
/**
 * Hard caps on external-catalog array sizes. The 4 MiB `MAX_TEXT_FILE_BYTES` envelope already bounds
 * total JSON size, but nothing per-catalog stopped a config (e.g. generated/automated) from stuffing
 * ~50k entries into one catalog — CPU cost for search/validation/merge and startup work scales with
 * it. TW v34's stock catalogs are ≤ ~2k items (570 stock maps); these bounds leave ample headroom.
 */
export const MAX_EXTRA_SHOP_ITEMS = 4096;
/** Cap for `extraMaps` (570 stock TW v34 maps; headroom for custom maps). */
export const MAX_EXTRA_MAPS = 2048;
/** Cap for `extraPackages` (one entry per package×child pair). */
export const MAX_EXTRA_PACKAGES = 4096;
/** Cap for `extraQuests`. */
export const MAX_EXTRA_QUESTS = 4096;
const UNSAFE_URL_CHAR_RE = /[\x00-\x20\x7f"'`<>|\\^]/;
function assertAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>, path: string): void {
  for (const k of Object.keys(obj)) {
    if (!allowed.has(k)) {
      throw new Error(`Unknown key ${path}.${k}`);
    }
  }
}

const ALLOWED_ROOT_KEYS = new Set([
  "$schema",
  "_comment",
  "server",
  "motd",
  "chargeUrl",
  "channels",
  "economy",
  "settlement",
  "rateLimits",
  "starterItems",
  "extraShopItems",
  "extraMaps",
  "extraPackages",
  "extraQuests",
  "gachaPool",
  "eggPool",
  "guildTierThresholds",
  "welcomeCoupon",
]);

const ALLOWED_WELCOME_COUPON_KEYS = new Set(["code", "itemId", "quantity", "days", "maxUses"]);

/** Non-secret runtime/network/policy fields accepted in optional `root.server` (`metricsToken` & `configFile` are intentionally excluded). */
const ALLOWED_SERVER_KEYS = new Set([
  "bindHost",
  "publicIp",
  "loginPort",
  "loginUdpPort",
  "channelPort",
  "shopPort",
  "squarePort",
  "udpRelayPort",
  "dbPath",
  "assetsDir",
  "autoRegister",
  "enableOpenGmCommands",
  "maxConnections",
  "maxConnectionsPerIp",
  "idleTimeoutMs",
  "maintenanceIntervalMs",
  "orphanReapIntervalMs",
  "seedWelcomeCoupon",
  "matchLoadTimeoutMs",
  "matchReturnProbeMs",
  "matchForceReturnMs",
  "minPasswordLength",
  "argon2MemoryKb",
  "argon2TimeCost",
  "enableChatFilter",
  "strictMapValidation",
  "strictMapTileValidation",
  "strictStartValidation",
  "allowBeanfunAutoLogin",
  "maxLoginsPerIpWindow",
  "logFormat",
  "metricsPort",
  "metricsHost",
  "verbose",
]);

const ALLOWED_ECONOMY_KEYS = new Set([
  "starterLucci",
  "starterCash",
  "megaphoneFee",
  "coupleRingFee",
  "guildCreateFee",
  "guildInitialMemberLimit",
  "guildExpandStep",
  "guildMaxMemberLimit",
  "marketTaxBps",
  "exchangeTaxBps",
  "giftExpireDays",
  "expRate",
  "lucciRate",
  "uncatalogedExtendPrice",
  "uncatalogedExtendDays",
  "uncatalogedSellLucci",
  "gachaCashPrice",
  "qmarkLucciReward",
  "lucciBrickReward",
  "aiBattleReward",
  "maxBrickRewardsPerRound",
  "marketListingDays",
  "expPerLevel",
  "matchTimeLimitSec",
  "maxInventoryItems",
  "stackConsumables",
  "maxRoomsPerChannel",
  "maxMemosPerChar",
  "maxUnclaimedGiftsPerChar",
  "gmMaxGrantAmount",
  "hostIdleWarnMs",
  "hostIdleTransferGraceMs",
  "maxActiveMarketListings",
  "maxGuildPosts",
  "maxGuildRequestsPerGuild",
  "maxGuildRequestsPerChar",
  "maxBasketItems",
  "squarePkMapId",
  "freeRescuesPerRound",
  "voteKickTtlMs",
  "dbBusyTimeoutMs",
]);

const ALLOWED_SETTLEMENT_KEYS = new Set([
  "winExp",
  "drawExp",
  "loseExp",
  "killExp",
  "winLucci",
  "drawLucci",
  "loseLucci",
  "killLucci",
  "guildMatchBonus",
  "winPoints",
  "drawPoints",
  "losePoints",
  "coupleWinPoints",
  "coupleDrawPoints",
  "coupleLosePoints",
  "stageClearKillScore",
  "stageClearNpcScore",
  "stageClearWaveScore",
  "coupleRingThresholds",
]);

const ALLOWED_RATE_LIMIT_KEYS = new Set([
  "loginWindowMs",
  "maxLoginFailsPerIp",
  "maxRegistersPerIp",
  "maxDupChecksPerIp",
  "megaphoneCooldownMs",
  "reportCooldownMs",
  "maxDailyQmarkClaims",
  "qmarkCooldownMs",
  "couponWindowMs",
  "maxCouponsPerWindow",
  "guildInviteTtlMs",
  "squareRoomCooldownMs",
  "chatWindowMs",
  "maxChatPerWindow",
  "socialWindowMs",
  "maxMemosPerWindow",
  "maxInvitesPerWindow",
  "queryWindowMs",
  "maxQueriesPerWindow",
  "maxPasswordChangesPerWindow",
  "maxUdpPacketsPerSec",
  "maxUdpProbePacketsPerSec",
  "maxUdpRelayPeers",
  "udpRelayPeerTtlMs",
  "udpRelayPeerSweepIntervalMs",
  "maxUdpProbeIpTrackers",
  "udpProbeSweepIntervalMs",
  "writeWindowMs",
  "maxWritesPerWindow",
  "squareActionWindowMs",
  "maxSquareActionsPerWindow",
  "roomActionWindowMs",
  "maxRoomActionsPerWindow",
  "battleActionWindowMs",
  "maxBattleActionsPerWindow",
]);

const ALLOWED_CHANNEL_KEYS = new Set([
  "id",
  "name",
  "serverGroup",
  "channelType",
  "tabSlot",
  "maxUsers",
  "community",
  "minLevel",
  "maxLevel",
  "port",
  "isSquare",
]);

const ALLOWED_SHOP_ITEM_KEYS = new Set([
  "itemId",
  "category",
  "name",
  "desc",
  "price",
  "currency",
  "quantity",
  "days",
  "marketable",
  "sellBackLucci",
  "resourceName",
  "attr1",
  "attr2",
  "role",
]);

const ALLOWED_MAP_DEF_KEYS = new Set([
  "id",
  "code",
  "themeType",
  "name",
  "desc",
  "fileName",
  "themeFile",
  "rgbColor",
  "modeFlags",
  "minPlayers",
  "maxPlayers",
  "fxMapIdx",
]);

const ALLOWED_PACKAGE_ENTRY_KEYS = new Set(["packageItemId", "childItemId", "repeatCount", "flags"]);
const ALLOWED_QUEST_DEF_KEYS = new Set([
  "questId",
  "rewardLucci",
  "rewardExp",
  "prereqQuestId",
  "requireAdvance",
  "minStep",
  "minLevel",
  "minMatches",
  "minWins",
]);
const ALLOWED_STARTER_ITEM_KEYS = new Set(["itemId", "quantity"]);
const ALLOWED_WEIGHTED_POOL_ENTRY_KEYS = new Set(["itemId", "weight"]);

const VALID_ROLES = new Set<string>([
  "gacha_ticket",
  "egg_hammer",
  "guild_mark",
  "guild_limit",
  "rename_card",
  "title_ticket",
]);

/** Optional non-secret runtime overrides inside `BNB_CONFIG_FILE` (`overrides > BNB_* env > server.* > defaults`). */
export interface ServerRuntimeConfigOverrides {
  bindHost?: string;
  publicIp?: string;
  loginPort?: number;
  loginUdpPort?: number;
  channelPort?: number;
  shopPort?: number;
  squarePort?: number;
  udpRelayPort?: number;
  dbPath?: string;
  assetsDir?: string;
  autoRegister?: boolean;
  enableOpenGmCommands?: boolean;
  maxConnections?: number;
  maxConnectionsPerIp?: number;
  idleTimeoutMs?: number;
  maintenanceIntervalMs?: number;
  orphanReapIntervalMs?: number;
  seedWelcomeCoupon?: boolean;
  matchLoadTimeoutMs?: number;
  matchReturnProbeMs?: number;
  matchForceReturnMs?: number;
  minPasswordLength?: number;
  argon2MemoryKb?: number;
  argon2TimeCost?: number;
  enableChatFilter?: boolean;
  strictMapValidation?: boolean;
  strictMapTileValidation?: boolean;
  strictStartValidation?: boolean;
  allowBeanfunAutoLogin?: boolean;
  maxLoginsPerIpWindow?: number;
  logFormat?: LogFormat;
  metricsPort?: number;
  metricsHost?: string;
  verbose?: boolean;
}

interface ExternalConfigParseOptions {
  /** When true, caller supplied an explicit channel port (override/env) that takes priority over `server.channelPort` for omitted `channels[].port`. */
  explicitChannelPort?: boolean;
  /** When true, caller supplied an explicit square port (override/env) that takes priority over `server.squarePort` for omitted `channels[].port`. */
  explicitSquarePort?: boolean;
}

interface ExternalConfigData {
  server?: ServerRuntimeConfigOverrides;
  motd?: string;
  chargeUrl?: string;
  channels?: ChannelDef[];
  economy?: Partial<EconomyConfig>;
  settlement?: Partial<SettlementConfig>;
  rateLimits?: Partial<RateLimitConfig>;
  starterItems?: StarterItemDef[];
  extraShopItems?: ShopItemDef[];
  extraMaps?: MapDef[];
  extraPackages?: ShopPackageEntry[];
  extraQuests?: QuestDef[];
  gachaPool?: WeightedPoolEntry[];
  eggPool?: WeightedPoolEntry[];
  guildTierThresholds?: [number, number, number, number];
  welcomeCoupon?: Partial<WelcomeCouponConfig>;
}

/**
 * Validate optional cash charge base URL emitted in S->C 16 / S->C 224 (`dword_91D2C0`).
 * Because CA.exe passes this string to `ShellExecuteA("open", lpFile)`, restrict strictly
 * to empty string or clean `http://` / `https://` URLs with no control/quote/shell chars.
 */
export function validateChargeUrl(raw: string, label = "chargeUrl"): string {
  if (raw === "") return "";
  if (raw.length > 256 || UNSAFE_URL_CHAR_RE.test(raw)) {
    throw new Error(`${label} must be empty or a safe http(s) URL (max 256 chars, no whitespace/quotes/shell chars)`);
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${label} is not a valid URL: ${raw}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${label} must use http:// or https:// protocol`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} must not contain embedded credentials (user:password@host)`);
  }
  return raw;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function readInt(obj: Record<string, unknown>, key: string, min: number, max: number, path: string): number {
  const v = obj[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${path}.${key} must be an integer in [${min}, ${max}]`);
  }
  return v;
}

function readOptInt(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  path: string,
): number | undefined {
  if (obj[key] === undefined) return undefined;
  return readInt(obj, key, min, max, path);
}

function readOptNum(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  path: string,
): number | undefined {
  const v = obj[key];
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
    throw new Error(`${path}.${key} must be a finite number in [${min}, ${max}]`);
  }
  return v;
}

function readStr(obj: Record<string, unknown>, key: string, maxLen: number, allowEmpty: boolean, path: string): string {
  const v = obj[key];
  if (typeof v !== "string" || (!allowEmpty && v.trim().length === 0) || v.length > maxLen) {
    throw new Error(`${path}.${key} must be a string (len ${allowEmpty ? 0 : 1}..${maxLen})`);
  }
  if (/[\x00-\x1f\x7f]/.test(v)) {
    throw new Error(`${path}.${key} must not contain ASCII control characters`);
  }
  return v;
}

function readOptBool(obj: Record<string, unknown>, key: string, path: string): boolean | undefined {
  const v = obj[key];
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") {
    throw new Error(`${path}.${key} must be a boolean`);
  }
  return v;
}

function readOptCleanStr(obj: Record<string, unknown>, key: string, maxLen: number, path: string): string | undefined {
  const v = obj[key];
  if (v === undefined) return undefined;
  if (typeof v !== "string") {
    throw new Error(`${path}.${key} must be a string`);
  }
  const trimmed = v.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error(`${path}.${key} must be a non-empty string without control chars (len 1..${maxLen})`);
  }
  return trimmed;
}

/** Maps each whitelisted `root.server.*` key to its overriding `BNB_*` environment variable name(s). */
export const SERVER_KEY_TO_ENV: Readonly<Record<keyof ServerRuntimeConfigOverrides, readonly string[]>> = {
  bindHost: ["BNB_BIND_HOST"],
  publicIp: ["BNB_PUBLIC_IP", "BNB_PUBLIC_HOST"],
  loginPort: ["BNB_LOGIN_PORT"],
  loginUdpPort: ["BNB_LOGIN_UDP_PORT"],
  channelPort: ["BNB_CHANNEL_PORT"],
  shopPort: ["BNB_SHOP_PORT"],
  squarePort: ["BNB_SQUARE_PORT"],
  udpRelayPort: ["BNB_UDP_RELAY_PORT"],
  dbPath: ["BNB_DB_PATH"],
  assetsDir: ["BNB_ASSETS_DIR"],
  autoRegister: ["BNB_AUTO_REGISTER"],
  enableOpenGmCommands: ["BNB_OPEN_GM_COMMANDS"],
  maxConnections: ["BNB_MAX_CONNECTIONS"],
  maxConnectionsPerIp: ["BNB_MAX_CONNECTIONS_PER_IP"],
  idleTimeoutMs: ["BNB_IDLE_TIMEOUT_MS"],
  maintenanceIntervalMs: ["BNB_MAINTENANCE_INTERVAL_MS"],
  orphanReapIntervalMs: ["BNB_ORPHAN_REAP_INTERVAL_MS"],
  seedWelcomeCoupon: ["BNB_SEED_WELCOME_COUPON"],
  matchLoadTimeoutMs: ["BNB_MATCH_LOAD_TIMEOUT_MS"],
  matchReturnProbeMs: ["BNB_MATCH_RETURN_PROBE_MS"],
  matchForceReturnMs: ["BNB_MATCH_FORCE_RETURN_MS"],
  minPasswordLength: ["BNB_MIN_PASSWORD_LEN"],
  argon2MemoryKb: ["BNB_ARGON2_MEMORY_KB"],
  argon2TimeCost: ["BNB_ARGON2_TIME_COST"],
  enableChatFilter: ["BNB_ENABLE_CHAT_FILTER"],
  strictMapValidation: ["BNB_STRICT_MAP_VALIDATION"],
  strictMapTileValidation: ["BNB_STRICT_MAP_TILE_VALIDATION"],
  strictStartValidation: ["BNB_STRICT_START_VALIDATION"],
  allowBeanfunAutoLogin: ["BNB_ALLOW_BEANFUN_AUTO_LOGIN"],
  maxLoginsPerIpWindow: ["BNB_MAX_LOGINS_PER_IP_WINDOW"],
  logFormat: ["BNB_LOG_FORMAT"],
  metricsPort: ["BNB_METRICS_PORT"],
  metricsHost: ["BNB_METRICS_HOST"],
  verbose: ["BNB_VERBOSE"],
};

function parseServerRuntime(raw: unknown): ServerRuntimeConfigOverrides {
  if (!isRecord(raw)) throw new Error("root.server must be an object");
  assertAllowedKeys(raw, ALLOWED_SERVER_KEYS, "server");
  const srv: ServerRuntimeConfigOverrides = {};
  const bindHost = readOptCleanStr(raw, "bindHost", 255, "server");
  const publicIp = readOptCleanStr(raw, "publicIp", 64, "server");
  if (publicIp !== undefined && !isValidIpv4(publicIp)) {
    throw new Error(`server.publicIp must be a valid IPv4 address (got ${JSON.stringify(publicIp)})`);
  }
  const loginPort = readOptInt(raw, "loginPort", 0, 65535, "server");
  const loginUdpPort = readOptInt(raw, "loginUdpPort", 0, 65535, "server");
  const channelPort = readOptInt(raw, "channelPort", 0, 65535, "server");
  const shopPort = readOptInt(raw, "shopPort", 0, 65535, "server");
  const squarePort = readOptInt(raw, "squarePort", 0, 65535, "server");
  const udpRelayPort = readOptInt(raw, "udpRelayPort", 0, 65535, "server");
  const dbPath = readOptCleanStr(raw, "dbPath", 512, "server");
  const assetsDir = readOptCleanStr(raw, "assetsDir", 512, "server");
  const autoRegister = readOptBool(raw, "autoRegister", "server");
  const enableOpenGmCommands = readOptBool(raw, "enableOpenGmCommands", "server");
  const maxConnections = readOptInt(raw, "maxConnections", 0, 65535, "server");
  const maxConnectionsPerIp = readOptInt(raw, "maxConnectionsPerIp", 0, 65535, "server");
  const idleTimeoutMs = readOptInt(raw, "idleTimeoutMs", 0, 86_400_000, "server");
  const maintenanceIntervalMs = readOptInt(raw, "maintenanceIntervalMs", 0, 86_400_000, "server");
  const orphanReapIntervalMs = readOptInt(raw, "orphanReapIntervalMs", 0, 86_400_000, "server");
  const seedWelcomeCoupon = readOptBool(raw, "seedWelcomeCoupon", "server");
  const matchLoadTimeoutMs = readOptInt(raw, "matchLoadTimeoutMs", 100, 300_000, "server");
  const matchReturnProbeMs = readOptInt(raw, "matchReturnProbeMs", 50, 60_000, "server");
  const matchForceReturnMs = readOptInt(raw, "matchForceReturnMs", 100, 300_000, "server");
  const minPasswordLength = readOptInt(raw, "minPasswordLength", 1, 128, "server");
  const argon2MemoryKb = readOptInt(raw, "argon2MemoryKb", 4096, 1_048_576, "server");
  const argon2TimeCost = readOptInt(raw, "argon2TimeCost", 1, 20, "server");
  const enableChatFilter = readOptBool(raw, "enableChatFilter", "server");
  const strictMapValidation = readOptBool(raw, "strictMapValidation", "server");
  const strictMapTileValidation = readOptBool(raw, "strictMapTileValidation", "server");
  const strictStartValidation = readOptBool(raw, "strictStartValidation", "server");
  const allowBeanfunAutoLogin = readOptBool(raw, "allowBeanfunAutoLogin", "server");
  const maxLoginsPerIpWindow = readOptInt(raw, "maxLoginsPerIpWindow", 0, 100_000, "server");
  const metricsPort = readOptInt(raw, "metricsPort", -1, 65535, "server");
  const metricsHost = readOptCleanStr(raw, "metricsHost", 255, "server");
  const verbose = readOptBool(raw, "verbose", "server");
  if (raw.logFormat !== undefined) {
    if (raw.logFormat !== "text" && raw.logFormat !== "json") {
      throw new Error('server.logFormat must be "text" or "json"');
    }
    srv.logFormat = raw.logFormat;
  }
  if (bindHost !== undefined) srv.bindHost = bindHost;
  if (publicIp !== undefined) srv.publicIp = publicIp;
  if (loginPort !== undefined) srv.loginPort = loginPort;
  if (loginUdpPort !== undefined) srv.loginUdpPort = loginUdpPort;
  if (channelPort !== undefined) srv.channelPort = channelPort;
  if (shopPort !== undefined) srv.shopPort = shopPort;
  if (squarePort !== undefined) srv.squarePort = squarePort;
  if (udpRelayPort !== undefined) srv.udpRelayPort = udpRelayPort;
  if (dbPath !== undefined) srv.dbPath = dbPath;
  if (assetsDir !== undefined) srv.assetsDir = assetsDir;
  if (autoRegister !== undefined) srv.autoRegister = autoRegister;
  if (enableOpenGmCommands !== undefined) srv.enableOpenGmCommands = enableOpenGmCommands;
  if (maxConnections !== undefined) srv.maxConnections = maxConnections;
  if (maxConnectionsPerIp !== undefined) srv.maxConnectionsPerIp = maxConnectionsPerIp;
  if (idleTimeoutMs !== undefined) srv.idleTimeoutMs = idleTimeoutMs;
  if (maintenanceIntervalMs !== undefined) srv.maintenanceIntervalMs = maintenanceIntervalMs;
  if (orphanReapIntervalMs !== undefined) srv.orphanReapIntervalMs = orphanReapIntervalMs;
  if (seedWelcomeCoupon !== undefined) srv.seedWelcomeCoupon = seedWelcomeCoupon;
  if (matchLoadTimeoutMs !== undefined) srv.matchLoadTimeoutMs = matchLoadTimeoutMs;
  if (matchReturnProbeMs !== undefined) srv.matchReturnProbeMs = matchReturnProbeMs;
  if (matchForceReturnMs !== undefined) srv.matchForceReturnMs = matchForceReturnMs;
  if (minPasswordLength !== undefined) srv.minPasswordLength = minPasswordLength;
  if (argon2MemoryKb !== undefined) srv.argon2MemoryKb = argon2MemoryKb;
  if (argon2TimeCost !== undefined) srv.argon2TimeCost = argon2TimeCost;
  if (enableChatFilter !== undefined) srv.enableChatFilter = enableChatFilter;
  if (strictMapValidation !== undefined) srv.strictMapValidation = strictMapValidation;
  if (strictMapTileValidation !== undefined) srv.strictMapTileValidation = strictMapTileValidation;
  if (strictStartValidation !== undefined) srv.strictStartValidation = strictStartValidation;
  if (allowBeanfunAutoLogin !== undefined) srv.allowBeanfunAutoLogin = allowBeanfunAutoLogin;
  if (maxLoginsPerIpWindow !== undefined) srv.maxLoginsPerIpWindow = maxLoginsPerIpWindow;
  if (metricsPort !== undefined) srv.metricsPort = metricsPort;
  if (metricsHost !== undefined) srv.metricsHost = metricsHost;
  if (verbose !== undefined) srv.verbose = verbose;
  return srv;
}

function parseChannel(raw: unknown, idx: number, defaultChannelPort: number, defaultSquarePort: number): ChannelDef {
  const p = `channels[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${p} must be an object`);
  assertAllowedKeys(raw, ALLOWED_CHANNEL_KEYS, p);
  if (raw.isSquare !== undefined && typeof raw.isSquare !== "boolean") {
    throw new Error(`${p}.isSquare must be boolean`);
  }
  const isSquare = raw.isSquare;
  const minLevel = readInt(raw, "minLevel", 0, 999, p);
  const maxLevel = readInt(raw, "maxLevel", minLevel, 999, p);
  const tabSlot = readOptInt(raw, "tabSlot", 0, 4, p);
  const community = readOptInt(raw, "community", 0, 65535, p);
  const port =
    raw.port === undefined
      ? isSquare
        ? defaultSquarePort
        : defaultChannelPort
      : readInt(raw, "port", 0, 65535, p);
  return {
    id: readInt(raw, "id", 1, 65535, p),
    name: readStr(raw, "name", 64, false, p),
    // TW v34: enterable cells require stored selection group 18 (client remaps 18 -> 10 on the wire).
    serverGroup: readOptInt(raw, "serverGroup", 0, 255, p) ?? 18,
    channelType: readInt(raw, "channelType", 0, 255, p),
    ...(tabSlot !== undefined ? { tabSlot } : {}),
    ...(community !== undefined ? { community } : {}),
    maxUsers: readInt(raw, "maxUsers", 1, isSquare ? MAX_SQUARE_PLAYER_SLOTS : 65535, p),
    minLevel,
    maxLevel,
    port,
    ...(isSquare !== undefined ? { isSquare } : {}),
  };
}

function parseShopItem(raw: unknown, idx: number): ShopItemDef {
  const p = `extraShopItems[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${p} must be an object`);
  assertAllowedKeys(raw, ALLOWED_SHOP_ITEM_KEYS, p);
  const currency = raw.currency;
  if (currency !== "lucci" && currency !== "cash") {
    throw new Error(`${p}.currency must be "lucci" or "cash"`);
  }
  let role: ShopItemRole | undefined;
  if (raw.role !== undefined) {
    if (typeof raw.role !== "string" || !VALID_ROLES.has(raw.role)) {
      throw new Error(`${p}.role must be one of ${[...VALID_ROLES].join(", ")}`);
    }
    role = raw.role as ShopItemRole;
  }
  const resourceName =
    raw.resourceName === undefined ? undefined : readStr(raw, "resourceName", 128, false, p);
  const attr1 = readOptInt(raw, "attr1", 0, MAX_U32_VAL, p);
  const attr2 = readOptInt(raw, "attr2", 0, MAX_U32_VAL, p);
  const marketable = raw.marketable === undefined ? true : raw.marketable;
  if (typeof marketable !== "boolean") throw new Error(`${p}.marketable must be boolean`);
  return {
    itemId: readInt(raw, "itemId", 1, MAX_U32_VAL, p),
    category: readInt(raw, "category", 0, 255, p),
    name: readStr(raw, "name", 64, false, p),
    desc: raw.desc === undefined ? "" : readStr(raw, "desc", 256, true, p),
    price: readInt(raw, "price", 0, MAX_U32_VAL, p),
    currency,
    quantity: readOptInt(raw, "quantity", 1, 65535, p) ?? 1,
    days: readOptInt(raw, "days", 0, 36500, p) ?? 0,
    marketable,
    sellBackLucci: readOptInt(raw, "sellBackLucci", 0, MAX_U32_VAL, p) ?? 0,
    ...(resourceName !== undefined ? { resourceName } : {}),
    ...(attr1 !== undefined ? { attr1 } : {}),
    ...(attr2 !== undefined ? { attr2 } : {}),
    ...(role !== undefined ? { role } : {}),
  };
}

function parseMapDef(raw: unknown, idx: number): MapDef {
  const p = `extraMaps[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${p} must be an object`);
  assertAllowedKeys(raw, ALLOWED_MAP_DEF_KEYS, p);
  // NOTE: `themeType` is a client *visibility tier* (S->C 206 entry offset +4), NOT the graphic
  // theme (that is `themeFile`). The TW v34 client lists an entry only when it equals the
  // account-permission bucket (`sub_50BADE`; 0 for normal accounts) — a non-zero value hides the
  // map from normal accounts entirely. Keep the default 0 unless you deliberately want a hidden map.
  const minPlayers = readInt(raw, "minPlayers", 1, 10, p);
  const maxPlayers = readInt(raw, "maxPlayers", minPlayers, 10, p);
  return {
    id: readInt(raw, "id", 1, MAX_U32_VAL, p),
    code: readInt(raw, "code", 0, 65535, p),
    themeType: readInt(raw, "themeType", 0, 255, p),
    name: readStr(raw, "name", 64, false, p),
    desc: raw.desc === undefined ? "" : readStr(raw, "desc", 256, true, p),
    fileName: readStr(raw, "fileName", 128, false, p),
    themeFile: readStr(raw, "themeFile", 128, false, p),
    rgbColor: readOptInt(raw, "rgbColor", 0, 0xffffff, p) ?? 0xffffff,
    modeFlags: readOptInt(raw, "modeFlags", 0, MAX_U32_VAL, p) ?? 1,
    minPlayers,
    maxPlayers,
    ...(readOptInt(raw, "fxMapIdx", 0, 65535, p) !== undefined
      ? { fxMapIdx: readOptInt(raw, "fxMapIdx", 0, 65535, p) }
      : {}),
  };
}

function parsePackageEntry(raw: unknown, idx: number): ShopPackageEntry {
  const p = `extraPackages[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${p} must be an object`);
  assertAllowedKeys(raw, ALLOWED_PACKAGE_ENTRY_KEYS, p);
  const packageItemId = readInt(raw, "packageItemId", 1, MAX_U32_VAL, p);
  const childItemId = readInt(raw, "childItemId", 1, MAX_U32_VAL, p);
  if (packageItemId === childItemId) {
    throw new Error(`${p}: packageItemId and childItemId cannot be identical (${packageItemId})`);
  }
  const repeatCount = readOptInt(raw, "repeatCount", 1, 99, p) ?? 1;
  const flags = readOptInt(raw, "flags", 0, MAX_U32_VAL, p) ?? 0;
  return { packageItemId, childItemId, repeatCount, flags };
}

function parseQuestDef(raw: unknown, idx: number): QuestDef {
  const p = `extraQuests[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${p} must be an object`);
  assertAllowedKeys(raw, ALLOWED_QUEST_DEF_KEYS, p);
  if (raw.requireAdvance !== undefined && typeof raw.requireAdvance !== "boolean") {
    throw new Error(`${p}.requireAdvance must be boolean`);
  }
  const prereqQuestId = readOptInt(raw, "prereqQuestId", 1, MAX_U32_VAL, p);
  const minStep = readOptInt(raw, "minStep", 0, MAX_U32_VAL, p);
  const minLevel = readOptInt(raw, "minLevel", 1, 999, p);
  const minMatches = readOptInt(raw, "minMatches", 0, MAX_U32_VAL, p);
  const minWins = readOptInt(raw, "minWins", 0, MAX_U32_VAL, p);
  const def: QuestDef = {
    questId: readInt(raw, "questId", 1, MAX_U32_VAL, p),
    rewardLucci: readInt(raw, "rewardLucci", 0, MAX_U32_VAL, p),
    rewardExp: readOptInt(raw, "rewardExp", 0, MAX_U32_VAL, p) ?? 0,
  };
  if (prereqQuestId !== undefined) {
    if (prereqQuestId === def.questId) {
      throw new Error(`${p}.prereqQuestId cannot reference itself (${def.questId})`);
    }
    def.prereqQuestId = prereqQuestId;
  }
  if (raw.requireAdvance !== undefined) def.requireAdvance = raw.requireAdvance;
  if (minStep !== undefined) def.minStep = minStep;
  if (minLevel !== undefined) def.minLevel = minLevel;
  if (minMatches !== undefined) def.minMatches = minMatches;
  if (minWins !== undefined) def.minWins = minWins;
  return def;
}

function parseWeightedPool(raw: unknown, fieldName: "gachaPool" | "eggPool"): WeightedPoolEntry[] {
  if (!Array.isArray(raw)) throw new Error(`root.${fieldName} must be an array`);
  if (raw.length > MAX_WEIGHTED_POOL_ENTRIES) {
    throw new Error(`root.${fieldName} exceeds max entries (${MAX_WEIGHTED_POOL_ENTRIES})`);
  }
  const seen = new Set<number>();
  return raw.map((entry, i) => {
    const p = `${fieldName}[${i}]`;
    if (!isRecord(entry)) throw new Error(`${p} must be an object`);
    assertAllowedKeys(entry, ALLOWED_WEIGHTED_POOL_ENTRY_KEYS, p);
    const itemId = readInt(entry, "itemId", 1, MAX_U32_VAL, p);
    const weight = readInt(entry, "weight", 1, MAX_WEIGHTED_POOL_WEIGHT, p);
    if (seen.has(itemId)) {
      throw new Error(`Duplicate itemId ${itemId} in root.${fieldName}`);
    }
    seen.add(itemId);
    return { itemId, weight };
  });
}

export function parseExternalConfigJson(
  jsonText: string,
  defaultChannelPort: number,
  defaultSquarePort: number,
  opts?: ExternalConfigParseOptions,
): ExternalConfigData {
  let root: unknown;
  try {
    root = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Invalid JSON in external config file: ${errorMessage(err)}`);
  }
  if (!isRecord(root)) {
    throw new Error("External config root must be a JSON object");
  }
  assertAllowedKeys(root, ALLOWED_ROOT_KEYS, "root");

  const out: ExternalConfigData = {};
  if (root.server !== undefined) {
    out.server = parseServerRuntime(root.server);
  }
  const effChannelPort = opts?.explicitChannelPort ? defaultChannelPort : (out.server?.channelPort ?? defaultChannelPort);
  const effSquarePort = opts?.explicitSquarePort ? defaultSquarePort : (out.server?.squarePort ?? defaultSquarePort);
  if (root.motd !== undefined) {
    out.motd = readStr(root, "motd", 240, true, "root");
  }
  if (root.chargeUrl !== undefined) {
    if (typeof root.chargeUrl !== "string") {
      throw new Error("root.chargeUrl must be a string");
    }
    out.chargeUrl = validateChargeUrl(root.chargeUrl, "root.chargeUrl");
  }
  if (root.channels !== undefined) {
    if (!Array.isArray(root.channels) || root.channels.length === 0) {
      throw new Error("root.channels must be a non-empty array");
    }
    if (root.channels.length > MAX_CLIENT_CHANNELS) {
      throw new Error(`root.channels exceeds client limit of ${MAX_CLIENT_CHANNELS}`);
    }
    const seenIds = new Set<number>();
    out.channels = root.channels.map((ch, i) => {
      const parsed = parseChannel(ch, i, effChannelPort, effSquarePort);
      if (seenIds.has(parsed.id)) {
        throw new Error(`Duplicate channel id ${parsed.id} in root.channels`);
      }
      seenIds.add(parsed.id);
      return parsed;
    });
  }
  if (root.economy !== undefined) {
    if (!isRecord(root.economy)) throw new Error("root.economy must be an object");
    assertAllowedKeys(root.economy, ALLOWED_ECONOMY_KEYS, "economy");
    const econ: Partial<EconomyConfig> = {};
    const sl = readOptInt(root.economy, "starterLucci", 0, MAX_U32_VAL, "economy");
    const sc = readOptInt(root.economy, "starterCash", 0, MAX_U32_VAL, "economy");
    const mf = readOptInt(root.economy, "megaphoneFee", 0, MAX_U32_VAL, "economy");
    const cf = readOptInt(root.economy, "coupleRingFee", 0, MAX_U32_VAL, "economy");
    const gf = readOptInt(root.economy, "guildCreateFee", 0, MAX_U32_VAL, "economy");
    if ("aiBattleReward" in root.economy && root.economy.aiBattleReward !== undefined) {
      const arRaw = root.economy.aiBattleReward;
      if (!isRecord(arRaw)) throw new Error("economy.aiBattleReward must be an object");
      econ.aiBattleReward = {
        itemId: readInt(arRaw, "itemId", 1, MAX_U32_VAL, "economy.aiBattleReward"),
        quantity: readInt(arRaw, "quantity", 1, MAX_U32_VAL, "economy.aiBattleReward"),
        days: readInt(arRaw, "days", 0, 36500, "economy.aiBattleReward"),
      };
    }
    const gil = readOptInt(root.economy, "guildInitialMemberLimit", 1, 500, "economy");
    const ges = readOptInt(root.economy, "guildExpandStep", 1, 100, "economy");
    const gml = readOptInt(root.economy, "guildMaxMemberLimit", 1, 500, "economy");
    const effectiveInit = gil ?? 50;
    const effectiveMax = gml ?? 100;
    if (effectiveMax < effectiveInit) {
      throw new Error(`economy.guildMaxMemberLimit must be >= ${effectiveInit} (got ${effectiveMax})`);
    }
    const mt = readOptInt(root.economy, "marketTaxBps", 0, 5000, "economy");
    const et = readOptInt(root.economy, "exchangeTaxBps", 0, 5000, "economy");
    const ge = readOptInt(root.economy, "giftExpireDays", 0, 3650, "economy");
    const er = readOptNum(root.economy, "expRate", 0.1, 100, "economy");
    const lr = readOptNum(root.economy, "lucciRate", 0.1, 100, "economy");
    const uep = readOptInt(root.economy, "uncatalogedExtendPrice", 0, MAX_U32_VAL, "economy");
    const ued = readOptInt(root.economy, "uncatalogedExtendDays", 1, 3650, "economy");
    const usl = readOptInt(root.economy, "uncatalogedSellLucci", 0, MAX_U32_VAL, "economy");
    const gcp = readOptInt(root.economy, "gachaCashPrice", 0, MAX_U32_VAL, "economy");
    const qlr = readOptInt(root.economy, "qmarkLucciReward", 0, MAX_U32_VAL, "economy");
    const lbr = readOptInt(root.economy, "lucciBrickReward", 0, MAX_U32_VAL, "economy");
    const mbr = readOptInt(root.economy, "maxBrickRewardsPerRound", 0, 512, "economy");
    const mld = readOptInt(root.economy, "marketListingDays", 1, 365, "economy");
    const epl = readOptInt(root.economy, "expPerLevel", 100, 1_000_000, "economy");
    const mtl = readOptInt(root.economy, "matchTimeLimitSec", 30, 3600, "economy");
    const mii = readOptInt(root.economy, "maxInventoryItems", 1, 5_000, "economy");
    const stc = readOptBool(root.economy, "stackConsumables", "economy");
    const mrpc = readOptInt(root.economy, "maxRoomsPerChannel", 1, 255, "economy");
    const mmpc = readOptInt(root.economy, "maxMemosPerChar", 1, 10_000, "economy");
    const mugc = readOptInt(root.economy, "maxUnclaimedGiftsPerChar", 1, 255, "economy");
    const gmga = readOptInt(root.economy, "gmMaxGrantAmount", 0, MAX_U32_VAL, "economy");
    const hiwm = readOptInt(root.economy, "hostIdleWarnMs", 0, 3_600_000, "economy");
    const hitg = readOptInt(root.economy, "hostIdleTransferGraceMs", 1_000, 3_600_000, "economy");
    const maml = readOptInt(root.economy, "maxActiveMarketListings", 1, 500, "economy");
    const mgp = readOptInt(root.economy, "maxGuildPosts", 1, 10_000, "economy");
    const mgrg = readOptInt(root.economy, "maxGuildRequestsPerGuild", 1, 10_000, "economy");
    const mgrc = readOptInt(root.economy, "maxGuildRequestsPerChar", 1, 500, "economy");
    const mbi = readOptInt(root.economy, "maxBasketItems", 1, 128, "economy");
    const spm = readOptInt(root.economy, "squarePkMapId", 1, MAX_U32_VAL, "economy");
    const frr = readOptInt(root.economy, "freeRescuesPerRound", 0, 255, "economy");
    const vkt = readOptInt(root.economy, "voteKickTtlMs", 5_000, 300_000, "economy");
    const dbt = readOptInt(root.economy, "dbBusyTimeoutMs", 100, 60_000, "economy");
    if (sl !== undefined) econ.starterLucci = sl;
    if (sc !== undefined) econ.starterCash = sc;
    if (mf !== undefined) econ.megaphoneFee = mf;
    if (cf !== undefined) econ.coupleRingFee = cf;
    if (gf !== undefined) econ.guildCreateFee = gf;
    if (gil !== undefined) econ.guildInitialMemberLimit = gil;
    if (ges !== undefined) econ.guildExpandStep = ges;
    if (gml !== undefined) econ.guildMaxMemberLimit = gml;
    if (mt !== undefined) econ.marketTaxBps = mt;
    if (et !== undefined) econ.exchangeTaxBps = et;
    if (ge !== undefined) econ.giftExpireDays = ge;
    if (er !== undefined) econ.expRate = er;
    if (lr !== undefined) econ.lucciRate = lr;
    if (uep !== undefined) econ.uncatalogedExtendPrice = uep;
    if (ued !== undefined) econ.uncatalogedExtendDays = ued;
    if (usl !== undefined) econ.uncatalogedSellLucci = usl;
    if (gcp !== undefined) econ.gachaCashPrice = gcp;
    if (qlr !== undefined) econ.qmarkLucciReward = qlr;
    if (lbr !== undefined) econ.lucciBrickReward = lbr;
    if (mbr !== undefined) econ.maxBrickRewardsPerRound = mbr;
    if (mld !== undefined) econ.marketListingDays = mld;
    if (epl !== undefined) econ.expPerLevel = epl;
    if (mtl !== undefined) econ.matchTimeLimitSec = mtl;
    if (mii !== undefined) econ.maxInventoryItems = mii;
    if (stc !== undefined) econ.stackConsumables = stc;
    if (mrpc !== undefined) econ.maxRoomsPerChannel = mrpc;
    if (mmpc !== undefined) econ.maxMemosPerChar = mmpc;
    if (mugc !== undefined) econ.maxUnclaimedGiftsPerChar = mugc;
    if (gmga !== undefined) econ.gmMaxGrantAmount = gmga;
    if (hiwm !== undefined) econ.hostIdleWarnMs = hiwm;
    if (hitg !== undefined) econ.hostIdleTransferGraceMs = hitg;
    if (maml !== undefined) econ.maxActiveMarketListings = maml;
    if (mgp !== undefined) econ.maxGuildPosts = mgp;
    if (mgrg !== undefined) econ.maxGuildRequestsPerGuild = mgrg;
    if (mgrc !== undefined) econ.maxGuildRequestsPerChar = mgrc;
    if (mbi !== undefined) econ.maxBasketItems = mbi;
    if (spm !== undefined) econ.squarePkMapId = spm;
    if (frr !== undefined) econ.freeRescuesPerRound = frr;
    if (vkt !== undefined) econ.voteKickTtlMs = vkt;
    if (dbt !== undefined) econ.dbBusyTimeoutMs = dbt;
    out.economy = econ;
  }
  if (root.settlement !== undefined) {
    if (!isRecord(root.settlement)) throw new Error("root.settlement must be an object");
    assertAllowedKeys(root.settlement, ALLOWED_SETTLEMENT_KEYS, "settlement");
    const st: Partial<SettlementConfig> = {};
    const we = readOptInt(root.settlement, "winExp", 0, 100_000, "settlement");
    const de = readOptInt(root.settlement, "drawExp", 0, 100_000, "settlement");
    const le = readOptInt(root.settlement, "loseExp", 0, 100_000, "settlement");
    const ke = readOptInt(root.settlement, "killExp", 0, 100_000, "settlement");
    const wl = readOptInt(root.settlement, "winLucci", 0, 1_000_000, "settlement");
    const dl = readOptInt(root.settlement, "drawLucci", 0, 1_000_000, "settlement");
    const ll = readOptInt(root.settlement, "loseLucci", 0, 1_000_000, "settlement");
    const kl = readOptInt(root.settlement, "killLucci", 0, 1_000_000, "settlement");
    const gb = readOptInt(root.settlement, "guildMatchBonus", 0, 255, "settlement");
    const wp = readOptInt(root.settlement, "winPoints", 0, 10_000, "settlement");
    const dp = readOptInt(root.settlement, "drawPoints", 0, 10_000, "settlement");
    const lp = readOptInt(root.settlement, "losePoints", 0, 10_000, "settlement");
    const cwp = readOptInt(root.settlement, "coupleWinPoints", 0, 10_000, "settlement");
    const cdp = readOptInt(root.settlement, "coupleDrawPoints", 0, 10_000, "settlement");
    const clp = readOptInt(root.settlement, "coupleLosePoints", 0, 10_000, "settlement");
    const sck = readOptInt(root.settlement, "stageClearKillScore", 0, 1_000_000, "settlement");
    const scn = readOptInt(root.settlement, "stageClearNpcScore", 0, 1_000_000, "settlement");
    const scw = readOptInt(root.settlement, "stageClearWaveScore", 0, 1_000_000, "settlement");
    if (we !== undefined) st.winExp = we;
    if (de !== undefined) st.drawExp = de;
    if (le !== undefined) st.loseExp = le;
    if (ke !== undefined) st.killExp = ke;
    if (wl !== undefined) st.winLucci = wl;
    if (dl !== undefined) st.drawLucci = dl;
    if (ll !== undefined) st.loseLucci = ll;
    if (kl !== undefined) st.killLucci = kl;
    if (gb !== undefined) st.guildMatchBonus = gb;
    if (wp !== undefined) st.winPoints = wp;
    if (dp !== undefined) st.drawPoints = dp;
    if (lp !== undefined) st.losePoints = lp;
    if (cwp !== undefined) st.coupleWinPoints = cwp;
    if (cdp !== undefined) st.coupleDrawPoints = cdp;
    if (clp !== undefined) st.coupleLosePoints = clp;
    if (sck !== undefined) st.stageClearKillScore = sck;
    if (scn !== undefined) st.stageClearNpcScore = scn;
    if (scw !== undefined) st.stageClearWaveScore = scw;
    if (root.settlement.coupleRingThresholds !== undefined) {
      st.coupleRingThresholds = validateCoupleRingThresholds(
        root.settlement.coupleRingThresholds,
        "settlement.coupleRingThresholds",
      );
    }
    out.settlement = st;
  }
  if (root.rateLimits !== undefined) {
    if (!isRecord(root.rateLimits)) throw new Error("root.rateLimits must be an object");
    assertAllowedKeys(root.rateLimits, ALLOWED_RATE_LIMIT_KEYS, "rateLimits");
    const rl: Partial<RateLimitConfig> = {};
    const lwm = readOptInt(root.rateLimits, "loginWindowMs", 1_000, 3_600_000, "rateLimits");
    const mlf = readOptInt(root.rateLimits, "maxLoginFailsPerIp", 1, 10_000, "rateLimits");
    const mrg = readOptInt(root.rateLimits, "maxRegistersPerIp", 1, 10_000, "rateLimits");
    const mdc = readOptInt(root.rateLimits, "maxDupChecksPerIp", 1, 10_000, "rateLimits");
    const mgc = readOptInt(root.rateLimits, "megaphoneCooldownMs", 0, 3_600_000, "rateLimits");
    const rpc = readOptInt(root.rateLimits, "reportCooldownMs", 0, 3_600_000, "rateLimits");
    const mdq = readOptInt(root.rateLimits, "maxDailyQmarkClaims", 1, 10_000, "rateLimits");
    const qmc = readOptInt(root.rateLimits, "qmarkCooldownMs", 0, 3_600_000, "rateLimits");
    const cwm = readOptInt(root.rateLimits, "couponWindowMs", 1_000, 3_600_000, "rateLimits");
    const mcp = readOptInt(root.rateLimits, "maxCouponsPerWindow", 1, 1_000, "rateLimits");
    const git = readOptInt(root.rateLimits, "guildInviteTtlMs", 5_000, 86_400_000, "rateLimits");
    const src = readOptInt(root.rateLimits, "squareRoomCooldownMs", 0, 3_600_000, "rateLimits");
    const chw = readOptInt(root.rateLimits, "chatWindowMs", 1_000, 3_600_000, "rateLimits");
    const mch = readOptInt(root.rateLimits, "maxChatPerWindow", 0, 10_000, "rateLimits");
    const scw = readOptInt(root.rateLimits, "socialWindowMs", 1_000, 3_600_000, "rateLimits");
    const mmw = readOptInt(root.rateLimits, "maxMemosPerWindow", 0, 10_000, "rateLimits");
    const miw = readOptInt(root.rateLimits, "maxInvitesPerWindow", 0, 10_000, "rateLimits");
    const qwm = readOptInt(root.rateLimits, "queryWindowMs", 1_000, 3_600_000, "rateLimits");
    const mqw = readOptInt(root.rateLimits, "maxQueriesPerWindow", 0, 10_000, "rateLimits");
    const mpw = readOptInt(root.rateLimits, "maxPasswordChangesPerWindow", 0, 1_000, "rateLimits");
    const mup = readOptInt(root.rateLimits, "maxUdpPacketsPerSec", 0, 100_000, "rateLimits");
    const mupProbe = readOptInt(root.rateLimits, "maxUdpProbePacketsPerSec", 0, 10_000, "rateLimits");
    const murp = readOptInt(root.rateLimits, "maxUdpRelayPeers", 1, 1_000_000, "rateLimits");
    const urpt = readOptInt(root.rateLimits, "udpRelayPeerTtlMs", 1_000, 86_400_000, "rateLimits");
    const urps = readOptInt(root.rateLimits, "udpRelayPeerSweepIntervalMs", 1_000, 3_600_000, "rateLimits");
    const mupTrack = readOptInt(root.rateLimits, "maxUdpProbeIpTrackers", 16, 10_000_000, "rateLimits");
    const ups = readOptInt(root.rateLimits, "udpProbeSweepIntervalMs", 0, 3_600_000, "rateLimits");
    const wwm = readOptInt(root.rateLimits, "writeWindowMs", 1_000, 3_600_000, "rateLimits");
    const mww = readOptInt(root.rateLimits, "maxWritesPerWindow", 0, 10_000, "rateLimits");
    const saw = readOptInt(root.rateLimits, "squareActionWindowMs", 1_000, 3_600_000, "rateLimits");
    const msa = readOptInt(root.rateLimits, "maxSquareActionsPerWindow", 0, 100_000, "rateLimits");
    const raw = readOptInt(root.rateLimits, "roomActionWindowMs", 1_000, 3_600_000, "rateLimits");
    const mra = readOptInt(root.rateLimits, "maxRoomActionsPerWindow", 0, 100_000, "rateLimits");
    const baw = readOptInt(root.rateLimits, "battleActionWindowMs", 1_000, 3_600_000, "rateLimits");
    const mba = readOptInt(root.rateLimits, "maxBattleActionsPerWindow", 0, 100_000, "rateLimits");
    if (lwm !== undefined) rl.loginWindowMs = lwm;
    if (mlf !== undefined) rl.maxLoginFailsPerIp = mlf;
    if (mrg !== undefined) rl.maxRegistersPerIp = mrg;
    if (mdc !== undefined) rl.maxDupChecksPerIp = mdc;
    if (mgc !== undefined) rl.megaphoneCooldownMs = mgc;
    if (rpc !== undefined) rl.reportCooldownMs = rpc;
    if (mdq !== undefined) rl.maxDailyQmarkClaims = mdq;
    if (qmc !== undefined) rl.qmarkCooldownMs = qmc;
    if (cwm !== undefined) rl.couponWindowMs = cwm;
    if (mcp !== undefined) rl.maxCouponsPerWindow = mcp;
    if (git !== undefined) rl.guildInviteTtlMs = git;
    if (src !== undefined) rl.squareRoomCooldownMs = src;
    if (chw !== undefined) rl.chatWindowMs = chw;
    if (mch !== undefined) rl.maxChatPerWindow = mch;
    if (scw !== undefined) rl.socialWindowMs = scw;
    if (mmw !== undefined) rl.maxMemosPerWindow = mmw;
    if (miw !== undefined) rl.maxInvitesPerWindow = miw;
    if (qwm !== undefined) rl.queryWindowMs = qwm;
    if (mqw !== undefined) rl.maxQueriesPerWindow = mqw;
    if (mpw !== undefined) rl.maxPasswordChangesPerWindow = mpw;
    if (mup !== undefined) rl.maxUdpPacketsPerSec = mup;
    if (mupProbe !== undefined) rl.maxUdpProbePacketsPerSec = mupProbe;
    if (murp !== undefined) rl.maxUdpRelayPeers = murp;
    if (urpt !== undefined) rl.udpRelayPeerTtlMs = urpt;
    if (urps !== undefined) rl.udpRelayPeerSweepIntervalMs = urps;
    if (mupTrack !== undefined) rl.maxUdpProbeIpTrackers = mupTrack;
    if (ups !== undefined) rl.udpProbeSweepIntervalMs = ups;
    if (wwm !== undefined) rl.writeWindowMs = wwm;
    if (mww !== undefined) rl.maxWritesPerWindow = mww;
    if (saw !== undefined) rl.squareActionWindowMs = saw;
    if (msa !== undefined) rl.maxSquareActionsPerWindow = msa;
    if (raw !== undefined) rl.roomActionWindowMs = raw;
    if (mra !== undefined) rl.maxRoomActionsPerWindow = mra;
    if (baw !== undefined) rl.battleActionWindowMs = baw;
    if (mba !== undefined) rl.maxBattleActionsPerWindow = mba;
    out.rateLimits = rl;
  }
  if (root.starterItems !== undefined) {
    if (!Array.isArray(root.starterItems) || root.starterItems.length > 64) {
      throw new Error("root.starterItems must be an array of at most 64 items");
    }
    const seenStarterIds = new Set<number>();
    out.starterItems = root.starterItems.map((raw, i) => {
      const p = `starterItems[${i}]`;
      if (!isRecord(raw)) throw new Error(`${p} must be an object`);
      assertAllowedKeys(raw, ALLOWED_STARTER_ITEM_KEYS, p);
      const itemId = readInt(raw, "itemId", 1, MAX_U32_VAL, p);
      if (seenStarterIds.has(itemId)) {
        throw new Error(`Duplicate itemId ${itemId} in root.starterItems`);
      }
      seenStarterIds.add(itemId);
      return {
        itemId,
        quantity: readInt(raw, "quantity", 1, 9999, p),
      };
    });
  }
  if (root.extraShopItems !== undefined) {
    if (!Array.isArray(root.extraShopItems)) throw new Error("root.extraShopItems must be an array");
    if (root.extraShopItems.length > MAX_EXTRA_SHOP_ITEMS) {
      throw new Error(`root.extraShopItems exceeds max entries (${MAX_EXTRA_SHOP_ITEMS})`);
    }
    const seenItemIds = new Set<number>();
    out.extraShopItems = root.extraShopItems.map((it, i) => {
      const parsed = parseShopItem(it, i);
      if (seenItemIds.has(parsed.itemId)) {
        throw new Error(`Duplicate itemId ${parsed.itemId} in root.extraShopItems`);
      }
      seenItemIds.add(parsed.itemId);
      return parsed;
    });
  }
  if (root.extraMaps !== undefined) {
    if (!Array.isArray(root.extraMaps)) throw new Error("root.extraMaps must be an array");
    if (root.extraMaps.length > MAX_EXTRA_MAPS) {
      throw new Error(`root.extraMaps exceeds max entries (${MAX_EXTRA_MAPS})`);
    }
    const seenMapIds = new Set<number>();
    out.extraMaps = root.extraMaps.map((m, i) => {
      const parsed = parseMapDef(m, i);
      if (seenMapIds.has(parsed.id)) {
        throw new Error(`Duplicate map id ${parsed.id} in root.extraMaps`);
      }
      seenMapIds.add(parsed.id);
      return parsed;
    });
  }
  if (root.extraPackages !== undefined) {
    if (!Array.isArray(root.extraPackages)) throw new Error("root.extraPackages must be an array");
    if (root.extraPackages.length > MAX_EXTRA_PACKAGES) {
      throw new Error(`root.extraPackages exceeds max entries (${MAX_EXTRA_PACKAGES})`);
    }
    const seenPkgPairs = new Set<string>();
    out.extraPackages = root.extraPackages.map((pkg, i) => {
      const parsed = parsePackageEntry(pkg, i);
      const pairKey = `${parsed.packageItemId}:${parsed.childItemId}`;
      if (seenPkgPairs.has(pairKey)) {
        throw new Error(
          `Duplicate package entry (${parsed.packageItemId} -> ${parsed.childItemId}) in root.extraPackages`,
        );
      }
      seenPkgPairs.add(pairKey);
      return parsed;
    });
  }
  if (root.extraQuests !== undefined) {
    if (!Array.isArray(root.extraQuests)) throw new Error("root.extraQuests must be an array");
    if (root.extraQuests.length > MAX_EXTRA_QUESTS) {
      throw new Error(`root.extraQuests exceeds max entries (${MAX_EXTRA_QUESTS})`);
    }
    const seenQuestIds = new Set<number>();
    out.extraQuests = root.extraQuests.map((q, i) => {
      const parsed = parseQuestDef(q, i);
      if (seenQuestIds.has(parsed.questId)) {
        throw new Error(`Duplicate questId ${parsed.questId} in root.extraQuests`);
      }
      seenQuestIds.add(parsed.questId);
      return parsed;
    });
  }
  if (root.gachaPool !== undefined) {
    out.gachaPool = parseWeightedPool(root.gachaPool, "gachaPool");
  }
  if (root.eggPool !== undefined) {
    out.eggPool = parseWeightedPool(root.eggPool, "eggPool");
  }
  if (root.guildTierThresholds !== undefined) {
    out.guildTierThresholds = validateGuildTierThresholds(root.guildTierThresholds, "root.guildTierThresholds");
  }
  if (root.welcomeCoupon !== undefined) {
    if (!isRecord(root.welcomeCoupon)) throw new Error("root.welcomeCoupon must be an object");
    assertAllowedKeys(root.welcomeCoupon, ALLOWED_WELCOME_COUPON_KEYS, "welcomeCoupon");
    const wc: Partial<WelcomeCouponConfig> = {};
    const code = readOptCleanStr(root.welcomeCoupon, "code", 64, "welcomeCoupon");
    if (code !== undefined) {
      if (/\s/.test(code)) {
        throw new Error("welcomeCoupon.code must not contain whitespace");
      }
      wc.code = code;
    }
    const itemId = readOptInt(root.welcomeCoupon, "itemId", 1, MAX_U32_VAL, "welcomeCoupon");
    const quantity = readOptInt(root.welcomeCoupon, "quantity", 1, MAX_U32_VAL, "welcomeCoupon");
    const days = readOptInt(root.welcomeCoupon, "days", 0, 36_500, "welcomeCoupon");
    const maxUses = readOptInt(root.welcomeCoupon, "maxUses", 1, MAX_U32_VAL, "welcomeCoupon");
    if (itemId !== undefined) wc.itemId = itemId;
    if (quantity !== undefined) wc.quantity = quantity;
    if (days !== undefined) wc.days = days;
    if (maxUses !== undefined) wc.maxUses = maxUses;
    out.welcomeCoupon = wc;
  }
  return out;
}

export function loadExternalConfigFile(
  filePath: string,
  defaultChannelPort: number,
  defaultSquarePort: number,
  opts?: ExternalConfigParseOptions,
): ExternalConfigData {
  const raw = readFileCappedSync(filePath, MAX_TEXT_FILE_BYTES, "external config").toString("utf8");
  return parseExternalConfigJson(raw, defaultChannelPort, defaultSquarePort, opts);
}
