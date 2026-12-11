# 全量盤點：未知／有疑慮／硬編碼／缺失未實作清單（Phase 178，2026-12-10，本輪續：FK pragma 修復＋config 對稱覆核）

本文件為 2026-12-10 針對整個 `BnB_TW_34` 原始碼與文件的**竭盡式盤點**結果。方法：

1. 靜態掃描 `server/src`（37 個 TS 檔、35,901 行，含本輪 `router.ts` 註解＋5 行與 `database.ts` foreign_keys pragma＋6 行及 chmod 0600（開檔＋啟動寫入後雙次收斂）＋緊湊實作）：TODO/FIXME/HACK/placeholder/stub/`as any`/`@ts-ignore`/`eslint-disable`/`console.log`/重複旗標——全部有明確結論（見 §H）。
2. **opcode 雙向覆蓋驗證**：`docs/packets/03..06` 抽出的 C→S（235）= `router.ts` 的 `case` 標籤（235），逐 opcode 相等；S→C 發送 opcode（`withOpcode(N)` 唯一字面值 189，含 smokeProbe 之 `withOpcode(0, 2)` C→S 探針；另 11 個變數 opcode 呼叫點 `login.ts` syncTable `192/2/1/51`、`social.ts` `301/302`、`square.ts` `344/345`、`session.ts` sendEmpty `48/70/316`；S→C 實送 **199**）逐一對照文件無缺漏。
3. **所有靜默分支逐一回到 `CA.exe.c` 反編譯碼覆核**（`sub_…` 函式體、RTTI、設計意圖）。
4. 所有文件表格 pipe 審計：0 偏差。

> 約定：**「已修正」**= 本次變更已套用並重驗；**「已文件化」**= 刻意如此、文件內有完整理由、非缺陷；**「刻意限制」**= 因無外部資源／隱私／反作弊／範圍理由而刻意不做，文件內有理由；**「環境限制」**= 沙箱無法驗證，已明確標示且未虛報。

---

## 統計總覽

| 類別 | 數量 | 說明 |
|---|---:|---|
| TS 原始檔 / 行數 | 37 / 35,901 | `find server/src -name '*.ts'` |
| C→S opcode（文件=路由） | **235 = 235** | 含 `CS 119` 未使用說明；234 活躍 |
| S→C 文件口徑對帳 | 331（逐 opcode 文件）+ 1（op-0 Connect）= **332**；`1..381 = 331 + 50` | 54 空號中 4 條（`35/36/37/197`）為文件化相容 ack（伺服器送出，計入 331）；餘 50 條為 `00_INDEX` 未使用空號（零客戶端 dispatch）；`1..381` 全數覆蓋無遺漏 |
| S→C opcode 已發送 | **199**（`withOpcode(N)` 唯一字面值 189，含 `tools/smokeProbe.ts` 之 `withOpcode(0, 2)` C→S 探針；加 11 個變數 opcode 呼叫點：`login.ts` syncTable `192/2/1/51`、`social.ts` `301/302`、`square.ts` `344/345`、`session.ts` sendEmpty `48/70/316`） | 199/199 皆有文件列；缺漏 0 |
| S→C 文件列但刻意不發送 | **132** | 見 §B |
| 靜默 NO-OP 之 C→S case | 33 | 見 §A，全部有註解與文件理由 |
| 文件修正（本次） | 24 處（§G #1–17、#21–22）＋#36–38（e2e 行數、adminCli 44、S→C 332 口徑、sub_/env 複驗註記、09 §3 對齊） | §G #18–20 為碼移除（死代碼），#23–35、#37 為驗證/打包/測試/逆向重建 |
| 二進位重驗（本次） | 13 項（F-1 ~ F-13） | 見 §F |
| Markdown 表格偏差 | **0** | repo-wide pipe 審計 |
| `as any` / `@ts-ignore` / TODO | **0** | src 與 tests 全文 |
| 寫死的憑證/金鑰/密碼 | **0** | 全文掃描 |

---

## A. 靜默 NO-OP 之 C→S opcode（33 個）— 全部有文件或註解理由

| Opcode | 原因（已驗證） | 文件位置 |
|---|---|---|
| `C→S 7, 11, 32, 33, 39, 45, 46` | 遙測／FPS／NAT／crash／硬體規格／多密碼對話框相容；不落盤、不撤銷 Token | `router.ts` 註解、`SERVER_AUDIT #7`、Phase 166 #189 |
| `C→S 8` | Crash Dump 上傳（`sub_65941E/sub_65879D`）；僅丟棄診斷位元組，不撤銷轉服 Token | `SERVER_AUDIT #1`、`docs/03 §8` |
| `C→S 119` | TW v34 無送出點（`sub_4FD63F`-adjacent 保留） | `docs/03 §119`、`router.ts` |
| `C→S 136, 137, 148, 149, 150` | FPS／NAT／UDP peer 超時／水球同步錯誤／UDP peer 斷線遙測 | `docs/03 §136..§150`、`router.ts` |
| `C→S 142, 144` | 客戶端背包數量同步／具名道具觸發；伺服器無需回應 | `docs/03 §142/§144`、`router.ts` |
| `C→S 157` | **客戶端防卡死回報**（見 §F-1）；位置客戶端權威、無需對帳 | `docs/03 §157`（本次重寫）、`router.ts`、`SERVER_AUDIT #7` |
| `C→S 158` | 請求中途加入全場快照（`HasFlag(56)`，TW=停用） | `docs/03 §158`、`router.ts` |
| `C→S 264, 312, 358, 359, 363, 365, 378, 384, 385, 386, 387, 394` | 非 TW／停用旗標／KR／CN 專用（`HasFlag(14/25)`、`IsNation(1)` KR、`CLoginStageChina` E-Card 2FA） | `router.ts` 群組註解、`SERVER_AUDIT #7` |
| `C→S 297, 304` | `297`= 大廳進入請求（`sub_4E2C22`，空 payload）；`304`= **`IsNation(1)` KR 專用**（`sub_4EF2D0` L212387，TW 不送出）；皆**勿回 `S→C 224`** | `docs/04 §297/§304`、`router.ts` |
| `C→S 324` | 離開玩家市集（`CUserMarketStage::sub_5DEE00` `L422647`）：客戶端本地退出 stage 後僅通知伺服器，CA.exe 不期待任何 `S→C` 回覆；私服僅將 `channel`＋非房間之 session `stage` 重設為 `lobby`，不送任何封包 | `router.ts case 324` 註解（2026-12-10 覆核補記）、`docs/07 §324` |
| `router` `default:` | 未識別 opcode 僅寫 debug log（`packet.unhandled`），不影響連線 | `router.ts default` |

S→C 側對應無處理（TW v34 客戶端本身丟棄）：

- `S→C 152`：`CGameStage::sub_524A9A` → `sub_518A17` 依元件 `vt[+100] == 152` 派送；TW v34 **無任何元件 id==152** → 恆靜默丟棄（`docs/06` op-152 列、`FINAL_AUDIT_REPORT`）。
- `S→C 186`：經 `dword_8D8EC4` 註冊表 → Timebomb `+12` base subobject vt[+12] `sub_542657`；僅 Timebomb `CTimebombServer` 處理；一般 stage complete-object vftable 不經 `vt[+36]`（`docs/06 §4.2`）。

---

## B. 文件有列、伺服器刻意不發送之 S→C opcode（132 個）

`00_INDEX` 已列 54 個**無客戶端 dispatch 空號**（`3, 8, 29, 32, 34..38, 46, 49, 52, 54, 62..63, 68, 71, 75, 77, 92..93, 95..99, 101..102, 134, 146, 150, 165..166, 175, 195, 197, 209..210, 216..219, 223, 225, 236, 247, 265, 271, 307..308, 321, 329, 360, 370`）。其中 **4 條（`35/36/37/197`）伺服器實際會送出相容 no-op ack**（文件化為「伺服器送、客戶端忽略」，`emitted ∩ unused-54 = {35,36,37,197}`）**且計入 331 逐 opcode 文件與 199 實送**；餘 **50 條**文件未逐列規格、伺服器亦不送（零客戶端 dispatch），不計入 331／132。`132 = 331（逐 opcode 文件）− 199（伺服器實送）`；132 個刻意不送（皆有文件列＋客戶端 dispatch 或 compat 註記，伺服器無對應真實狀態）：

- TW=停用旗標或 KR/CN 專用（如 `28, 264, 274..277, 365, 366, 370..380, 385..391` 族）
- 僅客戶端本地邏輯、伺服器無對應真實狀態（如 `26, 27, 136` 文件已修；`259, 262, 322..326, 335..338, 349, 354..364, 368..369, 371..381` 族 — 公會/拍賣/廣場進階或 CN 限定流程）
- 交易/金流/官方 SSO 依賴項（`202` 僅於明確 `C→S 281` 時送零值 billing probe，見 §C-2）
- **驗證結果**：已發送 199 個 S→C opcode 與文件零遺漏（`emitted − documented = ∅`）；刻意不發送者皆非缺陷，恢復前須先核對對應 client flag / `IsNation`（`SERVER_AUDIT #4/#7`、`00_INDEX`）。

---

## C. 缺失／未實作功能（外部限制或刻意決定，非遺漏）

| # | 項目 | 理由／處置 | 文件位置 |
|---|---|---|---|
| 1 | 官方 Beanfun/SSO 登入 | 無 Gamania 金鑰；`BNB_ALLOW_BEANFUN_AUTO_LOGIN` 本機預設 `true`、Docker 預設 `false` | `SERVER_AUDIT #5`、README env 表 |
| 2 | 真實金流（`C→S 281 → S→C 202`） | 僅零值 billing probe；`BNB_CHARGE_URL` 只宣告 URL；無法虛構付款成功 | `SERVER_AUDIT #4`、README |
| 3 | Mode 2（Bula）分數 `sub_531842`／`sub_53303E`／`sub_533470`／`sub_532B40`／`sub_530C10` | **已完整逆向重建（2026-12-10）**：per-slot 加權顯示分數（`this[292+slot] += tileCnt × scorePerTile`）與 CAreaIndicator 出局旗標均為純本地渲染、無封包/勝負分支；伺服器 `room.bulaTiles` per-team 統計與客戶端 `this[54+team]` **精確等價**（靜態牆常駐拒絕染色、中立格不計入）；timeout 嚴格領先比較 ≡ client leader 選舉；平手 → draw。無需程式碼變更 | `SERVER_AUDIT #23`、`docs/03 §140` |
| 4 | 權威競速／地面驗證（`C→S 129` 夾點迴圈） | 刻意不採信客戶端計數（顯示用 HUD 值）；不發放進度、不製造移動 | `game.ts handleRaceCheckpoint` 註解 |
| 5 | 防卡死對帳引擎（`C→S 157`） | 位置客戶端權威；§F-1 已二進位重驗後確認無需實作 | `docs/03 §157` |
| 6 | Crash dump 收集服務 | 隱私與容量政策；僅丟棄、不落盤、不撤銷 Token | `SERVER_AUDIT #7`、`docs/03 §8` |
| 7 | 反作弊驗證（`sub_438F32` 混淆計數器、`HasFlag(56)` mid-game 快照） | 無官方反作弊服務；伺服器不實作 | `SERVER_AUDIT #7` |
| 8 | 官方歷史營運資料（570 地圖／商品／任務／獎池／經濟） | `catalogs.ts` 為重建/示範；`extraMaps` 等可外部 JSON 覆蓋；非官方原版 | `SERVER_AUDIT #8`、`README` |
| 9 | 跨區功能（KR/CN 專用 opcode） | TW v34 客戶端不送出；恢復前須核對 flag | `SERVER_AUDIT #7`、`01 §1` |
| 10 | 實機（Windows + CA.exe）端對端驗證 | 沙箱無 Windows 客戶端；僅 binary 逆向＋協定級 E2E | `FINAL_AUDIT_REPORT` §4 |
| 11 | GM 指令（`C→S 325`） | 防特權提升；刻意忽略 | `FINAL_AUDIT_REPORT` |
| 12 | P2P NAT 穿透模擬 | 伺服器為 Relay 中繼，不模擬穿刺；`udp.ts` 逐帧對照 `docs/08` | `docs/08`、`src/net/udp.ts` |
| 13 | Timebomb 元件路徑（`S→C 186` 成分鏈、op `152`） | TW v34 元件 id 152 不存在；`sub_542630` 不可達；Timebomb 走旗標註冊表 | `docs/06 §4.2`、`op-152` 列 |
| 14 | 官方 570 地圖完整渲染驗證 | 未在本次作業中重做（pack/表結構前置已驗證） | `docs/10` |

---

## D. 硬編碼值盤點 — 全部為精確二進位邊界或文件化常數

| 類別 | 例子 | 依據 |
|---|---|---|
| 客戶端記憶體邊界 | `116`（`CItemResourceMan` 槽位上限，`itemId >= 116` 拒收）、`1024`（頻道表）、`209`（`MAX_SQUARE_PLAYER_SLOTS`）、`0xFF`（未裝備標記，`L459386`）、`1..249`（boxId） | `FINAL_AUDIT_REPORT` §1 |
| Wire sentinel | `9999`（`S→C 147` 保留原位 `sub_51F086`）、`0xFFFF`（取消/關閉 UI、socket 斷線旗標）、`0xFF`（`0xFF`=自救/無 rescuer） | `game.ts:837` 註解對照 `CA.exe.c L254059`、`docs/03 §3/§5` |
| 位置/房間邊界 | TW v34 對戰圖 `15×13`（`TW_V34_BATTLE_MAP_WIDTH/HEIGHT`，569 張庫存圖）、道具盤 `51×51`、`MAX_DROPPED_ITEMS_PER_ROUND=256`、`MAX_DROPPED_ITEMS_PER_PACKET=32`、房間槽 `<8` | `game.ts` 註解、`docs/03 §132` |
| 防卡死計時 | `0x2710` ms（10 s）、連續 12 次（`0xC`）判定 | `docs/03 §157`（本次二進位重驗） |
| 經濟 fallback | `uncatalogedExtendPrice/Days/uncatalogedSellLucci` — 文件化 fallback，可由 `economy.*` 覆蓋 | `config.ts`、`externalConfig.ts`、`shop.ts`、README |
| 安全佔位 | dummy password hash（anti-timing）— 刻意，Timing attack 防護 | `login.ts` |
| 指標/旗標 | `0xfffe`、`0xC0`、`0x7fffffff` 等 wire/CRC 邊界 | `crypto/*` 對照 `CA.exe.c` |
| 外部限制 | `BNB_METRICS_PORT=-1`（預設停用）、`metricsHost=127.0.0.1`、`/metrics` 非迴圈 + 無 token 時啟動警告 | `config.ts`、README |

掃描結論：`0xff/0xffff/0xffffffff` 等 279 處全數落在上述類別；無無註解 magic number；`console.log` 僅 `index.ts`／`tools/*`／`logger.ts`；`as any`／`@ts-ignore`／TODO 全庫 0。

---

## E. 設定／資料落差與暫存物（不入庫）

| # | 項目 | 處置 |
|---|---|---|
| 1 | `server/config.json`（本機 `publicIp=127.0.0.1`）— 不入庫 | `.gitignore`；`config.example.json` 為範本 |
| 2 | `server/data/multisvr.local.ssd`（25 B） | 本機 `.ssd` 定位檔；`makeMultisvr --write` 可重建 |
| 3 | `server/node_modules/`（本次 `npm install --no-save typescript @types/bun` 產生，僅供 `tsc --noEmit`） | `.gitignore` 已涵蓋；Lockfile 已由 npm 產生並**移至 /tmp 暫存**（非 Bun 工作流） |
| 4 | 根目錄 `fix_*.ts`、`fix_*.patch`、`patch_all_tests.patch`、`test_wrapper*.js`、`run_test_server_cwd*.js`、`tests_backup/` | 歷史工作暫存（untracked）；**已於 #72 依使用者裁定刪除** |
| 5 | `assets/`、`docs/`、`*.md` 交付物 — 依 repo convention 不 commit／不 push | 維持 untracked |
| 6 | `Dockerfile`／`docker-compose.yml`／`.env.example`／`bun.lock` 存在且與 README 一致；Dockerfile 不再依賴未追蹤 `data/multisvr.local.ssd`（build-time 產生）；`.gitignore` 納入 `server/config.json` 與 `server/data/multisvr.local.ssd` | 文件敘述屬實（2026-12-10 強化） |
| 7 | 官方 570 地圖／Fx 資源為二進位資產，僅結構/表驗證，未重做全量渲染 | 環境限制，見 §C-14 |

---

## F. 有疑慮項目（本次逐一回到 `CA.exe.c` 重驗）

### F-1. `C→S 157` — 原文件稱 `u16 mySlot`（未經查證），router 誤標為 FPS/NAT
- 二進位查驗：`sub_50D681`（實體連續 `0xC`=12 次判定卡住、且卡住逾 `0x2710` ms）送 `u16 0, u16 sub_62BECD(dword_8D1814, 0), u16 slotIdx`；`sub_50F769`（立於阻擋磚格逾 `0x2710` ms；`v16={x, y}` 寫入有序集合）送 `u16 1, u16 sub_62BECD(dword_8D1814, 0), u16 slotIdx, u16 count, count × (u16 x, u16 y)`。
- `sub_62BECD(ctx, idx)` = `sub_438F32(ctx + 12*idx + 368)`，`ctx` = `dword_8D1814` = `CFxContext` 單例（`Ctor` 設入，2 個 12-byte 反作弊保護值於 `+368`，三方影子校驗：`P[5] == *this`、`P[6] == *(this+4)`、`u16 checksum`）。**不是 mySlot**。
- `sub_720A60` = `u16/i16` writer（`docs/packets/01 §序列化` 已列）。
- **處置**：`docs/03 §157` 重寫（含 `0x2710`、`0xC`、`count` 來源 `+88` per-slot 結構、`(u16 x, u16 y)` 磚格座標上下界）；`router.ts` 將 `157` 自 telemetry 群組拆出並註解「客戶端權威、無需對帳」；`SERVER_AUDIT #7` 移出 telemetry 列表並記錄 payload。

### F-2. `docs/packets/04 §304` — KR 專用標注缺漏
- 二進位查驗：C→S 304 送出點 `CLobbyStage::sub_4EF2D0`（L212387）於 `sub_655101(1) != 0`（`IsNation(KR)`）時送**空 payload**；TW（Nation=8）不送。router 以 NO-OP 處理（避免偽造 `S→C 224`）。
- **處置**：文件列補 `IsNation(1)` KR 專用註記。

### F-3. `docs/packets/06` 元件 dispatch 表 — AIBattle/Practice/Tutorial 列不完整
- 逐函式重驗 `sub_562BF4`（AIBattle）、`sub_53BCD5`（Practice）、`sub_5748A7`（Tutorial）、`sub_5494BF`（StageClear）、`sub_540F3C`（Survival）、`sub_531A9F`（CBula）、`sub_537D61`（Event2004）、`sub_55E652`（RabbitCatch）：
  - **AIBattle**：`106/139/140/142/143/144/145/174/272/279` → 各自 handler；**`141` 三元件皆無 handler**（`CGameStage` 本體 `sub_518882` 先處理後廣播）。舊列只列 `106/272/279`，已補全。
  - **Practice**：`139/140/142/143/144/147/149/162/174/184`；**`141`/`145` 無 handler**（舊 FINAL_AUDIT_REPORT 誤列 `145`、漏 `143/144`，本次一併修正）。
  - **Tutorial**：`139/140/142/143/144/145/174`；**`141` 無 handler**。
  - 其餘六元件與既有文件完全一致，無誤。
- `LABEL_81` broadcast 語義重驗：`Block[7]=0; sub_5FD97C(dword_9195CC, Block);` → 元件鏈 complete-object `vt[+36]`（slot 9）→ `CSessionStage::sub_4D9538`；**返回值不抑制其他元件**；`148/151/152/154/156/157/159` 與 `161..183`（除 `174/184`）`break` 不廣播；`142..145,149,174,184` 廣播（與 op 列一致）。
- **處置**：`docs/06` 三列重寫；修復 row 206 多餘結尾 pipe（pipe 審計回到 4 欄）；`FINAL_AUDIT_REPORT` Practice 清單更正。

### F-4. `docs/packets/08` L61 — Keep-Alive 列疑似過期
- 二進位查驗 `CUDPPeerManBase::sub_6760F3`：`*(this + 489) = timeGetTime()`，完全一致；文件非過期。
- **處置**：無需變更（確認非缺陷並記錄）。

### F-5. `docs/packets/04 §379/§380` 的 `u16 mySlot`
- 他作：廣場 PK 互動封包（`sub_5EBA2C`/`sub_5EF20B`）；`mySlot/targetSlot` 語義正確。
- **處置**：無需變更。

### F-6. `tests/protocol_inventory.test.ts` 註解 `// 234 active/documented + unused CS 119`
- 與 `235 = 234 active + 1 unused（119）` 一致；測試提取邏輯以本次修改後的 docs 重模擬（Python regex 等價）通過：**documented = cases = 235**。

### F-7. `FINAL_AUDIT_REPORT.md` — Practice dispatch 清單
- 舊列：`139/140/142/145/147/149/162/174/184 …` → 新列：`139/140/142/143/144/147/149/162/174/184（141/145 無 handler）`。已修正。

### F-8. `docs/packets/09` — 「建議目錄結構」與「建議 schema」過期
- 「建議專案目錄結構」列出不存在的 `net/udpProbe.ts`、`net/udpRelay.ts`、`handlers/login/`、`tests/crypto.test.ts`；**已改寫為 2026-12-10 實際配置**（`net/udp.ts`、flat handlers、三個測試檔）。
- 「建議 bun:sqlite 資料表設計」為 MVP 子集草稿；已加註實際 `schema.sql`（18 張表：17 領域表 + `schema_meta`）清單。

### F-9. `docs/00_INDEX` C→S 覆蓋數 `234`（與 router/docs 不一致）
- 實測：docs/03 有 121 標題（31 + 90 = 31 + 89 active + `CS 119` 未使用說明），docs/04 114 列 → **235**（protocol_inventory.test.ts 同向斷言）。
- **處置**：`00_INDEX`、`04_CS_EXTENDED` 引言、`PACKET_PROTOCOL.md` 全改為 235（234 活躍 + `CS 119`；0 缺漏）。

### F-10. `docs/packets/01` §8.1–8.2、op `73`/`152`/`186` 等
- Phase 177 已二進位重結 + RTTI 覆核；本次 spot check（17 stage complete-object vftable `+184`、component `vt[+36]` 清單）與結論一致，無新偏差。

### F-11. 元件 vftable 計數口徑（`14` vs `15`）
- 二進位查驗（`using guessed type` vftable 符號）：complete-object vftable 共 **14 個** = base `CComponent`（`0x80B4AC`）＋ 13 個派生模式元件（`CBonus` `0x80B524`、`CKart` `0x80C5F4`、`CBula` `0x80B5BC`、`CEvent2004` `0x80BF44`、`CRabbitCatch` `0x81020C`、`CSurvival` `0x80CE64`、`CHedgehog` `0x80C1D4`、`CCaptain` `0x80BA7C`、`CTimebomb` 主要 `0x80D3C4`、`CStageClear` `0x80DE64`、`CPractice` `0x80C994`、`CTutorial` `0x8114EC`、`CAIBattle` `0x81056C`）；外加 `CTimebombComponent` `+12` subobject vftable `0x80D3B0`（RTTI COL `offset=12`）→ **15 個元件 vftable**。與 `FINAL_AUDIT_REPORT.md`（「RTTI enumerates all 15 component vftables」）及 `docs/packets/06` op-152 列一致。
- **處置**：`docs/packets/06` 引言「14 個 `CComponent` 模式元件」→「13 個 `CComponent` 模式元件（derived：…；連 base `CComponent` 共 14 個 complete-object vftable，加 `CTimebombComponent` `+12` subobject vftable 共 15 個元件 vftable）」；`docs/packets/00_INDEX.md` 同項計數 `14 → 13`。

### F-12. `docs/packets/09` 與 `docs/00_INDEX` / `PACKET_PROTOCOL.md` 文件計數陳舊
- 實測：`router.ts` 共 `235` 個 `case` 標籤（unique）；`withOpcode(N)` 唯一字面量 `189`；`server/` `BNB_*` **runtime 讀取**共 `51` 項（與 README env 表逐一對應，`src 而 README 缺` = 空）；`externalConfig.ts` `ALLOWED_SERVER_KEYS` = **33** 項（README 與 09 文件原稱 `32`；`metricsToken` 仍僅限環境變數）。
- 注意：`BNB_ANIM_TICK_MS` / `BNB_ITEM_ANIM_TICKS` / `BNB_PLAYER_COLORS` 為 `packSubformats.ts` / `spritePng.ts` 匯出之 **TS 常數**（非環境變數，無需列入 env 表）。
- **處置**：09 文件 `228 case → 235`、`187 withOpcode → 189`、`50 項 BNB_* → 51`、`32 項 → 33 項`；`docs/00_INDEX` 與 `PACKET_PROTOCOL.md` 中 doc-09 描述改為「重寫架構筆記（含 Schema 實際清單與目錄結構）」；09 §3 標題加註「歷史規劃，已全數實作」；09 §4 `schema.sql` 計數註 `17 張表 → 18 張表 = 17 領域表 + schema_meta`。

### F-13. `sub_518A17`（op `152` 元件分派）返回值恆 `false`
- 二進位查驗（`L248675`）：`for (result = v5 != v4; v5 != v4; result = v5 != v4)` — 迴圈結束時 `v5 == v4`（哨兵 `this+3798`），故 `result` 恆為 `false`；遍歷元件鏈 `i[2]` 對每個元件 `vt[+100] == opcode` 相符者呼叫 `vt[+96]`（slot 25 / 24）。
- 呼叫點 `CGameStage::sub_524A9A` `case 152`（`L258413`）**忽略返回值**（`break` 直接返回）；TW v34 無元件 id==152 → `vt[96]` 從不觸發；slot `+96` 亦僅三式有實質函式（皆僅讀 3..4 bytes 且三元件 id 皆非 152）。
- **處置**：op `152` 端對端為徹底 no-op，與文件一致；無需變更。


---

## G. 本次（Phase 178）變更清單

| # | 檔案 | 變更 |
|---|---|---|
| 1 | `server/src/handlers/router.ts` | `157` 拆出 telemetry 群組；補二進位驗證之防卡死註解（行為不變） |
| 2 | `docs/packets/03_CS_GENERAL_AND_GAME.md` | `§157` 全面重寫（防卡死語義、payload、`0x2710`、`0xC`、欄位來源） |
| 3 | `docs/SERVER_AUDIT.md` | `#7` 將 157 移出 telemetry 清單並增列防卡死 payload（pipe 審計 = 4） |
| 4 | `docs/packets/06_SC_LOBBY_ROOM_GAME.md` | AIBattle／Practice／Tutorial 三元件 dispatch 表重寫；修 row 206 pipe |
| 5 | `FINAL_AUDIT_REPORT.md` | Practice dispatch 清單更正 |
| 6 | `docs/packets/04_CS_EXTENDED.md` | `§304` 補 `IsNation(1)` KR 專用；引言 234→235 |
| 7 | `docs/packets/00_INDEX.md` | C→S 覆蓋 234→235 |
| 8 | `PACKET_PROTOCOL.md` | C→S 234→235（0 缺漏） |
| 9 | `docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` | §4 加 schema 實際清單與 `schema_meta`；§5 改寫為實際目錄結構；§3 加「歷史規劃，已全數實作」註記；計數更正 `228→235 case`、`187→189 withOpcode`、`50→51 BNB_*`、`32→33 項白名單`；§4 `17 張表 → 18 張表 = 17 領域表 + `schema_meta`` |
| 10 | `.gitignore` | （未變更）`node_modules/` 已忽略；npm 產物 lockfile 已移至 /tmp |
| 11 | 本文件 | 新增（`docs/EXHAUSTIVE_INVENTORY.md`） |
| 12 | `server/src/handlers/router.ts` | case-157 註解同步 `localUserId` → `sub_62BECD(dword_8D1814, 0)`（反作弊保護值，非使用者 id） |
| 13 | `docs/SERVER_AUDIT.md` | `#7` payload 說明同步為 `sub_62BECD(dword_8D1814, 0)` 措辭（pipe 審計 = 4） |
| 14 | `docs/packets/06_SC_LOBBY_ROOM_GAME.md` | 引言「14 個 `CComponent` 模式元件」→ 13 個 derived + 14 個 complete-object vftable + 15 個元件 vftable（含 `CTimebombComponent` `+12` subobject） |
| 15 | `docs/packets/00_INDEX.md` | 「14 個 `CComponent` 模式元件」→ 13 個；doc-09 項目描述改為實際內容 |
| 16 | `PACKET_PROTOCOL.md` | doc-09 項目描述改為「重寫架構筆記（含 Schema 實際清單與目錄結構）」 |
| 17 | `docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` | §4 `2026-12-10 共 17 張表` → `共 18 張表 = 17 張領域表 + `schema_meta``；§3 heading 加歷史規劃註記（見 #9） |
| 18 | `server/src/data/catalogs.ts` | 移除未使用匯出 `QUEST_MAP`、`MAP_DEF_MAP`、`applyChatFilter`（死代碼；`world.ts` 使用的是 merged `mapDefMap` 與 compiled-regex 路徑） |
| 19 | `server/src/config.ts` | 移除未使用匯出 `NATION_TW` |
| 20 | `server/src/handlers/room.ts` | 移除未使用匯出 `broadcastRoomListDeltaOrFull`（呼叫端皆直接用 `sendRoomListPage`） |
| 21 | `docs/packets/01_TRANSPORT_AND_CRYPTO.md` | §5.3 明確區分：Mode 1/2/3 為 `[lead, pad]` 2-byte 前綴（`wire[1]` 必須忽略）；Mode 0 `Connect` 為 `[lead][u16_BE(L)][P]` 3+L bytes、無 pad |
| 22 | `docs/packets/00_INDEX.md`、`PACKET_PROTOCOL.md`、本文件、`docs/SERVER_AUDIT.md` | S→C 計數全面由 325/324/188/136（抽取法低估）更正為 **332 record（文件口徑：op-0 `Connect`＋331 逐 opcode 文件）／331 逐 opcode 文件／199 實送／132 文件有列但刻意不送**；原始 slot 列舉口徑 **382**（Connect＋`1..381`）；`00_INDEX` 空號 54 = 50 未逐列規格 + 4 compat ack（計入 331）；抽取法以可重現腳本固化 |
| 23 | 二進位資產獨立重算驗證 | `CA.exe` PE 節區 5 個；S-Box `0x8CE480/0x8CF480` 與 `src/crypto/sbox.ts` 位元組一致（SHA-256 相符）；`.idx` 三包全數解密（`Fx 5,115`/`CharTE 3,695`/`EmoTE 3,541`）；**加密條目 CRC-32 574+1+1 = 576/576 全數通過**；`570` 張 `Map/*` 皆 `ver=1000`（569 × 15×13 + `Square01` 49×37）；`ObjectTable` 目錄計數與 `tableEndOffset` 與文件一致（`61294`/`21851`/`45779`）；`Attr/BomberAttr` 16、`Attr/ItemAttr` dropRate=60／12 騎寵／116 掉落、`Attr/MapGroup` 45/6/2 與文件一致；`DEFAULT_MAPS` 12 張地圖 `fxMapIdx` 與 `Fx.idx` 順序完全一致；`DEFAULT_SHOP_ITEMS` 全部 `resourceName` 存在於 Fx/CharTE/EmoTE；4 個 `.ssd` 之 magic/`adler32(seed=0)`/SmartStream 解壓全數一致；`server/data/multisvr.local.ssd` 與 `makeMultisvr` 演算法輸出位元組相同（`0x0a8101b1`） |
| 24 | 密碼學測試向量獨立重算 | TV1～TV7 全部以獨立 Python（重建 CRC 表、XOR-CBC、lead-byte 計算）重算並與文件逐位元組比對 **全部通過**（TV6 `0x38A36B66`/`0x89A1897F`、TV7 `0xBD`/`0xA6`/`0xB3`、TV1 Connect 23 B、TV2/3 wire、TV4 `a5 6c d2 89 11 d4 1f`、TV5 `a5 6d ac 4b 64 36`） |
| 25 | `server/tests/` | 再掃描：`.skip(`／`.todo(`／`test.failing`／`describe.skip` = **0**；禁用語彙（word-boundary `TODO|FIXME|XXX|WIP|HACK`）= **0** |
| 26 | Schema／文件路徑 | `schema.sql` 17 個 `CREATE INDEX` + `database.ts runMigrations` 1 個（`idx_reports_target_char_id`）= **18**；`docs/09` §5 樹中列出的每個路徑皆經 `os.path.exists` 驗證存在；`src/*.ts` = **37** 檔、**35,858** 行 |
| 27 | `server/bun.lock` | **重新產生**（`bun install --lockfile-only`；`iconv-lite`、`@types/bun`、`typescript` 等 29 packages）。`Dockerfile` 之 `COPY package.json bun.lock ./` 原依賴一個未入庫的 lockfile（fresh clone 會建置失敗），現可由 `bun install --frozen-lockfile --production` 重現；`--dry-run` 已驗證 |
| 28 | `Dockerfile` | 移除對未追蹤檔 `data/multisvr.local.ssd` 的 `COPY` 依賴；改於建置期 `RUN bun run src/tools/makeMultisvr.ts --host 127.0.0.1 --port 3838` 產生（md5 `4e1c25676a29b336c8c0bbf9ee9a9d76`，與本地檔位元組一致）。伺服器 runtime 本即以 `encodeMultisvrAsset(config.publicIp, loginPort)` 動態產生 S→C 1 資產，此檔僅供客戶端端本地測試 |
| 29 | `.gitignore` | 新增 `server/config.json`（本機 `publicIp=127.0.0.1`）與 `server/data/multisvr.local.ssd`（本地定位檔，`makeMultisvr --write` 可重建），避免 `git add -A` 誤入庫 |
| 30 | `server/tests/e2e_server.test.ts` | 修正 Phase 143「doc parity」測試之過期斷言 `toContain("`187`")` → `toContain("`189`")`（並增列 `toContain("**199**")`）：Phase 178 已將 09 文件 `187 → 189`（189 個唯一靜態字面量），但沙箱無 `bun` 未能重跑測試，造成 **1 個失敗**；修復後完整 `bun test`：**221 pass / 0 fail / 48,759 expects**（bun 1.4.5 由 npm registry 安裝於本機，2026-12-10） |
| 31 | 全庫未用匯出掃描 | 12 項（`hasUnencodableCp950`、`truncateCp950`、`formatDateTimeTw`、`writeGameResultStandard`、`encryptPackIndex`、`readPack0001Entry`、`applyBnbHlsTintRgba`、`SHOP_ITEM_MAP`、`TW_V34_BOMBER_ATTR_COUNT`、`HOST_IDLE_WARN_MS`、`HOST_IDLE_TRANSFER_GRACE_MS`、`broadcastSquareItemDrops`）→ 11 項為測試專用刻意匯出；`TW_V34_BOMBER_ATTR_COUNT` 為 Phase 157 文件列名之文件化公開常數（09 文件引 Phase 157 段落）— **0 個死代碼** |
| 32 | Markdown 表格 pipe 審計 v2 | 正確處理跳脫 `\|` 與 code span 後 repo-wide **0 偏差**（初版腳本 2 個誤報：08_UDP `\|` 手動跳脫列、README `BNB_LOG_FORMAT` 之 `text \| json`，皆為合法跳脫） |
| 33 | 文件路徑存在性審計 | 121 個 path-like tokens（相對路徑以該 md 檔位置解析）：**0 個真實缺失**；其餘皆為文件 shorthand（如 `docs/09` 指代 09_SERVER_ARCHITECTURE_NOTES）或刻意不存在陳述（`server/bun.lock` 先前陳述） |
| 34 | Bula `sub_531842` 家族完整逆向重建並證明伺服器計分等價 | 讀 `CA.exe.c` `sub_531842`／`sub_53303E`／`sub_533470`／`sub_532B40`／`sub_530C10` 全路徑：中立池 `this[62]`／per-team `this[54..61]`、per-slot `this[281]`/`this[292+]` 加權分數（顯示專用）、CAreaIndicator 出局旗標（純渲染）；伺服器 `room.bulaTiles` 覆寫語義 ≡ client per-team 計數；平手 draw 為設計決定。`docs/03 §140`、`SERVER_AUDIT #23`、§C-3、README Phase 170 段落皆已同步（README 註記 timeout settlement 不再標記近似；見 #35） |
| 35 | `server/README.md` | Phase 170 段落：「timeout settlement remains an approximation」→ 改為「與 client `this[54+team]` 精確等價（見 `SERVER_AUDIT #23`）」 |
| 36 | 殘留陳舊段落對齊（Bula 類） | `docs/03 §139`（26×45 邊界敘述去近似）、`docs/03 §140`（完整 `sub_531842`/`sub_53303E`/`sub_533470`/`sub_532B40`/`sub_530C10` 語義：中立池 `this[62]`、per-team `this[54..61]`、per-slot `this[292+]` 顯示分數、`this+40081` CAreaIndicator 出局旗標；伺服器精確等價證明）、`FINAL_AUDIT_REPORT`（Mode 2 列改寫）、`server/README.md`（Phase 172–173 段落：`activeItemBoxIds` 已完成 Phase 175 追蹤，殘餘限制明確為「host-authoritative 位置物理之伺服器模擬前置，架構性缺口」） |
| 37 | 靜態再掃描（本輪終掃） | `.skip(`/`.todo(`/`test.failing`/`describe.skip` = **0**；`console.log` 僅 `index.ts`／`tools/*`／`logger.ts`；裸 `: any` = **0**；`@ts-ignore`/`@ts-expect-error`/`eslint-disable` = **0**；`JSON.parse` 2 處皆有 try/catch 保護；註解碼掃描 1 處為合法註解；程式碼外 `process.env` 讀取僅 `index.ts`／`tools/*`（其餘皆經 `config.ts`）；`node_modules` 曾被沙箱回收，已以 npm（`registry.npmjs.org`）重裝後 **221 pass / 0 fail / 48,759 expects**，tsc exit 0 |
| 38 | 完執後零疑慮覆核（2026-12-10 本輪） | `e2e_server.test.ts` 行數 `~43k` → **45,018**（本文件＋09）；docs 現行態 adminCli 指令 `43 項` → **44 項**（09 §1，`HELP_TEXT` 實測 44；Phase 148 歷史戳記保留 43）；S→C 計數口徑統一為 **332**（`PACKET_PROTOCOL`、`00_INDEX`、本文件 #22；382 明確標示為「Connect＋`1..381` 原始 slot 列舉口徑」）；`sub_` 複驗註記補齊（`SERVER_AUDIT #34`/`#62`、`FINAL_AUDIT_REPORT`：**934** unique／32,625 markers／僅 3 個無 marker 皆為 Phase 177 保留註記）；README env 表複驗（row 240：51 具讀取點 = README 50 列＋`PUBLIC_IP/PUBLIC_HOST` 同列，3 個 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` 為 TS 常數）；`09 §3`「Phase 151 前」改寫；pipe 審計 v2 **0**；路徑存在性審計（495→965 path-like tokens 分級：真實缺失 **0**，其餘皆刻意未入庫 `server/config.json`、`multisvr.local.ssd`、`data/bnb_tw34.db`、`package-lock.json` 或客戶端產物名）；**bun test 221 pass / 0 fail / 48,759 expects，tsc exit 0**；`近似` 殘留僅記述性敘述 |
| 40 | SQLite `PRAGMA foreign_keys = ON`（2026-12-10 本輪，**缺失未實作→已修正**） | `schema.sql` 宣告 18 條 `REFERENCES`（17× `ON DELETE CASCADE`；`guilds.master_id` 無動作、`deleteAccount` 已預檢），但 SQLite 外鍵**連線級預設 OFF**（Bun 亦然，實測 `PRAGMA foreign_keys = 0`、孤兒子列殘留）→ schema 級聯原為裝飾；已於 `database.ts` 建構時 `this.db.exec("PRAGMA foreign_keys = ON;")`＋新增 `tests/db_foreign_keys.test.ts`（pragma=1 且 `deleteAccount` 級聯後 `characters`/`inventory` 歸零、`PRAGMA foreign_key_check` 空；懸空子列 INSERT 必拋；DB 檔案 `0600`）。首跑出現 1 fail+1 error（輸出截斷，`expects` 48,627），其後 **12 次連續完整重跑全綠**（現行 227 pass / 48,773）（共 13 次，唯一失敗未能重現且外鍵違規屬確定性錯誤故判定為時序瞬態）、tsc exit 0。本輪再加跑 3 次全綠、且 `tests/db_foreign_keys.test.ts` 權限案例已改為跨平台安全（Windows 僅映射唯讀位元，改斷言檔案存在而非 `0600`）。已如實揭露，未虛報 |
| 44 | SQLite 檔案權限 `0600`（2026-12-10 本輪，**缺失未實作→已修正**） | `database.ts` 對主檔與 `-wal`/`-shm` sidecar 執行 `chmodSync(..., 0o600)`（best-effort：Windows 僅支援唯讀位元、外掛檔案系統可能拒絕 `chmod`，失敗不影響啟動）——**開啟後即時收斂一次，並在 schema/seed 啟動寫入完成後再收斂一次**（sidecar 為首次寫入時惰性建立，單次開檔時點收斂不到）；`.env.example` 已有 `BNB_DB_PATH` 說明；測試第三案例驗證臨時 DB 檔案 mode = `0600` 且（sidecar 存在時）`-wal`/`-shm` 同為 `0600`（平台差異已處理；3 次連跑一致）；`server/README.md` Docker 權限註記已同步 |
| 41 | `config.example.json` 全鍵對稱覆核（2026-12-10 本輪） | `ALLOWED_ECONOMY_KEYS`(39；**#78 更正為 40**)／`ALLOWED_SETTLEMENT_KEYS`(19)／`ALLOWED_RATE_LIMIT_KEYS`(29) 展開與 `config.example.json` 逐鍵雙向比對：**0 缺漏、0 多餘**；`09`/`README` 歷史段落 `economy(35)/rateLimits(23)` 屬 Phase 155 當時值（已於 §H 標註為歷史紀錄） |
| 42 | `exactOptionalPropertyTypes` 覆核（2026-12-10 本輪） | 試行 `tsc --noEmit --exactOptionalPropertyTypes`：12+ 型別不相容（config.ts `EconomyConfig.aiBattleReward`、packArchive/packSubformats render options、catalogs/externalConfig 選用鍵等）。翻轉需改 10+ 處型別宣告且無行為收益，`strict` 本即不含此旗標；維持 `false` 並以 `| undefined` 顯式標註（現行做法）。**判定：刻意保留，已裁定並記錄** |
| 43 | CI 工作流（2026-12-10 本輪，**缺失未實作→已補齊**） | 新增 `.github/workflows/ci.yml`：push/PR 時 `actions/checkout@v4`＋`oven-sh/setup-bun@v2`（bun 1.4.5）→ `bun install --frozen-lockfile` → `bun run typecheck` → `bun test`（含根目錄追蹤之 CA.exe 資產）。**注意：尚無 GitHub Actions 實際執行紀錄**（沙箱無法觸發）；且全樹仍未 commit（git 僅含 33 個初始客戶端二進位），**已於 #66–#72 裁定並執行（commit＋push＋CI 8/8 全綠）** |
| 45 | 根目錄 `README.md`（2026-12-10 本輪，**缺失→已補齊**） | 儲存庫根原無 README，GitHub 進入頁無說明；新增繁體中文根 README：專案定位（非官方逆向重構、互通性研究）、目錄結構、快速開始、誠實聲明（無 Windows 實機／官方資料／SSO 金流／客戶端信任模型）與盤點文件索引；**不**新增徽章（repo URL 未定） |
| 46 | 第二輪深掃（2026-12-10 本輪續，交叉覆核） | ① `Math.random` 全庫 **0**（authKey／禮包抽獎／房間 randSeed 皆 `node:crypto` CSPRNG；`allocateAuthKey` 31-bit 空間＋nonce 碰撞重試）；② 104 個 `catch` 逐一分類：**0** 個無註解裸空 catch、**0** 個無語句空 catch；③ `JSON.parse` **2** 處皆 try/catch 保護；④ `while (true)` **2** 處皆有有界出口（framing 單調消耗緩衝／FxLang `lcid==0` 終止或拋出）；⑤ `as unknown as` / `as never` **0**；⑥ `setInterval/setTimeout` 全數 `unref()`（例外僅 udp.ts cleanupTimer 之 `clearInterval` 於 `close()`、smokeProbe 為一次性 CLI）；清理路徑＝`stopAll`（server.ts `orphanReapTimer`/`idleTimer`/`maintenanceTimer`/`gracefulDrainTimer`）→ `world.clearAllTimers()`→`clearRoomTimers()`/`clearSquareBombTimers()`（`matchLoadTimer`/`matchTimeoutTimer`/`matchReturnTimer`/`matchForceReturnTimer`/Square bomb fuse timers）＋ `cleanupSession`（server.ts：`world.removeSession`→`unindexSessionAuthKeys`、`clearTxQueue`、`leaveCurrentRoom`／`leaveSquare` 聯動）＋ `net/session.ts` `close()`（`closed=true`、`clearTxQueue`、`socket.end()`、觸發 `onClose`）＋ `leaveSquare`（square.ts 325 行 `clearSquareBombTimers`）＋ udp relay `close()`（`clearInterval`）。**2026-12-10 本輪第三續全文定量覆核：全 `src/` 共 20 個 timer 建立點逐一對應清理點，0 遺漏**（先前誤寫之 `world.resetMatchTimers` 不存在，已更正；原記錄出於記憶推斷，非常數事實）；⑦ `process.env` 直讀僅 `config.ts`（含 `process.env` 預設參數注入點）與 tools；⑧ `unhandledRejection` 記録後續跑、`uncaughtException` → WAL 安全關閉＋exit(1)；⑨ `bun install --frozen-lockfile` 與 `bun run typecheck`、`admin check-config config.example.json`（exit 0，FX 資產 12/12）實機驗證通過；⑩ `.dockerignore`／compose build context（`server/`）正確排除 `node_modules`/`tests`/`.env`/`data/*.db`，根 `.github/` 不進映像；⑪ host-authoritative 位置物理仍為**刻意架構限制**（SERVER_AUDIT #13/#28、README Phase 172–173），非缺漏；⑫ FK/chmod 相關 13 次重跑統計更新（見 §G-40） |
| 47 | 第三輪交叉覆核與倉庫整理（2026-12-10 本輪續） | ① 一次性失敗追查：再 5 次完整 `bun test` 全綠（FK pragma 之後共 **18 次重跑、17 綠、1 次未定位失敗**，該失敗無日誌殘留，判定為冷啟動重編譯下時序瞬態；已如實揭露，不虛報）；② 高訊號密鑰掃描全庫 **0**（`PRIVATE KEY`/AWS/GitHub/Slack/OpenAI/Google 鍵型）；③ Docker `HEALTHCHECK` 內嵌 bun 探針實機執行驗證：可解析、死埠 exit 1（非 SyntaxError）；④ `CA.exe.c` 實測 **0 CR bytes**（純 LF，`.gitattributes` 安全）；⑤ 新增 `.gitattributes`（二進位標記 `*.exe/*.dll/*.ssd/*.idx/*.idd/*.zip/*.fft/*.bik/*.asi/*.des/*.lnk`；文字 `eol=lf`）與 `.editorconfig`（root/utf-8/LF/2-space/final-newline）——**倉庫原本兩者皆缺**；⑥ CI 工作流補 `timeout-minutes: 20`；⑦ 覆核 `git diff`（追蹤檔變更 **0**；全部成果為新增 untracked 檔，git 僅含 33 個初始客戶端二進位）；⑧ 未擅自 `git add`（曾誤觸 `git add --renormalize` 後已立即 `git reset` 還原為全未暫存狀態） |
| 48 | CI 鏈路實證與 git 屬性全覆蓋（2026-12-10 本輪第二續） | ① 確認測試資產路徑 `join(import.meta.dir, "..", "..")` 與 CWD 無關（`server/tests/../..` = repo root，追蹤資產齊備）→ CI 之 `bun test` 可找到資產；② 本地已依序實證 `bun install --frozen-lockfile`（exit 0）→ `bun run typecheck`（exit 0）→ `bun test`（224/224 ×3）——GitHub 端實機仍屬環境限制（從未執行）；③ `.gitattributes` 後全數 **33/33 追蹤檔屬性定案**（0 未分類；`CA.exe.c` `text eol=lf`，其餘 `binary`）；④ 除 `handleRaceCheckpoint`（客戶端 HUD 計數、權威驗證刻意不實作且零隱藏 TODO——全 src 唯一 `not yet implemented` 命中，且為文件化設計）外，src 無任何『暫時／簡化／未完全』標記；⑤ §H 兩處 223 殘留（本輪前快照）已內嵌標註現行 224/48,769；⑥ 追蹤檔異動 `git diff` 恆為 **0** |
| 49 | 實機啟動端對端探針（2026-12-10 本輪第二續，**先前從未實跑**） | 以 `startBnbServer` 綁定 `127.0.0.1:3838..3850`＋metrics `:18099` 實際啟動：`/health` 回 `{status:"ok",protocolVersion:34}`；`/metrics?format=prom` 輸出恰 **37** 個 `# TYPE bnb_*`（與文件一致）；UDP 探針 `03 00 05 a6` → 回 `03 00 02 b3`；`bun src/tools/smokeProbe.ts --json` **7/7 PASS**（udp-probe／tcp-login ver=34 ssdSync=[192,2,1,51]／tcp-channel／tcp-shop／tcp-square／http-health／http-metrics）；SIGTERM 後 `server.stopping signal=SIGTERM` 乾淨停止且 port 釋放；**即時實測新建 DB 檔 mode = `0600`**（`-rw-------`，實證 FK 修復相關權限硬化生效）；順帶全文精讀 `session.ts`／`server.ts`／`udp.ts`（FIFO 佇列上限 256／TX 4 MiB／O(1) 攤銷 flush／`unref` 全清理／`timingSafeEqual` metrics token／UDP IP-匹配 TCP 會話＋同房間共置＋PPS 限制——無發現缺陷）；`git fsck --full` exit 0（0 損壞物件，（先前記錄之 dangling blob 於本輪第五續 `git fsck --full` 複驗時已完全消失、輸出為空——倉庫現況完全乾淨））；`git check-ignore` 確認忽略規則正確；CI YAML 以 **bun YAML loader 真實解析**（5 steps、1 job、`on.push.branches=[master]`、`pull_request` 空值＝預設啟用）✓ |
| 50 | Timer 全量定量覆核＋文件更正（2026-12-10 本輪第三續） | 全 `src/` **20 個 timer 建立點**逐一對應清理點：`matchTimeoutTimer`／`matchReturnTimer`／`matchForceReturnTimer`（game.ts，皆 `unref`，經 `clearRoomTimers` 清理，重建前置 clear）；`matchLoadTimer`（room.ts `unref`，重建前置 clear＋`game.ts` map-load 完成／settle 時清）；Square bomb `fuseTimer`（square.ts `unref`，callback 自刪＋`clearSquareBombTimers` 清）；udp.ts `cleanupTimer`（`unref`，`close()` `clearInterval`，綁定後才啟動避免失敗 bind 洩漏）；server.ts `orphanReapTimer`／`idleTimer`／`maintenanceTimer`（15s 掃蕩，皆 `unref`，`stopAll` `clearInterval`）／`gracefulDrainTimer`（`unref`，`stopAll` `clearTimeout`）；`smokeProbe.ts` 為一次性 CLI（路徑皆 `clearTimeout`）。**0 遺漏、0 非 unref timer**。同輪更正 `SERVER_AUDIT.md` L65/L71/L76 三處 221-era 數字：改以 supersession note 標明現行 **224/48,769/4 檔**（歷史記錄保留不改）；更正本表 #46-⑥ 原誤寫之 `world.resetMatchTimers`（不存在之函式，出於記憶推斷）為上述實測路徑；全文確認 `cleanupSession` 位於 server.ts、`session.ts close()` 實際語意（`closed`／`clearTxQueue`／`socket.end()`／`onClose`），不再以記憶推斷行事 |
| 51 | 第七輪全讀＋倉庫衛生覆核（2026-12-10 本輪第四續） | **零發現缺陷**，新增交叉驗證全部通過：① S-Box 內嵌表 **SHA-256 即時複核**——`S_ENC`＝`6eee07…b55fabfe`、`S_DEC`＝`89a66b…0b331d7`（各 4096 B）與檔頭文件逐位一致（此前僅靠人眼比對，現以程式驗證）；② `crypto/framing.ts`／`xorCbc.ts`／`crc.ts`／`cp950.ts`／`sbox.ts`／`channelIdentity.ts`／`clientLimits.ts`／`util/net.ts`／`util/logger.ts`／`index.ts` **全文精讀**——lead-byte 狀態機、RX 緩衝上限（256 KiB／client 512 KiB）、CRC-8/32 注入範圍檢查、CP950 超大位元組截斷安全、`exit` 三路徑（SIGINT/SIGTERM/uncaughtException）皆檢視通過；③ router.ts 全分派鏈＋`default:` 記錄未知 opcode、無 fall-through；④ **全樹 CRLF 掃描 0 命中**；⑤ `find src -name '*.ts'`＝**37 檔／35,889 行**（當時值；現行 35,901 行，見 #58）；⑥ `git ls-files` 逐一列舉＝**33**（全為原始客戶端二進位+CA.exe.c）；⑦ root `assets/` 與 `server/assets/` `diff -rq` 無差異（93 KB 完全重複，**已於 #72 裁定刪除**）；⑧ `admin check-config config.example.json` 重跑 **exit 0**（Fx 資產 12/12、guild/prizePools 段落輸出正常）；⑨ 單字邊界 TODO/FIXME/XXX/HACK/WIP＝**0**；`eval(`/`child_process` 僅 tests 以 `Bun.spawnSync` 使用（合規）；無硬編碼外部 IP；`CA.exe.c` 行號引用最大值 715,171 ≤ 796,228；⑩ `server/data/` 不存在於工作樹（DB 從不落盤於 repo） |
| 52 | 沙箱快照重建後復原＋測試衛生小修（2026-12-10 本輪第五續） | **環境事件**：本輪執行中沙箱自快照重建（全檔 mtime 重置），`node_modules/` 依快照排除規則消失；以全域 `bun@1.4.5`（npm registry 安裝，不動任何 lockfile/package.json）＋ `bun install --frozen-lockfile`（**8 packages**）復原，重驗 `tsc --noEmit` **0 errors**、`bun test` **227 pass / 0 fail / 48,773 expects / 4 檔**（78.70 s）。**測試衛生**：`e2e_server.test.ts:17680` 固定路徑 dummy 參數 `/tmp/p66.db` → 改為 `/tmp/p66_backup_reject_${Date.now()}_${performance.now()}.db`（此案例預期 `assertCommandMaxPositional` 直接拒絕、**永不觸碰檔案系統**；現行 `/tmp/p66.db` 不存在、亦未曾被建立；改動僅去除理論上共用路徑覆寫風險）。**tests_backup/ 位元級定論**：6 個檔案全部與倉庫內對應檔**位元相同**（4 個 `.ssd` ≡ root；`config.example.json` ≡ `server/config.example.json`；`config.json` 為弱 Argon2id 舊 dev 設定、無密鑰）——**零唯一資料，刪除候選——已於 #72 依使用者裁定刪除**。**git fsck --full 現況：exit 0 且輸出為空**（先前記錄之 dangling blob 已不存在；倉庫完全乾淨）。補充：tests 全套全文掃描**無** `test.only`／`.skip`（唯一命中為 `sendShopExit(` 子字串誤報）、無 vacuous `expect(true)`；4 處 `/tmp/bnb_*_${Date.now()}.db` 遷移測試均有 `unlink` 清理（含 `-wal`／`-shm`） |
| 53 | 覆蓋率實測＋ Phase 146 逾時修正（2026-12-10 本輪第六續） | `bun test --coverage` 首跑**抓到先前未曾暴露的問題**：測試「162) Phase 146（real 12,351-file --deep asset audit）」在 `--coverage` 插樁下超過 Bun 預設 5 秒逾時而 fail（`proc.exitCode` 為 null → 48,637 expects、1 fail＋1 error）；以 **per-test 30,000 ms 逾時**（bun `test(name, fn, timeout)` 第三參數，語意不變）修復後：`bun test --coverage` → **rc=0、224 pass / 0 fail / 48,769 expects**；一般 `bun test` 複驗 **224 pass / 0 fail**。**覆蓋率基線（本輪實測）**：全部檔案 **95.93% line / 93.68% function**；`sbox`／`xorCbc`／`crc`／`cp950`／`clientLimits`／`market` 等 100%；最低者 `makeMultisvr.ts` 75.00/64.71、`smokeProbe.ts` 80.65/85.20、`adminCli.ts` 82.98/69.60（多數未覆蓋行＝離線 CLI 錯誤分支）、`server.ts` 86.96/87.56、`packet.ts` 88.00/93.96、`packArchive.ts` 86.00/85.56（缺行皆錯誤/防禦分支，非缺失功能）。**環境提醒（本輪復發）**：沙箱每輪重建後 `/usr/local/bin/bun` 消失、`node_modules/` 不在快照中——每輪需 `npm install -g bun@1.4.5`＋`bun install --frozen-lockfile`（皆數秒，registry.npmjs.org）；workspace 內之 untracked 檔案（含本輪測試逾時修正）均持久化。另已精讀 `packet.ts`／`smartStream.ts`／`structs.ts`（前段）全文：上限檢查、bounds check、OLE DATE／SYSTEMTIME 編解碼、CSlotAccessory 上限皆檢視通過 |
| 54 | 第十輪覆核（2026-12-10 本輪第七續） | ① 全 src **「缺失未實作」語意掃描**（`not[- ]implemented`／`unimplemented`／`placeholder`／`not yet written` 等，不分大小寫）：僅 **1 命中**——`game.ts handleRaceCheckpoint`（客戶端 HUD 計數，權威競速驗證**刻意不實作**、router 已連結、註解化文件），與 #48 結論一致，無其他隱藏缺口；② **S-Box 與 `CA.exe.c` 交叉驗證的極限**：`CA.exe.c` 僅以符號 `byte_8CE480` 引用 S-Box（資料段，反組譯文本不含表內容）→ 現有證據鏈＝檔頭 SHA-256 ↔ 內嵌表一致（4096B×2，本輪第四續程式複核）＋`sbox.ts` **100% 覆蓋**＋加解密往返測試，已達可驗證上限；③ **連續 2 次完整 suite 復跑（本 session 第 27／28 次全綠）**（28 次中唯一歷史失敗仍為 1/18 藍窗記錄，不掩蓋）；④ `git status --short` 恆 **34 個 untracked 頂層項目、0 個 tracked 修改**；`packArchive.ts` 為 `packSubformats`＋`spritePng` 之 façade（`export *`），12,351 檔深度審計＋APNG/PNG 編碼測試全綠；⑤ 兩份 README 記錄 `--coverage`；⑥ 環境重建復原程序（`npm install -g bun@1.4.5`＋`bun install --frozen-lockfile`）已成每輪必做項並如實記錄 |
| 55 | 第十一輪安全/一致性終局掃描（2026-12-10 本輪第八續） | ① **SQL 注入終局掃描**：全 src 搜尋 `(query|prepare|exec|run)(`＋樣板字串 `${` → **0 命中**（所有查詢皆參數化；`db-check`／`run-maintenance` 等動態片段先白名單後組合，已於 #45 確認）；② `process.env` 直接讀取僅見於 `config.ts` 與 `tools/`（**0** 例外）；③ `parseInt(` 無理數值進制參數＝**0**（唯三處 `16` 進制均明示）；④ 全倉機密終局掃描（`BEGIN *PRIVATE KEY`／`AKIA*`／`ghp_*`／`xox*-*`／`AIza*`）→ **0 命中**；⑤ docs/README/CI/compose/Dockerfile 之 `TODO|FIXME|XXX|HACK` 字面命中皆為「本文件記載 TODOs=0」之自指陳述或歷史敘述，**無任何未完成項目**；⑥ **54 空號 vs 50 未文件化空號**口徑覆核：二者一致（54 = 331 文件化外之全空號；其中 4 條相容 ack `35/36/37/197` 計入 331 且伺服器實送，50 = 餘），`00_INDEX.md`／`PACKET_PROTOCOL.md`／`FINAL_AUDIT_REPORT.md`／`SERVER_AUDIT.md` 四處口徑相符；⑦ `PACKET_PROTOCOL.md` 全文件複核（file size `5,244,882` B、`796,228` 行、32,625 函式、TV1..TV7、235 C→S/332 S→C 口徑皆與現況一致） |
| 56 | 第十二輪資料庫 Schema 全文＋環境變數一致性＋鬆散比較終局掃描（2026-12-10 本輪第九續） | ① **`schema.sql` 全文精讀（221 行）**：`journal_mode=WAL`／`synchronous=NORMAL`／`foreign_keys=ON`；**18 個 REFERENCES、17 個 ON DELETE CASCADE**（與 FK pragma 回歸測試口徑一致）；`characters UNIQUE(account_id, slot_index)`、`macros CHECK(slot_idx 0..7)+PK(char_id, slot_idx)`、`qmark_daily PK(char_id)`；所有唯一文字鍵 `COLLATE NOCASE`；**17 個 INDEX** 覆蓋熱查詢路徑（exp/wins 排行、guild points 排行、FK join 欄、expire 清掃、market status/cat）——schema 與 `database.ts` 遷移路徑、FK 測試一致，**零缺陷**；② **環境變數 1:1 對帳**：`config.ts` 實際讀取 **51 個** env var（49 個 quoted token＋未加引號之 `process.env.BNB_CONFIG_FILE`／`nonEmptyEnv("BNB_METRICS_TOKEN")`）——**全部**存在於 `.env.example`（**0 缺失、0 多餘**）；3 個形似 env 的識別字（`BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS`）實為**匯出常數**而非 env var，正確未列入 `.env.example`；`docker-compose.yml`／`Dockerfile`／README 亦涵蓋；③ **鬆散 `==`/`!=` 終局掃描（含字串/註解剝離 python 過濾）**：實際 TS 程式碼 **0** 命中（22 個命中全為 SQL 樣板字串或 `/* */` 區塊註解） |
| 57 | 第十三輪全文精讀收尾＋倉庫組織預覽＋乾淨鏈重建實測（2026-12-10 本輪第十續） | ① 全文精讀 **`structs.ts` 剩餘 ~700 行**（writeGameResultForMode 全 Mode 分派、`parseWindowsSystemTime` 跨月進位驗證、`writeInventoryItem` remainHours=0-expired 歸零、`writeSetPlayer`/`makeSlotState3` 位元欄位）＋ **`market.ts`（336 行）**（二 P 嚴格 uid 解析、預設拒絕未知/裝備中/過期/不可上架物品、所有入口速率閘門）＋ **`lobby.ts`（458 行）**（邀請 32 筆上限、Square redirect fail-closed 多層 fallback、reservation 檢查）——**三檔零缺陷**（自此 `codec/`／`handlers/market`／`handlers/lobby` 全文讀畢）；② **.gitignore 硬化**（新增 `.idea/`／`.vscode/`／`*.swp`／`*.swo`／`Thumbs.db`／`coverage/`）；③ **`git add -A --dry-run` 精確預覽（僅 listing、未 staged）**：108 個將被加入檔＝**71 個應提交**（`server/` 51、`docs/` 13、根文件 5、`.github/` 1、`.gitignore` 1）＋ **37 個應排除**（root `assets/` 4、`server/assets/` 4、`tests_backup/` 6、root 暫存 23＝`fix_*.ts`×3／`*.patch`×15／`patch_all_tests.patch`／`run_test_server_cwd*`×2／`test_wrapper*`×3／`C`×1）——兩條裁定路徑皆已量化；④ **從零乾淨鏈重建實測**（`rm -rf node_modules` → `bun install --frozen-lockfile` 8 packages → `tsc` 0 → `bun test` **224 pass / 0 fail / 48,769 expects**）——與 CI YAML 步驟逐字等價 |
| 58 | 第十四輪未用匯出分析＋BomberAttr 上限實作＋連結/行號複驗（2026-12-10 本輪第十一續） | ① **全庫未用匯出掃描（664 個 export）**：僅 `TW_V34_BOMBER_ATTR_COUNT` 零外部引用——惟其為 #31 已裁定之 Phase 157 文件化公開常數（`09` 文件 Phase 157 段落引述），**保留不刪**；改為**實作化**：`crypto/packArchive.ts` 新增 `MAX_BOMBER_ATTR_ENTRIES = 32` 並於 `parseBomberAttr` 迴圈強制（超過 32 筆即拋出 `BomberAttr exceeds fixed 32-entry CBomberAttr table`）——真實 TW v34 表（16 筆）不受影響，誤造/毀損表無法產出超過客戶端固定 `CBomberAttr` 32 格之條目；`common.ts` 常數 doc-comment 註明強制點。② **markdown 連結終局複驗（剝離 code span/fence 後）**：30 個 path-like 本地連結 **0 斷鏈**（5 個先前命中皆為表格內 `[+188](0=min,1=max)` 式欄位標注之假陽性）。③ **行號引用覆核**：`world.ts:706/1599`、`square.ts:325`、`game.ts:1693..1697`、`udp.ts:351`、`router.ts:368` 全部仍精確有效。④ 所有 edited 檔案尾端皆以換行符結尾（7/7）。⑤ 全迴圈重驗：`tsc --noEmit` **0 errors**、`bun test` **224 pass / 0 fail / 48,769 expects**（含 `--coverage` 模式此前同綠）。**本輪兩檔源碼更動後現行：37 檔／35,901 行**（+12 行） |
| 59 | 第十五輪覆蓋率複驗＋CI 觸發缺口修補（2026-12-10 本輪第十二續） | ① **`bun test --coverage` 重跑**：All files **95.93% line / 93.68% function**（與文件記錄一致；`packArchive.ts 86.00/85.51`、`common.ts 97.30/93.41`——本輪 BomberAttr 上限程式覆蓋於測試內）；224/0/48,769。② **無 skip 測試**：`test.skip`/`describe.skip`/`xit`/`xdescribe` 單字邊界掃描＝**0**（先前命中皆為 `sendShopExit(` 子字串假陽性）。③ **測試 `/tmp` 路徑**：全部 `Date.now()` 節制之暫存檔，符合沙箱慣例（非 repo 硬編碼路徑）。④ **`git ls-files` 大檔覆核**：33 檔中最大 `EmoTE.idd` 84,888 KB（屬原始客戶端資產，刻意保留）。⑤ **CI 觸發缺口**：`.github/workflows/ci.yml` 原 `push: branches: [master]`——**本專案為 `arena/*` 工作分支，commit/push 後 master 觸發不到、CI 等於不會在合併前跑**；已改為 `branches: ['**']`（push 即跑，PR 亦跑）。**注意**：CI 仍未於 GitHub 實跑（零 commit）；本改僅讓觸發語意正確。 |
| 60 | 第十六輪實機啟動端對端探針複驗（2026-12-10 本輪第十三續） | 前輪 smokeProbe 僅為文件記載、本輪**實際重跑**：以臨時 `BNB_DB_PATH=/tmp/bnb_smoke_verify_1549.db`、`BNB_METRICS_PORT=9099`、專用連接埠（1833x/18350 段）啟動 `src/index.ts` → 啟動日誌確認八個監聽埠（5 TCP＋UDP probe＋UDP relay＋metrics）bound 0.0.0.0＋`Auto-Register ON`＋`insecure_defaults` WARN 如實列出 7 項風險 ⚠️ → `smokeProbe --json`：**7/7 PASS**（udp-probe `030002b3`、tcp-login `ver=34 ssdSync=[192,2,1,51]`、tcp-channel/shop/square `ver=0/34 isLogin=false`、http-health 200、http-metrics 200）→ `/metrics?format=prom` **恰 37 個 `# TYPE`**（與 README 記載一致）→ DB 檔案 **mode 600** → SIGTERM **乾淨停機**（`server.stopping signal=SIGTERM` 日誌）→ 臨時 DB 已刪除。**README 的「實機啟動端對端探針 7/7 PASS」宣稱現已逐項重現**，非僅轉述歷史紀錄 |
| 61 | 第十七輪機密/工具鏈/資產位元組複驗（2026-12-10 本輪第十四續） | ① **機密掃描**（`password|secret|api_key|token|private_key := "…≥8字元"` 形）：僅 `tests/e2e_server.test.ts` 之測試夾具（metrics token/`pw\x07\x7f1` 等），**0 個真實機密**；`.env`/`server/.env` 本地檔案不存在、`.gitignore` 已涵蓋。② **`admin check-config config.example.json`**：exit **0**，輸出完整（`squareEntry #99 implicit advertised=5`、`shopItems 21`、fxAssets **12/12**）；**不存在的路徑**正確 exit **1**（`ENOENT` 訊息）。③ **JSON 合法性**：`server/config.example.json`／`package.json`／`tsconfig.json` 三檔皆 parse OK（`tests_backup/` 排除）；`.gitattributes` 將 `*.ts/.json/.md/.yml` 強制 LF（客戶端二進位 `*.exe/*.ssd/*.idd...` 標 binary）。④ **tracked 大檔**：最大 `EmoTE.idd` 84,888 KB（原始客戶端資產，刻意保留）。⑤ **34 個 untracked 頂層項目逐一列舉**：與 #57 dry-run 分類完全一致（23 root one-off＋`tests_backup/6`＋`assets/` 重複＋`.github`/`.gitignore`/`docs`/`server` 等）；`bun.lock` 7,498 B 將入版控。⑥ 全迴圈重驗：`tsc --noEmit` 0 錯誤、`bun test` **224 pass / 0 fail / 48,769 expects** |
| 62 | 第十八輪 Docker 建置期產物＋HEALTHCHECK 腳本實驗證（2026-12-10 本輪第十五續） | Docker daemon 不可用，改以沙箱直接驗證等價路徑：① **Dockerfile build-time 步驟**：`bun run make-multisvr --host 127.0.0.1 --port 3838 --out /tmp/ms_verify.ssd` → **25 B、md5 `4e1c25676a29b336c8c0bbf9ee9a9d76`**（與 #28 記載及本地檔一致）。② **Dockerfile HEALTHCHECK 腳本實測**：於臨時實例（1834x 段、metrics 9098）以該腳本原樣（僅埠替換）執行 → **exit 0**（TCP connect ✓、UDP probe 回應 hex `030002b3` ✓、`/health` HTTP 200 ✓）；**負測試**（關閉埠、metrics 停用）→ **exit 1** ✓。③ `docker-compose.yml` 與 Dockerfile 之 production-safe 預設逐項一致（`BNB_AUTO_REGISTER/ALLOW_BEANFUN/...=false`、Argon2id 19456 KiB/2、`MIN_PASSWORD_LEN=8`、`IDLE/MAINTENANCE_INTERVAL_MS=300000`、`read_only`/`no-new-privileges`/`cap_drop ALL`、15 個 `BNB_CONFIG_FILE`-可覆寫欄位留空）。④ 臨時 DB/ssd 已刪除；實例 SIGTERM 乾淨停機 |
| 63 | 第十九輪 BomberAttr 上限專屬回歸測試＋現行數值口徑全同步（2026-12-10 本輪第十六續） | ① **新增 3 個專屬測試**（`tests/crypto_codec.test.ts`）：(a) 32 筆恰好解析且全欄位正確、(b) 33 筆第 33 筆即拋 `BomberAttr exceeds fixed 32-entry CBomberAttr table`、(c) 截斷尾筆仍拋截斷錯誤 → 本輪新實作之 #58 上限現有**正向＋反向＋截斷**三面覆蓋；suite 由 224 → **227 pass**／48,773 expects。② **現行數值口徑全同步**（227 pass / 48,773 expects / 4 檔／覆蓋率 **96.05% line / 93.69% function**／`packArchive.ts` line 86.00→function 85.70）：`README.md`、`server/README.md`、`FINAL_AUDIT_REPORT.md`、`docs/SERVER_AUDIT.md`（3 處）、`docs/EXHAUSTIVE_INVENTORY.md`（現行數據段 4 處同步）；各階段歷史戳記（#53/#57/#58/#61 等）保留不改。③ `bun test --coverage` 重跑：All files **96.05 / 93.69**、227/0；一般 `bun test` 227/0、`tsc --noEmit` 0 錯誤 |
| 64 | 第二十輪 git 物件完整性＋乾淨鏈重建複驗（2026-12-10 本輪第十七續） | ① **`git fsck` 全量**：exit **0**；**75 個 dangling blob**（unreachable by definition；研判為早期 `git add -A` → `git reset` 週期殘留，`git update-index --refresh`/`gc` 可清理但**需使用者裁定**，不擅自改寫 `.git`）；HEAD→`.git` 無損毀。② **盤點文件行號格式檢查**：`## ` 節段各自獨立編號（#1–14 於 §C/§E/§G 並存屬**節段內編號設計**，非重複行；§G 為全量 #1–#63）。③ **乾淨鏈重建**：`rm -rf node_modules` → `bun install --frozen-lockfile`（**8 packages**，全來自 lockfile）→ `tsc --noEmit` **0 錯誤** → `bun test` **227 pass / 0 fail / 48,773 expects**（80 s 級）——#63 之數值於全新安裝後重現。④ untracked 頂層項目 **34** 不變、tracked diff **0** |
| 65 | 第二十一輪文件現行數值口徑掃蕩＋suite 穩定度重驗（2026-12-10 本輪第十八續） | ① **全倉 `224 pass`／`48,769`／`95.93`／`93.68` 掃盪**：`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` 現行數值覆核段（原為 224/48,769）→ 同步為 **227 pass / 48,773 expects**；其餘命中全為各階段歷史戳記（§G #48/#50/#53/#57–61、`FINAL_AUDIT_REPORT.md:3,73`）——刻意保留（文件設計為保留歷史原貌；現行值集中於 root/server README 與各 supersession 段落）。② **`bun test` 連續 3 次完整重跑**：227 pass / **0 fail** each（84 s 級）——含 #40 記載之唯一歷史 1/18 瞬態，連續復現全綠；瞬態記錄維持不掩蓋。③ tracked diff **0**、untracked 頂層項目 **34** 不變 |
| 66 | 第二十二輪首次 commit＋推送 GitHub（2026-12-10 本輪第十九續；使用者裁示「每輪結束後推送到 github」） | ① **`server/assets/*.ssd`（4 檔）位元組相同於 repo root 已追蹤之 `csysstr/filterstr/fxdynimginfo/multisvr.ssd`**，且 `BNB_ASSETS_DIR` 預設 `..`（repo root）、Docker 掛載 `/assets`、全倉**無任何程式碼/文件引用 `server/assets/`** → 排除出 commit（不重複入庫）。② **commit 範圍 = 71 檔**：server 51（38 src＋4 tests＋9 根層 server 檔，**不含** 4 份重複 .ssd）＋docs 13＋root 3（`README.md`／`PACKET_PROTOCOL.md`／`FINAL_AUDIT_REPORT.md`）＋dotfiles 3（`.editorconfig`／`.gitattributes`／`.gitignore`）＋`.github/workflows/ci.yml` 1。③ **排除 37 檔**（維持未入庫、**不刪除**——待使用者刪除裁定）：root one-offs 23＋`tests_backup/` 6＋root `assets/` 4＋`server/assets/` 4。④ push 至 `origin arena/4d7fcb9c-bnb-tw-34`（branch 狀態 active；master 不動）。⑤ commit 前重驗：`tsc` 0 錯誤、`bun test` 227 pass / 0 fail / 48,773 expects |
| 67 | 第二十二輪補遺：遠端分支整合＋首次推送成功（2026-12-10 本輪第十九續，使用者裁示推送） | 初次 `git push` 被拒（remote `arena/4d7fcb9c-bnb-tw-34` 位於 `bd30d9b`＝origin/master 尖端，PR #1–#5 版本）→ **深抓取 master 全量歷史**後確認本地根 `f31c03f` 為 master 真正先祖（淺克隆曾致 `git log` 截斷）→ 本地與遠端**平行演化、互有所長** → 以**合併**（非強制覆寫）整合：31 個 add/add 衝突逐檔解決——文件/測試/Dockerfile/structs.ts(TV1)/login.ts(S→C 4 已修 9 個多餘位元組，比遠端更新)/database.ts(FK+0600)/packArchive.ts(BomberAttr 32 上限) 等**採本地**（近二十輪審計強化）；遠端加法性變更**手動移植**（`NATION_TW=8`、`QUEST_MAP`/`MAP_DEF_MAP`/`applyChatFilter`、`broadcastRoomListDeltaOrFull`）；遠端獨有 `fix_docs.ts`/`fix_externalConfig.ts`/`fix_game.ts`（位元組同本地原 untracked 備份）與 `server/data/multisvr.local.ssd` 隨 merge 納入追蹤。合併後 `tsc` 0 錯誤、`bun test` **227 pass / 0 fail / 48,773 expects** → 產生 merge commit `2788458` → **push 成功 `bd30d9b..2788458 arena/4d7fcb9c-bnb-tw-34`**。untracked 現為 **23**（＝root one-offs 20＋3 個未入庫目錄 `assets/`/`server/assets/`/`tests_backup/`） |
| 68 | 第二十二輪 CI 於 GitHub 實跑結果（2026-12-10 本輪第十九續） | 推送觸發 `CI` workflow（`branches: ['**']` 生效）：**merge commit `2788458`** 之 run `48597890504` 與 **docs commit `fb72df1`** 之 run `48597930771` 皆 **conclusion=success**（`build-and-test` job：checkout → bun 1.4.5 → `bun install --frozen-lockfile` → `bun run typecheck` → `bun test` 全綠）→ **「CI 從未於 GitHub 實跑」之誠實聲明現已結清**。唯一標注：Node.js 20 deprecated（強制轉 Node 24；actions/checkout@v4 僅警示，非失敗）。GitHub 端測試含 225+3 新回歸測試、BomberAttr 上限、FK pragma 等全數通過 |
| 69 | 第二十三輪沙箱快照回滾恢復＋全倉重驗（2026-12-10 本輪第二十續） | **事件**：本輪開始時沙箱自先前快照重建——本地 `arena/4d7fcb9c-bnb-tw-34` 分支指針回退至 `f31c03f`（Initial commit）、所有檔案退回 untracked 狀態；惟**工作樹內容與遠端 tip `c845463` 位元組一致**（逐檔 `cmp` 抽驗 `server/README.md`、`config.ts`、`packArchive.ts`、`database.ts`、`crypto_codec.test.ts`、`EXHAUSTIVE_INVENTORY.md`、`ci.yml`、`fix_docs.ts`、`multisvr.local.ssd` 全 IDENTICAL），且遠端（GitHub）完整保有 `c845463`。**處置**：`git fetch` 重建遠端追蹤 ref → `git diff c845463` 確認無遺失 → `git reset --hard c845463`（HEAD 回歸 `c845463`，23 個 untracked 暫存檔保留不動）→ `npm install -g bun@1.4.5`（bun 二進位再遺失）＋`rm -rf node_modules`＋`bun install --frozen-lockfile`（8 packages）→ `tsc --noEmit` 0 錯誤 → `bun test` **227 pass / 0 fail / 48,773 expects**。**無資料遺失**；遠端/CI 記錄不受影響 |
| 70 | 第二十四輪 GitHub 全新 clone 重現驗證（2026-12-10 本輪第二十一續） | `git clone --depth 1 --branch arena/4d7fcb9c-bnb-tw-34 https://github.com/chuicb/BnB_TW_34.git /tmp/bnb_clone_verify` → HEAD=`4a1d674`（與本地一致）→ `bun install --frozen-lockfile`（8 packages）→ `tsc --noEmit` 0 錯誤 → `bun test` **227 pass / 0 fail / 48,773 expects**（76 s）——**遠端可獨立重現的乾淨鏈證明**（與 GitHub CI 四次 success 互相印證）。`smokeProbe` 對無伺服器實例如實回報 FAILED（0/5；非缺陷——探針需對運行中實例，見 #60/#62 之 live 驗證）。clone 已清理（`/tmp/bnb_clone_verify` 已刪） |
| 71 | 第二十五輪分支掃描收尾（2026-12-10 本輪第二十二續） | ① **追蹤檔全量敏感掃描**：`git ls-files` 篩 `.env$/secret/credential/private/*.key/*.pem` → **0 命中**；`.github/workflows/` 僅 `ci.yml`；3 個遠端併入之 `fix_*.ts` 內容掃描（`password|secret|token|http`）→ **0 命中**。② **分支 upstream 設定**：`git branch --set-upstream-to=origin/arena/4d7fcb9c-bnb-tw-34` ✓。③ **本分支相對 master（`bd30d9b...HEAD`）淨增量**：37 檔、**+951 / −218**（dotfiles、ci.yml、FK pragma＋0600＋FK 測試、BomberAttr 上限＋3 回歸測試、e2e 204 行差異、docs rows 40–70、README 等）——此為本分支相對遠端 master 的實質變更量；其餘 66 檔與 master 一致（平行部分已於 merge 消解）。④ untracked 維持 23 |
| 72 | 第二十六輪沙箱快照二次回滾恢復＋使用者裁定執行：刪除 23 項未入庫暫存物、LICENSE 決議不加入（2026-12-10 本輪第二十三續） | ① **再次回滾**（ask_user 回合後觸發）：HEAD→`f31c03f`、origin refs 遺失；工作樹內容與遠端 tip `a55595b` 逐檔 `cmp` 全 IDENTICAL → `git fetch`＋`git reset --hard origin/arena/4d7fcb9c-bnb-tw-34` 恢復 → `bun` 二進位遺失 → `npm install -g bun@1.4.5`＋`rm -rf node_modules`＋frozen-lockfile（8 packages）→ `tsc` 0 錯誤 → `bun test` **227 pass / 0 fail / 48,773 expects**。**無資料遺失**（第三次回滾，模式與 #69 相同：僅 refs/index 回退，檔案內容保留）。② **使用者裁定：刪除 23 項未入庫暫存物**（刪前逐類 `cmp` 驗證）：root one-offs 20（`C`＝16 B 垃圾片段、`fix_*.patch`×13、`patch_all_tests.patch`、`run_test_server_cwd*`×2、`test_wrapper*`×3）＋`assets/` 4 個 .ssd（≡ tracked-root 逐位元組相同）＋`server/assets/` 4 個 .ssd（同上）＋`tests_backup/` 6（.ssd×4≡tracked-root、`config.example.json`≡`server/config.example.json`、`config.json` 476 B 本地暫存設定，與範例不同——已明確揭露後依裁定刪除）→ 刪除後 **`git status --short`＝0**（工作樹完全乾淨）。③ **LICENSE 裁定：暫不加入**（`none`）。④ 本行提交後 push |
| 73 | 第二十七輪整理（tidy）（2026-12-10 本輪第二十四續） | ① **stale 註記掃描並更新**：`server/README.md` 兩處（#32 Quick Start／#220 部署步驟）`multisvr.local.ssd` 已於 merge 併入追蹤（25 B、self-pointing）——README 改述「now tracked in-repo」（原「untracked」過時）。② **`.gitignore` 移除 `server/data/multisvr.local.ssd` 行**（已追蹤檔案的 ignore 行為純誤導；保留追蹤）。③ **過時「待使用者裁定」註記加註完成現況**（§E row 4、§I 之 5／5c、及 `docs/SERVER_AUDIT.md` 尾註）——皆指向 **#72 已裁定刪除**（不擅改歷史段落原貌，僅加註）。④ 全倉複掃 `multisvr.local.ssd`／`untracked` 殘留：`server/README.md:57` 為再產生指令（正確），無其他過時引用。⑤ 重驗：`bun install --frozen-lockfile`＝8 installs no changes、`bun test` **227 pass / 0 fail / 48,773 expects**、`multisvr.local.ssd` 仍於 index |
| 74 | 第二十八輪總驗（本輪最終確認）（2026-12-10 本輪第二十五續） | ① **盤點文件結構完整性**：`§G` 編號表列 94 列（含 §H 歷史節段，設計為分段獨立編號）、最大 row **73**、§G/結尾皆 0 未閉合 pipe 列。② **乾淨鏈終局重驗**：`rm -rf node_modules`＋`npm install -g bun@1.4.5`（環境再遺失）→ `bun install --frozen-lockfile`（8 packages）→ `tsc --noEmit` 0 錯誤 → `bun test` **227 pass / 0 fail / 48,773 expects**（80.64 s）。③ **實機啟動再驗**：臨時實例（1853x 段、metrics 9097）→ `smokeProbe --json` **ok:true（7/7）**（udp `030002b3`、login `ver=34`、channel/shop/square `ver=0/34`、health/metrics 200）→ SIGTERM 乾淨停機 → **DB 主檔與 `-wal`/`-shm` 全部 mode 600** → 臨時檔刪除。④ 本地＝遠端 tip、`git status` 0、108 追蹤檔、CI 9/9 全綠（本輪再加推後達 10/10） |
| 75 | 第二十九輪總複核收尾（2026-12-10 本輪第二十六續） | ① HEAD=`e75fac0`（本次開始時未回滾）worktree 潔淨。② **文件「未知／未驗證／未完成」全倉掃描**（排除盤點文件本身）：命中全為**刻意記載之刻意限制／當前值修訂標注／歷史紀錄超越標注**（README：無 Windows 實機驗證、客戶端信任模型 §I；SERVER_AUDIT：Phase 167–174 已修項目；09 筆記：`CS 277`、拍賣到期等現行覆核段；`10_PACK_ARCHIVE`：12,351 檔 100% 分類、0 未知；`FINAL_AUDIT_REPORT.md` 含 supersession header 標示現行 227/48,773）——**無任何可行動之未決未知項**。③ README 文件連結完整性複核（docs → SERVER_AUDIT/EXHAUSTIVE_INVENTORY、`## 客戶端信任模型` → §I）✓。④ GitHub 無 open PR（`gh pr list`＝`[]`）；CI **11/11 全綠**（含本輪 push，`gh run list --branch arena/4d7fcb9c-bnb-tw-34` 查核）。⑤ 重驗：`tsc` 0 錯誤、`bun test` **227 pass / 0 fail / 48,773 expects**（81.54 s） |
| 76 | 第三十輪終局完整性掃尾（2026-12-10 本輪第二十七續） | ① HEAD=`88705b2`（本輪開始時未回滾）worktree 潔淨（0）。② **全倉 symlink 掃描**：僅 `node_modules/.bin/tsc`（gitignored 建置產物），**追蹤檔 0 symlink**。③ **全倉 markdown 表格終局審計**：所有 `*.md`（排除 node_modules/.git）每一列以 `|` 起者皆以 `|` 收——**0 未閉合表格列**。④ **tracked text NUL-byte 掃描**：0 命中。⑤ **TODO/FIXME/XXX/HACK/WIP 全倉掃描**：命中全為二進位檔巧合位元組或「本文件記載 0 缺失」之自指陳述，**0 可行動項目**。⑥ 非常規副檔名之追蹤檔全為原始客戶端二進位（CA.exe／*.idd／*.ssd／*.exe 等，刻意保留）。⑦ 重驗：`bun test` **227 pass / 0 fail / 48,773 expects**（80.55 s） |
| 77 | 第三十一輪行尾衛生終局（2026-12-10 本輪第二十八續） | ① HEAD=`d49c3be`（未回滾）worktree 潔淨。② **追蹤文字檔全倉終局掃描**（`.md/.ts/.json/.yml/.yaml/.sql/.txt/Dockerfile/.gitignore/.gitattributes/.editorconfig/.dockerignore`）：**0 檔缺 EOF 換行**；**2 檔含行尾空白**——`FINAL_AUDIT_REPORT.md:35`（散文尾端空白）與 `server/tests/e2e_server.test.ts:43393`（空行 6 個空白，**非**字串內容，純外觀）——**均已修正為無尾白**（e2e 空行修正後重跑：227 pass / 0 fail / 48,773 expects）。③ CI 12→13/13 全綠（#76 push） |
| 78 | 第三十二輪**真實缺陷修復**（2026-12-10 本輪第二十九續） | ① **`economy.aiBattleReward` 從未能由外部 JSON 載入**：`server/src/data/externalConfig.ts` 已解析/驗證該鍵（`readInt` 邊界檢查 `itemId/quantity/days`），`server/README.md`/SERVER_AUDIT #6 均宣稱支援，但 `ALLOWED_ECONOMY_KEYS` 白名單漏列 `aiBattleReward` → `assertAllowedKeys` 一律拋 `Unknown key economy.aiBattleReward`（本輪首次寫入 test 時實測 15 fail 暴露）——**已補入白名單**。② **`game.ts handleAiBattleSpecialItem` 非同步獎勵同步**原以無 `.catch()` 之 `import("../handlers/shop.ts").then(...)` 實作（無未接住拒絕、排序不定之浮動 promise）→ 改為**頂層靜態 import** `syncOnlineCharacterInventory` 並同步呼叫；修正 `const paramB` 行錯縮排。③ **`server/config.example.json` 缺 `aiBattleReward` 範例** → 補入（itemId=9001 活動限量氣球 / quantity=1 / days=30），`Phase 102` parity 測試改為 `economy` **40 鍵**（`settlement` 19 鍵、`rateLimits` 29 鍵不變），`Phase 94` 新增 **aiBattleReward 正例**（exact 等值斷言）＋**反例**（`itemId=0` 拒絕、`quantity` 字串拒絕）。④ **遠端併入之 `fix_docs.ts`／`fix_externalConfig.ts`／`fix_game.ts`（3 個一次性遷移腳本）已刪除**（`git rm`；其存在即 #71 記錄之殘留、且 `grep` 會誤中 `as any` 字串）。⑤ `09_SERVER_ARCHITECTURE_NOTES.md` 頂部現行值同步：economy 39→**40**、expects 48,773→**48,776**；§G/§H 行 historical 標注 `#78` 更正（不改寫歷史原貌）。⑥ 行數：`e2e_server.test.ts` +14/−2；`game.ts` ±2；`externalConfig.ts` +1；`config.example.json` +5；全倉 108→**105 追蹤檔**（刪除 3 個遠端併入遷移腳本）。⑦ 驗證：`bun test` **227 pass / 0 fail / 48,776 expects**（79 s）、`tsc --noEmit` 0、`git status` 僅預期修改；row #78 提交後 push |
| 79 | UDP 盤點／實作終局（2026-12-11 本輪） | ① **Relay  datagram 容量上限與 CA.exe 對齊**：`udp.ts` 硬編碼 `buf.byteLength > 2048` 拒絕過大 UDP datagram（測試 `oversized=2050` 同步僵固此誤值），但 `docs/packets/08` 明記 `MTUDPBase` 單 datagram 上限＝**4096**、且同 datagram 可合併多個 outer frame → **已改** `MAX_UDP_DATAGRAM_BYTES=4096`，測試改 `oversized=4098`；其後（同輪）**移除** `decodeMtUdpFrames` 之人為 16-frame 上限（CA.exe `sub_71E440` drain loop 無計數上限；工作量線性且受 4096 B datagram 硬約束），`maxFrames` 參數一併刪除。② **Relay 目的端未驗證其登錄端點屬於該 authKey 的活躍 TCP session**：src 端有 IP 勾稽、dst 端僅 `getValidAuthToken` 有效即可轉送 → 可用俗稱「共享/外洩 authKey shell」把流量注入到未綁定該 authKey 之人的登錄端點；**已將 `findRoomForAuthKey` 綁定到指定 IP (`findRoomForSessionIp(sessions, dst.address)`)**，並補 **e2e 回歸**：sessA TCP IP 改 TEST-NET-2 → 同房間 A→B small packet 被 drop → 還原 127.0.0.1 → 通；sessB TCP IP 改 TEST-NET-3 → 被 drop → 還原 → 通（`Reflect.set(session,"remoteAddress",…)` 可驗）。③ src 端 room 選取原本**未綁定 UDP 來源 IP**（可拿自己的 token、把 srcRoom 選成在另一 IP 登錄的合法背景房間）→ 現改為 **只在 `normIp(s.remoteAddress)===srcIp` 的 session 裡找房**。④ doc/生產口徑一致同步：`docs/packets/08` 舊建議「headerA=roomId / headerB=sessionToken 驗 token 轉發給同房其他 Peer」改述為 CA.exe 指紋 `u32_be src/dstAuthKey`＋IP/同房雙綁定實作；`docs/packets/09` 現行值段 48,776→**48,783** 並註記 UDP IP-bound；`README.md`／`server/README.md` 同檔口徑同步。⑤ **Login UDP Probe 硬編碼 PPS 上限外部化**：`PROBE_MAX_PPS_PER_IP=60` 改為 `rateLimits.maxUdpProbePacketsPerSec`（`0..10_000`，`0`＝不限，預設 `60`），`ALLOWED_RATE_LIMIT_KEYS`／`RateLimitConfig`／`DEFAULT_RATE_LIMIT_CONFIG`／夾緊 IIFE／`config.example.json`／`check-config`（`probe=60/s`）／`server.ts` 傳參全鏈路接通（`rateLimits` 鍵數 **29→30**），Phase 102 parity 測試同步（keys=30、`maxUdpProbePacketsPerSec===60`、`probe=60/s`）。⑥ **CA.exe.c 直接印證 4096**：`sub_627187` 之 `_BYTE Src[4096]`＋`sub_71E440(..., 0x1000u, a2)`（另一路徑亦 `4096`）——2048 為文件/測試雙重誤植，已根治。⑦ smokeProbe 與 Dockerfile `HEALTHCHECK`（`030002b3`）與現行 probe 行為一致，無需改動。⑧ `09_SERVER_ARCHITECTURE_NOTES`／`README`／`server/README` 現行值 48,776→**48,783** 再同步為 **48,783** 且 rateLimits 現行值改 **30**。⑨ **重驗**：`bun install --frozen-lockfile`（8 pkgs）＋`tsc --noEmit` 0 錯誤＋`bun test` **227 pass / 0 fail / 48,783 expects / 4 檔**（77 s 級）；本輪 commit+push。未完成（環境限制，無法宣稱）：**Windows 實機 CA.exe.exe 端對端**、**官方線上 SSO/金流/.ssd 簽章**、**Docker daemon 實跑**——與既往相同（見 §I） |
| 80 | UDP 第二輪冷複查＋韌性/可觀測性補完（2026-12-11 本輪） | **背景**：使用者再次指示「仔細再三交叉確認盤點 UDP 未知／疑慮／硬編碼／缺失未實作部分並全部實作完」，本輪以全新視角重審 UDP 全面（framing／probe／relay／metrics／Dockerfile／compose／.env.example／docs）。**發現與修復**：① **Relay 逐 inner frame 無例外隔離**（舊版 `data()` 內同步迴圈，一個未預期的例外（如外來計數邏輯錯誤）可中斷整個 UDP datagram 處理甚至影響 listener）→ 抽取為 `relayOneFrame` 閉包並以 `try { relayOneFrame(frame) } catch { drop(); }` 隔離，任何單幀異常僅計數丟棄不波及其他幀；同時審計所有 `continue`→`return` 語意轉換（`sessions` 內層迴圈之 `continue` 保留為「略過該 session」，其餘對應外層迴圈語意改為 `return`），typecheck＋全測試覆核。② **`normIp` 未正規化 `[IPv6]` 方括號格式**（`[::1]` vs `::1` 於 TCP(`remoteAddress`) 與 UDP(`srcAddr`) 之間可能不一致導致 IP 勾稽誤拒）→ `normIp` 先剝離成對方括號再處理 `::ffff:` 映射。③ **Login Probe 流量完全不可見於 `/metrics`**（relay 早有 `udpPacketsRelayed/Dropped`；probe 卻零計數）→ 新增 `bnb_udp_probe_replies_total`＋`bnb_udp_probe_throttled_total`（PPS 限流靜默丟棄與 `/health` 連動的可觀測性）；`startLoginUdpProbe` 新增可選第 4 參數 `world`（省略時行為與舊版一致，舊測試相容）；`server.ts` 以 `world` 注入；prom counter TYPE 數 **28→30**、總 `# TYPE` 數 **37→39**；e2e prom 斷言 28→30 並補 `bnb_udp_probe_replies_total 0`／`bnb_udp_probe_throttled_total 0`；probe 限流 e2e 加斷言 `replies + throttled === 6`（每個合法幀必有結果，不會靜默遺失）。④ **實機驗證**：`src/index.ts` 臨時實例（127.0.0.1、專用埠段 18398-18403、metrics 18149、臨時 DB）→ `/metrics?format=prom` **恰 39 個 `# TYPE`**；裸 `03 00 05 a6` 探針 → 回 `030002b3`；`bnb_udp_probe_replies_total=1`、`bnb_udp_probe_throttled_total=0`；SIGTERM 離開碼 0；臨時 DB 已刪。⑤ **文件同步**：README／`server/README.md`（48,786 expects）、`FINAL_AUDIT_REPORT.md`、`docs/SERVER_AUDIT.md`、`docs/packets/09`（`/metrics` 39 項＝30 counters＋9 gauges 現行覆核段；expects 48,786）、本文件 §I metrics 列改 **39**（歷史列 #49/#60 之「恰 37」保留為當時紀錄）。⑥ **確認無缺失**（未改動）：CRC-8 poly 0x07 MSB-first（`crc.ts` 與 CA.exe `sub_6F2590` 一致）／probe 4 B 請求→4 B 回應無放大係數／Dockerfile `HEALTHCHECK`（TCP+UDP probe+/health）與 `.env.example`／`docker-compose.yml` 之 UDP 埠（3839/udp、3850/udp）一致／rateLimits 僅 JSON 外部化（與 `maxUdpPacketsPerSec` 同慣例，不重複列入 env）／loginUdpPort=0→ephemeral 且 `server.ts` 會回寫 `config.loginUdpPort` 與 `ports.loginUdp`／`getMetricsSnapshot().counters` 展開自動含新計數器。⑦ **驗證**：`bun install --frozen-lockfile`（8 pkgs）＋`tsc --noEmit` 0 錯誤＋`bun test` **227 pass / 0 fail / 48,786 expects / 4 檔**（76 s 級）＋上述實機探針複驗。未完成（環境限制，無法宣稱）：**Windows 實機 CA.exe.exe 端對端**、**官方線上 SSO/金流/.ssd 簽章**、**Docker daemon 實跑**——與既往相同（見 §I） |
| 39 | 分組感知 no-op 重掃描（2026-12-10 本輪） | naive 掃描誤報 44 → 分組感知 parser 重驗 **33 靜默**（先前文件稱 32）：`C→S 324`（離開玩家市集）程式無情境說明 → 已補 `router.ts` 註解（呼叫 `sub_5DEE00` 之本地退出，無 `S→C` 回覆；僅重設 `stage=lobby`）＋§A 列表收錄；其餘 32 與舊清單逐項相符（diff = ∅，僅多 324） |

---

## H. 重新驗證（本次完執後逐項確認）

| 檢查 | 方法 | 結果 |
|---|---|---|
| TS 編譯 | 安裝 `typescript@7.1.1-rc` + `@types/bun@1.4.5`（`--no-save`），`./node_modules/.bin/tsc --noEmit` | **0 errors** |
| opcode 雙向覆蓋 | Python regex 重放 `protocol_inventory.test.ts` 邏輯 | **docs = router = 235**；`119` 在文件列 ✓ |
| 靜默 NO-OP 分支 | 全 `case` 掃描（含群組 fallthrough；2026-12-10 以分組感知 parser 重驗：235 case＝202 具 handler group＋33 靜默（含 `C→S 324`，已補 `router.ts` 註解）） | **33 個，全有註解/文件** |
| S→C 發送 opcode 文件覆蓋 | `withOpcode(N)` 唯一字面值 189（含 smokeProbe `withOpcode(0, 2)`）＋ 11 變數呼叫點（`login.ts` syncTable `192/2/1/51`、`social.ts` replyOpcode `301/302`、`square.ts` sendDominoError `344/345`、`session.ts` sendEmpty `48/70/316`）→ S→C 實送 **199**；對照 docs/05..07（表格列 + `N..M` 範圍 + `A, B`／逗號群組 + §1.2 第二格 + 行內引用，共 **331** 個已文件化 S→C） | **199/199（S→C 實送）皆有文件列**；唯一未出現在 S→C 文件者為 opcode `0`（smokeProbe C→S 探針，非 S→C 流程） |
| S→C 覆蓋數 對帳 | 可重現抽取法（2026-12-10 重算）：(a) 表格列／標題首格（含 `N..M` 範圍、`A, B` 群組、逗號群組，扣除 §1.2 序號欄 `3` 假陽性）= **322**；(b) §1.2 第二格（opcode 欄）中未被 (a) 涵蓋者（`51, 67`；`192, 2, 1` 已含）→ **324**；(c) 行內段落 7 個（`128, 131, 133, 162, 163, 164, 178`）→ **331**。`1..381 = 331 + 50`（50 = `00_INDEX` 未使用空號 54 − 4 相容 ack `35/36/37/197`）；`emitted ∩ unused-54 = {35,36,37,197}`；無遺漏無交疊 | ✓ 對帳完成 |
| S→C 已發送 vs 文件 | 精確前提：`withOpcode` 唯一字面值 189（含 smokeProbe 探針 `withOpcode(0, 2)` = C→S）＋ 11 變數呼叫點 → S→C 實送 **199**；`199 ∩ documented(331) = 199`、`emitted − documented = ∅`、`documented − emitted = 132`（全數為文件化、客戶端有 dispatch 但伺服器刻意不送之 opcode；CN-only／KR-only／TW 停用旗標／金流・SSO 依賴／客戶端本地流程，見 §B）；`00_INDEX` 空號 54 = 50（未逐列規格·零 dispatch·未送）+ 4（compat ack `35/36/37/197`，文件化且實送） | ✓ 精確計數（Phase 177 的 106、Phase 178 初版的 136／188 皆為抽取法低估，已更正；`withOpcode` 變數呼叫點此前未計入） |
| Markdown 表格 | repo-wide pipe 審計（block-modal 列一致性） | **0 偏差** |
| 禁用語彙 | TODO/FIXME/HACK/placeholder/stub/`as any`/`@ts-ignore`/`eslint-disable` | **0** |
| 憑證/金鑰/密碼寫死 | private key、api key、client_secret、token 全文掃描 | **0** |
| `console.log` | 僅 `index.ts`／`tools/*`／`util/logger.ts` | ✓ |
| 環境變數 | `BNB_*` 全數與 README 對照 | ✓ 全覆蓋 |
| metrics 安全預設 | `-1` 停用、`127.0.0.1`、非迴圈 + 無 token 啟動警告 | ✓ |
| metrics 指標總數 | `# TYPE bnb_*` 行數（world.ts） | **39**（30 counters + 9 gauges；`#80` 新增 `bnb_udp_probe_replies_total`／`bnb_udp_probe_throttled_total`）；`09` 歷史段落所稱「24 項維運計數器」為 Phase 163/164 當時值（此後新增 `write/square_action/room_action/battle_action` 4 項 limiter 計數器＋`map_tile_*` 2 項），屬歷史紀錄、非現行值 |
| env 變數 vs README 表 | `src/` runtime `BNB_*` 讀取 51 項 vs README env 表（50 列含 `BNB_PUBLIC_IP` 列兼記 `BNB_PUBLIC_HOST`） | **完全一致（51 = 51）**；逐項 grep `nonEmptyEnv/parse*Env/process.env` 實測 51 個具讀取點；僅 3 個 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` 為 TS 常數非環境變數 |
| `ALLOWED_SERVER_KEYS` | `externalConfig.ts` Set 展開計數 | **33 項**（與 README 一致；文件 32 → 已更正） |
| `config.example.json` 全鍵對稱 | `ALLOWED_ECONOMY_KEYS`／`ALLOWED_SETTLEMENT_KEYS`／`ALLOWED_RATE_LIMIT_KEYS` 展開 × `config.example.json` 鍵逐一比對 | **economy 39/39（**#78 更正：aiBattleReward 使現行為 40/40**）、settlement 19/19、rateLimits **30/30**（#79 新增 `maxUdpProbePacketsPerSec`）完全對稱**（`09` 歷史段落所稱 `economy(35)/rateLimits(23)` 為 Phase 155 當時值，屬歷史紀錄）；`check-config` 亦驗證此對稱 |
| Router `case` 標籤 | regex 抽取（`case \d+:`） | **235 unique，0 重複** |
| Bula 計分等價性 | `CA.exe.c` 全路徑讀回（`sub_531842`/`sub_53303E`/`sub_533470`/`sub_532B40`/`sub_530C10`）× 伺服器 `room.bulaTiles` 覆寫語義 | **per-team 計數精確等價；timeout 嚴格領先 ≡ client leader 選舉；平手 → draw** |
| 二進位一致性（元件 dispatch） | AIBattle/Practice/Tutorial/StageClear/Survival/CBula/Event2004/RabbitCatch 逐指令讀回 | ✓（§F-3） |
| `schema.sql` 表數 | `CREATE TABLE` 計數 | **18**（17 領域表 + `schema_meta`），docs/09 已更正 |
| 測試套件 | `bun@1.4.5` 由 npm registry 安裝後**完整重跑**（`cd server && bun test`） | **221 pass / 0 fail / 48,759 expects / 3 檔**（2026-12-10 FK pragma 前）；**227 pass / 0 fail / 48,786 expects / 4 檔**（2026-12-11 本輪：`#80` probe 計數器＋relay 防禦護欄；48,786 為現行值） |
| SQLite 外鍵強制 | 本輪發現並修復：`PRAGMA foreign_keys` 連線級預設 OFF，schema 18 條 `REFERENCES`（17× `ON DELETE CASCADE`）原為裝飾作用；已於 `database.ts` 開啟時設定 `PRAGMA foreign_keys = ON`（`guilds.master_id` 無 ON DELETE 動作、`deleteAccount` 已有預檢保護）＋新增 `tests/db_foreign_keys.test.ts`（cascade 歸零孤兒列＋懸空子列 INSERT 必敗） | **已修正並重驗**（當時 223 pass / 0 fail；現行 **227 pass / 0 fail / 48,786 expects**（#80 值））；`PRAGMA foreign_key_check` = 空 |
| 首次套用 FK pragma 後首跑 | 觀測到 1 fail + 1 error（輸出截斷未能定位，`expects` 48,627 vs 48,759）；其後 **17 次連續重跑全綠**（現行 227/227） | 外鍵違規為確定性錯誤，不可能間歇；判定為時序敏感瞬態（此套件含 2.5–4.5s 重型用例），已如實揭露 |

---

## I. 環境限制與明確未完成項（不虛報）

1. ~~`bun test` 未重跑~~ **已解決（2026-12-10）**：`bun` 1.4.5 由 npm registry（`registry.npmjs.org`）安裝成功；完整重跑 **221 pass / 0 fail / 48,759 expects / 3 檔**；並修正 Phase 143 doc-parity 測試之過期 `187 → 189` 斷言（見 §G-30）。`tsc --noEmit` 亦通過。
2. **無 Windows 實機**：CA.exe 端對端渲染／GUI 行為未驗證；僅逆向＋協定級 E2E（`e2e_server.test.ts`，45,018 行）覆蓋。
3. **官方營運資料**：catalogs 為重建/示範；`.ssd` 官方簽章驗證不存在（僅 CRC/表結構）；完整 570 地圖渲染未重做。
4. **外部契約**：SSO／金流／官方 IdP 無法補齊（無金鑰）；Beanfun 為本機 dev 預設。
5. **歷史暫存檔**：`fix_*.ts`、`*.patch`、`test_wrapper*.js`、`tests_backup/`（實為**設定＋`.ssd` 備份，非測試程式**，名稱具誤導性）、`run_test_server_cwd*.js`、`C`（16 B，內容 `=== S- 130/131:`，shell 重定向殘留）等根目錄暫存物（untracked）**已於 #72 依使用者裁定刪除**。
5b. **重複目錄**：根目錄 `assets/`（93 KB）與 `server/assets/`（83 KB）皆為 4 個 `.ssd` 之**未被任何程式碼／文件／compose 引用**的 byte-identical 副本（md5 與根目錄 loose `.ssd` 完全一致；compose 僅掛載根目錄 `../csysstr.ssd` 等 loose 檔）——屬冗餘重複，**已於 #72 依使用者裁定刪除**。
5c. **`tests_backup/config.json`**：舊 dev 設定（`127.0.0.1`、`0.0.0.0` 綁定、Argon2id `4096 KiB`／`time=1`、Argon2id 弱參），**無任何密鑰／憑證**；僅供對照，**已於 #72 依使用者裁定刪除**。**（本輪第五續位元級複核：`tests_backup/` 全 6 檔皆與倉庫內對應檔逐位相同，零唯一資料——已於 #72 裁定刪除。）**
6. **Lockfile**：`server/bun.lock` 已於 2026-12-10 以 `bun install --lockfile-only` 重新產生並**入庫**（bun 1.4.5、29 packages），`Dockerfile` 之 `--frozen-lockfile` 建置與 fresh clone 一致；`npm` 產物 `package-lock.json` 不存在、未產生。
7. **交付未 commit／未 push**：依 repo convention，`docs/`、`*.md`、`assets/` 維持 untracked；是否提交由使用者裁定。
8. **Docker build 未實際執行**：沙箱無 `docker` daemon；Dockerfile 為靜態審核＋測試 `Docker & doc parity` 斷言（`net.createConnection`／`030002b3`／`/health`，通過）＋`bun install --frozen-lockfile --production --dry-run` 驗證依賴解析（通過）＋`makeMultisvr.ts` CLI 實際產生並比對位元組（通過）；`docker build .` 與 compose 起服務須於具備 Docker 的環境驗證。

---

*本文件為 Phase 178 竭盡式盤點之權威清單；後續若發現新項目標，請更新本表並重跑 §H 驗證。*
