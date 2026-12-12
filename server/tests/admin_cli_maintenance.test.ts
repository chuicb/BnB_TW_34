/**
 * Phase 216: admin CLI maintenance & DB-command closure — the offline GM/DB surface
 * (prune-expired-items / prune-old-memos / prune-qmark / prune-expired-gifts /
 * reclaim-expired-market / set-title / rename-char / set-emblem / set-ring-level /
 * create-coupon / ban / unban) had its happy paths covered but not its validation arms.
 * These tests pin the deterministic usage-error and maintenance branches with an in-memory DB.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { GameDatabase } from "../src/db/database.ts";
import { runAdminCommand } from "../src/tools/adminCli.ts";

let db: GameDatabase | null = null;
const makeDb = (): GameDatabase => {
  db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
  return db;
};

afterEach(() => {
  try {
    db?.close();
  } catch {
    /* close race */
  }
  db = null;
});

describe("Phase 216: admin CLI maintenance commands (in-memory DB)", () => {
  test("prune-expired-items / prune-qmark / prune-expired-gifts run and report counts", async () => {
    const d = makeDb();
    expect(await runAdminCommand(d, ["prune-expired-items"])).toMatch(/Pruned \d+ expired inventory item/);
    expect(await runAdminCommand(d, ["prune-qmark"])).toMatch(/Pruned \d+ stale qmark_daily/);
    expect(await runAdminCommand(d, ["prune-expired-gifts"])).toMatch(/Pruned \d+ expired unclaimed gift/);
  });

  test("prune-old-memos validates the days argument strictly", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["prune-old-memos"])).rejects.toThrow(/Usage: prune-old-memos/);
    await expect(runAdminCommand(d, ["prune-old-memos", "0"])).rejects.toThrow(/Usage: prune-old-memos/);
    await expect(runAdminCommand(d, ["prune-old-memos", "3660"])).rejects.toThrow(/Usage: prune-old-memos/);
    await expect(runAdminCommand(d, ["prune-old-memos", "abc"])).rejects.toThrow(/Usage: prune-old-memos/);
    expect(await runAdminCommand(d, ["prune-old-memos", "30"])).toMatch(/Pruned \d+ read memo\(s\) older than 30 day\(s\)/);
  });

  test("reclaim-expired-market runs against the in-memory market tables", async () => {
    const d = makeDb();
    expect(await runAdminCommand(d, ["reclaim-expired-market"])).toMatch(/Reclaimed \d+ expired market listing/);
  });

  test("create-coupon reports usage errors deterministically and the missing itemId guard fires", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["create-coupon"])).rejects.toThrow(/Usage: create-coupon/);
    await expect(runAdminCommand(d, ["create-coupon", "CODE"])).rejects.toThrow(/Missing required integer argument: itemId/);
    await expect(runAdminCommand(d, ["create-coupon", "CODE", "notanint"])).rejects.toThrow(/Invalid integer/);
    await expect(runAdminCommand(d, ["create-coupon", "CODE", "99999999999"])).rejects.toThrow(/Invalid itemId/);
  });

  test("set-title / rename-char / set-emblem / set-ring-level usage errors are deterministic", async () => {
    const d = makeDb();
    await d.createAccount("title_user", "pass1234", "titlenick", 0);
    await expect(runAdminCommand(d, ["set-title"])).rejects.toThrow(/Usage: set-title/);
    await expect(runAdminCommand(d, ["set-title", "titlenick", "--clear", "extra"])).rejects.toThrow(
      /Usage: set-title <nickname> --clear/,
    );
    await expect(runAdminCommand(d, ["set-title", "titlenick", "--clear", "--style", "3"])).rejects.toThrow(
      /Usage: set-title <nickname> --clear/,
    );
    expect(await runAdminCommand(d, ["set-title", "titlenick", "--clear"])).toMatch(/Cleared custom title/);
    await expect(runAdminCommand(d, ["set-title", "titlenick", "bad\u0007title"])).rejects.toThrow(
      /Title must not contain/,
    );
    await expect(runAdminCommand(d, ["set-title", "titlenick", "x".repeat(33)])).rejects.toThrow(
      /Title length must be/,
    );
    await expect(runAdminCommand(d, ["set-title", "titlenick", "ok title", "--style", "256"])).rejects.toThrow(
      /--style must be an integer in 0..255/,
    );
    await expect(runAdminCommand(d, ["rename-char"])).rejects.toThrow(/Usage: rename-char/);
    await expect(runAdminCommand(d, ["rename-char", "onlyold"])).rejects.toThrow(/Usage: rename-char/);
    await expect(runAdminCommand(d, ["set-emblem"])).rejects.toThrow(/Usage: set-emblem/);
    await expect(runAdminCommand(d, ["set-emblem", "nick", "1", "2"])).rejects.toThrow(/Usage: set-emblem/);
    await expect(runAdminCommand(d, ["set-ring-level"])).rejects.toThrow(/Usage: set-ring-level/);
    await expect(runAdminCommand(d, ["set-ring-level", "nick"])).rejects.toThrow(/Usage: set-ring-level/);
  });

  test("ban without --hours bans permanently; unban lifts it again", async () => {
    const d = makeDb();
    const acc = await d.createAccount("cli_ban_user", "pass1234", "cli_ban_user", 0);
    expect(acc.account.id).toBeGreaterThan(0);
    const out = await runAdminCommand(d, ["ban", "cli_ban_user"]);
    expect(out).toContain("Banned account cli_ban_user until");
    expect(out).toContain("2099");
    const banned = d.findAccountByUsername("cli_ban_user")!;
    expect(banned.ban_until).not.toBeNull();
    expect(banned.ban_until!).toBeGreaterThan(Date.now());
    const out2 = await runAdminCommand(d, ["unban", "cli_ban_user"]);
    expect(out2).toMatch(/[Uu]nbanned/);
    expect(d.findAccountByUsername("cli_ban_user")!.ban_until).toBeNull();
  });

  test("set-title --clear on a missing character reports the not-found error", async () => {
    const d = makeDb();
    await expect(runAdminCommand(d, ["set-title", "no_such_char", "--clear"])).rejects.toThrow(/not found/i);
  });
});
