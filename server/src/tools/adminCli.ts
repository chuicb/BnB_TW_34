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

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TW_TZ_OFFSET_MS } from "../codec/structs.ts";
import { findShadowedServerConfigKeys, loadConfig } from "../config.ts";
import {
  crossCheckMapsAgainstFxIndex,
  inspectClientAssets,
  PACK_KEY_FX,
  parsePackIndex,
} from "../crypto/packArchive.ts";
import { buildStackableItemIds, mergeServerCatalogs } from "../data/catalogs.ts";
import { GameDatabase, MAX_MEMOS_PER_CHAR, MAX_U32, PERMANENT_BAN_SENTINEL_MS } from "../db/database.ts";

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
  reset-password <username> <newPassword>            Hash (Argon2id) and update account password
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
  inspect-assets [assetsDir] [--config path] [--json] [--maps] [--all-maps]
                                                     Audit TW v34 .idx/.idd(.zip) packs, CRCs, ObjectTables & Map/* headers`;

interface ParsedArgs {
  positional: string[];
  flags: Map<string, string>;
}

const BOOLEAN_FLAGS = new Set(["help", "json", "maps", "all-maps", "confirm", "force"]);
const VALUE_FLAGS = new Set(["config", "limit", "qty", "days", "exp", "max-uses", "expire-hours", "from", "hours"]);
const EMPTY_FLAG_SET: ReadonlySet<string> = new Set();
const COMMAND_FLAGS: Record<string, ReadonlySet<string>> = {
  "inspect-assets": new Set(["json", "config", "maps", "all-maps"]),
  "list-users": new Set(["limit"]),
  "give-item": new Set(["qty", "days"]),
  "set-level": new Set(["exp"]),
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
  const allowed = COMMAND_FLAGS[cmd] ?? EMPTY_FLAG_SET;
  for (const key of flags.keys()) {
    if (key !== "help" && !allowed.has(key)) {
      throw new Error(`Flag --${key} is not supported for command '${cmd}'`);
    }
  }
}

function assertCommandMaxPositional(cmd: string, positional: readonly string[]): void {
  const max = COMMAND_MAX_POSITIONAL[cmd];
  if (max !== undefined && positional.length > max) {
    const extra = positional.slice(max).join(" ");
    throw new Error(
      `Too many arguments for '${cmd}' (unexpected: ${extra}; Usage: ${cmd} — run 'help' for exact flags/syntax)`,
    );
  }
}

function formatIsoSafe(ms: number): string {
  if (!Number.isFinite(ms)) return `invalid(${ms})`;
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) ? d.toISOString() : `invalid(${ms})`;
}

function requireInt(raw: string | undefined, label: string): number {
  if (raw === undefined || raw.trim() === "") {
    throw new Error(`Missing required integer argument: ${label}`);
  }
  const n = Number(raw);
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
  const lines = [
    `Config OK${effectivePath ? ` (${effectivePath})` : " (built-in defaults + env)"}`,
    `publicIp      : ${cfg.publicIp}`,
    `logFormat     : ${cfg.logFormat}`,
    `metrics       : ${cfg.metricsPort >= 0 ? `${cfg.metricsHost}:${cfg.metricsPort} (${cfg.metricsToken ? "bearer-auth" : "unauthenticated"})` : "disabled"}`,
    `guards        : chatFilter=${cfg.enableChatFilter ? "ON" : "OFF"} strictMap=${cfg.strictMapValidation ? "ON" : "OFF"} maintenance=${cfg.maintenanceIntervalMs > 0 ? `${cfg.maintenanceIntervalMs}ms` : "OFF"}`,
    `chargeUrl     : ${cfg.chargeUrl || "(empty)"}`,
    `motd          : ${cfg.motd}`,
    `channels      : ${cfg.channels.length} (${cfg.channels.map((c) => `#${c.id}:${c.name}`).join(", ")})`,
    `shopItems     : ${merged.shopItems.length} (+${cfg.extraShopItems.length} override/extra)`,
    `maps          : ${merged.maps.length} (+${cfg.extraMaps.length} override/extra)`,
    `packages      : ${merged.packageMap.size} bundles / ${merged.packages.length} entries (+${cfg.extraPackages.length} override/extra)`,
    `quests        : ${merged.quests.length} (+${cfg.extraQuests.length} override/extra)`,
    `starterItems  : ${cfg.starterItems.map((it) => `${it.itemId}x${it.quantity}`).join(", ") || "(none)"}`,
    `economy       : starter=${cfg.economy.starterLucci}L/${cfg.economy.starterCash}C tax=${cfg.economy.marketTaxBps}bps listDays=${cfg.economy.marketListingDays}d giftExp=${cfg.economy.giftExpireDays}d exp=${cfg.economy.expRate}x lucci=${cfg.economy.lucciRate}x expLv=${cfg.economy.expPerLevel} round=${cfg.economy.matchTimeLimitSec}s gacha=${cfg.economy.gachaCashPrice}C qmark=${cfg.economy.qmarkLucciReward}L brick=${cfg.economy.lucciBrickReward}L uncatExt=${cfg.economy.uncatalogedExtendPrice}L/${cfg.economy.uncatalogedExtendDays}d uncatSell=${cfg.economy.uncatalogedSellLucci}L mktMax=${cfg.economy.maxActiveMarketListings} bskMax=${cfg.economy.maxBasketItems}`,
    `settlement    : exp=${cfg.settlement.winExp}/${cfg.settlement.drawExp}/${cfg.settlement.loseExp}+${cfg.settlement.killExp}/k lucci=${cfg.settlement.winLucci}/${cfg.settlement.drawLucci}/${cfg.settlement.loseLucci}+${cfg.settlement.killLucci}/k guildBonus=${cfg.settlement.guildMatchBonus} pts=${cfg.settlement.winPoints}/${cfg.settlement.drawPoints}/${cfg.settlement.losePoints} couple=${cfg.settlement.coupleWinPoints}/${cfg.settlement.coupleDrawPoints}/${cfg.settlement.coupleLosePoints} rings=[${cfg.settlement.coupleRingThresholds.join(",")}] stageClear=${cfg.settlement.stageClearKillScore}/${cfg.settlement.stageClearNpcScore}/${cfg.settlement.stageClearWaveScore}`,
    `rateLimits    : loginWin=${cfg.rateLimits.loginWindowMs}ms(fail=${cfg.rateLimits.maxLoginFailsPerIp},reg=${cfg.rateLimits.maxRegistersPerIp},dup=${cfg.rateLimits.maxDupChecksPerIp}) qmark=${cfg.rateLimits.maxDailyQmarkClaims}/d(${cfg.rateLimits.qmarkCooldownMs}ms) coupon=${cfg.rateLimits.maxCouponsPerWindow}/${cfg.rateLimits.couponWindowMs}ms query=${cfg.rateLimits.maxQueriesPerWindow}/${cfg.rateLimits.queryWindowMs}ms pwd=${cfg.rateLimits.maxPasswordChangesPerWindow} udp=${cfg.rateLimits.maxUdpPacketsPerSec}/s write=${cfg.rateLimits.maxWritesPerWindow}/${cfg.rateLimits.writeWindowMs}ms`,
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
  const fxIdxPath = join(cfg.assetsDir, "Fx.idx");
  if (existsSync(fxIdxPath)) {
    const fxIndex = parsePackIndex(new Uint8Array(readFileSync(fxIdxPath)), PACK_KEY_FX);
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
  options: { json?: boolean; configPath?: string; verifyMaps?: boolean; verifyAllMaps?: boolean } = {},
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
  for (const warn of report.warnings) {
    lines.push(`  [WARN] ${warn}`);
  }
  for (const err of report.errors) {
    lines.push(`  [ERROR] ${err}`);
  }
  return { output: lines.join("\n"), ok: report.ok };
}

export interface AdminCommandOptions {
  /** Optional permanent-consumable stacking set (built from `economy.stackConsumables` + merged shop catalog). */
  stackableItemIds?: ReadonlySet<number>;
  /** Optional recipient memo inbox cap (defaults to `MAX_MEMOS_PER_CHAR` = 100; CLI forwards `economy.maxMemosPerChar`). */
  maxMemosPerChar?: number;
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
    });
    if (!res.ok) {
      throw new Error(res.output);
    }
    return res.output;
  }

  switch (cmd) {
    case "stats": {
      const count = (table: string): number =>
        (db.db.query(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
      const lines = [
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
        `Status    : ${banned ? `BANNED until ${formatIsoSafe(acc.ban_until!)}` : "ACTIVE"} (flag=${ch.status_flag})`,
        `Level/EXP : Lv.${ch.level} (EXP ${ch.exp})`,
        `Currency  : Lucci=${ch.lucci}, Cash=${acc.cash_balance}`,
        `Record    : ${ch.wins}W / ${ch.losses}L / ${ch.draws}D (kills=${ch.kills}, points=${ch.points})`,
        `Guild     : ${guild ? `${guild.name} (#${guild.id}, grade=${ch.guild_grade})` : "none"}`,
        `Couple    : ${couple ? `${couple.partner_name} (ringLv=${couple.ring_level}, points=${couple.points})` : "none"}`,
        `Emblems   : ${ch.emblem_a}, ${ch.emblem_b}, ${ch.emblem_c}`,
        `Inventory : ${inv.length} item(s)`,
      ];
      for (const it of inv.slice(0, 20)) {
        const exp = it.expire_ms > 0 ? formatIsoSafe(it.expire_ms).slice(0, 10) : "perm";
        lines.push(`  - uid=${it.uid} itemId=${it.item_id} qty=${it.quantity} slot=${it.equip_slot} exp=${exp}`);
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
      db.db.query("UPDATE characters SET level = ?, exp = ? WHERE id = ?").run(level, exp, ch.id);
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
      return `Removed uid=${uid} (itemId=${row.item_id} qty=${row.quantity}) from ${ch.nickname}`;
    }

    case "rename-char": {
      const oldNick = positional[1];
      const newNick = positional[2]?.trim();
      if (!oldNick || !newNick || positional.length !== 3) {
        throw new Error("Usage: rename-char <oldNickname> <newNickname>");
      }
      const ch = db.getCharacterByNickname(oldNick);
      if (!ch) throw new Error(`Character not found: ${oldNick}`);
      if (newNick.length < 2 || newNick.length > 24 || /[\x00-\x1f\x7f]/.test(newNick)) {
        throw new Error("Invalid newNickname (must be 2..24 printable characters)");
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
      const cleanFrom = (flags.get("from") ?? "GM").replace(/[\x00-\x1f\x7f]/g, "").trim();
      const from = (cleanFrom || "GM").slice(0, 20);
      const row = flags.has("force")
        ? db.addMemo(ch.id, from, body.slice(0, 200))
        : db.tryAddMemo(ch.id, from, body.slice(0, 200), maxMemosPerChar);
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
      db.db.query("UPDATE accounts SET ban_until = ? WHERE id = ?").run(until, acc.id);
      return `Banned account ${acc.username} until ${formatIsoSafe(until)}`;
    }

    case "unban": {
      const username = positional[1];
      if (!username) throw new Error("Usage: unban <username>");
      const acc = db.findAccountByUsername(username);
      if (!acc) throw new Error(`Account not found: ${username}`);
      db.db.query("UPDATE accounts SET ban_until = NULL WHERE id = ?").run(acc.id);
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
      if (newPw.length > 128) throw new Error("Password too long (max 128 characters)");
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
      const dest = positional[1];
      if (!dest) throw new Error("Usage: backup <destPath>");
      const res = db.backupTo(dest);
      return `Backup written: ${res.path} (${res.sizeBytes} bytes)`;
    }

    default:
      throw new Error(`Unknown command: ${cmd}\n\n${HELP_TEXT}`);
  }
}

if (import.meta.main) {
  const raw = process.argv.slice(2);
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
        process.exit(1);
      }
      explicitDbPath = raw[++i]!.trim();
    } else if (raw[i]!.startsWith("--db=")) {
      const val = raw[i]!.slice(5).trim();
      if (!val) {
        console.error("Missing value for flag: --db");
        process.exit(1);
      }
      explicitDbPath = val;
    } else {
      forwarded.push(raw[i]!);
    }
  }

  // Run help & offline validation / asset inspection commands without creating or opening the SQLite database.
  const dashIdx = forwarded.indexOf("--");
  const flagScanSlice = dashIdx >= 0 ? forwarded.slice(0, dashIdx) : forwarded;
  if (forwarded.length === 0 || forwarded[0] === "help" || flagScanSlice.includes("--help")) {
    console.log(HELP_TEXT);
    process.exit(0);
  }
  if (forwarded[0] === "check-config") {
    try {
      const { positional, flags } = parseFlags(forwarded);
      if (flags.has("help")) {
        console.log(HELP_TEXT);
      } else {
        assertCommandFlags("check-config", flags);
        assertCommandMaxPositional("check-config", positional);
        console.log(runCheckConfig(positional[1]));
      }
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
    process.exit(process.exitCode ?? 0);
  }
  if (forwarded[0] === "inspect-assets") {
    try {
      const { positional, flags } = parseFlags(forwarded);
      if (flags.has("help")) {
        console.log(HELP_TEXT);
      } else {
        assertCommandFlags("inspect-assets", flags);
        assertCommandMaxPositional("inspect-assets", positional);
        const res = await runInspectAssets(positional[1], {
          json: flags.has("json"),
          configPath: flags.get("config"),
          verifyMaps: flags.has("maps"),
          verifyAllMaps: flags.has("all-maps"),
        });
        console.log(res.output);
        if (!res.ok) process.exitCode = 1;
      }
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
    process.exit(process.exitCode ?? 0);
  }

  // Preserve documented precedence: --db > BNB_DB_PATH > BNB_CONFIG_FILE server.dbPath > default "data/bnb_tw34.db".
  const cfg = loadConfig(explicitDbPath !== undefined ? { dbPath: explicitDbPath } : {});
  const dbPath = cfg.dbPath;
  // Never auto-seed WELCOME2026 during offline admin commands (preserves explicit delete-coupon).
  const db = new GameDatabase(dbPath, {
    seedWelcomeCoupon: false,
    argon2MemoryKb: cfg.argon2MemoryKb,
    argon2TimeCost: cfg.argon2TimeCost,
  });
  const mergedCatalog = mergeServerCatalogs(cfg);
  const stackableItemIds = buildStackableItemIds(mergedCatalog.shopItems, cfg.economy.stackConsumables);
  try {
    const output = await runAdminCommand(db, forwarded, {
      stackableItemIds,
      maxMemosPerChar: cfg.economy.maxMemosPerChar,
    });
    console.log(output);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
