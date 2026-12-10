import { describe, expect, test } from "bun:test";
import { GameDatabase } from "../src/db/database.ts";

/**
 * Regression test: the schema declares 18 REFERENCES clauses (17 ON DELETE CASCADE) and
 * `deleteAccount` relies on account -> characters -> inventory/memos/... cascading.
 * SQLite enforces foreign keys only per-connection and defaults to OFF, so the server
 * sets `PRAGMA foreign_keys = ON` at open time. These tests pin that behavior.
 */
describe("SQLite foreign_keys pragma (declared cascades must actually fire)", () => {
  test("connection enables foreign_keys and deleteAccount cascades with zero orphans", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const fk = db.db.query("PRAGMA foreign_keys").get() as { foreign_keys: number } | null;
      expect(fk?.foreign_keys).toBe(1);

      const { account, character } = await db.createAccount("fkacc", "pw-fk-123", "fkchar", 0);
      const invBefore = db.db
        .query("SELECT COUNT(*) AS n FROM inventory WHERE char_id = ?")
        .get(character.id) as { n: number };
      expect(invBefore.n).toBeGreaterThan(0);

      const res = db.deleteAccount(account.id);
      expect(res.ok).toBe(true);

      const chars = db.db.query("SELECT COUNT(*) AS n FROM characters WHERE account_id = ?").get(account.id) as { n: number };
      const inv = db.db.query("SELECT COUNT(*) AS n FROM inventory WHERE char_id = ?").get(character.id) as { n: number };
      expect(chars.n).toBe(0);
      expect(inv.n).toBe(0);

      const violations = db.db.query("PRAGMA foreign_key_check").all();
      expect(violations).toHaveLength(0);
    } finally {
      db.close();
    }
  });

  test("inserting a child row that references a missing parent fails the statement", () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      expect(() =>
        db.db
          .query(
            "INSERT INTO inventory (char_id, item_id, equip_slot, quantity, custom_text, expire_ms, flags) VALUES (?, ?, 255, 1, '', 0, 0)",
          )
          .run(999_999_999, 1),
      ).toThrow();
    } finally {
      db.close();
    }
  });
});

describe("database file permissions", () => {
  test("SQLite file is created owner-only (0600)", async () => {
    const { mkdtempSync, rmSync, statSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "bnb-db-perm-"));
    const dbPath = join(dir, "perm-test.db");
    try {
      const db = new GameDatabase(dbPath, { seedWelcomeCoupon: true });
      if (process.platform !== "win32") {
        // Owner-only on the main file, and on the lazily-created -wal/-shm sidecars too
        // (tightened again after the startup schema/seed writes).
        expect(statSync(dbPath).mode & 0o777).toBe(0o600);
        for (const suffix of ["-wal", "-shm"]) {
          try {
            expect(statSync(dbPath + suffix).mode & 0o777).toBe(0o600);
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err; // sidecar absent is fine
          }
        }
      }
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
