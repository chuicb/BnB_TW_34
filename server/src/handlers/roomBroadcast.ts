/**
 * Shared room-broadcast / slot-state helpers used by both the room runtime (`room.ts`)
 * and the battle-settlement path (`game.ts`).
 *
 * Extracted so `game.ts` can broadcast room updates without importing `room.ts`
 * (keeps the handlers import graph acyclic).
 */

import { PacketWriter } from "../codec/packet.ts";
import {
  isTenSlotChannel,
  makeSlotState3,
  writeRoomListEntryBattle,
} from "../codec/structs.ts";
import type { GameRoom, RoomSlot, WorldState } from "../state/world.ts";

/** Build the S->C 105 slot-state packet for one slot (shared by room internals and battle-max-players reconciliation). */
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

