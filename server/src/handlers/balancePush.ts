/**
 * Push helpers for live balance updates (S->C 281 Lucci / S->C 199 Cash).
 *
 * Extracted from `common.ts` (the kitchen-sink module) so sibling handlers can import the
 * push helpers without pulling in the whole common dependency chain (keeps the graph acyclic).
 */

import { PacketWriter } from "../codec/packet.ts";
import type { ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";

/** Push live `S->C 281` Lucci balance update to any open Shop/Market session belonging to `charId`. */
export function pushShopLucci(
  world: WorldState,
  charId: number,
  balance: number,
  excludeSession?: ClientSession,
): void {
  const shopSess = world.findOnlineOnService(charId, "shop");
  if (!shopSess || shopSess === excludeSession || !world.isActiveGameplaySession(shopSess)) return;
  const p281 = PacketWriter.withOpcode(281, 3);
  p281.u32(balance >>> 0);
  shopSess.send(p281);
}

/** Push live `S->C 199` Cash balance update to any open Shop/Market session belonging to `accountId`. */
export function pushShopCash(
  world: WorldState,
  accountId: number,
  balance: number,
  excludeSession?: ClientSession,
): void {
  const p199 = PacketWriter.withOpcode(199, 3);
  p199.u32(balance >>> 0);
  p199.u8(1);
  for (const s of world.sessions) {
    if (s === excludeSession || s.service !== "shop" || !world.isActiveGameplaySession(s)) continue;
    if (s.players.some((pl) => pl.account.id === accountId)) {
      s.send(p199);
    }
  }
}

