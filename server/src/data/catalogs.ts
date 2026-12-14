/**
 * Static game catalogs serialized into exact CA.exe SmartStream wire format:
 * - Server / Channel list (S->C 10, sub_65CCC7)
 * - Map catalog (S->C 206, sub_50BBA1 — streamHash verified by S->C 208!)
 * - Shop / Item catalog (S->C 64, sub_61D6AF + sub_61C007)
 */

import { randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { MAX_CLIENT_CHANNELS } from "../codec/channelIdentity.ts";
import { effectiveSquareCapacity } from "../codec/clientLimits.ts";
import {
  type EncodedSmartStream,
  SmartStreamReader,
  SmartStreamWriter,
  decodeSmartStream,
  decodeSsdFile,
  encodeSsdFile,
  MAX_SSD_FILE_BYTES,
} from "../codec/smartStream.ts";
import type { ChannelDef } from "../config.ts";
import { ipv4ToNetBytes } from "../util/net.ts";
import { readFileCappedSync } from "../util/file.ts";

interface ClientSsdAsset {
  fileName: string;
  encoded: Uint8Array;
  fileAdler32: number;
  streamHash: number;
}

export interface ClientSsdBundle {
  fxdynimginfo?: ClientSsdAsset;
  csysstr?: ClientSsdAsset;
  multisvr?: ClientSsdAsset;
  filterstr?: ClientSsdAsset;
}

/**
 * Build a self-pointing `multisvr.ssd` SmartStream asset for S->C 1 (sub_660D5A).
 * Prevents C->S 0 sync from overwriting a local client's `multisvr.ssd` with production IPs.
 */
export function encodeMultisvrAsset(host: string, port: number): ClientSsdAsset {
  const w = new SmartStreamWriter(64);
  w.u8(0); // groupCount = 0 (TW convention)
  w.u16(1); // serverCount = 1
  w.raw(ipv4ToNetBytes(host));
  w.u16(port);
  w.u8(0); // groupIdx = 0
  w.u8(0); // trailerFlag = 0
  const fileBytes = encodeSsdFile(w.toRaw(), true);
  const dec = decodeSsdFile(fileBytes);
  return {
    fileName: "multisvr.ssd",
    encoded: dec.encoded,
    fileAdler32: dec.fileAdler32,
    streamHash: dec.streamHash,
  };
}

/**
 * Load optional client .ssd tables for C->S 0 dynamic resource sync (sub_626F1D):
 *   S->C 192 (sub_4BBE30): fxdynimginfo.ssd
 *   S->C   2 (sub_65814A): csysstr.ssd
 *   S->C   1 (sub_660D5A): multisvr.ssd (generated from publicIp:loginPort when supplied)
 *   S->C  51 (sub_64F1EA): filterstr.ssd
 */
export function loadClientSsdAssets(
  dir: string,
  selfEndpoint?: { host: string; port: number },
): ClientSsdBundle {
  const out: ClientSsdBundle = {};
  if (selfEndpoint) {
    out.multisvr = encodeMultisvrAsset(selfEndpoint.host, selfEndpoint.port);
  }
  const trimmedDir = dir.trim();
  if (!trimmedDir) return out;
  const loadOne = (fileName: string): ClientSsdAsset | undefined => {
    const p = join(trimmedDir, fileName);
    if (!existsSync(p)) return undefined;
    try {
      // Bound the startup read: an oversized .ssd is treated as missing (same skip semantics as invalid files)
      const dec = decodeSsdFile(new Uint8Array(readFileCappedSync(p, MAX_SSD_FILE_BYTES, fileName)));
      return { fileName, encoded: dec.encoded, fileAdler32: dec.fileAdler32, streamHash: dec.streamHash };
    } catch {
      return undefined;
    }
  };
  out.fxdynimginfo = loadOne("fxdynimginfo.ssd");
  out.csysstr = loadOne("csysstr.ssd");
  out.filterstr = loadOne("filterstr.ssd");
  return out;
}

export interface MapDef {
  id: number;
  code: number;
  /**
   * Client visibility tier (entry offset +4, NOT the graphic theme — the graphic theme is `themeFile`).
   * CA.exe `sub_50BADE` keeps an entry only when `entry+4 == CDynamicMapMan+72` — the sync value set
   * from the account permission bucket (`sub_5093F0`; normal accounts get 0) with a premium/GM bypass
   * only when `entry+228 == 1`. Non-zero values hide the map from normal accounts entirely.
   * Keep 0 for all regular maps; `themeFile` (graphic theme, `Map/` icon via `Theme/<themeFile>Newmap_Icon`) is unaffected.
   */
  themeType: number;
  name: string;
  desc: string;
  fileName: string;
  themeFile: string;
  rgbColor: number;
  modeFlags: number;
  minPlayers: number;
  maxPlayers: number;
  /**
   * 0-based index of `Map/<fileName>` inside TW v34 `Fx.idx` (`sub_52EEF7` enumeration order).
   * Used in `S->C 115` (`sub_5015A8` `u16 fxMapIdx` -> `sub_52E70C(dword_9192A8, idx)` `52 * idx`).
   * Automatically overridden at runtime when `Fx.idx` is present in `config.assetsDir`.
   */
  fxMapIdx?: number;
}

export type ShopItemRole =
  | "gacha_ticket"
  | "egg_hammer"
  | "guild_mark"
  | "guild_limit"
  | "rename_card"
  | "title_ticket";

export interface ShopItemDef {
  itemId: number;
  category: number;
  name: string;
  /** ASCII resource/sprite key emitted at UserItem +32 (sub_61BBA0 / sub_61BEE2); avoids CP950 display text breaking asset lookup. */
  resourceName?: string;
  /** Optional UserItem +56 (attr1), e.g. cat 39: 0 = guild mark (CS 377), 2 = guild limit (CS 383) per sub_60278F L454059. */
  attr1?: number;
  /** Optional UserItem +68 (attr2), e.g. cat 10: 1|4|6|7 -> subTab 0..3, cat 20: 0..1 -> subTab 1 per sub_60B9BE. */
  attr2?: number;
  /** Server-side special consumption role checked by CS 287 / 310 / 315 / 377 / 383. */
  role?: ShopItemRole;
  desc: string;
  price: number;
  /** 0 = Lucci, 1 = Cash (Gash/Point) */
  currency: "lucci" | "cash";
  quantity: number;
  days: number;
  marketable: boolean;
  sellBackLucci: number;
}

/**
 * Map a CA.exe UserItem category to UserMarket browse tabs matching sub_5DB6CD / sub_5DB6DE (L419922..419947):
 *   mainCat 0 (tab 5000 UM_TabMain) = All/Featured
 *   mainCat 1 (tab 5001 S_TabChar)  = Character cosmetics / balloons / rides / flags / nametags
 *   mainCat 2 (tab 5002 S_TabSlot)  = Active slot / consumable / ticket / functional items
 */
export function itemCategoryToMarketTab(category: number): { mainCat: number; subCat: number } {
  switch (category) {
    case 9:
    case 10:
    case 13:
    case 17:
    case 34:
      return { mainCat: 1, subCat: 0 };
    default:
      return { mainCat: 2, subCat: 0 };
  }
}

/**
 * Validate whether a shop item `category` may be equipped into `equipSlot` (`0..23`) via `C->S 277`.
 * Blocks non-equippable service/package/ticket categories (package 11, gacha/hammer 20, rename 37,
 * guild tickets 39) while allowing authentic TW v34 active/cosmetic categories:
 * - Quick-bar active/consumable items (`1`, `15`): slots `0..23` (primary quick-bar `0..5`)
 * - Cosmetics / accessories (`9` hat/deco, `10` water balloon, `13` flag, `17` ride/pet, `34` nametag, `36` title)
 */
export function isValidEquipSlotForCategory(category: number, equipSlot: number): boolean {
  if (!Number.isInteger(equipSlot) || equipSlot < 0 || equipSlot > 23) return false;
  switch (category) {
    case 11: // Package bundle (opened via purchase/unpack, never equipped)
    case 20: // Gacha ticket / egg hammer (consumed via C->S 310 / 315)
    case 37: // Rename card (consumed via C->S 287)
    case 39: // Guild mark / guild limit ticket (consumed via C->S 377 / 383)
      return false;
    default:
      return true;
  }
}

export interface QuestDef {
  questId: number;
  rewardLucci: number;
  rewardExp: number;
  /** Optional: require another `questId` to already be completed before `C->S 44` grants reward. */
  prereqQuestId?: number;
  /** Optional: require at least one prior `C->S 43` quest record before `C->S 44` grants reward. */
  requireAdvance?: boolean;
  /** Optional: minimum `quests.step` recorded via `C->S 43` before `C->S 44` grants reward. */
  minStep?: number;
  /** Optional: minimum character level required before `C->S 44` grants reward. */
  minLevel?: number;
  /** Optional: minimum total settled matches (`wins + losses + draws`) required before `C->S 44`. */
  minMatches?: number;
  /** Optional: minimum settled wins required before `C->S 44` grants reward. */
  minWins?: number;
}

/** Authoritative server-side quest catalog (blocks arbitrary questId 1..9999 Lucci farming on C->S 44). */
export const DEFAULT_QUESTS: QuestDef[] = [
  { questId: 1, rewardLucci: 300, rewardExp: 50 },
  { questId: 2, rewardLucci: 300, rewardExp: 50 },
  { questId: 3, rewardLucci: 300, rewardExp: 50 },
  { questId: 4, rewardLucci: 300, rewardExp: 50 },
  { questId: 5, rewardLucci: 500, rewardExp: 100 },
  { questId: 10, rewardLucci: 300, rewardExp: 50 },
  { questId: 101, rewardLucci: 300, rewardExp: 50 },
  { questId: 102, rewardLucci: 300, rewardExp: 50 },
  { questId: 103, rewardLucci: 300, rewardExp: 50 },
  { questId: 201, rewardLucci: 400, rewardExp: 80 },
  { questId: 777, rewardLucci: 300, rewardExp: 50 },
  { questId: 1234, rewardLucci: 300, rewardExp: 50 },
];
/**
 * Regular TW v34 maps. `themeType` is 0 for every entry on purpose: the client keeps only
 * entries whose theme byte equals the account permission bucket (0 for normal accounts —
 * CA.exe `sub_50BADE` / `sub_5093F0`), so a non-zero value hides the map from normal rooms.
 * The graphic theme is `themeFile` (used for `Map/<fileName>` and the select-screen icon).
 */
export const DEFAULT_MAPS: MapDef[] = [
  {
    id: 1,
    code: 1,
    themeType: 0,
    name: "村莊 10",
    desc: "各式商店及小屋林立的村莊，是一個可愛的小村莊，請在這裡享受遊戲吧！",
    fileName: "Village10",
    themeFile: "Village",
    rgbColor: 0x3399ff,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 6, // Verified against Fx.idd.zip Map/Village10 binary spawnCount = 6
    fxMapIdx: 538,
  },
  {
    id: 2,
    code: 2,
    themeType: 0,
    name: "海盜 14",
    desc: "海盜船長所建造的海盜船，屋子裡充滿了很多的寶物",
    fileName: "Patrit14",
    themeFile: "Patrit",
    rgbColor: 0x2266aa,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 8,
    fxMapIdx: 480,
  },
  {
    id: 3,
    code: 3,
    themeType: 0,
    name: "海盜 01",
    desc: "海盜船長所建造的海盜船，屋子裡充滿了很多的寶物",
    fileName: "Patrit01",
    themeFile: "Patrit",
    rgbColor: 0x2277bb,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 8,
    fxMapIdx: 467,
  },
  {
    id: 4,
    code: 4,
    themeType: 0,
    name: "森林 07",
    desc: "這裡是位於爆爆村西邊一大片繁茂的森林，有美麗的花朵及翠綠的樹木。",
    fileName: "Forest07",
    themeFile: "Forest",
    rgbColor: 0x228833,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 8,
    fxMapIdx: 145,
  },
  {
    id: 5,
    code: 5,
    themeType: 0,
    name: "工廠 01",
    desc: "製作各種水球的工廠喔！經過水溝時會突然跳出水柱，要小心唷！",
    fileName: "Factory01",
    themeFile: "Factory",
    rgbColor: 0x778899,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 8,
    fxMapIdx: 111,
  },
  {
    id: 6,
    code: 6,
    themeType: 0,
    name: "礦山 01",
    desc: "位於爆爆村東方，可以挖掘寶石的地方",
    fileName: "Mine01",
    themeFile: "Mine",
    rgbColor: 0x886644,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 6, // Verified against Fx.idd.zip Map/Mine01 binary spawnCount = 6
    fxMapIdx: 233,
  },
  {
    id: 7,
    code: 7,
    themeType: 0,
    name: "冰原 01",
    desc: "位於爆爆村上方，是個冰天雪地，沒什麼人敢接近的地方！",
    fileName: "Ice01",
    themeFile: "Ice",
    rgbColor: 0x66ccff,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 4, // Verified against Fx.idd.zip Map/Ice01 binary spawnCount = 4
    fxMapIdx: 190,
  },
  {
    id: 8,
    code: 8,
    themeType: 0,
    name: "海洋 01",
    desc: "爆爆村南方的熱帶海洋，是個消暑的好去處",
    fileName: "Ocean01",
    themeFile: "Ocean",
    rgbColor: 0x0099cc,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 8,
    fxMapIdx: 420,
  },
  {
    id: 9,
    code: 9,
    themeType: 0,
    name: "沙漠 01",
    desc: "這裡是靠近小鎮的一個沙漠地圖，來好好的享受涼爽的綠洲和酷熱的沙漠囉.",
    fileName: "Desert01",
    themeFile: "Desert",
    rgbColor: 0xddaa55,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 4, // Verified against Fx.idd.zip Map/Desert01 binary spawnCount = 4
    fxMapIdx: 77,
  },
  {
    id: 10,
    code: 10,
    themeType: 0,
    name: "營地 01",
    desc: "在野戰營地丟水球時要特別小心，一旦水球碰到尖銳的物品可是會立刻爆炸的啊~~",
    fileName: "Camp01",
    themeFile: "Camp",
    rgbColor: 0x558844,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 8,
    fxMapIdx: 31,
  },
  {
    id: 11,
    code: 11,
    themeType: 0,
    name: "墓仔埔 01",
    desc: "有幽靈出沒的墓仔埔，在這陰森的墓仔埔要多加小心，千萬不要被幽靈碰到啊",
    fileName: "Cemetery01",
    themeFile: "Cemetery",
    rgbColor: 0x554477,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 8,
    fxMapIdx: 49,
  },
  {
    id: 12,
    code: 12,
    themeType: 0,
    name: "蛋糕店 01",
    desc: "聽說繁榮村莊附近新開幾家的糕點店唷!裡面有一堆很好吃的餅乾和蛋糕!!",
    fileName: "Cookie01",
    themeFile: "Cookie",
    rgbColor: 0xff88aa,
    modeFlags: 0,
    minPlayers: 1,
    maxPlayers: 8,
    fxMapIdx: 71,
  },
];

/**
 * Built-in reconstruction/demo shelf (official TW v34 price/catalog never shipped with the client).
 * Every entry is UNIFORM-PRICED for local/test use: Lucci items sell at 100 Lucci with 50 Lucci
 * sell-back, Cash items sell at 10 cash with no sell-back. `resourceName` keys are verified to
 * exist in `Fx.idx` (see tests/crypto_codec.test.ts crossCheckShopItemsAgainstPacks).
 * Categories are restricted to what the TW v34 client shelf logic understands
 * (CA.exe sub_60B8BE mainTab / sub_60B9BE subTab) — see isValidEquipSlotForCategory above.
 */
export const DEFAULT_SHOP_ITEMS: ShopItemDef[] = [
  // ---- Category 1: active battle consumables (Lucci, 100 each, packs of 10) ----
  {
    itemId: 1001,
    category: 1,
    name: "針 (10個)",
    resourceName: "Item/Niddle", // Authentic Nexon Fx.idx key (CA.exe.c:77120, 77251, 456690)
    desc: "被水球包住時可立即戳破脫困",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1002,
    category: 1,
    name: "盾牌 (10個)",
    resourceName: "Item/Shield",
    desc: "短時間內抵擋水柱攻擊",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1003,
    category: 1,
    name: "飛鏢 (10個)",
    resourceName: "Item/Dart",
    desc: "朝前方直線射出引爆水球",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1006,
    category: 1,
    name: "陷阱 (10個)",
    resourceName: "Item/Trap",
    desc: "放置在地面使踩到的敵人陷入麻痺",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1007,
    category: 1,
    name: "氧氣瓶 (10個)",
    resourceName: "Item/Oxygen",
    desc: "延長被水球困住的時間並等待救援",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1011,
    category: 1,
    name: "能量補充劑 (10個)",
    resourceName: "Item/ItemEnergy",
    desc: "快速恢復行動的體力與活力",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1015,
    category: 1,
    name: "鑽頭 (10個)",
    resourceName: "Item/Drill",
    desc: "鑽穿前方的牆壁打開通道",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1016,
    category: 1,
    name: "氮氣推進 (10個)",
    resourceName: "Item/Nitro",
    desc: "短時間內大幅提高移動速度",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  // ---- Category 15: placeable / seasonal consumables ----
  {
    itemId: 1004,
    category: 15,
    name: "超級香蕉 (10個)",
    resourceName: "Item/Banana00",
    desc: "在地上放置香蕉皮使對手滑倒",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1005,
    category: 15,
    name: "定時彈簧 (10個)",
    resourceName: "Item/Spring",
    desc: "踩到時可快速彈跳越過障礙物",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1017,
    category: 15,
    name: "黃金彈簧 (10個)",
    resourceName: "Item/SpringG",
    desc: "比一般彈簧彈得更高更遠",
    price: 100,
    currency: "lucci",
    quantity: 10,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 1020,
    category: 15,
    name: "聖誕樹",
    resourceName: "Item/ChristmasTree",
    desc: "歡樂的聖誕裝飾樹",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 0,
    marketable: true,
    sellBackLucci: 50,
  },
  // ---- Category 10: water balloon bombs (attr2 default 1 = subTab 0) ----
  {
    itemId: 2001,
    category: 10,
    name: "經典水球",
    resourceName: "Item/Bomb",
    attr2: 1,
    desc: "藍色經典造型水球",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 2002,
    category: 10,
    name: "黃金皇冠水球",
    resourceName: "Item/RadioBombG",
    attr2: 1,
    desc: "閃耀金色光芒的限定水球",
    price: 10,
    currency: "cash",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 0,
  },
  {
    itemId: 2003,
    category: 10,
    name: "愛心水球",
    resourceName: "Item/HollowBomb",
    attr2: 1,
    desc: "粉紅愛心造型水球，散發浪漫水花",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 2004,
    category: 10,
    name: "透明水球",
    resourceName: "Item/Hollow",
    attr2: 1,
    desc: "透明無形的隱藏水球",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 2005,
    category: 10,
    name: "骷髏水球",
    resourceName: "Item/Skeleton0",
    attr2: 1,
    desc: "帶著幽靈氣息的骷髏水球",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  // ---- Category 36: title tickets (Cash) ----
  {
    itemId: 3001,
    category: 36,
    name: "自訂稱號券",
    resourceName: "Item/UserTitle",
    role: "title_ticket",
    desc: "可自訂專屬角色稱號",
    price: 10,
    currency: "cash",
    quantity: 1,
    days: 30,
    marketable: false,
    sellBackLucci: 0,
  },
  // ---- Category 39: guild tickets (Cash) ----
  {
    itemId: 3002,
    category: 39,
    name: "公會徽章編輯券",
    resourceName: "Item/GuildMarkTicket",
    attr1: 0, // sub_60278F L454059: +56 == 0 -> sends C->S 377
    role: "guild_mark",
    desc: "變更所屬公會徽章樣式",
    price: 10,
    currency: "cash",
    quantity: 1,
    days: 0,
    marketable: false,
    sellBackLucci: 0,
  },
  {
    itemId: 3004,
    category: 39,
    name: "公會人數擴充券",
    resourceName: "Item/GuildMemberTicket",
    attr1: 2, // sub_60278F L454064: +56 == 2 -> sends C->S 383
    role: "guild_limit",
    desc: "將公會成員人數上限擴充 10 人（最高 100 人）",
    price: 10,
    currency: "cash",
    quantity: 1,
    days: 0,
    marketable: false,
    sellBackLucci: 0,
  },
  // ---- Category 20: gacha / egg tickets (Cash) ----
  {
    itemId: 4001,
    category: 20,
    name: "幸運轉蛋券",
    resourceName: "Shop/S_IconCoupon",
    attr2: 0,
    role: "gacha_ticket",
    desc: "開啟可隨機獲得稀有道具",
    price: 10,
    currency: "cash",
    quantity: 1,
    days: 0,
    marketable: true,
    sellBackLucci: 0,
  },
  {
    itemId: 4002,
    category: 20,
    name: "驚喜蛋黃金槌",
    resourceName: "Shop/S_DlgBasketEggAppearY",
    attr2: 1,
    role: "egg_hammer",
    desc: "用來敲開驚喜蛋獲得隨機獎勵",
    price: 10,
    currency: "cash",
    quantity: 1,
    days: 0,
    marketable: true,
    sellBackLucci: 0,
  },
  // ---- Category 9: hats / face masks (Lucci, 30 days) ----
  {
    itemId: 5001,
    category: 9,
    name: "海盜船長帽",
    resourceName: "Icon/CharDeco_I0000icon",
    desc: "帕特里特海盜船長同款造型帽",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 5003,
    category: 9,
    name: "紅魔鬼面具",
    resourceName: "Item/RedDevil",
    desc: "兇猛紅魔鬼造型面具",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 5004,
    category: 9,
    name: "綠魔鬼面具",
    resourceName: "Item/GreenDevil",
    desc: "神秘綠魔鬼造型面具",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 5005,
    category: 9,
    name: "超人面罩",
    resourceName: "Item/SuperMan",
    desc: "正義英雄的帥氣超人面罩",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  // ---- Category 13: decoration flag (hidden tab 6 per sub_60B8BE) ----
  {
    itemId: 5002,
    category: 13,
    name: "繁榮村莊旗幟",
    resourceName: "Item/ItemGoldFlag",
    desc: "插在角色背後的經典村莊裝飾旗",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  // ---- Category 17: rides (30 days) ----
  {
    itemId: 6001,
    category: 17,
    name: "烏龜座騎 (30日)",
    resourceName: "Item/Turtle0",
    desc: "可愛烏龜夥伴，提供額外防護",
    price: 10,
    currency: "cash",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 0,
  },
  {
    itemId: 6002,
    category: 17,
    name: "飛艇 (30日)",
    resourceName: "Item/Airship",
    desc: "翱翔天際的華麗飛艇座騎",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 6003,
    category: 17,
    name: "猛禽 (30日)",
    resourceName: "Item/Owl",
    desc: "威風凜凜的猛禽伴侶",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 6004,
    category: 17,
    name: "幼烏龜 (30日)",
    resourceName: "Item/Turtle1",
    desc: "剛出生不久的小烏龜寶寶",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 6007,
    category: 17,
    name: "火車 (30日)",
    resourceName: "Item/RailCar",
    desc: "在鐵軌上飛馳的復古小火車",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 6008,
    category: 17,
    name: "小雞 (30日)",
    resourceName: "Item/Chicken",
    desc: "毛茸茸超可愛的小雞夥伴",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 6009,
    category: 17,
    name: "賽車 (30日)",
    resourceName: "Item/Kart",
    desc: "引擎轟鳴的疾速賽車座騎",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 6010,
    category: 17,
    name: "戰車 (30日)",
    resourceName: "Item/Tank",
    desc: "重裝甲鋼鐵戰車",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  // ---- Category 34: nametags (30 days) ----
  {
    itemId: 7001,
    category: 34,
    name: "彩虹名牌背景",
    resourceName: "Icon/Slot000",
    desc: "讓等待室角色名牌綻放彩虹光芒",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  {
    itemId: 7002,
    category: 34,
    name: "熊貓名牌背景",
    resourceName: "Item/ItemPandaEvent",
    desc: "俏皮熊貓主題的角色名牌背景",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 30,
    marketable: true,
    sellBackLucci: 50,
  },
  // ---- Category 37: rename card (Cash) ----
  {
    itemId: 3003,
    category: 37,
    name: "更名卡",
    resourceName: "Icon/Slot000",
    role: "rename_card",
    desc: "每一張更名卡只能更改暱稱一次",
    price: 10,
    currency: "cash",
    quantity: 1,
    days: 0,
    marketable: false,
    sellBackLucci: 0,
  },
  // ---- Category 11: package bundles ----
  {
    itemId: 8001,
    category: 11, // sub_4A5658 package category -> sub_60B8BE mainTab 2, sub_60B9BE subTab 1 (< 5)
    name: "新手實用禮包",
    resourceName: "Icon/Set_defaulticon",
    desc: "內含針與盾牌各一組的超值 Lucci 禮包",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 0,
    marketable: false,
    sellBackLucci: 0,
  },
  {
    itemId: 8002,
    category: 11,
    name: "爆發力禮包",
    resourceName: "Icon/Set_defaulticon",
    desc: "內含針、飛鏢與陷阱各一組的攻擊禮包",
    price: 100,
    currency: "lucci",
    quantity: 1,
    days: 0,
    marketable: false,
    sellBackLucci: 0,
  },
];

export interface ShopPackageEntry {
  packageItemId: number;
  childItemId: number;
  repeatCount: number;
  flags?: number;
}

/** Package contents mapped in S->C 66 packagemap.ini (sub_61852D -> sub_60B846) and expanded on C->S 273 buy. */
export const DEFAULT_SHOP_PACKAGES: ShopPackageEntry[] = [
  { packageItemId: 8001, childItemId: 1001, repeatCount: 1, flags: 0 },
  { packageItemId: 8001, childItemId: 1002, repeatCount: 1, flags: 0 },
  { packageItemId: 8002, childItemId: 1001, repeatCount: 1, flags: 0 },
  { packageItemId: 8002, childItemId: 1003, repeatCount: 1, flags: 0 },
  { packageItemId: 8002, childItemId: 1006, repeatCount: 1, flags: 0 },
];

export const SHOP_ITEM_MAP = new Map<number, ShopItemDef>(DEFAULT_SHOP_ITEMS.map((i) => [i.itemId, i]));
export function getShopItemIdsByRole(role: ShopItemRole): number[] {
  return DEFAULT_SHOP_ITEMS.filter((i) => i.role === role).map((i) => i.itemId);
}
const SHOP_PACKAGE_MAP = new Map<number, ShopPackageEntry[]>();
for (const entry of DEFAULT_SHOP_PACKAGES) {
  const list = SHOP_PACKAGE_MAP.get(entry.packageItemId) ?? [];
  list.push(entry);
  SHOP_PACKAGE_MAP.set(entry.packageItemId, list);
}

export interface WeightedPoolEntry {
  itemId: number;
  weight: number;
}

export interface ResolvedWeightedPool {
  readonly entries: ReadonlyArray<{ readonly item: ShopItemDef; readonly weight: number }>;
  readonly totalWeight: number;
}

/** Per-entry max weight in `gachaPool` / `eggPool`. */
export const MAX_WEIGHTED_POOL_WEIGHT = 1_000_000;
/** Max total pool weight supported by `node:crypto.randomInt` (`2^48 - 1`). */
const MAX_WEIGHTED_POOL_TOTAL = 0xffff_ffff_ffff;
/** Max entries allowed in a single `gachaPool` / `eggPool` (also bounds S->C 259 preview size). */
export const MAX_WEIGHTED_POOL_ENTRIES = 256;

interface MergedCatalogs {
  shopItems: readonly ShopItemDef[];
  shopItemMap: ReadonlyMap<number, ShopItemDef>;
  maps: readonly MapDef[];
  mapDefMap: ReadonlyMap<number, MapDef>;
  packages: readonly ShopPackageEntry[];
  packageMap: ReadonlyMap<number, readonly ShopPackageEntry[]>;
  quests: readonly QuestDef[];
  questMap: ReadonlyMap<number, QuestDef>;
  gachaPool: ResolvedWeightedPool | null;
  eggPool: ResolvedWeightedPool | null;
}

/**
 * Validate and resolve an optional weighted prize pool (`gachaPool` / `eggPool`) against merged
 * catalog items. Returns `null` when omitted or empty (signals default `category <= 10` uniform fallback).
 * Rejects unknown item IDs, package wrappers, duplicate item IDs, and out-of-range weights.
 */
export function validateAndResolveWeightedPool(
  label: string,
  rawEntries: readonly WeightedPoolEntry[] | undefined,
  shopItemMap: ReadonlyMap<number, ShopItemDef>,
  packageMap: ReadonlyMap<number, readonly ShopPackageEntry[]>,
): ResolvedWeightedPool | null {
  if (!rawEntries || rawEntries.length === 0) return null;
  if (rawEntries.length > MAX_WEIGHTED_POOL_ENTRIES) {
    throw new Error(`${label}: exceeds max entries (${MAX_WEIGHTED_POOL_ENTRIES})`);
  }
  const seen = new Set<number>();
  const resolved: Array<{ readonly item: ShopItemDef; readonly weight: number }> = [];
  let totalWeight = 0;
  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i]!;
    if (!Number.isInteger(entry.itemId) || entry.itemId < 1 || entry.itemId > 0xffff_ffff) {
      throw new Error(`${label}[${i}].itemId must be an integer in 1..4294967295`);
    }
    if (!Number.isInteger(entry.weight) || entry.weight < 1 || entry.weight > MAX_WEIGHTED_POOL_WEIGHT) {
      throw new Error(`${label}[${i}].weight must be an integer in 1..${MAX_WEIGHTED_POOL_WEIGHT}`);
    }
    if (seen.has(entry.itemId)) {
      throw new Error(`${label}: duplicate itemId ${entry.itemId}`);
    }
    const item = shopItemMap.get(entry.itemId);
    if (!item) {
      throw new Error(`${label}: unknown itemId ${entry.itemId}`);
    }
    if (packageMap.has(entry.itemId)) {
      throw new Error(`${label}: package wrapper itemId ${entry.itemId} cannot be placed directly in prize pool`);
    }
    seen.add(entry.itemId);
    totalWeight += entry.weight;
    if (totalWeight > MAX_WEIGHTED_POOL_TOTAL) {
      throw new Error(`${label}: total weight exceeds ${MAX_WEIGHTED_POOL_TOTAL}`);
    }
    resolved.push({ item, weight: entry.weight });
  }
  return { entries: resolved, totalWeight };
}

/**
 * Draw one `ShopItemDef` from an optional weighted pool using CSPRNG `randomInt` (or injected `rollFn` for tests).
 * Falls back to uniform selection across non-package `category <= 10` items when `pool` is `null`.
 */
export function pickWeightedShopItem(
  pool: ResolvedWeightedPool | null,
  fallbackShopItems: readonly ShopItemDef[],
  rollFn: (maxExclusive: number) => number = (max) => randomInt(max),
  excludePackageMap?: ReadonlyMap<number, readonly ShopPackageEntry[]>,
): ShopItemDef {
  if (pool && pool.entries.length > 0 && pool.totalWeight > 0) {
    const raw = rollFn(pool.totalWeight);
    let target = Number.isFinite(raw) ? Math.max(0, Math.min(pool.totalWeight - 1, Math.trunc(raw))) : 0;
    for (const entry of pool.entries) {
      if (target < entry.weight) return entry.item;
      target -= entry.weight;
    }
    return pool.entries[pool.entries.length - 1]!.item;
  }
  const notPkg = (it: ShopItemDef): boolean => !excludePackageMap || !excludePackageMap.has(it.itemId);
  const uniform = fallbackShopItems.filter((it) => it.category <= 10 && notPkg(it));
  const candidates = uniform.length > 0 ? uniform : fallbackShopItems.filter(notPkg);
  if (candidates.length > 0) {
    const raw = rollFn(candidates.length);
    const idx = Number.isFinite(raw) ? Math.max(0, Math.min(candidates.length - 1, Math.trunc(raw))) : 0;
    return candidates[idx]!;
  }
  // Unreachable with any merged catalog (DEFAULT_SHOP_ITEMS always contains non-package items),
  // but never award a package wrapper as a prize if a future override emptied the usable pool.
  return fallbackShopItems.find(notPkg) ?? fallbackShopItems[0]!;
}

/**
 * Merge built-in catalogs with optional per-instance overrides (`BNB_CONFIG_FILE` / `ServerConfig`)
 * without mutating module-level globals. Validates package parent/child references & weighted pools loudly.
 */
export function mergeServerCatalogs(overrides: {
  extraShopItems?: readonly ShopItemDef[];
  extraMaps?: readonly MapDef[];
  extraPackages?: readonly ShopPackageEntry[];
  extraQuests?: readonly QuestDef[];
  gachaPool?: readonly WeightedPoolEntry[];
  eggPool?: readonly WeightedPoolEntry[];
}): MergedCatalogs {
  const shopItemMap = new Map<number, ShopItemDef>(DEFAULT_SHOP_ITEMS.map((i) => [i.itemId, i]));
  for (const extra of overrides.extraShopItems ?? []) {
    shopItemMap.set(extra.itemId, extra);
  }
  const shopItems = [...shopItemMap.values()];

  const mapDefMap = new Map<number, MapDef>(DEFAULT_MAPS.map((m) => [m.id, m]));
  for (const extra of overrides.extraMaps ?? []) {
    mapDefMap.set(extra.id, extra);
  }
  const maps = [...mapDefMap.values()];

  const packageMap = new Map<number, ShopPackageEntry[]>();
  for (const entry of DEFAULT_SHOP_PACKAGES) {
    const list = packageMap.get(entry.packageItemId) ?? [];
    list.push(entry);
    packageMap.set(entry.packageItemId, list);
  }
  const overriddenPkgIds = new Set<number>();
  for (const extra of overrides.extraPackages ?? []) {
    if (extra.packageItemId === extra.childItemId) {
      throw new Error(`extraPackages: package ${extra.packageItemId} cannot reference itself`);
    }
    if (!shopItemMap.has(extra.packageItemId)) {
      throw new Error(`extraPackages: unknown packageItemId ${extra.packageItemId}`);
    }
    if (!shopItemMap.has(extra.childItemId)) {
      throw new Error(`extraPackages: unknown childItemId ${extra.childItemId}`);
    }
    if (!Number.isInteger(extra.repeatCount) || extra.repeatCount < 1 || extra.repeatCount > 99) {
      throw new Error(
        `extraPackages: repeatCount for ${extra.packageItemId} -> ${extra.childItemId} must be an integer in 1..99`,
      );
    }
    let bucket = overriddenPkgIds.has(extra.packageItemId) ? packageMap.get(extra.packageItemId) : undefined;
    if (!bucket) {
      bucket = [];
      packageMap.set(extra.packageItemId, bucket);
      overriddenPkgIds.add(extra.packageItemId);
    }
    bucket.push(extra);
  }
  // Reject indirect/multi-hop package cycles (e.g. A -> B -> A) so package graphs stay acyclic DAGs.
  const visitState = new Map<number, 1 | 2>();
  const dfsCycle = (pkgId: number): void => {
    visitState.set(pkgId, 1);
    for (const entry of packageMap.get(pkgId) ?? []) {
      const childId = entry.childItemId;
      const st = visitState.get(childId);
      if (st === 1) {
        throw new Error(`extraPackages: package cycle detected involving ${pkgId} -> ${childId}`);
      }
      if (st !== 2 && packageMap.has(childId)) {
        dfsCycle(childId);
      }
    }
    visitState.set(pkgId, 2);
  };
  for (const pkgId of packageMap.keys()) {
    if (!visitState.has(pkgId)) dfsCycle(pkgId);
  }
  // Also fail fast on excessively deep or exponentially fan-out package DAGs before serving traffic.
  for (const pkgId of packageMap.keys()) {
    expandPackageItems(packageMap, shopItemMap, pkgId);
  }
  const packages: ShopPackageEntry[] = [];
  for (const list of packageMap.values()) {
    packages.push(...list);
  }

  const questMap = new Map<number, QuestDef>(DEFAULT_QUESTS.map((q) => [q.questId, q]));
  for (const extra of overrides.extraQuests ?? []) {
    questMap.set(extra.questId, extra);
  }
  // Validate quest prerequisite references & reject self-loops / multi-hop cycles loudly at load time.
  for (const q of questMap.values()) {
    if (q.prereqQuestId === undefined) continue;
    if (!questMap.has(q.prereqQuestId)) {
      throw new RangeError(
        `extraQuests questId=${q.questId} references unknown prereqQuestId=${q.prereqQuestId}`,
      );
    }
    const visited = new Set<number>([q.questId]);
    let cur: number | undefined = q.prereqQuestId;
    while (cur !== undefined) {
      if (visited.has(cur)) {
        throw new RangeError(
          `extraQuests prerequisite cycle detected involving questId=${q.questId} -> ${cur}`,
        );
      }
      visited.add(cur);
      cur = questMap.get(cur)?.prereqQuestId;
    }
  }
  const quests = [...questMap.values()];

  const gachaPool = validateAndResolveWeightedPool("gachaPool", overrides.gachaPool, shopItemMap, packageMap);
  const eggPool = validateAndResolveWeightedPool("eggPool", overrides.eggPool, shopItemMap, packageMap);

  return { shopItems, shopItemMap, maps, mapDefMap, packages, packageMap, quests, questMap, gachaPool, eggPool };
}

/** Max recursive nesting depth for multi-hop package DAG expansion (`A -> B -> C ...`). */
export const MAX_PACKAGE_EXPAND_DEPTH = 16;
/** Max total leaf inventory rows emitted when expanding a single package purchase or gift claim. */
export const MAX_PACKAGE_EXPAND_ITEMS = 128;

interface ExpandedPackageItem {
  itemId: number;
  quantity: number;
  days: number;
}

/**
 * Recursively expand a package DAG into concrete leaf inventory items (skipping intermediate
 * bundle wrapper IDs). Returns `null` when `packageItemId` is not a package. Throws on cycles
 * or when expansion exceeds `maxDepth` / `maxItems` (guards against exponential DAG fan-out).
 */
export function expandPackageItems(
  packageMap: ReadonlyMap<number, readonly ShopPackageEntry[]>,
  shopItemMap: ReadonlyMap<number, ShopItemDef>,
  packageItemId: number,
  opts?: { maxDepth?: number; maxItems?: number },
): ExpandedPackageItem[] | null {
  const root = packageMap.get(packageItemId);
  if (!root || root.length === 0) return null;
  const maxDepth =
    opts?.maxDepth !== undefined && Number.isFinite(opts.maxDepth)
      ? Math.max(1, Math.trunc(opts.maxDepth))
      : MAX_PACKAGE_EXPAND_DEPTH;
  const maxItems =
    opts?.maxItems !== undefined && Number.isFinite(opts.maxItems)
      ? Math.max(1, Math.trunc(opts.maxItems))
      : MAX_PACKAGE_EXPAND_ITEMS;
  const out: ExpandedPackageItem[] = [];
  const active = new Set<number>([packageItemId]);

  const walk = (entries: readonly ShopPackageEntry[], depth: number): void => {
    if (depth > maxDepth) {
      throw new Error(`extraPackages: package ${packageItemId} exceeded max nesting depth (${maxDepth})`);
    }
    for (const entry of entries) {
      const repeats = Number.isFinite(entry.repeatCount)
        ? Math.max(1, Math.min(maxItems + 1, Math.trunc(entry.repeatCount)))
        : 1;
      const nested = packageMap.get(entry.childItemId);
      if (nested && nested.length > 0) {
        if (active.has(entry.childItemId)) {
          throw new Error(
            `extraPackages: package cycle detected involving ${packageItemId} -> ${entry.childItemId}`,
          );
        }
        active.add(entry.childItemId);
        for (let i = 0; i < repeats; i++) {
          walk(nested, depth + 1);
        }
        active.delete(entry.childItemId);
      } else {
        if (out.length + repeats > maxItems) {
          throw new Error(`extraPackages: package ${packageItemId} exceeded max expanded items (${maxItems})`);
        }
        const child = shopItemMap.get(entry.childItemId);
        const quantity = Math.max(1, child?.quantity ?? 1);
        const days = child?.days ?? 0;
        for (let i = 0; i < repeats; i++) {
          out.push({ itemId: entry.childItemId, quantity, days });
        }
      }
    }
  };

  walk(root, 1);
  return out;
}

/** Default select-server tab slot for channels that don't set one (1 = 自由 / free-for-all). */
export const DEFAULT_CHANNEL_TAB_SLOT = 1;

/**
 * Build S->C 10 channel list SmartStream matching CA.exe sub_65CCC7.
 *
 * Wire semantics (verified against CA.exe sub_65CCC7 -> sub_65D2A1 -> sub_65D144 and the
 * CChannelInfo accessors):
 * - `u16 id` position: channel capacity; stored at CChannelInfo+36884 (sub_4C1229). The select-server
 *   cell uses it for the occupancy bars (`6 * occupancy / capacity + 1`) and the `occupancy >= capacity`
 *   disable rule; the entry gate sub_4C1457 fires TooManyUser when the S->C 12 occupancy exceeds it.
 *   The client never uses the internal channel id for selection (C->S 5 uses selection group + ordinal).
 * - `u16 community` position: stored at CChannelInfo+73748 (protected value, sub_4C1255). The entry gate
 *   sub_4C1457 allows entry only when this byte is 0 (anyone may enter) or equals the player's single
 *   community byte (sub_662573); otherwise it pops MustMatchCommunity. Normal channels MUST send 0.
 * - S->C 12 (sub_65D0EF) stores per-channel occupancy at CChannelInfo+24596 (init -1 = unset).
 *
 * Client-side rules this encoding must satisfy (see docs/packets/05, "頻道 SmartStream"):
 * - The select-server dialog only lists a channel in tab `t` when stored subIdx == t
 *   (sub_5D7483), stored selection group (after the sub_65D027 18->10 remap) is 10, and
 *   stored flag4 == 0.
 * - The cell only renders enterable when stored selection group == 18; anything else renders disabled.
 * - The parse rewrites (subIdx in [5,9] and group == 10) to (group 18, subIdx % 5); we never emit that combo.
 * - flag1/flag2 mirror min/maxLevel clamped to u8; the client uses them for the (battle-type) gray-out check.
 */
export function encodeChannelListStream(channels: ChannelDef[]): EncodedSmartStream {
  if (channels.length > MAX_CLIENT_CHANNELS) {
    throw new Error(`channels exceeds client limit of ${MAX_CLIENT_CHANNELS}`);
  }
  const s = new SmartStreamWriter(512);
  const count = channels.length;
  const squareCapacity = effectiveSquareCapacity(channels);
  s.u16(count);
  for (let i = 0; i < count; i++) {
    const ch = channels[i]!;
    const tabSlot = ch.tabSlot ?? DEFAULT_CHANNEL_TAB_SLOT;
    if (!Number.isInteger(tabSlot) || tabSlot < 0 || tabSlot > 4) {
      throw new Error(`channel "${ch.name}": tabSlot must be an integer in [0, 4] (got ${String(ch.tabSlot)})`);
    }
    const community = ch.community ?? 0;
    if (!Number.isInteger(community) || community < 0 || community > 0xffff) {
      throw new Error(`channel "${ch.name}": community must be an integer in [0, 65535] (got ${String(ch.community)})`);
    }
    s.str(ch.name);
    // CChannelInfo+36884 (sub_4C1229): channel capacity (occupancy bars / TooManyUser gate).
    s.u16(ch.isSquare ? squareCapacity : ch.maxUsers);
    // sub_65D2A1 -> sub_65D144 stores the first byte as the gameplay
    // channel type (sub_62132B) and the second as the selection group.
    s.u8(ch.channelType);
    s.u8(ch.serverGroup);
    // CChannelInfo+73748 (sub_4C1255): community restriction for the MustMatchCommunity entry gate.
    s.u16(community);
    s.u8(0); // subTypeA
    s.u8(tabSlot); // subIdx: select-server tab slot (sub_5D7483 == tab index)
    // flag1/flag2: u8 level range for the client-side gray-out check (sub_4C1305, battle channel types only)
    s.u8(Math.min(255, Math.max(0, ch.minLevel)));
    s.u8(Math.min(255, Math.max(0, ch.maxLevel)));
    s.u16(ch.minLevel);
    s.u16(ch.maxLevel);
    s.u8(0); // flag3
    s.u8(0); // flag4 (must be 0 for the channel to appear in any tab)
  }
  return s.finish(true);
}

/**
 * Build S->C 206 map table SmartStream matching CA.exe sub_50BBA1.
 *
 * 236-byte entry field map (offsets verified against the sub_50BBA1 parser locals &
 * sub_50A89F copy list): +0 u32 id, +4 u8 themeType, +8..+79 name (inline), +80..+151 desc (inline),
 * +152 u8 flagA, +153 u8 flagB, +156 fileName CString, +180 themeFile CString, +204 u8 reqLevel,
 * +205 u8 enabled, +208 u32 rgbColor, +212 u8 modeFlags, +213 u8 minPlayers, +214 u8 maxPlayers,
 * +216 u32 z34, +220 u8 b35, +224 u32 z36, +228 u8 derived(modeFlags/10==1), +232 theme resource handle.
 *
 * Two flags are REQUIRED to be non-zero or the client renders an empty select list:
 *   - +205 (`enabled`): `sub_50983F` — the normal-lobby visibility gate in `sub_50A11E`
 *     rejects the entry when it is 0, regardless of the theme group state.
 *   - +152 (`flagA`): `sub_509870` — when in {1,5,6,7}, bypasses the `MapGroupVisible`
 *     registry gate in `sub_50AF68` (fresh installs have every group hidden, so without this
 *     bypass no map is ever listed). `1` is safe: it does not trip the `sub_5099B6` /
 *     `sub_5096C1` premium- or special-map checks, and the pre-start validation path
 *     (CA.exe CPrepareStage, `!sub_509870` branch) skips the maxPlayers comparison for it.
 * +153/+204 stay 0 (flagB != 120 and reqLevel == 0 keep the entry selectable);
 * modeFlags/minPlayers/maxPlayers and the trailing zeros follow DEFAULT_MAPS.
 */
export function encodeMapListStream(maps: MapDef[] = DEFAULT_MAPS): EncodedSmartStream {
  const s = new SmartStreamWriter(1024);
  const count = Math.min(0xffff, maps.length);
  s.u16(count);
  for (let i = 0; i < count; i++) {
    const m = maps[i]!;
    s.u32(m.id);
    s.u8(m.themeType);
    s.str(m.name);
    s.str(m.desc);
    s.u8(1); // +152 flagA (must be in {1,5,6,7} for the client to list regular maps)
    s.u8(0); // +153 flagB (!= 120 keeps sub_509F1A happy)
    s.str(m.fileName);
    s.str(m.themeFile);
    s.u8(0); // +204 reqLevel (0 = no requirement)
    s.u8(1); // +205 enabled (must be non-zero for the normal-lobby visibility gate)
    s.u32(m.rgbColor);
    s.u8(m.modeFlags);
    s.u8(m.minPlayers);
    s.u8(m.maxPlayers);
    s.u32(0);
    s.u8(0);
    s.u32(0);
  }
  return s.finish(true);
}

/** Build S->C 64 shop item catalog SmartStream matching CA.exe sub_61D6AF + sub_61C007. */
export function encodeItemCatalogStream(items: ShopItemDef[] = DEFAULT_SHOP_ITEMS): EncodedSmartStream {
  const s = new SmartStreamWriter(1024);
  const count = Math.min(0xffff, items.length);
  s.u16(count);
  for (let i = 0; i < count; i++) {
    const it = items[i]!;
    s.u32(it.itemId); // +8: itemId
    s.u8(it.category); // +20: itemType/category
    s.str(it.resourceName ?? it.name); // +32: ASCII resource/asset key (sub_61BBA0 / sub_61BEE2)
    // +56 (attr1): sub_60B9BE L463091 (cat 34: 0|1) & sub_60278F L454059 (cat 39: 0=guildMark CS 377, 2=guildLimit CS 383)
    s.u32(it.attr1 ?? 0);
    // +68 (attr2): sub_60B9BE L463055 checks 1|4|6|7 for cat 10 (subTab 0..3) and L463012 checks 0..1 for cat 20 (subTab 1)
    s.u32(it.attr2 ?? (it.category === 10 ? 1 : 0));
    s.u32(Number.isFinite(it.quantity) ? Math.max(1, Math.min(0xffff_ffff, Math.trunc(it.quantity))) : 1); // +80: attr3
    s.str(it.name); // +92: display name printed as "[%s]" in SC 205/284/289/290 & Market UI!
    s.u16(0); // +116: minLevel (L478574 compares > playerLevel — do NOT write it.days!)
    s.u8(it.currency === "cash" ? 1 : 0); // +140: currency / >=10 sets +128 flag
    // HasFlag(23) TW=True: +168 marketable flag (checked by sub_61CC01 == 1)
    s.u8(it.marketable ? 1 : 0);
  }
  return s.finish(true);
}

/** Build empty S->C 66 / 201 SmartStream (u16 count = 0). */
export function encodeEmptyListStream(): EncodedSmartStream {
  const s = new SmartStreamWriter(16);
  s.u16(0);
  return s.finish(false);
}

/**
 * Write the exact 21 unconditional ShopItem fields matching CA.exe sub_60C05D
 * (ShopItem::Deserialize, L463217..463307), validated by sub_60C3AB -> sub_60B8BE + sub_60B9BE:
 *   - +152 u32: actual sale price (checked vs Cash/Lucci at L342691/L342696, price/2 resell at L468551)
 *   - +164 u32: list/original price (equal to +152 so L345413 omits fake blue "0" discount strike-through)
 *   - +176 u16: levelLimit (L466151/L466185; 0 = unlocked for all levels)
 *   - +188 u8 : levelCmpMode (0 = minLevel, 1 = maxLevel — NOT currency!)
 *   - +200 u16: dailyBuyLimit (L470940 ExceedTodayLimit; 0 = unlimited)
 *   - +212 u16: durationHours (L465996/L468549: 0 = permanent, >8760 = >1yr, else days * 24)
 *   - +236 u32: sortOrder (copied to +356; ascending comparator L465881; <=-1000 triggers hot/new tab)
 *   - +260 u8 : currencyTab (0 = Cash shelf[0], 1 = Lucci shelf[1]; sub_617DFD L474276 allocates size 2)
 */
function writeShopItemFields(s: SmartStreamWriter, it: ShopItemDef, sortOrder: number): void {
  const durationHours =
    Number.isFinite(it.days) && it.days > 0 ? Math.min(0xffff, Math.trunc(it.days * 24)) : 0;
  const safeQty = Number.isFinite(it.quantity) ? Math.max(1, Math.min(0xffff_ffff, Math.trunc(it.quantity))) : 1;
  s.u32(it.itemId); // +8: shopItemId
  s.u8(it.category); // +20: category (validated by sub_60B8BE + sub_60B9BE)
  s.str(it.name); // +32: display name
  s.u16(0); // +80
  s.u16(0); // +92
  s.u32(it.itemId); // +104: base itemId (looked up in CUserItemMan dword_8D1930)
  s.u32(safeQty); // +116: stack count (L466003)
  s.str(it.desc); // +128: description
  s.u32(it.price); // +152: sale price (Cash when +260==0, Lucci when +260==1)
  s.u32(it.price); // +164: original/list price (matches +152 -> normal color)
  s.u16(0); // +176: levelLimit (0 = none)
  s.u8(0); // +188: levelCmpMode (0 = minLevel; 1 = maxLevel)
  s.u16(0); // +200: dailyBuyLimit (0 = unlimited)
  s.u16(durationHours); // +212: durationHours (0 = permanent, days*24 = timed)
  s.u16(0); // +224
  s.u32(sortOrder); // +236 (copied to +356): ascending shelf sortOrder
  s.u8(0); // +248 (101 with price==0 = free event tab sub_57913F)
  s.u8(it.currency === "lucci" ? 1 : 0); // +260: shelf currency tab (0=Cash, 1=Lucci)
  s.u32(0); // +272: special flag (L466064)
  s.u16(0); // +284
  s.u32(0); // +296: shopFlags (0 = normal; &4/&8/&0x20 = hidden tab 6)
}

/** Build S->C 65 fxstock.ini shop shelf SmartStream matching CA.exe sub_6182B2 (u16 count + count * ShopItem). */
export function encodeShopStockStream(items: ShopItemDef[] = DEFAULT_SHOP_ITEMS): EncodedSmartStream {
  const s = new SmartStreamWriter(2048);
  const count = Math.min(0xffff, items.length);
  s.u16(count);
  for (let i = 0; i < count; i++) {
    writeShopItemFields(s, items[i]!, i);
  }
  return s.finish(true);
}

/**
 * Build S->C 66 packagemap.ini SmartStream matching CA.exe sub_61852D -> PackageMap::Deserialize (sub_60B846):
 *   u16 count, count * (u32 packageShopItemId, u32 childShopItemId, u32 repeatCount, u32 flags).
 * Non-empty payload also produces a non-zero Adler-32 streamHash (seed=0) so sub_6186BD hits on-disk cache.
 */
export function encodePackageMapStream(entries: ShopPackageEntry[] = DEFAULT_SHOP_PACKAGES): EncodedSmartStream {
  const s = new SmartStreamWriter(128);
  const count = Math.min(0xffff, entries.length);
  s.u16(count);
  for (let i = 0; i < count; i++) {
    const e = entries[i]!;
    s.u32(e.packageItemId); // PackageMap +4 (multimap key)
    s.u32(e.childItemId); // PackageMap +8 (sub_60E931 child shop item lookup)
    s.u32(Number.isFinite(e.repeatCount) ? Math.max(1, Math.min(0xffff_ffff, Math.trunc(e.repeatCount))) : 1); // PackageMap +12 (repeat loop count in sub_60FDFE)
    s.u32(e.flags ?? 0); // PackageMap +16
  }
  return s.finish(true);
}

/**
 * Build S->C 201 stringtable.ini SmartStream matching CA.exe sub_6183F4 (L474557..474578):
 *   u16 count, count * (u32 stringId, str text).
 * Non-empty payload also produces a non-zero Adler-32 streamHash (seed=0) so sub_61875C hits on-disk cache.
 */
export function encodeShopStringTableStream(items: ShopItemDef[] = DEFAULT_SHOP_ITEMS): EncodedSmartStream {
  const s = new SmartStreamWriter(512);
  const count = Math.min(0xffff, items.length);
  s.u16(count);
  for (let i = 0; i < count; i++) {
    const it = items[i]!;
    s.u32(it.itemId);
    s.str(it.name);
  }
  return s.finish(true);
}

/**
 * Build single-ShopItem SmartStream matching CA.exe sub_60C05D (ShopItem::Deserialize),
 * consumed by S->C 255 (sub_58739C -> sub_610661 -> sub_60C3AB -> sub_60C05D) and S->C 257 (sub_646DB8 -> loc_6469F7, HasFlag(17)-gated).
 * Exact 21 unconditional fields (50 fixed bytes + 2 strings, TW v34).
 */
export function encodeSingleShopItemStream(it: ShopItemDef): EncodedSmartStream {
  const s = new SmartStreamWriter(160);
  writeShopItemFields(s, it, 0);
  return s.finish(false);
}

/**
 * Decode unmodified TW v34 `filterstr.ssd` SmartStream (`u16 count`, `count * (u8 flag, str phrase, u32 extra)`).
 * Returns unique non-empty patterns sorted longest-first so multi-char entries mask before 1-char substrings.
 */
export function decodeFilterStrings(encoded: Uint8Array): string[] {
  try {
    const { raw } = decodeSmartStream(encoded);
    const r = new SmartStreamReader(raw);
    if (r.remaining < 2) return [];
    const count = r.u16();
    const seen = new Set<string>();
    for (let i = 0; i < count && r.remaining >= 9; i++) {
      r.u8(); // flag
      const phrase = r.str().trim();
      if (r.remaining < 4) break;
      r.u32(); // extra
      if (phrase.length > 0) seen.add(phrase);
    }
    return [...seen].sort((a, b) => b.length - a.length);
  } catch {
    return [];
  }
}

/**
 * Precompile `filterstr.ssd` patterns into a single case-insensitive alternation `RegExp`
 * (deduplicated & sorted longest-first so compound phrases mask before shorter substrings).
 */
/** Maximum number of distinct filter phrases retained for matching (authentic filterstr.ssd is tiny). */
export const MAX_CHAT_FILTER_TERMS = 512;
/** Maximum aggregate raw character count retained for matching (bound regex construction/scan cost). */
const MAX_CHAT_FILTER_TOTAL_CHARS = 32 * 1024;

export function compileChatFilter(patterns: readonly string[]): RegExp | null {
  const unique = new Set<string>();
  for (const pat of patterns) {
    if (pat) unique.add(pat);
  }
  if (unique.size === 0) return null;
  const retained: string[] = [];
  let totalChars = 0;
  for (const pat of [...unique].sort((a, b) => b.length - a.length)) {
    if (retained.length >= MAX_CHAT_FILTER_TERMS) break;
    if (totalChars + pat.length > MAX_CHAT_FILTER_TOTAL_CHARS) break;
    retained.push(pat);
    totalChars += pat.length;
  }
  const escaped = retained.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(escaped.join("|"), "gi");
}

/** Mask matches using a precompiled `compileChatFilter` regex (no per-call RegExp allocation). */
export function applyCompiledChatFilter(text: string, regex: RegExp | null): string {
  if (!text || !regex) return text;
  regex.lastIndex = 0;
  return text.replace(regex, (m) => "*".repeat(m.length));
}

/** Test whether `text` contains any phrase matched by a precompiled `compileChatFilter` regex. */
export function containsChatFilterMatch(text: string, regex: RegExp | null): boolean {
  if (!text || !regex) return false;
  regex.lastIndex = 0;
  const hit = regex.test(text);
  regex.lastIndex = 0;
  return hit;
}

/** Build the set of `itemId`s eligible for permanent consumable stacking (`category === 1` when enabled). */
export function buildStackableItemIds(
  shopItems: ReadonlyArray<Pick<ShopItemDef, "itemId" | "category">>,
  stackConsumables: boolean,
): Set<number> {
  const out = new Set<number>();
  if (!stackConsumables) return out;
  for (const it of shopItems) {
    if (it.category === 1) out.add(it.itemId);
  }
  return out;
}
