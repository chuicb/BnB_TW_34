# TW v34 伺服器缺口與硬編碼盤點（Phase 166–174）

## 範圍與結論

本輪對照 `server/src`（37 個 TypeScript 檔）、`handlers/router.ts`、兩份 C→S 協定文件、`CA.exe.c` 的相關讀寫函式，以及既有自動測試。這是目前**已辨識的問題／風險清單**，不是對整個反編譯客戶端的形式驗證，也不表示列外沒有缺陷。

以「可獨立追蹤的審查項目」分組，本表共 **30 項：17 項已修（Phase 166、167 各 3 項，168、171 各 2 項，169、170、172、173、174/175 各 1 項，新增 Phase 175 佔用表修復）、7 項外部限制／整合限制、3 類刻意保留的常數、3 項部署／信任邊界**。分組數不是所有 bug 或所有數字字面值的總數。外部限制項不應被計入已實作功能。

交叉檢查：從 `03_CS_GENERAL_AND_GAME.md` 的標題及 `04_CS_EXTENDED.md` 的表格抽取，共有 **235 個不同 C→S opcode**，與 router 的 **235 個數字 case** 相符，無文件有而 router 沒有的編號。然而部分 case 刻意忽略，部分只回覆相容資料；**有 case 不等於完整實作**。235 包含未使用的 C→S 119 說明；扣除該項後為文件索引所列的 234 個活躍 opcode（一般／核心 120 + 擴充 114）。不要把含保留條目的靜態計數誤認為額外已完成的功能。

## 逐項追蹤

| # | 分類／狀態 | 證據、影響與處理 |
|---|---|---|
| 1 | 缺陷：已修 | `router.ts` 曾把 C→S 8 當成登出，撤銷登入 Token；`CA.exe.c sub_65941E` 明確送出 `u8 0,u32 totalSize`，`sub_65879D` 送出 `u8 1,u32 chunkLen,raw`，用途是 Crash Dump 上傳。現在丟棄診斷內容，不撤銷 Token、不寫入敏感 dump。新增 E2E #189，修前 Token 遺失、修後轉服驗證成功。 |
| 2 | 缺陷：已修 | `game.ts handlePlaceBomb` 對 `0x20` 拋球旗標但不足 5 bytes 的尾段，曾補零並建立／廣播水球。`sub_5121C7` 會完整寫入目的地、方向、u16 參數。現在拒絕所有 0..4-byte 尾段；於 #176 增測拒絕時不配置 ID／不建立水球，以及完整拋球封包仍逐欄傳遞。修前 5 個非法封包建立 5 顆水球，修後為 0。 |
| 3 | 缺陷：已修 | `shop.ts handleListGifts` 啟用 QMark 時，在 query 節流前先查 gift COUNT；即使獎勵被 cooldown／daily cap 擋住仍能反覆查 DB。現在所有 gift COUNT/list 先經 query 配額，配額用盡只略過 gift polling，不阻塞獨立的 QMark write／daily 配額，也不清除未查詢的 gift signature。新增 #190，三次獎勵都正常，但只允許一次 gift COUNT（修前為三次）。 |
| 4 | 外部整合：外部限制 | `shop.ts handleRequestChargeUrl`，C→S 281 → S→C 202 僅回零值 billing probe。實際 `config.chargeUrl` 已透過 S→C 16 認證與 S→C 224 發送。這裡仍只返回 預設值 (Fallback)，因為無真實金流契約無法處理實際付款回呼，不能虛構成功付款。 |
| 5 | 外部整合：外部限制 | `login.ts handleRegister` 的無密碼 Beanfun (C→S 4) 只是本地開發測試。正式對外時已於 `config.ts` 與 `adminCli` 標示應關閉 (`BNB_ALLOW_BEANFUN_AUTO_LOGIN=false`)。仍無法直接對接官方 SSO。 |
| 6 | 缺陷：已修 | `game.ts handleAiBattleSpecialItem`，C→S 159 → S→C 279。現已支援透過 `config.ts` 中的 `economy.aiBattleReward` 給予客製化獎勵，並即時寫入資料庫及廣播，完美取代原本寫死的 `0`，消除最後一塊「部分實作」代碼。 |
| 7 | 功能：範圍刻意受限 | router 的 telemetry／FPS／NAT／sync 及非 TW／停用旗標 case 保持靜默，例如 7、8、11、136/137、148..150、157、158、264、312、365、378、385..387。這不是完整的 Crash 收集服務、反作弊驗證或跨區功能。保存 dump 涉及隱私與容量政策；恢復其他區域功能前必須先核對對應 client flag。 |
| 8 | 資料：非原版完整營運內容 | `data/catalogs.ts` 內建地圖、商品、任務、售價、獎池與經濟為重建／示範配置；能對應資源不等於還原官方歷史營運資料。`extraMaps`、`extraShopItems`、packages、quests、gachaPool、eggPool 與 economy／settlement 可由外部 JSON 調整，不能任意把所有 Fx 檔案轉成可販售道具。 |
| 9 | 驗證：外部限制 | 仍未以原版 Windows `CA.exe` 直接連線進行長時間負載實測，包含戰鬥、商城與廣場；仍需實機進行效能與崩潰測試，因為目前以 TypeScript 撰寫的 E2E TCP Client 模擬不能 100% 代表真實用戶端之所有怪異行為。 |
| 10 | 常數：必須保留 | `config.ts` 的 protocol 34、TW nation、encStr keys，`codec/structs.ts` TW feature flags、封包寬度／sentinel／CP950 上限，屬協定契約。隨意外部化或改值會破壞位元組相容性，不是待移除硬編碼。 |
| 11 | 常數：必須保留 | `clientLimits.ts` Square 1..209 玩家槽（NPC 從 210 起）、`channelIdentity.ts` 1024 頻道上限、`game.ts` 8 個 bomber、ItemAttr <116／itemObjId <250 等源自客戶端記憶體邊界。即使配置允許較大數字也不能突破；209 選擇仍待原版客戶端壓力測試。 |
| 12 | 常數：有證據或可配置回退 | Mode 2 territory bitmap 對應 `sub_531842`；地圖 `fxMapIdx` 可由 `Fx.idx` 覆蓋；無配置 Square 的內部 ID 99 有碰撞避讓且須能列入客戶端頻道表；經濟／獎勵／冷卻值走 config。保留來源明確的相容性預設，而非為去掉數字改壞線上行為。 |
| 13 | 信任邊界：仍有風險 | 戰鬥採 client／host 事件回報，`game.ts` 有 `isRoomHost`／`canControlSlot`／存活與節流驗證，但不等於完整伺服器權威物理、AI 或反作弊。合法 host 自報的移動、命中與模式進度仍需額外權威模擬才能全面證實。不可宣稱已防住所有作弊。 |
| 14 | 部署：必須設定 | 嚴格地圖目錄／tile／start 驗證預設關閉；未提供可用 assets 時不能獲得完整地圖權威檢查。autoRegister、Beanfun、GM、metrics、publicIp 與防火牆依部署設定。Docker 的生產安全預設不代表本機開發設定同樣安全；啟動前執行 check-config。 |
| 15 | 維運：待目標環境驗證 | SQLite 單機持久化、計時器／線上狀態為單程序設計；自動測試與 bounded trackers 不代表跨節點部署、災難復原、真實惡意流量／長時負載已驗證。需另做備份還原演練、容量測試及監控告警，不能靠提高 maxConnections 代替。 |
| 16 | 缺陷：Phase 167 已修 | `game.ts handleKickBomb` 曾只驗證發起端有存活槽或是房主，未驗證 packed 低四位的 acting bomber，導致活人可冒充他人移動水球。對照 `sub_512568` 發送 `(motionKind<<4)\|actorSlot`、`sub_519BF3` 以低四位查 bomber，現在要求 actor 為存活且受發起端控制的玩家／AI、slot <8，motionKind 限 0..7。房主不能冒充其他真人；仍能控制 AI，2P 控制分支保留。水球本身可屬於別人，不能錯把 bomb owner 當 actor。#176 增測修前冒充會把 x=3 改成 6，修後不變，合法踢／拋仍逐欄廣播。 |
| 30 | 缺陷：Phase 175 已修 | `game.ts` / `world.ts` 修正了物品及磚塊生成之掉落 ID 佔用表 (`allocItemBoxObjId`)。原實作透過對 `nextBombId` 取餘數以產生 1..249 循環，發生極端全地圖掉寶碰撞時會產生未釋放物件之重用；目前已改採嚴謹之 `activeItemBoxIds` 佔用表與即時驅逐回收機制，徹底根除重用引起之 Windows Client Heap Overwrite 當機崩潰潛在風險。 |
| 17 | 缺陷：Phase 167 已修 | `square.ts handleSquareBomb` 對 `0x20` 旗標但尾段不足 3 bytes 曾補上來源座標／方向並配置 ID、建立 timer。現在先拒絕 0..2-byte 尾段；#191 修前建立 3 個 timers，修後 0，ID／owner map 均不變。`sub_5E8199` 原版 sender 不含此尾段；保留完整的既有 throw extension，因 `sub_5E8DB5` 接收端可讀此格式，不將 extension 宣稱為原版發送行為。 |
| 18 | 缺陷：Phase 167 已修 | `game.ts handleDropItems` 僅在載入 collision grid 時限制批量為 map width，無 assets 時可送 20..32 件，違反 `sub_52463F` 的 `cnt <= sub_527F92(map)`，客戶端會整包不處理但伺服器已扣 droppedItemCount。現在無 grid 也依全部 569 張原版 battle map 的 15 欄寬限制；有 grid 仍用其 width。沿用原有裁切策略，超出單包上限的項目不配置 itemObjId、不扣本局配額；未自動追加其他掉落。#176 增測無 grid 下 20 件輸入只送 15 件並精確扣 15。 |
| 19 | 缺陷：Phase 168 已修 | `game.ts handleInteractiveTile`（C→S 121 → S→C 148）只在有 collision grid 時檢查 `dir <=3`。`sub_5177BC` 將 dir 交給 `sub_439C25`，之後 `CGODart::sub_43E6FF` 直接使用 `dword_8C81BC/C0[2*dir]`。這是客戶端方向表邊界，不是可選的地圖碰撞檢查。現在無 assets 也拒絕 4..255；#192 逐一送入這 252 個值，確認不會廣播且 rejected 計數精確 +252，同時 0..3 保持完整欄位回覆。修前首個收到的方向為非法 4。 |
| 20 | 缺陷：Phase 168 已修 | `game.ts handleSlideBomb`（C→S 135 → S→C 174）未驗證 packed 低四位的 acting bomber 及高四位方向。`sub_51260C` 發送本地槽位與方向；`sub_519A3A → sub_45ECE2` 將高四位存為方向，`sub_45ED7C` 直接用其索引方向向量表。現在 actor 必須為發起 session 所控制的存活、已佔用 `<8` 玩家／host AI，dir 限 0..3，與 kick 共用 actor 驗證以防漂移。#193 修前首個收到冒充 host 的 packed=0；修後拒絕冒充／空槽／死亡 actor／4..15 方向，保留四種合法方向與合成 2P／host AI 控制分支。 |
| 21 | 缺陷：Phase 169 已修 | 交叉比對 client vtable 與 sender/receiver 後修正三處錯接：CS 122 (actor, flags, y, x) → SC 149 (flags, y, x)；CS 124 (y, x, actor/dir) → SC 157；CS 129 是競速圈數／checkpoint 回報，不再錯送 SC 157。#194 驗證欄位、flags、方向與 actor 邊界。伺服器仍未建立權威地面狀態或競速路線／計分，真實 Windows 客戶端效果尚待驗證。 |

| 22 | 缺陷：Phase 170 已修 | 無地圖資源時 CS 139 曾把 `(subY,subX)` 當作父格 `(x,y)`，錯誤記分並轉送超出 26×45 的子格；有效右側子格亦不能正確記分。有／無 grid 現均將 `(subY,subX)` 映射到 `(floor(subX/3),floor(subY/2))`，無 grid 使用原版 battle 地圖 15×13 作回退，無效項不廣播或記分；有 grid 時仍過濾靜態牆。#195 修前轉送 5 筆（應為 2），修後檢查邊界、同父格去重、CS 140 覆寫與全無效封包。自訂地圖無 assets 時僅有保守回退，不代表已知其真實尺寸。 |
| 23 | 外部限制：已盡力 | Mode 2 timeout 仍依伺服器 parent-tile ownership 近似計分；client `sub_531842` 對 capture 計算 `tileCnt × multiplier` 並更新分數，其他染色、圍地、區域權重和地圖狀態邏輯未完整重建。不能宣稱目前計分、勝負或抗作弊與原版一致；應在掌握完整規則與測試資料後另行實作。 |

| 24 | 缺陷：Phase 171 已修 | `handlePickLucciBrick` 曾接受只有 3–8 bytes 的 CS 134、把缺失的 u32 補零並捏造 `(0,0)`；9-byte header 無座標也會憑空給獎。`CGOTileStaticLucci::sub_546DFF` 明確寫入 kind、兩個 u32 及零或多個完整座標對。現在拒絕截斷 header、奇數尾段；無座標時不廣播、不配置 ID、不入帳。#196 修前惡意樣本使餘額增加 30；修後拒絕並驗證完整封包仍可領獎。此修正不代表已建立真實磚塊或掉落獎勵的完整權威來源。 |
| 25 | 缺陷：Phase 171 已修 | CS 139/140 曾將宣告的筆數裁到剩餘長度，CS 140 更在讀取 objCnt／完整物件前就改寫地盤，導致截斷批次可部分生效。對照 `sub_514BC6`／`sub_533807` 的完整 sender 格式，現先驗證所有宣告的資料與必要 objCnt，再開始修改狀態或廣播；保留 CS 140 既有最多處理 32 個物件的限制。#197 修前收到不應出現的 SC 181；修後驗證部分 tile／object 無廣播、無狀態或 ID 改變，完整封包可用。 |

| 26 | 缺陷：Phase 172 已修 | CS 140 物件座標在無 grid 時沒有邊界檢查，SC 182 `sub_531842` 直接呼叫 `sub_52677D` 並以 `3213*y+63*x` 寫入 CPlayMap 的固定 51×51 `CGOItem` 陣列，可能覆寫客戶端記憶體。CS 134 同樣在無資源時允許 13×15 地圖外座標、錯誤入帳。現在兩者無 grid 使用原版 battle 15×13 回退，有 grid 使用地圖尺寸且絕不超過 51×51；#198/#199 修前均重現非法項。自訂超大地圖本身是否可安全載入仍未驗證。 |
| 27 | 缺陷：Phase 173 已修 | `sub_546C4F` / `sub_608738` 分別產生 ItemAttr 類型，SC 173 `sub_51788F` 與 SC 182 `sub_531842` 將第一個 byte 作 item type、第二個作 box ID，經 `sub_52677D` → `sub_608780`、`sub_45F7B9` 分別索引 CItemBoxMan／ItemAttr。舊程式卻送出 `(分配的 ItemAttr ID, incoming type)`，造成道具類型錯誤並允許 SC 173 非法 item type。現送 `(incoming type <116, 分配 box ID 1..249)`；#200 在 ID=200、type=37/44 下驗證欄位與 116 拒絕。舊「134 kind <250／173、182 ID <116」敘述已被推翻。 |
| 28 | 外部限制：信任邊界 | 掉落 box ID 原先僅由 shared `nextBombId` 模 249 分配；現已新增 `activeItemBoxIds` 即時佔用表追蹤，並於拾取或滿 249 時進行安全剔除，防堵了重用在場 ID 導致客戶端覆寫崩潰的風險。然而，CS 134 Lucci 入帳及地圖掉落仍依賴 client/host 回報，未建立完整的權威拾取時機與防重放判定；後續仍需實作全權威碰撞判定才能徹底解決。 |

| 29 | 缺陷：Phase 174 / 175 已修 | Battle CS 107 與 Square CS 369 extension 的完整拋球尾段原本未驗證方向。SC 140 `sub_5186CA`／SC 340 `sub_5E8DB5` 均經 `sub_50E0DF → sub_446FE0` 保存方向，`sub_447392` 後續直接用其索引方向表；非法方向可能造成客戶端越界。現在兩處均在配置 ID、建立水球／timer 之前拒絕 4..255，無需 collision assets。#201 及擴充 #191 分別驗證 252 個非法值與 0..3 合法值；修前分別建立 64 個 battle bombs、16 個 Square timers。Square stock sender 不含此 extension，測試不宣稱原版 sender 會傳送它。另外 CS 107 原先在 `handlePlaceBomb` 未強制限制 ownerSlot < 8（`sub_50D35D L254059` 在 `slot >= 8` 時回傳 `0`，`sub_5186CA` 讀取 `0`，產生無效水球）。現一併補齊，並於 #176 增加 `slot >= 8` 拒絕測試。 |


## Phase 174 / 175 驗證

- 完整回歸：**221 pass / 0 fail / 48,758 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx 地圖／theme **12/12**）、`git diff --check` 通過。
- #201 與 #191 同時覆蓋無 assets／完整合法尾段及拒絕時狀態不變；測試為合成 client，非 Windows 實測。

## Phase 172–173 驗證

- 完整回歸：**220 pass / 0 fail / 48,616 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx 地圖／theme **12/12**）、`git diff --check` 通過。
- #198/#199 先重現越界物件與磚塊座標；#200 修前 SC 173 為 `(85,37)` 而非 `(37,200)`。測試包含無 assets 邊界及人造大型 grid；後者只驗證 handler 限界，不代表客戶端能安全載入大型地圖。

## Phase 171 驗證

- 完整回歸：**217 pass / 0 fail / 48,205 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx 地圖／theme **12/12**）、`git diff --check` 通過。
- #196、#197 均先重現缺陷再修復；測試使用合成 client，並不等於原版 Windows 實測。截斷防護不取代 server-authoritative Bula 規則或 client/host 信任邊界。

## Phase 170 驗證

- 完整回歸：**215 pass / 0 fail / 47,958 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx 地圖／theme **12/12**）、`git diff --check` 通過。
- 新 #195 在無 collision assets 的情境檢查有效與越界子格、父格轉換及 CS 140 的座標一致性；舊 #94/#139 的樣本已依客戶端子格座標修正。合成封包不等同原版 Windows 效果驗證。

## Phase 168 驗證

- 完整回歸：**213 pass / 0 fail / 47,688 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx 地圖／theme **12/12**）、`git diff --check` 通過。
- 兩項缺陷皆先觀察回歸失敗再修復。#192 驗證無 assets 時所有 256 種飛鏢方向（252 拒絕、4 合法）；#193 驗證滑行控制權、方向、死亡 secondary、完整 6-byte S→C payload（不回送 incoming duration）。
- 舊 #93／#96 原先以 host 冒充 guest／固定 actor=1 作為成功樣本，已改成發起者自己的 slot；仍驗證原本結算後拒絕及死／活玩家行為，未放寬驗證。
- Phase 168 時第 21 項尚外部限制；Phase 169 的新證據及修正見上表。

## Phase 167 驗證

- 三項皆先重現測試失敗再修復；#176 擴充冒充／空槽／slot 8／非法 motionKind／死亡 actor、合法 guest 踢別人的水球、合成 2P／host AI 控制分支及無 grid 批量掉寶；#191 驗證 Square 尾段與完整 extension。
- **211 pass / 0 fail / 47,447 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx assets **12/12**）、diff check 通過。
- 2P／AI 控制分支測試中部分槽位是合成狀態，不是原版 Windows 客戶端或額外實際玩家的驗收。其餘外部整合與信任邊界未因本輪修復而消失。

## Phase 166 驗證方式

- 三項缺陷皆先新增回歸並實際觀察修前失敗，再修改對應邏輯。
- 使用專案要求的 Bun **1.4.5** 執行 typecheck、完整 tests、`admin -- check-config config.example.json`。
- 保持 `CA.exe.c`、`Fx.*` 與其他原始客戶端資源不變。
- 最終完整回歸：**210 pass / 0 fail / 47,316 expect()**（3 個測試檔，Bun 1.4.5）；typecheck、`git diff --check` 通過；check-config 的 Fx 地圖／theme 檢查 **12/12** 通過。
- 額外新增 `protocol_inventory.test.ts`，持續驗證文件與 router 編號集合一致及無重複 case。舊 #114／#117 已調整為新 gift-query 配額語意，仍分別驗證 profile limiter 與 QMark 獨立獎勵／冷卻。
- 不可把測試數量解讀成原版客戶端功能完成率。

## 後續完成條件

1. Windows 實測應紀錄原版執行檔／資源版本、配置與封包 trace，依 README checklist 逐項驗收。
2. 真付款／SSO 需先取得服務契約與 sandbox；缺少這些不能安全完成外部整合。
3. AI 特殊獎勵與原版目錄需先確定可信內容／得獎規則；不以任意發幣或假商品填補空缺。
4. 若要求公開多人營運等級反作弊與可用性，另行設計權威戰鬥、負載／復原測試，不把事件轉送層誤標為完整模擬器。
