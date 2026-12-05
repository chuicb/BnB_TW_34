/**
 * Phase 1: Login server & initial sync / registration / channel handoff handlers.
 * Every emitted S->C opcode & field order is audited directly against CA.exe.c (TW v34).
 *
 * Covers:
 *   C->S  0  Resource version sync -> S->C 192, 2, 1, 51 (Mode 3, NO 67 in TW!)
 *   C->S  2  Login auth (1P/2P, encStr 0x11223344 / 0x44332211) -> S->C 4 (sub_5D5042 / sub_5D346B)
 *   C->S  3  Duplicate name check -> S->C 5 (sub_5D2FD8: u8 status)
 *   C->S  4  Register account / create character -> S->C 6 (sub_5D4D12: u8 status)
 *   C->S  5  Select channel -> S->C 7 (sub_5D7652: host-order u32 IPv4 + u16 port)
 *   C->S  6  Channel / square / reconnect token auth -> bootstrap burst
 *   C->S  9  Request server/channel list -> S->C 10 (sub_65CE39: u8, [stream]) + S->C 12 (sub_65D0EF)
 *   C->S 10  Post-login confirm -> S->C 12
 *   C->S 12  Leave channel / return to select server
 *   C->S 29  Secondary auth / SSN check -> S->C 33
 *   C->S 31  Secondary/re-auth encrypted credentials -> S->C 4
 *   C->S 34  Extended register duplicate check -> S->C 35
 *   C->S 35  Extended register -> S->C 36
 *   C->S 36  Change password -> S->C 37
 *   C->S 37  Shop / Market session token auth -> S->C 64, 65, 66, 196, 198, 199, 202
 *   C->S 45  Secondary login sub-request -> ack
 *   C->S 46  PC-bang / region notice ack
 *   C->S 82  Channel lobby init ready -> S->C 256 (sub_4C51BC), room list (S->C 70 + 87[]), MOTD (S->C 21)
 */

import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import { writeInventoryItem, writeUserSummary } from "../codec/structs.ts";
import { ENC_STR_KEY_PASS, ENC_STR_KEY_USER, ipv4ToHostU32 } from "../config.ts";
import type { ClientSession } from "../net/session.ts";
import type { WorldState } from "../state/world.ts";
import { sendSystemNotice } from "./common.ts";
import { sendRoomListPage } from "./lobby.ts";
import { leaveCurrentRoom } from "./room.ts";
import { sendSquareBootstrap } from "./square.ts";

/**
 * C->S 0: initial client resource version sync -> S->C 192, 2, 1, 51 (all Mode 3).
 * Streams the real .ssd SmartStream (u8 1 + SmartStream) when a client sends a non-zero
 * hash that differs from the loaded asset's streamHash/fileAdler32; otherwise sends u8 0.
 * Note: S->C 67 is omitted in TW v34 because HasFlag(37) == False!
 */
export function handleVersionSync(world: WorldState, session: ClientSession, r: PacketReader): void {
  // TW v34 sends 4 x u32: verTableA, csysstrVer, filterVer, dynImgVer
  let csysstrVer = 0;
  let filterVer = 0;
  let dynImgVer = 0;
  if (r.remaining >= 16) {
    r.u32(); // verTableA (S->C 192)
    csysstrVer = r.u32(); // S->C 2 (sub_65814A: csysstr.ssd)
    filterVer = r.u32(); // S->C 1 (sub_660D5A: filterstr.ssd)
    dynImgVer = r.u32(); // S->C 51 (sub_64F1EA: fxdynimginfo.ssd)
  }

  const syncTable = (
    op: 192 | 2 | 1 | 51,
    clientVer: number,
    asset?: { encoded: Uint8Array; fileAdler32: number; streamHash: number },
  ): void => {
    const p = PacketWriter.withOpcode(op, 3);
    if (
      asset &&
      clientVer !== 0 &&
      clientVer !== asset.streamHash &&
      clientVer !== asset.fileAdler32
    ) {
      p.u8(1); // needUpdate = 1 (sub_65814A / sub_660D5A / sub_64F1EA)
      p.smartStream(asset.encoded);
    } else {
      p.u8(0); // up-to-date
    }
    session.send(p);
  };

  syncTable(192, 0, undefined);
  syncTable(2, csysstrVer, world.ssdAssets.csysstr);
  syncTable(1, filterVer, world.ssdAssets.filterstr);
  syncTable(51, dynImgVer, world.ssdAssets.fxdynimginfo);
}

/** Shared login credential processor for C->S 2 and C->S 31. */
export async function handleLoginAuth(
  world: WorldState,
  session: ClientSession,
  r: PacketReader,
  hasClientTrailer: boolean,
): Promise<void> {
  const playerCount = Math.min(2, Math.max(1, r.u8()));
  const creds: Array<{ username: string; password: string }> = [];
  for (let i = 0; i < playerCount; i++) {
    const username = r.encStr(ENC_STR_KEY_USER).trim();
    const password = r.encStr(ENC_STR_KEY_PASS);
    creds.push({ username, password });
  }
  if (hasClientTrailer && r.remaining >= 24) {
    r.raw(16); // clientHashOrMac
    r.u32(); // loginParam
    r.u32(); // localIpv4
  }

  const authed: ClientSession["players"] = [];

  for (const c of creds) {
    if (!c.username || c.username.length > 32) {
      sendLoginFail(session, 1); // ErrLoginNotRegistered
      return;
    }
    const res = await world.db.verifyLogin(c.username, c.password, world.config.autoRegister);
    if (!res.ok) {
      if (res.code === "not_found" || res.code === "wrong_password") {
        // CA.exe sub_5D5042: code 1 = ErrLoginNotRegistered ("帳號或密碼錯誤")
        sendLoginFail(session, 1);
      } else {
        // code 4 = ErrLoginConnectionForbidden
        const ban = PacketWriter.withOpcode(4, 3);
        ban.u8(4);
        ban.u8(0); // permanent (non-until)
        session.send(ban);
      }
      return;
    }

    // Kick duplicate login on another channel session if present
    const dup = world.findOnlineByAccountId(res.account.id, "channel");
    if (dup && dup !== session) {
      const kick = PacketWriter.withOpcode(14, 3);
      kick.u8(1);
      dup.send(kick);
      leaveCurrentRoom(world, dup);
      dup.close();
    }

    const token = world.issueAuthToken({
      accountId: res.account.id,
      charId: res.character.id,
      username: res.account.username,
      nickname: res.character.nickname,
      targetChannelId: world.config.channels[0]?.id ?? 1,
      targetChannelType: world.config.channels[0]?.channelType ?? 43,
    });
    authed.push({
      authKey: token.authKey,
      account: res.account,
      character: res.character,
    });
  }

  session.players = authed;
  session.stage = "select_server";

  // S->C 4 (sub_5D5042 -> sub_5D346B) — exact TW v34 20-field per-player layout!
  const w = PacketWriter.withOpcode(4, 3);
  w.u8(0); // result = 0 (success -> sub_5D346B)
  w.u16(0); // serverFlag
  w.u8(authed.length); // playerCount (1 or 2)
  for (const p of authed) {
    const ch = p.character;
    w.u32(p.authKey); // authKey
    w.u32(ch.id); // userUid
    w.u16(ch.char_id); // charInfoA
    w.u16(ch.level); // level
    w.u32(ch.exp); // exp
    w.u32(ch.lucci); // lucci
    w.str(ch.nickname); // nickname
    w.u8(ch.gender); // gender
    w.str(ch.custom_title); // extra / custom title
    w.u32(ch.guild_id); // guildId
    w.u8(ch.guild_grade); // guildGrade
    w.u16(0); // emblemA
    w.u8(0); // flagA
    // HasFlag(30) TW=True: 2 x u16
    w.u16(0);
    w.u16(0);
    w.u32(0); // points
    w.u8(0); // flagB
    w.u8(0); // flagC
    w.u32(ch.title_style); // titleStyle / extraDword
    w.u8(0); // flagD
  }
  // sub_5D346B trailer: 4 x u8, u16, u8
  w.u8(0); // +288
  w.u8(0); // +292
  w.u8(0); // v64
  w.u8(0); // +368
  w.u16(0); // +512
  w.u8(0); // +680
  // sub_655101 (KR IsNation(1)) skipped in TW v34
  // sub_6550AD (HasFlag(8) TW=True) -> sub_6631A6: u32 badgeCount
  w.u32(0);
  session.send(w);

  sendServerList(world, session, true);
}

/** sub_5D5042: 1=ErrLoginNotRegistered, 2=ErrLoginAlready, 3=ErrLoginUnknown. */
function sendLoginFail(session: ClientSession, code: number): void {
  const w = PacketWriter.withOpcode(4, 3);
  w.u8(code);
  session.send(w);
}

/** C->S 3: check duplicate account/nickname -> S->C 5 (sub_5D2FD8: u8 status). */
export function handleCheckDuplicate(world: WorldState, session: ClientSession, r: PacketReader): void {
  const name = r.str().trim();
  const taken = name.length === 0 || world.db.findAccountByUsername(name) !== null || world.db.isNicknameTaken(name);
  const w = PacketWriter.withOpcode(5, 3);
  w.u8(taken ? 1 : 0);
  session.send(w);
}

/** C->S 4: register new account -> S->C 6 (sub_5D4D12: u8 status). */
export async function handleRegister(world: WorldState, session: ClientSession, r: PacketReader): Promise<void> {
  const id = r.str().trim();
  const pwd = r.str();
  if (r.remaining > 0) r.str();
  if (r.remaining > 0) r.str();
  if (r.remaining > 0) r.str();
  const gender = r.remaining >= 1 ? r.u8() : 0;

  if (!id || !pwd || world.db.findAccountByUsername(id) !== null || world.db.isNicknameTaken(id)) {
    const w = PacketWriter.withOpcode(6, 3);
    w.u8(1);
    session.send(w);
    return;
  }
  await world.db.createAccount(id, pwd, id, gender);
  const w = PacketWriter.withOpcode(6, 3);
  w.u8(0);
  session.send(w);
}

/** C->S 29: Secondary auth / SSN verify -> S->C 33 (u8 0 = verified). */
export function handleSecondaryAuth(session: ClientSession, r: PacketReader): void {
  if (r.remaining > 0) r.raw(r.remaining);
  const w = PacketWriter.withOpcode(33, 3);
  w.u8(0);
  session.send(w);
}

/** C->S 34: extended register duplicate check -> S->C 35. */
export function handleExtCheckDuplicate(world: WorldState, session: ClientSession, r: PacketReader): void {
  const checkType = r.u8();
  const value = r.str().trim();
  const taken = value.length === 0 || world.db.findAccountByUsername(value) !== null || world.db.isNicknameTaken(value);
  const w = PacketWriter.withOpcode(35, 3);
  w.u8(checkType);
  w.u8(taken ? 1 : 0);
  session.send(w);
}

/** C->S 35: extended register -> S->C 36. */
export async function handleExtRegister(world: WorldState, session: ClientSession, r: PacketReader): Promise<void> {
  const id = r.str().trim();
  const pwd = r.str();
  for (let i = 0; i < 3 && r.remaining > 0; i++) r.str();
  const gender = r.remaining >= 1 ? r.u8() : 0;
  if (!id || !pwd || world.db.findAccountByUsername(id) !== null) {
    const w = PacketWriter.withOpcode(36, 3);
    w.u8(1);
    session.send(w);
    return;
  }
  await world.db.createAccount(id, pwd, id, gender);
  const w = PacketWriter.withOpcode(36, 3);
  w.u8(0);
  session.send(w);
}

/** C->S 36: Change account password -> S->C 37 (u8 0=ok, 1=wrong old password). */
export async function handleChangePassword(
  world: WorldState,
  session: ClientSession,
  r: PacketReader,
): Promise<void> {
  const p = session.primary;
  if (!p) return;
  const oldPwd = r.str();
  const newPwd = r.str();
  const ok = newPwd.length >= 1 && (await world.db.verifyAccountPassword(p.account.id, oldPwd));
  if (ok) {
    await world.db.updatePassword(p.account.id, newPwd);
  }
  const w = PacketWriter.withOpcode(37, 3);
  w.u8(ok ? 0 : 1);
  session.send(w);
}

/** S->C 10 (sub_65CE39: u8 needUpdate, [if !=0: SmartStream] — NO u32 version!). */
export function sendServerList(world: WorldState, session: ClientSession, forceUpdate = true): void {
  const p10 = PacketWriter.withOpcode(10, 3);
  if (forceUpdate) {
    p10.u8(1);
    p10.smartStream(world.channelListStream.encoded);
  } else {
    p10.u8(0);
  }
  session.send(p10);
  sendChannelUserCounts(world, session);
}

/** S->C 12 (sub_65D0EF: u16 chCnt, chCnt * u16 userCount). */
export function sendChannelUserCounts(world: WorldState, session: ClientSession): void {
  const p12 = PacketWriter.withOpcode(12, 3);
  p12.u16(world.config.channels.length);
  for (const ch of world.config.channels) {
    p12.u16(world.countChannelUsers(ch.id));
  }
  session.send(p12);
}

/** C->S 9: request server/channel list. */
export function handleRequestServerList(world: WorldState, session: ClientSession, r: PacketReader): void {
  const clientHash = r.remaining >= 4 ? r.u32() : 0;
  sendServerList(world, session, clientHash !== world.channelListStream.streamHash);
}

/** C->S 5: select channel -> S->C 7 (sub_5D7652: host-order u32 IPv4 + port!). */
export function handleSelectChannel(world: WorldState, session: ClientSession, r: PacketReader): void {
  const chType = r.u8();
  const chId = r.u32();
  const ch = world.getChannel(chId) ?? world.config.channels[0];
  if (!ch || !session.isAuthenticated) {
    const fail = PacketWriter.withOpcode(7, 3);
    fail.u8(0);
    fail.u8(chType);
    fail.u32(chId);
    fail.u32(0);
    fail.u16(0);
    session.send(fail);
    return;
  }

  for (const p of session.players) {
    const tok = world.authTokens.get(p.authKey);
    if (tok) {
      tok.targetChannelId = ch.id;
      tok.targetChannelType = ch.channelType;
    }
  }

  // CA.exe sub_5D7652 -> sub_6611CB -> htonl(ip): MUST send host-order u32 IPv4!
  const targetPort = ch.isSquare ? world.config.squarePort : world.config.channelPort;
  const w = PacketWriter.withOpcode(7, 3);
  w.u8(1); // ok = 1
  w.u8(ch.channelType);
  w.u32(ch.id);
  w.u32(ipv4ToHostU32(world.config.publicIp));
  w.u16(targetPort);
  session.send(w);
}

/**
 * C->S 6: session token auth on Channel / Square / Reconnect socket.
 * Supports all 3 client builder variants (A: 2-tuple, B: +u8, C: +guildId & 9-byte trailer).
 */
export function handleSessionAuth(world: WorldState, session: ClientSession, r: PacketReader): void {
  const count = Math.min(2, Math.max(1, r.u8()));
  const entries: Array<{ userId: string; authKey: number }> = [];
  const startPos = r.offset;

  let parsed = false;
  try {
    const tmp: Array<{ userId: string; authKey: number }> = [];
    for (let i = 0; i < count; i++) {
      const userId = r.str();
      const authKey = r.u32();
      r.u32(); // guildId
      tmp.push({ userId, authKey });
    }
    if (r.remaining === 9) {
      r.u8();
      r.u32();
      r.u32();
      entries.push(...tmp);
      parsed = true;
    }
  } catch {
    parsed = false;
  }

  if (!parsed) {
    r.seek(startPos);
    for (let i = 0; i < count; i++) {
      const userId = r.str();
      const authKey = r.u32();
      entries.push({ userId, authKey });
    }
  }

  const authed: ClientSession["players"] = [];
  let targetChannelId = world.config.channels[0]?.id ?? 1;
  let targetChannelType = world.config.channels[0]?.channelType ?? 43;

  for (const e of entries) {
    const tok = world.authTokens.get(e.authKey);
    if (!tok) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const account = world.db.getAccountById(tok.accountId);
    const character = world.db.getCharacterById(tok.charId);
    if (!account || !character) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    targetChannelId = tok.targetChannelId;
    targetChannelType = tok.targetChannelType;
    authed.push({ authKey: tok.authKey, account, character });
  }

  session.players = authed;
  session.channelId = targetChannelId;
  session.channelType = targetChannelType;

  if (session.service === "square") {
    sendSquareBootstrap(world, session);
    return;
  }

  sendChannelBootstrap(world, session);
}

/**
 * Emit the exact initial sync burst expected when entering a Channel server:
 *   S->C 16, 19, 48, 208 (BEFORE 206!), 206, 64, 196, 198, 13 (switches stage!), 78
 */
export function sendChannelBootstrap(world: WorldState, session: ClientSession): void {
  const ch = world.getChannel(session.channelId) ?? world.config.channels[0]!;
  const primary = session.primary!;

  // 1. S->C 16: player state / server time / active slots (sub_4DD3B1 + sub_617874)
  const p16 = PacketWriter.withOpcode(16, 3);
  p16.u8(0);
  p16.u8(0);
  p16.u32(primary.character.lucci);
  p16.u32(primary.account.cash_balance);
  p16.u32(Math.floor(Date.now() / 1000));
  p16.u32(ch.id);
  p16.u32(0);
  p16.str(world.config.motd);
  p16.u32(0);
  session.send(p16);

  // 2. S->C 19: CUserInfoMan::Parse (sub_676FA7) — cnt * (17 fields) + SINGLE trailing HasFlag(46) u32!
  const p19 = PacketWriter.withOpcode(19, 3);
  p19.u8(session.players.length);
  for (const p of session.players) {
    const c = p.character;
    p19.u16(c.level);
    p19.u8(c.gender);
    p19.u32(c.exp);
    p19.u8(c.char_id);
    p19.u8(0);
    p19.u32(c.lucci);
    p19.u32(c.wins);
    p19.u8(0);
    p19.u32(c.losses);
    p19.u8(0);
    p19.u16(0);
    p19.u8(0);
    p19.u8(0);
    p19.str(c.nickname);
    p19.u8(0);
    p19.u8(0);
    p19.u32(c.guild_id);
  }
  // HasFlag(46) TW=True: ONE trailing u32 outside the player loop!
  p19.u32(0);
  session.send(p19);

  // 3. S->C 48: CPermissionMan (sub_4BF108) — empty EOF loop
  session.sendEmpty(48);

  // 4. S->C 208: lobby params + map SmartStream Adler-32 hash (MUST precede S->C 206!)
  const p208 = PacketWriter.withOpcode(208, 3);
  p208.u8(1);
  p208.u32(world.mapListStream.streamHash);
  p208.u8(0);
  p208.u16(0);
  p208.u32(0);
  p208.u8(0);
  session.send(p208);

  // 5. S->C 206: map list SmartStream (sub_50BBA1)
  const p206 = PacketWriter.withOpcode(206, 3);
  p206.smartStream(world.mapListStream.encoded);
  session.send(p206);

  // 6. S->C 64: item catalog SmartStream (sub_61D6AF: direct SmartStream, NO u32 version!)
  sendItemCatalog(world, session);

  // 7. S->C 196: full inventory per player (sub_619550: u32 itemCnt + InventoryItem[])
  sendFullInventory(world, session);

  // 8. S->C 198: 8 quick-voice macros per player (sub_61B9DB)
  sendFullMacros(world, session);

  // 9. S->C 13: channel feature flags (sub_4DB6BE) -> transitions to CLobbyStage (11) or Square (20)
  const p13 = PacketWriter.withOpcode(13, 3);
  p13.u8(1); // HasFlag(17) TW=True
  p13.u8(1); // HasFlag(23) TW=True (UserMarket enabled)
  p13.u8(0);
  p13.u8(ch.isSquare ? 1 : 0);
  session.send(p13);

  // 10. S->C 78 (sub_4DB48D -> sub_6631B1: u32 entryCnt, entryCnt * (u32, str))
  const p78 = PacketWriter.withOpcode(78, 3);
  p78.u32(0);
  session.send(p78);

  session.stage = ch.isSquare ? "square" : "lobby";
}

/** S->C 64 (sub_61D6AF): direct SmartStream (no preceding u32 version). */
export function sendItemCatalog(world: WorldState, session: ClientSession): void {
  const p64 = PacketWriter.withOpcode(64, 3);
  p64.smartStream(world.itemCatalogStream.encoded);
  session.send(p64);
}

/** S->C 196 (sub_619550): u8 playerCnt, playerCnt * (u32 itemCnt, InventoryItem[]). */
export function sendFullInventory(world: WorldState, session: ClientSession): void {
  const p196 = PacketWriter.withOpcode(196, 3);
  p196.u8(session.players.length);
  for (const p of session.players) {
    const items = world.db.getInventory(p.character.id);
    p196.u32(items.length);
    for (const it of items) {
      writeInventoryItem(p196, it);
    }
  }
  session.send(p196);
}

/** S->C 198 (sub_61B9DB): u8 playerCnt, playerCnt * 8 * (u32 itemId, str text). */
export function sendFullMacros(world: WorldState, session: ClientSession): void {
  const p198 = PacketWriter.withOpcode(198, 3);
  p198.u8(session.players.length);
  for (const p of session.players) {
    const macros = world.db.getMacros(p.character.id);
    for (let i = 0; i < 8; i++) {
      const m = macros[i]!;
      p198.u32(m.item_id);
      p198.str(m.text);
    }
  }
  session.send(p198);
}

/** C->S 82: client requests initial lobby room list & self-info after S->C 78. */
export function handleChannelInitReady(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated) return;
  sendLobbySelfInfo(world, session);
  sendRoomListPage(world, session, 0);

  if (world.config.motd) {
    sendSystemNotice(session, world.config.motd);
  }
}

/** S->C 256 (sub_4C51BC): lobby self UserSummary card(s) (NOT S->C 71!). */
export function sendLobbySelfInfo(world: WorldState, session: ClientSession): void {
  const w = PacketWriter.withOpcode(256, 3);
  for (const p of session.players) {
    const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
    p.character = fresh;
    w.u8(1); // present
    writeUserSummary(w, fresh, world.db.getGuildName(fresh.guild_id), session.channelType);
    w.u32(fresh.lucci);
    w.u8(fresh.char_id);
  }
  session.send(w);
}

/** C->S 37: Shop / Market socket authentication. */
export function handleShopMarketAuth(world: WorldState, session: ClientSession, r: PacketReader): void {
  const destType = r.u8(); // 1 = shop, 2 = market
  const count = Math.min(2, Math.max(1, r.u8()));
  const authed: ClientSession["players"] = [];

  for (let i = 0; i < count; i++) {
    r.str(); // userId
    const authKey = r.u32();
    const tok = world.authTokens.get(authKey);
    if (!tok) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const account = world.db.getAccountById(tok.accountId);
    const character = world.db.getCharacterById(tok.charId);
    if (!account || !character) return;
    session.channelId = tok.targetChannelId;
    session.channelType = tok.targetChannelType;
    authed.push({ authKey: tok.authKey, account, character });
  }
  if (r.remaining >= 1) r.u8(); // subParam
  const shopVer = r.remaining >= 4 ? r.u32() : 0;

  session.players = authed;
  session.stage = destType === 2 ? "market" : "shop";

  // Send S->C 64 item catalog when client hash differs from current catalog
  if (shopVer !== world.itemCatalogStream.streamHash) {
    sendItemCatalog(world, session);
  }

  // S->C 65 & 66: category / promo streams
  const p65 = PacketWriter.withOpcode(65, 3);
  p65.smartStream(world.emptyListStream.encoded);
  session.send(p65);

  const p66 = PacketWriter.withOpcode(66, 3);
  p66.smartStream(world.emptyListStream.encoded);
  session.send(p66);

  sendFullInventory(world, session);
  sendFullMacros(world, session);

  // S->C 199 (sub_586535, TW IsNation(4)=False): u32 cashBalance, u8 flag
  const p199 = PacketWriter.withOpcode(199, 3);
  p199.u32(authed[0]!.account.cash_balance);
  p199.u8(0);
  session.send(p199);

  // If entering UserMarket (destType == 2), push initial Lucci & claimable balances
  if (destType === 2) {
    const ch = authed[0]!.character;
    const p281 = PacketWriter.withOpcode(281, 3);
    p281.u32(ch.lucci);
    session.send(p281);

    const p282 = PacketWriter.withOpcode(282, 3);
    p282.u32(world.db.getClaimableMarketLucci(ch.id));
    session.send(p282);
  }

  // S->C 202 (sub_60F3F8): u8 status, u32 a, u32 b (shop/market session ready)
  const p202 = PacketWriter.withOpcode(202, 3);
  p202.u8(0);
  p202.u32(0);
  p202.u32(0);
  session.send(p202);
}

/** C->S 12: leave current channel back to server select. */
export function handleLeaveChannel(world: WorldState, session: ClientSession): void {
  leaveCurrentRoom(world, session);
  session.stage = "select_server";
  sendServerList(world, session, false);
}
