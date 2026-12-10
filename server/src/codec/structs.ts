/**
 * Bit-exact shared packet structure serializers matching CA.exe TW v34.
 *
 * All TW v34 feature flags are pre-determined per CNewConfig (sub_6553C1):
 *   Enabled:  HasFlag(8, 13, 17, 23, 30, 36, 46, 64), IsNation(8)
 *   Disabled: HasFlag(4, 5, 11, 18, 25, 32, 34, 37, 50, 56, 58), IsNation(1, 2, 4)
 */

import { PROTOCOL_VERSION } from "../config.ts";
import type {
  CharacterRow,
  CoupleRow,
  GuildRow,
  InventoryRow,
  MarketListingRow,
} from "../db/database.ts";
import { PacketWriter } from "./packet.ts";

/** Returns true for channels 43..71, 80, 81 (sub_62136D || sub_6214C9 || sub_6214D7). */
export function isTenSlotChannel(channelType: number): boolean {
  return (channelType >= 43 && channelType <= 71) || channelType === 80 || channelType === 81;
}

/** Returns true for ladder channels 120, 121 (sub_6214E5). */
export function isLadderChannel(channelType: number): boolean {
  return channelType === 120 || channelType === 121;
}

/** Returns true for exchange/chatting lobby channel 128 (sub_621479). */
export function isExchangeChannel(channelType: number): boolean {
  return channelType === 128;
}

/**
 * Build the Mode 0 S->C Connect packet payload (sub_66163D).
 * Verified directly against Test Vector TV1 (23 bytes total on wire).
 */
export function buildConnectPayload(opts: {
  newSessionKey: number;
  isLoginServer: boolean;
  serverMsg?: string;
  url?: string;
  dynImgVer?: number;
  patchFlag?: boolean;
  ver1?: number;
  ver2?: number;
}): Uint8Array {
  const w = new PacketWriter(0, 64);
  w.u8(0x00); // opcode 0x00 (Connect)
  w.i16(opts.ver1 ?? 0);
  w.i16(opts.ver2 ?? PROTOCOL_VERSION);
  w.u32(opts.newSessionKey);
  w.str(opts.serverMsg ?? "");
  w.u8(opts.isLoginServer ? 1 : 0);
  if (opts.isLoginServer) {
    w.u8(0); // reserved
    w.str(opts.url ?? "");
    w.u32(opts.dynImgVer ?? 0);
    // sub_66163D trailing fields (TW v34): HasFlag(4) == False → NO 3×u8 block after dynImgVer;
    // sub_6550AD(4) == 0 → NO trailing u16. Only u8 patchFlag remains (see docs TV1: payload ends with patchFlag).
    w.u8(opts.patchFlag ? 1 : 0);
  }
  return w.toBytes();
}

/** Clamp a potentially non-finite or fractional number to an unsigned integer in `0..max` (non-finite -> 0). */
export function clampFiniteUInt(value: number | undefined, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.trunc(value)));
}

/** Clamp a persisted couple ring level to the valid CA.exe `1..6` texture range (non-finite/zero -> 1). */
export function clampCoupleRingLevel(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  const n = Math.trunc(value);
  return n < 1 ? 1 : n > 6 ? 6 : n;
}

/** UserSummary (sub_4C42FB / sub_4C4D20). */
export function writeUserSummary(
  w: PacketWriter,
  ch: CharacterRow,
  guildName: string,
  channelType: number,
  extra?: { flag1?: number; vipFlag?: number; ladderExtra?: number },
): void {
  w.str(ch.nickname);
  w.u8(ch.gender);
  w.u8(extra?.flag1 ?? 0);
  w.u32(ch.exp);
  w.u16(clampFiniteUInt(ch.level, 0xffff));
  w.u32(ch.wins);
  w.u32(ch.losses);
  w.u32(ch.draws);
  w.u32(ch.points);
  w.u8(extra?.vipFlag ?? 0);
  // HasFlag(30) TW=True: guildId + guildName
  w.u32(ch.guild_id);
  w.str(guildName);
  w.u16(ch.emblem_a);
  w.u16(ch.emblem_b);
  w.u16(ch.emblem_c);
  if (isLadderChannel(channelType)) {
    w.u16(extra?.ladderExtra ?? 0);
  }
}

export interface SlotAccessoryData {
  shorts?: Array<{ key: number; value: number }>;
  equips?: Array<{ itemId: number; paramA: number; paramB: number }>;
  flagA?: number;
  flagB?: number;
  extraDword?: number;
  accessories?: Array<{ itemId: number; paramA: number; paramB: number }>;
}

/** CSlotAccessoryPacket (0x0043801F). */
export function writeSlotAccessory(w: PacketWriter, acc: SlotAccessoryData = {}): void {
  const shorts = (acc.shorts ?? []).slice(0, 255);
  const equips = (acc.equips ?? []).slice(0, 255);
  const accessories = (acc.accessories ?? []).slice(0, 255);

  w.u16(0); // unknownHeader (discarded)
  w.u8(shorts.length);
  for (const s of shorts) {
    w.u8(s.key);
    w.u16(s.value);
  }
  w.u8(equips.length);
  for (const e of equips) {
    w.u32(e.itemId);
    w.u32(e.paramA);
    w.u32(e.paramB);
  }
  w.u8(acc.flagA ?? 0);
  w.u8(acc.flagB ?? 0);
  w.u32(acc.extraDword ?? 0);
  w.u8(accessories.length);
  for (const a of accessories) {
    w.u32(a.itemId);
    w.u32(a.paramA);
    w.u32(a.paramB);
  }
}

/**
 * Build CSlotAccessoryPacket data from a character's currently equipped inventory items
 * (equip_slot 0..23; 0xFF = unequipped). Non-expired equipped items populate `equips`
 * with `paramA = equip_slot` and `paramB = flags`.
 */
export function buildSlotAccessoryFromInventory(
  items: InventoryRow[],
  now = Date.now(),
): SlotAccessoryData {
  const safeNow = Number.isFinite(now) ? now : Date.now();
  const equips: Array<{ itemId: number; paramA: number; paramB: number }> = [];
  for (const it of items) {
    if (!Number.isInteger(it.equip_slot) || it.equip_slot < 0 || it.equip_slot > 23) continue;
    if (Number.isFinite(it.expire_ms) && it.expire_ms > 0 && it.expire_ms <= safeNow) continue;
    equips.push({
      itemId: it.item_id,
      paramA: it.equip_slot,
      paramB: it.flags,
    });
    if (equips.length >= 24) break;
  }
  return { equips };
}

/**
 * Pack 3-byte room slot state array matching CA.exe slot bitfields:
 *   byte 0: bit 0 (0x01) = isClosed (1=locked/closed, 0=open/active; L218149/L220319/L221613)
 *           bit 1 (0x02) = isHost   (sub_62C6C5 IsLocalPlayerHost -> enables PRE_Bt_Start)
 *           bits 2..4 (0x1C) = status (0=normal, 0x04=READY [L219718], 0x1C=starting [L225996])
 *   byte 1: bits 0..5 (0x3F) = charId
 *   byte 2: bits 0..4 (0x1F) = teamId
 */
export function makeSlotState3(
  closed: boolean,
  charId: number,
  teamId: number,
  ready: boolean,
  isHost = false,
): Uint8Array {
  const b0 = (closed ? 0x01 : 0) | (isHost ? 0x02 : 0) | (ready && !isHost ? 0x04 : 0);
  const b1 = charId & 0x3f;
  const b2 = teamId & 0x1f;
  return new Uint8Array([b0, b1, b2]);
}

/** CSetPlayerPacket (0x00437ED2). */
export function writeSetPlayer(
  w: PacketWriter,
  opts: {
    slotIdx: number;
    authKey: number;
    isAIOrSub?: number;
    extraByte?: number;
    teamId: number;
    charId: number;
    ready: boolean;
    isHost?: boolean;
    character: CharacterRow;
    guildName: string;
    channelType: number;
    userFlags?: number;
  },
): void {
  const isSub = opts.isAIOrSub ?? 0;
  w.u8(opts.slotIdx);
  w.u32(opts.authKey);
  w.u8(isSub);
  w.u8(opts.teamId);
  w.u8(opts.charId);
  w.u8(0); // reserved
  if (isSub !== 0) {
    w.u8(opts.extraByte ?? 0xff);
  }
  w.raw(makeSlotState3(false, opts.charId, opts.teamId, opts.ready, opts.isHost ?? false));
  writeUserSummary(w, opts.character, opts.guildName, opts.channelType);
  w.u32(opts.userFlags ?? 0);
  w.u8(opts.ready ? 1 : 0);
  // HasFlag(13) TW=True: customTitle + titleStyle
  w.str(opts.character.custom_title);
  w.u32(opts.character.title_style);
}

/** CSetPlayerOnPreparePacket (0x00438259) = CSetPlayerPacket + CSlotAccessoryPacket. */
export function writeSetPlayerOnPrepare(
  w: PacketWriter,
  opts: Parameters<typeof writeSetPlayer>[1] & { accessory?: SlotAccessoryData },
): void {
  writeSetPlayer(w, opts);
  writeSlotAccessory(w, opts.accessory);
}

/**
 * InventoryItem (sub_6190FB, 200-byte CInventory entry) — uses OLE Automation DATE float64!
 *   +0   u32 itemId       (catalog key for sub_61C8CF)
 *   +84  u8  equipSlot    (0xFF = -1 unequipped [sub_6082BE L459868]; 0..23 = equipped tab slot!)
 *   +96  u32 quantity     (count / remaining uses)
 *   +108 str customText   (macro voice / title / note text)
 *   +144 f64 expireDate   (OLE Automation DATE via VariantTimeToSystemTime)
 *   +176 u32 remainHours  (NOT DB uid! L149253 v/24 days v%24 hrs; L453238 & sub_61CC01 <=0 or >=240000 = permanent!)
 *   +188 u8  flags        (0=normal, 2=currently listed on UserMarket)
 */
export function writeInventoryItem(w: PacketWriter, item: InventoryRow, now = Date.now()): void {
  const safeNow = Number.isFinite(now) ? now : Date.now();
  const safeExp = Number.isFinite(item.expire_ms) && item.expire_ms > 0 ? item.expire_ms : 0;
  const wireSlot =
    Number.isInteger(item.equip_slot) && item.equip_slot >= 0 && item.equip_slot < 0xff
      ? item.equip_slot
      : 0xff;
  // Never advertise an already-expired timed item as having 1 hour left: emit 0 when expire_ms <= now.
  const remainHours =
    safeExp > 0
      ? safeExp <= safeNow
        ? 0
        : Math.max(1, Math.min(0xffff_ffff, Math.ceil((safeExp - safeNow) / 3_600_000)))
      : 0;
  w.u32(item.item_id);
  w.u8(wireSlot);
  w.u32(item.quantity);
  w.str(item.custom_text);
  w.oleDate(safeExp);
  w.u32(remainHours);
  w.u8(item.flags);
}

/**
 * Decode a 16-byte Windows `SYSTEMTIME` (8 little-endian `u16` fields matching `PacketWriter.systemTime()`)
 * into UTC epoch milliseconds, or `null` when zeroed (permanent) or out of calendar range.
 */
export function parseWindowsSystemTime(parts: Uint16Array): number | null {
  if (parts.length < 8) return null;
  const year = parts[0]!;
  const month = parts[1]!;
  const day = parts[3]!;
  const hour = parts[4]!;
  const minute = parts[5]!;
  const second = parts[6]!;
  const ms = parts[7]!;
  if (year === 0 && month === 0 && day === 0) return null;
  if (
    year < 1970 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    ms > 999
  ) {
    return null;
  }
  const ts = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  if (!Number.isFinite(ts)) return null;
  const dt = new Date(ts);
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return ts;
}

/** StockContainer (sub_5C91A7 + CStockInfo 0x0064E44D). */
export function writeStockContainer(
  w: PacketWriter,
  lucci: number,
  items: Array<{ itemId: number; expireDate?: Date | null }>,
): void {
  const capped = items.slice(0, 255);
  w.u32(lucci);
  w.u8(capped.length);
  for (const it of capped) {
    w.u32(it.itemId);
    w.systemTime(it.expireDate ?? null);
  }
}

/** RoomListEntry_Battle (sub_4E37F7 + sub_4E3583). */
export function writeRoomListEntryBattle(
  w: PacketWriter,
  r: {
    roomId: number;
    roomKey: number;
    title: string;
    gameMode: number;
    hasPassword: boolean;
    isPlaying: boolean;
    mapCode: number;
    curPlayers: number;
    maxPlayers: number;
    statusFlag?: number;
    roomOption?: number;
    mapId: number;
    extraFlag?: number;
  },
): void {
  w.u16(r.roomId);
  w.u32(r.roomKey);
  w.str(r.title);
  w.u8(r.gameMode);
  w.bool(r.hasPassword);
  w.bool(r.isPlaying);
  w.u16(r.mapCode);
  w.u8(r.curPlayers);
  w.u8(r.maxPlayers);
  w.u8(r.statusFlag ?? 0);
  w.u8(r.roomOption ?? 0);
  w.u32(r.mapId);
  w.u8(r.extraFlag ?? 0);
}

export interface PlayerResultEntry {
  kind: 0 | 1 | 2;
  authKey?: number;
  teamId?: number;
  isWinner?: boolean;
  rank?: number;
  kills?: number;
  totalExp?: number;
  leveledUp?: boolean;
  totalLucci?: number;
  gainedExp?: number;
  bonusExp?: number;
  gainedLucci?: number;
  bonusFlags?: number;
  guildBonus?: number;
  tailByte?: number;
  /** CSurvivalComponent (`gameMode === 10`, `sub_444E0C` L69052): per-slot `u8` at `this+1024+40*slot`. */
  survivalA?: number;
  /** CSurvivalComponent (`gameMode === 10`, `sub_444E0C` L69053): per-slot `u8` at `this+1025+40*slot`. */
  survivalB?: number;
  /** CCaptainComponent (`gameMode === 12`, `sub_444D64` L69001): per-slot `u8` at `this+1026+40*slot`. */
  captainFlag?: number;
  /** CCaptainComponent (`gameMode === 12`, `sub_444D64` L69002): `u32` captain/MVP slot (`0..7` or `0xFFFFFFFF` = none). */
  captainKillerSlot?: number;
}

export interface GameResultHeader {
  winTeam: number;
  isDraw: boolean;
  f1?: number;
  f3?: number;
  f4?: number;
  /** CStageClearComponent (`gameMode === 14`, `sub_444DED` L69034): trailing `u32` at `this+1309`. */
  stageClearScore?: number;
}

/**
 * Mode-aware GameResultData writer (S->C 151, `CGameStage` L257488..257511 + `CGameResultDocument` L68964..69066):
 * - Header: `sub_442C83` (5 bytes: winTeam, f1, isDraw, f3, f4).
 * - When `isDraw === true` (`*(sub_442D04(doc) + 2) != 0` at L257492), CA.exe ALWAYS falls back to standard `sub_444D0B`.
 * - Otherwise (`isDraw === false`), dispatches by `room.gameMode` (`CComponent` factory `sub_5308FD` L269891):
 *   - `10` (`CSurvivalComponent`, `sub_444E0C`): `+ u8 survivalA, u8 survivalB` after each `kind === 1` slot.
 *   - `12` (`CCaptainComponent`, `sub_444D64`): `+ u8 captainFlag, u32 captainKillerSlot` after each `kind === 1` slot.
 *   - `14` (`CStageClearComponent`, `sub_444DED`): standard + trailing `u32 stageClearScore` after `sub_442C4E`.
 *   - All other modes (`0` standard, `1` Kart, `2` Bula `sub_444D3A`, `3` Event2004 `sub_444DC3`, `4` RabbitCatch,
 *     `11` Hedgehog, `13` Timebomb, `15` Tutorial, `16` AIBattle): standard `sub_444D0B` (0 extra wire bytes).
 * - All TW v34 loops constrain to `0..7`; slots `8..9` (10-slot ladder channels) are never serialized into S->C 151.
 */
export function writeGameResultForMode(
  w: PacketWriter,
  gameMode: number,
  header: GameResultHeader,
  slots: PlayerResultEntry[],
): void {
  const effectiveMode = header.isDraw ? 0 : gameMode;
  w.u8(header.winTeam);
  w.u8(header.f1 ?? 0);
  w.u8(header.isDraw ? 1 : 0);
  w.u8(header.f3 ?? 0);
  w.u8(header.f4 ?? 0);

  for (let i = 0; i < 8; i++) {
    const s = slots[i] ?? { kind: 0 };
    w.u8(s.kind);
    if (s.kind === 2) {
      w.u8(s.teamId ?? 0);
      w.bool(s.isWinner ?? false);
      w.u8(s.rank ?? i + 1);
      w.u16(clampFiniteUInt(s.kills, 0xffff));
    } else if (s.kind === 1) {
      w.u32(s.authKey ?? 0);
      w.u8(s.teamId ?? 0);
      w.bool(s.isWinner ?? false);
      w.u8(s.rank ?? i + 1);
      w.u8(clampFiniteUInt(s.kills, 0xff));
      w.u32(s.totalExp ?? 0);
      w.bool(s.leveledUp ?? false);
      w.u32(s.totalLucci ?? 0);
      w.u16(clampFiniteUInt(s.gainedExp, 999));
      w.u16(clampFiniteUInt(s.bonusExp, 999));
      w.u16(clampFiniteUInt(s.gainedLucci, 0xffff));
      w.u8(s.bonusFlags ?? 0);
      // HasFlag(8) TW=True: u8 emblemFlag, followed by unconditional u16, u16, u32
      w.u8(0);
      w.u16(0);
      w.u16(0);
      w.u32(0);
      // HasFlag(30) TW=True: u8 guildBonus (saturate at 255 instead of wrapping mod 256)
      w.u8(clampFiniteUInt(s.guildBonus, 0xff));
      // HasFlag(58) TW=False: omitted
      if (effectiveMode === 10) {
        w.u8(clampFiniteUInt(s.survivalA, 0xff));
        w.u8(clampFiniteUInt(s.survivalB, 0xff));
      } else if (effectiveMode === 12) {
        w.u8(clampFiniteUInt(s.captainFlag, 0xff));
        w.u32((s.captainKillerSlot ?? 0xffffffff) >>> 0);
      }
    }
  }

  // sub_442C4E tail: 1 x u8 for each slot with kind == 1
  for (let i = 0; i < 8; i++) {
    const s = slots[i];
    if (s && s.kind === 1) {
      w.u8(s.tailByte ?? 0);
    }
  }

  if (effectiveMode === 14) {
    w.u32(clampFiniteUInt(header.stageClearScore, 0xffffffff));
  }
}

/** GameResultData standard mode (S->C 151: sub_442C83 + sub_444D0B + sub_444A19 + sub_442C4E). */
export function writeGameResultStandard(
  w: PacketWriter,
  header: GameResultHeader,
  slots: PlayerResultEntry[],
): void {
  writeGameResultForMode(w, 0, header, slots);
}

/** PUserInfoResult (S->C 73, CTypedPacket, 0x004374A5) — TW v34 exact (NO CN field!). */
export function writeUserInfoResult(
  w: PacketWriter,
  info:
    | { found: false }
    | {
        found: true;
        isSelf: boolean;
        /** Verified server-side self ownership; gates private PII fields such as email. */
        includeEmail?: boolean;
        playerIdx?: number;
        character: CharacterRow;
        online: boolean;
        channelId: number;
        channelName: string;
        roomId: number;
        roomTitle: string;
        couple: CoupleRow | null;
        guild: GuildRow | null;
      },
): void {
  if (!info.found) {
    w.u32(0);
    return;
  }
  const c = info.character;
  w.u32(1); // found
  w.u32(info.isSelf ? 1 : 0);
  if (info.isSelf) {
    w.u8(info.playerIdx ?? 0);
  }
  w.str(c.nickname);
  w.u8(c.gender);
  w.str(c.custom_title);
  w.str("");
  w.u8(0);
  // IsNation(4) CN str omitted for TW v34!
  w.u32(c.exp);
  w.u32(c.wins);
  w.u32(c.losses);
  w.u32(c.level);
  w.u32(c.draws);
  w.u32(c.kills);
  w.u8(info.online ? 1 : 0);
  w.u32(info.channelId);
  w.str(info.channelName);
  w.u16(info.roomId);
  w.str(info.roomTitle);
  w.u32(0);
  w.u32(c.points);
  w.u8(0);
  for (let i = 0; i < 7; i++) w.u32(0);
  // HasFlag(8) TW=True: 10 x (u32, u8, u32)
  for (let i = 0; i < 10; i++) {
    w.u32(0);
    w.u8(0);
    w.u32(0);
  }
  w.u32(0);
  w.u32(0);
  w.str(c.region);
  w.u16(0);
  w.str(c.intro);
  w.str((info.includeEmail ?? info.isSelf) ? c.email : "");
  w.str("");
  w.u32(0);
  w.u32(0);
  w.u32(0);
  w.u32(0);
  w.u8(0);
  if (info.couple) {
    w.u32(1);
    w.u32(clampCoupleRingLevel(info.couple.ring_level));
    w.u32(info.couple.points);
    w.u32(0);
    w.u32(0);
  } else {
    w.u32(0);
  }
  w.u32(0);
  w.u32(0);
  w.u8(0);
  w.str(info.couple?.partner_name ?? "");
  w.u32(0);
  w.str(info.guild?.name ?? "");
  w.str(info.guild ? guildGradeLabel(c.guild_grade) : "");
  // HasFlag(30) TW=True: guildId + guildMark
  w.u32(info.guild?.id ?? 0);
  w.u32(info.guild?.mark ?? 0);
}

/** SlotAppearanceCompact (sub_4BA9D3, S->C 220/221). */
export function writeSlotAppearanceCompact(w: PacketWriter, charId: number, itemIds: number[] = []): void {
  const capped = itemIds.length > 0xffff ? itemIds.slice(0, 0xffff) : itemIds;
  w.u8(0); // baseCount
  w.u16(charId);
  w.u8(0);
  w.u16(capped.length);
  for (const id of capped) w.u32(id);
  w.u16(0);
}

/**
 * GuildBrief (S->C 292 `sub_5AC6F9` L382942..382963 / S->C 293 `sub_5AC8D6`).
 * Verified 100-byte entry display offsets (CA.exe.c L381935..382147):
 *   +0x54 (u16, L382954) = min_level (`"%d Above"` at L382074)
 *   +0x38 (u32, L382955) = member_count (`"%d"` column at L382047)
 *   +0x58 (u32, L382961) = points
 *   +0x5C (u32, L382962) = rank (`"%d"` at L382147)
 *   +0x60 (u16, L382963) = 1-based guildTier (`GuildGrade(tier - 1)`)
 */
export function writeGuildBrief(
  w: PacketWriter,
  g: GuildRow,
  rank = 1,
  tierThresholds: GuildTierThresholds = DEFAULT_GUILD_TIER_THRESHOLDS,
): void {
  w.u32(g.id);
  w.str(g.name);
  w.str(g.master_name);
  w.u8(g.join_mode);
  w.u16(clampFiniteUInt(g.min_level, 0xffff));
  w.u32(g.member_count);
  w.str(g.intro);
  w.u32(g.points);
  w.u32(rank);
  w.u16(computeGuildTier(g.points, tierThresholds));
}

/**
 * Map DB guild_grade (1=master, 2=submaster, 3=officer, 5=member) to CA.exe client grade
 * (`dword_8C59D8` = [3, 2, 1, 0]: 3=master, 2=submaster, 1=officer, 0=member).
 */
export function toClientGuildGrade(dbGrade: number): number {
  if (dbGrade === 1) return 3;
  if (dbGrade === 2) return 2;
  if (dbGrade === 3) return 1;
  return 0;
}

/**
 * Map CA.exe client guild grade (`C->S 339` action 2, `dword_8C59D8`: 3=master, 2=submaster,
 * 1=officer, 0=member) back to DB guild_grade (1=master, 2=submaster, 3=officer, 5=member).
 */
export function fromClientGuildGrade(clientGrade: number): number {
  if (clientGrade === 3) return 1;
  if (clientGrade === 2) return 2;
  if (clientGrade === 1) return 3;
  return 5;
}

/** Strictly ascending point cutoffs for guild tiers 2, 3, 4, and 5 (`GuildGrade0..4`). */
export type GuildTierThresholds = readonly [number, number, number, number];

export const DEFAULT_GUILD_TIER_THRESHOLDS: GuildTierThresholds = [2_000, 10_000, 30_000, 100_000];

/** Validate a 4-tuple of strictly ascending positive integer guild tier point thresholds. */
export function validateGuildTierThresholds(
  raw: unknown,
  label = "guildTierThresholds",
): [number, number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 4) {
    throw new Error(`${label} must be an array of exactly 4 strictly ascending integers [tier2, tier3, tier4, tier5]`);
  }
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const v = raw[i];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 0xffff_ffff) {
      throw new Error(`${label}[${i}] must be an integer in 1..4294967295`);
    }
    if (i > 0 && v <= out[i - 1]!) {
      throw new Error(`${label} must be strictly ascending (${out[i - 1]} < ${v} failed at index ${i})`);
    }
    out.push(v);
  }
  return [out[0]!, out[1]!, out[2]!, out[3]!];
}

/** 1-based guild grade tier (CA.exe L392097 looks up `"GuildGrade%d", tier - 1` -> GuildGrade0..4). */
export function computeGuildTier(
  points: number,
  thresholds: GuildTierThresholds = DEFAULT_GUILD_TIER_THRESHOLDS,
): number {
  const safe = Number.isFinite(points) ? points : 0;
  if (safe >= thresholds[3]) return 5;
  if (safe >= thresholds[2]) return 4;
  if (safe >= thresholds[1]) return 3;
  if (safe >= thresholds[0]) return 2;
  return 1;
}

/** Strictly ascending point cutoffs for couple ring levels 2, 3, 4, 5, and 6. */
export type CoupleRingThresholds = readonly [number, number, number, number, number];

export const DEFAULT_COUPLE_RING_THRESHOLDS: CoupleRingThresholds = [100, 300, 700, 1_500, 3_000];

/** Validate a 5-tuple of strictly ascending positive integer couple ring point thresholds. */
export function validateCoupleRingThresholds(
  raw: unknown,
  label = "settlement.coupleRingThresholds",
): [number, number, number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 5) {
    throw new Error(
      `${label} must be an array of exactly 5 strictly ascending integers [ring2, ring3, ring4, ring5, ring6]`,
    );
  }
  const out: number[] = [];
  for (let i = 0; i < 5; i++) {
    const v = raw[i];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 0xffff_ffff) {
      throw new Error(`${label}[${i}] must be an integer in 1..4294967295`);
    }
    if (i > 0 && v <= out[i - 1]!) {
      throw new Error(`${label} must be strictly ascending (${out[i - 1]} < ${v} failed at index ${i})`);
    }
    out.push(v);
  }
  return [out[0]!, out[1]!, out[2]!, out[3]!, out[4]!];
}

/** Compute 1..6 couple ring tier for accumulated `points` (matches default `[100, 300, 700, 1500, 3000]`). */
export function computeCoupleRingLevel(
  points: number,
  thresholds: CoupleRingThresholds = DEFAULT_COUPLE_RING_THRESHOLDS,
): number {
  const safe = Number.isFinite(points) ? points : 0;
  for (let i = thresholds.length - 1; i >= 0; i--) {
    if (safe >= thresholds[i]!) return i + 2;
  }
  return 1;
}

/**
 * GuildStageInfo (S->C 295, sub_5BDDF3 L396449, 16 fields when hasGuild != 0).
 * Verified offsets against CGuildStage display (L395719..395839):
 *   +3948 (u32) = member_count (`"%d / %d"` numerator at L395723 & pagination sub_5B9D33 at L396515)
 *   +3952 (u16) = min_level (`"%dLevel Above"` at L395803)
 *   +4096 (u16) = 1-based guildTier (`GuildGrade(tier - 1)` at L392097)
 *   +4104 (u32) = member_limit (`"%d / %d"` denominator at L395723)
 */
export function writeGuildStageInfo(
  w: PacketWriter,
  g: GuildRow,
  myClientGrade: number,
  rank = 1,
  tierThresholds: GuildTierThresholds = DEFAULT_GUILD_TIER_THRESHOLDS,
): void {
  w.u32(g.id);
  w.str(g.name);
  w.str(g.master_name);
  w.u8(g.join_mode);
  w.str(g.intro);
  w.u32(g.member_count);
  w.u16(clampFiniteUInt(g.min_level, 0xffff));
  w.str(g.notice);
  w.u32(g.points);
  w.u8(0); // status/emblem flag (+4056)
  w.u16(computeGuildTier(g.points, tierThresholds)); // 1-based tier (+4096)
  w.u32(g.mark); // guild mark code (+4060)
  w.u32(rank); // rank (+4064)
  w.u32(myClientGrade); // checked == 3 for guild master admin controls (sub_5BDDF3 L55-67)
  w.str(formatDateStr(g.created_at));
  w.u32(g.member_limit); // member_limit (+4104)
}

/**
 * GuildDetail (S->C 306, sub_5B78E7 L391653 / sub_5C0586, 12 fields directly — no leading u8).
 * Verified offsets against CGuildInfoDlg display (L392095..392212):
 *   +2272 (u32) = member_count (`"%d / %d"` numerator at L392118)
 *   +2276 (u16) = min_level (`"%d %s%s"` Level Above at L392212)
 *   +2384 (u16) = 1-based guildTier (`GuildGrade(tier - 1)` at L392097)
 *   +2392 (u32) = member_limit (`"%d / %d"` denominator at L392118)
 */
export function writeGuildDetail(
  w: PacketWriter,
  g: GuildRow,
  tierThresholds: GuildTierThresholds = DEFAULT_GUILD_TIER_THRESHOLDS,
): void {
  w.u32(g.id);
  w.str(g.name);
  w.str(g.master_name);
  w.str(g.intro);
  w.u8(g.join_mode);
  w.u32(g.member_count);
  w.u16(clampFiniteUInt(g.min_level, 0xffff));
  w.str(g.notice);
  w.u32(g.points);
  w.u16(computeGuildTier(g.points, tierThresholds));
  w.u32(g.mark);
  w.u32(g.member_limit);
}

/** Localized TW guild grade label shared by `S->C 73` (`writeUserInfoResult`) and `S->C 297/301/302` (`writeGuildMember`). */
export function guildGradeLabel(dbGrade: number): string {
  switch (dbGrade) {
    case 1:
      return "會長";
    case 2:
      return "副會長";
    case 3:
      return "幹部";
    default:
      return "成員";
  }
}

/** GuildMember (S->C 297/301/302). */
export function writeGuildMember(w: PacketWriter, m: CharacterRow, online: boolean): void {
  w.str(m.nickname);
  w.u32(m.level);
  w.str(guildGradeLabel(m.guild_grade));
  w.u32(m.points);
  w.bool(online);
  w.str("");
}

/** MarketItem (S->C 283/286). */
export function writeMarketItem(w: PacketWriter, l: MarketListingRow, now = Date.now()): void {
  const safeNow = Number.isFinite(now) ? now : Date.now();
  const safeExpiresAt = Number.isFinite(l.expires_at) ? l.expires_at : 0;
  const safeItemExp = Number.isFinite(l.item_expire_ms) && l.item_expire_ms > 0 ? l.item_expire_ms : 0;
  const effectiveExp = safeItemExp > 0 ? Math.min(safeExpiresAt, safeItemExp) : safeExpiresAt;
  const diffMs = effectiveExp - safeNow;
  const remainHours =
    Number.isFinite(diffMs) && diffMs > 0 ? Math.max(1, Math.min(0xffff, Math.ceil(diffMs / 3600000))) : 0;
  w.u32(l.id);
  w.u32(l.item_id);
  w.str(l.seller_name);
  w.u32(l.price);
  w.u16(remainHours);
}

/** SquarePlayer (sub_5F08A0 -> sub_5EF80B, S->C 328/330). */
export function writeSquarePlayer(
  w: PacketWriter,
  p: {
    slotIdx: number;
    authKey: number;
    character: CharacterRow;
    guildName: string;
    channelType: number;
    charId: number;
    teamOrColor: number;
    x: number;
    y: number;
    dir: number;
    petOrRideId?: number;
    accessory?: SlotAccessoryData;
  },
): void {
  w.u16(p.slotIdx);
  w.u32(p.authKey);
  writeUserSummary(w, p.character, p.guildName, p.channelType);
  // HasFlag(13) TW=True
  w.str(p.character.custom_title);
  w.u32(p.character.title_style);
  w.u8(p.charId);
  w.u8(p.teamOrColor);
  w.u16(p.x);
  w.u16(p.y);
  w.u8(p.dir);
  const pet = p.petOrRideId ?? 0;
  w.u16(pet > 0 ? 1 : 0);
  if (pet > 0) w.u32(pet);
  writeSlotAccessory(w, p.accessory);
  // IsNation(1) KR str omitted for TW v34
}

/** PTimebombServer (S->C 186, CTypedPacket, 0x0043852F). */
export function writeTimebombServer(w: PacketWriter, subType: number, param?: number): void {
  w.u32(subType);
  if (subType === 2 || subType === 3) {
    w.u32(param ?? 0);
  }
}

/** Taiwan timezone offset (Asia/Taipei = UTC+8, no DST). */
export const TW_TZ_OFFSET_MS = 8 * 3_600_000;

/** Format timestamp as Taiwan (UTC+8) YYYY-MM-DD date string for Guild board/requests/bans. */
export function formatDateStr(ms: number): string {
  if (!Number.isFinite(ms)) return "1970-01-01";
  const d = new Date(ms + TW_TZ_OFFSET_MS);
  if (!Number.isFinite(d.getTime())) return "1970-01-01";
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** Format timestamp as Taiwan (UTC+8) YYYY-MM-DD HH:mm datetime string (e.g. memos). */
export function formatDateTimeTw(ms: number): string {
  if (!Number.isFinite(ms)) return "1970-01-01 00:00";
  const d = new Date(ms + TW_TZ_OFFSET_MS);
  if (!Number.isFinite(d.getTime())) return "1970-01-01 00:00";
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}
