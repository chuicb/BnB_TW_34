/**
 * SQLite persistence layer powered by bun:sqlite (WAL mode).
 */

import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  computeCoupleRingLevel,
  type CoupleRingThresholds,
  DEFAULT_COUPLE_RING_THRESHOLDS,
  TW_TZ_OFFSET_MS,
} from "../codec/structs.ts";
import { DEFAULT_STARTER_ITEMS } from "../config.ts";
import { readFileCappedSync, MAX_TEXT_FILE_BYTES } from "../util/file.ts";
import { codePointLength, TW34_NAME_MAX } from "../util/text.ts";
import { hasUnencodableCp950 } from "../codec/cp950.ts";

export const MAX_U32 = 0xffffffff;
/** Current SQLite schema/migration version recorded in `schema_meta(key='schema_version')`. */
export const SCHEMA_VERSION = 3;
const ARGON2_HASH_OPTIONS = { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 } as const;
/** Default maximum memos stored per character inbox (`C->S 300` & `adminCli send-memo`). */
export const MAX_MEMOS_PER_CHAR = 100;
/** Default maximum active unclaimed gifts per character (`S->C 204` count is `u8`, max 255). */
export const MAX_UNCLAIMED_GIFTS_PER_CHAR = 255;
/** Sentinel epoch-ms stored in `accounts.ban_until` for indefinite/permanent CLI bans. */
export const PERMANENT_BAN_SENTINEL_MS = Date.UTC(2099, 0, 1);
/** Remaining ban duration >= 10 years is formatted as permanent (month=0, day=0) in S->C 4. */
export const PERMANENT_BAN_THRESHOLD_MS = 10 * 365 * 86_400_000;

export function isInventoryExpired(row: Pick<InventoryRow, "expire_ms">, now = Date.now()): boolean {
  return row.expire_ms > 0 && row.expire_ms <= now;
}

/** True when an inventory row occupies a real equipment slot (`0..254`; `255`/`0xFF` = unequipped). */
export function isInventoryEquipped(row: Pick<InventoryRow, "equip_slot">): boolean {
  return Number.isInteger(row.equip_slot) && row.equip_slot >= 0 && row.equip_slot < 0xff;
}

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function isPosInt(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= Number.MAX_SAFE_INTEGER;
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = value !== undefined && Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(max, Math.max(min, n));
}

export interface AccountRow {
  id: number;
  username: string;
  password_hash: string;
  cash_balance: number;
  is_gm: number;
  ban_until: number | null;
  created_at: number;
}

export interface CharacterRow {
  id: number;
  account_id: number;
  slot_index: number;
  nickname: string;
  gender: number;
  char_id: number;
  level: number;
  exp: number;
  lucci: number;
  wins: number;
  losses: number;
  draws: number;
  kills: number;
  points: number;
  region: string;
  email: string;
  custom_title: string;
  title_style: number;
  intro: string;
  guild_id: number;
  guild_grade: number;
  emblem_a: number;
  emblem_b: number;
  emblem_c: number;
  status_flag: number;
}

export interface InventoryRow {
  uid: number;
  char_id: number;
  item_id: number;
  equip_slot: number;
  quantity: number;
  custom_text: string;
  expire_ms: number;
  flags: number;
}

interface MacroRow {
  char_id: number;
  slot_idx: number;
  item_id: number;
  text: string;
}

export interface GiftRow {
  id: number;
  to_char_id: number;
  sender_char_id: number;
  sender_name: string;
  gift_type: number;
  item_id: number;
  qty_or_days: number;
  message: string;
  claimed: number;
  expire_at: number;
  created_at: number;
}

interface MemoRow {
  id: number;
  to_char_id: number;
  from_char_id: number;
  from_name: string;
  body: string;
  is_read: number;
  created_at: number;
}

export interface CoupleRow {
  id: number;
  char_a_id: number;
  char_b_id: number;
  ring_level: number;
  points: number;
  created_at: number;
  partner_name: string;
  partner_id: number;
}

export interface GuildRow {
  id: number;
  name: string;
  master_id: number;
  master_name: string;
  join_mode: number;
  min_level: number;
  member_limit: number;
  mark: number;
  tag: string;
  intro: string;
  notice: string;
  points: number;
  member_count: number;
  created_at: number;
}

interface GuildPostRow {
  id: number;
  guild_id: number;
  is_notice: number;
  author_char_id: number;
  author_name: string;
  title: string;
  body: string;
  created_at: number;
}

interface GuildRequestRow {
  guild_id: number;
  char_id: number;
  nickname: string;
  level: number;
  message: string;
  created_at: number;
}

export interface MarketListingRow {
  id: number;
  seller_id: number;
  seller_name: string;
  item_id: number;
  main_cat: number;
  sub_cat: number;
  price: number;
  quantity: number;
  item_expire_ms: number;
  custom_text?: string;
  status: number;
  expires_at: number;
  created_at: number;
}

interface CouponRow {
  code: string;
  item_id: number;
  quantity: number;
  days: number;
  max_uses: number;
  used_count: number;
  expires_at: number;
}

interface CouponRedemptionRow {
  code: string;
  account_id: number;
  username: string | null;
  redeemed_at: number;
}

interface GameDatabaseOptions {
  seedWelcomeCoupon?: boolean;
  welcomeCoupon?: {
    code?: string;
    itemId?: number;
    quantity?: number;
    days?: number;
    maxUses?: number;
  };
  argon2MemoryKb?: number;
  argon2TimeCost?: number;
  starterLucci?: number;
  starterCash?: number;
  expPerLevel?: number;
  starterItems?: ReadonlyArray<{ itemId: number; quantity: number }>;
  /** SQLite `PRAGMA busy_timeout` lock wait in ms (100..60_000; default 5000). */
  busyTimeoutMs?: number;
}

interface DbIntegrityReport {
  ok: boolean;
  integrity: string[];
  foreignKeyViolations: number;
  journalMode: string;
  pageCount: number;
  pageSizeBytes: number;
}

interface MaintenanceSummary {
  marketReclaimed: number;
  expiredItemsPruned: number;
  expiredGiftsPruned: number;
  staleQmarkPruned: number;
  walCheckpointed: number | null;
}

export class GameDatabase {
  public readonly db: Database;
  public readonly hashOptions: { algorithm: "argon2id"; memoryCost: number; timeCost: number };
  private readonly isMemory: boolean;
  private readonly starterLucci: number;
  private readonly starterCash: number;
  private readonly expPerLevel: number;
  private readonly starterItems: ReadonlyArray<{ itemId: number; quantity: number }>;
  private readonly welcomeCoupon: { code: string; itemId: number; quantity: number; days: number; maxUses: number };
  private dummyHashPromise: Promise<string> | null = null;
  private readonly dbPathForPerms: string | null;

  constructor(dbPath: string, opts?: GameDatabaseOptions) {
    this.isMemory = dbPath === ":memory:";
    const memoryCost = clampInt(opts?.argon2MemoryKb, ARGON2_HASH_OPTIONS.memoryCost, 4096, 1_048_576);
    const timeCost = clampInt(opts?.argon2TimeCost, ARGON2_HASH_OPTIONS.timeCost, 1, 20);
    this.hashOptions = { algorithm: "argon2id", memoryCost, timeCost };
    this.starterLucci = clampInt(opts?.starterLucci, 50_000, 0, MAX_U32);
    this.starterCash = clampInt(opts?.starterCash, 10_000, 0, MAX_U32);
    this.expPerLevel = clampInt(opts?.expPerLevel, 1_000, 100, 1_000_000);
    const rawCode = typeof opts?.welcomeCoupon?.code === "string" ? opts.welcomeCoupon.code.trim() : "";
    const safeCode =
      rawCode.length > 0 && rawCode.length <= 64 && !/[\x00-\x20\x7f]/.test(rawCode) ? rawCode : "WELCOME2026";
    this.welcomeCoupon = {
      code: safeCode,
      itemId: clampInt(opts?.welcomeCoupon?.itemId, 1001, 1, MAX_U32),
      quantity: clampInt(opts?.welcomeCoupon?.quantity, 10, 1, MAX_U32),
      days: clampInt(opts?.welcomeCoupon?.days, 0, 0, 36_500),
      maxUses: clampInt(opts?.welcomeCoupon?.maxUses, 10_000, 1, MAX_U32),
    };
    this.starterItems = (opts?.starterItems ?? DEFAULT_STARTER_ITEMS)
      .filter((it) => Number.isFinite(it.itemId) && it.itemId >= 1)
      .map((it) => ({
        itemId: clampInt(it.itemId, 1, 1, MAX_U32),
        quantity: clampInt(it.quantity, 1, 1, 9999),
      }));
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath, { create: true });
    this.dbPathForPerms = dbPath === ":memory:" ? null : dbPath;
    this.tightenPermissions();
    const busyTimeoutMs = clampInt(opts?.busyTimeoutMs, 5000, 100, 60_000);
    this.db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
    // SQLite enforces foreign keys only per connection and defaults to OFF (Bun included).
    // The schema declares 18 REFERENCES clauses (17 ON DELETE CASCADE); without this pragma the
    // cascades are decorative and `deleteAccount` would orphan characters/inventory/listings.
    // guilds.master_id intentionally has no ON DELETE action (deleteAccount pre-checks it).
    this.db.exec("PRAGMA foreign_keys = ON;");
    const schemaPath = join(import.meta.dir, "schema.sql");
    this.db.exec(readFileCappedSync(schemaPath, MAX_TEXT_FILE_BYTES, "database schema").toString("utf8"));
    this.runMigrations();
    if (opts?.seedWelcomeCoupon !== false) {
      this.seedDefaults();
    }
    // Sidecars (-wal/-shm) are created lazily on the first write — i.e. during schema apply.
    // Tighten again after all startup writes so they are owner-only too.
    this.tightenPermissions();
  }

  /** Best-effort owner-only (0600) for the DB file and its WAL/SHM sidecars. */
  private tightenPermissions(): void {
    const base = this.dbPathForPerms;
    if (!base) return;
    // The database holds Argon2id password hashes and cash/Lucci balances; SQLite creates files
    // with the process umask (commonly 0644). Best-effort: Windows maps only the read-only bit,
    // and foreign mounts may reject chmod — a failure must not abort startup.
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        chmodSync(base + suffix, 0o600);
      } catch {
        /* sidecar not created yet / filesystem does not support chmod */
      }
    }
  }

  private hasColumn(table: string, column: string): boolean {
    // table names are interpolated into PRAGMA; only allow simple SQL identifiers (defense in depth —
    // all current callers pass hardcoded literals, but the guard kills the maintenance-trap class).
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) {
      throw new RangeError(`hasColumn: unsafe table identifier: ${JSON.stringify(table)}`);
    }
    const cols = this.db.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return cols.some((c) => c.name === column);
  }

  private runMigrations(): void {
    if (!this.hasColumn("accounts", "is_gm")) {
      this.db.exec("ALTER TABLE accounts ADD COLUMN is_gm INTEGER NOT NULL DEFAULT 0;");
    }
    if (!this.hasColumn("guilds", "member_limit")) {
      this.db.exec("ALTER TABLE guilds ADD COLUMN member_limit INTEGER NOT NULL DEFAULT 50;");
    }
    if (!this.hasColumn("market_listings", "item_expire_ms")) {
      this.db.exec("ALTER TABLE market_listings ADD COLUMN item_expire_ms INTEGER NOT NULL DEFAULT 0;");
    }
    if (!this.hasColumn("gifts", "expire_at")) {
      this.db.exec("ALTER TABLE gifts ADD COLUMN expire_at INTEGER NOT NULL DEFAULT 0;");
    }
    // Create after the column migration so pre-Phase-33 DB files upgrade cleanly.
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_gifts_claimed_expire ON gifts(claimed, expire_at);");
    // Leaderboard / global guild rank covering indexes (idempotent migration for legacy DB files).
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_characters_exp_wins ON characters(exp DESC, wins DESC, id ASC);");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_guilds_points ON guilds(points DESC, id ASC);");
    if (!this.hasColumn("market_listings", "custom_text")) {
      this.db.exec("ALTER TABLE market_listings ADD COLUMN custom_text TEXT NOT NULL DEFAULT '';");
    }
    if (!this.hasColumn("guild_posts", "author_char_id")) {
      this.db.exec("ALTER TABLE guild_posts ADD COLUMN author_char_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!this.hasColumn("coupons", "expires_at")) {
      this.db.exec("ALTER TABLE coupons ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0;");
    }
    if (!this.hasColumn("gifts", "sender_char_id")) {
      this.db.exec("ALTER TABLE gifts ADD COLUMN sender_char_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!this.hasColumn("memos", "from_char_id")) {
      this.db.exec("ALTER TABLE memos ADD COLUMN from_char_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!this.hasColumn("reports", "target_char_id")) {
      this.db.exec("ALTER TABLE reports ADD COLUMN target_char_id INTEGER NOT NULL DEFAULT 0;");
    }
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_reports_target_char_id ON reports(target_char_id);");
    // FK-cascade support (#121): guarded by hasColumn because the oldest supported legacy
    // reports table (Phase-0 shape) predates the reporter_id column; schema.sql executes
    // before this, so the index cannot live there. Fresh/current DBs build it at every boot.
    if (this.hasColumn("reports", "reporter_id")) {
      this.db.exec("CREATE INDEX IF NOT EXISTS idx_reports_reporter_id ON reports(reporter_id);");
    }
    // One-time migration from legacy equip_slot=0 (unequipped) to 255 (0xFF = CA.exe unequipped sentinel),
    // freeing slot 0 so all 24 equipment slots (0..23) work properly.
    const meta = this.db
      .query("SELECT value FROM schema_meta WHERE key = 'equip_slot_v2'")
      .get() as { value: string } | null;
    if (!meta) {
      this.db.transaction(() => {
        this.db.query("UPDATE inventory SET equip_slot = 255 WHERE equip_slot = 0").run();
        this.db.query("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('equip_slot_v2', '1')").run();
      })();
    }
    const verRow = this.db
      .query("SELECT value FROM schema_meta WHERE key = 'schema_version'")
      .get() as { value: string } | null;
    const curVer = verRow ? Number.parseInt(verRow.value, 10) : 0;
    if (!Number.isInteger(curVer) || curVer < SCHEMA_VERSION) {
      this.db
        .query("INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('schema_version', ?)")
        .run(String(SCHEMA_VERSION));
    }
  }

  /** Return the recorded `schema_version` integer from `schema_meta` (0 if unset). */
  public getSchemaVersion(): number {
    const row = this.db
      .query("SELECT value FROM schema_meta WHERE key = 'schema_version'")
      .get() as { value: string } | null;
    const parsed = row ? Number.parseInt(row.value, 10) : 0;
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
  }

  /** Best-effort WAL checkpoint (no-op for `:memory:`). Returns busy/log/checkpointed frames when available. */
  public checkpointWal(mode: "PASSIVE" | "TRUNCATE" = "PASSIVE"): {
    busy: number;
    log: number;
    checkpointed: number;
  } | null {
    if (this.isMemory) return null;
    const sql = mode === "TRUNCATE" ? "PRAGMA wal_checkpoint(TRUNCATE)" : "PRAGMA wal_checkpoint(PASSIVE)";
    const row = this.db.query(sql).get() as { busy?: number; log?: number; checkpointed?: number } | null;
    if (!row) return null;
    return {
      busy: row.busy ?? 0,
      log: row.log ?? 0,
      checkpointed: row.checkpointed ?? 0,
    };
  }

  /** Run SQLite integrity_check + foreign_key_check + storage stats (safe online in WAL mode). */
  public checkIntegrity(): DbIntegrityReport {
    const intRows = this.db.query("PRAGMA integrity_check").all() as Array<{ integrity_check: string }>;
    const integrity = intRows.map((r) => r.integrity_check);
    const fkRows = this.db.query("PRAGMA foreign_key_check").all();
    const jmRow = this.db.query("PRAGMA journal_mode").get() as { journal_mode?: string } | null;
    const pcRow = this.db.query("PRAGMA page_count").get() as { page_count?: number } | null;
    const psRow = this.db.query("PRAGMA page_size").get() as { page_size?: number } | null;
    const ok = integrity.length === 1 && integrity[0] === "ok" && fkRows.length === 0;
    return {
      ok,
      integrity,
      foreignKeyViolations: fkRows.length,
      journalMode: String(jmRow?.journal_mode ?? "unknown"),
      pageCount: Number(pcRow?.page_count ?? 0),
      pageSizeBytes: Number(psRow?.page_size ?? 0),
    };
  }

  /**
   * Create a consistent, compacted standalone SQLite snapshot using `VACUUM INTO ?`
   * (safe while the server is actively writing in WAL mode). Refuses to overwrite existing files.
   */
  public backupTo(destPath: string): { path: string; sizeBytes: number } {
    const trimmed = destPath.trim();
    if (!trimmed || trimmed === ":memory:" || /[\x00-\x1f\x7f]/.test(trimmed)) {
      throw new Error(`Invalid backup destination path: ${destPath}`);
    }
    const absPath = resolve(trimmed);
    if (existsSync(absPath)) {
      throw new Error(`Backup destination already exists (refusing to overwrite): ${absPath}`);
    }
    mkdirSync(dirname(absPath), { recursive: true });
    this.db.query("VACUUM INTO ?").run(absPath);
    return { path: absPath, sizeBytes: statSync(absPath).size };
  }

  /** Run a combined online maintenance sweep and also report affected character IDs for live inventory/title sync. */
  public runMaintenanceWithAffected(
    now = Date.now(),
    twTzOffsetMs = TW_TZ_OFFSET_MS,
    stackableItemIds?: ReadonlySet<number>,
  ): {
    summary: MaintenanceSummary;
    reclaimedSellerIds: number[];
    reclaimedItemsBySeller: Map<number, number[]>;
    prunedInventoryCharIds: number[];
  } {
    const reclaimed = this.reclaimExpiredMarketListingsDetailed(now, stackableItemIds, 10);
    const prunedInv = this.pruneExpiredInventoryDetailed(now);
    const expiredGiftsPruned = this.pruneExpiredGifts(now);
    const safeTz = Number.isFinite(twTzOffsetMs) ? Math.trunc(twTzOffsetMs) : TW_TZ_OFFSET_MS;
    const twDay = Number.isFinite(now) ? Math.floor((Math.trunc(now) + safeTz) / 86_400_000) : Number.NaN;
    const staleQmarkPruned = this.pruneStaleQmarkDaily(twDay);
    let walCheckpointed: number | null = null;
    try {
      const cp = this.checkpointWal("PASSIVE");
      walCheckpointed = cp ? cp.checkpointed : null;
    } catch {
      walCheckpointed = null;
    }
    return {
      summary: {
        marketReclaimed: reclaimed.count,
        expiredItemsPruned: prunedInv.count,
        expiredGiftsPruned,
        staleQmarkPruned,
        walCheckpointed,
      },
      reclaimedSellerIds: reclaimed.sellerIds,
      reclaimedItemsBySeller: reclaimed.itemsBySeller,
      prunedInventoryCharIds: prunedInv.charIds,
    };
  }

  /** Run a combined online maintenance sweep (reclaim expired market, prune expired items/gifts/qmark, passive WAL checkpoint). */
  public runMaintenance(
    now = Date.now(),
    twTzOffsetMs = TW_TZ_OFFSET_MS,
    stackableItemIds?: ReadonlySet<number>,
  ): MaintenanceSummary {
    return this.runMaintenanceWithAffected(now, twTzOffsetMs, stackableItemIds).summary;
  }

  public close(): void {
    try {
      this.checkpointWal("PASSIVE");
    } catch {
      // ignore if read-only or locked during shutdown
    }
    this.db.close(false);
  }

  private seedDefaults(): void {
    // Seed the configured welcome coupon code (default WELCOME2026) when seedWelcomeCoupon is enabled.
    const wc = this.welcomeCoupon;
    this.db
      .query(
        `INSERT OR IGNORE INTO coupons (code, item_id, quantity, days, max_uses, used_count)
         VALUES (?, ?, ?, ?, ?, 0)`,
      )
      .run(wc.code, wc.itemId, wc.quantity, wc.days, wc.maxUses);
  }

  // ---- Accounts & Auth ----

  public findAccountByUsername(username: string): AccountRow | null {
    return (
      (this.db.query("SELECT * FROM accounts WHERE username = ?").get(username) as AccountRow | null) ?? null
    );
  }

  public isNicknameTaken(nickname: string): boolean {
    const row = this.db.query("SELECT 1 FROM characters WHERE nickname = ?").get(nickname);
    return row !== null;
  }

  private allocateUniqueNickname(base: string, accountId: number): string {
    const clean = base.trim().slice(0, TW34_NAME_MAX) || `user${accountId}`;
    if (!this.isNicknameTaken(clean)) return clean;
    for (let attempt = 0; attempt < 32; attempt++) {
      const suffix = attempt === 0 ? `_${accountId}` : `_${accountId}_${attempt}`;
      const cand = `${clean.slice(0, Math.max(1, 24 - suffix.length))}${suffix}`;
      if (!this.isNicknameTaken(cand)) return cand;
    }
    // Final fallback previously returned an *unverified* candidate (which could hit the UNIQUE
    // index with an opaque constraint error, or worse, pollute the pool with near-misses).
    // Now draw bounded random candidates (CSPRNG, no clock dependence) and verify each one.
    for (let attempt = 0; attempt < 16; attempt++) {
      const rand = crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36).padStart(7, "0").slice(-7);
      const cand = `u${accountId}_${rand}`.slice(0, TW34_NAME_MAX);
      if (!this.isNicknameTaken(cand)) return cand;
    }
    throw new Error(`Unable to allocate a unique nickname for account #${accountId}`);
  }

  public async createAccount(
    username: string,
    password: string,
    nickname = username,
    gender = 0,
  ): Promise<{ account: AccountRow; character: CharacterRow }> {
    const now = Date.now();
    const hash = await Bun.password.hash(password, this.hashOptions);
    return this.db.transaction(() => {
      const insertAcc = this.db.query(
        "INSERT INTO accounts (username, password_hash, cash_balance, is_gm, created_at) VALUES (?, ?, ?, 0, ?)",
      );
      const accRes = insertAcc.run(username, hash, this.starterCash, now);
      const accountId = Number(accRes.lastInsertRowid);

      const uniqueNick = this.allocateUniqueNickname(nickname, accountId);
      const insertChar = this.db.query(
        `INSERT INTO characters (account_id, slot_index, nickname, gender, level, exp, lucci)
         VALUES (?, 0, ?, ?, 1, 0, ?)`,
      );
      const charRes = insertChar.run(accountId, uniqueNick, clampInt(gender, 0, 0, 2), this.starterLucci);
      const charId = Number(charRes.lastInsertRowid);

      // Starter items (default: needle x20, shield x10, dart x10; equip_slot = 255 = unequipped)
      if (this.starterItems.length > 0) {
        const addInv = this.db.query(
          "INSERT INTO inventory (char_id, item_id, equip_slot, quantity, custom_text, expire_ms, flags) VALUES (?, ?, 255, ?, '', 0, 0)",
        );
        for (const it of this.starterItems) {
          addInv.run(charId, it.itemId, it.quantity);
        }
      }

      const account = this.db.query("SELECT * FROM accounts WHERE id = ?").get(accountId) as AccountRow;
      const character = this.db.query("SELECT * FROM characters WHERE id = ?").get(charId) as CharacterRow;
      return { account, character };
    })();
  }

  private getDummyPasswordHash(): Promise<string> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = Bun.password.hash("bnb-tw34-dummy-timing-guard", this.hashOptions);
    }
    return this.dummyHashPromise;
  }

  public async verifyLogin(
    username: string,
    password: string,
    autoRegister: boolean,
  ): Promise<
    | { ok: true; account: AccountRow; character: CharacterRow; created?: true }
    | { ok: false; code: "not_found" | "wrong_password" | "banned"; banUntil?: number }
  > {
    let existing = this.findAccountByUsername(username);
    if (!existing) {
      if (!autoRegister) {
        // Equalize Argon2id verify latency on missing usernames to avoid timing enumeration.
        await Bun.password.verify(password, await this.getDummyPasswordHash());
        return { ok: false, code: "not_found" };
      }
      try {
        const created = await this.createAccount(username, password, username, 0);
        return { ok: true, ...created, created: true };
      } catch (err) {
        // Handle concurrent auto-register TOCTOU race across async Argon2id hashing.
        const raced = this.findAccountByUsername(username);
        if (!raced) throw err;
        existing = raced;
      }
    }
    const valid = await Bun.password.verify(password, existing.password_hash);
    if (!valid) return { ok: false, code: "wrong_password" };
    if (existing.ban_until !== null && existing.ban_until > Date.now()) {
      return { ok: false, code: "banned", banUntil: existing.ban_until };
    }

    let character = this.getPrimaryCharacter(existing.id);
    if (!character) {
      const nick = this.allocateUniqueNickname(username, existing.id);
      this.db
        .query("INSERT INTO characters (account_id, slot_index, nickname, gender, lucci) VALUES (?, 0, ?, 0, ?)")
        .run(existing.id, nick, this.starterLucci);
      character = this.getPrimaryCharacter(existing.id);
      if (!character) {
        throw new Error(`Failed to initialize primary character for account #${existing.id}`);
      }
    }
    return { ok: true, account: existing, character };
  }

  public getAccountById(id: number): AccountRow | null {
    if (!Number.isInteger(id) || id <= 0) return null;
    return (this.db.query("SELECT * FROM accounts WHERE id = ?").get(id) as AccountRow | null) ?? null;
  }

  public setAccountGm(accountId: number, isGm: boolean): void {
    if (!isPosInt(accountId)) return;
    const val = isGm ? 1 : 0;
    this.db.query("UPDATE accounts SET is_gm = ? WHERE id = ? AND is_gm != ?").run(val, accountId, val);
  }

  /** Set (`epochMs`) or clear (`null`) `accounts.ban_until` for `accountId` (skips redundant WAL write when unchanged). Returns true if the account exists. */
  public setAccountBan(accountId: number, banUntil: number | null): boolean {
    if (!isPosInt(accountId)) return false;
    const row = this.db.query("SELECT ban_until FROM accounts WHERE id = ?").get(accountId) as {
      ban_until: number | null;
    } | null;
    if (!row) return false;
    const cleanUntil =
      banUntil === null
        ? null
        : Number.isFinite(banUntil)
          ? Math.max(0, Math.trunc(banUntil))
          : PERMANENT_BAN_SENTINEL_MS;
    if (row.ban_until !== cleanUntil) {
      this.db.query("UPDATE accounts SET ban_until = ? WHERE id = ?").run(cleanUntil, accountId);
    }
    return true;
  }

  public adjustCash(accountId: number, delta: number): number {
    if (!isPosInt(accountId)) return 0;
    if (Number.isFinite(delta)) {
      const safeDelta = clampInt(delta, 0, -MAX_U32, MAX_U32);
      if (safeDelta !== 0) {
        this.db
          .query("UPDATE accounts SET cash_balance = MIN(?, MAX(0, cash_balance + ?)) WHERE id = ?")
          .run(MAX_U32, safeDelta, accountId);
      }
    }
    const row = this.db.query("SELECT cash_balance FROM accounts WHERE id = ?").get(accountId) as {
      cash_balance: number;
    } | null;
    return row?.cash_balance ?? 0;
  }

  // ---- Characters ----

  public getPrimaryCharacter(accountId: number): CharacterRow | null {
    if (!isPosInt(accountId)) return null;
    return (
      (this.db
        .query("SELECT * FROM characters WHERE account_id = ? ORDER BY slot_index ASC LIMIT 1")
        .get(accountId) as CharacterRow | null) ?? null
    );
  }

  public getCharacterById(charId: number): CharacterRow | null {
    if (!Number.isInteger(charId) || charId <= 0) return null;
    return (this.db.query("SELECT * FROM characters WHERE id = ?").get(charId) as CharacterRow | null) ?? null;
  }

  public getCharacterByNickname(nickname: string): CharacterRow | null {
    return (
      (this.db.query("SELECT * FROM characters WHERE nickname = ?").get(nickname) as CharacterRow | null) ?? null
    );
  }

  /** Return top-ranked characters ordered by EXP/wins (used by C->S 299 -> S->C 240 3-slot podium). */
  public getTopCharacters(limit = 3): CharacterRow[] {
    const safeLimit = clampInt(limit, 3, 1, 100);
    return this.db
      .query("SELECT * FROM characters ORDER BY exp DESC, wins DESC, id ASC LIMIT ?")
      .all(safeLimit) as CharacterRow[];
  }

  public getGuildName(guildId: number): string {
    if (!Number.isInteger(guildId) || guildId <= 0) return "";
    const row = this.db.query("SELECT name FROM guilds WHERE id = ?").get(guildId) as { name: string } | null;
    return row?.name ?? "";
  }

  /** Create a short-lived per-snapshot cached guild-name lookup (skips `guildId <= 0`). */
  public createGuildNameLookup(): (guildId: number) => string {
    const cache = new Map<number, string>();
    return (guildId: number): string => {
      if (!Number.isInteger(guildId) || guildId <= 0) return "";
      let name = cache.get(guildId);
      if (name === undefined) {
        name = this.getGuildName(guildId);
        cache.set(guildId, name);
      }
      return name;
    };
  }

  public updateCharacterCharId(charId: number, selectedChar: number): void {
    if (!isPosInt(charId)) return;
    if (!Number.isFinite(selectedChar)) return;
    const safeChar = clampInt(selectedChar, 0, 0, 0xff);
    this.db.query("UPDATE characters SET char_id = ? WHERE id = ? AND char_id != ?").run(safeChar, charId, safeChar);
  }

  public updateCharacterProfile(
    charId: number,
    fields: { gender?: number; region?: string; email?: string; intro?: string; customTitle?: string; titleStyle?: number },
  ): void {
    if (!isPosInt(charId)) return;
    const cur = this.getCharacterById(charId);
    if (!cur) return;
    const nextGender = clampInt(fields.gender, cur.gender, 0, 2);
    const nextRegion = fields.region ?? cur.region;
    const nextEmail = fields.email ?? cur.email;
    const nextIntro = fields.intro ?? cur.intro;
    const nextCustomTitle = fields.customTitle ?? cur.custom_title;
    const nextTitleStyle = clampInt(fields.titleStyle, cur.title_style, 0, MAX_U32);
    if (
      nextGender === cur.gender &&
      nextRegion === cur.region &&
      nextEmail === cur.email &&
      nextIntro === cur.intro &&
      nextCustomTitle === cur.custom_title &&
      nextTitleStyle === cur.title_style
    ) {
      return;
    }
    this.db
      .query(
        `UPDATE characters SET gender = ?, region = ?, email = ?, intro = ?, custom_title = ?, title_style = ? WHERE id = ?`,
      )
      .run(nextGender, nextRegion, nextEmail, nextIntro, nextCustomTitle, nextTitleStyle, charId);
  }

  public updateCharacterStatusFlag(charId: number, flag: number): void {
    if (!isPosInt(charId)) return;
    if (!Number.isFinite(flag)) return;
    const safeFlag = clampInt(flag, 0, 0, 0xff);
    this.db
      .query("UPDATE characters SET status_flag = ? WHERE id = ? AND status_flag != ?")
      .run(safeFlag, charId, safeFlag);
  }

  public adjustLucci(charId: number, delta: number): number {
    if (!isPosInt(charId)) return 0;
    if (Number.isFinite(delta)) {
      const safeDelta = clampInt(delta, 0, -MAX_U32, MAX_U32);
      if (safeDelta !== 0) {
        this.db
          .query("UPDATE characters SET lucci = MIN(?, MAX(0, lucci + ?)) WHERE id = ?")
          .run(MAX_U32, safeDelta, charId);
      }
    }
    const row = this.db.query("SELECT lucci FROM characters WHERE id = ?").get(charId) as {
      lucci: number;
    } | null;
    return row?.lucci ?? 0;
  }

  /** Add non-negative EXP and raise level monotonically (never demoting admin-adjusted levels). */
  public addCharacterExp(charId: number, gainedExp: number): { exp: number; level: number } | null {
    if (!isPosInt(charId)) return null;
    const cur = this.getCharacterById(charId);
    if (!cur) return null;
    const safeGain = clampInt(gainedExp, 0, 0, MAX_U32);
    const newExp = Math.min(MAX_U32, Math.max(0, cur.exp + safeGain));
    const computedLevel = Math.min(999, Math.floor(newExp / this.expPerLevel) + 1);
    const newLevel = Math.max(cur.level, computedLevel);
    if (newExp !== cur.exp || newLevel !== cur.level) {
      this.db.query("UPDATE characters SET exp = ?, level = ? WHERE id = ?").run(newExp, newLevel, charId);
    }
    return { exp: newExp, level: newLevel };
  }

  public applyMatchReward(
    charId: number,
    outcome: "win" | "loss" | "draw",
    gainedExp: number,
    gainedLucci: number,
    kills: number,
    gainedPoints = 0,
  ): { character: CharacterRow; leveledUp: boolean } | null {
    if (!isPosInt(charId)) return null;
    return this.db.transaction(() => {
      const cur = this.getCharacterById(charId);
      if (!cur) return null;
      const safeExp = clampInt(gainedExp, 0, 0, MAX_U32);
      const safeLucci = clampInt(gainedLucci, 0, 0, MAX_U32);
      const safeKills = clampInt(kills, 0, 0, MAX_U32);
      const safePoints = clampInt(gainedPoints, 0, 0, MAX_U32);
      const newExp = Math.min(MAX_U32, Math.max(0, cur.exp + safeExp));
      const computedLevel = Math.min(999, Math.floor(newExp / this.expPerLevel) + 1);
      // Never demote an admin-adjusted or pre-existing higher level.
      const newLevel = Math.max(cur.level, computedLevel);
      const leveledUp = newLevel > cur.level;
      const winInc = outcome === "win" ? 1 : 0;
      const lossInc = outcome === "loss" ? 1 : 0;
      const drawInc = outcome === "draw" ? 1 : 0;
      const newLucci = Math.min(MAX_U32, Math.max(0, cur.lucci + safeLucci));
      this.db
        .query(
          `UPDATE characters
           SET exp = ?, level = ?, lucci = ?,
               wins = MIN(?, wins + ?), losses = MIN(?, losses + ?),
               draws = MIN(?, draws + ?), kills = MIN(?, kills + ?),
               points = MIN(?, points + ?)
           WHERE id = ?`,
        )
        .run(
          newExp,
          newLevel,
          newLucci,
          MAX_U32,
          winInc,
          MAX_U32,
          lossInc,
          MAX_U32,
          drawInc,
          MAX_U32,
          safeKills,
          MAX_U32,
          safePoints,
          charId,
        );
      const updated = this.getCharacterById(charId);
      return updated ? { character: updated, leveledUp } : null;
    })();
  }

  // ---- Inventory & Macros ----

  public getInventory(charId: number, opts?: { excludeExpired?: boolean; now?: number }): InventoryRow[] {
    if (!isPosInt(charId)) return [];
    if (opts?.excludeExpired) {
      const safeNow = Number.isFinite(opts.now) ? Math.trunc(opts.now!) : Date.now();
      return this.db
        .query(
          "SELECT * FROM inventory WHERE char_id = ? AND (expire_ms = 0 OR expire_ms > ?) ORDER BY uid ASC LIMIT 5000",
        )
        .all(charId, safeNow) as InventoryRow[];
    }
    return this.db
      .query("SELECT * FROM inventory WHERE char_id = ? ORDER BY uid ASC LIMIT 5000")
      .all(charId) as InventoryRow[];
  }

  /** Return non-expired equipped inventory rows (`0 <= equip_slot < 255`) without loading unequipped items. */
  public getEquippedInventory(charId: number, now = Date.now()): InventoryRow[] {
    if (!isPosInt(charId)) return [];
    const safeNow = Number.isFinite(now) ? Math.trunc(now) : Date.now();
    return this.db
      .query(
        `SELECT * FROM inventory
         WHERE char_id = ? AND equip_slot >= 0 AND equip_slot < 255 AND (expire_ms = 0 OR expire_ms > ?)
         ORDER BY uid ASC
         LIMIT 256`,
      )
      .all(charId, safeNow) as InventoryRow[];
  }

  public countInventoryItems(charId: number): number {
    const row = this.db.query("SELECT COUNT(*) AS c FROM inventory WHERE char_id = ?").get(charId) as { c: number };
    return row.c;
  }

  public getInventoryItem(charId: number, uid: number): InventoryRow | null {
    if (!Number.isInteger(charId) || charId <= 0 || !Number.isInteger(uid) || uid <= 0) return null;
    return (
      (this.db
        .query("SELECT * FROM inventory WHERE char_id = ? AND uid = ?")
        .get(charId, uid) as InventoryRow | null) ?? null
    );
  }

  /** Return up to `limit` unequipped, non-expired rows matching `(char_id, item_id)` via `idx_inventory_char_item`. */
  public listUnequippedInventoryByItemId(
    charId: number,
    itemId: number,
    now = Date.now(),
    limit = 20,
  ): InventoryRow[] {
    if (!isPosInt(charId) || !isPosInt(itemId)) return [];
    const safeNow = Number.isFinite(now) ? Math.trunc(now) : Date.now();
    const safeLimit = clampInt(limit, 20, 1, 5_000);
    return this.db
      .query(
        `SELECT * FROM inventory
         WHERE char_id = ? AND item_id = ?
           AND (equip_slot < 0 OR equip_slot >= 255)
           AND (expire_ms <= 0 OR expire_ms > ?)
         ORDER BY uid ASC
         LIMIT ?`,
      )
      .all(charId, itemId, safeNow, safeLimit) as InventoryRow[];
  }

  public getInventoryByItemId(charId: number, itemId: number, now = Date.now()): InventoryRow | null {
    if (!isPosInt(charId) || !isPosInt(itemId)) return null;
    const safeNow = Number.isFinite(now) ? Math.trunc(now) : Date.now();
    return (
      (this.db
        .query(
          `SELECT * FROM inventory
           WHERE char_id = ? AND item_id = ?
           ORDER BY CASE WHEN expire_ms = 0 OR expire_ms > ? THEN 0 ELSE 1 END ASC, uid ASC
           LIMIT 1`,
        )
        .get(charId, itemId, safeNow) as InventoryRow | null) ?? null
    );
  }

  /**
   * Resolve an inventory row by catalog `item_id` first, then DB `uid`.
   * CA.exe's 200-byte CInventory entry stores `item_id` at byte `+0` (used by sub_6000F5,
   * sub_6047F4, sub_604DAE, sub_606E15), while older clients/tests pass `uid`.
   * Checking `item_id` first prevents long-running DB `uid`s (>= 1001) from colliding with `item_id`s.
   */
  public resolveInventoryItem(charId: number, idOrItemId: number, now = Date.now()): InventoryRow | null {
    if (!isPosInt(charId)) return null;
    if (!Number.isInteger(idOrItemId) || idOrItemId <= 0) return null;
    return this.getInventoryByItemId(charId, idOrItemId, now) ?? this.getInventoryItem(charId, idOrItemId);
  }

  /**
   * Prefer an unequipped (`equip_slot = 255`) stack matching `item_id` (unexpired first, lowest `uid` first).
   * Prevents delete/sell/market/exchange actions from hitting an equipped copy when a duplicate unequipped copy exists.
   */
  public getUnequippedInventoryByItemId(charId: number, itemId: number, now = Date.now()): InventoryRow | null {
    if (!isPosInt(charId) || !isPosInt(itemId)) return null;
    const safeNow = Number.isFinite(now) ? Math.trunc(now) : Date.now();
    return (
      (this.db
        .query(
          `SELECT * FROM inventory
           WHERE char_id = ? AND item_id = ? AND equip_slot = 255
           ORDER BY CASE WHEN expire_ms = 0 OR expire_ms > ? THEN 0 ELSE 1 END ASC, uid ASC
           LIMIT 1`,
        )
        .get(charId, itemId, safeNow) as InventoryRow | null) ?? null
    );
  }

  /**
   * Resolve a currently equipped (`0..254`) inventory row by `item_id` first, then `uid`.
   * Ensures C->S 277 unequip (`rawSlot = 0xFF`) targets the equipped copy when duplicate stacks exist.
   */
  public resolveEquippedInventoryItem(charId: number, idOrItemId: number): InventoryRow | null {
    if (!isPosInt(charId)) return null;
    if (!Number.isInteger(idOrItemId) || idOrItemId <= 0) return null;
    const byItem = this.db
      .query(
        `SELECT * FROM inventory
         WHERE char_id = ? AND item_id = ? AND equip_slot >= 0 AND equip_slot < 255
         ORDER BY uid ASC
         LIMIT 1`,
      )
      .get(charId, idOrItemId) as InventoryRow | null;
    if (byItem) return byItem;
    const byUid = this.getInventoryItem(charId, idOrItemId);
    return byUid && isInventoryEquipped(byUid) ? byUid : null;
  }

  public addInventoryItem(
    charId: number,
    itemId: number,
    quantity = 1,
    expireMs = 0,
    customText = "",
    equipSlot = 0xff,
  ): InventoryRow {
    if (!isPosInt(charId)) throw new RangeError(`Invalid charId: ${charId}`);
    const safeItemId = clampInt(itemId, 0, 0, MAX_U32);
    const safeEquipSlot = Number.isInteger(equipSlot) && equipSlot >= 0 && equipSlot <= 0xff ? equipSlot : 0xff;
    const safeQty = clampInt(quantity, 1, 1, MAX_U32);
    const safeExpire = Number.isFinite(expireMs) ? Math.max(0, Math.trunc(expireMs)) : 0;
    const res = this.db
      .query(
        `INSERT INTO inventory (char_id, item_id, equip_slot, quantity, custom_text, expire_ms, flags)
         VALUES (?, ?, ?, ?, ?, ?, 0)`,
      )
      .run(charId, safeItemId, safeEquipSlot, safeQty, customText, safeExpire);
    return this.db
      .query("SELECT * FROM inventory WHERE uid = ?")
      .get(Number(res.lastInsertRowid)) as InventoryRow;
  }

  /**
   * Add an inventory grant, optionally merging into an existing permanent (`expire_ms = 0`),
   * unequipped (`equip_slot = 255`), empty-`custom_text` stack when `allowStack` is true and
   * `existing.quantity + quantity <= MAX_U32`. Falls back to inserting a new row otherwise.
   */
  public addOrStackInventoryItem(
    charId: number,
    itemId: number,
    quantity = 1,
    expireMs = 0,
    customText = "",
    equipSlot = 0xff,
    allowStack = false,
  ): InventoryRow {
    if (!isPosInt(charId)) throw new RangeError(`Invalid charId: ${charId}`);
    const safeItemId = clampInt(itemId, 0, 0, MAX_U32);
    const safeEquipSlot = Number.isInteger(equipSlot) && equipSlot >= 0 && equipSlot <= 0xff ? equipSlot : 0xff;
    const safeQty = clampInt(quantity, 1, 1, MAX_U32);
    const safeExpire = Number.isFinite(expireMs) ? Math.max(0, Math.trunc(expireMs)) : 0;
    if (allowStack && safeExpire === 0 && customText === "" && safeEquipSlot === 0xff) {
      const maxExisting = MAX_U32 - safeQty;
      const existing = this.db
        .query(
          `SELECT uid FROM inventory
           WHERE char_id = ? AND item_id = ? AND equip_slot = 255 AND expire_ms = 0 AND custom_text = '' AND quantity <= ?
           ORDER BY uid ASC LIMIT 1`,
        )
        .get(charId, safeItemId, maxExisting) as { uid: number } | null;
      if (existing) {
        this.db
          .query("UPDATE inventory SET quantity = quantity + ? WHERE char_id = ? AND uid = ?")
          .run(safeQty, charId, existing.uid);
        return this.db
          .query("SELECT * FROM inventory WHERE uid = ?")
          .get(existing.uid) as InventoryRow;
      }
    }
    return this.addInventoryItem(charId, safeItemId, safeQty, safeExpire, customText, safeEquipSlot);
  }

  /**
   * Compute exact net new `inventory` rows required to grant `grants` to `charId`, accounting for
   * stackable permanent unequipped empty-`custom_text` merges (both against DB rows and intra-batch).
   */
  public countNewInventorySlotsNeeded(
    charId: number,
    grants: ReadonlyArray<{ itemId: number; quantity: number; expireMs?: number; customText?: string }>,
    stackableItemIds?: ReadonlySet<number>,
  ): number {
    if (!isPosInt(charId)) return 0;
    if (!stackableItemIds || stackableItemIds.size === 0) return grants.length;
    const simStacks = new Map<number, number[]>();
    let newRows = 0;
    for (const g of grants) {
      const safeItemId = clampInt(g.itemId, 0, 0, MAX_U32);
      const safeQty = clampInt(g.quantity, 1, 1, MAX_U32);
      const safeExp = g.expireMs !== undefined && Number.isFinite(g.expireMs) ? Math.max(0, Math.trunc(g.expireMs)) : 0;
      const customText = g.customText ?? "";
      if (safeExp !== 0 || customText !== "" || !stackableItemIds.has(safeItemId)) {
        newRows++;
        continue;
      }
      let qtys = simStacks.get(safeItemId);
      if (!qtys) {
        const rows = this.db
          .query(
            `SELECT quantity FROM inventory
             WHERE char_id = ? AND item_id = ? AND equip_slot = 255 AND expire_ms = 0 AND custom_text = '' AND quantity < ?
             ORDER BY uid ASC LIMIT 256`,
          )
          .all(charId, safeItemId, MAX_U32) as Array<{ quantity: number }>;
        qtys = rows.map((r) => r.quantity);
        simStacks.set(safeItemId, qtys);
      }
      const idx = qtys.findIndex((q) => q + safeQty <= MAX_U32);
      if (idx >= 0) {
        qtys[idx] = qtys[idx]! + safeQty;
      } else {
        qtys.push(safeQty);
        newRows++;
      }
    }
    return newRows;
  }

  public deleteInventoryItem(charId: number, uid: number): boolean {
    if (!isPosInt(charId) || !isPosInt(uid)) return false;
    const res = this.db.query("DELETE FROM inventory WHERE char_id = ? AND uid = ?").run(charId, uid);
    return res.changes > 0;
  }

  /**
   * Consume exactly 1 unit from an inventory row: decrements `quantity` when `quantity > 1`,
   * otherwise deletes the row. Returns `true` iff a matching row belonging to `charId` was updated/deleted.
   */
  public consumeOneInventoryItem(charId: number, uid: number): boolean {
    if (!isPosInt(charId) || !isPosInt(uid)) return false;
    return this.consumeInventoryQuantity(charId, uid, 1) > 0;
  }

  /** Atomically consume up to `count` units from a single inventory stack (deleting it when depleted). */
  public consumeInventoryQuantity(charId: number, uid: number, count: number): number {
    if (!isPosInt(charId) || !isPosInt(uid)) return 0;
    if (!Number.isInteger(count) || count <= 0) return 0;
    return this.db.transaction((): number => {
      const row = this.db
        .query("SELECT quantity FROM inventory WHERE char_id = ? AND uid = ?")
        .get(charId, uid) as { quantity: number } | null;
      if (!row || row.quantity <= 0) return 0;
      const taken = Math.min(row.quantity, count);
      if (row.quantity > taken) {
        this.db
          .query("UPDATE inventory SET quantity = quantity - ? WHERE char_id = ? AND uid = ?")
          .run(taken, charId, uid);
      } else {
        this.db.query("DELETE FROM inventory WHERE char_id = ? AND uid = ?").run(charId, uid);
      }
      return taken;
    })();
  }

  public updateInventoryEquip(charId: number, uid: number, equipSlot: number): void {
    if (!isPosInt(charId) || !isPosInt(uid)) return;
    if (!Number.isInteger(equipSlot) || equipSlot < 0 || equipSlot > 0xff) return;
    this.db
      .query("UPDATE inventory SET equip_slot = ? WHERE char_id = ? AND uid = ? AND equip_slot != ?")
      .run(equipSlot, charId, uid, equipSlot);
  }

  public clearInventoryEquipSlot(charId: number, equipSlot: number, excludeUid = -1): boolean {
    if (!isPosInt(charId)) return false;
    if (!Number.isInteger(equipSlot) || equipSlot < 0 || equipSlot > 0xff) return false;
    const res = this.db
      .query("UPDATE inventory SET equip_slot = 255 WHERE char_id = ? AND equip_slot = ? AND uid != ?")
      .run(charId, equipSlot, excludeUid);
    return res.changes > 0;
  }

  public updateInventoryExpire(charId: number, uid: number, expireMs: number): boolean {
    if (!isPosInt(charId) || !isPosInt(uid)) return false;
    if (!Number.isFinite(expireMs) || expireMs < 0) return false;
    return (
      this.db
        .query("UPDATE inventory SET expire_ms = ? WHERE uid = ? AND char_id = ?")
        .run(Math.trunc(expireMs), uid, charId).changes > 0
    );
  }

  public updateInventoryText(charId: number, uid: number, text: string): void {
    if (!isPosInt(charId) || !isPosInt(uid)) return;
    this.db
      .query("UPDATE inventory SET custom_text = ? WHERE char_id = ? AND uid = ? AND custom_text != ?")
      .run(text, charId, uid, text);
  }

  public getMacros(charId: number): MacroRow[] {
    if (!isPosInt(charId)) return [];
    const rows = this.db
      .query("SELECT * FROM macros WHERE char_id = ? ORDER BY slot_idx ASC LIMIT 32")
      .all(charId) as MacroRow[];
    const map = new Map(rows.map((r) => [r.slot_idx, r]));
    const full: MacroRow[] = [];
    for (let i = 0; i < 8; i++) {
      full.push(map.get(i) ?? { char_id: charId, slot_idx: i, item_id: 0, text: "" });
    }
    return full;
  }

  public setMacro(charId: number, slotIdx: number, itemId: number, text: string): void {
    if (!isPosInt(charId)) return;
    if (!Number.isInteger(slotIdx) || slotIdx < 0 || slotIdx > 7) return;
    if (!Number.isInteger(itemId) || itemId < 0 || itemId > MAX_U32) return;
    this.db
      .query(
        `INSERT INTO macros (char_id, slot_idx, item_id, text) VALUES (?, ?, ?, ?)
         ON CONFLICT(char_id, slot_idx) DO UPDATE SET item_id = excluded.item_id, text = excluded.text
         WHERE macros.item_id != excluded.item_id OR macros.text != excluded.text`,
      )
      .run(charId, slotIdx, itemId, text);
  }

  // ---- Gifts & Coupons ----

  public addGift(
    toCharId: number,
    senderName: string,
    itemId: number,
    qtyOrDays: number,
    message: string,
    giftType = 200,
    expireAt = 0,
    senderCharId = 0,
  ): GiftRow {
    if (!isPosInt(toCharId)) throw new RangeError(`Invalid toCharId: ${toCharId}`);
    const cleanItemId = clampInt(itemId, 0, 0, MAX_U32);
    const cleanGiftType = clampInt(giftType, 200, 0, 0xffff);
    const cleanExpire = Number.isFinite(expireAt) ? Math.max(0, Math.trunc(expireAt)) : 0;
    const cleanQtyOrDays = clampInt(qtyOrDays, 1, 1, MAX_U32);
    const cleanSenderId = clampInt(senderCharId, 0, 0, MAX_U32);
    const res = this.db
      .query(
        `INSERT INTO gifts (to_char_id, sender_char_id, sender_name, gift_type, item_id, qty_or_days, message, claimed, expire_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(toCharId, cleanSenderId, senderName, cleanGiftType, cleanItemId, cleanQtyOrDays, message, cleanExpire, Date.now());
    return this.db.query("SELECT * FROM gifts WHERE id = ?").get(Number(res.lastInsertRowid)) as GiftRow;
  }

  public countUnclaimedGifts(charId: number, now = Date.now()): number {
    if (!isPosInt(charId)) return 0;
    const safeNow = Number.isFinite(now) ? Math.trunc(now) : Date.now();
    const row = this.db
      .query(
        "SELECT COUNT(*) AS c FROM gifts WHERE to_char_id = ? AND claimed = 0 AND (expire_at = 0 OR expire_at > ?)",
      )
      .get(charId, safeNow) as { c: number };
    return row.c;
  }

  /**
   * Atomically enqueue a gift only when active unclaimed gifts for `toCharId` are below `maxUnclaimed`.
   * Returns `null` when the recipient giftbox is full.
   */
  public tryAddGift(
    toCharId: number,
    senderName: string,
    itemId: number,
    qtyOrDays: number,
    message: string,
    giftType = 200,
    expireAt = 0,
    maxUnclaimed = MAX_UNCLAIMED_GIFTS_PER_CHAR,
    now = Date.now(),
    senderCharId = 0,
  ): GiftRow | null {
    if (!isPosInt(toCharId)) return null;
    const safeMax = clampInt(maxUnclaimed, MAX_UNCLAIMED_GIFTS_PER_CHAR, 0, 10_000);
    return this.db.transaction(() => {
      if (this.countUnclaimedGifts(toCharId, now) >= safeMax) return null;
      return this.addGift(toCharId, senderName, itemId, qtyOrDays, message, giftType, expireAt, senderCharId);
    })();
  }

  public getUnclaimedGifts(charId: number, now = Date.now()): GiftRow[] {
    if (!isPosInt(charId)) return [];
    const safeNow = Number.isFinite(now) ? Math.trunc(now) : Date.now();
    return this.db
      .query(
        `SELECT g.id, g.to_char_id, g.sender_char_id,
                COALESCE(c.nickname, g.sender_name) AS sender_name,
                g.gift_type, g.item_id, g.qty_or_days, g.message, g.claimed, g.expire_at, g.created_at
           FROM gifts g
           LEFT JOIN characters c ON g.sender_char_id > 0 AND c.id = g.sender_char_id
          WHERE g.to_char_id = ? AND g.claimed = 0 AND (g.expire_at = 0 OR g.expire_at > ?)
          ORDER BY g.id DESC
          LIMIT 512`,
      )
      .all(charId, safeNow) as GiftRow[];
  }

  /** O(1) primary-key lookup of an unclaimed, unexpired gift's `item_id` (avoids scanning full inbox). */
  public getUnclaimedGiftItemId(charId: number, giftId: number, now = Date.now()): number | null {
    if (!isPosInt(charId)) return null;
    if (!Number.isInteger(giftId) || giftId <= 0) return null;
    const safeNow = Number.isFinite(now) ? Math.trunc(now) : Date.now();
    const row = this.db
      .query(
        "SELECT item_id FROM gifts WHERE id = ? AND to_char_id = ? AND claimed = 0 AND (expire_at = 0 OR expire_at > ?)",
      )
      .get(giftId, charId, safeNow) as { item_id: number } | null;
    return row ? row.item_id : null;
  }

  public rejectGift(charId: number, giftId: number): boolean {
    if (!isPosInt(charId) || !isPosInt(giftId)) return false;
    return (
      this.db
        .query("UPDATE gifts SET claimed = 1 WHERE id = ? AND to_char_id = ? AND claimed = 0")
        .run(giftId, charId).changes > 0
    );
  }

  public claimGift(
    charId: number,
    giftId: number,
    opts?: {
      isTimed?: boolean;
      quantity?: number;
      bundleItems?: Array<{ itemId: number; quantity: number; days: number }>;
      maxInventoryItems?: number;
      stackableItemIds?: ReadonlySet<number>;
    },
  ): GiftRow | null {
    return this.db.transaction(() => {
      const now = Date.now();
      const gift = this.db
        .query(
          "SELECT * FROM gifts WHERE id = ? AND to_char_id = ? AND claimed = 0 AND (expire_at = 0 OR expire_at > ?)",
        )
        .get(giftId, charId, now) as GiftRow | null;
      if (!gift) return null;
      const stackSet = opts?.stackableItemIds;
      const planned =
        opts?.bundleItems && opts.bundleItems.length > 0
          ? opts.bundleItems.map((sub) => {
              const days = clampInt(sub.days, 0, 0, 36_500);
              return {
                itemId: sub.itemId,
                quantity: clampInt(sub.quantity, 1, 1, MAX_U32),
                expireMs: days > 0 ? now + days * 86_400_000 : 0,
              };
            })
          : opts?.isTimed
            ? [
                {
                  itemId: gift.item_id,
                  quantity: clampInt(opts.quantity ?? 1, 1, 1, MAX_U32),
                  expireMs: now + clampInt(gift.qty_or_days, 1, 1, 36_500) * 86_400_000,
                },
              ]
            : [
                {
                  itemId: gift.item_id,
                  quantity: clampInt(gift.qty_or_days, 1, 1, MAX_U32),
                  expireMs: 0,
                },
              ];
      const maxCap =
        opts?.maxInventoryItems !== undefined && Number.isFinite(opts.maxInventoryItems)
          ? Math.max(0, Math.trunc(opts.maxInventoryItems))
          : 0;
      const neededSlots = this.countNewInventorySlotsNeeded(charId, planned, stackSet);
      if (maxCap > 0 && this.countInventoryItems(charId) + neededSlots > maxCap) return null;
      const upd = this.db
        .query("UPDATE gifts SET claimed = 1 WHERE id = ? AND to_char_id = ? AND claimed = 0")
        .run(giftId, charId);
      if (upd.changes === 0) return null;
      for (const g of planned) {
        this.addOrStackInventoryItem(
          charId,
          g.itemId,
          g.quantity,
          g.expireMs,
          "",
          0xff,
          Boolean(stackSet?.has(g.itemId)),
        );
      }
      return gift;
    })();
  }

  public getCouponByCode(code: string): CouponRow | null {
    const trimmed = code.trim();
    if (!trimmed) return null;
    return (
      (this.db
        .query("SELECT code, item_id, quantity, days, max_uses, used_count, expires_at FROM coupons WHERE code = ? COLLATE NOCASE")
        .get(trimmed) as CouponRow | null) ?? null
    );
  }

  public setCouponExpiry(code: string, expiresAt: number): boolean {
    const trimmed = code.trim();
    if (!trimmed) return false;
    const safeExp = Number.isFinite(expiresAt) ? Math.max(0, Math.trunc(expiresAt)) : 0;
    const res = this.db
      .query("UPDATE coupons SET expires_at = ? WHERE code = ? COLLATE NOCASE")
      .run(safeExp, trimmed);
    return res.changes > 0;
  }

  public redeemCoupon(
    accountId: number,
    targetCharId: number,
    code: string,
    opts?: {
      bundleItems?: Array<{ itemId: number; quantity: number; days: number }>;
      now?: number;
      maxInventoryItems?: number;
      stackableItemIds?: ReadonlySet<number>;
    },
  ):
    | { ok: true; item: InventoryRow; items: InventoryRow[]; grantedQuantities: number[]; days: number }
    | { ok: false; errCode: number } {
    return this.db.transaction(() => {
      const now = opts?.now !== undefined && Number.isFinite(opts.now) ? Math.trunc(opts.now) : Date.now();
      const trimmed = code.trim();
      if (!trimmed) return { ok: false, errCode: 1 } as const;
      const coupon = this.db
        .query("SELECT code, item_id, quantity, days, max_uses, used_count, expires_at FROM coupons WHERE code = ? COLLATE NOCASE")
        .get(trimmed) as CouponRow | null;
      if (!coupon) return { ok: false, errCode: 1 } as const;
      if (coupon.used_count >= coupon.max_uses) return { ok: false, errCode: 2 } as const;
      if (coupon.expires_at > 0 && now >= coupon.expires_at) return { ok: false, errCode: 2 } as const;
      const already = this.db
        .query("SELECT 1 FROM coupon_redemptions WHERE code = ? AND account_id = ?")
        .get(coupon.code, accountId);
      if (already) return { ok: false, errCode: 3 } as const;
      const clampedDays = Math.max(0, Math.min(36_500, Math.trunc(coupon.days)));
      const stackSet = opts?.stackableItemIds;
      const planned =
        opts?.bundleItems && opts.bundleItems.length > 0
          ? opts.bundleItems.map((child) => {
              const multiplier = Math.max(1, clampInt(coupon.quantity, 1, 1, MAX_U32));
              const childDays = clampInt(child.days > 0 ? child.days : clampedDays, 0, 0, 36_500);
              const childQty = Math.min(MAX_U32, Math.max(1, clampInt(child.quantity, 1, 1, MAX_U32)) * multiplier);
              return { itemId: child.itemId, quantity: childQty, expireMs: childDays > 0 ? now + childDays * 86_400_000 : 0 };
            })
          : [
              {
                itemId: coupon.item_id,
                quantity: Math.max(1, coupon.quantity),
                expireMs: clampedDays > 0 ? now + clampedDays * 86_400_000 : 0,
              },
            ];
      const maxCap =
        opts?.maxInventoryItems !== undefined && Number.isFinite(opts.maxInventoryItems)
          ? Math.max(0, Math.trunc(opts.maxInventoryItems))
          : 0;
      const neededSlots = this.countNewInventorySlotsNeeded(targetCharId, planned, stackSet);
      if (maxCap > 0 && this.countInventoryItems(targetCharId) + neededSlots > maxCap) {
        return { ok: false, errCode: 4 } as const;
      }

      this.db
        .query("INSERT INTO coupon_redemptions (code, account_id, redeemed_at) VALUES (?, ?, ?)")
        .run(coupon.code, accountId, now);
      this.db.query("UPDATE coupons SET used_count = MIN(?, used_count + 1) WHERE code = ?").run(MAX_U32, coupon.code);
      const items: InventoryRow[] = [];
      const grantedQuantities: number[] = [];
      for (const g of planned) {
        items.push(
          this.addOrStackInventoryItem(
            targetCharId,
            g.itemId,
            g.quantity,
            g.expireMs,
            "",
            0xff,
            Boolean(stackSet?.has(g.itemId)),
          ),
        );
        grantedQuantities.push(clampInt(g.quantity, 1, 1, MAX_U32));
      }
      return { ok: true, item: items[0]!, items, grantedQuantities, days: clampedDays } as const;
    })();
  }

  // ---- Memos ----

  public addMemo(toCharId: number, fromName: string, body: string, fromCharId = 0): MemoRow {
    if (!isPosInt(toCharId)) throw new RangeError(`Invalid toCharId: ${toCharId}`);
    const cleanFromId = clampInt(fromCharId, 0, 0, MAX_U32);
    const res = this.db
      .query(
        "INSERT INTO memos (to_char_id, from_char_id, from_name, body, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)",
      )
      .run(toCharId, cleanFromId, fromName, body, Date.now());
    return this.db.query("SELECT * FROM memos WHERE id = ?").get(Number(res.lastInsertRowid)) as MemoRow;
  }

  /**
   * Atomically insert a memo only when `toCharId` has fewer than `maxMemos` rows.
   * Returns `null` when the recipient memo inbox is full.
   */
  public tryAddMemo(
    toCharId: number,
    fromName: string,
    body: string,
    maxMemos = MAX_MEMOS_PER_CHAR,
    fromCharId = 0,
  ): MemoRow | null {
    if (!isPosInt(toCharId)) return null;
    const safeMax = clampInt(maxMemos, MAX_MEMOS_PER_CHAR, 0, 10_000);
    return this.db.transaction(() => {
      if (this.countMemos(toCharId) >= safeMax) return null;
      return this.addMemo(toCharId, fromName, body, fromCharId);
    })();
  }

  public getMemos(charId: number, limit = 255): MemoRow[] {
    if (!isPosInt(charId)) return [];
    const safeLimit = clampInt(limit, 255, 1, 500);
    return this.db
      .query(
        `SELECT m.id, m.to_char_id, m.from_char_id,
                COALESCE(c.nickname, m.from_name) AS from_name,
                m.body, m.is_read, m.created_at
           FROM memos m
           LEFT JOIN characters c ON m.from_char_id > 0 AND c.id = m.from_char_id
          WHERE m.to_char_id = ?
          ORDER BY m.id DESC
          LIMIT ?`,
      )
      .all(charId, safeLimit) as MemoRow[];
  }

  public countMemos(charId: number): number {
    if (!isPosInt(charId)) return 0;
    const row = this.db.query("SELECT COUNT(*) AS c FROM memos WHERE to_char_id = ?").get(charId) as { c: number };
    return row.c;
  }

  public countUnreadMemos(charId: number): number {
    if (!isPosInt(charId)) return 0;
    const row = this.db
      .query("SELECT COUNT(*) AS c FROM memos WHERE to_char_id = ? AND is_read = 0")
      .get(charId) as { c: number };
    return row.c;
  }

  public markMemoRead(charId: number, memoId: number): void {
    if (!isPosInt(charId) || !isPosInt(memoId)) return;
    this.db.query("UPDATE memos SET is_read = 1 WHERE to_char_id = ? AND id = ? AND is_read = 0").run(charId, memoId);
  }

  public deleteMemo(charId: number, memoId: number): boolean {
    if (!isPosInt(charId) || !isPosInt(memoId)) return false;
    return this.db.query("DELETE FROM memos WHERE to_char_id = ? AND id = ?").run(charId, memoId).changes > 0;
  }

  public deleteAllMemos(charId: number): void {
    if (!isPosInt(charId)) return;
    this.db.query("DELETE FROM memos WHERE to_char_id = ?").run(charId);
  }

  // ---- Couples ----

  public getCouple(charId: number): CoupleRow | null {
    if (!isPosInt(charId)) return null;
    const row = this.db
      .query(
        `SELECT cp.*,
                CASE WHEN cp.char_a_id = ? THEN cb.nickname ELSE ca.nickname END AS partner_name,
                CASE WHEN cp.char_a_id = ? THEN cp.char_b_id ELSE cp.char_a_id END AS partner_id
         FROM couples cp
         JOIN characters ca ON ca.id = cp.char_a_id
         JOIN characters cb ON cb.id = cp.char_b_id
         WHERE cp.char_a_id = ? OR cp.char_b_id = ?`,
      )
      .get(charId, charId, charId, charId) as CoupleRow | null;
    return row ?? null;
  }

  public createCouple(charAId: number, charBId: number, ringLevel = 1): boolean {
    if (!isPosInt(charAId) || !isPosInt(charBId)) return false;
    return this.db.transaction(() => {
      if (charAId === charBId || this.getCouple(charAId) || this.getCouple(charBId)) return false;
      const clampedRing = clampInt(ringLevel, 1, 1, 6);
      this.db
        .query("INSERT INTO couples (char_a_id, char_b_id, ring_level, points, created_at) VALUES (?, ?, ?, 0, ?)")
        .run(charAId, charBId, clampedRing, Date.now());
      return true;
    })();
  }

  public breakCouple(charId: number): number | null {
    if (!isPosInt(charId)) return null;
    return this.db.transaction(() => {
      const cp = this.getCouple(charId);
      if (!cp) return null;
      const del = this.db.query("DELETE FROM couples WHERE id = ?").run(cp.id);
      return del.changes > 0 ? cp.partner_id : null;
    })();
  }

  /** Update a character's three profile emblem IDs (`emblem_a`, `emblem_b`, `emblem_c`, each `0..65535`). */
  public setCharacterEmblems(charId: number, a: number, b: number, c: number): boolean {
    if (
      !Number.isInteger(charId) ||
      charId < 1 ||
      !Number.isInteger(a) ||
      a < 0 ||
      a > 0xffff ||
      !Number.isInteger(b) ||
      b < 0 ||
      b > 0xffff ||
      !Number.isInteger(c) ||
      c < 0 ||
      c > 0xffff
    ) {
      throw new RangeError("emblem values must be integers in 0..65535");
    }
    const res = this.db
      .query("UPDATE characters SET emblem_a = ?, emblem_b = ?, emblem_c = ? WHERE id = ?")
      .run(a, b, c, charId);
    return res.changes > 0;
  }

  /** Update `couples.ring_level` (`1..6`) for the active couple containing `charId`. */
  public setCoupleRingLevel(
    charId: number,
    ringLevel: number,
  ): { partnerName: string; oldLevel: number; newLevel: number } | null {
    if (!isPosInt(charId)) return null;
    if (!Number.isInteger(ringLevel) || ringLevel < 1 || ringLevel > 6) {
      throw new RangeError(`ringLevel must be an integer in 1..6 (got ${ringLevel})`);
    }
    return this.db.transaction(() => {
      const cp = this.getCouple(charId);
      if (!cp) return null;
      if (cp.ring_level !== ringLevel) {
        this.db.query("UPDATE couples SET ring_level = ? WHERE id = ?").run(ringLevel, cp.id);
      }
      return { partnerName: cp.partner_name, oldLevel: cp.ring_level, newLevel: ringLevel };
    })();
  }

  /**
   * Add `delta` points to an active couple row (saturated at `MAX_U32`) and monotonically upgrade
   * `ring_level` across `1..6` using `thresholds` (default `[100, 300, 700, 1500, 3000]`) without demoting higher admin-set tiers.
   */
  public addCouplePoints(
    coupleId: number,
    delta: number,
    thresholds: CoupleRingThresholds = DEFAULT_COUPLE_RING_THRESHOLDS,
  ): { points: number; ringLevel: number } | null {
    if (!Number.isInteger(coupleId) || coupleId <= 0 || !Number.isFinite(delta)) return null;
    const safeDelta = clampInt(delta, 0, 0, MAX_U32);
    if (safeDelta <= 0) return null;
    return this.db.transaction(() => {
      const row = this.db
        .query("SELECT id, points, ring_level FROM couples WHERE id = ?")
        .get(coupleId) as { id: number; points: number; ring_level: number } | null;
      if (!row) return null;
      const newPoints = Math.min(MAX_U32, Math.max(0, row.points + safeDelta));
      const computedRing = computeCoupleRingLevel(newPoints, thresholds);
      const newRing = Math.max(1, Math.min(6, Math.max(row.ring_level, computedRing)));
      if (newPoints !== row.points || newRing !== row.ring_level) {
        this.db.query("UPDATE couples SET points = ?, ring_level = ? WHERE id = ?").run(newPoints, newRing, coupleId);
      }
      return { points: newPoints, ringLevel: newRing };
    })();
  }

  // ---- Guilds ----

  public isGuildNameTaken(name: string): boolean {
    return this.db.query("SELECT 1 FROM guilds WHERE name = ?").get(name) !== null;
  }

  public createGuild(
    masterCharId: number,
    name: string,
    intro: string,
    notice: string,
    tag: string,
    initialMemberLimit = 50,
  ): GuildRow | null {
    if (!isPosInt(masterCharId)) return null;
    const safeLimit = clampInt(initialMemberLimit, 50, 1, 500);
    return this.db.transaction(() => {
      const master = this.getCharacterById(masterCharId);
      if (!master || master.guild_id > 0 || this.isGuildNameTaken(name)) return null;
      const res = this.db
        .query(
          `INSERT INTO guilds (name, master_id, join_mode, min_level, member_limit, mark, tag, intro, notice, points, created_at)
           VALUES (?, ?, 0, 1, ?, 0, ?, ?, ?, 0, ?)`,
        )
        .run(name, masterCharId, safeLimit, tag, intro, notice, Date.now());
      const guildId = Number(res.lastInsertRowid);
      this.db.query("UPDATE characters SET guild_id = ?, guild_grade = 1 WHERE id = ?").run(guildId, masterCharId);
      this.db.query("DELETE FROM guild_requests WHERE char_id = ?").run(masterCharId);
      return this.getGuildById(guildId);
    })();
  }

  public getGuildById(guildId: number): GuildRow | null {
    if (!Number.isInteger(guildId) || guildId <= 0) return null;
    return (
      (this.db
        .query(
          `SELECT g.*, c.nickname AS master_name,
                  (SELECT COUNT(*) FROM characters m WHERE m.guild_id = g.id) AS member_count
           FROM guilds g
           JOIN characters c ON c.id = g.master_id
           WHERE g.id = ?`,
        )
        .get(guildId) as GuildRow | null) ?? null
    );
  }

  public listGuilds(page: number, pageSize = 10): { items: GuildRow[]; total: number } {
    const safePage = clampInt(page, 0, 0, 1_000_000);
    const safeSize = clampInt(pageSize, 10, 1, 500);
    const total = (this.db.query("SELECT COUNT(*) AS c FROM guilds").get() as { c: number }).c;
    const items = this.db
      .query(
        `SELECT g.*, c.nickname AS master_name,
                (SELECT COUNT(*) FROM characters m WHERE m.guild_id = g.id) AS member_count
         FROM guilds g
         JOIN characters c ON c.id = g.master_id
         ORDER BY g.points DESC, g.id ASC
         LIMIT ? OFFSET ?`,
      )
      .all(safeSize, safePage * safeSize) as GuildRow[];
    return { items, total };
  }

  /** Return 1-based global guild rank ordered by `(points DESC, id ASC)` using `idx_guilds_points`. */
  public getGuildRank(guildId: number): number {
    if (!isPosInt(guildId)) return 0;
    const row = this.db
      .query(
        `SELECT 1 + COUNT(*) AS rank
         FROM guilds o
         JOIN guilds t ON t.id = ?
         WHERE o.points > t.points OR (o.points = t.points AND o.id < t.id)`,
      )
      .get(guildId) as { rank: number } | null;
    return row ? Math.max(1, row.rank) : 1;
  }

  /** Batch-compute 1-based global ranks for a list of guild IDs ordered by `(points DESC, id ASC)`. */
  public getGuildRanks(guildIds: readonly number[]): Map<number, number> {
    const out = new Map<number, number>();
    const unique = [...new Set(guildIds.filter((id) => Number.isInteger(id) && id > 0))];
    if (unique.length === 0) return out;
    const rows = this.db
      .query(
        `SELECT t.id AS id,
                1 + (
                  SELECT COUNT(*) FROM guilds o
                  WHERE o.points > t.points OR (o.points = t.points AND o.id < t.id)
                ) AS rank
         FROM guilds t
         WHERE t.id IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(unique)) as Array<{ id: number; rank: number }>;
    for (const r of rows) out.set(r.id, Math.max(1, r.rank));
    return out;
  }

  public searchGuilds(keyword: string): GuildRow[] {
    if (keyword.length === 0) {
      return this.db
        .query(
          `SELECT g.*, c.nickname AS master_name,
                  (SELECT COUNT(*) FROM characters m WHERE m.guild_id = g.id) AS member_count
           FROM guilds g
           JOIN characters c ON c.id = g.master_id
           ORDER BY g.points DESC, g.id ASC LIMIT 20`,
        )
        .all() as GuildRow[];
    }
    const escaped = `%${escapeLike(keyword)}%`;
    return this.db
      .query(
        `SELECT g.*, c.nickname AS master_name,
                (SELECT COUNT(*) FROM characters m WHERE m.guild_id = g.id) AS member_count
         FROM guilds g
         JOIN characters c ON c.id = g.master_id
         WHERE g.name LIKE ? ESCAPE '\\'
         ORDER BY g.points DESC, g.id ASC LIMIT 20`,
      )
      .all(escaped) as GuildRow[];
  }

  public getGuildMembers(guildId: number, page = 0, pageSize = 12): CharacterRow[] {
    if (!isPosInt(guildId)) return [];
    const safePage = clampInt(page, 0, 0, 1_000_000);
    const safeSize = clampInt(pageSize, 12, 1, 500);
    return this.db
      .query(
        "SELECT * FROM characters WHERE guild_id = ? ORDER BY guild_grade ASC, level DESC, id ASC LIMIT ? OFFSET ?",
      )
      .all(guildId, safeSize, safePage * safeSize) as CharacterRow[];
  }

  public getGuildMemberIds(guildId: number): number[] {
    if (!isPosInt(guildId)) return [];
    const ids: number[] = [];
    let lastId = 0;
    for (;;) {
      const rows = this.db
        .query("SELECT id FROM characters WHERE guild_id = ? AND id > ? ORDER BY id ASC LIMIT 500")
        .all(guildId, lastId) as Array<{ id: number }>;
      if (rows.length === 0) break;
      for (const r of rows) {
        ids.push(r.id);
        lastId = r.id;
      }
      if (rows.length < 500) break;
    }
    return ids;
  }

  public searchGuildMembers(guildId: number, keyword: string): CharacterRow[] {
    if (!isPosInt(guildId)) return [];
    if (keyword.length === 0) {
      return this.db
        .query("SELECT * FROM characters WHERE guild_id = ? ORDER BY guild_grade ASC, level DESC, id ASC LIMIT 20")
        .all(guildId) as CharacterRow[];
    }
    const escaped = `%${escapeLike(keyword)}%`;
    return this.db
      .query(
        "SELECT * FROM characters WHERE guild_id = ? AND nickname LIKE ? ESCAPE '\\' ORDER BY guild_grade ASC, level DESC, id ASC LIMIT 20",
      )
      .all(guildId, escaped) as CharacterRow[];
  }

  public getGuildPosts(guildId: number, page = 0, pageSize = 10): { items: GuildPostRow[]; total: number } {
    if (!isPosInt(guildId)) return { items: [], total: 0 };
    const safePage = clampInt(page, 0, 0, 1_000_000);
    const safeSize = clampInt(pageSize, 10, 1, 500);
    const total = (
      this.db.query("SELECT COUNT(*) AS c FROM guild_posts WHERE guild_id = ?").get(guildId) as { c: number }
    ).c;
    const items = this.db
      .query(
        `SELECT p.id, p.guild_id, p.is_notice, p.author_char_id,
                COALESCE(c.nickname, p.author_name) AS author_name,
                p.title, p.body, p.created_at
         FROM guild_posts p
         LEFT JOIN characters c ON c.id = p.author_char_id
         WHERE p.guild_id = ?
         ORDER BY p.is_notice DESC, p.id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(guildId, safeSize, safePage * safeSize) as GuildPostRow[];
    return { items, total };
  }

  public getGuildNotices(guildId: number, limit = 4): GuildPostRow[] {
    if (!isPosInt(guildId)) return [];
    const safeLimit = clampInt(limit, 4, 1, 100);
    return this.db
      .query(
        `SELECT p.id, p.guild_id, p.is_notice, p.author_char_id,
                COALESCE(c.nickname, p.author_name) AS author_name,
                p.title, p.body, p.created_at
         FROM guild_posts p
         LEFT JOIN characters c ON c.id = p.author_char_id
         WHERE p.guild_id = ? AND p.is_notice = 1
         ORDER BY p.id DESC
         LIMIT ?`,
      )
      .all(guildId, safeLimit) as GuildPostRow[];
  }

  public getGuildPostById(guildId: number, postId: number): GuildPostRow | null {
    if (!Number.isInteger(guildId) || guildId <= 0 || !Number.isInteger(postId) || postId <= 0) return null;
    return (
      (this.db
        .query(
          `SELECT p.id, p.guild_id, p.is_notice, p.author_char_id,
                  COALESCE(c.nickname, p.author_name) AS author_name,
                  p.title, p.body, p.created_at
           FROM guild_posts p
           LEFT JOIN characters c ON c.id = p.author_char_id
           WHERE p.guild_id = ? AND p.id = ?`,
        )
        .get(guildId, postId) as GuildPostRow | null) ?? null
    );
  }

  public addGuildPost(
    guildId: number,
    isNotice: boolean,
    author: string,
    title: string,
    body: string,
    maxPosts = 200,
    authorCharId = 0,
  ): number | null {
    if (!isPosInt(guildId)) return null;
    const safeMaxPosts = clampInt(maxPosts, 200, 0, 1_000_000);
    const safeAuthorId = clampInt(authorCharId, 0, 0, MAX_U32);
    return this.db.transaction(() => {
      const cnt = (
        this.db.query("SELECT COUNT(*) AS c FROM guild_posts WHERE guild_id = ?").get(guildId) as { c: number }
      ).c;
      if (cnt >= safeMaxPosts) return null;
      const res = this.db
        .query(
          "INSERT INTO guild_posts (guild_id, is_notice, author_char_id, author_name, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(guildId, isNotice ? 1 : 0, safeAuthorId, author, title, body, Date.now());
      return Number(res.lastInsertRowid);
    })();
  }

  public editGuildPost(guildId: number, postId: number, title: string, body: string): boolean {
    if (!isPosInt(guildId) || !isPosInt(postId)) return false;
    const res = this.db
      .query("UPDATE guild_posts SET title = ?, body = ? WHERE guild_id = ? AND id = ?")
      .run(title, body, guildId, postId);
    return res.changes > 0;
  }

  public deleteGuildPost(guildId: number, postId: number): boolean {
    if (!isPosInt(guildId) || !isPosInt(postId)) return false;
    const res = this.db
      .query("DELETE FROM guild_posts WHERE guild_id = ? AND id = ?")
      .run(guildId, postId);
    return res.changes > 0;
  }

  public addGuildRequest(
    guildId: number,
    charId: number,
    message = "",
    maxPerGuild = 200,
    maxPerChar = 10,
  ): boolean {
    if (!isPosInt(guildId) || !isPosInt(charId)) return false;
    const safeMaxGuild = clampInt(maxPerGuild, 200, 0, 1_000_000);
    const safeMaxChar = clampInt(maxPerChar, 10, 0, 1_000_000);
    return this.db.transaction(() => {
      const existing = this.db
        .query("SELECT 1 FROM guild_requests WHERE guild_id = ? AND char_id = ?")
        .get(guildId, charId);
      if (!existing) {
        const gCnt = (
          this.db.query("SELECT COUNT(*) AS c FROM guild_requests WHERE guild_id = ?").get(guildId) as { c: number }
        ).c;
        if (gCnt >= safeMaxGuild) return false;
        const cCnt = (
          this.db.query("SELECT COUNT(*) AS c FROM guild_requests WHERE char_id = ?").get(charId) as { c: number }
        ).c;
        if (cCnt >= safeMaxChar) return false;
      }
      this.db
        .query("INSERT OR REPLACE INTO guild_requests (guild_id, char_id, message, created_at) VALUES (?, ?, ?, ?)")
        .run(guildId, charId, message, Date.now());
      return true;
    })();
  }

  public getGuildRequests(guildId: number): GuildRequestRow[] {
    if (!isPosInt(guildId)) return [];
    return this.db
      .query(
        `SELECT r.*, c.nickname, c.level
         FROM guild_requests r
         JOIN characters c ON c.id = r.char_id
         WHERE r.guild_id = ? ORDER BY r.created_at ASC, r.char_id ASC LIMIT 500`,
      )
      .all(guildId) as GuildRequestRow[];
  }

  /** Count pending join requests for `guildId` without allocating/joining full request rows. */
  public countGuildRequests(guildId: number): number {
    if (!isPosInt(guildId)) return 0;
    const row = this.db
      .query("SELECT COUNT(*) AS c FROM guild_requests WHERE guild_id = ?")
      .get(guildId) as { c: number };
    return row.c;
  }

  /**
   * Look up a member of `guildId` by nickname, preferring an exact match inside that guild and falling back
   * to a guild-scoped ASCII-only `COLLATE NOCASE` lookup so legacy `BINARY`-collation databases match mixed-case
   * ASCII nicknames without masking cross-guild legacy collisions or folding CP950 fullwidth characters.
   */
  public findGuildMemberByNickname(guildId: number, nickname: string): CharacterRow | null {
    if (!isPosInt(guildId)) return null;
    const exact = this.getCharacterByNickname(nickname);
    if (exact && exact.guild_id === guildId) return exact;
    return (
      (this.db
        .query("SELECT * FROM characters WHERE guild_id = ? AND nickname = ? COLLATE NOCASE ORDER BY id ASC LIMIT 1")
        .get(guildId, nickname) as CharacterRow | null) ?? null
    );
  }

  private findGuildRequesterByNickname(guildId: number, nickname: string): CharacterRow | null {
    const exact = this.getCharacterByNickname(nickname);
    if (
      exact &&
      this.db.query("SELECT 1 FROM guild_requests WHERE guild_id = ? AND char_id = ?").get(guildId, exact.id) !== null
    ) {
      return exact;
    }
    return (
      (this.db
        .query(
          `SELECT c.*
           FROM guild_requests r
           JOIN characters c ON c.id = r.char_id
           WHERE r.guild_id = ? AND c.nickname = ? COLLATE NOCASE
           ORDER BY c.id ASC LIMIT 1`,
        )
        .get(guildId, nickname) as CharacterRow | null) ?? null
    );
  }

  public approveGuildRequest(guildId: number, nickname: string): CharacterRow | null {
    if (!isPosInt(guildId)) return null;
    return this.db.transaction(() => {
      const guild = this.getGuildById(guildId);
      if (!guild || guild.member_count >= guild.member_limit) return null;
      const ch = this.findGuildRequesterByNickname(guildId, nickname);
      if (!ch || ch.guild_id > 0) return null;
      // Require an actual pending join request row so officers cannot hijack arbitrary players.
      const del = this.db
        .query("DELETE FROM guild_requests WHERE guild_id = ? AND char_id = ?")
        .run(guildId, ch.id);
      if (del.changes === 0) return null;
      this.db.query("DELETE FROM guild_requests WHERE char_id = ?").run(ch.id);
      this.db.query("UPDATE characters SET guild_id = ?, guild_grade = 5 WHERE id = ?").run(guildId, ch.id);
      return this.getCharacterById(ch.id);
    })();
  }

  /** Directly add an unguilded character (used by open join_mode=1 applications and accepted invites). */
  public addGuildMemberDirect(guildId: number, charId: number): CharacterRow | null {
    if (!isPosInt(guildId) || !isPosInt(charId)) return null;
    return this.db.transaction(() => {
      const guild = this.getGuildById(guildId);
      if (!guild || guild.member_count >= guild.member_limit) return null;
      const ch = this.getCharacterById(charId);
      if (!ch || ch.guild_id > 0) return null;
      this.db.query("DELETE FROM guild_requests WHERE char_id = ?").run(charId);
      this.db.query("UPDATE characters SET guild_id = ?, guild_grade = 5 WHERE id = ?").run(guildId, charId);
      return this.getCharacterById(charId);
    })();
  }

  public expandGuildMemberLimit(guildId: number, delta: number, maxLimit = 100): number | null {
    if (!isPosInt(guildId)) return null;
    if (!Number.isFinite(delta) || !Number.isFinite(maxLimit)) return null;
    const safeDelta = clampInt(delta, 0, 0, 10_000);
    const safeMax = clampInt(maxLimit, 100, 1, 10_000);
    if (safeDelta <= 0) return null;
    return this.db.transaction(() => {
      const g = this.getGuildById(guildId);
      if (!g || g.member_limit >= safeMax) return null;
      const next = Math.min(safeMax, g.member_limit + safeDelta);
      if (next <= g.member_limit) return null;
      this.db.query("UPDATE guilds SET member_limit = ? WHERE id = ?").run(next, guildId);
      return next;
    })();
  }

  public addGuildPoints(guildId: number, delta: number): void {
    if (!isPosInt(guildId)) return;
    if (guildId <= 0 || !Number.isFinite(delta)) return;
    const safeDelta = clampInt(delta, 0, 0, MAX_U32);
    if (safeDelta <= 0) return;
    this.db
      .query("UPDATE guilds SET points = MIN(?, points + ?) WHERE id = ?")
      .run(MAX_U32, safeDelta, guildId);
  }

  public getPendingGuildForChar(charId: number): GuildRow | null {
    if (!isPosInt(charId)) return null;
    const row = this.db
      .query("SELECT guild_id FROM guild_requests WHERE char_id = ? ORDER BY created_at DESC, guild_id DESC LIMIT 1")
      .get(charId) as { guild_id: number } | null;
    return row ? this.getGuildById(row.guild_id) : null;
  }

  public cancelGuildRequestsForChar(charId: number): number {
    if (!isPosInt(charId)) return 0;
    const res = this.db.query("DELETE FROM guild_requests WHERE char_id = ?").run(charId);
    return Number(res.changes);
  }

  public transferGuildMaster(guildId: number, oldMasterId: number, newMasterNick: string): boolean {
    if (!isPosInt(guildId) || !isPosInt(oldMasterId)) return false;
    return this.db.transaction(() => {
      const target = this.findGuildMemberByNickname(guildId, newMasterNick);
      if (!target || target.guild_id !== guildId || target.id === oldMasterId) return false;
      const demoted = this.db
        .query("UPDATE characters SET guild_grade = 2 WHERE id = ? AND guild_id = ? AND guild_grade = 1")
        .run(oldMasterId, guildId);
      if (demoted.changes === 0) return false;
      this.db.query("UPDATE characters SET guild_grade = 1 WHERE id = ? AND guild_id = ?").run(target.id, guildId);
      this.db.query("UPDATE guilds SET master_id = ? WHERE id = ?").run(target.id, guildId);
      return true;
    })();
  }

  public rejectGuildRequest(guildId: number, nickname: string): boolean {
    if (!isPosInt(guildId)) return false;
    const ch = this.findGuildRequesterByNickname(guildId, nickname);
    if (!ch) return false;
    const res = this.db.query("DELETE FROM guild_requests WHERE guild_id = ? AND char_id = ?").run(guildId, ch.id);
    return res.changes > 0;
  }

  public setGuildMemberGrade(guildId: number, nickname: string, grade: number): boolean {
    if (!isPosInt(guildId)) return false;
    // Only non-master grades (2..5) may be assigned directly; master transfer must go through transferGuildMaster.
    if (!Number.isInteger(grade) || grade < 2 || grade > 5) return false;
    return this.db.transaction(() => {
      const ch = this.findGuildMemberByNickname(guildId, nickname);
      if (!ch || ch.guild_id !== guildId || ch.guild_grade === 1) return false;
      const res = this.db
        .query("UPDATE characters SET guild_grade = ? WHERE id = ? AND guild_id = ? AND guild_grade != 1")
        .run(grade, ch.id, guildId);
      return res.changes > 0;
    })();
  }

  public removeGuildMember(guildId: number, nickname: string): CharacterRow | null {
    if (!isPosInt(guildId)) return null;
    return this.db.transaction(() => {
      const ch = this.findGuildMemberByNickname(guildId, nickname);
      // Refuse removing the guild master directly (prevents orphaned guilds.master_id; use disbandGuild/transferGuildMaster).
      if (!ch || ch.guild_id !== guildId || ch.guild_grade === 1) return null;
      this.db.query("UPDATE characters SET guild_id = 0, guild_grade = 0 WHERE id = ?").run(ch.id);
      return ch;
    })();
  }

  public disbandGuild(guildId: number): number[] {
    if (!isPosInt(guildId)) return [];
    return this.db.transaction(() => {
      const memberIds = this.getGuildMemberIds(guildId);
      this.db.query("UPDATE characters SET guild_id = 0, guild_grade = 0 WHERE guild_id = ?").run(guildId);
      this.db.query("DELETE FROM guild_requests WHERE guild_id = ?").run(guildId);
      this.db.query("DELETE FROM guild_posts WHERE guild_id = ?").run(guildId);
      this.db.query("DELETE FROM guilds WHERE id = ?").run(guildId);
      return memberIds;
    })();
  }

  public updateGuildSettings(guildId: number, joinMode: number, intro: string, minLevel: number, notice: string): void {
    if (!isPosInt(guildId)) return;
    const safeMode = clampInt(joinMode, 0, 0, 2);
    const safeMinLevel = clampInt(minLevel, 1, 0, 0xffff);
    this.db
      .query(
        `UPDATE guilds SET join_mode = ?, intro = ?, min_level = ?, notice = ?
         WHERE id = ? AND (join_mode != ? OR intro != ? OR min_level != ? OR notice != ?)`,
      )
      .run(safeMode, intro, safeMinLevel, notice, guildId, safeMode, intro, safeMinLevel, notice);
  }

  public updateGuildMark(guildId: number, mark: number): void {
    if (!isPosInt(guildId)) return;
    const safeMark = mark >>> 0;
    this.db.query("UPDATE guilds SET mark = ? WHERE id = ? AND mark != ?").run(safeMark, guildId, safeMark);
  }

  // ---- User Market ----

  /** Return expired active listings (status = 0, expires_at <= now) back to sellers, preserving item_expire_ms. */
  /** Reclaim expired UserMarket listings back to seller inventories and return distinct affected seller IDs. */
  public reclaimExpiredMarketListingsDetailed(
    now = Date.now(),
    stackableItemIds?: ReadonlySet<number>,
    maxBatches = 1,
  ): { count: number; sellerIds: number[]; itemsBySeller: Map<number, number[]> } {
    if (!Number.isFinite(now)) return { count: 0, sellerIds: [], itemsBySeller: new Map() };
    const safeNow = Math.trunc(now);
    const safeBatches = clampInt(maxBatches, 1, 1, 100);
    return this.db.transaction(() => {
      let count = 0;
      const sellerIds = new Set<number>();
      const itemsBySeller = new Map<number, number[]>();
      let lastId = 0;
      for (let batch = 0; batch < safeBatches; batch++) {
        const expired = this.db
          .query(
            `SELECT * FROM market_listings
             WHERE status = 0 AND (expires_at <= ? OR (item_expire_ms > 0 AND item_expire_ms <= ?)) AND id > ?
             ORDER BY id ASC LIMIT 1000`,
          )
          .all(safeNow, safeNow, lastId) as Array<{
          id: number;
          seller_id: number;
          item_id: number;
          quantity: number;
          item_expire_ms: number;
          custom_text?: string;
        }>;
        if (expired.length === 0) break;
        for (const l of expired) {
          lastId = l.id;
          const upd = this.db
            .query("UPDATE market_listings SET status = 2 WHERE id = ? AND status = 0")
            .run(l.id);
          if (upd.changes > 0) {
            this.addOrStackInventoryItem(
              l.seller_id,
              l.item_id,
              l.quantity,
              l.item_expire_ms,
              l.custom_text ?? "",
              0xff,
              Boolean(stackableItemIds?.has(l.item_id)),
            );
            sellerIds.add(l.seller_id);
            const itemIds = itemsBySeller.get(l.seller_id);
            if (itemIds) itemIds.push(l.item_id);
            else itemsBySeller.set(l.seller_id, [l.item_id]);
            count++;
          }
        }
        if (expired.length < 1000) break;
      }
      return { count, sellerIds: [...sellerIds], itemsBySeller };
    })();
  }

  public reclaimExpiredMarketListings(
    now = Date.now(),
    stackableItemIds?: ReadonlySet<number>,
    maxBatches = 1,
  ): number {
    return this.reclaimExpiredMarketListingsDetailed(now, stackableItemIds, maxBatches).count;
  }

  public createMarketListing(
    sellerId: number,
    itemUid: number,
    price: number,
    mainCat = 0,
    subCat = 0,
    listingDays = 3,
    stackableItemIds?: ReadonlySet<number>,
    maxActiveListings = 50,
  ): MarketListingRow | null {
    if (!isPosInt(sellerId) || !isPosInt(itemUid)) return null;
    const cleanPrice = Math.trunc(price);
    if (!Number.isFinite(price) || cleanPrice <= 0 || cleanPrice > MAX_U32) return null;
    const safeDays = Math.min(365, Math.max(1, Math.trunc(Number.isFinite(listingDays) ? listingDays : 3)));
    const safeMaxActive = clampInt(maxActiveListings, 50, 1, 500);
    return this.db.transaction(() => {
      const now = Date.now();
      this.reclaimExpiredMarketListings(now, stackableItemIds);
      const activeCnt = (
        this.db
          .query("SELECT COUNT(*) AS c FROM market_listings WHERE seller_id = ? AND status = 0")
          .get(sellerId) as { c: number }
      ).c;
      if (activeCnt >= safeMaxActive) return null;
      const item = this.getInventoryItem(sellerId, itemUid);
      if (!item) return null;
      // Reject currently equipped or already-expired timed items from being listed on UserMarket.
      if (isInventoryEquipped(item)) return null;
      if (item.expire_ms > 0 && item.expire_ms <= now) return null;
      if (!this.deleteInventoryItem(sellerId, itemUid)) return null;
      const rawExpiresAt = now + safeDays * 86400000;
      const listingExpiresAt = item.expire_ms > 0 ? Math.min(rawExpiresAt, item.expire_ms) : rawExpiresAt;
      const res = this.db
        .query(
          `INSERT INTO market_listings (seller_id, item_id, main_cat, sub_cat, price, quantity, item_expire_ms, custom_text, status, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        )
        .run(
          sellerId,
          item.item_id,
          clampInt(mainCat, 0, 0, 0xffff),
          clampInt(subCat, 0, 0, 0xffff),
          cleanPrice,
          item.quantity,
          item.expire_ms,
          item.custom_text,
          listingExpiresAt,
          now,
        );
      return this.getMarketListingById(Number(res.lastInsertRowid));
    })();
  }

  public getMarketListingById(id: number): MarketListingRow | null {
    if (!Number.isInteger(id) || id <= 0) return null;
    return (
      (this.db
        .query(
          `SELECT m.*, c.nickname AS seller_name
           FROM market_listings m
           JOIN characters c ON c.id = m.seller_id
           WHERE m.id = ?`,
        )
        .get(id) as MarketListingRow | null) ?? null
    );
  }

  private static marketOrderClause(sortType: number): string {
    switch (sortType) {
      case 1:
        return "m.price ASC, m.id DESC";
      case 2:
        return "m.price DESC, m.id DESC";
      case 3:
        return "m.item_id ASC, m.price ASC, m.id DESC";
      default:
        return "m.id DESC";
    }
  }

  public browseMarket(
    mainCat: number,
    subCat: number,
    page = 0,
    pageSize = 20,
    sortType = 0,
    stackableItemIds?: ReadonlySet<number>,
  ): MarketListingRow[] {
    const now = Date.now();
    this.reclaimExpiredMarketListings(now, stackableItemIds);
    const orderBy = GameDatabase.marketOrderClause(sortType);
    const safePage = clampInt(page, 0, 0, 1_000_000);
    const safeSize = clampInt(pageSize, 20, 1, 500);
    const offset = safePage * safeSize;
    if (mainCat === 0 && subCat === 0) {
      return this.db
        .query(
          `SELECT m.*, c.nickname AS seller_name
           FROM market_listings m JOIN characters c ON c.id = m.seller_id
           WHERE m.status = 0 AND m.expires_at > ? AND (m.item_expire_ms <= 0 OR m.item_expire_ms > ?)
           ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
        )
        .all(now, now, safeSize, offset) as MarketListingRow[];
    }
    return this.db
      .query(
        `SELECT m.*, c.nickname AS seller_name
         FROM market_listings m JOIN characters c ON c.id = m.seller_id
         WHERE m.status = 0 AND m.expires_at > ? AND (m.item_expire_ms <= 0 OR m.item_expire_ms > ?)
           AND m.main_cat = ? AND (? = 0 OR m.sub_cat = ?)
         ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      )
      .all(now, now, mainCat, subCat, subCat, safeSize, offset) as MarketListingRow[];
  }

  public searchMarket(
    keyword: string,
    itemIds: number[],
    page = 0,
    pageSize = 20,
    sortType = 0,
    stackableItemIds?: ReadonlySet<number>,
  ): MarketListingRow[] {
    const now = Date.now();
    this.reclaimExpiredMarketListings(now, stackableItemIds);
    const orderBy = GameDatabase.marketOrderClause(sortType);
    const safePage = clampInt(page, 0, 0, 1_000_000);
    const safeSize = clampInt(pageSize, 20, 1, 500);
    const offset = safePage * safeSize;
    if (keyword.length === 0 && itemIds.length === 0) {
      return this.db
        .query(
          `SELECT m.*, c.nickname AS seller_name
           FROM market_listings m JOIN characters c ON c.id = m.seller_id
           WHERE m.status = 0 AND m.expires_at > ? AND (m.item_expire_ms <= 0 OR m.item_expire_ms > ?)
           ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
        )
        .all(now, now, safeSize, offset) as MarketListingRow[];
    }
    if (keyword.length === 0) {
      const safeIds = itemIds.map((id) => Math.trunc(id)).filter((id) => Number.isFinite(id) && id > 0);
      if (safeIds.length === 0) return [];
      return this.db
        .query(
          `SELECT m.*, c.nickname AS seller_name
           FROM market_listings m JOIN characters c ON c.id = m.seller_id
           WHERE m.status = 0 AND m.expires_at > ? AND (m.item_expire_ms <= 0 OR m.item_expire_ms > ?)
             AND m.item_id IN (SELECT value FROM json_each(?))
           ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
        )
        .all(now, now, JSON.stringify(safeIds), safeSize, offset) as MarketListingRow[];
    }
    const escaped = `%${escapeLike(keyword)}%`;
    if (itemIds.length > 0) {
      const safeIds = itemIds.map((id) => Math.trunc(id)).filter((id) => Number.isFinite(id) && id > 0);
      if (safeIds.length > 0) {
        // Use SQLite json_each(?) as a single bind parameter so large custom catalogs never hit SQLITE_MAX_VARIABLE_NUMBER.
        return this.db
          .query(
            `SELECT m.*, c.nickname AS seller_name
             FROM market_listings m JOIN characters c ON c.id = m.seller_id
             WHERE m.status = 0 AND m.expires_at > ? AND (m.item_expire_ms <= 0 OR m.item_expire_ms > ?)
               AND (LOWER(c.nickname) LIKE LOWER(?) ESCAPE '\\' OR m.item_id IN (SELECT value FROM json_each(?)))
             ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
          )
          .all(now, now, escaped, JSON.stringify(safeIds), safeSize, offset) as MarketListingRow[];
      }
    }
    return this.db
      .query(
        `SELECT m.*, c.nickname AS seller_name
         FROM market_listings m JOIN characters c ON c.id = m.seller_id
         WHERE m.status = 0 AND m.expires_at > ? AND (m.item_expire_ms <= 0 OR m.item_expire_ms > ?)
           AND LOWER(c.nickname) LIKE LOWER(?) ESCAPE '\\'
         ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      )
      .all(now, now, escaped, safeSize, offset) as MarketListingRow[];
  }

  public cancelMarketListing(
    sellerId: number,
    listingOrItemId: number,
    allowItemIdFallback = true,
    stackableItemIds?: ReadonlySet<number>,
  ): { ok: boolean; itemId: number } {
    if (!isPosInt(sellerId) || !isPosInt(listingOrItemId)) return { ok: false, itemId: 0 };
    return this.db.transaction(() => {
      let l = this.getMarketListingById(listingOrItemId);
      if (!l || l.seller_id !== sellerId || l.status !== 0) {
        l = allowItemIdFallback
          ? ((this.db
              .query(
                `SELECT m.*, c.nickname AS seller_name
                 FROM market_listings m
                 JOIN characters c ON c.id = m.seller_id
                 WHERE m.seller_id = ? AND m.item_id = ? AND m.status = 0
                 ORDER BY m.id DESC LIMIT 1`,
              )
              .get(sellerId, listingOrItemId) as MarketListingRow | null) ?? null)
          : null;
      }
      if (!l) return { ok: false, itemId: 0 };
      const upd = this.db
        .query("UPDATE market_listings SET status = 3 WHERE id = ? AND seller_id = ? AND status = 0")
        .run(l.id, sellerId);
      if (upd.changes === 0) return { ok: false, itemId: 0 };
      this.addOrStackInventoryItem(
        sellerId,
        l.item_id,
        l.quantity,
        l.item_expire_ms,
        l.custom_text ?? "",
        0xff,
        Boolean(stackableItemIds?.has(l.item_id)),
      );
      return { ok: true, itemId: l.item_id };
    })();
  }

  /** Atomically cancel an active market listing strictly by primary-key ID and return the item to its seller. */
  public adminCancelMarketListing(
    listingId: number,
    stackableItemIds?: ReadonlySet<number>,
  ): { ok: true; sellerId: number; itemId: number; quantity: number } | { ok: false } {
    if (!isPosInt(listingId)) return { ok: false };
    return this.db.transaction(
      (): { ok: true; sellerId: number; itemId: number; quantity: number } | { ok: false } => {
        const l = this.getMarketListingById(listingId);
        if (!l || l.status !== 0) return { ok: false };
        const upd = this.db
          .query("UPDATE market_listings SET status = 3 WHERE id = ? AND status = 0")
          .run(l.id);
        if (upd.changes === 0) return { ok: false };
        this.addOrStackInventoryItem(
          l.seller_id,
          l.item_id,
          l.quantity,
          l.item_expire_ms,
          l.custom_text ?? "",
          0xff,
          Boolean(stackableItemIds?.has(l.item_id)),
        );
        return { ok: true, sellerId: l.seller_id, itemId: l.item_id, quantity: l.quantity };
      },
    )();
  }

  public buyMarketListing(
    buyerId: number,
    listingId: number,
    taxBps = 0,
    maxInventoryItems = 0,
    stackableItemIds?: ReadonlySet<number>,
  ):
    | { ok: true; listing: MarketListingRow; item: InventoryRow; buyerLucci: number; tax: number; netProceeds: number }
    | { ok: false; code: number } {
    if (!isPosInt(buyerId) || !isPosInt(listingId)) return { ok: false, code: -45 };
    // Signed i16 error codes matching CA.exe sub_5DFE6D (L423352):
    //   -45 = UMErrAlreadySoldOut, -41 = UMErrInvalidSeller, -43 = UMErrNotEnoughLucci, -14 = UMErrInvalidItem/Full
    const clampedBps = clampInt(taxBps, 0, 0, 5000);
    const maxCap = Number.isFinite(maxInventoryItems) ? Math.max(0, Math.trunc(maxInventoryItems)) : 0;
    return this.db.transaction(() => {
      const now = Date.now();
      const l = this.getMarketListingById(listingId);
      if (!l || l.status !== 0 || l.expires_at <= now || (l.item_expire_ms > 0 && l.item_expire_ms <= now)) {
        return { ok: false, code: -45 } as const;
      }
      if (l.seller_id === buyerId) return { ok: false, code: -41 } as const;
      const neededSlots = this.countNewInventorySlotsNeeded(
        buyerId,
        [{ itemId: l.item_id, quantity: l.quantity, expireMs: l.item_expire_ms, customText: l.custom_text ?? "" }],
        stackableItemIds,
      );
      if (maxCap > 0 && this.countInventoryItems(buyerId) + neededSlots > maxCap) return { ok: false, code: -14 } as const;
      const buyer = this.getCharacterById(buyerId);
      if (!buyer || buyer.lucci < l.price) return { ok: false, code: -43 } as const;
      const tax = clampedBps > 0 ? Math.floor((l.price * clampedBps) / 10_000) : 0;
      const netProceeds = Math.max(0, l.price - tax);
      const upd = this.db
        .query(
          `UPDATE market_listings SET status = 1, price = ?
           WHERE id = ? AND status = 0 AND expires_at > ? AND (item_expire_ms <= 0 OR item_expire_ms > ?)`,
        )
        .run(netProceeds, listingId, now, now);
      if (upd.changes === 0) return { ok: false, code: -45 } as const;
      const buyerLucci = this.adjustLucci(buyerId, -l.price);
      const item = this.addOrStackInventoryItem(
        buyerId,
        l.item_id,
        l.quantity,
        l.item_expire_ms,
        l.custom_text ?? "",
        0xff,
        Boolean(stackableItemIds?.has(l.item_id)),
      );
      return { ok: true, listing: l, item, buyerLucci, tax, netProceeds } as const;
    })();
  }

  /**
   * Overflow-safe claimable proceeds sum capped just past `MAX_U32` (`4_294_967_296`).
   * Clamping each row to `4_294_967_296` inside `LIMIT 1_000_000` cursor batches bounds every SQL `SUM()`
   * to `<= 4.295e15 < Number.MAX_SAFE_INTEGER << INT64_MAX`, preventing both SQLite integer overflow
   * and IEEE-754 precision loss while still completing in 1 query for all sellers under 1M sold rows.
   */
  private sumClaimableMarketLucci(sellerId: number): { displayTotal: number; exceedsU32: boolean; exactTotal: bigint } {
    const maxU32Big = BigInt(MAX_U32);
    let total = 0n;
    let lastId = 0;
    for (;;) {
      const chunk = this.db
        .query(
          `SELECT COUNT(*) AS cnt, MAX(id) AS max_id,
                  COALESCE(SUM(CASE WHEN price <= 0 THEN 0 WHEN price > 4294967296 THEN 4294967296 ELSE price END), 0) AS s
           FROM (
             SELECT id, price FROM market_listings
             WHERE seller_id = ? AND status = 1 AND id > ?
             ORDER BY id ASC
             LIMIT 1000000
           )`,
        )
        .get(sellerId, lastId) as { cnt: number; max_id: number | null; s: number };
      if (!chunk || chunk.cnt === 0 || chunk.max_id === null) break;
      total += BigInt(Math.trunc(chunk.s));
      if (total > maxU32Big) {
        return { displayTotal: MAX_U32, exceedsU32: true, exactTotal: total };
      }
      lastId = chunk.max_id;
      if (chunk.cnt < 1_000_000) break;
    }
    return { displayTotal: Number(total), exceedsU32: false, exactTotal: total };
  }

  public getClaimableMarketLucci(sellerId: number): number {
    if (!isPosInt(sellerId)) return 0;
    return this.sumClaimableMarketLucci(sellerId).displayTotal;
  }

  public claimMarketProceeds(sellerId: number, withdrawAmount: number): { claimed: number; remaining: number } {
    if (!isPosInt(sellerId)) return { claimed: 0, remaining: 0 };
    return this.db.transaction(() => {
      // Overflow-safe sum capped just past MAX_U32 so proceeds > MAX_U32 (even > INT64_MAX) never
      // throw integer overflow, lose float precision, or get silently wiped on full-u32 withdraw.
      const { displayTotal, exceedsU32, exactTotal } = this.sumClaimableMarketLucci(sellerId);
      const seller = this.getCharacterById(sellerId);
      if (!seller || exactTotal <= 0n || !Number.isFinite(withdrawAmount)) {
        return { claimed: 0, remaining: displayTotal };
      }
      // Never silently burn proceeds above MAX_U32; cap actual withdrawal to remaining wallet headroom.
      const headroom = Math.max(0, MAX_U32 - seller.lucci);
      if (headroom <= 0) return { claimed: 0, remaining: displayTotal };
      const req = withdrawAmount === 0 ? Math.min(displayTotal, headroom) : Math.trunc(withdrawAmount);
      if (req <= 0 || req > headroom || (!exceedsU32 && BigInt(req) > exactTotal)) {
        return { claimed: 0, remaining: displayTotal };
      }
      if (!exceedsU32 && BigInt(req) === exactTotal) {
        this.db.query("UPDATE market_listings SET status = 3 WHERE seller_id = ? AND status = 1").run(sellerId);
        this.adjustLucci(sellerId, req);
        return { claimed: req, remaining: 0 };
      }
      // Real CA.exe C->S 332 (sub_5DF3EA L422964): u8 playerIdx, u32 withdrawAmount (j__atol from edit box).
      // Always honor withdrawAmount first so listing id=1 never shadows withdrawing 1 Lucci!
      // Drain in bounded 1,000-row cursor chunks and credit only `req - need` so >1,000 sold rows can never print Lucci.
      let need = req;
      let lastId = 0;
      while (need > 0) {
        const rows = this.db
          .query(
            "SELECT id, price FROM market_listings WHERE seller_id = ? AND status = 1 AND id > ? ORDER BY id ASC LIMIT 1000",
          )
          .all(sellerId, lastId) as Array<{ id: number; price: number }>;
        if (rows.length === 0) break;
        for (const row of rows) {
          lastId = row.id;
          if (need <= 0) break;
          if (row.price <= 0) continue;
          if (row.price <= need) {
            this.db.query("UPDATE market_listings SET status = 3 WHERE id = ?").run(row.id);
            need -= row.price;
          } else {
            // SQL-side integer subtraction preserves exact 64-bit precision even if row.price > MAX_SAFE_INTEGER.
            this.db.query("UPDATE market_listings SET price = price - ? WHERE id = ?").run(need, row.id);
            need = 0;
          }
        }
      }
      const claimed = req - need;
      if (claimed > 0) {
        this.adjustLucci(sellerId, claimed);
      }
      return { claimed, remaining: this.getClaimableMarketLucci(sellerId) };
    })();
  }

  public getSellerActiveListingIds(sellerId: number, stackableItemIds?: ReadonlySet<number>): number[] {
    if (!isPosInt(sellerId)) return [];
    const now = Date.now();
    this.reclaimExpiredMarketListings(now, stackableItemIds);
    const rows = this.db
      .query(
        `SELECT id FROM market_listings
         WHERE seller_id = ? AND (status = 1 OR (status = 0 AND expires_at > ? AND (item_expire_ms <= 0 OR item_expire_ms > ?)))
         ORDER BY id DESC LIMIT 500`,
      )
      .all(sellerId, now, now) as Array<{ id: number }>;
    return rows.map((r) => r.id);
  }

  // ---- Password / Nickname / Quests / Reports / Basket ----

  public async updatePassword(accountId: number, newPassword: string): Promise<void> {
    if (!isPosInt(accountId)) return;
    const hash = await Bun.password.hash(newPassword, this.hashOptions);
    this.db.query("UPDATE accounts SET password_hash = ? WHERE id = ?").run(hash, accountId);
  }

  public async verifyAccountPassword(accountId: number, password: string): Promise<boolean> {
    if (!isPosInt(accountId)) return false;
    const acc = this.getAccountById(accountId);
    if (!acc) return false;
    return Bun.password.verify(password, acc.password_hash);
  }

  public renameCharacter(charId: number, newNickname: string): boolean {
    if (!isPosInt(charId)) return false;
    const clean = newNickname.trim();
    if (codePointLength(clean) < 2 || codePointLength(clean) > TW34_NAME_MAX || /[\x00-\x1f\x7f]/.test(clean) || hasUnencodableCp950(clean)) {
      return false;
    }
    return this.db.transaction(() => {
      if (this.isNicknameTaken(clean)) return false;
      const res = this.db.query("UPDATE characters SET nickname = ? WHERE id = ?").run(clean, charId);
      return res.changes > 0;
    })();
  }

  public getQuest(charId: number, questId: number): { quest_id: number; step: number; progress: number; completed: number } | null {
    if (!isPosInt(charId) || !isPosInt(questId)) return null;
    return (
      (this.db
        .query("SELECT quest_id, step, progress, completed FROM quests WHERE char_id = ? AND quest_id = ?")
        .get(charId, questId) as { quest_id: number; step: number; progress: number; completed: number } | null) ?? null
    );
  }

  public advanceQuest(charId: number, questId: number, step: number, complete = false): number {
    if (!isPosInt(charId)) return 0;
    if (!Number.isInteger(questId) || questId < 1 || questId > MAX_U32) return 0;
    const safeStep = clampInt(step, 0, 0, MAX_U32);
    const now = Date.now();
    this.db
      .query(
        `INSERT INTO quests (char_id, quest_id, step, progress, completed, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)
         ON CONFLICT(char_id, quest_id) DO UPDATE SET
           step = MAX(step, excluded.step),
           progress = MIN(?, progress + 1),
           completed = MAX(completed, excluded.completed),
           updated_at = excluded.updated_at`,
      )
      .run(charId, questId, safeStep, complete ? 1 : 0, now, MAX_U32);
    const row = this.getQuest(charId, questId);
    return row?.progress ?? 1;
  }

  public addReport(
    reporterId: number,
    targetName: string,
    reasonCode: number,
    subCode: number,
    description: string,
    maxPerReporter = 200,
    maxTotal = 10_000,
    targetCharId = 0,
  ): number | null {
    if (!isPosInt(reporterId)) return null;
    const safeReason = clampInt(reasonCode, 0, 0, MAX_U32);
    const safeSub = clampInt(subCode, 0, 0, MAX_U32);
    const safePerRep = clampInt(maxPerReporter, 200, 0, 1_000_000);
    const safeMaxTotal = clampInt(maxTotal, 10_000, 0, 1_000_000);
    const safeTargetId = clampInt(targetCharId, 0, 0, MAX_U32);
    return this.db.transaction(() => {
      const ownCnt = (
        this.db.query("SELECT COUNT(*) AS c FROM reports WHERE reporter_id = ?").get(reporterId) as { c: number }
      ).c;
      if (ownCnt >= safePerRep) return null;
      const totalCnt = (this.db.query("SELECT COUNT(*) AS c FROM reports").get() as { c: number }).c;
      if (totalCnt >= safeMaxTotal) return null;
      const res = this.db
        .query(
          "INSERT INTO reports (reporter_id, target_char_id, target_name, reason_code, sub_code, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(reporterId, safeTargetId, targetName, safeReason, safeSub, description, Date.now());
      return Number(res.lastInsertRowid);
    })();
  }

  public listReports(
    limit = 50,
    targetName?: string,
  ): Array<{
    id: number;
    reporter_id: number;
    reporter_nick: string;
    target_char_id: number;
    target_name: string;
    reason_code: number;
    sub_code: number;
    description: string;
    created_at: number;
  }> {
    const cap = clampInt(limit, 50, 1, 500);
    if (targetName && targetName.trim().length > 0) {
      const q = targetName.trim();
      return this.db
        .query(
          `SELECT r.id, r.reporter_id, c.nickname AS reporter_nick, r.target_char_id,
                  COALESCE(tc.nickname, r.target_name) AS target_name,
                  r.reason_code, r.sub_code, r.description, r.created_at
             FROM reports r
             JOIN characters c ON c.id = r.reporter_id
             LEFT JOIN characters tc ON r.target_char_id > 0 AND tc.id = r.target_char_id
            WHERE COALESCE(tc.nickname, r.target_name) = ? COLLATE NOCASE
               OR r.target_name = ? COLLATE NOCASE
            ORDER BY r.id DESC
            LIMIT ?`,
        )
        .all(q, q, cap) as Array<{
        id: number;
        reporter_id: number;
        reporter_nick: string;
        target_char_id: number;
        target_name: string;
        reason_code: number;
        sub_code: number;
        description: string;
        created_at: number;
      }>;
    }
    return this.db
      .query(
        `SELECT r.id, r.reporter_id, c.nickname AS reporter_nick, r.target_char_id,
                COALESCE(tc.nickname, r.target_name) AS target_name,
                r.reason_code, r.sub_code, r.description, r.created_at
           FROM reports r
           JOIN characters c ON c.id = r.reporter_id
           LEFT JOIN characters tc ON r.target_char_id > 0 AND tc.id = r.target_char_id
          ORDER BY r.id DESC
          LIMIT ?`,
      )
      .all(cap) as Array<{
      id: number;
      reporter_id: number;
      reporter_nick: string;
      target_char_id: number;
      target_name: string;
      reason_code: number;
      sub_code: number;
      description: string;
      created_at: number;
    }>;
  }

  public deleteReport(reportId: number): boolean {
    if (!Number.isInteger(reportId) || reportId <= 0) return false;
    const res = this.db.query("DELETE FROM reports WHERE id = ?").run(reportId);
    return res.changes > 0;
  }

  public pruneOldReports(olderThanDays: number, now = Date.now()): number {
    if (!Number.isFinite(olderThanDays) || !Number.isFinite(now)) return 0;
    const cutoff = now - Math.max(0, olderThanDays) * 86_400_000;
    const res = this.db.query("DELETE FROM reports WHERE created_at <= ?").run(cutoff);
    return Number(res.changes);
  }

  /** List guilds with master nickname and active member count for GM inspection CLI. */
  public listGuildsSummary(
    limit = 50,
  ): Array<{
    id: number;
    name: string;
    master_nick: string;
    join_mode: number;
    points: number;
    member_count: number;
    member_limit: number;
  }> {
    const cap = clampInt(limit, 50, 1, 500);
    return this.db
      .query(
        `SELECT g.id, g.name, COALESCE(m.nickname, '(none)') AS master_nick,
                g.join_mode, g.points, g.member_limit,
                (SELECT COUNT(*) FROM characters c WHERE c.guild_id = g.id) AS member_count
           FROM guilds g
           LEFT JOIN characters m ON m.id = g.master_id
          ORDER BY g.points DESC, g.id ASC
          LIMIT ?`,
      )
      .all(cap) as Array<{
      id: number;
      name: string;
      master_nick: string;
      join_mode: number;
      points: number;
      member_count: number;
      member_limit: number;
    }>;
  }

  /** List active UserMarket listings (`status = 0`) with seller nickname for GM inspection CLI. */
  public listActiveMarketSummary(
    limit = 50,
  ): Array<{
    id: number;
    seller_nick: string;
    item_id: number;
    quantity: number;
    price: number;
    expires_at: number;
  }> {
    const cap = clampInt(limit, 50, 1, 500);
    return this.db
      .query(
        `SELECT ml.id, COALESCE(c.nickname, '(unknown)') AS seller_nick,
                ml.item_id, ml.quantity, ml.price, ml.expires_at
           FROM market_listings ml
           LEFT JOIN characters c ON c.id = ml.seller_id
          WHERE ml.status = 0
          ORDER BY ml.id DESC
          LIMIT ?`,
      )
      .all(cap) as Array<{
      id: number;
      seller_nick: string;
      item_id: number;
      quantity: number;
      price: number;
      expires_at: number;
    }>;
  }

  public listBasket(charId: number): Array<{ id: number; item_id: number; param_a: number; param_b: number; label: string }> {
    if (!isPosInt(charId)) return [];
    return this.db
      .query("SELECT id, item_id, param_a, param_b, label FROM basket_items WHERE char_id = ? ORDER BY id ASC LIMIT 128")
      .all(charId) as Array<{ id: number; item_id: number; param_a: number; param_b: number; label: string }>;
  }

  public addBasketItem(charId: number, itemId: number, label = "", maxItems = 64): number {
    if (!isPosInt(charId)) return 0;
    if (!Number.isInteger(itemId) || itemId < 1 || itemId > MAX_U32) return 0;
    const safeMax = clampInt(maxItems, 64, 0, 1000);
    return this.db.transaction(() => {
      const countRow = this.db
        .query("SELECT COUNT(*) AS c FROM basket_items WHERE char_id = ?")
        .get(charId) as { c: number };
      if (countRow.c >= safeMax) return 0;
      const res = this.db
        .query("INSERT INTO basket_items (char_id, item_id, param_a, param_b, label, created_at) VALUES (?, ?, 1, 0, ?, ?)")
        .run(charId, itemId, label, Date.now());
      return Number(res.lastInsertRowid);
    })();
  }

  public clearBasket(charId: number): void {
    if (!isPosInt(charId)) return;
    this.db.query("DELETE FROM basket_items WHERE char_id = ?").run(charId);
  }

  /**
   * Atomically claim one QMark daily roulette slot in SQLite (survives server restarts).
   * Returns the updated daily count on success, or null when `maxClaims` is already reached.
   */
  public tryConsumeDailyQmark(charId: number, twDay: number, maxClaims: number): number | null {
    if (!isPosInt(charId)) return null;
    if (!Number.isInteger(twDay) || !Number.isFinite(maxClaims)) return null;
    const safeMaxClaims = Math.max(0, Math.min(1_000_000, Math.trunc(maxClaims)));
    return this.db.transaction(() => {
      const row = this.db
        .query("SELECT tw_day, count FROM qmark_daily WHERE char_id = ?")
        .get(charId) as { tw_day: number; count: number } | null;
      const used = row && row.tw_day === twDay ? row.count : 0;
      if (used >= safeMaxClaims) return null;
      const next = used + 1;
      this.db
        .query(
          `INSERT INTO qmark_daily (char_id, tw_day, count) VALUES (?, ?, ?)
           ON CONFLICT(char_id) DO UPDATE SET tw_day = excluded.tw_day, count = excluded.count`,
        )
        .run(charId, twDay, next);
      return next;
    })();
  }

  public listCoupons(limit = 500): CouponRow[] {
    const safeLimit = clampInt(limit, 500, 1, 5000);
    return this.db
      .query("SELECT code, item_id, quantity, days, max_uses, used_count, expires_at FROM coupons ORDER BY code ASC LIMIT ?")
      .all(safeLimit) as CouponRow[];
  }

  /**
   * Atomically delete an account and cascade-delete its characters/inventory/listings/couples.
   * Refuses deletion if any character owned by the account is `guilds.master_id` (requires explicit disband first),
   * and dissolves active couple rows explicitly even if foreign keys are temporarily inspected offline.
   */
  public deleteAccount(
    accountId: number,
  ):
    | { ok: true; deletedNicknames: string[] }
    | { ok: false; reason: "not_found" }
    | { ok: false; reason: "guild_master"; guildId: number; guildName: string; masterNickname: string } {
    if (!isPosInt(accountId)) return { ok: false, reason: "not_found" };
    return this.db.transaction(():
      | { ok: true; deletedNicknames: string[] }
      | { ok: false; reason: "not_found" }
      | { ok: false; reason: "guild_master"; guildId: number; guildName: string; masterNickname: string } => {
      const acc = this.db.query("SELECT id FROM accounts WHERE id = ?").get(accountId) as { id: number } | null;
      if (!acc) return { ok: false, reason: "not_found" };
      const chars = this.db
        .query("SELECT id, nickname FROM characters WHERE account_id = ? ORDER BY id ASC LIMIT 32")
        .all(accountId) as Array<{ id: number; nickname: string }>;
      for (const ch of chars) {
        const ownedGuild = this.db
          .query("SELECT id, name FROM guilds WHERE master_id = ? LIMIT 1")
          .get(ch.id) as { id: number; name: string } | null;
        if (ownedGuild) {
          return {
            ok: false,
            reason: "guild_master",
            guildId: ownedGuild.id,
            guildName: ownedGuild.name,
            masterNickname: ch.nickname,
          };
        }
      }
      for (const ch of chars) {
        this.breakCouple(ch.id);
      }
      const res = this.db.query("DELETE FROM accounts WHERE id = ?").run(accountId);
      if (res.changes <= 0) return { ok: false, reason: "not_found" };
      return { ok: true, deletedNicknames: chars.map((c) => c.nickname) };
    })();
  }

  /** Query coupon redemption audit history (`coupon_redemptions.redeemed_at`), newest first. */
  public listCouponRedemptions(code?: string, limit = 50): CouponRedemptionRow[] {
    const safeLimit = clampInt(limit, 50, 1, 500);
    const trimmed = code?.trim();
    if (trimmed) {
      return this.db
        .query(
          `SELECT r.code, r.account_id, a.username, r.redeemed_at
           FROM coupon_redemptions r
           LEFT JOIN accounts a ON a.id = r.account_id
           WHERE r.code = ? COLLATE NOCASE
           ORDER BY r.redeemed_at DESC, r.account_id DESC
           LIMIT ?`,
        )
        .all(trimmed, safeLimit) as CouponRedemptionRow[];
    }
    return this.db
      .query(
        `SELECT r.code, r.account_id, a.username, r.redeemed_at
         FROM coupon_redemptions r
         LEFT JOIN accounts a ON a.id = r.account_id
         ORDER BY r.redeemed_at DESC, r.account_id DESC
         LIMIT ?`,
      )
      .all(safeLimit) as CouponRedemptionRow[];
  }

  public deleteCoupon(code: string): boolean {
    const trimmed = code.trim();
    if (!trimmed) return false;
    const res = this.db.query("DELETE FROM coupons WHERE code = ? COLLATE NOCASE").run(trimmed);
    return res.changes > 0;
  }

  /** Delete expired inventory rows and return both deleted row count and distinct affected character IDs. */
  public pruneExpiredInventoryDetailed(now = Date.now()): { count: number; charIds: number[] } {
    if (!Number.isFinite(now)) return { count: 0, charIds: [] };
    const safeNow = Math.trunc(now);
    return this.db.transaction(() => {
      const rows = this.db
        .query("SELECT DISTINCT char_id FROM inventory WHERE expire_ms > 0 AND expire_ms <= ?")
        .all(safeNow) as Array<{ char_id: number }>;
      if (rows.length === 0) return { count: 0, charIds: [] };
      const res = this.db
        .query("DELETE FROM inventory WHERE expire_ms > 0 AND expire_ms <= ?")
        .run(safeNow);
      return { count: res.changes, charIds: rows.map((r) => r.char_id) };
    })();
  }

  public pruneExpiredInventory(now = Date.now()): number {
    return this.pruneExpiredInventoryDetailed(now).count;
  }

  public pruneOldReadMemos(olderThanMs: number, now = Date.now()): number {
    if (!Number.isFinite(olderThanMs) || !Number.isFinite(now)) return 0;
    const cutoff = now - Math.max(0, Math.trunc(olderThanMs));
    const res = this.db
      .query("DELETE FROM memos WHERE is_read != 0 AND created_at < ?")
      .run(cutoff);
    return res.changes;
  }

  public pruneStaleQmarkDaily(currentTwDay: number): number {
    if (!Number.isFinite(currentTwDay)) return 0;
    const res = this.db
      .query("DELETE FROM qmark_daily WHERE tw_day < ?")
      .run(Math.trunc(currentTwDay));
    return res.changes;
  }

  public pruneExpiredGifts(now = Date.now()): number {
    if (!Number.isFinite(now)) return 0;
    const res = this.db
      .query("DELETE FROM gifts WHERE claimed = 0 AND expire_at > 0 AND expire_at <= ?")
      .run(Math.trunc(now));
    return res.changes;
  }
}
