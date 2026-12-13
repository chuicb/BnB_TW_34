/**
 * BnB TW v34 Server — Offline/WAL GM & Database Admin CLI.
 *
 * Works safely while the server is running thanks to SQLite WAL mode.
 *
 * Usage:
 *   bun run admin -- [--db path/to/bnb_tw34.db] <command> [args...]
 *
 * Commands:
 *   stats
 *   list-users [--limit N]
 *   inspect <nickname>
 *   give-lucci <nickname> <delta>
 *   give-cash <nickname> <delta>
 *   give-item <nickname> <itemId> [--qty N] [--days D]
 *   set-level <nickname> <level> [--exp N]
 *   create-coupon <code> <itemId> [--qty N] [--days D] [--max-uses N]
 *   send-memo <nickname> <message> [--from GM]
 *   ban <username> [--hours H]          (default: permanent until year 2099)
 *   unban <username>
 *   reset-password <username> <newPassword>
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildClientChannels } from "../codec/channelIdentity.ts";
import { decodeCp950, hasUnencodableCp950 } from "../codec/cp950.ts";
import { TW_TZ_OFFSET_MS } from "../codec/structs.ts";
import { findShadowedServerConfigKeys, loadConfig } from "../config.ts";
import {
  type KnownPackName,
  BNB_ANIM_TICK_MS,
  buildMapDestructibleGrid,
  composeAlignedFramesToSheet,
  crossCheckMapsAgainstFxIndex,
  decodeCreditText,
  decodeSpriteV2AlignedFrames,
  decodeSpriteV2Frame,
  decodeSpriteV2Sheet,
  decompressMinimap,
  decryptPackEntry,
  encodeRgbaFramesToApng,
  encodeRgbaToPng,
  inspectClientAssets,
  listPackAssets,
  buildFullMapCatalogFromAssets,
  looksLikeSpriteV2,
  PACK_KEY_FX,
  PACK_KEY_TE,
  parseAllObjectTableLeaves,
  parseBomberAttr,
  parseClientStringXml,
  parseFontFftHeader,
  parseFxLangIstf,
  parseHexRgba,
  parseItemAttr,
  parseMapBinary,
  parseMapGroup,
  parseObjectTableIndex,
  parseOggVorbisHeader,
  parsePack0001,
  parsePackIndex,
  parseSpriteV2,
  parseTileInfoList,
  parseXmlInit,
  readPackEntriesRaw,
  readQualifiedPackAsset,
  renderFftTextToRgba,
  renderMapAnimatedFromAssets,
  renderMapCollisionGridToRgba,
  renderMapTexturedFromAssets,
  resolveObjectTableAnimation,
  resolveObjectTableLeafFromAssets,
  resolvePack0001ObjectTableAnimation,
  scaleRgbaNearest,
  summarizeMapScript,
} from "../crypto/packArchive.ts";
import { buildStackableItemIds, DEFAULT_MAPS, mergeServerCatalogs } from "../data/catalogs.ts";
import { GameDatabase, MAX_MEMOS_PER_CHAR, MAX_U32, PERMANENT_BAN_SENTINEL_MS } from "../db/database.ts";
import { readFileCappedSync, MAX_FONT_FILE_BYTES, MAX_PACK_INDEX_BYTES } from "../util/file.ts";
import { codePointLength, MAX_MEMO_BODY_LEN, MAX_PASSWORD_LEN, stripControlChars, TW34_NAME_MAX } from "../util/text.ts";
import { errorMessage } from "../util/error.ts";

/**
 * 執行 CLI 子命令：正常結束印出結果；例外時印 stderr、設 `exitCode = 1`；最後一律依 `exitCode` 結束行程。
 *（取代六處重複的 try/catch + `process.exitCode = 1` + `process.exit(...)` 樣板。）
 */
async function runCliSubcommand(
  run: () => Promise<void> | void,
  exit: (code: number) => void = (code) => process.exit(code),
): Promise<void> {
  try {
    await run();
  } catch (err) {
    console.error(errorMessage(err));
    process.exitCode = 1;
  }
  exit(Number(process.exitCode ?? 0));
}

const MAX_BAN_HOURS = 876_000; // ~100 years (prevents Date overflow / Invalid time value)

const HELP_TEXT = `BnB TW v34 GM / Admin CLI
Usage: bun run admin -- [--db data/bnb_tw34.db] <command> [args...]

Commands:
  stats                                              Show database row counts
  list-users [--limit N]                             List accounts & characters (default limit 50)
  inspect <nickname>                                 Inspect character stats, inventory, guild & couple
  give-lucci <nickname> <delta>                      Add/subtract Lucci (clamped >= 0)
  give-cash <nickname> <delta>                       Add/subtract account Cash (clamped >= 0)
  give-item <nickname> <itemId> [--qty N] [--days D] Grant item to inventory (days=0 permanent)
  remove-item <nickname> <uid>                       Remove a specific inventory item row by DB uid
  rename-char <oldNickname> <newNickname>            Rename a character safely (2..24 printable chars, unique)
  divorce <nickname>                                 Dissolve a character's active couple relationship
  set-level <nickname> <level> [--exp N]             Set character level (and optional EXP)
  set-emblem <nickname> <a> <b> <c>                  Set character profile emblem IDs (each 0..65535)
  set-title <nickname> <text> [--style N] | --clear  Set or clear custom character title (style 0..255)
  set-ring-level <nickname> <level>                  Update active couple ring level (1..6)
  create-coupon <code> <itemId> [--qty N] [--days D] [--max-uses N] [--expire-hours H]
                                                     Create or update a redeemable coupon code (expire-hours=0 never)
  list-coupons                                       List all configured coupon codes & usage
  list-coupon-redemptions [code] [--limit N]         List coupon redemption history & timestamps (max 500)
  delete-coupon <code>                               Delete a coupon code (e.g. WELCOME2026)
  send-memo <nickname> <message> [--from GM] [--force]
                                                     Deliver an offline memo to a character (enforces 100-memo cap unless --force)
  ban <username> [--hours H]                         Ban account (omit --hours for permanent)
  unban <username>                                   Remove account ban
  set-gm <username> <0|1>                            Grant (1) or revoke (0) GM slash command privilege
  reset-password <username> <newPassword>            Hash (Argon2id) and update account password (enforces server minPasswordLength)
  delete-account <username> --confirm                Delete account & characters (refuses active guild masters)
  list-guilds [limit]                                List guilds with master, points & member count (max 500)
  disband-guild <guildId>                            Atomically disband a guild and clear member guild refs
  list-market [limit]                                List active UserMarket listings (max 500)
  cancel-market <listingId>                          Cancel an active listing and return the item to seller
  list-reports [limit] [targetName]                  List recent C->S 105 player reports (max 500)
  delete-report <id>                                 Dismiss/delete a player report by ID
  prune-old-reports <days>                           Delete player reports older than <days> (1..3650)
  prune-expired-items                                Delete expired inventory rows (expire_ms <= now)
  prune-old-memos <days>                             Delete read memos older than <days> (1..3650)
  prune-qmark                                        Delete previous-day rows from qmark_daily
  prune-expired-gifts                                Delete unclaimed expired gifts (expire_at <= now)
  reclaim-expired-market                             Return expired active market listings to sellers
  run-maintenance                                    Run full online sweep (market + items + gifts + qmark + WAL)
  db-check                                           Run SQLite integrity_check & foreign_key_check
  backup <destPath>                                  Create atomic online snapshot via SQLite VACUUM INTO
  check-config [path]                                Validate external JSON config & merged catalogs (no DB writes)
  inspect-assets [assetsDir] [--config path] [--json] [--maps] [--all-maps] [--deep]
                                                     Audit TW v34 .idx/.idd(.zip) packs, CRCs, ObjectTables, Map/* & --deep sprites/audio
  list-assets [pack|pack:IDDX/..|pack:ObjectTable/..] [--prefix p] [--assets-dir dir] [--encrypted] [--limit N] [--json]
                                                     List/filter entries in Fx/CharTE/EmoTE (or inside PACK0001 / ObjectTable) without DB
  export-asset <pack:path[!inner]> --out <dest> [--assets-dir dir] [--png [--frame N | --sheet [--cols N] | --cell-size N | --textured [--spawns] [--items]] [--state name] [--color 0..8|name] [--scale N] | --apng [--state name] [--color 0..8|name] [--spawns] [--items] [--max-frames N] [--item-anim-ticks N] [--max-cycle-ticks N] [--tick-ms N | --fps N | --delay-ms N] [--loop N] [--scale N] | --json]
                                                     Export & decode one asset (raw/OGG/JPG, --png sprite/sheet/map-grid/2.5D map, --apng sprite/ObjectTable/animated 2.5D map, or --json) without DB
  export-map-catalog --out <dest.json> [--assets-dir dir] [--exclude-defaults] [--wrap-config] [--start-id N] [--json]
                                                     Export all 570 Fx:Map/* definitions (exact fxMapIdx & dims) as BNB_CONFIG_FILE extraMaps JSON without DB
  render-font <font> <text> --out <dest.png> [--assets-dir dir] [--scale N] [--fg #hex] [--outline #hex|none] [--bg #hex] [--padding N]
                                                     Render text to RGBA PNG using TW v34 CxUni*.fft or CxDefault.fft without DB`;

interface ParsedArgs {
  positional: string[];
  flags: Map<string, string>;
}

const BOOLEAN_FLAGS = new Set([
  "help",
  "json",
  "maps",
  "all-maps",
  "deep",
  "png",
  "apng",
  "sheet",
  "textured",
  "spawns",
  "items",
  "encrypted",
  "confirm",
  "force",
  "clear",
  "exclude-defaults",
  "wrap-config",
]);
const VALUE_FLAGS = new Set([
  "config",
  "limit",
  "qty",
  "days",
  "exp",
  "max-uses",
  "expire-hours",
  "from",
  "hours",
  "style",
  "out",
  "assets-dir",
  "frame",
  "cols",
  "cell-size",
  "fps",
  "delay-ms",
  "tick-ms",
  "max-frames",
  "item-anim-ticks",
  "max-cycle-ticks",
  "start-id",
  "state",
  "color",
  "loop",
  "prefix",
  "scale",
  "fg",
  "outline",
  "bg",
  "padding",
]);
const EMPTY_FLAG_SET: ReadonlySet<string> = new Set();
const COMMAND_FLAGS: Record<string, ReadonlySet<string>> = {
  "inspect-assets": new Set(["json", "config", "maps", "all-maps", "deep"]),
  "list-assets": new Set(["prefix", "assets-dir", "encrypted", "limit", "json"]),
  "export-asset": new Set([
    "out",
    "assets-dir",
    "png",
    "apng",
    "fps",
    "delay-ms",
    "tick-ms",
    "max-frames",
    "item-anim-ticks",
    "max-cycle-ticks",
    "state",
    "color",
    "loop",
    "scale",
    "frame",
    "sheet",
    "cols",
    "cell-size",
    "textured",
    "spawns",
    "items",
    "json",
  ]),
  "export-map-catalog": new Set(["out", "assets-dir", "exclude-defaults", "wrap-config", "start-id", "json"]),
  "render-font": new Set(["out", "assets-dir", "scale", "fg", "outline", "bg", "padding"]),
  "list-users": new Set(["limit"]),
  "give-item": new Set(["qty", "days"]),
  "set-level": new Set(["exp"]),
  "set-title": new Set(["style", "clear"]),
  "create-coupon": new Set(["qty", "days", "max-uses", "expire-hours"]),
  "list-coupon-redemptions": new Set(["limit"]),
  "send-memo": new Set(["from", "force"]),
  ban: new Set(["hours"]),
  "delete-account": new Set(["confirm"]),
};

/**
 * Max positional token count (including command name at index 0) for every fixed-arity admin command.
 * Prevents silent operator mistakes such as `ban alice 12` (missing `--hours`, which would permanently ban!)
 * or `give-item alice 1001 5` (missing `--qty`). Only `send-memo` intentionally joins variadic body tokens.
 */
const COMMAND_MAX_POSITIONAL: Record<string, number> = {
  stats: 1,
  "list-users": 1,
  inspect: 2,
  "give-lucci": 3,
  "give-cash": 3,
  "give-item": 3,
  "remove-item": 3,
  "rename-char": 3,
  divorce: 2,
  "set-level": 3,
  "set-emblem": 5,
  "set-title": 3,
  "set-ring-level": 3,
  "create-coupon": 3,
  "list-coupons": 1,
  "list-coupon-redemptions": 2,
  "delete-coupon": 2,
  ban: 2,
  unban: 2,
  "set-gm": 3,
  "reset-password": 3,
  "delete-account": 2,
  "list-guilds": 2,
  "disband-guild": 2,
  "list-market": 2,
  "cancel-market": 2,
  "list-reports": 3,
  "delete-report": 2,
  "prune-old-reports": 2,
  "prune-expired-items": 1,
  "prune-old-memos": 2,
  "prune-qmark": 1,
  "prune-expired-gifts": 1,
  "reclaim-expired-market": 1,
  "run-maintenance": 1,
  "db-check": 1,
  backup: 2,
  "check-config": 2,
  "inspect-assets": 2,
  "list-assets": 2,
  "export-asset": 2,
  "export-map-catalog": 1,
  "render-font": 3,
};

function parseFlags(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
    if (tok === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (tok.startsWith("--")) {
      const eq = tok.indexOf("=");
      if (eq >= 0) {
        const key = tok.slice(2, eq);
        if (BOOLEAN_FLAGS.has(key)) {
          throw new Error(`Flag --${key} does not accept a value`);
        }
        if (!VALUE_FLAGS.has(key)) {
          throw new Error(`Unknown flag: --${key}`);
        }
        flags.set(key, tok.slice(eq + 1));
      } else {
        const key = tok.slice(2);
        if (BOOLEAN_FLAGS.has(key)) {
          flags.set(key, "true");
        } else if (VALUE_FLAGS.has(key)) {
          if (i + 1 >= argv.length || argv[i + 1]!.startsWith("--")) {
            throw new Error(`Missing value for flag: --${key}`);
          }
          flags.set(key, argv[++i]!);
        } else {
          throw new Error(`Unknown flag: --${key}`);
        }
      }
    } else {
      positional.push(tok);
    }
  }
  return { positional, flags };
}

function assertCommandFlags(cmd: string, flags: Map<string, string>): void {
  const allowed = Object.hasOwn(COMMAND_FLAGS, cmd) ? COMMAND_FLAGS[cmd]! : EMPTY_FLAG_SET;
  for (const key of flags.keys()) {
    if (key !== "help" && !allowed.has(key)) {
      throw new Error(`Flag --${key} is not supported for command '${cmd}'`);
    }
  }
}

function assertCommandMaxPositional(cmd: string, positional: readonly string[]): void {
  const max = Object.hasOwn(COMMAND_MAX_POSITIONAL, cmd) ? COMMAND_MAX_POSITIONAL[cmd] : undefined;
  if (max !== undefined && positional.length > max) {
    const extra = positional.slice(max).join(" ");
    throw new Error(
      `Too many arguments for '${cmd}' (unexpected: ${extra}; Usage: ${cmd} — run 'help' for exact flags/syntax)`,
    );
  }
}

function isKnownAdminCommand(cmd: string): boolean {
  return cmd === "send-memo" || Object.hasOwn(COMMAND_MAX_POSITIONAL, cmd);
}

function formatIsoSafe(ms: number): string {
  if (!Number.isFinite(ms)) return `invalid(${ms})`;
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) ? d.toISOString() : `invalid(${ms})`;
}

function requireInt(raw: string | undefined, label: string): number {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed === "") {
    throw new Error(`Missing required integer argument: ${label}`);
  }
  if (!/^[+-]?\d+$/.test(trimmed)) {
    throw new Error(`Invalid integer for ${label}: ${raw}`);
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) {
    throw new Error(`Invalid integer for ${label}: ${raw}`);
  }
  return n;
}

function optionalInt(flags: Map<string, string>, key: string, fallback: number): number {
  const raw = flags.get(key);
  if (raw === undefined) return fallback;
  return requireInt(raw, `--${key}`);
}

/** Validate ServerConfig + optional external JSON file + merged catalog references without touching SQLite. */
export function runCheckConfig(configPath?: string): string {
  const effectivePath = (configPath ?? process.env.BNB_CONFIG_FILE ?? "").trim();
  const cfg = loadConfig(effectivePath ? { configFile: effectivePath } : {});
  const merged = mergeServerCatalogs(cfg);
  const advertised = buildClientChannels(cfg.channels, cfg.squarePort);
  const squareEntry = advertised.find((ch) => ch.isSquare);
  const lines = [
    `Config OK${effectivePath ? ` (${effectivePath})` : " (built-in defaults + env)"}`,
    `publicIp      : ${cfg.publicIp}`,
    `logFormat     : ${cfg.logFormat}`,
    `metrics       : ${cfg.metricsPort >= 0 ? `${cfg.metricsHost}:${cfg.metricsPort} (${cfg.metricsToken ? "bearer-auth" : "unauthenticated"})` : "disabled"}`,
    `guards        : chatFilter=${cfg.enableChatFilter ? "ON" : "OFF"} strictMap=${cfg.strictMapValidation ? "ON" : "OFF"} maintenance=${cfg.maintenanceIntervalMs > 0 ? `${cfg.maintenanceIntervalMs}ms` : "OFF"} strictTile=${cfg.strictMapTileValidation ? "ON" : "OFF"} orphanReap=${cfg.orphanReapIntervalMs > 0 ? `${cfg.orphanReapIntervalMs}ms` : "OFF"}`,
    `auth          : autoRegister=${cfg.autoRegister ? "ON" : "OFF"} beanfun=${cfg.allowBeanfunAutoLogin ? "ON" : "OFF"} strictStart=${cfg.strictStartValidation ? "ON" : "OFF"} loginIpLimit=${cfg.maxLoginsPerIpWindow > 0 ? `${cfg.maxLoginsPerIpWindow}/${cfg.rateLimits.loginWindowMs}ms` : "OFF"}`,
    `chargeUrl     : ${cfg.chargeUrl || "(empty)"}`,
    `motd          : ${cfg.motd}`,
    `channels      : ${cfg.channels.length} (${cfg.channels.map((c) => `#${c.id}:${c.name}`).join(", ")})`,
    `squareEntry   : ${squareEntry ? `#${squareEntry.id} ${advertised === cfg.channels ? "configured" : "implicit"}; advertised=${advertised.length}` : "unavailable (channel table full)"}`,
    `shopItems     : ${merged.shopItems.length} (+${cfg.extraShopItems.length} override/extra)`,
    `maps          : ${merged.maps.length} (+${cfg.extraMaps.length} override/extra)`,
    `packages      : ${merged.packageMap.size} bundles / ${merged.packages.length} entries (+${cfg.extraPackages.length} override/extra)`,
    `quests        : ${merged.quests.length} (+${cfg.extraQuests.length} override/extra)`,
    `starterItems  : ${cfg.starterItems.map((it) => `${it.itemId}x${it.quantity}`).join(", ") || "(none)"}`,
    `economy       : starter=${cfg.economy.starterLucci}L/${cfg.economy.starterCash}C tax=${cfg.economy.marketTaxBps}bps exTax=${cfg.economy.exchangeTaxBps}bps listDays=${cfg.economy.marketListingDays}d giftExp=${cfg.economy.giftExpireDays}d exp=${cfg.economy.expRate}x lucci=${cfg.economy.lucciRate}x expLv=${cfg.economy.expPerLevel} round=${cfg.economy.matchTimeLimitSec}s gacha=${cfg.economy.gachaCashPrice}C qmark=${cfg.economy.qmarkLucciReward}L brick=${cfg.economy.lucciBrickReward}L uncatExt=${cfg.economy.uncatalogedExtendPrice}L/${cfg.economy.uncatalogedExtendDays}d uncatSell=${cfg.economy.uncatalogedSellLucci}L mktMax=${cfg.economy.maxActiveMarketListings} bskMax=${cfg.economy.maxBasketItems} pkMap=${cfg.economy.squarePkMapId} rescues=${cfg.economy.freeRescuesPerRound} vkTtl=${cfg.economy.voteKickTtlMs}ms busy=${cfg.economy.dbBusyTimeoutMs}ms`,
    `settlement    : exp=${cfg.settlement.winExp}/${cfg.settlement.drawExp}/${cfg.settlement.loseExp}+${cfg.settlement.killExp}/k lucci=${cfg.settlement.winLucci}/${cfg.settlement.drawLucci}/${cfg.settlement.loseLucci}+${cfg.settlement.killLucci}/k guildBonus=${cfg.settlement.guildMatchBonus} pts=${cfg.settlement.winPoints}/${cfg.settlement.drawPoints}/${cfg.settlement.losePoints} couple=${cfg.settlement.coupleWinPoints}/${cfg.settlement.coupleDrawPoints}/${cfg.settlement.coupleLosePoints} rings=[${cfg.settlement.coupleRingThresholds.join(",")}] stageClear=${cfg.settlement.stageClearKillScore}/${cfg.settlement.stageClearNpcScore}/${cfg.settlement.stageClearWaveScore}`,
    `rateLimits    : loginWin=${cfg.rateLimits.loginWindowMs}ms(fail=${cfg.rateLimits.maxLoginFailsPerIp},reg=${cfg.rateLimits.maxRegistersPerIp},dup=${cfg.rateLimits.maxDupChecksPerIp}) qmark=${cfg.rateLimits.maxDailyQmarkClaims}/d(${cfg.rateLimits.qmarkCooldownMs}ms) coupon=${cfg.rateLimits.maxCouponsPerWindow}/${cfg.rateLimits.couponWindowMs}ms query=${cfg.rateLimits.maxQueriesPerWindow}/${cfg.rateLimits.queryWindowMs}ms pwd=${cfg.rateLimits.maxPasswordChangesPerWindow} udp=${cfg.rateLimits.maxUdpPacketsPerSec}/s probe=${cfg.rateLimits.maxUdpProbePacketsPerSec}/s relayPeers=${cfg.rateLimits.maxUdpRelayPeers}(ttl=${cfg.rateLimits.udpRelayPeerTtlMs}ms,sweep=${cfg.rateLimits.udpRelayPeerSweepIntervalMs}ms,trackers=${cfg.rateLimits.maxUdpProbeIpTrackers},probeSweep=${cfg.rateLimits.udpProbeSweepIntervalMs}ms) write=${cfg.rateLimits.maxWritesPerWindow}/${cfg.rateLimits.writeWindowMs}ms sq=${cfg.rateLimits.maxSquareActionsPerWindow}/${cfg.rateLimits.squareActionWindowMs}ms rm=${cfg.rateLimits.maxRoomActionsPerWindow}/${cfg.rateLimits.roomActionWindowMs}ms bt=${cfg.rateLimits.maxBattleActionsPerWindow}/${cfg.rateLimits.battleActionWindowMs}ms`,
    `guild         : expand=+${cfg.economy.guildExpandStep} max=${cfg.economy.guildMaxMemberLimit} tiers=[${cfg.guildTierThresholds.join(",")}] posts=${cfg.economy.maxGuildPosts} reqs=${cfg.economy.maxGuildRequestsPerGuild}/${cfg.economy.maxGuildRequestsPerChar}`,
    `prizePools    : gacha=${merged.gachaPool ? `${merged.gachaPool.entries.length} items (w=${merged.gachaPool.totalWeight})` : "default(cat<=10)"} egg=${merged.eggPool ? `${merged.eggPool.entries.length} items (w=${merged.eggPool.totalWeight})` : "default(cat<=10)"}`,
  ];
  if (effectivePath) {
    const shadowed = findShadowedServerConfigKeys(effectivePath);
    if (shadowed.length > 0) {
      const preview = shadowed
        .slice(0, 8)
        .map((s) => `${s.key}<-${s.envVar}`)
        .join(", ");
      const more = shadowed.length > 8 ? ` (+${shadowed.length - 8} more)` : "";
      lines.push(
        `envShadowed   : ${shadowed.length} server.* key(s) overridden by non-empty env: ${preview}${more}`,
      );
    }
  }
  const fxIdxPath = cfg.assetsDir ? join(cfg.assetsDir, "Fx.idx") : "";
  if (fxIdxPath && existsSync(fxIdxPath)) {
    const fxIndex = parsePackIndex(new Uint8Array(readFileCappedSync(fxIdxPath, MAX_PACK_INDEX_BYTES, "Fx.idx")), PACK_KEY_FX);
    const xcheck = crossCheckMapsAgainstFxIndex(merged.maps, fxIndex);
    if (xcheck.missingFiles.length === 0 && xcheck.missingThemes.length === 0) {
      lines.push(`fxAssets      : OK (${xcheck.checked}/${xcheck.checked} maps & themes present in Fx.idx)`);
    } else {
      const missing: string[] = [
        ...xcheck.missingFiles.map((m) => `#${m.id}:${m.expected}`),
        ...xcheck.missingThemes.map((m) => `#${m.id}:${m.expected}`),
      ];
      lines.push(`fxAssets      : WARN ${missing.length} missing in Fx.idx (${missing.join(", ")})`);
    }
  }
  return lines.join("\n");
}

/** Read-only audit of TW v34 client pack archives (.idx/.idd/.idd.zip), Attr/* CRCs & map cross-check. */
export async function runInspectAssets(
  assetsDir?: string,
  options: {
    json?: boolean;
    configPath?: string;
    verifyMaps?: boolean;
    verifyAllMaps?: boolean;
    deep?: boolean;
  } = {},
): Promise<{ output: string; ok: boolean }> {
  const effectiveCfg = (options.configPath ?? process.env.BNB_CONFIG_FILE ?? "").trim();
  const cfg = loadConfig({
    ...(effectiveCfg ? { configFile: effectiveCfg } : {}),
    ...(assetsDir ? { assetsDir } : {}),
  });
  const merged = mergeServerCatalogs(cfg);
  const report = await inspectClientAssets(cfg.assetsDir, merged.maps, {
    verifyMaps: options.verifyMaps,
    verifyAllMaps: options.verifyAllMaps,
    deep: options.deep,
    shopItems: merged.shopItems,
  });

  if (options.json) {
    return { output: JSON.stringify(report, null, 2), ok: report.ok };
  }

  const warnSuffix = report.warnings.length > 0 ? ` [${report.warnings.length} warning(s)]` : "";
  const lines: string[] = [
    `Client Assets Audit (${report.assetsDir}): ${report.ok ? `OK${warnSuffix}` : `FAILED (${report.errors.length} issue(s))${warnSuffix}`}`,
  ];
  for (const p of report.packs) {
    if (!p.idxPresent) {
      lines.push(`  ${p.pack.padEnd(6)}: .idx missing (data=${p.dataSource})`);
      continue;
    }
    const crcSummary =
      p.verifiedEntries.length > 0
        ? p.verifiedEntries
            .map((v) => `${v.name}=${v.crcOk ? "OK" : "FAIL"}(0x${v.actual.toString(16).padStart(8, "0")})`)
            .join(", ")
        : "none checked";
    lines.push(
      `  ${p.pack.padEnd(6)}: v${p.version} ${p.entryCount} entries (${p.encryptedCount} encrypted, data=${p.dataSource}) | CRC: ${crcSummary}`,
    );
  }
  if (report.fxMapCount > 0 || report.fxThemeCount > 0) {
    lines.push(`  FxCatalog: ${report.fxMapCount} Map/* entries, ${report.fxThemeCount} Theme/* entries`);
  }
  if (report.bomberCount !== null || report.shipCount !== null || report.mapGroups.length > 0) {
    const groups = report.mapGroups.map((g) => `${g.name}(${g.count})`).join(", ");
    lines.push(
      `  AttrTables: bombers=${report.bomberCount ?? "?"}, ships=${report.shipCount ?? "?"}, dropItems=${report.dropItemCount ?? "?"}, mapGroups=[${groups}]`,
    );
  }
  if (report.objectTables.length > 0) {
    const ots = report.objectTables
      .map((t) => `${t.pack}=${t.entryCount}(${t.directoryCount}d/${t.leafCount}l)`)
      .join(", ");
    lines.push(`  ObjTables : ${ots}`);
  }
  if (report.mapCrossCheck) {
    const mc = report.mapCrossCheck;
    lines.push(
      `  MapCheck  : ${mc.checked} server maps checked (missingFiles=${mc.missingFiles.length}, missingThemes=${mc.missingThemes.length})`,
    );
  }
  if (report.shopCrossCheck) {
    const sc = report.shopCrossCheck;
    lines.push(
      `  ShopCheck : ${sc.checked} shop resourceNames checked (exact=${sc.exactMatches}, prefixed=${sc.prefixedMatches.length}, missing=${sc.missingResources.length})`,
    );
  }
  if (report.mapBinaryChecks.length > 0) {
    const okCount = report.mapBinaryChecks.filter((m) => m.crcOk && m.header !== null).length;
    lines.push(`  MapHeaders: ${okCount}/${report.mapBinaryChecks.length} server maps CRC+header verified`);
    for (const m of report.mapBinaryChecks) {
      if (m.header) {
        const h = m.header;
        lines.push(
          `    #${String(m.id).padEnd(2)} ${m.entryName.padEnd(16)} v${h.version} ${h.width}x${h.height} teams=${h.teamCount}x${h.perTeam} spawns=${h.spawnCount} cfgMax=${m.configuredMaxPlayers ?? "-"} hurry=${h.hurryUpMs}ms crc0=0x${h.mapCrc0.toString(16).padStart(8, "0")}`,
        );
      } else {
        lines.push(`    #${String(m.id).padEnd(2)} ${m.entryName.padEnd(16)} FAILED: ${m.error ?? "unknown"}`);
      }
    }
  }
  if (report.allMapsSummary) {
    const a = report.allMapsSummary;
    const dims = Object.entries(a.dimensions)
      .map(([k, v]) => `${k}:${v}`)
      .join(", ");
    lines.push(
      `  AllMaps   : ${a.crcOk}/${a.total} CRC OK (crcFail=${a.crcFailed}, parseFail=${a.parseFailed}, spawns=${a.minSpawns}..${a.maxSpawns}, dims=[${dims}])`,
    );
  }
  if (report.deepAudit) {
    const d = report.deepAudit;
    const encs = Object.entries(d.spriteEncodings)
      .map(([k, v]) => `${k}:${v}`)
      .join(", ");
    lines.push(
      `  DeepCrc   : ${d.outerCrcOk} outer OK (encrypted=${d.outerEncryptedCrcOk}, fail=${d.outerCrcFailed})`,
    );
    lines.push(
      `  DeepMaps  : ${d.mapsFullOk} full OK (fail=${d.mapsFullFailed}, drops=${d.mapTotalDrops}, fixed=${d.mapTotalFixedItems}, paths=${d.mapTotalPaths}, npcs=${d.mapTotalNpcs}, scripts=${d.mapScriptedCount} xmlOk=${d.mapScriptsOk} fail=${d.mapScriptsFailed}) | minimaps=${d.minimapsOk} OK (fail=${d.minimapsFailed})`,
    );
    lines.push(
      `  DeepSprites: ${d.spritesOk} OK (fail=${d.spritesFailed}, frames=${d.spriteTotalFrames}, atlases=${d.spriteTotalAtlases}, enc=[${encs}]) | ogg=${d.oggOk} OK (pages=${d.oggPagesOk}, fail=${d.oggFailed}/${d.oggPagesFailed}) | jpeg=${d.jpegCount} (ok=${d.jpegOk}, fail=${d.jpegFailed})`,
    );
    lines.push(
      `  DeepTables: objLeaves=${d.objectTableLeavesOk} OK (fail=${d.objectTableLeavesFailed}, states=${d.objectTableTotalStates}, live=${d.objectTableLiveStates}, layered=${d.objectTableLayeredStates}, steps=${d.objectTableTotalSteps}) | mapTiles=${d.mapTileLeavesOk} OK (fail=${d.mapTileLeavesFailed}) | bomberAttr=${d.bomberAttrCount ?? "-"} | mapGroup=${d.mapGroupCount ?? "-"} | itemAttr=${d.itemAttrSpritesOk}/${d.itemAttrCount ?? "-"} | fixedItems=${d.mapFixedItemsOk} OK (fail=${d.mapFixedItemsFailed}) | tileInfo=${d.tileInfoCount ?? "-"} | clientStrings=${d.clientStringCount ?? "-"} | fxLangKeys=${d.fxLangKeys ?? "-"} | textDocs=${d.textDocsOk} OK (fail=${d.textDocsFailed}) | init=${d.xmlInitNation ?? "-"} | pack0001=${d.pack0001Ok} OK (inner=${d.pack0001InnerFilesOk}: ${d.pack0001InnerSpritesOk}sp/${d.pack0001InnerObjectTablesOk}ot, live=${d.pack0001InnerLiveStates}, fail=${d.pack0001Failed + d.pack0001InnerFilesFailed}) | fonts=${d.fontsOk} OK (fail=${d.fontsFailed}) | ssd=${d.ssdOk} OK (fail=${d.ssdFailed})`,
    );
    lines.push(
      `  DeepQuirks: thumbsDb=${d.thumbsDbEntries.length}, trailingSpaces=${d.trailingSpaceEntries.length}, collisions=${d.crossPackCollisions.length}, zeroByte=${d.zeroByteEntries.length}, unknownDrops=${d.mapDropOverridesUnknown.length}`,
    );
  }
  for (const warn of report.warnings) {
    lines.push(`  [WARN] ${warn}`);
  }
  for (const err of report.errors) {
    lines.push(`  [ERROR] ${err}`);
  }
  return { output: lines.join("\n"), ok: report.ok };
}

function parsePackNameOrThrow(raw: string): KnownPackName {
  const low = raw.trim().toLowerCase();
  if (low === "fx") return "Fx";
  if (low === "charte") return "CharTE";
  if (low === "emote") return "EmoTE";
  throw new Error(`Unknown pack ${JSON.stringify(raw)} (expected Fx, CharTE, or EmoTE)`);
}

function parseQualifiedAssetSpec(spec: string): { pack: KnownPackName; entryName: string } {
  const colon = spec.indexOf(":");
  if (colon <= 0 || colon === spec.length - 1) {
    throw new Error(
      `Invalid asset specifier ${JSON.stringify(spec)} (expected <Fx|CharTE|EmoTE>:<Entry/Path[!inner]>)`,
    );
  }
  const pack = parsePackNameOrThrow(spec.slice(0, colon));
  // Preserve trailing ASCII spaces (5 official TW v34 .idx entries literally end in ' ').
  const entryName = spec.slice(colon + 1).replace(/\\/g, "/").replace(/^\/+/, "");
  if (!entryName.trim()) {
    throw new Error("Asset entry path cannot be empty");
  }
  return { pack, entryName };
}

/**
 * Offline read-only asset index browser: lists/filters entries across `Fx`, `CharTE`, `EmoTE`
 * (or inner entries inside a nested `PACK0001` archive such as `CharTE:IDDX/A06_20_0005`).
 */
export async function runListAssets(
  target?: string,
  options: {
    prefix?: string;
    assetsDir?: string;
    encryptedOnly?: boolean;
    limit?: number;
    json?: boolean;
  } = {},
): Promise<string> {
  const limit = options.limit ?? 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20_000) {
    throw new Error(`Invalid --limit: ${options.limit} (expected 1..20000)`);
  }
  const cfg = loadConfig(options.assetsDir ? { assetsDir: options.assetsDir } : {});
  const assetsDir = cfg.assetsDir;
  let packs: KnownPackName[] | undefined;
  let nestedPack0001: { pack: KnownPackName; outerEntry: string } | undefined;
  if (target && target.trim()) {
    const t = target.trim();
    if (t.includes(":")) {
      const { pack, entryName } = parseQualifiedAssetSpec(t);
      nestedPack0001 = { pack, outerEntry: entryName.replace(/!+$/, "") };
    } else {
      packs = [parsePackNameOrThrow(t)];
    }
  }
  const res = await listPackAssets(assetsDir, {
    packs,
    nestedPack0001,
    prefix: options.prefix,
    encryptedOnly: options.encryptedOnly,
    limit,
  });
  if (options.json) {
    return JSON.stringify(res, null, 2);
  }
  const header = `Assets matched: ${res.totalMatched} (showing ${res.entries.length}${res.truncated ? `, truncated to --limit ${limit}` : ""})`;
  const rows = res.entries.map(
    (e) =>
      `  ${e.pack.padEnd(6)} ${String(e.size).padStart(9)} B  ${e.encrypted ? "ENC" : "RAW"}  ${e.crcHex}  ${e.name}`,
  );
  return [header, ...rows].join("\n");
}

/**
 * Offline read-only asset exporter: extracts one entry from `Fx` / `CharTE` / `EmoTE`
 * (including nested `PACK0001` inner assets via `outer!inner`, streaming directly from `.idd.zip`),
 * decrypts & CRC-verifies it, and writes raw bytes, decoded PNG (`--png [--frame N | --sheet [--cols N]]`,
 * plus color-coded collision grid PNG for `Fx:Map/*`), or structured JSON (`--json`).
 */
export async function runExportAsset(
  spec: string | undefined,
  options: {
    outPath?: string;
    assetsDir?: string;
    png?: boolean;
    apng?: boolean;
    fps?: number;
    delayMs?: number;
    tickMs?: number;
    maxFrames?: number;
    itemAnimTicks?: number;
    maxCycleTicks?: number;
    state?: string;
    color?: number | string;
    loop?: number;
    scale?: number;
    sheet?: boolean;
    cols?: number;
    cellSize?: number;
    textured?: boolean;
    spawns?: boolean;
    items?: boolean;
    json?: boolean;
    frame?: number;
  },
): Promise<string> {
  if (!spec || !spec.trim()) {
    throw new Error(
      "Usage: export-asset <pack:path[!inner]> --out <dest> [--assets-dir dir] [--png [--frame N | --sheet [--cols N] | --cell-size N | --textured [--spawns] [--items]] [--state name] [--color 0..8|name] [--scale N] | --apng [--state name] [--color 0..8|name] [--spawns] [--items] [--max-frames N] [--tick-ms N | --fps N | --delay-ms N] [--loop N] [--scale N] | --json]",
    );
  }
  const outPath = options.outPath?.trim();
  if (!outPath) {
    throw new Error("Missing required flag: --out <dest>");
  }
  const modeCount = (options.png ? 1 : 0) + (options.apng ? 1 : 0) + (options.json ? 1 : 0);
  if (modeCount > 1) {
    throw new Error("Flags --png, --apng, and --json are mutually exclusive");
  }
  if (options.fps !== undefined && !options.apng) {
    throw new Error("Flag --fps requires --apng");
  }
  if (options.delayMs !== undefined && !options.apng) {
    throw new Error("Flag --delay-ms requires --apng");
  }
  if (options.tickMs !== undefined && !options.apng) {
    throw new Error("Flag --tick-ms requires --apng");
  }
  if (options.maxFrames !== undefined && !options.apng) {
    throw new Error("Flag --max-frames requires --apng");
  }
  if (options.itemAnimTicks !== undefined && (!options.apng || !options.items)) {
    throw new Error("Flag --item-anim-ticks requires --apng --items");
  }
  if (options.maxCycleTicks !== undefined && !options.apng) {
    throw new Error("Flag --max-cycle-ticks requires --apng");
  }
  if (options.loop !== undefined && !options.apng) {
    throw new Error("Flag --loop requires --apng");
  }
  const timingCount =
    (options.fps !== undefined ? 1 : 0) +
    (options.delayMs !== undefined ? 1 : 0) +
    (options.tickMs !== undefined ? 1 : 0);
  if (timingCount > 1) {
    throw new Error("Flags --fps, --delay-ms, and --tick-ms are mutually exclusive");
  }
  if (options.state !== undefined && !options.png && !options.apng) {
    throw new Error("Flag --state requires --png or --apng");
  }
  if (options.color !== undefined && !options.png && !options.apng) {
    throw new Error("Flag --color requires --png or --apng");
  }
  if (options.scale !== undefined && !options.png && !options.apng) {
    throw new Error("Flag --scale requires --png or --apng");
  }
  if (options.sheet && !options.png) {
    throw new Error("Flag --sheet requires --png");
  }
  if (options.cols !== undefined && !options.sheet) {
    throw new Error("Flag --cols requires --sheet");
  }
  if (options.textured && !options.png) {
    throw new Error("Flag --textured requires --png");
  }
  if (options.spawns && !options.textured && !options.apng) {
    throw new Error("Flag --spawns requires --textured or --apng");
  }
  if (options.items && !options.textured && !options.apng) {
    throw new Error("Flag --items requires --textured or --apng");
  }
  if (options.textured && (options.sheet || options.frame !== undefined || options.cellSize !== undefined)) {
    throw new Error("Flag --textured cannot be combined with --sheet, --frame, or --cell-size");
  }
  if (options.cellSize !== undefined && !options.png) {
    throw new Error("Flag --cell-size requires --png");
  }
  if (options.cellSize !== undefined && (options.sheet || options.frame !== undefined || options.scale !== undefined)) {
    throw new Error("Flag --cell-size cannot be combined with --sheet, --frame, or --scale");
  }
  if (options.sheet && options.frame !== undefined) {
    throw new Error("Flags --sheet and --frame are mutually exclusive");
  }
  if (options.frame !== undefined && !options.png) {
    throw new Error("Flag --frame requires --png");
  }
  const frameIndex = options.frame ?? 0;
  if (!Number.isInteger(frameIndex) || frameIndex < 0) {
    throw new Error(`Invalid --frame index: ${options.frame}`);
  }
  if (options.cols !== undefined && (!Number.isInteger(options.cols) || options.cols < 1 || options.cols > 256)) {
    throw new Error(`Invalid --cols value: ${options.cols} (expected 1..256)`);
  }
  if (
    options.cellSize !== undefined &&
    (!Number.isInteger(options.cellSize) || options.cellSize < 4 || options.cellSize > 64)
  ) {
    throw new Error(`Invalid --cell-size value: ${options.cellSize} (expected 4..64)`);
  }
  const scale = options.scale ?? 1;
  if (!Number.isInteger(scale) || scale < 1 || scale > 8) {
    throw new Error(`Invalid --scale value: ${options.scale} (expected 1..8)`);
  }
  if (options.fps !== undefined && (!Number.isInteger(options.fps) || options.fps < 1 || options.fps > 120)) {
    throw new Error(`Invalid --fps value: ${options.fps} (expected 1..120)`);
  }
  if (
    options.delayMs !== undefined &&
    (!Number.isInteger(options.delayMs) || options.delayMs < 1 || options.delayMs > 65535)
  ) {
    throw new Error(`Invalid --delay-ms value: ${options.delayMs} (expected 1..65535)`);
  }
  if (
    options.tickMs !== undefined &&
    (!Number.isInteger(options.tickMs) || options.tickMs < 1 || options.tickMs > 1000)
  ) {
    throw new Error(`Invalid --tick-ms value: ${options.tickMs} (expected 1..1000)`);
  }
  if (
    options.maxFrames !== undefined &&
    (!Number.isInteger(options.maxFrames) || options.maxFrames < 1 || options.maxFrames > 120)
  ) {
    throw new Error(`Invalid --max-frames value: ${options.maxFrames} (expected 1..120)`);
  }
  if (
    options.itemAnimTicks !== undefined &&
    (!Number.isInteger(options.itemAnimTicks) || options.itemAnimTicks < 1 || options.itemAnimTicks > 60)
  ) {
    throw new Error(`Invalid --item-anim-ticks value: ${options.itemAnimTicks} (expected 1..60)`);
  }
  if (
    options.maxCycleTicks !== undefined &&
    (!Number.isInteger(options.maxCycleTicks) || options.maxCycleTicks < 1 || options.maxCycleTicks > 65535)
  ) {
    throw new Error(`Invalid --max-cycle-ticks value: ${options.maxCycleTicks} (expected 1..65535)`);
  }
  const loopCount = options.loop ?? 0;
  if (!Number.isInteger(loopCount) || loopCount < 0 || loopCount > 65535) {
    throw new Error(`Invalid --loop value: ${options.loop} (expected 0..65535)`);
  }

  // Strip leading whitespace only so official entries with trailing spaces resolve cleanly.
  const { pack, entryName } = parseQualifiedAssetSpec(spec.replace(/^\s+/, ""));
  const cfg = loadConfig(options.assetsDir ? { assetsDir: options.assetsDir } : {});
  const assetsDir = cfg.assetsDir;
  if (!assetsDir.trim()) {
    throw new Error("assetsDir is empty (pass --assets-dir <dir> or set BNB_ASSETS_DIR)");
  }

  // Virtual nested ObjectTable leaf export: `<pack>:ObjectTable/<name>!<leafName>`
  const bangIdx = entryName.indexOf("!");
  if (bangIdx > 0) {
    const outerPart = entryName.slice(0, bangIdx).replace(/\\/g, "/").replace(/^\/+/, "");
    const innerLeaf = entryName.slice(bangIdx + 1);
    if (outerPart.toLowerCase().startsWith("objecttable/") || (innerLeaf.toLowerCase().startsWith("objecttable/") && (options.png || options.apng))) {
      if (options.textured || options.cellSize !== undefined) {
        throw new Error("Flags --cell-size and --textured are only valid for Fx:Map/* --png exports");
      }
      if (options.spawns || options.items || options.maxFrames !== undefined) {
        throw new Error("Flags --spawns, --items, and --max-frames are only valid for Fx:Map/* exports");
      }
      const isNestedPackOt = !outerPart.toLowerCase().startsWith("objecttable/");
      const parentDir = dirname(outPath);
      if (parentDir && parentDir !== ".") mkdirSync(parentDir, { recursive: true });
      if (options.json) {
        const { objectTableEntry, leaf } = await resolveObjectTableLeafFromAssets(
          assetsDir,
          pack,
          innerLeaf,
          outerPart,
        );
        const jsonText = JSON.stringify(
          { pack, objectTableEntry, tickMsDefault: BNB_ANIM_TICK_MS, leaf },
          null,
          2,
        );
        writeFileSync(outPath, jsonText, "utf8");
        return `Exported ObjectTable Leaf JSON: ${pack}:${objectTableEntry}!${leaf.name} (${leaf.states.length} states) -> ${outPath} (${Buffer.byteLength(jsonText, "utf8")} bytes)`;
      }
      if (!options.apng && !options.png) {
        throw new Error(
          `ObjectTable leaf ${pack}:${outerPart}!${innerLeaf} requires --apng, --png, or --json`,
        );
      }
      const anim = isNestedPackOt
        ? await resolvePack0001ObjectTableAnimation(assetsDir, pack, outerPart, innerLeaf, {
            state: options.state,
            color: options.color,
            tickMs: options.tickMs ?? BNB_ANIM_TICK_MS,
          })
        : await resolveObjectTableAnimation(assetsDir, pack, innerLeaf, {
            objectTableEntry: outerPart,
            state: options.state,
            color: options.color,
            tickMs: options.tickMs ?? BNB_ANIM_TICK_MS,
          });
      const colorTag =
        anim.layerMode === "layered" || anim.layerMode === "adjust-only"
          ? `, color=${anim.colorIndex}:${anim.colorName}`
          : "";
      const outW = anim.width * scale;
      const outH = anim.height * scale;
      if (options.apng) {
        const effectiveLoop = options.loop ?? anim.defaultLoopCount;
        const apngFrames = anim.steps.map((st) => ({
          rgba:
            scale > 1
              ? scaleRgbaNearest({ width: anim.width, height: anim.height, rgba: st.rgba }, scale).rgba
              : st.rgba,
          delayNum: options.fps !== undefined ? 1 : (options.delayMs ?? st.delayMs),
          delayDen: options.fps !== undefined ? options.fps : 1000,
        }));
        const apngBytes = encodeRgbaFramesToApng(outW, outH, apngFrames, {
          delayMs: options.delayMs ?? BNB_ANIM_TICK_MS,
          loopCount: effectiveLoop,
        });
        writeFileSync(outPath, apngBytes);
        const timingLabel =
          options.fps !== undefined
            ? `${options.fps}fps`
            : options.delayMs !== undefined
              ? `${options.delayMs}ms/step`
              : `${anim.tickMs}ms/tick`;
        return `Exported ObjectTable APNG: ${pack}:${anim.objectTableEntry}!${anim.leafName} [${anim.stateName}] -> ${anim.spritePack}:${anim.spritePath} (${anim.steps.length} steps, ${outW}x${outH}px, anchor=${anim.anchorX * scale},${anim.anchorY * scale}${colorTag}, ${timingLabel}, loop=${effectiveLoop}) -> ${outPath} (${apngBytes.length} bytes)`;
      }
      if (options.sheet) {
        const sheet = composeAlignedFramesToSheet(
          anim.width,
          anim.height,
          anim.steps.map((s) => s.rgba),
          options.cols,
        );
        const scaled =
          scale > 1
            ? scaleRgbaNearest({ width: sheet.width, height: sheet.height, rgba: sheet.rgba }, scale)
            : sheet;
        const pngBytes = encodeRgbaToPng(scaled.width, scaled.height, scaled.rgba);
        writeFileSync(outPath, pngBytes);
        return `Exported ObjectTable Sheet PNG: ${pack}:${anim.objectTableEntry}!${anim.leafName} [${anim.stateName}] (${anim.steps.length} steps in ${sheet.cols}x${sheet.rows} grid, ${scaled.width}x${scaled.height}px${colorTag}) -> ${outPath} (${pngBytes.length} bytes)`;
      }
      const step = anim.steps[frameIndex];
      if (!step) {
        throw new Error(
          `Step index #${frameIndex} out of range for ${anim.leafName} [${anim.stateName}] (0..${anim.steps.length - 1})`,
        );
      }
      const outImg =
        scale > 1
          ? scaleRgbaNearest({ width: anim.width, height: anim.height, rgba: step.rgba }, scale)
          : { width: anim.width, height: anim.height, rgba: step.rgba };
      const pngBytes = encodeRgbaToPng(outImg.width, outImg.height, outImg.rgba);
      writeFileSync(outPath, pngBytes);
      return `Exported ObjectTable Frame PNG: ${pack}:${anim.objectTableEntry}!${anim.leafName} [${anim.stateName}] step ${frameIndex}/${anim.steps.length} (frame=${step.frameIndex}, ${step.delayTicks}t, ${outImg.width}x${outImg.height}px${colorTag}) -> ${outPath} (${pngBytes.length} bytes)`;
    }
  }

  const isFxMapSpec =
    pack === "Fx" &&
    entryName.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase().startsWith("map/") &&
    !entryName.includes("!");
  if (options.state !== undefined || options.color !== undefined) {
    throw new Error("Flags --state, --color, and --tick-ms are only valid for <pack>:ObjectTable/...!<leaf> exports");
  }
  if (options.tickMs !== undefined && !isFxMapSpec) {
    throw new Error("Flags --state, --color, and --tick-ms are only valid for <pack>:ObjectTable/...!<leaf> (or Fx:Map/* --apng) exports");
  }
  if (
    (options.maxFrames !== undefined ||
      options.maxCycleTicks !== undefined ||
      options.itemAnimTicks !== undefined ||
      ((options.spawns || options.items) && options.apng)) &&
    !isFxMapSpec
  ) {
    throw new Error(
      "Flags --spawns, --items, --max-frames, --item-anim-ticks, and --max-cycle-ticks are only valid for Fx:Map/* exports",
    );
  }

  const asset = await readQualifiedPackAsset(assetsDir, pack, entryName);
  if (!asset.crcOk) {
    throw new Error(
      `CRC-32 mismatch for ${pack}:${asset.entryName} (expected 0x${asset.expectedCrc.toString(16)}, got 0x${asset.actualCrc.toString(16)})`,
    );
  }

  const parent = dirname(outPath);
  if (parent && parent !== ".") {
    mkdirSync(parent, { recursive: true });
  }

  const low = asset.entryName.toLowerCase();
  if (options.png) {
    // Render color-coded tile collision/spawn/path/NPC grid PNG (or full 2.5D --textured sprite render) for Fx:Map/*
    if (pack === "Fx" && low.startsWith("map/") && !low.includes("!")) {
      if (options.sheet || options.frame !== undefined) {
        throw new Error("Flags --sheet and --frame are only valid for Sprite v2 assets, not Map/*");
      }
      if (options.textured) {
        const tex = await renderMapTexturedFromAssets(assetsDir, asset.entryName, {
          drawSpawns: options.spawns,
          drawItems: options.items,
        });
        const outImg = scale > 1 ? scaleRgbaNearest({ width: tex.width, height: tex.height, rgba: tex.rgba }, scale) : tex;
        const pngBytes = encodeRgbaToPng(outImg.width, outImg.height, outImg.rgba);
        writeFileSync(outPath, pngBytes);
        const itemLabel = options.items ? `, items=${tex.fixedItemsDrawn}` : "";
        return `Exported Textured Map PNG: ${pack}:${asset.entryName} (${tex.tileWidth}x${tex.tileHeight} tiles -> ${outImg.width}x${outImg.height}px, pad=${tex.padTop}/${tex.padRight}/${tex.padBottom}/${tex.padLeft}, sprites=${tex.spritesLoaded}${itemLabel}, missing=${tex.missingSprites.length}) -> ${outPath} (${pngBytes.length} bytes)`;
      }
      const fxIdx = parsePackIndex(new Uint8Array(readFileCappedSync(join(assetsDir, "Fx.idx"), MAX_PACK_INDEX_BYTES, "Fx.idx")), PACK_KEY_FX);
      const otEntry = fxIdx.byLowerName.get("objecttable/objecttable");
      const tiEntry = fxIdx.byLowerName.get("tileinfo/tileinfolist");
      if (!otEntry || !tiEntry) {
        throw new Error("Fx.idx missing ObjectTable/ObjectTable or TileInfo/TileInfoList needed to render map grid");
      }
      const [otRaw, tiRaw] = await readPackEntriesRaw(assetsDir, "Fx", [otEntry, tiEntry]);
      if (!otRaw || !tiRaw) {
        throw new Error("Failed to read ObjectTable/ObjectTable or TileInfo/TileInfoList from Fx pack");
      }
      const otNames = parseObjectTableIndex(decryptPackEntry(otRaw, otEntry.key)).entries.map((e) => e.name);
      const tiList = parseTileInfoList(decryptPackEntry(tiRaw, tiEntry.key));
      const tiMap = new Map(tiList.map((t) => [t.name.toLowerCase(), t]));
      const parsedMap = parseMapBinary(asset.data, otNames);
      const grid = buildMapDestructibleGrid(asset.entryName, parsedMap, otNames, tiMap);
      const cellSize = options.cellSize ?? 16;
      const rendered = renderMapCollisionGridToRgba(parsedMap, grid, cellSize);
      const outImg =
        scale > 1
          ? scaleRgbaNearest({ width: rendered.width, height: rendered.height, rgba: rendered.rgba }, scale)
          : rendered;
      const pngBytes = encodeRgbaToPng(outImg.width, outImg.height, outImg.rgba);
      writeFileSync(outPath, pngBytes);
      const staticLabel =
        grid.staticCellCount !== undefined && grid.staticCellCount !== grid.staticCount
          ? `${grid.staticCount} (${grid.staticCellCount} cells)`
          : String(grid.staticCount);
      return `Exported Map Grid PNG: ${pack}:${asset.entryName} (${grid.width}x${grid.height} tiles -> ${outImg.width}x${outImg.height}px, fixed=${grid.fixedBoxCount}, movable=${grid.movableBoxCount}, static=${staticLabel}, bush=${grid.passableCount}) -> ${outPath} (${pngBytes.length} bytes)`;
    }

    if (options.cellSize !== undefined || options.textured) {
      throw new Error("Flags --cell-size and --textured are only valid for Fx:Map/* --png exports");
    }

    const spriteRaw = asset.entryName.includes("_mm") ? decompressMinimap(asset.data) : asset.data;
    const sprite = parseSpriteV2(spriteRaw);
    if (options.sheet) {
      const sheet = decodeSpriteV2Sheet(spriteRaw, sprite, { cols: options.cols });
      const outImg =
        scale > 1
          ? scaleRgbaNearest({ width: sheet.width, height: sheet.height, rgba: sheet.rgba }, scale)
          : sheet;
      const pngBytes = encodeRgbaToPng(outImg.width, outImg.height, outImg.rgba);
      writeFileSync(outPath, pngBytes);
      return `Exported Sprite Sheet PNG: ${pack}:${asset.entryName} (${sheet.frameCount} frames in ${sheet.cols}x${sheet.rows} grid, cell=${sheet.cellWidth}x${sheet.cellHeight}, ${outImg.width}x${outImg.height}px) -> ${outPath} (${pngBytes.length} bytes)`;
    }
    const decoded = decodeSpriteV2Frame(spriteRaw, sprite, frameIndex);
    if (decoded.width === 0 || decoded.height === 0) {
      throw new Error(
        `Frame #${frameIndex} of ${pack}:${asset.entryName} is empty (0x0); cannot encode PNG`,
      );
    }
    const outImg =
      scale > 1
        ? scaleRgbaNearest({ width: decoded.width, height: decoded.height, rgba: decoded.rgba }, scale)
        : decoded;
    const pngBytes = encodeRgbaToPng(outImg.width, outImg.height, outImg.rgba);
    writeFileSync(outPath, pngBytes);
    const atlas = sprite.atlases[decoded.frame.atlasIndex]!;
    return `Exported PNG: ${pack}:${asset.entryName} frame ${frameIndex}/${sprite.frameCount} (${outImg.width}x${outImg.height}, ${atlas.encoding}) -> ${outPath} (${pngBytes.length} bytes)`;
  }

  if (options.apng) {
    if (pack === "Fx" && low.startsWith("map/") && !low.includes("!")) {
      const animMap = await renderMapAnimatedFromAssets(assetsDir, asset.entryName, {
        drawSpawns: options.spawns,
        drawItems: options.items,
        tickMs: options.tickMs ?? BNB_ANIM_TICK_MS,
        maxFrames: options.maxFrames,
        itemAnimTicks: options.itemAnimTicks,
        maxCycleTicks: options.maxCycleTicks,
      });
      const outW = animMap.width * scale;
      const outH = animMap.height * scale;
      const apngFrames = animMap.frames.map((fr) => ({
        rgba:
          scale > 1
            ? scaleRgbaNearest({ width: animMap.width, height: animMap.height, rgba: fr.rgba }, scale).rgba
            : fr.rgba,
        delayNum: options.fps !== undefined ? 1 : (options.delayMs ?? fr.delayMs),
        delayDen: options.fps !== undefined ? options.fps : 1000,
      }));
      const apngBytes = encodeRgbaFramesToApng(outW, outH, apngFrames, {
        delayMs: options.delayMs ?? BNB_ANIM_TICK_MS,
        loopCount,
      });
      writeFileSync(outPath, apngBytes);
      const timingLabel =
        options.fps !== undefined
          ? `${options.fps}fps`
          : options.delayMs !== undefined
            ? `${options.delayMs}ms/frame`
            : `${animMap.tickMs}ms/tick`;
      const itemLabel = options.items
        ? `, items=${animMap.fixedItemsDrawn}(anim=${animMap.animatedItemCount})`
        : "";
      return `Exported Animated Map APNG: ${pack}:${asset.entryName} (${animMap.tileWidth}x${animMap.tileHeight} tiles -> ${outW}x${outH}px, ${animMap.frames.length} frames${animMap.truncated ? " [truncated]" : ""}, animatedTiles=${animMap.animatedTileCount}${itemLabel}, cycle=${animMap.cycleTicks}t, ${timingLabel}, loop=${loopCount}) -> ${outPath} (${apngBytes.length} bytes)`;
    }
    const spriteRaw = asset.entryName.includes("_mm") ? decompressMinimap(asset.data) : asset.data;
    const sprite = parseSpriteV2(spriteRaw);
    const aligned = decodeSpriteV2AlignedFrames(spriteRaw, sprite);
    const delayMs = options.delayMs ?? (options.fps !== undefined ? Math.max(1, Math.round(1000 / options.fps)) : 100);
    const outW = aligned.width * scale;
    const outH = aligned.height * scale;
    const apngFrames = aligned.frames.map((rgba) => ({
      rgba: scale > 1 ? scaleRgbaNearest({ width: aligned.width, height: aligned.height, rgba }, scale).rgba : rgba,
      delayNum: options.fps !== undefined ? 1 : delayMs,
      delayDen: options.fps !== undefined ? options.fps : 1000,
    }));
    const apngBytes = encodeRgbaFramesToApng(outW, outH, apngFrames, {
      delayMs,
      loopCount,
    });
    writeFileSync(outPath, apngBytes);
    const timingLabel = options.fps !== undefined ? `${options.fps}fps` : `${delayMs}ms/frame`;
    return `Exported APNG: ${pack}:${asset.entryName} (${aligned.frameCount} frames, ${outW}x${outH}px, anchor=${aligned.anchorX * scale},${aligned.anchorY * scale}, ${timingLabel}, loop=${loopCount}) -> ${outPath} (${apngBytes.length} bytes)`;
  }

  if (options.json) {
    let payload: unknown;
    if (low.startsWith("map/")) {
      let otNames: string[] | undefined;
      try {
        const ot = await readQualifiedPackAsset(assetsDir, "Fx", "ObjectTable/ObjectTable");
        if (ot.crcOk) otNames = parseObjectTableIndex(ot.data).entries.map((e) => e.name);
      } catch {
        // Optional name resolution
      }
      const mb = parseMapBinary(asset.data, otNames);
      payload = {
        pack,
        entryName: asset.entryName,
        header: mb.header,
        mode: mb.mode,
        extraRects: mb.extraRects,
        groundIdx: Array.from(mb.groundIdx),
        blockIdx: Array.from(mb.blockIdx),
        uniqueGroundNames: mb.uniqueGroundNames,
        uniqueBlockNames: mb.uniqueBlockNames,
        dropOverrides: mb.dropOverrides,
        dropRatePct: mb.dropRatePct,
        fixedItems: mb.fixedItems,
        paths: mb.paths,
        npcs: mb.npcs,
        scriptByteLength: mb.scriptByteLength,
        scriptSummary: summarizeMapScript(mb.scriptText),
        scriptText: mb.scriptText,
      };
    } else if (low === "attr/bomberattr") {
      payload = parseBomberAttr(asset.data);
    } else if (low === "attr/itemattr") {
      payload = parseItemAttr(asset.data);
    } else if (low === "attr/mapgroup") {
      payload = parseMapGroup(asset.data);
    } else if (low.startsWith("objecttable/")) {
      const index = parseObjectTableIndex(asset.data);
      const all = parseAllObjectTableLeaves(asset.data, index);
      payload = {
        pack,
        entryName: asset.entryName,
        entryCount: index.entryCount,
        directoryCount: index.directoryCount,
        leafCount: index.leafCount,
        totalStates: all.totalStates,
        totalSteps: all.totalSteps,
        exactContiguous: all.exactContiguous,
        leaves: all.leaves,
      };
    } else if (low === "tileinfo/tileinfolist") {
      payload = parseTileInfoList(asset.data);
    } else if (low === "clientdata/clientstring") {
      payload = parseClientStringXml(asset.data);
    } else if (low === "xml/init") {
      payload = parseXmlInit(asset.data);
    } else if (low === "etc/fxlang") {
      payload = parseFxLangIstf(asset.data);
    } else if (low === "stagecredit/credit" || low === "help/help") {
      payload = { pack, entryName: asset.entryName, encoding: "cp949", text: decodeCreditText(asset.data) };
    } else if (low === "noticeimg/contract") {
      payload = { pack, entryName: asset.entryName, encoding: "cp950", text: decodeCp950(asset.data) };
    } else if (
      asset.data.length >= 8 &&
      asset.data[0] === 0x50 &&
      asset.data[1] === 0x41 &&
      asset.data[2] === 0x43 &&
      asset.data[3] === 0x4b &&
      asset.data[4] === 0x30 &&
      asset.data[5] === 0x30 &&
      asset.data[6] === 0x30 &&
      asset.data[7] === 0x31
    ) {
      const inner = parsePack0001(asset.data, pack === "Fx" ? PACK_KEY_FX : PACK_KEY_TE);
      payload = {
        pack,
        entryName: asset.entryName,
        magic: inner.magic,
        idxCompressedSize: inner.idxCompressedSize,
        idxUncompressedSize: inner.idxUncompressedSize,
        iddCompressedSize: inner.iddCompressedSize,
        iddUncompressedSize: inner.iddUncompressedSize,
        version: inner.index.version,
        entries: inner.index.entries,
      };
    } else {
      const ogg = parseOggVorbisHeader(asset.data);
      if (ogg) {
        payload = { pack, entryName: asset.entryName, format: "ogg-vorbis", size: asset.size, ...ogg };
      } else {
        const spriteRaw = asset.entryName.includes("_mm") ? decompressMinimap(asset.data) : asset.data;
        if (looksLikeSpriteV2(spriteRaw)) {
          payload = {
            pack,
            entryName: asset.entryName,
            format: asset.entryName.includes("_mm") ? "minimap-zlib-sprite-v2" : "sprite-v2",
            rawSize: asset.size,
            uncompressedSize: spriteRaw.length,
            ...parseSpriteV2(spriteRaw),
          };
        } else {
          payload = {
            pack,
            entryName: asset.entryName,
            format: "binary",
            size: asset.size,
            encrypted: asset.key !== 0,
            crcOk: asset.crcOk,
            magicHex: Array.from(asset.data.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join(""),
          };
        }
      }
    }
    const text = `${JSON.stringify(payload, null, 2)}\n`;
    writeFileSync(outPath, text, "utf8");
    return `Exported JSON: ${pack}:${asset.entryName} -> ${outPath} (${Buffer.byteLength(text, "utf8")} bytes)`;
  }

  writeFileSync(outPath, asset.data);
  return `Exported raw: ${pack}:${asset.entryName} (${asset.key !== 0 ? "decrypted, " : ""}CRC OK) -> ${outPath} (${asset.data.length} bytes)`;
}

/**
 * Offline read-only TW v34 bitmap font renderer: renders text to an RGBA8888 PNG using
 * `CxUni*.fft` (two-plane 12x12 fill + 14x14 outline) or legacy chunked `CxDefault.fft`
 * (4 Unicode range blocks: ASCII 6x12 + Hangul 12x12). Never opens SQLite.
 */
export function runRenderFont(
  fontSpec: string | undefined,
  text: string | undefined,
  options: {
    outPath?: string;
    assetsDir?: string;
    scale?: number;
    fg?: string;
    outline?: string;
    bg?: string;
    padding?: number;
  },
): string {
  if (!fontSpec || !fontSpec.trim() || text === undefined) {
    throw new Error(
      "Usage: render-font <font> <text> --out <dest.png> [--assets-dir dir] [--scale N] [--fg #hex] [--outline #hex|none] [--bg #hex] [--padding N]",
    );
  }
  if (text.length === 0 || text.length > 512) {
    throw new Error(`Invalid text length: ${text.length} (expected 1..512 characters)`);
  }
  const outPath = options.outPath?.trim();
  if (!outPath) {
    throw new Error("Missing required flag: --out <dest.png>");
  }
  const scale = options.scale ?? 1;
  if (!Number.isInteger(scale) || scale < 1 || scale > 16) {
    throw new Error(`Invalid --scale value: ${options.scale} (expected integer 1..16)`);
  }
  const padding = options.padding ?? 4;
  if (!Number.isInteger(padding) || padding < 0 || padding > 64) {
    throw new Error(`Invalid --padding value: ${options.padding} (expected integer 0..64)`);
  }
  const fg = options.fg !== undefined ? parseHexRgba(options.fg) : ([255, 255, 255, 255] as const);
  const outline =
    options.outline === undefined
      ? ([0, 0, 0, 255] as const)
      : options.outline.trim().toLowerCase() === "none"
        ? null
        : parseHexRgba(options.outline);
  const bg = options.bg !== undefined ? parseHexRgba(options.bg) : ([0, 0, 0, 0] as const);

  const trimmedFont = fontSpec.trim();
  const cfg = loadConfig(options.assetsDir ? { assetsDir: options.assetsDir } : {});
  const candidates: string[] = [];
  if (trimmedFont.includes("/") || trimmedFont.includes("\\")) {
    candidates.push(trimmedFont);
  } else {
    const withExt = trimmedFont.toLowerCase().endsWith(".fft") ? trimmedFont : `${trimmedFont}.fft`;
    if (cfg.assetsDir.trim()) {
      candidates.push(join(cfg.assetsDir, withExt));
    }
    candidates.push(withExt);
  }
  const resolved = candidates.find((p) => existsSync(p));
  if (!resolved) {
    throw new Error(`Font file not found for ${JSON.stringify(fontSpec)} (tried: ${candidates.join(", ")})`);
  }

  const fftRaw = new Uint8Array(readFileCappedSync(resolved, MAX_FONT_FILE_BYTES, fontSpec));
  const hdr = parseFontFftHeader(fftRaw);
  const baseImg = renderFftTextToRgba(fftRaw, text, { fg, outline, bg, padding });
  const scaled = scaleRgbaNearest(baseImg, scale);
  const parent = dirname(outPath);
  if (parent && parent !== ".") {
    mkdirSync(parent, { recursive: true });
  }
  const pngBytes = encodeRgbaToPng(scaled.width, scaled.height, scaled.rgba);
  writeFileSync(outPath, pngBytes);
  return `Rendered Font PNG: ${resolved} (${hdr.kind}, ${hdr.glyphCount} glyphs, ${text.length} chars, ${baseImg.width}x${baseImg.height}px${scale > 1 ? ` @${scale}x -> ${scaled.width}x${scaled.height}px` : ""}) -> ${outPath} (${pngBytes.length} bytes)`;
}

interface AdminCommandOptions {
  /** Optional permanent-consumable stacking set (built from `economy.stackConsumables` + merged shop catalog). */
  stackableItemIds?: ReadonlySet<number>;
  /** Optional recipient memo inbox cap (defaults to `MAX_MEMOS_PER_CHAR` = 100; CLI forwards `economy.maxMemosPerChar`). */
  maxMemosPerChar?: number;
}

/**
 * Export verified `Fx:Map/*` definitions (up to all 570 maps in TW v34 `Fx.idx`) into a JSON file
 * usable directly as `BNB_CONFIG_FILE` (`--wrap-config`) or as an `extraMaps` array without opening SQLite.
 */
export async function runExportMapCatalog(options: {
  outPath?: string;
  assetsDir?: string;
  excludeDefaults?: boolean;
  wrapConfig?: boolean;
  startId?: number;
  json?: boolean;
}): Promise<string> {
  const outPath = options.outPath?.trim();
  if (!outPath) {
    throw new Error(
      "Usage: export-map-catalog --out <dest.json> [--assets-dir dir] [--exclude-defaults] [--wrap-config] [--start-id N] [--json]",
    );
  }
  if (
    options.startId !== undefined &&
    (!Number.isInteger(options.startId) || options.startId < 1 || options.startId > 65000)
  ) {
    throw new Error(`Invalid --start-id value: ${options.startId} (expected 1..65000)`);
  }
  const cfg = loadConfig(options.assetsDir ? { assetsDir: options.assetsDir } : {});
  const assetsDir = cfg.assetsDir;
  if (!assetsDir.trim()) {
    throw new Error("assetsDir is empty (pass --assets-dir <dir> or set BNB_ASSETS_DIR)");
  }
  const res = await buildFullMapCatalogFromAssets(assetsDir, {
    defaultMaps: DEFAULT_MAPS.map((m) => ({
      ...m,
      fxMapIdx: m.fxMapIdx ?? 0,
    })),
    excludeDefaults: options.excludeDefaults,
    startId: options.startId,
  });
  const payload = options.wrapConfig ? { extraMaps: res.maps } : res.maps;
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, serialized, "utf8");
  if (options.json) {
    return JSON.stringify(
      {
        outPath,
        totalFxMaps: res.totalFxMaps,
        exportedCount: res.exportedCount,
        defaultMatches: res.defaultMatches,
        excludeDefaults: Boolean(options.excludeDefaults),
        wrapConfig: Boolean(options.wrapConfig),
        bytes: Buffer.byteLength(serialized, "utf8"),
      },
      null,
      2,
    );
  }
  return `Exported Map Catalog: ${res.exportedCount}/${res.totalFxMaps} maps (defaultMatches=${res.defaultMatches}, excludeDefaults=${Boolean(options.excludeDefaults)}, wrapConfig=${Boolean(options.wrapConfig)}) -> ${outPath} (${Buffer.byteLength(serialized, "utf8")} bytes)`;
}

export async function runAdminCommand(
  db: GameDatabase,
  argv: string[],
  opts?: AdminCommandOptions,
): Promise<string> {
  const stackableItemIds = opts?.stackableItemIds;
  const rawMemoLimit = opts?.maxMemosPerChar;
  const maxMemosPerChar =
    rawMemoLimit !== undefined && Number.isFinite(rawMemoLimit)
      ? Math.max(1, Math.min(10_000, Math.trunc(rawMemoLimit)))
      : MAX_MEMOS_PER_CHAR;
  const { positional, flags } = parseFlags(argv);
  const cmd = positional[0];
  if (!cmd || cmd === "help" || flags.has("help")) {
    return HELP_TEXT;
  }
  assertCommandFlags(cmd, flags);
  assertCommandMaxPositional(cmd, positional);
  if (cmd === "check-config") {
    return runCheckConfig(positional[1]);
  }
  if (cmd === "inspect-assets") {
    const res = await runInspectAssets(positional[1], {
      json: flags.has("json"),
      configPath: flags.get("config"),
      verifyMaps: flags.has("maps"),
      verifyAllMaps: flags.has("all-maps"),
      deep: flags.has("deep"),
    });
    if (!res.ok) {
      throw new Error(res.output);
    }
    return res.output;
  }
  if (cmd === "list-assets") {
    const limitRaw = flags.get("limit");
    return runListAssets(positional[1], {
      prefix: flags.get("prefix"),
      assetsDir: flags.get("assets-dir"),
      encryptedOnly: flags.has("encrypted"),
      limit: limitRaw !== undefined ? requireInt(limitRaw, "--limit") : undefined,
      json: flags.has("json"),
    });
  }
  if (cmd === "export-asset") {
    const frameRaw = flags.get("frame");
    const colsRaw = flags.get("cols");
    const cellSizeRaw = flags.get("cell-size");
    const fpsRaw = flags.get("fps");
    const delayRaw = flags.get("delay-ms");
    const tickRaw = flags.get("tick-ms");
    const maxFramesRaw = flags.get("max-frames");
    const itemAnimTicksRaw = flags.get("item-anim-ticks");
    const maxCycleTicksRaw = flags.get("max-cycle-ticks");
    const loopRaw = flags.get("loop");
    const scaleRaw = flags.get("scale");
    return runExportAsset(positional[1], {
      outPath: flags.get("out"),
      assetsDir: flags.get("assets-dir"),
      png: flags.has("png"),
      apng: flags.has("apng"),
      fps: fpsRaw !== undefined ? requireInt(fpsRaw, "--fps") : undefined,
      delayMs: delayRaw !== undefined ? requireInt(delayRaw, "--delay-ms") : undefined,
      tickMs: tickRaw !== undefined ? requireInt(tickRaw, "--tick-ms") : undefined,
      maxFrames: maxFramesRaw !== undefined ? requireInt(maxFramesRaw, "--max-frames") : undefined,
      itemAnimTicks: itemAnimTicksRaw !== undefined ? requireInt(itemAnimTicksRaw, "--item-anim-ticks") : undefined,
      maxCycleTicks: maxCycleTicksRaw !== undefined ? requireInt(maxCycleTicksRaw, "--max-cycle-ticks") : undefined,
      state: flags.get("state"),
      color: flags.get("color"),
      loop: loopRaw !== undefined ? requireInt(loopRaw, "--loop") : undefined,
      scale: scaleRaw !== undefined ? requireInt(scaleRaw, "--scale") : undefined,
      sheet: flags.has("sheet"),
      cols: colsRaw !== undefined ? requireInt(colsRaw, "--cols") : undefined,
      cellSize: cellSizeRaw !== undefined ? requireInt(cellSizeRaw, "--cell-size") : undefined,
      textured: flags.has("textured"),
      spawns: flags.has("spawns"),
      items: flags.has("items"),
      json: flags.has("json"),
      frame: frameRaw !== undefined ? requireInt(frameRaw, "--frame") : undefined,
    });
  }
  if (cmd === "export-map-catalog") {
    const startIdRaw = flags.get("start-id");
    return runExportMapCatalog({
      outPath: flags.get("out"),
      assetsDir: flags.get("assets-dir"),
      excludeDefaults: flags.has("exclude-defaults"),
      wrapConfig: flags.has("wrap-config"),
      startId: startIdRaw !== undefined ? requireInt(startIdRaw, "--start-id") : undefined,
      json: flags.has("json"),
    });
  }
  if (cmd === "render-font") {
    const scaleRaw = flags.get("scale");
    const padRaw = flags.get("padding");
    return runRenderFont(positional[1], positional[2], {
      outPath: flags.get("out"),
      assetsDir: flags.get("assets-dir"),
      scale: scaleRaw !== undefined ? requireInt(scaleRaw, "--scale") : undefined,
      fg: flags.get("fg"),
      outline: flags.get("outline"),
      bg: flags.get("bg"),
      padding: padRaw !== undefined ? requireInt(padRaw, "--padding") : undefined,
    });
  }

  switch (cmd) {
    case "stats": {
      const count = (table: string): number => {
        // Defense in depth: COUNT over interpolated identifiers restricted to simple SQL identifiers
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) {
          throw new RangeError(`stats: unsafe table identifier: ${JSON.stringify(table)}`);
        }
        return (db.db.query(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
      };
      const lines = [
        `schema_version  : ${db.getSchemaVersion()}`,
        `accounts        : ${count("accounts")}`,
        `characters      : ${count("characters")}`,
        `inventory       : ${count("inventory")}`,
        `guilds          : ${count("guilds")}`,
        `couples         : ${count("couples")}`,
        `memos           : ${count("memos")}`,
        `gifts           : ${count("gifts")}`,
        `market_listings : ${count("market_listings")}`,
        `coupons         : ${count("coupons")}`,
        `reports         : ${count("reports")}`,
      ];
      return lines.join("\n");
    }

    case "list-users": {
      const limit = Math.max(1, Math.min(1000, optionalInt(flags, "limit", 50)));
      const rows = db.db
        .query(
          `SELECT a.username, a.cash_balance, a.ban_until,
                  c.nickname, c.level, c.lucci, c.wins, c.losses, c.draws, c.guild_id
           FROM characters c
           JOIN accounts a ON a.id = c.account_id
           ORDER BY c.id ASC
           LIMIT ?`,
        )
        .all(limit) as Array<{
        username: string;
        cash_balance: number;
        ban_until: number | null;
        nickname: string;
        level: number;
        lucci: number;
        wins: number;
        losses: number;
        draws: number;
        guild_id: number;
      }>;
      if (rows.length === 0) return "(no characters)";
      const out = ["USERNAME | NICKNAME | LV | LUCCI | CASH | W/L/D | GUILD | STATUS"];
      const now = Date.now();
      const getGuildNameCached = db.createGuildNameLookup();
      for (const r of rows) {
        const banned = r.ban_until !== null && r.ban_until > now ? "BANNED" : "OK";
        const gName = r.guild_id > 0 ? getGuildNameCached(r.guild_id) || `#${r.guild_id}` : "-";
        out.push(
          `${r.username} | ${r.nickname} | ${r.level} | ${r.lucci} | ${r.cash_balance} | ${r.wins}/${r.losses}/${r.draws} | ${gName} | ${banned}`,
        );
      }
      return out.join("\n");
    }

    case "inspect": {
      const nick = positional[1];
      if (!nick) throw new Error("Usage: inspect <nickname>");
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const acc = db.getAccountById(ch.account_id);
      if (!acc) throw new Error(`Account #${ch.account_id} not found for ${ch.nickname}`);
      const inv = db.getInventory(ch.id);
      const couple = db.getCouple(ch.id);
      const guild = ch.guild_id > 0 ? db.getGuildById(ch.guild_id) : null;
      const banned = acc.ban_until !== null && acc.ban_until > Date.now();
      const lines = [
        `Character : ${ch.nickname} (id=${ch.id}, account=${acc.username}#${acc.id})`,
        `Status    : ${banned ? `BANNED until ${formatIsoSafe(acc.ban_until!)}` : "ACTIVE"}${acc.is_gm === 1 ? " [GM]" : ""} (flag=${ch.status_flag})`,
        `Level/EXP : Lv.${ch.level} (EXP ${ch.exp})`,
        `Title     : ${ch.custom_title ? `${ch.custom_title} (style=${ch.title_style})` : "none"}`,
        `Currency  : Lucci=${ch.lucci}, Cash=${acc.cash_balance}`,
        `Record    : ${ch.wins}W / ${ch.losses}L / ${ch.draws}D (kills=${ch.kills}, points=${ch.points})`,
        `Guild     : ${guild ? `${guild.name} (#${guild.id}, grade=${ch.guild_grade})` : "none"}`,
        `Couple    : ${couple ? `${couple.partner_name} (ringLv=${couple.ring_level}, points=${couple.points})` : "none"}`,
        `Emblems   : ${ch.emblem_a}, ${ch.emblem_b}, ${ch.emblem_c}`,
        `Inventory : ${inv.length} item(s)`,
      ];
      for (const it of inv.slice(0, 20)) {
        const exp = it.expire_ms > 0 ? formatIsoSafe(it.expire_ms).slice(0, 10) : "perm";
        const txt = it.custom_text ? ` text=${JSON.stringify(it.custom_text)}` : "";
        lines.push(`  - uid=${it.uid} itemId=${it.item_id} qty=${it.quantity} slot=${it.equip_slot} exp=${exp}${txt}`);
      }
      if (inv.length > 20) lines.push(`  ... (${inv.length - 20} more)`);
      return lines.join("\n");
    }

    case "give-lucci": {
      const nick = positional[1];
      if (!nick) throw new Error("Usage: give-lucci <nickname> <delta>");
      const delta = requireInt(positional[2], "delta");
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const next = db.adjustLucci(ch.id, delta);
      return `Updated ${ch.nickname} Lucci: ${ch.lucci} -> ${next} (delta=${delta >= 0 ? `+${delta}` : delta})`;
    }

    case "give-cash": {
      const nick = positional[1];
      if (!nick) throw new Error("Usage: give-cash <nickname> <delta>");
      const delta = requireInt(positional[2], "delta");
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const acc = db.getAccountById(ch.account_id);
      if (!acc) throw new Error(`Account #${ch.account_id} not found for ${ch.nickname}`);
      const next = db.adjustCash(acc.id, delta);
      return `Updated ${ch.nickname} (${acc.username}) Cash: ${acc.cash_balance} -> ${next} (delta=${delta >= 0 ? `+${delta}` : delta})`;
    }

    case "give-item": {
      const nick = positional[1];
      if (!nick) throw new Error("Usage: give-item <nickname> <itemId> [--qty N] [--days D]");
      const itemId = requireInt(positional[2], "itemId");
      if (itemId <= 0 || itemId > MAX_U32) throw new Error(`Invalid itemId (must be 1..${MAX_U32}): ${itemId}`);
      const qty = Math.max(1, Math.min(MAX_U32, optionalInt(flags, "qty", 1)));
      const days = Math.max(0, Math.min(36_500, optionalInt(flags, "days", 0)));
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const expireMs = days > 0 ? Date.now() + days * 86_400_000 : 0;
      const row = db.addOrStackInventoryItem(
        ch.id,
        itemId,
        qty,
        expireMs,
        "",
        0xff,
        Boolean(stackableItemIds?.has(itemId)),
      );
      return `Granted itemId=${itemId} qty=${qty} days=${days === 0 ? "perm" : days} to ${ch.nickname} (uid=${row.uid})`;
    }

    case "set-level": {
      const nick = positional[1];
      if (!nick) throw new Error("Usage: set-level <nickname> <level> [--exp N]");
      const level = Math.max(1, Math.min(999, requireInt(positional[2], "level")));
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const exp = flags.has("exp") ? Math.max(0, Math.min(MAX_U32, optionalInt(flags, "exp", ch.exp))) : ch.exp;
      if (ch.level !== level || ch.exp !== exp) {
        db.db.query("UPDATE characters SET level = ?, exp = ? WHERE id = ?").run(level, exp, ch.id);
      }
      return `Updated ${ch.nickname}: Lv.${ch.level} -> Lv.${level} (EXP=${exp})`;
    }

    case "remove-item": {
      const nick = positional[1];
      if (!nick || positional.length !== 3) throw new Error("Usage: remove-item <nickname> <uid>");
      const uid = requireInt(positional[2], "uid");
      if (uid <= 0 || uid > MAX_U32) throw new Error(`Invalid uid (must be 1..${MAX_U32}): ${uid}`);
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const row = db.getInventoryItem(ch.id, uid);
      if (!row || !db.deleteInventoryItem(ch.id, uid)) {
        throw new Error(`Inventory item uid=${uid} not found for ${ch.nickname}`);
      }
      let titleCleared = false;
      const removedText = row.custom_text.trim();
      if (removedText.length > 0 && ch.custom_title.trim() === removedText) {
        const now = Date.now();
        const stillHasMatch = db
          .getInventory(ch.id)
          .some((it) => (it.expire_ms === 0 || it.expire_ms > now) && it.custom_text.trim() === removedText);
        if (!stillHasMatch) {
          db.updateCharacterProfile(ch.id, { customTitle: "", titleStyle: 0 });
          titleCleared = true;
        }
      }
      return `Removed uid=${uid} (itemId=${row.item_id} qty=${row.quantity}) from ${ch.nickname}${titleCleared ? " (cleared matching custom_title)" : ""}`;
    }

    case "set-title": {
      const nick = positional[1];
      if (!nick) throw new Error("Usage: set-title <nickname> <text> [--style N] | set-title <nickname> --clear");
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      if (flags.has("clear")) {
        if (positional.length > 2 || flags.has("style")) {
          throw new Error("Usage: set-title <nickname> --clear (cannot combine with <text> or --style)");
        }
        db.updateCharacterProfile(ch.id, { customTitle: "", titleStyle: 0 });
        return `Cleared custom title for ${ch.nickname}`;
      }
      const rawTitle = positional[2];
      if (rawTitle === undefined || positional.length !== 3) {
        throw new Error("Usage: set-title <nickname> <text> [--style N] | set-title <nickname> --clear");
      }
      if (/[\x00-\x1f\x7f]/.test(rawTitle)) {
        throw new Error("Title must not contain ASCII control characters");
      }
      const cleanTitle = rawTitle.trim();
      if (cleanTitle.length === 0 || cleanTitle.length > 32) {
        throw new Error("Title length must be 1..32 characters (use --clear to remove)");
      }
      let style = Math.max(1, ch.title_style || 1);
      if (flags.has("style")) {
        const rawStyle = optionalInt(flags, "style", 1);
        if (rawStyle < 0 || rawStyle > 255) {
          throw new Error("--style must be an integer in 0..255");
        }
        style = rawStyle;
      }
      db.updateCharacterProfile(ch.id, { customTitle: cleanTitle, titleStyle: style });
      return `Updated ${ch.nickname} title: "${cleanTitle}" (style=${style})`;
    }

    case "rename-char": {
      const oldNick = positional[1];
      const newNick = positional[2]?.trim();
      if (!oldNick || !newNick || positional.length !== 3) {
        throw new Error("Usage: rename-char <oldNickname> <newNickname>");
      }
      const ch = db.getCharacterByNickname(oldNick);
      if (!ch) throw new Error(`Character not found: ${oldNick}`);
      if (codePointLength(newNick) < 2 || codePointLength(newNick) > TW34_NAME_MAX || /[\x00-\x1f\x7f]/.test(newNick) || hasUnencodableCp950(newNick)) {
        throw new Error("Invalid newNickname (must be 2..24 CP950 printable characters)");
      }
      if (!db.renameCharacter(ch.id, newNick)) {
        throw new Error(`Nickname already in use or invalid: ${newNick}`);
      }
      return `Renamed character id=${ch.id}: ${ch.nickname} -> ${newNick}`;
    }

    case "divorce": {
      const nick = positional[1];
      if (!nick || positional.length !== 2) throw new Error("Usage: divorce <nickname>");
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const partnerId = db.breakCouple(ch.id);
      if (partnerId === null) throw new Error(`Character has no active couple: ${ch.nickname}`);
      const partner = db.getCharacterById(partnerId);
      return `Dissolved couple for ${ch.nickname} (former partner: ${partner ? partner.nickname : `id=${partnerId}`})`;
    }

    case "set-emblem": {
      const nick = positional[1];
      if (!nick || positional.length !== 5) {
        throw new Error("Usage: set-emblem <nickname> <a> <b> <c>");
      }
      const a = requireInt(positional[2], "emblem_a");
      const b = requireInt(positional[3], "emblem_b");
      const c = requireInt(positional[4], "emblem_c");
      if (a < 0 || a > 0xffff || b < 0 || b > 0xffff || c < 0 || c > 0xffff) {
        throw new Error("Emblem values must each be in 0..65535");
      }
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      db.setCharacterEmblems(ch.id, a, b, c);
      return `Updated ${ch.nickname} emblems: (${ch.emblem_a}, ${ch.emblem_b}, ${ch.emblem_c}) -> (${a}, ${b}, ${c})`;
    }

    case "set-ring-level": {
      const nick = positional[1];
      if (!nick || positional.length !== 3) {
        throw new Error("Usage: set-ring-level <nickname> <level>");
      }
      const ringLv = requireInt(positional[2], "level");
      if (ringLv < 1 || ringLv > 6) {
        throw new Error(`Invalid couple ring level (must be 1..6): ${ringLv}`);
      }
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const updated = db.setCoupleRingLevel(ch.id, ringLv);
      if (!updated) throw new Error(`Character ${ch.nickname} does not have an active couple`);
      return `Updated couple (${ch.nickname} & ${updated.partnerName}) ring level: ${updated.oldLevel} -> ${updated.newLevel}`;
    }

    case "create-coupon": {
      // Fold ASCII a-z -> A-Z only so fullwidth CP950 codes remain redeemable under SQLite's ASCII-only COLLATE NOCASE.
      const code = positional[1]?.trim().replace(/[a-z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 32));
      if (!code) {
        throw new Error("Usage: create-coupon <code> <itemId> [--qty N] [--days D] [--max-uses N] [--expire-hours H]");
      }
      if (code.length > 64 || /[\x00-\x1f\x7f]/.test(code)) {
        throw new Error("Invalid coupon code (max 64 printable characters)");
      }
      const itemId = requireInt(positional[2], "itemId");
      if (itemId <= 0 || itemId > MAX_U32) throw new Error(`Invalid itemId (must be 1..${MAX_U32}): ${itemId}`);
      const qty = Math.max(1, Math.min(MAX_U32, optionalInt(flags, "qty", 1)));
      const days = Math.max(0, Math.min(36_500, optionalInt(flags, "days", 0)));
      const maxUses = Math.max(1, Math.min(MAX_U32, optionalInt(flags, "max-uses", 100)));
      const hasExpireHours = flags.has("expire-hours");
      const expireHours = hasExpireHours ? optionalInt(flags, "expire-hours", 0) : 0;
      if (hasExpireHours && (expireHours < 0 || expireHours > MAX_BAN_HOURS)) {
        throw new Error(`Invalid --expire-hours (must be 0..${MAX_BAN_HOURS}): ${flags.get("expire-hours")}`);
      }
      const expiresAt = expireHours > 0 ? Date.now() + expireHours * 3_600_000 : 0;
      const canonicalCode = db.db.transaction(() => {
        const existing = db.getCouponByCode(code);
        const targetCode = existing?.code ?? code;
        db.db
          .query(
            `INSERT INTO coupons (code, item_id, quantity, days, max_uses, used_count, expires_at)
             VALUES (?, ?, ?, ?, ?, 0, ?)
             ON CONFLICT(code) DO UPDATE SET
               item_id = excluded.item_id,
               quantity = excluded.quantity,
               days = excluded.days,
               max_uses = excluded.max_uses,
               expires_at = excluded.expires_at`,
          )
          .run(targetCode, itemId, qty, days, maxUses, expiresAt);
        return targetCode;
      })();
      const base = `Saved coupon ${canonicalCode}: itemId=${itemId} qty=${qty} days=${days} maxUses=${maxUses}`;
      return expiresAt > 0 ? `${base} expiresAt=${formatIsoSafe(expiresAt)}` : base;
    }

    case "send-memo": {
      const nick = positional[1];
      const body = positional.slice(2).join(" ").replace(/[\x00-\x1f\x7f]/g, " ").trim();
      if (!nick || !body) throw new Error("Usage: send-memo <nickname> <message> [--from GM] [--force]");
      const ch = db.getCharacterByNickname(nick);
      if (!ch) throw new Error(`Character not found: ${nick}`);
      const cleanFrom = stripControlChars(flags.get("from") ?? "GM").trim();
      const from = (cleanFrom || "GM").slice(0, 20);
      const row = flags.has("force")
        ? db.addMemo(ch.id, from, body.slice(0, MAX_MEMO_BODY_LEN))
        : db.tryAddMemo(ch.id, from, body.slice(0, MAX_MEMO_BODY_LEN), maxMemosPerChar);
      if (!row) {
        throw new Error(`Memo inbox is full for ${ch.nickname} (limit ${maxMemosPerChar}; pass --force to override)`);
      }
      return `Delivered memo #${row.id} from ${from} to ${ch.nickname}`;
    }

    case "ban": {
      const username = positional[1];
      if (!username) throw new Error("Usage: ban <username> [--hours H]");
      const acc = db.findAccountByUsername(username);
      if (!acc) throw new Error(`Account not found: ${username}`);
      const hours = flags.has("hours")
        ? Math.max(1, Math.min(MAX_BAN_HOURS, optionalInt(flags, "hours", 24)))
        : null;
      const until = hours !== null ? Date.now() + hours * 3_600_000 : PERMANENT_BAN_SENTINEL_MS;
      db.setAccountBan(acc.id, until);
      return `Banned account ${acc.username} until ${formatIsoSafe(until)}`;
    }

    case "unban": {
      const username = positional[1];
      if (!username) throw new Error("Usage: unban <username>");
      const acc = db.findAccountByUsername(username);
      if (!acc) throw new Error(`Account not found: ${username}`);
      if (acc.ban_until !== null) {
        db.setAccountBan(acc.id, null);
      }
      return `Unbanned account ${acc.username}`;
    }

    case "delete-account": {
      const username = positional[1];
      if (!username || positional.length !== 2) throw new Error("Usage: delete-account <username> --confirm");
      if (!flags.has("confirm")) {
        throw new Error(`Usage: delete-account <username> --confirm (refusing without --confirm for ${username})`);
      }
      const acc = db.findAccountByUsername(username);
      if (!acc) throw new Error(`Account not found: ${username}`);
      const res = db.deleteAccount(acc.id);
      if (!res.ok) {
        if (res.reason === "guild_master") {
          throw new Error(
            `Cannot delete account ${acc.username}: character ${res.masterNickname} is master of guild #${res.guildId} (${res.guildName}); run disband-guild ${res.guildId} first`,
          );
        }
        throw new Error(`Account not found: ${username}`);
      }
      const nicks = res.deletedNicknames.length > 0 ? res.deletedNicknames.join(", ") : "(none)";
      return `Deleted account ${acc.username} (id=${acc.id}, characters: ${nicks})`;
    }

    case "set-gm": {
      const username = positional[1];
      const rawFlag = positional[2];
      if (!username || (rawFlag !== "0" && rawFlag !== "1")) {
        throw new Error("Usage: set-gm <username> <0|1>");
      }
      const acc = db.findAccountByUsername(username);
      if (!acc) throw new Error(`Account not found: ${username}`);
      const isGm = rawFlag === "1";
      db.setAccountGm(acc.id, isGm);
      return `Updated account ${acc.username} GM status: ${acc.is_gm ? 1 : 0} -> ${isGm ? 1 : 0}`;
    }

    case "reset-password": {
      const username = positional[1];
      const newPw = positional[2];
      if (!username || !newPw) throw new Error("Usage: reset-password <username> <newPassword>");
      if (newPw.length > MAX_PASSWORD_LEN) throw new Error(`Password too long (max ${MAX_PASSWORD_LEN} characters)`);
      // Enforce the server's own configured password policy (BNB_MIN_PASSWORD_LEN / BNB_CONFIG_FILE
      // server.minPasswordLength — Docker default 8) so an operator cannot weaken an account below
      // the floor the running server enforces at login/register time.
      const minLen = loadConfig({}).minPasswordLength;
      if (newPw.length < minLen) {
        throw new Error(`Password too short (min ${minLen} characters per server policy)`);
      }
      const acc = db.findAccountByUsername(username);
      if (!acc) throw new Error(`Account not found: ${username}`);
      await db.updatePassword(acc.id, newPw);
      return `Password reset for account ${acc.username}`;
    }

    case "list-coupons": {
      const rows = db.listCoupons();
      if (rows.length === 0) return "(no coupons)";
      return rows
        .map((c) => {
          const base = `${c.code}\titem=${c.item_id}\tqty=${c.quantity}\tdays=${c.days}\tused=${c.used_count}/${c.max_uses}`;
          return c.expires_at > 0 ? `${base}\texp=${formatIsoSafe(c.expires_at)}` : base;
        })
        .join("\n");
    }

    case "list-coupon-redemptions": {
      if (positional.length > 2) {
        throw new Error("Usage: list-coupon-redemptions [code] [--limit 1..500]");
      }
      const code = positional[1]?.trim();
      const limit = optionalInt(flags, "limit", 50);
      if (limit < 1 || limit > 500) {
        throw new Error("Usage: list-coupon-redemptions [code] [--limit 1..500]");
      }
      const rows = db.listCouponRedemptions(code || undefined, limit);
      if (rows.length === 0) return "(no coupon redemptions)";
      return rows
        .map(
          (r) =>
            `${r.code}\taccount=${r.username ?? "?"}#${r.account_id}\tredeemed=${formatIsoSafe(r.redeemed_at)}`,
        )
        .join("\n");
    }

    case "delete-coupon": {
      const code = positional[1]?.trim();
      if (!code) throw new Error("Usage: delete-coupon <code>");
      const ok = db.deleteCoupon(code);
      if (!ok) throw new Error(`Coupon not found: ${code}`);
      return `Deleted coupon ${code}`;
    }

    case "list-guilds": {
      let limit = 50;
      if (positional[1] !== undefined) {
        const n = /^\d+$/.test(positional[1]) ? Number(positional[1]) : Number.NaN;
        if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error("Usage: list-guilds [limit (1..500)]");
        limit = n;
      }
      const rows = db.listGuildsSummary(limit);
      if (rows.length === 0) return "No guilds";
      return [
        "id   name             master           mode points     members",
        ...rows.map(
          (g) =>
            `${String(g.id).padEnd(4)} ${g.name.slice(0, 15).padEnd(16)} ${g.master_nick.slice(0, 15).padEnd(16)} ${String(g.join_mode).padEnd(4)} ${String(g.points).padEnd(10)} ${g.member_count}/${g.member_limit}`,
        ),
      ].join("\n");
    }

    case "disband-guild": {
      const rawId = positional[1];
      const id = rawId !== undefined && /^\d+$/.test(rawId) ? Number(rawId) : Number.NaN;
      if (!Number.isInteger(id) || id < 1 || id > MAX_U32) {
        throw new Error("Usage: disband-guild <guildId>");
      }
      const guild = db.getGuildById(id);
      if (!guild) throw new Error(`Guild not found: #${id}`);
      const removedMembers = db.disbandGuild(id);
      return `Disbanded guild #${id} (${guild.name}); cleared ${removedMembers.length} member(s)`;
    }

    case "list-market": {
      let limit = 50;
      if (positional[1] !== undefined) {
        const n = /^\d+$/.test(positional[1]) ? Number(positional[1]) : Number.NaN;
        if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error("Usage: list-market [limit (1..500)]");
        limit = n;
      }
      const rows = db.listActiveMarketSummary(limit);
      if (rows.length === 0) return "No active market listings";
      return [
        "id   seller           item_id    qty   price        expires_at",
        ...rows.map(
          (m) =>
            `${String(m.id).padEnd(4)} ${m.seller_nick.slice(0, 15).padEnd(16)} ${String(m.item_id).padEnd(10)} ${String(m.quantity).padEnd(5)} ${String(m.price).padEnd(12)} ${formatIsoSafe(m.expires_at)}`,
        ),
      ].join("\n");
    }

    case "cancel-market": {
      const rawId = positional[1];
      const id = rawId !== undefined && /^\d+$/.test(rawId) ? Number(rawId) : Number.NaN;
      if (!Number.isInteger(id) || id < 1 || id > MAX_U32) {
        throw new Error("Usage: cancel-market <listingId>");
      }
      const res = db.adminCancelMarketListing(id, stackableItemIds);
      if (!res.ok) throw new Error(`Active market listing not found: #${id}`);
      return `Cancelled market listing #${id}; returned item #${res.itemId} x${res.quantity} to char #${res.sellerId}`;
    }

    case "list-reports": {
      let limit = 50;
      if (positional[1] !== undefined) {
        const n = /^\d+$/.test(positional[1]) ? Number(positional[1]) : Number.NaN;
        if (!Number.isInteger(n) || n < 1 || n > 500) {
          throw new Error("Usage: list-reports [limit (1..500)] [targetName]");
        }
        limit = n;
      }
      const target = positional[2];
      const rows = db.listReports(limit, target);
      if (rows.length === 0) return target ? `No reports targeting ${target}` : "No player reports";
      const lines = [
        `id   created_at                reporter         target           reason/sub  description`,
        ...rows.map((r) => {
          const ts = formatIsoSafe(r.created_at);
          return `${String(r.id).padEnd(4)} ${ts}  ${r.reporter_nick.slice(0, 15).padEnd(16)} ${r.target_name.slice(0, 15).padEnd(16)} ${String(r.reason_code)}/${String(r.sub_code).padEnd(9)} ${r.description}`;
        }),
      ];
      return lines.join("\n");
    }

    case "delete-report": {
      const rawId = positional[1];
      const id = rawId && /^\d+$/.test(rawId) ? Number(rawId) : Number.NaN;
      if (!Number.isInteger(id) || id < 1 || id > 0x7fff_ffff) {
        throw new Error("Usage: delete-report <id>");
      }
      if (!db.deleteReport(id)) throw new Error(`Report not found: #${id}`);
      return `Deleted report #${id}`;
    }

    case "prune-old-reports": {
      const rawDays = positional[1];
      const days = rawDays && /^\d+$/.test(rawDays) ? Number(rawDays) : Number.NaN;
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        throw new Error("Usage: prune-old-reports <days> (1..3650)");
      }
      const removed = db.pruneOldReports(days);
      return `Pruned ${removed} player report(s) older than ${days} day(s)`;
    }

    case "prune-expired-items": {
      const removed = db.pruneExpiredInventory();
      return `Pruned ${removed} expired inventory item(s)`;
    }

    case "prune-old-memos": {
      const rawDays = positional[1];
      const days = rawDays && /^\d+$/.test(rawDays) ? Number(rawDays) : Number.NaN;
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        throw new Error("Usage: prune-old-memos <days> (1..3650)");
      }
      const removed = db.pruneOldReadMemos(days * 86_400_000);
      return `Pruned ${removed} read memo(s) older than ${days} day(s)`;
    }

    case "prune-qmark": {
      const twDay = Math.floor((Date.now() + TW_TZ_OFFSET_MS) / 86_400_000);
      const removed = db.pruneStaleQmarkDaily(twDay);
      return `Pruned ${removed} stale qmark_daily row(s) before tw_day=${twDay}`;
    }

    case "prune-expired-gifts": {
      const removed = db.pruneExpiredGifts();
      return `Pruned ${removed} expired unclaimed gift(s)`;
    }

    case "reclaim-expired-market": {
      const count = db.reclaimExpiredMarketListings(Date.now(), stackableItemIds, 10);
      return `Reclaimed ${count} expired market listing(s)`;
    }

    case "run-maintenance": {
      const s = db.runMaintenance(Date.now(), TW_TZ_OFFSET_MS, stackableItemIds);
      const wal = s.walCheckpointed !== null ? ` walCheckpointed=${s.walCheckpointed}` : "";
      return `Maintenance OK: marketReclaimed=${s.marketReclaimed} expiredItems=${s.expiredItemsPruned} expiredGifts=${s.expiredGiftsPruned} staleQmark=${s.staleQmarkPruned}${wal}`;
    }

    case "db-check": {
      const rep = db.checkIntegrity();
      const sizeBytes = rep.pageCount * rep.pageSizeBytes;
      const summary = [
        `DB Integrity : ${rep.ok ? "OK" : "FAILED"} (${rep.integrity.join("; ")})`,
        `Foreign Keys : ${rep.foreignKeyViolations} violation(s)`,
        `Journal Mode : ${rep.journalMode}`,
        `Pages        : ${rep.pageCount} x ${rep.pageSizeBytes} B (${sizeBytes} B)`,
      ].join("\n");
      if (!rep.ok) {
        throw new Error(summary);
      }
      return summary;
    }

    case "backup": {
      const dest = positional[1]?.trim();
      if (!dest) throw new Error("Usage: backup <destPath>");
      const res = db.backupTo(dest);
      return `Backup written: ${res.path} (${res.sizeBytes} bytes)`;
    }

    default:
      throw new Error(`Unknown command: ${cmd}\n\n${HELP_TEXT}`);
  }
}

/**
 * Testable entry point extracted from the former inline `import.meta.main` shim.
 * `argv` is the argument vector *after* the script path (i.e. `process.argv.slice(2)`);
 * `exit` defaults to `process.exit` so unit tests can inject a recorder instead of
 * terminating the test process. Behavior is identical to the former inline shim.
 */
export async function runCliEntry(
  argv: readonly string[],
  exit: (code: number) => void = (code) => process.exit(code),
): Promise<void> {
  const raw = argv;
  let explicitDbPath: string | undefined;
  const forwarded: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "--") {
      forwarded.push(...raw.slice(i));
      break;
    }
    if (raw[i] === "--db") {
      if (i + 1 >= raw.length || raw[i + 1]!.startsWith("--") || !raw[i + 1]!.trim()) {
        console.error("Missing value for flag: --db");
        exit(1);
        return;
      }
      explicitDbPath = raw[++i]!.trim();
    } else if (raw[i]!.startsWith("--db=")) {
      const val = raw[i]!.slice(5).trim();
      if (!val) {
        console.error("Missing value for flag: --db");
        exit(1);
        return;
      }
      explicitDbPath = val;
    } else {
      forwarded.push(raw[i]!);
    }
  }

  // Run help, syntax/command validation, and offline commands before creating or opening SQLite.
  const dashIdx = forwarded.indexOf("--");
  const flagScanSlice = dashIdx >= 0 ? forwarded.slice(0, dashIdx) : forwarded;
  if (forwarded.length === 0 || forwarded[0] === "help" || flagScanSlice.includes("--help")) {
    console.log(HELP_TEXT);
    exit(0);
    return;
  }
  let preParsed: ParsedArgs;
  try {
    preParsed = parseFlags(forwarded);
    const preCmd = preParsed.positional[0];
    if (!preCmd || preCmd === "help" || preParsed.flags.has("help")) {
      console.log(HELP_TEXT);
      exit(0);
      return;
    }
    assertCommandFlags(preCmd, preParsed.flags);
    assertCommandMaxPositional(preCmd, preParsed.positional);
    if (!isKnownAdminCommand(preCmd)) {
      throw new Error(`Unknown command: ${preCmd}\n\n${HELP_TEXT}`);
    }
  } catch (err) {
    console.error(errorMessage(err));
    exit(1);
    return;
  }
  const preCmd = preParsed.positional[0]!;
  if (preCmd === "check-config") {
    await runCliSubcommand(async () => {
      console.log(runCheckConfig(preParsed.positional[1]));
    }, exit);
    return;
  }
  if (preCmd === "inspect-assets") {
    await runCliSubcommand(async () => {
      const res = await runInspectAssets(preParsed.positional[1], {
        json: preParsed.flags.has("json"),
        configPath: preParsed.flags.get("config"),
        verifyMaps: preParsed.flags.has("maps"),
        verifyAllMaps: preParsed.flags.has("all-maps"),
        deep: preParsed.flags.has("deep"),
      });
      console.log(res.output);
      if (!res.ok) process.exitCode = 1;
    }, exit);
    return;
  }
  if (preCmd === "list-assets") {
    await runCliSubcommand(async () => {
      const limitRaw = preParsed.flags.get("limit");
      const out = await runListAssets(preParsed.positional[1], {
        prefix: preParsed.flags.get("prefix"),
        assetsDir: preParsed.flags.get("assets-dir"),
        encryptedOnly: preParsed.flags.has("encrypted"),
        limit: limitRaw !== undefined ? requireInt(limitRaw, "--limit") : undefined,
        json: preParsed.flags.has("json"),
      });
      console.log(out);
    }, exit);
    return;
  }
  if (preCmd === "export-asset") {
    await runCliSubcommand(async () => {
      const frameRaw = preParsed.flags.get("frame");
      const colsRaw = preParsed.flags.get("cols");
      const cellSizeRaw = preParsed.flags.get("cell-size");
      const fpsRaw = preParsed.flags.get("fps");
      const delayRaw = preParsed.flags.get("delay-ms");
      const tickRaw = preParsed.flags.get("tick-ms");
      const maxFramesRaw = preParsed.flags.get("max-frames");
      const itemAnimTicksRaw = preParsed.flags.get("item-anim-ticks");
      const maxCycleTicksRaw = preParsed.flags.get("max-cycle-ticks");
      const loopRaw = preParsed.flags.get("loop");
      const scaleRaw = preParsed.flags.get("scale");
      const out = await runExportAsset(preParsed.positional[1], {
        outPath: preParsed.flags.get("out"),
        assetsDir: preParsed.flags.get("assets-dir"),
        png: preParsed.flags.has("png"),
        apng: preParsed.flags.has("apng"),
        fps: fpsRaw !== undefined ? requireInt(fpsRaw, "--fps") : undefined,
        delayMs: delayRaw !== undefined ? requireInt(delayRaw, "--delay-ms") : undefined,
        tickMs: tickRaw !== undefined ? requireInt(tickRaw, "--tick-ms") : undefined,
        maxFrames: maxFramesRaw !== undefined ? requireInt(maxFramesRaw, "--max-frames") : undefined,
        itemAnimTicks:
          itemAnimTicksRaw !== undefined ? requireInt(itemAnimTicksRaw, "--item-anim-ticks") : undefined,
        maxCycleTicks:
          maxCycleTicksRaw !== undefined ? requireInt(maxCycleTicksRaw, "--max-cycle-ticks") : undefined,
        state: preParsed.flags.get("state"),
        color: preParsed.flags.get("color"),
        loop: loopRaw !== undefined ? requireInt(loopRaw, "--loop") : undefined,
        scale: scaleRaw !== undefined ? requireInt(scaleRaw, "--scale") : undefined,
        sheet: preParsed.flags.has("sheet"),
        cols: colsRaw !== undefined ? requireInt(colsRaw, "--cols") : undefined,
        cellSize: cellSizeRaw !== undefined ? requireInt(cellSizeRaw, "--cell-size") : undefined,
        textured: preParsed.flags.has("textured"),
        spawns: preParsed.flags.has("spawns"),
        items: preParsed.flags.has("items"),
        json: preParsed.flags.has("json"),
        frame: frameRaw !== undefined ? requireInt(frameRaw, "--frame") : undefined,
      });
      console.log(out);
    }, exit);
    return;
  }
  if (preCmd === "export-map-catalog") {
    await runCliSubcommand(async () => {
      const startIdRaw = preParsed.flags.get("start-id");
      const out = await runExportMapCatalog({
        outPath: preParsed.flags.get("out"),
        assetsDir: preParsed.flags.get("assets-dir"),
        excludeDefaults: preParsed.flags.has("exclude-defaults"),
        wrapConfig: preParsed.flags.has("wrap-config"),
        startId: startIdRaw !== undefined ? requireInt(startIdRaw, "--start-id") : undefined,
        json: preParsed.flags.has("json"),
      });
      console.log(out);
    }, exit);
    return;
  }
  if (preCmd === "render-font") {
    await runCliSubcommand(async () => {
      const scaleRaw = preParsed.flags.get("scale");
      const padRaw = preParsed.flags.get("padding");
      const out = runRenderFont(preParsed.positional[1], preParsed.positional[2], {
        outPath: preParsed.flags.get("out"),
        assetsDir: preParsed.flags.get("assets-dir"),
        scale: scaleRaw !== undefined ? requireInt(scaleRaw, "--scale") : undefined,
        fg: preParsed.flags.get("fg"),
        outline: preParsed.flags.get("outline"),
        bg: preParsed.flags.get("bg"),
        padding: padRaw !== undefined ? requireInt(padRaw, "--padding") : undefined,
      });
      console.log(out);
    }, exit);
    return;
  }

  // Preserve documented precedence: --db > BNB_DB_PATH > BNB_CONFIG_FILE server.dbPath > default "data/bnb_tw34.db".
  // Validate config & merged catalogs BEFORE creating or opening SQLite so invalid BNB_CONFIG_FILE
  // never leaves behind an empty database file or an unclosed DB handle.
  let cfg: ReturnType<typeof loadConfig>;
  let mergedCatalog: ReturnType<typeof mergeServerCatalogs>;
  try {
    cfg = loadConfig(explicitDbPath !== undefined ? { dbPath: explicitDbPath } : {});
    mergedCatalog = mergeServerCatalogs(cfg);
  } catch (err) {
    console.error(errorMessage(err));
    exit(1);
    return;
  }
  const dbPath = cfg.dbPath;
  const stackableItemIds = buildStackableItemIds(mergedCatalog.shopItems, cfg.economy.stackConsumables);
  // Never auto-seed WELCOME2026 during offline admin commands (preserves explicit delete-coupon).
  const db = new GameDatabase(dbPath, {
    seedWelcomeCoupon: false,
    argon2MemoryKb: cfg.argon2MemoryKb,
    argon2TimeCost: cfg.argon2TimeCost,
    busyTimeoutMs: cfg.economy.dbBusyTimeoutMs,
  });
  try {
    const output = await runAdminCommand(db, forwarded, {
      stackableItemIds,
      maxMemosPerChar: cfg.economy.maxMemosPerChar,
    });
    console.log(output);
  } catch (err) {
    console.error(errorMessage(err));
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  await runCliEntry(process.argv.slice(2));
}
