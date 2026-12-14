<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §H（重新驗證）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §H（重新驗證）。本文「本文件」
> 皆指原文（即該索引檔）。

## H. 重新驗證（本次完執後逐項確認）

> 原為單行多欄表格（含 10 KB 級儲存格），逐項改以小節＋定義列表呈現。

### TS 編譯

- **方法**：安裝 `typescript@7.1.1-rc` + `@types/bun@1.4.5`（`--no-save`），`./node_modules/.bin/tsc --noEmit`
- **結果**：**0 errors**

### opcode 雙向覆蓋

- **方法**：Python regex 重放 `protocol_inventory.test.ts` 邏輯
- **結果**：**docs = router = 235**；`119` 在文件列 ✓

### 靜默 NO-OP 分支

- **方法**：全 `case` 掃描（含群組 fallthrough；2026-12-10 以分組感知 parser 重驗：235 case＝202 具 handler
  group＋33 靜默（含 `C→S 324`，已補 `router.ts` 註解））
- **結果**：**33 個，全有註解/文件**

### S→C 發送 opcode 文件覆蓋

- **方法**：`withOpcode(N)` 唯一字面值 189（含 smokeProbe `withOpcode(0, 2)`）＋ 11 變數呼叫點（`login.ts`
  syncTable `192/2/1/51`、`social.ts` replyOpcode `301/302`、`square.ts` sendDominoError `344/345`、`session.ts`
  sendEmpty `48/70/316`）→ S→C 實送 **199**；對照 docs/05..07（表格列 + `N..M` 範圍 + `A, B`／逗號群組 + §1.2
  第二格 + 行內引用，共 **331** 個已文件化 S→C）
- **結果**：**199/199（S→C 實送）皆有文件列**；唯一未出現在 S→C 文件者為 opcode `0`（smokeProbe C→S 探針，非 S→C 流程）

### S→C 覆蓋數 對帳

- **方法**：可重現抽取法（2026-12-10 重算）：(a) 表格列／標題首格（含 `N..M` 範圍、`A, B` 群組、逗號群組，
  扣除 §1.2 序號欄 `3` 假陽性）= **322**；(b) §1.2 第二格（opcode 欄）中未被 (a) 涵蓋者（`51, 67`；`192, 2, 1`
  已含）→ **324**；(c) 行內段落 7 個（`128, 131, 133, 162, 163, 164, 178`）→ **331**。`1..381 = 331 + 50`（50 = `00_INDEX`
  未使用空號 54 − 4 相容 ack `35/36/37/197`）；`emitted ∩ unused-54 = {35,36,37,197}`；無遺漏無交疊
- **結果**：✓ 對帳完成

### S→C 已發送 vs 文件

- **方法**：精確前提：`withOpcode` 唯一字面值 189（含 smokeProbe 探針 `withOpcode(0, 2)` = C→S）＋ 11
  變數呼叫點 → S→C 實送 **199**；`199 ∩ documented(331) = 199`、`emitted − documented = ∅`、`documented − emitted = 132`
  （全數為文件化、客戶端有 dispatch 但伺服器刻意不送之 opcode；CN-only／KR-only／TW 停用旗標／金流・SSO
  依賴／客戶端本地流程，見 §B）；`00_INDEX` 空號 54 = 50（未逐列規格·零 dispatch·未送）+ 4（compat ack `35/36/37/197`
  ，文件化且實送）
- **結果**：✓ 精確計數（Phase 177 的 106、Phase 178 初版的 136／188 皆為抽取法低估，已更正；`withOpcode`
  變數呼叫點此前未計入）

### Markdown 表格

- **方法**：repo-wide pipe 審計（block-modal 列一致性）
- **結果**：**0 偏差**

### 禁用語彙

- **方法**：TODO/FIXME/HACK/placeholder/stub/`as any`/`@ts-ignore`/`eslint-disable`
- **結果**：**0**

### 憑證/金鑰/密碼寫死

- **方法**：private key、api key、client_secret、token 全文掃描
- **結果**：**0**

### `console.log`

- **方法**：僅 `index.ts`／`tools/*`／`util/logger.ts`
- **結果**：✓

### 環境變數

- **方法**：`BNB_*` 全數與 README 對照
- **結果**：✓ 全覆蓋

### metrics 安全預設

- **方法**：`-1` 停用、`127.0.0.1`、非迴圈 + 無 token 啟動警告；**`#86` 起**：設 `BNB_METRICS_TOKEN` 時匿名 `/health`
  ／`/healthz` 僅回 `{status, protocolVersion}`，營運明細需 Bearer（未設 token 時行為不變）
- **結果**：✓

### metrics 指標總數

- **方法**：`# TYPE bnb_*` 行數（world.ts）
- **結果**：**43**（32 counters + 11 gauges；`#80` 新增 `bnb_udp_probe_replies_total`／`bnb_udp_probe_throttled_total`；`#81`
   新增 `bnb_udp_socket_errors_total`；`#82`（2026-12-11）覆核仍為 **40**——無新增計數器，relay 尾端無效位元組計入既有 `udpPacketsDropped`；`#83`（2026-12-11）
  覆核仍為 **40**；`#84`（2026-12-11）覆核仍為 **40**；`#85`（2026-12-11）覆核 → **43**（新增 `bnb_udp_probe_malformed_total`
   counter＋`bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips` 2 gauges；counter 31→32、gauges 9→11））；`09` 歷史段落所稱「24 項維運計數器」為
   Phase 163/164 當時值（此後新增 `write/square_action/room_action/battle_action` 4 項 limiter 計數器＋`map_tile_*` 2 項），屬歷史紀錄、非現行值

### env 變數 vs README 表

- **方法**：`src/` runtime `BNB_*` 讀取 51 項 vs README env 表（50 列含 `BNB_PUBLIC_IP` 列兼記 `BNB_PUBLIC_HOST`）；**`#86`（2026-12-11）
  ：+`BNB_ORPHAN_REAP_INTERVAL_MS` → 52 = 52，`.env.example` 全數存在、0 缺失 0 多餘**
- **結果**：**完全一致（51 = 51；`#86` 後 52 = 52）**；逐項 grep `nonEmptyEnv/parse*Env/process.env` 實測；僅 3
   個 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` 為 TS 常數非環境變數

### `ALLOWED_SERVER_KEYS`

- **方法**：`externalConfig.ts` Set 展開計數
- **結果**：**33 項**（與 README 一致；文件 32 → 已更正）；**`#86`（2026-12-11）：+`orphanReapIntervalMs` →
  **34 項**（README／`config.example.json` `_comment`／`findShadowedServerConfigKeys`／`SERVER_KEY_TO_ENV` 同步）

### `config.example.json` 全鍵對稱

- **方法**：`ALLOWED_ECONOMY_KEYS`／`ALLOWED_SETTLEMENT_KEYS`／`ALLOWED_RATE_LIMIT_KEYS` 展開 × `config.example.json`
  鍵逐一比對
- **結果**：**economy 39/39（**#78 更正：aiBattleReward 使現行為 40/40**）、settlement 19/19、rateLimits **35/35**（#79 新增
  `maxUdpProbePacketsPerSec`；`#85` 新增
  `maxUdpRelayPeers`／`udpRelayPeerTtlMs`／`udpRelayPeerSweepIntervalMs`／`maxUdpProbeIpTrackers`；
  **`#152` 新增 `udpProbeSweepIntervalMs`**）完全對稱**（`09` 歷史段落所稱 `economy(35)/rateLimits(23)` 為 P
  hase 155 當時值，屬歷史紀錄）；`check-config` 亦驗證此對稱

### Router `case` 標籤

- **方法**：regex 抽取（`case \d+:`）
- **結果**：**235 unique，0 重複**

### Bula 計分等價性

- **方法**：`CA.exe.c` 全路徑讀回（`sub_531842`/`sub_53303E`/`sub_533470`/`sub_532B40`/`sub_530C10`）× 伺服器 `room.bulaTiles`
  覆寫語義
- **結果**：**per-team 計數精確等價；timeout 嚴格領先 ≡ client leader 選舉；平手 → draw**

### 二進位一致性（元件 dispatch）

- **方法**：AIBattle/Practice/Tutorial/StageClear/Survival/CBula/Event2004/RabbitCatch 逐指令讀回
- **結果**：✓（§F-3）

### `schema.sql` 表數

- **方法**：`CREATE TABLE` 計數
- **結果**：**18**（17 領域表 + `schema_meta`），docs/09 已更正

### 測試套件

- **方法**：`bun@1.4.5` 由 npm registry 安裝後**完整重跑**（`cd server && bun test`）
- **結果**：**221 pass / 0 fail / 48,759 expects / 3 檔**（2026-12-10 FK pragma 前）；**235 pass / 0 fail / 48,820 expects / 4
   檔**（2026-12-11 `#84` UDP 第六輪冷複查）；**241 pass / 0 fail / 48,908 expects / 4 檔**（2026-12-11 本輪：`#85` UDP 第七輪冷複查）；**244 pass / 0 fail
   / 48,937 expects / 4 檔**（2026-12-11 `#86` 第八輪總盤點：全庫未知/疑慮/硬編碼/缺失總查＋`orphanReapIntervalMs` 外部化＋匿名 `/health` 詳情脫敏＋CI SHA 釘選；**48,937
   為 #86 舊值**）；**293 pass / 0 fail / 78,313 expects / 4 檔**（2026-12-11 `#108` 現行值：Phase 180 ×3＋Phase 181 ×2＋Phase 182 ×1＋Phase 183
   ×2＋Phase 184 ×2 新增案例（Phase 184：`squareDominoes` 未點燃鏈牆鐘 TTL）；**`#109` 第三十一輪全新實跑數值不變**；**`#110` 第三十二輪新增 Phase 185：294 pass / 78,315
   expects**；**`#111` 第三十三輪新增 Phase 186：295 pass / 78,385 expects**；**`#112` 第三十四輪實機冒煙＋新增 Phase 187：296 pass / 78,389
   expects**；**`#113` 第三十五輪 C→S 文件數值口徑修正＋新增 Phase 188：297 pass / 78,439 expects**；**`#114` 第三十六輪 git 中繼資料損毀修復＋新增 Phase 189：298 pass
   / 78,621 expects**；**`#115` 第三十七輪 opcode 交叉引用＋Phase 引用審計＋新增 Phase 190：299 pass / 78,878 expects**；**`#116` 第三十八輪 金流原子性覆核＋Admin
   CLI 三重註冊閉合審計＋新增 Phase 191（src 不變）：300 pass / 78,892 expects**；**`#117` 第三十九輪 機械掃描回歸＋Phase 192 repo-integrity 守護＋Phase 193
   makeMultisvr 殘餘分支守護（src 不變）：302 pass / 78,942 expects**；**`#118` 第四十輪 Login UDP 專項（probe per-IP 追蹤表 sweeper 修復＋Phase 194 ×3）：305
   pass / 78,950 expects**）；**`#120` 第四十二輪：305 pass / 78,949 expects**；**`#121` 第四十三輪 FK-cascade 支援索引＋Phase 195：306 pass / 78,953
   expects**；**`#122` 第四十四輪 客戶端欄位寬度證據閉環＋入站有界性裁決＋Phase 196 補登（零 src／test 變更）：307 pass / 79,018 expects / 4 檔**；**`#123`
   第四十五輪（`packet.ts` 說明註解）：307 pass / 79,018 expects（coverage 不變，92.91/96.03）**；**`#124` 第四十六輪（死狀態 `squareGlobalState` 消除）：307 pass
   / 79,018 expects / 4 檔（coverage 92.91% line（23,328/25,107）／96.03% function（1,330/1,385），files＝38）**；**`#125` 第四十七輪（Phase 197 守衛，
  src 不變）：308 pass / 79,054 expects / 4 檔（coverage 不變；src 36,907／test 49,362／e2e 46,687）**；**`#126` 第四十八輪（Phase 198 守衛，src 不變）：309
   pass / 79,058 expects / 4 檔（coverage 不變；src 36,907／test 49,390／e2e 46,687）**；**`#127` 第四十九輪（Phase 199 守衛，src 不變）：310 pass
   / 79,071 expects / 4 檔（coverage 不變；src 36,907／test 49,437／e2e 46,687）**；**`#128` 第五十輪（Phase 200 守衛，src 不變）：311 pass / 79,079
   expects / 4 檔（coverage 不變；src 36,907／test 49,479／e2e 46,687）**；**`#129` 第五十一輪（Phase 201 守衛，src 不變）：312 pass / 79,094 expects / 4
   檔（coverage **92.92% line（23,329/25,107）／96.10% function（1,331/1,385）** files＝38；src 36,907／test **49,527**／e2e 46,687）**；**`#141`
   第六十三輪（Phase 212 守衛，src 不變）：331 pass / 2,325,321 expects / 5 檔（coverage 93.01% line（23,352/25,107）／96.03% function（1,330/1,385），
  files＝38；src 36,907／test 50,412／e2e 46,687）**；**`#142` 第六十四輪（無 src／測試變更；570 地圖全量渲染實測）：331 pass / 2,325,321 expects / 5 檔（coverage
   不變；src 36,907／test 50,412／e2e 46,687；冒煙 ports `27990`-`27995`／metrics `28000`）**；**`#143` 第六十五輪（供應鏈／build／env 閉環；無 src／測試變更）：331
   pass / 2,325,321 expects / 5 檔（coverage 不變；src 36,907／test 50,412／e2e 46,687；冒煙 ports `28990`-`28995`／metrics `29000`；
  bun.lock 28/28 sha512；frozen-lockfile 乾淨安裝 OK；bun audit 0；CI 釘選 SHA 活體複驗 OK）**；**`#144` 第六十六輪（倉庫衛生／分支全量對帳／二進位資產完整性；無 src／測試變更）：331
   pass / 2,325,321 expects / 5 檔（coverage 不變；src 36,907／test 50,412／e2e 46,687；冒煙 ports `29990`-`29995`／metrics `30000`；
  CA.exe.c 796,228 行／32,625 markers；multisvr md5 `4e1c2567…` 與追蹤檔逐位元組一致；EOL 0 CRLF；分支累計 127 commits／+6,890−635）**；**`#145`
   第六十七輪（README env 表↔src 預設值三方核對＋docs § 交叉引用對帳；無 src／測試變更）：331 pass / 2,325,321 expects / 5 檔（coverage 不變；
  src 36,907／test 50,412／e2e 46,687；冒煙 ports `30990`-`30995`／metrics `31000`；env 表 51/51 一致；§ 引用 16/16 可解析）**；**`#149` 第七十一輪（殘留待辦收尾：
  TW34 名稱 code point＋CP950 可編碼性）：445 pass / 2,325,920 expects / 12 檔（coverage（lcov 重生）**94.44% line（23,740/25,138）／97.13%
   function（1,353/1,393）**；src 36,958→**36,983**（39 檔；有 src 變更：TW34 名稱 code point＋CP950 可編碼性拒絕）；test LOC →**52,132**（Phase 227 +3 例）
  ；實機冒煙 **7/7 PASS**（全新臨時實例 ports `35990`-`35994`／metrics `35996`；UDP `030002b3`、4×TCP ver=34、anon `/metrics` 401、Bearer prom
   恰 43 `# TYPE`、SIGTERM 乾淨停機、臨時 DB `0600` 已刪））**；**`#148` 第七十輪（全庫未知／疑慮／硬編碼／缺失未實作總查）：442 pass / 2,325,908 expects / 12
   檔（coverage（lcov 重生）**94.43% line（23,722/25,120）／97.13% function（1,352/1,392）**；src 36,907→**36,958**（39 檔；有 src 變更：metrics／S→C 12
   聚合、logger 統一、防禦縱深消毒）；test LOC 50,413→52,058（`#147`）→**52,107**（`#148`，Phase 226 +4 例）；實機冒煙 **7/7 PASS**（全新臨時實例
   ports `34990`-`34995`／metrics `34996`；UDP `030002b3`、4×TCP ver=34、anon `/metrics` 401、Bearer prom 恰 43 `# TYPE`、SIGTERM 乾淨停機、臨時
   DB `0600` 已刪））**；**`#147` 第六十九輪（DA:0 行枚舉分類＋覆蓋率補測）：438 pass / 2,325,895 expects / 12 檔（coverage（lcov 重生）**94.44%
   line（23,712/25,107）／97.19% function（1,349/1,388）**；src 36,907（39 檔不變）；test LOC 50,413→**52,058**；實機冒煙 **7/7 PASS**（全新臨時實例
   ports `33990`-`33995`／metrics `33996`；UDP `030002b3`、4×TCP ver=34、anon `/metrics` 401、Bearer prom 恰 43 `# TYPE`、SIGTERM 乾淨停機、臨時
   DB `0600` 已刪））**；**`#146` 第六十八輪（DB 索引盤點＋`idx_guilds_master_id`；expects 不變）：331 pass / 2,325,321 expects / 5 檔（coverage 不變；
  src 36,907；test 50,413（斷言 3 處 liter 更名＋Phase 192 註解 +1 行）；schema.sql +1 file-level 索引 19→20；實機冒煙
   ports `31990`-`31995`／metrics `32000`）**；**`#140` 第六十二輪（Phase 211 守衛，src 不變）：330 pass / 2,323,025 expects / 5 檔（coverage 93.00%
   line（23,350/25,107）／96.03% function（1,330/1,385），files＝38；src 36,907／test 50,312／e2e 46,687）**；**`#139` 第六十一輪（Phase 210 守衛，src
   不變）：329 pass / 2,322,941 expects / 5 檔（coverage 92.96% line（23,339/25,107）／96.03% function（1,330/1,385），files＝38；
  src 36,907／test 50,254／e2e 46,687）**；**`#138` 第六十輪（Phase 209 守衛，src 不變）：320 pass / 2,322,457 expects / 4 檔（coverage 92.95% line；
  src 36,907／test **50,069**／e2e 46,687）**；**`#137` 第五十九輪（Phase 208 守衛，src 不變）：319 pass / 2,321,173 expects / 4 檔（coverage 不變；
  src 36,907／test **49,932**／e2e 46,687）**；**`#136` 第五十八輪（Phase 207 守衛，src 不變）：318 pass / 79,284 expects / 4 檔（coverage 不變；
  src 36,907／test **49,860**／e2e 46,687）**；**`#134` 第五十六輪（Phase 206 守衛，src 不變）：317 pass / 79,172 expects / 4 檔（coverage 不變；
  src 36,907／test **49,757**／e2e 46,687）**；**`#133` 第五十五輪（Phase 205 守衛，src 不變）：316 pass / 79,164 expects / 4 檔（coverage 不變；
  src 36,907／test **49,719**／e2e 46,687）**；**`#132` 第五十四輪（Phase 204 守衛＋net.ts ×2）：315 pass / 79,125 expects / 4 檔（coverage 不變；
  src 36,907／test **49,666**／e2e 46,687）**；**`#131` 第五十三輪（Phase 203 守衛，src 不變）：314 pass / 79,105 expects / 4 檔（coverage 不變；
  src 36,907／test **49,610**／e2e 46,687）**；**`#130` 第五十二輪（Phase 202 守衛，src 不變）：313 pass / 79,097 expects / 4 檔（coverage **92.91%
   line（23,328/25,107）／96.03% function（1,330/1,385）** files＝38；src 36,907／test **49,574**／e2e 46,687）**；**`#150` 第七十二輪（靜默丟包可觀測性：S→C
   超載丟包 hook＋`bnb_oversized_packets_dropped_total`）：448 pass / 2,325,929 expects / 12 檔（coverage（lcov 重生）**94.42%
   line（23,748/25,152）／97.06% function（1,353/1,394）**；DA:0 **1,404**／20；src 36,983→**37,010**（有 src
   變更：`session.onOversizedPacketDropped` hook＋`world.metrics.oversizedPacketsDropped`＋prom 44 `# TYPE`）；test
   LOC 52,132→**52,195**（Phase 228 +3 例）；實機冒煙 **7/7 PASS**（全新臨時實例 ports `36000`-`36004`／metrics `36006`；UDP `030002b3`、4×TCP ver=34、
  anon `/metrics` 401、Bearer prom 恰 44 `# TYPE`、SIGTERM 乾淨停機、臨時 DB `0600` 已刪））**；**`#151` 第七十三輪（殘留疑慮裁定輪；零 src／零 test 變更）：448 pass
   / 2,325,929 expects / 12 檔（coverage 不變；13 項疑慮逐一源碼佐證全數「非缺陷／刻意設計／已守衛」）**；**`#152` 第七十四輪（Login UDP 窮盡盤點＋Phase 227：probe
   exact-payload 閘／`rateLimits.udpProbeSweepIntervalMs` 外部化／`collectLoginUdpPortWarnings` advisory；有 src 變更）：452 pass / 2,325,956
   expects / 12 檔（coverage（lcov 重生）**94.43% line（23,785/25,189）／97.06% function（1,355/1,396）**；DA:0 **1,404**／20；
  src 37,010→**37,077**（39 檔）；test LOC 52,195→**52,323**；e2e 46,867→**46,993** 行；prom 維持 **44** `# TYPE`；實機冒煙
   PASS（ports `18850`-`18854`／`18870`-`18874`；UDP `030005a6`→`030002b3`；`login_udp.port_mismatch` advisory 觸發／靜默皆符合預期；SIGTERM 乾淨停機；
  臨時 DB 已刪））**

### SQLite 外鍵強制

- **方法**：本輪發現並修復：`PRAGMA foreign_keys` 連線級預設 OFF，schema 18 條 `REFERENCES`（17× `ON DELETE CASCADE`）
  原為裝飾作用；已於 `database.ts` 開啟時設定 `PRAGMA foreign_keys = ON`（`guilds.master_id` 無 ON DELETE
  動作、`deleteAccount` 已有預檢保護）＋新增 `tests/db_foreign_keys.test.ts`（cascade 歸零孤兒列＋懸空子列 INSERT
  必敗）
- **結果**：**已修正並重驗**（當時 223 pass / 0 fail；現行 **331 pass / 0 fail / 2,325,321 expects**（`#141` 值；
  `#140` 值 330／2,323,025；`#139` 值 329／2,322,941；`#138` 值 320／2,322,457；`#137` 值 319／2,321,173；
  `#136` 值 318／79,284；`#134` 值 317／79,172；`#133` 316／79,164；`#132` 315／79,125；`#131` 314／79,105；
  `#130` 313／79,097；`#129` 312／79,094；`#128` 311／79,079；`#127` 310／79,071；`#126` 309／79,058；`#125`
  308／79,054；`#124` 307／79,018；`#122`／`#123` 同值；`#121` 306／78,953；`#120` 78,949；
  `#108`／`#116`／`#117`／`#118` 為當時值；`#152` 現行 **452 pass / 0 fail / 2,325,956 expects / 12 檔**））；
  `PRAGMA foreign_key_check` = 空

### 首次套用 FK pragma 後首跑

- **方法**：觀測到 1 fail + 1 error（輸出截斷未能定位，`expects` 48,627 vs 48,759）；其後 **17 次連續重跑全綠**
  （現行 227/227）
- **結果**：外鍵違規為確定性錯誤，不可能間歇；判定為時序敏感瞬態（此套件含 2.5–4.5s 重型用例），已如實揭露

### 570 地圖 2.5D 全量渲染

- **方法**：`renderMapTexturedFromAssets(..., { drawItems: true })` 對全部 570 張 `Fx:Map/*`
  逐一渲染（`#142`）
- **結果**：
  **570/570 成功、0 missingSprites、0 failures、9,958 次 sprite 解析、3,852 固定道具全部繪製（510.7 s）**；
  `--all-maps` 570/570 CRC/parse OK；`--deep` 0 errors／0 warnings

### 測試套件（`#154` 第三十輪全量複驗，2026-12-14）

- **方法**：`rm -rf coverage && bun test --coverage --coverage-reporter=lcov` 全新實跑；`tsc --noEmit`；
  `coverage/` 驗後即刪；`git status --short` 確認僅預期檔案變更
- **結果**：`tsc --noEmit` **0 錯誤**；`bun test` **813 pass／0 fail／2,339,235 expects／15 檔 [139s]**；
  lcov **98.80% line（25,324/25,632）／files＝44**；DA:0 **308 行／18 檔**（`#153` 值 391／19 檔；
  `#152` 值 1,404／20；`#151`／`#150`／`#149`／`#148` 皆當時值，歷史不動）；
  本輪 Phase 234c/234d/234e/234f 新增 36 條 DA:0 確定性臂測試（`tests/da0_handler_arms.test.ts` 全檔現 153 例；
  src 零變更）；game.ts 16、login.ts 6、room.ts 12、square.ts 13、social.ts 15、shop.ts 7、world.ts 6 為現行裁定
  剩餘（詳見 `I_ENV_LIMITS.md` §II-6）

### 測試套件（`#155`–`#160` 第三十一～第三十六輪複驗，2026-12-14）

- **方法**：`rm -rf coverage && bun test --coverage --coverage-reporter=lcov` 全新實跑（×3：#156/#157/#158）；
  `tsc --noEmit`；`coverage/` 驗後即刪；`git status --short` 確認僅預期檔案變更。
- **結果**：`tsc --noEmit` **0 錯誤**；`bun test` **845 pass／0 fail／2,339,471 expects／15 檔**；
  lcov **99.08% line（25,395/25,632）／files＝44**；DA:0 **282 → 269 → 241 → 237 行／15 檔**
  （`#154` 值 308／18 檔；`#153` 391／19 檔；歷史數字保留不動）；
  `#155` Phase 234g/234h 新增 15 例、`#156` Phase 235 新增 7 例、`#157` Phase 236 新增 6 例（`#162` 勘誤：原記 7 例／181 例，實為 6 例／180 例）、
  `#158` Phase 237 新增 4 例（`tests/da0_handler_arms.test.ts` 全檔現 **184 例**；src 零變更）；
  **DA:0 現存 237 行：0 行 A 類、0 行未裁定**（逐行裁定見 `I_ENV_LIMITS.md` §II-3～§II-12；
  A 類待補清單已於 `#160` 全數落測或改判 B/C/D）；裁定窮盡，**不宣稱 DA:0 清零**。

### 測試套件（`#163` 全新重跑複驗，2026-12-14）

- **方法**：`rm -rf coverage && bun test --coverage --coverage-reporter=lcov` 全新實跑（HEAD `9a73cdd`）；`tsc --noEmit`；`coverage/` 驗後即刪；`git status --short` 確認工作樹乾淨。
- **結果**：`tsc --noEmit` **0 錯誤**；`bun test` **845 pass／0 fail／2,339,471 expects／15 檔**；
  lcov **99.08% line（25,395/25,632）／files＝44**；DA:0 **237 行／15 檔**逐檔分佈與 `#158` 記錄**完全一致**
  （server.ts 45／udp.ts 40／smokeProbe.ts 40／makeMultisvr.ts 36／packArchive.ts 18／packSubformats.ts 16／square.ts 12／spritePng.ts 10／login.ts 6／social.ts 4／adminCli.ts 4／game.ts 2／shop.ts 2／catalogs.ts 1／router.ts 1）。
  `#161`／`#162` 為純文件輪，無碼變更——本次重跑**確認基準值未漂移**（不變動歷史裁定；0 A 類、0 未裁定；不宣稱清零）。

### 測試套件（`#164` 竭盡式四類全庫複核＋覆驗，2026-12-14）

- HEAD `8a5ec50` 全新實跑（環境重建後）：`tsc --noEmit` **0 錯誤**；`bun test --coverage` **845 pass／0 fail／2,339,471 expects／15 檔**；
  lcov **99.08% line（25,395/25,632）／files＝44**；DA:0 **237 行／15 檔**（分佈同 `#158`／`#163`）。`coverage/` 驗後即刪。
- 四類機器複核（TODO/FIXME/XXX/HACK=0、`as any`/ts-ignore=0、空 catch=0、靜默 catch 逐一歸因＝全刻意、switch default 8/8、JSON.parse 有 guard ×2、
  非空斷言 23 處全先界限檢查、`process.env` config.ts 外僅 4 處刻意且有註解、env 交叉核對 undocumented＝0）——**零 src 變更**；`bun audit` **0 漏洞**；md 相對連結 **0 斷鏈**。

### 測試套件（`#165` 商城共用主連線修復＋覆驗，2026-12-14）

- HEAD `d857c36` 基礎上 src 修復（`router.ts` ACL gate）＋ e2e 回歸測試新增 1 例：`tsc --noEmit` **0 錯誤**；
  全新實跑 `bun test --coverage` → **846 pass／0 fail／2,339,559 expects／15 檔**；
  lcov **99.08% line（25,395/25,632）／files＝44**；DA:0 **237 行／15 檔**（與 `#158`／`#163`／`#164` 分佈一致）。`coverage/` 驗後即刪。

### 測試套件（`#166` Prometheus HELP 補齊＋全庫再盤點，2026-12-14）

- HEAD `dc8a8d5` 基礎上 src 變更僅 `state/world.ts`（+44 `# HELP` 指標描述；零邏輯改動）＋ e2e 斷言（HELP==44、HELP/TYPE 名集合一致）：`tsc --noEmit` **0 錯誤**；
  全新實跑 `bun test --coverage` → **846 pass／0 fail／2,339,561 expects／15 檔**；
  lcov **99.08% line（25,440/25,676）／files＝44**；DA:0 **236 行／15 檔**（server.ts 45→**44**；其餘逐檔不變；不宣稱清零）。`coverage/` 驗後即刪。
