<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §G（本次（Phase 178）變更清單）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §G（本次（Phase 178）變更清單）。
> 本文「本文件」皆指原文（即該索引檔）。

## G. 本次（Phase 178）變更清單

> 依變更編號 1–152 重新排序（原文中段因編輯事故倒置且散成三段，內容一字未改）；各變更原為表格單行，
> 改以小節呈現。

### 變更 1 — `server/src/handlers/router.ts`

`157` 拆出 telemetry 群組；補二進位驗證之防卡死註解（行為不變）

### 變更 2 — `docs/packets/03_CS_GENERAL_AND_GAME.md`

`§157` 全面重寫（防卡死語義、payload、`0x2710`、`0xC`、欄位來源）

### 變更 3 — `docs/SERVER_AUDIT.md`

`#7` 將 157 移出 telemetry 清單並增列防卡死 payload（pipe 審計 = 4）

### 變更 4 — `docs/packets/06_SC_LOBBY_ROOM_GAME.md`

AIBattle／Practice／Tutorial 三元件 dispatch 表重寫；修 row 206 pipe

### 變更 5 — `FINAL_AUDIT_REPORT.md`

Practice dispatch 清單更正

### 變更 6 — `docs/packets/04_CS_EXTENDED.md`

`§304` 補 `IsNation(1)` KR 專用；引言 234→235

### 變更 7 — `docs/packets/00_INDEX.md`

C→S 覆蓋 234→235

### 變更 8 — `PACKET_PROTOCOL.md`

C→S 234→235（0 缺漏）

### 變更 9 — `docs/packets/09_SERVER_ARCHITECTURE_NOTES.md`

§4 加 schema 實際清單與 `schema_meta`；§5 改寫為實際目錄結構；§3 加「歷史規劃，已全數實作」註記；計數更正 `228→235 case`
、`187→189 withOpcode`、`50→51 BNB_*`、`32→33 項白名單`；§4 `17 張表 → 18 張表 = 17 領域表 + `schema_meta``

### 變更 10 — `.gitignore`

（未變更）`node_modules/` 已忽略；npm 產物 lockfile 已移至 /tmp

### 變更 11 — 本文件

新增（`docs/EXHAUSTIVE_INVENTORY.md`）

### 變更 12 — `server/src/handlers/router.ts`

case-157 註解同步 `localUserId` → `sub_62BECD(dword_8D1814, 0)`（反作弊保護值，非使用者 id）

### 變更 13 — `docs/SERVER_AUDIT.md`

`#7` payload 說明同步為 `sub_62BECD(dword_8D1814, 0)` 措辭（pipe 審計 = 4）

### 變更 14 — `docs/packets/06_SC_LOBBY_ROOM_GAME.md`

引言「14 個 `CComponent` 模式元件」→ 13 個 derived + 14 個 complete-object vftable + 15 個元件 vftable（含 `CTimebombComponent` `+12`
subobject）

### 變更 15 — `docs/packets/00_INDEX.md`

「14 個 `CComponent` 模式元件」→ 13 個；doc-09 項目描述改為實際內容

### 變更 16 — `PACKET_PROTOCOL.md`

doc-09 項目描述改為「重寫架構筆記（含 Schema 實際清單與目錄結構）」

### 變更 17 — `docs/packets/09_SERVER_ARCHITECTURE_NOTES.md`

§4 `2026-12-10 共 17 張表` → `共 18 張表 = 17 張領域表 + `schema_meta``；§3 heading 加歷史規劃註記（見 #9）

### 變更 18 — `server/src/data/catalogs.ts`

移除未使用匯出 `QUEST_MAP`、`MAP_DEF_MAP`、`applyChatFilter`（死代碼；`world.ts` 使用的是 merged `mapDefMap`
與 compiled-regex 路徑）

### 變更 19 — `server/src/config.ts`

移除未使用匯出 `NATION_TW`

### 變更 20 — `server/src/handlers/room.ts`

移除未使用匯出 `broadcastRoomListDeltaOrFull`（呼叫端皆直接用 `sendRoomListPage`）

### 變更 21 — `docs/packets/01_TRANSPORT_AND_CRYPTO.md`

§5.3 明確區分：Mode 1/2/3 為 `[lead, pad]` 2-byte 前綴（`wire[1]` 必須忽略）；Mode 0 `Connect` 為 `[lead][u16_BE(L)][P]`
3+L bytes、無 pad

### 變更 22 — `docs/packets/00_INDEX.md`、`PACKET_PROTOCOL.md`、本文件、`docs/SERVER_AUDIT.md`

S→C 計數全面由 325/324/188/136（抽取法低估）更正為 **332 record（文件口徑：op-0 `Connect`＋331 逐 opcode 文件）／331 逐 opcode 文件／199 實送／132 文件有列但刻意不送**
；原始 slot 列舉口徑 **382**（Connect＋`1..381`）；`00_INDEX` 空號 54 = 50 未逐列規格 + 4 compat ack（計入
331）；抽取法以可重現腳本固化

### 變更 23 — 二進位資產獨立重算驗證

`CA.exe` PE 節區 5 個；S-Box `0x8CE480/0x8CF480` 與 `src/crypto/sbox.ts` 位元組一致（SHA-256 相符）；`.idx`
三包全數解密（`Fx 5,115`/`CharTE 3,695`/`EmoTE 3,541`）；**加密條目 CRC-32 574+1+1 = 576/576 全數通過**；`570`
張 `Map/*` 皆 `ver=1000`（569 × 15×13 + `Square01` 49×37）；`ObjectTable` 目錄計數與 `tableEndOffset`
與文件一致（`61294`/`21851`/`45779`）；`Attr/BomberAttr` 16、`Attr/ItemAttr` dropRate=60／12 騎寵／116 掉落、`Attr/MapGroup`
45/6/2 與文件一致；`DEFAULT_MAPS` 12 張地圖 `fxMapIdx` 與 `Fx.idx` 順序完全一致；`DEFAULT_SHOP_ITEMS` 全部 `resourceName`
存在於 Fx/CharTE/EmoTE；4 個 `.ssd` 之 magic/`adler32(seed=0)`/SmartStream 解壓全數一致；`server/data/multisvr.local.ssd`
與 `makeMultisvr` 演算法輸出位元組相同（`0x0a8101b1`）

### 變更 24 — 密碼學測試向量獨立重算

TV1～TV7 全部以獨立 Python（重建 CRC 表、XOR-CBC、lead-byte 計算）重算並與文件逐位元組比對 **全部通過**（TV6 `0x38A36B66`
/`0x89A1897F`、TV7 `0xBD`/`0xA6`/`0xB3`、TV1 Connect 23 B、TV2/3 wire、TV4 `a5 6c d2 89 11 d4 1f`、TV5 `a5 6d ac 4b 64 36`
）

### 變更 25 — `server/tests/`

再掃描：`.skip(`／`.todo(`／`test.failing`／`describe.skip` = **0**；禁用語彙（word-boundary `TODO|FIXME|XXX|WIP|HACK`
）= **0**

### 變更 26 — Schema／文件路徑

`schema.sql` 17 個 `CREATE INDEX` + `database.ts runMigrations` 1 個（`idx_reports_target_char_id`）= **18**；`docs/09`
§5 樹中列出的每個路徑皆經 `os.path.exists` 驗證存在；`src/*.ts` = **37** 檔、**35,858** 行

### 變更 27 — `server/bun.lock`

**重新產生**（`bun install --lockfile-only`；`iconv-lite`、`@types/bun`、`typescript` 等 29 packages）。`Dockerfile`
之 `COPY package.json bun.lock ./` 原依賴一個未入庫的 lockfile（fresh clone 會建置失敗），現可由 `bun install --frozen-lockfile --production`
重現；`--dry-run` 已驗證

### 變更 28 — `Dockerfile`

移除對未追蹤檔 `data/multisvr.local.ssd` 的 `COPY` 依賴；改於建置期 `RUN bun run src/tools/makeMultisvr.ts --host 127.0.0.1 --port 3838`
產生（md5 `4e1c25676a29b336c8c0bbf9ee9a9d76`，與本地檔位元組一致）。伺服器 runtime 本即以 `encodeMultisvrAsset(config.publicIp, loginPort)`
動態產生 S→C 1 資產，此檔僅供客戶端端本地測試

### 變更 29 — `.gitignore`

新增 `server/config.json`（本機 `publicIp=127.0.0.1`）
與 `server/data/multisvr.local.ssd`（本地定位檔，`bun run make-multisvr -- --out data/multisvr.local.ssd`
可重建），避免 `git add -A` 誤入庫；後續 `multisvr.local.ssd` 已於 #67 merge 納入追蹤、#73 由 `.gitignore`
移除該 ignore 行

### 變更 30 — `server/tests/e2e_server.test.ts`

修正 Phase 143「doc parity」測試之過期斷言 `toContain("`187`")` → `toContain("`189`")`（並增列 `toContain("**199**")`
）：Phase 178 已將 09 文件 `187 → 189`（189 個唯一靜態字面量），但沙箱無 `bun` 未能重跑測試，造成 **1 個失敗**；
修復後完整 `bun test`：**221 pass / 0 fail / 48,759 expects**（bun 1.4.5 由 npm registry 安裝於本機，2026-12-
10）

### 變更 31 — 全庫未用匯出掃描

12 項（`hasUnencodableCp950`、`truncateCp950`、`formatDateTimeTw`、`writeGameResultStandard`、`encryptPackIndex`、
`readPack0001Entry`、`applyBnbHlsTintRgba`、`SHOP_ITEM_MAP`、`TW_V34_BOMBER_ATTR_COUNT`、`HOST_IDLE_WARN_MS`、`HOST_IDLE_TRANSFER_GRACE_MS`
、`broadcastSquareItemDrops`）→ 11 項為測試專用刻意匯出；`TW_V34_BOMBER_ATTR_COUNT` 為 Phase 157
文件列名之文件化公開常數（09 文件引 Phase 157 段落）— **0 個死代碼**

### 變更 32 — Markdown 表格 pipe 審計 v2

正確處理跳脫 `|` 與 code span 後 repo-wide **0 偏差**（初版腳本 2 個誤報：08_UDP `|` 手動跳脫列、README `BNB_LOG_FORMAT`
之 `text | json`，皆為合法跳脫）

### 變更 33 — 文件路徑存在性審計

121 個 path-like tokens（相對路徑以該 md 檔位置解析）：**0 個真實缺失**；其餘皆為文件 shorthand（如 `docs/09`
指代 09_SERVER_ARCHITECTURE_NOTES）或刻意不存在陳述（`server/bun.lock` 先前陳述）

### 變更 34 — Bula `sub_531842` 家族完整逆向重建並證明伺服器計分等價

讀 `CA.exe.c` `sub_531842`／`sub_53303E`／`sub_533470`／`sub_532B40`／`sub_530C10` 全路徑：中立池 `this[62]`
／per-team `this[54..61]`、per-slot `this[281]`/`this[292+]` 加權分數（顯示專用）、CAreaIndicator
出局旗標（純渲染）；伺服器 `room.bulaTiles` 覆寫語義 ≡ client per-team 計數；平手 draw 為設計決定。`docs/03 §140`、
`SERVER_AUDIT #23`、§C-3、README Phase 170 段落皆已同步（README 註記 timeout settlement 不再標記近似；見 #35）

### 變更 35 — `server/README.md`

Phase 170 段落：「timeout settlement remains an approximation」→ 改為「與 client `this[54+team]` 精確等價（見 `SERVER_AUDIT #23`
）」

### 變更 36 — 殘留陳舊段落對齊（Bula 類）

`docs/03 §139`（26×45 邊界敘述去近似）、`docs/03 §140`（完整 `sub_531842`
/`sub_53303E`/`sub_533470`/`sub_532B40`/`sub_530C10` 語義：中立池 `this[62]`、per-team `this[54..61]`、per-
slot `this[292+]` 顯示分數、`this+40081` CAreaIndicator 出局旗標；伺服器精確等價證明）、`FINAL_AUDIT_REPORT`
（Mode 2 列改寫）、`server/README.md`（Phase 172–173 段落：`activeItemBoxIds` 已完成 Phase 175 追蹤，
殘餘限制明確為「host-authoritative 位置物理之伺服器模擬前置，架構性缺口」）

### 變更 37 — 靜態再掃描（本輪終掃）

`.skip(`/`.todo(`/`test.failing`/`describe.skip` = **0**；`console.log` 僅 `index.ts`
／`tools/*`／`logger.ts`；裸 `: any` = **0**；`@ts-ignore`/`@ts-expect-error`/`eslint-disable` = **0**；`JSON.parse` 2 處皆有 try/catch 保護；
註解碼掃描 1 處為合法註解；程式碼外 `process.env` 讀取僅 `index.ts`／`tools/*`
（其餘皆經 `config.ts`）；`node_modules` 曾被沙箱回收，已以 npm（`registry.npmjs.org`）重裝後 **221 pass / 0 fail / 48,759 expects**
，tsc exit 0

### 變更 38 — 完執後零疑慮覆核（2026-12-10 本輪）

`e2e_server.test.ts` 行數 `~43k` → **45,018**（本文件＋09）；docs 現行態 adminCli 指令 `43 項` → **44 項**
（09 §1，`HELP_TEXT` 實測 44；Phase 148 歷史戳記保留 43）；S→C 計數口徑統一為 **332**（`PACKET_PROTOCOL`、`00_INDEX`、
本文件 #22；382 明確標示為「Connect＋`1..381` 原始 slot 列舉口徑」）；`sub_`
複驗註記補齊（`SERVER_AUDIT #34`/`#62`、`FINAL_AUDIT_REPORT`：**934** unique／32,625 markers／僅 3 個無
marker 皆為 Phase 177 保留註記）；README env 表複驗（row 240：51 具讀取點 = README 50
列＋`PUBLIC_IP/PUBLIC_HOST` 同列，3 個 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` 為 TS
常數）；`09 §3`「Phase 151 前」改寫；pipe 審計 v2 **0**；路徑存在性審計（495→965 path-like tokens 分級：
真實缺失 **0**，其餘皆刻意未入庫 `server/config.json`、`multisvr.local.ssd`、`data/bnb_tw34.db`、`package-lock.json`
或客戶端產物名）；**bun test 221 pass / 0 fail / 48,759 expects，tsc exit 0**；`近似` 殘留僅記述性敘述

### 變更 39 — 分組感知 no-op 重掃描（2026-12-10 本輪）

naive 掃描誤報 44 → 分組感知 parser 重驗 **33 靜默**（先前文件稱 32）：`C→S 324`（離開玩家市集）
程式無情境說明 → 已補 `router.ts` 註解（呼叫 `sub_5DEE00` 之本地退出，無 `S→C` 回覆；僅重設 `stage=lobby`）
＋§A 列表收錄；其餘 32 與舊清單逐項相符（diff = ∅，僅多 324）

### 變更 40 — SQLite `PRAGMA foreign_keys = ON`（2026-12-10 本輪，**缺失未實作→已修正**）

`schema.sql` 宣告 18 條 `REFERENCES`（17× `ON DELETE CASCADE`；`guilds.master_id` 無動作、`deleteAccount`
已預檢），但 SQLite 外鍵**連線級預設 OFF**（Bun 亦然，實測 `PRAGMA foreign_keys = 0`、孤兒子列殘留）→ schema
級聯原為裝飾；已於 `database.ts` 建構時 `this.db.exec("PRAGMA foreign_keys = ON;")`＋新增 `tests/db_foreign_keys.test.ts`
（pragma=1 且 `deleteAccount` 級聯後 `characters`/`inventory` 歸零、`PRAGMA foreign_key_check` 空；懸空子列 INSERT
必拋；DB 檔案 `0600`）。首跑出現 1 fail+1 error（輸出截斷，`expects` 48,627），其後 **12 次連續完整重跑全綠**
（現行 227 pass / 48,773）（共 13 次，唯一失敗未能重現且外鍵違規屬確定性錯誤故判定為時序瞬態）、tsc exit 0。
本輪再加跑 3 次全綠、且 `tests/db_foreign_keys.test.ts` 權限案例已改為跨平台安全（Windows 僅映射唯讀位元，
改斷言檔案存在而非 `0600`）。已如實揭露，未虛報

### 變更 41 — `config.example.json` 全鍵對稱覆核（2026-12-10 本輪）

`ALLOWED_ECONOMY_KEYS`(39；**#78 更正為 40**)／`ALLOWED_SETTLEMENT_KEYS`(19)／`ALLOWED_RATE_LIMIT_KEYS`(29)
展開與 `config.example.json` 逐鍵雙向比對：**0 缺漏、0 多餘**；`09`/`README` 歷史段落 `economy(35)/rateLimits(23)`
屬 Phase 155 當時值（已於 §H 標註為歷史紀錄）

### 變更 42 — `exactOptionalPropertyTypes` 覆核（2026-12-10 本輪）

試行 `tsc --noEmit --exactOptionalPropertyTypes`：12+ 型別不相容（config.ts `EconomyConfig.aiBattleReward`、
packArchive/packSubformats render options、catalogs/externalConfig 選用鍵等）。翻轉需改 10+
處型別宣告且無行為收益，`strict` 本即不含此旗標；維持 `false` 並以 `| undefined` 顯式標註（現行做法）。**判定：刻意保留，已裁定並記錄**

### 變更 43 — CI 工作流（2026-12-10 本輪，**缺失未實作→已補齊**）

新增 `.github/workflows/ci.yml`：push/PR 時 `actions/checkout@v4`＋`oven-sh/setup-bun@v2`（bun 1.4.5）→ `bun install --frozen-lockfile`
→ `bun run typecheck` → `bun test`（含根目錄追蹤之 CA.exe 資產）。**注意：尚無 GitHub Actions 實際執行紀錄**
（沙箱無法觸發）；且全樹仍未 commit（git 僅含 33 個初始客戶端二進位），**已於 #66–#72 裁定並執行（commit＋push＋CI 8/8 全綠）**

### 變更 44 — SQLite 檔案權限 `0600`（2026-12-10 本輪，**缺失未實作→已修正**）

`database.ts` 對主檔與 `-wal`/`-shm` sidecar 執行 `chmodSync(..., 0o600)`（best-effort：Windows
僅支援唯讀位元、外掛檔案系統可能拒絕 `chmod`，失敗不影響啟動）——**開啟後即時收斂一次，並在 schema/seed 啟動寫入完成後再收斂一次**
（sidecar 為首次寫入時惰性建立，單次開檔時點收斂不到）；`.env.example` 已有 `BNB_DB_PATH` 說明；
測試第三案例驗證臨時 DB 檔案 mode = `0600` 且（sidecar 存在時）`-wal`/`-shm` 同為 `0600`（平台差異已處理；3
次連跑一致）；`server/README.md` Docker 權限註記已同步

### 變更 45 — 根目錄 `README.md`（2026-12-10 本輪，**缺失→已補齊**）

儲存庫根原無 README，GitHub 進入頁無說明；新增繁體中文根 README：專案定位（非官方逆向重構、互通性研究）、
目錄結構、快速開始、誠實聲明（無 Windows 實機／官方資料／SSO 金流／客戶端信任模型）與盤點文件索引；**不**
新增徽章（repo URL 未定）

### 變更 46 — 第二輪深掃（2026-12-10 本輪續，交叉覆核）

① `Math.random` 全庫 **0**（authKey／禮包抽獎／房間 randSeed 皆 `node:crypto` CSPRNG；`allocateAuthKey` 31-
bit 空間＋nonce 碰撞重試）；② 104 個 `catch` 逐一分類：**0** 個無註解裸空 catch、**0** 個無語句空 catch；③ `JSON.parse` **2**
處皆 try/catch 保護；④ `while (true)` **2** 處皆有有界出口（framing 單調消耗緩衝／FxLang `lcid==0`
終止或拋出）；⑤ `as unknown as` / `as never` **0**；⑥ `setInterval/setTimeout` 全數 `unref()`（例外僅 udp.ts
cleanupTimer 之 `clearInterval` 於 `close()`、smokeProbe 為一次性 CLI）；清理路徑＝`stopAll`（server.ts `orphanReapTimer`
/`idleTimer`/`maintenanceTimer`/`gracefulDrainTimer`）→ `world.clearAllTimers()`→`clearRoomTimers()`
/`clearSquareBombTimers()`（`matchLoadTimer`/`matchTimeoutTimer`/`matchReturnTimer`/`matchForceReturnTimer`/S
quare bomb fuse timers）＋ `cleanupSession`（server.ts：`world.removeSession`→`unindexSessionAuthKeys`、`clearTxQueue`
、`leaveCurrentRoom`／`leaveSquare` 聯動）＋ `net/session.ts` `close()`（`closed=true`、`clearTxQueue`、`socket.end()`
、觸發 `onClose`）＋ `leaveSquare`（square.ts 325 行 `clearSquareBombTimers`）＋ udp relay `close()`
（`clearInterval`）。**2026-12-10 本輪第三續全文定量覆核：全 `src/` 共 20 個 timer 建立點逐一對應清理點，0 遺漏**
（先前誤寫之 `world.resetMatchTimers` 不存在，已更正；原記錄出於記憶推斷，非常數事實）；⑦ `process.env`
直讀僅 `config.ts`（含 `process.env` 預設參數注入點）與 tools；⑧ `unhandledRejection` 記録後續跑、`uncaughtException` →
WAL 安全關閉＋exit(1)；⑨ `bun install --frozen-lockfile` 與 `bun run typecheck`、`admin check-config config.example.json`
（exit 0，FX 資產 12/12）實機驗證通過；⑩ `.dockerignore`／compose build context（`server/`）正確排除 `node_modules`
/`tests`/`.env`/`data/*.db`，根 `.github/` 不進映像；⑪ host-authoritative
位置物理仍為**刻意架構限制**（SERVER_AUDIT #13/#28、README Phase 172–173），非缺漏；⑫ FK/chmod 相關 13
次重跑統計更新（見 §G-40）

### 變更 47 — 第三輪交叉覆核與倉庫整理（2026-12-10 本輪續）

① 一次性失敗追查：再 5 次完整 `bun test` 全綠（FK pragma 之後共 **18 次重跑、17 綠、1 次未定位失敗**，
該失敗無日誌殘留，判定為冷啟動重編譯下時序瞬態；已如實揭露，不虛報）；② 高訊號密鑰掃描全庫 **0**
（`PRIVATE KEY`/AWS/GitHub/Slack/OpenAI/Google 鍵型）；③ Docker `HEALTHCHECK` 內嵌 bun 探針實機執行驗證：
可解析、死埠 exit 1（非 SyntaxError）；④ `CA.exe.c` 實測 **0 CR bytes**（純 LF，`.gitattributes` 安全）；⑤
新增 `.gitattributes`（二進位標記 `*.exe/*.dll/*.ssd/*.idx/*.idd/*.zip/*.fft/*.bik/*.asi/*.des/*.lnk`；文字 `eol=lf`）
與 `.editorconfig`（root/utf-8/LF/2-space/final-newline）——**倉庫原本兩者皆缺**；⑥ CI 工作流補 `timeout-minutes: 20`；
⑦ 覆核 `git diff`（追蹤檔變更 **0**；全部成果為新增 untracked 檔，git 僅含 33 個初始客戶端二進位）；⑧ 未擅自 `git add`
（曾誤觸 `git add --renormalize` 後已立即 `git reset` 還原為全未暫存狀態）

### 變更 48 — CI 鏈路實證與 git 屬性全覆蓋（2026-12-10 本輪第二續）

① 確認測試資產路徑 `join(import.meta.dir, "..", "..")` 與 CWD 無關（`server/tests/../..` = repo root，
追蹤資產齊備）→ CI 之 `bun test` 可找到資產；② 本地已依序實證 `bun install --frozen-lockfile`（exit 0）→ `bun run typecheck`
（exit 0）→ `bun test`（224/224 ×3）——GitHub 端實機仍屬環境限制（從未執行）；③ `.gitattributes` 後全數 **33/33 追蹤檔屬性定案**
（0 未分類；`CA.exe.c` `text eol=lf`，其餘 `binary`）；④ 除 `handleRaceCheckpoint`（客戶端 HUD 計數、
權威驗證刻意不實作且零隱藏 TODO——全 src 唯一 `not yet implemented` 命中，且為文件化設計）外，src
無任何『暫時／簡化／未完全』標記；⑤ §H 兩處 223 殘留（本輪前快照）已內嵌標註現行 224/48,769；⑥ 追蹤檔異動 `git diff`
恆為 **0**

### 變更 49 — 實機啟動端對端探針（2026-12-10 本輪第二續，**先前從未實跑**）

以 `startBnbServer` 綁定 `127.0.0.1:3838..3850`＋metrics `:18099` 實際啟動：`/health` 回 `{status:"ok",protocolVersion:34}`
；`/metrics?format=prom` 輸出恰 **37** 個 `# TYPE bnb_*`（與文件一致）；UDP 探針 `03 00 05 a6` → 回 `03 00 02 b3`；
`bun src/tools/smokeProbe.ts --json` **7/7 PASS**（udp-probe／tcp-login ver=34 ssdSync=[192,2,1,51]／tcp-
channel／tcp-shop／tcp-square／http-health／http-metrics）；SIGTERM 後 `server.stopping signal=SIGTERM`
乾淨停止且 port 釋放；**即時實測新建 DB 檔 mode = `0600`**（`-rw-------`，實證 FK 修復相關權限硬化生效）；
順帶全文精讀 `session.ts`／`server.ts`／`udp.ts`（FIFO 佇列上限 256／TX 4 MiB／O(1) 攤銷 flush／`unref`
全清理／`timingSafeEqual` metrics token／UDP IP-匹配 TCP 會話＋同房間共置＋PPS 限制——無發現缺陷）；`git fsck --full`
exit 0（0 損壞物件，（先前記錄之 dangling blob 於本輪第五續 `git fsck --full` 複驗時已完全消失、輸出為空——
倉庫現況完全乾淨））；`git check-ignore` 確認忽略規則正確；CI YAML 以 **bun YAML loader 真實解析**（5 steps、
1 job、`on.push.branches=[master]`、`pull_request` 空值＝預設啟用）✓

### 變更 50 — Timer 全量定量覆核＋文件更正（2026-12-10 本輪第三續）

全 `src/` **20 個 timer 建立點**逐一對應清理點：`matchTimeoutTimer`
／`matchReturnTimer`／`matchForceReturnTimer`（game.ts，皆 `unref`，經 `clearRoomTimers` 清理，重建前置
clear）；`matchLoadTimer`（room.ts `unref`，重建前置 clear＋`game.ts` map-load 完成／settle 時清）；Square
bomb `fuseTimer`（square.ts `unref`，callback 自刪＋`clearSquareBombTimers` 清）；udp.ts `cleanupTimer`
（`unref`，`close()` `clearInterval`，綁定後才啟動避免失敗 bind 洩漏）；server.ts `orphanReapTimer`
／`idleTimer`／`maintenanceTimer`（15s 掃蕩，皆 `unref`，`stopAll` `clearInterval`）
／`gracefulDrainTimer`（`unref`，`stopAll` `clearTimeout`）；`smokeProbe.ts` 為一次性 CLI（路徑皆 `clearTimeout`）。
**0 遺漏、0 非 unref timer**。同輪更正 `SERVER_AUDIT.md` L65/L71/L76 三處 221-era 數字：改以 supersession
note 標明現行 **224/48,769/4 檔**（歷史記錄保留不改）；更正本表 #46-⑥ 原誤寫之 `world.resetMatchTimers`
（不存在之函式，出於記憶推斷）為上述實測路徑；全文確認 `cleanupSession` 位於 server.ts、`session.ts close()`
實際語意（`closed`／`clearTxQueue`／`socket.end()`／`onClose`），不再以記憶推斷行事

### 變更 51 — 第七輪全讀＋倉庫衛生覆核（2026-12-10 本輪第四續）

**零發現缺陷**，新增交叉驗證全部通過：① S-Box 內嵌表 **SHA-256 即時複核**——`S_ENC`＝`6eee07…b55fabfe`、`S_DEC`
＝`89a66b…0b331d7`（各 4096 B）與檔頭文件逐位一致（此前僅靠人眼比對，現以程式驗證）；② `crypto/framing.ts`
／`xorCbc.ts`／`crc.ts`／`cp950.ts`／`sbox.ts`／`channelIdentity.ts`／`clientLimits.ts`／`util/net.ts`／`util/logger.ts`
／`index.ts` **全文精讀**——lead-byte 狀態機、RX 緩衝上限（256 KiB／client 512 KiB）、CRC-8/32 注入範圍檢查、CP
950 超大位元組截斷安全、`exit` 三路徑（SIGINT/SIGTERM/uncaughtException）皆檢視通過；③ router.ts
全分派鏈＋`default:` 記錄未知 opcode、無 fall-through；④ **全樹 CRLF 掃描 0 命中**；⑤ `find src -name '*.ts'`
＝**37 檔／35,889 行**（當時值；現行 35,901 行，見 #58）；⑥ `git ls-files`
逐一列舉＝**33**（全為原始客戶端二進位+CA.exe.c）；⑦ root `assets/` 與 `server/assets/` `diff -rq` 無差異（93 KB
完全重複，**已於 #72 裁定刪除**）；⑧ `admin check-config config.example.json` 重跑 **exit 0**（Fx 資產 12/12、
guild/prizePools 段落輸出正常）；⑨ 單字邊界 TODO/FIXME/XXX/HACK/WIP＝**0**；`eval(`/`child_process` 僅 tests
以 `Bun.spawnSync` 使用（合規）；無硬編碼外部 IP；`CA.exe.c` 行號引用最大值 715,171 ≤ 796,228；⑩ `server/data/`
不存在於工作樹（DB 從不落盤於 repo）

### 變更 52 — 沙箱快照重建後復原＋測試衛生小修（2026-12-10 本輪第五續）

**環境事件**：本輪執行中沙箱自快照重建（全檔 mtime 重置），`node_modules/` 依快照排除規則消失；以全域 `bun@1.4.5`
（npm registry 安裝，不動任何 lockfile/package.json）＋ `bun install --frozen-lockfile`（**8 packages**）
復原，重驗 `tsc --noEmit` **0 errors**、`bun test` **227 pass / 0 fail / 48,773 expects / 4 檔**（78.70 s）。**測試衛生**
：`e2e_server.test.ts:17680` 固定路徑 dummy 參數 `/tmp/p66.db` → 改為 `/tmp/p66_backup_reject_${Date.now()}_${performance.now()}.db`
（此案例預期 `assertCommandMaxPositional` 直接拒絕、**永不觸碰檔案系統**；現行 `/tmp/p66.db` 不存在、
亦未曾被建立；改動僅去除理論上共用路徑覆寫風險）。**tests_backup/ 位元級定論**：6
個檔案全部與倉庫內對應檔**位元相同**（4 個 `.ssd` ≡ root；`config.example.json` ≡ `server/config.example.json`；
`config.json` 為弱 Argon2id 舊 dev 設定、無密鑰）——**零唯一資料，刪除候選——已於 #72 依使用者裁定刪除**。**git fsck --full 現況：exit 0 且輸出為空**
（先前記錄之 dangling blob 已不存在；倉庫完全乾淨）。補充：tests 全套全文掃描**無** `test.only`
／`.skip`（唯一命中為 `sendShopExit(` 子字串誤報）、無 vacuous `expect(true)`；4 處 `/tmp/bnb_*_${Date.now()}.db`
遷移測試均有 `unlink` 清理（含 `-wal`／`-shm`）

### 變更 53 — 覆蓋率實測＋ Phase 146 逾時修正（2026-12-10 本輪第六續）

`bun test --coverage` 首跑**抓到先前未曾暴露的問題**：測試「162) Phase 146（real 12,351-file --deep asset
audit）」在 `--coverage` 插樁下超過 Bun 預設 5 秒逾時而 fail（`proc.exitCode` 為 null → 48,637 expects、1
fail＋1 error）；以 **per-test 30,000 ms 逾時**（bun `test(name, fn, timeout)` 第三參數，語意不變）修復後：`bun test --coverage`
→ **rc=0、224 pass / 0 fail / 48,769 expects**；一般 `bun test` 複驗 **224 pass / 0 fail**。**覆蓋率基線（本輪實測）**
：全部檔案 **95.93% line / 93.68% function**；`sbox`／`xorCbc`／`crc`／`cp950`／`clientLimits`／`market` 等
100%；最低者 `makeMultisvr.ts` 75.00/64.71、`smokeProbe.ts` 80.65/85.20、`adminCli.ts` 82.98/69.
60（多數未覆蓋行＝離線 CLI 錯誤分支）、`server.ts` 86.96/87.56、`packet.ts` 88.00/93.96、`packArchive.ts` 86.
00/85.56（缺行皆錯誤/防禦分支，非缺失功能）。**環境提醒（本輪復發）**：沙箱每輪重建後 `/usr/local/bin/bun`
消失、`node_modules/` 不在快照中——每輪需 `npm install -g bun@1.4.5`＋`bun install --frozen-lockfile`（皆數秒，
registry.npmjs.org）；workspace 內之 untracked 檔案（含本輪測試逾時修正）均持久化。另已精讀 `packet.ts`
／`smartStream.ts`／`structs.ts`（前段）全文：上限檢查、bounds check、OLE DATE／SYSTEMTIME 編解碼、CS
lotAccessory 上限皆檢視通過

### 變更 54 — 第十輪覆核（2026-12-10 本輪第七續）

① 全 src **「缺失未實作」語意掃描**（`not[- ]implemented`／`unimplemented`／`placeholder`／`not yet written`
等，不分大小寫）：僅 **1 命中**——`game.ts handleRaceCheckpoint`（客戶端 HUD 計數，權威競速驗證**刻意不實作**、
router 已連結、註解化文件），與 #48 結論一致，無其他隱藏缺口；② **S-Box 與 `CA.exe.c` 交叉驗證的極限**：`CA.exe.c`
僅以符號 `byte_8CE480` 引用 S-Box（資料段，反組譯文本不含表內容）→ 現有證據鏈＝檔頭 SHA-256 ↔
內嵌表一致（4096B×2，本輪第四續程式複核）＋`sbox.ts` **100% 覆蓋**＋加解密往返測試，已達可驗證上限；③ **連續 2 次完整 suite 復跑（本 session 第 27／28 次全綠）**
（28 次中唯一歷史失敗仍為 1/18 藍窗記錄，不掩蓋）；④ `git status --short` 恆 **34 個 untracked 頂層項目、0 個 tracked 修改**
；`packArchive.ts` 為 `packSubformats`＋`spritePng` 之 façade（`export *`），12,351 檔深度審計＋APNG/PNG
編碼測試全綠；⑤ 兩份 README 記錄 `--coverage`；⑥
環境重建復原程序（`npm install -g bun@1.4.5`＋`bun install --frozen-lockfile`）已成每輪必做項並如實記錄

### 變更 55 — 第十一輪安全/一致性終局掃描（2026-12-10 本輪第八續）

① **SQL 注入終局掃描**：全 src 搜尋 `(query|prepare|exec|run)(`＋樣板字串 `${` → **0 命中**
（所有查詢皆參數化；`db-check`／`run-maintenance` 等動態片段先白名單後組合，已於 #45 確認）；② `process.env`
直接讀取僅見於 `config.ts` 與 `tools/`（**0** 例外）；③ `parseInt(` 無理數值進制參數＝**0**（唯三處 `16`
進制均明示）；④ 全倉機密終局掃描（`BEGIN *PRIVATE KEY`／`AKIA*`／`ghp_*`／`xox*-*`／`AIza*`）→ **0 命中**；⑤
docs/README/CI/compose/Dockerfile 之 `TODO|FIXME|XXX|HACK` 字面命中皆為「本文件記載 TODOs=0」
之自指陳述或歷史敘述，**無任何未完成項目**；⑥ **54 空號 vs 50 未文件化空號**口徑覆核：二者一致（54 = 331
文件化外之全空號；其中 4 條相容 ack `35/36/37/197` 計入 331 且伺服器實送，50 = 餘），`00_INDEX.md`
／`PACKET_PROTOCOL.md`／`FINAL_AUDIT_REPORT.md`／`SERVER_AUDIT.md` 四處口徑相符；⑦ `PACKET_PROTOCOL.md`
全文件複核（file size `5,244,882` B、`796,228` 行、32,625 函式、TV1..TV7、235 C→S/332 S→C 口徑皆與現況一致）

### 變更 56 — 第十二輪資料庫 Schema 全文＋環境變數一致性＋鬆散比較終局掃描（2026-12-10 本輪第九續）

① **`schema.sql` 全文精讀（221 行）**：`journal_mode=WAL`／`synchronous=NORMAL`／`foreign_keys=ON`；**18 個 REFERENCES、17 個 ON DELETE
 CASCADE**
（與 FK pragma 回歸測試口徑一致）；`characters UNIQUE(account_id, slot_index)`、`macros CHECK(slot_idx 0..7)+PK(char_id, slot_idx)`
、`qmark_daily PK(char_id)`；所有唯一文字鍵 `COLLATE NOCASE`；**17 個 INDEX** 覆蓋熱查詢路徑（exp/wins 排行、
guild points 排行、FK join 欄、expire 清掃、market status/cat）——schema 與 `database.ts` 遷移路徑、FK
測試一致，**零缺陷**；② **環境變數 1:1 對帳**：`config.ts` 實際讀取 **51 個** env var（49 個 quoted
token＋未加引號之 `process.env.BNB_CONFIG_FILE`／`nonEmptyEnv("BNB_METRICS_TOKEN")`）——**全部**存在於 `.env.example`
（**0 缺失、0 多餘**）；3 個形似 env
的識別字（`BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS`）實為**匯出常數**而非 env var，
正確未列入 `.env.example`；`docker-compose.yml`／`Dockerfile`／README 亦涵蓋；③ **鬆散 `==`/`!=` 終局掃描（含字串/註解剝離 python 過濾）**
：實際 TS 程式碼 **0** 命中（22 個命中全為 SQL 樣板字串或 `/* */` 區塊註解）

### 變更 57 — 第十三輪全文精讀收尾＋倉庫組織預覽＋乾淨鏈重建實測（2026-12-10 本輪第十續）

① 全文精讀 **`structs.ts` 剩餘 ~700 行**（writeGameResultForMode 全 Mode 分派、`parseWindowsSystemTime`
跨月進位驗證、`writeInventoryItem` remainHours=0-expired 歸零、`writeSetPlayer`/`makeSlotState3` 位元欄位）＋ **`market.ts`（336 行）**
（二 P 嚴格 uid 解析、預設拒絕未知/裝備中/過期/不可上架物品、所有入口速率閘門）＋ **`lobby.ts`（458 行）**
（邀請 32 筆上限、Square redirect fail-closed 多層 fallback、reservation 檢查）——**三檔零缺陷**（自此 `codec/`
／`handlers/market`／`handlers/lobby` 全文讀畢）；② **.gitignore 硬化**（新增 `.idea/`
／`.vscode/`／`*.swp`／`*.swo`／`Thumbs.db`／`coverage/`）；③ **`git add -A --dry-run` 精確預覽（僅 listing、未 staged）**
：108 個將被加入檔＝**71 個應提交**（`server/` 51、`docs/` 13、根文件 5、`.github/` 1、`.gitignore` 1）＋ **37 個應排除**
（root `assets/` 4、`server/assets/` 4、`tests_backup/` 6、root 暫存
23＝`fix_*.ts`×3／`*.patch`×15／`patch_all_tests.patch`／`run_test_server_cwd*`×2／`test_wrapper*`×3／`C`×1）——
兩條裁定路徑皆已量化；④ **從零乾淨鏈重建實測**（`rm -rf node_modules` → `bun install --frozen-lockfile` 8
packages → `tsc` 0 → `bun test` **224 pass / 0 fail / 48,769 expects**）——與 CI YAML 步驟逐字等價

### 變更 58 — 第十四輪未用匯出分析＋BomberAttr 上限實作＋連結/行號複驗（2026-12-10 本輪第十一續）

① **全庫未用匯出掃描（664 個 export）**：僅 `TW_V34_BOMBER_ATTR_COUNT` 零外部引用——惟其為 #31 已裁定之 Phase
157 文件化公開常數（`09` 文件 Phase 157 段落引述），**保留不刪**；改為**實作化**：`crypto/packArchive.ts`
新增 `MAX_BOMBER_ATTR_ENTRIES = 32` 並於 `parseBomberAttr` 迴圈強制（超過 32 筆即拋出 `BomberAttr exceeds fixed 32-entry CBomberAttr table`
）——真實 TW v34 表（16 筆）不受影響，誤造/毀損表無法產出超過客戶端固定 `CBomberAttr` 32 格之條目；`common.ts`
常數 doc-comment 註明強制點。② **markdown 連結終局複驗（剝離 code span/fence 後）**：30 個 path-like 本地連結 **0 斷鏈**
（5 個先前命中皆為表格內 `[+188](0=min,1=max)` 式欄位標注之假陽性）。③ **行號引用覆核**：`world.ts:706/1599`、`square.ts:325`
、`game.ts:1693..1697`、`udp.ts:351`、`router.ts:368` 全部仍精確有效。④ 所有 edited
檔案尾端皆以換行符結尾（7/7）。⑤ 全迴圈重驗：`tsc --noEmit` **0 errors**、`bun test` **224 pass / 0 fail / 48,769 expects**
（含 `--coverage` 模式此前同綠）。**本輪兩檔源碼更動後現行：37 檔／35,901 行**（+12 行）

### 變更 59 — 第十五輪覆蓋率複驗＋CI 觸發缺口修補（2026-12-10 本輪第十二續）

① **`bun test --coverage` 重跑**：All files **95.93% line / 93.68% function**（與文件記錄一致；`packArchive.ts 86.00/85.51`
、`common.ts 97.30/93.41`——本輪 BomberAttr 上限程式覆蓋於測試內）；224/0/48,769。② **無 skip 測試**：`test.skip`
/`describe.skip`/`xit`/`xdescribe` 單字邊界掃描＝**0**（先前命中皆為 `sendShopExit(` 子字串假陽性）。③ **測試 `/tmp` 路徑**
：全部 `Date.now()` 節制之暫存檔，符合沙箱慣例（非 repo 硬編碼路徑）。④ **`git ls-files` 大檔覆核**：33
檔中最大 `EmoTE.idd` 84,888 KB（屬原始客戶端資產，刻意保留）。⑤ **CI 觸發缺口**：`.github/workflows/ci.yml`
原 `push: branches: [master]`——**本專案為 `arena/*` 工作分支，commit/push 後 master 觸發不到、CI 等於不會在合併前跑**
；已改為 `branches: ['**']`（push 即跑，PR 亦跑）。**注意**：CI 仍未於 GitHub 實跑（零 commit）；
本改僅讓觸發語意正確。

### 變更 60 — 第十六輪實機啟動端對端探針複驗（2026-12-10 本輪第十三續）

前輪 smokeProbe 僅為文件記載、本輪**實際重跑**：以臨時 `BNB_DB_PATH=/tmp/bnb_smoke_verify_1549.db`、`BNB_METRICS_PORT=9099`
、專用連接埠（1833x/18350 段）啟動 `src/index.ts` → 啟動日誌確認八個監聽埠（5 TCP＋UDP probe＋UDP
relay＋metrics）bound 0.0.0.0＋`Auto-Register ON`＋`insecure_defaults` WARN 如實列出 7 項風險 ⚠️ → `smokeProbe --json`
：**7/7 PASS**（udp-probe `030002b3`、tcp-login `ver=34 ssdSync=[192,2,1,51]`、tcp-channel/shop/square `ver=0/34 isLogin=false`
、http-health 200、http-metrics 200）→ `/metrics?format=prom` **恰 37 個 `# TYPE`**（與 README 記載一致）→ DB
檔案 **mode 600** → SIGTERM **乾淨停機**（`server.stopping signal=SIGTERM` 日誌）→ 臨時 DB 已刪除。**README 的「實機啟動端對端探針 7/7 PASS」宣稱現已逐項重現**
，非僅轉述歷史紀錄

### 變更 61 — 第十七輪機密/工具鏈/資產位元組複驗（2026-12-10 本輪第十四續）

① **機密掃描**（`password|secret|api_key|token|private_key := "…≥8字元"` 形）：僅 `tests/e2e_server.test.ts`
之測試夾具（metrics token/`pw\x07\x7f1` 等），**0 個真實機密**；`.env`/`server/.env` 本地檔案不存在、`.gitignore`
已涵蓋。② **`admin check-config config.example.json`**：exit **0**，
輸出完整（`squareEntry #99 implicit advertised=5`、`shopItems 21`、fxAssets **12/12**）；**不存在的路徑**正確
exit **1**（`ENOENT` 訊息）。③ **JSON 合法性**：`server/config.example.json`／`package.json`／`tsconfig.json`
三檔皆 parse OK（`tests_backup/` 排除）；`.gitattributes` 將 `*.ts/.json/.md/.yml` 強制 LF（客戶端二進位 `*.exe/*.ssd/*.idd...`
標 binary）。④ **tracked 大檔**：最大 `EmoTE.idd` 84,888 KB（原始客戶端資產，刻意保留）。⑤ **34 個 untracked 頂層項目逐一列舉**
：與 #57 dry-run 分類完全一致（23 root one-off＋`tests_backup/6`＋`assets/`
重複＋`.github`/`.gitignore`/`docs`/`server` 等）；`bun.lock` 7,498 B 將入版控。⑥ 全迴圈重驗：`tsc --noEmit`
0 錯誤、`bun test` **224 pass / 0 fail / 48,769 expects**

### 變更 62 — 第十八輪 Docker 建置期產物＋HEALTHCHECK 腳本實驗證（2026-12-10 本輪第十五續）

Docker daemon 不可用，改以沙箱直接驗證等價路徑：① **Dockerfile build-time
 步驟**：`bun run make-multisvr --host 127.0.0.1 --port 3838 --out /tmp/ms_verify.ssd`
→ **25 B、md5 `4e1c25676a29b336c8c0bbf9ee9a9d76`**（與 #28 記載及本地檔一致）。② **Dockerfile HEALTHCHECK 腳本實測**：
於臨時實例（1834x 段、metrics 9098）以該腳本原樣（僅埠替換）執行 → **exit 0**（TCP connect ✓、UDP probe 回應
hex `030002b3` ✓、`/health` HTTP 200 ✓）；**負測試**（關閉埠、metrics 停用）→ **exit 1** ✓。③ `docker-compose.yml`
與 Dockerfile 之 production-safe 預設逐項一致（`BNB_AUTO_REGISTER/ALLOW_BEANFUN/...=false`、Argon2id 19456 K
iB/2、`MIN_PASSWORD_LEN=8`、`IDLE/MAINTENANCE_INTERVAL_MS=300000`、`read_only`
/`no-new-privileges`/`cap_drop ALL`、15 個 `BNB_CONFIG_FILE`-可覆寫欄位留空）。④ 臨時 DB/ssd 已刪除；實例 SIGTERM
乾淨停機

### 變更 63 — 第十九輪 BomberAttr 上限專屬回歸測試＋現行數值口徑全同步（2026-12-10 本輪第十六續）

① **新增 3 個專屬測試**（`tests/crypto_codec.test.ts`）：(a) 32 筆恰好解析且全欄位正確、(b) 33 筆第 33
 筆即拋 `BomberAttr exceeds fixed 32-entry CBomberAttr table`
、(c) 截斷尾筆仍拋截斷錯誤 → 本輪新實作之 #58 上限現有**正向＋反向＋截斷**三面覆蓋；suite 由 224 → **227 pass**
／48,773 expects。② **現行數值口徑全同步**（227 pass / 48,773 expects / 4 檔／覆蓋率 **96.05% line / 93.69% function**
／`packArchive.ts` line 86.00→function 85.70）：`README.md`、`server/README.md`、`FINAL_AUDIT_REPORT.md`、`docs/SERVER_AUDIT.md`
（3 處）、`docs/EXHAUSTIVE_INVENTORY.md`（現行數據段 4 處同步）；各階段歷史戳記（#53/#57/#58/#61 等）
保留不改。③ `bun test --coverage` 重跑：All files **96.05 / 93.69**、227/0；一般 `bun test` 227/0、`tsc --noEmit`
0 錯誤

### 變更 64 — 第二十輪 git 物件完整性＋乾淨鏈重建複驗（2026-12-10 本輪第十七續）

① **`git fsck` 全量**：exit **0**；**75 個 dangling blob**（unreachable by definition；研判為早期 `git add -A` →
`git reset` 週期殘留，`git update-index --refresh`/`gc` 可清理但**需使用者裁定**，不擅自改寫 `.git`）；HEAD→`.git`
無損毀。② **盤點文件行號格式檢查**：`## ` 節段各自獨立編號（#1–14 於 §C/§E/§G 並存屬**節段內編號設計**，
非重複行；§G 為全量 #1–#63）。③ **乾淨鏈重建**：`rm -rf node_modules` → `bun install --frozen-lockfile`
（**8 packages**，全來自 lockfile）→ `tsc --noEmit` **0 錯誤** → `bun test` **227 pass / 0 fail / 48,773 expects**
（80 s 級）——#63 之數值於全新安裝後重現。④ untracked 頂層項目 **34** 不變、tracked diff **0**

### 變更 65 — 第二十一輪文件現行數值口徑掃蕩＋suite 穩定度重驗（2026-12-10 本輪第十八續）

① **全倉 `224 pass`／`48,769`／`95.93`／`93.68` 掃盪**：`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md`
現行數值覆核段（原為 224/48,769）→ 同步為 **227 pass / 48,773 expects**；其餘命中全為各階段歷史戳記（§G #
48/#50/#53/#57–61、`FINAL_AUDIT_REPORT.md:3,73`）——刻意保留（文件設計為保留歷史原貌；現行值集中於 root/server README
與各 supersession 段落）。② **`bun test` 連續 3 次完整重跑**：227 pass / **0 fail** each（84 s 級）——含 #40
記載之唯一歷史 1/18 瞬態，連續復現全綠；瞬態記錄維持不掩蓋。③ tracked diff **0**、untracked 頂層項目 **34**
不變

### 變更 66 — 第二十二輪首次 commit＋推送 GitHub（2026-12-10 本輪第十九續；使用者裁示「每輪結束後推送到 github」）

① **`server/assets/*.ssd`（4 檔）位元組相同於 repo root 已追蹤之 `csysstr/filterstr/fxdynimginfo/multisvr.ssd`**，
且 `BNB_ASSETS_DIR` 預設 `..`（repo root）、Docker 掛載 `/assets`、
全倉**無任何程式碼/文件引用 `server/assets/`** → 排除出 commit（不重複入庫）。② **commit 範圍 = 71 檔**：
server 51（38 src＋4 tests＋9 根層 server 檔，**不含** 4 份重複 .ssd）＋docs 13＋root
3（`README.md`／`PACKET_PROTOCOL.md`／`FINAL_AUDIT_REPORT.md`）＋dotfiles
3（`.editorconfig`／`.gitattributes`／`.gitignore`）＋`.github/workflows/ci.yml` 1。③ **排除 37 檔**
（維持未入庫、**不刪除**——待使用者刪除裁定）：root one-offs 23＋`tests_backup/` 6＋root `assets/`
4＋`server/assets/` 4。④ push 至 `origin arena/4d7fcb9c-bnb-tw-34`（branch 狀態 active；master 不動）。⑤
commit 前重驗：`tsc` 0 錯誤、`bun test` 227 pass / 0 fail / 48,773 expects

### 變更 67 — 第二十二輪補遺：遠端分支整合＋首次推送成功（2026-12-10 本輪第十九續，使用者裁示推送）

初次 `git push` 被拒（remote `arena/4d7fcb9c-bnb-tw-34` 位於 `bd30d9b`＝origin/master 尖端，PR #1–#5 版本）→ **深抓取 master 全量歷史**
後確認本地根 `f31c03f` 為 master 真正先祖（淺克隆曾致 `git log` 截斷）→ 本地與遠端**平行演化、互有所長** →
以**合併**（非強制覆寫）整合：31 個 add/add 衝突逐檔解決——文件/測試/Dockerfile/structs.ts(TV1)/login.ts(S→C 4
已修 9 個多餘位元組，比遠端更新)/database.ts(FK+0600)/packArchive.ts(BomberAttr 32 上限)
等**採本地**（近二十輪審計強化）；遠端加法性變更**手動移植**（`NATION_TW=8`、`QUEST_MAP`
/`MAP_DEF_MAP`/`applyChatFilter`、`broadcastRoomListDeltaOrFull`）；遠端獨有 `fix_docs.ts`
/`fix_externalConfig.ts`/`fix_game.ts`（位元組同本地原 untracked 備份）與 `server/data/multisvr.local.ssd` 隨
merge 納入追蹤。合併後 `tsc` 0 錯誤、`bun test` **227 pass / 0 fail / 48,773 expects** → 產生 merge commit `2788458` →
**push 成功 `bd30d9b..2788458 arena/4d7fcb9c-bnb-tw-34`**。untracked 現為 **23**（＝root one-offs 20＋3
個未入庫目錄 `assets/`/`server/assets/`/`tests_backup/`）

### 變更 68 — 第二十二輪 CI 於 GitHub 實跑結果（2026-12-10 本輪第十九續）

推送觸發 `CI` workflow（`branches: ['**']` 生效）：**merge commit `2788458`** 之 run `48597890504` 與 **docs commit `fb72df1`**
之 run `48597930771` 皆 **conclusion=success**（`build-and-test` job：checkout → bun 1.4.5 → `bun install --frozen-lockfile`
→ `bun run typecheck` → `bun test` 全綠）→ **「CI 從未於 GitHub 實跑」之誠實聲明現已結清**。唯一標注：Node.js
20 deprecated（強制轉 Node 24；actions/checkout@v4 僅警示，非失敗）。GitHub 端測試含 225+3 新回歸測試、B
omberAttr 上限、FK pragma 等全數通過

### 變更 69 — 第二十三輪沙箱快照回滾恢復＋全倉重驗（2026-12-10 本輪第二十續）

**事件**：本輪開始時沙箱自先前快照重建——本地 `arena/4d7fcb9c-bnb-tw-34` 分支指針回退至 `f31c03f`（Initial
commit）、所有檔案退回 untracked 狀態；惟**工作樹內容與遠端 tip `c845463` 位元組一致**（逐檔 `cmp` 抽驗 `server/README.md`
、`config.ts`、`packArchive.ts`、`database.ts`、`crypto_codec.test.ts`、`EXHAUSTIVE_INVENTORY.md`、`ci.yml`、`fix_docs.ts`
、`multisvr.local.ssd` 全 IDENTICAL），且遠端（GitHub）完整保有 `c845463`。**處置**：`git fetch` 重建遠端追蹤
ref → `git diff c845463` 確認無遺失 → `git reset --hard c845463`（HEAD 回歸 `c845463`，23 個 untracked
暫存檔保留不動）→ `npm install -g bun@1.4.5`（bun 二進位再遺失）
＋`rm -rf node_modules`＋`bun install --frozen-lockfile`（8 packages）→ `tsc --noEmit` 0 錯誤 → `bun test` **227 pass / 0 fail / 48,773
 expects**
。**無資料遺失**；遠端/CI 記錄不受影響

### 變更 70 — 第二十四輪 GitHub 全新 clone 重現驗證（2026-12-10 本輪第二十一續）

`git clone --depth 1 --branch arena/4d7fcb9c-bnb-tw-34 https://github.com/chuicb/BnB_TW_34.git /tmp/bnb_clone_verify` →
 HEAD=`4a1d674`（與本地一致）→ `bun install --frozen-lockfile`（8 packages）→ `tsc --noEmit` 0 錯誤 → `bun test` **227 pass / 0 fail / 48,773
 expects**（76 s）——**遠端可獨立重現的乾淨鏈證明**（與 GitHub CI 四次 success 互相印證）。`smokeProbe` 對無伺服器實例如實回報 FAILED（0/5；非缺陷——探針需對運行中實例，見 #60/#62 之
 live 驗證）。clone 已清理（`/tmp/bnb_clone_verify` 已刪）

### 變更 71 — 第二十五輪分支掃描收尾（2026-12-10 本輪第二十二續）

① **追蹤檔全量敏感掃描**：`git ls-files` 篩 `.env$/secret/credential/private/*.key/*.pem` → **0 命中**；`.github/workflows/`
僅 `ci.yml`；3 個遠端併入之 `fix_*.ts` 內容掃描（`password|secret|token|http`）→ **0 命中**。② **分支 upstream 設定**
：`git branch --set-upstream-to=origin/arena/4d7fcb9c-bnb-tw-34` ✓。③ **本分支相對 master（`bd30d9b...HEAD`）淨增量**
：37 檔、**+951 / −218**（dotfiles、ci.yml、FK pragma＋0600＋FK 測試、BomberAttr 上限＋3 回歸測試、e2e 204
行差異、docs rows 40–70、README 等）——此為本分支相對遠端 master 的實質變更量；其餘 66 檔與 master
一致（平行部分已於 merge 消解）。④ untracked 維持 23

### 變更 72 — 第二十六輪沙箱快照二次回滾恢復＋使用者裁定執行：刪除 23 項未入庫暫存物、LICENSE 決議不加入（2026-12-10 本輪第二十三續）

① **再次回滾**（ask_user 回合後觸發）：HEAD→`f31c03f`、origin refs 遺失；工作樹內容與遠端 tip `a55595b` 逐檔 `cmp`
全 IDENTICAL → `git fetch`＋`git reset --hard origin/arena/4d7fcb9c-bnb-tw-34` 恢復 → `bun` 二進位遺失 → `npm install -g bun@1.4.5`
＋`rm -rf node_modules`＋frozen-lockfile（8 packages）→ `tsc` 0 錯誤 → `bun test` **227 pass / 0 fail / 48,773 expects**
。**無資料遺失**（第三次回滾，模式與 #69 相同：僅 refs/index 回退，檔案內容保留）。② **使用者裁定：刪除 23 項未入庫暫存物**
（刪前逐類 `cmp` 驗證）：root one-offs 20（`C`＝16 B 垃圾片段、`fix_*.patch`×13、`patch_all_tests.patch`、`run_test_server_cwd*`
×2、`test_wrapper*`×3）＋`assets/` 4 個 .ssd（≡ tracked-root 逐位元組相同）＋`server/assets/` 4 個 .
ssd（同上）＋`tests_backup/` 6（.ssd×4≡tracked-root、`config.example.json`≡`server/config.example.json`、`config.json`
476 B 本地暫存設定，與範例不同——已明確揭露後依裁定刪除）→ 刪除後 **`git status --short`＝0**（工作樹完全乾淨）。
③ **LICENSE 裁定：暫不加入**（`none`）。④ 本行提交後 push

### 變更 73 — 第二十七輪整理（tidy）（2026-12-10 本輪第二十四續）

① **stale 註記掃描並更新**：`server/README.md` 兩處（#32 Quick Start／#220 部署步驟）`multisvr.local.ssd`
已於 merge 併入追蹤（25 B、self-pointing）——README 改述「now tracked in-repo」（原「untracked」過時）。② **`.gitignore`
 移除 `server/data/multisvr.local.ssd` 行**
（已追蹤檔案的 ignore 行為純誤導；保留追蹤）。③ **過時「待使用者裁定」註記加註完成現況**（§E row 4、§I 之
5／5c、及 `docs/SERVER_AUDIT.md` 尾註）——皆指向 **#72 已裁定刪除**（不擅改歷史段落原貌，僅加註）。④ 全倉複掃 `multisvr.local.ssd`
／`untracked` 殘留：`server/README.md:57` 為再產生指令（正確），無其他過時引用。⑤ 重驗：`bun install --frozen-lockfile`
＝8 installs no changes、`bun test` **227 pass / 0 fail / 48,773 expects**、`multisvr.local.ssd` 仍於 index

### 變更 74 — 第二十八輪總驗（本輪最終確認）（2026-12-10 本輪第二十五續）

① **盤點文件結構完整性**：`§G` 編號表列 94 列（含 §H 歷史節段，設計為分段獨立編號）、最大 row **73**、
§G/結尾皆 0 未閉合 pipe 列。② **乾淨鏈終局重驗**：`rm -rf node_modules`
＋`npm install -g bun@1.4.5`（環境再遺失）→ `bun install --frozen-lockfile`（8 packages）→ `tsc --noEmit` 0
錯誤 → `bun test` **227 pass / 0 fail / 48,773 expects**（80.64 s）。③ **實機啟動再驗**：臨時實例（1853x 段、
metrics 9097）→ `smokeProbe --json` **ok:true（7/7）**（udp `030002b3`、login `ver=34`、channel/shop/square `ver=0/34`
、health/metrics 200）→ SIGTERM 乾淨停機 → **DB 主檔與 `-wal`/`-shm` 全部 mode 600** → 臨時檔刪除。④
本地＝遠端 tip、`git status` 0、108 追蹤檔、CI 9/9 全綠（本輪再加推後達 10/10）

### 變更 75 — 第二十九輪總複核收尾（2026-12-10 本輪第二十六續）

① HEAD=`e75fac0`（本次開始時未回滾）worktree 潔淨。② **文件「未知／未驗證／未完成」全倉掃描**
（排除盤點文件本身）：命中全為**刻意記載之刻意限制／當前值修訂標注／歷史紀錄超越標注**（README：無 Windows
實機驗證、客戶端信任模型 §I；SERVER_AUDIT：Phase 167–174 已修項目；09 筆記：`CS 277`、拍賣到期等現行覆核段；`10_PACK_ARCHIVE`
：12,351 檔 100% 分類、0 未知；`FINAL_AUDIT_REPORT.md` 含 supersession header 標示現行 227/48,773）——**無任何可行動之未決未知項**
。③ README 文件連結完整性複核（docs → SERVER_AUDIT/EXHAUSTIVE_INVENTORY、`## 客戶端信任模型` → §I）✓。④ G
itHub 無 open PR（`gh pr list`＝`[]`）；CI **11/11 全綠**（含本輪 push，`gh run list --branch arena/4d7fcb9c-bnb-tw-34`
查核）。⑤ 重驗：`tsc` 0 錯誤、`bun test` **227 pass / 0 fail / 48,773 expects**（81.54 s）

### 變更 76 — 第三十輪終局完整性掃尾（2026-12-10 本輪第二十七續）

① HEAD=`88705b2`（本輪開始時未回滾）worktree 潔淨（0）。② **全倉 symlink 掃描**：僅 `node_modules/.bin/tsc`
（gitignored 建置產物），**追蹤檔 0 symlink**。③ **全倉 markdown 表格終局審計**：所有 `*.md`（排除 node_modules/.git）每一列以 `|` 起者皆以 `|` 收——**0 未閉合表格列**。
④ **tracked text NUL-byte 掃描**：0 命中。⑤ **TODO/FIXME/XXX/HACK/WIP 全倉掃描**：命中全為二進位檔巧合位元組或「本文件記載 0 缺失」之自指陳述，**0 可行動項目**。⑥
 非常規副檔名之追蹤檔全為原始客戶端二進位（CA.exe／
*.idd／*.ssd／*.exe 等，刻意保留）。⑦ 重驗：`bun test` **227 pass / 0 fail / 48,773 expects**（80.55 s）

### 變更 77 — 第三十一輪行尾衛生終局（2026-12-10 本輪第二十八續）

① HEAD=`d49c3be`（未回滾）worktree 潔淨。② **追蹤文字檔全倉終局掃描**
（`.md/.ts/.json/.yml/.yaml/.sql/.txt/Dockerfile/.gitignore/.gitattributes/.editorconfig/.dockerignore`）：**0 檔缺 EOF 換行**
；**2 檔含行尾空白**——`FINAL_AUDIT_REPORT.md:35`（散文尾端空白）與 `server/tests/e2e_server.test.ts:43393`
（空行 6 個空白，**非**字串內容，純外觀）——**均已修正為無尾白**（e2e 空行修正後重跑：227 pass / 0 fail / 48,
773 expects）。③ CI 12→13/13 全綠（#76 push）

### 變更 78 — 第三十二輪**真實缺陷修復**（2026-12-10 本輪第二十九續）

① **`economy.aiBattleReward` 從未能由外部 JSON 載入**：`server/src/data/externalConfig.ts`
已解析/驗證該鍵（`readInt` 邊界檢查 `itemId/quantity/days`），`server/README.md`/SERVER_AUDIT #6 均宣稱支援，
但 `ALLOWED_ECONOMY_KEYS` 白名單漏列 `aiBattleReward` → `assertAllowedKeys` 一律拋 `Unknown key economy.aiBattleReward`
（本輪首次寫入 test 時實測 15 fail 暴露）——**已補入白名單**。② **`game.ts handleAiBattleSpecialItem` 非同步獎勵同步**
原以無 `.catch()` 之 `import("../handlers/shop.ts").then(...)` 實作（無未接住拒絕、排序不定之浮動 promise）→
改為**頂層靜態 import** `syncOnlineCharacterInventory` 並同步呼叫；修正 `const paramB` 行錯縮排。③ **`server/config.example.json` 缺 `aiBattleReward`
 範例**
→ 補入（itemId=9001 活動限量氣球 / quantity=1 / days=30），`Phase 102` parity 測試改為 `economy` **40 鍵**
（`settlement` 19 鍵、`rateLimits` 29 鍵不變），`Phase 94` 新增 **aiBattleReward 正例**（exact 等值斷言）
＋**反例**（`itemId=0` 拒絕、`quantity` 字串拒絕）。④ **遠端併入之 `fix_docs.ts`／`fix_externalConfig.ts`／`fix_game.ts`（3 個一次性遷移腳本）已刪除**
（`git rm`；其存在即 #71 記錄之殘留、且 `grep` 會誤中 `as any` 字串）。⑤ `09_SERVER_ARCHITECTURE_NOTES.md`
頂部現行值同步：economy 39→**40**、expects 48,773→**48,776**；§G/§H 行 historical 標注 `#78`
更正（不改寫歷史原貌）。⑥ 行數：`e2e_server.test.ts` +14/−2；`game.ts` ±2；`externalConfig.ts` +1；`config.example.json` +
5；全倉 108→**105 追蹤檔**（刪除 3 個遠端併入遷移腳本）。⑦ 驗證：`bun test` **227 pass / 0 fail / 48,776 expects**
（79 s）、`tsc --noEmit` 0、`git status` 僅預期修改；row #78 提交後 push

### 變更 79 — UDP 盤點／實作終局（2026-12-11 本輪）

① **Relay  datagram 容量上限與 CA.exe 對齊**：`udp.ts` 硬編碼 `buf.byteLength > 2048` 拒絕過大 UDP
datagram（測試 `oversized=2050` 同步僵固此誤值），但 `docs/packets/08` 明記 `MTUDPBase` 單 datagram
上限＝**4096**、且同 datagram 可合併多個 outer frame → **已改** `MAX_UDP_DATAGRAM_BYTES=4096`，測試改 `oversized=4098`
；其後（同輪）**移除** `decodeMtUdpFrames` 之人為 16-frame 上限（CA.exe `sub_71E440` drain loop 無計數上限；
工作量線性且受 4096 B datagram 硬約束），`maxFrames` 參數一併刪除。② **Relay 目的端未驗證其登錄端點屬於該 authKey 的活躍 TCP session**
：src 端有 IP 勾稽、dst 端僅 `getValidAuthToken` 有效即可轉送 → 可用俗稱「共享/外洩 authKey shell」
把流量注入到未綁定該 authKey 之人的登錄端點；**已將 `findRoomForAuthKey` 綁定到指定 IP (`findRoomForSessionIp(sessions, dst.address)`)**
，並補 **e2e 回歸**：sessA TCP IP 改 TEST-NET-2 → 同房間 A→B small packet 被 drop → 還原 127.0.0.1 → 通；
sessB TCP IP 改 TEST-NET-3 → 被 drop → 還原 → 通（`Reflect.set(session,"remoteAddress",…)` 可驗）。③ src 端
room 選取原本**未綁定 UDP 來源 IP**（可拿自己的 token、把 srcRoom 選成在另一 IP 登錄的合法背景房間）→ 現改為 **只在 `normIp(s.remoteAddress)===srcIp` 的 session 裡找房**
。④ doc/生產口徑一致同步：`docs/packets/08` 舊建議「headerA=roomId / headerB=sessionToken 驗 token
轉發給同房其他 Peer」改述為 CA.exe 指紋 `u32_be src/dstAuthKey`＋IP/同房雙綁定實作；`docs/packets/09`
現行值段 48,776→**48,783** 並註記 UDP IP-bound；`README.md`／`server/README.md` 同檔口徑同步。⑤ **Login UDP Probe 硬編碼 PPS 上限外部化**
：`PROBE_MAX_PPS_PER_IP=60` 改為 `rateLimits.maxUdpProbePacketsPerSec`（`0..10_000`，`0`＝不限，預設 `60`），`ALLOWED_RATE_LIMIT_KEYS`
／`RateLimitConfig`／`DEFAULT_RATE_LIMIT_CONFIG`／夾緊 IIFE
／`config.example.json`／`check-config`（`probe=60/s`）／`server.ts` 傳參全鏈路接通（`rateLimits` 鍵數 **29→30**），
Phase 102 parity 測試同步（keys=30、`maxUdpProbePacketsPerSec===60`、`probe=60/s`）。⑥ **CA.exe.c 直接印證 4096**：
`sub_627187` 之 `_BYTE Src[4096]`＋`sub_71E440(..., 0x1000u, a2)`（另一路徑亦 `4096`）——2048
為文件/測試雙重誤植，已根治。⑦ smokeProbe 與 Dockerfile `HEALTHCHECK`（`030002b3`）與現行 probe 行為一致，
無需改動。⑧ `09_SERVER_ARCHITECTURE_NOTES`／`README`／`server/README` 現行值 48,776→**48,783** 再同步為 **48,783**
且 rateLimits 現行值改 **30**。⑨ **重驗**：`bun install --frozen-lockfile`（8 pkgs）＋`tsc --noEmit` 0
錯誤＋`bun test` **227 pass / 0 fail / 48,783 expects / 4 檔**（77 s 級）；本輪 commit+push。
未完成（環境限制，無法宣稱）：**Windows 實機 CA.exe.exe 端對端**、**官方線上 SSO/金流/.ssd 簽章**、**Docker daemon 實跑**
——與既往相同（見 §I）

### 變更 80 — UDP 第二輪冷複查＋韌性/可觀測性補完（2026-12-11 本輪）

**背景**：使用者再次指示「仔細再三交叉確認盤點 UDP 未知／疑慮／硬編碼／缺失未實作部分並全部實作完」，
本輪以全新視角重審 UDP 全面（framing／probe／relay／metrics／Dockerfile／compose／.env.example／docs）。**發現與修復**
：① **Relay 逐 inner frame 無例外隔離**（舊版 `data()` 內同步迴圈，一個未預期的例外（如外來計數邏輯錯誤）
可中斷整個 UDP datagram 處理甚至影響 listener）→ 抽取為 `relayOneFrame` 閉包並以 `try { relayOneFrame(frame) } catch { drop(); }`
隔離，任何單幀異常僅計數丟棄不波及其他幀；同時審計所有 `continue`→`return` 語意轉換（`sessions` 內層迴圈之 `continue`
保留為「略過該 session」，其餘對應外層迴圈語意改為 `return`），typecheck＋全測試覆核。② **`normIp` 未正規化 `[IPv6]` 方括號格式**
（`[::1]` vs `::1` 於 TCP(`remoteAddress`) 與 UDP(`srcAddr`) 之間可能不一致導致 IP 勾稽誤拒）→ `normIp`
先剝離成對方括號再處理 `::ffff:` 映射。③ **Login Probe 流量完全不可見於 `/metrics`**（relay 早有 `udpPacketsRelayed/Dropped`
；probe 卻零計數）→ 新增 `bnb_udp_probe_replies_total`＋`bnb_udp_probe_throttled_total`（PPS 限流靜默丟棄與 `/health`
連動的可觀測性）；`startLoginUdpProbe` 新增可選第 4 參數 `world`（省略時行為與舊版一致，舊測試相容）；`server.ts`
以 `world` 注入；prom counter TYPE 數 **28→30**、總 `# TYPE` 數 **37→39**；e2e prom 斷言 28→30 並補 `bnb_udp_probe_replies_total 0`
／`bnb_udp_probe_throttled_total 0`；probe 限流 e2e 加斷言 `replies + throttled === 6`（每個合法幀必有結果，
不會靜默遺失）。④ **實機驗證**：`src/index.ts` 臨時實例（127.0.0.1、專用埠段 18398-18403、metrics 18149、臨時 DB）→
`/metrics?format=prom` **恰 39 個 `# TYPE`**；裸 `03 00 05 a6` 探針 → 回 `030002b3`；`bnb_udp_probe_replies_total=1`、
`bnb_udp_probe_throttled_total=0`；SIGTERM 離開碼 0；臨時 DB 已刪。⑤ **文件同步**：README
／`server/README.md`（48,786 expects）、`FINAL_AUDIT_REPORT.md`、`docs/SERVER_AUDIT.md`、`docs/packets/09`
（`/metrics` 39 項＝30 counters＋9 gauges 現行覆核段；expects 48,786）、本文件 §I metrics 列改 **39**（歷史列 #
49/#60 之「恰 37」保留為當時紀錄）。⑥ **確認無缺失**（未改動）：CRC-8 poly 0x07 MSB-first（`crc.ts` 與 CA.exe `sub_6F2590`
一致）／probe 4 B 請求→4 B 回應無放大係數／Dockerfile `HEALTHCHECK`（TCP+UDP probe+/health）與 `.env.example`
／`docker-compose.yml` 之 UDP 埠（3839/udp、3850/udp）一致／rateLimits 僅 JSON 外部化（與 `maxUdpPacketsPerSec`
同慣例，不重複列入 env）／loginUdpPort=0→ephemeral 且 `server.ts` 會回寫 `config.loginUdpPort` 與 `ports.loginUdp`
／`getMetricsSnapshot().counters` 展開自動含新計數器。⑦ **驗證**：`bun install --frozen-lockfile`（8 pkgs）
＋`tsc --noEmit` 0 錯誤＋`bun test` **227 pass / 0 fail / 48,786 expects / 4 檔**（76 s 級）
＋上述實機探針複驗。未完成（環境限制，無法宣稱）：**Windows 實機 CA.exe.exe 端對端**、**官方線上 SSO/金流/.ssd 簽章**
、**Docker daemon 實跑**——與既往相同（見 §I）

### 變更 81 — UDP 第三輪冷複查：Bun UDP socket API 語意核對＋傳輸層錯誤可見性（2026-12-11 本輪）

**背景**：使用者三度指示「再三交叉確認盤點 UDP 並全部實作完」；本輪以「API 語意層」重新審計，對照 `node_modules/bun-types/bun.d.ts`
實際型別定義（非記憶）。**發現與修復 3 項**：① **`Bun.udpSocket` 的 `send(data, port, address)` 失敗時回傳 `false` 而非拋例外**
（舊碼只 `try/catch`，`false` 被靜默吞掉且仍遞增 `udpPacketsRelayed`/`udpProbeReplies`——**虛增成功計數、漏記丟棄**）→
probe/relay 改為檢查布林值：`sent=true` 才計 `replies/relayed`，`sent=false` 計 `bnb_udp_socket_errors_total`
且（relay）計 `udpPacketsDropped`＋catch 分支同計。② **`SocketHandler` 支援 `error?(socket, error)` 非同步錯誤回呼而我們從未註冊**
（probe/relay 雙 socket；非同步傳輸錯誤=不可見或被吞）→ 雙 socket 皆註冊 `error`，計數＋結構化 `console.warn`
（`udp_probe_socket_error`／`udp_relay_socket_error`），永不炸 listener。③ **`data` 回呼第 5 參數 `flags: ReceiveFlags`
 含 `truncated: boolean`（kernel MSG_TRUNC）**
（舊碼把被截斷的 datagram 當完整幀處理；雖 CRC-8 通常可兜住，但屬對外部不可驗真的盲信）→ 兩 handler 皆先 `if (flags?.truncated)`
直接丟棄／計數。**測試同步**：prom counter 斷言 30→**31**（2 處）；Phase 102 補 `bnb_udp_socket_errors_total 0`
斷言；expects 48,786→**48,787**。**實機驗證**：臨時實例（127.0.0.1、埠段 18498-18503、metrics 18159）→ `/metrics?format=prom`
恰 **40 個 `# TYPE`**（31 counters＋9 gauges）；裸 probe `030002b3` 回覆；`bnb_udp_probe_replies_total=1`、`bnb_udp_socket_errors_total=0`
；SIGTERM 停機（`server.stopping signal=SIGTERM`）；臨時 DB 已刪。**文件同步**：README
／`server/README.md`／`FINAL_AUDIT_REPORT.md`／`docs/SERVER_AUDIT.md`／`docs/packets/09`（`/metrics` **40 項**
現行覆核段）／本文件 §I metrics 列改 **40**、§H 測試列改 48,787（歷史列保留原值）。**本輪同時確認（無需修改）**：
`parseIntEnv` 空字串＝fallback／`publicIp` 啟動期 `ipv4ToHostU32` 驗證 fail-fast（非 IPv4 於 S→C 137
不會晚期爆炸）／`S→C 115` 以 `w.u32(sl.authKey)` 發放 peer 房間 authKey（relay 路由頭語意端到端閉環）／CA.exe `sub_675A06`
每個 relay 封包皆為 unicast 且 dstAuthKey 必為具體 peer（drop `dst==0`/`dst==src` 正確）／CI 固定 `bun-version: 1.4.5`
／probe 4 B 請求→4 B 回應無放大／YAML `on: push.branches=[**]`／環境限制（Windows 實機 E2E、官方 SSO
/金流/簽章、Docker daemon 實跑）與既往相同

### 變更 82 — UDP 第四輪冷複查：埠位碰撞 fail-fast＋合併幀逐幀服務＋Datagram 尾部可觀測性（2026-12-11 本輪）

**背景**：使用者第四度指示「再三交叉確認盤點 UDP 並全部實作完」；本輪從「啟動路徑」與「Datagram 邊界」
重新審計。**發現與修復 4 項**：① **TCP/UDP 埠位無碰撞檢查**——`loadConfig` 對 `login/channel/shop/square/loginUdp/udpRelay/metricsHttp`
各自獨立解析（皆 clamp 0..65535 或預設），
但**同協定族埠位重疊（如 `BNB_SHOP_PORT=3840`＝`channelPort`、或 `BNB_LOGIN_UDP_PORT=BNB_UDP_RELAY_PORT=3850`）從無任何驗證**
；症狀為開機到 `Bun.listen`/`Bun.udpSocket` 才丟不透明 `EADDRINUSE`（且 TCP 埠已先綁定、UDP 失敗→catch→`stopAll()`
全部收掉）。**已新增 `assertNoPortCollisions`**（`config.ts` export）：TCP
族（login/channel/shop/square/metricsHttp≥0）與 UDP 族（loginUdp/udpRelay）兩兩比對，port 0（ephemeral）跳過、
host
重疊判定含萬用位址（`0.0.0.0`/`::`/空/`*` 涵蓋一切），重疊即載入期拋 `RangeError` 並列出雙方標籤與埠位；
已實機驗（`BNB_LOGIN_UDP_PORT=BNB_UDP_RELAY_PORT=3839 bun -e loadConfig()` → `RangeError: Port collision (UDP)…`）。② **Login Probe
 僅服務首幀**——文件 §08 明定同一 Datagram 可串接（coalesce）多個 MTUDPBase 幀（`sub_71E440` drain loop 無上限），relay 早已逐幀處理，probe 卻以單幀 `decodeMtUdpFrame`
 解碼、其後幀靜默丟棄。**已改為 `decodeMtUdpFramesDetailed` 逐幀迭代**：每個 `op===5` 幀各查 per-IP PPS 預算並各回覆一次（非 5 幀跳過；預算不在 Datagram 層扣）。③ **Datagram 尾端
 CRC 無效/截斷位元組靜默忽略**——relay 遇「首幀合法＋尾部垃圾」時會轉發合法幀但尾部不計數。**已新增 `decodeMtUdpFramesDetailed`（回傳 `{frames, consumedBytes}`；`decodeMtUdpFrames`
 改為薄封裝保留相容）**：relay 轉發前若 `consumedBytes < datagram.length` 計 `udpPacketsDropped`（不波及合法幀轉發）；煙霧實測（stub world）：dst
 成功收到 `encodeMtUdpFrame([1,0xaa,0xbb])`＋`dropped=1`／`relayed=1`／`socketErrors=0`。④ **`decodeMtUdpFramesDetailed` 公開匯出＋單元測試**：
新增 `MTUDPBase framing edge cases` 2 例（partial/full/leading-invalid/frameLen=0/truncated；合併雙 probe 幀→兩次回覆）
與 `Config port-collision validation` 5 例（UDP 雙生埠／TCP 雙生埠／metricsHttp 碰撞／port 0 豁免／異 host 豁免／預設值）。**同輪複驗（確認為非缺陷）**：`Bun.listen` 於
 EADDRINUSE **同步拋出**（`Failed to listen at 127.0.0.1`）→ `server.ts` catch→`stopAll()` 清理 TCP/UDP/DB；`Bun.udpSocket` bind 失敗**拒絕
 promise**（實測 `bind EADDRINUSE 0.0.0.0`）→ 同路徑救援，無半綁定洩漏；`::` IPv6 bind 正常（Bun 依 hostname 自動選族，無需手動 `udp4`/`udp6` 分支）；
externalConfig `server.*`
埠位**皆已** `readOptInt(..., 0, 65535)` 邊界檢查（非未驗證）；`MAX_PROBE_IP_TRACKERS`
滿載時先掃過期再退首個鍵（有界）；relay 同 authKey 多房間選取為**確定性先匹配**（同一帳號自有房間，
無跨帳號越權；屬刻意限制，已註記不重設計）；`decodeMtUdpFramesDetailed` consumedBytes 線性 4096 B 上限。**測試同步**：
232→**234 pass / 0 fail / 48,811 expects / 4 檔**；`bun test --coverage` **95.68% line / 93.51% function**
（config.ts 100% line）。**文件同步**：README
／`server/README.md`／`FINAL_AUDIT_REPORT.md`／`docs/SERVER_AUDIT.md`（3 處）／`docs/packets/09`（新增 2026-
12-11 覆核段）／`docs/inventory/H_REVERIFICATION.md`（§H 測試列 48,787→**48,811**；metrics 總數列 `#82` 覆核仍為 **40**——
本輪無新增計數器）。**未完成（環境限制，無法宣稱）**：**Windows 實機 CA.exe.exe 端對端**、**官方線上 SSO/金流/.ssd 簽章**
、**Docker daemon 實跑**——與既往相同（見 §I）

### 變更 83 — UDP 第五輪冷複查：族感知埠位衝突判定＋啟動路徑 fail-fast UX＋非同步 socket 錯誤結構化日誌（2026-12-11 本輪）

**背景**：使用者第五度指示「再三交叉確認盤點 UDP 並全部實作完」；本輪以「跨協定族共存」與「啟動路徑」
重新審計。**發現與修復 4 項**：① **`hostsOverlap` 不分協定族**——`0.0.0.0`（IPv4 萬用）曾被判涵蓋 `::1` 等 IP
v6 位址 → `bindHost=0.0.0.0`＋`metricsHost=::1` 同埠被誤判碰撞（假陽性，合法配置無法啟動）。**改為族感知**：`::`
涵蓋雙棧全體（Linux `bindv6only=0`）、`0.0.0.0` 僅涵蓋不含 `:` 的非 IPv6 位址、`[::1]` 成對括號先剝離再比對、`""`
/`"*"` 涵蓋全體；新增 `Config port-collision validation` 1 例（`::`→IPv4-specific 覆核＋bracket 正規化 2
斷言；`::1` vs `[::1]` 同埠拋碰撞；`0.0.0.0` vs `[::1]` 同埠放行）。② **`src/index.ts` 載入期例外直接 uncaught**——
`loadConfig()` 拋錯（埠位碰撞 `RangeError`／非 IPv4 `publicIp`／壞 JSON）以 stack trace 噴出；**改為 `Configuration error: <msg>` 單行＋exit 1**
；`startBnbServer` 失敗同理印 `Startup failed:`（其內部已 `stopAll()` 清理部分綁定）。
實機驗：`BNB_LOGIN_UDP_PORT=3839 BNB_UDP_RELAY_PORT=3839 bun src/index.ts`
→ `Configuration error: Port collision (UDP): …` exit 1；`BNB_PUBLIC_IP=example.com`
 → `Configuration error: Invalid IPv4 address: example.com`
exit 1。③ **probe/relay 非同步 socket 錯誤走手寫 `JSON.stringify` console.warn**——繞過 `world.logger`（不受 `BNB_LOG_FORMAT`
控制、無控制字元剝除）；**改為 `world.logger.warn("udp_probe_socket_error"|"udp_relay_socket_error", …)`**
（無 world 時退回 console.warn 後備；`Error` 由 logger 序列化為 `{name,message}` 且剝除控制字元）。④ **relay trailing-garbage 路徑僅手動 stub 實證、無提交化回歸斷言**
→ e2e relay 測試補：恰一個合法幀＋3 位元組垃圾尾 → dst 仍收到第 2 幀且 `udpPacketsDropped` 恰增 1。**同輪複驗（非缺陷）**
：authKey 以 `crypto.getRandomValues` CSPRNG 配置（31-bit＋唯一性檢查＋64 次重試）——relay 路由鍵不可預測；`smokeProbe` UDP
探針 wire-exact（`[3,0,5,0xa6]`→`030002b3`、udp4/udp6 族選擇＋`resolveProbeHost` 萬用位址導向 loopback）；D
ockerfile `HEALTHCHECK`、`docker-compose.yml`（`3839/udp`、`3850/udp`）、`.env.example`
 埠一致；`bun run admin -- check-config config.example.json`
實跑 OK（probe=60/s）；**probe 靜默丟棄所有畸形 datagram 為一致設計**（僅計 PPS 限流，不計 CRC/截斷垃圾——fuzz
命中率與實用性權衡後維持，已註記）；relay 多房間同 authKey 確定性先匹配維持（同帳號自有房間，無跨帳號越權）。**測試同步**
：234→**235 pass / 0 fail / 48,817 expects / 4 檔**；coverage **95.68% line / 93.47% function**（config.ts
100% line）。**實機冒煙**（18510-18518、metrics 18179）：probe `030002b3`／`/health`
ok／**40 個 `# TYPE`**／`bnb_udp_probe_replies_total=1`／`bnb_udp_socket_errors_total=0`／SIGTERM
乾淨停機／臨時 DB 已刪。**文件同步**：README
／`server/README.md`／`FINAL_AUDIT_REPORT.md`／`docs/SERVER_AUDIT.md`（3 處）／`docs/packets/09`（新增 2026-
12-11 `#83` 覆核段、`#82` 段加註保留 234/48,811）／本文件 §H 測試列 48,811→**48,817**、metrics 列註記 `#83`
仍 **40**。**未完成（環境限制，無法宣稱）**：**Windows 實機 CA.exe.exe 端對端**、**官方線上 SSO/金流/.ssd 簽章**、
**Docker daemon 實跑**——與既往相同（見 §I）

### 變更 84 — UDP 第六輪冷複查：雙棧回送驗證＋decoder 40,107 例 fuzz＋`normIp` 全小寫＋`binaryType` 釘定（2026-12-11 本輪）

**背景**：使用者第六度指示「再三交叉確認盤點 UDP 並全部實作完」；本輪從「協定族共存的位址表示」與「decoder
對抗性輸入」重新審計。**成果**：① **雙棧（`bindHost=::`）實機證明**——IPv4 客戶端到達時 `srcAddr` 以 `::ffff:a.b.c.d`
形式出現，且 `Bun.udpSocket` 對該 mapped 位址 `send()` 成功（IPv4 客戶端實際收到回包）→ probe/relay 以原始 `srcAddr`
/`dst.address` 回送在雙棧下安全，無需族分派。② **三個 decoder 全家 40,107 案例 fuzz**（純隨機 20,
000＋有效合併幀位元翻轉/截斷/首位元組突變 20,000＋對抗性結構人工樣本 107；`decodeMtUdpFrame`
／`decodeMtUdpFrames`／`decodeMtUdpFramesDetailed`）——**0 crash**；**關鍵性**：decoder 位於 relay `relayOneFrame`
逐幀 try/catch **之外**，一旦 throw 將經 data callback 冒出、觸發 `uncaughtException` → 進程退出——本輪以 fuzz
證明該路徑不可達。③ **round-trip 性質測試 254/254**（長度 1..254 隨機載荷：`encodeMtUdpFrame`→兩種 decode
位元組級一致、`consumedBytes == frame.length`）；空載荷幀 `[1,7]` 合法且來回一致。④ **`normIp` 現對輸出整體小寫化**——
IPv6 hextet 大小寫（如 `2001:DB8::ABCD` vs `2001:db8::abcd`）曾使 TCP↔UDP 端點 IP 比對（relay 房間勾稽、peer
去向、probe PPS 鍵）理論上可失配；IPs 本為大小寫不敏感，現全小寫（Phase 46 測試擴充 3 expects）。⑤ **probe/relay 雙 socket 顯式 `binaryType: "uint8array"`**
——不再隱含依賴 Bun 預設 `"buffer"`，型別契約釘定（`buf.buffer/byteOffset/byteLength` 語意不變、行為中性）。⑥ **authKey 核對**
：`allocateAuthKey()` 以 `crypto.getRandomValues` 31-bit CSPRNG＋唯一性檢查＋64 次重試——relay 路由鍵不可預測
✓；S→C 137/115/104/152 之 authKey 以 TCP 小端 u32 發放、客戶端帶入 UDP 路由頭大端寫回，relay 以 `getUint32(_, false)`
讀回原值——端到端一致 ✓；UDP 源位址偽造無法竊取流量（回包不可達攻擊者）且被 IP 綁定 session 檢查丟棄——UDP
固有殘餘風險，依協定本質無法再消除。⑦ **實機冒煙**（18520-18528、metrics 18189）：probe `030002b3`／`/health`
ok／**40 `# TYPE`**／SIGTERM 乾淨停機／臨時 DB 已刪。**測試同步**：235 pass / **48,820 expects**（+3）；
coverage **95.68% line / 93.54% function**（net.ts 100% line、config.ts 100% line）。**文件同步**：README
／`server/README.md`／`FINAL_AUDIT_REPORT.md`／`docs/SERVER_AUDIT.md`／`docs/packets/09`（新增 `#84` 覆核段、`#83`
段加註保留 48,817/93.47）／本文件 §H 測試列 48,817→**48,820**、§H metrics 列註記 `#84` 仍 **40**。**未完成（環境限制，無法宣稱）**
：**Windows 實機 CA.exe.exe 端對端**、**官方線上 SSO/金流/.ssd 簽章**、**Docker daemon 實跑**——與既往相同（見
§I）

### 變更 85 — UDP 第七輪冷複查：營運上限外部化＋容量 gauge＋probe 畸形計數器（2026-12-11 本輪）

**背景**：使用者第七度指示「再三交叉確認盤點 UDP
總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分並全部實作完，
完畢後再確認是否真的完整且無誤無疑慮並做整理」；本輪以「硬編碼營運上限」「可觀測性缺口」「二進位證據核對 keep-
alive 語義」三個全新角度重新審計 UDP 全面。**發現與實作 8 項**：① **四個硬編碼營運上限外部化**——`MAX_UDP_RELAY_PEERS`
(8,192)／`PEER_TTL_MS`(60s)／`PEER_SWEEP_INTERVAL_MS`(15s)／`MAX_PROBE_IP_TRACKERS`(16,384) 現皆讀自 `rateLimits` JSON
（JSON-only，對齊 `maxUdpPacketsPerSec` 慣例；`readOptInt` 邊界 1..1,000,000／1,000..86,400,000／1,000..3,600,
000／16..10,000,000；`loadConfig` programmatic overrides 同步 clamp；`ALLOWED_RATE_LIMIT_KEYS` 30→**34**；`config.example.json`
同步 30→34 鍵且 parity 斷言 30→34）；`bun run admin -- check-config config.example.json`
 實跑輸出 `rateLimits … relayPeers=8192(ttl=60000ms,sweep=15000ms,trackers=16384)`
。② **probe 畸形 datagram 零可觀測**（relay 早有 `udpPacketsDropped`、probe 完全靜默）→ 新增 `bnb_udp_probe_malformed_total`
counter（MSG_TRUNC／長度越界／CRC 無效／尾端垃圾 1:1 計數；**不回覆政策不變**——僅補可見性，更正 `#83`「probe
靜默丟棄一致設計」之敘述：靜默指「不回覆」，非「不計數」）。③ relay peer 表／probe per-IP PPS 追蹤表 size **零暴露** →
新增 `bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips` 2 項 live gauges（`WorldState` 新欄位、relay/probe 於
set/delete/sweep/close 全路徑同步維護、`close()` 歸零；`/metrics` snapshot 即時計算）。④ `RelayPeer.authKey`
死欄位（與 map 鍵重複、全庫無讀取點）移除。⑤ `ipv4ToHostU32(publicIp)` 載入期裸 `Error` → 包裝為指名 `publicIp/BNB_PUBLIC_IP`
之 `RangeError`，訊息保留 `Invalid IPv4 address` 字樣（`/Invalid IPv4/` 測試相容；`src/index.ts` 印單行 `Configuration error:` +
exit 1）。⑥ **二進位證據覆核 type=4 keep-alive 消費正確**：`CUDPPeerManBase::sub_6760F3` 寫 `*(this+489)`、`sub_676338` 寫 `*(this+35*slot+63)`
，全 `CA.exe.c` **無任何讀取點**（僅 2 處寫入）→ relay 消費 type=4 不轉發對客戶端行為零影響，
為協定透明例外而非硬編碼偏差；`type=0`(punch)／`type=1`(遊戲包) 照常轉發。⑦ **coverage 欄位標籤更正**：`bun test --coverage`
欄序為 `% Funcs | % Lines`，先前 `#82`-`#84` 記錄之「95.68% line / 93.5x% function」為標籤對調——現行值 **93.57% line / 95.60% function**
（config.ts 100/99.39、externalConfig.ts 100/98.29、util/net.ts 100/97.37、udp.ts 90.48/81.33、world.ts 99.
05/98.54）。⑧ **實機冒煙**（18600-18605、metrics 18200）：probe `030002b3`／`/health`
ok／**43 個 `# TYPE`**／2 筆垃圾 datagram → `bnb_udp_probe_malformed_total 2`
／`bnb_udp_probe_tracked_ips 1`／`bnb_udp_relay_peers 0`／SIGTERM 乾淨停機／臨時 DB 已刪。**測試同步**：235→**241 pass / 0 fail / 48,908 expects / 4
 檔**
（新增 `UDP operational caps…(Phase 121)` 3 例＋`UDP capacity gauges with stub world…(Phase 122)` 3 例；兩處 `# TYPE …_total counter`
斷言 31→32；`config.example.json` parity 30→34）。**文件同步**：README
／`server/README.md`／`FINAL_AUDIT_REPORT.md`／`docs/SERVER_AUDIT.md`／`docs/packets/09`（新增 `#85` 覆核段）
／本文件 §H 測試列→**48,908**、metrics 列→**43**、rateLimits 對稱列→**34/34**、FK 列→241/48,908。**順帶**：
沙箱 Bun 遺失，已以 npm registry（`bun@1.4.5`）重裝（`engines.bun >= 1.4.5` 相符）；沙箱 `.git`
曾被重置為初始快照（工作樹文件完好），已以 `git reset --hard origin/arena/4d7fcb9c-bnb-tw-34` 在驗證工作樹與 `04f83e5`
完全一致（`git diff --cached FETCH_HEAD` = 0 bytes）後修復本地分支參照。**未完成（環境限制，無法宣稱）**：**Windows 實機 CA.exe 端對端**
、**官方線上 SSO/金流/.ssd 簽章**、**Docker daemon 實跑**——與既往相同（見 §I）

### 變更 86 — 第八輪全庫「未知／疑慮／硬編碼／缺失未實作」總盤點（2026-12-11 本輪）

**背景**：
使用者第八度指示「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分——
並竭盡所能將它們全部都仔細實作完——完畢後再確認是否真的完整且無誤無疑慮並做整理」。**盤點面**：
src（TODO/FIXME/HACK/placeholder grep＝**0**；`as any`/`eval`/`Math.random`＝**0**；13 個定時器建立點↔
清理點逐一對應（server.ts 的 orphanReap/idle/maintenance 3×Interval＋gracefulDrain setTimeout、game.ts 3×room
match timers、room.ts matchLoadTimer、square.ts fuseTimer（`unref`＋world.close 清 `squareBombTimers`）、game.
ts matchTimeoutTimer、udp.ts cleanupTimer、smokeProbe 3×watchdog timer；全數有對應 clearTimeout/clearInterval
或 `unref`）；鬆散 `==`/`!=`＝0；JSON.parse 全 try/catch）＋tests＋config（51 個 runtime `BNB_*` ↔ `.env.example` 1:1 對帳實測仍成立；僅 3
 個 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` 為 TS 常數）＋Docker（Dockerfile HEALTHCHECK／compose／非 root／read-only
 複查通過）＋CI（`ci.yml` 僅 typecheck+test；action tag 未釘定 → 已修）＋docs 計數對帳（packets/09／README／FINAL_AUDIT_REPORT／SERVER_AUDIT
 全部現行值一致，`#82`-`#84` 段之 line/function 標籤對調已由 #85 更正且本輪維持）。**發現與實作 4 項**：① **`orphanReapTimer` 15s magic number
 外部化**——本輪唯一未文件化・未外部化的排程器（sibling `idleTimer`（由 `idleTimeoutMs` 派生）與 `maintenanceTimer`（`BNB_MAINTENANCE_INTERVAL_MS`）皆已外部化/派生）→
 新增 `server.orphanReapIntervalMs`＋`BNB_ORPHAN_REAP_INTERVAL_MS`（預設 **15,000**、`0`=停用（同時觸發 `collectInsecureConfigWarnings`
 新增一條 `BNB_ORPHAN_REAP_INTERVAL_MS=0 disables periodic orphaned room/reservation/auth-token/rate-limit reaping`，預設不觸發）
、`readOptInt`/loadConfig 夾取 0..86,400,000、
排程下限 `Math.max(1_000, …)`；`ALLOWED_SERVER_KEYS` 33→**34**、`SERVER_KEY_TO_ENV`、`ServerRuntimeConfigOverrides`、`parseServerRuntime`
 同步；`check-config` `guards` 行補列 `orphanReap=…`；
Dockerfile／docker-compose／`.env.example`／`server/README.md`／`config.example.json` `_comment`（`34 non-secret…`）全同步；env
 對帳 **51→52**。② **匿名 `/health` 營運細節脫敏**：`BNB_METRICS_TOKEN` 已設定時未認證 `/health`／`/healthz` 僅回 `{status, protocolVersion}`（drain
 時仍 `503`＋`{status:"draining",protocolVersion}`）；`uptimeSec`/`sessions`/`rooms`/`activeMatches` 需同 `/metrics` 的 Bearer 才回（未設 token
 時行為不變，與 `/metrics` 的 loopback 信任姿態一致）；Docker HEALTHCHECK／smokeProbe 探針語意不受影響（只讀 `status`/`protocolVersion`）。③ **CI
 供應鏈硬化**：`actions/checkout@v4`→`@11d5960a326750d5838078e36cf38b85af677262`、`oven-sh/setup-bun@v2`→`@0c5077e51419868618aeaa5fe8019c62421857d6`（`gh api`
 實查 tag→commit；行尾註記 tag 便於對照升級）。④ **Phase 123 測試**（+3 例／+29 expects）：`orphanReapIntervalMs` 預設/夾取/JSON
 驗證/`parseExternalConfigJson` 越界拒收/insecure-warning 正反例、token-gated `/health` 匿名最小 body vs Bearer 完整 body（未設 token 時匿名完整 body 亦覆蓋）
、Dockerfile/.env.example/compose/ci.yml SHA parity。**覆核**：`bun run typecheck` 0 錯誤；`bun test` **244 pass / 0 fail / 48,937 expects
 / 4 檔**（`--coverage` 同；coverage 全檔 **93.57% line / 95.60% function**，`% Funcs | % Lines`）。**實機冒煙**（18610-18615、metrics 18300、
token 已設）：probe `030002b3`／匿名 `/health` **36 B**（`{"status":"ok","protocolVersion":34}`）／Bearer `/health` 含 4
 個營運欄位／匿名 `/metrics` **401**／`# TYPE` **43**／smokeProbe **7/7 PASS**／`server.stopping signal=SIGTERM` 乾淨停機／臨時 DB
 已刪（`/tmp/bnb_smoke123.db*`
）。**評估後採納為「文件化常數・不外部化」**：`MAX_PENDING_TX_BYTES`（4 MiB TX backpressure 硬上限）、`MAX_DISPATCH_QUEUE_DEPTH`
（256）、`MAX_RX_BUFFER_BYTES`（256 KiB/client 512 KiB）、`MAX_{AUTH_TOKENS,IP,ACCOUNT}_RATE_TRACKERS`（16,
384）、`AUTH_TOKEN_TTL_MS`（24h）、`SQUARE_RESERVATION_TTL_MS`（60s）、廣播 notice 240 字上限、`gracefulStop`
drain 150ms（0..5s 夾取）——皆為防濫用／記憶體安全常數（外部化反而是營運 footgun），
且全部已有文件記錄（§D/#49/#50/§H）；`channelType = 43` 為登入前 placeholder（登入後由頻道設定覆寫，
永不出線上）、`lastPingAt` 僅供診斷寫入。**評估後「非缺陷」**：per-IP 連線掃描 O(N≤maxConnections)（預設
2048、接受時 worst 2048 次比對，非無界）；`/health` 預設 loopback 未授權（與 `/metrics` 姿態一致，現已補
token 閘）；metrics 預設 `−1` 停用。**未完成（環境限制，無法宣稱）**：**Windows 實機 CA.exe 端對端**、**官方線上 SSO/金流/.ssd 簽章**
、**Docker daemon 實跑**（Dockerfile 僅靜態審核＋健康檢查單元測試；與 §I 一致）。**文件同步**：README
／`server/README.md`／`FINAL_AUDIT_REPORT.md`／`docs/SERVER_AUDIT.md`（3 處覆核戳）／`docs/packets/09`（新增 `#86`
覆核段；歷史段落保留不改）／本文件 §H（測試→**48,937**、env 對帳→**52=52**、`ALLOWED_SERVER_KEYS`→**34 項**、FK
列→244/48,937）

### 變更 87 — 第九輪全庫複核（2026-12-11 本輪）

**背景**：
使用者第九度指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分——
並竭盡所能把它們全部都仔細實作完整——完畢後再確認是否真的完整且無誤無疑慮並做整理」）。**盤點面（本輪新增角度）**：
① **死匯出機械掃描**（全 src+tests 匯出符號×全樹引用計數）：命中 **5 個零引用匯出**——`NATION_TW`（config.ts）、
`QUEST_MAP`／`MAP_DEF_MAP`／`applyChatFilter`（catalogs.ts）、`broadcastRoomListDeltaOrFull`（room.ts）——文件 `#18`-
`#20` 自早期即宣稱「已移除死代碼」，但 #67 merge 再次帶入且從未實際移除；**本輪真正刪除**（docs 自此屬實；`buildMergedCatalogs`
一律用合併後的 `mapDefMap`／`questMap`／compiled-regex 路徑，無行為影響）。② **文件口徑全量複驗**：env `BNB_*` src 讀取 55 token − 3 TS
 常數（ANIM_TICK/ITEM_ANIM_TICKS/PLAYER_COLORS）= **52** ↔ `.env.example` 52（含註解之 `BNB_PUBLIC_HOST` 別名 1 個）＝ README env 表 51
 列（`BNB_PUBLIC_IP` 列兼記別名）一致；禁用語彙（TODO/FIXME/HACK/XXX）＝ **0**（5 筆命中皆為 `overflow`/`wipe`/`domino`/`skipped` 字串子字串假陽性）；
鬆散 `==`/`!=`＝**0**；`eval(`/`as any`/`@ts-ignore`/`eslint-disable`/`Math.random`＝**0**；13 個定時器建立點 ↔
 clearTimeout/clearInterval/`unref` 逐一對應（`world.ts` `clearAllTimers` 清 Square fuse timers）。③ **Markdown 表格審計（code-span/`|` 感知版）**：
全 docs+README 表格列管線數對齊；修正 `#82`/`#83`/`#84` 三列缺少尾端 `|`（渲染一致性，語義不變）——**ALL TABLES OK**。④ **幻影指令 `makeMultisvr --write`**：全倉 5
 處誤寫（實為 `bun run make-multisvr -- --out data/multisvr.local.ssd`，無 `--write` flag、非 `adminCli` 子指令；4 處為文件、1 處為本檔 §E/§H）→ 全數修正；#86
 之根 README `assets/` 列再度修正（原寫「adminCli makeMultisvr --write」，雙重錯誤）。⑤ **§I-7「交付未 commit／未 push」**：**已過時**（#66 起 docs/CI/server
 全數入庫並推送）→ 改寫為現狀；**§E-5 `assets/`**：重複目錄早於 #72 刪除 → 改寫；**§I-2 `e2e_server.test.ts` 45,018 → 45,481 行**。⑥ **CLI
 負面路徑實測**：`check-config` 對壞 JSON／未知 `root.*`
／未知 `server.*`／不存在路徑 **exit 1** 且訊息明確；`export-map-catalog` 實跑 **570/570** maps；`make-multisvr`
產生→inspect 往返正確；`db-check`（臨時 DB）`integrity_check=ok`、`foreign_key_check=0 violations`；`admin -- help`
44 指令。⑦ **重驗**：`tsc --noEmit` **0 errors**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**（5
個死匯出刪除後再驗）、`bun test --coverage` 同綠、**實機冒煙（18710-18715、metrics 18400）7/7 PASS**（anon `/health`
36 B、Bearer `/health` 含 4 營運欄位、anon `/metrics` 401、43 `# TYPE`、SIGTERM 乾淨停機、臨時 DB 已刪）、`bun install --frozen-lockfile`
（CI 同步驗證）。⑧ **LOC 36,272 → 36,256**（5 個死匯出移除）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.
exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。**文件同步**：README（`make-multisvr` 指令修正）、FINAL_AUDIT_REPORT
（#87 覆核戳）、SERVER_AUDIT（新增第九輪節）、packets/09（新增 `#87` 覆核段）、本文件（#87 row、§E-5、§H LOC、
§I-2/§I-7）

### 變更 88 — 第十輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十度指示同題盤點。**本輪新角度**：① **CI 權限最小化**：`.github/workflows/ci.yml` 先前無 `permissions:`
區塊（`GITHUB_TOKEN` 直用倉庫預設、常為 read-write）→ 新增頂層 `permissions: { contents: read }`（job 僅需
checkout＋`bun install/test`）＋ `concurrency: ci-${{ github.workflow }}-${{ github.ref }}`
（`cancel-in-progress: true`，同 ref push 取消過時執行）；bun YAML loader 真實解析驗證 OK
（jobs/steps/permissions/concurrency 逐項核對）。② **SHA 釘選活體複驗**：`gh api repos/actions/checkout/git/refs/tags/v4`
→ `11d5960a…`、`repos/oven-sh/setup-bun/git/refs/tags/v2` → `0c5077e5…`，**與 ci.yml 完全一致**（釘選未漂移）。
③ **文件命令審計**：全 docs/README 抽取 `bun run X` 逐一對照 `package.json scripts`（7 個）→ **0 過時/未知引用**
（唯一命中為合法 `bun run src/tools/makeMultisvr.ts` 檔案路徑形式，Bun 支援）。④ **本地 markdown 連結審計（剝離 fence＋code span 後）**
：**30 個 path-like 本地連結 0 斷鏈**（11 個先前命中皆為 code span 內 `[..](0=min,1=max)` 式欄位標注假陽性）。
⑤ **docs 禁用語彙複掃**：TODO/FIXME/XXX/HACK/WIP 僅自指陳述；二進位檔命中（`CA.exe` 等）屬原始客戶端資產不計。
⑥ **追蹤檔安全掃描**：`git ls-files` 105 個；**無任何敏感檔名入庫**（`.env.example` 為唯一 `.env*`，
屬官方範本）；**硬編碼憑證樣式掃描（AKIA/ghp_/BEGIN PRIVATE KEY/xox*/api_key:="…"）＝0 命中**；
最大追蹤檔仍為原始客戶端二進位（EmoTE.idd 86,922,520 B，刻意保留）。⑦ **console.* 面複核**：src 中除 `index.ts`
／`tools/*`／`util/logger.ts` 外，僅 3 處 raw console fallback——皆為**刻意**：`config.ts warnConfig`（config
載入期尚無 logger 的 JSON/text 警告回退）與 `net/udp.ts` 2 處 socket error handler（`world` 未接線前的 JSON
警告回退）；全部保留。⑧ **重驗**：`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**（CI 變更不波及
runtime）；CI YAML 解析 OK；SHA 活體複驗 OK。**本輪無 src 行為變更**（LOC 維持 **36,256**／37 檔）。**未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。**文件同步**：根 README（CI
列再補最小權限/concurrency 描述）、FINAL_AUDIT_REPORT（#88 覆核戳）、SERVER_AUDIT（新增第十輪節）、
packets/09（新增 `#88` 覆核段）、本文件 #88 row

### 變更 89 — 第十一輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十一度指示同題盤點。**本輪新角度**：① **coverage 真值再量測**（刪除 #87 死匯出後百分比必變）：
`bun test --coverage` → **93.58% line / 95.70% function**（`#85` 記錄之 93.57/95.60 為當時值；現行僅根/server README
兩處「現行值」陳述已改寫，覆核數值只升不降）。② **`.dockerignore` 硬化**：先前已排除 `node_modules`
／`dist`／`tests`／`data/*.db*`／`.env`，但**未排除** 本機 dev 設定 `config.json`（無密鑰但含機器本機 `publicIp`）、
`coverage/`、`.env.*` 變體 → 已補 `coverage`／`config.json`／`.env.*`＋`!.env.example` 例外（`.env.example`
仍允許入 context 供對照）；現行 `.dockerignore`＝13 行，Phase 測試斷言（`toContain("tests")`）續通過。③ **vacuous-assert 掃描**
：tests 內 `expect(true)`／`expect(1).toBe(1)`／`expect([]).toHaveLength(0)`＝**0**；無過時測試期望數字（48,
759/48,783/48,908/241 皆 0 命中）。④ **`JSON.parse` 全掃**：僅 2 處（`externalConfig.ts` 設定檔解析、`smokeProbe.ts`
/health 驗證），皆 try/catch 保護。⑤ **除零字面量掃描**（`/ 0`）：0 真命中（全為協定常數／註解／base64）。⑥ **division guard 模式覆核**
（`Math.max(1, …)`）、**`smokeProbe --timeout-ms` 100..60,000 夾取與 help 文字一致**、`protocol_inventory.test.ts`
文件↔router 235 opcode 斷言測試存在且通過、**成對重跑 `bun test` 雙綠**（244/244 ×2）。⑦ **重驗**：`tsc --noEmit`
0 錯誤、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**（`--coverage` 同）、無 src
行為變更（`.dockerignore`＋docs 兩處 README 現行值改寫）。**未完成（環境限制，無法宣稱）**：Windows 實機、
官方 SSO/金流、Docker daemon——與 §I 相同。**文件同步**：README／server README（coverage 現行值）、FINAL_AUDIT_REPORT
（#89 覆核戳）、SERVER_AUDIT（新增第十一輪節）、packets/09（新增 `#89` 覆核段）、本文件 #89 row

### 變更 90 — 第十二輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十二度指示同題盤點。**本輪新角度＋實機活體驗證**：① **實機啟動冒煙（18810-18815、metrics 18899、token 已設）**
：`smokeProbe --json` **7/7 PASS**（udp-probe `030002b3`／tcp-login `ver=34 ssdSync=[192,2,1,51]`／tcp-
channel／tcp-shop／tcp-square／http-health 36 B／http-metrics 200）；anon `/metrics` **401**；anon `/health`
恰 `{status,protocolVersion}`；Bearer `/health` 含 `uptimeSec/sessions/rooms/activeMatches`；`/metrics?format=prom`
恰 **43 個 `# TYPE`**；新建 DB 檔 mode **0600**；SIGTERM 乾淨停機；臨時 DB／log 已刪。② **git fsck --full 現況如實記載**
：exit **0**，**2 個 dangling blob**（`e2f01a0…`＝本文件舊版、`39351d5…`＝根 README 舊版）——抽驗均為文件舊版、**無憑證**
；`.git` 不擅改（#64 時為 75 個、#52 時為空；快照點狀殘留，清理需使用者裁定）。③ **對帳複驗**：`.env.example` **52** ↔
src 55 token −3 TS 常數（**52**）↔ README env 表 **51 列**（`BNB_PUBLIC_HOST` 別名併列）一致；tracked binary
全為客戶端二進位（NUL 掃描命中皆刻意入庫之原始資產）；CRLF 掃描 **0**；`bun install --frozen-lockfile` **8 installs 無變更**
；`admin --help` **44**；`iconv-lite`／`@types/bun`／`typescript` 皆實際使用（無未用相依）；
compose/Dockerfile **0 憑證**（全 `${VAR:-default}`）。④ **重驗**：`tsc --noEmit` **0 錯誤**、`bun test` **244 pass / 0 fail / 48,937 expects
 / 4 檔**
、`--coverage` **93.58% line / 95.70% function**（雙跑一致）；**本輪無 src 行為變更**（LOC 36,256／37 檔）。**未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。**文件同步**：FINAL_AUDIT_REPORT
（#90 覆核戳）、SERVER_AUDIT（新增第十二輪節）、packets/09（新增 `#90` 覆核段）、本文件 #90 row

### 變更 91 — 第十三輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十三度指示同題盤點。**本輪新角度＝二進位實測級交叉驗證**：① **CA.exe/CA.exe.c 檔案級實測**：`CA.exe` `5,244,882` B
✓、`CA.exe.c` `796,228` 行 ✓、`//----- (addr)` marker **32,625** ✓ ＝ **32,615** 有函式本體＋**10** 個 Hex-R
ays `#error`「call analysis failed」樁（如 `6541A6` funcsize=9）；`L<n>` 最大 715,171 ≤ 796,228 ✓；`CA.exe.c:<line>`
最大 711,767 ✓。**修正 1 處文件事實錯誤**：`00_INDEX.md`／`PACKET_PROTOCOL.md`「32,625 個函式」→ 改寫 marker
口徑。② **`inspect-assets --deep` 重跑全綠、與文件逐項一致 0 漂移**：12,351/12,351 外層 CRC（576/576 加密）、
570/570 地圖、213/213 腳本、11,452 Sprite v2（125,857 影格／94,521 Atlas）、275/275 Ogg（5,514/5,514 頁）、
25/25 JPEG、4,239 ObjectTable 葉／8,488/8,886 可播狀態（2,915 雙層）／79,807 步、973/973 `mapTileLeavesOk`、
40/40 固定道具（3,852 放置）、61/63 dropOverrides（同 2 筆原版拼字 `Factory90:IItem/ItemBomb`
／`mine98:BoxFixedItem`）、PACK0001 46/46＋36/36＋10/10＋20/20、5/5 Cx*.fft、4/4 .ssd、`xmlInitNation=taiwan`、
`fxLangKeys=579`、`clientStringCount=4,920`、`tileInfoCount=1,589`、12,397 檔合計。③ **`sub_` 引用終局對帳**
（裸＋表格逸出、大小寫正規化）：docs 共 **944** 唯一 `sub_` 引用＝**934** marker-matched＋**10** 無 marker（7
個 Fabricated 歷史更正註記＋3 個 Phase 177 刻意保留：`542a5b`/`655101`/`591adf`）——**與文件記載集合完全一致**
（舊 934 為裸形口徑）。④ **其他實測**：`multisvr.ssd --inspect` **16 組 TW 登入端點**（8×3838＋8×3848，`210.208.92.71-78`
）✓；`export-map-catalog` **570/570** ✓；shallow audit OK；`EmoTE.idd` **86,922,520** B ✓；CI 結構完整 ✓。⑤ **重驗**：
`tsc --noEmit` **0 錯誤**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**、`--coverage` **93.58% line / 95.70% function**
；**本輪僅 docs 兩處措辭修正，無 src 行為變更**（LOC 36,256／37 檔）。**未完成（環境限制，無法宣稱）**：W
indows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。**文件同步**：
00_INDEX／PACKET_PROTOCOL（函式→marker 口徑）、FINAL_AUDIT_REPORT（#91 覆核戳）、SERVER_AUDIT
（新增第十三輪節）、packets/09（新增 `#91` 覆核段）、本文件 #91 row

### 變更 92 — 第十四輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十四度指示同題盤點。**本輪新角度＝文件↔程式碼交叉引用對帳**：① **修正 2 處文件事實錯誤**：
根 `README.md` 目錄結構表將 `CA.exe.c` 誤標為「**Ghidra 輸出**」——實為 **IDA Hex-Rays v9.5.0.261026**
（`CA.exe.c` 檔頭自述；其餘 9 處皆為 Hex-Rays）→ 已改寫；`docs/inventory/I_ENV_LIMITS.md` §I-7「現行 `a43fe47`」
為 #66 當時 HEAD 值（其後每輪皆入庫推送）→ 標註為當時值。② **文件↔程式碼路徑引用對帳**：docs＋README 全掃 **654**
個 path-like code-span token；「missing」全數可歸類為**已追蹤**／**刻意未入庫**（`server/config.json`、`package-lock.json`
、`node_modules/*`、本機 `coverage/`）／**client 資源字串**（`fxdynmapinfo.ssd`＝DYNAMICMAP_CACHE_FILE、`csysqstr.ssd`——皆已於 `CA.exe.c`
 字串上下文確認存在）／**文件對歷史誤稿的刻意引用**（`fix_*.ts`
、`net/udpProbe.ts`、`net/udpRelay.ts`、`tests/crypto.test.ts`，皆標「已刪除」或「已改寫」）——**0 個未解釋缺失引用**。
③ **S→C 實送 opcode 重計＝199**（188 個靜態字面值 − smokeProbe 之 C→S `0` ＋ 11 個變數 opcode 呼叫點：`login.ts`
syncTable `192/2/1/51`、`social.ts` `301/302`、`square.ts` `344/345`、`session.ts` sendEmpty `48/70/316`）——
與文件逐位一致。④ **SQLite schema 實測**：**18 表／17 索引**（`schema.sql` `CREATE TABLE`/`CREATE INDEX`
逐一計數）——一致；`check-config config.example.json` 實跑 **FX 資產 12/12 OK**。⑤ **client 檔名雙影對帳**：`fxdynmapinfo.ssd`
（DYNAMICMAP_CACHE_FILE）與 `fxdynimginfo.ssd`（DYNAMICIMG_CACHE_FILE，已追蹤）為**兩個不同 client 資源**，
docs/src 皆正確使用，非拼字錯誤。⑥ **依賴現況**（registry 查證）：`iconv-lite` **0.7.3**／`@types/bun` **1.4.5**
／`bun` **1.4.5**＝`latest`；`typescript` **7.1.1-rc** 維持（`latest=7.0.2`、`rc=7.1.1-rc`，7.1 無 stable）——
server README 註記屬實。⑦ **重驗**：`tsc --noEmit` **0 錯誤**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**
（無 src 變更）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——
與 §I 相同。**文件同步**：README（Hex-Rays 改正）、§I-7（`a43fe47` 標註當時值）、FINAL_AUDIT_REPORT（#92
覆核戳）、SERVER_AUDIT（新增第十四輪節）、packets/09（新增 `#92` 覆核段）、本文件 #92 row

### 變更 93 — 第十五輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十五度指示同題盤點。**本輪新角度＝封包文件 opcode 覆蓋率機械對帳**：① **C→S 235 = 235**——`03_CS_GENERAL_AND_GAME.md`
含 **121** 個 opcode 節（`0..47` **31**＋`64..159` **90**，含 `CS 119` 保留說明＝89 活躍）、`04_CS_EXTENDED.md`
含 **114** 個（`258..394`）；合計 **235**，與 router（`protocol_inventory.test.ts` 斷言 235）一致；`0..47` 缺
17、`64..159` 缺 6（`69/84/102/125/152/153`）皆為文件未列之非 opcode 空隙（`PKT_GEN` 固定 31／`PKT_GAME` 固定
89＋保留 `119`）。② **S→C 331+Connect 逐 opcode 覆蓋實測**：全掃 05/06/07 backticked token（逗號分隔 `375, 376`、
範圍語法 `39..45`、list-item 形式 `- \`128\``）→ `1..
381` **全數可找到**；唯一缺席 17 個皆 ∈ 文件 50 空號（`210, 216, 217, 218, 219, 223, 225, 236, 247, 265, 271,
307, 308, 321, 329, 360,
370`）；**規格層重計**（heading／表格 opcode 格／bullet／06 §4.1–§4.2 元件表第三欄／逗號格）：扣 50 空號後 **331 逐 opcode 全數有規格層文件**（`
344, 345`／`375,
376` 逗號格；`133/162/163/164/178` 見 06 §4.1–§4.2 元件表）；4 條相容 ack（`35/36/37/197`）皆在案（`35/36/37` 見 05、`
197` 見 07）；`0`＝Connect。③ **PACKET_PROTOCOL.md** 口徑一致（235／332／199／50 空號）。④ **本地 markdown 連結審計**（剝離 fence＋code span）：**30 links / 0 斷鏈**。⑤ **重驗**：`
tsc --noEmit` **0 錯誤**、`bun
test` **244 pass / 0 fail / 48,937 expects / 4 檔**；**本輪無 src 變更**；本輪覆核期後段精確化文件空隙措辭（#93 修正，無內容錯誤）。**規格層重計**：`1.
.
209` 槽位範圍格不計入 opcode 覆蓋（避免誤計）。（LOC 36,256／37 檔）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。**文件同步**：FINAL_AUDIT_REPORT（#93 覆核戳）、SERVER_AUDIT（新增第十五輪節）、packets/09（新增 `#
93` 覆核段）、本文件 #93 row

### 變更 94 — 第十六輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十六度指示同題盤點，本輪聚焦 **UDP 全面交叉盤點＋`C→S 137` 二進位糾正**。**發現與實作**：① **`C→S 137` 文件標注錯誤更正**
——原「回報本機 UDP 端點／NAT 資訊」與 `router.ts`「NAT reports」註解；二進位證據（`sub_5FB44C` L446664，全 8
呼叫點：`L273224/L273290/L276820/L276886`＝StageClear 靈魂掃描 `param=1/2`；`L307292`
 Bula `param=9`；`L307317` `CEvent2004Component` `param=14`
；`L307682` 通用事件 `param=v27[0]`；`L315463` `CMapActionRabbitCreate::sub_560FA6` `param=10`）payload
皆為**地圖／事件／物件生成結果**（`LOWORD/HIWORD` 像素座標 `40*tile[+39]`、物件 id），無任何網路端點／NAT
欄位；`docs/03 §137` 重寫、`router.ts` 註解更正、`§A` 對應列更正、`SERVER_AUDIT #7` 措辭同步，新增 **§F-14**
（含 `sub_5FB44C` 位址更正 L446669→L446664）；**行為不變**（伺服器生成權威、client spawn 上報靜默 NO-OP、
無需驗證）。② **UDP 實作落地清單補入 `docs/packets/08 §6.4`**（`net/udp.ts` 對照：inner payload
不透明原樣轉發＋`type=4` keep-alive 消費不轉發／outer drain 尾端 CRC 無效・截斷計 `bnb_udp_packets_dropped_total`
（合法幀照轉發）／src/dst 雙端 TCP-session IP＋同 channel/square 同房間綁定（`sessionsByAuthKey` O(1) 索引）
／`udpRelayPeerTtlMs`（60s）＋`udpRelayPeerSweepIntervalMs`（15s，`unref`）＋`maxUdpRelayPeers`（8192）＋per-
authKey `maxUdpPacketsPerSec`（300/s，`0`=不限）／Probe：coalesced datagram 逐 Op-5 幀各回覆且各佔 per-IP PPS
（`maxUdpProbePacketsPerSec` 60/s）、`MAX_PROBE_DATAGRAM_BYTES=256`、畸形 1:1 計 `bnb_udp_probe_malformed_total`
（不回覆）、per-IP 追蹤表 `maxUdpProbeIpTrackers`（16,384）、probe 回覆無放大係數）。③ **`S→C 127`（移除 UDP Peer）私服不發送**
：peer 到期／同房間綁定已可剪枝端點；`sub_676292` 僅設 dead 標記不清 endpoint，TW v34 未實機驗證跨局 slot
重用——**決策記錄於 §F-14**，不注入未驗證封包。④ **UDP 指標確認**：6 counters（`packets_relayed/dropped`、`probe_replies/throttled/malformed`
、`socket_errors`）＋2 gauges（`relay_peers`／`probe_tracked_ips`）與 `/metrics`（**43 `# TYPE`**）一致，
無新增指標、無行為變更。⑤ **驗證**：`tsc --noEmit` **0 錯誤**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**
（新鮮重跑）；markdown 表格審計 OK；本地 markdown 連結審計 OK；tracked 檔無私鑰／token／AWS key 樣式；`src`
真實 TODO／FIXME 標記 **0**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker
daemon 實跑——與 §I 相同。**文件同步**：FINAL_AUDIT_REPORT（#94 覆核戳）、SERVER_AUDIT（新增第十六輪節、#7
措辭）、packets/09（新增 `#94` 覆核段）、packets/08（新增 §6.4）、packets/03（§137 重寫）、本文件 §A／§F-
14／#94 row

### 變更 95 — 第十七輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十七度指示同題盤點，本輪聚焦 **UDP 第八輪冷複查＋`normIp` 修正**。**發現與實作**：① **`normIp` v4-mapped hex 雙元組未正規化（真實缺陷）**
——`::ffff:7f00:1` 僅剝前綴→ `7f00:1`；與 TCP `remoteAddress`（`127.0.0.1` 或 canonical `::ffff:127.0.0.1`）
形狀不符 → **UDP relay「endpoint IP == TCP session IP」勾稽永遠不通過，合法玩家 relay 流量被靜默丟棄**；
現已展開 dotted-decimal，新增 8 項斷言（6 `normIp`＋2 `isLoopbackHost`；expects `48,937→48,945`）；`isLoopbackHost("::ffff:7f00:1")`
由 `false`→`true`。② **UDP 面複驗（無變更）**：probe/relay 語意 vs `CA.exe.c sub_71E440`/`sub_675FE5`（type
0/1/4；未定義 type 靜默丟棄）、MTUDP coalescing、`4096 B` 上限、CRC-8 poly `0x07` MSB-first（TV7 向量 `03 00 05 a6`
/`03 00 02 b3` 實測一致）、埠位碰撞 fail-fast、8 counters＋2
gauges（`bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips`，零行為變更）、`S→C 127` 不發送（§F-14 決策維持）、`C→S 137`
更正（§F-14 維持）。③ **覆蓋率**：全檔 **95.70% function / 93.53% line**（`util/net.ts` 100/95.65；`net/udp.ts` 90.
48/81.33）。④ **驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,945 expects / 4 檔**
（新鮮重跑）；markdown 表格審計 OK；本地連結審計 OK；tracked 檔無私鑰／token。⑤ **本輪 1 項真實修復（normIp）＋文件同步**
（FINAL_AUDIT_REPORT／SERVER_AUDIT／packets/09 新增 `#95` 覆核戳、本文件 §F-15／#95 row、README/server README
現行 `48,945`）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——
與 §I 相同。src LOC **36,256→36,275**（test 47,384）

### 變更 96 — 第十八輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十八度指示同題盤點，本輪新角度＝**UDP 全覆蓋裁定＋Phase 168 對抗測試**。**發現與實作**：①
前輪 `net/udp.ts` **81.33% line** 未逐行裁定 → 新增 **13 項 e2e 對抗測試**：
probe（尾端垃圾仍服務合法幀＋anomaly 1:1 計數／非-`op5` 與 sub-2B 幀靜默忽略／`maxUdpProbePacketsPerSec=0`
不限／per-IP tracker 滿載先掃過期再退首鍵）；relay（前導幀 CRC 無效丟棄／coalesced 子-9B
內層逐幀遞補／`srcAuthKey===0`／表滿先驅逐過期項再收新 peer／滿載全活躍拒絕新 peer 不驅逐活躍 peer／dst TTL
過期驅逐＋丟棄／dst endpoint == src endpoint 丟棄／**NTP 倒退一小時 dst 自癒**）。② **剩餘 29 行全數裁定為 kernel／OS 防禦分支**
（`MSG_TRUNC`×2、send-false×2、send-throw×2、socket `error` 回呼×2、外層 catch），不可由 loopback 觸發，**未偽造覆蓋**
；裁定記 **§F-16**。③ **src 零行為變更**（缺陷為零）；`net/udp.ts` **81.33→90.82% line / 90.48% function**；
全檔 **93.53→93.07% line / 95.70→96.08% function**；test LOC **47,384→47,746**；src LOC **36,275** 不變。④ **驗證**：
`tsc --noEmit` **0 錯誤**；`bun test` **256 pass / 0 fail / 48,975 expects / 4 檔**（新鮮重跑）；markdown
表格審計 OK；本地連結審計 OK。⑤ 文件同步（FINAL_AUDIT_REPORT／SERVER_AUDIT／packets/09 新增 `#96` 覆核戳、
本文件 §F-16／#96 row、README／server README 現行 `48,975`／`256 pass`）。**未完成（環境限制，無法宣稱）**：W
indows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。

### 變更 97 — 第十九輪全庫複核（2026-12-11 本輪）

**背景**：使用者第十九度指示同題盤點，本輪新角度＝**實機啟動冒煙新鮮實跑＋UDP 面最終未知項清點**。**成果**：① **實機冒煙新鮮實跑 7/7 PASS**
（ports `18630-18635`／metrics `18690`、臨時 DB `0600`、SIGTERM 乾淨停機、臨時 DB 已刪）：UDP 探針回 `030002b3`、
4×TCP ver=34、`/health` 200、`/metrics` 200、`/metrics?format=prom` 恰 **43 個 `# TYPE`**
（`bnb_udp_probe_replies_total 2`、`bnb_udp_probe_tracked_ips 1`、`bnb_udp_relay_peers 0`、malformed `0`）。② **埠位／配置一致性複驗（0 漂移）**
：Dockerfile（`EXPOSE 3838/tcp 3839/udp 3840-3842/tcp 3850/udp`）／docker-compose.yml／.env.
example／`config.example.json` 的 6 個 UDP rateLimits 鍵（`300`/`60`/`8192`/`60000`/`15000`/`16384`）與 `config.ts`
預設全對齊。③ **文件缺口修補**：relay 的**獨立（world-less）模式**先前未記載——現於 `docs/packets/08 §6.4`
明文「僅供測試／離線對照」（跳過 token／TCP-session／同房間勾稽與 per-IP PPS，生產一律經 `startBnbServer`
傳入 world）。④ 靜態巡檢 `net/udp.ts`／`util/net.ts` **無 TODO/FIXME/placeholder/`as any`**；`4096 B`
（協定上限）／`256 B`（coalesced CRC 上限）／`60`（probe per-IP PPS，`rateLimits` 預設鏡射）
三組上限皆有文件背書。⑤ **src 零行為變更、無新增測試**（維持 **256 pass / 48,975 expects / 4 檔**、`tsc --noEmit` **0 錯誤**
、src LOC **36,275**、test LOC **47,746**）；markdown 表格審計 OK；本地連結審計 OK。⑥
文件同步（FINAL_AUDIT_REPORT／SERVER_AUDIT／packets/09 新增 `#97` 戳、本文件 #97 row、README「7/7 PASS」註記 `#97`
新鮮實跑）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與
§I 相同。

### 變更 98 — 第二十輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十度指示同題盤點（去掉 UDP 限定詞之全庫面），
新角度＝**env 逐 token 對帳＋SQL 樣板插值全倉重掃＋部署鏈靜態複核**。**發現與實作**：① **env 對帳**：`BNB_*` src 讀取 − 3 TS
 常數（`BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS`，`export const` 誤命中）= **52**
 ↔ `.env.example` **52**（含 `BNB_PUBLIC_HOST` 別名）一致；Dockerfile 僅缺 JSON 覆寫型鍵（註解載明 by design）。② **SQL 樣板插值全倉重掃命中 3 處（前輪「0 命中」記述過窄，
如實更正）**：`PRAGMA busy_timeout = ${busyTimeoutMs}`（`clampInt` 夾取 100..60,000，安全）、`PRAGMA table_info(${table})`（`hasColumn`；
全部呼叫點傳硬編碼字面值）、`adminCli` `stats` `COUNT(*) ... ${table}`
（同理）——皆既存安全，已加 `^[A-Za-z_][A-Za-z0-9_]*$` 識別符白名單防禦層（`hasColumn`／`stats count()`；
違反時 `RangeError`；**行為不變**）。③ **部署鏈**：`bun install --frozen-lockfile` 重跑 exit 0（29 套件，與 CI
相同路徑）；Dockerfile（multi-stage、`USER bun`、HEALTHCHECK TCP+UDP+metrics 探針）
／compose（`read_only`／`no-new-privileges`／`cap_drop ALL`／tmpfs `noexec,nosuid`
／`pids_limit 256`／`mem_limit 512m`）／`.dockerignore`／CI（`permissions: contents: read`、action SHA 釘選）
複查通過。④ **零可利用發現**（機密掃描 0、`as any`/`@ts-ignore`/`eval`/TODO 0、`console.log` 僅 index.
ts/tools/logger、S→C/C→S opcode 口徑與 protocol_inventory 斷言不變）；**src 行為不變**；測試維持 **256 pass / 0 fail / 48,975 expects / 4 檔**
；`tsc` **0 錯誤**；src LOC **36,275→36,285**（白名單防禦層）。⑤
文件同步（FINAL_AUDIT_REPORT／SERVER_AUDIT／packets/09 新增 `#98` 戳、本文件 #98 row／LOC 統計更正）。**未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。

### 變更 99 — 第二十一輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十一度指示同題盤點，新角度＝**「宣稱但不可重現」的驗證入庫＋全機械覆核**。**發現與實作**：
① **decoder fuzz 入庫**：`crypto_codec.test.ts` 新增 **Phase 169** 確定性性質測試（`xorshift32(0x5eed1234)`，
無 `Math.random`）：20,000 純隨機 Datagram＋20,000 突變（位元翻轉／截斷／尾接垃圾）＋`encode→decode` round-
trip（長度 1..254×8＝2,032 例）＝**42,032 案例、0 crash**；
結構不變式（`consumedBytes == Σ(frame.length + 2)`、frame ≤ 254、`frames.length ≥ 1`）全數斷言——取代 #
84「一次性 40,107 例 fuzz（腳本未入庫）」之不可重現聲明（README 口徑同步）；新增 3 項測試 → **256→259 pass**、
expects 48,975→**77,926**。② **機械覆核全綠**：668 個匯出符號×全樹（src＋tests）
引用計數＝**0 個零引用匯出**（死匯出掃描）；`schema.sql` **18 CREATE TABLE／17 CREATE INDEX** 與 docs「18
表／17 索引」一致；`bun install --frozen-lockfile` exit 0（29 套件）；env 52↔52 維持。③ **src 零行為變更**；`tsc` **0 錯誤**
；coverage（lcov 重測）**93.07% line / 96.08% function** 維持；src LOC **36,285**、test LOC **47,384→47,839**。
④ 文件同步（README／server README 現行 259 pass／77,926 expects／Phase 169 fuzz 口徑、FINAL_AUDIT_REPORT
／SERVER_AUDIT／packets/09 新增 `#99` 戳、本文件 #99 row）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.
exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。

### 變更 100 — 第二十二輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十二度指示同題盤點，新角度＝**不可信輸入邊界全倉再審（磁碟→ZIP→SmartStream→inflate）**。**發現與實作**
：① **`.ssd` 啟動讀取無上限（強化）**——`loadClientSsdAssets.loadOne`（`catalogs.ts`）與 deep-asset audit 的 `readFileSync`
（`packSubformats.ts`）**先前無大小限制**；新增 `MAX_SSD_FILE_BYTES = 64 MiB`（真品 `csysstr.ssd` 82,481 B
／`filterstr.ssd` 173 B；四個數量級餘裕）：超限 `.ssd` 視為缺失跳過（與既有「缺失即跳過」語義一致），deep-
audit 計為明確錯誤；新增 **Phase 170** 回歸測試（稀疏超限 `csysstr.ssd` 跳過、真品 `filterstr.ssd` 載入）→
測試 **259→260**、expects 77,926→**77,929**。② **確認已具備的上限（無變更）**：SmartStream inflate `maxOutputLength = min(expectedRawLen, 16 MiB)`
（`decodeSmartStream`）；PACK0001 `32 MiB`；minimap `16 MiB`；ZIP slice 串流 `chunkEnd > uncompressedSize` 即 `finishErr`
、配置僅請求片段長度；central directory 迴圈每次前進 ≥46 B 無活鎖；`locateZipMember` 配置 bounded by
實體檔案大小。③ **環境重建**：本輪沙箱遺失 `bun`/`node_modules`——以 `npm i -g bun@1.4.5`
＋`bun install --frozen-lockfile`（與 CI 相同路徑）重建後全綠。④ `tsc` **0 錯誤**；`bun test` **260 pass / 0 fail / 77,929 expects / 4 檔**
；coverage（lcov 重測）**93.06% line / 96.08% function**（較 #99 的 93.07/96.08 之 -0.01% line 為 +13
行新守衛所致，未退步）；src LOC **36,285→36,298**、test LOC **47,839→47,863**。⑤ 文件同步（README／server README
現行 260 pass／77,929 expects／93.06%、FINAL_AUDIT_REPORT／SERVER_AUDIT／packets/09 新增 `#100` 戳、本文件 #
100 row／LOC 統計更正）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker
daemon 實跑——與 §I 相同。

### 變更 101 — 第二十三輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十三度指示同題盤點，新角度＝**同步讀取／網路回應鏈的 byte-cap 缺口再審**。**發現與實作**：
① 先前 `readFileSync` 直接散落於 `loadExternalConfigFile`（未限大小 JSON config）、DB schema boot `schema.sql`、
`parsePackIndex` 各呼叫點（`Fx.idx` 200 KB；未限）、deep-asset audit 的整檔 `.idd`（authentic ≤ 86 MB；未限）、
font `.fft`（authentic ≤2.9 MB）、工具 `.ssd` inspect/inspect-assets（未限）——全部範圍均為 startup/tooling，
仍會先配置 Buffer 再檢查。新增 **`src/util/file.ts` `readFileCappedSync`**（fresh `statSync`；`RangeError` on
exceed；caps：text `4 MiB`／pack `.idx` `32 MiB`／font `.fft` `16 MiB`／whole-`.idd` `256 MiB`／工具 `.ssd` `4 MiB`）
，**全庫直接 `readFileSync` 僅剩助手本體**；`#100` 的 `.ssd` check-then-read 改為 cap-inside（消除 stat/read
race）；`loadClientSsdAssets` 仍以「缺失即跳過」語義轉為 skip。② **smoke probe HTTP body 無上限**
（`res.text()` 會把 `/health` 或 `/metrics` 任意大 chunk 全收）→ 新增 `MAX_SMOKE_RESPONSE_BYTES = 1 MiB`
＋`readSmokeResponseBodyCapped()`（`content-length` 預檢、streaming byte cap、超限 cancel）；Phase 172
回歸測試。③ Phase 171（capped file util）＋Phase 172 → 測試 **260→262**、expects 77,929→**77,935**；
coverage（lcov 重測）**93.06% line / 96.08% function**（23,078/24,798；functions 1,325/1,379）；src LOC **36,298→36,384（37→38 檔）**
、test LOC **47,863→47,898**；`tsc` **0 錯誤**。④ 文件同步（README／server README 現行 262 pass／77,935
expects／93.06%、FINAL_AUDIT_REPORT／SERVER_AUDIT／packets/09 新增 `#101` 戳、本文件 #101 row／統計更正）。**未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。

### 變更 102 — 第二十四輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十四度指示同題盤點，新角度＝**ZIP/pack/decoder 的 in-function 資源上限再審**。**發現與實作**：
① `#101` 已統一所有直接 `readFileSync`（config/schema/idx/idd/font），但 `.idd.zip`
路徑仍有**相信 archive 宣告大小**的配置：先前 `locateZipMember` 以 `cdSize`（僅受實體 fileSize 限制）`new Uint8Array(cdSize)`
；`.idd.zip` member `uncompressedSize` **不受 compressedSize 約束**，`readPackEntriesRaw`
/`readZipMemberSlices` 會據此配置過大輸出。實作 **`MAX_ZIP_CENTRAL_DIRECTORY_BYTES = 16 MiB`**、ZIP member `uncompressedSize >256 MiB`
reject、`.idd` stat cap（>256 MiB fail-fast）、entire `entries[].size` total cap（>256 MiB reject，避
database of archives 型巨大宣告）、`readZipMemberSlice`/`readZipMemberSlices` length/total caps（皆 before
allocation）；② API in-memory defense：`parsePackIndex` >32 MiB reject、`decodeSsdFile` input >64 MiB
reject（先於 magic check）。③ Phase 173（sparse 17 MiB fake central directory、`Fx.idd`>256 MiB sparse、
declared overflow entries、oversize requested length、absurd member uncompressed ZIP）與 Phase
174（`decodeSsdFile`/`parsePackIndex` direct input guards）→ 測試 **262→268**、expects 77,935→**77,945**；
coverage（lcov 重測）**93.01% line / 96.02% function**（23,102/24,837；較 #101 下降 0.05% 為 #102 新 guard
branch lines 之插樁成本，未弱化任何既有測試）；src LOC **36,384→36,437**（仍 38 檔）；test LOC **47,898→48,017**；
`tsc` **0 錯誤**。④ 文件同步（README／server README 現行 268 pass／77,945 expects／93.01%、FINAL_AUDIT_REPORT
／SERVER_AUDIT／packets/09 新增 `#102` 戳、本文件 #102 row／統計更正）。**未完成（環境限制，無法宣稱）**：W
indows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。

### 變更 103 — 第二十五輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十五度指示同題盤點，
新角度＝**runtime config 中「會被廣播給每個客戶端 / 會被反覆雜湊」的字串缺少上限再審**。**發現與實作**：① `BNB_MOTD`
／`overrides.motd` 先前**完全沒有**長度/控制字元檢查（JSON config 雖有 `root.motd` ≤240 與無 control chars
check，但 **env 路徑 `nonEmptyEnv("BNB_MOTD")` 繞過**）→ 超大 MOTD 會進入每個 Mode 0 Connect packet、含 `\x00-\x1f`
/`\x7f` 可干擾終端/客戶端顯示；新增 **`MAX_MOTD_CHARS = 240`＋`validateMotd()`**，env/override/default
皆檢查。② `BNB_METRICS_TOKEN`／對應 override 先前僅 `.trim()`，無長度/control 檢查 → `createHash("sha256")`
對每次 request 的 provided token 作 hash；新增 **`MAX_METRICS_TOKEN_CHARS = 256`＋`validateMetricsToken()`**。
③ `.env.example`／server README env table 補充 caps；Phase 175 → 測試 **268→269**、expects 77,945→**77,953**；
coverage（lcov 重測）**93.02% line / 96.02% function**（23,121/24,856；functions 1,328/1,383）；src LOC **36,437→36,468**
、test LOC **48,017→48,048**；`tsc` **0 錯誤**。限制與前輪相同，不宣稱。

### 變更 104 — 第二十六輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十六度指示同題盤點，
新角度＝**operator-supplied 非機密字串被廣播給所有客戶端 / 會被殼層開啟時的低級但真實洩漏再審**。**發現與實作**：
① `BNB_CHARGE_URL`／config `chargeUrl` 先前僅檢查 http(s)/長度/無空白/shell chars，卻允許 `https://user:pass@pay.example.com/charge`
內嵌帳密——該 URL 會經 `S→C 16`／`S→C 224` 送到每個客戶端（CA.exe `ShellExecuteA("open", lpFile)`），
洩漏營運帳密；`validateChargeUrl()` 現拒絕 `parsed.username || parsed.password`（server README env table
同步）。② `filterstr.ssd` 聊天過濾 `compileChatFilter()` 先前把任意多片語合併成單一 giant alternation regex——
錯配/惡意 filter asset 在 startup 或每次訊息上成本失控；新增 `MAX_CHAT_FILTER_TERMS = 512`
／`MAX_CHAT_FILTER_TOTAL_CHARS = 32 KiB`（dedup → longest-first → 超限截斷，union 上限 64 KiB escaped）。③ P
hase 176 → 測試 **269→271**、expects 77,953→**77,958**；coverage（lcov 重測）**93.02% line / 96.02% function**
（23,130/24,865；functions 1,328/1,383）；src LOC **36,468→36,482**、test LOC **48,048→48,065**；`tsc` **0 錯誤**。
限制與前輪相同，不宣稱。

### 變更 105 — 第二十七輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十七度指示同題盤點，
新角度＝**git 物件完整性再驗＋credential／argv 暴露面收尾＋全倉機械掃描回歸**。**發現與處理**：① **`git fsck --full` exit 0 且輸出為空**
——#90 記錄之 2 個 dangling blob（`e2f01a0…`＝本文件舊版／`39351d5…`＝根 README 舊版）現已不存在，
倉庫完全乾淨；`.git` 未擅改。② **`--metrics-token` argv 暴露提示**：`smokeProbe --metrics-token <tok>` 出現在
process list／shell history → HELP_TEXT 現明文建議共享/生產主機改用 `BNB_METRICS_TOKEN` env（server `README.md`
smoke 段同步）；旗標保留向下相容（CI/e2e 無依賴此旗標之斷言，僅 e2e 測 `parseSmokeCliArgs` 行為）。③ **`PacketWriter.zeros()` 呼叫點更正**
：先前盤點筆記「全倉無呼叫點（待定案）」不精確——`tests/e2e_server.test.ts` 多處直接使用（`:15565` `pwNeg.u16(0x1234).zeros(-3).zeros(NaN)`
、`:18943`／`:18944` `offerA.zeros(16)`、`:19590`／`:19594`／`:19596` `ob1.zeros(16)`、`:19936` `mv.zeros(8)`），
公共 codec API 保留、非缺陷、無需變更。④ **全倉機械掃描複驗 0 命中**：tracked junk／secrets／CRLF／conflict
markers／絕對路徑（`/home/user`、`C:\Users`）、測試 `.only`／`.skip`／vacuous assert／`TODO/FIXME/XXX`、裸空
catch、`Math.random`、`as any`／`@ts-ignore`／`as never`、`child_process`、`console.*` 越界（僅
index/tools/logger）；`git ls-files` **106** 檔無敏感檔名。⑤ `#104` push 後 CI `48805462662` **success**
（`build-and-test` 1m27s）。⑥ **驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **271 pass / 0 fail / 77,958 expects / 4 檔**
；coverage（lcov 重測）**93.01% line / 96.02% function**（23,130/24,867；functions 1,328/1,383）；src LOC **36,482→36,484**
（38 檔；HELP_TEXT 字串行 +2）、test LOC **48,065**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E
2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。

### 變更 106 — 第二十八輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十八度指示同題盤點，
新角度＝**外部 JSON catalog 陣列長度＋渲染器/upscaler 輸出像素預算（in-function 上限）再審**。**發現與實作**：
① `BNB_CONFIG_FILE` 的 `extraShopItems`／`extraMaps`／`extraPackages`／`extraQuests`
先前**只有 4 MiB `MAX_TEXT_FILE_BYTES` 整檔包絡、無 per-catalog 條目上限**——生成式/自動化配置可塞入數萬條目，
startup 驗證、`Set` 去重、catalog merge 與跨包交叉驗證成本隨之膨脹；
新增 **`MAX_EXTRA_SHOP_ITEMS = 4096`／`MAX_EXTRA_MAPS = 2048`／`MAX_EXTRA_PACKAGES = 4096`／`MAX_EXTRA_QUESTS = 4096`**
（`parseExternalConfigJson` 於逐項解析前 fail-fast，語義與既有 `root.channels exceeds client limit` 一致；
真品 TW v34 ≤570 地圖／商品目錄皆遠小於此）。② **渲染器配置**：`renderMapCollisionGridToRgba`
（`grid × cellSize ≤64` 最壞 ≈268 M px ≈ 1 GB）與 `compositeTexturedMapToRgba`
（`cols ≤ 256 × tileSize ≤ 128 + pad ≤ 1024` 最壞 ≈ 34,816² px ≈ **4.8 GB** 單張 RGBA）皆無獨立像素預算；
新增共享 **`MAX_MAP_RENDER_PIXELS = 8192 × 8192`（256 MiB）**，超限 `RangeError(/pixel budget/)`，動畫 APNG
逐幀亦受惠。③ **`renderFftTextToRgba`** 底層先前無文字長度限制（每 code unit 最多推進 ~32 px）；admin CLI 有 1..
512 檢查但函式自身無防禦線；新增 **`MAX_FFT_TEXT_CODE_UNITS = 2048`** guard（`RangeError`）。④ **`scaleRgbaNearest`**
先前僅限 `scale 1..16` 無輸出預算（多百萬 px atlas × `--scale 16` 需 >16 GB）；新增 **`MAX_SCALED_PIXELS = 64 × 1024 × 1024`（256 MiB）**
，超限 `RangeError(/pixel budget/)`。⑤ **已核對無缺口（無變更）**：handler 全部 `for` 迴圈計數皆經 `Math.min(..., r.remaining/k, …)`
夾取（`game.ts` drop/ai/rawCnt/territory、`room.ts`/`shop.ts`/`square.ts`/`social.ts`/`lobby.ts`/`login.ts`
全數逐一核對）；`world.clientChannels` 上限 `MAX_CLIENT_CHANNELS = 1024`（env JSON `root.channels` fail-
fast＋built-in catalogs）；`sendChannelUserCounts` u16 clamp；`PacketWriter.str/encStr` >0x7fff→u16(0)；`MAX_RX_BUFFER_BYTES = 256 KiB`
/socket；quest 先決條件 cycle 偵測 `visited` 集以 catalog 大小為上界；`allocItemBoxObjId` `size >= cap`
failsafe 驅逐最舊 ID（迴圈 ≤249 必終止）；`writeSlotAccessory` 255 上限；sparse-
file／`readFileCappedSync`／ZIP central directory／SmartStream `expectedRawLen ≤ 16 MiB` 皆維持。⑥ **Phase 177**
（externalConfig caps ×5 案例）＋**Phase 178**（pixel/code-unit guards ×4 案例）→ 測試 **271→280 pass / 0 fail / 77,975 expects / 4 檔**
；`tsc` **0 錯誤**；coverage（lcov 重測）**93.02% line / 96.02% function**（23,153/24,890；functions 1,328/1,
383，37 files）；src LOC **36,484→36,542**（38 檔）、test LOC **48,065→48,173**。**未完成（環境限制，無法宣稱）**：
Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。

### 變更 107 — 第二十九輪全庫複核（2026-12-11 本輪）

**背景**：使用者第二十九度指示同題盤點，
新角度＝**Sprite v2 雙層合成／admin CLI 資產匯出路徑的未驗證 canvas 配置（in-function 上限）＋ object-id 計數器消耗再審**
。**發現與實作**：① `compositeLayeredSpriteV2AlignedFrames`（`spritePng.ts`）逐幀配置 `width × height × 4`，
而 `width`/`height` 由未驗證 int32 `hotX`/`hotY` 與 `right−left` 差值推導——四角各 1×1 幀、hot 偏移 ±23,000
即要求 ≈46,001² px ≈ **8.6 GB**（`decodeSpriteV2AlignedFrames` 有 `MAX_SPRITE_PIXELS` 檢查，雙層合成無）；
新增 **`MAX_SPRITE_PIXELS` 上限檢查**（`RangeError(/exceeds limit/)`；`MAX_SPRITE_PIXELS` 現匯出供測試引用）。
② FX tile 兩個 inline frame-crop 路徑（`packSubformats.ts` `decodeStaticFrame`／`getTileFrame`）先前直接配置 `frame.width × frame.height × 4`
而**未驗證 crop 是否越界 atlas**（`decodeSpriteV2Frame` 有同檢查、inline 缺失）→ 補同款 `RangeError`
預檢（`FX frame #N crop [..] exceeds atlas WxH`）。③ `composeAlignedFramesToSheet`（ObjectTable sheet 匯出）
先前無 cell/grid 驗證（CLI `--cols` 有 1..256 綁，函式本身無防禦線）→ 新增 **cell 整數且 ≥1／cell 面積 ≤`MAX_SCALED_PIXELS`／sheet 總面積
 ≤`MAX_SCALED_PIXELS`／`colsOpt` 整數且 ≥1**
四道 `RangeError`。④ `allocItemBoxObjId` 探測迴圈原每次迭代呼叫 `allocRoomObjId`（消耗共享 bomb/object
計數器，最壞 249 次/次分配）→ 改為**局部輪轉**（`(id % cap) + 1`；終止性不變——failsafe 後 `activeItemBoxIds.size < cap`
恆有自由 ID）。⑤ **已核對無缺口（無變更）**：`parseSpriteV2` header/table
上限（`MAX_SPRITE_FRAMES`／`MAX_SPRITE_ATLASES`）；`decodeSpriteV2Atlas`
／`decodeSpriteV2AlignedFrames`／`decodeSpriteV2Sheet`（`MAX_SPRITE_PIXELS` 檢查）；`renderFftTextToRgba`
（`MAX_FFT_TEXT_CODE_UNITS`＋adv ≤16＋letterSpacing ≤16 → 寬度 ≤65,536 px）；framing `MAX_RX_BUFFER_BYTES`
／session `MAX_PENDING_TX_BYTES = 4 MiB`／dispatch depth `MAX_DISPATCH_QUEUE_DEPTH = 256`；packArchive `entry.size`
／`totalEntryBytes` caps；`readFileCappedSync`；metrics bearer `timingSafeEqual` 面（`#105`）；handler `for`
計數皆 `Math.min(...)` 夾取（`#106` 複核）。⑥ **Phase 179**（composite 預算 ×2 案例＋sheet grid ×1 案例）→
測試 **280→283 pass / 0 fail / 77,994 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.01% line / 96.02% function**
（23,169/24,911；functions 1,328/1,383，37 files；`bun test --coverage --coverage-reporter=lcov` 產生）；src LOC **36,542→36,583**
（38 檔）、test LOC **48,173→48,255**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO
/金流、Docker daemon 實跑——與 §I 相同。

### 變更 108 — 第三十輪全庫複核（2026-12-11 本輪）

**背景**：使用者第三十度指示同題盤點。**本輪新角度＝timer／socket-event／microtask 回呼的異常隔離缺口＋session dispatch FIFO 鏈次生失敗再審**
。**發現與實作**：① **`ClientSession.enqueueDispatch`**（`net/session.ts`）：若 `onError` reporter
自身拋錯（如 logger 失敗），先前 `.then(run)` 鏈持 rejecting promise，**之後同一 session 每一個 packet 靜默被吞**
且 dispatch 停擺；現 `run` 內 `onError` 以 `try/catch` 包覆、`prev.then(run, run)`、尾端再 `.catch(() => undefined)`
三層保險（Phase 180 以 reporter 必拋案例驗證 FIFO 順序 `handler→report→handler2`、session 不關閉）。② **`maybeEmitMatchStart`**
（`handlers/game.ts`）：先驗證房間狀態與 `loaded` 集合，
現改為**先解析 `world.getRoomSessions(room)` 再翻轉 `matchStarted`**，enumeration 失敗時房間維持「等待載入」
可重試，杜絕膠著於 `matchStarted=true` 但永遠不發 S→C 137（Phase 182 以 stub 強制 throw 驗證；`room.matchStarted`
不翻轉、guard timer 只觸發一次、server 續健）。③ **TCP socket 回呼路徑全面補齊異常隔離**（`server.ts`）：`open`
後的 `queueMicrotask(cleanupSession)` 加 `try/catch`＋最後手段 teardown（`removeSession` 本身拋錯時再以 inner `try/catch`
吞下）；`close`／`error` 回呼內 `cleanupSession` 加 `try/catch`
＋`tcp.*_cleanup_error` 結構化日誌；framing-error 清理與 `enqueued=false` 強制清理兩路徑同樣加 `try/catch`；`stopAll()` 逐 session 迴圈改為
 per-session `try/catch`＋`stop_cleanup_error`（`removeSession` 再拋錯時 inner `try/catch` 吞下，保證 `clearAllTimers`／listeners
 stop／`db.close()` 全部執行）；idle sweep 逐 session `try/catch`（`idle_sweep.session_error`）；orphan reaper tick
 整體 `try/catch`（`orphan_reap.failed`，對照 `maintenanceTimer` 既有 `maintenance.failed` 模式）；metrics `/health`／`/metrics`（JSON）
／`/metrics?format=prom` 三處 `getMetricsSnapshot`／`formatPrometheusMetrics` 呼叫點加 `try/catch`→ HTTP 500（`metrics.*_failed`
日誌，Phase 181 實測 500 而非崩潰）。④ **UDP relay peer sweep**（`net/udp.ts`）加 `try/catch`
（`udp_relay_sweep_error`，無 world 時退回 JSON `console.warn`）。⑤ **`matchTimeoutTimer`／`matchReturnTimer`
 probe／`matchForceReturnTimer`／`room.ts` `matchLoadTimer`／`square.ts` bomb fuse timer**
全部加 `try/catch`
＋`world.logger.warn`（`match_timeout_settle_failed`／`match_return_probe_failed`／`match_force_return_failed`
／`match_load_guard_failed`／`square_bomb_detonate_failed`）；return-probe 廣播失敗時 force-return timer
仍照常排程（安全網不缺漏）。⑥ **`roomsByChannel` 空內層 Map 洩漏回收**：`deleteRoomIfEmpty` 現於內層 `size===0`
時一併刪除外層 channel 鍵（`reapOrphanRooms`／`leaveCurrentRoom` 全路徑受惠，Phase 180 驗證）。⑦ **`allocateUniqueNickname` 最終回退修正**
：先前回退回傳**未驗證**候選（`u${accountId}_${Date.now()...}`，撞 UNIQUE 索引即 constraint error、
且依賴毫秒時鐘）；現改為 CSPRNG 隨機候選＋`isNicknameTaken` 驗證＋16 次嘗試上限，全敗明確拋錯（transaction
rollback，Phase 180 驗證；成功路徑 Phase 181 驗證）。⑧ **已核對無缺口（無變更）**：handler dispatch 已有 `onError`
保護（`malformedPackets`／`handlerErrors`）；`maintenanceTimer` 已有 `try/catch`；`net/udp.ts` relay message
handler 已有 per-frame try/catch；session `writeRaw` 全程 guarded；`stopAll` listener/UDP/db close 各自
try/catch；`enqueueDispatch` 溢出時 `this.close()` 語義不變；`cleanupSession` 的 `world.removeSession`
首行短利路徑**未**被任何現有測試視為可拋——但上述各臂皆已涵蓋。⑨ **Phase 180**（dispatch-chain
resilience／`deleteRoomIfEmpty` reclaim／nickname fallback throw ×3）＋**Phase 181**（fallback verified
candidate 成功路徑／metrics 500 三路徑 ×2）＋**Phase 182**（match-load guard catch arm、`matchStarted`
不翻轉、server 續健 ×1）＋**Phase 183**（orphan reaper tick 隔離／idle sweep per-session 隔離＋`stop()`
於持續拋錯時正常返回 ×2）＋**Phase 184**（`squareDominoes` 未點燃（`state ≠ 2`）chain 牆鐘 TTL：
建立／延伸時寫入 `updatedAtMs`，逾 `DOMINO_STALE_TTL_MS`（30 分鐘）未點燃者由 `pruneExpiredDominoes`
一併回收、釋放 `MAX_DOMINO_CHAINS` 槽位；`state = 2` 仍由 `DOMINO_IGNITED_TTL_MS` 治理，×2）→ 測試 **283→293 pass / 0 fail / 78,313 expects / 4 檔**
；`tsc` **0 錯誤**；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068——較 #107 下降 0.
15pp 全為新增防禦性 catch 臂的插樁成本（多數須故障注入方可觸發），functions 1,329/1,384 反而微升）；src LOC **36,583→36,806**
（38 檔）、test LOC **48,255→48,651**。⑩ **靜態複驗 0 命中**：`git diff` 新增行無 conflict
marker／`.only`／`.skip`／`Math.random`／`as any`／`@ts-ignore`／`child_process`；變更檔無 CRLF。**未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。

### 變更 109 — 第三十一輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十一次指示同題盤點（「竭盡所能把它們全都仔細弄清楚並實作完整；
完畢後再確認是否真的完整且無誤無疑慮並做整理」）。**新角度＝竭盡式交叉複驗（全新面機械核驗 10 項，0 新缺陷、0 src 變更）**
：① WorldMetrics 33 欄全量反查（32 counters **0 死計數器**；prom 輸出恰 **43** 行 TYPE＝32+11；`service`
label 全為靜態 login/channel/shop/square，無 label injection）② 客戶端可控 `count`→loop 全枚舉（`handlers/`
16 處全經 `Math.min(..., r.remaining/k, cap)`）③ timer 建立點 10 處全覆核（皆 `unref?.()` 或 stop 清理）④ in-
memory Map/Set 有界性總表（rate-tracker `setBoundedCharEntry`/`setBoundedIpWindow`＋`pruneRateLimitTrackers` TTL；
`roomVoteKicks` `voteKickTtl`；`sessionsByAuthKey` bucket reclaim；`pendingPkChallenges` ≤32 FIFO；`squareDominoes`
un-ignited TTL＝30min（Phase 184）；`squareReservedRooms` orphan reaper；`roomsByChannel` 空內層回收）⑤
交易邊界覆核（market list/buy/claim/cancel、gift 發送、exchange 結算（stack-merge
順序＋MAX_U32＋雙次庫存上限）、guild request/post（maxPerGuild 200／maxPerChar 10／maxPosts 200）、coupon、AI
reward——全 `db.transaction`＋再驗證；`adjustLucci` SQL 內 `MIN(MAX_U32, MAX(0, lucci+?))` 夾取）⑥ metrics
授權＝SHA-256 digest＋等長 `timingSafeEqual`（無長度不符拋錯）⑦
依賴／鎖檔覆核（`bun install --frozen-lockfile --dry-run` 通過；直接依賴僅 `iconv-lite@0.7.3`
＋devDeps（typescript 7.1.1-rc／@types/node），全部 SHA-512 integrity 釘選；bun 1.4.5 無內建 `pm audit`）⑧
衛生掃描（追蹤文字檔 **0 CRLF**；src `Math.random` **0**（全 CSPRNG）；`TODO/FIXME/XXX/HACK/未實作` **0**；
console.log 僅 index.ts／tools／logger）⑨ 文件機械審計（markdown 表格 code-span 感知 1,108 列 **0 問題**、
相對連結 **0 斷鏈**）⑩ **驗證（HEAD `8427932` 全新實跑）**：`tsc` **0 錯誤**；`bun test` **293 pass / 0 fail / 78,313 expects / 4 檔**
；coverage **92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384）；src LOC **36,806**
／test LOC **48,651**。**結論：伺服器側可實施之修復面已達本環境可達上限；剩餘未知全數為環境性（Windows 實機／官方 SSO·金流／Docker daemon／官方營運資料）或設計性（S→C 127 不發送／C→S 7/8/11
 診斷性 no-op／C→S 137 地圖事件探針（#94 二進位對照）／GameGuard／KR·CN-gated opcodes），非缺失。**

### 變更 110 — 第三十二輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十二度指示同題盤點。**新角度＝全新面機械核驗第二輪＋協定文件 parity 守護實作**。**發現與修正**：
① `docs/AUDIT_LOG.md` 第三十一輪章節 timer 清單誤植不存在之 `metricsSweep(×2)` → 更正為 `maintenanceTimer`
（前輪出於記憶推斷）。② **新增 `tests/protocol_inventory.test.ts` Phase 185**：`src/` 全部 `withOpcode(N)`
／`sendEmpty(N)` 字面量皆必須出現於 packets/05–07（S→C 189 個 emitter 全數文件有據；typed-union 參數
192|2|1|51、301|302、344|345、330（`#118` 轉義補修；`#110` 原始記錄未跳脫致表格多欄，內容不變） 與 `sendEmpty`
實際呼叫點 48/70/316 逐一核實，static scan 不回歸）。③ **全新機械核驗（非引用前輪）**：router C→S 235 case ↔
docs 03/04 **雙向差集皆 ∅**；WorldMetrics 33 欄 32 counter **0 死計數器**；prom `# TYPE` 恰 43（32+11）、`service=`
4 label 全靜態；metrics 授權 SHA-256 digest＋`timingSafeEqual`；count→loop **16 處逐一重測夾取**
（`login.ts:1484` `count = Math.min(2, …)` 確認；`game.ts:1848` `r.remaining < cnt*2` guard 確認）；timer 10
 建立點全 `unref`（game 3＋room 1＋square fuse 1＋udp interval 1＋server 3 interval＋gracefulDrain）；schema 18 表／17 索引（schema.sql）＋1
 個新索引（`idx_reports_target_char_id`，`runMigrations` 另 3 個 `CREATE INDEX` 與 schema.sql 完全一致＝冪等 no-op）
／`SCHEMA_VERSION=3`；`.env.example` ↔ src **55 個 `BNB_*` 1:1**
（3 個假陽性 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` 為 TS 常數）；`multisvr.local.ssd`
與 `makeMultisvr` 新產 **byte-for-byte 相同**（25 B）；`admin check-config config.example.json` **exit 0**
（FX 資產 12/12）；`bun install --frozen-lockfile --dry-run` 通過；追蹤檔 **0 CRLF**、`Math.random` **0**、TODO **0**
。④ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test` **294 pass / 0 fail / 78,315 expects / 4 檔**（+1
test／+2 expects＝Phase 185）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；
files=37；functions 1,329/1,384——src 不變，數值不變）；src LOC **36,806**／test LOC **48,688**。⑤ **未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。**結論：伺服器側可實施之修復面已達本環境可達上限；本輪唯一可實施項（S→C 協定文件 parity 守護測試）已實作；
剩餘未知全數為環境性或設計性，非缺失。**

### 變更 111 — 第三十三輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十三度指示同題盤點。**新角度＝config 死鍵全量反查＋git 物件健康＋branch diff 憑證掃描＋WorldMetrics↔prom parity 守護實作**
。**發現**：① **config 鍵全量反查 0 死鍵**——economy 39 鍵＋`aiBattleReward`、rateLimits 34 鍵、settlement 19
鍵**逐鍵反查 src 消費點（排除 `config.ts` 自身）→ 0 未接線／0 硬編碼殘留**；`DEFAULT_*_CONFIG` 全數外部化且外部檔案（`BNB_CONFIG_FILE`）經 `assertAllowedKeys` 白名單。
② **git 物件健康**：`git fsck --full` exit **0**（dangling blob 為歷史文件迭代殘留，無憑證）。③ **branch diff（`master...arena/4d7fcb9c-bnb-tw-34`）
憑證掃描**：`BEGIN PRIVATE KEY`／`AKIA`／`ghp_`／`xox*`
／`password:=` 樣式僅 2 筆假命中（測試 fixture 控制字元密碼 `pw\x07\x7f1`；#88 文件自指陳述）→ **0 真憑證**；`.gitattributes`
/`.editorconfig` 為二進位資產與 LF 治理，無異常。④ **新增 `tests/protocol_inventory.test.ts` Phase 186**：`WorldMetrics`
33 欄（32 counter＋`startedAt`）↔ prom emitter 1:1 parity（每 counter 欄恰被 `counters.<field>` 引用一次；
無界外引用；`# TYPE` 恰 **43**＝32 counter＋11 gauge）；補 `m[1]!` 修正 `noUncheckedIndexedAccess` 下 tsc
錯誤（`tests/` 首次以嚴格模式夾錯即修）。⑤ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test` **295 pass / 0 fail / 78,385 expects / 4 檔**
（+1 test／+70 expects＝Phase 186）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；
files=37；functions 1,329/1,384——src 不變）；src LOC **36,806**／test LOC **48,714**。⑥ **未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。**結論：伺服器側可實施之修復面已達本環境可達上限；本輪可實施項（metrics parity 守護＋tsc 夾錯）已實作；
剩餘未知全數為環境性或設計性，非缺失。**

### 變更 112 — 第三十四輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十四度指示同題盤點。**新角度＝實機冒煙＋S→C 文件內部算術全面機械閉合＋inventory 守護測試實作**。
**發現與實作**：① **實機冒煙（全新臨時實例，高位埠段 38910–38915、metrics 38900）7/7 PASS**：UDP 探針 `030005a6`→
`030002b3`；Login TCP `ver=34 ssdSync=[192,2,1,51]`；Channel/Shop/Square TCP 握手；anon `/health` **36 B**
（`{status:"ok",protocolVersion:34}`）；anon `/metrics` **401**；Bearer `/health` 含 4
營運欄位（uptimeSec/sessions/rooms/activeMatches）；Bearer `?format=prom` 恰 **43** `# TYPE`；SIGTERM
乾淨停機、臨時 DB 已刪。② **SQLite 覆核**：DB 檔案 mode `0600`；`integrity_check=ok`；`foreign_key_check` 空；`schema_version=3`
；18 表。③ **S→C 文件內部算術首次機器閉合並入庫**：packets/05–07 全記法展開＝恰 **331** documented（table
rows 含 compound cells `39..45`／`61, 64`／`65, 66`／`226..234`／`375, 376`；初始同步第二欄列 1/2/51/67；
bullets 128/131；component tables 133/162/163/164/178）；∪ `00_INDEX` 54-entry
空號清單＝**381 slots 全覆蓋**；∩＝{35, 36, 37, 197}（4 相容 no-op ack）；文件宣稱「331 逐 opcode 文件＋50
未逐列空號＋4 ack＋Connect(0)＝332/382 口徑」現以程式證明。④ **新增 `tests/protocol_inventory.test.ts` Phase 187**
守護此不變量（391 slots 覆蓋／∩／331 計數三重斷言；首跑抓出 5 個 bullet/component-table 記法遺漏——補 regex
後全綠）。⑤ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test` **296 pass / 0 fail / 78,389 expects / 4 檔**
（+1 test／+4 expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；src
不變）；src LOC **36,806**／test LOC **48,782**；`adminCli stats` exit 0；`git fsck --full` exit 0。⑥ **未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。⑦ **CI `48841897401` success**
（2026-12-11 push `736d7cc`；docs 記錄 commit `d0a6388` 被 concurrency 取消；`a2d00a0` CI `48842543895`
success）。⑧ **git 物件健康覆核**：`git fsck --full` exit **0**，列 **10 個 dangling blobs**（皆 cat-file
抽驗為文件／src 舊版快照，grep 無敏感資料）——先前「dangling blob 已不存在」筆記不精確，本輪以實測值校正；`.git`
未擅動。**結論：伺服器側可實施之修復面已達本環境可達上限；本輪可實施項（S→C inventory 守護）已實作；剩餘未知全數為環境性或設計性，非缺失。**

### 變更 113 — 第三十五輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十五度指示同題盤點。**新角度＝C→S 文件數值口徑全庫審計＋gating sets 守護＋env 逐 token 複驗＋冒煙重跑**
。**發現與實作**：① **docs 數值漂移修正**：`03_CS_GENERAL_AND_GAME.md` 引言與 `64..159` 部標題原稱 **`PKT_GAME`「89 個」／「合計 120 個 Opcode」**
——實測 0..47＝**31**、64..159＝**90** 個紀錄（89 活躍＋保留 `CS 119`），合計 **121 個**；`04_CS_EXTENDED.md`
引言「03 的 120 個」→ **121 個紀錄（120 個活躍）**。② **新增 `tests/protocol_inventory.test.ts` Phase 188**：`PRE_AUTH`
/`LOGIN_SERVICE`/`LOGIN_ONLY`/`SQUARE_ONLY` 四個 gating sets 皆 ⊆ documented C→S opcode（orphans＝∅）
＋設計不變量（`LOGIN_ONLY ⊂ LOGIN_SERVICE`；`SQUARE_ONLY ∩ LOGIN_SERVICE = ∅`；`SQUARE_ONLY ∩ LOGIN_ONLY = ∅`）
＋並釘死 03/04 文件宣稱數值（31／90／121／114／235）——防止本輪修正之口徑再漂移。③ **env 複驗 1:1**：`BNB_*`
src token **55** − 3 TS 常數（`BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS`）= **52** ↔ `.env.example` **50 active**
＋2 commented 別名（`BNB_CONFIG_FILE`、`BNB_PUBLIC_HOST`，皆 README env 表有列）——0 缺失 0
 多餘；`admin -- check-config config.example.json` **exit 0**
（fxAssets 12/12）。④ **實機冒煙 7/7 PASS**（全新臨時實例 ports 38920–38925／metrics 38910；anon `/health` **36 B**、
anon `/metrics` **401**、Bearer `/health` 含 4 欄位、Bearer prom 恰 **43** `# TYPE`；UDP `030002b3`；SIGTERM
乾淨停機；DB `0600`／`integrity_check=ok`／`fk_check` 空／`schema_meta schema_version=3`、18 表；臨時 DB
已刪）。⑤ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test` **297 pass / 0 fail / 78,439 expects / 4 檔**
（+1 test／+50 expects＝Phase 188）；coverage **92.86% line / 96.03% function**（23,279/25,068；files=37；src
不變）；src LOC **36,806**／test LOC **48,826**；`git fsck --full` exit **0**（同 10 個 benign dangling
blobs）；markdown 表格 **1,112 rows / 0 issues**、本地連結 **0 斷鏈**。⑥ **未完成（環境限制，無法宣稱）**：W
indows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。⑦ **CI `48847023444` success**
（2026-12-11 push `c10d79e`）。**結論：伺服器側可實施之修復面已達本環境可達上限；本輪可實施項（C→S 文件數值口徑守護）已實作；剩餘未知全數為環境性或設計性，非缺失。**

### 變更 114 — 第三十六輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十六度指示同題盤點。**新角度＝沙箱 git 中繼資料損毀修復＋config 白名單守護實作＋工具鏈遺失重建**。
**發現與實作**：① **沙箱 `.git` 中繼資料損毀並修復（關鍵）**：本輪開場發現 `HEAD`＝固定初始 commit `f31c03f`
（106 個追蹤檔全數變 untracked、本地分支/遠端追蹤參照遺失、`git ls-tree -r HEAD`=33）——依 #85 先例 `git fetch origin arena/4d7fcb9c-bnb-tw-34`
（`FETCH_HEAD`=`af6f784`），**修復前先逐檔 `git hash-object` 對帳**：remote tree 106 檔 **0 missing／0 mismatch／0 額外 untracked**
（工作樹位元組級相同）→ 才 `git reset --hard FETCH_HEAD` → HEAD 回復 `af6f784`、工作樹 clean、`git fsck --full`
exit **0**。② **沙箱工具鏈遺失並重建**：`/usr/local/bin/bun` 消失＋`server/node_modules` 僅賸 1 項目錄 → `npm i -g bun@1.4.5`
＋`bun install --frozen-lockfile`（8 packages，與 CI 路徑一致）。③ **新增 `tests/protocol_inventory.test.ts` Phase 189**
：`config.example.json` 全部 root keys（18）／`economy`（40）／`settlement`（19）／`rateLimits`（34）／巢狀 `extraShopItems`
／`extraPackages`／`extraQuests`／`starterItems`／`gachaPool`／`eggPool` 皆 ⊆ 對應 `ALLOWED_*_KEYS`；
頂層／集合項數值釘死（`ALLOWED_SERVER_KEYS` **34**——與文件 `#86` 之 34 項紀錄一致；`ALLOWED_RATE_LIMIT_KEYS`
34；`ECONOMY` 40；`SETTLEMENT` 19；`ROOT` 18）——防止「新 checkout 即 config error」型崩潰與白名單文件漂移；
初次誤植 `rootKeys.size=19`（實為 18）首跑即紅→修正後綠。④ **冒煙 7/7 PASS**（全新臨時實例 ports
38930–38935／metrics 38912；UDP `030002b3`、Login `ssdSync=[192,2,1,51]`、anon `/health` **36 B**、anon `/metrics` **401**
、Bearer prom 恰 **43** `# TYPE`；DB `0600`／`integrity_check=ok`／`fk_check`
空／`schema_meta schema_version=3`、18 表）——清理瑕疵：初次 kill 指向錯誤 PID、殘留進程已補殺、埠全關閉、
殘留臨時 DB 已刪。⑤ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test` **298 pass / 0 fail / 78,621 expects / 4 檔**
（+1 test／+182 expects＝Phase 189）；coverage **92.86% line / 96.03% function**（src 不變）；src LOC **36,806**
／test LOC **48,888**；`git fsck --full` exit **0**；markdown 表格 **1,113 rows / 0 issues**、本地連結 **0 斷鏈**。
⑥ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I
相同。⑦ **CI `48884848171` success**（2026-12-11 push `9ea2a47`）。**結論：伺服器側可實施之修復面已達本環境可達上限；本輪可實施項（git 損毀修復＋config↔白名單守護）已實作；
剩餘未知全數為環境性或設計性，非缺失。**

### 變更 115 — 第三十七輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十七度指示同題盤點。**新角度＝封包文件交叉引用完整性機器化＋Phase 引用一致性＋安全面覆核**。**發現與實作**
：① **兩項新機械審計**：A. 全 docs 抽出 `C→S <n>`／`S→C <n>` 引用 → **`packets/03..07` 內全部引用皆指向已文件化 opcode（0 dangling；9 處 `C→S 235` 全為計數口徑非
 opcode 引用，假陽性已排除）**
；B. 全 docs 之 `Phase NNN` 引用 ↔ src/tests 實作對照 → **0 缺漏**。② **安全面覆核**：密碼路徑 `Bun.password.hash`
（Argon2id）＋missing-user dummy-hash 延遲均攤＋auto-register TOCTOU 以 `INSERT` 競態收斂；無 `subprocess`
／`eval`／`allocUnsafe`／`parseFloat`／無界 `new Array()`／path-with-client-var；`db.exec` 之唯一插值 `PRAGMA busy_timeout`
受 `clampInt` 夾取（已知安全）；gift claim 採 transaction＋條件式 `UPDATE ... WHERE claimed = 0`
（`changes === 0` 即放棄、杜絕重複領取）；無 `.only`／`.skip` 聚焦測試（誤命中 `sendShopExit()` 假陽性已排除）。
③ **新增 `tests/protocol_inventory.test.ts` Phase 190**：`packets/03..07` 內每個 `C→S`／`S→C` opcode 引用皆 ∈
已文件 opcode 集。④ **實機冒煙 7/7 PASS**（全新臨時實例 ports 38940–38945／metrics 38914；UDP `030002b3`、L
ogin `ssdSync=[192,2,1,51]`、anon `/health` **36 B**、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`；
SIGTERM 乾淨停機（正確單 PID kill）、埠全關閉、臨時 DB 已刪；DB `0600`／`integrity_check=ok`／`fk_check`
空／`schema_meta schema_version=3`、18 表）。⑤ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test` **299 pass / 0 fail / 78,878 expects / 4 檔**
（+1 test／+257 expects＝Phase 190）；coverage **92.87% line / 96.10% function**（23,280/25,068；files=37；
functions 1,330/1,384——src 不變，覆核值微升）；src LOC **36,806**／test LOC **48,933**；`git fsck --full`
exit **0**；markdown 表格 **1,114 rows / 0 issues**、本地連結 **0 斷鏈**。⑥ **未完成（環境限制，無法宣稱）**：W
indows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。⑦ **CI `48889333966` success**
（2026-12-11 push `6c3df0e`）。**結論：伺服器側可實施之修復面已達本環境可達上限；本輪可實施項（交叉引用守護）已實作；剩餘未知全數為環境性或設計性，非缺失。**

### 變更 116 — 第三十八輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十八度指示同題盤點。**新角度＝金流原子性路徑覆核＋Admin CLI 三重註冊閉合審計**。**發現與實作**：
① **金流原子性路徑覆核**：`buyMarketListing`（transaction＋條件式 `UPDATE ... WHERE status = 0` 防雙賣；扣款→
入帳單一交易；稅額夾取；proceeds 分塊累加、溢位安全（`BigInt`＋1M 筆上限、< Number.MAX_SAFE_INTEGER））、`claimGift`
（transaction＋條件式 `UPDATE ... WHERE claimed = 0`＋`changes === 0` 即放棄、inventory cap 預檢）、`redeemCoupon`
（transaction＋每帳號唯一 `coupon_redemptions` PK 硬背板＋同步序列化下 check-then-increment 安全）；
gachapon/weighted pool 以 `node:crypto.randomInt`（CSPRNG）抽獎、池上限 256 項／weight 1..1,000,000／total ≤
2^48−1 均有界。② **Admin CLI 三重註冊閉合審計並實作守護**：HELP_TEXT **44** 指令 = `COMMAND_MAX_POSITIONAL`
43 keys＋`send-memo` 特例 = main switch 38 cases＋6 pre-SQLite
離線處理器（`check-config`/`inspect-assets`/`list-assets`/`export-asset`/`export-map-catalog`/`render-font`）——
dispatch↔known↔help 三集合**完全相等**、`bun admin -- help` 實跑恰 **44** 指令 ✓ README 宣稱屬實。③ **新增 `tests/protocol_inventory.test.ts`
 Phase 191**
：上述 parity 釘死（44/43/38/6 結構性不變量＋三集合相等斷言）。④ **實機冒煙 7/7 PASS**（全新臨時實例 ports
38950–38955／metrics 38916；UDP `030002b3`、Login `ssdSync=[192,2,1,51]`、anon `/health` **36 B**、anon `/metrics` **401**
、Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；DB `0600`
／`integrity_check=ok`／`fk_check` 空／`schema_meta schema_version=3`、18 表）。⑤ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**
；`bun test` **300 pass / 0 fail / 78,892 expects / 4 檔**（+1 test／+14 expects＝Phase 191）；coverage **92.86% line / 96.03% function**
（23,279/25,068；files=37；functions 1,329/1,384——src 不變）；src LOC **36,806**／test LOC **48,965**；`git fsck --full`
exit **0**；markdown 表格 **1,116 rows / 0 issues**、本地連結 **0 斷鏈**；CI run `48892705552`（`32ace7a`）**success**
。⑥ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I
相同。**結論：伺服器側可實施之修復面已達本環境可達上限；本輪可實施項（admin CLI parity 守護）已實作；剩餘未知全數為環境性或設計性，非缺失。**

### 變更 117 — 第三十九輪全庫複核（2026-12-11 本輪）

**背景**：使用者三十九度指示同題盤點。**新角度＝機械掃描回歸＋repo-integrity 守護實作＋makeMultisvr 殘餘分支補覆蓋**。
**發現與處理**：① **機械掃描回歸（全新角度）**：544 個匯出函式/常數/類別跨 src＋tests 引用計數→**0 真死匯出**
（子行程測試路徑不可歸因覆蓋辨識）；空 catch **4** 處全數刻意（config IPv4 驗證、euc-kr TextDecoder 能力偵測、
missingSprites 累計 ×2，皆有註解與續行邏輯）；`console.*` 僅 index/tools/logger＋3 處刻意 fallback（config warnConfig、udp socket error ×2）；
機密樣式（私鑰/AKIA/ghp_/xox*
/AIza*）tracked 檔 **0 真憑證**；`.env*` 僅 `.env.example`（官方範本，無真值）；`.gitignore` 涵蓋 `.env`
/`config.json`/`*.db*`/`coverage/`；compose／Dockerfile／CI 一致（非 root、read-only、cap_drop ALL、no-new-
privileges、pids_limit、SHA 釘選）；`docker-compose.yml` 環境變數白名單與 README 對齊。② **新增 `tests/protocol_inventory.test.ts`
 Phase 192（repo-integrity 守護）**
：CA.exe `5,244,882` B、`CA.exe.c` `796,228` 行（0x0A 實測）、Hex-Rays `//----- (addr)` marker **32,625**
（實測斷言）；PACKET_PROTOCOL headline 數值（`5,244,882`/`796,228`/`32,625`/`235`/`332`/`331`/`381`/`382`）；
11 個 packets/ 文件存在性；00_INDEX 覆蓋率表 `C→S **235**`／`S→C **332**` 首格；schema.sql **18 表（17 領域＋schema_meta）／17 `CREATE INDEX`**
（runtime 另由 `runMigrations()` 補 `idx_reports_target_char_id` 共 18 個）
（**`#121` 後此斷言更新為 file-level 19 個、runtime 另建 `idx_reports_reporter_id` 共 21 個**）；bun 1.4.5 於
package.json `engines`／`Dockerfile`／`ci.yml`／README 四處一致。③ **新增 Phase 193（makeMultisvr 殘餘分支）**：
parser 錯誤分支（`--entry` 三段/四段、port/group 越界、`--inspect`/`--out` 空白路徑、預設建置路徑 127.0.0.1:
3838 g0、`--port 0/65536`、`--group 256/z`）＋ multi-group .ssd 解析迴圈（合成 `groupCount=1` SmartStream 檔）——
makeMultisvr.ts line 覆蓋率 **65.0%→73.7%**。④ **注意事項**：runtime DB 含 `sqlite_sequence`（AUTOINCREMENT
簿記表），故 `sqlite_master` 顯示 **19** 表＝schema 18 表＋1；文件「18 表」口徑不變。⑤ **驗證（HEAD 全新實跑）**：
`tsc` **0 錯誤**；`bun test` **302 pass / 0 fail / 78,942 expects / 4 檔**（+2 tests／+50 expects＝Phase
192/193）；coverage（lcov 重測）**92.91% line / 96.03% function**（23,291/25,068；files=37；functions 1,329/1,
384）；src LOC **36,806**／test LOC **49,072**；`git fsck --full` exit **0**；markdown 表格 **1,117 rows / 0 issues**
、本地連結 **0 斷鏈**；CI run `48895987712`（`ac60527`）**success**。⑥ **未完成（環境限制，無法宣稱）**：W
indows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I 相同。**結論：伺服器側可實施之修復面已達本環境可達上限；本輪可實施項（repo-integrity 守護＋makeMultisvr 殘餘覆蓋）已實作；
剩餘未知全數為環境性或設計性，非缺失。**

### 變更 118 — 第四十輪 Login UDP 專項複核（2026-12-11 本輪）

**背景**：使用者第四十度指示「再三交叉確認盤點 Log in 的 UDP 及其相關」。**發現與處理**：① **真缺失（已修）**：
Login UDP probe 的 per-IP PPS 追蹤表只插入、過期條目恆留（1s 窗過期後 entry 仍佔位直到表滿才被動退場），`bnb_udp_probe_tracked_ips`
gauge 與表本體隨時間單調增長、洩漏至 `maxUdpProbeIpTrackers`（16,384）上限才停——**修復**：`net/udp.ts` 新增 `PROBE_SWEEP_INTERVAL_MS = 15_000`
的 `unref` 週期 sweeper（`startLoginUdpProbe` 第 5 參數 `sweepIntervalMs`，預設 `15_000`；`maxPpsPerIp <= 0` 或 `sweepIntervalMs`
 非有限／`<= 0` 時不建立；sweep 刪除 `windowStartMs > now`
或 `now - windowStartMs >= 1_000` 之條目後 `noteTrackedIps()` 使 gauge 歸零；sweep
內部例外隔離（`udp_probe_sweep_error`，world→logger.warn／else JSON `console.warn`，listener 永不倒下）；`close()` `clearInterval`
）。**新增 Phase 194 ×3 案例**（`tests/e2e_server.test.ts`）：20ms cadence 下 1s 窗過期後 gauge 1→0；`maxPpsPerIp=0`
不建 timer 且 `close()` 冪等；故障注入（throwing gauge setter）下 sweeper catch 觸發 `udp_probe_sweep_error`
且 probe 續答。② **文件錨點修復**：`docs/packets/00_INDEX.md` 登入 UDP 探測 `08 §4`→**`08 §3`**（probe 實位於
§3.1/§3.2；§4 為遊戲內 P2P）；`docs/packets/08` §6 編號第 4 項升格為**`### 6.4`**正式小節（並補 `### 6.1`
–`6.3` 標頭；歷次引用 `08 §6.4`（#94／#97／SERVER_AUDIT／09）現可解析），§6.4 增 probe sweeper 補記。③ **裁定（維持）**
：`decodeMtUdpFrame`／`decodeMtUdpFrames` src 零呼叫、僅測試使用——**保留**（測試側 canonical decoder，`decodeMtUdpFramesDetailed`
之交叉驗證基準）；`00_INDEX TV7` CRC8 值（`03 00 05 → A6`／`03 00 02 → B3`）以 `bun -e`
實測一致（`crc8(0, [03 00 05]) = 0xA6`、`crc8(0, [03 00 02]) = 0xB3`，無需修改）。④ **驗證**：`tsc --noEmit` **0 錯誤**
；`bun test` **305 pass / 0 fail / 78,950 expects / 4 檔**（+3 tests／+8 expects，Phase 194 ×3）；
coverage（lcov 重測）**92.91% line / 96.10% function**（23,311/25,089；files=37；functions 1,331/1,385）；`net/udp.ts` **89.2%
 line（307/344）／90.9% function（20/22）**
，剩餘 37 行＝kernel/OS 防禦臂（MSG_TRUNC／send-false／send-throw／socket `error` callbacks）＋relay per-
frame catch／relay sweep catch（world-fault conceal 臂，與 probe sweep catch 同類；probe sweep catch
已以故障注入覆蓋，relay 臂維持 #96 裁定）＋probe sweeper `console.warn` else 分支（無 world 時 sweep
內無會拋出之路徑，結構性不可達）；src LOC **36,843**／test LOC **49,169**（e2e 46,613 行）；實機冒煙 **7/7 PASS**
（全新臨時實例 ports `18730-18735`／metrics `18790`；UDP `030002b3`、4×TCP ver=34、anon `/health` **36 B**、
anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、`bnb_udp_probe_tracked_ips 1`；SIGTERM 乾淨停機、
埠全關閉、臨時 DB 已刪、DB `0600`）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO
/金流、Docker daemon 實跑——與 §I 相同。**文件同步**：README／`server/README.md`（現行 305 pass／78,950
expects／92.91%）、FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 `#118` 戳、本文件 #118 row／§H 現行值

### 變更 119 — 第四十一輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十一度指示同題盤點——
「仔細再三交叉確認盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；
竭盡所能把它們全都徹底弄清楚並仔細實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理」。**新角度＝全新面機械核驗「Map/Set 有界性總表」——先前輪次覆核 world 級 tracker，
本輪覆核 `handlers`／`tools`／`data`／`db` 四層所有 `new Map`／`new Set` 建立點**
。**發現與處理**：① **handlers 層 25 處 `new Map`／`new Set` 全為區域常數或文件化 readonly 常數**（game.ts 4× `new Set(...)`
區域隊伍集合；room.ts 9（區域；`VALID_GAME_MODES` readonly（0..16））；login.ts
4（`activeKeys`／`selfAccountIds`／`newCharIds` 區域）；lobby.ts 1；router.ts 4 gating
sets（`PRE_AUTH_OPCODES` 26 op／`LOGIN_SERVICE_OPCODES` 24 op／`LOGIN_ONLY_OPCODES`／`SQUARE_ONLY_OPCODES`，
皆 readonly）；square.ts 佇列上限 `MAX_SQUARE_BOMBS`＝256、`MAX_SQUARE_BOMBS_PER_PLAYER`＝16、`MAX_DOMINO_CHAINS`
＝64、`MAX_DOMINO_CHAINS_PER_PLAYER`＝8、`DEFAULT_SQUARE_MAX_DROPS_PER_PACKET`＝49、`SQUARE_BOMB_FUSE_MS`＝2,
500；lobby `ROOMS_PER_PAGE`＝8／`USERS_PER_PAGE`＝11）——**0 處無界狀態**。② **tools 層**：`adminCli.ts` **18**
處皆靜態 flag
白名單（`BOOLEAN_FLAGS`／`VALUE_FLAGS`／`COMMAND_*`）或區域 `tiMap` cache；`makeMultisvr.ts`（`MULTISVR_FLAGS` readonly）
、`smokeProbe.ts`（`VALUE_FLAGS` readonly）各 1 處。③ **data 層**：`externalConfig.ts` **13**＝`ALLOWED_*`
白名單 readonly Set＋`SERVER_KEY_TO_ENV`（readonly Record，實測 **34 keys ↔ `ServerRuntimeConfigOverrides` 型別欄位 1:1**
）；`packSubformats.ts` **33** 個 Map/Set 全為解析期區域暫存（`decodedMapCache`／`tilesByObjIdx`／`blockSet`
等，隨函式返回釋放）；`packArchive.ts` 區域（`decodedMapCache` 等）；`catalogs.ts` 模組級 readonly
靜態資產圖（`SHOP_ITEM_MAP`／`SHOP_PACKAGE_MAP`）；`channelIdentity.ts` 區域 `counts`。④ **db 層**：`database.ts`
2 處區域（`slot_idx` 對照 Map、`guildIds` 區域 Set）。⑤ **per-session 有界性實測**：`pendingProposals`
≤2（key＝1P/2P `targetChar.id`；第三方 proposer 覆寫同 key＋S→C 252(15) 通知解鎖）、`pendingPkChallenges` ≤32 FIFO
（`size > 32` 退最舊）、`invitedRooms` ≤32 FIFO（lobby.ts cap 32）、`pendingGuildInvite` 單一可空；皆隨
disconnect／`C→S 12`／kick／password-change 清空。⑥ **world 級有界性複核全綠**：`pruneRateLimitTrackers` **15 張 tracker 全涵蓋**
（square/room/battleAction per-account＋loginFailures/loginAttempts/register/dupCheck per-IP
＋coupon/chat/memo/invite/query/passwordChange/write per-account＋`roomVoteKicks` `voteKickTtlMs`
＋`lastQmark`／`dailyQmark`／`lastMegaphone`／`lastReport`／`lastSquareRoom` 5 張 charId 表）；`authTokens` `MAX_AUTH_TOKENS`
hard-cap＋`activeKeys` 保護＋24h `AUTH_TOKEN_TTL_MS`；`sessionsByAuthKey` O(1) 索引＋空桶即時 `delete`
＋`getActiveSessionsByAuthKey` 惰性清理；`squareDominoes` `DOMINO_STALE_TTL_MS`＝30min（Phase 184）
／`DOMINO_IGNITED_TTL_MS` 雙 TTL（`pruneExpiredDominoes`）；`squareReservedRooms` 60s orphan
reap（`SQUARE_RESERVATION_TTL_MS`）＋`deleteRoomIfEmpty`；`squareBombTimers`／`squareBombOwnerById` 雙表 `clearSquareBombTimers`
（`leaveSquare`／`clearRoomTimers`）；`roomsByChannel` 空內層 Map 回收（#108）；`room.bombs` ≤512／slot ≤64；`MAX_PENDING_TX_BYTES`
＝4 MiB／`MAX_DISPATCH_QUEUE_DEPTH`＝256（`net/session.ts`）；全 10+ 個 timer 建立點皆 `unref` 或於 `stopAll`
／`clearAllTimers` 清理。⑦ **機械核驗全綠**：`process.env` 直讀僅 `config.ts`(7)／`tools/`(3)；WorldMetrics **33**
欄無死計數器（全被引用）；env parity **52=52**（55 src-real token − 3 TS 常數＝52 ↔ `.env.example` 52）；live
prom 恰 **43** `# TYPE`（`BNB_METRICS_TOKEN` 配置下 anon `/metrics` **401**、Bearer **200**、anon `/health` **36 B**、
Bearer `/health` **91 B**）；markdown 表格（fence 排除法）**1,118 rows / 0 unclosed**；本地連結（剝離 code
span/fence）**0 斷鏈**；`.skip`／`.only`／vacuous expect／`Math.random`／`as any`／TODO＝**0**；`tsc --noEmit` **0 錯誤**
；`bun test` **305 pass / 0 fail / 78,950 expects / 4 檔**（連續 3 次全綠，數值不變）。⑧ **實機冒煙 7/7 PASS**
（全新臨時實例 ports `18760-18770`／metrics `18791`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP
ver=34、anon `/metrics` **401**、Bearer `/metrics` **200**、prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機、
埠全關閉、臨時 DB 已刪、DB `0600`。（另記：未設 token 之 localhost 實測 anon `/metrics` **200**——loopback＋無
token 為設計性開放，README env 表已載。）⑨ **本輪 0 src／0 test 變更**——全庫可實施之修復面已達本環境可達上限；
本輪未發現可實施之真缺失。**⑩ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO/金流、D
ocker daemon 實跑、官方營運資料／`filterstr.ssd` 簽章、GameGuard——與 §I 相同。**文件同步**：FINAL_AUDIT_REPORT
／SERVER_AUDIT／`packets/09` 新增 `#119` 戳、README／`server/README` 現行值覆核（305／78,950／92.91 不變）、
本文件 #119 row。**CI run `48905402479`（commit `7c3717c`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。**結論：伺服器側可實施之修復面已達本環境可達上限；
剩餘未知全數為環境性（Windows 實機／官方 SSO·金流／Docker daemon／官方營運資料）或設計性（S→C 127 不發送／C→S 7/8/11 no-op／C→S 137 探針／KR·CN-gated opcodes／GameGuard），
非缺失。**

### 變更 120 — 第四十二輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十二度指示同題盤點。**新角度＝交叉驗證所有面向＋硬編碼逐一歸類**——全庫共用上限字面值歸名、SQL↔
schema 全量比對、catalogs 完整性審計、Admin CLI 三重閉合覆核、死狀態移除。**發現與修復（真缺失 4 項，皆已修）**：
① **死狀態 `room.syncObjects`／interface `NetSyncObject`**（world.ts field＋interface、建立點、2 處 `.clear()`、
e2e 3 處、server/README 1 處）——全庫零 writer（sync objects 為 client→client P2P（UDP opcode 4，TW v34 `CNetSyncMan`：
`sub_5FD97C`／`sub_5FCBA1` 僅轉售 `C→S 138 → S→C 180` lifecycle），比對 `CA.exe.c` 確認後**整體移除**（grep
全庫零殘留引用）。② **`adminCli send-memo` 內文靜默截斷 200 → 300**（`MAX_MEMO_BODY_LEN`；原先 GM 備忘最多僅
200 字，與 `C→S 300` 的 300 上限不一致；`--force` 路徑同修）。③ **房間標題上限不一致**：handlers（C→S 75／C→S
83）40 vs `world.createRoom` backstop **60** → 統一 `MAX_ROOM_TITLE_LEN = 40`。④ **房間密碼上限不一致**：
handlers 16 vs backstop **24** → 統一 `MAX_ROOM_PASSWORD_LEN = 16`（所有入站路徑本來就 ≤16，backstop
收斂非行為變更）。**硬編碼歸名（新增 `server/src/util/text.ts`）**：`MAX_CHAT_TEXT_LEN`＝200（10 處
chat/guild/intro/notice）＋`MAX_MEMO_BODY_LEN`＝300（2 處 memo body）＋`MAX_TARGET_NAME_LEN`＝32（8 處 target
nickname／custom title／region／login-read account cap）＋`TW34_NAME_MAX`＝24（8 處 Beanfun nickname
建立/改名、register id、dup-check、auto-register 資格、DB fallback nickname）
＋`MAX_BROADCAST_TEXT_LEN`＝240（GM `/notice`、`broadcastNotice`）＋`MAX_PASSWORD_LEN`＝128（login.ts
function-local hoisting 共用＋2 register inline＋change-password 3＋adminCli 1）
＋`MAX_ROOM_TITLE_LEN`＝40（handler 2＋backstop 1）＋`MAX_ROOM_PASSWORD_LEN`＝16（handler 2＋backstop 1）——約 **36 處 inline 字面值歸名**
，tsc／e2e 全綠佐證等價；剩餘 `slice` 字面值（64/120/400/255/12/60…）皆為單一用途、有界、
隨呼叫點語境自明（email 64、gift/whisper/report-reason 消息 120、report 描述／guild BBS body 400、u8 件數
255、guild tag 12），文件化於本列，不歸名。**機械交叉驗證（本輪新角度，全綠）**：① **SQL↔schema 全量比對**——INSERT
（18 表、0 未知表/欄）、UPDATE…SET（0）、SELECT 一般識別子（4 處 alias 假陽性 `c.nickname AS reporter_nick`
／`a.username` 皆 JOIN 來源表欄位，經逐一人工核對 JOIN 子句確認非違例）；`runMigrations()` 之 `ALTER TABLE ADD COLUMN`
（9 欄）已納入驗證集。② **catalogs 完整性審計**（bun 直接 import 實跑）：重複鍵（questId/map id/map
code/itemId）**0**；`SHOP_ITEM_MAP` **19/19**；`DEFAULT_STARTER_ITEMS ⊆ catalog` **0 缺**；package 子項目 **0 缺／0 自參照**
（2 packages）；map `minPlayers ≤ maxPlayers`；distinct `modeFlags`＝{0}；quests 12／maps 12／items 19。③ **Admin CLI 三重閉合**
：HELP_TEXT **44 命令**＝`COMMAND_MAX_POSITIONAL` **43 條**（send-memo 刻意 variadic；逐條 arity↔文案 OK）
＋`COMMAND_FLAGS` per-command 白名單（export-map-catalog arity 1／render-font arity 3 等皆對齊）；`BOOLEAN_FLAGS`
／`VALUE_FLAGS` 全數有派發路徑。④ **其他**：`Math.random`／`eval`／`child_process`／硬編碼憑證＝**0**；`externalConfig` `ALLOWED_*`
keys↔`ServerRuntimeConfigOverrides` 型別欄位 1:1 複驗不變；`process.env` 直讀僅 `config.ts`(7)／`tools/`(3)；`handleRaceCheckpoint`
「checkpoint 驗證未實作」裁定為**設計性**（CA.exe 無伺服器端 lap 驗證；client counter 一律不採信，註解已載明）。
**驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **305 pass / 0 fail / 78,949 expects / 4 檔**（移除 1 個
syncObjects expect；兩次重跑一致）；coverage（lcov 重生）**92.91% line（23,323/25,102）／96.03% function（1,330/1,385）／files＝38**
（text.ts 100/100；func 96.10→96.03 為單一函式覆蓋差異，兩次重跑一致）；src LOC **36,874**／test LOC **49,167**；
markdown 表格（fence 排除法）**1,120 rows / 0 unclosed**；本地連結 **0 斷鏈**。**⑥ 實機冒煙 7/7 PASS**
（全新臨時實例 ports `18780-18790`／metrics `18811`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP
ver=34、anon `/metrics` **401**、Bearer `/metrics` **200**（body 1,335 B）、prom 恰 **43** `# TYPE`、anon `/health` **36 B**
、Bearer `/health` **91 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪、DB `0600`。（另記：未設 token 之
localhost anon `/metrics`＝**200**——設計性開放。）**⑦ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe
端對端、官方 SSO/金流、Docker daemon 實跑、官方營運資料／`filterstr.ssd` 簽章、GameGuard——與 §I 相同。**文件同步**：
FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 `#120` 戳、README／`server/README` 現行值覆核（305／78,
949／92.91 line／96.03 func／39 檔／36,874 行）、本文件 #120 row。**CI run `48908860966`（commit `cc1a580`，branch `arena/4d7fcb9c-bnb-tw-34`）
success**
。**結論：本輪發現之 4 項真缺失（死狀態／memo 靜默截斷／room 標題與密碼 backstop 不一致）已全部實作修復並重驗；其餘未知全數為環境性（Windows 實機／官方 SSO·金流／Docker daemon／官方營運資料）、設計性（race
 checkpoint 不採信／S→C 127／C→S 7/8/11 no-op／KR·CN-gated opcodes／GameGuard）或文件化有界常數，非缺失。**

### 變更 121 — 第四十三輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十三度指示同題盤點。**新角度＝FK-cascade 覆蓋面與 legacy reports 相容性**。**發現與處理**：
① **真缺失 2 項已修**：`guild_requests.char_id`／`coupon_redemptions.account_id` 皆為 PK
非左端（`PK(guild_id, char_id)`／`PK(code, account_id)`），且 `reports.reporter_id` 同類缺口——三者皆非
leftmost 受索引覆蓋；`foreign_keys=ON` 連線級強制下，`deleteAccount`（帳號刪除 → characters/quests/… 級聯）與
guild 刪除 → `guild_requests` 級聯，皆退化為全表掃描。**`schema.sql`
 新增 `idx_guild_requests_char_id`／`idx_coupon_redemptions_account_id`（file-level `CREATE INDEX` 17 → 19）**
；`reports.reporter_id` 因最舊支援之 legacy `reports`（Phase-0：`reporter_char_id`
／`target_name`／`reason`／`created_at`）無此欄、且 `schema.sql` 先於欄位 migration 執行，故 **`idx_reports_reporter_id` 建於 `runMigrations()`**
（`hasColumn("reports","reporter_id")` 防護；fresh/current DB 每次啟動皆建；legacy 舊表正確跳過——實測 20 個 `idx_*`、無錯誤、`schema_version=3`）。
② **新增 `tests/protocol_inventory.test.ts` Phase 195**：解析全部 `CREATE TABLE` body／`CREATE INDEX`／table-level `PRIMARY KEY`／`UNIQUE` 與
 inline 單欄 PK/UNIQUE shorthand（如 `qmark_daily.char_id`），斷言每個 `ON DELETE CASCADE` FK 欄皆為某 index/PK/UNIQUE 之左端；暫刪 3 索引之負向控制 →
 Phase 192＋195 如預期紅、還原 → 全綠（解析器初版漏 inline PK shorthand 致假紅，修正後全綠，佐證非 vacuous）。③ **連帶修正**：e2e 兩處 `idx_%` 計數斷言 18→21（Phase 142
 in-memory DB、Phase 71 fresh-migration DB；兩者 reports 皆為 fresh 形狀，21 正確）；protocol_inventory Phase 192 file-level
 計數 17→19＋註解改寫；`docs/packets/09` SQLite 索引口徑同步（17→19 檔案級／18→21 執行期）。④ **裁定（維持）**：`guilds.master_id` 無 `ON DELETE`
 action（`deleteAccount` 預檢保護），非 CASCADE，不適用本守衛。⑤ **驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **306 pass / 0 fail / 78,953 expects
 / 4 檔**（連續 3 次全綠；另一次全量重跑出現 1 flaky fail（重型 e2e 時序敏感，§H 已記錄同類現象）後重跑全綠）；coverage（lcov 重生）**92.91% line（23,325/25,104）／96.03%
 function（1,330/1,385）／files＝38**；src LOC **36,880**（39 檔）／test LOC **49,229**（e2e 46,613）；markdown 表格（fence 排除法）**1,121 rows / 0
 unclosed**；本地連結 **0 斷鏈**。⑥ **實機冒煙 7/7 PASS**（全新臨時實例 ports `18900-18905`／metrics `18911`，`BNB_METRICS_TOKEN` 配置下）：
UDP `030002b3`、4×TCP ver=34、anon `/metrics` **401**、Bearer **200**（prom 1336 B；`?format=prom` 恰 **43** `# TYPE`）、
anon `/health` **36 B**、Bearer `/health` **91 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪、DB `0600`；fresh DB `integrity_check=ok`、`fk_check`
 空、`schema_version=3`、19 表（含 sqlite_sequence）、**21** `idx_*`
；另實測最舊 `reports` 形狀 legacy DB → migrations 正常、`idx_reports_target_char_id` 建、`idx_reports_reporter_id`
正確跳過、20 `idx_*`、`schema_version=3`。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO
/金流、Docker daemon 實跑——與 §I 相同。**文件同步**：FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 `#121`
戳、README／`server/README` 現行值覆核（306／78,953／92.91／96.03／36,880 行）、本文件 #121 row／§H 現行值。**CI run `48914221799`（commit `3efb6ff`，
branch `arena/4d7fcb9c-bnb-tw-34`）success**
。**結論：本輪發現並修復 2 項真缺失（FK-cascade 支援索引 ×3，其中 reports 路徑受 legacy 相容約束改建於 migrations）＋永久守衛 Phase 195；其餘未知全數為環境性或設計性，非缺失。**

### 變更 122 — 第四十四輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十四度指示同題盤點。**新角度＝客戶端 CCtrlEdit/CCtrlMultiEdit 欄位寬度證據閉環＋入站封包有界性終局裁決＋SQL 全量重比對**
（同時補登 `7c19ee7`＝Phase 196 落地後遺留之文件數值同步）。**零 src／零 test 變更**。**發現與處理**：① **兩個控制項 vftable slot 全讀出（先前未解之謎已閉環）**
：`CCtrlEditORG` vftable VA `0x008296DC`（RVA `0x4296DC`）／`CCtrlMultiEditIME` VA `0x00829C58`（RVA `0x429C58`），
各 8 slot 全解，皆為 CObject/CNamedObject/CWnd/CCtrlWnd 基底虛擬＋IME `HIMC`
存取器（`CCtrlEditORG::sub_737C53`＝dtor／`CNamedObject::sub_7256D0`@007256D0／`CObject`
基底虛擬（`0x725670`，無 marker）
／`CWnd::nullsub_14`@00732EAA／`CWnd::sub_733738`@00733738／`CWnd::sub_7335E7`@007335E7／`CWnd::sub_73368C`@
0073368C／`CWnd::sub_7331BE`@007331BE／`CWnd::sub_7332B1`@007332B1／`CCtrlWnd::sub_72B378`@0072B378／`CCtrlWnd::sub_72B330`@
0072B330／`CCtrlEditORG::sub_737C75`@00737C75＝`HIMC` getter／`CCtrlEditORG::sub_737CC6`@00737CC6）——**無任何 maxLen 虛擬方法**
；
客戶端上限僅由**提交虛擬依 `sub_46E5DC`（內層物件 vftable offset `204`＝索引 51）長度比較**強制（對話框專屬、
無全域攔截）。② **表單守衛證據窮舉**：角色建立／改名系＋房間資訊修改系（`CCreateDlg::sub_48A5CB`@0048A5CB、`CCreateDlgRenew::sub_48AAA5`@
0048AAA5、`CCreateDlgNpc::sub_48E6E9`@0048E6E9、`CCreateLadderDlg::sub_4906AE`@004906AE、`CCreateMissionDialog::sub_49189B`@
0049189B、`CSimpleCreateDlg::sub_496C2F`@00496C2F；`CModifyRoomInfoDlg::sub_4A0656`@004A0656＝房間標題 edit `this+823`
＝byte 3292；`CSimpleModifyRoomInfoDlg::sub_4A1E4C`@004A1E4C）全 **≥1 且 ≤22**；副欄 **≥0 且 ≤8**；N
exonClub（`sub_477821`@00477821）／CShopNexonPassCheckDlg（`sub_4A825C`@004A825C）**≥4 且 ≤20**（密碼類）；
伺服器寬鬆超集（24／128／40）**維持**。③ **stack 描述子族再確認**：`CCoupleProposeDlg::sub_641358`
（`@00641358`）`v2[61]=40`（標題/暱稱 edit，this+184）／`v2[62]=120`（propose 訊息 edit）——**propose 訊息客戶端上限 ≈120，
與伺服器 `handleCouplePropose` `slice(0, 120)` 一致**
（對應關係為推論，與 `7c19ee7` 裁決法一致，非新增伺服器語義）；`CShopUserTitleDlg::possible_ctor_or_dtor_0`
（`@004A8B5A`）`v14[61]=[62]=14`（伺服器 `MAX_TARGET_NAME_LEN=32` 寬鬆超集）；`CMyInfoWnd` else
分支（`@0059C624` 區）`v14[61]=30`／`v14[62]=90`（原始值入冊，語義未解，**不得引用**）；`CRegisterItemDlg::sub_5E21C4`
（`@005E21C4`）緊湊 5 欄描述子（geometry 12..16、無 `[61]/[62]`）與 stack 描述子族並存——**兩個控制描述子家族待分類，非阻斷、無伺服器對齊需求**
；`[62]` 全域語義未解（`sub_46E556` 定義仍未讀），**不影響已裁決項**。④ **BBS／公告 client↔server 對等裁決（維持、文件化）**
：客戶端 `sub_5B62E8`@005B62E8（BBS 送出，body **≥4** 否則彈「GuildNoticeContentShort」）、`sub_5B8F9E`@
005B8F9E（公告送出，標題 **≥1**／內文 **≥1**，`this+672`／`this+680`），兩者皆須過 curse filter `sub_64F450`
（失敗→「CurseWarnMsg」阻擋）；伺服器 `handleGuildBoardAction`（C→S 338）action 0 body **≥1**、action
2/4「標題與內文至少其一非空」、curse 以 `world.filterChat()`（`enableChatFilter` 開啟時）**遮罩而非拒絕**——
刻意設計差異（伺服器不可輕信客戶端驗證；遮罩不破壞舊客戶端；拒絕式對等會誤傷合法輸入），真上限（72／40／200）
已於 `7c19ee7` 對齊；**最小長度不構成安全邊界**；**不實作拒絕式對等**。⑤ **入站字串有界性終局裁決**：**222 處 `r.str()` 呼叫點全數有界**
——`u16` 長度前綴 ≤65,535 B；socket RX 緩衝 `MAX_RX_BUFFER_BYTES=262,144`（`crypto/framing.ts:34`）；C→S 逐幀
payload `MAX_RX_PACKET_LEN=131,070`（`framing.ts:33`）超限 `FramingError` 斷線計 `framingErrors`；`PacketReader.str()`
逐段 `check()` 越界 `RangeError`→`malformedPackets`；`enqueueDispatch` 深度 256。同行無
slice／常數之上界者（lobby 155／219、common 241／286／606–607、login
478／505／512／676–681／748／788／807／856／858／1028／1048／1491、room 268／271 等）為**語意放行**（讀取後
trim／比對或刻意丟棄；title/password 隨後皆 `slice(0, MAX_ROOM_TITLE_LEN/MAX_ROOM_PASSWORD_LEN)`
＋`world.createRoom` backstop 再夾），**非缺失、無需變更**。⑥ **SQL 全量重比對**：全部 src 之 `INSERT INTO`
／`UPDATE` **70 條** vs `schema.sql`（已內建全部 migration 欄位含 reports.reporter_id）→ **0 違例**；`runMigrations()`
僅服務 legacy 且 `hasColumn` 防護；`idx_reports_reporter_id` runtime-only 維持（file-level 會令 legacy
建索引失敗）。⑦ **Phase 196（`7c19ee7`）補登**：megaphone 每行→**64**（CSpeakerDlg a2[62]=64）／Guild BBS
action 0 內文→**72**（CGuildBBSWnd a2[61]=72）／公告 action 2/4 標題→**40**／內文→**200**（CGuildNoticeDlg
a2[61]=40／a2[62]=200）；新增 e2e Phase 196 ×4 案例；`packets/03/04` 已補欄位寬度與截斷口徑；**`MAX_CHAT_TEXT_LEN=200` 裁決維持**
；`7c19ee7` commit message 內 `78,018` 為誤植（實測 **79,018**）。⑧ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**
；`bun test` **307 pass / 0 fail / 79,018 expects / 4 檔**（`7c19ee7` 後首次全新實跑再確認）；`--coverage`
lcov 重算 **92.91% line（23,325/25,104）／96.03% function（1,330/1,385）／files＝38**（與 #121 一致，src
未動）；src LOC **36,901**（39 檔；`+21`＝`util/text.ts` 裁決常數）／test LOC **49,303**（e2e **46,687**）。⑨ **實機冒煙 7/7 PASS**
（全新臨時實例 ports `19310-19315`／metrics `19321`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP
ver=34、anon `/metrics` **401**、Bearer **200**（1,335 B）、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**、
Bearer `/health`（uptimeSec/sessions/rooms/activeMatches）；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`
／`fk_check` 空／`schema_version=3`／**21** `idx_*`。⑩ **文件同步**：README／`server/README.md`（現行 307／79,
018／92.91／96.03／36,901 行／test 49,303）、FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 `#122` 戳、
本文件 `#122` row／§H 測試列→**79,018**／§H 外鍵列→**307／79,018**／§I-2 e2e→**46,687**。**CI `48922913741`（commit `b1245e9`，
branch `arena/4d7fcb9c-bnb-tw-34`）success**
。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實跑——與 §I
相同。**結論：剩餘未知全為環境性／設計性，非缺失；所有先前「未解」之二進位問題（vftable slot、`[61]/[62]` 描述子家族、入站字串有界性、SQL↔schema 全量、BBS/公告對等）皆已閉環或裁決為設計差異；本輪零 src／零 test
 變更。**

### 變更 123 — 第四十五輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十五度指示同題盤點。**新角度＝created_at 時間戳單位一致性（秒 vs 毫秒）＋伺服器關閉流程完整性＋「PacketWriter.str() >0x7fff 靜默空字串路徑」＋覆蓋率最低檔風險判讀＋CI/Docker
 最小權限複核**
。**真變更 2 檔（`server/src/codec/packet.ts` 說明註解＋`.github/workflows/ci.yml` `persist-credentials:false`）；零 src 邏輯／零 test／零協定變更**
。**發現與處理**：① **時間戳單位一致性（0 缺陷）**：schema.sql 全部 `created_at`／`expires_at`／`expire_at`
皆 `INTEGER NOT NULL`（`accounts` L12 起、`idx_reports_created_at` L219；`expires_at` L141/152；`expire_at` L
73）；無任何 SQLite 時間預設值（`strftime`／`unixepoch`／`CURRENT_TIMESTAMP` **0 命中**）；src 全部 INSERT
（accounts L567／gifts L1234／memos L1489／couples L1584／guilds L1690／guild_posts L1910／guild_requests L
1958／market_listings L2271／reports L2727／basket_items L2896）皆 `Date.now()` 毫秒；清理
cutoff（`pruneOldReports` L2809／`pruneOldReadMemos` L3041）與 `runMaintenanceWithAffected` 推導 `twDay`
同一毫秒基礎；`formatDateStr`／`formatDateTimeTw`（`ms + TW_TZ_OFFSET_MS`＋UTC getters → Taiwan 牆鐘）正確，
memos 列表 inline（`new Date(m.created_at + TW_TZ_OFFSET_MS)`）同式；`countUnclaimedGifts(Date.now())` 與 `expire_at`
同單位——**全庫無秒/毫秒混用**。② **伺服器關閉流程完整性（0 缺陷）**：`stopAll()`（clear `gracefulDrainTimer`、
orphanReap／idle／maintenance 3 interval、`metricsServer.stop(true)`、逐 session `close()`
＋`cleanupSession()`（逐 session try/catch 隔離，失敗計 `stop_cleanup_error` 不中斷其餘 teardown）、`world.clearAllTimers()`
（rooms／Square bomb timers）、TCP listeners `stop(true)`、`loginUdp`／`udpRelay` `close()`（各自清
sweeper/cleanup timer＋`ipPps.clear()`）、`db.close()`（PASSIVE WAL checkpoint））；`gracefulStop` 設 `draining=true`
（新 TCP accept 即拒並計 `tcpConnectionsRejected`）＋ `broadcastNotice` ＋ `drainMs` clamp 0–5,000
ms（unref'd）＋ 無 active session 立即 `stopAll()`；`index.ts` 註冊 `SIGINT`
／`SIGTERM`／`unhandledRejection`／`uncaughtException`；UDP probe sweeper（`sweepTimer?.unref()`＋close 清）
與 relay cleanup timer（close 清）皆有對應清除路徑——**全鏈無洩漏 timer**。③ **`PacketWriter.str()` >0x7fff 靜默空字串路徑（裁決＝刻意行為，補述文件）**
：CP950 編碼超過 0x7fff 位元組無法以此協定 bounded u16 長度表示 → 刻意寫 `u16(0)` 空字串使封包結構有效；**e2e Phase 163 已釘死此行為**
（`custom_title = "稱".repeat(16384)`＝32,768 B → Square snapshot title `""`）；本輪不改行為；新增說明註解於 `str()`
（連帶 `encStr()` 一行）——**零行為變更**。④ **覆蓋率最低檔風險判讀（lcov 實測）**：`src/tools/adminCli.ts` **69.73% line（1,182/1,695）**
（513 行未覆蓋，集中於 deep-audit 報告格式化 L528-558／APNG·PNG 匯出 L1037-1100／CLI `main()` 參數解析 L2067-
2277——需 authentic assets 與程序生成，屬開發工具非生產執行路徑）；`makeMultisvr.ts` **73.72%（101/137）**；`smokeProbe.ts` **84.47%（310/367）**
；`packArchive.ts` **84.80%（904/1,066）**；`server.ts` **85.66%（442/516）**（啟動失敗與 close-race catch
臂）；`framing.ts` **88.03%（206/234）**（kernel/OS 防禦分支）。生產邏輯無未測缺口；CI 無覆蓋率門檻；**不為數字增寫 vacuous 測試**
。⑤ **CI/Docker 最小權限複核**：CI 已 `permissions: contents: read`、action 全數 SHA
釘選（`actions/checkout@11d5960a`／`oven-sh/setup-bun@0c5077e5`）、`--frozen-lockfile`、concurrency cancel、
timeout 20 分；本輪新增 **`actions/checkout` `persist-credentials: false`**（本 job 不 push）。Docker：non-
root `bun`／`read_only`／`cap_drop: ALL`／`no-new-privileges`／`pids_limit=256`／`mem_limit=512m`／tmpfs `noexec,nosuid,size=16m`
；`.dockerignore` 已存在（node_modules／dist／tests／coverage／data/*.db*／.env）；compose 對齊（Argon2 **19456/2**
生產基線，`collectInsecureConfigWarnings` 非 loopback 時警告；`.env.example` 的 4096/1 屬開發預設，非缺失）；
env parity 實測 **52=52**（0 缺 0 多；`BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS`
為模組常數非 env）；`config.example.json` 以 loader 實測 `check-config` **Config OK**
（economy/settlement/rateLimits/guild/prizePools 全綠、fxAssets **12/12**）；`git ls-files` 無 .
env／*.db／憑證（107 追蹤檔）。⑥ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **307 pass / 0 fail / 79,018 expects / 4
 檔**；`--coverage` lcov 重算 **92.91% line（23,325/25,104）／96.03% function（1,330/1,385）／files＝38**（與 #122 完全一致；註解無 DA 記錄）；src
 LOC **36,901→36,908**（+7＝`packet.ts` 說明註解）／test LOC **49,303**（e2e **46,687**）不變。⑦ **實機冒煙 7/7 PASS**（兩個全新臨時實例：A
 ports `19410-19415`／metrics `19421`，`BNB_METRICS_TOKEN` 配置；B metrics `-1`）：UDP `030002b3`、4×TCP ver=34、`ssdSync=[192,2,1,51]`、
anon `/metrics` **401**、Bearer **200**（1,335 B）、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer `/health` **91 B**；
SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／`schema_meta schema_version=3`（含 `equip_slot_v2=1`）
／**21** `idx_*`
／19 表。⑧ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO/金流、Docker daemon 實建——
與 §I 相同。⑨ **結論：剩餘未知全為環境性／設計性，非缺失；本輪 0 缺陷、2 檔衛生改進**。**CI run `48926526179`（commit `4444301`，branch `arena/4d7fcb9c-bnb-tw-34`）
success**
（push 後回填）。**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09`
新增 #123 戳、本文件 #123 row／line 5。**結論（續）**：∥ 本輪 scratchpad `/tmp/bnb45` 已刪。**

### 變更 124 — 第四十六輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十六度指示同題盤點。**新角度＝全庫時間戳/算術 `u8/u16/u32` 具位稽核＋`buildMapDestructibleGrid` 像素分配界核查＋死狀態 `squareGlobalState` 消除＋C→S 文件↔router
 機械對帳＋env 鍵消費點全量反查＋敏感日誌／解析器面掃描**
。**真變更 2 檔 2 處（`server/src/state/world.ts` 刪除死欄位＋`server/src/handlers/square.ts` S→C 327 構造行）；零 test／零協定／零行為變更**
。**發現與處理**：① **1 項真缺失已修**：`WorldState.squareGlobalState` — 公開欄位初始 `0`、全庫零
writer（`git log -S` → 僅 `ca2ce29` 初始重寫引入；零 test／零文件引用），使 `(world.squareGlobalState || Date.now()) >>> 0`
實際恆為 `Date.now() >>> 0`，屬初始重寫殘留之**死狀態**（與 `#120` 移除之 `syncObjects` 同類）；
已刪除欄位並改為 `p327.u32(Date.now() >>> 0)`（u32 於 2106 包裝備註）；**行為不變**（原式 `squareGlobalState`
恆 0 → falsy → 本就取 `Date.now()`）。② **時間戳型 u-call 具位稽核（0 缺陷）**：全庫約 **1,658** 個 `.u8(/.u16(/.u32(`
呼叫（grep 行數 1,640；非字面量具位 **1,280** 處／14 檔）；時間戳相關僅 2 站（`common.ts:596` S→C 18 `serverTimeMs`、
`square.ts:204` S→C 327 `serverTickMs`，皆 `Date.now() >>> 0`；`.u64(` **0** 命中）；u32 至 2106 且 `>>> 0`
截斷——**安全**。日期算式 u16 3 站（`packet.ts:255`／`login.ts:297`／`social.ts:249` `getUTCMonth() + 1`）
安全；`market.ts:196`／`248`（`-21 & 0xffff`／`-32 & 0xffff`）刻意無號包裝，非缺陷。③ **`buildMapDestructibleGrid` 像素分配界（疑慮解消）**
：`parseMapHeader`（`packArchive.ts:610`）`width===0 || width>256 || height===0 || height>256` → **throw**；
`parseMapBinary` 另有 `pos + cellCount * 8 > plain.length` 截斷預檢——grid 三個 `Uint8Array(width*height)` 分配 ≤ 65,536 B；**疑慮排除，非缺失**；
render 路徑 `MAX_MAP_RENDER_PIXELS`（L955-968）／`MAX_SCALED_PIXELS`（L3896）預算維持不變。④ **`game.ts:101`**（S→C 137 sudden-death
 閾值 `Math.max(30, room.timeLimitSec - 60)`→`.u32`）：`matchTimeLimitSec` 經 `parseIntEnv(…, 30, 3600)` clamp（`config.ts:824-831`）
，30..3600 非負且 ≪ 2^32 — **安全**；連帶 `w.u32(room.timeLimitSec)`（L100）同理。⑤ **`structs.ts:423/429` rank u8**：
呼叫點僅傳 `1|2`（`game.ts:2419`／`2473`）；`s.rank ?? i + 1` 退化 ≤ 8；`PacketWriter.u8` 以 `& 0xff` 截斷 — **安全**。
⑥ **`shop.ts:1588` `w.u32(it.param_a)`**：basket INSERT 硬編 `param_a=1, param_b=0`（`database.ts:2896`）、無 UPDATE 路徑、`listBasket`
 LIMIT 128、`basket_items` schema 無 CHECK 但無其他寫入者；`PacketWriter.u32` `>>> 0` 截斷 — **安全（非缺陷）**。⑦ **C→S 文件↔router 機械對帳（新機器驗證）**：
router `case \d+:` 抽取＝**235 唯一**（單一 switch、`default` 僅 `logger.debug`）；`packets/03` `### ` 標題 **121**（含 `CS 119` 未使用說明）
＋`packets/04` `|` 表格列 **114**＝**235 筆全覆蓋**；`routed − doc = ∅`、`doc − routed = ∅`；`CS 119`＝文件「未使用」／router `case 119:` 明文 return、
零副作用 — **一致**。⑧ **env 鍵消費點全量反查（0 死鍵）**：`config.ts` 50 個 `BNB_*`
token 中 14 個僅見於 config.ts 屬預期（economy/externalConfig 欄位流通）；逐一反查消費點：`chargeUrl` 13
用／`expPerLevel` 10 用／`expRate` 5 用／`gachaCashPrice` 5 用／`giftExpireDays` 6 用／`lucciBrickReward` 5
用／`lucciRate` 6 用／`marketListingDays` 5 用／`marketTaxBps` 5 用／`matchTimeLimitSec` 6
用／`qmarkLucciReward` 5 用／`uncatalogedExtendDays` 5 用／`uncatalogedExtendPrice` 6
用／`uncatalogedSellLucci` 6 用 — **0 未接線**；`squareNextDominoId`／`squareNextItemSeq`／`squareNextBombId`
三欄位皆 live（`square.ts:761`／`604`／`446` 自增）。⑨ **解析器／敏感面掃描（0 命中）**：
password|token|secret|coupon|hash|salt|credential|ssn 之 logger 0；無 radix `parseInt` 0（含多行）；裸 `isFinite(`
／裸 `isNaN(` 0；`if (false)`／死分支 0；鬆散 `==/!=` 0（排除 SQL 字串）；console.* 僅 config/udp 刻意
stderr；`.only/.skip/xtest/xit` 0；`bun audit` **28 packages 0 漏洞**；可疑追蹤檔（coverage/.db/.log/.orig/.
rej/.bak）0；`git fsck --full` exit **0**（10 個 benign dangling blobs，逐一 cat-file 檢視過往輪次已裁定）。⑩ **DB 飽和加法（再確認正確）**
：`adjustCash` L678／`adjustLucci` L790（`clampInt` ±MAX_U32 ＋ SQL `MIN(?, MAX(0, x + ?))` 飽和）；`characters.points` L
843-858／`couples.points` L1650-1665 同式飽和。⑪ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **307 pass / 0 fail / 79,018
 expects / 4 檔**
；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**
（adminCli 69.73%／makeMultisvr 73.72%／smokeProbe 84.47% 最低檔，維持裁決）；src LOC **36,908→36,907**
（−1＝刪除死欄位）／test LOC **49,303**（e2e **46,687**）不變。⑫ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19500`-
`19504`／metrics `19511`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP ver=34、`ssdSync=[192,2,1,51]`、
anon `/metrics` **401**、Bearer `?format=prom` 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer `/health`
（uptimeSec/sessions/rooms/activeMatches）；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`
／`fk_check` 空／`schema_meta schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑬ **未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建 — 與 §I 相同。⑭ **結論：本輪 1 項真缺失（死狀態）已修；其餘疑慮全數解消（0 缺陷）；剩餘未知全為環境性／設計性**
。**CI run `48930868718`（commit `1bde4ce`，branch `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。**文件同步**
：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #124 戳、本文件 #124
row／line 5／§H 測試列。**結論（續）**：∥ 本輪 scratchpad `/tmp/bnb46` 已刪。**

### 變更 125 — 第四十七輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十六輪後「繼續」。**新角度＝SQL 模板插值／`PRAGMA` 界／bun:sqlite `.get()` null 語義實測／timers／EventEmitter／`JSON.parse`／CSPRNG
 authKey／inventory・coupon 交易飽和／payload MAX_RX 預夾＋非字面量 S→C opcode 機器守衛（Phase 197）**
。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +59 行）；零協定／零行為變更**。**發現與處理**
：① **0 缺陷確認（全新角度，全綠）**：全庫 SQL 模板插值僅 3 站且全受控——`database.ts:332` `PRAGMA table_info(${table})`
（`hasColumn()` 內建 `^[A-Za-z_][A-Za-z0-9_]*$` 白名單，全呼叫點皆硬編碼字面量）、`adminCli.ts:1470` `SELECT COUNT(*) AS c FROM ${table}`
（同式 identifier 白名單＋硬編碼字面量）、`database.ts:293` `PRAGMA busy_timeout = ${busyTimeoutMs}`
（`clampInt` 夾取）——**0 注入面**。② **bun:sqlite `.get()` 語義實測**（2026-12-12 現場驗證）：零列回傳 `null`
（非 `undefined`）；`MAX(col)` 空集回傳 `{"m":null}`；全庫 27 處 `=== null` 嚴格比較皆為自家 `| null` 型或 SQL NULL
目標——**0 null/undefined 錯配**（login.ts:263 `findAccountByUsername(...) === null`／`database.ts:2559` `chunk.max_id === null`
／`448/298/556/12` 為 session/界面設計值，皆正確）。③ **timers 全有界**：`server.ts` 3 個
interval（orphanReap／idle／maintenance）＋`gracefulDrainTimer` 皆 `.unref()` 並於 `stopAll()`（L328-330）
清理；`udp.ts` probe sweeper／relay cleanup timer 皆 `.unref()` 且 `unref`+`close()` 清除；`square.ts:481`
fuseTimer 於爆炸 callback 先行 `delete`＋於 `clearAllTimers`（world.ts:760-761）統一清掉；`squareBombTimers`
有 `MAX_SQUARE_BOMBS` 上限——**無洩漏 timer**。④ **EventEmitter**：`packArchive.ts` 一次性 inflater/src
stream（data/end/error 各一次註冊即釋放）；`index.ts` 4 個 process handler 啟動時一次性註冊；`smokeProbe.ts`
一次性 socket——**0 監聽器累積**。⑤ **`JSON.parse` 2 站全 try/catch**：`externalConfig.ts:731`（轉 `Error: Invalid JSON in external config file…`
，root 白名單 `assertAllowedKeys` 隨後強制）、`smokeProbe.ts:299`（失敗 → `/health` 檢查回 `ok:false`
而非崩潰）。⑥ **authKey CSPRNG**：`allocateAuthKey()`（world.ts:688）`crypto.getRandomValues`、排除 0、跨 `authTokens`
／active sessions 唯一性檢查（64 次重試上限＋拋錯）——**無預測性 authKey**；Map lookup 比對無 timing side
channel。⑦ **inventory／coupon 交易飽和**：`consumeInventoryQuantity`（`database.ts:1130`）transaction
 內 `row.quantity <= 0 → 0`、`Math.min(row.quantity, count)`、扣到 0 即 DELETE——**不會出現負數庫存**；coupon `redeemCoupon`（L1421-1474）transaction 內先查 `used_count >= max_uses`
／`expires_at`／`coupon_redemptions` 去重 → INSERT 後 `UPDATE … used_count = MIN(?, used_count + 1)` 飽和——**不會超用**
；market buy 條件式 UPDATE 原子 closure（#116 裁決維持）。⑧ **payload MAX_RX 預夾**：memo
list（`social.ts:234`）、guild requests（`social.ts:1360`）、inventory sync（`login.ts:1343` `perPlayerBudget`）、
Square snapshot（`square.ts:250/258/268/310`）皆先估位元組、超標即停；`session.send()`（`session.ts:169`）`encodeServerPacket` `catch`
→靜默 drop 為最終 backstop（所有真實路徑已預夾，backstop 實際上不可及，net 層無 logger 依賴屬刻意解耦）。⑨ **新增 Phase 197 守衛**
（`tests/protocol_inventory.test.ts`，+59 行）：非字面量 S→C opcode 發射面 4 類——login `syncTable` union `op: 192|2|1|51`
、social `handleGuildMembers` union `replyOpcode: 301|302`、square `sendDominoError` union `opcode: 344|345`、
square `buildSquarePlayerPacket` 單點字面量 330——皆 ⊆ packets/05..07 已文件 opcode（backtick 存在性＋1..381）；
**負向控制**：`login.ts` union 注入未文件 opcode `77` → Phase 197 **FAIL**（line 527 斷言）→ `git checkout -- login.ts`
還原 → **PASS**——非 vacuous。⑩ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **308 pass / 0 fail / 79,054 expects / 4 檔**
（+1 test／+36 expects）；`--coverage --coverage-reporter=lcov` **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**
（與 #124 完全一致；純測試變更無 DA 影響）；src LOC **36,907**（39 檔）／test LOC **49,303→49,362**（+59）
／e2e **46,687** 不變。⑪ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19600`-`19604`／metrics `19611`，`BNB_METRICS_TOKEN`
配置下）：UDP `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`
、anon `/health` **36 B**、Bearer `/health`（uptimeSec/sessions/rooms/activeMatches）；SIGTERM 乾淨停機、
埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／`schema_meta schema_version=3`（含 `equip_slot_v2=1`
）／**21** `idx_*`／19 表。⑫ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、D
ocker daemon 實建 — 與 §I 相同。⑬ **結論：本輪 0 真缺失（全新角度全綠）；唯一交付為 Phase 197 守衛，已以負向控制證非 vacuous；剩餘未知全為環境性／設計性**
。**CI run `48933166512`（commit `f384c1e`，branch `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。**文件同步**
：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #125 戳、本文件 #125
row／line 5／§H 測試列。**結論（續）**：∥ 本輪 scratchpad `/tmp/bnb47` 已刪。**

### 變更 126 — 第四十八輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十七輪後「繼續」。**新角度＝CP950 byte-length／iconv decode 安全／metrics timing-safe 比較／`Math.random` 0 命中／45 處 `.all()` 全有界／prune*
 全接線／聊天過濾逸脫／GM fresh `is_gm` 重查／ban 服務入口重查／ZIP・pack 解壓界／session dispatch FIFO／normIp IPv4-mapped／`as any`＝0／handler 接線 184/184
 機械閉環**
。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +28 行）；零協定／零行為變更**。**發現與處理**
：① **0 缺陷確認（全新角度，全綠）**：② **CP950**：`str()` u16
前綴用**編碼位元組長度**（`encodeCp950(text).length`），非 UTF-16 code units——CJK 名稱封包結構正確；`decodeCp950`
為 iconv-lite 不拋擲（畸形位元組→U+FFFD）；`truncateCp950` 以 code point 迭代不切 surrogate。③ **metrics token**：
SHA-256 digest＋`timingSafeEqual`（server.ts:402-416）——無時間側通道（匿名 `/metrics` 401 實機重驗）。④ **`Math.random` 0 命中**
；`as any`／`: any`／`as unknown as` 全庫 **0**。⑤ **45 處 `.all()` 全有界**（LIMIT 常數／安全夾取／固定筆數；`pruneExpiredInventoryDetailed`
無界掃描為刪除前判讀、本就隨前次 DELETE 縮減，by design）。⑥ **prune* 全接線**：`pruneExpiredInventoryDetailed`
／`pruneExpiredGifts`／`pruneStaleQmarkDaily` 經 maintenance timer（`runMaintenanceWithAffected`）；`pruneOldReports`
／`pruneOldReadMemos` 為 adminCli operator 工具（刻意，adminCli `prune-*` 指令）。⑦ **聊天過濾**：`compileChatFilter`
 全逸脫＋`MAX_CHAT_FILTER_TERMS`／`MAX_CHAT_FILTER_TOTAL_CHARS=32 KiB` 上限——無 ReDoS；`[\x00-\x1f\x7f]` 剝離 72 站；暱稱/guild/房間/公告/memo
 入庫前皆同式剝離。⑧ **GM 指令**（`/lucci` `/cash` `/notice` `/kick` `/ban` `/unban` `/give` `/who` `/help`）：先查 `freshAcc` 並要求 `is_gm===1`
 否則拒絕（`enableOpenGmCommands` 預設 false）；記錄 denial log。⑨ **ban 重查**：login auth（`database.ts:630`）／secondary（`login.ts:771`）
／channel/shop 服務入口（`login.ts:1098`／`1527`）皆以 `ban_until > Date.now()` 拒絕並撤銷 token。⑩ **ZIP/pack 解壓界**：中央目錄 ≤ 16 MiB、member 解壓
 ≤ `MAX_ASSET_FILE_BYTES`、切片/總入口 ≤ 上限——先界後配。⑪ **session dispatch**：`enqueueDispatch` `MAX_DISPATCH_QUEUE_DEPTH=256`
 超限 `close()`＋`.then(run,run)`＋`.catch(()=>undefined)`——鏈永不 reject；interval callback 全同步＋外層 try/catch（maintenance／orphanReap／idle）
；`syncOnlineCharacterInventory`／`syncCharacterCustomTitle` 同步無浮動 promise。⑫ **normIp**：`::ffff:a.b.c.d`（dotted／hex 對形式）
統一展開＋小寫＋括號剝除——rate-limit key 一致。⑬ **handler 接線機械閉環**：184 個 `export (async )?function handle*`
（src/handlers 除 router.ts）**全部**於 router.ts 被呼叫（正則 `\bNAME\s*\(`）；新增 **Phase 198 守衛**（anti-
vacuous >150＋名稱唯一性斷言＋負向控制：router 呼叫改寫 → Phase 198 **FAIL** → `git checkout -- router.ts`
還原 → **PASS**）。⑭ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **309 pass / 0 fail / 79,058 expects / 4 檔**
（+1 test／+4 expects）；`--coverage --coverage-reporter=lcov` **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**
（純測試變更，DA 不變）；src LOC **36,907**（39 檔）／test LOC **49,362→49,390**（+28）／e2e **46,687** 不變。
⑮ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19700`-`19704`／metrics `19711`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`
、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**
、Bearer `/health`（uptimeSec/sessions/rooms/activeMatches）；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`
／`fk_check` 空／`schema_meta schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑯ **未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建 — 與 §I 相同。⑰ **結論：本輪 0 真缺失（全新角度全綠）；唯一交付為 Phase 198 守衛，已以負向控制證非 vacuous；
剩餘未知全為環境性／設計性**
。**CI run `48934818305`（commit `513f966`，branch `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。**文件同步**
：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #126 戳、本文件 #126
row／line 5／§H 測試列。**結論（續）**：∥ 本輪 scratchpad `/tmp/bnb48` 已刪。**

### 變更 127 — 第四十九輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十八輪後「繼續」。**新角度＝金流/道具原子性（gacha／market list/buy／gift send+claim／coupon redeem／trade settle 全 transaction）／gacha・CSPRNG
 驗證／`ORDER BY ${orderBy}` 來源閉環／`LIKE ?` wildcard 逸脫／logger 掃描／channel config 交叉驗證**
。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +47 行）；零協定／零行為變更**。**發現與處理**
：① **0 缺陷確認（全新角度，全綠）**。② **gacha RNG**：`pickWeightedShopItem` 預設 `randomInt`（`node:crypto` CSPRNG）
、權重 1..1,000,000／總量 ≤ 2^48−1／項目 ≤ 256／duplicate itemId 拒絕／package wrapper 拒絕；機率表即時 `totalWeight`
歸一——**可預測性 0**。③ **`createMarketListing`**（`database.ts:2237`）transaction 內
capacity（`maxActiveMarketListings` clamp）→ equipped/expired 拒絕 → `deleteInventoryItem` → INSERT listing
原子提交；**`buyMarketListing`**（L2484）transaction 內 CAS 更新（`WHERE status = 0 AND expires_at > ?`）
＋自購拒絕＋容量預檢＋`Math.floor(price * bps / 10000)` tax（bps clamp 0..5000）＋ `adjustLucci` 飽和——**雙花/重複售出 0**
。④ **gift**：`addGift` 前 capacity（`maxUnclaimedGiftsPerChar`）→ debit → insert 同 transaction；`claimGift` CAS
（`UPDATE ... WHERE claimed = 0`，changes==0→fail）——**重複領取 0**。⑤ **trade settle**（`room.ts` ~2075）
transaction 內 re-verify 擁有/item_id/數量/未裝備/未過期 → 先刪雙方 → 再堆疊 → 容量上限 throw 回滾；**shop↔inventory merge 詐騙前車之鑑之註解在位**
。⑥ **`handleGachaponSpin`**（shop.ts:1486）ticket role 驗證（`gacha_ticket`）→ 容量預檢（含 ticket 釋放槽
netDelta）→ 同 transaction 內 consume/cash debit/grant——**ticket 虛擬商品逃稅 0**。⑦ **`marketOrderClause`**
為 switch 純字面量（default `m.id DESC`），6 個動態 `ORDER BY ${orderBy}` 全部來自此函數——**SQL 注入 0**。⑧ **`LIKE ?` 2 站皆 `ESCAPE '\'`＋`escapeLike`**
（`%`／`_`／`\` 逸脫）——wildcard 注入 0。⑨ **logger 掃描**：無任何 packet payload／password／hash／token
內容入日誌；`packet.unhandled` 僅 opcode＋bytes；GM denial log 含 username/nickname（稽核所需，非機密）。⑩ **channel config**
：`maxLevel ≥ minLevel`（`readInt(raw,"maxLevel", minLevel, 999, p)`）、channel id 唯一性強制（duplicate→
throw）、`maxUsers` ≤ Square 槽位界、economy `guildMaxMemberLimit ≥ guildInitialMemberLimit` 交叉驗證。⑪ **新增 Phase 199 守衛**
（`tests/protocol_inventory.test.ts`，+47 行）：三不變量——(a) `Math.random(` 禁入 src（CSPRNG-only）；(b) `LIKE ?`
必有 `ESCAPE`；(c) `ORDER BY ${…}` 僅可插值 `orderBy` 且 `marketOrderClause` 每個 return
行必須是純字面量（單引號包圍＋`^[a-zA-Z0-9_.,\s]+$`）——**負向控制 ×3**：① `Math.random()` 注入 `util/net.ts` → FAIL →
還原 → PASS；② `g.name LIKE ?` 去 `ESCAPE` → FAIL → 還原 → PASS；③ `return "m.id DESC, " + Date.now()` → FAIL →
還原 → PASS（初版單引號字串擷取會被串接字面量誤導，已改為逐行 `^return "[a-zA-Z0-9_.,\s]+"\s*;?$`
並再次以（c）紅→綠驗證）。⑫ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **310 pass / 0 fail / 79,071 expects / 4 檔**
（+1 test／+13 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
／files＝38**
（連續兩次實跑一致；一次 transient 23,329/1,331 為 coverage 排程噪音，不採計）；src LOC **36,907**（39 檔）
／test LOC **49,390→49,437**（+47）／e2e **46,687** 不變。⑬ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19800`-`19804`
／metrics `19811`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**
、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`
／`fk_check` 空／`schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑭ **未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建 — 與 §I 相同。⑮ **結論：本輪 0 真缺失；唯一交付為 Phase 199 守衛，已以負向控制 ×3 證非 vacuous；
剩餘未知全為環境性／設計性**
。**CI run `48936990601`（commit `1a0d264`，branch `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。**文件同步**
：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #127 戳、本文件 #127
row／line 5／§H 測試列。**結論（續）**：∥ **收尾復查（本輪續）**：#127 候選三項（`handleMarketClaim` BigInt
精確總額＋wallet headroom clamp＋1,000 列有界游標無增發／`rollFn` production 皆 CSPRNG、raw 全幅夾取、pool
null uniform fallback／SmartStream 16 MiB 預檢＋`maxOutputLength` 綁定）與 #126
未決三項（`placeSessionIntoRoom` 所有呼叫點同步 open-slots 預檢、放置前無 await／`handleRegister` TW `dup1`
・`dup2` 皆含 `containsFilteredWord`／`pruneOldReports`・`pruneOldReadMemos` 僅 adminCli `prune-old-reports`
・`prune-old-memos` 手動指令、`maintenanceIntervalMs` 預設 0 附啟用告警）——**全數現場實查確認，0 缺失**（詳見 SERVER_AUDIT
「第四十九輪收尾復查」節）。**CI run `48937458516`（commit `63dfccd`，branch `arena/4d7fcb9c-bnb-tw-34`）success**
（push 後回填）。本輪 scratchpad `/tmp/bnb49` 已刪。**

### 變更 128 — 第五十輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十九輪收尾後再次指示同題盤點。**新角度＝解壓輸出上限（zip-bomb 面）機械閉環／argon2id 密碼雜湊全鏈／metrics HTTP 安全面／`/ban`・`/kick` 線上 session 驅逐／framing
 界／`cleanupSession` 全路徑完整性／全新面機械掃描**
。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +42 行）；零協定／零行為變更**。**發現與處理**
：① **0 缺陷確認（全新角度，全綠）**。② **解壓界（本輪主面，全綠）**：4 個 `inflateSync`
呼叫點（`smartStream.ts:104`／`packSubformats.ts:2100/2115`／`spritePng.ts:151`）**全部**帶 `maxOutputLength`
（16 MiB 或 declared `uncompressedSize`／`maxUncompBytes`）；`createInflateRaw` streaming 解壓僅 2 站且皆在 `packArchive.ts`
——central directory 預檢 `uncompressedSize > MAX_ASSET_FILE_BYTES` → throw（L780）、slice 預檢（L830/947/962）、
streaming `data` handler `chunkEnd > meta.uncompressedSize` → `finishErr` 中Abort（L894/1030）——**解壓炸彈／膨脹輸出放大面 0**
。③ **密碼雜湊**：`Bun.password.hash` argon2id；`createAccount` 先雜湊後 transaction（不佔用長事務）；`verifyLogin`
對不存在帳號以 `getDummyPasswordHash()` 等量時序比對——**帳號列舉時序通道 0**；登入失敗路徑皆經同 argon2id
verify。④ **metrics HTTP 安全標頭**：`cache-control: no-store`＋`x-content-type-options: nosniff` 全回應攜帶；
method 白名單 GET/HEAD（其餘 405＋`allow: GET, HEAD`）；`/metrics` 401 帶 `www-authenticate: Bearer realm="bnb-metrics"`
；未認證 `/health` 僅 `{status, protocolVersion}`（draining→503）。⑤ **`/ban`・`/kick` 線上 session 驅逐**：`disconnectAccountSessions`
（common.ts:943）刪除該帳號全數 `authTokens`＋`close()` 所有 players 含該帳號的線上 session（踢出前廣播 kick
訊息）——**線上封鎖即時生效，非僅入口重查**。⑥ **framing 界**：`MAX_RX_PACKET_LEN=0x1fffe`（131,070 B，17-bit）
／`MAX_RX_BUFFER_BYTES=262,144`（per-socket RX，超限即清空 buffer＋`FramingError` 斷線）。⑦ **`cleanupSession`（server.ts:641）全路徑完整性**
：`world.removeSession` 短路防重複清理 → `pendingProposals`
/`pendingGuildInvite`/`pendingPkChallenges`/`invitedRooms` 清理 → `prevRoomId/Key` 歸零 → `roomId` 非空 `leaveCurrentRoom`
、square service `leaveSquare` → debug 日誌。⑧ **全新面機械掃描 0 命中**：`allocUnsafe`
＝0／`eval(`・`new Function(`＝0／`process.env` 直讀僅 `config.ts`(7)／`tools/`(3)／`Math.random`＝0（Phase
199 重驗）／`Promise.all` 有界（僅 2 元）。⑨ **`git fsck --full`** 僅既往已裁定的 benign dangling blobs；**`bun audit`**
28 packages **0 漏洞**；tracked 檔無機密／無 `.db`／無非白名單產物；`.gitignore` 含 `coverage/`。⑩ **docs 現行值對帳**
：`bun test`／coverage／LOC 於 README/server README/本文件/SERVER_AUDIT 一致（#128 現行 311／79,079）。⑪ **新增 Phase 200 守衛**
（`tests/protocol_inventory.test.ts`，+42 行）：(d) 全 src 每個 `inflateSync(` 所在語句必含 `maxOutputLength`；
(e) `createInflateRaw(`/`createUnzip(`/`createGunzip(` 僅准出現於 `crypto/packArchive.ts`，且該檔必保留 `chunkEnd > meta.uncompressedSize`
中Abort＋`MAX_ASSET_FILE_BYTES`——**負向控制 ×2**：① `smartStream.ts` 移除 `maxOutputLength` → FAIL → 還原 → PASS；
② `util/text.ts` 注入真實 `createInflateRaw()` 呼叫 → FAIL → 還原 → PASS（初版負向控制 payload
未帶括號＝vacuous，已改真實呼叫並再次紅→綠確認）。⑫ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **311 pass / 0 fail / 79,079 expects / 4 檔**
（+1 test／+8 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**
（純測試變更，DA 不變）；src LOC **36,907**／test LOC **49,437→49,479**（+42）／e2e **46,687** 不變。⑬ **實機冒煙 7/7 PASS**
（全新臨時實例 ports `19900`-`19904`／metrics `19911`）：UDP `030002b3`、4×TCP
ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**；
SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check`
空／`schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑭ **未完成（環境限制，無法宣稱）**：W
indows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建 — 與 §I 相同。⑮ **結論：本輪 0 真缺失；唯一交付為 Phase 200 守衛，已以負向控制 ×2 證非 vacuous；剩餘未知全為環境性／設計性，
非缺失**
。**CI run `48938634399`（commit `1af27da`，branch `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。**文件同步**
：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #128 戳、本文件 #128
row／line 5／§H 測試列。**結論（續）**：∥ 本輪 scratchpad `/tmp/bnb50` 已刪。**

### 變更 129 — 第五十一輪全庫複核（2026-12-12 本輪）

**背景**：使用者第五十輪收尾後再次指示同題盤點。**新角度＝exp→S→C 結算鏈／settlement 全鏈／道具與過期鏈＋死碼衛士機械閉環**
。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +48 行）；零協定／零行為變更**。**發現與處理**
：① **0 缺陷確認（全新角度，全綠）**。② **exp→S→C 結算鏈（全有界）**：`applyMatchReward`（`database.ts:821`）
exp/lucci/points/kills/wins/losses/draws 皆 `MIN(MAX_U32, …)` 飽和、level
不降級（`Math.max(cur.level, computedLevel)`）、`leveledUp` 旗標——非未實作；`addCharacterExp`（:807）同基礎；`settleMatch`
（`game.ts:2400+`）整 session 於單一 `db.transaction` 內結算——`isSoloSuicide`
 全額歸零、`gainedExp/gainedLucci` `Math.min(0xffffffff, Math.max(0, Math.round(base*expRate/lucciRate)))`、couple
 ring（`coupleRingThresholds`）單調 ring_level 1..6 自動升級、`settledLucciByChar`→`pushShopLucci` 同步；`leveledUp`
 隨 **S→C 151**（`writeGameResultForMode`／`structs.ts:432` `w.bool(s.leveledUp)`）攜帶至 client、`exp/lucci` u32、`gainedLucci`
 u16、`guildBonus` u8 saturate。③ **quest reward**（`common.ts:523`）：`addCharacterExp` 於同 transaction、
前置條件檢查在位（minLevel/minWins/minMatches/prereq）、未滿足不建立紀錄——**無 partial ladder**。
④ **道具/過期鏈（全有界）**：`writeSlotAccessory`／`writeSlotAppearanceCompact`
 shorts/equips/accessories/itemIds `slice(0,255)`／`slice(0,0xffff)`＋u8/u16 長度前綴；`handleExtendItem`
 transaction（`maxExpireMs = now + 36_500 * 86_400_000` oleDate cap、cash/lucci 雙幣別 CAS＋扣款、uncataloged price 閘）
；`pruneExpiredInventoryDetailed`／`pruneExpiredGifts`／`pruneStaleQmarkDaily` 經 server.ts maintenance timer 與 adminCli `prune-old-*`
接線、square `pruneExpiredDominoes` 建立/驗證/離開多點回收——**無無上限過期殘留**。⑤ **config 全 throw・clamp 有界**：
`gachaCashPrice`(50)、`expPerLevel`(100..1e6)、`matchTimeLimitSec`(30..3600)、`marketListingDays`(1..365)、`maxInventoryItems`
(2000，夾 1..5000)、`maxUnclaimedGiftsPerChar`(255)、`maxActiveMarketListings`(50，1..500)、`maxBrickRewardsPerRound`
(0..512)、`maxRoomsPerChannel`、`maxMemosPerChar`、`maxGuildPosts`、`maxGuildRequestsPerGuild|PerChar`、`gmMaxGrantAmount`
、`maxBasketItems`、`hostIdleWarnMs`／`hostIdleTransferGraceMs`、`voteKickTtlMs`、`freeRescuesPerRound`
（`clampOverrideInt` 0..255）、`aiBattleReward`（itemId/quantity ≤ MAX_U32、days 0..36500）、`squarePkMapId`
clamp 1..MAX_U32。⑥ **port 碰撞 loadConfig fail-fast**：`assertNoPortCollisions`（TCP
login/channel/shop/square＋metricsHttp（`metricsPort>=0` 時）／UDP login/relay；`hostsOverlap` 處理
wildcard／`0.0.0.0`／`::`／方括號剝離；port 0 ephemeral 跳過）——以 `RangeError` 取代不透明 `EADDRINUSE`。⑦ **機械掃描 0 命中**
：`decodeURIComponent`／`.substr(`／`Date.parse`／全域 `isFinite(`／`as number`（0）／`allocUnsafe`（0）
／`eval(`・`new Function(`（0）／`Promise.all`（僅 2 元，有界）／src `Math.random`（0）／`LIKE ?` 全 `ESCAPE`
／`ORDER BY` 字面量。⑧ **裁定（維持）**：`cp950.ts` `truncateCp950`／`hasUnencodableCp950` src 0 呼叫、僅
tests 衛士（Phase 63/67）——**保留**，非缺陷；`err.message` 全出現於 packArchive/packSubformats 診斷工具鏈、
未送達 client；`TODO`/`FIXME`/`HACK` 全庫僅 1 處假陽性（`deltaToDominoDir` 逆序含 `ToDo`）——0 真 TODO。⑨ **新增 Phase 201 守衛**
（`tests/protocol_inventory.test.ts`，+48 行）：三不變量——(f) `process.exit(` 僅 `src/index.ts`
＋`src/tools/**`；(g) `console.(log|warn|error|info|debug)(` 僅
 allow-list（`util/logger.ts`／`index.ts`／`config.ts`／`net/udp.ts`／`tools/**`
）；(h) `Bun.(listen|udpSocket|serve)(` 僅 `server.ts`（TCP/HTTP）＋`net/udp.ts`（UDP probe/relay）；anti-
vacuous >0 site 斷言；**負向控制 ×3**：① `util/text.ts` 注入 `console.log("ctrl")` → FAIL → 還原 → PASS；②
注入 `process.exit(1);` → FAIL → 還原 → PASS；③ 注入真實 `Bun.serve({})`（含 `export default`）→ FAIL → 還原 → PASS。
⑩ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **312 pass / 0 fail / 79,094 expects / 4 檔**
（+1 test／+15 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.92% line（23,329/25,107）／96.10% function（1,331/1,385）
／files＝38**
；src LOC **36,907**（不變）／test LOC **49,479→49,527**／e2e **46,687**（不變）。⑪ **實機冒煙 7/7 PASS**
（全新臨時實例 ports `19920`-`19925`／metrics `19931`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP
ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**；
SIGTERM 乾淨停機（`server.stopping signal=SIGTERM`）、埠全關閉、臨時 DB `0600` 已刪。⑫ **未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑬ **結論：本輪 0 真缺失；唯一交付為 Phase 201 守衛（非缺陷修補），已以負向控制 ×3 證非 vacuous；
剩餘未知全為環境性／設計性，非缺失**
。**CI run `48941017973`（commit `db49bc8`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #129 戳、本文件 #129 row／line
5／§H 測試列。**

### 變更 130 — 第五十二輪全庫複核（2026-12-12 本輪）

**背景**：使用者第五十一輪收尾後再次指示同題盤點。**新角度＝env→config 載入閉環＋wire 分配界／TX 回壓／`.replace`·`RegExp` 掃描＋env-key 文件閉環**
。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +47 行）；零協定／零行為變更**。**發現與處理**
：① **0 缺陷確認（全新角度，全綠）**。② **env→config 載入閉環**：`parseIntEnv`/`parseFloatEnv` 皆嚴格
regex（`'^[+-]?\d+$'`／float regex）＋`Number.isInteger`/`isFinite`＋界外 warn＋fallback；`clampOverrideInt` `Number.isFinite`
＋`Math.trunc`；`STRICT_ENV_INT_RE`/`STRICT_ENV_FLOAT_RE` 無 NaN/Infinity 滲透（`1e999` → 非 Finite →
fallback）。③ **externalConfig JSON loader**：`readFileCappedSync` 4 MiB cap；`JSON.parse`
try/catch＋`isRecord`；`assertAllowedKeys`
列白名單**逐 section 全覆蓋**（root/server/economy/settlement/rateLimits/channels/shopItem/mapDef/packageEntry
/questDef/weightedPool/starterItem/welcomeCoupon/aiBattleReward 子物件）——`__proto__`／`constructor`
會被「Unknown key」拒絕，**prototype pollution 面 0**；`readInt`/`readOptInt`/`readOptNum` 嚴格 `typeof number`
＋`Number.isInteger`＋界值檢查；`aiBattleReward` days 0..36500／itemId/quantity ≤ MAX_U32；weightedPool 上限
256·權重 ≤1e6·重複 itemId 拒絕。④ **PacketWriter 位運算**：`u8`/`u16`/`u32`（`& 0xff`／`& 0xffff`／`>>> 0`）N
aN→0；呼叫點全 clamp（`clampFiniteUInt`／DB 飽和寫入／catalog 界）——wire 無垃圾值。⑤ **分配界**：`new Uint8Array(len)`
全有界（`transformRawDecode` ← framing `MAX_RX_PACKET_LEN` 之 len、packArchive ← `uncompressedSize` 預檢 ≤ `MAX_ASSET_FILE_BYTES`
、spritePng ← chunk 和界）；**TX 回壓**：`MAX_PENDING_TX_BYTES`（4 MiB）超限即 `close()`、`socket.write` 回 0
break、`drain` → `flushPending`、partial-write 記帳＋64 門檻 compaction、dispatch `MAX_DISPATCH_QUEUE_DEPTH`
256 超限斷線——**慢速 client 不會吃爆記憶體**。⑥ **`cleanupSession` 全呼叫點 try/catch**（framing
error／overflow／close／error 四路徑皆 logger.error 續行）——DB 失敗不殺 process。⑦ **`.replace(` 掃描**：全庫
97 站皆 literal
替換（`""`／`"/"`／`"*".repeat`／控制字元剝離）——replacement-string `$` 注入面 0；**`new RegExp` 僅 1 站**（chat filter `compileChatFilter`：512 詞／32
 KiB 上限、pattern 全 escaped、單次預編譯＋`lastIndex` 重置——**ReDoS 面 0**）。⑧ **modulo 全非負**（`allocRoomObjId` 恆 ≥1、`gcdInt` abs、sortedTicks 非負）
；`Number.parseInt`/`Number(` 呼叫點全型別/regex/界守衛（GM `/give` qty/days `Math.min` clamp、itemId map-lookup 失敗安全）。⑨ **framing.ts 全讀**：RX
 buffer `MAX_RX_BUFFER_BYTES`（262,144 B）超限清空＋斷線、Mode-2 `len ≥ 2`、lead byte 全驗、CRC-8 全驗、S→C mirror 2× RX cap——**無漏網界**。⑩ **tracked
 檔無機密**（僅 `.env.example` 範本；107 檔；CA.exe/.c/.idd/.zip 為素材）。⑪ **env-key 文件閉環（本輪新面）**：src 55 個 `BNB_*`
逐一反查全文件化（`server/.env.example`／`server/README.md`／README／docs）——**0 缺漏**；機械化為 Phase 202。
② **新增 Phase 202 守衛**（`tests/protocol_inventory.test.ts`，+47 行）：全 src 每個 `BNB_[A-Z0-9_]+` ⊆ 全
tracked `.md`＋`server/.env.example`／`config.example.json`／`docker-compose.yml`／`Dockerfile`／README 雙份；
anti-vacuous ≥50 keys／docs ≥10 files；**負向控制 ×1**：`util/text.ts` 注入未文件化 `BNB_PHASE202_FAKE_KNOB_SENTINEL` →
Phase 202 **FAIL** → 還原 → **PASS**。⑫ **workspace 重建說明**：2026-12-12 07:08 環境重新 clone 後，
工作樹經暫存 index 比對確認與 `origin/arena/4d7fcb9c-bnb-tw-34`（a70a0b0）**逐位元組一致**，本地分支已 `git reset --hard`
對齊遠端 tip（0 內容遺失）；`bun` 1.4.5 與 `node_modules`（iconv-lite only）重裝；全套驗證重跑。⑬ **驗證（HEAD 全新實跑）**
：`tsc --noEmit` **0 錯誤**；`bun test` **313 pass / 0 fail / 79,097 expects / 4 檔**（+1 test／+3 expects）
；`--coverage --coverage-reporter=lcov`
重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**（不變）
／test LOC **49,527→49,574**／e2e **46,687**（不變）。⑭ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19930`-`19935`
／metrics `19941`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**
、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**；SIGTERM
乾淨停機（`server.stopping signal=SIGTERM`）、埠全關閉、臨時 DB `0600` 已刪。⑮ **未完成（環境限制，無法宣稱）**：
Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑯ **結論：本輪 0 真缺失；唯一交付為 Phase 202 守衛（非缺陷修補），已以負向控制 ×1 證非 vacuous；
剩餘未知全為環境性／設計性，非缺失**
。**CI run `48946191585`（commit `b6e1556`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #130 戳、本文件 #130 row／line
5／§H 測試列。**

### 變更 131 — 第五十三輪全庫複核（2026-12-12 本輪）

**背景**：使用者第五十二輪收尾後再次指示同題盤點。**新角度＝locale 相依 API／時間偏移字面／cp950 編碼失敗型態／SQL 起始關鍵字插值節律／BigInt 金額界**
。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +36 行）；零協定／零行為變更**。**發現與處理**
：① **0 缺陷確認（全新角度，全綠）**。② **locale 相依 API 全庫 0 站**：`toLocaleLowerCase`
／`toLocaleUpperCase`／`localeCompare`／`String.prototype.normalize` src **0**；`TW_TZ_OFFSET_MS = 8 * 3_600_000`
固定 +8 h（台灣無 DST）；`toLowerCase()`／`toUpperCase()` 108 站皆 Unicode simple case mapping、與 process
locale 無關（非 `toLocale*`）。③ **cp950 編碼失敗型態**：iconv-lite 對孤立代理、非 BMP（Big5 僅匹配 BMP）、`U+FFFF`
一律輸出單位元組 `0x3F`（`?`）；`hasUnencodableCp950` 預檢、`truncateCp950` 不割半 surrogate pair、DB 存 UTF-
8／解碼失敗成 U+FFFD——**有界且可接受，文件化非缺陷**。④ **SQL 起始關鍵字模板插值僅 2 站**：`PRAGMA busy_timeout = ${busyTimeoutMs}`
（`clampOverrideInt(..., 100, 60_000)` 整數界）與 `PRAGMA table_info(${table})`（`hasColumn`
 入口，`/^[A-Za-z_][A-Za-z0-9_]*$/`＋RangeError，`database.ts:330`）——其餘 SQL 皆 `?` 綁定參數或 `marketOrderClause` 靜態 switch 字面量（#127 已閉環）；
機械化為 **Phase 203 守衛**。
⑤ **0 命中掃描**：`as any`／`@ts-ignore`／`@ts-nocheck`／`eslint-disable`／TODO／FIXME／XXX／HACK／placeholder／stub／`eval(`／`new Function`／`require(`／global `isFinite(`／`isNaN(`／`parseFloat(`／`Infinity`／`NaN` 字面／無 radix `parseInt`／空 catch／ReDoS 巢狀量詞正則／src `Math.random`／`allocUnsafe`——全 **0**。
⑥ **`JSON.parse` 2 站皆 try/catch**（`externalConfig.ts:731` 包裝為 `Invalid JSON in external config file: …`；`smokeProbe.ts:299` 捕獲後回報）。
⑦ **markets 金額界全安全**：BigInt payout（`handleSellItem`：`BigInt(basePayout) * BigInt(effectiveQty) / BigInt(baseUnitQty)`，`rawPayoutBig > MAX_U32` → ResellItemFail；`ch.lucci + payout > MAX_U32` 拒絕）；市場稅 `Math.floor(l.price * clampedBps / 10_000)`（price ≤ 4,294,967,295、bps ≤ 5,000 ⇒ 乘積 ≤ 2.147e13 < 2^53——無精度損失）；`netProceeds = Math.max(0, price - tax)`；`buyMarketListing` 單 transaction＋CAS 更新。
⑧ **`.sort()` 無比較器全為字串陣列**（`packSubformats.ts`）——`Array.prototype.sort()` 字串預設序正確；`BigInt(` 7 站全 `isPosInt`／MAX_U32 界；**`setInterval` 建立點全 `unref()`＋gracefulStop `clearInterval`**（orphanReap/idle/maintenance/probe sweep/tx sweep）。
⑨ **`process.env` 直讀僅 tools**（`adminCli.ts` ×2 config-file 選擇、`smokeProbe.ts` ×1 env 注入）——src 路徑全經 `loadConfig`／`parse*Env`；**tools 無 `child_process`**；tracked 檔機密掃描 **0**。
⑩ **新增 Phase 203 守衛**（`tests/protocol_inventory.test.ts` +36 行）：以單一 regex 掃描全 src 所有 SQL 起始關鍵字（`PRAGMA`／`ALTER TABLE`／`CREATE [UNIQUE] INDEX`／`CREATE TABLE`／`DROP TABLE|INDEX`／`INSERT INTO <ident>`
／`UPDATE <ident> SET`）後直到反引號前之 `${…}`——**恰 2 站命中**（`db/database.ts`）；識別子路由 `/^[A-Za-z_][A-Za-z0-9_]*$/`
＋`unsafe table identifier` 字樣存在性斷言；anti-vacuous（命中陣列長度恰 2）；內建 negative
control（`SELECT … WHERE id = ?` 不命中）；**負向控制 ×1**：`src/util/text.ts` 尾端注入 `PRAGMA foreign_keys = ${flag}`
→ Phase 203 **FAIL** → 還原（`git diff` 僅預期 1 檔變更）→ **PASS**。⑪ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**
；`bun test` **314 pass / 0 fail / 79,105 expects / 4 檔**（＋1 test／＋8 expects）；`--coverage --coverage-reporter=lcov`
重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**（src 不變、DA 不變）；src LOC **36,907**
（不變）／test LOC **49,574→49,610**／e2e **46,687**（不變）。⑫ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19940`-
`19945`／metrics `19951`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、TCP login
ver=34（`ssdSync=[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`
、anon `/health` **36 B**；SIGTERM 乾淨停機（父進程 `bun run` 退出後對子進程 `bun run src/index.ts` 補送 SIGTERM——
同 #130 教訓）、埠全關閉、臨時 DB `0600` 已刪。⑬ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe
端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑭ **結論：本輪 0 真缺失；唯一交付為 Phase 203 守衛（非缺陷修補），已以負向控制 ×1 證非 vacuous；剩餘未知全為環境性／設計性，非缺失**
。**CI run `48947743510`（commit `0992f90`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #131 戳、本文件 #131 row／line
5／§H 測試列。**

### 變更 132 — 第五十四輪全庫複核（2026-12-12 本輪）

**背景**：使用者第五十三輪收尾後再次指示同題盤點。**新角度＝位移運算／除法除數有界性／`||` 數字 fallback 誤判面／`Math.hypot`·`pow`·`**`
／晦澀語言特性（structuredClone／for...in／debugger／console.assert／throw 字面量）／全域解析器紀律（bare
parseInt/parseFloat/isFinite/isNaN）／log injection／動態鍵寫入原型污染**。**真變更 src 2 站 2 檔（util/net.ts）＋新增 1
 個守衛測試（`tests/protocol_inventory.test.ts` +56 行）；零協定／零行為變更**
。**發現與處理**：① **1 項一致性偏差已修**：`src/util/net.ts:29-30` 兩處 **bare `parseInt(m[1]!, 16)`／`parseInt(m[2]!, 16)`**
（normIp IPv4-mapped hex→dotted 展開）→ 改 `Number.parseInt(…, 16)`（radix 16 不變；結果相同；Phase 204
機械禁令排除此類 bare 呼叫）。② **位移運算 165 站全安全**：`<<24`/`<<16`/`>>>16`/`>>>8` 皆 `>>> 0` guard
或最終 `>>> 0` 歸位（`config.ts:502` ipToHostU32／`crc.ts:10` CRC 表／`packSubformats.ts:2569` OGG CRC 表——
中間值負數 OK，最終 `>>> 0`）；`1 << col` ≤16 bits（字型 glyph 位元圖 u8/u16）
；`(1 << (bsByte & 0x0f))` ≤ 2^15。③ **除法/模除法除數全有界或 prechecked 非零**：`cols` 1..256（`composeAlignedFramesToSheet`／`decodeSpriteV2Sheet`）／`effectiveCols`≥1（`Math.min(cols, frameCount)` 且 `frameCount ≥ 1` 前置 throw）／`scale` 整數 1..16 且 `scale===1` 早退／`itemAnimTicks` 整數 1..60／`tl.periodTicks` ≥1／`list.length` 前置 `=== 0` 跳過／`gcdInt` `return x || 1`（0,0→1）／`lcmCapped` `a>=cap||b>=cap`
早退／`outA > 0` guard（兩處 alpha blend）／`510 - sum`（`max≠min` 時 d≥1 保證
sum<510）／`spawnPoolSize` `Math.max(1,…)`／`cap`=249 常數／`(activeIdx % spawnPoolSize)` ✓——**除零 0**。④ **`||` 後接數字字面量 12
 站逐一判讀**：`x || 1`（gcdInt）／`mapId || 1`（mapId=0 非有效地圖鍵）
／`aiDifficulty || 1`／`attr1 || 1`／`rawRing || 1`／`title_style || 1`／`levelOrAction || 1`／`(rnd & 0x7fffffff) || 1`／`spawnPoolSize`——全為「0
 非有效值 → fallback 1」刻意設計（aiDifficulty/titleStyle/attr1/ring 皆從 1 起），**非 0 誤判缺陷**。⑤ **`Math.round` 11 站**：`oleDateToUnixMs`
 有 `Number.isFinite(ms)` 檢查（非有限 → 0）；`game.ts:2193/2434/2437` 皆 `Math.max(0, …)` 或 `Math.min(0xffffffff, …)`
 飽和；`packSubformats.ts`／`spritePng.ts` 全非負像素值。⑥ **晦澀語言特性全 0
 站**：`Math.hypot`／`Math.pow`／`**`／`structuredClone`／`for...in`／`for await`／generator／`console.assert`／`debugger`／`Object.assign`／global `isFinite`／`isNaN`／`parseFloat`／`Infinity`／`NaN`
 字面——全 **0**。⑦ **logger**：text 格式 string 值與 event 名剝除 C0/DEL 控制字元（`\x00-\x1f\x7f → " "`）；json 格式 NDJSON `JSON.stringify` 自動轉義＋迴圈引用
 WeakSet 偵測＋BigInt/Error replacer＋外層 try/catch——**log injection／NDJSON 破列 0**。⑧ **動態鍵寫入 3 類**：typed-array
 索引（`CRC32_TABLE`／`rgba`／`groundIdx`）／`versions[vk]`/`dimensions[dk]`（`packArchive.ts:1563/1565`，`vk = String(number)`、`dk`
 為數字模板——**不可能為 `__proto__`**）／`strings[lcid]`（數字鍵）——**原型污染 0**。⑨ **JSON.stringify 呼叫點**：全有限物件（env 原始字串／number 陣列／DB 列／logger 受控）
——循環引用僅 logger 內（WeakSet 防護）。⑩ **`Bun.password`（argon2id）／`Bun.udpSocket`／`Bun.serve`／`Bun.listen`／`Bun.connect`（tools）
／`Bun.Socket`（型別）**：全 allow-list（Phase 201）或工具客戶端；`node:` builtins 僅 fs/path/zlib/crypto/net/dgram。
⑪ **tsconfig**：`noUnusedLocals`／`noUnusedParameters`／`noUncheckedIndexedAccess`／`exactOptionalPropertyTypes: false`（設計選擇，非缺陷）全開。
⑫ **Phase 編號連續**：測試引用 Phase 192..204 全數存在（`grep -rhoP 'Phase \d+'` 排序去重）。⑬ **新增 Phase 204
 守衛**（`tests/protocol_inventory.test.ts` +56 行）：12 條
 banPattern（global `parseInt(`／global `parseFloat(`／global `isFinite(`／global `isNaN(`／`Number.parseInt` 無
 radix（`Number.parseInt(<無逗號參數>)` 正則）／`eval(`／`new Function(`／`structuredClone(`／`for...in`（`const|let|var … in`）
／`debugger`／`console.assert(`／throw 字面量（`throw "…"`／`'…'`／`\`…\``／數字））——src 全掃 **0 命中**（anti-vacuous：net.ts 修復後 2 站裸呼叫已不存在）；內建
 negative controls（`Number.parseInt('10', 16)` 不匹配 `(?<![\w.])parseInt\(`；`throw new Error('boom')` 不匹配 throw-literal）；**負向控制
 ×4**：注入 `eval("1")`／`throw "boom"`／bare `parseInt("10")`／`Number.parseInt("10")`（無 radix）→ Phase 204 **FAIL** → 還原（`git diff`
 僅預期 2 檔）→ **PASS**。⑭ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **315 pass / 0 fail / 79,125 expects / 4 檔**（＋1
 test／＋20 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
／files＝38**（src net.ts 僅符號替換、DA 不變）；src LOC **36,907**（不變）／test LOC **49,610→49,666**／e2e **46,687**（不變）。⑮ **實機冒煙 7/7
 PASS**（全新臨時實例 ports `19960`-`19965`／metrics `19971`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、TCP login
 ver=34（`ssdSync=[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、
anon `/health` **36 B**；SIGTERM 乾淨停機（父進程 `bun run` 退出後對子進程補送 SIGTERM——同 #130/#131 教訓）、埠全關閉、臨時 DB `0600` 已刪。⑯ **未完成（環境限制，無法宣稱）**：
Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑰ **結論：本輪 1 項一致性偏差已修（bare parseInt → Number.parseInt）＋新增 Phase 204 守衛（12
 條禁令）；0 真缺陷（行為不變）；唯一 src 變更＝net.ts 2 站符號替換；剩餘未知全為環境性／設計性，非缺失**。**CI**（commit 7d21c9e（run 48950398291）＋ 96c198e（48950616920）
＋ 814c15e（48950767396）＋ 55d66db（48951073077）＋ e706087（48951200250）＋ a3391cb（48952426515）全 success。⑨ **收尾複核（續，2026-12-12）**：「帶入待察」2
 項結案——`catalogs.ts:1206` RegExp 逃逸全覆蓋（MDN 字元類）＋無量詞分支＝ReDoS 面 **0**（512 詞／32 KiB 雙上界＋最長優先）
；`packSubformats.ts:2365` `1 << col`（col<bitsW≤16）**安全**（legacy FFT 解析期 glyphHeight 1..32＋body EOF 檢查）；**allocation
 全有界**（framing 256 KiB／131,070 B／UDP datagram／`PacketReader.check` RangeError）；**0 無界遞迴**（`walk`／`dfsCycle` 環偵測＋depth/items 雙上界）；
sync I/O 僅啟動/CLI/工具；**SQL 208 `.query` 全參數化**（2 站插值識別字白名單）；**704 export 全被引用**；**Phase `100..204` 連續**（max 204）；e2e
 TODO/skip/only **0 標記**；lcov **38/39**（缺 `src/index.ts` 入口 side-effect，由冒煙驗證）。**0 真缺陷、0 檔案變更**。**文件同步**：
README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #132 戳、本文件 #132 row／line 5／§H 測試列。**

### 變更 133 — 第五十五輪全庫複核（2026-12-12 本輪）

**背景**：使用者第五十四輪收尾後再次指示同題盤點。**新角度＝安全隨機/CSPRNG 面／timing side-channel／locale 相依字串 API／排序比較子正確性／空 catch 分診／async FIFO dispatch 鏈／money
 math 整數截斷／SQL 排序白名單／router switch 重複 case／TS 跳脫面／Docker 加固對照／秘密掃描／依賴面**
。**真變更＝0 檔（src 未動）；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +53 行）；零協定／零行為變更**。
**發現與處理**：① **CSPRNG 全覆蓋**：`Math.random` **0 站**；RNG 全來自 crypto——`crypto.getRandomValues`
（`allocateAuthKey` 31-bit＋唯一性檢查）／`node:crypto randomInt`（加權轉蛋池）／`crypto.randomUUID`（帳號 ID）
／`randomBytes`（房間種子）。② **timing side-channel**：metrics Bearer `timingSafeEqual(sha256 digest)`
（等長常數時間）；in-game `authKey` 比較為 CSPRNG 房客鍵（非秘密通道），**通過**。③ **locale 相依字串 API 全 0 站**
（`localeCompare`／`toLocale*`）。④ **排序比較子**：全庫 `.sort()` comparator 全數減法型＋**0 布林回傳型**。⑤ **空 catch 26 站全註釋標明 best-effort/close-race**
（無吞真 bug 之空 catch）。⑥ **async FIFO dispatch 鏈健壯**：`dispatchChain.then(run, run)`＋尾端 `.catch`
＋`MAX_DISPATCH_QUEUE_DEPTH` flood 斷線；`onError` 本身擲出亦吞（不 poison 鏈）——懸空鏈 **0**。⑦ **money math 全整數**
：`applyMatchReward` clampInt Math.trunc；settlement `Math.round(base*rate)`＋0xffffffff
 飽和；`market tax = Math.floor((price*bps)/10_000)`
（乘積 ≤ 2.1e13 ≪ 2^53）——浮點漂移 **0**。⑧ **wire writer NaN silent-coerce 已裁定**：上游 clampInt（Math.
trunc＋isFinite）全覆蓋，非缺陷。⑨ **SQL 排序白名單**：`marketOrderClause(sortType)` switch 字面值；`json_each(?)`
單綁參數——**排序/插值面 0 注入**（`.query` 全參數化 208 站；2 站插值＝識別字白名單）。⑩ **router switch 0 重複 case**
。⑪ **TS 跳脫面全 0 站**：`@ts-ignore`／`@ts-expect-error`／`@ts-nocheck`／`as any`／`eslint-disable`。⑫ **Docker 加固完整**
：non-root `bun` user、`read_only` rootfs、`no-new-privileges`、`cap_drop ALL`、pids/mem 上限、HEALTHCHECK TCP+UDP
雙探針、compose `:ro` 掛載＋注記；`Dockerfile ENV`
全生產安全預設（`AUTO_REGISTER=false`／`MIN_PASSWORD_LEN=8`／argon2id 19456/2）。⑬ **`config.example.json` 全量通過 `parseExternalConfigJson`**
（economy 46 key 全白名單＋型別/範圍驗證）。⑭ **秘密掃描 0**（`git ls-files` 無 env/憑證檔；`.env`
／`config.json`／`*.db` 皆 gitignore）；**唯一 production dep ＝ iconv-lite@0.7.3**（bun.lock 鎖定；devDeps＝@types/bun＋typescript）。⑮ **Bun API
 allow-list 覆核通過**（`Bun.*`
全工具/allow-list；`node:` builtins 僅 fs/path/zlib/crypto/net/dgram）。⑯ **Phase 連續 `100..205`**
（count=104；max＝**205**）。⑰ **新增 Phase 205 守衛**（+53 行）：14
條禁令（`Math.random(`／`createHash("md5"/"sha1")`／`localeCompare(`／`toLocaleString`／`toLocaleDateString`／`toLocaleTimeString`
／`toLocaleLowerCase`／`toLocaleUpperCase`／`@ts-ignore`／`@ts-expect-error`／`@ts-nocheck`／`as any`／`eslint-disable`
）——src 全掃 **0 命中**；**負向控制 ×4**
（`Math.random()`／`createHash("md5")`／`a.localeCompare(b)`／`@ts-ignore`）→ FAIL → 還原 → **PASS**。⑱ **驗證（全新實跑）**
：`tsc` **0 錯誤**；`bun test` **316 pass / 0 fail / 79,164 expects / 4 檔**（＋1 test／＋39 expects）；
coverage（lcov 重生）**92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**
（不變）／test LOC **49,666→49,719**／e2e 46,687。⑲ **實機冒煙 7/7 PASS**（ports `19980`-`19985`／metrics `19991`）。
⑳ 剩餘未知全為環境性／設計性，非缺失。**結論：0 真缺陷（src 未動）；新增 Phase 205 守衛；唯一變更＝測試 1 檔（+53 行）**
。**CI**（commit a3391cb；run 48952426515）success。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #133 戳、本文件 #133 row／line
5／§H 測試列。**

### 變更 134 — 第五十六輪全庫複核（2026-12-12 本輪）

**背景**：使用者第五十五輪收尾後再次指示同題盤點。**新角度＝meta 級側面：rate-limit IP tracker 表有界性／TX 回壓／setInterval 生命週期／wiring 內部錯誤外洩面／metrics 面洩資訊面／normIp
 IPv6 zone-id／regex ReDoS 全量 1,234 支／`==` 鬆散相等／router switch 重複 case／SQL schema UNIQUE NOCASE／env regex 雙守衛／分頁 OFFSET 界**
。**真變更＝0 src 檔；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +38 行）；零協定／零行為變更**。**發現與處理**
：① **rate-limit IP tracker 表全有界**：`setBoundedIpWindow` 兩段式驅逐（TTL filter→`MAX_IP_RATE_TRACKERS`
上界→仍滿則強制淘汰）；`isLoginRateLimited` 空窗自動 delete——**多 IP 洪泛記憶體增長面 0**。② **TX 回壓有界**：`MAX_PENDING_TX_BYTES`
4 MiB，超限 `session.close()`（client 不 drain 即斷線，**不可無界緩衝**）。③ **setInterval 全 `unref()`＋gracefulStop 路徑全 `clearInterval`**
（udp sweep／orphan-reap／idle／maintenance 皆 try/catch＋`unref()`）——**定時器漏洞／卡死面 0**。④ **wiring 無內部錯誤外洩**
：`err.message` 從未出現在 S→C payload（全庫 `w.str(err…)`／`Notice(err…)` 0 站）——**內部表名／路徑不外洩**。
⑤ **metrics 面**：全部計數器/gauge；`bnb_auth_tokens`＝活躍數（非值）；無 path/file/secret label；空
token＝刻意「無驗證」（loopback 預設＋`(非 loopback 且無 token)` operator 啟動警告——**非 fail-open，operator-visible**
）。⑥ **`normIp`**：IPv4-mapped/case/brackets 正規化完備；IPv6 zone-id 不剝除——kernel 端指派且 TCP↔UDP
隨介面一致、最壞 fail-closed（丟包）；裁定不修（無安全增益）。⑦ **regex 全量 1,234 支**：巢狀量詞/交替下量詞 **0 命中**
。⑧ **`==`/`!=` 鬆散相等全庫 0 處真比較**（皆 SQL 字串／註解／base64；`== null` idiom 除外）。⑨ **router switch 235 unique case（max=394、0 重複）**
。⑩ **SQL schema**：`UNIQUE COLLATE NOCASE`（username/nickname/guild name）＋FK `ON DELETE CASCADE`
（`PRAGMA foreign_keys=ON`）＋**21 索引**（inventory/market/gift/memo/guild/reports 全熱路徑覆蓋）。⑪ **env 解析雙守衛**
：`STRICT_ENV_INT_RE`/`STRICT_ENV_FLOAT_RE` 只允許 `[+-]?digits[.digits][e±digits]`，隨後 `Number.isInteger`
/`Number.isFinite` 再攔（`1e999`→Infinity 被擋）；範圍外→fallback＋`warnConfig`——**無靜默夾齊**。⑫ **分頁 OFFSET 界**
：page ≤ 10⁶、size ≤ 500 → max OFFSET 5×10⁸（SQLite 安全）。⑬ **新增 Phase 206 守衛**（+38 行）：router
dispatcher 完整性——`src/handlers/router.ts` 全 `case N:` **無重複標籤且 ≤ 394**；單元內聯反向控制（duplicate→`[7]`）
＋**檔案級注入負向控制**（追加重複 `case 13:` probe → **FAIL** → 還原 → **PASS**）。⑭ **驗證（全新實跑）**：`tsc` **0 錯誤**
；`bun test` **317 pass / 0 fail / 79,172 expects / 4 檔**（＋1 test／＋8 expects）；coverage（lcov 重生）**92.91% line（23,328/25,107）／96.03%
 function（1,330/1,385）／files＝38**
；src LOC **36,907**（不變）／test LOC **49,719→49,757**／e2e 46,687。⑮ **實機冒煙 7/7 PASS**（ports `19990`-`19995`
／metrics `20000`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機＋子進程補 TERM；
埠全關、臨時 DB `0600` 已刪）。⑯ 剩餘未知全為環境性／設計性，非缺失。**結論：0 真缺陷（src 未動）；新增 Phase 206 守衛；唯一變更＝測試 1 檔（+38 行）**
。**CI**：commit `aff54ba`（7 files／+73−5）→ **CI run 48953783415 success**。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #134 戳、本文件 #134 row／line
5／§H 測試列。**

### 變更 135 — 第五十七輪再確認收尾（2026-12-12 本輪）

**背景**：使用者再次指示同題（『盤點未知／疑慮／硬編碼／缺失未實作』）。**新角度＝再確認收尾（meta 級交叉核對）**：
① **setTimeout 全生命週期**：8 個 `setTimeout`
站（matchTimeout/matchReturn/matchForceReturn/matchLoad/fuse/drain/smoke）全部 `unref?.()`＋teardown 路徑全 `clearTimeout`
（`world.ts` room teardown＋`squareBombTimers` loop＋`smokeProbe`）＋callback 全 try/catch——**定時器漏洞 0**；
② **sessions 上下限**：`BNB_MAX_CONNECTIONS`＝**2048**（`0..65535`）
＋`BNB_MAX_CONNECTIONS_PER_IP`＝**64**（socket-open 階段拒絕＋`tcpConnectionsRejected` metric——**連線洪泛面有界**）；
③ **`sessionsByAuthKey`** bucket 增刪 O(1)、empty bucket 即刪＋getter 懶清理；隨 sessions 數有界；④ **authTokens 雙重有界**
：`MAX_AUTH_TOKENS`＝**16,384**（超限先 prune stale active-unaware→強制淘汰非活躍優先）
＋`AUTH_TOKEN_TTL_MS`=24h＋`getValidAuthToken` TTL 檢查；`allocateAuthKey`
＝**CSPRNG 31-bit＋0 排除＋注入唯一性檢查×64 重試**——**token guessability／碰撞面 0**；⑤ **FIFO dispatch 鏈**
（`src/net/session.ts`）：`.then(run, run)`＋末端 `.catch(()=>undefined)`——**rejection 不滯留、洪水封包 flood 斷線**；
⑥ **process signal handlers**（index.ts）：SIGINT/SIGTERM/unhandledRejection/uncaughtException——`stopping`
冪等＋`uncaughtException` 觸發 `stop()`；⑦ **BigInt↔JSON**：logger replacer `bigint→String`＋circular→`[Circular]`
＋雙層 try/catch fallback——**logger 不炸**；S→C payload **0** BigInt；⑧ **per-packet `.on(`** handlers **0 站**
（listener 累積面 0）；⑨ **metrics HTTP**：GET／HEAD only（非 GET → **405**；bad URL → **400**；未知路徑 → **404**；
無 Bearer → **401**）；`/health` 未授權回應**僅** `status+protocolVersion`（uptime/sessions/rooms 需 Bearer）；
⑩ **`readFileCappedSync`**：stat-先-再-讀＋`Number.isSafeInteger`＋cap
上限（MAX_SSD/MAX_PACK_INDEX/MAX_TEXT_FILE 全站有別）——**資產讀取界 0 缺口**；⑪ **`PacketWriter.zeros()`**
＝測試專用的 CA.exe wire 填零 helper（`e2e` 18 站使用，含 `zeros(-3)`／`zeros(NaN)` 負向），**非死碼**——結案；
⑫ **`readFileCappedSync` 呼叫頻率**：全在啟動/資產轉換路徑（**無每封包呼叫**）。**0 新問題／0 src／0 test 變更**。
**驗證**：`md` 審計 17 files／1,134 rows／**0 broken links**；**實機冒煙 7/7 PASS**（全新臨時實例 ports `20990`-
`20995`／metrics `21000`；metrics token 下 anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；SIGTERM
乾淨停機＋子進程補 TERM；埠全關、臨時 DB `0600` 已刪）。**CI**：`aff54ba` → run **48953783415 success**；
backfill `7ccc043` → run **48954079122 success**（backfill 本身即終端態，不再回填——終止遞迴）。**結論：#134 已完整；本輪再確認 0 差異、0 疑慮；全庫再無未知硬錯誤**
——唯一未竟項皆為環境限制（Windows CA.exe E2E／官方 SSO／金流／Docker daemon／GameGuard／KR／CN／GM `C→S 325`），
均已如實標註**不宣稱完成**。

### 變更 136 — 第五十八輪跨服務 opcode 作用域（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝cross-service opcode scope 完整性（router gate 機械閉環）**。**發現與處理**
：① **`isOpcodeAllowedForService` 全語義重導**（login 白名單／`LOGIN_ONLY_OPCODES` 阻擋／channel `!==37&&!SQUARE_ONLY`
／shop `388/389`＋`74..199` 排除 `105/106`／square `37/388`＋`74..199` 排除 `76/105/106`）——**逐一手工核對 235 case：0 dead case**
；② **LOGIN_ONLY ⊆ LOGIN_SERVICE** ✓；③ **SQUARE_ONLY ∩ LOGIN_SERVICE＝∅** ✓；④ **PRE_AUTH 27 opcode 全有 switch 分支**
✓；⑤ LOGIN_ONLY 憑證 opcode 在 channel/shop/square 不可達 ✓；⑥ **實作忠實度斷言**（router.ts 9 個 gate
snippet 原站位存在）——**注入** `LOGIN_SVC.has(op) || SQUARE_ONLY_OPCODES.has(op)` → Phase 207 **FAIL** →
還原 → **PASS**；⑦ 遙測 no-op case（264/312/358/363/365/378/384/385–387/394）附 TW/KR/CN 區域與 HasFlag 註解、
零狀態變更；⑧ **C→S 37 shop 交接**＝login-issued 31-bit CSPRNG authKey＋TTL `getValidAuthToken`＋ban
重查＋duplicate-token 清理＋**all-or-nothing**；⑨ **C→S 6 session re-auth** 同型安全；⑩ 預認證 handler
全速率限制（`allowDupCheckForIp`／`allowRegisterForIp`／`isLoginRateLimited`／`recordLoginFailure`，
皆滑動窗＋`setBoundedIpWindow` 有界）——**帳號枚舉/註冊洪水面有界**；⑪ **UDP relay**
（MSG_TRUNC＋`11..MAX_UDP_DATAGRAM_BYTES`＋雙端 token＋TCP session IP 匹配＋同房間＋`peersByAuthKey` TTL
sweep）——**中繼濫用面有界**；⑫ **0 真缺陷、src 零變更**；**新增 Phase 207 守衛**
（`tests/protocol_inventory.test.ts` +103 行）；**318 pass / 79,284 expects**（＋1 test／＋112 expects）；
coverage 不變（**92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**）；src LOC **36,907**
／test LOC **49,757→49,860**；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（ports `21990`-`21995`／metrics `22000`；
anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`）。**CI**：commit `e4e7056`（7 files／+133−5）→ **CI run 48955210314 success**
。**結論：router pre-auth／跨服務作用域面 0 缺陷；唯一變更＝新增守衛測試 1 檔**。**

### 變更 137 — 第五十九輪 SQLite／CP950 全盤（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝SQLite 寫入路徑機械閉環＋CP950 全字元窮舉**。**發現與處理**：① **SQLite pragmas**
：`busy_timeout`＝`clampInt(100..60,000)` 安全插值（預設 5000）／`foreign_keys = ON`（bun:sqlite 預設 OFF——**缺此 pragma 則 18 個 REFERENCES 全是裝飾**
，本表已在程式註解明記）／`journal_mode = WAL`（schema.sql 首行）／`table_info` 識別子
regex（`/^[A-Za-z_][A-Za-z0-9_]*$/`＋RangeError）／`wal_checkpoint`·`integrity_check`·`foreign_key_check`
全靜態字串；② **DB 權限**：`-wal`／`-shm`／主檔 chmod **0600**（two-pass：open 前後皆 tighten——對策 Windows
umask 0644）；③ **WAL checkpoint** 供 adminCli 手動 `checkpointWal("TRUNCATE")`（線上安全）；④ **CP950 全字元窮舉（Phase 208 守衛）**
：`encodeCp950`× **1,114,112 個 code point 全數不 throw、1..2 bytes／cp**；非替代 round-trip **精確**；`bytes ≤ utf16Units × 2`
界不變量（`u16` 長度前提）；`truncateCp950` 預算不變量；`hasUnencodableCp950` ✓；**注入式負向控制**（強制 `0x3F`）→
**FAIL** → 還原 → **PASS**；⑤ **metrics prom**：值全為純數字模板插值＋**4 個靜態 `service=` label**——**cardinality 恆定、無使用者資料**
；⑥ `busy_timeout` 在 `adminCli` 同樣 clamp；**0 真缺陷、src 零變更**；**新增 Phase 208 守衛**
（`tests/crypto_codec.test.ts` +73 行）；**319 pass / 2,321,173 expects**（＋1 test／＋2,241,889 expects——CP
950 窮舉）；coverage 不變（**92.91% line／96.03% function／files＝38**）；src LOC **36,907**／test LOC **49,860→49,932**
；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（ports `22990`-`22995`／metrics `23000`；anon `/metrics` **401**；
Bearer prom 恰 **43** `# TYPE`）。**CI**：commit `db020a5`（7 files／+97−6）→ **CI run 48956375491 success**。**結論：SQLite／CP950／metrics
 面 0 缺陷；唯一變更＝新增守衛測試 1 檔**
。

### 變更 138 — 第六十輪 framing 分片窮舉（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝TCP framing 分片完整性機械窮舉（server C→S Mode 2／client S→C Mode 3）**。
**發現與處理**：① **2-way split 全窮舉**（payload 2/5/64/300 B；每個 i=1..frameLen−1；首 feed 0 包、次 feed
恰 1 包、payload 逐 byte 相同）；② **byte-at-a-time 餵入**恰解碼一次且一致；③ **seam-split 窮舉**（2 包拼接；
每個 i=1..total−1；跨兩 feed 恆 2 包、順序正確）；④ **RX buffer 上限入口即拒**（`262,145 B` → **FramingError**，
解析前拋）；⑤ **CRC-8 load-bearing**（wire CRC 翻轉 → **FramingError**；payload bit 翻轉 → **FramingError**）；
⑥ **lead 雙射**（k=0..15 導出還原）；⑦ **garbage → FramingError**（永不 TypeError/RangeError/靜默）；⑧ **注入式負向控制**
（C→S CRC 短路 → **FAIL** → 還原 → **PASS**）——**誠實註記**：payload 15-bit mask 注入在小 payload
不可觀測（bit15 恆 0）、未作負向控制；⑨ framing 實作核對（mode 0/1/2/3 編碼器、seq `>>>0` 回繞、pad byte
忽略註解、`MAX_RX_PACKET_LEN`=131,070、`MAX_RX_BUFFER_BYTES`=262,144、Connect key 0..15 驗證、`SetSessionKey`
不重置 seq）——**全符合 CA.exe 行為**；**0 真缺陷、src 零變更**；**新增 Phase 209 守衛**；**320 pass / 2,322,457 expects**
（＋1 test／＋1,284 expects）；coverage **92.95% line（23,337/25,107）／96.03% function（1,330/1,385）／files＝38**；
src LOC **36,907**／test LOC **49,932→50,069**；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（ports `23990`-`23995`
／metrics `24000`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`）。**CI**：commit `a10eeea`（7
files／+166−6）→ **CI run 48957552408 success**。**結論：TCP framing 分片面 0 缺陷；唯一變更＝新增守衛測試 1 檔**。

### 變更 139 — 第六十一輪 adminCli GM console arity／flags 契約閉環（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝`src/tools/adminCli.ts`（2,279 行）GM/admin console arity／flags 五層閉環機械窮舉**
——HELP 文本（操作員所讀）↔ dispatch switch（實際執行）↔ `COMMAND_MAX_POSITIONAL`（arity 上限；防 `ban alice 12`
少寫 `--hours` 變永久封禁）↔ per-command `COMMAND_FLAGS` allow-list（防拼寫錯誤旗標被靜默忽略）↔ 全域 `VALUE_FLAGS`
（31）／`BOOLEAN_FLAGS`（17）。① **機械交叉核對（萃取自 src）**：HELP 條目 **44**＝ dispatch targets **45**
（−`help`）；`COMMAND_MAX_POSITIONAL` **43 keys** 全數對映 dispatch target（排除 `send-memo` variadic join、`help`）、
**0 死鍵／0 未派發**；`COMMAND_FLAGS` **14** 個命令 keys 全為真命令；VALUE（31）∩BOOLEAN（17）＝**∅**；
允許旗標 ⊆ VALUE∪BOOLEAN；每個 VALUE/BOOLEAN flag（唯一例外：通用 BOOLEAN `--help`）至少被一命令使用；**HELP 文件與 allow-list 精確一致**
。② **新增 Phase 210 守衛**（`tests/admin_cli_contract.test.ts`，+185 行）：
文本萃取式契約斷言＋in-memory `GameDatabase(":memory:", { seedWelcomeCoupon: false })`
行為探針（`stats` 成功路徑；`--` 分隔後 arity 仍強制；`give-lucci` `12.5`／`0x10`／超大整數 → deterministic `Invalid integer`
；`send-memo` 缺 body → `Usage: send-memo…`；`--force=yes` → `does not accept a value`）。③ **注入式負向控制**：
`ban` allow-list 注入未文件化 `--bogusflag` → **2 個子檢核 FAIL**（「COMMAND_FLAGS keys are real commands;
flags exist in VALUE/BOOLEAN sets; sets are disjoint」＋「HELP documentation matches the per-command flag
allow-lists exactly」）→ 還原 → **PASS**（9 pass）。④ **誠實註記**：本輪初稿曾誤把 Mode 1（CRC-32，reserved）
framing encoder 契約併入同輪（Phase 211，append `tests/crypto_codec.test.ts`）——依「一輪至多一個新角度」
之紀律已**整體回退**（`git checkout -- server/tests/crypto_codec.test.ts`）；Mode 1 encoder 面留待下一輪。⑤ **結論：0 真缺陷、src 零變更**
；**329 pass / 2,322,941 expects / 5 檔**（＋1 test file／＋9 tests／＋484 expects）；coverage（lcov 重生）**92.96% line（23,339/25,107，＋2 行）
／96.03% function（1,330/1,385）／files＝38**
（`adminCli.ts` 1,184/1,695＝**69.85% line**，Phase 210 行為探針未觸及互動式 CLI 主流程，維持裁決）；src LOC **36,907**
／test LOC **50,069→50,254**；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（全新臨時實例 ports `24990`-`24995`
／metrics `25000`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`、埠全關、臨時目錄已刪）。
**CI**：commit `4cbf7ec`（7 files／+207−5）→ **CI run 48959505695 success**。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #139 戳、本文件 #139 row／line
5／§H 測試列。**

### 變更 140 — 第六十二輪 Mode 1（CRC-32，reserved）framing encoder 契約閉環（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點（承 #139 誠實註記之下一輪排定）。**新角度＝Mode 1 general frame encoder（`src/crypto/framing.ts` `encodeGeneralFrame` mode=1；
reserved/legacy，CA.exe 相容面）機械窮舉**
——server 本身不送 Mode 1（server TX＝Mode 3；client TX＝Mode 2），encoder 保留但先前零直接驗證。① **wire layout 全釘死**
（7 種 payload 尺寸：**0／1／6／255／256／1024／65,535**＝u16 邊界；seq=43、key=9）：`frame.length === 8 + len`；
byte 0＝`computeLeadByte(CS_LEAD_BASE, seq, key)`；byte 1＝pad byte 原樣回填（default 0 與非零 `0xee` 皆驗）；
byte 2..3＝`(len ^ LEN_MASK_16) & 0xffff` big-endian；cipher＝`xorCbcDecrypt` 逐 byte 還原 payload；trailing
4 B CRC-32 **big-endian**＝`crc32(seq, payload)`。② **boundary**：0xffff OK；**0x10000 → RangeError**（mode 1
與 mode 2 同一 u16 邊界；encoder 先加密後檢查——65,536 B 仍一次性 XOR 後才拋，成本可忽略、非缺陷）。③ **cross-mode consistency**
：Mode 1↔Mode 2 lead／pad／maskedLen／cipher 全同，僅 trailer 不同（4 B CRC-32 vs 1 B CRC-8）。④ **load-bearing**：
`crc32(seq, payload) !== crc32(0, payload)`（非 vacuous）；單 bit payload 翻轉可被 CRC-32 偵測。⑤ **注入式負向控制**：
`dv.setUint32(4 + len, crc32(seq, payload), false)` → `crc32(0, payload)` → Phase 211 **FAIL**（1 fail）→
還原 → **PASS**（330 pass）。⑥ **結論：0 真缺陷、src 零變更**；**新增 Phase 211 守衛**
（`tests/crypto_codec.test.ts` +58 net 行）。**330 pass / 2,323,025 expects / 5 檔**（＋1 test／＋84 expects）；
coverage（lcov 重生）**93.00% line（23,350/25,107，＋11 行）／96.03% function（1,330/1,385）／files＝38**
（`framing.ts` **226/234＝96.58% line**）；src LOC **36,907**／test LOC **50,254→50,312**；e2e **46,687**
（不變）；**實機冒煙 7/7 PASS**（全新臨時實例 ports `25990`-`25995`／metrics `26000`；anon `/metrics` **401**；
Bearer prom 恰 **43** `# TYPE`；DB `0600`、埠全關、臨時目錄已刪）。**CI**：commit `5c2ea53`（7 files／+82−6）→ **CI run 48961098669 success**
。**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #140 戳、
本文件 #140 row／line 5／§H 測試列。**

### 變更 141 — 第六十三輪 Mode 0 Connect frame 契約閉環（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝Mode 0 Connect frame（`encodeConnectFrame`／`tryDecodeConnectFrame`，handshake 首封包）逐 byte 契約機械窮舉**
——完成 framing 家族全模式釘死（Mode 0 #141／Mode 1 #140／Mode 2/3 RX #138）。Wire
format（**無 length mask，RAW u16 big-endian**，與 Mode 1/2 對照）：`[lead, lenHi, lenLo, ...payload]`，
scSeq≠0 時**首 payload byte 經 `sboxEnc(initKey, ·)`**。① **encoder 輸入驗證**：initKey＝−1／16／1.5／NaN → R
angeError；payload 0／0x10000 → RangeError；1／0xffff OK。② **wire layout**（payload {1,5,300 B} × key {0,7,
15} @ scSeq=40）：`frame.length === 3+len`；byte 0＝`computeLeadByte(SC_LEAD_BASE,…)`；byte 1..2＝RAW big-
endian len（**無 mask**——與 Mode 1/2 maskedLen 明確對照）；byte 3＝`sboxEnc(key, payload[0])`；其餘 byte
全文原樣。③ **scSeq=0 特例**：全文無 sbox。④ **decoder**：round-trip（seq 兩 regime）；byte-at-a-
time／n<3+len 皆回 `null`（不 premature）；零長度 → **FramingError**；lead=0x00 → 導出 initKey 167>15 → **FramingError**
。⑤ **sbox 互逆**：key ∈{0,1,7,8,15} × b∈0..255 `sboxDec(k, sboxEnc(k, b)) === b`；key 16／1.5 → RangeError。
⑥ **`ServerFrameCodec.encodeConnect`**：latch（二次呼叫 → `/already encoded/`）；scSeq += `SEQ_STEP`（3）；
sessionKey 換新；下一 S→C Mode 3 lead 以新 key、scSeq+3 導出。⑦ **注入式負向控制**：首 byte sbox
短路（`out[3] = payload[0]!`）→ Phase 212 **FAIL** → 還原 → **PASS**。⑧ **結論：0 真缺陷、src 零變更**；**新增 Phase 212 守衛**
（`tests/crypto_codec.test.ts` +100 net 行）。**331 pass / 2,325,321 expects / 5 檔**（＋1 test／＋2,296
expects）；coverage（lcov 重生）**93.01% line（23,352/25,107，＋2 行）／96.03% function（1,330/1,385）／files＝38**
（`framing.ts` **228/234＝97.44% line**）；src LOC **36,907**／test LOC **50,312→50,412**；e2e **46,687**
（不變）；**實機冒煙 7/7 PASS**（全新臨時實例 ports `26990`-`26995`／metrics `27000`；anon `/metrics` **401**；
Bearer prom 恰 **43** `# TYPE`；DB `0600`、埠全關、臨時目錄已刪）。**CI**：commit `d82e74e`（7 files／+126−6）→
**CI run 48962217304 success**。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #141 戳、本文件 #141 row／line
5／§H 測試列。**

### 變更 142 — 第六十四輪 全庫盤點收尾＋570 地圖 2.5D 全量渲染實測（2026-12-12 本輪）

**背景**：
使用者再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；
竭盡所能把它們全都徹底弄清楚並仔細實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理」）。**新角度＝真正關閉 §C-14／§E-7／§I-3 所列「官方 570 地圖完整渲染未重做」缺口——前輪僅驗證 pack/表結構與 3 張代表圖，
本輪對全部 `Fx:Map/*` 逐一 2.5D 實渲**。**結果（0 失敗、0 缺失）**：以 `renderMapTexturedFromAssets(assetsDir, `Map/${fileName}`, { drawItems: true })`
 遍歷 `export-map-catalog` 570 筆清單——**570/570 渲染成功、`missingSprites` 全空、9,958 次 tile sprite 解析、3,852
 固定道具全部繪製**（與 `mapTotalFixedItems=3,852` 精確一致；含 40/40 唯一固定道具；1,601 空地＋2,251 箱內隱藏）、總耗時 **510.7 s**；`inspect-assets --all-maps`
 重跑 **0 errors／0 warnings**（`allMapsSummary`：570 total／570 crcOk／0 crcFailed／0
 parseFailed／versions `1000`×570／dimensions `15x13`×569＋`49x37`×1（`Square01`）／minSpawns 1／maxSpawns 8）、12 張 `DEFAULT_MAPS` binary
 checks 全數 crcOk；`inspect-assets --deep` 重跑 **0 errors／0 warnings**——**12,351/12,351** outer CRC（576/576 加密）、
mapsFullOk **570**／mapScripts **213/213**／minimaps **570/570**／spritesOk **11,452**（125,857 frames／94,521 atlases）
／Ogg **275/275**（5,514/5,514 頁）／JPEG **25/25**／ObjectTable leaves **4,239/4,239**／live states **8,488/8,886**（2,915 雙層）
／`mapTileLeavesOk` **973/973**／`itemAttrSpritesOk` **105**／固定道具 **40/40**（0 fail）／dropOverrides **61/63**（2 筆原版拼字
 → `mapDropOverridesUnknown`：`Map/Factory90:IItem/ItemBomb`、`Map/mine98:BoxFixedItem`，文件化 DeepQuirks）／PACK0001 **12/12**（46/46
 CRC、36/36 sprite、10/10 ObjectTable、20/20 雙層可播）／5/5 Cx*
.fft／4/4 .ssd／TEXT docs **3/3**
／`xmlInitNation=taiwan`／`fxLangKeys=579`／`clientStringCount=4,920`／`tileInfoCount=1,589`；`crossPackCollisions=1`
（`icon/set_defaulticon`，Fx↔EmoTE 刻意共存）
／`trailingSpaceEntries=5`／`zeroByteEntries=1`（`EmoTE:Wave/Fanfare014`）——皆文件化原版特性。**全庫複核（本輪新角度＝零碼變更之全量資產閉環＋新鮮實跑）**
：① `tsc --noEmit` **0 錯誤**；② `bun test` 新鮮重跑 **331 pass／0 fail／2,325,321 expects／5 檔**（數值不變）；
③ audit.py **17 files／1,143 rows／0 <3-pipe rows／30 local links／0 broken**；④ tracked 檔憑證/TODO/`as any`
複掃維持 **0**；⑤ 實機冒煙 **7/7 PASS**（全新臨時實例 ports `27990`-`27995`／metrics `28000`；UDP `030002b3`、
4×TCP ver=34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、`/health` 200；SIGTERM 乾淨停機、DB `0600`、
臨時 DB 已刪）；⑥ `export-map-catalog` **570/570**；⑦ README 快速開始殘留 `#130` 舊值（313 pass）**已更正為 #142/#141 現行口徑（331 pass／2,325,321 expects／5
 檔）**
。**本輪 0 src／0 test 變更**——§C-14 缺口實測關閉；剩餘未完成項全數為環境性或設計性（見 §C/§I）。**未完成（環境限制，無法宣稱）**
：Windows 實機 CA.exe E2E、官方 SSO／金流、Docker daemon（`which docker` → command not found）、
官方營運資料／`.ssd` 簽章、GameGuard——與 §I 相同。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #142 戳、`packets/10` 570 地圖
bullet 補 #142 實測、本文件 #142 row／§C-14／§E-7／§I-3／行 5／§H 測試列。**

### 變更 143 — 第六十五輪 供應鏈／build／env 閉環機械複核（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝供應鏈與 build/env 閉環的全機械複核**（前輪皆聚焦
crypto/asset/opcode/framing，本輪轉向「誰能進 build、lock 是否可重現、env 是否全消費、文件是否全對應」）。**結果（0 缺陷）**
：① **CI 釘選 SHA 活體複驗**：`gh api repos/actions/checkout/commits/11d5960a326750d5838078e36cf38b85af677262` →
上游真實 commit（`backport fixes to releases-v4 (#2524)`，2026-07-16，v4 線）
；`gh api repos/oven-sh/setup-bun/commits/0c5077e51419868618aeaa5fe8019c62421857d6`
→ `release: v2.2.0 (#177)`（2026-03-14）——皆存在且與 ci.yml 一致（含 `persist-credentials: false`
／`permissions: contents: read`／SHA+tag 註解雙軌）。② **lock 可重現性**：`bun.lock` **28/28** packages 全帶
sha512 integrity、0 非本預期 registry 字串；乾淨目錄（僅 package.json＋bun.lock）`bun install --frozen-lockfile`
成功（8 packages）；`bun audit` **0 vulnerabilities（28 packages）**；唯一 runtime
dependency＝`iconv-lite ^0.7.3`（無 postinstall 腳本依賴面）。③ **env 雙向閉環**：`.env.example` **52 keys 全數被 src 消費**
（0 死鍵、0 未記載）；docker-compose 51 keys 全 consumed、全部對應 config/src（24 個刻意不入 Dockerfile ENV
＝「留空不覆蓋 JSON config」設計，compose 註解明記）；Dockerfile 全部 ENV ⊆ src 消費面；docs
目錄／README／Dockerfile／compose／ci.yml／.env.example 之 `BNB_[A-Z0-9_]+` token 聯集 ↔ src token
雙向差集僅含文件化例外（`BNB_PHASE202_FAKE_KNOB_SENTINEL` 測試 sentinel；`BNB_ANIM_TICK_MS`
／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` TS 常數——inventory 行 170 已文件化）。④ Dockerfile HEALTHCHECK
探針請求 `[3,0,5,0xa6]`＝`LOGIN_PROBE_REQUEST`、回應驗證 `030002b3`
＝`LOGIN_PROBE_RESPONSE`（`src/net/udp.ts`）——**位元組級一致**；compose 埠映射（3838-3842/tcp、3839/3850 udp）
與 Dockerfile EXPOSE 一致；`.dockerignore` 排除 node_modules/tests/data/*.db/.env*。⑤ `git ls-files`
敏感檔掃描：0（`server/.env.example` 為唯一 `.env*`＝官方範本）；憑證樣式（AKIA/ghp_/BEGIN PRIVATE KEY
/xox\*/api_key:=）0 真命中（僅 docs 自指陳述與測試 fixture）；TODO/FIXME/as any/@ts-ignore/@ts-expect-error
全 0。⑥ **git fsck --full exit 0**（dangling blobs＝歷史文件迭代殘留，無憑證）。⑦ **全新實跑**：`tsc --noEmit` **0 錯誤**
；`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**；`check-config config.example.json` **Config OK**
（fxAssets 12/12）；audit.py **17 files／1,144 rows／0 broken**。⑧ **實機冒煙 7/7 PASS**（全新臨時實例 ports `28990`-
`28995`／metrics `29000`；UDP `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）、channel/shop/square
ver=0/34、anon `/metrics` **401**、Bearer `/metrics?format=prom` 恰 **43** `# TYPE`、`/health` 200（36 B）、DB `0600`
；SIGTERM 乾淨停機；臨時 DB 已刪）。**0 src／0 test 變更**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.
exe E2E／官方 SSO／金流／Docker daemon（`which docker` → command not found——HEALTHCHECK 邏輯經文件與常數對帳，**未經 daemon 實跑**
）／官方營運資料／GameGuard——與 §I 相同。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #143 戳、本文件 #143 row／行 5／§H
測試列。**

### 變更 144 — 第六十六輪 倉庫衛生／分支全量對帳／二進位資產完整性閉環（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝倉庫衛生與分支累計對帳**（前輪聚焦供應鏈／crypto／asset render，
本輪轉向「樹內有什麼、二進位資產是否完整、分支累計變了什麼、.git 是否健康」）。**結果（0 缺陷）**：① **CA.exe.c 機械複核**
：**796,228 行**（wc -l）／**32,625** 個 `//----- (` marker（grep -c）——與 `00_INDEX`／FINAL_AUDIT_REPORT
口徑完全一致；`CA.exe` **5,244,882 B**、`EmoTE.idd` **86,922,520 B**、`CharTE.idd` 58,602,212 B、`Fx.idd.zip`
55,842,724 B、`CxUni*.fft` 2,949,107 B×4、`d3dx9_30.dll` 2,388,176 B——全部吻合文件。② **可重現 build
 實測**：`bun run make-multisvr -- --host 127.0.0.1 --port 3838 --out /tmp/../multisvr.test.ssd`
→ 25 B、md5 **`4e1c25676a29b336c8c0bbf9ee9a9d76`**——與追蹤檔 `server/data/multisvr.local.ssd` **逐位元組一致**
（Dockerfile 建置期同指令同預期）。③ **行尾／編碼衛生**：`git ls-files --eol` — 75 text files 全 `i/lf w/lf`、
33 binary `i/-text w/-text`、**0 CRLF**；`.gitattributes` 二進位資產＋LF 雙軌治理完整。④ **分支累計**：`master...HEAD` **127 commits／65
 files／+6,890−635**
；副檔名分佈 37 ts／17 md／2 yml／1 sql／Dockerfile／bun.lock／config.example.json；**0 二進位／PNG／DB 工件入庫**。
⑤ **.git 健康**：106 MB（pack 92.19 MiB）；`git count-objects` garbage 0；dangling
blobs＝歷史文件迭代殘留（#111/#88 已記錄，無憑證）。⑥ **工作樹無散落工件**：`git status --ignored` 僅 `server/coverage/`
（1.1 M）＋`server/node_modules/`（47 M）兩個 gitignored 目錄；#142 之 570 張地圖渲染未落入樹內；`server/data/`
僅 `multisvr.local.ssd`（25 B，追蹤）；/tmp 內本輪暫存已清除。⑦ **全新實跑**：`tsc` **0 錯誤**；`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**
；audit.py **17 files／1,145 rows／0 broken links**。⑧ **實機冒煙 7/7 PASS**（全新臨時實例 ports `29990`-`29995`
／metrics `30000`；UDP `030002b3`；4×TCP ver=34（login ssdSync `[192,2,1,51]`）／channel/shop/square
ver=0/34；`/health` 200（36 B）；`/metrics?format=prom` 恰 **43** `# TYPE`；anon `/metrics` **401**；SIGTERM
乾淨停機；DB `0600`；臨時 DB 已刪）。**0 src／0 test 變更**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.
exe E2E／官方 SSO／金流／Docker daemon／官方營運資料／GameGuard——與 §I 相同。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #144 戳、本文件 #144 row／行 5／§H
測試列。**

### 變更 145 — 第六十七輪 README env 表↔src DEFAULT_* 三方核對＋docs § 交叉引用機械對帳（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝文件內部一致性**（README env
表之每個預設值是否等於程式碼實際預設、docs 內部 `§` 交叉引用是否全部可解析）。**結果（0 缺陷、0 src／0 test 變更）**：
① **README env 表逐值核對**：`server/README.md` env 表 **51 rows**（`BNB_PUBLIC_IP` 列兼記 `BNB_PUBLIC_HOST`
legacy alias＝52 keys，與 `.env.example` 52 keys 一致）——每 row 預設值與 `src/config.ts`
／`DEFAULT_ECONOMY_CONFIG` 實際預設**51/51 一致，0 漂移**（38 條可正則抽取者機械核對：PORT／IDLE_TIMEOUT_MS `0`
／MATCH_*／MAX_CONNECTIONS `2048`／ARGON2 `4096`/`1`／ECONOMY
 全欄（`expRate 1`／`lucciRate 1`／`expPerLevel 1_000`／`matchTimeLimitSec 180`／`gachaCashPrice 50`／`qmarkLucciReward 500`／`lucciBrickReward 10`／`marketListingDays 3`／`marketTaxBps 0`／`giftExpireDays 0`／uncataloged
 三欄 `500/30/100`）等；13 條難抽者逐一人工對源碼行確認：`BNB_BIND_HOST` `"0.0.0.0"`（L1322）／`BNB_PUBLIC_IP` `"127.0.0.1"`（L703-708）
／`BNB_LOGIN_UDP_PORT`＝`loginPort+1`（L1326）／`BNB_CHANNEL_PORT` `3840`（L687）／`BNB_SQUARE_PORT` `3842`（L694）
／`BNB_DB_PATH` `data/bnb_tw34.db`（L1366）／`BNB_ASSETS_DIR` `..`（L1367）／`BNB_CONFIG_FILE`／`BNB_CHARGE_URL`／`BNB_METRICS_TOKEN`
 皆 `""`（L670／L1516／L1500）／`BNB_LOG_FORMAT` `"text"`（L463/516）／`BNB_METRICS_PORT` `-1`（L1336）／`BNB_METRICS_HOST` `127.0.0.1`（L1340）
／`BNB_MOTD` 歡迎字串（L1519）。② **`.env.example` ↔ README**：dev 預設全一致（含 `BNB_MIN_PASSWORD_LEN=1`／`BNB_ARGON2_*=4096/1`
／`BNB_IDLE_TIMEOUT_MS=0`／`BNB_MAINTENANCE_INTERVAL_MS=0`）；**Dockerfile 之 production 覆蓋全部為文件化刻意覆蓋**
（README 以 `(false in Docker)`／`(8 in Docker)` 等逐 row 標注，compose `BNB_MIN_PASSWORD_LEN: ${…:-8}` 對齊）。
③ **docs 內部 § 交叉引用全掃**：16
個唯一編號引用（`§C-2`／`§C-3`／`§C-8`／`§C-14`／`§E-5`／`§E-7`／`§F-1`／`§F-3`／`§F-14`／`§F-15`／`§F-16`／`§G-30`
／`§G-40`／`§I-2`／`§I-3`／`§I-7`）——目標（§C/§E 表 row、§F 子節、§G row 30/40、§I 項 2/3/7）**全部存在、0 斷鏈**；
unnumbered `§A`–`§I` 章節全存在（本文件 `## A.`–`## I.`）。④ **Docker daemon 再確認**：`which docker` →
command not found（§I 維持，HEALTHCHECK 未經 daemon 實跑——**不宣稱**）。⑤ **全新實跑**：`tsc --noEmit` **0 錯誤**；
`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**；`check-config config.example.json` **Config OK**
（fxAssets 12/12）；audit.py **17 files／1,146 rows／0 broken links**。⑥ **實機冒煙 7/7 PASS**（全新臨時實例
ports `30990`-`30995`／metrics `31000`；UDP `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）、
channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、`/health` 200（36 B）；SIGTERM
乾淨停機；DB `0600`；臨時 DB 已刪）。**0 src／0 test 變更**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.
exe E2E／官方 SSO／金流／Docker daemon／官方營運資料／GameGuard——與 §I 相同。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #145 戳、本文件 #145 row／行 5／§H
測試列。**

### 變更 146 — 第六十八輪 DB schema↔查詢↔索引覆蓋盤點（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝DB 查詢↔索引覆蓋面機械盤點**（EXPLAIN QUERY PLAN 實測，
非字面對帳）。**發現與處理**：① **1 項真缺失（已修）**：`guilds.master_id` 為 schema 中唯一無 leftmost 覆蓋之 FK
欄（17 FK 中 16 條 CASCADE 由 Phase 195 守衛保證 leftmost 覆蓋；`master_id` 為 NO ACTION 非 CASCADE——`#121`
之「不適用 CASCADE 守衛」裁定**維持**）；`deleteAccount` 預檢 `SELECT id, name FROM guilds WHERE master_id = ? LIMIT 1`
對每個擁有角色各執行一次，實測 `EXPLAIN QUERY PLAN`＝`SCAN guilds`（全表掃描）——`schema.sql` 新增 **`idx_guilds_master_id`**
（file-level `CREATE INDEX IF NOT EXISTS`；`master_id` 為 guilds 原始欄位，fresh／legacy DB 每次啟動皆建；非 CASCADE
守衛面，補應用查詢面）。修復後 `EXPLAIN`＝`SEARCH guilds USING INDEX idx_guilds_master_id (master_id=?)`。② **EXPLAIN QUERY PLAN 全量覆核（fresh
 in-memory DB）**
：hot path 全走索引——reclaim-expired
掃帚（`status = 0 AND (expires_at <= ? OR item_expire_ms …)`，`id > lastId` 分頁）→`idx_market_listings_status_expires`
（status=0 前綴即活躍子集，TEMP B-TREE ORDER BY 可接受）；market 列表（含 `item_expire_ms` OR 分支、main/sub
cat、keyword/itemId 分頁）→同上；seller-active（`status = 1 OR …`）→`idx_market_listings_seller_status`；
equipped inventory→`idx_inventory_char_id`（equip_slot／expire_ms 為列內殘差過濾）；unequipped-by-
item／item_id IN 掃帚（`json_each(?)` 綁參）→`idx_inventory_char_item`；guild rank（點對點比對 points）→`idx_guilds_points`
covering；leaderboard→同上 SCAN；member-count→`idx_characters_guild_id` covering；
couples（`char_a_id = ? OR char_b_id = ?`）→MULTI-INDEX OR（UNIQUE autoindex ×2）；
memos／gifts／basket_items／guild_posts／guild_requests（autoindex）／quests（UNIQUE autoindex）
／macros（UNIQUE autoindex）／accounts／coupon_redemptions——全 leftmost；`idx_inventory_expire`（inventory.
expire_ms）供過期維護清掃。③ **FK 17 欄 leftmost 覆蓋 17/17**。④ **連帶修正**：`tests/protocol_inventory.test.ts` P
hase 192 註解改寫＋file-level `CREATE INDEX` 斷言 19→**20**；`tests/e2e_server.test.ts` Phase
46（`verifyLogin` 段註解「14 total」→ 22／`idxNames.size` 21→**22**）、Phase 71（legacy fresh-migration `idx_%`
21→**22**）；`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` SQLite
口徑同步（**18 表／20 個 file-level 索引／22 個執行期索引**）。⑤ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**
；`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**（expects 不變）；fresh DB **22** `idx_*`／`integrity_check=ok`／`fk_check`
 空／`schema_version=3`（含 `equip_slot_v2`）；legacy Phase-0 `reports` 形狀 DB 開機正常：**21** `idx_*`
（`idx_reports_reporter_id` 正確跳過、`idx_guilds_master_id` 正確建立）、`schema_version=3`；實機冒煙 **7/7 PASS**
（ports `31990`-`31995`／metrics `32000`；UDP `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）、
channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、DB `0600`；SIGTERM
乾淨停機、埠全關閉、臨時 DB 已刪）；audit.py **17 files／1,147 rows／0 broken**。**真變更＝`schema.sql` +1 索引（+6 行含註解）＋test 斷言 3 處更名＋docs；零 src TS 邏輯變更、
零協定變更、零行為變更**
。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實跑、
官方營運資料／GameGuard——與 §I 相同。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #146 戳、本文件 #146 row／行 5／§H
測試列。**CI**：commit `22a8b31`（9 files／+37−12）→ **CI run 48969531018 success**。**

### 變更 147 — 第六十九輪 DA:0 行枚舉分類＋覆蓋率補測＋docs 重組（2026-12-12 本輪）

**背景**：使用者指示枚舉分類全部 lcov `DA:0` 行、可測可修者補齊，再 docs→audit→commit→CI→回填；
後續追加「仔細整理各 md，使用更乾淨更易讀的方式來寫 server，完畢後再確認是否真的完整且無誤無疑慮並做整理」。**新角度＝lcov `DA:0` 行機械枚舉分類＋零件測試補齊＋文件重組**
。**發現與處理**：① 基線 **1,476 行／21 檔** → 逐一分類（可直測的守衛條款／僅子程序可觸及的 `import.meta.main` CLI
區／需真實客戶端資產與 socket 的協議行／經分析不可達之防禦臂）。② 可測者全數補齊：**新增 7 個測試檔＋e2e 追加 3 組**——
Phase 213（`e2e_server.test.ts`：C→S 74 lobby refresh 無回應、C→S 97 隊伍聊天僅同隊收、C→S 106 伺服器時間、C→S
324 market-leave 重設 stage）、Phase 214（guild-mark 購買：無公會拒 status 1 不扣款；master 購買同事務更新 `guilds.mark`
）、Phase 215（`admin_cli_assets.test.ts` 13 例）、Phase 216（`admin_cli_maintenance.test.ts` 7 例）、Phase
217（`defensive_branches.test.ts` 41 例：codec/framing/net/logger/config/catalogs/externalConfig/database
guard clauses＋channelIdentity guard）、Phase 218（e2e：shop 服務公開聊天僅 echo 給發送者）、Phase
219（`sprite_png.test.ts` 10 例：minimap/parseSpriteV2/slice/sheet/PNG/APNG 邊界）、Phase
220（`smoke_probe.test.ts` 9 例：HTTP cap/CLI parse/resolveProbeHost/formatSmokeReport）、Phase
221（`make_multisvr.test.ts` 8 例：SSD round-trip＋CLI 錯誤分支）、Phase 222（sprite_png 追加 9 例：BGR
24/RGB565 RLE truncated/invalid-tag/row-overflow/literal/skip/trailing＋sheet 超限／APNG/OGG/align 守衛）、P
hase 223（smoke probe 追加 2 例：null-body cap＋dead-port `runSmokeProbe` 容錯）、Phase
224（defensive_branches 追加：`pickWeightedShopItem` corrupt-pool fall-through）、Phase
225（`session_guards.test.ts` 4 例：send 超限靜默丟棄／flushPending 已關閉／socket 寫擲錯→close／`socket.end`
擲錯 close race）。③ **lcov `DA:0`：1,476 → 1,395 行／20 檔**（`spritePng.ts` 72→10、`net/session.ts` 8→0
已自清單移除、`catalogs.ts` 2→1、`smokeProbe.ts` 57→47）；`makeMultisvr.ts` 36 行全為 `import.meta.main` CLI
區（僅子程序可觸及，不計入）；`adminCli.ts` 377／`packSubformats.ts` 261／`packArchive.ts` 131／`login.ts`
98／`server.ts` 74／`game.ts` 73／`social.ts` 70／`room.ts` 40／`udp.ts` 37／`common.ts` 34／`shop.ts`
34／`router.ts` 20／`square.ts` 16／`world.ts` 15／`database.ts` 11／`lobby.ts` 10／`spritePng.ts` 餘
10（alpha-blend 部分與 layered 零幀——經分析為不可達之防禦臂）——留待後續輪次。④ **docs 重組**：根 `README.md`
改寫為現況導覽（現行值＋連結）；`server/README.md` 新增目錄導覽＋Verification status 段、移除測試歷史
megastat 行；`docs/EXHAUSTIVE_INVENTORY.md` 新增閱讀指引＋目錄＋文件維護紀錄、長行 CJK 句界重排（內容逐 byte
保留）；`FINAL_AUDIT_REPORT.md` 戳記重排；`docs/SERVER_AUDIT.md` 新增結構說明＋#147 段；`packets/09` 新增 #
147 戳。⑤ `tsc --noEmit` **0 錯誤**；`bun test` 全新重跑 **438 pass／0 fail／2,325,895 expects／12 檔**；
coverage（lcov 重生）**94.44% line（23,712/25,107）／97.19% function（1,349/1,388）／files＝38**；src LOC **36,907**
（39 檔）不變；test LOC **50,413→52,058**。**零 src 變更、零協定變更、零行為變更**。**實機冒煙 7/7 PASS**
（ports `33990`-`33995`／metrics `33996`）；**CI**：commit `bbb3a84`＋`7e3191a` → **CI run 48979481094 success**
（`#147`，head `7e3191a`）

### 變更 148 — 第七十輪 全庫未知／疑慮／硬編碼／缺失未實作總查（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點。**新角度＝機械式全庫掃描＋逐檔人工分類**（119 個裸字串呼叫點／`parseInt`
radix／`Number()` 守衛／LIKE wildcard／動態 RegExp／`as any`／`@ts-ignore`／`Math.random`／TODO／logger
繞過／metrics 暴露面／inventory add-path 上限）。**發現與處理**：① **效能缺陷（2 項）**：`WorldState.getMetricsSnapshot()`
／`sendChannelUserCounts()` 原對每個 advertised channel 迭代一次全 sessions 表（`countChannelUsers`），Square
頻道再加 `countSquarePlayers()`——新增 `tallyChannelUsers()` 單次 O(sessions) 聚合（`Map<channelId, players>`，
謂詞 `!closed && service==="channel" && isAuthenticated && channelId>0`，成員不變）、三處全部改用；1024 chan
× 2048 sess worst-case 自 ~2M 次謂詞降至 1 次掃描。`countChannelUsers()` 保留為相容包裝（回傳 `tallyChannelUsers().get(id) ?? 0`
）。② **logger 繞過（5 項）**：`net/udp.ts` 4
處（`udp_probe_socket_error`／`udp_probe_sweep_error`／`udp_relay_socket_error`／`udp_relay_sweep_error`）`console.warn(JSON.stringify(...))`
改經 shared `createLogger`（world-less 路徑，`BNB_LOG_FORMAT` 現讀現用、控制字元消毒）；`config.ts` `warnConfig`
手刻 JSON（無控制字元消毒／circular 保護）改經 `createLogger(...).warn(...)`（fresh logger per call，`Phase 93`
測試行為不變）；`server.ts` `log.info("Loaded authoritative map tile grids")` → event `map_tile_grids_loaded`
（snake_case 一致性）。③ **防禦縱深輸入消毒（3 項）**：`room.ts` `tryReadPasswordJoin` 密碼未 strip——create
側於 `slice(0, MAX_ROOM_PASSWORD_LEN)` 前已 `stripControlChars`，join 側含控制字元者永不可達——改為與 create
同一正規化；`market.ts` `rawKeyword`／`social.ts` ×2 guild search keyword 逐字原樣進 SQL（`LIKE ?`
安全但使用者可見控制字元會進日誌／guild list）——改用共享 `stripControlChars`；`shop.ts` coupon code
含控制字元**直接回 `NotFound(6)`**（不 strip-then-match，避免 `"abc\x00def"` 兌換到 coupon `"abcdef"`）。④ **新增共享 helper（`util/text.ts`）**
：`stripControlChars(s)`（去 C0/DEL，保留可列印＋CJK）／`containsControlChars(s)`（REJECT 用）；Phase 226
守衛釘死二者語意（CJK 不在剥離集）。⑤ **新增測試（`tests/defensive_branches.test.ts` Phase 226 ×4）**：`tallyChannelUsers`
謂詞×2（closed／login／shop／square／未認證／channelId<=0／多人 2P 計數／跨頻道聚合）、`stripControlChars`
（CJK 保留）、`containsControlChars`。**零協定變更、零行為變更（除 3 處控制字元邊界本為 fail-closed／不可達）**。
**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **442 pass／0 fail／2,325,908 expects／12 檔**；
coverage（lcov 重生）**94.43% line（23,722/25,120）／97.13% function（1,352/1,392）／files＝38**（LF 25,107→
25,120／LH 23,712→23,722；DA:0 **1,395 → 1,398 行／20 檔**——+3＝`udp.ts` world-less socket-error/sweep
防禦臂）；src LOC **36,958**（39 檔；11 files／+131−31，見 `git show --stat 93b4d43`）／test LOC **52,058→52,107**。
**實機冒煙 7/7 PASS**（全新臨時實例 ports `34990`-`34995`／metrics `34996`：UDP `030002b3`、4×TCP
ver=34（login ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`
、`/health` 200（36 B）；SIGTERM 乾淨停機、埠全關、臨時 DB `0600` 已刪）。**CI**：commit `93b4d43`（feat，11
files／+131−31）→ **CI run 48984353975 success**；docs commit `2abb1b9` → **CI run 48986487294 success**。**文件同步**
：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #148 戳、本文件 #148
row／閱讀指引／文件維護紀錄／§H 測試列／§I-2、`AUDIT_LOG.md` §A／§B／§C／現行值速覽、`FINAL_AUDIT_REPORT.md`
頂部戳記** **

### 變更 149 — 第七十一輪 殘留待辦收尾：TW34 客戶端名稱 code point＋CP950 可編碼性（2026-12-12 本輪）

**背景**：使用者要求接續 `#148` 紀錄中列為「殘留待辦」之項目逐項查清。**新角度＝逐項源碼級佐證（修正或出示守衛證明）＋ inline strip 呼叫點統一與否裁決**
。**發現與處理**：① **已修（13 站）：TW34 客戶端暱稱／公會名驗證 UTF-16 → Unicode code point 計數＋CP950 可編碼性拒絕**
——非 BMP 字元（emoji／擴展 B 區）先前以 2 code units 計灌水通過 24 限制，且無法 CP950 編碼之名稱靜默退化為 `0x3F`
回顯（兩個不同 emoji 名顯示為同一串 `????`）。新增 `codePointLength()`（`util/text.ts`，`for…of` 迭代 code
point、不配置陣列），一律加 `hasUnencodableCp950()` 拒絕（`cp950.ts` 既有 helper 串入所有邊界）：`login.ts`
auto-register eligibility（`c.username`）／`handleCheckDuplicate`（C→S 3）／TW Beanfun `n1`、`n2`
／`handleRegister`（id）／`handleExtCheckDuplicate`（C→S 34）／`handleExtRegister`（C→S 35）、`shop.ts handleRenameCharacter`
（`newName`，24 字面量改 `TW34_NAME_MAX`）、`database.ts renameCharacter` backstop（handler／adminCli 共用，
24 字面量改 `TW34_NAME_MAX`）、`adminCli.ts rename-char`（錯誤訊息改「CP950 printable characters」）、`social.ts handleGuildCheckName`
（C→S 349）／`handleGuildCreate`（C→S 342）。合法 BMP 中文名行為完全不變。② **已查證安全、零變更（出示守衛證明）**：
`shop.ts` resell `Number(rawPayoutBig)`（前有 `rawPayoutBig > BigInt(MAX_U32)` 拒絕，值 ≤2^32−1 ≪2^53）、`adminCli.ts requireInt`
（`/^[+-]?\d+$/`＋`Number.isSafeInteger`）、`util/net.ts` IPv4 octet `Number()`（≤3 位 regex `^(?:0|[1-9]\d{0,2})$`
＋0..255 夾取）、`common.ts` `/ban` 小時數 `Number()`（`/^\d+$/`＋`Math.max(1,…)`＋`Math.min(24*365*10,…)`
雙夾取）、gift／coupon／market `maxInventoryItems` **已全數傳入**
（`claimGift`／`redeemCoupon`／`buyMarketListing` 皆傳 `world.config.economy.maxInventoryItems`；
purchase／coupon／gacha／trade settle `room.ts:2078` transaction 內 re-verify＋throw 回滾／GM `/give` `common.ts:865`
前置計數預檢；gift 入箱由 `tryAddGift`／`maxUnclaimedGiftsPerChar` 把關，入箱 ≠ 背包；market reclaim／cancel
give-back 刻意不擋、不得毀玩家物品）。③ **inline strip 呼叫點統一與否——裁決：維持現狀**
（`replace(/[\x00-\x1f\x7f]/g,"")` 與 `stripControlChars` 語義逐 byte 相同；inline 站幾乎全數緊接 `.trim()`
／`.slice()`／`filterChat()` 鏈（login id/pwd、room title/password、`common.ts` `/ban` reason、custom title、
guild notice/intro/tag 等）；機械替換零行為差異、僅引入 119+ 處 churn 與 review 面；`stripControlChars`
保留供新程式碼與 market／guild search／coupon 拒絕路徑；未強制、未排程統一）。④ **新增 Phase 227 守衛**
（`tests/defensive_branches.test.ts` +3 例：`codePointLength` 三計數、`TW34_NAME_MAX` 邊界（24 emoji＝48 UTF-
16 units 恰上限／25 越界）、`hasUnencodableCp950` CJK・fullwidth
可編碼／emoji・簡體不可編碼＋`containsControlChars` 鄰接）。**零協定變更、零行為變更（除拒絕不可編碼名稱之 fail-closed 收緊）**
。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **445 pass／0 fail／2,325,920 expects／12 檔**
（＋3 test／＋12 expects）；coverage（lcov 重生）**94.44% line（23,740/25,138）／97.13% function（1,353/1,393）／files＝38**
（新增 18 行全數覆蓋；LF 25,120→25,138／LH 23,722→23,740；DA:0 **1,398 行／20 檔**不變）；src LOC **36,983**
（+25；7 files／+72−22，見 `git show --stat d2bf7ff`）／test LOC **52,107→52,132**。**實機冒煙 7/7 PASS**
（全新臨時實例 ports `35990`-`35994`／metrics `35996`：UDP `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）、
channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、`/health` 200（36 B）；SIGTERM
乾淨停機、埠全關、臨時 DB `0600` 已刪）。**CI**：commit `d2bf7ff`（feat，7 files／+72−22）→ **CI run 48987466653 success**
。**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #149 戳、
本文件 #149 row／閱讀指引／文件維護紀錄／§H 測試列／§I-2、`AUDIT_LOG.md` §A／§B／§C／現行值速覽、`FINAL_AUDIT_REPORT.md`
頂部戳記** **

### 變更 150 — 第七十二輪 靜默丟包可觀測性：S→C 超載封包 hook＋`bnb_oversized_packets_dropped_total`（2026-12-12 本輪）

**背景**：使用者再次指示同題盤點（「未知／疑慮／硬編碼／缺失未實作」全量清點＋竭盡實作＋完工後覆核）。**新角度＝全庫 `catch { … }` 靜默吞錯逐點分類（約 130 處）＋同類缺口閉環——凡曾靜默丟棄真實工作的路徑補
 metric／log。** **發現與處理**
：① **已修（S→C 超載封包靜默丟棄）**：`ClientSession.send()`（`net/session.ts`）序列化後 payload > `MAX_RX_PACKET_LEN`
（131,070 B；CA.exe RX cap；Mode-3 17-bit framing 上限）時，`encodeServerPacket()` 擲 `FramingError`；原先 `catch { return; }` **完全靜默**
——新增可選 hook **`onOversizedPacketDropped(bytes: number): void`**，hook 例外皆吞掉（hook 丟錯不得拖垮
session）；`server.ts` TCP connect 建立 session 時註冊：`world.metrics.oversizedPacketsDropped++`＋warn
log（`net.packet_too_large_dropped`，含 service／sessionId／bytes）；`state/world.ts` `WorldMetrics` 新增 `oversizedPacketsDropped`
（init `0`）＋prom **`# TYPE bnb_oversized_packets_dropped_total counter`**
／**`bnb_oversized_packets_dropped_total …`**——現行 prom 恰 **44** `# TYPE`（11 gauge／33 counter）。② **同類缺口複掃 0 命中**
：約 130 個 `catch` 逐點覆核——其餘皆 close-race（socket `end()` 擲錯→close 忽略）、best-effort
rollback（1P/2P Beanfun）、bool 旗標窄化（`ok`/`parsed`/`renameOk`，呼叫點隨即判斷）、shutdown teardown
secondary failure／ignore close race——全有界且預期。③ **既有超載防線複核（零變更）**：`login.ts sendItemCatalog`
（`floor((131,070−256)／players)` budget）／`social.ts` 公會成員列表（`MAX_RX_PACKET_LEN−512`）
／公會申請列表（`−256`＋`reqs.length≥200`）／`handlers/square.ts`（`MAX_SQUARE_PLAYER_SLOTS`）——巨大 S→C
路徑本來就不該超載；超載分支自此有計數有日誌，僅作最後防線時可被告警發現。④ **新增 Phase 228 守衛**
（`tests/defensive_branches.test.ts` +3 例：140,000 B payload 恰觸發 hook 一次且 `socket.write` 從不呼叫；
正常小封包 `PacketWriter.withOpcode(3).u8(1)` 不觸發 hook；hook 自身丟錯（`throw new Error("hook exploded")`）
不得帶倒 `session.send()`）。e2e／protocol_inventory prom 斷言同步 **32→33 `_total counter`**
／**43→44 `# TYPE`**。**零協定變更、零行為變更（除 metrics 多一列）**。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**
；`bun test` **448 pass／0 fail／2,325,929 expects／12 檔**；coverage（lcov 重生）**94.42% line（23,748/25,152）／97.06% function（1,353/1,394）
／files＝38**
（+6 未覆蓋行皆為 `server.ts` 新增之 hook 註冊段，測試環境不可達；LF 25,138→25,152／LH 23,740→23,748；DA:0 **1,398→1,404 行／20 檔**
）；src LOC **36,983→37,010**（+27；6 files／+98−8，見 `git diff --stat`）／test LOC **52,132→52,195**；e2e **46,867**
不變。**實機冒煙 7/7 PASS**（全新臨時實例 ports `36000`-`36004`／metrics `36006`：UDP `030002b3`、4×TCP
ver=34（login ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **44** `# TYPE`
（含 `bnb_oversized_packets_dropped_total`）、`/health` 200（36 B）；SIGTERM 乾淨停機、埠全關、臨時 DB `0600`
已刪）。**CI**：commit `772668d`（feat，13 files／+201−66）→ **CI run 48991402500 success**。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #150 戳、本文件 #150
row／閱讀指引／文件維護紀錄／§H 測試列、`AUDIT_LOG.md` §A／§B／§C／現行值速覽。**

### 變更 151 — 第七十三輪 殘留疑慮裁定：13 項逐一源碼佐證、零變更（2026-12-12 本輪）

**背景**：使用者要求接續 `#150` 清單中列為「仍有疑慮／尚未裁定」之項目，逐項徹底弄清。**本輪＝裁定輪：13/13 全部搬源碼佐證為「非缺陷／刻意設計／已守衛」，0 src／0 test 變更。** **裁定明細**
：① **`PacketWriter.str()/encStr()` >0x7fff → `u16(0)`**（`codec/packet.ts:203-228`；e2e Phase 163：`custom_title=稱*16384` 之
 Square 328 snapshot——209 位玩家 `title` 全 `""`、frame ≤ `MAX_RX_PACKET_LEN`、`remaining===0`；`defensive_branches.test.ts`
 Phase 217：`encStr("a".repeat(33_000))` → `[0x00,0x00]`；`crypto_codec.test.ts` Phase 208：全 1,114,112 code points CP950 encode
 totality／≤2 B／round-trip）——u16 length 線協定無法表示超界，靜默退化不 corrupt frame，**非缺陷**。② **`systemTime()` 非法年份（<0／>9999）
歸零**（`packet.ts:244`：SYSTEMTIME year＝u16、writer/reader 對稱、與 `!date` 分支同 fail-closed），**非缺陷**。③ **`PacketReader.offset`
 setter／`seek()` 夾值**（`packet.ts:291-306`；呼叫點 `game.ts:1286`／`login.ts:676`／`shop.ts:1202` 皆 `r.offset = start` 回放在界位置；`check()`
 仍拒越界讀），**非缺陷**。④ **`nextSessionId` 不封頂**（`net/session.ts:47`；僅 log／metrics 欄位——全庫 grep 僅 router.ts／server.ts 結構化日誌——永不序列化
 u32；2^53 不可達），**非缺陷**。⑤ **`channelType=43`**（`config.ts:1549`；CA.exe `sub_62136D` 43..71＝10-slot
 ladder/team；`isTenSlotChannel(43)===true`），**刻意值**。⑥ **`u32(Date.now())`**（`common.ts:596` C→S 106→S→C 18／`square.ts:204`
 S→C 327：線協定 u32、`>>> 0`、2106 wrap 已註記），**協定要求**。⑦ **LIMIT／`setInterval` unref**：51 個 SELECT 字面量機械核對——點查（`WHERE id/uid/… = ?`）
／`COUNT(*)`
／schema_meta 單值列／`LIMIT ?`（market/guild/coupon/memo/…）皆不需再 LIMIT；`pruneExpiredInventoryDetailed`
之 `SELECT DISTINCT char_id … expire_ms <= ?` 上限＝角色總數（維護路徑、系統標記、非攻擊者可控）；5 處 `setInterval`
（server orphan/idle/maintenance、udp probe/relay sweep）全 `unref`，shutdown `clearInterval`，**無需變更**。
⑧ **`externalConfig.ts` ALLOWED_*↔型閉合**：13 個 Set 共 **192 鍵**（18/34/40/19/34/9/14/12/4/9/2/2/5）——逐鍵驗證：每鍵皆有解析（readOpt*
／具名驗證／dotted access；`$schema`/`_comment`＝刻意接受不解析之 metadata），反向 0 漏；跨 Set 同名鍵皆
context 隔離，**閉合**。⑨ **catalogs 加權池／套件展開**：`pickWeightedShopItem`（CSPRNG `randomInt`；per-
entry 1..1e6、total ≤ 2^48−1、≤256 項、duplicate itemId 拒絕、package wrapper 禁入池、fallback uniform 排除
package）；`expandPackageItems`（`active` set cycle 偵測＋`MAX_PACKAGE_EXPAND_DEPTH`＋`maxItems`
上限＋`repeatCount ≤ 99`；設定載入期即拒自我參照／未知 child／未知 package），**穩健**。⑩ **UDP flood**
（`net/udp.ts`）：relay datagram 11..`MAX_UDP_DATAGRAM_BYTES(4096)`、`flags.truncated` 丟（MSG_TRUNC）、CRC
／frame 失敗丟、type=4 keep-alive 僅消費、src token 有效 **且** 同 authKey＋源 IP 相符之存活 TCP session、`peersByAuthKey`
上限 `MAX_UDP_RELAY_PEERS`＋TTL 掃帚（unref）、per-key PPS、IP+port 同 channel+room 綁定、自送回丟、`send()===false`→
`udpSocketErrors++`；probe ≤256 B、per-IP PPS、IP 追蹤表上限＋unref sweep，**閉環**。⑪ **`adminCli`**：`stats`
內插識別子 11 個字面量呼叫點＋`/^[A-Za-z_][A-Za-z0-9_]*$/`；`set-title` 控制字元拒絕＋1..32 字元；`rename-char`
code-point 2..24＋CP950（`#149`）；`requireInt` `^[+-]?\d+$`＋`isSafeInteger`；**全庫零拼接 SQL**（皆參數化），
**可信**。⑫ **`releaseSql`／`runMigrations`**：`releaseSql` 非本庫符號（grep 0）；`runMigrations()`
（`database.ts:337`）`hasColumn`（identifier regex＋`PRAGMA table_info`）＋`IF NOT EXISTS`＋equip_slot 遷移
transaction＋`schema_version` 自動升級——全冪等，正確。⑬ **`stripControlChars` 呼叫鏈**：6 處 helper
站點＋119+ inline 站點覆蓋全部使用者字串（房 title/pwd、自訂稱號、guild post/notice/intro/tag、memo、`/ban`
reason、coupon、market keyword、custom_title、adminCli set-title/rename-char）——全部在儲存／回顯前消毒；
logger 一律 `createLogger` 控制字元消毒；grep 複掃遺漏 0，**覆蓋完整**。**零協定變更、零行為變更、0 src／0 test 變更**
。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **448 pass／0 fail／2,325,929 expects／12 檔**
（與 `#150` 完全一致）；coverage 不變（94.42% line／97.06% function；DA:0 1,404／20）；src LOC **37,010**
／test LOC **52,195**／e2e **46,867** 不變。**文件同步**：README
／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09`（戳記範圍）新增 #151 戳、本文件 #151
row／閱讀指引／文件維護紀錄／§H 測試列。**

### 變更 152 — 第七十四輪 Login UDP 窮盡盤點＋實作：exact-payload 閘／sweep 外部化／port-mismatch advisory＋Relay 端點／HasFlag(25) 源碼裁定（2026-12-12 本輪）

**背景**：使用者指示盤點「Server 的 Login 的 UDP 部分」——未知／疑慮／硬編碼／缺失未實作——
全部徹底弄清並實作完整。**本輪＝源碼全量裁定＋Phase 227 小幅實作**。**未知（源碼現已釐清，全記錄於 `packets/08` §3.0–3.6／§6.1／§6.4）**
：① **`HasFlag(25)` 完整溯源**：`sub_6550AD`→`sub_654FE8`（`map<int,int>` 查找，`sub_46832D`）；鍵由 `sub_65539A`
寫入，而 `sub_65539A` 的**全部呼叫點都在 `sub_6553C1`**（依 nation switch：korea case 1 集合含 **25**（Korea-
only）、**taiwan case 8＝{0,1,2,6,8,9,10,12,13,15,16,17,23,24,26,27,28,29,30,35,36,38,41,42,46,47,48,51,52,55,59,61,62,64,66} 無 25**
、japan case 2／china case 4／english case 0x10 亦無；thailand 32 落 default 且 `*this≠64`→**零旗標**；vietnam 64 落 default 取另一組不含 25 的 28
 鍵且含 56）。nation id ← `sub_654DBB`（`_mbsicmp` korea/china/japan/taiwan/english/thiland/vietnam → 1/4/2/8/16/32/64，未知→16）←
 內嵌 `xml/init` PE 資源（`sub_655CCB` CData → TiXmlDocument `<init><nation name=…>`＋多筆 `<info name attr0>`）；**檔案版載入器 `sub_655DFD` 全庫 0
 呼叫點**（備用 `init.xml` 參數路徑不可達）→ TW 旗標完全由 binary 內嵌 nation 決定，**不可由外部翻轉**——`HasFlag(25) ≡ 0` 為客戶端硬保證。② **Relay
 端點下發源碼定案**：`dword_8CE300`／`word_8CE304`（「relay 全域預設端點」）`.data` 段零初始化且**全 binary 無任何寫入點**（15 處引用皆讀取或 `&dword_8CE300`
 傳給 `sub_6758FE` 的 is-relay 比對；`.data` 原始位元組全 `00`）→ TW 客戶端從不使用全域 relay（`sub_71EF60` 於 ip==0/port==0 直接回傳 0，Relay 路徑惰性）。官方 TW 的
 Relay 端點一律由 **S→C 137**（`0x0089`，`sub_51EE2C`→`sub_51DE10`，`CGameStage` S→C 分派 `v3==137`）
攜帶：`u32 randSeed, u32 roundId, u32 timeLimitSec, u32 suddenDeathSec, u8 isSuddenDeath, u32 relayIpv4_host, u16 relayPort, u8 myPeerId`＋`10 × (u8 hasPeer, [if≠0: 3×(u32 ip,u16 port)])`。`relayIpv4_host`
 以 wire BE 寫入 → 客戶端 `sub_722990` BE 讀取 → `sub_51DE10` 內 `htonl()` 寫入 `this+1936` → `sub_71E510` 建 `sin_addr` 時再 `htonl()` 一次
 → **雙重 htonl 抵消**（`relayPort` 同理 BE→`htons`→`sin_port` 雙次抵消）——私服寫 `ipv4ToHostU32(ip)`（`a<<24|b<<16|c<<8|d`）BE 即正確（127.0.0.1 紙面驗算
 bytes `7F 00 00 01` 正確）。私服 `maybeEmitMatchStart` 送 hostlong≠0 → 客戶端 `sub_675FC3` 註冊進 `this+8` 的 `MTUDPPeer` 表 → in-game UDP
 走 **Relay（3850）**；10 個 slot 一律 `hasPeer=1, 3×零端點` → 客戶端跳過直連打洞（`sub_71EF60` 非零端點才直連）。**`loginPort+1`（probe，flag 25 死）
與 `publicIp:udpRelayPort`（S→C 137 下發，in-game 生效）為兩條互不相干 UDP 路徑、無衝突**——先前列為「relay 3850 vs 客戶端 loginPort+1 登錄」之未解疑點至此裁定。
③ **S→C 369**（`sub_52110A`，Vietnam-only flag 56：case 1/2/4/8/0x10 皆無 56；僅 Vietnam default 集合含）：先 `sub_675F33`（銷毀 12
 個 `CUDPPeerClient` slot＋`this+1808` `CUDPPeerServer`＋清 byte 1956）再重跑 `sub_51DE10`；TW 死碼；私服不送（F-14 紋理：不在拿到實機客戶端前注入新封包）。
④ **S→C 322/326 共用 `HasFlag(25)` 尾段**（`CStage` S→C 分派）：S→C 322（GameGuard 挑戰，客戶端先自動回 `C→S 363` 並 CP950 轉換挑戰字串）與
 S→C 326（天梯旗標，`u8 flag`）皆經此尾段 `sub_7228C0(a2)`
 讀 `u8 flag`→`sub_5CAF16`：`flag==2 → state=1`、`flag==1 → state=2＋清零 responses/attempts（this+6/this+5）＋sub_675F79 註冊 loginIp:loginPort+1 至 dword_8D8EA8＋立即 sub_5CADEE 發首個探測`、`flag==0 → state=0`。
⑤ **`sub_653B88`**：`sub_654DBB`（nation→id）
尾呼＝**nation→codepage**（korea→949／japan→932／china→936／taiwan→950／vietnam→1258／default→1252，`sub_6F08B0`）。⑥ **`sub_655057`
 vs `sub_6550AD`**（兩個旗標 API 勿混用）：`sub_655057(a1) = (a1 & *(_DWORD*)dword_921760) != 0`（raw bitmask，~100+ 呼叫點，疑為 `<info attr0>`
 位元集合）；`sub_6550AD(a1) = sub_654FE8(dword_921760, a1)`（map 查找回 1/0）——**UDP 路徑 HasFlag 皆走後者**。`*(dword_921760)`
（bitmask 本體）的寫入點在二進位中不可見（`CNewConfig` 常數對照 `dword_8C9E6C/8C9E80` 或 STL 內部）——
列為未解疑點（與 UDP 無關）。⑦ **`sub_5174ED`**（`L247393`，呼叫點 `CGameStage::sub_51E591` 進對戰開場、建 `CNetSyncMan`
）：`memset(this+10500, 0, 0x28)` 後再次 `sub_675F79(loginIp:loginPort+1)`——**每次進對戰重複註冊 probe 端點**
（`sub_71EF60` 先 `sub_675366` 查找後重建 `cHost`，無功能差異）。⑧ **LOWORD 截斷**：`sub_5CADEE` 以 `LOWORD(v5) = *(_WORD*)(dword_8D2760+28) + 1`
推導埠——login TCP 埠以 **u16** 儲存、`+1` 不進位（65535→0 wrap）；私服 probe 綁定埠由 `BNB_LOGIN_UDP_PORT`
／`loginPort+1`（`config.ts`，`loginPort ≥ 65535 → wrap 0`）對齊 u16，`#152` advisory 於發散/wrap 時警告。⑨ **probe vs `sessionsByAuthKey`**
：probe 無 auth 為設計（僅埠探測＋per-IP 60/s PPS＋CRC 檢查）；relay 才勾稽 TCP session——非缺失。⑩ **S→C 137 `myPeerId`（u8）雙重用途**
：byte `1948` ① 於 `sub_676434` ×1000 → `CUDPPeerClient+136`（`sub_6756FB` 以 `Time - lastSeen ≤ 門檻` 閘控
keep-alive 簿記）；② **C→S 148**（`L450247`）builder 回送作為尾欄 u8 供伺服器辨識回報者。**TW 官方下發值未知**
（slotIdx 使槽位 0 門檻為 0 ms／常數則失去回報者辨識）——私服選 `slotIdx`（滿足 ②），TW 實機未驗證 ①。**硬編碼→已外部化（Phase 227）**
：① `PROBE_SWEEP_INTERVAL_MS`（15_000）此前僅測試可注入 → 新增 **`rateLimits.udpProbeSweepIntervalMs`**
（**0 僅 0＝停用**，否則夾 1_000..3_600_000，預設 15_000；`ALLOWED_RATE_LIMIT_KEYS` 34→**35**；`RateLimitConfig`
／`DEFAULT_RATE_LIMIT_CONFIG`／`loadConfig` IIFE／JSON `readOptInt(…, 0, 3_600_000)`
雙路徑夾取／`config.example.json` 同步 +1 鍵／adminCli `probeSweep=` 顯示）。② 探測 op5 任意 payload
皆放大回覆（CRC 合法的 op5 長 payload 一樣回覆）→ **嚴格 `payload.length === 2 && op === 5`**，其餘 op5
幀靜默忽略（不回覆、不計 `malformed_total`）——與 CA.exe `sub_5CADEE` 只發 `03 00 05 <crc8>` 完全一致。**缺失→已補（Phase 227）**
：① **`collectLoginUdpPortWarnings`**（`config.ts`）：`loginUdpPort !== loginPort + 1`（`loginPort ≥ 65535`
wrap :0）→ 1 條 advisory（loginPort=0 ephemeral 靜默；stock TW flag 25 停用故非 error），`index.ts` 於
insecure-defaults 警告之後 `world.logger.warn("login_udp.port_mismatch", …)`。**實作檔案**：`src/net/udp.ts`、`src/config.ts`
、`src/data/externalConfig.ts`、`src/server.ts`、`src/index.ts`、`src/tools/adminCli.ts`、`config.example.json`、
`tests/e2e_server.test.ts`（+4 例 Phase 227）、`tests/defensive_branches.test.ts`（Phase 217 NaN 補鍵）、`tests/protocol_inventory.test.ts`
（34→35）。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,325,956 expects／12 檔**
；coverage（lcov 重生）**94.43% line（23,785/25,189）／97.06% function（1,355/1,396）／files＝38**（新增 67
行 src 全數覆蓋——LF 25,152→25,189／LH 23,748→23,785；DA:0 維持 **1,404 行／20 檔**）；src LOC **37,010 → 37,077**
（+67）／test LOC **52,195 → 52,323**；e2e **46,867 → 46,993** 行；prom 維持 **44** `# TYPE`；**`check-config config.example.json`**
→ `relayPeers=8192(ttl=60000ms,sweep=15000ms,trackers=16384,probeSweep=15000ms)`。**實機冒煙 PASS**（ports `18850`-
`18854`／`18870`-`18874`：UDP `030005a6`→`030002b3`；`login_udp.port_mismatch` 於 `BNB_LOGIN_UDP_PORT=18899`
（loginPort=18870）正確 warn、預設對齊 +1 靜默；SIGTERM 乾淨停機；臨時 DB 已刪）。**CI**：commit `644fb30`
（feat，11 files／+320−25）→ **CI run 48995874835 success**。**文件同步**：README
／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #152 戳、本文件 #152
row／閱讀指引／文件維護紀錄／§H 測試列／§I-2 e2e 行數；`packets/08` §3.0–3.6／§6.1／§6.4 全面補述。**
