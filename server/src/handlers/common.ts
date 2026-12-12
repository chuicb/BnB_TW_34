/**
 * Common cross-stage handlers: heartbeat ping, chat, whisper, megaphone,
 * player profile lookup (PUserInfoResult S->C 73), /find (S->C 74), quests (43/44 -> S->C 248),
 * player reports (105), status, GM slash commands.
 *
 * All emitted S->C opcodes & field layouts audited directly against CA.exe.c (TW v34).
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import { writeUserInfoResult } from "../codec/structs.ts";
import { expandPackageItems } from "../data/catalogs.ts";
import { PERMANENT_BAN_SENTINEL_MS } from "../db/database.ts";
import type { ClientSession } from "../net/session.ts";
import { foldAsciiLower, type WorldState } from "../state/world.ts";
import { sendFullInventory } from "./login.ts";
import { MAX_BROADCAST_TEXT_LEN, MAX_CHAT_TEXT_LEN, MAX_MEGAPHONE_LINE_LEN, MAX_TARGET_NAME_LEN } from "../util/text.ts";

// Cooldown windows are read dynamically from `world.config.rateLimits`.

/** 由暱稱查角色；查無此人時以系統公告回覆並回傳 null（呼叫端應 `if (!targetChar) return;`）。 */
function getCharacterOrNotify(
  world: WorldState,
  session: ClientSession,
  targetNick: string,
): ReturnType<WorldState["db"]["getCharacterByNickname"]> {
  const targetChar = world.db.getCharacterByNickname(targetNick);
  if (!targetChar) sendSystemNotice(session, `找不到角色：${targetNick}`);
  return targetChar;
}

/** C->S 13: Ping / keep-alive -> S->C 18 (sub_4E1393: u32 serverTimeMs, u32 clientEchoMs). */
export function handlePing(session: ClientSession, r: PacketReader): void {
  const clientTimeMs = r.remaining >= 4 ? r.u32() : 0;
  session.lastPingAt = Date.now();
  const w = PacketWriter.withOpcode(18, 3);
  w.u32(session.lastPingAt >>> 0); // v10 = serverTimeMs -> sub_62EF15
  w.u32(clientTimeMs); // v50 = clientEchoMs -> vtable[+196]
  session.send(w);
}

/** C->S 16: Public chat (lobby / room / square / shop) -> S->C 20 (sub_4D1115). */
export function handlePublicChat(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || !world.isActiveGameplaySession(session) || r.remaining < 1) {
    return;
  }
  const lineCount = Math.min(4, Math.max(0, r.u8()));
  const lines: string[] = [];
  for (let i = 0; i < lineCount && r.remaining >= 2; i++) {
    const trimmed = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").slice(0, MAX_CHAT_TEXT_LEN)).trim();
    if (trimmed) lines.push(trimmed);
  }
  if (lines.length === 0) return;
  if (!world.allowChatBurst(p.account.id)) return;

  const recipients = getChatScopeRecipients(world, session);
  for (const trimmed of lines) {
    const formatted = `${p.character.nickname} : ${trimmed}`;
    const w = PacketWriter.withOpcode(20, 3);
    w.str(formatted);
    w.u8(0); // 0 = normal color, 1 = GM/highlight
    for (const dst of recipients) dst.send(w);
  }
}

/** C->S 97: Team chat in prepare/game room -> S->C 20. */
export function handleTeamChat(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || session.roomId === null || r.remaining < 2) return;
  const room = world.getRoom(session.roomChannelId ?? session.channelId, session.roomId);
  if (!room || room.kind === "exchange" || room.kind === "chatting") return;
  const mySlot = room.slots[session.slotIdx];
  if (!mySlot || mySlot.state !== "player" || mySlot.session !== session) return;
  const msg = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_CHAT_TEXT_LEN));
  if (!msg) return;
  if (!world.allowChatBurst(p.account.id)) return;

  const myTeam = mySlot.teamId;
  const w = PacketWriter.withOpcode(20, 3);
  w.str(`[隊伍] ${p.character.nickname} : ${msg}`);
  w.u8(0);
  const sent = new Set<ClientSession>();
  for (const sl of room.slots) {
    if (sl.state === "player" && sl.session && !sl.session.closed && sl.teamId === myTeam && !sent.has(sl.session)) {
      sent.add(sl.session);
      sl.session.send(w);
    }
  }
}

/** C->S 20: Whisper -> S->C 22 (single str "[sender>>] msg") + S->C 23 (u8 ok, [if 0: str]). */
export function handleWhisper(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || !world.isActiveGameplaySession(session) || r.remaining < 4) return;
  const targetName = r.str().replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_TARGET_NAME_LEN);
  if (r.remaining < 2) return;
  const message = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").slice(0, MAX_CHAT_TEXT_LEN)).trim();
  if (!targetName || !message) return;
  if (!world.allowChatBurst(p.account.id)) return;

  const chTarget = world.findOnlineByNicknameOnService(targetName, "channel");
  const sqTarget = world.findOnlineByNicknameOnService(targetName, "square");
  const shTarget = world.findOnlineByNicknameOnService(targetName, "shop");
  const target =
    (chTarget && world.isActiveGameplaySession(chTarget) ? chTarget : undefined) ??
    (sqTarget && world.isActiveGameplaySession(sqTarget) ? sqTarget : undefined) ??
    (shTarget && world.isActiveGameplaySession(shTarget) ? shTarget : undefined);
  if (!target || target.closed) {
    const fail = PacketWriter.withOpcode(23, 3);
    fail.u8(0); // failed / offline
    fail.str(targetName);
    session.send(fail);
    return;
  }

  // S->C 22: single formatted string
  const incoming = PacketWriter.withOpcode(22, 3);
  incoming.str(`[${p.character.nickname}] ${message}`);
  target.send(incoming);

  // S->C 23: u8 1 = delivered
  const echo = PacketWriter.withOpcode(23, 3);
  echo.u8(1);
  session.send(echo);
}

/** C->S 22: Overhead speech bubble / status phrase -> S->C 25 (sub_4CB8F4: str text, u8 strMode; 0=literal, 1=csysstr, 2=csysqstr). */
export function handleSpeechBubble(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || !world.isActiveGameplaySession(session) || r.remaining < 3) {
    return;
  }
  r.u8(); // slotIdx (sender)
  const text = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").slice(0, 120)).trim();
  if (!text) return;
  if (!world.allowChatBurst(p.account.id)) return;
  const w = PacketWriter.withOpcode(25, 3);
  w.str(text);
  w.u8(0); // 0 = literal string (non-zero performs csysstr/csysqstr key lookup!)
  for (const dst of getChatScopeRecipients(world, session)) {
    dst.send(w);
  }
}

/** C->S 47: Guild channel chat -> S->C 17 (sub_4D146C: str formatted, u32 guildId, u8 flag). */
export function handleGuildChat(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!world.isActiveGameplaySession(session) || r.remaining < 4) return;
  const guildId = r.u32();
  const lineCount = r.remaining >= 1 ? r.u8() : 0;
  const lines: string[] = [];
  for (let i = 0; i < Math.min(4, lineCount) && r.remaining >= 2; i++) {
    const clean = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_CHAT_TEXT_LEN));
    if (clean) lines.push(clean);
  }
  if (lines.length === 0) return;

  // Match cached local guild member first so chat-throttled bursts & guildless spammers
  // cannot trigger unthrottled SQLite reads on every packet, while still refreshing stale
  // memberships (e.g. kick or external DB join) under burst limits.
  if (!session.primary) return;
  const findLocalSender = () =>
    guildId !== 0
      ? session.players.find((pl) => pl.character.guild_id === guildId)
      : session.players.find((pl) => pl.character.guild_id > 0);
  let sender = findLocalSender();
  if (sender) {
    if (!world.allowChatBurst(sender.account.id)) return;
    sender.character = world.db.getCharacterById(sender.character.id) ?? sender.character;
    if (sender.character.guild_id <= 0 || (guildId !== 0 && sender.character.guild_id !== guildId)) {
      return;
    }
  } else {
    if (!world.allowQueryBurst(session.primary.account.id)) return;
    for (const pl of session.players) {
      pl.character = world.db.getCharacterById(pl.character.id) ?? pl.character;
    }
    sender = findLocalSender();
    if (!sender || sender.character.guild_id <= 0) return;
    if (!world.allowChatBurst(sender.account.id)) return;
  }
  const activeGuildId = sender.character.guild_id;

  const members = world.getGuildOnlineSessions(activeGuildId);
  for (const line of lines) {
    const w = PacketWriter.withOpcode(17, 3);
    w.str(`[公會] ${sender.character.nickname} : ${line}`);
    w.u32(activeGuildId);
    w.u8(0);
    for (const m of members) m.send(w);
  }
}

/** C->S 72: Global megaphone broadcast -> S->C 80 (u8 megaType, u8 lineCnt, lineCnt * str). */
export function handleMegaphone(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || !world.isActiveGameplaySession(session) || r.remaining < 3) return;
  const playerIdx = r.u8();
  const megaType = r.u8();
  const lineCount = Math.min(3, r.u8());
  const lines: string[] = [];
  for (let i = 0; i < lineCount && r.remaining >= 2; i++) {
    const clean = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_MEGAPHONE_LINE_LEN));
    if (clean) lines.push(clean);
  }
  if (lines.length === 0) return;
  const sender = session.players[playerIdx];
  if (!sender) return;

  const now = Date.now();
  const lastAt = Math.max(session.lastMegaphoneAt, world.lastMegaphoneByCharId.get(sender.character.id) ?? 0);
  if (lastAt > 0 && now >= lastAt && now - lastAt < world.config.rateLimits.megaphoneCooldownMs) {
    world.metrics.megaphoneRateLimited++;
    return;
  }
  // Guard failed insufficient-Lucci retries & megaphoneCooldownMs=0 global broadcasts via chat burst limiter.
  if (!world.allowChatBurst(sender.account.id)) return;
  // Charge the global megaphone Lucci fee atomically inside a transaction.
  const megaFee = world.config.economy.megaphoneFee;
  const charged = world.db.db.transaction((): boolean => {
    const fresh = world.db.getCharacterById(sender.character.id);
    if (!fresh || fresh.lucci < megaFee) return false;
    if (megaFee > 0) world.db.adjustLucci(sender.character.id, -megaFee);
    return true;
  })();
  if (!charged) {
    sendSystemNotice(session, `廣播需要 ${megaFee} 魯幣`);
    return;
  }
  const freshSender = world.syncCharacterCache(sender.character.id);
  if (megaFee > 0 && freshSender) {
    pushShopLucci(world, sender.character.id, freshSender.lucci);
  }
  session.lastMegaphoneAt = now;
  world.setBoundedCharEntry(world.lastMegaphoneByCharId, sender.character.id, now);

  const formatted = lines.map((l, idx) => (idx === 0 ? `${sender.character.nickname} : ${l}` : l));
  const w = PacketWriter.withOpcode(80, 3);
  w.u8(megaType);
  w.u8(formatted.length);
  for (const line of formatted) w.str(line);
  for (const dst of world.sessions) {
    if (world.isActiveGameplaySession(dst)) {
      dst.send(w);
    }
  }
}

/** C->S 66: Lookup detailed player profile -> S->C 73 (PUserInfoResult, TW v34 exact). */
export function handleUserInfoQuery(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 2) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const targetName = r.str().trim();
  const isSelf = r.remaining >= 1 ? r.u8() !== 0 : false;
  const playerIdx = r.remaining >= 1 ? r.u8() : 0;

  const ch = targetName ? world.db.getCharacterByNickname(targetName) : null;
  const w = PacketWriter.withOpcode(73, 3);
  if (!ch) {
    writeUserInfoResult(w, { found: false });
    session.send(w);
    return;
  }

  const onlineSess = world.findActiveGameplay(ch.id);
  const room =
    onlineSess && onlineSess.roomId !== null
      ? world.getRoom(onlineSess.roomChannelId ?? onlineSess.channelId, onlineSess.roomId)
      : undefined;
  const channelDef = room
    ? world.getChannel(room.channelId)
    : onlineSess
      ? world.getChannel(onlineSess.channelId)
      : undefined;
  const isRealSelf = session.players.some((pl) => pl.character.id === ch.id);

  writeUserInfoResult(w, {
    found: true,
    isSelf,
    includeEmail: isRealSelf,
    playerIdx,
    character: ch,
    online: Boolean(onlineSess),
    channelId: channelDef?.id ?? 0,
    channelName: channelDef?.name ?? "",
    roomId: room?.roomId ?? 0,
    roomTitle: room?.title ?? "",
    couple: world.db.getCouple(ch.id),
    guild: ch.guild_id > 0 ? world.db.getGuildById(ch.guild_id) : null,
  });
  session.send(w);
}

/** C->S 68: Lookup player location (/find) -> S->C 74 (sub_4CDD43). */
export function handleFindPlayer(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 2) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const targetName = r.str().trim();
  const ch = targetName ? world.db.getCharacterByNickname(targetName) : null;
  const w = PacketWriter.withOpcode(74, 3);
  if (!ch) {
    // sub_4CDD43 else branch: NotRegisteredId (no trailing bytes)
    w.u8(0);
    session.send(w);
    return;
  }
  const rawSqSess = world.findOnlineOnService(ch.id, "square");
  const sqSess = rawSqSess && world.isActiveGameplaySession(rawSqSess) ? rawSqSess : undefined;
  const rawShSess = world.findOnlineOnService(ch.id, "shop");
  const shSess = rawShSess && world.isActiveGameplaySession(rawShSess) ? rawShSess : undefined;
  const rawChSess = world.findOnlineOnService(ch.id, "channel");
  const chSess = rawChSess && world.isActiveGameplaySession(rawChSess) ? rawChSess : undefined;
  const onlineSess = chSess ?? sqSess ?? shSess;
  if (!onlineSess) {
    w.u8(0);
    session.send(w);
    return;
  }
  const roomSess =
    chSess && chSess.roomId !== null
      ? chSess
      : sqSess && sqSess.roomId !== null
        ? sqSess
        : undefined;
  const room =
    roomSess && roomSess.roomId !== null
      ? world.getRoom(roomSess.roomChannelId ?? roomSess.channelId, roomSess.roomId)
      : undefined;
  // sub_4CDD43 L88-96: str name, u8 state (1=ch/room, 10=square, 11=shop), u32 chId, str chName, u16 roomId, str roomTitle, u8 extra
  const inActiveSquare = Boolean(sqSess && sqSess.squareSlot >= 0);
  const reportRoom = inActiveSquare ? undefined : room;
  const channelDef = reportRoom
    ? world.getChannel(reportRoom.channelId)
    : inActiveSquare && sqSess
      ? world.getChannel(sqSess.channelId)
      : world.getChannel(onlineSess.channelId);
  const state = inActiveSquare ? 10 : reportRoom ? 1 : shSess ? 11 : 1;
  w.u8(1);
  w.str(ch.nickname);
  w.u8(state);
  w.u32(channelDef?.id ?? 0);
  w.str(channelDef?.name ?? "");
  w.u16(reportRoom?.roomId ?? 0);
  w.str(reportRoom?.title ?? "");
  w.u8(0);
  session.send(w);
}

/** C->S 65: Save MyInfo profile. */
export function handleSaveProfile(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 13) return;
  const playerIdx = r.u8();
  const p = session.players[playerIdx];
  if (!p) return;
  r.str(); // name (read-only)
  if (r.remaining < 2) return;
  r.str(); // field2
  if (r.remaining < 1) return;
  const gender = r.u8() === 1 ? 1 : 0;
  if (r.remaining < 2) return;
  const region = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_TARGET_NAME_LEN));
  if (r.remaining < 1) return;
  r.u8(); // flag
  if (r.remaining < 2) return;
  const email = r.str().replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 64);
  if (r.remaining < 2) return;
  const intro = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_CHAT_TEXT_LEN));
  if (!world.allowMemoBurst(p.account.id)) return;
  const cur = p.character;
  if (cur.gender !== gender || cur.region !== region || cur.email !== email || cur.intro !== intro) {
    world.db.updateCharacterProfile(cur.id, { gender, region, email, intro });
    world.syncCharacterCache(cur.id);
  }
  sendSystemNotice(session, "個人資料已儲存");
}

/** C->S 71: Update player busy/invite flag. */
export function handleUpdateStatusFlag(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 1) return;
  const flag = r.u8();
  if (p.character.status_flag === flag) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  world.db.updateCharacterStatusFlag(p.character.id, flag);
  world.syncCharacterCache(p.character.id);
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

/** C->S 73: Sync selected character ID(s) (capped at 2 local players; rejects unloaded/OOB CBomberAttr indices). */
export function handleSyncSelectedChar(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 1) return;
  const count = Math.min(2, r.u8(), r.remaining);
  for (let i = 0; i < count; i++) {
    const cid = r.u8() & 0x3f;
    if (!isValidTwV34SelectedCharId(cid)) continue;
    const p = session.players[i];
    if (p && p.character.char_id !== cid) {
      if (!world.allowWriteBurst(p.account.id)) continue;
      world.db.updateCharacterCharId(p.character.id, cid);
      p.character.char_id = cid;
      world.syncCharacterCache(p.character.id);
    }
  }
}

/**
 * C->S 43 (sub_5A3B6A): Quest accept / advance (u8 playerIdx, u32 questId, u32 param)
 * -> S->C 248 (CStage::sub_4DBE62 / CQuestDlg::sub_5A45D7 -> sub_64AEF9 + optional sub_64AC4E).
 * TW wire (HasFlag(34)=False): u8 playerIdx, u32 questId, u32 recordCnt, recordCnt*raw(36), u8 hasActive,
 * [if hasActive!=0: u32 activeCnt, activeCnt*(u32 questId, u8 flag, 6*u32 progress)].
 */
export function handleQuestAdvance(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  const playerIdx = r.remaining >= 1 ? r.u8() : 0;
  const questId = r.remaining >= 4 ? r.u32() : 0;
  const step = r.remaining >= 4 ? r.u32() : r.remaining >= 1 ? r.u8() : 1;
  const target = session.players[playerIdx] ?? p;
  const replyIdx = session.players[playerIdx] ? playerIdx : 0;
  // Persist only server-whitelisted incomplete quest IDs whose prerequisite (if any) is completed,
  // blocking both unbounded SQLite `quests` writes and pre-advancing locked chain quests.
  const questDef = world.questMap.get(questId);
  if (questDef && world.allowQueryBurst(target.account.id)) {
    const prereqOk =
      questDef.prereqQuestId === undefined ||
      (world.db.getQuest(target.character.id, questDef.prereqQuestId)?.completed ?? 0) !== 0;
    if (prereqOk) {
      const existing = world.db.getQuest(target.character.id, questId);
      if ((!existing || existing.completed === 0) && world.allowMemoBurst(target.account.id)) {
        world.db.advanceQuest(target.character.id, questId, step, false);
      }
    }
  }

  const w = PacketWriter.withOpcode(248, 3);
  w.u8(replyIdx);
  w.u32(questId);
  w.u32(0); // sub_64AEF9: recordCnt = 0 (unconditional; HasFlag(34) is TW=False)
  w.u8(0); // hasActive = 0 (skip sub_64AC4E)
  session.send(w);
}

/**
 * C->S 44 (sub_59F41B): Quest complete / claim reward (u8 playerIdx, u32 questId, u32 param)
 * -> S->C 248 + Lucci bonus.
 */
export function handleQuestComplete(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  const playerIdx = r.remaining >= 1 ? r.u8() : 0;
  const questId = r.remaining >= 4 ? r.u32() : 0;
  if (r.remaining >= 4) r.u32(); // param
  const target = session.players[playerIdx] ?? p;
  const replyIdx = session.players[playerIdx] ? playerIdx : 0;

  const questDef = world.questMap.get(questId);
  // Only reward server-whitelisted quests once per character when all configured prerequisites hold (atomic DB transaction).
  let isCompletedRecord = false;
  if (!questDef) {
    if (!world.allowQueryBurst(target.account.id)) return;
  } else {
    if (!world.allowWriteBurst(target.account.id)) return;
    const rewarded = world.db.db.transaction((): { lucci?: number; exp?: number; level?: number } | null => {
      const existing = world.db.getQuest(target.character.id, questId);
      if (existing && existing.completed !== 0) {
        isCompletedRecord = true;
        return null;
      }
      if (questDef.prereqQuestId !== undefined) {
        const prereq = world.db.getQuest(target.character.id, questDef.prereqQuestId);
        if (!prereq || prereq.completed === 0) return null;
      }
      if (questDef.requireAdvance && !existing) return null;
      if (questDef.minStep !== undefined && (!existing || existing.step < questDef.minStep)) return null;
      if (
        questDef.minLevel !== undefined ||
        questDef.minMatches !== undefined ||
        questDef.minWins !== undefined
      ) {
        const fresh = world.db.getCharacterById(target.character.id);
        if (!fresh) return null;
        if (questDef.minLevel !== undefined && fresh.level < questDef.minLevel) return null;
        if (questDef.minWins !== undefined && fresh.wins < questDef.minWins) return null;
        if (
          questDef.minMatches !== undefined &&
          fresh.wins + fresh.losses + fresh.draws < questDef.minMatches
        ) {
          return null;
        }
      }
      const completionStep = Math.max(existing?.step ?? 0, questDef.minStep ?? 1);
      world.db.advanceQuest(target.character.id, questId, completionStep, true);
      isCompletedRecord = true;
      const out: { lucci?: number; exp?: number; level?: number } = {};
      if (questDef.rewardLucci > 0) {
        out.lucci = world.db.adjustLucci(target.character.id, questDef.rewardLucci);
      }
      if (questDef.rewardExp > 0) {
        const progressed = world.db.addCharacterExp(target.character.id, questDef.rewardExp);
        if (progressed) {
          out.exp = progressed.exp;
          out.level = progressed.level;
        }
      }
      return out;
    })();
    if (rewarded !== null) {
      if (rewarded.lucci !== undefined) target.character.lucci = rewarded.lucci;
      if (rewarded.exp !== undefined) target.character.exp = rewarded.exp;
      if (rewarded.level !== undefined) target.character.level = rewarded.level;
      world.syncCharacterCache(target.character.id);
      if (rewarded.lucci !== undefined) {
        pushShopLucci(world, target.character.id, rewarded.lucci);
      }
    }
  }

  const w = PacketWriter.withOpcode(248, 3);
  w.u8(replyIdx);
  w.u32(questId);
  w.u32(0); // sub_64AEF9: recordCnt = 0 (unconditional; each record is 0x24 = 36 bytes)
  if (isCompletedRecord) {
    w.u8(1); // hasActive = 1 -> sub_64AC4E: u32 cnt, cnt * (u32 questId, u8 flag, 6 * u32)
    w.u32(1);
    w.u32(questId);
    w.u8(0); // completed (inactive) — sub_64AC4E reads 6 * u32 in BOTH flag!=0 and flag==0 branches!
    for (let i = 0; i < 6; i++) w.u32(0);
  } else {
    // Unknown quest or unmet prerequisite: do NOT fabricate a completed record.
    w.u8(0);
  }
  session.send(w);
}

/** C->S 105 (sub_488713): Report abusive player (str target, u16 reason, u8 sub, str desc, u8 hasFlag32). */
export function handleReportPlayer(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  const now = Date.now();
  const lastAt = Math.max(session.lastReportAt, world.lastReportByCharId.get(p.character.id) ?? 0);
  if (lastAt > 0 && now >= lastAt && now - lastAt < world.config.rateLimits.reportCooldownMs) {
    world.metrics.reportRateLimited++;
    return;
  }
  if (!world.allowWriteBurst(p.account.id)) return;
  const targetName = r.remaining >= 2 ? r.str().replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_TARGET_NAME_LEN) : "";
  const reasonCode = r.remaining >= 2 ? r.u16() : r.remaining >= 1 ? r.u8() : 0;
  const subCode = r.remaining >= 1 ? r.u8() : 0;
  const description = r.remaining >= 2 ? r.str().replace(/[\x00-\x1f\x7f]/g, "").slice(0, 400) : "";
  if (r.remaining >= 1) r.u8(); // hasFlag32
  session.lastReportAt = now;
  world.setBoundedCharEntry(world.lastReportByCharId, p.character.id, now);
  const targetCharId = targetName ? (world.db.getCharacterByNickname(targetName)?.id ?? 0) : 0;
  const id = world.db.addReport(
    p.character.id,
    targetName,
    reasonCode,
    subCode,
    description,
    undefined,
    undefined,
    targetCharId,
  );
  if (id !== null) {
    sendSystemNotice(session, `已收到檢舉回報 (${targetName || "未知"})`);
  }
}

/** C->S 106: Request server timestamp -> S->C 18 (serverTimeMs, clientEchoMs=0). */
export function handleRequestServerTime(session: ClientSession): void {
  const w = PacketWriter.withOpcode(18, 3);
  w.u32(Date.now() >>> 0);
  w.u32(0);
  session.send(w);
}

/** C->S 364: Slash / GM command (privileged commands require accounts.is_gm = 1 unless BNB_OPEN_GM_COMMANDS=true). */
export function handleSlashCommand(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const cmd = r.remaining >= 2 ? r.str().trim().toLowerCase() : "";
  const args = r.remaining >= 2 ? r.str().trim() : "";

  const isPrivileged =
    cmd === "/lucci" ||
    cmd === "/cash" ||
    cmd === "/notice" ||
    cmd === "/kick" ||
    cmd === "/ban" ||
    cmd === "/unban" ||
    cmd === "/give" ||
    cmd === "/who" ||
    cmd === "/help";
  if (isPrivileged) {
    const freshAcc = world.db.getAccountById(p.account.id);
    if (freshAcc) p.account = freshAcc;
    if (!world.config.enableOpenGmCommands && freshAcc?.is_gm !== 1) {
      world.logger.warn("gm.command.denied", {
        cmd,
        accountId: p.account.id,
        username: p.account.username,
        charId: p.character.id,
        nickname: p.character.nickname,
        remote: session.remoteAddress,
      });
      sendSystemNotice(session, "權限不足：此指令僅限 GM 使用");
      return;
    }
  }

  if (cmd === "/lucci") {
    const raw = args.trim();
    const maxGrant = world.config.economy.gmMaxGrantAmount;
    const amt = /^\d+$/.test(raw) ? Math.min(maxGrant, Number(raw)) : 0;
    if (amt > 0) {
      const bal = world.db.adjustLucci(p.character.id, amt);
      world.syncCharacterCache(p.character.id);
      world.logger.info("gm.lucci.grant", {
        accountId: p.account.id,
        username: p.account.username,
        charId: p.character.id,
        nickname: p.character.nickname,
        amount: amt,
        balance: bal,
        openGmMode: world.config.enableOpenGmCommands,
        remote: session.remoteAddress,
      });
      pushShopLucci(world, p.character.id, bal);
      sendSystemNotice(session, `已增加 ${amt} 魯幣，目前餘額 ${bal}`);
    } else {
      sendSystemNotice(session, "用法：/lucci <正整數>");
    }
  } else if (cmd === "/cash") {
    const raw = args.trim();
    const maxGrant = world.config.economy.gmMaxGrantAmount;
    const amt = /^\d+$/.test(raw) ? Math.min(maxGrant, Number(raw)) : 0;
    if (amt > 0) {
      const bal = world.db.adjustCash(p.account.id, amt);
      world.syncAccountCache(p.account.id);
      world.logger.info("gm.cash.grant", {
        accountId: p.account.id,
        username: p.account.username,
        charId: p.character.id,
        nickname: p.character.nickname,
        amount: amt,
        balance: bal,
        openGmMode: world.config.enableOpenGmCommands,
        remote: session.remoteAddress,
      });
      const balPkt = PacketWriter.withOpcode(199, 3);
      balPkt.u32(bal);
      balPkt.u8(1);
      session.send(balPkt);
      pushShopCash(world, p.account.id, bal, session);
      sendSystemNotice(session, `已增加 ${amt} 點數，目前餘額 ${bal}`);
    } else {
      sendSystemNotice(session, "用法：/cash <正整數>");
    }
  } else if (cmd === "/notice") {
    const cleanNotice = args.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_BROADCAST_TEXT_LEN);
    if (cleanNotice) {
      let recipients = 0;
      for (const s of world.sessions) {
        // CStage::sub_4E01B6: ONLY noticeType=0 reads `str`; types 1 & 2 read `u32 mins` countdown!
        if (world.isActiveGameplaySession(s)) {
          sendSystemNotice(s, `[公告] ${cleanNotice}`, 0);
          recipients++;
        }
      }
      world.logger.info("gm.notice.broadcast", {
        accountId: p.account.id,
        username: p.account.username,
        charId: p.character.id,
        nickname: p.character.nickname,
        recipients,
        text: cleanNotice,
        openGmMode: world.config.enableOpenGmCommands,
        remote: session.remoteAddress,
      });
    } else {
      sendSystemNotice(session, "用法：/notice <公告內容>");
    }
  } else if (cmd === "/kick") {
    const targetNick = args.split(/\s+/)[0]?.replace(/[\x00-\x1f\x7f]/g, "").trim() ?? "";
    if (!targetNick) {
      sendSystemNotice(session, "用法：/kick <角色暱稱>");
      return;
    }
    const targetChar = getCharacterOrNotify(world, session, targetNick);
    if (!targetChar) return;
    const kicked = disconnectAccountSessions(world, targetChar.account_id, "您已被 GM 踢出伺服器");
    world.logger.info("gm.kick", {
      gmAccountId: p.account.id,
      gmNickname: p.character.nickname,
      targetAccountId: targetChar.account_id,
      targetCharId: targetChar.id,
      targetNickname: targetChar.nickname,
      sessionsClosed: kicked,
      openGmMode: world.config.enableOpenGmCommands,
      remote: session.remoteAddress,
    });
    sendSystemNotice(session, `已踢出 ${targetChar.nickname}（中斷 ${kicked} 個連線）`);
  } else if (cmd === "/ban") {
    const parts = args.split(/\s+/).filter(Boolean);
    const targetNick = parts[0]?.replace(/[\x00-\x1f\x7f]/g, "").trim() ?? "";
    if (!targetNick) {
      sendSystemNotice(session, "用法：/ban <角色暱稱> [小時數|perm] [原因]");
      return;
    }
    const targetChar = getCharacterOrNotify(world, session, targetNick);
    if (!targetChar) return;
    if (targetChar.account_id === p.account.id) {
      sendSystemNotice(session, "無法封鎖自己的帳號");
      return;
    }
    const durToken = parts[1]?.toLowerCase() ?? "perm";
    if (/^-\d+$/.test(durToken)) {
      sendSystemNotice(session, "用法：/ban <角色暱稱> [小時數|perm] [原因]（小時數須為正整數或 perm）");
      return;
    }
    let banUntil = PERMANENT_BAN_SENTINEL_MS;
    let label = "永久";
    let reasonStartIdx = 1;
    if (durToken === "perm" || durToken === "permanent" || durToken === "0") {
      reasonStartIdx = parts.length >= 2 ? 2 : 1;
    } else if (/^\d+$/.test(durToken)) {
      const hours = Math.min(24 * 365 * 10, Math.max(1, Number(durToken)));
      banUntil = Date.now() + hours * 3_600_000;
      label = `${hours} 小時`;
      reasonStartIdx = 2;
    }
    const reason = parts.slice(reasonStartIdx).join(" ").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 120);
    world.db.setAccountBan(targetChar.account_id, banUntil);
    const kickMsg = reason ? `您的帳號已被 GM 封鎖（${label}）：${reason}` : `您的帳號已被 GM 封鎖（${label}）`;
    const kicked = disconnectAccountSessions(world, targetChar.account_id, kickMsg);
    world.logger.info("gm.ban", {
      gmAccountId: p.account.id,
      gmNickname: p.character.nickname,
      targetAccountId: targetChar.account_id,
      targetCharId: targetChar.id,
      targetNickname: targetChar.nickname,
      banUntil,
      durationLabel: label,
      reason,
      sessionsClosed: kicked,
      openGmMode: world.config.enableOpenGmCommands,
      remote: session.remoteAddress,
    });
    sendSystemNotice(session, `已封鎖 ${targetChar.nickname}（${label}，中斷 ${kicked} 個連線）`);
  } else if (cmd === "/unban") {
    const targetKey = args.split(/\s+/)[0]?.replace(/[\x00-\x1f\x7f]/g, "").trim() ?? "";
    if (!targetKey) {
      sendSystemNotice(session, "用法：/unban <角色暱稱或帳號>");
      return;
    }
    const byNick = world.db.getCharacterByNickname(targetKey);
    const byAcc = byNick ? world.db.getAccountById(byNick.account_id) : world.db.findAccountByUsername(targetKey);
    if (!byAcc) {
      sendSystemNotice(session, `找不到角色或帳號：${targetKey}`);
      return;
    }
    if (byAcc.ban_until === null) {
      sendSystemNotice(session, `帳號 ${byAcc.username} 目前未被封鎖`);
      return;
    }
    world.db.setAccountBan(byAcc.id, null);
    world.syncAccountCache(byAcc.id);
    world.logger.info("gm.unban", {
      gmAccountId: p.account.id,
      gmNickname: p.character.nickname,
      targetAccountId: byAcc.id,
      targetUsername: byAcc.username,
      openGmMode: world.config.enableOpenGmCommands,
      remote: session.remoteAddress,
    });
    sendSystemNotice(session, `已解除帳號 ${byAcc.username} 的封鎖`);
  } else if (cmd === "/give") {
    const parts = args.split(/\s+/).filter(Boolean);
    const targetNick = parts[0]?.replace(/[\x00-\x1f\x7f]/g, "").trim() ?? "";
    const itemIdRaw = parts[1] ?? "";
    const qtyRaw = parts[2];
    const daysRaw = parts[3];
    if (!targetNick || !/^\d+$/.test(itemIdRaw) || parts.length > 4) {
      sendSystemNotice(session, "用法：/give <角色暱稱> <道具ID> [數量] [天數]");
      return;
    }
    if (qtyRaw !== undefined && (!/^\d+$/.test(qtyRaw) || Number(qtyRaw) < 1)) {
      sendSystemNotice(session, "用法：/give <角色暱稱> <道具ID> [數量(正整數)] [天數(非負整數)]");
      return;
    }
    if (daysRaw !== undefined && !/^\d+$/.test(daysRaw)) {
      sendSystemNotice(session, "用法：/give <角色暱稱> <道具ID> [數量(正整數)] [天數(非負整數)]");
      return;
    }
    const itemId = Number(itemIdRaw);
    const def = world.shopItemMap.get(itemId);
    if (!def) {
      sendSystemNotice(session, `無效的道具 ID：${itemId}`);
      return;
    }
    const targetChar = getCharacterOrNotify(world, session, targetNick);
    if (!targetChar) return;
    const qty = qtyRaw !== undefined ? Math.max(1, Math.min(9999, Number(qtyRaw))) : Math.max(1, def.quantity);
    const days = daysRaw !== undefined ? Math.max(0, Math.min(3650, Number(daysRaw))) : Math.max(0, def.days);
    const now = Date.now();
    const expireMs = days > 0 ? now + days * 86_400_000 : 0;
    let expandedPkg: ReturnType<typeof expandPackageItems> = null;
    try {
      expandedPkg = expandPackageItems(world.packageMap, world.shopItemMap, def.itemId);
    } catch {
      sendSystemNotice(session, `發放失敗：禮包 ${def.itemId} 定義無效`);
      return;
    }
    const grants =
      expandedPkg && expandedPkg.length > 0
        ? expandedPkg.map((g) => ({
            itemId: g.itemId,
            quantity: Math.max(1, Math.min(9999, g.quantity * (qtyRaw !== undefined && /^\d+$/.test(qtyRaw) ? qty : 1))),
            expireMs:
              daysRaw !== undefined && /^\d+$/.test(daysRaw)
                ? expireMs
                : g.days > 0
                  ? now + g.days * 86_400_000
                  : 0,
            customText: "",
          }))
        : [{ itemId: def.itemId, quantity: qty, expireMs, customText: "" }];
    const expandedCount = expandedPkg?.length ?? 0;
    const addedOk = world.db.db.transaction((): boolean => {
      const needed = world.db.countNewInventorySlotsNeeded(targetChar.id, grants, world.stackableItemIds);
      if (world.db.countInventoryItems(targetChar.id) + needed > world.config.economy.maxInventoryItems) {
        return false;
      }
      for (const g of grants) {
        world.db.addOrStackInventoryItem(
          targetChar.id,
          g.itemId,
          g.quantity,
          g.expireMs,
          "",
          0xff,
          world.isConsumableStackable(g.itemId),
        );
      }
      return true;
    })();
    if (!addedOk) {
      sendSystemNotice(session, `發放失敗：${targetChar.nickname} 背包已滿`);
      return;
    }
    let pushed = 0;
    for (const s of world.sessions) {
      if (s.isAuthenticated && s.players.some((pl) => pl.character.id === targetChar.id)) {
        sendFullInventory(world, s);
        pushed++;
      }
    }
    world.logger.info("gm.give", {
      gmAccountId: p.account.id,
      gmNickname: p.character.nickname,
      targetCharId: targetChar.id,
      targetNickname: targetChar.nickname,
      itemId: def.itemId,
      itemName: def.name,
      quantity: qty,
      days,
      expandedCount,
      sessionsSynced: pushed,
      openGmMode: world.config.enableOpenGmCommands,
      remote: session.remoteAddress,
    });
    const pkgNote = expandedCount > 0 ? `（禮包展開 ${grants.length} 項）` : "";
    sendSystemNotice(
      session,
      `已發放 ${def.name}(${def.itemId}) x${qty}${days > 0 ? ` (${days}天)` : " (永久)"}${pkgNote} 給 ${targetChar.nickname}`,
    );
  } else if (cmd === "/who") {
    const snap = world.getMetricsSnapshot();
    const rawFilter = args.replace(/[\x00-\x1f\x7f]/g, "").trim();
    const filter = foldAsciiLower(rawFilter);
    const names = new Set<string>();
    for (const s of world.sessions) {
      if (!s.isAuthenticated) continue;
      for (const pl of s.players) {
        if (!filter || foldAsciiLower(pl.character.nickname).includes(filter)) {
          names.add(pl.character.nickname);
        }
      }
    }
    const sample = [...names].slice(0, 12).join(", ");
    const suffix = names.size > 12 ? ` ... 等共 ${names.size} 人` : `（共 ${names.size} 人）`;
    const filterTag = rawFilter ? ` 篩選="${rawFilter}"` : "";
    sendSystemNotice(
      session,
      `[線上] 連線:${snap.sessions} 房間:${snap.rooms} 對戰:${snap.activeMatches} 廣場:${snap.squarePlayers}${filterTag} | ${sample}${suffix}`,
    );
  } else if (cmd === "/help") {
    sendSystemNotice(
      session,
      "GM指令：/lucci <量> /cash <量> /notice <字> /kick <暱稱> /ban <暱稱> [時|perm] [因] /unban <名> /give <暱稱> <ID> [量] [天] /who",
    );
  } else {
    const cleanCmd = cmd.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 64);
    sendSystemNotice(session, `指令已接收: ${cleanCmd}`);
  }
}

/** Revoke pending auth tokens and disconnect all live sessions belonging to `accountId`. */
function disconnectAccountSessions(world: WorldState, accountId: number, noticeText?: string): number {
  for (const [key, tok] of world.authTokens) {
    if (tok.accountId === accountId) world.authTokens.delete(key);
  }
  let closed = 0;
  for (const s of [...world.sessions]) {
    if (!s.players.some((pl) => pl.account.id === accountId)) continue;
    if (noticeText && world.isActiveGameplaySession(s)) {
      sendSystemNotice(s, noticeText, 0);
    }
    s.close();
    closed++;
  }
  return closed;
}

/**
 * S->C 21 (CStage::sub_4E01B6): System notice.
 *   type == 0: `str text` (chat box system announcement)
 *   type == 1: `u32 mins` ("AlertLosingChannelConnection_Ladder")
 *   type == 2: `u32 mins` ("TournamentWillSoonBegin")
 */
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

/**
 * Send a system chat notice (`S->C 21`, sub_4E01B6 — CStage vtable[+212] handler).
 */
export function sendSystemNotice(session: ClientSession, text: string, noticeType: 0 = 0): void {
  if (session.closed) return;
  const w = PacketWriter.withOpcode(21, 3);
  w.u8(noticeType);
  w.str(text);
  session.send(w);
}

function getChatScopeRecipients(world: WorldState, session: ClientSession): ClientSession[] {
  if (session.roomId !== null) {
    const room = world.getRoom(session.roomChannelId ?? session.channelId, session.roomId);
    if (room) return world.getRoomSessions(room);
  }
  if (session.service === "square") {
    if (session.squareSlot < 0) return [];
    const seen = new Set<ClientSession>();
    for (const p of world.squarePlayers.values()) {
      if (!p.session.closed) seen.add(p.session);
    }
    return [...seen];
  }
  if (session.service === "shop") {
    return world.isActiveGameplaySession(session) ? [session] : [];
  }
  return world.getLobbySessions(session.channelId);
}
