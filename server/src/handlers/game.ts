/**
 * Phase 3: Active battle (CGameStage) packet handlers & authoritative round settlement.
 *
 * Every S->C opcode & field verified directly against CA.exe.c (TW v34):
 *   C->S 130  Loading complete -> S->C 137 (sub_51DE10: seconds + host-order UDP relay IP + 10 peer slots!)
 *   C->S 107  Place bomb       -> S->C 140 (sub_5186CA)
 *   C->S 108  Kick/throw bomb  -> S->C 142 (sub_519BF3)
 *   C->S 109  Explode bomb     -> S->C 141 (sub_518882)
 *   C->S 110  Push block       -> S->C 143 (sub_5188E5)
 *   C->S 111  Pick item        -> S->C 144 (sub_519D37)
 *   C->S 112  Destroy item     -> S->C 145 (sub_518971)
 *   C->S 113  Player event     -> S->C 147 (sub_51F086: trap/rescue/death/item + win check -> S->C 151!)
 *   C->S 114..122, 126..129, 131, 133..135 -> StageClear / Monster / Boss / Interactive tile / Slide bomb
 *   C->S 123  Speech bubble    -> S->C  25
 *   C->S 124  Throw dart       -> S->C 149 (sub_5198E5)
 *   C->S 132  Host drop items  -> S->C 172 (sub_52463F)
 *   C->S 138  CNetSyncMan evt  -> S->C 180 (sub_5FD97C)
 *   C->S 139..144              -> Paint / Bula / Slot item sync / Special interact
 *   C->S 145  Respawn request  -> S->C 155
 *   C->S 146  End round ack    -> S->C 185 (confirm) + S->C 156 (sub_51F7AE -> return to stage 12 / 18!)
 *   C->S 147  Timebomb event   -> S->C 186 (PTimebombServer, 0x0043852F)
 *   C->S 154..156, 159         -> AI battle sync (S->C 278), Script bomb (270), Voice (272), Special (279)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import {
  isTenSlotChannel,
  makeSlotState3,
  type PlayerResultEntry,
  writeGameResultStandard,
  writeSlotAccessory,
  writeTimebombServer,
  writeUserSummary,
} from "../codec/structs.ts";
import { ipv4ToHostU32 } from "../config.ts";
import type { ClientSession } from "../net/session.ts";
import type { GameRoom, WorldState } from "../state/world.ts";
import { broadcastRoomUpdate } from "./room.ts";

/** C->S 130: Client finished loading map. When all players load, broadcast S->C 137! */
export function handleMapLoaded(world: WorldState, session: ClientSession): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;

  for (const sl of room.slots) {
    if (sl.session === session) sl.loaded = true;
  }

  const allLoaded = room.slots.every((sl) => sl.state !== "player" || sl.loaded);
  if (!allLoaded) return;

  const relayIpHost = ipv4ToHostU32(world.config.publicIp);
  const relayPort = world.config.udpRelayPort;

  for (const member of world.getRoomSessions(room)) {
    const myPeerId = Math.max(0, member.slotIdx);
    // S->C 137 (sub_51DE10): exact TW v34 layout!
    const w = PacketWriter.withOpcode(137, 3);
    w.u32(room.randSeed);
    w.u32(room.roundId);
    w.u32(room.timeLimitSec); // seconds (client multiplies by 1000!)
    w.u32(Math.max(30, room.timeLimitSec - 60)); // sudden death threshold (seconds)
    w.u8(0); // isSuddenDeath
    w.u32(relayIpHost); // host byte order (client calls htonl!)
    w.u16(relayPort);
    w.u8(myPeerId);
    // 10 peer slots (maxPlayers 8 + 2): 0 = empty / force relay
    for (let slot = 0; slot < 10; slot++) {
      w.u8(0);
    }
    member.send(w);
  }
}

/** C->S 107: Place water bomb -> S->C 140 (sub_5186CA). */
export function handlePlaceBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;

  const mapSeq = r.u16();
  const ownerSlot = r.u8();
  const clientBombId = r.u32();
  const tileX = r.u8();
  const tileY = r.u8();
  const bombStyle = r.u8();
  const flagsAndPower = r.u8();
  const hasExtra = (flagsAndPower & 0x20) !== 0;
  let ex1 = 0;
  let ex2 = 0;
  let ex3 = 0;
  let ex4 = 0;
  if (hasExtra && r.remaining >= 5) {
    ex1 = r.u8();
    ex2 = r.u8();
    ex3 = r.u8();
    ex4 = r.u16();
  }

  const serverBombId = room.nextBombId++;
  room.bombs.set(serverBombId, {
    bombId: serverBombId,
    ownerSlot,
    x: tileX,
    y: tileY,
    style: bombStyle,
    flags: flagsAndPower,
    placedAt: Date.now(),
  });

  // S->C 140 (sub_5186CA) exact fields
  const w = PacketWriter.withOpcode(140, 3);
  w.u16(mapSeq || room.mapSeq);
  w.u8(ownerSlot);
  w.u32(clientBombId);
  w.u32(serverBombId);
  w.u32((Date.now() - room.matchStartedAt) >>> 0);
  w.u8(tileX);
  w.u8(tileY);
  w.u8(bombStyle);
  w.u8(flagsAndPower);
  if (hasExtra) {
    w.u8(ex1);
    w.u8(ex2);
    w.u8(ex3);
  }
  w.u16(serverBombId & 0xffff);
  w.u16(hasExtra ? ex4 : 0);
  w.u8(0); // extra mode = 0 (none)
  broadcastRoom(world, room, w);
}

/** C->S 108: Kick / throw bomb -> S->C 142 (sub_519BF3). */
export function handleKickBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;

  const packed = r.u8();
  const bombId = r.u16();
  const srcX = r.u8();
  const srcY = r.u8();
  const dstX = r.u8();
  const dstY = r.u8();

  const bomb = room.bombs.get(bombId);
  if (bomb) {
    bomb.x = dstX;
    bomb.y = dstY;
  }

  const w = PacketWriter.withOpcode(142, 3);
  w.u8(packed);
  w.u16(bombId);
  w.u8(srcX);
  w.u8(srcY);
  w.u8(dstX);
  w.u8(dstY);
  broadcastRoom(world, room, w);
}

/** C->S 109: Explode bomb -> S->C 141 (sub_518882). */
export function handleExplodeBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;

  const bombId = r.u16();
  const bomb = room.bombs.get(bombId);
  const ownerSlot = bomb?.ownerSlot ?? Math.max(0, session.slotIdx);
  room.bombs.delete(bombId);

  const w = PacketWriter.withOpcode(141, 3);
  w.u16(0); // explode kind (<= 1)
  w.u16(ownerSlot);
  w.u32(bombId);
  broadcastRoom(world, room, w);
}

/** C->S 110: Push map block -> S->C 143 (sub_5188E5). */
export function handlePushBlock(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;

  const srcX = r.u8();
  const srcY = r.u8();
  const dstX = r.u8();
  const dstY = r.u8();
  const dir = r.u8();
  const slotIdx = r.u8();

  const w = PacketWriter.withOpcode(143, 3);
  w.u8(srcX);
  w.u8(srcY);
  w.u8(dstX);
  w.u8(dstY);
  w.u8(dir);
  w.u8(slotIdx);
  broadcastRoom(world, room, w);
}

/** C->S 111: Pick up dropped map item -> S->C 144 (sub_519D37). */
export function handlePickItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;

  const slotIdx = r.u8();
  const tileX = r.u8();
  const tileY = r.u8();
  const itemId = r.u8();
  const subFlag = r.remaining >= 1 ? r.u8() : 0;

  const w = PacketWriter.withOpcode(144, 3);
  w.u8(slotIdx);
  w.u8(tileX);
  w.u8(tileY);
  w.u8(subFlag);
  w.u8(itemId);
  broadcastRoom(world, room, w);
}

/** C->S 112: Destroy dropped map item by explosion -> S->C 145 (sub_518971). */
export function handleDestroyItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;

  const slotIdx = r.u8();
  const tileX = r.u8();
  const tileY = r.u8();

  const w = PacketWriter.withOpcode(145, 3);
  w.u8(slotIdx);
  w.u8(tileX);
  w.u8(tileY);
  broadcastRoom(world, room, w);
}

/** C->S 113: Player battle state event -> S->C 147 (sub_51F086: trap/rescue/death/item + S->C 151 win check). */
export function handlePlayerBattleEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;

  const startPos = r.offset;
  const packed = r.u8();
  const subType = (packed >> 4) & 0x0f;
  const slotIdx = packed & 0x0f;
  const x = r.u16();
  const y = r.u16();
  const victim = room.slots[slotIdx];

  // Relay via S->C 147 (sub_51F086) to all room members
  const rawRest = r.raw(r.remaining);
  const relay = PacketWriter.withOpcode(147, 3);
  relay.u8(packed);
  relay.u16(x);
  relay.u16(y);
  relay.raw(rawRest);
  broadcastRoom(world, room, relay);

  // Authoritative state updates
  r.seek(startPos + 5);
  if (subType === 0x2 && victim) {
    victim.trapped = true;
  } else if (subType === 0x3 && victim) {
    victim.trapped = false;
  } else if (subType === 0x4 && victim && victim.alive) {
    const killerSlot = r.remaining >= 1 ? r.u8() : 0xff;
    victim.alive = false;
    victim.trapped = false;
    if (killerSlot !== 0xff && killerSlot !== slotIdx) {
      const killer = room.slots[killerSlot];
      if (killer) killer.kills++;
    }
    checkAndSettleMatch(world, room);
  }
}

/** C->S 123: In-game speech bubble -> S->C 25 (sub_4CB8F4: str text, u8 flag). */
export function handleGameBubble(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;
  const slotIdx = r.u8();
  const text = r.str().slice(0, 120);
  const w = PacketWriter.withOpcode(25, 3);
  w.str(text);
  w.u8(slotIdx);
  broadcastRoom(world, room, w);
}

/** C->S 124: Throw dart / projectile -> S->C 149 (sub_5198E5). */
export function handleThrowDart(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;
  const x = r.u8();
  const y = r.u8();
  const packed = r.u8();
  const w = PacketWriter.withOpcode(149, 3);
  w.u8(x);
  w.u8(y);
  w.u8(packed);
  broadcastRoom(world, room, w);
}

/**
 * C->S 132 (sub_520B4F): Host random item drop: u16 mapSeq, u16 mapCode, u8 cnt, cnt*(u8 itemId, u8 tileY, u8 tileX)
 * -> S->C 172 (sub_52463F): u16 mapSeq, u16 mapCode, u8 ownerSlot, u32 serverTickMs, u8 cnt,
 *    cnt*(u8 itemId, u8 itemObjId, u8 tileY, u8 tileX).
 */
export function handleDropItems(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.hostSlot !== session.slotIdx || r.remaining < 5) return;
  const mapSeq = r.u16();
  const mapCode = r.u16();
  const cnt = Math.min(r.u8(), Math.floor(r.remaining / 3));
  const w = PacketWriter.withOpcode(172, 3);
  w.u16(mapSeq);
  w.u16(mapCode);
  w.u8(Math.max(0, session.slotIdx));
  w.u32((Date.now() - room.matchStartedAt) >>> 0);
  w.u8(cnt);
  for (let i = 0; i < cnt; i++) {
    const itemId = r.u8();
    const tileY = r.u8();
    const tileX = r.u8();
    const objId = (room.nextBombId++ & 0xff) || 1;
    w.u8(itemId);
    w.u8(objId);
    w.u8(tileY);
    w.u8(tileX);
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 135 (sub_51260C): Slide / pushed water bomb: 6*u8 + u16 durationMs (8 B)
 * -> S->C 174 (sub_519A3A): 6*u8 (6 B exact, without trailing u16 durationMs).
 */
export function handleSlideBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || r.remaining < 6) return;
  const w = PacketWriter.withOpcode(174, 3);
  for (let i = 0; i < 6; i++) w.u8(r.u8());
  broadcastRoom(world, room, w);
}

/** C->S 138: CNetSyncMan object event relay -> S->C 180 (sub_5FD97C). */
export function handleNetSyncEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;
  const objId = r.u16();
  const eventVal = r.u32();
  const w = PacketWriter.withOpcode(180, 3);
  w.u16(objId);
  w.u32(eventVal);
  broadcastRoom(world, room, w);
}

/** C->S 145: Respawn request -> S->C 155. */
export function handleRespawn(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;
  const slotIdx = r.u8();
  const sl = room.slots[slotIdx];
  if (!sl) return;
  sl.alive = true;
  sl.trapped = false;
  const w = PacketWriter.withOpcode(155, 3);
  w.u8(slotIdx);
  broadcastRoom(world, room, w);
}

/** C->S 147: Timebomb mode event (CTimebombModeComponent) -> S->C 186 (PTimebombServer, 0x0043852F). */
export function handleTimebombEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;
  const subType = r.remaining >= 4 ? r.u32() : r.remaining >= 1 ? r.u8() : 1;
  const param = r.remaining >= 4 ? r.u32() : Math.max(0, session.slotIdx);
  const w = PacketWriter.withOpcode(186, 3);
  writeTimebombServer(w, subType, param);
  broadcastRoom(world, room, w);
}

/** C->S 154: AI Battle / block batch event relay -> S->C 278 (sub_523AB4). */
export function handleBattleSyncGeneric(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;
  const rest = r.raw(r.remaining);
  const w = PacketWriter.withOpcode(278, 3);
  w.raw(rest);
  broadcastRoom(world, room, w);
}

/** Generic authoritative raw relay for Monster/Boss/StageClear/Paint/Special battle sub-opcodes. */
export function handleBattleRawRelay(
  world: WorldState,
  session: ClientSession,
  r: PacketReader,
  scOpcode: number,
  hostOnly = false,
): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;
  if (hostOnly && room.hostSlot !== session.slotIdx) return;
  const rest = r.raw(r.remaining);
  const w = PacketWriter.withOpcode(scOpcode, 3);
  w.raw(rest);
  broadcastRoom(world, room, w);
}

/**
 * C->S 134 (CGOTileStaticLucci::sub_546DFF): u8 kind, u32 lucciA, u32 lucciB, cnt*(u8 tileY, u8 tileX)
 * -> S->C 173 (sub_51788F): u8 brickId, u8 kind, u32 lucciA, u32 lucciB, u8 tileY, u8 tileX (12 B fixed)
 *    + persist +10 Lucci reward.
 */
export function handlePickLucciBrick(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room) return;
  const kind = r.remaining >= 1 ? r.u8() : 0;
  const lucciA = r.remaining >= 4 ? r.u32() : 0;
  const lucciB = r.remaining >= 4 ? r.u32() : 0;
  const tileY = r.remaining >= 1 ? r.u8() : 0;
  const tileX = r.remaining >= 1 ? r.u8() : 0;
  const p = session.primary;
  if (p) {
    p.character.lucci = world.db.adjustLucci(p.character.id, 10);
  }
  const brickId = (room.nextBombId++ & 0xff) || 1;
  const w = PacketWriter.withOpcode(173, 3);
  w.u8(brickId);
  w.u8(kind);
  w.u32(lucciA);
  w.u32(lucciB);
  w.u8(tileY);
  w.u8(tileX);
  broadcastRoom(world, room, w);
}

/** Check team survival and emit S->C 151 (GameResultData) + persist EXP/Lucci/W-L-D. */
export function checkAndSettleMatch(world: WorldState, room: GameRoom): boolean {
  const activeSlots = room.slots.filter((s) => s.state === "player" || s.state === "ai");
  const aliveSlots = activeSlots.filter((s) => s.alive);
  const aliveTeams = new Set(aliveSlots.map((s) => s.teamId));

  if (activeSlots.length > 1 && aliveTeams.size > 1) return false;
  if (activeSlots.length === 1 && aliveSlots.length > 0) return false;

  const isDraw = aliveTeams.size === 0;
  const winTeam = isDraw ? 0xff : ([...aliveTeams][0] ?? 0);

  const entries: PlayerResultEntry[] = [];
  for (let i = 0; i < 8; i++) {
    const sl = room.slots[i]!;
    if (sl.state === "ai") {
      entries.push({
        kind: 2,
        teamId: sl.teamId,
        isWinner: !isDraw && sl.teamId === winTeam,
        rank: !isDraw && sl.teamId === winTeam ? 1 : 2,
        kills: sl.kills,
      });
    } else if (sl.state === "player") {
      const outcome: "win" | "loss" | "draw" = isDraw ? "draw" : sl.teamId === winTeam ? "win" : "loss";
      const gainedExp = (outcome === "win" ? 120 : outcome === "draw" ? 60 : 40) + sl.kills * 25;
      const gainedLucci = (outcome === "win" ? 250 : outcome === "draw" ? 120 : 80) + sl.kills * 50;
      const { character, leveledUp } = world.db.applyMatchReward(
        sl.charId,
        outcome,
        gainedExp,
        gainedLucci,
        sl.kills,
      );
      if (sl.session) {
        const p = sl.session.players[sl.playerIdx];
        if (p) p.character = character;
      }
      entries.push({
        kind: 1,
        authKey: sl.authKey,
        teamId: sl.teamId,
        isWinner: outcome === "win",
        rank: outcome === "win" ? 1 : 2,
        kills: sl.kills,
        totalExp: character.exp,
        leveledUp,
        totalLucci: character.lucci,
        gainedExp,
        bonusExp: 0,
        gainedLucci,
        bonusFlags: 0,
        guildBonus: character.guild_id > 0 ? 10 : 0,
        tailByte: 0,
      });
    } else {
      entries.push({ kind: 0 });
    }
  }

  const res = PacketWriter.withOpcode(151, 3);
  writeGameResultStandard(res, { winTeam: isDraw ? 0 : winTeam, isDraw }, entries);
  broadcastRoom(world, room, res);
  return true;
}

/** C->S 146: Player acknowledges match result -> S->C 185 (confirm) + S->C 156 (sub_51F7AE -> stage 12/18!). */
export function handleMatchEndAck(world: WorldState, session: ClientSession): void {
  if (session.roomId === null) return;
  const room = world.getRoom(session.channelId, session.roomId);
  if (!room) return;

  for (const sl of room.slots) {
    if (sl.session === session) sl.endAcked = true;
  }

  // Acknowledge via S->C 185 (sub_5167AB: empty)
  const ack = PacketWriter.withOpcode(185, 3);
  broadcastRoom(world, room, ack);

  const allAcked = room.slots.every((sl) => sl.state !== "player" || sl.endAcked);
  if (!allAcked) return;

  room.isPlaying = false;
  for (const sl of room.slots) {
    if (sl.state === "player") {
      sl.ready = false;
      sl.loaded = false;
      sl.endAcked = false;
    }
  }

  // S->C 156 (sub_51F7AE, NOT 158 which is CRabbitCatchComponent!): u8 hostSlot + [if 10-slot: 3 slots]
  const w = PacketWriter.withOpcode(156, 3);
  w.u8(room.hostSlot);
  if (isTenSlotChannel(room.channelType)) {
    for (let i = 0; i < 3; i++) {
      const sl = room.slots[i]!;
      if (sl.state !== "player") {
        w.u8(1);
        w.raw(makeSlotState3(sl.state === "ai", sl.selectedChar, sl.teamId, false));
      } else {
        const ch = world.db.getCharacterById(sl.charId)!;
        w.u8(0);
        w.u32(sl.authKey);
        writeUserSummary(w, ch, world.db.getGuildName(ch.guild_id), room.channelType);
        w.raw(makeSlotState3(true, sl.selectedChar, sl.teamId, false));
        w.u8(sl.teamId);
        // HasFlag(13) TW=True
        w.str(ch.custom_title);
        w.u32(ch.title_style);
        writeSlotAccessory(w);
      }
    }
  }

  for (const s of world.getRoomSessions(room)) {
    s.stage = "prepare";
    s.send(w);
  }
  broadcastRoomUpdate(world, room);
}

function getPlayingRoom(world: WorldState, session: ClientSession): GameRoom | null {
  if (session.roomId === null) return null;
  const room = world.getRoom(session.channelId, session.roomId);
  if (!room || !room.isPlaying) return null;
  return room;
}

function broadcastRoom(world: WorldState, room: GameRoom, w: PacketWriter): void {
  for (const s of world.getRoomSessions(room)) {
    s.send(w);
  }
}
