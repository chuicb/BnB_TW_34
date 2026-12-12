/**
 * Shared caps for client-supplied text/password fields that the server accepts and re-broadcasts.
 * Every client string is additionally stripped of C0 control characters and DEL before storage or echo
 * (the inline `replace(/[\x00-\x1f\x7f]/g, "")` idiom); keeping the caps next to that idiom documents the
 * intended field widths without hiding them behind a formatter.
 *
 * These are NOT configuration knobs — they mirror fixed TW v34 client UI field widths so overlong or
 * control-laden strings never reach sessions, SQLite rows or S->C broadcasts. Widths below were read
 * from the TW v34 client (`CA.exe.c` param blocks: `CSpeakerDlg`, `CSpeakerMultiLineDlg`,
 * `CGuildBBSWnd`, `CGuildNoticeDlg`, and the shared default `sub_46E556` = 255). Administrators
 * tuning behavior-relevant limits should use `BNB_CONFIG_FILE` (see `config.ts`) instead.
 */

/** Max CP950 characters accepted for chat / team chat / whisper / speech bubble / intro / notice text.
 * Kept at 200 per user ruling (2026-12-12); the TW v34 chat input (`CCtrlTempChatEdit`) clamps to 70, but the wire-level cap stays permissive at 200. */
export const MAX_CHAT_TEXT_LEN = 200;

/** Max CP950 characters accepted for offline memo bodies (`C->S 300` and `adminCli send-memo`). */
export const MAX_MEMO_BODY_LEN = 300;

/** Max CP950 characters accepted per global megaphone broadcast line (`C->S 72`).
 * TW v34 client evidence: the single `CSpeakerDlg` field clamps at 64 (`sub_47FE61` param block `a2[62]` = 64, wire-checked by `CSpeakerDlg::sub_47F418` gate [1,64]);
 * the 巨型聊天 `CSpeakerMultiLineDlg` uses three single-line fields clamped at 46 (`a2[61]` = 46). The two UIs share this one wire opcode and cannot be told apart
 * server-side, so the shared cap is 64 — the wider of the two widths, matching the general megaphone UI; the multi-line UI already clamps to 46 client-side. */
export const MAX_MEGAPHONE_LINE_LEN = 64;

/** Max CP950 characters accepted for a guild board quick post body (`C->S 338` action 0).
 * TW v34 client evidence: `CGuildBBSWnd`'s single input field (param block `a2[61]` = 72; send gate requires at least 4 chars). */
export const MAX_GUILD_BOARD_POST_LEN = 72;

/** Max CP950 characters accepted for a guild notice title (`C->S 338` action 2/4).
 * TW v34 client evidence: `CGuildNoticeDlg`'s single-line title field (param block `a2[61]` = 40). */
export const MAX_GUILD_NOTICE_TITLE_LEN = 40;

/** Max CP950 characters accepted for a guild notice body (`C->S 338` action 2/4).
 * TW v34 client evidence: `CGuildNoticeDlg`'s `CCtrlMultiEdit` body field (param block `a2[62]` = 200; the default non-ORG MultiEdit clamps at `a2[62]` = 200). */
export const MAX_GUILD_NOTICE_BODY_LEN = 200;

/** Max CP950 characters accepted for target nicknames, custom titles, regions and the permissive login-path account cap (client echo fields). */
export const MAX_TARGET_NAME_LEN = 32;

/** Max CP950 characters for TW v34 client name fields (Beanfun nickname create/rename, register/dup-check ids, auto-register eligibility, DB fallback nicknames). */
export const TW34_NAME_MAX = 24;

/** Max CP950 characters for server-originated broadcast announcements (GM `/notice`, `BNB_MOTD` delivery paths). */
export const MAX_BROADCAST_TEXT_LEN = 240;

/** Max characters accepted for a password at any set/reset/register boundary (login creds, Beanfun, change-password, CLI reset-password). */
export const MAX_PASSWORD_LEN = 128;

/** Max CP950 characters accepted for room titles (all entry paths slice to this width). */
export const MAX_ROOM_TITLE_LEN = 40;

/** Max CP950 characters accepted for private room passwords. */
export const MAX_ROOM_PASSWORD_LEN = 16;

/**
 * User-perceived character count (Unicode code points) — the unit TW v34 client name/guild fields actually
 * constrain. Plain `.length` counts UTF-16 code units, which double-counts non-BMP characters (surrogate
 * pairs), so a 24-code-unit cap would silently accept shorter-or-longer names than the client UI allows.
 */
export function codePointLength(input: string): number {
  let n = 0;
  for (const _ of input) n += 1;
  return n;
}

/** Shared strip rule for C0 control characters and DEL (same idiom as inline `replace(/[\x00-\x1f\x7f]/g, "")` call sites). */
export function stripControlChars(input: string): string {
  return input.replace(/[\x00-\x1f\x7f]/g, "");
}

/** True when `input` contains C0 control characters or DEL (used for REJECT decisions where stripping would corrupt semantics, e.g. codes). */
export function containsControlChars(input: string): boolean {
  return /[\x00-\x1f\x7f]/.test(input);
}
