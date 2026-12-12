PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS accounts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  cash_balance  INTEGER NOT NULL DEFAULT 10000,
  is_gm         INTEGER NOT NULL DEFAULT 0,
  ban_until     INTEGER,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS characters (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id    INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  slot_index    INTEGER NOT NULL DEFAULT 0,
  nickname      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  gender        INTEGER NOT NULL DEFAULT 0,
  char_id       INTEGER NOT NULL DEFAULT 0,
  level         INTEGER NOT NULL DEFAULT 1,
  exp           INTEGER NOT NULL DEFAULT 0,
  lucci         INTEGER NOT NULL DEFAULT 50000,
  wins          INTEGER NOT NULL DEFAULT 0,
  losses        INTEGER NOT NULL DEFAULT 0,
  draws         INTEGER NOT NULL DEFAULT 0,
  kills         INTEGER NOT NULL DEFAULT 0,
  points        INTEGER NOT NULL DEFAULT 0,
  region        TEXT NOT NULL DEFAULT '台灣',
  email         TEXT NOT NULL DEFAULT '',
  custom_title  TEXT NOT NULL DEFAULT '',
  title_style   INTEGER NOT NULL DEFAULT 0,
  intro         TEXT NOT NULL DEFAULT '',
  guild_id      INTEGER NOT NULL DEFAULT 0,
  guild_grade   INTEGER NOT NULL DEFAULT 0,
  emblem_a      INTEGER NOT NULL DEFAULT 0,
  emblem_b      INTEGER NOT NULL DEFAULT 0,
  emblem_c      INTEGER NOT NULL DEFAULT 0,
  status_flag   INTEGER NOT NULL DEFAULT 0,
  UNIQUE(account_id, slot_index)
);

CREATE TABLE IF NOT EXISTS inventory (
  uid           INTEGER PRIMARY KEY AUTOINCREMENT,
  char_id       INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id       INTEGER NOT NULL,
  equip_slot    INTEGER NOT NULL DEFAULT 255,
  quantity      INTEGER NOT NULL DEFAULT 1,
  custom_text   TEXT NOT NULL DEFAULT '',
  expire_ms     INTEGER NOT NULL DEFAULT 0,
  flags         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS macros (
  char_id       INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  slot_idx      INTEGER NOT NULL CHECK(slot_idx BETWEEN 0 AND 7),
  item_id       INTEGER NOT NULL DEFAULT 0,
  text          TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(char_id, slot_idx)
);

CREATE TABLE IF NOT EXISTS gifts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  to_char_id     INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  sender_char_id INTEGER NOT NULL DEFAULT 0,
  sender_name    TEXT NOT NULL,
  gift_type      INTEGER NOT NULL DEFAULT 200,
  item_id        INTEGER NOT NULL,
  qty_or_days    INTEGER NOT NULL DEFAULT 1,
  message        TEXT NOT NULL DEFAULT '',
  claimed        INTEGER NOT NULL DEFAULT 0,
  expire_at      INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  to_char_id    INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  from_char_id  INTEGER NOT NULL DEFAULT 0,
  from_name     TEXT NOT NULL,
  body          TEXT NOT NULL,
  is_read       INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS couples (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  char_a_id     INTEGER NOT NULL UNIQUE REFERENCES characters(id) ON DELETE CASCADE,
  char_b_id     INTEGER NOT NULL UNIQUE REFERENCES characters(id) ON DELETE CASCADE,
  ring_level    INTEGER NOT NULL DEFAULT 1,
  points        INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guilds (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  master_id     INTEGER NOT NULL REFERENCES characters(id),
  join_mode     INTEGER NOT NULL DEFAULT 0,
  min_level     INTEGER NOT NULL DEFAULT 1,
  member_limit  INTEGER NOT NULL DEFAULT 50,
  mark          INTEGER NOT NULL DEFAULT 0,
  tag           TEXT NOT NULL DEFAULT '',
  intro         TEXT NOT NULL DEFAULT '',
  notice        TEXT NOT NULL DEFAULT '',
  points        INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guild_posts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id       INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  is_notice      INTEGER NOT NULL DEFAULT 0,
  author_char_id INTEGER NOT NULL DEFAULT 0,
  author_name    TEXT NOT NULL,
  title          TEXT NOT NULL DEFAULT '',
  body           TEXT NOT NULL,
  created_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guild_requests (
  guild_id      INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  char_id       INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  message       TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  PRIMARY KEY(guild_id, char_id)
);

CREATE TABLE IF NOT EXISTS market_listings (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id      INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id        INTEGER NOT NULL,
  main_cat       INTEGER NOT NULL DEFAULT 0,
  sub_cat        INTEGER NOT NULL DEFAULT 0,
  price          INTEGER NOT NULL,
  quantity       INTEGER NOT NULL DEFAULT 1,
  item_expire_ms INTEGER NOT NULL DEFAULT 0,
  custom_text    TEXT NOT NULL DEFAULT '',
  status         INTEGER NOT NULL DEFAULT 0,
  expires_at     INTEGER NOT NULL,
  created_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS coupons (
  code          TEXT PRIMARY KEY COLLATE NOCASE,
  item_id       INTEGER NOT NULL,
  quantity      INTEGER NOT NULL DEFAULT 1,
  days          INTEGER NOT NULL DEFAULT 0,
  max_uses      INTEGER NOT NULL DEFAULT 1000,
  used_count    INTEGER NOT NULL DEFAULT 0,
  expires_at    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS coupon_redemptions (
  code          TEXT NOT NULL REFERENCES coupons(code) ON DELETE CASCADE,
  account_id    INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  redeemed_at   INTEGER NOT NULL,
  PRIMARY KEY(code, account_id)
);

CREATE TABLE IF NOT EXISTS quests (
  char_id       INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  quest_id      INTEGER NOT NULL,
  step          INTEGER NOT NULL DEFAULT 0,
  progress      INTEGER NOT NULL DEFAULT 0,
  completed     INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY(char_id, quest_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id    INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  target_char_id INTEGER NOT NULL DEFAULT 0,
  target_name    TEXT NOT NULL,
  reason_code    INTEGER NOT NULL,
  sub_code       INTEGER NOT NULL,
  description    TEXT NOT NULL,
  created_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS basket_items (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  char_id       INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id       INTEGER NOT NULL,
  param_a       INTEGER NOT NULL DEFAULT 0,
  param_b       INTEGER NOT NULL DEFAULT 0,
  label         TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS qmark_daily (
  char_id       INTEGER PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
  tw_day        INTEGER NOT NULL,
  count         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS schema_meta (
  key           TEXT PRIMARY KEY,
  value         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_characters_guild_id ON characters(guild_id);
CREATE INDEX IF NOT EXISTS idx_characters_exp_wins ON characters(exp DESC, wins DESC, id ASC);
CREATE INDEX IF NOT EXISTS idx_guilds_points ON guilds(points DESC, id ASC);
CREATE INDEX IF NOT EXISTS idx_inventory_char_id ON inventory(char_id);
CREATE INDEX IF NOT EXISTS idx_inventory_char_item ON inventory(char_id, item_id);
CREATE INDEX IF NOT EXISTS idx_inventory_expire ON inventory(expire_ms);
CREATE INDEX IF NOT EXISTS idx_gifts_to_char_claimed ON gifts(to_char_id, claimed);
CREATE INDEX IF NOT EXISTS idx_gifts_claimed_expire ON gifts(claimed, expire_at);
CREATE INDEX IF NOT EXISTS idx_memos_to_char_read ON memos(to_char_id, is_read);
CREATE INDEX IF NOT EXISTS idx_market_listings_status_cat ON market_listings(status, main_cat, sub_cat);
CREATE INDEX IF NOT EXISTS idx_market_listings_seller_status ON market_listings(seller_id, status);
CREATE INDEX IF NOT EXISTS idx_market_listings_status_expires ON market_listings(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_guild_posts_guild_notice ON guild_posts(guild_id, is_notice);
CREATE INDEX IF NOT EXISTS idx_basket_items_char_id ON basket_items(char_id);
CREATE INDEX IF NOT EXISTS idx_reports_target_name ON reports(target_name);
CREATE INDEX IF NOT EXISTS idx_reports_created_at ON reports(created_at);
CREATE INDEX IF NOT EXISTS idx_market_listings_status_item ON market_listings(status, item_id, price);
-- FK-cascade support indexes (2026-12-12 #121): every ON DELETE CASCADE child column
-- must be reachable by an index whose leftmost column is the FK column — without it the
-- cascade degenerates into a full child-table scan per parent delete (foreign_keys=ON
-- is enforced connection-wide). Both tables here are created fresh from this file on every
-- boot (their FKs are original columns), so these indexes are always applicable.
-- idx_reports_reporter_id lives in runMigrations() instead: reports.reporter_id did not
-- exist in the oldest supported legacy reports table, and schema.sql executes before
-- column migrations.
-- idx_guilds_master_id (#146): guilds.master_id has no ON DELETE action (NO ACTION,
-- guarded by deleteAccount's explicit guild-master refusal), so it is not part of the FK
-- cascade set — but it is the one FK column with no leftmost covering index, and
-- deleteAccount's pre-check runs `SELECT id, name FROM guilds WHERE master_id = ?` once
-- per owned character. master_id is an original guilds column, so this is safe on every
-- boot shape (fresh and legacy).
CREATE INDEX IF NOT EXISTS idx_guilds_master_id ON guilds(master_id);
CREATE INDEX IF NOT EXISTS idx_guild_requests_char_id ON guild_requests(char_id);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_account_id ON coupon_redemptions(account_id);

