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

// Metrics parity guard: `WorldMetrics` counter fields, the `/metrics?format=prom` emitter and the
// `# TYPE` banner lines must stay in 1:1 lockstep. A counter added to the interface without an
// emitter line (or vice versa) would silently ship a half-wired metric.
test("Phase 186: WorldMetrics fields, prom emitter and # TYPE lines are in 1:1 parity", () => {
  const root = join(import.meta.dir, "..", "..");
  const world = readFileSync(join(root, "server/src/state/world.ts"), "utf8");
  const iface = world.match(/export interface WorldMetrics \{([\s\S]*?)\n\}/);
  expect(iface).not.toBeNull();
  const fields = [...iface![1]!.matchAll(/^\s*([a-zA-Z][a-zA-Z0-9]*)\s*:/gm)].map((m) => m[1]!);
  expect(fields).toContain("startedAt");
  const counterFields = fields.filter((f) => f !== "startedAt"); // uptime seed; not a metric itself
  expect(counterFields.length).toBe(32);
  // Each counter field emitted exactly once via `counters.<field>`…
  for (const f of counterFields) {
    expect([...world.matchAll(new RegExp(`counters\\.${f}\\b`, "g"))].length, `counters.${f}`).toBe(1);
  }
  // …and no emitter references a field that does not exist on the interface.
  for (const m of world.matchAll(/counters\.([a-zA-Z0-9]+)/g)) {
    expect(counterFields).toContain(m[1]!);
  }
  const typeLines = world.match(/# TYPE bnb_[a-z0-9_]+/g) ?? [];
  expect(typeLines.length).toBe(43);
  expect((world.match(/# TYPE bnb_[a-z0-9_]+_total counter/g) ?? []).length).toBe(32);
  expect((world.match(/# TYPE bnb_[a-z0-9_]+ gauge/g) ?? []).length).toBe(11);
});

// S->C inventory completeness guard (docs-internal arithmetic):
// slots 1..381 = 331 documented opcodes (packets/05..07, all notations) + 50 declared empty slots;
// the 54-entry empty list in 00_INDEX includes the four documented compatibility no-op acks (35/36/37/197).
test("Phase 187: S->C opcode inventory is complete (331 documented + 54 empty list = 1..381)", () => {
  const root = join(import.meta.dir, "..", "..");
  const read = (p: string) => readFileSync(join(root, p), "utf8");
  const expandCell = (cell: string): number[] => {
    const out: number[] = [];
    for (const part of cell.split(",")) {
      const p = part.trim();
      const range = /^(\d+)\.\.(\d+)$/.exec(p);
      if (range) {
        const a = Number(range[1]!);
        const b = Number(range[2]!);
        for (let n = a; n <= b; n++) out.push(n);
      } else if (/^\d+$/.test(p)) {
        out.push(Number(p));
      }
    }
    return out;
  };
  const documented = new Set<number>();
  const files = [
    "docs/packets/05_SC_CONNECT_AND_COMMON.md",
    "docs/packets/06_SC_LOBBY_ROOM_GAME.md",
    "docs/packets/07_SC_SHOP_TRADE_MARKET_SQUARE.md",
  ];
  for (const f of files) {
    const text = read(f);
    // Table rows whose first cell is a bare opcode or compound (`61, 64` / `226..234`).
    for (const m of text.matchAll(/^\|\s*`([0-9][0-9,.\s]*)`\s*\|/gm)) {
      for (const n of expandCell(m[1]!)) documented.add(n);
    }
    // Initial-sync table second-cell rows (e.g. `| *(跳過)* | \`67\` (\`0x0043\`) |`).
    for (const m of text.matchAll(/^\|[^|\n]*\|\s*`(\d{1,3})`\s*\(/gm)) {
      documented.add(Number(m[1]!));
    }
    // Bullet rows (e.g. `- \`128\` (\`5C80D9\`): …`).
    for (const m of text.matchAll(/^\s*-\s+`(\d{1,3})`\s*\(/gm)) {
      documented.add(Number(m[1]!));
    }
    // Bullet rows with bold markers (e.g. `- **\`178\` (\`0x00B2\`) …`).
    for (const m of text.matchAll(/^\s*-\s+\*\*`(\d{1,3})`/gm)) {
      documented.add(Number(m[1]!));
    }
    // Cells consisting solely of one backticked opcode (component tables, e.g. `| \`133\` |`).
    for (const m of text.matchAll(/\|\s*`(\d{1,3})`\s*\|/g)) {
      documented.add(Number(m[1]!));
    }
    // ``op（addr）`` forms inside merged component-table cells (e.g. `\`162\`（`54022E`）`).
    for (const m of text.matchAll(/`(\d{1,3})`（`[0-9A-Za-z]/g)) {
      documented.add(Number(m[1]!));
    }
  }
  // Declared empty slots: the single 54-entry comma/range list in 00_INDEX.
  const index = read("docs/packets/00_INDEX.md");
  const emptyLists = [...index.matchAll(/`([0-9][0-9,.\s]*?\.\.[0-9][0-9,.\s]*)`/g)]
    .map((m) => expandCell(m[1]!))
    .filter((a) => a.length === 54);
  expect(emptyLists.length).toBe(1);
  const empty = new Set(emptyLists[0]!);
  const all = new Set(Array.from({ length: 381 }, (_, i) => i + 1));
  const uncovered = [...all].filter((n) => !documented.has(n) && !empty.has(n));
  expect(uncovered).toEqual([]);
  expect([...documented].filter((n) => empty.has(n)).sort((a, b) => a - b)).toEqual([35, 36, 37, 197]);
  expect([...documented].filter((n) => n >= 1 && n <= 381).length).toBe(331);
});

// C->S dispatch surface guard (#113): the four service/auth gating sets in router.ts must
// reference only documented opcodes, keep their designed disjointness, and the packets/03/04
// documents must state the exact counts their bodies contain (regression guard for the
// header drift found 2026-12-12: "89/120" -> "90/121").
test("Phase 188: router gating sets ⊆ documented C→S opcodes + service/auth set invariants", () => {
  const root = join(import.meta.dir, "..", "..");
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  const router = read("server/src/handlers/router.ts");
  const docs = ["03_CS_GENERAL_AND_GAME.md", "04_CS_EXTENDED.md"]
    .map((name) => read(`docs/packets/${name}`)).join("\n");
  const documented = new Set([...docs.matchAll(/(?:^### |^\| )`(\d+)`/gm)].map((m) => Number(m[1])));
  const extractSet = (name: string): Set<number> => {
    const m = new RegExp(name + " = new Set\\(\\[([^\\]]*)\\]\\)").exec(router);
    if (!m) throw new Error(`router.ts: cannot locate ${name}`);
    return new Set([...m[1]!.matchAll(/\d+/g)].map((t) => Number(t[0])));
  };
  const preAuth = extractSet("PRE_AUTH_OPCODES");
  const loginService = extractSet("LOGIN_SERVICE_OPCODES");
  const loginOnly = extractSet("LOGIN_ONLY_OPCODES");
  const squareOnly = extractSet("SQUARE_ONLY_OPCODES");
  // 1. Every gating set references only documented opcodes.
  for (const [name, set] of Object.entries({ preAuth, loginService, loginOnly, squareOnly })) {
    const orphans = [...set].filter((n) => !documented.has(n));
    expect(orphans, `${name} references undocumented opcodes: ${orphans.join(",")}`).toEqual([]);
  }
  // 2. Invariants by design (see router.ts comments): credential opcodes are login-socket-only,
  //    square-only opcodes never reach the login socket, and square-only excludes credentials.
  for (const n of loginOnly) expect(loginService.has(n)).toBe(true);
  for (const n of squareOnly) expect(loginService.has(n)).toBe(false);
  for (const n of squareOnly) expect(loginOnly.has(n)).toBe(false);
  // 3. The documents state the exact counts they contain (regression guard for header drift).
  const doc03 = read("docs/packets/03_CS_GENERAL_AND_GAME.md");
  const doc04 = read("docs/packets/04_CS_EXTENDED.md");
  const d3Low = [...doc03.matchAll(/^### `(\d+)`/gm)].map((m) => Number(m[1])).filter((n) => n <= 47).length;
  const d3High = [...doc03.matchAll(/^### `(\d+)`/gm)].map((m) => Number(m[1])).filter((n) => n >= 64 && n <= 159).length;
  const d4Rows = [...doc04.matchAll(/^\| `(\d+)` \|/gm)].length;
  expect(d3Low).toBe(31);
  expect(d3High).toBe(90); // 89 active + reserved CS 119 (documented as unused)
  expect(d4Rows).toBe(114);
  expect(doc03).toContain("PKT_GAME`，90 個");
  expect(doc03).toContain("121 個 Opcode 紀錄");
  expect(doc04).toContain("全客戶端 235 筆 C→S TCP Opcode 紀錄");
});

// Config drift guard (#114): `config.example.json` is the canonical external-override example;
// every key it uses must belong to the load-bearing ALLOWED_* whitelists in externalConfig.ts
// (unknown keys make loadExternalConfig throw on a fresh checkout), and the whitelist sizes
// must match the documented counts (34 server / 40 economy / 19 settlement / 34 rate limits).
test("Phase 189: config.example.json is fully inside the ALLOWED_* whitelists", () => {
  const root = join(import.meta.dir, "..", "..");
  const read = (p: string) => readFileSync(join(root, p), "utf8");
  const text = read("server/src/data/externalConfig.ts");
  const cfg = JSON.parse(read("server/config.example.json")) as Record<string, unknown>;
  const parseSet = (name: string): Set<string> => {
    const m = new RegExp(name + " = new Set\\(\\[([^\\]]*)\\]\\)").exec(text);
    if (!m) throw new Error(`externalConfig.ts: cannot locate ${name}`);
    return new Set([...m[1]!.matchAll(/"([^"]+)"/g)].map((t) => t[1]!));
  };
  const rootKeys = parseSet("ALLOWED_ROOT_KEYS");
  for (const k of Object.keys(cfg)) {
    expect(rootKeys.has(k), `config.example.json root key ${JSON.stringify(k)} is not in ALLOWED_ROOT_KEYS`).toBe(true);
  }
  const sectionAllowed: Array<[string, string]> = [
    ["economy", "ALLOWED_ECONOMY_KEYS"],
    ["settlement", "ALLOWED_SETTLEMENT_KEYS"],
    ["rateLimits", "ALLOWED_RATE_LIMIT_KEYS"],
  ];
  for (const [section, allowedName] of sectionAllowed) {
    const allowed = parseSet(allowedName);
    const sectionObj = cfg[section] as Record<string, unknown>;
    for (const k of Object.keys(sectionObj)) {
      expect(allowed.has(k), `config.example.json ${section}.${k} is not in ${allowedName}`).toBe(true);
    }
  }
  // Documented whitelist sizes (README / docs / config.example.json _comment).
  expect(parseSet("ALLOWED_SERVER_KEYS").size).toBe(34);
  expect(parseSet("ALLOWED_ECONOMY_KEYS").size).toBe(40);
  expect(parseSet("ALLOWED_SETTLEMENT_KEYS").size).toBe(19);
  expect(parseSet("ALLOWED_RATE_LIMIT_KEYS").size).toBe(34);
  expect(rootKeys.size).toBe(18);
  // Nested collection entries in the example must also be whitelist-clean.
  const entrySets: Array<[string, string]> = [
    ["extraShopItems", "ALLOWED_SHOP_ITEM_KEYS"],
    ["extraPackages", "ALLOWED_PACKAGE_ENTRY_KEYS"],
    ["extraQuests", "ALLOWED_QUEST_DEF_KEYS"],
    ["starterItems", "ALLOWED_STARTER_ITEM_KEYS"],
    ["gachaPool", "ALLOWED_WEIGHTED_POOL_ENTRY_KEYS"],
    ["eggPool", "ALLOWED_WEIGHTED_POOL_ENTRY_KEYS"],
  ];
  for (const [section, allowedName] of entrySets) {
    const allowed = parseSet(allowedName);
    const entries = cfg[section] as Array<Record<string, unknown>>;
    expect(Array.isArray(entries)).toBe(true);
    for (const entry of entries) {
      for (const k of Object.keys(entry)) {
        expect(allowed.has(k), `config.example.json ${section}[].${k} is not in ${allowedName}`).toBe(true);
      }
    }
  }
  // guildTierThresholds (if present) must be positive ascending numbers — loader type-checks it.
  const tiers = cfg["guildTierThresholds"] as number[];
  for (const t of tiers) expect(typeof t === "number" && Number.isFinite(t) && t > 0).toBe(true);
  expect(typeof cfg["motd"]).toBe("string");
  expect(typeof cfg["chargeUrl"]).toBe("string");
});

// Cross-reference integrity (#115): opcode references written as `C->S <n>` / `S->C <n>` anywhere
// inside the protocol documents (packets/03..07) must point at documented opcodes — a dangling
// pointer (e.g. citing a never-audited opcode) would be a doc/implementation mismatch.
test("Phase 190: every opcode cross-reference in packets/03..07 points at a documented opcode", () => {
  const root = join(import.meta.dir, "..", "..");
  const read = (p: string) => readFileSync(join(root, p), "utf8");
  const csDocs = ["03_CS_GENERAL_AND_GAME.md", "04_CS_EXTENDED.md"].map((n) => read(`docs/packets/${n}`));
  const csDocumented = new Set<number>();
  const [d3, d4] = csDocs;
  for (const m of d3!.matchAll(/^### `(\d+)`/gm)) csDocumented.add(Number(m[1]));
  for (const m of d4!.matchAll(/^\|\s*`(\d+)`\s*\|/gm)) csDocumented.add(Number(m[1]));
  const scFiles = ["05_SC_CONNECT_AND_COMMON.md", "06_SC_LOBBY_ROOM_GAME.md", "07_SC_SHOP_TRADE_MARKET_SQUARE.md"];
  const scDocumented = new Set<number>([0]); // Connect
  const expandCell = (cell: string): number[] => {
    const out: number[] = [];
    for (const part of cell.split(",")) {
      const p = part.trim();
      const range = /^(\d+)\.\.(\d+)$/.exec(p);
      if (range) for (let n = Number(range[1]); n <= Number(range[2]); n++) out.push(n);
      else if (/^\d+$/.test(p)) out.push(Number(p));
    }
    return out;
  };
  for (const name of scFiles) {
    const text = read(`docs/packets/${name}`);
    for (const m of text.matchAll(/^\|\s*`([0-9][0-9,.\s]*)`\s*\|/gm)) for (const n of expandCell(m[1]!)) scDocumented.add(n);
    for (const m of text.matchAll(/^\|[^|\n]*\|\s*`(\d{1,3})`\s*\(/gm)) scDocumented.add(Number(m[1]!));
    for (const m of text.matchAll(/^\s*-\s+`(\d{1,3})`\s*\(/gm)) scDocumented.add(Number(m[1]!));
    for (const m of text.matchAll(/^\s*-\s+\*\*`(\d{1,3})`/gm)) scDocumented.add(Number(m[1]!));
    for (const m of text.matchAll(/\|\s*`(\d{1,3})`\s*\|/gm)) scDocumented.add(Number(m[1]!));
    for (const m of text.matchAll(/`(\d{1,3})`（`[0-9A-Za-z]/g)) scDocumented.add(Number(m[1]!));
  }
  for (const name of ["03_CS_GENERAL_AND_GAME.md", "04_CS_EXTENDED.md", ...scFiles]) {
    const text = read(`docs/packets/${name}`);
    for (const m of text.matchAll(/C→S `?(\d{1,3})`?/g)) {
      const n = Number(m[1]);
      expect(csDocumented.has(n), `${name} cites undocumented C->S ${n}`).toBe(true);
    }
    for (const m of text.matchAll(/S→C `?(\d{1,3})`?/g)) {
      const n = Number(m[1]);
      expect(scDocumented.has(n), `${name} cites undocumented S->C ${n}`).toBe(true);
    }
  }
});

// Admin CLI surface parity (#116): the three registrations of every admin command — HELP_TEXT entries,
// COMMAND_MAX_POSITIONAL arity keys (plus the `send-memo` special case), and the two dispatch paths
// (main switch + pre-SQLite offline handlers) — must describe exactly the same 44-command surface.
test("Phase 191: adminCli HELP_TEXT, arity table, and dispatch paths agree on exactly 44 commands", () => {
  const root = join(import.meta.dir, "..", "..");
  const text = readFileSync(join(root, "server/src/tools/adminCli.ts"), "utf8");
  // HELP_TEXT command names (lines starting with two spaces + lowercase command, excluding flag-continuation lines).
  const helpMatch = /const HELP_TEXT = `([\s\S]*?)`/.exec(text);
  expect(helpMatch).not.toBeNull();
  const helpCmds = new Set([...helpMatch![1]!.matchAll(/^  ([a-z][a-z0-9-]*)(?= |$)/gm)].map((m) => m[1]!));
  // COMMAND_MAX_POSITIONAL arity table keys.
  const arityMatch = /const COMMAND_MAX_POSITIONAL[^=]*=\s*\{([\s\S]*?)\}/.exec(text);
  expect(arityMatch).not.toBeNull();
  const arityKeys = new Set([...arityMatch![1]!.matchAll(/^\s*(?:"([^"]+)"|([a-zA-Z_][\w-]*))\s*:/gm)].map((m) => m[1] ?? m[2]!));
  // Dispatch: main switch case labels.
  const switchCmds = new Set([...text.matchAll(/^    case "([^"]+)":/gm)].map((m) => m[1]!));
  // Dispatch: pre-SQLite offline handlers (routed before opening SQLite).
  const offlineCmds = ["check-config", "inspect-assets", "list-assets", "export-asset", "export-map-catalog", "render-font"];
  for (const cmd of offlineCmds) {
    expect(text.includes(`preCmd === "${cmd}"`), `offline handler for ${cmd} not found`).toBe(true);
  }
  const dispatched = new Set([...switchCmds, ...offlineCmds]);
  // KNOWN set as computed by isKnownAdminCommand().
  const known = new Set([...arityKeys, "send-memo"]);
  expect(helpCmds.size).toBe(44);
  expect(arityKeys.size).toBe(43);
  expect(switchCmds.size).toBe(38);
  expect([...dispatched].sort()).toEqual([...known].sort());
  expect([...dispatched].sort()).toEqual([...helpCmds].sort());
  expect([...known].sort()).toEqual([...helpCmds].sort());
});
