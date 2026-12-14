<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` 文件維護紀錄（`#147`–`#152`）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) 文件維護紀錄（`#147`–`#152`）。本文「本文件」皆指原文（即該索引檔）。

## 文件維護紀錄（2026-12-13 第二十輪：DA:0 覆蓋率補測＋裁定 — Phase 231i／231j／231k 新增 40 條確定性測試（社交／商城 DA:0 臂），DA:0 530→489；`I_ENV_LIMITS.md` 新增「II. DA:0 裁定」章節）
- **觸發**：使用者續令「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分，竭盡所能把它們全都徹底弄清楚並仔細實作完整，完畢後再確認是否真的完整且無誤無疑慮並做整理」。本輪新角度＝**lcov DA:0 臂枚舉後補測確定性可達者＋其餘逐檔裁定**（通稱 DA:0 收口輪）。
- **測試實作（`server/tests/da0_handler_arms.test.ts`）**：行 9 引用 `DA0_ADJUDICATION.md`（不存在）改為 `docs/inventory/I_ENV_LIMITS.md`（DA:0 裁定）；新增 **40 條**確定性測試——`Phase 231i`（×29：memo 空收件人／空內文／查詢窗耗盡／memo 窗耗盡／收件箱滿 BoxFull、couple propose 空目標／自寄／大小寫自寄／同 2P socket 伴侶、guild create 未達手續費、basic-info 查無公會、board 短包解析臂 ×7、board 非成員 query 窗 deny／officer memo 窗 deny、guild apply 全員 CannotJoinOverflow、非 officer 成員 CS 339 拒絕、action 1 拒絕不存在請求、guild mark／guild limit item 之 err 24/25/27、sell 已裝備／不可賣／MAX_U32 溢位 payout、gacha 已裝備 ticket）、`Phase 231j`（×9：ASCII NOCASE sender 解析、board action 2 入口閘／action 4 body 缺失、stale-cached officer memo 窗 deny（CS 352）、CS 353 wait-summary 無公會無 pending 空紀錄、board 舊帖 `author_char_id=0` nickname fallback 授權刪文、submaster 降 officer 臂、CS 357 invite 兩條 fallback 臂）、`Phase 231k`（×1：CS 357 無 targetCharId／targetName → 收件方 own nickname）。耦合臂「proposer 離線回覆」經實證**同步清理路徑使其單執行緒不可達**，已在測試檔內註記裁定（social.ts ~494，見 `I_ENV_LIMITS.md` II-3）。**零 src 變更**。
- **覆蓋率（lcov 重生）**：**98.09% line（25,143/25,632）／97.89% function（1,395/1,425）／files＝44**；**DA:0 ＝ 489 行／20 檔**（接手基準 2026-12-13 第一輪實測 **530 行／20 檔**；Δ＝−41，全數來自 social.ts 53→15 與 shop.ts 34→31 及其餘小幅漂移；game.ts 63／login.ts 61／server.ts 65 未直接落測——多屬競態故障／CLI／不可達防禦臂，逐檔裁定見 `I_ENV_LIMITS.md` II-3）；LF 25,632。`coverage/` 驗後已刪。
- **測試計數**：全量 **736 pass／0 fail／2,338,804 expects／15 檔**；`bun test --coverage --coverage-reporter=lcov` 重生。
- **裁定落點**：`docs/inventory/I_ENV_LIMITS.md` 新增 **II. DA:0 裁定**章節——測量方法／A·B·C·D 類別定義／已補清單／逐檔裁定／II-4 A 類仍待補測清單／不宣稱。**不虛報「DA:0 清零」或「全覆蓋」**。
- **現行值區塊全面同步**：`EXHAUSTIVE_INVENTORY`／`AUDIT_LOG`／`FINAL_AUDIT_REPORT`／`SERVER_AUDIT`／`SUMMARY`／`README`／`server/README` 改為——`bun test` **736 pass／0 fail／2,338,804 expects／15 檔**；`tsc --noEmit` **0 錯誤**；coverage **98.09%（25,143/25,632）／97.89%（1,395/1,425）／files＝44**；DA:0 **489 行／20 檔**；src **37,795 行／45 檔**（本輪 src 零變更；第十九輪文件值 37,767 與本 clone 實測差 28 行，列「差異待查」）；test LOC **58,303**（e2e **47,460**）；prom **44 # TYPE**（11 gauge／33 counter）核對 ✓。
- **文件值與本 clone 實測落差勘誤（重要）**：第十九輪現行值文件宣稱 `bun test` **470 pass／2,337,788 expects／13 檔**、DA:0 **1,372／20**；本 clone 接手實測即 **696 pass／2,338,524 expects／15 檔／DA:0 530**（Phase 230 與文件宣稱之測試數均對不上；推測第十九輪文件值自較早狀態快照而來）。**本輪起以重生 lcov 與實跑 `bun test` 為唯一口徑**；歷史稽核段落數字一律不改寫。
- **bun 安裝說明**：本 clone 未含 `bun` 二進位；以 `npm install --no-save bun@1.4.5` 自 npm registry（`registry.npmjs.org`）取得，`node_modules/` 為 `.gitignore` 產物，`package.json`／`bun.lock` **未變更**。
- **變更檔案**：`server/tests/da0_handler_arms.test.ts`、`docs/inventory/I_ENV_LIMITS.md`、`docs/inventory/MAINTENANCE_LOG.md`（本條目）、`docs/inventory/SUMMARY.md`、`docs/AUDIT_LOG.md`、`docs/EXHAUSTIVE_INVENTORY.md`、`docs/SERVER_AUDIT.md`、`FINAL_AUDIT_REPORT.md`、`README.md`、`server/README.md`。**src 零變更**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**（實跑，0.76 s）；`bun test` **736 pass／0 fail／2,338,804 expects／15 檔**（~101 s）；`da0_handler_arms.test.ts` **75 pass**。
- **入庫**：`385c589` 已推送至 `arena/4d7fcb9c-bnb-tw-34`（`d38dccd..385c589`；15 檔差分）；**CI run `49176483177` success（build-and-test，~1m52s；`tsc --noEmit`＋全量 `bun test` 於 CI 內重跑通過）**。唯一註記：runner Node.js 20→24 提升 annotation（`.github#2`，非錯誤）。
- **誠實聲明（不變）**：Docker daemon 未實跑（沙箱無 docker）；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範；`.ssd` 無官方簽章驗證。

## 文件維護紀錄（2026-12-13 第十九輪：四類竭盡交叉對帳 — S→C 199→204／132→127 勘誤＋ItemAttr 105/116 全解＋Phase 230 鎖定）
- **觸發**：使用者續令「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分——竭盡所能把它們全都徹底弄清楚並仔細實作完整——完畢後再確認是否真的完整且無誤無疑慮並做整理」。本輪新角度＝**以程式逐項比對文件宣稱與程式實況**（先前各輪多為人工口徑）。
- **A 類（NO-OP 33）機器重驗**：`router.ts` `case` 共 **235**（`case N:` 全掃描去重）——與文件口徑 **235＝235** 精確相等 ✓；未識別 opcode 僅寫 debug log（`packet.unhandled`）不變。
- **B 類（刻意不發送 S→C）勘誤——真實文件漂移，非行為變更**：多處「實送 **199**」／「不送 **132**」為第六輪前口徑。本輪以程式重算：`withOpcode(N)` 唯一字面值 **194**（含 smokeProbe C→S `0`；S→C 193）＋ 11 個變數呼叫點（`login.ts` syncTable `192/2/1/51`、`social.ts` `301/302`、`square.ts` sendDominoError `344/345`、`session.ts` sendEmpty `48/70/316`）＝ **204**；`emitted ∩ unused-54 = {35,36,37,197}` ✓（與文件宣稱逐字相等）；documented（`1..381` 扣 50 條零 dispatch 空號）＝ **331**；`documented − emitted` ＝ **127**（精確數值清單已寫入 `B_SC_NOT_SENT.md`，分類為 TW 停用旗標／KR-CN 專用／僅客戶端本地邏輯／SSO 金流依賴——全部有 dispatch 或 compat 註記支撐，非缺陷）。已同步：`packets/00_INDEX`（199→204）、`packets/09_SERVER_ARCHITECTURE_NOTES`（189／199→194／204）、`SERVER_AUDIT` 現行區、`EXHAUSTIVE_INVENTORY` 索引（132→127）、`B_SC_NOT_SENT.md`（全文重寫，含機器產生之 127 清單）、`SUMMARY.md`（132→127＋TS 37,413→37,767）、`server/README.md`（**199 distinct → 204 distinct**；e2e 期望值同步）。歷史戳記一律不改寫（第六輪及以前之 188/189/199/132/1,371 等數值為當時快照，保留）。
- **Phase 230 新增守衛**（`tests/protocol_inventory.test.ts`）：機器重算並凍結——emitted **204**（193 字面＋11 變數，反向斷言兩集合不交叉）、documented **331**、`notSent` **127**（完整 127 數值清單凍結）、`emitted ∩ unused-54 = {35,36,37,197}`、負向控制 ×8（op 0／999／382／202／335／136…）。日後任何 opcode 增刪或文件漂移即測試紅。protocol_inventory 現 **23 pass／1,153 expects**。
- **ItemAttr `105/116` 長期疑慮全解**（`inspect-assets --deep` 長期顯示 `itemAttr=105/116`，先前文件只寫數字不給原因）：本輪以 `export-asset Fx:Attr/ItemAttr --json` 實匯出解析表，逐筆 iconPath 對照 `Fx.idx` byLowerName——缺的恰好是 **`Icon/EventItem00`…`Icon/EventItem10`** 共 **11** 筆（對應 `Item/EventItem00..10`）：官方發布之 Fx pack **本就未附這 11 張事件道具圖示**（ItemAttr 表引用不存在之資源；TW v34 事件期道具）。`fixedItems` 40/40 全數解析；dropOverrides 無影響；伺服器商城為重建/示範、不依賴這 11 筆圖示之呈現。**結論：官方資料事實、非本專案缺陷；不臆造圖示；維持 105/116 並明文註記原因**（新增 `E_CONFIG_DATA_GAPS` row 8 與本條）。
- **現行值區塊全面同步**（自 2026-12-13 第六輪起未更新，已有漂移）：`EXHAUSTIVE_INVENTORY`／`AUDIT_LOG`／`FINAL_AUDIT_REPORT`／`SERVER_AUDIT`／`SUMMARY`／`README` 快速開始改為——`bun test` **470 pass／0 fail／2,337,788 expects／13 檔**；`tsc --noEmit` **0 錯誤**；coverage（lcov 重生）**94.64% line（24,242/25,614）／96.55% function（1,373/1,422）／files＝44**；DA:0 **1,372 行／20 檔**；src **37,767 行／45 檔**；test LOC **53,231**（e2e LOC **47,460**）；prom **44 # TYPE**（11 gauge／33 counter）核對 ✓；`EXHAUSTIVE_INVENTORY` §統計總覽 S→C「已發送 204／不送 127」口徑一致。
- **DA:0 重生測量**：**1,372 行／20 檔**（第十六輪值 1,371 行／21 檔；Δ=+1 行／−1 檔，本輪 src 零變更，量測方差；大宗＝adminCli 367／packSubformats 261／packArchive 131——皆離線工具與防禦臂，非請求路徑；請求路徑主力 handlers 全綠可控）。
- **測試計數**：全量 **470 pass／0 fail／2,337,788 expects／13 檔**（較第十七/十八輪 +1 test／+234 expects，來源＝Phase 230）；`bun test --coverage --coverage-reporter=lcov` 重生 lcov。
- **變更檔案**：`tests/protocol_inventory.test.ts`（Phase 230）、`tests/e2e_server.test.ts`（2 處文件期望值 `189`→`194`／`199`→`204`，不刪斷言）、上述 docs 11 檔。**零 src 變更**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **470 pass／0 fail／2,337,788 expects**；`protocol_inventory` 23 pass。
- **入庫**：commit `b539ae9` 已推送至 `arena/4d7fcb9c-bnb-tw-34`；CI run `49121178399` **success**。
- **誠實聲明（不變）**：Docker daemon 未實跑（沙箱無 docker CLI）；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範；ItemAttr 11 筆 icon 為**官方 pack 事實**（不可補、不臆造）。

## 文件維護紀錄（2026-12-13 第十八輪：安全／供應鏈／git 歷史機密竭盡稽核 — 全綠，零缺陷）
- **觸發**：使用者續令「繼續」。本輪新角度＝**把焦點移到「攻擊面」**：靜態安全掃描、git 全歷史（181 commits）機密掃描、CI/Dockerfile/docker-compose 供應鏈覆核——不重跑資產稽核，改問「這個 repo 有沒有可利用的東西」。
- **原始碼靜態掃描（`server/src`，本輪實跑）**：`Math.random` **0 命中**；`eval(`／`new Function` **0 命中**（Phase 204 測試持續鎖定）；`child_process`／`exec*`／`spawn` **0 命中**（`re.exec` 正規式除外）。
- **密碼學實作覆核**：密碼雜湊＝`Bun.password.hash`（**argon2id**，memory 4096 KiB→上限 1,048,576、time 1–20；`config.ts` 對 **< production baseline（19456 KiB／time 2）** 會印出明確警告——Dockerfile/compose 預設已為 19456/2）；metrics bearer token 以 **SHA-256 digest + `timingSafeEqual`** 比較（server.ts:398-411，防長度 oracle）；session `initKey`（0–15，對應 CPacketSocket `key < 16` 驗證）、`sessionKey`、房間 `randSeed`（`randomBytes(4)`）、暱稱 fallback 全部使用 **`crypto.getRandomValues`／`randomBytes`（CSPRNG，無時鐘依賴）**。
- **速率限制/配額覆核**：per-IP 登入失敗窗口（`maxLoginFailsPerIp`）、註冊（`maxRegistersPerIp`）、重複檢查（`maxDupChecksPerIp`）、UDP probe（16,384 tracker 上限＋15 s sweeper）、UDP relay peers TTL、連線總數/每 IP 上限——皆外部化至 `rateLimits` 且有測試鎖定。
- **git 全歷史機密掃描（`git grep -I` 遍歷 `git rev-list --all`，本輪實跑）**：`BEGIN PRIVATE KEY`／`AKIA[0-9A-Z]{16}`／`ghp_`／`github_pat_`／`xox[baprs]-`／`sk_live_`／`password|secret|token := "…"`（8+ 字元）——**0 真憑證**；命中全數為：① 歷史稽核文件引述掃描樣式本身（EXHAUSTIVE_INVENTORY 119、SERVER_AUDIT 82、FINAL_AUDIT_REPORT 82、其他 docs 多處）；② e2e 測試夾具（`smoke-secret-tok`／`wrong-token` 等測試專用假值）；③ `docker-compose.yml` 環境變數插值 `${BNB_METRICS_TOKEN:-}`（非真值）。歷史上曾出現的環境檔僅 `server/.env.example`（官方範本，add ×2，**實機 `.env` 從未入庫**）。
- **CI（`.github/workflows/ci.yml`）覆核**：`permissions: contents: read`（最小權限）；`actions/checkout@11d5960...`（v4）與 `oven-sh/setup-bun@0c5077e...`（v2）**皆 pin 至完整 commit SHA**（附 tag 註記）；`persist-credentials: false`；`bun install --frozen-lockfile`＋`tsc --noEmit`＋完整 `bun test`＝CI 即本文全部驗證。唯一註記：runner 將 actions 的 Node.js 20 強制提升至 Node.js 24（annotation，非錯誤）。
- **依賴與供應鏈**：runtime 依賴僅 `iconv-lite ^0.7.3`（零傳遞依賴）；devDeps：`@types/bun 1.4.5`、`typescript 7.1.1-rc`；`bun.lock` lockfileVersion 2 全數帶 **sha512 integrity hash**；`bun audit` **0 漏洞／28 packages**（第十六輪實跑）；無 install/postinstall 腳本；無 typosquat 樣式包名。
- **容器供應鏈覆核**：Dockerfile＝non-root `bun` 使用者＋production argon2 baseline（19456/2）＋`bun install --frozen-lockfile --production`；docker-compose＝`read_only: true`、`no-new-privileges`、`cap_drop: ALL`、tmpfs `noexec,nosuid`、`pids_limit 256`、`mem_limit 512m`、資產唯讀掛載（`:ro`）。
- **SSRF／檔案寫入面**：`fetch(` 僅出現於 smokeProbe（本機 metrics 自測）與伺服器端 incoming metrics handler；無對外請求路徑；檔案寫入全部位於 offline `adminCli`（操作員顯式指定路徑）與 DB 目錄建立（`mkdirSync recursive`＋`chmodSync` 0600）；請求路徑零檔案寫入。
- **儲存庫完整性**：`git fsck --full` **乾淨**（無 dangling/corrupt 輸出）；`git ls-files -s` 無 `100755` 可執行檔；`.gitignore` 覆蓋 `node_modules/`、`*.db*`、`.env`、`config.json`、`coverage/`；`.gitattributes` binary 標記齊全（第十七輪確認）。
- **無硬編碼公網 IP**：`src/` 唯一非私網樣式為 `makeMultisvr.ts` 用法範例 `10.0.0.1`（RFC1918，文件示意用途，非真實端點）。
- **驗證（全新實跑）**：本輪零 src／零 test 變更；`bun test` **469 pass／0 fail／2,337,554 expects／13 檔**（入庫前於本機重跑值一致）；`tsc --noEmit` 0 錯誤；DA:0 維持 **1,371 行／21 檔**。
- **入庫**：commit `afc4726` 已推送至 `arena/4d7fcb9c-bnb-tw-34`；CI run `49118421140` **success**。
- **變更檔案**：`docs/inventory/MAINTENANCE_LOG.md`、`README.md`、`server/README.md`。**零 src／零 test 變更**。
- **誠實聲明（不變）**：Docker daemon 未實跑（沙箱無 docker CLI）；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範；官方二進位「消毒驗證」不宣稱——本輪稽核的是**程式碼/歷史/供應鏈的攻擊面**，非二進位消毒。

## 文件維護紀錄（2026-12-13 第十七輪：二進位資產逐位複核＋`.ssd` Adler-32/`LoadingChannelInfo` 實解＋catalog 串流 round-trip — 全綠）
- **觸發**：使用者續令「繼續」。本輪新角度＝**直接對根目錄真實 `.ssd`／`Fx.idx`／`Fx.idd.zip` 做密碼學與結構級覆核**，把先前各輪的「解密實測/CRC」宣告重新跑一次並記錄現值——非紙上對照。
- **`adminCli inspect-assets --deep`（`assetsDir=..`＝repo root，2.4 s）全綠**：`DeepCrc` **12,351 outer OK（encrypted=576，fail=0）**；`DeepMaps` **570 full OK（fail=0，drops=6,812／fixed=3,852／paths=71／npcs=112／scripts=213 xmlOk=213）**；`minimaps` **570 OK**；`DeepSprites` **11,452 OK（frames=125,857／atlases=94,521；bgr24-rle:9,356，empty:6,241，rgb565-rle:78,924）**；`ogg` **275 OK（pages=5,514）**；`jpeg` **25/25**；`DeepTables` objLeaves **4,239**、mapTiles **973**、itemAttr **105/116**、fixedItems **40**、pack0001 **12 OK（inner=46）**、fonts **5**、ssd **4**；`ObjTables` CharTE **726（6d/720l）**、EmoTE **1,668（5d/1,663l）**；`ShopCheck` 40/40 exact、`MapCheck` 12 server maps 0 missing；`fxAssets: OK (12/12)`。
- **`.ssd` 檔頭／Adler-32 覆核（本輪重算）**：4 檔皆 `ssi1` magic＋Adler-32 相符——`csysstr.ssd`（fileAdler `0xc240d0ce`／streamHash `0xe734d04f`／rawLen 226,599）、`fxdynimginfo.ssd`（fileAdler `0x74e84256`／streamHash `0x84341a5`／rawLen 281）、`filterstr.ssd`（fileAdler `0x76064a25`／streamHash `0xe496d`／rawLen 410）、`multisvr.ssd`（fileAdler `0xcf451835`／streamHash `0xb99817e0`／rawLen 116）。
- **`csysstr.ssd` 實解（本輪，閉環第十四輪證據鏈）**：byte offset **44083** 找到 `LoadingChannelInfo`，u32 LE 長度 18，CP950 解碼＝**「頻道連線中請稍候…」**（與實機截圖與 docs 宣告逐字一致）；鄰近交叉驗證：`LobbyButton` → 前往大廳、`LoggedInLoginServer` → 連線中。另：`CA.exe.c:212402` 已對應到字串樣式。
- **catalog 串流 round-trip**：`encodeMapListStream(12 maps)` → `streamHash 0x1554d7e8`、encodedLen 919，decode 後 hash 完全相同；`encodeItemCatalogStream(40 items)` → `streamHash 0xc63be1de`，round-trip 相同——S→C 206/208 所需的 hash 路徑驗證一致。
- **設定覆核**：`check-config config.example.json` → `Config OK`（`fxAssets: OK (12/12)`、`shopItems: 42 (+2)`、`packages: 3 bundles / 7 entries`、`quests: 13 (+1)`）。
- **倉庫衛生**：`.gitattributes`（binary 標記 exe/dll/ssd/idx/idd/zip/fft/bik/asi/des）、`.dockerignore`（排除 node_modules/tests/coverage/data/*.db/.env* 但保留 .env.example）覆核正確；tracked 憑證樣式 0；`bun audit` 0 漏洞／28 packages（第十六輪重跑，本輪無依賴變更不重跑）。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **469 pass／0 fail／2,337,554 expects／13 檔**（本輪無 src／test 變更）；DA:0 維持 **1,371 行／21 檔**。
- **入庫**：commit `6a89650` 已推送至 `arena/4d7fcb9c-bnb-tw-34`；CI run `49115584474` **success**（唯一 annotation：`actions/checkout` 以 Node.js 24 強制執行，無錯誤）。
- **變更檔案**：`docs/inventory/MAINTENANCE_LOG.md`、`README.md`、`server/README.md`。**零 src／零 test 變更**。
- **誠實聲明（不變）**：Docker daemon 未實跑（沙箱無 docker CLI）；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範；**不宣稱**「官方二進位已通過消毒驗證」——本輪覆核的是檔案結構/ CRC/ 解碼一致性。

## 文件維護紀錄（2026-12-13 第十六輪：DA:0 補測（S→C 196 溢出守衛）＋全新活體冒煙 7/7＋供應鏈/機密/鎖檔新鮮複核）
- **觸發**：使用者再次重申同一四類竭盡式指令。本輪新角度＝**活體冒煙（真實啟動伺服器＋UDP/TCP/HTTP 探測＋SIGTERM 停機）**＋供應鏈機器複核＋DA:0 最後一個可達的小缺口補測——非紙上談兵。
- **實作（Phase 229，`tests/defensive_branches.test.ts`）**：新增「S→C 196 full inventory overflow guard」——實庫（`GameDatabase(":memory:")`）建帳號、插入 2 件 `custom_text` 33,000 字元之物品（各 est 66,024 B），以假 world/session（`db`＋捕獲 `logger.warn`＋捕獲 `send`）驅動 `sendFullInventory()`，斷言：① 恰好 1 個 S→C 196 封包；② 恰好 1 次 `inventory.truncated` warn（`total > sent`、`sent > 0`）；③ 封包內 itemCnt 與 warn 之 `sent` 一致。**效果**：`handlers/inventorySync.ts` 之 DA:0 6 行**全覆蓋**；測試總數 **468→469**、expects **2,337,545→2,337,554**；DA:0 全量 **1,378→1,371 行／21 檔**（協定層防禦臂 525→519）。
- **活體冒煙（全新實例，ports `19300`-`19306`，臨時 DB `0600` 已刪）**：UDP probe `030002b3` **OK**；`tcp-login` `ver=34 ssdSync=[192,2,1,51]`；`tcp-channel`／`tcp-shop`／`tcp-square` `ver=0/34 isLogin=false`；`/health` **HTTP 200 (36B)**；`/metrics` 帶 Bearer **HTTP 200 (1363B)**（`catalogItems:40`、`catalogMaps:12`、5 個頻道、`udpProbeReplies:1`、`tcpConnectionsAccepted:5`）；**匿名 `/metrics` → 401**；SIGTERM → 日誌 `server.stopping signal=SIGTERM`、**所有 TCP 埠釋出**、程序乾淨結束（19300/19302/19303/19304/19306 全關閉）。
- **供應鏈新鮮複核**：`bun audit` → **0 漏洞／28 packages**；`rm -rf node_modules && bun install --frozen-lockfile` → **8 packages** 成功（鎖檔可重現）。
- **機密機器掃描（`git grep`）**：`BEGIN PRIVATE KEY`／`AKIA…`／`ghp_`／`github_pat_`／`xox[baprs]-`／`sk_live_` — 命中僅為歷史稽核文件**引述掃描樣式本身**與 `.env.example` 官方範本，**0 真憑證**；tracked 檔**不含** `node_modules/`／`coverage/`／`.env`／`*.db*`（`.gitignore` 覆蓋）；tracked 文字絕對路徑 0。
- **複核結論**：`tsc --noEmit` **0 錯誤**；`bun test` **469 pass／0 fail／2,337,554 expects／13 檔**（~87 s）；`bun test --coverage` 實跑（見上）。**Docker daemon 仍未實跑（沙箱無 docker CLI）；Windows CA.exe 仍未實機點按驗證；無 LICENSE；官方營運資料為重建/示範**——皆不變。
- **變更檔案**：`server/tests/defensive_branches.test.ts`、`README.md`、`server/README.md`、`docs/inventory/MAINTENANCE_LOG.md`。**無 src 變更**。**已入庫並推送 `fd6a302`（`ac94cd8..fd6a302`）；CI run `49110804508` success**。

## 文件維護紀錄（2026-12-13 第十五輪：竭盡式四類全庫複核重驗＋DA:0 全量枚舉與新增 1 斷言＋機器連結稽核＋Git 事實勘誤）
- **觸發**：使用者重申「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分，竭盡所能把它們全都徹底弄清楚並仔細實作完整，完畢後再確認是否真的完整且無誤無疑慮並做整理」。本輪為**逐一複核輪**（新角度＝覆蓋率 DA:0 全量枚舉分類＋文件機器連結稽核＋git 事態勘誤），非新功能輪。
- **實作（小）**：`tests/defensive_branches.test.ts`「weighted pool validation rejects invalid item ids and oversized pools」追加 1 條斷言——`validateAndResolveWeightedPool("gachaPool", [{ itemId: 8001, weight: 1 }], …)` 必拋 `package wrapper itemId 8001 cannot be placed directly in prize pool`（8001/8002 為內建禮包 wrapper；補齊 `catalogs.ts`「prize pool 不得直接放 package wrapper」分支之斷言缺口）。**無 src 變更**；測試總數不變（468）、expects **2,337,544 → 2,337,545**。
- **DA:0 全量枚舉（`bun test --coverage --coverage-reporter=lcov` 實跑重生 `coverage/lcov.info`）＝ 1,378 行／21 檔**，逐檔分類如下（`DA:0` 行號清單已存查，不入庫）：
  - **CLI 進入點（僅子程序可觸及，不計入測試）**：`tools/adminCli.ts` **367**（含 1450–2275 大段 `import.meta.main` dispatch）＋`tools/smokeProbe.ts` **47**＋`tools/makeMultisvr.ts` **36**＝**450**。
  - **二進位解析防禦分支（畸形輸入／邊界）**：`crypto/packSubformats.ts` **261**＋`crypto/packArchive.ts` **131**＋`crypto/spritePng.ts` **10**＝**402**。
  - **執行期防禦臂（協定層）**：`handlers/login.ts` 92／`game.ts` 73／`social.ts` 70／`server.ts` 68／`room.ts` 42／`net/udp.ts` 40／`shop.ts` 34／`common.ts` 28／`router.ts` 20／`square.ts` 16／`state/world.ts` 15／`db/database.ts` 11／`lobby.ts` 10／`inventorySync.ts` 6＝**525**。
  - **防禦冗餘死代碼（安全保留，保留不刪）**：`catalogs.ts` **1**（`total weight exceeds 0xffff_ffff_ffff`——受 256 入口上限 × 1e6 權重上限限制，理論不可達，純防禦）；`spritePng.ts` 的「Layered Sprite v2 has 0 frames」分支同理不可達（`parseSpriteV2` 於 `frameCount === 0` 即拋錯），計入上述 spritePng 10 行內。合計 450＋402＋525＋1＝**1,378** ✓。
  - **結論**：DA:0 無一為「缺失實作之證據」；皆為 CLI 進入、畸形輸入防禦臂、或標注之死代碼。**不虛報 100% coverage**。
- **機器連結稽核（throwaway 腳本，不入庫）**：34 檔 md、**344 條相對連結（剝除 fenced code block 與 inline code span 後口徑）全部有效、0 斷鏈**——與歷輪「0 斷鏈」結論一致（口徑與歷輪不同：本輪逐字剝除 code span 後重掃，歷輪 359/357 條數字不可直接對比）。
- **Git 事態勘誤（重要，已結案）**：`I_ENV_LIMITS.md` 項 7 稱「已入庫並推送至 `origin arena/4d7fcb9c-bnb-tw-34`（merge `2679cc9` 起…現行 HEAD 見 `git log`）」——對本 clone **原先不成立**（`HEAD`＝`f31c03f`「Initial commit」、僅 33 個二進位 tracked、其餘全 untracked）。**結案**：本輪後 `git fetch` 確認遠端分支實為完整歷史（178 commits，頂端 `5507e55` 第十三輪）；本工作樹與遠端頂端僅差本輪九檔——改以僅九檔差分 **`0a0aeaa`** 入庫並推送（`5507e55..0a0aeaa`）；`da46cb3`（全量 import 暫存 commit）**未推送**、其樹與 `0a0aeaa` 相同。**CI run `49108394024` success（build-and-test）**。`I_ENV_LIMITS.md` 項 7 已加勘誤註記並回填結案。
- **文件交叉複核結果**：① docs `S→C 13＝心跳` 之誤述**查無**（`00_INDEX`/`01`/`03`/`05` 皆正確：C→S 13 Ping → S→C 18 Pong）——先前記憶項已stale；② SQL 插值僅 3 處且皆有防線（`busy_timeout` 夾 100..60000／`hasColumn` 表名 regex／`adminCli stats` 表名 regex）；③ 機密／憑證寫死＝0；④ 「server should send」義務僅 208／137／199 三處，逐一對照程式碼**均已正確實作**（137 佔用人槽 `hasPeer=1 + 3×(u32 0,u16 0)` 正確；199 `okFlag=1` 正確）；⑤ `as any`／`@ts-ignore`／TODO＝0（歷輪結論複驗不變）。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **468 pass／0 fail／2,337,545 expects／13 檔**（~86 s，含新斷言）；型別檢核涵蓋 tests。**Docker daemon 仍未實跑**；**Windows CA.exe 仍未實機點按驗證**；無 LICENSE；官方營運資料仍為重建/示範。
- **未變動**：協定行為／DB／設定／二進位資產皆零變更（本輪唯一 src 變更＝無；僅 `tests/defensive_branches.test.ts`＋本文件／README／`I_ENV_LIMITS.md`）。

## 文件維護紀錄（2026-12-13 第十四輪：實機登入後「頻道連線中請稍候…」根因修復——S→C 208 lounge 載入旗標清除路徑重送）
- **觸發**：使用者貼出 Windows TW v34 實機截圖——登入後已進入大廳（左下 `1234567 Lv.1` 頭像卡可見、頻道分頁正常），但中央「公告」對話框仍停留於第二行 `LoadingChannelInfo`（客戶端實解 `csysstr.ssd` key），第一行 MOTD「歡迎來到爆爆王 TW v34 伺服器！」已正常顯示。判讀該 no-button `CNoticeDlgWithoutButton` 為何不關閉，並依使用者批准的修復方案（`apply_initready_fix`）實作。
- **根因（CA.exe 逐行對照，非伺服器設定缺漏）**：① `LoadingChannelInfo` 的唯一顯示點＝`CLobbyStage::sub_4EF2D0`（`CA.exe.c:212402`），隱藏/清旗標的唯一路徑＝`CLobbyStage::sub_4EC5C2` 的 `case 208`——呼叫 `lobby+30852` 的 `vtbl+152(this, 1)` 隱藏對話框（`CA.exe.c:209519`）後以 `sub_62A825(..., 0)` 清 `CFxContext+386`（`CA.exe.c:209523`）；② 該載入旗標於玩家選頻道時由客戶端送出 `C→S 5` 期間設為 `1`（`sub_4C1124` 路徑）；③ 私服此前唯一一次 `S→C 208` 送於 `S→C 206` 之前、且在階段切換至大廳**之前**，大廳初始化後收不到 `case 208` ⇒ `sub_4EF2D0` 條件永遠成立 ⇒ 無按鈕對話框永久停留。`CStage` 通用路徑 `sub_4DEF00`（`CA.exe.c:200452`）只設 map SmartStream hash、不清旗標——非修復點。
- **修正（最小）**：`server/src/handlers/login.ts` 新增 `sendChannelEnterParams(world, session)` helper（S→C 208：`u8(1), u32(world.mapListStream.streamHash), u8(0), u16(0), u32(0), u8(0)`，與 bootstrap 內原 inline 編碼一字不差）；`sendChannelBootstrap()` 的 pre-206 208 改呼叫此 helper（行為不變，`fxdynmapinfo.ssd` adler32 驗算依賴此包）；`handleChannelInitReady()`（客戶端 `C→S 82` 後、256 之前）在 `session.service === "channel" && session.stage === "lobby"` 時**重送一次相同 S→C 208**。Square（走 `square` service、`stage` 不為 `lobby`）與其他階段不重送。`docs/packets/05_SC_CONNECT_AND_COMMON.md` 更正 `78` 列說明＋新增「`S→C 208` 與 `LoadingChannelInfo`」blockquote（含逆向位址與重送原因）；`docs/packets/06_SC_LOBBY_ROOM_GAME.md` 修正 lobby `case 208` bullet 為「重解析進入參數；否則不動 UI」語義。
- **測試同步（`tests/e2e_server.test.ts`）**：新增 `expectChannelEnterParams(reader, expectedMapHash?)` helper；`loginAndEnterChannel()` 精確解碼兩次 S→C 208——第一次（bootstrap）取 `mapHash`，`C→S 82` 後第二次斷言相同 `mapHash` 且 tail `remaining === 0`；斷言既有 `S→C 256 → 70 → 21` 序列改為 **208 → 256 → 70 → 21**；完整 e2e 期望序列與計數不變，未刪減任何斷言。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **468 pass／0 fail／2,337,544 expects／13 檔**（~85 s）；`tests/e2e_server.test.ts` 單檔 **255 pass／52,307 expects**。**文件 `sub_…` 交叉引用檢核會隨文件變動使 expect 總數移動**——`2,337,544` 為本輪文件狀態下的實跑值，非前輪戳值可直接對比。
- **誠實聲明**：仍**未在真實 Windows `CA.exe` 上點按驗證**——正確性依據為二進位逐行對照＋協定級 e2e；請在實機確認進入大廳後該對話框自動消失。Docker daemon 未實跑；無 LICENSE；官方營運資料（商城目錄/價格、MOTD）為重建/示範——皆維持不變。另：本輪實跑值 `2,337,544` 與工作樹既有文件戳值 `2,331,598` 落差不一致，未將該落差歸因於本次修復（本次程式改動僅新增十餘個斷言）；本文件歷史條目戳值保留不動。
- **變更檔案**：`server/src/handlers/login.ts`、`server/tests/e2e_server.test.ts`、`docs/packets/05_SC_CONNECT_AND_COMMON.md`、`docs/packets/06_SC_LOBBY_ROOM_GAME.md`、`README.md`、`server/README.md`、`docs/inventory/MAINTENANCE_LOG.md`。**2026-12-13 已與第十五輪一併以 `0a0aeaa` 入庫並推送；CI run `49108394024` success**（第十五輪回填 commit 另計）。

## 文件維護紀錄（2026-12-13 第十三輪：內建商城目錄重建擴充——40 種道具全上架＋統一低價（重建/示範）＋`Attr/ItemAttr` 官方名稱對照）
- **觸發**：使用者指示「仔細把所有物品上架商城」。經選項確認範圍＝**擴充內建目錄**（重建完整商城），**20~40 種**、CP950 安全字串、價格標注重建；定價決策＝**全部統一低價**（Lucci 商品 100 Lucci／sell-back 50、Cash 商品 10 cash／無 sell-back，測試友善）。
- **官方依據（真實解密實測）**：`Fx.idx`＋`Fx.idd.zip`（無 `Fx.idd`，dataSource=zip）經 `readPackEntriesRaw`＋`decryptPackEntry`（`PACK_KEY_FX`）解出 `Attr/ItemAttr`（8,569 B，CRC `0x26e0660c` 通過——與 `inspect-assets` 輸出一致）。實測格式（先前反推有誤，已修正）：檔頭 3×int32（`countA=60, 0, n=12`）；記錄 A×12（Ship id 1–12 → `Ship/Airship`…`Ship/Tank`）於 byte 631 結束；記錄 B×116 直到 EOF（`s1` 資源鍵如 `Item/ItemBomb`＋`s2` 顯示鍵如 `Item/Bomb`＋3×u32 旗標 `f=[f0,f1,f2]`＋5×u32 tail；全檔恰好消耗完）。**`Attr/ItemAttr` 提供官方道具英文鍵與屬性旗標，但價格仍無權威來源；`f0/f1/tail` 語義（疑似價格/限購/排序等）未確認，不宣稱為官方定價**——價格全為重建值（統一低價）。
- **目錄重建（`server/src/data/catalogs.ts`）**：`DEFAULT_SHOP_ITEMS` **19 → 40 種**（新增 21 種），全部 `resourceName` 經 `crossCheckShopItemsAgainstPacks`／`inspect-assets` 對 `Fx.idx` 機器校驗為 **exact match（40/40）**。`Fx.idx` 商品圖示盤點：`Icon/` 僅 13 項（CharDeco_/Slot/Set*）、無新增商品貼圖——商品圖示一律用 `Item/*` 資源鍵。新增項：`1006 Item/Trap`、`1007 Item/Oxygen`、`1011 Item/ItemEnergy`、`1015 Item/Drill`、`1016 Item/Nitro`、`1017 Item/SpringG`、`1020 Item/ChristmasTree`、`2004 Item/Hollow`、`2005 Item/Skeleton0`、`5003 Item/RedDevil`、`5004 Item/GreenDevil`、`5005 Item/SuperMan`、`6002 Item/Airship`、`6003 Item/Owl`、`6004 Item/Turtle1`、`6007 Item/RailCar`、`6008 Item/Chicken`、`6009 Item/Kart`、`6010 Item/Tank`、`7002 Item/ItemPandaEvent`、`8002`（新禮包「爆發力禮包」，`DEFAULT_SHOP_PACKAGES` 新增 `8002→1001/1003/1006`）。類別維持 `sub_60B8BE/60B9BE` 有效集合（1/9/10/11/13/15/17/20/34/36/37/39），避免 `sub_60C3AB` 判 0 致商品不出現。名稱全部為 CP950 可編碼中文（`hasUnencodableCp950` 安全）。**所有可單賣 Lucci 商品 price=100／sellBackLucci=50；所有 Cash 商品 price=10／sellBackLucci=0；禮包（8001/8002）price=100 lucci、marketable:false、sellBackLucci=0**；原 19 項亦同步統一（舊值如 2002「黃金皇冠水球」120→10 cash、2001 2000→100 lucci、8001 1200→100 lucci、3002/3004/3003/3001 120/150→10 cash）。
- **測試同步（`tests/crypto_codec.test.ts`、`tests/e2e_server.test.ts`）**：`sc.checked/exactMatches` 19→**40**；SC 321 catalog u16 count 19→**40**；Phase 21 新手禮包扣款預期 `beforeLucci−1200`→`−100`；Phase 26 `DEFAULT_SHOP_ITEMS.length` 19→**40**；Phase 34 `pkgCnt` 4→**7**（內建 5 entries＋`config.example.json` +2）、`check-config` 摘要 `shopItems 21→42 (+2 override/extra)`、`packages 2 bundles / 4 entries → 3 bundles / 7 entries (+2 override/extra)`；Phase 38 `ShopCheck` 輸出 `19→40（exact=40）`；Phase 77 全額跟價重算（2002=10 cash／2001=100 lucci／1001=100 lucci／2001 sellBack=50：`980→1090`、`860→1080`、`740→1070`、`690→1020`、`18_000→19_900`、`17_500→19_800`、`15_500→19_700`、`16_500→19_750`）；Phase 214 公會徽章券扣款 `cashAfterGm−150`→`−10`。**無測試語義弱化**——全部為目錄/定價變更的等價跟進。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **468 pass／0 fail／2,331,598 expects／13 檔**（~81 s）；`inspect-assets` 實測輸出 `ShopCheck : 40 shop resourceNames checked (exact=40, prefixed=0, missing=0)`、`AttrTables: bombers=16, ships=12, dropItems=116`；`check-config config.example.json` → `Config OK`（`shopItems: 42 (+2 override/extra)`）。**未跑 `bun audit`**（本輪無依賴變更）。
- **變更檔案**：`server/src/data/catalogs.ts`、`server/tests/crypto_codec.test.ts`、`server/tests/e2e_server.test.ts`、`server/README.md`、`README.md`、`docs/inventory/MAINTENANCE_LOG.md`。**未動協定／DB／設定／前端**（`DEFAULT_SHOP_ITEMS` 為內建資料表，`mergeServerCatalogs`／`extraShopItems` 外部覆寫路徑不變）。
- **誠實聲明**：官方 TW v34 商城目錄與價格**從未隨客戶端發佈**——本輪全部商品名稱/描述/價格為**重建/示範值**（價格統一低價、描述為工程佔位文案），`Attr/ItemAttr` 僅對照官方英文鍵與屬性旗標；Docker daemon 未實跑；Windows CA.exe 未實機驗證；無 LICENSE——皆維持不變。

## 文件維護紀錄（2026-12-13 第十二輪：Dockerfile HEALTHCHECK `/health` 探針錯誤處理修正＋.env.example 開發預設警示＋全庫再複核）
- **觸發**：使用者第十二次重申同一四類竭盡式盤點指令。本輪刻意聚焦**運維/傳輸層面而先前各輪未深讀者**：Dockerfile HEALTHCHECK 內嵌探針的錯誤處理路徑、`.env.example` 與 Dockerfile production 預設的漂移、shell-out／寫檔呼叫面、後綴非空斷言全庫面。
- **環境註記**：本沙箱先前遺失 `bun` 與 `node_modules`（image 重置後）；本輪以 `npm install -g bun@1.4.5`（`registry.npmjs.org`）重裝並 `bun install --frozen-lockfile`（8 packages，無 lockfile 變更）完備後重驗。
- **修正（真實缺陷，小）**：Dockerfile HEALTHCHECK 內嵌 `bun -e` 探針之 `/health` `fetch` 無錯誤處理——metrics server 不可達時，`fetch` 丟出例外、未捕獲 `TypeError` 終止；Bun 當下仍以 exit 1 使 Docker 判定 unhealthy，但輸出含 stack trace，且依賴未文件化之 crash 退出碼。修正：`.catch(() => null)`＋`!r || !r.ok` → clean `process.exit(1)`。**原樣腳本實測（本次真實實例，2284x 埠段，metrics 22898）**：健康實例 **exit 0**；TCP 關閉（23999）**exit 1**；UDP probe 關閉 **exit 1**；metrics 埠關閉（23999）→ 修正後 clean **exit 1**（無 stack trace；修正前＝未捕獲 `TypeError`＋exit 1）。實例以 SIGTERM 乾淨停機；`docker build`/compose 仍**不宣稱**（無 docker daemon）。
- **`.env.example`（文件化強化、零行為變更）**：檔頭新增「DEVELOPMENT defaults」警示區塊——明示其與 `server/Dockerfile` 生產預設（`BNB_MIN_PASSWORD_LEN=8`／`BNB_ARGON2_MEMORY_KB=19456`／`BNB_ARGON2_TIME_COST=2`／`BNB_AUTO_REGISTER=false`／`BNB_ALLOW_BEANFUN_AUTO_LOGIN=false`／`BNB_SEED_WELCOME_COUPON=false`）之對照；`BNB_AUTO_REGISTER` 與 `BNB_MIN_PASSWORD_LEN=1` 逐行補 WARNING；重複的 `BNB_CHARGE_URL` 兩行註解合併為單一正規行（內容不變）。行為與鍵集合不變（`Docker parity` 測試斷言的 `BNB_ORPHAN_REAP_INTERVAL_MS=15000` 與 `falls back to default ".."` 均未動）。
- **全庫再複核（結果：零新缺陷；零 src/test 行為變更）**：
  - **shell-out／動態碼面**：`child_process`／`spawn`／`exec*`／`eval`／`new Function` 呼叫點 **0**（命中僅為 `spawnCount` 變數名）；`writeFileSync` 僅 `tools/adminCli.ts`／`tools/makeMultisvr.ts` 明確 outPath（離線工具、非線纜可達）。
  - **注入面**：SQL 字串插值僅 2 處且皆有防線（`busy_timeout` clamp 100..60000；adminCli `stats` 表名 `/^[A-Za-z_][A-Za-z0-9_]*$/`）；`new RegExp` 僅 `compileChatFilter`（≤512 terms／≤32 KiB／escaped alternation）且全部 filter 輸入先 strip+slice。
  - **後綴非空斷言**：`.get(...)!` 型 **0** 命中；~200 處 `x[i]!` 皆陣列索引已知界限慣用（`noUncheckedIndexedAccess` 必要）——抽樣覆核 `net/session.ts:251`、`crypto/packSubformats.ts:215`（regex capture groups）皆安全。
  - **定時器**：23 處 `setTimeout/setInterval` 全數有 try/catch；UDP sweep／orphan／idle／maintenance 均 `unref()`，match/bomb timer 綁房間生命週期並 teardown 清除。
  - **指標/日誌**：無 password/token/authKey 落盤；Prometheus 僅固定 `service` 標籤（無 PII／無基數爆炸）——維持前輪結論。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **468 pass／0 fail／2,330,974 expects／13 檔**（~85 s）；`bun audit` **0 漏洞／28 packages**；文件完整性機器檢核見本條目末段。
- **變更檔案**：`server/Dockerfile`、`server/.env.example`、`README.md`、`server/README.md`、`docs/inventory/MAINTENANCE_LOG.md`、`docs/inventory/I_ENV_LIMITS.md`。**協定、DB、src、tests 全數未動**。
- **文件完整性（第十二輪機器檢核）**：tracked md **34 檔**；重寫連結稽核腳本（`git ls-files '*.md'`、跳過 code span／fenced block、相對路徑存在性＋錨點逐一比對）實測：**359 條相對連結（341 條含路徑／227 條含錨點／其中 209 條兼具）、0 斷鏈**。註：此口徑（唯一連結 union）與第十一輪「131 檔案＋226 錨點＝357」的計數法不同（該法為「含路徑者計一次＋含錨點者計一次」之類加總），本輪不強行對齊歷史口徑，兩套數字皆以「0 斷鏈」為共同結論。
- **誠實聲明**：Docker daemon 未實跑（探針腳本級驗證：12/10 與本輪各一次）；Windows CA.exe 未實機驗證；官方營運資料為重建/示範；無 LICENSE——皆維持不變。

## 文件維護紀錄（2026-12-13 第十一輪：TW v34 選服對話框 MustMatchCommunity 公告根因修復——S→C 10 容量／社群 `u16` 欄位錯位）
- **觸發**：使用者貼出 TW v34 選服畫面截圖——自由 tab（黃色 `ChannelExplain1` 橫幅＝「無差別頻道，任何人都可以自由的進入。」）列出自由頻道 1／自由頻道 2／激戰頻道 1，點進頻道時彈出公告「只有屬於同一個頻道才能進入喔！」（`MustMatchCommunity`，按鈕「關閉」）。判讀並處理該公告是否為伺服器實作缺陷。
- **根因（CA.exe decompile 靜態確認）**：`sub_65CCC7`（`SmartStream` 解析）→ `sub_65D2A1`（自臨時表 `dword_8D275C` 逐頻道複製，S→C 10 收到後同路徑）→ `sub_65D144`：wire 位置 2 `u16` → `CChannelInfo+36884`（`sub_4C1229`；選服格人數條 `6×occ/capacity+1`、`occ ≥ capacity` 停用規則、以及 `sub_4C1457` 的 TooManyUser 進入檢查讀此值；佔用數來自 S→C 12 `sub_65D0EF`→`sub_65CFDB`，存 `CChannelInfo+24596`，ctor／`sub_65D144` 初值 −1）；wire 位置 5 `u16` → `CChannelInfo+73748`（受保護值，`sub_4C1255` 讀出，**社群限制**）：`sub_4C1457` 進入檢查僅容許 `(u8)community == 0`（無差別）或 `== sub_662573(玩家社群 byte)`，否則彈 MustMatchCommunity。本服舊編碼於位置 2 送內部 `id`（1..4）、位置 5 送 `maxUsers`（500/300，非 0）——TooManyUser 閘門與人數條以錯誤容量運作，且 MustMatchCommunity 閘門**對所有預設頻道永遠不通過** ⇒ 與截圖一致。Wire 內部 channel id 對選服無意義（C→S 5／S→C 7 用 `selectionGroup`＋同組零起始序號，`sub_65D050` 反查）。
- **修正**：① `encodeChannelListStream`：位置 2 送**容量**（`maxUsers`；Square 送 Square 容量 209），位置 5 送 **`ChannelDef.community ?? 0`**（新增可選欄位，整數 0..65535，編碼器拋錯驗證）；② `ChannelDef` 新增 `community?`（附完整註解：本服無社群模型，非 0 值無伺服器端授予途徑）；③ `BNB_CONFIG_FILE` `channels[]` 解析（`parseChannel`／`ALLOWED_CHANNEL_KEYS`）新增 `community`（0..65535，預設省略＝0）；④ 文件同步：[`../packets/02_SHARED_STRUCTS.md`](../packets/02_SHARED_STRUCTS.md)（SmartStream 補註欄位序＋S→C 12 說明）與 [`../packets/05_SC_CONNECT_AND_COMMON.md`](../packets/05_SC_CONNECT_AND_COMMON.md)（頻道 SmartStream 補註、`sub_4C1457` 進入檢查鏈五段門檻詳述、本服編碼段 eleventh-round 修正註記）。C→S 5／S→C 7 路由、S→C 12 鉗制 127、分頁籤過濾（前輪已修）全部不變。
- **新增 `tests/channel_select_tabs.test.ts`（+4 例）**：預設頻道（自由1/2、激戰1、交易聊天）community 全 0／位置 2 容量＝500/500/300/300・Square fallback＝209／顯式 `community: 7` roundtrip／community 65536＼−1＼1.5 拋錯／外部設定 `community: 3` 解析成功、`65536` 拒絕。既有 2 例 e2e 斷言（Phase 163 Square capacity、Phase 165 Square redirect）更正為新 wire 語義（解析位置 2/5、community 斷言 0）。**測試總數 464 → 468 pass／expects 2,330,945 → 2,330,974／13 檔。**
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **468 pass／0 fail／2,330,974 expects／13 檔**（~88 s）；**全新解碼實測** `encodeChannelListStream(buildClientChannels(loadConfig({}).channels))` → 5 筆：`自由頻道 1(capacity 500)`、`自由頻道 2(500)`、`激戰頻道 1(300)`、`交易聊天頻道(300)`、`祕密花園(209)`，**community 全 0、remaining = 0**；`bun audit` **0 漏洞／28 packages**。
- **文件完整性（第十一輪機器檢核）**：tracked md **34 檔**；**131 檔案連結＋226 錨點連結＝357 條相對連結、0 斷鏈**（本輪全倉重測；前輪 352 值為本輪前之歷史值）。
- **影響面聲明**：`server/src/data/catalogs.ts`、`server/src/config.ts`、`server/src/data/externalConfig.ts`（編碼器與設定解析）＋2 測試檔＋文件；**協定行為修正**（位置 2/5 語義從錯誤改為正確——先前等同所有頻道不可進入）。無資料庫、無認證、無 room 邏輯變更。
- **誠實聲明**：Docker 未實跑；Windows CA.exe 未實機驗證（閘門邏輯依 decompile 靜態判讀，未點按實測）；官方營運資料為重建/示範；無 LICENSE——皆維持不變。另：截圖中「激戰頻道 1」灰顯外觀未逐像素判讀，此處不宣稱解釋；`community != 0` 無伺服器端授予途徑（文件已註明）；S→C 10 修正未經實機點按驗證。


## 文件維護紀錄（2026-12-13 第十輪：GM/離線工具鏈深讀＋交易/聊天/IP 正規化/連線上限覆核；修正 1 項真實缺陷（reset-password 密碼強度政策旁路））
- **觸發**：使用者繼續重申同一四類竭盡式盤點指令。本輪聚焦**前九輪未深讀的 adminCli/GM 離線工具鏈、交易結算原子性、入口/權限邊界**。
- **修正（真實缺陷，已測）**：`adminCli reset-password <username> <newPassword>` 僅檢查上限 `MAX_PASSWORD_LEN`，**從未檢查最小長度**——GM 可將任一帳號密碼重設為 1 字元，低於伺服器登入/註冊強制的 `minPasswordLength`（Docker 預設 8），且繞過 `/lucci` 等 GM 指令的政策一致性。修正：重設前讀取 **與運行中伺服器一致的設定**（`loadConfig({})`＝`BNB_MIN_PASSWORD_LEN` env ＞ `BNB_CONFIG_FILE` `server.minPasswordLength` ＞ 內建預設，與登入/註冊路徑同一來源），低於政策即拒絕（`Password too short (min N characters per server policy)`）。HELP 文字同步標注。行為驗證：`tsc --noEmit` 0 錯誤；`bun test` **464 pass／0 fail／2,330,945 expects／13 檔**（全量重跑，無回歸）。
- **GM/離線 CLI 其餘命令覆核（無缺陷）**：`give-lucci`/`give-cash` 不限量（offline 修復工具之刻意設計；遊戲內 `/lucci` 有 `gmMaxGrantAmount` 上限，兩段邊界刻意不同）；`give-item` qty/days clamp（36500）；`ban` hours clamp（`MAX_BAN_HOURS`）；`send-memo` 控制字元過濾＋`MAX_MEMO_BODY_LEN`＋`maxMemosPerChar` 匣上限（`--force` 顯式覆寫）；`create-coupon`/`list-*` 皆界限化；`delete-account` 拒絕 guild master（須先 `disband-guild`）；`db-check` 跑 `PRAGMA integrity_check`/`foreign_key_check`；`backup` 走 `VACUUM INTO` 原子快照；**全命令參數化 SQL**（無字串拼接表名/值）。
- **交易結算（C→S 100 Exchange）原子性覆核（無缺陷）**：offer 於 settlement 交易內**重新驗證**（item_id／stack 數量／未裝備／未過期／屬於賣方）；雙方 Lucci 餘額＋`MAX_U32` 上限檢查；先刪後加（delete-all-then-grant）避免堆疊併單災難；`maxInventoryItems` 上限檢查拋例外→整體 rollback；確認位元（confirm）於 offer 改變時重置（防 bait-and-switch）；Lucci 調整走 `adjustLucci`（`MIN/MAX(0)` 夾值）；**無 await 於交易內**（bun:sqlite 同步 → 交易序列化原子）。
- **聊天/文字輸入管線覆核（無缺陷）**：所有廣播/聊天/megaphone/whisper 文字路徑皆過 `stripControlChars`＋長度 slice（`MAX_CHAT_TEXT_LEN`／`MAX_TARGET_NAME_LEN`／`MAX_BROADCAST_TEXT_LEN`）＋`filterChat`＋每帳戶滑動視窗限流；**昵稱含控制字元不可能存在**（註冊時拒絕）。
- **IP 正規化（normIp）覆核（無缺陷）**：`::ffff:a.b.c.d` 與 `::ffff:hhhh:hhhh`（hex-pair）雙形展開、`[...]` 去括號、大小寫統一 → TCP（remoteAddress）↔ UDP（relay src 綁定）比對不可能因格式誤差放行或誤擋；`isLoopbackHost` 僅接受 `127.0.0.1`／`::1`／`localhost`。
- **連線上限**：`maxConnections`（全域遍歷 session 計數）＋`maxConnectionsPerIp`（同 IP 遍歷計數，env `BNB_MAX_CONNECTIONS(_PER_IP)` 可調, 0=停用）於 `open` 即拒絕（`tcpConnectionsRejected` 指標＋立即 `socket.end()`）；`initKey` 強制 `& 0x0f`（CA.exe `key < 16` 硬約束）。
- **指標/日誌/不可否認性**：Prometheus 輸出僅固定 `service` 標籤（4 值），**無使用者標籤→無基數爆炸、無 PII**；text 日誌對 string 值＋event 名做 `[\x00-\x1f\x7f]` 替換，JSON 日誌靠 `JSON.stringify` 逸出控制字元——**兩種格式皆無 log 注入單行污染**。
- **影響面聲明**：本輪只動 **1 支源碼檔（`adminCli.ts`，防禦性檢查＋註解/HELP 文字）**；零測試變更；協定行為不變（admin CLI 為離線工具，非線協定）。`bun audit` 本輪實跑：**No vulnerabilities found（28 packages）**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **464 pass／0 fail／2,330,945 expects／13 檔**（~90 s）；`protocol_inventory` 22 pass／910 expects（隨全量套件）；前輪 CI 全綠（`89c434a`→`49071842486` success）。
- **文件完整性（第十輪收尾機器檢核）**：tracked md **34 檔**；**127 檔案連結＋225 錨點連結＝352 條相對連結、0 斷鏈**（heading slug 規則重現回驗）。
- **誠實聲明**：Docker 未實跑；Windows CA.exe 未實機驗證；官方營運資料為重建/示範；無 LICENSE——皆維持不變。

## 文件維護紀錄（2026-12-13 第九輪：全新克隆可重現性／測試穩定性／文件錯誤勘誤（34 vs 46）；零 src 缺陷）
- **觸發**：使用者第九次重申同一四類竭盡式盤點指令。本輪刻意聚焦**最終可重現性／穩定性／自述一致性**三類前輪未深究的維度。
- **全新檢查與結果**：
  - **全新克隆可重現性（終極完整性驗證）**：`git clone --depth 1`（branch HEAD `bb95f57`）→ `bun install --frozen-lockfile`（od 輸出「Checked 8 installs across 29 packages」；lockfile 28 個套件條目、全 integrity hash、全 `registry.npmjs.org`）→ `tsc --noEmit` **0 錯誤** → `bun test` **464 pass／0 fail／2,330,945 expects／13 檔**（fresh clone 實跑）——證明分支自含完整、無未入庫依賴；克隆已刪除。
  - **測試穩定性**：本次連續 **2 次**重跑（連同先前 5+ 次與 fresh clone）皆 464 pass／0 fail／2,330,945 expects；無任何 flake 跡象（e2e 埠號全隨機 ephemeral、0 fixed port 依賴）。
  - **路由器重審**：235 `case` 標籤機器複核 → **0 重複 case 標籤**；`noFallthroughCasesInSwitch` strict 全開（編譯期強制）。
  - **`clampInt`/`parseIntEnv`/`parseFloatEnv` 邊界**：`Number.isFinite`/strict regex/區間 clamp＋fallback → **NaN/Infinity 不可能入庫**；全 `LIMIT ?` 參數綁定皆 `clampInt`。
  - **認證／註冊軌跡**：登入每 IP 失敗視窗＋嘗試視窗（`isLoginRateLimited`/`allowLoginAttemptForIp`）；Argon2id 缺帳號仍先驗 DUMMY hash（防用戶枚舉）；2P 全數驗證後才踢舊連線（不洩漏 P1 token）；註冊 CP950 可編碼性＋碼點長度＋control-char 過濾＋rename card 原子消耗＋失敗回滾（無孤兒帳號）；**全數在本輪複核**。
  - **Interval/timer 生命週期**：`setInterval` 全數 `unref()`（orphanReap／idle／maintenance／probe・relay sweeper）；match/bomb timer 綁定房間生命週期並於 teardown 清除；**無遺留 timer 阻擋退出**。
  - **`bun run admin -- check-config config.example.json` 實跑**：`Config OK`（`fxAssets` 12/12；`rateLimits` 輸出齊全：loginWin=60s/fail=30/reg=20/dup=60、relayPeers=8192/ttl=60s/sweep=15s、probeSweep=15s 等）。
  - **repo 體積**：`.git` ≈ 107 MB（size-pack 92.76 MiB、garbage 0）——為刻意入庫之客戶端二進位資產（CA.exe/CA.exe.c/Fx/ids），非異常膨脹。
- **錯誤勘誤（本輪發現並修正，文件誠實更正）**：「全庫 **46 檔 md**」係誤計入 `server/node_modules/` 12 個相依套件 README；以 `git ls-files '*.md'` tracked 口徑重測＝**34 檔 md／126 檔案連結＋224 錨點連結（共 350 條）0 斷鏈**。修正：`README.md` 第六輪節、`server/README.md` 第六輪節、`MAINTENANCE_LOG` 第六輪條目皆加「第九輪勘誤」註記；現行計數全數同步（第九輪 tracked 精確口徑：126 檔案連結＋224 錨點連結＝350 條，0 斷鏈）。
- **裁定**：**零新缺陷、零 src 變更、零 test 變更**；本輪唯一變更為上述文件勘誤與現況段。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **464 pass／0 fail／2,330,945 expects／13 檔**（~90 s）；fresh clone 全綠；前輪 CI 全綠（`bb95f57`→`49069712005` success）。
- **誠實聲明**：Docker 未實跑；Windows CA.exe 未實機驗證；官方營運資料為重建/示範；無 LICENSE——皆維持不變。

## 文件維護紀錄（2026-12-13 第八輪：全新角度再掃——UDP 中繼內部／密鑰落盤面／輸出有界性／路由器機器審計／依賴與鎖檔完整性／文件錨點；零 src 缺陷）
- **觸發**：使用者第八次重申同一四類竭盡式盤點指令。本輪刻意**再換一組全新檢查角度**（不沿用第七輪的 SQL／交易／zip／regex 面）。
- **全新角度與結果**（現行樹掃描）：
  - **UDP 路徑完整審計**（`net/udp.ts` 566 行通讀）：Login probe（精確 4 B 閘＋每 IP 60 pps 上限＋TTL sweeper unref＋datagram ≤4096 B＋CRC8 界檢）；P2P relay（8 B 路由標頭界檢／srcAuthKey active-TCP-session＋來源 IP 雙驗證／peer 表 **MAX_UDP_RELAY_PEERS** 上限＋TTL sweep＋同 sub net flow PPS 視窗／dst 必在 peers 且同 channelId+roomId／type=4 keep-alive 靜默 ack／relay payload 皆 CRC 驗 frame／frame 級例外隔離不倒 listener）——**全路徑有界、無未授權中繼、無放大**。
  - **密鑰落盤面**：全庫 logger/console 呼叫盤點——無任何 password/token/authKey/privateKey 落盤；`console.*` 僅 `index.ts`（bind 資訊）／`adminCli`／`tools`（CLI 輸出）／`makeMultisvr`（URL 輸出 host/port 非密）；HTTP `/metrics` 401 路徑回寫 `www-authenticate` 無洩漏；**0 密鑰洩漏面**。
  - **輸出有界性（DoS）**：packet 讀取界檢（`PacketReader.check()`）→ RangeError→`onError`→`metrics.malformedPackets`；Dispatch FIFO 佇列 `MAX_DISPATCH_QUEUE_DEPTH=256` 超界即斷線；聊天／備忘錄／速率每帳戶滑動視窗；S→C 大封包僅寫入 `MAX_RX_PACKET_LEN`(131,070 B) 界；**全路徑有界**。
  - **資源有界餘項**：SQLite `busy_timeout`（clamp 100..60_000）／`foreign_keys=ON`／`wal`／開檔 0600 best-effort；`authTokens` 上限 `maxTokens`＋TTL；Argon2 參數 clamp（memory 4096..1,048,576 KiB／time 1..20）＋低於 19456/2 啟動警告；**全數有界**。
  - **調整性函數界限**：`adjustLucci`＝`clampInt(delta, 0, ±MAX_U32)`＋SQL `MIN(?, MAX(0,…))` 雙保險（不會負 Lucci、不會超 u32）；所有 `LIMIT ?` 綁定參數皆經 `clampInt`（getTopCharacters 3/1..100／memos 255/1..500／guild page size 1..500／guilds 1..1000_000 頁）；**無未界限查詢**。
  - **路由器機器審計**：`case N:` 標籤 **235 個** → 200 個 fall-through 群組 → 全部為「有處理器」或「A 類文件化 NO-OP（33 個）＋群組 fall-through 共用處理器」，機器比對 **0 個未文件化靜默 opcode**（`324` 為 A 文件化 NO-OP 內帶 session 重設邏輯）；`default:` 僅 debug log。
  - **依賴與鎖檔完整性**：`bun.lock` 全部 integrity hash、`resolved` 全 `registry.npmjs.org`、無第三方 registry；`package.json` **0 個** install/preinstall/postinstall lifecycle 腳本；runtime 依賴僅 `iconv-lite@^0.7.3`（lock 內含 integrity）；`bun audit` **No vulnerabilities found（28 packages）**；**供應鏈面乾淨**。
  - **測試自檢**：`.skip`／`.todo`／`xit`／`xdescribe` **0**；tautological `expect(1).toBe(1)` **0**；僅 1 處 `toBeTruthy`（非關鍵存在性斷言）；**斷言未削弱**。
  - **文件完整性（全新機器檢核）**：md `#anchor` 機器解析（heading slug 規則重現）→ **0 斷鏈**；tracked 精確口徑（第九輪重測）：**34 檔 md／126 檔案連結＋224 錨點連結＝350 條、0 斷鏈**；編輯後 md 表格 pipe 審計 → **0 偏差**（書中新增之 README 錨點已由同一腳本回驗）。
  - **機密掃描（repo 全樹）**：`BEGIN PRIVATE KEY`／`AKIA…`／`ghp_`／`xox*`／`sk_live_` **0**（僅歷史稽核文件與 `.env.example` 官方範本的正當提及）。
  - **`127.0.0.1`**：全數為預設值/註解/工具參數（`makeMultisvr` 範例、`smokeProbe` 預設、`isLoopbackHost` 判斷），無不當寫死。
  - **零暫時檔入庫**：`git ls-files` 139 檔無 .db／coverage／.log／.env（唯一 `.env*` 為 `.env.example` 官方範本）。
- **裁定**：**零新缺陷、零 src 變更、零 test 變更。** 故「實作完整」之結論維持——已窮盡式確認；無需造出任何修補。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **464 pass／0 fail／2,330,945 expects／13 檔**；`tests/protocol_inventory.test.ts` **22 pass／910 expects**；前輪 CI 全綠（`49068120766` afe8dd8）。
- **誠實聲明**：Docker 未實跑（環境無 docker）；Windows CA.exe 未實機驗證（decompile 推斷）；官方營運資料為重建/示範；無 LICENSE——皆維持不變。

## 文件維護紀錄（2026-12-13 第七輪：全新視角重驗——SQL 注入／交易完整性／zip-bomb／正規表示式／指標 timing-safety／前端供應鏈；零 src 缺陷；`.dockerignore` 補 `.git`）
- **觸發**：使用者第七次重申同一四類竭盡式盤點指令。本輪刻意**不沿用前六輪結論**，改以往輪未深入的攻擊面逐類檢查。
- **新角度與結果**（現行樹掃描，非複誦舊紀錄）：
  - **SQL 注入**：全庫模板字面 SQL 掃描 → 唯一插值點皆為白名單／識別字守衛：`marketOrderClause(sortType)` 僅回傳 4 種固定 `ORDER BY` 字串；`adminCli stats` 之 `${table}` 有 `/^[A-Za-z_][A-Za-z0-9_]*$/` 守衛；LIKE 萬用字元一律 `escapeLike`＋`ESCAPE '\'`；`json_each(?)` 參數化 id 陣列；**0 可注入點**。
  - **交易完整性（金流/道具）**：逐個核對 17 處 `adjustLucci`/`adjustCash` 呼叫點——商店購買（shop.ts 交易包覆）、禮物購買（交易包覆）、續期（交易包覆）、售出回收（交易包覆）、qmark（交易包覆）、交易結算含交易稅（room.ts 交易包覆）、結婚戒指費用／公會建立／任務獎勵／megaphone（皆 `db.transaction` 包覆）；餘 GM `/lucci`（管理員指令，記 log）與 game brick 獎勵（單筆加點、無跨列相依）可接受；**未發現非交易多筆寫入**。
  - **zip/pack bomb**：`SmartStreamReader` inflate 以 `maxOutputLength` 綁定預期 rawLen；pack ZIP central directory 16 MiB 上限、member uncompressed 256 MiB 上限、slice 總量上限、stored/deflate 路徑皆逐段驗長；**無未限制解壓路徑**。
  - **Catastrophic regex backtracking**：全庫 regex 巢狀量詞啟發式掃描（`(...+)+` 類）→ **0**。
  - **/metrics Bearer 驗證**：SHA-256 digest＋`timingSafeEqual`；非 loopback 未設 `BNB_METRICS_TOKEN` 會在啟動安全警告清單被列出（`collectInsecureConfigWarnings`，advisory 非硬性拒絕——誠實區分）；**timing-safe**。
  - **綁定/輸入消毒**：`MAX_RX_PACKET_LEN=0x1FFFE` 與 CA.exe.c（`446385`、`764148`；`0xA569`/`0x5A`/`0x96CA5395`/`0x71B18589` 遮罩逐一在 `CA.exe.c:670173..670298` 核對一致）；`PacketReader` 每次讀取界檢（RangeError→`onError`→`malformedPackets`，session 不當機）；`str()` 超 `0x7fff` 走 u16(0) 安全降級；CP950 字串全量 length-prefix。
  - **CI/供應鏈**：CI workflow 兩支 action 皆 pin commit SHA＋least-privilege `contents:read`＋frozen lockfile＋timeout；**本輪實跑 `bun audit`：No vulnerabilities found（28 packages）**；`.gitattributes` 標記全部二進位資產與 text eol=lf；`.gitignore` 覆蓋 node_modules／coverage／*.db／.env；**本輪新增**：`server/.dockerignore` 補 `.git`（build context 縮減＋避免 git 目錄進入 daemon context；Dockerfile 本來就只 COPY 明列檔案，行為不變）。
  - **容器**：compose `read_only`＋`no-new-privileges`＋`cap_drop ALL`＋tmpfs；`/app/data` 為 bind mount（`./data`，UID 1000 權限註明於註解）故唯讀 rootfs 下 SQLite 仍可寫；Docker 仍**未實跑**（本環境無 docker 指令），不宣稱。
  - **TypeScript**：`strict`＋`noUnusedLocals`＋`noUncheckedIndexedAccess` 全開，`tsc --noEmit` 0 錯誤。
- **裁定**：**零新缺陷、零 src 行為變更**；唯一變更為 `.dockerignore` 增列 `.git`。§A 33 NO-OP／§B 132 刻意不送／§C 4 類裁定／§I 8 項環境限制不變。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **464 pass／0 fail／2,330,945 expects／13 檔**（~91 s）；`protocol_inventory` 22 pass／910 expects；前輪 `e740506` CI **`49065836504`＝success**（本輪僅 `.dockerignore`＋本條目，docs-only／非程式碼變更）。test LOC／src LOC／coverage 數值與上輪一致（零程式碼變更）。
- **誠實聲明**：Docker 未實跑；Windows CA.exe 未實機驗證（decompile 推斷）；官方營運資料為重建；無 LICENSE——皆維持不變。
- **收尾/整理（2026-12-13 同日稍晚）**：① `c9c8f69`：修正本條目兩處表述（`/metrics` 非 loopback 缺 token 為啟動**警告**非硬性拒絕；`bun audit` 改為本輪實跑 **0 漏洞／28 packages**）；② `3f9fcb6`：`server/README.md` 新增第七輪 Verification status 段＋TOC 錨點、根 README 新增第七輪現況段；`docs/SERVER_AUDIT.md`（3 處）與 `docs/inventory/I_ENV_LIMITS.md`（1 處）「#152 現行值」改「#152 為當時值」（數字與歷史不動）；全庫 md **333 條相對連結 0 斷鏈**（第九輪以 `git ls-files '*.md'` tracked 精確口徑重測：檔案連結＋跨檔錨點＝**334 條**；含同頁錨點 16 條之完整計數為 **350 條**（126 檔案連結＋224 錨點連結）；兩者皆 0 斷鏈）。CI `9d02c03`→**49067405594** success、`c9c8f69`→**49067577898** success、`3f9fcb6`→**49067832413** success（皆 push 觸發）；本條目之後最終重跑：`tsc --noEmit` 0 錯誤、`bun test` 464 pass／2,330,945 expects／13 檔、工作樹乾淨。

## 文件維護紀錄（2026-12-13 第六輪：四類竭盡式全庫複核＋SmartStream 表格斷裂修復＋現行值文件同步）
- **觸發**：使用者第六次重申同一四類竭盡式盤點指令（「未知／有疑慮／硬編碼／缺失未實作——竭盡所能徹底弄清並實作完整，完畢後再確認是否真的完整且無誤無疑慮並做整理」）。
- **修復（文件結構）**：`docs/packets/02_SHARED_STRUCTS.md` 上輪（`9464650`）新增的「`S→C 10 頻道大項目欄位序`＋客戶端改寫規則」區塊被插入在 SmartStream 表（`| S→C Opcode | 處理函式 | …`）的 `| 10 |` 與 `| 11 |` 列之間，導致表格斷裂（後續列不再渲染為表格）。本輪將該區塊移至文末獨立節（`## SmartStream 表補註：\`10\` 伺服器／頻道清單表欄位序`），表格復原為單一連續表格；repo-wide markdown 表格 pipe 審計 **0 偏差**。
- **修復（文件現行值）**：`9464650`（選服分頁籤）與 `f71b401`（Square 335/336/338）、`61504f1`（市集到期 289）未同步現行值區塊——已全部更新：README 快速開始與新增「現況（2026-12-13，第六輪…）」節、`docs/AUDIT_LOG.md`、`docs/EXHAUSTIVE_INVENTORY.md` 頂部現行值、`docs/SERVER_AUDIT.md`、`FINAL_AUDIT_REPORT.md`（3 處）、`server/README.md`（TOC＋新增 Verification status sixth-round 節）、`docs/inventory/SUMMARY.md`（TS 檔/行 39/36,907→45/37,413；S→C 已發送 199→**204**＝unique literals **194**（含 smokeProbe `0`；S→C 193）＋11 變數呼叫點；204/204 皆文件化）。歷史戳記一律不改寫。
- **機器全量重驗（現行樹，全部重跑而非沿用舊結論）**：
  - 疑慮語彙／禁用語彙（`TODO|FIXME|HACK|XXX|placeholder|stub|notImplemented|tbd|workaround|未確認|疑似|存疑|待確認`）：src＋tests **0** 真實命中（命中皆為協定欄位名／正規字面）。
  - `as any`／`@ts-ignore`／`@ts-expect-error`／`eslint-disable`：**0**（僅 `protocol_inventory.test.ts` 守衛 regex 字面）。
  - `Math.random`：src **0**（僅 `crypto_codec.test.ts`／`protocol_inventory.test.ts` 測試內用於守衛斷言，CSPRNG-only 設計不變）。
  - 全空 `catch {}`（單層大括號掃描）：**21 處**全數為註解標注之資源關閉競態／best-effort rollback／選用資產名稱解析／fatal 退出路徑——無任何靜默吞錯（上輪記載「58 處皆有處置」，本輪以機器計數精確化區分「全空」與「有 body」）。
  - exported 符號機器交叉引用（src↔src＋tests）：**0** 個僅定義未引用。
  - 非零數字 `.u8/.u16/.u32(<n>)` 字面：逐處複核皆為具註解 sentinel／協定常數（coupon `99=ErrorCoupon`、memo `14/15`、social `10/11/12/14/15`、shop `17/27`、room trade `10`）。
  - 硬編碼外部端點／機密：**0**（僅 loopback 預設；`BNB_*` 環境覆寫；`.env.example` 53 個唯一 `BNB_*` 鍵涵蓋全部公開變數，`BNB_PUBLIC_HOST` 為註解化 legacy 別名保留）。
  - `ServerConfig` ↔ `EconomyConfig`／`SettlementConfig`／`RateLimitConfig`／`ChannelDef`／`ShopItemDef`／`MapDef`／`QuestDef` 介面 ↔ `externalConfig.ts` `ALLOWED_*` 白名單 ↔ `config.example.json`：**逐鍵機器比對全等**（0 缺漏／0 多餘）。
  - metrics：`# TYPE` **44**＝11 gauge／33 counter；無重複；33 counter＋11 gauge 全數至少 2 處引用（by-name 機器掃描）。
  - `schema.sql`：**18 表／20 索引**；`bun.lock` `--frozen-lockfile` ✓（29 packages）；`check-config config.example.json` → `Config OK`（`fxAssets` 12/12）。
  - Markdown：全庫 **46 檔 md**（**第九輪勘誤**：此數係誤計入 `server/node_modules/` 12 個相依套件 README；tracked 文件實為 **34 檔 md**）；相對連結 **332 條 0 斷鏈**（第九輪 tracked 重測＝**350 條（126 檔案＋224 錨點）0 斷鏈**）（code span 假陽性 8 處另計）；表格 pipe 審計 **0 偏差**；docs/packets 對 S→C 已送 opcode **204/204 皆有列舉**。
  - 最近 4 commit 新增路徑之測試覆蓋：`squareRefresh.ts`（S→C 335/336/338）→ e2e **Phase 229**（equip→335、title-ticket→336、guild create/quit→338，對 Square 端入站與自己 socket）；`market.ts` 289 推播 → e2e **Phase 228**；`exchangeTaxBps`（S→C 129 case 14）→ e2e **Phase 42**；選服分頁籤（`tabSlot`／group 18／clamp）→ **`tests/channel_select_tabs.test.ts`（9 例，非 Phase 編號）**＋e2e 2 例修正（`Phase 164` shared Square、`Phase 166` crash-dump 改用 `channelWireIdentity`）。
- **裁定（無需實作者）**：① `handleRaceCheckpoint`（`C→S 129` race checkpoint）— CA.exe 無伺服器端 lap 排名路徑，維持設計性 NO-OP；② Square(120) 對全部分頁籤隱藏 — 刻意設計；③ `S→C 337/339+` 未由伺服器合成 — 無客戶端等待路徑；④ §I 8 項環境限制（Windows 實機／Docker／官方營運資料／LICENSE）不變。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **464 pass／0 fail／2,330,945 expects／13 檔**（88–92 s）；coverage lcov 重生 **94.56% line（23,946/25,323）／96.55% function（1,372/1,421）／files＝44**／DA:0 **1,377 行／21 檔**；src LOC **37,413**（**45 檔**；+schema.sql）／test LOC **53,015**／e2e LOC **47,442**；`bun install --frozen-lockfile` ✓；`check-config` → `Config OK`；工作樹變更：本條目涉及之 docs 檔（無 src、無 test）。
- **CI 預期**：本輪 docs-only commit 推送後 `build-and-test` 應綠（前輪 `9464650` CI run `49063754515` success）；真機 CA.exe 驗證仍缺（不宣稱）；Docker 仍不宣稱；無 LICENSE 不變。

## 文件維護紀錄（2026-12-13 第五輪：補齊交易稅（ExLucciTax）實作＋文件全面同步）
- **觸發**：使用者第五次重申同一四類竭盡式盤點指令。本輪自「文件對齊」進至「缺失未實作」修補：`S→C 129` case 14（`ExLucciTax`）此前為**客戶端已支援但伺服器從不送出**的協定訊息——已完整實作。
- **協定事實（源碼逐字核對）**：`CA.exe.c` `sub_5C6916` case 14（`CA.exe.c:403459` 起）依序讀取 `str name`（`sub_723680` → `sub_7231A0`，u16 長度前綴字串）＋ `u32 amount`（`sub_722990`）＋ `u32 tax`，`v62 - v63` 作為第三個 `%d` 引數由客戶端自算。`csysstr.ssd` 實解確認 `ExLucciTax` 存在（`@22696`）。
- **實作（opt-in，預設 0＝行為完全不變）**：
  - `economy.exchangeTaxBps`（`0..5000`）：新增 `EconomyConfig` 鍵（`src/config.ts`），`BNB_EXCHANGE_TAX_BPS` 環境覆寫、`externalConfig.ts` `ALLOWED_ECONOMY_KEYS`（40→**41**）＋`readOptInt` 解析、`config.example.json`（新增 `"exchangeTaxBps": 0`）、`.env.example`、`adminCli check-config` 輸出新增 `exTax=` 欄位。
  - `room.ts handleExchangeAction` 結算路徑：兩筆 `u32` 讀出後**同一 sqlite transaction 內**對 `exchangeTaxBps > 0` 的受稅方逐筆扣稅（稅額＝floor(creditedLucci × bps / 10_000)，直接銷毀），`nextLucciA/B` 與 `MAX_U32` 上溢檢查、`adjustLucci` 增量同步調整；結算成功後對每位實際受稅方逐一送出 `S→C 129` case 14（`str 對手 nickname, u32 毛入帳 lucci, u32 稅額`）；`logger.info("exchange_tax_collected", …)` 留痕；balance-push 條件擴為 `offA.lucci !== offB.lucci || taxA > 0 || taxB > 0`（修正對等互供時稅後餘額變動不推播的邊界）。
  - 預設 `exchangeTaxBps = 0` → 與先前行為逐 byte 一致（現有 Phase 20/23/41/44 交易例全綠印證）。
- **測試**：新增 `e2e_server.test.ts` **Phase 42**（415 ms）：① 雙方各供 1,000/400 Lucci、10% 稅 → 結算後雙方餘額精確扣稅、雙方各收 case 10＋case 14（gross/tax 逐欄斷言、對手 nickname 斷言、DB 餘額斷言）；② 單向 500 Lucci 供予 → 僅受稅方收 case 14（50）、未受稅方 150 ms 內無 case 14、DB 餘額斷言。`Phase 102` 例之 `economy` 鍵數 40→**41**；`protocol_inventory` 白名單計數 40→**41**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **453 pass／0 fail／2,330,515 expects／12 檔**；`protocol_inventory` 22 pass／909 expects；lcov 重生 **94.54% line（23,857/25,234）／96.54% function（1,367/1,416）／files＝43／DA:0 1,377 行／21 檔**；`check-config config.example.json` → **Config OK**（`fxAssets` 12/12）；src LOC **37,228**（**44 檔**）／test LOC **52,485**／e2e LOC **47,148**。
- **文件同步（現行值區塊，歷史不改寫）**：README（快速開始、測試/覆蓋率/原始碼三節、config 維度）、server/README（驗證狀態節＋env 表新增 `BNB_EXCHANGE_TAX_BPS`）、FINAL_AUDIT_REPORT、EXHAUSTIVE_INVENTORY、SERVER_AUDIT、AUDIT_LOG、packets/06（`129` 列補 `14` 格式與私服送出條件）、packets/09（e2e 行數）、tests/protocol_inventory 註解。
- **CI 預期**：`feat` commit 推送 → CI `build-and-test`；真機 CA.exe 驗證仍缺（不宣稱）；Docker 仍不宣稱；無 LICENSE 不變。

## 文件維護紀錄（2026-12-13 交易（Exchange）子系統協定對齊複核＋外部資產整體性加驗）
- **觸發**：使用者第四次重申「再三交叉確認盤點全庫未知／有疑慮／硬編碼／缺失未實作之處」。本輪重點自全庫廣度掃描轉向交易（Exchange）子系統細粒度協定對齊，並補跑外部資產整體性檢查。
- **交易子系統對照（`CA.exe.c` ↔ `docs/packets/06` ↔ `server/src/handlers/room.ts`）**：
  - `sub_5C6916`（`S→C 129`）case→字串（`CA.exe.c:403022` 起逐 case 機器抽取）：`1 ExUnlocked`、`2 ExUnlockPlzInvite`、`3 ExUnlockWait`、`4 ExConfirm`、`5 ExWaitToConfirm`、`6 ExCanceled`、`7 ExReset`、`8 ExExchangePressed`、`9 ExWaitExchange`、**`10`＝開 `CExchangeSuccessDlg` 對話框（無字串）**、`11 ExLeaved`、`12 ExJoined`、`13 ExResetOnError`、`14 ExLucciTax`、`15 ExExceededLimit`、`16 ExAlreadyHave`、`17 ExIllegalLucci`、`18 FullOfItemBagOfOpposite`。伺服器僅送出 `4`/`6`/`10`，逐一對照行為一致（`10`→交換成功對話框路徑）。`docs/packets/06` 之 `129` 列已逐 case 重寫為完整列舉＋註明本私服僅送出 `4`/`6`/`10`。
  - `sub_4D185E`（`S→C 76`，opcode 70 `C→S`）：case→字串為 `0 AskExIgnoreAll`、`1 AskExAnswerYes`、`2 AskExAnswerNo`、`4 NoAvailableExchangeSlot`、`5 AskExNoUser`、`6 AskExCantAsk`、`7 AskExCantEnter`、`8 AskExBusy`、`9 AskEx2PUser`（`9` 走 `dword_8D1928 != 0` → `AskEx2PUser`）。docs `05` 之 `76` 列已對齊：`9`＝`str name`（2PUser／`AskEx2PUser`），**字面記法已與二進位 format key 一致**。另以 `decodeSsdFile`＋`decodeCp950` 實解 `csysstr.ssd`：`AskEx2PUser`／`AskExBusy`／`AskExAnswerYes`／`ExUnlockPlzInvite`／`ExAlreadyHave`／`ExIllegalLucci`／`FullOfItemBagOfOpposite` 皆存在；`AskExIgnoreAll`／`AskExRespondDeny`／`NoAvailableExchangeSlot`／`ExExceededLimit` 在 `csysstr.ssd` 中**未命中**（可能為客戶端內部硬編碼或不同字串表來源；未予斷言，僅記錄實測）。
- **外部資產整體性加驗**：`Fx.idd.zip` `unzip -t` **No errors detected**；根目錄 `csysstr.ssd`（82,481 B, adler32 `0xc240d0ce`）、`filterstr.ssd`（173 B, `0x76064a25`）、`fxdynimginfo.ssd`（166 B, `0x74e84256`）、`multisvr.ssd`（74 B, `0xcf451835`）經 `decodeSsdFile` **全數解碼成功**；`bun run make-multisvr -- --host 127.0.0.1 --port 3838` 重新產生 `data/multisvr.local.ssd` 與舊檔 **byte-exact**。
- **供應鏈加驗**：`bun audit` → **No vulnerabilities found（28 packages）**；`git fsck --full` **無 dangling commit/tree 損壞**（僅 dangling blob，HEAD 與 branch 正常）。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,330,361 expects／12 檔**（90.0 s）；`protocol_inventory` 22 pass／908 expects；`check-config config.example.json` → **Config OK**。**工作樹變更：`docs/packets/05_SC_CONNECT_AND_COMMON.md`、`docs/packets/06_SC_LOBBY_ROOM_GAME.md`、`docs/inventory/MAINTENANCE_LOG.md`**。
- **CI 預期**：此 docs-only 變更將以 docs commit 推送；真機 CA.exe 驗證仍缺（不宣稱）。

## 文件維護紀錄（2026-12-13 竭盡式全庫複核：未知／疑慮／硬編碼／缺失四類全量重驗）

- **觸發**：使用者要求「再三交叉確認盤點全庫未知／有疑慮／硬編碼／缺失未實作之處，竭盡所能弄清楚並實作完整，完畢後確認完整無疑慮並整理」。本條目為逐類機器掃描＋源碼逐處複核之結果；**零行為變更**（僅 4 處註解補充，`git diff` 皆為註解行）。
- **逐類結果**：
  - **未知／疑慮語彙**：`assume|guess|unknown|probably|推測|猜|未確認|存疑|疑似` 全庫 grep → 僅協定欄位名（`unknownHeader` 類）與 `normIp(...) || "unknown"`、`NotRegisteredUser` 等合法字面；src 內 **0 處**待解疑慮、**0 處**佔位待辦。
  - **禁用語彙**：`TODO|FIXME|HACK|XXX|placeholder|stub|notImplemented|tbd|workaround` → 全庫 **0** 真實命中（命中皆為字串字面或 `missingSprites` 類偵測變數名）。
  - **`as any`／`@ts-ignore`／`eslint-disable`**：src＋tests **0** 真實命中（僅 `protocol_inventory.test.ts` 內之守衛 regex 字面本身；Phase 199 亦機械強制為 0）。
  - **空 `catch {}`**：**58 處**全數具明確失敗處置（旗標 `ok=false`／fallback 回傳／`metrics` 記數／`close()`／註解佐證），無任何靜默吞錯。
  - **死代碼**：全庫 exported 符號機器交叉引用（src↔src＋tests）→ **0** 個僅定義未引用之 export；`noUnusedLocals`／`noUnusedParameters` 開啟且 `tsc --noEmit` 0 錯誤；handler↔router 派遣完整性由 Phase 198 守衛機械保證。
  - **`Math.random`**：0 命中（CSPRNG-only；Phase 199 守衛）。
  - **硬編碼外部端點／金鑰／密碼**：**0**（僅 `127.0.0.1`／`0.0.0.0` loopback 預設；對外位址一律 `BNB_PUBLIC_IP`；機密掃描僅命中測試內 `newSecret99`）。
  - **數字 magic number**：`.u8/.u16/.u32(<數字>)` 全庫逐處複核 → 非零字面皆為 sentinel 或協定常數且**同行或相鄰行具註解**；唯一 4 處裸 sentinel 已補註解（見下）。
  - **coupon 錯誤碼（`S→C 205` `sub_588A62`）二進位對帳**：自 `CA.exe.c` 抽出逐 case→字串映射並與伺服器註解逐一比對，發現註解缺列 `7=InvalidIDCoupon、8/16=CantUseCoupon、a2>99 → ErrorCoupon`；`expandPackageItems` 例外路徑裸送 `u8(99)` 與 `twCode` fallback `99` 無佐證註解。**客戶端 `case 99` 確為 ErrorCoupon 通用錯誤對話框**（`default:` 同走 LABEL_148 ErrorCoupon）。已補齊註解與 `a2>99` 說明；**行為不變**（coupon e2e 斷言精確碼，8 例／1,555 expects 全綠）。
  - **config 維度**：`ServerConfig` 51 個鍵**全數**於 src 外 config.ts 被讀取（機器逐鍵掃描）；`config.example.json` 110 個鍵**全數**落在 `ALLOWED_*` 白名單（Phase 189 守衛；`bun run admin -- check-config config.example.json` → `Config OK`，`fxAssets` 12/12）；`.env.example` 與 `BNB_*` 引用一一對應（`BNB_CONFIG_FILE`／`BNB_PUBLIC_HOST` 為註解化 legacy/明示條目，刻意保留）。
  - **metrics 維度**：`WorldMetrics` 33 個 counter **全數**於 src 有 `metrics.<name>` 命中（機器掃描，`mapTileRejected` 39 處等）；`/metrics` `# TYPE` **44 行＝11 gauge／33 counter**（Phase 186 1:1 守衛）。
  - **DB 維度**：`schema.sql` **18 表／20 索引**；FK↔索引左端覆蓋由 Phase 195 守衛機械保證。
  - **文件維度**：全庫 34 檔 md、342 條相對連結**全部可解析**（16 處 regex 假陽性全為 code-span/表格欄位標注）；34/34 md 檔皆被引用（零孤立）。
  - **依賴／建置**：`bun install --frozen-lockfile` ✓（29 packages，8 installs no changes）；CI workflow（checkout/setup-bun 以 commit SHA 釘選、`contents: read`、concurrency 取消過時執行）複核無異常；Dockerfile 靜態複核（非 root `bun` UID、read-only rootfs compose、`cap_drop ALL`、HEALTHCHECK TCP+UDP probe）；`bun.lock` 與 `package.json` 一致。
- **修正（4 處註解，零行為變更）**：
  1. `handlers/shop.ts` — `S→C 205` 錯誤碼註解擴充為完整 TW map（含 `7=InvalidIDCoupon、8/16=CantUseCoupon、99=ErrorCoupon` 與 `a2>99` 歸屬）；`expandPackageItems` 例外路徑 `u8(99)` 補「ErrorCoupon 通用錯誤對話框」註解；`twCode` fallback `99` 補註解。
  2. `handlers/lobby.ts` — `handleDirectInvite` 無目標/頻道路徑 `u8(5)` 補 `// sub_4D185E case 5: AskExNoUser`。
  3. `handlers/room.ts` — `handleExchangeAction` 取消交換路徑 `u8(6)` 補 `// case 6 (sub_5C6916): ExCanceled`。
  4. `handlers/social.ts` — `handleListMemos` `u8(15)` 補 `// code == 15: memo list (sub_49CDCF)`。
- **數值勘誤（誠實更正）**：本檔 2026-12-13（S→C 11）條目記載 `bun test` ＝ **2,330,357 expects**；本輪兩次全新實跑（含 comment-only 改動後重跑）皆為 **452 pass／0 fail／2,330,361 expects／12 檔（88.3–88.5 s）**。`2,330,357` 應為當時中間態數值；現行值以本條目為準，歷史條目其餘戳記不改寫。
- **現行值（本輪實測）**：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,330,361 expects／12 檔**；src **37,181 行／44 檔**；tests **52,358 行／12 檔**；`bun install --frozen-lockfile` ✓；`check-config config.example.json` → `Config OK`（`fxAssets` 12/12）；coupon e2e 8 例全綠；CI `arena/4d7fcb9c-bnb-tw-34` 前次 push（`baa7d16`）**success**。
- **lcov 重生（本輪，`--coverage-reporter=lcov`）**：**94.54% line（23,829/25,204）／96.54% function（1,367/1,416）／files＝43**；lcov `DA:0` **1,375 行／21 檔**（與 `20dee91` 整理輪一致、優於 `#152` 之 94.43%／1,404；`#152` 值僅作歷史留存）。`coverage/` 為 `.gitignore` 產物，驗後已刪。
- **Fresh-clone 可重現性（本輪）**：`git clone --depth 1`（branch HEAD）→ `bun install --frozen-lockfile` ✓（29 packages）→ `tsc --noEmit` **0 錯誤** → `bun test` **452 pass／0 fail／2,330,361 expects**（89.7 s）→ `check-config config.example.json` → **Config OK**；clone 已刪除。
- **實例實跑加驗（本輪，臨時 DB `data/livecheck.db`，驗後已刪）**：
  1. `/health` → **HTTP 200**（`{"status":"ok","protocolVersion":34,...}`）；`/metrics`（JSON 預設）→ 200、`counters` 全欄位輸出；`/metrics?format=prom` → **200、44 `# TYPE`、`bnb_schema_version 3`、`bnb_oversized_packets_dropped_total` 在列**。
  2. 啟動後 `tcpConnectionsAccepted=3`／`framingErrors=3`：為 Arena preview 基礎設施對新偵測埠之 TCP 探測（送入非協定位元組）被 framing 閘正確拒絕並計數——**預期行為、非缺陷**，且證明觀測鏈有記錄。
  3. 登入（自動註冊新帳號）→ `S→C 4`（authKey）→ `S→C 11` ✓ → 商城埠（3841）`C→S 37` 認證 → 回覆 opcodes **`64,65,66,201,196,198,199,16`**（與文件逐項一致）→ `C→S 284` 兌換 `WELCOME2026` → **`S→C 205 code=1`**（成功：`itemId=1001 qty=10 days=0`，payload `remaining=0`）→ 同帳號再兌換 → **`code=2`（UsedCoupon，對應 `sub_588A62 case 2`）**，與本輪 coupon 錯誤碼對帳結果完全吻合。
  4. `S→C 14` deny/kick 語義對照：文件已記載真實 TW v34 客戶端 slot 50 `ret 4` no-op（私服自用提示、客戶端無感）——本輪 Spot check 文件與 `CA.exe.c` 一致，無需變更。
  5. Docker：本環境仍無 `docker`/`podman`（`command not found` 複核）；Dockerfile 維持靜態審核狀態。
- **複核結論**：四類「未知／疑慮／硬編碼／缺失」全庫複核後，**新增可修缺陷：0**；可補強處僅上述 4 處註解（已修）；其餘所有命中皆為已文件化之協定值、刻意 fallback 或外部限制（§C 14 項／§I 8 項，皆非缺陷）。repo 維持可發佈狀態。
- **明確未完成／外部限制（不虛報，維持原裁定）**：
  1. **無 Windows 實機驗證**（CA.exe 端對端 GUI 未實跑；僅協定級 E2E＋二進位靜態對照＋一次實例實跑登入流含 S→C 11 放行驗證）。
  2. **無 LICENSE 檔**（授權條款由擁有者裁定，本輪不擅自新增）。
  3. **Docker build 未實跑**（沙箱無 docker daemon；僅靜態審核＋`--frozen-lockfile` 驗證）。
  4. **官方營運資料**（catalogs／經濟／獎池為重建/示範；`.ssd` 官方簽章不存在，僅 CRC/表結構）。
  5. **SSO／金流／官方 IdP** 無法補齊（無金鑰）；Beanfun 為本機 dev 預設。
  6. **expect 數**隨測試增減而變動；本條目 2,330,361 為本輪實測值。

## 文件維護紀錄（2026-12-13 實機登入「傳輸中」遮罩卡死 → `ErrBadNetwork` 根因修復；S→C 11 主動送出）

- **實機回報**（3 張真實 CA.exe 截圖）：1P 登入畫面按「確認」後，「傳輸中」（`Dlg_LO-Wait`）遮罩倒數卡住（畫面 05→07），逾時後彈出「**公告：網路連線狀態不穩定**」並留在登入畫面；帳號在私服上可登入、TCP 握手與 `S→C 4` 皆正常送達。
- **根因裁定（源碼逐行，TW v34 `nation=8`）**：客戶端全鏈路探測／`S→C 5`／`C→S 365` 皆 `HasFlag(25)`（`sub_6550AD`，TW 旗標集不含 25）閘控——遮罩**不依賴 UDP**；逾時訊息對照 `csysstr.ssd` 實測解密：顯示文字「網路連線狀態不穩定」＝ **`ErrBadNetwork`**（`case 5`：逾時且遮罩 `state != 1`）；`ErrNoUDP`＝「無法完成UDP設定」（`case 4`：遮罩 `state == 1` 逾時，本案未達）。遮罩狀態機（`sub_5D2D3C` → `sub_489587` 建罩、`sub_4894A8` 歸零 state、`sub_5D5042` 成功路徑呼叫 `sub_489435` state `0→2`、`CWaitForLoginDlg::sub_4894E5` 每幀 `>300 ms` 將 `1→3` 並 `vtable+152(this, 3)` 關罩）：
  - `S→C 4`（`result=0`）→ `sub_5D346B` → `sub_489435(this+1508)`（state `0→2`）；
  - **`S→C 11`（`sub_5D3AB8`）尾部 `if (this[1712]) sub_489452(this+1508)`（state `2→1`；`this+1712` 為登入中旗標，僅登入遮罩開啟時為 1）**；
  - 遮罩 tick（>300 ms）→ `sub_48946F`（`1→3`）→ `vtable+152(this, 3)` → `CLoginStage` `case 3` → `sub_5D22BF` 進選服畫面。
  私服此前**從未送出 `S→C 11`**（全域 grep 零命中），遮罩恆卡在 `state==2`，20 s 後（TW `sub_655101(4)==0` → `2000×10 ms`）走 `call(this, 5)` → `case 5` → `ErrBadNetwork`。截圖訊息與 state `!=1` 路徑完全吻合。
- **`sub_655101` 定案**：`CA.exe` 原始位元組（RVA `0x255101`）＝ `e9 51 ff ff ff` ＝ **`jmp sub_655057`**（`RVA 0x255057`），故 `sub_655101(n) ≡ sub_655057(n) ≡ ((n & nation) != 0)`（`nation=8`：`sub_655101(1)==0`→無 `+684` 附加 byte；`sub_655101(4)==0`→20 s 逾時；`sub_655101(8)!=0`→讀 `badgeDefCount`）；`sub_655106 = !test`。`sub_6550AD`＝`std::map<int,int>` 查找（TW 35 鍵），`sub_655057`＝nation bitmask 測試。
- **`S→C 4` 線路佈局複核**（`sub_5D5042` → `sub_5D346B`，逐行核對 `CA.exe.c`）：`u8 result(0)` → `u16`（`sub_66318F`→`+512`，本私服寫 `1`，非 0）→ `u8 playerCount`（對照 `sub_66249E(dword_8D1810)`）→ 每位玩家 `u32 f1、u32 f2、u16 f3、u16 f4、u32 f5、u32 f6=authKey、str nickname、u8 f8、str accountName、u32 f10、u8 f11、u16 f12=level、u8 f13` →（TW `HasFlag(30)`）`u16 guildState + u16 guildGrade` → `u32 guildId、u8、u8、u32、u8` → `u8 +288、u8 +292、u8 +356、u8 +368、u16 +512` → `u8 +680`（TW 不讀 `+684`）→ `u32 badgeDefCount`（`sub_6550AD(8)`，TW=啟）。本私服 `handleLoginAuth` 送出佈局與客戶端逐 byte 對齊（`tsc`＋ Phase 49 / `loginAndEnterChannel` 雙路線 `S→C 4` 解碼斷言全數通過）。
- **修復**：`handleLoginAuth` 成功路徑於 `S→C 4` 之後、`sendServerList`（`S→C 10/12`）之前**主動送出 `S→C 11`**：`SmartStream` 內容 `str ""`（空公告）＋ `u16×3=0`＋ `u8 mode=0`＋ `u16 linkCount=0`＋ `u16 trailing=0`（`sub_5D3AB8` 逐欄對應：`str`→`sub_724C30`、`u16×3`→`sub_62790D(dword_8D2070,…)`、`u8 mode`（0 跳過 mode 1/2 分支）、`u16 linkCount`（0 跳過連結迴圈）、尾 `u16`（讀即棄））；封包層 `PacketWriter.withOpcode(11, 3)` ＋ `w.smartStream(...)`（`u32 len` + raw，Mode 3 XOR 幀）。空公告不向客戶端顯示任何內容，僅驅動遮罩 `2→1`。
- **UDP 考察（全套）**：登入遮罩、探測（`op5`／`C→S 365`／`S→C 5`）、`loginPort+1` probe responder、Relay、`S→C 137/369`、`S→C 322/326`（`HasFlag(25)` 共用尾段 `sub_5CAF16`）——TW v34 全部無感（probe responder 已於 `#152` 實作並測試，TW 為 dormant-but-correct）。本輪未改任何 UDP 行為；`08_UDP_P2P_AND_SYNC.md` 不變。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,330,357 expects／12 檔**；`Phase 49`（inline 登入）與 `loginAndEnterChannel` 皆改為先消費並**完整解碼斷言** `S→C 11`（`decodeSmartStream`＋`SmartStreamReader`：`str ""`、`u16×3=0`、`u8 0`、`u16 linkCount=0`、`u16 trailing=0`、`remaining===0`）再 `waitOpcode(10/12)`；既有斷言零削弱。註：**本輪無法在此環境實跑真實客戶端**——正確性依據為源碼逐行對齊＋實機截圖錯誤訊息對照（`ErrBadNetwork`＝`case 5` 逾時路徑）；使用者需在真實客戶端上確認登入可進入選服畫面。
- **文件同步**：`docs/packets/05_SC_CONNECT_AND_COMMON.md`（`S→C 4` 成功段補充 `S→C 11` 說明與遮罩狀態機；op11 列補「伺服器登入成功主動送出」）、`docs/packets/02_SHARED_STRUCTS.md`（op11 列同步）。

## 文件維護紀錄（2026-12-12 md 重組＋server import 值循環清零；`20dee91`／`6f25a9d`）

- **範圍**：全庫 md 複核與整理（連結／孤立／空白行／標題層級／CJK 長行機械對帳）＋server 模組結構重構。**零行為變更；測試檔零變更；歷史戳記／版本／數值一字不改**（
  最新現值以本條目與 `server/README.md` 之「Import-cycle cleanup」驗證區塊為準）。
- **md 實測**：34 檔、336 條相對連結 **0 斷鏈**、**34／34 皆被引用（零孤立）**；空白行正規化（5 處 3+ 連續空行→2 行）；標題層級跳層 **0**；CJK 長行重排 1 處（whitespace-stripped
  對帳 0 差異）。
- **server 結構**：handlers import **value 循環 17 → 0**（含 re-export 邊複掃仍為 0）；`all-import` 7 條皆 type-only（`packArchive↔packSubformats`、`config/structs/database` 群）。新增 `src/protocol.ts`
  （`PROTOCOL_VERSION=34` 葉模組，`config.ts` 改 re-export）、`handlers/inventorySync.ts`（S→C 196/198/256，自 `login.ts`）、`handlers/balancePush.ts`（S→C 281/199，自 `common.ts`）、
  `handlers/roomBroadcast.ts`（S→C 85/105，自 `room.ts`）；`codec/clientLimits.ts` 擴充 TW v34 角色／道具 id 定義域（sanitize／isTwV34CoinRewardItem 等，註解保留原文）；`packArchive.ts`
  deep-asset audit 改惰性 `await import("./packSubformats.ts")`；`TW_V34_BATTLE_BOMBER_SLOTS=8` 仍定義於 `game.ts`。
- **相容 re-export**：`config.ts`→`PROTOCOL_VERSION`／`ipv4ToNetBytes`；`game.ts`→`isTwV34CoinRewardItem`；`room.ts`→`syncBattleRoomMaxPlayers`（`tests/e2e_server.test.ts` import 路徑不變）。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,325,956 expects／12 檔**（兩次本地重跑＋CI `49044820983`／`49045068776` success）；
  `bun run admin -- check-config config.example.json` → `Config OK`（`fxAssets` **12/12 maps & themes present in Fx.idx**）；**實機冒煙 7/7 PASS**（全新臨時實例，
  ports `18890`-`18894`／`18901`，`BNB_DB_PATH` 指向臨時 DB 並於驗後刪除：UDP `030002b3`／TCP login `ver=34`＋`ssdSync=[192,2,1,51]`／channel·shop·square `ver=34`／`/health` 200／`/metrics` 200）；
  coverage（lcov 重生）**94.54% line（23,815/25,190）／96.54% function（1,366/1,415）／files＝43**，lcov `DA:0` **1,375 行／21 檔**；src LOC **37,143**（**44 檔**）／test LOC **52,330**
  （本條目以 `find … | xargs wc -l` 實測；前節 52,323 為不同計數法，歷史值保留）。
- **文件同步**：`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` §5 目錄樹更新（`protocol.ts`／handlers 共用 helper／clientLimits 定義域，原 2026-12-10 戳保留）；root `README.md` 新增
  「現況（`20dee91` 整理後）」節（append-only）；`server/README.md` 新增「Import-cycle cleanup」驗證區塊；packets／audit 歷史戳記不動。

## 文件維護紀錄（2026-12-12 `#147`）

- 各段落長行（>100 字元）依 CJK 句界重排為可讀段落；**內容逐 byte 保留**（以 whitespace 正規化對帳驗證，0
  字元遺失）。
- `#146` 之後至 `#147` 的補測：新增 `tests/admin_cli_assets.test.ts`（Phase 215）、
  `tests/admin_cli_maintenance.test.ts`（Phase 216）、`tests/defensive_branches.test.ts`
  （Phase 217＋Phase 224 追加）、`tests/sprite_png.test.ts`（Phase 219＋Phase 222 追加）、
  `tests/smoke_probe.test.ts`（Phase 220＋Phase 223 追加）、`tests/make_multisvr.test.ts`
  （Phase 221）、`tests/session_guards.test.ts`（Phase 225）；`tests/e2e_server.test.ts`
  追加 Phase 213（C→S 74／97／106／324）／Phase 214（guild-mark 購買）／
  Phase 218（shop 公開聊天只回 echo 給發送者）。
- lcov `DA:0`（未覆蓋執行行）：**1,476 → 1,395 行／20 檔**；`spritePng.ts` 72→10
  （RLE 幀解碼邊界與 sheet/aligned/APNG/OGG 守衛皆已直測）、`net/session.ts` 8→0
  （`send` 超限 payload 靜默丟棄／`flushPending` 已關閉／寫入擲錯→close／`socket.end`
  擲錯 close race 全覆蓋，已自清單移除）、`catalogs.ts` 2→1
  （`pickWeightedShopItem` corrupt-pool fall-through 已覆蓋）、`smokeProbe.ts` 57→47
  （cap/timeout/CLI parse/dead-port probe 已覆蓋；剩餘為 TCP 握手協議行與 `import.meta.main` CLI 區）；
  `makeMultisvr.ts` 36 行全為 `import.meta.main` CLI 區塊（僅子程序可觸及、不計入測試）。
- `README.md`／`server/README.md` 現況段改寫為
  **僅留現行值＋連結本文件、`SERVER_AUDIT.md` 與 `AUDIT_LOG.md`**；
  `FINAL_AUDIT_REPORT.md`／`packets/09` 各戳記依 CJK 句界重排並整體移至 `docs/AUDIT_LOG.md`；
  新增本閱讀指引與目錄。

## 文件維護紀錄（2026-12-12 `#152`）

- **`#152` Login UDP 窮盡盤點＋實作輪（Phase 227）**：使用者指示盤點「Server 的 Login 的 UDP 部分」——
  未知／疑慮／硬編碼／缺失未實作——全數徹底弄清並實作完整。① **源碼全量裁定（詳見 §G `#152` row 與 `packets/08` §3.0–3.6／§6.1／§6.4）**
  ：`HasFlag(25)` 完整溯源（nation←內嵌 `xml/init`，TW case 8 集合無 25；25＝Korea-only；`sub_655DFD`
  檔案載入器 0 呼叫點；TW 全鏈探測路徑死碼，非外部可翻轉）；Relay 端點由 **S→C 137**（`sub_51DE10`）
  下發（`u32 relayIpv4_host` wire-BE／雙重 htonl 抵消／`u16 relayPort`／`u8 myPeerId`＋10 slot `hasPeer`）——`dword_8CE300`
  ／`word_8CE304` 全域零初始化且全 binary 無寫入點（15 處引用全為讀或 `&…` 比對），Relay 與 `loginPort+1`
  probe 為兩條互不相干路徑；S→C 369（重註冊）Vietnam-only（flag 56）；S→C 322/326 共用 `HasFlag(25)`
  尾段（`sub_5CAF16`：flag==1 立即註冊並發首個探測）；`sub_653B88`＝nation→
  codepage（949/932/936/950/1258/1252）；`sub_655057`（raw bitmask）vs `sub_6550AD`（map 查找，UDP HasFlag
  用此）；`sub_5174ED`＝每次進對戰 `CGameStage` 重複註冊 probe 端點；`myPeerId` 雙重用途（×1000 為 peer keep-
  alive 門檻／C→S 148 尾欄回送）；`sub_655DFD` 0 呼叫點；LOWORD 65535→0 wrap。② **已修（Phase 227）**：probe
  op5 現要求 **payload 恰為 `u16_BE(5)`**（此前 op5 長 payload 亦放大回覆）——與 CA.exe `sub_5CADEE`
  線路契約一致，其餘 op5 幀靜默忽略（不回覆、不計 malformed）；**`PROBE_SWEEP_INTERVAL_MS` 外部化**為 `rateLimits.udpProbeSweepIntervalMs`
  （0 僅 0＝停用，否則夾 1_000..3_600_000，預設 15_000；JSON 白名單 34→**35** 鍵；`loadConfig`／JSON 雙路徑
  clamp；`config.example.json`＋1 鍵；adminCli `probeSweep=` 顯示）；**`collectLoginUdpPortWarnings`**
  （`loginUdpPort !== loginPort+1`，65535 wrap，loginPort=0 靜默）＋`index.ts` `login_udp.port_mismatch`
  warn（flag 25 停用故 advisory 非 error）。③ **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,325,956 expects／12 檔**
  （Phase 227 +4 tests）；coverage（lcov 重生）**94.43% line（23,785/25,189）／97.06% function（1,355/1,396）／files＝38**
  （新增 67 行 src 全數覆蓋——LF 25,152→25,189／LH 23,748→23,785，DA:0 維持 **1,404 行／20 檔**）；src LOC **37,010 → 37,077**
  （+67）／test LOC **52,195 → 52,323**；e2e **46,867 → 46,993** 行。④ **實機冒煙 PASS**（全新臨時實例 ports `18850`-
  `18854`／`18870`-`18874`：probe `030005a6`→`030002b3`；`login_udp.port_mismatch` 於發散埠
  18899`（loginPort=18870）正確 warn、預設 +1 靜默；SIGTERM 乾淨停機；臨時 DB 已刪）。⑤ **`check-config config.example.json`** → `
  relayPeers=8192(ttl=60000ms,sweep=15000ms,trackers=16384,probeSweep=15000ms)`。
- **CI**：commit `e85f7fc`（feat，11 files／+320−25）→ **CI run 48995874835 success**。

## 文件維護紀錄（2026-12-12 `#151`）

- **`#151` 殘留疑慮裁定輪（零 src／零 test 變更）**：13 項逐一源碼佐證，全部「非缺陷／刻意設計／已守衛」——① `PacketWriter.str()/encStr()` >
  0x7fff → `u16(0)`（e2e Phase 163：`custom_title=稱*16384` 廣播 snapshot 全員 `""`、frame ≤ `MAX_RX_PACKET_LEN`；
  defensive Phase 217 `encStr("a".repeat(33_000))` → `[0x00,0x00]`；CP950 Phase 208 全碼位 totality）；② `systemTime()`
  非法年份歸零（fail-closed，writer/reader 對稱）；③ `PacketReader.offset` setter 夾值（呼叫點 `game.ts:1286`
  ／`login.ts:676`／`shop.ts:1202` 全在界＋`check()` 雙保險）；④ `nextSessionId` 不封頂（僅 log/metrics、2^53
  不可達）；⑤ `channelType=43`（CA.exe `sub_62136D`：43..71＝10-slot ladder/team；`isTenSlotChannel(43)===true`）；
  ⑥ `u32(Date.now())`（`common.ts:596`／`square.ts:204`：線協定 u32，2106 wrap 已註記）；⑦ 全庫 51 個 SELECT
  字面量機械核對（皆 LIMIT／點查／COUNT／天然有界）＋5 處 `setInterval` 全 `unref`；⑧ `externalConfig.ts` 13
  個白名單 Set 共 **192 鍵**閉合驗證（逐鍵皆有解析；`$schema`/`_comment` 刻意 metadata；反向 0 漏）；⑨
  catalogs 加權池（CSPRNG `randomInt`、≤1e6/entry、≤2^48−1 total、≤256 項、duplicate 拒絕）／套件展開（cycle
  偵測＋深度上限＋`maxItems` 上限＋巢狀自我參照載入期即拒）；⑩ UDP relay flood 閉環（token＋源 IP
  相符＋同房綁定＋per-key PPS＋peer 表上限掃帚＋自指回丟＋keep-alive 消費）；⑪ `adminCli`（`stats`
  識別子限字面量＋regex；`set-title` 控制字元拒絕；全無拼接 SQL）；⑫ `runMigrations()`
  冪等正確（`hasColumn`＋identifier regex＋`IF NOT EXISTS`；equip_slot 遷移包 transaction；`releaseSql`
  非本庫符號）；⑬ `stripControlChars` 呼叫鏈全覆蓋（6 helper 站點＋119+ inline 站點；logger 全消毒）。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test`
  **448 pass／0 fail／2,325,929 expects／12 檔**（與 `#150` 完全一致）；coverage 不變（94.42% line／97.06% function；DA:0 1
  ,404／20）；src LOC **37,010**／test LOC **52,195** 不變；e2e **46,867** 不變。
- **CI**：docs-only commit（本文件不回填自身 run id；以該 commit 之 CI 綠為準）。

## 文件維護紀錄（2026-12-12 `#150`）

- **`#150` 靜默丟包可觀測性**：全庫 `catch { … }` 逐點分類（約 130 處）——凡靜默無聲丟棄真實工作之路徑逐一補
  metric／log。① **已修**：`ClientSession.send()` 於序列化後 payload > `MAX_RX_PACKET_LEN`（131,070 B；CA.exe RX
  cap）時，原先 `catch { return; }` **完全靜默**——新增可選 hook `onOversizedPacketDropped(bytes)`
  （`net/session.ts`，hook 例外皆吞、session 不受影響），`server.ts` 註冊：`world.metrics.oversizedPacketsDropped++`
  ＋warn log（`net.packet_too_large_dropped`）；`state/world.ts` `WorldMetrics` 新增 `oversizedPacketsDropped`
  （init 0）＋prom **`bnb_oversized_packets_dropped_total`**（現行 prom 恰 **44** `# TYPE`：11 gauge／33
  counter）。② **同類缺口複掃 0 命中**（其餘皆 close-race／best-effort rollback／bool 旗標窄化，有界且預期）。
  ③ **既有超載防線複核（零變更）**：`login.ts sendItemCatalog`（`floor((131,070−256)/players)` bear budget）
  ／`social.ts` 公會成員列表（`−512`）／公會申請列表（`−256`＋`reqs.length>=200`）
  ／`handlers/square.ts`（`MAX_SQUARE_PLAYER_SLOTS`）——真正可能巨大的 S→C 路徑本來就不該超載；
  超載分支自此有計數有日誌。③ 零協定變更、零行為變更（metrics 多一列）。
- **新增 `tests/defensive_branches.test.ts` Phase 228（+3 例）**：hook 恰收到 `140_000` 位元組且
  `socket.write` 從不呼叫（payload 140,000 B）／正常 `PacketWriter.withOpcode(3).u8(1)` 小封包不觸發
  hook／hook 自身 `throw` 不得帶倒 session。e2e／`protocol_inventory.test.ts` prom 斷言同步 **32→33 `_total counter`**
  、`# TYPE` **43→44**（Phase 102/103/121、Phase 186 parity 44 總／33 counter）。測試總數 **445 → 448**、expects
  **2,325,920 → 2,325,929**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **448 pass／0 fail／2,325,929 expects／12 檔**；coverage（lcov 重生）
  **94.42% line（23,748/25,152）／97.06% function（1,353/1,394）／files＝38**（+6 未覆蓋行皆為 `server.ts` 新增之 hoo
  k 註冊段，測試環境不可達）；DA:0 **1,398 → 1,404 行／20 檔**；src LOC **36,983 → 37,010**（+27）／test LOC
  **52,132 → 52,195**；e2e **46,867** 不變。
- **實機冒煙 7/7 PASS**（全新臨時實例 ports `36000`-`36004`／metrics `36006`，anon `/metrics` **401**、Bearer prom 恰 **44** `# TYPE`
  （含 `bnb_oversized_packets_dropped_total`）、`/health` 200（36 B）、SIGTERM 乾淨停機、埠全關、臨時 DB `0600`
  已刪）。
- **CI**：commit `8c5e5e4`（feat，13 files／+201−66）→ **CI run 48991402500 success**。

> **相位編號註記（`#152`／2026-12-12 追加，docs-only）**：本檔凡標示「Phase 227」者，對照表：`tests/defensive_branches.test.ts`
> 的 Phase 227＝`#149`（TW34 名稱 code point）——即本節；`tests/e2e_server.test.ts` 的 Phase
> 227＝`#152`（Login UDP）——見本檔 §G `#152` row。二者同號不同檔。§G `#152` row 內文字將「Phase 227」用於 L
> ogin UDP 輪，不影響 `#149` 本節。

## 文件維護紀錄（2026-12-12 `#149`）

- **`#149` 殘留待辦收尾**：`#148` 紀錄中列為「殘留待辦」之項目逐項源碼級查清並結案——① **已修**：TW34
  客戶端暱稱／公會名驗證由 UTF-16 code units 改為 **Unicode code point** 計數（新增 `codePointLength`，`util/text.ts`
  ）並一律加 **CP950 可編碼性拒絕**（`hasUnencodableCp950`）；13 站（`login.ts` auto-register／dup-check／TW B
  eanfun `n1`、`n2`／register／ext-dup-check／ext-register、`shop.ts handleRenameCharacter`、`database.ts renameCharacter`
  backstop、`adminCli.ts rename-char`、`social.ts` guild check-name／create）；② **已查證安全、零變更**：`shop.ts`
  resell `Number(rawPayoutBig)`（`MAX_U32` 預檢在前）、`adminCli.ts requireInt`
  （regex＋`Number.isSafeInteger`）、`util/net.ts` IPv4 octet `Number()`（≤3 位 regex＋0..255）、`common.ts` `/ban`
  小時數 `Number()`（`/^\d+$/`＋`Math.min(24*365*10, …)`）、gift／coupon／market `maxInventoryItems`
  已全數傳入（`claimGift`／`redeemCoupon`／`buyMarketListing`；purchase／coupon／gacha／trade settle
  同事務或前置計數預檢；give-back 路徑依設計不擋）；③ **inline strip 呼叫點統一與否裁決：維持現狀**（語義與 `stripControlChars`
  逐 byte 相同、站點皆緊接 trim/slice/filterChat 鏈、全域替換僅引入零行為差異 churn）。
- **新增 `tests/defensive_branches.test.ts` Phase 227（+3 例）**：`codePointLength`／`TW34_NAME_MAX` code-
  point 邊界／`hasUnencodableCp950`（CJK・fullwidth 可編碼、emoji・簡體不可編碼）；測試總數 **442 → 445**、exp
  ects **2,325,908 → 2,325,920**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **445 pass／0 fail／2,325,920 expects／12 檔**；
  coverage（lcov 重生）**94.44% line（23,740/25,138）／97.13% function（1,353/1,393）／files＝38**（新增 18
  行全數覆蓋；DA:0 **1,398 行／20 檔**不變）；src LOC **36,983**（+25）／test LOC **52,132**（+25）；e2e
  **46,867** 不變。
- **實機冒煙 7/7 PASS**（全新臨時實例 ports `35990`-`35994`／metrics `35996`，anon `/metrics` **401**、Bearer
  prom 恰 **43** `# TYPE`、`/health` 200（36 B）、SIGTERM 乾淨停機、埠全關、臨時 DB `0600` 已刪）。
- **CI**：commit `235bd60`（feat，7 files／+72−22）→ **CI run 48987466653 success**。

## 文件維護紀錄（2026-12-12 `#148`）

- **`#148` 全庫未知／有疑慮／硬編碼／缺失未實作總查＋修正**：逐一機械掃描（119 個裸字串呼叫點／`parseInt`
  radix／`Number()` 守衛／動態 RegExp／LIKE wildcard／`as any`／`@ts-ignore`／`Math.random`／TODO／硬編碼 IP
  ／logger 繞過／metrics 暴露面／inventory add-path 上限）並逐檔人工分類；可修項全數實作。
- **變更摘要**：`world.ts` 新增 `tallyChannelUsers()`（單次 O(sessions) 聚合），
  `getMetricsSnapshot()`／`countChannelUsers()`／`sendChannelUserCounts()` 改用（原逐頻道 × 全 sessions——1024
  chan × 2048 sess ≈ 2M 迭代／scrape，現 1 次掃描）；`net/udp.ts`／`config.ts` 裸
  `console.warn(JSON.stringify…)` 改經 shared `createLogger`（`BNB_LOG_FORMAT` 現讀現用、控制字元消毒）；
  `server.ts` log event 正規化 snake_case（`map_tile_grids_loaded`）；`room.ts` `tryReadPasswordJoin` 與
  create 同一正規化（`stripControlChars`＋`MAX_ROOM_PASSWORD_LEN`）；market／guild keyword 去 C0/DEL（
  `stripControlChars`）；coupon code 含控制字元直接回 `NotFound(6)`（不 strip-then-match）；`util/text.ts` 新增共
  享 `stripControlChars`／`containsControlChars`。
- **新增 `tests/defensive_branches.test.ts` Phase 226（+4 例）**：`tallyChannelUsers` 謂詞×
  2／`stripControlChars`／`containsControlChars`；測試總數 **438 → 442**、expects **2,325,895 → 2,325,908**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **442 pass／0 fail／2,325,908 expects／12 檔**；
  coverage（lcov 重生）**94.43% line（23,722/25,120）／97.13% function（1,352/1,392）／files＝38**（LF 25,107→
  25,120／LH 23,712→23,722；DA:0 **1,395 → 1,398 行／20 檔**——+3 為 `udp.ts` world-less socket-error／sweep 防禦臂）；src LOC
  **36,958**／test LOC **52,107**；e2e **46,867** 不變。
- **實機冒煙 7/7 PASS**（全新臨時實例 ports `34990`-`34995`／metrics `34996`，anon `/metrics` **401**、Bearer
  prom 恰 **43** `# TYPE`、`/health` 200（36 B）、SIGTERM 乾淨停機、埠全關、臨時 DB `0600` 已刪）；audit
  風險項目見本檔 §G #148 row 與 [`AUDIT_LOG.md`](../AUDIT_LOG.md) §C 第七十輪。
- **CI**：commit `7b54475`（feat，11 files／+131−31）→ **CI run 48984353975 success**；docs commit `e8c94e6` →
  **CI run 48986487294 success**。

## 文件維護紀錄（2026-12-13 `#149`）

- **`#149` 第二十一輪 — DA:0 補測 Phase 232／232b**：`tests/da0_handler_arms.test.ts` 新增 15 例確定性臂測試。
  - Phase 232（12 例）：cat-38 購買殘餘 4 bytes（style u32 消費）；壞 package DAG 購買→S->C 200 u8 1；
    壞 package 禮包→S->C 238 u8 1；壞 package coupon 兌換→S->C 205 u8 99；GM `/give` 壞 package→
    發放失敗禮包 notice；claim 壞 package→靜默丟棄（S->C 214 u8 0／pending 保留）；稱號清空（custom_text=""
    →custom_title 同步清除）；`syncCharacterCustomTitle` bestEquipped tie-break（低 equip_slot 優先／同槽 newest uid）；
    `minMatches` 未達成→S->C 248 u8 0 hasActive=0（不發獎）；guild chat DB guild_id 與 session cache 不一致→靜默丟棄；
    match timeout 自動平局結算（`matchTimeLimitSec:5`，S->C 151 isDraw=1）；AI 房間加入→S->C 106 AI occupancy fan-out；
    全槽關閉→CantJoinRoom（S->C 83 u8 2）。
  - Phase 232b（2 例）：gacha／surprise-egg hammer 同道具 stackable merge（netDelta=0，S->C 255／257 u8 1）。
  - 壞 package 以 `injectBrokenPackage(srv, itemId)` 於 boot 後注入自我引用 packageMap 列（startup DAG 檢查無法產生此態）。
- **驗證（全新實跑）**：`tsc --noEmit` 0 錯誤；`bun test` **751 pass／0 fail／2,338,903 expects／15 檔**；
  coverage（lcov 重生、驗後刪）**98.25% line（25,184/25,632）／98.04% function（1,397/1,425）**；
  DA:0 **489 → 448 行／20 檔**（-41：shop −9→9、common −4、room −8→23、game 局部；server.ts/udp.ts/tools 零變動）。
- **CI**：commit `dd7ee6f` → **CI run 49179656973 success**。

## 文件維護紀錄（2026-12-14 `#153`）

- **`#153` 第二十二輪 — DA:0 補測 Phase 233／233a／233b／233c**：`tests/da0_handler_arms.test.ts` 新增 **23 例**確定性臂測試（全檔現 **113 例**；src 零變更）。
  - Phase 233a（8 例，world/db 直測）：`findOnlineByAccountId` 無匹配→undefined；`getActiveSessionsByAuthKey` 驅逐 closed／外來 bucket 條目並刪空桶；`pruneRateLimitTrackers` 全 stale battle/login bucket 刪除＋部分保留新條目；`isRoomReservedForOther` 惰性清除過期 square 預約並回 false；`db.hasColumn` 識別子注入→RangeError；`db.runMaintenance` 容忍 `checkpointWal` throw（其餘 prune 仍完成）；`db.close` 容忍 `checkpointWal` throw；`verifyLogin` 重建後讀不回 primary character→throw（`Failed to initialize primary character`）。
  - Phase 233b（12 例，socket 級 handlers）：GM `/give` days>0 子禮包 grant（expireMs = now+days，無 daysRaw 路徑）；guild chat burst 耗盡→drop；guild mark 非 master→353 u8 25 不消耗；buy 帳號 row 消失→200 u8 1；practice-level 非 step 的 u8 直 clamp（u16 remaining≥2）；vote-kick TTL 重投（notice 1）；無多數→notice 3 且 ballot 丟棄；timebomb b0∈{1,2}／remaining≥4→u32 param；timebomb b0>6／remaining<4→u8 subType 回退；NPC script 117 case0 truncated str 容忍／case8 兩 u16／case12 u16／default；monster action 118 subCmd=2 三位元組尾巴；rescue coin 113 subtype14 truncated voice str＋shopCnt=0&&freeCnt=0 else-return。
  - Phase 233c（3 例，結算 fault-injection）：match timeout settle 內 `applyMatchReward` throw→`matchesSettled` 保持 0；settle 後 S->C 185 return-probe 廣播之 `getRoomSessions` 單拋→warn `match_return_probe_failed` 且照常 swallow；return-probe timer 觸發後再排程之 force-return timer 內 `maybeFinishMatchReturn` 首呼 `world.clearRoomTimers` 單拋→warn `match_force_return_failed` 且照常 swallow——兩警皆以 `world.logger.warn` 包裝捕捉；注意 **force-return timer 實由 return-probe timer 觸發後才排程**（`checkAndSettleMatch` 於 settle 結尾先建 `matchReturnTimer`，probe 回呼內再建 `matchForceReturnTimer`），故該例須同時縮短 `matchReturnProbeMs` 與 `matchForceReturnMs`；settle 前等價路徑（endAcked）無法單獨命中 timer 臂。
  - `startLoadedMatch` helper 改為**自建 server**（不再借用 `beforeEach` 預設實例），並以模組級 `loadedMatchTs`＋`cleanupLoadedMatchServers()` 於各 `afterEach` 統一清理（全檔 12 處 `afterEach` 同步補上）——杜絕 match 測試洩漏額外 server／臨時 DB（原實作於 helper 內重綁本地 `t`，外層仍指向預設實例且 double-cleanup）。
  - **移除不可測臂**：brick C->S 134 out-of-bounds（`metrics.mapTileRejected` 實測 0→0，與預期不符；fixture `assetsDir:""` 使 `mapDestructibleGrids` 為空，未硬修）。
- **驗證（全新實跑）**：`tsc --noEmit` 0 錯誤；`bun test` **774 pass／0 fail／2,339,043 expects／15 檔**；coverage（lcov 重生、驗後刪）**98.47% line（25,241/25,632）／98.04% function（1,397/1,425）／files＝44**；DA:0 **448 → 391 行／19 檔**（-57：game 27／room 16／square 16／social 15／lobby 10／shop 7／world 6／packArchive 18／packSubformats 16／spritePng 10／server.ts 65／login 61／udp 40／smokeProbe 40／makeMultisvr 36／adminCli 5／catalogs 1／common 1／router 1）。
- **號次註記**：本檔 `#149`／`#150` 已各存在兩筆（2026-12-12 與 2026-12-13，為既有撞號，未改寫歷史）；本輪以 `#153` 避免三度撞號。`#149`／`#150`／`#151`／`#152` 原始條目內文一律不動。
- **CI**：commit `7ec60d0` → **CI run 49183362763 success**。

## 文件維護紀錄（2026-12-14 `#154`）

- **`#154` 第三十輪 — DA:0 補測 Phase 234c／234d／234e／234f（`tests/da0_handler_arms.test.ts` 全部 white-box／socket 級 deterministic；src 零變更）**
  - Phase 234c（2 例）：couple-needle C→S 113 0xB 於 `resolveSlotAccountId` 回退（stale charId → session-primary）且消費失敗優雅返回（match 續行）；square bomb 於 domino 起點 tile 引爆連鎖 → S→C 339＋348（`chainId`／`igniteTick`／`winCnt=1`／`winningSlot=`bomb owner squareSlot／`isEventComplete=0`）。
  - Phase 234d（9 例）：TW Beanfun mode 2 無 secondary → SC 6 u8 1；第二 nickname 預存 → 1P 帳號 rollback＋SC 6 u8 1；rename tx 內 `consumeOneInventoryItem` throw → SC 6 u8 1＋rename 回滾；TW mode 2 截斷 n2 → SC 6 u8 1（先修誤期望：該封包為 malformed→吞包而非 SC 6，測試按實際 TW-parse 判斷 amended）；截斷 pre-auth C→S 4 吞包＋session 續答 version sync；C→S 29 截斷 username → SC 33 u8 7；同 socket C→S 6 重認證先 `leaveCurrentRoom`（SC 82 roomId 路徑）；square `allocateSquareSlot()=-1` → SC 14 u8 2；C→S 35 `createAccount` throw → SC 36 u8 1。
  - Phase 234e（4 例）：C→S 389 return-from-square 目的地回退鏈四臂：① previous channel 已滿但仍回退（428/429 arms）；② 無 previous、全部 fitting 通道已滿 → 選第一個 fitting（430）；③ 全部 nonSquare level-mismatch、curDef pinned square → curDef（432）；④ 全部通道為 square → `config.channels[0]`（433-434）。修誤期望：兩臂 fallback 目標通道需先 level-gate 其餘通道，否則 428 臂先勝出。
  - Phase 234f（15 例）：permanent（sentinel `Date.UTC(2099,0,1)`）ban 登入 → SC 4 u8 4＋u16(0) u16(0)；auto-register 配額耗盡但 verifyLogin 在 await 中回 ok → SC 4 u8 1（quota-race）；auto-register 2P 第二槽驗證失敗＋rollback DELETE throw → 吞掉→SC 4 u8 1；session 於 auto-register 中途關閉 → 1P 帳號 rollback＋靜默返回；雙槽解析同一 account → SC 4 u8 2；1P rename 卡消失（`consumeOneInventoryItem`→false）→ SC 6 u8 1＋nickname 不變；2P rename 衝突（`renameCharacter`→false on n2）→ SC 6 u8 1＋一二P 同滾；2P rename 第二卡消失（false）→ SC 6 u8 1＋同滾；Beanfun create 三態（首筆 throw／第二筆 throw＋orphan rollback／orphan rollback DELETE 亦 throw 吞掉）→ SC 6 u8 1；C→S 29 str 宣告長度超限 → SC 33 u8 7；password-change 於 UPDATE commit 後 socket 關閉 → `revokeAuthTokensForAccount`＋靜默返回（941-942）；channel 重驗 token 指向無 def 頻道且 default battle ch 亦為 square → SC 14 u8 2（1176-1179）；room invite 至 invitedRooms 已 32 筆目標 → 驅逐最舊者並記錄新邀請（lobby.ts 241-242，lobby DA:0 歸零）。
  - **移除/修正**：`restoreChannels` 未用 helper 刪除（`tsc --noEmit` TS6133）；初版 channel square-deny 測試期望 SC 14 但被 `defaultBattleCh` fallback 解救 → 改為全頻道 `isSquare=true`（fallback 亦 square）才觸發 1176-1179；rename-2P-card test 初版 expect SC 6 u8 1 但 parse 呼叫 `getCharacterByNickname` 於 `createAccount` 的 null 返回（未 await）→ 改為 `const { character }` destructure＋await。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **813 pass／0 fail／2,339,235 expects／15 檔**；coverage（lcov 重生、驗後刪）**98.80% line（25,324/25,632）／files＝44**；DA:0 **391 → 349 → 308 行／18 檔**（−141：login 61→6［310-312／615-617 為數學/結構不可達 D 級，如實列於 `I_ENV_LIMITS.md` §II-6］、lobby 10→0、game 16 不變、room 12 不變）。
- **號次註記**：`#149`／`#150` 撞號史保留（未改寫）；本輪編號 `#154`（`#153` 為前一輪）。
- **CI**：commit `cc72792` → **CI run 49192259693 success**（`build-and-test`，Node.js 20 deprecation annotation 無害）。

## 文件維護紀錄（2026-12-14 `#155`）

- **`#155` 第三十一輪 — DA:0 補測 Phase 234g／234h（`tests/da0_handler_arms.test.ts` 全 white-box；src 零變更）**：
  - Phase 234g（8 例）：ground-item tracker 滿員驅逐最舊 101→探針回繞取首個空 slot 1（S→C 172 objId=1，非 250，實測修正）；brick reward 越界拒絕於 pairs-clamp 段（`mapTileRejected` 遞增；名稱已標明 **NOT** game.ts 2191-2192）；settle slots 截斷 < 5（kind:0 placeholders，2398-2399）；slot 指向已刪角色（kind:0，2442-2443）；Kart coupleNutral coupleLosePoints（2504）；captain-mode 無 recorded captain kill→最高擊殺回退（2533-2534）；settle 清除 pending matchForceReturnTimer（2590-2591）；ten-slot prepare-room DB 字元回退（game.ts 2693-2694）。
  - Phase 234h（7 例）：kick 空目標名稱（room.ts 1312-1313）；vote-kick 空目標名稱＋ballot 建立（1384-1385）；C→S 101 SSN 宣告長度超限吞包（1617-1618）；start-game mapDefMap 清空→`startTileGrid` else 臂（1706）；ten-slot S→C 115 players 清空→DB 字元回退（1788-1789）；exchange 完成：partner 端 title ticket → `syncCharacterCustomTitle`（2056）＋ ExLucciTax otherNick DB 回退 str==DB nickname（2083）；DB row 白箱缺失→partner name==""（2084）。
- **修正（Phase 234g 測② 撤標）**：原名稱／註解宣稱覆蓋「game.ts 2191-2192」屬**虛標**；2191/2192 為 pairs-clamp 之下層重複防線＝D 級數學不可達。測試已更名，**2191-2192 不再被任何測試宣稱覆蓋**。
- **素材更正（feeds future rounds）**：catalog itemId **3001（自訂稱號券）`marketable:false`**，exchange offer 路徑靜默丟棄（`marketable` 檢查）；白箱測改以 `extraShopItems` 注入 synthetic marketable title ticket（itemId **9904**，category 36，role `title_ticket`）觸發 `isTitleTicketDef`。前輪 memory「3001 標準素材」已證偽。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **828 pass／0 fail／2,339,383 expects／15 檔**；coverage（lcov 重生、驗後刪）**98.85% line（25,350/25,632）／files＝44**；DA:0 **308 → 294 → 282 行／17 檔**（−26：game 14、room 12→0；`room.ts` 達 **1,536/1,536 行全覆蓋**；`game.ts` 餘 2191/2192 D 級）。
- **新文件**：`docs/inventory/I_ENV_LIMITS.md` 新增 **II-7**（實測數字與 2191-2192／3001 兩項裁定；歷史數字 489/448/391/349/308/294 保留不動）。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#155`。
- **CI**：commit `6c84d18` → **CI run 49195247719 success**（`build-and-test`，Node.js 20 deprecation annotation 無害）。

## 文件維護紀錄（2026-12-14 `#156`）

- **`#156` 第三十二輪 — DA:0 補測 Phase 235（`tests/da0_handler_arms.test.ts` 新增 7 例；全檔現 **174 例**；src 零變更）**
  - Phase 235（7 例，white-box）：`allocateAuthKey` session-player 碰撞跳過（world.ts 727-728；`getRandomValues` 腳本序列 0x0badc0de→0x1234abc0）；`allocateAuthKey` 64 次全 0 key → throw（733）；`createRoom` 通道滿額 → `reapOrphanRooms(60_000)` 收回 stale 0-player 房間 → 第二次掃描復用 slot 1（1498-1499；`maxRoomsPerChannel:1`）；`loadFxMapIndexTable` `Fx.idx` 為目錄（EISDIR）→ catch → 空表（1746）；GM `/give` 9909→9908(days=0) 無 daysRaw → child `expire_ms === 0`（common.ts 825）；guild mark 377 `consumeOneInventoryItem` stub→false → S→C 353 u8 27（shop.ts 1859-1861）；guild limit 383 `expandGuildMemberLimit` stub→null → tx 內 `GUILD_LIMIT_MAX` → catch → S→C 356 u8 27（1900-1901；member_limit 未達 max，`!expanded` 經 catch 進入）。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **835 pass／0 fail／2,339,408 expects／15 檔**；coverage（lcov 重生、驗後刪）**98.95% line（25,363/25,632）／files＝44**；DA:0 **282 → 269 行／15 檔**（−13：world 6→0、common 1→0、shop 7→2、server 65→64［1 行隨新測 drain/close 路徑附帶消化，未刻意針對］）。
- **新文件**：`docs/inventory/I_ENV_LIMITS.md` 新增 **II-8**（269 行／15 檔逐檔裁定；II-4 補充 A 類待補清單項次 9-14；歷史數字 489/448/391/349/308/294/282 保留不動）。
- **註記**：`server/coverage/` 為未追蹤 lcov 產物，已於 commit 前 `rm -rf`。`II-4` 既有項（game/room/shop/social/world A 候選）本輪未落測，不外推為「已消化」。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#156`。
- **CI**：commit `56fd839` → **CI run 49198714065 success**（`build-and-test`，Node.js 20 deprecation annotation 無害）。

## 文件維護紀錄（2026-12-14 `#157`）

- **`#157` 第三十三輪 — DA:0 補測 Phase 236（`tests/da0_handler_arms.test.ts` 新增 7 例；全檔現 **181 例**；src 零變更）**
  - Phase 236（7 例，white-box）：strictMapTileValidation＋空 `Fx.idx`/`Fx.idd` → 啟動 warn 降級（server.ts 89-96）；stub `codec.encodeServerPacket` 拋錯 → oversized drop metric＋warn、session 存活（185-191）；stub `db.verifyLogin` 拋非 RangeError → `handlerErrors++`（244-250）；guild open recruitment apply 且 `addGuildMemberDirect`→null → S→C 298 u8 3（social.ts 1272-1277）；非 master 退會且 `removeGuildMember`→null → S→C 299 u32 0（1336-1338）；`delete-account` tx 失敗（stub `deleteAccount`→`{ok:false, reason:"not_found"}`）→ `Account not found` throw（adminCli.ts 1851）；**（第 8 例 list-coupon-redemptions 1901 實測後撤除——generic arity 閘 `COMMAND_MAX_POSITIONAL[list-coupon-redemptions]=2` 先行拒絕，1901 為 D 級死碼，已於 I_ENV_LIMITS II-9 更正 II-8 誤判）**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **841 pass／0 fail／2,339,432 expects／15 檔**；coverage（lcov 重生、驗後刪）**99.06% line（25,391/25,632）／files＝44**；DA:0 **269 → 241 行／15 檔**（−28：server 64→45、social 15→7、adminCli 5→4）。
- **新文件**：`docs/inventory/I_ENV_LIMITS.md` 新增 **II-9**（241 行／15 檔逐檔裁定；adminCli 1901 A→D 更正；歷史數字保留不動）。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#157`。
- **CI**：commit `931e737` → **CI run 49199498342 success**（`build-and-test`，Node.js 20 deprecation annotation 無害）。

## 文件維護紀錄（2026-12-14 `#158`）

- **`#158` 第三十四輪 — DA:0 補測 Phase 237（`tests/da0_handler_arms.test.ts` 新增 4 例；全檔現 **185 例**；src 零變更）**
  - Phase 237（4 例，white-box）：domino **head** 爆破臂（placed (5,3)、extend → head (6,3)、bomb 落在 head 格 → S→C 348 chainId 吻合；square.ts 506）；square 328 snapshot **內聯** DB fallback（`sp.charId` 白箱改為他合法 charId → find miss → `getCharacterById` hit → snapshot 含 2 筆 entry；231-233）；stale-cached board DELETE＋`maxWritesPerWindow=1` 先耗用 token → **靜默 return**（social.ts 1026）；同 fixture 之 POST＋`maxMemosPerWindow=1` → **S→C 309 u8 0 u8 0**（1028-1029）。
  - **更正（本輪覆核）**：`square.ts` `770-771`（dominoId===0）→ **D**（738-741 size≥64 閘先行＋65-bound id scan，數學不可達）；`social.ts` `494` → **D**（`handleLeaveChannel`/close 同步清除提案 entry，單執行緒不可達，與既有 "Adjudicated, not tested" 註記一致）；`social.ts` `1026/1028-1029` 落測消化；`square.ts` `1029` → **C**（join 330 自我描述分歧注入不可構造；語義等價 inline twin 231-233 已覆蓋）。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **845 pass／0 fail／2,339,471 expects／15 檔**；coverage（lcov 重生、驗後刪）**99.08% line（25,395/25,632）／files＝44**；DA:0 **241 → 237 行／15 檔**（square 13→12、social 7→4）。
- **新文件**：`docs/inventory/I_ENV_LIMITS.md` 新增 **II-10**（237 行／15 檔逐檔裁定；494/770-771 A→D、1029 A→C；歷史數字保留不動）。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#158`。
- **CI**：commit `99cba1b` → **CI run 49200297448 success**（`build-and-test`，Node.js 20 deprecation annotation 無害）。

## 文件維護紀錄（2026-12-14 `#159`）

- **`#159` 第三十五輪 — UDP relay 509/511-512 臂覆核（src/tests 零變更，純裁定）**
  - II-8「A/B 待驗證」之 `udp.ts` `509`／`511-512`（`relayOneFrame` 外層 catch）經覆核為 **D**：MTUDPBase 線上硬上限 254 B ⇒ inner payload ≤ 246 B，對端 re-encode 恆不拋；`relayOneFrame` 其餘路徑僅 Map/token/gauge 操作，無外部可注入例外；`sock.send` 回 boolean 不拋（throw 臂由內層 501-504 接住）。實證：300 B inner payload 在**測試側**的外層 `encodeMtUdpFrame` 即先拋 RangeError——協議層不存在可誘發該臂的 datagram；不保留測試（不虛標）。
  - **驗證**：`tsc --noEmit` **0 錯誤**；`bun test` 維持 **845 pass／0 fail**；DA:0 **237 行／15 檔**基準不變（未重跑 coverage，本輪無碼變更）。
- **新文件**：`docs/inventory/I_ENV_LIMITS.md` 新增 **II-11**；歷史數字保留不動。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#159`。
- **CI**：docs-only commit `2370c52` → **CI run 49200732833 success**（`build-and-test`；
  註：`0f543f3` 的 CI run 49200627494 因 `2370c52` 推送而被自動取消，其內容已由本 run 的 checkout 涵蓋）。

## 文件維護紀錄（2026-12-14 `#160`）

- **`#160` 第三十六輪 — A 類待補清單結案覆核（src/tests 零變更，純裁定）**
  - `smokeProbe.ts` `209-210`（"expected Mode-0 Connect frame first"）→ **D（結構不可達）**：`ClientFrameCodec` 未建 sessionKey 前僅能 decode Mode-0 Connect（Mode-3 位元組停在 rxBuf 或拋 FramingError 被 probe 內層 try 接住），Connect 解出後立即 break，同批次無第二個 decode；Mode-3 幀到達時 `connectChecked` 已為 true。既有 5 個 fake-server 臂覆蓋全數可構造形態；II-4 補充第 14 項結案為 D（不虛標）。
  - **II-4 及其補充（#156-#159）A 類待補清單至此全數結案**：game/room/login/shop/social/world/lobby/server/udp/square/adminCli/smokeProbe 各項均已落測或改判 B/C/D；DA:0 現存 **237 行／15 檔，0 行 A 類、0 行未裁定**（裁定窮盡，非清零）。
  - **驗證**：`tsc --noEmit` **0 錯誤**；`bun test` 維持 **845 pass／0 fail／2,339,471 expects**；DA:0 **237 行／15 檔**基準沿用 #158（未重跑 coverage，本輪無碼變更）。
- **新文件**：`docs/inventory/I_ENV_LIMITS.md` 新增 **II-12**；歷史數字保留不動。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#160`。
- **CI**：docs-only commit `2986c05` → **CI run 49201179240 success**（`build-and-test`；
  註：`d0e048f` 的 CI run 49201052662 因本次推送被自動取消，其內容已由本 run 的 checkout 涵蓋）。

## 文件維護紀錄（2026-12-14 `#161`）

- **`#161` 第三十七輪 — README / H / EXHAUSTIVE_INVENTORY / server\README 現值同步（src/tests 零變更，純文件）**
  - `README.md` 新增「現況（2026-12-14，`#155`–`#160` DA:0 裁定輪）」段：實測值（845 pass／2,339,471 expects／99.08% line／DA:0 **237 行／15 檔、0 A 類、0 未裁定**）、Phase 234g–237 新增守衛清單、六項裁定更正（1901／770-771／494／1029／509-512／209-210）同步揭露；歷史 `現況` 章節一律不動。
  - `docs/inventory/H_REVERIFICATION.md` §測試套件新增「#155–#160 第三十一～三十六輪複驗」條目（98.95 → 99.06 → 99.08% line 演進；DA:0 282→237）。
  - `docs/EXHAUSTIVE_INVENTORY.md` 「現行值／最新狀態先看這裡」兩處改為 `#161` 實測值（736 pass／489 DA:0 等第二十輪值降級為「保留不動」參考，不刪除）；test LOC 更新 58,303 → **61,914**。
  - `server/README.md` 導覽列新增「Verification status (2026-12-14)」列（現行現值 845 pass／2,339,471 expects／DA:0 237），`#152` 列降級為「當時值」；Quick Start 末尾新增「Verification status (2026-12-14, #155-#161 DA:0 adjudication rounds)」節（845 pass／99.08% line／DA:0 237、Phase 234g–237 守衛、六項裁定更正、CI 鏈）；`#152` 及各輪戳值保留不動。
  - `docs/AUDIT_LOG.md` 新增 §E「`#153`–`#161` DA:0 裁定輪」索引補記（無新增 audit 分檔條目；指向 MAINTENANCE_LOG / I_ENV_LIMITS）。
  - **驗證**：`tsc --noEmit` **0 錯誤**（文件變更未重跑 coverage）；`bun test` 維持 **845 pass／0 fail**。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#161`。
- **CI**：docs-only commit `e290f5a` → **CI run 49202165140 success**（`build-and-test`；
  註：`b2da8b6` 的 CI run 49201496989 success 為回填 commit 的獨立執行）。

- **`#161` 回填（docs-only）**：`abf922e`（第三十七輪回填；CI run 49202487369 已被 `be4e25b` 推送自動取消，docs-only）→ `be4e25b`（EXHAUSTIVE_INVENTORY／server README 現行值同步；**CI run 49202667134 success**）。

## 文件維護紀錄（2026-12-14 `#162` — 測試例數勘誤）

- **`#162` 第三十八輪 — `tests/da0_handler_arms.test.ts` 例數勘誤（純文件；不改碼）**
  - **Phase 236（`931e737`）實為新增 6 例**（docs 記載 7 例）：`git diff 56fd839..931e737 -- server/tests/da0_handler_arms.test.ts` 之 `^+` 行匹配 `test(` 僅 **6**；全檔 `grep -cE '^\s*test\('` **174 → 180**（docs 記載 181，差 1）。`list-coupon-redemptions 1901` 撤除例之註記計入了「7 例」。
  - **Phase 237（`99cba1b`）**：全檔 **180 → 184**（`+4` 正確）；docs 記載「全檔現 185 例」差 1。
  - **現行全檔：184 例**（`grep -oE '\btest\(' | wc -l`＝184）。
  - **交叉驗算**：`bun test` 通過總數 828 → 835 → 841 → 845 與 +7/+6/+4 一致（841＝835+6）；歷輪 `bun test` 戳值**不更動**。
  - **更正位置**（本輪實際改動）：`I_ENV_LIMITS.md` II-9／II-10 原句加「更正」旗標＋新增 **§II-13**（完整勘誤）；`H_REVERIFICATION.md` #161 條目改「Phase 236 新增 6 例／全檔 184 例」；`AUDIT_LOG.md` §E 改「+7/+6/+4 例」；`README.md`「現況」段、`server/README.md`「Verification status (2026-12-14)」段改 **184 例**。
  - **保留不動**：`#156`／`#157`／`#158` 原條目文字（歷史戳值，含 `931e737` commit message「+7 tests」）；均以本條目與 §II-13 為準。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#162`。
- **驗證**：`tsc --noEmit` **0 錯誤**（未跑 coverage，無碼變更；`bun test` 維持 **845 pass／0 fail** — 純文件變更未重跑）。
- **CI**：run `49256795811` **success**（2m 左右，與既有 baselines 一致）；HEAD `b39e27d`。

- **`#162` 回填（docs-only）**：`2b2a3e6`（§II-13 勘誤入庫；**CI run 49203348625 success**）。

## 文件維護紀錄（2026-12-14 `#163` — coverage 全新重跑複驗）

- **`#163` 第三十九輪 — coverage/`bun test` 全新重跑複驗（零碼變更；純確認）**
  - HEAD `9a73cdd`（含 `#161`／`#162` 純文件輪）全新實跑：`rm -rf coverage && bun test --coverage --coverage-reporter=lcov` → **845 pass／0 fail／2,339,471 expects／15 檔**（142.5 s）；`tsc --noEmit` **0 錯誤**；lcov **99.08% line（25,395/25,632）／files＝44**；DA:0 **237 行／15 檔**（逐檔分佈 server 45／udp 40／smokeProbe 40／makeMultisvr 36／packArchive 18／packSubformats 16／square 12／spritePng 10／login 6／social 4／adminCli 4／game 2／shop 2／catalogs 1／router 1）——與 `#158` 記錄**完全一致**。
  - **結論**：`#161`／`#162` 純文件變更未造成任何數值漂移；`coverage/` 驗後即刪；工作樹乾淨。0 A 類、0 行未裁定（裁定窮盡，不宣稱清零）之結論不變。
- **號次註記**：`#149`／`#150` 撞號史保留；本輪編號 `#163`。
- **CI**：run `49260508362` **success**（2m 左右）；HEAD `ba34b6d`。

- **`#163` 回填（docs-only）**：`06b7fb4`（覆驗確認入庫；**CI run 49205883097 success**）。

## 文件維護紀錄（2026-12-14 `#164` — 竭盡式四類全庫複核（零 src 變更）＋環境重建事件）

**環境重建事件（誠實揭露）**：本輪開場發現工作樹 `.git` 被平台重建為**淺 clone**（僅含 `f31c03f` 33 個二進位資產；所有程式碼/docs 檔案皆為 untracked；本機分支錯指 `f31c03f`）。完整診斷後：
- 遠端 `origin/arena/4d7fcb9c-bnb-tw-34` 仍完整（`8a5ec50`）；以 `git hash-object` 逐檔比對，**141/141 檔與工作樹 byte-exact 一致**（108 個非資產檔＋33 個 `f31c03f` 資產），`git ls-files --others` 無多餘檔案；
- 修復：`git fetch --unshallow origin` → `git reset --mixed 8a5ec50`（索引重建、**工作樹零改動**）→ `--set-upstream-to=origin/arena/4d7fcb9c-bnb-tw-34`；現 `git status` clean、歷史完整；
- Bun runtime 不在 PATH：`npm install -g bun@1.4.5`（registry.npmjs.org）＋ `bun install --frozen-lockfile` 後重驗：`tsc --noEmit` **0 錯誤**、`bun test` **845 pass／0 fail／2,339,471 expects／15 檔**。

**竭盡式四類機器複核＋逐項源碼查核（`#164`，HEAD `8a5ec50`）結果：**

| 類別 | 掃描 | 結果 |
|---|---|---|
| 未知 | TODO/FIXME/XXX/HACK/WIP（word-boundary） | **0** |
| 未知 | `not[- ]implemented`／`unimplemented`／`placeholder` | **0** |
| 未知 | `@ts-ignore`／`@ts-expect-error`／`as any`／`as unknown as`／顯式 `: any` | **0**（文件舊稱 0 屬實） |
| 未知 | 測試 `.skip`／`.todo`／`describe.skip` | **0** |
| 有疑慮 | 79 個無 log/throw/send 的 catch → 逐一歸因 | **全為刻意**（teardown close-race／deep 驗證器 errors.push／best-effort rollback／CLI console.error／協定失敗→送錯誤封包（spot-check login 657／shop 1900／room 2047 確認會送 S→C 錯誤）；**0 靜默吞錯** |
| 有疑慮 | 非空斷言 `!.` | 23 處全部為**先界限檢查後索引**慣用法（`noUncheckedIndexedAccess` 下安全） |
| 有疑慮 | `switch` 無 `default:` | **8/8 皆有 default**（`noFallthroughCasesInSwitch`＋`strict`） |
| 有疑慮 | `JSON.parse` 無 try | **0**（2 處全部有 try/guard：externalConfig 741、smokeProbe 300） |
| 有疑慮 | 固定 `while (true)` | 2 處（framing.ts:303 有 break／packSubformats.ts:2024 LCID `lcid===0` 終止＋全界限拋錯）✓ |
| 有疑慮 | `process.env` 直讀（config.ts 外） | 4 處全為**刻意且有註解**（udp.ts logStandaloneWarn 之 BNB_LOG_FORMAT standalone fallback；smokeProbe env DI 預設參數；adminCli 兩處 BNB_CONFIG_FILE bootstrap）；其餘 **51** 個 BNB_* 全經 config 集中且**文件全數有記**（交叉核對 undocumented＝0） |
| 有疑慮 | 空 catch／`catch {}` | **0**；`void` 2 處（shop periodOrOpt 刻意忽略客戶端工期、安全裁定；index.ts gracefulStop fire-and-forget 含 catch/finally）刻意 |
| 硬編碼 | 密鑰/Token/密碼字樣字面值（src） | **0**；git ls-files 無 `.env`/`.pem`/`.key`/憑證 |
| 硬編碼 | 外部網址/IP | 全為文件化 config 預設（`127.0.0.1` bind、makeMultisvr `3838` 工具預設、loopback IPv6）；URL 全為模板/註解 |
| 硬編碼 | 依賴風險 | `bun audit` **0 漏洞／28 packages**；`iconv-lite` 唯一生產依賴且確實使用（cp950.ts）；CI 最小權限＋actions commit-pinned＋frozen lockfile |
| 缺失未實作 | 全 src 無 unimplemented/placeholder 入口；§C 缺失均為**外部限制或刻意決定**（見 C_MISSING_FEATURES.md）；`process.exit` 僅 index.ts（main）；`console.*` 僅 index.ts 啟動橫幅與 CLI 工具 | ✓ |
| 缺失未實作 | `console.error` 路徑（CLI tools）皆帶訊息+退出碼；smokeProbe HTTP 失敗如實回報 | ✓ |
| 指標宣稱核對 | README「prom 現行 44 `# TYPE`」 | **屬實**（`grep -c '# TYPE' src/metrics.ts`＝44） |
| 指標宣稱核對 | tsconfig strict 全套（noUnusedLocals/noUnusedParameters/noUncheckedIndexedAccess/noFallthroughCasesInSwitch/noImplicitOverride） | **屬實**（tsconfig.json 核對） |
| 文件測試 | 34 個 md 之相對連結 | **0 斷鏈**（8 個 `](…)` 命中全為 code span 內欄位標注假陽性，G_PHASE178_CHANGES.md 已記載同類） |

**結論：四類均無需要 src／tests 修改的新缺陷；本輪零碼變更。**（舊有 86_400_000 直寫 vs packet.ts 之 OLE 常數等屬**風格不一致、非缺陷**，刻意不 churn。）

**覆驗（#164）**：`rm -rf coverage && bun test --coverage --coverage-reporter=lcov` → **845 pass／0 fail／2,339,471 expects／15 檔**；lcov **99.08%（25,395/25,632）／files＝44**；DA:0 **237 行／15 檔**（逐檔與 #158/#163 分佈完全一致：server 45/udp 40/smokeProbe 40/makeMultisvr 36/packArchive 18/packSubformats 16/square 12/spritePng 10/login 6/social 4/adminCli 4/game 2/shop 2/catalogs 1/router 1）；`coverage/` 驗後即刪；工作樹乾淨。不宣稱清零；0 A 類、0 未裁定。
- **號次註記**：本輪編號 `#164`。
- **CI**：本輪各 commit（`56fd839`／`931e737`／`99cba1b` 補測、`2370c52`／`2986c05` 裁定、`e290f5a`／`abf922e` 文件同步）皆 **success**（見上節各輪）；docs 回填 `6b49b27`（CI run `49215887421` success）。**勘誤**：本行原誤植 `#167` 之 run `49273690926`（`2m16s`、846→849 tests）——為 `#167` 回填時誤改，已於 `#168` 回合更正。

- **`#164` 回填（docs-only）**：`6b49b27`（四類複核紀錄入庫；**CI run 49215887421 success**）。

## 文件維護紀錄（2026-12-14 `#165` — 實機商城進不去：TW v34 主連線 TCP 共用缺陷修復）

**問題回報**：使用者回報「無法進入商城」（點商城按鈕無反應）。

**根因（反編譯 CA.exe.c 三重佐證＋雙 TCP Socket 架構文件）**：
1. `CShopConnectionMan`（`dword_8D8EAC`，singleton；`sub_577A6C` L339984）在 `*(dword_8D1AC0+39)!=0`（由 **S→C 263** 解鎖商場按鈕；本服 bootstrap 已下發）時送出 **C→S 319**；
2. **S→C 261** 客戶端處理器 `sub_577CA3`（L340110）：`R_u8!=0`（`sub_7228C0`）且 `this+12==2`（319 已送出之標記）→ 呼叫 `sub_577B7D`（L340048）送出 **C→S 37**；
3. **C→S 37 在「活動 Socket」＝主連線 TCP 上**（見 `docs/packets/01_TRANSPORT_AND_CRYPTO.md`「雙 TCP Socket 架構」：Login／Channel／Game／Shop／Market **共用** `*(this+13)` 主連線 Socket；`sub_5FDCA3`→`sub_6612CC`→`activeSock`；`sub_62F011(pkt)`＝`pkt->vtable[+96]`＝SEND_TCP）；
4. 本服 `isOpcodeAllowedForService("channel"/"square")` 卻**封鎖 37**（`opcode !== 37` / `opcode === 37 || opcode === 388`）→ C→S 37 被靜默丟棄 → **S→C 16 永不送出 → 客戶端卡在 Lobby，商城無法進入**。既有 shopTcp（:3841）為「相容舊版 C→S 6」路徑與冒煙探測使用，TW v34 客戶端根本不會連它（舊 e2e 皆直接對 shopTcp 送 37，未覆蓋真實主連線路徑）。

**修復（`server/src/handlers/router.ts`，src 零邏輯變更、僅 ACL gate）**：
- `service === "channel"`：移除 `opcode !== 37` 封鎖（TW v34 正規商場流程 rides channel socket）；
- `service === "square"`：移除 `opcode === 37`，並把 `opcode !== 37` 加入 74..199 白名單排除（stage 20 在廣場 socket 上亦可進商城，與協定一致）；
- shop service 不變；login service 37 維持拒絕。

**測試**：
- 新增 e2e 回歸測試「shop transition rides the main channel socket」（`tests/e2e_server.test.ts`）：chClient 送 319（subParam 0）→ 期待 S→C 261 u8 1 → 同連線送 37（destType 1）→ 期待 S→C 64/65/66/201/196/198/199（`u8 1`）→ S→C 16（lucci=DB lucci、三個 streamHash、`remaining===0`）。
- 更新 Phase 32 (8)「cross-service」：舊斷言「CS 37 在 channel 被靜默忽略」改為**與 CS 6 一致**：偽造 authKey → **S→C 14 u8 2**（`denyLoginWithFailure`；此前為 Phase 32 刻意 hardening，與真實 TW v34 客戶端流程不相容，已由本輪 superseded 並在測試名稱註明）。
- 更新 Phase 207（`tests/protocol_inventory.test.ts`）：(g) fidelity 三個 snippet 改為新 gate；`serviceAllows` 鏡像一併更新；負向控制「channel/square 37 blocked」改為 `true`（shared main TCP）。

**驗證（全新實跑，環境重建後）**：`tsc --noEmit` **0 錯誤**；`bun test` **846 pass／0 fail／2,339,559 expects／15 檔**（+1 回歸測試）；coverage（驗後即刪）**99.08% line（25,395/25,632）／files＝44**、lcov `DA:0` **237 行／15 檔**（逐檔與 #158/#163/#164 完全一致，router.ts 維持 1 行）。
- **號次註記**：本輪編號 `#165`；修復後 TW v34 客戶端商場流程（Stage 14 `CShopStageNew`）可真正進入。商城相關協定文件（`01_TRANSPORT_AND_CRYPTO.md`／`06` S→C 261 註記／`09`「Shop / Market TCP 可與 Channel 共用」）**原本即為正確，不需更動**——是 src 漂移。
- **誠實聲明**：Phase 32 原「CS 37 channel 靜默丟棄」hardening 被刻意放寬（無資安損失：偽造 token 與 CS 6 一樣回 S→C 14 u8 2）；Docker 未實跑；真實 CA.exe 交互仍未點按驗證（協定一致性依反編譯逐行對齊＋本輪 e2e）；無 LICENSE。
- **環境事件**：本輪沙箱 `.git` 再次重建為淺 clone、Bun 遺失；141/141 blob byte-exact 比對後以 `reset --mixed` 重建索引、工作樹零改動；`npm install -g bun@1.4.5` 恢復（registry.npmjs.org）。
- **CI**：run `49257274930` **success**（docs 回填；程式碼 run `49256795811` success，HEAD `b39e27d`）。

## 文件維護紀錄（2026-12-14 `#166` — 全庫再盤點：Prometheus `# HELP` 補齊＋README 勘誤＋現行值同步）

**回填（#165 docs-only）**：`dc8a8d5`（`#165` CI run 回填入庫；**CI run `49257274930` success**，2m 左右——`#165` 程式碼提交 `b39e27d` 之 run `49256795811` success 已入庫）。

**使用者指示（第十六度）**：「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分——竭盡所能把它們全都徹底弄清楚並仔細實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理」。

**本輪新角度**：Prometheus exposition 格式完整性（`# TYPE` 有而 `# HELP` 全無）＋環境變數對帳精確化＋README 行內重複句勘誤＋現行值文件與 `#165` 後現實對齊（EXHAUSTIVE/server·README 導覽列仍寫 845，屬漂移）。

| 類別 | 掃描／查核 | 結果 |
|---|---|---|
| 未知 | TODO/FIXME/XXX/HACK/WIP（word-boundary）、`not[- ]implemented`、`@ts-ignore`/`as any`/`as unknown as`/顯式 `: any`、測試 `.skip`/`.todo`、`child_process`/`eval`/`new Function`/`Math.random` | **全 0** |
| 有疑慮 | `adminCli stats` SQL 識別字插值 | 已有 `/^[A-Za-z_][A-Za-z0-9_]*$/` 防護＋RangeError；呼叫點僅字串字面量——**非缺陷** |
| 有疑慮 | `JSON.parse` 無 try（2 處：externalConfig／smokeProbe） | 皆有 try/guard——**0 洩漏** |
| 有疑慮 | `.then(` 無 `.catch` | 僅 session FIFO `.then(run, run)`（雙參，拒絕不中斷佇列）——**刻意** |
| 有疑慮 | 固定 `while (true)`（2 處：framing／packSubformats） | 皆有界終止——**刻意** |
| 有疑慮 | `getMetricsSnapshot()` 消費點 | `/health`、`/healthz`、`/metrics`（JSON 快照）皆真實消費；`catalogItems/catalogMaps` 為 JSON body 專用——**非死碼** |
| 有疑慮 | metrics HELP 缺失 | **已實修**（見下） |
| 硬編碼 | 53 個真實 `BNB_*` env ↔ `.env.example`／server README／docs | **0 缺 0 多**（56 個 token 扣 3 個 TS 常數 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS`；`#164` 之「51」為當時統計口徑保留） |
| 硬編碼 | `bun audit` | **0 漏洞**（28 packages） |
| 缺失未實作 | 文件化 C→S opcode ↔ router `case` | **234/234 全有 case**（`338` 亦收錄；非 opcode switch 之 `case 1/14/17`＝structs／game／catalogs 之模式常數，非 opcode） |
| 缺失未實作 | **Prometheus exposition 無 `# HELP`**（44 `# TYPE` 全無配對 `# HELP`） | **已實修**：`world.ts formatPrometheusMetrics` 補齊 44 條 `# HELP`（固定英文描述）；新增 e2e 斷言（HELP 44 條且 HELP/TYPE 指標名集合一致） |

**新發現並修正之文件缺陷（皆為本輪勘誤，歷史數字保留）**：
1. `README.md` `#164` 條目**行內重複句**（同一段落兩次）——已刪除重複；
2. `docs/EXHAUSTIVE_INVENTORY.md`／`server/README.md` 導覽列／`docs/SERVER_AUDIT.md` 現行值段仍寫 **845 pass／2,339,471**（`#165` 已升為 846／2,339,559）——已對齊現值並保留當時值；
3. `#164` 複核表中「`grep -c '# TYPE' src/metrics.ts`」之 `src/metrics.ts` 路徑有誤（現行指標定義於 `src/state/world.ts`）——記錄勘誤，不改寫歷史；
4. `docs/EXHAUSTIVE_INVENTORY.md`「src 零變更」口徑於 `#165` 後已不成立——現行值段已改寫。

**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test --coverage --coverage-reporter=lcov` → **846 pass／0 fail／2,339,561 expects／15 檔**；coverage **99.08% line（25,440/25,676）／files＝44**；lcov `DA:0` **236 行／15 檔**（server.ts 45→**44**；其餘逐檔不變；0 A 類、0 未裁定，**不宣稱清零**）；`coverage/` 驗後即刪；src **37,847 行／45 檔**；test LOC **61,967**；prom **44 `# TYPE`＋44 `# HELP`**。

- **CI**：run `49260508362` **success**（HEAD `ba34b6d`）。
## 文件維護紀錄（2026-12-14 `#167` — 選地圖畫面清單空白根因修復（`S→C 206` 可見性閘門三位元組））

**使用者回報**：實機（TW v34，`bun run` 啟動）全新帳號進入選地圖畫面，**清單一片空白**；環境無 `Fx.idd`（僅 `Fx.idd.zip`）。重現＝選地圖畫面／blank_list／無 `Fx.idd`／bun 啟動。

**根因（CA.exe 逆向逐行對照，非缺 Fx.idd）**：`Fx.idd` 僅供進入地圖時裝入 `Map/*` 圖素；清單繪製不經過它，空檔不是成因（`unzip -t Fx.idd.zip` 完整；`unzip -n` 解壓 113,797,734 B 只為驗證）。`S→C 206` map SmartStream 的 entry（`sub_50BBA1` 解析）有三道**全部必須通過**的客戶端可見性閘門，而本服此前三處皆錯：

| 欄位 | 閘門（CA.exe） | 舊值 | 新值 |
|---|---|---|---|
| `+4` `themeType`（`DEFAULT_MAPS` 12 筆） | `sub_50BADE`：只保留 `entry+4 == CDynamicMapMan+72`（一般帳號權限桶＝`0`，`sub_5093F0`；僅 `entry+228==1` 可 premium bypass） | `1..10`（會把全部一般帳號的 entry 剔除） | **`0`**（全部 12 筆；`id=1` 原為 0 不變） |
| `+152` `flagA` | `sub_509870`：值 ∈ {1,5,6,7} 繞過 `sub_50AF68` 的 MapGroupVisible registry 閘門（全新安裝各群組全 hidden ⇒ 無 bypass 永遠空白）；`1` 不觸發 `sub_5099B6`/`sub_5096C1` premium/special 檢查，且 `CPrepareStage` 起戰前驗證路徑 `!sub_509870` 跳過 maxPlayers 比較 | `0` | **`1`** |
| `+205` `enabled` | `sub_50983F`：`sub_50A11E` 正常大廳可見性閘門，==0 時無條件拒絕 | `0` | **`1`** |
| `+153` `flagB`、`+204` `reqLevel` | `sub_5099DC`（special 110/180/245）、`sub_509F1A`（reqLevel 閘） | `0` | `0`（維持） |

**修復**：`server/src/data/catalogs.ts` — `MapDef.themeType` 註解改寫（可見性 tier 語意）、`DEFAULT_MAPS` 12 筆 `themeType` → `0`、`encodeMapListStream` `+152` → `1`／`+205` → `1`，註解附完整依據。**協議文件**：`docs/packets/02_SHARED_STRUCTS.md` §13 新增「206 地圖清單表欄位序與客戶端可見性閘門」與本條目交叉引用。

**驗收口徑與模擬驗證**：以臨時腳本（用後即刪）依 `sub_50BADE`/`sub_509870`/`sub_50983F`/`sub_509F1A`/`sub_509B02` 述詞逐位元組解碼 `encodeMapListStream(DEFAULT_MAPS)` 的輸出——全新一般帳號視角 **12/12 可見**（修復前 0/12）。

**環境修復（同輪）**：沙箱 `.git` 再度為 f31c03f 淺 clone 且索引只認 33 個二進位、`server/` 全數 untracked；`git fetch origin arena/4d7fcb9c-bnb-tw-34`（FETCH_HEAD=`0cebd4b`）後工作樹與 `0cebd4b` 逐檔比對，僅 `catalogs.ts` 為本輪修復（+48/−17），`git reset --mixed FETCH_HEAD` 重建索引（零工作樹改動、無任何 local commit 獨有內容丟失）。**`Fx.idd`（解壓產物，113,797,734 B）已刪**（`.gitignore` 已有 `/Fx.idd`；多數測試直接串流 `Fx.idd.zip`；刪除以符合 e2e Phase 146 斷言 `existsSync(repoRoot/Fx.idd) === false`）。`bun install` 補齊 `node_modules`（iconv-lite 等 8 套件；此前 `bun test` 整包中斷、僅 33 tests 跑完，19 pass/14 fail/14 errors——**不計為修復結論**）。

**驗證（全新實跑，環境重建後）**：`tsc --noEmit` **0 錯誤**；`bun test` **849 pass／0 fail／2,339,681 expects／15 檔**（repair 後全綠，含 e2e Phase 146 恢復 pass；另新增 `tests/crypto_codec.test.ts` `Phase 238` 3 例守衛 206 可見性閘門：bytes 斷言＋fresh-install 述詞重放 12/12 可見＋負向控制 0/12＋rawLen 1418 鎖定）；`bun audit` **0 漏洞**（28 packages）；coverage（lcov 重生、驗後即刪）**99.08% line（25,439/25,676）／files＝44**、lcov `DA:0` **237 行／15 檔**（本輪逐檔：server 45／udp 40／smokeProbe 40／makeMultisvr 36／packArchive 18／packSubformats 16／square 12／spritePng 10／login 6／social 4／adminCli 4／game 2／shop 2／catalogs 1／router 1——與 `#164` 分佈一致；`#166` 記 236（server 44），本輪 instrumentation 落點 server 回到 45，如實記錄，不改歷史數字）；src **37,878 行／45 檔**（`catalogs.ts` +31）；test LOC **62,085**（+118：`Phase 238` 守衛）。

- **誠實聲明**：本輪**仍未在真實 Windows CA.exe 上點按驗證**；正確性依據為二進位逐行對照（`sub_50BBA1`/`sub_50BADE`/`sub_50AF68`/`sub_50A11E`/`sub_509870`/`sub_50983F`/`sub_5093F0`/`sub_5099DC`/`sub_5098DB`/`sub_509F1A`，CA.exe.c）＋協定級 e2e＋述詞模擬。請在真實客戶端確認進入房間/大廳後選地圖畫面出現 12 筆地圖。Docker 未實跑；無 LICENSE。
- **變更**：`server/src/data/catalogs.ts`、`docs/packets/02_SHARED_STRUCTS.md`、`docs/inventory/MAINTENANCE_LOG.md`、README（本輪現況段）、`docs/EXHAUSTIVE_INVENTORY.md`／`docs/SERVER_AUDIT.md`（現行值）、`server/README.md`（導覽列）。
- **CI**：run `49273690926` **success**（HEAD `39aedc9`，2m19s）。
## 文件維護紀錄（2026-12-14 `#168` — 四類竭盡盤點第十八輪：機器掃描全綠＋新角度 4 項實測發現修復）

**使用者指示（第十八度）**：「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分——竭盡所能把它們全都徹底弄清楚並仔細實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理。」

**本輪方法（全新實跑）**：四類機器掃描全量重跑＋新角度（錨點驗證、健康檢查常數對帳、工具產出→config round-trip、追蹤檔 content-hash 去重、文件行號漂移、docs 中未實作 script/檔案對帳），發現 4 項實測問題並全數修復；其餘全數既有裁定再次確認。

| 類別 | 掃描／查核 | 結果 |
|---|---|---|
| 未知 | TODO/FIXME/XXX/HACK/WIP（word-boundary）、`not implemented`/`placeholder`、`@ts-ignore`/`@ts-nocheck`、顯式 `as any`（protocol_inventory 守門）、測試 `.skip`/`.todo`/`.only`、`child_process`/`eval`/`new Function`/`Math.random`（src） | **全 0**（唯一命中為測試字串 `"hack"`） |
| 未知 | src 匯出符號 **528** 個 ↔ src/tests 全域引用掃描 | **死匯出 0** |
| 未知 | 控制字元（<0x09／0x0E-0x1F／0x7F）掃描 src | **0** |
| 有疑慮 | `catch {`（無 binding）67 處、空 catch | 逐一確認皆刻意（teardown close-race／verifier errors.push／best-effort rollback／tx-failure→錯誤回覆；與 `#163`/`#164` 裁定一致）；**裸空 catch 0** |
| 有疑慮 | `process.env`（config.ts 外） | 4 處刻意有註解（udp LOG_FORMAT、adminCli/smokeProbe 路徑）——非缺陷 |
| 有疑慮 | `process.exit`（index.ts 外的 tools 外） | index.ts 入口 5 處（啟動失敗/訊號退出，設計如此）；tools 內屬 CLI 設計 |
| 有疑慮 | `console.*`（logger/index/tools 之外） | 0 |
| 有疑慮 | `127.0.0.1`/`localhost`/ports 字面值（src） | 全數為註解/預設值/CLI 說明——非硬編碼行為 |
| 硬編碼 | `BNB_*` env：src 56 token ↔ `.env.example` 53 ↔ docs corpus | 3 個差額＝TS 常數（`BNB_ANIM_TICK_MS`/`BNB_ITEM_ANIM_TICKS`/`BNB_PLAYER_COLORS`）——與 `#166` 裁定一致；**0 缺 0 多**；文件化例外僅 `BNB_PHASE202_FAKE_KNOB_SENTINEL` 測試 sentinel（`Phase 202` anti-vacuous 負向控制） |
| 硬編碼 | Docker/CI 一致性：EXPOSE＝6 服務預設埠、compose 參數化同埠、HEALTHCHECK probe 常數 | **新發現並修復**：HEALTHCHECK 以字面值內嵌 `[3,0,5,0xa6]`/`030002b3`，無測試守門 → 新增 Phase 123 延伸測試（從 `LOGIN_PROBE_REQUEST/RESPONSE` 推導對帳） |
| 缺失未實作 | documented opcodes ↔ router `case` | **235 = 235**（`Phase 202`/`207` 守門，全綠不變） |
| 缺失未實作 | 無界 `while (true)`（2 處） | framing/packSubformats：皆有界終止（buffer 耗盡／LCID 0 哨兵／truncation throw）——刻意，非缺陷 |
| 缺失未實作 | **錨點斷鏈**（新角度，前輪未掃） | **新發現並修復**：`server/README.md` 導覽列 `#…-fourteenth-round-loading-channel-info-fix` ↔ 實際 heading slug `…-loadingchannelinfo-fix`（GitHub slugify 規則）——已修正；全庫 34 檔錨點機器複掃 **0** 斷鏈（僅此 1 處） |
| 缺失未實作 | `extraMaps[]` 運算子文件（`BNB_CONFIG_FILE` 對外面） | **新發現並補齊**：`server/README.md` 新增 `extraMaps[]` 欄位語意區塊（特別是 `themeType`＝客戶端可見性 tier，`0`＝一般帳號可見；generated catalog 恆 `0`）＋`externalConfig.ts` `extraMaps` 解析點註解；語意與 `#167` 根因直接相關（當初即 operator 級誤配同類） |
| 缺失未實作 | `export-map-catalog --wrap-config` → `check-config` round-trip | 既有 e2e（Phase 155）覆蓋——generate→validate 鏈完整，無需新碼 |
| 缺失未實作 | Prom `# TYPE` 44／`# HELP` 44 | 不變（src 無指標變更） |
| 觀察（非缺陷） | 追蹤檔 content-hash 去重 | 2 組重複內容：`CxUni.fft`≡`CxUniGulim.fft`、`CxUniBold.fft`≡`CxUniGulimBold.fft`——原始客戶端字型同內容異名（官方套件事實），**不得刪改原始資產**，僅記錄 |
| 勘誤 | 文件引用 `catalogs.ts:757`／`:1206`／`:687-980` 等行號 | 皆為 `#167` 前狀態；`#167` 起 `catalogs.ts` +31 行（`~99`／`~226`／`~1349` 三處註解，後續行號依位置位移）；**歷史行號不改寫**（`#163`/`#164` 裁定紀錄引用的是當時檔案狀態） |

**驗證（全新實跑，環境重建後）**：`tsc --noEmit` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（新增 1 例 Phase 123 延伸守門）；`bun audit` **0 漏洞**（28 packages）；coverage（lcov 重生、驗後即刪）**99.08% line（25,439/25,676）／files＝44**、lcov `DA:0` **237 行／15 檔**（逐檔分佈與 `#167` 完全一致——server 45／udp 40／smokeProbe 40／makeMultisvr 36／packArchive 18／packSubformats 16／square 12／spritePng 10／login 6／social 4／adminCli 4／game 2／shop 2／catalogs 1／router 1）；src **37,882 行／45 檔**（`externalConfig.ts` +4 註解行）；test LOC **62,099**；`git fsck` **exit 0**；追蹤檔 **141**（0 執行位、0 零位元組）；md 相對連結＋錨點複掃 **0 斷鏈**。

- **誠實聲明**：真實 Windows CA.exe 實機點按仍未驗證；Docker daemon 未實跑（僅 Dockerfile/compose/CI 靜態對帳＋HEALTHCHECK 常數守門測試）；無 LICENSE；`CxUni*.fft` 重複內容組為官方套件事實，未動。
- **變更**：`server/README.md`（錨點修復＋`extraMaps[]` 欄位語意區塊）、`server/src/data/externalConfig.ts`（註解）、`server/tests/e2e_server.test.ts`（Phase 123 延伸 Docker HEALTHCHECK 漂移守門）、`docs/inventory/F_CONCERNS_RESOLVED.md`（F-17）、README／server README／`docs/EXHAUSTIVE_INVENTORY.md`／`docs/SERVER_AUDIT.md`／`docs/inventory/SUMMARY.md`（現行值）。
- **CI**：run `49278396015` **success**（HEAD `e0e5d42`，2m35s；type-check strict＋850 tests 全綠）。

## 文件維護紀錄（2026-12-14 `#169` — 第十九輪：追蹤檔案用途盤點（零引用官方二進位裁定）＋`.gitattributes` 補齊＋現行值文件勘誤（零 src／零 tests 變更））

**使用者指示（第十九度）**：「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；竭盡所能把它們全都徹底弄清楚並仔細實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理。」

**本輪方法（全新實跑；新角度）**：從「文件指路人→檔案存在」反查為「**追蹤的每個檔案各自是什麼**」——`git ls-files` 全量 141 檔逐檔用途裁定；並重跑前輪四類機器掃描（全綠、零變更）。**本輪 src／tests 零變更。**

| 類別 | 掃描／查核 | 結果 |
|---|---|---|
| 未知 | **8 個零引用官方客戶端二進位**（`DWK.dll`／`Mss32.dll`／`NDA.dll`／`NPA.dll`／`WFC.exe`／`dbghelp.dll`／`ijl15.dll`／`mssogg.asi`，全庫 0 提及；先前所有輪次未曾裁定） | **全數裁定**（`strings -e l` PE 版本資源＋`CA.exe.c` 交叉引用）：`Mss32.dll`＝Miles Sound System 7.0s ©1991-2006 RAD Game Tools、`ijl15.dll`＝Intel JPEG Library ©1998-2001 Intel、`dbghelp.dll`＝Microsoft Corporation（Windows 除錯輔助庫）——已證實；`DWK.dll`（僅 `InstallDWK`/`UninstallDWK` 間接關聯）／`NDA.dll`（NDA 1.0.0.1 ©2002，CompanyName 空白）／`NPA.dll`（MSAA ©2002）／`WFC.exe`（MSAA，無版本資源值）／`mssogg.asi`（【推定】Miles OGG 外掛，無版本字串）／`Patcher.exe`（版本資源鍵存在、值無法區分 `NewPatcher.exe` 職責）——**無證據者明確標「不臆測」**；完整 39 根目錄檔案用途＋SHA-256 見新檔 `docs/inventory/TRACKED_ASSETS.md`（含 `nm.bik`＝開場 Bink 影片、`CharTE`/`EmoTE`＝角色／表情貼圖包、`multisvr.ssd` 9 處引用等已證實項） |
| 未知 | `git ls-files -s` 模式／零位元組／執行位元；`git fsck`；`Fx.idd.zip` 完整性 | 141 檔全 mode `100644`；0 執行位元；0 零位元組；`git fsck` **exit 0**；`python zipfile.testzip()` **PASS**（entry `Fx.idd` 113,797,734 B） |
| 硬編碼 | 文件記載尺寸（`CharTE.idd`／`Fx.idd.zip`／`CxUni*.fft`×4／`d3dx9_30.dll`） | **全數吻合**（58,602,212／55,842,724／2,949,107×4／2,388,176 B）；`CxUni.fft`≡`CxUniGulim.fft`、`CxUniBold.fft`≡`CxUniGulimBold.fft`（sha256 完全一致，`#168` 記錄之官方同內容異名） |
| 缺失未實作 | **`.gitattributes` 未宣告三類追蹤文字檔** | **新發現並修復**：`*.sql`／`*.example`／`.dockerignore` 補 `text eol=lf`（此前全庫 3 個追蹤檔無行尾宣告；Windows `core.autocrlf=true` 可能引入 CRLF，`.env.example` 值尾 `\r` 有解析風險）；修復後 141 檔全數被涵蓋；repo 內文字檔 **0 CR 位元組** |
| 缺失未實作 | **README 目錄結構宣稱 `Map/*` 入庫** | 實際 **0 個 Map 檔追蹤**。**修復**：註明不入庫（官方客戶端自備；`Fx.idd.zip` 內含 `Fx.idd`） |
| 有疑慮 | **現行值文件漂移**（fresh clone 指引） | **新發現並修復**：README 快速開始 `bun test` 仍寫「736 pass／2,338,804 expects（第二十輪）」→ 同步 `#168` 現行值（**850 pass／2,339,686 expects**）；`FINAL_AUDIT_REPORT.md`／`docs/AUDIT_LOG.md` 兩處「現行值（2026-12-13 第二十輪）」降級為「上一現值參考（保留不動）」，置入 `#168` 現行值（歷史數字不動） |
| 缺失未實作 | `Map/*` 圖素 | 仍不入庫（官方客戶端自備；`Fx.idd` 僅供進入地圖時裝入 `Map/` 圖素，**清單繪製不依賴**——`#167` 根因分析）；運算子如需可自行自 `Fx.idd.zip` 解壓（README 記載） |
| 觀察 | docs 中路徑引用核對 | 1,057 處 `src/`／`tests/`／`server/` 路徑引用全量核對——僅 3 類既知（`server/config.json` 使用者本機 gitignored、`src/metrics.ts` 已於 `#168` 記錄勘誤、`tests/crypto.test.ts` 舊計畫已刪除項），**0 個未解釋缺失引用**；`metrics` 定義現於 `src/state/world.ts`（44 `# TYPE` ✓） |
| 觀察 | 索引重複定義 | `schema.sql`（19）與 `database.ts`（5）索引 2 組內容完全相同（`idx_characters_exp_wins`／`idx_guilds_points`，皆 `IF NOT EXISTS`）——刻意雙保險（legacy DB upgrade），非缺陷，**不 churn** |
| 有疑慮 | Docker／CI／compose | `oven/bun:1.4.5-slim` pin tag；CI action 全 pin commit SHA、`contents: read`、frozen lockfile；compose 非 root／read_only／cap_drop ALL——**0 新發現** |
| 未知 | md 連結＋錨點（本輪新文件加入後重掃） | **0 斷鏈**（`#169` 新增 TRACKED_ASSETS.md 後 34→35 檔；數字見 README `#168` 戳記更新） |

**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test --coverage --coverage-reporter=lcov` → **850 pass／0 fail／2,339,686 expects／15 檔**（167.6 s）；lcov **99.08% line（25,440/25,676）／files＝44**；`DA:0` **236 行／15 檔**（`server.ts` 44；其餘逐檔分佈與 `#167`/`#168` 一致：adminCli 4／catalogs 1／game 2／login 6／makeMultisvr 36／packArchive 18／packSubformats 16／router 1／shop 2／smokeProbe 40／social 4／spritePng 10／square 12／udp 40——`#166` 同記 236／server.ts 44；`#167`/`#168` 的 237／server.ts 45 為當時插樁落點，236↔237 為插樁邊界取整差，**不改寫歷史**）；`coverage/` 驗後即刪；`bun audit` **0 漏洞**（28 packages）；`git fsck` exit 0；src **37,882 行／45 檔**（零變更）；test LOC **62,099**（零變更）。

- **誠實聲明**：真實 Windows CA.exe 實機點按仍未驗證（選地圖疑義之根本確認仍需使用者於實機點按）；Docker daemon 未實跑（沙箱無 docker；僅靜態對帳＋HEALTHCHECK 常數守門測試）；無 LICENSE；官方營運資料為重建/示範；「用途未經本倉庫獨立確認」清單（`DWK.dll`／`NDA.dll`／`NPA.dll`／`WFC.exe`／`mssogg.asi`／`Patcher.exe`）僅記錄可觀測特徵，**不宣稱其功能**。
- **變更**：`docs/inventory/TRACKED_ASSETS.md`（**新增**，141 檔用途盤點）、`.gitattributes`（+3 規則）、README（`Map/*` 勘誤＋快速開始現行值＋`#169` 現況段＋稽核與盤點列表）、`docs/EXHAUSTIVE_INVENTORY.md`（分檔數 12→13＋結構＋目錄）、`docs/inventory/SUMMARY.md`（統計表 +1 列）、`docs/AUDIT_LOG.md`／`FINAL_AUDIT_REPORT.md`（現行值置換＋第二十輪降級）、`docs/inventory/F_CONCERNS_RESOLVED.md`（F-18）、`docs/inventory/MAINTENANCE_LOG.md`（本條目）。**src／tests 零變更**。
- **CI**：run `49283246492` **success**（HEAD `4013108`，2m36s created→updated；type-check strict＋850 tests 全綠）。

## 文件維護紀錄（2026-12-14 `#170` — 第二十輪：隱寫／參照完整性新角度掃描（1 項真實修正：測試註解 U+200B））

**使用者指示（第二十度）**：「繼續」——延續第四類竭盡盤點，改用先前未用過的機器角度：**隱寫 Unicode（bidi／zero-width／BOM）、docs 引用 commit SHA 存在性、md 現行值跨檔一致性、表格 pipe 審計、md orphan 偵測、tracked↔ignored 矛盾、test 執行是否污染 repo**。

**本輪方法（全新實跑）**：見各列；**src 零變更**；tests 1 註解字元修正（U+200B 移除，語意零變更）。

| 類別 | 掃描／查核（新角度） | 結果 |
|---|---|---|
| 未知 | **隱寫 Unicode 掃描**（tracked 全部文字檔：U+200B/200C/200D/2060/FEFF BOM、雙向控制符 U+202A–E／U+2066–69／U+200E–F、行/段分隔符 U+2028–29） | **1 項命中 → 已修復**：`server/tests/protocol_inventory.test.ts:968` 註解 `ont\u200bo`（「onto」中誤植零寬空格）——**測試註解、非字串、非語意**；已移除（全檔 0 隱寫字元；repo 全文字檔復掃 **CLEAN**）。非 Trojan Source：僅 RLM/LRO 類方向符為 0；U+200B 為視覺不可見雜訊，惟仍屬不應入庫字元 |
| 未知 | **docs 引用 commit SHA 存在性全量核對**（` `[0-9a-f]{7,40}` ` 去重 112 筆，含 a–f 者） | **104 筆存在於 git history**；其餘 8 筆全為**非 commit 字串之既知假陽性**：`030002b3`／`030005a6`＝probe packet bytes；`0c5077e5…`／`11d5960a…`＝CI 釘選的 GitHub action commit SHA（`actions/checkout`／`setup-bun`，非本倉庫 commit）；`4e1c25676a29b336c8c0bbf9ee9a9d76`＝md5（multisvr.local.ssd 重現性比對值）；`da46cb3`＝文件明記「暫存之全量 import 樹，未推送」（`README` DA:0 段已載明）——**0 個真正的缺失引用**；純數字候選（GitHub run id／port／bytes）不列入 commit 口徑 |
| 未知 | **md 現行值跨檔一致性**（`850 pass`、`2,339,686 expects`、`37,882`、`25,439/25,676`／`25,440/25,676`、`204`／`127`） | 全數一致（`#168` 現行值區塊；`#169`／`#170` 新條目引用同值；第二十輪舊值僅存於明示「保留不動」之歷史段） |
| 硬編碼 | **md 表格 pipe 審計**（全表頭↔列一致；剝除 inline code span 口徑） | **0 偏差**；唯一 2 筆命中為刻意 `\|` 轉義（`docs/packets/08_UDP_P2P_AND_SYNC.md:311`、`server/README.md:750`，皆為 cell 內「或」之 GFM 轉義）——非缺陷 |
| 缺失未實作 | **md orphan 偵測**（35 檔，每檔至少被 1 個其他 md 引用） | **0 orphan**（`docs/inventory/D_HARDCODED.md`／`E_CONFIG_DATA_GAPS.md`／`HISTORY.md`／`docs/audit/CLOSING_152.md` 各 1 處引用＝索引可達，非孤兒） |
| 有疑慮 | **tracked↔gitignore 矛盾**（`git check-ignore` 逐檔） | **0 矛盾**；**測試執行污染檢查**：全量 `bun test --coverage` 後 `git status` 僅含預期變更（`server/coverage/` 為 gitignore 產物且驗後已刪） |
| 觀察 | **npm registry 對照**（允許清單內 registry.npmjs.org） | `iconv-lite` latest＝**0.7.3**（與現行 `^0.7.3` 一致，無新版可升）；`typescript` latest＝7.0.2（本倉庫刻意釘選 **7.1.1-rc**，CI 全綠——RC 超前 stable，屬刻意選擇，**不降級**） |
| 未知 | 全新實跑覆蓋（tests 註解修正後） | `tsc --noEmit` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（~162 s）；lcov **99.08% line（25,440/25,676）／files＝44**；`DA:0` **236 行／15 檔**（`server.ts` 44，同 `#169` 重生值）；`coverage/` 驗後即刪；md 連結＋錨點複掃 **0 斷鏈**（35 檔） |

**誠實聲明**：真實 Windows CA.exe 實機點按仍未驗證；Docker daemon 未實跑；無 LICENSE；官方營運資料為重建/示範；本輪對 `tests/protocol_inventory.test.ts` 的修改**僅移除 1 個零寬空格字元（註解內）**，無行為變更——測試數／expects／coverage 與 `#169` 逐位一致。

- **變更**：`server/tests/protocol_inventory.test.ts`（註解 1 字元移除）、`docs/inventory/MAINTENANCE_LOG.md`（本條目）、`docs/inventory/F_CONCERNS_RESOLVED.md`（F-19）、README／server README（`#170` 現況段）。
- **CI**：run `49286329372` **success**（HEAD `9b2c040`，2m36s created→updated；type-check strict＋850 tests 全綠）。
- **CI 續（#170 收尾時補記）**：docs-only 回填 commit `9b79768` → run `49286832235` **cancelled**（`ci.yml` concurrency `cancel-in-progress`，被緊接的修正 push `0f5e365` 取代，**非測試失敗**）；erratum push `0f5e365` → run `49286844510` **success**。#170 於 `0f5e365` 正式閉環。

## 文件維護紀錄（2026-12-14 `#171` — 第二十一輪：fresh-clone 可重現性驗證（全綠）＋追蹤檔 141→142 漂移勘誤＋git 歷史個資疑慮記錄（零行為變更））

**使用者指示（第二十一次）**：「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；竭盡所能把它們全都徹底弄清楚並仔細實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理。」

**本輪方法（全新實跑；新角度）**：以**全新 fresh clone** 驗證「倉庫從提交狀態完整自足」——本地 `git clone --no-hardlinks` → 檢核 → `bun install` → typecheck → 全量測試；並掃描絕對路徑／個人資訊、核對追蹤檔數量。**src／tests／二進位零變更。**

| 類別 | 掃描／查核（新角度） | 結果 |
|---|---|---|
| 缺失未實作／有疑慮 | **fresh clone 可重現性**（HEAD `0f5e365`，`--no-hardlinks`） | clone → `git fsck` exit **0** → `git ls-files` **142 檔** → `bun install`（8 packages）→ `tsc --noEmit` **0 錯誤** → `bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（157.5 s）→ `git status` 乾淨——**倉庫完整自足、可重現** |
| 未知 | **tracked 檔絕對路徑／個資掃描**（`/home/user`、`/Users/`、`C:\Users`、`/mnt/`、常見個人 email 網域） | **0 真命中**（唯一命中為 `docs/inventory/G_PHASE178_CHANGES.md:1256` 描述本掃描本身之文字——假陽性）；惟 **git 歷史含 1 筆個人 Gmail**：`7b9088a`（2026-12-10，`chuicb <redacted-gmail>`，master 端 docs commit，shallow 邊界經 merge 入本分支，非本分支產物）——**不擅自改寫歷史**（破壞性；且須使用者明示）；`f31c03f` Initial commit 之 noreply `314798627+chuccb@users.noreply.github.com`（ID 與現行 `364932275+chuicb@…` 不同——疑為另一帳號或 typo，惟 noreply 非個資）；`arena-agent@localhost` 為 Arena 工作階段 commit（2026-12-12 ×3，`96dd626`／`628d1dc`／`8c5e5e4`）——本工作階段 commit 皆以 chuicb GitHub noreply 入庫 |
| 有疑慮 | **追蹤檔數量漂移**（`TRACKED_ASSETS.md` 入庫 → 141→**142**） | **新發現並修復**：`TRACKED_ASSETS.md` 本文、`SUMMARY.md` 覆核列、README 稽核與盤點／`#169` 現況段、`EXHAUSTIVE_INVENTORY.md` 兩處索引、README `.gitattributes` 條目——現況口徑同步為 142（含「本檔入庫」說明）；歷史區段之 141 當時值**不改寫**；`#171` fresh clone 覆驗 **142/142**（全 mode `100644`、0 零位元組、0 執行位元） |
| 觀察（非缺陷） | `CA.exe.c` 含官方遊戲伺服器 IP `203.141.248.38`（`CA.exe.c:540592/540596/540600` `sub_436BE0`；`540808` `gethostbyname`） | 隨官方客戶端散布之**公開**官方營運位址；本專案**不連線、不使用**（連線由 `multisvr.ssd`／runtime config 驅動）；`CA.exe.c` 為反編譯參考，不修改——僅記錄 |
| 觀察（非缺陷） | npm registry 對照（允許清單） | `iconv-lite` latest＝**0.7.3**（現行依賴已是最新）；`typescript` latest＝7.0.2 stable——本倉庫刻意釘選 **7.1.1-rc**（CI 全綠），**不降級** |
| 未知 | **機器掃描複核（本輪全新重跑）** | 全綠：`TODO/FIXME/XXX/HACK` **0 真命中**（唯一命中 `tests/protocol_inventory.test.ts:139` 為註解中 `0xXXXX` 之 `XXXX`）；`as any` **0 真命中**（3 命中全為 `protocol_inventory.test.ts` 之自掃描器樣式表＋自測驗證字串）；`@ts-ignore/@ts-nocheck` **0 真命中**（4 命中同為自掃描器字串）；裸空 `catch {}` **0**；隱寫 Unicode（Python 全軌掃，tracked 可解碼文字）**0**；CR 位元組 **0**（tracked `.md/.ts/.sql/.yml/.json`）；md 相對連結＋同頁錨點 **0 斷鏈**（35 md；402 個候選連結；8 個皆 code-span 內 C 式偽呼叫/欄位標注「假陽性」`[+188](0=min,1=max)` 類，口徑同 `docs/inventory/G_PHASE178_CHANGES.md:435/937` 已記載；25 條同頁錨點全解析）；`git check-ignore` 追蹤檔 **0 命中**；md 表格 pipe 審計（剝 inline code、`\|` 轉義）**0 偏差**。方法與 `#170` 相同，但連結口徑為全新重跑（402 候選；`#170` 記 392 條——計數口徑不同，**皆 0 斷鏈**） |

**驗證（全新實跑，雙軌分開記錄）**：① **fresh clone**（`--no-hardlinks`，HEAD `0f5e365`）：`bun install`（8 packages）→ `tsc --noEmit` 0 錯誤 → `bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（157.5 s）→ `git status` 乾淨（未裝 coverage）；② **本 repo**（docs-only 差異）重新實跑 `bun test --coverage --coverage-reporter=lcov`：**850 pass**（159.3 s）、lcov **99.08%（25,439/25,676）／files＝44／DA:0 237／15 檔**（`server.ts` 45；`packArchive.ts` 18／`packSubformats.ts` 16／`makeMultisvr.ts` 36／`smokeProbe.ts` 40／`udp.ts` 40）——與 `#168` 定案現值**完全一致**（`#166` 曾記 236／server.ts 44，當時值保留；`#170` 未重裝 lcov）——`coverage/` 驗後即刪。**不是**兩軌各跑 coverage：fresh clone 僅跑全量測試，主 repo 跑 coverage。fresh clone 目錄已刪除。

- **誠實聲明**：真實 Windows CA.exe 實機點按仍未驗證；Docker daemon 未實跑；無 LICENSE；官方營運資料為重建/示範；**git 歷史個 Gmail 未更動**——修復需使用者明確指示（`git filter-repo --mailmap` 換成 noreply＋force push），本輪僅記錄與建議；noreply 身分無個資疑慮。
- **變更**：`docs/inventory/TRACKED_ASSETS.md`（A 段註＋生成方式註）、`docs/inventory/SUMMARY.md`（覆核列）、`README.md`（現況 `#171` 段＋兩處 142 口徑＋`.gitattributes` 條目註）、`docs/EXHAUSTIVE_INVENTORY.md`（索引兩處 141→142 註）、`docs/inventory/F_CONCERNS_RESOLVED.md`（**新增 `F-20`**）、`server/README.md`（`#171` fresh-clone 段落）、`docs/inventory/MAINTENANCE_LOG.md`（本條目）。**src／tests／二進位零變更**。
- **CI**：run `49291579213` **success**（HEAD `7034945`，2026-12-14T12:58:05Z→13:00:39Z＝2m34s；type-check strict＋850 tests 全綠；唯一 annotation：Node.js 20 deprecation 警告（actions/checkout 被強制跑 Node 24，非錯誤））。
- **CI 續（#171 收尾時補記）**：docs-only 回填 commit `070cff0` → run `49292111987` **success**（HEAD `070cff0`，2026-12-14T13:00:58Z→13:03:17Z＝2m19s）。#171 於 `070cff0` 正式閉環；本回填 commit 本身不再遞迴回填（`5042c47` 先例；其 run 仍 watch 確認 success）。

## 文件維護紀錄（2026-12-14 `#172` — 第二十二輪：供應鏈自動化補強——CI `bun audit` 閘門＋Dependabot（零 src／零 test 變更））

**使用者指示（第二十二次）**：「繼續」——延續竭盡式四類盤點，本輪改取先前未用過的角度：**供應鏈自動化與 CI 閘門完整性、檔名跨平台安全、commit／作者元資料稽核、命令↔scripts 覆蓋**。

**本輪方法（全新實跑；新角度）**：供應鏈／CI 稽核＋跨平台檔名掃描＋commit message email 稽核＋YAML 解析驗證＋雙態 `bun audit` fixture——**src／tests／官方二進位零變更**（僅 `.github/**`＋文件）。

| 類別 | 掃描／查核（新角度） | 結果 |
|---|---|---|
| 缺失未實作 | **CI 未執行 `bun audit`**（「0 漏洞」僅為本地文件宣稱，無任何自動閘門） | **新發現並修復**：ci.yml 於 `bun install --frozen-lockfile` 後、type-check 前新增 `Audit dependencies (fail the build on known vulnerabilities)` 步驟；**雙態實證**——乾淨樹 exit 0；/tmp fixture（`lodash@4.17.11`）列出 6 advisory（1 critical／3 high／2 moderate）exit **1** |
| 缺失未實作 | **無 Dependabot**（actions 以 SHA 釘選卻無自動更新機制） | **新發現並修復**：新增 `.github/dependabot.yml`——僅 `github-actions` ecosystem、weekly、`open-pull-requests-limit: 5`；同步 bump SHA 與 tag 註解（ci.yml 慣例）；PR 不自動合併、由 CI 把關。**誠實限制：尚未實際觸發過（首次 PR 最遲一個週期），未經實測**；npm ecosystem 刻意不宣告（不引入無法驗證的自動 PR 流） |
| 未知 | **檔名跨平台碰撞**（大小寫不敏感；Windows/macOS FS） | **0**（`git ls-files` 全小寫去重無衝突） |
| 未知 | **檔名 Unicode NFC 不正規化**（macOS NFD 風險） | **0**（全 tracked 檔名 NFC 正規化恆等） |
| 未知 | **tracked 文字檔缺尾端換行**（POSIX） | **0**（`.md/.ts/.sql/.yml/.json/.txt/.conf/.example/.gitattributes/.dockerignore/.c/.html/.sh/.env`） |
| 未知 | **`bun install --frozen-lockfile` 新鮮度** | **無漂移**（8 installs／29 packages，no changes）；`bun audit` **0 漏洞**（28 packages，exit 0） |
| 未知 | **commit message／trailers email 稽核**（全歷史） | `agent@arena.ai` ×3＝2026-12-12 的 3 筆 arena-agent@localhost commit（`8c5e5e4`/`628d1dc`/`96dd626`，`#150`/`#151` 相關）body 中的 `Co-Authored-By` 軌跡——**非個資**；`7b9088a` body 僅 noreply trailers；**<redacted-gmail> 仍僅見於 `7b9088a` author 欄**（同 `F-20`；歷史**未**改寫，修復需使用者明確指示） |
| 未知 | **文件命令 ↔ package.json scripts**（README／server README 引用的 `bun run …`／`bun test`／`bun audit`／`bun install`） | **全覆蓋**（7 scripts：`start`/`dev`/`test`/`typecheck`/`make-multisvr`/`admin`/`smoke`；引用 10 類命令皆有對應）；e2e 守衛斷言的 ci.yml（checkout／setup-bun SHA、`bun-version: "1.4.5"`）不受新步驟影響 |
| 觀察（無缺口） | metrics HTTP server／Argon2id／authKey CSPRNG 覆核 | 文件所載已屬最佳狀態——`no-store`／`nosniff`＋Bearer SHA-256 digest＋`timingSafeEqual`（常數時間）；Argon2id floor（19456 KiB／time 2，production compose／Dockerfile 已釘選）；`allocateAuthKey()` CSPRNG＋64 次重試 fail-closed——**詳見 server.ts:309/416、world.ts:764、database.ts:22**；無變更 |
| 缺失未實作 | **YAML 有效性**（ci.yml＋dependabot.yml 兩檔） | 全檔解析通過（`on:` 被 YAML 1.1 解析為 `True` 屬已知 quirk，GitHub 以字串處理，正常）；步驟序＝install→**audit**→typecheck→test |

**驗證（全新實跑；docs＋`.github/**` 之差異）**：本 repo `bun run typecheck` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（156 s；src／tests 零變更，expects 與 `#171` 逐位一致）。新 `bun audit` CI 步驟於本輪 push 首次線上實跑（clean tree，預期 success，待 watch 確認）。

- **誠實聲明**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑（Dockerfile／compose／healthcheck 僅靜態覆核＋e2e 常數守衛）；無 LICENSE；git 歷史個 Gmail 未改寫（**需使用者明確指示**）；Dependabot 未實測、首次 PR 依週期觸發；CI `bun audit` 的「有漏洞時 fail」路徑僅以本地 fixture 實證，**未於線上真實失敗過**。
- **變更**：`.github/workflows/ci.yml`（+`Audit dependencies` 步驟）、`.github/dependabot.yml`（**新增**）、`README.md`（`#172` 現況段）、`server/README.md`（`#172` 段落）、`docs/inventory/SUMMARY.md`（+`CI 供應鏈閘` 列）、`docs/inventory/F_CONCERNS_RESOLVED.md`（**F-21**）、`docs/inventory/MAINTENANCE_LOG.md`（本條目）。**src／tests／二進位零變更。**
- **CI**：run `49296110325` **success**（HEAD `66920e9`，2026-12-14T13:22:06Z→13:24:46Z＝2m40s；含新 `Audit dependencies` 步驟線上首次實跑 ✓；type-check strict＋850 tests 全綠；唯一 annotation：Node.js 20 deprecation 警告，非錯誤）。
- **CI 續（#172 收尾時補記）**：docs-only 回填 commit `847ff78` → run `49296681903` **success**（HEAD `847ff78`，2026-12-14T13:25:08Z→13:27:47Z＝2m39s）。#172 於 `847ff78` 正式閉環；本回填 commit 本身不再遞迴回填（`5042c47` 先例；其 run 仍 watch 確認 success）。

### `#172` 勘誤（2026-12-14 推送後複核補記）

- **追蹤檔再次漂移 142→143**：`#172` 入庫 `.github/dependabot.yml`（本輪推送後以 `git ls-files | wc -l` 複核才發現——**#172 初版條目未及記載**）。現行值文件已全數同步：`docs/EXHAUSTIVE_INVENTORY.md`（索引兩處）、`docs/inventory/SUMMARY.md`（覆核列→**143/143**）、`docs/inventory/TRACKED_ASSETS.md`（A 段註三處＋新增「F. #172 附記」——已裁定新檔用途、SHA-256 非官方資產意義未列）、README 稽核與盤點（143 個）＋`#172` 現況段、`server/README.md`（`#172` 段落）、`F_CONCERNS_RESOLVED.md`（`F-21` 勘誤 bullet）。**歷史當時值（141／142）保留不改**（141＝#169 原始裁定時；142＝#171 覆驗值）。
- **教訓／規則**：此為**第二次**追蹤檔漂移（`#171` 修過 141→142）。往後凡輪次新增追蹤檔，**同輪內必須跑 `git ls-files | wc -l` 並同步現行值文件**，不得留到推送後才補——本次以新 commit 補記屬事後勘誤。

## 文件維護紀錄（2026-12-14 `#173` — 第二十三輪：供應鏈溯源／完整性全量重驗＋跨平台檔名稽核（零 src／零 test 變更））

**使用者指示（第二十三次）**：「繼續」——延續竭盡式盤點，本輪改用先前未用過的角度：**lockfile 溯源與依賴授權、記載 SHA-256 全量重驗、跨平台檔名合法性、symlink/gitlink、行尾/尾端空白、ignore↔tracked 矛盾**。

**本輪方法（全新實跑；新角度）**：完整性／溯源／跨平台稽核；**src／tests／官方二進位零變更**（僅文件）。**本輪新增追蹤檔數＝`git ls-files | wc -l`＝143（與 `#172` 收尾值一致，無漂移）**——`#172` 之教訓本輪落實為輪次動作。

| 類別 | 掃描／查核（新角度） | 結果 |
|---|---|---|
| 缺失未實作 | **`bun.lock` 溯源稽核**（28 個 package entries） | **全數合格**：每條 entry 皆有 `sha512-…` 完整性雜湊（**0 缺漏**）；`resolved` 欄位**全數空字串＝預設 registry.npmjs.org**（**0 個非預設主機、0 個 git/file/tarball 依賴**）；直接依賴 `iconv-lite ^0.7.3`（caret）＋devDependencies `@types/bun 1.4.5`／`typescript 7.1.1-rc`（皆 exact pin）；21 個 OS-scoped 平台件＝ typescript 原生安裝常態；**`bun install --frozen-lockfile` 無漂移**（29 packages） |
| 缺失未實作 | **依賴授權清單**（node_modules 實裝之 `license` 欄位） | **全 permissive**：MIT ×6（`@types/bun`／`@types/node`／`bun-types`／`iconv-lite`／`safer-buffer`／`undici-types`）＋Apache-2.0 ×2（`typescript`／`@typescript/typescript-linux-x64`）；**無 copyleft／無 NOASSERTION**；與本倉庫「無 LICENSE」相容（下游重散布官方客戶端資產仍須依 README「法律與散布」評估） |
| 未知 | **記載 SHA-256 全量重驗**（`TRACKED_ASSETS` C 節記載之 39 根目錄檔） | **36/39 與記載值逐位元一致**（**33 個官方客戶端檔案全數 bit-perfect**；另 `PACKET_PROTOCOL.md`／`.gitignore`／`.editorconfig` 亦一致）；**3 檔因已記載輪次變更**（`README.md`＋`#171/#172` 文件同步；`FINAL_AUDIT_REPORT.md`＋`.gitattributes` 皆 `4013108` `#169` 同輪編輯、記載值早於編輯）——3 個記載值已更新至現行值並於 C 節新增「C-1 `#173` 全量重驗」註記；**官方資產 0 位元變更** |
| 未知 | **Windows 非法檔名**（非法字元 `<>:"|?*`／尾端空白或點／保留裝置名 `CON/PRN/AUX/NUL/COM1-9/LPT1-9`） | **0**（含所有 path segments）；最長 tracked 路徑 **46 字元**（≪ 260 MAX_PATH） |
| 未知 | **symlink／gitlink／submodule／hooks 入庫** | `git ls-files -s` 非 `100644` **0**（無 symlink、無 submodule gitlink）；`.gitmodules` 不存在；本地無 `core.hooksPath` 覆寫 |
| 未知 | **行尾稽核**（`git ls-files --eol`） | `i/lf` **110**＋`i/-text` **33**＝143；**0 `crlf`／0 `mixed`** |
| 未知 | **尾端空白掃描**（tracked 文字檔：`.ts/.sql/.yml/.yaml/.json/.c/.h/.js/.sh/.example/.gitattributes/.dockerignore`） | **僅 `CA.exe.c` 2 行**（反編譯參考、`// [PyClassInformer]` 自動註解行尾）——**不修改**（參考文件，保持原樣）；其餘 **0** |
| 未知 | **tracked↔ignored 矛盾**（`git ls-files -i -c --exclude-standard`） | **0**（無任何 tracked 檔被 gitignore 規則命中）；`.gitignore` 涵蓋 `coverage/`／`server/config.json`／`server/data/*.db*`／`node_modules/` 等 |
| 缺失未實作 | **ignore 涵蓋性** | `.gitignore` 覆蓋當前所有瞬態產物（coverage／db sidecar／config.json／.env／log／IDE／swap／`server/dist/`／`/Fx.idd`）——未發現遺漏；`*.tsbuildinfo` 不會產生（tsconfig 無 incremental） |

**驗證（全新實跑；docs-only 差異）**：`bun run typecheck` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（156.0 s；expects 與 `#171`／`#172` 逐位一致）。官方二進位與 src／tests **零變更**（`git diff --stat` 僅文件＋本輪無新檔）。

- **誠實聲明**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；無 LICENSE；Dependabot 未觸發（同 `#172`）；git 歷史個 Gmail 未改寫（**需使用者明確指示**）；`CA.exe.c` 2 行尾端空白為刻意保留（參考文件）。
- **變更**：`docs/inventory/TRACKED_ASSETS.md`（C 節 3 個記載值更新＋新增「C-1 `#173` 全量重驗」註記＋其餘檔案計數註）、`README.md`（`#173` 現況段）、`server/README.md`（`#173` 段落）、`docs/inventory/SUMMARY.md`（+「資產完整性重驗」列）、`docs/inventory/F_CONCERNS_RESOLVED.md`（**F-22**）、`docs/inventory/MAINTENANCE_LOG.md`（本條目）。**src／tests／二進位零變更；追蹤檔 143 不變。**
- **CI**：run `49304642897` **success**（HEAD `99963fa`，2026-12-14T14:06:05Z→14:08:22Z＝2m17s；type-check strict＋850 tests 全綠；唯一 annotation：Node.js 20 deprecation 警告，非錯誤）。
- **CI 續（#173 收尾時補記）**：docs-only 回填 commit `26f744b` → run `49305167327` **success**（HEAD `26f744b`，2026-12-14T14:08:39Z→14:11:19Z＝2m40s）。#173 於 `26f744b` 正式閉環；本回填 commit 本身不再遞迴回填（`5042c47` 先例；其 run 仍 watch 確認 success）。

## 文件維護紀錄（2026-12-14 `#174` — 第二十四輪：工作區 `.git` 重建修復＋`#174` 無效量測重跑＋日期戳全庫勘誤（零 src／零 test 邏輯變更））

**使用者指示（第二十四次）**：「繼續」——延續竭盡式盤點；本輪為 `#173` 收尾後的下一輪竭盡盤點，並先結案本機 clone 曾被重建（`git ls-files` 僅 33 個二進位、全部新檔 untracked、HEAD 降為 `f31c03f`）一事。

**前提結案（`.git` 重建修復，細節見前文）**：以 `git ls-remote`＋`git fetch` 對齊遠端 `arena/4d7fcb9c-bnb-tw-34`＝`7b18b40`；磁碟工作樹與 origin **位元組一致**（`server/bun.lock`／README／MAINTENANCE_LOG／TRACKED_ASSETS 逐檔 cmp；備份 `/tmp/pre-repair-*.md` 覆核）——重建僅影響 `.git` 索引，無內容損失；`git reset --mixed origin/arena/4d7fcb9c-bnb-tw-34` → HEAD `7b18b40`、tracked **143**、工作樹乾淨、`git log` 恢復 `7b18b40→28a3be8` 鏈。**`#174` 首輪全部量測作廢**（secrets／entropy／eol／UTF-8 實際掃了 0 個文字檔），本輪全面重跑，結果見下。

| 類別 | 掃描／查核（全新實跑；修復後有效） | 結果 |
|---|---|---|
| 未知 | `git fsck` | **exit 0** ✓ |
| 未知 | 行尾稽核（`git ls-files --eol`） | `i/lf` **110**＋`i/-text` **33**＝143；**0 `crlf`／0 `mixed`** ✓ |
| 未知 | Windows 非法檔名／保留裝置名／尾端點空格・空白（全路徑段） | **0**；最長 tracked 路徑 **46** 字元 ✓ |
| 未知 | tracked 文字檔 strict UTF-8＋BOM | 非 UTF-8 僅 33 個二進位（預期）；**BOM 0** ✓ |
| 未知 | `.ts` 檔 tab 縮排掃描 | **0** ✓ |
| 未知 | 尾端空白（追蹤文字檔類） | 僅 `CA.exe.c` 2 行（反編譯參考、刻意保留）—其餘 **0** ✓ |
| 缺失未實作 | **secrets 掃描**（JWT／PEM／`ghp_`／`github_pat_`／`xox`／`AKIA`／`eyJ`） | **0 命中**（33 個二進位跳過）✓ |
| 缺失未實作 | **高熵 token 掃描**（len≥48、entropy>4.5 bits/char，排除 `CA.exe.c`） | 148 筆全為 `server/src/crypto/sbox.ts` Blowfish S-box 常數與文件 action SHA 註解——**0 秘密** ✓；`bun.lock` `sha512-` integrity 28/28、`resolved` 全預設 registry（0 非預設主機、0 git/file/tarball）✓ |
| 未知 | **action SHA 釘選驗證**（GitHub API） | `actions/checkout` `v4` tag→`11d5960a…`＝ci.yml 釘選 SHA（逐字一致；2026-07-16、#2524 backport）；`oven-sh/setup-bun` `v2` tag→`0c5077e5…`＝ci.yml 釘選 SHA（逐字一致；2026-03-14、v2.2.0）✓ |
| 未知 | **docker-compose ↔ Dockerfile EXPOSE 對齊** | 兩者六端口 **逐項一致**：`3838/tcp`、`3839/udp`、`3840–3842/tcp`、`3850/udp`；compose 映射同六端口（metrics 預設停用 `-1`、不佔 EXPOSE）✓ |
| 未知 | **雙跑可重現性**（`bun test` 連跑兩次） | 皆 **850 pass／0 fail／2,339,686 expects／15 檔**（160.9 s／161.4 s）✓ |
| 有疑慮 | **日期戳全庫誤植**（session 誤認今天為 2026-12-05） | **93 處 `2026-12-05` 全面修正**：90 處 →`2026-12-14`（`git diff` 移除行含 93 個該字串；其中 3 處為特別編輯——`FINAL_AUDIT_REPORT.md` Phase 177 兩處里程碑→`2026-12-10/11`、`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` 之「已於 2026-12-05 前全部實作」→`2026-12-10 前（首個含完整實作之 commit `ca2ce29`）`——舊句與 git 史實矛盾（Initial commit 僅 33 二進位、零原始碼））。**保留之唯一例外**：`server/tests/e2e_server.test.ts` `2026-12-05T12:34:56.789Z`（任意固定過去日期之 fixture，與輪次無關）。**git author date 為判準**：`#153`–`#173` 各輪 commit 皆落在 2026-12-14；文件最早入庫 2026-12-10（`ca2ce29`）；**無任何一輪文件工作發生在 2026-12-05**（該日僅 Initial commit）。歷史數字／CI run id 不動。 |
| 有疑慮 | **`TRACKED_ASSETS.md` §C 算式過期** | 「其餘 102 檔（`docs/` 30）」→ **104 檔（`docs/` 31）**（143−39＝104；`.github/` 2 檔含 `dependabot.yml`）✓ |
| 未知 | **pinned action 與 Dependabot 協定** | Dependabot（github-actions ecosystem）會以同一 release SHA bump 釘選與 tag 註解——與 ci.yml「bump together with the tag comment」約定一致 ✓ |
| 缺失未實作 | **public repo 無 security policy** | **未擅自入庫**：本輪曾建立 `SECURITY.md` 後**已撤回**（本輪新增檔會成為 tracked 第 144 檔，且是否入庫屬使用者裁決）——列為待裁決（見下）。 |

**驗證（全新實跑；docs＋1 行測試註解差異）**：`bun run typecheck` **0 錯誤**；`bun test` 日期戳掃描後重跑 **850 pass／0 fail／2,339,686 expects／15 檔**（159.5 s；expects 與 `#171`–`#173` 逐位一致）。**src／tests 邏輯零變更**（僅 `crypto_codec.test.ts` 註解日期戳）；**官方二進位零變更**；`git ls-files | wc -l`＝**143**（本輪無新增追蹤檔）。

- **誠實聲明**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；無 LICENSE；無 security policy（public repo）；7b9088a 個 Gmail 未改寫（**需使用者明確指示**）；Dependabot 未觸發；private vulnerability reporting 未啟用（repo 設定，需管理者權限）；`CA.exe.c` 2 行尾端空白刻意保留；`FINAL_AUDIT_REPORT` Phase 177 里程碑日期（2026-12-10/11）以「文件最早入庫日 `ca2ce29`」佐證、非逐位實測，已於行內註明。
- **變更**：14＋1 個檔之日期戳勘誤、`TRACKED_ASSETS.md` §C 算式、`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` 史實修正、`FINAL_AUDIT_REPORT.md` Phase 177 兩處註記；新增 `docs/inventory/F_CONCERNS_RESOLVED.md` **F-23**；`docs/inventory/MAINTENANCE_LOG.md`（本條目）；`README.md`／`server/README.md`（`#174` 現況段／段落）；`docs/inventory/SUMMARY.md`（+`#174` 列）；`docs/inventory/TRACKED_ASSETS.md`（新增 `G. #174` 勘誤節）；`docs/inventory/EXHAUSTIVE_INVENTORY.md`／`docs/AUDIT_LOG.md`（日期勘誤＋指路本條目）；`server/tests/crypto_codec.test.ts`（僅註解日期）。**歷史 CI run id、歷史當時值、`CA.exe.c` 二進位對照均不動。**
- **待裁決（需使用者決定，本輪不擅自處理）**：① `SECURITY.md`＋GitHub private vulnerability reporting 是否入庫／啟用；② 是否加 LICENSE（MIT／Apache-2.0／其他皆需您決定）；③ 是否以 `git filter-repo --mailmap` 改寫 `7b9088a` 之 `<redacted-gmail>`（破壞性、需您明確指示）；④ `FINAL_AUDIT_REPORT` §6 Phase 177 里程碑日期是否接受 `2026-12-10/11` 之佐證口徑。
- **CI**：run `49319225015` **success**（HEAD `0078532`，2026-12-14T15:15:17Z→15:17:29Z＝2m12s；build-and-test 全綠——`Audit dependencies`＋strict type-check＋850 tests；唯一 annotation：Node.js 20 deprecation 警告，非錯誤）。
- **CI 續（#174 收尾時補記）**：docs-only 回填 commit 本身不再遞迴回填（`5042c47` 先例）；其 CI run 仍 watch 確認 success 為準。

## 文件維護紀錄（2026-12-14 `#175` — 第二十五輪：使用者裁決事項執行——git 歷史個 Gmail 改寫＋SECURITY.md 入庫＋SHA 參照對齊（docs-only；零 src／零 test 變更））

**使用者裁決（本輪依據，四問四答）**：① Security policy → **入庫 `SECURITY.md` 並啟用 GitHub private vulnerability reporting**；② LICENSE → **維持無 LICENSE**；③ `bd30d9b` 個 Gmail → **改寫**為 `364932275+chuicb@users.noreply.github.com` 並 `--force-with-lease` push（並評估 master 影響）；④ Phase 177 里程碑日期（`2026-12-10/11`）→ **可以接受**。

### ① 執行結果：git 歷史改寫（本輪核心）

| 步驟 | 結果 |
|---|---|
| 工作區 `--unshallow` | `.git/shallow` 消失；`git rev-list --count HEAD`＝**246** |
| 克隆至 `/tmp/rewrite`（file://，完整歷史）＋ `git filter-repo --mailmap` | mailmap：`chuicb <364932275+chuicb@users.noreply.github.com> chuicb <redacted-gmail>`；**246 commits 全部重雜湊**（root `f31c03f` 不變）；改寫僅 `bd30d9b` author email（committer `GitHub <noreply@github.com>` 為 web-flow 通用址、無個資，不動） |
| 完整性驗證 | **246/246 tree 逐一比對不變**（按 tree＋message＋author date 配對）；filter-repo **自動改寫 78 則 commit message** 內之 commit SHA 參照（舊→新）；`git fsck` 乾淨 |
| push | `git push --force-with-lease=arena/4d7fcb9c-bnb-tw-34:823c161240287468821e263eac632b90303de280 origin arena/4d7fcb9c-bnb-tw-34` → `823c161...7b5772e` **forced update ✓**（lease 先驗證遠端尖端＝`823c161…`，改寫成功）；GitHub 大檔警告（>50MB ×3）為官方資產既有狀況 |
| CI | 改寫後 tip `7b5772e` → **run `49322413187` success**（2026-12-14T15:30:00Z→15:32:31Z＝2m31s；build-and-test 全綠） |
| master 影響評估 | **`master` 未觸碰**（您只指示 arena 分支）——`bd30d9b` 仍為 master 尖端；兩分支自此以 `f31c03f` 為 merge-base；master 的改寫與否需您另行裁決（改寫 master 亦會改寫 arena 分支之基底關係、所有 SHA 再變，且需 force push master——破壞性更大，本輪不擅自執行） |
| GitHub 快取 | **改寫前 commit／CI run 之舊 SHA 連結仍存在於 GitHub**（run `49319225015` 等紀錄頁顯示舊 SHA；GitHub 歷史紀錄無法移除）；本倉庫文件已全數對齊新 SHA，外部連結將失效 |
| 本地備份 | 分支 `backup/pre-mailmap-823c161` 保留改寫前尖端（**未推送**） |

### ② 執行結果：文件 SHA 參照全自動對齊

- 對照表 `/tmp/sha-map.txt`（246 對；按 tree＋message＋author date 逐對驗證；root 不變）；於 **17 個追蹤文件**遞迴替換 **548 處**（前綴長度 7–40；最長優先；文件類文字檔；**`CA.exe.c` 排除**；測試零參照、expects 不變）：`docs/inventory/MAINTENANCE_LOG.md` 139、`docs/inventory/G_PHASE178_CHANGES.md` 84、`docs/audit/SERVER_AUDIT_REVALIDATION.md` 67、`docs/audit/FINAL_AUDIT_REPORT_STAMPS.md` 61、`docs/audit/PACKET09_STAMPS.md` 52、`server/README.md` 46、`README.md` 42、`docs/inventory/HISTORY.md` 15、`I_ENV_LIMITS.md` 12、`F_CONCERNS_RESOLVED.md` 11、`TRACKED_ASSETS.md` 7、`H_REVERIFICATION.md` 4、`SUMMARY.md` 3、`CLOSING_152.md` 2、`FINAL_AUDIT_REPORT.md` 1、`SERVER_AUDIT.md` 1、`packets/09_SERVER_ARCHITECTURE_NOTES.md` 1。
- **不變者**：`f31c03f`、`ca2ce29`（不在 `bd30d9b` 後代；**含官方二進位之 Initial commit 與完整重寫 commit，SHA 保持**）。
- 歷史聲明作廢：`#171`–`#174` 及 `F-20`／`F-22`／`F-23` 各條目中「git 歷史個 Gmail 未改寫（需使用者明確指示）」**自本輪起作廢**，以本條目為準。

### ③ 執行結果：SECURITY.md 入庫（含如實 PVR 失敗紀錄）

- 新增 `SECURITY.md`（根目錄；tracked **143→144**；root **39→40**；其餘 104 不變）。內容：支援版本（僅現行分支 HEAD）、安全回報管道（[Security Advisories 頁面](https://github.com/chuicb/BnB_TW_34/security/advisories/new)＋ [@chuicb](https://github.com/chuicb) 私密聯繫）、範圍（本倉庫自有程式碼）、協調式揭露、無賞金。
- **GitHub private vulnerability reporting 未啟用**：`gh api -X PUT repos/chuicb/BnB_TW_34/private-vulnerability-reporting` → **`403 Resource not accessible by integration`**——session token 非 repo admin；**需您於 Settings → Security → Private vulnerability reporting 啟用，或以有 repo admin 權限之憑證重試**。SECURITY.md 已如實載明此狀態。

### ④ LICENSE 維持無 LICENSE（您裁決）

不變；官方二進位散布疑慮與 README 聲明一致。

**驗證（全新實跑）**：工作區已同步至改寫後 tip `7b5772e`（工作樹零差異——246 個 commit 之 tree 全不變故）；`git fsck` 僅 1 個 benign dangling blob `dff3fd1…`（同 `#112` 先例）；`git ls-files | wc -l`＝**144**（本輪新增 `SECURITY.md`）；`CA.exe.c` 零變更。**本輪的 `bun test` 結果見本條目最後之「驗證（收尾實跑）」（日期戳掃描後為 docs-only 輪，expects 與 `#171`–`#173` 逐位一致）。**

- **誠實聲明**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；Dependabot 未觸發；**GitHub 快取改寫前 SHA 無法移除**；`master` 個 Gmail 未改寫（未指示）；**private vulnerability reporting 未啟用**（403，需您於 GitHub 設定頁啟用）；Phase 177 里程碑日期維持 `2026-12-10/11`（您裁決接受；佐證＝`ca2ce29` 首入庫日）。
- **變更**：`SECURITY.md`（**新增**）、`README.md`（`#175` 現況段＋TRACKED_ASSETS 計數行）、`server/README.md`（`#175` 段落）、`docs/EXHAUSTIVE_INVENTORY.md`／`docs/AUDIT_LOG.md`（SHA 對齊＋指路本條目）、`docs/inventory/MAINTENANCE_LOG.md`（本條目＋SHA 全數對齊）、`docs/inventory/SUMMARY.md`（+`#175` 列並更新追蹤檔完整性列）、`docs/inventory/F_CONCERNS_RESOLVED.md`（**F-24**）、`docs/inventory/TRACKED_ASSETS.md`（新增 §H）、`docs/inventory/G_PHASE178_CHANGES.md`／`docs/audit/*`／`I_ENV_LIMITS.md`／`HISTORY.md`／`H_REVERIFICATION.md`／`CLOSING_152.md`／`SERVER_AUDIT.md`／`packets/09_SERVER_ARCHITECTURE_NOTES.md`／`FINAL_AUDIT_REPORT.md`（**SHA 全數對齊 548 處**）。**歷史數字（測試例數／覆蓋率／expects）／CI run id 不動。**
**驗證（收尾實跑；`#175` 全部編輯完成後最新一次）**：`bun run typecheck` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（158.8 s；expects 與 `#171`–`#173` 逐位一致）；src／tests **零變更**（僅 `#174` 之測試註解日期戳）；官方二進位零變更。

**附記（`#175` 收尾補正）**：追蹤文件中原載之完整個 Gmail 位址（`#171`–`#174` 各舊條目與本條目初稿）已全數統一改為 `<redacted-gmail>`（5 檔：`README.md`／`server/README.md`／`docs/inventory/F_CONCERNS_RESOLVED.md`／`docs/inventory/MAINTENANCE_LOG.md`／`docs/inventory/TRACKED_ASSETS.md`）——**改寫歷史之目的不應被現行樹重新暴露該位址**；歷史聲明中之「未改寫（需使用者明確指示）」同步作廢，見本條目 `②`。改寫依據 `/tmp/mailmap.txt` 與對照表 `/tmp/sha-map.txt` 保留於本機工作階段（不入庫）；改寫前完整歷史本地備份＝分支 `backup/pre-mailmap-823c161`（未推送）。
- **CI**：run `49324171170` **success**（HEAD `0b635b6`，2026-12-14T15:37:57Z→15:40:35Z＝2m38s；build-and-test 全綠；唯一 annotation：Node.js 20 deprecation 警告，非錯誤）。
- **CI 續（#175 收尾時補記）**：docs-only 回填 commit 本身不再遞迴回填（`c132c7d` 先例）；其 CI run 仍 watch 確認 success 為準。

## 文件維護紀錄（2026-12-14 `#176` — 第二十六輪：改寫＋機械替換後全量完整性覆驗（docs-only；零 src／零 test 邏輯變更））

**使用者指示（第二十六次）**：「繼續」——延續竭盡式盤點；本輪專門覆驗 `#175` 兩項手術（歷史改寫＋548 處 SHA 機械替換）後的倉庫完整性，並完成尚未跑的機械檢查。

| 類別 | 查核（全新實跑） | 結果 |
|---|---|---|
| 未知 | `git fsck` | **exit 0**；唯一 dangling blob `dff3fd164c7a84f84f8a52b6cd13def86b831112`（1,787 B）＝`#174` 撤回之 SECURITY.md v1 ——**已確認非缺陷**，從未入庫、任何 clone 不受影響 |
| 未知 | 行尾稽核（144 檔） | `i/lf` **111**＋`i/-text` **33**＝144；**0 crlf／0 mixed** |
| 未知 | modes／零位元組／ignore 矛盾 | 全 `100644`；**0** 零位元組；`git ls-files -i -c --exclude-standard`＝**0** |
| 未知 | UTF-8／BOM／尾端空白／Windows 檔名 | 非 UTF-8 僅 33 二進位（預期）；BOM **0**；尾端空白僅 `CA.exe.c` 2 行（刻意保留）；非法字元／保留裝置名／尾端點空格 **0**（最長路徑 46） |
| 未知 | **anchor 覆核**（548 處 SHA 替換後） | 36 md 檔以 **GitHub 相容 slugger** 全量檢查——**0 斷鏈**；`#168` 所查 anchor 類問題在替換後保持全綠；初驗以自製 slugger 誤報 2 筆 CJK anchor（`_` 處理差異），**非文件缺陷**、已改用正確演算法清零；相對連結重掃 **0** 真斷鏈 |
| 未知 | **官方 33 個二進位 SHA-256 重驗** | §C 39 筆記載值重算 → **37 一致**（33 官方＋4 倉庫自有文字檔）；**2 處重蓋記載值**：`README.md`（→`29c6a3b5…`）、`FINAL_AUDIT_REPORT.md`（→`ddefd9e3…`）——兩檔於 `#174`／`#175` 有編輯，記載值早於現值；**官方資產 0 位元變更**；記載值已同步 `TRACKED_ASSETS.md` §C＋新增 §I |
| 未知 | **src／tests／lockfile byte-identity** | `git diff 823c161..HEAD -- server/src server/tests server/bun.lock server/package.json CA.exe Fx.idx .github`＝**空** |
| 缺失未實作 | **現行值中 `143`  present-tense 殘留** | 全庫重掃——**0 命中**（所有 `143` 皆為歷史輪次歸屬或數值如 25,143/37,143/1,143 rows 等）；tracked **144** 不變 |

**驗證（全新實跑；docs-only）**：`bun run typecheck` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（expects 與 `#171`–`#173` 逐位一致）；**src／tests 邏輯零變更**；官方二進位零變更；tracked **144** 不變。

- **誠實聲明**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；Dependabot 未觸發；`master` 仍含改寫前 `bd30d9b`（**未指示，不擅自改寫**）；GitHub 仍快取改寫前 SHA 連結；private vulnerability reporting 未啟用（`#175` 403，需您於 Settings → Security 啟用）；LICENSE 維持無。
- **變更**：`docs/inventory/MAINTENANCE_LOG.md`（本條目）、`docs/inventory/F_CONCERNS_RESOLVED.md`（**F-25**）、`docs/inventory/TRACKED_ASSETS.md`（§C 2 處記載值更新＋新增 §I）、`docs/inventory/SUMMARY.md`（+`#176` 列）、`README.md`／`server/README.md`（`#176` 現況段／段落）。**src／tests／二進位零變更；歷史數字／CI run id 不動。**
- **CI**：run `49327140161` **success**（HEAD `dbce1f6`，2026-12-14T15:51:32Z→15:54:00Z＝2m28s；build-and-test 全綠；唯一 annotation：Node.js 20 deprecation 警告，非錯誤）。
- **CI 續（#176 收尾時補記）**：docs-only 回填 commit 本身不再遞迴回填（`c132c7d` 先例）；其 CI run 仍 watch 確認 success 為準。

## 文件維護紀錄（2026-12-14 `#177` — 第二十七輪：改寫後歷史 metadata 最終稽核＋GitHub repo 安全姿態唯讀盤點（read-only；零 src／零 test 變更））

**使用者指示（第二十七次）**：「繼續」——延續竭盡式盤點；本輪覆核歷史改寫的完整性（metadata 層）並唯讀盤點 GitHub repo 安全姿態；**未對 repo 設定做任何變更**。

| 類別 | 查核（全新實跑） | 結果 |
|---|---|---|
| 未知 | **全歷史 commit message 全文掃描**（`git log %B`；`4b6b7fb` 實測 250 commits） | 個 Gmail 位址 **0 命中**；5 處描述性 `Gmail` 字樣（`7034945f`×2、`0b635b6`×1、`4df590f`×2——#177 提交自身亦撰寫該字樣，計數經本輪以逐 commit 實測修正），無位址 |
| 未知 | **全歷史作者／提交者身分 census**（查核時點 `4b6b7fb`，全歷史 250 commits） | `364932275+chuicb@users.noreply.github.com`（author 246／committer 242）、`314798627+chuccb@users.noreply.github.com` ×1（author／committer）、`arena-agent@localhost` ×3（author／committer）、`noreply@github.com` ×4（committer；master web-flow）——**0 個 Gmail 網域位址** |
| 未知 | **`master` 分歧定量** | merge-base(HEAD, master)＝`f31c03f`；arena 領先 **249** commits；**master 獨有 5 commits**：`2e223b4`（#1）、`41ba289`（#2）、`46bfaf2`（#3）、`af379bd`、`bd30d9b`（#5）——其內容皆已以改寫形式存在於 arena 歷史（merge `2679cc93` 帶入改寫後 master 線）。**master 本身仍含個 Gmail 於 4 commits 之 author 欄**（`2e223b4`／`41ba289`／`46bfaf2`／`bd30d9b`；`af379bd` 為 noreply）——全倉庫清除需您指示改寫 master |
| 有疑慮 | **GitHub Dependabot alerts** | **disabled**（"Dependabot alerts are disabled for this repository"；需 Settings → Code security 啟用；admin 權限） |
| 有疑慮 | **GitHub vulnerability-alerts API** | **403**（session token 非 admin scope）——無法讀寫 |
| 有疑慮 | **default branch＝`master` 之 community profile** | **health 0%**——master 缺 README／SECURITY.md／CONTRIBUTING／issue templates、另含 `fix_docs.ts`／`fix_externalConfig.ts`／`fix_game.ts` 一次性腳本；arena 分支齊備（README／SECURITY.md），**合併 arena→master 即可補齊預設分支**（需您裁決；本 session 不動 master） |
| 未知 | **`bun audit`（重跑）** | **exit 0、0 vulnerabilities**（28 packages）✓ |
| 未知 | **`bun install --frozen-lockfile`** | **無漂移**（8 installs／29 packages；`git status` 0 變更）✓ |
| 未知 | **`git check-attr text eol -- SECURITY.md`** | `SECURITY.md: text=set, eol=lf` ✓ |

**驗證**：docs-only（本輪無碼變更）；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（與 `#176` 一致）；**src／tests／lockfile／官方資產零變更**；tracked **144** 不變。

- **誠實聲明**：master 個 Gmail 未改寫（未指示；4 commits，詳上表）；Dependabot alerts 未啟用（disabled，需 admin）；vulnerability-alerts 403；PVR 未啟用（403）；LICENSE 不加（您裁決）；community profile 0%（預設分支缺口，需您裁決併分支）；Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；Dependabot 未觸發（config 從未被實際觸發過）；GitHub 快取舊 SHA 仍存在；本地備份分支 `backup/pre-mailmap-823c161` 仍含改寫前位址（**建議您刪除**）。
- **變更**：`docs/inventory/MAINTENANCE_LOG.md`（本條目）、`docs/inventory/F_CONCERNS_RESOLVED.md`（**F-26**）、`docs/inventory/TRACKED_ASSETS.md`（新增 §J）、`docs/inventory/SUMMARY.md`（+`#177` 列）、`README.md`／`server/README.md`（`#177` 現況段／段落）。**src／tests／二進位／lockfile 零變更；歷史數字／CI run id 不動。**
- run `49329439836`（`4df590f`，2026-12-14）：當時於 in_progress，完成後實查為 success（CI 全綠連續）。
- `git fsck` 備註（`#177`）：工作樹全新 fsck 通過，兩筆 dangling blob 皆**良性、從未入庫**——`dff3fd1…`＝`#174` 撤回 SECURITY.md v1；`1113b586…`（211,483 B，1008 行）＝`#20` 輪「文件維護紀錄（#147–#152）」拆分前之 EXHAUSTIVE_INVENTORY 維護紀錄舊快照（`--find-object` 於全部歷史 0 命中）。

## 文件維護紀錄（2026-12-14 `#177` 修正 — Precision audit follow-up（同日；docs-only））

**觸發**：「繼續」竭盡式盤點之下一角度——提交 `#177` 後對自身宣稱值再核對、並補掃 CI／Dockerfile／機密樣式／檔名清潔度。**零 src／零 test 變更；tracked 144 不變。**

- **勘誤**：`3 處描述性 Gmail 字樣／246 commits` → **5 處／250 commits（`4b6b7fb`）**；F-26／README／server README 同步；`4df590f` 自身 2 處列入計數。
- **新角度全綠**：機密樣式掃描（KEY block／ghp_／AKIA／xox／github_pat_／URL creds／高熵賦值）＝**0 真憑證**（僅歷史文件引述與測試夾具）；`.env*` 僅 `.env.example`（官方範本，dev 預設標注）；Dockerfile 生產基線 ✓；ci.yml 最小權限＋釘 SHA＋`persist-credentials: false` ✓；dependabot.yml 僅 github-actions、不 auto-merge（從未觸發）✓；編輯器殘留／非 ASCII 檔名／symlink／bidi 控制字元＝**0**；`TODO/FIXME/XXX/HACK`（src＋tests）＝**0**；`as any`（src）＝**0**；`/home/` 絕對路徑命中全為文件**自我引述**（假陽性）。
- **紀錄**：本輪曾誤植外文他語詞 1 處（F-26），已同輪修正；計數類宣稱一律以實跑為準。
- **驗證**：docs-only；`bun test` 850 pass／0 fail／2,339,686 expects／15 檔（與 `#176`／`#177` 一致）。
- run `49334041148`（`6bc38f1`，2026-12-14）：in_progress → 完成後實查為 success（#177 精度修正入庫後 CI 全綠）。

## 文件維護紀錄（2026-12-14 `#177` 後續複核 — 第三次（同日；read-only；docs-only））

**觸發**：「繼續」竭盡式盤點之下一角度——Docker Compose 全量、src 硬編碼 URL／IP、admin 工具實跑、md anchor 第三次全量複核（含 code-span 剝離）。**零 src／零 test 變更；tracked 144 不變。**

| 類別 | 查核（全新實跑） | 結果 |
|---|---|---|
| 有疑慮 | **`server/docker-compose.yml` 全文** | `read_only: true`／`no-new-privileges`／`cap_drop: ALL`／tmpfs `noexec,nosuid`（16m）／`pids_limit: 256`／`mem_limit: 512m`；env 全 production-safe 預設（`BNB_AUTO_REGISTER=false`、`BNB_MIN_PASSWORD_LEN=8`、Argon2id 19456/2、`BNB_METRICS_PORT=-1`），`.env` 覆寫路徑明示；`volumes` 僅 `./data` 與 4 個 client 資產 ro 掛載；metrics 埠對外口徑（`0.0.0.0:9100`）有註解 ✓ |
| 有疑慮 | **`server/.dockerignore`** | 排除 `node_modules`／`.git`／`.env*`／`config.json`／`coverage`／`data/*.db*`；`!.env.example` 明確豁免範本 ✓ |
| 未知 | **`server/config.example.json`** | JSON 解析 ✓；`admin -- check-config` 實跑 **exit 0**：`fxAssets: OK (12/12 maps & themes present in Fx.idx)`、channels 4、maps 12(+0)、shopItems 42(+2)、rates/settlement 全列 ✓（只驗證不落 DB） |
| 未知 | **src 硬編碼 URL／IP** | `http(s)://` 唯一命中＝`src/util/net.ts:38` 之**註解**；非 loopback IP 唯一命中＝`src/tools/makeMultisvr.ts:167` 之 **`[--entry]` 用法註解**（`10.0.0.1/2` 範例）；`console.*` 僅 CLI tools 與 `util/logger.ts`；0 外部主機硬編碼 ✓ |
| 未知 | **md anchor／相對連結（第三次全量複核，剝離 code spans 後）** | 36 md、**395 候選、0 斷鏈**（原始 regex 420 命中中 9 個為 code-span 內 `[+188](0=min,1=max)`／`vt[+100](v7)` 式偽呼叫，`G_PHASE178_CHANGES.md:435/937` 已記同型假陽性）✓ |
| 未知 | **編輯檔衛生** | 尾端換行 ✓、BOM **0**、CR 行 **0**、trailing-ws 行 **0** ✓ |
| 有疑慮 | **`git fsck`（複核）** | exit 0；兩 dangling blob 皆良性（見前條，未入庫） |

- **備註**：全數通過；本輪僅 docs 落記。`bun test` 850 pass（與 `#176`／`#177` 一致；CI gate 亦重跑）。
- run `49335600488`（`a4be8aa`，2026-12-14）：第三次複核入庫後 CI 查核為 success（CI 全綠連續）。

## 文件維護紀錄（2026-12-14 `#177` 後續複核 — 第四段（同日；fresh-clone 遠端複驗，read-only））

**觸發**：「繼續」竭盡式盤點之下一角度——自 GitHub 以 HTTPS `git clone --single-branch --branch arena/4d7fcb9c-bnb-tw-34` 重建全新 clone，完整驗證「提交狀態可獨立重現」。**零 src／零 test 變更；tracked 144 不變；clone 驗後已刪除。**

- **clone 目標**：`arena/4d7fcb9c-bnb-tw-34` @ **`5ce05c6`**（含第三次複核 docs 入庫後之尖端）
- **fsck**：exit 0（fresh objects 無 dangling）
- **tracked**：**144**；工作樹 `git status` 0 變更
- **官方資產 SHA-256（clone vs 工作樹，逐位元一致）**：`CA.exe`＝`f11287744a295710554eb480e221963443e6dd76002c7414a1e57d2eb7b0b14f`、`Fx.idx`＝`6908c82f…`、`CharTE.idd`＝`43266e92…`、`EmoTE.idd`＝`df0b5123…`（diff 空）
- **gmail 字面掃描（clone 內全新 grep）**：僅文件敘述性提及（README 12／MAINTENANCE_LOG 18／F-26/F-27 等）；**0 個個人 Gmail 位址**
- **建置與測試（clone 內全新重跑）**：`bun install --frozen-lockfile`（8 packages，無漂移）→ `tsc --noEmit` **0 錯誤** → `bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（160.6 s）
- **結論**：倉庫自提交狀態可完整重現（install→typecheck→test 全綠）；無環境相依、無提交缺口。
- run `49337630968`（`948195d`，2026-12-14）：in_progress → 完成後實查為 success。備註：`948195d` commit 訊息中「850 pass/16s」為筆誤（實為 **160.6 s**；文件記載為準）。

## 文件維護紀錄（2026-12-14 `#177` 第五段 — GitHub 端唯讀盤點＋全歷史機密重掃（read-only；docs-only；零 src／零 test））

**觸發**：「繼續」竭盡式盤點之下一角度——GitHub repo 端（PR／issue／release／meta／wiki／projects）＋`git rev-list --all` 全歷史機密重掃。**不動任何 repo 設定。**

| 類別 | 查核（全新實跑） | 結果 |
|---|---|---|
| 未知 | **repo 中繼資料** | description 空、topics null、LICENSE none（維持您裁決）、非 fork、public；issues／**wiki**／**projects** 皆 enabled——wiki 於公開 repo 之攻擊面一併載明，**未動設定** |
| 未知 | **releases／issues** | releases **0**；issues 全部狀態 **0**；open PR **0** |
| 有疑慮 | **歷史 PR（5 筆）** | `#1`（2026-12-09）、`#2`（18:38）、`#3`（19:09）、`#5`（19:56）merged；`#4` CLOSED 未 merge（對應工作以 `af379bd` 落地）；作者皆 `chuicb` |
| 有疑慮 | **branch protection（arena＋master）** | **403**（`Resource not accessible by integration`）——狀態未知，僅記錄，勿代為設定 |
| 未知 | **全歷史機密重掃**（`git rev-list --all` × `git grep -I`，2026-12-14） | 命中 2750 處，**全數為 11 個文件引述掃描樣式本身**；src／tests／CI／config **0 命中**；`kaokaocc` **0 命中** |
| 未知 | **tracked 隱藏檔清點** | 僅預期 7 檔（`.editorconfig`／`.gitattributes`／`.github/*×2`／`.gitignore`／`.dockerignore`／`.env.example`）；db／wal／log **0**；非 `100644` **0** |
| 未知 | **markdown 表格 pipe 審計**（本輪編輯之 4 個 inventory md，剝 inline code） | **0 偏差** |

- **結論**：倉庫端無機密、無意外文件類、無非預期 PR/issue 內容；wiki/projects 攻擊面與 branch protection 未知狀態皆**已載明、待您 Settings 裁決**。
- **tracked 144 不變**；`git status` 乾淨；`bun test` 850 pass（CI gate 亦重跑）。
- run `49342696565`（`1115a44`，2026-12-14）：in_progress → 完成後實查為 success（#177 第五段入庫後 CI 全綠）。

## 文件維護紀錄（2026-12-14 `#177` 第六段 — owner 裁決落文：community health 文件＋備份刪除（2026-12-14；docs-only；零 src／零 test；僅 `arena/4d7fcb9c-bnb-tw-34`））

**觸發**：使用者於問卷答覆——① governance 文件「**選你仔細思考後覺得最優的**」；② master「**只動arena/4d7fcb9c-bnb-tw-34**」；③ backup「**backup_delete**」；④ settings「**選你仔細思考後覺得最優的**」；⑤ LICENSE「**license_none**」。

| 類別 | 查核／動作 | 結果 |
|---|---|---|
| 裁決 | **master** | **完全不動**——不改寫、不併入；4 個個 Gmail commit 保持原樣；僅 `arena/*` 分支變更 |
| 裁決 | **備份分支 `backup/pre-mailmap-823c161`** | **已刪除**（`git branch -D`，尖端 `823c161`；遠端從未存在該分支） |
| 裁決 | **`/tmp/sha-map.txt`／`/tmp/mailmap.txt`** | **已刪除**（`rm`；含個 Gmail 之對照／mailmap 表） |
| 裁決 | **LICENSE** | 維持**不加** |
| 裁決 | **community health 文件（自選最優）** | **僅工程事實類 4 檔（+6,267 B）**：`CONTRIBUTING.md`、`.github/PULL_REQUEST_TEMPLATE.md`、`.github/ISSUE_TEMPLATE/bug_report.md`（含改走 SECURITY.md 警示）、`.github/ISSUE_TEMPLATE/feature_request.md`；**不含政策文本**（CODE_OF_CONDUCT／LICENSE 屬維護者裁決，不代為採用） |
| 裁決 | **Settings 項目**（PVR／Dependabot alerts／wiki／projects／branch protection） | session token 403／disabled——**不動**；最優可行動作＝完整如實記載＋owner checklist（README `#177` 第六段） |
| 未知 | **tracked 檔計數** | `git ls-files \| wc -l`＝**148**（top-level 40→41、.github 2→5、其餘 104 不變） |
| 未知 | **新檔衛生** | 4 檔全 UTF-8 strict、LF 結尾、無 BOM／CR、無 trailing-ws；相對連結（`SECURITY.md`／`../../SECURITY.md`）anchor 複掃 **0 斷鏈** |

- **文件現行值同步**：README（新戲段 `#177` 第六段＋稽核與盤點 TRACKED_ASSETS 列 144→148）、server/README（+第六段 bullet）、SUMMARY（+`#177` 第六段列）、TRACKED_ASSETS（+§K）、EXHAUSTIVE_INVENTORY（近況指針、TRACKED_ASSETS 2 處 144→148）、F-29。歷史輪次當時值保留不動。
- **結論**：裁決已全數落地；coC／LICENSE／wiki／projects／branch protection／PVR／Dependabot／master 合併等**一切仍待您裁決**（詳 README `#177` 第六段「仍需您裁決」清單）。
- **tracked 148**；`git status` 乾淨（本輪提交後）；`bun test` 未重跑（零碼變更；CI gate 重跑）。
- run `49351043733`（`b553233`，2026-12-14）：in_progress → 完成後實查為 success（#177 第六段入庫後 CI 全綠；148 檔）。

## 文件維護紀錄（2026-12-14 `#177` 第七段 — 入庫後收尾覆驗＋`/tmp` 清理（read-only 驗證；僅 arena 分支落文；docs-only））

**觸發**：「繼續」——第六段入庫後全面覆驗、並按您裁決之精神清理 `/tmp` 個人資料／改寫前殘留。

| 類別 | 查核 | 結果 |
|---|---|---|
| 未知 | **遠端 4 新檔存在性**（contents API，arena 分支） | sizes 3554／1378／848／487 與本地一致 ✓ |
| 未知 | **`check-attr text eol`（4 新檔）** | 全 `text=set`／`eol=lf` ✓ |
| 未知 | **全庫 eol 重新計數** | `i/lf` **115**＋`i/-text` **33**＝148 ✓；modes 148×`100644` ✓ |
| 未知 | **YAML 實跑解析** | ci.yml／dependabot.yml／2 個 issue template frontmatter 全解析 ✓（`on`→`True` 為 YAML 1.1 慣例，非缺陷） |
| 未知 | **md anchor 複掃**（新檔入庫後） | 40 md／403 候選／**0 斷鏈** ✓ |
| 未知 | **community profile（default=master）** | **0%** 不變（master 不動——您裁決；arena 側齊備） |
| 未知 | **issues/templates REST** | 404（端點不存在；僅記錄，勿再試） |
| 有疑慮 | **`/tmp` 清理** | 刪：`pre-repair-README.md`／`origin-README.md`（各含個 Gmail ×2）、`pre-rewrite-log.txt`（改寫前 dump）、`dangling_1113b586.md`、`ws_sha.txt`、**`/tmp/rewrite`（340 MB；改寫後 clone，實測 0 個人 Gmail、身分全 noreply；與遠端冗餘）**；保留：`filterrepo/`（改寫 master 備用工具）、清單類 txt（無個人資料）、`bnb-noassets-*`（出處不明，未刪）、平台目錄（未動）——**/tmp 400+ MB → 22 MB** |
| 未知 | **present-tense `144` 殘留掃描** | 全數歸位：剩餘 `144` 皆為歷史輪次當時值；現行值一致為 **148** ✓ |

- **tracked 148**；`git status` 乾淨；官方資產／src／tests／lockfile **零變更**。
- run `49353405005`（`6020c7f`，2026-12-14）：in_progress → 完成後實查為 success（#177 第七段入庫後 CI 全綠；148 檔）。

## 文件維護紀錄（2026-12-14 `#177` 第八段 — 公開面盤點＋fresh-clone 終驗（read-only；docs-only））

**觸發**：「繼續」——`31a6bdd` 入庫後之最終覆驗：fresh-clone 重現＋GitHub 公開面（remote branches／PR refs／wiki／projects／keys／actions permissions）唯讀盤點。

| 類別 | 查核 | 結果 |
|---|---|---|
| 未知 | **遠端 refs**（`git ls-remote`） | arena＝`31a6bdd`＝本地 HEAD ✓；master＝`bd30d9b`（未動）✓；`refs/pull/1..5/head` 作者經 API 全 noreply ✓（`e19e4fc`／`b62f818`／`fb7e26d`／`d323de6` 僅遠端存在；`af379bd` 存在於 master） |
| 未知 | **arena 領先數** | `origin/master..HEAD`＝**264** commits |
| 未知 | **wiki** | wiki.git → **Repository not found**——無已發佈頁面（攻擊面實際為空；啟用旗標待您 Settings 裁決） |
| 未知 | **projects** | REST 404（classic projects 無內容） |
| 未知 | **actions/permissions、webhooks、deploy keys** | 全 **403**（admin 需要；未知；未動） |
| 未知 | **annotations 404** | 端點路徑不符；CI 全綠不受影響（已知 annotation＝runner Node 20→24 提示，非錯誤） |
| 未知 | **fresh-clone 終驗**（HTTPS @ `31a6bdd`） | fsck **0 dangling**→tracked **148**→4 新檔齊→install（無漂移）→tsc **0**→`bun test` **850 pass／2,339,686 expects／15 檔**（157.1 s）→clone 已刪 |
| 未知 | **`git for-each-ref`（本地）** | 僅 `arena/*`／`master`／remotes；0 其他分支 |

- **結論**：公開面盤點完畢；fresh-clone 終驗全綠；無新暴露面；個人 Gmail 風險面＝`master` 4 commits（您裁決不動）＋GitHub 快取（不可移除）——已記載。
- **tracked 148**；`git status` 乾淨；官方資產／src／tests／lockfile **零變更**。
- run `49356374087`（`70a14d1`，2026-12-14）：in_progress → 完成後實查為 success（#177 第八段入庫後 CI 全綠；148 檔）。

## 文件維護紀錄（2026-12-14 `#177` 第九段 — 四類竭盡再盤點：源碼深掃＋`.gitignore` 缺口修補（src 零變更；docs＋`.gitignore`））

**觸發**：使用者完整重述竭盡式盤點指令——再掃一輪**先前未覆蓋之源碼攻擊面**，修補 `.gitignore` 實測缺口。

| 類別 | 查核 | 結果 |
|---|---|---|
| 缺失未實作 | **`.gitignore` 覆蓋缺口** | ① 原僅 `server/.env` → 補 `.env`／`.env.*`（`!.env.example` 例外，實測 `server/.env.example` 未被忽略）；② 補 `server/data/*.db-journal`；③ 補 `*.pem`／`*.key`／`*.p12`／`*.pfx`；`git ls-files -i -c --exclude-standard` **0**；tracked **148** 不變；`.gitignore` SHA-256 記載值於 `TRACKED_ASSETS` §C 重蓋（`1d30a667…`） |
| 有疑慮 | **Prometheus 標籤基數** | 唯一 label `service`＝login/channel/shop/square **固定四值**；無 user-controlled label ✓ |
| 有疑慮 | **`setInterval` ×8** | server 模式刻意常駐；SIGTERM/SIGINT→`gracefulStop`→`process.exit(0)`；`unhandledRejection` handler ✓；0 需改 |
| 硬編碼 | **`Buffer.allocUnsafe`／`Math.random`（src）** | **0**／**0** ✓ |
| 硬編碼 | **SQL 插值** | `adminCli.ts:1488`（`stats`）上有 `^[A-Za-z_][A-Za-z0-9_]*$` 識別碼閘＋RangeError ✓ |
| 硬編碼 | **`parseInt` radix／`JSON.parse` 防護** | 全帶 radix 16；`JSON.parse` 僅 2 處且皆 try/catch ✓ |
| 硬編碼 | **`process.env`（src）** | 僅 `config.ts` 之外 4 處（`udp.ts` log format／`adminCli`×2／`smokeProbe`）且皆有註解 ✓ |
| 有疑慮 | **loose `==`／`err.message`→wire／log PII／測試 `.only/.skip`** | **0**／**0**／**0**／**0** ✓ |
| 未知 | **Map/Set 枚舉（約 70 處）＋reaper 覆蓋** | auth-token／rate-limit／UDP probe／relay／孤兒房等皆有 orphan reaper（預設 15 s）；externalConfig 為常數表；CLI 一次性——0 新未實作項 |
| 未知 | **缺失：`.gitignore` 環境檔** | 已修補（見上）✓ |

- **界限（誠實）**：頂層 Map/Set 全數枚舉通過 reaper／設計覆蓋檢查，但 world.ts 會話狀態 Map 未逐一通讀——以 e2e 全綠與 `gracefulStop` 路徑為據，不宣稱逐行審計。
- **驗證**：docs+`.gitignore`；`bun test` 850 pass（CI gate 亦重跑）；`tsc --noEmit` 0；官方資產／src／tests／lockfile **零變更**；tracked **148**。
- run `49360600331`（`9a12bed`，2026-12-14）：in_progress → 完成後實查為 **success**（#177 第九段入庫後 CI 全綠；148 檔）。
