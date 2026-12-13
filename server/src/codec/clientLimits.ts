/**
 * TW v34 fixed client-side bounds, wire constants and id domains.
 *
 * Pure leaf module (no project imports): shared by handlers, codecs and the pack audit tools
 * so no dependency on handler modules is needed for these constants.
 */

/**
 * TW v34 Square allocates 220 player/appearance entries. Map NPCs start at slot 210
 * (`CA.exe.c` sub_5F78A6), while the existing server reserves slot 0. Keep player
 * slots in 1..209 to avoid both NPC collisions and unchecked client array indexing.
 */
export const MAX_SQUARE_PLAYER_SLOTS = 209;

/**
 * All configured Square channels share one plaza. Its effective account capacity is
 * the strictest configured max, capped at the safe slot count; without a Square
 * channel entry the direct/redirect fallback still has the same hard ceiling.
 */
export function effectiveSquareCapacity(channels: readonly { isSquare?: boolean; maxUsers: number }[]): number {
  let capacity = MAX_SQUARE_PLAYER_SLOTS;
  for (const ch of channels) {
    if (!ch.isSquare) continue;
    const configured = Number.isFinite(ch.maxUsers) ? Math.max(0, Math.trunc(ch.maxUsers)) : 0;
    capacity = Math.min(capacity, configured);
  }
  return capacity;
}

/** Fixed element count in `CA.exe` `CBomberAttr` (`dword_8D181C`, stride 412 B; `CA.exe.c:522522, 522557, 522646`).
 * Also enforced at parse time as `MAX_BOMBER_ATTR_ENTRIES` in `crypto/packArchive.ts`. */
export const TW_V34_BOMBER_ATTR_COUNT = 32;

/** Random character selection sentinel in TW v34 (`sub_676B16`, `CA.exe.c:560532`). */
const TW_V34_RANDOM_CHAR_ID = 12;

/**
 * True when `charId` maps to one of the 16 populated official TW v34 `Fx:Attr/BomberAttr` slots
 * (`sub_64CDAC`, `CA.exe.c:522725..522778`): `0..10` (`Character/C00..C10`, tiers 0..2) and
 * `20..24` (`Character/N01..N05`, tier 3).
 *
 * `CBomberAttr` constructor (`CA.exe.c:522633`) and loader (`L522713`) do NOT zero-initialize the
 * `char[64]` path buffers (`+92/+156/+220/+284/+348`) of unloaded entries (`11..19`, `25..31`), and
 * indices `>= 32` read past the 32-element array (`+13,276`..`+105,408` B).
 */
export function isLoadedTwV34BomberCharId(charId: number): boolean {
  return Number.isInteger(charId) && ((charId >= 0 && charId <= 10) || (charId >= 20 && charId <= 24));
}

/** True when `charId` is either a loaded TW v34 `CBomberAttr` entry (`0..10`, `20..24`) or the random sentinel `12`. */
export function isValidTwV34SelectedCharId(charId: number): boolean {
  return isLoadedTwV34BomberCharId(charId) || charId === TW_V34_RANDOM_CHAR_ID;
}

/**
 * Sanitize a wire or persisted character ID (`& 0x3f` bitfield in `makeSlotState3`):
 * keeps populated `0..10` / `20..24` (and `12` when `allowRandom`), falling back to `fallback` (default `0`, `C00`)
 * for unloaded (`11, 13..19, 25..31`) or OOB (`32..63`) values while preserving high-bit masking (e.g. `0xc5 -> 5`).
 */
export function sanitizeTwV34CharId(raw: number, allowRandom = true, fallback = 0): number {
  const masked = (Number.isFinite(raw) ? Math.trunc(raw) : fallback) & 0x3f;
  if (isLoadedTwV34BomberCharId(masked)) return masked;
  if (allowRandom && masked === TW_V34_RANDOM_CHAR_ID) return masked;
  return fallback;
}

/** Populated item count in official TW v34 `Fx:Attr/ItemAttr` (`CItemResourceMan` allocates 256 slots; `116..255` uninitialized). */
export const TW_V34_ITEM_ATTR_COUNT = 116;

/** Active dropped-item object slot count in `CA.exe` `CItemBoxMan::sub_60879C` (`CA.exe.c:460116`: `a2 <= 0xF9`, i.e. `0..249`). */
export const TW_V34_ITEM_BOX_COUNT = 250;

/**
 * Returns true when `itemId` has `CItemAttr[itemId].attrs[2]` (`+192`) equal to `97` (`Treasure*`: `50..54`)
 * or `99` (`Lucci*`: `37..47`) in official TW v34 `Fx:Attr/ItemAttr` (`116` drops).
 * Both `S->C 144` (`sub_519D37`, `CA.exe.c:249807`) and `S->C 341` (`sub_5E98A9`, `CA.exe.c:431331`)
 * unconditionally read 6 trailing bytes `(u8 coinMult, u8 bonusFlag, u32 bonusVal)` for these 16 items.
 */
export function isTwV34CoinRewardItem(itemId: number): boolean {
  return (itemId >= 37 && itemId <= 47) || (itemId >= 50 && itemId <= 54);
}
