/**
 * Shared in-memory runtime world state across Login, Channel/Game, Shop/Market, and Square services.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildClientChannels } from "../codec/channelIdentity.ts";
import { effectiveSquareCapacity, MAX_SQUARE_PLAYER_SLOTS } from "../codec/clientLimits.ts";
import type { EncodedSmartStream } from "../codec/smartStream.ts";
import { isExchangeChannel, isTenSlotChannel, TW_TZ_OFFSET_MS } from "../codec/structs.ts";
import type { ChannelDef, ServerConfig } from "../config.ts";
import {
  type MapDestructibleGrid,
  loadMapDestructibleGridsFromAssets,
  PACK_KEY_FX,
  parsePackIndex,
} from "../crypto/packArchive.ts";
import {
  type ClientSsdBundle,
  type MapDef,
  type QuestDef,
  type ResolvedWeightedPool,
  type ShopItemDef,
  type ShopItemRole,
  type ShopPackageEntry,
  applyCompiledChatFilter,
  buildStackableItemIds,
  compileChatFilter,
  containsChatFilterMatch,
  decodeFilterStrings,
  encodeChannelListStream,
  encodeEmptyListStream,
  encodeItemCatalogStream,
  encodeMapListStream,
  encodePackageMapStream,
  encodeShopStockStream,
  encodeShopStringTableStream,
  loadClientSsdAssets,
  mergeServerCatalogs,
} from "../data/catalogs.ts";
import type { CharacterRow, GameDatabase } from "../db/database.ts";
import type { ClientSession, ExchangeOffer } from "../net/session.ts";
import { type Logger, createLogger } from "../util/logger.ts";
import { readFileCappedSync, MAX_PACK_INDEX_BYTES } from "../util/file.ts";
import { MAX_ROOM_PASSWORD_LEN, MAX_ROOM_TITLE_LEN, stripControlChars } from "../util/text.ts";

export interface ChannelUserTallyInput {
  closed: boolean;
  service: string;
  isAuthenticated: boolean;
  channelId: number;
  players: { length: number };
}

/**
 * Single O(sessions) tally of authenticated channel-lobby players per advertised channel.
 * `getMetricsSnapshot()` previously called `countChannelUsers()` per advertised channel —
 * O(channels × sessions) per request (unauthenticated clients included), i.e. up to
 * ~2M iterations per /health scrape with 1024 channels × 2048 sessions. One pass is enough:
 * the per-channel count is a pure reduction over the same predicate.
 */
export function tallyChannelUsers(sessions: Iterable<ChannelUserTallyInput>): Map<number, number> {
  const out = new Map<number, number>();
  for (const s of sessions) {
    if (s.closed || s.service !== "channel" || !s.isAuthenticated || s.channelId <= 0) continue;
    out.set(s.channelId, (out.get(s.channelId) ?? 0) + s.players.length);
  }
  return out;
}

export const AUTH_TOKEN_TTL_MS = 86_400_000; // 24 hours
/** Hard ceiling on cached auth tokens to prevent unbounded memory growth under login floods. */
const MAX_AUTH_TOKENS = 16_384;
/** Hard ceiling on distinct IP keys per sliding-window rate-limit map (bounds memory under IP rotation floods). */
export const MAX_IP_RATE_TRACKERS = 16_384;
/** Hard ceiling on distinct account/character keys per rate-limit or cooldown map (bounds memory under churn). */
export const MAX_ACCOUNT_RATE_TRACKERS = 16_384;
/** TTL for Square PK / shortcut room reservations before expiry. */
export const SQUARE_RESERVATION_TTL_MS = 60_000;

export interface WorldMetrics {
  startedAt: number;
  tcpConnectionsAccepted: number;
  tcpConnectionsRejected: number;
  packetsDispatched: number;
  framingErrors: number;
  malformedPackets: number;
  handlerErrors: number;
  matchesStarted: number;
  matchesSettled: number;
  marketTrades: number;
  marketTaxCollectedLucci: number;
  maintenanceRuns: number;
  udpPacketsRelayed: number;
  udpPacketsDropped: number;
  udpProbeReplies: number;
  udpProbeThrottled: number;
  udpSocketErrors: number;
  udpProbeMalformed: number;
  queryRateLimited: number;
  chatRateLimited: number;
  memoRateLimited: number;
  inviteRateLimited: number;
  authRateLimited: number;
  couponRateLimited: number;
  qmarkRateLimited: number;
  megaphoneRateLimited: number;
  reportRateLimited: number;
  squareRoomRateLimited: number;
  writeRateLimited: number;
  squareActionRateLimited: number;
  roomActionRateLimited: number;
  battleActionRateLimited: number;
  mapTileRejected: number;
  /** Count of S->C packets dropped at send() time because the serialized payload exceeded MAX_RX_PACKET_LEN (131,070 B). */
  oversizedPacketsDropped: number;
}

interface AuthTokenEntry {
  authKey: number;
  accountId: number;
  charId: number;
  username: string;
  nickname: string;
  targetChannelId: number;
  targetChannelType: number;
  /** Last non-Square channel remembered before redirecting into Square (C->S 388 -> 389 / PK). */
  previousChannelId?: number;
  previousChannelType?: number;
  /** Client IP observed when this token was issued via login TCP (binds unattached UDP relay packets). */
  issuedIp?: string;
  issuedAt: number;
}

export interface RoomSlot {
  slotIdx: number;
  state: "open" | "closed" | "player" | "ai";
  session: ClientSession | null;
  playerIdx: number;
  authKey: number;
  charId: number;
  selectedChar: number;
  teamId: number;
  ready: boolean;
  aiDifficulty: number;
  /** Exchange offer when room is an exchange room. */
  exchangeOffer?: ExchangeOffer;
  /** Live match counters. */
  alive: boolean;
  trapped: boolean;
  kills: number;
  /** Number of eliminations suffered this round (CSurvivalComponent S->C 155 & S->C 151 survivalB). */
  deaths: number;
  loaded: boolean;
  endAcked: boolean;
  lives: number;
  /** Designated team captain for `gameMode === 12` (CCaptainComponent). */
  isCaptain: boolean;
  /** Last slot (`0..7`) that eliminated this slot this round, or `0xff` if unknown/self. */
  lastKillerSlot: number;
  /** Remaining free `C->S 113 subType=14` rescue-coin uses granted for this round (default 3; blocks infinite free escape). */
  freeRescuesLeft: number;
  /** Optional prepare-room appearance/toggle flag updated by `C->S 98`. */
  appearanceFlag: number;
}

interface RoomVoteKickState {
  targetAuthKey: number;
  targetCharId: number;
  targetNickname: string;
  initiatorCharId: number;
  startedAt: number;
  yesVotes: Set<number>;
  noVotes: Set<number>;
}

interface ResolvedMapStartInfo {
  mapDef: MapDef | undefined;
  /** 0-based index into `world.maps` (matches `S->C 206` table read by `sub_5094E2`). */
  catalogIdx: number;
  /** 0-based index of `Map/<fileName>` inside `Fx.idx` (`sub_52EEF7` order, read by `sub_52E70C`). */
  fxMapIdx: number;
  /** Exact `Map/<fileName>` basename (without `Map/` prefix) validated by `_mbsnbcmp` in `sub_5015A8`. */
  fileName: string;
}

interface RoomBomb {
  bombId: number;
  ownerSlot: number;
  x: number;
  y: number;
  style: number;
  flags: number;
  placedAt: number;
}

export interface GameRoom {
  roomId: number;
  roomKey: number;
  channelId: number;
  channelType: number;
  kind: "battle" | "practice" | "chatting" | "exchange";
  title: string;
  password: string;
  gameMode: number;
  roomOption: number;
  mapId: number;
  mapCode: number;
  maxPlayers: number;
  hostSlot: number;
  isPlaying: boolean;
  /** Creation timestamp (ms) used to reap unjoined orphan empty rooms (e.g. Square PK shortcuts). */
  createdAt: number;
  /** Match state */
  roundId: number;
  randSeed: number;
  mapSeq: number;
  matchStartedAt: number;
  timeLimitSec: number;
  nextBombId: number;
  bombs: Map<number, RoomBomb>;
  activeItemBoxIds: Set<number>;
  /** Slots 0..9 (0..7 standard players, 8..9 extended slots) */
  slots: RoomSlot[];
  /** Guards maybeEmitMatchStart so duplicate C->S 130 cannot re-emit S->C 137 or reset round timeout. */
  matchStarted: boolean;
  /** Guards finishMatch against double-settlement within the same round. */
  matchSettled: boolean;
  /** Deduplicates broken destructible bricks ("x,y") per round so CS 134 cannot farm unlimited items. */
  brokenBricks: Set<number>;
  /** Monotonic total count of bricks credited this round (stays bounded even after pushing a second movable box onto a cleared cell). */
  brokenBrickCount: number;
  /** Per-round mutable copy of `tileGrid.destructibleMask` (`0`=empty, `1`=fixed, `2`=movable) updated by `C->S 110` pushes & `C->S 134` breaks. */
  liveBoxMask: Uint8Array | null;
  /** Reference to the `MapDestructibleGrid` from which `liveBoxMask` was cloned (re-syncs cleanly if swapped). */
  liveBoxGridRef: MapDestructibleGrid | null;
  /** Number of distinct teams present among active player/AI slots when the round started (blocks 0ms same-team PvP win farm). */
  startDistinctTeams: number;
  /** Count of player-dropped ground items (`C->S 132`) this round (capped against entity-flood). */
  droppedItemCount: number;
  /** Number of distinct teams assigned a captain at round start (`gameMode === 12`). */
  captainTeamsAssigned: number;
  /** Last enemy slot (`0..7`) that eliminated a designated captain this round, or `0xffffffff`. */
  captainKillerSlot: number;
  /** Completed StageClear wave advances (`C->S 128`, `stageVal > 0`) this round (`gameMode === 14`). */
  stageClearWave: number;
  /** Deduplicated destroyed NPC sync object IDs (`C->S 138`) this round (`gameMode === 14`). */
  stageClearNpcKills: Set<number>;
  /** Painted/captured tile ownership `((y & 0xff) << 8) | (x & 0xff) -> teamId` (`gameMode === 2` CBulaComponent). */
  bulaTiles: Map<number, number>;
  /** Deduplicated caught/expired rabbit NPC IDs (`C->S 120 subType=0`) this round (`gameMode === 4` CRabbitCatchComponent). */
  caughtRabbits: Set<number>;
  /** Per-slot caught rabbit count (`slotIdx -> count`) this round (`gameMode === 4`). */
  rabbitSlotScores: Map<number, number>;
  /** Per-team caught rabbit count (`teamId -> count`) this round (`gameMode === 4`). */
  rabbitTeamScores: Map<number, number>;
  /** Active bomb carrier slot (`0..7`), or `-1` when unassigned (`gameMode === 13` CTimebombComponent). */
  timebombHolderSlot: number;
  /** One-shot map-load timeout timer (auto-starts round if a player stalls without C->S 130). */
  matchLoadTimer?: ReturnType<typeof setTimeout>;
  /** Wall-clock ms when all non-host human slots became ready in a waiting battle room (AFK host tracker). */
  allReadySinceMs?: number;
  /** Wall-clock ms when `S->C 118` (BanChiefWarning kind=0) was emitted to the idle host. */
  hostWarnedAtMs?: number;
  /** One-shot round timeout timer (auto-draws when timeLimitSec elapses). */
  matchTimeoutTimer?: ReturnType<typeof setTimeout>;
  /** One-shot post-match S->C 185 probe timer (cleared on C->S 146 completion or room close). */
  matchReturnTimer?: ReturnType<typeof setTimeout>;
  /** One-shot post-probe fallback timer forcing return to prepare room if a player withholds C->S 146. */
  matchForceReturnTimer?: ReturnType<typeof setTimeout>;
}

export interface SquarePlayerState {
  slotIdx: number;
  session: ClientSession;
  authKey: number;
  charId: number;
  selectedChar: number;
  teamOrColor: number;
  x: number;
  y: number;
  dir: number;
  state: number;
}

/**
 * Persistent Square Domino chain state matching CDominoManager (`SC 343` sub_5E9DC0, `SC 346` sub_5F6947, `SC 347` sub_5F637F).
 * Direction table from CA.exe `dword_8C81BC` (8 x int32):
 *   0 = (-1, 0) left, 1 = (0, -1) up, 2 = (+1, 0) right, 3 = (0, +1) down.
 */
export interface DominoState {
  id: number;
  startX: number;
  startY: number;
  headX: number;
  headY: number;
  /** Last appended dir (0..3), or -2 when no links appended yet. */
  lastDir: number;
  dirs: number[];
  /** 0 = idle/building, 2 = toppling/ignited (emits trailing u32 igniteTick in SC 343). */
  state: number;
  igniteTick: number;
  /** Optional creator character ID for per-player Square domino cap enforcement. */
  ownerCharId?: number;
  /** Wall-clock ms when ignited (`state = 2`) for post-topple TTL pruning (0/undefined = manual test override). */
  ignitedAtMs?: number;
  /**
   * Wall-clock ms when the chain was created or last extended for stale-chain pruning (0/undefined = manual test override).
   * Un-ignited (`state !== 2`) chains that are never toppled would otherwise occupy a `MAX_DOMINO_CHAINS` slot forever.
   */
  updatedAtMs?: number;
}

/** Fold ASCII `A-Z` to `a-z` only, matching SQLite's built-in `COLLATE NOCASE` (preserving CP950 fullwidth `Ａ`/`ａ`). */
export function foldAsciiLower(s: string): string {
  return s.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32));
}

export class WorldState {
  public readonly config: ServerConfig;
  public readonly db: GameDatabase;
  /** Advertised entries, including the implicit Square fallback when there is room. */
  public readonly clientChannels: ChannelDef[];
  private readonly implicitSquare: ChannelDef | undefined;

  /** Pre-built cached SmartStreams ready to send on wire. */
  public readonly channelListStream: EncodedSmartStream;
  public readonly mapListStream: EncodedSmartStream;
  public readonly itemCatalogStream: EncodedSmartStream;
  public readonly shopStockStream: EncodedSmartStream;
  public readonly packageMapStream: EncodedSmartStream;
  public readonly shopStringTableStream: EncodedSmartStream;
  public readonly emptyListStream: EncodedSmartStream;
  /** Optional real client .ssd tables for C->S 0 dynamic resource sync. */
  public readonly ssdAssets: ClientSsdBundle;

  /** Active TCP sessions across all listeners. */
  public readonly sessions = new Set<ClientSession>();
  /** Secondary O(1) index of authenticated TCP sessions keyed by `player.authKey` (used by UDP relay). */
  public readonly sessionsByAuthKey = new Map<number, Set<ClientSession>>();
  /** Live count of registered peers in the UDP P2P relay peer table (maintained by net/udp.ts; backs the `bnb_udp_relay_peers` gauge). */
  public udpRelayPeers = 0;
  /** Live count of tracked source IPs in the login-UDP probe per-IP PPS table (maintained by net/udp.ts; backs the `bnb_udp_probe_tracked_ips` gauge). */
  public udpProbeTrackedIps = 0;
  /** Auth tokens issued at login for cross-server handoff (C->S 6 / C->S 37). */
  public readonly authTokens = new Map<number, AuthTokenEntry>();

  /** Rooms indexed by channelId -> (roomId -> GameRoom). */
  public readonly roomsByChannel = new Map<number, Map<number, GameRoom>>();

  /** Square (Secret Garden) connected players by slotIdx. */
  public readonly squarePlayers = new Map<number, SquarePlayerState>();
  public readonly squareDominoes = new Map<number, DominoState>();
  /** Pending Square water-bomb detonation timers (bombId -> timeout) emitting S->C 339. */
  public readonly squareBombTimers = new Map<number, ReturnType<typeof setTimeout>>();
  /** Owner Square slot index for each active ticking bomb (bombId -> slotIdx) for per-player caps. */
  public readonly squareBombOwnerById = new Map<number, number>();
  /** Per-character QMark roulette anti-farm tracker (survives socket reconnect). */
  public readonly lastQmarkByCharId = new Map<number, number>();
  /**
   * In-memory mirror of daily QMark roulette count (`charId -> { day, count }`) retained for observability/tests.
   * Authoritative daily cap enforcement lives in SQLite table `qmark_daily` (`db.tryConsumeDailyQmark`).
   */
  public readonly dailyQmarkByCharId = new Map<number, { day: number; count: number }>();
  /** Per-character megaphone cooldown tracker (survives socket reconnect). */
  public readonly lastMegaphoneByCharId = new Map<number, number>();
  /** Per-character player-report cooldown tracker (survives socket reconnect). */
  public readonly lastReportByCharId = new Map<number, number>();
  /** Per-character Square battle-room shortcut cooldown tracker (survives socket reconnect). */
  public readonly lastSquareRoomByCharId = new Map<number, number>();
  /** Per-account coupon redemption attempt timestamps (sliding window, isolated per server instance). */
  public readonly couponAttemptsByAccount = new Map<number, number[]>();
  public readonly chatAttemptsByAccount = new Map<number, number[]>();
  public readonly memoAttemptsByAccount = new Map<number, number[]>();
  public readonly inviteAttemptsByAccount = new Map<number, number[]>();
  /** Per-account paginated market/guild DB query timestamps (sliding window against LIKE/list flood). */
  public readonly queryAttemptsByAccount = new Map<number, number[]>();
  /** Per-account password-change (C->S 36) Argon2id attempt timestamps (blocks valid-password hash CPU DoS). */
  public readonly passwordChangeAttemptsByAccount = new Map<number, number[]>();
  /** Per-account mutating SQLite write timestamps (sliding window against economy/market/guild write floods). */
  public readonly writeAttemptsByAccount = new Map<number, number[]>();
  /** Per-account Square real-time action timestamps (`CS 369/370/372/374/375/376/380(invalid)/390/391/392`, sliding window against floods). */
  public readonly squareActionAttemptsByAccount = new Map<number, number[]>();
  /** Per-account waiting-room mutation timestamps (`CS 76(fail)/80/81(join)/83/85/86/87/88/89/90/92(busy)/96/100(cancel)`, sliding window against broadcast floods). */
  public readonly roomActionAttemptsByAccount = new Map<number, number[]>();
  /** Per-account real-time battle broadcast timestamps (`C->S 104..139` high-frequency relays, sliding window against room floods). */
  public readonly battleActionAttemptsByAccount = new Map<number, number[]>();
  /** Per-IP failed login attempt timestamps (sliding window against password stuffing). */
  public readonly loginFailuresByIp = new Map<string, number[]>();
  /** Per-IP total login (C->S 2/29/31) Argon2id verification timestamps when `maxLoginsPerIpWindow > 0`. */
  public readonly loginAttemptsByIp = new Map<string, number[]>();
  /** Active non-playing room vote-kicks keyed by `"chId:roomId:roomKey"` (kept off `GameRoom` object). */
  public readonly roomVoteKicks = new Map<string, RoomVoteKickState>();
  /** Map basename (lowercased) -> 0-based `Map/*` index inside `Fx.idx` (`sub_52EEF7` enumeration order). */
  public readonly fxMapIndexByFile: ReadonlyMap<string, number>;
  /**
   * Optional authoritative per-map destructible/static tile collision grids loaded from `Fx.idd(.zip)`
   * (`fileName.toLowerCase()` -> `MapDestructibleGrid`). When populated for a room's active map,
   * `C->S 134` (`handleLucciBrick`) validates bounds, rejects permanent `kind=1` static tiles,
   * enforces exact initial box masks on maps without movable boxes, and caps round brick rewards
   * at `Math.min(maxBrickRewardsPerRound, grid.totalDestructible)`.
   */
  public readonly mapDestructibleGrids = new Map<string, MapDestructibleGrid>();
  /** Per-IP unauthenticated account registration timestamps (sliding window against account flood). */
  public readonly registerAttemptsByIp = new Map<string, number[]>();
  /** Per-IP account/nickname duplicate-check timestamps (C->S 3 / C->S 34 anti-enumeration). */
  public readonly dupCheckAttemptsByIp = new Map<string, number[]>();
  /** Decoded phrases from `filterstr.ssd` when `config.enableChatFilter` is enabled. */
  public readonly chatFilterWords: readonly string[];
  private readonly chatFilterRegex: RegExp | null;
  /** Per-instance merged shop items (`DEFAULT_SHOP_ITEMS` + `config.extraShopItems`). */
  public readonly shopItems: readonly ShopItemDef[];
  /** Per-instance shop item lookup map (includes external JSON overrides). */
  public readonly shopItemMap: ReadonlyMap<number, ShopItemDef>;
  /** Per-instance merged maps (`DEFAULT_MAPS` + `config.extraMaps`). */
  public readonly maps: readonly MapDef[];
  /** Per-instance map lookup map (includes external JSON overrides). */
  public readonly mapDefMap: ReadonlyMap<number, MapDef>;
  /** Per-instance merged shop package mappings (`DEFAULT_SHOP_PACKAGES` + `config.extraPackages`). */
  public readonly packages: readonly ShopPackageEntry[];
  /** Per-instance package lookup map keyed by `packageItemId`. */
  public readonly packageMap: ReadonlyMap<number, readonly ShopPackageEntry[]>;
  /** Per-instance merged quest reward entries (`DEFAULT_QUESTS` + `config.extraQuests`). */
  public readonly quests: readonly QuestDef[];
  /** Per-instance quest reward lookup map keyed by `questId`. */
  public readonly questMap: ReadonlyMap<number, QuestDef>;
  /** Optional validated weighted pool for C->S 310 gachapon spins (`null` = default category <= 10 uniform). */
  public readonly gachaPool: ResolvedWeightedPool | null;
  /** Optional validated weighted pool for C->S 315 surprise eggs & C->S 316 preview (`null` = default uniform / empty). */
  public readonly eggPool: ResolvedWeightedPool | null;
  /** Item IDs eligible for permanent consumable stacking (`category === 1` when `config.economy.stackConsumables` is true; empty otherwise). */
  public readonly stackableItemIds: ReadonlySet<number>;
  /** Structured logger (`text` or `json` NDJSON via `BNB_LOG_FORMAT`). */
  public readonly logger: Logger;
  /** Runtime operational counters served on `/metrics`. */
  public readonly metrics: WorldMetrics = {
    startedAt: Date.now(),
    tcpConnectionsAccepted: 0,
    tcpConnectionsRejected: 0,
    packetsDispatched: 0,
    framingErrors: 0,
    malformedPackets: 0,
    handlerErrors: 0,
    matchesStarted: 0,
    matchesSettled: 0,
    marketTrades: 0,
    marketTaxCollectedLucci: 0,
    maintenanceRuns: 0,
    udpPacketsRelayed: 0,
    udpPacketsDropped: 0,
    udpProbeReplies: 0,
    udpProbeThrottled: 0,
    udpSocketErrors: 0,
    udpProbeMalformed: 0,
    queryRateLimited: 0,
    chatRateLimited: 0,
    memoRateLimited: 0,
    inviteRateLimited: 0,
    authRateLimited: 0,
    couponRateLimited: 0,
    qmarkRateLimited: 0,
    megaphoneRateLimited: 0,
    reportRateLimited: 0,
    squareRoomRateLimited: 0,
    writeRateLimited: 0,
    squareActionRateLimited: 0,
    roomActionRateLimited: 0,
    battleActionRateLimited: 0,
    mapTileRejected: 0,
    oversizedPacketsDropped: 0,
  };
  /** Square PK / shortcut room reservations: "roomId:roomKey" -> { channelId, allowedCharIds (empty = open) }. */
  public readonly squareReservedRooms = new Map<
    string,
    { channelId: number; allowedCharIds: Set<number>; createdAt: number }
  >();
  public squareNextDominoId = 1;
  public squareNextItemSeq = 1;
  public squareNextBombId = 1;

  private nextRoomKey = 0x500001;
  private nextRoundId = 1;
  private nextSquareSlot = 1;

  constructor(config: ServerConfig, db: GameDatabase) {
    this.config = config;
    this.db = db;
    this.clientChannels = buildClientChannels(config.channels, config.squarePort);
    this.implicitSquare = this.clientChannels === config.channels ? undefined : this.clientChannels.at(-1);
    this.logger = createLogger({ format: config.logFormat, verbose: config.verbose });

    const merged = mergeServerCatalogs(config);
    this.shopItems = merged.shopItems;
    this.shopItemMap = merged.shopItemMap;
    this.maps = merged.maps;
    this.mapDefMap = merged.mapDefMap;
    this.packages = merged.packages;
    this.packageMap = merged.packageMap;
    this.quests = merged.quests;
    this.questMap = merged.questMap;
    this.gachaPool = merged.gachaPool;
    this.eggPool = merged.eggPool;
    this.stackableItemIds = buildStackableItemIds(this.shopItems, config.economy.stackConsumables);

    this.channelListStream = encodeChannelListStream(this.clientChannels);
    this.mapListStream = encodeMapListStream([...this.maps]);
    this.itemCatalogStream = encodeItemCatalogStream([...this.shopItems]);
    this.shopStockStream = encodeShopStockStream([...this.shopItems]);
    this.packageMapStream = encodePackageMapStream([...this.packages]);
    this.shopStringTableStream = encodeShopStringTableStream([...this.shopItems]);
    this.emptyListStream = encodeEmptyListStream();
    this.ssdAssets = loadClientSsdAssets(config.assetsDir, {
      host: config.publicIp,
      port: config.loginPort,
    });
    this.fxMapIndexByFile = loadFxMapIndexTable(config.assetsDir);
    this.chatFilterWords =
      config.enableChatFilter && this.ssdAssets.filterstr
        ? decodeFilterStrings(this.ssdAssets.filterstr.encoded)
        : [];
    this.chatFilterRegex = compileChatFilter(this.chatFilterWords);
    for (const ch of config.channels) {
      this.roomsByChannel.set(ch.id, new Map());
    }
  }

  public getShopItemIdsByRole(role: ShopItemRole): number[] {
    return this.shopItems.filter((i) => i.role === role).map((i) => i.itemId);
  }

  /**
   * Resolve exact `S->C 115` (`sub_5015A8`) map fields for `mapId`:
   * - `catalogIdx`: 0-based index into `world.maps` (`S->C 206` cache read by `sub_5094E2`)
   * - `fxMapIdx`: 0-based index of `Map/<fileName>` in `Fx.idx` (`sub_52EEF7` order -> `sub_52E70C`)
   * - `fileName`: exact basename verified by `_mbsnbcmp`
   */
  public resolveMapStartInfo(mapId: number): ResolvedMapStartInfo {
    let catalogIdx = this.maps.findIndex((m) => m.id === mapId);
    if (catalogIdx < 0) catalogIdx = this.maps.findIndex((m) => m.code === mapId);
    if (catalogIdx < 0) catalogIdx = 0;
    const mapDef = this.maps[catalogIdx] ?? this.mapDefMap.get(mapId);
    const fileName = mapDef?.fileName ?? "Village10";
    const fromFx = this.fxMapIndexByFile.get(fileName.toLowerCase());
    const fxMapIdx =
      fromFx !== undefined
        ? fromFx
        : mapDef?.fxMapIdx !== undefined
          ? mapDef.fxMapIdx
          : catalogIdx;
    return {
      mapDef,
      catalogIdx: Math.max(0, catalogIdx),
      fxMapIdx: Math.max(0, fxMapIdx & 0xffff),
      fileName,
    };
  }

  /** Apply opt-in `filterstr.ssd` masking when `config.enableChatFilter` is enabled. */
  public filterChat(text: string): string {
    return applyCompiledChatFilter(text, this.chatFilterRegex);
  }

  /** Test whether `text` matches any opt-in `filterstr.ssd` phrase (false when filter disabled). */
  public containsFilteredWord(text: string): boolean {
    return containsChatFilterMatch(text, this.chatFilterRegex);
  }

  public getMetricsSnapshot(now = Date.now()) {
    const sessionsByService = { login: 0, channel: 0, shop: 0, square: 0 };
    let activeSessions = 0;
    for (const s of this.sessions) {
      if (s.closed) continue;
      activeSessions++;
      sessionsByService[s.service]++;
    }
    let rooms = 0;
    let activeMatches = 0;
    for (const chRooms of this.roomsByChannel.values()) {
      rooms += chRooms.size;
      for (const rm of chRooms.values()) {
        if (rm.isPlaying) activeMatches++;
      }
    }
    const activeSquarePlayers = this.countSquarePlayers();
    const channelUserTally = tallyChannelUsers(this.sessions);
    const channels = this.clientChannels.map((ch) => ({
      id: ch.id,
      name: ch.name,
      users: ch.isSquare ? activeSquarePlayers : channelUserTally.get(ch.id) ?? 0,
      maxUsers: ch.isSquare ? this.getSquareCapacity() : ch.maxUsers,
      isSquare: Boolean(ch.isSquare),
    }));
    return {
      status: "ok" as const,
      uptimeSec: Math.max(0, Math.floor((now - this.metrics.startedAt) / 1000)),
      sessions: activeSessions,
      sessionsByService,
      rooms,
      activeMatches,
      squarePlayers: activeSquarePlayers,
      authTokens: this.authTokens.size,
      udpRelayPeers: this.udpRelayPeers,
      udpProbeTrackedIps: this.udpProbeTrackedIps,
      catalogItems: this.shopItems.length,
      catalogMaps: this.maps.length,
      channels,
      counters: { ...this.metrics },
    };
  }

  public formatPrometheusMetrics(now = Date.now()): string {
    const snap = this.getMetricsSnapshot(now);
    const lines = [
      `# HELP bnb_schema_version Current SQLite schema_version recorded in schema_meta.`,
      `# TYPE bnb_schema_version gauge`,
      `bnb_schema_version ${this.db.getSchemaVersion()}`,
      `# HELP bnb_uptime_seconds Seconds since the server started.`,
      `# TYPE bnb_uptime_seconds gauge`,
      `bnb_uptime_seconds ${snap.uptimeSec}`,
      `# HELP bnb_sessions_active Currently open TCP sessions across all services.`,
      `# TYPE bnb_sessions_active gauge`,
      `bnb_sessions_active ${snap.sessions}`,
      `# HELP bnb_sessions_by_service Open TCP sessions labelled by service (login/channel/shop/square).`,
      `# TYPE bnb_sessions_by_service gauge`,
      `bnb_sessions_by_service{service="login"} ${snap.sessionsByService.login}`,
      `bnb_sessions_by_service{service="channel"} ${snap.sessionsByService.channel}`,
      `bnb_sessions_by_service{service="shop"} ${snap.sessionsByService.shop}`,
      `bnb_sessions_by_service{service="square"} ${snap.sessionsByService.square}`,
      `# HELP bnb_rooms_active Currently open rooms across all channels.`,
      `# TYPE bnb_rooms_active gauge`,
      `bnb_rooms_active ${snap.rooms}`,
      `# HELP bnb_matches_active Currently running matches.`,
      `# TYPE bnb_matches_active gauge`,
      `bnb_matches_active ${snap.activeMatches}`,
      `# HELP bnb_square_players Players currently standing in the Square stage.`,
      `# TYPE bnb_square_players gauge`,
      `bnb_square_players ${snap.squarePlayers}`,
      `# HELP bnb_auth_tokens Unconsumed auth tokens outstanding.`,
      `# TYPE bnb_auth_tokens gauge`,
      `bnb_auth_tokens ${snap.authTokens}`,
      `# HELP bnb_udp_relay_peers Tracked P2P UDP relay peers.`,
      `# TYPE bnb_udp_relay_peers gauge`,
      `bnb_udp_relay_peers ${snap.udpRelayPeers}`,
      `# HELP bnb_udp_probe_tracked_ips IPs tracked by the UDP probe rate limiter.`,
      `# TYPE bnb_udp_probe_tracked_ips gauge`,
      `bnb_udp_probe_tracked_ips ${snap.udpProbeTrackedIps}`,
      `# HELP bnb_tcp_connections_accepted_total Accepted TCP connections since start.`,
      `# TYPE bnb_tcp_connections_accepted_total counter`,
      `bnb_tcp_connections_accepted_total ${snap.counters.tcpConnectionsAccepted}`,
      `# HELP bnb_tcp_connections_rejected_total Rejected TCP connections (rate limit/capacity) since start.`,
      `# TYPE bnb_tcp_connections_rejected_total counter`,
      `bnb_tcp_connections_rejected_total ${snap.counters.tcpConnectionsRejected}`,
      `# HELP bnb_packets_dispatched_total Decoded packets dispatched to handlers since start.`,
      `# TYPE bnb_packets_dispatched_total counter`,
      `bnb_packets_dispatched_total ${snap.counters.packetsDispatched}`,
      `# HELP bnb_framing_errors_total TCP framing errors (length/opcode) observed since start.`,
      `# TYPE bnb_framing_errors_total counter`,
      `bnb_framing_errors_total ${snap.counters.framingErrors}`,
      `# HELP bnb_malformed_packets_total Malformed packets (decode/validation failures) since start.`,
      `# TYPE bnb_malformed_packets_total counter`,
      `bnb_malformed_packets_total ${snap.counters.malformedPackets}`,
      `# HELP bnb_handler_errors_total Handler exceptions caught by the top-level guard since start.`,
      `# TYPE bnb_handler_errors_total counter`,
      `bnb_handler_errors_total ${snap.counters.handlerErrors}`,
      `# HELP bnb_matches_started_total Matches started since start.`,
      `# TYPE bnb_matches_started_total counter`,
      `bnb_matches_started_total ${snap.counters.matchesStarted}`,
      `# HELP bnb_matches_settled_total Matches settled (ranked outcome decided) since start.`,
      `# TYPE bnb_matches_settled_total counter`,
      `bnb_matches_settled_total ${snap.counters.matchesSettled}`,
      `# HELP bnb_market_trades_total User-market trades completed since start.`,
      `# TYPE bnb_market_trades_total counter`,
      `bnb_market_trades_total ${snap.counters.marketTrades}`,
      `# HELP bnb_market_tax_collected_lucci_total Market tax collected, in Lucci, since start.`,
      `# TYPE bnb_market_tax_collected_lucci_total counter`,
      `bnb_market_tax_collected_lucci_total ${snap.counters.marketTaxCollectedLucci}`,
      `# HELP bnb_maintenance_runs_total Maintenance/reap cycles executed since start.`,
      `# TYPE bnb_maintenance_runs_total counter`,
      `bnb_maintenance_runs_total ${snap.counters.maintenanceRuns}`,
      `# HELP bnb_udp_packets_relayed_total UDP relay packets forwarded since start.`,
      `# TYPE bnb_udp_packets_relayed_total counter`,
      `bnb_udp_packets_relayed_total ${snap.counters.udpPacketsRelayed}`,
      `# HELP bnb_udp_packets_dropped_total UDP packets dropped (rate/size/peer rules) since start.`,
      `# TYPE bnb_udp_packets_dropped_total counter`,
      `bnb_udp_packets_dropped_total ${snap.counters.udpPacketsDropped}`,
      `# HELP bnb_udp_probe_replies_total UDP probe replies sent since start.`,
      `# TYPE bnb_udp_probe_replies_total counter`,
      `bnb_udp_probe_replies_total ${snap.counters.udpProbeReplies}`,
      `# HELP bnb_udp_probe_throttled_total UDP probe requests throttled since start.`,
      `# TYPE bnb_udp_probe_throttled_total counter`,
      `bnb_udp_probe_throttled_total ${snap.counters.udpProbeThrottled}`,
      `# HELP bnb_udp_socket_errors_total UDP socket errors since start.`,
      `# TYPE bnb_udp_socket_errors_total counter`,
      `bnb_udp_socket_errors_total ${snap.counters.udpSocketErrors}`,
      `# HELP bnb_udp_probe_malformed_total Malformed UDP probe packets since start.`,
      `# TYPE bnb_udp_probe_malformed_total counter`,
      `bnb_udp_probe_malformed_total ${snap.counters.udpProbeMalformed}`,
      `# HELP bnb_query_rate_limited_total Query-type actions rate limited since start.`,
      `# TYPE bnb_query_rate_limited_total counter`,
      `bnb_query_rate_limited_total ${snap.counters.queryRateLimited}`,
      `# HELP bnb_chat_rate_limited_total Chat messages rate limited since start.`,
      `# TYPE bnb_chat_rate_limited_total counter`,
      `bnb_chat_rate_limited_total ${snap.counters.chatRateLimited}`,
      `# HELP bnb_memo_rate_limited_total Memo actions rate limited since start.`,
      `# TYPE bnb_memo_rate_limited_total counter`,
      `bnb_memo_rate_limited_total ${snap.counters.memoRateLimited}`,
      `# HELP bnb_invite_rate_limited_total Room invite actions rate limited since start.`,
      `# TYPE bnb_invite_rate_limited_total counter`,
      `bnb_invite_rate_limited_total ${snap.counters.inviteRateLimited}`,
      `# HELP bnb_auth_rate_limited_total Auth attempts rate limited since start.`,
      `# TYPE bnb_auth_rate_limited_total counter`,
      `bnb_auth_rate_limited_total ${snap.counters.authRateLimited}`,
      `# HELP bnb_coupon_rate_limited_total Coupon redemption attempts rate limited since start.`,
      `# TYPE bnb_coupon_rate_limited_total counter`,
      `bnb_coupon_rate_limited_total ${snap.counters.couponRateLimited}`,
      `# HELP bnb_qmark_rate_limited_total Question-mark coupon actions rate limited since start.`,
      `# TYPE bnb_qmark_rate_limited_total counter`,
      `bnb_qmark_rate_limited_total ${snap.counters.qmarkRateLimited}`,
      `# HELP bnb_megaphone_rate_limited_total Megaphone broadcasts rate limited since start.`,
      `# TYPE bnb_megaphone_rate_limited_total counter`,
      `bnb_megaphone_rate_limited_total ${snap.counters.megaphoneRateLimited}`,
      `# HELP bnb_report_rate_limited_total Report actions rate limited since start.`,
      `# TYPE bnb_report_rate_limited_total counter`,
      `bnb_report_rate_limited_total ${snap.counters.reportRateLimited}`,
      `# HELP bnb_square_room_rate_limited_total Square room-create actions rate limited since start.`,
      `# TYPE bnb_square_room_rate_limited_total counter`,
      `bnb_square_room_rate_limited_total ${snap.counters.squareRoomRateLimited}`,
      `# HELP bnb_write_rate_limited_total Write-type actions rate limited since start.`,
      `# TYPE bnb_write_rate_limited_total counter`,
      `bnb_write_rate_limited_total ${snap.counters.writeRateLimited}`,
      `# HELP bnb_square_action_rate_limited_total Square actions rate limited since start.`,
      `# TYPE bnb_square_action_rate_limited_total counter`,
      `bnb_square_action_rate_limited_total ${snap.counters.squareActionRateLimited}`,
      `# HELP bnb_room_action_rate_limited_total Room actions rate limited since start.`,
      `# TYPE bnb_room_action_rate_limited_total counter`,
      `bnb_room_action_rate_limited_total ${snap.counters.roomActionRateLimited}`,
      `# HELP bnb_battle_action_rate_limited_total Battle actions rate limited since start.`,
      `# TYPE bnb_battle_action_rate_limited_total counter`,
      `bnb_battle_action_rate_limited_total ${snap.counters.battleActionRateLimited}`,
      `# HELP bnb_map_tile_grids_loaded Destructible-map tile grids loaded in memory.`,
      `# TYPE bnb_map_tile_grids_loaded gauge`,
      `bnb_map_tile_grids_loaded ${this.mapDestructibleGrids.size}`,
      `# HELP bnb_map_tile_rejected_total Map tile mutations rejected (validation/ownership) since start.`,
      `# TYPE bnb_map_tile_rejected_total counter`,
      `bnb_map_tile_rejected_total ${snap.counters.mapTileRejected}`,
      `# HELP bnb_oversized_packets_dropped_total Inbound packets dropped for exceeding size limits since start.`,
      `# TYPE bnb_oversized_packets_dropped_total counter`,
      `bnb_oversized_packets_dropped_total ${snap.counters.oversizedPacketsDropped}`,
    ];
    return `${lines.join("\n")}\n`;
  }

  public getChannel(channelId: number): ChannelDef | undefined {
    return this.config.channels.find((c) => c.id === channelId) ??
      (this.implicitSquare?.id === channelId ? this.implicitSquare : undefined);
  }

  public getSquareChannel(): ChannelDef | undefined {
    return this.config.channels.find((c) => c.isSquare) ?? this.implicitSquare;
  }

  public allocateAuthKey(): number {
    const buf = new Uint32Array(1);
    for (let attempt = 0; attempt < 64; attempt++) {
      crypto.getRandomValues(buf);
      const key = (buf[0]! & 0x7fffffff) >>> 0;
      if (key === 0) continue;
      if (this.authTokens.has(key)) continue;
      let inUse = false;
      for (const s of this.sessions) {
        if (s.players.some((p) => p.authKey === key)) {
          inUse = true;
          break;
        }
      }
      if (!inUse) return key;
    }
    throw new Error("Failed to allocate unique CSPRNG authKey");
  }

  /** Refresh cached CharacterRow across all active sessions (channel/shop/square/login). */
  public syncCharacterCache(charId: number): CharacterRow | null {
    const fresh = this.db.getCharacterById(charId);
    if (!fresh) return null;
    for (const s of this.sessions) {
      for (const p of s.players) {
        if (p.character.id === charId) p.character = fresh;
      }
    }
    return fresh;
  }

  /** Refresh cached AccountRow across all active sessions. */
  public syncAccountCache(accountId: number): void {
    const fresh = this.db.getAccountById(accountId);
    if (!fresh) return;
    for (const s of this.sessions) {
      for (const p of s.players) {
        if (p.account.id === accountId) p.account = fresh;
      }
    }
  }

  public clearRoomTimers(room: GameRoom): void {
    if (room.matchLoadTimer) {
      clearTimeout(room.matchLoadTimer);
      room.matchLoadTimer = undefined;
    }
    if (room.matchTimeoutTimer) {
      clearTimeout(room.matchTimeoutTimer);
      room.matchTimeoutTimer = undefined;
    }
    if (room.matchReturnTimer) {
      clearTimeout(room.matchReturnTimer);
      room.matchReturnTimer = undefined;
    }
    if (room.matchForceReturnTimer) {
      clearTimeout(room.matchForceReturnTimer);
      room.matchForceReturnTimer = undefined;
    }
  }

  /** Clear all active room & Square timers on server shutdown. */
  public clearAllTimers(): void {
    for (const rooms of this.roomsByChannel.values()) {
      for (const room of rooms.values()) {
        this.clearRoomTimers(room);
      }
    }
    this.clearSquareBombTimers();
  }

  public clearSquareBombTimers(): void {
    for (const t of this.squareBombTimers.values()) clearTimeout(t);
    this.squareBombTimers.clear();
    this.squareBombOwnerById.clear();
  }

  /** Validate an auth token against AUTH_TOKEN_TTL_MS, pruning if expired. */
  public getValidAuthToken(authKey: number, now = Date.now()): AuthTokenEntry | undefined {
    const tok = this.authTokens.get(authKey);
    if (!tok) return undefined;
    if (tok.issuedAt > now) {
      tok.issuedAt = now;
      return tok;
    }
    if (now - tok.issuedAt > AUTH_TOKEN_TTL_MS) {
      this.authTokens.delete(authKey);
      return undefined;
    }
    return tok;
  }

  /** Revoke all auth tokens belonging to an account (called on logout / password change / ban). */
  public revokeAuthTokensForAccount(accountId: number): number {
    let removed = 0;
    for (const [key, tok] of this.authTokens) {
      if (tok.accountId === accountId) {
        this.authTokens.delete(key);
        removed++;
      }
    }
    return removed;
  }

  /** Update cached nickname inside authTokens after rename (C->S 287). */
  public updateAuthTokenNickname(charId: number, newNickname: string): void {
    for (const tok of this.authTokens.values()) {
      if (tok.charId === charId) tok.nickname = newNickname;
    }
    for (const s of this.sessions) {
      if (s.closed) continue;
      if (s.pendingGuildInvite) {
        if (s.pendingGuildInvite.fromCharId === charId) s.pendingGuildInvite.fromName = newNickname;
        if (s.pendingGuildInvite.targetCharId === charId) s.pendingGuildInvite.targetName = newNickname;
      }
      for (const prop of s.pendingProposals.values()) {
        if (prop.fromCharId === charId) prop.fromName = newNickname;
      }
    }
    for (const vk of this.roomVoteKicks.values()) {
      if (vk.targetCharId === charId) vk.targetNickname = newNickname;
    }
  }

  /** Close any other live connection on the same TCP service holding the same authKey or accountId. */
  public closeDuplicateServiceSessions(
    service: ClientSession["service"],
    authKey: number,
    exceptSession: ClientSession,
    accountId?: number,
  ): ClientSession[] {
    const dupes: ClientSession[] = [];
    for (const s of [...this.sessions]) {
      if (s === exceptSession || s.service !== service || s.closed) continue;
      if (s.players.some((p) => p.authKey === authKey || (accountId !== undefined && p.account.id === accountId))) {
        dupes.push(s);
        // Unregister BEFORE socket.end() so a synchronous TCP close callback cannot fire
        // cleanupSession() before the caller installs `authed` players onto `exceptSession`
        // (which would otherwise wipe the reconnecting player's own outbound pending proposals/invites).
        this.removeSession(s);
        s.close();
      }
    }
    return dupes;
  }

  public issueAuthToken(
    entry: Omit<AuthTokenEntry, "authKey" | "issuedAt">,
    maxTokens = MAX_AUTH_TOKENS,
  ): AuthTokenEntry {
    const now = Date.now();
    // Prune stale tokens (>24h old and no longer held by any active session) to bound memory over long uptimes.
    if (this.authTokens.size > 1000 || this.authTokens.size >= maxTokens) {
      this.pruneStaleAuthTokens(now, AUTH_TOKEN_TTL_MS);
    }
    // Hard-cap eviction: if still at/above capacity inside the 24h TTL window, evict oldest inactive tokens first.
    if (this.authTokens.size >= maxTokens) {
      const activeKeys = new Set<number>();
      for (const s of this.sessions) {
        if (s.closed) continue;
        for (const pl of s.players) activeKeys.add(pl.authKey);
      }
      for (const key of this.authTokens.keys()) {
        if (this.authTokens.size < maxTokens) break;
        if (!activeKeys.has(key)) this.authTokens.delete(key);
      }
    }
    const token: AuthTokenEntry = {
      ...entry,
      authKey: this.allocateAuthKey(),
      issuedAt: now,
    };
    this.authTokens.set(token.authKey, token);
    return token;
  }

  public pruneStaleAuthTokens(now = Date.now(), maxAgeMs = 86_400_000): number {
    const activeKeys = new Set<number>();
    for (const s of this.sessions) {
      if (s.closed) continue;
      for (const pl of s.players) activeKeys.add(pl.authKey);
    }
    let removed = 0;
    for (const [key, tok] of this.authTokens) {
      if (tok.issuedAt > now) {
        tok.issuedAt = now;
        continue;
      }
      if (now - tok.issuedAt > maxAgeMs && !activeKeys.has(key)) {
        this.authTokens.delete(key);
        removed++;
      }
    }
    return removed;
  }

  /**
   * Ensure inserting a new `ip` key into a per-IP sliding-window tracker stays within `maxEntries`
   * (prunes expired windows first, then evicts oldest insertion-order keys under distributed IP floods).
   */
  public setBoundedIpWindow(
    tracker: Map<string, number[]>,
    ip: string,
    timestamps: number[],
    windowMs: number,
    now = Date.now(),
    maxEntries = MAX_IP_RATE_TRACKERS,
  ): void {
    if (timestamps.length === 0) {
      tracker.delete(ip);
      return;
    }
    if (!tracker.has(ip) && tracker.size >= maxEntries) {
      const cutoff = now - Math.max(1, windowMs);
      for (const [k, arr] of tracker) {
        const kept = arr.filter((ts) => ts > cutoff && ts <= now);
        if (kept.length === 0) tracker.delete(k);
        else if (kept.length !== arr.length) tracker.set(k, kept);
      }
      if (tracker.size >= maxEntries) {
        for (const k of tracker.keys()) {
          tracker.delete(k);
          if (tracker.size < maxEntries) break;
        }
      }
    }
    tracker.set(ip, timestamps);
  }

  /** Assign authenticated local players to `session` while keeping `sessionsByAuthKey` in sync (O(1) UDP lookup). */
  public setSessionPlayers(session: ClientSession, players: ClientSession["players"]): void {
    this.unindexSessionAuthKeys(session);
    session.players = players;
    if (!session.closed && this.sessions.has(session)) {
      for (const p of players) {
        let bucket = this.sessionsByAuthKey.get(p.authKey);
        if (!bucket) {
          bucket = new Set();
          this.sessionsByAuthKey.set(p.authKey, bucket);
        }
        bucket.add(session);
      }
    }
  }

  /** Remove `session` from `sessions` and evict its `sessionsByAuthKey` entries. */
  public removeSession(session: ClientSession): boolean {
    this.unindexSessionAuthKeys(session);
    return this.sessions.delete(session);
  }

  private unindexSessionAuthKeys(session: ClientSession): void {
    for (const p of session.players) {
      const bucket = this.sessionsByAuthKey.get(p.authKey);
      if (!bucket) continue;
      bucket.delete(session);
      if (bucket.size === 0) this.sessionsByAuthKey.delete(p.authKey);
    }
  }

  /** Return live (`!closed && sessions.has(s)`) sessions holding `authKey` in O(1), pruning stale refs lazily. */
  public getActiveSessionsByAuthKey(authKey: number): ClientSession[] {
    const bucket = this.sessionsByAuthKey.get(authKey);
    if (!bucket) return [];
    const active: ClientSession[] = [];
    for (const s of bucket) {
      if (s.closed || !this.sessions.has(s) || !s.players.some((p) => p.authKey === authKey)) {
        bucket.delete(s);
        continue;
      }
      active.push(s);
    }
    if (bucket.size === 0) this.sessionsByAuthKey.delete(authKey);
    return active;
  }

  /** Return true when `itemId` should merge into an existing permanent unequipped consumable stack. */
  public isConsumableStackable(itemId: number): boolean {
    return this.stackableItemIds.has(itemId);
  }

  /** Store a per-character cooldown/mirror entry with bounded map cardinality (evicts oldest keys when full). */
  public setBoundedCharEntry<V>(
    tracker: Map<number, V>,
    charId: number,
    value: V,
    maxEntries = MAX_ACCOUNT_RATE_TRACKERS,
  ): void {
    if (!tracker.has(charId) && tracker.size >= maxEntries) {
      for (const k of tracker.keys()) {
        tracker.delete(k);
        if (tracker.size < maxEntries) break;
      }
    }
    tracker.set(charId, value);
  }

  /** Consume one slot in a per-account sliding-window limiter (`maxCount <= 0` disables limiting). */
  public consumeSlidingWindow(
    tracker: Map<number, number[]>,
    key: number,
    windowMs: number,
    maxCount: number,
    now = Date.now(),
    maxEntries = MAX_ACCOUNT_RATE_TRACKERS,
  ): boolean {
    if (maxCount <= 0) return true;
    const cutoff = now - Math.max(1, windowMs);
    const prev = tracker.get(key);
    const recent = prev ? prev.filter((ts) => ts > cutoff && ts <= now) : [];
    if (recent.length >= maxCount) {
      tracker.set(key, recent);
      return false;
    }
    if (!tracker.has(key) && tracker.size >= maxEntries) {
      for (const [k, arr] of tracker) {
        const kept = arr.filter((ts) => ts > cutoff && ts <= now);
        if (kept.length === 0) tracker.delete(k);
        else if (kept.length !== arr.length) tracker.set(k, kept);
      }
      if (tracker.size >= maxEntries) {
        for (const k of tracker.keys()) {
          tracker.delete(k);
          if (tracker.size < maxEntries) break;
        }
      }
    }
    recent.push(now);
    tracker.set(key, recent);
    return true;
  }

  public allowChatBurst(accountId: number, now = Date.now()): boolean {
    const rl = this.config.rateLimits;
    const ok = this.consumeSlidingWindow(this.chatAttemptsByAccount, accountId, rl.chatWindowMs, rl.maxChatPerWindow, now);
    if (!ok) this.metrics.chatRateLimited++;
    return ok;
  }

  public allowMemoBurst(accountId: number, now = Date.now()): boolean {
    const rl = this.config.rateLimits;
    const ok = this.consumeSlidingWindow(this.memoAttemptsByAccount, accountId, rl.socialWindowMs, rl.maxMemosPerWindow, now);
    if (!ok) this.metrics.memoRateLimited++;
    return ok;
  }

  public allowInviteBurst(accountId: number, now = Date.now()): boolean {
    const rl = this.config.rateLimits;
    const ok = this.consumeSlidingWindow(
      this.inviteAttemptsByAccount,
      accountId,
      rl.socialWindowMs,
      rl.maxInvitesPerWindow,
      now,
    );
    if (!ok) this.metrics.inviteRateLimited++;
    return ok;
  }

  public allowQueryBurst(accountId: number, now = Date.now()): boolean {
    const rl = this.config.rateLimits;
    const ok = this.consumeSlidingWindow(
      this.queryAttemptsByAccount,
      accountId,
      rl.queryWindowMs,
      rl.maxQueriesPerWindow,
      now,
    );
    if (!ok) this.metrics.queryRateLimited++;
    return ok;
  }

  /** Gate format-valid C->S 36 password-change requests so valid-password spam cannot trigger Argon2id CPU DoS. */
  public allowPasswordChange(accountId: number, now = Date.now()): boolean {
    const rl = this.config.rateLimits;
    const ok = this.consumeSlidingWindow(
      this.passwordChangeAttemptsByAccount,
      accountId,
      rl.loginWindowMs,
      rl.maxPasswordChangesPerWindow,
      now,
    );
    if (!ok) this.metrics.authRateLimited++;
    return ok;
  }

  /** Gate per-account mutating SQLite write handlers (market/shop/guild/couple/inventory/exchange writes). */
  public allowWriteBurst(accountId: number, now = Date.now()): boolean {
    const rl = this.config.rateLimits;
    const ok = this.consumeSlidingWindow(
      this.writeAttemptsByAccount,
      accountId,
      rl.writeWindowMs,
      rl.maxWritesPerWindow,
      now,
    );
    if (!ok) this.metrics.writeRateLimited++;
    return ok;
  }

  /** Gate per-account Square real-time actions (`CS 369/370/372/374/375/376/380(invalid)/390/391/392`; default from `rateLimits.maxSquareActionsPerWindow` / `squareActionWindowMs`). */
  public allowSquareAction(
    accountId: number,
    now = Date.now(),
    maxPerWindow = this.config.rateLimits.maxSquareActionsPerWindow,
    windowMs = this.config.rateLimits.squareActionWindowMs,
  ): boolean {
    if (maxPerWindow <= 0) return true;
    const ok = this.consumeSlidingWindow(
      this.squareActionAttemptsByAccount,
      accountId,
      windowMs,
      maxPerWindow,
      now,
    );
    if (!ok) this.metrics.squareActionRateLimited++;
    return ok;
  }

  /** Sliding-window guard on waiting-room mutations, practice-room creation & join/rejoin echoes (default from `rateLimits.maxRoomActionsPerWindow` / `roomActionWindowMs`). */
  public allowRoomAction(
    accountId: number,
    now = Date.now(),
    maxPerWindow = this.config.rateLimits.maxRoomActionsPerWindow,
    windowMs = this.config.rateLimits.roomActionWindowMs,
  ): boolean {
    if (maxPerWindow <= 0) return true;
    const ok = this.consumeSlidingWindow(
      this.roomActionAttemptsByAccount,
      accountId,
      windowMs,
      maxPerWindow,
      now,
    );
    if (!ok) this.metrics.roomActionRateLimited++;
    return ok;
  }

  /** Sliding-window guard on high-frequency real-time battle broadcast packets (default from `rateLimits.maxBattleActionsPerWindow` / `battleActionWindowMs`). */
  public allowBattleAction(
    accountId: number,
    now = Date.now(),
    maxPerWindow = this.config.rateLimits.maxBattleActionsPerWindow,
    windowMs = this.config.rateLimits.battleActionWindowMs,
  ): boolean {
    if (maxPerWindow <= 0) return true;
    const ok = this.consumeSlidingWindow(
      this.battleActionAttemptsByAccount,
      accountId,
      windowMs,
      maxPerWindow,
      now,
    );
    if (!ok) this.metrics.battleActionRateLimited++;
    return ok;
  }

  /** Optional per-IP gate on ALL `C->S 2/29/31` Argon2id login attempts when `maxLoginsPerIpWindow > 0`. */
  public allowLoginAttemptForIp(ip: string, now = Date.now()): boolean {
    const limit = this.config.maxLoginsPerIpWindow;
    if (limit <= 0) return true;
    const key = ip || "unknown";
    const windowMs = this.config.rateLimits.loginWindowMs;
    const cutoff = now - windowMs;
    const raw = this.loginAttemptsByIp.get(key) ?? [];
    const kept = raw.filter((t) => t > cutoff && t <= now);
    if (kept.length >= limit) {
      this.setBoundedIpWindow(this.loginAttemptsByIp, key, kept, windowMs, now);
      this.metrics.authRateLimited++;
      return false;
    }
    kept.push(now);
    this.setBoundedIpWindow(this.loginAttemptsByIp, key, kept, windowMs, now);
    return true;
  }

  public pruneRateLimitTrackers(now = Date.now()): void {
    const rl = this.config.rateLimits;
    const sqCutoff = now - rl.squareActionWindowMs;
    for (const [k, ts] of this.squareActionAttemptsByAccount) {
      const kept = ts.filter((t) => t > sqCutoff && t <= now);
      if (kept.length === 0) this.squareActionAttemptsByAccount.delete(k);
      else if (kept.length !== ts.length) this.squareActionAttemptsByAccount.set(k, kept);
    }
    const rmCutoff = now - rl.roomActionWindowMs;
    for (const [k, ts] of this.roomActionAttemptsByAccount) {
      const kept = ts.filter((t) => t > rmCutoff && t <= now);
      if (kept.length === 0) this.roomActionAttemptsByAccount.delete(k);
      else if (kept.length !== ts.length) this.roomActionAttemptsByAccount.set(k, kept);
    }
    const btCutoff = now - rl.battleActionWindowMs;
    for (const [k, ts] of this.battleActionAttemptsByAccount) {
      const kept = ts.filter((t) => t > btCutoff && t <= now);
      if (kept.length === 0) this.battleActionAttemptsByAccount.delete(k);
      else if (kept.length !== ts.length) this.battleActionAttemptsByAccount.set(k, kept);
    }
    const loginAttemptCutoff = now - rl.loginWindowMs;
    for (const [k, ts] of this.loginAttemptsByIp) {
      const kept = ts.filter((t) => t > loginAttemptCutoff && t <= now);
      if (kept.length === 0) this.loginAttemptsByIp.delete(k);
      else if (kept.length !== ts.length) this.loginAttemptsByIp.set(k, kept);
    }
    const voteKickTtl = this.config.economy.voteKickTtlMs;
    for (const [k, vk] of this.roomVoteKicks) {
      if (vk.startedAt > now || now - vk.startedAt > voteKickTtl) this.roomVoteKicks.delete(k);
    }
    const qmarkCutoff = now - Math.max(60_000, rl.qmarkCooldownMs);
    for (const [k, ts] of this.lastQmarkByCharId) {
      if (ts < qmarkCutoff || ts > now) this.lastQmarkByCharId.delete(k);
    }
    const twDay = Math.floor((now + TW_TZ_OFFSET_MS) / 86_400_000);
    for (const [k, rec] of this.dailyQmarkByCharId) {
      if (rec.day !== twDay) this.dailyQmarkByCharId.delete(k);
    }
    const megaCutoff = now - Math.max(60_000, rl.megaphoneCooldownMs);
    for (const [k, ts] of this.lastMegaphoneByCharId) {
      if (ts < megaCutoff || ts > now) this.lastMegaphoneByCharId.delete(k);
    }
    const reportCutoff = now - Math.max(60_000, rl.reportCooldownMs);
    for (const [k, ts] of this.lastReportByCharId) {
      if (ts < reportCutoff || ts > now) this.lastReportByCharId.delete(k);
    }
    const squareRoomCutoff = now - Math.max(60_000, rl.squareRoomCooldownMs);
    for (const [k, ts] of this.lastSquareRoomByCharId) {
      if (ts < squareRoomCutoff || ts > now) this.lastSquareRoomByCharId.delete(k);
    }
    const couponCutoff = now - rl.couponWindowMs;
    for (const [k, arr] of this.couponAttemptsByAccount) {
      const kept = arr.filter((ts) => ts >= couponCutoff && ts <= now);
      if (kept.length === 0) this.couponAttemptsByAccount.delete(k);
      else if (kept.length !== arr.length) this.couponAttemptsByAccount.set(k, kept);
    }
    const chatCutoff = now - rl.chatWindowMs;
    for (const [k, arr] of this.chatAttemptsByAccount) {
      const kept = arr.filter((ts) => ts >= chatCutoff && ts <= now);
      if (kept.length === 0) this.chatAttemptsByAccount.delete(k);
      else if (kept.length !== arr.length) this.chatAttemptsByAccount.set(k, kept);
    }
    const socialCutoff = now - rl.socialWindowMs;
    for (const map of [this.memoAttemptsByAccount, this.inviteAttemptsByAccount]) {
      for (const [k, arr] of map) {
        const kept = arr.filter((ts) => ts >= socialCutoff && ts <= now);
        if (kept.length === 0) map.delete(k);
        else if (kept.length !== arr.length) map.set(k, kept);
      }
    }
    const queryCutoff = now - rl.queryWindowMs;
    for (const [k, arr] of this.queryAttemptsByAccount) {
      const kept = arr.filter((ts) => ts >= queryCutoff && ts <= now);
      if (kept.length === 0) this.queryAttemptsByAccount.delete(k);
      else if (kept.length !== arr.length) this.queryAttemptsByAccount.set(k, kept);
    }
    const loginCutoff = now - rl.loginWindowMs;
    for (const [k, arr] of this.passwordChangeAttemptsByAccount) {
      const kept = arr.filter((ts) => ts >= loginCutoff && ts <= now);
      if (kept.length === 0) this.passwordChangeAttemptsByAccount.delete(k);
      else if (kept.length !== arr.length) this.passwordChangeAttemptsByAccount.set(k, kept);
    }
    const writeCutoff = now - rl.writeWindowMs;
    for (const [k, arr] of this.writeAttemptsByAccount) {
      const kept = arr.filter((ts) => ts >= writeCutoff && ts <= now);
      if (kept.length === 0) this.writeAttemptsByAccount.delete(k);
      else if (kept.length !== arr.length) this.writeAttemptsByAccount.set(k, kept);
    }
    for (const [ip, arr] of this.loginFailuresByIp) {
      const kept = arr.filter((ts) => ts >= loginCutoff && ts <= now);
      if (kept.length === 0) this.loginFailuresByIp.delete(ip);
      else if (kept.length !== arr.length) this.loginFailuresByIp.set(ip, kept);
    }
    for (const [ip, arr] of this.registerAttemptsByIp) {
      const kept = arr.filter((ts) => ts >= loginCutoff && ts <= now);
      if (kept.length === 0) this.registerAttemptsByIp.delete(ip);
      else if (kept.length !== arr.length) this.registerAttemptsByIp.set(ip, kept);
    }
    for (const [ip, arr] of this.dupCheckAttemptsByIp) {
      const kept = arr.filter((ts) => ts >= loginCutoff && ts <= now);
      if (kept.length === 0) this.dupCheckAttemptsByIp.delete(ip);
      else if (kept.length !== arr.length) this.dupCheckAttemptsByIp.set(ip, kept);
    }
  }

  public findOnlineByAccountId(accountId: number, service?: ClientSession["service"]): ClientSession | undefined {
    for (const s of this.sessions) {
      if (s.closed) continue;
      if (service && s.service !== service) continue;
      if (s.players.some((p) => p.account.id === accountId)) return s;
    }
    return undefined;
  }

  /** Strict service lookup — never falls back to another TCP service. */
  public findOnlineOnService(charId: number, service: ClientSession["service"]): ClientSession | undefined {
    for (const s of this.sessions) {
      if (!s.closed && s.service === service && s.players.some((p) => p.character.id === charId)) return s;
    }
    return undefined;
  }

  /** Locate an online gameplay session (channel -> shop -> square), excluding pre-channel login sockets. */
  public findOnlineGameplay(charId: number): ClientSession | undefined {
    return (
      this.findOnlineOnService(charId, "channel") ??
      this.findOnlineOnService(charId, "shop") ??
      this.findOnlineOnService(charId, "square")
    );
  }

  /**
   * Whether `s` is an active gameplay session eligible for live broadcasts, online indicators,
   * and stage-scoped social/chat actions:
   * - excludes closed, unauthenticated, and `login` sockets;
   * - excludes detached `channel` sockets (`channelId <= 0 && roomId === null`, after `C->S 12`);
   * - excludes detached `square` sockets (`squareSlot < 0 && roomId === null`, after `C->S 12` / `C->S 389`);
   * - excludes detached `shop` sockets (`stage === "select_server"`, after `C->S 12`).
   */
  public isActiveGameplaySession(s: ClientSession): boolean {
    if (s.closed || !s.isAuthenticated || s.service === "login") return false;
    if (s.service === "channel") return s.channelId > 0 || s.roomId !== null;
    if (s.service === "square") return s.squareSlot >= 0 || s.roomId !== null;
    return s.stage !== "select_server";
  }

  /**
   * Locate an active gameplay session suitable for live pushes and online indicators:
   * skips detached `channel` (`channelId <= 0 && roomId === null`), detached `shop`
   * (`stage === "select_server"`), and detached `square` (`squareSlot < 0 && roomId === null`)
   * sockets, preferring `channel` -> `shop` -> `square`.
   */
  public findActiveGameplay(charId: number): ClientSession | undefined {
    const ch = this.findOnlineOnService(charId, "channel");
    const sh = this.findOnlineOnService(charId, "shop");
    const sq = this.findOnlineOnService(charId, "square");
    return (
      (ch && this.isActiveGameplaySession(ch) ? ch : undefined) ??
      (sh && this.isActiveGameplaySession(sh) ? sh : undefined) ??
      (sq && this.isActiveGameplaySession(sq) ? sq : undefined)
    );
  }

  /**
   * Strict service nickname lookup — never falls back to another TCP service.
   * Prefers exact match before ASCII-only case-insensitive fallback (`foldAsciiLower`, matching
   * SQLite's built-in `COLLATE NOCASE`) so distinct-case non-ASCII nicknames (e.g. TW CP950
   * fullwidth `Ａ`/`ａ`) can never hijack whispers, room password-bypass invites, or direct invites
   * even when the intended recipient is offline or on another service, while legacy `BINARY` rows
   * online simultaneously still resolve exact matches first.
   */
  public findOnlineByNicknameOnService(
    nickname: string,
    service: ClientSession["service"],
  ): ClientSession | undefined {
    const lower = foldAsciiLower(nickname);
    let ciMatch: ClientSession | undefined;
    for (const s of this.sessions) {
      if (s.closed || s.service !== service) continue;
      if (s.players.some((p) => p.character.nickname === nickname)) return s;
      if (!ciMatch && s.players.some((p) => foldAsciiLower(p.character.nickname) === lower)) {
        ciMatch = s;
      }
    }
    return ciMatch;
  }

  /** Count authenticated accounts on the Square floor; a 2P connection uses one visible slot but two accounts. */
  public countSquarePlayers(): number {
    let count = 0;
    for (const sp of this.squarePlayers.values()) {
      if (!sp.session.closed) count += sp.session.players.length;
    }
    return count;
  }

  /** All configured Square channels share one plaza and therefore one effective capacity. */
  public getSquareCapacity(): number {
    return effectiveSquareCapacity(this.config.channels);
  }

  /**
   * Check account headroom AND a physical player slot before any CS 6 re-auth cleanup.
   * A same-service duplicate will be evicted as a whole connection, including its 2P
   * partner, so its existing Square slot and accounts are reclaimable. Closed or
   * inconsistent map entries are not assumed reclaimable until cleanup removes them.
   */
  public canEnterSquare(session: ClientSession, players: ReadonlyArray<ClientSession["players"][number]>): boolean {
    if (players.length === 0) return false;
    const accountIds = new Set(players.map((p) => p.account.id));
    const authKeys = new Set(players.map((p) => p.authKey));
    let usersAfterHandoff = players.length;
    let occupiedSlotsAfterHandoff = 0;
    for (const [slot, sp] of this.squarePlayers) {
      const occupant = sp.session;
      const ownsSlot = occupant.squareSlot === slot;
      const selfWillLeave = occupant === session && session.service === "square" && ownsSlot;
      const duplicateWillLeave =
        occupant !== session && occupant.service === "square" && !occupant.closed && this.sessions.has(occupant) && ownsSlot &&
        occupant.players.some((p) => accountIds.has(p.account.id) || authKeys.has(p.authKey));
      if (selfWillLeave || duplicateWillLeave) continue;
      if (slot >= 1 && slot <= MAX_SQUARE_PLAYER_SLOTS) occupiedSlotsAfterHandoff++;
      if (!occupant.closed) usersAfterHandoff += occupant.players.length;
    }
    return usersAfterHandoff <= this.getSquareCapacity() && occupiedSlotsAfterHandoff < MAX_SQUARE_PLAYER_SLOTS;
  }

  public countChannelUsers(channelId: number): number {
    if (channelId <= 0) return 0;
    return tallyChannelUsers(this.sessions).get(channelId) ?? 0;
  }

  public getLobbySessions(channelId: number): ClientSession[] {
    if (channelId <= 0) return [];
    const out: ClientSession[] = [];
    for (const s of this.sessions) {
      if (!s.closed && s.service === "channel" && s.isAuthenticated && s.channelId === channelId && s.roomId === null) {
        out.push(s);
      }
    }
    return out;
  }

  public getChannelSessions(channelId: number): ClientSession[] {
    if (channelId <= 0) return [];
    const out: ClientSession[] = [];
    for (const s of this.sessions) {
      if (!s.closed && s.service === "channel" && s.isAuthenticated && s.channelId === channelId) {
        out.push(s);
      }
    }
    return out;
  }

  public getGuildOnlineSessions(guildId: number): ClientSession[] {
    if (guildId <= 0) return [];
    const out: ClientSession[] = [];
    for (const s of this.sessions) {
      if (this.isActiveGameplaySession(s) && s.players.some((p) => p.character.guild_id === guildId)) {
        out.push(s);
      }
    }
    return out;
  }

  public getChannelRooms(channelId: number): Map<number, GameRoom> {
    let map = this.roomsByChannel.get(channelId);
    if (!map) {
      map = new Map();
      this.roomsByChannel.set(channelId, map);
    }
    return map;
  }

  public getRoom(channelId: number, roomId: number): GameRoom | undefined {
    if (channelId <= 0) return undefined;
    return this.roomsByChannel.get(channelId)?.get(roomId);
  }

  public createRoom(opts: {
    channelId: number;
    channelType: number;
    kind: GameRoom["kind"];
    title: string;
    password: string;
    gameMode: number;
    roomOption: number;
    mapId: number;
    maxPlayers?: number;
  }): GameRoom | null {
    if (!Number.isInteger(opts.channelId) || opts.channelId <= 0) return null;
    const rooms = this.getChannelRooms(opts.channelId);
    const maxRooms = Math.max(1, Math.min(255, this.config.economy.maxRoomsPerChannel));
    let roomId = -1;
    for (let id = 1; id <= maxRooms; id++) {
      if (!rooms.has(id)) {
        roomId = id;
        break;
      }
    }
    if (roomId < 0) {
      // Reclaim stale 0-player rooms (e.g. unjoined Square PK rooms) before failing with full channel.
      this.reapOrphanRooms(60_000);
      for (let id = 1; id <= maxRooms; id++) {
        if (!rooms.has(id)) {
          roomId = id;
          break;
        }
      }
    }
    if (roomId < 0) return null;

    const defaultMax =
      opts.kind === "exchange" ? 2 : opts.kind === "chatting" ? 12 : 8;
    const requestedMax =
      opts.maxPlayers !== undefined && Number.isFinite(opts.maxPlayers)
        ? Math.trunc(opts.maxPlayers)
        : defaultMax;
    const slotCap =
      opts.kind === "exchange"
        ? 2
        : opts.kind === "chatting" || isExchangeChannel(opts.channelType)
          ? 12
          : isTenSlotChannel(opts.channelType)
            ? 10
            : 8;
    const maxPlayers = Math.max(1, Math.min(slotCap, requestedMax));
    const safeMapId =
      Number.isInteger(opts.mapId) && opts.mapId >= 1 && opts.mapId <= 0xffff_ffff ? opts.mapId : 1;
    const slots: RoomSlot[] = [];
    for (let i = 0; i < Math.max(10, slotCap); i++) {
      slots.push({
        slotIdx: i,
        state: i < maxPlayers ? "open" : "closed",
        session: null,
        playerIdx: 0,
        authKey: 0,
        charId: 0,
        selectedChar: 0,
        teamId: i % 2,
        ready: false,
        aiDifficulty: 1,
        alive: false,
        trapped: false,
        kills: 0,
        deaths: 0,
        loaded: false,
        endAcked: false,
        lives: 1,
        isCaptain: false,
        lastKillerSlot: 0xff,
        freeRescuesLeft: this.config.economy.freeRescuesPerRound,
        appearanceFlag: 0,
      });
    }

    const cleanTitle = stripControlChars(opts.title).trim().slice(0, MAX_ROOM_TITLE_LEN);
    const cleanPassword = stripControlChars(opts.password).slice(0, MAX_ROOM_PASSWORD_LEN);
    const roomKey = this.nextRoomKey;
    this.nextRoomKey = this.nextRoomKey >= 0x7fffffff ? 0x500001 : this.nextRoomKey + 1;
    const room: GameRoom = {
      roomId,
      roomKey,
      channelId: opts.channelId,
      channelType: opts.channelType,
      kind: opts.kind,
      title: cleanTitle || `爆爆王房間 #${roomId}`,
      password: cleanPassword,
      gameMode: opts.gameMode,
      roomOption: opts.roomOption,
      mapId: safeMapId,
      mapCode: (this.mapDefMap.get(safeMapId)?.code ?? safeMapId) & 0xffff,
      maxPlayers,
      hostSlot: 0,
      isPlaying: false,
      createdAt: Date.now(),
      roundId: 0,
      randSeed: 0,
      mapSeq: 0,
      matchStartedAt: 0,
      timeLimitSec: this.config.economy.matchTimeLimitSec,
      nextBombId: 1,
      bombs: new Map(),
      activeItemBoxIds: new Set(),
      slots,
      matchStarted: false,
      matchSettled: false,
      brokenBricks: new Set(),
      brokenBrickCount: 0,
      liveBoxMask: null,
      liveBoxGridRef: null,
      startDistinctTeams: 0,
      droppedItemCount: 0,
      captainTeamsAssigned: 0,
      captainKillerSlot: 0xffffffff,
      stageClearWave: 0,
      stageClearNpcKills: new Set(),
      bulaTiles: new Map(),
      caughtRabbits: new Set(),
      rabbitSlotScores: new Map(),
      rabbitTeamScores: new Map(),
      timebombHolderSlot: -1,
    };
    rooms.set(roomId, room);
    return room;
  }

  public nextRoundNumber(): number {
    const id = this.nextRoundId >= 1 && this.nextRoundId <= 0xffff_ffff ? this.nextRoundId : 1;
    this.nextRoundId = id >= 0xffff_ffff ? 1 : id + 1;
    return id;
  }

  public countRoomPlayers(room: GameRoom): number {
    let n = 0;
    for (const sl of room.slots) {
      if (sl.state === "player") n++;
    }
    return n;
  }

  public getRoomSessions(room: GameRoom): ClientSession[] {
    const seen = new Set<ClientSession>();
    for (const sl of room.slots) {
      if (sl.state === "player" && sl.session && !sl.session.closed) {
        seen.add(sl.session);
      }
    }
    return [...seen];
  }

  /**
   * Returns `true` when `room` has an unexpired private Square PK reservation (`allowedCharIds.size > 0`)
   * that does not include any player in `session`. Lazily prunes expired entries.
   */
  public isRoomReservedForOther(room: GameRoom, session: ClientSession, now = Date.now()): boolean {
    const key = `${room.roomId}:${room.roomKey}`;
    const res = this.squareReservedRooms.get(key);
    if (!res) return false;
    if (res.createdAt > now) {
      res.createdAt = now;
    } else if (now - res.createdAt > SQUARE_RESERVATION_TTL_MS) {
      this.squareReservedRooms.delete(key);
      return false;
    }
    if (res.channelId !== room.channelId) return false;
    if (res.allowedCharIds.size === 0) return false;
    return !session.players.some((pl) => res.allowedCharIds.has(pl.character.id));
  }

  public deleteRoomIfEmpty(room: GameRoom): boolean {
    if (this.countRoomPlayers(room) > 0) return false;
    this.clearRoomTimers(room);
    const resKey = `${room.roomId}:${room.roomKey}`;
    const res = this.squareReservedRooms.get(resKey);
    if (res && res.channelId === room.channelId) {
      this.squareReservedRooms.delete(resKey);
    }
    this.roomVoteKicks.delete(`${room.channelId}:${room.roomId}:${room.roomKey}`);
    const inner = this.roomsByChannel.get(room.channelId);
    inner?.delete(room.roomId);
    // Reclaim the per-channel room map once its last room is gone so a long-lived process
    // that creates/deletes many rooms does not accumulate empty inner Maps forever.
    if (inner && inner.size === 0) {
      this.roomsByChannel.delete(room.channelId);
    }
    return true;
  }

  /** Reclaim 0-player non-playing rooms older than `maxEmptyAgeMs` and sweep expired Square PK reservations. */
  public reapOrphanRooms(
    maxEmptyAgeMs = 60_000,
    now = Date.now(),
    onDeleted?: (room: GameRoom) => void,
  ): number {
    let reaped = 0;
    for (const rooms of this.roomsByChannel.values()) {
      for (const room of [...rooms.values()]) {
        if (room.createdAt > now) {
          room.createdAt = now;
          continue;
        }
        if (!room.isPlaying && this.countRoomPlayers(room) === 0 && now - room.createdAt >= maxEmptyAgeMs) {
          if (this.deleteRoomIfEmpty(room)) {
            reaped++;
            onDeleted?.(room);
          }
        }
      }
    }
    for (const [key, res] of this.squareReservedRooms) {
      if (res.createdAt > now) {
        res.createdAt = now;
        continue;
      }
      if (now - res.createdAt > SQUARE_RESERVATION_TTL_MS) {
        this.squareReservedRooms.delete(key);
      }
    }
    return reaped;
  }

  public allocateSquareSlot(): number {
    for (let attempt = 0; attempt < MAX_SQUARE_PLAYER_SLOTS; attempt++) {
      const slot = Number.isInteger(this.nextSquareSlot) && this.nextSquareSlot >= 1 && this.nextSquareSlot <= MAX_SQUARE_PLAYER_SLOTS
        ? this.nextSquareSlot : 1;
      this.nextSquareSlot = slot === MAX_SQUARE_PLAYER_SLOTS ? 1 : slot + 1;
      if (!this.squarePlayers.has(slot)) return slot;
    }
    return -1;
  }

  /**
   * Populate `mapDestructibleGrids` for all configured server maps plus `Square01` (49x37 plaza)
   * in a single read-only pass over `<assetsDir>/Fx.idd` (or `<assetsDir>/Fx.idd.zip`).
   * Safe no-op if `Fx.idx`/`.idd` is absent.
   */
  public async loadMapDestructibleGrids(assetsDir = this.config.assetsDir): Promise<number> {
    const names = this.maps.map((m) => m.fileName);
    if (!names.some((n) => n.trim().toLowerCase() === "square01")) {
      names.push("Square01");
    }
    const loaded = await loadMapDestructibleGridsFromAssets(assetsDir, names);
    for (const [k, v] of loaded) {
      this.mapDestructibleGrids.set(k, v);
    }
    return loaded.size;
  }
}

/**
 * Scan `<assetsDir>/Fx.idx` in exact `CA.exe` `sub_52EEF7` enumeration order (`Map/*` entries)
 * and build a lowercased basename -> 0-based index table for `S->C 115` (`sub_5015A8` -> `sub_52E70C`).
 * Returns an empty map when `Fx.idx` is absent or unreadable (callers fall back to `MapDef.fxMapIdx`).
 */
export function loadFxMapIndexTable(assetsDir: string): Map<string, number> {
  const out = new Map<string, number>();
  const trimmed = assetsDir.trim();
  if (!trimmed) return out;
  const idxPath = join(trimmed, "Fx.idx");
  if (!existsSync(idxPath)) return out;
  try {
    const index = parsePackIndex(readFileCappedSync(idxPath, MAX_PACK_INDEX_BYTES, "Fx.idx"), PACK_KEY_FX);
    let mapIdx = 0;
    for (const e of index.entries) {
      const normalized = e.name.replace(/\\/g, "/");
      if (!normalized.toLowerCase().startsWith("map/")) continue;
      const base = normalized.slice(4);
      if (base.length > 0 && !out.has(base.toLowerCase())) {
        out.set(base.toLowerCase(), mapIdx);
      }
      mapIdx++;
    }
  } catch {
    // Non-fatal: headless/minimal deployments without client Fx.idx fall back to pre-defined MapDef.fxMapIdx.
  }
  return out;
}
