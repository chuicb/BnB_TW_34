import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Static routing/documentation parity, NOT proof of semantic implementation.
// CS 119 is an explicitly unused/reserved entry included in both inventories.
test("Phase 166: documented C→S opcodes match router cases, including reserved 119", () => {
  const root = join(import.meta.dir, "..", "..");
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  const docs = ["03_CS_GENERAL_AND_GAME.md", "04_CS_EXTENDED.md"]
    .map((name) => read(`docs/packets/${name}`)).join("\n");
  const documented = new Set([...docs.matchAll(/(?:^### |^\| )`(\d+)`/gm)].map((m) => Number(m[1])));
  const cases = [...read("server/src/handlers/router.ts").matchAll(/case (\d+):/g)].map((m) => Number(m[1]));
  const sorted = (values: Iterable<number>) => [...values].sort((a, b) => a - b);
  expect(new Set(cases).size).toBe(cases.length);
  expect(sorted(cases)).toEqual(sorted(documented));
  expect(documented.has(119)).toBe(true);
  expect(documented.size).toBe(235); // 234 active/documented + unused CS 119
});

// S->C parity guard: any opcode the server can actually emit must be documented in the
// S->C packet docs (packets/05..07). Catches wiring a new S->C writer to an opcode the
// docs never audited, which would silently ship an undocumented wire contract.
test("Phase 185: every emitted S->C opcode appears in packets/05..07 docs", () => {
  const root = join(import.meta.dir, "..", "..");
  const docs = ["05_SC_CONNECT_AND_COMMON.md", "06_SC_LOBBY_ROOM_GAME.md", "07_SC_SHOP_TRADE_MARKET_SQUARE.md"]
    .map((name) => readFileSync(join(root, "docs/packets", name), "utf8"))
    .join("\n");
  const srcDir = join(root, "server/src");
  const emitted = new Set<number>();
  for (const file of expandTsFiles(srcDir)) {
    const text = readFileSync(file, "utf8");
    // Literal opcode writers (`withOpcode(NN, ...)` / `sendEmpty(NN)`). Typed-union
    // parameters (e.g. `op: 192 | 2 | 1 | 51`) are compile-time enumerated and were
    // verified to stay within the documented set; dynamic `withOpcode(var)` is not used.
    for (const m of text.matchAll(/withOpcode\((\d+)/g)) {
      emitted.add(Number(m[1]));
    }
    for (const m of text.matchAll(/sendEmpty\((\d+)/g)) {
      emitted.add(Number(m[1]));
    }
  }
  expect(emitted.size).toBeGreaterThan(150); // sanity: scan must actually find writers
  const undocumented = [...emitted].filter((n) => !docs.includes(`\`${n}\``)).sort((a, b) => a - b);
  expect(undocumented).toEqual([]);
});

function expandTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...expandTsFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}
