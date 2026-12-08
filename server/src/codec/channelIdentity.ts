import type { ChannelDef } from "../config.ts";

/** sub_65D3FB allocates exactly 1024 channel entries on the client. */
export const MAX_CLIENT_CHANNELS = 1024;

/** CA.exe sub_65D027 maps selection group 18 to 10. */
export function channelWireGroup(channel: ChannelDef): number {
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
