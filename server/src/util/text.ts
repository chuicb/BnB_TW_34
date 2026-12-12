/**
 * Shared caps for client-supplied text/password fields that the server accepts and re-broadcasts.
 * Every client string is additionally stripped of C0 control characters and DEL before storage or echo
 * (the inline `replace(/[\x00-\x1f\x7f]/g, "")` idiom); keeping the caps next to that idiom documents the
 * intended field widths without hiding them behind a formatter.
 *
 * These are NOT configuration knobs — they mirror fixed TW v34 client UI field widths so overlong or
 * control-laden strings never reach sessions, SQLite rows or S->C broadcasts. Administrators tuning
 * behavior-relevant limits should use `BNB_CONFIG_FILE` (see `config.ts`) instead.
 */

/** Max CP950 characters accepted for chat / team chat / whisper / speech bubble / intro / notice text (client renders up to 200). */
export const MAX_CHAT_TEXT_LEN = 200;

/** Max CP950 characters accepted for offline memo bodies (`C->S 300` and `adminCli send-memo`). */
export const MAX_MEMO_BODY_LEN = 300;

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
