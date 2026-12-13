/**
 * Phase 4: Shop, inventory, equipment, macros, gifts, coupons, gachapon, basket, rename, and MyPage handlers.
 *
 * Every emitted S->C opcode & layout audited directly against CA.exe.c (TW v34):
 *   S->C  64  (sub_61D6AF): direct SmartStream (no preceding u32 version)
 *   S->C 196  (sub_619550): u8 playerCnt, playerCnt * (u32 itemCnt, InventoryItem[])
 *   S->C 197  Save equipment ack (TW v34: opcode 197 has NO client handler — unused slot; retained only as a
 *             legacy compat ack for private tests; real save completion is S->C 100, see handleSaveEquipment)
 *   S->C 198  (sub_61B9DB): u8 playerCnt, playerCnt * 8 * (u32 itemId, str text)
 *   S->C 199  (sub_586535, TW IsNation(4)=False): u32 cashBalance, u8 okFlag (1=done; 0 retries!)
 *   S->C 200  (sub_587D68 / 59998F / 642AAA -> sub_612C03): direct BuyResult (u8 status, [0/2/21: raw(8) oleDate])
 *             NOTE: all 3 handlers rewind cursor a2[7]=0 to re-read opcode u16(200) — NO leading playerIdx/itemId!
 *   S->C 203  (sub_595DA6): u8 status (2=ok + u32 itemUid + u32 itemId; 0=ErrorWhileDeletingItems; 1=SSN; 3=pass)
 *   S->C 204  (sub_4DB643 -> sub_619D29 L476242..477408): u8 localPlayerCnt (1|2 — >2 overflows bool[2] at v177+33364!),
 *             localPlayerCnt * (u8 giftCnt, giftCnt * (u32 giftId, u8 type=200, u32 itemId, u32 days, u8, u8, u16 qty, str sender, str msg))
 *   S->C 205  (sub_58A45C): u8 status (1=ok!), [1: u32 cnt, raw(8) nowOleDate, cnt*(u32 itemId, u32 qty, u32 days, u32 uid)]
 *   S->C 206  (sub_50BED9 -> sub_50BBA1): dynamic map list SmartStream (fxdynmapinfo.ssd; re-sent on empty C->S 285)
 *   S->C 212  (sub_59967C): u8 status (0=ok: str nick, u32 uid, u32 itemId, u32 deltaPayout; 1=fail; 2=closed)
 *   S->C 213  (sub_4DE4F2): u8 ok (1=ok, 0=fail), u8 playerIdx, [if ok!=0: str newName] (C->S 287)
 *   S->C 214  (sub_58991E): u32 rewardKind (0=none, 1=item(3*u32), 2=lucci(u32 won, u32 0)) (C->S 288)
 *   S->C 221  (sub_58D3EB): SlotAppearanceCompact, u32 a, u32 b (C->S 293 target wardrobe preview)
 *   S->C 222  (sub_58DBB5): str introText (C->S 292 / C->S 296 target MyInfo intro)
 *   S->C 224  (sub_598B49 -> sub_595CD2): u8 1, u32 fxstockHash, u32 strtblHash, u32 pkgHash, str chargeUrl, u32 0 (C->S 298 / 305)
 *   S->C 238  (sub_58599C -> sub_612C03): str targetName, u32 itemId, raw(8) oleDate, BuyResult (u8 0 + raw(8) oleDate)
 *   S->C 240  (sub_4C5168): u8 cnt (<=3), cnt * UserSummary (C->S 299 top-3 lobby podium)
 *   S->C 255  (sub_58739C): u8 ok (0=ErrorBuying; 1=ok: u32 ticketItemId, str msg, ShopItem SmartStream, 4*(u32 id, u32 qty))
 *   S->C 256  (sub_4C51BC): self UserSummary cards + clears CUserMap[2572]=0 (C->S 314)
 *   S->C 257  (loc_6469F7, undecompiled PE): u8 ok (0=ErrorBuying; 1=ok: u32 consumedItemId, str msg, ShopItem SmartStream,
 *             u32 totalCnt, max(0, totalCnt-1)*(u32 itemId, u32 qty)) (C->S 315 CBasketDlg break egg)
 *   S->C 258  (sub_646C3A): u32 cnt, cnt * (u32 itemId, u32 a, u32 b, str label) (C->S 317/318 basket)
 *   S->C 259  (sub_64436D): u32 cnt, cnt * (u32 itemId, u32 qty) (C->S 316 CBasketDlg egg pool query on open)
 *   S->C 267  (sub_4DBF1D -> sub_6062CD): u8 playerCnt, playerCnt * (u32 n, n * (u32, u32, u32)) (NOT emitted on C->S 275 ack)
 *   S->C 353  (sub_596A60): u8 err (0=ok: u32 itemUid, u8 playerIdx) (C->S 377 guild mark item)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import { TW_TZ_OFFSET_MS, writeSlotAppearanceCompact } from "../codec/structs.ts";
import {
  encodeSingleShopItemStream,
  expandPackageItems,
  isValidEquipSlotForCategory,
  pickWeightedShopItem,
} from "../data/catalogs.ts";
import {
  type GiftRow,
  type InventoryRow,
  MAX_U32,
  MAX_UNCLAIMED_GIFTS_PER_CHAR,
  isInventoryEquipped,
  isInventoryExpired,
} from "../db/database.ts";
import type { AuthenticatedPlayer, ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";
import { pushShopCash, pushShopLucci } from "./balancePush.ts";
import { sanitizeTwV34CharId } from "../codec/clientLimits.ts";
import {
  sendFullInventory,
  sendFullMacros,
  sendLobbySelfInfo,
  syncSiblingInventory,
  syncSiblingMacros,
} from "./inventorySync.ts";
import { codePointLength, containsControlChars, MAX_CHAT_TEXT_LEN, MAX_TARGET_NAME_LEN, TW34_NAME_MAX, stripControlChars } from "../util/text.ts";
import { hasUnencodableCp950 } from "../codec/cp950.ts";
import { pushSquareAvatarRefresh } from "./squareRefresh.ts";

/** True when a catalog item is a custom user-title ticket (`category === 36` or `role === "title_ticket"`). */
export function isTitleTicketDef(def: { category: number; role?: string } | undefined): boolean {
  return def !== undefined && (def.category === 36 || def.role === "title_ticket");
}

/**
 * Push live `S->C 196` full inventory snapshots to all online sessions containing `charId`
 * (optionally excluding `excludeSession` when the caller already sent `S->C 196` to it).
 */
export function syncOnlineCharacterInventory(
  world: WorldState,
  charId: number,
  excludeSession?: ClientSession,
): void {
  if (!Number.isInteger(charId) || charId <= 0) return;
  for (const s of world.sessions) {
    if (excludeSession && s === excludeSession) continue;
    if (!s.isAuthenticated) continue;
    if (s.players.some((pl) => pl.character.id === charId)) {
      sendFullInventory(world, s);
    }
  }
}

/**
 * Synchronize `characters.custom_title` and `characters.title_style` from the character's
 * unexpired title-ticket inventory (`category === 36` or `role === "title_ticket"`).
 *
 * Precedence:
 *   1. Equipped unexpired title ticket (`equip_slot < 0xFF`) with non-empty `custom_text`
 *      (lowest `equip_slot`, then newest `uid`).
 *   2. Explicit `opts.preferTitle` (used when buying `3001` with title text or editing an unequipped
 *      title ticket while no other title ticket is equipped).
 *   3. Otherwise cleared to `""` / `0` (e.g. on unequip, delete, resell, market listing, or expiry).
 *
 * Call ONLY when a title ticket is touched (or expired when `opts.onlyIfClearedByExpiry` checks
 * whether the player still holds any title ticket matching their current title) so manually granted
 * admin titles on characters without title tickets stay untouched during unrelated equipment changes.
 */
export function syncCharacterCustomTitle(
  world: WorldState,
  charId: number,
  now = Date.now(),
  opts?: { preferTitle?: string; preferStyle?: number; onlyIfNoMatchingTicket?: boolean },
): boolean {
  const ch = world.db.getCharacterById(charId);
  if (!ch) return false;
  const inv = world.db.getInventory(charId);
  let bestEquipped: { row: InventoryRow; style: number } | null = null;
  let hasMatchingUnexpired = false;
  for (const row of inv) {
    if (isInventoryExpired(row, now)) continue;
    const def = world.shopItemMap.get(row.item_id);
    if (!isTitleTicketDef(def)) continue;
    const txt = row.custom_text.trim();
    if (txt.length > 0 && txt === ch.custom_title.trim()) {
      hasMatchingUnexpired = true;
    }
    if (isInventoryEquipped(row) && txt.length > 0) {
      const style = Math.max(1, (def?.attr1 ?? 0) & 0xff);
      if (
        !bestEquipped ||
        row.equip_slot < bestEquipped.row.equip_slot ||
        (row.equip_slot === bestEquipped.row.equip_slot && row.uid > bestEquipped.row.uid)
      ) {
        bestEquipped = { row, style };
      }
    }
  }
  let nextTitle = "";
  let nextStyle = 0;
  if (bestEquipped) {
    nextTitle = bestEquipped.row.custom_text.trim().slice(0, MAX_TARGET_NAME_LEN);
    nextStyle = bestEquipped.style;
  } else if (opts?.preferTitle && opts.preferTitle.trim().length > 0) {
    nextTitle = opts.preferTitle.trim().slice(0, MAX_TARGET_NAME_LEN);
    nextStyle = Math.max(1, (opts.preferStyle ?? 1) & 0xff);
  } else if (opts?.onlyIfNoMatchingTicket) {
    if (ch.custom_title.length === 0 || hasMatchingUnexpired) return false;
  }
  if (ch.custom_title === nextTitle && ch.title_style === nextStyle) return false;
  world.db.updateCharacterProfile(charId, { customTitle: nextTitle, titleStyle: nextStyle });
  world.syncCharacterCache(charId);
  pushSquareAvatarRefresh(world, charId, now);
  return true;
}

/** Push live S->C 199 / S->C 281 balance update to any open Shop socket when a transaction executes off-service. */
function syncCrossServiceShopBalance(
  world: WorldState,
  session: ClientSession,
  accountId: number,
  charId: number,
  currency: "cash" | "lucci",
): void {
  if (session.service === "shop") return;
  if (currency === "cash") {
    const freshAcc = world.db.getAccountById(accountId);
    if (freshAcc) pushShopCash(world, accountId, freshAcc.cash_balance, session);
  } else {
    const freshCh = world.db.getCharacterById(charId);
    if (freshCh) pushShopLucci(world, charId, freshCh.lucci, session);
  }
}

/**
 * Collision-safe 1P/2P lookup for CA.exe (itemId, slotIdxOrUid) packets (C->S 274 delete & C->S 286 resell).
 * Real CA.exe passes `first = item_id` and `second = 0-based UI slotIdx` (NOT DB uid!).
 * Checking exact paired `(item_id, uid)` across all local `session.players` first allows 2P item actions
 * via globally unique `inventory.uid` without ever colliding with a UI slot index or touching 2P on an
 * ambiguous catalog `item_id` lookup (which remains strictly scoped to `session.primary`).
 */
function resolveSessionItemPair(
  world: WorldState,
  session: ClientSession,
  first: number,
  second: number,
  now = Date.now(),
  preferUnequipped = false,
): { player: AuthenticatedPlayer; item: InventoryRow } | null {
  const primary = session.primary;
  if (!primary) return null;
  // 1) Primary exact paired (itemId, uid) or (uid, uid)
  if (second > 0) {
    const bySecond = world.db.getInventoryItem(primary.character.id, second);
    if (bySecond && (bySecond.item_id === first || first === second)) {
      return { player: primary, item: bySecond };
    }
  }
  // 2) Primary item_id lookup BEFORE checking 2P uids so CA.exe UI slotIdx `second`
  //    (e.g. `(1001, 1)`) never accidentally hits 2P's starter row (`uid=1, item_id=1001`).
  if (first > 0) {
    if (preferUnequipped) {
      const unequipped = world.db.getUnequippedInventoryByItemId(primary.character.id, first, now);
      if (unequipped) return { player: primary, item: unequipped };
    }
    const byItemId = world.db.getInventoryByItemId(primary.character.id, first, now);
    if (byItemId) return { player: primary, item: byItemId };
  }
  // 3) 2P exact paired (itemId, uid) or (uid, uid) when primary does not own `first`
  if (second > 0) {
    for (let i = 1; i < session.players.length; i++) {
      const pl = session.players[i]!;
      const bySecond = world.db.getInventoryItem(pl.character.id, second);
      if (bySecond && (bySecond.item_id === first || first === second)) {
        return { player: pl, item: bySecond };
      }
    }
  }
  // 4) Legacy single-uid lookup across 1P/2P only when `first` is NOT a known catalog itemId
  //    (prevents uid=1001 from matching a request for missing catalog item 1001).
  if (first > 0 && !world.shopItemMap.has(first)) {
    for (const pl of session.players) {
      const byUid = world.db.getInventoryItem(pl.character.id, first);
      if (byUid) return { player: pl, item: byUid };
    }
  }
  return null;
}

/**
 * Resolve a single-ID inventory lookup across 1P (by `item_id` or `uid`) and 2P (strictly by non-catalog
 * globally unique `uid` so missing catalog `item_id` requests never cross from 1P onto 2P).
 */
function resolveSessionItemById(
  world: WorldState,
  session: ClientSession,
  rawId: number,
  now = Date.now(),
): { player: AuthenticatedPlayer; item: InventoryRow } | null {
  const primary = session.primary;
  if (!primary || rawId <= 0) return null;
  const pItem = world.db.resolveInventoryItem(primary.character.id, rawId, now);
  if (pItem) return { player: primary, item: pItem };
  if (!world.shopItemMap.has(rawId)) {
    for (let i = 1; i < session.players.length; i++) {
      const pl = session.players[i]!;
      const byUid = world.db.getInventoryItem(pl.character.id, rawId);
      if (byUid) return { player: pl, item: byUid };
    }
  }
  return null;
}

// QMark cooldown & daily cap are read dynamically from `world.config.rateLimits`.

/** C->S 272: Query cash balance -> S->C 199 (sub_586535, TW: u32 cash, u8 flag). */
export function handleQueryBalance(world: WorldState, session: ClientSession): void {
  const p = session.primary;
  if (!p) return;
  const acc = world.db.getAccountById(p.account.id);
  const ch = world.db.getCharacterById(p.character.id);
  if (!acc || !ch) return;
  p.account = acc;
  p.character = ch;

  // S->C 199 (sub_586535, TW IsNation(4)=False): u32 cashBalance, u8 okFlag (1=done; 0 triggers Sleep(5)+CS 272 retry!)
  const w = PacketWriter.withOpcode(199, 3);
  w.u32(acc.cash_balance);
  w.u8(1);
  session.send(w);
}

/** C->S 273: Purchase shop item -> S->C 200 (sub_587D68 -> sub_612C03, NOT 194!) + S->C 199. */
export function handleBuyShopItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 4) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const shopItemId = r.u32();
  const periodOrOpt = r.remaining >= 4 ? r.u32() : 0;

  const def = world.shopItemMap.get(shopItemId);
  if (!def) {
    sendBuyFail(session, 1);
    return;
  }

  let customTitle = "";
  let guildMark = 0;
  if (isTitleTicketDef(def) && r.remaining >= 2) {
    customTitle = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_TARGET_NAME_LEN));
  } else if (def.category === 38 && r.remaining >= 4) {
    r.u32();
  } else if (def.category === 39 && r.remaining >= 4) {
    guildMark = r.u32();
  }

  const acc = world.db.getAccountById(p.account.id);
  const ch = world.db.getCharacterById(p.character.id);
  if (!acc || !ch) {
    sendBuyFail(session, 1);
    return;
  }

  // Guild mark items (category 39) require being the master of a guild.
  if (def.category === 39 && (ch.guild_id <= 0 || ch.guild_grade !== 1)) {
    sendBuyFail(session, 1);
    return;
  }

  // Always enforce authoritative catalog duration (ignore untrusted client periodOrOpt).
  void periodOrOpt;
  const days = def.days;
  const now = Date.now();
  const expireMs = days > 0 ? now + days * 86400000 : 0;
  let expandedPkg: ReturnType<typeof expandPackageItems>;
  try {
    expandedPkg = expandPackageItems(world.packageMap, world.shopItemMap, def.itemId);
  } catch {
    sendBuyFail(session, 1);
    return;
  }
  let replyExpireMs = expireMs;

  const purchaseErr = world.db.db.transaction((): 0 | 1 | 5 => {
    const freshAcc = world.db.getAccountById(acc.id);
    const freshCh = world.db.getCharacterById(ch.id);
    if (!freshAcc || !freshCh) return 1;
    // Re-verify guild master requirement inside the transaction to prevent TOCTOU charges.
    if (def.category === 39 && (freshCh.guild_id <= 0 || freshCh.guild_grade !== 1)) return 1;
    const plannedGrants =
      expandedPkg && expandedPkg.length > 0
        ? expandedPkg.map((item) => ({
            itemId: item.itemId,
            quantity: item.quantity,
            expireMs: item.days > 0 ? now + item.days * 86_400_000 : 0,
            customText: "",
          }))
        : [
            {
              itemId: def.itemId,
              quantity: Math.max(1, def.quantity),
              expireMs,
              customText: customTitle,
            },
          ];
    const neededSlots = world.db.countNewInventorySlotsNeeded(freshCh.id, plannedGrants, world.stackableItemIds);
    if (world.db.countInventoryItems(freshCh.id) + neededSlots > world.config.economy.maxInventoryItems) return 1;
    if (def.currency === "cash") {
      if (freshAcc.cash_balance < def.price) return 5;
      world.db.adjustCash(freshAcc.id, -def.price);
    } else {
      if (freshCh.lucci < def.price) return 5;
      world.db.adjustLucci(freshCh.id, -def.price);
    }
    if (expandedPkg && expandedPkg.length > 0) {
      // Recursively expand package DAG atomically matching S->C 66 packagemap.ini (sub_60FDFE L467932)
      for (const g of plannedGrants) {
        world.db.addOrStackInventoryItem(
          freshCh.id,
          g.itemId,
          g.quantity,
          g.expireMs,
          "",
          0xff,
          world.isConsumableStackable(g.itemId),
        );
        if (g.expireMs > replyExpireMs) replyExpireMs = g.expireMs;
      }
    } else {
      const created = world.db.addOrStackInventoryItem(
        freshCh.id,
        def.itemId,
        Math.max(1, def.quantity),
        expireMs,
        customTitle,
        0xff,
        world.isConsumableStackable(def.itemId),
      );
      replyExpireMs = created.expire_ms;
    }
    if (def.category === 39 && freshCh.guild_id > 0 && freshCh.guild_grade === 1 && guildMark !== 0) {
      world.db.updateGuildMark(freshCh.guild_id, guildMark);
    }
    return 0;
  })();

  if (purchaseErr !== 0) {
    sendBuyFail(session, purchaseErr); // 1=ErrorBuying, 5=insufficient balance
    return;
  }

  if (isTitleTicketDef(def) && customTitle.length > 0) {
    syncCharacterCustomTitle(world, ch.id, now, {
      preferTitle: customTitle,
      preferStyle: Math.max(1, def.attr1 || 1),
    });
  }

  world.syncAccountCache(acc.id);
  world.syncCharacterCache(ch.id);

  // S->C 200 (sub_587D68 / 59998F / 642AAA -> sub_612C03): direct BuyResult!
  // All three client handlers rewind cursor (a2[7]=0; R_u16) to re-read opcode 200 — NO leading playerIdx/itemId.
  const w = PacketWriter.withOpcode(200, 3);
  w.u8(0); // sub_612C03 status == 0 -> success (new item)
  w.oleDate(replyExpireMs);
  session.send(w);

  sendFullInventory(world, session);
  syncSiblingInventory(world, ch.id, session);
  handleQueryBalance(world, session);
  syncCrossServiceShopBalance(world, session, acc.id, ch.id, def.currency);
}

function sendBuyFail(session: ClientSession, errCode: number): void {
  const w = PacketWriter.withOpcode(200, 3);
  w.u8(errCode);
  session.send(w);
}

/**
 * C->S 274 (sub_602373 L453891): Delete inventory item:
 *   - TW v34 (`HasFlag(21)==false`, 8B): `u32 itemId, u32 slotIdx` (NO confirmation `str`!)
 *   - Non-TW (`HasFlag(21)==true`, >=10B): `u32 itemId, str confirmStr, u32 slotIdx`
 *   - Short (4B): `u32 uidOrItemId`
 * -> S->C 203 (sub_595DA6):
 *   status == 2 + u32 itemId (passed to sub_606E15 matching *(entry+0)) + u32 uid (unused) = SUCCESS
 *   status == 0 = ErrorWhileDeletingItems (1 = invalid SSN, 3 = invalid password)
 */
export function handleDeleteItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 4) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const firstId = r.u32();
  let secondId = 0;
  if (r.remaining === 4) {
    // Real TW v34 CA.exe (HasFlag(21)==false): 8-byte packet (u32 itemId, u32 slotIdx) — never call r.str()!
    secondId = r.u32();
  } else if (r.remaining >= 6) {
    // HasFlag(21) confirmation string form: u32 id, str confirmStr, u32 secondId
    r.str();
    if (r.remaining >= 4) secondId = r.u32();
  }

  const now = Date.now();
  const resolved = resolveSessionItemPair(world, session, firstId, secondId, now, true);
  const owner = resolved?.player ?? p;
  const existing = resolved?.item ?? null;

  const w = PacketWriter.withOpcode(203, 3);
  // Protect currently equipped unexpired items from accidental deletion; expired equipped items may still be discarded.
  if (
    existing &&
    (!isInventoryEquipped(existing) || isInventoryExpired(existing, now)) &&
    world.db.deleteInventoryItem(owner.character.id, existing.uid)
  ) {
    if (isTitleTicketDef(world.shopItemMap.get(existing.item_id))) {
      syncCharacterCustomTitle(world, owner.character.id, now);
    }
    w.u8(2); // 2 = delete OK (sub_595DA6 case 2 reads 2 x u32; first goes to sub_606E15)
    w.u32(existing.item_id); // sub_606E15 compares *(entry+0) === item_id!
    w.u32(existing.uid);
    session.send(w);
    syncSiblingInventory(world, owner.character.id, session);
    return;
  } else {
    w.u8(0); // 0 = ErrorWhileDeletingItems
  }
  session.send(w);
}

/** Claim one pending, unexpired gift into inventory (recursively expanding per-instance package DAGs). */
function claimPendingGift(world: WorldState, charId: number, giftId: number): boolean {
  const itemId = world.db.getUnclaimedGiftItemId(charId, giftId);
  if (itemId === null) return false;
  const def = world.shopItemMap.get(itemId);
  let bundleItems: ReturnType<typeof expandPackageItems>;
  try {
    bundleItems = expandPackageItems(world.packageMap, world.shopItemMap, itemId);
  } catch {
    return false;
  }
  return (
    world.db.claimGift(charId, giftId, {
      isTimed: Boolean(def && def.days > 0),
      quantity: def?.quantity ?? 1,
      bundleItems: bundleItems ?? undefined,
      maxInventoryItems: world.config.economy.maxInventoryItems,
      stackableItemIds: world.stackableItemIds,
    }) !== null
  );
}

/**
 * C->S 275 (sub_619D29 L477382): Real CA.exe gift-receive popup (`PresentReceiveWarning` / `CRetNoticeDlg`)
 * decision batch: `u8 playerIdx, u16 count, count * (u32 giftId, u32 accepted [1=OK, 0=Cancel])`.
 * Claims accepted gifts (expanding package bundles) and rejects declined ones; pushes S->C 196 inventory
 * only if at least one gift was claimed.
 * NOTE: Never reply with S->C 267(u8 1, u32 val) — sub_4DBF1D -> sub_6062CD treats u8 as playerCnt
 * and u32 as a loop count reading n * 12 bytes (instant OOM / EOF crash)!
 */
export function handleShopItemCheck(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 3) return;
  const playerIdx = r.u8();
  const target = session.players[playerIdx];
  if (!target) return;
  const count = Math.min(255, r.u16(), Math.floor(r.remaining / 8));
  if (count > 0 && !world.allowWriteBurst(target.account.id)) return;
  let claimedAny = false;
  for (let i = 0; i < count && r.remaining >= 8; i++) {
    const giftId = r.u32();
    const accepted = r.u32();
    if (giftId === 0) continue;
    if (accepted !== 0) {
      if (claimPendingGift(world, target.character.id, giftId)) {
        claimedAny = true;
      }
    } else {
      world.db.rejectGift(target.character.id, giftId);
    }
  }
  if (claimedAny) {
    sendFullInventory(world, session);
    syncSiblingInventory(world, target.character.id, session);
  }
}

/**
 * C->S 277 (sub_6047F4): Save dirty equipment changes:
 *   `u8 saveMode (0..3), u8 playerIdx, u16 dirtyCnt, dirtyCnt * (u8 equipSlot, u32 itemId)`
 *   + if `saveMode === 1 || saveMode === 3`: `u8 localPlayerCnt, u8 isShop`.
 * NOTE: CA.exe uses `0xFF` (255) for unequipped (`L459386`) and writes `*(entry+0) = item_id`
 * (`L455796`). Never clear `WHERE equip_slot = 255` to `0` (would promote unequipped rows).
 */
export function handleSaveEquipment(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 2) return;
  const saveMode = r.u8();
  const playerIdx = r.u8();
  const p = session.players[playerIdx] ?? session.primary;
  if (!p) return;
  const replyIdx = session.players[playerIdx] ? playerIdx : 0;

  const dirtyCnt = r.remaining >= 2 ? Math.min(64, r.u16()) : 0;
  const changes: Array<{ rawSlot: number; idOrItemId: number }> = [];
  for (let i = 0; i < dirtyCnt && r.remaining >= 5; i++) {
    changes.push({ rawSlot: r.u8(), idOrItemId: r.u32() });
  }
  let equipChanged = false;
  let titleTicketTouched = false;
  if (changes.length > 0) {
    if (!world.allowWriteBurst(p.account.id)) return;
    const now = Date.now();
    const prevInv = world.db.getInventory(p.character.id);
    const titleSlotsBefore = new Set<number>();
    for (const row of prevInv) {
      if (isInventoryEquipped(row) && isTitleTicketDef(world.shopItemMap.get(row.item_id))) {
        titleSlotsBefore.add(row.equip_slot);
      }
    }
    world.db.db.transaction(() => {
      for (const { rawSlot, idOrItemId } of changes) {
        const isUnequip = rawSlot === 0xff;
        if (!isUnequip && rawSlot > 23) continue; // CA.exe valid equip tab slots: 0..23 (sub_6082BE)
        const item =
          idOrItemId !== 0
            ? isUnequip
              ? world.db.resolveEquippedInventoryItem(p.character.id, idOrItemId) ??
                world.db.resolveInventoryItem(p.character.id, idOrItemId, now)
              : world.db.resolveInventoryItem(p.character.id, idOrItemId, now)
            : null;
        const itemIsTitle = item ? isTitleTicketDef(world.shopItemMap.get(item.item_id)) : false;
        if (isUnequip) {
          if (item && item.equip_slot !== 0xff) {
            world.db.updateInventoryEquip(p.character.id, item.uid, 0xff);
            equipChanged = true;
            if (itemIsTitle) titleTicketTouched = true;
          }
        } else {
          if (idOrItemId !== 0 && (!item || isInventoryExpired(item, now))) continue; // disallow equipping unowned or expired items (preserve existing slot)
          if (item) {
            const def = world.shopItemMap.get(item.item_id);
            if (def && !isValidEquipSlotForCategory(def.category, rawSlot)) continue; // block non-equippable packages/tickets/cards
          }
          if (world.db.clearInventoryEquipSlot(p.character.id, rawSlot, item?.uid ?? -1)) {
            equipChanged = true;
            if (titleSlotsBefore.has(rawSlot)) titleTicketTouched = true;
          }
          if (item && item.equip_slot !== rawSlot) {
            world.db.updateInventoryEquip(p.character.id, item.uid, rawSlot);
            equipChanged = true;
            if (itemIsTitle) titleTicketTouched = true;
          }
        }
      }
    })();
    if (titleTicketTouched) {
      syncCharacterCustomTitle(world, p.character.id, now);
    }
  }
  let isShopExit = false;
  if ((saveMode === 1 || saveMode === 3) && r.remaining >= 2) {
    r.u8(); // localPlayerCnt
    const isShop = r.u8(); // 1=CShopStageNew::sub_584313 shop exit, 0=MyPage close
    isShopExit = saveMode === 1 && isShop === 1;
  }

  // Legacy ack retained for test compatibility (CA.exe CStage ignores unused opcode 197).
  const w = PacketWriter.withOpcode(197, 3);
  w.u8(0); // ok
  w.u8(saveMode);
  w.u8(replyIdx);
  session.send(w);
  if (equipChanged) {
    syncSiblingInventory(world, p.character.id, session);
    pushSquareAvatarRefresh(world, p.character.id);
  }

  // Real CA.exe CShopStageNew::sub_584313 (L350723) expects S->C 100 (sub_584602, L350887):
  //   u16 targetStage: sub_4DAC0B (12=CPrepareStage, 16=CChattingStage, 17=CExchangeStage, 18=CPracticeStage)
  //   triggers C->S 81 (roomId, roomKey) auto-rejoin; other values (e.g. 11) switch to Square(20) or Lobby(11).
  if (isShopExit) {
    const returnStage = resolveShopExitStage(world, session, p);
    if (session.service === "channel" && returnStage === 11 && session.roomId === null && session.channelId > 0) {
      session.stage = "lobby";
    }
    const p100 = PacketWriter.withOpcode(100, 3);
    p100.u16(returnStage);
    session.send(p100);
  }
}

/** Resolve CA.exe CShopStageNew exit stage ID for S->C 100 (sub_584602 / sub_4DAC0B). */
function resolveShopExitStage(world: WorldState, session: ClientSession, p: AuthenticatedPlayer): number {
  const chSess =
    session.service === "shop"
      ? (world.findOnlineByAccountId(p.account.id, "channel") ?? session)
      : session;
  const targetRoomId = chSess.roomId ?? chSess.prevRoomId;
  const targetChId = chSess.roomChannelId ?? chSess.channelId;
  if (targetRoomId !== null && targetRoomId > 0 && targetChId > 0) {
    const rm = world.getRoom(targetChId, targetRoomId);
    const inRoom = chSess.roomId !== null && chSess.roomId === targetRoomId;
    const isInvited = rm !== undefined && chSess.invitedRooms.has(`${rm.channelId}:${rm.roomId}:${rm.roomKey}`);
    const canRejoin =
      rm !== undefined &&
      !rm.isPlaying &&
      (inRoom ||
        (chSess.prevRoomKey !== 0 &&
          rm.roomKey === chSess.prevRoomKey &&
          (isInvited || !world.isRoomReservedForOther(rm, chSess)) &&
          world.countRoomPlayers(rm) + chSess.players.length <= rm.maxPlayers));
    if (canRejoin) {
      if (rm.kind === "chatting") return 16; // CExchangeLobbyStrategy::sub_4F0B66 isChatting != 0
      if (rm.kind === "exchange") return 17; // CExchangeLobbyStrategy::sub_4F0B66 isChatting == 0
      if (rm.kind === "practice") return 18; // CNormalLobbyStrategy::sub_4F2C80 (S->C 90)
      return 12; // CPrepareStage (battle)
    }
  }
  return 11; // CLobbyStage (CA.exe sub_584602 switches to 20 CSquareStage when sub_6214E5() is true)
}

/** C->S 278: Set quick-voice macro slot (0..7) -> S->C 198. */
export function handleSetMacro(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 8) return;
  const playerIdx = r.u8();
  const macroSlot = r.u8();
  if (macroSlot > 7) return;
  const itemUid = r.u32();
  const text = world.filterChat(stripControlChars(r.str()).trim().slice(0, 64));
  const p = session.players[playerIdx];
  if (!p) return;
  if (!world.allowWriteBurst(p.account.id)) return;

  const existing = world.db.getMacros(p.character.id)[macroSlot];
  const macroChanged = !existing || existing.item_id !== itemUid || existing.text !== text;
  if (macroChanged) {
    world.db.setMacro(p.character.id, macroSlot, itemUid, text);
  }
  sendFullMacros(world, session);
  if (macroChanged) {
    syncSiblingMacros(world, p.character.id, session);
  }
}

/** C->S 279 (L151457: u8 playerIdx, u8 count, count*(u32 itemId, str text)): Batch update text items -> S->C 196. */
export function handleBatchUpdateItemText(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 2) return;
  const playerIdx = r.u8();
  const count = Math.min(24, r.u8());
  const p = session.players[playerIdx];
  if (!p) return;
  const updates: Array<{ idOrItemId: number; text: string }> = [];
  for (let i = 0; i < count && r.remaining >= 6; i++) {
    const idOrItemId = r.u32();
    const text = world.filterChat(stripControlChars(r.str()).trim().slice(0, 64));
    updates.push({ idOrItemId, text });
  }
  let textChanged = false;
  let editedTitle: { text: string; style: number } | null = null;
  let titleTextCleared = false;
  if (updates.length > 0) {
    if (!world.allowWriteBurst(p.account.id)) return;
    const now = Date.now();
    world.db.db.transaction(() => {
      for (const u of updates) {
        const inv = world.db.resolveInventoryItem(p.character.id, u.idOrItemId, now);
        if (inv && !isInventoryExpired(inv, now) && inv.custom_text !== u.text) {
          world.db.updateInventoryText(p.character.id, inv.uid, u.text);
          textChanged = true;
          const def = world.shopItemMap.get(inv.item_id);
          if (isTitleTicketDef(def)) {
            if (u.text.length > 0) {
              editedTitle = { text: u.text, style: Math.max(1, def?.attr1 || 1) };
            } else {
              titleTextCleared = true;
            }
          }
        }
      }
    })();
    if (editedTitle !== null) {
      const et = editedTitle as { text: string; style: number };
      syncCharacterCustomTitle(world, p.character.id, now, {
        preferTitle: et.text,
        preferStyle: et.style,
      });
    } else if (titleTextCleared) {
      syncCharacterCustomTitle(world, p.character.id, now);
    }
  } else if (!world.allowQueryBurst(p.account.id)) {
    return;
  }
  sendFullInventory(world, session);
  if (textChanged) {
    syncSiblingInventory(world, p.character.id, session);
  }
}

/** C->S 280 (sub_618615): Request fxstock.ini SmartStream -> S->C 65 (direct SmartStream). */
export function handleRequestFxStock(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const p65 = PacketWriter.withOpcode(65, 3);
  p65.smartStream(world.shopStockStream.encoded);
  session.send(p65);
}

/**
 * C->S 281 (sub_60CF5B): Billing/charge status probe -> S->C 202 (sub_60F3F8: u8 status, u32 a, u32 b).
 * Note: actual `config.chargeUrl` string is delivered via S->C 16 (shop auth) and S->C 224 (MyPage sync);
 * this endpoint returns zeroed billing fallback fields until an external payment gateway is integrated.
 */
export function handleRequestChargeUrl(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated) return;
  if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  const p202 = PacketWriter.withOpcode(202, 3);
  p202.u8(0);
  p202.u32(0);
  p202.u32(0);
  session.send(p202);
}

/** C->S 282 (sub_61875C): Request stringtable.ini SmartStream -> S->C 201 (direct SmartStream). */
export function handleRequestStringTable(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated) return;
  if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  const p201 = PacketWriter.withOpcode(201, 3);
  p201.smartStream(world.shopStringTableStream.encoded);
  session.send(p201);
}

/** C->S 283: Send gift to another player -> S->C 238 (sub_58599C, NOT 203!) + S->C 204 online push. */
export function handleSendGift(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 8) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const shopItemId = r.u32();
  const targetName = stripControlChars(r.str()).trim().slice(0, 64);
  if (r.remaining < 2) return;
  const giftMsg = world.filterChat(stripControlChars(r.str()).trim().slice(0, 120));

  const def = world.shopItemMap.get(shopItemId);
  const target = targetName ? world.db.getCharacterByNickname(targetName) : null;
  const w = PacketWriter.withOpcode(238, 3);
  w.str(targetName);
  w.u32(shopItemId);
  w.oleDate(0);
  if (!target) {
    w.u8(3); // sub_612C03 case 3: NotRegisteredUser
    session.send(w);
    return;
  }
  const isNonGiftableItem = (itemDef: { category: number; role?: string } | undefined): boolean =>
    !itemDef ||
    itemDef.category === 39 ||
    itemDef.role === "guild_mark" ||
    itemDef.role === "guild_limit";
  let hasNonGiftableChild = false;
  if (def) {
    try {
      const expanded = expandPackageItems(world.packageMap, world.shopItemMap, def.itemId);
      if (expanded) {
        hasNonGiftableChild = expanded.some((child) => isNonGiftableItem(world.shopItemMap.get(child.itemId)));
      }
    } catch {
      hasNonGiftableChild = true;
    }
  }
  if (!def || isNonGiftableItem(def) || target.id === p.character.id || hasNonGiftableChild) {
    w.u8(1); // sub_612C03 case 1: ErrorBuying (invalid item, self-gift, or non-giftable guild ticket/bundle)
    session.send(w);
    return;
  }

  const qtyOrDays = def.days > 0 ? def.days : Math.max(1, def.quantity);
  const now = Date.now();
  const txRes = world.db.db.transaction(
    (): { ok: true; gift: GiftRow } | { ok: false; err: 1 | 5 } => {
      if (world.db.countUnclaimedGifts(target.id, now) >= world.config.economy.maxUnclaimedGiftsPerChar) {
        return { ok: false, err: 1 };
      }
      const acc = world.db.getAccountById(p.account.id);
      const ch = world.db.getCharacterById(p.character.id);
      if (!acc || !ch) return { ok: false, err: 5 };
      if (def.currency === "cash") {
        if (acc.cash_balance < def.price) return { ok: false, err: 5 };
        world.db.adjustCash(acc.id, -def.price);
      } else {
        if (ch.lucci < def.price) return { ok: false, err: 5 };
        world.db.adjustLucci(ch.id, -def.price);
      }
      const giftExpireDays = world.config.economy.giftExpireDays;
      const expireAt = giftExpireDays > 0 ? now + giftExpireDays * 86_400_000 : 0;
      const created = world.db.addGift(target.id, ch.nickname, def.itemId, qtyOrDays, giftMsg, 200, expireAt, ch.id);
      return { ok: true, gift: created };
    },
  )();
  if (!txRes.ok) {
    w.u8(txRes.err);
    session.send(w);
    return;
  }
  const { gift } = txRes;
  world.syncAccountCache(p.account.id);
  world.syncCharacterCache(p.character.id);
  // sub_58599C -> sub_612C03: status == 0 reads raw(8) expireTime64!
  w.u8(0);
  w.oleDate(0);
  session.send(w);
  handleQueryBalance(world, session);
  syncCrossServiceShopBalance(world, session, p.account.id, p.character.id, def.currency);

  // Push S->C 204 (sub_4DB643 -> sub_619D29 L476242..477408) if recipient is online on Channel or Shop (never Square!).
  // Outer u8 MUST be localPlayerCount (1|2), placing the gift under recipientIdx so 2P dual-account
  // clients show the popup for playerIdx=1 and reply C->S 275(playerIdx=1, ...) rather than playerIdx=0.
  const chOnline = world.findOnlineOnService(target.id, "channel");
  const shOnline = world.findOnlineOnService(target.id, "shop");
  const online =
    (chOnline && world.isActiveGameplaySession(chOnline) ? chOnline : undefined) ??
    (shOnline && world.isActiveGameplaySession(shOnline) ? shOnline : undefined);
  if (online && !online.closed) {
    const localCount = Math.min(2, Math.max(1, online.players.length));
    const recipientIdx = online.players.findIndex((pl) => pl.character.id === target.id);
    if (recipientIdx >= 0 && recipientIdx < localCount) {
      const buckets: GiftRow[][] = Array.from({ length: localCount }, () => []);
      buckets[recipientIdx]!.push(gift);
      sendGiftBatch(world, online, buckets);
    }
  }
}

/**
 * Emit S->C 204 (`sub_4DB643` -> `sub_619D29`, CA.exe.c L476242..477408) using the exact nested
 * per-local-player wire layout:
 *   `u8 localPlayerCount (1|2)` — NEVER > 2 (`v177+33364` is a 2-byte `bool[2]`!)
 *   for each player `0..localPlayerCount-1`:
 *     `u8 giftCount (0..255)`
 *     for each gift: `u32 id, u8 type, u32 itemId, u32 days, u8 0, u8 0, u16 qty, str sender, str msg`
 */
function sendGiftBatch(world: WorldState, session: ClientSession, giftsByPlayer: GiftRow[][]): void {
  const playerCount = Math.min(2, Math.max(1, giftsByPlayer.length));
  const w = PacketWriter.withOpcode(204, 3);
  w.u8(playerCount);
  let estBytes = 16;
  for (let pIdx = 0; pIdx < playerCount; pIdx++) {
    const src = (giftsByPlayer[pIdx] ?? []).slice(0, 255);
    const batch: GiftRow[] = [];
    for (const g of src) {
      const est = 24 + (g.sender_name.length + g.message.length) * 2;
      if (estBytes + est > 130_000) break;
      batch.push(g);
      estBytes += est;
    }
    w.u8(batch.length);
    for (const g of batch) {
      const def = world.shopItemMap.get(g.item_id);
      const isTimed = def ? def.days > 0 : false;
      w.u32(g.id);
      w.u8(g.gift_type >= 200 ? g.gift_type : 200); // 200 = gift (sub_619D29 L476284)
      w.u32(g.item_id);
      w.u32(isTimed ? g.qty_or_days : 0);
      w.u8(0);
      w.u8(0);
      w.u16(Math.max(1, Math.min(0xffff, isTimed ? (def?.quantity ?? 1) : g.qty_or_days)));
      w.str(g.sender_name);
      w.str(g.message);
    }
  }
  session.send(w);
}

/**
 * C->S 284: Redeem coupon code -> S->C 205 (sub_58A45C + TW sub_588A62):
 *   - TW IsNation(8): code == 1 is success; errors route to sub_588A62:
 *     2=UsedCoupon, 3=InvalidForAWhileCoupon, 4=NotYetCoupon, 5=ExpiredCoupon,
 *     6/9/14=WrongCouponNo, 7=InvalidIDCoupon, 8/16=CantUseCoupon, 17=NotRegisteredUser,
 *     19=CantPresentExceed(+u16), 20=CouponSNIsNotExist, 99=ErrorCoupon（generic；a2>99 或未列舉之 code 一律走 ErrorCoupon）.
 */
// Coupon rate-limit window & cap are read dynamically from `world.config.rateLimits`.

export function handleRedeemCoupon(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 2) return;
  const now = Date.now();
  if (
    !world.consumeSlidingWindow(
      world.couponAttemptsByAccount,
      p.account.id,
      world.config.rateLimits.couponWindowMs,
      world.config.rateLimits.maxCouponsPerWindow,
      now,
    )
  ) {
    world.metrics.couponRateLimited++;
    const throttled = PacketWriter.withOpcode(205, 3);
    throttled.u8(3); // InvalidForAWhileCoupon
    session.send(throttled);
    return;
  }
  // Reject control-char codes outright (never strip-then-match, which could redeem a DIFFERENT coupon).
  // Blank/overlong is handled below; control chars are treated the same as an unknown code.
  const code = r.str().trim().slice(0, 64);
  const targetName = r.remaining >= 2 ? r.str().trim().slice(0, MAX_TARGET_NAME_LEN) : "";
  const target = targetName ? world.db.getCharacterByNickname(targetName) : p.character;
  const w = PacketWriter.withOpcode(205, 3);
  if (!target) {
    w.u8(17); // TW sub_588A62 L354897: NotRegisteredUser (4 was NotYetCoupon!)
    session.send(w);
    return;
  }
  if (!code || containsControlChars(code)) {
    w.u8(6); // NotFound (skip getCouponByCode + redeemCoupon transaction on blank/control-laden code)
    session.send(w);
    return;
  }

  const couponMeta = world.db.getCouponByCode(code);
  let bundleItems: Array<{ itemId: number; quantity: number; days: number }> | undefined;
  if (couponMeta) {
    try {
      const expanded = expandPackageItems(world.packageMap, world.shopItemMap, couponMeta.item_id);
      if (expanded && expanded.length > 0) bundleItems = expanded;
    } catch {
      // expandPackageItems throws on broken package definitions; send the client's generic coupon error.
      // TW sub_588A62 case 99: ErrorCoupon（通用錯誤對話框）。
      w.u8(99);
      session.send(w);
      return;
    }
  }

  const res = world.db.redeemCoupon(p.account.id, target.id, code, {
    bundleItems,
    now,
    maxInventoryItems: world.config.economy.maxInventoryItems,
    stackableItemIds: world.stackableItemIds,
  });
  if (!res.ok) {
    // Map DB errCode (1=not found, 2=exhausted/expired, 3=already redeemed) -> TW sub_588A62 dialog code.
    // Anything unexpected falls back to 99 (ErrorCoupon generic error dialog).
    const twCode = res.errCode === 1 ? 6 : res.errCode === 2 ? 5 : res.errCode === 3 ? 2 : 99;
    w.u8(twCode);
    session.send(w);
    return;
  }

  // sub_58A45C (L355764/L355828): u8 1, u32 cnt, raw(8) serverNowOleDate, cnt*(u32 itemId, u32 grantedQty, u32 days, u32 uid)
  // Emit the granted delta quantity (NOT post-merge stack total) so CA.exe's "%s %d 個" popup reflects the coupon reward.
  w.u8(1);
  w.u32(res.items.length);
  w.oleDate(now);
  for (let i = 0; i < res.items.length; i++) {
    const granted = res.items[i]!;
    const grantedQty = res.grantedQuantities[i] ?? granted.quantity;
    const days = granted.expire_ms > 0 ? Math.max(1, Math.ceil((granted.expire_ms - now) / 86_400_000)) : 0;
    w.u32(granted.item_id);
    w.u32(grantedQty);
    w.u32(days);
    w.u32(granted.uid);
  }
  session.send(w);

  // Refresh any other live channel/shop socket belonging to `target` (whether a gift recipient or the
  // caller's own sibling socket) without adding an unexpected S->C 196 to the calling `session`.
  syncSiblingInventory(world, target.id, session);
}

/**
 * C->S 285:
 *   - Real CA.exe (sub_50903B, called by sub_50BE81 / sub_50BBA1 / sub_4FF6D0 when fxdynmapinfo.ssd is
 *     missing or corrupt): sends EMPTY payload (0 bytes) -> reply S->C 206 (mapListStream SmartStream)!
 *     (Previously fell through to sendBuyFail(1), popping "購買商品時發生錯誤" on fresh channel entry!)
 *   - With u32 itemUid (>=4 bytes): extend / renew item duration -> S->C 200 status=2 (sub_612C03: raw(8) oleDate).
 */
export function handleExtendItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining === 0) {
    if (!session.isAuthenticated || !session.primary) return;
    if (!world.allowQueryBurst(session.primary.account.id)) return;
    const p206 = PacketWriter.withOpcode(206, 3);
    p206.smartStream(world.mapListStream.encoded);
    session.send(p206);
    return;
  }
  const p = session.primary;
  if (!p) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const rawId = r.remaining >= 4 ? r.u32() : 0;
  const now = Date.now();
  const resolved = resolveSessionItemById(world, session, rawId, now);
  const owner = resolved?.player ?? p;
  const inv = resolved?.item ?? null;
  // Only timed items (expire_ms > 0) can be extended; reject missing or permanent items.
  if (!inv || inv.expire_ms <= 0) {
    sendBuyFail(session, 1);
    return;
  }
  const def = world.shopItemMap.get(inv.item_id);
  if (!def && world.config.economy.uncatalogedExtendPrice <= 0) {
    sendBuyFail(session, 1);
    return;
  }
  const renewPrice = def ? def.price : world.config.economy.uncatalogedExtendPrice;
  const renewDays = def && def.days > 0 ? def.days : world.config.economy.uncatalogedExtendDays;
  const renewCurrency = def?.currency ?? "lucci";
  const maxExpireMs = now + 36_500 * 86_400_000; // ~100 years cap (prevents Date / OLE DATE overflow)
  let newExp = 0;

  const extendErr = world.db.db.transaction((): 0 | 1 | 5 => {
    const freshAcc = world.db.getAccountById(owner.account.id);
    const freshCh = world.db.getCharacterById(owner.character.id);
    const freshInv = world.db.getInventoryItem(owner.character.id, inv.uid);
    if (!freshAcc || !freshCh || !freshInv || freshInv.expire_ms <= 0) return 1;
    const candidateExp = Math.max(now, freshInv.expire_ms) + renewDays * 86_400_000;
    if (candidateExp > maxExpireMs) return 1;
    if (renewCurrency === "cash") {
      if (freshAcc.cash_balance < renewPrice) return 5;
    } else {
      if (freshCh.lucci < renewPrice) return 5;
    }
    if (!world.db.updateInventoryExpire(freshCh.id, freshInv.uid, candidateExp)) return 1;
    if (renewCurrency === "cash") {
      world.db.adjustCash(freshAcc.id, -renewPrice);
    } else {
      world.db.adjustLucci(freshCh.id, -renewPrice);
    }
    newExp = candidateExp;
    return 0;
  })();

  if (extendErr !== 0) {
    sendBuyFail(session, extendErr); // 1=ErrorBuying (missing/capped), 5=insufficient balance
    return;
  }
  world.syncAccountCache(owner.account.id);
  world.syncCharacterCache(owner.character.id);

  // S->C 200 (sub_59998F -> a2[7]=0; R_u16; sub_612C03): direct BuyResult (status=2 + raw(8) oleDate)
  const w = PacketWriter.withOpcode(200, 3);
  w.u8(2); // extended (sub_612C03 success code 2 -> raw(8) expireTime64)
  w.oleDate(newExp);
  session.send(w);
  sendFullInventory(world, session);
  syncSiblingInventory(world, owner.character.id, session);
  if (owner.account.id !== p.account.id && renewCurrency === "cash") {
    const freshOwnerAcc = world.db.getAccountById(owner.account.id);
    if (freshOwnerAcc) {
      owner.account = freshOwnerAcc;
      const p199 = PacketWriter.withOpcode(199, 3);
      p199.u32(freshOwnerAcc.cash_balance);
      p199.u8(1);
      session.send(p199);
    } else {
      handleQueryBalance(world, session);
    }
  } else {
    handleQueryBalance(world, session);
  }
  syncCrossServiceShopBalance(world, session, owner.account.id, owner.character.id, renewCurrency);
}

/**
 * C->S 286 (L468604: u32 itemId, u32 slotIdxOrUid): Sell back inventory item for Lucci
 * -> S->C 212 (sub_59967C case 0: str nick, u32 itemId [passed to sub_606E15], u32 uid [unused], u32 deltaPayout).
 * NOTE: sub_59967C ignores field 3 and ADDS field 4 as DELTA Lucci (v24 + curLucci)!
 */
export function handleSellItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 4) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const first = r.u32();
  const second = r.remaining >= 4 ? r.u32() : 0;
  const now = Date.now();
  const resolved = resolveSessionItemPair(world, session, first, second, now, true);
  const owner = resolved?.player ?? p;
  const inv = resolved?.item ?? null;
  const w = PacketWriter.withOpcode(212, 3);
  if (!inv || isInventoryEquipped(inv) || isInventoryExpired(inv, now)) {
    w.u8(1); // fail ("ResellItemFail")
    session.send(w);
    return;
  }
  const def = world.shopItemMap.get(inv.item_id);
  const basePayout = def ? def.sellBackLucci : world.config.economy.uncatalogedSellLucci;
  if (basePayout <= 0) {
    // Reject non-resellable items (and uncataloged items when uncatalogedSellLucci=0) so they aren't destroyed for 0 Lucci.
    w.u8(1);
    session.send(w);
    return;
  }
  // When stackConsumables is enabled for this permanent consumable, scale sell-back payout proportionally
  // across the full merged stack using BigInt (avoiding float precision loss and u32 overflow) so selling
  // a stacked row never deletes extra units for a single-bundle payout.
  const invQty = Math.max(1, inv.quantity);
  const stackable = Boolean(def && inv.expire_ms === 0 && inv.custom_text === "" && world.isConsumableStackable(inv.item_id));
  const baseUnitQty = def ? Math.max(1, def.quantity) : 1;
  let rawPayoutBig = BigInt(basePayout);
  if (def && (def.quantity > 1 || (stackable && invQty > 1))) {
    const effectiveQty = stackable ? invQty : Math.min(baseUnitQty, invQty);
    const scaled = (BigInt(basePayout) * BigInt(effectiveQty)) / BigInt(baseUnitQty);
    rawPayoutBig = scaled > 1n ? scaled : 1n;
  }
  if (rawPayoutBig > BigInt(MAX_U32)) {
    w.u8(1); // fail ("ResellItemFail") without destroying oversized stack
    session.send(w);
    return;
  }
  const payout = Number(rawPayoutBig);
  const sold = world.db.db.transaction((): boolean => {
    const ch = world.db.getCharacterById(owner.character.id);
    if (!ch || ch.lucci + payout > MAX_U32) return false;
    if (!world.db.deleteInventoryItem(owner.character.id, inv.uid)) return false;
    world.db.adjustLucci(owner.character.id, payout);
    return true;
  })();
  if (!sold) {
    w.u8(1); // fail ("ResellItemFail")
    session.send(w);
    return;
  }
  if (isTitleTicketDef(def)) {
    syncCharacterCustomTitle(world, owner.character.id, Date.now());
  }
  world.syncCharacterCache(owner.character.id);

  // sub_59967C case 0: str nick, u32 itemId (sub_606E15 compares *(entry+0)), u32 uid (unused), u32 deltaPayout
  w.u8(0);
  w.str(owner.character.nickname);
  w.u32(inv.item_id);
  w.u32(inv.uid);
  w.u32(payout);
  session.send(w);
  syncSiblingInventory(world, owner.character.id, session);
  syncCrossServiceShopBalance(world, session, owner.account.id, owner.character.id, "lucci");
}

/** C->S 287: Rename ticket -> S->C 213 (sub_4DE4F2: u8 ok [1=ok, 0=fail], u8 playerIdx, [if ok!=0: str newName]). */
export function handleRenameCharacter(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  let playerIdx = 0;
  let itemUid = 0;
  let newName = "";
  // Support real CA.exe sub_4DF000 layout (u8 pIdx, str newName, [str extra]) and legacy (u32 itemUid, str newName).
  // Note: sub_4DF000 (CA.exe.c:198263, 198386, 198431) always appends a 2nd string (password/extra);
  // requiring s1.length > 0 and exact r.remaining === 0 prevents collisions with legacy u32 itemUid framing.
  if (r.remaining >= 3) {
    const start = r.offset;
    let parsedShort = false;
    try {
      const maybeIdx = r.u8();
      if (maybeIdx <= 1 && r.remaining >= 2) {
        const s1 = r.str().trim();
        if (s1.length > 0) {
          if (r.remaining === 0) {
            playerIdx = maybeIdx;
            newName = s1;
            parsedShort = true;
          } else if (r.remaining >= 2) {
            r.str(); // optional 2nd string (password/extra in sub_4DF000)
            if (r.remaining === 0) {
              playerIdx = maybeIdx;
              newName = s1;
              parsedShort = true;
            }
          }
        }
      }
    } catch {
      parsedShort = false;
    }
    if (!parsedShort) {
      r.offset = start;
      if (r.remaining >= 6) {
        try {
          itemUid = r.u32();
          newName = r.str().trim();
        } catch {
          itemUid = 0;
          newName = "";
        }
      }
    }
  }
  const target = session.players[playerIdx];
  const w = PacketWriter.withOpcode(213, 3);
  if (!target) {
    w.u8(0); // fail (avoid renaming 1P and emitting out-of-bounds playerIdx=1 on 1P sessions)
    w.u8(playerIdx);
    session.send(w);
    return;
  }

  // Always require and consume an unexpired Rename Card (matched by catalog role = "rename_card").
  const now = Date.now();
  let card: InventoryRow | null = null;
  if (itemUid > 0) {
    card = world.db.getInventoryItem(target.character.id, itemUid);
  } else {
    for (const rid of world.getShopItemIdsByRole("rename_card")) {
      const cand =
        world.db.getUnequippedInventoryByItemId(target.character.id, rid, now) ??
        world.db.getInventoryByItemId(target.character.id, rid, now);
      if (cand && !isInventoryEquipped(cand) && !isInventoryExpired(cand, now)) {
        card = cand;
        break;
      }
      if (!card && cand) card = cand;
    }
  }
  if (
    !card ||
    world.shopItemMap.get(card.item_id)?.role !== "rename_card" ||
    isInventoryEquipped(card) ||
    isInventoryExpired(card, now) ||
    codePointLength(newName) < 2 ||
    codePointLength(newName) > TW34_NAME_MAX ||
    hasUnencodableCp950(newName) ||
    /[\x00-\x1f\x7f]/.test(newName) ||
    world.containsFilteredWord(newName)
  ) {
    w.u8(0); // fail
    w.u8(playerIdx);
    session.send(w);
    return;
  }
  const renamed = world.db.db.transaction((): boolean => {
    if (!world.db.consumeOneInventoryItem(target.character.id, card.uid)) return false;
    if (!world.db.renameCharacter(target.character.id, newName)) {
      throw new Error("RENAME_CONFLICT");
    }
    return true;
  });
  let renameOk = false;
  try {
    renameOk = renamed();
  } catch {
    renameOk = false;
  }
  if (!renameOk) {
    w.u8(0); // fail
    w.u8(playerIdx);
    session.send(w);
    return;
  }
  world.syncCharacterCache(target.character.id);
  world.updateAuthTokenNickname(target.character.id, target.character.nickname);
  w.u8(1); // sub_4DE4F2: v1 != 0 -> read str newName & update local character name
  w.u8(playerIdx);
  w.str(target.character.nickname);
  session.send(w);
  // sub_4DE4F2 updates the local nickname but does not remove the consumed Rename Card from client inventory.
  sendFullInventory(world, session);
  syncSiblingInventory(world, target.character.id, session);
}

/**
 * C->S 288 (L507070, "Shop/S_BtStopAni"): Stop QMark roulette -> S->C 214 (sub_58991E:
 * u32 rewardKind [0=none, 1=item(u32,u32,u32), 2=lucci(u32 lucciWon, u32 unused)]).
 * Also delivers any pending unclaimed gifts via S->C 204 (sub_4DB643 -> sub_619D29) if present.
 */
export function handleListGifts(world: WorldState, session: ClientSession): void {
  const p = session.primary;
  if (!p) return;
  const lucciReward = world.config.economy.qmarkLucciReward;
  // Rate-limit gift COUNT/list queries regardless of whether QMark is enabled.
  // Exhausted query quota skips gift polling, not independently limited QMark
  // rewards (which still enforce cooldown, write quota and persisted daily cap).
  const canQueryGifts = world.allowQueryBurst(p.account.id);
  if (!canQueryGifts && lucciReward <= 0) return;
  const localPlayers = session.players.slice(0, 2);
  const giftCheckNow = Date.now();
  const hasGifts = canQueryGifts && localPlayers.some((pl) => world.db.countUnclaimedGifts(pl.character.id, giftCheckNow) > 0);
  if (hasGifts) {
    const buckets = localPlayers.map((pl) =>
      world.db.getUnclaimedGifts(pl.character.id, giftCheckNow).slice(0, MAX_UNCLAIMED_GIFTS_PER_CHAR),
    );
    const giftSig = buckets.map((b) => b.map((g) => g.id).join(",")).join("|");
    // Deliver S->C 204 when new/unseen unclaimed gifts exist; if this exact gift snapshot was already pushed
    // on this session, proceed to QMark roulette (S->C 214) so an ignored/unclaimed gift never permanently starves QMark!
    if (giftSig !== session.lastDeliveredGiftSignature) {
      session.lastDeliveredGiftSignature = giftSig;
      sendGiftBatch(world, session, buckets);
      return;
    }
  } else if (canQueryGifts) {
    session.lastDeliveredGiftSignature = "";
  }
  // Real CA.exe QMark roulette stop (`sub_58991E`: rewardKind 1 opens CGetSaleCouponNoticeDlg requiring coupon.ini,
  // whereas rewardKind 2 credits Lucci safely across unmodified TW v34 clients). Return no-op early when disabled.
  if (lucciReward <= 0) {
    const empty = PacketWriter.withOpcode(214, 3);
    empty.u32(0); // rewardKind 0 = disabled / no reward
    session.send(empty);
    return;
  }
  // Per-character cooldown & SQLite-persisted daily cap (survives restart); quota + Lucci credit are atomic.
  const now = Date.now();
  const prevQmark = world.lastQmarkByCharId.get(p.character.id) ?? 0;
  const utcDay = Math.floor((now + TW_TZ_OFFSET_MS) / 86_400_000); // Taiwan UTC+8 day bucket
  if (prevQmark > 0 && now >= prevQmark && now - prevQmark < world.config.rateLimits.qmarkCooldownMs) {
    world.metrics.qmarkRateLimited++;
    const throttled = PacketWriter.withOpcode(214, 3);
    throttled.u32(0); // rewardKind 0 = no-op ack while on cooldown
    session.send(throttled);
    return;
  }
  // Cap SQLite transaction spam when daily cap is exhausted, wallet is at MAX_U32, or qmarkCooldownMs === 0.
  if (!world.allowWriteBurst(p.account.id)) {
    const throttled = PacketWriter.withOpcode(214, 3);
    throttled.u32(0);
    session.send(throttled);
    return;
  }
  const claimRes = world.db.db.transaction(
    (): { ok: true; count: number; lucci: number; gained: number } | { ok: false; rateLimited: boolean } => {
      const cur = world.db.getCharacterById(p.character.id);
      // Avoid burning a daily QMark quota slot when wallet is already saturated at MAX_U32.
      if (!cur || cur.lucci >= MAX_U32) return { ok: false, rateLimited: false };
      const nextDailyCount = world.db.tryConsumeDailyQmark(
        p.character.id,
        utcDay,
        world.config.rateLimits.maxDailyQmarkClaims,
      );
      if (nextDailyCount === null) return { ok: false, rateLimited: true };
      const newLucci = world.db.adjustLucci(p.character.id, lucciReward);
      return { ok: true, count: nextDailyCount, lucci: newLucci, gained: Math.max(0, newLucci - cur.lucci) };
    },
  )();
  if (!claimRes.ok) {
    if (claimRes.rateLimited) world.metrics.qmarkRateLimited++;
    const throttled = PacketWriter.withOpcode(214, 3);
    throttled.u32(0); // rewardKind 0 = no-op ack when daily cap reached or wallet already at MAX_U32
    session.send(throttled);
    return;
  }
  const claimed = claimRes;
  world.setBoundedCharEntry(world.lastQmarkByCharId, p.character.id, now);
  world.setBoundedCharEntry(world.dailyQmarkByCharId, p.character.id, { day: utcDay, count: claimed.count });
  p.character.lucci = claimed.lucci;
  world.syncCharacterCache(p.character.id);
  if (session.service !== "shop" && claimed.gained > 0) {
    pushShopLucci(world, p.character.id, claimed.lucci);
  }
  const w = PacketWriter.withOpcode(214, 3);
  w.u32(2); // rewardKind 2 = Lucci (sub_58991E: adds field 1 to client Lucci + "QMarkSysMsgGetLucci")
  w.u32(claimed.gained);
  w.u32(0);
  session.send(w);
}

/**
 * C->S 289 (L506245, "DeleteDC"): Delete discount coupon (u32 couponUid).
 * Also claims a matching unclaimed gift row into inventory if one matches the UID.
 * NOTE: Never send S->C 214(2, id, 0) here — sub_58991E treats field 1 as Lucci reward!
 */
export function handleClaimGift(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 4) return;
  if (!world.allowWriteBurst(session.primary.account.id)) return;
  const targetId = r.u32();
  // Gift IDs are globally unique primary keys; check all local session players (1P/2P) safely.
  for (const pl of session.players) {
    if (claimPendingGift(world, pl.character.id, targetId)) {
      sendFullInventory(world, session);
      syncSiblingInventory(world, pl.character.id, session);
      break;
    }
  }
  const w = PacketWriter.withOpcode(214, 3);
  w.u32(0); // rewardKind 0 = no-op ack (avoids granting targetId as free Lucci!)
  session.send(w);
}

/**
 * C->S 291 (L352438): Shop cart/coupon sync (u32 playerIdx, u32 count, count * 3*u32).
 * Safely acknowledges with S->C 214(u32 0) without granting fake Lucci.
 */
export function handleRejectGift(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowWriteBurst(session.primary.account.id)) return;
  const first = r.remaining >= 4 ? r.u32() : 0;
  if (r.remaining === 0 && first > 0) {
    for (const pl of session.players) {
      if (world.db.rejectGift(pl.character.id, first)) break;
    }
  } else if (r.remaining >= 4) {
    // CA.exe sub_585EFA (L352438): u32 playerIdx, u32 count, count * (u32 itemId, u32 f59, u32 f74)
    const count = Math.min(256, r.u32(), Math.floor(r.remaining / 12));
    for (let i = 0; i < count; i++) {
      r.u32();
      r.u32();
      r.u32();
    }
  }
  const w = PacketWriter.withOpcode(214, 3);
  w.u32(0); // rewardKind 0 = no-op ack
  session.send(w);
}

/** C->S 292: Query target player's MyInfo intro -> S->C 222 (sub_58DBB5: str introText). */
export function handleQueryTargetIntro(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  if (!world.allowQueryBurst(p.account.id)) return;
  const targetName = r.remaining >= 2 ? r.str().trim() : "";
  const ch = targetName ? world.db.getCharacterByNickname(targetName) : world.db.getCharacterById(p.character.id);
  const w = PacketWriter.withOpcode(222, 3);
  w.str(ch?.intro ?? "");
  session.send(w);
}

/** C->S 293: Query target player's wardrobe preview -> S->C 221 (sub_58D3EB: SlotAppearanceCompact, u32 a, u32 b). */
export function handleQueryTargetWardrobe(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  if (!world.allowQueryBurst(p.account.id)) return;
  const targetName = r.remaining >= 2 ? r.str().trim() : "";
  const ch = targetName ? world.db.getCharacterByNickname(targetName) : world.db.getCharacterById(p.character.id);
  const now = Date.now();
  const equipped = ch ? world.db.getEquippedInventory(ch.id, now).map((it) => it.item_id) : [];
  const w = PacketWriter.withOpcode(221, 3);
  writeSlotAppearanceCompact(w, sanitizeTwV34CharId(ch?.char_id ?? 0, false, 0), equipped);
  w.u32(0);
  w.u32(0);
  session.send(w);
}

/** C->S 295: Update personal intro / status message. */
export function handleUpdateIntro(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 3) return;
  const playerIdx = r.u8();
  const intro = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_CHAT_TEXT_LEN));
  const p = session.players[playerIdx];
  if (!p || p.character.intro === intro) return;
  if (!world.allowMemoBurst(p.account.id)) return;
  world.db.updateCharacterProfile(p.character.id, { intro });
  p.character.intro = intro;
  world.syncCharacterCache(p.character.id);
}

/**
 * C->S 298 (sub_58454F) / C->S 305 (CStage::sub_4DE3F0): MyPage / Shop catalog-hash sync
 * -> S->C 224 (CMyPageStage sub_598B49 L366658 -> sub_595CD2 L364460):
 *   u8 1, u32 fxstockHash, u32 strtblHash, u32 packageMapHash, str chargeUrl, u32 0 (HasFlag(18)=False in TW).
 * Note: CStage base case 224 (sub_4DB992) reads 0 bytes safely if received before MyPage mounts.
 */
export function handleMyPageShopSync(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const w = PacketWriter.withOpcode(224, 3);
  w.u8(1);
  w.u32(world.shopStockStream.streamHash);
  w.u32(world.shopStringTableStream.streamHash);
  w.u32(world.packageMapStream.streamHash);
  w.str(world.config.chargeUrl);
  w.u32(0); // sub_617874 trailing empty list count
  session.send(w);
}

/** C->S 310: Spin gachapon -> S->C 255 (sub_58739C, NOT 256!). */
export function handleGachaponSpin(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 4) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const gachaItemId = r.u32();
  const w = PacketWriter.withOpcode(255, 3);
  // Reject non-ticket itemIds so players cannot burn cheap Lucci items (e.g. needle 1001) as gachapon tickets.
  if (gachaItemId > 0 && world.shopItemMap.get(gachaItemId)?.role !== "gacha_ticket") {
    w.u8(0);
    session.send(w);
    return;
  }
  const picked = pickWeightedShopItem(world.gachaPool, world.shopItems, undefined, world.packageMap);
  const now = Date.now();
  const expireMs = picked.days > 0 ? now + picked.days * 86_400_000 : 0;

  let usedCash = false;
  const reward = world.db.db.transaction(() => {
    const ticket =
      gachaItemId > 0
        ? (world.db.getUnequippedInventoryByItemId(p.character.id, gachaItemId, now) ??
          world.db.getInventoryByItemId(p.character.id, gachaItemId, now))
        : null;
    if (ticket && (isInventoryEquipped(ticket) || isInventoryExpired(ticket, now))) {
      return null;
    }
    const rewardQty = Math.max(1, picked.quantity);
    const neededRewardSlots = world.db.countNewInventorySlotsNeeded(
      p.character.id,
      [{ itemId: picked.itemId, quantity: rewardQty, expireMs }],
      world.stackableItemIds,
    );
    const isValidTicket = Boolean(ticket);
    const freedTicketSlot = isValidTicket && ticket!.quantity <= 1 ? 1 : 0;
    const netDelta =
      freedTicketSlot === 1 &&
      neededRewardSlots === 0 &&
      ticket!.item_id === picked.itemId &&
      world.isConsumableStackable(picked.itemId)
        ? 0
        : neededRewardSlots - freedTicketSlot;
    if (world.db.countInventoryItems(p.character.id) + netDelta > world.config.economy.maxInventoryItems) {
      return null;
    }
    if (ticket) {
      if (!world.db.consumeOneInventoryItem(p.character.id, ticket.uid)) return null;
    } else {
      const cashPrice = world.config.economy.gachaCashPrice;
      if (cashPrice <= 0) return null; // ticket-only mode
      const acc = world.db.getAccountById(p.account.id);
      if (!acc || acc.cash_balance < cashPrice) return null;
      world.db.adjustCash(acc.id, -cashPrice);
      usedCash = true;
    }
    return world.db.addOrStackInventoryItem(
      p.character.id,
      picked.itemId,
      rewardQty,
      expireMs,
      "",
      0xff,
      world.isConsumableStackable(picked.itemId),
    );
  })();
  if (!reward) {
    // sub_58739C L353369: R_u8 == 0 (when gacha dlg open) -> "ErrorBuying" (no trailing bytes!)
    w.u8(0);
    session.send(w);
    return;
  }
  world.syncAccountCache(p.account.id);
  world.syncCharacterCache(p.character.id);
  // sub_58739C L353369: u8 1 = ok (!=0), u32 consumedTicketItemId (sub_6189CD->604ECE), str msg,
  // SmartStream (sub_610661->60C3AB->60C05D single 21-field ShopItem), 4 * (u32 itemId, u32 qty)
  w.u8(1);
  w.u32(gachaItemId > 0 ? gachaItemId : picked.itemId);
  w.str(picked.name);
  w.smartStream(encodeSingleShopItemStream(picked).encoded);
  w.u32(reward.item_id);
  // Emit the won delta quantity (NOT post-merge stack total); sendFullInventory immediately below syncs the merged total.
  w.u32(Math.max(1, picked.quantity));
  for (let i = 1; i < 4; i++) {
    w.u32(0);
    w.u32(0);
  }
  session.send(w);
  sendFullInventory(world, session);
  syncSiblingInventory(world, p.character.id, session);
  handleQueryBalance(world, session);
  if (usedCash) {
    syncCrossServiceShopBalance(world, session, p.account.id, p.character.id, "cash");
  }
}

/** Send S->C 258 (sub_646C3A: u32 cnt, cnt * (u32 itemId, u32 paramA, u32 paramB, str label)). */
function sendBasketList(world: WorldState, session: ClientSession, playerIdx = 0): void {
  const p = session.players[playerIdx];
  const items = p ? world.db.listBasket(p.character.id) : [];
  const w = PacketWriter.withOpcode(258, 3);
  w.u32(items.length);
  for (const it of items) {
    w.u32(it.item_id);
    w.u32(it.param_a);
    w.u32(it.param_b);
    w.str(it.label);
  }
  session.send(w);
}

/** C->S 311, 313, 314, 315, 316, 317, 318, 320, 325: Extended shop / CBasketDlg (驚喜蛋) / GM queries. */
export function handleShopExtQuery(
  world: WorldState,
  session: ClientSession,
  opcode: number,
  r: PacketReader,
): void {
  if (opcode === 311) {
    // CBasketDlg::sub_643199 (L514161) & CGachaponDlg::sub_6471C1 (L517549):
    // empty fire-and-forget dialog-close notification (client immediately invokes vtable[+152]).
    return;
  } else if (opcode === 313) {
    // sub_612C03 (CA.exe.c L471701): u8 playerIdx fire-and-forget notify after local item subType 35 use.
    if (r.remaining >= 1) r.u8();
    return;
  } else if (opcode === 314) {
    // C->S 314 (sub_4C48B5 L175140) sets CUserMap[2572]=1; S->C 256 (sub_4C51BC L175642) clears it!
    if (!session.isAuthenticated || !session.primary) return;
    if (!world.allowQueryBurst(session.primary.account.id)) return;
    sendLobbySelfInfo(world, session);
  } else if (opcode === 315) {
    // CBasketDlg::sub_646201 (L516785, "BasketDlgBreakingEgg"):
    //   C->S 315: u8 playerIdx, u32 basketId, u32 hammerItemId, u32 groupId, u32 eggSlot (5 - remain)
    //   S->C 257 (loc_6469F7 PE disasm): u8 status (0=ErrorBuying 1B; !=0: u32 consumedItemId,
    //             str rewardMsg, SmartStream single ShopItem [sub_610661->60C3AB->60C05D],
    //             u32 totalCnt, max(0, totalCnt-1)*(u32 otherItemId, u32 otherQty))
    const p = session.primary;
    if (!p) return;
    const w = PacketWriter.withOpcode(257, 3);
    if (r.remaining < 17) {
      if (!world.allowWriteBurst(p.account.id)) return;
      w.u8(0); // ErrorBuying (1B exact — never sendEmpty(257) which underflows R_u8 at 0x646A0E!)
      session.send(w);
      return;
    }
    const playerIdx = r.u8();
    r.u32(); // basketId (v14+8)
    const hammerItemId = r.u32(); // hammerItemId (v15+4, checked via sub_6189CD)
    r.u32(); // groupId (*v16)
    r.u32(); // eggSlot (5 - v17)
    const target = session.players[playerIdx];
    if (!world.allowWriteBurst(target ? target.account.id : p.account.id)) return;
    if (!target || world.shopItemMap.get(hammerItemId)?.role !== "egg_hammer") {
      w.u8(0);
      session.send(w);
      return;
    }
    const prize = pickWeightedShopItem(world.eggPool, world.shopItems, undefined, world.packageMap);
    const now = Date.now();
    const expireMs = prize.days > 0 ? now + prize.days * 86_400_000 : 0;
    const ok = world.db.db.transaction((): boolean => {
      const hammerInv =
        world.db.getUnequippedInventoryByItemId(target.character.id, hammerItemId, now) ??
        world.db.getInventoryByItemId(target.character.id, hammerItemId, now);
      if (!hammerInv || isInventoryEquipped(hammerInv) || isInventoryExpired(hammerInv, now)) return false;
      const prizeQty = Math.max(1, prize.quantity);
      const neededPrizeSlots = world.db.countNewInventorySlotsNeeded(
        target.character.id,
        [{ itemId: prize.itemId, quantity: prizeQty, expireMs }],
        world.stackableItemIds,
      );
      const freedHammerSlot = hammerInv.quantity <= 1 ? 1 : 0;
      const netDelta =
        freedHammerSlot === 1 &&
        neededPrizeSlots === 0 &&
        hammerInv.item_id === prize.itemId &&
        world.isConsumableStackable(prize.itemId)
          ? 0
          : neededPrizeSlots - freedHammerSlot;
      if (world.db.countInventoryItems(target.character.id) + netDelta > world.config.economy.maxInventoryItems) {
        return false;
      }
      if (!world.db.consumeOneInventoryItem(target.character.id, hammerInv.uid)) return false;
      world.db.addOrStackInventoryItem(
        target.character.id,
        prize.itemId,
        prizeQty,
        expireMs,
        "",
        0xff,
        world.isConsumableStackable(prize.itemId),
      );
      return true;
    })();
    if (!ok) {
      w.u8(0); // ErrorBuying (player does not hold required hammer item)
      session.send(w);
      return;
    }

    w.u8(1); // status != 0 -> success branch at 0x646AE0
    w.u32(hammerItemId); // 0x646AE2: consumedItemId (passed to sub_6189CD, null-safe at 0x646B9E)
    w.str(prize.name); // 0x646AF0: rewardMsg (R_strNew)
    w.smartStream(encodeSingleShopItemStream(prize).encoded); // 0x646B0D: 21-field ShopItem SmartStream
    w.u32(1); // 0x646B24: totalCnt (dec eax at 0x646B29 -> 0 extra unpicked-egg pairs)
    session.send(w);
    sendFullInventory(world, session);
    syncSiblingInventory(world, target.character.id, session);
  } else if (opcode === 316) {
    // CBasketDlg::sub_6451E1 (L516127, empty request sent on dialog open right before C->S 317)
    // -> S->C 259 (sub_64436D -> sub_644346 sets loaded flag this[52]=1): u32 cnt, cnt*(u32 itemId, u32 qty)
    if (!session.isAuthenticated || !session.primary) return;
    if (!world.allowQueryBurst(session.primary.account.id)) return;
    const w = PacketWriter.withOpcode(259, 3);
    const entries = world.eggPool?.entries ?? [];
    w.u32(entries.length);
    for (const entry of entries) {
      w.u32(entry.item.itemId);
      w.u32(Math.max(1, entry.item.quantity));
    }
    session.send(w);
  } else if (opcode === 317) {
    // CBasketDlg::sub_6451E1 (L516130: u8 playerIdx) -> S->C 258 (sub_646C3A)
    if (!session.isAuthenticated || !session.primary) return;
    if (!world.allowQueryBurst(session.primary.account.id)) return;
    const playerIdx = r.remaining >= 1 ? r.u8() : 0;
    sendBasketList(world, session, playerIdx);
  } else if (opcode === 318) {
    // CBasketDlg::sub_643138 (L514150: u32 itemId, u8 playerIdx; called on ThrowAwayEggs & before first break)
    if (!session.isAuthenticated || !session.primary) return;
    let playerIdx = 0;
    let didMutate = false;
    if (r.remaining >= 4) {
      const itemId = r.u32();
      playerIdx = r.remaining >= 1 ? r.u8() : 0;
      const target = session.players[playerIdx];
      const def = itemId === 0 ? undefined : world.shopItemMap.get(itemId);
      if (target && (itemId === 0 || def) && world.allowMemoBurst(target.account.id)) {
        didMutate = true;
        if (itemId === 0) {
          world.db.clearBasket(target.character.id);
        } else if (def) {
          world.db.addBasketItem(
            target.character.id,
            itemId,
            def.name,
            world.config.economy.maxBasketItems,
          );
        }
      }
    }
    // Non-mutating probes (unknown itemId, truncated packet, or post-allowMemoBurst retries) still read listBasket;
    // cap them with allowQueryBurst without double-charging legitimate allowMemoBurst-governed writes.
    if (!didMutate && !world.allowQueryBurst(session.primary.account.id)) return;
    sendBasketList(world, session, playerIdx);
  } else if (opcode === 320) {
    // sub_57780C (L339787, called from CMyPageDialog tab 9 CGameCardWnd at L364034 when !sub_593B0D()):
    // payload: u8 playerIdx. Reply S->C 261 (u8 1, sub_577CA3 L340110).
    // Preserve non-shop stages ("prepare" / "game" / "square" / "chatting" / "exchange") so opening
    // MyPage inside a waiting room does not corrupt session.stage.
    if (!session.isAuthenticated || !session.primary) return;
    if (!world.allowQueryBurst(session.primary.account.id)) return;
    if (r.remaining >= 1) r.u8();
    if (session.stage === "shop") session.stage = "lobby";
    const w = PacketWriter.withOpcode(261, 3);
    w.u8(1);
    session.send(w);
  } else if (opcode === 325) {
    // CChatStage::sub_4D27EA (L187036, GM privilege bit 2): str selfName, str inputText — safe no-op
    if (r.remaining >= 2) r.str();
    if (r.remaining >= 2) r.str();
  }
}

/** C->S 258 (sub_6186BD L474697): Request packagemap.ini SmartStream -> S->C 66 (direct SmartStream). */
export function handleShopBanner(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const p66 = PacketWriter.withOpcode(66, 3);
  p66.smartStream(world.packageMapStream.encoded);
  session.send(p66);
}

/**
 * Resolve which authenticated player (1P or 2P) on `session` is eligible to use a guild-master
 * consumable (`guild_mark` or `guild_limit`) matching `idOrItemId`.
 * Returns exact CA.exe error code (`24` NotGuildMember, `25` NotGuildMaster, `27` UseInvalidItem)
 * when no local player satisfies all requirements.
 */
function resolveGuildMasterItemUser(
  world: WorldState,
  session: ClientSession,
  idOrItemId: number,
  role: "guild_mark" | "guild_limit",
):
  | {
      ok: true;
      playerIdx: number;
      charId: number;
      guildId: number;
      invUid: number;
      itemId: number;
    }
  | { ok: false; err: 24 | 25 | 27 } {
  let anyMember = false;
  let anyMaster = false;
  const now = Date.now();
  for (let i = 0; i < session.players.length; i++) {
    const pl = session.players[i]!;
    pl.character = world.db.getCharacterById(pl.character.id) ?? pl.character;
    if (pl.character.guild_id <= 0) continue;
    anyMember = true;
    const guild = world.db.getGuildById(pl.character.guild_id);
    if (!guild || guild.master_id !== pl.character.id) continue;
    anyMaster = true;
    const inv =
      world.db.getUnequippedInventoryByItemId(pl.character.id, idOrItemId, now) ??
      world.db.resolveInventoryItem(pl.character.id, idOrItemId, now);
    if (
      inv &&
      world.shopItemMap.get(inv.item_id)?.role === role &&
      !isInventoryEquipped(inv) &&
      !isInventoryExpired(inv, now)
    ) {
      return {
        ok: true,
        playerIdx: i,
        charId: pl.character.id,
        guildId: guild.id,
        invUid: inv.uid,
        itemId: inv.item_id,
      };
    }
  }
  return { ok: false, err: anyMaster ? 27 : anyMember ? 25 : 24 };
}

/**
 * C->S 377 (L454071 + sub_60FFF4: u32 itemId, u32 markCode): Use guild mark item from inventory
 * -> S->C 353 (sub_596A60: u8 err [0=ok, 24=NotGuildMember, 25=NotGuildMaster, 27=UseInvalidItem],
 *    [if 0: u32 itemId (sub_606E15 compares *(entry+0)), u8 playerIdx (0=1P, 1=2P)]).
 */
export function handleUseGuildMarkItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 4) return;
  if (!world.allowWriteBurst(session.primary.account.id)) return;
  const idOrItemId = r.u32();
  const markCode = r.remaining >= 4 ? r.u32() : 0;
  const w = PacketWriter.withOpcode(353, 3);
  const resolved = resolveGuildMasterItemUser(world, session, idOrItemId, "guild_mark");
  if (!resolved.ok) {
    w.u8(resolved.err);
    session.send(w);
    return;
  }
  const updated = world.db.db.transaction((): boolean => {
    const g = world.db.getGuildById(resolved.guildId);
    if (!g || g.master_id !== resolved.charId) return false;
    if (!world.db.consumeOneInventoryItem(resolved.charId, resolved.invUid)) return false;
    world.db.updateGuildMark(resolved.guildId, markCode);
    return true;
  })();
  if (!updated) {
    w.u8(27); // UseInvalidItem
    session.send(w);
    return;
  }

  w.u8(0); // ok -> sub_606E15 removes item_id from playerIdx inventory & pops "GuildMarkChanged"
  w.u32(resolved.itemId);
  w.u8(resolved.playerIdx);
  session.send(w);
  syncSiblingInventory(world, resolved.charId, session);
}

/**
 * C->S 383 (L454064: u32 itemId): Use guild member-limit expansion item from inventory
 * -> S->C 356 (sub_596D8D: u8 err [0=ok, 24=NotGuildMember, 25=NotGuildMaster, 27=UseInvalidItem],
 *    [if 0: u32 itemId (sub_606E15 compares *(entry+0)), u8 playerIdx (0=1P, 1=2P)]).
 */
export function handleUseGuildLimitItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 4) return;
  if (!world.allowWriteBurst(session.primary.account.id)) return;
  const idOrItemId = r.u32();
  const w = PacketWriter.withOpcode(356, 3);
  const resolved = resolveGuildMasterItemUser(world, session, idOrItemId, "guild_limit");
  if (!resolved.ok) {
    w.u8(resolved.err);
    session.send(w);
    return;
  }
  const expandStep = world.config.economy.guildExpandStep;
  const maxMemberLimit = world.config.economy.guildMaxMemberLimit;
  const expandTx = world.db.db.transaction((): boolean => {
    const g = world.db.getGuildById(resolved.guildId);
    if (!g || g.master_id !== resolved.charId || g.member_limit >= maxMemberLimit) return false;
    if (!world.db.consumeOneInventoryItem(resolved.charId, resolved.invUid)) return false;
    const newLimit = world.db.expandGuildMemberLimit(resolved.guildId, expandStep, maxMemberLimit);
    if (newLimit === null) throw new Error("GUILD_LIMIT_MAX");
    return true;
  });
  let expanded = false;
  try {
    expanded = expandTx();
  } catch {
    expanded = false;
  }
  if (!expanded) {
    w.u8(27); // UseInvalidItem (already at max member_limit or item missing)
    session.send(w);
    return;
  }

  w.u8(0); // ok -> sub_606E15 removes item_id from playerIdx inventory & pops "GuildMemberLimitChanged"
  w.u32(resolved.itemId);
  w.u8(resolved.playerIdx);
  session.send(w);
  syncSiblingInventory(world, resolved.charId, session);
}
