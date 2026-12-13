/**
 * Shared S->C full-state push helpers (inventory / macros / lobby self-info).
 *
 * Extracted from `login.ts` so non-login handlers (common/market/shop/game/room) can push
 * state refreshes without importing the login module (keeps the handlers import graph acyclic).
 */

import { writeInventoryItem, writeUserSummary } from "../codec/structs.ts";
import { PacketWriter } from "../codec/packet.ts";
import { sanitizeTwV34CharId } from "../codec/clientLimits.ts";
import { MAX_RX_PACKET_LEN } from "../crypto/framing.ts";
import type { ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";

/**
 * S->C 196 (sub_619550): u8 playerCnt, playerCnt * (u32 itemCnt, InventoryItem[]).
 * Filters out already-expired timed items so they neither waste packet budget nor show ghost rows.
 * Note: CA.exe S->C 191 (sub_6196DC) only updates existing UIDs via sub_604ECE and cannot insert new items,
 * so multi-packet chunking cannot append overflow items; log a warning if an extreme inventory still truncates.
 */
export function sendFullInventory(world: WorldState, session: ClientSession): void {
  const now = Date.now();
  const p196 = PacketWriter.withOpcode(196, 3);
  p196.u8(session.players.length);
  const perPlayerBudget = Math.floor((MAX_RX_PACKET_LEN - 256) / Math.max(1, session.players.length));
  for (const p of session.players) {
    const all = world.db.getInventory(p.character.id, { excludeExpired: true, now });
    // Guard against exceeding CA.exe MAX_RX_PACKET_LEN (131,070 B) on huge inventories.
    const fitted: typeof all = [];
    let used = 4;
    for (const it of all) {
      const est = 24 + Buffer.byteLength(it.custom_text, "utf8") * 2;
      if (used + est > perPlayerBudget) break;
      fitted.push(it);
      used += est;
    }
    if (fitted.length < all.length) {
      world.logger.warn("inventory.truncated", {
        charId: p.character.id,
        total: all.length,
        sent: fitted.length,
        perPlayerBudget,
      });
    }
    p196.u32(fitted.length);
    for (const it of fitted) {
      writeInventoryItem(p196, it, now);
    }
  }
  session.send(p196);
}

/** Push `S->C 196` full inventory refresh to any live sibling `channel`/`shop` session carrying `charId`. */
export function syncSiblingInventory(
  world: WorldState,
  charId: number,
  excludeSession?: ClientSession,
): void {
  const sent = new Set<ClientSession>();
  for (const svc of ["channel", "shop"] as const) {
    const live = world.findOnlineOnService(charId, svc);
    if (live && live !== excludeSession && !live.closed && world.isActiveGameplaySession(live) && !sent.has(live)) {
      sent.add(live);
      sendFullInventory(world, live);
    }
  }
}

/** S->C 198 (sub_61B9DB): u8 playerCnt, playerCnt * 8 * (u32 itemId, str text). */
export function sendFullMacros(world: WorldState, session: ClientSession): void {
  const p198 = PacketWriter.withOpcode(198, 3);
  p198.u8(session.players.length);
  for (const p of session.players) {
    const macros = world.db.getMacros(p.character.id);
    for (let i = 0; i < 8; i++) {
      const m = macros[i]!;
      p198.u32(m.item_id);
      p198.str(m.text);
    }
  }
  session.send(p198);
}

/** Push `S->C 198` quick-voice macros refresh to any live sibling `channel`/`shop` session carrying `charId`. */
export function syncSiblingMacros(
  world: WorldState,
  charId: number,
  excludeSession?: ClientSession,
): void {
  const sent = new Set<ClientSession>();
  for (const svc of ["channel", "shop"] as const) {
    const live = world.findOnlineOnService(charId, svc);
    if (live && live !== excludeSession && !live.closed && world.isActiveGameplaySession(live) && !sent.has(live)) {
      sent.add(live);
      sendFullMacros(world, live);
    }
  }
}

/** S->C 256 (sub_4C51BC L175599): lobby self UserSummary card(s) — clears CUserMap[2572]=0 on C->S 314! */
export function sendLobbySelfInfo(world: WorldState, session: ClientSession): void {
  if (session.players.length === 0) return;
  const getGuildNameCached = world.db.createGuildNameLookup();
  const w = PacketWriter.withOpcode(256, 3);
  for (const p of session.players) {
    const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
    p.character = fresh;
    w.u8(1); // present
    writeUserSummary(w, fresh, getGuildNameCached(fresh.guild_id), session.channelType);
    w.u32(fresh.lucci);
    w.u8(sanitizeTwV34CharId(fresh.char_id, true, 0));
  }
  session.send(w);
}

