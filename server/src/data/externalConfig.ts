/**
 * Strict, type-safe loader for optional external JSON server overrides (`BNB_CONFIG_FILE`).
 * Allows customizing MOTD, channels, economy rates/fees, extra shop items, and extra maps
 * without editing TypeScript source files. Fails loudly with descriptive errors on invalid data.
 */

import { readFileSync } from "node:fs";
import type { ChannelDef, EconomyConfig } from "../config.ts";
import type { MapDef, ShopItemDef, ShopItemRole } from "./catalogs.ts";

const MAX_U32_VAL = 0xffff_ffff;
const VALID_ROLES = new Set<string>([
  "gacha_ticket",
  "egg_hammer",
  "guild_mark",
  "guild_limit",
  "rename_card",
  "title_ticket",
]);

export interface ExternalConfigData {
  motd?: string;
  channels?: ChannelDef[];
  economy?: Partial<EconomyConfig>;
  extraShopItems?: ShopItemDef[];
  extraMaps?: MapDef[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function readInt(obj: Record<string, unknown>, key: string, min: number, max: number, path: string): number {
  const v = obj[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${path}.${key} must be an integer in [${min}, ${max}]`);
  }
  return v;
}

function readOptInt(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  path: string,
): number | undefined {
  if (obj[key] === undefined) return undefined;
  return readInt(obj, key, min, max, path);
}

function readOptNum(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  path: string,
): number | undefined {
  const v = obj[key];
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
    throw new Error(`${path}.${key} must be a finite number in [${min}, ${max}]`);
  }
  return v;
}

function readStr(obj: Record<string, unknown>, key: string, maxLen: number, allowEmpty: boolean, path: string): string {
  const v = obj[key];
  if (typeof v !== "string" || (!allowEmpty && v.trim().length === 0) || v.length > maxLen) {
    throw new Error(`${path}.${key} must be a string (len ${allowEmpty ? 0 : 1}..${maxLen})`);
  }
  return v;
}

function parseChannel(raw: unknown, idx: number, defaultChannelPort: number, defaultSquarePort: number): ChannelDef {
  const p = `channels[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${p} must be an object`);
  const isSquare = raw.isSquare === undefined ? undefined : Boolean(raw.isSquare);
  const minLevel = readInt(raw, "minLevel", 0, 999, p);
  const maxLevel = readInt(raw, "maxLevel", minLevel, 999, p);
  const port =
    raw.port === undefined
      ? isSquare
        ? defaultSquarePort
        : defaultChannelPort
      : readInt(raw, "port", 0, 65535, p);
  return {
    id: readInt(raw, "id", 1, 65535, p),
    name: readStr(raw, "name", 64, false, p),
    serverGroup: readOptInt(raw, "serverGroup", 0, 255, p) ?? 0,
    channelType: readInt(raw, "channelType", 0, 255, p),
    maxUsers: readInt(raw, "maxUsers", 1, 65535, p),
    minLevel,
    maxLevel,
    port,
    ...(isSquare !== undefined ? { isSquare } : {}),
  };
}

function parseShopItem(raw: unknown, idx: number): ShopItemDef {
  const p = `extraShopItems[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${p} must be an object`);
  const currency = raw.currency;
  if (currency !== "lucci" && currency !== "cash") {
    throw new Error(`${p}.currency must be "lucci" or "cash"`);
  }
  let role: ShopItemRole | undefined;
  if (raw.role !== undefined) {
    if (typeof raw.role !== "string" || !VALID_ROLES.has(raw.role)) {
      throw new Error(`${p}.role must be one of ${[...VALID_ROLES].join(", ")}`);
    }
    role = raw.role as ShopItemRole;
  }
  const resourceName =
    raw.resourceName === undefined ? undefined : readStr(raw, "resourceName", 128, false, p);
  const attr1 = readOptInt(raw, "attr1", 0, MAX_U32_VAL, p);
  const attr2 = readOptInt(raw, "attr2", 0, MAX_U32_VAL, p);
  const marketable = raw.marketable === undefined ? true : raw.marketable;
  if (typeof marketable !== "boolean") throw new Error(`${p}.marketable must be boolean`);
  return {
    itemId: readInt(raw, "itemId", 1, MAX_U32_VAL, p),
    category: readInt(raw, "category", 0, 255, p),
    name: readStr(raw, "name", 64, false, p),
    desc: raw.desc === undefined ? "" : readStr(raw, "desc", 256, true, p),
    price: readInt(raw, "price", 0, MAX_U32_VAL, p),
    currency,
    quantity: readOptInt(raw, "quantity", 0, 65535, p) ?? 1,
    days: readOptInt(raw, "days", 0, 36500, p) ?? 0,
    marketable,
    sellBackLucci: readOptInt(raw, "sellBackLucci", 0, MAX_U32_VAL, p) ?? 0,
    ...(resourceName !== undefined ? { resourceName } : {}),
    ...(attr1 !== undefined ? { attr1 } : {}),
    ...(attr2 !== undefined ? { attr2 } : {}),
    ...(role !== undefined ? { role } : {}),
  };
}

function parseMapDef(raw: unknown, idx: number): MapDef {
  const p = `extraMaps[${idx}]`;
  if (!isRecord(raw)) throw new Error(`${p} must be an object`);
  const minPlayers = readInt(raw, "minPlayers", 1, 10, p);
  const maxPlayers = readInt(raw, "maxPlayers", minPlayers, 10, p);
  return {
    id: readInt(raw, "id", 1, MAX_U32_VAL, p),
    code: readInt(raw, "code", 0, 65535, p),
    themeType: readInt(raw, "themeType", 0, 255, p),
    name: readStr(raw, "name", 64, false, p),
    desc: raw.desc === undefined ? "" : readStr(raw, "desc", 256, true, p),
    fileName: readStr(raw, "fileName", 128, false, p),
    themeFile: readStr(raw, "themeFile", 128, false, p),
    rgbColor: readOptInt(raw, "rgbColor", 0, 0xffffff, p) ?? 0xffffff,
    modeFlags: readOptInt(raw, "modeFlags", 0, MAX_U32_VAL, p) ?? 1,
    minPlayers,
    maxPlayers,
  };
}

export function parseExternalConfigJson(
  jsonText: string,
  defaultChannelPort: number,
  defaultSquarePort: number,
): ExternalConfigData {
  let root: unknown;
  try {
    root = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Invalid JSON in external config file: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isRecord(root)) {
    throw new Error("External config root must be a JSON object");
  }

  const out: ExternalConfigData = {};
  if (root.motd !== undefined) {
    out.motd = readStr(root, "motd", 240, true, "root");
  }
  if (root.channels !== undefined) {
    if (!Array.isArray(root.channels) || root.channels.length === 0) {
      throw new Error("root.channels must be a non-empty array");
    }
    const seenIds = new Set<number>();
    out.channels = root.channels.map((ch, i) => {
      const parsed = parseChannel(ch, i, defaultChannelPort, defaultSquarePort);
      if (seenIds.has(parsed.id)) {
        throw new Error(`Duplicate channel id ${parsed.id} in root.channels`);
      }
      seenIds.add(parsed.id);
      return parsed;
    });
  }
  if (root.economy !== undefined) {
    if (!isRecord(root.economy)) throw new Error("root.economy must be an object");
    const econ: Partial<EconomyConfig> = {};
    const sl = readOptInt(root.economy, "starterLucci", 0, MAX_U32_VAL, "economy");
    const sc = readOptInt(root.economy, "starterCash", 0, MAX_U32_VAL, "economy");
    const mf = readOptInt(root.economy, "megaphoneFee", 0, MAX_U32_VAL, "economy");
    const cf = readOptInt(root.economy, "coupleRingFee", 0, MAX_U32_VAL, "economy");
    const gf = readOptInt(root.economy, "guildCreateFee", 0, MAX_U32_VAL, "economy");
    const mt = readOptInt(root.economy, "marketTaxBps", 0, 5000, "economy");
    const ge = readOptInt(root.economy, "giftExpireDays", 0, 3650, "economy");
    const er = readOptNum(root.economy, "expRate", 0.1, 100, "economy");
    const lr = readOptNum(root.economy, "lucciRate", 0.1, 100, "economy");
    if (sl !== undefined) econ.starterLucci = sl;
    if (sc !== undefined) econ.starterCash = sc;
    if (mf !== undefined) econ.megaphoneFee = mf;
    if (cf !== undefined) econ.coupleRingFee = cf;
    if (gf !== undefined) econ.guildCreateFee = gf;
    if (mt !== undefined) econ.marketTaxBps = mt;
    if (ge !== undefined) econ.giftExpireDays = ge;
    if (er !== undefined) econ.expRate = er;
    if (lr !== undefined) econ.lucciRate = lr;
    out.economy = econ;
  }
  if (root.extraShopItems !== undefined) {
    if (!Array.isArray(root.extraShopItems)) throw new Error("root.extraShopItems must be an array");
    out.extraShopItems = root.extraShopItems.map((it, i) => parseShopItem(it, i));
  }
  if (root.extraMaps !== undefined) {
    if (!Array.isArray(root.extraMaps)) throw new Error("root.extraMaps must be an array");
    out.extraMaps = root.extraMaps.map((m, i) => parseMapDef(m, i));
  }
  return out;
}

export function loadExternalConfigFile(
  filePath: string,
  defaultChannelPort: number,
  defaultSquarePort: number,
): ExternalConfigData {
  const raw = readFileSync(filePath, "utf8");
  return parseExternalConfigJson(raw, defaultChannelPort, defaultSquarePort);
}
