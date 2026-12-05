/**
 * Phase 2: Lobby stage handlers (room list pages, waiting player list, room detail, invites,
 * trade/friend requests, and server redirect requests to Shop/Market/Square).
 *
 * Every S->C opcode & layout audited directly against CA.exe.c (TW v34):
 *   S->C  69  Waiting player list (sub_4C50F2)
 *   S->C  70  Clear lobby room list
 *   S->C  76  Direct invite / trade request forward (C->S 70)
 *   S->C  85  Room detail response (sub_4E51B3: u8 0=ok, 8 slots, u32 mapId; non-0=NotValidRoomInfo)
 *   S->C  87  Lobby room list entry add/update (RoomListEntry_Battle)
 *   S->C 261  Shop/Market redirect ok (sub_577CA3: u8 != 0 ok, 0 = CannotConnectToShopServer)
 *   S->C 373  Square redirect (sub_4E789C: u8 1, u8 chType, u32 chId, u32 ipv4_host, u16 port)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import { writeRoomListEntryBattle, writeUserSummary } from "../codec/structs.ts";
import { ipv4ToHostU32 } from "../config.ts";
import type { ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";
import { sendSystemNotice } from "./common.ts";

const ROOMS_PER_PAGE = 8;
const USERS_PER_PAGE = 11;

/** C->S 64: Request lobby room list page -> S->C 70 (clear) + N x S->C 87 (RoomListEntry_Battle). */
export function handleRoomListPage(world: WorldState, session: ClientSession, r: PacketReader): void {
  const pageIdx = r.remaining >= 2 ? r.u16() : 0;
  sendRoomListPage(world, session, pageIdx);
}

export function sendRoomListPage(world: WorldState, session: ClientSession, pageIdx = 0): void {
  const rooms = [...world.getChannelRooms(session.channelId).values()].sort((a, b) => a.roomId - b.roomId);
  const start = pageIdx * ROOMS_PER_PAGE;
  const slice = rooms.slice(start, start + ROOMS_PER_PAGE);

  // S->C 70: clear current client lobby room list page
  session.sendEmpty(70);

  // S->C 87: one RoomListEntry_Battle per room on the page
  for (const rm of slice) {
    const w = PacketWriter.withOpcode(87, 3);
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
  const pageIdx = r.remaining >= 2 ? r.u16() : 0;
  const lobbySessions = world.getLobbySessions(session.channelId);
  const entries = lobbySessions.flatMap((s) => s.players.map((p) => p.character));
  const slice = entries.slice(pageIdx * USERS_PER_PAGE, pageIdx * USERS_PER_PAGE + USERS_PER_PAGE);

  const w = PacketWriter.withOpcode(69, 3);
  w.u16(pageIdx);
  w.u8(slice.length);
  for (const ch of slice) {
    writeUserSummary(w, ch, world.db.getGuildName(ch.guild_id), session.channelType);
  }
  session.send(w);
}

/** C->S 67: Query room details -> S->C 85 (sub_4E51B3: u8 0=ok, 8 slots, u32 mapId). */
export function handleRoomDetail(world: WorldState, session: ClientSession, r: PacketReader): void {
  const roomId = r.u16();
  const roomKey = r.u32();
  const room = world.getRoom(session.channelId, roomId);
  const w = PacketWriter.withOpcode(85, 3);
  if (!room || (roomKey !== 0 && room.roomKey !== roomKey)) {
    w.u8(1); // non-0 = NotValidRoomInfo (sub_4E51B3)
    session.send(w);
    return;
  }
  w.u8(0); // 0 = ok
  const slotCount = session.channelType === 128 ? 12 : 8;
  for (let i = 0; i < slotCount; i++) {
    const sl = room.slots[i];
    if (sl && sl.state === "player") {
      const ch = world.db.getCharacterById(sl.charId);
      w.u8(1); // occupied
      w.u8(sl.selectedChar);
      w.str(ch?.nickname ?? "");
      w.u16(ch?.level ?? 1);
      w.u8(sl.teamId);
      w.u8(sl.ready ? 1 : 0);
    } else {
      w.u8(0); // empty
    }
  }
  w.u32(room.mapId);
  session.send(w);
}

/** C->S 70: Direct player invite / 1:1 trade prompt -> S->C 76 to target. */
export function handleDirectInvite(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  const targetName = r.str().trim();
  const kind = r.remaining >= 1 ? r.u8() : 0;
  const target = world.findOnlineByNickname(targetName, "channel");
  if (!target) {
    sendSystemNotice(session, `找不到線上玩家 ${targetName}`);
    return;
  }
  // S->C 76 (sub_4D185E): u8 subType (0=invite received), str fromName, u8 flag
  const w = PacketWriter.withOpcode(76, 3);
  w.u8(0);
  w.str(p.character.nickname);
  w.u8(kind);
  target.send(w);
}

/** C->S 74: Request lobby refresh / quick option toggle. */
export function handleLobbyRefresh(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated) return;
  sendRoomListPage(world, session, 0);
}

/** C->S 21: Invite player to room -> S->C 24 to target. */
export function handleRoomInvite(world: WorldState, session: ClientSession, r: PacketReader): void {
  const p = session.primary;
  if (!p) return;
  const roomId = r.u16();
  const roomKey = r.u32();
  const targetName = r.str().trim();
  const roomKind = r.remaining >= 1 ? r.u8() : 0;

  const target = world.findOnlineByNickname(targetName, "channel");
  if (!target) return;
  const room = world.getRoom(session.channelId, roomId);
  if (!room) return;

  const w = PacketWriter.withOpcode(24, 3);
  w.u16(room.roomId);
  w.u32(roomKey || room.roomKey);
  w.str(p.character.nickname);
  w.str(room.title);
  w.u8(roomKind);
  target.send(w);
}

/** C->S 104: Reply to room invite -> notify inviter if rejected. */
export function handleRoomInviteReply(world: WorldState, session: ClientSession, r: PacketReader): void {
  const roomId = r.u16();
  r.u32(); // roomKey
  const response = r.u8();
  if (response !== 0) {
    const room = world.getRoom(session.channelId, roomId);
    const host = room?.slots[room.hostSlot]?.session;
    if (host && session.primary) {
      sendSystemNotice(host, `${session.primary.character.nickname} 拒絕了房間邀請`);
    }
  }
}

/** C->S 319 / 326: Request Shop or UserMarket transition -> S->C 261 (sub_577CA3: u8 1 = ok!). */
export function handleRequestShopRedirect(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining >= 1) r.u8(); // subParam (0=shop, 1=market)
  if (session.roomId !== null) {
    const rm = world.getRoom(session.channelId, session.roomId);
    session.prevRoomId = session.roomId;
    session.prevRoomKey = rm?.roomKey ?? 0;
  }
  // sub_577CA3: if (R_u8(a2) != 0) -> triggers C->S 37 via sub_577B7D (or dedicated shopPort)
  const w = PacketWriter.withOpcode(261, 3);
  w.u8(1); // ok! (0 = CannotConnectToShopServer)
  session.send(w);
}

/** C->S 388: Lobby requests redirect to Square server -> S->C 373 (sub_4E789C). */
export function handleRequestSquareRedirect(world: WorldState, session: ClientSession): void {
  const sq = world.config.channels.find((c) => c.isSquare);
  const w = PacketWriter.withOpcode(373, 3);
  w.u8(1); // v3 == 1 ok
  w.u8(sq?.channelType ?? 140);
  w.u32(sq?.id ?? 4);
  w.u32(ipv4ToHostU32(world.config.publicIp)); // host-order IPv4 (client calls htonl!)
  w.u16(world.config.squarePort);
  session.send(w);
}

/** C->S 389: Returning from Square back to Lobby -> S->C 13 (stage 11). */
export function handleReturnFromSquare(world: WorldState, session: ClientSession): void {
  const p13 = PacketWriter.withOpcode(13, 3);
  p13.u8(1);
  p13.u8(1);
  p13.u8(0);
  p13.u8(0); // CLobbyStage (11)
  session.send(p13);
  session.stage = "lobby";
  sendRoomListPage(world, session, 0);
}
