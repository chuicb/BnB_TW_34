/**
 * Phase 4: Social systems — Memo (300..303, 393), Couple (306..309), and Guild (335..357).
 *
 * Every emitted S->C opcode & field audited directly against CA.exe.c (TW v34):
 *   Memo:
 *     S->C 242 (sub_49C1ED): send memo result (NOT 228!)
 *     S->C 243 (sub_49CDCF): u8 15, u8 cnt, cnt*(u32 id, str from, str body, 4*u16 date, u8 read) (NOT 230!)
 *     S->C 244 / 245:        delete memo result (NOT 231!)
 *     S->C 246 (sub_66C92C): u8 hasUnread (NOT 229!)
 *   Couple:
 *     S->C 250 (sub_63FA88): couple list / summary (C->S 306)
 *     S->C 251 (sub_63DD3F): u8 targetIdx, str fromName, str msg, u8 ringType (NOT 242!)
 *     S->C 252 (sub_63FD1D): u8 result, u8 playerIdx, str nameA, str nameB, u8 flag (NOT 243!)
 *     S->C 254 (sub_63FCE9): u8 result (NOT 244!)
 *   Guild:
 *     S->C 292 (sub_5AC6F9): u16 cnt, cnt * GuildBrief, u32 totalCount (total AT END!)
 *     S->C 293 (sub_5AC8D6): u16 cnt, cnt * GuildBrief (no trailing total!)
 *     S->C 294 (sub_5B735C): u32 total, u16 cnt, cnt * (u32 id, str author, str titleOrBody, str date)
 *     S->C 295 (sub_5BDDF3): u32 myGrade, u8 hasGuild, [if!=0: 16-field GuildStageInfo] (C->S 335)
 *     S->C 296 (sub_5AEFAE): u8 1=MakeGuildSuccess (str name, u32 guildId), 0=fail (NOT 300!)
 *     S->C 297 (sub_5BB9A0): u16 cnt, cnt * GuildMember (search guild members, NOT 302!)
 *     S->C 298 (sub_4DFC86): u8 code (0=CannotJoinGuild, 1=GuildJoinSuccess [+u32 guildId, u32 mark],
 *                            2=GuildWaitRequest, 3=CannotJoinOverflow, 4=CannotJoinLevellimit), u8 pIdx, str name (C->S 340)
 *     S->C 299 (sub_5BC339): u32 ok (1=GuildQuitSuccess + clears client guild state, 0=fail) (C->S 341)
 *     S->C 300 (sub_5B1317): member manage result (u8 ok, u8 action, u8 extra) (C->S 339, NOT 296!)
 *     S->C 301 (sub_5BB834): u16 cnt, cnt * GuildMember (C->S 345)
 *     S->C 302 (sub_5B591F): u16 cnt, cnt * GuildMember (C->S 346 admin member list)
 *     S->C 303 (sub_5B57E1): u16 cnt, cnt * (str nick, u32 level, str msg, str date) (C->S 347)
 *     S->C 304 (sub_5AE71D): u8 1=IsExistGuild (taken), 0=available (C->S 349)
 *     S->C 305 (sub_5BE8B7): u16 cnt, cnt * (u32 id, str title, str body, str date) (C->S 348 notice list!)
 *     S->C 306 (5B78E7/5C0586): 12-field GuildDetail directly (NO leading u8!) (C->S 350)
 *     S->C 309 (sub_5BC7C1): u8 action, u8 ok (1=ok; <=1 reloads BBS, 2..4 triggers C->S 348) (C->S 338 board/notice CRUD!)
 *     S->C 310 (sub_5BFE59): pending/self guild summary (str name, str masterName, u32 guildId) (C->S 353!)
 *     S->C 311 (sub_4E0571): guild invite dialog to target (C->S 354)
 *     S->C 312 (sub_5BD11B): u8 ok (1=GuildInfoChangeSuccess), [if!=0: u8 joinMode, u32 minLevel] (C->S 352 settings!)
 *     S->C 313 (0059A573):   u8 ok (1=CancelGuildJoinWait + sub_4DC7EC(pIdx,0)) (C->S 355 cancel join wait!)
 *     S->C 314 (sub_5BE9D6): pending request count (C->S 356, NOT 311!)
 *     S->C 315 (sub_4E092D): guild invite refusal to inviter (C->S 354 Square / C->S 357)
 *     S->C 316 (sub_5BE9D6): (empty) UserBannedGuild push when kicked
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import {
  clampCoupleRingLevel,
  formatDateStr,
  fromClientGuildGrade,
  toClientGuildGrade,
  TW_TZ_OFFSET_MS,
  writeGuildBrief,
  writeGuildDetail,
  writeGuildMember,
  writeGuildStageInfo,
} from "../codec/structs.ts";
import { MAX_RX_PACKET_LEN } from "../crypto/framing.ts";
import type { AuthenticatedPlayer, ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";
import { pushShopLucci } from "./balancePush.ts";
import { codePointLength, MAX_CHAT_TEXT_LEN, MAX_GUILD_BOARD_POST_LEN, MAX_GUILD_NOTICE_BODY_LEN, MAX_GUILD_NOTICE_TITLE_LEN, MAX_MEMO_BODY_LEN, MAX_TARGET_NAME_LEN, stripControlChars, TW34_NAME_MAX } from "../util/text.ts";
import { hasUnencodableCp950 } from "../codec/cp950.ts";
import { pushSquareAvatarRefresh } from "./squareRefresh.ts";

/**
 * Resolve the acting local player on a 1P/2P session from a client-supplied nickname.
 * Only matches characters authenticated on THIS socket (never allows cross-session spoofing);
 * falls back to `session.primary` when empty or unrecognized.
 */
function resolveSessionPlayerByNick(
  session: ClientSession,
  rawNick: string,
): { player: AuthenticatedPlayer; playerIdx: number } | null {
  const trimmed = rawNick.trim();
  if (trimmed.length > 0) {
    for (let i = 0; i < session.players.length; i++) {
      const pl = session.players[i]!;
      if (pl.character.nickname === trimmed) {
        return { player: pl, playerIdx: i };
      }
    }
    const lower = trimmed.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32));
    for (let i = 0; i < session.players.length; i++) {
      const pl = session.players[i]!;
      if (pl.character.nickname.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32)) === lower) {
        return { player: pl, playerIdx: i };
      }
    }
  }
  const primary = session.primary;
  return primary ? { player: primary, playerIdx: 0 } : null;
}

/**
 * Zero-DB cache lookup mirroring `resolveSessionPlayerByGuild` so guild write handlers
 * (`C->S 338/339/352`) can enforce per-account burst limits BEFORE issuing SQLite reads.
 */
function findCachedSessionPlayerByGuild(
  session: ClientSession,
  guildId: number,
  requireOfficer = false,
): AuthenticatedPlayer | null {
  if (guildId <= 0 || session.players.length === 0) return null;
  let memberMatch: AuthenticatedPlayer | null = null;
  for (const pl of session.players) {
    if (pl.character.guild_id === guildId) {
      if (!requireOfficer) return pl;
      if (pl.character.guild_grade > 0 && pl.character.guild_grade <= 2) return pl;
      if (!memberMatch) memberMatch = pl;
    }
  }
  return memberMatch;
}

/**
 * Resolve the acting local player on a 1P/2P session for guild packets that carry only `guildId`
 * (no `selfNick` or `playerIdx`). Refreshes each local player's character row from DB and prefers
 * a member (or officer when `requireOfficer` is true) of `guildId` on THIS socket only.
 */
function resolveSessionPlayerByGuild(
  world: WorldState,
  session: ClientSession,
  guildId: number,
  requireOfficer = false,
): AuthenticatedPlayer | null {
  if (session.players.length === 0) return null;
  let memberMatch: AuthenticatedPlayer | null = null;
  for (const pl of session.players) {
    const fresh = world.db.getCharacterById(pl.character.id) ?? pl.character;
    pl.character = fresh;
    if (guildId > 0 && fresh.guild_id === guildId) {
      if (!requireOfficer) return pl;
      if (fresh.guild_grade > 0 && fresh.guild_grade <= 2) return pl;
      if (!memberMatch) memberMatch = pl;
    }
  }
  return memberMatch ?? session.primary ?? null;
}

// ======================== MEMO SYSTEM ========================

/** C->S 300: Send memo -> S->C 242 (sub_49C1ED) + S->C 246 unread notify. */
export function handleSendMemo(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 6) return;
  const senderNick = r.str(); // resolved strictly against session.players (blocks cross-session spoofing!)
  const resolved = resolveSessionPlayerByNick(session, senderNick);
  if (!resolved || r.remaining < 4) return;
  const p = resolved.player;
  const receiverName = r.str().trim().slice(0, MAX_TARGET_NAME_LEN);
  if (r.remaining < 2) return;
  const body = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_MEMO_BODY_LEN));

  const w = PacketWriter.withOpcode(242, 3);
  // sub_49C1ED L61: codes start at 10 (10=MessageSuccess, 11=WrongIDForSMS, 12=CannotSendMsgMySelf, 13=WrongLengthSMS, 14=BoxFull, 17=NoLucci)
  // Validate empty receiver, self-memo, and empty body BEFORE querying SQLite so blank memos
  // cannot act as an unthrottled zero-quota nickname enumeration oracle (11 vs 13).
  if (!receiverName) {
    w.u8(11); // WrongIDForSMS
    session.send(w);
    return;
  }
  if (receiverName === p.character.nickname) {
    w.u8(12); // CannotSendMsgMySelf
    session.send(w);
    return;
  }
  if (body.length === 0) {
    w.u8(13); // WrongLengthSMS
    session.send(w);
    return;
  }
  if (!world.allowQueryBurst(p.account.id)) {
    w.u8(14); // throttle cleanly without leaking existence or hanging client dialog
    session.send(w);
    return;
  }
  const receiver = world.db.getCharacterByNickname(receiverName);
  if (!receiver) {
    w.u8(11); // WrongIDForSMS
    session.send(w);
    return;
  }
  if (receiver.id === p.character.id) {
    w.u8(12); // CannotSendMsgMySelf
    session.send(w);
    return;
  }
  if (!world.allowMemoBurst(p.account.id)) {
    w.u8(14); // throttle cleanly without hanging client dialog
    session.send(w);
    return;
  }
  if (
    !world.db.tryAddMemo(
      receiver.id,
      p.character.nickname,
      body,
      world.config.economy.maxMemosPerChar,
      p.character.id,
    )
  ) {
    w.u8(14); // BoxFull
    session.send(w);
    return;
  }
  w.u8(10); // MessageSuccess / MessageSuccessCouple
  session.send(w);

  const online = world.findOnlineOnService(receiver.id, "channel");
  if (online && !online.closed && online.channelId > 0) {
    const notify = PacketWriter.withOpcode(246, 3);
    notify.u8(Math.min(255, world.db.countUnreadMemos(receiver.id)));
    online.send(notify);
  }
}

/** C->S 301: List memos or check unread count -> S->C 246 / S->C 243 (sub_49CDCF). */
export function handleListMemos(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 2) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const userNick = r.str(); // userName (restricted to session.players)
  const resolved = resolveSessionPlayerByNick(session, userNick);
  if (!resolved) return;
  const p = resolved.player;
  const isAutoCheck = r.remaining >= 1 ? r.u8() !== 0 : false;
  if (isAutoCheck) {
    const w = PacketWriter.withOpcode(246, 3);
    w.u8(Math.min(255, world.db.countUnreadMemos(p.character.id)));
    session.send(w);
    return;
  }

  // sub_49CDCF: u8 15 (inbox tag), u8 count, count*(u32 id, str from, str body, 4*u16 Y/M/D/H, u8 read)
  const allMemos = world.db.getMemos(p.character.id).slice(0, 255);
  const memos: typeof allMemos = [];
  let estBytes = 16;
  for (const m of allMemos) {
    const est = 24 + (m.from_name.length + m.body.length) * 2;
    if (estBytes + est > MAX_RX_PACKET_LEN - 512) break;
    memos.push(m);
    estBytes += est;
  }
  const w = PacketWriter.withOpcode(243, 3);
  w.u8(15); // code == 15: memo list (sub_49CDCF; docs/packets/05 §243)
  w.u8(memos.length);
  for (const m of memos) {
    const rawDate = Number.isFinite(m.created_at) ? new Date(m.created_at + TW_TZ_OFFSET_MS) : null;
    const rawYear = rawDate && Number.isFinite(rawDate.getTime()) ? rawDate.getUTCFullYear() : -1;
    const d = rawDate && rawYear >= 0 && rawYear <= 9999 ? rawDate : new Date(TW_TZ_OFFSET_MS);
    w.u32(m.id);
    w.str(m.from_name);
    w.str(m.body);
    w.u16(d.getUTCFullYear());
    w.u16(d.getUTCMonth() + 1);
    w.u16(d.getUTCDate());
    w.u16(d.getUTCHours());
    w.u8(m.is_read);
  }
  session.send(w);
}

/** C->S 302: Delete single memo -> S->C 244 (sub_497DFC: u8 result only). */
export function handleDeleteMemo(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 6) return;
  const userNick = r.str();
  const resolved = resolveSessionPlayerByNick(session, userNick);
  if (!resolved || r.remaining < 4) return;
  const p = resolved.player;
  const memoId = r.u32();
  if (!world.allowWriteBurst(p.account.id)) return;
  const ok = world.db.deleteMemo(p.character.id, memoId);
  const w = PacketWriter.withOpcode(244, 3);
  w.u8(ok ? 0 : 1);
  session.send(w);
}

/** C->S 303 (CA.exe.c:138788: str userName): Delete all memos -> S->C 245. */
export function handleDeleteAllMemos(world: WorldState, session: ClientSession, r?: PacketReader): void {
  if (!session.primary) return;
  const userNick = r && r.remaining >= 2 ? r.str() : "";
  const resolved = resolveSessionPlayerByNick(session, userNick);
  if (!resolved) return;
  if (!world.allowWriteBurst(resolved.player.account.id)) return;
  world.db.deleteAllMemos(resolved.player.character.id);
  const w = PacketWriter.withOpcode(245, 3);
  w.u8(0);
  session.send(w);
}

/** C->S 393: Mark memo read -> update DB + refresh unread S->C 246. */
export function handleMarkMemoRead(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 6) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const userNick = r.str();
  const resolved = resolveSessionPlayerByNick(session, userNick);
  if (!resolved || r.remaining < 4) return;
  const p = resolved.player;
  const memoId = r.u32();
  world.db.markMemoRead(p.character.id, memoId);
  const w = PacketWriter.withOpcode(246, 3);
  w.u8(Math.min(255, world.db.countUnreadMemos(p.character.id)));
  session.send(w);
}

// ======================== COUPLE SYSTEM ========================

/** C->S 306: Query couple status / list -> S->C 250 (sub_63FA88: u8 cnt, cnt*(u8 has, [u8 lv, str name], u16 annivDays)). */
export function handleCoupleQuery(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const w = PacketWriter.withOpcode(250, 3);
  w.u8(session.players.length);
  for (const p of session.players) {
    const c = world.db.getCouple(p.character.id);
    if (c) {
      w.u8(1); // has couple
      w.u8(clampCoupleRingLevel(c.ring_level));
      w.str(c.partner_name);
    } else {
      w.u8(0);
    }
    w.u16(0); // anniversaryDays (sub_63FA88 L52; if != 0 reads str congratsMsg)
  }
  session.send(w);
}

/** S->C 253 (sub_63FC3C): couple proposal send ack/error (`u8 playerIdx, u8 code, str targetName`). */
function sendCoupleProposeAck(session: ClientSession, playerIdx: number, code: number, targetName: string): void {
  const w = PacketWriter.withOpcode(253, 3);
  w.u8(playerIdx);
  w.u8(code); // 2=pending OK (sets this[pIdx+2]=1), else sub_63ECE0 error dialog
  w.str(targetName);
  session.send(w);
}

/**
 * S->C 252 (sub_63FD1D): couple proposal final result:
 *   `u8 playerIdx, u8 resultCode, str partnerNick, str partnerAltId[, if code==13: u8 ringLevel (1..6)]`
 * IMPORTANT: `playerIdx` is byte 0 and `resultCode` is byte 1; `13` = CoupleSuccess (NOT 0!);
 * `15` = ProposeRejected. Trailing `u8 ringLevel` is read ONLY when `resultCode === 13`.
 * `partnerAltId` is used by sub_63DE06 under TW_FLAG 1 for FriendMgr lookup; passing `""` cleanly
 * falls back to `partnerNick` (`Src`) instead of treating proposal text as a friend account ID.
 */
function sendCoupleResult(
  session: ClientSession,
  playerIdx: number,
  resultCode: number,
  partnerNick: string,
  ringLevel?: number,
): void {
  const w = PacketWriter.withOpcode(252, 3);
  w.u8(playerIdx);
  w.u8(resultCode);
  w.str(partnerNick);
  w.str("");
  if (resultCode === 13) {
    w.u8(clampCoupleRingLevel(ringLevel));
  }
  session.send(w);
}

/**
 * Notify any online proposers with S->C 252(15) and clear `session.pendingProposals`
 * (called on disconnect, duplicate-session kick, and double C->S 6 re-auth so proposers never stay stuck).
 */
export function abortIncomingCoupleProposals(world: WorldState, session: ClientSession): void {
  if (session.pendingProposals.size === 0) return;
  for (const [targetCharId, prop] of session.pendingProposals.entries()) {
    const proposer = world.findActiveGameplay(prop.fromCharId);
    if (proposer && !proposer.closed) {
      const proposerIdx = proposer.players.findIndex((pl) => pl.character.id === prop.fromCharId);
      const targetNick =
        session.players.find((pl) => pl.character.id === targetCharId)?.character.nickname ?? "";
      sendCoupleResult(proposer, proposerIdx >= 0 ? proposerIdx : prop.fromPlayerIdx, 15, targetNick);
    }
  }
  session.pendingProposals.clear();
}

/**
 * C->S 307 (sub_63DCD3): `u8 playerIdx, str targetName, str message[, u8 ringType]`
 * -> S->C 253 (sub_63FC3C) ack/error to sender (`2`=pending, `4`=InvalidID, `5`=CanNotProposeSelf,
 *    `6`=NotSameChennel, `7`=AlreadyCouple, `10`=CanNotCoupleCouple, `12`=CannotProposeToSquareUser)
 * -> S->C 251 (sub_63DD3F) proposal dialog to target on success.
 */
export function handleCouplePropose(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 5) return;
  const playerIdx = r.u8();
  const targetName = stripControlChars(r.str()).trim().slice(0, 64);
  if (r.remaining < 2) return;
  const message = world.filterChat(stripControlChars(r.str()).trim().slice(0, 120));
  const rawRing = r.remaining >= 1 ? r.u8() : 1;
  const ringType = Math.max(1, Math.min(6, rawRing || 1));
  const p = session.players[playerIdx];
  if (!p) return;
  if (!targetName) {
    sendCoupleProposeAck(session, playerIdx, 4, targetName); // InvalidID
    return;
  }
  if (targetName === p.character.nickname) {
    sendCoupleProposeAck(session, playerIdx, 5, targetName); // CanNotProposeSelf
    return;
  }
  if (!world.isActiveGameplaySession(session) || session.channelId <= 0) {
    sendCoupleProposeAck(session, playerIdx, 6, targetName); // NotSameChennel (detached socket; skip DB)
    return;
  }
  if (!world.allowInviteBurst(p.account.id)) return;
  const targetChar = world.db.getCharacterByNickname(targetName);
  if (!targetChar) {
    sendCoupleProposeAck(session, playerIdx, 4, targetName); // InvalidID
    return;
  }
  if (targetChar.id === p.character.id) {
    sendCoupleProposeAck(session, playerIdx, 5, targetChar.nickname); // CanNotProposeSelf
    return;
  }
  const sqTarget = world.findOnlineOnService(targetChar.id, "square");
  if (sqTarget && sqTarget.squareSlot >= 0) {
    sendCoupleProposeAck(session, playerIdx, 12, targetChar.nickname); // CannotProposeToSquareUser
    return;
  }
  const target = world.findOnlineOnService(targetChar.id, "channel");
  if (!target || target.closed || session.channelId <= 0 || target.channelId !== session.channelId) {
    sendCoupleProposeAck(session, playerIdx, 6, targetChar.nickname); // NotSameChennel
    return;
  }
  if (target === session) {
    sendCoupleProposeAck(session, playerIdx, 5, targetChar.nickname); // CanNotProposeSelf
    return;
  }
  if (world.db.getCouple(p.character.id)) {
    sendCoupleProposeAck(session, playerIdx, 10, targetChar.nickname); // CanNotCoupleCouple
    return;
  }
  if (world.db.getCouple(targetChar.id)) {
    sendCoupleProposeAck(session, playerIdx, 7, targetChar.nickname); // AlreadyCouple
    return;
  }

  // Enforce a single active outgoing proposal per proposer: clear any earlier unanswered proposal
  // from this proposer to a different target so one client cannot shotgun proposals to many targets.
  for (const s of world.sessions) {
    if (s.closed || s.pendingProposals.size === 0) continue;
    for (const [prevTargetId, pr] of s.pendingProposals.entries()) {
      if (pr.fromCharId === p.character.id && prevTargetId !== targetChar.id) {
        s.pendingProposals.delete(prevTargetId);
      }
    }
  }

  // If a different player already had an unanswered proposal pending on this target, notify them
  // with S->C 252(15) so their client clears the pending couple flag instead of staying stuck.
  const prevProp = target.pendingProposals.get(targetChar.id);
  if (prevProp && prevProp.fromCharId !== p.character.id) {
    const prevProposer = world.findActiveGameplay(prevProp.fromCharId);
    if (prevProposer && !prevProposer.closed) {
      const prevIdx = prevProposer.players.findIndex((pl) => pl.character.id === prevProp.fromCharId);
      sendCoupleResult(prevProposer, prevIdx >= 0 ? prevIdx : prevProp.fromPlayerIdx, 15, targetChar.nickname);
    }
  }

  const targetIdx = target.players.findIndex((pl) => pl.character.id === targetChar.id);
  target.pendingProposals.set(targetChar.id, {
    fromCharId: p.character.id,
    fromPlayerIdx: playerIdx,
    fromName: p.character.nickname,
    message,
    ringType,
  });
  // Notify proposer with S->C 253(playerIdx, 2, targetName) so CA.exe sets pending flag `this[pIdx+2] = 1`
  sendCoupleProposeAck(session, playerIdx, 2, targetChar.nickname);
  // sub_63DD3F: u8 targetPlayerIdx, str fromName, str msg, u8 ringType
  const ask = PacketWriter.withOpcode(251, 3);
  ask.u8(targetIdx >= 0 ? targetIdx : 0);
  ask.str(p.character.nickname);
  ask.str(message);
  ask.u8(ringType);
  target.send(ask);
}

/** C->S 308 (sub_63DA1C: u8 playerIdx, u8 accept [0=reject, 1=accept]) -> S->C 252 (sub_63FD1D). */
export function handleCoupleReply(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 2) return;
  const playerIdx = r.u8();
  const accept = r.u8() !== 0;
  const p = session.players[playerIdx];
  if (!p) return;
  const prop = session.pendingProposals.get(p.character.id);
  if (!prop) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  session.pendingProposals.delete(p.character.id);

  const proposer = world.findActiveGameplay(prop.fromCharId);
  const proposerIdx = proposer
    ? Math.max(0, proposer.players.findIndex((pl) => pl.character.id === prop.fromCharId))
    : prop.fromPlayerIdx;

  const proposerNick = world.db.getCharacterById(prop.fromCharId)?.nickname ?? prop.fromName;
  if (accept) {
    // Charge couple ring fee atomically unless free/zero, preventing cost-free ring tier spoofing.
    const coupleFee = world.config.economy.coupleRingFee;
    const married = world.db.db.transaction((): boolean => {
      const proposerChar = world.db.getCharacterById(prop.fromCharId);
      if (!proposerChar || proposerChar.lucci < coupleFee) return false;
      if (!world.db.createCouple(prop.fromCharId, p.character.id, prop.ringType)) return false;
      if (coupleFee > 0) world.db.adjustLucci(prop.fromCharId, -coupleFee);
      return true;
    })();
    if (married) {
      // Purge any remaining stale inbound/outbound couple proposals for either newlywed across all sessions,
      // and notify displaced third-party proposers with S->C 252(15) so their CA.exe pending flag unlocks.
      for (const s of world.sessions) {
        if (s.closed || s.pendingProposals.size === 0) continue;
        for (const [targetId, pr] of s.pendingProposals.entries()) {
          if (
            targetId === prop.fromCharId ||
            targetId === p.character.id ||
            pr.fromCharId === prop.fromCharId ||
            pr.fromCharId === p.character.id
          ) {
            s.pendingProposals.delete(targetId);
            if (pr.fromCharId !== prop.fromCharId && pr.fromCharId !== p.character.id) {
              const otherProposer = world.findActiveGameplay(pr.fromCharId);
              if (otherProposer && !otherProposer.closed) {
                const otherIdx = otherProposer.players.findIndex((pl) => pl.character.id === pr.fromCharId);
                const targetNick = targetId === p.character.id ? p.character.nickname : proposerNick;
                sendCoupleResult(
                  otherProposer,
                  otherIdx >= 0 ? otherIdx : pr.fromPlayerIdx,
                  15,
                  targetNick,
                );
              }
            }
          }
        }
      }
      const freshProposer = world.syncCharacterCache(prop.fromCharId);
      if (coupleFee > 0 && freshProposer) {
        pushShopLucci(world, prop.fromCharId, freshProposer.lucci);
      }
      sendCoupleResult(session, playerIdx, 13, proposerNick, prop.ringType);
      if (proposer && !proposer.closed) {
        sendCoupleResult(proposer, proposerIdx, 13, p.character.nickname, prop.ringType);
      }
    } else {
      sendCoupleResult(session, playerIdx, 10, proposerNick);
      if (proposer && !proposer.closed) {
        sendCoupleResult(proposer, proposerIdx, 7, p.character.nickname);
      }
    }
  } else if (proposer && !proposer.closed) {
    sendCoupleResult(proposer, proposerIdx, 15, p.character.nickname); // 15 = ProposeRejected (no trailing u8!)
  }
}

/** C->S 309 (sub_63E8AC: u8 playerIdx) -> S->C 254 (sub_63FCE9: u8 playerIdx, NOT result code!). */
export function handleCoupleBreak(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 1) return;
  const playerIdx = r.u8();
  const p = session.players[playerIdx];
  if (!p) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  const partnerId = world.db.breakCouple(p.character.id);
  if (partnerId === null) return; // Never emit u8(1), which would clear 2P slot 1's couple!

  const selfPkt = PacketWriter.withOpcode(254, 3);
  selfPkt.u8(playerIdx);
  session.send(selfPkt);

  const partner = world.findActiveGameplay(partnerId);
  if (partner && !partner.closed) {
    const partnerIdx = partner.players.findIndex((pl) => pl.character.id === partnerId);
    const partnerPkt = PacketWriter.withOpcode(254, 3);
    partnerPkt.u8(partnerIdx >= 0 ? partnerIdx : 0);
    partner.send(partnerPkt);
  }
}

// ======================== GUILD SYSTEM ========================

/** C->S 349: Check guild name duplicate -> S->C 304 (sub_5AE71D: 1=IsExistGuild, 0=available). */
export function handleGuildCheckName(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 4) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  r.str(); // userName
  if (r.remaining < 2) return;
  const guildName = r.str().trim();
  const taken =
    codePointLength(guildName) < 2 ||
    codePointLength(guildName) > TW34_NAME_MAX ||
    /[\x00-\x1f\x7f]/.test(guildName) ||
    hasUnencodableCp950(guildName) ||
    world.containsFilteredWord(guildName) ||
    world.db.isGuildNameTaken(guildName);
  const w = PacketWriter.withOpcode(304, 3);
  w.u8(taken ? 1 : 0);
  session.send(w);
}

/** C->S 342 (L384356: 5*str, u32 optMark): Create guild -> S->C 296 (sub_5AEFAE: u8 1=ok + str + u32; 0=fail). */
function clearPendingGuildInvitesForChar(world: WorldState, charId: number): void {
  for (const s of world.sessions) {
    if (s.closed) continue;
    if (
      s.pendingGuildInvite &&
      (s.pendingGuildInvite.targetCharId === charId ||
        (!s.pendingGuildInvite.targetCharId && s.players.some((pl) => pl.character.id === charId)))
    ) {
      s.pendingGuildInvite = null;
    }
  }
}

function clearPendingGuildInvitesForGuild(world: WorldState, guildId: number): void {
  for (const s of world.sessions) {
    if (!s.closed && s.pendingGuildInvite?.guildId === guildId) {
      s.pendingGuildInvite = null;
    }
  }
}

function clearPendingGuildInvitesFromChar(world: WorldState, fromCharId: number, guildId: number): void {
  for (const s of world.sessions) {
    if (
      !s.closed &&
      s.pendingGuildInvite &&
      s.pendingGuildInvite.guildId === guildId &&
      s.pendingGuildInvite.fromCharId === fromCharId
    ) {
      s.pendingGuildInvite = null;
    }
  }
}

export function handleGuildCreate(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 8) return;
  const creatorNick = r.str(); // userName (restricted to session.players)
  const resolved = resolveSessionPlayerByNick(session, creatorNick);
  if (!resolved || r.remaining < 6) return;
  const p = resolved.player;
  if (!world.allowWriteBurst(p.account.id)) return;
  const guildName = r.str().trim();
  if (r.remaining < 4) return;
  const intro = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_CHAT_TEXT_LEN));
  if (r.remaining < 2) return;
  const notice = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_CHAT_TEXT_LEN));
  const tag =
    r.remaining >= 2 ? world.filterChat(stripControlChars(r.str()).trim().slice(0, 12)) : "";
  const optMark = r.remaining >= 4 ? r.u32() : 0;

  const w = PacketWriter.withOpcode(296, 3);
  if (
    codePointLength(guildName) < 2 ||
    codePointLength(guildName) > TW34_NAME_MAX ||
    /[\x00-\x1f\x7f]/.test(guildName) ||
    hasUnencodableCp950(guildName) ||
    world.containsFilteredWord(guildName)
  ) {
    w.u8(0);
    session.send(w);
    return;
  }

  const guildFee = world.config.economy.guildCreateFee;
  const created = world.db.db.transaction(() => {
    const fresh = world.db.getCharacterById(p.character.id);
    if (!fresh || fresh.guild_id > 0 || fresh.lucci < guildFee) return null;
    const g = world.db.createGuild(
      fresh.id,
      guildName,
      intro,
      notice,
      tag,
      world.config.economy.guildInitialMemberLimit,
    );
    if (!g) return null;
    if (guildFee > 0) world.db.adjustLucci(fresh.id, -guildFee);
    if (optMark !== 0) {
      world.db.updateGuildMark(g.id, optMark);
    }
    return g;
  })();
  if (!created) {
    w.u8(0); // fail
    session.send(w);
    return;
  }
  const freshCreator = world.syncCharacterCache(p.character.id);
  if (guildFee > 0 && freshCreator) {
    pushShopLucci(world, p.character.id, freshCreator.lucci);
  }
  clearPendingGuildInvitesForChar(world, p.character.id);
  pushSquareAvatarRefresh(world, p.character.id);
  // sub_5AEFAE: if (R_u8 != 0) { R_strNew(name); R_u32(guildId); MakeGuildSuccess }
  w.u8(1);
  w.str(created.name);
  w.u32(created.id);
  session.send(w);
}

/** C->S 335 (L386761: u8 playerIdx, u32 guildId): Query guild info for Guild Stage -> S->C 295 (sub_5BDDF3: u32 myGrade, u8 hasGuild, [16 fields]). */
export function handleGuildBasicInfo(
  world: WorldState,
  session: ClientSession,
  guildId: number,
  playerIdx = 0,
): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const g = guildId > 0 ? world.db.getGuildById(guildId) : null;
  // Strict playerIdx lookup so an out-of-range index on a 1P session reports myGrade=0 instead of leaking 1P's rank.
  const p = session.players[playerIdx];
  if (p) {
    p.character = world.db.getCharacterById(p.character.id) ?? p.character;
  }
  const myGrade = p && g && p.character.guild_id === g.id ? toClientGuildGrade(p.character.guild_grade) : 0;
  const w = PacketWriter.withOpcode(295, 3);
  w.u32(myGrade);
  if (!g) {
    w.u8(0);
    session.send(w);
    return;
  }
  w.u8(1);
  const rank = world.db.getGuildRank(g.id);
  writeGuildStageInfo(w, g, myGrade, rank, world.config.guildTierThresholds);
  session.send(w);
}

/** C->S 348 (sub_5BCA52 L395578 / sub_5BC7C1 L395401): List guild notices -> S->C 305 (sub_5BE8B7 -> this+4187). */
export function handleGuildNoticeList(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const selfNick = r.remaining >= 2 ? r.str() : "";
  const resolved = resolveSessionPlayerByNick(session, selfNick);
  if (!resolved) return;
  const p = resolved.player;
  const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
  p.character = fresh;
  const guildId = r.remaining >= 4 ? r.u32() : fresh.guild_id;
  const isMember = guildId > 0 && fresh.guild_id === guildId;
  const notices = isMember ? world.db.getGuildNotices(guildId, 4) : [];
  const w = PacketWriter.withOpcode(305, 3);
  w.u16(notices.length);
  for (const n of notices) {
    w.u32(n.id);
    w.str(n.title);
    w.str(n.body);
    w.str(formatDateStr(n.created_at));
  }
  session.send(w);
}

/** C->S 350 (L391555 / L399549): Query guild detail card -> S->C 306 (sub_5B78E7 / sub_5C0586: 12-field GuildDetail, NO leading u8). */
export function handleGuildInfo(world: WorldState, session: ClientSession, guildId: number): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const g = guildId > 0 ? world.db.getGuildById(guildId) : null;
  if (!g) return;
  const w = PacketWriter.withOpcode(306, 3);
  writeGuildDetail(w, g, world.config.guildTierThresholds);
  session.send(w);
}

/**
 * C->S 353 (L399525 `MPGuildWaitMessage`: str selfNick, str waitTarget):
 * Query pending join-wait (or current member) guild summary -> S->C 310 (sub_5BFE59: str guildName, str masterName, u32 guildId).
 */
export function handleGuildWaitSummary(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const selfNick = r.remaining >= 2 ? r.str() : "";
  if (r.remaining >= 2) r.str(); // waitTarget/msg
  const resolved = resolveSessionPlayerByNick(session, selfNick);
  let ch = resolved?.player.character ?? null;
  if (resolved && ch) {
    ch = world.db.getCharacterById(ch.id) ?? ch;
    resolved.player.character = ch;
  }
  const g = ch
    ? ch.guild_id > 0
      ? world.db.getGuildById(ch.guild_id)
      : world.db.getPendingGuildForChar(ch.id)
    : null;
  const w = PacketWriter.withOpcode(310, 3);
  w.str(g?.name ?? "");
  w.str(g?.master_name ?? "");
  w.u32(g?.id ?? 0);
  session.send(w);
}

/**
 * C->S 355 (L397994 `WannaCancelGuildJoinWait`: str selfNick):
 * Cancel pending guild join request -> S->C 313 (0059A573 L368198: u8 ok; 1=`CancelGuildJoinWait` + sub_4DC7EC(pIdx,0)).
 */
export function handleGuildCancelWait(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary) return;
  const selfNick = r.remaining >= 2 ? r.str() : "";
  const resolved = resolveSessionPlayerByNick(session, selfNick);
  const p = resolved?.player ?? null;
  if (!p || !world.allowWriteBurst(p.account.id)) return;
  const removed = world.db.cancelGuildRequestsForChar(p.character.id);
  const w = PacketWriter.withOpcode(313, 3);
  w.u8(removed > 0 ? 1 : 0);
  session.send(w);
}

/** C->S 336: Browse guild list -> S->C 292 (sub_5AC6F9: u16 cnt, cnt*GuildBrief, u32 totalCount AT END!). */
export function handleGuildList(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 6) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  r.str(); // userName
  if (r.remaining < 4) return;
  const page = Math.min(r.u32(), 100_000);
  const { items, total } = world.db.listGuilds(page, 10);
  const w = PacketWriter.withOpcode(292, 3);
  w.u16(items.length);
  for (let i = 0; i < items.length; i++) {
    writeGuildBrief(w, items[i]!, page * 10 + i + 1, world.config.guildTierThresholds);
  }
  w.u32(total); // sub_5AC6F9 reads totalCount AFTER the GuildBrief loop!
  session.send(w);
}

/** C->S 343: Search guilds by name -> S->C 293 (sub_5AC8D6: u16 cnt, cnt*GuildBrief, NO trailing total!). */
export function handleGuildSearch(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 2) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const first = r.str();
  const keyword = stripControlChars(r.remaining >= 2 ? r.str() : first).trim().slice(0, 64);
  const items = world.db.searchGuilds(keyword);
  const ranks = world.db.getGuildRanks(items.map((g) => g.id));
  const w = PacketWriter.withOpcode(293, 3);
  w.u16(items.length);
  for (let i = 0; i < items.length; i++) {
    const g = items[i]!;
    writeGuildBrief(w, g, ranks.get(g.id) ?? i + 1, world.config.guildTierThresholds);
  }
  session.send(w);
}

/** C->S 345 -> S->C 301 (sub_5BB834) / C->S 346 -> S->C 302 (sub_5B591F): List guild members. */
export function handleGuildMembers(
  world: WorldState,
  session: ClientSession,
  r: PacketReader,
  replyOpcode: 301 | 302 = 301,
): void {
  if (!session.primary || r.remaining < 12) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const guildId = r.u32();
  const page = Math.min(r.u32(), 100_000);
  const pageSize = Math.min(20, Math.max(1, r.u32()));
  const w = PacketWriter.withOpcode(replyOpcode, 3);
  if (guildId <= 0) {
    w.u16(0);
    session.send(w);
    return;
  }
  const p = resolveSessionPlayerByGuild(world, session, guildId);
  if (!p) return;
  const isMember = p.character.guild_id === guildId;
  const members = isMember ? world.db.getGuildMembers(guildId, page, pageSize) : [];
  w.u16(members.length);
  for (const m of members) {
    writeGuildMember(w, m, Boolean(world.findActiveGameplay(m.id)));
  }
  session.send(w);
}

/** C->S 344: Search guild members -> S->C 297 (sub_5BB9A0, NOT 302!). */
export function handleGuildSearchMembers(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 6) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const guildId = r.u32();
  const keyword = stripControlChars(r.str()).trim().slice(0, 64);
  const w = PacketWriter.withOpcode(297, 3);
  if (guildId <= 0) {
    w.u16(0);
    session.send(w);
    return;
  }
  const p = resolveSessionPlayerByGuild(world, session, guildId);
  if (!p) return;
  const isMember = p.character.guild_id === guildId;
  const members = isMember ? world.db.searchGuildMembers(guildId, keyword) : [];
  w.u16(members.length);
  for (const m of members) {
    writeGuildMember(w, m, Boolean(world.findActiveGameplay(m.id)));
  }
  session.send(w);
}

/** C->S 337: Guild board / notices -> S->C 294 (sub_5B735C: u32 total, u16 cnt, cnt*(u32, str author, str titleOrBody, str date)). */
export function handleGuildBoardList(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 6) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const guildId = r.u32();
  const page = r.u16();
  const w = PacketWriter.withOpcode(294, 3);
  if (guildId <= 0) {
    w.u32(0);
    w.u16(0);
    session.send(w);
    return;
  }
  const p = resolveSessionPlayerByGuild(world, session, guildId);
  if (!p) return;
  const isMember = p.character.guild_id === guildId;
  const { items, total } = isMember ? world.db.getGuildPosts(guildId, page, 10) : { items: [], total: 0 };
  w.u32(total);
  w.u16(items.length);
  for (const post of items) {
    w.u32(post.id);
    w.str(post.author_name);
    w.str(post.title ? `[${post.title}] ${post.body}` : post.body);
    w.str(formatDateStr(post.created_at));
  }
  session.send(w);
}

/**
 * C->S 338: Guild board (0=post, 1=delete) & notice (2=post, 3=delete, 4=edit) CRUD
 * -> S->C 309 (sub_5BC7C1: u8 action, u8 ok [1=ok]; action<=1 reloads BBS, action 2..4 sends C->S 348).
 */
export function handleGuildBoardAction(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 5) return;
  const action = r.u8();
  const guildId = r.u32();
  const sendReply = (ok: boolean): void => {
    const w = PacketWriter.withOpcode(309, 3);
    w.u8(action);
    w.u8(ok ? 1 : 0); // sub_5BC7C1: ok != 0
    session.send(w);
  };
  if (guildId <= 0 || action > 4) {
    sendReply(false);
    return;
  }

  // Parse & validate payload BEFORE touching SQLite or burst quotas so blank/truncated/unknown actions cost 0 DB reads.
  let cleanBody = "";
  let cleanTitle = "";
  let postId = 0;
  if (action === 0) {
    if (r.remaining < 2) {
      sendReply(false);
      return;
    }
    cleanBody = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_GUILD_BOARD_POST_LEN));
    if (cleanBody.length === 0) {
      sendReply(false);
      return;
    }
  } else if (action === 1 || action === 3) {
    if (r.remaining < 4) {
      sendReply(false);
      return;
    }
    postId = r.u32();
  } else if (action === 2) {
    if (r.remaining < 4) {
      sendReply(false);
      return;
    }
    cleanTitle = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_GUILD_NOTICE_TITLE_LEN));
    if (r.remaining < 2) {
      sendReply(false);
      return;
    }
    cleanBody = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_GUILD_NOTICE_BODY_LEN));
    if (cleanTitle.length === 0 && cleanBody.length === 0) {
      sendReply(false);
      return;
    }
  } else if (action === 4) {
    if (r.remaining < 8) {
      sendReply(false);
      return;
    }
    postId = r.u32();
    cleanTitle = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_GUILD_NOTICE_TITLE_LEN));
    if (r.remaining < 2) {
      sendReply(false);
      return;
    }
    cleanBody = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_GUILD_NOTICE_BODY_LEN));
    if (cleanTitle.length === 0 && cleanBody.length === 0) {
      sendReply(false);
      return;
    }
  }

  const isDelete = action === 1 || action === 3;
  const requiresOfficer = action >= 2;
  const cached = findCachedSessionPlayerByGuild(session, guildId, action >= 1);
  const cachedEligible =
    cached !== null &&
    (!requiresOfficer || (cached.character.guild_grade > 0 && cached.character.guild_grade <= 2))
      ? cached
      : null;

  let chargedAccId = -1;
  if (cachedEligible) {
    if (isDelete) {
      if (!world.allowWriteBurst(cachedEligible.account.id)) return;
    } else if (!world.allowMemoBurst(cachedEligible.account.id)) {
      sendReply(false);
      return;
    }
    chargedAccId = cachedEligible.account.id;
  } else if (!world.allowQueryBurst(session.primary.account.id)) {
    // Non-members / uncached external promotions cannot flood SQLite getCharacterById reads.
    sendReply(false);
    return;
  }

  const p = resolveSessionPlayerByGuild(world, session, guildId, action >= 1);
  if (!p) return;
  const fresh = p.character;
  const isOfficer = fresh.guild_grade > 0 && fresh.guild_grade <= 2;
  let ok = false;

  if (fresh.guild_id === guildId && (!requiresOfficer || isOfficer)) {
    if (chargedAccId !== p.account.id) {
      if (isDelete) {
        if (!world.allowWriteBurst(p.account.id)) return;
      } else if (!world.allowMemoBurst(p.account.id)) {
        sendReply(false);
        return;
      }
    }
    if (action === 0) {
      ok =
        world.db.addGuildPost(
          guildId,
          false,
          fresh.nickname,
          "",
          cleanBody,
          world.config.economy.maxGuildPosts,
          fresh.id,
        ) !== null;
    } else if (action === 1) {
      const post = world.db.getGuildPostById(guildId, postId);
      const isAuthorOnSession =
        post !== null &&
        session.players.some(
          (pl) =>
            pl.character.guild_id === guildId &&
            (post.author_char_id > 0
              ? pl.character.id === post.author_char_id
              : pl.character.nickname === post.author_name),
        );
      // action=1 is regular BBS post delete (triggers BBS reload in sub_5BC7C1); official is_notice=1
      // notices must be deleted via action=3 (notice delete) regardless of officer rank.
      if (post && post.is_notice === 0 && (isOfficer || isAuthorOnSession)) {
        ok = world.db.deleteGuildPost(guildId, postId);
      }
    } else if (action === 2) {
      ok =
        world.db.addGuildPost(
          guildId,
          true,
          fresh.nickname,
          cleanTitle,
          cleanBody,
          world.config.economy.maxGuildPosts,
          fresh.id,
        ) !== null;
    } else if (action === 3) {
      const post = world.db.getGuildPostById(guildId, postId);
      if (post && post.is_notice === 1) {
        ok = world.db.deleteGuildPost(guildId, postId);
      }
    } else if (action === 4) {
      const post = world.db.getGuildPostById(guildId, postId);
      if (post && post.is_notice === 1) {
        ok =
          post.title === cleanTitle && post.body === cleanBody
            ? true
            : world.db.editGuildPost(guildId, postId, cleanTitle, cleanBody);
      }
    }
  }

  sendReply(ok);
}

/** C->S 339: Guild member management (approve/reject/grade/kick) -> S->C 300 (sub_5B1317, NOT 296!). */
export function handleGuildMemberAction(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 5) return;
  const action = r.u8();
  const guildId = r.u32();
  if (guildId <= 0) {
    const deny = PacketWriter.withOpcode(300, 3);
    deny.u8(0);
    deny.u8(action);
    deny.u8(0);
    session.send(deny);
    return;
  }
  const cached = findCachedSessionPlayerByGuild(session, guildId, true);
  const rateLimitAccId = (cached ?? session.primary).account.id;
  if (!world.allowWriteBurst(rateLimitAccId)) return;
  const p = resolveSessionPlayerByGuild(world, session, guildId, true);
  if (!p) return;
  if (p.account.id !== rateLimitAccId && !world.allowWriteBurst(p.account.id)) return;
  const fresh = p.character;
  if (fresh.guild_id !== guildId || fresh.guild_grade <= 0 || fresh.guild_grade > 2) {
    const deny = PacketWriter.withOpcode(300, 3);
    deny.u8(0);
    deny.u8(action);
    deny.u8(0);
    session.send(deny);
    return;
  }
  const g = world.db.getGuildById(guildId);
  let ok = false;

  if (action === 0) {
    const cnt = r.remaining >= 2 ? Math.min(r.u16(), 50) : 0;
    for (let i = 0; i < cnt && r.remaining >= 2; i++) {
      const approved = world.db.approveGuildRequest(guildId, r.str().trim());
      if (approved) {
        ok = true;
        world.syncCharacterCache(approved.id);
        pushSquareAvatarRefresh(world, approved.id);
        clearPendingGuildInvitesForChar(world, approved.id);
        const chSess = world.findOnlineOnService(approved.id, "channel");
        if (chSess && !chSess.closed && chSess.channelId > 0 && g) {
          const approvedIdx = Math.max(0, chSess.players.findIndex((pl) => pl.character.id === approved.id));
          // S->C 298 (sub_4DFC86): code 1 = GuildJoinSuccess, u8 pIdx, str name, u32 guildId, u32 mark
          const n = PacketWriter.withOpcode(298, 3);
          n.u8(1);
          n.u8(approvedIdx);
          n.str(g.name);
          n.u32(g.id);
          n.u32(g.mark);
          chSess.send(n);
        }
      }
    }
  } else if (action === 1) {
    const cnt = r.remaining >= 2 ? Math.min(r.u16(), 50) : 0;
    for (let i = 0; i < cnt && r.remaining >= 2; i++) {
      if (world.db.rejectGuildRequest(guildId, r.str().trim())) ok = true;
    }
  } else if (action === 2 && r.remaining >= 4) {
    const name = r.str().trim();
    if (r.remaining >= 2) {
      // CA.exe L389180 writes dword_8C59D8[comboIdx]: 3=master, 2=submaster, 1=officer, 0=member
      const clientGrade = r.u16();
      const target = world.db.findGuildMemberByNickname(guildId, name);
      if (target && target.guild_id === guildId && target.id !== fresh.id) {
        if (clientGrade === 3 && fresh.guild_grade === 1) {
          if (world.db.transferGuildMaster(guildId, fresh.id, target.nickname)) {
            ok = true;
            world.syncCharacterCache(fresh.id);
            world.syncCharacterCache(target.id);
          }
        } else if (clientGrade < 3) {
          const newDbGrade = fromClientGuildGrade(clientGrade);
          // Only master may modify submasters or assign submaster; officers cannot modify master or peers.
          const allowed =
            fresh.guild_grade === 1 ||
            (target.guild_grade > fresh.guild_grade && newDbGrade > fresh.guild_grade);
          if (allowed) {
            if (target.guild_grade === newDbGrade) {
              ok = true;
            } else if (world.db.setGuildMemberGrade(guildId, target.nickname, newDbGrade)) {
              ok = true;
              world.syncCharacterCache(target.id);
              if (newDbGrade > 2) {
                clearPendingGuildInvitesFromChar(world, target.id, guildId);
              }
            }
          }
        }
      }
    }
  } else if (action === 3 && r.remaining >= 2) {
    const name = r.str().trim();
    const target = world.db.findGuildMemberByNickname(guildId, name);
    // Cannot kick self, guild master, or equal/higher grade member.
    if (
      target &&
      target.guild_id === guildId &&
      target.id !== fresh.id &&
      target.guild_grade !== 1 &&
      target.guild_grade > fresh.guild_grade
    ) {
      const removed = world.db.removeGuildMember(guildId, target.nickname);
      if (removed) {
        ok = true;
        world.syncCharacterCache(removed.id);
        pushSquareAvatarRefresh(world, removed.id);
        clearPendingGuildInvitesFromChar(world, removed.id, guildId);
        const chSess = world.findOnlineOnService(removed.id, "channel");
        if (chSess && !chSess.closed && chSess.channelId > 0) {
          chSess.sendEmpty(316); // UserBannedGuild (handled on channel/guild stage only)
        }
      }
    }
  }

  // sub_5B1317 & sub_59A573: u8 ok (1=JobSuccess/GuildMasterChanged, 0=fail), u8 action, u8 extra
  const w = PacketWriter.withOpcode(300, 3);
  w.u8(ok ? 1 : 0);
  w.u8(action);
  w.u8(0);
  session.send(w);
}

/**
 * C->S 340 (L392452 / L399730 `ConfirmGuildJoin`: str selfNick, u32 guildId):
 * Apply / request to join a guild -> S->C 298 (sub_4DFC86: u8 code, u8 pIdx, str guildName [, if 1: u32 id, u32 mark]).
 *   0 = CannotJoinGuild
 *   1 = GuildJoinSuccess (+ u32 guildId, u32 guildMark; sets sub_4DC7EC(pIdx, 2))
 *   2 = GuildWaitRequest (sets sub_4DC7EC(pIdx, 1) pending!)
 *   3 = CannotJoinOverflow
 *   4 = CannotJoinLevellimit
 */
export function handleGuildApply(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary) return;
  const selfNick = r.remaining >= 2 ? r.str() : "";
  const resolved = resolveSessionPlayerByNick(session, selfNick);
  if (!resolved) return;
  const { player: p, playerIdx } = resolved;
  const guildId = r.remaining >= 4 ? r.u32() : 0;
  const w = PacketWriter.withOpcode(298, 3);
  if (guildId <= 0 || !world.allowQueryBurst(p.account.id)) {
    w.u8(0); // CannotJoinGuild (zero-DB reject on invalid guildId or throttled pre-lookup flood)
    w.u8(playerIdx);
    w.str("");
    session.send(w);
    return;
  }
  const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
  p.character = fresh;
  const g = world.db.getGuildById(guildId);
  if (!g || fresh.guild_id > 0 || g.join_mode === 2) {
    w.u8(0); // CannotJoinGuild (missing, already in guild, or recruitment closed)
    w.u8(playerIdx);
    w.str(g?.name ?? "");
    session.send(w);
    return;
  }
  if (g.member_count >= g.member_limit) {
    w.u8(3); // CannotJoinOverflow
    w.u8(playerIdx);
    w.str(g.name);
    session.send(w);
    return;
  }
  if (fresh.level < g.min_level) {
    w.u8(4); // CannotJoinLevellimit
    w.u8(playerIdx);
    w.str(g.name);
    session.send(w);
    return;
  }
  if (!world.allowInviteBurst(p.account.id)) {
    w.u8(0); // CannotJoinGuild (throttled cleanly without hanging client dialog)
    w.u8(playerIdx);
    w.str(g.name);
    session.send(w);
    return;
  }
  if (g.join_mode === 1) {
    // Open recruitment: join immediately
    const joined = world.db.addGuildMemberDirect(guildId, fresh.id);
    if (!joined) {
      w.u8(3); // CannotJoinOverflow
      w.u8(playerIdx);
      w.str(g.name);
      session.send(w);
      return;
    }
    clearPendingGuildInvitesForChar(world, fresh.id);
    world.syncCharacterCache(fresh.id);
    pushSquareAvatarRefresh(world, fresh.id);
    w.u8(1); // GuildJoinSuccess
    w.u8(playerIdx);
    w.str(g.name);
    w.u32(g.id);
    w.u32(g.mark);
    session.send(w);
    return;
  }
  const queued = world.db.addGuildRequest(
    guildId,
    fresh.id,
    "",
    world.config.economy.maxGuildRequestsPerGuild,
    world.config.economy.maxGuildRequestsPerChar,
  );
  w.u8(queued ? 2 : 0); // 2=GuildWaitRequest, 0=CannotJoinGuild (request queue cap reached)
  w.u8(playerIdx);
  w.str(g.name);
  session.send(w);
}

/**
 * C->S 341 (L393628 `ConfirmQuit` / `GuildMasterCannotQuit`: str selfNick, u32 guildId):
 * Quit guild (or disband if master) -> S->C 299 (sub_5BC339: u32 ok; 1=`GuildQuitSuccess` + clears guild state to 0).
 */
export function handleGuildQuit(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary) return;
  const selfNick = r.remaining >= 2 ? r.str() : "";
  const resolved = resolveSessionPlayerByNick(session, selfNick);
  if (!resolved) return;
  const p = resolved.player;
  if (!world.allowWriteBurst(p.account.id)) return;
  const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
  p.character = fresh;
  const guildId = r.remaining >= 4 ? r.u32() : fresh.guild_id;
  const w = PacketWriter.withOpcode(299, 3);
  if (guildId <= 0 || fresh.guild_id !== guildId) {
    w.u32(0);
    session.send(w);
    return;
  }
  if (fresh.guild_grade === 1) {
    const memberIds = world.db.disbandGuild(guildId);
    clearPendingGuildInvitesForGuild(world, guildId);
    for (const mid of memberIds) {
      pushSquareAvatarRefresh(world, mid);
      world.syncCharacterCache(mid);
      if (mid !== fresh.id) {
        const memberSess = world.findOnlineOnService(mid, "channel");
        if (memberSess && !memberSess.closed && memberSess.channelId > 0) memberSess.sendEmpty(316);
      }
    }
  } else {
    if (!world.db.removeGuildMember(guildId, fresh.nickname)) {
      w.u32(0);
      session.send(w);
      return;
    }
    world.syncCharacterCache(fresh.id);
    pushSquareAvatarRefresh(world, fresh.id);
    clearPendingGuildInvitesFromChar(world, fresh.id, guildId);
  }
  w.u32(1); // GuildQuitSuccess
  session.send(w);
}

/** C->S 347: List pending join requests (officers+ only) -> S->C 303 (sub_5B57E1). */
export function handleGuildRequestList(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 6) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const selfNick = r.str();
  const resolved = resolveSessionPlayerByNick(session, selfNick);
  if (!resolved || r.remaining < 4) return;
  const p = resolved.player;
  const guildId = r.u32();
  const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
  p.character = fresh;
  const w = PacketWriter.withOpcode(303, 3);
  if (fresh.guild_id !== guildId || fresh.guild_grade <= 0 || fresh.guild_grade > 2) {
    w.u16(0);
    session.send(w);
    return;
  }
  const allReqs = world.db.getGuildRequests(guildId);
  const reqs: typeof allReqs = [];
  let bytes = 64;
  for (const rq of allReqs) {
    const est = 32 + (rq.nickname.length + rq.message.length) * 2;
    if (bytes + est > MAX_RX_PACKET_LEN - 256 || reqs.length >= 200) break;
    reqs.push(rq);
    bytes += est;
  }
  w.u16(reqs.length);
  for (const rq of reqs) {
    w.str(rq.nickname);
    w.u32(rq.level);
    w.str(rq.message);
    w.str(formatDateStr(rq.created_at));
  }
  session.send(w);
}

/**
 * C->S 352 (L386348 `ConfirmChangeGuildInfo`: u32 guildId, u8 joinMode, str intro, u32 minLevel, str notice):
 * Update guild settings -> S->C 312 (sub_5BD11B: u8 ok [1=`GuildInfoChangeSuccess`], [if!=0: u8 joinMode, u32 minLevel]).
 */
export function handleGuildUpdateSettings(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 4) return;
  const guildId = r.u32();
  const sendFail = (): void => {
    const fail = PacketWriter.withOpcode(312, 3);
    fail.u8(0);
    session.send(fail);
  };
  if (guildId <= 0 || r.remaining < 9) {
    sendFail();
    return;
  }
  const joinMode = Math.min(2, r.u8());
  const intro = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_CHAT_TEXT_LEN));
  if (r.remaining < 6) {
    sendFail();
    return;
  }
  const minLevel = Math.min(999, r.u32());
  const notice = world.filterChat(stripControlChars(r.str()).trim().slice(0, MAX_CHAT_TEXT_LEN));

  const cached = findCachedSessionPlayerByGuild(session, guildId, true);
  const cachedOfficer =
    cached && cached.character.guild_grade > 0 && cached.character.guild_grade <= 2 ? cached : null;
  if (cachedOfficer) {
    if (!world.allowMemoBurst(cachedOfficer.account.id)) {
      sendFail();
      return;
    }
  } else if (!world.allowQueryBurst(session.primary.account.id)) {
    sendFail();
    return;
  }
  const p = resolveSessionPlayerByGuild(world, session, guildId, true);
  if (!p) return;
  const fresh = p.character;
  if (fresh.guild_id !== guildId || fresh.guild_grade <= 0 || fresh.guild_grade > 2) {
    sendFail();
    return;
  }
  if ((!cachedOfficer || p.account.id !== cachedOfficer.account.id) && !world.allowMemoBurst(p.account.id)) {
    sendFail();
    return;
  }
  const curGuild = world.db.getGuildById(guildId);
  if (!curGuild) {
    sendFail();
    return;
  }
  if (
    curGuild.join_mode !== joinMode ||
    curGuild.intro !== intro ||
    curGuild.min_level !== minLevel ||
    curGuild.notice !== notice
  ) {
    world.db.updateGuildSettings(guildId, joinMode, intro, minLevel, notice);
  }
  const w = PacketWriter.withOpcode(312, 3);
  w.u8(1); // GuildInfoChangeSuccess (sub_5BD11B)
  w.u8(joinMode); // -> *(this + 4100)
  w.u32(minLevel); // -> *(this + 3952)
  session.send(w);
}

/**
 * C->S 354 (sub_5C173B L399116 `ConfirmInviteToGuild`):
 * Guild invite player -> S->C 311 (sub_4E0571) to target,
 * or S->C 315 (sub_4E092D: u8 2, str targetName) to inviter if target is in Square.
 * CA.exe sends `str selfNick, str targetNick, u32 guildId, u32 guildMark`; single `str targetNick` also accepted.
 */
export function handleGuildInvite(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || !world.isActiveGameplaySession(session)) return;
  const first = r.remaining >= 2 ? r.str().trim() : "";
  const hasSecond = r.remaining >= 2;
  const second = hasSecond ? r.str().trim() : "";
  const selfNick = hasSecond ? first : "";
  const targetName = hasSecond ? second : first;
  const resolved = resolveSessionPlayerByNick(session, selfNick);
  if (!resolved || !targetName) return;
  const p = resolved.player;
  if (!world.allowQueryBurst(p.account.id)) return;
  const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
  p.character = fresh;
  if (fresh.guild_id <= 0 || fresh.guild_grade <= 0 || fresh.guild_grade > 2) return;
  if (!world.allowInviteBurst(p.account.id)) return;
  if (r.remaining >= 8) {
    r.u32();
    r.u32();
  }
  const g = world.db.getGuildById(fresh.guild_id);
  if (
    !g ||
    !targetName ||
    targetName === fresh.nickname ||
    g.member_count >= g.member_limit
  ) {
    return;
  }
  const targetChar = world.db.getCharacterByNickname(targetName);
  if (!targetChar || targetChar.id === fresh.id || targetChar.guild_id > 0) return;

  // Strict exact-charId service lookup: prevents cross-player invite hijack across distinct-case
  // Unicode/fullwidth CP950 nicknames (SQLite COLLATE NOCASE is ASCII-only) and legacy BINARY rows.
  // Only reject when target is actively standing on the Square floor (`squareSlot >= 0`), so a lingering
  // detached Square socket after C->S 12 / C->S 389 cannot poison invites once the target is back in lobby.
  const sqTarget = world.findOnlineOnService(targetChar.id, "square");
  if (sqTarget && sqTarget.squareSlot >= 0) {
    const ref = PacketWriter.withOpcode(315, 3);
    ref.u8(2);
    ref.str(targetChar.nickname);
    session.send(ref);
    return;
  }

  const target = world.findOnlineOnService(targetChar.id, "channel");
  if (target && !target.closed && target.channelId > 0) {
    target.pendingGuildInvite = {
      guildId: g.id,
      fromCharId: fresh.id,
      fromName: fresh.nickname,
      targetCharId: targetChar.id,
      targetName: targetChar.nickname,
      issuedAt: Date.now(),
    };
    // sub_4E0571: str inviterName, str guildName, u32 guildId, u32 guildMark, str targetName
    const ask = PacketWriter.withOpcode(311, 3);
    ask.str(fresh.nickname);
    ask.str(g.name);
    ask.u32(g.id);
    ask.u32(g.mark);
    ask.str(targetChar.nickname);
    target.send(ask);
  }
}

/** C->S 356: Pending join request count -> S->C 314 (NOT 311!). */
export function handleGuildPendingCount(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.primary || r.remaining < 4) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const guildId = r.u32();
  const w = PacketWriter.withOpcode(314, 3);
  if (guildId <= 0) {
    w.u32(0);
    session.send(w);
    return;
  }
  const p = resolveSessionPlayerByGuild(world, session, guildId, true);
  if (!p) return;
  const fresh = p.character;
  const isOfficer = fresh.guild_id === guildId && fresh.guild_grade > 0 && fresh.guild_grade <= 2;
  const count = isOfficer ? world.db.countGuildRequests(guildId) : 0;
  w.u32(count);
  session.send(w);
}

// Pending guild invite TTL is read dynamically from `world.config.rateLimits.guildInviteTtlMs`.

/**
 * C->S 357: Decline / refuse guild invite (sub_4E0571: u8 reason, str targetName, str inviterName)
 *   reason: 1=RefuseGuildInvite, 2=RefuseGuildInviteBySquare, 3=RefuseGuildInviteByOption.
 * -> S->C 315 (sub_4E092D: u8 reason, str targetName) to the recorded inviter only.
 * Requires a valid, unexpired pendingGuildInvite issued by C->S 354 and ignores spoofed client names.
 * Note: accepting in sub_4E0571 opens CGuildInfoDlg and sends standard C->S 340 join request.
 */
export function handleGuildInviteReply(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  const p = session.primary;
  if (!p || r.remaining < 1) return;
  const rawReason = r.u8();
  const reason = rawReason >= 1 && rawReason <= 3 ? rawReason : 1;
  if (r.remaining >= 2) r.str(); // client targetName (ignored; use authoritative pending invite target)
  if (r.remaining >= 2) r.str(); // client inviterName (ignored; use authoritative pendingGuildInvite)

  const pending = session.pendingGuildInvite;
  session.pendingGuildInvite = null;
  const now = Date.now();
  if (!pending || pending.issuedAt > now || now - pending.issuedAt > world.config.rateLimits.guildInviteTtlMs) return;

  const inviter = world.findActiveGameplay(pending.fromCharId);
  if (!inviter || inviter.closed) return;
  const liveTargetNick =
    (pending.targetCharId !== undefined && pending.targetCharId > 0
      ? world.db.getCharacterById(pending.targetCharId)?.nickname
      : undefined) ??
    pending.targetName ??
    p.character.nickname;
  const ref = PacketWriter.withOpcode(315, 3);
  ref.u8(reason);
  ref.str(liveTargetNick);
  inviter.send(ref);
}
