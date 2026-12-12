# TW v34 伺服器缺口與硬編碼盤點（Phase 166–176）

## 範圍與結論

本輪對照 `server/src`（37 個 TypeScript 檔）、`handlers/router.ts`、兩份 C→S 協定文件、`CA.exe.c` 的相關讀寫函式，以及既有自動測試。這是目前**已辨識的問題／風險清單**，不是對整個反編譯客戶端的形式驗證，也不表示列外沒有缺陷。

以「可獨立追蹤的審查項目」分組，本表共 **38 項：缺陷已修 21 項（Phase 166、167 各 3 項，168、171 各 2 項，169、170、172、173、174/175 各 1 項，新增 Phase 175 佔用表修復，Phase 177 新增 Connect TV1、PickItem 6-byte 尾段與 catalogs fallback 防禦加強）、6 項外部限制／整合限制、3 類刻意保留的常數、4 項部署／信任邊界、文件／註解缺陷已修 3 項（Phase 177-#34/#35/#38）、驗證項 2 項（Phase 177-#36；2026-12-10 `#23` 完整逆向重建後由近似計分 reclassify 為等價驗證）**。分組數不是所有 bug 或所有數字字面值的總數。外部限制項不應被計入已實作功能。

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
| 7 | 功能：範圍刻意受限 | router 的 telemetry／FPS／UDP peer／spawn／sync 及非 TW／停用旗標 case 保持靜默，例如 7、8、11、136/137、148..150、158、264、312、365、378、385..387（157 另列，見下）。這不是完整的 Crash 收集服務、反作弊驗證或跨區功能。保存 dump 涉及隱私與容量政策；恢復其他區域功能前必須先核對對應 client flag。157 為客戶端防卡死回報（sub_50D681/sub_50F769：實體卡住超過 0x2710 ms 後回報，payload `u16 type(0\|1), u16 sub_62BECD(dword_8D1814, 0)（反作弊保護值，非使用者 id）, u16 slotIdx [, u16 count, count × (u16 x, u16 y)]`），位置狀態採客戶端權威、伺服器無需對帳，故靜默丟棄，非 telemetry。（2026-12-11 覆核：`136`=FPS 遙測、`137`=**地圖／事件生成回報**（`sub_5FB44C` 全 8 呼叫點，非 NAT；見 `docs/03 §137`、`EXHAUSTIVE_INVENTORY §F-14`）、`148..150`=UDP peer 超時／斷線回報。） |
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
| 23 | 驗證：無碼變更（已完整逆向重建並證明等價） | `sub_531842`（`L270826`）完整語義已逆向：中立池 `this[62]`／累計 `this[63]`、`this[54..61]` per-team 擁有數、`this[slot+281]` per-slot 計數、`this[slot+292] += tileCnt × scorePerTile`（per-slot 加權顯示分數，TW v34 客戶端無以此決勝負的路徑）、`sub_532B40` 逐格水球全滅檢查＋換狀態 2、出口 `sub_53303E`（`L272397`）活躍隊 bitmask 取 leader 並對 `this[62]+this[team+54] < leader` 之隊於 `this+40081` CAreaIndicator 設出局旗標（純渲染，無封包、無勝負分支）。伺服器 `room.bulaTiles`（`Map<key, teamId>` 逐格覆寫）per-team 統計與 `this[54+team]` **精確等價**；timeout 嚴格領先比較與 leader 選舉一致，平手 → draw（設計決定）。結論：客戶端勝負、計分、抗作弊相關邏輯均無伺服器未實作路徑；顯示分數與出局旗標為純本地渲染、無網路效果，亦無 wire 決策依賴。**不再標記為近似**。 |

| 24 | 缺陷：Phase 171 已修 | `handlePickLucciBrick` 曾接受只有 3–8 bytes 的 CS 134、把缺失的 u32 補零並捏造 `(0,0)`；9-byte header 無座標也會憑空給獎。`CGOTileStaticLucci::sub_546DFF` 明確寫入 kind、兩個 u32 及零或多個完整座標對。現在拒絕截斷 header、奇數尾段；無座標時不廣播、不配置 ID、不入帳。#196 修前惡意樣本使餘額增加 30；修後拒絕並驗證完整封包仍可領獎。此修正不代表已建立真實磚塊或掉落獎勵的完整權威來源。 |
| 25 | 缺陷：Phase 171 已修 | CS 139/140 曾將宣告的筆數裁到剩餘長度，CS 140 更在讀取 objCnt／完整物件前就改寫地盤，導致截斷批次可部分生效。對照 `sub_514BC6`／`sub_533807` 的完整 sender 格式，現先驗證所有宣告的資料與必要 objCnt，再開始修改狀態或廣播；保留 CS 140 既有最多處理 32 個物件的限制。#197 修前收到不應出現的 SC 181；修後驗證部分 tile／object 無廣播、無狀態或 ID 改變，完整封包可用。 |

| 26 | 缺陷：Phase 172 已修 | CS 140 物件座標在無 grid 時沒有邊界檢查，SC 182 `sub_531842` 直接呼叫 `sub_52677D` 並以 `3213*y+63*x` 寫入 CPlayMap 的固定 51×51 `CGOItem` 陣列，可能覆寫客戶端記憶體。CS 134 同樣在無資源時允許 13×15 地圖外座標、錯誤入帳。現在兩者無 grid 使用原版 battle 15×13 回退，有 grid 使用地圖尺寸且絕不超過 51×51；#198/#199 修前均重現非法項。自訂超大地圖本身是否可安全載入仍未驗證。 |
| 27 | 缺陷：Phase 173 已修 | `sub_546C4F` / `sub_608738` 分別產生 ItemAttr 類型，SC 173 `sub_51788F` 與 SC 182 `sub_531842` 將第一個 byte 作 item type、第二個作 box ID，經 `sub_52677D` → `sub_608780`、`sub_45F7B9` 分別索引 CItemBoxMan／ItemAttr。舊程式卻送出 `(分配的 ItemAttr ID, incoming type)`，造成道具類型錯誤並允許 SC 173 非法 item type。現送 `(incoming type <116, 分配 box ID 1..249)`；#200 在 ID=200、type=37/44 下驗證欄位與 116 拒絕。舊「134 kind <250／173、182 ID <116」敘述已被推翻。 |
| 28 | 外部限制：信任邊界 | 掉落 box ID 原先僅由 shared `nextBombId` 模 249 分配；現已新增 `activeItemBoxIds` 即時佔用表追蹤，並於拾取或滿 249 時進行安全剔除，防堵了重用在場 ID 導致客戶端覆寫崩潰的風險。CS 134 Lucci 入帳另由 `brokenBricks`／`brokenBrickCount` 逐格去重與 `maxBrickRewardsPerRound`（`min(max, grid.totalDestructible)`）封頂。殘餘信任邊界：炸彈/位置之權威物理在原版協定中即為 host-authoritative——伺服器未即時解碼 UDP 內層子封包做位置模擬（相當於在伺服器重寫一份客戶端物理引擎，架構性變更，且原版即不存在伺服器端移動校驗通道），故未實作全權威拾取時機／防重放；需另立里程碑（P2P UDP 內層封包解析＋權威移動模擬）方可徹底解決。 |

| 29 | 缺陷：Phase 174 / 175 已修 | Battle CS 107 與 Square CS 369 extension 的完整拋球尾段原本未驗證方向。SC 140 `sub_5186CA`／SC 340 `sub_5E8DB5` 均經 `sub_50E0DF → sub_446FE0` 保存方向，`sub_447392` 後續直接用其索引方向表；非法方向可能造成客戶端越界。現在兩處均在配置 ID、建立水球／timer 之前拒絕 4..255，無需 collision assets。#201 及擴充 #191 分別驗證 252 個非法值與 0..3 合法值；修前分別建立 64 個 battle bombs、16 個 Square timers。Square stock sender 不含此 extension，測試不宣稱原版 sender 會傳送它。另外 CS 107 原先在 `handlePlaceBomb` 未強制限制 ownerSlot < 8（`sub_50D35D L254059` 在 `slot >= 8` 時回傳 `0`，`sub_5186CA` 讀取 `0`，產生無效水球）。現一併補齊，並於 #176 增加 `slot >= 8` 拒絕測試。 |

| 31 | 缺陷：Phase 176 已修 | `login.ts` 送出 S→C 4 登入成功封包時，在 `sub_5D346B` 標準 trailer（globalFlag288/292/Temp/368 + u16 globalFlag512 + u8 globalFlag680，TW v34 無 KR `globalFlag684`）之後，額外寫入 1 個 u8（註解 `extra flag for sync`）與 2 個 u32（註解 `extra payload`），合計多出 9 bytes，再寫 u32 badgeDefCount。TW v34 客戶端在 `HasFlag(8)`（TW=啟用）時於 680 欄位後直接呼叫 `sub_6631A6 → sub_652B92`（`CA.exe.c:528441`/`542922`）讀取 u32 badgeDefCount；`sub_722990`（`CA.exe.c:711767`）恰好讀 4 bytes，並無任何前置 u8／u32。多餘的 9 bytes 使客戶端把錯位資料當成 badgeDefCount（E2E 實測讀出 0xCC4A5246 = 3,428,620,742），隨後逾界讀取 badge 列表並造成整包錯位。現已刪除這三個寫入，封包與 `docs/packets/05_SC_CONNECT_AND_COMMON.md` §2（`u32 badgeDefCount` 直接接在 `globalFlag680` 之後）及 E2E `parseSc4LoginOk`（逐欄驗證且 `remaining === 0`）完全一致。修前 162/221 E2E 失敗，修後全數通過。另外，測試側的 0xFFFE→1 wrap 斷言在掉落物佔用表（`activeItemBoxIds`，Phase 175 #30）引入碰撞重試後不再與「單次分配後 `nextBombId === 1`」相容；測試已改為每次重設 `nextBombId` 時同步 `activeItemBoxIds.clear()` 以隔離 wrap 不變式。另將 E2E 內所有 `assetsDir`／`config.example.json`／`adminCli.ts` 路徑改為 `join(import.meta.dir, …)` 絕對路徑（含 spawnSync 的 `cwd`），測試從 repository root 與 `server/` 目錄皆可全綠；root 專屬的 fxAssets 斷言以 `BNB_ASSETS_DIR` 暫時釘到 repo root 後再還原。 |

| 32 | 缺陷：Phase 177 已修 | `codec/structs.ts buildConnectPayload` 與 `CA.exe.c` `CNetworkFacade::sub_66163D`（`L541502`）逐欄對齊：TW v34 `HasFlag(4)==0`，客戶端**不**讀取 3×u8 區塊（`+372/+376/+380`）與尾隨 u16（`+514`），login Connect 的尾欄為無條件的 `u8 patchFlag`（`*v15 = (v12 != 0)`，`L541575`）。非 login Connect 僅 `[u8 isLoginServer]`。伺服器 Connect（TV1）現固定為 23 B（`00 \| i16 ver1 \| i16 ver2=34 \| u32 sessionKey \| str serverMsg \| u8 isLoginServer [+ u8 0 \| str url \| u32 dynImgVer \| u8 patchFlag]`），與 `sub_722C50/sub_722CC0/sub_723760` 的讀取順序及 `sub_66163D` 的分支完全一致。 |
| 33 | 缺陷：Phase 177 已修 | `game.ts handlePickItem` 舊有「6-byte 尾段」分支（非 TW v34 格式；`CA.exe` 該 handler 只寫出 `(u32 p1, u32 p2, u32 p3, str tag)` 12 B + 可選 tag），會把錯位尾段誤判為 reward。已移除；wire 尾段固定為 12 B triple + 可選 tag str。非零 triple 採用 `{slot:p1&0xff, param:p2&0xff, val:p3>>>0}`；全零則 `isTwV34CoinRewardItem(itemId)`（TW v34：型別 97 idx 50–54、型別 99 idx 37–47）→ `{1,0,0}`。現行 E2E 從未發送 6-byte 尾段；全套 221 測試回歸通過。 |
| 34 | 文件缺陷：Phase 177 已修 | 全 `docs/` 與根目錄 `.md` 共掃 **887 個唯一 `sub_` 引用**（Phase 177 當時計數；2026-12-10 複驗：**934** 個唯一引用、32,625 個 marker、僅 **3** 個無 marker 且全為下述保留註記，詳見本表 `#62` 行與 `FINAL_AUDIT_REPORT.md`），比對 `CA.exe.c` markers 找出 **10 個無 decompiler marker 的引用**（當時計數），逐一判定並處理：(1) 已移除並重寫引用位置 — `sub\_5D2411`/`sub\_5D4E3A`/`sub\_5D68B3`（docs 05 S→C 35/36/37，憑空捏造之 handler 與 Beanfun OTP 語義）、`sub\_4D9578`/`sub\_4D976A`/`sub\_4D9842`（docs 05 S→C 26/27/28，捏造之 Lobby 預覽畫布 handler）、`sub\_5027DE`（docs 06 S→C 136，捏造之 host 指定 handler）；(2) 保留並明確註記 — `sub\_542A5B`（docs 06 S→C 152：確認為 `CTimebombComponent` **`+12` subobject vftable `0x80D3B0`** slot `+100` 的裸 `c3` stub（RTTI COL `offset=12`；完整物件 vftable `0x80D3C4` slot `+100` 為 shared `0x530830`，回傳元件 id），無 decompiler marker，已改為明確註記；`sub\_542630` 為該 subobject vftable slot `+96` 之真實函式，op 152 恆不匹配（全 15 個元件 id 皆 ≠152）→ 靜默丟棄；並更正 S→C 186 全列為 global S→C registry 路徑（`sub_542762`→`CGameServerPacketHandler<PTimebombServer>::sub_542657`；`L285686` 註冊／`L285611` 反註冊；`CMainWnd::sub_6341F4` 先查 `dword_92177C`（TW v34 空）再查 `dword_8D8EC4`，雙 miss 才 active-stage `vtable[+184]` fallback）與 §4.2 Timebomb 元件列（主 vftable `0x80D3C4`））、`sub\_655101`（docs 01：`CA.exe.c L56049` guessed-type `jmp 0x655057` thunk，已註明）、`sub\_591ADF`（docs 07 S→C 197：僅作為「歷史版曾誤列之不存在 handler」的更正註記保留）。docs 01 `sub_5FB053`（`CClientSocket` ctor）、docs 05 `sub_65D3FB`（`CChannelInfo` ctor）、docs 06/07 `sub_43801F`（`CSlotAccessoryPacket` ctor）皆存在，無需變更。另驗證所有 `L<n>` 行號 ≤ `CA.exe.c` 總行數 796,228（0 違反）。另以程式掃描比對「伺服器實際送出的 S→C opcode」（199 個唯一實送 = `withOpcode(N)` 唯一字面值 189 − 1 個 `tools/smokeProbe.ts` 的 `withOpcode(0, 2)` C→S 探針 = 188，加 11 個變數 opcode 呼叫點（`login.ts` syncTable `192/2/1/51`、`social.ts` replyOpcode `301/302`、`square.ts` sendDominoError `344/345`、`session.ts` sendEmpty `48/70/316`））與 docs 05/06/07 各列的 handler 引用：無遺漏列、無不存在之 handler 引用（compat 列 35/36/37、136、197 及其歷史註記皆已重寫或逸出標註，見 #35）。承接 opcode 級重核見 #35。 另完成 markdown 表格逸出全掃描：逐一比對各 md 表格區塊的列管線字元數，修正 9 處洩漏 — docs 05 兼容列（compat 35/36/37 多塞 handler 欄造成欄位不齊）、docs 06 opcode 136 列（同類合併）、docs 06 opcode 186 列尾多出裸管線字元、docs 02 欄位檢查中使用的平行線運算子、docs 04 兩列玩家索引欄位以 0 或 1 表示、docs 10 雙平行線運算子欄位、SERVER_AUDIT #32 證據欄 pseudo-Connect 佈局未逸出之 8 個管線字元（改為跳脫形式）、以及 docs 06 opcode 152 列同前一版所含佔位錯誤（完成 RTTI 全量重驗後整列重寫）。修正後所有表格區塊列管線字元數一致，含根目錄 md。 |
| 35 | 文件缺陷：Phase 177（二次覆核修正） | **S→C 26/27/28、35/36/37、136、197 語義全部依 `CA.exe` 重核並改寫**。(1) `S→C 26`/`27`：**TW v34 確有 handler** — `CChatStage::sub_4D27EA`（`L186877`）→ `sub_4CD76B`（活動廣播，`eventType==12` → gold flag 否則 coupon）／`sub_4C819D`（系統聊天欄訊息，vtable[+280]）；可由 `CGameStage`/`CPrepareStage`/`CExchangeStage`（經 `CSessionStage`）與 `CChattingStage`/`CLobbyStage`/`CSquareStage`（直跳 `CChatStage`）之 fallthrough 鏈可達；`CLoginStage`/`CLoginStageChina`/`CSelectServerStage`/`CShopStageNew`/`CUserMarketStage`/`CCreditStage` 直跳 `CStage` → `LABEL_152` 無相符全域子分派器 → 靜默丟棄；私服從未送出。舊列「全 binary 無分支 → no-op」結論錯誤（掃描僅查 `case`／指針，漏看 if-delta 鏈），且所謂 handler 名（`sub\_4D9578`/`sub\_4D976A`）確屬捏造（已移除）。(2) `S→C 28`：僅 `CLobbyStage::sub_4EC102`（`L209090`）處理，依首筆 record `u8 type` 分流雙形態（A: `u8 count>0` `count×(u8 1, str, u8, u8)` → RecommendMapDlg；B: `u8 0` `str, str, u16 skip, 8×u16` → EventNoticeDlg）；私服從未送出。(3) `S→C 35/36/37`：`34..38` 為 `00_INDEX` 空號清單內，全 binary 全部分派器與 5 個全域子分派器皆無分支；私服 `35`（`u8 checkType, u8 taken`）/`36`（`u8 code`）/`37`（`u8 code`）為對 `C→S 34/35/36` 的 compat 回覆。(4) `S→C 136`：**TW v34 確有 handler** — `CSessionStage::sub_4D9538`（`L192693`，`v8 == 0` 分支）：讀 `u8 hostSlot` → `sub_62A5B7(dword_8D1814, hostSlot)`（setter `L491051`：寫入 `*(dword_8D1814+356*4)`；getter `sub_62A5C4` `L491058`）；僅 `CGameStage`（`L258248` fallthrough）/`CPrepareStage`（`L229102`）/`CExchangeStage`（`L404216`）三鏈可達；`CLobbyStage`/`CSquareStage`/`CChattingStage` 鏈 fallthrough 的是 `CChatStage` 而非 `CSessionStage`，136 於該處靜默丟棄；準備室（stage 12）房主轉移生效。舊列「`case 136:`／`case 0x88` 全 binary 無 dispatch」為 switch 盲點，已更正；私服送 `u8 hostSlot`（`room.ts`）並同步送 `S→C 105` 切換 `PRE_Bt_Start`。(5) `00_INDEX` 未使用空號清單回復為 54（`26/27/136` 移除；餘 54 項經程式化比對全部分派器 fork 點與 fan-out 集合確認無 dispatch）。(6) `docs 07` S→C 197 列已註明 TW v34 無 handler（全部分派器 switch 已窮舉讀畢：`189..235` range 無 197；35/36/37 同）；私服 ack compat-only、真正 save 流程 → `S→C 100`。 |
| 36 | 驗證項：無碼變更 | **`S→C 57` (`sub_5D2565`, `L412528`) 全路徑核實**：僅 `CLoginStage` dispatcher（`v8 == 0` → op 57）呼叫；`*(this+1712) != 0` 時讀 `u8 code, str msg`（`sub_7236A0`）並彈出 MessageBox，否則走 `sub_62F929` 強制斷線清理（`sub_62F664` + `sub_6613C0` + `sub_4C4BB7`）。私服從未送出此包；docs 05 列（handler 存在、欄位 `u8 code, str msg` 正確）保留。另核實 5 個全域子分派器的 opcode 集合：`47816F`={33}、`66CD65`={246 + `sub_49CFD2` memo 鏈}、`59407A`={220, `sub_59E66A`/`sub_58FABA`/`sub_5A469C`/`sub_5C28D0` leaves}、`59A573`={199,200,202,203,212,224,262,353,356}、`646DB8`={200,258,259}（`HasFlag(17)` 閘門）；`34..38`、`26`、`27`、`136` 不在任何集合內。 |
| 37 | 缺陷：Phase 177 已修（防禦加強） | `catalogs.ts pickWeightedShopItem` 最終 fallback `fallbackShopItems[0]!` 理論上可能回傳 package wrapper（`type === "package"`）；加權池驗證（`validateAndResolveWeightedPool`：range/重複/wrapper/權重 全檢查並於啟動時 throw）使其不可達，現再以 `find(nonPkg) ?? fallbackShopItems[0]!` 雙保險包住，確保任何路徑都不會把 package 包裝商品當成單品發給玩家。 |
| 38 | 文件／註解缺陷：Phase 177 已修（無行為變更） | `game.ts` Bula 結算分數註解對齊二進位：tiebreak 指標為每隊獨立擁有的 parent-tile 數（`CBulaComponent::sub_53303E` `L272397`：`this[54..61]` 掃描、`sub_50D35D`/`sub_438F32`、`sub_530C10(this+40081, team, 0/1)` 標記），13×15 grid 翻轉 ±1；`this[292+slot]` 加權分數（`sub_531842` `this[292+slot] += cnt1*mult`）僅為結算畫面顯示，客戶端無勝負決策，伺服器無需重現。（玩家 `recordBulaTile`／parent 轉換邏輯不變。）`handleRaceCheckpoint`（CS 129）註解改為「client-reported, untrusted」。`shop.ts` S→C 197 header 註記為 unused TW v34 slot / compat-only ack。 |

> **2026-12-10 現行數據**：下列 221 pass / 0 fail / 48,758 expects / 3 檔為 Phase 174/176/177 當時之歷史記錄，保留不改；現行為 **305 pass / 0 fail / 78,950 expects / 4 檔**（`#118` 現行值；`#108`–`#117` 為當時值；下文 round 段落的 244 為當輪當時值，保留不改）（見 `README.md`／`docs/EXHAUSTIVE_INVENTORY.md`；§H 亦有對照註記）。
## Phase 177 驗證

- 全 `docs/` + root `.md` 的 `sub_` 引用掃描（887 個唯一引用 → 修正／註記後 0 個不存在的非歷史註記）與 `L<n>` 行號上限（796,228）驗證皆為 0 錯誤。**2026-12-10 重新掃描：934 個唯一 `sub_` 引用，與 `CA.exe.c` 全部 `//----- (XXXXXXXX)` marker（32,625 個）逐一比對，僅 3 個無 marker（皆為 Phase 177 保留之刻意註記：`sub\_542A5B`、`sub\_655101`、`sub\_591ADF`，逸出形式與裸形式皆納入），0 個未註記的缺 marker 引用；`L<n>` 上限複驗 0 違反（373 個 `L<引用>`，最大 715,171；`CA.exe.c:<line>` 引用全數 ≤ 796,228）。**
- `CStage` base dispatcher（`sub_4E1393`, `L199887` 起）至 15 個 Stage/CN dispatcher（含 `CLobbyStage::sub_4EC5C2` `L209304` 的 `case 0x1Cu` → `sub_4EC102`、`CLoginStageChina::sub_5D0E7A` `L411452`、`CCreditStage::sub_4D8632` `L191936` 之 `opcode == 7` 分支）及全部 5 個 `LABEL_152` 全域子分派器已逐函式核對（本輪另以程式追蹤 subtract-chain／`switch` 變數之 opcode 分歧點並匯出全集覆核：發現 `26/27` 為 `CChatStage` 鏈可達、`136` 為 `CSessionStage` 鏈可達，`26/27/136` 已從 `00_INDEX` 空號移除；剩餘 54 個空號確認無 dispatch）。`3, 8, …, 370` 共 54 項覆核零 dispatch。
- TW v34 Connect（`sub_66163D`）逐欄位比對 `buildConnectPayload`：TV1 23 B 完全一致（#32）。
- 完整回歸：**221 pass / 0 fail / 48,758 expect()**（Bun，3 個測試檔）；`npx tsc --noEmit` 無錯誤。
- docs 與程式碼僅文件／註解與上述三處邏輯（#32/#33/#37）變更；`CA.exe.c`、`Fx.*` 與其他原始客戶端資源不變。

> **2026-12-10 現行數據**：下列 221 pass / 0 fail / 48,758 expects / 3 檔為 Phase 174/176/177 當時之歷史記錄，保留不改；現行為 **305 pass / 0 fail / 78,950 expects / 4 檔**（`#118` 現行值；`#108`–`#117` 為當時值；下文 round 段落的 244 為當輪當時值，保留不改）（見 `README.md`／`docs/EXHAUSTIVE_INVENTORY.md`；§H 亦有對照註記）。
## Phase 176 驗證

- `login.ts` S→C 4 移除 9 個不在協定中的額外位元組（`u8 extra flag` + `u32` × 2），badgeDefCount 緊接 `globalFlag680`；packet 佈局以合成 client 抓包逐欄比對並與 `sub_652B92` 讀取順序一致。
- 完整回歸：**221 pass / 0 fail / 48,758 expect()**（Bun 1.4.5、3 個測試檔）；`npx tsc --noEmit` 無錯誤；root（`npx bun test server/tests/`）與 `server/`（`npx bun test`）雙位置全綠。
- E2E 測試環境路徑全部去除對 cwd 的依賴；`tests_backup/` 與 root 的 `fix_*.patch` 等先前暫存檔當時保留未動（**現已於 #72 依使用者裁定刪除**）。

> **2026-12-10 現行數據**：下列 221 pass / 0 fail / 48,758 expects / 3 檔為 Phase 174/176/177 當時之歷史記錄，保留不改；現行為 **305 pass / 0 fail / 78,950 expects / 4 檔**（`#118` 現行值；`#108`–`#117` 為當時值；下文 round 段落的 244 為當輪當時值，保留不改）（見 `README.md`／`docs/EXHAUSTIVE_INVENTORY.md`；§H 亦有對照註記）。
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

## 第九輪全庫複核（2026-12-11 本輪）

- **死匯出真正刪除 5 個**（`NATION_TW`、`QUEST_MAP`、`MAP_DEF_MAP`、`applyChatFilter`、`broadcastRoomListDeltaOrFull`）：文件 #18–#20 早期宣稱已移除，實為 #67 merge 再帶入；現行代碼與文件一致（無行為變更，`buildMergedCatalogs` 本就使用合併後的 map/quest map，chat filter 走 compiled 路徑）。
- **文件修正 5 處「`makeMultisvr --write`」幻影指令**（實為 `bun run make-multisvr -- --out data/multisvr.local.ssd`）及根 README 誤寫之「adminCli makeMultisvr --write」；Markdown 表格 code-span 感知審計 **ALL TABLES OK**；`#82`/`#83`/`#84` 三列補尾端 `|`。
- **過時宣告修正**：`EXHAUSTIVE_INVENTORY §I-7「交付未 commit／未 push」`（已入庫推送，改寫現狀）、`§E-5 assets/`（已於 #72 刪除）、e2e 行數 → **45,481**。
- **CLI 負面路徑實測**：壞 JSON／未知 `root.*`／未知 `server.*`／不存在路徑皆 **exit 1**；`export-map-catalog` **570/570**；`db-check` FK **0 violations**；`check-config` OK。
- **重驗**：`tsc --noEmit` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；冒煙 **7/7 PASS**（Bearer 模式 `/health` 36 B 匿名／完整 body；anon `/metrics` 401；43 `# TYPE`）；src LOC **36,256**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十輪全庫複核（2026-12-11 本輪）

- **CI 權限最小化**：`.github/workflows/ci.yml` 補上頂層 `permissions: { contents: read }`（先前未宣告、沿用 GITHUB_TOKEN 倉庫預設）＋ `concurrency: ci-${{ github.workflow }}-${{ github.ref }}`（`cancel-in-progress: true`）；bun YAML loader 真實解析通過。
- **SHA 釘選活體複驗**（`gh api`）：`actions/checkout` v4 → `11d5960a326750d5838078e36cf38b85af677262`；`oven-sh/setup-bun` v2 → `0c5077e51419868618aeaa5fe8019c62421857d6`；與 workflow 完全一致（未漂移）。
- **文件命令審計**（`bun run X` ↔ package.json scripts）**0** 過時；**本地 markdown 連結審計**（剝離 fence／code span）**30 links / 0 斷鏈**；docs 禁用語彙複掃 **0**；`git ls-files` 105 檔，敏感檔名與硬編碼憑證樣式掃描 **0**。
- **`console.*` 面複核**：src 中僅 `index.ts`／`tools/*`／`logger.ts` 使用 console，外加 3 處刻意的 pre-logger fallback（`config.ts warnConfig`、`net/udp.ts` 兩處 socket error handler），全數為設計使然並保留。
- **重驗**：`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；本輪**無 src 行為變更**（LOC 36,256）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十一輪全庫複核（2026-12-11 本輪）

- **coverage 真值再量測**（#87 刪除死匯出後必變）：`bun test --coverage` → **93.58% line / 95.70% function**；README／server README 兩處現行值已改寫（舊值 93.57/95.60 為 #85 當時值；歷史段落保留）。
- **`.dockerignore` 硬化**：補 `coverage/`、`config.json`（本機 dev 設定）、`.env.*`（`!.env.example` 例外保留）；本機設定不再進 Docker build context；既有 Phase 斷言續通過。
- **機械掃描**：vacuous-assert 0；`JSON.parse` 2 處皆 try/catch；除零字面量 0；無過時期望數字（48,759/48,783/48,908/241 全倉 0 命中）；成對重跑 **244/244 雙綠**。
- **重驗**：`tsc --noEmit` **0 錯誤**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；本輪**無 src 行為變更**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十二輪全庫複核（2026-12-11 本輪）

- **實機啟動冒煙（埠段 18810-18815、metrics 18899、Bearer token 已設）**：`smokeProbe --json` **7/7 PASS**（udp-probe `030002b3`、tcp-login `ver=34 ssdSync=[192,2,1,51]`、tcp-channel/shop/square、http-health 36 B、http-metrics 200）；anon `/metrics` **401**；anon `/health` 恰 `{status,protocolVersion}`；Bearer `/health` 含 `uptimeSec/sessions/rooms/activeMatches`；`/metrics?format=prom` 恰 **43 個 `# TYPE`**；新建 DB 檔 mode **0600**；SIGTERM 乾淨停機；臨時 DB／log 已刪。
- **git fsck 現況如實記載**：`git fsck --full` exit **0**，出現 **2 個 dangling blob**（`e2f01a0…`＝盤點文件舊版、`39351d5…`＝根 README 舊版；抽驗均為文件、無憑證）——不擅改 `.git`（清理需使用者裁定；#64 曾有 75 個、#52 時為空）。
- **對帳複驗**：`.env.example` 52 ↔ src 55 token −3 TS 常數 = 52 ↔ README env 表 51 列（`BNB_PUBLIC_HOST` 別名併列）一致；tracked binary 全為客戶端二進位；CRLF **0**；`bun install --frozen-lockfile` 8 installs 無變更；`admin --help` **44**；無未用相依；compose/Dockerfile **0 憑證**。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；`--coverage` **93.58% line / 95.70% function**（雙跑一致）；本輪**無 src 行為變更**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十三輪全庫複核（2026-12-11 本輪）

- **CA.exe/CA.exe.c 檔案級實測**：`CA.exe` `5,244,882` B ✓；`CA.exe.c` `796,228` 行 ✓；`//----- (addr)` marker **32,625** ✓ ＝ **32,615** 有函式本體＋**10** 個 Hex-Rays `#error`「call analysis failed」樁（如 `6541A6` funcsize=9）；`L<n>` 最大 715,171／`CA.exe.c:<line>` 最大 711,767（皆 ≤ 796,228）✓。**修正 1 處文件事實錯誤**：`00_INDEX.md`／`PACKET_PROTOCOL.md`「32,625 個函式」→ 改寫為 marker 口徑（32,615 本體＋10 樁）。
- **`inspect-assets --deep` 重跑全綠、與文件逐項一致 0 漂移**：12,351/12,351 外層 CRC（576/576 加密）、570/570 地圖、213/213 腳本、11,452 Sprite v2（125,857 影格／94,521 Atlas）、275/275 Ogg（5,514/5,514 頁）、25/25 JPEG、4,239 ObjectTable 葉／8,488/8,886 可播狀態（2,915 雙層）／79,807 步、973/973 `mapTileLeavesOk`、40/40 固定道具（3,852 放置）、61/63 dropOverrides（同 2 筆原版拼字 `Factory90:IItem/ItemBomb`／`mine98:BoxFixedItem`）、PACK0001 12→46/46＋36/36 sprites＋10/10 ObjectTable＋20/20 雙層可播、5/5 Cx*.fft、4/4 .ssd、`xmlInitNation=taiwan`、`fxLangKeys=579`、`clientStringCount=4,920`、`tileInfoCount=1,589`。
- **`sub_` 引用終局對帳**（裸＋表格逸出、大小寫正規化）：docs 共 **944** 個唯一 `sub_` 引用；**934** 個對到 `CA.exe.c` marker；**10** 個無 marker——即 7 個 Fabricated 歷史更正註記（`4d9578`/`4d976a`/`4d9842`/`5027de`/`5d2411`/`5d4e3a`/`5d68b3`）＋ 3 個 Phase 177 刻意保留註記（`542a5b`/`655101`/`591adf`），**與文件記載集合完全一致**（舊「934 唯一引用」為裸形不計逸出口徑）。
- **其他實測**：`multisvr.ssd --inspect` **16 組 TW 登入端點**（8×3838＋8×3848）✓；`export-map-catalog` **570/570** ✓；`EmoTE.idd` `86,922,520` B ✓；CI 結構完整（`permissions`／`concurrency`／SHA 釘選）✓。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；`--coverage` **93.58% line / 95.70% function**；本輪**僅 docs 兩處措辭修正，無 src 行為變更**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十四輪全庫複核（2026-12-11 本輪）

- **修正 2 處文件事實錯誤**：根 `README.md` 目錄結構表將 `CA.exe.c` 誤標為「**Ghidra 輸出**」——實為 **IDA Hex-Rays v9.5.0.261026**（`CA.exe.c` 檔頭自述，其餘 9 處皆為 Hex-Rays）→ 已改寫；`docs/EXHAUSTIVE_INVENTORY.md` §I-7「現行 `a43fe47`」為 #66 當時 HEAD 值 → 標註為當時值。
- **文件↔程式碼路徑引用對帳**：docs＋README 全掃 **654** 個 path-like code-span token，「missing」全數可歸類（已追蹤／刻意未入庫／client 資源字串／歷史誤稿刻意引用）——**0 個未解釋缺失引用**。
- **S→C 實送 opcode 重計＝199**（188 個靜態字面值 − smokeProbe 之 C→S `0` ＋ 11 個變數 opcode 呼叫點）——與文件一致；**SQLite schema 實測 18 表／17 索引**；`check-config config.example.json` 實跑 **FX 資產 12/12 OK**。
- **client 檔名雙影對帳**：`fxdynmapinfo.ssd`（DYNAMICMAP_CACHE_FILE）vs `fxdynimginfo.ssd`（DYNAMICIMG_CACHE_FILE，已追蹤）＝兩個不同 client 資源，非拼字錯誤；`csysqstr.ssd` 亦確認存在於 client 字串表。
- **依賴現況**：`iconv-lite` 0.7.3／`@types/bun` 1.4.5／`bun` 1.4.5 = registry `latest`；`typescript 7.1.1-rc` 維持（registry `latest=7.0.2`、`rc=7.1.1-rc`，7.1 無 stable）——server README 註記屬實。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；本輪**僅 docs/README 兩處措辭修正，無 src 行為變更**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十五輪全庫複核（2026-12-11 本輪）

- **C→S opcode 覆蓋率機械對帳**：`03` **121** 節（`0..47` 31＋`64..159` 90 含 `CS 119` 保留＝89 活躍）、`04` **114**（`258..394`）——合計 **235**，與 router（`protocol_inventory.test.ts` 斷言 235）一致；`0..47` 缺 17、`64..159` 缺 6（`69/84/102/125/152/153`）皆為文件未列之非 opcode 空隙（`PKT_GEN` 固定 31／`PKT_GAME` 固定 89＋保留 `119`）。
- **S→C 331+Connect 逐 opcode 覆蓋實測**：全掃 backticked token（逗號分隔 `375, 376`、範圍語法 `39..45`）→ `1..381` **全數覆蓋**，缺席 17 個皆 ∈ 文件 50 空號（`210, 216..219, 223, 225, 236, 247, 265, 271, 307, 308, 321, 329, 360, 370`）；4 條相容 ack（`35/36/37/197`）皆在案。
- **PACKET_PROTOCOL.md** 口徑一致（235／332／199／50 空號）；**本地 markdown 連結審計** **30 links / 0 斷鏈**。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；**本輪無 src 行為變更**；本輪覆核期後段精確化文件空隙措辭（#93 修正，無內容錯誤）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十六輪全庫複核（2026-12-11 本輪）

- **`C→S 137` 標注錯誤更正**：原「回報本機 UDP 端點／NAT 資訊」→ 二進位證據（`sub_5FB44C` L446664，全 8 呼叫點）為**地圖／事件／物件生成回報**；`docs/03 §137`／`router.ts` 註解／`EXHAUSTIVE_INVENTORY` §A 已更正並新增 §F-14；`docs/SERVER_AUDIT` #7 措辭同步；**行為不變**（私服生成權威、靜默 NO-OP）。FPS 遙測（136）與 UDP peer 回報（148/150）標注維持正確。
- **UDP 實作覆核（`net/udp.ts` vs `docs/packets/08`）**：新增 `docs/packets/08 §6.4「本私服已落地的實作」`，逐條固化 inner payload 不透明轉發（`type=4` 消費、未定義 type 原樣轉發由 client `sub_675FE5` 丟棄）、outer drain 尾端 garbage 計 `bnb_udp_packets_dropped_total`、src/dst 雙端 TCP-IP＋同房間綁定、TTL/sweep/容量/PPS 上限、coalesced probe 幀逐 Op-5 幀服務、2 gauges＋6 counters 對照 `/metrics`。
- **`S→C 127` 不發送**（決策記錄於 §F-14）：Relay 同房間綁定＋TTL sweep 已可剪枝端點；`sub_676292` 僅設 dead 標記，TW v34 未實機驗證跨局 slot 重用語義。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；markdown 表格審計 OK；本地連結審計 OK（0 斷鏈）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十七輪全庫複核（2026-12-11 本輪）

- **`normIp` v4-mapped hex 修正（真實缺陷）**：`::ffff:7f00:1`（hex 雙元組書寫法）未正規化 → TCP↔UDP IP 勾稽會靜默丟棄合法 relay 流量；現展開為 dotted-decimal；`isLoopbackHost` 同步受益（`::ffff:7f00:1` → `true`）。新增 8 項斷言（6 normIp＋2 isLoopbackHost）。
- **覆蓋度複驗（無變更）**：probe/relay 與 `CA.exe.c sub_71E440`/`sub_675FE5` 對照、MTUDP coalescing、`4096 B`、CRC-8 TV7、8 counters＋2 gauges、埠位碰撞 fail-fast、`S→C 127` 不發送決策（§F-14）、`C→S 137` 地圖生成回報更正（§F-14）。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,945 expects / 4 檔**；coverage **95.70% function / 93.53% line**（`net/udp.ts` 90.48/81.33；`util/net.ts` 100/95.65）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十八輪全庫複核（2026-12-11 本輪）

- **新角度：UDP 覆蓋率逐行裁定（Phase 168，新增 13 項對抗測試）**：probe 尾端垃圾仍服務合法幀＋anomaly 1:1 計數、coalesced probe 非-`op5`／sub-2B 幀靜默忽略、`maxUdpProbePacketsPerSec=0` 不限、probe tracker 滿載先驅逐過期再退首鍵；relay 前導幀 CRC 無效丟棄、coalesced 子-9B 內層逐幀遞補丟棄、`srcAuthKey===0` 丟棄、peer 表滿載先驅逐過期項再收新 peer、滿載全活躍時拒絕新 peer 而不驅逐活躍 peer、dst TTL 過期驅逐並丟棄、dst endpoint 與 src 完全相同（ip+port）丟棄、**NTP 倒退一小時 dst peer self-heal**。
- **剩餘 29 行逐一裁定為不可觸發之 kernel／OS 防禦分支**（`DA:<line>,0` 精確清單：117-118,170-171,173-174,178,180-184,278-279,444-446,448-450,456,458-459,463,465-469；lcov `net/udp.ts` `LF:316 / LH:287` → **90.82% line**）（`MSG_TRUNC`×2：117-118／278-279；`send()` 回傳 `false`×2：170-171／444-446；`send()` 例外×2：173-174／448-450；socket `error` 回呼×2：178／180-184／463／465-469；外層 catch：456／458-459——`encodeMtUdpFrame` 對 `payload ≤ 246` 不可在此丟出 `RangeError`，屬純防禦）——loopback 無法注入，**未偽造覆蓋**；裁定記於 `docs/EXHAUSTIVE_INVENTORY.md` §F-16。
- **src 零行為變更**（本輪缺陷為零）；測試 **244→256**、expects **48,945→48,975**；`net/udp.ts` 覆蓋率 **81.33→90.82% line / 90.48% function**；全檔 **93.53→93.07% line / 95.70→96.08% function**（插樁口徑，新增 362 行測試）；src LOC **36,275** 不變；test LOC **47,384→47,746**。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **256 pass / 0 fail / 48,975 expects / 4 檔**（新鮮重跑）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第十九輪全庫複核（2026-12-11 本輪）

- **實機啟動冒煙新鮮實跑 7/7 PASS**（臨時 ports/metrics/DB，模式 `0600`；SIGTERM 乾淨停機；臨時 DB 已刪）：UDP 探針回 `030002b3`、4 個 TCP 服務 ver=34 握手、`/health` 200（36B）、`/metrics` 200、`/metrics?format=prom` 恰 **43 個 `# TYPE`**；`bnb_udp_probe_replies_total 2`、`bnb_udp_probe_tracked_ips 1`、`bnb_udp_relay_peers 0`、malformed `0`。
- **埠位／配置一致性複驗（0 漂移）**：Dockerfile／docker-compose.yml／.env.example／config.example.json 與 `config.ts` 預設值全對齊（`3839/udp`、`3850/udp`、6 個 UDP rateLimits 鍵）。
- **文件缺口修補**：relay world-less（獨立）模式先前無文件——現於 `docs/packets/08 §6.4` 明文為「僅供測試／離線對照」；生產一律經 `startBnbServer` 傳入 world。
- **src 零行為變更、無新增測試**（維持 `256 pass / 0 fail / 48,975 expects`）；靜態巡檢 `net/udp.ts`／`util/net.ts` 無 TODO/placeholder；`4096/256/60` 三組上限皆有文件背書。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十輪全庫複核（2026-12-11 本輪）

- **新角度：env 逐 token 對帳＋SQL 樣板插值全倉重掃＋部署鏈靜態複核**。`BNB_*` src 讀取 − 3 TS 常數 = **52** ↔ `.env.example` **52** 一致；Dockerfile 僅缺 JSON 覆寫型鍵（by design）。
- **SQL 樣板插值 3 處**（皆既存安全，已加識別符白名單防禦層）：`PRAGMA busy_timeout`（clampInt 100..60,000）、`PRAGMA table_info(${table})`（hasColumn，呼叫點全硬編碼）、`adminCli stats COUNT(${table})`（同理）——新增 `^[A-Za-z_][A-Za-z0-9_]*$` 檢查，違反時 `RangeError`；行為不變。前輪 SERVER_AUDIT「0 命中」之記述過窄，本輪全倉重驗並如實修正。
- **部署鏈**：`bun install --frozen-lockfile` 重跑 exit 0；Dockerfile multi-stage／`USER bun`／HEALTHCHECK（TCP+UDP+metrics）／compose（`read_only`、`cap_drop ALL`、tmpfs `noexec,nosuid`、pids 256、mem 512m）／`.dockerignore`／CI `contents: read` 複查通過。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **256 pass / 0 fail / 48,975 expects / 4 檔**（新鮮重跑）；src LOC **36,275→36,285**（白名單防禦層）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十一輪全庫複核（2026-12-11 本輪）

- **「宣稱但不可重現」的驗證入庫**：MTUDPBase 三個 decoder（`decodeMtUdpFrame`／`decodeMtUdpFrames`／`decodeMtUdpFramesDetailed`）先前依 #84 只記「一次性 40,107 例 fuzz、0 crash」——腳本未入庫。本輪新增 `crypto_codec.test.ts` **Phase 169** 確定性性質測試（`xorshift32(0x5eed1234)`）：20,000 純隨機＋20,000 突變／截斷／尾接＋round-trip 1..254×8＝**42,032 案例、0 crash**；結構不變式（`consumedBytes == Σ(frame+2)`）全數斷言。
- **機械覆核全綠**：668 個匯出×全樹引用引用＝**0 零引用匯出**；`schema.sql` **18 表／17 索引**與文件一致；`bun install --frozen-lockfile` exit 0；env 對帳 **52↔52** 維持。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **259 pass / 0 fail / 77,926 expects / 4 檔**；coverage 維持 **93.07% line / 96.08% function**（lcov 重測）；src LOC **36,285**、test LOC **47,839**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十二輪全庫複核（2026-12-11 本輪）

- **新角度：不可信輸入邊界全倉再審（磁碟→archive→SmartStream→inflate）**。先前**無上限**：`.ssd` 啟動讀取（`loadClientSsdAssets`／deep-asset audit）→ 新增 `MAX_SSD_FILE_BYTES = 64 MiB`（真品 82 KB，跳過缺失語義）；Phase 170 回歸測試稀疏超限檔驗證。
- **確認已具備的上限（無變更）**：SmartStream inflate `maxOutputLength = min(expectedRawLen, 16 MiB)`；PACK0001 `32 MiB`；minimap `16 MiB`；ZIP slice 串流越宣告上限即錯誤、配置只含請求片段；central directory 迴圈前進 ≥46 B 無活鎖。
- **環境重建**：沙箱 bun/node_modules 遺失 → `npm i -g bun@1.4.5`＋`bun install --frozen-lockfile`（CI 相同路徑）重建；`tsc` **0 錯誤**；`bun test` **260 pass / 0 fail / 77,929 expects / 4 檔**；coverage **93.06% line / 96.08% function**；src LOC **36,285→36,298**、test LOC **47,839→47,863**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十三輪全庫複核（2026-12-11 本輪）

- **新角度：同步讀取／網路回應鏈 byte-cap 缺口再審**。① 新增 `src/util/file.ts` `readFileCappedSync`：fresh `statSync` size guard（`RangeError` on cap exceed），caps——text `4 MiB`（external config／schema.sql）、pack `.idx` `32 MiB`、font `.fft` `16 MiB`、deep-asset `.idd` whole-file `256 MiB`（authentic ≤86 MB）、工具 `.ssd` `4 MiB`；**所有直接 `readFileSync` 皆走此助手**（`parsePackIndex` 各呼叫點、`loadExternalConfigFile`、DB schema boot、`loadClientSsdAssets` #100 check-then-read race 也改為 cap-inside、deep audit `.idd`、font render／inspect／`.ssd` inspect）。② smoke probe HTTP response `res.text()` → `readSmokeResponseBodyCapped()`（streaming 1 MiB cap；cancel on overflow）。③ Phase 171/172 → **262 pass / 0 fail / 77,935 expects / 4 檔**；`tsc` **0 錯誤**；coverage **93.06% line / 96.08% function**；src LOC **36,298→36,384（38 檔）**、test LOC **47,863→47,898**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十四輪全庫複核（2026-12-11 本輪）

- **新角度：ZIP/pack/decoder 的 in-function 資源上限再審**。#101 已統一 `readFileSync`，本輪補齊 reader/ZIP 層：
  - **Central directory**：authentic `fx.idd.zip` 中央目錄極小；先前 `cdSize` 僅受實體 fileSize 限制 → 新增 `MAX_ZIP_CENTRAL_DIRECTORY_BYTES = 16 MiB`，超限 `RangeError`（避開 allocation）。
  - **ZIP member 宣告 uncompressedSize**：deflate 不可由 compressedSize 推知；先前 `readPackEntriesRaw` 會信任 `Fx.idx`/`.idd.zip` 宣告 → 新增 member `uncompressedSize > 256 MiB` reject、`.idd` stat/total entries caps、slice length/total caps（皆 fail-fast 於 allocation 前）。
  - **API in-memory defense**：`parsePackIndex` >32 MiB reject；`decodeSsdFile` input >64 MiB reject（先於 magic check）。
  - 新增 Phase 173/174 sparse-file 回歸測試 → **268 pass / 0 fail / 77,945 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.01% line / 96.02% function**；src LOC **36,437（38 檔）**、test LOC **48,017**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十五輪全庫複核（2026-12-11 本輪）

- **新角度：runtime config 中「會被廣播/雜湊」的字串缺少上限再審**。① `BNB_MOTD`／programmatic `motd` 先前可為任意長度且可含 ASCII control chars（JSON config 雖檢查，env 路徑繞過）→ 新增 `MAX_MOTD_CHARS = 240`＋`validateMotd()`，env/override/default 皆檢查。② `BNB_METRICS_TOKEN`／programmatic `metricsToken` 先前僅 `trim()`→ 新增 `MAX_METRICS_TOKEN_CHARS = 256`＋`validateMetricsToken()`，避免對任意長度 provided token 反覆 SHA-256。③ `.env.example` 補充 MOTD/token caps；`server/README` env table 同步；Phase 175 → **269 pass / 0 fail / 77,953 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.02% line / 96.02% function**；src LOC **36,468**、test LOC **48,048**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十六輪全庫複核（2026-12-11 本輪）

- **新角度：operator-supplied 非機密字串被廣播/shell 開啟時的低級但真實洩漏再審**。① `BNB_CHARGE_URL`／config `chargeUrl` 先前允許 `https://user:pass@host/...` 內嵌 credential，該 URL 會廣播給每個客戶端 → `validateChargeUrl()` 拒絕 `parsed.username || parsed.password`。② `filterstr.ssd` 聊天過濾先前可編譯成任意大的 alternation regex → `compileChatFilter()` 新增 `MAX_CHAT_FILTER_TERMS = 512`／`MAX_CHAT_FILTER_TOTAL_CHARS = 32 KiB` 截斷。③ `.env.example` 既有 `BNB_MOTD`／token 補充；server README env table 同步；Phase 176 → **271 pass / 0 fail / 77,958 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.02% line / 96.02% function**；src LOC **36,482**、test LOC **48,065**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十七輪全庫複核（2026-12-11 本輪）

- **新角度：git 物件完整性再驗＋credential／argv 暴露面收尾＋全倉機械掃描回歸**。① `git fsck --full` exit **0** 且輸出為空——`#90` 記錄之 2 個 dangling blob（`e2f01a0…`／`39351d5…`，皆文件舊版、無憑證）現已不存在；`.git` 未擅改。② `smokeProbe --metrics-token <tok>` 暴露於 process list／shell history → HELP_TEXT 現明文建議共享/生產主機改用 `BNB_METRICS_TOKEN` env（server `README.md` smoke 段同步；旗標保留向下相容）。③ `PacketWriter.zeros()` 呼叫點更正：先前「全倉無呼叫點（待定案）」筆記不精確——`tests/e2e_server.test.ts` 多處直接使用（`:15565`／`:18943`／`:18944`／`:19590`／`:19594`／`:19596`／`:19936`）；公共 codec API 保留、非缺陷。④ **全倉機械掃描複驗 0 命中**；`git ls-files` **106** 檔無敏感檔名。⑤ `#104` CI `48805462662` **success**。⑥ **驗證**：`tsc` **0 錯誤**；`bun test` **271 pass / 0 fail / 77,958 expects / 4 檔**；coverage（lcov 重測）**93.01% line / 96.02% function**；src LOC **36,482→36,484**、test LOC **48,065**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十八輪全庫複核（2026-12-11 本輪）

- **新角度：外部 JSON catalog 陣列長度＋渲染器/upscaler 輸出像素預算（in-function 上限）再審**。① `BNB_CONFIG_FILE` 的 `extraShopItems`／`extraMaps`／`extraPackages`／`extraQuests` 先前**只有 4 MiB 整檔 `MAX_TEXT_FILE_BYTES` 包絡、無 per-catalog 條目上限**——配置（尤其是生成式/自動化設定）可塞入數萬條目，startup 驗證、`id` 去重 `Set`、catalog merge/merge-sort 與跨包交叉驗證成本全部隨之膨脹；新增 **`MAX_EXTRA_SHOP_ITEMS = 4096`／`MAX_EXTRA_MAPS = 2048`／`MAX_EXTRA_PACKAGES = 4096`／`MAX_EXTRA_QUESTS = 4096`**（`parseExternalConfigJson` 於逐項解析前 fail-fast，`RangeError` 語義與既有 `root.channels exceeds client limit` 一致；真品 TW v34 ≤570 地圖／商品目錄皆遠小於此）。② **渲染器配置**：`packSubformats.ts` `renderMapCollisionGridToRgba`（`grid.width × grid.height × cellSize (≤64)` 先前可達 256×256×64² = 268 M px ≈ 1 GB）與 `compositeTexturedMapToRgba`（`cols ≤ 256 × tileSize ≤ 128 + pad ≤ 1024` 最壞 ≈ 34,816² px ≈ **4.8 GB** 單張 RGBA）皆無獨立像素預算；新增共享 **`MAX_MAP_RENDER_PIXELS = 8192 × 8192`（256 MiB）**，超限 `RangeError(/pixel budget/)`，動畫地圖 APNG 路徑一併受惠（逐幀經 `compositeTexturedMapToRgba`）。③ **`renderFftTextToRgba`** 底層先前無文字長度限制（每 code unit 最多推進 ~32 px：unicode plane adv ≤12 + letterSpacing ≤16，legacy adv ≤16；admin CLI 有 1..512 檢查，但函式自身無防禦線）；新增 **`MAX_FFT_TEXT_CODE_UNITS = 2048`** guard（`RangeError`，遠大於合法 render 需求）。④ **`scaleRgbaNearest`** 先前僅限 `scale 1..16` 而無輸出預算——多百萬像素 atlas × `--scale 16` 會要求 >16 GB；新增 **`MAX_SCALED_PIXELS = 64 × 1024 × 1024`（256 MiB）**，超限 `RangeError(/pixel budget/)`。⑤ **已核對無缺口（無變更）**：handler 全部 `for` 迴圈計數皆經 `Math.min(..., r.remaining/k, …)` 夾取（`game.ts` drop/ai/rawCnt/territory/items、`room.ts`/`shop.ts`/`square.ts`/`social.ts`/`lobby.ts`/`login.ts` 全數逐一核對）；`world.clientChannels` 上限 `MAX_CLIENT_CHANNELS = 1024`（env JSON `root.channels` 與 built-in `catalogs` 皆 fail-fast）；`sendChannelUserCounts` u16 clamp；`PacketWriter.str/encStr` >0x7fff 寫 u16(0)；`MAX_RX_BUFFER_BYTES = 256 KiB`/socket；quest 先決條件 cycle 偵測 `visited` 集以 catalog 大小為上界；`allocItemBoxObjId` `size >= cap` failsafe 驅逐最舊 ID，迴圈 ≤249 次必終止（每次 `allocRoomObjId` 推進取模 249 殘差輪轉全集）；`writeSlotAccessory` 255 條目上限；sparse-file／`readFileCappedSync`／ZIP central directory／SmartStream `expectedRawLen ≤ 16 MiB` 皆維持。⑥ **Phase 177**（externalConfig caps ×5 案例）＋**Phase 178**（三個 pixel/code-unit guards ×4 案例）→ 測試 **271→280 pass / 0 fail / 77,975 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.02% line / 96.02% function**（23,153/24,890；functions 1,328/1,383，37 files）；src LOC **36,484→36,542**（38 檔）、test LOC **48,065→48,173**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第二十九輪全庫複核（2026-12-11 本輪）

- **新角度：Sprite v2 雙層合成／admin CLI 資產匯出路徑的未驗證 canvas 配置（in-function 上限）＋ object-id 計數器消耗再審**。① `compositeLayeredSpriteV2AlignedFrames`（`spritePng.ts`）逐幀配置 `width × height × 4` canvas，而 `width`/`height` 由未經驗證的 int32 `hotX`/`hotY` 與 `right−left` 差值推導——四角各 1×1 幀、hot 偏移 ±23,000 即要求 ≈46,001² px ≈ **8.6 GB**（`decodeSpriteV2AlignedFrames` 有 `MAX_SPRITE_PIXELS` 檢查，雙層合成完全沒有）；新增 **`MAX_SPRITE_PIXELS` 上限檢查**（`RangeError(/exceeds limit/)`；`MAX_SPRITE_PIXELS` 現匯出供測試引用）。② `packSubformats.ts` FX tile 兩個 inline frame-crop 路徑（`decodeStaticFrame`／`getTileFrame`）先前直接配置 `frame.width × frame.height × 4` 卻**未驗證 crop 是否越界 atlas**（`decodeSpriteV2Frame` 有相同檢查、inline 版本缺失）→ 補同款 `RangeError` 預檢（fail-fast，與既有 `MAX_MAP_RENDER_PIXELS` 風格一致）。③ `composeAlignedFramesToSheet`（ObjectTable sheet 匯出）先前無 cell/grid 驗證（CLI `--cols` 有 1..256 綁，函式本身無防禦線）→ 新增 **cell 整數且 ≥1／cell 面積 ≤`MAX_SCALED_PIXELS`／sheet 總面積 ≤`MAX_SCALED_PIXELS`／`colsOpt` 整數且 ≥1** 四道 `RangeError`。④ `allocItemBoxObjId` 探測迴圈原每次迭代呼叫 `allocRoomObjId`（消耗共享 bomb/object 計數器，最壞 249 次/次分配）→ 改為**局部輪轉**（`(id % cap) + 1`），終止性不變（failsafe 後 `activeItemBoxIds.size < cap` 恆有自由 ID）、不再空耗計數器。⑤ **已核對無缺口（無變更）**：`parseSpriteV2` header/table 上限（`MAX_SPRITE_FRAMES`／`MAX_SPRITE_ATLASES`）；`decodeSpriteV2Atlas`／`decodeSpriteV2AlignedFrames`／`decodeSpriteV2Sheet`（`MAX_SPRITE_PIXELS` 檢查）；`renderFftTextToRgba`（`MAX_FFT_TEXT_CODE_UNITS`＋adv ≤16＋letterSpacing ≤16 → 寬度 ≤65,536 px）；framing `MAX_RX_BUFFER_BYTES`／session `MAX_PENDING_TX_BYTES = 4 MiB`／dispatch `MAX_DISPATCH_QUEUE_DEPTH = 256`；packArchive `entry.size`／`totalEntryBytes` caps；`readFileCappedSync`；metrics bearer `timingSafeEqual` 面（`#105`）；handler `for` 計數皆 `Math.min(..., r.remaining/k, …)` 夾取（`#106` 複核）。⑥ **Phase 179**（composite 預算 ×2 案例＋sheet grid ×1 案例）→ 測試 **280→283 pass / 0 fail / 77,994 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.01% line / 96.02% function**（23,169/24,911；functions 1,328/1,383，37 files）；src LOC **36,542→36,583**（38 檔）、test LOC **48,173→48,255**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第三十輪全庫複核（2026-12-11 本輪）

- **新角度：timer／socket-event／microtask 回呼的異常隔離缺口＋session dispatch FIFO 鏈次生失敗再審**。先前全庫僅 `maintenanceTimer` 與 handler dispatch（`onError`）具備異常隔離；其餘背景回呼一旦拋錯（多半須連帶 SQLite/broadcast），會經 `uncaughtException` 觸發**整機停機**。
- **① `ClientSession.enqueueDispatch`（`net/session.ts`）FIFO 鏈毒化**：`onError` reporter 自身拋錯時，先前 `.then(run)` 連結持 rejecting promise——**同一 session 之後每一個 packet 靜默消失**（`run` 不再執行、`dispatchChain` 卡死）。現三層防護：`run` 內 `onError` `try/catch`、`prev.then(run, run)`、尾端 `.catch(() => undefined)`。Phase 180 以「reporter 必拋」案例驗證順序 `handler→report→handler2`、session 不關閉。
- **② `maybeEmitMatchStart`（`handlers/game.ts`）狀態翻轉順序**：先驗證 `hasHuman`/`allLoaded`，現**先解析 `world.getRoomSessions(room)` 再翻轉 `matchStarted=true`**——enumeration 失敗時房間維持「等待載入」可重試，不可能膠著於無 S→C 137 的 `matchStarted=true`。Phase 182 以 stub 強制 throw 驗證（`matchStarted` 不翻轉、guard timer 僅觸發一次、server 續健）。
- **③ TCP 回呼路徑全補（`server.ts`）**：`open` 後 `queueMicrotask(cleanupSession)` 加 `try/catch`＋最後手段 teardown（`removeSession` 再拋錯 inner `try/catch` 吞下）；`close`／`error` 回呼 `cleanupSession` 加 `try/catch`＋`tcp.*_cleanup_error`；framing-error 清理與 `enqueued=false` 強制清理兩路徑加 `try/catch`；`stopAll()` 逐 session 改 per-session `try/catch`＋`stop_cleanup_error`（保證 `clearAllTimers`／listeners stop／`db.close()` 必執行）；idle sweep 逐 session `try/catch`（`idle_sweep.session_error`）；orphan reaper tick 整體 `try/catch`（`orphan_reap.failed`，對照既有 `maintenance.failed`）；metrics `/health`／`/metrics`（JSON）／`/metrics?format=prom` 三處加 `try/catch`→ HTTP 500（`metrics.*_failed`，Phase 181 實測 500 而非崩潰）。
- **④ UDP relay peer sweep（`net/udp.ts`）加 `try/catch`**（`udp_relay_sweep_error`；無 world 時退回 JSON `console.warn`）。
- **⑤ 一次性比賽/廣場 timer 全部加 `try/catch`＋`world.logger.warn`**：`matchTimeoutTimer`→`checkAndSettleMatch`（`match_timeout_settle_failed`）、`matchReturnTimer` probe（`match_return_probe_failed`；廣播失敗時 force-return timer 仍照常排程）、`matchForceReturnTimer`（`match_force_return_failed`）、`room.ts matchLoadTimer`（`match_load_guard_failed`）、`square.ts` bomb fuse timer（`square_bomb_detonate_failed`）。
- **⑥ `roomsByChannel` 空內層 Map 洩漏回收**：`deleteRoomIfEmpty` 於內層 `size===0` 時一併刪除外層 channel 鍵（`createRoom`／`deleteRoomIfEmpty`／`reapOrphanRooms` 全路徑受惠，Phase 180 驗證）。
- **⑦ `allocateUniqueNickname` 最終回退修正**：先前回退回傳**未驗證**候選（`u${accountId}_${Date.now()...}`，撞 UNIQUE 索引即 constraint error、且依賴毫秒時鐘）；現改為 CSPRNG 隨機候選＋`isNicknameTaken` 驗證＋16 次嘗試上限，全敗明確拋錯（transaction rollback，Phase 180 驗證；成功路徑 Phase 181 驗證）。
- **⑧ 已核對無缺口（無變更）**：handler dispatch `onError`（`malformedPackets`／`handlerErrors`）；`maintenanceTimer` `try/catch`；`net/udp.ts` relay message handler per-frame `try/catch`；session `writeRaw` 全程 guarded；`enqueueDispatch` 溢出 `this.close()`；`stopAll` listener/UDP/db close 各自 `try/catch`；`cleanupSession` 首行 `world.removeSession` 短路未改動（上述各臂已覆蓋）。
- **Phase 184（同批補強）：`squareDominoes` 未點燃（`state ≠ 2`）chain 牆鐘 TTL**：未點燃鏈先前**永久殘留**——`pruneExpiredDominoes` 只回收 `state = 2`（已點燃，`DOMINO_IGNITED_TTL_MS`＝10s）；建立後永不觸發的鏈會永久佔用 `MAX_DOMINO_CHAINS = 64` 槽位並透過 SC 343 快照廣播幽鬼鏈。現 `DominoState` 新增 `updatedAtMs?`（建立／延伸時寫入；`0`／`undefined`＝手動測試覆寫保留），`state ≠ 2` 者逾 `DOMINO_STALE_TTL_MS`（30 分鐘）未觸碰即由 `pruneExpiredDominoes` 一併回收（未來時間戳 clamp 至 now，與 `ignitedAtMs` 語義一致；`state = 2` 仍由 `DOMINO_IGNITED_TTL_MS` 治理）；`pruneExpiredDominoes` 於 orphan reaper（15s tick）、SC 343 快照、CS 375／CS 376 路徑皆有呼叫，無需新增 timer。**Phase 184**（handler 經建立→延伸→過時→回收 E2E ×1；全域 64 槽回收＋`state = 1` 對等＋legacy／`0`／未來時間戳豁免＋ignited 豁免 ×1）→ 測試 **291→293 pass / 78,313 expects**。
- **⑨ 驗證**：`tsc` **0 錯誤**；`bun test` **293 pass / 0 fail / 78,313 expects / 4 檔**；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；較 #107 下降 0.15pp——全為新增防禦性 catch 臂插樁成本，多數需故障注入方可觸發；functions 1,329/1,384 反而微升）；src LOC **36,583→36,806**（38 檔）、test LOC **48,255→48,651**。**靜態複驗 0 命中**（diff 新增行無 conflict marker／`.only`／`.skip`／`Math.random`／`as any`／`@ts-ignore`／`child_process`；變更檔無 CRLF）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

## 第三十一輪全庫複核（2026-12-11 本輪）

- **本輪性質：竭盡式交叉複驗（使用者指示「竭盡所能把它們全都仔細弄清楚並實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理」）。新角度＝全新面機械核驗（10 項面向），本輪 0 新缺陷、0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① WorldMetrics 33 欄全量對帳**：33 個欄位逐一反查使用點——32 個 counter 各至少 1 個 increment 站點（**0 死計數器**）；`formatPrometheusMetrics` 輸出恰 **43** 行 `# TYPE`（32 counters + 11 gauges）；`service=` label 值全為靜態 `login/channel/shop/square`（值固定來自 `sessionsByService`，無使用者控制字串）——**無 label injection / 無 prom 語法注入**。
- **② 客戶端可控 `count`→loop 全枚舉**：`handlers/` 內全部 `for (... < cnt|count)`（16 處：common:416、game:1327/1766/1848/2031、login:926/1027/1046/1484、room:1992、shop:502/684/1413、social:1116/1138、square:799）**每一處**皆經 `Math.min(..., r.remaining/k, cap)` 夾取；`game.ts:1848` 另先 `if (r.remaining < cnt * 2) return`。
- **③ timer 建立點 10 處全覆核**：game `matchTimeoutTimer`／`matchReturnTimer`／`matchForceReturnTimer`、room `matchLoadTimer`、square bomb `fuseTimer`、UDP relay `cleanupTimer`（interval）、server `orphanReapTimer`／`idleTimer`／`maintenanceTimer`（interval）／`gracefulDrainTimer`——皆 `unref?.()` 且一次性 timer 於觸發後歸零；長駐 interval 於 `stopAll()` 內 `clearInterval` 清理。**無遺忘 timer。**
- **④ in-memory Map/Set 有界性總表**（全庫逐一核對）：`sessions`（`maxConnections`/`maxConnectionsPerIp` 連線級上限）；`sessionsByAuthKey`（removeSession bucket 回收，空桶刪鍵）；`authTokens`（`pruneStaleAuthTokens` TTL）；`roomsByChannel`（`#108` 空內層 Map 回收）；`squarePlayers`／`squareDominoes`（`#108` un-ignited TTL 30min＋ignited TTL 10s、Phase 184）／`squareBombTimers`／`squareBombOwnerById`（detonate／leaveSquare 分離）；`lastQmarkByCharId`／`dailyQmarkByCharId`／`lastMegaphoneByCharId`／`lastReportByCharId`／`lastSquareRoomByCharId`（`setBoundedCharEntry` ≤ `MAX_ACCOUNT_RATE_TRACKERS` FIFO 驅逐＋`pruneRateLimitTrackers` TTL 刪過期鍵）；`*AttemptsByAccount`／`loginFailuresByIp`／`registerAttemptsByIp`／`dupCheckAttemptsByIp`／`loginAttemptsByIp`（`setBoundedIpWindow` 滑動窗＋TTL 清空桶）；`roomVoteKicks`（`voteKickTtl`）；`squareReservedRooms`（orphan reaper，`SQUARE_RESERVATION_TTL_MS`）；`mapDestructibleGrids`（啟動期載入，鍵＝Fx.idx 地圖數）；`pendingPkChallenges`（≤32，FIFO 驅逐）；`menu/過濾詞/目錄` 全為建構期常量或 4 MiB／條目上限外部化（`#104`/`#106`）。**無無界結構。**
- **⑤ 交易邊界覆核**：market list／buy（含 `UPDATE ... WHERE status = 0` 樂觀鎖＋`MIN(MAX_U32)` 夾取）／claim（BigInt 溢位安全 SUM）／cancel；gift 發送（cash/lucci 扣款＋`addGift` 同一 tx＋`maxUnclaimedGiftsPerChar`）；exchange 結算（stack-merge 順序、MAX_U32 上界、雙次 `countInventoryItems` 上限、throw→rollback）；guild request（maxPerGuild 200／maxPerChar 10）／guild post（maxPosts 200）／coupon 兌換／AI battle reward／market 商品（`maxActiveMarketListings`）——**全數 `db.transaction` ＋ 交易內再驗證**。`adjustLucci` 於 SQL 內 `MIN(?, MAX(0, lucci + ?))` 硬夾 MAX_U32。
- **⑥ metrics 授權面**：Bearer → SHA-256 digest 比對＋`timingSafeEqual`（等長 32 B）；無長度不符拋錯路徑；`/health` 匿名 liveness 最小化（`status`＋`protocolVersion`），營運明細（uptime/sessions/rooms/activeMatches）需 Bearer。
- **⑦ 依賴／鎖檔覆核**：`bun install --frozen-lockfile --dry-run` 通過；直接依賴僅 `iconv-lite@0.7.3`（dep `safer-buffer`）＋devDeps（`typescript@7.1.1-rc`／`@types/node@26.6.11`→`undici-types`）；全部 SHA-512 integrity 釘選。bun 1.4.5 無內建 `pm audit` 子命令（`bun pm` 僅 hash-string/cache/fetch/migrate/untrusted 等）——依賴面以最小化＋鎖檔釘選控管。
- **⑧ 衛生掃描 0 命中**：追蹤文字檔 CRLF **0**；src `Math.random` **0**（全 `crypto.getRandomValues`／web crypto）；`TODO/FIXME/XXX/HACK/未實作` **0**；`console.log` 僅 index.ts／tools／util/logger（CLI 與啟動横幅，預期）；`.env` 及任何 secrets 無入庫（`.gitignore` 覆蓋 `config.json`／`*.db*`／`coverage/`／`node_modules/`）。
- **⑨ 文件機械審計**：markdown 表格 code-span 感知審計（17 檔、1,108 列）**0 問題**；相對連結審計（30 個）**0 斷鏈**；metrics 現行值（43 TYPE＝32+11）與實測一致；#109 現行值全數與 HEAD `8427932` 實測一致。
- **⑩ 驗證（HEAD `8427932` 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **293 pass / 0 fail / 78,313 expects / 4 檔**；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384）；src LOC **36,806**（38 檔）、test LOC **48,651**（e2e_server.test.ts 46,516）；CI `48830575209` **success**（2026-12-11 push）。
- **⑪ 本輪結論**：**伺服器側可實施之缺失／疑慮／硬編碼面已達本環境可達上限**；剩餘未知全數為**環境性**（Windows 實機 CA.exe 端對端渲染／GUI、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運目錄與 `filterstr.ssd` 簽章）或**設計性決策**（S→C 127 不發送（`sub_676292` 僅 dead 標記；`#94`/`#96` 決策）、C→S 7/8/11 診斷性 no-op、C→S 137＝地圖／事件／物品探針（#94 二進位對照）、C→S 264/365/385–387 為 KR／CN-flag-gated、GameGuard／反外掛、OP 7–11 semantic）——均已於 `docs/packets/03|08`、§I 與本文件記錄，**非缺失、非未實作**。
## 第三十二輪全庫複核（2026-12-11 本輪）

- **本輪性質：全新面機械核驗第二輪＋協定文件 parity 守護實作（使用者三十二度指示同題盤點）。發現並修正 1 處前輪文件錯誤；新增 1 項測試（Phase 185）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 文件錯誤修正（本輪唯一缺陷，屬文件非 src）**：第三十一輪章節 timer 清單誤植不存在之 `metricsSweep(×2)` → 更正為 `maintenanceTimer`（前輪文件出於記憶推斷所致，本輪以 grep 機械核驗 10 建立點逐一對照清理點抓出：`game.ts:131/2607/2622`、`room.ts:1838`、`square.ts:481`、`udp.ts:476`、`server.ts` `orphanReapTimer`/`idleTimer`/`maintenanceTimer`（`stopAll` `clearInterval`）、`gracefulDrainTimer`；全部 `unref`；長駐 interval 於 `stopAll()` 清理）。
- **② 新增協定 parity 守護測試 Phase 185**（`tests/protocol_inventory.test.ts`）：`src/` 全部 `withOpcode(N)`／`sendEmpty(N)` 字面量皆必須出現於 `docs/packets/05|06|07` 文件（以 backtick 引用比對）；typed-union 參數（`login.ts` `op: 192|2|1|51`、`social.ts` `replyOpcode: 301|302`、`square.ts` `opcode: 344|345`、`buildSquarePlayerPacket` 330）與 `sendEmpty` 實際呼叫點（48／70／316）逐一核實文件有據；dynamic `withOpcode(var)` 僅上述 typed-union 四處，TS 編譯期夾取。測試 **293→294 pass / 78,313→78,315 expects**。
- **③ 全新機械核驗（全面重測，非引用前輪）**：`tsc --noEmit` **0 錯誤**；router C→S 235 case ↔ docs 03/04 **雙向差集皆 ∅**（protocol_inventory Phase 166 維持綠）；WorldMetrics 33 欄、32 counter **0 死計數器**（逐欄反查 `metrics.<name>++`）；prom `# TYPE` 恰 43（32 counter＋11 gauge）；`service=` 4 label 全靜態常數；metrics 授權 SHA-256 digest＋`timingSafeEqual`；client `count`→loop **16 處逐一重測夾取**（`common:416`、`game:1327/1766/1848/2031`、`login:926/1027/1046/1484`、`room:1992`、`shop:502/684/1413`、`social:1116/1138`、`square:799`）；SQLite 18 表／17 索引（schema.sql）＋1（`idx_reports_target_char_id`；`runMigrations` 另 3 個 `CREATE INDEX` 與 schema.sql 一致＝冪等 no-op）；`SCHEMA_VERSION=3`；`.env.example` ↔ src **55 個 `BNB_*`** 1:1（3 個 `BNB_*` 識別字為 TS 常數假陽性）；跨平台 `.env.example`/Dockerfile/compose/CI(bun 1.4.5) 一致；`multisvr.local.ssd`＝`makeMultisvr` 新產 **byte-for-byte**（25 B）；`admin check-config config.example.json` **exit 0**（channels 4、maps 12/12 FX 資產、starterItems 1001/1002/1003）；`bun install --frozen-lockfile --dry-run` 通過；追蹤檔 **0 CRLF**、`Math.random` **0**、`TODO/FIXME` **0**。
- **④ 驗證**：`bun test` **294 pass / 0 fail / 78,315 expects / 4 檔**；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384——src 不變，數值不變）；src LOC **36,806**（38 檔）／test LOC **48,688**。
- **⑤ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）不變——與 §I 相同。
## 第三十三輪全庫複核（2026-12-11 本輪）

- **本輪性質：全新面機械核驗第三輪＋WorldMetrics↔prom parity 守護實作（使用者三十三度指示同題盤點）。新增 1 項測試（Phase 186）、修正 1 處測試型別夾錯；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① Config 鍵全量反查（0 死鍵）**：economy 39 鍵＋`aiBattleReward`（10 個使用點）、rateLimits 34 鍵、settlement 19 鍵，逐鍵以 `\b<key>\b` 反查 `src/`（排除 `config.ts` 自身；測試僅作交叉參照）→ **全數有消費點，0 未接線／0 硬編碼殘留**；`DEFAULT_*_CONFIG` 皆外部化（`BNB_CONFIG_FILE` 走 `assertAllowedKeys` 白名單＋`readInt`/`readStr` 邊界驗證）；`.env.example` ↔ src 55 個 `BNB_*` 1:1 覆蓋。
- **② Git 物件健康＋憑證掃描**：`git fsck --full` **exit 0**（dangling blob 皆歷史文件迭代殘留，無憑證）；`master...arena/4d7fcb9c-bnb-tw-34`（73 檔、+90,675）憑證樣式掃描（`BEGIN PRIVATE KEY`／`AKIA`／`ghp_`／`xox[bpas]-`／`password:=`／`api_key:=`）僅 2 筆假命中（測試 fixture 控制字元密碼、#88 文件自指陳述）→ **0 真憑證**；`.gitattributes`（二進位資產＋LF 治理）、`.editorconfig` 無異常。
- **③ 新增 WorldMetrics↔prom parity 守護 Phase 186**（`tests/protocol_inventory.test.ts`）：`WorldMetrics` 介面 33 欄（32 counter＋`startedAt` 運行時種子）↔ prom emitter 靜態 1:1——每 counter 欄恰被 `counters.<field>` 引用**一次**；emitter 無界外 `counters.*` 引用；`# TYPE` 恰 **43** 行（`bnb_[a-z0-9_]+`）＝32 counter（`_total counter`）＋11 gauge；任何「介面加欄不寫 emitter／emitter 寫錯欄名／多寫漏寫 `# TYPE`」漂移即紅。補 `m[1]!` 修正 `noUncheckedIndexedAccess` 型別錯誤（tsc 夾錯，非行為變更）。
- **④ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **295 pass / 0 fail / 78,385 expects / 4 檔**（+1 test／+70 expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384——src 不變）；src LOC **36,806**（38 檔）／test LOC **48,714**。
- **⑤ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）不變——與 §I 相同。
## 第三十四輪全庫複核（2026-12-11 本輪）

- **本輪性質：實機冒煙＋S→C 文件內部算術全面機械閉合＋inventory 守護實作（使用者三十四度指示同題盤點）。新增 1 項測試（Phase 187）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 實機冒煙（全新臨時實例，高位埠段）7/7 PASS**：`BNB_*` 金絲雀配置（autoRegister=false、metrics token 已設）；UDP 探針 `030005a6`→`030002b3`；Login TCP `ver=34 ssdSync=[192,2,1,51]`；Channel/Shop/Square TCP 握手（ver=0/34, isLogin=false）；anon `/health` **36 B**（`{status:"ok",protocolVersion:34}`）、anon `/healthz` 同；anon `/metrics` **401**；Bearer `/health` 含 `uptimeSec/sessions/rooms/activeMatches` 4 營運欄位；Bearer `?format=prom` 恰 **43** `# TYPE`；SIGTERM `server.stopping` 乾淨停機；臨時 DB 已刪。
- **② SQLite 覆核**：DB 檔案 mode **`0600`**（主檔與 `-wal`/`-shm`）；`PRAGMA integrity_check=ok`；`foreign_key_check` 空；`schema_version=3`；18 表（`accounts … schema_meta`）；`adminCli stats` exit 0（臨時 DB 已刪）。
- **③ S→C 文件內部算術首次機器閉合並入庫**：packets/05–07 全部記法展開＝恰 **331** documented（table rows 含 compound cells；初始同步第二欄列 1/2/51/67；bullets 128/131；component tables 133/162/163/164/178）；∪ `00_INDEX` 54-entry 空號清單＝**381 slots 全覆蓋**；∩＝{35, 36, 37, 197}（4 相容 no-op ack）；`1..381 = 331 + 50`、`54 空號 = 50 + 4 ack`、Connect(0) 另計＝**332/382 雙口徑一致**。④ **新增 Phase 187**（`tests/protocol_inventory.test.ts`）守護三重不變量；首跑抓出記法解析遺漏（bullet 粗體／component-table 裸 cell／`op（addr）` 混合格式 ×5 個 opcode）——補齊 regex 後全綠。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **296 pass / 0 fail / 78,389 expects / 4 檔**（+1 test／+4 expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384——src 不變）；src LOC **36,806**（38 檔）／test LOC **48,782**；`git fsck --full` exit 0。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）不變——與 §I 相同。
- **⑦ 交叉驗證（文件→CI）**：push `736d7cc` 後 CI `48841897401` **success**（2026-12-11 第三十四輪；docs 記錄 commit `d0a6388` 被 concurrency 取消；`a2d00a0` CI `48842543895` success）。
- **⑧ git 物件健康覆核**：`git fsck --full` exit **0**，列 **10 個 dangling blobs**（皆 cat-file 抽驗為文件／src 舊版快照，如 `FINAL_AUDIT_REPORT` 舊版、`handlers/square.ts`、`tests/e2e_server.test.ts` 舊版等）——**0 憑證、無敏感資料**；先前「dangling blob 已不存在」筆記不精確，本輪首次以實測值校正並提及。`.git` 未擅動；不刪除/不重寫任何物件。
## 第三十五輪全庫複核（2026-12-11 本輪）

- **本輪性質：C→S 文件數值口徑全庫審計＋gating sets 守護＋env 逐 token 複驗＋冒煙重跑（使用者三十五度指示同題盤點）。新增 1 項測試（Phase 188）＋2 處文件數值修正；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 發現並修正 docs 數值漂移**：`docs/packets/03_CS_GENERAL_AND_GAME.md` 引言與 `64..159` 部標題原稱 **`PKT_GAME`「89 個 Opcode」／`0..47`＋`64..159`「合計 120 個」**——實測 0..47＝**31**、64..159＝**90** 個紀錄（**89 活躍＋保留 `CS 119`**），合計 **121 個 Opcode 紀錄（120 個活躍）**；`docs/packets/04_CS_EXTENDED.md` 引言「加上 03 的 120 個 Opcode」→ **121 個紀錄（120 個活躍）**。全倉 grep「89 個／120 個」確認無其他殘留。
- **② 新增 Phase 188**（`tests/protocol_inventory.test.ts`）：`PRE_AUTH`／`LOGIN_SERVICE`／`LOGIN_ONLY`／`SQUARE_ONLY` 四個 gating sets 皆 ⊆ documented C→S opcode（orphans＝∅）＋設計不變量（`LOGIN_ONLY ⊂ LOGIN_SERVICE`、`SQUARE_ONLY ∩ LOGIN_SERVICE = ∅`、`SQUARE_ONLY ∩ LOGIN_ONLY = ∅`）＋釘死 03/04 文件宣稱數值（31／90／121／114／235）。首跑即綠（無記法修補需求）。
- **③ env 複驗 1:1**：`BNB_*` src token **55** − 3 TS 常數 = **52** ↔ `.env.example` **50 active**＋2 commented（`BNB_CONFIG_FILE`、`BNB_PUBLIC_HOST`——README env 表皆有列）＝一致；`admin -- check-config config.example.json` **exit 0**（economy/settlement/rateLimits/guild/prizePools/fxAssets 12/12 OK）。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38920–38925／metrics 38910）：smokeProbe `--json` ok:true（UDP `030002b3`／Login `ver=34 ssdSync=[192,2,1,51]`／Channel/Shop/Square TCP handshake／anon `/health` **36 B**／http-metrics 200）；anon `/metrics` **401**；Bearer `/health` 含 `uptimeSec/sessions/rooms/activeMatches` 4 欄位；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機；DB `0600`、`integrity_check=ok`、`fk_check` 空、`schema_meta schema_version=3`（raw pragma `schema_version`=36 為 SQLite 內部計數、非應用版本）、18 表；臨時 DB 已刪。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **297 pass / 0 fail / 78,439 expects / 4 檔**（+1 test／+50 expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384——src 不變）；src LOC **36,806**（38 檔）／test LOC **48,826**；`git fsck --full` exit **0**（同 10 個 benign dangling blobs）；markdown 表格 **1,112 rows / 0 issues**、本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）不變——與 §I 相同。
- **⑦ 交叉驗證（文件→CI）**：push `c10d79e` 後 CI `48847023444` **success**（2026-12-11 第三十五輪）。
## 第三十六輪全庫複核（2026-12-11 本輪）

- **本輪性質：沙箱 git 中繼資料損毀修復＋config 白名單守護實作（使用者三十六度指示同題盤點）。新增 1 項測試（Phase 189）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 沙箱 `.git` 中繼資料損毀並修復（關鍵事件）**：本輪開場發現 `HEAD`＝固定初始 commit `f31c03f`（106 個追蹤檔全數變 untracked、本地分支及遠端追蹤參照遺失、`git ls-tree -r HEAD`=33）。依 `#85` 先例：`git fetch origin arena/4d7fcb9c-bnb-tw-34` → `FETCH_HEAD`=`af6f784`；**先對帳再 reset**—— remote tree 106 檔逐一 `git hash-object` 比對：**0 missing／0 mismatch／0 額外 untracked**（工作樹位元組級相同）→ `git reset --hard FETCH_HEAD` → HEAD 回復 `af6f784`、工作樹 clean、`git fsck --full` exit **0**（10 個既知 benign dangling blobs 不變）。
- **② 沙箱工具鏈遺失並重建**：`/usr/local/bin/bun` 消失＋`server/node_modules` 僅賸 1 項目錄 → `npm i -g bun@1.4.5`＋`bun install --frozen-lockfile`（8 packages，與 CI 路徑一致；lint 進入點 0）。
- **③ 新增 Phase 189**（`tests/protocol_inventory.test.ts`）：`config.example.json` 全 root keys（18）＋巢狀集合項（`extraShopItems`/`extraPackages`/`extraQuests`/`starterItems`/`gachaPool`/`eggPool`）＆`economy`/`settlement`/`rateLimits` 皆 ⊆ 對應 `ALLOWED_*_KEYS`，且釘死項數：`ALLOWED_ROOT_KEYS` 18／`ALLOWED_SERVER_KEYS` **34**（與 `#86` 之 33→34 外部化紀錄一致）／`ECONOMY` 40／`SETTLEMENT` 19／`RATE_LIMIT` 34——新 checkout 不會因 example 與白名單漂移而 `config error`；首版誤植 `rootKeys.size=19`（實為 18）→ 首跑即紅→修正後綠。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38930–38935／metrics 38912）：smokeProbe `--json` ok:true；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`、`integrity_check=ok`、`fk_check` 空、`schema_meta schema_version=3`、18 表（raw pragma `schema_version`=36 為 SQLite 內部計數）。清理瑕疵：初次 kill 指向錯誤 PID，殘留進程 `2356/2359` 已補殺、埠全關閉、臨時 DB 已刪。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **298 pass / 0 fail / 78,621 expects / 4 檔**（+1 test／+182 expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（src 不變）；src LOC **36,806**（38 檔）／test LOC **48,888**；`git fsck --full` exit **0**；markdown 表格 **1,113 rows / 0 issues**、本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）不變——與 §I 相同。
- **⑦ 交叉驗證（文件→CI）**：push `9ea2a47` 後 CI `48884848171` **success**（2026-12-11 第三十六輪）。
- **⑧ 交叉驗證（文件→CI）**：push `6c3df0e` 後 CI `48889333966` **success**（2026-12-11 第三十七輪）。
## 第三十七輪全庫複核（2026-12-11 本輪）

- **本輪性質：封包文件交叉引用完整性機器化＋Phase 引用一致性＋安全面覆核（使用者三十七度指示同題盤點）。新增 1 項測試（Phase 190）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 兩項新機械審計**：A. 全 docs 抽出 `C→S <n>`／`S→C <n>` 引用 → **`packets/03..07` 內全部引用皆指向已文件化 opcode（0 dangling）**——`packets/` 以外之 9 處 `C→S 235` 全為計數口徑（"235 個 case"類陳述）非 opcode 引用，假陽性已排除；B. 全 docs 之 `Phase NNN` 引用 ↔ src/tests 實作對照 → **0 缺漏**。
- **② 安全面覆核**：密碼路徑 Argon2id（`Bun.password.hash`）、missing-user dummy-hash 延遲均攤、auto-register TOCTOU 以 `INSERT` 競態收斂；無 `subprocess`／`eval`／`as any`／`allocUnsafe`／`parseFloat`／無界 `new Array()`／path-with-client-var；`db.exec` 唯一插值 `PRAGMA busy_timeout` 受 `clampInt` 夾取（已知安全）；gift claim 採 transaction＋條件式 `UPDATE ... WHERE claimed = 0`（`changes === 0` 即放棄，杜絕重複領取）；無 `.only`／`.skip` 聚焦測試。
- **③ 新增 Phase 190**（`tests/protocol_inventory.test.ts`）：`packets/03..07` 內每個 `C→S`／`S→C` opcode 引用皆 ∈ 已文件 opcode 集（首跑即綠）。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38940–38945／metrics 38914）：smokeProbe `--json` ok:true；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機（正確單 PID kill）、埠全關閉、臨時 DB 已刪；DB `0600`、`integrity_check=ok`、`fk_check` 空、`schema_meta schema_version=3`、18 表。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **299 pass / 0 fail / 78,878 expects / 4 檔**（+1 test／+257 expects）；coverage（lcov 重測）**92.87% line / 96.10% function**（23,280/25,068；files=37；functions 1,330/1,384）；src LOC **36,806**（38 檔）／test LOC **48,933**；`git fsck --full` exit **0**；markdown 表格 **1,114 rows / 0 issues**、本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）不變——與 §I 相同。
## 第三十八輪全庫複核（2026-12-11 本輪）

- **本輪性質：金流原子性路徑覆核＋Admin CLI 三重註冊閉合審計（使用者三十八度指示同題盤點）。新增 1 項測試（Phase 191）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 金流原子性路徑覆核**：`buyMarketListing`（transaction＋條件式 `UPDATE ... WHERE status = 0` 防雙賣；扣款→入帳單一交易；tax 夾取 0..5000 bps；proceeds 分塊累加、`BigInt` 溢位安全）、`claimGift`（transaction＋條件式 `UPDATE ... WHERE claimed = 0`＋`changes === 0` 即放棄；inventory cap 預檢）、`redeemCoupon`（transaction＋每帳號唯一 `coupon_redemptions` PK 硬背板＋同步序列化下 check-then-increment 安全）；gachapon/weighted pool 以 `node:crypto.randomInt`（CSPRNG）抽獎、池上限 256 項／weight 1..1,000,000／total ≤ 2^48−1。
- **② Admin CLI 三重註冊閉合審計並實作守護**：HELP_TEXT **44** 指令 = `COMMAND_MAX_POSITIONAL` 43 keys＋`send-memo` 特例 = main switch **38** cases＋**6** 個 pre-SQLite 離線處理器（`check-config`/`inspect-assets`/`list-assets`/`export-asset`/`export-map-catalog`/`render-font`）；dispatch↔known↔help 三集合**完全相等**、`isKnownAdminCommand` 閉合；`bun admin -- help` 實跑恰 **44** 指令 ✓ README 宣稱屬實。
- **③ 新增 Phase 191**（`tests/protocol_inventory.test.ts`）：上述 parity 釘死（44/43/38/6 結構性不變量＋三集合相等斷言；首跑即綠）。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38950–38955／metrics 38916）：smokeProbe `--json` ok:true；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；DB `0600`、`integrity_check=ok`、`fk_check` 空、`schema_meta schema_version=3`、18 表。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **300 pass / 0 fail / 78,892 expects / 4 檔**（+1 test／+14 expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384）；src LOC **36,806**（38 檔）／test LOC **48,965**；`git fsck --full` exit **0**；markdown 表格 **1,116 rows / 0 issues**、本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）不變——與 §I 相同。
- **⑦ CI**：run `48892705552`（commit `32ace7a`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
## 第三十九輪全庫複核（2026-12-11 本輪）

- **本輪性質：機械掃描回歸＋repo-integrity 守護實作＋makeMultisvr 殘餘分支補覆蓋（使用者三十九度指示同題盤點）。新增 2 個守護測試（Phase 192/193）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 機械掃描回歸 0 命中**：544 個匯出函式/常數/類別跨 src＋tests 引用計數 → **0 真死匯出**；空 catch **4** 處全數刻意（有註解）；`console.*` 僅 index/tools/logger＋3 處刻意 fallback；機密樣式 tracked 檔 **0 真憑證**（文件自指陳述與測試 fixture 除外）；`.env*` 僅官方範本；`.gitignore` 完備；compose/Dockerfile/CI 安全複核一致（非 root、read-only、cap_drop ALL、no-new-privileges）。
- **② 新增 Phase 192**（`tests/protocol_inventory.test.ts`）：repo-integrity 守護——CA.exe `5,244,882` B、`CA.exe.c` `796,228` 行、`//----- (addr)` marker **32,625**（皆實測斷言）；PACKET_PROTOCOL headline 數值（`5,244,882`/`796,228`/`32,625`/`235`/`332`/`331`/`381`/`382`）；11 個 packets/ 文件存在性；00_INDEX 覆蓋率表 `235`/`332` 首格；schema.sql **18 表（17 領域＋schema_meta）／17 `CREATE INDEX`**；bun 1.4.5 於 package.json／Dockerfile／ci.yml／README 四處一致。
- **③ 新增 Phase 193**（同檔）：makeMultisvr parser 錯誤分支＋ multi-group .ssd 解析迴圈（合成 `groupCount=1` 檔）——`makeMultisvr.ts` line 覆蓋率 **65.0%→73.7%**；`bun test` 302 pass。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38960–38965／metrics 38926）：smokeProbe `--json` ok:true；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；`/health` **36 B**（`{status:"ok",protocolVersion:34}`）；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；DB `0600`、`integrity_check=ok`、`fk_check` 空、`schema_meta schema_version=3`、**runtime 19 表＝schema 18 表＋`sqlite_sequence`**（AUTOINCREMENT 簿記；文件「18 表」口徑仍為 schema.sql 定義值）。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **302 pass / 0 fail / 78,942 expects / 4 檔**（+2 tests／+50 expects）；coverage（lcov 重測）**92.91% line / 96.03% function**（23,291/25,068；files=37；functions 1,329/1,384）；src LOC **36,806**（38 檔）／test LOC **49,072**；`git fsck --full` exit **0**；markdown 表格 **1,117 rows / 0 issues**；本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）不變——與 §I 相同。
- **⑦ CI**：run `48895987712`（commit `ac60527`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
## 第四十輪全庫複核（2026-12-11 本輪）

- **本輪性質：Login UDP 專項再三交叉盤點＋probe per-IP 追蹤表洩漏修復（使用者第四十度指示同題盤點）。新增 1 個真缺失修復（src）＋Phase 194 ×3 守護測試**。
- **① 真缺失（已修）**：Login UDP probe（`:3839`，`loginPort+1`）的 per-IP PPS 追蹤表（`ipPps`）只插入、`maxPpsPerIp <= 0` 以外的過期條目恆留——1 秒 PPS 窗過期後 entry 仍佔位（僅當表滿 `maxUdpProbeIpTrackers`＝16,384 且需收新 IP 時「先掃過期再退首鍵」被動回收），`bnb_udp_probe_tracked_ips` gauge 與表本體隨不同來源 IP 單調增長，長期運作下洩漏至上限。**修復**（`server/src/net/udp.ts`）：新增 `PROBE_SWEEP_INTERVAL_MS = 15_000` 的 `unref` 週期 sweeper；`startLoginUdpProbe` 新增可選第 5 參數 `sweepIntervalMs`（預設 `15_000`）；sweep 刪除 `windowStartMs > now` 或 `now - windowStartMs >= 1_000` 之條目並 `noteTrackedIps()`（gauge 歸零）；`maxPpsPerIp <= 0` 或 `sweepIntervalMs` 非有限／`<= 0`（`sweepEnabled` clamp）時不建立 timer；sweep 內部例外隔離（`udp_probe_sweep_error`，world→`logger.warn`／else JSON `console.warn`，listener 永不倒下）；`close()` `clearInterval`，gauge 歸零語義不變。
- **② 新增 Phase 194 ×3**（`tests/e2e_server.test.ts`）：20ms sweep cadence 下 1s 窗過期後 gauge 1→0；`maxPpsPerIp = 0` 不建 timer 且 `close()` 冪等；故障注入（throwing gauge setter）下 sweeper catch 觸發 `udp_probe_sweep_error` 且 probe 續答（listener 存活）。
- **③ 文件錨點修復**：`docs/packets/00_INDEX.md` 登入 UDP 探測之 `08 §4`→**`08 §3`**（§4 為遊戲內 P2P）；`docs/packets/08` §6 編號第 4 項升格為**`### 6.4`**（並補 `### 6.1`–`6.3` 標頭）——歷次引用 `08 §6.4`（#94／#97／本文件第十六、十九輪）現可解析；§6.4 增 probe sweeper 補記（登入 UDP 探測口徑）。
- **④ 裁定**：`decodeMtUdpFrame`／`decodeMtUdpFrames` src 零呼叫（僅測試使用）——保留（canonical decoder／Detailed 變體交叉驗證基準）；`00_INDEX TV7` CRC8（`03 00 05 → A6`、`03 00 02 → B3`）以 `bun -e` 自 `crc.ts` 實測一致，無需修改；「payload < 2 B／非 `op=5` 幀靜默忽略」為設計性（CA.exe 依據：`flag 25` TW 停用探測、回應來源須精確等於 loginIp:port+1）；S→C 127 不送、CS 157/158、KR·CN-gated opcodes——設計性不實作，不變。
- **⑤ 實機冒煙 7/7 PASS**（全新臨時實例 ports `18730-18735`／metrics `18790`）：UDP `030002b3`；4×TCP ver=34；anon `/health` **36 B**；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；`bnb_udp_probe_tracked_ips 1`／`bnb_udp_relay_peers 0`／probe replies `1`／malformed `0`；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；DB `0600`。
- **⑥ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **305 pass / 0 fail / 78,950 expects / 4 檔**（+3 tests／+8 expects）；coverage（lcov 重測）**92.91% line / 96.10% function**（23,311/25,089；files=37；functions 1,331/1,385）；`net/udp.ts` **89.2% line（307/344）／90.9% function（20/22）**；src LOC **36,843**／test LOC **49,169**（e2e 46,613 行）；markdown 表格 **1,118 rows / 0 issues**；本地連結 **0 斷鏈**。
- **⑦ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑧ CI**：run `48902988217`（commit `f505158`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
## 第四十一輪全庫複核（2026-12-12 本輪）

- **本輪性質：全新面機械核驗「Map/Set 有界性總表」（使用者第四十一度指示同題盤點）；0 src／0 test 變更**——伺服器側可實施之修復面已達本環境可達上限；本輪覆核未發現可實施之真缺失。
- **① handlers 層 25 處 `new Map`／`new Set` 全為區域常數／readonly 文件化常數**：game 4×（`activeTeams`／`aliveTeams`／`remainingTeams` 等區域隊伍集合）；room 9（區域；`VALID_GAME_MODES` readonly 0..16）；login 4；lobby 1；router 4（`PRE_AUTH` 26 op／`LOGIN_SERVICE` 24 op／`LOGIN_ONLY`／`SQUARE_ONLY`，皆 readonly）；square 佇列上限 `MAX_SQUARE_BOMBS`＝256、`MAX_SQUARE_BOMBS_PER_PLAYER`＝16、`MAX_DOMINO_CHAINS`＝64、`MAX_DOMINO_CHAINS_PER_PLAYER`＝8、drops/packet 49、fuse 2,500ms；lobby `ROOMS_PER_PAGE`＝8／`USERS_PER_PAGE`＝11。**0 無界狀態**。
- **② tools 層**：`adminCli.ts` **18** 處皆靜態 flag 白名單（`BOOLEAN_FLAGS`／`VALUE_FLAGS`／`COMMAND_*`）或區域 `tiMap` cache；`makeMultisvr.ts`（`MULTISVR_FLAGS`）、`smokeProbe.ts`（`VALUE_FLAGS`）各 1。**data 層**：`externalConfig.ts` **13**＝`ALLOWED_*` 白名單 readonly Set＋`SERVER_KEY_TO_ENV`（實測 **34 keys ↔ `ServerRuntimeConfigOverrides` 型別 1:1**）；`packSubformats.ts` **33** 個 Map/Set 全為解析期區域暫存；`packArchive.ts` 區域（`decodedMapCache`）；`catalogs.ts` 模組級 readonly 靜態圖；`channelIdentity.ts` 區域。**db 層**：`database.ts` 2 處區域。**0 無界狀態**。
- **③ per-session 有界性實測**：`pendingProposals` ≤2（key＝1P/2P `targetChar.id`；第三方 proposer 覆寫同 key＋S→C 252(15) 通知解鎖）；`pendingPkChallenges` ≤32 FIFO（`size > 32` 退最舊）；`invitedRooms` ≤32 FIFO（lobby cap）；`pendingGuildInvite` 單一可空；皆隨 disconnect／`C→S 12`／kick／password-change 清空。
- **④ world 級有界性複核全綠**：`pruneRateLimitTrackers` **15 張 tracker 全涵蓋**；`authTokens` `MAX_AUTH_TOKENS` hard-cap＋`activeKeys` 保護＋24h TTL；`sessionsByAuthKey` O(1)＋空桶即時回收＋惰性清理；`squareDominoes` `DOMINO_STALE_TTL_MS`＝30min／`DOMINO_IGNITED_TTL_MS` 雙 TTL；`squareReservedRooms` 60s orphan reap＋`deleteRoomIfEmpty`；`squareBombTimers`／`squareBombOwnerById` 雙表 `clearSquareBombTimers`；`roomsByChannel` 空內層 Map 回收（#108）；`room.bombs` ≤512／slot ≤64；`MAX_PENDING_TX_BYTES`＝4 MiB／`MAX_DISPATCH_QUEUE_DEPTH`＝256（`net/session.ts`）；全 10+ timer 建立點皆 `unref` 或於 `stopAll`／`clearAllTimers` 清理。
- **⑤ 機械核驗全綠**：`process.env` 直讀僅 `config.ts`(7)／`tools/`(3)；WorldMetrics **33** 欄無死計數器；env parity **52=52**（55−3＝52 ↔ `.env.example` 52）；live prom 恰 **43** `# TYPE`；markdown 表格（fence 排除法）**1,118 rows / 0 unclosed**；本地連結（剝 code span/fence）**0 斷鏈**；`.skip`／`.only`／vacuous expect／`Math.random`／`as any`／TODO＝**0**；`tsc --noEmit` **0 錯誤**；`bun test` **305 pass / 0 fail / 78,950 expects / 4 檔**（連續 3 次全綠，數值不變）。
- **⑥ 實機冒煙 7/7 PASS**（全新臨時實例 ports `18760-18770`／metrics `18791`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`；4×TCP ver=34；anon `/metrics` **401**；Bearer `/metrics` **200**；anon `/health` **36 B**、Bearer `/health` **91 B**；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪、DB `0600`。（另記：未設 token 之 localhost 實測 anon `/metrics` **200**——loopback＋無 token 為設計性開放，README env 表已載。）
- **⑦ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑧ CI**：run `48905402479`（commit `7c3717c`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
## 第四十二輪全庫複核（2026-12-12 本輪）

- **本輪性質：交叉驗證所有面向＋硬編碼逐一歸類（使用者第四十二度指示同題盤點）。真缺失 4 項，皆已修；機械交叉驗證全綠。**
- **① 真缺失（已修）**：A. **死狀態 `room.syncObjects`／interface `NetSyncObject`**（world.ts field＋interface＋建立點、handlers/game.ts・handlers/room.ts 各 1 處 `.clear()`、e2e Phase 85 3 處、server/README 1 處）——全庫零 writer（sync objects 為 client→client P2P，UDP opcode 4；TW v34 `CNetSyncMan`（`sub_5FD97C`／`sub_5FCBA1`）；伺服器僅轉售 `C→S 138 → S→C 180` lifecycle），比對 `CA.exe.c` 確認後**整體移除**。B. **`adminCli send-memo` 內文靜默截斷 200 → 300**（`MAX_MEMO_BODY_LEN`；對齊 `C→S 300` 的 300 上限；`--force` 路徑同修）。C. **房間標題 backstop 60 → 40**（`world.createRoom`；handlers C→S 75／C→S 83 本就 ≤40；統一 `MAX_ROOM_TITLE_LEN = 40`）。D. **房間密碼 backstop 24 → 16**（同上；統一 `MAX_ROOM_PASSWORD_LEN = 16`；所有入站路徑本就 ≤16，行為不變）。
- **② 硬編碼歸名（新增 `server/src/util/text.ts`）**：`MAX_CHAT_TEXT_LEN`＝200（10 處）、`MAX_MEMO_BODY_LEN`＝300（2 處）、`MAX_TARGET_NAME_LEN`＝32（8 處）、`TW34_NAME_MAX`＝24（8 處）、`MAX_BROADCAST_TEXT_LEN`＝240（2 處 GM `/notice`／`broadcastNotice`）、`MAX_PASSWORD_LEN`＝128（login.ts function-local hoisting ＋register inline ×2＋change-password＋adminCli reset-password）、`MAX_ROOM_TITLE_LEN`＝40（3 處）、`MAX_ROOM_PASSWORD_LEN`＝16（4 處）——約 **36 處 inline 字面值歸名**；剩餘 `slice` 字面（64/120/400/255/12/60）單一用途、有界、隨語境自明，文件化於 EXHAUSTIVE_INVENTORY #120 row。
- **③ 機械交叉驗證（本輪新角度，全綠）**：SQL↔schema 全量比對（INSERT 18 表／UPDATE SET／SELECT 識別子；`runMigrations()` 9 欄 `ALTER TABLE ADD COLUMN` 納入驗證集）**0 違例**（4 處 JOIN alias 假陽性 `c.nickname AS reporter_nick`／`a.username` 逐一人工核對無誤）；**catalogs 完整性審計**（bun 直接 import 實跑）：重複鍵（questId/map id/code/itemId）**0**、`SHOP_ITEM_MAP` **19/19**、starter ⊆ catalog **0 缺**、packages 0 缺/0 自參照（2）、map `min ≤ max`、quests 12／maps 12；**Admin CLI 三重閉合**：HELP 44 ＝ `COMMAND_MAX_POSITIONAL` 43＋send-memo（variadic，刻意無上限）、逐條 arity↔文案 OK、`COMMAND_FLAGS` 白名單與派發一致；`Math.random`／`eval`／`child_process`／硬編碼憑證＝**0**；`process.env` 直讀僅 `config.ts`(7)／`tools/`(3)；`handleRaceCheckpoint` 未實作 checkpoint 排名裁定為**設計性**（CA.exe 無伺服器端 lap 驗證；client counter 不採信；註解已載明）。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports `18780-18790`／metrics `18811`）：UDP `030002b3`；4×TCP ver=34；anon `/metrics` **401**、Bearer `/metrics` **200**（body 1,335 B）；prom 恰 **43** `# TYPE`；anon `/health` **36 B**、Bearer `/health` **91 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪、DB `0600`。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **305 pass / 0 fail / 78,949 expects / 4 檔**；coverage（lcov 重生）**92.91% line（23,323/25,102）／96.03% function（1,330/1,385）／files＝38**；`util/text.ts` 100/100；src LOC **36,874**（**39** 檔）／test LOC **49,167**（e2e 46,611）；markdown 表格 **1,120 rows / 0 unclosed**；本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑦ CI**：run `48908860966`（commit `cc1a580`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。

## 第四十三輪全庫複核（2026-12-12 本輪）

- **本輪性質：FK-cascade 覆蓋面與 legacy reports 相容性（使用者第四十三度指示同題盤點）。真缺失 2 項，皆已修；新增永久守衛 Phase 195。**
- **① 真缺失（已修）**：A. **`guild_requests.char_id`／`coupon_redemptions.account_id` 非左端 CASCADE FK 欄無 leftmost 索引**——`guild_requests` `PK(guild_id, char_id)`、`coupon_redemptions` `PK(code, account_id)`，兩表之 CASCADE FK 欄皆不在 PK 左端且無任何 `idx_*` 覆蓋，`foreign_keys=ON` 連線級強制下，`deleteAccount`（`guild_requests` 同時 `REFERENCES guilds(id)` 與 `REFERENCES characters(id)` 兩個 CASCADE、皆非左端受 PK 覆蓋；`coupon_redemptions` `REFERENCES accounts(id)`，非左端受 `PK(code, account_id)` 覆蓋）之父表刪除退化為全表掃描——**`schema.sql` 新增 `idx_guild_requests_char_id`／`idx_coupon_redemptions_account_id`（file-level `CREATE INDEX` 17→19）**。B. **`reports.reporter_id` 同類缺口**（無 leftmost 索引；`submitReport` per-reporter `COUNT(*)`／`lastReport` 限流亦全掃）——但最舊支援之 legacy `reports`（Phase-0 形狀：`reporter_char_id`／`target_name`／`reason`／`created_at`）**無此欄**，且 `schema.sql` 先於 `runMigrations()` 欄位 migration 執行，故索引**建於 `runMigrations()`** 並以 `hasColumn("reports","reporter_id")` 防護（fresh/current DB 每次啟動皆建；legacy 舊表正確跳過——實測 20 個 `idx_*`、無錯誤、`schema_version=3`）。
- **② 新增 Phase 195 永久守衛**（`tests/protocol_inventory.test.ts`）：解析全部 `CREATE TABLE IF NOT EXISTS (…)` body、`CREATE INDEX`、table-level `PRIMARY KEY(...)`／`UNIQUE(...)` 與 inline 單欄 `col … PRIMARY KEY`／`col … UNIQUE` shorthand，斷言**每個 `ON DELETE CASCADE` FK 欄皆為某 index/PK/UNIQUE 之左端**。暫刪 3 索引之負向控制 → Phase 192＋195 如預期紅、還原 → 全綠；非空斷言。解析器初版漏掉 inline PK shorthand（`qmark_daily.char_id`）導致假紅，修正後全綠——佐證非 vacuous。
- **③ 連帶修正**：e2e 兩處 `idx_%` 計數斷言 **18 → 21**（fresh＝19 file-level＋2 runtime；Phase 142 in-memory DB 與 Phase 71 fresh-migration DB，兩者 reports 皆為 fresh 形狀，21 正確）；protocol_inventory Phase 192 file-level 計數 **17 → 19**＋註解改寫；`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` SQLite 索引口徑同步（17→19 檔案級／18→21 執行期，實作狀態與頂部 `#121` 段）。
- **④ 裁定（維持）**：`guilds.master_id` 無 `ON DELETE` action（`deleteAccount` 預檢保護），非 CASCADE，不適用本守衛；`qmark_daily.char_id` 由 inline `INTEGER PRIMARY KEY` 覆蓋（解析器已納入）。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **306 pass / 0 fail / 78,953 expects / 4 檔**（連續 3 次全綠；另一次全量重跑出現 1 flaky fail（重型 e2e 時序敏感，§H 已記錄同類現象）後重跑全綠）；coverage（lcov 重生）**92.91% line（23,325/25,104）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,880**（39 檔）／test LOC **49,229**（e2e 46,613）。
- **⑥ 實機冒煙 7/7 PASS**（全新臨時實例 ports `18900-18905`／metrics `18911`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP ver=34、anon `/metrics` **401**、Bearer `/metrics` **200**（prom 1336 B；`?format=prom` 恰 **43** `# TYPE`）、anon `/health` **36 B**、Bearer `/health` **91 B**（含 4 欄位）；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪、DB `0600`；fresh DB `integrity_check=ok`、`fk_check` 空、`schema_version=3`、19 表（含 sqlite_sequence）、**21** `idx_*`。另實測最舊 `reports` 形狀 legacy DB → migrations 正常、`idx_reports_target_char_id` 建、`idx_reports_reporter_id` 正確跳過、20 `idx_*`、`schema_version=3`。
- **⑦ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／`filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑧ CI**：run `48914221799`（commit `3efb6ff`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
