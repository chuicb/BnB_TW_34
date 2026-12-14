/**
 * Unified C->S Mode 2 opcode dispatcher across Login, Channel/Game, Shop/Market, and Square sockets.
 * Covers all active TW v34 gameplay, lobby, room, battle mode, quest, shop, social, market, and square opcodes.
 */

import { PacketReader } from "../codec/packet.ts";
import type { ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";
import * as common from "./common.ts";
import * as game from "./game.ts";
import * as lobby from "./lobby.ts";
import * as login from "./login.ts";
import * as market from "./market.ts";
import * as room from "./room.ts";
import * as shop from "./shop.ts";
import * as social from "./social.ts";
import * as square from "./square.ts";

/** Opcodes permitted before session authentication completes (handshake, login, register, token auth, ping, telemetry). */
const PRE_AUTH_OPCODES = new Set([
  0, 2, 3, 4, 5, 6, 7, 8, 11, 13, 29, 31, 32, 33, 34, 35, 37, 39, 45, 46, 106, 358, 359, 363, 384, 394,
]);

/** Opcodes permitted on the Login TCP socket (port 3838). */
const LOGIN_SERVICE_OPCODES = new Set([
  0, 2, 3, 4, 5, 7, 8, 9, 10, 11, 13, 29, 31, 32, 33, 34, 35, 36, 39, 45, 46, 106, 358, 359, 363, 384, 394,
]);

/** Credential/registration opcodes strictly restricted to the Login TCP socket. */
const LOGIN_ONLY_OPCODES = new Set([2, 3, 4, 31, 34, 35]);

/** Square-stage opcodes strictly restricted to the Square TCP socket (port 3842). */
const SQUARE_ONLY_OPCODES = new Set([
  366, 367, 368, 369, 370, 371, 372, 373, 374, 375, 376, 379, 380, 382, 390, 391, 392,
]);

/**
 * TW v34 keeps a SINGLE main TCP connection (Login / Channel / Game / Shop / Market —
 * see `docs/packets/01_TRANSPORT_AND_CRYPTO.md` "雙 TCP Socket 架構"). The shop transition
 * (S→C 261 → C→S 37 → S→C 16) therefore rides the same channel (or, from stage 20, the square)
 * socket — exactly like GameGuard opcodes. Rejecting C→S 37 there deadlocks the client's
 * 商城 (CShopStageNew) entry. The dedicated shop TCP remains a legacy compatibility path.
 */
function isOpcodeAllowedForService(service: ClientSession["service"], opcode: number): boolean {
  if (service === "login") return LOGIN_SERVICE_OPCODES.has(opcode);
  if (LOGIN_ONLY_OPCODES.has(opcode)) return false;
  if (service === "channel") return !SQUARE_ONLY_OPCODES.has(opcode);
  if (service === "shop") {
    if (opcode === 388 || opcode === 389 || SQUARE_ONLY_OPCODES.has(opcode)) return false;
    if (opcode >= 74 && opcode <= 199 && opcode !== 105 && opcode !== 106) return false;
    return true;
  }
  if (service === "square") {
    if (opcode === 388) return false;
    // Allow C->S 37 (shop transition rides the active socket), C->S 76 (PK/shortcut room join)
    // and common 105/106; block lobby/match gameplay ops on Square socket.
    if (opcode >= 74 && opcode <= 199 && opcode !== 37 && opcode !== 76 && opcode !== 105 && opcode !== 106) return false;
    return true;
  }
  return false;
}

export async function dispatchClientPacket(
  world: WorldState,
  session: ClientSession,
  payload: Uint8Array,
): Promise<void> {
  if (payload.length < 2) return;
  const r = new PacketReader(payload, 2);
  const opcode = r.u16();

  if (!isOpcodeAllowedForService(session.service, opcode)) {
    return;
  }

  if (!session.isAuthenticated && !PRE_AUTH_OPCODES.has(opcode)) {
    return;
  }

  // Block unauthenticated C->S 29 secondary-password checks on non-login sockets
  // (still allowed on login pre-auth and on authenticated channel/shop sessions).
  if (!session.isAuthenticated && opcode === 29 && session.service !== "login") {
    return;
  }

  switch (opcode) {
    // ---- General / Login / Handoff (0..47) ----
    case 0:
      login.handleVersionSync(world, session, r);
      return;
    case 2:
      await login.handleLoginAuth(world, session, r, true);
      return;
    case 3:
      login.handleCheckDuplicate(world, session, r);
      return;
    case 4:
      await login.handleRegister(world, session, r);
      return;
    case 5:
      login.handleSelectChannel(world, session, r);
      return;
    case 6:
      login.handleSessionAuth(world, session, r);
      return;
    case 8:
      // Crash dump upload (sub_65941E/sub_65879D), not logout. Deliberately
      // discard the untrusted diagnostic bytes; never revoke session tokens.
      return;
    case 7:
    case 11:
    case 32:
    case 33:
    case 39:
    case 45:
    case 46:
    case 264:
    case 312:
    case 358:
    case 359:
    case 363:
    case 365:
    case 378:
    case 384:
    case 385:
    case 386:
    case 387:
    case 394:
      // Diagnostics, crash logs, HW spec, security/telemetry heartbeats & non-TW region/flag-gated opcodes:
      //   264 (L212243 HasFlag(14) TW=off), 312 (L470060 IsNation(1) KR), 365 (L194823 HasFlag(25) TW=off),
      //   378 (L434885 IsNation(1) KR), 385..387 (L410169/410215/411381 CLoginStageChina E-Card 2FA CN-only).
      return;
    case 9:
      login.handleRequestServerList(world, session, r);
      return;
    case 10:
      if (!session.isAuthenticated || !session.primary) return;
      if (!world.allowQueryBurst(session.primary.account.id)) return;
      login.sendChannelUserCounts(world, session);
      return;
    case 12:
      login.handleLeaveChannel(world, session);
      return;
    case 13:
      common.handlePing(session, r);
      return;
    case 16:
      common.handlePublicChat(world, session, r);
      return;
    case 20:
      common.handleWhisper(world, session, r);
      return;
    case 21:
      lobby.handleRoomInvite(world, session, r);
      return;
    case 22:
      common.handleSpeechBubble(world, session, r);
      return;
    case 29:
      await login.handleSecondaryAuth(world, session, r);
      return;
    case 31:
      await login.handleLoginAuth(world, session, r, false);
      return;
    case 34:
      login.handleExtCheckDuplicate(world, session, r);
      return;
    case 35:
      await login.handleExtRegister(world, session, r);
      return;
    case 36:
      await login.handleChangePassword(world, session, r);
      return;
    case 37:
      login.handleShopMarketAuth(world, session, r);
      return;
    case 43:
      common.handleQuestAdvance(world, session, r);
      return;
    case 44:
      common.handleQuestComplete(world, session, r);
      return;
    case 47:
      common.handleGuildChat(world, session, r);
      return;

    // ---- Lobby & Profile (64..82) ----
    case 64:
      lobby.handleAllUsersPage(world, session, r);
      return;
    case 65:
      common.handleSaveProfile(world, session, r);
      return;
    case 66:
      common.handleUserInfoQuery(world, session, r);
      return;
    case 67:
      lobby.handleRoomDetail(world, session, r);
      return;
    case 68:
      common.handleFindPlayer(world, session, r);
      return;
    case 70:
      lobby.handleDirectInvite(world, session, r);
      return;
    case 71:
      common.handleUpdateStatusFlag(world, session, r);
      return;
    case 72:
      common.handleMegaphone(world, session, r);
      return;
    case 73:
      common.handleSyncSelectedChar(world, session, r);
      return;
    case 74:
      lobby.handleLobbyRefresh(world, session, r);
      return;
    case 75:
      room.handleCreateRoom(world, session, r);
      return;
    case 76:
      room.handleJoinRoom(world, session, r);
      return;
    case 77:
      room.handleQuickJoin(world, session, r);
      return;
    case 78:
      room.handleLeaveRoom(world, session);
      return;
    case 79:
      lobby.handleWaitingUserList(world, session, r);
      return;
    case 80:
      room.handleCreatePracticeRoom(world, session, r);
      return;
    case 81:
      room.handleReturnToRoom(world, session, r);
      return;
    case 82:
      login.handleChannelInitReady(world, session);
      return;

    // ---- Prepare Room / Chatting / Exchange (83..106) ----
    case 83:
      room.handleUpdateRoomTitle(world, session, r);
      return;
    case 85:
      room.handleToggleReady(world, session, r);
      return;
    case 86:
      room.handleSelectMap(world, session, r);
      return;
    case 87:
      room.handleChangeTeam(world, session, r);
      return;
    case 88:
      room.handleChangeCharacter(world, session, r);
      return;
    case 89:
      room.handleSetAiSlot(world, session, r);
      return;
    case 90:
      room.handleSetSlotState(world, session, r);
      return;
    case 91:
      room.handleKickPlayer(world, session, r);
      return;
    case 92:
      room.handleVoteReply(world, session, r);
      return;
    case 93:
      room.handleStartGame(world, session, r);
      return;
    case 94:
      room.handleDelegateHost(world, session, r);
      return;
    case 95:
      room.handleRoomEmoticon(world, session, r);
      return;
    case 96:
      room.handlePracticeLevel(world, session, r);
      return;
    case 97:
      common.handleTeamChat(world, session, r);
      return;
    case 98:
      room.handleRoomOptionToggle(world, session, r);
      return;
    case 99:
      room.handleChattingRoomDisplay(world, session, r);
      return;
    case 100:
      room.handleExchangeAction(world, session, r);
      return;
    case 101:
      room.handleExchangeTargetConfirm(world, session, r);
      return;
    case 103:
      room.handleRoomMiscAction(world, session, r);
      return;
    case 104:
      lobby.handleRoomInviteReply(world, session, r);
      return;
    case 105:
      common.handleReportPlayer(world, session, r);
      return;
    case 106:
      common.handleRequestServerTime(session);
      return;

    // ---- Active Battle & Mode Components (107..159) ----
    case 107:
      game.handlePlaceBomb(world, session, r);
      return;
    case 108:
      game.handleKickBomb(world, session, r);
      return;
    case 109:
      game.handleExplodeBomb(world, session, r);
      return;
    case 110:
      game.handlePushBlock(world, session, r);
      return;
    case 111:
      game.handlePickItem(world, session, r);
      return;
    case 112:
      game.handleDestroyItem(world, session, r);
      return;
    case 113:
      game.handlePlayerBattleEvent(world, session, r);
      return;
    case 114:
      game.handleStageClearItems(world, session, r); // -> S->C 154 (NOT 153 loop!)
      return;
    case 115:
      game.handleNpcStateChange(world, session, r); // host -> S->C 179 (3 B)
      return;
    case 116:
      game.handleNpcAttack(world, session, r); // -> S->C 152 (2 B)
      return;
    case 117:
      game.handleNpcScriptEvent(world, session, r); // 7 structured subCmds (no destructive S->C 180)
      return;
    case 118:
      game.handleMonsterAction(world, session, r); // 4 structured subCmds (no destructive S->C 180)
      return;
    case 119:
      // Unused in TW v34
      return;
    case 120:
      game.handleRabbitScriptEvent(world, session, r); // CGORabbit (no destructive S->C 180)
      return;
    case 121:
      game.handleInteractiveTile(world, session, r); // -> S->C 148 (1 or 8 B)
      return;
    case 122:
      game.handleGroundEffect(world, session, r); // -> S->C 149 (3 B)
      return;
    case 123:
      game.handleGameBubble(world, session, r);
      return;
    case 124:
      game.handleTileKick(world, session, r);
      return;
    case 126:
      game.handlePortalTrigger(world, session, r); // -> S->C 184 (4 B)
      return;
    case 127:
      game.handleNpcDeath(world, session, r); // -> S->C 160 (1 B)
      return;
    case 128:
      game.handleNextStageRequest(world, session, r); // -> S->C 169 (7 or 15 B)
      return;
    case 129:
      game.handleRaceCheckpoint(world, session, r); // no fabricated tile-action echo
      return;
    case 130:
      game.handleMapLoaded(world, session);
      return;
    case 131:
      if (r.remaining > 0) {
        game.handleStageClearWaveStart(world, session, r); // -> S->C 171
      } else {
        game.handleMapLoaded(world, session);
      }
      return;
    case 132:
      game.handleDropItems(world, session, r);
      return;
    case 133:
      game.handleBonusRewardDrop(world, session, r); // host -> S->C 176
      return;
    case 134:
      game.handlePickLucciBrick(world, session, r);
      return;
    case 135:
      game.handleSlideBomb(world, session, r);
      return;
    case 138:
      game.handleNetSyncEvent(world, session, r);
      return;
    case 139:
      game.handlePaintTiles(world, session, r); // -> S->C 181 (cnt, cnt*(x,y,slot))
      return;
    case 140:
      game.handleTerritoryCapture(world, session, r); // -> S->C 182 (+scorePerTile, +objId)
      return;
    case 141:
      game.handleModeTimerDone(world, session); // timer completion (no S->C 182 underflow)
      return;
    case 142:
      // C->S 142 (sub_608911): client inventory count sync (u8 slot, u8 itemId, u8 count); no S->C echo
      return;
    case 143:
      game.handlePlayerSpecialInteract(world, session, r); // -> S->C 183 (4 B)
      return;
    case 144:
      // C->S 144 (sub_60A86F): named item trigger (str itemName, u8 slot, u8 itemId); no S->C 184 echo
      return;
    case 145:
      game.handleRespawn(world, session, r);
      return;
    case 146:
      game.handleMatchEndAck(world, session, r);
      return;
    case 147:
      game.handleTimebombEvent(world, session, r);
      return;
    case 151:
      room.handleResyncRoom(world, session);
      return;
    case 154:
      game.handleBattleSyncGeneric(world, session, r); // -> S->C 278 (structured)
      return;
    case 155:
      game.handleScriptBomb(world, session, r); // -> S->C 270 (12 B, type first, no objId)
      return;
    case 156:
      game.handleAiBattleVoice(world, session, r); // -> S->C 272 (6 B)
      return;
    case 158:
      // C->S 158 (sub_4F89AF): mid-game snapshot request (HasFlag(56) TW=disabled); no-op
      return;
    case 159:
      game.handleAiBattleSpecialItem(world, session, r); // -> S->C 279 (full structured reply)
      return;
    case 136:
    case 137:
    case 148:
    case 149:
    case 150:
      // 136: Battle FPS stats (5×u32, docs/packets/03 §136)
      // 137: map/event spawn report (u16 event type + raw(24) spawn descriptor; sub_5FB44C L446664 — verified 8 callsites, docs/packets/03 §137 / docs/inventory/F_CONCERNS_RESOLVED.md §F-14; NOT UDP/NAT)
      // 148: UDP peer timeout / relay-switch report (peerId u8, elapsedMs u32, flag u8; sub_5FE581)
      // 149: bomb sync error telemetry (docs/packets/03 §149)
      // 150: UDP peer disconnect report (peerId u8; relay endpoints pruned via TCP-session room check + TTL sweep instead; sub_5FE581)
      // all silent no-ops (server-authoritative spawns & relay-based P2P, see net/udp.ts)
      return;
    case 157:
      // C->S 157 anti-stuck report (sub_50D681 / sub_50F769): client reports an
      // entity stalled for >10s (0x2710 ms after >=12 consecutive stuck checks,
      // or standing on blocked tiles >10s). Payload: u16 type(0|1), u16
      // sub_62BECD(dword_8D1814, 0) -- anti-cheat protected counter, NOT a user
      // id -- u16 slotIdx [, u16 count, count x (u16 x, u16 y)]. Positions are
      // client-authoritative in this server and there is no anti-desync
      // reconciliation to apply -> silently drop. NOT FPS/NAT telemetry.
      return;

    // ---- Shop, Inventory, Gifts, Coupons, Gacha, MyPage, Basket (258..326) ----
    case 258:
      shop.handleShopBanner(world, session);
      return;
    case 272:
      if (session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
      shop.handleQueryBalance(world, session);
      return;
    case 273:
      shop.handleBuyShopItem(world, session, r);
      return;
    case 274:
      shop.handleDeleteItem(world, session, r);
      return;
    case 275:
      shop.handleShopItemCheck(world, session, r);
      return;
    case 277:
      shop.handleSaveEquipment(world, session, r);
      return;
    case 278:
      shop.handleSetMacro(world, session, r);
      return;
    case 279:
      shop.handleBatchUpdateItemText(world, session, r);
      return;
    case 280:
      shop.handleRequestFxStock(world, session);
      return;
    case 281:
      shop.handleRequestChargeUrl(world, session);
      return;
    case 282:
      shop.handleRequestStringTable(world, session);
      return;
    case 283:
      shop.handleSendGift(world, session, r);
      return;
    case 284:
      shop.handleRedeemCoupon(world, session, r);
      return;
    case 285:
      shop.handleExtendItem(world, session, r);
      return;
    case 286:
      shop.handleSellItem(world, session, r);
      return;
    case 287:
      shop.handleRenameCharacter(world, session, r);
      return;
    case 288:
      shop.handleListGifts(world, session);
      return;
    case 289:
      shop.handleClaimGift(world, session, r);
      return;
    case 291:
      shop.handleRejectGift(world, session, r);
      return;
    case 292:
      shop.handleQueryTargetIntro(world, session, r);
      return;
    case 293:
      shop.handleQueryTargetWardrobe(world, session, r);
      return;
    case 295:
      shop.handleUpdateIntro(world, session, r);
      return;
    case 296:
      // sub_58D1EB (L357921): target player intro query in profile dialog (expects S->C 222 sub_58DBB5)
      shop.handleQueryTargetIntro(world, session, r);
      return;
    case 297:
    case 304:
      // sub_4E2C22 (lobby enter) & sub_4EF2D0 (L212387, KR-only IsNation(1)): silent no-op (avoid spurious S->C 224!)
      return;
    case 298:
    case 305:
      // sub_58454F (shop 1P/2P) & CStage::sub_4DE3F0 (open MyPage from non-shop) -> S->C 224 (sub_598B49 -> sub_595CD2)
      shop.handleMyPageShopSync(world, session);
      return;
    case 299:
      // sub_4C487E (L175127, lobby podium top-3) -> S->C 240 (sub_4C5168, max 3 UserSummary slots at CUserMap+8388)
      login.sendLobbyTopUsers(world, session);
      return;
    case 300:
      social.handleSendMemo(world, session, r);
      return;
    case 301:
      social.handleListMemos(world, session, r);
      return;
    case 302:
      social.handleDeleteMemo(world, session, r);
      return;
    case 303:
      social.handleDeleteAllMemos(world, session, r);
      return;
    case 306:
      social.handleCoupleQuery(world, session);
      return;
    case 307:
      social.handleCouplePropose(world, session, r);
      return;
    case 308:
      social.handleCoupleReply(world, session, r);
      return;
    case 309:
      social.handleCoupleBreak(world, session, r);
      return;
    case 310:
      shop.handleGachaponSpin(world, session, r);
      return;
    case 311:
    case 313:
    case 314:
    case 315:
    case 316:
    case 317:
    case 318:
    case 320:
    case 325:
      shop.handleShopExtQuery(world, session, opcode, r);
      return;
    case 319:
      lobby.handleRequestShopRedirect(world, session, r);
      return;
    case 326:
      lobby.handleRequestMarketRedirect(world, session);
      return;
    case 321:
    case 327:
      market.handleMarketEnter(world, session);
      return;
    case 324:
      // C->S 324 "leave UserMarket" (CUserMarketStage::sub_5DEE00, L422647): the client exits the
      // market stage locally and only informs the server; CA.exe expects no S->C reply (the 8D1814
      // side effect is host-local stage transition). We mirror that by resetting detached channel
      // sessions back to the lobby stage marker and emitting nothing.
      if (session.service === "channel" && session.channelId > 0 && session.roomId === null) {
        session.stage = "lobby";
      }
      return;

    // ---- UserMarket (328..333) ----
    case 328:
      market.handleMarketBrowse(world, session, r);
      return;
    case 329:
      market.handleMarketList(world, session, r);
      return;
    case 330:
      market.handleMarketCancel(world, session, r);
      return;
    case 331:
      market.handleMarketSearch(world, session, r);
      return;
    case 332:
      market.handleMarketClaim(world, session, r);
      return;
    case 333:
      market.handleMarketBuy(world, session, r);
      return;

    // ---- Guild (335..357) ----
    case 335: {
      if (r.remaining < 5) return;
      const playerIdx = r.u8();
      social.handleGuildBasicInfo(world, session, r.u32(), playerIdx);
      return;
    }
    case 336:
      social.handleGuildList(world, session, r);
      return;
    case 337:
      social.handleGuildBoardList(world, session, r);
      return;
    case 338:
      social.handleGuildBoardAction(world, session, r);
      return;
    case 339:
      social.handleGuildMemberAction(world, session, r);
      return;
    case 340:
      social.handleGuildApply(world, session, r);
      return;
    case 341:
      social.handleGuildQuit(world, session, r);
      return;
    case 342:
      social.handleGuildCreate(world, session, r);
      return;
    case 343:
      social.handleGuildSearch(world, session, r);
      return;
    case 344:
      social.handleGuildSearchMembers(world, session, r);
      return;
    case 345:
      social.handleGuildMembers(world, session, r, 301);
      return;
    case 346:
      social.handleGuildMembers(world, session, r, 302);
      return;
    case 347:
      social.handleGuildRequestList(world, session, r);
      return;
    case 348:
      social.handleGuildNoticeList(world, session, r);
      return;
    case 350: {
      if (r.remaining < 6) return;
      r.str();
      if (r.remaining < 4) return;
      social.handleGuildInfo(world, session, r.u32());
      return;
    }
    case 349:
      social.handleGuildCheckName(world, session, r);
      return;
    case 352:
      social.handleGuildUpdateSettings(world, session, r);
      return;
    case 353:
      social.handleGuildWaitSummary(world, session, r);
      return;
    case 354:
      social.handleGuildInvite(world, session, r);
      return;
    case 355:
      social.handleGuildCancelWait(world, session, r);
      return;
    case 356:
      social.handleGuildPendingCount(world, session, r);
      return;
    case 357:
      social.handleGuildInviteReply(world, session, r);
      return;

    // ---- GM / Square / Misc (364..394) ----
    case 364:
      common.handleSlashCommand(world, session, r);
      return;
    case 366:
      square.handleSquareSyncRequest(world, session);
      return;
    case 367:
      square.handleSquareReady(world, session);
      return;
    case 368:
      square.leaveSquare(world, session);
      return;
    case 369:
      square.handleSquareBomb(world, session, r);
      return;
    case 370:
      square.handleSquarePickItem(world, session, r);
      return;
    case 371:
      square.handleSquareBubble(world, session, r);
      return;
    case 372:
      square.handleSquareMove(world, session, r);
      return;
    case 373:
      square.handleSquareEmoticon(world, session, r);
      return;
    case 374:
    case 392:
      square.handleSquareState(world, session, r);
      return;
    case 375:
      square.handleSquareTileInteract(world, session, r);
      return;
    case 376:
      square.handleSquareExtraInteract(world, session, r);
      return;
    case 377:
      shop.handleUseGuildMarkItem(world, session, r);
      return;
    case 383:
      shop.handleUseGuildLimitItem(world, session, r);
      return;
    case 382:
      square.handleSquareMiscSync(world, session, r);
      return;
    case 379:
      square.handleSquareChallenge(world, session, r);
      return;
    case 380:
      square.handleSquareChallengeReply(world, session, r);
      return;
    case 388:
      lobby.handleRequestSquareRedirect(world, session);
      return;
    case 389:
      lobby.handleReturnFromSquare(world, session);
      return;
    case 390:
    case 391:
      square.handleSquareRoomShortcut(world, session);
      return;
    case 393:
      social.handleMarkMemoRead(world, session, r);
      return;

    default:
      world.logger.debug("packet.unhandled", {
        service: session.service,
        sessionId: session.id,
        opcode,
        bytes: payload.length,
      });
  }
}
