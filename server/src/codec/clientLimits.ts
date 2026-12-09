/** Client-side bounds that also constrain server-generated Square state. */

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
