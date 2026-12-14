<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §F（有疑慮項目逐一回驗）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §F（有疑慮項目逐一回驗）。本文「本文件」皆指原文（即該索引檔）。

## F. 有疑慮項目（本次逐一回到 `CA.exe.c` 重驗）

### F-1. `C→S 157` — 原文件稱 `u16 mySlot`（未經查證），router 誤標為 FPS/NAT
- 二進位查驗：`sub_50D681`（實體連續 `0xC`=12 次判定卡住、且卡住逾 `0x2710` ms）送
  `u16 0, u16 sub_62BECD(dword_8D1814, 0), u16 slotIdx`；`sub_50F769`（立於阻擋磚格逾 `0x2710` ms；`v16={x, y}`
  寫入有序集合）送 `u16 1, u16 sub_62BECD(dword_8D1814, 0), u16 slotIdx, u16 count, count × (u16 x, u16 y)`。
- `sub_62BECD(ctx, idx)` = `sub_438F32(ctx + 12*idx + 368)`，`ctx` = `dword_8D1814` = `CFxContext` 單例（
  `Ctor` 設入，2 個 12-byte 反作弊保護值於 `+368`，三方影子校驗：`P[5] == *this`、`P[6] == *(this+4)`、`u16 checksum`）。**不是
  mySlot**。
- `sub_720A60` = `u16/i16` writer（`docs/packets/01 §序列化` 已列）。
- **處置**：`docs/03 §157` 重寫（含 `0x2710`、`0xC`、`count` 來源 `+88` per-slot 結構、`(u16 x, u16 y)` 磚格座標上下界）；
  `router.ts` 將 `157` 自 telemetry 群組拆出並註解「客戶端權威、無需對帳」；`SERVER_AUDIT #7` 移出 telemetry 列表並記錄 payload。

### F-2. `docs/packets/04 §304` — KR 專用標注缺漏
- 二進位查驗：C→S 304 送出點 `CLobbyStage::sub_4EF2D0`（L212387）於 `sub_655101(1) != 0`（`IsNation(KR)`）
  時送**空
  payload**；TW（Nation=8）不送。router 以 NO-OP 處理（避免偽造 `S→C 224`）。
- **處置**：文件列補 `IsNation(1)` KR 專用註記。

### F-3. `docs/packets/06` 元件 dispatch 表 — AIBattle/Practice/Tutorial 列不完整
- 逐函式重驗 `sub_562BF4`（AIBattle）、`sub_53BCD5`（Practice）、`sub_5748A7`（Tutorial）、`sub_5494BF`
  （StageClear）、
  `sub_540F3C`（Survival）、`sub_531A9F`（CBula）、`sub_537D61`（Event2004）、`sub_55E652`（RabbitCatch）：
  - **AIBattle**：`106/139/140/142/143/144/145/174/272/279` → 各自 handler；**`141` 三元件皆無 handler**（
    `CGameStage` 本體 `sub_518882` 先處理後廣播）。舊列只列 `106/272/279`，已補全。
  - **Practice**：`139/140/142/143/144/147/149/162/174/184`；**`141`/`145` 無 handler**（舊
    FINAL_AUDIT_REPORT 誤列 `145`、漏 `143/144`，本次一併修正）。
  - **Tutorial**：`139/140/142/143/144/145/174`；**`141` 無 handler**。
  - 其餘六元件與既有文件完全一致，無誤。
- `LABEL_81` broadcast 語義重驗：`Block[7]=0; sub_5FD97C(dword_9195CC, Block);` → 元件鏈 complete-object
  `vt[+36]`（slot 9）→ `CSessionStage::sub_4D9538`；**返回值不抑制其他元件**；`148/151/152/154/156/157/159` 與
  `161..183`（除 `174/184`）`break` 不廣播；`142..145,149,174,184` 廣播（與 op 列一致）。
- **處置**：`docs/06` 三列重寫；修復 row 206 多餘結尾 pipe（pipe 審計回到 4 欄）；`FINAL_AUDIT_REPORT` Practice
  清單更正。

### F-4. `docs/packets/08` L61 — Keep-Alive 列疑似過期
- 二進位查驗 `CUDPPeerManBase::sub_6760F3`：`*(this + 489) = timeGetTime()`，完全一致；文件非過期。
- **處置**：無需變更（確認非缺陷並記錄）。

### F-5. `docs/packets/04 §379/§380` 的 `u16 mySlot`
- 他作：廣場 PK 互動封包（`sub_5EBA2C`/`sub_5EF20B`）；`mySlot/targetSlot` 語義正確。
- **處置**：無需變更。

### F-6. `tests/protocol_inventory.test.ts` 註解 `// 234 active/documented + unused CS 119`
- 與 `235 = 234 active + 1 unused（119）` 一致；測試提取邏輯以本次修改後的 docs 重模擬（Python regex 等價）
  通過：**documented = cases = 235**。

### F-7. `FINAL_AUDIT_REPORT.md` — Practice dispatch 清單
- 舊列：`139/140/142/145/147/149/162/174/184 …` → 新列：`139/140/142/143/144/147/149/162/174/184（141/145 無 handler）`
  。已修正。

### F-8. `docs/packets/09` — 「建議目錄結構」與「建議 schema」過期
- 「建議專案目錄結構」列出不存在的 `net/udpProbe.ts`、`net/udpRelay.ts`、`handlers/login/`、`tests/crypto.test.ts`；
  **已改寫為
  2026-12-10 實際配置**（`net/udp.ts`、flat handlers、三個測試檔）。
- 「建議 bun:sqlite 資料表設計」為 MVP 子集草稿；已加註實際 `schema.sql`（18 張表：17 領域表 + `schema_meta`）清單。

### F-9. `docs/00_INDEX` C→S 覆蓋數 `234`（與 router/docs 不一致）
- 實測：docs/03 有 121 標題（31 + 90 = 31 + 89 active + `CS 119` 未使用說明），docs/04 114 列 →
  **235**（protocol_inventory.test.ts 同向斷言）。
- **處置**：`00_INDEX`、`04_CS_EXTENDED` 引言、`PACKET_PROTOCOL.md` 全改為 235（234 活躍 + `CS 119`；0 缺漏）。

### F-10. `docs/packets/01` §8.1–8.2、op `73`/`152`/`186` 等
- Phase 177 已二進位重結 + RTTI 覆核；本次 spot check（17 stage complete-object vftable `+184`、component `vt[+36]`
  清單）與結論一致，無新偏差。

### F-11. 元件 vftable 計數口徑（`14` vs `15`）
- 二進位查驗（`using guessed type` vftable 符號）：complete-object vftable 共 **14 個** = base `CComponent`（
  `0x80B4AC`）＋ 13 個派生模式元件（`CBonus` `0x80B524`、`CKart` `0x80C5F4`、`CBula` `0x80B5BC`、`CEvent2004`
  `0x80BF44`、`CRabbitCatch` `0x81020C`、`CSurvival` `0x80CE64`、`CHedgehog` `0x80C1D4`、`CCaptain`
  `0x80BA7C`、`CTimebomb` 主要 `0x80D3C4`、`CStageClear` `0x80DE64`、`CPractice` `0x80C994`、`CTutorial`
  `0x8114EC`、`CAIBattle` `0x81056C`）；外加 `CTimebombComponent` `+12` subobject vftable `0x80D3B0`（RTTI
  COL `offset=12`）→ **15 個元件 vftable**。與 `FINAL_AUDIT_REPORT.md`（「RTTI enumerates all 15 component
  vftables」）及 `docs/packets/06` op-152 列一致。
- **處置**：`docs/packets/06` 引言「14 個 `CComponent` 模式元件」→「13 個 `CComponent` 模式元件（derived：…；連 base
  `CComponent` 共 14 個 complete-object vftable，加 `CTimebombComponent` `+12` subobject vftable 共 15 個元件
  vftable）」；`docs/packets/00_INDEX.md` 同項計數 `14 → 13`。

### F-12. `docs/packets/09` 與 `docs/00_INDEX` / `PACKET_PROTOCOL.md` 文件計數陳舊
- 實測：`router.ts` 共 `235` 個 `case` 標籤（unique）；`withOpcode(N)` 唯一字面量 `189`；`server/` `BNB_*` **runtime
  讀取**共 `51` 項（與 README env 表逐一對應，`src 而 README 缺` = 空）；`externalConfig.ts` `ALLOWED_SERVER_KEYS` =
  **33** 項（README 與 09 文件原稱 `32`；`metricsToken` 仍僅限環境變數）。
- 注意：`BNB_ANIM_TICK_MS` / `BNB_ITEM_ANIM_TICKS` / `BNB_PLAYER_COLORS` 為 `packSubformats.ts` /
  `spritePng.ts` 匯出之 **TS 常數**（非環境變數，無需列入 env 表）。
- **處置**：09 文件 `228 case → 235`、`187 withOpcode → 189`、`50 項 BNB_* → 51`、`32 項 → 33 項`；`docs/00_INDEX`
  與 `PACKET_PROTOCOL.md` 中 doc-09 描述改為「重寫架構筆記（含 Schema 實際清單與目錄結構）」；09 §3 標題加註「歷史規劃，已全數實作」；09 §4
  `schema.sql` 計數註 `17 張表 → 18 張表 = 17 領域表 + schema_meta`。

### F-13. `sub_518A17`（op `152` 元件分派）返回值恆 `false`
- 二進位查驗（`L248675`）：`for (result = v5 != v4; v5 != v4; result = v5 != v4)` — 迴圈結束時 `v5 == v4`
  （哨兵
  `this+3798`），故 `result` 恆為 `false`；遍歷元件鏈 `i[2]` 對每個元件 `vt[+100] == opcode` 相符者呼叫 `vt[+96]`
  （slot 25 /
  24）。
- 呼叫點 `CGameStage::sub_524A9A` `case 152`（`L258413`）**忽略返回值**（`break` 直接返回）；TW v34 無元件 id==1
  52 →
  `vt[96]` 從不觸發；slot `+96` 亦僅三式有實質函式（皆僅讀 3..4 bytes 且三元件 id 皆非 152）。
- **處置**：op `152` 端對端為徹底 no-op，與文件一致；無需變更。

### F-14. `docs/packets/03` §137 — 「回報本機 UDP 端點／NAT 資訊」標注錯誤（`C→S 137`）
- 二進位查驗：`sub_5FB44C`（`L446664`；docs 原標 `L446669`，函式起點誤）建 op `137` 封包（`u16 param` + `raw(24)`）。
  **全 8
  個呼叫點**（`L273224`／`L273290`／`L276820`／`L276886`＝StageClear 靈魂來源掃描，`param=1/2`；`L307292` Bula
  `param=9`；`L307317` `CEvent2004Component` `param=14`；`L307682` 通用事件 `param=v27[0]`；`L315463`
  `CMapActionRabbitCreate` `param=10`）payload 皆為**地圖／事件／物件生成結果**（`LOWORD/HIWORD` 像素座標
  `40*tile[+39]`、
  物件 id、隨機生成槽位），**無任何網路端點／NAT 欄位**。S→C `137`（`sub_51DE10`）與 C→S `137` 為獨立方向的同號 o
  pcode，勿混淆。
- **處置**：`docs/03 §137` 重寫為「地圖／物件生成回報」；`router.ts` 註解原稱「NAT reports」，同步更正為 spawn
  /UDP-peer
  正確分類（**行為不變**：仍為靜默 NO-OP；生成為伺服器權威，client 上報無需消費）；`EXHAUSTIVE_INVENTORY` §A 對應列
  同步；`SERVER_AUDIT #7`
  措辭同步。**未驗證**：`param` 完整列舉（僅確認已知呼叫點之值）；S→C `127`（移除 UDP Peer）私服**不發送**——Relay 同
  房間綁定＋TTL sweep 已能剪枝端點，
  且 `sub_676292` 僅設 dead 標記、不清 endpoint，是否跨局重用 slot 未實機驗證，不在無實機驗證下注入新封包。

### F-15. `normIp` 未處理 IPv4-mapped IPv6 的十六進位雙元組形式（UDP relay 雙綁定受害）
- 問題：部分 socket API 會以 `::ffff:hhhh:hhhh` 書寫 IPv4-mapped 位址（如 `::ffff:7f00:1` = `127.0.0.1`）；原 `normIp`
  僅剝去 `::ffff:` 前綴回傳 `7f00:1`，與 TCP `remoteAddress` 之間**形狀永遠不一致**（dotted 或 canonical dotte
  d-mapped
  才能命中）→ UDP relay 的「UDP endpoint IP == TCP session IP」
  勾稽會**靜默丟棄合法玩家的 relay 流量**（該設計用來防 24h authKey
  隧道）。
- **處置**：`normIp` 現將 `::ffff:hhhh:hhhh` 展開為 dotted-decimal（`0x7f00:0x0001` → `127.0.0.1`；
  `dead:beef` →
  `222.173.190.239`）；`isLoopbackHost("::ffff:7f00:1")` 同步由 `false` → `true`。新增 6 個 `normIp`＋2 個
  `isLoopbackHost` e2e 斷言 → expects `48,937→48,945`。
- **覆蓋率**：全檔 **95.70% function / 93.53% line**（`util/net.ts` `100/95.65`、`net/udp.ts` `90.48/81.33`）；
  `tsc --noEmit` **0 errors**；`bun test` **244 pass / 0 fail / 48,945 expects / 4 檔**。

### F-16. UDP 覆蓋率逐行裁定——剩餘 29 行為 kernel／OS 層防禦分支（`net/udp.ts`，第十八輪）
- 問題（前輪誠實聲明）：`net/udp.ts` 覆蓋 90.48% function / **81.33% line**，未覆蓋區段未逐行裁定，曾以「多為
  catch／防禦分支」概述。
- **裁定（2026-12-11 `#96`）**：新增 **13 項 e2e 對抗測試**（Phase 168），把所有可經 loopback
  觸發的缺口全數轉為已驗證行為：probe
  尾端垃圾仍服務合法幀＋anomaly 1:1 計數（`132-135`）、coalesced probe 非-`op5`／sub-2B
  幀靜默忽略（`137-140`）、
  `maxUdpProbePacketsPerSec = 0`（不限）、probe per-IP tracker 滿載先掃過期再退首鍵（`151-162`）；relay
  前導幀 CRC 無效丟棄（
  `290-293`）、coalesced 子-9B 內層逐幀遞補丟棄（`304-306`）、`srcAuthKey === 0` 丟棄（`312-314`）、peer
  表滿載先驅逐過期項再收新
  peer（`353-363`）、滿載全活躍時拒絕新 peer 而不驅逐活躍 peer（`364-366`）、dst TTL
  過期驅逐＋丟棄（`412-419`）、dst endpoint 與 src
  完全相同（ip+port）丟棄（`420-422`）、**NTP 倒退一小時 dst peer `lastSeen > now` clamp 自癒**（`412-413`）。
- **剩餘未覆蓋 29 行，逐一裁定為不可由 loopback 觸發之 kernel／OS 防禦分支（保留原防禦、未偽造覆蓋）**：
  - `117-118`／`278-279`：probe／relay `flags.truncated`（`MSG_TRUNC`）——kernel
    僅於核心接收緩衝區過小時才設此旗標。
  - `170-171`／`444-446`：probe／relay `sock.send()` 回傳 `false`（OS 無法交付，例如無路由）。
  - `173-174`／`448-450`：`sock.send()` 丟出例外。
  - `178`、`180-184`／`463`、`465-469`：probe／relay socket `error` 回呼（async transport 錯誤無 loopback
    注入路徑；
    `world` 與 `console.warn` 兩個分支皆然）。
  - `456`、`458-459`：`relayOneFrame` 外層 `catch`——`encodeMtUdpFrame` 對 `payload ≤ 246` 時不可在此丟出
    `RangeError`，屬純防禦。
- **處置**：程式**零行為變更**（缺陷為零）；`net/udp.ts` 覆蓋率
  **81.33→90.82% line / 90.48% function**（`#100` 以現行 lcov
  重驗：`LF:316 / LH:287`、`DA:<line>,0` 精確 29 行
  117-118,170-171,173-174,178,180-184,278-279,444-446,448-450,456,458-459,463,465-469；先前文件將行數誤寫為
  **22**，行號清單本身即為 29 行——已於 `#100` 統一更正）；全檔
  **93.53→93.07% line / 95.70→96.08% function**（插樁口徑；測試 362
  行新增）；`bun test` **256 pass / 0 fail / 48,975 expects / 4 檔**（expects `48,945→48,975`）；src LOC
  **36,275** 不變、test LOC **47,384→47,746**。
- 延伸裁定：`util/net.ts` 剩餘 `33,72` 行（IPv6 bracket 邊界與萬用位址正規化的 catch 防禦）同類裁定——loopback
  無法觸發，未虛報覆蓋。

---

### F-17. `#168` 新角度回驗四項（皆已修復；2026-12-14，HEAD `5042c47`＋本輪）

- **`server/README.md` 導覽列錨點斷鏈**：連結 `#verification-status-2026-12-13-fourteenth-round-loading-channel-info-fix` 指向不存在的 GitHub slug（實際 heading `### Verification status (2026-12-13 fourteenth round LoadingChannelInfo fix)` → slug `…-loadingchannelinfo-fix`；GitHub slugify 不按大小寫斷詞）。**修復**：錨點改為 `#verification-status-2026-12-13-fourteenth-round-loadingchannelinfo-fix`；全庫 34 檔 md 錨點機器複掃 **0** 斷鏈（僅此 1 處；前輪「0 斷鏈」僅查檔案路徑未查錨點）。
- **Docker HEALTHCHECK probe 常數無測試守門**：`Dockerfile` HEALTHCHECK 以字面值內嵌 `Buffer.from([3,0,5,0xa6])` 與期望回歸 `030002b3`（來源 `src/net/udp.ts` `LOGIN_PROBE_REQUEST/RESPONSE`），Docker 內無法 import TS → 字面值複製無漂移保護。**修復**：`tests/e2e_server.test.ts` 新增 Phase 123 延伸測試——自 `LOGIN_PROBE_REQUEST/RESPONSE` 推導比對 Dockerfile（`parseInt(token, 0)` 解析字面 radix；anti-vacuous 長度斷言），drift 即測試紅。
- **`extraMaps[]` 運算子面零文件**：`BNB_CONFIG_FILE` `extraMaps` 的 per-key 語意無任何文件（含 `themeType`＝客戶端可見性 tier 的 `#167` 教訓語境）；operator 手寫 extraMaps 可能重演「清單全空白」。**修復**：`server/README.md` 新增 `extraMaps[]` 欄位語意區塊（`themeType` 保留 `0`；generated catalog 恆 `0`）＋`externalConfig.ts` 解析點註解。
- **`catalogs.ts` 行號漂移勘誤**：`#167` 起 `catalogs.ts` +31 行，`SERVER_AUDIT_REVALIDATION`／`G_PHASE178_CHANGES`／`PACKET09_STAMPS` 引用之 `catalogs.ts:757`／`:1206`／`:687-980` 等基於 `#167` 前狀態；**歷史行號不改寫**（引用段為當時紀錄）。另記錄觀察：`CxUni.fft`≡`CxUniGulim.fft`、`CxUniBold.fft`≡`CxUniGulimBold.fft`（官方套件同內容異名，不刪不改）。

- 追蹤檔行號/內容引用漂移政策：今後所有 docs 中 `src/...:LINE` 引用皆以「當時 HEAD」為準，跨 commit 不更新；本條為勘誤紀錄。

### F-18. `#169` 第十九輪四項（皆已修復；2026-12-14）

- **`README.md` 快速開始現行值漂移**：指示 fresh clone 使用者期待 `bun test`＝「736 pass／2,338,804 expects（2026-12-13 第二十輪實跑值）」——與 `#168` 現行值（850 pass／2,339,686 expects）不符，違反「README 僅保留現行值」。**修復**：同步為 `#168` 實跑值。
- **`README.md` 目錄結構 `Map/*` 宣稱入庫但實際 0 個 Map 檔追蹤**：原始客戶端 `Map/` 圖素從未入庫（官方客戶端自備；`Fx.idd.zip` 內含 `Fx.idd`）。**修復**：註明「不入庫」。
- **`.gitattributes` 未宣告 `*.sql`／`*.example`／`.dockerignore` 為 `text eol=lf`**：Windows `core.autocrlf=true` 檢出可能引入 CRLF（`.env.example` 值尾 `\r` 有真實解析風險；`.editorconfig` 宣稱 LF everywhere）。**修復**：補齊三條規則；141 檔全數被涵蓋；repo 內文字檔 0 CR 位元組。
- **8 個零引用官方客戶端二進位用途未知**（`DWK.dll`／`Mss32.dll`／`NDA.dll`／`NPA.dll`／`WFC.exe`／`dbghelp.dll`／`ijl15.dll`／`mssogg.asi`，全庫 0 提及）：**修復**＝新增 [`TRACKED_ASSETS.md`](./TRACKED_ASSETS.md)——141 檔全量 SHA-256＋根目錄 39 檔逐一用途裁定（PE 版本資源字串＋`CA.exe.c` 交叉引用；Miles Sound System 7.0s／Intel JPEG Library／Microsoft dbghelp／INCA GameGuard／Nexon Messenger 2004 等有證據者明確標示；`DWK.dll`／`NDA.dll`／`NPA.dll`／`WFC.exe`／`mssogg.asi`【推定】／`Patcher.exe` 標「不臆測」）；`Fx.idd.zip` `testzip()` 完整性 PASS；文件記載尺寸核對全數吻合（`CharTE.idd`／`Fx.idd.zip`／`CxUni*.fft`×4／`d3dx9_30.dll`）。
- **現行值文件降級**：`FINAL_AUDIT_REPORT.md`／`docs/AUDIT_LOG.md` 兩處「現行值（2026-12-13 第二十輪）」改標「上一現值參考（保留不動）」並置入 `#168` 現行值（歷史數字不動）。

### F-19. `#170` 第二十輪（2026-12-14）

- **`server/tests/protocol_inventory.test.ts:968` 含 U+200B（ZERO WIDTH SPACE）**：註解 `ont␣o`（「onto」中混入不可見字元）——隱寫掃描發現、**已移除**（非字串、非語意；非方向控制符，無 Trojan Source 風險；惟不可見字元不應入庫）。修復後**全 repo 文字檔 0 隱寫字元**。
- **docs 引用 commit SHA 全量核對（112 筆含 a–f 者）**：104 筆存在於 git 歷史；8 筆假陽性（2 probe packet bytes／4 GitHub action 釘選 SHA／1 md5／1 文件明記之未推送暫存 commit `da46cb3`）——**0 缺失引用**。
- **其餘新角度全綠**：md 現行值跨檔一致（`#168` 口徑）、md 表格 pipe 審計 0 偏差（2 筆 `\|` 刻意轉義假陽性）、35 md 檔 0 orphan、`git check-ignore` 0 矛盾、npm registry 對照（`iconv-lite` 0.7.3＝latest 無可升；`typescript` 7.1.1-rc 刻意釘選超前 stable）；測試執行不污染 repo（`coverage/` 驗後即刪）。

### F-20. `#171` 第二十一輪（2026-12-14）

- **fresh clone 可重現性驗證（新角度，全綠）**：本地 `git clone --no-hardlinks`（HEAD `0f5e365`）→ `git fsck` exit 0 → 142 檔 → `bun install` → `tsc --noEmit` 0 錯誤 → `bun test` **850 pass／2,339,686 expects／15 檔**（157.5 s）→ `git status` 乾淨——倉庫從提交狀態完整自足。
- **追蹤檔 141→142 漂移（新發現並修復）**：`TRACKED_ASSETS.md` 入庫使總數 141→142；`TRACKED_ASSETS.md`／`SUMMARY.md`／README／`EXHAUSTIVE_INVENTORY.md` 現況口徑全數同步為 142（歷史當時值保留）；fresh clone 覆驗 142/142 全 mode `100644`、0 零位元組、0 執行位元。
- **絕對路徑／個資掃描**：tracked 檔 0 真命中（`docs/inventory/G_PHASE178_CHANGES.md:1256` 為描述掃描本身之假陽性）；**git 歷史含 1 筆個人 Gmail**（`7b9088a`，`chuicb <redacted-gmail>`）——**未擅自改寫歷史**；建議使用者以 `git filter-repo --mailmap` 將 `<redacted-gmail>` 換成 GitHub noreply（`364932275+chuicb@users.noreply.github.com`）並 force push（**破壞性，需使用者明確指示**；GitHub 亦可能快取舊 commit 連結）。
- **觀察（非缺陷）**：`CA.exe.c` 含官方伺服器 IP `203.141.248.38`（隨官方客戶端散布之公開資料；本專案不連線使用）；`f31c03f` noreply ID `314798627+chuccb` 與現行 ID 不同（非個資）。

### F-21. `#172` 第二十二輪（2026-12-14）

- **CI 缺少 `bun audit` 閘門（新發現並修復）**：`.github/workflows/ci.yml` 於 `bun install --frozen-lockfile` 之後、type-check 之前新增 `Audit dependencies` 步驟——「0 漏洞」從本地文件宣稱變成 CI build gate。**雙態實證**：乾淨樹 `bun audit` exit 0；`/tmp` 含已知漏洞 fixture（`lodash@4.17.11`）列出 6 個 advisory（1 critical／3 high／2 moderate）且 exit 1（Docker/CI 守衛由 e2e 覆蓋不受影響）。
- **無 Dependabot（新發現並修復）**：新增 `.github/dependabot.yml`——僅 `github-actions` ecosystem、weekly、`open-pull-requests-limit: 5`；兩顆 actions 皆 SHA 釘選＋tag 註解，Dependabot 會一起 bump；PR 不自動合併，由 CI 把關。**誠實限制**：設定尚未實際觸發過（首次 PR 最遲一個週期後出現），未經實測；npm/bun ecosystem **未宣告**（不引入無法驗證的自動 PR 流）。
- **新角度複核全綠**：檔名大小寫不敏感碰撞 0；檔名 Unicode NFC 不正規化 0；tracked 文字檔缺尾端換行 0；`bun install --frozen-lockfile` 無漂移；commit message email 稽核（`agent@arena.ai` ×3＝前輪 Arena `Co-Authored-By`，非個資；`7b9088a` body 僅 noreply；**<redacted-gmail> 仍僅 `7b9088a` author 欄**，同 F-20，歷史未改寫）；README／server README 命令 ↔ `package.json` scripts 全覆蓋；ci.yml／dependabot.yml YAML 解析通過。
- **已複核無缺口（不改動）**：metrics HTTP（`no-store`／`nosniff`＋Bearer SHA-256 digest＋`timingSafeEqual`＋最小未認證 liveness）；Argon2id floor（19456 KiB／time 2）；authKey CSPRNG（64 次重試 fail-closed）；Docker 僅靜態覆核（daemon 未實跑）。
- **驗證（全新實跑）**：`bun run typecheck` 0 錯誤；`bun test` **850 pass／2,339,686 expects／15 檔**（156 s）。
- **未變更**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；無 LICENSE；git 歷史個 Gmail 未改寫（**需使用者明確指示**）。

### F-21 勘誤（2026-12-14，#172 推送後複核補記）

- **追蹤檔再次漂移 142→143**：`#172` 入庫 `.github/dependabot.yml` 後現行 143 檔——`#172` 初版未及記載（推送後以 `git ls-files | wc -l` 複核才發現）。現行值文件已全數同步（`EXHAUSTIVE_INVENTORY`／`SUMMARY`→**143/143**／`TRACKED_ASSETS`＝A 段註＋新增「F. #172 附記」／README／server/README／本檔／`MAINTENANCE_LOG`）；歷史當時值（141／142）不改。此為第二次追蹤檔漂移（`#171` 曾修 141→142）——往後新增追蹤檔之輪次須同輪同步現行值文件。

### F-22. `#173` 第二十三輪（2026-12-14）

- **`bun.lock` 溯源稽核（全綠）**：28 個 package entry 全數含 `sha512-` 完整性雜湊；`resolved` 全為預設 registry.npmjs.org（0 非預設主機、0 git/file/tarball 依賴）；直接依賴 `iconv-lite ^0.7.3`＋dev exact pin（`@types/bun 1.4.5`／`typescript 7.1.1-rc`）；21 個 OS-scoped 平台件為 typescript 原生安裝常態；`--frozen-lockfile` 無漂移。
- **依賴授權清單（全 permissive）**：MIT ×6（`@types/bun`／`@types/node`／`bun-types`／`iconv-lite`／`safer-buffer`／`undici-types`）＋Apache-2.0 ×2（`typescript`／`@typescript/typescript-linux-x64`）；無 copyleft／無 NOASSERTION。
- **記載 SHA-256 全量重驗（36/39 一致；官方資產 0 位元變更）**：33 個官方客戶端檔案全數 bit-perfect；`PACKET_PROTOCOL.md`／`.gitignore`／`.editorconfig` 亦一致；`README.md`／`FINAL_AUDIT_REPORT.md`／`.gitattributes` 3 檔之記載值早於已記載輪次之編輯（`#171`／`#172`、`4013108` `#169`）——記載值已更新並於 `TRACKED_ASSETS` 新增「C-1 `#173` 全量重驗」註記。
- **跨平台檔名／連結／行尾稽核（全綠）**：Windows 非法字元／尾端點空格／保留裝置名 **0**；最長路徑 46 字元；`git ls-files -s` 非 100644 **0**；無 `.gitmodules`／`core.hooksPath`；`git ls-files --eol` `i/lf` 110＋`i/-text` 33（0 crlf/mixed）；tracked 文字檔尾端空白僅 `CA.exe.c` 2 行（`// [PyClassInformer]` 自動註解——刻意保留，不修改參考文件）；`git ls-files -i -c --exclude-standard`＝**0**。
- **驗證（全新實跑）**：`bun run typecheck` 0 錯誤；`bun test` **850 pass／2,339,686 expects／15 檔**（156.0 s）。本輪新增追蹤檔 **0**（143 不變）——`#172` 教訓落實為輪次動作（同輪 `git ls-files | wc -l` 複核）。
- **未變更**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；無 LICENSE；Dependabot 未觸發；git 歷史個 Gmail 未改寫（**需使用者明確指示**）。

### F-23. `#174` 第二十四輪（2026-12-14）

- **工作區 `.git` 重建事件（本輪前提，已結案）**：本機 clone 曾被重建為僅 `f31c03f`（Initial commit）為基底之 shallow、`git ls-files` 僅 33 個官方二進位、其餘全 untracked——`#174` 首輪量測**全面無效**（secrets／entropy／eol／UTF-8 掃描實際掃了 0 個文字檔）。以備份 `/tmp/pre-repair-*.md` 驗證工作樹位元組一致後，`git reset --mixed origin/arena/4d7fcb9c-bnb-tw-34` 復原為 `7b18b40`（tracked 143、工作樹乾淨）；修復後全量量測重跑見 `MAINTENANCE_LOG.md` `#174`。
- **日期戳全庫勘誤（93 處 → 現 2026-12-14）**：`#153`–`#173` 全數輪次實際落地於 2026-12-14（`git log --format=%cI` 全列可證；`#164`–`#173` 首輪 commit 皆在 2026-12-14T03:30–14:06），舊戳 `2026-12-05` 為 session 誤認「今天是 2026-12-05」所致（Initial commit 確為 2026-12-05T13:19+08:00，但其後零文件入庫）。本輪將 15 個檔的 `2026-12-05` **全部**改為 `2026-12-14`（保留之例外僅：`server/tests/e2e_server.test.ts` `2026-12-05T12:34:56.789Z` 測試 fixture，任意固定過去日期、與輪次無關）；`FINAL_AUDIT_REPORT.md` Phase 177 兩處里程碑戳改為 `2026-12-10/11` 並註明原戳誤植；`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md`「四個階段的功能已於 2026-12-05 前全部實作」改為 `2026-12-10 前（首個含完整實作之 commit `ca2ce29`）`——舊句與 git 史實矛盾（Initial commit 僅含 33 個二進位、零原始碼）。本檔其餘 `2026-12-05` 戳記隨掃描一併修正。**歷史數字與 CI run id 不動。**
- **`TRACKED_ASSETS.md` §C 算式過期勘誤**：「其餘 102 檔（server/ 71、docs/ 30…）」→ **104 檔（docs/ 31）**（143−39＝104；`docs/` 現為 31 檔）。
- **action SHA 釘選驗證（新角度）**：GitHub API 實測 `actions/checkout` 之 `v4` tag 指向 commit `11d5960a326750d5838078e36cf38b85af677262`（與 ci.yml 釘選 SHA 逐字一致；commit date 2026-07-16、「backport fixes to releases-v4 (#2524)」）；`oven-sh/setup-bun` 之 `v2` tag 指向 `0c5077e51419868618aeaa5fe8019c62421857d6`（與 ci.yml 釘選 SHA 逐字一致；2026-03-14、release v2.2.0）——**釘選 SHA 即目前 release tag，Dependabot bump 會連同 tag 註解一起列入 PR** ✓。
- **docker-compose ↔ Dockerfile EXPOSE 對齊**：Dockerfile `EXPOSE 3838/tcp 3839/udp 3840/tcp 3841/tcp 3842/tcp 3850/udp` 與 compose `ports` 映射六端口 **逐項一致**（含 metrics 非預設停用、`BNB_METRICS_PORT=-1` 不佔 EXPOSE）✓。
- **secrets／高熵掃描重跑（修復後有效）**：JWT／PEM／`ghp_`／`xox`／`AKIA`／`eyJ` 樣式 **0 命中**；高熵 token（len≥48、>4.5 bits/char）148 筆全為 `server/src/crypto/sbox.ts`（Blowfish S-box 演算法常數，非密鑰）與文件內 action SHA 釘選註解——**0 秘密**；`bun.lock` `sha512-` integrity 28/28、`resolved` 全預設 registry（0 非預設主機）。
- **雙跑可重現性**：`bun test` 連跑兩次皆 **850 pass／0 fail／2,339,686 expects／15 檔**（160.9 s／161.4 s）；日期戳掃描後第三次重跑結果不變（159.5 s）——expects 與 `#171`–`#173` 逐位一致。
- **UTF-8／BOM／Windows 合法性重驗（修復後有效）**：143 追蹤檔中 33 個二進位非 UTF-8（預期）、其餘全通過 strict UTF-8；BOM **0**；Windows 非法字元／尾端點空格／保留裝置名 **0**；最長路徑 46 字元；`.ts` 檔 tab 縮排 **0**；尾端空白僅 `CA.exe.c` 2 行（刻意保留）。
- **驗證（全新實跑）**：`bun run typecheck` 0 錯誤；`bun test` **850 pass／2,339,686 expects／15 檔**。本輪**無新增追蹤檔**（143 不變）；src／tests 邏輯零變更（僅測試註解日期戳）。
- **未變更／未裁決（不擅自決定）**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；無 LICENSE；無 security policy（public repo 無 SECURITY.md）；7b9088a 個 Gmail 未改寫（**需使用者明確指示**）；private vulnerability reporting 未啟用（repo 設定，需管理者）。本輪曾誤建 `SECURITY.md` 後**已撤回**——security policy 是否入庫屬使用者決定（見 `#174` 待裁決清單）。

### F-24. `#175` 第二十五輪（2026-12-14）— 使用者裁決事項執行

- **git 歷史個 Gmail 改寫（使用者明確指示）**：`bd30d9b` author `chuicb <redacted-gmail>` → `364932275+chuicb@users.noreply.github.com`（`git filter-repo --mailmap`；name 不變；committer `GitHub <noreply@github.com>` 保留——GitHub web-flow 通用址、無個資）。**全部 246 個 commit 重新雜湊**（root `f31c03f` 不變）；**246/246 tree 逐一比對不變**；filter-repo 自動改寫 78 則 commit message 內之 commit SHA 參照；以 `--force-with-lease` push（lease 驗證遠端尖端為 `823c161240287468821e263eac632b90303de280` 後改寫成功）。**`master` 分支未觸碰**（仍含改寫前 `bd30d9b`；改寫需您另行裁決；兩分支將以 `f31c03f` 為 merge-base）。
- **文件 SHA 參照全自動對齊**：舊→新對照表（tree＋message＋author date 逐對驗證 246/246 配對）於 **17 個追蹤文件**替換 **548 處** SHA 參照（前綴長度 7–40；最長優先）；測試零參照（expects 不變）；`ca2ce29`／`f31c03f` 因不在 `bd30d9b` 後代而 SHA 不變；掃描限文件類文字檔（`CA.exe.c` 排除）；**`F-20`／`#171`–`#174` 各條目中「git 歷史個 Gmail 未改寫（需使用者明確指示）」之聲明自此作廢**，以本條目為準。
- **`SECURITY.md` 入庫（`#174` 曾誤建後撤回；現依您裁決補正入庫）**：新增於根目錄——root 39→**40**、tracked **143→144**。**如實載明 GitHub private vulnerability reporting 未啟用**（2026-12-14 以 `gh api -X PUT .../private-vulnerability-reporting` 嘗試，遭 `403 Resource not accessible by integration`——session token 非 repo admin；需您於 Settings → Security 啟用或以有 admin 權限之憑證重試）。
- **LICENSE**：維持無 LICENSE（您裁決「不加 LICENSE，維持原樣」）。
- **Phase 177 里程碑日期**：沿用 `2026-12-10/11`（您裁決「可以接受」）。
- **驗證（全新實跑）**：改寫後 tip `7b5772e` 於 GitHub CI **run `49322413187` success**（2026-12-14T15:30:00Z→15:32:31Z＝2m31s；build-and-test 全綠）；本地 `git fsck` 乾淨（僅 1 個 benign dangling blob `dff3fd1…`，同 `#112` 先例）；本地備份分支 `backup/pre-mailmap-823c161` 保留改寫前尖端（未推送）；工作樹已同步至 `7b5772e`（零差異）；`git ls-files | wc -l`＝**144**（本輪新增 `SECURITY.md` 1 檔）。
- **未變更／侷限**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；Dependabot 未觸發；**GitHub 仍快取改寫前 commit／CI run 之舊 SHA 連結**（run `49319225015` 等紀錄頁顯示舊 SHA，GitHub 歷史紀錄無法移除）；`master` 個 Gmail 未改寫（未指示）。

### F-25. `#176` 第二十六輪（2026-12-14）— 改寫＋機械替換後全量覆驗

- **dangling blob 識別（非缺陷）**：`dff3fd164c7a84f84f8a52b6cd13def86b831112`（1,787 B）＝`#174` 撤回之 SECURITY.md v1，從未入庫、不影響任何 clone；`git fsck` exit 0。
- **144 檔衛生重驗全綠**：modes 全 `100644`；`i/lf` **111**＋`i/-text` **33**＝144（0 crlf／0 mixed）；strict UTF-8 ✓（僅 33 二進位豁免）；BOM **0**；Windows 非法檔名／尾端點空格／保留裝置名 **0**；`--exclude-standard` 矛盾 **0**；零位元組 **0**；尾端空白僅 `CA.exe.c` 2 行（刻意保留）。
- **anchor 覆核**：548 處 SHA 機械替換後，36 md 檔以 GitHub 相容 slugger 全量檢查——**0 斷鏈**（初驗之 2 筆「斷鏈」為自製 slugger 之 `_` 處理差異造成，非文件缺陷）；相對路徑連結 **0** 真斷鏈。
- **33 個官方二進位 SHA-256 重驗**：39 筆記載值重算 → **37 一致**；**2 處重蓋記載值**（`README.md` → `29c6a3b…`、`FINAL_AUDIT_REPORT.md` → `ddefd9e3…`；兩檔於 `#174`／`#175` 有編輯，記載值早於現值）——**官方資產 0 位元變更**；記載值已同步至 `TRACKED_ASSETS.md` §C（新增 §I 註記）。
- **byte-identity**：`git diff 823c161..HEAD -- server/src server/tests server/bun.lock server/package.json CA.exe Fx.idx .github`＝**空**——改寫與文件替換未觸碰任何程式碼、測試、依賴或官方資產。
- **驗證（全新實跑；docs-only）**：`bun run typecheck` 0 錯誤；`bun test` **850 pass／2,339,686 expects／15 檔**。tracked **144** 不變。
- **未變更／侷限**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；Dependabot 未觸發；`master` 仍含改寫前 `bd30d9b`（未指示，不擅自改寫）；GitHub 仍快取改寫前 SHA 連結；private vulnerability reporting 未啟用（`403`，需您於 Settings 啟用）；LICENSE 維持無。

### F-26. `#177` 第二十七輪（2026-12-14）— 歷史 metadata 最終稽核＋GitHub 安全姿態唯讀盤點

- **全歷史 metadata 掃描（全綠）**：`git log --format=%B` 全文與作者／提交者身分兩管道——**個 Gmail 位址 0 命中**；5 處描述性 `Gmail` 字樣、**@gmail.com 位址 0 命中**（`7034945f…`（#171）×2 行；`0b635b6`（#175）×1 行；`4df590f`（#177 主 commit 自身敘述）×2 行——提交 #177 後計數自 3→5，因該 commit 訊息本身即紀錄此發現）；無位址；身分 census 全為 GitHub noreply 或 `arena-agent@localhost`。
- **`master` 分歧定量（關鍵發現）**：merge-base(HEAD, master)＝`f31c03f`；arena 領先 **249** commits；**master 獨有 5 commits**（`2e223b4`／`41ba289`／`46bfaf2`／`af379bd`／`bd30d9b`），其內容皆已以改寫形式併入 arena（`2679cc93` merge 帶入改寫後的 master 線；`ca2ce29` 基底 SHA 不變）。**master 分支本身仍公開含個 Gmail 於 4 個 commit 之 author 欄**：`2e223b4`（#1）、`41ba289`（#2）、`46bfaf2`（#3）、`bd30d9b`（#5）（`af379bd` 為 chuicb noreply）——全倉庫級清除需以相同 mailmap 改寫 master 並 force push（**需您明確指示**；影響：master 全歷史重雜湊、GitHub 快取殘留、arena 與 master 的 merge-base 已是 `f31c03f`）。
- **GitHub repo 安全姿態（唯讀，未改任何設定）**：`dependabot/alerts` → **disabled**（"Dependabot alerts are disabled for this repository"；需您於 Settings → Code security 啟用或以 admin token 啟用）；`vulnerability-alerts` → 403（admin 權限需求）；default branch＝`master`、issues 啟用、public；**community profile health＝0%**（master 分支無 README／SECURITY.md／CONTRIBUTING／issue templates；且含 `fix_docs.ts`／`fix_externalConfig.ts`／`fix_game.ts` 一次性修正腳本）——arena 分支具備 README／SECURITY.md，**將 arena 併入 master 即可使預設分支補齊**（本 session 不動 master；需您裁決）。
- **供應鏈（重跑全綠）**：`bun audit` **exit 0、0 vulnerabilities**（28 packages）；`bun install --frozen-lockfile` 無漂移（8 installs／29 packages）；`git check-attr text eol -- SECURITY.md`→`text=set`、`eol=lf` ✓。
- **驗證**：docs-only；`bun test` **850 pass／2,339,686 expects／15 檔**（與 `#176` 一致）；src／tests／lockfile／官方資產零變更；tracked **144** 不變。
- **未變更／需您裁決**：`master` 不動；Dependabot alerts 未啟用；PVR 未啟用（403）；LICENSE 不加（您裁決）；GitHub 快取舊 SHA 仍存在；本地備份分支 `backup/pre-mailmap-823c161` 仍含改寫前位址（可自行刪除）。

### F-27. `#177` 精度修正與補充盤點（2026-12-14；同日收口）

- **`#177` 條目數字勘誤（本檔 F-26 與 MAINTENANCE_LOG 同步修正）**：原文稱「3 處描述性 `Gmail` 字樣／246 commits（`%B` 掃描）」——**修正為 5 處／250 commits（`4b6b7fb` 實測）**。原因：逐 commit 實測（`git show -s --format=%B <c> | grep -ic gmail`）後，`7034945f…`×2、`0b635b6`×1、**`4df590f`（`#177` 主 commit 自身）×2**——提交 `#177` 後計數自 3→5（該 commit 訊息即紀錄此發現）；`@gmail.com` 位址全歷史＝**0**、`kaokaocc` 字串＝**0**。原「246」為改寫 commit 數之口語殘留，250（`4b6b7fb` 全歷史）為實測值。
- **機密／憑證再掃（全綠）**：`git grep -nI` 模式——`BEGIN (RSA|EC|OPENSSH|DSA|PGP|PRIVATE) KEY`→ 0 真憑證（命中全為歷史稽核文件**引述掃描樣式本身**與測試夾具 `smoke-secret-tok`／`wrong-token`／`s3cr3t-p39-metrics-tok!`／`phase123-metrics-token!`）；`gh[pousr]_…`／`AKIA[0-9A-Z]{16}`／`xox[baprs]-`／`github_pat_` → **0**；URL `user:pass@host` → **0**；高熵賦值（`api_key|secret|password|token := "…[16+]"`）→ 僅 `server/src/config.ts` 讀 env／`BNB_METRICS_TOKEN` 插值與上述測試夾具；`server/.env.example` 唯 `.env*` 入庫（官方範本，dev 預設且檔頭明示勿上公網）；`server/Dockerfile` 生產基線（`BNB_MIN_PASSWORD_LEN=8`、Argon2id 19456/2、`BNB_AUTO_REGISTER=false` 等）；`docker-compose.yml` 僅 `${BNB_METRICS_TOKEN:-}` 插值。**現行樹 0 真憑證**。
- **CI／供應鏈靜態覆核（全綠，未變更）**：`.github/workflows/ci.yml`——`permissions: contents: read`（最小權限）、checkout 釘 `11d5960…`（`actions/checkout@v4`）、setup-bun 釘 `0c5077e…`（`oven-sh/setup-bun@v2`）、`bun-version: 1.4.5`、`bun install --frozen-lockfile`→`bun audit`→`tsc --noEmit`→`bun test`；`persist-credentials: false`；concurrency 取消重複跑。`.github/dependabot.yml`——僅 `github-actions` ecosystem、weekly、`open-pull-requests-limit: 5`、不 auto-merge（僅 github-actions 釘 SHA 更新，bun 樹由 CI `bun audit` 把關）。**注意**：dependabot.yml 從未被觸發過；且 repo 層 Dependabot alerts 為 disabled（`#177`／`F-26` 已載明）。
- **清潔度／完整性補掃（全綠）**：編輯器殘留（`*~`／`.swp`／`.bak`／`.orig`／`.tmp`／`.rej`／`.DS_Store`／`Thumbs.db`）→ **0**；非 ASCII 檔名 → **0**；`git ls-files -s` mode `120000`（symlink）→ **0**；含 bidi／format 控制字元（`U+202A–202E`／`U+2066–2069`／`U+200B`／`U+200E/F`／BOM `U+FEFF`／`U+2028/29`）之 tracked 文字檔 → **0**（Python 逐檔 UTF-8 解碼掃描，33 二進位豁免）；絕對路徑 `/home/user|`/Users/` → 僅 2 處文件**引述掃描本身**（假陽性）；`TODO|FIXME|XXX|HACK`（src＋tests）→ **0**；`as any`（src）→ **0**；tracked 文字檔缺尾端換行 → **0**（`#173` 已掃）。
- **錯誤紀錄**：本輪曾誤植外文詞彙「সন্দেহ」於 F-26 一處，已同輪修正。**歷史 doc 數字漂移（246 vs 250）即屬同類「記載與實測脫節」**——今後引用計數一律以實跑為準。
- **官方資產不變**：本輪零 src／零 test／零二進位變更；tracked **144** 不變；`git status` 乾淨。

### F-28. `#177` 第五段（2026-12-14）— GitHub 端唯讀盤點＋全歷史機密重掃

- **GitHub 唯讀盤點**：repo meta＝description 空、`repositoryTopics` null、license none（維持您裁決「不加 LICENSE」）、**非 fork**、public、issues／**wiki／projects** 皆 enabled——**wiki 於公開 repo 之攻擊面**（公共 wiki 任何登入帳號可編輯），**本 session 未動設定，建議您於 Settings 關閉 wiki／projects（如未使用）**。0 個 release；issues 0；open PR 0；歷史 PR 5 筆（`#1`／`#2`／`#3`／`#5` merged=2026-12-09、`#4` CLOSED 未 merge——對應工作以 `af379bd` 落地）；作者皆＝`chuicb`；**分支保護（branch protection）查詢 403**（`Resource not accessible by integration`）——**狀態未知**，無法確認 required reviews／防強推設定。
- **全歷史機密重掃（`git rev-list --all` × `git grep -I`，2026-12-14 實跑，~62 s）**：模式 `BEGIN (RSA|EC|OPENSSH|DSA|PGP)? PRIVATE KEY`／`ghp_…{20+}`／`github_pat_…{20+}`／`AKIA[0-9A-Z]{16}`／`xox[baprs]-…`／`sk_live_…`／`kaokaocc`——命中 **2750** 處，**全數位於 11 個文件**（`docs/inventory/G_PHASE178_CHANGES.md` 609／`MAINTENANCE_LOG.md` 471／`docs/EXHAUSTIVE_INVENTORY.md` 468／`server/README.md` 312／`docs/audit/SERVER_AUDIT_REVALIDATION.md` 203／`docs/audit/FINAL_AUDIT_REPORT_STAMPS.md` 203／`docs/SERVER_AUDIT.md` 182／`FINAL_AUDIT_REPORT.md` 164／`F_CONCERNS_RESOLVED.md` 48／`docs/AUDIT_LOG.md` 48／`README.md` 42）——皆為稽核文件**引述掃描樣式本身**；**src／tests／CI／config 側 0 命中**；`kaokaocc` 全歷史 **0 命中**。
- **tracked 隱藏檔清點**：`.editorconfig`／`.gitattributes`／`.github/dependabot.yml`／`.github/workflows/ci.yml`／`.gitignore`／`server/.dockerignore`／`server/.env.example`——僅預期檔 7 個；**資料庫／WAL／log 檔 0**；mode 非 `100644` **0**；markdown 表格 pipe 審計（edited docs，剝 inline code）**0 偏差**。
- **官方資產不變**：本輪零 src／零 test／零二進位變更；tracked **144** 不變。
- **需您裁決**：wiki／projects enable 與否；branch protection 是否已設（403，未知）；其餘同 `F-26`（master 改寫／併入、PVR、Dependabot alerts、刪除備份分支）。

### F-29. `#177` 第六段（2026-12-14）— owner 裁決落文：community health 文件＋備份刪除

- **裁決彙總（2026-12-14 您明示）**：① **`master` 完全不動**——不改寫、不併入；4 個含個 Gmail commit（`2e223b4`／`41ba289`／`46bfaf2`／`bd30d9b`）保持原樣；② 備份分支 `backup/pre-mailmap-823c161`（尖端 `823c161`，僅本地、遠端從無）**已刪除**；`/tmp/sha-map.txt`／`/tmp/mailmap.txt`（含個 Gmail 之 SHA 對照／mailmap 表）**已刪除**；③ LICENSE 維持**不加**；④ community health 文件採**最優自定**：僅工程事實類；**不含政策文本**（CODE_OF_CONDUCT／LICENSE 不代為採用）；⑤ Settings（PVR／Dependabot alerts／wiki／projects／branch protection）session token 無 admin 權限（403／disabled），**不動**，最優可行動作＝如實記載＋owner checklist；⑥ 全部變更僅於 `arena/4d7fcb9c-bnb-tw-34`。
- **新增文件（4 檔，+6,267 B）**：`CONTRIBUTING.md`（3,554 B；工程事實：Bun 1.4.5、`bun install --frozen-lockfile`／`typecheck`／`test`／`audit`／`check-config`、PR 鐵律、env 一致性四處、`server/src` 禁 `as any`、維護者裁決事項）、`.github/PULL_REQUEST_TEMPLATE.md`（1,378 B；資產零變更／docs 現行值同步／CI 全綠／env 四處同步檢查表）、`.github/ISSUE_TEMPLATE/bug_report.md`（848 B；含「安全性漏洞不放此表單，改走 SECURITY.md」警示、附環境欄位）、`.github/ISSUE_TEMPLATE/feature_request.md`（487 B；情境／方案／相容性影響）。markdown 全檔 LF 結尾、無 BOM／CR；相對連結（`../../SECURITY.md`）經 anchor 複掃驗證存在。
- **tracked：144→148**；官方資產／src／tests／lockfile **零變更**；README／`server/README.md`／SUMMARY（+第六段列）／TRACKED_ASSETS（新增 §K）／EXHAUSTIVE_INVENTORY（近況指針＋2 處 144→148）同輪同步。
- **設計依據（why these four, not more）**：community profile 所需之 CONTRIBUTING／issue templates／PR template 全為**可檢驗的工程事實**，採用風險趨近於零；**CODE_OF_CONDUCT 屬行為政策**（含檢舉通道與執法承諾），**LICENSE 屬授權宣告**——皆由維護者一人裁決、非工程文件，故**不代為採用**；merge 至 master 之權同樣保留給您。wiki／projects 攻擊面與 branch protection 未知狀態維持已記載（需 Settings admin）。
- **注意**：本輪刪除之備份分支為改寫前歷史之唯一本地留存（`#175` 至 `#177` 期間用以驗證 `823c161→7b5772e` tree 等價性）；其刪除由您明示授權，且遠端從未存在該分支。GitHub 端叢集快取／舊 SHA 仍不可移除（不變）。

### F-30. `#177` 第七段（2026-12-14）— 入庫後收尾覆驗＋`/tmp` 工作階段產物清理

- **遠端存在性（arena 分支，`b553233` 後）**：`CONTRIBUTING.md`（3,554 B）／`PULL_REQUEST_TEMPLATE.md`（1,378 B）／`ISSUE_TEMPLATE/bug_report.md`（848 B）／`feature_request.md`（487 B）——contents API  sizes 與本地逐位一致。
- **屬性複核**：`git check-attr text eol` 4 新檔皆 `text=set`、`eol=lf`；全庫 `git ls-files --eol`＝`i/lf` **115**＋`i/-text` **33**＝**148**✓；`git ls-files -s` **148×100644** ✓。
- **YAML 實跑解析**（pyyaml，`/tmp` 臨時安裝後即刪）：`ci.yml`（top keys `name`／`on`／`permissions`／`concurrency`／`jobs`；`on`→`True` 屬 YAML 1.1 慣例，GitHub Actions 以字串鍵解析，非缺陷）、`dependabot.yml`、2 個 issue template frontmatter（labels `bug`／`enhancement`、name/about 解析正確）——全數通過。
- **anchor 複掃（新檔入庫後）**：40 md／403 候選連結／**0 斷鏈** ✓。
- **community profile（default branch＝`master`）**：health **0%** 不變（master 未動——您裁決「只動 arena」；arena 側已齊備 README／SECURITY／CONTRIBUTING／PR template／issue templates，併入 master 後即達標）。
- **`gh api repos/.../issues/templates` → 404**（該 REST 端點不存在；記此避免誤用；以 contents API 逐檔驗證為準）。
- **`/tmp` 工作階段產物清理**（本輪執行；裁決之延伸類項）：刪除 `pre-repair-README.md`／`origin-README.md`（**各含個 Gmail 2 次**，改寫前 README 快照）、`pre-rewrite-log.txt`（改寫前 SHA/subject dump，同 `/tmp/sha-map.txt` 之類）、`dangling_1113b586.md`（本輪提取之懸垂 blob 檢視副本）、`ws_sha.txt`、`/tmp/rewrite`（340 MB；改寫後 clone，實測 **0** 個人 Gmail、身分全 noreply；與遠端 arena 完全冗餘）——/tmp 餘 **22 MB**。保留：`filterrepo/`（工具本體，如您日後指示改寫 master 備用）、`pre-repair-TRACKED_ASSETS.md` 及 `eol*.txt`／`all-paths.txt`／`d1205.txt`（清單類，無個人資料）、`bnb-noassets-*`（出處不明，未刪）、`arena-*`／`node-compile-cache`／`systemd-private-*`（平台所屬，未動）。
- **tracked 148**；`git status` 乾淨；官方資產／src／tests／lockfile 零變更。

### F-31. `#177` 第八段（2026-12-14）— 公開面盤點＋fresh-clone 終驗（HEAD `31a6bdd`）

- **遠端分支／HEAD**：`refs/heads/arena/4d7fcb9c-bnb-tw-34`＝`31a6bdd…`＝本地 HEAD ✓；`master`＝`bd30d9b…`（未動）；`origin/HEAD`→master。arena 領先 master **264** commits（自 `#177` 當時 249 起算＋15 個本輪 commit）。PR refs `refs/pull/1..5/head`＝`e19e4fc`／`b62f818`／`fb7e26d`／`af379bd`／`d323de6`——**作者經 API 驗證全為 `364932275+chuicb@users.noreply.github.com`**（PR refs 非個人 Gmail）；其中 `e19e4fc`／`b62f818`／`fb7e26d`／`d323de6` 本地不存在（僅 GitHub PR 紀錄；無法也不需刪除）。
- **wiki**：`git ls-remote https://github.com/chuicb/BnB_TW_34.wiki.git` → **Repository not found**——**wiki 無任何已發佈頁面**（公共 wiki 攻擊面實際為空；wiki 啟用旗標仍需您於 Settings 關閉與否裁決）。
- **projects**：REST `repos/…/projects` → **404**（classic projects 不存在／未啟用；無內容可盤）。
- **actions/permissions、webhooks、deploy keys**：全 **403**（admin 權限需求，未知；未動）。
- **annotations API**：`/actions/runs/{id}/annotations` → **404**（端點路徑不符；僅記錄——CI 全綠不受影響；已知唯一 annotation 為 runner Node 20→24 提升提示，非錯誤）。
- **fresh-clone 終驗（HTTPS，`--single-branch` @ `31a6bdd`）**：`git fsck` **0 dangling**；tracked **148**；4 個 community health 檔齊 ✓ → `bun install --frozen-lockfile`（8 packages，無漂移）→ `tsc --noEmit` **0 錯誤** → `bun test` **850 pass／2,339,686 expects／15 檔**（157.1 s）→ clone 驗後已刪。**與 `#177` 第四段同方法於現行 HEAD 重跑，全綠**。
- **本地 refs**：僅 `arena/*` 與 `master`（＋`origin/HEAD`）；無其他分支。`git fsck` exit 0（2 個已記錄良性 dangling blob 不變）。
- **結論**：arena 分支之公開面（remote branches、PR refs、wiki、projects、keys）已盤點完畢；無任何個人 Gmail 暴露面新增；個人資料風險僅存在於 **`master` 4 個 commit**（您裁決不動）與 GitHub 快取（不可移除）——已全數如實記載。

### F-32. `#177` 第九段（2026-12-14）— 四類竭盡再盤點之源碼深掃＋`.gitignore` 缺口修補

- **未知／缺失（已補實）**：`.gitignore` 缺三類規則——① `.env.*`（原僅有 `server/.env`，`server/.env.production`／`server/.env.local` 等皆**未被忽略**，有誤 commit 真密鑰風險）；② `server/data/*.db-journal`（SQLite 回滾日誌；`-wal`／`-shm` 原已覆蓋）；③ `*.pem`／`*.key`／`*.p12`／`*.pfx`（本地 TLS 材料）。**已修補**；`.env.example` 以 `!.env.example` 例外保留追蹤（`check-ignore` 實跑：`server/.env.example`／`.env.example` 皆未被忽略、`git ls-files -i -c --exclude-standard` **0**）；tracked **148** 不變；`.gitignore` 記載 SHA-256 已於 §C 重蓋（`1d30a667…` ← `b629567a…`）；`.gitattributes` 未動。
- **有疑慮（全綠）**：Prometheus 指標標籤——唯一 label＝`service`（login/channel/shop/square 四個**固定值**），**無 user-controlled label**（無 IP／username／path labels）→ 無 cardinality bomb ✓；`/metrics` 僅經 Bearer token＋常數時間比較＋`no-store`//`nosniff`（`#172` 已驗）✓。
- **有疑慮（全綠）**：`setInterval` ×8（`server.ts` 6、`udp.ts` 2）——伺服模式事件迴圈刻意常駐，`SIGTERM/SIGINT` 走 `gracefulStop`→`process.exit(0)`，不懸置 ✓；`unhandledRejection` handler（`index.ts:125`）記錄並計數 ✓。
- **硬編碼（全綠）**：`Buffer.allocUnsafe` **0**；`Math.random`（src）**0**（CSPRNG＝`crypto.getRandomValues`/`randomBytes` ×2）；SQL 字串插值僅 `adminCli stats` 1 處，上有 `^[A-Za-z_][A-Za-z0-9_]*$` 識別碼閘（RangeError 拒絕）＋註解 ✓；loose `==` 命中**全為註解／base64**；`parseInt` 皆帶 radix 16 ✓；`JSON.parse` 僅 2 處且皆 try/catch 包裹 ✓；`process.env` 於 src 外 `config.ts` 僅 4 處（`udp.ts` log format、`adminCli`×2 config path、`smokeProbe` env 參數）且全有註解 ✓；`err.message` 送上 wire **0**；log 呼叫中 PII 關鍵字 **0**；測試 `.only/.skip/fit/xit` **0**。
- **缺失未實作（盤點裁定）**：頂層 `new Map/Set` 約 70 處全數枚舉——auth-token／rate-limit／UDP probe／UDP relay／孤兒房間等**皆有 orphan reaper 掃除**（`BNB_ORPHAN_REAP_INTERVAL_MS`，預設 15s，`gapless` 測試守衛）；`externalConfig.ts` validation maps 為常數表；`adminCli` 為一次性 CLI。本輪**無新未實作項**；world.ts 之 session/room/match 狀態機由 e2e 847+ 案例與 `gracefulStop` 路徑覆蓋，不宣稱全部 Map 逐一經本輪通讀（誠實界限）。
- **錯誤紀錄**：無。Markdown anchor／LF／BOM 複掃全綠（見 MAINTENANCE_LOG 第九段）。
