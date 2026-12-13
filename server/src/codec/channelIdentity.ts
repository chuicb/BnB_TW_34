/**
 * Client-facing channel table helpers.
 *
 * The TW v34 client (sub_65D3FB) allocates a fixed 1024-entry channel array; this module
 * advertises the synthetic "Square" entry so the client's sub_65D050 can resolve Square
 * stage routing, and exports the shared entry cap used to fail fast on oversized configs.
 */

import type { ChannelDef } from "../config.ts";
import { MAX_SQUARE_PLAYER_SLOTS } from "./clientLimits.ts";

/** sub_65D3FB allocates exactly 1024 channel entries on the client. */
export const MAX_CLIENT_CHANNELS = 1024;

/** Advertise the existing Square fallback so the client's sub_65D050 can resolve it. */
export function buildClientChannels(channels: ChannelDef[], squarePort: number): ChannelDef[] {
  if (channels.some((ch) => ch.isSquare) || channels.length >= MAX_CLIENT_CHANNELS) return channels;
  const ids = new Set(channels.map((ch) => ch.id));
  let id = 99;
  if (ids.has(id)) {
    id = 65535;
    while (ids.has(id)) id--;
  }
  return [...channels, {
    id, name: "祕密花園", serverGroup: 120, channelType: 120,
    maxUsers: MAX_SQUARE_PLAYER_SLOTS, minLevel: 0, maxLevel: 999, port: squarePort, isSquare: true,
    // No select-server tab slot on purpose: group 120 never matches the client's tab filter
    // (tab lists require remapped group 10 and stored flag4 == 0), so the Square stays hidden from the dialog.
  }];
}

/** CA.exe sub_65D027 maps selection group 18 to 10. */
function channelWireGroup(channel: ChannelDef): number {
  return channel.serverGroup === 18 ? 10 : channel.serverGroup;
}

/** CA.exe sub_65D0AB: ordinal is zero-based among preceding channels with the same wire group. */
export function channelWireIdentity(channels: readonly ChannelDef[], channelId: number): { group: number; ordinal: number } | undefined {
  const counts = new Map<number, number>();
  for (const ch of channels) {
    const group = channelWireGroup(ch);
    const ordinal = counts.get(group) ?? 0;
    if (ch.id === channelId) return { group, ordinal };
    counts.set(group, ordinal + 1);
  }
  return undefined;
}

/** Inverse of the client's sub_65D050 lookup. */
export function findChannelByWireIdentity(channels: readonly ChannelDef[], group: number, ordinal: number): ChannelDef | undefined {
  if (ordinal > 0xffff) return undefined;
  let seen = 0;
  for (const ch of channels) {
    if (channelWireGroup(ch) === group && seen++ === ordinal) return ch;
  }
  return undefined;
}
