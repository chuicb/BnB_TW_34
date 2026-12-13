/**
 * Live Square avatar / title / guild refresh pushes (S->C 335 / 336 / 338).
 *
 * Dispatch-table verified in CA.exe (`CSquareStage::sub_5F0B15` @ 005F0B15 — the Square-stage
 * packet switch):
 *   S->C 335 -> sub_5EAE9D: u16 slot, u8 charId, CSlotAccessoryPacket
 *     - `v3 = sub_722920(a2)` (u16 slot), `v35 = sub_7228C0(a2)` (u8 charId),
 *       `CSlotAccessoryPacket::possible_ctor_or_dtor(v26, a2, v6)` parses the accessory blob,
 *       then rewrites the avatar at `slot` (charId + 12 equip visual sub-slots + 9 string lists).
 *   S->C 336 -> sub_5EDD00: u16 slot, str customTitle, u32 titleStyle
 *     - u16 slot, `sub_7236A0` string (title), `sub_722990` u32 (titleStyle);
 *       `sub_437E70` rewrites the title line at player+264 and `*(u32*)(player+288) = style`, `sub_455014` refreshes.
 *   S->C 338 -> sub_5EDDCB: u16 slot, u32 guildId, str guildName
 *     - u16 slot, `sub_722990` u32 (guildId) at player+120, `sub_7236A0` string (guildName)
 *       copied via `sub_402791`/`sub_5ED355`, `sub_455014` refreshes.
 * (S->C 337 -> sub_5EDDA1 is a different u16 slot + u8 charId packet we do not synthesize.)
 *
 * The join snapshot (S->C 328/330 via writeSquarePlayer) bakes all three at entry time, so without
 * these pushes a player on the Square who changes outfit / title / guild keeps a stale avatar for
 * everyone else until they re-enter. The pushes are sent to every Square session (self included —
 * re-applying the same struct is idempotent) and no-op for characters not currently on the Square.
 */

import { sanitizeTwV34CharId } from "../codec/clientLimits.ts";
import { PacketWriter } from "../codec/packet.ts";
import { buildSlotAccessoryFromInventory, writeSlotAccessory } from "../codec/structs.ts";
import type { WorldState } from "../state/world.ts";

/**
 * Broadcast the appearance (335), title (336) and guild tag (338) refreshes for `charId`
 * to every Square session. No-ops when the character is not on the Square or no rows exist.
 * Returns the number of Square sessions notified per packet type (they are sent together).
 */
export function pushSquareAvatarRefresh(world: WorldState, charId: number, now = Date.now()): number {
  if (!Number.isInteger(charId) || charId <= 0) return 0;
  const holders = [...world.squarePlayers.values()].filter((sp) => sp.charId === charId && !sp.session.closed);
  if (holders.length === 0) return 0;
  const ch = world.db.getCharacterById(charId);
  if (!ch) return 0;
  const safeNow = Number.isFinite(now) ? now : Date.now();
  const guildName = ch.guild_id > 0 ? (world.db.getGuildName(ch.guild_id) ?? "") : "";
  const accessory = buildSlotAccessoryFromInventory(world.db.getEquippedInventory(charId, safeNow), safeNow);
  let notified = 0;
  for (const holder of holders) {
    const selectedChar = sanitizeTwV34CharId(ch.char_id, false, holder.selectedChar);
    holder.selectedChar = selectedChar;
    for (const sp of world.squarePlayers.values()) {
      if (sp.session.closed) continue;
      // S->C 335: appearance
      const p335 = PacketWriter.withOpcode(335, 3);
      p335.u16(holder.slotIdx);
      p335.u8(selectedChar);
      writeSlotAccessory(p335, accessory);
      sp.session.send(p335);
      // S->C 336: title
      const p336 = PacketWriter.withOpcode(336, 3);
      p336.u16(holder.slotIdx);
      p336.str(ch.custom_title);
      p336.u32(ch.title_style >>> 0);
      sp.session.send(p336);
      // S->C 338: guild tag (0 / "" clears it, matching the join snapshot for unguilded players)
      const p338 = PacketWriter.withOpcode(338, 3);
      p338.u16(holder.slotIdx);
      p338.u32(ch.guild_id >>> 0);
      p338.str(guildName);
      sp.session.send(p338);
      notified++;
    }
  }
  return notified;
}
