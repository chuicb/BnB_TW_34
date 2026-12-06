# BnB TW v34 Server (`TypeScript 7.1 + Bun 1.4.5 + SQLite`)

Clean-room server implementation matching the `CA.exe` (爆爆王 / Crazy Arcade TW v34) wire protocol documented in `../PACKET_PROTOCOL.md` and `../docs/packets/`.

## Features

- **Exact TW v34 Crypto & Framing (`src/crypto/`)**:
  - Plaintext-feedback XOR-CBC (`0x53351d9c` / `0x63caace3`)
  - Exact 4,096 B `S_ENC` / `S_DEC` S-box tables (`0x008CE480` / `0x008CF480`)
  - MSB-first CRC-32 (`0x04C11DB7`), CRC-8 (`0x07`), and Adler-32 (`init=0`)
  - Lead-byte framing (`SC=102`, `CS=192`, `initSeq=40`, `seqStep=3`, `keySalt=231`, `initKey ∈ 0..15`), Mode 0 `Connect` + Mode 2/3 payloads
- **Exact Serialization & `SmartStream` (`src/codec/`)**:
  - Big-Endian integer XOR masks (`0x5A`, `0xA569`, `0x96CA5395`, `0x0000000071B18589n`)
  - Greedy raw-byte transform (`sub_7203F0`), `encStr` (`0x11223344` / `0x44332211`), CP950/Big5 strings via `iconv-lite`
  - OLE Automation `DATE` (`float64_LE`) for `InventoryItem` & Windows `SYSTEMTIME` (16 B)
  - `SmartStream` (`0x18` header, zlib-9 auto-compression, `adler32(init=0)` hash) + `ssi1` `.ssd` reader/writer
- **All 6 Network Services (`src/server.ts`, `src/net/udp.ts`)**:
  - Login TCP (`:3838`) & Login UDP Probe (`:3839`, `03 00 05 a6` → `03 00 02 b3`)
  - Channel / Lobby / Prepare / Battle TCP (`:3840`) — incl. 1P/2P login (`S→C 4` 20-field layout), `S→C 208`→`206` map hash sync, rooms (`S→C 82/83/84/85/87/88/90/94/104/107..112/115/117/136`), AI slots, practice rooms, chatting & atomic exchange rooms (`S→C 129/130`), bombs/blocks/items/bubble/death (`S→C 140..145,147,149,172,174,180`), Timebomb (`S→C 186`), StageClear/Boss/Monster/RabbitCatch/Paint/AI battle relays (`S→C 148,152..154,157,158,160,167,169,171,173,181..184,270,272,278,279`), authoritative match settlement (`S→C 151`), end-round confirm (`S→C 185`), and return to room (`S→C 156`)
  - Shop / UserMarket TCP (`:3841`) — session auth (`S→C 64/65/66/201/196/198/199/16`, plus `281/282` for Market; `S→C 202` sent only on explicit `C→S 281`), real non-zero-hash `fxstock.ini` (`S→C 65`) + `packagemap.ini` (`S→C 66` / `C→S 258`) + `stringtable.ini` (`S→C 201` / `C→S 282`), atomic bundle expansion on purchase & gift claim (`S→C 200` `BuyResult`, real `C→S 275` popup accept/reject), extend (`C→S 285` uid/`item_id`), delete (`S→C 203`, TW 8B `C→S 274`), sell-back (`S→C 212`), rename ticket (`S→C 213`), target MyInfo/wardrobe (`C→S 292/296` → `S→C 222`, `C→S 293` → `S→C 221`), MyPage hash sync (`C→S 298/305` → `S→C 224`), surprise egg (`C→S 315..318` → `S→C 257/258/259`), equipment save (`S→C 197`, `0xFF` unequipped), 8 quick-voice macros (`S→C 198`), gifts (`S→C 238/204/214`, expiry support), coupons (`WELCOME2026`, `S→C 205` with TW `sub_588A62` codes), gachapon (`S→C 255` 4-slot + 21-field `ShopItem`), lobby top-3 podium (`C→S 299` → `S→C 240`, max 3 slots) & self summary refresh (`C→S 314` → `S→C 256`), guild mark (`S→C 353`), auction browse/list/cancel/search/buy/claim with optional seller tax & live seller sold push (`S→C 281..291`, signed `i16` `sub_5DFE6D` errors)
  - Square (Secret Garden) TCP (`:3842`) — enter/snapshot/join/leave (`S→C 327/328/330/331`), batch movement (`S→C 332`), emoticons/state (`S→C 333/334`), bombs/items/interact (`S→C 339..341,347`), Domino minigame (`S→C 343..346`), PK invites & match start (`S→C 350..352`)
  - P2P UDP Relay (`:3850`) — 8-byte `[srcAuthKey_be][dstAuthKey_be]` room relay + `type=4` keep-alive
- **Social, Quests & Moderation (`src/handlers/social.ts`, `src/handlers/common.ts`)**:
  - Public/team/guild chat (`S→C 20/17`), whisper (`S→C 22/23`), speech bubbles (`S→C 25`), megaphone (`S→C 80`), `PUserInfoResult` (`S→C 73`), `/find` (`S→C 74`), direct invites (`S→C 76`), `/notice` (`S→C 21` type `0`)
  - Quests (`C→S 43/44` → `S→C 248`), player reports (`C→S 105`), password change (`C→S 36` → `S→C 37`)
  - Memos (`S→C 242..246`), Couple (`S→C 250..254`), Guild (`S→C 292..316` incl. 16-field `295`, direct 12-field `306`, `298/299/301/302/303/304/309/310/311/312/314/315/316`)
- **Authentic TW v34 Catalog, Reliability & Protocol Coverage**:
  - **228 C→S TCP opcodes** routed (**100% of active TW v34 ops**; the only 7 literal `CSendPacket` opcodes omitted from `CA.exe` are non-TW/disabled: `264`, `312`, `365`, `378`, `385..387`) and **190 distinct S→C opcodes** emitted & verified against `CA.exe`, backed by **18 SQLite tables** (`bun:sqlite` WAL + Argon2id passwords via `Bun.password`, with secondary indexes and automatic schema migrations)
  - Per-socket RX buffer cap (`256 KiB`), TX partial-write `drain` backpressure queue (`4 MiB` cap), CSPRNG session keys (`crypto.getRandomValues`), strict FIFO async packet dispatch chain (`256`-packet queue cap), per-service opcode isolation, 24h auth-token TTL + IP-bound UDP relay, and decoupled 15s orphan-room reaper
  - 12 maps across 11 authentic TW v34 map themes & CP950 descriptions extracted from `csysstr.ssd` (`Village`, `Patrit`, `Forest`, `Factory`, `Mine`, `Ice`, `Ocean`, `Desert`, `Camp`, `Cemetery`, `Cookie`) + 19 shop items across `CA.exe` item categories (`1, 9, 10, 11, 13, 15, 17, 20, 34, 36, 37, 39`, incl. starter bundle `8001` mapped in `packagemap.ini`, guild mark `3002`, guild limit `3004`, and egg hammer `4002`)
  - Dynamic `C→S 0` `.ssd` diff-sync (`S→C 192` `fxdynimginfo.ssd`, `S→C 2` `csysstr.ssd`, `S→C 1` `multisvr.ssd`, `S→C 51` `filterstr.ssd`) when a client reports a mismatched non-zero hash
  - Pre-generated `data/multisvr.local.ssd` (`127.0.0.1:3838`, `25 B`, Adler-32 `0x0a8101b1`) ready for local testing without modifying root `multisvr.ssd`

## Quick Start

```bash
cd server
bun install
bun run typecheck   # TypeScript 7.1 strict check
bun test            # 84 unit + end-to-end simulated client tests (24 unit + 60 E2E)
bun run start       # Launch all 6 services
```

## Generating a Local `multisvr.ssd`

Original client files in the repo root are untouched. Generate a local copy targeting your server:

```bash
bun run make-multisvr -- --inspect ../multisvr.ssd
bun run make-multisvr -- --host 127.0.0.1 --port 3838 --out data/multisvr.local.ssd
```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `BNB_BIND_HOST` | `0.0.0.0` | Listen interface |
| `BNB_PUBLIC_IP` (`BNB_PUBLIC_HOST`) | `127.0.0.1` | IPv4 advertised in `S→C 7`, `137`, `373` (host-order `u32`; `BNB_PUBLIC_HOST` is legacy fallback) |
| `BNB_LOGIN_PORT` | `3838` | Login TCP port |
| `BNB_LOGIN_UDP_PORT` | `3839` | Login UDP probe port (defaults to `BNB_LOGIN_PORT + 1`) |
| `BNB_CHANNEL_PORT` | `3840` | Channel / Lobby / Room / Game TCP port |
| `BNB_SHOP_PORT` | `3841` | Shop & UserMarket TCP port |
| `BNB_SQUARE_PORT` | `3842` | Square TCP port |
| `BNB_UDP_RELAY_PORT` | `3850` | UDP P2P relay port |
| `BNB_DB_PATH` | `data/bnb_tw34.db` | SQLite database file path |
| `BNB_SEED_WELCOME_COUPON` | `true` (`false` in Docker) | Seed default `WELCOME2026` coupon on startup |
| `BNB_ASSETS_DIR` | `..` | Directory of client `.ssd` / `.idx` files for `C→S 0` hot-sync & validation (empty = disable) |
| `BNB_CONFIG_FILE` | *(empty)* | Optional external JSON config override file (`economy`, `settlement`, `rateLimits`, `starterItems`, `channels`, extra catalogs, `gachaPool`, `eggPool`, `guildTierThresholds`; see `config.example.json`) |
| `BNB_CHARGE_URL` | *(empty)* | Optional safe `http(s)` cash-charge URL passed in `S→C 16` / `S→C 224` |
| `BNB_AUTO_REGISTER` | `true` (`false` in Docker) | Auto-create account on first login (`false` to require explicit registration) |
| `BNB_OPEN_GM_COMMANDS` | `false` | Allow privileged GM slash commands for non-GM accounts (dev only) |
| `BNB_MIN_PASSWORD_LEN` | `1` (`6` in Docker) | Minimum password length for registration / password changes (`1..128`) |
| `BNB_ARGON2_MEMORY_KB` | `4096` (`19456` in Docker) | Argon2id memory cost in KiB (`4096..1048576`) |
| `BNB_ARGON2_TIME_COST` | `1` (`2` in Docker) | Argon2id iteration/time cost (`1..20`) |
| `BNB_ENABLE_CHAT_FILTER` | `false` | Mask player texts (chat, room titles, memos, gifts, profiles, macros, item text, couple/guild) & reject filtered names via `filterstr.ssd` |
| `BNB_STRICT_MAP_VALIDATION` | `false` | Reject unknown `mapId`s in `C→S 75` create room, `C→S 80` practice, `C→S 86` select map & `C→S 93` match start when not in merged catalog |
| `BNB_MAX_CONNECTIONS` | `2048` | Max concurrent TCP connections across all listeners (`0` = unlimited) |
| `BNB_MAX_CONNECTIONS_PER_IP` | `64` | Per-IP concurrent TCP connection cap (`0` = unlimited) |
| `BNB_IDLE_TIMEOUT_MS` | `0` | Idle socket disconnect timeout in ms (`0` = disabled) |
| `BNB_MAINTENANCE_INTERVAL_MS` | `0` | Periodic online DB maintenance sweep interval in ms (`0` = disabled; e.g. `3600000` = 1h) |
| `BNB_MATCH_LOAD_TIMEOUT_MS` | `30000` | Max wait (ms) for all room players to finish `C→S 130` map load |
| `BNB_MATCH_RETURN_PROBE_MS` | `6000` | Delay (ms) after `S→C 151` before sending `S→C 185` return probe |
| `BNB_MATCH_FORCE_RETURN_MS` | `15000` | Fallback wait (ms) after `S→C 185` before forcing return to waiting room |
| `BNB_MARKET_TAX_BPS` | `0` | UserMarket seller proceeds tax in basis points (`0..5000` = `0%..50%`) |
| `BNB_MARKET_LISTING_DAYS` | `3` | UserMarket listing expiration window in days (`1..365`) |
| `BNB_GIFT_EXPIRE_DAYS` | `0` | Default gift expiration window in days (`0` = never expire, `1..3650`) |
| `BNB_EXP_RATE` | `1` | Match settlement EXP reward multiplier (`0.1..100`) |
| `BNB_LUCCI_RATE` | `1` | Match settlement & Lucci-brick reward multiplier (`0.1..100`) |
| `BNB_EXP_PER_LEVEL` | `1000` | Linear EXP threshold per level (`100..1000000`; `min(999, floor(exp / expPerLevel) + 1)`) |
| `BNB_MATCH_TIME_LIMIT_SEC` | `180` | Default battle round time limit in seconds (`30..3600`) |
| `BNB_GACHA_CASH_PRICE` | `50` | `C→S 310` gachapon Cash spin cost when no ticket is held (`0` = ticket required) |
| `BNB_QMARK_LUCCI_REWARD` | `500` | `C→S 288` daily Q-mark Lucci reward (`0` = disabled) |
| `BNB_LUCCI_BRICK_REWARD` | `10` | `C→S 134` base Lucci brick reward before `BNB_LUCCI_RATE` |
| `BNB_UNCATALOGED_EXTEND_PRICE` | `500` | Fallback Lucci price for `C→S 285` on uncataloged items (`0` = disallow) |
| `BNB_UNCATALOGED_EXTEND_DAYS` | `30` | Fallback extension duration in days for `C→S 285` on uncataloged items (`1..3650`) |
| `BNB_UNCATALOGED_SELL_LUCCI` | `100` | Fallback Lucci payout for `C→S 286` on uncataloged items (`0` = disallow) |
| `BNB_LOG_FORMAT` | `text` | Structured logging format (`text` \| `json` NDJSON) |
| `BNB_METRICS_PORT` | `-1` | Optional HTTP `/health` & `/metrics` (`?format=prom`) port (`-1` = disabled, `0` = ephemeral) |
| `BNB_METRICS_HOST` | `127.0.0.1` | Bind address for optional HTTP `/health` & `/metrics` listener |
| `BNB_METRICS_TOKEN` | _(empty)_ | Optional Bearer token requiring `Authorization: Bearer <token>` on `/metrics` (constant-time SHA-256 compare) |
| `BNB_MOTD` | `歡迎來到爆爆王 TW v34 伺服器！` | Welcome banner |
| `BNB_VERBOSE` | `false` | Log connections and unhandled opcodes |

## Docker Deployment

```bash
cd server
cp .env.example .env            # Edit BNB_PUBLIC_IP for LAN/WAN clients
docker compose up -d --build    # Exposes 3838, 3840-3842 TCP + 3839, 3850 UDP
docker compose ps               # Built-in UDP probe healthcheck (030005a6 -> 030002b3)
```

`docker-compose.yml` mirrors `Dockerfile`'s production-safe defaults (`BNB_AUTO_REGISTER=false`, `BNB_SEED_WELCOME_COUPON=false`, `BNB_MIN_PASSWORD_LEN=6`, Argon2id `19456 KiB / 2`), leaves the 15 `BNB_CONFIG_FILE`-overridable fields (`BNB_CHARGE_URL`, `BNB_MOTD`, and the 13 numeric economy/round vars) empty unless explicitly set so JSON config values are never clobbered, mounts `./data` for the SQLite WAL database, and read-only binds `../{csysstr,filterstr,fxdynimginfo}.ssd` + `../Fx.idx` into `/assets` for `C→S 0` dynamic hot-sync and offline `check-config` cross-checking.

## GM / Admin CLI (`src/tools/adminCli.ts`)

Safe to execute while the server is online (SQLite WAL mode):

```bash
bun run admin -- stats
bun run admin -- list-users --limit 20
bun run admin -- inspect bazzi
bun run admin -- give-lucci bazzi 100000
bun run admin -- give-cash bazzi 5000
bun run admin -- give-item bazzi 1001 --qty 1 --days 30
bun run admin -- remove-item bazzi 1
bun run admin -- rename-char bazzi bazzi_pro
bun run admin -- divorce bazzi
bun run admin -- set-level bazzi 50 --exp 120000
bun run admin -- set-emblem bazzi 1 2 3
bun run admin -- set-ring-level bazzi 3
bun run admin -- create-coupon SUMMER2026 2001 --qty 1 --days 7 --max-uses 500 --expire-hours 168
bun run admin -- list-coupons
bun run admin -- list-coupon-redemptions SUMMER2026 --limit 20
bun run admin -- delete-coupon WELCOME2026
bun run admin -- send-memo bazzi "活動獎勵已發放！" --from GM
bun run admin -- ban spammer --hours 24
bun run admin -- unban spammer
bun run admin -- set-gm bazzi 1
bun run admin -- reset-password bazzi newPass123
bun run admin -- delete-account olduser --confirm
bun run admin -- list-guilds 50
bun run admin -- disband-guild 1
bun run admin -- list-market 50
bun run admin -- cancel-market 1
bun run admin -- list-reports 50
bun run admin -- delete-report 1
bun run admin -- prune-old-reports 90
bun run admin -- prune-expired-items
bun run admin -- prune-old-memos 30
bun run admin -- prune-qmark
bun run admin -- prune-expired-gifts
bun run admin -- reclaim-expired-market
bun run admin -- run-maintenance
bun run admin -- db-check
bun run admin -- backup data/backup.db
bun run admin -- check-config config.example.json
bun run admin -- inspect-assets ..
bun run admin -- inspect-assets .. --maps
bun run admin -- inspect-assets .. --all-maps
bun run admin -- inspect-assets .. --json
```

Pass `--db /path/to/bnb_tw34.db` (or set `BNB_DB_PATH`) to target a specific database file. `help` / `--help`, `check-config`, and `inspect-assets` all run offline without creating or opening SQLite (`check-config` also cross-checks configured maps/themes when `Fx.idx` is present; `inspect-assets` streams directly from `Fx.idd.zip` when `Fx.idd` has not been extracted, verifies `sub_6F2400` CRC-32 checksums and `ObjectTable` indices, and accepts `--maps` / `--all-maps` for single-pass `Map/*` binary header, team/spawn count, and advisory `maxPlayers` checks).

Uncataloged `C→S 285` extend and `C→S 286` resell fallbacks can be customized via `economy.{uncatalogedExtendPrice,uncatalogedExtendDays,uncatalogedSellLucci}` in `BNB_CONFIG_FILE` or `BNB_UNCATALOGED_EXTEND_PRICE` (`500`, `0` = disallow), `BNB_UNCATALOGED_EXTEND_DAYS` (`30`), and `BNB_UNCATALOGED_SELL_LUCCI` (`100`, `0` = disallow).

Inventory row cap and per-account social/chat burst limits can be tuned via `BNB_CONFIG_FILE` (`config.example.json`): `economy.maxInventoryItems` (`1..5000`, default `2000`; enforced atomically across shop/package buy, gift claim, coupon redeem, gachapon, egg break, market buy, and room exchange, while allowing net-zero single-qty ticket/hammer/1-for-1 trades and exempting market cancel/reclaim) and `rateLimits.{chatWindowMs,maxChatPerWindow,socialWindowMs,maxMemosPerWindow,maxInvitesPerWindow}` (`max* = 0` disables that limiter; covers chat/bubbles/emoticons/`C→S 99`/`C→S 156` AI voice, profile/intro/basket saves `C→S 65`/`C→S 295`/`C→S 318`, memos & guild BBS post/notice/settings CRUD, and direct/room/guild/couple/Square-PK invites & guild applications; expired timestamps are pruned by `pruneRateLimitTrackers`). The authenticated UDP P2P relay unconditionally requires active IP-matched TCP sessions in the same room (resolved in O(1) via `WorldState.sessionsByAuthKey` secondary authKey indexing rather than linear `world.sessions` scans) and sweeps disconnected/expired peer endpoints automatically. Square water bombs (`16`/player, `256` global) and domino chains (`8`/player, `64` global, auto-pruned after `10s` post-ignition) prevent single-player plaza starvation, Square PK replies (`C→S 380` → `S→C 351`) normalize out-of-range non-zero codes to `3` (`PlayWithReject`) and clear reciprocal pending challenges on mutual accept, `C→S 5` counts all live Square TCP sessions regardless of origin `channelId` and rejects mid-match channel switches, `C→S 12` resets `channelId = 0` and sweeps incoming/outgoing couple proposals & outbound pending guild invites (and `C→S 6`/`37` re-auth / duplicate kicks / disconnect cleanup clear stale `pendingGuildInvite`, `pendingPkChallenges`, `invitedRooms`, `prevRoomId`/`prevRoomKey`, plus outbound pending couple proposals & guild invites for any replaced offline characters so cross-account re-auth can never inherit prior private room invitations or rejoin bypass tokens), waiting battle rooms warn and auto-transfer AFK hosts (`S→C 118` `BanChiefWarning` at `30s` + `S→C 136` transfer at `45s` once all remote guests are ready; only state-changing `C→S 83/86/87/88/89/90/91/96` title/map/team/char/bot/slot/kick/AI-level adjustments refresh the timer and broadcast lobby `S→C 85`, while no-op calls still send their room ack without resetting AFK countdown (`C→S 88` skips redundant SQLite writes on unchanged `char_id`, `C→S 91` revokes `invitedRooms` & `prevRoomId`/`prevRoomKey` for kicked sessions, `C→S 94` returns early on empty target nicknames and resolves live slot nicknames from session cache without N+1 DB lookups, `sweepIdleRoomHosts` self-heals future-skewed AFK timestamps on backward NTP clock jumps, and `C→S 96` ignores occupied human slots), `C→S 75/77/80` require a live non-Square channel (`C→S 75` normalizes unknown `gameMode` to `0` via `VALID_GAME_MODES`; `C→S 80` also rejects Exchange channels), `C→S 85/86/97` reject `exchange`/`chatting` rooms (`C→S 97` requires a valid owned slot), room placement masks `charId & 0x3f` and resets slot battle counters (`kills`/`deaths`/`trapped`/`endAcked`) on join/leave/`C→S 89`/`C→S 90` slot toggles, whitespace-only `C→S 16/20` messages do not consume chat burst quota, `C→S 72` enforces `allowChatBurst` before SQLite fee transactions (capping broke-player retries and `megaphoneCooldownMs=0` floods), `C→S 300` validates empty receiver / exact self-memo / empty body before SQLite lookup (eliminating zero-quota nickname enumeration via `11` vs `13`) and `C→S 340` fast-rejects `guildId <= 0` without DB reads, all per-character cooldown limiters (`C→S 72/105/288/390/391`), all per-IP auth/register/dup-check helpers & `setBoundedIpWindow`, all 15 tracker maps in `pruneRateLimitTrackers`, `pruneStaleAuthTokens`, `reapOrphanRooms`, `idleTimer`, and UDP relay `lastSeen` guard against backward NTP clock jumps (`now >= lastAt` / `ts <= now` / future-skew clamp), no-op self-delegation is ignored and `2P` sibling delegation preserves the countdown; `C→S 89` clamps AI `teamId` to `0..7` & syncs lobby `S→C 85`, and `C→S 90` rejects `exchange` rooms & marks re-opened `practice` AI slots ready), guild disband / officer quit / demotion / kick sweep dangling `pendingGuildInvite` records, `C→S 357` normalizes decline reasons to `1..3` and skips detached `channelId <= 0` inviters, guild BBS posts & notices resolve live author nicknames via `LEFT JOIN characters` (with `COALESCE` fallback for deleted authors), character renames (`C→S 287`) propagate live across `authTokens`, `pendingGuildInvite`, and `pendingProposals`, couple proposals (`C→S 307/308`) enforce one active outgoing proposal per proposer and unlock displaced third-party proposers via `S→C 252(15)` on marriage, all consumable item paths (`C→S 4/286/287/310/315/377/383`) reject equipped inventory rows (`equip_slot !== 0xFF`) without Cash fallback and prefer unequipped copies when duplicate stacks exist, no-op preference/profile/quest/equipment/macro/text/guild updates (`C→S 43/65/71/73/103/277/278/279/295/339/352`) skip redundant SQLite writes (and truncated `C→S 65` / unchanged `C→S 295` / unknown `C→S 318` / empty-target `C→S 70/307/354` / blank `C→S 22/123/371` speech bubbles do not consume burst quota), `C→S 113` rejects dead-slot ghost events across all `subType`s (`0x0..0xE`) for non-hosts, duplicate deaths & dead trap flips, `C→S 130` (`maybeEmitMatchStart`) ignores post-settlement map-load packets so `S→C 137` never fires after `S→C 151`, `maybeFinishMatchReturn` requires `matchSettled === true` while match return (`S→C 156`) clears bombs, syncObjects, captain state & slot battle counters, uniform `gachaPool`/`eggPool` fallbacks (`C→S 310/315`) exclude package wrapper IDs, `C→S 2/31` auto-registration atomically reserves per-IP `maxRegistersPerIp` quota and runs two-pass 2P verification (existing/non-auto-register slots first, pre-insert case-insensitive duplicate check, and exact `created: true` rollback on partial 2P failure so failing 2P logins never orphan newly created 1P accounts, without blocking existing accounts on full IPs) and `C→S 4` Beanfun 2P registration consumes 2 quota slots (pre-auth `C→S 4`/`35` also enforce `allowDupCheckForIp` before username/nickname SQLite lookups to block unthrottled enumeration, while authenticated `C→S 4` rename enforces `allowWriteBurst`), `extraQuests` supports optional server-authoritative prerequisites (`requireAdvance`, `minStep`, `minLevel`, `minMatches`, `minWins`) enforced atomically on `C→S 44` while `C→S 43` writes are burst-capped via `allowMemoBurst`, SQLite explicitly sets `PRAGMA synchronous = NORMAL` and exposes atomic `tryAddMemo` (`100`, CLI `--force` override) / `tryAddGift` (`255`) / `countUnclaimedGifts` inbox caps, `index.ts` emits structured `server.insecure_defaults` startup warnings when permissive dev defaults are exposed off-loopback (or `BNB_OPEN_GM_COMMANDS=true`), `docker-compose.yml` enables `read_only`, `no-new-privileges`, `cap_drop: [ALL]`, `/tmp` tmpfs, `pids_limit: 256`, and `mem_limit: 512m`, `C→S 100` orders `S→C 129(10)` received containers by ascending slot index, `C→S 338` strictly separates BBS (`action=1`) and notice (`action=3/4`) rows for all ranks, detached `channelId=0` sessions (`C→S 12`, which also clears `invitedRooms` & `prevRoom*`) are excluded from channel/lobby/room lookups, reject `C→S 70/76/307/354` invites/joins/proposals, ignore `C→S 78/81/82/324` lobby transitions, suppress live `S→C 17` guild chat (`getGuildOnlineSessions`), `S→C 246` memo notifies and `S→C 298(1)`/`S→C 316` guild approval/kick/disband pushes, fall back `C→S 20` whispers, `C→S 66` `/userinfo` and `C→S 68` `/find` lookups to open Square/Shop sockets (else offline `S→C 23(0)`/`S→C 74(0)`; blank `C→S 66/68` skip SQLite), and defer live `S→C 204` gift pushes to open Shop sockets, legacy `C→S 6` auth on the Shop TCP service sets `stage = "shop"`, coupon lookup/redemption/deletion match case-insensitively (`COLLATE NOCASE`), `C→S 389` restores `session.channelId`/`channelType` before sending the lobby room list, leaving Square detaches in-flight bomb ownership so recycled slots are never falsely throttled, active matches block mid-battle room/Shop/Market/Channel/return transitions (`C→S 5/75/76/77/80/81/319/326`), room & direct invites (`C→S 21`, `C→S 70` `kind ∉ {1,2}` → `S→C 76(8)` `AskExBusy` for both sender and target), non-host `C→S 114/127/155` script/NPC spawns, non-host `C→S 128/131/138` Mode `14` wave/RNG-seed/NPC kill score & reset spoofing, non-host alive/single-life `C→S 145` respawn bubble-escape exploits, dead-player / invalid-slot ghost actions (`C→S 108/109(unknown-bomb)/110/111/116/121/122/124/126/129/135/138/139/140/143/147/154/156/159`), duplicate `C→S 100` exchange confirms (`action=4`), and all post-settlement gameplay relays (`C→S 135/138/159`), Mode `2` (`CBulaComponent`) tracks painted/captured tiles (`C→S 139/140`) for timeout scoring, Mode `4` (`CRabbitCatchComponent`) deduplicates `C→S 120 subType=0` catches/expirations (up to `512`/round, anti-spoof slot ownership), broadcasts byte-exact `S→C 158` (`slotIdx, playerScore, 1, teamId, min(99, teamScore)`), and settles strict team rabbit-catch leaders on timeout, Mode `1` (`CKartComponent`) & Mode `10` (`CSurvivalComponent`) enable non-host respawn (`C→S 145` → `S→C 155` with death count) and timeout kill-lead scoring, Mode `13` (`CTimebombComponent`) tracks the active alive bomb carrier (`C→S 147 subType=3`, cleared on carrier death/reset) so final timeout detonation awards the win when only one opposing team survives without the bomb, Modes `3` (`CEvent2004Component`), `11` (`CHedgehogComponent`), and `16` (`CAIBattleComponent`) settle multi-team timeouts by strict surviving-slot count (tie-broken by strict team kill lead, else draw), optional `welcomeCoupon.{code,itemId,quantity,days,maxUses}` in `BNB_CONFIG_FILE` customizes the startup coupon seeded when `seedWelcomeCoupon=true` (default `WELCOME2026`, `1001×10`, permanent, `10_000` uses), `/metrics` exposes `bnb_udp_packets_relayed_total`, `bnb_udp_packets_dropped_total`, `bnb_query_rate_limited_total`, `bnb_chat_rate_limited_total`, `bnb_memo_rate_limited_total`, `bnb_invite_rate_limited_total`, `bnb_auth_rate_limited_total`, `bnb_coupon_rate_limited_total`, `bnb_qmark_rate_limited_total`, `bnb_megaphone_rate_limited_total`, `bnb_report_rate_limited_total`, `bnb_square_room_rate_limited_total`, and `bnb_write_rate_limited_total` operational counters (24 counters total), `CExchangeStage` (`C→S 100 action=3` resolves offers via indexed `db.listUnequippedInventoryByItemId()` + PK `getInventoryItem()` instead of 5,000-row full inventory scans, and `action=4`) deletes all offered rows from both participants before stacking received grants so mutual swaps of the same permanent consumable never lose items, `C→S 286` resell computes BigInt-exact proportional payouts across merged permanent consumable stacks (rejecting `>MAX_U32` overflow without deleting items), `S→C 205` (`C→S 284`) and `S→C 255` (`C→S 310`) report exact granted delta quantities on stack merge, `C→S 6(re-auth)/9/10/12(idle)/37(re-auth)/43(lookup)/47(uncached)/64/66/67/68/76(miss,pwd)/77/78(lobby-idle)/79/81(fallback)/82(repeat)/151/258/272/279(empty)/280/281/282/285(empty-maplist)/288(gift-list)/292/293/298/299/300(lookup)/301/305/306/314/316/317/319/321/326/327/335/340(lookup)/349/350/353/354(lookup)/356/366/367/388/389/393` client queries/syncs enforce `allowQueryBurst` (61 guarded handler sites total, covering 100% of `sendFullInventory`, `sendRoomListPage`, and `.smartStream` client entry points; `C→S 0` version sync is restricted to once per TCP connection via `session.versionSynced` blocking repeated ~83 KB `.ssd` amplification; `C→S 2/31` and `C→S 29` record `loginFailuresByIp` on banned-account and duplicate 1P==2P rejections after Argon2id verification to stop banned-credential CPU DoS; `C→S 5` short-circuits unauthenticated/invalid requests before session/DB scans; `C→S 9/10` are removed from `PRE_AUTH_OPCODES` and require authentication alongside `C→S 12`, `C→S 285` empty map-list, `C→S 298/305`, and strict-`playerIdx` `C→S 335`; real `C→S 12`/`C→S 78` exits, unpassworded/invited `C→S 76` joins, initial `C→S 6/37` auth, internal post-purchase `S→C 199` pushes, and `C→S 288` QMark roulette remain decoupled), `rateLimits.{writeWindowMs,maxWritesPerWindow}` (default `10_000 ms` / `60`, `0` = unlimited) guards all 39 SQLite-mutating economy/market/shop/guild/couple/profile/exchange/slash handler sites (`C→S 4(rename)/44/71/73/88/100/103/273/274/275/277(dirty)/278/279(dirty)/283/285/286/287/289/291/302/303/308/309/310/315/329/330/332/333/338/339/341/342/355/364/377/383`) via `allowWriteBurst` (leaving read-only no-ops and empty `C→S 277` shop exits unblocked, incrementing `bnb_write_rate_limited_total`), `economy.{maxActiveMarketListings,maxGuildPosts,maxGuildRequestsPerGuild,maxGuildRequestsPerChar,maxBasketItems}` (defaults `50 / 200 / 200 / 10 / 64`) externalize the per-seller active market listing cap, guild board/request caps, and basket size cap, `rateLimits.maxPasswordChangesPerWindow` (default `5` per `loginWindowMs`, `0` = unlimited) guards format-valid `C→S 36` password changes against Argon2id CPU-DoS floods (incrementing `bnb_auth_rate_limited_total`), `rateLimits.maxUdpPacketsPerSec` (default `300` PPS per `authKey`, `0` = unlimited) caps inbound UDP P2P relay bursts in O(1) directly on `RelayPeer` (incrementing `bnb_udp_packets_dropped_total`), `db.getEquippedInventory()` / `db.listUnequippedInventoryByItemId()` / `db.countGuildRequests()` / `db.createGuildNameLookup()` avoid full inventory/join-request scans and N+1 guild-name lookups on hot snapshot/exchange paths, `getClaimableMarketLucci()` / `claimMarketProceeds()` / `getGuildMemberIds()` / `reclaimExpiredMarketListings(..., maxBatches)` use bounded overflow-safe cursor pagination (BigInt chunked `SUM` capped past `MAX_U32` with SQL-side `price = price - ?` subtraction prevents both `INT64_MAX` SQLite overflow and float64 loss; `runMaintenance` and `reclaim-expired-market` drain up to 10×1,000 rows while inline market handlers stay capped at 1×1,000), and `setCouponExpiry()` / `create-coupon` enforce `COLLATE NOCASE` consistency, offline `adminCli` (`give-item`, `cancel-market`, `reclaim-expired-market`, `run-maintenance`) honors `economy.stackConsumables` via `buildStackableItemIds`, all explicit-`playerIdx` mutating/basket handlers (`C→S 65/72/103/275/278/279/295/315/317/318/332`, plus `C→S 287/307/308/309`) reject out-of-range `playerIdx` instead of falling back to `1P` (charging `target.account.id` burst quota on 2P `C→S 43`/`318`, while preserving normalized `replyIdx = 0` on `C→S 43/44/277`), collision-safe 2P exact-`uid` item resolution covers `C→S 274` delete, `C→S 285` extend (charging the owning account/character), `C→S 286` resell (crediting & announcing `owner.nickname`), and `C→S 329` market list (completing end-to-end 2P UserMarket list/cancel/claim without ever crossing from `1P` onto `2P` on ambiguous catalog `item_id`s or `CA.exe` UI slot indices), `BNB_CONFIG_FILE` also accepts an optional strictly whitelisted `server` object (`29` non-secret runtime/network/policy/timer/observability fields with `overrides > BNB_* env > JSON server.* > defaults` precedence, automatic `channels[].port` / `loginUdpPort` inheritance, strict rejection of `metricsToken` secrets and `configFile` recursion, JSON-formatted invalid-env warnings when `BNB_LOG_FORMAT=json`, and automatic `envShadowed` / `config.server_keys_shadowed` diagnostics whenever non-empty `BNB_*` env vars — such as the production-safe defaults baked into `Dockerfile` / `docker-compose.yml` — override keys in `server.*`), exiting `CShopStageNew` via `C→S 277 (saveMode=1, isShop=1)` emits `S→C 100 (u16 targetStage)` (`12` battle, `16` chatting, `17` exchange, `18` practice, `11` lobby/square) so real `CA.exe` returns cleanly via `C→S 81`, per-IP sliding-window limiters enforce a hard ceiling (`MAX_IP_RATE_TRACKERS = 16,384`) against IP rotation floods, per-account sliding-window limiters and per-character cooldown maps (`lastQmarkByCharId`, `dailyQmarkByCharId`, `lastMegaphoneByCharId`, `lastReportByCharId`, `lastSquareRoomByCharId`, `couponAttemptsByAccount`, `chatAttemptsByAccount`, `memoAttemptsByAccount`, `inviteAttemptsByAccount`, `queryAttemptsByAccount`, `passwordChangeAttemptsByAccount`, `writeAttemptsByAccount`) enforce `MAX_ACCOUNT_RATE_TRACKERS = 16,384`, heavy paginated SQLite list/search endpoints (`C→S 328/331` market browse/search and `C→S 336/337/343/344/345/346/347/348` guild list/search/members/board/notices/requests) are burst-limited via `rateLimits.{queryWindowMs,maxQueriesPerWindow}` (default `10_000 ms` / `120`, `0` disables), `economy.stackConsumables` (default `false` to preserve distinct row `uid`s) enables opt-in stacking of permanent unequipped empty-`custom_text` consumables (`category === 1`, capped at `MAX_U32` per row with exact net-new slot accounting across shop/package buys, gift claims, coupon redemptions, gachapon, egg breaks, market buy/cancel/reclaim/maintenance, and room exchange), `economy.guildInitialMemberLimit` (`1..500`, `<= guildMaxMemberLimit`, default `50`) configures newly created guild capacity, `economy.maxBrickRewardsPerRound` (`0..512`, default `40`) configures per-round `C→S 134` Lucci brick reward caps, `economy.maxRoomsPerChannel` (`1..255`, default `255`), `economy.maxMemosPerChar` (`1..10_000`, default `100`), `economy.maxUnclaimedGiftsPerChar` (`1..255`, default `255`), `economy.gmMaxGrantAmount` (`0..MAX_U32`, default `9_999_999`), and `economy.{hostIdleWarnMs,hostIdleTransferGraceMs}` (default `30_000 ms` / `15_000 ms`; `hostIdleWarnMs = 0` disables AFK host transfer) externalize room/inbox/GM/AFK caps, lazy market expiry reclaims (`browseMarket` / `searchMarket` / `createMarketListing` / `getSellerActiveListingIds`) forward `stackableItemIds` for consistent stacking, 2P Cash item extensions (`C→S 285` by exact `uid`) emit `S→C 199` carrying the owning `2P` account's updated Cash balance instead of `1P`'s, and match settlement records configurable `characters.points` (`settlement.{winPoints,drawPoints,losePoints}`, default `3/1/0`), same-team `couples.points` (`settlement.{coupleWinPoints,coupleDrawPoints,coupleLosePoints}`, default `20/10/5`, with monotonic `ring_level` `1..6` progression governed by strictly ascending `settlement.coupleRingThresholds`, default `[100,300,700,1500,3000]`), Mode `14` StageClear score weights (`settlement.{stageClearKillScore,stageClearNpcScore,stageClearWaveScore}`, default `100/100/500`), live nickname `LEFT JOIN` resolution with historical `COALESCE` snapshot fallback across `gifts.sender_char_id`, `memos.from_char_id`, and `reports.target_char_id` (searchable by either live or snapshot nickname, with idempotent legacy `ALTER TABLE` upgrades), and live cross-service `S→C 199` Cash / `S→C 281` Lucci / `S→C 282` market balance sync across all balance-changing flows.

## Real Windows `CA.exe` Launch Prerequisites

Before launching the original TW v34 `CA.exe` against this server on Windows (keeping original repo files untouched — copy the client directory or run in an isolated folder):

1. **Extract `Fx.idd.zip`**: `Fx.idd` (`113,797,734` B) is archived inside `Fx.idd.zip` and must be unzipped beside `Fx.idx` / `CA.exe` so maps (`Map/*`), themes (`Theme/*`), and audio (`MP3/*`) load.
2. **Server endpoint (`multisvr.ssd`)**: Replace the client copy's `multisvr.ssd` with `server/data/multisvr.local.ssd` (for `127.0.0.1:3838`) or generate one via `bun run make-multisvr -- --host <ip> --port <port> --out <out.ssd>`.
3. **Anti-cheat / launcher binaries**: `CA.exe` probes `HackShield\EhSvc.dll` (`CFxApp::sub_62A364`), `GameGuard.des`, and `NMCOSrv.exe` / `nmco3.dll` during startup; this repository does not include a `HackShield/` folder, so launching unmodified `CA.exe` outside its original Beanfun/Nexon TW environment requires addressing those client-side startup checks separately.
4. **GM commands**: Privileged slash commands (`/lucci`, `/cash`, `/notice` via `C→S 364`) are locked to accounts with `is_gm = 1` by default — run `bun run admin -- set-gm <username> 1` (or set `BNB_OPEN_GM_COMMANDS=true` in local dev only).
5. **Docker `./data` permissions**: The container runs as non-root `bun` (UID 1000). When mounting `./data:/app/data`, ensure the host directory is writable by UID 1000 (`mkdir -p data && chown 1000:1000 data`).

### Live-Connect Smoke Checklist (Windows `CA.exe`)

1. **Pre-flight config check**: `bun run admin -- check-config config.example.json` (or your `BNB_CONFIG_FILE`) exits `0` with zero validation errors; confirm `BNB_PUBLIC_IP` equals the LAN/loopback IP visible from the Windows host.
2. **Ports open & live smoke probe**: Ensure TCP `3838` (Login), `3840` (Channel), `3841` (Shop), `3842` (Square) — or your customized `.env` ports — plus UDP `3839` (login probe, `loginPort + 1`) and `3850` (P2P relay) are open, then run `bun run smoke -- --host <server-ip>` (supports `--metrics-port`, `--metrics-token`, `--timeout-ms`) to verify the UDP probe, Mode-0 `ver=34` Connect handshakes across all 4 TCP services, `C→S 0` `.ssd` hot-sync (`[192,2,1,51]`), and optional `/health` + `/metrics`.
3. **Login → Channel → Lobby**: Register or sign in (`C→S 2`), pick a channel, confirm top-3 podium (`C→S 299` → `S→C 240`, `<=3` cards), self card refresh (`C→S 314` → `S→C 256`), and memo list.
4. **Room & Match settlement**: Create a room, verify 2-player start (`S→C 115` → `S→C 137`), bomb/UDP relay sync, settlement (`S→C 151` — Standard plus Survival `10`, Captain `12`, StageClear `14`, and draw fallback), and automatic return to waiting room (`S→C 185` → `C→S 146` → `S→C 156`).
5. **Shop, 1P/2P Gifts & Market**: Open Shop (`C→S 319` → `S→C 261`), verify catalog (`S→C 64`) & balance (`S→C 199`), open MyPage (`C→S 298/305` → `S→C 224` with sanitized `chargeUrl`), send `>=3` gifts to 1P and 1 online gift to 2P (`S→C 204` nested `localPlayerCnt` `1|2` → `C→S 275`), spin gachapon / basket (`C→S 315..318`), and list/buy on UserMarket (`C→S 328..333`).
6. **Square & Guild**: Enter Square (`C→S 388` → `S→C 373`), confirm movement/chat and return (`C→S 389`); verify guild create/join/mark (`C→S 377` → `S→C 353`).
7. **Toolchain note**: `server/package.json` uses `typescript 7.1.1-rc` (checked `npm view typescript dist-tags`: `latest` is `7.0.2`, `rc` is `7.1.1-rc`; no newer stable `7.1.x` exists yet).


