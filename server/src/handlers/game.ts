/**
 * Phase 3: Active battle (CGameStage) packet handlers & authoritative round settlement.
 *
 * Every S->C opcode & field verified directly against CA.exe.c (TW v34):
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
 *   C->S 124  Throw dart       -> S->C 149 (sub_5198E5)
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
import type { GameRoom, WorldState } from "../state/world.ts";
import { broadcastRoomUpdate, syncBattleRoomMaxPlayers } from "./room.ts";

/** Broadcast S->C 137 when all remaining human players in `room` have finished loading. */
export function maybeEmitMatchStart(world: WorldState, room: GameRoom): boolean {
  if (!room.isPlaying || room.matchStarted || room.matchSettled) return false;
  const hasHuman = room.slots.some((sl) => sl.state === "player");
  if (!hasHuman) return false;
  const allLoaded = room.slots.every((sl) => sl.state !== "player" || sl.loaded);
  if (!allLoaded) return false;

  room.matchStarted = true;
  room.matchStartedAt = Date.now();
  world.metrics.matchesStarted++;
  if (room.matchLoadTimer) {
    clearTimeout(room.matchLoadTimer);
    room.matchLoadTimer = undefined;
  }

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
  room.matchTimeoutTimer = setTimeout(() => {
    room.matchTimeoutTimer = undefined;
    if (!room.isPlaying || room.matchSettled || room.roundId !== roundId) return;
    checkAndSettleMatch(world, room, { forceSingleSurvivor: true, reason: "timeout" });
  }, Math.max(5, room.timeLimitSec) * 1000 + 2000);
  room.matchTimeoutTimer.unref?.();
  return true;
}

/** C->S 130: Client finished loading map. When all players load, broadcast S->C 137! */
export function handleMapLoaded(world: WorldState, session: ClientSession): void {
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

/** Clamped non-negative elapsed match time in ms (protects u32 wire ticks from backward NTP clock skew & >49.7d wrap). */
function elapsedMatchMs(room: GameRoom): number {
  const diff = Date.now() - room.matchStartedAt;
  if (!Number.isFinite(diff) || diff <= 0) return 0;
  return Math.min(0xffff_ffff, Math.trunc(diff));
}

/** C->S 107: Place water bomb -> S->C 140 (sub_5186CA). */
export function handlePlaceBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 11) return;

  const mapSeq = r.u16();
  const ownerSlot = r.u8();
  if (!canControlSlot(room, session, ownerSlot)) return;
  const owner = room.slots[ownerSlot];
  if (!owner || !owner.alive) return;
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

  // Wrap within 1..0xFFFE: sub_50DFBD uses -1 (0xFFFF) as "unassigned serverBombId".
  const serverBombId = allocRoomObjId(room);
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

  // S->C 140 (sub_5186CA) exact fields
  const w = PacketWriter.withOpcode(140, 3);
  w.u16(mapSeq || room.mapSeq);
  w.u8(ownerSlot);
  w.u32(clientBombId);
  w.u32(serverBombId);
  w.u32(elapsedMatchMs(room));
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
  if (!room || room.matchSettled || r.remaining < 7) return;
  if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) return;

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

/**
 * C->S 109: Explode bomb (u16 serverBombId[, u8 tileX, u8 tileY, u16 param])
 * -> S->C 139 (sub_51791E -> sub_50DFBD -> sub_52D9BE):
 *    u8 cnt, cnt * (u16 serverBombId [*(bomb+144)], u8 action [0=explode + u32 a4, 1=land kicked bomb]).
 * Note: S->C 141 (sub_518882 -> sub_4394AA) cancels an unconfirmed bomb by clientBombId (*(bomb+316)), NOT explosion!
 */
export function handleExplodeBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 2) return;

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
    r.u8(); // tileX
    r.u8(); // tileY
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

/** Returns true when `session` owns at least one currently alive player slot in `room`. */
function hasAliveSessionSlot(room: GameRoom, session: ClientSession): boolean {
  return room.slots.some((sl) => sl.state === "player" && sl.session === session && sl.alive);
}

/** C->S 110: Push map block -> S->C 143 (sub_5188E5). */
export function handlePushBlock(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 6) return;

  const srcX = r.u8();
  const srcY = r.u8();
  const dstX = r.u8();
  const dstY = r.u8();
  const dir = r.u8();
  const slotIdx = r.u8();
  if (!canControlSlot(room, session, slotIdx) || !room.slots[slotIdx]?.alive) return;

  const w = PacketWriter.withOpcode(143, 3);
  w.u8(srcX);
  w.u8(srcY);
  w.u8(dstX);
  w.u8(dstY);
  w.u8(dir);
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

  const slotIdx = r.u8();
  if (!canControlSlot(room, session, slotIdx) || !room.slots[slotIdx]?.alive) return;
  const tileY = r.u8();
  const tileX = r.u8();
  const objIdx = r.u8();
  const itemId = r.u8();

  // Real CA.exe C->S 111 (L242258) writes trailing (u32 p1, u32 p2, u32 p3, str tag);
  // S->C 144 (sub_519D37) reads trailing (u8 rewardSlot, u8 rewardParam, u32 rewardVal) when itemKind is 97|99.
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
  } else if (r.remaining === 6) {
    extraReward = { slot: r.u8(), param: r.u8(), val: r.u32() };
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
  broadcastRoom(world, room, w);
}

/** C->S 112: Destroy dropped map item by explosion -> S->C 145 (sub_518971). */
export function handleDestroyItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;

  const slotIdx = r.u8();
  const tileX = r.u8();
  const tileY = r.u8();
  if (slotIdx >= room.slots.length) return;
  if (!canControlSlot(room, session, slotIdx) && !isRoomHost(room, session)) return;

  const w = PacketWriter.withOpcode(145, 3);
  w.u8(slotIdx);
  w.u8(tileX);
  w.u8(tileY);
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
  now = Date.now(),
): number {
  if (!Number.isInteger(itemId) || itemId <= 0 || !Number.isInteger(count) || count <= 0) return 0;
  const def = world.shopItemMap.get(itemId);
  if (def && (def.category !== 1 || def.role !== undefined)) return 0;
  if (accountId !== undefined && !world.allowWriteBurst(accountId)) return -1;
  return world.db.db.transaction((): number => {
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
      if (victim.state === "player" && shopCnt > 0 && shopItemId > 0) {
        const ownerAccId = resolveSlotAccountId(victim, session);
        const taken = consumeBattleConsumable(world, victim.charId, shopItemId, shopCnt, freeCnt === 0, ownerAccId);
        if (taken < 0 || (freeCnt === 0 && taken < shopCnt)) return;
      }
      relay.u8(freeCnt);
      relay.u8(itemSlot);
      relay.u8(shopCnt);
      break;
    }
    case 8:
      if (!isHost && (!isVictim || !victim.alive)) return;
      relay.u8(r.remaining >= 1 ? r.u8() : 0);
      relay.u8(r.remaining >= 1 ? r.u8() : 0);
      relay.u8(r.remaining >= 1 ? r.u8() : 0);
      break;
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
      const dropCnt = r.remaining >= 1 ? Math.min(r.u8(), Math.floor(r.remaining / 3)) : 0;
      relay.u8(killerSlot);
      relay.u8(dropCnt);
      for (let i = 0; i < dropCnt; i++) {
        relay.u8(r.u8());
        relay.u8(r.u8());
        relay.u8(r.u8());
      }
      if (room.gameMode === 16 || r.remaining >= 1) {
        const aiCnt = r.remaining >= 1 ? Math.min(r.u8(), Math.floor(r.remaining / 5)) : 0;
        relay.u8(aiCnt);
        for (let i = 0; i < aiCnt; i++) {
          relay.u8(r.u8());
          relay.u16(r.u16());
          relay.u16(r.u16());
        }
      }
      break;
    }
    case 5: {
      if (!isHost && (!isVictim || !victim.alive)) return;
      const cnt = r.remaining >= 1 ? Math.min(r.u8(), Math.floor(r.remaining / 5)) : 0;
      relay.u8(cnt);
      for (let i = 0; i < cnt; i++) {
        relay.u8(r.u8());
        relay.u16(r.u16());
        relay.u16(r.u16());
      }
      break;
    }
    case 11: {
      // CA.exe.c:81402 (C->S) & L254132/L254165 (S->C LABEL_65): CGOCoupleNeedleEffect sends & reads u8 partnerSlot + u32 itemId
      // from the local player's own client & inventory (block host draining guest needles & dead-player activation).
      if (!canControlSlot(room, session, slotIdx) || !victim.alive) return;
      const partnerSlot = r.remaining >= 1 ? r.u8() : 0xff;
      const itemId = r.remaining >= 4 ? r.u32() : 0;
      if (victim.state === "player" && itemId > 0) {
        const ownerAccId = resolveSlotAccountId(victim, session);
        const taken = consumeBattleConsumable(world, victim.charId, itemId, 1, true, ownerAccId);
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
        if (victim.state === "player" && shopCnt > 0 && itemId > 0) {
          const ownerAccId = resolveSlotAccountId(victim, session);
          taken = consumeBattleConsumable(world, victim.charId, itemId, shopCnt, freeCnt === 0, ownerAccId);
          if (taken < 0 || (freeCnt === 0 && taken < shopCnt)) return;
        }
        const deductClient = shopCnt > 0 && itemId > 0 && (victim.state !== "player" || taken > 0);
        relay.u8(deductClient ? 1 : 0);
        if (deductClient) {
          relay.u32(itemId);
        }
      } else {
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
        killer.kills++;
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

/** C->S 124: Throw dart / projectile -> S->C 149 (sub_5198E5). */
export function handleThrowDart(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;
  if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) return;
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
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 5) return;
  const mapSeq = r.u16();
  const mapCode = r.u16();
  const cnt = Math.min(r.u8(), Math.floor(r.remaining / 3));
  const w = PacketWriter.withOpcode(172, 3);
  w.u16(mapSeq);
  w.u16(mapCode);
  w.u8(Math.max(0, room.hostSlot));
  w.u32(elapsedMatchMs(room));
  w.u8(cnt);
  for (let i = 0; i < cnt; i++) {
    const itemId = r.u8();
    const tileY = r.u8();
    const tileX = r.u8();
    const objId = (allocRoomObjId(room) & 0xff) || 1;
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
  if (!room || room.matchSettled || r.remaining < 6) return;
  if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) return;
  const w = PacketWriter.withOpcode(174, 3);
  for (let i = 0; i < 6; i++) w.u8(r.u8());
  broadcastRoom(world, room, w);
}

/** C->S 138: CNetSyncMan object event relay -> S->C 180 (sub_5FD97C). */
export function handleNetSyncEvent(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 6) return;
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
  const slotIdx = r.u8();
  const sl = room.slots[slotIdx];
  if (!sl || (sl.state !== "player" && sl.state !== "ai")) return;
  const isHost = room.slots[room.hostSlot]?.session === session;
  if (!canControlSlot(room, session, slotIdx) && !isHost) return;
  // Non-host callers may only respawn when actually dead in respawn-capable modes
  // (Kart mode=1 and Survival CSurvivalComponent mode=10); prevents free bubble escape (trapped=false)
  // in single-life and respawn modes alike as well as alive S->C 155 spam.
  if (!isHost && (sl.alive || (room.gameMode !== 1 && room.gameMode !== 10))) return;
  sl.alive = true;
  sl.trapped = false;
  const w = PacketWriter.withOpcode(155, 3);
  w.u8(0xff); // killerSlot (0xff = none / self respawn; sub_540C4B skips > 7)
  w.u8(slotIdx); // victimSlot
  w.u8(0); // killerScore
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
  if (room.gameMode === 13 && subType === 3 && param >= 0 && param < 8) {
    const nextHolder = room.slots[param];
    if (
      nextHolder &&
      (nextHolder.state === "player" || nextHolder.state === "ai") &&
      nextHolder.alive &&
      (isHost ||
        room.timebombHolderSlot === -1 ||
        canControlSlot(room, session, room.timebombHolderSlot) ||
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
  const p1 = r.u16();
  const p2 = r.u16();
  const cnt = Math.min(512, r.u16(), Math.floor(r.remaining / 2));
  for (let i = 0; i < cnt; i++) {
    r.u8();
    r.u8();
  }
  const w = PacketWriter.withOpcode(154, 3);
  w.u16(p1);
  w.u16(p2);
  w.u8(0); // groupCnt (each group would carry u8 subCnt, u16 itemType, subCnt*(u16 objId, u8 y, u8 x))
  broadcastRoom(world, room, w);
}

/**
 * C->S 115: Host NPC state change: u16 npcId, u16 newState
 * -> S->C 179 (CNetSyncMan::sub_5FD97C: u16 objId, u8 state, 3 B exact).
 */
export function handleNpcStateChange(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 4) return;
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
        const subType = r.u16();
        if (subType === 6 && r.remaining >= 4) {
          r.u16();
          r.u16();
        } else if (r.remaining >= 4) {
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
 *     6 (sub_554DB5): u8 1, u8 x, u8 y (missile)
 * Does NOT emit S->C 180 (which destroys the live CSyncGameObject via sub_5FCBA1).
 */
export function handleMonsterAction(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;
  r.u16(); // objId
  const subCmd = r.u8();
  if (subCmd === 1 && r.remaining >= 4) {
    r.raw(4);
  } else if ((subCmd === 2 || subCmd === 4 || subCmd === 6) && r.remaining >= 3) {
    r.raw(3);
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
  const subType = r.u16();
  if (subType === 0 && r.remaining >= 14) {
    // CGORabbit::sub_55CC9E (L311321): u16 flag (1), u32 npcId, u32 catcherSlot (0..7 or 0xFFFFFFFF expired), u16 tileX, u16 tileY
    const flag = r.u16();
    const npcId = r.u32();
    const catcherSlot = r.u32();
    r.u16();
    r.u16();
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
 * C->S 121 (sub_512458): Interactive tile trigger: u8 type, [if 0: u16 p1, u16 p2, u8 p3, u16 p4]
 * -> S->C 148 (sub_5177BC: exact matching layout, 8 B when type===0).
 */
export function handleInteractiveTile(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 1) return;
  if (!isRoomHost(room, session) && !hasAliveSessionSlot(room, session)) return;
  const type = r.u8();
  const w = PacketWriter.withOpcode(148, 3);
  w.u8(type);
  if (type === 0) {
    if (r.remaining < 7) return;
    w.u16(r.u16());
    w.u16(r.u16());
    w.u8(r.u8());
    w.u16(r.u16());
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 122 (sub_518CAA): Block damage / tile state: 4*u8
 * -> S->C 184 (sub_51BC2E: u8 slot, u8 state, u8 x, u8 y, 4 B exact).
 */
export function handleBlockDamage(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
  const slot = r.u8();
  const sl = room.slots[slot];
  if (!sl) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && (!canControlSlot(room, session, slot) || !sl.alive)) return;
  const w = PacketWriter.withOpcode(184, 3);
  w.u8(slot);
  w.u8(r.u8());
  w.u8(r.u8());
  w.u8(r.u8());
  broadcastRoom(world, room, w);
}

/**
 * C->S 126 (sub_51A70F): Portal / mechanism tile trigger: u8 x, u8 y, u8 slot, u8 flag
 * -> S->C 184 (sub_51BC2E: u8 slot, u8 flag, u8 x, u8 y, 4 B exact).
 */
export function handlePortalTrigger(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
  const x = r.u8();
  const y = r.u8();
  const slot = r.u8();
  const flag = r.u8();
  const sl = room.slots[slot];
  if (!sl) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && (!canControlSlot(room, session, slot) || !sl.alive)) return;
  const w = PacketWriter.withOpcode(184, 3);
  w.u8(slot);
  w.u8(flag);
  w.u8(x);
  w.u8(y);
  broadcastRoom(world, room, w);
}

/**
 * C->S 127 (sub_52011D / sub_548BF5): NPC death / mount dismount: u8 npcSlot
 * -> S->C 160 (sub_51A12A: u8 npcSlot, 1 B exact).
 */
export function handleNpcDeath(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 1) return;
  const w = PacketWriter.withOpcode(160, 3);
  w.u8(r.u8());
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
  const stageVal = r.u8();
  if (
    isRoomHost(room, session) &&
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
 * C->S 129 (sub_450204 / sub_453DDB): Combo / action step: u8 slot, u8 actionId, u8 nextStep
 * -> S->C 157 (sub_517974: u8 slot, u8 actionId, u8 nextStep, 3 B exact).
 */
export function handleComboAction(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;
  const slot = r.u8();
  const sl = room.slots[slot];
  if (!sl) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && (!canControlSlot(room, session, slot) || !sl.alive)) return;
  const w = PacketWriter.withOpcode(157, 3);
  w.u8(slot);
  w.u8(r.u8());
  w.u8(r.u8());
  broadcastRoom(world, room, w);
}

/**
 * C->S 131 (with payload): StageClear wave start
 * -> S->C 171 (sub_5209CD L255089..255114: u32 seed, u32 timeLimitSec, u32 tickMs, u8 flag — 13 B exact).
 */
export function handleStageClearWaveStart(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session)) return;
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
 * C->S 133 (sub_51D530): Host bonus reward scatter: u8 cnt, u16 a5, u16 a4, u8 a2, u16 a9, cnt*(u8 y, u8 x)
 * -> S->C 176 (sub_51ACB4: u32 a, u32 b, u8 f, u8 cnt, cnt*(u8 y, u8 x)).
 */
export function handleBonusRewardDrop(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || !isRoomHost(room, session) || r.remaining < 8) return;
  const rawCnt = r.u8();
  const a5 = r.u16();
  const a4 = r.u16();
  const a2 = r.u8();
  const a9 = r.u16();
  const cnt = Math.min(rawCnt, Math.floor(r.remaining / 2));
  const w = PacketWriter.withOpcode(176, 3);
  w.u32(((a5 << 16) | a4) >>> 0);
  w.u32(a9);
  w.u8(a2);
  w.u8(cnt);
  for (let i = 0; i < cnt; i++) {
    w.u8(r.u8()); // tileY
    w.u8(r.u8()); // tileX
  }
  broadcastRoom(world, room, w);
}

const MAX_BULA_TILES = 1024;

function recordBulaTile(room: GameRoom, slotIdx: number, x: number, y: number): void {
  if (room.gameMode !== 2) return;
  const owner = room.slots[slotIdx];
  if (!owner || (owner.state !== "player" && owner.state !== "ai")) return;
  const key = ((y & 0xff) << 8) | (x & 0xff);
  if (room.bulaTiles.has(key) || room.bulaTiles.size < MAX_BULA_TILES) {
    room.bulaTiles.set(key, owner.teamId);
  }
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
 * C->S 139 (sub_514BC6): Paint / Bula tile report: u8 slotIdx, u8 cnt, cnt*(u8 x, u8 y)
 * -> S->C 181 (CBulaComponent::sub_5310DF: u8 cnt, cnt*(u8 x, u8 y, u8 slotIdx)).
 */
export function handlePaintTiles(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 2) return;
  const slotIdx = r.u8();
  if (!canControlSlot(room, session, slotIdx) && !isRoomHost(room, session)) return;
  if (!room.slots[slotIdx]?.alive) return;
  const cnt = Math.min(r.u8(), Math.floor(r.remaining / 2));
  const w = PacketWriter.withOpcode(181, 3);
  w.u8(cnt);
  for (let i = 0; i < cnt; i++) {
    const tx = r.u8(); // tileX
    const ty = r.u8(); // tileY
    recordBulaTile(room, slotIdx, tx, ty);
    w.u8(tx);
    w.u8(ty);
    w.u8(slotIdx);
  }
  broadcastRoom(world, room, w);
}

/**
 * C->S 140 (sub_533807): Territory capture & item spawn:
 *   u8 slot, u8 tileCnt, tileCnt*(u8 y, u8 x), u8 objCnt, objCnt*(u8 type, u8 x, u8 y)
 * -> S->C 182 (CBulaComponent::sub_531842):
 *   u8 slot, u8 tileCnt, tileCnt*(u8 y, u8 x), u8 scorePerTile(1),
 *   u8 objCnt, objCnt*(u8 objId, u8 type, u8 x, u8 y).
 */
export function handleTerritoryCapture(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 2) return;
  const slot = r.u8();
  if (!canControlSlot(room, session, slot) && !isRoomHost(room, session)) return;
  if (!room.slots[slot]?.alive) return;
  const tileCnt = Math.min(r.u8(), Math.floor(r.remaining / 2));
  const tiles: Array<[number, number]> = [];
  for (let i = 0; i < tileCnt; i++) {
    const ty = r.u8();
    const tx = r.u8();
    recordBulaTile(room, slot, tx, ty);
    tiles.push([ty, tx]);
  }
  const objCnt = r.remaining >= 1 ? Math.min(r.u8(), Math.floor(r.remaining / 3)) : 0;
  const objs: Array<[number, number, number]> = [];
  for (let i = 0; i < objCnt; i++) {
    objs.push([r.u8(), r.u8(), r.u8()]); // type, x, y
  }
  const w = PacketWriter.withOpcode(182, 3);
  w.u8(slot);
  w.u8(tiles.length);
  for (const [ty, tx] of tiles) {
    w.u8(ty);
    w.u8(tx);
  }
  w.u8(1); // scorePerTile (sub_531842 L36: v6 = tileCnt * R_u8)
  w.u8(objs.length);
  for (const [type, ox, oy] of objs) {
    const objId = (allocRoomObjId(room) & 0xff) || 1;
    w.u8(objId);
    w.u8(type);
    w.u8(ox);
    w.u8(oy);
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
 * C->S 143 (sub_511E5D): Player special interact cache: u8 slot, u8 p1, u8 p2, u8 p3
 * -> S->C 183 (sub_517F13: 4*u8 exact).
 */
export function handlePlayerSpecialInteract(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
  const slot = r.u8();
  const sl = room.slots[slot];
  if (!sl) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && (!canControlSlot(room, session, slot) || !sl.alive)) return;
  const w = PacketWriter.withOpcode(183, 3);
  w.u8(slot);
  w.u8(r.u8());
  w.u8(r.u8());
  w.u8(r.u8());
  broadcastRoom(world, room, w);
}

/**
 * C->S 154: AI Battle / block batch event: u16 slot, u16 subType, [if subType===4: u16 cnt, cnt*(3*u16)]
 * -> S->C 278 (sub_523AB4: exact matching layout).
 */
export function handleBattleSyncGeneric(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 4) return;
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
  r.u16(); // objId (stripped in S->C 270)
  const tileX = r.u8();
  const tileY = r.u8();
  const type = r.u8();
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
  const sl = room.slots[slotIdx];
  if (!sl) return;
  const isHost = isRoomHost(room, session);
  if (!isHost && (!canControlSlot(room, session, slotIdx) || !sl.alive)) return;
  const paramA = r.u16();
  const paramB = r.u16();
  const w = PacketWriter.withOpcode(279, 3);
  w.u8(slotIdx);
  w.u8(1); // ok != 0
  w.u16(paramA);
  w.u16(paramB);
  w.u32(0); // itemId
  w.u32(0); // qty
  w.u32(0); // days
  w.str(""); // itemName
  broadcastRoom(world, room, w);
}

/**
 * C->S 134 (CGOTileStaticLucci::sub_546DFF): u8 kind, u32 lucciA, u32 lucciB, cnt*(u8 tileY, u8 tileX)
 * -> S->C 173 (sub_51788F): u8 brickId, u8 kind, u32 lucciA, u32 lucciB, u8 tileY, u8 tileX (12 B fixed)
 *    + persist +10 Lucci reward.
 */
export function handlePickLucciBrick(world: WorldState, session: ClientSession, r: PacketReader): void {
  const room = getPlayingRoom(world, session);
  if (!room || room.matchSettled || r.remaining < 3) return;
  const kind = r.u8();
  const lucciA = r.remaining >= 4 ? r.u32() : 0;
  const lucciB = r.remaining >= 4 ? r.u32() : 0;
  const tileY = r.remaining >= 1 ? r.u8() : 0;
  const tileX = r.remaining >= 1 ? r.u8() : 0;
  if (tileX >= 32 || tileY >= 32) return;
  const brickKey = ((tileY & 0xff) << 8) | (tileX & 0xff);
  const maxBrickRewards = world.config.economy.maxBrickRewardsPerRound;
  const p = session.primary;
  const hasAliveSlot = room.slots.some((sl) => sl.state === "player" && sl.session === session && sl.alive);
  if (p && hasAliveSlot && !room.brokenBricks.has(brickKey) && room.brokenBricks.size < maxBrickRewards) {
    room.brokenBricks.add(brickKey);
    const brickReward = Math.min(
      0xffffffff,
      Math.max(0, Math.round(world.config.economy.lucciBrickReward * world.config.economy.lucciRate)),
    );
    if (brickReward > 0) {
      p.character.lucci = world.db.adjustLucci(p.character.id, brickReward);
      world.syncCharacterCache(p.character.id);
      pushShopLucci(world, p.character.id, p.character.lucci);
    }
  }
  const brickId = (allocRoomObjId(room) & 0xff) || 1;
  const w = PacketWriter.withOpcode(173, 3);
  w.u8(brickId);
  w.u8(kind);
  w.u32(lucciA);
  w.u32(lucciB);
  w.u8(tileY);
  w.u8(tileX);
  broadcastRoom(world, room, w);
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
  } else if (isTimeout && (aliveTeams.size !== 1 || activeSlots.length <= 1)) {
    const activeTeams = new Set(activeSlots.map((s) => s.teamId));
    let timeoutWinner: number | null = null;
    if (activeSlots.length > 1 && activeTeams.size > 1) {
      if (room.gameMode === 2 && room.bulaTiles.size > 0) {
        // CBulaComponent (mode=2): team owning strictly more painted/captured tiles wins on timeout.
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
      } else if (room.gameMode === 13 && room.timebombHolderSlot >= 0 && room.timebombHolderSlot < 8) {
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
    }
    if (timeoutWinner !== null) {
      isDraw = false;
      winTeam = timeoutWinner;
    } else {
      // Classic BnB timeout with >= 2 surviving teams (or tied scores / solo AFK timeout) ends in a draw
      // without wiping actual `sl.alive` flags on survivors.
      isDraw = true;
      winTeam = 0xff;
    }
  } else {
    isDraw = aliveTeams.size === 0;
    winTeam = isDraw ? 0xff : ([...aliveTeams][0] ?? 0);
  }
  // Anti-suicide/AFK-farm: a solo single-player room dying or timing out into a draw earns 0 EXP/Lucci.
  const isSoloSuicide = activeSlots.length <= 1 && isDraw;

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
    // Award couple points (and monotonic ring_level 1..6 auto-upgrade) once per married pair finishing on the same team.
    const creditedCoupleIds = new Set<number>();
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
  const stScore = world.config.settlement;
  const stageClearScore =
    !isDraw && room.gameMode === 14
      ? Math.min(
          0xffffffff,
          entries.reduce((sum, e) => sum + (e.kind === 1 ? (e.kills ?? 0) * stScore.stageClearKillScore : 0), 0) +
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
  room.matchReturnTimer = setTimeout(() => {
    room.matchReturnTimer = undefined;
    if (!room.isPlaying || !room.matchSettled || room.roundId !== settledRoundId) return;
    const probe = PacketWriter.withOpcode(185, 3);
    broadcastRoom(world, room, probe);
    room.matchForceReturnTimer = setTimeout(() => {
      room.matchForceReturnTimer = undefined;
      if (!room.isPlaying || !room.matchSettled || room.roundId !== settledRoundId) return;
      for (const sl of room.slots) {
        if (sl.state === "player") sl.endAcked = true;
      }
      maybeFinishMatchReturn(world, room);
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
  room.captainTeamsAssigned = 0;
  room.captainKillerSlot = 0xffffffff;
  room.stageClearWave = 0;
  room.stageClearNpcKills.clear();
  room.bulaTiles.clear();
  room.caughtRabbits.clear();
  room.rabbitSlotScores.clear();
  room.rabbitTeamScores.clear();
  room.timebombHolderSlot = -1;
  room.allReadySinceMs = undefined;
  room.hostWarnedAtMs = undefined;
  for (const sl of room.slots) {
    sl.isCaptain = false;
    sl.kills = 0;
    sl.deaths = 0;
    sl.trapped = false;
    sl.alive = sl.state === "player" || sl.state === "ai";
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
