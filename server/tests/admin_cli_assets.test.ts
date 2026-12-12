/**
 * Phase 215: admin CLI asset-command closure — the offline operator asset surface
 * (`check-config`, `inspect-assets --maps/--all-maps/--deep`, `list-assets`, `export-asset`,
 * `export-map-catalog`, `render-font`) previously had zero direct in-process coverage even though
 * the underlying library functions were exercised. These tests pin the CLI wrappers: argument
 * validation throws deterministically, real asset exports land on disk, and the deep audit stays green.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GameDatabase } from "../src/db/database.ts";
import {
  runAdminCommand,
  runCheckConfig,
  runExportAsset,
  runExportMapCatalog,
  runInspectAssets,
  runListAssets,
  runRenderFont,
} from "../src/tools/adminCli.ts";

const REPO_ROOT = join(import.meta.dir, "..", "..");
const tmpDirs: string[] = [];
const freshTmp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "bnb-cli-assets-"));
  tmpDirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Phase 215: admin CLI asset commands (real TW v34 client packs)", () => {
  test("check-config prints merged configuration summary for the built-in defaults", () => {
    const out = runCheckConfig();
    expect(out).toContain("Config OK");
    expect(out).toContain("shopItems");
    expect(out).toContain("fxAssets      : OK");
  });

  test("runInspectAssets verifies all client maps when asked (verifyAllMaps)", async () => {
    const res = await runInspectAssets(REPO_ROOT, { verifyAllMaps: true });
    expect(res.ok).toBe(true);
    expect(res.output).toContain("AllMaps");
  });

  test("runInspectAssets --deep stays green on the shipped client archives", async () => {
    const res = await runInspectAssets(REPO_ROOT, { deep: true });
    expect(res.ok).toBe(true);
    expect(res.output).toContain("DeepCrc");
    expect(res.output).toContain("DeepMaps");
    expect(res.output).toContain("DeepSprites");
    expect(res.output).toContain("DeepTables");
  });

  test("inspect-assets against an asset dir without packs reports the missing-pack branch", async () => {
    const res = await runInspectAssets(join(freshTmp(), "does-not-exist"), {});
    expect(res.ok).toBe(true);
    expect(res.output).toContain(".idx missing");
  });

  test("list-assets enumerates Fx entries with a prefix filter and honors --limit", async () => {
    const out = await runListAssets(undefined, {
      assetsDir: REPO_ROOT,
      prefix: "Bomb/",
      limit: 5,
    });
    expect(out).toContain("Assets matched:");
    expect(out).toContain("Bomb/Bomb00");
    const first = out.split("\n")[1]!;
    expect(first).toContain("Bomb/");
    expect(out.split("\n").length - 1).toBeLessThanOrEqual(5);
  });

  test("list-assets --json emits parseable structured output", async () => {
    const out = await runListAssets("Fx", { assetsDir: REPO_ROOT, prefix: "Bomb/", limit: 3, json: true });
    const parsed = JSON.parse(out) as { totalMatched: number; entries: Array<{ name: string }> };
    expect(parsed.totalMatched).toBeGreaterThan(0);
    expect(parsed.entries.length).toBeLessThanOrEqual(3);
    expect(parsed.entries[0]!.name.startsWith("Bomb/")).toBe(true);
  });

  test("list-assets rejects an out-of-range --limit before any IO", async () => {
    await expect(runListAssets(undefined, { assetsDir: REPO_ROOT, limit: 0 })).rejects.toThrow(/Invalid --limit/);
    await expect(runListAssets(undefined, { assetsDir: REPO_ROOT, limit: 20_001 })).rejects.toThrow(/Invalid --limit/);
  });

  test("export-asset flag validation throws before touching packs", async () => {
    await expect(runExportAsset(undefined, {})).rejects.toThrow(/Usage: export-asset/);
    await expect(runExportAsset("Fx:Bomb/Bomb00", {})).rejects.toThrow(/Missing required flag: --out/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), fps: 12 }),
    ).rejects.toThrow(/--fps requires --apng/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), tickMs: 100 }),
    ).rejects.toThrow(/--tick-ms requires --apng/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), maxFrames: 4 }),
    ).rejects.toThrow(/--max-frames requires --apng/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), loop: 3 }),
    ).rejects.toThrow(/--loop requires --apng/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), scale: 2 }),
    ).rejects.toThrow(/--scale requires --png or --apng/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), state: "0" }),
    ).rejects.toThrow(/--state requires --png or --apng/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), png: true, cellSize: 16, sheet: true }),
    ).rejects.toThrow(/--cell-size cannot be combined/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), png: true, frame: -1 }),
    ).rejects.toThrow(/Invalid --frame index/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), png: true, sheet: true, cols: 0 }),
    ).rejects.toThrow(/Invalid --cols/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), png: true, cellSize: 2 }),
    ).rejects.toThrow(/Invalid --cell-size/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), apng: true, fps: 0 }),
    ).rejects.toThrow(/Invalid --fps/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), apng: true, delayMs: 0 }),
    ).rejects.toThrow(/Invalid --delay-ms/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), apng: true, tickMs: 1001 }),
    ).rejects.toThrow(/Invalid --tick-ms/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), apng: true, maxFrames: 0 }),
    ).rejects.toThrow(/Invalid --max-frames/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), apng: true, items: true, itemAnimTicks: 0 }),
    ).rejects.toThrow(/Invalid --item-anim-ticks/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), apng: true, maxCycleTicks: 0 }),
    ).rejects.toThrow(/Invalid --max-cycle-ticks/);
    await expect(
      runExportAsset("Fx:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), apng: true, loop: 65536 }),
    ).rejects.toThrow(/Invalid --loop/);
    await expect(runExportAsset("NoColonHere", { outPath: join(freshTmp(), "x.png"), png: true })).rejects.toThrow(
      /Invalid asset specifier/,
    );
    await expect(
      runExportAsset("notapack:Bomb/Bomb00", { outPath: join(freshTmp(), "x.png"), png: true }),
    ).rejects.toThrow(/Unknown pack/);
    await expect(runExportAsset("Fx:   ", { outPath: join(freshTmp(), "x.png"), png: true })).rejects.toThrow(
      /entry path cannot be empty/,
    );
  });

  test("export-asset --png writes a real PNG decoded from the shipped Fx pack", async () => {
    const outPath = join(freshTmp(), "bomb00.png");
    const out = await runExportAsset("Fx:Bomb/Bomb00", { assetsDir: REPO_ROOT, outPath, png: true });
    expect(out).toContain("Exported");
    const bytes = readFileSync(outPath);
    expect(bytes.length).toBeGreaterThan(100);
    expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  });

  test("export-asset --json emits a sprite-v2 payload for a shipped entry", async () => {
    const outPath = join(freshTmp(), "bomb00.json");
    const out = await runExportAsset("Fx:Bomb/Bomb00", { assetsDir: REPO_ROOT, outPath, json: true });
    expect(out).toContain("Exported");
    const parsed = JSON.parse(readFileSync(outPath, "utf8")) as { format: string; frameCount?: number };
    expect(parsed.format).toMatch(/sprite-v2|minimap/);
  });

  test("export-map-catalog validates its arguments and writes a catalog file", async () => {
    await expect(runExportMapCatalog({})).rejects.toThrow(/Usage: export-map-catalog/);
    await expect(runExportMapCatalog({ outPath: join(freshTmp(), "m.json"), startId: 0 })).rejects.toThrow(
      /Invalid --start-id/,
    );
    await expect(runExportMapCatalog({ outPath: join(freshTmp(), "m.json"), startId: 65001 })).rejects.toThrow(
      /Invalid --start-id/,
    );
    const outPath = join(freshTmp(), "catalog.json");
    const out = await runExportMapCatalog({ assetsDir: REPO_ROOT, outPath, wrapConfig: true, json: true });
    const parsed = JSON.parse(out) as { exportedCount: number; wrapConfig: boolean };
    expect(parsed.wrapConfig).toBe(true);
    expect(parsed.exportedCount).toBeGreaterThan(500);
    const written = JSON.parse(readFileSync(outPath, "utf8")) as { extraMaps: Array<unknown> };
    expect(written.extraMaps.length).toBe(parsed.exportedCount);
  });

  test("render-font validates arguments and renders a glyph sheet from the shipped font", async () => {
    expect(() => runRenderFont("CxUni", "A", {})).toThrow(/Missing required flag: --out/);
    expect(() => runRenderFont("CxUni", "A", { outPath: join(freshTmp(), "f.png"), padding: 65 })).toThrow(
      /Invalid --padding/,
    );
    const outPath = join(freshTmp(), "font.png");
    const out = runRenderFont("CxUni", "爆", { assetsDir: REPO_ROOT, outPath });
    expect(out).toContain("Rendered Font PNG");
    const bytes = readFileSync(outPath);
    expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  });

  test("dispatch routes asset commands end-to-end (list-assets via runAdminCommand)", async () => {
    const db = new GameDatabase(":memory:", { seedWelcomeCoupon: false });
    try {
      const out = await runAdminCommand(db, [
        "list-assets",
        "Fx",
        "--prefix",
        "Bomb/",
        "--limit",
        "3",
        "--assets-dir",
        REPO_ROOT,
      ]);
      expect(out).toContain("Bomb/");
      const json = await runAdminCommand(db, [
        "check-config",
      ]);
      expect(json).toContain("Config OK");
    } finally {
      db.close();
    }
  });
});
