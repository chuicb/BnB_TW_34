/**
 * Central configuration for the BnB TW v34 server.
 */

import {
  type CoupleRingThresholds,
  DEFAULT_GUILD_TIER_THRESHOLDS,
  validateCoupleRingThresholds,
  validateGuildTierThresholds,
} from "./codec/structs.ts";
import { isLoopbackHost, parseIpv4Octets } from "./util/net.ts";
import {
  MAX_WEIGHTED_POOL_ENTRIES,
  MAX_WEIGHTED_POOL_WEIGHT,
  type MapDef,
  type QuestDef,
  type ShopItemDef,
  type ShopPackageEntry,
  type WeightedPoolEntry,
} from "./data/catalogs.ts";
import {
  loadExternalConfigFile,
  SERVER_KEY_TO_ENV,
  type ServerRuntimeConfigOverrides,
  validateChargeUrl,
} from "./data/externalConfig.ts";
import { createLogger, type LogFormat } from "./util/logger.ts";
export { PROTOCOL_VERSION } from "./protocol.ts";
export { ipv4ToNetBytes } from "./util/net.ts";

const ENC_KEY_ACCOUNT = 0x11223344;
const ENC_KEY_PASSWORD = 0x44332211;
export const ENC_STR_KEY_USER = ENC_KEY_ACCOUNT;
export const ENC_STR_KEY_PASS = ENC_KEY_PASSWORD;

export interface ChannelDef {
  id: number;
  name: string;
  /**
   * CA.exe selection-group byte sent in S->C 10. The TW v34 client only lists/enables a channel in its
   * select-server tab when the stored byte is 18 (the cell draw routine requires it, else the cell renders
   * disabled); sub_65D027 maps 18 back to 10 for the wire identity used by C->S 5 / S->C 7.
   * 120 is reserved for the synthetic Square fallback (hidden from every tab).
   */
  serverGroup: number;
  /** Channel type read by sub_62132B() (e.g. 43 = standard battle, 128 = exchange/chat). Also keys ChannelDesc%d tooltips (50/51 = 16+). */
  channelType: number;
  /**
   * Select-server tab slot (CA.exe sub_5D7483 == CSelectServerStage tab index): 0 = 新手, 1 = 自由,
   * 2 = 段位, 3 = 特殊, 4 = 活動. The client only shows the channel in the matching tab (requires stored
   * serverGroup 10/18 and flag4 == 0). Defaults to 1 (自由).
   */
  tabSlot?: number;
  /**
   * Channel capacity sent at the S->C 10 `u16 capacity` position (CChannelInfo+36884, sub_4C1229).
   * The TW v34 client uses it for the occupancy bars, the `occupancy >= capacity` cell-disable rule
   * and the TooManyUser entry gate (sub_4C1457). Real occupancy enforcement stays server-side
   * (C->S 5 checks); S->C 12 occupancy is clamped to 127 client-side.
   */
  maxUsers: number;
  /**
   * Community restriction sent at the S->C 10 `u16 community` position (CChannelInfo+73748, sub_4C1255).
   * The TW v34 entry gate (sub_4C1457) allows entry only when this byte is 0 (anyone may enter — 無差別)
   * or equals the player's single community byte (sub_662573); otherwise the client pops
   * MustMatchCommunity. Defaults to 0. NOTE: the server has no community model — a non-zero value makes
   * the channel joinable only by clients whose local community byte matches, with no server-side grant path.
   */
  community?: number;
  minLevel: number;
  maxLevel: number;
  /** Port hosting this channel TCP endpoint. */
  port: number;
  /** True when entering this channel routes directly to CSquareStage (stage 20). */
  isSquare?: boolean;
}

export interface StarterItemDef {
  itemId: number;
  quantity: number;
}

export interface WelcomeCouponConfig {
  /** Coupon code seeded when `seedWelcomeCoupon` is true (1..64 printable non-whitespace chars; default `"WELCOME2026"`). */
  code: string;
  /** Reward shop item ID (1..MAX_U32; default `1001` Needle). */
  itemId: number;
  /** Reward quantity (1..MAX_U32; default `10`). */
  quantity: number;
  /** Reward duration in days (`0` = permanent, `0..36_500`; default `0`). */
  days: number;
  /** Maximum total redemptions across accounts (`1..MAX_U32`; default `10_000`). */
  maxUses: number;
}

export const DEFAULT_WELCOME_COUPON_CONFIG: WelcomeCouponConfig = {
  code: "WELCOME2026",
  itemId: 1001,
  quantity: 10,
  days: 0,
  maxUses: 10_000,
};

export interface SettlementConfig {
  winExp: number;
  drawExp: number;
  loseExp: number;
  killExp: number;
  winLucci: number;
  drawLucci: number;
  loseLucci: number;
  killLucci: number;
  /** Guild points granted per non-solo-suicide player belonging to a guild (default 10). */
  guildMatchBonus: number;
  /** Ladder/character points (`characters.points`) earned on win / draw / loss (0..10_000; default 3 / 1 / 0). */
  winPoints: number;
  drawPoints: number;
  losePoints: number;
  /** Couple love points (`couples.points`) earned when partners finish on the same team (0..10_000; default 20 / 10 / 5). */
  coupleWinPoints: number;
  coupleDrawPoints: number;
  coupleLosePoints: number;
  /** Mode 14 (`CStageClearComponent`) aggregate score weights per human kill, NPC kill & wave clear (0..1_000_000; default 100 / 100 / 500). */
  stageClearKillScore: number;
  stageClearNpcScore: number;
  stageClearWaveScore: number;
  /** Strictly ascending couple point cutoffs for ring levels 2..6 (default `[100, 300, 700, 1500, 3000]`). */
  coupleRingThresholds: CoupleRingThresholds;
}

export const DEFAULT_STARTER_ITEMS: readonly StarterItemDef[] = [
  { itemId: 1001, quantity: 20 }, // Needle
  { itemId: 1002, quantity: 10 }, // Shield
  { itemId: 1003, quantity: 10 }, // Dart
];

export const DEFAULT_SETTLEMENT_CONFIG: SettlementConfig = {
  winExp: 120,
  drawExp: 60,
  loseExp: 40,
  killExp: 25,
  winLucci: 250,
  drawLucci: 120,
  loseLucci: 80,
  killLucci: 50,
  guildMatchBonus: 10,
  winPoints: 3,
  drawPoints: 1,
  losePoints: 0,
  coupleWinPoints: 20,
  coupleDrawPoints: 10,
  coupleLosePoints: 5,
  stageClearKillScore: 100,
  stageClearNpcScore: 100,
  stageClearWaveScore: 500,
  coupleRingThresholds: [100, 300, 700, 1_500, 3_000],
};

export interface EconomyConfig {
  /** Starting Lucci granted to newly created characters (default 50,000). */
  starterLucci: number;
  /** Starting Cash granted to newly created accounts (default 10,000). */
  starterCash: number;
  /** Lucci fee for global megaphone C->S 72 (default 100). */
  megaphoneFee: number;
  /** Lucci fee for couple ring C->S 308 (default 500). */
  coupleRingFee: number;
  /** Lucci fee for creating a guild C->S 342 (default 1,000). */
  guildCreateFee: number;
  /** Optional reward granted for AI Battle special item drops (C->S 159). */
  aiBattleReward?: { itemId: number; quantity: number; days: number };
  /** Additional member slots granted per C->S 383 guild-limit item (1..100; default 10). */
  guildExpandStep: number;
  /** Maximum guild member limit reachable via C->S 383 expansion (50..500; default 100). */
  guildMaxMemberLimit: number;
  /** UserMarket seller proceeds tax in basis points (0..5000 = 0%..50%; default 0). */
  marketTaxBps: number;
  /**
   * Optional Lucci tax on the lucci CREDITED to each party in an exchange trade
   * (0..5000 = 0%..50%; default 0 = disabled). Taxed Lucci is burned. When > 0 the
   * server emits S→C 129 case 14 (ExLucciTax: `str partnerName, u32 grossLucci, u32 taxLucci`)
   * to every player whose credited Lucci was taxed.
   */
  exchangeTaxBps: number;
  /** Default gift expiration window in days (0 = never expire, 1..3650; default 0). */
  giftExpireDays: number;
  /** Match settlement EXP reward multiplier (0.1..100; default 1.0). */
  expRate: number;
  /** Match settlement Lucci reward multiplier (0.1..100; default 1.0). */
  lucciRate: number;
  /** Fallback Lucci price for C->S 285 extending an uncataloged item (0 = disallow; default 500). */
  uncatalogedExtendPrice: number;
  /** Fallback extension duration in days for C->S 285 on uncataloged items (1..3650; default 30). */
  uncatalogedExtendDays: number;
  /** Fallback Lucci payout for C->S 286 reselling an uncataloged item (0 = disallow; default 100). */
  uncatalogedSellLucci: number;
  /** Cash price for C->S 310 gachapon spin when no ticket is held (0 = ticket required; default 50). */
  gachaCashPrice: number;
  /** Lucci reward granted per C->S 288 daily Q-mark spin (0 = disabled/0 reward; default 500). */
  qmarkLucciReward: number;
  /** Base Lucci reward per C->S 134 in-match Lucci brick before lucciRate multiplier (default 10). */
  lucciBrickReward: number;
  /** UserMarket listing expiration window in days (1..365; default 3). */
  marketListingDays: number;
  /** Linear EXP threshold per level: level = min(999, floor(exp / expPerLevel) + 1) (100..1_000_000; default 1000). */
  expPerLevel: number;
  /** Default battle round time limit in seconds (30..3600; default 180). */
  matchTimeLimitSec: number;
  /** Max inventory rows per character for player-facing acquisitions (1..5000; default 2000, safely fits 1P & 2P S->C 196). */
  maxInventoryItems: number;
  /**
   * When true, permanent (`expire_ms = 0`), unequipped (`equip_slot = 255`), empty-`custom_text` consumable
   * acquisitions (`category === 1`) merge into an existing stack instead of inserting a new inventory row
   * (capped at `MAX_U32` per row; default `false` preserves distinct row `uid`s).
   */
  stackConsumables: boolean;
  /** Initial member capacity for newly created guilds (1..500, must be <= `guildMaxMemberLimit`; default 50). */
  guildInitialMemberLimit: number;
  /** Max Lucci brick rewards (`C->S 134`) granted per battle round (0..512; default 40). */
  maxBrickRewardsPerRound: number;
  /** Max concurrent rooms per channel (1..255; wire `roomId` is `u8`; default 255). */
  maxRoomsPerChannel: number;
  /** Max offline memos stored per character inbox (`C->S 300`; 1..10_000; default 100). */
  maxMemosPerChar: number;
  /** Max active unclaimed gifts per character (`C->S 283`; `S->C 204` count is `u8`, 1..255; default 255). */
  maxUnclaimedGiftsPerChar: number;
  /** Max Lucci or Cash granted by a single GM `/lucci` or `/cash` command (0..MAX_U32; 0 disables grants; default 9_999_999). */
  gmMaxGrantAmount: number;
  /** Delay in ms after all non-host guests ready up before `S->C 118` `BanChiefWarning` (0 = disable AFK transfer, 0..3_600_000; default 30_000). */
  hostIdleWarnMs: number;
  /** Grace window in ms after `S->C 118` warning before auto-transferring waiting room host (1_000..3_600_000; default 15_000). */
  hostIdleTransferGraceMs: number;
  /** Max concurrent active (`status = 0`) UserMarket listings per seller character (1..500; default 50). */
  maxActiveMarketListings: number;
  /** Max total board/notice posts per guild in `guild_posts` (1..10_000; default 200). */
  maxGuildPosts: number;
  /** Max pending join requests per guild in `guild_requests` (1..10_000; default 200). */
  maxGuildRequestsPerGuild: number;
  /** Max simultaneous pending guild join requests per character in `guild_requests` (1..500; default 10). */
  maxGuildRequestsPerChar: number;
  /** Max saved shopping/egg basket entries per character in `basket_items` (1..128; default 64). */
  maxBasketItems: number;
  /** Default map ID used for Square PK (`C->S 380`) and Square room shortcut (`C->S 390/391`) (1..MAX_U32; default 1 = Village10). */
  squarePkMapId: number;
  /** Free `C->S 113 subType=14` rescue-coin uses granted per occupied slot each battle round (0..255; default 3). */
  freeRescuesPerRound: number;
  /** Waiting-room vote-kick (`C->S 92`) ballot TTL in ms (5_000..300_000; default 30_000). */
  voteKickTtlMs: number;
  /** SQLite `PRAGMA busy_timeout` lock wait in ms (100..60_000; default 5_000). */
  dbBusyTimeoutMs: number;
}

const DEFAULT_ECONOMY_CONFIG: EconomyConfig = {
  starterLucci: 50_000,
  starterCash: 10_000,
  megaphoneFee: 100,
  coupleRingFee: 500,
  guildCreateFee: 1_000,
  guildInitialMemberLimit: 50,
  guildExpandStep: 10,
  guildMaxMemberLimit: 100,
  marketTaxBps: 0,
  exchangeTaxBps: 0,
  giftExpireDays: 0,
  expRate: 1,
  lucciRate: 1,
  uncatalogedExtendPrice: 500,
  uncatalogedExtendDays: 30,
  uncatalogedSellLucci: 100,
  gachaCashPrice: 50,
  qmarkLucciReward: 500,
  lucciBrickReward: 10,
  maxBrickRewardsPerRound: 40,
  marketListingDays: 3,
  expPerLevel: 1_000,
  matchTimeLimitSec: 180,
  maxInventoryItems: 2_000,
  stackConsumables: false,
  maxRoomsPerChannel: 255,
  maxMemosPerChar: 100,
  maxUnclaimedGiftsPerChar: 255,
  gmMaxGrantAmount: 9_999_999,
  hostIdleWarnMs: 30_000,
  hostIdleTransferGraceMs: 15_000,
  maxActiveMarketListings: 50,
  maxGuildPosts: 200,
  maxGuildRequestsPerGuild: 200,
  maxGuildRequestsPerChar: 10,
  maxBasketItems: 64,
  squarePkMapId: 1,
  freeRescuesPerRound: 3,
  voteKickTtlMs: 30_000,
  dbBusyTimeoutMs: 5_000,
};

export interface RateLimitConfig {
  /** Sliding window in ms for per-IP login failures, registrations, and duplicate checks (1000..3_600_000; default 60_000). */
  loginWindowMs: number;
  /** Max failed login attempts per IP within `loginWindowMs` (1..10_000; default 30). */
  maxLoginFailsPerIp: number;
  /** Max unauthenticated account registrations per IP within `loginWindowMs` (1..10_000; default 20). */
  maxRegistersPerIp: number;
  /** Max account/nickname duplicate checks (C->S 3/34) per IP within `loginWindowMs` (1..10_000; default 60). */
  maxDupChecksPerIp: number;
  /** Per-character megaphone cooldown in ms (0..3_600_000; default 3_000). */
  megaphoneCooldownMs: number;
  /** Per-character player-report cooldown in ms (0..3_600_000; default 5_000). */
  reportCooldownMs: number;
  /** Max daily QMark roulette claims per character (TW UTC+8 day; 1..10_000; default 20). */
  maxDailyQmarkClaims: number;
  /** Per-character QMark roulette cooldown in ms (0..3_600_000; default 5_000). */
  qmarkCooldownMs: number;
  /** Sliding window in ms for per-account coupon redemption attempts (1000..3_600_000; default 10_000). */
  couponWindowMs: number;
  /** Max coupon redemption attempts per account within `couponWindowMs` (1..1_000; default 6). */
  maxCouponsPerWindow: number;
  /** Pending guild invite TTL in ms (5_000..86_400_000; default 300_000). */
  guildInviteTtlMs: number;
  /** Per-session Square PK/shortcut room creation cooldown in ms (0..3_600_000; default 3_000). */
  squareRoomCooldownMs: number;
  /** Sliding window in ms for per-account chat, whisper, bubble & emoticon messages (1_000..3_600_000; default 5_000). */
  chatWindowMs: number;
  /** Max chat/whisper/bubble/emoticon packets per account within `chatWindowMs` (0 = unlimited; 0..10_000; default 20). */
  maxChatPerWindow: number;
  /** Sliding window in ms for per-account offline memos and social invites (1_000..3_600_000; default 10_000). */
  socialWindowMs: number;
  /** Max memos sent per account within `socialWindowMs` (0 = unlimited; 0..10_000; default 15). */
  maxMemosPerWindow: number;
  /** Max direct/guild/couple invites sent per account within `socialWindowMs` (0 = unlimited; 0..10_000; default 20). */
  maxInvitesPerWindow: number;
  /** Sliding window in ms for per-account paginated market/guild DB list & search queries (1_000..3_600_000; default 10_000). */
  queryWindowMs: number;
  /** Max paginated market/guild DB queries per account within `queryWindowMs` (0 = unlimited; 0..10_000; default 120). */
  maxQueriesPerWindow: number;
  /** Max format-valid password-change (C->S 36) Argon2id attempts per account within `loginWindowMs` (0 = unlimited; 0..1_000; default 5). */
  maxPasswordChangesPerWindow: number;
  /** Max inbound UDP relay datagrams per authenticated `authKey` per 1-second window (0 = unlimited; 0..100_000; default 300). */
  maxUdpPacketsPerSec: number;
  /** Max inbound login-UDP probes per source IP per 1-second window (0 = unlimited; 0..10_000; default 60). */
  maxUdpProbePacketsPerSec: number;
  /** Max concurrent registered peers in the UDP P2P relay peer table (1..1_000_000; default 8_192). */
  maxUdpRelayPeers: number;
  /** Idle TTL in ms for UDP relay peers not seen since the last packet (1_000..86_400_000; default 60_000). */
  udpRelayPeerTtlMs: number;
  /** Sweep interval in ms for expiring idle UDP relay peers (1_000..3_600_000; default 15_000). */
  udpRelayPeerSweepIntervalMs: number;
  /** Max tracked source IPs in the login-UDP probe per-IP PPS table (16..10_000_000; default 16_384). */
  maxUdpProbeIpTrackers: number;
  /** Sweep interval in ms for expiring stale per-IP PPS windows in the login-UDP probe tracker table (0 = disabled; 0..3_600_000; default 15_000). */
  udpProbeSweepIntervalMs: number;
  /** Sliding window in ms for per-account mutating SQLite write handlers (1_000..3_600_000; default 10_000). */
  writeWindowMs: number;
  /** Max mutating SQLite write requests per account within `writeWindowMs` (0 = unlimited; 0..10_000; default 60). */
  maxWritesPerWindow: number;
  /** Sliding window in ms for per-account Square real-time actions (1_000..3_600_000; default 10_000). */
  squareActionWindowMs: number;
  /** Max Square real-time actions per account within `squareActionWindowMs` (0 = unlimited; 0..100_000; default 400). */
  maxSquareActionsPerWindow: number;
  /** Sliding window in ms for per-account waiting-room mutations (1_000..3_600_000; default 10_000). */
  roomActionWindowMs: number;
  /** Max waiting-room actions per account within `roomActionWindowMs` (0 = unlimited; 0..100_000; default 120). */
  maxRoomActionsPerWindow: number;
  /** Sliding window in ms for per-account real-time battle broadcast packets (1_000..3_600_000; default 10_000). */
  battleActionWindowMs: number;
  /** Max real-time battle broadcast packets per account within `battleActionWindowMs` (0 = unlimited; 0..100_000; default 600). */
  maxBattleActionsPerWindow: number;
}

export const DEFAULT_RATE_LIMIT_CONFIG: RateLimitConfig = {
  loginWindowMs: 60_000,
  maxLoginFailsPerIp: 30,
  maxRegistersPerIp: 20,
  maxDupChecksPerIp: 60,
  megaphoneCooldownMs: 3_000,
  reportCooldownMs: 5_000,
  maxDailyQmarkClaims: 20,
  qmarkCooldownMs: 5_000,
  couponWindowMs: 10_000,
  maxCouponsPerWindow: 6,
  guildInviteTtlMs: 5 * 60_000,
  squareRoomCooldownMs: 3_000,
  chatWindowMs: 5_000,
  maxChatPerWindow: 20,
  socialWindowMs: 10_000,
  maxMemosPerWindow: 15,
  maxInvitesPerWindow: 20,
  queryWindowMs: 10_000,
  maxQueriesPerWindow: 120,
  maxPasswordChangesPerWindow: 5,
  maxUdpPacketsPerSec: 300,
  maxUdpProbePacketsPerSec: 60,
  maxUdpRelayPeers: 8_192,
  udpRelayPeerTtlMs: 60_000,
  udpRelayPeerSweepIntervalMs: 15_000,
  maxUdpProbeIpTrackers: 16_384,
  udpProbeSweepIntervalMs: 15_000,
  writeWindowMs: 10_000,
  maxWritesPerWindow: 60,
  squareActionWindowMs: 10_000,
  maxSquareActionsPerWindow: 400,
  roomActionWindowMs: 10_000,
  maxRoomActionsPerWindow: 120,
  battleActionWindowMs: 10_000,
  maxBattleActionsPerWindow: 600,
};

export const MAX_MOTD_CHARS = 240;
export const MAX_METRICS_TOKEN_CHARS = 256;

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

/** Validate a user-visible MOTD before it can be broadcast to every client. */
function validateMotd(raw: unknown, label = "motd"): string {
  if (typeof raw !== "string") throw new TypeError(`${label} must be a string`);
  if (raw.length > MAX_MOTD_CHARS) {
    throw new RangeError(`${label} must be at most ${MAX_MOTD_CHARS} characters (got ${raw.length})`);
  }
  if (CONTROL_CHAR_RE.test(raw)) {
    throw new Error(`${label} must not contain ASCII control characters`);
  }
  return raw;
}

/** Validate the optional Bearer token used by /metrics (empty is allowed). */
function validateMetricsToken(raw: unknown, label = "metricsToken"): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") throw new TypeError(`${label} must be a string`);
  const token = raw.trim();
  if (token.length > MAX_METRICS_TOKEN_CHARS) {
    throw new RangeError(`${label} must be at most ${MAX_METRICS_TOKEN_CHARS} characters (got ${token.length})`);
  }
  if (CONTROL_CHAR_RE.test(token)) {
    throw new Error(`${label} must not contain ASCII control characters`);
  }
  return token;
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
  /** Optional periodic background DB maintenance sweep interval in ms (0 = disabled; `BNB_MAINTENANCE_INTERVAL_MS`). */
  maintenanceIntervalMs: number;
  /** Interval in ms for the orphaned-room/reservation/auth-token/rate-limit reaper sweep (0 = disabled; `BNB_ORPHAN_REAP_INTERVAL_MS`; default 15_000). */
  orphanReapIntervalMs: number;
  /** Seed the default welcome coupon on database startup (set false in production if removed). */
  seedWelcomeCoupon: boolean;
  /** Coupon seeded when `seedWelcomeCoupon` is true (customizable via `BNB_CONFIG_FILE` `welcomeCoupon`). */
  welcomeCoupon: WelcomeCouponConfig;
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
  /** Reject unknown mapIds in C->S 75 create room & C->S 86 select map when not in merged map catalog (opt-in; default false). */
  strictMapValidation: boolean;
  /**
   * Load authoritative `Map/*` + `TileInfoList` destructible/static tile collision grids from
   * `<assetsDir>/Fx.idd(.zip)` on server start and enforce them in `C->S 134` brick rewards
   * (opt-in; default false; safe fallback when `Fx.idx`/`.idd` is absent).
   */
  strictMapTileValidation: boolean;
  /** Enforce C->S 93 start prerequisites (all non-host ready, min players, >=2 teams in PvP) with S->C 114 error codes (opt-in; default false). */
  strictStartValidation: boolean;
  /** Allow dev-mode passwordless C->S 4 Beanfun auto-login/registration (`BNB_ALLOW_BEANFUN_AUTO_LOGIN`; default true for local dev, set false on public servers). */
  allowBeanfunAutoLogin: boolean;
  /** Optional per-IP cap on ALL C->S 2/31 login Argon2id attempts per `loginFailWindowMs` (`0` = disabled; guards valid-password hash CPU floods). */
  maxLoginsPerIpWindow: number;
  /** Optional path to an external JSON config override file (`BNB_CONFIG_FILE`). */
  configFile: string;
  /** Structured logging format ("text" | "json"; `BNB_LOG_FORMAT`, default "text"). */
  logFormat: LogFormat;
  /** Optional HTTP health/metrics listener port (`BNB_METRICS_PORT`, -1 = disabled, 0 = ephemeral). */
  metricsPort: number;
  /** Bind address for the optional HTTP metrics listener (`BNB_METRICS_HOST`, default "127.0.0.1"). */
  metricsHost: string;
  /** Optional Bearer token guarding `/metrics` (`BNB_METRICS_TOKEN`, empty = unauthenticated). */
  metricsToken: string;
  /** Configurable economy fees, rates, market tax, starter balances, and gift expiry. */
  economy: EconomyConfig;
  /** Configurable base match settlement rewards before expRate/lucciRate multipliers. */
  settlement: SettlementConfig;
  /** Configurable anti-abuse rate limits and cooldown windows (overridable via external JSON `rateLimits`). */
  rateLimits: RateLimitConfig;
  /** Starter inventory items granted to newly created characters (default: 1001x20, 1002x10, 1003x10). */
  starterItems: StarterItemDef[];
  /** Optional extra/override shop items merged onto DEFAULT_SHOP_ITEMS per server instance. */
  extraShopItems: ShopItemDef[];
  /** Optional extra/override maps merged onto DEFAULT_MAPS per server instance. */
  extraMaps: MapDef[];
  /** Optional extra/override shop package mappings merged onto DEFAULT_SHOP_PACKAGES per server instance. */
  extraPackages: ShopPackageEntry[];
  /** Optional extra/override quest reward entries merged onto DEFAULT_QUESTS per server instance. */
  extraQuests: QuestDef[];
  /** Optional weighted prize pool for C->S 310 gachapon spins (empty = uniform category <= 10 fallback). */
  gachaPool: WeightedPoolEntry[];
  /** Optional weighted prize pool for C->S 315 surprise eggs & C->S 316 preview (empty = uniform fallback / empty preview). */
  eggPool: WeightedPoolEntry[];
  /** Strictly ascending guild points thresholds for tiers 2..5 (`GuildGrade0..4`; default [2000, 10000, 30000, 100000]). */
  guildTierThresholds: [number, number, number, number];
  /** Optional safe http(s) cash-charge URL passed in S->C 16 / S->C 224 (`BNB_CHARGE_URL`, default ""). */
  chargeUrl: string;
  motd: string;
  verbose: boolean;
  channels: ChannelDef[];
}

export function ipv4ToHostU32(ip: string): number {
  const [a, b, c, d] = parseIpv4Octets(ip);
  return (((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
}

function nonEmptyEnv(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return undefined;
  return raw;
}

/**
 * Config-time warnings fire before the WorldState logger exists; route them through the shared
 * logger implementation (single serializer, control-char sanitization, BNB_LOG_FORMAT support)
 * instead of a hand-rolled JSON.stringify. BNB_LOG_FORMAT is read fresh on every call (warnings
 * are rare) so tests and long-running processes always honor the current env value.
 */
function warnConfig(event: string, fields: Record<string, unknown>, textMsg: string): void {
  const format: LogFormat = (process.env.BNB_LOG_FORMAT ?? "").trim().toLowerCase() === "json" ? "json" : "text";
  createLogger({ format, verbose: false }).warn(event, { ...fields, message: textMsg });
}

function parseBoolEnv(name: string, fallback: boolean): boolean {
  const raw = nonEmptyEnv(name);
  if (raw === undefined) return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === "true") return true;
  if (norm === "false") return false;
  warnConfig(
    "config.invalid_env",
    { env: name, raw, expected: "true|false", fallback },
    `[config] Ignoring invalid ${name}=${JSON.stringify(raw)} (expected "true" or "false"); using fallback ${fallback}`,
  );
  return fallback;
}

const STRICT_ENV_INT_RE = /^[+-]?\d+$/;
const STRICT_ENV_FLOAT_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function parseIntEnv(name: string, fallback: number, min = 0, max = 0x7fffffff): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const trimmed = raw.trim();
  const n = STRICT_ENV_INT_RE.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isInteger(n) || n < min || n > max) {
    warnConfig(
      "config.invalid_env",
      { env: name, raw, expected: `integer in ${min}..${max}`, fallback },
      `[config] Ignoring invalid ${name}=${JSON.stringify(raw)} (expected integer in ${min}..${max}); using fallback ${fallback}`,
    );
    return fallback;
  }
  return n;
}

function parseFloatEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const trimmed = raw.trim();
  const n = STRICT_ENV_FLOAT_RE.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isFinite(n) || n < min || n > max) {
    warnConfig(
      "config.invalid_env",
      { env: name, raw, expected: `number in ${min}..${max}`, fallback },
      `[config] Ignoring invalid ${name}=${JSON.stringify(raw)} (expected number in ${min}..${max}); using fallback ${fallback}`,
    );
    return fallback;
  }
  return n;
}

function normalizeWeightedPoolConfig(raw: unknown, label: string): WeightedPoolEntry[] {
  if (!Array.isArray(raw)) {
    throw new RangeError(`${label} must be an array of { itemId, weight } objects`);
  }
  if (raw.length > MAX_WEIGHTED_POOL_ENTRIES) {
    throw new RangeError(`${label} exceeds max entries (${MAX_WEIGHTED_POOL_ENTRIES})`);
  }
  const seen = new Set<number>();
  const out: WeightedPoolEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (typeof entry !== "object" || entry === null) {
      throw new RangeError(`${label}[${i}] must be an object`);
    }
    const { itemId, weight } = entry as { itemId?: unknown; weight?: unknown };
    if (typeof itemId !== "number" || !Number.isInteger(itemId) || itemId < 1 || itemId > 0xffff_ffff) {
      throw new RangeError(`${label}[${i}].itemId must be an integer in 1..4294967295`);
    }
    if (typeof weight !== "number" || !Number.isInteger(weight) || weight < 1 || weight > MAX_WEIGHTED_POOL_WEIGHT) {
      throw new RangeError(`${label}[${i}].weight must be an integer in 1..${MAX_WEIGHTED_POOL_WEIGHT}`);
    }
    if (seen.has(itemId)) {
      throw new RangeError(`${label}: duplicate itemId ${itemId}`);
    }
    seen.add(itemId);
    out.push({ itemId, weight });
  }
  return out;
}

type ServerConfigOverrides = Omit<Partial<ServerConfig>, "economy" | "settlement" | "rateLimits"> & {
  economy?: Partial<EconomyConfig>;
  settlement?: Partial<SettlementConfig>;
  rateLimits?: Partial<RateLimitConfig>;
};

function clampOverrideInt(raw: number | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  return Number.isFinite(raw) ? Math.max(min, Math.min(max, Math.trunc(raw))) : fallback;
}

function stripHostBrackets(host: string): string {
  const t = host.trim().toLowerCase();
  return t.startsWith("[") && t.endsWith("]") ? t.slice(1, -1) : t;
}

/**
 * Host-overlap check used by `assertNoPortCollisions`.
 * Rules: identical strings overlap; `""`/`"*"` overlap everything; the IPv6 wildcard `::` overlaps
 * everything (dual-stack Linux binds cover IPv4 too); the IPv4 wildcard `0.0.0.0` overlaps only
 * non-IPv6 addresses (it never covers `::1` & co.); anything else must match exactly.
 */
function hostsOverlap(a: string, b: string): boolean {
  const ta = stripHostBrackets(a);
  const tb = stripHostBrackets(b);
  if (ta === tb) return true;
  if (ta === "" || ta === "*" || tb === "" || tb === "*") return true;
  if (ta === "::" || tb === "::") return true;
  if (ta === "0.0.0.0") return !tb.includes(":");
  if (tb === "0.0.0.0") return !ta.includes(":");
  return false;
}

/**
 * Fail fast when two listeners in the same protocol family intend to bind the same numeric port on
 * overlapping hosts. Port 0 means "ephemeral" and can never collide. Bun reports a late, opaque
 * EADDRINUSE from `Bun.listen`/`Bun.udpSocket`; this surfaces the real misconfiguration at config load.
 */
function assertNoPortCollisions(tcp: ReadonlyArray<readonly [string, string, number]>, udp: ReadonlyArray<readonly [string, string, number]>): void {
  const check = (list: ReadonlyArray<readonly [string, string, number]>, proto: "TCP" | "UDP"): void => {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [labelA, hostA, portA] = list[i]!;
        const [labelB, hostB, portB] = list[j]!;
        if (portA === 0 || portB === 0) continue;
        if (portA !== portB) continue;
        if (!hostsOverlap(hostA, hostB)) continue;
        throw new RangeError(
          `Port collision (${proto}): ${labelA} and ${labelB} both intend to bind port ${portA} on overlapping hosts (${hostA} / ${hostB}). ` +
            `Assign distinct ports (BNB_*_PORT) or different bind hosts.`,
        );
      }
    }
  };
  check(tcp, "TCP");
  check(udp, "UDP");
}

export function loadConfig(overrides: ServerConfigOverrides = {}): ServerConfig {
  const envChannelPort =
    overrides.channelPort !== undefined
      ? clampOverrideInt(overrides.channelPort, 3840, 0, 65535)
      : parseIntEnv("BNB_CHANNEL_PORT", -1, 0, 65535);
  const envSquarePort =
    overrides.squarePort !== undefined
      ? clampOverrideInt(overrides.squarePort, 3842, 0, 65535)
      : parseIntEnv("BNB_SQUARE_PORT", -1, 0, 65535);

  const configFile = (overrides.configFile ?? process.env.BNB_CONFIG_FILE ?? "").trim();
  const ext = configFile
    ? loadExternalConfigFile(
        configFile,
        envChannelPort >= 0 ? envChannelPort : 3840,
        envSquarePort >= 0 ? envSquarePort : 3842,
        { explicitChannelPort: envChannelPort >= 0, explicitSquarePort: envSquarePort >= 0 },
      )
    : undefined;
  const extSrv = ext?.server ?? {};

  const loginPort = clampOverrideInt(
    overrides.loginPort,
    parseIntEnv("BNB_LOGIN_PORT", extSrv.loginPort ?? 3838, 0, 65535),
    0,
    65535,
  );
  const channelPort = envChannelPort >= 0 ? envChannelPort : (extSrv.channelPort ?? 3840);
  const shopPort = clampOverrideInt(
    overrides.shopPort,
    parseIntEnv("BNB_SHOP_PORT", extSrv.shopPort ?? 3841, 0, 65535),
    0,
    65535,
  );
  const squarePort = envSquarePort >= 0 ? envSquarePort : (extSrv.squarePort ?? 3842);
  const udpRelayPort = clampOverrideInt(
    overrides.udpRelayPort,
    parseIntEnv("BNB_UDP_RELAY_PORT", extSrv.udpRelayPort ?? 3850, 0, 65535),
    0,
    65535,
  );

  const publicIp = (
    overrides.publicIp ??
    nonEmptyEnv("BNB_PUBLIC_IP") ??
    nonEmptyEnv("BNB_PUBLIC_HOST") ??
    extSrv.publicIp ??
    "127.0.0.1"
  ).trim();
  // Validate eagerly at startup so hostnames/IPv6 fail fast with a clear message (CA.exe wire fields require IPv4).
  try {
    ipv4ToHostU32(publicIp);
  } catch {
    throw new RangeError(
      `Invalid IPv4 address for publicIp/BNB_PUBLIC_IP (CA.exe wire fields require dotted-decimal IPv4): ${JSON.stringify(publicIp)}`,
    );
  }

  const envLogFormat = nonEmptyEnv("BNB_LOG_FORMAT");
  let logFormat: LogFormat = extSrv.logFormat ?? "text";
  if (overrides.logFormat !== undefined) {
    logFormat = overrides.logFormat === "json" ? "json" : "text";
  } else if (envLogFormat !== undefined) {
    const normFmt = envLogFormat.trim().toLowerCase();
    if (normFmt === "json" || normFmt === "text") {
      logFormat = normFmt;
    } else {
      warnConfig(
        "config.invalid_env",
        { env: "BNB_LOG_FORMAT", raw: envLogFormat, expected: "text|json", fallback: logFormat },
        `[config] Ignoring invalid BNB_LOG_FORMAT=${JSON.stringify(envLogFormat)} (expected "text" or "json"); using fallback ${JSON.stringify(logFormat)}`,
      );
    }
  }
  const extEcon = ext?.economy ?? {};
  const economy: EconomyConfig = {
    starterLucci: overrides.economy?.starterLucci ?? extEcon.starterLucci ?? DEFAULT_ECONOMY_CONFIG.starterLucci,
    starterCash: overrides.economy?.starterCash ?? extEcon.starterCash ?? DEFAULT_ECONOMY_CONFIG.starterCash,
    megaphoneFee: overrides.economy?.megaphoneFee ?? extEcon.megaphoneFee ?? DEFAULT_ECONOMY_CONFIG.megaphoneFee,
    coupleRingFee: overrides.economy?.coupleRingFee ?? extEcon.coupleRingFee ?? DEFAULT_ECONOMY_CONFIG.coupleRingFee,
    aiBattleReward: overrides.economy?.aiBattleReward ?? extEcon.aiBattleReward,
    guildCreateFee:
      overrides.economy?.guildCreateFee ?? extEcon.guildCreateFee ?? DEFAULT_ECONOMY_CONFIG.guildCreateFee,
    marketTaxBps:
      overrides.economy?.marketTaxBps ??
      parseIntEnv("BNB_MARKET_TAX_BPS", extEcon.marketTaxBps ?? DEFAULT_ECONOMY_CONFIG.marketTaxBps, 0, 5000),
    exchangeTaxBps:
      overrides.economy?.exchangeTaxBps ??
      parseIntEnv("BNB_EXCHANGE_TAX_BPS", extEcon.exchangeTaxBps ?? DEFAULT_ECONOMY_CONFIG.exchangeTaxBps, 0, 5000),
    giftExpireDays:
      overrides.economy?.giftExpireDays ??
      parseIntEnv(
        "BNB_GIFT_EXPIRE_DAYS",
        extEcon.giftExpireDays ?? DEFAULT_ECONOMY_CONFIG.giftExpireDays,
        0,
        3650,
      ),
    expRate:
      overrides.economy?.expRate ??
      parseFloatEnv("BNB_EXP_RATE", extEcon.expRate ?? DEFAULT_ECONOMY_CONFIG.expRate, 0.1, 100),
    lucciRate:
      overrides.economy?.lucciRate ??
      parseFloatEnv("BNB_LUCCI_RATE", extEcon.lucciRate ?? DEFAULT_ECONOMY_CONFIG.lucciRate, 0.1, 100),
    uncatalogedExtendPrice:
      overrides.economy?.uncatalogedExtendPrice ??
      parseIntEnv(
        "BNB_UNCATALOGED_EXTEND_PRICE",
        extEcon.uncatalogedExtendPrice ?? DEFAULT_ECONOMY_CONFIG.uncatalogedExtendPrice,
        0,
        0xffff_ffff,
      ),
    uncatalogedExtendDays:
      overrides.economy?.uncatalogedExtendDays ??
      parseIntEnv(
        "BNB_UNCATALOGED_EXTEND_DAYS",
        extEcon.uncatalogedExtendDays ?? DEFAULT_ECONOMY_CONFIG.uncatalogedExtendDays,
        1,
        3650,
      ),
    uncatalogedSellLucci:
      overrides.economy?.uncatalogedSellLucci ??
      parseIntEnv(
        "BNB_UNCATALOGED_SELL_LUCCI",
        extEcon.uncatalogedSellLucci ?? DEFAULT_ECONOMY_CONFIG.uncatalogedSellLucci,
        0,
        0xffff_ffff,
      ),
    gachaCashPrice:
      overrides.economy?.gachaCashPrice ??
      parseIntEnv(
        "BNB_GACHA_CASH_PRICE",
        extEcon.gachaCashPrice ?? DEFAULT_ECONOMY_CONFIG.gachaCashPrice,
        0,
        0xffff_ffff,
      ),
    qmarkLucciReward:
      overrides.economy?.qmarkLucciReward ??
      parseIntEnv(
        "BNB_QMARK_LUCCI_REWARD",
        extEcon.qmarkLucciReward ?? DEFAULT_ECONOMY_CONFIG.qmarkLucciReward,
        0,
        0xffff_ffff,
      ),
    lucciBrickReward:
      overrides.economy?.lucciBrickReward ??
      parseIntEnv(
        "BNB_LUCCI_BRICK_REWARD",
        extEcon.lucciBrickReward ?? DEFAULT_ECONOMY_CONFIG.lucciBrickReward,
        0,
        0xffff_ffff,
      ),
    marketListingDays:
      overrides.economy?.marketListingDays ??
      parseIntEnv(
        "BNB_MARKET_LISTING_DAYS",
        extEcon.marketListingDays ?? DEFAULT_ECONOMY_CONFIG.marketListingDays,
        1,
        365,
      ),
    expPerLevel:
      overrides.economy?.expPerLevel ??
      parseIntEnv(
        "BNB_EXP_PER_LEVEL",
        extEcon.expPerLevel ?? DEFAULT_ECONOMY_CONFIG.expPerLevel,
        100,
        1_000_000,
      ),
    matchTimeLimitSec:
      overrides.economy?.matchTimeLimitSec ??
      parseIntEnv(
        "BNB_MATCH_TIME_LIMIT_SEC",
        extEcon.matchTimeLimitSec ?? DEFAULT_ECONOMY_CONFIG.matchTimeLimitSec,
        30,
        3600,
      ),
    maxInventoryItems: (() => {
      const raw =
        overrides.economy?.maxInventoryItems ??
        extEcon.maxInventoryItems ??
        DEFAULT_ECONOMY_CONFIG.maxInventoryItems;
      return Number.isFinite(raw) ? Math.max(1, Math.min(5_000, Math.trunc(raw))) : DEFAULT_ECONOMY_CONFIG.maxInventoryItems;
    })(),
    stackConsumables:
      overrides.economy?.stackConsumables ??
      extEcon.stackConsumables ??
      DEFAULT_ECONOMY_CONFIG.stackConsumables,
    maxBrickRewardsPerRound: (() => {
      const v =
        overrides.economy?.maxBrickRewardsPerRound ??
        extEcon.maxBrickRewardsPerRound ??
        DEFAULT_ECONOMY_CONFIG.maxBrickRewardsPerRound;
      if (!Number.isInteger(v) || v < 0 || v > 512) {
        throw new RangeError(`economy.maxBrickRewardsPerRound must be an integer in 0..512 (got ${v})`);
      }
      return v;
    })(),
    maxRoomsPerChannel: (() => {
      const v =
        overrides.economy?.maxRoomsPerChannel ??
        extEcon.maxRoomsPerChannel ??
        DEFAULT_ECONOMY_CONFIG.maxRoomsPerChannel;
      if (!Number.isInteger(v) || v < 1 || v > 255) {
        throw new RangeError(`economy.maxRoomsPerChannel must be an integer in 1..255 (got ${v})`);
      }
      return v;
    })(),
    maxMemosPerChar: (() => {
      const v =
        overrides.economy?.maxMemosPerChar ??
        extEcon.maxMemosPerChar ??
        DEFAULT_ECONOMY_CONFIG.maxMemosPerChar;
      if (!Number.isInteger(v) || v < 1 || v > 10_000) {
        throw new RangeError(`economy.maxMemosPerChar must be an integer in 1..10000 (got ${v})`);
      }
      return v;
    })(),
    maxUnclaimedGiftsPerChar: (() => {
      const v =
        overrides.economy?.maxUnclaimedGiftsPerChar ??
        extEcon.maxUnclaimedGiftsPerChar ??
        DEFAULT_ECONOMY_CONFIG.maxUnclaimedGiftsPerChar;
      if (!Number.isInteger(v) || v < 1 || v > 255) {
        throw new RangeError(`economy.maxUnclaimedGiftsPerChar must be an integer in 1..255 (got ${v})`);
      }
      return v;
    })(),
    gmMaxGrantAmount: (() => {
      const v =
        overrides.economy?.gmMaxGrantAmount ??
        extEcon.gmMaxGrantAmount ??
        DEFAULT_ECONOMY_CONFIG.gmMaxGrantAmount;
      if (!Number.isInteger(v) || v < 0 || v > 0xffff_ffff) {
        throw new RangeError(`economy.gmMaxGrantAmount must be an integer in 0..4294967295 (got ${v})`);
      }
      return v;
    })(),
    hostIdleWarnMs: (() => {
      const v =
        overrides.economy?.hostIdleWarnMs ??
        extEcon.hostIdleWarnMs ??
        DEFAULT_ECONOMY_CONFIG.hostIdleWarnMs;
      if (!Number.isInteger(v) || v < 0 || v > 3_600_000) {
        throw new RangeError(`economy.hostIdleWarnMs must be an integer in 0..3600000 (got ${v})`);
      }
      return v;
    })(),
    hostIdleTransferGraceMs: (() => {
      const v =
        overrides.economy?.hostIdleTransferGraceMs ??
        extEcon.hostIdleTransferGraceMs ??
        DEFAULT_ECONOMY_CONFIG.hostIdleTransferGraceMs;
      if (!Number.isInteger(v) || v < 1_000 || v > 3_600_000) {
        throw new RangeError(`economy.hostIdleTransferGraceMs must be an integer in 1000..3600000 (got ${v})`);
      }
      return v;
    })(),
    maxActiveMarketListings: (() => {
      const v =
        overrides.economy?.maxActiveMarketListings ??
        extEcon.maxActiveMarketListings ??
        DEFAULT_ECONOMY_CONFIG.maxActiveMarketListings;
      if (!Number.isInteger(v) || v < 1 || v > 500) {
        throw new RangeError(`economy.maxActiveMarketListings must be an integer in 1..500 (got ${v})`);
      }
      return v;
    })(),
    maxGuildPosts: (() => {
      const v =
        overrides.economy?.maxGuildPosts ??
        extEcon.maxGuildPosts ??
        DEFAULT_ECONOMY_CONFIG.maxGuildPosts;
      if (!Number.isInteger(v) || v < 1 || v > 10_000) {
        throw new RangeError(`economy.maxGuildPosts must be an integer in 1..10000 (got ${v})`);
      }
      return v;
    })(),
    maxGuildRequestsPerGuild: (() => {
      const v =
        overrides.economy?.maxGuildRequestsPerGuild ??
        extEcon.maxGuildRequestsPerGuild ??
        DEFAULT_ECONOMY_CONFIG.maxGuildRequestsPerGuild;
      if (!Number.isInteger(v) || v < 1 || v > 10_000) {
        throw new RangeError(`economy.maxGuildRequestsPerGuild must be an integer in 1..10000 (got ${v})`);
      }
      return v;
    })(),
    maxGuildRequestsPerChar: (() => {
      const v =
        overrides.economy?.maxGuildRequestsPerChar ??
        extEcon.maxGuildRequestsPerChar ??
        DEFAULT_ECONOMY_CONFIG.maxGuildRequestsPerChar;
      if (!Number.isInteger(v) || v < 1 || v > 500) {
        throw new RangeError(`economy.maxGuildRequestsPerChar must be an integer in 1..500 (got ${v})`);
      }
      return v;
    })(),
    maxBasketItems: (() => {
      const v =
        overrides.economy?.maxBasketItems ??
        extEcon.maxBasketItems ??
        DEFAULT_ECONOMY_CONFIG.maxBasketItems;
      if (!Number.isInteger(v) || v < 1 || v > 128) {
        throw new RangeError(`economy.maxBasketItems must be an integer in 1..128 (got ${v})`);
      }
      return v;
    })(),
    squarePkMapId: clampOverrideInt(
      overrides.economy?.squarePkMapId,
      extEcon.squarePkMapId ?? DEFAULT_ECONOMY_CONFIG.squarePkMapId,
      1,
      0xffff_ffff,
    ),
    freeRescuesPerRound: clampOverrideInt(
      overrides.economy?.freeRescuesPerRound,
      extEcon.freeRescuesPerRound ?? DEFAULT_ECONOMY_CONFIG.freeRescuesPerRound,
      0,
      255,
    ),
    voteKickTtlMs: clampOverrideInt(
      overrides.economy?.voteKickTtlMs,
      extEcon.voteKickTtlMs ?? DEFAULT_ECONOMY_CONFIG.voteKickTtlMs,
      5_000,
      300_000,
    ),
    dbBusyTimeoutMs: clampOverrideInt(
      overrides.economy?.dbBusyTimeoutMs,
      extEcon.dbBusyTimeoutMs ?? DEFAULT_ECONOMY_CONFIG.dbBusyTimeoutMs,
      100,
      60_000,
    ),
    guildInitialMemberLimit: (() => {
      const v =
        overrides.economy?.guildInitialMemberLimit ??
        extEcon.guildInitialMemberLimit ??
        DEFAULT_ECONOMY_CONFIG.guildInitialMemberLimit;
      if (!Number.isInteger(v) || v < 1 || v > 500) {
        throw new RangeError(`economy.guildInitialMemberLimit must be an integer in 1..500 (got ${v})`);
      }
      return v;
    })(),
    guildExpandStep: (() => {
      const v = overrides.economy?.guildExpandStep ?? extEcon.guildExpandStep ?? DEFAULT_ECONOMY_CONFIG.guildExpandStep;
      if (!Number.isInteger(v) || v < 1 || v > 100) {
        throw new RangeError(`economy.guildExpandStep must be an integer in 1..100 (got ${v})`);
      }
      return v;
    })(),
    guildMaxMemberLimit: (() => {
      const initLim =
        overrides.economy?.guildInitialMemberLimit ??
        extEcon.guildInitialMemberLimit ??
        DEFAULT_ECONOMY_CONFIG.guildInitialMemberLimit;
      const v =
        overrides.economy?.guildMaxMemberLimit ??
        extEcon.guildMaxMemberLimit ??
        DEFAULT_ECONOMY_CONFIG.guildMaxMemberLimit;
      if (!Number.isInteger(v) || v < 1 || v > 500 || (Number.isInteger(initLim) && v < initLim)) {
        throw new RangeError(
          `economy.guildMaxMemberLimit must be an integer in ${initLim}..500 (got ${v})`,
        );
      }
      return v;
    })(),
  };

  const extSettle = ext?.settlement ?? {};
  const settlement: SettlementConfig = {
    winExp: clampOverrideInt(overrides.settlement?.winExp, extSettle.winExp ?? DEFAULT_SETTLEMENT_CONFIG.winExp, 0, 100_000),
    drawExp: clampOverrideInt(overrides.settlement?.drawExp, extSettle.drawExp ?? DEFAULT_SETTLEMENT_CONFIG.drawExp, 0, 100_000),
    loseExp: clampOverrideInt(overrides.settlement?.loseExp, extSettle.loseExp ?? DEFAULT_SETTLEMENT_CONFIG.loseExp, 0, 100_000),
    killExp: clampOverrideInt(overrides.settlement?.killExp, extSettle.killExp ?? DEFAULT_SETTLEMENT_CONFIG.killExp, 0, 100_000),
    winLucci: clampOverrideInt(overrides.settlement?.winLucci, extSettle.winLucci ?? DEFAULT_SETTLEMENT_CONFIG.winLucci, 0, 1_000_000),
    drawLucci: clampOverrideInt(overrides.settlement?.drawLucci, extSettle.drawLucci ?? DEFAULT_SETTLEMENT_CONFIG.drawLucci, 0, 1_000_000),
    loseLucci: clampOverrideInt(overrides.settlement?.loseLucci, extSettle.loseLucci ?? DEFAULT_SETTLEMENT_CONFIG.loseLucci, 0, 1_000_000),
    killLucci: clampOverrideInt(overrides.settlement?.killLucci, extSettle.killLucci ?? DEFAULT_SETTLEMENT_CONFIG.killLucci, 0, 1_000_000),
    guildMatchBonus: clampOverrideInt(
      overrides.settlement?.guildMatchBonus,
      extSettle.guildMatchBonus ?? DEFAULT_SETTLEMENT_CONFIG.guildMatchBonus,
      0,
      255,
    ),
    winPoints: clampOverrideInt(overrides.settlement?.winPoints, extSettle.winPoints ?? DEFAULT_SETTLEMENT_CONFIG.winPoints, 0, 10_000),
    drawPoints: clampOverrideInt(overrides.settlement?.drawPoints, extSettle.drawPoints ?? DEFAULT_SETTLEMENT_CONFIG.drawPoints, 0, 10_000),
    losePoints: clampOverrideInt(overrides.settlement?.losePoints, extSettle.losePoints ?? DEFAULT_SETTLEMENT_CONFIG.losePoints, 0, 10_000),
    coupleWinPoints: clampOverrideInt(
      overrides.settlement?.coupleWinPoints,
      extSettle.coupleWinPoints ?? DEFAULT_SETTLEMENT_CONFIG.coupleWinPoints,
      0,
      10_000,
    ),
    coupleDrawPoints: clampOverrideInt(
      overrides.settlement?.coupleDrawPoints,
      extSettle.coupleDrawPoints ?? DEFAULT_SETTLEMENT_CONFIG.coupleDrawPoints,
      0,
      10_000,
    ),
    coupleLosePoints: clampOverrideInt(
      overrides.settlement?.coupleLosePoints,
      extSettle.coupleLosePoints ?? DEFAULT_SETTLEMENT_CONFIG.coupleLosePoints,
      0,
      10_000,
    ),
    stageClearKillScore: clampOverrideInt(
      overrides.settlement?.stageClearKillScore,
      extSettle.stageClearKillScore ?? DEFAULT_SETTLEMENT_CONFIG.stageClearKillScore,
      0,
      1_000_000,
    ),
    stageClearNpcScore: clampOverrideInt(
      overrides.settlement?.stageClearNpcScore,
      extSettle.stageClearNpcScore ?? DEFAULT_SETTLEMENT_CONFIG.stageClearNpcScore,
      0,
      1_000_000,
    ),
    stageClearWaveScore: clampOverrideInt(
      overrides.settlement?.stageClearWaveScore,
      extSettle.stageClearWaveScore ?? DEFAULT_SETTLEMENT_CONFIG.stageClearWaveScore,
      0,
      1_000_000,
    ),
    coupleRingThresholds: validateCoupleRingThresholds(
      overrides.settlement?.coupleRingThresholds ??
        extSettle.coupleRingThresholds ??
        DEFAULT_SETTLEMENT_CONFIG.coupleRingThresholds,
      "settlement.coupleRingThresholds",
    ),
  };

  const extRl = ext?.rateLimits ?? {};
  const rateLimits: RateLimitConfig = {
    loginWindowMs: clampOverrideInt(
      overrides.rateLimits?.loginWindowMs,
      extRl.loginWindowMs ?? DEFAULT_RATE_LIMIT_CONFIG.loginWindowMs,
      1_000,
      3_600_000,
    ),
    maxLoginFailsPerIp: clampOverrideInt(
      overrides.rateLimits?.maxLoginFailsPerIp,
      extRl.maxLoginFailsPerIp ?? DEFAULT_RATE_LIMIT_CONFIG.maxLoginFailsPerIp,
      1,
      10_000,
    ),
    maxRegistersPerIp: clampOverrideInt(
      overrides.rateLimits?.maxRegistersPerIp,
      extRl.maxRegistersPerIp ?? DEFAULT_RATE_LIMIT_CONFIG.maxRegistersPerIp,
      1,
      10_000,
    ),
    maxDupChecksPerIp: clampOverrideInt(
      overrides.rateLimits?.maxDupChecksPerIp,
      extRl.maxDupChecksPerIp ?? DEFAULT_RATE_LIMIT_CONFIG.maxDupChecksPerIp,
      1,
      10_000,
    ),
    megaphoneCooldownMs: clampOverrideInt(
      overrides.rateLimits?.megaphoneCooldownMs,
      extRl.megaphoneCooldownMs ?? DEFAULT_RATE_LIMIT_CONFIG.megaphoneCooldownMs,
      0,
      3_600_000,
    ),
    reportCooldownMs: clampOverrideInt(
      overrides.rateLimits?.reportCooldownMs,
      extRl.reportCooldownMs ?? DEFAULT_RATE_LIMIT_CONFIG.reportCooldownMs,
      0,
      3_600_000,
    ),
    maxDailyQmarkClaims: clampOverrideInt(
      overrides.rateLimits?.maxDailyQmarkClaims,
      extRl.maxDailyQmarkClaims ?? DEFAULT_RATE_LIMIT_CONFIG.maxDailyQmarkClaims,
      1,
      10_000,
    ),
    qmarkCooldownMs: clampOverrideInt(
      overrides.rateLimits?.qmarkCooldownMs,
      extRl.qmarkCooldownMs ?? DEFAULT_RATE_LIMIT_CONFIG.qmarkCooldownMs,
      0,
      3_600_000,
    ),
    couponWindowMs: clampOverrideInt(
      overrides.rateLimits?.couponWindowMs,
      extRl.couponWindowMs ?? DEFAULT_RATE_LIMIT_CONFIG.couponWindowMs,
      1_000,
      3_600_000,
    ),
    maxCouponsPerWindow: clampOverrideInt(
      overrides.rateLimits?.maxCouponsPerWindow,
      extRl.maxCouponsPerWindow ?? DEFAULT_RATE_LIMIT_CONFIG.maxCouponsPerWindow,
      1,
      1_000,
    ),
    guildInviteTtlMs: clampOverrideInt(
      overrides.rateLimits?.guildInviteTtlMs,
      extRl.guildInviteTtlMs ?? DEFAULT_RATE_LIMIT_CONFIG.guildInviteTtlMs,
      5_000,
      86_400_000,
    ),
    squareRoomCooldownMs: clampOverrideInt(
      overrides.rateLimits?.squareRoomCooldownMs,
      extRl.squareRoomCooldownMs ?? DEFAULT_RATE_LIMIT_CONFIG.squareRoomCooldownMs,
      0,
      3_600_000,
    ),
    chatWindowMs: (() => {
      const raw = overrides.rateLimits?.chatWindowMs ?? extRl.chatWindowMs ?? DEFAULT_RATE_LIMIT_CONFIG.chatWindowMs;
      return Number.isFinite(raw) ? Math.max(1_000, Math.min(3_600_000, Math.trunc(raw))) : DEFAULT_RATE_LIMIT_CONFIG.chatWindowMs;
    })(),
    maxChatPerWindow: (() => {
      const raw = overrides.rateLimits?.maxChatPerWindow ?? extRl.maxChatPerWindow ?? DEFAULT_RATE_LIMIT_CONFIG.maxChatPerWindow;
      return Number.isFinite(raw) ? Math.max(0, Math.min(10_000, Math.trunc(raw))) : DEFAULT_RATE_LIMIT_CONFIG.maxChatPerWindow;
    })(),
    socialWindowMs: (() => {
      const raw = overrides.rateLimits?.socialWindowMs ?? extRl.socialWindowMs ?? DEFAULT_RATE_LIMIT_CONFIG.socialWindowMs;
      return Number.isFinite(raw) ? Math.max(1_000, Math.min(3_600_000, Math.trunc(raw))) : DEFAULT_RATE_LIMIT_CONFIG.socialWindowMs;
    })(),
    maxMemosPerWindow: (() => {
      const raw = overrides.rateLimits?.maxMemosPerWindow ?? extRl.maxMemosPerWindow ?? DEFAULT_RATE_LIMIT_CONFIG.maxMemosPerWindow;
      return Number.isFinite(raw) ? Math.max(0, Math.min(10_000, Math.trunc(raw))) : DEFAULT_RATE_LIMIT_CONFIG.maxMemosPerWindow;
    })(),
    maxInvitesPerWindow: (() => {
      const raw = overrides.rateLimits?.maxInvitesPerWindow ?? extRl.maxInvitesPerWindow ?? DEFAULT_RATE_LIMIT_CONFIG.maxInvitesPerWindow;
      return Number.isFinite(raw) ? Math.max(0, Math.min(10_000, Math.trunc(raw))) : DEFAULT_RATE_LIMIT_CONFIG.maxInvitesPerWindow;
    })(),
    queryWindowMs: (() => {
      const raw = overrides.rateLimits?.queryWindowMs ?? extRl.queryWindowMs ?? DEFAULT_RATE_LIMIT_CONFIG.queryWindowMs;
      return Number.isFinite(raw) ? Math.max(1_000, Math.min(3_600_000, Math.trunc(raw))) : DEFAULT_RATE_LIMIT_CONFIG.queryWindowMs;
    })(),
    maxQueriesPerWindow: (() => {
      const raw = overrides.rateLimits?.maxQueriesPerWindow ?? extRl.maxQueriesPerWindow ?? DEFAULT_RATE_LIMIT_CONFIG.maxQueriesPerWindow;
      return Number.isFinite(raw) ? Math.max(0, Math.min(10_000, Math.trunc(raw))) : DEFAULT_RATE_LIMIT_CONFIG.maxQueriesPerWindow;
    })(),
    maxPasswordChangesPerWindow: (() => {
      const raw =
        overrides.rateLimits?.maxPasswordChangesPerWindow ??
        extRl.maxPasswordChangesPerWindow ??
        DEFAULT_RATE_LIMIT_CONFIG.maxPasswordChangesPerWindow;
      return Number.isFinite(raw)
        ? Math.max(0, Math.min(1_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.maxPasswordChangesPerWindow;
    })(),
    maxUdpPacketsPerSec: (() => {
      const raw =
        overrides.rateLimits?.maxUdpPacketsPerSec ??
        extRl.maxUdpPacketsPerSec ??
        DEFAULT_RATE_LIMIT_CONFIG.maxUdpPacketsPerSec;
      return Number.isFinite(raw)
        ? Math.max(0, Math.min(100_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.maxUdpPacketsPerSec;
    })(),
    maxUdpProbePacketsPerSec: (() => {
      const raw =
        overrides.rateLimits?.maxUdpProbePacketsPerSec ??
        extRl.maxUdpProbePacketsPerSec ??
        DEFAULT_RATE_LIMIT_CONFIG.maxUdpProbePacketsPerSec;
      return Number.isFinite(raw)
        ? Math.max(0, Math.min(10_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.maxUdpProbePacketsPerSec;
    })(),
    maxUdpRelayPeers: (() => {
      const raw =
        overrides.rateLimits?.maxUdpRelayPeers ??
        extRl.maxUdpRelayPeers ??
        DEFAULT_RATE_LIMIT_CONFIG.maxUdpRelayPeers;
      return Number.isFinite(raw)
        ? Math.max(1, Math.min(1_000_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.maxUdpRelayPeers;
    })(),
    udpRelayPeerTtlMs: (() => {
      const raw =
        overrides.rateLimits?.udpRelayPeerTtlMs ??
        extRl.udpRelayPeerTtlMs ??
        DEFAULT_RATE_LIMIT_CONFIG.udpRelayPeerTtlMs;
      return Number.isFinite(raw)
        ? Math.max(1_000, Math.min(86_400_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.udpRelayPeerTtlMs;
    })(),
    udpRelayPeerSweepIntervalMs: (() => {
      const raw =
        overrides.rateLimits?.udpRelayPeerSweepIntervalMs ??
        extRl.udpRelayPeerSweepIntervalMs ??
        DEFAULT_RATE_LIMIT_CONFIG.udpRelayPeerSweepIntervalMs;
      return Number.isFinite(raw)
        ? Math.max(1_000, Math.min(3_600_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.udpRelayPeerSweepIntervalMs;
    })(),
    maxUdpProbeIpTrackers: (() => {
      const raw =
        overrides.rateLimits?.maxUdpProbeIpTrackers ??
        extRl.maxUdpProbeIpTrackers ??
        DEFAULT_RATE_LIMIT_CONFIG.maxUdpProbeIpTrackers;
      return Number.isFinite(raw)
        ? Math.max(16, Math.min(10_000_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.maxUdpProbeIpTrackers;
    })(),
    udpProbeSweepIntervalMs: (() => {
      const raw =
        overrides.rateLimits?.udpProbeSweepIntervalMs ??
        extRl.udpProbeSweepIntervalMs ??
        DEFAULT_RATE_LIMIT_CONFIG.udpProbeSweepIntervalMs;
      // Unlike the relay sweep (>= 1_000 floor), the probe sweep doubles as a test/disable switch:
      // 0 (and only 0) disables the sweeper entirely; any other value clamps to 1_000..3_600_000.
      if (Number.isFinite(raw) && Math.trunc(raw) === 0) return 0;
      return Number.isFinite(raw)
        ? Math.max(1_000, Math.min(3_600_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.udpProbeSweepIntervalMs;
    })(),
    writeWindowMs: (() => {
      const raw =
        overrides.rateLimits?.writeWindowMs ??
        extRl.writeWindowMs ??
        DEFAULT_RATE_LIMIT_CONFIG.writeWindowMs;
      return Number.isFinite(raw)
        ? Math.max(1_000, Math.min(3_600_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.writeWindowMs;
    })(),
    maxWritesPerWindow: (() => {
      const raw =
        overrides.rateLimits?.maxWritesPerWindow ??
        extRl.maxWritesPerWindow ??
        DEFAULT_RATE_LIMIT_CONFIG.maxWritesPerWindow;
      return Number.isFinite(raw)
        ? Math.max(0, Math.min(10_000, Math.trunc(raw)))
        : DEFAULT_RATE_LIMIT_CONFIG.maxWritesPerWindow;
    })(),
    squareActionWindowMs: clampOverrideInt(
      overrides.rateLimits?.squareActionWindowMs,
      extRl.squareActionWindowMs ?? DEFAULT_RATE_LIMIT_CONFIG.squareActionWindowMs,
      1_000,
      3_600_000,
    ),
    maxSquareActionsPerWindow: clampOverrideInt(
      overrides.rateLimits?.maxSquareActionsPerWindow,
      extRl.maxSquareActionsPerWindow ?? DEFAULT_RATE_LIMIT_CONFIG.maxSquareActionsPerWindow,
      0,
      100_000,
    ),
    roomActionWindowMs: clampOverrideInt(
      overrides.rateLimits?.roomActionWindowMs,
      extRl.roomActionWindowMs ?? DEFAULT_RATE_LIMIT_CONFIG.roomActionWindowMs,
      1_000,
      3_600_000,
    ),
    maxRoomActionsPerWindow: clampOverrideInt(
      overrides.rateLimits?.maxRoomActionsPerWindow,
      extRl.maxRoomActionsPerWindow ?? DEFAULT_RATE_LIMIT_CONFIG.maxRoomActionsPerWindow,
      0,
      100_000,
    ),
    battleActionWindowMs: clampOverrideInt(
      overrides.rateLimits?.battleActionWindowMs,
      extRl.battleActionWindowMs ?? DEFAULT_RATE_LIMIT_CONFIG.battleActionWindowMs,
      1_000,
      3_600_000,
    ),
    maxBattleActionsPerWindow: clampOverrideInt(
      overrides.rateLimits?.maxBattleActionsPerWindow,
      extRl.maxBattleActionsPerWindow ?? DEFAULT_RATE_LIMIT_CONFIG.maxBattleActionsPerWindow,
      0,
      100_000,
    ),
  };

  const starterItems: StarterItemDef[] = (
    overrides.starterItems ??
    ext?.starterItems ??
    DEFAULT_STARTER_ITEMS
  ).map((it, idx) => {
    if (!Number.isFinite(it.itemId) || !Number.isFinite(it.quantity)) {
      throw new RangeError(
        `starterItems[${idx}] must have finite itemId and quantity (got itemId=${it.itemId}, quantity=${it.quantity})`,
      );
    }
    return {
      itemId: Math.max(1, Math.min(0xffff_ffff, Math.trunc(it.itemId))),
      quantity: Math.max(1, Math.min(9999, Math.trunc(it.quantity))),
    };
  });

  const bindHost = (overrides.bindHost ?? nonEmptyEnv("BNB_BIND_HOST") ?? extSrv.bindHost ?? "0.0.0.0").trim();
  const loginUdpPort = clampOverrideInt(
    overrides.loginUdpPort,
    parseIntEnv(
      "BNB_LOGIN_UDP_PORT",
      extSrv.loginUdpPort ?? (loginPort === 0 || loginPort >= 65535 ? 0 : loginPort + 1),
      0,
      65535,
    ),
    0,
    65535,
  );
  const metricsPort = clampOverrideInt(
    overrides.metricsPort,
    parseIntEnv("BNB_METRICS_PORT", extSrv.metricsPort ?? -1, -1, 65535),
    -1,
    65535,
  );
  const metricsHost = (overrides.metricsHost ?? nonEmptyEnv("BNB_METRICS_HOST") ?? extSrv.metricsHost ?? "127.0.0.1").trim();

  // Fail fast with an actionable message instead of a late opaque EADDRINUSE at bind time.
  assertNoPortCollisions(
    [
      ["loginTcp (BNB_LOGIN_PORT)", bindHost, loginPort],
      ["channelTcp (BNB_CHANNEL_PORT)", bindHost, channelPort],
      ["shopTcp (BNB_SHOP_PORT)", bindHost, shopPort],
      ["squareTcp (BNB_SQUARE_PORT)", bindHost, squarePort],
      ...(metricsPort >= 0 ? [(["metricsHttp (BNB_METRICS_PORT)", metricsHost, metricsPort]) as const] : []),
    ],
    [
      ["loginUdp (BNB_LOGIN_UDP_PORT)", bindHost, loginUdpPort],
      ["udpRelay (BNB_UDP_RELAY_PORT)", bindHost, udpRelayPort],
    ],
  );

  return {
    bindHost,
    publicIp,
    loginPort,
    loginUdpPort,
    channelPort,
    shopPort,
    squarePort,
    udpRelayPort,
    dbPath: (overrides.dbPath ?? nonEmptyEnv("BNB_DB_PATH") ?? extSrv.dbPath ?? "data/bnb_tw34.db").trim(),
    assetsDir: (overrides.assetsDir ?? nonEmptyEnv("BNB_ASSETS_DIR") ?? extSrv.assetsDir ?? "..").trim(),
    autoRegister: overrides.autoRegister ?? parseBoolEnv("BNB_AUTO_REGISTER", extSrv.autoRegister ?? true),
    enableOpenGmCommands:
      overrides.enableOpenGmCommands ??
      parseBoolEnv("BNB_OPEN_GM_COMMANDS", extSrv.enableOpenGmCommands ?? false),
    maxConnections: clampOverrideInt(
      overrides.maxConnections,
      parseIntEnv("BNB_MAX_CONNECTIONS", extSrv.maxConnections ?? 2048, 0, 65535),
      0,
      65535,
    ),
    maxConnectionsPerIp: clampOverrideInt(
      overrides.maxConnectionsPerIp,
      parseIntEnv("BNB_MAX_CONNECTIONS_PER_IP", extSrv.maxConnectionsPerIp ?? 64, 0, 65535),
      0,
      65535,
    ),
    idleTimeoutMs: clampOverrideInt(
      overrides.idleTimeoutMs,
      parseIntEnv("BNB_IDLE_TIMEOUT_MS", extSrv.idleTimeoutMs ?? 0, 0, 86_400_000),
      0,
      86_400_000,
    ),
    maintenanceIntervalMs: clampOverrideInt(
      overrides.maintenanceIntervalMs,
      parseIntEnv("BNB_MAINTENANCE_INTERVAL_MS", extSrv.maintenanceIntervalMs ?? 0, 0, 86_400_000),
      0,
      86_400_000,
    ),
    orphanReapIntervalMs: clampOverrideInt(
      overrides.orphanReapIntervalMs,
      parseIntEnv("BNB_ORPHAN_REAP_INTERVAL_MS", extSrv.orphanReapIntervalMs ?? 15_000, 0, 86_400_000),
      0,
      86_400_000,
    ),
    seedWelcomeCoupon:
      overrides.seedWelcomeCoupon ?? parseBoolEnv("BNB_SEED_WELCOME_COUPON", extSrv.seedWelcomeCoupon ?? true),
    welcomeCoupon: (() => {
      const extWc = ext?.welcomeCoupon ?? {};
      const ovWc = overrides.welcomeCoupon;
      const rawCode = ovWc?.code ?? extWc.code ?? DEFAULT_WELCOME_COUPON_CONFIG.code;
      if (typeof rawCode !== "string") {
        throw new RangeError("welcomeCoupon.code must be a string");
      }
      const code = rawCode.trim();
      if (code.length === 0 || code.length > 64 || /[\x00-\x20\x7f]/.test(code)) {
        throw new RangeError(
          `welcomeCoupon.code must be 1..64 printable non-whitespace characters (got ${JSON.stringify(rawCode)})`,
        );
      }
      const checkInt = (name: string, val: number, min: number, max: number): number => {
        if (!Number.isInteger(val) || val < min || val > max) {
          throw new RangeError(`welcomeCoupon.${name} must be an integer in ${min}..${max} (got ${val})`);
        }
        return val;
      };
      return {
        code,
        itemId: checkInt("itemId", ovWc?.itemId ?? extWc.itemId ?? DEFAULT_WELCOME_COUPON_CONFIG.itemId, 1, 0xffff_ffff),
        quantity: checkInt(
          "quantity",
          ovWc?.quantity ?? extWc.quantity ?? DEFAULT_WELCOME_COUPON_CONFIG.quantity,
          1,
          0xffff_ffff,
        ),
        days: checkInt("days", ovWc?.days ?? extWc.days ?? DEFAULT_WELCOME_COUPON_CONFIG.days, 0, 36_500),
        maxUses: checkInt(
          "maxUses",
          ovWc?.maxUses ?? extWc.maxUses ?? DEFAULT_WELCOME_COUPON_CONFIG.maxUses,
          1,
          0xffff_ffff,
        ),
      };
    })(),
    matchLoadTimeoutMs: clampOverrideInt(
      overrides.matchLoadTimeoutMs,
      parseIntEnv("BNB_MATCH_LOAD_TIMEOUT_MS", extSrv.matchLoadTimeoutMs ?? 30_000, 100, 300_000),
      100,
      300_000,
    ),
    matchReturnProbeMs: clampOverrideInt(
      overrides.matchReturnProbeMs,
      parseIntEnv("BNB_MATCH_RETURN_PROBE_MS", extSrv.matchReturnProbeMs ?? 6_000, 50, 60_000),
      50,
      60_000,
    ),
    matchForceReturnMs: clampOverrideInt(
      overrides.matchForceReturnMs,
      parseIntEnv("BNB_MATCH_FORCE_RETURN_MS", extSrv.matchForceReturnMs ?? 15_000, 100, 300_000),
      100,
      300_000,
    ),
    minPasswordLength: clampOverrideInt(
      overrides.minPasswordLength,
      parseIntEnv("BNB_MIN_PASSWORD_LEN", extSrv.minPasswordLength ?? 1, 1, 128),
      1,
      128,
    ),
    argon2MemoryKb: clampOverrideInt(
      overrides.argon2MemoryKb,
      parseIntEnv("BNB_ARGON2_MEMORY_KB", extSrv.argon2MemoryKb ?? 4096, 4096, 1_048_576),
      4096,
      1_048_576,
    ),
    argon2TimeCost: clampOverrideInt(
      overrides.argon2TimeCost,
      parseIntEnv("BNB_ARGON2_TIME_COST", extSrv.argon2TimeCost ?? 1, 1, 20),
      1,
      20,
    ),
    enableChatFilter:
      overrides.enableChatFilter ?? parseBoolEnv("BNB_ENABLE_CHAT_FILTER", extSrv.enableChatFilter ?? false),
    strictMapValidation:
      overrides.strictMapValidation ?? parseBoolEnv("BNB_STRICT_MAP_VALIDATION", extSrv.strictMapValidation ?? false),
    strictMapTileValidation:
      overrides.strictMapTileValidation ??
      parseBoolEnv("BNB_STRICT_MAP_TILE_VALIDATION", extSrv.strictMapTileValidation ?? false),
    strictStartValidation:
      overrides.strictStartValidation ??
      parseBoolEnv("BNB_STRICT_START_VALIDATION", extSrv.strictStartValidation ?? false),
    allowBeanfunAutoLogin:
      overrides.allowBeanfunAutoLogin ??
      parseBoolEnv("BNB_ALLOW_BEANFUN_AUTO_LOGIN", extSrv.allowBeanfunAutoLogin ?? true),
    maxLoginsPerIpWindow: clampOverrideInt(
      overrides.maxLoginsPerIpWindow,
      parseIntEnv("BNB_MAX_LOGINS_PER_IP_WINDOW", extSrv.maxLoginsPerIpWindow ?? 0, 0, 100_000),
      0,
      100_000,
    ),
    configFile,
    logFormat,
    metricsPort,
    metricsHost,
    metricsToken: validateMetricsToken(overrides.metricsToken ?? process.env.BNB_METRICS_TOKEN ?? "", "metricsToken"),
    economy,
    settlement,
    rateLimits,
    starterItems,
    extraShopItems: overrides.extraShopItems ?? ext?.extraShopItems ?? [],
    extraMaps: overrides.extraMaps ?? ext?.extraMaps ?? [],
    extraPackages: overrides.extraPackages ?? ext?.extraPackages ?? [],
    extraQuests: overrides.extraQuests ?? ext?.extraQuests ?? [],
    gachaPool: normalizeWeightedPoolConfig(overrides.gachaPool ?? ext?.gachaPool ?? [], "gachaPool"),
    eggPool: normalizeWeightedPoolConfig(overrides.eggPool ?? ext?.eggPool ?? [], "eggPool"),
    guildTierThresholds: validateGuildTierThresholds(
      overrides.guildTierThresholds ?? ext?.guildTierThresholds ?? [...DEFAULT_GUILD_TIER_THRESHOLDS],
      "guildTierThresholds",
    ),
    chargeUrl: validateChargeUrl(
      overrides.chargeUrl ?? nonEmptyEnv("BNB_CHARGE_URL") ?? ext?.chargeUrl ?? "",
      "chargeUrl",
    ),
    motd: validateMotd(overrides.motd ?? nonEmptyEnv("BNB_MOTD") ?? ext?.motd ?? "歡迎來到爆爆王 TW v34 伺服器！"),
    verbose: overrides.verbose ?? parseBoolEnv("BNB_VERBOSE", extSrv.verbose ?? false),
    channels: overrides.channels ?? ext?.channels ?? [
      {
        id: 1,
        name: "自由頻道 1",
        serverGroup: 18, // TW v34: client renders cells enterable only when stored group is 18 (sub_65D027 maps 18->10 on the wire)
        channelType: 1, // Normal 8-slot battle channel (sub_6214B3: allows all maps incl. rookie)
        tabSlot: 1, // 自由 tab
        maxUsers: 500,
        minLevel: 0,
        maxLevel: 999,
        port: channelPort,
      },
      {
        id: 2,
        name: "自由頻道 2",
        serverGroup: 18,
        channelType: 10, // Normal 8-slot battle channel
        tabSlot: 1, // 自由 tab
        maxUsers: 500,
        minLevel: 0,
        maxLevel: 999,
        port: channelPort,
      },
      {
        id: 3,
        name: "激戰頻道 1",
        serverGroup: 18,
        channelType: 43, // 10-slot ladder/team battle channel (sub_62136D: 43..71)
        tabSlot: 1, // 自由 tab (any level; 段位 tab is reserved for 16+ ladder channels)
        maxUsers: 300,
        minLevel: 0,
        maxLevel: 999,
        port: channelPort,
      },
      {
        id: 4,
        name: "交易聊天頻道",
        serverGroup: 18,
        channelType: 128, // 12-slot exchange/chat channel (sub_621479)
        tabSlot: 3, // 特殊 tab (special-function channel)
        maxUsers: 300,
        minLevel: 0,
        maxLevel: 999,
        port: channelPort,
      },
    ],
  };
}

/**
 * Collect advisory security/operational warnings for permissive development defaults.
 * `enableOpenGmCommands` always warns; other checks trigger when `bindHost` or `publicIp` is non-loopback.
 */
export function collectInsecureConfigWarnings(config: ServerConfig): string[] {
  const warnings: string[] = [];
  if (config.enableOpenGmCommands) {
    warnings.push(
      "BNB_OPEN_GM_COMMANDS=true grants /lucci, /cash, /notice, /kick, /ban, /unban, /give, /who, /help to every authenticated player",
    );
  }
  if (config.metricsPort >= 0 && !isLoopbackHost(config.metricsHost) && !config.metricsToken) {
    warnings.push(
      `HTTP /metrics is bound to non-loopback ${config.metricsHost}:${config.metricsPort} without BNB_METRICS_TOKEN`,
    );
  }
  const exposed = !isLoopbackHost(config.bindHost) || !isLoopbackHost(config.publicIp);
  if (exposed) {
    if (config.autoRegister) {
      warnings.push("BNB_AUTO_REGISTER=true allows automatic account creation on login (set false in production)");
    }
    if (config.allowBeanfunAutoLogin) {
      warnings.push(
        "BNB_ALLOW_BEANFUN_AUTO_LOGIN=true allows passwordless C->S 4 Beanfun auto-login/registration (set false in production)",
      );
    }
    if (config.minPasswordLength < 6) {
      warnings.push(`BNB_MIN_PASSWORD_LEN=${config.minPasswordLength} allows weak passwords (recommend >= 6)`);
    }
    if (config.argon2MemoryKb < 19456 || config.argon2TimeCost < 2) {
      warnings.push(
        `Argon2id cost (${config.argon2MemoryKb} KiB, time=${config.argon2TimeCost}) is below production baseline (19456 KiB, time=2)`,
      );
    }
    if (config.seedWelcomeCoupon) {
      warnings.push(
        `BNB_SEED_WELCOME_COUPON=true seeds the default ${config.welcomeCoupon.code} coupon on startup`,
      );
    }
    if (config.idleTimeoutMs === 0) {
      warnings.push("BNB_IDLE_TIMEOUT_MS=0 disables idle TCP session reaping");
    }
    if (config.maintenanceIntervalMs === 0) {
      warnings.push("BNB_MAINTENANCE_INTERVAL_MS=0 disables periodic DB expiry/WAL maintenance");
    }
    if (config.orphanReapIntervalMs === 0) {
      warnings.push(
        "BNB_ORPHAN_REAP_INTERVAL_MS=0 disables periodic orphaned room/reservation/auth-token/rate-limit reaping",
      );
    }
  }
  return warnings;
}

/**
 * Login UDP probe port adjacency check. The TW v34 client (only in builds where `HasFlag(25)`
 * holds — never in stock TW) derives the probe target as `loginPort + 1`:
 * `LOWORD(*(u16*)(dword_8D2760 + 28)) + 1` (CA.exe `sub_5CADEE`). An operator who moves the probe
 * listener elsewhere (`BNB_LOGIN_UDP_PORT` / `server.loginUdpPort`) leaves that derived port
 * permanently silent. Flag 25 is disabled in stock TW v34 (nation-keyed flag map, embedded
 * `xml/init` has `taiwan`), so this is a startup advisory — not an error. Deliberately silent
 * while `loginPort === 0` (ephemeral test binding, where the advertised port is meaningless).
 */
export function collectLoginUdpPortWarnings(config: ServerConfig): string[] {
  if (config.loginPort === 0) return [];
  if (config.loginPort >= 65535) {
    return [
      `Login TCP runs on :${config.loginPort}; a client deriving loginPort + 1 computes :0 (u16 wrap) which is not a usable probe target — ` +
        `the login UDP probe is unreachable at any advertised port. Pin BNB_LOGIN_PORT below 65535 (or a dedicated BNB_LOGIN_UDP_PORT) if you rely on the probe. ` +
        `Advisory only (stock TW v34 disables the probe via flag 25).`,
    ];
  }
  const expected = config.loginPort + 1;
  if (config.loginUdpPort === expected) return [];
  const listening =
    config.loginUdpPort === 0
      ? "disabled/ephemeral (BNB_LOGIN_UDP_PORT=0)"
      : `:${config.loginUdpPort}`;
  return [
    `Login UDP probe listens ${listening}, but clients probing loginPort + 1 (:${expected}) get silence — ` +
      `bind BNB_LOGIN_UDP_PORT=${expected} (or leave it unset) to serve the documented probe contract. ` +
      `Advisory only (stock TW v34 disables the probe via flag 25).`,
  ];
}

interface ShadowedServerConfigKey {
  key: keyof ServerRuntimeConfigOverrides;
  envVar: string;
  jsonValue: string | number | boolean;
  envValue: string;
}

/**
 * Detect `BNB_CONFIG_FILE` `server.*` entries that are shadowed by non-empty `BNB_*` environment variables
 * (common inside Docker / docker-compose containers where default `ENV` values are set).
 */
export function findShadowedServerConfigKeys(
  configFile: string,
  env: NodeJS.ProcessEnv = process.env,
): ShadowedServerConfigKey[] {
  const trimmed = configFile.trim();
  if (!trimmed) return [];
  const ext = loadExternalConfigFile(trimmed, 3840, 3842);
  const srv = ext.server;
  if (!srv) return [];
  const shadowed: ShadowedServerConfigKey[] = [];
  for (const key of Object.keys(srv) as Array<keyof ServerRuntimeConfigOverrides>) {
    const jsonValue = srv[key];
    if (jsonValue === undefined) continue;
    const envNames = SERVER_KEY_TO_ENV[key];
    for (const envVar of envNames) {
      const envValue = nonEmptyEnv(envVar, env);
      if (envValue !== undefined) {
        shadowed.push({ key, envVar, jsonValue, envValue: envValue.trim() });
        break;
      }
    }
  }
  return shadowed;
}
