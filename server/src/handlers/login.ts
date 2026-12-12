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
 *   C->S 37  Shop / Market session token auth -> S->C 64, 65, 66, 196, 198, 199, [281, 282], 16
 *   C->S 45  Secondary login sub-request -> ack
 *   C->S 46  PC-bang / region notice ack
 *   C->S 82  Channel lobby init ready -> S->C 256 (sub_4C51BC), room list (S->C 70 + 87[]), MOTD (S->C 21)
 */

import { findChannelByWireIdentity } from "../codec/channelIdentity.ts";
import { type PacketReader, PacketWriter } from "../codec/packet.ts";
import {
  clampCoupleRingLevel,
  clampFiniteUInt,
  toClientGuildGrade,
  TW_TZ_OFFSET_MS,
  writeInventoryItem,
  writeUserSummary,
} from "../codec/structs.ts";
import { ENC_STR_KEY_PASS, ENC_STR_KEY_USER, ipv4ToHostU32 } from "../config.ts";
import { MAX_RX_PACKET_LEN } from "../crypto/framing.ts";
import { type InventoryRow, isInventoryEquipped, isInventoryExpired, PERMANENT_BAN_THRESHOLD_MS } from "../db/database.ts";
import type { ClientSession } from "../net/session.ts";
import { foldAsciiLower, tallyChannelUsers, type WorldState } from "../state/world.ts";
import { codePointLength, MAX_PASSWORD_LEN, MAX_TARGET_NAME_LEN, TW34_NAME_MAX } from "../util/text.ts";
import { hasUnencodableCp950 } from "../codec/cp950.ts";
import { normIp } from "../util/net.ts";
import { sanitizeTwV34CharId, sendSystemNotice } from "./common.ts";
import { sendRoomListPage } from "./lobby.ts";
import { leaveCurrentRoom } from "./room.ts";
import { abortIncomingCoupleProposals } from "./social.ts";
import { leaveSquare, sendSquareBootstrap } from "./square.ts";

/** Clear transient per-socket invite / return-to-room ACL state so re-auth or kicks never leak bypass tokens. */
function clearSessionInviteAcl(s: ClientSession): void {
  s.pendingGuildInvite = null;
  s.pendingPkChallenges.clear();
  s.invitedRooms.clear();
  s.prevRoomId = 0;
  s.prevRoomKey = 0;
}

/** Clear outbound pending couple proposals & guild invites left on other sessions by departed characters. */
function clearOutboundSocialPending(
  world: WorldState,
  departedCharIds: ReadonlySet<number>,
  excludeSession?: ClientSession,
): void {
  if (departedCharIds.size === 0) return;
  for (const other of world.sessions) {
    if (other === excludeSession || other.closed) continue;
    if (other.pendingGuildInvite && departedCharIds.has(other.pendingGuildInvite.fromCharId)) {
      other.pendingGuildInvite = null;
    }
    if (other.pendingProposals.size > 0) {
      for (const [targetId, prop] of other.pendingProposals.entries()) {
        if (departedCharIds.has(prop.fromCharId)) {
          other.pendingProposals.delete(targetId);
        }
      }
    }
  }
}

function kickDuplicateSessions(world: WorldState, accountId: number, except: ClientSession): void {
  const kickedCharIds = new Set<number>();
  for (const s of [...world.sessions]) {
    if (s === except || s.closed) continue;
    if (!s.players.some((p) => p.account.id === accountId)) continue;
    for (const p of s.players) kickedCharIds.add(p.character.id);
    const kick = PacketWriter.withOpcode(14, 3);
    kick.u8(1);
    s.send(kick);
    if (s.roomId !== null) leaveCurrentRoom(world, s);
    if (s.service === "square" || s.squareSlot >= 0) leaveSquare(world, s);
    abortIncomingCoupleProposals(world, s);
    clearSessionInviteAcl(s);
    // Unregister synchronously before socket.end() so half-open/async TCP FIN cannot leave
    // kicked sessions in world.sessions / sessionsByAuthKey or defer outbound social cleanup.
    world.removeSession(s);
    s.close();
  }
  if (kickedCharIds.size > 0) {
    const offline = new Set<number>();
    for (const cid of kickedCharIds) {
      if (!world.findActiveGameplay(cid)) offline.add(cid);
    }
    clearOutboundSocialPending(world, offline, except);
  }
}

/**
 * C->S 0 (sub_626F1D): initial client resource version sync -> S->C 192, 2, 1, 51 (all Mode 3).
 * Exact CA.exe TW v34 slot mapping:
 *   slot 0 -> S->C 192 (sub_4BBE30): fxdynimginfo.ssd
 *   slot 1 -> S->C   2 (sub_65814A): csysstr.ssd
 *   slot 2 -> S->C   1 (sub_660D5A): multisvr.ssd (single SmartStream in TW)
 *   slot 3 -> S->C  51 (sub_64F1EA): filterstr.ssd
 * Streams (u8 1 + SmartStream) when a client sends a non-zero hash that differs from
 * the loaded asset's streamHash/fileAdler32; otherwise sends u8 0.
 * Note: S->C 67 is omitted in TW v34 because HasFlag(37) == False!
 */
export function handleVersionSync(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (session.versionSynced) return;
  session.versionSynced = true;
  let dynImgVer = 0;
  let csysstrVer = 0;
  let multisvrVer = 0;
  let filterVer = 0;
  if (r.remaining >= 16) {
    dynImgVer = r.u32(); // S->C 192 (sub_4BBE30: fxdynimginfo.ssd)
    csysstrVer = r.u32(); // S->C 2 (sub_65814A: csysstr.ssd)
    multisvrVer = r.u32(); // S->C 1 (sub_660D5A: multisvr.ssd)
    filterVer = r.u32(); // S->C 51 (sub_64F1EA: filterstr.ssd)
  }

  const syncTable = (
    op: 192 | 2 | 1 | 51,
    clientVer: number,
    asset?: { encoded: Uint8Array; fileAdler32: number; streamHash: number },
  ): void => {
    const p = PacketWriter.withOpcode(op, 3);
    if (
      asset &&
      (clientVer === 0 || (clientVer !== asset.streamHash && clientVer !== asset.fileAdler32))
    ) {
      p.u8(1); // needUpdate = 1 (sub_4BBE30 / sub_65814A / sub_660D5A / sub_64F1EA)
      p.smartStream(asset.encoded);
    } else {
      p.u8(0); // up-to-date
    }
    session.send(p);
  };

  syncTable(192, dynImgVer, world.ssdAssets.fxdynimginfo);
  syncTable(2, csysstrVer, world.ssdAssets.csysstr);
  syncTable(1, multisvrVer, world.ssdAssets.multisvr);
  syncTable(51, filterVer, world.ssdAssets.filterstr);
}

/**
 * Atomically reserve `count` account-registration slots for `ip` within `loginWindowMs`.
 * Returns `false` without adding partial timestamps if `recent.length + needed > maxRegistersPerIp`.
 */
function allowRegisterForIp(world: WorldState, ip: string, now: number, count = 1): boolean {
  const { loginWindowMs, maxRegistersPerIp } = world.config.rateLimits;
  const needed = Math.max(1, Math.trunc(count));
  const prev = world.registerAttemptsByIp.get(ip) ?? [];
  const recent = prev.filter((ts) => ts <= now && now - ts < loginWindowMs);
  if (recent.length + needed > maxRegistersPerIp) {
    world.setBoundedIpWindow(world.registerAttemptsByIp, ip, recent, loginWindowMs, now);
    world.metrics.authRateLimited++;
    return false;
  }
  for (let i = 0; i < needed; i++) recent.push(now);
  world.setBoundedIpWindow(world.registerAttemptsByIp, ip, recent, loginWindowMs, now);
  return true;
}

function allowDupCheckForIp(world: WorldState, ip: string, now: number): boolean {
  const { loginWindowMs, maxDupChecksPerIp } = world.config.rateLimits;
  const prev = world.dupCheckAttemptsByIp.get(ip) ?? [];
  const recent = prev.filter((ts) => ts <= now && now - ts < loginWindowMs);
  if (recent.length >= maxDupChecksPerIp) {
    world.setBoundedIpWindow(world.dupCheckAttemptsByIp, ip, recent, loginWindowMs, now);
    world.metrics.authRateLimited++;
    return false;
  }
  recent.push(now);
  world.setBoundedIpWindow(world.dupCheckAttemptsByIp, ip, recent, loginWindowMs, now);
  return true;
}

function isLoginRateLimited(world: WorldState, ip: string, now: number): boolean {
  const { loginWindowMs, maxLoginFailsPerIp } = world.config.rateLimits;
  const arr = world.loginFailuresByIp.get(ip);
  if (!arr) return false;
  const recent = arr.filter((ts) => ts <= now && now - ts < loginWindowMs);
  if (recent.length === 0) {
    world.loginFailuresByIp.delete(ip);
    return false;
  }
  if (recent.length !== arr.length) world.loginFailuresByIp.set(ip, recent);
  if (recent.length >= maxLoginFailsPerIp) {
    world.metrics.authRateLimited++;
    return true;
  }
  return false;
}

function recordLoginFailure(world: WorldState, ip: string, now: number): void {
  const { loginWindowMs } = world.config.rateLimits;
  const prev = world.loginFailuresByIp.get(ip) ?? [];
  const recent = prev.filter((ts) => ts <= now && now - ts < loginWindowMs);
  recent.push(now);
  world.setBoundedIpWindow(world.loginFailuresByIp, ip, recent, loginWindowMs, now);
}

export async function handleLoginAuth(
  world: WorldState,
  session: ClientSession,
  r: PacketReader,
  hasClientTrailer: boolean,
): Promise<void> {
  if (r.remaining < 1) return;
  const playerCount = Math.min(2, Math.max(1, r.u8()));
  const creds: Array<{ username: string; password: string }> = [];
  for (let i = 0; i < playerCount; i++) {
    if (r.remaining < 4) return;
    const username = r.encStr(ENC_STR_KEY_USER).trim();
    if (r.remaining < 2) return;
    const password = r.encStr(ENC_STR_KEY_PASS);
    creds.push({ username, password });
  }
  if (hasClientTrailer && r.remaining >= 24) {
    r.raw(16); // clientHashOrMac
    r.u32(); // loginParam
    r.u32(); // localIpv4
  }

  const now = Date.now();
  const clientIp = normIp(session.remoteAddress) || "unknown";
  if (isLoginRateLimited(world, clientIp, now) || !world.allowLoginAttemptForIp(clientIp, now)) {
    sendLoginFail(session, 1);
    return;
  }

  // Verify ALL credentials first before kicking duplicate sessions or issuing authTokens,
  // so a failed 2P Player-2 login never leaks Player-1's token or kicks Player-1's live session.
  // Validate syntax for all credentials up front so a malformed 2P entry never auto-registers 1P first.
  for (const c of creds) {
    if (!c.username || c.username.length > MAX_TARGET_NAME_LEN || /[\x00-\x1f\x7f]/.test(c.username) || c.password.length > MAX_PASSWORD_LEN) {
      recordLoginFailure(world, clientIp, Date.now());
      sendLoginFail(session, 1); // ErrLoginNotRegistered
      return;
    }
  }

  // Identify genuinely missing accounts eligible for auto-register; reserve per-IP registration quota
  // ONLY AFTER existing slots pass Argon2id/ban verification so a failing 2P existing slot never burns IP quota.
  const pendingAutoRegs = new Set<string>();
  if (world.config.autoRegister) {
    for (const c of creds) {
      if (
        codePointLength(c.username) <= TW34_NAME_MAX &&
        !hasUnencodableCp950(c.username) &&
        c.password.length >= world.config.minPasswordLength &&
        !world.containsFilteredWord(c.username) &&
        world.db.findAccountByUsername(c.username) === null
      ) {
        pendingAutoRegs.add(foldAsciiLower(c.username));
      }
    }
  }

  type VerifiedEntry = {
    account: ClientSession["players"][number]["account"];
    character: ClientSession["players"][number]["character"];
  };
  const emitAuthFailure = (
    slotIdx: number,
    res: { code: "not_found" | "wrong_password" | "banned"; banUntil?: number },
  ): void => {
    // Banned accounts still pass full Argon2id verification inside verifyLogin to prevent ban enumeration;
    // record all failure codes against per-IP login failure window so banned credentials cannot CPU-DoS Argon2id.
    recordLoginFailure(world, clientIp, Date.now());
    if (session.closed) return;
    if (res.code === "not_found" || res.code === "wrong_password") {
      // CA.exe sub_5D5042: code 1 = ErrLoginNotRegistered ("帳號或密碼錯誤")
      sendLoginFail(session, 1);
      return;
    }
    // code 4 = ErrLoginConnectionForbidden / ErrLoginConnectionForbiddenUntil (sub_5D5042)
    // Reads u8 playerIdx, u16 month, u16 day (0, 0 = permanent ban; else %d月%d號後解除鎖定)
    const ban = PacketWriter.withOpcode(4, 3);
    ban.u8(4);
    ban.u8(slotIdx); // banned player slot index (0 or 1)
    const until = res.banUntil;
    // Treat far-future bans (>= PERMANENT_BAN_THRESHOLD_MS) as permanent (0, 0); display month/day in TW time (UTC+8).
    if (until && Number.isFinite(until) && until - Date.now() < PERMANENT_BAN_THRESHOLD_MS) {
      const dt = new Date(until + TW_TZ_OFFSET_MS);
      if (Number.isFinite(dt.getTime())) {
        ban.u16(dt.getUTCMonth() + 1);
        ban.u16(dt.getUTCDate());
      } else {
        ban.u16(0);
        ban.u16(0);
      }
    } else {
      ban.u16(0);
      ban.u16(0);
    }
    session.send(ban);
  };

  // Two-pass 2P verification: verify all existing / non-auto-register slots FIRST so a failing 2P
  // slot (wrong password, banned, short password, quota exceeded) never orphans a newly created 1P account.
  const verifiedBySlot: Array<VerifiedEntry | undefined> = new Array(creds.length);
  const existingIndices: number[] = [];
  const autoRegIndices: number[] = [];
  for (let i = 0; i < creds.length; i++) {
    if (pendingAutoRegs.has(foldAsciiLower(creds[i]!.username))) {
      autoRegIndices.push(i);
    } else {
      existingIndices.push(i);
    }
  }

  for (const idx of existingIndices) {
    const c = creds[idx]!;
    const res = await world.db.verifyLogin(c.username, c.password, false);
    if (!res.ok) {
      emitAuthFailure(idx, res);
      return;
    }
    if (session.closed) return;
    if (verifiedBySlot.some((a) => a && a.account.id === res.account.id)) {
      recordLoginFailure(world, clientIp, Date.now());
      sendLoginFail(session, 2);
      return;
    }
    verifiedBySlot[idx] = { account: res.account, character: res.character };
  }

  // Reserve per-IP registration quota only once all existing 1P/2P slots have verified cleanly.
  if (autoRegIndices.length > 0 && !allowRegisterForIp(world, clientIp, Date.now(), pendingAutoRegs.size)) {
    const firstIdx = autoRegIndices[0]!;
    const firstCred = creds[firstIdx]!;
    const res = await world.db.verifyLogin(firstCred.username, firstCred.password, false);
    if (!res.ok) {
      emitAuthFailure(firstIdx, res);
      return;
    }
    // Concurrent race: account was just created by another socket during the await above.
    recordLoginFailure(world, clientIp, Date.now());
    sendLoginFail(session, 1);
    return;
  }

  // Reject ASCII case-insensitive duplicate new usernames in 2P before inserting either row into SQLite.
  if (autoRegIndices.length === 2 && foldAsciiLower(creds[0]!.username) === foldAsciiLower(creds[1]!.username)) {
    recordLoginFailure(world, clientIp, Date.now());
    sendLoginFail(session, 2);
    return;
  }

  const createdAccountIds: number[] = [];
  const rollbackCreated = (): void => {
    for (const accId of createdAccountIds) {
      try {
        world.db.db.query("DELETE FROM accounts WHERE id = ?").run(accId);
      } catch {
        // best-effort rollback
      }
    }
  };
  for (const idx of autoRegIndices) {
    const c = creds[idx]!;
    const res = await world.db.verifyLogin(c.username, c.password, true);
    if (!res.ok) {
      rollbackCreated();
      emitAuthFailure(idx, res);
      return;
    }
    if (res.created) createdAccountIds.push(res.account.id);
    if (session.closed) {
      if (creds.length > 1) rollbackCreated();
      return;
    }
    // Prevent the same account from being bound to both 1P and 2P on one session (e.g. concurrent race).
    if (verifiedBySlot.some((a) => a && a.account.id === res.account.id)) {
      rollbackCreated();
      recordLoginFailure(world, clientIp, Date.now());
      sendLoginFail(session, 2);
      return;
    }
    verifiedBySlot[idx] = { account: res.account, character: res.character };
  }
  const verified = verifiedBySlot as VerifiedEntry[];

  const defaultBattleCh = world.config.channels.find((c) => !c.isSquare) ?? world.config.channels[0];
  const authed: ClientSession["players"] = [];
  for (const v of verified) {
    // Kick duplicate login across all services AND revoke stale prior authTokens before issuing a fresh one.
    kickDuplicateSessions(world, v.account.id, session);
    world.revokeAuthTokensForAccount(v.account.id);

    const token = world.issueAuthToken({
      accountId: v.account.id,
      charId: v.character.id,
      username: v.account.username,
      nickname: v.character.nickname,
      targetChannelId: defaultBattleCh?.id ?? 1,
      targetChannelType: defaultBattleCh?.channelType ?? 1,
      issuedIp: normIp(session.remoteAddress) || undefined,
    });
    authed.push({
      authKey: token.authKey,
      account: v.account,
      character: v.character,
    });
  }

  world.setSessionPlayers(session, authed);
  session.stage = "select_server";

  // S->C 4 (sub_5D5042 -> sub_5D346B) — exact TW v34 20-field per-player layout!
  const w = PacketWriter.withOpcode(4, 3);
  w.u8(0); // result = 0 (success -> sub_5D346B)
  w.u16(1); // serverFlag (non-zero; 0 triggers ForbiddenAuthenForOne/TwoPlayer lookup!)
  w.u8(authed.length); // playerCount (1 or 2)
  for (const p of authed) {
    const ch = p.character;
    w.u32(0); // f1: permission/account flag byte (sub_676AC0 stores low char at dword_8D1AD0+3*i+53; item attr+56 & 0x400 is L471699)
    w.u32(0); // f2: restrictionId (sub_676ADA — non-zero shows ban/mute popup!)
    w.u16(0); // f3: restrictionMonth
    w.u16(0); // f4: restrictionDay
    w.u32(0); // f5: permOverride (sub_676B6D)
    w.u32(p.authKey); // f6: authKey (sub_662276 — echoed back in C->S 6 & C->S 37!)
    w.str(ch.nickname); // f7: nickname (sub_66229B)
    w.u8(ch.gender); // f8: subFlag / gender (sub_6623CD)
    w.str(p.account.username); // f9: accountName (sub_6622D2, unconditional!)
    w.u32(0); // f10: vipHours (sub_676A78)
    w.u8(0); // f11: vipAllMapPass (sub_5CD8AE)
    w.u16(clampFiniteUInt(ch.level, 0xffff)); // f12: level (sub_676A5F)
    w.u8(0); // f13: flagA (sub_676A06)
    // HasFlag(30) TW=True: 2 x u16 (CA.exe.c L410988..410992 & L413495..413499)
    //   f14a -> sub_4DC7EC: guildState (0=none, 1=pending join request, 2=member)
    //   f14b -> sub_4DC7A6: guildGrade (3=master, 2=submaster, 1=officer, 0=member)
    const guildState =
      ch.guild_id > 0 ? 2 : world.db.getPendingGuildForChar(ch.id) ? 1 : 0;
    w.u16(guildState); // f14a: guildState (sub_4DC7EC)
    w.u16(ch.guild_id > 0 ? toClientGuildGrade(ch.guild_grade) : 0); // f14b: guildGrade (sub_4DC7A6)
    w.u32(ch.guild_id); // f15: guildId (sub_6623E7 -> sub_662547, echoed in C->S 6 & 389!)
    w.u8(0); // f16: (sub_662440)
    w.u8(0); // f17: (sub_66245A)
    w.u32(0); // f18: (sub_662426)
    w.u8(0); // f19: (sub_5D24D8)
  }
  // sub_5D346B trailer
  w.u8(0); // +288
  w.u8(0); // +292
  w.u8(0); // v64
  w.u8(0); // +368
  w.u16(0); // +512
  w.u8(0); // +680
  // [if HasFlag(8) — TW=啟用] sub_6631A6 -> sub_652B92: u32 badgeDefCount + badgeDefCount × { u32 id; u16 group; u8 flagA; str name; u8 flagB }
  w.u32(0); // badgeDefCount = 0 (no badges defined)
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
  if (r.remaining < 2) return;
  const name = r.str().trim();
  const clientIp = normIp(session.remoteAddress) || "unknown";
  const taken =
    !allowDupCheckForIp(world, clientIp, Date.now()) ||
    name.length === 0 ||
    codePointLength(name) > TW34_NAME_MAX ||
    hasUnencodableCp950(name) ||
    /[\x00-\x1f\x7f]/.test(name) ||
    world.containsFilteredWord(name) ||
    world.db.findAccountByUsername(name) !== null ||
    world.db.isNicknameTaken(name);
  const w = PacketWriter.withOpcode(5, 3);
  w.u8(taken ? 1 : 0);
  session.send(w);
}

/**
 * C->S 4: Register new account or TW Beanfun nickname creation -> S->C 6 (sub_5D4D12: u8 status; 0=ok, 1=dup).
 * Supports both CA.exe call sites:
 *   - L159158 (TW IsNation(4)=False): u8 mode (0|1=1P, 2=2P), str nick1, u8 gender1 [, str nick2, u8 gender2]
 *   - L160251 (standard register):    str id, str pwd, str s3, str s4, str s5, u8 gender
 */
export async function handleRegister(world: WorldState, session: ClientSession, r: PacketReader): Promise<void> {
  const start = r.offset;
  if (r.remaining >= 4) {
    try {
      const mode = r.u8();
      if (mode <= 2 && r.remaining >= 3) {
        const n1 = r.str().trim();
        const g1 = r.remaining >= 1 ? r.u8() : 0xff;
        let n2 = "";
        let g2 = 0;
        let validTw = n1.length > 0 && codePointLength(n1) <= TW34_NAME_MAX && !/[\x00-\x1f\x7f]/.test(n1) && !hasUnencodableCp950(n1) && g1 <= 1;
        if (validTw && mode === 2) {
          if (r.remaining >= 3) {
            n2 = r.str().trim();
            g2 = r.remaining >= 1 ? r.u8() : 0xff;
            validTw =
              n2.length > 0 &&
              codePointLength(n2) <= TW34_NAME_MAX &&
              !hasUnencodableCp950(n2) &&
              !/[\x00-\x1f\x7f]/.test(n2) &&
              g2 <= 1;
          } else {
            validTw = false;
          }
        }
        if (validTw && r.remaining === 0) {
          const w = PacketWriter.withOpcode(6, 3);
          if (session.primary) {
            if ((mode === 2 && !session.players[1]) || n1.length < 2 || (mode === 2 && n2.length < 2)) {
              w.u8(1);
              session.send(w);
              return;
            }
            if (!world.allowWriteBurst(session.primary.account.id)) {
              w.u8(1);
              session.send(w);
              return;
            }
          } else {
            // Beanfun TW nickname creation without password is a dev-mode fallback: reject immediately when disabled
            // before touching IP dup-check/register quotas or running DB uniqueness queries (no quota burn / timing leak).
            if (!world.config.allowBeanfunAutoLogin) {
              w.u8(1);
              session.send(w);
              return;
            }
            const clientIp = normIp(session.remoteAddress) || "unknown";
            if (!allowDupCheckForIp(world, clientIp, Date.now())) {
              w.u8(1);
              session.send(w);
              return;
            }
          }
          const dup1 =
            world.containsFilteredWord(n1) ||
            world.db.isNicknameTaken(n1) ||
            (!session.primary && world.db.findAccountByUsername(n1) !== null);
          const dup2 =
            mode === 2 &&
            (foldAsciiLower(n2) === foldAsciiLower(n1) ||
              world.containsFilteredWord(n2) ||
              world.db.isNicknameTaken(n2) ||
              (!session.players[1] && world.db.findAccountByUsername(n2) !== null));
          if (dup1 || dup2) {
            w.u8(1);
            session.send(w);
            return;
          }
          const primary = session.primary;
          const secondary = mode === 2 ? session.players[1] : undefined;
          if (primary) {
            if (mode === 2 && !secondary) {
              w.u8(1);
              session.send(w);
              return;
            }
            // Authenticated rename via C->S 4 requires and consumes an unexpired Rename Card per player atomically.
            const now = Date.now();
            const findValidRenameCard = (charId: number): InventoryRow | null => {
              for (const rid of world.getShopItemIdsByRole("rename_card")) {
                const cand = world.db.getUnequippedInventoryByItemId(charId, rid, now);
                if (
                  cand &&
                  world.shopItemMap.get(cand.item_id)?.role === "rename_card" &&
                  !isInventoryEquipped(cand) &&
                  !isInventoryExpired(cand, now)
                ) {
                  return cand;
                }
              }
              return null;
            };
            const renamed = world.db.db.transaction(() => {
              const card1 = findValidRenameCard(primary.character.id);
              if (!card1) return false;
              const card2 = secondary ? findValidRenameCard(secondary.character.id) : null;
              if (secondary && !card2) return false;
              if (!world.db.renameCharacter(primary.character.id, n1)) return false;
              if (!world.db.consumeOneInventoryItem(primary.character.id, card1.uid)) {
                throw new Error("1P rename card vanished");
              }
              if (secondary && card2) {
                if (!world.db.renameCharacter(secondary.character.id, n2)) {
                  throw new Error("2P rename conflict");
                }
                if (!world.db.consumeOneInventoryItem(secondary.character.id, card2.uid)) {
                  throw new Error("2P rename card vanished");
                }
              }
              return true;
            });
            let ok = false;
            try {
              ok = renamed();
            } catch {
              ok = false;
            }
            if (!ok) {
              w.u8(1);
              session.send(w);
              return;
            }
            const invTargets = new Set<ClientSession>();
            const syncRenamed = (charId: number): void => {
              const fresh = world.syncCharacterCache(charId);
              if (fresh) world.updateAuthTokenNickname(charId, fresh.nickname);
              for (const svc of ["channel", "shop"] as const) {
                const live = world.findOnlineOnService(charId, svc);
                if (live && !live.closed && world.isActiveGameplaySession(live)) invTargets.add(live);
              }
            };
            syncRenamed(primary.character.id);
            if (secondary) syncRenamed(secondary.character.id);
            for (const targetSess of invTargets) {
              sendFullInventory(world, targetSess);
            }
          } else {
            const clientIp = normIp(session.remoteAddress) || "unknown";
            if (!allowRegisterForIp(world, clientIp, Date.now(), mode === 2 ? 2 : 1)) {
              w.u8(1);
              session.send(w);
              return;
            }
            // Beanfun TW nickname creation without password uses an unguessable CSPRNG password (never pwd === user).
            // Roll back 1P if 2P creation fails (e.g. concurrent unique constraint race) so no orphan account leaks.
            let created1Id: number | null = null;
            try {
              const acc1 = await world.db.createAccount(n1, crypto.randomUUID(), n1, g1);
              created1Id = acc1.account.id;
              if (mode === 2) await world.db.createAccount(n2, crypto.randomUUID(), n2, g2);
            } catch {
              if (created1Id !== null) {
                try {
                  world.db.db.query("DELETE FROM accounts WHERE id = ?").run(created1Id);
                } catch {
                  // best-effort rollback
                }
              }
              if (!session.closed) {
                w.u8(1);
                session.send(w);
              }
              return;
            }
            if (session.closed) return;
          }
          w.u8(0);
          session.send(w);
          return;
        }
      }
    } catch {
      // Standard 5*str layout happened to have byte 0 decode <= 2; fall through to standard parse.
    }
    r.offset = start;
  }

  if (r.remaining < 4) return;
  const id = r.str().trim();
  if (r.remaining < 2) return;
  const pwd = r.str();
  if (r.remaining >= 2) r.str();
  if (r.remaining >= 2) r.str();
  if (r.remaining >= 2) r.str();
  const gender = r.remaining >= 1 && r.u8() === 1 ? 1 : 0;

  const clientIp = normIp(session.remoteAddress) || "unknown";
  const nowReg = Date.now();
  if (
    !id ||
    pwd.length < world.config.minPasswordLength ||
    codePointLength(id) > TW34_NAME_MAX ||
    pwd.length > MAX_PASSWORD_LEN ||
    /[\x00-\x1f\x7f]/.test(id) ||
    hasUnencodableCp950(id) ||
    world.containsFilteredWord(id) ||
    !allowDupCheckForIp(world, clientIp, nowReg) ||
    world.db.findAccountByUsername(id) !== null ||
    world.db.isNicknameTaken(id) ||
    !allowRegisterForIp(world, clientIp, nowReg)
  ) {
    const w = PacketWriter.withOpcode(6, 3);
    w.u8(1);
    session.send(w);
    return;
  }
  try {
    await world.db.createAccount(id, pwd, id, gender);
  } catch {
    if (!session.closed) {
      const w = PacketWriter.withOpcode(6, 3);
      w.u8(1);
      session.send(w);
    }
    return;
  }
  if (session.closed) return;
  const w = PacketWriter.withOpcode(6, 3);
  w.u8(0);
  session.send(w);
}

/** C->S 29: Secondary auth / SSN verify -> S->C 33 (u8 0 = verified). */
/**
 * C->S 29 (sub_4778C7 L113398): Secondary account/password confirmation -> S->C 33 (sub_4779BB L113473).
 * Wire layout: `str username, str password` (plain Mode-2 strings; TW is not VN so no client MD5).
 * Result codes: 0=OK, 1=NCNotExistUser, 2=NCPWNotMatch, 3=NCBlackByFail, 4=NCBlockByWarning (banned), 7=NCFailed.
 */
export async function handleSecondaryAuth(
  world: WorldState,
  session: ClientSession,
  r: PacketReader,
): Promise<void> {
  const sendCode = (code: number): void => {
    const w = PacketWriter.withOpcode(33, 3);
    w.u8(code);
    session.send(w);
  };
  const now = Date.now();
  const clientIp = normIp(session.remoteAddress) || "unknown";
  if (isLoginRateLimited(world, clientIp, now) || !world.allowLoginAttemptForIp(clientIp, now)) {
    sendCode(3); // NCBlackByFail
    return;
  }
  if (r.remaining < 4) {
    sendCode(7); // NCFailed
    return;
  }
  let username = "";
  let password = "";
  try {
    username = r.str().trim();
    password = r.str();
  } catch {
    sendCode(7); // NCFailed
    return;
  }
  if (
    !username ||
    !password ||
    username.length > MAX_TARGET_NAME_LEN ||
    /[\x00-\x1f\x7f]/.test(username) ||
    password.length > MAX_PASSWORD_LEN
  ) {
    sendCode(7); // NCFailed
    return;
  }
  if (!allowDupCheckForIp(world, clientIp, now)) {
    sendCode(3); // NCBlackByFail (cap repeated valid-account Argon2id CPU-DoS per IP)
    return;
  }
  const auth = await world.db.verifyLogin(username, password, false);
  if (!auth.ok) {
    recordLoginFailure(world, clientIp, Date.now());
    if (auth.code === "banned") {
      if (!session.closed) sendCode(4); // NCBlockByWarning
      return;
    }
    if (!session.closed) sendCode(auth.code === "not_found" ? 1 : 2); // 1=NCNotExistUser, 2=NCPWNotMatch
    return;
  }
  // Never clear loginFailuresByIp here: an attacker could otherwise reset their IP brute-force window
  // with a single valid throwaway account on pre-auth C->S 29.
  if (session.closed) return;
  sendCode(0); // OK
}

/** C->S 34: extended register duplicate check -> S->C 35. */
export function handleExtCheckDuplicate(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 3) return;
  const checkType = r.u8();
  const value = r.str().trim();
  const clientIp = normIp(session.remoteAddress) || "unknown";
  const taken =
    !allowDupCheckForIp(world, clientIp, Date.now()) ||
    value.length === 0 ||
    codePointLength(value) > TW34_NAME_MAX ||
    /[\x00-\x1f\x7f]/.test(value) ||
    hasUnencodableCp950(value) ||
    world.containsFilteredWord(value) ||
    world.db.findAccountByUsername(value) !== null ||
    world.db.isNicknameTaken(value);
  const w = PacketWriter.withOpcode(35, 3);
  w.u8(checkType);
  w.u8(taken ? 1 : 0);
  session.send(w);
}

/** C->S 35 (L163788: 5*str, u8 gender, 2*str): extended register -> S->C 36. */
export async function handleExtRegister(world: WorldState, session: ClientSession, r: PacketReader): Promise<void> {
  if (r.remaining < 4) return;
  const id = r.str().trim();
  if (r.remaining < 2) return;
  const pwd = r.str();
  for (let i = 0; i < 3 && r.remaining >= 2; i++) r.str();
  const gender = r.remaining >= 1 && r.u8() === 1 ? 1 : 0;
  for (let i = 0; i < 2 && r.remaining >= 2; i++) r.str(); // trailing optional strings at L163788
  const clientIp = normIp(session.remoteAddress) || "unknown";
  const nowExt = Date.now();
  if (
    !id ||
    pwd.length < world.config.minPasswordLength ||
    codePointLength(id) > TW34_NAME_MAX ||
    pwd.length > MAX_PASSWORD_LEN ||
    /[\x00-\x1f\x7f]/.test(id) ||
    hasUnencodableCp950(id) ||
    world.containsFilteredWord(id) ||
    !allowDupCheckForIp(world, clientIp, nowExt) ||
    world.db.findAccountByUsername(id) !== null ||
    world.db.isNicknameTaken(id) ||
    !allowRegisterForIp(world, clientIp, nowExt)
  ) {
    const w = PacketWriter.withOpcode(36, 3);
    w.u8(1);
    session.send(w);
    return;
  }
  try {
    await world.db.createAccount(id, pwd, id, gender);
  } catch {
    if (!session.closed) {
      const w = PacketWriter.withOpcode(36, 3);
      w.u8(1);
      session.send(w);
    }
    return;
  }
  if (session.closed) return;
  const w = PacketWriter.withOpcode(36, 3);
  w.u8(0);
  session.send(w);
}

/** C->S 36 (L164195: str oldPwd, str newPwd, [u8 flag]): Change account password -> S->C 37 (0=ok, 1=fail). */
export async function handleChangePassword(
  world: WorldState,
  session: ClientSession,
  r: PacketReader,
): Promise<void> {
  const p = session.primary;
  if (!p || r.remaining < 4) return;
  const oldPwd = r.str();
  if (r.remaining < 2) return;
  const newPwd = r.str();
  if (r.remaining >= 1) r.u8(); // L164202: *(this + 1812) == 4
  const clientIp = normIp(session.remoteAddress) || "unknown";
  const now = Date.now();
  if (isLoginRateLimited(world, clientIp, now)) {
    const w = PacketWriter.withOpcode(37, 3);
    w.u8(1);
    session.send(w);
    return;
  }
  const formatOk =
    newPwd.length >= world.config.minPasswordLength && newPwd.length <= MAX_PASSWORD_LEN && oldPwd.length <= MAX_PASSWORD_LEN;
  if (!formatOk) {
    if (!world.allowQueryBurst(p.account.id, now)) return;
    const w = PacketWriter.withOpcode(37, 3);
    w.u8(1);
    session.send(w);
    return;
  }
  if (!world.allowPasswordChange(p.account.id, now)) {
    const w = PacketWriter.withOpcode(37, 3);
    w.u8(1);
    session.send(w);
    return;
  }
  const ok = await world.db.verifyAccountPassword(p.account.id, oldPwd);
  if (!ok) {
    recordLoginFailure(world, clientIp, Date.now());
  }
  if (session.closed) return;
  if (ok) {
    await world.db.updatePassword(p.account.id, newPwd);
    world.syncAccountCache(p.account.id);
    // Always invalidate other authTokens once DB password changes, even if this socket disconnected mid-await.
    if (session.closed) {
      world.revokeAuthTokensForAccount(p.account.id);
      return;
    }
    const activeKeys = new Set(session.players.map((pl) => pl.authKey));
    for (const [key, tok] of world.authTokens) {
      if (tok.accountId === p.account.id && !activeKeys.has(key)) {
        world.authTokens.delete(key);
      }
    }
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
  const count = world.clientChannels.length;
  const channelUserTally = tallyChannelUsers(world.sessions);
  const squarePlayers = world.countSquarePlayers();
  p12.u16(count);
  for (let i = 0; i < count; i++) {
    const ch = world.clientChannels[i]!;
    const users = ch.isSquare ? squarePlayers : channelUserTally.get(ch.id) ?? 0;
    p12.u16(Math.max(0, Math.min(0xffff, users)));
  }
  session.send(p12);
}

/** C->S 9: request server/channel list (post-login per CA.exe sub_4DB48D/sub_5CFA34/sub_5D346B). */
export function handleRequestServerList(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const clientHash = r.remaining >= 4 ? r.u32() : 0;
  sendServerList(world, session, clientHash !== world.channelListStream.streamHash);
}

/** C->S 5: select channel -> S->C 7 (sub_5D7652: host-order u32 IPv4 + port!). */
export function handleSelectChannel(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 5) return;
  const chType = r.u8(); // selection group, not gameplay channelType
  const chId = r.u32(); // zero-based ordinal among channels in that group
  const ch = findChannelByWireIdentity(world.clientChannels, chType, chId);
  const inPlayingMatch =
    session.roomId !== null &&
    Boolean(world.getRoom(session.roomChannelId ?? session.channelId, session.roomId)?.isPlaying);
  const sendDeny = (): void => {
    const fail = PacketWriter.withOpcode(7, 3);
    fail.u8(0);
    fail.u8(chType);
    fail.u32(chId);
    fail.u32(0);
    fail.u16(0);
    session.send(fail);
  };
  // Short-circuit before O(N) session count & SQLite level lookups on unauthenticated / invalid channel requests.
  if (!ch || !session.isAuthenticated || inPlayingMatch) {
    sendDeny();
    return;
  }
  let capacityOk: boolean;
  if (ch.isSquare) {
    // The plaza is shared, independent of channelId, and may need to reclaim a duplicate 2P socket.
    capacityOk = world.canEnterSquare(session, session.players);
  } else {
    const selfAccountIds = new Set(session.players.map((p) => p.account.id));
    let otherUsers = 0;
    for (const s of world.sessions) {
      if (s === session || s.closed || s.service !== "channel" || !s.isAuthenticated || s.channelId !== ch.id) continue;
      for (const sp of s.players) {
        if (!selfAccountIds.has(sp.account.id)) otherUsers++;
      }
    }
    capacityOk = otherUsers + session.players.length <= ch.maxUsers;
  }
  const levelOk = session.players.every((p) => {
    const level = world.db.getCharacterById(p.character.id)?.level ?? p.character.level;
    return level >= ch.minLevel && level <= ch.maxLevel;
  });
  if (!capacityOk || !levelOk) {
    sendDeny();
    return;
  }

  for (const p of session.players) {
    const tok = world.authTokens.get(p.authKey);
    if (tok) {
      tok.targetChannelId = ch.id;
      tok.targetChannelType = ch.channelType;
      if (!ch.isSquare) {
        tok.previousChannelId = ch.id;
        tok.previousChannelType = ch.channelType;
      }
    }
  }

  // CA.exe sub_5D7652 -> sub_6611CB -> htonl(ip): MUST send host-order u32 IPv4!
  const targetPort = ch.isSquare ? world.config.squarePort : (ch.port || world.config.channelPort);
  const w = PacketWriter.withOpcode(7, 3);
  w.u8(1); // ok = 1
  w.u8(chType);
  w.u32(chId);
  w.u32(ipv4ToHostU32(world.config.publicIp));
  w.u16(targetPort);
  session.send(w);
}

/**
 * C->S 6: session token auth on Channel / Square / Reconnect socket.
 * Supports all 3 client builder variants (A: 2-tuple, B: +u8, C: +guildId & 9-byte trailer).
 */
export function handleSessionAuth(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 1) return;
  // Throttle repeated C->S 6 re-auth on an already-authenticated socket (blocks full-inventory + SmartStream flood).
  if (session.isAuthenticated && session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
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
      if (r.remaining < 6) return;
      const userId = r.str();
      if (r.remaining < 4) return;
      const authKey = r.u32();
      entries.push({ userId, authKey });
    }
  }

  const authed: ClientSession["players"] = [];
  const seenAccountIds = new Set<number>();
  const defaultBattleCh = world.config.channels.find((c) => !c.isSquare) ?? world.config.channels[0];
  let targetChannelId = defaultBattleCh?.id ?? 1;
  let targetChannelType = defaultBattleCh?.channelType ?? 1;
  const now = Date.now();
  const clientIp = normIp(session.remoteAddress) || "unknown";
  if (isLoginRateLimited(world, clientIp, now)) {
    const deny = PacketWriter.withOpcode(14, 3);
    deny.u8(2);
    session.send(deny);
    return;
  }

  for (const e of entries) {
    const tok = world.getValidAuthToken(e.authKey, now);
    if (!tok) {
      recordLoginFailure(world, clientIp, now);
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const cleanUid = foldAsciiLower(e.userId.trim());
    if (
      cleanUid.length > 0 &&
      cleanUid !== foldAsciiLower(tok.username) &&
      cleanUid !== foldAsciiLower(tok.nickname)
    ) {
      recordLoginFailure(world, clientIp, now);
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    if (seenAccountIds.has(tok.accountId)) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const account = world.db.getAccountById(tok.accountId);
    const character = world.db.getCharacterById(tok.charId);
    if (!account || !character || (account.ban_until !== null && account.ban_until > now)) {
      world.revokeAuthTokensForAccount(tok.accountId);
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    seenAccountIds.add(account.id);
    // Derive target channel from the primary player (entries[0]) so a stale 2P token never overrides
    // 1P's selection. On channel sockets, if 1P's targetChannelId still points to the Square sentinel
    // (99 / isSquare), restore 1P's last real channel without mutating tokens prior to ACL validation.
    if (authed.length === 0) {
      const tgtDef = world.getChannel(tok.targetChannelId);
      if (session.service === "channel" && (!tgtDef || tgtDef.isSquare)) {
        const prevDef = tok.previousChannelId ? world.getChannel(tok.previousChannelId) : undefined;
        const fallback = prevDef && !prevDef.isSquare ? prevDef : defaultBattleCh;
        targetChannelId = fallback?.id ?? 1;
        targetChannelType = fallback?.channelType ?? 1;
      } else {
        targetChannelId = tok.targetChannelId;
        targetChannelType = tok.targetChannelType;
      }
    }
    authed.push({ authKey: tok.authKey, account, character });
  }

  // Re-validate channel capacity & level bounds on Channel TCP auth/reconnect (prevents bypassing C->S 5).
  if (session.service === "channel") {
    const chDef = world.getChannel(targetChannelId);
    if (!chDef || chDef.isSquare) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const levelOk = authed.every(
      (pl) => pl.character.level >= chDef.minLevel && pl.character.level <= chDef.maxLevel,
    );
    let otherUsers = 0;
    for (const s of world.sessions) {
      if (s === session || s.closed || s.service !== "channel" || !s.isAuthenticated || s.channelId !== targetChannelId) {
        continue;
      }
      for (const sp of s.players) {
        if (!seenAccountIds.has(sp.account.id)) otherUsers++;
      }
    }
    if (!levelOk || otherUsers + authed.length > chDef.maxUsers) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
  } else if (session.service === "square") {
    // Validate before removing an existing slot or evicting duplicate sessions. This
    // also applies to the direct Square fallback when no channel is configured.
    const selected = world.getChannel(targetChannelId);
    const sqDef = selected?.isSquare ? selected : world.getSquareChannel();
    const levelOk = !!sqDef && authed.every(
      (pl) => pl.character.level >= sqDef.minLevel && pl.character.level <= sqDef.maxLevel,
    );
    if (!levelOk || !world.canEnterSquare(session, authed)) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
  }

  // Clean up prior slot/room/proposal/invite ACL state if C->S 6 is sent twice on the same socket
  // (prevents cross-account re-auth from inheriting prior room invitations or prevRoom rejoin tokens).
  const prevCharIds = session.players.map((pl) => pl.character.id);
  if (session.roomId !== null) {
    leaveCurrentRoom(world, session);
  }
  if (session.service === "square" && session.squareSlot >= 0) {
    leaveSquare(world, session);
  }
  abortIncomingCoupleProposals(world, session);
  clearSessionInviteAcl(session);
  // Kick any duplicate same-service session carrying the same authKey or accountId.
  // Collect kicked sibling charIds (e.g. 2P partner on `dupe` displaced by a 1P reconnect)
  // because `world.removeSession(dupe)` causes `cleanupSession()` on TCP close to short-circuit.
  for (const pl of authed) {
    for (const dupe of world.closeDuplicateServiceSessions(session.service, pl.authKey, session, pl.account.id)) {
      for (const dp of dupe.players) prevCharIds.push(dp.character.id);
      if (dupe.roomId !== null) leaveCurrentRoom(world, dupe);
      if (dupe.service === "square" || dupe.squareSlot >= 0) leaveSquare(world, dupe);
      abortIncomingCoupleProposals(world, dupe);
      clearSessionInviteAcl(dupe);
      world.removeSession(dupe);
    }
  }

  // No async work occurs between capacity preflight, duplicate cleanup and allocation.
  // Allocate before binding authenticated players so an unexpected exhausted map
  // cannot leave a newly authenticated Square socket without a usable slot.
  let squareSlot = -1;
  if (session.service === "square") {
    squareSlot = world.allocateSquareSlot();
    if (squareSlot < 0) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
  }

  world.setSessionPlayers(session, authed);
  if (prevCharIds.length > 0) {
    const newCharIds = new Set(authed.map((pl) => pl.character.id));
    const offlineReplaced = new Set<number>();
    for (const cid of prevCharIds) {
      if (!newCharIds.has(cid) && !world.findActiveGameplay(cid)) {
        offlineReplaced.add(cid);
      }
    }
    clearOutboundSocialPending(world, offlineReplaced, session);
  }
  if (session.service === "square") {
    const selected = world.getChannel(targetChannelId);
    const sq = selected?.isSquare ? selected : world.getSquareChannel();
    // The same entry was checked above, before any session cleanup.
    if (!sq) return;
    session.channelId = sq.id;
    session.channelType = sq.channelType;
    sendSquareBootstrap(world, session, squareSlot);
    return;
  }

  session.channelId = targetChannelId;
  session.channelType = targetChannelType;
  for (const pl of authed) {
    const tok = world.authTokens.get(pl.authKey);
    if (tok) {
      tok.targetChannelId = targetChannelId;
      tok.targetChannelType = targetChannelType;
    }
  }
  session.channelInitSynced = false;
  sendChannelBootstrap(world, session);
}

/**
 * Emit the exact initial sync burst expected when entering a Channel server:
 *   S->C 263, 19, 48, 208 (BEFORE 206!), 206, 64, 196, 198, 13 (switches stage!), 78
 */
export function sendChannelBootstrap(world: WorldState, session: ClientSession): void {
  const ch = world.getChannel(session.channelId) ?? world.config.channels[0]!;

  // 1. S->C 263: mark Shop service ready (*(dword_8D1AC0 + 39) = 1) + fxstock hash
  // (S->C 16 enters stage 14 CShopStageNew and belongs in handleShopMarketAuth, NOT channel bootstrap!)
  const p263 = PacketWriter.withOpcode(263, 3);
  p263.u8(1); // shopAvailable = 1
  p263.u32(world.shopStockStream.streamHash); // fxstockVer
  session.send(p263);

  // 2. S->C 19: CUserInfoMan::Parse (sub_676FA7) — cnt * (17 fields) + SINGLE trailing HasFlag(46) u32!
  const p19 = PacketWriter.withOpcode(19, 3);
  p19.u8(session.players.length);
  for (const p of session.players) {
    const c = p.character;
    const couple = world.db.getCouple(c.id);
    p19.u16(clampFiniteUInt(c.level, 0xffff)); // f1: level (sub_676A5F)
    p19.u8(c.gender); // f2: (sub_676879)
    p19.u32(c.exp); // f3: (sub_676895)
    p19.u8(0); // f4: (sub_6768B1)
    p19.u8(0); // f5: (sub_60F067)
    p19.u32(c.lucci); // f6: lucci (sub_676CD1)
    p19.u32(0); // f7: vipHours (sub_676A78)
    p19.u8(0); // f8: vipAllMapPass (sub_5CD8AE)
    p19.u32(0); // f9: permissionId (sub_676AC0 — bit 10 controls S->C 80 megaphone!)
    p19.u8(sanitizeTwV34CharId(c.char_id, true, 0)); // f10: selectedCharId (sub_676B16; 0..10, 20..24, 12=random)
    p19.u16(0); // f11: (sub_60D76B)
    p19.u8(0); // f12: (sub_60D785)
    p19.u8(1); // f13: walletMult (sub_5848BD; 1 -> 3,000,000 Lucci cap)
    p19.str(c.nickname); // f14: (byte_676F6B — unresolved indirect thunk in CA.exe.c; writes couple nickname str)
    p19.u8(couple ? clampCoupleRingLevel(couple.ring_level) : 0); // f15: coupleRingLevel (+560, cf. sub_63FA88)
    p19.u8(couple ? 1 : 0); // f16: coupleState (+562, cf. sub_63FA88)
    p19.u32(c.guild_id); // f17: (sub_676BB6)
  }
  // HasFlag(46) TW=True: ONE trailing u32 outside the player loop (sub_676BD0)!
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

  session.stage = session.service === "shop" ? "shop" : ch.isSquare ? "square" : "lobby";
}

/** S->C 64 (sub_61D6AF): direct SmartStream (no preceding u32 version). */
export function sendItemCatalog(world: WorldState, session: ClientSession): void {
  const p64 = PacketWriter.withOpcode(64, 3);
  p64.smartStream(world.itemCatalogStream.encoded);
  session.send(p64);
}

/**
 * S->C 196 (sub_619550): u8 playerCnt, playerCnt * (u32 itemCnt, InventoryItem[]).
 * Filters out already-expired timed items so they neither waste packet budget nor show ghost rows.
 * Note: CA.exe S->C 191 (sub_6196DC) only updates existing UIDs via sub_604ECE and cannot insert new items,
 * so multi-packet chunking cannot append overflow items; log a warning if an extreme inventory still truncates.
 */
export function sendFullInventory(world: WorldState, session: ClientSession): void {
  const now = Date.now();
  const p196 = PacketWriter.withOpcode(196, 3);
  p196.u8(session.players.length);
  const perPlayerBudget = Math.floor((MAX_RX_PACKET_LEN - 256) / Math.max(1, session.players.length));
  for (const p of session.players) {
    const all = world.db.getInventory(p.character.id, { excludeExpired: true, now });
    // Guard against exceeding CA.exe MAX_RX_PACKET_LEN (131,070 B) on huge inventories.
    const fitted: typeof all = [];
    let used = 4;
    for (const it of all) {
      const est = 24 + Buffer.byteLength(it.custom_text, "utf8") * 2;
      if (used + est > perPlayerBudget) break;
      fitted.push(it);
      used += est;
    }
    if (fitted.length < all.length) {
      world.logger.warn("inventory.truncated", {
        charId: p.character.id,
        total: all.length,
        sent: fitted.length,
        perPlayerBudget,
      });
    }
    p196.u32(fitted.length);
    for (const it of fitted) {
      writeInventoryItem(p196, it, now);
    }
  }
  session.send(p196);
}

/** Push `S->C 196` full inventory refresh to any live sibling `channel`/`shop` session carrying `charId`. */
export function syncSiblingInventory(
  world: WorldState,
  charId: number,
  excludeSession?: ClientSession,
): void {
  const sent = new Set<ClientSession>();
  for (const svc of ["channel", "shop"] as const) {
    const live = world.findOnlineOnService(charId, svc);
    if (live && live !== excludeSession && !live.closed && world.isActiveGameplaySession(live) && !sent.has(live)) {
      sent.add(live);
      sendFullInventory(world, live);
    }
  }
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

/** Push `S->C 198` quick-voice macros refresh to any live sibling `channel`/`shop` session carrying `charId`. */
export function syncSiblingMacros(
  world: WorldState,
  charId: number,
  excludeSession?: ClientSession,
): void {
  const sent = new Set<ClientSession>();
  for (const svc of ["channel", "shop"] as const) {
    const live = world.findOnlineOnService(charId, svc);
    if (live && live !== excludeSession && !live.closed && world.isActiveGameplaySession(live) && !sent.has(live)) {
      sent.add(live);
      sendFullMacros(world, live);
    }
  }
}

/** C->S 82: client requests initial lobby room list & self-info after S->C 78. */
export function handleChannelInitReady(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary || session.channelId <= 0) return;
  if (session.channelInitSynced && !world.allowQueryBurst(session.primary.account.id)) return;
  session.channelInitSynced = true;
  sendLobbySelfInfo(world, session);
  sendRoomListPage(world, session, 0);

  if (world.config.motd) {
    sendSystemNotice(session, world.config.motd);
  }
}

/** S->C 256 (sub_4C51BC L175599): lobby self UserSummary card(s) — clears CUserMap[2572]=0 on C->S 314! */
export function sendLobbySelfInfo(world: WorldState, session: ClientSession): void {
  if (session.players.length === 0) return;
  const getGuildNameCached = world.db.createGuildNameLookup();
  const w = PacketWriter.withOpcode(256, 3);
  for (const p of session.players) {
    const fresh = world.db.getCharacterById(p.character.id) ?? p.character;
    p.character = fresh;
    w.u8(1); // present
    writeUserSummary(w, fresh, getGuildNameCached(fresh.guild_id), session.channelType);
    w.u32(fresh.lucci);
    w.u8(sanitizeTwV34CharId(fresh.char_id, true, 0));
  }
  session.send(w);
}

/**
 * S->C 240 (sub_4C5168 L175570): top-3 lobby hall-of-fame / ladder podium (replied to C->S 299 sub_4C487E).
 * Strictly clamped to <= 3 entries because CA.exe writes sequentially into fixed 3 * 380 B slots at CUserMap+8388!
 */
export function sendLobbyTopUsers(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated || !session.primary) return;
  if (!world.allowQueryBurst(session.primary.account.id)) return;
  const top = world.db.getTopCharacters(3).slice(0, 3);
  const getGuildNameCached = world.db.createGuildNameLookup();
  const w = PacketWriter.withOpcode(240, 3);
  w.u8(top.length);
  for (const ch of top) {
    writeUserSummary(w, ch, getGuildNameCached(ch.guild_id), session.channelType);
  }
  session.send(w);
}

/** C->S 37: Shop / Market socket authentication. */
export function handleShopMarketAuth(world: WorldState, session: ClientSession, r: PacketReader): void {
  if (r.remaining < 2) return;
  // Throttle repeated C->S 37 re-auth on an already-authenticated socket (blocks catalog SmartStream + full-inventory flood).
  if (session.isAuthenticated && session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  const destType = r.u8(); // 1 = shop, 2 = market
  const count = Math.min(2, Math.max(1, r.u8()));
  const authed: ClientSession["players"] = [];
  const seenAccountIds = new Set<number>();
  let targetChannelId = session.channelId;
  let targetChannelType = session.channelType;
  const now = Date.now();
  const clientIp = normIp(session.remoteAddress) || "unknown";
  if (isLoginRateLimited(world, clientIp, now)) {
    const deny = PacketWriter.withOpcode(14, 3);
    deny.u8(2);
    session.send(deny);
    return;
  }

  for (let i = 0; i < count; i++) {
    if (r.remaining < 6) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const userId = r.str();
    if (r.remaining < 4) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const authKey = r.u32();
    const tok = world.getValidAuthToken(authKey, now);
    if (!tok) {
      recordLoginFailure(world, clientIp, now);
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const cleanUid = foldAsciiLower(userId.trim());
    if (
      cleanUid.length > 0 &&
      cleanUid !== foldAsciiLower(tok.username) &&
      cleanUid !== foldAsciiLower(tok.nickname)
    ) {
      recordLoginFailure(world, clientIp, now);
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    if (seenAccountIds.has(tok.accountId)) {
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    const account = world.db.getAccountById(tok.accountId);
    const character = world.db.getCharacterById(tok.charId);
    if (!account || !character || (account.ban_until !== null && account.ban_until > now)) {
      world.revokeAuthTokensForAccount(tok.accountId);
      const deny = PacketWriter.withOpcode(14, 3);
      deny.u8(2);
      session.send(deny);
      return;
    }
    seenAccountIds.add(account.id);
    if (authed.length === 0) {
      targetChannelId = tok.targetChannelId;
      targetChannelType = tok.targetChannelType;
    }
    authed.push({ authKey: tok.authKey, account, character });
  }
  if (r.remaining >= 1) r.u8(); // subParam
  const shopVer = r.remaining >= 4 ? r.u32() : 0;

  const prevShopCharIds = session.players.map((pl) => pl.character.id);
  abortIncomingCoupleProposals(world, session);
  clearSessionInviteAcl(session);
  for (const pl of authed) {
    for (const dupe of world.closeDuplicateServiceSessions(session.service, pl.authKey, session, pl.account.id)) {
      for (const dp of dupe.players) prevShopCharIds.push(dp.character.id);
      abortIncomingCoupleProposals(world, dupe);
      clearSessionInviteAcl(dupe);
      world.removeSession(dupe);
    }
  }

  session.channelId = targetChannelId;
  session.channelType = targetChannelType;
  world.setSessionPlayers(session, authed);
  if (prevShopCharIds.length > 0) {
    const newCharIds = new Set(authed.map((pl) => pl.character.id));
    const offlineReplaced = new Set<number>();
    for (const cid of prevShopCharIds) {
      if (!newCharIds.has(cid) && !world.findActiveGameplay(cid)) {
        offlineReplaced.add(cid);
      }
    }
    clearOutboundSocialPending(world, offlineReplaced, session);
  }
  session.stage = destType === 2 ? "market" : "shop";

  // Send S->C 64 item catalog when client hash differs from current catalog
  if (shopVer !== world.itemCatalogStream.streamHash) {
    sendItemCatalog(world, session);
  }

  // S->C 65 (fxstock.ini), S->C 66 (packagemap.ini) & S->C 201 (stringtable.ini):
  // CA.exe sub_578514 requires all three loaded (+10, +11, +12 == 1) before sub_617F5B populates shelves.
  const p65 = PacketWriter.withOpcode(65, 3);
  p65.smartStream(world.shopStockStream.encoded);
  session.send(p65);

  const p66 = PacketWriter.withOpcode(66, 3);
  p66.smartStream(world.packageMapStream.encoded);
  session.send(p66);

  const p201 = PacketWriter.withOpcode(201, 3);
  p201.smartStream(world.shopStringTableStream.encoded);
  session.send(p201);

  sendFullInventory(world, session);
  sendFullMacros(world, session);

  // S->C 199 (sub_586535, TW IsNation(4)=False): u32 cashBalance, u8 okFlag (1=done; 0 triggers Sleep(5)+CS 272 retry loop!)
  const p199 = PacketWriter.withOpcode(199, 3);
  p199.u32(authed[0]!.account.cash_balance);
  p199.u8(1);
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

  // S->C 16 (sub_4DD3B1): EnterShopStageNew (transitions CA.exe to stage 14 CShopStageNew).
  // NEVER emit S->C 202 here — sub_60F3F8 minimizes CA.exe and calls ShellExecuteA("open", url)!
  const primaryChar = authed[0]!.character;
  const p16 = PacketWriter.withOpcode(16, 3);
  p16.u8(0); // playerIdx
  p16.u8(0); // flag (sub_676A06)
  p16.u32(0); // (sub_676A1C)
  p16.u32(primaryChar.lucci); // lucci (sub_676CD1 — NOT cash_balance!)
  p16.u32(world.shopStockStream.streamHash); // fxstock.ini hash (sub_618615 -> S->C 65)
  p16.u32(world.shopStringTableStream.streamHash); // stringtable.ini hash (sub_61875C -> S->C 201)
  p16.u32(world.packageMapStream.streamHash); // packagemap.ini hash (sub_6186BD -> S->C 66)
  p16.str(world.config.chargeUrl); // charge-cash base URL (dword_91D2C0, validated http(s) or "")
  p16.u32(0); // sub_617874 promo/banner entry count
  session.send(p16);
}

/** C->S 12: leave current channel (or square) back to server select. */
export function handleLeaveChannel(world: WorldState, session: ClientSession): void {
  if (!session.isAuthenticated) return;
  const prevChannelId = session.channelId;
  const prevSquareSlot = session.squareSlot;
  const hadRoom = session.roomId !== null;
  const wasActive =
    hadRoom ||
    prevSquareSlot >= 0 ||
    (session.service === "channel" && prevChannelId > 0) ||
    session.stage !== "select_server";
  if (!wasActive && session.primary && !world.allowQueryBurst(session.primary.account.id)) return;
  leaveCurrentRoom(world, session);
  if (session.service === "square" || session.squareSlot >= 0) {
    leaveSquare(world, session);
  }
  abortIncomingCoupleProposals(world, session);
  clearSessionInviteAcl(session);
  const shouldDetach =
    (session.service === "channel" && prevChannelId > 0) ||
    (session.service === "square" && (prevSquareSlot >= 0 || hadRoom || prevChannelId > 0)) ||
    (session.service === "shop" && (session.stage !== "select_server" || prevChannelId > 0));
  session.stage = "select_server";
  if (shouldDetach) {
    session.channelId = 0;
    session.channelInitSynced = false;
    const departedIds = new Set<number>();
    for (const pl of session.players) {
      if (!world.findActiveGameplay(pl.character.id)) departedIds.add(pl.character.id);
    }
    clearOutboundSocialPending(world, departedIds, session);
  }
  sendServerList(world, session, false);
}
