import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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
