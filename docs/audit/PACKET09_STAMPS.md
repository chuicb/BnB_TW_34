<!-- 拆分自 `docs/AUDIT_LOG.md` §B（`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` 戳記）。索引見 [`../AUDIT_LOG.md`](../AUDIT_LOG.md)。 -->

> 拆分自 [`../AUDIT_LOG.md`](../AUDIT_LOG.md) §B（`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` 戳記）。本文「本文件」皆指原文（即該索引檔）。

## B. `docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` 戳記

### #152（2026-12-12）

> **2026-12-12 第七十四輪 `#152`（超越下文各歷史戳記）：** Login UDP 窮盡盤點＋Phase 227 實作——① probe op5 **exact-payload `u16_BE(5)` 閘**
> （非 2-byte op5 幀靜默忽略，不回覆、不計 malformed；與 CA.exe `sub_5CADEE` 線路一致）；② 硬編碼 `PROBE_SWEEP_INTERVAL_MS`
> 外部化為 **`rateLimits.udpProbeSweepIntervalMs`**（0=停用／夾 1_000..3_600_000／預設 15_000；`ALLOWED_RATE_LIMIT_KEYS`
> 34→**35**；`loadConfig`／JSON 雙路徑 clamp；`config.example.json` +1；adminCli `probeSweep=`）；③ 缺失已補：**`collectLoginUdpPortWarnings`**
> （`loginUdpPort ≠ loginPort+1` 或 ≥65535 wrap `:0` → advisory；loginPort=0 靜默）＋`index.ts` `login_udp.port_mismatch`
> warn；④ 源碼裁定：HasFlag(25) TW≡0 硬保證（`sub_65539A` 呼叫點全在 `sub_6553C1`——korea case 1 含 25、**taiwan case 8 之 35 鍵無 25**
> 、thailand→零旗標、vietnam→28 鍵含 56；`sub_655DFD` 全庫 0 呼叫點）、Relay 端點僅由 **S→C 137**
> 下發（`dword_8CE300`／`word_8CE304` 全 binary 無寫入點；`relayIpv4_host` 雙重 htonl 抵消；`ipv4ToHostU32` BE
> 正確）、S→C 369 Vietnam-only、`sub_5174ED` 每次進對戰重複註冊 probe 端點、`myPeerId` 雙重用途（keep-alive
> 門檻／C→S 148 尾欄）。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,325,956 expects／12 檔**
> ；coverage（lcov 重生）**94.43% line／97.06% function／files＝38**；DA:0 **1,404／20**（不變）；src LOC **37,010→37,077**
> ／test LOC **52,195→52,323**。SQLite 口徑不變：**18 表／20 個 file-level `CREATE INDEX`／22 個執行期 `idx_*`**。
> **實機冒煙 PASS**（全新臨時實例 ports `18850`-`18854`／`18870`-`18874`，2026-12-12：probe `030005a6`→`030002b3`；
> `login_udp.port_mismatch` advisory 觸發／預設靜默；SIGTERM 乾淨停機；臨時 DB 已刪）。**CI**：commit `644fb30`
> （feat）→ **CI run 48995874835 success**。

### #151（2026-12-12）

> **2026-12-12 第七十三輪 `#151`（超越下文各歷史戳記）：** 殘留疑慮裁定輪（**零 src／零 test 變更**）——`#150`
> 後未裁定之 13 項疑慮逐一源碼佐證：① `str()/encStr()` >0x7fff→空字串＝有 e2e Phase 163／防禦 Phase
> 217／CP950 Phase 208 三重守衛；② `systemTime()` 非法年份歸零＝fail-closed 且 writer/reader 對稱；③ `offset`
> setter 夾值＝呼叫點全在界＋`check()` 雙保險；④ `nextSessionId` 不封頂＝僅 log/metrics、2^53 不可達；⑤ `channelType=43`
> ＝CA.exe `sub_62136D` 43..71；⑥ `u32(Date.now())`＝線協定 u32（2106 wrap）；⑦ 全庫 SELECT 字面量 51
> 個機械核對（皆有 LIMIT／點查／天然有界）＋5 處 `setInterval` 全 unref；⑧ `externalConfig.ts` 13 個白名單 S
> et 192 鍵閉合驗證（無漏解析、無多餘解析）；⑨ catalogs 加權池／套件展開 cycle＋深度＋maxItems 三重上限；⑩ UDP
> relay flood 閉環（token＋源 IP 相符＋同房綁定＋per-key PPS＋peer 表上限）；⑪ `adminCli` SQL
> 無字串拼接（stats 識別子限字面量＋regex）；⑫ `runMigrations()` 冪等正確；⑬ `stripControlChars`
> 呼叫鏈全覆蓋、logger 全消毒。**所得：13/13 全部「非缺陷／刻意設計／已守衛」。** **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**
> ；`bun test` **448 pass／0 fail／2,325,929 expects／12 檔**（與 `#150` 完全一致）。SQLite 口徑不變：**18 表／20 個 file-level `CREATE INDEX`／22
>  個執行期 `idx_*`**
> 。

### #150（2026-12-12）

> **2026-12-12 第七十二輪 `#150`（超越下文各歷史戳記）：** 靜默丟包可觀測性——① `ClientSession.send()`
> 於序列化後 payload > `MAX_RX_PACKET_LEN`（131,070 B）時，新增可選 hook `onOversizedPacketDropped(bytes)`
> 取代純靜默 `catch`；`server.ts` 建立 session 時註冊：`metrics.oversizedPacketsDropped++`（新增 **`bnb_oversized_packets_dropped_total`**
> ，prom 44 `# TYPE`：11 gauge／33 counter）＋warn log（`net.packet_too_large_dropped`）。若 hook
> 自身丟錯則吞掉、session 不受影響。② 同類缺口全庫複掃 **0 命中**（約 130 個 `catch` 逐點覆核——其餘皆 close-
> race／best-effort rollback／bool 旗標窄化，有界且預期）。③ 新增 Phase 228
> 守衛（`defensive_branches.test.ts` +3 例；e2e／protocol_inventory prom 斷言 32→33／43→44 同步）。**驗證（全新實跑）**
> ：`tsc --noEmit` **0 錯誤**；`bun test` **448 pass／0 fail／2,325,929 expects／12 檔**；coverage（lcov
> 重生）**94.42% line（23,748/25,152）／97.06% function（1,353/1,394）／files＝38**；DA:0 **1,398 → 1,404 行／20 檔**
> （+6 為 `server.ts` hook 註冊段，測試不可達）；src LOC **36,983→37,010**／test LOC **52,132→52,195**。SQL
> ite 口徑不變：**18 表／20 個 file-level `CREATE INDEX`／22 個執行期 `idx_*`**。**實機冒煙 7/7 PASS**
> （全新臨時實例 ports `36000`-`36004`／metrics `36006`，2026-12-12；anon `/metrics` **401**、Bearer prom 恰 **44** `# TYPE`
> ）。

### #149（2026-12-12）

> **2026-12-12 第七十一輪 `#149`（超越下文各歷史戳記）：** 殘留待辦收尾——① TW34
> 客戶端暱稱／公會名驗證全面改以 **Unicode code point** 計數（新增 `codePointLength`）並加 **CP950 可編碼性拒絕**
> （`hasUnencodableCp950`）：`login.ts` auto-register／dup-check／TW Beanfun `n1`、`n2`／標準 register／ext
> dup-check／ext register、`shop.ts` rename、`database.ts renameCharacter` backstop、`adminCli.ts rename-char`、
> `social.ts` guild check-name／create（13 站）；② **已查證安全零變更**：`shop.ts` resell `Number(rawPayoutBig)`
> （`MAX_U32` 預檢在前）、`requireInt`／`util/net.ts` IPv4 octet／`common.ts` `/ban` 小時數（regex＋safe-
> integer／0..255／clamp）、gift／coupon／market `maxInventoryItems`
> 已全數傳入（回購／兌換／購買同事務計數預檢；give-back 路徑依設計不擋）；③ **inline strip 裁決：維持現狀**
> （與 `stripControlChars` 語義相同，inline 站皆緊接 trim/slice/filterChat；全域替換僅引入 119+ 處無行為差異
> churn）。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **445 pass／0 fail／2,325,920 expects／12 檔**
> ；coverage（lcov 重生）**94.44% line（23,740/25,138）／97.13% function（1,353/1,393）／files＝38**；DA:0 **1,398 行／20 檔**
> （不變）；src LOC **36,983**／test LOC **52,132**。SQLite 口徑不變：**18 表／20 個 file-level `CREATE INDEX`／22 個執行期 `idx_*`**
> 。**實機冒煙 7/7 PASS**（全新臨時實例 ports `35990`-`35994`／metrics `35996`，2026-12-12）。**CI**：commit `d2bf7ff`
> （feat）→ **CI run 48987466653 success**。

### #148（2026-12-12）

> **2026-12-12 第七十輪 `#148`（超越下文各歷史戳記）：** 全庫未知／有疑慮／硬編碼／缺失總查——① `getMetricsSnapshot()`
> ／`sendChannelUserCounts` 由 O(channels×sessions) 改單次 `tallyChannelUsers()` 聚合（1024 chan × 2048 sess
> 場景 ≈ 2M→2K 次謂詞）；② `net/udp.ts`／`config.ts` 裸 `console.warn` 改經 shared `createLogger`
> （控制字元消毒、`BNB_LOG_FORMAT` 現讀現用）；③ room join 密碼與 create 同一正規化；market／guild keyword
> 去控制字元；coupon code 含控制字元直接 `NotFound(6)`；新增 `stripControlChars`
> ／`containsControlChars`（`util/text.ts`）；`server.ts` log event 正規化 snake_case。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**
> ；`bun test` **442 pass／0 fail／2,325,908 expects／12 檔**；coverage（lcov 重生）**94.43% line（23,722/25,120）／97.13% function（1,352/1,392）
> ／files＝38**
> ；DA:0 **1,398 行／20 檔**；src LOC **36,958**（本輪有 src 變更）／test LOC **52,107**。SQLite 口徑不變：**18 表／20 個 file-level `CREATE INDEX`／22
>  個執行期 `idx_*`**
> 。**實機冒煙 7/7 PASS**（全新臨時實例 ports `34990`-`34995`／metrics `34996`，2026-12-12）。**CI**：commit `93b4d43`
> （feat）→ **CI run 48984353975 success**；docs commit `2abb1b9` → **CI run 48986487294 success**。

### #147（2026-12-12）

> **2026-12-12 第六十九輪 `#147`（超越下文各歷史戳記）：** lcov `DA:0` **1,476 行／21 檔 → 1,395 行／20 檔**
> （新增 7 個測試檔＋e2e 追加 Phase 213/214/218；零 src 變更）；`tsc --noEmit` **0 錯誤**；`bun test` **438 pass／0 fail／2,325,895 expects／12 檔**
> ；coverage（lcov 重生）**94.44% line（23,712/25,107）／97.19% function（1,349/1,388）／files＝38**；src LOC **36,907**
> ／test LOC **52,058**。SQLite 口徑不變：**18 表／20 個 file-level `CREATE INDEX`／22 個執行期 `idx_*`**
> （`#146` 補建 `idx_guilds_master_id`）。本文件長行已依 CJK 句界重排（內容 whitespace 正規化後逐 byte 對帳，
> 0 字元遺失），型別與計數段落原貌保留。**實機冒煙 7/7 PASS**（全新臨時實例 ports `33990`-`33995`／metrics `33996`，
> 2026-12-12）。

### B-01（2026-12-10）

> **2026-12-10 現行數值覆核（超越頁內各歷史階段戳記）：** 下方各 Phase 段落中的計數為該階段當時值；
> 現行值以此為準——`economy` 外部化鍵 **40**／
> `settlement` **19**／`rateLimits` **34**（`#85` 後）／`server.*` 白名單 **33**（`#86` 後 `server.*` 白名單 +
> `orphanReapIntervalMs` → **34**）（`externalConfig.ts` Set 展開與 `config.example.json` 逐鍵對稱，0 缺漏 0 多餘）；
> `rateLimits.maxUdpProbePacketsPerSec`（預設 `60`，`0`＝不限）亦已外部化（`#79` 本輪）；`/metrics`
> **43 項 = 32 counters
> + 11 gauges**（#80 新增 `bnb_udp_probe_replies_total`/`bnb_udp_probe_throttled_total`；#81 新增
> `bnb_udp_socket_errors_total`；`#85` 新增 `bnb_udp_probe_malformed_total`＋`bnb_udp_relay_peers`／
> `bnb_udp_probe_tracked_ips` 2 gauges）（`world.ts` `# TYPE bnb_*` 行數實測；頁內『24 項維運計數器』、『3 項 Pr
> ometheus
> 計數器（共 27 項）』『共 `35` 項』等皆為當時值）；測試套件
> **293 pass / 0 fail / 78,313 expects / 4 檔**（`#108` 現行值；本段 235 為
> `#84` 當時值；`tests/db_foreign_keys.test.ts` 與 `PRAGMA foreign_keys = ON` 修復見
> `../EXHAUSTIVE_INVENTORY.md` §G-40／§H）；SQLite 18 表全數 `REFERENCES` 現已於連線級強制（修復前
> `foreign_keys=0`，
> 級聯為裝飾）。

### #82（2026-12-11）

> **2026-12-11 現行數值覆核（`#82`，超越上段；本段落 `#82` 當時值為 234/48,811，現行值見下 `#83` 段）：**
> 外部化鍵數不變（`economy` 40／
> `settlement` 19／`rateLimits` 30／`server.*` 33）；`/metrics` 仍為 **40 項 = 31 counters + 9
> gauges**（本輪無新增計數器——relay Datagram 尾端 CRC 無效位元組沿用 `udpPacketsDropped`、probe 合併幀沿用
> `udpProbeReplies/Throttled`）；測試套件 **234 pass / 0 fail / 48,811 expects / 4 檔**（新增
> `MTUDPBase framing edge cases` 2 例＋`Config port-collision validation` 5 例）；UDP Probe 現對同一 Datagram
> 內串接的所有合法幀**逐幀服務**（每 op=5 幀各查 per-IP PPS 預算，舊版僅答覆首幀）；Relay 對合法幀+無效尾部的 Datag
> ram **仍轉發合法幀**且尾部計
> `udpPacketsDropped`（舊版靜默忽略尾部）；`config.ts` 新增 `assertNoPortCollisions`——TCP/UDP
> 同協定族埠位重疊（含 `/metrics`
> HTTP 埠）於載入期即拋 `RangeError`（舊版於 `Bun.listen`/`Bun.udpSocket` 時才丟不透明 `EADDRINUSE`）；
> `bun test --coverage` 全檔 **95.68% line / 93.51% function**（config.ts 100% line）。


### #83（2026-12-11）

> **2026-12-11 現行數值覆核（`#83`，超越上段；本段落 `#83` 當時值為 48,817／93.47% function，現行值見下 `#84` 段）：** 外部化鍵數不變；`/metrics` 仍為 **40 項 = 31
>  counters + 9 gauges**（本輪無新增計數器）；測試套件 **235 pass / 0 fail / 48,817 expects / 4 檔**（新增 `Config port-collision validation`
>  family-aware 案例 2 例、relay trailing-garbage 回歸斷言 1 例）；`hostsOverlap` 改為族感知（`::` 涵蓋雙棧全體、`0.0.0.0` 僅涵蓋非 IPv6、`[::1]` 括號先剝離）
> ；`bun test --coverage` 全檔 **95.68% line / 93.47% function**（config.ts 100% line）；`src/index.ts` 載入期配置錯誤（如埠位碰撞 `RangeError`、非
>  IPv4 `publicIp`）改印單行 `Configuration error:` 並 exit 1（舊版直接 uncaught stack trace）；probe/relay `error()` 非同步 socket
>  錯誤改走 `world.logger.warn` 結構化日誌（尊重 `BNB_LOG_FORMAT`、剝控制字元；無 world 時退回 console.warn）
> ；`bun run admin -- check-config config.example.json` 實跑 OK（rateLimits probe=60/s）；實機啟動冒煙（埠段 18510-18518、metrics 18179）：
> probe `030002b3`、`/health` ok、**40 個 `# TYPE`**、SIGTERM 乾淨停機。

### #84（2026-12-11）

> **2026-12-11 現行數值覆核（`#84`，超越上段）：** 外部化鍵數不變；`/metrics` 仍為 **40 項 = 31 counters + 9 gauges**
> （本輪無新增計數器）；測試套件 **235 pass / 0 fail / 48,820 expects / 4 檔**（Phase 46 `normIp` 斷言擴充＋3
> expects）；`normIp` 現對輸出整體小寫化（IPv6 hextet 大小寫不再造成 TCP↔UDP 端點比對誤拒）；probe/relay 雙
> socket 顯式 `binaryType: "uint8array"`（不再依賴預設 `"buffer"`）；decoder
> 全家（`decodeMtUdpFrame[s][Detailed]`）通過 **40,107 案例 fuzz**（純隨機／位元翻轉／截斷／對抗性結構，0
> crash——decoder 位於逐幀 try/catch **之外**，crash 會殺死 listener）；round-trip 性質測試 **254/254**
> 長度位元組級一致；雙棧（`bindHost=::`）實測證明 IPv4 客戶端 `srcAddr` 以 `::ffff:a.b.c.d` 抵達且 raw mapped
> 位址回送 `send()` 成功；authKey 為 CSPRNG 配置（路由鍵不可預測）；`bun test --coverage` 全檔 **95.68% line / 93.54% function**
> （net.ts 100% line、config.ts 100% line）。

### #85（2026-12-11）

> **2026-12-11 現行數值覆核（`#85`，超越上段）：** 外部化鍵數 **`rateLimits` 30 → 34**（新增 `maxUdpRelayPeers`（8,192；
> 1..1,000,000）／`udpRelayPeerTtlMs`（60,000；1,000..86,400,000）／`udpRelayPeerSweepIntervalMs`（15,000；
> 1,000..3,600,000）／`maxUdpProbeIpTrackers`（16,384；16..10,000,000）；`economy` 40／`settlement` 19／
> `server.*` 33 不變）；`/metrics` **40 → 43 項（31 counters + 9 gauges → 32 counters + 11 gauges）**——新增
> `bnb_udp_probe_malformed_total` counter（probe 對 MSG_TRUNC／長度越界／CRC 無效／尾端垃圾 Datagram 1:1 計數，對齊 relay
> 既有 `udpPacketsDropped`；**不回覆政策不變**，僅補可見性——更正 `#83`「probe 靜默丟棄一致設計」之敘述，靜默指「不回覆」非「不計數」）＋
> `bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips` 2 項 live gauges（relay peer 表／probe per-IP PPS 追蹤表
> size 即時值；`world.ts` snapshot 讀 `world.udpRelayPeers`／`udpProbeTrackedIps`，relay/probe 於
> set/delete/sweep/close 全路徑維護、`close()` 歸零）；測試套件 **241 pass / 0 fail / 48,908 expects / 4 檔**（新增
> `UDP operational caps…(Phase 121)` 3 例＋`UDP capacity gauges with stub world…(Phase 122)` 3 例；兩處
> `_total counter` 斷言 31→32；`config.example.json` parity 30→34）；`RelayPeer.authKey` 死欄位移除；
> `ipv4ToHostU32` 載入期錯誤改包裝為指名 `publicIp/BNB_PUBLIC_IP` 之 `RangeError`（訊息保留 `Invalid IPv4 address` 字樣，
> `/Invalid IPv4/` 測試相容；`index.ts` 印 `Configuration error:` 單行）；**coverage 欄位標籤更正**：bun coverage 欄序為
> `% Funcs | % Lines`，先前 `#82`-`#84` 段「line/function」標籤對調——現行值 **93.57% line / 95.60%
> function**（config.ts 100/99.39、externalConfig.ts 100/98.29、util/net.ts 100/97.37、udp.ts 90.48/81.33、
> world.ts 99.05/98.54）；實機冒煙（18600-18605、metrics 18200）：probe `030002b3`／`/health` ok／**43 個 `# TYPE`
> **／2 筆垃圾 datagram → `bnb_udp_probe_malformed_total 2`／`bnb_udp_probe_tracked_ips 1`／
> `bnb_udp_relay_peers 0`／SIGTERM 乾淨停機／臨時 DB 已刪；**`type=4` keep-alive 與 per-peer 活動時間戳經二進位證據覆核確認為 TW
> v34 write-only 死欄位**（`sub_6760F3` 寫 `*(this+489)`、`sub_676338` 寫 `*(this+35*slot+63)`，全 `CA.exe.c`
> 無任何讀取點）→ relay 消費型 `type=4`（不轉發）對客戶端行為零影響——協定透明例外而非硬編碼偏差。

### 第六十八輪（2026-12-12）

> **2026-12-12 第六十八輪 DB schema↔查詢↔索引覆蓋盤點（超越上段）：**
> 新角度＝**DB 查詢↔索引覆蓋面機械盤點（EXPLAIN QUERY PLAN）**——① **1
> 項真缺失已修**：`guilds.master_id` 為唯一無 leftmost 覆蓋之 FK 欄（16 CASCADE 由 Phase 195 守衛保證；NO ACTION 之
> `master_id` 非 CASCADE 守衛面，`#121` 裁定維持），`deleteAccount` 預檢 `WHERE master_id = ?` 每擁有角色一次、原
> `SCAN guilds`；`schema.sql` 新增 **`idx_guilds_master_id`**（file-level，fresh／legacy 皆建）。② **EXPLAIN
> 全量覆核 hot path 全走索引**（market reclaim／列表→`idx_market_listings_status_expires`、seller-active→
> `idx_market_listings_seller_status`、equipped→`idx_inventory_char_id`、item sweep／unequip-by-item→
> `idx_inventory_char_item`、guild rank／leaderboard→`idx_guilds_points`、member-count→
> `idx_characters_guild_id` covering、couples→MULTI-INDEX OR）；market 列表 `USE TEMP B-TREE`（動態 `ORDER BY`
> ）可接受殘差。③ **FK 17 欄左端覆蓋 17/17**。④ **連帶修正**：Phase 192 註解＋file-level 19→**20**、Phase 46／Phase
> 71
> `idx_%` 21→**22**、`packets/09` SQLite 口徑同步（18 表／20 索引／22 執行期）。⑤ `tsc` **0 錯誤**；`bun test`
> **331
> pass／2,325,321 expects／5 檔**（expects 不變）；fresh DB **22**
> `idx_*`、legacy Phase-0 `reports` 形狀 **21**
> `idx_*`（reporter_id 跳過＋master_id 建）；`integrity_check=ok`／`fk_check` 空／`schema_version=3`。⑥
> **實機冒煙
> 7/7 PASS**（ports `31990`-`31995`／metrics `32000`；anon `/metrics` **401**；Bearer prom 恰 **43**
> `# TYPE`；DB `0600`；SIGTERM 乾淨停機）。**真變更＝schema.sql +1 索引＋test 斷言 3 處；零 src TS 變更**。**CI**：co
> mmit
> `22a8b31`（9 files／+37−12）→ **CI run 48969531018 success**

### 第六十七輪（2026-12-12）

> **2026-12-12 第六十七輪 README env 表↔src DEFAULT_* 三方核對＋docs § 交叉引用機械對帳（超越上段）：**
> 新角度＝**文件內部一致性**——① env 表
> **51/51** 與 `config.ts`/`DEFAULT_ECONOMY_CONFIG` 預設一致（0 漂移）；② `.env.example` dev 預設 ↔ README
> 一致；
> Dockerfile production 覆蓋全文件化；③ docs § 交叉引用 **16/16 可解析、0 斷鏈**；④ Docker daemon
> 再確認不存在；⑤ `tsc` **0
> 錯誤**；`bun test` 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；audit.py
> **17 files／1,146 rows／0 broken**；
> **實機冒煙 7/7 PASS**（ports `30990`-`30995`／metrics `31000`；anon `/metrics` **401**；Bearer prom 恰
> **43**
> `# TYPE`；DB `0600`）。**0 src／0 test 變更**。**CI**：commit `a25855a`（7 files／+29−10）→ **CI run
> 48967138997 success**。

### 第六十六輪（2026-12-12）

> **2026-12-12 第六十六輪 倉庫衛生／分支全量對帳／二進位資產完整性閉環（超越上段）：**
> 新角度＝**倉庫衛生與分支累計對帳**——① `CA.exe.c` **796,228
> 行／32,625 markers**；② 二進位資產大小吻合（CA.exe 5,244,882 B／EmoTE.idd 86,922,520 B…）；③ `makeMultisvr` md5 **
> `4e1c25676a29b336c8c0bbf9ee9a9d76`** 與追蹤檔逐位元組一致；④ `git ls-files --eol` **0 CRLF**（75 text lf／33
> binary）；⑤ 分支累計 `master...HEAD`＝**127 commits／65 files／+6,890−635**、0 二進位工件入庫、.git garbage 0；⑥
> 工作樹無散落工件；⑦ `tsc` **0 錯誤**；`bun test` 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；audit.py
> **17
> files／1,145 rows／0 broken**；**實機冒煙 7/7 PASS**（ports `29990`-`29995`／metrics `30000`；anon `/metrics`
> **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`）。**0 src／0 test 變更**。**CI**：commit `fc8f450`（7
> files／+29−10）→ **CI run 48966307052 success**。

### 第六十五輪（2026-12-12）

> **2026-12-12 第六十五輪 供應鏈／build／env 閉環機械複核（超越上段）：** 新角度＝**供應鏈與 build/env 閉環**——
> ① CI 釘選 SHA
> 活體複驗（checkout v4 `11d5960a…`／setup-bun v2.2.0 `0c5077e5…`，gh api 解析存在且與 ci.yml 一致）；②
> `bun.lock`
> 28/28 sha512、乾淨目錄 frozen-lockfile 安裝成功、`bun audit` **0 vulnerabilities**；③ `.env.example` 52/52
> 全消費、
> compose 51 keys 全 consumed、Dockerfile ENV ⊆ src、docs↔src `BNB_*` 雙向閉環（僅文件化例外）；④ Docker HEALTHCHECK
> 探針位元組＝`LOGIN_PROBE_REQUEST/RESPONSE`（`src/net/udp.ts`）、compose 埠＝Dockerfile EXPOSE；⑤
> 敏感檔／憑證／TODO／
> `as any` 全 0、git fsck exit 0；⑦ `tsc` **0 錯誤**；`bun test` 新鮮重跑
> **331 pass／2,325,321 expects／5 檔**；
> audit.py **17 files／1,144 rows／0 broken**；**實機冒煙 7/7 PASS**（ports `28990`-`28995`／metrics `29000`；
> anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`）。**0 src／0 test 變更**；Docker daemon
> 不存在——HEALTHCHECK 未經 daemon 實跑（**不宣稱**）。**CI**：commit `9baca91`（7 files／+31−10）→
> **CI run 48965634798
> success**。

### 第六十四輪（2026-12-12）

> **2026-12-12 第六十四輪 全庫盤點收尾＋570 地圖 2.5D 全量渲染實測（超越上段）：**
> 新角度＝**真正關閉 I/§C-14「官方 570 地圖完整渲染未重做」缺口**——對全部
> 570 張 `Fx:Map/*` 以 `renderMapTexturedFromAssets(..., { drawItems: true })` 逐一 2.5D 實渲：
> **570/570 成功、
> `missingSprites` 全空、9,958 sprite 解析、3,852 固定道具全部繪製（510.7 s）**；`inspect-assets --all-maps`
> **0
> errors／0 warnings**（570/570 CRC/parse OK）；`--deep` **0 errors／0 warnings**（12,351/12,351 CRC、973/973
> tile leaves、11,452 sprites、PACK0001 12/12）；`export-map-catalog` **570/570**；README 快速開始殘留 #130
> 舊值已更正；`tsc` **0 錯誤**；`bun test` 新鮮重跑 **331 pass / 2,325,321 expects / 5 檔**；audit.py **17
> files／1,143 rows／0 broken**；**實機冒煙 7/7 PASS**（ports `27990`-`27995`／metrics `28000`；anon
> `/metrics`
> **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`）。**0 src／0 test 變更**；剩餘未知全為環境性／設計性——**不宣稱完成**。
> **CI**：commit `1b90bb5`（7 files／+29−11）→ **CI run 48964436404 success**。

### 第六十三輪（2026-12-12）

> **2026-12-12 第六十三輪 Mode 0 Connect frame 契約閉環（超越上段）：**
> 新角度＝**Mode 0 Connect frame（handshake 首封包）逐
> byte 契約**：① RAW u16 big-endian 長度（**無 mask**，與 Mode 1/2 對照）；② scSeq≠0 首 byte `sboxEnc`／scSeq=0 全文原樣；
> ③ initKey 0..15（−1／16／1.5／NaN → RangeError）；payload 1..0xffff；④ decoder 3+len 齊才回傳、零長度→
> `FramingError`、initKey>15→`FramingError`；⑤ sboxEnc↔sboxDec 互逆（key×256）；⑥ `encodeConnect`
> latch＋scSeq+3＋換 key；⑦ **注入式負向控制**（首 byte sbox 短路 → **FAIL** → 還原 → **PASS**）；framing 家族全模式釘死（Mode 0
> #141／Mode 1 #140／Mode 2/3 #138）。**0 真缺陷、src 零變更**；**新增 Phase 212 守衛**；
> **331 pass / 2,325,321 expects
> / 5 檔**；coverage **93.01% line（23,352/25,107）／96.03% function／files＝38**（framing.ts 228/234＝97.44%
> line）；**實機冒煙 7/7 PASS**（ports `26990`-`26995`／metrics `27000`）；**CI**：commit `d82e74e`（7
> files／+126−6）→ **CI run 48962217304 success**。

### 第六十二輪（2026-12-12）

> **2026-12-12 第六十二輪 Mode 1（CRC-32，reserved）framing encoder 契約閉環（超越上段）：**
> 新角度＝**Mode 1 general frame
> encoder（`encodeGeneralFrame` mode=1，reserved/legacy，CA.exe 相容面）**：① wire layout 全釘死（7 種 payload：
> 0／1／6／255／256／1024／65,535＝u16 邊界；lead／pad 原樣／maskedLen big-endian／xorCbcDecrypt round-trip／trailing
> CRC-32 seed=seq big-endian）；② 0x10000 → RangeError（mode 1/2）；③ Mode 1↔Mode 2 cross-mode
> consistency（lead/pad/mask/cipher 全同，trailer 4 B vs 1 B）；④ **注入式負向控制**（CRC-32 seed `seq`→`0` →
> **FAIL** → 還原 → **PASS**）；誠實註記：Phase 211 原為 #139 初稿誤列、已依一輪一角度紀律回退，本輪正式落地。
> **0 真缺陷、src 零變更**；**新增
> Phase 211 守衛**；**330 pass / 2,323,025 expects / 5 檔**；coverage **93.00% line（23,350/25,107）／96.03%
> function／files＝38**；**實機冒煙 7/7 PASS**（ports `25990`-`25995`／metrics `26000`）；**CI**：commit `5c2ea53`
> （7 files／+82−6）→ **CI run 48961098669 success**。

### 第六十一輪（2026-12-12）

> **2026-12-12 第六十一輪 adminCli GM console arity／flags 契約閉環（超越上段）：**
> 新角度＝**`src/tools/adminCli.ts`
> GM/admin console arity／flags 五層閉環**：① **機械交叉核對**——HELP **44**＝dispatch **45**（−`help`）；
> `COMMAND_MAX_POSITIONAL` **43 keys** 0 死鍵／0 未派發（排除 `send-memo` variadic、`help`）；`COMMAND_FLAGS` **14
> keys** 全真命令；VALUE 31∩BOOLEAN 17＝**∅**；allow-list ⊆ VALUE∪BOOLEAN；HELP↔allow-list **精確一致**；② **Phase
> 210 守衛**（`tests/admin_cli_contract.test.ts` +185 行）：契約斷言＋in-memory DB 行為探針（`stats`／`--` 後 arity 強制／
> `give-lucci` `12.5`・`0x10`・超大整數 → `Invalid integer`／`send-memo` 缺 body → `Usage: send-memo…`／
> `--force=yes` → `does not accept a value`）；③ **注入式負向控制**（`ban` allow-list 注入 `--bogusflag` → **2 子檢核
> FAIL** → 還原 → **PASS**）；誠實註記：同輪誤列 Phase 211（Mode 1 CRC-32 encoder）
> 已依一輪一角度紀律**整體回退**。**0 真缺陷、src
> 零變更**；**329 pass / 2,322,941 expects / 5 檔**；coverage **92.96% line（23,339/25,107）／96.03%
> function／files＝38**；**實機冒煙 7/7 PASS**（ports `24990`-`24995`／metrics `25000`）；**CI**：commit `4cbf7ec`
> （7 files／+207−5）→ **CI run 48959505695 success**。

### 第六十輪（2026-12-12）

> **2026-12-12 第六十輪 framing 分片窮舉（超越上段）：** 新角度＝**TCP framing 分片完整性機械窮舉**：① 2-way
> split 全窮舉（payload
> 2/5/64/300 B；每個 i；首 feed 0 包、次 feed 恰 1 包、逐 byte 相同）；② byte-at-a-time 恰解碼一次；③ seam-
> split 全窮舉（恆 2 包、
> 順序正確）；④ RX buffer 262,145 B 入口即拒（`FramingError`）；⑤ CRC-8 load-bearing（翻轉 → `FramingError`）；
> ⑥
> lead-byte 雙射（k=0..15）；⑦ garbage → `FramingError`（永不 TypeError/RangeError）；⑧ **注入式負向控制**（C→S CRC
> 短路 →
> **FAIL** → 還原 → **PASS**）；誠實註記 15-bit mask 注入小 payload 不可觀測、未作負向控制。
> **0 真缺陷、src 零變更**；**新增 Phase 209
> 守衛**；**320 pass / 2,322,457 expects**；coverage **92.95% line**；**實機冒煙 7/7 PASS**（ports `23990`-
> `23995`／metrics `24000`）；**CI**：commit `a10eeea`（7 files／+166−6）→ **CI run 48957552408 success**。

### 第五十九輪（2026-12-12）

> **2026-12-12 第五十九輪 SQLite／CP950 全盤（超越上段）：**
> 新角度＝**SQLite 寫入路徑機械閉環＋CP950 全字元窮舉**：① SQLite pragmas（
> `busy_timeout`＝clampInt 100..60,000／`foreign_keys=ON`（bun 預設 OFF）／`journal_mode=WAL`／`table_info`
> regex）；② DB＋`-wal`＋`-shm` **chmod 0600** two-pass；③ **Phase 208 守衛**：`encodeCp950`× **1,114,112 code
> point** 全不 throw／1..2 B／cp／非替代 round-trip 精確／`bytes ≤ utf16Units×2`／注入式負向控制紅→綠（
> 單一測試 **2,241,889
> expects**）；④ metrics prom **cardinality 恆定**（純數字＋4 靜態 service label）。**0 真缺陷、src 零變更**；
> **319 pass /
> 2,321,173 expects**；coverage 不變；**實機冒煙 7/7 PASS**（ports `22990`-`22995`／metrics `23000`）；**CI**：
> commit `db020a5`（7 files／+97−6）→ **CI run 48956375491 success**。

### 第五十八輪（2026-12-12）

> **2026-12-12 第五十八輪跨服務 opcode 作用域（超越上段）：**
> 新角度＝**cross-service opcode scope 完整性**（router gate）：①
> `isOpcodeAllowedForService` 全語義重導（login 白名單／LOGIN_ONLY 阻擋／channel `!==37&&!SQUARE_ONLY`／shop
> `388/389`＋`74..199` 排除 `105/106`／square `37/388`＋`74..199` 排除 `76/105/106`）；② **235 case 0 dead
> case**；③ LOGIN_ONLY ⊆ LOGIN_SERVICE；④ SQUARE_ONLY ∩ LOGIN_SERVICE＝∅；⑤ PRE_AUTH 27 opcode 全有 switch
> 分支；⑥ LOGIN_ONLY 憑證 opcode 在 channel/shop/square **不可達**；⑦ **fidelity snippets 斷言**（9 個 gate
> 原站位）——注入
> SQUARE_ONLY→login 洩漏 → **FAIL** → 還原 → **PASS**；⑧ C→S 37 shop 交接＝login-issued CSPRNG
> authKey＋TTL＋ban
> 重查＋all-or-nothing；⑨ C→S 6 re-auth 同型；⑩ 預認證全速率限制（IP 滑動窗有界）；⑪ UDP relay 有界（MSG_TRUNC
> ／雙端 token／同房間／TTL
> sweep）。**0 真缺陷、src 零變更**；**新增 Phase 207 守衛**；**318 pass / 79,284 expects**；coverage 不變；
> **實機冒煙 7/7
> PASS**（ports `21990`-`21995`／metrics `22000`）；**CI**：commit `e4e7056`（7 files／+133−5）→ **CI run
> 48955210314 success**。

### 第五十七輪（2026-12-12）

> **2026-12-12 第五十七輪再確認收尾（超越上段）：** 使用者再次指示同題盤點。**新角度＝meta 級交叉核對**：①
> setTimeout 8 站全 `unref?.()`
> ＋teardown `clearTimeout`＋callback try/catch——**定時器漏洞 0**；② sessions 上下限（`BNB_MAX_CONNECTIONS`
> **2048**／per-IP **64**，socket-open 拒絕）；③ `sessionsByAuthKey` bucket 同步／懶清理；④ authTokens 雙重有界（
> `MAX_AUTH_TOKENS` **16,384**＋TTL 24h＋active-aware 淘汰；`allocateAuthKey` **CSPRNG 31-bit**）；⑤ FIFO
> dispatch 鏈無 rejection 滯留；⑥ signal handlers 冪等（`stopping` flag）；⑦ logger BigInt replacer＋circular
> 防護；
> ⑧ per-packet `.on(`＝0；⑨ metrics HTTP GET/HEAD only（405／400／404／401；`/health` 未授權最小 payload）；⑩
> `readFileCappedSync` stat-先-讀（14 站、0 每封包）；⑪ `PacketWriter.zeros()`＝測試專用（非死碼）。
> **0 新問題／0 src／0 test
> 變更**；**實機冒煙 7/7 PASS**（ports `20990`-`20995`／metrics `21000`；anon `/metrics` 401）；**CI**：
> `aff54ba` →
> 48953783415；backfill `7ccc043` → **48954079122 success**。

### #134（2026-12-12）

> **2026-12-12 現行數值覆核（`#134`，超越上段）：** 同題再驗（新角度＝**rate-limit IP tracker 表有界性／TX 回壓／setInterval
> 生命週期／wiring 內部錯誤外洩／metrics 洩資訊面／normIp IPv6 zone-id／regex ReDoS 全量 1,234 支／`==` 鬆散相等／router switch
> 重複 case／SQL schema NOCASE／env regex 雙守衛／分頁 OFFSET 界**）。① rate-limit tracker 全有界（`setBoundedIpWindow`
> 兩段式＋`MAX_IP_RATE_TRACKERS`＋TTL＋空窗 delete）；② `MAX_PENDING_TX_BYTES` 4 MiB 回壓；③ setInterval 全
> `unref()`＋`clearInterval` 配對＋try/catch——定時器漏洞 0；④ wiring 無內部錯誤外洩 S→C；⑤ metrics 僅計數器/gauge（
> `bnb_auth_tokens`＝活躍數，非值）；空 token＝刻意無驗證（loopback 預設＋非 loopback operator 啟動警告）；⑧ regex 1,234 支 **0
> 巢狀量詞**；⑨ `==` 鬆散相等 **0 處真比較**；⑩ router **235 unique case**（max=394、0 重複）；⑪ schema
> `UNIQUE COLLATE NOCASE`＋FK cascade＋21 索引；⑫ env regex＋`Number.isFinite` 雙守衛，`1e999` 被擋；⑬ **新增 Phase
> 206 守衛**（router dispatcher 完整性：無重複 case 且 ≤ 394；注入式負向控制紅→綠）；⑭ **驗證**：`tsc` **0 錯誤**；`bun test` **317
> pass / 0 fail / 79,172 expects / 4 檔**；coverage（lcov 重生）**92.91% line／96.03% function／files＝38**；src
> LOC **36,907**／test LOC 49,719→**49,757**。⑮ **實機冒煙 7/7 PASS**（ports `19990`-`19995`／metrics `20000`）
> 。⑯ 剩餘未知全為環境性／設計性，非缺失；**真變更＝0 src 檔（僅測試 +38 行）**。⑰ **CI**：commit `aff54ba`（7 files／+73−5）→ **CI run
> 48953783415 success**。

### #133（2026-12-12）

> **2026-12-12 現行數值覆核（`#133`，超越上段）：** 同題再驗（新角度＝**CSPRNG/安全隨機面／timing side-channel／locale 相依
> API／排序比較子／空 catch 分診／async FIFO dispatch 鏈／money math 整數截斷／SQL 排序白名單／TS 跳脫面／Docker 加固／秘密掃描／依賴面**）。①
> **CSPRNG 全覆蓋**：`Math.random` **0 站**（`crypto.getRandomValues`／`randomInt`／`randomUUID`／`randomBytes`
> ）。② timing side-channel：metrics Bearer `timingSafeEqual(digest)`；③ locale 相依 API／`localeCompare`／
> `toLocale*` **0 站**；④ 排序比較子全減法 0 布林回傳；⑤ 空 catch 26 站全 best-effort/close-race 標註；⑥ async FIFO
> dispatch：`.then(run,run)`＋尾端 `.catch`＋queue-depth flood 斷線——懸空鏈 0；⑦ money math 全整數截斷（tax
> `Math.floor((p*bps)/10_000)`）；⑧ SQL `marketOrderClause` switch 白名單、`json_each(?)` 單綁參數、208 `.query`
> 全參數化；⑨ router switch 0 重複 case；⑩ TS `@ts-ignore`／`as any`／`eslint-disable` **0 站**；⑪ Docker
> non-root＋read_only rootfs＋cap_drop ALL＋HEALTHCHECK TCP/UDP 雙探針；`config.example.json` 全量通過
> `parseExternalConfigJson`；deps＝iconv-lite 0.7.3；⑫ **新增 Phase 205 守衛**（14 條禁令；**負向控制 ×4** 全紅→綠）。⑬
> **驗證**：`tsc` **0 錯誤**；`bun test` **316 pass / 0 fail / 79,164 expects / 4 檔**；coverage（lcov 重生）
> **92.91% line／96.03% function／files＝38**；src LOC **36,907**／test LOC 49,666→**49,719**。⑭ **實機冒煙 7/7
> PASS**（ports `19980`-`19985`／metrics `19991`）。⑮ 剩餘未知全為環境性／設計性，非缺失；**真變更＝測試 1 檔（+53 行）；src 未動**。⑯
> **CI**（commit a3391cb；run 48952426515）success。

### #132（2026-12-12）

> **2026-12-12 現行數值覆核（`#132`，超越上段）：**
> 同題再驗（新角度＝**位移運算／除法除數有界性／`||` 數字 fallback 誤判面／`Math.hypot`·`pow`·
> `**`／晦澀語言特性／全域解析器紀律**）。① **1 項一致性偏差已修**：`util/net.ts:29-30` 裸 `parseInt` → `Number.parseInt(…, 16)`
> （radix／行為不變）。② 位移 165 站全安全（`<<24`/`<<16` `>>> 0` guard）；**除零 0**（除數全有界或 prechecked 非零）；`||` 數字
> fallback 12 站逐一判讀全為「0 非有效值 → fallback 1」刻意設計；`Math.round` 全非負或飽和夾齊；`Math.hypot`／`**`／
> `structuredClone`／`for...in`／`console.assert`／`debugger` 全 0 站；logger text 剝 C0/DEL＋json NDJSON
> 轉義（log injection 面 0）；動態鍵寫入無原型污染（`String(number)`／數字模板鍵）。③ **新增 Phase 204 守衛**（高風險語言特性＆全域解析器禁令：
> global parseInt／parseFloat／isFinite／isNaN／`Number.parseInt` 無 radix／eval／new
> Function／structuredClone／for...in／debugger／console.assert／throw 字面量；**負向控制 ×4** 全紅→綠）。④ **驗證**：`tsc`
> **0 錯誤**；`bun test` **315 pass / 0 fail / 79,125 expects / 4 檔**；coverage（lcov 重生）**92.91%
> line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC
> 49,610→**49,666**（e2e **46,687**）。⑤ **實機冒煙 7/7 PASS**（ports `19960`-`19965`／metrics `19971`）。⑥
> 剩餘未知全為環境性／設計性，非缺失；**真變更＝src net.ts ×2（符號替換）＋測試 1 檔（+56 行）**。⑦ **CI**（commit 7d21c9e（run 48950398291）
> ＋ 96c198e（48950616920）＋ 814c15e（48950767396）＋ 55d66db（48951073077）＋ e706087（48951200250）＋
> a3391cb（48952426515）全 success。⑧ **收尾複核（續，2026-12-12）**：「帶入待察」2 項結案（`catalogs.ts:1206` RegExp
> 逃逸全覆蓋＋無量詞分支＝ReDoS 面 0；`packSubformats.ts:2365` `1 << col` col<bitsW≤16 安全；legacy FFT 解析期 glyphHeight
> 1..32＋body 不溢位 EOF）；allocation 尺寸界全有界（framing 256 KiB／131,070 B；UDP datagram 上界；`PacketReader.check`
> underflow RangeError）；0 無界遞迴（walk／dfsCycle 環偵測＋depth/items 雙上界）；sync I/O 僅啟動/CLI/工具路徑；SQL 208
> `.query` 全參數化（2 站插值皆識別字白名單）；704 個 export 跨 src+tests 全有引用；Phase `100..204` 連續（max 204；161/162 從未指派）；
> e2e TODO/skip/only **0 標記**；lcov 覆蓋 38/39（缺 `src/index.ts` 入口 side-effect，由冒煙驗證）——**0 真缺陷、0 檔案變更**。

### #131（2026-12-12）

> **2026-12-12 現行數值覆核（`#131`，超越上段）：**
> 同題再驗（新角度＝**locale 相依 API／時間偏移字面／cp950 編碼失敗型態／SQL
> 起始關鍵字插值節律／BigInt 金額界**）。①
> `toLocaleLowerCase`／`toLocaleUpperCase`／`localeCompare`／`.normalize(` 全
> src **0** 站；`TW_TZ_OFFSET_MS` 固定 `+8h`（台灣無 DST）；`toLowerCase()` 108 站全 Unicode-aware。② cp950 不可編碼→
> `0x3F`（iconv-lite 孤立代理／非 BMP／`U+FFFF` 實測皆 `3F`）。③ **SQL 起始關鍵字模板插值僅 2 站**（
> `PRAGMA busy_timeout = ${busyTimeoutMs}` ← `clampOverrideInt` 界 `100..60_000`；
> `PRAGMA table_info(${table})` ← `/^[A-Za-z_][A-Za-z0-9_]*$/`＋RangeError）。④ `as any`／`@ts-ignore`
> ／TODO／`eval(`／`new Function`／global `isFinite`／`parseFloat`／無 radix `parseInt`／空 catch／ReDoS 巢狀量詞
> **0 站**；`JSON.parse` 2 站皆 try/catch；`new RegExp` 僅 chat filter 單次預編譯。⑤ markets 金額界全安全（BigInt payout
> ≤ MAX_U32；稅額乘積 ≤ 2.15e13 < 2^53）。⑥ **新增 Phase 203 守衛**（SQL 起始關鍵字語句模板插值機械禁令：2 個 allow-list 站點＋識別子
> regex 存在性斷言；**負向控制 ×1** 全紅→綠）。⑦ **驗證**：`tsc` **0 錯誤**；`bun test`
> **314 pass / 0 fail / 79,105
> expects / 4 檔**；coverage（lcov 重生）**92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
> ／files＝38**；src LOC **36,907**（不變）／test LOC 49,574→**49,610**（e2e **46,687**）。⑧ **實機冒煙 7/7
> PASS**（ports `19940`-`19945`／metrics `19951`）。⑨ 剩餘未知全為環境性／設計性，非缺失；**真變更＝測試 1 檔（+36 行）**。⑩
> **CI run
> `48947743510`（commit `0992f90`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。

### #130（2026-12-12）

> **2026-12-12 現行數值覆核（`#130`，超越上段）：**
> 同題再驗（新角度＝**env→config 載入閉環／wire 分配界／TX 回壓／`.replace`·`RegExp`
> 掃描＋env-key 文件閉環**）。① `parseIntEnv`/`parseFloatEnv` 嚴格 regex＋isFinite；`clampOverrideInt` 全
> `Number.isFinite`。② externalConfig JSON loader：4 MiB cap＋`isRecord`＋`assertAllowedKeys` 逐 section
> 白名單＋typed readers——**prototype pollution 面 0**。③ PacketWriter 位運算全 clamp；`new Uint8Array` 全有界；TX
> `MAX_PENDING_TX_BYTES` 4 MiB 回壓；dispatch 256 上限。④ `.replace` 97 站全 literal 替換（`$` 注入面 0）；
> `new RegExp` 僅 chat filter 單次預編譯。⑤ framing.ts 全讀（RX 262,144／Mode-3 ≤0x1fffe／CRC-8）。⑥ **env-key
> 文件閉環**：src 55 個 `BNB_*` 全文件化。⑦ **新增 Phase 202 守衛**（src 全 `BNB_*` ⊆ docs corpus；**負向控制 ×1 全紅→綠**）。⑧
> **驗證**：`tsc` **0 錯誤**；`bun test` **313 pass / 0 fail / 79,097 expects / 4 檔**；coverage（lcov 重生）
> **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC
> **49,527→49,574**（e2e **46,687**）。⑨ **實機冒煙 7/7 PASS**（ports `19930`-`19935`／metrics `19941`）。⑩
> 剩餘未知全為環境性／設計性，非缺失；**真變更＝測試 1 檔（+47 行）**。⑪ **CI `48946191585`（commit `b6e1556`）success**。

### #129（2026-12-12）

> **2026-12-12 現行數值覆核（`#129`，超越上段）：**
> 同題再驗（新角度＝**exp→S→C 結算鏈／settlement 全鏈／道具與過期鏈＋死碼衛士機械閉環**）。①
> `applyMatchReward`／`addCharacterExp`：exp/lucci/points/kills/wins/losses/draws `MIN(MAX_U32,…)` 飽和、
> level 不降級、`leveledUp`——**非未實作**。② settlement 單一 transaction、`Math.min(0xffffffff, …)`、
> `isSoloSuicide` 歸零、couple ring 單調；leveledUp 隨 **S→C 151** 攜帶（`w.bool(s.leveledUp)`）。③ 道具/過
> 期鏈：
> `writeSlotAccessory`／`writeSlotAppearanceCompact` sliced；`handleExtendItem` oleDate ~100yr cap；
> expire・prune 全接線（`pruneExpiredInventoryDetailed`／`pruneExpiredGifts`／`pruneStaleQmarkDaily`
> ／server.ts maintenance timer）。④ **config 全 throw・clamp**＋**port 碰撞 loadConfig fail-fast**（
> `assertNoPortCollisions`／`hostsOverlap`）。⑤ **機械掃描 0**：decodeURIComponent／substr／Date.parse
> ／isFinite／
> `as number`／allocUnsafe／eval／new Function／Promise.all（2 元）／src Math.random——皆 0。⑥ **新增 Phase 201
> 守衛**（process.exit／console.*／Bun.listen·udpSocket·serve allow-list；**負向控制 ×3 全紅→綠**）。⑦ **驗證**：
> `tsc`
> **0 錯誤**；`bun test` **312 pass / 0 fail / 79,094 expects / 4 檔**；coverage（lcov 重生）**92.92%
> line（23,329/25,107）／96.10% function（1,331/1,385）／files＝38**；src LOC **36,907**／test LOC
> **49,479→49,527**（e2e **46,687**）。⑧ **實機冒煙 7/7 PASS**（ports `19920`-`19925`／metrics `19931`）。⑨
> 剩餘未知全為環境性／設計性，非缺失；**真變更＝測試 1 檔（+48 行）**。⑩ **CI `48941017973`（commit `db49bc8`）success**。

### #128（2026-12-12）

> **2026-12-12 現行數值覆核（`#128`，超越上段）：** 同題再驗（第五十輪；
> 新角度＝**解壓輸出上限（zip-bomb 面）機械閉環／argon2id 密碼雜湊全鏈／metrics
> HTTP 安全面／`/ban`・`/kick` 線上 session 驅逐／framing 界／`cleanupSession` 全路徑完整性**）。① **解壓界全綠**：4 個
> `inflateSync` 全帶 `maxOutputLength`；streaming `createInflateRaw` 僅 `packArchive.ts`（central directory
> 預檢 `uncompressedSize ≤ MAX_ASSET_FILE_BYTES`＋`chunkEnd > meta.uncompressedSize` 中Abort）——**解壓炸彈面
> 0**。② **argon2id**：dummy-hash 時序均衡；先雜湊後 transaction——**帳號列舉時序通道 0**。③ **metrics HTTP**：`no-store`＋
> `nosniff`／405／401／最小匿名 `/health`。④ **`/ban`・`/kick`**：`disconnectAccountSessions` 刪 `authTokens`
> ＋close 線上 session——即時生效。⑤ **framing**：`MAX_RX_PACKET_LEN=0x1fffe`／`MAX_RX_BUFFER_BYTES=262,144`。⑥ **
> `cleanupSession`**：`removeSession` 短路＋proposal/invite/pkChallenge 清理＋room/square leave——**全路徑無洩漏**。⑦
> **新增 Phase 200 守衛**（`tests/protocol_inventory.test.ts` +42 行；負向控制 ×2 全紅→綠）。⑧ **驗證**：`tsc` **0 錯誤**；
> `bun test` **311 pass / 0 fail / 79,079 expects / 4 檔**；coverage（lcov 重生）**92.91%
> line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC
> **49,437→49,479**（e2e **46,687**）。⑨ **實機冒煙 7/7 PASS**（ports `19900`-`19904`／metrics `19911`）。⑩
> 剩餘未知全為環境性／設計性，非缺失；**真變更＝測試 1 檔（+42 行）**。⑪
> **CI `48938634399`（commit `1af27da`）success**（push 後回填）。

### #127（2026-12-12）

> **2026-12-12 現行數值覆核（`#127`，超越上段）：** 同題再驗（第四十九輪；新角度＝**金流/道具原子性（gacha／market／gift／coupon／trade 全
> transaction）／gacha CSPRNG／`ORDER BY ${orderBy}` 閉環／`LIKE` ESCAPE／logger 掃描／channel config 交叉驗證**）。①
> **金流/道具原子性**：`createMarketListing`／`buyMarketListing`（CAS 更新＋`WHERE status = 0`）／`claimGift`（
> `WHERE claimed = 0`）／coupon `redeemCoupon`（transaction 內 `MIN(?, used_count+1)`）／trade
> settle（先刪後堆疊＋容量 throw 回滾）——**原子性 0 缺口**。② **gacha RNG**：`randomInt`（CSPRNG）＋pool 界（≤256 項／權重 ≤1e6／總
> ≤2^48−1）。③ **`ORDER BY ${orderBy}`** 6 站皆 `marketOrderClause`（switch 純字面量）；④ **`LIKE ?` 2 站
> `ESCAPE '\'`**。⑤ **logger 無 payload・憑證**；⑥ **channel config**：id 唯一、`maxLevel ≥ minLevel`、economy
> 交叉驗證。⑦ **新增 Phase 199 守衛**（`tests/protocol_inventory.test.ts` +47 行；負向控制 ×3 全紅→綠）。⑧ **驗證**：`tsc` **0
> 錯誤**；`bun test` **310 pass / 0 fail / 79,071 expects / 4 檔**；coverage（lcov 重生）**92.91%
> line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC
> **49,390→49,437**（e2e **46,687**）。⑨ **實機冒煙 7/7 PASS**（ports `19800`-`19804`／metrics `19811`）。⑩
> 剩餘未知全為環境性／設計性，非缺失；**真變更＝測試 1 檔（+47 行）**。⑪ **CI `48936990601`（commit `1a0d264`）success**（push 後回填）。

### #126（2026-12-12）

> **2026-12-12 現行數值覆核（`#126`，超越上段）：** 同題再驗（第四十八輪；新角度＝**CP950 byte-length／iconv decode 安全／metrics
> timing-safe 比較／`Math.random` 0 命中／45 處 `.all()` 全有界／prune* 全接線／聊天過濾逸脫／GM fresh `is_gm` 重查／ban
> 服務入口重查／ZIP・pack 解壓界／session dispatch FIFO／normIp IPv4-mapped／`as any`＝0／handler 接線 184/184 機械閉環**）。①
> **CP950**：`str()` u16 前綴＝編碼位元組長度（CJK 封包正確）；iconv-lite decode 不拋擲；`truncateCp950` 不切 surrogate。②
> **metrics token**：SHA-256＋`timingSafeEqual`（`server.ts:402-416`）；匿名 `/metrics` 401 實機重驗。③ **
> `Math.random` 0**；`as any`／`: any`＝**0**。④ **45 處 `.all()` 全有界**；`pruneExpiredInventoryDetailed` 無界
> DISTINCT＝刪除前判讀、隨 DELETE 縮減，by design。⑤ **prune* 全接線**（maintenance timer／adminCli operator）。⑥
> **聊天過濾**：`compileChatFilter` 逸脫＋32 KiB／terms 上限；`[\x00-\x1f\x7f]` 剝離 72 站。⑦ **GM**：
> `freshAcc.is_gm===1` 重查（`enableOpenGmCommands` 預設 false）；⑧ **ban**：login／secondary／channel/shop 入口
> `ban_until > now` 拒絕。⑨ **ZIP/pack 解壓界**（先界後配）；⑩ **session dispatch**：`MAX_DISPATCH_QUEUE_DEPTH=256`、
> FIFO `.then(run,run)`＋`.catch(()=>undefined)`、interval 同步＋try/catch、sync helper 同步無浮動 promise。⑪
> **normIp**：IPv4-mapped 統一展開。⑫ **handler 接線 184/184**——新增 **Phase 198 守衛**（
> `tests/protocol_inventory.test.ts` +28 行；router 呼叫改寫負向控制 → FAIL → 還原 → PASS）。⑬ **驗證**：`tsc` **0
> 錯誤**；`bun test` **309 pass / 0 fail / 79,058 expects / 4 檔**；coverage（lcov 重生）**92.91%
> line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC
> **49,362→49,390**（e2e **46,687**）。⑭ **實機冒煙 7/7 PASS**（ports `19700`-`19704`／metrics `19711`）。⑮
> 剩餘未知全為環境性／設計性，非缺失；**真變更＝測試 1 檔（+28 行）**。⑯ **CI `48934818305`（commit `513f966`）success**（push 後回填）。

### #125（2026-12-12）

> **2026-12-12 現行數值覆核（`#125`，超越上段）：** 同題再驗（第四十七輪；新角度＝**SQL 模板插值／PRAGMA 界／bun:sqlite `.get()` null
> 語義實測／timers／EventEmitter／JSON.parse／CSPRNG authKey／inventory・coupon 交易飽和／payload MAX_RX 預夾＋非字面量 S→C
> opcode 機器守衛（Phase 197）**）。① **SQL 0 注入面**：全庫模板插值僅 3 站且全受控——`database.ts:332`（`hasColumn()` 內建
> `^[A-Za-z_][A-Za-z0-9_]*$` 白名單，呼叫點全硬編碼字面量）／`adminCli.ts:1470`（同式白名單＋硬編碼字面量）／`database.ts:293`
> `PRAGMA busy_timeout = ${busyTimeoutMs}`（`clampInt` 夾取）。② **bun:sqlite `.get()` 實測（2026-12-12 現場驗證）
> **：零列回傳 `null`（非 `undefined`）；`MAX(col)` 空集回 `{"m":null}`；27 處 `=== null` 皆自家 `| null` 型／SQL NULL
> 目標（`login.ts:263`、`database.ts:2559` 等）——**0 null/undefined 錯配**。③ **timers 0 洩漏**：`server.ts` 3
> interval＋drain timer 皆 `.unref()`＋`stopAll()` 清理（L328-330）；`udp.ts` probe sweeper／relay cleanup
> `.unref()`＋`close()` 清；`square.ts:481` fuseTimer 入 `squareBombTimers` 且 `clearAllTimers()` 清（
> `world.ts:760-761`）；`enqueueDispatch` 256 深上限＋FIFO 保序＋`.catch(()=>undefined)`。④ **JSON.parse 2 站全
> try/catch**（`externalConfig.ts:731` 轉帶上下文 Error；`smokeProbe.ts:299` → `/health` 回 `ok:false`）；⑤
> **authKey CSPRNG**（`world.ts:688` `crypto.getRandomValues`、排除 0、64 次重試＋跨 `authTokens`／active
> sessions 唯一性檢查）。⑥ **inventory／coupon 交易飽和**：`consumeInventoryQuantity`（`database.ts:1130`
> transaction 內 `Math.min` 扣減、歸零即 DELETE）；coupon `redeemCoupon`（L1421-1474）transaction 內過期／
> `used_count >= max_uses`／去重檢查後 `UPDATE … used_count = MIN(?, used_count + 1)`。⑦ **payload MAX_RX
> 預夾**：memo list（`social.ts:234`）／guild requests（`social.ts:1360`）／inventory sync（`login.ts:1343`
> `perPlayerBudget`）／Square snapshot（`square.ts:250/258/268/310`）先估位元組、超標即停；`session.send()`（
> `session.ts:169`）`catch`→drop 為 net 層最終 backstop（刻意無 logger 依賴解耦）。⑧ **新增 Phase 197 守衛**（
> `tests/protocol_inventory.test.ts` +59 行）：非字面量 S→C opcode 發射面 4 類（login `syncTable` union
> `192|2|1|51`／social `handleGuildMembers` union `301|302`／square `sendDominoError` union `344|345`／
> `buildSquarePlayerPacket` 單點 330）⊆ `packets/05..07` 已文件 opcode；**負向控制**：union 注入未文件 opcode `77` →
> Phase 197 **FAIL**（line 527）→ `git checkout -- login.ts` 還原 → **PASS**（非 vacuous）。⑨ **驗證**：`tsc` **0
> 錯誤**；`bun test` **308 pass / 0 fail / 79,054 expects / 4 檔**；coverage（lcov 重生）**92.91%
> line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**（純測試變更不變）；src LOC **36,907**／test LOC
> **49,303→49,362**（e2e **46,687**）。⑩ **實機冒煙 7/7 PASS**（ports `19600`-`19604`／metrics `19611`）。⑪
> 剩餘未知全為環境性／設計性，非缺失；**真變更＝測試 1 檔（+59 行），零 src／零協定／零行為變更**。⑫ **CI `48933166512`（commit `f384c1e`）
> success**（push 後回填）。

### #124（2026-12-12）

> **2026-12-12 現行數值覆核（`#124`，超越上段）：** 同題再驗（第四十六輪；新角度＝全庫時間戳/算術 `u8/u16/u32`
> 具位稽核＋
> `buildMapDestructibleGrid` 像素分配界核查＋死狀態 `squareGlobalState` 消除＋C→S 文件↔router 機械對帳＋env
> 鍵消費點全量反查＋解析器／敏感面掃描）。① **1 項真缺失（已修）**：`WorldState.squareGlobalState`（初始 `0`、
> 全庫零 writer；`git log -S` 僅
> `ca2ce29` 初始重寫；零 test／文件引用）— S→C 327 `(world.squareGlobalState || Date.now()) >>> 0` 恆取 `Date.now()`
> ；已刪除欄位並改 `p327.u32(Date.now() >>> 0)`（u32 於 2106 包裝），**行為不變**（與 `#120` `syncObjects` 移除同類死狀態殘留）。②
> **時間戳型 u-call 具位稽核（0 缺陷）**：全庫約 1,658 個 u-call（grep 1,640 行／python multiline 1,658 呼叫／非字面量 1,280 處）；
> 時間戳僅 2 站（`common.ts:596` S→C 18、`square.ts:204` S→C 327，皆 `Date.now() >>> 0`；`.u64(` 0）；u32 至 2106
> 截斷——安全；日期 u16 3 站 `getUTCMonth()+1` 安全；`market.ts` `-21/-32 & 0xffff` 刻意無號包裝。③ **
> `buildMapDestructibleGrid` 分配界（疑慮解消）**：`parseMapHeader`（`packArchive.ts:610`）夾
> `width/height ∈ 1..256` → grid 分配 ≤ 65,536 B；`parseMapBinary` 截斷預檢並存——**非缺失**；
> `MAX_MAP_RENDER_PIXELS`／`MAX_SCALED_PIXELS` 預算不變。④ **`game.ts:101` sudden-death**（
> `Math.max(30, timeLimitSec - 60)`→u32；`matchTimeLimitSec` clamp 30..3600）／**`structs.ts:423/429`
> rank u8**（呼叫點僅 `1|2`；`?? i + 1` ≤ 8）／**`shop.ts:1588` param_a u32**（INSERT 硬編 1、無 UPDATE）／**
> `common.ts:596`**／**`square.ts:204`**——全數安全，非缺陷。⑤ **C→S 文件↔router 235/235 機械對帳**（router `case \d+:`
> ＝ 235 唯一、單 switch、default 僅 debug；`03` `### ` 121 ＋ `04` `| ` 114 ＝ 235；`routed − doc = ∅`、
> `doc − routed = ∅`；`CS 119` 未使用／`case 119:` return 一致）。⑥ **env 鍵消費點全量反查 0 死鍵**（14 個僅 config.ts 之
> token 皆經 externalConfig/economy 鏡像流入消費，消費點 5..13 處不等；`squareNextDominoId/ItemSeq/BombId` 皆 live）。⑦
> **解析器／敏感面掃描 0 命中**（敏感 logger／無 radix parseInt／裸 isFinite／死分支／鬆散比較皆 0；
> `bun audit` 28 packages 0 漏洞；
> `.only/.skip` 0；可疑追蹤檔 0；`git fsck --full` exit 0）。⑧ **DB 飽和加法再確認**（`adjustCash` L678／`adjustLucci`
> L790；`characters.points` L843-858／`couples.points` L1650-1665，皆 `MIN(?, MAX(0, x + ?))` 飽和）。⑨
> **驗證**：`tsc` **0 錯誤**；`bun test` **307 pass / 0 fail / 79,018 expects / 4 檔**；
> `--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
> ／files＝38**；src LOC **36,908→36,907**（−1）／test LOC **49,303**（e2e **46,687**）。⑩ **實機冒煙 7/7
> PASS**（全新臨時實例 ports `19500`-`19504`／metrics `19511`）：UDP `030002b3`、4×TCP ver=34、anon `/metrics`
> **401**、Bearer prom 恰 **43** `# TYPE`、`/health` 36/91 B、SIGTERM 乾淨停機、臨時 DB 已刪；fresh DB
> `integrity_check=ok`／`fk_check` 空／`schema_version=3`／**21** `idx_*`／19 表。⑪
> 剩餘未知全為環境性／設計性，非缺失；**真變更＝2
> 檔 2 處**（死欄位刪除＋S→C 327 構造行），零行為變更。⑫ **CI `48930868718`（commit `1bde4ce`）success**。

### #123（2026-12-12）

> **2026-12-12 現行數值覆核（`#123`，超越上段）：** 同題再驗（第四十五輪；
> 新角度＝**created_at 時間戳單位一致性＋伺服器關閉流程完整性＋
> `PacketWriter.str()` >0x7fff 裁決＋覆蓋率最低檔風險判讀＋CI/Docker 最小權限複核**）。① **時間戳單位一致性（0 缺陷）**：schema.sql 全部
> `created_at`／`expires_at`／`expire_at` 皆 `INTEGER NOT NULL`，無 SQLite 時間預設值（`strftime`／`unixepoch` **0
> 命中**）；src 全部 INSERT 皆 `Date.now()` 毫秒；清理 cutoff（`pruneOldReports`／`pruneOldReadMemos`）與 `twDay`
> 推導同一毫秒基礎；`formatDateStr`／`formatDateTimeTw`（`ms + TW_TZ_OFFSET_MS`＋UTC getters）正確——**無秒/毫秒混用**。②
> **伺服器關閉流程完整性（0 缺陷）**：`stopAll()` 清 `gracefulDrainTimer`／3 個 interval／逐 session close＋
> `cleanupSession`（逐 session try/catch 隔離）＋ `world.clearAllTimers()` ＋ TCP listeners ＋ UDP probe/relay
> `close()`（各自清 timer）＋ `db.close()`（PASSIVE WAL checkpoint）；`gracefulStop` `draining=true`（新 accept
> 拒絕＋`tcpConnectionsRejected`）＋ notice 廣播＋unref'd `drainMs` clamp 0–5,000／無 session 立即 stop；
> SIGTERM/SIGINT/uncaughtException/unhandledRejection 四 handler——全鏈無洩漏 timer。③ **`PacketWriter.str()`
> >0x7fff 靜默空字串＝刻意行為**（`u16(0)` 使封包結構有效；`tests/e2e_server.test.ts` Phase 163 釘死：
> `custom_title = "稱".repeat(16384)`＝32,768 B → Square snapshot title `""`）——本輪不改行為，新增說明註解（`encStr()`
> 同）。④ **覆蓋率最低檔風險判讀（lcov 實測）**：adminCli.ts **69.73% line（1,182/1,695）**／makeMultisvr.ts
> **73.72%（101/137）**／smokeProbe.ts **84.47%（310/367）**／packArchive.ts **84.80%（904/1,066）**／server.ts
> **85.66%（442/516）**／framing.ts **88.03%（206/234）**——全為 authentic-assets 開發工具與防禦 catch 臂；生產邏輯無缺口；CI
> 無覆蓋率門檻；不寫 vacuous 測試。⑤ **CI/Docker 最小權限複核**：新增 `actions/checkout` **`persist-credentials: false`**；
> Docker non-root `bun`／`read_only`／`cap_drop: ALL`／`no-new-privileges`／`pids_limit=256`／
> `mem_limit=512m`／tmpfs `noexec,nosuid`／`.dockerignore` 皆已達標；env parity **52=52**；
> `check-config config.example.json` **Config OK**（fxAssets **12/12**）。⑥ **驗證**：`tsc --noEmit` **0
> 錯誤**；`bun test` **307 pass / 0 fail / 79,018 expects / 4 檔**；coverage 不變（**92.91%
> line（23,325/25,104）／96.03% function（1,330/1,385）／files＝38**）；src LOC **36,908**（39 檔；`+7`＝
> `packet.ts` 說明註解）／test LOC **49,303**（e2e **46,687**）。⑦ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19410-19415`
> ／metrics `19421`）：UDP `030002b3`、4×TCP ver=34、`ssdSync=[192,2,1,51]`、anon `/metrics` **401**、Bearer
> **200**（1,335 B）、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer `/health` **91 B**；
> SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／`schema_meta schema_version=3`
> ／**21** `idx_*`。⑧ 剩餘未知全為環境性／設計性，非缺失；真變更＝2 檔（`packet.ts`＋`ci.yml`）。⑨ **CI `48926526179`（commit
> `4444301`）success**（`build-and-test` 全綠；push 後回填）。

### #122（2026-12-12）

> **2026-12-12 現行數值覆核（`#122`，超越上段）：** 同題再驗（第四十四輪；
> 新角度＝**客戶端 CCtrlEdit/CCtrlMultiEdit
> 欄位寬度證據閉環＋入站封包有界性終局裁決＋SQL 全量重比對**；Phase 196（`7c19ee7`）一併補登；**零 src／零 test 變更**）。① **兩個 vftable slot
> 全讀出**：`CCtrlEditORG` VA `0x008296DC`／`CCtrlMultiEditIME` VA `0x00829C58`（RVA `0x4296DC`／`0x429C58`），
> 各 8 slot 皆 CObject/CWnd/CCtrlWnd 基底虛擬＋IME `HIMC` 存取器——**無 maxLen 虛擬**；客戶端字數上限僅由提交虛擬依 `sub_46E5DC`
> （內層物件 vftable offset `204`）長度比較強制（對話框專屬）。② **表單守衛窮舉**：角色建立／改名系＋房間資訊修改系（`CCreateDlg sub_48A5CB`／Renew
> `sub_48AAA5`／Npc `sub_48E6E9`／Ladder `sub_4906AE`／Mission `sub_49189B`／Simple `sub_496C2F`；
> `CModifyRoomInfoDlg sub_4A0656`＝房間標題 edit `this+823`＝byte 3292；`CSimpleModifyRoomInfoDlg sub_4A1E4C`
> ）全 **≥1 ≤22**；副欄 **≥0 ≤8**；NexonClub（`sub_477821`）／NexonPass（`sub_4A825C`）**≥4 ≤20**；
> 伺服器寬鬆超集（24/128/40）**維持**。③ **stack 描述子族**：`CCoupleProposeDlg::sub_641358`（`@00641358`）`v2[61]=40`／
> `v2[62]=120`——propose 訊息上限 ≈120，與伺服器 `handleCouplePropose` `slice(0,120)` 一致；`CShopUserTitleDlg`
> `v14[61]=[62]=14`；`CMyInfoWnd` else `[61]=30`／`[62]=90`（語義未解，不得引用）；`[62]` 全域未解（不影響已裁決項）。④
> **BBS／公告
> client↔server 對等（維持）**：客戶端 `sub_5B62E8` body **≥4**／`sub_5B8F9E` 標題 **≥1**・內文 **≥1**＋curse
> `sub_64F450`；伺服器 `handleGuildBoardAction` body≥1、title/body 至少一非空、curse 以 `world.filterChat`
> **遮罩而非拒絕**——刻意設計差異，真上限 72／40／200 已於 `7c19ee7` 對齊，**拒絕式對等不實作**。⑤ **入站字串終局裁決**：**222 處 `r.str()`
> 全數有界**（`u16` 長度前綴 ≤65,535 B＋`MAX_RX_BUFFER_BYTES=262,144`（`framing.ts:34`）／
> `MAX_RX_PACKET_LEN=131,070`（`framing.ts:33`）超限 `FramingError` 斷線＋`PacketReader.str()` 逐段 `check()`）
> ——無無界配置路徑，例外上界者（lobby 155／219、common 241／286／606–607、login ~20 處、room 268／271 等）為語意放行；title/password
> 隨後皆 `slice(0, MAX_ROOM_TITLE_LEN/MAX_ROOM_PASSWORD_LEN)`＋backstop 再夾。⑥ **SQL 全量重比對**：src 全部
> `INSERT INTO`／`UPDATE` **70 條** vs `schema.sql` **0 違例**。⑦ **驗證**：`tsc --noEmit` **0 錯誤**；`bun test`
> **307 pass / 0 fail / 79,018 expects / 4 檔**；coverage（lcov 重算）**92.91% line（23,325/25,104）／96.03%
> function（1,330/1,385）／files＝38** 不變；src LOC **36,901**（39 檔；`+21`＝`util/text.ts` Phase 196 裁決常數）
> ／test LOC **49,303**（e2e **46,687**）；`7c19ee7` commit message 內 `78,018` 為誤植（實測 **79,018**）。⑧ **實機冒煙
> 7/7 PASS**（全新臨時實例 ports `19310-19315`／metrics `19321`）：UDP `030002b3`、4×TCP ver=34、anon `/metrics`
> **401**、Bearer **200**（1,335 B）、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer
> `/health`（含 4 營運欄位）；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／
> `schema_version=3`／**21** `idx_*`。⑨ 剩餘未知全為環境性／設計性，非缺失。⑩ **CI `48922913741`（commit `b1245e9`）
> success**（`build-and-test` 全綠）。

### #121（2026-12-12）

> **2026-12-12 現行數值覆核（`#121`，超越上段）：** 第四十三輪同題再驗（新角度＝**FK-cascade 覆蓋面與 legacy reports 相容性**）。① **真缺失 2
> 項已修**：`guild_requests.char_id`／`coupon_redemptions.account_id`（皆為 PK 非左端：`PK(guild_id, char_id)`／
> `PK(code, account_id)`）先前無任何 leftmost `idx_*`，`foreign_keys=ON` 下父表（`deleteAccount` 路徑）級聯刪除退化為全表掃描——
> `schema.sql` 新增 `idx_guild_requests_char_id`／`idx_coupon_redemptions_account_id`（file-level
> `CREATE INDEX` 17→**19**）；`reports.reporter_id` 同類缺口（per-reporter COUNT／最近檢舉限流亦全掃）——但最舊支援之 legacy
> `reports`（Phase-0 形狀：`reporter_char_id`／`target_name`／`reason`／`created_at`）無此欄，且 `schema.sql` 先於欄位
> migration 執行，故 `idx_reports_reporter_id` 建於 `runMigrations()` 並以
> `hasColumn("reports","reporter_id")` 防護（fresh/current DB 每次啟動皆建；legacy 舊表正確跳過——實測 20 個 `idx_*`、無錯誤、
> `schema_version=3`）。② **新增 Phase 195 守衛**（`tests/protocol_inventory.test.ts`）：解析全部 `CREATE TABLE`／
> `CREATE INDEX`／table-level PK／`UNIQUE` 與 inline 單欄 PK/UNIQUE shorthand（如 `qmark_daily.char_id`），斷言每個
> `ON DELETE CASCADE` FK 欄皆為某 index/PK/UNIQUE 左端——暫刪 3 索引之負向控制復現 Phase 192＋195 紅、還原綠，非空斷言。③ **連帶修正**：
> e2e 兩處 `idx_%` 計數斷言 18→21（fresh＝19 file-level＋2 runtime；兩處 reports 皆為 fresh 形狀）；protocol_inventory
> Phase 192 file-level 計數 17→19 及註解改寫；本段下方實作狀態 SQLite 口徑同步（17→19 檔案級／18→21 執行期）。④ **驗證**：
> `tsc --noEmit` **0 錯誤**；`bun test` **306 pass / 0 fail / 78,953 expects / 4 檔**（連續 3 次全綠；另一次全量重跑出現 1
> flaky fail（重型 e2e 時序敏感，§H 已記錄同類現象），其後重跑全綠）；coverage（lcov 重生）**92.91% line（23,325/25,104）／96.03%
> function（1,330/1,385）／files＝38**；src LOC **36,880**（39 檔）／test LOC **49,229**（e2e 46,613）。⑤ **實機冒煙
> 7/7 PASS**（全新臨時實例 ports `18900-18905`／metrics `18911`，`BNB_METRICS_TOKEN` 配置下；anon `/metrics`
> **401**、Bearer **200**（prom 1336 B）、prom 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer `/health`
> **91 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪、DB `0600`／`integrity_check=ok`／`fk_check` 空／`schema_version=3`、
> 19 表（含 sqlite_sequence）、fresh DB **21** `idx_*`；另實測最舊 `reports` 形狀 legacy DB → 20 `idx_*`、
> `idx_reports_reporter_id` 正確跳過）。⑥ 剩餘未知全為環境性／設計性，非缺失。⑦ **CI `48914221799`（`3efb6ff`）success**。

### #120（2026-12-12）

> **2026-12-12 現行數值覆核（`#120`，超越上段）：**
> 第四十二輪同題再驗（新角度＝**交叉驗證所有面向＋硬編碼逐一歸類**）。① **4 項真缺失已修**：死狀態
> `room.syncObjects`／`NetSyncObject` 整體移除（全庫零 writer；sync objects 為 client P2P UDP opcode 4，TW v34
> `CNetSyncMan`（`sub_5FD97C`／`sub_5FCBA1`），伺服器僅轉售 `C→S 138 → S→C 180`，對照 `CA.exe.c` 確認）／
> `adminCli send-memo` 內文靜默截斷 200→**300**（`MAX_MEMO_BODY_LEN`）／房間標題 backstop 60→**40**（
> `MAX_ROOM_TITLE_LEN`）／房間密碼 backstop 24→**16**（`MAX_ROOM_PASSWORD_LEN`）。② **新增
> `server/src/util/text.ts`**：8 個共用上限常數（200/300/32/24/240/128/40/16），約 36 處 inline 字面值歸名。③
> **機械交叉驗證全綠**：SQL↔schema（INSERT/UPDATE/SELECT，含 9 欄 migrations ADD COLUMN）0 違例（4 處 JOIN
> alias 假陽性核對）；
> catalogs 審計 19/19、starter ⊆ 0 缺、packages 0 缺/0 自參照；Admin CLI HELP 44＝arity 43＋send-mem
> o（variadic）；
> `Math.random`／`eval`／憑證＝0；`process.env` 僅 config/tools；race checkpoint 未實作裁定設計性。④
> **實機冒煙 7/7
> PASS**（ports `18780-18790`／metrics `18811`；anon `/metrics` **401**、Bearer **200**（1,335 B）、prom
> **43** `# TYPE`、anon `/health` **36 B**、Bearer **91 B**；SIGTERM 乾淨停機、臨時 DB 已刪、DB `0600`）。⑤ **驗證**：
> `tsc` **0 錯誤**；測試 **305 pass / 0 fail / 78,949 expects / 4 檔**；coverage（lcov 重生）**92.91%
> line（23,323/25,102）／96.03% function（1,330/1,385）／files＝38**（text.ts 100/100）；src LOC
> **36,874**／39
> 檔；markdown **1,120 rows / 0 unclosed**；links **0 斷鏈**。剩餘未知全為環境性／設計性，非缺失。
> **CI `48908860966`（`cc1a580`
> ）success。**

### #119（2026-12-12）

> **2026-12-12 現行數值覆核（`#119`，超越上段）：**
> 第四十一輪同題再驗（新角度＝**全新面 Map/Set 有界性總表——handlers／tools／data／db 四層
> `new Map`／`new Set` 建立點覆核**）。① handlers 層 25 處全為區域常數／readonly 文件化常數（game 4／room 9／login 4／lobby
> 1／router 4 gating sets／square 常數上限 256·16·64·8）；tools 層 20（adminCli 18 白名單＋2 readonly flag Set）；data
> 層（externalConfig 13 `ALLOWED_*`＋`SERVER_KEY_TO_ENV` 34 keys 1:1／packSubformats 33 解析期區域／packArchive
> 區域／catalogs 模組級 readonly 靜態圖）；db 層 2——**0 無界狀態**。② per-session：`pendingProposals` ≤2／
> `pendingPkChallenges` ≤32 FIFO／`invitedRooms` ≤32 FIFO／`pendingGuildInvite` 單一可空。③ world 級全綠：
> `pruneRateLimitTrackers` 15 tracker；`authTokens` hard-cap＋`activeKeys`＋24h TTL；`sessionsByAuthKey`
> 空桶回收；`squareDominoes` 雙 TTL；`squareReservedRooms` 60s reap；`room.bombs` ≤512／slot ≤64；TX backlog 4
> MiB／dispatch depth 256。④ 機械核驗全綠：`process.env` 僅 config(7)/tools(3)；WorldMetrics 33 欄無死計數器；env 52=52；
> live prom **43** `# TYPE`；markdown **1,118 rows / 0 unclosed**（fence 排除法）；links **0 斷鏈**；
> `Math.random`／`as any`／TODO＝**0**。⑤ **實機冒煙 7/7 PASS**（全新臨時實例 ports `18760-18770`／metrics `18791`，
> `BNB_METRICS_TOKEN` 配置下；anon `/metrics` **401**、Bearer **200**、anon `/health` **36 B**、Bearer **91
> B**、prom **43** `# TYPE`；SIGTERM 乾淨停機、臨時 DB 已刪、DB `0600`）；另記未設 token 之 localhost 實測 anon `/metrics`
> **200**（loopback 設計性開放）。⑥ **本輪 0 src／0 test 變更**；`tsc` **0 錯誤**；測試 **305 pass / 0 fail / 78,950
> expects / 4 檔**（連續 3 次全綠，值不變）；coverage **92.91% line / 96.10% function**（23,311/25,089；files=37；
> functions 1,331/1,385）。剩餘未知全為環境性／設計性，非缺失。**CI `48905402479`（`7c3717c`）success。**

### #118（2026-12-11）

> **2026-12-11 現行數值覆核（`#118`，超越上段）：** 第四十輪同題再驗（新角度＝**Login UDP 專項再三交叉盤點**）。
> ① **真缺失（已修）**：probe per-IP
> PPS 追蹤表只插入、過期條目恆留——`bnb_udp_probe_tracked_ips` gauge 與表本體單調增長。**修復**：`net/udp.ts` 新增
> `PROBE_SWEEP_INTERVAL_MS = 15_000` 的 `unref` 週期 sweeper（`startLoginUdpProbe` 第 5 參數
> `sweepIntervalMs`，`maxPpsPerIp <= 0` 或非有限／`<= 0` 時不建立；sweep 刪除 `windowStartMs > now` 或
> `now - windowStartMs >= 1_000` 之過期 1s 窗並 gauge 歸零；例外隔離 `udp_probe_sweep_error`；`close()`
> `clearInterval`）。② **新增 Phase 194 ×3**（20ms cadence gauge 1→0／`maxPpsPerIp=0` 不建 timer＋`close()`
> 冪等／故障注入 gauge setter → sweeper catch 觸發 `udp_probe_sweep_error` 且 probe 續答）。③ **文件錨點修復**：
> `00_INDEX`
> 登入 UDP 探測 `08 §4`→**`08 §3`**；`08` §6 編號第 4 項升格為 **`### 6.4`**（並補 `### 6.1`–`6.3`），歷次引
> 用 `08 §6.4`
> 現可解析。④ **裁定**：`decodeMtUdpFrame`／`decodeMtUdpFrames` src 零呼叫（僅測試）——保留；TV7 CRC8（`A6`/
> `B3`）`bun -e`
> 實測一致；payload<2B／非 op=5 靜默忽略為設計性。⑤ **實機冒煙 7/7 PASS**（ports 18730-18735／metrics 18790；an
> on `/health`
> 36 B、anon `/metrics` 401、Bearer prom 恰 43 `# TYPE`、`bnb_udp_probe_tracked_ips 1`；SIGTERM 乾淨停機、
> 臨時 DB
> 已刪、DB `0600`）。⑥ **驗證**：`tsc` **0 錯誤**；測試 **305 pass / 0 fail / 78,950 expects / 4 檔**；
> coverage
> **92.91% line / 96.10% function**（23,311/25,089；files=37；functions 1,331/1,385）；`net/udp.ts` **89.2%
> line（307/344）／90.9% function（20/22）**；src LOC **36,843**／test LOC **49,169**；markdown 表格 **1,118
> rows / 0 issues**。剩餘未知全為環境性／設計性，非缺失。**CI `48902988217`（`f505158`）success。**

### #117（2026-12-11）

> **2026-12-11 現行數值覆核（`#117`，超越上段）：**
> 第三十九輪同題再驗（新角度＝**機械掃描回歸＋repo-integrity 守護實作**）。① 機械掃描回歸：544
> 匯出符號×全樹引用→**0 真死匯出**；空 catch 4 處全刻意；機密樣式 tracked 檔 **0 真憑證**；compose/Dockerfile/CI
> 一致（非 root、
> read-only、cap_drop ALL、SHA 釘選）。② **新增 Phase 192**：repo-integrity 守護——CA.exe `5,244,882` B、
> `CA.exe.c`
> `796,228` 行、marker **32,625**（實測斷言）、PACKET_PROTOCOL headline 數值、11 packets/ 文件存在性、
> 00_INDEX `235`/
> `332` 覆蓋率表首格、**schema.sql 18 表／17 `CREATE INDEX`**、bun 1.4.5 四處一致。③ **新增 Phase 193**：
> makeMultisvr
> parser 錯誤分支＋multi-group .ssd 解析——`makeMultisvr.ts` line 覆蓋率 **65.0→73.7%**。④ **實機冒煙 7/7
> PASS**（全新臨時實例 ports 38960–38965／metrics 38926；anon `/health` 36 B、anon `/metrics` 401、Bearer
> prom 恰
> 43 `# TYPE`；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；DB `0600`／`integrity_check=ok`；runtime **19**
> 表＝schema 18 表＋
> `sqlite_sequence`）。⑤ **驗證**：`tsc` **0 錯誤**；測試 **302 pass / 0 fail / 78,942 expects / 4 檔**；
> coverage
> **92.91% line / 96.03% function**；src LOC **36,806**／test LOC **49,072**；`git fsck --full` exit 0。
> 剩餘未知全為環境性／設計性，非缺失。**CI `48895987712`（`ac60527`）success。**

### #116（2026-12-11）

> **2026-12-11 現行數值覆核（`#116`，超越上段）：**
> 第三十八輪同題再驗（新角度＝**金流原子性＋Admin CLI 閉合審計**）。① 金流原子性全數確認：
> `buyMarketListing`／`claimGift`／`redeemCoupon` 皆單一 transaction＋條件式 `UPDATE ... WHERE <state> = 0`（
> `changes === 0` 即放棄，杜絕雙賣/重複領取）；gachapon/weighted pool 以 CSPRNG（`node:crypto.randomInt`）
> 抽獎、池有界。②
> **Admin CLI 三重註冊閉合**：HELP 44 = `COMMAND_MAX_POSITIONAL` 43+`send-memo` = switch 38 + offline 6；
> 三集合完全相等、`isKnownAdminCommand` 閉合；`admin -- help` 實跑 44 ✓ README 屬實。③ **新增 Phase 191**：CLI
> parity 守護。
> ④ **實機冒煙 7/7 PASS**（全新臨時實例 ports 38950–38955／metrics 38916；anon `/health` 36 B、anon
> `/metrics` 401、
> Bearer prom 恰 43 `# TYPE`、UDP `030002b3`、SIGTERM 乾淨停機、DB `0600`／`integrity_check=ok`；臨時 DB 已刪）。⑤
> **驗證**：`tsc` **0 錯誤**；測試 **300 pass / 0 fail / 78,892 expects / 4 檔**；coverage **92.86% line /
> 96.03% function**；src LOC **36,806**／test LOC **48,965**；`git fsck --full` exit 0；markdown 表格
> **1,116 rows / 0 issues**。剩餘未知全為環境性／設計性，非缺失。**CI `48892705552`（`32ace7a`）success。**

### #115（2026-12-11）

> **2026-12-11 現行數值覆核（`#115`，超越上段）：**
> 第三十七輪同題再驗（新角度＝**opcode 交叉引用＋Phase 引用審計＋安全面覆核**）。① 兩項新機械審計：
> `packets/03..07` 內全 `C→S`／`S→C` 引用皆指向已文件 opcode（**0 dangling**）；docs 全 `Phase NNN` 引用 ↔
> src/tests
> 實作對照 **0 缺漏**。② 安全面覆核：Argon2id 路徑＋missing-user dummy-hash 均攤、無 `subprocess`／`eval`
> ／`allocUnsafe`
> ／path-with-client-var；`PRAGMA busy_timeout` 夾取；gift claim 條件式 `UPDATE` 防重複領取；無
> `.only`／`.skip`。③
> **新增 Phase 190**：`packets/03..07` opcode 交叉引用守護。④ **實機冒煙 7/7 PASS**（全新臨時實例 ports 3
> 8940–38945／metrics
> 38914；anon `/health` 36 B、anon `/metrics` 401、Bearer prom 恰 43 `# TYPE`、UDP `030002b3`、SIGTERM
> 乾淨停機、
> DB `0600`／`integrity_check=ok`；臨時 DB 已刪）。⑤ **驗證**：`tsc` **0 錯誤**；測試
> **299 pass / 0 fail / 78,878
> expects / 4 檔**；coverage **92.87% line / 96.10% function**；src LOC **36,806**／test LOC **48,933**；
> `git fsck --full` exit 0；markdown 表格 1,115 rows 0 issues；**CI `48889333966` success**（push `6c3df0e`
> ）。剩餘未知全為環境性／設計性，非缺失。

### #114（2026-12-11）

> **2026-12-11 現行數值覆核（`#114`，超越上段）：**
> 第三十六輪同題再驗（新角度＝**沙箱 git 損毀修復＋config 白名單守護**）。① **沙箱 `.git`
> 中繼資料損毀修復**：`HEAD` 被重置為初始 commit `f31c03f`——`git fetch origin arena/4d7fcb9c-bnb-tw-34` 後
> **先逐檔
> `hash-object` 對帳 remote tree 106 檔（0 missing／0 mismatch／0 額外 untracked）**→
> `git reset --hard FETCH_HEAD` → HEAD 回復 `af6f784`、工作樹 clean、fsck exit 0。② **工具鏈遺失重建**：bun 1.4.5（npm
> registry）＋`bun install --frozen-lockfile`。③ **新增 Phase 189**：`config.example.json` 全 root keys（18）
> ／巢狀集合項／`economy` 40／`settlement` 19／`rateLimits` 34 ⊆ `ALLOWED_*_KEYS`，`ALLOWED_SERVER_KEYS` 34
> 釘死——新 checkout 不因示例與白名單漂移而 `config error`。④ **實機冒煙 7/7 PASS**（全新臨時實例 ports 389
> 30–38935／metrics
> 38912；anon `/health` 36 B、anon `/metrics` 401、Bearer prom 恰 43 `# TYPE`、UDP `030002b3`、SIGTERM
> 乾淨停機（清理瑕疵已補殺進程並關閉埠）、DB `0600`／`integrity_check=ok`；臨時 DB 已刪）。⑤ **驗證**：`tsc`
> **0 錯誤**；測試 **298 pass /
> 0 fail / 78,621 expects / 4 檔**；coverage **92.86% line / 96.03% function**（src 不變）；src LOC
> **36,806**／test LOC **48,888**；fsck exit 0；**CI `48884848171` success**（push `9ea2a47`）。
> 剩餘未知全為環境性／設計性，非缺失。

### #113（2026-12-11）

> **2026-12-11 現行數值覆核（`#113`，超越上段）：**
> 第三十五輪同題再驗（新角度＝**C→S 文件數值口徑全庫審計＋gating sets 守護＋env 複驗＋冒煙重跑**）。①
> **docs 數值漂移修正**：`03` 引言／`64..159` 部標題「89／120」→ **90／121 個 Opcode 紀錄**（0..47＝31；64..159＝90＝89 活躍
> ＋保留
> `CS 119`；合計 **121**）；`04` 引言同步（121 紀錄）。② **新增 Phase 188**：gating sets ⊆ documented＋設計不變量＋03/04
> 文件數值釘死（防口徑再漂移）。③ **env 複驗 1:1**：55 token − 3 TS 常數＝52 ↔ `.env.example` 50 active＋2 commented 別名
> ＝一致；
> `check-config` exit 0。④ **實機冒煙 7/7 PASS**（anon `/health` 36 B、anon `/metrics` 401、Bearer prom 恰 43
> `# TYPE`、UDP `030002b3`、SIGTERM 乾淨停機、DB `0600`／`integrity_check=ok`／`fk_check` 空／
> `schema_meta schema_version=3`、18 表；臨時 DB 已刪）。⑤ **驗證**：`tsc` **0 錯誤**；測試
> **297 pass / 0 fail /
> 78,439 expects / 4 檔**；coverage **92.86% line / 96.03% function**（src 不變）；src LOC **36,806**／test
> LOC **48,826**；`git fsck --full` exit 0；markdown 表格 1,113 rows 0 issues；**CI `48847023444`
> success**（push `c10d79e`）。剩餘未知全為環境性／設計性，非缺失。

### #112（2026-12-11）

> **2026-12-11 現行數值覆核（`#112`，超越上段）：**
> 第三十四輪同題再驗（新角度＝**實機冒煙＋S→C 文件算術機器閉合**）。① **實機冒煙 7/7 PASS**（臨時實例、
> 高位埠段；anon `/health` 36 B、anon `/metrics` 401、Bearer prom 恰 43 `# TYPE`、UDP `030002b3`、SIGTERM
> 乾淨停機、
> DB `0600`／`integrity_check=ok`／`fk_check` 空／`schema_version=3`）。② **S→C 文件內部算術機器閉合**：packets
> /05–07
> 全部記法展開＝恰 **331** documented；∪ `00_INDEX` 54 空號＝**381 slots 全覆蓋**；∩＝{35,36,37,197}（4 相容 ack）——
> 新增
> `tests/protocol_inventory.test.ts` **Phase 187** 守護此不變量。③ 新增 `git fsck --full` exit 0、
> `adminCli stats` exit 0。④ **驗證**：`tsc` **0 錯誤**；測試 **296 pass / 0 fail / 78,389 expects / 4 檔**；
> coverage **92.86% line / 96.03% function**（src 不變）；src LOC **36,806**／test LOC **48,782**；**CI
> `48841897401` success**（push `736d7cc`）。剩餘未知全為環境性／設計性，非缺失。

### #111（2026-12-11）

> **2026-12-11 現行數值覆核（`#111`，超越上段）：**
> 第三十三輪同題再驗（新角度＝**config 死鍵全量反查＋metrics parity 守護實作**）。① **Config
> 鍵全量反查 0 死鍵**（economy 39＋`aiBattleReward`、rateLimits 34、settlement 19 逐鍵反查 src 消費點，全數有消費）。
> ②
> **Git/憑證掃描**：`git fsck --full` exit 0；`master...arena` diff 憑證樣式掃描僅 2 筆假命中（測試 fixture／文
> 件自指陳述），0 真憑證。
> ③ 新增 `tests/protocol_inventory.test.ts` **Phase 186**：`WorldMetrics` 33 欄（32 counter）↔ prom emitter
> 1:1（emitter 恰 43 `# TYPE`＝32 counter＋11 gauge；補 `noUncheckedIndexedAccess` 夾錯）。④ **驗證**：`tsc` **0
> 錯誤**；測試 **295 pass / 0 fail / 78,385 expects / 4 檔**；coverage **92.86% line / 96.03% function**（src
> 不變）；src LOC **36,806**／test LOC **48,714**。剩餘未知全為環境性／設計性，非缺失。

### #110（2026-12-11）

> **2026-12-11 現行數值覆核（`#110`，超越上段）：**
> 第三十二輪同題再驗（新角度＝**全新面機械核驗第二輪＋協定文件 parity 守護實作**）。① 修正
> `docs/SERVER_AUDIT.md` 第三十一輪章節 1 處錯誤（`metricsSweep(×2)`→實為 `maintenanceTimer`；前輪出
> 於記憶推斷）。② 新增
> `tests/protocol_inventory.test.ts` **Phase 185**：`src/` 全部 `withOpcode(N)`／`sendEmpty(N)` 字面量皆必須有
> packets/05–07 文件據（S→C 189 個 emitter 全數文件有據；typed-union 參數與 `sendEmpty` 呼叫點 48/70/316
> 逐一核實）。③ 全新機械核驗：
> router C→S 235 case ↔ docs 03/04 **雙向差集皆 ∅**；WorldMetrics 32 counter **0 死計數器**；`# TYPE` 恰 43；
> count→loop 16 處逐一重測夾取；timer 10 建立點全 `unref`；索引 17＋1（`idx_reports_target_char_id`）；
> `.env.example` 55
> 個 `BNB_*` 1:1；`multisvr.local.ssd` byte-for-byte 同 `makeMultisvr` 新產；
> `admin check-config config.example.json` exit 0；0 CRLF／`Math.random` 0。④ **驗證**：`tsc` **0 錯誤**；測試
> **294 pass / 0 fail / 78,315 expects / 4 檔**（+1 test／+2 expects）；coverage **92.86% line / 96.03%
> function**（src 不變）；src LOC **36,806**／test LOC **48,688**。剩餘未知全為環境性／設計性，非缺失。

### #109（2026-12-11）

> **2026-12-11 現行數值覆核（`#109`，超越上段）：**
> 第三十一輪同題再驗（新角度＝**竭盡式交叉複驗：WorldMetrics 全量對帳／客戶端 count→loop
> 全枚舉／timer 全覆核／in-memory Map 有界性總表／交易邊界覆核／依賴鎖檔覆核／文件機械審計**）。本輪 **0 新缺陷、0 src 行為變更**——逐項 checklist 見
> `docs/SERVER_AUDIT.md` 第三十一輪章節。**現行值不變**：測試 **293 pass / 0 fail / 78,313 expects / 4 檔**；coverage
> **92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384）；src LOC
> **36,806**／test LOC **48,651**；`# TYPE` 恰 43（32 counters + 11 gauges）。剩餘未知全為環境性／設計性，非缺失。

### #108（2026-12-11）

> **2026-12-11 現行數值覆核（`#108`，超越上段）：** 第三十輪同題再驗（新角度＝**timer／socket-event／microtask 回呼的異常隔離缺口＋ session
> dispatch FIFO 鏈的次生失敗再審**）。① **`ClientSession.enqueueDispatch`**：若 `onError` reporter 自身拋錯（如 logger
> 失效），先前 handler 的鏈條連結會 reject 並使同一 session 之後每一個 packet 都被靜默吞掉（`dispatchChain` 持 rejecting promise，
> `.then(run)` 的 run 不再執行）——現 `run` 內 `onError` 以 `try/catch` 包覆、`chained = prev.then(run, run)`、尾端再
> `.catch(() => undefined)` 三層保險，FIFO 鏈永不斷鏈（Phase 180 測試以「reporter 必拋」案例驗證順序 `handler→report→handler2`
> ）。② **`maybeEmitMatchStart`**：先驗證房間狀態與 `loaded` 集合，再呼叫 `world.getRoomSessions(room)`
> ——現改為**先解析收件者陣列再翻轉 `matchStarted`**，enumeration 失敗時房間維持「等待載入」可重試，不再可能出現 `matchStarted=true` 卻永遠不發
> S->C 137 的膠著（Phase 182 以 stub 強制 throw 驗證）。③ **TCP `close`／`error`
> ／framing-error／queueMicrotask(cleanupSession)／`stopAll` 逐 session 迴圈／idle sweep 逐 session 迴圈／orphan
> reaper tick／UDP relay peer sweep／『server.ts』metrics `/health`／`/metrics`（JSON）／
> `/metrics?format=prom` 渲染**：先前同類路徑（`maintenanceTimer` 已有 `try/catch`、handler dispatch 有 `onError`）
> 皆屬**無隔離**——任何 SQLite/broadcast 次生例外都會經 `uncaughtException` 觸發**整機停機**；現全部包覆 `try/catch`＋
> `logger.warn/error`（`sessionId` 盡量附上；UDP relay 無 world 時退回 JSON `console.warn`）。④ **`roomsByChannel`
> 空內層 Map 洩漏**：`deleteRoomIfEmpty` 現於內層 `size === 0` 時一併刪除外層 channel 鍵，長壽命行程建立/刪除大量房間不再累積空 Map。⑤ **
> `allocateUniqueNickname` 最終回退**：先前回退回傳**未驗證**候選（可能直接撞 UNIQUE 索引、且依賴毫秒時鐘）；現改為 CSPRNG 隨機候選＋
> `isNicknameTaken` 驗證＋16 次嘗試上限，全敗時明確拋錯（account 建立整筆 rollback，Phase 180 驗證）。⑥ **Phase
> 180×3（dispatch-chain resilience／`deleteRoomIfEmpty` inner-map reclaim／nickname fallback throw）＋Phase
> 181×2（fallback 成功路徑 verified candidate／metrics 500 paths）＋Phase 182×1（match-load guard timer catch
> arm、`matchStarted` 不翻轉、server 續健）＋Phase 183×2（orphan reaper tick 收斂隔離／idle sweep per-session 隔離＋
> `stop()` 於 `removeSession` 持續拋錯時仍正常返回）＋Phase 184×2（`squareDominoes` 未點燃（`state ≠ 2`）chain 牆鐘 TTL：
> 建立／延伸時寫入 `updatedAtMs`，逾 `DOMINO_STALE_TTL_MS`（30 分鐘）未點燃者由 `pruneExpiredDominoes` 一併回收、釋放
> `MAX_DOMINO_CHAINS` 槽位；`state = 2` 仍由 `DOMINO_IGNITED_TTL_MS` 治理）** → 測試 **283→293 pass / 0 fail /
> 78,313 expects / 4 檔**；`tsc` **0 errors**；coverage（lcov 重測）**92.86% line / 96.03%
> function**（23,279/25,068——較 #107 下降 0.15pp 全為新增防禦性 catch 臂插樁成本（多數需故障注入方可觸發），functions 1,329/1,384
> 反而微升）；src LOC **36,583→36,806**（38 檔）／test LOC **48,255→48,651**。限制相同，不宣稱。

### #107（2026-12-11）

> **2026-12-11 現行數值覆核（`#107`，超越上段）：**
> 第二十九輪同題再驗（新角度＝**Sprite v2 雙層合成／admin CLI 資產匯出路徑的未驗證 canvas 配置＋
> object-id 計數器消耗再審**）。① `compositeLayeredSpriteV2AlignedFrames` 逐幀配置 `width × height × 4`，extents
> 由未驗證 int32 `hotX`/`hotY` 推導（四角 1×1 幀、偏移 ±23,000 → ≈46,001² px ≈ **8.6 GB**；
> `decodeSpriteV2AlignedFrames` 有 `MAX_SPRITE_PIXELS` 檢查、雙層合成缺失）→ 新增 **`MAX_SPRITE_PIXELS` 上限檢查**（
> `RangeError`）。② FX tile inline crop 兩路徑（`decodeStaticFrame`／`getTileFrame`）先前未驗證 crop 越界 atlas → 補同款
> `RangeError`。③ `composeAlignedFramesToSheet` 先前無 cell/grid 驗證 → 新增 cell 整數≥1／cell 面積 ≤
> `MAX_SCALED_PIXELS`／sheet 總面積 ≤`MAX_SCALED_PIXELS`／`colsOpt` 整數≥1 四道 `RangeError`。④
> `allocItemBoxObjId` 探測改為**局部輪轉**（不再消耗 `allocRoomObjId` 共享計數器）。⑤ 已核對無缺口：`parseSpriteV2`／
> `decodeSpriteV2Atlas`／`decodeSpriteV2AlignedFrames`／`decodeSpriteV2Sheet`（`MAX_SPRITE_PIXELS`）；
> `renderFftTextToRgba` 上限；`MAX_RX_BUFFER_BYTES`／`MAX_PENDING_TX_BYTES`／dispatch 256；packArchive
> `entry.size`／`totalEntryBytes` caps；`readFileCappedSync`。⑥ Phase 179 → 測試 **280→283 pass / 0 fail /
> 77,994 expects / 4 檔**；`tsc` **0 errors**；coverage **93.01% line / 96.02% function**（23,169/24,911；
> functions 1,328/1,383）；src LOC **36,583**／test LOC **48,255**。限制相同，不宣稱。

### #106（2026-12-11）

> **2026-12-11 現行數值覆核（`#106`，超越上段）：**
> 第二十八輪同題再驗（新角度＝**外部 JSON catalog 陣列長度＋渲染器/upscaler
> 輸出像素預算（in-function 上限）**）。① `BNB_CONFIG_FILE` `extraShopItems`／`extraMaps`／`extraPackages`／
> `extraQuests` 先前僅有 4 MiB `MAX_TEXT_FILE_BYTES` 整檔包絡、無 per-catalog 條目上限 → 新增 **
> `MAX_EXTRA_SHOP_ITEMS = 4096`／`MAX_EXTRA_MAPS = 2048`／`MAX_EXTRA_PACKAGES = 4096`／
> `MAX_EXTRA_QUESTS = 4096`**（逐項解析前 fail-fast；語義同既有 `root.channels exceeds client limit`）。②
> `renderMapCollisionGridToRgba`／`compositeTexturedMapToRgba` 先前無獨立像素預算（最壞 ≈268 M px／≈4.8 G px 單張）→
> 新增共享 **`MAX_MAP_RENDER_PIXELS = 8192 × 8192`（256 MiB）**，超限 `RangeError(/pixel budget/)`，動畫 APNG
> 逐幀亦受惠。③ `renderFftTextToRgba` 底層先前無文字長度限制 → 新增 **`MAX_FFT_TEXT_CODE_UNITS = 2048`** guard。④
> `scaleRgbaNearest` 先前僅限 `scale 1..16` → 新增 **`MAX_SCALED_PIXELS = 64 × 1024 × 1024`**，超限
> `RangeError`。⑤ 已核對無缺口：handler `for` 計數皆 `Math.min(..., r.remaining/k, …)` 夾取；`world.clientChannels`
> ≤ `MAX_CLIENT_CHANNELS = 1024`；`sendChannelUserCounts` u16 clamp；`PacketWriter.str/encStr`
> >0x7fff→u16(0)；`MAX_RX_BUFFER_BYTES = 256 KiB`/socket；quest 先決條件 cycle 偵測 `visited` 集以 catalog
> 大小為上界；`allocItemBoxObjId` `size >= cap` failsafe（迴圈 ≤249 必終止）；`writeSlotAccessory` 255 上限。⑥ Phase
> 177＋178 → 測試 **271→280 pass / 0 fail / 77,975 expects / 4 檔**；`tsc` **0 errors**；coverage **93.02%
> line / 96.02% function**（23,153/24,890；functions 1,328/1,383）；src LOC **36,542**／test LOC
> **48,173**。限制相同，不宣稱。

### #105（2026-12-11）

> **2026-12-11 現行數值覆核（`#105`，超越上段）：**
> 第二十七輪同題再驗（新角度＝**git 物件完整性再驗＋credential／argv 暴露面收尾＋全倉機械掃描回歸**）。①
> `git fsck --full` exit **0** 且輸出為空——`#90` 記錄之 2 個 dangling blob（皆文件舊版、無憑證）現已不存在；`.git` 未擅改。②
> `smokeProbe --metrics-token <tok>` 會暴露於 process list／shell history → HELP_TEXT 現明文建議共享/生產主機改用
> `BNB_METRICS_TOKEN` env（server `README.md` smoke 段同步；旗標保留向下相容）。③ `PacketWriter.zeros()` 呼叫點更正：
> `tests/e2e_server.test.ts` 多處直接使用（
> `:15565`／`:18943`／`:18944`／`:19590`／`:19594`／`:19596`／`:19936`），
> 先前「全倉無呼叫點」筆記不精確；公共 codec API 保留、非缺陷。④ **全倉機械掃描複驗 0 命中**（tracked junk/secrets/CRLF/conflict
> markers/絕對路徑、測試 `.only`／`.skip`／vacuous assert、`TODO/FIXME/XXX`、裸空 catch、`Math.random`、
> `child_process`、`console.*` 越界）；`git ls-files` **106** 檔。⑤ `#104` CI `48805462662` **success**。⑥
> `tsc` **0 errors**；coverage **93.01% line / 96.02% function**（23,130/24,867；functions 1,328/1,383）；
> src LOC **36,484**／test LOC **48,065**。限制相同，不宣稱。

### #104（2026-12-11）

> **2026-12-11 現行數值覆核（`#104`，超越上段）：**
> 第二十六輪同題再驗（新角度＝**operator-supplied 會被廣播/shell 開啟的字串低級洩漏**）。①
> `chargeUrl` 允許 `https://user:pass@host/...` → 一併拒絕 userinfo。② `filterstr.ssd` chat filter →
> `compileChatFilter()` 截斷至 **512 terms / 32 KiB**。③ Phase 176 → 測試 **269→271**、expects
> 77,953→**77,958**。④ `tsc` **0 errors**；coverage **93.02% line / 96.02% function**（23,130/24,865）；src
> LOC **36,482**／test LOC **48,065**。限制相同，不宣稱。

### #103（2026-12-11）

> **2026-12-11 現行數值覆核（`#103`，超越上段）：**
> 第二十五輪同題再驗（新角度＝**runtime config 中會被廣播/雜湊的字串上限**）。① `BNB_MOTD` env
> 路徑先前繞過 JSON config 的 240/control 檢查 → 新增 `MAX_MOTD_CHARS = 240`＋`validateMotd()`；②
> `BNB_METRICS_TOKEN` 先前僅 trim → `MAX_METRICS_TOKEN_CHARS = 256`＋`validateMetricsToken()`；③ Phase 175
> → 測試 **268→269**、expects 77,945→**77,953**。④ `tsc` **0 errors**；coverage **93.02% line / 96.02%
> function**（23,121/24,856）；src LOC **36,468**／test LOC **48,048**。限制相同，不宣稱。

### #102（2026-12-11）

> **2026-12-11 現行數值覆核（`#102`，超越上段）：**
> 第二十四輪同題再驗（新角度＝**ZIP/pack/decoder in-function byte-cap**）。①
> `#101` 已統一直接 `readFileSync`；本輪補齊 reader/ZIP：central directory cap **16 MiB**（超限 before allo
> cation）、
> `.idd` stat/total caps（authentic ≤86 MB）、ZIP member `uncompressedSize` cap（256 MiB）、slice
> length/total caps、`parsePackIndex`/`decodeSsdFile` in-function guards。② Phase 173/174 sparse 回歸測試 →
> 測試 **262→268**、expects 77,935→**77,945**。③ `tsc` **0 errors**；coverage **93.01% line / 96.02%
> function**（23,102/24,837；較 #101 下降 0.05% 為 #102 新 guard lines 之插樁成本，未弱化任何既有測試）；src LOC
> **36,437（38
> 檔）**／test LOC **48,017**。限制相同，不宣稱。

### #101（2026-12-11）

> **2026-12-11 現行數值覆核（`#101`，超越上段）：**
> 第二十三輪同題再驗（新角度＝**同步讀取／網路回應鏈 byte-cap 再審**）。① 新增
> `src/util/file.ts` `readFileCappedSync`（fresh `statSync` + `RangeError`；text `4 MiB`／pack `.idx`
> `32 MiB`／font `.fft` `16 MiB`／whole-`.idd` `256 MiB`／工具 `.ssd` `4 MiB`），所有直接 `readFileSync` 路徑改走；
> #100 `.ssd` check-then-read 也改 cap-inside（消除 stat/read race）；smoke probe HTTP body 改 streaming **1
> MiB** cap（`readSmokeResponseBodyCapped`）。② Phase 171/172 → 測試 **260→262**、expects 77,929→**77,935**。
> ③ `tsc` **0 errors**；coverage **93.06% line / 96.08% function**（23,078/24,798）；src LOC **36,384（38
> 檔）**／test LOC **47,898**。限制相同，不宣稱。

### #100（2026-12-11）

> **2026-12-11 現行數值覆核（`#100`，超越上段）：** 第二十二輪同題複核（新角度＝**不可信輸入邊界全倉再審**）。
> ① **`.ssd` 啟動讀取上限（強化）**：
> `loadClientSsdAssets`／deep-asset audit 的 `readFileSync` 先前無上限 → 新增
> `MAX_SSD_FILE_BYTES = 64 MiB`（真品
> 82 KB），超限視為缺失；新增 Phase 170 回歸測試 → 測試 259→**260**、expects 77,926→**77,929**。② 確認已有上限（無變更）：S
> martStream
> inflate `16 MiB`／PACK0001 `32 MiB`／minimap `16 MiB`／ZIP slice 串流與 central directory 解析皆 bounded。③ 沙箱
> bun/node_modules 遺失 → `npm i -g bun@1.4.5`＋`bun install --frozen-lockfile` 重建（CI 路徑）；`tsc` **0
> errors**；`bun test` **260 pass / 0 fail / 77,929 expects / 4 檔**；coverage **93.06% line / 96.08%
> function**；src LOC **36,285→36,298**／test LOC **47,863**。限制與前輪相同，不宣稱。

### 第二十一輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#99`，超越上段）：**
> 第二十一輪同題複核（新角度＝**「宣稱但不可重現」的驗證入庫＋全機械覆核**）。① decoder 先前僅記「#84 一次性
> 40,107 例 fuzz」腳本未入庫 → 本輪 `crypto_codec.test.ts` 新增 **Phase 169** 確定性性質測試（
> `xorshift32(0x5eed1234)`）：
> 20,000 純隨機＋20,000 突變／截斷／尾接＋round-trip 1..254×8＝**42,032 案例、0 crash**（斷言
> `consumedBytes == Σ(frame+2)`）；測試 256→**259**、expects 48,975→**77,926**。② 668
> 匯出×全樹引用＝**0 零引用**；
> `schema.sql` **18 表／17 索引**口徑一致；`bun install --frozen-lockfile` exit 0；env 52↔52 維持。③ src
> **零行為變更**；
> `tsc` **0 errors**；coverage 維持 **93.07% line / 96.08% function**；src LOC 36,285／test LOC **47,839**。
> 限制與前輪相同，不宣稱。

### 第二十輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#98`，超越上段）：**
> 第二十輪同題複核（新角度＝**env 逐 token 對帳＋SQL 插值全倉重掃＋部署鏈靜態複核**）。① env `BNB_*`
> src 讀取 − 3 TS 常數 = **52** ↔ `.env.example` **52**，Dockerfile 刻意略過 JSON 覆寫型鍵（by design）0
> 漂移。② **SQL
> 樣板插值 3 處**皆既存安全（`clampInt(100..60_000)` busy_timeout；`hasColumn`／`stats COUNT` 呼叫點全硬編碼）
> ——已加識別符白名單防禦層（`RangeError` on violation；行為不變）。③ `bun install --frozen-lockfile` exit 0；
> Dockerfile／compose／`.dockerignore`／CI `contents: read` 複查通過。④ **零可利用發現**；src **行為不變**；
> 測試維持 **256
> pass / 48,975 expects**；`tsc` **0 errors**；src LOC **36,275→36,285**。限制與前輪相同，不宣稱。

### 第十九輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#97`，超越上段）：**
> 第十九輪同題複核（新角度＝**實機冒煙新鮮實跑＋UDP 面最終清點**）。① **實機冒煙 7/7 PASS**（ports
> 18630-18635／metrics 18690、臨時 DB `0600`、SIGTERM 乾淨停機）：UDP 探針 `030002b3`、4×TCP ver=34、
> `/health` 200、
> `/metrics` 200、`# TYPE` **43**（`bnb_udp_probe_replies_total 2`／`bnb_udp_probe_tracked_ips 1`）。②
> 埠位／配置一致性複驗 **0 漂移**（Dockerfile／compose／.env.example／config.example.json／`config.ts` 預設全對齊；6
> 個 UDP
> rateLimits 鍵與 `config.example.json` 一致）。③ relay **world-less（獨立）模式**先前未記載——現於
> `docs/packets/08 §6.4`
> 明文「僅供測試／離線對照」（token／TCP-session／同房間勾稽與 per-IP PPS 跳過；生產一律經 `startBnbServer` 傳入 world）。④ 靜態巡
> 檢
> `net/udp.ts`／`util/net.ts` **無 TODO/FIXME/placeholder**；`4096/256/60` 三組上限皆有文件背書；
> **src 零行為變更、測試維持
> 256 pass / 48,975 expects**；`tsc` **0 errors**。限制與前輪相同，不宣稱。

### 第十八輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#96`，超越上段）：**
> 第十八輪同題複核（新角度＝**UDP 全覆蓋裁定＋Phase 168 對抗測試**）。① 前輪 `udp.ts` 81.33%
> line 未裁定 → 新增 13 項 e2e 對抗測試 → **90.82% line / 90.48% function**（probe 尾端垃圾／coalesced 非-`op5`
> 與
> sub-2B 靜默忽略／`maxPpsPerIp=0`／tracker 滿載首鍵驅逐；relay CRC 無效前導幀／子-9B 內層逐幀遞補／
> `srcAuthKey===0`／表滿過期驅逐再收新
> peer／全活躍拒絕／dst TTL 驅逐＋丟棄／dst==src endpoint／**NTP 倒退一小時 dst 自癒**）。② 剩餘 **29 行**
> 逐一裁定為 `MSG_TRUNC`／
> `send` 回傳 `false`／例外／socket `error` 回呼／外層 catch——不可由 loopback 觸發，未偽造覆蓋（見 `EXHAUSTIVE_INVENTORY`
> §F-16）。③ **src 零行為變更**；測試 244→256、expects 48,945→48,975。④ `tsc` **0 errors**；`bun test`
> **256 pass /
> 0 fail / 48,975 expects / 4 檔**；全檔 **93.07% line / 96.08% function**（src LOC 36,275／test LOC 47,746）
> 。限制與前輪相同，不宣稱。

### 第十七輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#95`，超越上段）：**
> 第十七輪同題複核（新角度＝**UDP 第八輪冷複查＋`normIp` 修正**）。① **`normIp` v4-mapped
> hex 雙元組**（`::ffff:7f00:1`）未正規化 → TCP↔UDP IP 勾稽會靜默丟棄合法 relay 流量；**已修正**（展開 dotted-decimal；
> `isLoopbackHost` 同受益），新增 8 項斷言（`48,937→48,945` expects）。② UDP 面複驗（無變更）：probe/relay vs `sub_71E440`/
> `sub_675FE5`、MTUDP coalescing、`4096 B`、CRC-8 TV7、8 counters＋2 gauges、埠位碰撞 fail-fast、`S→C 127` 決策及
> `C→S 137` 糾正（§F-14）。③ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,945 expects / 4 檔**；
> coverage **95.70% function / 93.53% line**（src LOC 36,275）。限制與前輪相同，不宣稱。

### 第十六輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#94`，超越上段）：**
> 第十六輪同題複核（新角度＝**UDP 全面交叉盤點＋`C→S 137` 二進位糾正**）。① **`C→S 137`
> 標注錯誤更正**（原「UDP 端點／NAT 資訊」→ **地圖／事件／物件生成回報**；`sub_5FB44C` L446664 全 8 呼叫點實證：
> `1/2` StageClear 靈魂、`9`
> Bula、`10` 兔子、`14` CEvent2004Component 目標；**非** NAT）：`docs/03 §137`／`router.ts` 註解／
> `EXHAUSTIVE_INVENTORY §A` 更正，新增 `§F-14`；**行為不變**。②
> **UDP 實作落地清單補入 `docs/packets/08 §6.4`**（inner
> payload 不透明轉發、outer drain 尾端 garbage 計 dropped、src/dst 雙端 TCP-IP＋同房間綁定、TTL/sweep、
> coalesced probe 逐
> Op-5 幀服務、gauges/counters 對照）。③ `S→C 127` 不發送（決策記 `§F-14`）。④ `tsc` **0 errors**；`bun test`
> **244 pass
> / 0 fail / 48,937 expects / 4 檔**；表格審計 OK、連結審計 OK。限制與前輪相同，不宣稱。

### 第十五輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#93`，超越上段）：** 第十五輪同題複核（新角度＝**opcode 覆蓋率機械對帳**）。① **C→S 235 = 235**
> ：`03`＝**121**
> 節（`0..47` 31＋`64..159` 90，含 `CS 119` 保留＝89 活躍）、`04`＝**114**（`258..394`）；與 router（
> `protocol_inventory.test.ts` 斷言 235）一致。② **S→C 331+Connect 逐 opcode 覆蓋實測**：全掃 backticked tok
> en（逗號分隔、
> 範圍語法）→ `1..381` 全數覆蓋，唯一缺席 17 個皆 ∈ 文件 50 空號；
> **規格層重計**（heading／表格格／bullet／元件表／逗號格）：扣 50 空號後 **331
> 全數有規格層文件**（`344, 345`、`375, 376` 逗號格；`133/162/163/164/178` 見 06 §4.1–§4.2 元件表）；4 條相容 ac
> k（
> `35/36/37/197`）在案。③ **PACKET_PROTOCOL.md** 口徑一致（235／332／199／50 空號）。④ 本地 markdown 連結審計
> **30 links / 0
> 斷鏈**。⑤ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；
> **本輪無 src 變更**；
> 本輪覆核期後段精確化文件空隙措辭（#93 修正，無內容錯誤）；`1..209` 槽位範圍格不計入 opcode 覆蓋。（LOC 36,
> 256）。限制與前輪相同，不宣稱。

### 第十四輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#92`，超越上段）：** 第十四輪同題複核（新角度＝**文件↔程式碼交叉引用對帳**）。① **修正 2 處文件事實錯誤**
> ：根 README
> 目錄表「Ghidra 輸出」→ 實際 **IDA Hex-Rays v9.5.0.261026**（`CA.exe.c` 檔頭自述）；`EXHAUSTIVE_INVENTORY`
> §I-7「現行
> `a43fe47`」→ 標註為 #66 當時值。② **路徑引用對帳**：654 個 path-like token 全數歸類至
> 已追蹤／刻意未入庫／client 資源字串／歷史誤稿刻意引用——**0
> 個未解釋缺失引用**。③ **S→C 實送 opcode 重計＝199**（188 static − probe `0` ＋ 11 變數呼叫點）——文件一致。④
> **SQLite schema**：
> **18 表／17 索引**（`schema.sql` 實測）——一致；`check-config` FX 資產 **12/12 OK**。⑤
> **client 檔名雙影對帳**：
> `fxdynmapinfo.ssd`（DYNAMICMAP_CACHE_FILE，client 內建）與 `fxdynimginfo.ssd`（DYNAMICIMG_CACHE_FILE，
> 已追蹤供
> C→S 0 同步）為**兩個不同資源**，非拼字錯誤。⑥ **依賴現況**：`iconv-lite` 0.7.3／`@types/bun` 1.4.5／`bun` 1.4.
> 5 = registry
> `latest`；`typescript 7.1.1-rc` 維持（registry `latest=7.0.2`、`rc=7.1.1-rc`）。⑦ `tsc` **0 errors**；
> `bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；
> **本輪僅 docs/README 兩處措辭修正，無 src 變更**（LOC
> 36,256）。限制與前輪相同，不宣稱。

### 第十三輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#91`，超越上段）：** 第十三輪同題複核（新角度＝**二進位實測級交叉驗證**）。① **CA.exe/CA.exe.c 檔案級實測**
> ：`CA.exe`
> `5,244,882` B ✓、`CA.exe.c` `796,228` 行 ✓、`//----- (addr)` marker **32,625** ✓ ＝**32,615** 有本體＋**10**
> 個 Hex-Rays `#error` 樁；`L<n>` 最大 715,171／`CA.exe.c:<line>` 最大 711,767（皆 ≤ 796,228）✓。
> **唯一文件事實錯誤**：
> `00_INDEX.md`／`PACKET_PROTOCOL.md`「32,625 個函式」→ 已改寫為 marker 口徑。②
> **`inspect-assets --deep` 重跑全綠、
> 與文件逐項一致**：12,351/12,351 CRC（576 加密）、570/570 地圖、213/213 腳本、11,452 Sprite（125,857 影格／94,521 A
> tlas）、
> 275/275 Ogg（5,514 頁）、25/25 JPEG、4,239 葉／8,488 可播狀態／2,915 雙層、973/973 `mapTileLeavesOk`、40/40
> 固定道具（3,852 放置）、61/63 dropOverrides（同 2 筆拼字）、PACK0001 46/46＋36/36＋10/10＋20/20、5/5 字型、4/4 .ss
> d、12,397
> 檔合計、`xmlInitNation=taiwan`、`fxLangKeys=579`、`clientStringCount=4,920`、`tileInfoCount=1,589`——**0
> 漂移**。③ **`sub_` 終局對帳**（裸＋逸出、大小寫正規化）：docs **944** 唯一引用＝**934** marker-matched＋**10** 無 marke
> r（7
> fabricated 歷史更正註記＋3 Phase 177 刻意保留：`542a5b`/`655101`/`591adf`）——集合一致；舊 934 為裸形口徑。④
> `multisvr.ssd --inspect` **16 端點** ✓；`export-map-catalog` **570/570** ✓；`EmoTE.idd` `86,922,520` B
> ✓。⑤ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；`--coverage` **93.58%
> line / 95.70% function**；**本輪僅 docs 兩處措辭修正，無 src 變更**（LOC 36,256）。限制與前輪相同，不宣稱。

### 第十二輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#90`，超越上段）：** 第十二輪同題複核（新角度＋**實機活體驗證**）。① **實機啟動冒煙（埠段 18810-18815、metrics 18899、
> token 已設）**：`smokeProbe --json` **7/7 PASS**（udp-probe `030002b3`／tcp-login
> `ver=34 ssdSync=[192,2,1,51]`／tcp-channel／tcp-shop／tcp-square／http-health 36 B／http-metrics 200）；
> anon `/metrics` **401**；anon `/health` 恰 `{status,protocolVersion}`；Bearer `/health` 含
> `uptimeSec/sessions/rooms/activeMatches`；`/metrics?format=prom` 恰 **43 個 `# TYPE`**（11 gauges＋32
> counters）；新建 DB 檔 mode **0600**；SIGTERM `server.stopping` 乾淨停機；臨時 DB／log 已刪。② **git fsck --full
> 現況**：exit **0**，出現 **2 個 dangling blob**（`e2f01a0…`＝`EXHAUSTIVE_INVENTORY.md` 舊版、`39351d5…`＝根 README
> 舊版）——抽驗均為文件舊版、**無憑證**；`.git` 不擅改，如實記載（#64 時 75 個、#52 時為空；快照點狀殘留，清理需使用者裁定）。③ `.env.example`
> ↔src↔README env 表 **52=52**（51 列＋`BNB_PUBLIC_HOST` 別名併列）一致；tracked binary 全為客戶端二進位；CRLF 掃描 **0**；
> `bun install --frozen-lockfile` 8 installs 無變更；`admin --help` **44**；無未用相依；compose/Dockerfile **0
> 憑證**。④ `tsc` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；`--coverage`
> **93.58% line / 95.70% function**（雙跑一致）；**本輪無 src 行為變更**。限制與前輪相同，不宣稱。

### 第十一輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#89`，超越上段）：** 第十一輪同題複核（新角度）。① **coverage 真值再量測**（#87
> 刪死匯出後必變）：
> `bun test --coverage` 實測 **93.58% line / 95.70% function**（現行值；README／server README 兩處已改寫；#85 的
> 93.57/95.60 為當時值）。② **`.dockerignore` 硬化**：補 `coverage`／`config.json`（本機 dev 設定）
> ／`.env.*`（
> `!.env.example` 例外保留），本機設定不再進 build context；Phase 斷言（`toContain("tests")`）續通過。③
> vacuous-assert
> **0**；JSON.parse 2 處皆 try/catch；除零字面量（`/ 0`）**0**；無過時期望數字；`protocol_inventory.test.ts` 235 opcode
> 斷言在案；**成對重跑雙綠（244×2）**。④ `tsc` **0 errors**、`bun test`
> **244 pass / 0 fail / 48,937 expects / 4 檔**；
> **本輪無 src 行為變更**。限制與前輪相同，不宣稱。

### 第十輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#88`，超越上段）：** 第十輪同題複核（新角度）。① **CI 權限最小化**：`.github/workflows/ci.yml`
> 新增頂層
> `permissions: { contents: read }`（job 僅讀倉庫）＋
> `concurrency: ci-${{ github.workflow }}-${{ github.ref }}`（`cancel-in-progress: true`）；bun YAML
> loader 真實解析驗證 OK（1 job／5 steps／權限／concurrency 皆核對）。② **SHA 釘選活體複驗**（`gh api`）：
> `actions/checkout` v4＝
> `11d5960a326750d5838078e36cf38b85af677262`、`oven-sh/setup-bun` v2＝
> `0c5077e51419868618aeaa5fe8019c62421857d6` —— 與 workflow 完全一致。③ 文件命令審計 **0**；本地 markdown
> 連結審計（剝離
> fence／code span）**30 links / 0 斷鏈**；docs TODO 類字彙 **0**；`git ls-files` 105 檔，敏感檔名／硬編碼憑證掃描
> **0**；
> `console.*` 僅 3 處刻意 pre-logger fallback（保留）。④ `bun test` **244 pass / 0 fail / 48,937 expects / 4
> 檔**；**本輪無 src 行為變更**（LOC 36,256／37 檔）。限制與前輪相同，不宣稱。

### 第九輪（2026-12-11）

> **2026-12-11 現行數值覆核（`#87`，超越上段）：** 第九輪同題複核（新角度）。① **5 個零引用死匯出真正刪除**
> （`NATION_TW` config.ts／
> `QUEST_MAP`／`MAP_DEF_MAP`／`applyChatFilter` catalogs.ts／`broadcastRoomListDeltaOrFull` room.ts）——文件
> `#18`-`#20` 早期宣稱已移除、實為 #67 merge 再帶入；現行代碼與文件一致，無行為影響（`buildMergedCatalogs` 用合併後
> `mapDefMap`／
> `questMap`，chat filter 走 compiled 路徑）。② **幻影指令 `makeMultisvr --write` 全數修正**（5 處；實為
> `bun run make-multisvr -- --out data/multisvr.local.ssd`；根 README 亦含誤寫「adminCli makeMultisvr
> --write」→ 已改正）。③ Markdown 表格 code-span 感知審計 **ALL TABLES OK**（#82/#83/#84 尾端 `|` 補齊）。④
> env 對帳再驗 **52
> = 52**（55 src token − 3 TS 常數；README env 表 51 列＝52−`BNB_PUBLIC_HOST` 別名併列）；禁用語彙／鬆散 `==`
> ／`eval(`／
> `as any` ＝ **0**；定時器建立點↔清理逐一對應。⑤ **§I-7／§E-5／e2e 行數（45,481）等過時陳述改正**。⑥ 驗證：`tsc`
> **0 errors**、
> `bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**、冒煙 **7/7 PASS**（anon `/health` 36 B；Bearer
> `/health` 含 4 欄位；anon `/metrics` 401；43 `# TYPE`）、CLI 負面路徑（壞 JSON／bogus root／bogus
> server／ENOENT）皆
> **exit 1**、`export-map-catalog` **570/570**、`db-check` FK **0 violations**。src LOC
> **36,272→36,256**。限制與前輪相同（Windows 實機、官方 SSO/金流、Docker daemon），不宣稱。

### #86（2026-12-11）

> **2026-12-11 現行數值覆核（`#86`，超越上段）：** 全庫「未知／疑慮／硬編碼／缺失未實作」總盤點後實作四項——① **`server.orphanReapIntervalMs`
> 營運排程外部化**（`BNB_ORPHAN_REAP_INTERVAL_MS`；0..86,400,000、預設 **15,000**、`0`=停用、`Math.max(1_000, …)`
> 排程下限；env＋JSON `server.*` 雙通道，`ALLOWED_SERVER_KEYS` **33 → 34**、`SERVER_KEY_TO_ENV` 同步、
> `findShadowedServerConfigKeys`/`check-config` 自動繼承（`check-config` 輸出 `orphanReap=15000ms`）；
> `collectInsecureConfigWarnings` 於顯式 `0` 時加一條 `BNB_ORPHAN_REAP_INTERVAL_MS=0 disables…`（預設 15s 不觸發）；
> env 變數 1:1 對帳 **51 → 52**（對 `.env.example` 全數存在，0 缺失 0 多餘）、`config.example.json` `_comment` 33→34）——
> `orphanReapTimer`（空房／預約／auth token／限流表掃蕩）自此與 `idleTimeoutMs`／`maintenanceIntervalMs` 同級外部化，不再是未文件化
> magic number；Dockerfile／docker-compose／`.env.example`／`server/README.md` 全數補列預設 15000。② **匿名
> `/health` 詳情脫敏**：`BNB_METRICS_TOKEN` 已設定時，未認證 `/health`／`/healthz` 僅回 `{status, protocolVersion}`
> （探針必要的 liveness 欄位固定開放；drain 時仍 503+`draining`）；uptimeSec/sessions/rooms/activeMatches 需同 `/metrics`
> 的 Bearer 才回。未設 token 時行為不變（loopback 信任姿態與 `/metrics` 一致）。`docker-compose.yml` 亦補列
> `BNB_ORPHAN_REAP_INTERVAL_MS`。③ **CI 供應鏈硬化**：`actions/checkout`、`oven-sh/setup-bun` 以 commit SHA 釘選（
> `11d5960a…`（v4）／`0c5077e5…`（v2），行尾註記 tag 供對照升級）。④ **Phase 123 測試**（+3 例／+29 expects）：
> `orphanReapIntervalMs` 預設/夾取/JSON 驗證/insecure-warning、token-gated `/health` 極小/完整 body、
> Dockerfile/.env.example/compose/ci.yml SHA parity。
> **覆蓋率不變（93.57% line / 95.60% function；`bun test` 與
> `--coverage` 皆 **244 pass / 0 fail / 48,937 expects / 4 檔**）**；**coverage 為 `% Funcs | % Lines`**。
> adminCli `check-config` `guards` 行補列 `orphanReap=…`。**實機冒煙**（ports 18610-18615、metrics 18300、token
> 已設）：probe `030002b3`／`/health` 未認證 **36 B**（最小 body）／認證後含
> `uptimeSec/sessions/rooms/activeMatches`／
> `/metrics` 未認證 **401**／7/7 PASS／**43 個 `# TYPE`**／SIGTERM 乾淨停機／臨時 DB 已刪。Docker daemon 未實跑、Windows 實機
> CA.exe E2E、官方 SSO/金流 — 與前輪相同（§I 限制），不宣稱。

---
