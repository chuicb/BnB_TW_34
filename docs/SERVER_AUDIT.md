# TW v34 伺服器缺口與硬編碼盤點（Phase 166–177）

> **本文件怎麼讀**（2026-12-12 `#152` 整理；2026-12-12 22:xx UTC 文件收尾追加 #152 速覽）
>
> - 本文件為 Phase 166–177「缺口與硬編碼盤點」**主體**（§範圍與結論、§逐項追蹤 38 項審查清單、§Phase 166–177
>   驗證、§後續完成條件）。逐輪「同題再驗」歷史紀錄（第九輪 2026-12-11 → 第七十四輪 `#152`）已整體移至
>   [`docs/AUDIT_LOG.md`](audit/SERVER_AUDIT_REVALIDATION.md) §C（最新一輪在該檔最底）。
> - 現行狀態（2026-12-14 `#168`，見 [`docs/inventory/MAINTENANCE_LOG.md`](inventory/MAINTENANCE_LOG.md) 最新條目）：`bun test`
>   **850 pass／0 fail／2,339,686 expects／15 檔**；`tsc --noEmit` **0 錯誤**；src **37,882 行／45 檔**；test LOC **62,099**；coverage **99.08% line（25,439/25,676）／files＝44**；lcov `DA:0` **237 行／15 檔**（0 A 類、0 未裁定；**不宣稱清零**；本輪 instrumentation 落點 server.ts 回到 45，與 `#164` 一致；`#166` 記 236 為當時值保留）；S→C 實送 **204**、刻意不送＝**127**（Phase 230 鎖定）；prom 現行 **44** `# TYPE`（11 gauge／33 counter）＋ **44** `# HELP`。（`#152` 及 2026-12-13 第十九輪當時值保留於下行。）
>   上一現值參考（2026-12-13 第十九輪，保留不動）：`bun test` **736 pass／0 fail／2,338,804 expects／15 檔**；src **37,795 行／45 檔**；test LOC **58,303**；coverage **98.09% line（25,143/25,632）／files＝44**；DA:0 **489／20**。（`#165` 商場主連線 TCP 修復後為 846 pass／2,339,559 expects／DA:0 237 行／15 檔；`#166` Prometheus HELP 補齊後為 25,440/25,676、DA:0 236（當時值）；`#167` `S→C 206` 選地圖清單空白修復後為 849 pass／2,339,681／37,878 行／62,085 LOC；`#168` 四類盤點第十八輪後為上行現值。）
> - **現行狀態先看這裡**（`#152`，2026-12-12；`#152` 為 Login UDP 窮盡盤點＋Phase 227 實作輪）：`bun test`
>   **452 pass／0 fail／2,325,956 expects／12 檔**；`tsc --noEmit` **0 錯誤**；coverage（lcov 重生）
>   **94.43% line（23,785/25,189）／97.06% function（1,355/1,396）／files＝38**；lcov `DA:0`
>   **1,404 行／20 檔**（`#152` 新增 67 行 src 全數測試覆蓋，DA:0 不變；LF 25,152→25,189／LH 23,748→23,785）；
>   src **37,077 行／39 檔**；test LOC **52,323**；prom 現行 **44** `# TYPE`（11 gauge／33 counter）。
> - 現行值總覽見 `docs/EXHAUSTIVE_INVENTORY.md` 統計總覽／§H；歷輪數值（測試數／coverage／冒煙埠／CI run）以
>   `docs/AUDIT_LOG.md` 各輪段落內紀錄為準（歷史值）。
> - 本輪之前（`#150`，靜默丟包可觀測性輪）：**新角度＝全庫 `catch { … return; }` 靜默吞錯掃描＋類缺口閉環**。
>   ① **缺口已修**：`ClientSession.send()` 於序列化後 payload > `MAX_RX_PACKET_LEN`（131,070 B）
>   時原先**靜默丟棄且無任何 metric／log**——已新增可選 hook
>   `session.onOversizedPacketDropped(bytes)`（`net/session.ts`），`server.ts` 建立連線時接到
>   `world.metrics.oversizedPacketsDropped++`＋warn log（`net.packet_too_large_dropped`），新增
>   **`bnb_oversized_packets_dropped_total`** 指標（prom 恰 **44** `# TYPE`：11 gauge／33 counter）；
>   同類缺口全庫再掃 **0 命中**（其餘靜默吞錯皆為 close-race／bes
>   t-effort 回滾／bool 旗標等有界且預期之窄化路徑，已逐一人工覆核）。②
>   **新增 Phase 228 守衛**（`defensive_branches.test.ts` +3 例：hook 恰收到 140,000 序列化位元組且
>   `socket.write` 從不呼叫、正常小封包不觸發 hook、hook 自身丟錯不得帶倒 session）。
>   **實機冒煙 7/7 PASS**（ports `36000`-`36004`／metrics `36006`）。
> - **`#151` 殘留疑慮裁定輪（零 src／零 test 變更）**：13 項 `#150` 收尾後仍未裁定之疑慮逐一源碼佐證——
>   `str()/encStr()` >0x7fff 安全網（e2e Phase 163／defensive Phase 217／CP950 Phase 208）／`systemTime()`
>   非法年份 fail-closed／`offset` 夾值＋`check()`／`nextSessionId` 僅 log／`channelType=43`（CA.exe
>   `sub_62136D`）／`u32(Date.now())` 線協定／全庫 51 個 SELECT 字面量＋5 處 `setInterval`
>   unref／`externalConfig.ts` 192 鍵閉合／catalogs 加權池與套件展開 cycle＋深度＋maxItems／UDP flood
>   閉環／`adminCli` 無拼接 SQL／`runMigrations()` 冪等／`stripControlChars` 呼叫鏈全覆蓋。
>   **所得：13/13「非缺陷／刻意設計／已守衛」**；現行值與 `#150` 完全一致；明細見
>   [`docs/AUDIT_LOG.md`](audit/SERVER_AUDIT_REVALIDATION.md) §C 第七十三輪。
> - **`#152` Login UDP 窮盡盤點＋Phase 227 實作**：使用者指示盤點「Server 的 Login 的 UDP 部分」——
>   未知／疑慮／硬編碼／缺失未實作——全數徹底弄清並實作完整。① **源碼全量裁定**：`HasFlag(25)` TW≡0
>   客戶端硬保證（`sub_65539A` 全部呼叫點都在 `sub_6553C1`——korea case 1（43 鍵）含 25、
>   **taiwan case 8（35 鍵）無 25**、thailand（32）零旗標、vietnam（64）28 鍵含 56；`sub_655DFD`
>   檔案載入器全庫 0 呼叫點）；**Relay 端點僅由 S→C 137 下發**（`dword_8CE300`／`word_8CE304` 全 binary
>   無任何寫入點；
>   `relayIpv4_host` 雙重 htonl 抵消；私服 `ipv4ToHostU32` BE 正確）——`loginPort+1`（probe）與
>   `publicIp:udpRelayPort`（S→C 137）為兩條互不相干路徑；S→C
>   369 Vietnam-only；S→C 322/326 共用 HasFlag(25) 尾段；`sub_653B88`＝nation→codepage；`sub_5174ED`
>   每次進對戰重複註冊 probe 端點；`myPeerId` 雙重用途；LOWORD 65535→0 wrap。② **已修（Phase 227）**：probe
>   op5 exact-payload `u16_BE(5)` 閘；`rateLimits.udpProbeSweepIntervalMs` 外部化（0=停用／夾 1_000..
>   3_600_000／預設 15_000；35 鍵）；③ **缺失已補**：`collectLoginUdpPortWarnings`（≠loginPort+1／65535 wrap →
>   advisory；
>   `login_udp.port_mismatch` warn）。**實機冒煙 PASS**（ports `18850`-`18854`／`18870`-`18874`：probe
>   `030005a6`→
>   `030002b3`；advisory 於 `BNB_LOGIN_UDP_PORT=18899`（loginPort=18870）正確 warn、預設對齊 +1 靜默；SIGTERM
>   乾淨停機；臨時 DB 已刪）；**CI** commit `644fb30` → run `48995874835` success。明細見
>   [`docs/AUDIT_LOG.md`](audit/SERVER_AUDIT_REVALIDATION.md) §C 第七十四輪、`docs/packets/08_UDP_P2P_AND_SYNC.md` §3.0–3.6／§6.
>   1／§6.4。

## 範圍與結論

本輪對照 `server/src`（37 個 TypeScript 檔）、`handlers/router.ts`、兩份 C→S 協定文件、`CA.exe.c`
的相關讀寫函式，以及既有自動測試。
這是目前**已辨識的問題／風險清單**，不是對整個反編譯客戶端的形式驗證，也不表示列外沒有缺陷。

以「可獨立追蹤的審查項目」分組，本表共 **38 項：缺陷已修 21 項（Phase 166、167 各 3 項，168、171 各 2 項，169、170、172、173、174/175 各 1
項，新增 Phase 175 佔用表修復，Phase 177 新增 Connect TV1、PickItem 6-byte 尾段與 catalogs fallback 防禦加強）、6
項外部限制／整合限制、3 類刻意保留的常數、4 項部署／信任邊界、文件／註解缺陷已修 3 項（Phase 177-#34/#35/#38）、驗證項 2 項（Phase 177-#36；
2026-12-10 `#23` 完整逆向重建後由近似計分 reclassify 為等價驗證）**。分組數不是所有 bug 或所有數字字面值的總數。外部限制項不應被計入已實作功能。

交叉檢查：從 `03_CS_GENERAL_AND_GAME.md` 的標題及 `04_CS_EXTENDED.md` 的表格抽取，共有 **235 個不同 C→S opcode**，
與 router
的 **235 個數字 case** 相符，無文件有而 router 沒有的編號。然而部分 case 刻意忽略，部分只回覆相容資料；
**有 case 不等於完整實作**。235 包含未使用的 C→S
119 說明；扣除該項後為文件索引所列的 234 個活躍 opcode（一般／核心 120 + 擴充 114）。不要把
含保留條目的靜態計數誤認為額外已完成的功能。

## 逐項追蹤

>（Phase 166–177 逐項追蹤，依編號排序；原文中段行號錯置，內容一字未改。）

### #1 — 缺陷：已修

`router.ts` 曾把 C→S 8 當成登出，撤銷登入 Token；`CA.exe.c sub_65941E` 明確送出 `u8 0,u32 totalSize`，`sub_65879D`
送出 `u8 1,u32 chunkLen,raw`，用途是 Crash Dump 上傳。現在丟棄診斷內容，不撤銷 Token、不寫入敏感 dump。新增 E
2E #189，修前 Token 遺失、修後轉服驗證成功。

### #2 — 缺陷：已修

`game.ts handlePlaceBomb` 對 `0x20` 拋球旗標但不足 5 bytes 的尾段，曾補零並建立／廣播水球。`sub_5121C7`
會完整寫入目的地、方向、u16 參數。現在拒絕所有 0..4-byte 尾段；於 #176 增測拒絕時不配置 ID／不建立水球，
以及完整拋球封包仍逐欄傳遞。修前 5 個非法封包建立 5 顆水球，修後為 0。

### #3 — 缺陷：已修

`shop.ts handleListGifts` 啟用 QMark 時，在 query 節流前先查 gift COUNT；即使獎勵被 cooldown／daily cap
擋住仍能反覆查 DB。現在所有 gift COUNT/list 先經 query 配額，配額用盡只略過 gift polling，不阻塞獨立的 QMark
write／daily 配額，也不清除未查詢的 gift signature。新增 #190，三次獎勵都正常，但只允許一次 gift COUNT
（修前為三次）。

### #4 — 外部整合：外部限制

`shop.ts handleRequestChargeUrl`，C→S 281 → S→C 202 僅回零值 billing probe。實際 `config.chargeUrl` 已透過 S→C
16 認證與 S→C 224 發送。這裡仍只返回 預設值 (Fallback)，因為無真實金流契約無法處理實際付款回呼，
不能虛構成功付款。

### #5 — 外部整合：外部限制

`login.ts handleRegister` 的無密碼 Beanfun (C→S 4) 只是本地開發測試。正式對外時已於 `config.ts` 與 `adminCli`
標示應關閉 (`BNB_ALLOW_BEANFUN_AUTO_LOGIN=false`)。仍無法直接對接官方 SSO。

### #6 — 缺陷：已修

`game.ts handleAiBattleSpecialItem`，C→S 159 → S→C 279。現已支援透過 `config.ts` 中的 `economy.aiBattleReward`
給予客製化獎勵，並即時寫入資料庫及廣播，完美取代原本寫死的 `0`，消除最後一塊「部分實作」代碼。

### #7 — 功能：範圍刻意受限

router 的 telemetry／FPS／UDP peer／spawn／sync 及非 TW／停用旗標 case 保持靜默，例如 7、8、11、136/137、148..
150、158、264、312、365、378、385..387（157 另列，見下）。這不是完整的 Crash 收集服務、反作弊驗證或跨區功能。
保存 dump 涉及隱私與容量政策；恢復其他區域功能前必須先核對對應 client flag。157
為客戶端防卡死回報（sub_50D681/sub_50F769：實體卡住超過 0x2710 ms 後回報，
payload `u16 type(0|1), u16 sub_62BECD(dword_8D1814, 0)（反作弊保護值，非使用者 id）, u16 slotIdx [, u16 count, count × (u16 x, u16 y)]`
），位置狀態採客戶端權威、伺服器無需對帳，故靜默丟棄，非 telemetry。（2026-12-11 覆核：`136`=FPS 遙測、`137`=**地圖／事件生成回報**
（`sub_5FB44C` 全 8 呼叫點，非 NAT；見 `docs/03 §137`、`docs/inventory/F_CONCERNS_RESOLVED.md §F-14`）、`148..150`=UDP peer
超時／斷線回報。）

### #8 — 資料：非原版完整營運內容

`data/catalogs.ts` 內建地圖、商品、任務、售價、獎池與經濟為重建／示範配置；
能對應資源不等於還原官方歷史營運資料。`extraMaps`、`extraShopItems`、packages、quests、gachaPool、eggPool 與
economy／settlement 可由外部 JSON 調整，不能任意把所有 Fx 檔案轉成可販售道具。

### #9 — 驗證：外部限制

仍未以原版 Windows `CA.exe` 直接連線進行長時間負載實測，包含戰鬥、商城與廣場；仍需實機進行效能與崩潰測試，
因為目前以 TypeScript 撰寫的 E2E TCP Client 模擬不能 100% 代表真實用戶端之所有怪異行為。

### #10 — 常數：必須保留

`config.ts` 的 protocol 34、TW nation、encStr keys，`codec/structs.ts` TW feature flags、
封包寬度／sentinel／CP950 上限，屬協定契約。隨意外部化或改值會破壞位元組相容性，不是待移除硬編碼。

### #11 — 常數：必須保留

`clientLimits.ts` Square 1..209 玩家槽（NPC 從 210 起）、`channelIdentity.ts` 1024 頻道上限、`game.ts` 8 個
bomber、ItemAttr <116／itemObjId <250 等源自客戶端記憶體邊界。即使配置允許較大數字也不能突破；209
選擇仍待原版客戶端壓力測試。

### #12 — 常數：有證據或可配置回退

Mode 2 territory bitmap 對應 `sub_531842`；地圖 `fxMapIdx` 可由 `Fx.idx` 覆蓋；無配置 Square 的內部 ID 99
有碰撞避讓且須能列入客戶端頻道表；經濟／獎勵／冷卻值走 config。保留來源明確的相容性預設，
而非為去掉數字改壞線上行為。

### #13 — 信任邊界：仍有風險

戰鬥採 client／host 事件回報，`game.ts` 有 `isRoomHost`／`canControlSlot`／存活與節流驗證，
但不等於完整伺服器權威物理、AI 或反作弊。合法 host 自報的移動、命中與模式進度仍需額外權威模擬才能全面證實。
不可宣稱已防住所有作弊。

### #14 — 部署：必須設定

嚴格地圖目錄／tile／start 驗證預設關閉；未提供可用 assets 時不能獲得完整地圖權威檢查。autoRegister、Beanfun、GM、
metrics、publicIp 與防火牆依部署設定。Docker 的生產安全預設不代表本機開發設定同樣安全；啟動前執行 check-
config。

### #15 — 維運：待目標環境驗證

SQLite 單機持久化、計時器／線上狀態為單程序設計；自動測試與 bounded trackers 不代表跨節點部署、災難復原、
真實惡意流量／長時負載已驗證。需另做備份還原演練、容量測試及監控告警，不能靠提高 maxConnections 代替。

### #16 — 缺陷：Phase 167 已修

`game.ts handleKickBomb` 曾只驗證發起端有存活槽或是房主，未驗證 packed 低四位的 acting bomber，
導致活人可冒充他人移動水球。對照 `sub_512568` 發送 `(motionKind<<4)|actorSlot`、`sub_519BF3` 以低四位查
bomber，現在要求 actor 為存活且受發起端控制的玩家／AI、slot <8，motionKind 限 0..7。房主不能冒充其他真人；
仍能控制 AI，2P 控制分支保留。水球本身可屬於別人，不能錯把 bomb owner 當 actor。#176 增測修前冒充會把 x=3
改成 6，修後不變，合法踢／拋仍逐欄廣播。

### #17 — 缺陷：Phase 167 已修

`square.ts handleSquareBomb` 對 `0x20` 旗標但尾段不足 3 bytes 曾補上來源座標／方向並配置 ID、建立 timer。
現在先拒絕 0..2-byte 尾段；#191 修前建立 3 個 timers，修後 0，ID／owner map 均不變。`sub_5E8199` 原版 sender
不含此尾段；保留完整的既有 throw extension，因 `sub_5E8DB5` 接收端可讀此格式，不將 extension
宣稱為原版發送行為。

### #18 — 缺陷：Phase 167 已修

`game.ts handleDropItems` 僅在載入 collision grid 時限制批量為 map width，無 assets 時可送 20..32 件，違反 `sub_52463F`
的 `cnt <= sub_527F92(map)`，客戶端會整包不處理但伺服器已扣 droppedItemCount。現在無 grid 也依全部 569 張原版
battle map 的 15 欄寬限制；有 grid 仍用其 width。沿用原有裁切策略，超出單包上限的項目不配置 itemObjId、
不扣本局配額；未自動追加其他掉落。#176 增測無 grid 下 20 件輸入只送 15 件並精確扣 15。

### #19 — 缺陷：Phase 168 已修

`game.ts handleInteractiveTile`（C→S 121 → S→C 148）只在有 collision grid 時檢查 `dir <=3`。`sub_5177BC` 將
dir 交給 `sub_439C25`，之後 `CGODart::sub_43E6FF` 直接使用 `dword_8C81BC/C0[2*dir]`。這是客戶端方向表邊界，
不是可選的地圖碰撞檢查。現在無 assets 也拒絕 4..255；#192 逐一送入這 252 個值，確認不會廣播且 rejected
計數精確 +252，同時 0..3 保持完整欄位回覆。修前首個收到的方向為非法 4。

### #20 — 缺陷：Phase 168 已修

`game.ts handleSlideBomb`（C→S 135 → S→C 174）未驗證 packed 低四位的 acting bomber 及高四位方向。`sub_51260C`
發送本地槽位與方向；`sub_519A3A → sub_45ECE2` 將高四位存為方向，`sub_45ED7C` 直接用其索引方向向量表。現在
actor 必須為發起 session 所控制的存活、已佔用 `<8` 玩家／host AI，dir 限 0..3，與 kick 共用 actor
驗證以防漂移。#193 修前首個收到冒充 host 的 packed=0；修後拒絕冒充／空槽／死亡 actor／4..15 方向，
保留四種合法方向與合成 2P／host AI 控制分支。

### #21 — 缺陷：Phase 169 已修

交叉比對 client vtable 與 sender/receiver 後修正三處錯接：CS 122 (actor, flags, y, x) → SC 149 (flags, y, x)；CS
124 (y, x, actor/dir) → SC 157；CS 129 是競速圈數／checkpoint 回報，不再錯送 SC 157。#194 驗證欄位、flags、
方向與 actor 邊界。伺服器仍未建立權威地面狀態或競速路線／計分，真實 Windows 客戶端效果尚待驗證。

### #22 — 缺陷：Phase 170 已修

無地圖資源時 CS 139 曾把 `(subY,subX)` 當作父格 `(x,y)`，錯誤記分並轉送超出 26×45 的子格；
有效右側子格亦不能正確記分。有／無 grid 現均將 `(subY,subX)` 映射到 `(floor(subX/3),floor(subY/2))`，無 grid
使用原版 battle 地圖 15×13 作回退，無效項不廣播或記分；有 grid 時仍過濾靜態牆。#195 修前轉送 5 筆（應為 2），
修後檢查邊界、同父格去重、CS 140 覆寫與全無效封包。自訂地圖無 assets 時僅有保守回退，不代表已知其真實尺寸。

### #23 — 驗證：無碼變更（已完整逆向重建並證明等價）

`sub_531842`（`L270826`）完整語義已逆向：中立池 `this[62]`／累計 `this[63]`、`this[54..61]` per-team 擁有數、`this[slot+281]`
per-slot 計數、`this[slot+292] += tileCnt × scorePerTile`（per-slot 加權顯示分數，TW v34
客戶端無以此決勝負的路徑）、`sub_532B40` 逐格水球全滅檢查＋換狀態 2、出口 `sub_53303E`（`L272397`）活躍隊
bitmask 取 leader 並對 `this[62]+this[team+54] < leader` 之隊於 `this+40081` CAreaIndicator 設出局旗標（純渲染，無封包、無勝負分支）。
伺服器 `room.bulaTiles`（`Map<key, teamId>`
逐格覆寫）per-team 統計與 `this[54+team]` **精確等價**；timeout 嚴格領先比較與 leader 選舉一致，平手 →
draw（設計決定）。結論：客戶端勝負、計分、抗作弊相關邏輯均無伺服器未實作路徑；顯示分數與出局旗標為純本地渲染、
無網路效果，亦無 wire 決策依賴。**不再標記為近似**。

### #24 — 缺陷：Phase 171 已修

`handlePickLucciBrick` 曾接受只有 3–8 bytes 的 CS 134、把缺失的 u32 補零並捏造 `(0,0)`；9-byte header
無座標也會憑空給獎。`CGOTileStaticLucci::sub_546DFF` 明確寫入 kind、兩個 u32 及零或多個完整座標對。
現在拒絕截斷 header、奇數尾段；無座標時不廣播、不配置 ID、不入帳。#196 修前惡意樣本使餘額增加 30；
修後拒絕並驗證完整封包仍可領獎。此修正不代表已建立真實磚塊或掉落獎勵的完整權威來源。

### #25 — 缺陷：Phase 171 已修

CS 139/140 曾將宣告的筆數裁到剩餘長度，CS 140 更在讀取 objCnt／完整物件前就改寫地盤，導致截斷批次可部分生效。
對照 `sub_514BC6`／`sub_533807` 的完整 sender 格式，現先驗證所有宣告的資料與必要 objCnt，
再開始修改狀態或廣播；保留 CS 140 既有最多處理 32 個物件的限制。#197 修前收到不應出現的 SC 181；修後驗證部分
tile／object 無廣播、無狀態或 ID 改變，完整封包可用。

### #26 — 缺陷：Phase 172 已修

CS 140 物件座標在無 grid 時沒有邊界檢查，SC 182 `sub_531842` 直接呼叫 `sub_52677D` 並以 `3213*y+63*x` 寫入 CP
layMap 的固定 51×51 `CGOItem` 陣列，可能覆寫客戶端記憶體。CS 134 同樣在無資源時允許 13×15 地圖外座標、
錯誤入帳。現在兩者無 grid 使用原版 battle 15×13 回退，有 grid 使用地圖尺寸且絕不超過 51×51；#198/#199
修前均重現非法項。自訂超大地圖本身是否可安全載入仍未驗證。

### #27 — 缺陷：Phase 173 已修

`sub_546C4F` / `sub_608738` 分別產生 ItemAttr 類型，SC 173 `sub_51788F` 與 SC 182 `sub_531842` 將第一個 byte
作 item type、第二個作 box ID，經 `sub_52677D` → `sub_608780`、`sub_45F7B9` 分別索引 CItemBoxMan／ItemAttr。
舊程式卻送出 `(分配的 ItemAttr ID, incoming type)`，造成道具類型錯誤並允許 SC 173 非法 item type。現送 `(incoming type <116, 分配 box ID 1..249)`
；#200 在 ID=200、type=37/44 下驗證欄位與 116 拒絕。舊「134 kind <250／173、182 ID <116」敘述已被推翻。

### #28 — 外部限制：信任邊界

掉落 box ID 原先僅由 shared `nextBombId` 模 249 分配；現已新增 `activeItemBoxIds` 即時佔用表追蹤，
並於拾取或滿 249 時進行安全剔除，防堵了重用在場 ID 導致客戶端覆寫崩潰的風險。CS 134 Lucci 入帳另由 `brokenBricks`
／`brokenBrickCount` 逐格去重與 `maxBrickRewardsPerRound`（`min(max, grid.totalDestructible)`）封頂。
殘餘信任邊界：炸彈/位置之權威物理在原版協定中即為 host-authoritative——伺服器未即時解碼 UDP
內層子封包做位置模擬（相當於在伺服器重寫一份客戶端物理引擎，架構性變更，且原版即不存在伺服器端移動校驗通道），
故未實作全權威拾取時機／防重放；需另立里程碑（P2P UDP 內層封包解析＋權威移動模擬）方可徹底解決。

### #29 — 缺陷：Phase 174 / 175 已修

Battle CS 107 與 Square CS 369 extension 的完整拋球尾段原本未驗證方向。SC 140 `sub_5186CA`／SC 340 `sub_5E8DB5`
均經 `sub_50E0DF → sub_446FE0` 保存方向，`sub_447392` 後續直接用其索引方向表；非法方向可能造成客戶端越界。
現在兩處均在配置 ID、建立水球／timer 之前拒絕 4..255，無需 collision assets。#201 及擴充 #191 分別驗證 252
個非法值與 0..3 合法值；修前分別建立 64 個 battle bombs、16 個 Square timers。Square stock sender 不含此
extension，測試不宣稱原版 sender 會傳送它。另外 CS 107 原先在 `handlePlaceBomb` 未強制限制 ownerSlot < 8（`sub_50D35D L254059` 在 `slot >= 8`
時回傳 `0`，`sub_5186CA` 讀取 `0`，產生無效水球）。現一併補齊，並於 #176 增加 `slot >= 8` 拒絕測試。

### #30 — 缺陷：Phase 175 已修

`game.ts` / `world.ts` 修正了物品及磚塊生成之掉落 ID 佔用表 (`allocItemBoxObjId`)。原實作透過對 `nextBombId`
取餘數以產生 1..249 循環，發生極端全地圖掉寶碰撞時會產生未釋放物件之重用；目前已改採嚴謹之 `activeItemBoxIds`
佔用表與即時驅逐回收機制，徹底根除重用引起之 Windows Client Heap Overwrite 當機崩潰潛在風險。

### #31 — 缺陷：Phase 176 已修

`login.ts` 送出 S→C 4 登入成功封包時，在 `sub_5D346B` 標準 trailer（globalFlag288/292/Temp/368 + u16
globalFlag512 + u8 globalFlag680，TW v34 無 KR `globalFlag684`）之後，額外寫入 1 個 u8（註解 `extra flag for sync`）
與 2 個 u32（註解 `extra payload`），合計多出 9 bytes，再寫 u32 badgeDefCount。TW v34 客戶端在 `HasFlag(8)`
（TW=啟用）時於 680 欄位後直接呼叫 `sub_6631A6 → sub_652B92`（`CA.exe.c:528441`/`542922`）讀取 u32
badgeDefCount；`sub_722990`（`CA.exe.c:711767`）恰好讀 4 bytes，並無任何前置 u8／u32。多餘的 9 bytes
使客戶端把錯位資料當成 badgeDefCount（E2E 實測讀出 0xCC4A5246 = 3,428,620,742），隨後逾界讀取 badge
列表並造成整包錯位。現已刪除這三個寫入，封包與 `docs/packets/05_SC_CONNECT_AND_COMMON.md`
§2（`u32 badgeDefCount` 直接接在 `globalFlag680` 之後）及 E2E `parseSc4LoginOk`（逐欄驗證且 `remaining === 0`）
完全一致。修前 162/221 E2E 失敗，修後全數通過。另外，測試側的 0xFFFE→1 wrap
斷言在掉落物佔用表（`activeItemBoxIds`，Phase 175 #30）引入碰撞重試後不再與「單次分配後 `nextBombId === 1`」
相容；測試已改為每次重設 `nextBombId` 時同步 `activeItemBoxIds.clear()` 以隔離 wrap 不變式。另將 E2E 內所有 `assetsDir`
／`config.example.json`／`adminCli.ts` 路徑改為 `join(import.meta.dir, …)` 絕對路徑（含 spawnSync 的 `cwd`），
測試從 repository root 與 `server/` 目錄皆可全綠；root 專屬的 fxAssets 斷言以 `BNB_ASSETS_DIR` 暫時釘到 repo
root 後再還原。

### #32 — 缺陷：Phase 177 已修

`codec/structs.ts buildConnectPayload` 與 `CA.exe.c` `CNetworkFacade::sub_66163D`（`L541502`）逐欄對齊：TW v34 `HasFlag(4)==0`，
客戶端**不**讀取 3×u8 區塊（`+372/+376/+380`）與尾隨 u16（`+514`），login Connect 的尾欄為無條件的 `u8 patchFlag`（`*v15 = (v12 != 0)`，`L541575`）。非 login
 Connect 僅 `[u8 isLoginServer]`。伺服器 Connect（TV1）現固定為 23
 B（`00 | i16 ver1 | i16 ver2=34 | u32 sessionKey | str serverMsg | u8 isLoginServer [+ u8 0 | str url | u32 dynImgVer | u8 patchFlag]`）
，與 `sub_722C50/sub_722CC0/sub_723760` 的讀取順序及 `sub_66163D` 的分支完全一致。

### #33 — 缺陷：Phase 177 已修

`game.ts handlePickItem` 舊有「6-byte 尾段」分支（非 TW v34 格式；`CA.exe` 該 handler 只寫出 `(u32 p1, u32 p2, u32 p3, str tag)`
12 B + 可選 tag），會把錯位尾段誤判為 reward。已移除；wire 尾段固定為 12 B triple + 可選 tag str。非零 triple
採用 `{slot:p1&0xff, param:p2&0xff, val:p3>>>0}`；全零則 `isTwV34CoinRewardItem(itemId)`（TW v34：型別 97 idx
50–54、型別 99 idx 37–47）→ `{1,0,0}`。現行 E2E 從未發送 6-byte 尾段；全套 221 測試回歸通過。

### #34 — 文件缺陷：Phase 177 已修

全 `docs/` 與根目錄 `.md` 共掃 **887 個唯一 `sub_` 引用**（Phase 177 當時計數；2026-12-10 複驗：**934**
個唯一引用、32,625 個 marker、僅 **3** 個無 marker 且全為下述保留註記，詳見 `FINAL_AUDIT_REPORT.md`），
比對 `CA.exe.c` markers 找出 **10 個無 decompiler marker 的引用**（當時計數），逐一判定並處理：(1)
已移除並重寫引用位置 — `sub\_5D2411`/`sub\_5D4E3A`/`sub\_5D68B3`（docs 05 S→C 35/36/37，憑空捏造之 handler 與 B
eanfun OTP 語義）、`sub\_4D9578`/`sub\_4D976A`/`sub\_4D9842`（docs 05 S→C 26/27/28，捏造之 Lobby 預覽畫布
handler）、`sub\_5027DE`（docs 06 S→C 136，捏造之 host 指定 handler）；(2) 保留並明確註記 — `sub\_542A5B`
（docs 06 S→C 152：確認為 `CTimebombComponent` **`+12` subobject vftable `0x80D3B0`** slot `+100` 的裸 `c3`
stub（RTTI COL `offset=12`；完整物件 vftable `0x80D3C4` slot `+100` 為 shared `0x530830`，回傳元件 id），無
decompiler marker，已改為明確註記；`sub\_542630` 為該 subobject vftable slot `+96` 之真實函式，op 152
恆不匹配（全 15 個元件 id 皆 ≠152）→ 靜默丟棄；並更正 S→C 186 全列為 global S→C registry
 路徑（`sub_542762`→`CGameServerPacketHandler<PTimebombServer>::sub_542657`
；`L285686` 註冊／`L285611` 反註冊；`CMainWnd::sub_6341F4` 先查 `dword_92177C`（TW v34 空）再查 `dword_8D8EC4`，
雙 miss 才 active-stage `vtable[+184]` fallback）與 §4.2 Timebomb 元件列（主 vftable `0x80D3C4`））、`sub\_655101`
（docs 01：`CA.exe.c L56049` guessed-type `jmp 0x655057` thunk，已註明）、`sub\_591ADF`（docs 07 S→C 197：
僅作為「歷史版曾誤列之不存在 handler」的更正註記保留）。docs 01 `sub_5FB053`（`CClientSocket` ctor）、docs 05 `sub_65D3FB`
（`CChannelInfo` ctor）、docs 06/07 `sub_43801F`（`CSlotAccessoryPacket` ctor）皆存在，無需變更。另驗證所有 `L<n>`
行號 ≤ `CA.exe.c` 總行數 796,228（0 違反）。另以程式掃描比對「伺服器實際送出的 S→C opcode」（199 個唯一實送 = `withOpcode(N)`
唯一字面值 189 − 1 個 `tools/smokeProbe.ts` 的 `withOpcode(0, 2)` C→S 探針 = 188，加 11 個變數 opcode
呼叫點（`login.ts` syncTable `192/2/1/51`、`social.ts` replyOpcode `301/302`、`square.ts` sendDominoError `344/345`、
`session.ts` sendEmpty `48/70/316`））與 docs 05/06/07 各列的 handler 引用：無遺漏列、無不存在之 handler
引用（compat 列 35/36/37、136、197 及其歷史註記皆已重寫或逸出標註，見 #35）。承接 opcode 級重核見 #35。
另完成 markdown 表格逸出全掃描：逐一比對各 md 表格區塊的列管線字元數，修正 9 處洩漏 — docs 05 兼容列（compat
35/36/37 多塞 handler 欄造成欄位不齊）、docs 06 opcode 136 列（同類合併）、docs 06 opcode 186
列尾多出裸管線字元、docs 02 欄位檢查中使用的平行線運算子、docs 04 兩列玩家索引欄位以 0 或 1 表示、docs 10
雙平行線運算子欄位、SERVER_AUDIT #32 證據欄 pseudo-Connect 佈局未逸出之 8 個管線字元（改為跳脫形式）、以及
docs 06 opcode 152 列同前一版所含佔位錯誤（完成 RTTI 全量重驗後整列重寫）。
修正後所有表格區塊列管線字元數一致，含根目錄 md。

### #35 — 文件缺陷：Phase 177（二次覆核修正）

**S→C 26/27/28、35/36/37、136、197 語義全部依 `CA.exe` 重核並改寫**。(1) `S→C 26`/`27`：**TW v34 確有 handler** —
`CChatStage::sub_4D27EA`（`L186877`）→ `sub_4CD76B`（活動廣播，`eventType==12` → gold flag 否則 coupon）
／`sub_4C819D`（系統聊天欄訊息，vtable[+280]）；可由 `CGameStage`/`CPrepareStage`/`CExchangeStage`（經 `CSessionStage`
）與 `CChattingStage`/`CLobbyStage`/`CSquareStage`（直跳 `CChatStage`）之 fallthrough 鏈可達；`CLoginStage`
/`CLoginStageChina`/`CSelectServerStage`/`CShopStageNew`/`CUserMarketStage`/`CCreditStage` 直跳 `CStage` → `LABEL_152`
無相符全域子分派器 → 靜默丟棄；私服從未送出。舊列「全 binary 無分支 → no-op」結論錯誤（掃描僅查 `case`／指針，
漏看 if-delta 鏈），且所謂 handler 名（`sub\_4D9578`/`sub\_4D976A`）確屬捏造（已移除）。(2) `S→C 28`：僅 `CLobbyStage::sub_4EC102`
（`L209090`）處理，依首筆 record `u8 type` 分流雙形態（A: `u8 count>0` `count×(u8 1, str, u8, u8)` → R
ecommendMapDlg；B: `u8 0` `str, str, u16 skip, 8×u16` → EventNoticeDlg）；私服從未送出。(3) `S→C 35/36/37`：`34..38`
為 `00_INDEX` 空號清單內，全 binary 全部分派器與 5 個全域子分派器皆無分支；私服 `35`
（`u8 checkType, u8 taken`）/`36`（`u8 code`）/`37`（`u8 code`）為對 `C→S 34/35/36` 的 compat 回覆。(4) `S→C 136`：
**TW v34 確有 handler** — `CSessionStage::sub_4D9538`（`L192693`，`v8 == 0` 分支）：讀 `u8 hostSlot` → `sub_62A5B7(dword_8D1814, hostSlot)`
（setter `L491051`：寫入 `*(dword_8D1814+356*4)`；getter `sub_62A5C4` `L491058`）；僅 `CGameStage`（`L258248`
fallthrough）/`CPrepareStage`（`L229102`）/`CExchangeStage`（`L404216`）三鏈可達；`CLobbyStage`
/`CSquareStage`/`CChattingStage` 鏈 fallthrough 的是 `CChatStage` 而非 `CSessionStage`，136 於該處靜默丟棄；
準備室（stage 12）房主轉移生效。舊列「`case 136:`／`case 0x88` 全 binary 無 dispatch」為 switch 盲點，已更正；
私服送 `u8 hostSlot`（`room.ts`）並同步送 `S→C 105` 切換 `PRE_Bt_Start`。(5) `00_INDEX` 未使用空號清單回復為
54（`26/27/136` 移除；餘 54 項經程式化比對全部分派器 fork 點與 fan-out 集合確認無 dispatch）。(6) `docs 07` S→C
197 列已註明 TW v34 無 handler（全部分派器 switch 已窮舉讀畢：`189..235` range 無 197；35/36/37 同）；私服
ack compat-only、真正 save 流程 → `S→C 100`。

### #36 — 驗證項：無碼變更

**`S→C 57` (`sub_5D2565`, `L412528`) 全路徑核實**：僅 `CLoginStage` dispatcher（`v8 == 0` → op 57）呼叫；`*(this+1712) != 0`
時讀 `u8 code, str msg`（`sub_7236A0`）並彈出 MessageBox，否則走 `sub_62F929` 強制斷線清理（`sub_62F664` + `sub_6613C0` + `sub_4C4BB7`
）。私服從未送出此包；docs 05 列（handler 存在、欄位 `u8 code, str msg` 正確）保留。另核實 5 個全域子分派器的
opcode 集合：`47816F`={33}、`66CD65`={246 + `sub_49CFD2` memo 鏈}、`59407A`={220, `sub_59E66A`
/`sub_58FABA`/`sub_5A469C`/`sub_5C28D0` leaves}、`59A573`={199,200,202,203,212,224,262,353,356}、`646DB8`=
{200,258,259}（`HasFlag(17)` 閘門）；`34..38`、`26`、`27`、`136` 不在任何集合內。

### #37 — 缺陷：Phase 177 已修（防禦加強）

`catalogs.ts pickWeightedShopItem` 最終 fallback `fallbackShopItems[0]!` 理論上可能回傳 package
wrapper（`type === "package"`）；加權池驗證（`validateAndResolveWeightedPool`：range/重複/wrapper/權重
全檢查並於啟動時 throw）使其不可達，現再以 `find(nonPkg) ?? fallbackShopItems[0]!` 雙保險包住，
確保任何路徑都不會把 package 包裝商品當成單品發給玩家。

### #38 — 文件／註解缺陷：Phase 177 已修（無行為變更）

`game.ts` Bula 結算分數註解對齊二進位：tiebreak 指標為每隊獨立擁有的 parent-tile
數（`CBulaComponent::sub_53303E` `L272397`：`this[54..61]` 掃描、`sub_50D35D`/`sub_438F32`、`sub_530C10(this+40081, team, 0/1)`
標記），13×15 grid 翻轉 ±1；`this[292+slot]` 加權分數（`sub_531842` `this[292+slot] += cnt1*mult`）
僅為結算畫面顯示，客戶端無勝負決策，伺服器無需重現。（玩家 `recordBulaTile`／parent 轉換邏輯不變。）`handleRaceCheckpoint`
（CS 129）註解改為「client-reported, untrusted」。`shop.ts` S→C 197 header 註記為 unused TW v34 slot / compat-
only ack。

> **現行值（2026-12-12 對帳）**：下列 221 pass / 0 fail / 48,758 expects / 3 檔為 Phase 174/176/177 當時之歷史記錄，
> 保留不改；現行為
> **452 pass / 0 fail / 2,325,956 expects / 12 檔**（`#152` 為當時值；現行值見檔首段與 `docs/inventory/MAINTENANCE_LOG.md` 最新條目；`#118` 305 pass／78,950 expects／4 檔為先前當時值，
> 下文 round 段落的 244 為當輪當時值，
> 保留不改）（見 `README.md`／`docs/inventory/H_REVERIFICATION.md`；§H 亦有對照註記）。
## Phase 177 驗證

- 全 `docs/` + root `.md` 的 `sub_` 引用掃描（887 個唯一引用 → 修正／註記後 0 個不存在的非歷史註記）與 `L<n>` 行號上限（796,228）驗證皆為 0
  錯誤。**2026-12-10 重新掃描：934 個唯一 `sub_` 引用，與 `CA.exe.c` 全部 `//----- (XXXXXXXX)` marker（32,625 個）逐一比對，僅 3
  個無 marker（皆為 Phase 177 保留之刻意註記：`sub\_542A5B`、`sub\_655101`、`sub\_591ADF`，逸出形式與裸形式皆納入），0 個未註記的缺
  marker 引用；`L<n>` 上限複驗 0 違反（373 個 `L<引用>`，最大 715,171；`CA.exe.c:<line>` 引用全數 ≤ 796,228）。**
- `CStage` base dispatcher（`sub_4E1393`, `L199887` 起）至 15 個 Stage/CN dispatcher（含
  `CLobbyStage::sub_4EC5C2` `L209304` 的 `case 0x1Cu` → `sub_4EC102`、`CLoginStageChina::sub_5D0E7A`
  `L411452`、`CCreditStage::sub_4D8632` `L191936` 之 `opcode == 7` 分支）及全部 5 個 `LABEL_152`
  全域子分派器已逐函式核對（本輪另以程式追蹤 subtract-chain／`switch` 變數之 opcode 分歧點並匯出全集覆核：發現 `26/27` 為 `CChatStage` 鏈可達、
  `136` 為 `CSessionStage` 鏈可達，`26/27/136` 已從 `00_INDEX` 空號移除；剩餘 54 個空號確認無 dispatch）。`3, 8, …, 370` 共
  54 項覆核零 dispatch。
- TW v34 Connect（`sub_66163D`）逐欄位比對 `buildConnectPayload`：TV1 23 B 完全一致（#32）。
- 完整回歸：**221 pass / 0 fail / 48,758 expect()**（Bun，3 個測試檔）；`npx tsc --noEmit` 無錯誤。
- docs 與程式碼僅文件／註解與上述三處邏輯（#32/#33/#37）變更；`CA.exe.c`、`Fx.*` 與其他原始客戶端資源不變。

> **現行值（2026-12-12 對帳）**：下列 221 pass / 0 fail / 48,758 expects / 3 檔為 Phase 174/176/177 當時之歷史記錄，
> 保留不改；現行為
> **452 pass / 0 fail / 2,325,956 expects / 12 檔**（`#152` 為當時值；現行值見檔首段與 `docs/inventory/MAINTENANCE_LOG.md` 最新條目；`#118` 305 pass／78,950 expects／4 檔為先前當時值，
> 下文 round 段落的 244 為當輪當時值，
> 保留不改）（見 `README.md`／`docs/inventory/H_REVERIFICATION.md`；§H 亦有對照註記）。
## Phase 176 驗證

- `login.ts` S→C 4 移除 9 個不在協定中的額外位元組（`u8 extra flag` + `u32` × 2），badgeDefCount 緊接 `globalFlag680`
  ；
  packet 佈局以合成 client 抓包逐欄比對並與 `sub_652B92` 讀取順序一致。
- 完整回歸：**221 pass / 0 fail / 48,758 expect()**（Bun 1.4.5、3 個測試檔）；`npx tsc --noEmit` 無錯誤；root（
  `npx bun test server/tests/`）與 `server/`（`npx bun test`）雙位置全綠。
- E2E 測試環境路徑全部去除對 cwd 的依賴；`tests_backup/` 與 root 的 `fix_*.patch`
  等先前暫存檔當時保留未動（**現已於 #72 依使用者裁定刪除**）。

> **現行值（2026-12-12 對帳）**：下列 221 pass / 0 fail / 48,758 expects / 3 檔為 Phase 174/176/177 當時之歷史記錄，
> 保留不改；現行為
> **452 pass / 0 fail / 2,325,956 expects / 12 檔**（`#152` 為當時值；現行值見檔首段與 `docs/inventory/MAINTENANCE_LOG.md` 最新條目；`#118` 305 pass／78,950 expects／4 檔為先前當時值，
> 下文 round 段落的 244 為當輪當時值，
> 保留不改）（見 `README.md`／`docs/inventory/H_REVERIFICATION.md`；§H 亦有對照註記）。
## Phase 174 / 175 驗證

- 完整回歸：**221 pass / 0 fail / 48,758 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx
  地圖／theme
  **12/12**）、`git diff --check` 通過。
- #201 與 #191 同時覆蓋無 assets／完整合法尾段及拒絕時狀態不變；測試為合成 client，非 Windows 實測。

## Phase 172–173 驗證

- 完整回歸：**220 pass / 0 fail / 48,616 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx
  地圖／theme
  **12/12**）、`git diff --check` 通過。
- #198/#199 先重現越界物件與磚塊座標；#200 修前 SC 173 為 `(85,37)` 而非 `(37,200)`。測試包含無 assets
  邊界及人造大型 grid；後者只驗證
  handler 限界，不代表客戶端能安全載入大型地圖。

## Phase 171 驗證

- 完整回歸：**217 pass / 0 fail / 48,205 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx
  地圖／theme
  **12/12**）、`git diff --check` 通過。
- #196、#197 均先重現缺陷再修復；測試使用合成 client，並不等於原版 Windows 實測。截斷防護不取代 server-
  authoritative Bula 規則或 client/host 信任邊界。

## Phase 170 驗證

- 完整回歸：**215 pass / 0 fail / 47,958 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx
  地圖／theme
  **12/12**）、`git diff --check` 通過。
- 新 #195 在無 collision assets 的情境檢查有效與越界子格、父格轉換及 CS 140 的座標一致性；舊 #94/#139
  的樣本已依客戶端子格座標修正。合成封包不等同原版 Windows 效果驗證。

## Phase 168 驗證

- 完整回歸：**213 pass / 0 fail / 47,688 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx
  地圖／theme
  **12/12**）、`git diff --check` 通過。
- 兩項缺陷皆先觀察回歸失敗再修復。#192 驗證無 assets 時所有 256 種飛鏢方向（252 拒絕、4 合法）；#193
  驗證滑行控制權、方向、死亡 secondary、完整 6-byte
  S→C payload（不回送 incoming duration）。
- 舊 #93／#96 原先以 host 冒充 guest／固定 actor=1 作為成功樣本，已改成發起者自己的 slot；
  仍驗證原本結算後拒絕及死／活玩家行為，未放寬驗證。
- Phase 168 時第 21 項尚外部限制；Phase 169 的新證據及修正見上方 `#21`。

## Phase 167 驗證

- 三項皆先重現測試失敗再修復；#176 擴充冒充／空槽／slot 8／非法 motionKind／死亡 actor、合法 guest
  踢別人的水球、合成 2P／host AI 控制分支及無 grid
  批量掉寶；#191 驗證 Square 尾段與完整 extension。
- **211 pass / 0 fail / 47,447 expect()**（Bun 1.4.5、3 個測試檔）；typecheck、check-config（Fx assets
  **12/12**）、diff check 通過。
- 2P／AI 控制分支測試中部分槽位是合成狀態，不是原版 Windows 客戶端或額外實際玩家的驗收。
  其餘外部整合與信任邊界未因本輪修復而消失。

## Phase 166 驗證方式

- 三項缺陷皆先新增回歸並實際觀察修前失敗，再修改對應邏輯。
- 使用專案要求的 Bun **1.4.5** 執行 typecheck、完整 tests、`admin -- check-config config.example.json`。
- 保持 `CA.exe.c`、`Fx.*` 與其他原始客戶端資源不變。
- 最終完整回歸：**210 pass / 0 fail / 47,316 expect()**（3 個測試檔，Bun 1.4.5）；typecheck、`git diff --check` 通過；
  check-config 的 Fx 地圖／theme 檢查 **12/12** 通過。
- 額外新增 `protocol_inventory.test.ts`，持續驗證文件與 router 編號集合一致及無重複 case。舊 #114／#117 已調整為新 gift-query 配額語意，
  仍分別驗證 profile limiter 與 QMark 獨立獎勵／冷卻。
- 不可把測試數量解讀成原版客戶端功能完成率。

## 後續完成條件

1. Windows 實測應紀錄原版執行檔／資源版本、配置與封包 trace，依 README checklist 逐項驗收。
2. 真付款／SSO 需先取得服務契約與 sandbox；缺少這些不能安全完成外部整合。
3. AI 特殊獎勵與原版目錄需先確定可信內容／得獎規則；不以任意發幣或假商品填補空缺。
4. 若要求公開多人營運等級反作弊與可用性，另行設計權威戰鬥、負載／復原測試，不把事件轉送層誤標為完整模擬器。

## 逐輪再驗紀錄（#108–#152）

歷次逐輪再驗完整段落（第九輪 2026-12-11 → 第七十四輪 2026-12-12 `#152`）已整體移至
[`docs/AUDIT_LOG.md`](audit/SERVER_AUDIT_REVALIDATION.md) §C；最新一輪為 `#152` 第七十四輪（2026-12-12）。
現行驗證數值見 [`README.md`](../README.md) 現況段與
[`docs/EXHAUSTIVE_INVENTORY.md`](EXHAUSTIVE_INVENTORY.md) 統計總覽／§H。
