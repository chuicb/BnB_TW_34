/**
 * Phase 2: Room lifecycle, CPrepareStage*, CChattingStage, and CExchangeStage handlers.
 *
 * Every S->C opcode & field verified directly against CA.exe.c (TW v34):
 *   S->C  82  (sub_4E52D1 -> vtable[+16]):
 *               Normal (4F2EA6): u8 0, u16 roomId, u32 roomKey, u8 roomOption, u8 gameMode, u8 hostSlot -> stage 12
 *               Ladder/Mission/Special (4F15CF/4F2233/4F3ED2): u8 0, u16 roomId, u32 roomKey, u8 roomOption -> stage 12
 *               Exchange (4F0C5D, chType==128): u8 0, u8 isChatting (1=stage 16, 0=stage 17), u16 roomId, u32 roomKey
 *   S->C  83  (sub_4E5BAD -> vtable[+24] + sub_4E3FD9):
 *               Normal/Mission (4F2C4B/4F220B): u8 0, u8 hostSlot, u16 roomId, u8 gameMode, u8 roomOption
 *               Ladder/Special (4F15BF/4F3EC2): u8 0, u16 roomId, u8 gameMode, u8 roomOption
 *               Exchange (4F0B66, chType==128): u8 0, u8 isChatting, u16 roomId, u8 gameMode, u8 roomOption
 *   S->C  84  (sub_4E62D9 -> vtable[+20]): u8 0, u16 roomId, u32 roomKey, u8 gameMode, u8 roomOption (fail: u8 2)
 *   S->C  85  (sub_4E37F7 -> 4E3583): full RoomListEntry_Battle add/update (includes isPlaying & mapCode)
 *   S->C  89  (sub_4E3FA0 -> 4E3B2F): u16 roomId, u32 roomKey (room delete; 88 is delta update sub_4E4C7C!)
 *   S->C  90  (sub_4E693D -> 4F2C80): u8 0, u16 roomId, u32 roomKey -> stage 18 (practice)
 *   S->C  94  (sub_501DBA): str title, str pwd[, u8 roomOption, u8 gameMode]
 *   S->C 103  CSetPlayerOnPreparePacket broadcast
 *   S->C 104  (sub_4D9BB1): u8 slotIdx, u32 authKey, u8 reason
 *   S->C 105  SlotState3 update (CS 85 ready / host transfer):
 *               Normal (L225942): u8 slot, raw(3) state3, u8 colorIdx
 *               Practice (4F749F): u8 slot, raw(3) state3, u8 isAi[, u16 aiLv]
 *               Exchange/Chatting (L189985): u8 slot, raw(3) state3
 *   S->C 106  (sub_505D3A, CS 89 AI Battle bot slot): u16 targetSlot, u8 enabled, u16 hostSlot, u16 aiLevel
 *   S->C 107  (sub_4FBE7D): u8 ((slot<<4)|team), u8 colorId, u8 swapPacked (0xFF = none)
 *   S->C 108  (sub_4FA757): u8 slotIdx, u8 charId, u8 reserved
 *   S->C 109  (CS 90 slot open/lock): Normal (4F9108) u8 ((slot<<4)|closedBit); Practice (4F76FB) + [if open: u16 aiLv]
 *   S->C 110  (sub_4F7693, CS 96 practice NPC level): u8 slotIdx, u16 newLevel
 *   S->C 111  (sub_4FA2E6): u16 mapCode, u32 mapId
 *   S->C 112  (sub_502AE6): u32 targetAuthKey, str targetName (kick)
 *   S->C 115  (sub_5015A8): start game -> stage 13 (CGameStage)
 *   S->C 117  (sub_4F9BD3): u8 slot, u8 cat, u8 flag, u8 actionId, u16 itemId, u8 opt (emoticon)
 *   S->C 123  CChattingStage display items update (C->S 99)
 *   S->C 129/130/132 CExchangeStage offer / confirm / cancel (NOT 249..251!)
 *   S->C 136  (TW v34: CSessionStage::sub_4D9538 -> sub_62A5B7 setter; only Game/Prepare/Exchange stage chains dispatch it): u8 hostSlot (P2P host slot index; emit S->C 105 too to toggle PRE_Bt_Start!)
 */

import { randomBytes } from "node:crypto";
import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import {
  buildSlotAccessoryFromInventory,
  isExchangeChannel,
  isTenSlotChannel,
  makeSlotState3,
  parseWindowsSystemTime,
  writeRoomListEntryBattle,
  writeSetPlayerOnPrepare,
  writeSlotAccessory,
  writeStockContainer,
  writeUserSummary,
} from "../codec/structs.ts";
import { type InventoryRow, isInventoryEquipped, isInventoryExpired, MAX_U32 } from "../db/database.ts";
import type { ClientSession } from "../net/session.ts";
import { foldAsciiLower, type GameRoom, type RoomSlot, SQUARE_RESERVATION_TTL_MS, type WorldState } from "../state/world.ts";
import { isLoadedTwV34BomberCharId, isValidTwV34SelectedCharId, pushShopLucci, sanitizeTwV34CharId } from "./common.ts";
import { checkAndSettleMatch, maybeEmitMatchStart, maybeFinishMatchReturn } from "./game.ts";
import { sendRoomListPage } from "./lobby.ts";
import { syncSiblingInventory } from "./login.ts";
import { isTitleTicketDef, syncCharacterCustomTitle } from "./shop.ts";
import { leaveSquare } from "./square.ts";
import { MAX_ROOM_PASSWORD_LEN, MAX_ROOM_TITLE_LEN, stripControlChars } from "../util/text.ts";

type EnterReplyKind = "create" | "join" | "quick" | "practice";

/** Build S->C 105 (SlotState3 update) matching the active CA.exe room stage class. */
/** Delay after all non-host guests ready up before sending `S->C 118` (`BanChiefWarning`). */
export const HOST_IDLE_WARN_MS = 30_000;
/** Grace period after `S->C 118(0)` before emitting `S->C 118(2)` and transferring host (`S->C 136`). */
export const HOST_IDLE_TRANSFER_GRACE_MS = 15_000;

/**
 * Build byte-exact `S->C 118` (`sub_502D04` `BanChiefWarning`, TW v34 `CA.exe.c:227093`):
 * - `0`: `BanChiefWarning` (`u16 sec`)
 * - `1`: `BanChiefOddSlotWarning` (`u16 sec`)
 * - `2`: `BanChiefNotStart` (no trailing bytes)
 * - `3`: `BanChiefOddSlot` (no trailing bytes)
 * - `4`: `BanChiefNoPlay` (no trailing bytes)
 */
export function buildBanChiefWarningPacket(kind: 0 | 1 | 2 | 3 | 4, sec = 0): PacketWriter {
  const w = PacketWriter.withOpcode(118, 3);
  w.u8(kind);
  if (kind === 0 || kind === 1) {
    w.u16(Number.isFinite(sec) ? Math.max(0, Math.min(0xffff, Math.trunc(sec))) : 0);
  }
  return w;
}

function findIdleTransferCandidate(room: GameRoom): RoomSlot | null {
  if (room.kind !== "battle" || room.isPlaying) return null;
  const hostSlot = room.slots[room.hostSlot];
  if (!hostSlot || hostSlot.state !== "player" || !hostSlot.session) return null;
  let firstGuest: RoomSlot | null = null;
  for (const sl of room.slots) {
    if (sl.state !== "player" || sl.slotIdx === room.hostSlot) continue;
    // Skip 2P sibling slot sharing the idle host's own TCP session.
    if (sl.session === hostSlot.session) continue;
    if (!sl.ready) return null;
    if (!firstGuest) firstGuest = sl;
  }
  return firstGuest;
}

/** Reconcile `allReadySinceMs` / `hostWarnedAtMs` after room ready/roster/host mutations. */
export function syncRoomAllReadyTimer(room: GameRoom, now = Date.now(), resetIfActive = false): void {
  const candidate = findIdleTransferCandidate(room);
  if (!candidate) {
    room.allReadySinceMs = undefined;
    room.hostWarnedAtMs = undefined;
    return;
  }
  if (resetIfActive || room.allReadySinceMs === undefined) {
    room.allReadySinceMs = now;
    room.hostWarnedAtMs = undefined;
  }
}

function transferRoomHost(world: WorldState, room: GameRoom, targetSlot: RoomSlot): void {
  const prevHostSlot = room.slots[room.hostSlot];
  room.hostSlot = targetSlot.slotIdx;
  targetSlot.ready = false;
  room.allReadySinceMs = undefined;
  room.hostWarnedAtMs = undefined;
  // Cancel any active vote-kick targeting the newly promoted host (including 2P sibling slots on the same session).
  const voteKey = `${room.channelId}:${room.roomId}:${room.roomKey}`;
  const ballot = world.roomVoteKicks.get(voteKey);
  if (
    ballot &&
    (ballot.targetCharId === targetSlot.charId ||
      Boolean(targetSlot.session?.players.some((pl) => pl.character.id === ballot.targetCharId)))
  ) {
    world.roomVoteKicks.delete(voteKey);
  }
  const w = PacketWriter.withOpcode(136, 3);
  w.u8(room.hostSlot);
  const pOld = prevHostSlot && prevHostSlot !== targetSlot ? buildSlotStatePacket(room, prevHostSlot) : null;
  const pNew = buildSlotStatePacket(room, targetSlot);
  for (const s of world.getRoomSessions(room)) {
    s.send(w);
    if (pOld) s.send(pOld);
    s.send(pNew);
  }
  syncRoomAllReadyTimer(room, Date.now(), true);
}

/**
 * Periodically warn (`S->C 118(0, sec)`) and auto-transfer (`S->C 118(2)` + `S->C 136`)
 * battle-room hosts who remain idle after all remote human guests are ready.
 */
export function sweepIdleRoomHosts(
  world: WorldState,
  now = Date.now(),
): { warned: number; transferred: number } {
  let warned = 0;
  const warnMs = world.config.economy.hostIdleWarnMs;
  const graceMs = world.config.economy.hostIdleTransferGraceMs;
  let transferred = 0;
  for (const rooms of world.roomsByChannel.values()) {
    for (const room of rooms.values()) {
      const candidate = warnMs > 0 ? findIdleTransferCandidate(room) : null;
      if (!candidate) {
        room.allReadySinceMs = undefined;
        room.hostWarnedAtMs = undefined;
        continue;
      }
      if (room.allReadySinceMs === undefined || now < room.allReadySinceMs) {
        room.allReadySinceMs = now;
        room.hostWarnedAtMs = undefined;
        continue;
      }
      const hostSess = room.slots[room.hostSlot]?.session;
      const elapsed = now - room.allReadySinceMs;
      if (room.hostWarnedAtMs === undefined) {
        if (elapsed >= warnMs) {
          room.hostWarnedAtMs = now;
          if (hostSess && !hostSess.closed) {
            hostSess.send(buildBanChiefWarningPacket(0, Math.ceil(graceMs / 1000)));
          }
          warned++;
        }
      } else if (now < room.hostWarnedAtMs) {
        room.hostWarnedAtMs = now;
      } else if (now - room.hostWarnedAtMs >= graceMs) {
        if (hostSess && !hostSess.closed) {
          hostSess.send(buildBanChiefWarningPacket(2));
        }
        transferRoomHost(world, room, candidate);
        transferred++;
      }
    }
  }
  return { warned, transferred };
}

export function buildSlotStatePacket(room: GameRoom, sl: RoomSlot): PacketWriter {
  const w = PacketWriter.withOpcode(105, 3);
  w.u8(sl.slotIdx);
  w.raw(
    makeSlotState3(
      sl.state === "closed",
      sl.selectedChar,
      sl.teamId,
      sl.ready,
      sl.state === "player" && sl.slotIdx === room.hostSlot,
    ),
  );
  if (room.kind === "practice") {
    // CPrepareStagePractice::sub_4F749F: u8 isAi[, u16 aiLevel] (NO colorIdx)
    const isAi = sl.state === "ai";
    w.u8(isAi ? 1 : 0);
    if (isAi) w.u16(sl.aiDifficulty);
  } else if (room.kind === "exchange" || room.kind === "chatting") {
    // CChattingStage / CExchangeStage (L189985): 4 bytes total (no trailing byte)
  } else {
    // CPrepareStage (L225942): trailing u8 colorIdx
    w.u8(sl.teamId);
  }
  return w;
}

/** Broadcast S->C 85 ('U', sub_4E37F7 -> sub_4E3583: full RoomListEntry_Battle) to all lobby users in the channel. */
export function broadcastRoomUpdate(world: WorldState, room: GameRoom): void {
  const w = PacketWriter.withOpcode(85, 3);
  writeRoomListEntryBattle(w, {
    roomId: room.roomId,
    roomKey: room.roomKey,
    title: room.title,
    gameMode: room.gameMode,
    hasPassword: room.password.length > 0,
    isPlaying: room.isPlaying,
    mapCode: room.mapCode,
    curPlayers: world.countRoomPlayers(room),
    maxPlayers: room.maxPlayers,
    roomOption: room.roomOption,
    mapId: room.mapId,
  });
  for (const s of world.getLobbySessions(room.channelId)) {
    s.send(w);
  }
}

/** S->C 89 (0x59, sub_4E3FA0 -> sub_4E3B2F: u16 roomId, u32 roomKey). Note: S->C 88 is delta update sub_4E4C7C! */
export function broadcastRoomDelete(world: WorldState, channelId: number, roomId: number, roomKey: number): void {
  const w = PacketWriter.withOpcode(89, 3);
  w.u16(roomId);
  w.u32(roomKey);
  for (const s of world.getLobbySessions(channelId)) {
    s.send(w);
  }
}

/** C->S 75: Create room -> S->C 82 (u8 0 + room info, or u8 errCode). */
export function handleCreateRoom(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated) return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;

  let title = "";
  let password = "";
  let gameMode = 0;
  let roomOption = 0;
  let mapId = 1;
  let exchangeSubFlag = 0;
  const charIds: number[] = [];

  if (isExchangeChannel(session.channelType)) {
    // CExchangeLobbyStrategy CS 75: subFlag 0 = Exchange trade room (no pwd -> stage 17), !=0 = Chatting room (with pwd -> stage 16)
    if (r.remaining < 4) return;
    exchangeSubFlag = r.u8();
    title = r.str();
    if (exchangeSubFlag !== 0) {
      if (r.remaining < 2) return;
      password = r.str();
    }
    if (r.remaining < 1) return;
    const pCnt = Math.min(2, Math.max(1, r.u8()));
    for (let i = 0; i < pCnt && r.remaining >= 1; i++) charIds.push(r.u8());
    if (r.remaining >= 1) roomOption = r.u8();
  } else {
    if (r.remaining < 6) return;
    title = r.str();
    if (r.remaining < 4) return;
    password = r.str();
    if (r.remaining < 2) return;
    gameMode = r.u8();
    const pCnt = Math.min(2, Math.max(1, r.u8()));
    for (let i = 0; i < pCnt && r.remaining >= 1; i++) charIds.push(r.u8());
    if (r.remaining === 5) {
      roomOption = r.u8();
      mapId = r.u32();
    } else if (r.remaining >= 4) {
      mapId = r.u32();
    }
  }

  title = world.filterChat(title.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_ROOM_TITLE_LEN));
  password = password.replace(/[\x00-\x1f\x7f]/g, "").slice(0, MAX_ROOM_PASSWORD_LEN);
  if (!VALID_GAME_MODES.has(gameMode)) gameMode = 0;

  const kind: GameRoom["kind"] = isExchangeChannel(session.channelType)
    ? exchangeSubFlag !== 0
      ? "chatting"
      : "exchange"
    : gameMode === 15
      ? "practice"
      : "battle";

  if (
    world.config.strictMapValidation &&
    (kind === "battle" || kind === "practice") &&
    !world.mapDefMap.has(mapId || 1)
  ) {
    const err = PacketWriter.withOpcode(82, 3);
    err.u8(1); // unknown/unregistered mapId
    session.send(err);
    return;
  }
  const curCh = world.getChannel(session.channelId);
  if (!curCh || curCh.isSquare || isSessionInPlayingRoom(world, session)) {
    const err = PacketWriter.withOpcode(82, 3);
    err.u8(1); // not attached to a room-hosting channel or currently inside an active match
    session.send(err);
    return;
  }

  leaveCurrentRoom(world, session);

  const mapMaxPlayers =
    kind === "battle" || kind === "practice" ? world.mapDefMap.get(mapId || 1)?.maxPlayers : undefined;
  const effectiveMaxPlayers =
    mapMaxPlayers !== undefined ? Math.max(session.players.length, mapMaxPlayers) : undefined;
  const room = world.createRoom({
    channelId: session.channelId,
    channelType: session.channelType,
    kind,
    title,
    password,
    gameMode,
    roomOption,
    mapId,
    ...(effectiveMaxPlayers !== undefined ? { maxPlayers: effectiveMaxPlayers } : {}),
  });

  if (!room) {
    const err = PacketWriter.withOpcode(82, 3);
    err.u8(1); // channel room cap reached
    session.send(err);
    return;
  }

  placeSessionIntoRoom(world, session, room, charIds, true, "create");
}

/** C->S 80: Create practice / tutorial room -> S->C 90 (sub_4E693D -> 4F2C80 -> stage 18). */
export function handleCreatePracticeRoom(world: WorldState, session: ClientSession, r: PacketReader): void {
  const primary = session.primary;
  if (!primary || r.remaining < 1) return;
  if (!world.allowRoomAction(primary.account.id)) return;
  const pCnt = Math.min(2, Math.max(1, r.u8()));
  if (r.remaining < pCnt) return;
  const charIds: number[] = [];
  for (let i = 0; i < pCnt; i++) charIds.push(r.u8());
  const mapId = r.remaining >= 4 ? r.u32() : 1;
  if (world.config.strictMapValidation && !world.mapDefMap.has(mapId || 1)) {
    const err = PacketWriter.withOpcode(90, 3);
    err.u8(1); // unknown/unregistered mapId
    session.send(err);
    return;
  }
  const curCh = world.getChannel(session.channelId);
  if (!curCh || curCh.isSquare || isExchangeChannel(session.channelType) || isSessionInPlayingRoom(world, session)) {
    const err = PacketWriter.withOpcode(90, 3);
    err.u8(1); // practice rooms only allowed on active battle channels outside active matches
    session.send(err);
    return;
  }
  leaveCurrentRoom(world, session);

  const practiceMax = Math.max(session.players.length, world.mapDefMap.get(mapId || 1)?.maxPlayers ?? 8);
  const room = world.createRoom({
    channelId: session.channelId,
    channelType: session.channelType,
    kind: "practice",
    title: `${primary.character.nickname} 的練習房`,
    password: "",
    gameMode: 15,
    roomOption: 0,
    mapId,
    maxPlayers: practiceMax,
  });
  if (!room) {
    const err = PacketWriter.withOpcode(90, 3);
    err.u8(1);
    session.send(err);
    return;
  }

  placeSessionIntoRoom(world, session, room, charIds, true, "practice");
}

/** C->S 76: Join room -> S->C 83 (sub_4E5BAD -> vtable[+24] + sub_4E3FD9; fail: 1=WrongPwd, 2=CantJoin). */
export function handleJoinRoom(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || r.remaining < 6) return;
  const roomId = r.u16();
  const roomKey = r.u32();
  let password = "";
  const charIds: number[] = [];

  if (isExchangeChannel(session.channelType) && r.remaining >= 1) {
    const mode = r.u8();
    if (mode !== 0) {
      if (r.remaining < 2) return;
      try {
        password = r.str();
      } catch {
        return;
      }
    }
  } else {
    const mark = r.offset;
    const maybePwd = tryReadPasswordJoin(r);
    if (maybePwd) {
      password = maybePwd.password;
      charIds.push(...maybePwd.charIds);
    } else {
      r.seek(mark);
      if (r.remaining >= 1) r.u8(); // 0 = invited
      if (r.remaining >= 1) {
        const pCnt = Math.min(2, Math.max(1, r.u8()));
        for (let i = 0; i < pCnt && r.remaining >= 1; i++) charIds.push(r.u8());
      }
    }
  }

  if (charIds.length === 0 && r.remaining >= 1) {
    const pCnt = Math.min(2, Math.max(1, r.u8()));
    for (let i = 0; i < pCnt && r.remaining >= 1; i++) charIds.push(r.u8());
  }

  const isDetachedChannel = session.service === "channel" && session.channelId <= 0;
  // Preserve post-kick PK room re-join on Square sockets (`stage === "square"`), while rejecting
  // explicitly detached Square sockets (`C->S 12` select_server / `channelId <= 0` or `C->S 389` lobby).
  const isDetachedSquare =
    session.service === "square" &&
    session.squareSlot < 0 &&
    session.roomId === null &&
    (session.channelId <= 0 || session.stage !== "square");
  if (isSessionInPlayingRoom(world, session) || isDetachedChannel || isDetachedSquare) {
    if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
    sendJoinFail(session, 2); // CantJoinRoom (mid-match or detached select_server/square)
    return;
  }

  const now = Date.now();
  let room = world.getRoom(session.channelId, roomId);
  let crossChannelJoin = false;
  // Also fall back to cross-channel Square reservations when a same-channel room happens to share
  // the per-channel roomId (e.g. room #1 on both Channel 1 and Channel 2) with a different roomKey.
  if (roomKey !== 0 && (!room || room.roomKey !== roomKey)) {
    const resKey = `${roomId}:${roomKey}`;
    const reserved = world.squareReservedRooms.get(resKey);
    if (reserved && reserved.createdAt > now) {
      reserved.createdAt = now;
    }
    if (reserved && now - reserved.createdAt > SQUARE_RESERVATION_TTL_MS) {
      world.squareReservedRooms.delete(resKey);
    } else if (
      reserved &&
      (reserved.allowedCharIds.size === 0 ||
        session.players.some((pl) => reserved.allowedCharIds.has(pl.character.id)))
    ) {
      const resRoom = world.getRoom(reserved.channelId, roomId);
      if (resRoom && resRoom.roomKey === roomKey) {
        room = resRoom;
        if (room.channelId !== session.channelId) {
          crossChannelJoin = true;
        }
      }
    }
  }
  if (!room || (roomKey !== 0 && room.roomKey !== roomKey)) {
    if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
    sendJoinFail(session, 2); // CantJoinRoom
    return;
  }
  // Reject same-room re-join so leaveCurrentRoom() cannot delete the room before placeSessionIntoRoom().
  if (session.roomId === room.roomId && (session.roomChannelId ?? session.channelId) === room.channelId) {
    if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
    sendJoinFail(session, 2); // CantJoinRoom
    return;
  }
  if (room.isPlaying) {
    if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
    sendJoinFail(session, 2); // CantJoinRoom
    return;
  }
  // Enforce target channel minLevel..maxLevel and maxUsers ACLs on cross-channel Square-reserved joins
  // (prevents bypassing C->S 5 / C->S 6 channel gates via open C->S 390 reservations or PK room codes).
  if (crossChannelJoin) {
    const destCh = world.getChannel(room.channelId);
    const cachedLevelOk =
      destCh !== undefined &&
      !destCh.isSquare &&
      session.players.every((pl) => pl.character.level >= destCh.minLevel && pl.character.level <= destCh.maxLevel);
    if (!cachedLevelOk && session.primary && !world.allowQueryBurst(session.primary.account.id)) {
      return;
    }
    const liveLevelOk =
      destCh !== undefined &&
      !destCh.isSquare &&
      session.players.every((pl) => {
        const lv = world.db.getCharacterById(pl.character.id)?.level ?? pl.character.level;
        return lv >= destCh.minLevel && lv <= destCh.maxLevel;
      });
    let capOk = liveLevelOk;
    if (capOk && destCh && session.service === "channel") {
      const selfAccountIds = new Set(session.players.map((pl) => pl.account.id));
      let otherUsers = 0;
      for (const s of world.sessions) {
        if (s === session || s.closed || s.service !== "channel" || !s.isAuthenticated || s.channelId !== destCh.id) {
          continue;
        }
        for (const sp of s.players) {
          if (!selfAccountIds.has(sp.account.id)) otherUsers++;
        }
      }
      capOk = otherUsers + session.players.length <= destCh.maxUsers;
    }
    if (!capOk) {
      if (cachedLevelOk && session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
      sendJoinFail(session, 2); // CantJoinRoom (target channel level or capacity ACL denied)
      return;
    }
  }
  const inviteKey = `${room.channelId}:${room.roomId}:${room.roomKey}`;
  const isInvited = session.invitedRooms.has(inviteKey);
  // Enforce private Square PK reservation ACL even when the intruder is already on the same channel.
  if (!isInvited && world.isRoomReservedForOther(room, session, now)) {
    if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
    sendJoinFail(session, 2); // CantJoinRoom
    return;
  }
  if (room.password.length > 0 && !isInvited) {
    // Gate BEFORE comparing password so an attacker cannot brute-force silently after exhausting quota.
    if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
    if (room.password !== password) {
      sendJoinFail(session, 1); // WrongPassword (sub_4E5BAD)
      return;
    }
  }

  const openSlots = room.slots.filter((s) => s.slotIdx < room.maxPlayers && s.state === "open");
  if (openSlots.length < session.players.length) {
    if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
    sendJoinFail(session, 2); // CantJoinRoom (full)
    return;
  }

  if (isInvited) {
    session.invitedRooms.delete(inviteKey);
  }
  // Leave prior room (using old channelId/roomChannelId) BEFORE switching session.channelId for cross-channel joins.
  leaveCurrentRoom(world, session);
  if (session.service === "square" && session.squareSlot >= 0) {
    leaveSquare(world, session);
  }
  if (crossChannelJoin && session.service === "channel") {
    session.channelId = room.channelId;
    session.channelType = room.channelType;
    const destDef = world.getChannel(room.channelId);
    for (const pl of session.players) {
      const tok = world.authTokens.get(pl.authKey);
      if (tok) {
        tok.targetChannelId = room.channelId;
        tok.targetChannelType = room.channelType;
        if (destDef && !destDef.isSquare) {
          tok.previousChannelId = room.channelId;
          tok.previousChannelType = room.channelType;
        }
      }
    }
  }
  placeSessionIntoRoom(world, session, room, charIds, false, "join");
}

function tryReadPasswordJoin(r: PacketReader): { password: string; charIds: number[] } | null {
  try {
    // Normalize EXACTLY like handleCreateRoom normalizes the stored password (control chars stripped,
    // MAX_ROOM_PASSWORD_LEN slice) so both paths agree on the byte sequence. Control chars can never
    // survive create-time normalization, so an unstripped join password containing them could never match.
    const password = stripControlChars(r.str()).slice(0, MAX_ROOM_PASSWORD_LEN);
    const pCnt = r.u8();
    if (pCnt < 1 || pCnt > 2 || r.remaining !== pCnt) return null;
    const charIds: number[] = [];
    for (let i = 0; i < pCnt; i++) charIds.push(r.u8());
    return { password, charIds };
  } catch {
    return null;
  }
}

/** C->S 77: Quick join -> S->C 84 (sub_4E62D9 -> 4F2C2E: u8 0, u16 id, u32 key, u8 mode, u8 slot; fail: u8 2). */
export function handleQuickJoin(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated) return;
  if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  const pCnt = r.remaining >= 1 ? Math.min(2, Math.max(1, r.u8())) : 1;
  const charIds: number[] = [];
  for (let i = 0; i < pCnt && r.remaining >= 1; i++) charIds.push(r.u8());
  const preferredMode = r.remaining >= 1 ? r.u8() : 0xff;
  const curCh = world.getChannel(session.channelId);
  if (!curCh || curCh.isSquare || isSessionInPlayingRoom(world, session)) {
    const fail = PacketWriter.withOpcode(84, 3);
    fail.u8(2); // CantFindEmptyRoom
    session.send(fail);
    return;
  }

  const now = Date.now();
  const curRoomChannelId = session.roomChannelId ?? session.channelId;
  const rooms = [...(world.roomsByChannel.get(session.channelId)?.values() ?? [])];
  const candidate = rooms.find(
    (rm) =>
      !(session.roomId === rm.roomId && curRoomChannelId === rm.channelId) &&
      !rm.isPlaying &&
      rm.password.length === 0 &&
      !world.isRoomReservedForOther(rm, session, now) &&
      (preferredMode === 0xff || rm.gameMode === preferredMode) &&
      rm.slots.filter((s) => s.slotIdx < rm.maxPlayers && s.state === "open").length >= session.players.length,
  );

  if (!candidate) {
    const fail = PacketWriter.withOpcode(84, 3);
    fail.u8(2); // CantFindEmptyRoom
    session.send(fail);
    return;
  }

  leaveCurrentRoom(world, session);
  placeSessionIntoRoom(world, session, candidate, charIds, false, "quick");
}

/** C->S 81: Return from shop/market to previous room if still open. */
export function handleReturnToRoom(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || session.channelId <= 0 || r.remaining < 6) return;
  if (isSessionInPlayingRoom(world, session)) {
    return; // Never teleport out of an active match or emit lobby S->C 70/85 into CGameStage
  }
  const prevId = r.u16();
  const prevKey = r.u32();
  const now = Date.now();
  const room = world.getRoom(session.channelId, prevId);
  if (room && session.roomId === room.roomId && (session.roomChannelId ?? session.channelId) === room.channelId) {
    return;
  }
  const wasInRoom = prevId > 0 && prevKey !== 0 && session.prevRoomId === prevId && session.prevRoomKey === prevKey;
  const inviteKey = room ? `${room.channelId}:${room.roomId}:${room.roomKey}` : "";
  const isInvited = inviteKey.length > 0 && session.invitedRooms.has(inviteKey);
  const reservedForOther = room ? !wasInRoom && !isInvited && world.isRoomReservedForOther(room, session, now) : false;
  const allowed = room ? !reservedForOther && (room.password.length === 0 || wasInRoom || isInvited) : false;
  if (room && room.roomKey === prevKey && !room.isPlaying && allowed) {
    const open = room.slots.filter((s) => s.slotIdx < room.maxPlayers && s.state === "open");
    if (open.length >= session.players.length) {
      if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
      session.prevRoomId = 0;
      session.prevRoomKey = 0;
      if (isInvited) session.invitedRooms.delete(inviteKey);
      leaveCurrentRoom(world, session);
      placeSessionIntoRoom(world, session, room, [], false, "join");
      return;
    }
  }
  if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  sendRoomListPage(world, session, 0);
}

function sendJoinFail(session: ClientSession, code: number): void {
  const w = PacketWriter.withOpcode(83, 3);
  w.u8(code);
  session.send(w);
}

function placeSessionIntoRoom(
  world: WorldState,
  session: ClientSession,
  room: GameRoom,
  charIds: number[],
  isCreator: boolean,
  replyKind: EnterReplyKind,
): void {
  const assigned: RoomSlot[] = [];
  for (let pIdx = 0; pIdx < session.players.length; pIdx++) {
    const player = session.players[pIdx]!;
    const slot = room.slots.find((s) => s.slotIdx < room.maxPlayers && s.state === "open");
    if (!slot) break;
    const savedChar = sanitizeTwV34CharId(player.character.char_id, true, 0);
    const chosenChar = sanitizeTwV34CharId(charIds[pIdx] ?? savedChar, true, savedChar);
    slot.state = "player";
    slot.session = session;
    slot.playerIdx = pIdx;
    slot.authKey = player.authKey;
    slot.charId = player.character.id;
    slot.selectedChar = chosenChar;
    slot.teamId = slot.slotIdx % 2;
    slot.ready = false;
    slot.alive = true;
    slot.trapped = false;
    slot.kills = 0;
    slot.deaths = 0;
    slot.loaded = false;
    slot.endAcked = false;
    slot.isCaptain = false;
    slot.lastKillerSlot = 0xff;
    slot.freeRescuesLeft = world.config.economy.freeRescuesPerRound;
    slot.exchangeOffer = undefined;
    assigned.push(slot);
  }
  if (assigned.length === 0) return;

  // Clear any prior pending exchange offer/confirmation when a new participant joins an exchange room.
  if (room.kind === "exchange") {
    for (const sl of room.slots) {
      sl.exchangeOffer = undefined;
    }
  }

  if (isCreator || room.slots[room.hostSlot]?.state !== "player") {
    room.hostSlot = assigned[0]!.slotIdx;
  }

  session.roomId = room.roomId;
  session.roomChannelId = room.channelId;
  session.slotIdx = assigned[0]!.slotIdx;
  // Entering any room invalidates prior shop/market return-to-room bypass tokens so a player
  // who moved on to another room cannot later bypass the old room's password via C->S 81.
  session.prevRoomId = 0;
  session.prevRoomKey = 0;
  session.stage =
    room.kind === "exchange" ? "exchange" : room.kind === "chatting" ? "chatting" : "prepare";

  // 1. Emit the exact CA.exe CLobbyStrategy reply opcode (all start with u8 0 = success!)
  if (replyKind === "practice") {
    // S->C 90 (sub_4E693D -> 4F2C80): u8 0, u16 roomId, u32 roomKey -> stage 18
    const p90 = PacketWriter.withOpcode(90, 3);
    p90.u8(0);
    p90.u16(room.roomId);
    p90.u32(room.roomKey);
    session.send(p90);
  } else if (replyKind === "join") {
    // S->C 83 (sub_4E5BAD -> vtable[+24] + sub_4E3FD9):
    //   Exchange (chType==128, 4F0B66): u8 0, u8 isChatting, u16 roomId, u8 gameMode, u8 roomOption
    //   Ladder/Special (10-slot, 4F15BF/4F3EC2 reads 0B): u8 0, u16 roomId, u8 gameMode, u8 roomOption
    //   Normal/Mission (4F2C4B/4F220B reads u8 hostSlot): u8 0, u8 hostSlot, u16 roomId, u8 gameMode, u8 roomOption
    const p83 = PacketWriter.withOpcode(83, 3);
    p83.u8(0);
    if (isExchangeChannel(room.channelType)) {
      p83.u8(room.kind === "chatting" ? 1 : 0);
    } else if (!isTenSlotChannel(room.channelType)) {
      p83.u8(room.hostSlot);
    }
    // sub_4E3FD9 (always called right after vtable[+24]!):
    p83.u16(room.roomId);
    p83.u8(room.gameMode);
    p83.u8(room.roomOption);
    session.send(p83);
  } else if (replyKind === "quick") {
    // S->C 84 (sub_4E62D9 -> vtable[+20] reads 0B): u8 0, u16 roomId, u32 roomKey, u8 gameMode, u8 roomOption
    const p84 = PacketWriter.withOpcode(84, 3);
    p84.u8(0);
    p84.u16(room.roomId);
    p84.u32(room.roomKey);
    p84.u8(room.gameMode);
    p84.u8(room.roomOption);
    session.send(p84);
  } else {
    // S->C 82 (sub_4E52D1 -> vtable[+16]):
    const p82 = PacketWriter.withOpcode(82, 3);
    p82.u8(0);
    if (isExchangeChannel(room.channelType)) {
      // CExchangeLobbyStrategy::sub_4F0C5D: u8 isChatting (1=stage 16, 0=stage 17), u16 roomId, u32 roomKey
      p82.u8(room.kind === "chatting" ? 1 : 0);
      p82.u16(room.roomId);
      p82.u32(room.roomKey);
    } else if (isTenSlotChannel(room.channelType) || room.channelType === 78) {
      // CLadder/CMission/CSpecialTournamentLobbyStrategy (4F15CF/4F2233/4F3ED2): u16 roomId, u32 roomKey, u8 roomOption
      p82.u16(room.roomId);
      p82.u32(room.roomKey);
      p82.u8(room.roomOption);
    } else {
      // CNormalLobbyStrategy::sub_4F2EA6: u16 roomId, u32 roomKey, u8 roomOption, u8 gameMode, u8 hostSlot
      p82.u16(room.roomId);
      p82.u32(room.roomKey);
      p82.u8(room.roomOption);
      p82.u8(room.gameMode);
      p82.u8(room.hostSlot);
    }
    session.send(p82);
  }

  // 2. Send room map info (S->C 111):
  //    - CChattingStage::sub_4D37C3 reads u16 mapCode ONLY (2 B)
  //    - CPrepareStage::sub_4FA2E6 reads u16 mapCode, u32 mapId (6 B)
  const p111 = PacketWriter.withOpcode(111, 3);
  p111.u16(room.mapCode);
  if (room.kind !== "chatting") {
    p111.u32(room.mapId);
  }
  session.send(p111);

  // 3. Send existing occupied, closed, and AI slots to the joiner so slot views match server state
  const getGuildNameCached = world.db.createGuildNameLookup();
  for (const sl of room.slots) {
    if (sl.state === "player" && !assigned.includes(sl)) {
      const pkt = buildSetPlayerOnPreparePacket(world, room, sl, getGuildNameCached);
      if (pkt) session.send(pkt);
    } else if (sl.slotIdx < room.maxPlayers && sl.state === "closed") {
      const p109 = PacketWriter.withOpcode(109, 3);
      p109.u8(((sl.slotIdx & 0x0f) << 4) | 1);
      session.send(p109);
    } else if (sl.slotIdx < room.maxPlayers && sl.state === "ai") {
      const p106 = PacketWriter.withOpcode(106, 3);
      p106.u16(sl.slotIdx);
      p106.u8(1);
      p106.u16(room.hostSlot);
      p106.u16(Math.max(1, sl.aiDifficulty));
      session.send(p106);
    }
  }

  // 4. Broadcast the newly assigned slot(s) to everyone in the room (including joiner!)
  for (const sl of assigned) {
    const pkt = buildSetPlayerOnPreparePacket(world, room, sl, getGuildNameCached);
    if (!pkt) continue;
    for (const member of world.getRoomSessions(room)) {
      member.send(pkt);
    }
  }

  syncRoomAllReadyTimer(room);
  broadcastRoomUpdate(world, room);
}

export function buildSetPlayerOnPreparePacket(
  world: WorldState,
  room: GameRoom,
  sl: RoomSlot,
  getGuildName?: (guildId: number) => string,
): PacketWriter | null {
  // Always read authoritative SQLite row so externally deleted accounts (e.g. adminCli WAL delete)
  // are skipped cleanly instead of rendering ghost slots from stale session cache.
  const ch = world.db.getCharacterById(sl.charId);
  if (!ch) return null;
  const now = Date.now();
  const inv = world.db.getEquippedInventory(sl.charId, now);
  const w = PacketWriter.withOpcode(103, 3);
  writeSetPlayerOnPrepare(w, {
    slotIdx: sl.slotIdx,
    authKey: sl.authKey,
    teamId: sl.teamId,
    charId: sl.selectedChar,
    ready: sl.ready,
    isHost: sl.slotIdx === room.hostSlot,
    character: ch,
    guildName: getGuildName ? getGuildName(ch.guild_id) : world.db.getGuildName(ch.guild_id),
    channelType: room.channelType,
    accessory: buildSlotAccessoryFromInventory(inv, now),
  });
  return w;
}

/** C->S 78: Leave current room back to lobby (or square for Square PK sockets). */
export function handleLeaveRoom(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated) return;
  if (session.service === "channel" && session.channelId <= 0 && session.roomId === null) return;
  const wasInRoom = session.roomId !== null;
  if (!wasInRoom && session.service !== "square") {
    if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  }
  leaveCurrentRoom(world, session);
  session.stage = session.service === "square" ? "square" : "lobby";
  if (session.service !== "square") {
    sendRoomListPage(world, session, 0);
  }
}

export function leaveCurrentRoom(world: WorldState, session: ClientSession, reason = 0): void {
  if (session.roomId === null) return;
  const roomChannelId = session.roomChannelId ?? session.channelId;
  const room = world.getRoom(roomChannelId, session.roomId);
  const oldRoomId = session.roomId;
  session.roomId = null;
  session.roomChannelId = null;
  session.slotIdx = -1;
  if (!room) return;

  const wasWaitingForLoad =
    room.isPlaying && room.slots.some((s) => s.state === "player" && !s.loaded);
  const aliveTeamsBefore = room.isPlaying
    ? new Set(
        room.slots
          .filter((s) => (s.state === "player" || s.state === "ai") && s.alive)
          .map((s) => s.teamId),
      ).size
    : 0;

  const freedSlots: Array<{ slotIdx: number; authKey: number }> = [];
  for (const sl of room.slots) {
    if (sl.session === session) {
      freedSlots.push({ slotIdx: sl.slotIdx, authKey: sl.authKey });
      if (room.timebombHolderSlot === sl.slotIdx) {
        room.timebombHolderSlot = -1;
      }
      sl.state = sl.slotIdx < room.maxPlayers ? "open" : "closed";
      sl.session = null;
      sl.authKey = 0;
      sl.charId = 0;
      sl.ready = false;
      sl.alive = false;
      sl.trapped = false;
      sl.kills = 0;
      sl.deaths = 0;
      sl.loaded = false;
      sl.endAcked = false;
      sl.isCaptain = false;
      sl.lastKillerSlot = 0xff;
      sl.freeRescuesLeft = world.config.economy.freeRescuesPerRound;
      sl.appearanceFlag = 0;
      sl.exchangeOffer = undefined;
    } else if (room.kind === "exchange" && sl.exchangeOffer) {
      // Clear partner's offer & confirmation when anyone departs an exchange room
      // so a third party joining the open slot can never instant-confirm a stale offer.
      sl.exchangeOffer = undefined;
    }
  }

  if (world.deleteRoomIfEmpty(room)) {
    broadcastRoomDelete(world, room.channelId, oldRoomId, room.roomKey);
    return;
  }

  // Reassign host if previous host left
  let hostChanged = false;
  if (freedSlots.some((f) => f.slotIdx === room.hostSlot)) {
    const nextHost = room.slots.find((s) => s.state === "player");
    if (nextHost) {
      room.hostSlot = nextHost.slotIdx;
      nextHost.ready = false;
      hostChanged = true;
    }
  }

  // Reconcile active vote-kick ballot after departure / host migration: drop if target left,
  // target became host, or fewer than 3 human sessions remain; otherwise prune departed voter(s).
  const voteKey = `${room.channelId}:${room.roomId}:${room.roomKey}`;
  const ballot = world.roomVoteKicks.get(voteKey);
  if (ballot) {
    const remainingSessions = world.getRoomSessions(room);
    const departingCharIds = new Set(session.players.map((pl) => pl.character.id));
    const currentHostSlot = room.slots[room.hostSlot];
    const targetIsCurrentHost =
      currentHostSlot !== undefined &&
      (currentHostSlot.charId === ballot.targetCharId ||
        Boolean(currentHostSlot.session?.players.some((pl) => pl.character.id === ballot.targetCharId)));
    if (
      departingCharIds.has(ballot.targetCharId) ||
      targetIsCurrentHost ||
      remainingSessions.length < 3
    ) {
      world.roomVoteKicks.delete(voteKey);
    } else {
      for (const cid of departingCharIds) {
        ballot.yesVotes.delete(cid);
        ballot.noVotes.delete(cid);
      }
      // If a voter leaving leaves the remaining eligible pool mathematically unable to reach majority,
      // close the deadlocked ballot immediately instead of blocking new vote-kicks for the full 30s TTL.
      const eligibleCharIds = new Set(
        remainingSessions
          .filter((s) => s.primary && !s.players.some((pl) => pl.character.id === ballot.targetCharId))
          .map((s) => s.primary!.character.id),
      );
      let noCount = 0;
      for (const cid of ballot.noVotes) {
        if (eligibleCharIds.has(cid)) noCount++;
      }
      const eligibleVoters = eligibleCharIds.size;
      const needed = Math.floor(eligibleVoters / 2) + 1;
      if (noCount > eligibleVoters - needed) {
        world.roomVoteKicks.delete(voteKey);
        sendVoteKickNotice(remainingSessions, 3, ballot.targetNickname);
      }
    }
  }

  // S->C 104 (sub_4D9BB1): u8 slotIdx, u32 authKey, u8 reason
  for (const f of freedSlots) {
    const p104 = PacketWriter.withOpcode(104, 3);
    p104.u8(f.slotIdx);
    p104.u32(f.authKey);
    p104.u8(reason);
    for (const s of world.getRoomSessions(room)) s.send(p104);
  }

  if (hostChanged) {
    const newHostSlot = room.slots[room.hostSlot];
    const p136 = PacketWriter.withOpcode(136, 3);
    p136.u8(room.hostSlot);
    const p105 = newHostSlot ? buildSlotStatePacket(room, newHostSlot) : null;
    for (const s of world.getRoomSessions(room)) {
      s.send(p136);
      if (p105) s.send(p105);
    }
  }

  // If a player left during map loading (before SC 137), unblock remaining loaded players.
  if (room.isPlaying && wasWaitingForLoad && freedSlots.length > 0) {
    maybeEmitMatchStart(world, room);
  }

  // If a mid-match leave/disconnect reduced alive teams from >1 down to <=1, OR removed the last alive
  // participant in a single-team co-op/practice/AI round (leaving only dead spectators), settle immediately
  // so remaining players are not stranded in CGameStage until matchTimeLimitSec expires.
  if (room.isPlaying && !room.matchSettled && freedSlots.length > 0) {
    const anyAliveAfter = room.slots.some(
      (s) => (s.state === "player" || s.state === "ai") && s.alive,
    );
    if (aliveTeamsBefore > 1 || !anyAliveAfter) {
      checkAndSettleMatch(world, room, true);
    }
  }

  // If the round already settled and a non-acking player disconnected, return remaining players to waiting room.
  if (room.isPlaying && room.matchSettled && freedSlots.length > 0) {
    maybeFinishMatchReturn(world, room);
  }

  // Re-tighten battle room maxPlayers toward mapDef.maxPlayers if a player departed a previously clamped tail slot.
  if (freedSlots.length > 0 && !room.isPlaying) {
    syncBattleRoomMaxPlayers(world, room, false);
    syncRoomAllReadyTimer(room, Date.now(), hostChanged);
  }

  broadcastRoomUpdate(world, room);
}

/** Known TW v34 game modes from CA.exe `CComponent` factory `sub_5308FD` (L269891–269974) + `0` (normal). */
export const VALID_GAME_MODES: ReadonlySet<number> = new Set([0, 1, 2, 3, 4, 10, 11, 12, 13, 14, 15, 16]);

/** C->S 83: Host updates room title & password -> S->C 94 (sub_501DBA -> 4FE0FE / 4FDF83). */
export function handleUpdateRoomTitle(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getHostRoom(world, session);
  if (!room || room.isPlaying || r.remaining < 4) return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const rawTitle = r.str();
  if (r.remaining < 2) return;
  const rawPass = r.str();
  const prevTitle = room.title;
  const prevPass = room.password;
  const prevOption = room.roomOption;
  const prevMode = room.gameMode;
  room.title =
    world.filterChat(rawTitle.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, MAX_ROOM_TITLE_LEN)) || room.title;
  room.password = rawPass.replace(/[\x00-\x1f\x7f]/g, "").slice(0, MAX_ROOM_PASSWORD_LEN);
  if (!isExchangeChannel(room.channelType)) {
    if (r.remaining >= 1) room.roomOption = r.u8();
    if (r.remaining >= 1) {
      const nextMode = r.u8();
      const canSwitchMode =
        VALID_GAME_MODES.has(nextMode) &&
        (room.kind === "practice" ? nextMode === 15 : nextMode !== 15);
      if (canSwitchMode) {
        room.gameMode = nextMode;
      }
    }
  }
  const changed =
    room.title !== prevTitle ||
    room.password !== prevPass ||
    room.roomOption !== prevOption ||
    room.gameMode !== prevMode;
  const w = PacketWriter.withOpcode(94, 3);
  w.str(room.title);
  w.str(room.password);
  if (!isExchangeChannel(room.channelType)) {
    // CPrepareGameStage::sub_4FE0FE unconditionally reads str title, str pwd, u8 opt1, u8 opt2!
    w.u8(room.roomOption);
    w.u8(room.gameMode);
  }
  for (const s of world.getRoomSessions(room)) s.send(w);
  // When the host locks or changes a room's password, revoke stale prevRoom* and invitedRooms bypass tokens
  // held by sessions currently outside the room so earlier invitees or departed visitors cannot bypass the new password.
  if (room.password !== prevPass && room.password.length > 0) {
    const inviteKey = `${room.channelId}:${room.roomId}:${room.roomKey}`;
    for (const s of world.sessions) {
      if (s.closed) continue;
      const inThisRoom =
        s.roomId === room.roomId && (s.roomChannelId ?? s.channelId) === room.channelId;
      if (!inThisRoom) {
        s.invitedRooms.delete(inviteKey);
        if (s.prevRoomId === room.roomId && s.prevRoomKey === room.roomKey) {
          s.prevRoomId = 0;
          s.prevRoomKey = 0;
        }
      }
    }
  }
  // Emit S->C 231 (sub_4FBA15: u8 1 = PwdChangedSuccess) to host when password changed in prepare room.
  if (room.password !== prevPass && room.kind !== "exchange" && room.kind !== "chatting") {
    const pwdAck = PacketWriter.withOpcode(231, 3);
    pwdAck.u8(1);
    session.send(pwdAck);
  }
  if (changed) {
    syncRoomAllReadyTimer(room, Date.now(), true);
    broadcastRoomUpdate(world, room);
  }
}

/**
 * C->S 85: Toggle ready -> S->C 105 (SlotState3 update; clears *(this+2555)==4 & sets bit 2 = 0x04 READY).
 * Note: S->C 109 (sub_4F9108) only toggles bit 0 (isClosed) for C->S 90 and never clears ready lock!
 */
export function handleToggleReady(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 1) return;
  const room = getSessionRoom(world, session);
  if (!room || room.isPlaying || room.kind === "exchange" || room.kind === "chatting") return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const isReady = r.u8() !== 0;

  for (const sl of room.slots) {
    if (sl.session === session) {
      sl.ready = sl.slotIdx === room.hostSlot ? false : isReady;
      const w = buildSlotStatePacket(room, sl);
      for (const s of world.getRoomSessions(room)) s.send(w);
    }
  }
  syncRoomAllReadyTimer(room);
}

/**
 * Reconcile a battle room's `maxPlayers` and open/closed tail slots against the active map's `maxPlayers`.
 * Never shrinks below the highest currently occupied player/AI slot index + 1.
 */
export function syncBattleRoomMaxPlayers(world: WorldState, room: GameRoom, allowExpand: boolean): void {
  if (room.kind !== "battle" && room.kind !== "practice") return;
  const mapDef = world.mapDefMap.get(room.mapId);
  if (!mapDef) return;
  const channelSlotCap = Math.min(room.slots.length, isTenSlotChannel(room.channelType) ? 10 : 8);
  let highestOccupied = 0;
  for (let i = 0; i < room.slots.length; i++) {
    const st = room.slots[i]!.state;
    if (st === "player" || st === "ai") highestOccupied = i + 1;
  }
  const desired = Math.max(
    Math.max(1, highestOccupied),
    Math.min(channelSlotCap, Math.max(1, Math.trunc(mapDef.maxPlayers))),
  );
  const targetMax = allowExpand ? desired : Math.min(room.maxPlayers, desired);
  if (targetMax === room.maxPlayers) return;

  const prevMax = room.maxPlayers;
  room.maxPlayers = targetMax;
  const roomSessions = world.getRoomSessions(room);
  for (let i = 0; i < room.slots.length; i++) {
    const sl = room.slots[i]!;
    let changed = false;
    if (i >= targetMax && sl.state === "open") {
      sl.state = "closed";
      changed = true;
    } else if (allowExpand && i >= prevMax && i < targetMax && sl.state === "closed") {
      sl.state = "open";
      changed = true;
    }
    if (changed) {
      const sw = buildSlotStatePacket(room, sl);
      for (const s of roomSessions) s.send(sw);
    }
  }
}

/**
 * C->S 86: Host changes selected map -> S->C 111.
 * - Normal / practice room (`sub_4FA2E6`): `u16 mapCode, u32 mapId`
 * - Chatting room (`CChattingStage::sub_4D37C3`, CA.exe.c:187947): `u16 mapCode` ONLY
 *   (clears `*(this + 2550) == 1` pending lock so chatting-room host UI never freezes!).
 */
export function handleSelectMap(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getHostRoom(world, session);
  if (!room || room.isPlaying || room.kind === "exchange" || r.remaining < 2) return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const mapCode = r.u16();
  if (room.kind === "chatting") {
    const changed = room.mapCode !== mapCode;
    room.mapCode = mapCode;
    room.mapId = mapCode;
    const w = PacketWriter.withOpcode(111, 3);
    w.u16(room.mapCode);
    for (const s of world.getRoomSessions(room)) s.send(w);
    if (changed) {
      broadcastRoomUpdate(world, room);
    }
    return;
  }
  const mapId = r.remaining >= 4 ? r.u32() : mapCode;
  if (world.config.strictMapValidation && !world.mapDefMap.has(mapId)) {
    return;
  }
  const changed = room.mapCode !== mapCode || room.mapId !== mapId;
  room.mapCode = mapCode;
  room.mapId = mapId;

  const w = PacketWriter.withOpcode(111, 3);
  w.u16(room.mapCode);
  w.u32(room.mapId);
  for (const s of world.getRoomSessions(room)) s.send(w);

  if (changed) {
    syncBattleRoomMaxPlayers(world, room, true);
    syncRoomAllReadyTimer(room, Date.now(), true);
    broadcastRoomUpdate(world, room);
  }
}

/** C->S 87: Switch team/color -> S->C 107 (sub_4FBE7D). */
export function handleChangeTeam(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 1) return;
  const room = getSessionRoom(world, session);
  if (!room || room.isPlaying || room.kind === "exchange" || room.kind === "chatting") return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const packed = r.u8();
  const playerIdx = (packed >> 4) & 0x0f;
  const teamId = packed & 0x0f;
  // TW v34 defines 8 team/color indices (0..7); reject out-of-range nibbles 8..15.
  if (teamId > 7) return;

  const slot = room.slots.find((s) => s.session === session && s.playerIdx === playerIdx);
  if (!slot) return;
  const changed = slot.teamId !== teamId;
  slot.teamId = teamId;
  if (changed && slot.slotIdx === room.hostSlot) {
    syncRoomAllReadyTimer(room, Date.now(), true);
  }

  const w = PacketWriter.withOpcode(107, 3);
  w.u8(((slot.slotIdx & 0x0f) << 4) | (teamId & 0x0f));
  w.u8(0);
  w.u8(0xff); // 0xFF = no second swapped slot
  for (const s of world.getRoomSessions(room)) s.send(w);
}

/** C->S 88: Change character in prepare room -> S->C 108 (sub_4FA757). */
export function handleChangeCharacter(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 2) return;
  const room = getSessionRoom(world, session);
  if (!room || room.isPlaying) return;
  const playerIdx = r.u8();
  const charId = r.u8() & 0x3f;
  // Reject unloaded (11, 13..19, 25..31) & OOB (32..63) CBomberAttr indices so peers never read
  // uninitialized/OOB `412 * charId + dword_8D181C` strings (e.g. CA.exe.c:69278, 432526, 437515).
  if (!isValidTwV34SelectedCharId(charId)) return;

  const slot = room.slots.find((s) => s.session === session && s.playerIdx === playerIdx);
  if (!slot) return;
  const owner = session.players[playerIdx] ?? session.primary;
  if (owner && !world.allowRoomAction(owner.account.id)) return;
  const changed = slot.selectedChar !== charId;
  if (changed) {
    if (owner && !world.allowWriteBurst(owner.account.id)) return;
    slot.selectedChar = charId;
    world.db.updateCharacterCharId(slot.charId, charId);
    world.syncCharacterCache(slot.charId);
    if (slot.slotIdx === room.hostSlot) {
      syncRoomAllReadyTimer(room, Date.now(), true);
    }
  }

  const w = PacketWriter.withOpcode(108, 3);
  w.u8(slot.slotIdx);
  w.u8(charId);
  w.u8(0);
  for (const s of world.getRoomSessions(room)) s.send(w);
}

/**
 * C->S 89 (sub_505BD7): Host sets AI Battle bot slot (u8 hostSlot, u8 targetSlot, u8 levelOrAction, u8 prevLevel)
 * -> S->C 106 (CPrepareStrategyAIBattle::sub_505D3A: u16 targetSlot, u8 enabled, u16 hostSlot, u16 aiLevel).
 * Note: S->C 110 is CPrepareStagePractice incremental NPC level (C->S 96 -> sub_4F7693), NOT AI Battle!
 */
export function handleSetAiSlot(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getHostRoom(world, session);
  if (!room || room.isPlaying || r.remaining < 4) return;
  if (room.kind === "exchange" || room.kind === "chatting") return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  r.u8(); // client-reported hostSlot (ignored; emit authoritative room.hostSlot)
  const targetSlot = r.u8();
  const levelOrAction = r.u8();
  const teamOrPrev = r.u8();
  if (targetSlot >= room.maxPlayers || targetSlot > 7) return;
  const sl = room.slots[targetSlot];
  if (!sl || sl.state === "player") return;

  const prevState = sl.state;
  const prevChar = sl.selectedChar;
  const prevTeam = sl.teamId;
  const prevDiff = sl.aiDifficulty;
  const prevMaxPlayers = room.maxPlayers;
  if (levelOrAction === 0xff) {
    if (sl.state !== "ai") return;
    sl.state = "open";
    sl.ready = false;
    sl.kills = 0;
    sl.deaths = 0;
    sl.trapped = false;
  } else {
    sl.state = "ai";
    sl.kills = 0;
    sl.deaths = 0;
    sl.trapped = false;
    // Keep raw levelOrAction for aiDifficulty while clamping selectedChar to a loaded CBomberAttr slot (0..10, 20..24).
    sl.selectedChar = sanitizeTwV34CharId(levelOrAction, false, 0);
    sl.teamId = teamOrPrev & 0x07;
    sl.aiDifficulty = Math.max(1, ((teamOrPrev >> 4) & 0x0f) || levelOrAction || 1);
    sl.ready = true;
  }
  const changed =
    sl.state !== prevState ||
    sl.selectedChar !== prevChar ||
    sl.teamId !== prevTeam ||
    sl.aiDifficulty !== prevDiff;

  const w = PacketWriter.withOpcode(106, 3);
  w.u16(targetSlot);
  w.u8(sl.state === "ai" ? 1 : 0);
  w.u16(room.hostSlot);
  w.u16(sl.aiDifficulty);
  for (const s of world.getRoomSessions(room)) s.send(w);

  if (levelOrAction === 0xff) {
    syncBattleRoomMaxPlayers(world, room, false);
  }
  if (changed) {
    // Only fan out lobby-wide S->C 85 when AI slot occupancy or maxPlayers changed (char/team/diff are not in S->C 85).
    if (sl.state !== prevState || room.maxPlayers !== prevMaxPlayers) {
      broadcastRoomUpdate(world, room);
    }
    syncRoomAllReadyTimer(room, Date.now(), true);
  }
}

/**
 * C->S 90 (sub_4F975D): Host opens/closes slot (u8 ((slotIdx<<4)|closedBit))
 * -> S->C 109 (CPrepareStage::sub_4F9108: u8 ((slot<<4)|closedBit);
 *    CPrepareStagePractice::sub_4F76FB appends u16 aiLevel when opening slot [closedBit==0]).
 */
export function handleSetSlotState(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getHostRoom(world, session);
  if (!room || room.isPlaying || room.kind === "exchange" || r.remaining < 1) return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const packed = r.u8();
  const slotIdx = (packed >> 4) & 0x0f;
  const closedBit = (packed & 0x0f) !== 0 ? 1 : 0;
  if (slotIdx >= room.maxPlayers) return;
  const sl = room.slots[slotIdx];
  if (!sl || sl.state === "player") return;

  const wasAi = sl.state === "ai";
  const prevMaxPlayers = room.maxPlayers;
  const nextState: RoomSlot["state"] =
    closedBit === 0 ? (room.kind === "practice" ? "ai" : "open") : "closed";
  const nextReady = closedBit === 0 && room.kind === "practice";
  const changed = sl.state !== nextState || sl.ready !== nextReady;
  sl.state = nextState;
  sl.ready = nextReady;
  sl.kills = 0;
  sl.deaths = 0;
  sl.trapped = false;
  const w = PacketWriter.withOpcode(109, 3);
  w.u8(((slotIdx & 0x0f) << 4) | closedBit);
  if (room.kind === "practice" && closedBit === 0) {
    w.u16(Math.max(1, sl.aiDifficulty));
  }
  for (const s of world.getRoomSessions(room)) s.send(w);
  if (wasAi && closedBit === 1) {
    syncBattleRoomMaxPlayers(world, room, false);
  }
  if (changed) {
    // S->C 85 carries only curPlayers (human slots) & maxPlayers — omit redundant lobby-wide fan-out when maxPlayers is unchanged.
    if (room.maxPlayers !== prevMaxPlayers) {
      broadcastRoomUpdate(world, room);
    }
    syncRoomAllReadyTimer(room, Date.now(), true);
  }
}

function evictRoomSlot(world: WorldState, room: GameRoom, targetSlot: RoomSlot): void {
  const kickedSession = targetSlot.session;
  if (!kickedSession) return;
  const targetName =
    kickedSession.players[targetSlot.playerIdx]?.character.nickname ??
    kickedSession.primary?.character.nickname ??
    "";
  const w = PacketWriter.withOpcode(112, 3);
  w.u32(targetSlot.authKey);
  w.str(targetName);
  for (const s of world.getRoomSessions(room)) s.send(w);

  leaveCurrentRoom(world, kickedSession, 1);
  // Revoke password / return-to-room bypass tokens so a kicked player cannot silently bypass room password via CS 76/81.
  kickedSession.invitedRooms.delete(`${room.channelId}:${room.roomId}:${room.roomKey}`);
  if (kickedSession.prevRoomId === room.roomId && kickedSession.prevRoomKey === room.roomKey) {
    kickedSession.prevRoomId = 0;
    kickedSession.prevRoomKey = 0;
  }
  kickedSession.stage = kickedSession.service === "square" ? "square" : "lobby";
  syncRoomAllReadyTimer(room, Date.now(), true);
}

/** C->S 91: Host kicks player -> S->C 112 (sub_502AE6: u32 targetAuthKey, str targetName) + remove slot. */
export function handleKickPlayer(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getHostRoom(world, session);
  if (!room || room.isPlaying || r.remaining < 4) return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const targetAuthKey = r.u32();
  if (r.remaining >= 1) r.u8(); // optional reason

  const targetSlot = room.slots.find((s) => s.state === "player" && s.authKey === targetAuthKey);
  if (!targetSlot?.session || targetSlot.session === session) return;
  evictRoomSlot(world, room, targetSlot);
}

function sendVoteKickNotice(sessions: readonly ClientSession[], code: number, text?: string): void {
  const w = PacketWriter.withOpcode(113, 3);
  w.u8(code);
  if (text !== undefined) w.str(text);
  for (const s of sessions) s.send(w);
}

/**
 * C->S 92 (sub_4D6180 / sub_502AE6): Initiate or vote on a non-playing room kick ballot (`u32 targetAuthKey, u8 accept`).
 * Emits exact CA.exe `S->C 113` (`sub_504DBE`) codes:
 *   0 = SendBanMsg, 1 = ProcessBanMsg, 2 + str = BanUser (evicts target), 3 + str = vote rejected.
 * State is stored in `world.roomVoteKicks` (never mutates `GameRoom` keys). Requires >= 3 human sessions.
 */
export function handleVoteReply(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 5 || !session.primary) return;
  const room = getSessionRoom(world, session);
  if (!room || room.isPlaying || room.kind === "exchange") return;
  const targetAuthKey = r.u32();
  const accept = r.u8() !== 0;

  const roomSessions = world.getRoomSessions(room);
  if (roomSessions.length < 3) return;
  const targetSlot = room.slots.find((s) => s.state === "player" && s.authKey === targetAuthKey);
  if (!targetSlot?.session || targetSlot.session === session) return;
  // Never vote-kick the current host (including a 2P host's sibling slot on the same TCP session,
  // which would evict the entire host session via leaveCurrentRoom); use AFK auto-transfer S->C 118 instead.
  const hostSession = room.slots[room.hostSlot]?.session;
  if (targetSlot.slotIdx === room.hostSlot || (hostSession && targetSlot.session === hostSession)) return;

  const voterCharId = session.primary.character.id;
  const voteKey = `${room.channelId}:${room.roomId}:${room.roomKey}`;
  const now = Date.now();
  const voteKickTtlMs = world.config.economy.voteKickTtlMs;
  let ballot = world.roomVoteKicks.get(voteKey);
  if (ballot && (ballot.startedAt > now || now - ballot.startedAt > voteKickTtlMs)) {
    world.roomVoteKicks.delete(voteKey);
    ballot = undefined;
  }

  const targetName =
    targetSlot.session.players[targetSlot.playerIdx]?.character.nickname ??
    targetSlot.session.primary?.character.nickname ??
    "";

  if (!ballot) {
    if (!accept) return;
    if (!world.allowInviteBurst(session.primary.account.id)) return;
    ballot = {
      targetAuthKey: targetSlot.authKey,
      targetCharId: targetSlot.charId,
      targetNickname: targetName,
      initiatorCharId: voterCharId,
      startedAt: now,
      yesVotes: new Set([voterCharId]),
      noVotes: new Set(),
    };
    world.roomVoteKicks.set(voteKey, ballot);
    sendVoteKickNotice([session], 0); // SendBanMsg
    const otherVoters = roomSessions.filter((s) => s !== session && s !== targetSlot.session);
    if (otherVoters.length > 0) sendVoteKickNotice(otherVoters, 1); // ProcessBanMsg
    return;
  }

  if (ballot.targetAuthKey !== targetSlot.authKey || ballot.targetCharId !== targetSlot.charId) {
    if (!world.allowRoomAction(session.primary.account.id)) return;
    sendVoteKickNotice([session], 1); // another vote already in progress
    return;
  }
  if (ballot.yesVotes.has(voterCharId) || ballot.noVotes.has(voterCharId)) return;
  if (accept) ballot.yesVotes.add(voterCharId);
  else ballot.noVotes.add(voterCharId);

  // Tally only votes belonging to currently present eligible human sessions.
  const eligibleCharIds = new Set(
    roomSessions
      .filter((s) => s !== targetSlot.session && s.primary)
      .map((s) => s.primary!.character.id),
  );
  let yesCount = 0;
  for (const cid of ballot.yesVotes) {
    if (eligibleCharIds.has(cid)) yesCount++;
  }
  let noCount = 0;
  for (const cid of ballot.noVotes) {
    if (eligibleCharIds.has(cid)) noCount++;
  }
  const eligibleVoters = eligibleCharIds.size;
  const needed = Math.floor(eligibleVoters / 2) + 1;
  if (yesCount >= needed) {
    world.roomVoteKicks.delete(voteKey);
    sendVoteKickNotice(roomSessions, 2, ballot.targetNickname);
    evictRoomSlot(world, room, targetSlot);
  } else if (noCount > eligibleVoters - needed) {
    world.roomVoteKicks.delete(voteKey);
    sendVoteKickNotice(roomSessions, 3, ballot.targetNickname);
  }
}

/** C->S 94: Host delegates host to target nickname -> S->C 136 (NOT 113!). */
export function handleDelegateHost(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getHostRoom(world, session);
  if (!room || room.isPlaying || r.remaining < 2) return;
  if (session.primary && !world.allowWriteBurst(session.primary.account.id)) return;
  const rawTarget = r.str().trim();
  if (!rawTarget) return;
  const targetLower = foldAsciiLower(rawTarget);
  let ciSlot: (typeof room.slots)[number] | undefined;
  let exactSlot: (typeof room.slots)[number] | undefined;
  for (const sl of room.slots) {
    if (sl.state !== "player") continue;
    const cachedPl = sl.session?.players[sl.playerIdx];
    const nick =
      cachedPl && cachedPl.character.id === sl.charId
        ? cachedPl.character.nickname
        : (sl.session?.players.find((pl) => pl.character.id === sl.charId)?.character.nickname ??
          world.db.getCharacterById(sl.charId)?.nickname);
    if (nick === rawTarget) {
      exactSlot = sl;
      break;
    }
    if (!ciSlot && nick !== undefined && foldAsciiLower(nick) === targetLower) {
      ciSlot = sl;
    }
  }
  const targetSlot = exactSlot ?? ciSlot;
  if (!targetSlot || targetSlot.slotIdx === room.hostSlot) return;
  transferRoomHost(world, room, targetSlot);
}

/** C->S 95: Emoticon / motion in room -> S->C 117 (sub_4F9BD3, NOT 114!). */
export function handleRoomEmoticon(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 3 || !session.primary) return;
  const room = getSessionRoom(world, session);
  if (!room || room.isPlaying) return;
  const slotIdx = r.u8();
  const sl = room.slots[slotIdx];
  if (!sl || sl.session !== session) return;
  // CPrepareStage::sub_4F9BD3 (CA.exe.c:220300) writes `this + 3 * slotIdx + 9478` (`this + 37912`, CSafeInt[8],
  // CA.exe.c:228385/228530); slots 8..9 in 10-slot channels overflow (slot 9 overwrites CGameObject vftable at +38024).
  // CChattingStage (`this + 37844`, L191336) allocates 12 entries (`0..11`); CExchangeStage (`+23056`, L404231) allocates 8 (maxPlayers=2).
  if ((room.kind === "battle" || room.kind === "practice") && slotIdx >= 8) return;
  const category = r.u8();
  const actionId = r.u8();
  const itemId = r.remaining >= 2 ? r.u16() : 0;
  // All three room S->C 117 receivers (sub_4F9BD3 L220285, sub_4D39F9 L188024, sub_5C3072 L400222) pass `category`
  // unchecked to sub_458F7C -> sub_64D1F3 (CA.exe.c:522896): `sprintf("%s%c%03d", dword_8D181C + 412*category + 348)`.
  // Reject unloaded (11..19, 25..31; incl. random 12) & OOB (32..255, up to +105,408 B) indices.
  if (!isLoadedTwV34BomberCharId(category)) return;
  if (!world.allowChatBurst(session.primary.account.id)) return;

  // sub_4F9BD3: u8 slot, u8 cat, u8 flag, u8 actionId, u16 itemId, u8 opt
  const w = PacketWriter.withOpcode(117, 3);
  w.u8(slotIdx);
  w.u8(category);
  w.u8(0);
  w.u8(actionId);
  w.u16(itemId);
  w.u8(0);
  for (const s of world.getRoomSessions(room)) s.send(w);
}

/**
 * C->S 96 (sub_4F7858): Adjust practice AI slot level (u8 slotIdx, u8 isInc [0=dec, 1=inc], range 1..31)
 * -> S->C 110 ('n', sub_4F7693: u8 slotIdx, u16 newLevel; clears *(this+2555)==8 lock).
 * NOTE: S->C 109 ('m', sub_4F9108) is the 1-byte slot lock/unlock toggle, NOT AI level!
 */
export function handlePracticeLevel(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getHostRoom(world, session);
  if (!room || room.isPlaying) return;
  if (room.kind === "exchange" || room.kind === "chatting") return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const slotIdx = r.remaining >= 1 ? r.u8() : 0;
  if (slotIdx >= room.maxPlayers) return;
  const sl = room.slots[slotIdx];
  if (!sl || sl.state === "player") return;
  const cur = Math.max(1, Math.min(31, sl.aiDifficulty || 1));
  let level = cur;
  if (r.remaining === 1) {
    const arg = r.u8();
    if (arg === 0) level = Math.max(1, cur - 1);
    else if (arg === 1) level = Math.min(31, cur + 1);
    else level = Math.max(1, Math.min(31, arg));
  } else if (r.remaining >= 2) {
    level = Math.max(1, Math.min(31, r.u16()));
  }
  const changed = sl.aiDifficulty !== level;
  sl.aiDifficulty = level;
  if (changed) {
    syncRoomAllReadyTimer(room, Date.now(), true);
  }
  const w = PacketWriter.withOpcode(110, 3);
  w.u8(slotIdx);
  w.u16(level);
  for (const s of world.getRoomSessions(room)) s.send(w);
}

/**
 * C->S 98 (sub_4DAB2E): Player shopping/busy indicator in room (u8 inShopOrMarket).
 * Note: Do NOT emit S->C 118 here — sub_502D04 handles S->C 118 as BanChiefWarning (AFK host kick: u8, u16 sec)!
 */
export function handleRoomOptionToggle(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const room = getSessionRoom(world, session);
  if (!room || room.isPlaying) return;
  if (r.remaining < 1) return;
  const flag = r.u8(); // busy/shopping flag (0=back, 1=in shop/market)
  for (const sl of room.slots) {
    if (sl.session === session) sl.appearanceFlag = flag;
  }
}

/**
 * C->S 99 (sub_4D4213): CChattingStage display items: u8 slotIdx, u16 cnt, cnt*(u32 category, u32 subSlot, u32 itemId)
 * -> S->C 123 (sub_4D533A + sub_4D52DC): same layout (NOTE: slotIdx is already the first byte!).
 *
 * When `itemId === 0` (unequip/clear), CA.exe `sub_4D533A` (`CA.exe.c:189440..189458`) indexes fixed arrays
 * with unchecked `u32 subSlot`:
 *   - `category === 10`: `sub_4B9561` -> `CGOSlotDecorator[9]` (`0..8`, stride `0x90`, `L164370/164650`)
 *   - `category === 12`: `sub_4B9583` -> `CGOCharDecoratorSet[9]` (`0..8`, stride `0xB8`, `L84128/84245`; OOB invokes `(*v5 + 144)(v5)` vtable call!)
 *   - `category === 19`: `sub_61D938 -> sub_445B6E -> sub_44587A` -> `CGOAvatar[12]` (`0..11`, `L69557..69596`)
 * Filter OOB unequip triples before broadcasting so malicious peers cannot crash/corrupt clients in chatting rooms.
 */
const MAX_CHATTING_DISPLAY_ITEMS = 64;
const MAX_CHATTING_SLOT_DECO_SUBSLOT = 8; // CGOSlotDecorator[9] (0..8)
const MAX_CHATTING_CHAR_DECO_SUBSLOT = 8; // CGOCharDecoratorSet[9] (0..8; index 8 is special ptr +417*4)
const MAX_CHATTING_AVATAR_DECO_SUBSLOT = 11; // CGOAvatar[12] (0..11)

export function handleChattingRoomDisplay(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 3 || !session.primary) return;
  const room = getSessionRoom(world, session);
  if (!room || room.kind !== "chatting" || room.isPlaying) return;
  const slotIdx = r.u8();
  const sl = room.slots[slotIdx];
  if (!sl || sl.session !== session) return;
  if (!world.allowChatBurst(session.primary.account.id)) return;
  const rawCnt = Math.min(MAX_CHATTING_DISPLAY_ITEMS, r.u16(), Math.floor(r.remaining / 12));
  const accepted: Array<[number, number, number]> = [];
  for (let i = 0; i < rawCnt; i++) {
    const category = r.u32();
    const subSlot = r.u32();
    const itemId = r.u32();
    if (
      itemId === 0 &&
      ((category === 10 && subSlot > MAX_CHATTING_SLOT_DECO_SUBSLOT) ||
        (category === 12 && subSlot > MAX_CHATTING_CHAR_DECO_SUBSLOT) ||
        (category === 19 && subSlot > MAX_CHATTING_AVATAR_DECO_SUBSLOT))
    ) {
      continue;
    }
    accepted.push([category, subSlot, itemId]);
  }
  if (rawCnt > 0 && accepted.length === 0) return;
  const w = PacketWriter.withOpcode(123, 3);
  w.u8(slotIdx);
  w.u16(accepted.length);
  for (const [category, subSlot, itemId] of accepted) {
    w.u32(category);
    w.u32(subSlot);
    w.u32(itemId);
  }
  for (const s of world.getRoomSessions(room)) s.send(w);
}

/**
 * C->S 101 (sub_5C42F1): CExchangeStage SSN / identity confirm (`str input`)
 * -> S->C 132 (sub_5C4352): `u8 ok` (non-0 = ok; 0 = SSNMismatched!).
 */
export function handleExchangeTargetConfirm(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getSessionRoom(world, session);
  if (!room || room.kind !== "exchange" || room.isPlaying || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  if (r.remaining >= 2) {
    try {
      r.str(); // SSN / target confirmation input
    } catch {
      return;
    }
  }
  const w = PacketWriter.withOpcode(132, 3);
  w.u8(1); // 1 = ok (0 = SSNMismatched)
  session.send(w);
}

/**
 * C->S 103 (sub_593DFD, HasFlag(0) TW=enabled): MyPage close option save (`u8 playerIdx, u8 optionVal`).
 * Fire-and-forget preference write — CA.exe TW v34 has no S->C 134 handler.
 */
export function handleRoomMiscAction(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || r.remaining < 2) return;
  const playerIdx = r.u8();
  const optionVal = r.u8();
  const p = session.players[playerIdx];
  if (!p) return;
  if (p.character.status_flag === optionVal) return;
  if (!world.allowWriteBurst(p.account.id)) return;
  p.character.status_flag = optionVal;
  world.db.updateCharacterStatusFlag(p.character.id, optionVal);
  world.syncCharacterCache(p.character.id);
}

/** C->S 93: Host starts game -> S->C 115 (sub_5015A8 -> stage 13 CGameStage). */
export function handleStartGame(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getHostRoom(world, session);
  if (!room || room.isPlaying) return;
  if (room.kind === "chatting" || room.kind === "exchange") return;
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;

  const resolvedMapId = r.remaining >= 4 ? r.u32() : room.mapId;
  if (r.remaining >= 4) r.u32(); // mapFlags
  if (r.remaining >= 1) r.u8(); // 0
  const selectedMapId = r.remaining >= 4 ? r.u32() : resolvedMapId;
  const nextMapId = resolvedMapId || selectedMapId || room.mapId;
  if (world.config.strictMapValidation && !world.mapDefMap.has(nextMapId)) {
    return;
  }

  // Optional strict C->S 93 start-game validation emitting CA.exe S->C 114 (sub_50151A -> sub_4FBF83) error codes:
  //   2 = AllMustReady, 3 = SmallPlayerNo, 5 = SmallTeamNo.
  if (world.config.strictStartValidation && room.kind === "battle") {
    const sendStartFail = (errCode: number): void => {
      const f = PacketWriter.withOpcode(114, 3);
      f.u8(errCode);
      session.send(f);
    };
    const occupiedSlots = room.slots.filter((sl) => sl.state === "player" || sl.state === "ai");
    const isSoloAllowedMode = room.gameMode === 14 || room.gameMode === 15 || room.gameMode === 16;
    const minRequired = Math.max(
      world.mapDefMap.get(nextMapId)?.minPlayers ?? 1,
      isSoloAllowedMode ? 1 : 2,
    );
    if (occupiedSlots.length < minRequired) {
      sendStartFail(3); // SmallPlayerNo
      return;
    }
    const unreadyGuest = room.slots.some(
      (sl) => sl.state === "player" && sl.slotIdx !== room.hostSlot && sl.session !== session && !sl.ready,
    );
    if (unreadyGuest) {
      sendStartFail(2); // AllMustReady
      return;
    }
    if (!isSoloAllowedMode) {
      const distinctTeams = new Set(occupiedSlots.map((sl) => sl.teamId));
      if (distinctTeams.size < 2) {
        sendStartFail(5); // SmallTeamNo
        return;
      }
    }
  }

  room.mapId = nextMapId;
  room.mapCode = world.mapDefMap.get(nextMapId)?.code ?? (nextMapId & 0xffff);
  world.roomVoteKicks.delete(`${room.channelId}:${room.roomId}:${room.roomKey}`);

  room.isPlaying = true;
  room.matchStarted = false;
  room.matchSettled = false;
  room.bombs.clear();
  room.brokenBricks.clear();
  room.brokenBrickCount = 0;
  const startMapDef = world.mapDefMap.get(room.mapId);
  const startTileGrid = startMapDef
    ? world.mapDestructibleGrids.get(startMapDef.fileName.toLowerCase())
    : undefined;
  room.liveBoxGridRef = startTileGrid ?? null;
  room.liveBoxMask = startTileGrid ? new Uint8Array(startTileGrid.destructibleMask) : null;
  room.droppedItemCount = 0;
  room.captainTeamsAssigned = 0;
  room.captainKillerSlot = 0xffffffff;
  room.stageClearWave = 0;
  room.stageClearNpcKills.clear();
  room.bulaTiles.clear();
  room.caughtRabbits.clear();
  room.rabbitSlotScores.clear();
  room.rabbitTeamScores.clear();
  room.timebombHolderSlot = -1;
  world.clearRoomTimers(room);
  room.roundId = world.nextRoundNumber();
  room.randSeed = randomBytes(4).readUInt32LE(0);
  room.mapSeq = (room.mapSeq + 1) & 0xffff;
  room.matchStartedAt = Date.now();
  room.nextBombId = 1;
  room.activeItemBoxIds.clear();

  const isRespawnMode = room.gameMode === 1 || room.gameMode === 10;
  const startTeams = new Set<number>();
  const assignedCaptainTeams = new Set<number>();
  for (const sl of room.slots) {
    const occupied = sl.state === "player" || sl.state === "ai";
    sl.alive = occupied;
    sl.trapped = false;
    sl.kills = 0;
    sl.deaths = 0;
    sl.loaded = sl.state !== "player";
    sl.endAcked = sl.state !== "player";
    sl.lives = occupied ? (isRespawnMode ? 99 : 1) : 0;
    sl.isCaptain = false;
    sl.lastKillerSlot = 0xff;
    sl.freeRescuesLeft = occupied ? world.config.economy.freeRescuesPerRound : 0;
    if (occupied) startTeams.add(sl.teamId);
    if (room.gameMode === 12 && occupied && !assignedCaptainTeams.has(sl.teamId)) {
      sl.isCaptain = true;
      assignedCaptainTeams.add(sl.teamId);
    }
  }
  room.startDistinctTeams = startTeams.size;
  room.captainTeamsAssigned = assignedCaptainTeams.size;
  room.allReadySinceMs = undefined;
  room.hostWarnedAtMs = undefined;

  // Schedule a map-load guard timer so a stalled/malicious client withholding C->S 130 cannot freeze the room forever.
  const startedRoundId = room.roundId;
  const loadRoomKeyForLog = room.roomKey;
  room.matchLoadTimer = setTimeout(() => {
    room.matchLoadTimer = undefined;
    try {
      if (!room.isPlaying || room.matchStarted || room.matchSettled || room.roundId !== startedRoundId) return;
      for (const sl of room.slots) {
        if (sl.state === "player") sl.loaded = true;
      }
      maybeEmitMatchStart(world, room);
    } catch (err) {
      // Timer callbacks reach DB-backed match-start paths; a failure here must not kill the process.
      world.logger.warn("match_load_guard_failed", {
        roomId: room.roomId,
        roomKey: loadRoomKeyForLog,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, world.config.matchLoadTimeoutMs);
  room.matchLoadTimer.unref?.();

  // S->C 115 (sub_5015A8) exact TW v34 layout!
  const w = PacketWriter.withOpcode(115, 3);
  if (isTenSlotChannel(room.channelType)) {
    const now = Date.now();
    const getGuildNameCached = world.db.createGuildNameLookup();
    for (let i = 0; i < 10; i++) {
      const sl = room.slots[i]!;
      const cachedPl = sl.state === "player" ? sl.session?.players[sl.playerIdx] : undefined;
      const ch =
        sl.state !== "player"
          ? null
          : cachedPl && cachedPl.character.id === sl.charId
            ? cachedPl.character
            : (sl.session?.players.find((pl) => pl.character.id === sl.charId)?.character ??
              world.db.getCharacterById(sl.charId));
      if (!ch) {
        w.u8(1); // empty / non-player slot
        w.raw(makeSlotState3(sl.state === "closed", sl.selectedChar, sl.teamId, sl.ready));
      } else {
        const inv = world.db.getEquippedInventory(sl.charId, now);
        w.u8(0); // occupied player
        w.u32(sl.authKey);
        writeUserSummary(w, ch, getGuildNameCached(ch.guild_id), room.channelType);
        w.raw(makeSlotState3(false, sl.selectedChar, sl.teamId, true, sl.slotIdx === room.hostSlot));
        w.u8(sl.teamId);
        // HasFlag(13) TW=True
        w.str(ch.custom_title);
        w.u32(ch.title_style);
        writeSlotAccessory(w, buildSlotAccessoryFromInventory(inv, now));
      }
    }
  }
  // Byte-exact CA.exe.c:226177..226274 (sub_5015A8) tail layout:
  //   u32 randSeed          -> sub_62A67A (deterministic match PRNG seed)
  //   u16 fxMapIdx          -> sub_52E70C(dword_9192A8, idx) (0-based Map/* index inside Fx.idx; prevents OOB read!)
  //   str mapFileName       -> _mbsnbcmp against Map/<fileName> basename
  //   u32 mapCatalogIdx     -> sub_5094E2(dword_8D18A8, idx) (0-based index into S->C 206; prevents InvalidMapReturnToLobby!)
  //   u8  gameMode          -> sub_62A785
  //   u8  isAuthority       -> sub_62A5CB (isAuthorityOrPcMap)
  //   u8  activeSlotCount   -> sub_62B770 (MUST include every active human/AI slot 0..7 and omit empty slots!
  //                            CPrepareStage::sub_4F951C [L219863] & CPrepareStagePractice::sub_4F794B [L218235]
  //                            abort back to lobby whenever a human slot stays at default resolvedCharId=-1.)
  //   activeSlotCount * 9 B:
  //     u8  slotIdx         (0..7)
  //     i8  spawnPointIdx   -> sub_62B697 (+104; wrapped modulo map binary spawn count to avoid sub_527383 OOB read)
  //     i8  resolvedCharId  -> sub_62B637 (+80; Random 12 resolved to concrete loaded 0..10 C00..C10)
  //     i8  resolvedTeamId  -> sub_62B657 (+92; clamped 0..7 for stack bool[8] at CA.exe.c:272426)
  //     u8  reserved        (0)
  //     i32 userState       (-1 / 0xFFFFFFFF skips sub_4C4086(sub_62A5F6(slot), v25), avoiding NULL deref on AI slots)
  //   u8  hasExtraMode      -> 0
  const startInfo = world.resolveMapStartInfo(room.mapId);
  const activeSlots = room.slots.filter(
    (sl) => sl.slotIdx < 8 && (sl.state === "player" || sl.state === "ai"),
  );
  const spawnPoolSize = Math.max(1, Math.min(8, startInfo.mapDef?.maxPlayers ?? 8));
  w.u32(room.randSeed);
  w.u16(startInfo.fxMapIdx);
  w.str(startInfo.fileName);
  w.u32(startInfo.catalogIdx);
  w.u8(room.gameMode);
  w.u8(0);
  w.u8(activeSlots.length);
  for (let activeIdx = 0; activeIdx < activeSlots.length; activeIdx++) {
    const sl = activeSlots[activeIdx]!;
    w.u8(sl.slotIdx);
    w.u8(activeIdx % spawnPoolSize);
    w.u8(resolveMatchSlotCharId(sl.selectedChar, room.randSeed, sl.slotIdx));
    w.u8(sl.teamId & 0x07);
    w.u8(0);
    w.u32(0xffffffff);
  }
  w.u8(0); // hasExtraModeData = 0

  for (const s of world.getRoomSessions(room)) {
    s.stage = "game";
    s.send(w);
  }
  broadcastRoomUpdate(world, room);
}

/**
 * Resolve a slot's lobby `selectedChar` to a concrete, loaded TW v34 `CBomberAttr` index
 * (`0..10` `C00..C10` or `20..24`) for `S->C 115` (`sub_5015A8` -> `sub_62B637` -> `CBombOwner::sub_4550B3`).
 * Random (`12`) or any unloaded index is deterministically resolved to `0..10` (`C00..C10`) using
 * `randSeed` and `slotIdx` so every client receives a populated bomber entry (never uninitialized memory).
 */
export function resolveMatchSlotCharId(selectedChar: number, randSeed: number, slotIdx: number): number {
  const masked = (Number.isFinite(selectedChar) ? Math.trunc(selectedChar) : 0) & 0x3f;
  if (isLoadedTwV34BomberCharId(masked)) return masked;
  return (((randSeed >>> 0) ^ Math.imul((slotIdx & 0x07) + 1, 0x9e3779b1)) >>> 0) % 11;
}

/** C->S 151: Re-sync room prepare state. */
export function handleResyncRoom(world: WorldState, session: ClientSession): void {
  const room = getSessionRoom(world, session);
  if (!room || room.isPlaying || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const getGuildNameCached = world.db.createGuildNameLookup();
  for (const sl of room.slots) {
    if (sl.state === "player") {
      const pkt = buildSetPlayerOnPreparePacket(world, room, sl, getGuildNameCached);
      if (pkt) session.send(pkt);
    }
  }
}

/** C->S 100: CExchangeStage offer / lock / confirm / cancel -> S->C 129 / 130 (NOT 249..251!). */
export function handleExchangeAction(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 1) return;
  const room = getSessionRoom(world, session);
  if (!room || room.kind !== "exchange") return;
  const mySlot = room.slots[session.slotIdx];
  if (!mySlot || mySlot.session !== session) return;

  const action = r.u8();
  // Always pair against the remote session's primary slot (never a 2P sibling on the same socket)
  // so 2P dual-account players trading with a remote partner reset partner confirmation and settle properly.
  const otherSlot =
    room.slots.find((s) => s.state === "player" && s.session !== session && s.slotIdx === s.session?.slotIdx) ??
    room.slots.find((s) => s.state === "player" && s.session !== session);

  if (action === 3) {
    if (r.remaining < 5) return;
    if (session.primary && !world.allowWriteBurst(session.primary.account.id)) return;
    const myChar = world.db.getCharacterById(mySlot.charId);
    if (!myChar) return;
    const rawLucci = r.u32();
    const lucci = Math.min(rawLucci, myChar.lucci);
    const count = Math.min(r.u8(), 20);
    // CA.exe sub_5C8912 + sub_64E4AD sends item_id (NOT SQLite uid); match item_id first, then uid
    // so long-running DB uids (>= 1001) never collide with item_ids; skip already-picked rows.
    const now = Date.now();
    const pickedUids = new Set<number>();
    const candidatesByItemId = new Map<number, InventoryRow[]>();
    const items: Array<{ itemUid: number; itemId: number; quantity: number; expireDate: Date | null }> = [];
    for (let i = 0; i < count; i++) {
      if (r.remaining < 20) break;
      const rawId = r.u32();
      const requestedExpireMs = parseWindowsSystemTime(r.systemTime());
      let cands = candidatesByItemId.get(rawId);
      if (cands === undefined) {
        // Fetch up to max(count, 64) copies via idx_inventory_char_item so exact SYSTEMTIME matching
        // finds the requested timed copy even when offering 1 item out of multiple copies.
        cands = world.db.listUnequippedInventoryByItemId(mySlot.charId, rawId, now, Math.max(count, 64));
        candidatesByItemId.set(rawId, cands);
      }
      // Prefer an exact expire_ms match (within +/- 60s for SYSTEMTIME/OLE rounding) when multiple timed copies exist.
      const byExactExpire =
        requestedExpireMs !== null
          ? cands.find(
              (row) =>
                !pickedUids.has(row.uid) &&
                row.expire_ms > 0 &&
                Math.abs(row.expire_ms - requestedExpireMs) <= 60_000,
            )
          : cands.find((row) => !pickedUids.has(row.uid) && row.expire_ms === 0);
      const byItemId = byExactExpire ?? cands.find((row) => !pickedUids.has(row.uid));
      const inv = byItemId ?? (pickedUids.has(rawId) ? null : world.db.getInventoryItem(mySlot.charId, rawId));
      if (!inv) continue;
      const def = world.shopItemMap.get(inv.item_id);
      if (!def || !def.marketable) continue;
      if (isInventoryEquipped(inv) || isInventoryExpired(inv, now)) continue;
      pickedUids.add(inv.uid);
      items.push({
        itemUid: inv.uid,
        itemId: inv.item_id,
        quantity: Math.max(1, inv.quantity),
        expireDate: inv.expire_ms > 0 ? new Date(inv.expire_ms) : null,
      });
    }
    mySlot.exchangeOffer = { lucci, items, locked: true, confirmed: false };
    // Reset partner's confirmation whenever an offer changes to prevent bait-and-switch scams.
    if (otherSlot?.exchangeOffer) {
      otherSlot.exchangeOffer.confirmed = false;
    }

    // S->C 130 (sub_5C2D9C): u8 slotIdx, StockContainer (NOT S->C 129!)
    const upd = PacketWriter.withOpcode(130, 3);
    upd.u8(mySlot.slotIdx);
    writeStockContainer(upd, lucci, items);
    for (const s of world.getRoomSessions(room)) s.send(upd);
    return;
  }

  if (action === 4 && mySlot.exchangeOffer) {
    if (!otherSlot || otherSlot.session?.closed) return;
    if (mySlot.exchangeOffer.confirmed && !otherSlot.exchangeOffer?.confirmed) return;
    if (session.primary && !world.allowWriteBurst(session.primary.account.id)) return;
    mySlot.exchangeOffer.confirmed = true;
    const myNick =
      session.players[mySlot.playerIdx]?.character.nickname ?? session.primary?.character.nickname ?? "";
    if (otherSlot?.exchangeOffer?.confirmed && otherSlot.charId !== mySlot.charId) {
      const offA = mySlot.exchangeOffer;
      const offB = otherSlot.exchangeOffer;
      const tx = world.db.db.transaction((): boolean => {
        const chA = world.db.getCharacterById(mySlot.charId);
        const chB = world.db.getCharacterById(otherSlot.charId);
        if (!chA || !chB || chA.lucci < offA.lucci || chB.lucci < offB.lucci) return false;
        const nextLucciA = chA.lucci - offA.lucci + offB.lucci;
        const nextLucciB = chB.lucci - offB.lucci + offA.lucci;
        if (nextLucciA > MAX_U32 || nextLucciB > MAX_U32) return false;

        // Re-verify every offered item still belongs to its seller with unchanged item_id,
        // stack quantity, and non-expired lifetime (blocks cross-socket stack consumption scams).
        const now = Date.now();
        const verifiedA = offA.items.map((it) => {
          const row = world.db.getInventoryItem(chA.id, it.itemUid);
          if (!row || row.item_id !== it.itemId || Math.max(1, row.quantity) !== it.quantity) return null;
          if (isInventoryEquipped(row) || (row.expire_ms > 0 && row.expire_ms <= now)) return null;
          return row;
        });
        const verifiedB = offB.items.map((it) => {
          const row = world.db.getInventoryItem(chB.id, it.itemUid);
          if (!row || row.item_id !== it.itemId || Math.max(1, row.quantity) !== it.quantity) return null;
          if (isInventoryEquipped(row) || (row.expire_ms > 0 && row.expire_ms <= now)) return null;
          return row;
        });
        if (verifiedA.some((v) => !v) || verifiedB.some((v) => !v)) return false;
        const maxCap = world.config.economy.maxInventoryItems;

        world.db.adjustLucci(chA.id, offB.lucci - offA.lucci);
        world.db.adjustLucci(chB.id, offA.lucci - offB.lucci);
        // Delete ALL offered rows from BOTH players before inserting/stacking grants.
        // Interleaving delete-A -> stack-into-B -> delete-B would silently merge A's stackable
        // consumable into B's still-unremoved offered row of the same item_id, then delete B's
        // merged row while granting only B's stale snapshot quantity to A (destroying A's items!).
        for (const row of verifiedA) {
          if (!row) continue;
          if (!world.db.deleteInventoryItem(chA.id, row.uid)) throw new Error("exchange item vanished");
        }
        for (const row of verifiedB) {
          if (!row) continue;
          if (!world.db.deleteInventoryItem(chB.id, row.uid)) throw new Error("exchange item vanished");
        }
        for (const row of verifiedA) {
          if (!row) continue;
          world.db.addOrStackInventoryItem(
            chB.id,
            row.item_id,
            Math.max(1, row.quantity),
            row.expire_ms,
            row.custom_text,
            0xff,
            world.isConsumableStackable(row.item_id),
          );
        }
        for (const row of verifiedB) {
          if (!row) continue;
          world.db.addOrStackInventoryItem(
            chA.id,
            row.item_id,
            Math.max(1, row.quantity),
            row.expire_ms,
            row.custom_text,
            0xff,
            world.isConsumableStackable(row.item_id),
          );
        }
        if (world.db.countInventoryItems(chA.id) > maxCap || world.db.countInventoryItems(chB.id) > maxCap) {
          throw new Error("exchange inventory full");
        }
        return true;
      });
      let ok = false;
      try {
        ok = tx();
      } catch {
        ok = false;
      }
      if (ok) {
        const tradeNow = Date.now();
        if (offA.items.some((it) => isTitleTicketDef(world.shopItemMap.get(it.itemId)))) {
          syncCharacterCustomTitle(world, mySlot.charId, tradeNow);
        }
        if (offB.items.some((it) => isTitleTicketDef(world.shopItemMap.get(it.itemId)))) {
          syncCharacterCustomTitle(world, otherSlot.charId, tradeNow);
        }
        const freshA = world.syncCharacterCache(mySlot.charId);
        const freshB = world.syncCharacterCache(otherSlot.charId);
        if (offA.lucci !== offB.lucci) {
          if (freshA) pushShopLucci(world, mySlot.charId, freshA.lucci);
          if (freshB) pushShopLucci(world, otherSlot.charId, freshB.lucci);
        }
        if (offA.items.length > 0 || offB.items.length > 0) {
          syncSiblingInventory(world, mySlot.charId, session);
          syncSiblingInventory(world, otherSlot.charId, otherSlot.session ?? undefined);
        }
        // S->C 129 case 10 (sub_5C6916): u8 10 + slot-ordered StockContainer[] (lower slot received, higher slot received)
        const s0Offer = mySlot.slotIdx < otherSlot.slotIdx ? offB : offA;
        const s1Offer = mySlot.slotIdx < otherSlot.slotIdx ? offA : offB;
        const done = PacketWriter.withOpcode(129, 3);
        done.u8(10); // trade complete -> CExchangeSuccessDlg
        writeStockContainer(done, s0Offer.lucci, s0Offer.items);
        writeStockContainer(done, s1Offer.lucci, s1Offer.items);
        for (const s of world.getRoomSessions(room)) s.send(done);
        mySlot.exchangeOffer = undefined;
        otherSlot.exchangeOffer = undefined;
      } else {
        mySlot.exchangeOffer = undefined;
        otherSlot.exchangeOffer = undefined;
        const cancel = PacketWriter.withOpcode(129, 3);
        cancel.u8(6);
        cancel.str(myNick);
        for (const s of world.getRoomSessions(room)) s.send(cancel);
      }
    } else {
      // S->C 129 case 4 (sub_5C6916): ExConfirm ("%s玩家確認了要交換的道具")
      const cfm = PacketWriter.withOpcode(129, 3);
      cfm.u8(4);
      cfm.str(myNick);
      for (const s of world.getRoomSessions(room)) s.send(cfm);
    }
    return;
  }

  // Cancel / unlock -> S->C 129 case 6 (sub_5C6916): ExCanceled ("%s玩家取消了確認道具。")
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  mySlot.exchangeOffer = undefined;
  if (otherSlot?.exchangeOffer) otherSlot.exchangeOffer.confirmed = false;
  const myNick =
    session.players[mySlot.playerIdx]?.character.nickname ?? session.primary?.character.nickname ?? "";
  const cancel = PacketWriter.withOpcode(129, 3);
  cancel.u8(6);
  cancel.str(myNick);
  for (const s of world.getRoomSessions(room)) s.send(cancel);
}

function isSessionInPlayingRoom(world: WorldState, session: ClientSession): boolean {
  return Boolean(getSessionRoom(world, session)?.isPlaying);
}

function getSessionRoom(world: WorldState, session: ClientSession): GameRoom | null {
  if (session.roomId === null) return null;
  return world.getRoom(session.roomChannelId ?? session.channelId, session.roomId) ?? null;
}

function getHostRoom(world: WorldState, session: ClientSession): GameRoom | null {
  const room = getSessionRoom(world, session);
  if (!room) return null;
  const hostSlot = room.slots[room.hostSlot];
  if (!hostSlot || hostSlot.session !== session) return null;
  return room;
}
