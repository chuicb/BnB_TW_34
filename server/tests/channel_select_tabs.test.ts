/**
 * Regression tests for the select-server dialog channel visibility (S->C 10 SmartStream).
 *
 * Bug report (2026-12-13): the select-server window rendered all channel cells empty
 * ("沒有頻道可選擇") in every tab. Root cause: the TW v34 client only lists a channel in tab `t`
 * when stored `subIdx == t` (CA.exe sub_5D7483 == current tab), stored flag4 == 0, and the
 * remapped selection group (sub_65D027, stored 18 -> wire 10) equals 10. The server sent
 * subIdx = i % 5 with serverGroup = 0, so no channel ever matched a tab.
 *
 * Bug report (2026-12-13, second): entering any default channel popped
 * "只有屬於同一個頻道才能進入喔！" (MustMatchCommunity). Root cause: the client stores the u16 at
 * wire position 5 (S->C 10) as CChannelInfo+73748 — the community restriction read by the entry
 * gate sub_4C1457 — while the server sent maxUsers there (500/300 != 0 and != player community).
 * The u16 at wire position 2 is the channel capacity (CChannelInfo+36884): it feeds the occupancy
 * bars and the TooManyUser gate, so sending the internal channel id there grayed cells. Fix:
 * position 2 = capacity (`maxUsers`/square capacity), position 5 = `community` (default 0 = anyone).
 *
 * These tests encode with encodeChannelListStream() and replay the client's filter rules to
 * prove the default channel set is visible in the expected tabs (and the Square fallback
 * stays hidden), plus guard the per-field invariants the client relies on.
 */
import { describe, expect, test } from "bun:test";
import {
  buildClientChannels,
  channelWireIdentity,
  findChannelByWireIdentity,
} from "../src/codec/channelIdentity.ts";
import { MAX_SQUARE_PLAYER_SLOTS } from "../src/codec/clientLimits.ts";
import {
  DEFAULT_CHANNEL_TAB_SLOT,
  encodeChannelListStream,
} from "../src/data/catalogs.ts";
import { decodeSmartStream, SmartStreamReader } from "../src/codec/smartStream.ts";
import { loadConfig, type ChannelDef } from "../src/config.ts";
import { parseExternalConfigJson } from "../src/data/externalConfig.ts";

interface DecodedChannelEntry {
  name: string;
  capacity: number;
  channelType: number;
  selectionGroup: number;
  community: number;
  subTypeA: number;
  subIdx: number;
  flag1: number;
  flag2: number;
  minLevel: number;
  maxLevel: number;
  flag3: number;
  flag4: number;
}

function decodeChannelStream(channels: ChannelDef[]): DecodedChannelEntry[] {
  const enc = encodeChannelListStream(channels);
  const { raw } = decodeSmartStream(enc.bytes);
  const r = new SmartStreamReader(raw);
  const count = r.u16();
  const out: DecodedChannelEntry[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      name: r.str(),
      capacity: r.u16(),
      channelType: r.u8(),
      selectionGroup: r.u8(),
      community: r.u16(),
      subTypeA: r.u8(),
      subIdx: r.u8(),
      flag1: r.u8(),
      flag2: r.u8(),
      minLevel: r.u16(),
      maxLevel: r.u16(),
      flag3: r.u8(),
      flag4: r.u8(),
    });
  }
  expect(r.remaining).toBe(0);
  return out;
}

/** CA.exe sub_65D027: stored 18 is treated as 10 everywhere on the wire. */
function wireGroup(stored: number): number {
  return stored === 18 ? 10 : stored;
}

/**
 * Replay the CA.exe tab filter (sub_5D8B42): only channels in the given tab are listed.
 * Tab count on TW v34 is 4 (HasFlag(8)) unless configured otherwise.
 */
function channelsInTab(entries: readonly DecodedChannelEntry[], tab: number): DecodedChannelEntry[] {
  return entries.filter(
    (e) => wireGroup(e.selectionGroup) === 10 && e.subIdx === tab && e.flag4 === 0,
  );
}

describe("S->C 10 select-server tab visibility (TW v34)", () => {
  test("default config: every non-Square channel is listed in exactly one of the 4 tabs", () => {
    const cfg = loadConfig({ metricsPort: -1, dbPath: ":memory:", assetsDir: "" });
    const clientChannels = buildClientChannels(cfg.channels, cfg.squarePort);
    const entries = decodeChannelStream(clientChannels);

    const tabs: DecodedChannelEntry[][] = [0, 1, 2, 3].map((t) => channelsInTab(entries, t));
    const nonSquare = entries.filter((e) => e.channelType !== 120);
    const listed = tabs.flat();
    expect(listed.length).toBe(nonSquare.length); // no invisible channels (the reported bug)
    for (const entry of nonSquare) {
      // enterable: stored group must be 18 so the cell never renders disabled
      expect(entry.selectionGroup).toBe(18);
      expect(entry.flag4).toBe(0);
      expect(entry.subIdx).toBeGreaterThanOrEqual(0);
      expect(entry.subIdx).toBeLessThanOrEqual(4);
    }
  });

  test("default tab assignment matches tab descriptions (ChannelExplain0..4)", () => {
    const cfg = loadConfig({ metricsPort: -1, dbPath: ":memory:", assetsDir: "" });
    const entries = decodeChannelStream(cfg.channels);
    const tab1 = channelsInTab(entries, 1).map((e) => e.name);
    const tab3 = channelsInTab(entries, 3).map((e) => e.name);
    expect(tab1).toContain("自由頻道 1");
    expect(tab1).toContain("自由頻道 2");
    expect(tab1).toContain("激戰頻道 1");
    expect(tab3).toContain("交易聊天頻道");
  });

  test("Square fallback stays hidden from every tab (group 120)", () => {
    const cfg = loadConfig({ metricsPort: -1, dbPath: ":memory:", assetsDir: "" });
    const clientChannels = buildClientChannels(cfg.channels, cfg.squarePort);
    const entries = decodeChannelStream(clientChannels);
    const square = entries.find((e) => e.channelType === 120);
    expect(square).toBeDefined();
    for (const tab of [0, 1, 2, 3, 4]) {
      expect(channelsInTab(entries, tab)).not.toContainEqual(square!);
    }
    // but the wire identity still resolves (Square stage routing via sub_65D050)
    const squareCh = clientChannels.find((ch) => ch.channelType === 120)!;
    const wire = channelWireIdentity(clientChannels, squareCh.id)!;
    expect(wire.group).toBe(120);
    expect(findChannelByWireIdentity(clientChannels, wire.group, wire.ordinal)?.id).toBe(squareCh.id);
  });

  test("battle channel wire identity uses the remapped group 10", () => {
    const cfg = loadConfig({ metricsPort: -1, dbPath: ":memory:", assetsDir: "" });
    const first = cfg.channels[0]!;
    expect(first.serverGroup).toBe(18);
    const wire = channelWireIdentity(cfg.channels, first.id)!;
    expect(wire.group).toBe(10); // CA.exe sub_65D027: stored 18 -> wire 10
    expect(findChannelByWireIdentity(cfg.channels, wire.group, wire.ordinal)?.id).toBe(first.id);
  });

  test("encoder honors explicit tabSlot and defaults to tab 1 (自由)", () => {
    const base: ChannelDef = {
      id: 1,
      name: "測試頻道",
      serverGroup: 18,
      channelType: 1,
      maxUsers: 10,
      minLevel: 0,
      maxLevel: 999,
      port: 3840,
    };
    const [dflt] = decodeChannelStream([base]);
    expect(dflt!.subIdx).toBe(DEFAULT_CHANNEL_TAB_SLOT);
    expect(dflt!.subIdx).toBe(1);
    const [custom] = decodeChannelStream([{ ...base, tabSlot: 0 }]);
    expect(custom!.subIdx).toBe(0);
    const [special] = decodeChannelStream([{ ...base, tabSlot: 3 }]);
    expect(special!.subIdx).toBe(3);
  });

  test("encoder rejects out-of-range tabSlot", () => {
    const base: ChannelDef = {
      id: 1,
      name: "壞頻道",
      serverGroup: 18,
      channelType: 1,
      maxUsers: 10,
      minLevel: 0,
      maxLevel: 999,
      port: 3840,
    };
    expect(() => encodeChannelListStream([{ ...base, tabSlot: 5 }])).toThrow(/tabSlot/);
    expect(() => encodeChannelListStream([{ ...base, tabSlot: -1 }])).toThrow(/tabSlot/);
    expect(() => encodeChannelListStream([{ ...base, tabSlot: 1.5 }])).toThrow(/tabSlot/);
  });

  test("flag1/flag2 mirror min/maxLevel clamped to u8 (client gray-out check)", () => {
    const base: ChannelDef = {
      id: 1,
      name: "段位頻道",
      serverGroup: 18,
      channelType: 51,
      maxUsers: 10,
      minLevel: 16,
      maxLevel: 999,
      port: 3840,
    };
    const [entry] = decodeChannelStream([base]);
    expect(entry!.flag1).toBe(16);
    expect(entry!.flag2).toBe(255);
    expect(entry!.minLevel).toBe(16);
    expect(entry!.maxLevel).toBe(999);
  });

  test("external config: channel without serverGroup defaults to 18 (enterable), tabSlot parsed & validated", () => {
    const parsed = parseExternalConfigJson(
      JSON.stringify({
        channels: [
          { id: 1, name: "甲", channelType: 1, maxUsers: 10, minLevel: 0, maxLevel: 999 },
          { id: 2, name: "乙", channelType: 43, maxUsers: 10, minLevel: 0, maxLevel: 999, serverGroup: 18, tabSlot: 2 },
        ],
      }),
      3840,
      3842,
    );
    expect(parsed.channels![0]!.serverGroup).toBe(18);
    expect(parsed.channels![1]!.tabSlot).toBe(2);
    expect(() =>
      parseExternalConfigJson(
        JSON.stringify({
          channels: [{ id: 1, name: "壞", channelType: 1, maxUsers: 10, minLevel: 0, maxLevel: 999, tabSlot: 9 }],
        }),
        3840,
        3842,
      ),
    ).toThrow(/tabSlot/);
  });

  test("wire position 2 carries channel capacity, position 5 carries community (0 = enterable)", () => {
    const cfg = loadConfig({ metricsPort: -1, dbPath: ":memory:", assetsDir: "" });
    const entries = decodeChannelStream(cfg.channels);
    // default channels send community = 0 -> the MustMatchCommunity entry gate always passes
    for (const entry of entries) {
      expect(entry.community).toBe(0);
    }
    // capacity feeds the client's occupancy bars and the TooManyUser entry gate
    expect(entries.map((e) => e.capacity)).toEqual([500, 500, 300, 300]);
    const squareCaps = decodeChannelStream(buildClientChannels(cfg.channels, cfg.squarePort));
    expect(squareCaps.find((e) => e.channelType === 120)!.capacity).toBe(MAX_SQUARE_PLAYER_SLOTS);
    expect(squareCaps.find((e) => e.channelType === 120)!.community).toBe(0);
  });

  test("explicit community roundtrips through the encoder", () => {
    const base: ChannelDef = {
      id: 1,
      name: "社群頻道",
      serverGroup: 18,
      channelType: 1,
      maxUsers: 10,
      community: 7,
      minLevel: 0,
      maxLevel: 999,
      port: 3840,
    };
    const [entry] = decodeChannelStream([base]);
    expect(entry!.community).toBe(7);
    expect(entry!.capacity).toBe(10);
  });

  test("encoder rejects out-of-range community", () => {
    const base: ChannelDef = {
      id: 1,
      name: "壞頻道",
      serverGroup: 18,
      channelType: 1,
      maxUsers: 10,
      minLevel: 0,
      maxLevel: 999,
      port: 3840,
    };
    expect(() => encodeChannelListStream([{ ...base, community: 65536 }])).toThrow(/community/);
    expect(() => encodeChannelListStream([{ ...base, community: -1 }])).toThrow(/community/);
    expect(() => encodeChannelListStream([{ ...base, community: 1.5 }])).toThrow(/community/);
  });

  test("external config parses community and rejects out-of-range values", () => {
    const parsed = parseExternalConfigJson(
      JSON.stringify({
        channels: [{ id: 1, name: "甲", channelType: 1, maxUsers: 10, minLevel: 0, maxLevel: 999, community: 3 }],
      }),
      3840,
      3842,
    );
    expect(parsed.channels![0]!.community).toBe(3);
    expect(
      () =>
        parseExternalConfigJson(
          JSON.stringify({
            channels: [{ id: 1, name: "甲", channelType: 1, maxUsers: 10, minLevel: 0, maxLevel: 999, community: 65536 }],
          }),
          3840,
          3842,
        ),
    ).toThrow(/community/);
  });

  test("stored group 10 channels stay visible but resolve consistently (visible-but-closed use)", () => {
    // stored 10 passes the tab filter (remaps to itself) — documents the two supported encodings
    const closed: ChannelDef = {
      id: 1,
      name: "整備中",
      serverGroup: 10,
      channelType: 1,
      tabSlot: 1,
      maxUsers: 10,
      minLevel: 0,
      maxLevel: 999,
      port: 3840,
    };
    const entries = decodeChannelStream([closed]);
    expect(channelsInTab(entries, 1).length).toBe(1);
    const wire = channelWireIdentity([closed], closed.id)!;
    expect(wire.group).toBe(10);
  });
});
