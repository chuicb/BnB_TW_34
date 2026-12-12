/**
 * Phase 210: admin CLI contract closure — the GM/admin surface is the only stream-driven operator
 * console; a silent mismatch between HELP (what operators read), the dispatch switch (what actually
 * runs), COMMAND_MAX_POSITIONAL (arity limits) and the per-command flag allow-lists would mean
 * operator footguns (e.g. `ban alice 12` permanently banning when `--hours` was missing, or a
 * typo'd flag silently ignored). Re-derives the whole contract from `src/tools/adminCli.ts` text
 * and locks the closure, plus behavioral probes through the real parser with an in-memory DB.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GameDatabase } from "../src/db/database.ts";
import { runAdminCommand } from "../src/tools/adminCli.ts";

const SRC_PATH = join(import.meta.dir, "..", "src", "tools", "adminCli.ts");
const source = readFileSync(SRC_PATH, "utf8");

function extractBetween(startRe: RegExp, endRe: RegExp): string {
  const start = source.match(startRe);
  if (!start || start.index === undefined) throw new Error(`pattern not found: ${startRe}`);
  const from = start.index + start[0].length;
  const end = source.slice(from).match(endRe);
  if (!end || end.index === undefined) throw new Error(`pattern not found: ${endRe}`);
  return source.slice(from, from + end.index);
}

const HELP_BLOCK = extractBetween(/const HELP_TEXT = `/, /`;/);
const HELP_COMMANDS = [...HELP_BLOCK.matchAll(/^  ([a-z][a-z0-9-]*)(?:\s|$)/gm)].map((m) => m[1]!);
const HELP_SET = new Set(HELP_COMMANDS);

/** Extract every HELP entry block (header line + indented continuation lines) keyed by command. */
function extractHelpBlocks(): Map<string, string> {
  const blocks = new Map<string, string>();
  let current: string | null = null;
  for (const line of HELP_BLOCK.split("\n")) {
    const m = line.match(/^  ([a-z][a-z0-9-]*)(?:\s|$)/);
    if (m) {
      current = m[1]!;
      blocks.set(current, line);
      continue;
    }
    if (current !== null) {
      if (line === "" || /^  [a-z]/.test(line)) {
        current = null;
        continue;
      }
      blocks.set(current, `${blocks.get(current)!}\n${line}`);
    }
  }
  return blocks;
}
const HELP_SECTIONS = extractHelpBlocks();

/** Dispatch targets: `if (cmd === "name")` and `case "name":`. */
const DISPATCH = new Set<string>([
  ...[...source.matchAll(/cmd === "([a-z0-9-]+)"/g)].map((m) => m[1]!),
  ...[...source.matchAll(/case "([a-z0-9-]+)":/g)].map((m) => m[1]!),
]);

const MAX_POSITIONAL_BLOCK = extractBetween(/const COMMAND_MAX_POSITIONAL: Record<string, number> = \{/, /\};/);
const MAX_POSITIONAL = new Map<string, number>(
  [...MAX_POSITIONAL_BLOCK.matchAll(/^  "?([a-z0-9-]+)"?: (\d+),/gm)].map((m) => [m[1]!, Number(m[2])]),
);

const FLAGS_BLOCK = extractBetween(/const COMMAND_FLAGS: Record<string, ReadonlySet<string>> = \{/, /\};\n/);
const COMMAND_FLAG_SETS = new Map<string, string[]>(
  [...FLAGS_BLOCK.matchAll(/^  "?([a-z0-9-]+)"?: new Set\(\[([^\]]*)\]\)/gm)].map((m) => [
    m[1]!,
    [...m[2]!.matchAll(/"([a-z0-9-]+)"/g)].map((mm) => mm[1]!),
  ]),
);

const VALUE_FLAGS = new Set([...extractBetween(/const VALUE_FLAGS = new Set\(\[/, /\]\);/).matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]!));
const BOOLEAN_FLAGS = new Set([...extractBetween(/const BOOLEAN_FLAGS = new Set\(\[/, /\]\);/).matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]!));

describe("Phase 210: admin CLI contract closure", () => {
  test("HELP commands === dispatch commands (\u00b1 reserved help); every implemented command is documented and vice-versa", () => {
    expect(HELP_COMMANDS.length, "HELP must enumerate the command surface").toBeGreaterThanOrEqual(40);
    expect(DISPATCH.size, "dispatch must enumerate the command surface").toBeGreaterThanOrEqual(40);
    // dispatch = HELP ∪ {help}; nothing else
    expect([...DISPATCH].sort()).toEqual([...HELP_SET, "help"].sort());
    // no duplicates in the HELP listing
    expect(HELP_COMMANDS.length).toBe(HELP_SET.size);
  });

  test("COMMAND_MAX_POSITIONAL covers the dispatch surface (except variadic send-memo and pseudo help)", () => {
    const expected = new Set([...DISPATCH]);
    expected.delete("help");
    expected.delete("send-memo");
    expect([...MAX_POSITIONAL.keys()].sort()).toEqual([...expected].sort());
    for (const [cmd, max] of MAX_POSITIONAL) {
      expect(max, `${cmd} arity`).toBeGreaterThanOrEqual(1);
      expect(max, `${cmd} arity`).toBeLessThanOrEqual(8);
    }
    // no typo'd/dead limits: every key must be a real dispatch target
    for (const key of MAX_POSITIONAL.keys()) expect(DISPATCH.has(key), `arity for unknown command ${key}`).toBe(true);
  });

  test("COMMAND_FLAGS keys are real commands; flags exist in VALUE/BOOLEAN sets; sets are disjoint", () => {
    for (const cmd of COMMAND_FLAG_SETS.keys()) expect(DISPATCH.has(cmd), `flags for unknown command ${cmd}`).toBe(true);
    for (const [cmd, flags] of COMMAND_FLAG_SETS) {
      for (const f of flags) {
        expect(VALUE_FLAGS.has(f) || BOOLEAN_FLAGS.has(f), `${cmd}: unknown flag --${f}`).toBe(true);
      }
    }
    for (const f of BOOLEAN_FLAGS) expect(VALUE_FLAGS.has(f), `--${f} in both BOOLEAN and VALUE sets`).toBe(false);
    // A duplicated literal in a `new Set([...])` array would silently dedupe — detect it in the raw text.
    for (const m of FLAGS_BLOCK.matchAll(/new Set\(\[([^\]]*)\]\)/g)) {
      const tokens = [...m[1]!.matchAll(/"([a-z0-9-]+)"/g)].map((mm) => mm[1]!);
      expect(new Set(tokens).size, `duplicate flag literal in Set: ${tokens.sort().join(",")}`).toBe(tokens.length);
    }
    // Every VALUE_FLAGS entry is either used by at least one command or in a documented HELP line — no dead flags.
    const allCmdFlags = new Set<string>();
    for (const flags of COMMAND_FLAG_SETS.values()) for (const f of flags) allCmdFlags.add(f);
    for (const f of VALUE_FLAGS) expect(allCmdFlags.has(f), `dead VALUE flag --${f}`).toBe(true);
    for (const f of BOOLEAN_FLAGS) expect(f === "help" || allCmdFlags.has(f), `dead BOOLEAN flag --${f}`).toBe(true);
  });

  test("HELP documentation matches the per-command flag allow-lists exactly", () => {
    for (const [cmd, block] of HELP_SECTIONS) {
      const doc = new Set([...block.matchAll(/--([a-z0-9-]+)/g)].map((m) => m[1]!));
      const allowed = new Set(COMMAND_FLAG_SETS.get(cmd) ?? []);
      for (const f of allowed) expect(doc.has(f), `${cmd}: allowed flag --${f} undocumented in HELP`).toBe(true);
      for (const f of doc) {
        expect(f === "help" || allowed.has(f), `${cmd}: HELP documents --${f} but allow-list does not`).toBe(true);
      }
      // flags mentioned anywhere in HELP must exist in the global flag sets
      for (const f of doc) {
        expect(f === "help" || VALUE_FLAGS.has(f) || BOOLEAN_FLAGS.has(f), `${cmd}: HELP mentions unknown flag --${f}`).toBe(true);
      }
    }
  });

  describe("parser behavior (real runAdminCommand, in-memory DB)", () => {
    let db: GameDatabase | null = null;
    afterEach(() => {
      try {
        db?.close();
      } catch {
        /* close race */
      }
      db = null;
    });
    const makeDb = (): GameDatabase => {
      db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
      return db;
    };

    test("help / --help / no args all return the HELP text", async () => {
      expect(await runAdminCommand(makeDb(), ["help"])).toContain("Commands:");
      expect(await runAdminCommand(makeDb(), [])).toContain("Commands:");
      expect(await runAdminCommand(makeDb(), ["stats", "--help"])).toContain("Commands:");
    });

    test("stats succeeds and mentions accounts; excess positional args are rejected", async () => {
      const out = await runAdminCommand(makeDb(), ["stats"]);
      expect(out).toContain("accounts");
      await expect(runAdminCommand(makeDb(), ["stats", "extra"])).rejects.toThrow(/Too many arguments/);
    });

    test("unknown command throws with the command name", async () => {
      await expect(runAdminCommand(makeDb(), ["frobnicate"])).rejects.toThrow(/Unknown command: frobnicate/);
    });

    test("unknown flag / missing value / boolean-flag-with-value / flag-on-unflagged-command all reject", async () => {
      await expect(runAdminCommand(makeDb(), ["ban", "alice", "--bogus"])).rejects.toThrow(/Unknown flag: --bogus/);
      await expect(runAdminCommand(makeDb(), ["ban", "alice", "--hours"])).rejects.toThrow(/Missing value for flag: --hours/);
      await expect(runAdminCommand(makeDb(), ["send-memo", "nick", "body", "--force=x"])).rejects.toThrow(/does not accept a value/);
      await expect(runAdminCommand(makeDb(), ["unban", "alice", "--hours", "5"])).rejects.toThrow(/not supported/);
      // `--flag=value` form with a boolean flag also rejects
      await expect(runAdminCommand(makeDb(), ["send-memo", "body", "--force=yes"])).rejects.toThrow(/does not accept a value/);
      // send-memo requires nickname + body; missing body is a deterministic usage error
      await expect(runAdminCommand(makeDb(), ["send-memo", "nick"])).rejects.toThrow(/Usage: send-memo/);
    });

    test("integer coercion errors are deterministic (requireInt stays strict)", async () => {
      await expect(runAdminCommand(makeDb(), ["give-lucci", "alice", "12.5"])).rejects.toThrow(/Invalid integer/);
      await expect(runAdminCommand(makeDb(), ["give-lucci", "alice", "0x10"])).rejects.toThrow(/Invalid integer/);
      await expect(runAdminCommand(makeDb(), ["give-lucci", "alice", "99999999999999999999999"])).rejects.toThrow(/Invalid integer/);
      await expect(runAdminCommand(makeDb(), ["ban", "alice", "extra1", "extra2", "extra3"])).rejects.toThrow(/Too many arguments/);
      // `--` separator: everything after it is positional, so arity is enforced on it too
      await expect(runAdminCommand(makeDb(), ["stats", "--", "one", "two"])).rejects.toThrow(/Too many arguments/);
    });
  });
});
