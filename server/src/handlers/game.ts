/**
 * Phase 3: Active battle (CGameStage) packet handlers & authoritative round settlement.
 *
 * Client-side wire layouts cross-checked against CA.exe.c (TW v34); currently known mappings:
 *   C->S 130  Loading complete -> S->C 137 (sub_51DE10: seconds + host-order UDP relay IP + 10 peer slots!)
 *   C->S 107  Place bomb       -> S->C 140 (sub_5186CA)
 *   C->S 108  Kick/throw bomb  -> S->C 142 (sub_519BF3)
 *   C->S 109  Explode bomb     -> S->C 139 (sub_51791E)
 *   C->S 110  Push block       -> S->C 143 (sub_5188E5)
 *   C->S 111  Pick item        -> S->C 144 (sub_519D37)
 *   C->S 112  Destroy item     -> S->C 145 (sub_518971)
 *   C->S 113  Player event     -> S->C 147 (sub_51F086: trap/rescue/death/item + win check -> S->C 151!)
 *   C->S 114..122, 126..129, 131, 133..135 -> StageClear / Monster / Boss / Interactive tile / Slide bomb
 *   C->S 123  Speech bubble    -> S->C  25
 *   C->S 122  Ground effect    -> S->C 149 (sub_5198E5)
 *   C->S 124  Tile kick        -> S->C 157 (sub_517974)
 *   C->S 129  Race checkpoint -> no verified downstream mapping
 *   C->S 132  Host drop items  -> S->C 172 (sub_52463F)
 *   C->S 138  CNetSyncMan evt  -> S->C 180 (sub_5FD97C -> sub_5FCBA1 destroy CSyncGameObject)
 *   C->S 139..144              -> Paint / Bula / Slot item sync / Special interact
 *   C->S 145  Respawn request  -> S->C 155
 *   C->S 146  End round ack    -> S->C 156 once all ack (NEVER echo S->C 185: sub_5167AB replies CS 146(1)!)
 *   C->S 147  Timebomb event   -> S->C 186 (PTimebombServer, 0x0043852F)
 *   C->S 154..156, 159         -> AI battle sync (S->C 278), Script bomb (270), Voice (272), Special (279)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import {
  buildSlotAccessoryFromInventory,
  isTenSlotChannel,
  makeSlotState3,
  type PlayerResultEntry,
  writeGameResultForMode,
  writeSlotAccessory,
  writeTimebombServer,
  writeUserSummary,
} from "../codec/structs.ts";
import { ipv4ToHostU32 } from "../config.ts";
import type { ClientSession } from "../net/session.ts";
import { pushShopLucci } from "./common.ts";
import { syncSiblingInventory } from "./login.ts";
import { syncOnlineCharacterInventory } from "./shop.ts";
import type { GameRoom, WorldState } from "../state/world.ts";
import { broadcastRoomUpdate, syncBattleRoomMaxPlayers } from "./room.ts";

/** Populated item count in official TW v34 `Fx:Attr/ItemAttr` (`CItemResourceMan` allocates 256 slots; `116..255` uninitialized). */
export const TW_V34_ITEM_ATTR_COUNT = 116;

/** Active dropped-item object slot count in `CA.exe` `CItemBoxMan::sub_60879C` (`CA.exe.c:460116`: `a2 <= 0xF9`, i.e. `0..249`). */
export const TW_V34_ITEM_BOX_COUNT = 250;

/** Instantiated bomber slot count in `CA.exe` `CGameStage` / `CPracticeStage` (`CMapPublicValue::sub_52559A`, `CA.exe.c:258826`: `sub_50CF08() === 8`). */
export const TW_V34_BATTLE_BOMBER_SLOTS = 8;

/**
 * Returns true when `itemId` has `CItemAttr[itemId].attrs[2]` (`+192`) equal to `97` (`Treasure*`: `50..54`)
 * or `99` (`Lucci*`: `37..47`) in official TW v34 `Fx:Attr/ItemAttr` (`116` drops).
 * Both `S->C 144` (`sub_519D37`, `CA.exe.c:249807`) and `S->C 341` (`sub_5E98A9`, `CA.exe.c:431331`)
 * unconditionally read 6 trailing bytes `(u8 coinMult, u8 bonusFlag, u32 bonusVal)` for these 16 items.
 */
export function isTwV34CoinRewardItem(itemId: number): boolean {
  return (itemId >= 37 && itemId <= 47) || (itemId >= 50 && itemId <= 54);
}

/** Exact NPC / mount slot count in `CA.exe` `CGameStage` (`CA.exe.c:292053`: `20224 / 2528 = 8`, right before `CPlayMap*` at `+20260`). */
const TW_V34_NPC_MOUNT_SLOTS = 8;

/** Original Mode 2 territory stack bitmap `v22[196]` (`0xC3 = 195 = 13 × 15`) in `CA.exe` `sub_531842` (`CA.exe.c:270846..270888`). */
const TW_V34_BULA_STACK_WIDTH = 15;
const TW_V34_BULA_STACK_HEIGHT = 13;

/** Broadcast S->C 137 when all remaining human players in `room` have finished loading. */
export function maybeEmitMatchStart(world: WorldState, room: GameRoom): boolean {
  if (!room.isPlaying || room.matchStarted || room.matchSettled) return false;
  const hasHuman = room.slots.some((sl) => sl.state === "player");
  if (!hasHuman) return false;
  const allLoaded = room.slots.every((sl) => sl.state !== "player" || sl.loaded);
  if (!allLoaded) return false;
  // Resolve recipients BEFORE mutating room state: if session enumeration fails, the match must
  // stay in "waiting for load" (retriable) instead of being flipped to matchStarted without S->C 137.
  const members = world.getRoomSessions(room);

  room.matchStarted = true;
  room.matchStartedAt = Date.now();
  world.metrics.matchesStarted++;
  if (room.matchLoadTimer) {
    clearTimeout(room.matchLoadTimer);
    room.matchLoadTimer = undefined;
  }

  const relayIpHost = ipv4ToHostU32(world.config.publicIp);
  const relayPort = world.config.udpRelayPort;

  for (const member of members) {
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
    // 10 peer slots (maxPlayers 8 + 2, sub_51DE10 L253059..253094):
    //   Occupied human player slots MUST send hasPeer=1 + 3*(u32 0, u16 0); sending 0
    //   causes sub_62D253 to clear the player's slot/authKey on frame 0 and skip UDP relay setup.
    //   Zeroed direct (ip, port) pairs cause sub_676434 to skip direct punch-through and route
    //   via the UDP relay registered by sub_6756C6(relayIp, relayPort, myAuthKey, peerAuthKey).
    for (let slot = 0; slot < 10; slot++) {
      const sl = room.slots[slot];
      if (sl && sl.state === "player") {
        w.u8(1);
        for (let ep = 0; ep < 3; ep++) {
          w.u32(0);
          w.u16(0);
        }
      } else {
        w.u8(0);
      }
    }
    member.send(w);
  }

  // Schedule authoritative round timeout auto-draw so stalled matches always settle
  // without clobbering actual per-slot `alive` flags (preserves `survivalB` death indicator).
  if (room.matchTimeoutTimer) clearTimeout(room.matchTimeoutTimer);
  const roundId = room.roundId;
  const roomKeyForLog = room.roomKey;
  room.matchTimeoutTimer = setTimeout(() => {
    room.matchTimeoutTimer = undefined;
    if (!room.isPlaying || room.matchSettled || room.roundId !== roundId) return;
    try {
      checkAndSettleMatch(world, room, { forceSingleSurvivor: true, reason: "timeout" });
    } catch (err) {
      // Timer callbacks reach DB-backed settlement; a failure here must not kill the process.
      world.logger.warn("match_timeout_settle_failed", {
        roomId: room.roomId,
        roomKey: roomKeyForLog,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, Math.max(5, room.timeLimitSec) * 1000 + 2000);
  room.matchTimeoutTimer.unref?.();
  return true;
}

/** C->S 130: Client finished loading map. When all players load, broadcast S->C 137! */
export function handleMapLoaded(world: WorldState, session: ClientSession): void {
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const room = getPlayingRoom(world, session);
  if (!room || room.matchStarted || room.matchSettled) return;

  for (const sl of room.slots) {
    if (sl.session === session) sl.loaded = true;
  }

  maybeEmitMatchStart(world, room);
}

const MAX_ACTIVE_ROOM_BOMBS = 512;
/** Per-slot active bomb quota before evicting that same slot's oldest bomb (blocks cross-player bomb eviction). */
const MAX_ACTIVE_SLOT_BOMBS = 64;

/** Allocate next room bomb/object ID strictly in `1..0xFFFE` (CA.exe sub_50DFBD treats 0xFFFF as unassigned). */
function allocRoomObjId(room: GameRoom): number {
  const id = room.nextBombId >= 1 && room.nextBombId <= 0xfffe ? room.nextBombId : 1;
  room.nextBombId = id >= 0xfffe ? 1 : id + 1;
  return id;
}

/**
 * Allocate next room `CItemBoxMan` byte ID strictly in `1..249` (`<= 0xF9`).
 * Prevents unguarded `sub_608B39` (`CA.exe.c:460348`) OOB heap writes past `+64,204` into `Src[100]` (`+64,212`) on `250..255`.
 * Actively tracks IDs in use to avoid reusing an ID of an item that is still on the ground.
 */
function allocItemBoxObjId(room: GameRoom): number {
  const cap = TW_V34_ITEM_BOX_COUNT - 1; // 249
  if (room.activeItemBoxIds.size >= cap) {
    // Failsafe: if the map is completely flooded with items, we must clear old trackers.
    // In original this would just modulo wrap and overwrite old items in client memory.
    // We evict the oldest (first in Set order) to prevent memory leak/stalls.
    const oldest = room.activeItemBoxIds.values().next().value;
    if (oldest !== undefined) room.activeItemBoxIds.delete(oldest);
  }

  // Probe starting from nextBombId % 249 + 1. Advance a local counter instead of consuming
  // `allocRoomObjId` per probe: up to 248 slots may be in use, so burning the shared bomb
  // counter up to 249 times per allocation would starve unrelated object-id consumers.
  let id = ((allocRoomObjId(room) - 1) % cap) + 1;
  while (room.activeItemBoxIds.has(id)) {
    id = (id % cap) + 1;
  }
  room.activeItemBoxIds.add(id);
  return id;
}

/** Clamped non-negative elapsed match time in ms (protects u32 wire ticks from backward NTP clock skew & >49.7d wrap). */
function elapsedMatchMs(room: GameRoom): number {
  const diff = Date.now() - room.matchStartedAt;
  if (!Number.isFinite(diff) || diff <= 0) return 0;
  return Math.min(0xffff_ffff, Math.trunc(diff));
}

/** Returns the active map's authoritative tile grid & synced per-round mutable box mask, if loaded. */
function getRoomLiveTileGrid(
  world: WorldState,
  room: GameRoom,
): { grid: import("../crypto/packArchive.ts").MapDestructibleGrid; liveBoxMask: Uint8Array } | null {
  const mapDef = world.mapDefMap.get(room.mapId);
  const grid = mapDef ? world.mapDestructibleGrids.get(mapDef.fileName.toLowerCase()) : undefined;
  if (!grid) return null;
  if (room.liveBoxGridRef !== grid || !room.liveBoxMask || room.liveBoxMask.length !== grid.destructibleMask.length) {
    room.liveBoxGridRef = grid;
    room.liveBoxMask = new Uint8Array(grid.destructibleMask);
    if (room.brokenBricks.size === 0) room.brokenBrickCount = 0;
  }
  return { grid, liveBoxMask: room.liveBoxMask };
}

/**
 * C->S 107 (sub_5119F5 -> L242193): Place water bomb -> S->C 140 (sub_5186CA -> sub_4482AB).
 * Wire tile order on BOTH C->S 107 and S->C 140 is (u8 tileY, u8 tileX) — row first (`*(bomb+39)`),
 * col second (`*(bomb+42)`), mapped to pixel `(40 * tileX, 40 * tileY + 39)` at CA.exe.c:71707;
 * throw-tail (`flagsAndPower & 0x20`) is `(u8 dstY, u8 dstX, u8 dir, u16 extra)` (sub_446FE0 L70732).
 */
export function handlePlaceBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 11) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;

  const mapSeq = r.u16();
  const ownerSlot = r.u8();
  if (ownerSlot >= TW_V34_BATTLE_BOMBER_SLOTS) { world.metrics.mapTileRejected++; return; }
  if (!canControlSlot(room, session, ownerSlot)) return;
  const owner = room.slots[ownerSlot];
  if (!owner || !owner.alive) return;
  const clientBombId = r.u32();
  const tileY = r.u8();
  const tileX = r.u8();
  const bombStyle = r.u8();
  const flagsAndPower = r.u8();
  const hasExtra = (flagsAndPower & 0x20) !== 0;
  // sub_5121C7 always writes the complete five-byte throw tail when this
  // flag is set. Reject truncated frames instead of inventing a destination.
  if (hasExtra && r.remaining < 5) return;
  let ex1 = 0; // dstY when thrown
  let ex2 = 0; // dstX when thrown
  let ex3 = 0; // dir
  let ex4 = 0;
  if (hasExtra) {
    ex1 = r.u8();
    ex2 = r.u8();
    ex3 = r.u8();
    ex4 = r.u16();
    // sub_5186CA -> sub_50E0DF -> sub_446FE0 stores this direction;
    // sub_447392 indexes the four-direction vector tables without a check.
    if (ex3 > 3) {
      world.metrics.mapTileRejected++;
      return;
    }
  }
  const liveTile = getRoomLiveTileGrid(world, room);
  if (liveTile) {
    const { grid } = liveTile;
    if (
      tileX >= grid.width ||
      tileY >= grid.height ||
      grid.staticMask[tileY * grid.width + tileX] !== 0 ||
      (hasExtra && (ex2 >= grid.width || ex1 >= grid.height))
    ) {
      world.metrics.mapTileRejected++;
      return;
    }
  }

  // Wrap within 1..0xFFFE: sub_50DFBD uses -1 (0xFFFF) as "unassigned serverBombId".
  // A long-running round can still have active bombs at the wrapped ID. Never overwrite their
  // tracking entry: the server would then accept an explosion for the wrong owner's bomb.
  // room.bombs is capped at 512, so at most 513 candidates are needed to find a free ID.
  let serverBombId = allocRoomObjId(room);
  for (let i = 0; room.bombs.has(serverBombId) && i <= MAX_ACTIVE_ROOM_BOMBS; i++) {
    serverBombId = allocRoomObjId(room);
  }
  if (room.bombs.has(serverBombId)) return;
  // Enforce per-slot bomb quota first so one spamming slot cannot evict other players' active bombs.
  let slotBombCount = 0;
  let oldestSlotBombId: number | undefined;
  for (const [id, bomb] of room.bombs) {
    if (bomb.ownerSlot === ownerSlot) {
      slotBombCount++;
      if (oldestSlotBombId === undefined) oldestSlotBombId = id;
    }
  }
  if (slotBombCount >= MAX_ACTIVE_SLOT_BOMBS && oldestSlotBombId !== undefined) {
    room.bombs.delete(oldestSlotBombId);
  }
  // Cap total active tracked bombs per room to prevent unbounded memory growth in long matches.
  while (room.bombs.size >= MAX_ACTIVE_ROOM_BOMBS) {
    const oldest = room.bombs.keys().next().value;
    if (oldest === undefined) break;
    room.bombs.delete(oldest);
  }
  room.bombs.set(serverBombId, {
    bombId: serverBombId,
    ownerSlot,
    x: tileX,
    y: tileY,
    style: bombStyle,
    flags: flagsAndPower,
    placedAt: Date.now(),
  });

  // S->C 140 (sub_5186CA) exact fields: wire order (tileY, tileX)
  const w = PacketWriter.withOpcode(140, 3);
  w.u16(mapSeq || room.mapSeq);
  w.u8(ownerSlot);
  w.u32(clientBombId);
  w.u32(serverBombId);
  w.u32(elapsedMatchMs(room));
  w.u8(tileY);
  w.u8(tileX);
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
/**
 * C->S 108 (sub_511CDE -> L242384): Kick bomb -> S->C 142.
 * Wire order per CA.exe.c:86982 / 71264 is `(u8 packed, u16 bombId, u8 srcY, u8 srcX, u8 dstY, u8 dstX[, u16 ms])`.
 */
export function handleKickBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 7) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) return;

  const packed = r.u8();
  // sub_512568 packs (motionKind << 4) | actingBomber. sub_519BF3
  // resolves the low nibble as a bomber and motion kinds 0..3 / 4..7
  // as kick / throw directions. A host may drive AI, not other humans.
  if ((packed >> 4) > 7 || !canActAsLiveBomber(room, session, packed & 0x0f)) return;
  const bombId = r.u16();
  const srcY = r.u8();
  const srcX = r.u8();
  const dstY = r.u8();
  const dstX = r.u8();

  const liveTile = getRoomLiveTileGrid(world, room);
  if (liveTile) {
    const { grid } = liveTile;
    if (
      srcX >= grid.width ||
      srcY >= grid.height ||
      dstX >= grid.width ||
      dstY >= grid.height ||
      grid.staticMask[dstY * grid.width + dstX] !== 0
    ) {
      world.metrics.mapTileRejected++;
      return;
    }
  }

  const bomb = room.bombs.get(bombId);
  if (bomb) {
    bomb.x = dstX;
    bomb.y = dstY;
  }

  const w = PacketWriter.withOpcode(142, 3);
  w.u8(packed);
  w.u16(bombId);
  w.u8(srcY);
  w.u8(srcX);
  w.u8(dstY);
  w.u8(dstX);
  broadcastRoom(world, room, w);
}

/**
 * C->S 109 (sub_44BDB6 L75386): Explode bomb `(u16 serverBombId[, u8 tileY, u8 tileX, u16 delayMs])`
 *   (`v3+156 = *(bomb+39) = tileY`, `v3+168 = *(bomb+42) = tileX`).
 * -> S->C 139 (sub_51791E -> sub_50DFBD -> sub_52D9BE):
 *    u8 cnt, cnt * (u16 serverBombId [*(bomb+144)], u8 action [0=explode + u32 a4, 1=land kicked bomb]).
 * Note: S->C 141 (sub_518882 -> sub_4394AA) cancels an unconfirmed bomb by clientBombId (*(bomb+316)), NOT explosion!
 */
export function handleExplodeBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 2) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;

  const bombId = r.u16();
  const bomb = room.bombs.get(bombId);
  if (bomb) {
    if (!isRoomHost(room, session) && !canControlSlot(room, session, bomb.ownerSlot)) {
      return;
    }
  } else if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) {
    // Reject dead non-host guests forging S->C 139 explosions for unknown / already-detonated bomb IDs.
    return;
  }
  if (r.remaining >= 2) {
    const tileY = r.u8();
    const tileX = r.u8();
    // For untracked bomb IDs, enforce authoritative map bounds when strictMapTileValidation is active
    // (never block legitimately tracked bombs in `room.bombs` from completing detonation).
    if (!bomb) {
      const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
      if (liveGrid && (tileX >= liveGrid.width || tileY >= liveGrid.height)) {
        world.metrics.mapTileRejected++;
        return;
      }
    }
  }
  const param = r.remaining >= 2 ? r.u16() : 0;
  room.bombs.delete(bombId);

  const w = PacketWriter.withOpcode(139, 3);
  w.u8(1); // cnt = 1
  w.u16(bombId & 0xffff);
  w.u8(0); // action = 0 (explode via sub_52D9BE)
  w.u32(param); // a4 (truncated to i16; only read when action === 0)
  broadcastRoom(world, room, w);
}

/** True when `session` owns the room's host slot (works for both 1P and 2P delegated host). */
function isRoomHost(room: GameRoom, session: ClientSession): boolean {
  const host = room.slots[room.hostSlot];
  return host?.state === "player" && host.session === session;
}

/** Returns true when `session` owns `slotIdx` (including 2P split-screen) or hosts an AI slot. */
function canControlSlot(room: GameRoom, session: ClientSession, slotIdx: number): boolean {
  const sl = room.slots[slotIdx];
  if (!sl) return false;
  return sl.session === session || (sl.state === "ai" && isRoomHost(room, session));
}

/** Local actor identity for kick/slide sends; hosts may drive AI, never another human. */
function canActAsLiveBomber(room: GameRoom, session: ClientSession, slotIdx: number): boolean {
  if (slotIdx < 0 || slotIdx >= TW_V34_BATTLE_BOMBER_SLOTS) return false;
  const actor = room.slots[slotIdx];
  return !!actor && (actor.state === "player" || actor.state === "ai") && actor.alive &&
    canControlSlot(room, session, slotIdx);
}

/** Returns true when `session` owns at least one currently alive player slot in `room`. */
function hasAliveSessionSlot(room: GameRoom, session: ClientSession): boolean {
  return room.slots.some((sl) => sl.state === "player" && sl.session === session && sl.alive);
}

/**
 * C->S 110 (sub_511C0C -> sub_5124DA L242356): Push movable map box -> S->C 143 (sub_5188E5 -> sub_52D801).
 * Exact CA.exe.c:248635 wire layout: `(u8 boxId, u8 srcY, u8 srcX, u8 dstY, u8 dstX, u8 slotIdx)`.
 */
export function handlePushBlock(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 6) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;

  const boxId = r.u8();
  const srcY = r.u8();
  const srcX = r.u8();
  const dstY = r.u8();
  const dstX = r.u8();
  const slotIdx = r.u8();
  if (!canControlSlot(room, session, slotIdx) || !room.slots[slotIdx]?.alive) return;

  const liveTile = getRoomLiveTileGrid(world, room);
  if (liveTile) {
    const { grid, liveBoxMask } = liveTile;
    if (
      grid.movableBoxCount === 0 ||
      srcX >= grid.width ||
      srcY >= grid.height ||
      dstX >= grid.width ||
      dstY >= grid.height ||
      Math.abs(dstX - srcX) + Math.abs(dstY - srcY) !== 1
    ) {
      world.metrics.mapTileRejected++;
      return;
    }
    const srcCell = srcY * grid.width + srcX;
    const dstCell = dstY * grid.width + dstX;
    // Source must hold a live movable box (CGOTileMovableBox); destination cannot be static or another live movable box.
    // (Fixed boxes at dstCell may have been bombed earlier without emitting C->S 134, so they are allowed.)
    if (liveBoxMask[srcCell] !== 2 || grid.staticMask[dstCell] !== 0 || liveBoxMask[dstCell] === 2) {
      world.metrics.mapTileRejected++;
      return;
    }
    liveBoxMask[srcCell] = 0;
    liveBoxMask[dstCell] = 2;
    // Allow a freshly pushed movable box on a previously cleared coordinate to credit once (total still capped by brokenBrickCount).
    room.brokenBricks.delete(((dstY & 0xff) << 8) | (dstX & 0xff));
  }

  const w = PacketWriter.withOpcode(143, 3);
  w.u8(boxId);
  w.u8(srcY);
  w.u8(srcX);
  w.u8(dstY);
  w.u8(dstX);
  w.u8(slotIdx);
  broadcastRoom(world, room, w);
}

/**
 * C->S 111 (sub_511A79 -> L242258): Pick up dropped map item -> S->C 144 (sub_519D37).
 * Wire order on BOTH C->S 111 and S->C 144 is (slotIdx, tileY, tileX, objIdx, itemId).
 * Note: sub_519D37 reads an additional (u8 coinMult, u8 bonusFlag, u32 bonusVal) ONLY when
 * the client's item table type (*(244*itemId + dword_8D1AC4 + 192)) is 97 or 99 (Lucci coin).
 */
export function handlePickItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 5) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;

  const slotIdx = r.u8();
  // sub_519D37 (CA.exe.c:249813..249814) dereferences sub_50D35D(slotIdx) without a NULL check (sub_50CF08() === 8 even on 10-slot channels).
  if (slotIdx >= TW_V34_BATTLE_BOMBER_SLOTS || !canControlSlot(room, session, slotIdx) || !room.slots[slotIdx]?.alive) {
    return;
  }
  const tileY = r.u8();
  const tileX = r.u8();
  const objIdx = r.u8();
  const itemId = r.u8();
  const liveTile = getRoomLiveTileGrid(world, room);
  // CItemAttr[116] and CItemBoxMan[250] are fixed TW v34 arrays. Guard both IDs
  // even with strict tile validation OFF: sub_50E274 may reach unchecked sub_60B0CE
  // when a client-side map object matches the relayed objIdx.
  if (
    itemId >= TW_V34_ITEM_ATTR_COUNT ||
    objIdx >= TW_V34_ITEM_BOX_COUNT ||
    (liveTile && (tileX >= liveTile.grid.width || tileY >= liveTile.grid.height))
  ) {
    world.metrics.mapTileRejected++;
    return;
  }

  // Real CA.exe C->S 111 (L242258) writes trailing (u32 p1, u32 p2, u32 p3, str tag);
  // S->C 144 (sub_519D37 L249804) unconditionally reads trailing (u8 coinMult, u8 bonusFlag, u32 bonusVal)
  // when CItemAttr[itemId].attrs[2] (offset +192) is 97 (TW v34 indices 50..54) or 99 (indices 37..47).
  // A non-zero (p1, p2, p3) triple is adopted as the coin reward tail; an all-zero triple is treated as
  // "no reward override" so official TW v34 coin items synthesize the default (coinMult=1, bonusFlag=0,
  // bonusVal=0) — real clients never underflow CReceivedPacketBase or trigger spurious CGOXTimes popups
  // (sub_44DC47 L76992). The wire tail is exactly 12 bytes + optional tag str; there is no shorter form.
  let extraReward: { slot: number; param: number; val: number } | null = null;
  if (r.remaining >= 12) {
    const p1 = r.u32();
    const p2 = r.u32();
    const p3 = r.u32();
    if (r.remaining >= 2) {
      try {
        r.str();
      } catch {
        // Ignore truncated optional item tag
      }
    }
    if (p1 !== 0 || p2 !== 0 || p3 !== 0) {
      extraReward = { slot: p1 & 0xff, param: p2 & 0xff, val: p3 >>> 0 };
    }
  }
  if (!extraReward && isTwV34CoinRewardItem(itemId)) {
    extraReward = { slot: 1, param: 0, val: 0 };
  }

  const w = PacketWriter.withOpcode(144, 3);
  w.u8(slotIdx);
  w.u8(tileY);
  w.u8(tileX);
  w.u8(objIdx);
  w.u8(itemId);
  if (extraReward) {
    w.u8(extraReward.slot);
    w.u8(extraReward.param);
    w.u32(extraReward.val);
  }
  room.activeItemBoxIds.delete(objIdx);
  broadcastRoom(world, room, w);
}

/** C->S 112: Destroy dropped map item by explosion -> S->C 145 (sub_518971). */
/**
 * C->S 112 (L242298): Destroy map item -> S->C 145 (sub_518971 L248658).
 * Wire order on BOTH C->S 112 and S->C 145 is `(u8 slotIdx, u8 tileY, u8 tileX)`.
 */
export function handleDestroyItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;

  const slotIdx = r.u8();
  const tileY = r.u8();
  const tileX = r.u8();
  const sl = room.slots[slotIdx];
  if (!sl || (sl.state !== "player" && sl.state !== "ai")) return;
  if (!canControlSlot(room, session, slotIdx) && !isRoomHost(room, session)) return;
  const liveTile = getRoomLiveTileGrid(world, room);
  if (liveTile && (tileX >= liveTile.grid.width || tileY >= liveTile.grid.height)) {
    world.metrics.mapTileRejected++;
    return;
  }

  const w = PacketWriter.withOpcode(145, 3);
  w.u8(slotIdx);
  w.u8(tileY);
  w.u8(tileX);
  broadcastRoom(world, room, w);
}

/** Resolve owning accountId for a room slot (2P-accurate, matching slot charId before fallback). */
function resolveSlotAccountId(slot: GameRoom["slots"][number], fallbackSession: ClientSession): number | undefined {
  const cachedPl = slot.session?.players[slot.playerIdx];
  if (cachedPl && cachedPl.character.id === slot.charId) return cachedPl.account.id;
  return (
    slot.session?.players.find((pl) => pl.character.id === slot.charId)?.account.id ??
    fallbackSession.primary?.account.id
  );
}

/**
 * Atomically consume `count` units of an active battle consumable (`itemId`) across unexpired
 * inventory stack(s). Cataloged non-consumables (`category !== 1` or special `role` items such as
 * hats/flags/rename/guild/gacha tickets) and timed uncataloged cosmetics are strictly rejected.
 * Returns `-1` when throttled by `allowWriteBurst` (before opening a SQLite transaction), `0` when
 * invalid or insufficient stock (without mutating inventory when `requireFull` is true), or `> 0`
 * consumed units.
 */
function consumeBattleConsumable(
  world: WorldState,
  charId: number,
  itemId: number,
  count: number,
  requireFull: boolean,
  accountId?: number,
  excludeSession?: ClientSession,
  now = Date.now(),
): number {
  if (!Number.isInteger(itemId) || itemId <= 0 || !Number.isInteger(count) || count <= 0) return 0;
  const def = world.shopItemMap.get(itemId);
  if (def && (def.category !== 1 || def.role !== undefined)) return 0;
  if (accountId !== undefined && !world.allowWriteBurst(accountId)) return -1;
  const consumed = world.db.db.transaction((): number => {
    const rows = world.db.db
      .query(
        def
          ? `SELECT uid, quantity FROM inventory
             WHERE char_id = ? AND item_id = ? AND quantity > 0 AND (expire_ms = 0 OR expire_ms > ?)
             ORDER BY uid ASC LIMIT 2048`
          : `SELECT uid, quantity FROM inventory
             WHERE char_id = ? AND item_id = ? AND quantity > 0 AND expire_ms = 0
             ORDER BY uid ASC LIMIT 2048`,
      )
      .all(...(def ? [charId, itemId, now] : [charId, itemId])) as Array<{ uid: number; quantity: number }>;
    if (rows.length === 0) return 0;
    if (requireFull) {
      let avail = 0;
      for (const row of rows) {
        avail += row.quantity;
        if (avail >= count) break;
      }
      if (avail < count) return 0;
    }
    let remaining = count;
    let totalTaken = 0;
    for (const row of rows) {
      if (remaining <= 0) break;
      const taken = world.db.consumeInventoryQuantity(charId, row.uid, remaining);
      totalTaken += taken;
      remaining -= taken;
    }
    return totalTaken;
  })();
  if (consumed > 0) {
    syncSiblingInventory(world, charId, excludeSession);
  }
  return consumed;
}

/**
 * C->S 113 -> S->C 147 (sub_51F086) active battle state events
 * + authoritative trap/rescue/death tracking & S->C 151 settlement check.
 *
 * Wire format after `(u8 packed = (subType << 4) | slot, u16 x, u16 y)`:
 *   0  (active item) : C->S `u8 freeCnt, u8 slotIdx, u8 shopCnt [, if shopCnt>0: u32 itemId]` (CA.exe.c:77267)
 *                      S->C `u8 freeCnt, u8 slotIdx, u8 shopCnt` (CA.exe.c:253955)
 *   1,2,6,7,9,10,12  : (empty)
 *   3  (rescue)      : `u8 rescuerSlot`
 *   4  (death)       : `u8 killerSlot, u8 dropCnt, dropCnt*(u8 x, u8 y, u8 itemId)`
 *                      `[, if AI battle (gameMode===16) or remaining>=1: u8 aiCnt, aiCnt*(u8, u16, u16)]`
 *   5                : `u8 cnt, cnt*(u8 id, u16 x, u16 y)`
 *   8                : `3*u8`
 *   11 (couple needle, CGOCoupleNeedleEffect):
 *                      C->S `u8 partnerSlot, u32 itemId` (CA.exe.c:81402)
 *                      S->C `u8 partnerSlot, u32 itemId` (local sender reads u32 at LABEL_65, CA.exe.c:254132/254165)
 *   13               : `2*u8`
 *   14 (rescue coin, CGORescueCoinEffect):
 *                      C->S `u8 freeCnt, u8 slotIdx, u8 shopCnt [, if shopCnt>0: u32 itemId, u8 voiceIdx [, if !=0xff: str voice]]` (CA.exe.c:81516)
 *                      (also accepts legacy 1/5-byte `u8 flag [, if flag!==0: u32 itemId]`)
 *                      S->C `u8 flag [, if flag!==0: u32 itemId]` (CA.exe.c:254162)
 */
export function handlePlayerBattleEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 5) return;

  const packed = r.u8();
  const subType = (packed >> 4) & 0x0f;
  const slotIdx = packed & 0x0f;
  const x = r.u16();
  const y = r.u16();
  const victim = room.slots[slotIdx];
  if (!victim || (victim.state !== "player" && victim.state !== "ai")) return;
  const isHost = room.slots[room.hostSlot]?.session === session;
  const isVictim = victim.session === session;

  // Never drop authoritative alive->dead settlement transitions (`subType === 4`), which are strictly
  // one-shot per alive slot per round; prevents bomb-spamming players from becoming temporarily unkillable.
  const isAuthoritativeDeath = subType === 4 && victim.alive && (isHost || isVictim);
  if (!isAuthoritativeDeath && session.primary && !world.allowBattleAction(session.primary.account.id)) return;

  const relay = PacketWriter.withOpcode(147, 3);
  relay.u8(packed);
  relay.u16(x);
  relay.u16(y);

  let killerSlot = 0xff;
  let coupleRescuedSlot = 0xff;
  switch (subType) {
    case 0: {
      // CA.exe.c:77267: local slot owner activates and pays from their own inventory (block host draining guest items & dead ghosts).
      if (!canControlSlot(room, session, slotIdx) || !victim.alive) return;
      const freeCnt = r.remaining >= 1 ? r.u8() : 0;
      const itemSlot = r.remaining >= 1 ? r.u8() : 0;
      const shopCnt = r.remaining >= 1 ? r.u8() : 0;
      // CA.exe.c:77276: when shopCnt > 0, client appends real u32 catalog itemId (*(v28 + 8)).
      const shopItemId = shopCnt > 0 && r.remaining >= 4 ? r.u32() : 0;
      if (victim.state === "player" && shopCnt > 0) {
        // Block omitting trailing u32 itemId when freeCnt === 0 to bypass inventory deduction.
        if (shopItemId === 0) {
          if (freeCnt === 0) return;
        } else {
          const ownerAccId = resolveSlotAccountId(victim, session);
          const taken = consumeBattleConsumable(
            world,
            victim.charId,
            shopItemId,
            shopCnt,
            freeCnt === 0,
            ownerAccId,
            session,
          );
          if (taken < 0 || (freeCnt === 0 && taken < shopCnt)) return;
        }
      }
      relay.u8(freeCnt);
      relay.u8(itemSlot);
      relay.u8(shopCnt);
      break;
    }
    case 8: {
      // CA.exe.c:254087 -> sub_44AA3C (L74328..74334): wire order is (u8 tileY, u8 tileX, u8 packed [(kind<<4)|(dir&0xF)])
      if (!isHost && (!isVictim || !victim.alive)) return;
      const tileY = r.remaining >= 1 ? r.u8() : 0;
      const tileX = r.remaining >= 1 ? r.u8() : 0;
      const skillPacked = r.remaining >= 1 ? r.u8() : 0;
      const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
      if (liveGrid && (tileX >= liveGrid.width || tileY >= liveGrid.height)) {
        world.metrics.mapTileRejected++;
        return;
      }
      relay.u8(tileY);
      relay.u8(tileX);
      relay.u8(skillPacked);
      break;
    }
    case 3: {
      const rescuerSlot = r.remaining >= 1 ? r.u8() : 0xff;
      const rescuer = rescuerSlot < room.slots.length ? room.slots[rescuerSlot] : undefined;
      const isRescuer = Boolean(rescuer && rescuer.session === session && rescuer.alive);
      if (!isHost && (!victim.alive || (!isVictim && !isRescuer))) return;
      relay.u8(rescuerSlot);
      break;
    }
    case 4: {
      killerSlot = r.remaining >= 1 ? r.u8() : 0xff;
      // Only the room P2P host or the victim themselves may report a death (blocks instakill spoofing & duplicate death spam).
      if ((!isHost && !isVictim) || !victim.alive) return;
      // CA.exe.c:254020..254055 (sub_51F086): filter invalid/static death drops under strictMapTileValidation
      // WITHOUT dropping the death transition itself (so a client cannot spoof an OOB drop to avoid dying).
      const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
      const dropCnt = r.remaining >= 1 ? Math.min(r.u8(), Math.floor(r.remaining / 3)) : 0;
      const keptDrops: Array<[number, number, number]> = [];
      for (let i = 0; i < dropCnt; i++) {
        const dy = r.u8();
        const dx = r.u8();
        const itemBoxIdx = r.u8(); // CItemBoxMan slot (sub_5266A9 -> sub_60879C L460116: 0..249)
        if (
          itemBoxIdx >= TW_V34_ITEM_BOX_COUNT ||
          (liveGrid &&
            (dx >= liveGrid.width ||
              dy >= liveGrid.height ||
              liveGrid.staticMask[dy * liveGrid.width + dx] !== 0))
        ) {
          world.metrics.mapTileRejected++;
          continue;
        }
        keptDrops.push([dy, dx, itemBoxIdx]);
      }
      relay.u8(killerSlot);
      relay.u8(keptDrops.length);
      for (const [dy, dx, itemBoxIdx] of keptDrops) {
        relay.u8(dy);
        relay.u8(dx);
        relay.u8(itemBoxIdx);
      }
      if (room.gameMode === 16 || r.remaining >= 1) {
        // Mode 16 (site14) extra drops: u8 itemBoxIdx (0..249), u16 tileY, u16 tileX (sub_52677D stride 51, CA.exe.c:254055)
        const aiCnt = r.remaining >= 1 ? Math.min(r.u8(), Math.floor(r.remaining / 5)) : 0;
        const keptAi: Array<[number, number, number]> = [];
        for (let i = 0; i < aiCnt; i++) {
          const itemBoxIdx = r.u8();
          const ay = r.u16();
          const ax = r.u16();
          if (
            itemBoxIdx >= TW_V34_ITEM_BOX_COUNT ||
            (liveGrid && (ax >= liveGrid.width || ay >= liveGrid.height))
          ) {
            world.metrics.mapTileRejected++;
            continue;
          }
          keptAi.push([itemBoxIdx, ay, ax]);
        }
        relay.u8(keptAi.length);
        for (const [itemType, ay, ax] of keptAi) {
          relay.u8(itemType);
          relay.u16(ay);
          relay.u16(ax);
        }
      }
      break;
    }
    case 5: {
      // CA.exe.c:254059 (SC 147 case 5): u8 cnt, cnt * (u8 targetSlot, u16 px, u16 py) [9999 = keep pos sentinel].
      // Filter OOB targetSlot (>= room.slots.length) so peers never dereference NULL in sub_50D35D(v17).
      if (!isHost && (!isVictim || !victim.alive)) return;
      const rawCnt = r.remaining >= 1 ? Math.min(r.u8(), Math.floor(r.remaining / 5), 16) : 0;
      const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
      const entries: Array<{ targetSlot: number; px: number; py: number }> = [];
      for (let i = 0; i < rawCnt; i++) {
        const targetSlot = r.u8();
        const px = r.u16();
        const py = r.u16();
        const tSl = room.slots[targetSlot];
        if (!tSl || (tSl.state !== "player" && tSl.state !== "ai")) continue;
        // CA.exe.c:254069: `if (v46 != 9999 && v59 != 9999)` — either axis == 9999 skips movement.
        if (
          liveGrid &&
          px !== 9999 &&
          py !== 9999 &&
          (px > liveGrid.width * 40 || py > liveGrid.height * 40)
        ) {
          world.metrics.mapTileRejected++;
          continue;
        }
        entries.push({ targetSlot, px, py });
      }
      if (rawCnt > 0 && entries.length === 0) return;
      relay.u8(entries.length);
      for (const e of entries) {
        relay.u8(e.targetSlot);
        relay.u16(e.px);
        relay.u16(e.py);
      }
      break;
    }
    case 11: {
      // CA.exe.c:81402 (C->S) & L254132/L254165 (S->C LABEL_65): CGOCoupleNeedleEffect sends & reads u8 partnerSlot + u32 itemId
      // from the local player's own client & inventory (block host draining guest needles, dead-player activation, and itemId=0 free untrap).
      if (!canControlSlot(room, session, slotIdx) || !victim.alive) return;
      const partnerSlot = r.remaining >= 1 ? r.u8() : 0xff;
      const itemId = r.remaining >= 4 ? r.u32() : 0;
      const partner = partnerSlot < room.slots.length ? room.slots[partnerSlot] : undefined;
      if (!partner || partnerSlot === slotIdx || (partner.state !== "player" && partner.state !== "ai") || !partner.alive) {
        return;
      }
      if (victim.state === "player") {
        // Require a valid non-zero consumable itemId so forged itemId=0 cannot untrap anyone for free.
        if (itemId === 0) return;
        const ownerAccId = resolveSlotAccountId(victim, session);
        const taken = consumeBattleConsumable(world, victim.charId, itemId, 1, true, ownerAccId, session);
        if (taken <= 0) return;
      }
      coupleRescuedSlot = partnerSlot;
      relay.u8(partnerSlot);
      relay.u32(itemId);
      break;
    }
    case 13:
      if (!isHost && (!isVictim || !victim.alive)) return;
      relay.u8(r.remaining >= 1 ? r.u8() : 0);
      relay.u8(r.remaining >= 1 ? r.u8() : 0);
      break;
    case 14: {
      // CA.exe.c:81515: local slot owner activates and pays for their own rescue coin (block host draining guest coins & dead-player activation).
      if (!canControlSlot(room, session, slotIdx) || !victim.alive) return;
      // Authentic CA.exe.c:81516 CGORescueCoinEffect has disjoint tail length (3B free, or >=7B with shop itemId [+ voiceIdx/text])
      // vs legacy synthetic short form (1B `u8 flag` or 5B `u8 flag, u32 val`).
      if (r.remaining === 3 || r.remaining >= 7) {
        const freeCnt = r.u8();
        r.u8(); // slotIdx
        const shopCnt = r.u8();
        const itemId = shopCnt > 0 && r.remaining >= 4 ? r.u32() : 0;
        if (shopCnt > 0 && r.remaining >= 1) {
          const voiceIdx = r.u8();
          if (voiceIdx !== 0xff && r.remaining >= 2) {
            try {
              r.str(); // optional macro voice text (S->C 147 case 0xE does not embed voice text)
            } catch {
              // ignore truncated trailing voice text
            }
          }
        }
        let taken = 0;
        if (victim.state === "player") {
          if (shopCnt > 0) {
            if (itemId === 0) {
              if (freeCnt === 0 || victim.freeRescuesLeft <= 0) return;
              victim.freeRescuesLeft--;
            } else {
              const ownerAccId = resolveSlotAccountId(victim, session);
              taken = consumeBattleConsumable(
                world,
                victim.charId,
                itemId,
                shopCnt,
                freeCnt === 0,
                ownerAccId,
                session,
              );
              if (taken < 0 || (freeCnt === 0 && taken < shopCnt)) return;
              // Unowned/empty shop itemId falling back to freeCnt must still consume per-round free rescue quota.
              if (taken === 0) {
                if (victim.freeRescuesLeft <= 0) return;
                victim.freeRescuesLeft--;
              }
            }
          } else if (freeCnt > 0) {
            // Bound free rescue-coin activations per round to prevent infinite bubble-escape spam.
            if (victim.freeRescuesLeft <= 0) return;
            victim.freeRescuesLeft--;
          } else {
            return;
          }
        }
        const deductClient = shopCnt > 0 && itemId > 0 && (victim.state !== "player" || taken > 0);
        relay.u8(deductClient ? 1 : 0);
        if (deductClient) {
          relay.u32(itemId);
        }
      } else {
        // Legacy short-form rescue-coin tail also shares the per-round freeRescuesLeft cap (blocks 1B/5B bypass).
        if (victim.state === "player") {
          if (victim.freeRescuesLeft <= 0) return;
          victim.freeRescuesLeft--;
        }
        const flag = r.remaining >= 1 ? r.u8() : 0;
        relay.u8(flag);
        if (flag !== 0) {
          relay.u32(r.remaining >= 4 ? r.u32() : 0);
        }
      }
      break;
    }
    case 1:
    case 2:
    case 6:
    case 7:
    case 9:
    case 10:
    case 12:
    default:
      if (!isHost && (!isVictim || !victim.alive)) return;
      break;
  }

  broadcastRoom(world, room, relay);

  // Authoritative state updates
  if (subType === 0x2 && victim && victim.alive) {
    victim.trapped = true;
  } else if ((subType === 0x3 || subType === 0xe) && victim && victim.alive) {
    victim.trapped = false;
  } else if (subType === 0xb && coupleRescuedSlot < room.slots.length) {
    const partner = room.slots[coupleRescuedSlot];
    if (partner && partner.alive && (partner.state === "player" || partner.state === "ai")) {
      partner.trapped = false;
    }
  } else if (subType === 0x4 && victim && victim.alive) {
    victim.alive = false;
    victim.trapped = false;
    victim.deaths++;
    victim.lives = Math.max(0, victim.lives - 1);
    victim.lastKillerSlot = 0xff;
    if (room.timebombHolderSlot === slotIdx) {
      room.timebombHolderSlot = -1;
    }
    if (killerSlot !== 0xff && killerSlot !== slotIdx) {
      const killer = room.slots[killerSlot];
      if (
        killer &&
        (killer.state === "player" || killer.state === "ai") &&
        killer.teamId !== victim.teamId
      ) {
        if (killer.kills < 99) killer.kills++;
        if (killerSlot <= 7) victim.lastKillerSlot = killerSlot;
        if (room.gameMode === 12 && victim.isCaptain && killerSlot < 8) {
          room.captainKillerSlot = killerSlot;
        }
      }
    }
    checkAndSettleMatch(world, room);
  }
}

/** C->S 123 (L80308: u8 slotIdx, str text): In-game speech bubble -> S->C 25 (sub_4CB8F4: str text, u8 isSysKey=0). */
export function handleGameBubble(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || !session.primary || r.remaining < 3) return;
  r.u8(); // slotIdx (sender)
  const text = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").slice(0, 120)).trim();
  if (!text) return;
  if (!world.allowChatBurst(session.primary.account.id)) return;
  const w = PacketWriter.withOpcode(25, 3);
  w.str(text);
  w.u8(0); // 0 = literal string (non-zero triggers csysstr/csysqstr key lookup in sub_4CB8F4)
  broadcastRoom(world, room, w);
}

/**
 * C->S 124 (sub_452FC9): kick/reset a passable bush or movable tile.
 * S->C 157 (sub_517974) consumes the same (tileY, tileX, actor<<4|dir)
 * and calls sub_465198/sub_4655FE on that tile. This is NOT SC 149 ground effects.
 */
export function handleTileKick(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const tileY = r.u8();
  const tileX = r.u8();
  const packed = r.u8();
  // sub_517974 unconditionally dereferences the bomber after resolving the tile.
  if ((packed & 0x0f) > 3 || !canActAsLiveBomber(room, session, packed >> 4)) return;
  const grid = getRoomLiveTileGrid(world, room)?.grid;
  if (tileX >= (grid?.width ?? TW_V34_BATTLE_MAP_WIDTH) || tileY >= (grid?.height ?? TW_V34_BATTLE_MAP_HEIGHT)) {
    world.metrics.mapTileRejected++;
    return;
  }
  const w = PacketWriter.withOpcode(157, 3);
  w.u8(tileY);
  w.u8(tileX);
  w.u8(packed);
  broadcastRoom(world, room, w);
}

/**
 * C->S 132 (sub_520B4F): Host random item drop: u16 mapSeq, u16 mapCode, u8 cnt, cnt*(u8 itemId, u8 tileY, u8 tileX)
 * -> S->C 172 (sub_52463F): u16 mapSeq, u16 mapCode, u8 ownerSlot, u32 serverTickMs, u8 cnt,
 *    cnt*(u8 itemId, u8 itemObjId, u8 tileY, u8 tileX).
 */
const MAX_DROPPED_ITEMS_PER_ROUND = 256;
const MAX_DROPPED_ITEMS_PER_PACKET = 32;
/** Stock TW v34 battle-map width; used for wire limits even without collision grids. */
const TW_V34_BATTLE_MAP_WIDTH = 15;
const TW_V34_BATTLE_MAP_HEIGHT = 13;
/** CPlayMap allocates 51×51 CGOItem cells (sub_52677D / constructor). */
const TW_V34_ITEM_GRID_DIMENSION = 51;

export function handleDropItems(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 5) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const mapSeq = r.u16();
  const mapCode = r.u16();
  const remainingQuota = Math.max(0, MAX_DROPPED_ITEMS_PER_ROUND - room.droppedItemCount);
  const rawCnt = Math.min(r.u8(), Math.floor(r.remaining / 3), MAX_DROPPED_ITEMS_PER_PACKET);
  if (rawCnt <= 0 || remainingQuota <= 0) return;
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  // CA.exe sub_52463F drops the entire S->C 172 packet if cnt > sub_527F92(map).
  // All 569 stock TW v34 battle maps are 15 columns. Missing optional collision
  // assets must not turn off this wire limit (Square uses a separate handler).
  const batchLimit = Math.min(remainingQuota, liveGrid?.width ?? TW_V34_BATTLE_MAP_WIDTH);
  const validItems: Array<{ itemId: number; tileY: number; tileX: number }> = [];
  for (let i = 0; i < rawCnt; i++) {
    const itemId = r.u8();
    const tileY = r.u8();
    const tileX = r.u8();
    if (
      itemId >= TW_V34_ITEM_ATTR_COUNT ||
      (liveGrid &&
        (tileX >= liveGrid.width ||
          tileY >= liveGrid.height ||
          liveGrid.staticMask[tileY * liveGrid.width + tileX] !== 0))
    ) {
      world.metrics.mapTileRejected++;
      continue;
    }
    if (validItems.length < batchLimit) {
      validItems.push({ itemId, tileY, tileX });
    }
  }
  if (validItems.length === 0) return;
  room.droppedItemCount += validItems.length;
  const w = PacketWriter.withOpcode(172, 3);
  w.u16(mapSeq);
  w.u16(mapCode);
  w.u8(Math.max(0, room.hostSlot));
  w.u32(elapsedMatchMs(room));
  w.u8(validItems.length);
  for (const it of validItems) {
    const objId = allocItemBoxObjId(room);
    w.u8(it.itemId);
    w.u8(objId);
    w.u8(it.tileY);
    w.u8(it.tileX);
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 135 (sub_51260C): Slide / pushed water bomb: 6*u8 + u16 durationMs (8 B)
 * -> S->C 174 (sub_519A3A): 6*u8 (6 B exact, without trailing u16 durationMs).
 */
/**
 * C->S 135 (sub_51260C L242415): Special sliding/bouncing bomb:
 *   `(u8 packed, u8 param, u8 srcY, u8 srcX, u8 dstY, u8 dstX[, u16 durationMs])`
 * -> S->C 174 (sub_519A3A L249667..249701, exact 6 B): checks `srcY/dstY < height`, `srcX/dstX < width`, `!blocked(dstY, dstX)`.
 */
export function handleSlideBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 6) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) return;
  const packed = r.u8();
  // sub_51260C packs the local actor in the low nibble and direction in
  // the high nibble. sub_519A3A -> sub_45ECE2 stores that direction for
  // sub_45ED7C's unchecked dword_8C81BC/C0 vector lookup.
  if ((packed >> 4) > 3 || !canActAsLiveBomber(room, session, packed & 0x0f)) return;
  const param = r.u8();
  const srcY = r.u8();
  const srcX = r.u8();
  const dstY = r.u8();
  const dstX = r.u8();
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  // sub_519A3A (CA.exe.c:249701) passes param as CItemBoxMan box index a6 to sub_5266A9 -> unguarded sub_608B39 (0..249).
  if (
    param >= TW_V34_ITEM_BOX_COUNT ||
    (liveGrid &&
      (srcX >= liveGrid.width ||
        srcY >= liveGrid.height ||
        dstX >= liveGrid.width ||
        dstY >= liveGrid.height ||
        liveGrid.staticMask[dstY * liveGrid.width + dstX] !== 0))
  ) {
    world.metrics.mapTileRejected++;
    return;
  }
  const w = PacketWriter.withOpcode(174, 3);
  w.u8(packed);
  w.u8(param);
  w.u8(srcY);
  w.u8(srcX);
  w.u8(dstY);
  w.u8(dstX);
  broadcastRoom(world, room, w);
}

/** C->S 138: CNetSyncMan object event relay -> S->C 180 (sub_5FD97C). */
export function handleNetSyncEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 6) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && !hasAliveSessionSlot(room, session)) return;
  const objId = r.u16();
  const eventVal = r.u32();
  if (
    isHost &&
    room.gameMode === 14 &&
    room.matchStarted &&
    objId > 0 &&
    room.stageClearNpcKills.size < 512
  ) {
    room.stageClearNpcKills.add(objId);
  }
  const w = PacketWriter.withOpcode(180, 3);
  w.u16(objId);
  w.u32(eventVal);
  broadcastRoom(world, room, w);
}

/** C->S 145: Respawn request -> S->C 155 (CSurvivalComponent::sub_540C4B: 5*u8 exact). */
export function handleRespawn(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 1) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const slotIdx = r.u8();
  const sl = room.slots[slotIdx];
  if (!sl || (sl.state !== "player" && sl.state !== "ai")) return;
  const isHost = room.slots[room.hostSlot]?.session === session;
  if (!canControlSlot(room, session, slotIdx) && !isHost) return;
  // Non-host callers may only respawn when actually dead with remaining lives in respawn-capable modes
  // (Kart mode=1 and Survival CSurvivalComponent mode=10); prevents free bubble escape (trapped=false)
  // in single-life and respawn modes alike as well as alive S->C 155 spam.
  const isRespawnMode = room.gameMode === 1 || room.gameMode === 10;
  if (!isHost && (sl.alive || !isRespawnMode || sl.lives <= 0)) return;
  // In single-life classic/standard modes (not respawn modes), even host cannot resurrect a dead 0-life player.
  if (isHost && !isRespawnMode && !sl.alive && sl.lives <= 0) return;
  const killerSlot = sl.lastKillerSlot <= 7 ? sl.lastKillerSlot : 0xff;
  const killerScore =
    killerSlot <= 7
      ? Math.min(99, Math.max(0, Math.trunc(room.slots[killerSlot]?.kills ?? 0)))
      : 0;
  sl.alive = true;
  sl.trapped = false;
  sl.lastKillerSlot = 0xff;
  const w = PacketWriter.withOpcode(155, 3);
  w.u8(killerSlot); // killerSlot (0xff = none / self respawn; sub_540C4B updates scoreboard when <= 7)
  w.u8(slotIdx); // victimSlot
  w.u8(killerScore); // killerScore (sub_540C4B +1390)
  w.u8(0); // extra
  w.u8(Math.min(99, Math.max(0, Math.trunc(sl.deaths)))); // victimDeaths (sub_540C4B renders 1..99 sprite)
  broadcastRoom(world, room, w);
}

/**
 * C->S 147: Timebomb mode event (CTimebombComponent) -> S->C 186 (PTimebombServer, 0x0043852F).
 * Real CA.exe writers use W_u8(subType) (XOR 0x5A):
 *   - L285423: u8 3, u8 targetSlot   (pass / touch bomb)
 *   - L286582: u8 4                  (roulette stop / ready)
 *   - L287362: u8 5, u32 value       (timer / explode tick)
 *   - L285464: u8 6, str text        (timebomb event text)
 * Because u8 XOR 0x5A vs u32 byte-0 XOR 0x95 differs by 0xCF, real u8(1..6) and PTimebombClient
 * u32(1..6) packets are strictly disjoint on byte 0.
 * NOTE: SC 186 uses sub_43732D -> R_raw -> sub_6F2AB0 -> sub_6F29F0 (XOR 0x96CA5395 = w.u32()).
 */
export function handleTimebombEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && !hasAliveSessionSlot(room, session)) return;
  const fallbackSlot = Math.max(0, session.slotIdx);
  let subType = 1;
  let param = fallbackSlot;
  if (r.remaining >= 1) {
    const start = r.offset;
    const b0 = r.u8();
    if (b0 >= 1 && b0 <= 6) {
      subType = b0;
      if (b0 === 3) {
        param = r.remaining >= 1 ? r.u8() : fallbackSlot;
      } else if (b0 === 5) {
        param = r.remaining >= 4 ? r.u32() : fallbackSlot;
      } else if (b0 === 6) {
        if (r.remaining >= 2) {
          try {
            r.str();
          } catch {
            // ignore truncated optional timebomb text
          }
        }
      } else if (b0 === 1 || b0 === 2) {
        param = r.remaining >= 4 ? r.u32() : r.remaining >= 1 ? r.u8() : fallbackSlot;
      }
    } else {
      r.offset = start;
      if (r.remaining >= 4) {
        subType = r.u32();
        param = r.remaining >= 4 ? r.u32() : fallbackSlot;
      } else {
        subType = r.u8();
      }
    }
  }
  if (room.gameMode === 13 && subType === 3 && param >= 0 && param < room.slots.length) {
    const nextHolder = room.slots[param];
    if (
      nextHolder &&
      (nextHolder.state === "player" || nextHolder.state === "ai") &&
      nextHolder.alive &&
      (isHost ||
        (room.timebombHolderSlot >= 0 && canControlSlot(room, session, room.timebombHolderSlot)) ||
        canControlSlot(room, session, param))
    ) {
      room.timebombHolderSlot = param;
    }
  }
  const w = PacketWriter.withOpcode(186, 3);
  writeTimebombServer(w, subType, param);
  broadcastRoom(world, room, w);
}

/**
 * C->S 114 (CStageClearComponent::sub_548D82): u16 p1, u16 p2, u16 cnt, cnt*(u8 x, u8 y).
 * NOTE: S->C 153 triggers the client to SEND C->S 114 — never echo 114->153 (infinite loop!).
 * -> S->C 154 (sub_51EED5): u16 p1, u16 p2, u8 groupCnt (0 = no extra groups).
 */
export function handleStageClearItems(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 6) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const p1 = r.u16();
  const p2 = r.u16();
  const cnt = Math.min(512, r.u16(), Math.floor(r.remaining / 2));
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  let validCnt = 0;
  for (let i = 0; i < cnt; i++) {
    // sub_548D82 -> sub_50F463 (CA.exe.c:238672): i = tileX (0..sub_527F92-1), j = tileY (0..sub_527F9D-1)
    const tx = r.u8();
    const ty = r.u8();
    if (liveGrid && (tx >= liveGrid.width || ty >= liveGrid.height)) {
      world.metrics.mapTileRejected++;
      continue;
    }
    validCnt++;
  }
  if (liveGrid && cnt > 0 && validCnt === 0) return;
  const w = PacketWriter.withOpcode(154, 3);
  w.u16(p1);
  w.u16(p2);
  w.u8(0); // groupCnt (sub_51EED5 L253860..253866: u8 subCnt, u16 itemType, subCnt*(u16 objId, u8 tileX, u8 tileY))
  broadcastRoom(world, room, w);
}

/**
 * C->S 115: Host NPC state change: u16 npcId, u16 newState
 * -> S->C 179 (CNetSyncMan::sub_5FD97C: u16 objId, u8 state, 3 B exact).
 */
export function handleNpcStateChange(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 4) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const npcId = r.u16();
  const newState = r.u16();
  const w = PacketWriter.withOpcode(179, 3);
  w.u16(npcId);
  w.u8(newState & 0xff);
  broadcastRoom(world, room, w);
}

/**
 * C->S 116 (sub_55217B): Attack NPC event: u16 npcId, u16 targetSlot
 * -> S->C 152 (sub_518A17: u16 npcId, 2 B exact).
 */
export function handleNpcAttack(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 2) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) return;
  const npcId = r.u16();
  if (r.remaining >= 2) r.u16(); // targetSlot
  const w = PacketWriter.withOpcode(152, 3);
  w.u16(npcId);
  broadcastRoom(world, room, w);
}

/**
 * C->S 117 (CGONpcObject / CGONpcBasicMon, 7 call sites in CA.exe.c):
 *   (u16 objId, u16 subCmd, ...payload):
 *     0: str chat (L94351)        | 1: u8 (L308449)            | 2: u32, 3*u16 (L307325)
 *     9: 2*u16 (L308485)          | 11: u8 0, u8 (L308528)     | 12: u16 (L308567)
 *     bare: (u16, u16) (L304396)
 * IMPORTANT: Must NOT emit S->C 180 (`CNetSyncMan::sub_5FCBA1`), which removes & destroys `objId`!
 * Only C->S 138 (`L448168`: u16 objId, u32 reason) maps to S->C 180.
 */
export function handleNpcScriptEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  r.u16(); // objId
  const subCmd = r.u16();
  switch (subCmd) {
    case 0:
      if (r.remaining >= 2) {
        try {
          r.str();
        } catch {
          // ignore truncated NPC text
        }
      }
      break;
    case 1:
    case 14:
    case 16:
      if (r.remaining >= 1) r.u8();
      break;
    case 2:
      if (r.remaining >= 6) {
        r.u32();
        r.u16(); // subType
        if (r.remaining >= 4) {
          r.u16();
          r.u16();
        }
      }
      break;
    case 8:
    case 9:
    case 10:
      if (r.remaining >= 4) {
        r.u16();
        r.u16();
      }
      break;
    case 11:
      if (r.remaining >= 2) {
        r.u8();
        r.u8();
      }
      break;
    case 12:
      if (r.remaining >= 2) r.u16();
      break;
    default:
      break;
  }
}

/**
 * C->S 118 (sub_5169B1 / 516A31 / 516ABB / 516B45 / 554DB5, monster/boss attack variants):
 *   (u16 objId, u8 subCmd, ...):
 *     1 (sub_5169B1): 4*u8
 *     2 (sub_516ABB): 3*u8
 *     3 (sub_516B45): u8 flags|0x20, 3*u8, u16 fuseMs(2000), 2*u8
 *     4 (sub_516A31): 3*u8
 *     6 (CGONpcBombMissile::sub_554DB5, CA.exe.c:303732..303753): u8 1, u8 tileY (row 0..12), u8 tileX (col 0..14)
 * Does NOT emit S->C 180 (which destroys the live CSyncGameObject via sub_5FCBA1).
 */
export function handleMonsterAction(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  r.u16(); // objId
  const subCmd = r.u8();
  if (subCmd === 1 && r.remaining >= 4) {
    r.raw(4);
  } else if ((subCmd === 2 || subCmd === 4) && r.remaining >= 3) {
    r.raw(3);
  } else if (subCmd === 6 && r.remaining >= 3) {
    r.u8(); // flag (1)
    const tileY = r.u8();
    const tileX = r.u8();
    const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
    if (liveGrid && (tileX >= liveGrid.width || tileY >= liveGrid.height)) {
      world.metrics.mapTileRejected++;
      return;
    }
  } else if (subCmd === 3 && r.remaining >= 8) {
    r.raw(4);
    r.u16();
    r.raw(2);
  }
}

/**
 * C->S 120 (CGORabbit / Boss AI, 5 sites: sub_55CC9E/55CB9E/55CBF7/55C9ED/55CB3B):
 *   u16 subType + payload (0: u16, 2*u32, 2*u16 | 1: u32, 2*u16 | 2: u16 | 3: u16, u32, 2*u16 | 4: u32, 2*u16).
 * Does NOT emit S->C 180 (which destroys the live CSyncGameObject via sub_5FCBA1).
 */
const MAX_CAUGHT_RABBITS = 512;

export function handleRabbitScriptEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 2) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const subType = r.u16();
  if (subType === 0 && r.remaining >= 14) {
    // CGORabbit::sub_55CC9E (CA.exe.c:311337..311340): u16 flag (1), u32 npcId, u32 catcherSlot (0..7 or 0xFFFFFFFF expired),
    // u16 tileY (sub_462652/40, row 0..12), u16 tileX (sub_46261A/40, col 0..14).
    const flag = r.u16();
    const npcId = r.u32();
    const catcherSlot = r.u32();
    const tileY = r.u16();
    const tileX = r.u16();
    const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
    if (liveGrid && (tileX >= liveGrid.width || tileY >= liveGrid.height)) {
      world.metrics.mapTileRejected++;
      return;
    }
    if (room.gameMode === 4 && flag === 1) {
      const isHost = isRoomHost(room, session);
      if (catcherSlot === 0xffffffff) {
        if (isHost && room.caughtRabbits.size < MAX_CAUGHT_RABBITS) {
          room.caughtRabbits.add(npcId);
        }
      } else if (catcherSlot < 8) {
        const catcher = room.slots[catcherSlot];
        if (
          catcher &&
          (catcher.state === "player" || catcher.state === "ai") &&
          catcher.alive &&
          (isHost || canControlSlot(room, session, catcherSlot)) &&
          !room.caughtRabbits.has(npcId) &&
          room.caughtRabbits.size < MAX_CAUGHT_RABBITS
        ) {
          room.caughtRabbits.add(npcId);
          const playerScore = Math.min(0xffff, (room.rabbitSlotScores.get(catcherSlot) ?? 0) + 1);
          room.rabbitSlotScores.set(catcherSlot, playerScore);
          const teamScore = Math.min(0xffff, (room.rabbitTeamScores.get(catcher.teamId) ?? 0) + 1);
          room.rabbitTeamScores.set(catcher.teamId, teamScore);
          // S->C 158 (CRabbitCatchComponent::sub_55E652 L312919):
          // u16 slotIdx (0..7), u16 playerScore, u16 deltaFlag (1 = "+1" glyph), u16 teamId, u16 teamScore (<= 99)
          const w = PacketWriter.withOpcode(158, 3);
          w.u16(catcherSlot);
          w.u16(playerScore);
          w.u16(1);
          w.u16(catcher.teamId);
          w.u16(Math.min(99, teamScore));
          broadcastRoom(world, room, w);
        }
      }
    }
  } else if ((subType === 1 || subType === 4) && r.remaining >= 8) {
    r.u32();
    r.u16();
    r.u16();
  } else if (subType === 2 && r.remaining >= 2) {
    r.u16();
  } else if (subType === 3 && r.remaining >= 10) {
    r.u16();
    r.u32();
    r.u16();
    r.u16();
  }
}

/**
 * C->S 121 (sub_512458 L242314 / sub_511DDA L80395): Thrown dart (`CGODart`):
 *   `u8 type`, `[if 0: u16 pixelX (40*tileX), u16 pixelY (40*(tileY+1)), u8 dir (0..3), u16 distPx]`
 * -> S->C 148 (sub_5177BC L247547 -> CGODart::sub_439C25: exact matching layout, 8 B when type===0).
 */
export function handleInteractiveTile(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 1) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) return;
  const type = r.u8();
  const w = PacketWriter.withOpcode(148, 3);
  w.u8(type);
  if (type === 0) {
    if (r.remaining < 7) return;
    const pixelX = r.u16();
    const pixelY = r.u16();
    const dir = r.u8();
    const distPx = r.u16();
    const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
    // sub_5177BC -> sub_439C25 -> CGODart::sub_43E6FF indexes a
    // four-direction vector table. This bound is not optional map collision.
    if (
      dir > 3 ||
      (liveGrid &&
        (pixelX > liveGrid.width * 40 ||
          pixelY > liveGrid.height * 40 ||
          distPx > (Math.max(liveGrid.width, liveGrid.height) + 1) * 40))
    ) {
      world.metrics.mapTileRejected++;
      return;
    }
    w.u16(pixelX);
    w.u16(pixelY);
    w.u8(dir);
    w.u16(distPx);
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 122 (CGOGameBomber vtable+420 -> sub_45A142 -> sub_518CAA):
 * u8 actor, u8 flags, u8 tileY, u8 tileX -> S->C 149(flags, tileY, tileX).
 * sub_453209/sub_465E26 define kinds 1..4 with optional 0x40/0x80 bits.
 * SC 184 is the unrelated CS 126 item/tile trigger, not this ground effect.
 */
export function handleGroundEffect(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const actor = r.u8();
  if (!canActAsLiveBomber(room, session, actor)) return;
  const flags = r.u8();
  const tileY = r.u8();
  const tileX = r.u8();
  const kind = flags & 0x0f;
  const grid = getRoomLiveTileGrid(world, room)?.grid;
  if (
    (flags & 0x30) !== 0 || kind < 1 || kind > 4 ||
    tileX >= (grid?.width ?? TW_V34_BATTLE_MAP_WIDTH) ||
    tileY >= (grid?.height ?? TW_V34_BATTLE_MAP_HEIGHT)
  ) {
    world.metrics.mapTileRejected++;
    return;
  }
  const w = PacketWriter.withOpcode(149, 3);
  w.u8(flags);
  w.u8(tileY);
  w.u8(tileX);
  broadcastRoom(world, room, w);
}

/**
 * C->S 126 (sub_51A70F L96741 / CGOTile::sub_464C79 L96165): Portal / mechanism tile trigger:
 *   `(u8 tileY, u8 tileX, u8 slot, u8 flag)`
 * -> S->C 184 (sub_51BC2E L251335: `u8 slot, u8 flag [< 250], u8 tileY [< height], u8 tileX [< width]`, 4 B exact).
 */
export function handlePortalTrigger(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const tileY = r.u8();
  const tileX = r.u8();
  const slot = r.u8();
  const flag = r.u8();
  // sub_51BC2E (CA.exe.c:251344..251360) unconditionally dereferences sub_50D35D(slot) at (*v5 + 308); reject slots >= 8 on 10-slot channels.
  if (slot >= TW_V34_BATTLE_BOMBER_SLOTS) return;
  const sl = room.slots[slot];
  if (!sl || (sl.state !== "player" && sl.state !== "ai")) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && (!canControlSlot(room, session, slot) || !sl.alive)) return;
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  // sub_51BC2E (CA.exe.c:251358) passes flag as CItemBoxMan box index a6 to sub_5266A9 -> unguarded sub_608B39 (0..249).
  if (
    flag >= TW_V34_ITEM_BOX_COUNT ||
    (liveGrid && (tileX >= liveGrid.width || tileY >= liveGrid.height))
  ) {
    world.metrics.mapTileRejected++;
    return;
  }
  const w = PacketWriter.withOpcode(184, 3);
  w.u8(slot);
  w.u8(flag);
  w.u8(tileY);
  w.u8(tileX);
  broadcastRoom(world, room, w);
}

/**
 * C->S 127 (sub_52011D / sub_548BF5): NPC death / mount dismount: u8 npcSlot (0..7)
 * -> S->C 160 (sub_51A12A L249952: `*(base + 2528 * npcSlot + 8)` vcall on 8-slot array [20224 B, L292053], 1 B exact).
 */
export function handleNpcDeath(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 1) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const npcSlot = r.u8();
  if (npcSlot >= TW_V34_NPC_MOUNT_SLOTS) return;
  const w = PacketWriter.withOpcode(160, 3);
  w.u8(npcSlot);
  broadcastRoom(world, room, w);
}

/**
 * C->S 128 (sub_516906): Request next stage/wave: u8 stageVal
 * -> S->C 169 (sub_520917: u8 mode (0|1|2), u32 roundId, u16 stageParam,
 *              [if mode===1: 8*u8 (sub_51A93E)], [if mode===2: u16, u8 (sub_51A83A)]).
 */
export function handleNextStageRequest(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 1) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && !hasAliveSessionSlot(room, session)) return;
  const stageVal = r.u8();
  if (
    isHost &&
    room.gameMode === 14 &&
    room.matchStarted &&
    !room.matchSettled &&
    stageVal > 0 &&
    room.stageClearWave < 255
  ) {
    room.stageClearWave++;
  }
  const mode = stageVal === 1 ? 1 : stageVal === 2 ? 2 : 0;
  const w = PacketWriter.withOpcode(169, 3);
  w.u8(mode);
  w.u32(room.roundId);
  w.u16(stageVal);
  if (mode === 1) {
    for (let i = 0; i < 8; i++) w.u8(0);
  } else if (mode === 2) {
    w.u16(0);
    w.u8(0);
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 129 (sub_450204/sub_453DDB): u8 actor, u8 lap, u8 nextCheckpoint.
 * No world-action echo: SC 157 is a tile kick with an entirely different layout.
 * Authoritative checkpoint validation/race ranking is not yet implemented; do not
 * award progress or manufacture movement/ground effects from client counters.
 */
export function handleRaceCheckpoint(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  if (!canActAsLiveBomber(room, session, r.u8())) return;
  // Client-reported lapCount & nextCheckpoint (docs/packets/03 §129). The server deliberately
  // does not adopt these counters: CA.exe performs no server-side lap validation either —
  // the value is a display counter for the local HUD (`*(this+9020)+1`), untrusted here.
  r.u8(); // lapCount (client-reported, untrusted)
  r.u8(); // nextCheckpoint (client-reported, untrusted)
}

/**
 * C->S 131 (with payload): StageClear wave start
 * -> S->C 171 (sub_5209CD L255089..255114: u32 seed, u32 timeLimitSec, u32 tickMs, u8 flag — 13 B exact).
 */
export function handleStageClearWaveStart(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session)) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  // CA.exe L250309 sends u8(1); also accept optional u32 seed for deterministic replay/tests
  let seed = room.randSeed;
  if (r.remaining >= 4) {
    seed = r.u32();
  } else if (r.remaining >= 1) {
    r.u8();
  }
  const w = PacketWriter.withOpcode(171, 3);
  w.u32(seed);
  w.u32(room.timeLimitSec);
  w.u32(elapsedMatchMs(room));
  w.u8(0); // single trailing u8 read at sub_5209CD L255114
  broadcastRoom(world, room, w);
}

/**
 * C->S 133 (sub_51D530): Host bonus reward scatter: u8 cnt, u16 a5, u16 a4, u8 a2, u16 a9, cnt*(u8 a, u8 b)
 * -> S->C 176 (sub_51ACB4, CA.exe.c:250478..250535: u32 a, u32 b, u8 f, u8 cnt, cnt*(u8 itemType, u8 weight)).
 * Note: `sub_51ACB4` expands each `(v9, v10)` pair into stack buffer `_DWORD Src[100]` (`400` B) with explicit
 * `while (v8 != 100)` termination before copying to `this + 64212` (`sub_518EC9`), so counts > 100 do not overflow;
 * optional `strictMapTileValidation` bounds check on each pair is retained for compatibility.
 */
export function handleBonusRewardDrop(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 8) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const rawCnt = r.u8();
  const a5 = r.u16();
  const a4 = r.u16();
  const a2 = r.u8();
  const a9 = r.u16();
  const cnt = Math.min(rawCnt, Math.floor(r.remaining / 2));
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  const accepted: Array<[number, number]> = [];
  for (let i = 0; i < cnt; i++) {
    const ty = r.u8(); // tileY
    const tx = r.u8(); // tileX
    if (liveGrid && (tx >= liveGrid.width || ty >= liveGrid.height || liveGrid.staticMask[ty * liveGrid.width + tx] !== 0)) {
      world.metrics.mapTileRejected++;
      continue;
    }
    accepted.push([ty, tx]);
  }
  if (liveGrid && cnt > 0 && accepted.length === 0) return;
  const w = PacketWriter.withOpcode(176, 3);
  w.u32(((a5 << 16) | a4) >>> 0);
  w.u32(a9);
  w.u8(a2);
  w.u8(accepted.length);
  for (const [ty, tx] of accepted) {
    w.u8(ty);
    w.u8(tx);
  }
  broadcastRoom(world, room, w);
}

const MAX_BULA_TILES = 1024;

function recordBulaTile(
  room: GameRoom,
  slotIdx: number,
  x: number,
  y: number,
  liveGrid?: import("../crypto/packArchive.ts").MapDestructibleGrid,
): boolean {
  if (liveGrid) {
    if (x < 0 || y < 0 || x >= liveGrid.width || y >= liveGrid.height) return false;
    if (liveGrid.staticMask[y * liveGrid.width + x] !== 0) return false;
  }
  if (room.gameMode !== 2) return true;
  // All stock TW v34 battle maps are 15x13; without a grid use that conservative fallback.
  if (!liveGrid && (x < 0 || y < 0 || x >= TW_V34_BATTLE_MAP_WIDTH || y >= TW_V34_BATTLE_MAP_HEIGHT)) return false;
  const owner = room.slots[slotIdx];
  if (!owner || (owner.state !== "player" && owner.state !== "ai")) return false;
  const key = ((y & 0xff) << 8) | (x & 0xff);
  if (room.bulaTiles.has(key) || room.bulaTiles.size < MAX_BULA_TILES) {
    room.bulaTiles.set(key, owner.teamId);
  }
  return true;
}

function pickStrictLeadingTeam(scores: Map<number, number>): number | null {
  let bestTeam: number | null = null;
  let bestScore = 0;
  let tied = false;
  for (const [teamId, score] of scores) {
    if (score > bestScore) {
      bestTeam = teamId;
      bestScore = score;
      tied = false;
    } else if (score === bestScore && score > 0) {
      tied = true;
    }
  }
  return !tied && bestTeam !== null && bestScore > 0 ? bestTeam : null;
}

/**
 * C->S 139 (sub_514BC6): Paint / Bula sub-tile report: `u8 slotIdx, u8 cnt, cnt*(u8 subY, u8 subX)`
 * -> S->C 181 (CBulaComponent::sub_5310DF -> sub_533AE9 L273046 / sub_5329D7 L272026:
 *    `u8 cnt, cnt*(u8 subY, u8 subX, u8 slotIdx)`).
 * Note: CBulaComponent partitions each 15x13 map into a `(2*height) x (3*width)` = `26 x 45` sub-tile paint grid
 * (stride `1530 / 34 = 45` cols, parent tile `tileY = subY >> 1`, `tileX = Math.floor(subX / 3)`).
 */
export function handlePaintTiles(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 2) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const slotIdx = r.u8();
  if (slotIdx >= TW_V34_BATTLE_BOMBER_SLOTS) return;
  if (!canControlSlot(room, session, slotIdx) && !isRoomHost(room, session)) return;
  if (!room.slots[slotIdx]?.alive) return;
  const cnt = r.u8();
  if (r.remaining < cnt * 2) return;
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  const accepted: Array<[number, number]> = [];
  for (let i = 0; i < cnt; i++) {
    const b0 = r.u8();
    const b1 = r.u8();
    const width = liveGrid?.width ?? TW_V34_BATTLE_MAP_WIDTH;
    const height = liveGrid?.height ?? TW_V34_BATTLE_MAP_HEIGHT;
    if (b0 >= height * 2 || b1 >= width * 3) {
      world.metrics.mapTileRejected++;
      continue;
    }
    const parentY = b0 >> 1;
    const parentX = Math.floor(b1 / 3);
    if (liveGrid && liveGrid.staticMask[parentY * width + parentX] !== 0) {
      world.metrics.mapTileRejected++;
      continue;
    }
    recordBulaTile(room, slotIdx, parentX, parentY, liveGrid);
    accepted.push([b0, b1]);
  }
  if (cnt > 0 && accepted.length === 0) return;
  const w = PacketWriter.withOpcode(181, 3);
  w.u8(accepted.length);
  for (const [b0, b1] of accepted) {
    w.u8(b0);
    w.u8(b1);
    w.u8(slotIdx);
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 140 (sub_533807): Territory capture & item spawn:
 *   `u8 slot, u8 tileCnt, tileCnt*(u8 y, u8 x), u8 objCnt, objCnt*(u8 type, u8 objY, u8 objX)`
 * -> S->C 182 (CBulaComponent::sub_531842 L270888 -> sub_52677D L259954 stride 51):
 *   `u8 slot, u8 tileCnt, tileCnt*(u8 y, u8 x), u8 scorePerTile(1), u8 objCnt, objCnt*(u8 itemType, u8 boxId, u8 objY, u8 objX)`.
 */
export function handleTerritoryCapture(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 2) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const slot = r.u8();
  // CBulaComponent::sub_531842 (CA.exe.c:270864) indexes fixed 8-slot score table *(this + slot + 292).
  if (slot >= TW_V34_BATTLE_BOMBER_SLOTS) return;
  if (!canControlSlot(room, session, slot) && !isRoomHost(room, session)) return;
  if (!room.slots[slot]?.alive) return;
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  const tileCnt = r.u8();
  if (r.remaining < tileCnt * 2 + 1) return;
  const rawTiles: Array<[number, number]> = [];
  for (let i = 0; i < tileCnt; i++) rawTiles.push([r.u8(), r.u8()]);
  const rawObjCnt = r.u8();
  if (r.remaining < rawObjCnt * 3) return;
  const objCnt = Math.min(rawObjCnt, 32);
  const tiles: Array<[number, number]> = [];
  for (const [ty, tx] of rawTiles) {
    // Always enforce 13x15 cap to prevent stack overflow in CA.exe sub_531842 v22[196] (v22[15 * ty + tx] = 1).
    if (liveGrid) {
      if (
        tx >= liveGrid.width ||
        ty >= liveGrid.height ||
        tx >= TW_V34_BULA_STACK_WIDTH ||
        ty >= TW_V34_BULA_STACK_HEIGHT ||
        liveGrid.staticMask[ty * liveGrid.width + tx] !== 0
      ) {
        world.metrics.mapTileRejected++;
        continue;
      }
    } else if (tx >= TW_V34_BULA_STACK_WIDTH || ty >= TW_V34_BULA_STACK_HEIGHT) {
      continue;
    }
    recordBulaTile(room, slot, tx, ty, liveGrid);
    tiles.push([ty, tx]);
  }
  const objs: Array<[number, number, number]> = [];
  for (let i = 0; i < objCnt; i++) {
    const type = r.u8();
    const oy = r.u8();
    const ox = r.u8();
    // Sender sub_533732 selects the item type with sub_608738; the client
    // consumes it as the first object byte and uses the second as box ID.
    if (
      type >= TW_V34_ITEM_ATTR_COUNT ||
      ox >= Math.min(liveGrid?.width ?? TW_V34_BATTLE_MAP_WIDTH, TW_V34_ITEM_GRID_DIMENSION) ||
      oy >= Math.min(liveGrid?.height ?? TW_V34_BATTLE_MAP_HEIGHT, TW_V34_ITEM_GRID_DIMENSION)
    ) {
      world.metrics.mapTileRejected++;
      continue;
    }
    objs.push([type, oy, ox]); // type, tileY, tileX
  }
  if ((tileCnt > 0 || objCnt > 0) && tiles.length === 0 && objs.length === 0) return;
  const w = PacketWriter.withOpcode(182, 3);
  w.u8(slot);
  w.u8(tiles.length);
  for (const [ty, tx] of tiles) {
    w.u8(ty);
    w.u8(tx);
  }
  w.u8(1); // scorePerTile (sub_531842 L36: v6 = tileCnt * R_u8)
  w.u8(objs.length);
  for (const [type, oy, ox] of objs) {
    const objId = allocItemBoxObjId(room);
    w.u8(type);
    w.u8(objId);
    w.u8(oy);
    w.u8(ox);
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 141 (sub_53401D): Mode phase / timer completion signal (`u8 0`).
 * Never relay to S->C 182 (which expects 4+ B territory capture payload!).
 * Accepts timeout settlement only once the authoritative round timer is within 2 seconds of expiry
 * so malicious clients cannot prematurely force-draw an ongoing round.
 */
export function handleModeTimerDone(world: WorldState, session: ClientSession): void {
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  const room = getPlayingRoom(world, session);
  if (!room || !room.matchStarted || room.matchSettled) return;
  const minTimeoutMs = Math.max(5, room.timeLimitSec - 2) * 1000;
  if (elapsedMatchMs(room) >= minTimeoutMs) {
    checkAndSettleMatch(world, room, { forceSingleSurvivor: true, reason: "timeout" });
    return;
  }
  checkAndSettleMatch(world, room);
}

/**
 * C->S 143 (CGameMsgCache::sub_511E5D L242025): Spawn / drop map item effect cache:
 *   `u8 slotIdx, u8 itemType, u8 tileY, u8 tileX`
 * -> S->C 183 (sub_517F13 L247971: calls `sub_5289D0(map, itemType, tileY, tileX)` [px=40*tileX, py=40*tileY+39]
 *    and `sub_52677D(map, -1, -1, tileY, tileX, slotIdx, itemType, 10)`, 4 B exact).
 */
export function handlePlayerSpecialInteract(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const slot = r.u8();
  if (slot >= TW_V34_BATTLE_BOMBER_SLOTS) return;
  const sl = room.slots[slot];
  if (!sl || (sl.state !== "player" && sl.state !== "ai")) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && (!canControlSlot(room, session, slot) || !sl.alive)) return;
  const itemType = r.u8();
  const tileY = r.u8();
  const tileX = r.u8();
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  // sub_517F13 -> sub_5289D0 (CA.exe.c:262744) & sub_44CF3E copy CItemAttr[itemType] (`244 * itemType + dword_8D1AC4 + 20`).
  if (
    itemType >= TW_V34_ITEM_ATTR_COUNT ||
    (liveGrid && (tileX >= liveGrid.width || tileY >= liveGrid.height))
  ) {
    world.metrics.mapTileRejected++;
    return;
  }
  const w = PacketWriter.withOpcode(183, 3);
  w.u8(slot);
  w.u8(itemType);
  w.u8(tileY);
  w.u8(tileX);
  broadcastRoom(world, room, w);
}

/**
 * C->S 154: AI Battle / block batch event: u16 slot, u16 subType, [if subType===4: u16 cnt, cnt*(3*u16)]
 * -> S->C 278 (sub_523AB4: exact matching layout).
 */
export function handleBattleSyncGeneric(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  const slot = r.u16();
  if (!canControlSlot(room, session, slot) && !isRoomHost(room, session)) return;
  const sl = room.slots[slot];
  if (!sl || (sl.state !== "player" && sl.state !== "ai") || !sl.alive) return;
  const subType = r.u16();
  if (subType === 4 && r.remaining < 2) return; // sub_523AB4 unconditionally reads u16 cnt when subType === 4
  const w = PacketWriter.withOpcode(278, 3);
  w.u16(slot);
  w.u16(subType);
  if (subType === 4) {
    const cnt = Math.min(256, r.u16(), Math.floor(r.remaining / 6));
    w.u16(cnt);
    for (let i = 0; i < cnt; i++) {
      w.u16(r.u16());
      w.u16(r.u16());
      w.u16(r.u16());
    }
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 155 (sub_55868C): Script bomb spawn: u16 objId, u8 tileX, u8 tileY, u8 type(9), 5*u8, u32 (14 B)
 * -> S->C 270 (sub_518045): u8 type(9), u8 tileX, u8 tileY, [if type===9: 5*u8, u32] (12 B, NO u16 objId!).
 */
export function handleScriptBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 5) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;
  r.u16(); // objId (stripped in S->C 270)
  const tileX = r.u8();
  const tileY = r.u8();
  const type = r.u8();
  const liveGrid = getRoomLiveTileGrid(world, room)?.grid;
  if (liveGrid && (tileX >= liveGrid.width || tileY >= liveGrid.height)) {
    world.metrics.mapTileRejected++;
    return;
  }
  const w = PacketWriter.withOpcode(270, 3);
  w.u8(type);
  w.u8(tileX);
  w.u8(tileY);
  if (type === 9) {
    if (r.remaining < 9) return;
    for (let i = 0; i < 5; i++) w.u8(r.u8());
    w.u32(r.u32());
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 156: AI Battle quick voice / expression: u16 slotIdx, u16 eventType, u16 msgId (6 B)
 * -> S->C 272 (sub_56299E / sub_506B91: 3*u16 exact, 6 B).
 */
export function handleAiBattleVoice(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !session.primary || r.remaining < 6) return;
  const slotIdx = r.u16();
  // sub_56299E checks CMapPublicValue's 10-slot table, then unconditionally dereferences
  // sub_50D35D(slotIdx) (only 8 instantiated CGameStage bombers on 10-slot channels).
  if (slotIdx >= TW_V34_BATTLE_BOMBER_SLOTS) return;
  if (!canControlSlot(room, session, slotIdx) && !isRoomHost(room, session)) return;
  const sl = room.slots[slotIdx];
  if (!sl || (sl.state !== "player" && sl.state !== "ai")) return;
  if (!world.allowChatBurst(session.primary.account.id)) return;
  const w = PacketWriter.withOpcode(272, 3);
  w.u16(slotIdx);
  w.u16(r.u16());
  w.u16(r.u16());
  broadcastRoom(world, room, w);
}

/**
 * C->S 159 (sub_561B10): AI Battle special item (type 95): u8 slotIdx, u16 paramA, u16 paramB (5 B)
 * -> S->C 279 (sub_562191): u8 slot, u8 ok(1), u16 paramA, u16 paramB, u32 itemId, u32 qty, u32 days, str name.
 */
export function handleAiBattleSpecialItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 5) return;
  const slotIdx = r.u8();
  // sub_562191 calls sub_50D35D(slotIdx): a 10-slot channel still has only 8 battle bombers.
  if (slotIdx >= TW_V34_BATTLE_BOMBER_SLOTS) return;
  const sl = room.slots[slotIdx];
  if (!sl || (sl.state !== "player" && sl.state !== "ai")) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && (!canControlSlot(room, session, slotIdx) || !sl.alive)) return;
  if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  const paramA = r.u16();
  const paramB = r.u16();
  const reward = world.config.economy.aiBattleReward;
  let rItemId = 0;
  let rQty = 0;
  let rDays = 0;
  let rName = "";

  if (reward && sl.state === "player" && sl.session && sl.session.primary) {
    const charId = sl.session.primary.character.id;
    const { itemId, quantity, days } = reward;
    // expireMs requires conversion from days. 0 days = 0 (permanent).
    const expireMs = days > 0 ? days * 86400000 : 0;
    const added = world.db.addInventoryItem(charId, itemId, quantity, expireMs);
    if (added) {
      rItemId = itemId;
      rQty = quantity;
      rDays = days;
      rName = world.shopItemMap.get(itemId)?.name || `Item ${itemId}`;
      syncOnlineCharacterInventory(world, charId);
    }
  }

  const w = PacketWriter.withOpcode(279, 3);
  w.u8(slotIdx);
  w.u8(1); // ok != 0
  w.u16(paramA);
  w.u16(paramB);
  w.u32(rItemId);
  w.u32(rQty);
  w.u32(rDays);
  w.str(rName);
  broadcastRoom(world, room, w);
}

/**
 * C->S 134 (CGOTileStaticLucci::sub_546DFF): u8 kind, u32 lucciA, u32 lucciB, cnt*(u8 tileY, u8 tileX)
 * -> S->C 173 (sub_51788F): u8 itemType, u8 boxId, u32 lucciA, u32 lucciB, u8 tileY, u8 tileX (12 B fixed)
 *    + persist +10 Lucci reward.
 */
export function handlePickLucciBrick(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 9) return;
  // Dead non-host spectators cannot trigger brick rewards or spam S->C 173 broadcasts.
  const isHost = isRoomHost(room, session);
  const aliveSlot = room.slots.find((sl) => sl.state === "player" && sl.session === session && sl.alive);
  if (!isHost && !aliveSlot) return;
  if (session.primary && !world.allowBattleAction(session.primary.account.id)) return;

  const kind = r.u8();
  const lucciA = r.u32();
  const lucciB = r.u32();
  // The original sender writes a complete fixed header and zero or more complete
  // coordinate pairs. Never synthesize a tile or process a partial batch.
  if ((r.remaining & 1) !== 0) return;
  const liveTile = getRoomLiveTileGrid(world, room);
  const tileGrid = liveTile?.grid;
  const liveBoxMask = liveTile?.liveBoxMask;
  const width = Math.min(tileGrid?.width ?? TW_V34_BATTLE_MAP_WIDTH, TW_V34_ITEM_GRID_DIMENSION);
  const height = Math.min(tileGrid?.height ?? TW_V34_BATTLE_MAP_HEIGHT, TW_V34_ITEM_GRID_DIMENSION);
  const pairs: Array<{ tileY: number; tileX: number }> = [];
  while (r.remaining >= 2 && pairs.length < 32) {
    const tileY = r.u8();
    const tileX = r.u8();
    if (tileX >= width || tileY >= height) {
      world.metrics.mapTileRejected++;
      continue;
    }
    pairs.push({ tileY, tileX });
  }
  if (pairs.length === 0) return;

  const maxBrickRewards = world.config.economy.maxBrickRewardsPerRound;
  // sub_546C4F chooses an ItemAttr; sub_51788F passes it as sub_52677D a7.
  if (kind >= TW_V34_ITEM_ATTR_COUNT) {
    world.metrics.mapTileRejected++;
    return;
  }
  const effectiveMaxBrickRewards = tileGrid
    ? Math.min(maxBrickRewards, tileGrid.totalDestructible)
    : maxBrickRewards;
  // Credit the alive local player slot (supports 2P when 1P is dead and 2P picks the brick).
  const rewardPlayer = aliveSlot
    ? (session.players[aliveSlot.playerIdx] ?? session.primary)
    : undefined;
  const brickReward = Math.min(
    0xffffffff,
    Math.max(0, Math.round(world.config.economy.lucciBrickReward * world.config.economy.lucciRate)),
  );
  const pendingBrickKeys: number[] = [];
  const pendingCells: number[] = [];
  const pendingBrickSet = new Set<number>();
  let totalCredited = 0;
  for (const { tileY, tileX } of pairs) {
    let cell = -1;
    if (tileGrid && liveBoxMask) {
      if (tileX >= tileGrid.width || tileY >= tileGrid.height) {
        world.metrics.mapTileRejected++;
        continue;
      }
      cell = tileY * tileGrid.width + tileX;
      // Reject permanent static obstacles / blocked ground and cells without a live destructible/pushed box.
      if (tileGrid.staticMask[cell] !== 0 || liveBoxMask[cell] === 0) {
        world.metrics.mapTileRejected++;
        continue;
      }
    }
    const brickKey = ((tileY & 0xff) << 8) | (tileX & 0xff);
    if (
      rewardPlayer &&
      brickReward > 0 &&
      !room.brokenBricks.has(brickKey) &&
      !pendingBrickSet.has(brickKey) &&
      Math.max(room.brokenBricks.size, room.brokenBrickCount) + pendingBrickKeys.length <
        effectiveMaxBrickRewards
    ) {
      pendingBrickSet.add(brickKey);
      pendingBrickKeys.push(brickKey);
      if (cell >= 0) pendingCells.push(cell);
      totalCredited = Math.min(0xffffffff, totalCredited + brickReward);
    }
    const brickId = allocItemBoxObjId(room);
    const w = PacketWriter.withOpcode(173, 3);
    w.u8(kind);
    w.u8(brickId);
    w.u32(lucciA);
    w.u32(lucciB);
    w.u8(tileY);
    w.u8(tileX);
    room.activeItemBoxIds.delete(brickId);
    broadcastRoom(world, room, w);
  }
  // Only mark bricks broken once allowWriteBurst allows crediting so throttled players do not lose unclaimed brick rewards.
  if (rewardPlayer && totalCredited > 0 && world.allowWriteBurst(rewardPlayer.account.id)) {
    for (const k of pendingBrickKeys) room.brokenBricks.add(k);
    room.brokenBrickCount += pendingBrickKeys.length;
    if (liveBoxMask) {
      for (const c of pendingCells) liveBoxMask[c] = 0;
    }
    rewardPlayer.character.lucci = world.db.adjustLucci(rewardPlayer.character.id, totalCredited);
    world.syncCharacterCache(rewardPlayer.character.id);
    pushShopLucci(world, rewardPlayer.character.id, rewardPlayer.character.lucci);
  }
}

export interface SettleMatchOptions {
  /** Allow settling when only 1 active slot remains (e.g. opponent disconnected mid-match). */
  forceSingleSurvivor?: boolean;
  /** Settlement trigger reason (`"timeout"` preserves per-slot `alive` flags while resolving draws). */
  reason?: "elimination" | "timeout";
}

/** Check team/captain survival or round timeout and emit S->C 151 (GameResultData) + persist EXP/Lucci/W-L-D. */
export function checkAndSettleMatch(
  world: WorldState,
  room: GameRoom,
  forceOrOpts: boolean | SettleMatchOptions = false,
): boolean {
  if (!room.isPlaying || room.matchSettled) return false;
  const forceSingleSurvivor =
    typeof forceOrOpts === "boolean" ? forceOrOpts : Boolean(forceOrOpts.forceSingleSurvivor);
  const reason: "elimination" | "timeout" =
    typeof forceOrOpts === "boolean" ? "elimination" : (forceOrOpts.reason ?? "elimination");
  const isTimeout = reason === "timeout";

  const activeSlots = room.slots.filter((s) => s.state === "player" || s.state === "ai");
  const aliveSlots = activeSlots.filter((s) => s.alive);
  const activeTeams = new Set(activeSlots.map((s) => s.teamId));
  const aliveTeams = new Set(aliveSlots.map((s) => s.teamId));
  // CCaptainComponent (gameMode === 12): when >= 2 teams started with captains, losing your team's captain ends the round.
  const aliveCaptainTeams =
    room.gameMode === 12 && room.captainTeamsAssigned > 1
      ? new Set(aliveSlots.filter((s) => s.isCaptain).map((s) => s.teamId))
      : null;

  if (!isTimeout) {
    if (aliveCaptainTeams !== null) {
      if (aliveCaptainTeams.size > 1) return false;
    } else {
      if (activeSlots.length > 1 && aliveTeams.size > 1) return false;
      if (!forceSingleSurvivor && activeSlots.length === 1 && aliveSlots.length > 0) return false;
    }
  }

  room.matchSettled = true;
  if (room.matchTimeoutTimer) {
    clearTimeout(room.matchTimeoutTimer);
    room.matchTimeoutTimer = undefined;
  }

  let isDraw: boolean;
  let winTeam: number;
  if (aliveCaptainTeams !== null && aliveCaptainTeams.size <= 1) {
    isDraw = aliveCaptainTeams.size === 0;
    winTeam = isDraw ? 0xff : ([...aliveCaptainTeams][0] ?? 0);
  } else if (isTimeout && (aliveTeams.size !== 1 || activeSlots.length <= 1 || activeTeams.size <= 1)) {
    let timeoutWinner: number | null = null;
    if (activeSlots.length > 1 && activeTeams.size > 1) {
      if (room.gameMode === 2 && room.bulaTiles.size > 0) {
        // Bula timeout tiebreak: compare unique owned parent-tiles per team — the same quantity the
        // TW v34 client tracks per team (CBulaComponent this[54+team], 13×15 parent grid, ±1 on flip).
        // The client's per-slot weighted score (this[292+slot] += tileCnt × scorePerTile, and the server
        // always emits scorePerTile=1) is display-only for the result screen; no client-side win decision
        // exists, so nothing further is replicated here.
        const tileScores = new Map<number, number>();
        for (const teamId of room.bulaTiles.values()) {
          if (!activeTeams.has(teamId)) continue;
          tileScores.set(teamId, (tileScores.get(teamId) ?? 0) + 1);
        }
        timeoutWinner = pickStrictLeadingTeam(tileScores);
      } else if (room.gameMode === 4 && room.rabbitTeamScores.size > 0) {
        // CRabbitCatchComponent (mode=4): team with strictly more caught rabbits wins on timeout.
        const rabbitScores = new Map<number, number>();
        for (const [teamId, score] of room.rabbitTeamScores) {
          if (!activeTeams.has(teamId)) continue;
          rabbitScores.set(teamId, score);
        }
        timeoutWinner = pickStrictLeadingTeam(rabbitScores);
      } else if (room.gameMode === 1 || room.gameMode === 10) {
        // CKartComponent (mode=1) & CSurvivalComponent (mode=10): respawn-enabled modes;
        // team with strictly more kills wins on timeout.
        const killScores = new Map<number, number>();
        for (const sl of activeSlots) {
          killScores.set(sl.teamId, (killScores.get(sl.teamId) ?? 0) + Math.max(0, sl.kills));
        }
        timeoutWinner = pickStrictLeadingTeam(killScores);
      } else if (room.gameMode === 13 && room.timebombHolderSlot >= 0 && room.timebombHolderSlot < room.slots.length) {
        // CTimebombComponent (mode=13): if an active alive carrier holds the bomb at timeout,
        // treat final detonation as eliminating only the carrier (without mutating sl.alive).
        const holder = room.slots[room.timebombHolderSlot];
        if (holder && (holder.state === "player" || holder.state === "ai") && holder.alive) {
          const remainingTeams = new Set(
            aliveSlots.filter((s) => s.slotIdx !== room.timebombHolderSlot).map((s) => s.teamId),
          );
          if (remainingTeams.size === 1) {
            timeoutWinner = [...remainingTeams][0] ?? null;
          }
        }
      } else if (room.gameMode === 3 || room.gameMode === 11 || room.gameMode === 16) {
        // CEvent2004Component (mode=3), CHedgehogComponent (mode=11) & CAIBattleComponent (mode=16):
        // when multiple teams survive to timeout, award strict survivor-count leader, then strict kill leader; else draw.
        const aliveCounts = new Map<number, number>();
        for (const sl of aliveSlots) {
          aliveCounts.set(sl.teamId, (aliveCounts.get(sl.teamId) ?? 0) + 1);
        }
        timeoutWinner = pickStrictLeadingTeam(aliveCounts);
        if (timeoutWinner === null) {
          const killScores = new Map<number, number>();
          for (const sl of activeSlots) {
            killScores.set(sl.teamId, (killScores.get(sl.teamId) ?? 0) + Math.max(0, sl.kills));
          }
          timeoutWinner = pickStrictLeadingTeam(killScores);
        }
      }
    } else if (room.gameMode === 14 && aliveSlots.length > 0 && room.stageClearWave > 0) {
      // CStageClearComponent (mode=14): surviving team that cleared at least one wave wins on timeout.
      if (aliveTeams.size === 1) {
        timeoutWinner = [...aliveTeams][0] ?? null;
      }
    }
    if (timeoutWinner !== null) {
      isDraw = false;
      winTeam = timeoutWinner;
    } else {
      // Classic BnB / Practice (mode=15) timeout with >= 2 surviving teams (or tied scores / solo AFK timeout) ends in a draw
      // without wiping actual `sl.alive` flags on survivors.
      isDraw = true;
      winTeam = 0xff;
    }
  } else {
    isDraw = aliveTeams.size === 0;
    winTeam = isDraw ? 0xff : ([...aliveTeams][0] ?? 0);
  }
  // Anti-farm guards:
  // 1) Solo single-player room dying or timing out into a draw earns 0 EXP/Lucci/points.
  // 2) Same-team / single-team PvP no-contest: match started with only 1 distinct team in a PvP mode
  //    (not Co-op 14 / Practice 15 / AI 16) must NOT grant win EXP/Lucci/guild/couple points even if a teammate leaves mid-match!
  // 3) Single-team co-op/practice/AI AFK timeout with zero progress (0 waves & 0 NPC/slot kills) earns 0 rewards.
  const isPvpMode = room.gameMode !== 14 && room.gameMode !== 15 && room.gameMode !== 16;
  const isSameTeamNoContest = isPvpMode && room.startDistinctTeams === 1;
  if (isSameTeamNoContest) {
    isDraw = true;
    winTeam = 0xff;
  }
  const isAfkCoopTimeout =
    isTimeout &&
    isDraw &&
    activeTeams.size <= 1 &&
    (room.gameMode === 14
      ? room.stageClearWave === 0 && room.stageClearNpcKills.size === 0
      : (room.gameMode === 15 || room.gameMode === 16) &&
        room.startDistinctTeams === 1 &&
        activeSlots.every((s) => s.kills === 0));
  const isSoloSuicide = (activeSlots.length <= 1 && isDraw) || isSameTeamNoContest || isAfkCoopTimeout;

  const entries: PlayerResultEntry[] = [];
  const settledCharIds: number[] = [];
  const totalSlots = Math.max(8, room.slots.length);
  const settledLucciByChar = new Map<number, { lucci: number; gained: number }>();
  const teamOutcomeByChar = new Map<number, { teamId: number; outcome: "win" | "loss" | "draw" }>();
  world.db.db.transaction(() => {
    for (let i = 0; i < totalSlots; i++) {
      const sl = room.slots[i];
      if (!sl) {
        if (i < 8) entries.push({ kind: 0 });
        continue;
      }
      if (sl.state === "ai") {
        if (i < 8) {
          entries.push({
            kind: 2,
            teamId: sl.teamId,
            isWinner: !isDraw && sl.teamId === winTeam,
            rank: !isDraw && sl.teamId === winTeam ? 1 : 2,
            kills: sl.kills,
          });
        }
      } else if (sl.state === "player") {
        const outcome: "win" | "loss" | "draw" = isDraw ? "draw" : sl.teamId === winTeam ? "win" : "loss";
        const st = world.config.settlement;
        const baseExp =
          (outcome === "win" ? st.winExp : outcome === "draw" ? st.drawExp : st.loseExp) +
          sl.kills * st.killExp;
        const baseLucci =
          (outcome === "win" ? st.winLucci : outcome === "draw" ? st.drawLucci : st.loseLucci) +
          sl.kills * st.killLucci;
        const gainedExp = isSoloSuicide
          ? 0
          : Math.min(0xffffffff, Math.max(0, Math.round(baseExp * world.config.economy.expRate)));
        const gainedLucci = isSoloSuicide
          ? 0
          : Math.min(0xffffffff, Math.max(0, Math.round(baseLucci * world.config.economy.lucciRate)));
        const gainedPoints = isSoloSuicide
          ? 0
          : outcome === "win"
            ? st.winPoints
            : outcome === "draw"
              ? st.drawPoints
              : st.losePoints;
        const reward = world.db.applyMatchReward(
          sl.charId,
          outcome,
          gainedExp,
          gainedLucci,
          sl.kills,
          gainedPoints,
        );
        if (!reward) {
          if (i < 8) entries.push({ kind: 0 });
          continue;
        }
        const { character, leveledUp } = reward;
        const guildBonus = !isSoloSuicide && character.guild_id > 0 ? st.guildMatchBonus : 0;
        if (guildBonus > 0) {
          world.db.addGuildPoints(character.guild_id, guildBonus);
        }
        settledCharIds.push(character.id);
        settledLucciByChar.set(character.id, { lucci: character.lucci, gained: gainedLucci });
        if (!isSoloSuicide) {
          teamOutcomeByChar.set(character.id, { teamId: sl.teamId, outcome });
        }
        if (i < 8) {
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
            guildBonus,
            tailByte: 0,
            survivalA: Math.min(0xff, Math.max(0, Math.trunc(sl.kills))),
            survivalB: Math.min(0xff, Math.max(0, sl.deaths > 0 ? Math.trunc(sl.deaths) : sl.alive ? 0 : 1)),
            captainFlag:
              room.gameMode === 12
                ? sl.isCaptain && sl.alive && outcome === "win"
                  ? 1
                  : 0
                : sl.alive && outcome === "win"
                  ? 1
                  : 0,
          });
        }
      } else if (i < 8) {
        entries.push({ kind: 0 });
      }
    }
    // Award couple points (and monotonic ring_level 1..6 auto-upgrade) once per married pair finishing on the same team
    // in a genuine contested match (skip same-team PvP no-contest / solo suicide farm!).
    const creditedCoupleIds = new Set<number>();
    if (!isSoloSuicide) {
      for (const [charId, info] of teamOutcomeByChar) {
        const cp = world.db.getCouple(charId);
        if (!cp || creditedCoupleIds.has(cp.id)) continue;
        const partnerInfo = teamOutcomeByChar.get(cp.partner_id);
        if (!partnerInfo || partnerInfo.teamId !== info.teamId) continue;
        creditedCoupleIds.add(cp.id);
        const stCouple = world.config.settlement;
        const cpDelta =
          info.outcome === "win"
            ? stCouple.coupleWinPoints
            : info.outcome === "draw"
              ? stCouple.coupleDrawPoints
              : stCouple.coupleLosePoints;
        world.db.addCouplePoints(cp.id, cpDelta, stCouple.coupleRingThresholds);
      }
    }
  })();
  for (const charId of settledCharIds) {
    world.syncCharacterCache(charId);
    const bal = settledLucciByChar.get(charId);
    if (bal && bal.gained > 0) {
      pushShopLucci(world, charId, bal.lucci);
    }
  }

  // CCaptainComponent (gameMode === 12, sub_444D64 L69002): prefer the actual enemy slot that
  // defeated an opposing captain (if on the winning team), else highest-kill winning player (or 0xFFFFFFFF).
  if (!isDraw && room.gameMode === 12) {
    let killerSlot = 0xffffffff;
    const recorded = room.captainKillerSlot;
    if (recorded >= 0 && recorded < 8) {
      const recEntry = entries[recorded];
      if (recEntry && recEntry.kind !== 0 && recEntry.teamId === winTeam) {
        killerSlot = recorded;
      }
    }
    if (killerSlot === 0xffffffff) {
      let bestKills = 0;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!;
        if (e.kind === 1 && e.isWinner && (e.kills ?? 0) > bestKills) {
          bestKills = e.kills ?? 0;
          killerSlot = i;
        }
      }
    }
    for (const e of entries) {
      if (e.kind === 1) e.captainKillerSlot = killerSlot;
    }
  }

  // CStageClearComponent (gameMode === 14, sub_444DED L69034): aggregate human kill, NPC kill & wave clear score (u32).
  // Sum human kills across all active slots (including slots 8..9 on 10-slot ladder channels).
  const stScore = world.config.settlement;
  const stageClearScore =
    !isDraw && room.gameMode === 14
      ? Math.min(
          0xffffffff,
          activeSlots.reduce(
            (sum, sl) => sum + (sl.state === "player" ? Math.max(0, sl.kills) * stScore.stageClearKillScore : 0),
            0,
          ) +
            room.stageClearNpcKills.size * stScore.stageClearNpcScore +
            room.stageClearWave * stScore.stageClearWaveScore,
        )
      : 0;

  const res = PacketWriter.withOpcode(151, 3);
  writeGameResultForMode(
    res,
    room.gameMode,
    { winTeam: isDraw ? 0 : winTeam, isDraw, stageClearScore },
    entries,
  );
  broadcastRoom(world, room, res);
  world.metrics.matchesSettled++;
  world.logger.debug("match.settled", {
    channelId: room.channelId,
    roomId: room.roomId,
    gameMode: room.gameMode,
    reason,
    isDraw,
    winTeam,
    stageClearScore,
    players: settledCharIds.length,
  });

  // Schedule a single post-match S->C 185 probe (sub_5167AB -> client replies ONCE with C->S 146(u8 1))
  // so real CA.exe clients automatically transition past the result screen into S->C 156 waiting room,
  // followed by a hard fallback timer in case a stalled/malicious client withholds C->S 146.
  if (room.matchLoadTimer) {
    clearTimeout(room.matchLoadTimer);
    room.matchLoadTimer = undefined;
  }
  if (room.matchReturnTimer) {
    clearTimeout(room.matchReturnTimer);
  }
  if (room.matchForceReturnTimer) {
    clearTimeout(room.matchForceReturnTimer);
    room.matchForceReturnTimer = undefined;
  }
  const settledRoundId = room.roundId;
  const settledRoomKeyForLog = room.roomKey;
  room.matchReturnTimer = setTimeout(() => {
    room.matchReturnTimer = undefined;
    if (!room.isPlaying || !room.matchSettled || room.roundId !== settledRoundId) return;
    try {
      const probe = PacketWriter.withOpcode(185, 3);
      broadcastRoom(world, room, probe);
    } catch (err) {
      // The return probe is best-effort; the force-return timer below is the safety net that
      // still returns players to the prepare stage even when the probe broadcast fails.
      world.logger.warn("match_return_probe_failed", {
        roomId: room.roomId,
        roomKey: settledRoomKeyForLog,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    room.matchForceReturnTimer = setTimeout(() => {
      room.matchForceReturnTimer = undefined;
      try {
        if (!room.isPlaying || !room.matchSettled || room.roundId !== settledRoundId) return;
        for (const sl of room.slots) {
          if (sl.state === "player") sl.endAcked = true;
        }
        maybeFinishMatchReturn(world, room);
      } catch (err) {
        // Timer callbacks reach DB-backed settlement settlement paths; a failure here must not kill the process.
        world.logger.warn("match_force_return_failed", {
          roomId: room.roomId,
          roomKey: settledRoomKeyForLog,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }, world.config.matchForceReturnMs);
    room.matchForceReturnTimer.unref?.();
  }, world.config.matchReturnProbeMs);
  room.matchReturnTimer.unref?.();
  return true;
}

/** Return room to CPrepareStage (S->C 156) once every remaining human player has acked C->S 146. */
export function maybeFinishMatchReturn(world: WorldState, room: GameRoom): boolean {
  if (!room.isPlaying || !room.matchSettled) return false;
  const hasHuman = room.slots.some((sl) => sl.state === "player");
  if (!hasHuman) return false;
  const allAcked = room.slots.every((sl) => sl.state !== "player" || sl.endAcked);
  if (!allAcked) return false;

  world.clearRoomTimers(room);
  room.isPlaying = false;
  room.matchStarted = false;
  room.matchSettled = false;
  room.bombs.clear();
  room.syncObjects.clear();
  room.brokenBricks.clear();
  room.brokenBrickCount = 0;
  room.liveBoxMask = null;
  room.liveBoxGridRef = null;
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
  room.startDistinctTeams = 0;
  room.allReadySinceMs = undefined;
  room.hostWarnedAtMs = undefined;
  for (const sl of room.slots) {
    const occupied = sl.state === "player" || sl.state === "ai";
    sl.isCaptain = false;
    sl.kills = 0;
    sl.deaths = 0;
    sl.trapped = false;
    sl.lastKillerSlot = 0xff;
      sl.freeRescuesLeft = occupied ? world.config.economy.freeRescuesPerRound : 0;
    sl.alive = occupied;
    if (sl.state === "player") {
      sl.ready = false;
      sl.loaded = false;
      sl.endAcked = false;
    }
  }

  // S->C 156 (sub_51F7AE, NOT 158 which is CRabbitCatchComponent!): u8 roomOption (sub_62B5CA) + [if 10-slot: 3 slots]
  const w = PacketWriter.withOpcode(156, 3);
  w.u8(room.roomOption);
  if (isTenSlotChannel(room.channelType)) {
    const now = Date.now();
    const getGuildNameCached = world.db.createGuildNameLookup();
    for (let i = 0; i < 3; i++) {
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
        w.u8(1);
        w.raw(makeSlotState3(sl.state === "closed", sl.selectedChar, sl.teamId, false));
      } else {
        const inv = world.db.getEquippedInventory(sl.charId, now);
        w.u8(0);
        w.u32(sl.authKey);
        writeUserSummary(w, ch, getGuildNameCached(ch.guild_id), room.channelType);
        w.raw(makeSlotState3(false, sl.selectedChar, sl.teamId, false, sl.slotIdx === room.hostSlot));
        w.u8(sl.teamId);
        // HasFlag(13) TW=True
        w.str(ch.custom_title);
        w.u32(ch.title_style);
        writeSlotAccessory(w, buildSlotAccessoryFromInventory(inv, now));
      }
    }
  }

  for (const s of world.getRoomSessions(room)) {
    s.stage = "prepare";
    s.send(w);
  }
  // If a player vacated a clamped tail slot mid-match, tighten maxPlayers now that the room returned to waiting.
  syncBattleRoomMaxPlayers(world, room, false);
  broadcastRoomUpdate(world, room);
  return true;
}

/**
 * C->S 146 (sent solely by CGameStage::sub_5167AB on receipt of S->C 185, carrying `u8 1`):
 * Player acknowledges match end -> when all players ack, emit S->C 156 (sub_51F7AE -> stage 12/18).
 * CRITICAL: NEVER broadcast S->C 185 from here — sub_5167AB unconditionally sends C->S 146(u8 1),
 * so echoing S->C 185 causes an exponential 2^N infinite TCP packet storm!
 */
export function handleMatchEndAck(world: WorldState, session: ClientSession, r?: PacketReader): void {
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
  if (r && r.remaining >= 1) r.u8(); // CA.exe sub_5167AB writes u8(1)
  if (session.roomId === null) return;
  const room = world.getRoom(session.roomChannelId ?? session.channelId, session.roomId);
  if (!room || !room.isPlaying || !room.matchSettled) return;

  for (const sl of room.slots) {
    if (sl.session === session) sl.endAcked = true;
  }

  maybeFinishMatchReturn(world, room);
}

function getPlayingRoom(world: WorldState, session: ClientSession): GameRoom | null {
  if (session.roomId === null) return null;
  const room = world.getRoom(session.roomChannelId ?? session.channelId, session.roomId);
  if (!room || !room.isPlaying) return null;
  return room;
}

function broadcastRoom(world: WorldState, room: GameRoom, w: PacketWriter): void {
  for (const s of world.getRoomSessions(room)) {
    s.send(w);
  }
}
