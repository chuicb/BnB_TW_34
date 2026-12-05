/**
 * Phase 4: UserMarket (auction house) handlers (C->S 321, 324, 327..333).
 *
 * Every emitted S->C opcode & field width audited directly against CA.exe.c (TW v34):
 *   S->C 281 (sub_5DF121): u32 myLucci
 *   S->C 282 (sub_5DF105): u32 claimableLucci
 *   S->C 283 (sub_5DD7C6): u8 mainCat, u8 subCat, u16 cnt, cnt * MarketItem
 *   S->C 284 (sub_5E08D6): u16 res (0=ok), u32 listingId
 *   S->C 285 (sub_5E0AFE): u16 res (0=ok), u32 listingId
 *   S->C 286 (sub_5DD92F): u16 cnt, cnt * MarketItem
 *   S->C 287 (sub_5E0CBA): u16 res (0=ok), u32 listingId, u32 claimedLucci
 *   S->C 288 (sub_5E0DBC): u16 res (0=ok), u32 listingId, u32 itemUid, raw(8) oleDate
 *   S->C 291 (sub_5DEC81): u32 cnt, cnt * u32 itemId (seller active / restricted list)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import { writeMarketItem } from "../codec/structs.ts";
import { DEFAULT_SHOP_ITEMS, SHOP_ITEM_MAP } from "../data/catalogs.ts";
import type { ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";
import { sendFullInventory } from "./login.ts";

/** C->S 321 / 327: Enter market -> S->C 281 (myLucci) + S->C 282 (claimable) + S->C 291 (active listings). */
export function handleMarketEnter(world: WorldState, session: ClientSession): void {
  const p = session.primary;
  if (!p) return;
  const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
  p.character = fresh;

  const p281 = PacketWriter.withOpcode(281, 3);
  p281.u32(fresh.lucci);
  session.send(p281);

  const claimable = world.db.getClaimableMarketLucci(fresh.id);
  const p282 = PacketWriter.withOpcode(282, 3);
  p282.u32(claimable);
  session.send(p282);

  const myIds = world.db.getSellerActiveListingIds(fresh.id);
  const p291 = PacketWriter.withOpcode(291, 3);
  p291.u32(myIds.length);
  for (const id of myIds) p291.u32(id);
  session.send(p291);
}

/** C->S 328 (L421575: u8 mainCat, u8 subCat, u16 page, u8 sortType): Browse market -> S->C 283. */
export function handleMarketBrowse(world: WorldState, session: ClientSession, r: PacketReader): void {
  const mainCat = r.u8();
  const subCat = r.u8();
  const page = r.u16();
  const sortType = r.remaining >= 1 ? r.u8() : 0;
  const listings = world.db.browseMarket(mainCat, subCat, page, 20, sortType);
  const w = PacketWriter.withOpcode(283, 3);
  w.u8(mainCat);
  w.u8(subCat);
  w.u16(listings.length);
  for (const l of listings) writeMarketItem(w, l);
  session.send(w);
}

/** C->S 329: Create auction listing -> S->C 284 (sub_5E08D6: u16 res, u32 listingId) + S->C 196. */
export function handleMarketList(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  const itemUid = r.u32();
  const price = r.u32();
  const inv = world.db.getInventoryItem(p.character.id, itemUid);
  const def = inv ? SHOP_ITEM_MAP.get(inv.item_id) : undefined;
  const created = world.db.createMarketListing(p.character.id, itemUid, price, def?.category ?? 0, 0);

  const w = PacketWriter.withOpcode(284, 3);
  if (!created) {
    w.u16(1);
    w.u32(0);
    session.send(w);
    return;
  }
  w.u16(0);
  w.u32(created.id);
  session.send(w);
  sendFullInventory(world, session);
}

/** C->S 330: Cancel own listing -> S->C 285 (sub_5E0AFE: u16 res, u32 listingId). */
export function handleMarketCancel(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  const listingId = r.u32();
  const ok = world.db.cancelMarketListing(p.character.id, listingId);
  const w = PacketWriter.withOpcode(285, 3);
  w.u16(ok ? 0 : 1);
  w.u32(listingId);
  session.send(w);
  if (ok) sendFullInventory(world, session);
}

/** C->S 331 (L420132: str keyword, u16 page, u8 sortType): Search market -> S->C 286. */
export function handleMarketSearch(world: WorldState, session: ClientSession, r: PacketReader): void {
  const keyword = r.str().trim().toLowerCase();
  const page = r.remaining >= 2 ? r.u16() : 0;
  const sortType = r.remaining >= 1 ? r.u8() : 0;
  const matchingItemIds = DEFAULT_SHOP_ITEMS.filter((it) => it.name.toLowerCase().includes(keyword)).map(
    (it) => it.itemId,
  );
  const listings = world.db.searchMarket(keyword, matchingItemIds, page, 20, sortType);
  const w = PacketWriter.withOpcode(286, 3);
  w.u16(listings.length);
  for (const l of listings) writeMarketItem(w, l);
  session.send(w);
}

/** C->S 332: Claim market sale proceeds -> S->C 287 (sub_5E0CBA: u16 res, u32 listingId, u32 claimedLucci) + S->C 281. */
export function handleMarketClaim(world: WorldState, session: ClientSession, r: PacketReader): void {
  const playerIdx = r.u8();
  const listingId = r.u32();
  const p = session.players[playerIdx] ?? session.primary;
  if (!p) return;
  const { claimed } = world.db.claimMarketProceeds(p.character.id, listingId);
  const ch = world.db.getCharacterById(p.character.id)!;
  p.character = ch;

  const w = PacketWriter.withOpcode(287, 3);
  w.u16(claimed > 0 ? 0 : 1);
  w.u32(listingId);
  w.u32(claimed);
  session.send(w);

  const p281 = PacketWriter.withOpcode(281, 3);
  p281.u32(ch.lucci);
  session.send(p281);
}

/** C->S 333: Buy a market listing -> S->C 288 (sub_5E0DBC: u16 res, u32 listingId, u32 itemUid, raw(8) oleDate). */
export function handleMarketBuy(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  const listingId = r.u32();
  const res = world.db.buyMarketListing(p.character.id, listingId);
  const w = PacketWriter.withOpcode(288, 3);
  if (!res.ok) {
    w.u16(res.code);
    w.u32(listingId);
    w.u32(0);
    w.oleDate(0);
    session.send(w);
    return;
  }
  p.character.lucci = res.buyerLucci;
  w.u16(0);
  w.u32(listingId);
  w.u32(res.item.uid);
  w.oleDate(res.item.expire_ms);
  session.send(w);

  const p281 = PacketWriter.withOpcode(281, 3);
  p281.u32(res.buyerLucci);
  session.send(p281);
  sendFullInventory(world, session);
}
