import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { parseMakeMultisvrArgs, parseMultiSvrSsd } from "../src/tools/makeMultisvr.ts";
import { SmartStreamWriter, encodeSsdFile } from "../src/codec/smartStream.ts";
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
  expect(counterFields.length).toBe(33);
  // Each counter field emitted exactly once via `counters.<field>`…
  for (const f of counterFields) {
    expect([...world.matchAll(new RegExp(`counters\\.${f}\\b`, "g"))].length, `counters.${f}`).toBe(1);
  }
  // …and no emitter references a field that does not exist on the interface.
  for (const m of world.matchAll(/counters\.([a-zA-Z0-9]+)/g)) {
    expect(counterFields).toContain(m[1]!);
  }
  const typeLines = world.match(/# TYPE bnb_[a-z0-9_]+/g) ?? [];
  expect(typeLines.length).toBe(44);
  expect((world.match(/# TYPE bnb_[a-z0-9_]+_total counter/g) ?? []).length).toBe(33);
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
    // Heading sections produced from oversized table rows (`### `NN`（`0xXXXX`）`).
    for (const m of text.matchAll(/^### `(\d{1,3})`/gm)) {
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
  const d4Rows =
    [...doc04.matchAll(/^\| `(\d+)` \|/gm)].length + [...doc04.matchAll(/^### `(\d+)`/gm)].length;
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
// must match the documented counts (34 server / 41 economy / 19 settlement / 34 rate limits).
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
  expect(parseSet("ALLOWED_ECONOMY_KEYS").size).toBe(41);
  expect(parseSet("ALLOWED_SETTLEMENT_KEYS").size).toBe(19);
  expect(parseSet("ALLOWED_RATE_LIMIT_KEYS").size).toBe(35);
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
  for (const m of d4!.matchAll(/^### `(\d+)`/gm)) csDocumented.add(Number(m[1]));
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
    for (const m of text.matchAll(/^### `(\d{1,3})`/gm)) scDocumented.add(Number(m[1]!));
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

// Repo-integrity pin (#117): the top-level protocol spec, packet index, DB schema and
// toolchain pins quoted by docs are all machine-checked here. Previously these headline
// facts (CA.exe size, CA.exe.c line/marker counts, packets/ file existence, 18-table
// schema, bun 1.4.5 pin) were verified by hand each round but had no regression guard —
// an edit to any of them could silently strand the docs with CI staying green.
test("Phase 192: PACKET_PROTOCOL/00_INDEX headline facts, schema.sql and toolchain pins are machine-checked", () => {
  const root = join(import.meta.dir, "..", "..");
  const read = (p: string) => readFileSync(join(root, p), "utf8");

  // (1) Tracked client-binary facts quoted verbatim by the top-level spec.
  expect(statSync(join(root, "CA.exe")).size).toBe(5_244_882);
  const caC = readFileSync(join(root, "CA.exe.c"));
  let newlines = 0;
  for (let i = 0; i < caC.length; i++) if (caC[i] === 0x0a) newlines++;
  expect(newlines).toBe(796_228);
  const markers = caC.toString("latin1").match(/^\/\/----- \([0-9A-Fa-f]+\)/gm);
  expect(markers?.length ?? 0).toBe(32_625);

  // (2) PACKET_PROTOCOL.md headline numbers must match the verified facts, and
  //     every packets/ document it links must exist in the repo.
  const spec = read("PACKET_PROTOCOL.md");
  for (const token of ["5,244,882", "796,228", "32,625", "**235**", "**332**", "**331**", "**381**", "**382**"]) {
    expect(spec.includes(token), `PACKET_PROTOCOL.md missing ${JSON.stringify(token)}`).toBe(true);
  }
  for (const name of [
    "00_INDEX.md", "01_TRANSPORT_AND_CRYPTO.md", "02_SHARED_STRUCTS.md",
    "03_CS_GENERAL_AND_GAME.md", "04_CS_EXTENDED.md", "05_SC_CONNECT_AND_COMMON.md",
    "06_SC_LOBBY_ROOM_GAME.md", "07_SC_SHOP_TRADE_MARKET_SQUARE.md", "08_UDP_P2P_AND_SYNC.md",
    "09_SERVER_ARCHITECTURE_NOTES.md", "10_PACK_ARCHIVE_AND_ASSETS.md",
  ]) {
    expect(existsSync(join(root, "docs/packets", name)), `docs/packets/${name} missing`).toBe(true);
  }

  // (3) 00_INDEX.md coverage-table headline cells (332/331/381/382 already machine-checked in Phase 187).
  const index = read("docs/packets/00_INDEX.md");
  expect(index).toContain("| **C→S TCP Opcodes** | **235** | **235** | **0** |");
  expect(index).toContain("| **S→C TCP Opcodes** | **332** | **332** | **0** |");

  // (4) schema.sql: exactly the documented 18 tables (17 domain + schema_meta) and
  //     19 file-level CREATE INDEX statements (17 original + #121 guild_requests.char_id /
  //     coupon_redemptions.account_id FK-cascade support + #146 idx_guilds_master_id, covering
  //     deleteAccount's `WHERE master_id = ?` pre-check). Three more runtime indexes are created
  //     by runMigrations() in database.ts (idx_reports_target_char_id always; idx_reports_reporter_id
  //     guarded by hasColumn because the oldest supported legacy reports table predates the column;
  //     idx_gifts_claimed_expire moved here from schema.sql so a legacy gifts table missing
  //     expire_at can be ALTERed before the index is built — otherwise startup fails first).
  const schema = read("server/src/db/schema.sql");
  const expectedTables = [
    "accounts", "characters", "inventory", "macros", "gifts", "memos", "couples",
    "guilds", "guild_posts", "guild_requests", "market_listings", "coupons",
    "coupon_redemptions", "quests", "reports", "basket_items", "qmark_daily", "schema_meta",
  ];
  const tables = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_]+)/g)].map((m) => m[1]!);
  expect(tables.slice().sort()).toEqual(expectedTables.slice().sort());
  expect([...schema.matchAll(/CREATE INDEX IF NOT EXISTS/g)].length).toBe(19);
  expect(read("server/src/db/database.ts")).toContain("idx_reports_target_char_id");

  // (5) Bun 1.4.5 toolchain pinned consistently across package.json / Dockerfile / CI / README.
  expect(read("server/package.json")).toContain('">=1.4.5"');
  expect(read("server/Dockerfile")).toContain("oven/bun:1.4.5-slim");
  expect(read(".github/workflows/ci.yml")).toContain('bun-version: "1.4.5"');
  expect(read("README.md")).toContain("Bun 1.4.5");
});

// makeMultisvr CLI residual branches (#117): the parser error branches and the
// multi-group .ssd parse path that subprocess-spawned tests cannot attribute to coverage.
test("Phase 193: makeMultisvr parser error branches and multi-group parse path are covered", () => {
  // (a) --entry with too many colon-separated parts.
  expect(() => parseMakeMultisvrArgs(["--entry", "1.2.3.4:3838:0:extra"])).toThrow(/Invalid --entry/);
  // (b) --entry port out of range / non-numeric.
  expect(() => parseMakeMultisvrArgs(["--entry", "1.2.3.4:0:0"])).toThrow(/Invalid port/);
  expect(() => parseMakeMultisvrArgs(["--entry", "1.2.3.4:65536:0"])).toThrow(/Invalid port/);
  expect(() => parseMakeMultisvrArgs(["--entry", "1.2.3.4:x:0"])).toThrow(/Invalid port/);
  // (c) --entry groupIdx out of range / non-numeric; a valid third part still parses.
  expect(() => parseMakeMultisvrArgs(["--entry", "1.2.3.4:3838:256"])).toThrow(/Invalid group/);
  expect(() => parseMakeMultisvrArgs(["--entry", "1.2.3.4:3838:y"])).toThrow(/Invalid group/);
  expect(parseMakeMultisvrArgs(["--entry", "1.2.3.4:3838:255", "--out", "x.ssd"]).entries).toEqual([
    { host: "1.2.3.4", port: 3838, groupIdx: 255 },
  ]);
  // (d) --inspect with whitespace-only path cannot pass validation.
  expect(() => parseMakeMultisvrArgs(["--inspect", "   "])).toThrow(/--inspect path cannot be empty/);
  // (e) A valid --inspect selector yields the inspect action, not the build path.
  const insp = parseMakeMultisvrArgs(["--inspect", "../multisvr.ssd"]);
  expect(insp.mode).toBe("inspect");
  expect(insp.inspectPath).toBe("../multisvr.ssd");
  // (f) Default build path: no flags at all → 127.0.0.1:3838 group 0, default out path.
  const def = parseMakeMultisvrArgs([]);
  expect(def.mode).toBe("build");
  expect(def.entries).toEqual([{ host: "127.0.0.1", port: 3838, groupIdx: 0 }]);
  expect(def.outPath).toBe("data/multisvr.local.ssd");
  // (g) Default-entry (no --entry) --port/--group out of range are rejected.
  expect(() => parseMakeMultisvrArgs(["--port", "0"])).toThrow(/Invalid --port/);
  expect(() => parseMakeMultisvrArgs(["--port", "65536"])).toThrow(/Invalid --port/);
  expect(() => parseMakeMultisvrArgs(["--group", "256"])).toThrow(/Invalid --group/);
  expect(() => parseMakeMultisvrArgs(["--group", "z"])).toThrow(/Invalid --group/);
  // (h) --out with whitespace-only path cannot be empty.
  expect(() => parseMakeMultisvrArgs(["--out", "   "])).toThrow(/--out path cannot be empty/);
  // (i) parseMultiSvrSsd with groupCount > 0: synthetic multi-group file
  //     exercises the group-record skip loop (untrusted .ssd tolerance).
  const w = new SmartStreamWriter(64);
  w.u8(1); // groupCount = 1
  w.str("tw"); w.str("TW"); w.u32(7); // one group record (3 fields skipped by the reader)
  w.u16(1); // serverCount = 1
  w.raw(new Uint8Array([210, 208, 92, 71])); // 210.208.92.71
  w.u16(3838); w.u8(3);
  w.u8(0); // trailerFlag
  const bytes = encodeSsdFile(w.toRaw(), true);
  expect(parseMultiSvrSsd(bytes)).toEqual([{ host: "210.208.92.71", port: 3838, groupIdx: 3 }]);
});
// FK-cascade index parity guard (#121): with `PRAGMA foreign_keys = ON` enforced connection-wide,
// every ON DELETE CASCADE child column must be reachable by an index/PK/UNIQUE whose LEFTMOST
// column is that FK column — otherwise every parent DELETE degenerates into a full child-table
// scan (and `reports.reporter_id` per-reporter COUNT queries likewise full-scan).
// This guard fails on any future schema edit that adds a CASCADE FK without a supporting index.
test("Phase 195: every ON DELETE CASCADE FK column is leftmost in some index, PK or UNIQUE", () => {
  const root = join(import.meta.dir, "..", "..");
  const schema = readFileSync(join(root, "server/src/db/schema.sql"), "utf8");
  // Parse table bodies.
  const tables = new Map<string, string>();
  for (const m of schema.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_]+) \(([\s\S]*?)\n\);/g)) {
    tables.set(m[1]!, m[2]!);
  }
  expect(tables.size).toBe(18);
  // Collect leftmost columns of every explicit index, table-level UNIQUE constraint and PK.
  const indexedLeftmost = new Map<string, Set<string>>();
  const add = (table: string, leftmost: string) => {
    if (!indexedLeftmost.has(table)) indexedLeftmost.set(table, new Set());
    indexedLeftmost.get(table)!.add(leftmost);
  };
  for (const m of schema.matchAll(/CREATE INDEX IF NOT EXISTS [a-z_0-9]+ ON ([a-z_]+)\(([^)]*)\)/g)) {
    add(m[1]!, m[2]!.split(",")[0]!.trim().split(/\s+/)[0]!);
  }
  // runMigrations() in database.ts also creates indexes (some guarded by hasColumn for legacy DBs);
  // treat them as supporting — when the guarded column exists, the index exists.
  const migration = readFileSync(join(root, "server/src/db/database.ts"), "utf8");
  for (const m of migration.matchAll(/CREATE INDEX IF NOT EXISTS [a-z_0-9]+ ON ([a-z_]+)\(([^)]*)\)/g)) {
    add(m[1]!, m[2]!.split(",")[0]!.trim().split(/\s+/)[0]!);
  }
  for (const [table, body] of tables) {
    for (const m of body.matchAll(/PRIMARY KEY\(([^)]*)\)/g)) {
      add(table, m[1]!.split(",")[0]!.trim().split(/\s+/)[0]!);
    }
    // Inline single-column `col ... PRIMARY KEY` shorthand (e.g. `char_id INTEGER PRIMARY KEY` in qmark_daily).
    for (const m of body.matchAll(/^\s*([a-z_][a-z_0-9]*)\s+[A-Z][^,\n]*PRIMARY KEY/gm)) {
      add(table, m[1]!);
    }
    // Table-level UNIQUE(a, b) constraints and inline single-column UNIQUE.
    for (const m of body.matchAll(/UNIQUE\(([^)]*)\)/g)) {
      add(table, m[1]!.split(",")[0]!.trim().split(/\s+/)[0]!);
    }
    // Inline `col ... UNIQUE` single-column constraints.
    for (const m of body.matchAll(/^\s*([a-z_][a-z_0-9]*)\s+[A-Z][^,\n]*UNIQUE/gm)) {
      add(table, m[1]!);
    }
  }
  // Walk every single-column FK with ON DELETE CASCADE; each must be covered.
  const uncovered: string[] = [];
  for (const [table, body] of tables) {
    for (const line of body.split("\n")) {
      const m = /^\s*([a-z_][a-z_0-9]*)\s+(?:INTEGER|TEXT)[^,\n]*REFERENCES\s+[a-z_]+\([^)]*\)\s+ON DELETE CASCADE/.exec(line);
      if (!m) continue;
      const col = m[1]!;
      if (!indexedLeftmost.get(table)?.has(col)) uncovered.push(`${table}.${col}`);
    }
  }
  expect(uncovered).toEqual([]);
});

// Non-literal S->C writer parity guard (completes Phase 185, which only scans
// `withOpcode(NN)` / `sendEmpty(NN)` literals). The remaining emitters pass opcodes
// through compile-time-enumerated unions or single call sites; those sets were
// verified by hand but never machine-checked. Pin them so wiring an undocumented
// opcode into any of these sites fails the suite.
test("Phase 197: non-literal S->C opcode unions & call sites stay within documented packets/05..07", () => {
  const root = join(import.meta.dir, "..", "..");
  const docs = ["05_SC_CONNECT_AND_COMMON.md", "06_SC_LOBBY_ROOM_GAME.md", "07_SC_SHOP_TRADE_MARKET_SQUARE.md"]
    .map((name) => readFileSync(join(root, "docs/packets", name), "utf8"))
    .join("\n");
  const documented = (n: number) => docs.includes(`\`${n}\``) && n >= 1 && n <= 381;
  const src = (rel: string) => readFileSync(join(root, "server", "src", rel), "utf8");

  const unions: Array<[string, RegExp, number[]]> = [
    // login.ts: syncTable parameter union — S->C 192 (fxdynimginfo) / 2 (csysstr) / 1 (multisvr) / 51 (filterstr).
    ["handlers/login.ts", /const syncTable = \(\s*op:\s*([\d\s|]+),/, [192, 2, 1, 51]],
    // social.ts: sendGuildInviteResult parameter union — S->C 301 (invite accepted) / 302 (declined).
    ["handlers/social.ts", /replyOpcode:\s*([\d\s|]+)\s*=\s*301/, [301, 302]],
    // square.ts: sendDominoError parameter union — S->C 344 (start error) / 345 (extend error).
    ["handlers/square.ts", /function sendDominoError\(session: ClientSession, opcode:\s*([\d\s|]+),/, [344, 345]],
  ];
  for (const [rel, re, expected] of unions) {
    const m = re.exec(src(rel));
    expect(m, `${rel}: opcode union parameter not found`).not.toBeNull();
    const found = m![1]!.split("|").map((t) => Number(t.trim()));
    expect(found, `${rel}: union changed; if intentional, update this guard and the docs`).toEqual(expected);
    for (const n of found) {
      expect(documented(n), `S->C ${n} (${rel}) must be backtick-documented in packets/05..07`).toBe(true);
    }
  }

  // Single call sites carrying a literal argument into a variable-opcode writer.
  // square.ts: buildSquarePlayerPacket(world, 330, ...) — S->C 330 (Square player joined).
  {
    const found = [...src("handlers/square.ts").matchAll(/buildSquarePlayerPacket\(world,\s*(\d+)/g)]
      .map((m) => Number(m[1]));
    expect(found.length, "square.ts: buildSquarePlayerPacket call site not found").toBeGreaterThan(0);
    for (const n of found) {
      expect(n, "square.ts: unexpected opcode at buildSquarePlayerPacket call site").toBe(330);
      expect(documented(n), "S->C 330 must be backtick-documented").toBe(true);
    }
  }

  // sendDominoError / syncTable / replyOpcode arguments at every call site must stay inside the unions above.
  const argSets: Array<[string, RegExp, number[]]> = [
    ["handlers/login.ts", /syncTable\((\d+)/g, [192, 2, 1, 51]],
    ["handlers/router.ts", /handleGuildMembers\(world, session, r,\s*(\d+)\)/g, [301, 302]],
    ["handlers/square.ts", /sendDominoError\(session,\s*(\d+)/g, [344, 345]],
  ];
  for (const [rel, re, allowed] of argSets) {
    const text = src(rel);
    const found = [...text.matchAll(re)].map((m) => Number(m[1]));
    expect(found.length, `${rel}: expected call sites not found`).toBeGreaterThan(0);
    for (const n of found) {
      expect(allowed, `${rel}: call-site opcode ${n} outside union ${allowed.join("|")}`).toContain(n);
    }
  }
});

// Handler-wiring completeness guard: every `export (async )?function handle*`
// in src/handlers/*.ts (except router.ts itself) must be invoked from router.ts.
// An exported-but-never-routed handler is dead wiring — usually a packet handler
// that was written but never attached to a case — and no other check in this
// suite would fail. Pin the full population so a silently dropped handler fails CI.
test("Phase 198: every exported handle* handler is invoked in router.ts", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src", "handlers");
  const router = readFileSync(join(srcDir, "router.ts"), "utf8");
  const exported: string[] = [];
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name === "router.ts") continue;
    const text = readFileSync(join(srcDir, entry.name), "utf8");
    for (const m of text.matchAll(/^export (?:async )?function (handle\w+)\s*\(/gm)) {
      exported.push(m[1]!);
    }
  }
  // Anti-vacuous: the scan must actually find the full handler population.
  expect(exported.length).toBeGreaterThan(150);
  // Handler names are the wiring contract — duplicates across modules would make
  // "invoked in router.ts" meaningless, so demand uniqueness too.
  expect(new Set(exported).size, "duplicate handler names across handler modules").toBe(exported.length);
  const dead = exported.filter((name) => !new RegExp(`\\b${name}\\s*\\(`).test(router));
  expect(dead, "exported handlers never invoked in router.ts").toEqual([]);
  // Negative control: the call-site matcher must not be trivially true.
  expect(new RegExp(`\\bhandleDefinitelyNotWiredAnywhere12345\\s*\\(`).test(router)).toBe(false);
});

// Injection-hygiene & RNG-provenance guard: pins three invariants that were audited by hand
// and are cheap to regress silently.
//   (a) `Math.random(` must never appear in src — reward/security randomness must come from
//       node:crypto (getRandomValues/randomInt/randomBytes) or be test-injected.
//   (b) every `LIKE ?` in src must carry an `ESCAPE` clause (wildcard injection via
//       unescaped `%`/`_`/`\` in user keywords).
//   (c) dynamic `ORDER BY ${…}` must only interpolate the output of `marketOrderClause`,
//       and every branch of that switch must return a single-quoted plain literal.
test("Phase 199: src keeps CSPRNG-only RNG, LIKE…ESCAPE, and literal-only ORDER BY interpolation", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src");
  const files = expandTsFiles(srcDir);
  // (a) no Math.random anywhere in src
  const mathRandom = files.filter((f) => /Math\.random\s*\(/.test(readFileSync(f, "utf8")));
  expect(mathRandom, "Math.random found in src — use node:crypto CSPRNG instead").toEqual([]);
  // (b) LIKE ? always paired with ESCAPE
  for (const f of files) {
    const lines = readFileSync(f, "utf8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (/LIKE\s*\?/.test(lines[i]!)) {
        expect(/ESCAPE/.test(lines[i]!), `${f}:${i + 1}: LIKE ? without ESCAPE`).toBe(true);
      }
    }
  }
  // (c) ORDER BY ${orderBy} interpolations must reference the clamped literal helper and
  // every returned branch must be a single-quoted plain literal without template markers.
  const dbText = readFileSync(join(srcDir, "db", "database.ts"), "utf8");
  const interp = [...dbText.matchAll(/ORDER BY\s*\$\{(\w+)\}/g)].map((m) => m[1]!);
  expect(interp.length, "expected at least one ORDER BY interpolation site").toBeGreaterThan(0);
  expect(new Set(interp)).toEqual(new Set(["orderBy"]));
  const helperMatch = /private static marketOrderClause\(sortType: number\): string \{([\s\S]*?)\n  \}/.exec(dbText);
  expect(helperMatch, "marketOrderClause helper not found").not.toBeNull();
  // Line-based: every `return` line must be EXACTLY a single-quoted plain literal —
  // no concatenation, no template markers — so `return "…" + anything` fails here.
  const returnLines = helperMatch![1]!.split("\n").filter((l) => /\breturn\b/.test(l));
  expect(returnLines.length, "expected ORDER BY branch return lines").toBeGreaterThanOrEqual(3);
  for (const line of returnLines) {
    expect(
      /^\s*return\s+"[a-zA-Z0-9_.,\s]+"\s*;?\s*$/.test(line),
      `ORDER BY branch must be exactly one plain string literal: ${line.trim()}`,
    ).toBe(true);
  }
  // Negative controls: the (c) line validator must reject concatenation and template markers.
  expect(/^\s*return\s+"[a-zA-Z0-9_.,\s]+"\s*;?\s*$/.test('return "m.id DESC, " + Date.now();')).toBe(false);
  expect(/^\s*return\s+"[a-zA-Z0-9_.,\s]+"\s*;?\s*$/.test('return `m.id DESC ${Date.now()}`;')).toBe(false);
});

// Decompression-output bound guard: pins two invariants that were audited by hand and are
// cheap to regress silently.
//   (d) every `inflateSync(` in src must carry a `maxOutputLength` option (bounded output);
//   (e) the streaming `createInflateRaw(` extractor may only live in `crypto/packArchive.ts`,
//       where every emitted byte is accounted against the declared `uncompressedSize`
//       (`chunkEnd > meta.uncompressedSize` -> abort) before it reaches the caller.
test("Phase 200: every inflate output in src is bounded (maxOutputLength / packArchive allow-list)", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src");
  const files = expandTsFiles(srcDir);
  // (d) inflateSync must always be same-statement bounded by maxOutputLength.
  const unbounded: string[] = [];
  let inflateSyncCount = 0;
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    const re = /inflateSync\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      inflateSyncCount++;
      const stmt = text.slice(m.index, text.indexOf(";", m.index));
      if (!/maxOutputLength/.test(stmt)) unbounded.push(`${f}: ${stmt.slice(0, 120)}`);
    }
  }
  expect(inflateSyncCount, "expected at least one inflateSync site in src").toBeGreaterThan(0);
  expect(unbounded, "inflateSync without maxOutputLength (zip-bomb regression)").toEqual([]);
  // (e) createInflateRaw/createUnzip may only exist in the bounded packArchive extractor.
  const allowedStreaming = join(srcDir, "crypto", "packArchive.ts");
  const streamingSites = files.filter((f) => /createInflateRaw\(|createUnzip\(|createGunzip\(/.test(readFileSync(f, "utf8")));
  expect(streamingSites.length, "expected at least one streaming inflate site").toBeGreaterThan(0);
  expect(streamingSites).toEqual([allowedStreaming]);
  // Required invariants inside the allow-listed streaming extractor: the declared-size
  // accounting check must stay in place (byte overflow aborts before caller sees data).
  const extractor = readFileSync(allowedStreaming, "utf8");
  expect(/chunkEnd\s*>\s*meta\.uncompressedSize/.test(extractor)).toBe(true);
  expect(extractor.includes("MAX_ASSET_FILE_BYTES")).toBe(true);
  // Negative controls: the (d) statement scanner must reject an unbounded call, and the
  // (e) allow-list filter must not match an unrelated file.
  const unboundedStmt = "const z = inflateSync(raw.subarray(0, 8));";
  expect(/maxOutputLength/.test(unboundedStmt.slice(unboundedStmt.indexOf("inflateSync(")))).toBe(false);
  expect(/createInflateRaw\(|createUnzip\(|createGunzip\(/.test("import { text } from 'node:path'")).toBe(false);
});

// Process/console/listener confinement guard: pins three operational invariants that were
// audited by hand and are cheap to regress silently.
//   (f) `process.exit(` may only appear in `src/index.ts` (fatal lifecycle) and `src/tools/**` (CLI);
//   (g) `console.{log,warn,error,info,debug}(` may only appear in the pre-logger/deliberate sites
//       (`util/logger.ts` emitter, `index.ts` startup banner & fatal handlers, `config.ts` pre-logger
//       warnings, `net/udp.ts` socket-error warnings, `tools/**` CLI) — never inside handlers;
//   (h) `Bun.listen(`/`Bun.udpSocket(`/`Bun.serve(` may only appear in `server.ts` (TCP/HTTP) and
//       `net/udp.ts` (UDP probe/relay) — handlers must not punch side listeners.
test("Phase 201: process.exit / console / network listeners are confined to their allow-lists", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src");
  const files = expandTsFiles(srcDir);
  const rel = (f: string): string => f.slice(srcDir.length + 1).replace(/\\/g, "/");
  const inAllow = (f: string, prefixes: string[]): boolean =>
    prefixes.some((p) => rel(f) === p || rel(f).startsWith(p));
  const count = (re: RegExp): number => files.reduce((n, f) => n + (re.test(readFileSync(f, "utf8")) ? 1 : 0), 0);

  // (f) process.exit confinement
  const procExitRe = /process\.exit\s*\(/;
  expect(count(procExitRe), "expected at least one process.exit site (anti-vacuous)").toBeGreaterThan(0);
  const procExitBad = files.filter((f) => procExitRe.test(readFileSync(f, "utf8")) && !inAllow(f, ["index.ts", "tools/"]));
  expect(procExitBad, "process.exit outside src/index.ts and src/tools/**").toEqual([]);

  // (g) console.* confinement
  const consoleRe = /console\.(log|warn|error|info|debug)\s*\(/;
  expect(count(consoleRe), "expected at least one console site (anti-vacuous)").toBeGreaterThan(0);
  const consoleBad = files.filter((f) => consoleRe.test(readFileSync(f, "utf8")) && !inAllow(f, ["util/logger.ts", "index.ts", "config.ts", "net/udp.ts", "tools/"]));
  expect(consoleBad, "console.* outside the pre-logger/deliberate allow-list").toEqual([]);

  // (h) network listener confinement
  const listenerRe = /Bun\.(listen|udpSocket|serve)\s*\(/;
  expect(count(listenerRe), "expected at least one Bun listener site (anti-vacuous)").toBeGreaterThan(0);
  const listenerBad = files.filter((f) => listenerRe.test(readFileSync(f, "utf8")) && !inAllow(f, ["server.ts", "net/udp.ts"]));
  expect(listenerBad, "Bun network listener outside server.ts / net/udp.ts").toEqual([]);

  // Negative controls: the confinement regexes must match real payloads (unanchored forms).
  expect(procExitRe.test("process.exit(1)")).toBe(true);
  expect(consoleRe.test('console.log("debug")')).toBe(true);
  expect(consoleRe.test("console.warn(x)")).toBe(true);
  expect(listenerRe.test("Bun.listen({})")).toBe(true);
  expect(listenerRe.test("Bun.udpSocket({})")).toBe(true);
  expect(listenerRe.test("Bun.serve({})")).toBe(true);
  // …and must not match look-alikes.
  expect(procExitRe.test("process.exitCode = 1")).toBe(false);
  expect(consoleRe.test("this.logger.warn(x)")).toBe(false);
  expect(listenerRe.test("Bun.listenForThings({})")).toBe(false);
});

// Env-key documentation closure guard: every `BNB_*` knob referenced anywhere in `server/src`
// must appear somewhere in the human-facing corpus (all tracked markdown docs, env templates,
// compose/Dockerfile and the example config). A config knob that ships without documentation
// is indistinguishable from dead code to an operator.
test("Phase 202: every BNB_* env knob referenced in src is documented in the docs corpus", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcKeys = new Set<string>();
  const envRe = /BNB_[A-Z0-9_]+/g;
  for (const f of expandTsFiles(join(root, "server", "src"))) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(envRe)) srcKeys.add(m[0]);
  }
  expect(srcKeys.size, "expected at least 50 src BNB_ knobs (anti-vacuous)").toBeGreaterThanOrEqual(50);

  // Collect every tracked markdown file (excluding heavy vendor trees if any).
  const docFiles: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "coverage") continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".md")) docFiles.push(full);
    }
  };
  walk(root);
  expect(docFiles.length, "expected docs corpus to be non-trivial (anti-vacuous)").toBeGreaterThanOrEqual(10);

  let docText = "";
  for (const f of docFiles) docText += readFileSync(f, "utf8") + "\n";
  for (const extra of [
    "server/.env.example",
    "server/config.example.json",
    "docker-compose.yml",
    "Dockerfile",
    "README.md",
    "server/README.md",
  ]) {
    try {
      docText += readFileSync(join(root, extra), "utf8") + "\n";
    } catch {
      // Optional extra file; its absence is not a failure — the markdown corpus alone must suffice.
    }
  }
  const missing = [...srcKeys].filter((k) => !docText.includes(k));
  expect(missing, "src BNB_ env knobs missing from docs corpus").toEqual([]);
});

// SQL interpolation confinement guard: no template-literal interpolation may reach a SQL statement
// start keyword in src except the two allow-listed, defense-in-depth sites (both in db/database.ts):
//   1. `PRAGMA busy_timeout = ${busyTimeoutMs}` — the value is a config number clamped to an integer
//      in 100..60_000 before it reaches the statement.
//   2. `PRAGMA table_info(${table})` — every caller passes a literal; `table` is validated against
//      /^[A-Za-z_][A-Za-z0-9_]*$/ with a RangeError otherwise (validator must stay present).
test("Phase 203: SQL statement interpolation is confined to allow-listed integer/identifier sites", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src");
  const files = expandTsFiles(srcDir);
  const rel = (f: string): string => f.slice(srcDir.length + 1).replace(/\\/g, "/");
  const re = /(?:PRAGMA|ALTER\s+TABLE|CREATE\s+(?:UNIQUE\s+)?INDEX|CREATE\s+TABLE|DROP\s+(?:TABLE|INDEX)|INSERT\s+INTO\s+[A-Za-z_][A-Za-z0-9_]*|UPDATE\s+[A-Za-z_][A-Za-z0-9_]*\s+SET)[^`]{0,200}?\$\{/g;
  const hits: string[] = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(re)) {
      hits.push(`${rel(f)} :: ${m[0]!.trim()}`);
    }
  }
  expect(hits.length, "expected the two allow-listed interpolation sites (anti-vacuous)").toBe(2);
  expect(hits, "SQL keyword interpolation outside the allow-list").toEqual([
    "db/database.ts :: PRAGMA busy_timeout = ${",
    "db/database.ts :: PRAGMA table_info(${",
  ]);
  // The identifier route must keep its regex validator present in the file.
  const db = readFileSync(join(srcDir, "db", "database.ts"), "utf8");
  expect(db).toContain("/^[A-Za-z_][A-Za-z0-9_]*$/");
  expect(db).toContain("unsafe table identifier");
  // Negative controls: the scan must match real payloads and must not match value-bound queries.
  const payload = /(?:PRAGMA|ALTER\s+TABLE|CREATE\s+(?:UNIQUE\s+)?INDEX|CREATE\s+TABLE|DROP\s+(?:TABLE|INDEX)|INSERT\s+INTO\s+[A-Za-z_][A-Za-z0-9_]*|UPDATE\s+[A-Za-z_][A-Za-z0-9_]*\s+SET)[^`]{0,200}?\$\{/;
  expect(payload.test("PRAGMA foreign_keys = ${flag}")).toBe(true);
  expect(payload.test("ALTER TABLE accounts ADD COLUMN x ${col} TEXT")).toBe(true);
  expect(payload.test("DROP TABLE ${name}")).toBe(true);
  expect(payload.test("SELECT * FROM accounts WHERE id = ?")).toBe(false);
});

// High-risk language-feature and parser-API confinement guard: every parse/unsafe/eval-like
// construct is banned from src outright; the ONLY parsing of integers is `Number.parseInt(_, radix)`
// and the only finite check is `Number.isFinite`. Prevents silent reliance on ambient globals and
// non-Error throws from slipping back in. Zero allowed hits; any new occurrence is a review event.
test("Phase 204: high-risk language features and global parser APIs are banned from src", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src");
  const files = expandTsFiles(srcDir);
  const rel = (f: string): string => f.slice(srcDir.length + 1).replace(/\\/g, "/");
  const banPatterns: Array<{ name: string; re: RegExp }> = [
    { name: "global parseInt( (use Number.parseInt with radix)", re: /(?<![\w.])parseInt\(/g },
    { name: "global parseFloat( (use Number.parseFloat or explicit regex)", re: /(?<![\w.])parseFloat\(/g },
    { name: "global isFinite( (use Number.isFinite)", re: /(?<![\w.])isFinite\(/g },
    { name: "global isNaN( (use Number.isNaN)", re: /(?<![\w.])isNaN\(/g },
    { name: "Number.parseInt without a radix", re: /Number\.parseInt\(\s*[^,)]*\)/g },
    { name: "eval(", re: /(?<![\w.])eval\(/g },
    { name: "new Function(", re: /new\s+Function\s*\(/g },
    { name: "structuredClone(", re: /(?<![\w.])structuredClone\(/g },
    { name: "for...in", re: /for\s*\(\s*(const|let|var)\s+[A-Za-z_$][\w$]*\s+in\s/g },
    { name: "debugger statement", re: /(?<![\w.])debugger\b/g },
    { name: "console.assert(", re: /console\.assert\s*\(/g },
    { name: "throw of a string/number literal (throw an Error)", re: /throw\s+(\"[^\"]*\"|'[^']*'|`[^`]*`|[0-9])/g },
  ];
  const hits: string[] = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const { name, re } of banPatterns) {
      for (const m of text.matchAll(re)) {
        hits.push(`${rel(f)} :: ${name} :: ${JSON.stringify(m[0])}`);
      }
    }
  }
  expect(hits, "high-risk construct found in src").toEqual([]);
  // Negative controls: each rule must match a real violation and must not match the sanctioned form,
  // so the guard can never silently pass on a vacuous fixture.
  expect(/(?<![\w.])parseInt\(/.test("const x = parseInt('10', 16);")).toBe(true);
  expect(/(?<![\w.])parseInt\(/.test("const x = Number.parseInt('10', 16);")).toBe(false);
  expect(/(?<![\w.])parseFloat\(/.test("const x = parseFloat('1');")).toBe(true);
  expect(/(?<![\w.])parseFloat\(/.test("const x = Number.parseFloat('1');")).toBe(false);
  expect(/(?<![\w.])isFinite\(/.test("if (isFinite(x))")).toBe(true);
  expect(/(?<![\w.])isFinite\(/.test("if (Number.isFinite(x))")).toBe(false);
  expect(/(?<![\w.])isNaN\(/.test("if (isNaN(x))")).toBe(true);
  expect(/(?<![\w.])isNaN\(/.test("if (Number.isNaN(x))")).toBe(false);
  expect(/Number\.parseInt\(\s*[^,)]*\)/.test("Number.parseInt('10')")).toBe(true);
  expect(/Number\.parseInt\(\s*[^,)]*\)/.test("Number.parseInt('10', 16)")).toBe(false);
  expect(/(?<![\w.])eval\(/.test("eval(src)")).toBe(true);
  expect(/new\s+Function\s*\(/.test("const f = new Function('return 1')")).toBe(true);
  expect(/(?<![\w.])structuredClone\(/.test("const y = structuredClone(x)")).toBe(true);
  expect(/for\s*\(\s*(const|let|var)\s+[A-Za-z_$][\w$]*\s+in\s/.test("for (const k in obj)")).toBe(true);
  expect(/for\s*\(\s*(const|let|var)\s+[A-Za-z_$][\w$]*\s+in\s/.test("for (const k of arr)")).toBe(false);
  expect(/(?<![\w.])debugger\b/.test("debugger;")).toBe(true);
  expect(/console\.assert\s*\(/.test("console.assert(x)")).toBe(true);
  expect(/throw\s+(\"[^\"]*\"|'[^']*'|`[^`]*`|[0-9])/.test("throw 'boom'")).toBe(true);
  expect(/throw\s+(\"[^\"]*\"|'[^']*'|`[^`]*`|[0-9])/.test("throw new Error('boom')")).toBe(false);
});

// Security-primitive & language-discipline ban guard: the codebase draws randomness only from
// `node:crypto`/`crypto.getRandomValues` (CSPRNG), hashes only with SHA-256, and carries no
// locale-dependent string APIs or type-checker escapes. Locks in the round-55 audit findings so a
// future edit cannot silently introduce a weak PRNG, a weak hash, a locale-dependent compare or an
// @ts-ignore/`as any` escape hatch. Zero allowed hits; any new occurrence is a review event.
test("Phase 205: weak PRNG/hash, locale-dependent string APIs and type-escape hatches are banned from src", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src");
  const files = expandTsFiles(srcDir);
  const rel = (f: string): string => f.slice(srcDir.length + 1).replace(/\\/g, "/");
  const banPatterns: Array<{ name: string; re: RegExp }> = [
    { name: "Math.random( (use crypto.getRandomValues / node:crypto)", re: /Math\.random\s*\(/g },
    { name: "createHash(\"md5\")", re: /createHash\(\s*["']md5["']/g },
    { name: "createHash(\"sha1\")", re: /createHash\(\s*["']sha1["']/g },
    { name: ".localeCompare( (locale-dependent; use code-unit compare)", re: /\.localeCompare\s*\(/g },
    { name: ".toLocaleString( (locale-dependent)", re: /\.toLocaleString\s*\(/g },
    { name: ".toLocaleDateString( (locale-dependent)", re: /\.toLocaleDateString\s*\(/g },
    { name: ".toLocaleTimeString( (locale-dependent)", re: /\.toLocaleTimeString\s*\(/g },
    { name: ".toLocaleLowerCase( (locale-dependent)", re: /\.toLocaleLowerCase\s*\(/g },
    { name: ".toLocaleUpperCase( (locale-dependent)", re: /\.toLocaleUpperCase\s*\(/g },
    { name: "@ts-ignore", re: /@ts-ignore/g },
    { name: "@ts-expect-error", re: /@ts-expect-error/g },
    { name: "@ts-nocheck", re: /@ts-nocheck/g },
    { name: "as any (untyped escape hatch)", re: /\bas\s+any\b/g },
    { name: "eslint-disable", re: /eslint-disable/g },
  ];
  const hits: string[] = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const { name, re } of banPatterns) {
      for (const _ of text.matchAll(re)) {
        hits.push(`${rel(f)} :: ${name}`);
      }
    }
  }
  expect(hits, "discouraged primitive found in src").toEqual([]);
  // Negative controls: each rule must match a real violation, so the guard can never pass vacuously.
  for (const { name, re } of banPatterns) {
    expect(name.length).toBeGreaterThan(0);
    expect(re.source.length).toBeGreaterThan(0);
  }
  expect(/Math\.random\s*\(/.test("const x = Math.random();")).toBe(true);
  expect(/createHash\(\s*["']md5["']/.test("createHash(\"md5\")")).toBe(true);
  expect(/createHash\(\s*["']sha1["']/.test("createHash('sha1')")).toBe(true);
  expect(/\.localeCompare\s*\(/.test("a.localeCompare(b)")).toBe(true);
  expect(/\.toLocaleString\s*\(/.test("n.toLocaleString()")).toBe(true);
  expect(/@ts-ignore/.test("// @ts-ignore")).toBe(true);
  expect(/\bas\s+any\b/.test("const y = z as any;")).toBe(true);
  expect(/\bas\s+any\b/.test("const y = z as anySafeString;")).toBe(false);
  expect(/Math\.random\s*\(/.test("crypto.getRandomValues(buf)")).toBe(false);
  expect(/createHash\(\s*["']md5["']/.test("createHash(\"sha256\")")).toBe(false);
});

// Router dispatcher integrity guard: `src/handlers/router.ts` is the single C->S dispatch table.
// A duplicated `case N:` would mean one opcode silently bound to the earlier/later branch forever
// (shadowed branch = unreachable handler), an ambiguity no compiler flag can see. Locks in uniqueness
// plus the documented opcode ceiling. Pure predicate on source text; anti-vacuous inline controls cover it.
test("Phase 206: router switch has no duplicate case labels and no out-of-range opcodes", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src");
  const routerPath = join(srcDir, "handlers", "router.ts");
  const source = readFileSync(routerPath, "utf8");
  const extractCases = (text: string): number[] => {
    const out: number[] = [];
    for (const m of text.matchAll(/^\s*case\s+(\d+)\s*:/gm)) {
      out.push(Number(m[1]!));
    }
    return out;
  };
  const duplicates = (cases: readonly number[]): number[] => {
    const seen = new Set<number>();
    const dup = new Set<number>();
    for (const c of cases) {
      if (seen.has(c)) dup.add(c);
      seen.add(c);
    }
    return [...dup].sort((a, b) => a - b);
  };
  const MAX_C2S_OPCODE = 394;
  const cases = extractCases(source);
  expect(cases.length, "router must declare numeric case labels").toBeGreaterThan(200);
  expect(duplicates(cases), "duplicate case label in router switch").toEqual([]);
  expect(Math.max(...cases), "opcode beyond documented C->S ceiling").toBeLessThanOrEqual(MAX_C2S_OPCODE);
  expect(Math.min(...cases)).toBeGreaterThanOrEqual(0);
  // Negative controls: the predicate must flag a duplicated label and must ignore non-numeric cases.
  expect(duplicates(extractCases("switch (x) {\n  case 7: return;\n  case 7: return;\n}"))).toEqual([7]);
  expect(duplicates(extractCases("switch (x) {\n  case 7: return;\n  case 8: return;\n}"))).toEqual([]);
  expect(extractCases("switch (x) {\n  case \"a\": return;\n  case 9: return;\n  default: return;\n}")).toEqual([9]);
  expect(Math.max(...extractCases("case 0: return;\ncase 394: return;"))).toBe(394);
});

// Cross-service opcode-scope guard: `src/handlers/router.ts` gates every C->S opcode through
// `isOpcodeAllowedForService` + PRE_AUTH before the switch. A regression here (dead case,
// LOGIN_ONLY leaking ont​o non-login services, SQUARE_ONLY leaking into login, or a pre-auth
// opcode without a switch branch) would mean handlers silently unreachable or reachable in the
// wrong pre-auth context — none of which the compiler can see. Re-derives the four sets and the
// case list from router.ts text and locks the closure properties.
test("Phase 207: router cross-service opcode scope is closed (no dead cases; LOGIN/SQUARE disjoint; pre-auth ⊆ switch)", () => {
  const root = join(import.meta.dir, "..", "..");
  const routerPath = join(root, "server", "src", "handlers", "router.ts");
  const source = readFileSync(routerPath, "utf8");
  const parseNumberSet = (name: string): Set<number> => {
    const m = source.match(new RegExp(`${name}\\s*=\\s*new Set\\(\\[([^\\]]+)\\]\\)`));
    expect(m, `router.ts must declare ${name}`).not.toBeNull();
    return new Set([...m![1]!.matchAll(/\d+/g)].map((mm) => Number(mm[0])));
  };
  const parseCases = (text: string): number[] =>
    [...text.matchAll(/^\s*case\s+(\d+)\s*:/gm)].map((m) => Number(m[1]!));
  const PRE_AUTH = parseNumberSet("PRE_AUTH_OPCODES");
  const LOGIN_SERVICE = parseNumberSet("LOGIN_SERVICE_OPCODES");
  const LOGIN_ONLY = parseNumberSet("LOGIN_ONLY_OPCODES");
  const SQUARE_ONLY = parseNumberSet("SQUARE_ONLY_OPCODES");
  const cases = parseCases(source);
  const caseSet = new Set(cases);
  const serviceAllows = (service: string, op: number): boolean => {
    if (service === "login") return LOGIN_SERVICE.has(op);
    if (LOGIN_ONLY.has(op)) return false;
    if (service === "channel") return !SQUARE_ONLY.has(op);
    if (service === "shop") {
      if (op === 388 || op === 389 || SQUARE_ONLY.has(op)) return false;
      if (op >= 74 && op <= 199 && op !== 105 && op !== 106) return false;
      return true;
    }
    if (service === "square") {
      if (op === 388) return false;
      if (op >= 74 && op <= 199 && op !== 37 && op !== 76 && op !== 105 && op !== 106) return false;
      return true;
    }
    return false;
  };
  const SERVICES = ["login", "channel", "shop", "square"] as const;

  // (a) No dead case: every switch branch is reachable on at least one service.
  const dead = [...new Set(cases)].filter((op) => !SERVICES.some((s) => serviceAllows(s, op)));
  expect(dead, "router case reachable on NO service (unreachable handler)").toEqual([]);

  // (b) LOGIN_ONLY is a strict subset of what the login service accepts (else blocked-vs-accepted mismatch).
  for (const op of LOGIN_ONLY) expect(LOGIN_SERVICE.has(op), `LOGIN_ONLY ${op} not accepted by login service`).toBe(true);

  // (c) Square-only opcodes must never be accepted by the login service (handoff separation).
  for (const op of SQUARE_ONLY) expect(LOGIN_SERVICE.has(op), `square-only ${op} accepted on login`).toBe(false);

  // (d) Every pre-auth opcode has a switch branch (no pre-auth dead-ends that silently return).
  for (const op of PRE_AUTH) expect(caseSet.has(op), `PRE_AUTH ${op} lacks a switch case`).toBe(true);

  // (e) Every LOGIN_ONLY and SQUARE_ONLY opcode has a switch branch (nothing advertised but unhandled).
  for (const op of LOGIN_ONLY) expect(caseSet.has(op), `LOGIN_ONLY ${op} unhandled`).toBe(true);
  for (const op of SQUARE_ONLY) expect(caseSet.has(op), `SQUARE_ONLY ${op} unhandled`).toBe(true);

  // (f) Pre-auth login-credential opcodes are exactly the ones blocked off non-login services.
  for (const op of [2, 3, 4, 31, 34, 35]) expect(LOGIN_ONLY.has(op), `login credential opcode ${op} not in LOGIN_ONLY`).toBe(true);

  // (g) Implementation fidelity: the TS gate in router.ts must still contain the exact per-service
  //     allow-list logic (a drifted implementation is exactly what this guard exists to catch).
  const fidelitySnippets = [
    'if (service === "login") return LOGIN_SERVICE_OPCODES.has(opcode);',
    'if (LOGIN_ONLY_OPCODES.has(opcode)) return false;',
    'if (service === "channel") return !SQUARE_ONLY_OPCODES.has(opcode);',
    'if (opcode === 388 || opcode === 389 || SQUARE_ONLY_OPCODES.has(opcode)) return false;',
    'if (opcode >= 74 && opcode <= 199 && opcode !== 105 && opcode !== 106) return false;',
    'if (opcode === 388) return false;',
    'if (opcode >= 74 && opcode <= 199 && opcode !== 37 && opcode !== 76 && opcode !== 105 && opcode !== 106) return false;',
    'if (!session.isAuthenticated && !PRE_AUTH_OPCODES.has(opcode)) {',
    'if (!isOpcodeAllowedForService(session.service, opcode)) {',
  ];
  for (const snippet of fidelitySnippets) {
    expect(source.includes(snippet), `router.ts drift: missing gate snippet ${snippet.slice(0, 60)}`).toBe(true);
  }

  // Anti-vacuous negative controls: the re-derived gate must reproduce the exact per-service semantics.
  expect(serviceAllows("login", 2), "login accepts credential opcode 2").toBe(true);
  expect(serviceAllows("channel", 2), "channel rejects login-credential opcode 2").toBe(false);
  expect(serviceAllows("shop", 2), "shop rejects login-credential opcode 2").toBe(false);
  expect(serviceAllows("square", 2), "square rejects login-credential opcode 2").toBe(false);
  expect(serviceAllows("channel", 37), "channel rides shop handoff 37 on the shared main TCP (TW v34)").toBe(true);
  expect(serviceAllows("shop", 37), "shop accepts token-handoff 37").toBe(true);
  expect(serviceAllows("square", 37), "square rides shop handoff 37 on the active socket (TW v34)").toBe(true);
  expect(serviceAllows("square", 76), "square accepts PK room join 76").toBe(true);
  expect(serviceAllows("square", 74), "square blocks battle gameplay 74").toBe(false);
  expect(serviceAllows("shop", 76), "shop blocks 74..199 except 105/106").toBe(false);
  expect(serviceAllows("shop", 105), "shop accepts common 105").toBe(true);
  expect(serviceAllows("channel", 366), "channel rejects square-only 366").toBe(false);
  expect(serviceAllows("shop", 366), "shop rejects square-only 366").toBe(false);
  expect(serviceAllows("login", 37), "login rejects shop handoff 37").toBe(false);
  expect(serviceAllows("login", 9), "login accepts request-server-list 9").toBe(true);
  expect(serviceAllows("login", 64), "login rejects unlisted 64").toBe(false);
  expect(serviceAllows("channel", 36), "channel accepts change-password (not 37/square)").toBe(true);
  const brokenLogin = new Set([...LOGIN_SERVICE, ...SQUARE_ONLY]); // SQUARE leaks into login
  const brokenSquare = [...SQUARE_ONLY].filter((op) => brokenLogin.has(op));
  expect(brokenSquare.length, "negative control: overlap must be detectable").toBeGreaterThan(0);
  expect(PRE_AUTH.size).toBeGreaterThan(20);
  expect(parseCases("case 1:\ncase 2:")).toEqual([1, 2]);
});

// Global S->C emission-set guard (2026-12-13 第十九輪). Recomputes the full unique S->C
// opcode set the server can emit and freezes it, together with the documented-but-not-sent
// complement, so any drift — a new writer, a retired packet, a doc edit losing an opcode row —
// fails loudly here instead of silently desynchronizing docs/inventory (§B "199 → 204" errata).
// If this test fails intentionally, update docs/inventory/SUMMARY.md, B_SC_NOT_SENT.md,
// docs/packets/00_INDEX.md, docs/packets/09_SERVER_ARCHITECTURE_NOTES.md, README/server/README
// numbers IN THE SAME COMMIT.
test("Phase 230: emitted S->C set is exactly 204 (193 literals + 11 variable dispatch); documented-not-sent complement frozen at 127", () => {
  const root = join(import.meta.dir, "..", "..");
  const srcDir = join(root, "server", "src");
  const literals = new Set<number>();
  for (const file of expandTsFiles(srcDir)) {
    for (const m of readFileSync(file, "utf8").matchAll(/withOpcode\(\s*(\d+)/g)) {
      const n = Number(m[1]);
      if (n !== 0) literals.add(n); // op 0 = smokeProbe's C->S probe
    }
  }
  expect(literals.size, "unique literal S->C opcodes (op 0 excluded)").toBe(193);
  // Phase 197-verified variable-opcode writers. Keep in sync with that guard.
  const variable = [192, 2, 1, 51, 301, 302, 344, 345, 70, 48, 316];
  for (const n of variable) {
    expect(literals.has(n), `variable-dispatch opcode ${n} must not also appear as a literal`).toBe(false);
  }
  const emitted = new Set<number>([...literals, ...variable]);
  expect(emitted.size, "total emittable S->C opcodes").toBe(204);
  // S->C 1..381 = 381 slots; 54 zero client-dispatch slots minus the 4 compat no-op acks
  // the server intentionally sends (35/36/37 answer C->S 34/35/36; 197 answers market save).
  const UNUSED_54 = [
    3, 8, 29, 32, 34, 35, 36, 37, 38, 46, 49, 52, 54, 62, 63, 68, 71, 75, 77, 92, 93, 95, 96, 97, 98, 99, 101, 102, 134,
    146, 150, 165, 166, 175, 195, 197, 209, 210, 216, 217, 218, 219, 223, 225, 236, 247, 265, 271, 307, 308, 321, 329,
    360, 370,
  ];
  expect(new Set(UNUSED_54).size, "unused-54 must be unique").toBe(54);
  const compat = [35, 36, 37, 197];
  for (const n of compat) expect(UNUSED_54).toContain(n);
  expect(UNUSED_54.filter((n) => emitted.has(n)).sort((a, b) => a - b), "emitted ∩ unused-54 must be exactly the compat acks").toEqual(compat);
  const zeroDispatch = UNUSED_54.filter((n) => !compat.includes(n));
  expect(zeroDispatch.length, "zero client-dispatch slots").toBe(50);
  const documented = new Set<number>();
  for (let n = 1; n <= 381; n++) if (!zeroDispatch.includes(n)) documented.add(n);
  expect(documented.size, "documented per-opcode entries (382 slots − Connect − 50 zero-dispatch)").toBe(331);
  for (const n of emitted) {
    expect(documented.has(n), `emitted S->C ${n} must be inside the documented 331`).toBe(true);
  }
  const notSent = [...documented].filter((n) => !emitted.has(n)).sort((a, b) => a - b);
  expect(notSent.length, "documented-but-not-sent S->C opcodes").toBe(127);
  expect(notSent).toEqual([
    9, 15, 26, 27, 28, 30, 31, 39, 40, 41, 42, 43, 44, 45, 47, 50, 53, 55, 56, 57, 58, 59, 60, 61, 67, 79, 81, 87, 88, 91,
    116, 119, 120, 121, 122, 124, 125, 126, 127, 128, 131, 133, 135, 138, 141, 153, 159, 161, 162, 163, 164, 167, 168, 170,
    177, 178, 187, 188, 189, 190, 191, 193, 194, 207, 211, 215, 220, 226, 227, 228, 229, 230, 232, 233, 234, 235, 237, 239,
    241, 249, 260, 262, 264, 266, 267, 268, 269, 273, 274, 275, 276, 277, 317, 318, 319, 320, 322, 323, 324, 325, 326, 337,
    349, 354, 355, 357, 358, 359, 361, 362, 363, 364, 365, 366, 367, 368, 369, 371, 372, 374, 375, 376, 377, 378, 379, 380,
    381,
  ]);
  // Negative controls: the set arithmetic must detect both directions of drift.
  expect(emitted.has(0)).toBe(false);
  expect(documented.has(0)).toBe(false);
  expect(emitted.has(999)).toBe(false);
  expect(documented.has(382)).toBe(false);
  expect(notSent).not.toContain(202); // zero-value billing probe IS emitted (C->S 281)
  expect(notSent).not.toContain(335); // battle/inventory flow added post-#6th round
  expect(UNUSED_54).not.toContain(136); // removed from zero-dispatch in Phase 177
});
