# BnB TW v34 Server (`TypeScript 7.1 + Bun 1.4.5 + SQLite`)

Clean-room server implementation matching the `CA.exe` (爆爆王 / Crazy Arcade TW v34) wire protocol
documented in `../PACKET_PROTOCOL.md` and `../docs/packets/`.

## 本文件導覽

| 章節 | 內容 |
|---|---|
| [Features](#features) | 協定實作、6 個網路服務、目錄與可靠性現況（逐功能對應） |
| [Quick Start](#quick-start) | 安裝、測試、型別檢查、啟動 |
| [Verification status (2026-12-14)](#verification-status-2026-12-14-155-161-da0-adjudication-rounds) | 現行現值（850 pass／2,339,686 expects；`#155`–`#168`；`#166` Prometheus HELP 補齊；`#167` 選地圖清單空白修復（S→C 206 可見性閘門）＋`Phase 238` 守衛；`#168` 四類盤點第十八輪（錨點修復＋HEALTHCHECK probe 常數守門＋`extraMaps[]` 欄位語意文件）；逐輪歷史見 `docs/AUDIT_LOG.md`） |
| [Verification status](#verification-status-2026-12-12-152) | `#152` 當時值（452 pass／2,325,956 expects；逐輪歷史見 `docs/AUDIT_LOG.md`） |
| [Verification status (2026-12-13)](#verification-status-2026-12-13-exhaustive-re-inventory-sweep) | 上輪現值（453 pass／2,330,515 expects；第五輪） |
| [Verification status (2026-12-13 sixth round)](#verification-status-2026-12-13-sixth-round-exhaustive-re-inventory-sweep) | 現值（464 pass／2,330,945 expects；第六輪；逐類機器掃描結果） |
| [Verification status (2026-12-13 seventh round)](#verification-status-2026-12-13-seventh-round-fresh-angle-re-sweep) | 現值（464 pass／2,330,945 expects；第七輪：全新攻擊面重掃零缺陷＋docs/dockerignore；bun audit 0） |
| [Verification status (2026-12-13 eighth round)](#verification-status-2026-12-13-eighth-round-fresh-angle-re-sweep) | 現值（464 pass／2,330,945 expects；第八輪：UDP 中繼／密鑰落盤／路由器機器審計／錨點 0 斷鏈；零 src 變更） |
| [Verification status (2026-12-13 ninth round)](#verification-status-2026-12-13-ninth-round-fresh-clone-reproducibility-and-doc-errata) | 現值（464 pass／2,330,945 expects；第九輪：fresh clone 全綠＋文件錯誤勘誤 34 vs 46 md；零 src 變更） |
| [Verification status (2026-12-13 tenth round)](#verification-status-2026-12-13-tenth-round-gm-offline-tooling-audit--reset-password-fix) | 現值（464 pass／2,330,945 expects；第十輪：adminCli reset-password 強制 minPasswordLength＋工具鏈/交易/IP 覆核） |
| [Verification status (2026-12-13 eleventh round)](#verification-status-2026-12-13-eleventh-round-channel-list-wire-fix) | 現值（468 pass／2,330,974 expects；第十一輪：S→C 10 容量/社群錯位修正——MustMatchCommunity 公告根因） |
| [Verification status (2026-12-13 twelfth round)](#verification-status-2026-12-13-twelfth-round-dockerfile-healthcheck-and-env-example-hardening) | 第十二輪（HEALTHCHECK／.env.example） |
| [Verification status (2026-12-13 thirteenth round built-in shop catalog rebuild)](#verification-status-2026-12-13-thirteenth-round-built-in-shop-catalog-rebuild) | 第十三輪（商城目錄重建擴充） |
| [Verification status (2026-12-13 fourteenth round loading-channel-info fix)](#verification-status-2026-12-13-fourteenth-round-loadingchannelinfo-fix) | 第十四輪（實機登入後 LoadingChannelInfo 根因修復） |
| [Verification status (2026-12-13 sixteenth round live smoke and DA:0 top-up test)](#verification-status-2026-12-13-sixteenth-round-live-smoke-and-da0-top-up-test) | 第十六輪（DA:0 補測＋活體冒煙 7/7／供應鏈複核） |
| [Verification status (2026-12-13 seventeenth round real-asset bitwise re-verification)](#verification-status-2026-12-13-seventeenth-round-real-asset-bitwise-re-verification) | 第十七輪（真實 `.ssd`／`Fx` 覆核——CRC 12,351／570 地圖／LoadingChannelInfo 實解） |
| [Verification status (2026-12-13 eighteenth round security and supply-chain audit)](#verification-status-2026-12-13-eighteenth-round-security-and-supply-chain-audit) | 第十八輪（安全/供應鏈/git 歷史竭盡稽核——0 缺陷／0 真憑證） |
| [Verification status (2026-12-13 nineteenth round four-category cross-reconciliation)](#verification-status-2026-12-13-nineteenth-round-four-category-cross-reconciliation) | 第十九輪（四類竭盡交叉對帳——S→C 204/127 勘誤＋ItemAttr 105/116 全解） |
| [Generating a Local `multisvr.ssd`](#generating-a-local-multisvrssd) | 多伺服器端點檔再生方式 |
| [Environment Variables](#environment-variables) | 全部 `BNB_*` 變數與預設值（Docker 覆蓋標注） |
| [Docker Deployment](#docker-deployment) | 非 root／read-only／cap_drop 部署 |
| [GM / Admin CLI](#gm--admin-cli-srctoolsadminclits) | 線上 GM 指令與離線 asset 工具（HELP 44＝dispatch 44，`#139` 閉合） |
| [Known integration boundaries](#known-integration-boundaries-latest-cross-check) | 已知整合邊界（金流、AI battle 獎勵、模擬客戶端限制） |
| [Real Windows `CA.exe` Launch Prerequisites](#real-windows-caexe-launch-prerequisites) | 實機執行前置條件與冒煙清單 |
| 文末 Phase 166–175 紀錄 | 歷史缺陷修復紀錄（最新驗證狀態見 [Verification status](#verification-status-2026-12-12-152)） |

相關文件：

- [`../README.md`](../README.md) — repo 總覽
- [`docs/AUDIT_LOG.md`](../docs/AUDIT_LOG.md) — 逐輪稽核紀錄彙編（本索引＋`docs/audit/` 分檔，§A／§B／§C／§D）
- [`../docs/SERVER_AUDIT.md`](../docs/SERVER_AUDIT.md) — 逐項追蹤主體（Phase 166–177）
- [`docs/EXHAUSTIVE_INVENTORY.md`](../docs/EXHAUSTIVE_INVENTORY.md) — 盤點總表
- [`../FINAL_AUDIT_REPORT.md`](../FINAL_AUDIT_REPORT.md) — 總報告（Phase 176／177 主體）
- [`../PACKET_PROTOCOL.md`](../PACKET_PROTOCOL.md) — 協定總表
- [`../docs/packets/00_INDEX.md`](../docs/packets/00_INDEX.md) — 協定分冊索引

## Features

- **Exact TW v34 Crypto & Framing (`src/crypto/`)**:
  - Plaintext-feedback XOR-CBC (`0x53351d9c` / `0x63caace3`)
  - Exact 4,096 B `S_ENC` / `S_DEC` S-box tables (`0x008CE480` / `0x008CF480`)
  - MSB-first CRC-32 (`0x04C11DB7`), CRC-8 (`0x07`), and Adler-32 (`init=0`)
  - Lead-byte framing (`SC=102`, `CS=192`, `initSeq=40`, `seqStep=3`, `keySalt=231`, `initKey ∈ 0..15`),
    Mode 0 `Connect` + Mode 2/3 payloads
- **Exact Serialization & `SmartStream` (`src/codec/`)**:
  - Big-Endian integer XOR masks (`0x5A`, `0xA569`, `0x96CA5395`, `0x0000000071B18589n`)
  - Greedy raw-byte transform (`sub_7203F0`), `encStr` (`0x11223344` / `0x44332211`), CP950/Big5 strings
    via `iconv-lite`
  - OLE Automation `DATE` (`float64_LE`) for `InventoryItem` & Windows `SYSTEMTIME` (16 B)
  - `SmartStream` (`0x18` header, zlib-9 auto-compression, `adler32(init=0)` hash) + `ssi1` `.ssd` reader/writer
- **All 6 Network Services (`src/server.ts`, `src/net/udp.ts`)**:
  - Login TCP (`:3838`) & Login UDP Probe (`:3839`, `03 00 05 a6` → `03 00 02 b3`)
  - Channel / Lobby / Prepare / Battle TCP (`:3840`) — incl. 1P/2P login (`S→C 4` 20-field layout),
    `S→C 208`→`206` map hash sync, rooms (`S→C 82/83/84/85/87/88/90/94/104/107..112/115/117/136`), AI
    slots, practice rooms, chatting & atomic exchange rooms (`S→C 129/130`),
    bombs/blocks/items/bubble/death (`S→C 140..145,147,149,172,174,180`), Timebomb (`S→C 186`),
    StageClear/Boss/Monster/RabbitCatch/Paint/AI battle relays (
    `S→C 148,152..154,157,158,160,167,169,171,173,181..184,270,272,278,279`), authoritative match
    settlement (`S→C 151`), end-round confirm (`S→C 185`), and return to room (`S→C 156`)
  - Shop / UserMarket TCP (`:3841`) — session auth (`S→C 64/65/66/201/196/198/199/16`, plus `281/282`
    for Market; `S→C 202` sent only on explicit `C→S 281`), real non-zero-hash `fxstock.ini` (`S→C 65`)
    + `packagemap.ini` (`S→C 66` / `C→S 258`) + `stringtable.ini` (`S→C 201` / `C→S 282`), atomic bundle
    expansion on purchase & gift claim (`S→C 200` `BuyResult`, real `C→S 275` popup accept/reject),
    extend (`C→S 285` uid/`item_id`), delete (`S→C 203`, TW 8B `C→S 274`), sell-back (`S→C 212`), rename
    ticket (`S→C 213`), target MyInfo/wardrobe (`C→S 292/296` → `S→C 222`, `C→S 293` → `S→C 221`),
    MyPage hash sync (`C→S 298/305` → `S→C 224`), surprise egg (`C→S 315..318` → `S→C 257/258/259`),
    equipment save (`S→C 197`, `0xFF` unequipped), 8 quick-voice macros (`S→C 198`), gifts (
    `S→C 238/204/214`, expiry support), coupons (`WELCOME2026`, `S→C 205` with TW `sub_588A62` codes),
    gachapon (`S→C 255` 4-slot + 21-field `ShopItem`), lobby top-3 podium (`C→S 299` → `S→C 240`, max 3
    slots) & self summary refresh (`C→S 314` → `S→C 256`), guild mark (`S→C 353`), auction
    browse/list/cancel/search/buy/claim with optional seller tax & live seller sold push (`S→C 281..291`
    , signed `i16` `sub_5DFE6D` errors)
  - Square (Secret Garden) TCP (`:3842`) — enter/snapshot/join/leave (`S→C 327/328/330/331`), batch
    movement (`S→C 332`), emoticons/state (`S→C 333/334`), bombs/items/interact (`S→C 339..341,347`),
    Domino minigame (`S→C 343..346`), PK invites & match start (`S→C 350..352`)
  - P2P UDP Relay (`:3850`) — 8-byte `[srcAuthKey_be][dstAuthKey_be]` relay (`4096 B` cap, frames
    bounded only by datagram size), endpoint IP-bound to active TCP sessions of the same room; `type=4`
    keep-alive is consumed; operational caps
    `rateLimits.{maxUdpRelayPeers (8192), udpRelayPeerTtlMs (60s), udpRelayPeerSweepIntervalMs (15s), maxUdpProbeIpTrackers (16384), udpProbeSweepIntervalMs (15s)}`
    externalized to JSON `rateLimits` (`udpProbeSweepIntervalMs = 0` disables the probe-window sweeper);
    relay peer table & probe tracker sizes exported as
    `bnb_udp_relay_peers` / `bnb_udp_probe_tracked_ips` live gauges (zeroed on socket close); malformed
    probe datagrams counted in `bnb_udp_probe_malformed_total` (relay parity); login probe replies only
    to exact `u16_BE(5)` payloads (`03 00 05 a6`); `login_udp.port_mismatch` startup advisory fires when
    `BNB_LOGIN_UDP_PORT != BNB_LOGIN_PORT + 1` (u16 wrap at 65535)
- **Social, Quests & Moderation (`src/handlers/social.ts`, `src/handlers/common.ts`)**:
  - Public/team/guild chat (`S→C 20/17`), whisper (`S→C 22/23`), speech bubbles (`S→C 25`), megaphone (
    `S→C 80`), `PUserInfoResult` (`S→C 73`), `/find` (`S→C 74`), direct invites (`S→C 76`), `/notice` (
    `S→C 21` type `0`)
  - Quests (`C→S 43/44` → `S→C 248`), player reports (`C→S 105`), password change (`C→S 36` → `S→C 37`)
  - Memos (`S→C 242..246`), Couple (`S→C 250..254`), Guild (`S→C 292..316` incl. 16-field `295`, direct
    12-field `306`, `298/299/301/302/303/304/309/310/311/312/314/315/316`)
- **Authentic TW v34 Catalog, Reliability & Protocol Coverage**:
  - **235 C→S TCP opcodes** routed (**100% of active TW v34 ops**; the only 7 literal `CSendPacket`
    opcodes omitted from `CA.exe` are non-TW/disabled: `264`, `312`, `365`, `378`, `385..387`) and **204
    distinct S→C opcodes** emitted & verified against `CA.exe`, backed by **18 SQLite tables** (
    `bun:sqlite` WAL + Argon2id passwords via `Bun.password`, with secondary indexes and automatic
    schema migrations)
  - Per-socket RX buffer cap (`256 KiB`), TX partial-write `drain` backpressure queue (`4 MiB` cap),
    CSPRNG session keys (`crypto.getRandomValues`), strict FIFO async packet dispatch chain (`256`
    -packet queue cap), per-service opcode isolation, 24h auth-token TTL + IP-bound UDP relay, and
    decoupled orphan-room reaper (default 15s; `BNB_ORPHAN_REAP_INTERVAL_MS`, `0` = disabled)
  - 12 maps across 11 authentic TW v34 map themes & CP950 descriptions extracted from `csysstr.ssd` (
    `Village`, `Patrit`, `Forest`, `Factory`, `Mine`, `Ice`, `Ocean`, `Desert`, `Camp`, `Cemetery`,
    `Cookie`) + 40 shop items across `CA.exe` item categories (
    `1, 9, 10, 11, 13, 15, 17, 20, 34, 36, 37, 39`, incl. starter bundle `8001` & attack bundle `8002` mapped in
    `packagemap.ini`, guild mark `3002`, guild limit `3004`, and egg hammer `4002`).
    The built-in shelf is a **reconstruction/demo catalog** — the official TW v34 price list never
    shipped with the client, so every entry is uniformly priced for local/test play (Lucci items at
    **100 Lucci** with **50 Lucci** sell-back, Cash items at **10 cash**, no sell-back) and uses
    real `Fx.idx` resource keys; treat names/prices as engineering placeholders, not official values)
  - Dynamic `C→S 0` `.ssd` diff-sync (`S→C 192` `fxdynimginfo.ssd`, `S→C 2` `csysstr.ssd`, `S→C 1`
    `multisvr.ssd`, `S→C 51` `filterstr.ssd`) when a client reports a mismatched non-zero hash
  - Local `data/multisvr.local.ssd` (`127.0.0.1:3838`, `25 B`, Adler-32 `0x0a8101b1`) for testing
    without modifying root `multisvr.ssd` — regenerate any time via
    `bun run make-multisvr -- --host 127.0.0.1 --port 3838 --out data/multisvr.local.ssd` (now tracked
    in-repo — 25 B; the Dockerfile additionally generates its own equivalent at build time)

## Quick Start

```bash
cd server
bun install
bun run typecheck   # TypeScript 7.1 strict check (tsc --noEmit, 0 errors)
bun test            # Full unit + end-to-end simulated-client suite
bun test --coverage # Same suite with coverage instrumentation
bun run start       # Launch all 6 services
```

### Verification status (2026-12-12, `#152`)

- **452 pass / 0 fail / 2,325,956 expects / 12 files** (`bun test`, freshly re-run;
  tests live in `tests/`, 12 files ≈ 52,323 lines; `#152` added Phase 227 login-UDP hardening guards in
  `tests/e2e_server.test.ts` (op5 exact-payload gate, probe sweep knob, port-adjacency advisory);
  `#151` was a zero src/test adjudication round; `#150` added Phase 228; `#149` added Phase 227
  (defensive_branches.test.ts — same number as this round's e2e Phase 227, different file); `#148` added Phase 226).
- **Coverage** (`bun test --coverage --coverage-reporter=lcov`, fresh `lcov` 2026-12-12):
  **94.43 % line (23,785/25,189) / 97.06 % function (1,355/1,396)**, files = 38.
  Uncovered lines (lcov `DA:0`) stay at **1,404 lines / 20 files** (all 67 new `#152` src lines are test-c
  overed).
- **Live smoke** (fresh temporary instance, ports `18850`-`18854` / `18870`-`18874`, 2026-12-12):
  PASS — UDP `030005a6` → `030002b3`; `login_udp.port_mismatch` advisory fires on divergent probe port
  and stays silent on the default `loginPort + 1` binding; clean SIGTERM; temporary DB deleted.
- src LOC **37,077** (39 files; `#152` changed src — login probe exact-payload gate +
  `rateLimits.udpProbeSweepIntervalMs` externalized + `collectLoginUdpPortWarnings` startup advisory);
  test LOC **52,323**.
- The remaining uncovered lines are the `adminCli.ts` console surface (377),
  pack/subformat binary parsers and handler defensive arms that need real client
  assets or live sockets; see the "逐輪稽核" tables in
  [`docs/AUDIT_LOG.md`](../docs/AUDIT_LOG.md) for per-round evidence,
  smoke results and CI runs (full history: `#129` 312/79,094 → `#130` 313/79,097 →
  `#131` 314/79,105 → `#132` 315/79,125 → `#133` 316/79,164 → `#134` 317/79,172 →
  `#136`–`#146` 318–331 pass … → `#147` 438 pass → `#148` 442 pass → `#149` 445 pass → `#150` 448 pass →
  `#152` 452 pass).

### Verification status (2026-12-12, server 可讀性整理 `5d5abe7`＋`c945cbb`)

> `#152` 戳記（上節）保留不動；本節為零行為變更整理後的實測現值——只更新數值，不改寫歷史戳記。

- **Server 可讀性整理**（詳見各 commit）：
  - `5d5abe7`：新增 `src/util/error.ts`（`errorMessage`，收斂全庫 59 處行內
    `err instanceof Error ? err.message : String(err)`，12 檔）；`stripControlChars`
    統一（50 處行內 `replace(/[\x00-\x1f\x7f]/g, "")` → helper；同 regex、同順序、逐位元組等價；
    `adminCli.ts` 語義不同的 `replace(…, " ")` 版本保留不動）；補齊 `util/file.ts`／`codec/channelIdentity.ts`
    模組標頭；`util/text.ts` 模組文件同步。注意：`SERVER_AUDIT_REVALIDATION.md` 原裁決「inline strip
    統一維持現狀」已由本輪整理依其自述的 codemod＋全套測試＋coverage 對帳程序執行，裁決原文未改動。
  - `c945cbb`：`startBnbServer` 的 TCP `open()` 三段重複連線拒絕樣板收斂為
    `connectionRejected()` 述詞＋`rejectConnection()`；「close race 可忽略」樣板收斂為
    `ignoreCloseRace()`（7 處）；metric／log／關閉順序完全不變。
- **452 pass / 0 fail / 2,325,956 expects / 12 files**（零行為變更：兩輪皆重跑全綠）。
- **Coverage**（`bun test --coverage --coverage-reporter=lcov` 於 `c945cbb` 重生）：
  **94.54 % line (23,797/25,172) / 96.54 % function (1,366/1,415)**, files = 39（新增 `util/error.ts`）。
  Uncovered lines (lcov `DA:0`)：**1,375 lines / 20 files**。
- **src LOC 37,075**（`#152` 為 37,077 → 兩輪整理 −2 行淨變化；零測試檔變更，test LOC 52,323 不變）。
- `tsc --noEmit` 0 錯誤；兩個 server commit 的 CI 皆 success（`49041295970`、`49041498318`）。

### Import-cycle cleanup and leaf-module extraction (2026-12-12, zero behavior change)

> 上節 `#152`／`5d5abe7`／`c945cbb` 戳記與數值保留不動；本節只追加本輪實測現值。

- **Handlers import 值循環清零**：`value-import cycles: 0`（含 re-export 邊複掃仍為 0；`all-import cycles` 7 條皆 type-only，如 `packArchive ↔ packSubformats`、`config/structs/database` 群，屬可接受的單向資料流）。先前 17 條 value 循環經逐邊拆解後全數消除。
- **新增葉模組**：
  - `src/protocol.ts` — `PROTOCOL_VERSION = 34` 葉模組（無專案依賴）；`config.ts` 改為 re-export（相容層），`codec/structs.ts`／`index.ts`／`server.ts`／`tools/smokeProbe.ts` 改直接指向 `protocol.ts`。
  - `src/codec/clientLimits.ts` — 擴充收納 TW v34 角色／道具 id 定義域（`TW_V34_BOMBER_ATTR_COUNT`、`isLoadedTwV34BomberCharId`、`isValidTwV34SelectedCharId`、`sanitizeTwV34CharId`、`TW_V34_ITEM_ATTR_COUNT`、`TW_V34_ITEM_BOX_COUNT`、`isTwV34CoinRewardItem`）；無專案 import 的純葉模組。
  - `src/handlers/inventorySync.ts` — 自 `login.ts` 抽出 `sendFullInventory`／`syncSiblingInventory`／`sendFullMacros`／`syncSiblingMacros`／`sendLobbySelfInfo`（S→C 196/198/256 全狀態推送）。
  - `src/handlers/balancePush.ts` — 自 `common.ts` 抽出 `pushShopLucci`／`pushShopCash`（S→C 281/199 餘額推送）。
  - `src/handlers/roomBroadcast.ts` — 自 `room.ts` 抽出 `buildSlotStatePacket`／`broadcastRoomUpdate`／`syncBattleRoomMaxPlayers`（S→C 85/105）。
- **相容 re-export（原 import 路徑不變）**：`game.ts` 仍 re-export `isTwV34CoinRewardItem`、`room.ts` 仍 re-export `syncBattleRoomMaxPlayers`；`config.ts` re-export `PROTOCOL_VERSION`／`ipv4ToNetBytes`；`crypto/packArchive.ts` 保留 `export *`，`runDeepAssetAudit` 改為 deep audit 實際請求時惰性 `await import("./packSubformats.ts")`。
- **零行為變更**：純搬移（抽取前逐位元組等價）＋import 改指葉模組；`handleChannelInitReady` 切出後依 router 依賴還原回 `login.ts`；文件註解逐字保留（`TW_V34_BATTLE_BOMBER_SLOTS` 註解一度誤植已改回原文）。
- **測試零變更**：`tests/e2e_server.test.ts` 未改動（斷言未削弱）；`TW_V34_BATTLE_BOMBER_SLOTS` 仍定義於 `game.ts`（8）。
- **452 pass / 0 fail / 2,325,956 expects / 12 files**（零行為變更：兩次全量重跑一致）。
- **Coverage**（`bun test --coverage --coverage-reporter=lcov` 於本輪重生）：
  **94.54 % line (23,815/25,190) / 96.54 % function (1,366/1,415)**, coverage files = 43。
  Uncovered lines (lcov `DA:0`)：**1,375 lines**。
- **src LOC 37,143**（前節 37,075 → +68）；**src 檔數 44**；**test LOC 52,330**（本節以 `find … | xargs wc -l` 實測，前節所載 52,323 為不同計數方式，歷史數值保留不動）。
- `tsc --noEmit` 0 錯誤。
- `20dee91` 的 CI 為 success（`49044820983`；`build-and-test` 全過。本行僅回填 CI 結果，不改寫前述驗證戳）。

### Verification status (2026-12-13, exhaustive re-inventory sweep)

- **453 pass / 0 fail / 2,330,515 expects / 12 files** (`bun test`, fresh re-run this round;
  `tsc --noEmit` 0 errors). This round (5th re-inventory) added **Phase 42** — exchange trade tax
  end-to-end (`economy.exchangeTaxBps`, default `0` = byte-identical behavior; when `> 0`, Lucci
  credited in a C→S 100 trade is taxed & burned inside the settlement transaction and each taxed
  player receives `S→C 129` case 14 `ExLucciTax` (`str partnerName, u32 grossLucci, u32 taxLucci`;
  reverse-checked against `CA.exe.c sub_5C6916` case 14: `sub_723680` str + two `sub_722990` u32s,
  client renders name/amount/tax/amount−tax). The 4 comment annotations listed for the previous
  sweep (`shop.ts` coupon `S→C 205` incl. `99 = ErrorCoupon`; `lobby.ts` `sub_4D185E case 5`;
  `room.ts` `sub_5C6916 case 6`; `social.ts` memo-list `code == 15`) remain valid as annotations.
- **lcov regenerated** (`--coverage-reporter=lcov`): **94.54% line (23,857/25,234) / 96.54% function
  (1,367/1,416) / files = 43**; `DA:0` 1,377 lines / 21 files.
- Mechanical sweep results (all zero findings): `TODO/FIXME/HACK/placeholder/stub`, `as any` /
  `@ts-ignore` / `eslint-disable`, `Math.random`, hardcoded external hosts/keys/passwords, dead
  exports (cross-referenced src↔src＋tests), uncommented non-zero numeric `.u8/.u16/.u32` sentinels.
  58 `catch {}` sites all handle failure explicitly (flag/fallback/metrics/close/comment) — none silent.
- Config dimension: all 51 `ServerConfig` keys are read; every `config.example.json` key is inside
  `ALLOWED_*` whitelists (`bun run admin -- check-config config.example.json` → `Config OK`,
  `fxAssets` 12/12; `economy` now 41 keys incl. `exchangeTaxBps`; `protocol_inventory` mechanically
  verifies example↔whitelist parity); `.env.example` ↔ `BNB_*` references in 1:1 parity.
- Metrics dimension: all 33 counters are referenced; `# TYPE` lines = 44 (11 gauges + 33 counters); since `#166` every metric also ships a `# HELP` line (44 `# HELP`).
- Notes: `bun.lock` verified with `bun install --frozen-lockfile` (29 packages); Markdown docs 34/34
  referenced with all relative links resolving; no `LICENSE` file ships in the repo (owner's call).

### Verification status (2026-12-13, sixth-round exhaustive re-inventory sweep)

- **464 pass / 0 fail / 2,330,945 expects / 13 files** (`bun test`, fresh re-run this round;
  `tsc --noEmit` 0 errors; zero test-code changes vs the previous round's `9464650`).
  This round was a full re-verification of the four categories (unknown / concerning /
  hardcoded / missing-unimplemented) plus a docs repair: `docs/packets/02_SHARED_STRUCTS.md`
  had its new select-server field-order block inserted in the middle of the SmartStream table
  (breaking the table); the block was moved to a dedicated trailing section and the table
  restored to a single contiguous table. No source behavior changed.
- **lcov regenerated** (`--coverage-reporter=lcov`): **94.56% line (23,946/25,323) / 96.55% function
  (1,372/1,421) / files = 44**; `DA:0` 1,377 lines / 21 files.
- src LOC **37,413** (**45** .ts files) / test LOC **53,015** (e2e LOC **47,442**); prom metrics
  still **44** `# TYPE` lines and (since `#166`) **44** `# HELP` lines (11 gauges + all 33 counters referenced).
- S→C opcodes sent: **204** (unique `withOpcode(N)` literals **193**, excluding `tools/smokeProbe.ts`'s
  C→S probe `0` — `61504f1` added `289`, `f71b401` added `335/336/338` — plus the 11 variable call-site
  opcodes); 204/204 are enumerated in `docs/packets/` (0 missing).
- Mechanical sweep results (all re-verified, zero findings): `TODO/FIXME/HACK/placeholder/stub`,
  `as any` / `@ts-ignore` / `eslint-disable`, `Math.random`, hardcoded external hosts/keys/passwords,
  dead exports (cross-referenced src↔src＋tests), uncommented non-zero numeric `.u8/.u16/.u32` sentinels,
  empty `catch {}` (21 sites, all comment-annotated close-race / best-effort-rollback / optional-asset
  paths — none silent). Config whitelists ↔ interfaces ↔ `config.example.json` key sets all match
  exactly; `bun run admin -- check-config config.example.json` → `Config OK` (`fxAssets` 12/12);
  `bun.lock` verified with `bun install --frozen-lockfile` (29 packages); Markdown docs 34 檔 md (tracked; the earlier "46" wrongly counted 12 dependency READMEs under `server/node_modules/` — **ninth-round correction**); relative links **334 resolving (0 broken)**, repo-wide table pipe audit 0 deviations.

### Verification status (2026-12-13 seventh round fresh-angle re-sweep)

- **Fresh verification pass (not a restatement of the sixth round)**: `tsc --noEmit` **0 errors**;
  `bun test` **464 pass / 0 fail / 2,330,945 expects / 13 files** (unchanged values, re-run fresh);
  `bun test tests/protocol_inventory.test.ts` **22 pass / 910 expects**; `bun audit`
  **No vulnerabilities found (28 packages, this round, not a carried-over claim)**.
- **Fresh-angle sweep results** (this round deliberately checked angles not re-audited before,
  zero source defects found): SQL injection surface (all interpolated template-SQL sites are
  switch-whitelisted `marketOrderClause` literals or identifier-guarded like `${table}` in
  `adminCli stats` / `hasColumn`; LIKE wildcards via `escapeLike`; `json_each(?)` parameterized) —
  **0 injectable sites**; Lucci/Cash mutation call-sites — all multi-write paths inside
  `db.transaction` (shop purchase / gift / renewal / trade settlement / wedding-ring / guild /
  quest reward / megaphone), remaining GM/admin paths are single-row GM grants — **0 unsafe
  non-transactional money writes**; smart-stream/pack decompression — `maxOutputLength` bound,
  ZIP central-directory 16 MiB cap, member 256 MiB cap — **bounded**; catastrophic-backtracking
  regex scan (nested quantifiers) — **0**; `/metrics` Bearer — SHA-256 digest + `timingSafeEqual`
  (non-loopback without `BNB_METRICS_TOKEN` surfaces as a startup *warning* via
  `collectInsecureConfigWarnings`, deliberately advisory, not a hard reject); empty `catch {}`
  systematic scan across `src/` — **21 sites, 0 commentless, 0 silent** (the six sites called out
  in prior-round review notes — `db/database.ts:321,515`, `handlers/game.ts:553,916,1266,1385` —
  each carry an explanatory comment); wire constants cross-checked against `CA.exe.c`
  (`0xA569`/`0x5A`/`0x96CA5395`/`0x71B18589` masks at `CA.exe.c:670173..670298`,
  `MAX_RX_PACKET_LEN=0x1FFFE` at `446385`/`764148`).
- **Changes**: docs-only — `docs/inventory/MAINTENANCE_LOG.md` round-7 entry (+two table-value
  corrections in that entry), `server/.dockerignore` additionally excludes `.git`,
  dated `#152` stamps in `docs/SERVER_AUDIT.md` and `docs/inventory/I_ENV_LIMITS.md` re-labeled
  from 「現行值」to 「當時值」 (numbers unchanged, history preserved). No `src/` or `tests/` changes.
- **CI**: commits `9d02c03` and `c9c8f69` both `success` (runs `49067405594`, `49067577898`).
  The sixth-round runs (`49065836504` on `e740506`, `49067405594` covers seventh) — all green.
- **Not verified (unchanged)**: no Windows `CA.exe` run/machine, Docker image never built (no
  docker in this environment), no official signature verification, no LICENSE file.

### Verification status (2026-12-13 eighth round fresh-angle re-sweep)

- **Fresh re-verification**: `tsc --noEmit` **0 errors**; `bun test` **464 pass / 0 fail /
  2,330,945 expects / 13 files**; `tests/protocol_inventory.test.ts` **22 pass / 910 expects**.
- **Eighth-round fresh angles (zero source defects, no code changes)**: full `net/udp.ts` audit
  (auth-token + source-IP dual verification, bounded peer table with TTL sweep, same-room forwarding,
  per-IP PPS window, CRC bounds checks, per-frame exception isolation); secrets-at-rest scan of every
  logger/console call — **0** password/token/authKey paths; bounded-output audit (dispatch FIFO queue
  `MAX_DISPATCH_QUEUE_DEPTH=256`, sliding-window chat/social rate limits, `PacketReader` bounds check →
  `malformedPackets`); `adjustLucci` clamped to ±`MAX_U32` with SQL `MIN/MAX(0)` double-guard, every
  bound `LIMIT ?` parameter goes through `clampInt`; **router machine audit** — 235 `case` labels in
  200 fall-through groups, all handled or documented A-class NO-OPs (incl. group fall-throughs),
  **0 undocumented silent opcodes** (`324` is the documented reset-to-lobby NO-OP); lockfile integrity
  (all hashes present, npmjs registry only, **0 install lifecycle scripts**); `bun audit`
  **0 vulnerabilities (28 packages)**; test-suite self-check — **0** `.skip`/`.todo`/`xit`, **0**
  tautological asserts, **0** weakened assertions; markdown links mechanically
  resolved → **0 broken** (canonical ninth-round counts: 126 file links + 224 anchor links = 350, all 0 broken), table pipe audit **0 deviations**;
  repo-wide secret-pattern scan (`BEGIN PRIVATE KEY` / `AKIA` / `ghp_` / `xox*` / `sk_live_`) → **0**.
- **Changes**: `docs/inventory/MAINTENANCE_LOG.md` round-8 entry only. No `src/`, no `tests/`.
- **Not verified (unchanged)**: no Windows `CA.exe` run, Docker image never built, no official
  signature verification, no LICENSE file.

### Verification status (2026-12-13 ninth round fresh clone reproducibility and doc errata)

- **Fresh-clone reproducibility (the strongest completeness check)**: `git clone --depth 1` of HEAD
  → `bun install --frozen-lockfile` (bun reports "Checked 8 installs across 29 packages"; the lockfile
  holds 28 package entries, all with integrity hashes, all `registry.npmjs.org`) → `tsc --noEmit`
  **0 errors** → `bun test` **464 pass / 0 fail / 2,330,945 expects / 13 files** — a full clean-room
  reproduction, then the clone was deleted.
- **Stability**: two consecutive full re-runs locally plus the fresh clone all match exactly
  (464 / 2,330,945 / 13); e2e ports are ephemeral — no fixed-port dependency, no flake observed.
- **Errata (honest correction)**: the claim "46 markdown files" mistakenly counted 12 dependency
  READMEs under `server/node_modules/`; tracked docs (git ls-files) are **34 .md files with 126 file links + 224 anchor links = 350 links, all 0 broken**. Corrections applied in `README.md` (sixth-round section), this file (sixth-round section),
  and `MAINTENANCE_LOG` (sixth-round entry, flagged with inline notes). Eighth-round doc-link counts superseded by the canonical ninth-round measurement (350 total, 0 broken).
- **Fresh checks**: router `case` labels — **0 duplicates**, `noFallthroughCasesInSwitch` compile-time
  enforced; `clampInt`/`parseIntEnv`/`parseFloatEnv` reject NaN/Infinity; login/register path
  re-verified (per-IP failure window, dummy-hash anti-enumeration, 2P verify-all-then-kick ordering,
  atomic rename-card consume + rollback); all `setInterval`s `unref()`'d;
  `bun run admin -- check-config config.example.json` → `Config OK` (`fxAssets` 12/12).
- **Changes**: docs errata + status sections only. No `src/`, no `tests/`.
- **Not verified (unchanged)**: no Windows `CA.exe` run, Docker image never built, no official
  signature verification, no LICENSE file.

### Verification status (2026-12-13 tenth round GM offline tooling audit + reset-password fix)

- **Real fix**: `adminCli reset-password` enforced only the upper bound (`MAX_PASSWORD_LEN`) — a GM
  could reset any account to a 1-char password, below the server's enforced `minPasswordLength`
  (Docker default 8). It now loads the same config the running server uses
  (`BNB_MIN_PASSWORD_LEN` env > `BNB_CONFIG_FILE` > built-in default) and rejects shorter passwords,
  and the inline HELP text documents it.
- **Verified clean**: trade settlement (C→S 100) re-verifies every offered item (item_id / stack qty /
  not equipped / not expired / ownership) plus both Lucci balances and the `MAX_U32` cap inside one
  synchronous SQLite transaction; delete-all-then-grant ordering avoids stack-merge loss; exceeding
  `maxInventoryItems` throws and rolls the whole settlement back; chat/whisper/megaphone paths all go
  through `stripControlChars` + length slice + per-account sliding-window rate limit; `normIp` expands
  both IPv4-mapped forms (`::ffff:a.b.c.d` and `::ffff:hhhh:hhhh`), strips brackets, unifies case
  (TCP↔UDP binding checks cannot diverge on format); `maxConnections` / `maxConnectionsPerIp` reject
  in `open`; Prometheus output uses only the fixed 4-value `service` label (no PII, no cardinality
  explosion); both log formats are safe against single-line log injection.
- **adminCli audit**: `give-lucci` deliberately uncapped offline (in-game `/lucci` is capped by
  `gmMaxGrantAmount` — the two boundaries are intentionally different); `ban` hours clamped;
  `send-memo` 100-memo cap with explicit `--force`; `give-item`/`create-coupon` clamped; all commands
  parameterized SQL; `delete-account` refuses guild masters; `backup` uses atomic `VACUUM INTO`.
- **Docs integrity (post-round-10, canonical)**: 34 tracked .md files; **127 file links + 225 anchor
  links = 352 relative-target links, 0 broken** (machine-checked against GitHub slug rules).
- **Fresh verification**: `tsc --noEmit` **0 errors**; `bun test` **464 pass / 0 fail / 2,330,945
  expects / 13 files** (full re-run, ~88 s, no regressions); `bun audit` **0 vulnerabilities
  (28 packages)**.
- **Changes**: `server/src/tools/adminCli.ts` (defense-in-depth check + HELP/comment) + docs.
  Protocol behavior unchanged (offline tool, not the wire protocol).
- **Not verified (unchanged)**: no Windows `CA.exe` run, Docker image never built, no official
  signature verification, no LICENSE file.

### Verification status (2026-12-13 eleventh round channel-list wire fix)

- **Trigger**: user screenshot of the TW v34 select-server dialog — 自由 tab (yellow `ChannelExplain1`
  banner = "無差別頻道，任何人都可以自由的進入。") listing 自由頻道 1/2 and 激戰頻道 1, and the
  announcement dialog 「只有屬於同一個頻道才能進入喔！」 (`MustMatchCommunity`, close button) when
  entering a channel.
- **Root cause (verified against CA.exe decompile)**: `sub_65CCC7` parses the S→C 10 stream and
  `sub_65D2A1` performs `sub_65D144` per entry: wire position 2 `u16` → `CChannelInfo+36884`
  (`sub_4C1229`, capacity; occupancy bars, `occ >= capacity` cell-disable rule, and the `TooManyUser`
  gate in `sub_4C1457`), wire position 5 `u16` → `CChannelInfo+73748` (protected value, `sub_4C1255`,
  the **community restriction** the entry gate requires to be 0 or equal the player's single
  community byte (`sub_662573`), else `MustMatchCommunity`). The encoder sent the internal channel
  `id` (1..4) at position 2 and `maxUsers` (500/300) at position 5 — both gates fired wrongly.
- **Fix**: position 2 now carries **capacity** (`maxUsers`; Square carries the Square capacity),
  position 5 carries **`ChannelDef.community ?? 0`** (new optional key, integer 0..65535, validated
  in the encoder and in `BNB_CONFIG_FILE` `channels[]` parsing — `ALLOWED_CHANNEL_KEYS` updated).
  Zero server-side behavior change otherwise; C→S 5 / S→C 7 (group + ordinal) untouched; S→C 12
  occupancy clamp (127) unchanged.
- **Tests**: `tests/channel_select_tabs.test.ts` (+4 cases: default stream has community = 0 and
  capacity 500/500/300/300 with Square 209 at position 2; explicit `community` round-trip; encoder
  rejects out-of-range community; external config parses `community` and rejects 65536); two e2e
  assertions that decoded the stream positionally (Phase 163 Square capacity, Phase 165 Square
  redirect) updated to the corrected semantics. Test totals **464 → 468 pass / 2,330,974 expects**.
- **Fresh verification**: `tsc --noEmit` **0 errors**; `bun test` **468 pass / 0 fail / 2,330,974
  expects / 13 files** (full re-run, ~88 s); a fresh decode of the default channel table shows
  `community = 0` for every entry (fields: capacity 500/500/300/300/209, remaining = 0);
  `bun audit` **0 vulnerabilities (28 packages)**.
- **Docs**: `docs/packets/02_SHARED_STRUCTS.md` (SmartStream 補註 field list + S→C 12 note),
  `docs/packets/05_SC_CONNECT_AND_COMMON.md` (channel SmartStream notes; entry-gate chain in
  `sub_4C1457` including MustMatchCommunity/TooManyUser; eleventh-round fix callout).
- **Docs integrity (post-round-11, canonical)**: 34 tracked .md files; **131 file links + 226
  anchor links = 357 relative-target links, 0 broken** (machine re-checked after the doc edits;
  the earlier 352 count was measured before this round).
- **Not verified (unchanged)**: no Windows `CA.exe` run, Docker image never built, no official
  signature verification, no LICENSE file. The fix is based on static decompile reading; no live
  client click-through was performed. Setting `community != 0` creates a client-side gate with no
  server-side grant path (documented); default config keeps every channel free-to-enter.

### Verification status (2026-12-13 twelfth round Dockerfile healthcheck and env example hardening)

- **Trigger**: twelfth re-application of the four-class inventory (unknown / suspicious / hardcoded /
  missing) — this round focused on transport/ops surfaces not deep-read yet: the Dockerfile
  `HEALTHCHECK` probe internals, `.env.example` drift against Dockerfile production defaults, shell-out
  and write-path surfaces, and a postfix non-null assertion sweep.
- **HEALTHCHECK fix (small, real)**: the embedded `bun -e` probe's `/health` `fetch` had no error
  handling — when the metrics server is unreachable, `fetch` throws and the script dies with an
  uncaught `TypeError` (Bun still exits nonzero, so Docker would mark the container unhealthy, but
  with a stack trace and dependence on undocumented crash exit codes). Fixed to
  `.catch(() => null)` with `!r || !r.ok` → clean `process.exit(1)`.
- **Live re-verification (this round, real instance on high ports, metrics enabled)**: healthy
  instance → **exit 0**; TCP closed → **exit 1**; UDP probe closed → **exit 1** (probe response
  hex `030002b3` path exercised); metrics port closed → clean **exit 1** (no stack trace; previously
  uncaught `TypeError` with exit 1). The earlier (2026-12-10) HEALTHCHECK script verification is
  preserved in `docs/inventory/G_PHASE178_CHANGES.md` (change 62). Docker daemon is still
  unavailable — `docker build` / compose startup are **not claimed**.
- **.env.example**: added a "DEVELOPMENT defaults" warning header spelling out the contrast with the
  production-grade defaults baked into `server/Dockerfile` (`BNB_MIN_PASSWORD_LEN=8`,
  `BNB_ARGON2_MEMORY_KB=19456`, `BNB_ARGON2_TIME_COST=2`, `BNB_AUTO_REGISTER=false`,
  `BNB_ALLOW_BEANFUN_AUTO_LOGIN=false`, `BNB_SEED_WELCOME_COUPON=false`); inline WARNINGs on
  `BNB_AUTO_REGISTER=true` and `BNB_MIN_PASSWORD_LEN=1`; the duplicated `BNB_CHARGE_URL` comment
  lines merged into one canonical line. **Zero behavior/config-key changes.**
- **Full re-sweep (zero new defects; zero src/test behavior changes)**: no
  `child_process`/`eval`/`new Function` call sites anywhere in `server/src`; `writeFileSync` is
  confined to explicit output paths in `tools/adminCli.ts` and `tools/makeMultisvr.ts` (offline
  tools, not wire-reachable); `compileChatFilter` is bounded (≤512 retained terms, ≤32 KiB
  aggregate chars, `escapeRegExp`'d alternation) and every filter input is pre-sliced by length;
  exactly two string-interpolated SQL sites exist, both guarded (`PRAGMA busy_timeout` via
  `clampInt(100..60000)`; admin CLI `stats` table name via `/^[A-Za-z_][A-Za-z0-9_]*$/`); postfix
  `.get(...)!` non-null assertions: **0** hits (~200 `x[i]!` sites are idiomatic under
  `noUncheckedIndexedAccess`, byte-array indexing with known bounds or regex capture groups);
  23 timers all carry try/catch (unref where applicable).
- **Fresh verification**: `tsc --noEmit` **0 errors**; `bun test` **468 pass / 0 fail / 2,330,974
  expects / 13 files**; `bun audit` **0 vulnerabilities (28 packages)**; changed files this round:
  `server/Dockerfile`, `server/.env.example`, `README.md`, `server/README.md`,
  `docs/inventory/MAINTENANCE_LOG.md`, `docs/inventory/I_ENV_LIMITS.md`.
- **Not verified (unchanged)**: no Windows `CA.exe` run; Docker daemon unavailable (probe script
  itself live-verified twice — 2026-12-10 and this round); no official signature verification; no
  LICENSE file; official operations data remains reconstruction/demo.

### Verification status (2026-12-13 thirteenth round built-in shop catalog rebuild)

- **Scope (user-selected)**: expand the built-in `DEFAULT_SHOP_ITEMS` shelf — rebuild a complete
  shop, 20–40 items, CP950-safe names, uniformly low prices (reconstruction/demo, prices carry no
  official source). Lucci items: **100 Lucci** with **50 Lucci** sell-back; Cash items: **10 cash**,
  no sell-back; the two bundles (`8001`/`8002`) are 100 Lucci, `marketable: false`, no sell-back;
  test-friendly.
- **Official basis (real decryption, re-verified this round)**: `Attr/ItemAttr` inside
  `Fx.idx` + `Fx.idd.zip` (no `Fx.idd`; `readPackEntriesRaw` + `decryptPackEntry`, `PACK_KEY_FX`),
  8,569 bytes, CRC `0x26e0660c` OK (matches `inspect-assets`). Measured layout (earlier inference
  was wrong, corrected): 3×int32 header (`countA=60, 0, n=12`), 12 Ship records (id 1–12, ends at
  byte 631), then 116 drop-item records to exact EOF (`s1` resource key, `s2` display key,
  3×u32 flags, 5×u32 tail). It supplies official English resource keys and attribute flags as
  naming/category guidance — **it contains no authoritative price data**; `f0/f1/tail` semantics
  (suspected price/limit/sort) are unconfirmed and not claimed.
- **Catalog rebuild (`src/data/catalogs.ts`)**: `DEFAULT_SHOP_ITEMS` **19 → 40** (21 new: `1006`
  Item/Trap, `1007` Item/Oxygen, `1011` Item/ItemEnergy, `1015` Item/Drill, `1016` Item/Nitro,
  `1017` Item/SpringG, `1020` Item/ChristmasTree, `2004` Item/Hollow, `2005` Item/Skeleton0,
  `5003` Item/RedDevil, `5004` Item/GreenDevil, `5005` Item/SuperMan, `6002` Item/Airship,
  `6003` Item/Owl, `6004` Item/Turtle1, `6007` Item/RailCar, `6008` Item/Chicken, `6009` Item/Kart,
  `6010` Item/Tank, `7002` Item/ItemPandaEvent, `8002` attack bundle); `DEFAULT_SHOP_PACKAGES`
  gains `8002 → 1001/1003/1006` (5 entries across 2 built-in bundles). Every `resourceName` is an
  exact match against `Fx.idx` (**40/40**, `inspect-assets` / `check-config` live output).
  Categories stay inside the `sub_60B8BE`/`sub_60B9BE` valid set (in-game shelf visibility). Fx.idx
  icon audit found no new product sprites under `Icon/` (13 entries only); product icons use
  `Item/*` keys.
- **Test sync**: `crypto_codec` Phase 38 (`checked`/`exactMatches` 19→40); e2e Phase 21 (bundle buy
  deduction 1200→100), Phase 26 (`DEFAULT_SHOP_ITEMS.length` 19→40), Phase 34 (`pkgCnt` 4→7;
  `check-config` summary `shopItems 42 (+2 override/extra)`, `packages 3 bundles / 7 entries`),
  Phase 38 (`ShopCheck` 40 exact), Phase 77 (cross-service SC 199/281 balances recomputed to
  1090/1080/1070/1020/19,900/19,800/19,700/19,750), Phase 214 (guild-mark buy 150→10 cash).
  No assertion was weakened — all are catalog/price-consistent recalculations.
- **Fresh verification**: `tsc --noEmit` **0 errors**; `bun test` **468 pass / 0 fail / 2,331,598
  expects / 13 files** (~81 s); `inspect-assets` live output `ShopCheck : 40 shop resourceNames
  checked (exact=40, prefixed=0, missing=0)` and `AttrTables: bombers=16, ships=12, dropItems=116`;
  `check-config config.example.json` → `Config OK` (`shopItems: 42 (+2 override/extra)`).
- **Still true (unchanged)**: no Windows `CA.exe` run; Docker daemon unavailable (not claimed);
  official shop catalog/prices **never shipped with the client** — names/prices above are
  reconstruction/demo values; no LICENSE file.

### Verification status (2026-12-13 nineteenth round four-category cross-reconciliation)

- **Trigger**: user instruction to re-cross-check *all* unknown/doubtful/hardcoded/missing parts, resolve them
  completely, then confirm and organize. This round re-derived every documented count **programmatically**.
- **C→S (re-verified)**: `router.ts` `case N:` scan → exactly **235**, matching documented口徑 (incl. reserved `CS 119`).
- **S→C errata (real doc drift, no behavior change)**: several docs still said **199** emitted / **132** documented-not-sent.
  Recomputed: `withOpcode(N)` unique literals = **194** (incl. smokeProbe's C→S `0`; S→C = 193) + 11 variable dispatch
  sites (`login.ts` syncTable `192/2/1/51`, `social.ts` `301/302`, `square.ts` sendDominoError `344/345`,
  `session.ts` sendEmpty `48/70/316`) = **204** emitted; `emitted ∩ unused-54 = {35,36,37,197}` (matches docs exactly);
  documented = `1..381` − 50 zero client-dispatch slots = **331**; documented-not-sent = **127** (exact list frozen in
  `docs/inventory/B_SC_NOT_SENT.md`). Synced: `packets/00_INDEX`, `packets/09_SERVER_ARCHITECTURE_NOTES`,
  `SERVER_AUDIT` current block, `EXHAUSTIVE_INVENTORY` index, `SUMMARY.md`, this file's `**204 distinct S→C opcodes**`;
  e2e doc-parity assertions updated (`189`→`194`, `199`→`204`) — no assertions removed. Historical stamps unchanged.
- **Phase 230 (new guard, `protocol_inventory.test.ts`)**: machine-recomputes and freezes emitted=**204**,
  documented=**331**, notSent=**127** (full list), `emitted ∩ unused-54 = {35,36,37,197}`, plus 8 negative controls —
  any future opcode/doc drift fails loudly. `protocol_inventory`: **23 pass / 1,153 expects**.
- **ItemAttr `105/116` (long-standing mystery) explained**: exported `Fx:Attr/ItemAttr` via `export-asset --json` and
  checked every `iconPath` against `Fx.idx` — the only missing icons are **`Icon/EventItem00`…`Icon/EventItem10`**
  (11 icons for TW v34 event items, absent from the official `Fx.idx`; the official ItemAttr table references
  non-shipped resources). `fixedItems` resolve **40/40**; server shop catalog is reconstruction/demo and does not
  depend on those 11 icons; **not a defect — icons cannot be fabricated**; documented in `E_CONFIG_DATA_GAPS` row 8.
- **Current values re-measured (20th round)**: `bun test` **736 pass / 0 fail / 2,338,804 expects / 15 files**;
  `tsc --noEmit` **0 errors**; lcov regenerated: **98.09% line (25,143/25,632) / 97.89% function (1,395/1,425) /
  44 files**; DA:0 **489 lines / 20 files**; src LOC **37,795 / 45 files** (no src changes this round); test LOC
  **61,967**; prom **44 `# TYPE`** (11 gauge / 33 counter) + **44 `# HELP`** (`#166`).
- **Zero src changes**; only `protocol_inventory.test.ts` (Phase 230) and two e2e doc-parity expectation strings changed.
- **Landed**: commit `b539ae9` pushed; CI run `49121178399` **success**.
- **Honesty (unchanged)**: Docker daemon not run; Windows CA.exe not click-tested; no LICENSE; official operations
  data is reconstruction/demo; ItemAttr 11 missing icons are an **official pack fact**, not supplementable.

### Verification status (2026-12-13 eighteenth round security and supply-chain audit)

- **Source attack-surface scan (`server/src`, re-run this round)**: `Math.random` / `eval(` /
  `new Function` / `child_process` — **0 hits** (the Phase 204 guard test keeps them banned).
- **Cryptography**: passwords via `Bun.password.hash` (**argon2id**; `config.ts` warns when below the
  production baseline of 19456 KiB / time=2 — Dockerfile and compose ship exactly that baseline);
  metrics bearer token compared as **SHA-256 digest + `timingSafeEqual`** (server.ts); session
  `initKey` (0–15, matching the client's `key < 16` check), `sessionKey`, room `randSeed` and the
  nickname fallback all use `crypto.getRandomValues` / `randomBytes` (CSPRNG, no clock dependence).
- **Rate limits / quotas**: per-IP login-fail / register / dup-check windows, UDP probe tracker
  capacity (16,384) with a 15 s unref'd sweeper, UDP relay peer TTL, global and per-IP connection
  caps — all externalized in `rateLimits` and pinned by tests.
- **Full git-history secret scan** (`git grep -I` over `git rev-list --all`, 181 commits): **0 real
  credentials** — every hit is either a doc quoting the scan pattern, an e2e test fixture, or an env
  interpolation (`${BNB_METRICS_TOKEN:-}`). The only env-like file ever added is
  `server/.env.example` (the official template; add ×2 in history).
- **CI / supply chain**: `permissions: contents: read`; `actions/checkout` and `oven-sh/setup-bun`
  pinned to full commit SHAs (tag comments kept); `persist-credentials: false`; frozen lockfile.
  Runtime deps: `iconv-lite` only (zero transitive deps); `bun.lock` (lockfileVersion 2) carries
  **sha512 integrity for every package**; `bun audit` **0 vulnerabilities**; no install scripts.
- **Containers**: Dockerfile runs as non-root `bun` with production argon2 defaults and
  `--frozen-lockfile --production`; compose: `read_only`, `no-new-privileges`, `cap_drop: ALL`,
  tmpfs `noexec,nosuid`, `pids_limit 256`, `mem_limit 512m`, read-only asset mounts.
- **SSRF / file writes**: `fetch(` appears only in smokeProbe (local metrics self-test) and the
  incoming metrics handler — no outbound request path; file writes exist only in offline
  `adminCli` (operator-specified paths) and DB directory creation (`mkdirSync recursive`,
  `chmodSync` 0600). Request path writes zero files.
- **Repo integrity**: `git fsck --full` **clean**; no `100755` tracked files; `.gitignore` covers
  `node_modules/`, `*.db*`, `.env`, `config.json`, `coverage/`; no hard-coded public IPs
  (`10.0.0.1` in `makeMultisvr.ts` is an RFC1918 doc example).
- **Zero src / zero test changes**; `bun test` **469 pass / 0 fail / 2,337,554 expects** — re-run
  locally before commit: identical result; `tsc --noEmit` clean; DA:0 stays at **1,371 lines / 21 files**.
- **Landed**: commit `afc4726` pushed; CI run `49118421140` **success**.
- **Honesty (unchanged)**: Docker daemon not run (no docker CLI); Windows CA.exe not click-tested;
  no LICENSE; official operations data is reconstruction/demo; no claim of sanitizing the official
  binaries — this round audited the **attack surface of code/history/supply chain**, not the binaries.

### Verification status (2026-12-13 seventeenth round real-asset bitwise re-verification)

- **`inspect-assets --deep` (assetsDir = repo root, ~2.4 s): all green** — DeepCrc **12,351 outer OK**
  (576 encrypted, fail=0); DeepMaps **570 OK** (drops 6,812 / fixed 3,852 / paths 71 / npcs 112 /
  scripts 213 xmlOk=213, fail=0), minimaps 570 OK; DeepSprites **11,452 OK** (frames 125,857,
  atlases 94,521); OGG 275 OK (pages 5,514); JPEG 25/25; DeepTables objLeaves 4,239, mapTiles 973,
  itemAttr 105/116, fixedItems 40, pack0001 **12 OK (inner=46)**, fonts 5, ssd 4; MapCheck 12 server
  maps 0 missing; ShopCheck 40/40 exact; fxAssets OK (12/12).
- **`.ssd` re-verification (recomputed this round)**: all four files pass `ssi1` magic + Adler-32 —
  `csysstr.ssd` fileAdler `0xc240d0ce` / streamHash `0xe734d04f`; `fxdynimginfo.ssd` `0x74e84256` /
  `0x84341a5`; `filterstr.ssd` `0x76064a25` / `0xe496d`; `multisvr.ssd` `0xcf451835` / `0xb99817e0`.
- **`csysstr.ssd` decode (closing the 14th-round evidence chain)**: `LoadingChannelInfo` at byte
  offset **44083**, u32-LE length 18, CP950 decodes to **「頻道連線中請稍候…」** (exactly the string on
  the real client); neighbour keys: `LobbyButton` → 前往大廳, `LoggedInLoginServer` → 連線中.
- **Stream round-trip**: `mapListStream` (12 maps, hash `0x1554d7e8`) and `itemCatalogStream`
  (40 items, hash `0xc63be1de`) — encode→decode streamHash identical.
- `check-config config.example.json` → `Config OK` (`fxAssets: OK (12/12)`).
- **Zero src / zero test changes**; `bun test` **469 pass / 2,337,554 expects** — re-run locally before commit: **469 pass / 0 fail / 2,337,554 expects** (`tsc --noEmit` clean).
- **Landed**: commit `6a89650` pushed; CI run `49115584474` **success**.
- **Honesty (unchanged)**: Docker daemon not run (no docker CLI in sandbox); Windows CA.exe not
  click-tested; no LICENSE file; official operations data is reconstruction/demo; no claim of
  "sanitizing the official binaries" — this round verified structural/CRC/decode consistency only.

### Verification status (2026-12-13 sixteenth round live smoke and DA:0 top-up test)

- **Test added (Phase 229, `tests/defensive_branches.test.ts`)**: `S→C 196 full inventory overflow guard` —
  two seeded items with 33,000-char `custom_text` (est 66,024 B each) drive `sendFullInventory()` past
  the per-player budget; asserts exactly one emitted packet whose item count equals the logged
  `inventory.truncated` `sent`, and `sent < total` with `sent > 0`. `handlers/inventorySync.ts` is now
  fully covered (DA:0 6 → 0); suite **468 → 469 pass / 0 fail / expects 2,337,545 → 2,337,554**; DA:0
  total **1,378 → 1,371 lines / 21 files**.
- **Live smoke (fresh instance, ports `19300`-`19306`; temp DB `0600` deleted after)**: UDP probe
  `030002b3` OK; all four TCP services answer Connect (`login` advertises `ssdSync=[192,2,1,51]`);
  `/health` **HTTP 200 (36 B)**; `/metrics` with Bearer **HTTP 200 (1363 B)** (`catalogItems:40`,
  5 channels, `udpProbeReplies:1`); **anonymous `/metrics` → 401**; SIGTERM → `server.stopping` logged
  and all TCP ports released, process exits cleanly.
- **Supply chain re-verified fresh**: `bun audit` **0 vulnerabilities / 28 packages**;
  `rm -rf node_modules && bun install --frozen-lockfile` reinstalls **8 packages** cleanly.
- **Secret scan (`git grep`)**: `BEGIN PRIVATE KEY` / `AKIA…` / `ghp_` / `github_pat_` / `xox*` /
  `sk_live_` — only historical doc citations of the scan patterns themselves; **0 real credentials**;
  no tracked `node_modules/`, `coverage/`, `.env`, or `*.db*`.
- **Unchanged claims**: Docker daemon unavailable (no docker CLI in this sandbox); Windows CA.exe not
  click-tested; no LICENSE file; official operations data remains reconstruction/demo.

### Verification status (2026-12-13 fourteenth round LoadingChannelInfo fix)

- **Symptom (real Windows TW v34 client)**: after login the client reaches the lobby (self Lv.1 card
  visible) but the center "公告" dialog remains on **「頻道連線中請稍候…」** instead of disappearing;
  MOTD line 1 is delivered.
- **Root cause (binary-verified)**: the line is csysstr key `LoadingChannelInfo`. Its only show site is
  `CLobbyStage::sub_4EF2D0` (`CA.exe.c:212402`), guarded by `sub_655106(64) &&
  sub_62A832(dword_8D1814) != 0` (`CFxContext+386` is the channel-entry loading flag set to `1` by the
  client when it sends `C→S 5`, via `sub_4C1124`). `CStage` `case 208` (`sub_4DEF00`) seeds the
  map-stream hash only; the lobby-owned `case 208` in `CLobbyStage::sub_4EC5C2`
  (`CA.exe.c:209519`) is what hides the no-button dialog and clears the flag (`vtbl+152` on
  `lobby+30852`, then `sub_62A825(..., 0)`). The server sent its only `S→C 208` before `S→C 206`
  and before the stage switch, so the lobby never saw it and the notice stayed visible.
- **Fix (minimal)**: `handleChannelInitReady()` (client `C→S 82`) now re-sends the same `S→C 208`
  when `session.service === "channel" && session.stage === "lobby"`. The pre-206 bootstrap `S→C 208`
  stays in place for `fxdynmapinfo.ssd` hash verification. Square and non-lobby sessions are not
  re-sent.
- **Test sync**: `loginAndEnterChannel()` exact-decodes both `S→C 208` packets (first derives
  `expectedMapHash`, second after `C→S 82` asserts the same hash and trailing `remaining === 0`).
  Existing `S→C 256/70/21` assertions unchanged.
- **Fresh verification**: `tsc --noEmit` **0 errors**; `bun test` **468 pass / 0 fail / 2,337,544
  expects / 13 files** (~86 s; doc `sub_` cross-reference checks make the assert count move with the
  docs); e2e alone **255 pass / 52,307 expects**.
- **Not claimed**: this has **not** been click-tested on the real Windows `CA.exe`. Correctness is
  established by binary line-by-line comparison plus protocol e2e. The actual client remains the
  authority for dialog visibility. Docker still not run here; no LICENSE file; official operations
  data remains reconstruction/demo. The pre-existing README stamp `2,331,598 expects` does not match
  this run (`2,337,544`); the difference is not attributed to this fix — only the current green run
  is claimed.

### Square safety and known interoperability caveat

Square uses client-safe visible slots `1..209`; a 2P session occupies one slot but counts two
accounts. All configured `isSquare` channels share the strictest configured capacity, capped at 209;
direct fallback also has that ceiling. One initial `S→C 328` includes the requester and serialized
overflow is sent as `330` entries. Legacy CP950 fields over 32767 bytes serialize as empty. Very
large snapshots to slow peers can exceed the 4 MiB queued-TX safety cap and disconnect; the max-size
snapshot tests use synthetic entries, not 209 simultaneous client sockets. A departing bomb owner is
never replaced by a new occupant as domino winner.

**Channel wire mapping:** `channelType` is the gameplay type and `serverGroup` is the selection
group; `C→S 5`, `S→C 7` and configured `S→C 373` use the group plus its zero-based ordinal, not
`ChannelDef.id`. The client normalizes group `18` to `10`. Lists are limited to 1024 entries.
The `S→C 10` wire carries **channel capacity** at the `u16` position right after the name (the
client stores it at `CChannelInfo+36884` for the occupancy bars and the TooManyUser entry gate) and
**`community`** (default `0` = anyone may enter) at the position after `serverGroup` (stored at
`CChannelInfo+73748`, read by the MustMatchCommunity entry gate in `sub_4C1457`). An optional
per-channel `community` key (0..65535) is accepted in `channels[]`; `0` is the only value with a
server-side free-for-all path. Prior to the eleventh round the two fields were swapped in meaning
(internal `id` as capacity, `maxUsers` as community), which made the client block every entry with
the MustMatchCommunity announcement dialog.
Multiple configured Square entries share the plaza while each session retains its selected type;
player joins are serialized for the receiver’s type. This changes the wire protocol from earlier
server versions. When no Square channel is configured and the list has fewer than 1024 entries, the
server advertises an implicit Square entry (type/group 120, capacity 209, ID 99 if free or an unused
high ID). `S→C 10`, `12`, selection, redirects and metrics include it. If all 1024 entries are
already occupied and none is Square, redirects and direct Square authentication are denied;
configure an explicit Square entry or free one slot. `check-config` reports the effective Square
entry. Actual Windows client verification remains outstanding.

### Verification status (2026-12-14, #155-#161 DA:0 adjudication rounds)

> src/test 零變更輪次的當時值為 2026-12-14 實測；歷史各輪戳值保留不動，最新 superset 見 `docs/inventory/I_ENV_LIMITS.md` §II-3～§II-12 與 `docs/inventory/MAINTENANCE_LOG.md` `#155`–`#161`。

- **845 pass / 0 fail / 2,339,471 expects / 15 files** (`bun test`; `tests/da0_handler_arms.test.ts` now **184 cases**).
- **Re-verified at HEAD `9a73cdd` (`#163`, 2026-12-14)**: fresh `bun test --coverage --coverage-reporter=lcov` → **845 pass / 0 fail / 2,339,471 expects** (142.5 s); **99.08 % line (25,395/25,632)**, files = 44; lcov `DA:0` still **237 / 15 files** with identical per-file distribution to `#158` (server 45/udp 40/smokeProbe 40/makeMultisvr 36/packArchive 18/packSubformats 16/square 12/spritePng 10/login 6/social 4/adminCli 4/game 2/shop 2/catalogs 1/router 1); `tsc --noEmit` 0 errors; `coverage/` deleted after measurement.
- **Exhaustive four-category re-sweep (`#164`, 2026-12-14, HEAD `8a5ec50`)**: machine scans + line-by-line adjudication — TODO/FIXME/`as any`/ts-ignore/empty catch = **0**; 79 quiet catches all adjudicated as deliberate (teardown close-race / verifier `errors.push` / best-effort rollback / tx-failure → error reply, spot-checked); switch `default` **8/8**; `process.env` outside config.ts only 4 deliberate, commented sites; all **51** `BNB_*` env vars documented; `bun audit` **0 vulnerabilities** (28 packages); md relative links **0 broken**; `tsc --noEmit` 0 errors; `bun test` **845 pass / 2,339,471 expects**; lcov **99.08% line / files = 44**; lcov `DA:0` still **237 / 15 files** (identical distribution); **zero src changes**. (This round also recovered a rebuilt sandbox whose `.git` was re-created as a shallow clone — all 141 tracked files verified byte-exact vs `8a5ec50` before `git reset --mixed`.)
- **Shop entry on the shared main TCP connection fixed (`#165`, 2026-12-14)**: root cause — TW v34 keeps Login/Channel/Game/Shop/Market on ONE main socket (`docs/packets/01_TRANSPORT_AND_CRYPTO.md`), while this server's opcode ACL dropped C→S 37 on channel/square sockets, so `CShopStageNew` could never be entered (S→C 16 never sent). Fix is the gate only (`router.ts`): channel/square now authenticate 37 like CS 6; new e2e regression covers 319→261→37→16 end-to-end on the channel socket. Verification: `tsc --noEmit` 0 errors; `bun test` **846 pass / 2,339,559 expects / 15 files**; lcov **99.08% line / files = 44**; lcov `DA:0` **237 / 15 files** (unchanged). Phase 32 (8) cross-service and Phase 207 fidelity tests updated (forged-token channel 37 now yields S→C 14 u8 2, aligned with CS 6). CI run `49256795811` **success**（HEAD `b39e27d`）。

- **Exhaustive re-sweep + Prometheus HELP completion (`#166`, 2026-12-14)**: four-category machine re-audit — TODO/FIXME/`as any`/ts-ignore/empty catch = **0**; `adminCli stats` SQL identifiers already guarded by `/^[A-Za-z_][A-Za-z0-9_]*$/`; `.env.example` ↔ src reconciles **53 real `BNB_*` env vars, 0 missing / 0 extra** (56 tokens − 3 TS constants); documented C→S opcodes ↔ router `case` **234/234**; **prometheus exposition now emits `# HELP` for every one of the 44 metrics** (`formatPrometheusMetrics`), with a new e2e assertion (HELP count = 44 and HELP/TYPE name sets equal); README `#164` duplicated-line typo fixed; current-value docs re-synchronized to the `#165`/`#166` reality. Fresh: `tsc --noEmit` 0 errors; `bun test` **846 pass / 0 fail / 2,339,561 expects / 15 files**; lcov **99.08% line (25,440/25,676) / files = 44**; lcov `DA:0` **236 / 15 files** (server.ts 45→**44**, per-file unchanged otherwise; 0 A-class, 0 unadjudicated; **not zero**); src **37,847 LOC / 45 files**; test LOC **61,967**; `bun audit` **0 vulnerabilities**. CI run `49260508362` **success**（HEAD `ba34b6d`）。
- **Select-map screen empty list fixed (`#167`, 2026-12-14)**: user report — on a fresh TW v34 account the map-select screen renders **completely blank** (repro: select-map screen / blank list / no `Fx.idd` / `bun run`). Root cause is in this server, not the missing `Fx.idd` (which only feeds `Map/*` art at stage entry; list painting never reads it — `unzip -t Fx.idd.zip` clean; the 113 MB extract used for verification was removed afterwards to honor the Phase 146 assertion): the `S→C 206` map SmartStream entry failed **all three** client visibility gates — `+4 themeType: 1..10` (`sub_50BADE` keeps only `entry+4 == CDynamicMapMan+72`, the account-permission bucket, 0 for normal accounts — anything else drops the whole entry), `+152 flagA: 0` (`sub_50AF68` MapGroupVisible registry gate; a fresh install has every group hidden and `sub_509870` needs `{1,5,6,7}`), `+205 enabled: 0` (`sub_50A11E` normal-lobby gate via `sub_50983F`, hard-rejects 0). Fix (minimal): `DEFAULT_MAPS` 12× `themeType` → **0**; `encodeMapListStream` `+152` → **1** and `+205` → **1** (`+153`/`+204` stay 0). A byte-exact decode of the encoder output under the `sub_50BADE`/`sub_509870`/`sub_50983F`/`sub_509F1A` predicates shows **12/12 visible** to a fresh normal account (0/12 before). Verification: `bun install` restored `node_modules` (this sandbox's `.git` had been rebuilt as a shallow clone with the index tracking only the 33 client binaries — fixed with `git fetch` + `git reset --mixed 0cebd4b`, zero worktree changes, only `catalogs.ts` modified); `tsc --noEmit` **0 errors**; new `tests/crypto_codec.test.ts` `Phase 238` (3 cases) pins the gate bytes and replays the client predicates — **12/12 visible as-encoded, 0/12 under the pre-#167 bytes**; `bun test` **849 pass / 0 fail / 2,339,681 expects / 15 files** (Phase 146 green again); `bun audit` **0 vulnerabilities**; lcov regenerated **99.08% line (25,439/25,676) / files = 44**; lcov `DA:0` **237 / 15 files** (server.ts instrumentation back to 45, matching the `#164` distribution; the `#166` value of 236 is kept as its historical measurement); src **37,878 LOC / 45 files**; test LOC **62,085**; `coverage/` deleted after measurement. **Windows CA.exe click-through still not verified** — please confirm the map list renders 12 maps in the real client. Details: `docs/packets/02_SHARED_STRUCTS.md` §13 and `docs/inventory/MAINTENANCE_LOG.md` `#167`. CI run `49273690926` **success**（HEAD `39aedc9`）。
- **Exhaustive four-category re-sweep (`#168`, 2026-12-14)**: fresh machine scans + new-angle checks — refactors nothing but found and fixed 4 real items: (1) `server/README.md` TOC anchor `…-loading-channel-info-fix` didn't match the GitHub slugify output of the `LoadingChannelInfo` heading (all 34 md files re-scanned for anchors: this was the only broken one; previous "0 broken links" only covered file paths); (2) Docker `HEALTHCHECK` embedded the UDP probe bytes (`Buffer.from([3,0,5,0xa6])` / `"030002b3"`) with no test pinning them to `LOGIN_PROBE_REQUEST/RESPONSE` — new Phase 123 extension test derives the Dockerfile expectations from the constants (drift = red); (3) `extraMaps[]` (`BNB_CONFIG_FILE`) had zero operator-facing field documentation — added a field-semantics block to this README plus an `externalConfig.ts` comment, explicitly documenting `themeType` as a client **visibility tier** (keep `0` for normal accounts — the `#167` failure mode); (4) doc references to `catalogs.ts` line numbers are anchored to the `#167` snapshot (recorded as an erratum; historical line numbers untouched). Machine scans otherwise all green: TODO/FIXME/`as any`/ts-ignore/empty catch **0**; dead exports **0** of 528 exported symbols; control chars **0**; `BNB_*` env 56 src tokens ↔ `.env.example` 53 (0 missing / 0 extra; 3 TS constants); documented opcodes ↔ router cases **235 = 235**; `git fsck` exit **0**; tracked files 141 (no exec bits, no zero-byte); md links + anchors **0 broken**; `bun audit` **0 vulnerabilities**. Fresh: `tsc --noEmit` 0 errors; `bun test` **850 pass / 0 fail / 2,339,686 expects / 15 files** (1 new Phase 123 extension); lcov regenerated **99.08% line (25,439/25,676) / files = 44**; lcov `DA:0` **237 / 15 files** (identical per-file distribution to `#167`); src **37,882 LOC / 45 files**; test LOC **62,099**; `coverage/` deleted after measurement. Docker daemon not run (static Dockerfile/compose/CI reconciliation + the new HEALTHCHECK constant guard test only); Windows `CA.exe` click-through still not verified; no LICENSE. Details: `docs/inventory/F_CONCERNS_RESOLVED.md` `F-17` and `docs/inventory/MAINTENANCE_LOG.md` `#168`. CI run `49278396015` **success**（HEAD `e0e5d42`）。
- **Steganography/reference-integrity sweep (`#170`, 2026-12-14)**: whole-repo hidden-Unicode scan found **1 real item — U+200B in a test comment** (`protocol_inventory.test.ts:968`; comment-only, zero semantics) — **removed**; rescan clean. Also: all commit SHAs referenced in docs verified against git history (112 commit-like refs: 104 exist; 8 known non-commit false positives); current-value blocks consistent across files; markdown table pipe audit 0 deviations; 0 md orphans (35 files); `git check-ignore` 0 contradictions; npm registry check (`iconv-lite` 0.7.3 = latest; `typescript` 7.1.1-rc deliberately pinned ahead of stable); tests leave no repo pollution. Fresh: `tsc --noEmit` 0 errors; `bun test` **850 pass / 2,339,686 expects / 15 files**; lcov **99.08% (25,440/25,676) / files = 44**; `DA:0` **236 / 15 files**; `coverage/` deleted after measurement. Details: `docs/inventory/MAINTENANCE_LOG.md` `#170`, `F_CONCERNS_RESOLVED.md` `F-19`. CI runs: `9b2c040` → `49286329372` **success** (backfilled); `9b79768` (backfill commit) → `49286832235` **cancelled** (superseded by the erratum push, `ci.yml` concurrency `cancel-in-progress`, **not a test failure**); `0f5e365` (2m36s erratum) → `49286844510` **success**（HEAD `0f5e365`）.
- **Integrity/provenance re-verification (`#173`, 2026-12-14)**: full SHA-256 re-verify of the 39 recorded root files → **36/39 match** (**all 33 official client files bit-perfect**; `PACKET_PROTOCOL.md`／`.gitignore`／`.editorconfig` also match); the 3 differing files are repo-own docs/settings updated by already-recorded rounds (`README.md` `#171`/`#172`; `FINAL_AUDIT_REPORT.md`／`.gitattributes` both `4013108` `#169` — recorded values predated those edits) — hashes re-stamped with a §C-1 note, **official assets 0-byte changes**. `bun.lock` provenance audit: 28/28 entries carry `sha512-` integrity hashes; all `resolved` are the default registry (0 non-default hosts / 0 git-file-tarball deps); direct deps `iconv-lite ^0.7.3`; dev pins exact (`@types/bun 1.4.5`／`typescript 7.1.1-rc`); `--frozen-lockfile` no drift; dependency licenses **all MIT/Apache-2.0** (6 MIT + 2 Apache-2.0, no copyleft/NOASSERTION). Cross-platform filename audit: 0 Windows-invalid chars/trailing dots/reserved device names; longest tracked path 46 chars; no symlinks/gitlinks (all `100644`); no `.gitmodules`; `git ls-files --eol` = `i/lf` 110 + `i/-text` 33 (0 crlf/mixed); trailing whitespace only in `CA.exe.c` (2 lines, decompiler reference, intentionally kept); `git ls-files -i -c --exclude-standard` = **0**. Tracked files: **143** (no drift; no new files this round). Fresh: `tsc --noEmit` 0 errors; `bun test` **850 pass / 2,339,686 expects / 15 files** (156.0 s). Details: `docs/inventory/MAINTENANCE_LOG.md` `#173`, `F_CONCERNS_RESOLVED.md` `F-22`, `TRACKED_ASSETS.md` §C-1. CI run `49304642897` **success**（HEAD `99963fa`，2m17s；build-and-test job success）。
- **Workspace `.git` rebuilt-by-parent recovery + date-stamp errata (`#174`, 2026-12-14)**: the local clone had been re-created as a shallow clone rooted at `f31c03f` (Initial commit) with only the 33 client binaries tracked and everything else untracked — restored via `git reset --mixed origin/arena/4d7fcb9c-bnb-tw-34` to `7b18b40` (tracked **143**, clean tree, worktree byte-identical to origin; backup-verified). First `#174` measurement round was **void** (scans covered 0 text files) and has been redone. All **93** `2026-12-05` date stamps repo-wide (wrong session "today"; git author dates show every round landed 2026-12-14 — files first landed 2026-12-10 `ca2ce29`) corrected to **2026-12-14** across 15 files (sole exception: an e2e test fixture `2026-12-05T12:34:56.789Z`); `FINAL_AUDIT_REPORT.md` Phase 177 two milestone stamps → `2026-12-10/11` (with annotation); `docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` "all four phases implemented before 2026-12-05" → "before 2026-12-10 (`ca2ce29`)" (the old claim contradicts git history — the Initial commit contains zero source). New checks: `actions/checkout` `v4` tag == ci.yml pinned SHA (`11d5960a…`) and `oven-sh/setup-bun` `v2` tag == ci.yml pinned SHA (`0c5077e5…`) — both verified via GitHub API; docker-compose port map == Dockerfile `EXPOSE` (6/6); secrets scan (JWT/PEM/ghp_/xox/AKIA/eyJ) **0 hits**; high-entropy tokens (148) all Blowfish S-box constants in `sbox.ts` or doc action-SHA comments — **0 secrets**; `bun.lock` 28/28 `sha512-` integrity, all-default registry; `git fsck` exit **0**; `i/lf` 110 + `i/-text` 33 = 143 (0 crlf/mixed); BOM **0**; Windows-invalid filenames **0** (longest path 46); `.ts` tabs **0**; trailing whitespace only `CA.exe.c` (2 lines, kept); `bun test` run **twice** — **850 pass / 2,339,686 expects / 15 files** both times (re-run after the date sweep: same). `TRACKED_ASSETS.md` §C arithmetic fixed ("其餘 102／`docs/` 30" → **104**／**31**). A stray `SECURITY.md` created mid-round was **withdrawn** — whether to add a security policy (and a LICENSE) is the owner's call, not decided here. Fresh: `tsc --noEmit` 0 errors; `bun test` **850 pass / 2,339,686 expects / 15 files** (159.5 s). Details: `docs/inventory/MAINTENANCE_LOG.md` `#174`, `F_CONCERNS_RESOLVED.md` `F-23`, `TRACKED_ASSETS.md` §G.
- **Git history rewrite + SECURITY.md (`#175`, 2026-12-14, owner-directed)**: the one personal Gmail in history (`bd30d9b` author `chuicb <redacted-gmail>`) rewritten to `364932275+chuicb@users.noreply.github.com` via `git filter-repo --mailmap` — all **246** commits re-hashed (root `f31c03f` unchanged); **every tree verified identical**; filter-repo also auto-rewrote the 78 commit-message SHA references; force-pushed with `--force-with-lease` (lease validated remote tip `823c161…` first). **`master` NOT touched** (still carries pre-rewrite `bd30d9b`; merge-base becomes `f31c03f`). All **548** SHA references in 17 tracked docs re-pointed automatically via the old→new map (prefix lengths 7–40, longest-first; tests carry 0 SHA references → expects unchanged; `ca2ce29`/`f31c03f` unchanged — not descendants of `bd30d9b`). New `SECURITY.md` (root 39→40; tracked **144**): reporting policy + coordinated disclosure — **private vulnerability reporting is NOT enabled** (attempted via `gh api` → `403 Resource not accessible by integration`; needs repo admin, owner to enable in Settings → Security). LICENSE unchanged (owner decision: none). Rewritten tip `7b5772e` CI **`49322413187` success** (2m31s). GitHub still caches pre-rewrite SHAs in old CI-run pages (unavoidable). Local backup branch `backup/pre-mailmap-823c161` retains the pre-rewrite tip (not pushed). Details: `docs/inventory/MAINTENANCE_LOG.md` `#175`, `F_CONCERNS_RESOLVED.md` `F-24`, `TRACKED_ASSETS.md` §H.
- **Post-rewrite history-metadata final audit + GitHub security posture (read-only, `#177`, 2026-12-14)**: commit-message/identity sweep across all of history — **0** occurrences of the personal Gmail address (5 benign descriptive "Gmail" mentions in 5 body lines across `7034945f`×2／`0b635b6`×1／`4df590f`×2 — the `#177` commit itself writes the word; per-commit recount after committing `#177` corrected the earlier "3"). All author/committer identities are GitHub noreply or arena-agent. Master divergence analysis: merge-base = `f31c03f`; arena ahead **249**; master unique **5** (`2e223b4`/`41ba289`/`46bfaf2`/`af379bd`[noreply]/`bd30d9b`) — **master still carries the personal address in 4 commits** (`2e223b4`, `41ba289`, `46bfaf2`, `bd30d9b`); a master rewrite with the same mailmap would be needed for full purge (owner's call). Repo security posture (read-only): **Dependabot alerts disabled** ("Dependabot alerts are disabled for this repository"); vulnerability-alerts API → 403 (admin scope); default branch `master`, issues enabled, public; **community profile health 0%** (master lacks README/SECURITY/CONTRIBUTING/templates; arena has these — merging arena→master would bring them to the default branch, owner's call). Re-checks all green: `bun audit` **0 vulnerabilities** (28 packages); `bun install --frozen-lockfile` no drift; `git check-attr text eol -- SECURITY.md` → `text=set`/`eol=lf`. No src/test/lockfile changes; tracked **144**. Details: `docs/inventory/MAINTENANCE_LOG.md` `#177`, `F_CONCERNS_RESOLVED.md` `F-26`.
- **`#177` third same-day follow-up (read-only, docs-only, 2026-12-14)**: `docker-compose.yml` verified hardened (`read_only`, `no-new-privileges`, `cap_drop: ALL`, tmpfs `noexec`, `pids_limit: 256`, `mem_limit: 512m`; production-safe env defaults; only `./data` + read-only client assets mounted); `.dockerignore` excludes `.env*` (keeps `!.env.example`); `config.example.json` parses and `admin -- check-config` ran **exit 0** (`fxAssets: OK (12/12 maps & themes present in Fx.idx)`, channels 4, maps 12, shopItems 42(+2)); src has **0** hardcoded URLs or non-loopback IPs (doc comments only); `console.*` confined to CLI tools + logger; md anchors/links re-verified after code-span stripping: **36 md, 395 candidates, 0 broken**; edited files all LF-terminated, no BOM/CR; `git fsck` exit 0. Tracked **144** unchanged. Details: `docs/inventory/MAINTENANCE_LOG.md` `#177` follow-up.
- **Fresh-clone reproduction verified over HTTPS (same day, read-only)**: cloned `arena/4d7fcb9c-bnb-tw-34` @ `5ce05c6` from GitHub → `git fsck` exit 0, **144** tracked, clean status → official asset SHA-256 byte-identical to the worktree (`CA.exe` `f1128774…`, `Fx.idx` `6908c82f…`, `CharTE.idd` `43266e92…`, `EmoTE.idd` `df0b5123…`) → `bun install --frozen-lockfile` → `tsc` **0 errors** → `bun test` **850 pass / 2,339,686 expects / 15 files** (160.6 s) → clone deleted. Details: `docs/inventory/MAINTENANCE_LOG.md` `#177` follow-up (4th section).
- **GitHub-side read-only inventory + full-history secret rescan (same day, `F-28`)**: repo meta — description **empty**, no topics, license none (owner decision), not a fork, public; issues/**wiki**/**projects** all enabled (public-wiki attack surface noted; settings NOT changed — owner to disable in Settings if unused). Releases **0**, issues **0**, open PRs **0**; 5 historical PRs (`#1`/`#2`/`#3`/`#5` merged 2026-12-09, `#4` closed unmerged) — all authored by `chuicb`. Branch protection query → **403** (unknown; needs admin). Full-history rescan (`git rev-list --all` × `git grep -I`; KEY blocks/`ghp_`/`github_pat_`/`AKIA`/`xox`/`sk_live_`/`kaokaocc`): **2750 hits, all inside 11 docs quoting the scan patterns themselves**; src/tests/CI/config **0**; `kaokaocc` **0**. Tracked hidden files: only the expected 7. Tracked **144** unchanged. Details: `MAINTENANCE_LOG.md` `#177` 5th section, `F-28`.
- **Community-health files landed per owner decision (`#177` 6th section, 2026-12-14, arena branch only)**: `CONTRIBUTING.md` (engineering facts — env setup, dev commands, PR ironclads incl. official-asset zero-change + docs current-value sync, four-place env consistency, `server/src` bans `as any`), `.github/PULL_REQUEST_TEMPLATE.md` (asset zero-change / docs-sync / CI-green checklist), `.github/ISSUE_TEMPLATE/bug_report.md` (security-reports redirected to `SECURITY.md`), `.github/ISSUE_TEMPLATE/feature_request.md` — **no policy texts** (CODE_OF_CONDUCT/LICENSE not adopted — owner reserved). Owner rulings from 2026-12-14: **`master` untouched** (no rewrite/merge — its 4 personal-Gmail commits remain as-is); local backup branch `backup/pre-mailmap-823c161` (tip `823c161`, never pushed) **deleted**; `/tmp/{sha-map,mailmap}.txt` **deleted**; LICENSE **none**; Settings items (PVR/Dependabot/wiki/projects/branch protection) not changeable via session token (403/disabled) — documented, owner action required. Tracked **144→148**. Official assets/src/tests/lockfile **zero changes**. Details: `MAINTENANCE_LOG.md` `#177` 6th section, `F-29`.
- **Post-commit close-out verification + `/tmp` cleanup (`#177` 7th section, read-only, docs-only)**: contents API confirms the 4 new files on the arena branch (sizes byte-identical: 3554/1378/848/487); `check-attr text eol` → all `text=set`/`eol=lf`; global recount `i/lf` **115** + `i/-text` **33** = **148**, modes 148×`100644`; YAML parse OK (`ci.yml`/`dependabot.yml`/issue-template frontmatter; pyyaml `on`→`True` is the YAML 1.1 convention — GitHub uses string keys, not a defect); md anchor re-sweep: **40 md / 403 candidates / 0 broken**; no present-tense `144` residue (current value is **148**); community profile (default branch `master`) **0%** unchanged (master untouched per owner ruling); `/tmp` cleanup: `pre-repair-README.md` & `origin-README.md` (2 personal-Gmail occurrences each), `pre-rewrite-log.txt` (pre-rewrite SHA/subject dump, same class as the deleted `/tmp/sha-map.txt`), `dangling_1113b586.md`, `ws_sha.txt`, and **`/tmp/rewrite` (340 MB; post-rewrite clone; verified 0 personal Gmail, identities all noreply; fully redundant with remote)** — /tmp 400+ MB → **22 MB**. Kept: `filterrepo/` (filter-repo tool, reserved for a potential owner-directed master rewrite), path/hash lists (no personal data), `bnb-noassets-*` (unknown provenance, not deleted), platform-owned dirs. Details: `MAINTENANCE_LOG.md` `#177` 7th section, `F_CONCERNS_RESOLVED.md` `F-30`. Tracked **148** unchanged.
- **Public-surface inventory + fresh-clone final verification at HEAD (`#177` 8th section, read-only, docs-only)**: remote refs — arena tip `31a6bdd` == local HEAD; `master` `bd30d9b` untouched; arena ahead of master **264**; `refs/pull/1..5/head` authors verified via API **all GitHub noreply** (no personal Gmail; `e19e4fc`/`b62f818`/`fb7e26d`/`d323de6` exist only as PR records, `af379bd` is on master). Wiki: `wiki.git` **Repository not found** — **no published wiki pages** (flag itself remains owner's Settings call). Projects REST → **404** (no content). actions-permissions/hooks/deploy-keys → **403** (admin scope; unknown). Fresh-clone over HTTPS @ `31a6bdd`: fsck **0 dangling**, tracked **148**, the 4 new files present, install → `tsc` **0 errors** → `bun test` **850 pass / 2,339,686 expects / 15 files** (157.1 s) — clone deleted. Details: `MAINTENANCE_LOG.md` `#177` 8th section, `F_CONCERNS_RESOLVED.md` `F-31`. Tracked **148**.
- **Source deep-sweep + `.gitignore` gap fix (`#177` 9th section, docs + `.gitignore`, zero src/test)**: `.gitignore` was missing `.env.*` (only `server/.env` was ignored — `server/.env.production`/`.local` would have been committed; now `.env`/`.env.*` with `!.env.example` exception, verified `.env.example` stays tracked, `git ls-files -i -c --exclude-standard` == **0**), `server/data/*.db-journal`, and `*.pem`/`*.key`/`*.p12`/`*.pfx` — fixed; recorded SHA-256 re-stamped in `TRACKED_ASSETS` §C (`1d30a667…`). Source deep-sweep all green: `Buffer.allocUnsafe` **0**, `Math.random` **0** (CSPRNG only), SQL interpolation only `adminCli stats` behind `^[A-Za-z_][A-Za-z0-9_]*$` gate, loose `==` only in comments/base64, `parseInt` with radix, `JSON.parse` 2 sites try/caught, `process.env` outside config = 4 documented sites, `err.message`→wire **0**, PII in logs **0**, tests `.only/.skip` **0**. Metrics: sole label `service` with 4 fixed values (no cardinality bomb); `setInterval` ×8 intentional (server mode; `SIGTERM`→`gracefulStop`→`exit(0)`); ~70 top-level Maps — token/ratelimit/UDP/orphan-room all covered by orphan reaper. Tracked **148** unchanged; official assets/src/tests/lockfile zero changes. Details: `MAINTENANCE_LOG.md` `#177` 9th section, `F_CONCERNS_RESOLVED.md` `F-32`.
- **Post-rewrite full-integrity re-verification (`#176`, 2026-12-14)**: tracked **144** re-audited — all modes `100644`; `i/lf` **111** + `i/-text` **33** = 144 (0 crlf/mixed); strict UTF-8 pass (only the 33 binaries excluded); BOM **0**; Windows-invalid filenames **0** (longest 46); `--exclude-standard` contradictions **0**; zero zero-byte; trailing whitespace only `CA.exe.c` (2 lines, kept); `git fsck` exit **0** (sole dangling blob `dff3fd1…` = the withdrawn SECURITY.md v1, never committed). Anchor sweep after the mechanical SHA rewrite: **36 md files, 0 broken anchors** (GitHub-compatible slugger; an earlier naive slugger false-positived 2 CJK anchors); relative links re-scanned **0 broken**. Official 33 binaries SHA-256 re-verified: 39 recorded values re-computed → **37 match**; **2 re-stamped** (`README.md`, `FINAL_AUDIT_REPORT.md` — both edited in #174/#175; official assets **0 byte changes**). `git diff 823c161..HEAD -- server/src server/tests server/bun.lock server/package.json CA.exe Fx.idx .github` = **empty** (docs-only since the rewrite). Details: `docs/inventory/MAINTENANCE_LOG.md` `#176`, `F_CONCERNS_RESOLVED.md` `F-25`, `TRACKED_ASSETS.md` §I.
- **Supply-chain automation gap closed (`#172`, 2026-12-14)**: CI installed dependencies from scratch without ever running `bun audit` (the "0 vulnerabilities" claim existed only in local docs) — new `Audit dependencies` step in ci.yml (after `bun install --frozen-lockfile`, before type-check); gate proven both ways locally: clean tree → exit 0, fixture with known advisories (`lodash@4.17.11`) → 6 advisories listed (1 critical／3 high／2 moderate), exit 1. New `.github/dependabot.yml` (github-actions ecosystem only, weekly, `open-pull-requests-limit: 5`) — bumps both pinned SHAs and their tag comments; PRs are never auto-merged, CI gates them. Honest limit: dependabot config has **never been exercised** (first PRs only after a weekly cycle). Tracked-file total drifted 142→**143** after this file landed (dependabot.yml) — current-value docs re-synchronized with an F-section addendum in `TRACKED_ASSETS.md`. Fresh-angle re-sweep all green: case-insensitive filename collisions 0 / non-NFC filenames 0 / missing trailing newlines 0 / `bun install --frozen-lockfile` no drift / commit-message e-mail audit (no new PII; `<redacted-gmail>` still only in `7b9088a` author field; history not rewritten) / README commands ↔ `package.json` scripts full coverage / YAML parses. Fresh: `tsc --noEmit` 0 errors; `bun test` **850 pass / 2,339,686 expects / 15 files** (156 s). Details: `docs/inventory/MAINTENANCE_LOG.md` `#172`, `F_CONCERNS_RESOLVED.md` `F-21`. CI run `49296110325` **success**（HEAD `66920e9`，2m40s；`Audit dependencies` 步驟線上首次實跑 ✓；build-and-test job success）。
- **Fresh-clone reproducibility (`#171`, 2026-12-14)**: local `git clone --no-hardlinks` at HEAD → `git fsck` exit 0 → `bun install` → `tsc --noEmit` 0 errors → `bun test` **850 pass / 2,339,686 expects / 15 files** (157.5 s) → clean `git status` — the repository is fully self-contained from committed state. Tracked-file count drift fixed (141→142 after `TRACKED_ASSETS.md` landed; current-value docs synchronized; fresh-clone re-verified 142/142 mode `100644`, 0 zero-byte, 0 exec). Privacy note in git history (`7b9088a` carries a personal Gmail) recorded in `F_CONCERNS_RESOLVED.md` `F-20` — history **not** rewritten pending explicit owner instruction. Details: `docs/inventory/MAINTENANCE_LOG.md` `#171`, `F-20`. CI run `49291579213` **success**（HEAD `7034945`，2m34s；build-and-test job success）。
- **Coverage** (`bun test --coverage --coverage-reporter=lcov`, fresh `lcov` 2026-12-14):
  **99.08 % line (25,395/25,632)**, files = 44; `tsc --noEmit` **0 errors**.
- lcov `DA:0` **237 lines / 15 files** (`#154` 308/18 → `#155` 282 → `#156` 269 → `#157` 241 → `#158` 237/15); **0 A 類行、0 未裁定行**（逐行裁定窮盡，**不宣稱清零**；裁定演進 489→448→391→349→308→282→269→241→237）。
- New white-box guards in `tests/da0_handler_arms.test.ts` (Phase 234g–237): room eviction/vote-kick empty targets,
  C→S 101 oversized-packet drop, `mapDefMap` empty fallback, exchange title-ticket/`ExLucciTax` chain,
  `allocateAuthKey` collision/64-exhaustion throw, `createRoom` channel-full → reaper recycle, `Fx.idx` unreadable
  fallback, GM `/give` days=0 subitem, guild mark/limit coupon tx failure → 353/356 u8 27, guild open-join tx
  failure → 298 u8 3, leave-guild `removeGuildMember` failure → 299 u32 0, domino **head** detonation arm,
  stale-cache board silent/309 u8 0, `strictMapTileValidation` empty `Fx.idx` startup degradation,
  oversized-packet drop metric, non-RangeError handler → `handlerErrors++`, admin `delete-account` fall-through.
- Adjudication corrections (honest disclosures): `adminCli 1901` (A→D), `square.ts 770-771` (A→D),
  `social.ts 494` (A→D), `square.ts 1029` (A→C), `udp.ts 509/511-512` (A/B→D, MTUDPBase 254 B hard limit),
  `smokeProbe.ts 209-210` (A→D, Mode-0 Connect decode-only before key).
- src LOC **37,795 / 45 files** (src zero changes this cycle); test LOC **61,914**.
- **CI**: `56fd839`/`931e737`/`99cba1b`（補測）／`2370c52`/`2986c05`（裁定）／`e290f5a`/`abf922e`（文件同步）皆 **success**。
- Known boundaries unchanged: Docker daemon not run; real Windows `CA.exe` not interactively verified; no LICENSE;
  official operations data remains reconstructed/demo.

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

> **Port collision fail-fast (2026-12-11)**: `loadConfig()` rejects same-family port overlaps at
> startup with a `RangeError` instead of a late opaque `EADDRINUSE` — TCP family (`BNB_LOGIN_PORT`/
> `BNB_CHANNEL_PORT`/`BNB_SHOP_PORT`/`BNB_SQUARE_PORT` and `BNB_METRICS_PORT` when enabled) and UDP
> family (`BNB_LOGIN_UDP_PORT`/`BNB_UDP_RELAY_PORT`) are checked pairwise. Family-aware hosts: `::`
> covers every address (dual-stack Linux), `0.0.0.0` covers only non-IPv6, `[::1]` brackets are
> stripped before comparison, `""`/`"*"` cover everything, `0` (ephemeral) is exempt; different
> non-wildcard bind hosts may share a numeric port. Startup config errors print a single-line
> `Configuration error: <msg>` and exit 1 (no stack traces).
| `BNB_DB_PATH` | `data/bnb_tw34.db` | SQLite database file path |
| `BNB_SEED_WELCOME_COUPON` | `true` (`false` in Docker) | Seed default `WELCOME2026` coupon on startup |
| `BNB_ASSETS_DIR` | `..` | Directory of client `.ssd` / `.idx` files for `C→S 0` hot-sync & validation (empty/whitespace falls back to `..`; point to an empty folder to disable, or pass `assetsDir: ""` programmatically) |
| `BNB_CONFIG_FILE` | *(empty)* | Optional external JSON config override file (`economy`, `settlement`, `rateLimits`, `starterItems`, `channels`, extra catalogs, `gachaPool`, `eggPool`, `guildTierThresholds`; see `config.example.json`) |
| `BNB_CHARGE_URL` | *(empty)* | Optional safe `http(s)` cash-charge URL passed in `S→C 16` / `S→C 224` (max 256 chars, no whitespace/quotes/shell chars; embedded `user:pass@host` rejected) |
| `BNB_AUTO_REGISTER` | `true` (`false` in Docker) | Auto-create account on first login (`false` to require explicit registration) |
| `BNB_ALLOW_BEANFUN_AUTO_LOGIN` | `true` (`false` in Docker) | Allow passwordless `C→S 4` Beanfun auto-login/registration (`false` recommended on public servers) |
| `BNB_MAX_LOGINS_PER_IP_WINDOW` | `0` (`30` in Docker) | Per-IP total `C→S 2/29/31` Argon2id login attempts per `loginWindowMs` (`0` = unlimited; `1..100000`) |
| `BNB_OPEN_GM_COMMANDS` | `false` | Allow privileged GM slash commands for non-GM accounts (dev only) |
| `BNB_MIN_PASSWORD_LEN` | `1` (`8` in Docker) | Minimum password length for registration / password changes (`1..128`) |
| `BNB_ARGON2_MEMORY_KB` | `4096` (`19456` in Docker) | Argon2id memory cost in KiB (`4096..1048576`) |
| `BNB_ARGON2_TIME_COST` | `1` (`2` in Docker) | Argon2id iteration/time cost (`1..20`) |
| `BNB_ENABLE_CHAT_FILTER` | `false` | Mask player texts (chat, room titles, memos, gifts, profiles, macros, item text, couple/guild) & reject filtered names via `filterstr.ssd` |
| `BNB_STRICT_MAP_VALIDATION` | `false` | Reject unknown `mapId`s in `C→S 75` create room, `C→S 80` practice, `C→S 86` select map & `C→S 93` match start when not in merged catalog |
| `BNB_STRICT_MAP_TILE_VALIDATION` | `false` | Load authoritative `Map/*` + `TileInfoList` destructible/static tile grids from `<assetsDir>/Fx.idd(.zip)` on start and enforce them in `C→S 134` brick rewards |
| `BNB_STRICT_START_VALIDATION` | `false` | Require all non-host room players ready, `>= 2` players, and `>= 2` distinct teams on `C→S 93` (`S→C 114` error codes `2`/`3`/`5`) |
| `BNB_MAX_CONNECTIONS` | `2048` | Max concurrent TCP connections across all listeners (`0` = unlimited) |
| `BNB_MAX_CONNECTIONS_PER_IP` | `64` | Per-IP concurrent TCP connection cap (`0` = unlimited) |
| `BNB_IDLE_TIMEOUT_MS` | `0` (`300000` in Docker) | Idle socket disconnect timeout in ms (`0` = disabled) |
| `BNB_MAINTENANCE_INTERVAL_MS` | `0` (`300000` in Docker) | Periodic online DB maintenance sweep interval in ms (`0` = disabled; e.g. `3600000` = 1h) |
| `BNB_ORPHAN_REAP_INTERVAL_MS` | `15000` | Orphaned room/reservation/auth-token/rate-limit reaper sweep interval in ms (`0` = disabled) |
| `BNB_MATCH_LOAD_TIMEOUT_MS` | `30000` | Max wait (ms) for all room players to finish `C→S 130` map load |
| `BNB_MATCH_RETURN_PROBE_MS` | `6000` | Delay (ms) after `S→C 151` before sending `S→C 185` return probe |
| `BNB_MATCH_FORCE_RETURN_MS` | `15000` | Fallback wait (ms) after `S→C 185` before forcing return to waiting room |
| `BNB_MARKET_TAX_BPS` | `0` | UserMarket seller proceeds tax in basis points (`0..5000` = `0%..50%`) |
| `BNB_EXCHANGE_TAX_BPS` | `0` | Exchange trade tax on Lucci credited to each party in a C→S 100 exchange trade, in basis points (`0..5000` = `0%..50%`; burned; `>0` emits `S→C 129` case 14 `ExLucciTax`) |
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
| `BNB_METRICS_TOKEN` | _(empty)_ | Optional Bearer token requiring `Authorization: Bearer <token>` on `/metrics` (constant-time SHA-256 compare); also gates the operational detail in `/health` — unauthenticated callers only receive `status` + `protocolVersion` when a token is set; max 256 chars, no ASCII control chars |
| `BNB_MOTD` | `歡迎來到爆爆王 TW v34 伺服器！` | Welcome banner (max 240 chars, no ASCII control chars) |
| `BNB_VERBOSE` | `false` | Log connections and unhandled opcodes |

## Docker Deployment

```bash
cd server
cp .env.example .env            # Edit BNB_PUBLIC_IP for LAN/WAN clients
docker compose up -d --build    # Exposes 3838, 3840-3842 TCP + 3839, 3850 UDP
docker compose ps               # Built-in UDP probe healthcheck (030005a6 -> 030002b3)
```

`docker-compose.yml` mirrors `Dockerfile`'s production-safe defaults (`BNB_AUTO_REGISTER=false`,
`BNB_ALLOW_BEANFUN_AUTO_LOGIN=false`, `BNB_SEED_WELCOME_COUPON=false`, `BNB_MIN_PASSWORD_LEN=8`,
Argon2id `19456 KiB / 2`, `BNB_MAX_LOGINS_PER_IP_WINDOW=30`, `BNB_IDLE_TIMEOUT_MS=300000`,
`BNB_MAINTENANCE_INTERVAL_MS=300000`, `BNB_ORPHAN_REAP_INTERVAL_MS=15000`), leaves the 15
`BNB_CONFIG_FILE`-overridable fields (`BNB_CHARGE_URL`, `BNB_MOTD`, and the 13 numeric economy/round
vars) empty unless explicitly set so JSON config values are never clobbered, mounts `./data` for the
SQLite WAL database, and read-only binds `../{csysstr,filterstr,fxdynimginfo}.ssd` + `../Fx.idx`
into `/assets` for `C→S 0` dynamic hot-sync and offline `check-config` cross-checking.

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
bun run admin -- set-title bazzi "水球王者" --style 2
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
bun run admin -- inspect-assets .. --deep
bun run admin -- inspect-assets .. --json
bun run admin -- list-assets Fx --prefix Map/Bula --assets-dir ..
bun run admin -- list-assets CharTE:IDDX/A06_20_0005 --assets-dir ..
bun run admin -- export-asset Fx:Etc/Village10_mm --assets-dir .. --png --out /tmp/village10_mm.png
bun run admin -- export-asset Fx:Bomb/Bomb00 --assets-dir .. --png --sheet --cols 4 --out /tmp/bomb00_sheet.png
bun run admin -- export-asset Fx:Bomb/Bomb00 --assets-dir .. --apng --fps 10 --scale 2 --out /tmp/bomb00_anim.png
bun run admin -- export-asset Fx:ObjectTable/ObjectTable!Tile00_Box/BoxOrange --state Broken --assets-dir .. --apng --scale 2 --out /tmp/box_broken.png
bun run admin -- export-asset Fx:ObjectTable/ObjectTable!Character/C00_A --state "23 Walk Down" --color blue --assets-dir .. --apng --scale 3 --out /tmp/bazzi_blue.png
bun run admin -- export-asset Fx:Map/Factory01 --assets-dir .. --apng --out /tmp/factory01_anim.png
bun run admin -- export-asset Fx:Map/Bonus01 --assets-dir .. --apng --items --out /tmp/bonus01_coins.png
bun run admin -- export-map-catalog --assets-dir .. --exclude-defaults --wrap-config --out /tmp/all_maps_config.json
bun run admin -- export-asset Fx:Map/Village10 --assets-dir .. --png --out /tmp/village10_grid.png
bun run admin -- export-asset Fx:Map/Square01 --assets-dir .. --png --cell-size 12 --out /tmp/square01_grid.png
bun run admin -- export-asset Fx:Map/Village10 --assets-dir .. --png --textured --spawns --out /tmp/village10_25d.png
bun run admin -- export-asset Fx:Map/Square01 --assets-dir .. --png --textured --out /tmp/square01_25d.png
bun run admin -- export-asset Fx:Map/Village10 --assets-dir .. --json --out /tmp/village10.json
bun run admin -- render-font CxUni "爆爆王 TW v34!" --assets-dir .. --scale 3 --out /tmp/banner.png
```

Pass `--db /path/to/bnb_tw34.db` (or set `BNB_DB_PATH`) to target a specific database file. `help` /
`--help`, `check-config`, `inspect-assets`, `list-assets`, `export-asset`, `render-font`, and
`export-map-catalog` all run offline without creating or opening SQLite (`check-config` also
cross-checks configured maps/themes when `Fx.idx` is present; `inspect-assets` streams directly from
`Fx.idd.zip` when `Fx.idd` has not been extracted, verifies `sub_6F2400` CRC-32 checksums and
`ObjectTable` indices, accepts `--maps` / `--all-maps` for single-pass `Map/*` header checks, and
`--deep` for full 12,351-file verification of all outer `.idx` CRC-32 checksums (`576` encrypted),
`Map/*` bodies & `213` XML map scripts, `_mm` minimaps, `CDataI16` Sprite v2 RLE atlases, `275` Ogg
Vorbis streams (`5,514` RFC 3533 page CRCs), `25` JPEG marker chains (`SOF`+`SOS`+`EOI`),
`ObjectTable` leaf animations, `BomberAttr` (`16`), `MapGroup` (`3`), `TileInfoList`, `ClientString`
, `FxLang`, `3` CP950 text documents, `PACK0001` archives, all 5 companion `Cx*.fft` bitmap font
plane/block bounds, all 4 companion `*.ssd` SmartStream files, and all `973/973` unique tile
`ObjectTable` leaves referenced across all `570` `Fx:Map/*` maps (`8,488/8,886` live animation
states, incl. `2,915` dual-layer `LayerStatic`+`LayerAdjust` states, plus all `46/46` nested
`PACK0001` inner files: `36` sprites & `10` inner `ObjectTable` leaves / `20` live states — `12,397`
files total, plus `sub_6094C0` `ItemAttr` cross-check of `105/116` sprites, `40/40` unique
`fixedItems` [`3,852` placements], and `61/63` unique `dropOverrides`); `list-assets`
browses/filters `.idx`, nested `PACK0001`, and `ObjectTable/*` animation leaf entries;
`export-asset` supports `outer!inner` nested `PACK0001` (incl. `IDDX/*!ObjectTable/*`),
`ObjectTable/*!<leaf>` state-machine animations (`--state <name> [--color 0..8|name] [--tick-ms 30]`
, using `CA.exe`'s exact `30 ms` tick & 9-color `dbl_8C6D20` HLS `LayerAdjust` tinting), raw
decrypted files, RGBA PNG frames via `--png [--frame N] [--scale N]`, full multi-frame sprite sheets
via `--png --sheet [--cols N] [--scale N]`, lossless 32-bit RGBA animated PNGs via
`--apng [--fps N | --delay-ms N] [--loop N] [--scale N]` (`hotX`/`hotY`-aligned), color-coded
`Fx:Map/* --png [--cell-size N]` collision grid maps, full 2.5D textured static (
`--png --textured [--spawns] [--items]`) & event-driven animated (
`--apng [--spawns] [--items] [--item-anim-ticks 4] [--max-cycle-ticks 1024] [--max-frames N] [--tick-ms 30]`
) TW v34 map renders (incl. painter's-order open coins, translucent box-hidden X-ray pickups, and
animated multi-frame item sprites), or structured `--json`; `render-font` renders Traditional
Chinese, Korean, Japanese, and ASCII text with authentic TW v34 `CxUni*.fft` two-plane outline or
legacy chunked `CxDefault.fft` fonts; `export-map-catalog` streams all `570` `Fx:Map/*` headers (
`--exclude-defaults` for the `558` non-default maps, `--wrap-config` for a drop-in `BNB_CONFIG_FILE`
`{ "extraMaps": [...] }` file)). Set `BNB_STRICT_MAP_TILE_VALIDATION=true` (or JSON
`server.strictMapTileValidation: true`) to enable opt-in authoritative `CA.exe`-axis-verified
`Map/*` + `TileInfoList` + `Square01` (49×37) live tile physics across all 29 battle (`24`:
`C→S 107/108/109/110/111/112/113:4/113:5/113:8/114/118:6/120:0/121/122/124/126/132/133/134/135/139/140/143/155`
, including `ItemAttr` `0..115` bounds on `C→S 111`/`132`/`134`/`140`/`143`/`370`, `CItemBoxMan`
`0..249` bounds on `C→S 113:4`/`126`/`135`, `C→S 132` per-packet `liveGrid.width` (`15`) cap
matching `sub_52463F`, `1..249` box ID allocation on `S→C 172`/`173`/`182` (not collision-free after
wrap), single-axis `9999` keep-pos sentinel on `C→S 113:5`, Mode 2 `26×45` sub-tile paint grid on
`C→S 139`, `CGODart` pixel bounds on `C→S 121`, & always-on `CA.exe` crash guards (`sub_50D35D`
occupied-slot checks across `C→S 112/113:5/122/126/129/143/159`, `C→S 127` `npcSlot < 8`
`sub_51A12A`, and `C→S 140` `13×15` `v22[196]` `sub_531842`)) and plaza (`5`:
`C→S 369/370/372/375/376`, incl. `C→S 372` signed `i16` pixel bounds `0..1960 × 0..1480`) paths,
exposed via Prometheus `bnb_map_tile_grids_loaded` & `bnb_map_tile_rejected_total`.

> **`extraMaps[]` field semantics** (the `BNB_CONFIG_FILE` JSON mounted via `--wrap-config`): `id`/`code` are
> the map identity and wire codes; `name`/`desc` are the select-screen strings (CP950, `name` ≤ 64 B, `desc` ≤ 256 B);
> `fileName` is the `Map/<fileName>` asset name and `themeFile` is the select-screen icon theme
> (`Theme/<themeFile>Newmap_Icon`); `rgbColor` is the select-screen color; `modeFlags`/`minPlayers`/`maxPlayers`
> follow the TW v34 stock ranges (`maxPlayers 1..10`); `fxMapIdx` is the 0-based `Fx.idx` `Map/` index
> (auto-derived at load when omitted or when `Fx.idx` is readable). **`themeType` is a client visibility
> tier, NOT the graphic theme** — the TW v34 client lists an entry only when `entry+4 == CDynamicMapMan+72`
> (the account-permission bucket, `0` for normal accounts; CA.exe `sub_50BADE`). **Keep `themeType: 0`
> for every map you want normal accounts to see** — a non-zero value makes the map invisible to normal
> accounts (this exact misconfiguration blanked the whole select-map screen in `#167`). The generated
> catalog from `export-map-catalog` emits `0` for every entry.

Uncataloged `C→S 285` extend and `C→S 286` resell fallbacks can be customized via
`economy.{uncatalogedExtendPrice,uncatalogedExtendDays,uncatalogedSellLucci}` in `BNB_CONFIG_FILE`
or `BNB_UNCATALOGED_EXTEND_PRICE` (`500`, `0` = disallow), `BNB_UNCATALOGED_EXTEND_DAYS` (`30`), and
`BNB_UNCATALOGED_SELL_LUCCI` (`100`, `0` = disallow).

Inventory row cap and per-account social/chat burst limits can be tuned via `BNB_CONFIG_FILE` (
`config.example.json`): `economy.maxInventoryItems` (`1..5000`, default `2000`; enforced atomically
across shop/package buy, gift claim, coupon redeem, gachapon, egg break, market buy, and room
exchange, while allowing net-zero single-qty ticket/hammer/1-for-1 trades and exempting market
cancel/reclaim) and
`rateLimits.{chatWindowMs,maxChatPerWindow,socialWindowMs,maxMemosPerWindow,maxInvitesPerWindow}` (
`max* = 0` disables that limiter; covers chat/bubbles/emoticons/`C→S 99`/`C→S 156` AI voice,
profile/intro/basket saves `C→S 65`/`C→S 295`/`C→S 318`, memos & guild BBS post/notice/settings
CRUD, and direct/room/guild/couple/Square-PK invites & guild applications; expired timestamps are
pruned by `pruneRateLimitTrackers`). The authenticated UDP P2P relay unconditionally requires active
IP-matched TCP sessions in the same room (resolved in O(1) via `WorldState.sessionsByAuthKey`
secondary authKey indexing rather than linear `world.sessions` scans) and sweeps
disconnected/expired peer endpoints automatically. Square water bombs (`16`/player, `256` global)
and domino chains (`8`/player, `64` global, auto-pruned after `10s` post-ignition) prevent
single-player plaza starvation, Square PK replies (`C→S 380` → `S→C 351`) normalize out-of-range
non-zero codes to `3` (`PlayWithReject`) and clear reciprocal pending challenges on mutual accept,
`C→S 5` counts only active Square floor occupants (`squareSlot >= 0`, matching `C→S 388`, `C→S 6` &
`countSquarePlayers`) regardless of origin `channelId` and rejects mid-match channel switches,
`C→S 12` resets `channelId = 0` (`stage = "select_server"`) across `channel`/`square`/`shop` and
sweeps incoming couple proposals plus orphaned outbound pending couple proposals & guild invites
(preserving outbound pending when the player remains active on another gameplay socket) (and `C→S 6`
/`37` re-auth / duplicate kicks / disconnect cleanup clear stale `pendingGuildInvite`,
`pendingPkChallenges`, `invitedRooms`, `prevRoomId`/`prevRoomKey`, plus outbound pending couple
proposals & guild invites for any replaced offline characters so cross-account re-auth can never
inherit prior private room invitations or rejoin bypass tokens), waiting battle rooms warn and
auto-transfer AFK hosts (`S→C 118` `BanChiefWarning` at `30s` + `S→C 136` transfer at `45s` once all
remote guests are ready; only state-changing `C→S 83/86/87/88/89/90/91/96`
title/map/team/char/bot/slot/kick/AI-level adjustments refresh the timer and broadcast lobby
`S→C 85`, while no-op calls still send their room ack without resetting AFK countdown (`C→S 88`
skips redundant SQLite writes on unchanged `char_id`, `C→S 91` revokes `invitedRooms` & `prevRoomId`
/`prevRoomKey` for kicked sessions, `C→S 94` returns early on empty target nicknames and resolves
live slot nicknames from session cache without N+1 DB lookups, `sweepIdleRoomHosts` self-heals
future-skewed AFK timestamps on backward NTP clock jumps, and `C→S 96` ignores occupied human
slots), `C→S 75/77/80` require a live non-Square channel (`C→S 75` normalizes unknown `gameMode` to
`0` via `VALID_GAME_MODES`; `C→S 80` also rejects Exchange channels), `C→S 85/86/97` reject
`exchange`/`chatting` rooms (`C→S 97` requires a valid owned slot), room placement masks
`charId & 0x3f` and resets slot battle counters (`kills`/`deaths`/`trapped`/`endAcked`) on
join/leave/`C→S 89`/`C→S 90` slot toggles, whitespace-only `C→S 16/20` messages do not consume chat
burst quota, `C→S 72` enforces `allowChatBurst` before SQLite fee transactions (capping broke-player
retries and `megaphoneCooldownMs=0` floods), `C→S 300` validates empty receiver / exact self-memo /
empty body before SQLite lookup (eliminating zero-quota nickname enumeration via `11` vs `13`) and
`C→S 340` fast-rejects `guildId <= 0` without DB reads, all per-character cooldown limiters (
`C→S 72/105/288/390/391`), all per-IP auth/register/dup-check helpers & `setBoundedIpWindow`, all 15
tracker maps in `pruneRateLimitTrackers`, `pruneStaleAuthTokens` / `getValidAuthToken`,
`reapOrphanRooms` / `isRoomReservedForOther` / Square reservation joins, `pruneExpiredDominoes`,
`idleTimer`, and all UDP relay `lastSeen` checks guard against backward NTP clock jumps (
`now >= lastAt` / `ts <= now` / future-skew clamp), no-op self-delegation is ignored and `2P`
sibling delegation preserves the countdown; `C→S 89` clamps AI `teamId` to `0..7` & syncs lobby
`S→C 85`, and `C→S 90` rejects `exchange` rooms & marks re-opened `practice` AI slots ready), guild
disband / officer quit / demotion / kick sweep dangling `pendingGuildInvite` records, `C→S 357`
normalizes decline reasons to `1..3` and skips detached `channelId <= 0` inviters, guild BBS posts &
notices resolve live author nicknames via `LEFT JOIN characters` (with `COALESCE` fallback for
deleted authors), character renames (`C→S 287`) propagate live across `authTokens`,
`pendingGuildInvite`, and `pendingProposals`, couple proposals (`C→S 307/308`) enforce one active
outgoing proposal per proposer and unlock displaced third-party proposers via `S→C 252(15)` on
marriage, all consumable item paths (`C→S 4/286/287/310/315/377/383`) reject equipped inventory rows
(`equip_slot !== 0xFF`) without Cash fallback and prefer unequipped copies when duplicate stacks
exist, no-op preference/profile/quest/equipment/macro/text/guild updates (
`C→S 43/65/71/73/103/277/278/279/295/339/352`) skip redundant SQLite writes (and truncated `C→S 65`
/ unchanged `C→S 295` / unknown `C→S 318` / empty-target `C→S 70/307/354` / blank `C→S 22/123/371`
speech bubbles do not consume burst quota), `C→S 113` rejects dead-slot ghost events across all
`subType`s (`0x0..0xE`) for non-hosts, duplicate deaths & dead trap flips (and throttles
`subType 0/11/14` battle consumable SQLite transactions via 2P-accurate `allowWriteBurst`),
`C→S 130` (`maybeEmitMatchStart`) ignores post-settlement map-load packets so `S→C 137` never fires
after `S→C 151`, `maybeFinishMatchReturn` requires `matchSettled === true` while match return (
`S→C 156`) clears bombs, captain state & slot battle counters, uniform `gachaPool`/`eggPool`
fallbacks (`C→S 310/315`) exclude package wrapper IDs, `C→S 2/31` auto-registration atomically
reserves per-IP `maxRegistersPerIp` quota and runs two-pass 2P verification
(existing/non-auto-register slots first, pre-insert case-insensitive duplicate check, and exact
`created: true` rollback on partial 2P failure so failing 2P logins never orphan newly created 1P
accounts, without blocking existing accounts on full IPs) and `C→S 4` Beanfun 2P registration
consumes 2 quota slots (pre-auth `C→S 4`/`35` and `C→S 29` secondary-password checks also enforce
`allowDupCheckForIp` before username/nickname SQLite lookups or valid-account Argon2id hashing to
block unthrottled enumeration & CPU-DoS, while authenticated `C→S 4` rename enforces
`allowWriteBurst` and fast-rejects 1P `mode=2` before DB/quota checks; `C→S 2/4/6/31/37` fold ASCII
`A-Z` only (`foldAsciiLower`) to match SQLite `COLLATE NOCASE` for fullwidth CP950 accounts, and
`C→S 6/37` purge orphaned `authTokens` when an account/character was deleted), `extraQuests`
supports optional server-authoritative prerequisites (`requireAdvance`, `minStep`, `minLevel`,
`minMatches`, `minWins`) enforced atomically on `C→S 44` while `C→S 43` writes are burst-capped via
`allowMemoBurst`, SQLite explicitly sets `PRAGMA synchronous = NORMAL` and exposes atomic
`tryAddMemo` (`100`, CLI `--force` override) / `tryAddGift` (`255`) / `countUnclaimedGifts` inbox
caps, `index.ts` emits structured `server.insecure_defaults` startup warnings when permissive dev
defaults are exposed off-loopback (or `BNB_OPEN_GM_COMMANDS=true`), `docker-compose.yml` enables
`read_only`, `no-new-privileges`, `cap_drop: [ALL]`, `/tmp` tmpfs, `pids_limit: 256`, and
`mem_limit: 512m`, `C→S 100` orders `S→C 129(10)` received containers by ascending slot index,
`C→S 338` strictly separates BBS (`action=1`) and notice (`action=3/4`) rows for all ranks, detached
`channelId=0` sessions (`C→S 12`, which also clears `invitedRooms` & `prevRoom*`) are excluded from
channel/lobby/room lookups, reject `C→S 70/76/307/354` invites/joins/proposals, ignore
`C→S 78/81/82/324` lobby transitions, suppress live `S→C 17` guild chat (`getGuildOnlineSessions`),
`S→C 21` GM `/notice` & `broadcastNotice`, `S→C 80` megaphone broadcasts (and skip detached
`channel` `channelId <= 0` and detached `square` `squareSlot < 0 && roomId === null`
`C→S 16/22/47/72/354` senders via unified `WorldState.isActiveGameplaySession`, without spending
quota/Lucci), `C→S 388` / `C→S 5` / Square `C→S 6` `maxUsers` checks count only active floor
occupants (`squareSlot >= 0`), `C→S 388`/`389` ignore detached `channelId <= 0` sockets (and
`C→S 389` keeps active `channel` sockets pinned to their authorized channel so stale `C→S 5`
`previousChannelId` values cannot bypass `C→S 6` `maxUsers`/level ACLs), `C→S 307`/`354` Square-busy
rejections require active `squareSlot >= 0`, `C→S 12` unifies detached-socket cleanup across
`channel`, `square`, and `shop` (`WorldState.isActiveGameplaySession` excludes `shop` sockets at
`stage === "select_server"`, suppressing `C→S 20/66/68`, `S→C 17/21/80/196/199/204/281/282/290` live
pushes and detached `C→S 16/20/22/47/70/72/307/354` sends; disconnect `cleanupSession` and `C→S 6`/
`37` cross-account re-auth and 2P duplicate-session kicks also check `findActiveGameplay` —
`closeDuplicateServiceSessions` unregisters `s` before `s.close()` so a synchronous TCP `close`
callback cannot wipe the reconnecting player's own pending proposals/invites before
`setSessionPlayers`, while `C→S 6`/`37` also include displaced 2P sibling `dupe.players` so neither
a leftover detached socket nor a displaced 2P sibling retains orphaned outbound couple proposals or
guild invites), `C→S 100` `CExchangeStage` pairs against the remote session's primary slot (
`s.session !== session`) so 2P dual-account participants never pair against their own sibling slot,
`C→S 331` / `db.searchMarket` fast-path blank queries without scanning `shopItems` / `json_each(?)`
/ `LIKE '%%'`, `C→S 277` (`clearInventoryEquipSlot(..., excludeUid)` + `updateInventoryEquip`
`AND equip_slot != ?`) skips redundant WAL mutations on unchanged equip slots while still clearing
stray duplicates, `C→S 283` empty targets and `C→S 284` blank codes skip unnecessary DB
reads/transactions (preserving `17` vs `6` precedence), `C→S 67` room detail, Square `C→S 366` /
`S→C 330`, and 10-slot `S→C 115` / `S→C 156` read live session character caches before falling back
to DB, `kickDuplicateSessions` (`C→S 2`), framing-error/dispatch-overflow drops, and `idleTimeoutMs`
sweeps unregister and call `cleanupSession` / `clearOutboundSocialPending` synchronously while
`ClientSession` also invokes a re-entrancy-safe `onClose` hook via `queueMicrotask` so self-closing
TX backpressure (`> 4 MiB`) / socket write errors release rooms, Square slots, authKey indexes, and
pending outbound invites on the next microtask without waiting for OS TCP FIN or mutating active
broadcast loops (and `flushPending()` drains queued chunks with an O(1) amortized `pendingHead` read
index instead of `Array.shift()`), `claimPendingGift` (`C→S 275` / `C→S 289`) uses an O(1)
primary-key `db.getUnclaimedGiftItemId()` lookup instead of scanning full 512-row
`getUnclaimedGifts()` batches (and truncated `C→S 275` headers clamp `count` to
`Math.floor(r.remaining / 8)` before charging `allowWriteBurst`), `C→S 128` drops dead non-host
`S→C 169` next-stage relays (keeping alive non-host relays and host wave authority intact),
`WorldState.syncCharacterCache()` returns the refreshed `CharacterRow | null` to eliminate 6
duplicate post-sync `getCharacterById()` reads (`C→S 72/100/308/332/342`), the UDP relay's on-demand
`MAX_UDP_RELAY_PEERS` eviction also reclaims revoked/disconnected peers immediately (matching the
15s timer), `db.searchGuilds` / `db.searchGuildMembers` omit `LIKE '%%'` on blank queries, and
idempotent DB `UPDATE`s (`setAccountGm`, `updateCharacterCharId`, `updateCharacterProfile`,
`updateCharacterStatusFlag`, `addCharacterExp`, `updateInventoryText`, `setCoupleRingLevel`,
`addCouplePoints`, `updateGuildSettings`, `updateGuildMark`) skip redundant WAL writes when values
are unchanged, `C→S 366` Square floor snapshot requires active `squareSlot >= 0` (matching `C→S 367`
), `resolveSquareTargetChannel` selects only non-Square/non-Exchange battle channels so `C→S 380` PK
accepts emit `S→C 351(slot, 1)` and `C→S 390`/`391` exit before charging cooldown instead of
creating battle rooms inside Square/Exchange channels, `db.getMemos(charId, limit = 255)` exposes up
to the full 255-entry `S→C 243` `u8` inbox window (`db.markMemoRead` adds `AND is_read = 0` to skip
already-read WAL writes), `db.findGuildMemberByNickname` & `findGuildRequesterByNickname` provide
exact-first guild-scoped ASCII `COLLATE NOCASE` resolution across `approveGuildRequest`,
`rejectGuildRequest`, `transferGuildMaster`, `setGuildMemberGrade`, `removeGuildMember`, and live
`C→S 339` `action=0..3` (safe on legacy `BINARY` schemas including cross-guild mixed-case collisions
while keeping CP950 fullwidth nicknames distinct; `C→S 357` emits live post-rename target nicknames
in `S→C 315`), `C→S 338 action=4` checks `allowMemoBurst` before `getGuildPostById` (after
empty-edit short-circuit) and skips redundant `UPDATE`s on identical notice edits, `C→S 352` returns
`S→C 312(0)` if the guild was concurrently disbanded, `C→S 134` brick & match settlement rewards
saturate cleanly at `MAX_U32`, `C→S 70`/`76`/`307` reject detached Square sockets (`C→S 12`/`389`),
`C→S 20`/`66`/`68` & guild member lists treat sole detached Square/Shop sockets as offline,
`S→C 196` cross-player coupon inventory pushes (`C→S 284`, still pushing to open Shop sockets),
`S→C 246` memo notifies and `S→C 298(1)`/`S→C 316` guild approval/kick/disband pushes, route couple
pushes (`S→C 252`/`254`), `C→S 357` decline replies (`S→C 315`), guild member online indicators (
`S→C 296`/`297`/`302`), and `C→S 66` `/userinfo` through `WorldState.findActiveGameplay` (falling
back to open `shop`/`square` sockets, else offline), fast-reject detached `C→S 307` proposals before
SQLite/quota, resolve `C→S 354` guild invites by exact `targetChar.id` and prefer exact match before
ASCII-only `foldAsciiLower` fallback in `findOnlineByNicknameOnService`/`resolveSessionPlayerByNick`
/`handleDelegateHost` (blocking offline/cross-service fullwidth CP950 hijacks on `C→S 20` whisper,
`C→S 21` room password-bypass invite, `C→S 70` direct invite, `C→S 94` delegate, and 2P memo/guild
lookups), preserve raw case into `searchMarket` (`C→S 331` so SQLite ASCII-only `LOWER()` finds
fullwidth uppercase sellers distinctly) and ASCII-only `a-z → A-Z` folding in
`adminCli create-coupon`, plus exact equality in `C→S 307`/`354` pre-checks and legacy
`C→S 338 action=1` post deletion (preventing distinct-case fullwidth CP950/Unicode & legacy `BINARY`
nickname hijacks under SQLite's ASCII-only `COLLATE NOCASE`), fall back `C→S 20` whispers and
`C→S 68` `/find` lookups to open Square/Shop sockets (else offline `S→C 23(0)`/`S→C 74(0)`; blank
`C→S 66/68` skip SQLite), and defer live `S→C 204` gift pushes to open Shop sockets, legacy `C→S 6`
auth on the Shop TCP service sets `stage = "shop"`, coupon lookup/redemption/deletion match
case-insensitively (`COLLATE NOCASE`), `C→S 389` restores `session.channelId`/`channelType` before
sending the lobby room list, leaving Square detaches in-flight bomb ownership so recycled slots are
never falsely throttled, active matches block mid-battle room/Shop/Market/Channel/return transitions
(`C→S 5/75/76/77/80/81/319/326`), room & direct invites (`C→S 21`, `C→S 70` `kind ∉ {1,2}` →
`S→C 76(8)` `AskExBusy` for both sender and target), non-host `C→S 114/127/155` script/NPC spawns,
non-host `C→S 128/131/138` Mode `14` wave/RNG-seed/NPC kill score & reset spoofing, non-host
alive/single-life `C→S 145` respawn bubble-escape exploits, dead-player / invalid-slot ghost actions
(`C→S 108/109(unknown-bomb)/110/111/116/121/122/124/126/129/135/138/139/140/143/147/154/156/159`),
duplicate `C→S 100` exchange confirms (`action=4`), and all post-settlement gameplay relays (
`C→S 135/138/159`), Mode `2` (`CBulaComponent`) tracks painted/captured tiles (`C→S 139/140`) for
timeout scoring, Mode `4` (`CRabbitCatchComponent`) deduplicates `C→S 120 subType=0`
catches/expirations (up to `512`/round, anti-spoof slot ownership), broadcasts byte-exact `S→C 158`
(`slotIdx, playerScore, 1, teamId, min(99, teamScore)`), and settles strict team rabbit-catch
leaders on timeout, Mode `1` (`CKartComponent`) & Mode `10` (`CSurvivalComponent`) enable non-host
respawn (`C→S 145` → `S→C 155` with death count) and timeout kill-lead scoring, Mode `13` (
`CTimebombComponent`) tracks the active alive bomb carrier (`C→S 147 subType=3`, cleared on carrier
death/reset) so final timeout detonation awards the win when only one opposing team survives without
the bomb, Modes `3` (`CEvent2004Component`), `11` (`CHedgehogComponent`), and `16` (
`CAIBattleComponent`) settle multi-team timeouts by strict surviving-slot count (tie-broken by
strict team kill lead, else draw), optional `welcomeCoupon.{code,itemId,quantity,days,maxUses}` in
`BNB_CONFIG_FILE` customizes the startup coupon seeded when `seedWelcomeCoupon=true` (default
`WELCOME2026`, `1001×10`, permanent, `10_000` uses), `/metrics` exposes
`bnb_udp_packets_relayed_total`, `bnb_udp_packets_dropped_total`, `bnb_query_rate_limited_total`,
`bnb_chat_rate_limited_total`, `bnb_memo_rate_limited_total`, `bnb_invite_rate_limited_total`,
`bnb_auth_rate_limited_total`, `bnb_coupon_rate_limited_total`, `bnb_qmark_rate_limited_total`,
`bnb_megaphone_rate_limited_total`, `bnb_report_rate_limited_total`,
`bnb_square_room_rate_limited_total`, `bnb_write_rate_limited_total`,
`bnb_square_action_rate_limited_total`, `bnb_room_action_rate_limited_total`, and
`bnb_battle_action_rate_limited_total` operational counters (27 counters total), `CExchangeStage` (
`C→S 100 action=3` resolves offers via indexed `db.listUnequippedInventoryByItemId()` + PK
`getInventoryItem()` instead of 5,000-row full inventory scans, and `action=4`) deletes all offered
rows from both participants before stacking received grants so mutual swaps of the same permanent
consumable never lose items, `C→S 286` resell computes BigInt-exact proportional payouts across
merged permanent consumable stacks (rejecting `>MAX_U32` overflow without deleting items), `S→C 205`
(`C→S 284`) and `S→C 255` (`C→S 310`) report exact granted delta quantities on stack merge,
`C→S 6(re-auth)/9/10/12(idle)/37(re-auth)/43(lookup)/47(uncached)/64/66/67/68/76(miss,pwd)/77/78(lobby-idle)/79/81(fallback)/82(repeat)/151/258/272/279(empty)/280/281/282/285(empty-maplist)/288(gift-list)/292/293/298/299/300(lookup)/301/305/306/314/316/317/318(list)/319/321/326/327/335/340(lookup)/349/350/353/354(lookup)/356/366/367/388/389/393`
client queries/syncs enforce `allowQueryBurst` (62 guarded handler sites total, covering 100% of
`sendFullInventory`, `sendRoomListPage`, and `.smartStream` client entry points; `C→S 0` version
sync is restricted to once per TCP connection via `session.versionSynced` blocking repeated ~83 KB
`.ssd` amplification; `C→S 2/31` and `C→S 29` record `loginFailuresByIp` on banned-account and
duplicate 1P==2P rejections after Argon2id verification to stop banned-credential CPU DoS; `C→S 5`
short-circuits unauthenticated/invalid requests before session/DB scans; `C→S 9/10` are removed from
`PRE_AUTH_OPCODES` and require authentication alongside `C→S 12`, `C→S 285` empty map-list,
`C→S 298/305`, and strict-`playerIdx` `C→S 335`; real `C→S 12`/`C→S 78` exits, unpassworded/invited
`C→S 76` joins, initial `C→S 6/37` auth, internal post-purchase `S→C 199` pushes, and `C→S 288`
QMark roulette remain decoupled), `rateLimits.{writeWindowMs,maxWritesPerWindow}` (default
`10_000 ms` / `60`, `0` = unlimited) guards all 42 SQLite-mutating
economy/market/shop/guild/couple/profile/exchange/report/battle-item/qmark/slash handler sites (
`C→S 4(rename)/44/71/73/88/100/103/105/113(item)/273/274/275/277(dirty)/278/279(dirty)/283/285/286/287/288(qmark)/289/291/302/303/308/309/310/315/329/330/332/333/338/339/341/342/355/364/377/383`
) via `allowWriteBurst` (leaving read-only no-ops and empty `C→S 277` shop exits unblocked,
incrementing `bnb_write_rate_limited_total`),
`economy.{maxActiveMarketListings,maxGuildPosts,maxGuildRequestsPerGuild,maxGuildRequestsPerChar,maxBasketItems}`
(defaults `50 / 200 / 200 / 10 / 64`) externalize the per-seller active market listing cap, guild
board/request caps, and basket size cap, `rateLimits.maxPasswordChangesPerWindow` (default `5` per
`loginWindowMs`, `0` = unlimited) guards format-valid `C→S 36` password changes against Argon2id
CPU-DoS floods (incrementing `bnb_auth_rate_limited_total`), `rateLimits.maxUdpPacketsPerSec`
(default `300` PPS per `authKey`, `0` = unlimited) caps inbound UDP P2P relay bursts in O(1)
directly on `RelayPeer` (incrementing `bnb_udp_packets_dropped_total`),
`rateLimits.maxUdpProbePacketsPerSec` (default `60` PPS per source IP, `0` = unlimited) throttles
`03 00 05 a6` login probes, and
`rateLimits.{maxUdpRelayPeers (8192), udpRelayPeerTtlMs (60s), udpRelayPeerSweepIntervalMs (15s), maxUdpProbeIpTrackers (16384), udpProbeSweepIntervalMs (15s, 0 = disable)}`
externalize the relay peer-table capacity / idle TTL / sweep cadence and the probe per-IP tracker
capacity + probe window-sweeper cadence (capacity gauges `bnb_udp_relay_peers` / `bnb_udp_probe_tracked_ips`; malformed probe
datagrams increment `bnb_udp_probe_malformed_total`; the probe only replies to exactly `u16_BE(5)`
 payloads), `db.getEquippedInventory()` /
`db.listUnequippedInventoryByItemId()` / `db.countGuildRequests()` / `db.createGuildNameLookup()`
avoid full inventory/join-request scans and N+1 guild-name lookups on hot snapshot/exchange paths
(and `buildSetPlayerOnPreparePacket` is null-safe for deleted mid-room characters — zero
`world.db.*(...)!` assertions in `server/src/` — sharing `db.createGuildNameLookup()` across
room-join & `C→S 151` resync loops), `getClaimableMarketLucci()` / `claimMarketProceeds()` /
`getGuildMemberIds()` / `reclaimExpiredMarketListings(..., maxBatches)` use bounded overflow-safe
cursor pagination (BigInt chunked `SUM` capped past `MAX_U32` with SQL-side `price = price - ?`
subtraction prevents both `INT64_MAX` SQLite overflow and float64 loss; `runMaintenance` and
`reclaim-expired-market` drain up to 10×1,000 rows while inline market handlers stay capped at
1×1,000), and `setCouponExpiry()` / `create-coupon` enforce `COLLATE NOCASE` consistency, offline
`adminCli` honors `--db > BNB_DB_PATH > BNB_CONFIG_FILE server.dbPath > default` precedence,
respects `economy.stackConsumables` (`give-item`, `cancel-market`, `reclaim-expired-market`,
`run-maintenance` via `buildStackableItemIds`) and `economy.maxMemosPerChar` (`send-memo`), caches
guild names via `db.createGuildNameLookup()` in `list-users`, and searches player reports (
`list-reports` / `db.listReports`) with ASCII-only `COLLATE NOCASE` across both live renamed and
historical snapshot nicknames (while keeping fullwidth CP950 nicknames distinct), all explicit-
`playerIdx` mutating/basket handlers (`C→S 65/72/103/275/278/279/295/315/317/318/332`, plus
`C→S 287/307/308/309`) reject out-of-range `playerIdx` instead of falling back to `1P` (charging
`target.account.id` burst quota on 2P `C→S 43`/`318`, while preserving normalized `replyIdx = 0` on
`C→S 43/44/277`), collision-safe 2P exact-`uid` item resolution covers `C→S 274` delete, `C→S 285`
extend (charging the owning account/character), `C→S 286` resell (crediting & announcing
`owner.nickname`), and `C→S 329` market list (completing end-to-end 2P UserMarket list/cancel/claim
without ever crossing from `1P` onto `2P` on ambiguous catalog `item_id`s or `CA.exe` UI slot
indices), `BNB_CONFIG_FILE` also accepts an optional strictly whitelisted `server` object (`34` non-secret
 runtime/network/policy/timer/
observability fields with
`overrides > BNB_* env > JSON server.* > defaults` precedence, automatic `channels[].port` /
`loginUdpPort` inheritance, strict rejection of `metricsToken` secrets and `configFile` recursion,
JSON-formatted invalid-env warnings when `BNB_LOG_FORMAT=json`, and automatic `envShadowed` /
`config.server_keys_shadowed` diagnostics whenever non-empty `BNB_*` env vars — such as the
production-safe defaults baked into `Dockerfile` / `docker-compose.yml` — override keys in
`server.*`), exiting `CShopStageNew` via `C→S 277 (saveMode=1, isShop=1)` emits
`S→C 100 (u16 targetStage)` (`12` battle, `16` chatting, `17` exchange, `18` practice, `11`
lobby/square) so real `CA.exe` returns cleanly via `C→S 81`, per-IP sliding-window limiters enforce
a hard ceiling (`MAX_IP_RATE_TRACKERS = 16,384`) against IP rotation floods, per-account
sliding-window limiters and per-character cooldown maps (`lastQmarkByCharId`, `dailyQmarkByCharId`,
`lastMegaphoneByCharId`, `lastReportByCharId`, `lastSquareRoomByCharId`, `couponAttemptsByAccount`,
`chatAttemptsByAccount`, `memoAttemptsByAccount`, `inviteAttemptsByAccount`,
`queryAttemptsByAccount`, `passwordChangeAttemptsByAccount`, `writeAttemptsByAccount`) enforce
`MAX_ACCOUNT_RATE_TRACKERS = 16,384`, heavy paginated SQLite list/search endpoints (`C→S 328/331`
market browse/search and `C→S 336/337/343/344/345/346/347/348` guild
list/search/members/board/notices/requests) are burst-limited via
`rateLimits.{queryWindowMs,maxQueriesPerWindow}` (default `10_000 ms` / `120`, `0` disables),
`economy.stackConsumables` (default `false` to preserve distinct row `uid`s) enables opt-in stacking
of permanent unequipped empty-`custom_text` consumables (`category === 1`, capped at `MAX_U32` per
row with exact net-new slot accounting across shop/package buys, gift claims, coupon redemptions,
gachapon, egg breaks, market buy/cancel/reclaim/maintenance, and room exchange),
`economy.guildInitialMemberLimit` (`1..500`, `<= guildMaxMemberLimit`, default `50`) configures
newly created guild capacity, `economy.maxBrickRewardsPerRound` (`0..512`, default `40`) configures
per-round `C→S 134` Lucci brick reward caps, `economy.maxRoomsPerChannel` (`1..255`, default `255`),
`economy.maxMemosPerChar` (`1..10_000`, default `100`), `economy.maxUnclaimedGiftsPerChar` (`1..255`
, default `255`), `economy.gmMaxGrantAmount` (`0..MAX_U32`, default `9_999_999`), and
`economy.{hostIdleWarnMs,hostIdleTransferGraceMs}` (default `30_000 ms` / `15_000 ms`;
`hostIdleWarnMs = 0` disables AFK host transfer) externalize room/inbox/GM/AFK caps, lazy market
expiry reclaims (`browseMarket` / `searchMarket` / `createMarketListing` /
`getSellerActiveListingIds`) forward `stackableItemIds` for consistent stacking, 2P Cash item
extensions (`C→S 285` by exact `uid`) emit `S→C 199` carrying the owning `2P` account's updated Cash
balance instead of `1P`'s, and match settlement records configurable `characters.points` (
`settlement.{winPoints,drawPoints,losePoints}`, default `3/1/0`), same-team `couples.points` (
`settlement.{coupleWinPoints,coupleDrawPoints,coupleLosePoints}`, default `20/10/5`, with monotonic
`ring_level` `1..6` progression governed by strictly ascending `settlement.coupleRingThresholds`,
default `[100,300,700,1500,3000]`), Mode `14` StageClear score weights (
`settlement.{stageClearKillScore,stageClearNpcScore,stageClearWaveScore}`, default `100/100/500`),
live nickname `LEFT JOIN` resolution with historical `COALESCE` snapshot fallback across
`gifts.sender_char_id`, `memos.from_char_id`, and `reports.target_char_id` (searchable by either
live or snapshot nickname, with idempotent legacy `ALTER TABLE` upgrades), and live cross-service
`S→C 199` Cash / `S→C 281` Lucci / `S→C 282` market balance sync across all balance-changing flows,
chatting-room display updates (`C→S 99` → `S→C 123`, `CChattingStage::sub_4D533A`) filter OOB
`itemId === 0` unequip `subSlot` indices (`category 10/12`: `0..8`, blocking `sub_4B9583` vtable
call; `category 19`: `0..11`, blocking `sub_44587A` heap overwrite), `C→S 75/91/93` enforce
`allowRoomAction` sliding-window limits alongside all sibling room mutators,
`economy.freeRescuesPerRound` governs room placement (`placeSessionIntoRoom`), departure (
`leaveCurrentRoom`), and match start (`handleStartGame`), `S→C 256` (`sendLobbySelfInfo`) sanitizes
`char_id` via `sanitizeTwV34CharId(..., true, 0)` matching `S→C 19`, `C→S 370` (
`handleSquarePickItem`) rejects `itemId >= 116` unconditionally even without `square01` map grid
assets, `C→S 288` (`handleListGifts`) enforces `allowQueryBurst` prior to SQLite
`countUnclaimedGifts` when `qmarkLucciReward <= 0`, GM `/lucci`, `/cash`, and `/notice` emit usage
hints on empty arguments, `S→C 115` (`handleStartGame`, `sub_5015A8`) emits the exact 9-byte active
human/AI slot table (
`slotIdx, spawnPointIdx % mapSpawnCount, resolvedCharId [Random 12 -> 0..10], teamId & 7, 0, -1`)
while omitting empty slots so `CPrepareStage::sub_4F951C` / `CPrepareStagePractice::sub_4F794B`
launch cleanly without kicking players back to lobby, `S→C 342` (`broadcastSquareItemDrops`,
`sub_5F09D7`) filters `itemId < 116` / `itemObjId < 250` / `square01` tile bounds and caps batches
to `sub_527F92(map)` (`49`), fixed TW v34 `CItemAttr` (`< 116`) & `CItemBoxMan` (`< 250`) bounds on
battle opcodes (`C→S 111/113:4/126/132/134/135/140/143`) are enforced unconditionally even when
`strictMapTileValidation` is off, and `C→S 283` (`S→C 238`) / `C→S 307` (`S→C 253`) cap & sanitize
echoed `targetName` strings to `64` chars, Square water-bomb sequence object IDs (`C→S 369` →
`S→C 340`/`339`) wrap strictly within `1..0xFFFE` (avoiding `0xFFFF` `-1` sentinel in `sub_50DFBD`/
`sub_50D813` and `0`), Square PK (`C→S 380`) & shortcut (`C→S 390`/`391`) room allocation computes
`maxPlayers` from configured `economy.squarePkMapId` instead of hardcoded map `1`, Battle (`C→S 111`
→ `S→C 144`, `sub_519D37`) & Square (`C→S 370` → `S→C 341`, `sub_5E98A9`) item pickups append
default `(coinMult=1, bonusFlag=0, bonusVal=0)` for official TW v34 `ItemAttr` type `97`/`99` coin
indices (`37..47`, `50..54`) when omitted/zeroed (preventing `CReceivedPacketBase` stream underflow
& spurious `CGOXTimes` popups), live `CGameStage` bomber relays (`C→S 111/122/126/129/139/140/143`)
enforce `slot < 8` (`sub_50CF08() === 8` even on 10-slot channels, with the actor checks on
`C→S 122/124/129` now reflecting their own wire layouts) to prevent unguarded `sub_50D35D` NULL
dereferences & `CBulaComponent` score-table OOB, and `S→C 221` (`C→S 293`, `sub_58D3EB`) sanitizes
`char_id` via `sanitizeTwV34CharId(..., false, 0)`.

## Known integration boundaries (latest cross-check)

See [the Phase 166–168 audit inventory](../docs/SERVER_AUDIT.md) for 21 tracked review groups,
evidence, fixed defects, protocol constants and remaining integration/trust boundaries. Opcode
dispatch coverage does not imply full feature implementation.

Phase 166 fixes Crash Dump uploads (`C→S 8`) incorrectly revoking handoff tokens, rejects truncated
flagged battle throws (`C→S 107`) before creating objects, and rate-limits gift COUNT/list queries
even with QMark enabled (`C→S 288`) without blocking QMark's independent reward quotas.

The latest ID-lifecycle audit also keeps live battle bomb `serverBombId`s unique across the
`1..0xFFFE` wrap (`C→S 107 → S→C 140`), and skips Square `u32` bomb IDs whose derived `u16 seqObjId`
is still live (`C→S 369 → S→C 340/339`). Square's maximum 256 concurrent bombs bounds this collision
scan; expired bombs release their IDs for reuse.

- `C→S 281 → S→C 202` is a **zero-status billing probe**, not an integrated cash-payment processor.
  `BNB_CHARGE_URL` only advertises a URL to the client; it does not process payments or grant Cash.
  Integrating a payment gateway requires provider credentials, a verified callback contract and a
  reconciliation policy; do not interpret a successful network reply as a successful charge.
- `C→S 159 → S→C 279` relays the AI-battle special-item notification for a valid instantiated bomber
  but currently supplies zero item ID/quantity/duration and an empty name. This is **not an awarded
  inventory item**. A real reward requires a defined prize source plus an atomic inventory
  transaction; client-supplied reward fields must not be trusted. Slots `8..9` on ten-slot channels
  are rejected for both this relay and `C→S 156 → S→C 272`, because `CGameStage` has only eight
  instantiated bomber pointers (`sub_50D35D`).
- The test suite exercises a byte-accurate **simulated client**, not the original Windows binary. An
  end-to-end live `CA.exe` launch still depends on the proprietary client resources and startup checks
  listed below and has not been verified here. The existing disabled/non-TW diagnostic opcodes
  intentionally remain silent; a simulated packet test cannot establish support for disabled client
  features.

Phase 167 additionally validates the acting bomber and motion kind on `C→S 108` kick/throw
(including 2P and host-controlled AI), rejects partial Square throw tails (`C→S 369`) before
allocating IDs/timers, and enforces the stock 15-column battle item-drop batch limit (`S→C 172`)
even without optional collision grids. Phase 167 regression: **211 pass / 0 fail / 47,447
assertions** on Bun 1.4.5; this is not original Windows-client validation.

Phase 168 makes the four-direction limit unconditional on `C→S 121` darts and validates local actor
ownership/aliveness plus direction `0..3` on `C→S 135` sliding objects. Both are client vector-table
bounds, not optional collision policy. Phase 168 regression: **213 pass / 0 fail / 47,688
assertions** on Bun 1.4.5. Phase 169 corrects ground effects `C→S 122 → S→C 149` and tile kicks
`C→S 124 → S→C 157`, and stops mapping race checkpoint reports `C→S 129` to tile kicks. Phase 169
regression: **214 pass / 0 fail / 47,833 assertions**. Authoritative race progress and ground-state
validation remain unimplemented; simulated tests are not real Windows client validation.

## Real Windows `CA.exe` Launch Prerequisites

Before launching the original TW v34 `CA.exe` against this server on Windows (keeping original repo
files untouched — copy the client directory or run in an isolated folder):

1. **Extract `Fx.idd.zip`**: `Fx.idd` (`113,797,734` B) is archived inside `Fx.idd.zip` and must be
   unzipped beside `Fx.idx` / `CA.exe` so maps (`Map/*`), themes (`Theme/*`), and audio (`MP3/*`) load.
2. **Server endpoint (`multisvr.ssd`)**: Replace the client copy's `multisvr.ssd` with one pointing at
   your server — generate it via
   `bun run make-multisvr -- --host <ip> --port <port> --out data/multisvr.local.ssd`, then copy the
   output to the client folder (the file is tracked in-repo — 25 B; the Docker image additionally
   generates its own equivalent at build time).
3. **Anti-cheat / launcher binaries**: `CA.exe` probes `HackShield\EhSvc.dll` (`CFxApp::sub_62A364`),
   `GameGuard.des`, and `NMCOSrv.exe` / `nmco3.dll` during startup; this repository does not include a
   `HackShield/` folder, so launching unmodified `CA.exe` outside its original Beanfun/Nexon TW
   environment requires addressing those client-side startup checks separately.
4. **GM commands**: Privileged slash commands (`/lucci`, `/cash`, `/notice`, `/kick`, `/ban`, `/unban`,
   `/give`, `/who`, `/help` via `C→S 364`) are locked to accounts with `is_gm = 1` by default — run
   `bun run admin -- set-gm <username> 1` (or set `BNB_OPEN_GM_COMMANDS=true` in local dev only).
5. **Docker `./data` permissions**: The container runs as non-root `bun` (UID 1000). When mounting
   `./data:/app/data`, ensure the host directory is writable by UID 1000 (
   `mkdir -p data && chown 1000:1000 data`). The server additionally tightens the SQLite file and its
   `-wal`/`-shm` sidecars to owner-only (`0600`) at open time (`chmod` is best-effort; Windows only
   maps the read-only bit).

### Live-Connect Smoke Checklist (Windows `CA.exe`)

1. **Pre-flight config check**: `bun run admin -- check-config config.example.json` (or your
   `BNB_CONFIG_FILE`) exits `0` with zero validation errors; confirm `BNB_PUBLIC_IP` equals the
   LAN/loopback IP visible from the Windows host.
2. **Ports open & live smoke probe**: Ensure TCP `3838` (Login), `3840` (Channel), `3841` (Shop),
   `3842` (Square) — or your customized `.env` ports — plus UDP `3839` (login probe, `loginPort + 1`)
   and `3850` (P2P relay) are open, then run `bun run smoke -- --host <server-ip>` (supports
   `--metrics-port`, `--metrics-token`, `--timeout-ms`; note `--metrics-token` is visible in the
   process list/shell history, so prefer the `BNB_METRICS_TOKEN` env var on shared/production hosts) to
   verify the UDP probe, Mode-0 `ver=34` Connect handshakes across all 4 TCP services, `C→S 0` `.ssd`
   hot-sync (`[192,2,1,51]`), and optional `/health` + `/metrics`.
3. **Login → Channel → Lobby**: Register or sign in (`C→S 2`), pick a channel, confirm top-3 podium (
   `C→S 299` → `S→C 240`, `<=3` cards), self card refresh (`C→S 314` → `S→C 256`), and memo list.
4. **Room & Match settlement**: Create a room, verify 2-player start (`S→C 115` → `S→C 137`), bomb/UDP
   relay sync, settlement (`S→C 151` — Standard plus Survival `10`, Captain `12`, StageClear `14`, and
   draw fallback), and automatic return to waiting room (`S→C 185` → `C→S 146` → `S→C 156`).
5. **Shop, 1P/2P Gifts & Market**: Open Shop (`C→S 319` → `S→C 261`), verify catalog (`S→C 64`) &
   balance (`S→C 199`), open MyPage (`C→S 298/305` → `S→C 224` with sanitized `chargeUrl`), send `>=3`
   gifts to 1P and 1 online gift to 2P (`S→C 204` nested `localPlayerCnt` `1|2` → `C→S 275`), spin
   gachapon / basket (`C→S 315..318`), and list/buy on UserMarket (`C→S 328..333`).
6. **Square & Guild**: Enter Square (`C→S 388` → `S→C 373`), confirm movement/chat and return (
   `C→S 389`); verify guild create/join/mark (`C→S 377` → `S→C 353`).
7. **Toolchain note**: `server/package.json` uses `typescript 7.1.1-rc` (checked
   `npm view typescript dist-tags`: `latest` is `7.0.2`, `rc` is `7.1.1-rc`; no newer stable `7.1.x`
   exists yet).

Phase 170 applies the same Bula sub-tile-to-parent conversion with or without map assets, using
stock `26×45` sub-tile bounds when no grid is available. This fixes inconsistent relay and scoring
coordinates. **Timeout settlement is exact**, not an approximation: the server per-team parent-tile
counts are precisely the client's `this[54+team]` quantities (each painted parent tile is recorded
once per team, flips overwrite), and the strict-leader check matches the client's `sub_53303E`
leader election (ties → draw); the per-slot weighted score (`this[292+slot]`) and the CAreaIndicator
elimination flags are client-local render-only values with no wire or win/loss decision (audit item
23; `docs/packets/03 §140`). Custom maps without assets use the stock conservative fallback.

Phase 171 rejects incomplete `C→S 134` fixed headers and odd coordinate tails without inventing a
brick or reward. It also validates declared paint/capture counts and the complete `C→S 140` object
section before changing Bula state or emitting packets. This does not implement authoritative brick
provenance or full Bula scoring.

Phases 172–173 bound capture-item and brick coordinates even without collision assets and correct
`S→C 173/182` item-type/box-ID order. Box IDs wrap within `1..249` and **`activeItemBoxIds` live-ID
tracking prevents reuse while an item is on the ground** (Phase 175; same mechanism for Lucci brick
pickups). Full server-authoritative collision/replay validation — i.e. server-side simulation of the
host-authoritative position physics — remains out of scope by architecture (audit items 26–28), not
for lack of bounds checks.

Phase 174 validates throw direction `0..3` on battle `C→S 107` and the optional Square `C→S 369`
extension before any bomb ID or timer allocation; both paths feed the client’s unchecked bomb
direction table. The stock Square sender does not emit the extension.
