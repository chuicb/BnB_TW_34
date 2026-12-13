/**
 * Phase 4: UserMarket (auction house) handlers (C->S 321, 324, 327..333).
 *
 * Every emitted S->C opcode & field width audited directly against CA.exe.c (TW v34):
 *   S->C 281 (sub_5DF121): u32 myLucci (`this+23660`)
 *   S->C 282 (sub_5DF105): u32 claimableLucci (`this+23657`)
 *   S->C 283 (sub_5DD7C6): u8 mainCat, u8 subCat, u16 cnt, cnt * MarketItem
 *   S->C 284 (sub_5E08D6): i16 res (0=ok; sub_5DFE6D neg codes), u32 itemId (sub_604DAE + sub_61C8CF)
 *   S->C 285 (sub_5E0AFE): i16 res (0=ok; -21=InvalidSellingItem), u32 itemId (sub_604DAE + sub_61C8CF)
 *   S->C 286 (sub_5DD92F): u16 cnt, cnt * MarketItem
 *   S->C 287 (sub_5E0CBA): i16 res (0=ok; -32=InsufficientLucci), u32 newPlayerLucci, u32 remainMarketLucci
 *   S->C 288 (sub_5E0DBC): i16 res (0=ok; -41/-43/-45), u32 itemId, u32 newBuyerLucci, raw(8) oleDate
 *   S->C 289 (sub_4EA99E / sub_589C86): str nick, u32 cnt, cnt * u32 itemId (`UMItemExpired1`/`UMItemExpired2`)
 *   S->C 290 (sub_589F59): str sellerNick, u32 cnt, cnt * (u32 itemId, u32 price) (`UMItemSold1`)
 *   S->C 291 (sub_5DEC81): u32 cnt, cnt * u32 itemId (dynamic catalog +168=1 marketable override list)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import { writeMarketItem } from "../codec/structs.ts";
import { itemCategoryToMarketTab } from "../data/catalogs.ts";
import { isInventoryEquipped, isInventoryExpired } from "../db/database.ts";
import type { ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";
import { pushShopLucci } from "./balancePush.ts";
import { sendFullInventory, syncSiblingInventory } from "./inventorySync.ts";
import { isTitleTicketDef, syncCharacterCustomTitle, syncOnlineCharacterInventory } from "./shop.ts";
import { stripControlChars } from "../util/text.ts";

/**
 * Emit `S->C 289` to every online session of each seller whose expired auction listings were
 * reclaimed (`str nick, u32 cnt, cnt * u32 itemId` — docs/packets/06 & 07; both entries
 * 0x0121). The client dispatches 289 on every gameplay stage:
 *   - default stage (CStage::sub_4E1393 `case 0x121`) -> sub_4EA99E
 *   - CShopStageNew::sub_58BD9E (v3-289 == 0) -> sub_589C86
 *   - CUserMarketStage (v3-289 == 0) -> sub_589C86
 * Both client handlers walk the packet, look the seller up by `str nick`, clear the per-item
 * "listed in auction" flag (`entry[+188] = 0`, sub_436822) on the caller's own inventory rows,
 * and show a localized toast from csysstr.ssd:
 *   cnt <= 5: UMItemExpired1 = "%s 拍賣中的\n<itemName>[<qty>] ... 道具的\n期限已滿."
 *   cnt >  5: UMItemExpired2 = "%s 拍賣中的道具\n%d 個期限已滿."
 * One u32 per expired listing (an auction listing is a single item row, even for stacks).
 * The nick is the seller's current nickname — the client resolves the character by it.
 */
export function sendMarketExpiryNotice(
  world: WorldState,
  itemsBySeller: ReadonlyMap<number, number[]>,
): number {
  if (itemsBySeller.size === 0) return 0;
  let notified = 0;
  for (const [sellerId, itemIds] of itemsBySeller) {
    const ownIds = itemIds.filter((id) => Number.isInteger(id) && id > 0);
    if (ownIds.length === 0) continue;
    const seller = world.db.getCharacterById(sellerId);
    const nick = seller?.nickname ?? "";
    for (const s of world.sessions) {
      if (s.closed || !s.isAuthenticated) continue;
      if (!s.players.some((pl) => pl.character.id === sellerId)) continue;
      const w = PacketWriter.withOpcode(289, 3);
      w.str(nick);
      w.u32(ownIds.length);
      for (const id of ownIds) w.u32(id);
      s.send(w);
      notified++;
    }
  }
  return notified;
}

/**
 * Reclaim expired UserMarket listings across ALL sellers and push live `S->C 196` inventory
 * snapshots to every online seller whose expired listing was returned to inventory.
 * Also mirrors CA.exe's UMItemExpired1/2 toast delivery (S->C 289) to every online session of the seller.
 */
function reclaimAndSyncExpiredMarket(
  world: WorldState,
  now = Date.now(),
  excludeSession?: ClientSession,
): number {
  const { count, sellerIds, itemsBySeller } = world.db.reclaimExpiredMarketListingsDetailed(
    now,
    world.stackableItemIds,
  );
  if (sellerIds.length > 0) {
    for (const sellerId of sellerIds) {
      syncOnlineCharacterInventory(world, sellerId, excludeSession);
    }
    sendMarketExpiryNotice(world, itemsBySeller);
  }
  return count;
}

/** C->S 321 / 327: Enter market -> S->C 281 (myLucci) + S->C 282 (claimable) + S->C 291 (active listings). */
export function handleMarketEnter(world: WorldState, session: ClientSession): void {
  const p = session.primary;
  if (!p) return;
  if (!world.allowQueryBurst(p.account.id)) return;
  const now = Date.now();
  const { count: reclaimed, sellerIds, itemsBySeller } = world.db.reclaimExpiredMarketListingsDetailed(
    now,
    world.stackableItemIds,
  );
  const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
  p.character = fresh;

  const p281 = PacketWriter.withOpcode(281, 3);
  p281.u32(fresh.lucci);
  session.send(p281);

  const claimable = world.db.getClaimableMarketLucci(fresh.id);
  const p282 = PacketWriter.withOpcode(282, 3);
  p282.u32(claimable);
  session.send(p282);

  // S->C 291 (sub_5DEC81): u32 cnt, cnt * u32 itemId -> calls sub_61CC71(catalog, itemId, 1)
  // to dynamically mark catalog items marketable (+168=1) and clears *(catalog+8)=0.
  // Never emit DB market_listings.id here! SC 64 already sets +168 per item.
  const p291 = PacketWriter.withOpcode(291, 3);
  p291.u32(0);
  session.send(p291);

  if (reclaimed > 0) {
    const callerAffected = session.players.some((pl) => sellerIds.includes(pl.character.id));
    if (callerAffected) {
      sendFullInventory(world, session);
    }
    for (const sellerId of sellerIds) {
      syncOnlineCharacterInventory(world, sellerId, callerAffected ? session : undefined);
    }
    sendMarketExpiryNotice(world, itemsBySeller);
  }
}

/** C->S 328 (L421575: u8 mainCat, u8 subCat, u16 page, u8 sortType): Browse market -> S->C 283. */
export function handleMarketBrowse(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 4) return;
  if (!world.allowQueryBurst(p.account.id)) return;
  const mainCat = r.u8();
  const subCat = r.u8();
  const page = r.u16();
  const sortType = r.remaining >= 1 ? r.u8() : 0;
  const now = Date.now();
  reclaimAndSyncExpiredMarket(world, now);
  const listings = world.db.browseMarket(mainCat, subCat, page, 20, sortType, world.stackableItemIds);
  const w = PacketWriter.withOpcode(283, 3);
  w.u8(mainCat);
  w.u8(subCat);
  w.u16(listings.length);
  for (const l of listings) writeMarketItem(w, l, now);
  session.send(w);
}

/** C->S 329 (sub_5E2669: u32 itemId, u32 price): Create auction listing -> S->C 284 (sub_5E08D6: u16 res, u32 itemId) + S->C 196. */
export function handleMarketList(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 8) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const idOrItemId = r.u32();
  const price = r.u32();
  const w = PacketWriter.withOpcode(284, 3);
  if (price <= 0) {
    w.u16(-10 & 0xffff); // sub_5DFE6D: UMErrInvalidPrice
    w.u32(0);
    session.send(w);
    return;
  }
  const now = Date.now();
  reclaimAndSyncExpiredMarket(world, now);
  let owner = p;
  let inv =
    world.db.getUnequippedInventoryByItemId(p.character.id, idOrItemId, now) ??
    world.db.resolveInventoryItem(p.character.id, idOrItemId, now);
  // Allow 2P listing strictly by globally unique non-catalog inventory.uid (never crosses on catalog item_id).
  if (!inv && idOrItemId > 0 && !world.shopItemMap.has(idOrItemId)) {
    for (let i = 1; i < session.players.length; i++) {
      const pl = session.players[i]!;
      const byUid = world.db.getInventoryItem(pl.character.id, idOrItemId);
      if (byUid) {
        owner = pl;
        inv = byUid;
        break;
      }
    }
  }
  const def = inv ? world.shopItemMap.get(inv.item_id) : undefined;
  // Default-deny unknown, equipped, expired, or non-marketable items on UserMarket.
  if (!inv || !def || !def.marketable || isInventoryEquipped(inv) || isInventoryExpired(inv, now)) {
    w.u16(-14 & 0xffff); // sub_5DFE6D: UMErrInvalidItem
    w.u32(0);
    session.send(w);
    return;
  }
  const tab = itemCategoryToMarketTab(def.category);
  const created = world.db.createMarketListing(
    owner.character.id,
    inv.uid,
    price,
    tab.mainCat,
    tab.subCat,
    world.config.economy.marketListingDays,
    world.stackableItemIds,
    world.config.economy.maxActiveMarketListings,
  );
  if (!created) {
    w.u16(-14 & 0xffff); // sub_5DFE6D: UMErrInvalidItem
    w.u32(0);
    session.send(w);
    return;
  }
  if (isTitleTicketDef(def)) {
    syncCharacterCustomTitle(world, owner.character.id, now);
  }
  w.u16(0);
  w.u32(created.item_id); // sub_5E08D6: passed to sub_604DAE(inv, v18) & sub_61C8CF(catalog, v18)
  session.send(w);
  sendFullInventory(world, session);
  syncSiblingInventory(world, owner.character.id, session);
}

/** C->S 330 (sub_5DB948: u32 listingId): Cancel own listing -> S->C 285 (sub_5E0AFE: u16 res, u32 itemId). */
export function handleMarketCancel(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 4) return;
  if (!world.allowWriteBurst(session.primary.account.id)) return;
  reclaimAndSyncExpiredMarket(world, Date.now());
  const listingOrItemId = r.u32();
  // Prefer exact primary-key listing.id across ALL local players (1P/2P) before falling back to item_id,
  // so 1P holding item_id === 2P's listing.id never cancels the wrong player's listing.
  let cancelled: { ok: boolean; itemId: number } = { ok: false, itemId: 0 };
  let cancelledCharId = 0;
  for (const allowFallback of [false, true]) {
    for (const pl of session.players) {
      const attempt = world.db.cancelMarketListing(
        pl.character.id,
        listingOrItemId,
        allowFallback,
        world.stackableItemIds,
      );
      if (attempt.ok) {
        cancelled = attempt;
        cancelledCharId = pl.character.id;
        break;
      }
    }
    if (cancelled.ok) break;
  }
  const w = PacketWriter.withOpcode(285, 3);
  w.u16(cancelled.ok ? 0 : -21 & 0xffff); // sub_5DFE6D: -21 = UMErrInvalidSellingItem
  w.u32(cancelled.ok ? cancelled.itemId : 0); // sub_5E0AFE: passed to sub_604DAE & sub_61C8CF
  session.send(w);
  if (cancelled.ok) {
    sendFullInventory(world, session);
    if (cancelledCharId > 0) syncSiblingInventory(world, cancelledCharId, session);
  }
}

/** C->S 331 (L420132: str keyword, u16 page, u8 sortType): Search market -> S->C 286. */
export function handleMarketSearch(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 2) return;
  if (!world.allowQueryBurst(p.account.id)) return;
  // Preserve raw case for SQLite searchMarket (ASCII-only LOWER() matches CP950 fullwidth `Ａ`/`ａ`
  // distinctly instead of folding uppercase fullwidth seller nicknames to zero results / wrong seller).
  const rawKeyword = stripControlChars(r.str()).trim().slice(0, 64);
  const page = r.remaining >= 2 ? r.u16() : 0;
  const sortType = r.remaining >= 1 ? r.u8() : 0;
  const matchingItemIds =
    rawKeyword.length > 0
      ? (() => {
          const itemKeyword = rawKeyword.toLowerCase();
          return world.shopItems.filter((it) => it.name.toLowerCase().includes(itemKeyword)).map((it) => it.itemId);
        })()
      : [];
  const now = Date.now();
  reclaimAndSyncExpiredMarket(world, now);
  const listings = world.db.searchMarket(rawKeyword, matchingItemIds, page, 20, sortType, world.stackableItemIds);
  const w = PacketWriter.withOpcode(286, 3);
  w.u16(listings.length);
  for (const l of listings) writeMarketItem(w, l, now);
  session.send(w);
}

/**
 * C->S 332 (sub_5DF3EA L422964: u8 playerIdx, u32 withdrawAmount):
 * Claim/withdraw market sale proceeds -> S->C 287 (sub_5E0CBA: u16 res, u32 newPlayerLucci, u32 remainMarketLucci)
 * + S->C 281 + S->C 282.
 */
export function handleMarketClaim(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 5) return;
  const playerIdx = r.u8();
  const amountOrListingId = r.u32();
  const p = session.players[playerIdx];
  if (!p) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const { claimed, remaining } = world.db.claimMarketProceeds(p.character.id, amountOrListingId);
  const ch = world.syncCharacterCache(p.character.id) ?? p.character;
  p.character = ch;

  const w = PacketWriter.withOpcode(287, 3);
  w.u16(claimed > 0 ? 0 : -32 & 0xffff); // sub_5DFE6D: -32 = UMErrInsufficientLucci
  w.u32(ch.lucci); // sub_5E0CBA L424100: sub_58441F(this, v9) sets player wallet Lucci!
  w.u32(remaining); // sub_5E0CBA L424101: sets this+23657 remaining claimable market Lucci!
  session.send(w);

  const p281 = PacketWriter.withOpcode(281, 3);
  p281.u32(ch.lucci);
  session.send(p281);

  const p282 = PacketWriter.withOpcode(282, 3);
  p282.u32(remaining);
  session.send(p282);

  if (session.service !== "shop" && claimed > 0) {
    pushShopLucci(world, p.character.id, ch.lucci, session);
    const otherShop = world.findOnlineOnService(p.character.id, "shop");
    if (otherShop && otherShop !== session && world.isActiveGameplaySession(otherShop)) {
      const s282 = PacketWriter.withOpcode(282, 3);
      s282.u32(remaining);
      otherShop.send(s282);
    }
  }
}

/**
 * C->S 333 (sub_5E491F: u32 listingId): Buy a market listing
 * -> S->C 288 (sub_5E0DBC: u16 res, u32 itemId, u32 newBuyerLucci, raw(8) oleDate).
 * Also pushes S->C 290 (sub_589F59 `UMItemSold1`: str sellerNick, u32 1, u32 itemId, u32 price)
 * + updated S->C 282 to the seller if online on the Shop/Market TCP service.
 */
export function handleMarketBuy(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 4) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  reclaimAndSyncExpiredMarket(world, Date.now());
  const listingId = r.u32();
  const res = world.db.buyMarketListing(
    p.character.id,
    listingId,
    world.config.economy.marketTaxBps,
    world.config.economy.maxInventoryItems,
    world.stackableItemIds,
  );
  const w = PacketWriter.withOpcode(288, 3);
  if (!res.ok) {
    const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
    p.character = fresh;
    w.u16(res.code & 0xffff); // signed i16 for sub_5DFE6D (-45=SoldOut, -41=InvalidSeller, -43=NotEnoughLucci)
    w.u32(0);
    w.u32(fresh.lucci);
    w.oleDate(0);
    session.send(w);
    return;
  }
  world.metrics.marketTrades++;
  world.metrics.marketTaxCollectedLucci += res.tax;
  world.syncCharacterCache(p.character.id);
  p.character.lucci = res.buyerLucci;
  w.u16(0);
  w.u32(res.listing.item_id); // sub_5E0DBC L424180: sub_61C8CF(catalog, v25) item catalog lookup!
  w.u32(res.buyerLucci); // sub_5E0DBC L424225: sub_58441F(this, v23) updates buyer wallet Lucci!
  w.oleDate(res.item.expire_ms);
  session.send(w);

  const p281 = PacketWriter.withOpcode(281, 3);
  p281.u32(res.buyerLucci);
  session.send(p281);
  sendFullInventory(world, session);
  syncSiblingInventory(world, p.character.id, session);
  if (session.service !== "shop") {
    pushShopLucci(world, p.character.id, res.buyerLucci, session);
  }

  // Live seller notification on Shop/Market stage (only CShopStageNew & CUserMarketStage handle SC 290)
  const sellerShop = world.findOnlineOnService(res.listing.seller_id, "shop");
  if (sellerShop && world.isActiveGameplaySession(sellerShop)) {
    const p290 = PacketWriter.withOpcode(290, 3);
    p290.str(res.listing.seller_name);
    p290.u32(1);
    p290.u32(res.listing.item_id);
    p290.u32(res.netProceeds);
    sellerShop.send(p290);

    const p282 = PacketWriter.withOpcode(282, 3);
    p282.u32(world.db.getClaimableMarketLucci(res.listing.seller_id));
    sellerShop.send(p282);
  }
}
