/**
 * Phase 2: Lobby stage handlers (room list pages, waiting player list, room detail, invites,
 * direct/room invites, and server redirect requests to Shop/Market/Square).
 *
 * Every S->C opcode & layout audited directly against CA.exe.c (TW v34):
 *   S->C  24  Room invite popup (sub_4EA384; chType==128 adds u8 isChatting before title & u8 roomKind after)
 *   S->C  69  Waiting player list (sub_4C50F2)
 *   S->C  70  Clear lobby room list
 *   S->C  72  All-users page (sub_4C5051)
 *   S->C  76  Direct invite / trade request forward (C->S 70)
 *   S->C  85  Lobby room list full entry add/update (sub_4E37F7 -> sub_4E3583, includes isPlaying & mapCode)
 *   S->C  86  Room detail response (sub_4E51B3: u8 1=ok, 8/12 slots, u32 mapId; 0=NotValidRoomInfo)
 *   S->C 261  Shop/Market redirect ok (sub_577CA3: u8 != 0 ok, 0 = CannotConnectToShopServer)
 *   S->C 373  Square redirect (sub_4E789C: u8 1, u8 chType, u32 chId, u32 ipv4_host, u16 port)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import { clampFiniteUInt, isExchangeChannel, writeRoomListEntryBattle, writeUserSummary } from "../codec/structs.ts";
import { ipv4ToHostU32 } from "../config.ts";
import type { ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";
import { sendSystemNotice } from "./common.ts";
import { leaveSquare } from "./square.ts";

const ROOMS_PER_PAGE = 8;
const USERS_PER_PAGE = 11;

/**
 * C->S 64 (0x004C4798): Request all channel users page -> S->C 72 (sub_4C5051: u16 pageIdx, u8 cnt, cnt * UserSummary).
 * Note: clears client pending flag *(CUserListMan + 1049) = 0.
 */
export function handleAllUsersPage(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const pageIdx = r.remaining >= 2 ? r.u16() : 0;
  const entries = world
    .getChannelSessions(session.channelId)
    .flatMap((s) => s.players.map((p) => p.character));
  const slice = entries.slice(pageIdx * USERS_PER_PAGE, pageIdx * USERS_PER_PAGE + USERS_PER_PAGE);

  const getGuildNameCached = world.db.createGuildNameLookup();
  const w = PacketWriter.withOpcode(72, 3);
  w.u16(pageIdx);
  w.u8(slice.length);
  for (const ch of slice) {
    writeUserSummary(w, ch, getGuildNameCached(ch.guild_id), session.channelType);
  }
  session.send(w);
}

export function sendRoomListPage(world: WorldState, session: ClientSession, pageIdx = 0): void {
  const rooms = [...(world.roomsByChannel.get(session.channelId)?.values() ?? [])].sort(
    (a, b) => a.roomId - b.roomId,
  );
  const safePage = Number.isFinite(pageIdx) ? Math.max(0, Math.trunc(pageIdx)) : 0;
  const start = safePage * ROOMS_PER_PAGE;
  const slice = rooms.slice(start, start + ROOMS_PER_PAGE);

  // S->C 70: clear current client lobby room list page
  session.sendEmpty(70);

  // S->C 85 ('U', sub_4E37F7 -> sub_4E3583): one full RoomListEntry_Battle per room on the page
  // (NOTE: S->C 87 sub_4E368A omits isPlaying + mapCode and hardcodes 0 / 255!)
  for (const rm of slice) {
    const w = PacketWriter.withOpcode(85, 3);
    writeRoomListEntryBattle(w, {
      roomId: rm.roomId,
      roomKey: rm.roomKey,
      title: rm.title,
      gameMode: rm.gameMode,
      hasPassword: rm.password.length > 0,
      isPlaying: rm.isPlaying,
      mapCode: rm.mapCode,
      curPlayers: world.countRoomPlayers(rm),
      maxPlayers: rm.maxPlayers,
      roomOption: rm.roomOption,
      mapId: rm.mapId,
    });
    session.send(w);
  }
}

/** C->S 79: Request lobby waiting players page -> S->C 69 (sub_4C50F2). */
export function handleWaitingUserList(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const pageIdx = r.remaining >= 2 ? r.u16() : 0;
  const lobbySessions = world.getLobbySessions(session.channelId);
  const entries = lobbySessions.flatMap((s) => s.players.map((p) => p.character));
  const slice = entries.slice(pageIdx * USERS_PER_PAGE, pageIdx * USERS_PER_PAGE + USERS_PER_PAGE);

  const getGuildNameCached = world.db.createGuildNameLookup();
  const w = PacketWriter.withOpcode(69, 3);
  w.u16(pageIdx);
  w.u8(slice.length);
  for (const ch of slice) {
    writeUserSummary(w, ch, getGuildNameCached(ch.guild_id), session.channelType);
  }
  session.send(w);
}

/** C->S 67: Query room details -> S->C 86 ('V', sub_4E51B3: u8 1=ok, 8/12 slots, u32 mapId; 0=NotValidRoomInfo!). */
export function handleRoomDetail(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary || r.remaining < 6) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const roomId = r.u16();
  const roomKey = r.u32();
  const room = world.getRoom(session.channelId, roomId);
  const w = PacketWriter.withOpcode(86, 3);
  const inviteKey = room ? `${room.channelId}:${room.roomId}:${room.roomKey}` : "";
  const isInvited = inviteKey.length > 0 && session.invitedRooms.has(inviteKey);
  if (
    !room ||
    (roomKey !== 0 && room.roomKey !== roomKey) ||
    (!isInvited && world.isRoomReservedForOther(room, session))
  ) {
    w.u8(0); // 0 = NotValidRoomInfo (sub_4E51B3: if (R_u8 != 0) parse slots else error!)
    session.send(w);
    return;
  }
  w.u8(1); // 1 = ok
  const slotCount = isExchangeChannel(session.channelType) ? 12 : 8;
  for (let i = 0; i < slotCount; i++) {
    const sl = room.slots[i];
    if (sl && sl.state === "player") {
      const cachedPl = sl.session?.players[sl.playerIdx];
      const ch =
        cachedPl && cachedPl.character.id === sl.charId
          ? cachedPl.character
          : (sl.session?.players.find((pl) => pl.character.id === sl.charId)?.character ??
            world.db.getCharacterById(sl.charId));
      w.u8(1); // occupied
      w.u8(sl.selectedChar);
      w.str(ch?.nickname ?? "");
      w.u16(clampFiniteUInt(ch?.level ?? 1, 0xffff));
      w.u8(sl.teamId);
      w.u8(sl.ready ? 1 : 0);
    } else {
      w.u8(0); // empty
    }
  }
  w.u32(room.mapId);
  session.send(w);
}

/**
 * C->S 70 (0x004D036A / 0x004D185E): 1:1 exchange/direct invite -> S->C 76 (sub_4D185E) to target.
 * Wire order in CA.exe: u8 kind (0=ask, 1=accept, 2=reject), str targetName!
 */
export function handleDirectInvite(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 3) return;
  const kind = r.u8();
  const targetName = r.str().trim();
  if (!targetName || !world.isActiveGameplaySession(session) || session.channelId <= 0) {
    const miss = PacketWriter.withOpcode(76, 3);
    miss.u8(5);
    miss.str(targetName);
    session.send(miss);
    return;
  }
  if (!world.allowInviteBurst(p.account.id)) return;
  const target = world.findOnlineByNicknameOnService(targetName, "channel");
  if (!target || target.closed || target === session || target.channelId <= 0) {
    // sub_4D185E case 5: AskExNoUser (str targetName)
    const miss = PacketWriter.withOpcode(76, 3);
    miss.u8(5);
    miss.str(targetName);
    session.send(miss);
    return;
  }
  if (kind !== 1 && kind !== 2) {
    const senderRoom =
      session.roomId !== null ? world.getRoom(session.roomChannelId ?? session.channelId, session.roomId) : undefined;
    const targetRoom =
      target.roomId !== null ? world.getRoom(target.roomChannelId ?? target.channelId, target.roomId) : undefined;
    if (senderRoom?.isPlaying || targetRoom?.isPlaying) {
      // sub_4D185E case 8: AskExBusy (str targetName)
      const busy = PacketWriter.withOpcode(76, 3);
      busy.u8(8);
      busy.str(targetName);
      session.send(busy);
      return;
    }
  }
  // S->C 76 (sub_4D185E):
  //   case 0: str fromName, u8 flag (incoming invite dialog)
  //   case 1: str fromName (accepted notice)
  //   case 2: str fromName (rejected notice)
  const w = PacketWriter.withOpcode(76, 3);
  if (kind === 1 || kind === 2) {
    w.u8(kind);
    w.str(p.character.nickname);
  } else {
    w.u8(0);
    w.str(p.character.nickname);
    w.u8(kind);
  }
  target.send(w);
}

/** C->S 74: Client category-9 preference/option toggle (u8 playerIdx, u8 flag). */
export function handleLobbyRefresh(_world: WorldState, session: ClientSession, r?: PacketReader): void {
  if (!session.isAuthenticated) return;
  if (r && r.remaining >= 2) {
    r.u8(); // playerIdx
    r.u8(); // flag
  }
}

/** C->S 21: Invite player to room -> S->C 24 to target. */
export function handleRoomInvite(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p || r.remaining < 8) return;
  const roomId = r.u16();
  const roomKey = r.u32();
  const targetName = r.str().trim();
  if (!targetName) return;
  if (r.remaining >= 1) r.u8(); // client-supplied roomKind (ignored; derived from authoritative room.kind)

  // Caller must actually be a member of a waiting room they are inviting into.
  if (session.roomId !== roomId) return;
  const room = world.getRoom(session.roomChannelId ?? session.channelId, roomId);
  if (!room || room.isPlaying || (roomKey !== 0 && roomKey !== room.roomKey)) return;
  const target = world.findOnlineByNicknameOnService(targetName, "channel");
  if (!target || target.closed || target === session || target.channelId !== room.channelId) return;
  if (target.roomId !== null) {
    const targetRoomCh = target.roomChannelId ?? target.channelId;
    if (target.roomId === room.roomId && targetRoomCh === room.channelId) return;
    if (world.getRoom(targetRoomCh, target.roomId)?.isPlaying) return;
  }
  if (world.isRoomReservedForOther(room, target)) return;
  if (!world.allowInviteBurst(p.account.id)) return;

  // Record invite so invited player can bypass room password on C->S 76.
  target.invitedRooms.add(`${room.channelId}:${room.roomId}:${room.roomKey}`);
  if (target.invitedRooms.size > 32) {
    const first = target.invitedRooms.values().next().value;
    if (first !== undefined) target.invitedRooms.delete(first);
  }

  // S->C 24 (sub_4EA384): chType==128 (sub_621479) reads u8 isChatting before roomTitle and u8 roomKind after
  // (sub_4EA384 forwards roomKind to sub_4C6177 -> C->S 71 status flag, so always derive it from room.kind).
  const w = PacketWriter.withOpcode(24, 3);
  w.u16(room.roomId);
  w.u32(room.roomKey);
  w.str(p.character.nickname);
  if (isExchangeChannel(room.channelType)) {
    const authKind = room.kind === "chatting" ? 1 : 0;
    w.u8(authKind);
    w.str(room.title);
    w.u8(authKind);
  } else {
    w.str(room.title);
  }
  target.send(w);
}

/** C->S 104: Reply to room invite -> notify inviter if rejected. */
export function handleRoomInviteReply(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || r.remaining < 7) return;
  const roomId = r.u16();
  const roomKey = r.u32();
  const response = r.u8();
  const room = world.getRoom(session.channelId, roomId);
  if (!room || (roomKey !== 0 && room.roomKey !== roomKey)) return;
  const inviteKey = `${room.channelId}:${room.roomId}:${room.roomKey}`;
  if (!session.invitedRooms.has(inviteKey)) return;
  if (response !== 0) {
    session.invitedRooms.delete(inviteKey);
    const host = room.slots[room.hostSlot]?.session;
    if (host && !host.closed && session.primary) {
      sendSystemNotice(host, `${session.primary.character.nickname} 拒絕了房間邀請`);
    }
  }
}

/** C->S 319: Request Shop transition -> S->C 261 (sub_577CA3: u8 1 = ok!). */
export function handleRequestShopRedirect(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  if (r.remaining >= 1) r.u8(); // subParam (0=shop, 1=market)
  if (session.roomId !== null) {
    const rm = world.getRoom(session.roomChannelId ?? session.channelId, session.roomId);
    if (rm?.isPlaying) {
      const fail = PacketWriter.withOpcode(261, 3);
      fail.u8(0); // CannotConnectToShopServer (reject mid-match stage redirect)
      session.send(fail);
      return;
    }
    session.prevRoomId = session.roomId;
    session.prevRoomKey = rm?.roomKey ?? 0;
  }
  // sub_577CA3: if (R_u8(a2) != 0) -> triggers C->S 37 via sub_577B7D (or dedicated shopPort)
  const w = PacketWriter.withOpcode(261, 3);
  w.u8(1); // ok! (0 = CannotConnectToShopServer)
  session.send(w);
}

/** C->S 326: Request entering UserMarket -> S->C 280 (sub_4DE88D: u8 1 = enter stage 19 CUserMarketStage). */
export function handleRequestMarketRedirect(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  if (session.roomId !== null) {
    const rm = world.getRoom(session.roomChannelId ?? session.channelId, session.roomId);
    if (rm?.isPlaying) {
      const fail = PacketWriter.withOpcode(280, 3);
      fail.u8(0); // reject mid-match stage redirect
      session.send(fail);
      return;
    }
    session.prevRoomId = session.roomId;
    session.prevRoomKey = rm?.roomKey ?? 0;
  }
  const w = PacketWriter.withOpcode(280, 3);
  w.u8(1); // 1 = ok (transitions to stage 19 CUserMarketStage)
  session.send(w);
}

/** C->S 388: Lobby requests redirect to Square server -> S->C 373 (sub_4E789C). */
export function handleRequestSquareRedirect(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary || session.roomId !== null || session.channelId <= 0) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const sq = world.config.channels.find((c) => c.isSquare);
  if (sq) {
    const selfAccountIds = new Set(session.players.map((pl) => pl.account.id));
    const levelOk = session.players.every((pl) => {
      const level = world.db.getCharacterById(pl.character.id)?.level ?? pl.character.level;
      return level >= sq.minLevel && level <= sq.maxLevel;
    });
    let otherUsers = 0;
    for (const s of world.sessions) {
      if (s === session || s.closed || s.service !== "square" || !s.isAuthenticated || s.squareSlot < 0) continue;
      for (const sp of s.players) {
        if (!selfAccountIds.has(sp.account.id)) otherUsers++;
      }
    }
    if (!levelOk || otherUsers + session.players.length > sq.maxUsers) {
      // sub_4E789C: u8 0 -> SquareErrCannotConnect without mutating authTokens or kicking from lobby.
      const deny = PacketWriter.withOpcode(373, 3);
      deny.u8(0);
      session.send(deny);
      return;
    }
  }
  const sqId = sq?.id ?? 99;
  const sqType = sq?.channelType ?? 120;
  const curCh = world.getChannel(session.channelId);
  // Sync auth token target so subsequent C->S 6 on Square socket carries channelType=120 (sub_4C42FB extra u16),
  // while preserving the player's real channel for returning to lobby or accepting Square PK / room shortcuts.
  for (const pl of session.players) {
    const tok = world.authTokens.get(pl.authKey);
    if (tok) {
      if (curCh && !curCh.isSquare) {
        tok.previousChannelId = curCh.id;
        tok.previousChannelType = curCh.channelType;
      }
      tok.targetChannelId = sqId;
      tok.targetChannelType = sqType;
    }
  }
  // Transitioning from lobby into Square ends any pending shop/market return-to-room round trip.
  session.prevRoomId = 0;
  session.prevRoomKey = 0;
  const w = PacketWriter.withOpcode(373, 3);
  w.u8(1); // v3 == 1 ok
  w.u8(sqType); // sub_6214E5() ladder/square predicate matches 120 | 121
  w.u32(sqId);
  w.u32(ipv4ToHostU32(world.config.publicIp)); // host-order IPv4 (client calls htonl!)
  w.u16(world.config.squarePort);
  session.send(w);
}

/** C->S 389: Returning from Square back to Lobby -> S->C 13 (stage 11). */
export function handleReturnFromSquare(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary || session.roomId !== null || session.channelId <= 0) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  if (session.service === "square" || session.squareSlot >= 0) {
    leaveSquare(world, session);
  }
  let restoredDest: ReturnType<WorldState["getChannel"]> = undefined;
  if (session.service === "channel") {
    // Keep an active channel socket pinned to its already-authorized channel so a prior C->S 5
    // previousChannelId cannot teleport across channels bypassing C->S 6 maxUsers/level ACLs.
    const curDef = world.getChannel(session.channelId);
    if (!curDef || curDef.isSquare) return;
    restoredDest = curDef;
    for (const pl of session.players) {
      const tok = world.authTokens.get(pl.authKey);
      if (tok) {
        const tgt = world.getChannel(tok.targetChannelId);
        if (!tgt || tgt.isSquare) {
          tok.targetChannelId = curDef.id;
          tok.targetChannelType = curDef.channelType;
        }
      }
    }
  } else {
    let prevDef: ReturnType<WorldState["getChannel"]> = undefined;
    for (const pl of session.players) {
      const tok = world.authTokens.get(pl.authKey);
      if (tok?.previousChannelId) {
        const cand = world.getChannel(tok.previousChannelId);
        if (cand && !cand.isSquare) {
          prevDef = cand;
          break;
        }
      }
    }
    const liveLevels = session.players.map(
      (pl) => world.db.getCharacterById(pl.character.id)?.level ?? pl.character.level,
    );
    const selfAccountIds = new Set(session.players.map((pl) => pl.account.id));
    const fitsLevel = (ch: NonNullable<ReturnType<WorldState["getChannel"]>>): boolean =>
      !ch.isSquare && liveLevels.every((lv) => lv >= ch.minLevel && lv <= ch.maxLevel);
    const hasCapacity = (ch: NonNullable<ReturnType<WorldState["getChannel"]>>): boolean => {
      let otherUsers = 0;
      for (const s of world.sessions) {
        if (s === session || s.closed || s.service !== "channel" || !s.isAuthenticated || s.channelId !== ch.id) {
          continue;
        }
        for (const sp of s.players) {
          if (!selfAccountIds.has(sp.account.id)) otherUsers++;
        }
      }
      return otherUsers + session.players.length <= ch.maxUsers;
    };
    const nonSquare = world.config.channels.filter((c) => !c.isSquare);
    const curDef = world.getChannel(session.channelId);
    const dest =
      (prevDef && fitsLevel(prevDef) && hasCapacity(prevDef) ? prevDef : undefined) ??
      nonSquare.find((c) => fitsLevel(c) && hasCapacity(c)) ??
      (prevDef && fitsLevel(prevDef) ? prevDef : undefined) ??
      nonSquare.find((c) => fitsLevel(c)) ??
      prevDef ??
      (curDef && !curDef.isSquare ? curDef : undefined) ??
      nonSquare[0] ??
      world.config.channels[0];
    if (dest) {
      for (const pl of session.players) {
        const tok = world.authTokens.get(pl.authKey);
        if (tok) {
          tok.targetChannelId = dest.id;
          tok.targetChannelType = dest.channelType;
        }
      }
      restoredDest = dest;
    }
  }
  if (restoredDest) {
    session.channelId = restoredDest.id;
    session.channelType = restoredDest.channelType;
  }
  const p13 = PacketWriter.withOpcode(13, 3);
  p13.u8(1);
  p13.u8(1);
  p13.u8(0);
  p13.u8(0); // CLobbyStage (11)
  session.send(p13);
  session.stage = "lobby";
  sendRoomListPage(world, session, 0);
}
