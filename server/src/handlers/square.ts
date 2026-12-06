/**
 * Phase 4: Square (Secret Garden, CSquareStage, port 3842) handlers.
 *
 * Every emitted S->C opcode & layout audited directly against CA.exe.c (TW v34):
 *   S->C 327 (sub_5EACED): str mapName, str bgmName, u32 globalState (map enter)
 *   S->C 328 (sub_5F08BF): u16 cnt, cnt * SquarePlayer (full player list snapshot!)
 *   S->C 330 (sub_5F0878): SquarePlayer (single player join broadcast — swapped vs 328!)
 *   S->C 331 (sub_5EAE0D): u16 slotIdx (single player leave broadcast!)
 *   S->C 332 (sub_5E9763): u16 cnt, cnt * raw(8) (batch movement sync!)
 *   S->C 333 (sub_5E9803): u16 slotIdx, u8 actionId, u16 itemId, u8 hasExtra
 *   S->C 334 (sub_5EB1A0): u16 slotIdx, u8 state
 *   S->C 339 (sub_5E8705): u16 cnt, cnt * (u16 objId, u8 flag, [if flag==0: u32 bombId])
 *   S->C 340 (sub_5E8DB5): u16 slot, u32 cliId, u32 srvId, u32 tickMs, u8 x, u8 y, u8 style, u8 flags, [if &0x20: 3*u8], u16 seq, u16 0, u8 0
 *   S->C 341 (sub_5E98A9): u16 slot, u8 x, u8 y, u8 objId, u8 itemId, [if type 97|99: u8, u8, u32]
 *   S->C 343 (sub_5E9DC0): u16 chainCnt, chainCnt * (u32 id, u8 x, u8 y, u16 linkCnt, linkCnt*u8 dir, u8 state [, if 2: u32 tick]) — clears DominoNotInit!
 *   S->C 344 (sub_5EB304): u8 code (0=ok, 1=DominoInvalid, 3=DominoAlreadyIgnite, 4=DominoFull) — start chain error
 *   S->C 345 (sub_5EB4DE): u8 code (0=ok, 1=DominoInvalid, 3=DominoAlreadyIgnite, 4=DominoFull) — extend chain error
 *   S->C 346 (sub_5E87C8): u32 dominoId, u8 startX, u8 startY (new domino chain)
 *   S->C 347 (sub_5E8B8B): u16 slot, u32 dominoId, u8 dir (0..3 per dword_8C81BC: 0=left, 1=up, 2=right, 3=down)
 *   S->C 350 (sub_5EF20B): u16 challengerSlot (PK challenge invite)
 *   S->C 351 (sub_5EEA6F): u16 responderSlot, u8 code (0=accept, 1=invalidRes, 2=invalidReq, 3=reject, 4=ignore)
 *   S->C 352 (sub_5EC6B5): u16 roomId, u32 roomKey (PK match start / redirect)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import { buildSlotAccessoryFromInventory, isExchangeChannel, writeSquarePlayer } from "../codec/structs.ts";
import { MAX_RX_PACKET_LEN } from "../crypto/framing.ts";
import type { ClientSession } from "../net/session.ts";
import type { DominoState, SquarePlayerState, WorldState } from "../state/world.ts";

const SQUARE_BOMB_FUSE_MS = 2_500;
const MAX_SQUARE_BOMBS = 256;
const MAX_SQUARE_BOMBS_PER_PLAYER = 16;
const MAX_DOMINO_CHAINS_PER_PLAYER = 8;
export const DOMINO_IGNITED_TTL_MS = 10_000;

/** Remove toppled (`state === 2`) domino chains whose wall-clock `ignitedAtMs` TTL has elapsed. */
export function pruneExpiredDominoes(world: WorldState, now = Date.now()): number {
  let removed = 0;
  for (const [id, chain] of world.squareDominoes) {
    if (chain.state === 2 && chain.ignitedAtMs !== undefined && chain.ignitedAtMs > 0) {
      if (chain.ignitedAtMs > now) {
        chain.ignitedAtMs = now;
      } else if (now - chain.ignitedAtMs >= DOMINO_IGNITED_TTL_MS) {
        world.squareDominoes.delete(id);
        removed++;
      }
    }
  }
  return removed;
}
// Square room shortcut cooldown is read dynamically from `world.config.rateLimits.squareRoomCooldownMs`.

/** Resolve the preferred real battle channel for a Square session (restoring pre-Square battle channel if valid). */
function resolveSquareTargetChannel(world: WorldState, session: ClientSession) {
  const p = session.primary;
  const tok = p ? world.authTokens.get(p.authKey) : undefined;
  const prev = tok?.previousChannelId ? world.getChannel(tok.previousChannelId) : undefined;
  if (prev && !prev.isSquare && !isExchangeChannel(prev.channelType)) return prev;
  // Never fall back to a Square or Exchange channel: both callers allocate `kind: "battle"` rooms.
  return world.config.channels.find((c) => !c.isSquare && !isExchangeChannel(c.channelType));
}

/** Restore players' authToken targetChannelId to a concrete battle channel before leaving Square. */
function setTokensTargetChannel(world: WorldState, session: ClientSession, channelId: number, channelType: number): void {
  for (const pl of session.players) {
    const tok = world.authTokens.get(pl.authKey);
    if (tok) {
      tok.targetChannelId = channelId;
      tok.targetChannelType = channelType;
    }
  }
}

/** Enter Square after C->S 6 session auth on port 3842. */
export function sendSquareBootstrap(world: WorldState, session: ClientSession): void {
  const p = session.primary;
  if (!p) return;

  // Guard against double C->S 6 leaking a ghost slot in world.squarePlayers.
  if (session.squareSlot >= 0) {
    leaveSquare(world, session);
  }

  const slotIdx = world.allocateSquareSlot();
  if (slotIdx < 0) {
    session.close();
    return;
  }

  const sp: SquarePlayerState = {
    slotIdx,
    session,
    authKey: p.authKey,
    charId: p.character.id,
    selectedChar: p.character.char_id,
    teamOrColor: slotIdx % 8,
    x: 320,
    y: 240,
    dir: 0,
    state: 0,
  };
  world.squarePlayers.set(slotIdx, sp);
  session.squareSlot = slotIdx;
  session.stage = "square";

  // S->C 327 (sub_5EACED): str mapName ("Map/Square01"), str themeName ("Theme/Square"), u32 serverTickMs
  const p327 = PacketWriter.withOpcode(327, 3);
  p327.str("Square01");
  p327.str("Square");
  p327.u32((world.squareGlobalState || Date.now()) >>> 0);
  session.send(p327);

  // Notify existing square players about the new player via S->C 330 (sub_5F0878)
  const joinPkt = buildSquarePlayerPacket(world, 330, sp);
  if (joinPkt) {
    for (const other of world.squarePlayers.values()) {
      if (other.slotIdx !== slotIdx && !other.session.closed) other.session.send(joinPkt);
    }
  }
}

/** C->S 366: Full snapshot of players currently in Square -> S->C 328 (sub_5F08BF: u16 cnt, SquarePlayer[]). */
export function handleSquareSyncRequest(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary || session.squareSlot < 0) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const now = Date.now();
  const getGuildNameCached = world.db.createGuildNameLookup();
  const entries: Array<{
    sp: SquarePlayerState;
    ch: NonNullable<ReturnType<WorldState["db"]["getCharacterById"]>>;
    guildName: string;
    accessory: ReturnType<typeof buildSlotAccessoryFromInventory>;
  }> = [];
  let estBytes = 16;
  for (const sp of world.squarePlayers.values()) {
    if (sp.session.closed) continue;
    const ch =
      sp.session.players.find((pl) => pl.character.id === sp.charId)?.character ??
      world.db.getCharacterById(sp.charId);
    if (!ch) continue;
    const guildName = getGuildNameCached(ch.guild_id);
    const inv = world.db.getEquippedInventory(sp.charId, now);
    const accessory = buildSlotAccessoryFromInventory(inv, now);
    // Conservative upper bound: fixed fields (~92 B) + 2 B/UTF-16 char CP950 worst-case + 12 B per equipped item.
    const est =
      180 +
      (ch.nickname.length + guildName.length + ch.custom_title.length) * 2 +
      (accessory.equips?.length ?? 0) * 12;
    if (estBytes + est > MAX_RX_PACKET_LEN - 512) break;
    entries.push({ sp, ch, guildName, accessory });
    estBytes += est;
  }
  const w = PacketWriter.withOpcode(328, 3);
  w.u16(entries.length);
  for (const { sp, ch, guildName, accessory } of entries) {
    writeSquarePlayer(w, {
      slotIdx: sp.slotIdx,
      authKey: sp.authKey,
      character: ch,
      guildName,
      channelType: session.channelType,
      charId: sp.selectedChar,
      teamOrColor: sp.teamOrColor,
      x: sp.x,
      y: sp.y,
      dir: sp.dir,
      accessory,
    });
  }
  session.send(w);
  // Immediately initialize CDominoManager (`*(this+2) = 1` via sub_5F5A20) so clients never hit DominoNotInit
  sendSquareDominoSnapshot(world, session);
}

/**
 * C->S 367 (sent at the end of CSquareStage::sub_5F08BF after S->C 328): Square map ready ack.
 * Re-sends the idempotent S->C 343 domino board snapshot (sub_5E9DC0) without triggering any client reply.
 */
export function handleSquareReady(world: WorldState, session: ClientSession): void {
  if (session.squareSlot < 0) return;
  if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  sendSquareDominoSnapshot(world, session);
}

/**
 * Emit S->C 343 (sub_5E9DC0 -> CDominoManager::sub_5F5A20) full domino board snapshot.
 * Layout: u16 chainCnt, per chain: u32 id, u8 startX, u8 startY, u16 linkCnt, linkCnt*u8 dir, u8 state [if 2: u32 igniteTick].
 */
export function sendSquareDominoSnapshot(world: WorldState, session: ClientSession): void {
  pruneExpiredDominoes(world);
  const fitted: DominoState[] = [];
  let usedBytes = 4; // opcode (2) + chainCnt (2)
  for (const ch of world.squareDominoes.values()) {
    const chainBytes = 9 + ch.dirs.length + (ch.state === 2 ? 4 : 0);
    if (usedBytes + chainBytes > MAX_RX_PACKET_LEN - 256 || fitted.length >= 0xffff) break;
    fitted.push(ch);
    usedBytes += chainBytes;
  }
  const w = PacketWriter.withOpcode(343, 3);
  w.u16(fitted.length);
  for (const ch of fitted) {
    w.u32(ch.id >>> 0);
    w.u8(ch.startX & 0xff);
    w.u8(ch.startY & 0xff);
    w.u16(ch.dirs.length);
    for (const d of ch.dirs) w.u8(d & 0xff);
    w.u8(ch.state & 0xff);
    if (ch.state === 2) w.u32(ch.igniteTick >>> 0);
  }
  session.send(w);
}

/** C->S 368 / socket disconnect: remove player from Square and broadcast S->C 331 (sub_5EAE0D). */
export function leaveSquare(world: WorldState, session: ClientSession): void {
  if (session.squareSlot < 0) return;
  const slotIdx = session.squareSlot;
  session.squareSlot = -1;
  session.pendingPkChallenges.clear();
  world.squarePlayers.delete(slotIdx);
  for (const other of world.squarePlayers.values()) {
    other.session.pendingPkChallenges.delete(slotIdx);
  }
  // Detach in-flight bomb ownership so a new player assigned the recycled slotIdx isn't quota-blocked.
  for (const [bombId, ownerSlot] of world.squareBombOwnerById) {
    if (ownerSlot === slotIdx) world.squareBombOwnerById.delete(bombId);
  }

  if (world.squarePlayers.size === 0) {
    world.squareDominoes.clear();
    world.clearSquareBombTimers();
  }

  const w = PacketWriter.withOpcode(331, 3);
  w.u16(slotIdx);
  broadcastSquare(world, w);
}

/** C->S 372: Square movement sync (raw 8B) -> S->C 332 (sub_5E9763: u16 cnt=1, raw(8)). */
export function handleSquareMove(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.roomId !== null) return;
  const sp = world.squarePlayers.get(session.squareSlot);
  if (!sp || r.remaining < 8) return;
  const raw8 = Uint8Array.from(r.raw(8));
  const dv = new DataView(raw8.buffer, raw8.byteOffset, 8);
  // Overwrite low u16 slot index with authoritative session.squareSlot to block movement spoofing.
  dv.setUint16(0, session.squareSlot & 0xffff, true);
  const w0 = dv.getUint32(0, true);
  const w1 = dv.getUint32(4, true);
  sp.x = (w0 >>> 16) & 0xffff;
  sp.y = w1 & 0xffff;
  sp.dir = (w1 >>> 16) & 0xff;

  const w = PacketWriter.withOpcode(332, 3);
  w.u16(1); // batch count = 1
  w.raw(raw8);
  broadcastSquare(world, w, session);
}

/**
 * C->S 369 (CSquareMsgCache::sub_5E8199): u16 slotIdx, u32 clientBombId, u8 tileX, u8 tileY, u8 bombStyle, u8 flagsAndPower
 * -> S->C 340 (sub_5E8DB5): u16 slot, u32 clientBombId, u32 serverBombId, u32 serverTickMs,
 *    u8 x, u8 y, u8 style, u8 flags, [if (flags & 0x20): u8 srcX, u8 srcY, u8 dir], u16 seq, u16 0, u8 extraKind(0).
 */
export function handleSquareBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || r.remaining < 10) return;
  if (world.squareBombTimers.size >= MAX_SQUARE_BOMBS) return;
  r.u16(); // client slotIdx (use authoritative session.squareSlot to block spoofing)
  const slotIdx = session.squareSlot;
  let ownedBombs = 0;
  for (const owner of world.squareBombOwnerById.values()) {
    if (owner === slotIdx && ++ownedBombs >= MAX_SQUARE_BOMBS_PER_PLAYER) return;
  }
  const clientBombId = r.u32();
  const tileX = r.u8();
  const tileY = r.u8();
  const bombStyle = r.u8();
  const flagsAndPower = r.u8();
  const hasThrow = (flagsAndPower & 0x20) !== 0;
  const srcX = hasThrow && r.remaining >= 1 ? r.u8() : tileX;
  const srcY = hasThrow && r.remaining >= 1 ? r.u8() : tileY;
  const dir = hasThrow && r.remaining >= 1 ? r.u8() : 0;

  const serverBombId = (world.squareNextBombId++ >>> 0) || (world.squareNextBombId = 2, 1);
  const seqObjId = serverBombId & 0xffff;
  const serverTickMs = Date.now() >>> 0;

  const w = PacketWriter.withOpcode(340, 3);
  w.u16(slotIdx);
  w.u32(clientBombId);
  w.u32(serverBombId);
  w.u32(serverTickMs);
  w.u8(tileX);
  w.u8(tileY);
  w.u8(bombStyle);
  w.u8(flagsAndPower);
  if (hasThrow) {
    w.u8(srcX);
    w.u8(srcY);
    w.u8(dir);
  }
  w.u16(seqObjId);
  w.u16(0);
  w.u8(0); // extraKind = 0 (none)
  broadcastSquare(world, w);

  // Schedule authoritative detonation broadcast (S->C 339, sub_5E8705) after fuse expires,
  // and ignite any domino chain whose endpoint shares the bomb tile.
  const fuseTimer = setTimeout(() => {
    world.squareBombTimers.delete(serverBombId);
    world.squareBombOwnerById.delete(serverBombId);
    if (world.squarePlayers.size === 0) return;
    const pop = PacketWriter.withOpcode(339, 3);
    pop.u16(1); // cnt = 1
    pop.u16(seqObjId);
    pop.u8(0); // flag = 0 -> followed by u32 bombId
    pop.u32(serverBombId);
    broadcastSquare(world, pop);

    const nowMs = Date.now();
    const nowTick = nowMs >>> 0;
    for (const chain of world.squareDominoes.values()) {
      if (chain.state === 2) continue;
      if (
        (chain.startX === tileX && chain.startY === tileY) ||
        (chain.headX === tileX && chain.headY === tileY)
      ) {
        chain.state = 2;
        chain.igniteTick = nowTick;
        chain.ignitedAtMs = nowMs;
      }
    }
  }, SQUARE_BOMB_FUSE_MS);
  fuseTimer.unref?.();
  world.squareBombTimers.set(serverBombId, fuseTimer);
  world.squareBombOwnerById.set(serverBombId, slotIdx);
}

/**
 * C->S 370 (CSquareMsgCache::sub_5E825D): u16 slotIdx, u8 tileX, u8 tileY, u8 itemObjId, u8 itemId
 * -> S->C 341 (sub_5E98A9): same 6 bytes (+ optional u8, u8, u32 if item type is 97 or 99).
 */
export function handleSquarePickItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || r.remaining < 6) return;
  r.u16(); // client slotIdx (use authoritative session.squareSlot)
  const slotIdx = session.squareSlot;
  const tileX = r.u8();
  const tileY = r.u8();
  const itemObjId = r.u8();
  const itemId = r.u8();
  const w = PacketWriter.withOpcode(341, 3);
  w.u16(slotIdx);
  w.u8(tileX);
  w.u8(tileY);
  w.u8(itemObjId);
  w.u8(itemId);
  if (r.remaining >= 6) {
    w.u8(r.u8());
    w.u8(r.u8());
    w.u32(r.u32());
  }
  broadcastSquare(world, w);
}

/** C->S 371: Square speech bubble -> S->C 25 (sub_4CB8F4: str text, u8 strMode=0 literal). */
export function handleSquareBubble(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || !session.primary || r.remaining < 3) return;
  r.u8(); // sender slotIdx
  const text = world.filterChat(r.str().replace(/[\x00-\x1f\x7f]/g, "").slice(0, 120)).trim();
  if (!text) return;
  if (!world.allowChatBurst(session.primary.account.id)) return;
  const w = PacketWriter.withOpcode(25, 3);
  w.str(text);
  w.u8(0); // 0 = literal string (1=csysstr.ssd, 2=csysqstr.ssd)
  broadcastSquare(world, w);
}

/** C->S 373: Square emoticon / action -> S->C 333 (sub_5E9803: u16 slot, u8 action, u16 item, u8 0). */
export function handleSquareEmoticon(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || !session.primary || r.remaining < 3) return;
  r.u16(); // client slotIdx (use authoritative session.squareSlot)
  const slotIdx = session.squareSlot;
  const actionId = r.u8();
  const itemId = r.remaining >= 2 ? r.u16() : 0;
  if (!world.allowChatBurst(session.primary.account.id)) return;
  const w = PacketWriter.withOpcode(333, 3);
  w.u16(slotIdx);
  w.u8(actionId);
  w.u16(itemId);
  w.u8(0); // no extra byte
  broadcastSquare(world, w);
}

/** C->S 374 / 392: Square state sync -> S->C 334 (sub_5EB1A0: u16 slot, u8 state). */
export function handleSquareState(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.roomId !== null) return;
  const sp = world.squarePlayers.get(session.squareSlot);
  if (!sp || r.remaining < 3) return;
  r.u16(); // client slotIdx (use authoritative session.squareSlot)
  const slotIdx = session.squareSlot;
  const state = r.u8();
  sp.state = state;
  const w = PacketWriter.withOpcode(334, 3);
  w.u16(slotIdx);
  w.u8(state);
  broadcastSquare(world, w);
}

const MAX_DOMINO_CHAINS = 64;
const MAX_DOMINO_LINKS = 256;

/**
 * Convert adjacent tile delta `(dx, dy)` to CDominoManager `dir` (0..3),
 * matching CA.exe `dword_8C81BC` / `dword_8C81C0`:
 *   dir 0: (-1, 0), dir 1: (0, -1), dir 2: (+1, 0), dir 3: (0, +1).
 */
function deltaToDominoDir(dx: number, dy: number): number {
  if (dx === -1 && dy === 0) return 0;
  if (dx === 0 && dy === -1) return 1;
  if (dx === 1 && dy === 0) return 2;
  if (dx === 0 && dy === 1) return 3;
  return -1;
}

/** Send S->C 344 (start) or S->C 345 (extend) domino error code (1=Invalid, 3=AlreadyIgnite, 4=Full). */
function sendDominoError(session: ClientSession, opcode: 344 | 345, code: 1 | 3 | 4): void {
  const err = PacketWriter.withOpcode(opcode, 3);
  err.u8(code);
  session.send(err);
}

/**
 * C->S 375 (sub_5EBB42, L433216): Square domino chain start (`u16 slotIdx, u8 tileX, u8 tileY`)
 * -> S->C 346 (sub_5E87C8 -> sub_5F6947 on CDominoManager `this+15724`: `u32 dominoId, u8 tileX, u8 tileY`),
 * or S->C 344(4) (`DominoFull`) when the board reaches MAX_DOMINO_CHAINS.
 */
export function handleSquareTileInteract(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null) return;
  if (r.remaining >= 2) r.u16(); // slotIdx / objId
  const tileX = r.remaining >= 1 ? r.u8() : 0;
  const tileY = r.remaining >= 1 ? r.u8() : 0;
  pruneExpiredDominoes(world);
  if (world.squareDominoes.size >= MAX_DOMINO_CHAINS) {
    sendDominoError(session, 344, 4);
    return;
  }
  const ownerCharId = session.primary?.character.id;
  if (ownerCharId !== undefined) {
    let ownedChains = 0;
    for (const existing of world.squareDominoes.values()) {
      if (existing.ownerCharId === ownerCharId && ++ownedChains >= MAX_DOMINO_CHAINS_PER_PLAYER) {
        sendDominoError(session, 344, 4);
        return;
      }
    }
  }
  // Reject duplicate chain start directly overlapping an existing chain origin.
  for (const existing of world.squareDominoes.values()) {
    if (existing.startX === tileX && existing.startY === tileY) {
      sendDominoError(session, 344, 1);
      return;
    }
  }
  const dominoId = (world.squareNextDominoId++ >>> 0) || (world.squareNextDominoId = 2, 1);
  world.squareDominoes.set(dominoId, {
    id: dominoId,
    startX: tileX,
    startY: tileY,
    headX: tileX,
    headY: tileY,
    lastDir: -2,
    dirs: [],
    state: 0,
    igniteTick: 0,
    ownerCharId,
  });
  const w = PacketWriter.withOpcode(346, 3);
  w.u32(dominoId);
  w.u8(tileX);
  w.u8(tileY);
  broadcastSquare(world, w);
}

/** C->S 382 (sub_5EB200): Square object/tile batch sync (u8 a, u8 b, u16 cnt, cnt*(u8, u8)). */
export function handleSquareMiscSync(_world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null) return;
  if (r.remaining >= 4) {
    r.u8();
    r.u8();
    const cnt = Math.min(512, r.u16(), Math.floor(r.remaining / 2));
    for (let i = 0; i < cnt; i++) {
      r.u8();
      r.u8();
    }
  }
}

/**
 * C->S 376 (sub_5E632C, L428445): Square domino extend (`u16 slot, u32 dominoId, u8 tileX, u8 tileY`)
 * -> S->C 347 (sub_5E8B8B -> sub_5F637F: `u16 slot, u32 dominoId, u8 dir`).
 * When `dominoId` is a tracked chain, maps `(tileX - headX, tileY - headY)` via `dword_8C81BC` (0..3),
 * rejects reverse (`|dir - prev| == 2` per sub_5F59E6) / non-adjacent moves with S->C 345(1) (`DominoInvalid`),
 * ignited chains with S->C 345(3), and full chains with S->C 345(4).
 * Falls back to raw `tileX` byte when `dominoId` is not tracked (stateless probe compatibility).
 */
export function handleSquareExtraInteract(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null) return;
  if (r.remaining >= 2) r.u16(); // client slotIdx (use authoritative session.squareSlot)
  const slotIdx = session.squareSlot;
  const dominoId = r.remaining >= 4 ? r.u32() : 0;
  const tileX = r.remaining >= 1 ? r.u8() : 0;
  const tileY = r.remaining >= 1 ? r.u8() : 0;

  pruneExpiredDominoes(world);
  const chain = world.squareDominoes.get(dominoId);
  let outDir = tileX;
  if (chain) {
    if (chain.state === 2) {
      sendDominoError(session, 345, 3);
      return;
    }
    if (chain.dirs.length >= MAX_DOMINO_LINKS) {
      sendDominoError(session, 345, 4);
      return;
    }
    const dir = deltaToDominoDir(tileX - chain.headX, tileY - chain.headY);
    if (dir < 0 || (chain.lastDir >= 0 && Math.abs(dir - chain.lastDir) === 2)) {
      sendDominoError(session, 345, 1);
      return;
    }
    chain.dirs.push(dir);
    chain.lastDir = dir;
    chain.headX = tileX;
    chain.headY = tileY;
    outDir = dir;
  }

  const w = PacketWriter.withOpcode(347, 3);
  w.u16(slotIdx);
  w.u32(dominoId);
  w.u8(outDir & 0xff);
  broadcastSquare(world, w);
}

/** C->S 379: Square mini-game / PK challenge invite -> S->C 350 (sub_5EF20B: u16 challengerSlot). */
export function handleSquareChallenge(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || !session.primary || r.remaining < 4) return;
  r.u16(); // client-reported mySlot (use authoritative session.squareSlot)
  const mySlot = session.squareSlot;
  const targetSlot = r.u16();
  if (targetSlot === mySlot) return;
  const target = world.squarePlayers.get(targetSlot);
  if (!target || target.session.closed || target.session.roomId !== null) return;
  if (!world.allowInviteBurst(session.primary.account.id)) return;
  target.session.pendingPkChallenges.add(mySlot);
  if (target.session.pendingPkChallenges.size > 32) {
    const oldest = target.session.pendingPkChallenges.values().next().value;
    if (oldest !== undefined) target.session.pendingPkChallenges.delete(oldest);
  }
  const w = PacketWriter.withOpcode(350, 3);
  w.u16(mySlot);
  target.session.send(w);
}

/**
 * C->S 380: Square PK challenge reply (sub_5EF20B: u16 mySlot, u16 challengerSlot, u8 code)
 *   code: 0=ACCEPT, 2=InvalidReqUser, 3=REJECT, 4=IGNORE (client passes code straight through).
 * -> S->C 351 (sub_5EEA6F: u16 responderSlot, u8 code; 0=ok, 1=InvalidResUser, 2=InvalidReqUser, 3=Reject, 4=Ignore)
 *    + if code === 0 and a matching pending C->S 379 exists, S->C 352 (sub_5EC6B5: u16 roomId, u32 roomKey).
 */
export function handleSquareChallengeReply(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || r.remaining < 5) return;
  r.u16(); // client-reported mySlot (use authoritative session.squareSlot)
  const mySlot = session.squareSlot;
  const targetSlot = r.u16();
  const code = r.u8();
  const target = world.squarePlayers.get(targetSlot);
  const hadPending = session.pendingPkChallenges.delete(targetSlot);

  if (!hadPending) {
    if (code === 0) {
      const deny = PacketWriter.withOpcode(351, 3);
      deny.u16(mySlot);
      deny.u8(2); // 2 = PlayWithInvalidReqUser (no prior C->S 379 challenge)
      session.send(deny);
    }
    return;
  }

  const targetAlive = target && !target.session.closed ? target : undefined;
  const bothFreeForPk = session.roomId === null && targetAlive !== undefined && targetAlive.session.roomId === null;
  let pkRoom: ReturnType<WorldState["createRoom"]> = null;
  if (code === 0 && bothFreeForPk) {
    const destCh =
      resolveSquareTargetChannel(world, targetAlive.session) ?? resolveSquareTargetChannel(world, session);
    if (destCh) {
      pkRoom = world.createRoom({
        channelId: destCh.id,
        channelType: destCh.channelType,
        kind: "battle",
        title: "廣場 PK 對決",
        password: "",
        gameMode: 0,
        roomOption: 0,
        mapId: 1,
      });
    }
  }

  // If accept (code=0) couldn't allocate a battle room (busy in room or all 255 slots full), emit code=1 instead of hanging on S->C 352.
  // Normalize non-zero codes to CA.exe sub_5EEA6F (L435389..435604) range 1..7 (defaulting unknown values to 3 = PlayWithReject).
  const safeReplyCode = code === 0 ? 0 : code >= 1 && code <= 7 ? code : 3;
  const outCode = !targetAlive ? 1 : safeReplyCode === 0 && !pkRoom ? 1 : safeReplyCode;

  const w = PacketWriter.withOpcode(351, 3);
  w.u16(mySlot);
  w.u8(outCode);
  session.send(w);
  targetAlive?.session.send(w);

  if (code === 0 && targetAlive && pkRoom) {
    // Clear any reciprocal pending PK challenge between the same pair so mutual simultaneous accepts
    // cannot allocate a duplicate orphaned reserved PK room.
    targetAlive.session.pendingPkChallenges.delete(mySlot);
    const allowedCharIds = new Set<number>();
    for (const pl of session.players) allowedCharIds.add(pl.character.id);
    for (const pl of targetAlive.session.players) allowedCharIds.add(pl.character.id);
    world.squareReservedRooms.set(`${pkRoom.roomId}:${pkRoom.roomKey}`, {
      channelId: pkRoom.channelId,
      allowedCharIds,
      createdAt: Date.now(),
    });
    setTokensTargetChannel(world, session, pkRoom.channelId, pkRoom.channelType);
    setTokensTargetChannel(world, targetAlive.session, pkRoom.channelId, pkRoom.channelType);
    const go = PacketWriter.withOpcode(352, 3);
    go.u16(pkRoom.roomId);
    go.u32(pkRoom.roomKey);
    session.send(go);
    targetAlive.session.send(go);
  }
}

/** C->S 390 / 391: Create/quick-join PK battle room directly from Square -> S->C 352. */
export function handleSquareRoomShortcut(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || session.squareSlot < 0 || session.roomId !== null) return;
  const ch = resolveSquareTargetChannel(world, session);
  if (!ch) return;
  const p = session.primary;
  const now = Date.now();
  const lastAt = Math.max(session.lastSquareRoomAt, p ? (world.lastSquareRoomByCharId.get(p.character.id) ?? 0) : 0);
  if (lastAt > 0 && now >= lastAt && now - lastAt < world.config.rateLimits.squareRoomCooldownMs) {
    world.metrics.squareRoomRateLimited++;
    return;
  }
  session.lastSquareRoomAt = now;
  if (p) world.setBoundedCharEntry(world.lastSquareRoomByCharId, p.character.id, now);

  const existing = [...(world.roomsByChannel.get(ch.id)?.values() ?? [])].find(
    (rm) =>
      rm.kind === "battle" &&
      !rm.isPlaying &&
      !rm.password &&
      !world.isRoomReservedForOther(rm, session, now) &&
      rm.slots.filter((s) => s.slotIdx < rm.maxPlayers && s.state === "open").length >= session.players.length,
  );
  const rm =
    existing ??
    world.createRoom({
      channelId: ch.id,
      channelType: ch.channelType,
      kind: "battle",
      title: `${session.primary?.character.nickname ?? "玩家"} 的房間`,
      password: "",
      gameMode: 0,
      roomOption: 0,
      mapId: 1,
    });
  if (!rm) return;
  const resKey = `${rm.roomId}:${rm.roomKey}`;
  // Never overwrite an existing private PK room ACL (e.g. if an allowed participant uses C->S 390).
  if (!world.squareReservedRooms.has(resKey)) {
    world.squareReservedRooms.set(resKey, {
      channelId: rm.channelId,
      allowedCharIds: new Set<number>(),
      createdAt: now,
    });
  }
  setTokensTargetChannel(world, session, rm.channelId, rm.channelType);
  const go = PacketWriter.withOpcode(352, 3);
  go.u16(rm.roomId);
  go.u32(rm.roomKey);
  session.send(go);
}

function buildSquarePlayerPacket(world: WorldState, opcode: number, sp: SquarePlayerState): PacketWriter | null {
  const ch =
    sp.session.players.find((pl) => pl.character.id === sp.charId)?.character ??
    world.db.getCharacterById(sp.charId);
  if (!ch) return null;
  const now = Date.now();
  const inv = world.db.getEquippedInventory(sp.charId, now);
  const w = PacketWriter.withOpcode(opcode, 3);
  writeSquarePlayer(w, {
    slotIdx: sp.slotIdx,
    authKey: sp.authKey,
    character: ch,
    guildName: world.db.getGuildName(ch.guild_id),
    channelType: sp.session.channelType,
    charId: sp.selectedChar,
    teamOrColor: sp.teamOrColor,
    x: sp.x,
    y: sp.y,
    dir: sp.dir,
    accessory: buildSlotAccessoryFromInventory(inv, now),
  });
  return w;
}

function broadcastSquare(world: WorldState, w: PacketWriter, exclude?: ClientSession): void {
  for (const sp of world.squarePlayers.values()) {
    if (sp.session !== exclude && !sp.session.closed) sp.session.send(w);
  }
}
