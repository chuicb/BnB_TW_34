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
 *   S->C 341 (sub_5E98A9): u16 slot, u8 tileY, u8 tileX, u8 objId, u8 itemId, [if type 97|99: u8, u8, u32]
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
import { sanitizeTwV34CharId } from "../codec/clientLimits.ts";
import { TW_V34_ITEM_ATTR_COUNT, TW_V34_ITEM_BOX_COUNT, isTwV34CoinRewardItem } from "../codec/clientLimits.ts";
import { errorMessage } from "../util/error.ts";
import { stripControlChars } from "../util/text.ts";

const SQUARE_BOMB_FUSE_MS = 2_500;
const MAX_SQUARE_BOMBS = 256;
const MAX_SQUARE_BOMBS_PER_PLAYER = 16;
const MAX_DOMINO_CHAINS_PER_PLAYER = 8;
/** Default `square01` binary width (`sub_527F92(map) = 49`); `CSquareStage::sub_5F09D7` discards packets with `cnt > width`. */
const DEFAULT_SQUARE_MAX_DROPS_PER_PACKET = 49;
/** TW v34 Secret Garden (`Fx.idx`) authoritative tile grid dimensions (`49×37`). */
const MAX_SQUARE_TILE_X = 49;
const MAX_SQUARE_TILE_Y = 37;
export const DOMINO_IGNITED_TTL_MS = 10_000;
/** Wall-clock TTL for never-toppled (`state !== 2`) chains after their last create/extend. */
export const DOMINO_STALE_TTL_MS = 30 * 60_000;

/**
 * Remove domino chains whose wall-clock TTL has elapsed:
 * toppled (`state === 2`) chains after `DOMINO_IGNITED_TTL_MS` from `ignitedAtMs`, and
 * never-ignited chains after `DOMINO_STALE_TTL_MS` from `updatedAtMs` (create/last extend).
 * Chains missing the relevant timestamp (or stamped `0`) are manual test overrides and are kept.
 */
export function pruneExpiredDominoes(world: WorldState, now = Date.now()): number {
  let removed = 0;
  for (const [id, chain] of world.squareDominoes) {
    if (chain.state === 2) {
      if (chain.ignitedAtMs !== undefined && chain.ignitedAtMs > 0) {
        if (chain.ignitedAtMs > now) {
          chain.ignitedAtMs = now;
        } else if (now - chain.ignitedAtMs >= DOMINO_IGNITED_TTL_MS) {
          world.squareDominoes.delete(id);
          removed++;
        }
      }
      continue;
    }
    const touched = chain.updatedAtMs;
    if (touched === undefined || touched === 0) continue;
    if (touched > now) {
      chain.updatedAtMs = now;
      continue;
    }
    if (now - touched >= DOMINO_STALE_TTL_MS) {
      world.squareDominoes.delete(id);
      removed++;
    }
  }
  return removed;
}
// Square room shortcut cooldown is read dynamically from `world.config.rateLimits.squareRoomCooldownMs`.

/** Return live character levels for every player bound to `session` (1P / 2P) in a single DB pass. */
function getLiveSessionLevels(world: WorldState, session: ClientSession): number[] {
  return session.players.map((pl) => world.db.getCharacterById(pl.character.id)?.level ?? pl.character.level);
}

function levelsMeetChannel(
  levels: readonly number[],
  ch: WorldState["config"]["channels"][number],
): boolean {
  return levels.every((lv) => lv >= ch.minLevel && lv <= ch.maxLevel);
}

function isBattleChannel(ch: WorldState["config"]["channels"][number] | undefined): ch is WorldState["config"]["channels"][number] {
  return ch !== undefined && !ch.isSquare && !isExchangeChannel(ch.channelType);
}

/** Whether `ch` can accommodate every distinct account across `participants` alongside other live channel users. */
function hasBattleChannelCapacity(
  world: WorldState,
  ch: WorldState["config"]["channels"][number],
  participants: readonly ClientSession[],
): boolean {
  const selfAccountIds = new Set<number>();
  for (const s of participants) {
    for (const pl of s.players) selfAccountIds.add(pl.account.id);
  }
  let otherUsers = 0;
  for (const s of world.sessions) {
    if (s.closed || s.service !== "channel" || !s.isAuthenticated || s.channelId !== ch.id) continue;
    for (const sp of s.players) {
      if (!selfAccountIds.has(sp.account.id)) otherUsers++;
    }
  }
  return otherUsers + selfAccountIds.size <= ch.maxUsers;
}

/** Resolve the preferred level-eligible battle channel for a Square session (preferring channels with open capacity). */
function resolveSquareTargetChannel(world: WorldState, session: ClientSession) {
  const battleChannels = world.config.channels.filter((c) => isBattleChannel(c));
  if (battleChannels.length === 0) return undefined;
  const levels = getLiveSessionLevels(world, session);
  const p = session.primary;
  const tok = p ? world.authTokens.get(p.authKey) : undefined;
  const prev = tok?.previousChannelId ? world.getChannel(tok.previousChannelId) : undefined;
  const eligible = (ch: WorldState["config"]["channels"][number] | undefined): ch is WorldState["config"]["channels"][number] =>
    isBattleChannel(ch) && levelsMeetChannel(levels, ch);
  const withCap = (ch: WorldState["config"]["channels"][number] | undefined): ch is WorldState["config"]["channels"][number] =>
    eligible(ch) && hasBattleChannelCapacity(world, ch, [session]);
  // Never fall back to a Square, Exchange, or level-ineligible channel: callers allocate `kind: "battle"` rooms.
  return (
    (withCap(prev) ? prev : undefined) ??
    battleChannels.find((c) => withCap(c)) ??
    (eligible(prev) ? prev : undefined) ??
    battleChannels.find((c) => eligible(c))
  );
}

/**
 * Resolve a battle channel whose `minLevel..maxLevel` bounds BOTH PK participants (1P & 2P) satisfy.
 * Prefers channels with available `maxUsers` headroom (challenger's prior channel, responder's, then first open),
 * falling back to level-eligible channels when every eligible battle channel is currently full.
 */
function resolveSquarePkChannel(world: WorldState, challenger: ClientSession, responder: ClientSession) {
  const battleChannels = world.config.channels.filter((c) => isBattleChannel(c));
  if (battleChannels.length === 0) return undefined;
  const chLevels = getLiveSessionLevels(world, challenger);
  const rsLevels = getLiveSessionLevels(world, responder);
  const bothEligible = (ch: WorldState["config"]["channels"][number] | undefined): ch is WorldState["config"]["channels"][number] =>
    isBattleChannel(ch) && levelsMeetChannel(chLevels, ch) && levelsMeetChannel(rsLevels, ch);
  const priors: Array<WorldState["config"]["channels"][number] | undefined> = [challenger, responder].map((s) => {
    const p = s.primary;
    const tok = p ? world.authTokens.get(p.authKey) : undefined;
    return tok?.previousChannelId ? world.getChannel(tok.previousChannelId) : undefined;
  });
  for (const prev of priors) {
    if (bothEligible(prev) && hasBattleChannelCapacity(world, prev, [challenger, responder])) return prev;
  }
  const open = battleChannels.find((c) => bothEligible(c) && hasBattleChannelCapacity(world, c, [challenger, responder]));
  if (open) return open;
  for (const prev of priors) {
    if (bothEligible(prev)) return prev;
  }
  return battleChannels.find((c) => bothEligible(c));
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

/** Enter Square after C->S 6 has checked capacity, cleaned up prior sessions and allocated a slot. */
export function sendSquareBootstrap(world: WorldState, session: ClientSession, slotIdx: number): void {
  const p = session.primary;
  if (!p) return;

  const sp: SquarePlayerState = {
    slotIdx,
    session,
    authKey: p.authKey,
    charId: p.character.id,
    // CSquareStage (CA.exe.c:432526, 437515) & SC 333 (sub_5E9803 -> sub_64D1F3) read `412 * charId + dword_8D181C`
    // without sub_64CA3D; resolve random sentinel (12) or legacy invalid DB char_id to a loaded entry (0 = C00).
    selectedChar: sanitizeTwV34CharId(p.character.char_id, false, 0),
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
  p327.u32(Date.now() >>> 0); // wall-clock server tick (u32 wraps in 2106)
  session.send(p327);

  // UserSummary's ladder tail is selected by the receiving client's current
  // channel, not the joining player's. A shared plaza can span channel types.
  const packets = new Map<number, PacketWriter | null>();
  for (const other of world.squarePlayers.values()) {
    if (other.slotIdx === slotIdx || other.session.closed) continue;
    const type = other.session.channelType;
    if (!packets.has(type)) packets.set(type, buildSquarePlayerPacket(world, 330, sp, type));
    const joinPkt = packets.get(type);
    if (joinPkt) other.session.send(joinPkt);
  }
}

/** C->S 366: Full snapshot of players currently in Square -> S->C 328 (sub_5F08BF: u16 cnt, SquarePlayer[]). */
export function handleSquareSyncRequest(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary || session.squareSlot < 0) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const now = Date.now();
  const getGuildNameCached = world.db.createGuildNameLookup();
  const entries: Array<{ sp: SquarePlayerState; data: Parameters<typeof writeSquarePlayer>[1]; bytes: number }> = [];
  let totalBytes = 4; // opcode + player count
  for (const sp of world.squarePlayers.values()) {
    if (sp.session.closed) continue;
    const ch =
      sp.session.players.find((pl) => pl.character.id === sp.charId)?.character ??
      world.db.getCharacterById(sp.charId);
    if (!ch) continue;
    const data: Parameters<typeof writeSquarePlayer>[1] = {
      slotIdx: sp.slotIdx,
      authKey: sp.authKey,
      character: ch,
      guildName: getGuildNameCached(ch.guild_id),
      channelType: session.channelType,
      charId: sp.selectedChar,
      teamOrColor: sp.teamOrColor,
      x: sp.x,
      y: sp.y,
      dir: sp.dir,
      accessory: buildSlotAccessoryFromInventory(world.db.getEquippedInventory(sp.charId, now), now),
    };
    const measured = new PacketWriter(3);
    writeSquarePlayer(measured, data);
    // A single entry should fit even with three maximum-length packet strings; fail
    // closed if a future serializer violates that rather than silently omitting it.
    if (measured.length + 4 > MAX_RX_PACKET_LEN) {
      session.close();
      return;
    }
    entries.push({ sp, data, bytes: measured.length });
    totalBytes += measured.length;
  }

  if (totalBytes > MAX_RX_PACKET_LEN) {
    // sub_5F08BF initializes the local bomber immediately after SC 328, so the
    // requester's own entry must be in that packet, not an SC 330 sent afterwards.
    const selfIndex = entries.findIndex(({ sp }) => sp.session === session && sp.slotIdx === session.squareSlot);
    if (selfIndex > 0) entries.unshift(entries.splice(selfIndex, 1)[0]!);
  }
  const included: typeof entries = [];
  const overflow: typeof entries = [];
  let usedBytes = 4;
  for (const entry of entries) {
    if (usedBytes + entry.bytes <= MAX_RX_PACKET_LEN) {
      included.push(entry);
      usedBytes += entry.bytes;
    } else {
      overflow.push(entry);
    }
  }
  const w = PacketWriter.withOpcode(328, 3);
  w.u16(included.length);
  for (const { data } of included) writeSquarePlayer(w, data);
  session.send(w);
  // SC 330 uses the same SquarePlayer serializer and is handled after SC 328
  // initialized the stage. This preserves all overflow players for legacy long strings.
  for (const { data } of overflow) {
    const join = PacketWriter.withOpcode(330, 3);
    writeSquarePlayer(join, data);
    session.send(join);
  }
  // Immediately initialize CDominoManager (`*(this+2) = 1` via sub_5F5A20) so clients never hit DominoNotInit.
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
function sendSquareDominoSnapshot(world: WorldState, session: ClientSession): void {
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
  if (session.primary && !world.allowSquareAction(session.primary.account.id)) return;
  const raw8 = Uint8Array.from(r.raw(8));
  const dv = new DataView(raw8.buffer, raw8.byteOffset, 8);
  // Overwrite low u16 slot index with authoritative session.squareSlot to block movement spoofing.
  dv.setUint16(0, session.squareSlot & 0xffff, true);
  // SC 332 (sub_5E9763, CA.exe.c:431261) decodes signed i16 pixel coords: x = v6 >> 16, y = (i16)v7.
  const sqGrid = world.mapDestructibleGrids.get("square01");
  if (sqGrid) {
    const px = dv.getInt16(2, true);
    const py = dv.getInt16(4, true);
    if (px < 0 || py < 0 || px > sqGrid.width * 40 || py > sqGrid.height * 40) {
      world.metrics.mapTileRejected++;
      return;
    }
  }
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
 * C->S 369 (CSquareMsgCache::sub_5E8199): u16 slotIdx, u32 clientBombId, u8 tileY, u8 tileX, u8 bombStyle, u8 flagsAndPower
 * -> S->C 340 (sub_5E8DB5): u16 slot, u32 clientBombId, u32 serverBombId, u32 serverTickMs,
 *    u8 tileY, u8 tileX, u8 style, u8 flags, [if (flags & 0x20): u8 dstY, u8 dstX, u8 dir], u16 seq, u16 0, u8 extraKind(0).
 */
export function handleSquareBomb(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || r.remaining < 10) return;
  if (session.primary && !world.allowSquareAction(session.primary.account.id)) return;
  if (world.squareBombTimers.size >= MAX_SQUARE_BOMBS) return;
  r.u16(); // client slotIdx (use authoritative session.squareSlot to block spoofing)
  const slotIdx = session.squareSlot;
  let ownedBombs = 0;
  for (const owner of world.squareBombOwnerById.values()) {
    if (owner === slotIdx && ++ownedBombs >= MAX_SQUARE_BOMBS_PER_PLAYER) return;
  }
  const clientBombId = r.u32();
  // CSquareMsgCache::sub_5E8199 (CA.exe.c:430148) -> sub_4482AB (L71707): wire order is (tileY, tileX)
  const tileY = r.u8();
  const tileX = r.u8();
  const bombStyle = r.u8();
  const flagsAndPower = r.u8();
  const hasThrow = (flagsAndPower & 0x20) !== 0;
  // The stock sub_5E8199 sender has no throw tail. Retain the existing
  // extension only when all three bytes required by S->C 340 are present;
  // never invent destination coordinates for a truncated flagged packet.
  if (hasThrow && r.remaining < 3) return;
  const dstY = hasThrow ? r.u8() : tileY;
  const dstX = hasThrow ? r.u8() : tileX;
  const dir = hasThrow ? r.u8() : 0;
  // SC 340 follows the same sub_50E0DF -> sub_446FE0 path as battle,
  // whose bomb tick uses dir as an unchecked four-direction vector index.
  if (hasThrow && dir > 3) {
    world.metrics.mapTileRejected++;
    return;
  }

  // Opt-in authoritative Square01 (49x37) static collision check when strictMapTileValidation loaded it
  const sqGrid = world.mapDestructibleGrids.get("square01");
  if (sqGrid) {
    if (
      tileX >= sqGrid.width ||
      tileY >= sqGrid.height ||
      (hasThrow && (dstX >= sqGrid.width || dstY >= sqGrid.height)) ||
      sqGrid.staticMask[tileY * sqGrid.width + tileX] !== 0
    ) {
      world.metrics.mapTileRejected++;
      return;
    }
  }

  // Keep 16-bit sequence object IDs within 1..0xFFFE *and distinct among live bombs*.
  // A u32 wrap or the 0xFFFE modulo can otherwise give two ticking bombs the same client
  // object ID; the later S->C 339 would detonate the wrong object. The <=256 active timers
  // bound both the set construction and the number of candidates needed to find a free ID.
  const activeSeqs = new Set<number>();
  for (const id of world.squareBombTimers.keys()) {
    activeSeqs.add(((id - 1) % 0xfffe) + 1);
  }
  let serverBombId = 0;
  let seqObjId = 0;
  for (let i = 0; i <= MAX_SQUARE_BOMBS; i++) {
    const candidate = (world.squareNextBombId++ >>> 0) || (world.squareNextBombId = 2, 1);
    const seq = ((candidate - 1) % 0xfffe) + 1;
    if (!world.squareBombTimers.has(candidate) && !activeSeqs.has(seq)) {
      serverBombId = candidate;
      seqObjId = seq;
      break;
    }
  }
  if (serverBombId === 0) return;
  const serverTickMs = Date.now() >>> 0;

  const w = PacketWriter.withOpcode(340, 3);
  w.u16(slotIdx);
  w.u32(clientBombId);
  w.u32(serverBombId);
  w.u32(serverTickMs);
  w.u8(tileY);
  w.u8(tileX);
  w.u8(bombStyle);
  w.u8(flagsAndPower);
  if (hasThrow) {
    w.u8(dstY);
    w.u8(dstX);
    w.u8(dir);
  }
  w.u16(seqObjId);
  w.u16(0);
  w.u8(0); // extraKind = 0 (none)
  broadcastSquare(world, w);

  // Schedule authoritative detonation broadcast (S->C 339, sub_5E8705) after fuse expires,
  // and ignite any domino chain whose endpoint shares the bomb tile.
  const fuseBombIdForLog = serverBombId;
  const fuseTileX = tileX;
  const fuseTileY = tileY;
  const fuseTimer = setTimeout(() => {
    try {
      world.squareBombTimers.delete(serverBombId);
      // leaveSquare() detaches ownership while preserving the live fuse. The slot may
      // already belong to someone else by now; never attribute this bomb to its new owner.
      const hasLiveOwner = world.squareBombOwnerById.get(serverBombId) === slotIdx &&
        !session.closed && session.squareSlot === slotIdx && world.squarePlayers.get(slotIdx)?.session === session;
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
      const ignitedChains: typeof world.squareDominoes extends Map<number, infer V> ? V[] : never = [];
      for (const chain of world.squareDominoes.values()) {
        if (chain.state === 2) continue;
        if (
          (chain.startX === tileX && chain.startY === tileY) ||
          (chain.headX === tileX && chain.headY === tileY)
        ) {
          chain.state = 2;
          chain.igniteTick = nowTick;
          chain.ignitedAtMs = nowMs;
          ignitedChains.push(chain);
        }
      }
      // Broadcast S->C 348 (CDominoManager::sub_5F6317): u16 cnt, cnt*(u32 dominoId, u32 igniteTick, u16 winCnt, winCnt*u16 slot, u8 isComplete).
      if (ignitedChains.length > 0) {
        const ig = PacketWriter.withOpcode(348, 3);
        ig.u16(Math.min(0xffff, ignitedChains.length));
        for (const ch of ignitedChains.slice(0, 0xffff)) {
          ig.u32(ch.id);
          ig.u32(ch.igniteTick >>> 0);
          ig.u16(hasLiveOwner ? 1 : 0);
          if (hasLiveOwner) ig.u16(slotIdx);
          ig.u8(ch.dirs.length >= 1 ? 1 : 0); // isEventComplete
        }
        broadcastSquare(world, ig);
      }
    } catch (err) {
      // Fuse timers broadcast and touch map/domino state; a failure here must not kill the process.
      world.logger.warn("square_bomb_detonate_failed", {
        bombId: fuseBombIdForLog,
        tileX: fuseTileX,
        tileY: fuseTileY,
        error: errorMessage(err),
      });
    }
  }, SQUARE_BOMB_FUSE_MS);
  fuseTimer.unref?.();
  world.squareBombTimers.set(serverBombId, fuseTimer);
  world.squareBombOwnerById.set(serverBombId, slotIdx);
}

/**
 * C->S 370 (CSquareMsgCache::sub_5E825D): u16 slotIdx, u8 tileY, u8 tileX, u8 itemObjId, u8 itemId
 * -> S->C 341 (sub_5E98A9): same 6 bytes (+ optional u8, u8, u32 if item type is 97 or 99).
 */
export function handleSquarePickItem(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || r.remaining < 6) return;
  if (session.primary && !world.allowSquareAction(session.primary.account.id)) return;
  r.u16(); // client slotIdx (use authoritative session.squareSlot)
  const slotIdx = session.squareSlot;
  // CA.exe.c:430191 / sub_511A79 L87289: wire order is (tileY, tileX)
  const tileY = r.u8();
  const tileX = r.u8();
  const itemObjId = r.u8();
  const itemId = r.u8();
  const sqGrid = world.mapDestructibleGrids.get("square01");
  // SC 341 (sub_5E98A9, CA.exe.c:431328) unconditionally indexes `244 * itemId + dword_8D1AC4 + 192`
  // (CItemAttr 0..115), so validate `itemId` even when `square01` map grid assets are not loaded.
  // sub_50E274 can reach unchecked CItemBoxMan indexing in sub_60B0CE when a
  // matching client-side object exists; never relay the out-of-range 250..255 IDs.
  if (itemId >= TW_V34_ITEM_ATTR_COUNT || itemObjId >= TW_V34_ITEM_BOX_COUNT ||
      (sqGrid && (tileX >= sqGrid.width || tileY >= sqGrid.height))) {
    world.metrics.mapTileRejected++;
    return;
  }
  const w = PacketWriter.withOpcode(341, 3);
  w.u16(slotIdx);
  w.u8(tileY);
  w.u8(tileX);
  w.u8(itemObjId);
  w.u8(itemId);
  if (r.remaining >= 6) {
    w.u8(r.u8());
    w.u8(r.u8());
    w.u32(r.u32());
  } else if (isTwV34CoinRewardItem(itemId)) {
    // Real CA.exe C->S 370 (CA.exe.c:430191) sends strictly 6 B with no reward tail, while S->C 341
    // (sub_5E98A9, CA.exe.c:431331) unconditionally reads (u8 coinMult, u8 bonusFlag, u32 bonusVal)
    // when CItemAttr[itemId].attrs[2] is 97 (50..54) or 99 (37..47). Emit neutral 1x coin defaults
    // (sub_44DC47 L76992/77014) to prevent CReceivedPacketBase underflow and spurious CGOXTimes popups.
    w.u8(1);
    w.u8(0);
    w.u32(0);
  }
  broadcastSquare(world, w);
}

interface SquareItemDrop {
  itemId: number;
  itemObjId: number;
  tileY: number;
  tileX: number;
}

/**
 * Broadcast `S->C 342` (`CSquareStage::sub_5F09D7`, CA.exe.c:436895..436950) ground item spawns in Square:
 *   `u8 flag, u32 key, u8 cnt, cnt * (u8 itemId, u8 itemObjId, u8 tileY, u8 tileX)`.
 * Enforces `CA.exe` fixed bounds: `itemId < 116` (`CItemAttr`), `itemObjId < 250` (`sub_60B0CE` L462287 lacks
 * the `<= 0xF9` check), optional `square01` tile bounds when loaded, and `cnt <= sub_527F92(map)` (`49` on
 * `square01`; larger counts cause `sub_5F09D7` to silently drop the entire packet).
 */
export function broadcastSquareItemDrops(
  world: WorldState,
  drops: readonly SquareItemDrop[],
  flag = 0,
  key = (world.squareNextItemSeq++ >>> 0) || (world.squareNextItemSeq = 2, 1),
): void {
  const sqGrid = world.mapDestructibleGrids.get("square01");
  const maxBatch = sqGrid ? Math.min(255, sqGrid.width) : DEFAULT_SQUARE_MAX_DROPS_PER_PACKET;
  const valid: SquareItemDrop[] = [];
  for (const d of drops) {
    if (valid.length >= maxBatch) break;
    if (
      !Number.isInteger(d.itemId) ||
      d.itemId < 0 ||
      d.itemId >= TW_V34_ITEM_ATTR_COUNT ||
      !Number.isInteger(d.itemObjId) ||
      d.itemObjId < 0 ||
      d.itemObjId >= TW_V34_ITEM_BOX_COUNT ||
      !Number.isInteger(d.tileY) ||
      d.tileY < 0 ||
      d.tileY > 0xff ||
      !Number.isInteger(d.tileX) ||
      d.tileX < 0 ||
      d.tileX > 0xff
    ) {
      continue;
    }
    if (sqGrid && (d.tileX >= sqGrid.width || d.tileY >= sqGrid.height)) {
      continue;
    }
    valid.push(d);
  }
  if (valid.length === 0) return;
  const w = PacketWriter.withOpcode(342, 3);
  w.u8(flag & 0xff);
  w.u32(key >>> 0);
  w.u8(valid.length);
  for (const d of valid) {
    w.u8(d.itemId);
    w.u8(d.itemObjId);
    w.u8(d.tileY);
    w.u8(d.tileX);
  }
  broadcastSquare(world, w);
}

/** C->S 371: Square speech bubble -> S->C 25 (sub_4CB8F4: str text, u8 strMode=0 literal). */
export function handleSquareBubble(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || !session.primary || r.remaining < 3) return;
  r.u8(); // sender slotIdx
  const text = world.filterChat(stripControlChars(r.str()).slice(0, 120)).trim();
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
  if (session.primary && !world.allowSquareAction(session.primary.account.id)) return;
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
  if (session.squareSlot < 0 || session.roomId !== null || r.remaining < 4) return;
  if (session.primary && !world.allowSquareAction(session.primary.account.id)) return;
  r.u16(); // client slotIdx (use authoritative session.squareSlot)
  const tileX = r.u8();
  const tileY = r.u8();
  const sqGrid = world.mapDestructibleGrids.get("square01");
  if (
    tileX >= (sqGrid?.width ?? MAX_SQUARE_TILE_X) ||
    tileY >= (sqGrid?.height ?? MAX_SQUARE_TILE_Y) ||
    (sqGrid && sqGrid.staticMask[tileY * sqGrid.width + tileX] !== 0)
  ) {
    if (sqGrid) world.metrics.mapTileRejected++;
    sendDominoError(session, 344, 1);
    return;
  }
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
  // A wrapped counter must not overwrite a live chain: clients ignore duplicate
  // SC 346 IDs. At most 63 IDs are occupied here, so the search is bounded.
  let dominoId = 0;
  for (let i = 0; i <= MAX_DOMINO_CHAINS; i++) {
    const candidate = (world.squareNextDominoId++ >>> 0) || (world.squareNextDominoId = 2, 1);
    if (!world.squareDominoes.has(candidate)) {
      dominoId = candidate;
      break;
    }
  }
  if (dominoId === 0) {
    sendDominoError(session, 344, 4);
    return;
  }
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
    updatedAtMs: Date.now(),
  });
  const w = PacketWriter.withOpcode(346, 3);
  w.u32(dominoId);
  w.u8(tileX);
  w.u8(tileY);
  broadcastSquare(world, w);
}

/** C->S 382 (sub_5EB200): Square object/tile batch sync (u8 a, u8 b, u16 cnt, cnt*(u8, u8)). */
export function handleSquareMiscSync(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.primary && !world.allowRoomAction(session.primary.account.id)) return;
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
 * rejects untracked `dominoId`, reverse (`|dir - prev| == 2` per sub_5F59E6) / non-adjacent moves
 * with S->C 345(1) (`DominoInvalid`), ignited chains with S->C 345(3), and full chains with S->C 345(4).
 */
export function handleSquareExtraInteract(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.squareSlot < 0 || session.roomId !== null || r.remaining < 8) return;
  if (session.primary && !world.allowSquareAction(session.primary.account.id)) return;
  r.u16(); // client slotIdx (use authoritative session.squareSlot)
  const slotIdx = session.squareSlot;
  const dominoId = r.u32();
  const tileX = r.u8();
  const tileY = r.u8();
  const sqGrid = world.mapDestructibleGrids.get("square01");
  if (
    tileX >= (sqGrid?.width ?? MAX_SQUARE_TILE_X) ||
    tileY >= (sqGrid?.height ?? MAX_SQUARE_TILE_Y) ||
    (sqGrid && sqGrid.staticMask[tileY * sqGrid.width + tileX] !== 0)
  ) {
    if (sqGrid) world.metrics.mapTileRejected++;
    sendDominoError(session, 345, 1);
    return;
  }

  pruneExpiredDominoes(world);
  const chain = world.squareDominoes.get(dominoId);
  if (!chain) {
    sendDominoError(session, 345, 1);
    return;
  }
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
  chain.updatedAtMs = Date.now();

  const w = PacketWriter.withOpcode(347, 3);
  w.u16(slotIdx);
  w.u32(dominoId);
  w.u8(dir & 0xff);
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
      if (session.primary && !world.allowSquareAction(session.primary.account.id)) return;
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
    const destCh = resolveSquarePkChannel(world, targetAlive.session, session);
    if (destCh) {
      const pkMapId = world.config.economy.squarePkMapId;
      const pkMaxPlayers = Math.max(
        session.players.length + targetAlive.session.players.length,
        world.mapDefMap.get(pkMapId)?.maxPlayers ?? 8,
      );
      pkRoom = world.createRoom({
        channelId: destCh.id,
        channelType: destCh.channelType,
        kind: "battle",
        title: "廣場 PK 對決",
        password: "",
        gameMode: 0,
        roomOption: 0,
        mapId: pkMapId,
        maxPlayers: pkMaxPlayers,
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
  const p = session.primary;
  if (p && !world.allowSquareAction(p.account.id)) return;
  const ch = resolveSquareTargetChannel(world, session);
  if (!ch) return;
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
  const pkMapId = world.config.economy.squarePkMapId;
  const shortcutMaxPlayers = Math.max(session.players.length, world.mapDefMap.get(pkMapId)?.maxPlayers ?? 8);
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
      mapId: pkMapId,
      maxPlayers: shortcutMaxPlayers,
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

function buildSquarePlayerPacket(world: WorldState, opcode: number, sp: SquarePlayerState, channelType: number): PacketWriter | null {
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
    channelType,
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
