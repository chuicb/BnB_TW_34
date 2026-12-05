/**
 * SQLite persistence layer powered by bun:sqlite (WAL mode).
 */

import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface AccountRow {
  id: number;
  username: string;
  password_hash: string;
  cash_balance: number;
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

export interface MacroRow {
  char_id: number;
  slot_idx: number;
  item_id: number;
  text: string;
}

export interface GiftRow {
  id: number;
  to_char_id: number;
  sender_name: string;
  gift_type: number;
  item_id: number;
  qty_or_days: number;
  message: string;
  claimed: number;
  created_at: number;
}

export interface MemoRow {
  id: number;
  to_char_id: number;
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
  mark: number;
  tag: string;
  intro: string;
  notice: string;
  points: number;
  member_count: number;
  created_at: number;
}

export interface GuildPostRow {
  id: number;
  guild_id: number;
  is_notice: number;
  author_name: string;
  title: string;
  body: string;
  created_at: number;
}

export interface GuildRequestRow {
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
  status: number;
  expires_at: number;
  created_at: number;
}

export class GameDatabase {
  public readonly db: Database;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath, { create: true });
    const schemaPath = join(import.meta.dir, "schema.sql");
    this.db.exec(readFileSync(schemaPath, "utf8"));
    this.seedDefaults();
  }

  public close(): void {
    this.db.close(false);
  }

  private seedDefaults(): void {
    // Seed a welcome coupon code for easy testing
    this.db
      .query(
        `INSERT OR IGNORE INTO coupons (code, item_id, quantity, days, max_uses, used_count)
         VALUES ('WELCOME2026', 1001, 10, 0, 10000, 0)`,
      )
      .run();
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

  public async createAccount(
    username: string,
    password: string,
    nickname = username,
    gender = 0,
  ): Promise<{ account: AccountRow; character: CharacterRow }> {
    const now = Date.now();
    const hash = await Bun.password.hash(password, { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 });
    const insertAcc = this.db.query(
      "INSERT INTO accounts (username, password_hash, cash_balance, created_at) VALUES (?, ?, 10000, ?)",
    );
    const accRes = insertAcc.run(username, hash, now);
    const accountId = Number(accRes.lastInsertRowid);

    const uniqueNick = this.isNicknameTaken(nickname) ? `${nickname}_${accountId}` : nickname;
    const insertChar = this.db.query(
      `INSERT INTO characters (account_id, slot_index, nickname, gender, level, exp, lucci)
       VALUES (?, 0, ?, ?, 1, 0, 50000)`,
    );
    const charRes = insertChar.run(accountId, uniqueNick, gender & 0xff);
    const charId = Number(charRes.lastInsertRowid);

    // Starter items: needle x20, shield x10, dart x10
    const addInv = this.db.query(
      "INSERT INTO inventory (char_id, item_id, equip_slot, quantity, custom_text, expire_ms, flags) VALUES (?, ?, 0, ?, '', 0, 0)",
    );
    addInv.run(charId, 1001, 20);
    addInv.run(charId, 1002, 10);
    addInv.run(charId, 1003, 10);

    const account = this.db.query("SELECT * FROM accounts WHERE id = ?").get(accountId) as AccountRow;
    const character = this.db.query("SELECT * FROM characters WHERE id = ?").get(charId) as CharacterRow;
    return { account, character };
  }

  public async verifyLogin(
    username: string,
    password: string,
    autoRegister: boolean,
  ): Promise<
    | { ok: true; account: AccountRow; character: CharacterRow }
    | { ok: false; code: "not_found" | "wrong_password" | "banned"; banUntil?: number }
  > {
    const existing = this.findAccountByUsername(username);
    if (!existing) {
      if (!autoRegister) return { ok: false, code: "not_found" };
      const created = await this.createAccount(username, password, username, 0);
      return { ok: true, ...created };
    }
    if (existing.ban_until !== null && existing.ban_until > Date.now()) {
      return { ok: false, code: "banned", banUntil: existing.ban_until };
    }
    const valid = await Bun.password.verify(password, existing.password_hash);
    if (!valid) return { ok: false, code: "wrong_password" };

    let character = this.getPrimaryCharacter(existing.id);
    if (!character) {
      const nick = this.isNicknameTaken(username) ? `${username}_${existing.id}` : username;
      this.db
        .query("INSERT INTO characters (account_id, slot_index, nickname, gender) VALUES (?, 0, ?, 0)")
        .run(existing.id, nick);
      character = this.getPrimaryCharacter(existing.id)!;
    }
    return { ok: true, account: existing, character };
  }

  public getAccountById(id: number): AccountRow | null {
    return (this.db.query("SELECT * FROM accounts WHERE id = ?").get(id) as AccountRow | null) ?? null;
  }

  public adjustCash(accountId: number, delta: number): number {
    this.db.query("UPDATE accounts SET cash_balance = MAX(0, cash_balance + ?) WHERE id = ?").run(delta, accountId);
    const row = this.db.query("SELECT cash_balance FROM accounts WHERE id = ?").get(accountId) as {
      cash_balance: number;
    };
    return row.cash_balance;
  }

  // ---- Characters ----

  public getPrimaryCharacter(accountId: number): CharacterRow | null {
    return (
      (this.db
        .query("SELECT * FROM characters WHERE account_id = ? ORDER BY slot_index ASC LIMIT 1")
        .get(accountId) as CharacterRow | null) ?? null
    );
  }

  public getCharacterById(charId: number): CharacterRow | null {
    return (this.db.query("SELECT * FROM characters WHERE id = ?").get(charId) as CharacterRow | null) ?? null;
  }

  public getCharacterByNickname(nickname: string): CharacterRow | null {
    return (
      (this.db.query("SELECT * FROM characters WHERE nickname = ?").get(nickname) as CharacterRow | null) ?? null
    );
  }

  public getGuildName(guildId: number): string {
    if (guildId <= 0) return "";
    const row = this.db.query("SELECT name FROM guilds WHERE id = ?").get(guildId) as { name: string } | null;
    return row?.name ?? "";
  }

  public updateCharacterCharId(charId: number, selectedChar: number): void {
    this.db.query("UPDATE characters SET char_id = ? WHERE id = ?").run(selectedChar & 0xff, charId);
  }

  public updateCharacterProfile(
    charId: number,
    fields: { gender?: number; region?: string; email?: string; intro?: string; customTitle?: string; titleStyle?: number },
  ): void {
    const cur = this.getCharacterById(charId);
    if (!cur) return;
    this.db
      .query(
        `UPDATE characters SET gender = ?, region = ?, email = ?, intro = ?, custom_title = ?, title_style = ? WHERE id = ?`,
      )
      .run(
        fields.gender ?? cur.gender,
        fields.region ?? cur.region,
        fields.email ?? cur.email,
        fields.intro ?? cur.intro,
        fields.customTitle ?? cur.custom_title,
        fields.titleStyle ?? cur.title_style,
        charId,
      );
  }

  public adjustLucci(charId: number, delta: number): number {
    this.db.query("UPDATE characters SET lucci = MAX(0, lucci + ?) WHERE id = ?").run(delta, charId);
    const row = this.db.query("SELECT lucci FROM characters WHERE id = ?").get(charId) as { lucci: number };
    return row.lucci;
  }

  public applyMatchReward(
    charId: number,
    outcome: "win" | "loss" | "draw",
    gainedExp: number,
    gainedLucci: number,
    kills: number,
  ): { character: CharacterRow; leveledUp: boolean } {
    const cur = this.getCharacterById(charId)!;
    const newExp = cur.exp + gainedExp;
    const newLevel = Math.min(999, Math.floor(newExp / 1000) + 1);
    const leveledUp = newLevel > cur.level;
    const winInc = outcome === "win" ? 1 : 0;
    const lossInc = outcome === "loss" ? 1 : 0;
    const drawInc = outcome === "draw" ? 1 : 0;
    this.db
      .query(
        `UPDATE characters
         SET exp = ?, level = ?, lucci = lucci + ?, wins = wins + ?, losses = losses + ?, draws = draws + ?, kills = kills + ?
         WHERE id = ?`,
      )
      .run(newExp, newLevel, gainedLucci, winInc, lossInc, drawInc, kills, charId);
    return { character: this.getCharacterById(charId)!, leveledUp };
  }

  // ---- Inventory & Macros ----

  public getInventory(charId: number): InventoryRow[] {
    return this.db.query("SELECT * FROM inventory WHERE char_id = ? ORDER BY uid ASC").all(charId) as InventoryRow[];
  }

  public getInventoryItem(charId: number, uid: number): InventoryRow | null {
    return (
      (this.db
        .query("SELECT * FROM inventory WHERE char_id = ? AND uid = ?")
        .get(charId, uid) as InventoryRow | null) ?? null
    );
  }

  public getInventoryByItemId(charId: number, itemId: number): InventoryRow | null {
    return (
      (this.db
        .query("SELECT * FROM inventory WHERE char_id = ? AND item_id = ? ORDER BY uid ASC LIMIT 1")
        .get(charId, itemId) as InventoryRow | null) ?? null
    );
  }

  /**
   * Resolve an inventory row by either DB `uid` or catalog `item_id`.
   * CA.exe's 200-byte CInventory entry stores `item_id` at byte `+0` (used by sub_6000F5,
   * sub_6047F4, sub_604DAE, sub_606E15), while older clients/tests pass `uid`.
   */
  public resolveInventoryItem(charId: number, idOrItemId: number): InventoryRow | null {
    if (idOrItemId <= 0) return null;
    return this.getInventoryItem(charId, idOrItemId) ?? this.getInventoryByItemId(charId, idOrItemId);
  }

  public addInventoryItem(
    charId: number,
    itemId: number,
    quantity = 1,
    expireMs = 0,
    customText = "",
    equipSlot = 0,
  ): InventoryRow {
    const res = this.db
      .query(
        `INSERT INTO inventory (char_id, item_id, equip_slot, quantity, custom_text, expire_ms, flags)
         VALUES (?, ?, ?, ?, ?, ?, 0)`,
      )
      .run(charId, itemId, equipSlot, quantity, customText, expireMs);
    return this.db
      .query("SELECT * FROM inventory WHERE uid = ?")
      .get(Number(res.lastInsertRowid)) as InventoryRow;
  }

  public deleteInventoryItem(charId: number, uid: number): boolean {
    const res = this.db.query("DELETE FROM inventory WHERE char_id = ? AND uid = ?").run(charId, uid);
    return res.changes > 0;
  }

  public updateInventoryEquip(charId: number, uid: number, equipSlot: number): void {
    this.db.query("UPDATE inventory SET equip_slot = ? WHERE char_id = ? AND uid = ?").run(equipSlot, charId, uid);
  }

  public updateInventoryText(charId: number, uid: number, text: string): void {
    this.db.query("UPDATE inventory SET custom_text = ? WHERE char_id = ? AND uid = ?").run(text, charId, uid);
  }

  public getMacros(charId: number): MacroRow[] {
    const rows = this.db
      .query("SELECT * FROM macros WHERE char_id = ? ORDER BY slot_idx ASC")
      .all(charId) as MacroRow[];
    const map = new Map(rows.map((r) => [r.slot_idx, r]));
    const full: MacroRow[] = [];
    for (let i = 0; i < 8; i++) {
      full.push(map.get(i) ?? { char_id: charId, slot_idx: i, item_id: 0, text: "" });
    }
    return full;
  }

  public setMacro(charId: number, slotIdx: number, itemId: number, text: string): void {
    if (slotIdx < 0 || slotIdx > 7) return;
    this.db
      .query(
        `INSERT INTO macros (char_id, slot_idx, item_id, text) VALUES (?, ?, ?, ?)
         ON CONFLICT(char_id, slot_idx) DO UPDATE SET item_id = excluded.item_id, text = excluded.text`,
      )
      .run(charId, slotIdx, itemId, text);
  }

  // ---- Gifts & Coupons ----

  public addGift(toCharId: number, senderName: string, itemId: number, qtyOrDays: number, message: string, giftType = 200): GiftRow {
    const res = this.db
      .query(
        `INSERT INTO gifts (to_char_id, sender_name, gift_type, item_id, qty_or_days, message, claimed, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      )
      .run(toCharId, senderName, giftType, itemId, qtyOrDays, message, Date.now());
    return this.db.query("SELECT * FROM gifts WHERE id = ?").get(Number(res.lastInsertRowid)) as GiftRow;
  }

  public getUnclaimedGifts(charId: number): GiftRow[] {
    return this.db
      .query("SELECT * FROM gifts WHERE to_char_id = ? AND claimed = 0 ORDER BY id DESC")
      .all(charId) as GiftRow[];
  }

  public claimGift(charId: number, giftId: number): GiftRow | null {
    const gift = this.db
      .query("SELECT * FROM gifts WHERE id = ? AND to_char_id = ? AND claimed = 0")
      .get(giftId, charId) as GiftRow | null;
    if (!gift) return null;
    this.db.query("UPDATE gifts SET claimed = 1 WHERE id = ?").run(giftId);
    this.addInventoryItem(charId, gift.item_id, Math.max(1, gift.qty_or_days));
    return gift;
  }

  public redeemCoupon(
    accountId: number,
    targetCharId: number,
    code: string,
  ): { ok: true; item: InventoryRow; days: number } | { ok: false; errCode: number } {
    const coupon = this.db.query("SELECT * FROM coupons WHERE code = ?").get(code) as {
      code: string;
      item_id: number;
      quantity: number;
      days: number;
      max_uses: number;
      used_count: number;
    } | null;
    if (!coupon) return { ok: false, errCode: 1 };
    if (coupon.used_count >= coupon.max_uses) return { ok: false, errCode: 2 };
    const already = this.db
      .query("SELECT 1 FROM coupon_redemptions WHERE code = ? AND account_id = ?")
      .get(coupon.code, accountId);
    if (already) return { ok: false, errCode: 3 };

    this.db
      .query("INSERT INTO coupon_redemptions (code, account_id, redeemed_at) VALUES (?, ?, ?)")
      .run(coupon.code, accountId, Date.now());
    this.db.query("UPDATE coupons SET used_count = used_count + 1 WHERE code = ?").run(coupon.code);
    const expireMs = coupon.days > 0 ? Date.now() + coupon.days * 86400000 : 0;
    const item = this.addInventoryItem(targetCharId, coupon.item_id, coupon.quantity, expireMs);
    return { ok: true, item, days: coupon.days };
  }

  // ---- Memos ----

  public addMemo(toCharId: number, fromName: string, body: string): MemoRow {
    const res = this.db
      .query("INSERT INTO memos (to_char_id, from_name, body, is_read, created_at) VALUES (?, ?, ?, 0, ?)")
      .run(toCharId, fromName, body, Date.now());
    return this.db.query("SELECT * FROM memos WHERE id = ?").get(Number(res.lastInsertRowid)) as MemoRow;
  }

  public getMemos(charId: number): MemoRow[] {
    return this.db
      .query("SELECT * FROM memos WHERE to_char_id = ? ORDER BY id DESC LIMIT 50")
      .all(charId) as MemoRow[];
  }

  public countUnreadMemos(charId: number): number {
    const row = this.db
      .query("SELECT COUNT(*) AS c FROM memos WHERE to_char_id = ? AND is_read = 0")
      .get(charId) as { c: number };
    return row.c;
  }

  public markMemoRead(charId: number, memoId: number): void {
    this.db.query("UPDATE memos SET is_read = 1 WHERE to_char_id = ? AND id = ?").run(charId, memoId);
  }

  public deleteMemo(charId: number, memoId: number): boolean {
    return this.db.query("DELETE FROM memos WHERE to_char_id = ? AND id = ?").run(charId, memoId).changes > 0;
  }

  public deleteAllMemos(charId: number): void {
    this.db.query("DELETE FROM memos WHERE to_char_id = ?").run(charId);
  }

  // ---- Couples ----

  public getCouple(charId: number): CoupleRow | null {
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
    if (charAId === charBId || this.getCouple(charAId) || this.getCouple(charBId)) return false;
    const clampedRing = Math.max(1, Math.min(6, Math.trunc(ringLevel) || 1));
    this.db
      .query("INSERT INTO couples (char_a_id, char_b_id, ring_level, points, created_at) VALUES (?, ?, ?, 0, ?)")
      .run(charAId, charBId, clampedRing, Date.now());
    return true;
  }

  public breakCouple(charId: number): number | null {
    const cp = this.getCouple(charId);
    if (!cp) return null;
    this.db.query("DELETE FROM couples WHERE id = ?").run(cp.id);
    return cp.partner_id;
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
  ): GuildRow | null {
    const master = this.getCharacterById(masterCharId);
    if (!master || master.guild_id > 0 || this.isGuildNameTaken(name)) return null;
    const res = this.db
      .query(
        `INSERT INTO guilds (name, master_id, join_mode, min_level, mark, tag, intro, notice, points, created_at)
         VALUES (?, ?, 0, 1, 0, ?, ?, ?, 0, ?)`,
      )
      .run(name, masterCharId, tag, intro, notice, Date.now());
    const guildId = Number(res.lastInsertRowid);
    this.db.query("UPDATE characters SET guild_id = ?, guild_grade = 1 WHERE id = ?").run(guildId, masterCharId);
    return this.getGuildById(guildId);
  }

  public getGuildById(guildId: number): GuildRow | null {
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
      .all(pageSize, Math.max(0, page) * pageSize) as GuildRow[];
    return { items, total };
  }

  public searchGuilds(keyword: string): GuildRow[] {
    return this.db
      .query(
        `SELECT g.*, c.nickname AS master_name,
                (SELECT COUNT(*) FROM characters m WHERE m.guild_id = g.id) AS member_count
         FROM guilds g
         JOIN characters c ON c.id = g.master_id
         WHERE g.name LIKE ?
         ORDER BY g.points DESC LIMIT 20`,
      )
      .all(`%${keyword}%`) as GuildRow[];
  }

  public getGuildMembers(guildId: number, page = 0, pageSize = 12): CharacterRow[] {
    return this.db
      .query(
        "SELECT * FROM characters WHERE guild_id = ? ORDER BY guild_grade ASC, level DESC LIMIT ? OFFSET ?",
      )
      .all(guildId, pageSize, Math.max(0, page) * pageSize) as CharacterRow[];
  }

  public searchGuildMembers(guildId: number, keyword: string): CharacterRow[] {
    return this.db
      .query("SELECT * FROM characters WHERE guild_id = ? AND nickname LIKE ? ORDER BY guild_grade ASC LIMIT 20")
      .all(guildId, `%${keyword}%`) as CharacterRow[];
  }

  public getGuildPosts(guildId: number, page = 0, pageSize = 10): { items: GuildPostRow[]; total: number } {
    const total = (
      this.db.query("SELECT COUNT(*) AS c FROM guild_posts WHERE guild_id = ?").get(guildId) as { c: number }
    ).c;
    const items = this.db
      .query("SELECT * FROM guild_posts WHERE guild_id = ? ORDER BY is_notice DESC, id DESC LIMIT ? OFFSET ?")
      .all(guildId, pageSize, Math.max(0, page) * pageSize) as GuildPostRow[];
    return { items, total };
  }

  public getGuildNotices(guildId: number, limit = 4): GuildPostRow[] {
    return this.db
      .query("SELECT * FROM guild_posts WHERE guild_id = ? AND is_notice = 1 ORDER BY id DESC LIMIT ?")
      .all(guildId, Math.max(1, limit)) as GuildPostRow[];
  }

  public addGuildPost(guildId: number, isNotice: boolean, author: string, title: string, body: string): number {
    const res = this.db
      .query(
        "INSERT INTO guild_posts (guild_id, is_notice, author_name, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(guildId, isNotice ? 1 : 0, author, title, body, Date.now());
    return Number(res.lastInsertRowid);
  }

  public editGuildPost(guildId: number, postId: number, title: string, body: string): void {
    this.db
      .query("UPDATE guild_posts SET title = ?, body = ? WHERE guild_id = ? AND id = ?")
      .run(title, body, guildId, postId);
  }

  public deleteGuildPost(guildId: number, postId: number): void {
    this.db.query("DELETE FROM guild_posts WHERE guild_id = ? AND id = ?").run(guildId, postId);
  }

  public addGuildRequest(guildId: number, charId: number, message = ""): void {
    this.db
      .query("INSERT OR REPLACE INTO guild_requests (guild_id, char_id, message, created_at) VALUES (?, ?, ?, ?)")
      .run(guildId, charId, message, Date.now());
  }

  public getGuildRequests(guildId: number): GuildRequestRow[] {
    return this.db
      .query(
        `SELECT r.*, c.nickname, c.level
         FROM guild_requests r
         JOIN characters c ON c.id = r.char_id
         WHERE r.guild_id = ? ORDER BY r.created_at ASC`,
      )
      .all(guildId) as GuildRequestRow[];
  }

  public approveGuildRequest(guildId: number, nickname: string): CharacterRow | null {
    const ch = this.getCharacterByNickname(nickname);
    if (!ch || ch.guild_id > 0) return null;
    this.db.query("DELETE FROM guild_requests WHERE guild_id = ? AND char_id = ?").run(guildId, ch.id);
    this.db.query("UPDATE characters SET guild_id = ?, guild_grade = 5 WHERE id = ?").run(guildId, ch.id);
    return this.getCharacterById(ch.id);
  }

  public getPendingGuildForChar(charId: number): GuildRow | null {
    const row = this.db
      .query("SELECT guild_id FROM guild_requests WHERE char_id = ? ORDER BY created_at DESC LIMIT 1")
      .get(charId) as { guild_id: number } | null;
    return row ? this.getGuildById(row.guild_id) : null;
  }

  public cancelGuildRequestsForChar(charId: number): number {
    const res = this.db.query("DELETE FROM guild_requests WHERE char_id = ?").run(charId);
    return Number(res.changes);
  }

  public transferGuildMaster(guildId: number, oldMasterId: number, newMasterNick: string): boolean {
    const target = this.getCharacterByNickname(newMasterNick);
    if (!target || target.guild_id !== guildId || target.id === oldMasterId) return false;
    this.db.query("UPDATE characters SET guild_grade = 2 WHERE id = ? AND guild_id = ?").run(oldMasterId, guildId);
    this.db.query("UPDATE characters SET guild_grade = 1 WHERE id = ? AND guild_id = ?").run(target.id, guildId);
    this.db.query("UPDATE guilds SET master_id = ? WHERE id = ?").run(target.id, guildId);
    return true;
  }

  public rejectGuildRequest(guildId: number, nickname: string): void {
    const ch = this.getCharacterByNickname(nickname);
    if (!ch) return;
    this.db.query("DELETE FROM guild_requests WHERE guild_id = ? AND char_id = ?").run(guildId, ch.id);
  }

  public setGuildMemberGrade(guildId: number, nickname: string, grade: number): void {
    this.db
      .query("UPDATE characters SET guild_grade = ? WHERE guild_id = ? AND nickname = ?")
      .run(grade, guildId, nickname);
  }

  public removeGuildMember(guildId: number, nickname: string): CharacterRow | null {
    const ch = this.getCharacterByNickname(nickname);
    if (!ch || ch.guild_id !== guildId) return null;
    this.db.query("UPDATE characters SET guild_id = 0, guild_grade = 0 WHERE id = ?").run(ch.id);
    return ch;
  }

  public disbandGuild(guildId: number): void {
    this.db.query("UPDATE characters SET guild_id = 0, guild_grade = 0 WHERE guild_id = ?").run(guildId);
    this.db.query("DELETE FROM guild_requests WHERE guild_id = ?").run(guildId);
    this.db.query("DELETE FROM guild_posts WHERE guild_id = ?").run(guildId);
    this.db.query("DELETE FROM guilds WHERE id = ?").run(guildId);
  }

  public updateGuildSettings(guildId: number, joinMode: number, intro: string, minLevel: number, notice: string): void {
    this.db
      .query("UPDATE guilds SET join_mode = ?, intro = ?, min_level = ?, notice = ? WHERE id = ?")
      .run(joinMode, intro, minLevel, notice, guildId);
  }

  public updateGuildMark(guildId: number, mark: number): void {
    this.db.query("UPDATE guilds SET mark = ? WHERE id = ?").run(mark >>> 0, guildId);
  }

  // ---- User Market ----

  public createMarketListing(
    sellerId: number,
    itemUid: number,
    price: number,
    mainCat = 0,
    subCat = 0,
  ): MarketListingRow | null {
    if (price <= 0) return null;
    const item = this.getInventoryItem(sellerId, itemUid);
    if (!item) return null;
    this.deleteInventoryItem(sellerId, itemUid);
    const now = Date.now();
    const res = this.db
      .query(
        `INSERT INTO market_listings (seller_id, item_id, main_cat, sub_cat, price, quantity, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(sellerId, item.item_id, mainCat, subCat, price, item.quantity, now + 3 * 86400000, now);
    return this.getMarketListingById(Number(res.lastInsertRowid));
  }

  public getMarketListingById(id: number): MarketListingRow | null {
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
        return "m.item_id ASC, m.price ASC";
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
  ): MarketListingRow[] {
    const orderBy = GameDatabase.marketOrderClause(sortType);
    if (mainCat === 0 && subCat === 0) {
      return this.db
        .query(
          `SELECT m.*, c.nickname AS seller_name
           FROM market_listings m JOIN characters c ON c.id = m.seller_id
           WHERE m.status = 0 ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
        )
        .all(pageSize, Math.max(0, page) * pageSize) as MarketListingRow[];
    }
    return this.db
      .query(
        `SELECT m.*, c.nickname AS seller_name
         FROM market_listings m JOIN characters c ON c.id = m.seller_id
         WHERE m.status = 0 AND m.main_cat = ? AND (? = 0 OR m.sub_cat = ?)
         ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      )
      .all(mainCat, subCat, subCat, pageSize, Math.max(0, page) * pageSize) as MarketListingRow[];
  }

  public searchMarket(
    keyword: string,
    itemIds: number[],
    page = 0,
    pageSize = 20,
    sortType = 0,
  ): MarketListingRow[] {
    const all = this.browseMarket(0, 0, 0, 500, sortType);
    const kw = keyword.toLowerCase();
    const idSet = new Set(itemIds);
    const matched = all.filter((l) => l.seller_name.toLowerCase().includes(kw) || idSet.has(l.item_id));
    const offset = Math.max(0, page) * pageSize;
    return matched.slice(offset, offset + pageSize);
  }

  public cancelMarketListing(sellerId: number, listingOrItemId: number): { ok: boolean; itemId: number } {
    let l = this.getMarketListingById(listingOrItemId);
    if (!l || l.seller_id !== sellerId || l.status !== 0) {
      l =
        (this.db
          .query(
            `SELECT m.*, c.nickname AS seller_name
             FROM market_listings m
             JOIN characters c ON c.id = m.seller_id
             WHERE m.seller_id = ? AND m.item_id = ? AND m.status = 0
             ORDER BY m.id DESC LIMIT 1`,
          )
          .get(sellerId, listingOrItemId) as MarketListingRow | null) ?? null;
    }
    if (!l) return { ok: false, itemId: 0 };
    this.db.query("UPDATE market_listings SET status = 3 WHERE id = ?").run(l.id);
    this.addInventoryItem(sellerId, l.item_id, l.quantity);
    return { ok: true, itemId: l.item_id };
  }

  public buyMarketListing(
    buyerId: number,
    listingId: number,
  ): { ok: true; listing: MarketListingRow; item: InventoryRow; buyerLucci: number } | { ok: false; code: number } {
    const l = this.getMarketListingById(listingId);
    // Signed i16 error codes matching CA.exe sub_5DFE6D (L423352):
    //   -45 = UMErrAlreadySoldOut, -41 = UMErrInvalidSeller, -43 = UMErrNotEnoughLucci
    if (!l || l.status !== 0) return { ok: false, code: -45 };
    if (l.seller_id === buyerId) return { ok: false, code: -41 };
    const buyer = this.getCharacterById(buyerId);
    if (!buyer || buyer.lucci < l.price) return { ok: false, code: -43 };
    const tx = this.db.transaction(() => {
      const buyerLucci = this.adjustLucci(buyerId, -l.price);
      this.db.query("UPDATE market_listings SET status = 1 WHERE id = ?").run(listingId);
      const item = this.addInventoryItem(buyerId, l.item_id, l.quantity);
      return { buyerLucci, item };
    });
    const { buyerLucci, item } = tx();
    return { ok: true, listing: l, item, buyerLucci };
  }

  public getClaimableMarketLucci(sellerId: number): number {
    const row = this.db
      .query("SELECT COALESCE(SUM(price), 0) AS s FROM market_listings WHERE seller_id = ? AND status = 1")
      .get(sellerId) as { s: number };
    return row.s;
  }

  public claimMarketProceeds(sellerId: number, amountOrListingId: number): { claimed: number; remaining: number } {
    if (amountOrListingId === 0) {
      const total = this.getClaimableMarketLucci(sellerId);
      if (total > 0) {
        this.db.query("UPDATE market_listings SET status = 3 WHERE seller_id = ? AND status = 1").run(sellerId);
        this.adjustLucci(sellerId, total);
      }
      return { claimed: total, remaining: 0 };
    }
    // Check if argument matches a specific sold listing ID owned by seller
    const l = this.getMarketListingById(amountOrListingId);
    if (l && l.seller_id === sellerId && l.status === 1) {
      this.db.query("UPDATE market_listings SET status = 3 WHERE id = ?").run(amountOrListingId);
      this.adjustLucci(sellerId, l.price);
      return { claimed: l.price, remaining: this.getClaimableMarketLucci(sellerId) };
    }
    // Real CA.exe C->S 332 (sub_5DF3EA L422964): u8 playerIdx, u32 withdrawAmount (j__atol from edit box)
    const total = this.getClaimableMarketLucci(sellerId);
    if (amountOrListingId > 0 && amountOrListingId <= total) {
      const tx = this.db.transaction(() => {
        const rows = this.db
          .query("SELECT id, price FROM market_listings WHERE seller_id = ? AND status = 1 ORDER BY id ASC")
          .all(sellerId) as Array<{ id: number; price: number }>;
        let need = amountOrListingId;
        for (const row of rows) {
          if (need <= 0) break;
          if (row.price <= need) {
            this.db.query("UPDATE market_listings SET status = 3 WHERE id = ?").run(row.id);
            need -= row.price;
          } else {
            this.db.query("UPDATE market_listings SET price = ? WHERE id = ?").run(row.price - need, row.id);
            need = 0;
          }
        }
        this.adjustLucci(sellerId, amountOrListingId);
      });
      tx();
      return { claimed: amountOrListingId, remaining: this.getClaimableMarketLucci(sellerId) };
    }
    return { claimed: 0, remaining: total };
  }

  public getSellerActiveListingIds(sellerId: number): number[] {
    const rows = this.db
      .query("SELECT id FROM market_listings WHERE seller_id = ? AND status IN (0, 1) ORDER BY id DESC")
      .all(sellerId) as Array<{ id: number }>;
    return rows.map((r) => r.id);
  }

  // ---- Password / Nickname / Quests / Reports / Basket ----

  public async updatePassword(accountId: number, newPassword: string): Promise<void> {
    const hash = await Bun.password.hash(newPassword, { algorithm: "argon2id", memoryCost: 4096, timeCost: 1 });
    this.db.query("UPDATE accounts SET password_hash = ? WHERE id = ?").run(hash, accountId);
  }

  public async verifyAccountPassword(accountId: number, password: string): Promise<boolean> {
    const acc = this.getAccountById(accountId);
    if (!acc) return false;
    return Bun.password.verify(password, acc.password_hash);
  }

  public renameCharacter(charId: number, newNickname: string): boolean {
    const clean = newNickname.trim();
    if (clean.length < 2 || clean.length > 24 || this.isNicknameTaken(clean)) return false;
    this.db.query("UPDATE characters SET nickname = ? WHERE id = ?").run(clean, charId);
    return true;
  }

  public getQuest(charId: number, questId: number): { quest_id: number; step: number; progress: number; completed: number } | null {
    return (
      (this.db
        .query("SELECT quest_id, step, progress, completed FROM quests WHERE char_id = ? AND quest_id = ?")
        .get(charId, questId) as { quest_id: number; step: number; progress: number; completed: number } | null) ?? null
    );
  }

  public advanceQuest(charId: number, questId: number, step: number, complete = false): number {
    const now = Date.now();
    this.db
      .query(
        `INSERT INTO quests (char_id, quest_id, step, progress, completed, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)
         ON CONFLICT(char_id, quest_id) DO UPDATE SET
           step = MAX(step, excluded.step),
           progress = progress + 1,
           completed = MAX(completed, excluded.completed),
           updated_at = excluded.updated_at`,
      )
      .run(charId, questId, step, complete ? 1 : 0, now);
    const row = this.getQuest(charId, questId);
    return row?.progress ?? 1;
  }

  public addReport(reporterId: number, targetName: string, reasonCode: number, subCode: number, description: string): number {
    const res = this.db
      .query(
        "INSERT INTO reports (reporter_id, target_name, reason_code, sub_code, description, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(reporterId, targetName, reasonCode, subCode, description, Date.now());
    return Number(res.lastInsertRowid);
  }

  public listBasket(charId: number): Array<{ id: number; item_id: number; param_a: number; param_b: number; label: string }> {
    return this.db
      .query("SELECT id, item_id, param_a, param_b, label FROM basket_items WHERE char_id = ? ORDER BY id ASC")
      .all(charId) as Array<{ id: number; item_id: number; param_a: number; param_b: number; label: string }>;
  }

  public addBasketItem(charId: number, itemId: number, label = ""): number {
    const res = this.db
      .query("INSERT INTO basket_items (char_id, item_id, param_a, param_b, label, created_at) VALUES (?, ?, 1, 0, ?, ?)")
      .run(charId, itemId, label, Date.now());
    return Number(res.lastInsertRowid);
  }

  public clearBasket(charId: number): void {
    this.db.query("DELETE FROM basket_items WHERE char_id = ?").run(charId);
  }
}
