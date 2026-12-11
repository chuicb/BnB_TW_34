# 09 — 伺服器重寫架構筆記（TypeScript 7.1 + Bun 1.4.5 + SQLite）

> **Phase 173 更正：** 下列歷史紀錄中若把 SC 173／182 寫成 `(allocated ItemAttr ID, incoming box ID)` 或將 CS 134 類型界限定為 250，均已被 client sender/receiver 比對推翻；正確為 `(itemType <116, allocated boxId <250)`，見 `../SERVER_AUDIT.md` 第 27–28 項。

> **Phase 169 更正：** 以下歷史稽核紀錄若將 CS 122 接到 SC 184、CS 124 接到 SC 149，或將 CS 129 視為 SC 157 packed-slot，均已被新證據推翻。現況及伺服器端權威競速／地面邊界驗證，請以 `../SERVER_AUDIT.md` 第 21 項及封包文件為準。

> **2026-12-10 現行數值覆核（超越頁內各歷史階段戳記）：** 下方各 Phase 段落中的計數為該階段當時值；現行值以此為準——`economy` 外部化鍵 **40**／`settlement` **19**／`rateLimits` **34**（`#85` 後）／`server.*` 白名單 **33**（`#86` 後 `server.*` 白名單 +`orphanReapIntervalMs` → **34**）（`externalConfig.ts` Set 展開與 `config.example.json` 逐鍵對稱，0 缺漏 0 多餘）；`rateLimits.maxUdpProbePacketsPerSec`（預設 `60`，`0`＝不限）亦已外部化（`#79` 本輪）；`/metrics` **43 項 = 32 counters + 11 gauges**（#80 新增 `bnb_udp_probe_replies_total`/`bnb_udp_probe_throttled_total`；#81 新增 `bnb_udp_socket_errors_total`；`#85` 新增 `bnb_udp_probe_malformed_total`＋`bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips` 2 gauges）（`world.ts` `# TYPE bnb_*` 行數實測；頁內『24 項維運計數器』、『3 項 Prometheus 計數器（共 27 項）』『共 `35` 項』等皆為當時值）；測試套件 **293 pass / 0 fail / 78,313 expects / 4 檔**（`#108` 現行值；本段 235 為 `#84` 當時值；`tests/db_foreign_keys.test.ts` 與 `PRAGMA foreign_keys = ON` 修復見 `../EXHAUSTIVE_INVENTORY.md` §G-40／§H）；SQLite 18 表全數 `REFERENCES` 現已於連線級強制（修復前 `foreign_keys=0`，級聯為裝飾）。

> **2026-12-11 現行數值覆核（`#82`，超越上段；本段落 `#82` 當時值為 234/48,811，現行值見下 `#83` 段）：** 外部化鍵數不變（`economy` 40／`settlement` 19／`rateLimits` 30／`server.*` 33）；`/metrics` 仍為 **40 項 = 31 counters + 9 gauges**（本輪無新增計數器——relay Datagram 尾端 CRC 無效位元組沿用 `udpPacketsDropped`、probe 合併幀沿用 `udpProbeReplies/Throttled`）；測試套件 **234 pass / 0 fail / 48,811 expects / 4 檔**（新增 `MTUDPBase framing edge cases` 2 例＋`Config port-collision validation` 5 例）；UDP Probe 現對同一 Datagram 內串接的所有合法幀**逐幀服務**（每 op=5 幀各查 per-IP PPS 預算，舊版僅答覆首幀）；Relay 對合法幀+無效尾部的 Datagram **仍轉發合法幀**且尾部計 `udpPacketsDropped`（舊版靜默忽略尾部）；`config.ts` 新增 `assertNoPortCollisions`——TCP/UDP 同協定族埠位重疊（含 `/metrics` HTTP 埠）於載入期即拋 `RangeError`（舊版於 `Bun.listen`/`Bun.udpSocket` 時才丟不透明 `EADDRINUSE`）；`bun test --coverage` 全檔 **95.68% line / 93.51% function**（config.ts 100% line）。


> **2026-12-11 現行數值覆核（`#83`，超越上段；本段落 `#83` 當時值為 48,817／93.47% function，現行值見下 `#84` 段）：** 外部化鍵數不變；`/metrics` 仍為 **40 項 = 31 counters + 9 gauges**（本輪無新增計數器）；測試套件 **235 pass / 0 fail / 48,817 expects / 4 檔**（新增 `Config port-collision validation` family-aware 案例 2 例、relay trailing-garbage 回歸斷言 1 例）；`hostsOverlap` 改為族感知（`::` 涵蓋雙棧全體、`0.0.0.0` 僅涵蓋非 IPv6、`[::1]` 括號先剝離）；`bun test --coverage` 全檔 **95.68% line / 93.47% function**（config.ts 100% line）；`src/index.ts` 載入期配置錯誤（如埠位碰撞 `RangeError`、非 IPv4 `publicIp`）改印單行 `Configuration error:` 並 exit 1（舊版直接 uncaught stack trace）；probe/relay `error()` 非同步 socket 錯誤改走 `world.logger.warn` 結構化日誌（尊重 `BNB_LOG_FORMAT`、剝控制字元；無 world 時退回 console.warn）；`bun run admin -- check-config config.example.json` 實跑 OK（rateLimits probe=60/s）；實機啟動冒煙（埠段 18510-18518、metrics 18179）：probe `030002b3`、`/health` ok、**40 個 `# TYPE`**、SIGTERM 乾淨停機。
> **2026-12-11 現行數值覆核（`#84`，超越上段）：** 外部化鍵數不變；`/metrics` 仍為 **40 項 = 31 counters + 9 gauges**（本輪無新增計數器）；測試套件 **235 pass / 0 fail / 48,820 expects / 4 檔**（Phase 46 `normIp` 斷言擴充＋3 expects）；`normIp` 現對輸出整體小寫化（IPv6 hextet 大小寫不再造成 TCP↔UDP 端點比對誤拒）；probe/relay 雙 socket 顯式 `binaryType: "uint8array"`（不再依賴預設 `"buffer"`）；decoder 全家（`decodeMtUdpFrame[s][Detailed]`）通過 **40,107 案例 fuzz**（純隨機／位元翻轉／截斷／對抗性結構，0 crash——decoder 位於逐幀 try/catch **之外**，crash 會殺死 listener）；round-trip 性質測試 **254/254** 長度位元組級一致；雙棧（`bindHost=::`）實測證明 IPv4 客戶端 `srcAddr` 以 `::ffff:a.b.c.d` 抵達且 raw mapped 位址回送 `send()` 成功；authKey 為 CSPRNG 配置（路由鍵不可預測）；`bun test --coverage` 全檔 **95.68% line / 93.54% function**（net.ts 100% line、config.ts 100% line）。

> **2026-12-11 現行數值覆核（`#85`，超越上段）：** 外部化鍵數 **`rateLimits` 30 → 34**（新增 `maxUdpRelayPeers`（8,192；1..1,000,000）／`udpRelayPeerTtlMs`（60,000；1,000..86,400,000）／`udpRelayPeerSweepIntervalMs`（15,000；1,000..3,600,000）／`maxUdpProbeIpTrackers`（16,384；16..10,000,000）；`economy` 40／`settlement` 19／`server.*` 33 不變）；`/metrics` **40 → 43 項（31 counters + 9 gauges → 32 counters + 11 gauges）**——新增 `bnb_udp_probe_malformed_total` counter（probe 對 MSG_TRUNC／長度越界／CRC 無效／尾端垃圾 Datagram 1:1 計數，對齊 relay 既有 `udpPacketsDropped`；**不回覆政策不變**，僅補可見性——更正 `#83`「probe 靜默丟棄一致設計」之敘述，靜默指「不回覆」非「不計數」）＋ `bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips` 2 項 live gauges（relay peer 表／probe per-IP PPS 追蹤表 size 即時值；`world.ts` snapshot 讀 `world.udpRelayPeers`／`udpProbeTrackedIps`，relay/probe 於 set/delete/sweep/close 全路徑維護、`close()` 歸零）；測試套件 **241 pass / 0 fail / 48,908 expects / 4 檔**（新增 `UDP operational caps…(Phase 121)` 3 例＋`UDP capacity gauges with stub world…(Phase 122)` 3 例；兩處 `_total counter` 斷言 31→32；`config.example.json` parity 30→34）；`RelayPeer.authKey` 死欄位移除；`ipv4ToHostU32` 載入期錯誤改包裝為指名 `publicIp/BNB_PUBLIC_IP` 之 `RangeError`（訊息保留 `Invalid IPv4 address` 字樣，`/Invalid IPv4/` 測試相容；`index.ts` 印 `Configuration error:` 單行）；**coverage 欄位標籤更正**：bun coverage 欄序為 `% Funcs | % Lines`，先前 `#82`-`#84` 段「line/function」標籤對調——現行值 **93.57% line / 95.60% function**（config.ts 100/99.39、externalConfig.ts 100/98.29、util/net.ts 100/97.37、udp.ts 90.48/81.33、world.ts 99.05/98.54）；實機冒煙（18600-18605、metrics 18200）：probe `030002b3`／`/health` ok／**43 個 `# TYPE`**／2 筆垃圾 datagram → `bnb_udp_probe_malformed_total 2`／`bnb_udp_probe_tracked_ips 1`／`bnb_udp_relay_peers 0`／SIGTERM 乾淨停機／臨時 DB 已刪；**`type=4` keep-alive 與 per-peer 活動時間戳經二進位證據覆核確認為 TW v34 write-only 死欄位**（`sub_6760F3` 寫 `*(this+489)`、`sub_676338` 寫 `*(this+35*slot+63)`，全 `CA.exe.c` 無任何讀取點）→ relay 消費型 `type=4`（不轉發）對客戶端行為零影響——協定透明例外而非硬編碼偏差。

> **2026-12-11 現行數值覆核（`#113`，超越上段）：** 第三十五輪同題再驗（新角度＝**C→S 文件數值口徑全庫審計＋gating sets 守護＋env 複驗＋冒煙重跑**）。① **docs 數值漂移修正**：`03` 引言／`64..159` 部標題「89／120」→ **90／121 個 Opcode 紀錄**（0..47＝31；64..159＝90＝89 活躍＋保留 `CS 119`；合計 **121**）；`04` 引言同步（121 紀錄）。② **新增 Phase 188**：gating sets ⊆ documented＋設計不變量＋03/04 文件數值釘死（防口徑再漂移）。③ **env 複驗 1:1**：55 token − 3 TS 常數＝52 ↔ `.env.example` 50 active＋2 commented 別名＝一致；`check-config` exit 0。④ **實機冒煙 7/7 PASS**（anon `/health` 36 B、anon `/metrics` 401、Bearer prom 恰 43 `# TYPE`、UDP `030002b3`、SIGTERM 乾淨停機、DB `0600`／`integrity_check=ok`／`fk_check` 空／`schema_meta schema_version=3`、18 表；臨時 DB 已刪）。⑤ **驗證**：`tsc` **0 錯誤**；測試 **297 pass / 0 fail / 78,439 expects / 4 檔**；coverage **92.86% line / 96.03% function**（src 不變）；src LOC **36,806**／test LOC **48,826**；`git fsck --full` exit 0；markdown 表格 1,113 rows 0 issues；**CI `48847023444` success**（push `c10d79e`）。剩餘未知全為環境性／設計性，非缺失。
> **2026-12-11 現行數值覆核（`#112`，超越上段）：** 第三十四輪同題再驗（新角度＝**實機冒煙＋S→C 文件算術機器閉合**）。① **實機冒煙 7/7 PASS**（臨時實例、高位埠段；anon `/health` 36 B、anon `/metrics` 401、Bearer prom 恰 43 `# TYPE`、UDP `030002b3`、SIGTERM 乾淨停機、DB `0600`／`integrity_check=ok`／`fk_check` 空／`schema_version=3`）。② **S→C 文件內部算術機器閉合**：packets/05–07 全部記法展開＝恰 **331** documented；∪ `00_INDEX` 54 空號＝**381 slots 全覆蓋**；∩＝{35,36,37,197}（4 相容 ack）——新增 `tests/protocol_inventory.test.ts` **Phase 187** 守護此不變量。③ 新增 `git fsck --full` exit 0、`adminCli stats` exit 0。④ **驗證**：`tsc` **0 錯誤**；測試 **296 pass / 0 fail / 78,389 expects / 4 檔**；coverage **92.86% line / 96.03% function**（src 不變）；src LOC **36,806**／test LOC **48,782**；**CI `48841897401` success**（push `736d7cc`）。剩餘未知全為環境性／設計性，非缺失。
> **2026-12-11 現行數值覆核（`#111`，超越上段）：** 第三十三輪同題再驗（新角度＝**config 死鍵全量反查＋metrics parity 守護實作**）。① **Config 鍵全量反查 0 死鍵**（economy 39＋`aiBattleReward`、rateLimits 34、settlement 19 逐鍵反查 src 消費點，全數有消費）。② **Git/憑證掃描**：`git fsck --full` exit 0；`master...arena` diff 憑證樣式掃描僅 2 筆假命中（測試 fixture／文件自指陳述），0 真憑證。③ 新增 `tests/protocol_inventory.test.ts` **Phase 186**：`WorldMetrics` 33 欄（32 counter）↔ prom emitter 1:1（emitter 恰 43 `# TYPE`＝32 counter＋11 gauge；補 `noUncheckedIndexedAccess` 夾錯）。④ **驗證**：`tsc` **0 錯誤**；測試 **295 pass / 0 fail / 78,385 expects / 4 檔**；coverage **92.86% line / 96.03% function**（src 不變）；src LOC **36,806**／test LOC **48,714**。剩餘未知全為環境性／設計性，非缺失。
> **2026-12-11 現行數值覆核（`#110`，超越上段）：** 第三十二輪同題再驗（新角度＝**全新面機械核驗第二輪＋協定文件 parity 守護實作**）。① 修正 `../SERVER_AUDIT.md` 第三十一輪章節 1 處錯誤（`metricsSweep(×2)`→實為 `maintenanceTimer`；前輪出於記憶推斷）。② 新增 `tests/protocol_inventory.test.ts` **Phase 185**：`src/` 全部 `withOpcode(N)`／`sendEmpty(N)` 字面量皆必須有 packets/05–07 文件據（S→C 189 個 emitter 全數文件有據；typed-union 參數與 `sendEmpty` 呼叫點 48/70/316 逐一核實）。③ 全新機械核驗：router C→S 235 case ↔ docs 03/04 **雙向差集皆 ∅**；WorldMetrics 32 counter **0 死計數器**；`# TYPE` 恰 43；count→loop 16 處逐一重測夾取；timer 10 建立點全 `unref`；索引 17＋1（`idx_reports_target_char_id`）；`.env.example` 55 個 `BNB_*` 1:1；`multisvr.local.ssd` byte-for-byte 同 `makeMultisvr` 新產；`admin check-config config.example.json` exit 0；0 CRLF／`Math.random` 0。④ **驗證**：`tsc` **0 錯誤**；測試 **294 pass / 0 fail / 78,315 expects / 4 檔**（+1 test／+2 expects）；coverage **92.86% line / 96.03% function**（src 不變）；src LOC **36,806**／test LOC **48,688**。剩餘未知全為環境性／設計性，非缺失。
> **2026-12-11 現行數值覆核（`#109`，超越上段）：** 第三十一輪同題再驗（新角度＝**竭盡式交叉複驗：WorldMetrics 全量對帳／客戶端 count→loop 全枚舉／timer 全覆核／in-memory Map 有界性總表／交易邊界覆核／依賴鎖檔覆核／文件機械審計**）。本輪 **0 新缺陷、0 src 行為變更**——逐項 checklist 見 `../SERVER_AUDIT.md` 第三十一輪章節。**現行值不變**：測試 **293 pass / 0 fail / 78,313 expects / 4 檔**；coverage **92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384）；src LOC **36,806**／test LOC **48,651**；`# TYPE` 恰 43（32 counters + 11 gauges）。剩餘未知全為環境性／設計性，非缺失。
> **2026-12-11 現行數值覆核（`#108`，超越上段）：** 第三十輪同題再驗（新角度＝**timer／socket-event／microtask 回呼的異常隔離缺口＋ session dispatch FIFO 鏈的次生失敗再審**）。① **`ClientSession.enqueueDispatch`**：若 `onError` reporter 自身拋錯（如 logger 失效），先前 handler 的鏈條連結會 reject 並使同一 session 之後每一個 packet 都被靜默吞掉（`dispatchChain` 持 rejecting promise，`.then(run)` 的 run 不再執行）——現 `run` 內 `onError` 以 `try/catch` 包覆、`chained = prev.then(run, run)`、尾端再 `.catch(() => undefined)` 三層保險，FIFO 鏈永不斷鏈（Phase 180 測試以「reporter 必拋」案例驗證順序 `handler→report→handler2`）。② **`maybeEmitMatchStart`**：先驗證房間狀態與 `loaded` 集合，再呼叫 `world.getRoomSessions(room)`——現改為**先解析收件者陣列再翻轉 `matchStarted`**，enumeration 失敗時房間維持「等待載入」可重試，不再可能出現 `matchStarted=true` 卻永遠不發 S->C 137 的膠著（Phase 182 以 stub 強制 throw 驗證）。③ **TCP `close`／`error`／framing-error／queueMicrotask(cleanupSession)／`stopAll` 逐 session 迴圈／idle sweep 逐 session 迴圈／orphan reaper tick／UDP relay peer sweep／『server.ts』metrics `/health`／`/metrics`（JSON）／`/metrics?format=prom` 渲染**：先前同類路徑（`maintenanceTimer` 已有 `try/catch`、handler dispatch 有 `onError`）皆屬**無隔離**——任何 SQLite/broadcast 次生例外都會經 `uncaughtException` 觸發**整機停機**；現全部包覆 `try/catch`＋`logger.warn/error`（`sessionId` 盡量附上；UDP relay 無 world 時退回 JSON `console.warn`）。④ **`roomsByChannel` 空內層 Map 洩漏**：`deleteRoomIfEmpty` 現於內層 `size === 0` 時一併刪除外層 channel 鍵，長壽命行程建立/刪除大量房間不再累積空 Map。⑤ **`allocateUniqueNickname` 最終回退**：先前回退回傳**未驗證**候選（可能直接撞 UNIQUE 索引、且依賴毫秒時鐘）；現改為 CSPRNG 隨機候選＋`isNicknameTaken` 驗證＋16 次嘗試上限，全敗時明確拋錯（account 建立整筆 rollback，Phase 180 驗證）。⑥ **Phase 180×3（dispatch-chain resilience／`deleteRoomIfEmpty` inner-map reclaim／nickname fallback throw）＋Phase 181×2（fallback 成功路徑 verified candidate／metrics 500 paths）＋Phase 182×1（match-load guard timer catch arm、`matchStarted` 不翻轉、server 續健）＋Phase 183×2（orphan reaper tick 收斂隔離／idle sweep per-session 隔離＋`stop()` 於 `removeSession` 持續拋錯時仍正常返回）＋Phase 184×2（`squareDominoes` 未點燃（`state ≠ 2`）chain 牆鐘 TTL：建立／延伸時寫入 `updatedAtMs`，逾 `DOMINO_STALE_TTL_MS`（30 分鐘）未點燃者由 `pruneExpiredDominoes` 一併回收、釋放 `MAX_DOMINO_CHAINS` 槽位；`state = 2` 仍由 `DOMINO_IGNITED_TTL_MS` 治理）** → 測試 **283→293 pass / 0 fail / 78,313 expects / 4 檔**；`tsc` **0 errors**；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068——較 #107 下降 0.15pp 全為新增防禦性 catch 臂插樁成本（多數需故障注入方可觸發），functions 1,329/1,384 反而微升）；src LOC **36,583→36,806**（38 檔）／test LOC **48,255→48,651**。限制相同，不宣稱。

> **2026-12-11 現行數值覆核（`#107`，超越上段）：** 第二十九輪同題再驗（新角度＝**Sprite v2 雙層合成／admin CLI 資產匯出路徑的未驗證 canvas 配置＋ object-id 計數器消耗再審**）。① `compositeLayeredSpriteV2AlignedFrames` 逐幀配置 `width × height × 4`，extents 由未驗證 int32 `hotX`/`hotY` 推導（四角 1×1 幀、偏移 ±23,000 → ≈46,001² px ≈ **8.6 GB**；`decodeSpriteV2AlignedFrames` 有 `MAX_SPRITE_PIXELS` 檢查、雙層合成缺失）→ 新增 **`MAX_SPRITE_PIXELS` 上限檢查**（`RangeError`）。② FX tile inline crop 兩路徑（`decodeStaticFrame`／`getTileFrame`）先前未驗證 crop 越界 atlas → 補同款 `RangeError`。③ `composeAlignedFramesToSheet` 先前無 cell/grid 驗證 → 新增 cell 整數≥1／cell 面積 ≤`MAX_SCALED_PIXELS`／sheet 總面積 ≤`MAX_SCALED_PIXELS`／`colsOpt` 整數≥1 四道 `RangeError`。④ `allocItemBoxObjId` 探測改為**局部輪轉**（不再消耗 `allocRoomObjId` 共享計數器）。⑤ 已核對無缺口：`parseSpriteV2`／`decodeSpriteV2Atlas`／`decodeSpriteV2AlignedFrames`／`decodeSpriteV2Sheet`（`MAX_SPRITE_PIXELS`）；`renderFftTextToRgba` 上限；`MAX_RX_BUFFER_BYTES`／`MAX_PENDING_TX_BYTES`／dispatch 256；packArchive `entry.size`／`totalEntryBytes` caps；`readFileCappedSync`。⑥ Phase 179 → 測試 **280→283 pass / 0 fail / 77,994 expects / 4 檔**；`tsc` **0 errors**；coverage **93.01% line / 96.02% function**（23,169/24,911；functions 1,328/1,383）；src LOC **36,583**／test LOC **48,255**。限制相同，不宣稱。

> **2026-12-11 現行數值覆核（`#106`，超越上段）：** 第二十八輪同題再驗（新角度＝**外部 JSON catalog 陣列長度＋渲染器/upscaler 輸出像素預算（in-function 上限）**）。① `BNB_CONFIG_FILE` `extraShopItems`／`extraMaps`／`extraPackages`／`extraQuests` 先前僅有 4 MiB `MAX_TEXT_FILE_BYTES` 整檔包絡、無 per-catalog 條目上限 → 新增 **`MAX_EXTRA_SHOP_ITEMS = 4096`／`MAX_EXTRA_MAPS = 2048`／`MAX_EXTRA_PACKAGES = 4096`／`MAX_EXTRA_QUESTS = 4096`**（逐項解析前 fail-fast；語義同既有 `root.channels exceeds client limit`）。② `renderMapCollisionGridToRgba`／`compositeTexturedMapToRgba` 先前無獨立像素預算（最壞 ≈268 M px／≈4.8 G px 單張）→ 新增共享 **`MAX_MAP_RENDER_PIXELS = 8192 × 8192`（256 MiB）**，超限 `RangeError(/pixel budget/)`，動畫 APNG 逐幀亦受惠。③ `renderFftTextToRgba` 底層先前無文字長度限制 → 新增 **`MAX_FFT_TEXT_CODE_UNITS = 2048`** guard。④ `scaleRgbaNearest` 先前僅限 `scale 1..16` → 新增 **`MAX_SCALED_PIXELS = 64 × 1024 × 1024`**，超限 `RangeError`。⑤ 已核對無缺口：handler `for` 計數皆 `Math.min(..., r.remaining/k, …)` 夾取；`world.clientChannels` ≤ `MAX_CLIENT_CHANNELS = 1024`；`sendChannelUserCounts` u16 clamp；`PacketWriter.str/encStr` >0x7fff→u16(0)；`MAX_RX_BUFFER_BYTES = 256 KiB`/socket；quest 先決條件 cycle 偵測 `visited` 集以 catalog 大小為上界；`allocItemBoxObjId` `size >= cap` failsafe（迴圈 ≤249 必終止）；`writeSlotAccessory` 255 上限。⑥ Phase 177＋178 → 測試 **271→280 pass / 0 fail / 77,975 expects / 4 檔**；`tsc` **0 errors**；coverage **93.02% line / 96.02% function**（23,153/24,890；functions 1,328/1,383）；src LOC **36,542**／test LOC **48,173**。限制相同，不宣稱。

> **2026-12-11 現行數值覆核（`#105`，超越上段）：** 第二十七輪同題再驗（新角度＝**git 物件完整性再驗＋credential／argv 暴露面收尾＋全倉機械掃描回歸**）。① `git fsck --full` exit **0** 且輸出為空——`#90` 記錄之 2 個 dangling blob（皆文件舊版、無憑證）現已不存在；`.git` 未擅改。② `smokeProbe --metrics-token <tok>` 會暴露於 process list／shell history → HELP_TEXT 現明文建議共享/生產主機改用 `BNB_METRICS_TOKEN` env（server `README.md` smoke 段同步；旗標保留向下相容）。③ `PacketWriter.zeros()` 呼叫點更正：`tests/e2e_server.test.ts` 多處直接使用（`:15565`／`:18943`／`:18944`／`:19590`／`:19594`／`:19596`／`:19936`），先前「全倉無呼叫點」筆記不精確；公共 codec API 保留、非缺陷。④ **全倉機械掃描複驗 0 命中**（tracked junk/secrets/CRLF/conflict markers/絕對路徑、測試 `.only`／`.skip`／vacuous assert、`TODO/FIXME/XXX`、裸空 catch、`Math.random`、`child_process`、`console.*` 越界）；`git ls-files` **106** 檔。⑤ `#104` CI `48805462662` **success**。⑥ `tsc` **0 errors**；coverage **93.01% line / 96.02% function**（23,130/24,867；functions 1,328/1,383）；src LOC **36,484**／test LOC **48,065**。限制相同，不宣稱。

> **2026-12-11 現行數值覆核（`#104`，超越上段）：** 第二十六輪同題再驗（新角度＝**operator-supplied 會被廣播/shell 開啟的字串低級洩漏**）。① `chargeUrl` 允許 `https://user:pass@host/...` → 一併拒絕 userinfo。② `filterstr.ssd` chat filter → `compileChatFilter()` 截斷至 **512 terms / 32 KiB**。③ Phase 176 → 測試 **269→271**、expects 77,953→**77,958**。④ `tsc` **0 errors**；coverage **93.02% line / 96.02% function**（23,130/24,865）；src LOC **36,482**／test LOC **48,065**。限制相同，不宣稱。

> **2026-12-11 現行數值覆核（`#103`，超越上段）：** 第二十五輪同題再驗（新角度＝**runtime config 中會被廣播/雜湊的字串上限**）。① `BNB_MOTD` env 路徑先前繞過 JSON config 的 240/control 檢查 → 新增 `MAX_MOTD_CHARS = 240`＋`validateMotd()`；② `BNB_METRICS_TOKEN` 先前僅 trim → `MAX_METRICS_TOKEN_CHARS = 256`＋`validateMetricsToken()`；③ Phase 175 → 測試 **268→269**、expects 77,945→**77,953**。④ `tsc` **0 errors**；coverage **93.02% line / 96.02% function**（23,121/24,856）；src LOC **36,468**／test LOC **48,048**。限制相同，不宣稱。

> **2026-12-11 現行數值覆核（`#102`，超越上段）：** 第二十四輪同題再驗（新角度＝**ZIP/pack/decoder in-function byte-cap**）。① `#101` 已統一直接 `readFileSync`；本輪補齊 reader/ZIP：central directory cap **16 MiB**（超限 before allocation）、`.idd` stat/total caps（authentic ≤86 MB）、ZIP member `uncompressedSize` cap（256 MiB）、slice length/total caps、`parsePackIndex`/`decodeSsdFile` in-function guards。② Phase 173/174 sparse 回歸測試 → 測試 **262→268**、expects 77,935→**77,945**。③ `tsc` **0 errors**；coverage **93.01% line / 96.02% function**（23,102/24,837；較 #101 下降 0.05% 為 #102 新 guard lines 之插樁成本，未弱化任何既有測試）；src LOC **36,437（38 檔）**／test LOC **48,017**。限制相同，不宣稱。

> **2026-12-11 現行數值覆核（`#101`，超越上段）：** 第二十三輪同題再驗（新角度＝**同步讀取／網路回應鏈 byte-cap 再審**）。① 新增 `src/util/file.ts` `readFileCappedSync`（fresh `statSync` + `RangeError`；text `4 MiB`／pack `.idx` `32 MiB`／font `.fft` `16 MiB`／whole-`.idd` `256 MiB`／工具 `.ssd` `4 MiB`），所有直接 `readFileSync` 路徑改走；#100 `.ssd` check-then-read 也改 cap-inside（消除 stat/read race）；smoke probe HTTP body 改 streaming **1 MiB** cap（`readSmokeResponseBodyCapped`）。② Phase 171/172 → 測試 **260→262**、expects 77,929→**77,935**。③ `tsc` **0 errors**；coverage **93.06% line / 96.08% function**（23,078/24,798）；src LOC **36,384（38 檔）**／test LOC **47,898**。限制相同，不宣稱。

> **2026-12-11 現行數值覆核（`#100`，超越上段）：** 第二十二輪同題複核（新角度＝**不可信輸入邊界全倉再審**）。① **`.ssd` 啟動讀取上限（強化）**：`loadClientSsdAssets`／deep-asset audit 的 `readFileSync` 先前無上限 → 新增 `MAX_SSD_FILE_BYTES = 64 MiB`（真品 82 KB），超限視為缺失；新增 Phase 170 回歸測試 → 測試 259→**260**、expects 77,926→**77,929**。② 確認已有上限（無變更）：SmartStream inflate `16 MiB`／PACK0001 `32 MiB`／minimap `16 MiB`／ZIP slice 串流與 central directory 解析皆 bounded。③ 沙箱 bun/node_modules 遺失 → `npm i -g bun@1.4.5`＋`bun install --frozen-lockfile` 重建（CI 路徑）；`tsc` **0 errors**；`bun test` **260 pass / 0 fail / 77,929 expects / 4 檔**；coverage **93.06% line / 96.08% function**；src LOC **36,285→36,298**／test LOC **47,863**。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#99`，超越上段）：** 第二十一輪同題複核（新角度＝**「宣稱但不可重現」的驗證入庫＋全機械覆核**）。① decoder 先前僅記「#84 一次性 40,107 例 fuzz」腳本未入庫 → 本輪 `crypto_codec.test.ts` 新增 **Phase 169** 確定性性質測試（`xorshift32(0x5eed1234)`）：20,000 純隨機＋20,000 突變／截斷／尾接＋round-trip 1..254×8＝**42,032 案例、0 crash**（斷言 `consumedBytes == Σ(frame+2)`）；測試 256→**259**、expects 48,975→**77,926**。② 668 匯出×全樹引用＝**0 零引用**；`schema.sql` **18 表／17 索引**口徑一致；`bun install --frozen-lockfile` exit 0；env 52↔52 維持。③ src **零行為變更**；`tsc` **0 errors**；coverage 維持 **93.07% line / 96.08% function**；src LOC 36,285／test LOC **47,839**。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#98`，超越上段）：** 第二十輪同題複核（新角度＝**env 逐 token 對帳＋SQL 插值全倉重掃＋部署鏈靜態複核**）。① env `BNB_*` src 讀取 − 3 TS 常數 = **52** ↔ `.env.example` **52**，Dockerfile 刻意略過 JSON 覆寫型鍵（by design）0 漂移。② **SQL 樣板插值 3 處**皆既存安全（`clampInt(100..60_000)` busy_timeout；`hasColumn`／`stats COUNT` 呼叫點全硬編碼）——已加識別符白名單防禦層（`RangeError` on violation；行為不變）。③ `bun install --frozen-lockfile` exit 0；Dockerfile／compose／`.dockerignore`／CI `contents: read` 複查通過。④ **零可利用發現**；src **行為不變**；測試維持 **256 pass / 48,975 expects**；`tsc` **0 errors**；src LOC **36,275→36,285**。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#97`，超越上段）：** 第十九輪同題複核（新角度＝**實機冒煙新鮮實跑＋UDP 面最終清點**）。① **實機冒煙 7/7 PASS**（ports 18630-18635／metrics 18690、臨時 DB `0600`、SIGTERM 乾淨停機）：UDP 探針 `030002b3`、4×TCP ver=34、`/health` 200、`/metrics` 200、`# TYPE` **43**（`bnb_udp_probe_replies_total 2`／`bnb_udp_probe_tracked_ips 1`）。② 埠位／配置一致性複驗 **0 漂移**（Dockerfile／compose／.env.example／config.example.json／`config.ts` 預設全對齊；6 個 UDP rateLimits 鍵與 `config.example.json` 一致）。③ relay **world-less（獨立）模式**先前未記載——現於 `docs/packets/08 §6.4` 明文「僅供測試／離線對照」（token／TCP-session／同房間勾稽與 per-IP PPS 跳過；生產一律經 `startBnbServer` 傳入 world）。④ 靜態巡檢 `net/udp.ts`／`util/net.ts` **無 TODO/FIXME/placeholder**；`4096/256/60` 三組上限皆有文件背書；**src 零行為變更、測試維持 256 pass / 48,975 expects**；`tsc` **0 errors**。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#96`，超越上段）：** 第十八輪同題複核（新角度＝**UDP 全覆蓋裁定＋Phase 168 對抗測試**）。① 前輪 `udp.ts` 81.33% line 未裁定 → 新增 13 項 e2e 對抗測試 → **90.82% line / 90.48% function**（probe 尾端垃圾／coalesced 非-`op5` 與 sub-2B 靜默忽略／`maxPpsPerIp=0`／tracker 滿載首鍵驅逐；relay CRC 無效前導幀／子-9B 內層逐幀遞補／`srcAuthKey===0`／表滿過期驅逐再收新 peer／全活躍拒絕／dst TTL 驅逐＋丟棄／dst==src endpoint／**NTP 倒退一小時 dst 自癒**）。② 剩餘 **29 行**逐一裁定為 `MSG_TRUNC`／`send` 回傳 `false`／例外／socket `error` 回呼／外層 catch——不可由 loopback 觸發，未偽造覆蓋（見 `EXHAUSTIVE_INVENTORY` §F-16）。③ **src 零行為變更**；測試 244→256、expects 48,945→48,975。④ `tsc` **0 errors**；`bun test` **256 pass / 0 fail / 48,975 expects / 4 檔**；全檔 **93.07% line / 96.08% function**（src LOC 36,275／test LOC 47,746）。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#95`，超越上段）：** 第十七輪同題複核（新角度＝**UDP 第八輪冷複查＋`normIp` 修正**）。① **`normIp` v4-mapped hex 雙元組**（`::ffff:7f00:1`）未正規化 → TCP↔UDP IP 勾稽會靜默丟棄合法 relay 流量；**已修正**（展開 dotted-decimal；`isLoopbackHost` 同受益），新增 8 項斷言（`48,937→48,945` expects）。② UDP 面複驗（無變更）：probe/relay vs `sub_71E440`/`sub_675FE5`、MTUDP coalescing、`4096 B`、CRC-8 TV7、8 counters＋2 gauges、埠位碰撞 fail-fast、`S→C 127` 決策及 `C→S 137` 糾正（§F-14）。③ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,945 expects / 4 檔**；coverage **95.70% function / 93.53% line**（src LOC 36,275）。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#94`，超越上段）：** 第十六輪同題複核（新角度＝**UDP 全面交叉盤點＋`C→S 137` 二進位糾正**）。① **`C→S 137` 標注錯誤更正**（原「UDP 端點／NAT 資訊」→ **地圖／事件／物件生成回報**；`sub_5FB44C` L446664 全 8 呼叫點實證：`1/2` StageClear 靈魂、`9` Bula、`10` 兔子、`14` CEvent2004Component 目標；**非** NAT）：`docs/03 §137`／`router.ts` 註解／`EXHAUSTIVE_INVENTORY §A` 更正，新增 `§F-14`；**行為不變**。② **UDP 實作落地清單補入 `docs/packets/08 §6.4`**（inner payload 不透明轉發、outer drain 尾端 garbage 計 dropped、src/dst 雙端 TCP-IP＋同房間綁定、TTL/sweep、coalesced probe 逐 Op-5 幀服務、gauges/counters 對照）。③ `S→C 127` 不發送（決策記 `§F-14`）。④ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；表格審計 OK、連結審計 OK。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#93`，超越上段）：** 第十五輪同題複核（新角度＝**opcode 覆蓋率機械對帳**）。① **C→S 235 = 235**：`03`＝**121** 節（`0..47` 31＋`64..159` 90，含 `CS 119` 保留＝89 活躍）、`04`＝**114**（`258..394`）；與 router（`protocol_inventory.test.ts` 斷言 235）一致。② **S→C 331+Connect 逐 opcode 覆蓋實測**：全掃 backticked token（逗號分隔、範圍語法）→ `1..381` 全數覆蓋，唯一缺席 17 個皆 ∈ 文件 50 空號；**規格層重計**（heading／表格格／bullet／元件表／逗號格）：扣 50 空號後 **331 全數有規格層文件**（`344, 345`、`375, 376` 逗號格；`133/162/163/164/178` 見 06 §4.1–§4.2 元件表）；4 條相容 ack（`35/36/37/197`）在案。③ **PACKET_PROTOCOL.md** 口徑一致（235／332／199／50 空號）。④ 本地 markdown 連結審計 **30 links / 0 斷鏈**。⑤ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；**本輪無 src 變更**；本輪覆核期後段精確化文件空隙措辭（#93 修正，無內容錯誤）；`1..209` 槽位範圍格不計入 opcode 覆蓋。（LOC 36,256）。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#92`，超越上段）：** 第十四輪同題複核（新角度＝**文件↔程式碼交叉引用對帳**）。① **修正 2 處文件事實錯誤**：根 README 目錄表「Ghidra 輸出」→ 實際 **IDA Hex-Rays v9.5.0.261026**（`CA.exe.c` 檔頭自述）；`EXHAUSTIVE_INVENTORY` §I-7「現行 `a43fe47`」→ 標註為 #66 當時值。② **路徑引用對帳**：654 個 path-like token 全數歸類至已追蹤／刻意未入庫／client 資源字串／歷史誤稿刻意引用——**0 個未解釋缺失引用**。③ **S→C 實送 opcode 重計＝199**（188 static − probe `0` ＋ 11 變數呼叫點）——文件一致。④ **SQLite schema**：**18 表／17 索引**（`schema.sql` 實測）——一致；`check-config` FX 資產 **12/12 OK**。⑤ **client 檔名雙影對帳**：`fxdynmapinfo.ssd`（DYNAMICMAP_CACHE_FILE，client 內建）與 `fxdynimginfo.ssd`（DYNAMICIMG_CACHE_FILE，已追蹤供 C→S 0 同步）為**兩個不同資源**，非拼字錯誤。⑥ **依賴現況**：`iconv-lite` 0.7.3／`@types/bun` 1.4.5／`bun` 1.4.5 = registry `latest`；`typescript 7.1.1-rc` 維持（registry `latest=7.0.2`、`rc=7.1.1-rc`）。⑦ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；**本輪僅 docs/README 兩處措辭修正，無 src 變更**（LOC 36,256）。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#91`，超越上段）：** 第十三輪同題複核（新角度＝**二進位實測級交叉驗證**）。① **CA.exe/CA.exe.c 檔案級實測**：`CA.exe` `5,244,882` B ✓、`CA.exe.c` `796,228` 行 ✓、`//----- (addr)` marker **32,625** ✓ ＝**32,615** 有本體＋**10** 個 Hex-Rays `#error` 樁；`L<n>` 最大 715,171／`CA.exe.c:<line>` 最大 711,767（皆 ≤ 796,228）✓。**唯一文件事實錯誤**：`00_INDEX.md`／`PACKET_PROTOCOL.md`「32,625 個函式」→ 已改寫為 marker 口徑。② **`inspect-assets --deep` 重跑全綠、與文件逐項一致**：12,351/12,351 CRC（576 加密）、570/570 地圖、213/213 腳本、11,452 Sprite（125,857 影格／94,521 Atlas）、275/275 Ogg（5,514 頁）、25/25 JPEG、4,239 葉／8,488 可播狀態／2,915 雙層、973/973 `mapTileLeavesOk`、40/40 固定道具（3,852 放置）、61/63 dropOverrides（同 2 筆拼字）、PACK0001 46/46＋36/36＋10/10＋20/20、5/5 字型、4/4 .ssd、12,397 檔合計、`xmlInitNation=taiwan`、`fxLangKeys=579`、`clientStringCount=4,920`、`tileInfoCount=1,589`——**0 漂移**。③ **`sub_` 終局對帳**（裸＋逸出、大小寫正規化）：docs **944** 唯一引用＝**934** marker-matched＋**10** 無 marker（7 fabricated 歷史更正註記＋3 Phase 177 刻意保留：`542a5b`/`655101`/`591adf`）——集合一致；舊 934 為裸形口徑。④ `multisvr.ssd --inspect` **16 端點** ✓；`export-map-catalog` **570/570** ✓；`EmoTE.idd` `86,922,520` B ✓。⑤ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；`--coverage` **93.58% line / 95.70% function**；**本輪僅 docs 兩處措辭修正，無 src 變更**（LOC 36,256）。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#90`，超越上段）：** 第十二輪同題複核（新角度＋**實機活體驗證**）。① **實機啟動冒煙（埠段 18810-18815、metrics 18899、token 已設）**：`smokeProbe --json` **7/7 PASS**（udp-probe `030002b3`／tcp-login `ver=34 ssdSync=[192,2,1,51]`／tcp-channel／tcp-shop／tcp-square／http-health 36 B／http-metrics 200）；anon `/metrics` **401**；anon `/health` 恰 `{status,protocolVersion}`；Bearer `/health` 含 `uptimeSec/sessions/rooms/activeMatches`；`/metrics?format=prom` 恰 **43 個 `# TYPE`**（11 gauges＋32 counters）；新建 DB 檔 mode **0600**；SIGTERM `server.stopping` 乾淨停機；臨時 DB／log 已刪。② **git fsck --full 現況**：exit **0**，出現 **2 個 dangling blob**（`e2f01a0…`＝`EXHAUSTIVE_INVENTORY.md` 舊版、`39351d5…`＝根 README 舊版）——抽驗均為文件舊版、**無憑證**；`.git` 不擅改，如實記載（#64 時 75 個、#52 時為空；快照點狀殘留，清理需使用者裁定）。③ `.env.example`↔src↔README env 表 **52=52**（51 列＋`BNB_PUBLIC_HOST` 別名併列）一致；tracked binary 全為客戶端二進位；CRLF 掃描 **0**；`bun install --frozen-lockfile` 8 installs 無變更；`admin --help` **44**；無未用相依；compose/Dockerfile **0 憑證**。④ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；`--coverage` **93.58% line / 95.70% function**（雙跑一致）；**本輪無 src 行為變更**。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#89`，超越上段）：** 第十一輪同題複核（新角度）。① **coverage 真值再量測**（#87 刪死匯出後必變）：`bun test --coverage` 實測 **93.58% line / 95.70% function**（現行值；README／server README 兩處已改寫；#85 的 93.57/95.60 為當時值）。② **`.dockerignore` 硬化**：補 `coverage`／`config.json`（本機 dev 設定）／`.env.*`（`!.env.example` 例外保留），本機設定不再進 build context；Phase 斷言（`toContain("tests")`）續通過。③ vacuous-assert **0**；JSON.parse 2 處皆 try/catch；除零字面量（`/ 0`）**0**；無過時期望數字；`protocol_inventory.test.ts` 235 opcode 斷言在案；**成對重跑雙綠（244×2）**。④ `tsc` **0 errors**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；**本輪無 src 行為變更**。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#88`，超越上段）：** 第十輪同題複核（新角度）。① **CI 權限最小化**：`.github/workflows/ci.yml` 新增頂層 `permissions: { contents: read }`（job 僅讀倉庫）＋ `concurrency: ci-${{ github.workflow }}-${{ github.ref }}`（`cancel-in-progress: true`）；bun YAML loader 真實解析驗證 OK（1 job／5 steps／權限／concurrency 皆核對）。② **SHA 釘選活體複驗**（`gh api`）：`actions/checkout` v4＝`11d5960a326750d5838078e36cf38b85af677262`、`oven-sh/setup-bun` v2＝`0c5077e51419868618aeaa5fe8019c62421857d6` —— 與 workflow 完全一致。③ 文件命令審計 **0**；本地 markdown 連結審計（剝離 fence／code span）**30 links / 0 斷鏈**；docs TODO 類字彙 **0**；`git ls-files` 105 檔，敏感檔名／硬編碼憑證掃描 **0**；`console.*` 僅 3 處刻意 pre-logger fallback（保留）。④ `bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；**本輪無 src 行為變更**（LOC 36,256／37 檔）。限制與前輪相同，不宣稱。

> **2026-12-11 現行數值覆核（`#87`，超越上段）：** 第九輪同題複核（新角度）。① **5 個零引用死匯出真正刪除**（`NATION_TW` config.ts／`QUEST_MAP`／`MAP_DEF_MAP`／`applyChatFilter` catalogs.ts／`broadcastRoomListDeltaOrFull` room.ts）——文件 `#18`-`#20` 早期宣稱已移除、實為 #67 merge 再帶入；現行代碼與文件一致，無行為影響（`buildMergedCatalogs` 用合併後 `mapDefMap`／`questMap`，chat filter 走 compiled 路徑）。② **幻影指令 `makeMultisvr --write` 全數修正**（5 處；實為 `bun run make-multisvr -- --out data/multisvr.local.ssd`；根 README 亦含誤寫「adminCli makeMultisvr --write」→ 已改正）。③ Markdown 表格 code-span 感知審計 **ALL TABLES OK**（#82/#83/#84 尾端 `|` 補齊）。④ env 對帳再驗 **52 = 52**（55 src token − 3 TS 常數；README env 表 51 列＝52−`BNB_PUBLIC_HOST` 別名併列）；禁用語彙／鬆散 `==`／`eval(`／`as any` ＝ **0**；定時器建立點↔清理逐一對應。⑤ **§I-7／§E-5／e2e 行數（45,481）等過時陳述改正**。⑥ 驗證：`tsc` **0 errors**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**、冒煙 **7/7 PASS**（anon `/health` 36 B；Bearer `/health` 含 4 欄位；anon `/metrics` 401；43 `# TYPE`）、CLI 負面路徑（壞 JSON／bogus root／bogus server／ENOENT）皆 **exit 1**、`export-map-catalog` **570/570**、`db-check` FK **0 violations**。src LOC **36,272→36,256**。限制與前輪相同（Windows 實機、官方 SSO/金流、Docker daemon），不宣稱。

> **2026-12-11 現行數值覆核（`#86`，超越上段）：** 全庫「未知／疑慮／硬編碼／缺失未實作」總盤點後實作四項——① **`server.orphanReapIntervalMs` 營運排程外部化**（`BNB_ORPHAN_REAP_INTERVAL_MS`；0..86,400,000、預設 **15,000**、`0`=停用、`Math.max(1_000, …)` 排程下限；env＋JSON `server.*` 雙通道，`ALLOWED_SERVER_KEYS` **33 → 34**、`SERVER_KEY_TO_ENV` 同步、`findShadowedServerConfigKeys`/`check-config` 自動繼承（`check-config` 輸出 `orphanReap=15000ms`）；`collectInsecureConfigWarnings` 於顯式 `0` 時加一條 `BNB_ORPHAN_REAP_INTERVAL_MS=0 disables…`（預設 15s 不觸發）；env 變數 1:1 對帳 **51 → 52**（對 `.env.example` 全數存在，0 缺失 0 多餘）、`config.example.json` `_comment` 33→34）——`orphanReapTimer`（空房／預約／auth token／限流表掃蕩）自此與 `idleTimeoutMs`／`maintenanceIntervalMs` 同級外部化，不再是未文件化 magic number；Dockerfile／docker-compose／`.env.example`／`server/README.md` 全數補列預設 15000。② **匿名 `/health` 詳情脫敏**：`BNB_METRICS_TOKEN` 已設定時，未認證 `/health`／`/healthz` 僅回 `{status, protocolVersion}`（探針必要的 liveness 欄位固定開放；drain 時仍 503+`draining`）；uptimeSec/sessions/rooms/activeMatches 需同 `/metrics` 的 Bearer 才回。未設 token 時行為不變（loopback 信任姿態與 `/metrics` 一致）。`docker-compose.yml` 亦補列 `BNB_ORPHAN_REAP_INTERVAL_MS`。③ **CI 供應鏈硬化**：`actions/checkout`、`oven-sh/setup-bun` 以 commit SHA 釘選（`11d5960a…`（v4）／`0c5077e5…`（v2），行尾註記 tag 供對照升級）。④ **Phase 123 測試**（+3 例／+29 expects）：`orphanReapIntervalMs` 預設/夾取/JSON 驗證/insecure-warning、token-gated `/health` 極小/完整 body、Dockerfile/.env.example/compose/ci.yml SHA parity。**覆蓋率不變（93.57% line / 95.60% function；`bun test` 與 `--coverage` 皆 **244 pass / 0 fail / 48,937 expects / 4 檔**）**；**coverage 為 `% Funcs | % Lines`**。adminCli `check-config` `guards` 行補列 `orphanReap=…`。**實機冒煙**（ports 18610-18615、metrics 18300、token 已設）：probe `030002b3`／`/health` 未認證 **36 B**（最小 body）／認證後含 `uptimeSec/sessions/rooms/activeMatches`／`/metrics` 未認證 **401**／7/7 PASS／**43 個 `# TYPE`**／SIGTERM 乾淨停機／臨時 DB 已刪。Docker daemon 未實跑、Windows 實機 CA.exe E2E、官方 SSO/金流 — 與前輪相同（§I 限制），不宣稱。

本文件原為 **TypeScript 7.1 + Bun 1.4.5 + `bun:sqlite`** 重寫 `BnB TW v34` 伺服器的實作藍圖與防雷手冊。

> **實作狀態同步（Phase 154）**：`server/` 已完整實作並通過 `tsc --noEmit` 與全套自動化測試；實際檔案與 Schema 以程式碼為準：
> - **SQLite 共 18 張表、17 個索引（`schema.sql` 定義；另由 `runMigrations()` 補建 `idx_reports_target_char_id` 共 18 個執行期索引，並記錄 `schema_meta.schema_version = 3`）**（`server/src/db/schema.sql`，啟用 `WAL` + `synchronous = NORMAL` + `foreign_keys = ON`）：除下方 §4 藍圖所列 11 張核心表外，另包含 `coupons`（含 `expires_at`）、`coupon_redemptions`、`quests`、`reports`（含 `target_char_id` 與 `target_name` / `created_at` 索引）、`basket_items`、`qmark_daily`、`schema_meta`（`gifts` 含 `sender_char_id` / `expire_at`、`memos` 含 `from_char_id`、`guilds` 含 `member_limit`、`guild_posts` 含 `author_char_id`、`inventory.equip_slot` 預設 `255` = `0xFF`，並含過期維護複合索引；`guild_posts` / `gifts` / `memos` / `reports` 均透過 `LEFT JOIN characters` + `COALESCE` 回傳即時暱稱並保留刪除／系統快照；全部 `.all()` 查詢均具明確 `LIMIT` 防護，並於 DB 層提供 `tryAddMemo` / `tryAddGift` / `countUnclaimedGifts` 原子上限寫入）。
> - **核心目錄**（`server/src/`）：`config.ts`、`index.ts`、`server.ts`、`util/{logger,net}.ts`、`crypto/{sbox,crc,xorCbc,framing,packArchive,packSubformats,spritePng}.ts`、`codec/{cp950,packet,smartStream,structs}.ts`、`data/{catalogs,externalConfig}.ts`、`db/{schema.sql,database.ts}`、`net/{session,udp}.ts`、`state/world.ts`、`handlers/{router,login,lobby,common,room,game,shop,social,market,square}.ts`（`235` C→S `case`（`router.ts`）/ `189` 個唯一靜態字面量 `withOpcode(N)`（S→C 實送共 **199** 個，另含 11 個變數 opcode 呼叫點：`login.ts` syncTable `192/2/1/51`、`social.ts` `301/302`、`square.ts` `344/345`、`session.ts` sendEmpty `48/70/316`），含 `CShopStageNew` 離商場 `S→C 100` stage `11/12/16/17/18` 回房路由）、`tools/{adminCli,makeMultisvr,smokeProbe}.ts`（44 項 WAL 離線／線上管理指令含嚴格 `--flag` 驗證、`inspect-assets --deep` 全量資源／`Cx*.fft`／`*.ssd` 深度稽核、`list-assets` 索引瀏覽、`export-asset` 離線 PNG／精靈圖集／地圖碰撞網格（`--cell-size`）／2.5D 原版貼圖地圖（`--textured [--spawns]`）／巢狀 `PACK0001!`／JSON／原始檔匯出與 `render-font` 原版字型 PNG 渲染；支援多節點 `--entry` 的 `.ssd` 產生器與支援 IPv4/IPv6 雙棧的 `bun run smoke [--json]` 線上部署探針）。完整 Pack Archive 二進位規格見 [`10_PACK_ARCHIVE_AND_ASSETS.md`](./10_PACK_ARCHIVE_AND_ASSETS.md)。
> - **設定與維運**：完整環境變數清單（`51` 項 `BNB_*`，含 `BNB_STRICT_START_VALIDATION` / `BNB_ALLOW_BEANFUN_AUTO_LOGIN` / `BNB_MAX_LOGINS_PER_IP_WINDOW`）、全層級嚴格白名單外部 JSON 覆寫（`root` / `server` 33 項非機密執行期鍵且 `overrides > env > JSON > default`，`metricsToken` 維持僅限環境變數，並於啟動日誌與 `check-config` 自動回報被非空 `BNB_*` 遮蔽的 `server.*` 鍵與 `auth` 摘要行、`collectInsecureConfigWarnings` 於公開主機提示 `BNB_ALLOW_BEANFUN_AUTO_LOGIN=true` / `economy` / `settlement` / `rateLimits` / `channels` / `starterItems` / `extraShopItems` / `extraMaps` / `extraPackages` / `extraQuests` / `gachaPool` / `eggPool` / `guildTierThresholds` / `welcomeCoupon`）、JSON-aware 無效環境變數警告、Per-IP 與 Per-Account/Char 滑動視窗／冷卻表硬上限（`MAX_IP_RATE_TRACKERS = 16,384`、`MAX_ACCOUNT_RATE_TRACKERS = 16,384`）、拍賣／公會分頁查詢防洪限流（`rateLimits.{queryWindowMs,maxQueriesPerWindow}`，預設 `10s / 120`）、選用式永久消耗品堆疊（`economy.stackConsumables`，預設 `false`
>   - 上限 `MAX_U32` 並精確計算新格數涵蓋商場／禮包／禮物／序號／轉蛋／破蛋／拍賣／交易／維護回收）與外部化 `economy.{guildInitialMemberLimit,maxBrickRewardsPerRound,maxRoomsPerChannel,maxMemosPerChar,maxUnclaimedGiftsPerChar,gmMaxGrantAmount,hostIdleWarnMs,hostIdleTransferGraceMs,maxActiveMarketListings,maxGuildPosts,maxGuildRequestsPerGuild,maxGuildRequestsPerChar,maxBasketItems}`（Phase 154 當時 `35` 項；現行 **40** 項，見頂部『2026-12-10 現行數值覆核』）、UDP Relay O(1) endpoint-IP+room-bound、 `sessionsByAuthKey` 二級索引查找、拍賣懶回收堆疊一致傳遞、2P Cash `C→S 285` 續費即時回報持有人 `S→C 199` 餘額、GM 指令結構化稽核日誌（`gm.command.denied` / `gm.lucci.grant` / `gm.cash.grant` / `gm.notice.broadcast`）、Captain 隊長早退／StageClear NPC+關卡計分／RabbitCatch `C→S 120` → `S→C 158` 捕獲計分／Timebomb 持彈者逾時判定／Kart & Survival 擊殺領先逾時結算／Mode `3` (`CEvent2004`)・`11` (`CHedgehog`)・`16` (`CAIBattle`) 存活數→擊殺數逾時結算／`/metrics` 維運計數器（Phase 155 當時 24 項；現行共 **40 項 = 31 counters + 9 gauges**——後續新增 `write/square_action/room_action/battle_action` 4 項 limiter 計數器與 `map_tile_*` 2 項 gauge、`bnb_schema_version` 等；以 `world.ts` 之 `# TYPE bnb_*` 行數為準；含 UDP 轉發／丟棄與查詢／寫入／聊天／備忘錄／邀請／認證／序號／問號箱／廣播／檢舉／廣場捷徑限流）／`CS 100` `action=3` 改用 `listUnequippedInventoryByItemId` 索引查找取代全背包掃描且 `action=4` 雙向堆疊交換先刪後加防掉寶／`CS 286` 堆疊消耗品等比 BigInt 售回防扣損／`SC 205`・`SC 255` 堆疊增量回報／`CS 6(重認證)/9/10/12(閒置)/37(重認證)/43(查任務)/47(未快取)/64/66/67/68/76(缺房,密碼)/77/78(大廳閒置)/79/81(回退)/82(重複)/151/258/272/279(空更新)/280/281/282/285(空地圖表)/288(禮物)/292/293/298/299/300(查暱稱)/301/305/306/314/316/317/318(清單)/319/321/326/327/335/340(查公會)/349/350/353/354(查邀請)/356/366/367/388/389/393` 查詢／同步限流（共 62 處
>   - 真正 100% 涵蓋全站 `sendFullInventory`／`sendRoomListPage`／`.smartStream` 與雙跳 DB 快照入口
>   - `CS 299` 補認證與 `createGuildNameLookup` 去 N+1、`CS 82` 首次進頻免扣並於重複呼叫限流且 `sendLobbySelfInfo` 去 N+1、`CS 151` 房內重同步限流、`CS 94` 委任房主改讀 session 快取免 8×N+1 DB 查詢、`CS 47` 公會聊天先走快取＋`allowChatBurst` 再重整 DB（未快取／無公會改受 `allowQueryBurst` 節流）、`CS 354` 非幹部查庫前補 `allowQueryBurst`、`CS 43` `getQuest` 查庫補 `allowQueryBurst`（仍回 `SC 248`）、`sweepIdleRoomHosts` 補 NTP 時鐘回撥自癒、`CS 21` 空暱稱提前返回、`CS 66/68` 空暱稱免查 DB、`CS 68` `/find` 與 `SC 298(1)`/`SC 316` 離頻 `channelId<=0` 隔離、`CS 300` 先檢空收件人／自寄／空內文再查 DB 消除 `11` vs `13` 零配額暱稱列舉、`CS 340` `guildId<=0` 免查 DB、`CS 72` 扣費前補 `allowChatBurst` 防餘額不足 SQLite 交易與 `megaphoneCooldownMs=0` 廣播洪水、`CS 72/105/288/390/391` 與 `pruneRateLimitTrackers` 補 NTP 時鐘回撥防護（`now >= lastAt`／清理 `ts > now`）、`CS 109` 阻擋陣亡非房主偽造未知 `bombId` 爆炸（保留己方存活水球）與 `CS 131` 限房主廣播 `SC 171`、`CS 20` 密語略過已離頻 `channelId<=0` 改退回 Square/Shop 且 `CS 300` 不對離頻連線推 `SC 246`、`CS 0` 單連線限同步一次防 ~83 KB `.ssd` 放大、`CS 2/29/31` 停權與 1P==2P 重複登入計入 `loginFailuresByIp` 防 Argon2id CPU-DoS（且 2P 自動註冊改兩階段驗證＋`created: true` 精確回滾防失敗殘留孤兒帳號）、`CS 6/37` 重認證／踢線／斷線一併清除 `invitedRooms`、`prevRoomId`/`prevRoomKey` 與離線舊角外送情侶／公會邀請（防跨帳號重認證繼承私房與 PK 邀請權限）、`CS 12` 離頻同步清除外送 `pendingGuildInvite` 且 `CS 357` 略過已離頻邀請者、`enqueueDispatch` 溢位斷線立即中斷批次迴圈防虛增 `packetsDispatched`、`CS 5` 未認證提前拒絕免掃描、`CS 9/10` 移出 `PRE_AUTH_OPCODES` 並補認證、`CS 335` 嚴格 `playerIdx` 防 1P 會長階級洩漏、`CS 76` 密碼檢查先限流防靜默爆破、`CS 285` 空包與 `CS 298/305` 補認證檢查、實際離頻／離房 `CS 12/78` 與無密碼／受邀入房不受阻）、`rateLimits.{writeWindowMs,maxWritesPerWindow}`（預設 `10s / 60`，`0` 不限）42 處（40 opcode）SQLite 寫入／日誌突發限流（含已認證 `CS 4` Beanfun 改名且 1P `mode=2` 提前免查庫拒絕、`CS 103`、`CS 105` 檢舉、`CS 113(subType 0/11/14)` 戰場消耗品交易 2P 精確節流、`CS 288` 問號箱交易、`CS 338 action=1/3` 與 `CS 364`
>   - `CS 2/4/6/31/37`、`findOnlineByNicknameOnService`（`CS 20/21/70`）、`CS 94`、`resolveSessionPlayerByNick` 與 `adminCli create-coupon` 全面採 ASCII-only 大小寫摺疊對齊 SQLite `COLLATE NOCASE`（杜絕離線／跨服務全形 CP950 劫持與不可兌換序號），`CS 331` 拍賣搜尋保留原大小寫傳入 SQLite `LOWER()` 正確區分全形賣家暱稱、`db.listReports` 改以 ASCII-only `COLLATE NOCASE` 查詢即時與歷史快照暱稱、`adminCli` 遵循 `--db > BNB_DB_PATH > BNB_CONFIG_FILE server.dbPath > default` 優先序且 `send-memo` 尊重 `economy.maxMemosPerChar`、`list-users` 共用 `createGuildNameLookup` 去 N+1、UDP relay `existingPeer.lastSeen` 於 NTP 回跳時自我校正鉗制以防跨 IP 劫持並維持正常 TTL 過期、並以統一 `WorldState.isActiveGameplaySession()` 補齊離場 `channel` / `square`（`squareSlot < 0 && roomId === null`）與 `shop`（`C→S 12` 後 `stage === "select_server"`）連線的完整三服務隔離（`C→S 5`/`388`/Square `C→S 6` 容量僅計在場 `squareSlot >= 0`、`C→S 388`/`389` 拒絕離頻 `channelId <= 0` 且 `C→S 389` 鎖定既有 `channel` 防跨頻繞過 `C→S 6` 容量／等級 ACL、`C→S 307`/`354` 不誤判 `CannotProposeToSquareUser`/`RefuseGuildInviteBySquare`、`C→S 12` 統一清零 `channelId` 並於無其他活躍連線時清除外送待回邀請、`C→S 16/22/47/70/72/76/307/354` 發送端阻擋及 `C→S 20/66/68`/`S→C 17/21/80/196/199/204/281/282/290` 接收端排除）
>   - `db.findGuildMemberByNickname`／`findGuildRequesterByNickname` 統一提供精確優先＋公會限定 ASCII `COLLATE NOCASE` 查找涵蓋 `approveGuildRequest`／`rejectGuildRequest`／`transferGuildMaster`／`setGuildMemberGrade`／`removeGuildMember` 與即時 `C→S 339 action=0..3`（相容舊版 `BINARY` 資料庫跨公會異大小寫碰撞且不摺疊 CP950 全形字元，`C→S 357` `S→C 315` 回傳改名後即時暱稱），斷線 `cleanupSession` 與 `C→S 6`/`37` 跨帳號重認證及 2P 同服務重複踢線（`closeDuplicateServiceSessions` 先移除再 `s.close()` 避免同步 TCP close 誤清重連者自身邀請，並納入被提前移除之 `dupe.players` 離線 2P 夥伴）全面改查 `findActiveGameplay`（僅剩離場連線或被踢 2P 離線時正確清除外送情侶／公會邀請），`C→S 20` 密語發送端補齊 `isActiveGameplaySession` 隔離（對齊 `C→S 16/22/47/70/72/307/354`），`C→S 100` 交易室改配對遠端連線主槽位（修正 2P 雙開誤配己方 2P 槽位導致無法重設對方確認與完成交易），`C→S 331`／`db.searchMarket` 空關鍵字免掃目錄與 `json_each(?)`/`LIKE '%%'`，`C→S 277`（`clearInventoryEquipSlot(..., excludeUid)` 與 `updateInventoryEquip` `AND equip_slot != ?`）對未變更裝備格零寫入，`C→S 283` 空收件人與 `C→S 284` 空序號提前免查庫／交易（保留 `17` 優先於 `6`）
>   - `C→S 67` 房間詳情、廣場 `C→S 366`/`S→C 330` 與 10 槽 `S→C 115`/`S→C 156` 優先讀 session 快取免重複 DB 查詢，`WorldState.syncCharacterCache()` 回傳最新 `CharacterRow | null` 消除 `C→S 72/100/308/332/342` 共 6 處 sync 後重複 `getCharacterById`，`C→S 275`/`289` 領禮改以 O(1) 主鍵 `db.getUnclaimedGiftItemId()` 消除 255×512 O(N²) 全收件匣掃描（且截斷 `C→S 275` 先鉗制 `count <= floor(remaining/8)` 免虛扣 `allowWriteBurst`），`C→S 128` 阻擋陣亡非房主幽靈 `S→C 169` 廣播（保留存活非房主轉發與房主波次權限），`C→S 2` `kickDuplicateSessions`、framing 錯誤／dispatch 溢位與 `idleTimeoutMs` 逾時改同步移除並執行 `cleanupSession`／`clearOutboundSocialPending`，且 `ClientSession` 補可重入安全之 `onClose` `queueMicrotask` 掛鉤讓 TX 4 MiB 溢位／寫入錯誤自關連線於下一個 microtask 即時釋放房間、廣場、authKey 索引與外送邀請而不中斷廣播迴圈（`flushPending()` 同步改用 O(1) 攤銷 `pendingHead` 游標取代 `Array.shift()`），UDP Relay 達 `MAX_UDP_RELAY_PEERS` 上限時同步驅逐已撤銷／斷線節點（對齊 15 秒清理），`db.searchGuilds`/`searchGuildMembers` 空關鍵字免 `LIKE '%%'`
>   - 並補齊 `setAccountGm`/`updateCharacterCharId`/`updateCharacterProfile`/`updateCharacterStatusFlag`/`addCharacterExp`/`updateInventoryText`/`setCoupleRingLevel`/`addCouplePoints`/`updateGuildSettings`/`updateGuildMark` 冪等零寫入，`C→S 366` 補 `squareSlot >= 0` 防離場快照掃描，`resolveSquareTargetChannel` 僅選取非廣場／非交易之對戰頻道（`C→S 380` 無對戰頻道時回 `S→C 351(slot, 1)`、`C→S 390`/`391` 扣冷卻前返回），`db.getMemos(charId, limit = 255)` 對齊 `S→C 243` `u8` 255 封上限且 `db.markMemoRead` 補 `AND is_read = 0` 免重複寫入，`C→S 338 action=4` 先 `allowMemoBurst` 再查 `getGuildPostById`（空編輯仍優先免扣）並略過未變更公告 `UPDATE`，`C→S 352` 遇併發解散回 `S→C 312(0)`，`C→S 134` 魯幣磚與結算經驗／魯幣統一鉗制於 `MAX_U32`，並移除 `ClientSession` 唯寫死欄位 `pendingInviteFrom`
>   - `CS 72`（`SC 80`）、GM `/notice` 與 `broadcastNotice`（`SC 21`）、跨玩家 `CS 284` 序號背包推送（`SC 196`）及發送端 `CS 16/22/47/72` 均排除已離頻 `channelId <= 0` 連線、`CS 6/37` 帳號已刪除時即時回收孤兒 `authTokens`、`buildSetPlayerOnPreparePacket` 改為 null-safe（全站 `0` 處 `world.db.*(...)!`）並於入房／`CS 151` 重同步共用 `createGuildNameLookup` 去 N+1
>   - 未認證 `CS 4/35` 註冊查重與 `CS 29` 二次密碼驗證前先受 `allowDupCheckForIp` 節流防帳號列舉與有效帳號 Argon2id CPU-DoS、`CS 258/306/314/316/317/318/336/343/349/350/353/355` 補嚴格認證、全站 wall-clock `now - ts` 含 per-IP 輔助函式／`setBoundedIpWindow`／`pruneRateLimitTrackers` 全部 15 張限流表／`pruneStaleAuthTokens`・`getValidAuthToken`／`reapOrphanRooms`・`isRoomReservedForOther`・廣場預約入房／`pruneExpiredDominoes`／`idleTimer`／UDP 全部 4 處 `lastSeen` 統一防 NTP 時鐘回撥、新增 `WorldState.findActiveGameplay` 統一離頻 `channelId<=0` 隔離涵蓋 `SC 17`/`SC 252`/`SC 254`/`CS 357`(`SC 315`)/`CS 66`/公會成員在線燈號 `SC 296/297/302` 且 `CS 307` 離頻免查 DB、`CS 354` 改用精確 `targetChar.id` 查找並於 `findOnlineByNicknameOnService`／`resolveSessionPlayerByNick`／`handleDelegateHost` 優先精確比對及修正 `CS 307/354/338(action=1 舊文)` 大小寫誤判（防 SQLite ASCII-only `COLLATE NOCASE` 下全形 CP950／Unicode 與舊版 `BINARY` 異大小寫暱稱跨帳號劫持）、`CS 338 action=4` 空編輯免查 DB、`CS 100` 取消改讀快取暱稱
>   - `writeAttemptsByAccount`／`bnb_write_rate_limited_total`，空 `CS 277` 離商場與無變更 no-op 不受阻）、`CS 36` `maxPasswordChangesPerWindow`（預設 `5`）防有效密碼 Argon2id CPU-DoS、UDP Relay 每 `authKey` `maxUdpPacketsPerSec`（預設 `300` PPS，O(1) 內嵌 `RelayPeer` 並防時鐘回撥）、`CS 390/391` `lastSquareRoomByCharId` 跨重連冷卻、`getClaimableMarketLucci`／`claimMarketProceeds`（BigInt 分塊加總＋SQL 端 `price - ?` 防 `INT64_MAX`/float64 溢位）／`getGuildMemberIds`／`reclaimExpiredMarketListings` 有界游標分批、`config.example.json` `economy(35)/settlement(19)/rateLimits(23)` 全鍵對稱與 `check-config` 摘要擴充、`setCouponExpiry`／`create-coupon` 不分大小寫一致、`countNewInventorySlotsNeeded` 排除滿疊列、`getEquippedInventory`／`countGuildRequests`／`createGuildNameLookup` 熱路徑優化／`adminCli` 消耗品堆疊對齊／嚴格 1P/2P `playerIdx` 檢核與 2P 精確 `uid` 道具操作（`C→S 274/285/286/329`）、（`C→S 287` 改名預檢 `length < 2` 免開交易、同步 `roomVoteKicks.targetNickname` 並補推 `S→C 196`、`C→S 357` 補 NTP 回撥防護、`extraQuests` 檢查未知／自指／環狀 `prereqQuestId`、`C→S 101/159/320` 補 `allowQueryBurst` 與 `C→S 94` 補 `allowWriteBurst`、`C→S 100 action=4` 改讀快取暱稱免雙查 DB、移除 `ClientSession` 死欄位 `lastEmoteAt`/`lastQmarkAt`/`lastCouponAt`
>   - 停用 `BNB_ALLOW_BEANFUN_AUTO_LOGIN` 時 `C→S 4` 未認證建帳提前零查庫／免扣 IP 註冊與查重配額、Mode `2` (`CBulaComponent`) `recordBulaTile` 限 `0..31 × 0..31` 阻擋場外假磚搶勝、新增 `allowRoomAction`（`120/10s`）節流 `C→S 83/85/86/87/88/89/90/96` 防房間與大廳廣播放大且 `C→S 89`（僅改 AI 屬性）與 `C→S 90`（`maxPlayers` 未變動）略過冗餘大廳 `S→C 85`；廣場 PK／捷徑建房（`C→S 380/390/391`）同步依 `Village10` 出生點上界設 `maxPlayers`、廣場骨牌 `C→S 375/376` 強制限 `49×37` 邊界（超界回 `S→C 344/345(1)`）；交易頻道 `C→S 21 → S→C 24` 由伺服器 `room.kind` 權威推導 `isChatting`/`roomKind` 阻擋偽造彈窗與 `sub_4C6177 → C→S 71` 狀態注入；2P `C→S 2/31` 延後至既有帳號驗密通過後才扣 `registerAttemptsByIp` 配額；封堵 `C→S 113 subType=14` 復活幣雙重繞過（`freeCnt>0 + shopCnt>0` 帶 `itemId=0`/未持有道具與短格式 `1B/5B` 皆共扣每局 `freeRescuesLeft=3`）、Mode `13` (`CTimebombComponent`) 未指派炸彈禁止非房主直接栽贓給對手且持彈者離房同步清 `timebombHolderSlot=-1`、`maybeFinishMatchReturn` 完整重置 `droppedItemCount`/`lastKillerSlot`/`freeRescuesLeft`/`startDistinctTeams`、`C→S 100` 取消交易分支納入 `allowRoomAction` 節流
>   - `C→S 338/339/352` 先行驗證 `guildId>0`/封包格式與空白內容，並以快取成員 `findCachedSessionPlayerByGuild` 於 SQLite `getCharacterById` 前套用 `allowWriteBurst`/`allowMemoBurst`/`allowQueryBurst` 節流、封堵同隊 PvP 隊友中離單人結算刷勝漏洞（`startDistinctTeams === 1`）、`C→S 134` 魯幣磚僅於 `allowWriteBurst` 放行後才寫入 `brokenBricks` 並鉗制多磚合計至 `MAX_U32`；`C→S 92` 禁止透過 2P 房主副位投票踢出房主、房主轉移／離房遞補同步取消針對新房主 2P 副位的投票、並以 `allowRoomAction` 節流忙碌投票 `S→C 113(1)` 回覆；進房（`placeSessionIntoRoom`）、前往廣場（`C→S 388`）及房主設定／變更密碼（`C→S 83`）自動吊銷房外陳舊 `prevRoomId/prevRoomKey` 免密回房憑證；`C→S 380/390/391` 廣場開房依雙方即時等級篩選合法對戰頻道並以 `allowSquareAction` 節流無效 `S→C 351(2)` 與捷徑查詢、`C→S 76` 跨頻道廣場保留進房補齊 `minLevel..maxLevel`（快取未達標時先經 `allowQueryBurst` 零 DB 限流）與 `maxUsers` 驗證並以 `allowRoomAction` 節流失敗回覆 `S→C 83(2)`；模式 14／15／16 多人同隊逾時改納入 `activeTeams.size <= 1` 判定（零進度逾時判 0 獎勵平手、模式 14 已清波仍判勝）；`C→S 75` 練習房對齊地圖 `maxPlayers`、`C→S 80` 納入 `allowRoomAction`；已驗證 `C→S 4` 改名前置拒絕 1 字暱稱並對在線 `channel`/`shop` 連線去重推送 `S→C 196`
>   - 拍賣場限時道具到期（`item_expire_ms <= now`）自動夾緊上架期限 `expires_at`、過濾列表／搜尋、阻擋購買（`-45`）並由 `reclaimExpiredMarketListings` 退回賣家背包；`resolveShopExitStage`（`C→S 277` 離店 `S→C 100`）對齊 `C→S 81` 禁用 `prevRoomKey===0` 萬用匹配並驗證保留權與剩餘座位；`C→S 287` 改名卡同步推送另一端在線 `channel`/`shop` 連線 `S→C 196`；`C→S 315` 驚喜蛋截斷／無效鎚錯誤回覆前移 `allowWriteBurst` 節流；廣場 `C→S 389` 返廳依即時等級與 `maxUsers` 擇優分流並統一 `1P/2P` 目標頻道；`leaveCurrentRoom` 於單隊模式最後存活者中途離線僅剩陣亡隊友時立即結算；`C→S 83` 設定或變更房密時同步撤銷房外連線之舊 `invitedRooms` 憑證；`C→S 81` 成功返房納入 `allowRoomAction` 節流；`C→S 68`（`/find`）於玩家同時保有房間與背景商城連線時回報 `state=1`（與 `roomId/roomTitle` 一致）；`C→S 43` 前置強制驗證 `prereqQuestId`、`C→S 44` 未知任務回覆納入 `allowQueryBurst` 節流；`allowLoginAttemptForIp` 修正傳入 `setBoundedIpWindow` 之 `windowMs` 參數（原誤傳 `cutoff` 導致滿表時過期 IP 永不回收）；`parseWindowsSystemTime` 拒絕無效曆法進位（如 `2/31`、平年 `2/29`）；`writeMarketItem` 以 `min(expires_at, item_expire_ms)` 計算剩餘小時
>   - `createRoom` 依 `mapDef.code` 初始化 `mapCode`、`resolveMapStartInfo` 優先精確比對 `m.id`、`isRoomReservedForOther`/`deleteRoomIfEmpty` 校驗 `res.channelId`；共用 `syncSiblingInventory`/`syncSiblingMacros` 完成全服背包與巨集跨服務 `S→C 196/198` 同步（拍賣 `C→S 329/330/333`、交易 `C→S 100(4)`、商城/背包 `C→S 273/274/275/277/278/279/284/285/286/287/289/310/315/377/383` 及戰鬥消耗 `consumeBattleConsumable`，嚴格排除發起端 `session` 避免重複推播；`clearInventoryEquipSlot` 改回傳 `boolean` 供 `C→S 277` 精準判別變更）、`C→S 328/331` 共用單次 `now` 快照、2P `C→S 6/37` 以 1P 為目標頻道基準且通過人數/等級驗證後才回寫雙方 token、`C→S 36` 畸形密碼回覆納入 `allowQueryBurst` 並同步 `syncAccountCache`、`C→S 140` 單封包 `objCnt` 上限 `32`；`smokeProbe` 新增 `resolveProbeHost` 將萬用綁定位址（`0.0.0.0` / `::` / `[::]`）導向目標 `--host` 或 loopback、`probeTcpService` 攔截同步連線例外並校驗 `/health` JSON（`status==="ok"` 且 `protocolVersion===34`）
>   - `adminCli` 收斂 `requireInt` 為嚴格十進位整數 `/^[+-]?\d+$/`、`assertCommandFlags`/`assertCommandMaxPositional` 改用 `Object.hasOwn` 防原型鏈鍵碰撞、`runCheckConfig` 於 `BNB_ASSETS_DIR=""` 時不誤讀 CWD `Fx.idx`、CLI 進入點先完成參數與指令檢查及前置旗標離線分派（如 `--json inspect-assets`）再開啟 SQLite 避免誤建空庫、`.dockerignore` 排除 `tests/` 並對齊 `server/README.md` 與 `Dockerfile`/`docker-compose.yml` 安全預設值；`isLoopbackHost` 修正先去 IPv6 方括號再 strip `::ffff:`（正確識別 `[::ffff:127.0.0.1]`）、`createLogger` 文字模式清除完整 C0/DEL 控制字元防 ANSI 終端注入、`parseIntEnv`/`parseFloatEnv` 收斂為嚴格十進位格式拒絕 `0x`/`0o`/`0b` 及整數 `1e3`/`8.0`、`parseExternalConfigJson` 直接攔截未指定 `guildMaxMemberLimit` 時 `guildInitialMemberLimit > 100`、`inspectClientAssets` 拒絕空白 `assetsDir` 免誤讀 CWD `Fx.idx`、ZIP 解壓 `finishErr` 補 `src.unpipe(inf)`、`startUdpRelay.close()` 清除 `peersByAuthKey`，並修正 `.env.example`/`README.md` 之 `BNB_ASSETS_DIR` 空值回退說明
>   - `expandGuildMemberLimit` 於既有 `member_limit >= maxLimit` 時回傳 `null` 避免調降上限後使用擴充卡反而縮減名額並扣卡、`db.searchMarket("", itemIds)` 嚴格過濾 `itemIds`（不再因 `LIKE '%%'` 回傳全場拍賣）、`createCouple` 以 `clampInt` 處理非有限 `ringLevel`、`setMacro` 補 `WHERE` 條件對未變更巨集零寫入、`C→S 68`（`/find`）於在場廣場連線 `state=10` 時清空併發對戰房欄位保持一致，且 `C→S 321/327` 懶回收過期拍賣時補齊 `syncSiblingInventory` 跨服務 `S→C 196` 同步；廣場 `C→S 380`/`390`/`391` 目標頻道挑選改採容量優先（`maxUsers` 滿載時改導向具空位且符合等級之對戰頻道）、`C→S 342` 拒絕 `>24` 字元公會名與 `C→S 349` 一致、`createRoom` 驗證正整數 `channelId` 避免孤兒 Map、`loadFxMapIndexTable`/`loadClientSsdAssets` 修剪純空白 `assetsDir`、公會搜尋/成員分頁/申請佇列補齊決定性 `ORDER BY` 打破平手、`getGuildName`/`resolveInventoryItem`/`resolveEquippedInventoryItem`/`runMaintenance` 強化有限整數檢查，並消除最後兩處 `Math.trunc(...) || fallback` `Infinity` 夾限陷阱
>   - `leaveCurrentRoom` 於投票人離房導致投票踢人已無法過半時立即結束僵局並廣播 `S→C 113(3)`、`C→S 89`（AI 槽位）改送權威 `room.hostSlot` 防偽造、`C→S 76` 跨頻道加入廣場保留房時同步 `authTokens` 目標/原頻道、`placeSessionIntoRoom` 在空房原 `hostSlot` 非玩家時自動指派新房主、10 格天梯頻道支援 Mode 13 `timebombHolderSlot`（`0..slots.length-1`）與 Mode 14 `stageClearScore`（含 8..9 格擊殺）、`structs.ts` 以 `clampFiniteUInt` 飽和 `guildBonus`（上限 `255` 防溢位）並夾限非有限戰果/等級欄位，且 `login.ts` 封鎖到期日補 `Invalid Date` 防護；`consumeBattleConsumable` 改直接傳入發起端 `session` 作為 `syncSiblingInventory` 排除對象（省去冗餘 `findOnlineOnService("channel")` 掃描，並確保非 `channel` 呼叫端同步更新在線 `channel`/`shop` 連線背包 `S→C 196`）、`oleDateToUnixMs` 防護大有限 `float64` 溢位為 `±Infinity`、`PacketWriter.systemTime` 拒寫負年份或 `>9999` 溢位年份改零填、`computeGuildTier`/`writeGuildBrief`/`writeGuildStageInfo`/`writeGuildDetail`/`buildSlotAccessoryFromInventory`/`writeInventoryItem`/`writeMarketItem` 與 `S→C 19` 等級補齊 `Number.isFinite` 防護（`Infinity` 不再誤判為最高公會階級 `5` 或 `65535` 剩餘小時），且 `smokeProbe` 全數計時器補 `unref()`
>   - 匯出共用 `clampFiniteUInt` 與 `clampCoupleRingLevel` 統一防護全部 `level`（`S→C 4/19/86`、`writeUserSummary`）與 `ring_level`（`S→C 19/73/250/252` 夾限 `1..6` 防舊資料 `u8` 回繞／越界貼圖）、`C→S 301`（`S→C 243`）備忘錄年份阻擋負值或 `>9999` 溢位回退 `1970/1/1/8`、`C→S 337/344/345/346/356` 於 `guildId <= 0` 提前零查庫回覆空結果、`getMarketListingById` 補嚴格正整數驗證，並於拍賣 `sortType=3` 補 `m.id DESC` 決定性排序打破平手；`adminCli` 進入點先完成 `loadConfig`/`mergeServerCatalogs` 驗證與錯誤捕捉再開啟 SQLite（防無效 `BNB_CONFIG_FILE` 留下空庫或洩漏 DB 控制代碼）、`backup` 拒收純空白路徑、`set-level`/`unban` 略過無變更寫入，`catalogs.ts` `encodeItemCatalogStream`/`writeShopItemFields`/`encodePackageMapStream` 補 `days`/`quantity`/`repeatCount` 有限整數防護，且 `getAccountById`/`getCharacterById`/`getInventoryItem`/`getGuildById`/`getGuildPostById`/`deleteReport` 補齊嚴格正整數主鍵檢核）、`gracefulStop` 關服系統公告與 TX 排空、`index.ts` 雙次訊號強制停機與未捕捉例外 WAL 安全關閉、Docker 安全預設與實機啟動前置條件見 [`server/README.md`](../../server/README.md)。
>   - **Phase 143 強化**：跨玩家過期拍賣返還與定期 `maintenanceTimer` 即時推播 `S→C 196`（`reclaimExpiredMarketListingsDetailed` / `pruneExpiredInventoryDetailed` / `runMaintenanceWithAffected`）；`3001` 自訂稱號券支援 `category === 36 || role === "title_ticket"`，完整同步 `characters.custom_title` 與 `title_style`（涵蓋 `C→S 273/274/277/279/286/329` 與過期清理）；非 loopback `/metrics` 未設 `BNB_METRICS_TOKEN` 一律發出 `server.insecure_defaults` 警告；GM 斜線指令（`C→S 364`）擴充 `/kick`、`/ban`、`/unban`、`/give`、`/who`、`/help`（含稽核紀錄與即時踢線／背包同步）；對戰高頻廣播新增 `allowBattleAction`（31 個 `game.ts` handler，預設 `600 / 10s`），並外置 `rateLimits.{squareAction*,roomAction*,battleAction*}`（共 29 鍵）與 `economy.{squarePkMapId,freeRescuesPerRound,voteKickTtlMs,dbBusyTimeoutMs}`（共 39 鍵）及 3 項 Prometheus 計數器（共 27 項）；`loadConfig(overrides)` 全欄位數值夾緊、`externalConfig.ts` `readStr` 拒絕 ASCII 控制字元、`cp950.ts` 新增 `hasUnencodableCp950`；`database.ts` 補齊 71 個公開 `*Id`/`uid` 方法之 `isPosInt` 嚴格檢查、`setAccountBan`、`schema_meta.schema_version = 3`、`idx_market_listings_status_item` 與 `idx_reports_target_char_id`；`Dockerfile` `HEALTHCHECK` 升級為 Login TCP + UDP `030002b3` + 選用 `/health` 聯合探針，並於 `docker-compose.yml` 補充選用資產掛載註解。
>   - **Phase 144 強化**：補齊 `database.ts` 最後 20 個多行簽章公開 `*Id`/`uid` 方法之 `isPosInt` 嚴格檢查（達 100% 覆蓋，非 nullable 新增方法擲出 `RangeError`）；`C→S 113` `handlePlayerBattleEvent` 豁免具權威性之 `alive→dead` 死亡結算事件（`subType === 4`），防止玩家以水球洪流耗盡 `allowBattleAction` 額度導致暫時無敵或卡住結算；`handleMarketCancel`（`C→S 330`）與 `handleMarketBuy`（`C→S 333`）補齊過期拍賣跨玩家即時 `S→C 196` 推播；`CExchangeStage`（`C→S 100 action=4`）交易移出稱號券時同步呼叫 `syncCharacterCustomTitle`；GM `/give` 支援原子性禮包展開（`expandPackageItems`）、`/ban` 拒絕負數小時誤輸入（防止誤永鎖）、`/who [關鍵字]` 支援暱稱篩選、`BNB_OPEN_GM_COMMANDS=true` 啟動警告列出完整 9 項 GM 指令；`adminCli` 改用 `db.setAccountBan()`、傳入 `busyTimeoutMs`、`stats` 顯示 `schema_version`、`check-config` 輸出新增 `economy`/`rateLimits` 摘要鍵。
>   - **Phase 145 強化**：統一由 `state/world.ts` 匯出單一 `foldAsciiLower` 並移除 `login.ts`／`room.ts` 重複實作，同時修正 GM `/who [關鍵字]` 改用 ASCII-only 大小寫摺疊以保留 CP950 全形 `Ａ`/`ａ` 區別；GM `/give` 嚴格驗證 `[數量]`（正整數）、`[天數]`（非負整數）與多餘參數（不再對 `-5`、`0`、`5x` 靜默回退預設值）；GM `/unban` 與 `db.setAccountBan()` 改為冪等略過冗餘 SQLite WAL 寫入；`adminCli` `inspect` 顯示 `[GM]` 標記、`Title` 與道具 `custom_text`，`remove-item` 移除最後一張對應稱號券時自動清除殘留 `custom_title`/`title_style`，並新增 `set-title <nickname> <text> [--style N] | --clear` 離線指令（共 40 項）；Prometheus `/metrics?format=prom` 新增 `bnb_schema_version` gauge；消除 `packArchive.ts` 與 `catalogs.ts` 最後 3 處 `.get(...)!` 非空斷言（全站 `0` 處）。
>   - **Phase 146 客戶端資源全量解析與權威地圖磚塊驗證**：新增純 TypeScript 零外部依賴模組 `crypto/spritePng.ts`（`CDataI16` Sprite v2 `bgr24-rle` 與 `rgb565-rle` 像素解碼、`Etc/*_mm` zlib 解壓、`node:zlib` RGBA8888 → PNG 編碼、Ogg Vorbis 檔頭解析）與 `crypto/packSubformats.ts`（完整 `Map/*` 二進位與 `<mapscript>`、`TileInfo/TileInfoList` 52B 結構、`ObjectTable` 葉節點動畫狀態機、`ClientData/ClientString`、`XML/init`、`Etc/FxLang` `ISTF` v1、`PACK0001` 巢狀檔、`Cx*.fft` 字型檔頭、`runDeepAssetAudit` 單趟全量驗證，均由 `packArchive.ts` 匯出）；新增 opt-in `BNB_STRICT_MAP_TILE_VALIDATION`（`server.strictMapTileValidation`，預設 `false`）；`adminCli` 擴充 `inspect-assets --deep` 與離線 `export-asset`；新增完整規格文件 [`10_PACK_ARCHIVE_AND_ASSETS.md`](./10_PACK_ARCHIVE_AND_ASSETS.md)。
>   - **Phase 147 雙平面字型、即時推箱權威物理與離線資源工具強化**：修正 `CxUni*.fft` 解析為精確雙平面結構（`32 B` 檔頭 + Plane 0 `65,535×19 B` `12×12` 填色 + Plane 1 `65,535×26 B` `14×14` 1px 外框）並新增 `renderFftTextToRgba()` 支援渲染繁中／韓文／ASCII 遊戲原版描邊字型 PNG；新增 `decodeSpriteV2Sheet()`（共用 Atlas 快取之全影格精靈圖集 PNG）與 `renderMapCollisionGridToRgba()`（色碼化地圖碰撞／出生點／固定道具／巡邏路徑／NPC 診斷 PNG）；強化 `strictMapTileValidation` 為每局即時可變 `room.liveBoxMask` 與單調 `room.brokenBrickCount`，同步涵蓋 `C→S 107`（拒絕越界與 `kind=1` 永久牆內放泡）、`C→S 110`（驗證正交 1 格推箱並即時搬移 `CGOTileMovableBox`）與 `C→S 134`（連含可推箱地圖亦嚴格核對 `liveBoxMask !== 0`）；`readQualifiedPackAsset` 支援 `outer!inner` 巢狀 `PACK0001` 讀取與保留官方尾空白檔名；`adminCli` 新增離線 `list-assets`、擴充 `export-asset` 支援 `--sheet [--cols N]`、`PACK0001!` 與 `Fx:Map/* --png`，並於 `check-config` `guards` 尾端顯示 `strictTile=ON|OFF`。
>   - **Phase 148 舊版 `CxDefault.fft` 全解碼、全對戰與 `Square01` 權威碰撞驗證、`C→S 112` 限流補齊與 `render-font` CLI**：完整破譯 `CxDefault.fft`（`278,144 B` 4 區塊 LSB-first 點陣，共 `11,652` 字：`U+3130..318F`、`U+1100..11FF`、`U+0000..007F`、`U+AC00..D7A3`），新增 `parseLegacyFontFftBlocks()` 並讓 `renderFftTextToRgba()` 同步支援 `CxUni*.fft` 與 `CxDefault.fft`（含合成 1px 8 鄰域外框），`inspect-assets --deep` 順帶稽核 `5/5` 伴隨字型檔；新增 `parseHexRgba()`、`scaleRgbaNearest()` 與 `MapDestructibleGrid.staticCellCount`（驗證 570/570 張原版地圖 `spawnOnStatic=0`、`boxOnStatic=0`、`Square01` `90` 錨點展開為 `134` 阻擋格）；補齊 `handleDestroyItem`（`C→S 112`）遺漏之 `allowBattleAction` 限流（至此全對戰／廣場／房間／大廳廣播 handler 100% 具限流保護）；擴充 opt-in `strictMapTileValidation` 涵蓋 `C→S 108`（踢泡）、`132`（房主掉寶扣配額前過濾）、`139/140`（Mode 2 Bula 塗色／佔領拒計靜態牆）、`111/112/122/126/155`（精確邊界）及廣場 `Square01` `C→S 369/370/375/376`（含骨牌原生 `S→C 344(1)/345(1)` 錯誤）；`adminCli` 新增離線 `render-font`（共 43 項指令）與 `export-asset Fx:Map/* --png --cell-size N`。
>   - **Phase 149 2.5D 原版貼圖地圖渲染器、Prometheus 地圖驗證指標、`C→S 133` 掉寶過濾與 `*.ssd` 深度稽核**：於 `packSubformats.ts` 新增 `compositeTexturedMapToRgba()` 與單趟串流 `renderMapTexturedFromAssets()`，透過 `ObjectTable/ObjectTable` 葉節點（優先 `"Default"` 狀態）解析每格 `groundIdx`/`blockIdx` 之 `Tile*/*` Sprite v2 與 `hotX`/`hotY` 左下角錨點 `(tx*40 - hotX, ty*40 + 39 - hotY)`，自動擴充屋頂／樹冠／跨格建物外溢邊界（`autoPad`）並以 2.5D 由上而下畫家演算法與 SrcOver Alpha 混色合成完整原版地圖 PNG（`Village10` `600×537px` `13` 圖、`Patrit14` `600×525px` `10` 圖、`Square01` `1960×1490px` `137` 圖皆 `missing=0`）；`export-asset Fx:Map/* --png` 新增 `--textured [--spawns]`；`WorldState.metrics` 與 `/metrics` 新增 `bnb_map_tile_grids_loaded` gauge 與 `bnb_map_tile_rejected_total` counter 統計全部對戰（`C→S 107/108/110/111/112/122/126/132/133/134/139/140/155`）與 `Square01`（`C→S 369/370/375/376`）權威磚塊拒絕次數，並補齊 `handleBonusRewardDrop`（`C→S 133` → `S→C 176`）越界與靜態牆過濾；`inspect-assets --deep` 順帶以 `decodeSsdFile()` 驗證 `4/4` 伴隨 `*.ssd` 檔（`multisvr`、`fxdynimginfo`、`filterstr`、`csysstr`）。
>   - **Phase 150 19 項地圖座標 Opcode `CA.exe.c` 全軸向校正、無損 RGBA APNG 動畫匯出與 570 圖磚塊精靈全量稽核**：逐一反組譯比對 `CA.exe.c`（`CPlayMap` `+1638020=width`/`+1638032=height`、`sub_52918D(map, y, x)` 步幅 `51`），確認僅 `C→S 155/375/376` 採用 `(tileX, tileY)`，其餘 16 項皆為 **`(tileY, tileX)`**；在不改變任何封包轉發位元組前提下，修正 `strictMapTileValidation`（含 `bomb.x/y` 與廣場骨牌引爆座標）於 **`C→S 107`**（含 `0x20` 拋泡尾端 `dstY, dstX`）、**`108`**、**`110`**（首 byte 實為 `boxId`，完整順序 `boxId, srcY, srcX, dstY, dstX, slotIdx`，`sub_5188E5` `L248635`）、**`112`**、**`122`**、**`126`**、**`139`**（Mode 2 `CBulaComponent` 實為 **`(2×height)×(3×width)` = `26×45` 子格**，`sub_5329D7` `L272026`）、**`140`** 物件尾端（`objY, objX`，`sub_52677D` 步幅 `51`）與廣場 **`369`/`370`** 的轉置索引錯誤，並補齊 **`C→S 124`**（邊界檢查）與 **`C→S 135`**（`sub_519A3A` 邊界＋目標靜態牆檢查），達成 **19/19 項 100% 覆蓋與軸向一致**；同步修正 `03_CS_GENERAL_AND_GAME.md` 與 `06_SC_LOBBY_ROOM_GAME.md` 欄位標註（含 `S→C 149` 實為 `flags, tileY, tileX` 地面陷阱）。另於 `spritePng.ts` 新增純 TS 零依賴 W3C APNG 1.0 編碼器 `encodeRgbaFramesToApng()` 與 `hotX`/`hotY` 防抖對齊 `decodeSpriteV2AlignedFrames()`，擴充離線 `export-asset` 支援 `--apng [--fps N | --delay-ms N] [--loop N] [--scale N]` 與 `--png --scale N`；`runDeepAssetAudit()` 零額外 I/O 交叉驗證全部 `570/570` 張 `Fx:Map/*` 引用之 `973/973` 個唯一 `ObjectTable` 磚塊葉節點皆對應有效 `Fx.idx` Sprite（`mapTileLeavesOk=973, mapTileLeavesFailed=0`）。
>   - **Phase 151 剩餘對戰座標路徑 `strictMapTileValidation` 全補齊與原版 `30 ms` `ObjectTable` 狀態機動畫匯出**：反組譯補齊對戰座標路徑（`C→S 109`、`113:4`、`113:8`、`120:0`；`114` 與 `118:6` 於 Phase 155 補齊）：`C→S 109`（`sub_44BDB6` `L75386`：`tileY, tileX`）對未追蹤 `bombId` 檢查邊界（不阻擋 `room.bombs` 合法引爆）；`C→S 113 subType=4`（`sub_51F086` `L254020..254055`）依 `!sub_5299F2` 過濾越界／靜態牆死亡掉寶 `(tileY, tileX, itemId)` 與 Mode 16 尾端 `(itemType, u16 tileY, u16 tileX)` 且**絕不略過死亡狀態轉移**；`C→S 113 subType=8`（`sub_44AA3C` `L74328..74334`：`(tileY, tileX, packed)`）與 `C→S 120 subType=0`（`CGORabbit::sub_55CC9E` `L311337`：`(u16 tileY, u16 tileX)`）拒絕越界（`mapTileRejected++`）；同步校正 `03`/`06` 文件（含 `C→S 118 subType=6` `sub_554DB5` 與 `C→S 114` `sub_50F463`）。另依據 `CA.exe.c:187886..187909`（`dword_9218D8 += 30 * v2`，精確 **`30 ms` / `33.33 Hz`** 固定邏輯刻）於 `packSubformats.ts` 新增 `BNB_ANIM_TICK_MS = 30`、`resolveObjectTableLeafFromAssets()`、`resolveObjectTableAnimation()`（支援 `delayTicks=-1` 停留哨兵自動 `loop=1` 與 `32767` 安全夾限）與 `composeAlignedFramesToSheet()`；離線 `list-assets` 與 `export-asset` 支援 `<pack>:ObjectTable/<name>[!<leaf>]` 瀏覽與 `--state <name>`、`--tick-ms <N>` 原版時序 APNG / 步驟精靈圖集 / JSON 匯出；`runDeepAssetAudit()` 新增 `objectTableLiveStates`（`5,573 / 8,886` 跨 `Fx` `3,548`、`CharTE` `776`、`EmoTE` `1,249`）。
>   - **Phase 152 `C→S 143`/`121` 座標驗證補齊（共 25 條）與原版 `CA.exe` 9 色 HLS 雙層精靈合成（解鎖 `2,915` 組角色／時裝／表情動畫）**：反組譯補齊 `C→S 143`（`sub_511E5D` → `S→C 183` `sub_517F13` `L247971`：`u8 slot, u8 itemType, u8 tileY, u8 tileX`，呼叫 `sub_5289D0` 與 `sub_52677D`）磚塊邊界驗證與 `C→S 121`（`sub_512458` → `S→C 148` `sub_5177BC` `CGODart`：`u8 0, u16 pixelX, u16 pixelY, u8 dir, u16 distPx`，`L80367..80395`）像素邊界／方向／射程驗證（`strictMapTileValidation` 總覆蓋達 **25 條**：21 對戰＋4 廣場），同步校正 `03`/`06` 文件中之 `C→S 121`/`129`/`143` 與 `S→C 148`/`154`/`157`/`183`。另自 `CA.exe` PE (`0x008C6D20` `dbl_8C6D20` 3×9 `float64`、`off_8C6D18` = `["LayerStatic","LayerAdjust"]`) 完整提取官方 9 色隊伍調色盤（`0=red, 1=yellow, 2=orange, 3=green, 4=cyan, 5=blue, 6=purple, 7=pink, 8=gray`）並 1:1 實作 `sub_71D560`/`sub_71CF30`/`sub_71D220` HLS 著色與 `compositeLayeredSpriteV2AlignedFrames()`（`hotX`/`hotY` 對齊）；`resolveObjectTableAnimation()` 與離線 `export-asset` 新增 `--color <0..8|name>` 並自動合成 `LayerStatic`＋著色 `LayerAdjust`，`runDeepAssetAudit()` 新增 `objectTableLayeredStates=2,915`，有效可播 `ObjectTable` 狀態由 `5,573` 躍升至 **`8,488 / 8,886`**（`Fx` `4,911/4,912` = **99.98%**、`EmoTE` `1,866/1,870` = **99.79%**、`CharTE` `1,711/2,096`）。
>   - **Phase 153 `C→S 113:5` 防崩潰／座標防護（共 26 條）、`PACK0001` 全 46 內嵌檔深度稽核與 9 色時裝匯出、以及事件驅動 2.5D 動態地圖 APNG 渲染**：`handlePlayerBattleEvent` (`C→S 113 subType=5` → `S→C 147:5` `sub_51F086` `L254059`) 常態過濾 `targetSlot >= room.slots.length`（上限 `16` 筆，防範同房客戶端於 `sub_50D35D` 空指標崩潰），並於 `strictMapTileValidation` 啟用時驗證非 `9999,9999` 哨兵之 `(px, py)` 像素邊界（累計 **26 條**：22 對戰＋4 廣場）。`runDeepAssetAudit()` 深入解包驗證全 **12** 個 `CharTE:IDDX/*` `PACK0001` 容器內 **46/46** 個內嵌檔 CRC-32、**36/36** 個內嵌 `Sprite v2` RLE 掃描線及 **10/10** 個內嵌 `ObjectTable/*` 葉節點（**20/20** 雙層可播狀態，`0` 失敗；全庫外層＋內層合計 **`12,397` 檔 100% 稽核**）；新增 `resolvePack0001ObjectTableAnimation()` 支援離線 `export-asset CharTE:IDDX/<item>!ObjectTable/<item> --png/--apng --color <0..8|name>`。另新增事件驅動 `renderMapAnimatedFromAssets()`（計算所有動態磚塊 `ObjectTable` 預設狀態步序 LCM 週期與全幀聯集固定邊距防抖，支援 `Fx:Map/* --apng [--spawns] [--max-frames N] [--tick-ms 30] [--scale N]` 匯出如 `Factory01` 輸送帶、`Patrit14` 桅杆、`Xmas01` 聖誕樹／路燈、`Ocean01` 燈塔／船隻之無損 2.5D 動態 APNG）。
>   - **Phase 154 對戰空槽位 `sub_50D35D` 空指標防崩潰（7 條）＋`C→S 111` `ItemAttr` 邊界、全 570 圖 `sub_6094C0` `ItemAttr` 交叉稽核與 2.5D 地圖 `--items` 固定道具（含動態旋轉金幣／超人）疊圖**：將 `C→S 112`（`S→C 145`）、`C→S 113:5`（`S→C 147:5` `sub_51F086` `L254059`）、`C→S 122`/`126`（`S→C 184` `sub_51BC2E` `L251361` 條件後無保護解參考 `(*v5+308)`）、`C→S 129`（`S→C 157` `sub_51791E` `L247673`）、`C→S 143`（`S→C 183`）與 `C→S 159`（`S→C 279`）全數收緊為**已佔用槽位**（`state === "player" | "ai"`），防範惡意房主針對 `open`/`closed` 空槽位觸發同房客戶端 `sub_50D35D` 空指標崩潰；並依 `CItemResourceMan`（`CA.exe.c:462149` 256 槽僅填入 `0..115`）於 `strictMapTileValidation` 下對 `C→S 111` 拒絕 `itemId >= 116`。另 1:1 移植 `CA.exe` `sub_6094C0`（`L460838` 剝離 `Item/Item`／`Item/` 前綴）為 `normalizeItemAttrKey()`／`buildItemAttrLookup()`，`runDeepAssetAudit()` 驗證 `Fx:Attr/ItemAttr` **105/116** 精靈（餘 11 個為外掛活動圖示 `Icon/EventItem00..10`）、全 570 圖 **`40/40`** 唯一固定道具（**`3,852/3,852`** 放置點、`0` 缺失）及 **`61/63`** 唯一隨機掉落覆寫（揭露 2 處原版地圖拼字：`Map/Factory90:IItem/ItemBomb`、`Map/mine98:BoxFixedItem` 歸入 `DeepQuirks`）。`export-asset Fx:Map/*` 新增 `--items`（搭配 `--png --textured` 或 `--apng`）：空地固定道具（`1,601` 處，如 `Bonus01..07` 金銀銅幣／錢袋）依 2.5D 畫家順序不透明繪製，箱內隱藏道具（`2,251` 處，如 `Camp01` `StrongBox01` 針／超人／坦克）以半透明 X 光＋金色角標顯示，且 `--apng --items` 自動將 8 幀旋轉金幣／12 幀超人／6 幀金旗納入 `4 ticks/frame`（`120 ms`）事件驅動 LCM 動畫週期。
>   - **Phase 155 全庫深度交叉稽核總修補（`200/200` Opcode、`29` 條座標／道具邊界、100% 密碼學資產深檢、全 570 圖目錄匯出與組態／Docker 同步）**：於 `router.ts` 顯式納管剩餘 7 支非 TW 區域／旗標門控 `CA.exe.c` opcode（`264` `HasFlag(14)`、`312`/`378` `IsNation(1)` KR、`365` `HasFlag(25)`、`385..387` `CLoginStageChina` E-Card 2FA CN-only）為靜默 no-op（累計 **235** 唯一 `case`，達成 `CA.exe.c` `CSendPacket::possible_ctor_or_dtor_3` + `sub_5FDBE8` **`200/200`（100%）覆蓋**）；修正 `C→S 113:5` 保留座標哨兵為 `px !== 9999 && py !== 9999`（單軸 `9999` 亦放行，1:1 對齊 `CA.exe.c:254069`）；於 `strictMapTileValidation` 下補齊 `C→S 132` `itemId >= 116`（`sub_608E58`）、`C→S 113:4` 死亡掉寶與 Mode 16 `itemBoxIdx >= 250`（`CItemBoxMan::sub_60879C` `L460116`: `0..0xF9`，保留合法 `125..249`）、`C→S 114` `(tileX, tileY)`（`sub_50F463`）、`C→S 118:6` `(tileY, tileX)`（`CGONpcBombMissile::sub_554DB5` `L303732..303753`，同步修正註解）與廣場 `C→S 370` `itemId >= 116`（`sub_5E98A9` `L431328`）、`C→S 372` `handleSquareMove` 有號 `i16` 像素邊界（`sub_5E9763` `L431261`，`0..1960 × 0..1480 px`），總覆蓋提升至 **29 條（24 對戰＋5 廣場）**。`runDeepAssetAudit()` 升級為 **100% 密碼學與結構全量驗證**：全部 **`12,351/12,351`** 外層 `.idx` CRC-32（含 `576/576` 加密檔）、`Attr/BomberAttr`（`16`）與 `Attr/MapGroup`（`3`）、`25/25` JPEG 完整標記步進（`SOF`+`SOS`+`EOI FF D9`）、`275/275` Ogg Vorbis 完整 RFC 3533 分頁與 **`5,514/5,514`** 頁 `0x04C11DB7` CRC-32、`213/213` 地圖 XML 腳本成對標籤、`3/3` CP950 純文字文件（`Help`/`Contract`/`Credit`）及 `5/5` `Cx*.fft` 完整字形平面／區塊位元組邊界（全數 `0` 失敗）。`packSubformats.ts` 外置 `itemAnimTicks`、`maxCycleTicks`、`maxAutoPad` 渲染選項（`export-asset` 新增 `--item-anim-ticks`、`--max-cycle-ticks`）並新增 `buildFullMapCatalogFromAssets()` 與離線 `adminCli export-map-catalog`（第 **44** 項指令，單趟串流產出全部 `570` 張或 `--exclude-defaults` `558` 張 `BNB_CONFIG_FILE` 相容 `extraMaps` JSON，零 SQLite 寫入）。同步補齊 `Dockerfile` 與 `docker-compose.yml` 之 `BNB_STRICT_MAP_TILE_VALIDATION` 與 `Fx.idd.zip` 掛載註解、修正 `config.example.json` `_comment` `32 → 33` 鍵數，並於 `.gitignore` 加入 `/Fx.idd`。
>   - **Phase 156 原版 `CA.exe` 記憶體安全徹底收斂（`sub_51A12A` 虛表越界、`sub_531842` 堆疊溢位與全數 `sub_5266A9`/`sub_52677D`→`sub_608B39`/`sub_44CF3E`/`sub_5289D0` 呼叫點）**：(1) **常駐防崩潰**：`C→S 127→S→C 160`（`handleNpcDeath`）常駐攔截 `npcSlot >= 8`（`CA.exe.c:292053` `20224 = 8 × 2528` 精確 8 格，封鎖 `sub_51A12A` `L249952` `*(base + 2528 * npcSlot + 8)` 越界虛函式呼叫）；`C→S 140→S→C 182`（`handleTerritoryCapture`）常駐過濾 `ty >= 13 || tx >= 15`（封鎖 `sub_531842` `L270846..270888` 堆疊點陣 `v22[196]` `0xC3 = 195 = 13×15` 溢位，若整包皆濾除則略過廣播）；(2) **物件 ID 邊界修正**：新增 `allocItemBoxObjId()`（`1..249`）與 `allocItemAttrObjId()`（`1..115`）取代 `(allocRoomObjId(room) & 0xff) || 1`（保留 `room.nextBombId` `1..0xFFFE` 迴繞不變），杜絕 `250..255`（含 `0xFFFE → 254`）觸發未檢查之 `sub_608B39`（`L460348`）寫穿 `CItemBoxMan` `+64,204` 鄰接 `Src[100]`（`+64,212`）與 `sub_44CF3E` 讀取未初始化 `CItemAttr[116..255]`（套用於 `S→C 172` `objId`、`S→C 173` `brickId`、`S→C 182` `objId`）；(3) **`strictMapTileValidation` 全覆蓋**：補齊 `C→S 122` `state < 250`、`C→S 126` `flag < 250`（`sub_51BC2E` `L251358` → `sub_5266A9`，同時防 `sub_60879C` 回傳 `-1` 下溢 `CItemAttr`）、`C→S 135` `param < 250`（`sub_519A3A` `L249701`）、`C→S 134` `kind < 250`（`sub_51788F` `L247606`，拒絕時不入帳 Lucci 亦不清除 `liveBoxMask`）、`C→S 140` 物件 `type < 116`（並校正迴圈解構變數名 `[type, ox, oy] → [type, oy, ox]`）、`C→S 143` `itemType < 116`（`sub_517F13` → `sub_5289D0` `L262744` 未初始化 `basic_string` 複製），並於 `C→S 132` 嚴格模式將單包掉落數對齊 `liveGrid.width`（`15`，匹配 `sub_52463F` `cnt <= sub_527F92(map)`，避免超量整包被客戶端靜默忽略卻仍扣 `droppedItemCount`）；(4) **全對戰廣播限流補齊**：`C→S 134`（`handlePickLucciBrick`）補齊常駐 `allowBattleAction`（封鎖單包 32 對 × 8 人 = `256×` `S→C 173` 廣播放大，至此 `game.ts` `33/33` 即時對戰廣播 handler 100% 受限流保護），並同步更新 `PACKET_PROTOCOL.md`（補列 `10_PACK_ARCHIVE_AND_ASSETS.md`）與 `03`/`06` 規格邊界。
>   - **Phase 157 `CBomberAttr`（`dword_8D181C`）與 `CPrepareStage` `S→C 117` 遠端記憶體安全修正**：依 `CA.exe.c:522522, 522557, 522633, 522713..522778` 確認 `CBomberAttr` 固定配置 **32 格**（`0..31`，stride `412` B），且建構／載入器**不對未載入槽位清零** 5 組 `char[64]` 路徑緩衝（`+92/+156/+220/+284/+348`），TW v34 `Fx:Attr/BomberAttr` 實際初始化 **16 格**（`0..10` `Character/C00..C10` 與 `20..24` `Character/N01..N05`），另 `12` 為隨機選角哨兵（`sub_676B16` `L560532`）。於 `common.ts` 集中匯出 `TW_V34_BOMBER_ATTR_COUNT`（`32`）、`TW_V34_RANDOM_CHAR_ID`（`12`）、`isLoadedTwV34BomberCharId()`、`isValidTwV34SelectedCharId()` 與 `sanitizeTwV34CharId()`（保留 `& 0x3f` 高位遮罩相容，如 `0xc5 → 5`）：(1) **`C→S 95→S→C 117`（`handleRoomEmoticon`）雙重防崩潰**：所有房間場景（`CPrepareStage::sub_4F9BD3` `L220285`、`CChattingStage::sub_4D39F9` `L188024`、`CExchangeStage::sub_5C3072` `L400222`）皆未檢查 `category` 即呼叫 `sub_458F7C → sub_64D1F3`（`L522896`: `sprintf("%s%c%03d", dword_8D181C + 412*category + 348)`），常駐改為僅允許 `{0..10, 20..24}`（封鎖 `11..19` 含隨機 `12`、`25..31` 未初始化堆指標與 `32..255` 最高 `+105,408` B 越界 `%s` 讀取）；另於 `battle`/`practice` 房常駐拒絕 `slotIdx >= 8`（`CPrepareStage` `this + 37912` 為固定 8 格 `CSafeInt[8]` `L228385/228530`，10 人房 `slotIdx = 9` 會直接覆寫 `+38024` `CGameObject` 虛表；保留 `CChattingStage` 12 格 `0..11` 與 `CExchangeStage` 2 格）；(2) **角色 ID 全入口收斂**：`C→S 73`（`handleSyncSelectedChar`）與 `C→S 88→S→C 108`（`handleChangeCharacter`）拒絕未載入／越界值（僅接受 `{0..10, 12, 20..24}`）；`placeSessionIntoRoom`（`C→S 75/76/77/80`）與 `S→C 19` 登入初始化（`login.ts`）以 `sanitizeTwV34CharId(..., true, 0)` 防禦舊 DB 異常值；`C→S 89→S→C 106`（`handleSetAiSlot`）保留原始 `levelOrAction` 供 `aiDifficulty` 計算並將 `selectedChar` 正規化至已載入 `{0..10, 20..24}`；廣場 `sendSquareBootstrap`（`square.ts`）以 `allowRandom = false` 將隨機 `12` 或舊 DB 異常值回退至 `0`，避免 `CSquareStage`（`L432526, 437515`）與 `S→C 333`（`sub_5E9803 → sub_64D1F3`）無保護讀取 `412 * charId + dword_8D181C`。同步修正 `06_SC_LOBBY_ROOM_GAME.md` `S→C 117` 文件欄位順序（`u8 flag` 先於 `u8 actionId`）。
>   - **Phase 158 全庫二次深度交叉稽核修補（`CChattingStage` `S→C 123` 遠端任意虛表呼叫、`economy.freeRescuesPerRound` 硬編碼覆寫、`allowRoomAction` 全覆蓋、`S→C 256` 角色 ID 消毒與 GM 指令提示）**：(1) **`C→S 99 → S→C 123`（`handleChattingRoomDisplay`，`room.ts`）三重越界／虛表劫持防禦**：依 `CA.exe.c:189394..189458` 確認 `CChattingStage::sub_4D533A` 三元組順序為 `(u32 category, u32 subSlot, u32 itemId)`，當 `itemId === 0`（卸除）時三條分支皆未檢查 `u32 subSlot`——`category === 10`（`sub_4B9561` `CGOSlotDecorator[9]`，`0..8`，`L164370/164650`）、`category === 12`（`sub_4B9583` `CGOCharDecoratorSet[9]`，`0..8`，`L84128/84245`，越界直接呼叫 `(*v5 + 144)(v5)` 任意 32 位元虛表函式）、`category === 19`（`sub_61D938 → sub_44587A` `CGOAvatar[12]`，`0..11`，`L69557..69596`，三重任意位址寫入＋`std::string` 清除）；常駐濾除越界卸除三元組（`rawCnt > 0` 且全數濾除時略過廣播，保留 `rawCnt === 0` 空同步與非零 `itemId` 路徑），並修正 `07_SC_SHOP_TRADE_MARKET_SQUARE.md` 與 `03_CS_GENERAL_AND_GAME.md` 三元組欄位順序；(2) **修正 `economy.freeRescuesPerRound` 硬編碼 `3` 覆寫（`room.ts`）**：`handleStartGame`（`C→S 93`）與 `leaveCurrentRoom` 原硬編碼 `sl.freeRescuesLeft = 3`，導致自訂 `freeRescuesPerRound` 在開局／離房時靜默失效；改為全面採用 `world.config.economy.freeRescuesPerRound`（並同步初始化於 `placeSessionIntoRoom`）；(3) **補齊最後 3 支房間異動 `allowRoomAction` 限流（`room.ts`）**：`handleCreateRoom`（`C→S 75`）、`handleKickPlayer`（`C→S 91`）與 `handleStartGame`（`C→S 93`）補上 `world.allowRoomAction()`，至此全部房間建立／調整／踢人／開局入口 100% 受滑動視窗保護；(4) **`S→C 256`（`sendLobbySelfInfo`，`login.ts`）角色 ID 消毒**：改以 `sanitizeTwV34CharId(fresh.char_id, true, 0)` 輸出（與 `S→C 19` `f10` 一致，保留 `{0..10, 12, 20..24}` 並將舊 DB 異常值正規化為 `0`）；(5) **廣場 `C→S 370 → S→C 341`（`handleSquarePickItem`，`square.ts`）常駐 `itemId < 116` 檢查**：將 `itemId >= TW_V34_ITEM_ATTR_COUNT`（`sub_5E98A9` `L431328` 索引 `244 * itemId + dword_8D1AC4 + 192`）移出 `if (sqGrid && ...)`，即使未載入 `square01` 地圖資產亦常駐阻擋越界道具 ID（同步修正 JSDoc 座標順序為 `(tileY, tileX)`）；(6) **`C→S 288`（`handleListGifts`，`shop.ts`）停用 QMark 前置限流**：當 `qmarkLucciReward <= 0` 時先通過 `allowQueryBurst()` 再查詢 `countUnclaimedGifts()` 並避免重複扣額（啟用 QMark 時保留獨立 `qmarkCooldownMs`/`allowWriteBurst` 不觸動 `queryRateLimited`）；(7) **GM 斜線指令空參數提示（`common.ts`）**：`/lucci`、`/cash`、`/notice` 改於無參數時回傳既有用法提示（與 `/kick`、`/ban`、`/unban`、`/give` 一致）；(8) **更新 `S→C 176`（`sub_51ACB4`）文件與註解**：確認 `(itemType, repeatCnt)` 展開至堆疊 `Src[100]` 具 `while (v8 != 100)` 邊界保護（無堆疊溢位）。

---

## 1. 服務拓樸與埠口配置

客戶端透過 `multisvr.ssd`（16 個端點）連線登入伺服器，後續透過 `S→C 7` / `S→C 373` 取得目標 IPv4 (`u32`) 與 Port (`u16`) 並建立第二條 TCP 連線（雙 Socket 熱切換，見 `01` §2）。

在單一 Bun 程序內即可同時啟動多個監聽器：

| 服務模組 | 協定 | 建議預設埠 | 職責 |
|---|---|---|---|
| **Login TCP** | TCP | `3838` | `Connect` 握手、`.ssd` 初始同步、帳密驗證（`C→S 2/3`）、伺服器清單（`C→S 9`）、UDP 端點回報、頻道轉移（`C→S 5` → `S→C 7`） |
| **Login UDP Probe** | UDP | `3839` (`tcpPort + 1`) | 回應 `[0x03, 0x00, 0x05, 0xa6]` → `[0x03, 0x00, 0x02, 0xb3]` |
| **Channel / Game TCP** | TCP | `3840` | 大廳、準備室、對戰核心（水球／方塊／道具／死亡／結算）、聊天、紙條、情侶、公會、交易室 |
| **Shop / Market TCP** | TCP | `3841`（可與 Channel 共用） | 商場目錄／購買／酷碰／轉蛋、玩家拍賣市集（經 `C→S 37`，相容舊版 `C→S 6` 驗證 `authKey`） |
| **Square TCP** | TCP | `3842` | 祕密花園廣場（批次移動、水球、骨牌、廣場 PK） |
| **Game UDP Relay** | UDP | `3850` | 8-byte `[headerA][headerB]` 封裝之 P2P Relay 轉發與 `type=4` keep-alive |

> **本機測試提示**：`multisvr.ssd` 為 `ssi1` zlib 格式，開發階段可另建指向 `127.0.0.1:3838` 的測試版 `multisvr.ssd`（保留原檔備份），並於 `S→C 7` 回傳可達 IP（注意確認 `u32` 位元組序與客戶端 `inet_ntoa` 慣例一致）。

---

## 2. 編碼與加密實作要點（必讀防雷）

1. **Mode 0 `Connect` 不加密、無 `u16 opcode`**：
   - 連線建立後伺服器主動送出 Mode 0 幀（Lead Byte 低位元組指示 Mode 0），首 byte 為 `0x00`，`serverVersion` 必須為 **`34`**。
   - `sessionKey` 以原值寫入，**不可**預先遮罩；設定後 `sendSeq` 與 `recvSeq` 維持既有遞增邏輯。
2. **收發 Mode 不對稱**：
   - 客戶端 **C→S 全部走 Mode 2**（2-byte length `L ^ 0xA569` + XOR-CBC + 尾 1-byte `CRC8(seq, P)`）。
   - 伺服器 **S→C 連線後走 Mode 3**（4-byte length `L ^ 0x96CA5395` + XOR-CBC + 尾 1-byte `CRC8(seq, P)`）；收到 `Connect` 時 `sub_66163D` 即呼叫 `CPacketSocket::sub_724E70(sock, 3)` 切換至 Mode 3（`sub_626F1D` 於 `S→C 2` 與 `S→C 1` 間再次重申）。
3. **CRC-8 計算對象**：
   - 一律對**解密後的明文 payload `P`**（仍含欄位 XOR-BE 編碼）計算 `CRC8(seq, P)`，多項式 `0x07`（MSB-first）。
   - 上線前務必以 `01_TRANSPORT_AND_CRYPTO.md` §10 的 **TV1～TV7** 撰寫 `bun test` 單元測試驗證 100% 位元組一致！
4. **字元編碼 CP950（Big5）**：
   - `CA.exe` TW v34 使用 Windows Code Page 950（`sub_653B88`）。字串長度前綴為 `u16` 位元組數（含/不含 NUL 請嚴格依 `01` §6 `R_str`/`W_str` 規格）。
   - 建議在 Bun 中使用 `iconv-lite` 或預編譯 Big5/CP950 查表，避免 UTF-8 導致繁體中文亂碼或截斷。
5. **64-bit `u64` 與 `raw` 規則**：
   - `u64` 採 `XOR 0x71B18589`（詳見 `01` §6，切勿只看 Hex-Rays 忽略 `edx`）。
   - `SmartStream` 封包（`S→C 1, 2, 10, 51, 61, 64, 65, 66, 192, 201, 206, 207`）需原樣回傳 `u32 len + raw(len)`；若不需更新 `.ssd`，`192 / 2 / 1 / 51` 直接送 `u8 0` 即可。
6. **TW v34 條件旗標（`CNewConfig`）**：
   - **啟用 (`true`)**：`HasFlag(8)` 徽章/戰績、`HasFlag(13)` 自訂稱號、`HasFlag(17)` 轉蛋/購物車、`HasFlag(23)` 玩家市集、`HasFlag(30)` 公會系統、`HasFlag(36)` 廣場、`HasFlag(46)` 延伸數值、`HasFlag(64)` 模式16掉寶、`IsNation(8)` 台灣。
   - **停用 (`false`)**：`HasFlag(5)`、`HasFlag(11)`、`HasFlag(18)`、`HasFlag(25)`、`HasFlag(32)`、`HasFlag(34)`、`HasFlag(37)`（**勿送 S→C `67`！**）、`HasFlag(56)`（中途觀戰）、`HasFlag(58)`、`IsNation(1/2/4)`（KR/JP/CN 欄位一律省略）。
7. **反作弊與 NMCO**：
   - `S→C 322` / `C→S 363`（GameGuard）由伺服器主動發起；私有／開發測試伺服器若不主動發送 `S→C 322`，客戶端不會阻塞於挑戰流程。
   - `nmco3.dll`（Nexon Messenger）為獨立外部行程通訊，非核心遊戲 TCP 協定必要條件。

---

## 3. 分階段實作路線圖（MVP → 完整版）

> 本節為早期實作規劃（Phase 151 之前制定），保留作為流程對照；四個階段的功能已於 2026-12-05 前全部實作並通過測試（見上方「實作狀態同步」區塊；目前狀態以 `docs/EXHAUSTIVE_INVENTORY.md` 與程式碼為準）。

### Phase 1：可進入選服與大廳（Vertical Slice 1）
```text
[TCP Connect → Login :3838]
  S→C  Mode0 Connect(ver=34, sessionKey, isLogin=1)
  C→S  0  (version/ssd checksums)
  S→C  192(0), 2(0), 1(0), 51(0)        # 4 包各 1 byte u8(0)
  C→S  2 / 31  (Login credentials)
  S→C  4  (result=0, serverFlag, playerCount, PlayerLoginInfo..., badgeDefs)
  C→S  9  (Request server list)
  S→C  10 (needUpdate=1, SmartStream server/channel list)
  S→C  12 (channel user counts)
  C→S  5  (Select channel: u8 chType, u32 chId)
  S→C  7  (ok=1, chType, chId, ipv4_host_u32, port=3840)

[TCP Connect → Channel :3840]
  S→C  Mode0 Connect(ver=34, sessionKey2, isLogin=0)
  C→S  6  (Session auth token / authKey)
  S→C  16 (Player state), 19 (CUserInfoMan), 48 (Permissions)
  S→C  208 (Enter lobby params + mapStreamAdler32), 206 (Map table)
  S→C  64 (Item catalog), 196 (Inventory), 198 (8 macros)
  S→C  13 (Channel feature flags -> switches to CLobbyStage), 78 (Ready)
  C→S  13 ↔ S→C 18 (Heartbeat ping every ~15-30s)
```

### Phase 2：大廳聊天、開房與準備室（Vertical Slice 2）
- 聊天：`C→S 16` → `S→C 20`；密語 → `S→C 22/23`；等待清單 `C→S 79` → `S→C 69`。
- 開房／進房：`C→S 75/76/77` → `S→C 82/83/84` + 大廳廣播 `S→C 87`（移除 `S→C 88`）。
- 槽位同步：`S→C 103`（`CSetPlayerOnPreparePacket`）、`S→C 104`（離房）、`S→C 136`（Host；TW v34 `CSessionStage` dispatch `u8 hostSlot` → `sub_62A5B7`，僅 Game/Prepare/Exchange 鏈可達，準備室生效；伺服器亦送 `S→C 105` 切換 `PRE_Bt_Start`）。
- 準備／換隊／換角／選圖：`C→S 85/87/88/86` → `S→C 107/108/109/111`。

### Phase 3：核心對戰循環與 UDP Relay（Vertical Slice 3）
- 開局：`C→S 93` → `S→C 115`（切入 `CGameStage`）→ 等待全員 `C→S 130 (u8 1)` → `S→C 137`（含 `randSeed`、秒數時限與 UDP Relay `ip:port` + 10 槽 Peer 清單）。
- 移動：`MTUDPBase` 8-byte relay 轉發 P2P `CSendPacketUDP` ops `0..4`。
- 戰鬥：`C→S 107` 放泡 → `S→C 140`；`C→S 109` 引爆 → `S→C 139/141`；`C→S 108` 踢泡 → `S→C 142`；`C→S 110` 推箱 → `S→C 143`；`C→S 111/112` 撿/燒道具 → `S→C 144/145`；`C→S 113` 包泡/救援/死亡 → `S→C 147`。
- 結算與回歸：判定單隊存活／時間到 → `S→C 151`（`GameResultData`，更新 SQLite EXP/Lucci/戰績）→ `S→C 156`（回 `CPrepareStage`）。

### Phase 4：經濟、社交與進階模式
- **商場與背包**：`C→S 272..286` ↔ `S→C 191, 196, 199, 200, 203, 204, 205, 212, 255`。
- **MyInfo / 紙條 / 情侶**：`PUserInfoResult` (`S→C 73`)、`Memo` (`300..303` ↔ `242..246`)、`Couple` (`307..309` ↔ `250..254`)。
- **公會系統**：`C→S 335..356` ↔ `S→C 292..316`。
- **交易室 / 玩家市集**：`CExchangeStage` (`128..132`)、`CUserMarketStage` (`328..333` ↔ `281..291`)。
- **祕密花園廣場**：`CSquareStage` (`366..394` ↔ `327..355, 375..380`)。
- **特殊模式元件**：Captain、Survival、StageClear、Bula、RabbitCatch、AIBattle、Timebomb (`S→C 186`)、`CNetSyncMan` (`178..180`)。

---

## 4. `bun:sqlite` 資料表設計（WAL 模式）

> 本節為實作前的設計草稿（MVP 子集），實際綱要見 `server/src/db/schema.sql`（2026-12-10 共 18 張表 = 17 張領域表 + `schema_meta`）：
> `accounts`、`characters`、`inventory`、`macros`、`gifts`、`memos`、`couples`、`guilds`、`guild_posts`、`guild_requests`、`market_listings`、`coupons`、`coupon_redemptions`、`quests`、`reports`、`basket_items`、`qmark_daily`（外加 `schema_meta`）。下列僅展示核心表的欄位設計，其餘表之欄位以 `schema.sql` 為準。

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE accounts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  username     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,         -- Bun.password.hash() (argon2id)
  cash_balance INTEGER NOT NULL DEFAULT 0,
  ban_until    INTEGER,                -- NULL = 正常；unix timestamp
  created_at   INTEGER NOT NULL
);

CREATE TABLE characters (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id   INTEGER NOT NULL REFERENCES accounts(id),
  slot_index   INTEGER NOT NULL DEFAULT 0,
  nickname     TEXT NOT NULL UNIQUE,
  gender       INTEGER NOT NULL DEFAULT 0,
  level        INTEGER NOT NULL DEFAULT 1,
  exp          INTEGER NOT NULL DEFAULT 0,
  lucci        INTEGER NOT NULL DEFAULT 10000,
  wins         INTEGER NOT NULL DEFAULT 0,
  losses       INTEGER NOT NULL DEFAULT 0,
  draws        INTEGER NOT NULL DEFAULT 0,
  kills        INTEGER NOT NULL DEFAULT 0,
  points       INTEGER NOT NULL DEFAULT 0,
  custom_title TEXT NOT NULL DEFAULT '',
  title_style  INTEGER NOT NULL DEFAULT 0,
  intro        TEXT NOT NULL DEFAULT '',
  guild_id     INTEGER DEFAULT 0,
  guild_grade  INTEGER NOT NULL DEFAULT 0,
  emblem_a     INTEGER NOT NULL DEFAULT 0,
  emblem_b     INTEGER NOT NULL DEFAULT 0,
  emblem_c     INTEGER NOT NULL DEFAULT 0,
  UNIQUE(account_id, slot_index)
);

CREATE TABLE inventory (
  uid          INTEGER PRIMARY KEY AUTOINCREMENT,
  char_id      INTEGER NOT NULL REFERENCES characters(id),
  item_id      INTEGER NOT NULL,
  equip_slot   INTEGER NOT NULL DEFAULT 0,
  quantity     INTEGER NOT NULL DEFAULT 1,
  custom_text  TEXT NOT NULL DEFAULT '',
  expire_at    INTEGER NOT NULL DEFAULT 0, -- __time64_t (0 = 永久)
  flags        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE macros (
  char_id      INTEGER NOT NULL REFERENCES characters(id),
  slot_idx     INTEGER NOT NULL CHECK(slot_idx BETWEEN 0 AND 7),
  item_id      INTEGER NOT NULL DEFAULT 0,
  text         TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(char_id, slot_idx)
);

CREATE TABLE gifts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  to_char_id   INTEGER NOT NULL REFERENCES characters(id),
  sender_name  TEXT NOT NULL,
  gift_type    INTEGER NOT NULL DEFAULT 200,
  item_id      INTEGER NOT NULL,
  qty_or_days  INTEGER NOT NULL DEFAULT 1,
  message      TEXT NOT NULL DEFAULT '',
  claimed      INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE memos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  to_char_id   INTEGER NOT NULL REFERENCES characters(id),
  from_name    TEXT NOT NULL,
  body         TEXT NOT NULL,
  is_read      INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE couples (
  char_a_id    INTEGER NOT NULL UNIQUE REFERENCES characters(id),
  char_b_id    INTEGER NOT NULL UNIQUE REFERENCES characters(id),
  ring_level   INTEGER NOT NULL DEFAULT 1,
  points       INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE guilds (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL UNIQUE,
  master_id    INTEGER NOT NULL REFERENCES characters(id),
  join_mode    INTEGER NOT NULL DEFAULT 0,
  min_level    INTEGER NOT NULL DEFAULT 1,
  mark         INTEGER NOT NULL DEFAULT 0,
  intro        TEXT NOT NULL DEFAULT '',
  notice       TEXT NOT NULL DEFAULT '',
  points       INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE guild_posts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id     INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  is_notice    INTEGER NOT NULL DEFAULT 0,
  author_name  TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);

CREATE TABLE guild_requests (
  guild_id     INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  char_id      INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  message      TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  PRIMARY KEY(guild_id, char_id)
);

CREATE TABLE market_listings (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id    INTEGER NOT NULL REFERENCES characters(id),
  item_id      INTEGER NOT NULL,
  main_cat     INTEGER NOT NULL,
  sub_cat      INTEGER NOT NULL,
  price        INTEGER NOT NULL,
  quantity     INTEGER NOT NULL DEFAULT 1,
  status       INTEGER NOT NULL DEFAULT 0, -- 0=販售中, 1=已售未領, 2=已到期, 3=已結案
  expires_at   INTEGER NOT NULL,
  created_at   INTEGER NOT NULL
);
```

---

## 5. 實際專案目錄結構（TypeScript + Bun）

（原「建議結構」已過時；本節已更新為 2026-12-10 實際原始碼配置。）

```text
server/
  package.json
  tsconfig.json
  README.md
  config.example.json         # 範例設定（BNB_CONFIG_FILE 可覆蓋）
  data/
    multisvr.local.ssd        # 25 B 的 .ssd 定位檔（`bun run make-multisvr -- --out data/multisvr.local.ssd` 產生；已入庫）
  src/
    index.ts                  # 啟動 Login / Channel / Shop / Square / UDP（0.0.0.0）
    server.ts                 # TCP socket 生命週期（login 3838、channel 3840、shop 3841、square 3842、UDP relay）
    config.ts                 # 埠口、版本(34)、頻道表、旗標、economy/settlement/rateLimits
    codec/
      packet.ts               # PacketReader / PacketWriter（XOR-BE、backpatch）
      cp950.ts                # Big5/CP950 編解碼
      smartStream.ts          # ssi1 zlib 壓縮/解壓
      structs.ts              # UserSummary / CSetPlayer / Accessory / GameResult
      channelIdentity.ts      # 頻道身份驗證
      clientLimits.ts         # 客戶端限界常數
    crypto/
      sbox.ts                 # 0x8CE480 / 0x8CF480 靜態表
      crc.ts                  # CRC-32 + CRC-8 (poly 0x07)
      xorCbc.ts               # XOR-CBC + Lead Byte 編解碼
      framing.ts              # Mode 0/1/2/3 TCP 拆包與封包狀態機
      packArchive.ts          # .ssd/pack 封存讀寫
      packSubformats.ts       # pack 內各子格式（字型/影像等）
      spritePng.ts            # sprite PNG 編碼
    data/
      catalogs.ts             # 地圖/商品/任務/獎池/catch-up 配置（可外部 JSON 覆蓋）
      externalConfig.ts       # 外部 economy/settlement 配置解析
    db/
      schema.sql              # bun:sqlite 綱要（WAL）
      database.ts             # bun:sqlite 封裝
    net/
      session.ts              # TCP 連線上下文、sendSeq/recvSeq、Stage 狀態
      udp.ts                  # 登入 UDP 探測 (port+1) + 8B header P2P Relay
    handlers/
      router.ts               # opcode 分派（235 case + service 限制矩陣）
      login.ts                # 0, 2, 3, 4, 31, 34, 35 ...
      common.ts               # 6, 13, 16, 20, 21, 22 ...
      lobby.ts                # 67, 75..82, 388, 389 ...
      room.ts                 # 房間/準備室/投票踢人/換房主
      game.ts                 # 107..159 對戰核心 + Room/Match 狀態機
      shop.ts                 # 258..326 商場/禮物/優惠券/扭蛋
      social.ts               # Memo 301..303/393、Couple 307、Guild 335..360
      market.ts               # 328..333 玩家拍賣場
      square.ts               # 366..394 廣場
    state/
      world.ts                # WorldState（頻道/房間/連線索引、限流、metrics）
    util/
      logger.ts               # 結構化日誌
      net.ts                  # IP/埠口正規化
    tools/
      adminCli.ts             # 管理 CLI（帳號/道具/優惠券/經濟）
      makeMultisvr.ts         # 產生 multisvr .ssd 定位檔
      smokeProbe.ts           # 登入/轉服冒煙探測
  tests/
    crypto_codec.test.ts      # 加密/編解碼測試向量
    e2e_server.test.ts        # E2E（46,516 行，登入→大廳→房間→對戰→商場→拍賣場→廣場；`#108` 現行值）
    protocol_inventory.test.ts # opcode 盤點對照測試
```
