<!-- 拆分自 `docs/AUDIT_LOG.md` §A（`FINAL_AUDIT_REPORT.md` 戳記）。索引見 [`../AUDIT_LOG.md`](../AUDIT_LOG.md)。 -->

> 拆分自 [`../AUDIT_LOG.md`](../AUDIT_LOG.md) §A（`FINAL_AUDIT_REPORT.md` 戳記）。本文「本文件」皆指原文（即該索引檔）。

## A. `FINAL_AUDIT_REPORT.md` 戳記

### #152（2026-12-12）

> **2026-12-12 第七十四輪 Login UDP 窮盡盤點＋Phase 227 實作（`#152`，超越下文各歷史戳記）：** **背景**：
> 使用者指示盤點「Server 的 Login 的 UDP 部分總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分……
> 竭盡所能把它們全部徹底弄清楚並仔細實作完整」。**本輪＝CA.exe.c 源碼全量裁定＋Phase 227 小幅實作**。**未知（源碼現已釐清，全記錄於 `packets/08` §3.0–3.6／§6.1／§6.4）**
> ：① **`HasFlag(25)` 完整溯源**：`sub_6550AD`→`sub_654FE8`（`std::map<int,int>` 查找，`sub_46832D`）；
> 旗標鍵由 `sub_65539A`（`N→1`）寫入，`sub_65539A` 的全部呼叫點都在 **`sub_6553C1`**（nation switch，
> 鍵集合逐行抄錄自 `sub_6553C1`）：**korea case 1＝43 鍵含 25**；**taiwan case 8＝35
>  鍵（`2,1,0,6,8,9,15,16,13,12,24,26,27,17,28,38,29,23,35,42,30,41,10,46,47,48,51,52,62,55,66,36,61,59,64`）不含 25**
> ；japan case 2＝11 鍵／china case 4＝24 鍵／english case 0x10＝4 鍵皆無 25；thailand 32 落 `default` 且 `*this != 64`
> → **零旗標**；vietnam 64 落 `default` 且 `*this == 64` → **28 鍵含 56**（不含 25）。nation id ← `sub_654DBB`（`_mbsicmp`
>  korea/china/japan/taiwan/english/thiland/vietnam → 1/4/2/8/16/32/64，未知→16）← **內嵌 `xml/init` PE 資源**（`CFxApp` init
>  → `sub_655B05`→`sub_6560AA`→`sub_655CCB`→`CData::sub_6FC6F0(dword_974118, "xml/init")`→TiXmlDocument `<init><nation name=…>`＋多筆 `<info name attr0>`）
> 。**檔案版載入器 `sub_655DFD` 全庫 0 呼叫點**——TW 旗標完全由 binary 內嵌 nation 決定，**不可由外部設定／init.xml 翻轉**；`HasFlag(25) ≡ 0` 為客戶端**硬保證**（TW 永不發 op5
>  探測、永不發 C→S 365、永不計 op5 回應）。② **Relay 端點下發源碼定案**：`dword_8CE300`／`word_8CE304`（「relay 全域預設端點」）`.data` 段全零且**全 binary 無任何寫入點**（15
>  處引用皆讀取或 `&dword_8CE300` 傳給 `sub_6758FE` 的 is-relay 比對）→ TW 客戶端從不使用全域 relay（`sub_71EF60` 於 `ip==0||port==0` 直接回傳 0）。官方 TW 的 Relay
>  端點一律由 **S→C 137**（`0x0089`，`sub_51EE2C`→`sub_51DE10`，`CGameStage` S→C 分派 `v3==137`）
> 攜帶（`u32 randSeed, u32 roundId, u32 timeLimitSec, u32 suddenDeathSec, u8 isSuddenDeath, u32 relayIpv4_host, u16 relayPort, u8 myPeerId`＋`10 × (u8 hasPeer, [if≠0: 3×(u32 ip,u16 port)])`）
> ；`relayIpv4_host` wire BE → `sub_51DE10` `htonl()` 存 `this+1936` → `sub_71E510` 建 `sin_addr` 再 `htonl()` → **雙重 htonl
>  抵消**（`relayPort` 同理 BE→`htons`→`sin_port` 雙次抵消）——私服寫 `ipv4ToHostU32(ip)`（`a<<24|b<<16|c<<8|d`）BE 即正確（`127.0.0.1` 紙面驗算
>  bytes `7F 00 00 01` 正確）。私服送 hostlong≠0 → `sub_675FC3` 註冊進 `this+8` MTUDPPeer 表 → in-game UDP 走 **Relay（預設 3850）**；10 slot
>  一律 `hasPeer=1, 3×零端點` → 客戶端跳過直連打洞。**`loginPort+1`（probe，flag 25 死）與 `publicIp:udpRelayPort`（S→C 137 下發，in-game 生效）為兩條互不相干 UDP 路徑、
> 無衝突**——先前列為疑點至此裁定。③ **S→C 369**（`sub_52110A`，Vietnam-only flag 56；TW 死碼；先 `sub_675F33` 銷毀 12 個 CUDPPeerClient slot＋`this+1808`
>  CUDPPeerServer＋清 byte 1956 再重跑 `sub_51DE10`）——私服不送（F-14 紋理）。④ **S→C 322/326 共用 `HasFlag(25)` 尾段**（`sub_5CAF16`）：flag==2→state=1；
> flag==1→state=2＋attempts/responses 歸零＋`sub_675F79` 註冊 loginIp:loginPort+1 至 `dword_8D8EA8`＋立即首探；flag==0→state=0。
> ⑤ **`sub_653B88`**：`sub_654DBB` 尾呼＝**nation→codepage**（korea→949／japan→932／china→936／taiwan→950／vietnam→1258／default→1252，`sub_6F08B0`）
> 。⑥ **`sub_655057`（raw bitmask，~100+ 呼叫點）vs `sub_6550AD`（map 查找，UDP 路徑皆走此）**——`*(dword_921760)`（bitmask 本體）實際寫入點在二進位中不可見，
> 列為**未解疑點**（與 UDP 無關）。⑦ **`sub_5174ED`**（`L247393`，`CGameStage::sub_51E591` 進對戰開場、建 `CNetSyncMan`）：`memset(this+10500, 0, 0x28)`
>  後再次 `sub_675F79(loginIp:loginPort+1)`——**每次進對戰重複註冊 probe 端點**（無功能差異）。⑧ **LOWORD 截斷**：`sub_5CADEE`
>  以 `LOWORD(v5) = *(_WORD*)(dword_8D2760+28) + 1` 推導埠——login TCP 埠以 **u16** 儲存、`+1` 不進位（65535→0 wrap）；私服 `config.ts` 對齊 u16 wrap。
> ⑨ **probe 無 auth 為設計**（僅埠探測＋PPS＋CRC；relay 才勾稽 TCP session）——非缺失。⑩ **`myPeerId`（u8）雙重用途**：byte `1948`
>  ① `sub_676434`×1000→`CUDPPeerClient+136` keep-alive 門檻（`sub_6756FB` `Time-lastSeen ≤ 門檻`閘控）；② **C→S 148**（`L450247`）builder 回送作尾欄
>  u8 供伺服器辨識回報者。**TW 官方下發值未知**——私服選 `slotIdx`（滿足 ②）。**硬編碼→已外部化（Phase 227）**：① `PROBE_SWEEP_INTERVAL_MS`（15_000）
> → **`rateLimits.udpProbeSweepIntervalMs`**（**0 僅 0＝停用**，否則夾 1_000..3_600_000，
> 預設 15_000；`ALLOWED_RATE_LIMIT_KEYS` 34→**35**；`RateLimitConfig`／`DEFAULT_RATE_LIMIT_CONFIG`／`loadConfig`
>  IIFE／JSON `readOptInt(…, 0, 3_600_000)` 雙路徑夾取／`config.example.json` 同步 +1 鍵／adminCli `probeSweep=` 顯示）。② probe op5 此前任意 payload
>  皆放大回覆 → **嚴格 `payload.length === 2 && op === 5`**，其餘 op5 幀靜默忽略（不回覆、不計 `malformed_total`）——與 CA.exe `sub_5CADEE`
>  只發 `03 00 05 <crc8>`
> 完全一致。**缺失→已補（Phase 227）**：① **`collectLoginUdpPortWarnings`**（`config.ts`）：`loginUdpPort !== loginPort + 1`
> （`loginPort ≥ 65535` wrap `:0`）→ 1 條 advisory（loginPort=0 ephemeral 靜默；stock TW flag 25 停用故非
> error），`index.ts` 於 insecure-defaults 警告之後 `world.logger.warn("login_udp.port_mismatch", …)`。**驗證（全新實跑）**
> ：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,325,956 expects／12 檔**（Phase 227 +4 例）；
> coverage（lcov 重生）**94.43% line（23,785/25,189）／97.06% function（1,355/1,396）／files＝38**（新增 67
> 行 src 全數覆蓋——LF 25,152→25,189／LH 23,748→23,785；DA:0 維持 **1,404 行／20 檔**）；src LOC **37,010→37,077**
> （+67）／test LOC **52,195→52,323**；e2e **46,867→46,993** 行；prom 維持 **44** `# TYPE`；`check-config config.example.json`
> → `relayPeers=8192(ttl=60000ms,sweep=15000ms,trackers=16384,probeSweep=15000ms)`。**實機冒煙 PASS**
> （全新臨時實例 ports `18850`-`18854`／`18870`-`18874`：UDP `030005a6`→`030002b3`；`login_udp.port_mismatch`
> 於 `BNB_LOGIN_UDP_PORT=18899`（loginPort=18870）正確 warn、預設對齊 +1 靜默；SIGTERM 乾淨停機；臨時 DB
> 已刪）。**未完成：與 §I 相同（Windows 實機 CA.exe／官方 SSO／金流／Docker daemon——不宣稱）。** **CI**：
> commit `644fb30`（feat，11 files／+320−25）→ **CI run 48995874835 success**。**文件同步**：README
> ／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #152 戳、本文件 #152
> 段（§A／§B／§C／現行值速覽／目錄）、`EXHAUSTIVE_INVENTORY` #152 row／文件維護紀錄／§H 測試列／§I-2 e2e
> 行數、`packets/08` §3.0–3.6／§6.1／§6.4 全面補述及修正（Korea 旗標枚舉逐字核對、`sub_71E860` 未證實之「送出
> destroy」敘述刪除、`CCheckLadderRestrict` 歸屬精確化）。**

### #151（2026-12-12）

> **2026-12-12 第七十三輪 殘留疑慮裁定（`#151`，超越下文各歷史戳記）：** **背景**：`#150` 收尾後仍有 13
> 項「有疑慮但未裁定」之項目，本輪逐一源碼佐證、零變更。① **`PacketWriter.str()`／`encStr()` >0x7fff → 空字串**：
> 刻意之安全網（u16 length 上限），有 e2e Phase 163（`稱`.repeat(16384) 全員 `""`、frame ≤ `MAX_RX_PACKET_LEN`）
> ＋防禦 Phase 217（`encStr("a".repeat(33_000))` → `[0x00,0x00]`）＋CP950 全碼位 totality（Phase 208）
> 三重守衛，**不改**。② **`systemTime()` 非法年份（<0 或 >9999）歸零**：fail-closed，與 `!date`
> 分支同一語義（SYSTEMTIME 無法表示），writer/reader 對稱，**不改**。③ **`PacketReader.offset` setter／`seek()` 靜默夾值**
> ：三處呼叫點（`game.ts:1286`／`login.ts:676`／`shop.ts:1202`，皆 `r.offset = start` 回放已驗證之在界位置）、
> 夾值後 `check()` 仍會拋 underflow——雙保險，**不改**。④ **`nextSessionId` 不封頂**：僅用於
> log／metrics（永不序列化進 u32 線協定）、Number 精確至 2^53——不可達溢位，**不改**。⑤ **`channelType=43`**：CA.
> exe `sub_62136D`（43..71＝10-slot ladder/team）文件化刻意值，`isTenSlotChannel(43)===true`，**不改**。
> ⑥ **`u32(Date.now())`（`common.ts:596`／`square.ts:204`）**
> ：線協定 u32 欄位（2106 wrap 已註記），**不改**。⑦ **LIMIT／`setInterval` unref**：全庫 51 個 SELECT
> 字面量機械核對——非點查／非 COUNT 者皆有 `LIMIT` 或天然有界（`pruneExpiredInventoryDetailed` 之 distinct
> charIds 以角色總數為上限，維護路徑、系統時鐘標記、非攻擊者可控）；5 處 `setInterval` 全部 `.unref()`，**零變更**。
> ⑧ **`externalConfig.ts` ALLOWED_*↔型閉合**：13 個白名單 Set 共 192 鍵逐一驗證——每鍵皆有對應解析（readOpt*
> 或具名驗證／dotted access／`$schema`・`_comment` 刻意接受不解析之 metadata），反向無「解析了卻不在 Set」，**閉合**。
> ⑨ **catalogs 加權池／套件展開**：CSPRNG `randomInt`、per-entry ≤1e6／total ≤2^48−1／≤256 項／duplicate
> 拒絕／package wrapper 拒絕；`expandPackageItems` 有 cycle 偵測＋深度上限＋`maxItems` 上限，config
> 端自我參照／未知 id 即拒，**穩健**。⑩ **UDP flood**：MSG_TRUNC、11–4096 B 長度夾取（probe ≤256 B）、CRC、
> token 有效性、UDP 源 IP 必須有同 authKey 且 IP 相符之有效 TCP session、同 channel+room 綁定、per-authKey PPS、
> peer 表上限＋掃帚、自指回丟、keep-alive 消費——**元件閉環**。⑪ **`adminCli`**：`stats`
> 內插識別子僅限字面量＋regex 白名單；`set-title` 控制字元拒絕＋1..32；`rename-char` code-
> point＋CP950（`#149`）；`requireInt` regex＋`isSafeInteger`；全無字串拼接進 SQL（皆參數化），**可信**。⑫ **`releaseSql`／`runMigrations`**
> ：`releaseSql` 非本庫符號（全庫 grep 0）；`runMigrations()` 以 `hasColumn`＋identifier
> regex＋`IF NOT EXISTS` 保證冪等、equip_slot 遷移包在 transaction 中，**正確**。⑬ **`stripControlChars` 呼叫鏈**：
> 6 處 helper 站點＋119+ inline 站點（房 title/pwd、自訂稱號、guild post、memo、market keyword、coupon、
> custom_title、adminCli set-title/rename-char）——全部在儲存／回顯前消毒；logger 端一律經 `createLogger`
> 控制字元消毒，**無遺漏**。**所得：13/13 全部裁定「非缺陷／刻意設計／已守衛」，0 src／0 test 變更。** **驗證（全新實跑）**
> ：`tsc --noEmit` **0 錯誤**；`bun test` **448 pass／0 fail／2,325,929 expects／12 檔**（與 `#150` 完全一致）。
> **未完成：與 §I 相同（Windows 實機 CA.exe／官方 SSO／金流／Docker daemon——不宣稱）。** **CI**：docs-only
> commit（本檔不回填自身 run id；以該 commit 之 CI 綠為準）。**文件同步**：README
> ／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09`（戳記範圍）／本文件 #151 段（§A／§B／§C／現行值速覽／目錄）、
> `EXHAUSTIVE_INVENTORY` #151 row／文件維護紀錄／§H 測試列／行 5–6。

### #150（2026-12-12）

> **2026-12-12 第七十二輪 靜默丟包可觀測性（`#150`，超越下文各歷史戳記）：** **背景**：
> 使用者再次指示同題盤點（「未知／疑慮／硬編碼／缺失未實作」全量清點＋竭盡實作＋完工後覆核」）。**新角度＝全庫 `catch { … }` 靜默吞錯逐點掃描＋同類缺口閉環**
> 。處理：① **缺口已修（S→C 超載封包靜默丟棄）**：`ClientSession.send()`（`net/session.ts`）於序列化後
> payload > `MAX_RX_PACKET_LEN`（131,070 B）時，原先 `catch { return; }` **完全靜默**——無 metric、無 log、
> session 照常活著、client 端連斷線都不知，形成可診斷性真空。已新增可選 hook `onOversizedPacketDropped(bytes)`
> （`net/session.ts`），`server.ts` 於建立 session 時註冊：`world.metrics.oversizedPacketsDropped++`＋warn
> log（`net.packet_too_large_dropped`，含 service／sessionId／bytes）；**`WorldMetrics` 新增 `oversizedPacketsDropped` 計數器**
> ，prom 新增 **`bnb_oversized_packets_dropped_total`**（現行恰 **44** `# TYPE`：11 gauge／33 counter）；若
> hook 自身丟錯（異常 hook）則吞掉、session 不受影響——封包照丟、永不拖累連線。② **同類缺口複掃 0 命中**：全庫 `catch`
> 逐點分類（約 130 處）——其餘皆為 close-race／best-effort rollback／bool 旗標窄化等有界預期路徑（詳見 `docs/EXHAUSTIVE_INVENTORY.md`
> §G #150 row）。③ **新增測試 Phase 228**（`tests/defensive_branches.test.ts` +3 例）：hook
> 恰收到序列化位元組數且 `socket.write` 從不呼叫、正常小封包不觸發 hook、hook 丟錯不得帶倒 session。④ **e2e／protocol_inventory 斷言更新**
> ：prom counter `# TYPE` 32→**33**、總計 43→**44**（Phase 102/103/121 之 32→33、Phase 186 parity 32/44/33）。
> ⑤ **超載防線複核（零變更）**：`login.ts sendItemCatalog`／`social.ts` 公會成員表／guild requests 均已以 `MAX_RX_PACKET_LEN`
> 預算逐筆上限；`session.send` 的丟棄分支自此有計數有日誌——真過大封包自此可於 metrics 告警。**驗證（全新實跑）**：
> `tsc --noEmit` **0 錯誤**；`bun test` **448 pass／0 fail／2,325,929 expects／12 檔**；coverage（lcov 重生）**94.42% line（23,748/25,152）／97.06%
>  function（1,353/1,394）／files＝38**
> （+6 未覆蓋行皆為 `server.ts` 新增之 hook 註冊段，測試環境不可達）；DA:0 **1,398 → 1,404 行／20 檔**；src LOC **36,983 → 37,010**
> （+27；6 files／+98−8，見 `git show --stat`）／test LOC **52,132 → 52,195**；e2e **46,867** 不變。**實機冒煙 7/7 PASS**
> （全新臨時實例 ports `36000`-`36004`／metrics `36006`：UDP `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）
> 、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **44** `# TYPE`（含 `bnb_oversized_packets_dropped_total`
> ）、`/health` 200（36 B）；SIGTERM 乾淨停機、埠全關、臨時 DB `0600` 已刪）。**未完成：與 §I 相同（Windows 實機 CA.exe／官方 SSO／金流／Docker daemon——不宣稱）。** **CI**
> ：commit `772668d`（feat，13 files／+201−66）→ **CI run 48991402500 success**。**文件同步**：README
> ／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #150 戳、本文件 #150
> 段／§A／§B／§C／現行值速覽、`EXHAUSTIVE_INVENTORY` #150 row／§H 測試列／文件維護紀錄／§I-2 e2e 行數、prom
> 43→**44** 全量同步。

### #149（2026-12-12）

> **2026-12-12 第七十一輪 殘留待辦收尾（`#149`，超越下文各歷史戳記）：** **背景**：使用者要求接續 `#148`
> 清單中列為「殘留待辦」之項目逐項查清。**新角度＝逐項嚴格佐證（每一項或實作修正、或出示已有守衛之源碼證明）**。
> 處理：① **`shop.ts` newName UTF-16 vs CP950（已修）**：客戶端名稱驗證全面改以 **Unicode code point**
> 計數（新增 `codePointLength`，`util/text.ts`）並加 **CP950 可編碼性拒絕**（`hasUnencodableCp950`）——TW34
> 客戶端暱稱／公會名 13 站：`login.ts` auto-register／`handleCheckDuplicate`／TW Beanfun 建立 `n1`、`n2`
> ／`handleRegister`(id)／`handleExtCheckDuplicate`／`handleExtRegister`、`shop.ts handleRenameCharacter`
> （handler＋`world.config` 之 `TW34_NAME_MAX`）、`database.ts renameCharacter` backstop（handler／adminCli
> 共用）、`adminCli.ts rename-char`、`social.ts handleGuildCheckName`／`handleGuildCreate`（guild 名同型）。
> 非 BMP 字元自此不再以 2 code units 灌水通過「24」限制；無法 CP950 編碼之名稱（emoji／簡體）不再靜默退化為 `0x3F`。
> ② **`shop.ts:1133` `Number(rawPayoutBig)`（已查證安全，零變更）**：上方 `rawPayoutBig > BigInt(MAX_U32)`
> 已拒絕，`Number()` 精確無誤。③ **`adminCli.ts` `requireInt`／`util/net.ts` IPv4 octet `Number()`／`common.ts` `/ban` 小時數 `Number()`（已查證安全，
> 零變更）**
> ：前者 `/^[+-]?\d+$/`＋`Number.isSafeInteger`、octet 有 `^(?:0|[1-9]\d{0,2})$`＋0..255 夾取、後者 `/^\d+$/`
> ＋`Math.min(24*365*10, ...)` 夾取。④ **gift／coupon／market `maxInventoryItems` 傳入（已查證全數到位，零變更）**：
> `claimGift`（`shop.ts:481` `claimPendingGift`）／`redeemCoupon`（`shop.ts:964`）
> ／`buyMarketListing`（`market.ts:289`）皆傳 `world.config.economy.maxInventoryItems`；
> purchase／coupon／gacha／trade 亦有同事務 `countInventoryItems + neededSlots > max` 預檢；market
> reclaim／cancel give-back 依設計不擋（不得毀玩家物品）。⑤ **inline strip 呼叫點統一與否（裁決：維持現狀，不做全域替換）**
> ：`replace(/[\x00-\x1f\x7f]/g, "")` 慣例與 `stripControlChars` 語義完全相同；inline 站幾乎全數緊接 `.trim()`
> ／`.slice()`／`filterChat()` 鏈式呼叫（room title/password、login id/pwd、memo、notice、custom title 等），
> 機械替換只會做出 119+ 處無行為差異的 churn 並放大 review 面——`stripControlChars` 保留供新程式碼與 `market.ts`
> ／`social.ts`／`shop.ts`（#148）使用；未強制統一。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **445 pass／0 fail／2,325,920 expects／12 檔**
> （+3 test／+12 expects）；coverage（lcov 重生）**94.44% line（23,740/25,138）／97.13% function（1,353/1,393）／files＝38**
> （新增 18 行全數覆蓋；DA:0 **1,398 行／20 檔**不變）；src LOC **36,983**（+25）／test LOC **52,132**（+25）；
> **新增 Phase 227 守衛**（`defensive_branches.test.ts` +3 例）。**實機冒煙 7/7 PASS**（全新臨時實例 ports `35990`-
> `35994`／metrics `35996`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機、
> 埠全關、臨時 DB `0600` 已刪）。**未完成：與 §I 相同（Windows 實機 CA.exe／官方 SSO／金流／Docker daemon——不宣稱）。** **CI**
> ：commit `d2bf7ff`（feat，7 files／+72−22）→ **CI run 48987466653 success**。**文件同步**：README
> ／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #149 戳、本文件 #149
> 段／§A／§B／§C／現行值速覽、`EXHAUSTIVE_INVENTORY` #149 row／§H 測試列／文件維護紀錄／§I-2 e2e 行數。

### #148（2026-12-12）

> **2026-12-12 第七十輪 全庫「未知／有疑慮／硬編碼／缺失未實作」總查（`#148`，超越下文各歷史戳記）：**
> 使用者再次指示同題盤點。**新角度＝機械式全庫掃描＋逐檔人工分類（控制字元 strip 覆蓋率 119 呼叫點／`as any`／`@ts-ignore`／`Math.random`／TODO/FIXME／硬編碼
>  IP／`Number()`／`parseInt` radix／動態 RegExp／LIKE wildcard／BigInt→Number／logger 繞路徑／metrics 暴露面／inventory 上限），發現可修項全數實作。** **處理**
> ：① **效能缺陷已修**：`WorldState.getMetricsSnapshot()` 原對每個 advertised channel 呼叫一次 `countChannelUsers()`
> （O(channels×sessions)，1024 ch×2048 sess ≈ 2M 迭代／scrape）——新增 `tallyChannelUsers()` 單次聚合、
> 兩處改用（`getMetricsSnapshot`／`sendChannelUserCounts`，後者連帶消除 per-loop `countSquarePlayers()`
> 重複掃描）。② **logger 繞過已修**：`net/udp.ts`（4 處 `console.warn(JSON.stringify…)`）與 `config.ts`（手刻 JSON
> warn、不消毒控制字元）改經 shared `createLogger`（`BNB_LOG_FORMAT` 現讀現用；控制字元消毒；與 phase 93
> 測試行為一致）；`server.ts` log event 正規化 snake_case（`map_tile_grids_loaded`）。③ **缺失／防禦縱深已補**：
> `tryReadPasswordJoin` 與 create 同一正規化（消除 join 側 control-char 永遠配不到 stored password 的邊界）；
> market／guild keyword 去 C0/DEL 控制字元（`stripControlChars` 共享 helper）；coupon code 含控制字元直接回 `NotFound(6)`
> （**不** strip-then-match，避免兌換到「不同」coupon）；新增 `stripControlChars`
> ／`containsControlChars`（`util/text.ts`）。④ **查證為安全（零變更，僅記錄）**：
> coupon/gift/market/gacha/purchase/exchange 全部 add-path 已有 `maxInventoryItems` 上限；`reclaimExpiredMarketListings`
> ／cancel give-back 路徑刻意不擋（不得毀玩家物品）；LIKE 全部 `escapeLike`＋`ESCAPE '\'`；動態 RegExp 僅
> chat filter（全跳脫＋512 詞/32Ki 上限）；`Number()` 全部 `^\d+$`／`/^-?\d+$/` 守衛或拒絕式驗證；`shop.ts`
> resell BigInt→Number 已有 `MAX_U32` 預檢；`adminCli requireInt` 有 safe-integer 檢查；IPv4 parser 有
> regex＋range 檢查；`as any`／`@ts-ignore`／`Math.random`／TODO 全 **0**（且有 inventory 守衛測試）；索引 IP
> 皆為 RFC1918 文件範例；`.env.example` 為唯一 env 範本、0 個 secrets；metrics 只輸出數值、`/metrics` Bearer
> 有 timingSafeEqual；`sessionsByAuthKey` 有界且有 unindex 清理。⑤ **`tsc --noEmit` 0 錯誤**；**`bun test` 全新重跑 442 pass／0 fail／2,325,908
>  expects／12 檔**
> ；coverage（lcov 重生）**94.43% line（23,722/25,120）／97.13% function（1,352/1,392）／files＝38**（DA:0 1,
> 395→1,398 行／20 檔，`udp.ts` 37→40——+3 未覆蓋行為 world-less socket-error/sweep 防禦臂）；src LOC **36,958**
> （39 檔）／test LOC **52,107**；**新增 Phase 226 守衛**（`defensive_branches.test.ts` +4 例）。**實機冒煙 7/7 PASS**
> （ports `34990`-`34995`／metrics `34996`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；SIGTERM
> 乾淨停機、埠全關閉、臨時 DB `0600` 已刪）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe
> 端對端／官方 SSO／金流／Docker daemon——與 `docs/inventory/I_ENV_LIMITS.md` §I 相同。**CI**：commit `93b4d43`
> （feat，11 files／+131−31）→ **CI run 48984353975 success**；docs commit `2abb1b9` → **CI run 48986487294 success**
> 。**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #148 戳、
> 本文件 #148 段／§A／§B／§C／§I 更正、`EXHAUSTIVE_INVENTORY` #148 row／§H 測試列／§I-2 e2e 行數。

### #147（2026-12-12）

> **2026-12-12 第六十九輪 DA:0 行枚舉分類＋覆蓋率補測＋docs 重組（`#147`，超越下文各歷史戳記）：**
> 使用者指示枚舉分類全部 lcov `DA:0` 行並補齊可測者，再「仔細整理各 md，並使用更乾淨更易讀的方式來寫 server；
> 完畢後再確認是否真的完整且無誤無疑慮並做整理」。**結果**：lcov `DA:0` **1,476 行／21 檔 → 1,395 行／20 檔**
> （`spritePng.ts` 72→10、`net/session.ts` 8→0 已自清單移除、`catalogs.ts` 2→1、`smokeProbe.ts` 57→47）。**新增 7 個測試檔**
> （Phase 215 `admin_cli_assets`／Phase 216 `admin_cli_maintenance`／Phase 217+224 `defensive_branches`
> ／Phase 219+222 `sprite_png`／Phase 220+223 `smoke_probe`／Phase 221 `make_multisvr`／Phase 225 `session_guards`）；
> e2e 追加 Phase 213（C→S 74／97／106／324）／Phase 214（guild-mark 購買同事務）／Phase 218（shop
> 公開聊天僅回 echo 給發送者）；**零 src 變更**。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **438 pass／0 fail／2,325,895 expects／12 檔**
> ；coverage（lcov 重生）**94.44% line（23,712/25,107）／97.19% function（1,349/1,388）／files＝38**；src LOC **36,907**
> ／test LOC **50,413→52,058**。**docs 全面重組**：根 README／server README（新增目錄導覽＋Verification
> status 段）現況段改寫；`AUDIT_LOG.md`
> ／`EXHAUSTIVE_INVENTORY.md`／本文件／`packets/09`／`00_INDEX`／`PACKET_PROTOCOL.md` 依 CJK 句界重排（內容
> whitespace 正規化後逐 byte 對帳，0 字元遺失），新增閱讀指引與目錄。**實機冒煙 7/7 PASS**（全新臨時實例
> ports `33990`-`33995`／metrics `33996`：UDP `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）、
> channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、`/health` 200（36 B）；
> SIGTERM 乾淨停機、埠全關閉、臨時 DB `0600` 已刪）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe
> 端對端／官方 SSO／金流／Docker daemon／官方營運資料／GameGuard——與 `docs/inventory/I_ENV_LIMITS.md` §I 相同。
> 歷史戳記原貌保留。

### 第六十八輪（2026-12-12）

> **2026-12-12 第六十八輪 DB schema↔查詢↔索引覆蓋盤點（超越下文歷史戳記）：** 使用者再次指示同題盤點。**新角度＝DB 查詢↔索引覆蓋面機械盤點（EXPLAIN QUERY
> PLAN 實測）**。**結果（1 項真缺失已修）**：① `guilds.master_id` 為 schema
> 中**唯一無 leftmost 覆蓋之 FK 欄**（17 FK 中 16 條
> CASCADE 由 Phase 195 守衛保證左端覆蓋；`master_id` 為 NO ACTION 非 CASCADE——`#121` 之「不適用 CASCADE 守衛」裁定**維持**）；
> `deleteAccount` 預檢 `SELECT id, name FROM guilds WHERE master_id = ? LIMIT 1` 對每個擁有角色各執行一次，實測
> `EXPLAIN QUERY PLAN`＝`SCAN guilds`——`schema.sql` 新增 **`idx_guilds_master_id`**（file-level
> `CREATE INDEX`；`master_id` 為 guilds 原始欄位，fresh／legacy DB 每次啟動皆建）。②
> **EXPLAIN QUERY PLAN 全量覆核（fresh
> in-memory）**：hot path 全走索引——reclaim-expired／market 列表→
> `idx_market_listings_status_expires`（status=0
> 前綴即活躍子集）、seller-active→`idx_market_listings_seller_status`、equipped→`idx_inventory_char_id`、item_id
> sweep／unequip-by-item→`idx_inventory_char_item`、guild rank／leaderboard→`idx_guilds_points`、
> member-count→`idx_characters_guild_id`（covering）、couples→MULTI-INDEX OR（UNIQUE autoindex ×2）、
> memos／gifts／basket／guild_posts／guild_requests／quests／macros／accounts／coupons 全 leftmost；market 列表
> `USE TEMP B-TREE FOR ORDER BY`（`ORDER BY` 動態 switch）為可接受殘差。③ **FK 17 欄左端覆蓋 17/17**。④ **連帶修正**：
> `tests/protocol_inventory.test.ts` Phase 192 註解＋file-level `CREATE INDEX` 19→**20**；
> `tests/e2e_server.test.ts` Phase 46 in-memory `idx_%` 21→**22**（註解同步）、Phase 71 legacy
> fresh-migration `idx_%` 21→**22**；`packets/09` SQLite 口徑同步（18 表／**20** 個 file-level 索引／**22**
> 個執行期索引）。⑤ `tsc` **0 錯誤**；`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**（expects 不變）；fresh DB
> **22** `idx_*`／`integrity_check=ok`／`fk_check` 空／`schema_version=3`；legacy Phase-0 `reports` 形狀 DB
> 開機正常：**21** `idx_*`（`idx_reports_reporter_id` 正確跳過、`idx_guilds_master_id` 正確建立）。⑥ **實機冒煙 7/7
> PASS**（全新臨時實例 ports `31990`-`31995`／metrics `32000`；UDP `030002b3`、4×TCP ver=34（login ssdSync
> `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、
> DB `0600`；SIGTERM 乾淨停機、臨時 DB 已刪）；audit.py **17 files／1,147 rows／0 broken**。⑦
> **真變更＝`schema.sql` +1
> 索引＋test 斷言 3 處更名（liter 21→22 ×2、Phase 192 19→20）＋docs；零 src TS 變更、零行為變更**。詳見 `docs/AUDIT_LOG.md`
> （#146）與 `docs/EXHAUSTIVE_INVENTORY.md`（#146 row）。**CI**：commit `22a8b31`（9 files／+37−12）→ **CI run
> 48969531018 success**

### 第六十七輪（2026-12-12）

> **2026-12-12 第六十七輪 README env 表↔src DEFAULT_* 三方核對＋docs § 交叉引用機械對帳（超越下文歷史戳記）：** 使用者再次指示同題盤點。
> **新角度＝文件內部一致性**。**結果（0 缺陷）**：① `server/README.md` env 表 **51 rows／52 keys** 與 `config.ts`／
> `DEFAULT_ECONOMY_CONFIG` 實際預設**51/51 一致、0 漂移**（38 條機械核對＋13 條人工對源碼行確認）；② `.env.example` dev 預設 ↔
> README 一致、Dockerfile production 覆蓋全為文件化刻意覆蓋；③ docs 內部 `§[A-Z]-N` 交叉引用全掃——**16 個唯一編號引用全部可解析、0 斷鏈**；④
> Docker daemon 再確認不存在（§I 維持）；⑤ `tsc` **0 錯誤**；`bun test` 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；
> `check-config` **Config OK**（fxAssets 12/12）；audit.py **17 files／1,146 rows／0 broken**；實機冒煙 **7/7
> PASS**（ports `30990`-`30995`／metrics `31000`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；
> DB `0600`）。**0 src／0 test 變更**。**CI**：commit `a25855a`（7 files／+29−10）→ **CI run 48967138997
> success**。詳見 `docs/AUDIT_LOG.md`（#145）與 `docs/EXHAUSTIVE_INVENTORY.md`。

### 第六十六輪（2026-12-12）

> **2026-12-12 第六十六輪 倉庫衛生／分支全量對帳／二進位資產完整性閉環（超越下文歷史戳記）：**
> 使用者再次指示同題盤點。**新角度＝倉庫衛生與分支累計對帳**。**結果（0 缺陷）**：
> ① `CA.exe.c` **796,228 行／32,625 markers** 與文件口徑一致；② `CA.exe` 5,244,882 B／`EmoTE.idd` 86,922,520 B
> 等二進位資產大小吻合；③ `makeMultisvr` 新鮮實跑 md5 **`4e1c25676a29b336c8c0bbf9ee9a9d76`** 與追蹤檔
> `server/data/multisvr.local.ssd` **逐位元組一致**（可重現 build）；④ `git ls-files --eol` **0 CRLF**（75 text
> lf／33 binary）；`.gitattributes` 二進位＋LF 治理完整；⑤ 分支累計 `master...HEAD`＝**127 commits／65
> files／+6,890−635／0 二進位工件入庫**；106 MB `.git`（garbage 0）；⑥ 工作樹無散落工件（僅 ignored coverage 1.
> 1
> M／node_modules 47 M）；⑦ `tsc` **0 錯誤**；`bun test` 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；audit.py
> **17 files／1,145 rows／0 broken**；實機冒煙 **7/7 PASS**（ports `29990`-`29995`／metrics `30000`；anon
> `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`）。**0 src／0 test 變更**。**CI**：commit
> `fc8f450`（7 files／+29−10）→ **CI run 48966307052 success**。詳見 `docs/AUDIT_LOG.md`（#144）與
> `docs/EXHAUSTIVE_INVENTORY.md`。

### 第六十五輪（2026-12-12）

> **2026-12-12 第六十五輪 供應鏈／build／env 閉環機械複核（超越下文歷史戳記）：** 使用者再次指示同題盤點。**新角度＝供應鏈與 build/env 閉環**
> 。**結果（0
> 缺陷）**：① CI 兩顆釘選 SHA 活體複驗存在且與 ci.yml 一致（`actions/checkout@11d5960a…` v4
> `backport fixes to releases-v4 (#2524)`／`oven-sh/setup-bun@0c5077e5…` v2.2.0）；② `bun.lock` **28/28
> sha512**、乾淨目錄 `--frozen-lockfile` 安裝成功、`bun audit` **0 vulnerabilities（28 packages）**、唯一 r
> untime
> dep＝`iconv-lite`；③ `.env.example` **52/52** 全被 src 消費、compose 51 keys 全 consumed、Dockerfile ENV ⊆
> src、docs↔src `BNB_*` 雙向閉環（僅文件化例外）；④ Docker HEALTHCHECK 探針位元組與 `LOGIN_PROBE_REQUEST/RESPONSE` 一致、
> compose 埠＝Dockerfile EXPOSE；⑤ 敏感檔／憑證／TODO／`as any` 全 0；⑥ git fsck exit 0；⑦ `tsc` **0 錯誤**、
> `bun test`
> 新鮮重跑 **331 pass／2,325,321 expects／5 檔**、`check-config` **Config OK**；實機冒煙 **7/7 PASS**（ports `28990`
> -`28995`／metrics `29000`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`）。**0 src／0
> test 變更**；Docker daemon 不存在——HEALTHCHECK 未經 daemon 實跑（**不宣稱**）。**CI**：commit `9baca91`（7
> files／+31−10）→ **CI run 48965634798 success**。詳見 `docs/AUDIT_LOG.md`（#143）與
> `docs/EXHAUSTIVE_INVENTORY.md`。

### 第六十四輪（2026-12-12）

> **2026-12-12 第六十四輪 全庫盤點收尾＋570 地圖 2.5D 全量渲染實測（超越下文歷史戳記）：**
> 使用者再次指示同題盤點。**新角度＝真正關閉 §C-14／§E-7／§I-3「官方
> 570 地圖完整渲染未重做」缺口**——前輪僅驗證 pack/表結構與 3 張代表圖，本輪對全部
> `Fx:Map/*` 逐一 2.5D 實渲。**結果**：
> `renderMapTexturedFromAssets(..., { drawItems: true })` 遍歷 `export-map-catalog` 570 筆——**570/570 成功、
> `missingSprites` 全空、9,958 次 tile sprite 解析、3,852 固定道具全部繪製（0 failures；510.7 s）**；
> `inspect-assets --all-maps` 重跑 **0 errors／0 warnings**（570/570 CRC/parse OK；569×15×13＋`Square01`
> 49×37；minSpawns 1／maxSpawns 8）；`inspect-assets --deep` 重跑 **0 errors／0 warnings**（12,351/12,351
> outer CRC、576/576 加密檔、973/973 `mapTileLeavesOk`、11,452 sprites、40/40 fixed items、PACK0001 12/12、5/5
> Cx*.fft、4/4 .ssd）；`export-map-catalog` **570/570**。**全庫機械複核**：`tsc --noEmit` **0 錯誤**；`bun test`
> 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；audit.py **17 files／1,143 rows／0 broken**；README 快速開始殘留 #130
> 舊值（313 pass）**已更正**；實機冒煙 **7/7 PASS**（ports `27990`-`27995`／metrics `28000`；anon `/metrics` **401**；
> Bearer prom 恰 **43** `# TYPE`；DB `0600`）。**0 src／0 test 變更**；
> 剩餘未完成項全數為環境性或設計性（Windows 實機／官方
> SSO／金流／**Docker daemon 不存在**／官方營運資料／GameGuard／KR／CN／GM）——**不宣稱完成**。**CI**：commit `1b90bb5`（7
> files／+29−11）→ **CI run 48964436404 success**。詳見 `docs/AUDIT_LOG.md`（#142）與
> `docs/EXHAUSTIVE_INVENTORY.md`。

### 第六十三輪（2026-12-12）

> **2026-12-12 第六十三輪 Mode 0 Connect frame 契約閉環（超越下文歷史戳記）：** 使用者再次指示同題盤點。**新角度＝Mode 0 Connect frame（
> `encodeConnectFrame`／`tryDecodeConnectFrame`，handshake 首封包）逐 byte 契約機械窮舉**——完成 framing 家族全模式釘死（Mode
> 0 #141／Mode 1 #140／Mode 2/3 RX #138）。Wire format（**無 length mask，RAW u16 big-endian**，與 Mode 1/2 對照）
> ：`[lead, lenHi, lenLo, ...payload]`，scSeq≠0 時**首 payload byte 經 `sboxEnc(initKey, ·)`**。① **encoder
> 輸入驗證**：initKey −1／16／1.5／NaN → RangeError；payload 0／0x10000 → RangeError；1／0xffff OK。② **wire
> layout**（payload {1,5,300 B} × key {0,7,15}）：`frame.length === 3+len`；byte 0＝
> `computeLeadByte(SC_LEAD_BASE,…)`；byte 1..2＝RAW big-endian len（**無 mask**）；byte 3＝
> `sboxEnc(key, payload[0])`；其餘 verbatim。③ **scSeq=0 特例**：全文無 sbox。④ **decoder**：round-trip（兩 seq
> regime）；n < 3+len 皆回 `null`（不 premature）；零長度 → **FramingError**；lead=0x00 → initKey 167>15 →
> **FramingError**。⑤ **sbox 互逆**：key{0,1,7,8,15}×256 `sboxDec(k, sboxEnc(k, b)) === b`；key 16／1.5 →
> RangeError。⑥ **`ServerFrameCodec.encodeConnect`**：latch（二次 → `/already encoded/`）；scSeq += 3；
> sessionKey 換新（下一 Mode 3 lead 以新 key、scSeq+3 導出——已測）。⑦ **注入式負向控制**：首 byte sbox 短路（
> `out[3] = payload[0]!`）→ Phase 212 **FAIL** → 還原 → **PASS**。**0 真缺陷、src 零變更**；**新增 Phase 212 守衛**（
> `tests/crypto_codec.test.ts` +100 net 行）；**331 pass／2,325,321 expects／5 檔**；coverage（lcov 重生）
> **93.01% line（23,352/25,107，＋2 行）／96.03% function（1,330/1,385）／files＝38**（`framing.ts`
> **228/234＝97.44% line**）；src LOC **36,907**／test LOC **50,312→50,412**；**實機冒煙 7/7 PASS**（ports
> `26990`-`26995`／metrics `27000`）；**CI**：commit `d82e74e`（7 files／+126−6）→ **CI run 48962217304
> success**。詳見 `docs/AUDIT_LOG.md`（#141）與 `docs/EXHAUSTIVE_INVENTORY.md`。

### 第六十二輪（2026-12-12）

> **2026-12-12 第六十二輪 Mode 1（CRC-32，reserved）framing encoder 契約閉環（超越下文歷史戳記）：**
> 使用者再次指示同題盤點。**新角度＝Mode 1
> general frame encoder（`src/crypto/framing.ts` `encodeGeneralFrame` mode=1；reserved/legacy，CA.exe
> 相容面）機械窮舉**——server 本身不送 Mode 1（server TX＝Mode 3；client TX＝Mode 2），encoder 保
> 留但先前零直接驗證（Phase 211 原為
> #139 初稿誤列、當時依紀律回退，本輪正式落地）。① **wire layout 全釘死**（7 種 payload 尺寸：
> **0／1／6／255／256／1024／65,535**＝u16 邊界；
> seq=43、sessionKey=9）：`frame.length === 8 + len`；byte 0＝`computeLeadByte(CS_LEAD_BASE,…)`；byte 1＝pad
> byte 原樣回填（default 0 與非零 `0xee` 皆驗）；byte 2..3＝`(len ^ LEN_MASK_16) & 0xffff` big-endian；
> cipher＝
> `xorCbcDecrypt` 逐 byte 還原 payload；trailing 4 B CRC-32 **big-endian**＝`crc32(seq, payload)`。②
> **boundary**：0xffff OK；**0x10000 → RangeError**（mode 1 與 mode 2 同一 u16 邊界）。③ **cross-mode
> consistency**：Mode 1↔Mode 2 lead／pad／maskedLen／cipher 全同，僅 trailer 不同（4 B CRC-32 vs 1 B CRC-8）。④
> **load-bearing CRC-32**：seed=0 與 seed=seq 結果不同（非 vacuous）＋單 bit payload 翻轉可被偵測。⑤
> **注入式負向控制**：
> `dv.setUint32(4 + len, crc32(seq, payload), false)` → `crc32(0, payload)` → Phase 211 **FAIL** → 還原
> → **PASS**。**0 真缺陷、src 零變更**；**新增 Phase 211 守衛**（`tests/crypto_codec.test.ts` +58 net 行）；**330
> pass／2,323,025 expects／5 檔**；coverage（lcov 重生）**93.00% line（23,350/25,107，＋11 行）／96.03%
> function（1,330/1,385）／files＝38**（`framing.ts` **226/234＝96.58% line**）；src LOC **36,907**／test LOC
> **50,254→50,312**；**實機冒煙 7/7 PASS**（ports `25990`-`25995`／metrics `26000`）；**CI**：commit `5c2ea53`（7
> files／+82−6）→ **CI run 48961098669 success**。詳見 `docs/AUDIT_LOG.md`（#140）與
> `docs/EXHAUSTIVE_INVENTORY.md`。

### 第六十一輪（2026-12-12）

> **2026-12-12 第六十一輪 adminCli GM console arity／flags 契約閉環（超越下文歷史戳記）：**
> 使用者再次指示同題盤點。**新角度＝
> `src/tools/adminCli.ts`（2,279 行）GM/admin console arity／flags 五層閉環機械窮舉**——HELP 文本（操作員所讀）↔ dispatch
> switch（實際執行）↔ `COMMAND_MAX_POSITIONAL`（arity 上限；防 `ban alice 12` 少寫 `--hours` 變永久封禁）↔ per-command
> `COMMAND_FLAGS` allow-list（防拼寫錯誤旗標被靜默忽略）↔ 全域 `VALUE_FLAGS`（31）／`BOOLEAN_FLAGS`（17）。① **機械交叉核對（萃取自
> src）**：HELP 條目 **44**＝ dispatch targets **45**（−`help`）；`COMMAND_MAX_POSITIONAL` **43 keys** 全數對映
> dispatch target（排除 `send-memo` variadic join、`help`）、**0 死鍵／0 未派發**；`COMMAND_FLAGS` **14** 個命令 keys
> 全為真命令；VALUE（31）∩BOOLEAN（17）＝**∅**；allow-list ⊆ VALUE∪BOOLEAN；每個 VALUE/BOOLEAN
> flag（唯一例外：通用 BOOLEAN
> `--help`）至少被一命令使用；**HELP 文件與 allow-list 精確一致**。② **新增 Phase 210 守衛**（
> `tests/admin_cli_contract.test.ts`，+185 行）：文本萃取式契約斷言（anti-vacuous）＋in-memory
> `GameDatabase(":memory:", { seedWelcomeCoupon: false })` 行為探針（`stats` 成功路徑；`--` 分隔後 arity 仍強制；
> `give-lucci` `12.5`／`0x10`／超大整數 → deterministic `Invalid integer`；`send-memo` 缺 body →
> `Usage: send-memo…`；`--force=yes` → `does not accept a value`）。③ **注入式負向控制**：`ban` allow-list 注入未文件化
> `--bogusflag` → **2 個子檢核 FAIL**（「COMMAND_FLAGS keys are real commands; flags exist in VALUE/BOOLEAN
> sets; sets are disjoint」＋「HELP documentation matches the per-command flag allow-lists exactly」）→ 還原
> → **PASS**（9 pass）。④ **誠實註記**：本輪初稿曾誤把 Mode 1（CRC-32，reserved）framing encoder
> 契約併入同輪（Phase 211，append
> `tests/crypto_codec.test.ts`）——依「一輪至多一個新角度」之紀律已**整體回退**（
> `git checkout -- server/tests/crypto_codec.test.ts`）；Mode 1 encoder 面留待下一輪。
> **0 真缺陷、src 零變更**；**329
> pass / 2,322,941 expects / 5 檔**；coverage（lcov 重生）**92.96% line（23,339/25,107，＋2 行）／96.03%
> function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC **50,069→50,254**；**實機冒煙 7/7
> PASS**（ports `24990`-`24995`／metrics `25000`）；**CI**：commit `4cbf7ec`（7 files／+207−5）→ **CI run
> 48959505695 success**。詳見 `docs/AUDIT_LOG.md`（#139）與 `docs/EXHAUSTIVE_INVENTORY.md`。

### 第六十輪（2026-12-12）

> **2026-12-12 第六十輪 framing 分片窮舉（超越下文歷史戳記）：** 使用者再次指示同題盤點。**新角度＝TCP framing 分片完整性機械窮舉**
> （
> `src/crypto/framing.ts`）：① **2-way split 全窮舉**（payload 2/5/64/300 B；每個 i=1..frameLen−1；首 feed 0 包、次
> feed 恰 1 包、逐 byte 相同）；② **byte-at-a-time** 餵入恰解碼一次；③ **seam-split 全窮舉**（2 包拼接；跨兩 feed
> 恆 2 包、順序正確）；④
> **RX buffer 262,145 B 入口即拒**（`FramingError`）；⑤ **CRC-8 load-bearing**（wire CRC／payload bit 翻轉 →
> `FramingError`）；⑥ **lead-byte 雙射**（k=0..15）；⑦ **garbage → FramingError**（永不 TypeError
> /RangeError/靜默）
> ；⑧ 實作核對（mode 0/1/2/3、seq `>>>0` 回繞、`MAX_RX_PACKET_LEN`=131,070、`MAX_RX_BUFFER_BYTES`=262,144、Connect
> key 0..15）；⑨ **注入式負向控制**（C→S CRC 短路 → **FAIL** → 還原 → **PASS**）；**誠實註記**：15-bit mask
> 注入在小 payload
> 不可觀測、未作負向控制。**0 真缺陷、src 零變更**；**新增 Phase 209 守衛**（`tests/crypto_codec.test.ts` +137 行）；
> **320 pass /
> 2,322,457 expects / 4 檔**；coverage **92.95% line／96.03% function／files＝38**；src LOC **36,907**／test
> LOC **49,932→50,069**；**實機冒煙 7/7 PASS**（ports `23990`-`23995`／metrics `24000`）；**CI**：commit
> `a10eeea`（7 files／+166−6）→ **CI run 48957552408 success**。詳見 `docs/AUDIT_LOG.md`（#138）與
> `docs/EXHAUSTIVE_INVENTORY.md`。

### 第五十九輪（2026-12-12）

> **2026-12-12 第五十九輪 SQLite／CP950 全盤（超越下文歷史戳記）：** 使用者再次指示同題盤點。**新角度＝SQLite 寫入路徑機械閉環＋CP950 全字元窮舉**
> ：①
> **SQLite pragmas 全核對**（`busy_timeout`＝`clampInt(100..60,000)`／`foreign_keys = ON`（bun:sqlite 預設
> OFF——缺則 REFERENCES 裝飾化）／`journal_mode = WAL`／`table_info` 識別子 regex）；②
> **DB＋`-wal`＋`-shm` chmod
> 0600**（two-pass、Windows umask 對策）；③ **CP950 全字元窮舉守衛（Phase 208）**：`encodeCp950`×
> **1,114,112 code
> point** 全不 throw、1..2 B／cp；非替代 round-trip 精確；`bytes ≤ utf16Units×2` 不變量；**注入式負向控制**（強制 `0x3F`）→
> **FAIL** → 還原 → **PASS**；單一測試 **2,241,889 expects**；④
> **metrics prom cardinality 恆定**（值全純數字＋4 個靜態
> `service=` label——無使用者資料）。**0 真缺陷、src 零變更**；**319 pass / 2,321,173 expects / 4 檔**；coverage
> 不變（92.91% line／96.03% function／files＝38）；src LOC **36,907**／test LOC **49,860→49,932**／e2e
> **46,687**；**實機冒煙 7/7 PASS**（ports `22990`-`22995`／metrics `23000`）；**CI**：commit `db020a5`（7
> files／+97−6）→ **CI run 48956375491 success**。詳見 `docs/AUDIT_LOG.md`（#137）與
> `docs/EXHAUSTIVE_INVENTORY.md`。

### 第五十八輪（2026-12-12）

> **2026-12-12 第五十八輪跨服務 opcode 作用域（超越下文歷史戳記）：** 使用者再次指示同題盤點。**新角度＝cross-service opcode scope
> 完整性（router gate 機械閉環）**：① `isOpcodeAllowedForService` 四 socket 全語義重導（login 白名單／LOGIN_ONLY 阻擋／channel
> `!==37&&!SQUARE_ONLY`／shop `388/389`＋`74..199` 排除 `105/106`／square `37/388`＋`74..199` 排除
> `76/105/106`）——**235 unique case 逐一核對：0 dead case**；② LOGIN_ONLY ⊆ LOGIN_SERVICE；③ SQUARE_ONLY ∩
> LOGIN_SERVICE＝∅；④ PRE_AUTH 27 opcode 全有 switch 分支；⑤ LOGIN_ONLY 憑證 opcode（2/3/4/31/34/35）在
> channel/shop/square **全不可達**；⑥ **實作忠實度斷言**：router.ts 9 個 gate snippet 原站位——**注入 SQUARE_ONLY→login
> 洩漏** → Phase 207 **FAIL** → 還原 → **PASS**；⑦ 遙測 no-op case 附 TW/KR/CN 區域註解、零狀態變更；⑧ **C→S 37 shop
> 交接**＝login-issued 31-bit CSPRNG authKey＋TTL＋ban 重查＋duplicate-token 清理＋all-or-nothing；⑨ **C→S 6
> session re-auth** 同型安全；⑩ 預認證 handler 全速率限制（IP 滑動窗有界）——**帳號枚舉/註冊洪水面有界**；⑪ **UDP
> relay**（MSG_TRUNC＋大小界＋雙端 token＋IP 匹配＋同房間＋TTL sweep）——**中繼濫用面有界**。**0 真缺陷、src 零變更**；**新增 Phase 207
> 守衛**（`tests/protocol_inventory.test.ts` +103 行；16 個 per-service 語義探針＋fidelity snippets＋注入式負向控制）；
> **318 pass / 79,284 expects / 4 檔**（＋1 test）；coverage 不變（92.91% line／96.03% function／files＝38）；src
> LOC **36,907**／test LOC **49,757→49,860**／e2e **46,687**；**實機冒煙 7/7 PASS**（ports `21990`-`21995`
> ／metrics `22000`）；**CI**：commit `e4e7056`（7 files／+133−5）→ **CI run 48955210314 success**。詳見
> `docs/AUDIT_LOG.md`（#136）與 `docs/EXHAUSTIVE_INVENTORY.md`。

### 第五十七輪（2026-12-12）

> **2026-12-12 第五十七輪再確認收尾（超越下文歷史戳記）：** 使用者再次指示同題盤點。**新角度＝再確認收尾（meta 級交叉核對）**
> ——逐項重查上輪未落結論的子系統：①
> **setTimeout 全生命週期**（8 站——matchTimeout/matchReturn/matchForceReturn/matchLoad/fuse/drain/smoke 全部
> `unref?.()`＋teardown 路徑全 `clearTimeout`＋callback 全 try/catch——**定時器漏洞 0**）；②
> **sessions 上下限**（
> `BNB_MAX_CONNECTIONS`＝**2048**／`BNB_MAX_CONNECTIONS_PER_IP`＝**64**——socket-open 拒絕＋
> `tcpConnectionsRejected` metric——**洪泛面有界**）；③ **`sessionsByAuthKey`** bucket 同步／懶清理；④
> **authTokens
> 雙重有界**（`MAX_AUTH_TOKENS`＝**16,384**＋TTL 24h＋active-aware 淘汰；`allocateAuthKey` **CSPRNG 31-bit＋0
> 排除＋唯一性檢查×64**）；⑤ **FIFO dispatch 鏈無 rejection 滯留**（`.then(run, run)`＋末端 catch）；⑥
> **signal handlers
> 冪等**（`stopping` flag）；⑦ **BigInt↔JSON**（logger replacer `bigint→String`＋雙層 fallback）；⑧
> **per-packet
> `.on(`＝0**；⑨ **metrics HTTP**（GET/HEAD only；405／400／404／401；`/health` 未授權最小 payload）；⑩ **
> `readFileCappedSync`**＝stat-先-讀（全 14 站、0 每封包呼叫）；⑪ **`PacketWriter.zeros()`**＝測試專用
> helper（18 站＋負向覆蓋）
> ——**非死碼**；⑫ **`readFileCappedSync` 頻率**——啟動/資產路徑 only。**0 新問題／0 src／0 test 變更**。
> **實機冒煙 7/7
> PASS**（全新臨時實例 ports `20990`-`20995`／metrics `21000`；anon `/metrics` **401**；Bearer prom **43
> `# TYPE`**）。**CI**：`aff54ba` → run **48953783415 success**；backfill `7ccc043` → run **48954079122
> success**。**未竟項（環境限制，不宣稱完成）**：Windows CA.exe E2E／官方 SSO／金流／Docker daemon／G
> ameGuard／KR／CN／GM。詳見
> `docs/AUDIT_LOG.md`（#135）與 `docs/EXHAUSTIVE_INVENTORY.md`（#135 row）。

### 第五十六輪（2026-12-12）

> **2026-12-12 第五十六輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**rate-limit IP tracker 表有界性／TX 回壓／setInterval
> 生命週期／wiring 內部錯誤外洩面／metrics 洩資訊面／normIp IPv6 zone-id／regex ReDoS 全量掃描／`==` 鬆散相等／router switch 重複
> case／SQL schema NOCASE／env regex 雙守衛／分頁 OFFSET 界**）。① **rate-limit IP tracker 表全有界**（
> `setBoundedIpWindow` 兩段式：TTL filter→`MAX_IP_RATE_TRACKERS` 上界→強制淘汰；空窗自動 delete）——多 IP 洪泛記憶體面 **0**。②
> **TX 回壓有界**：`MAX_PENDING_TX_BYTES`＝4 MiB，超限 `session.close()`。③ **setInterval 全 `unref()`
> ＋gracefulStop `clearInterval` 配對**＋全 try/catch——**定時器漏洞 0**。④ **wiring 無內部錯誤外洩 S→C**（`err.message`
> 從未寫入 payload）。⑤ **metrics 僅計數器/gauge**（`bnb_auth_tokens`＝活躍數；無 path/file/secret label）；空
> token＝刻意無驗證（loopback 預設＋非 loopback operator 啟動警告——**非 fail-open，operator-visible**）。⑥ **`normIp`
> IPv6 zone-id 不剝除**——kernel 隨介面一致、最壞 fail-closed；裁定不修。⑦ **regex 全量 1,234 支、巢狀量詞 0 命中**。⑧ **`==`/`!=`
> 鬆散相等全庫 0 處真比較**。⑨ **router switch 235 unique case（max=394、0 重複）**；⑩ **SQL schema**：
> `UNIQUE COLLATE NOCASE`＋FK cascade＋**21 索引**（inventory／market／gifts／memos／guild_posts 全熱路徑）。⑪ **env
> regex 雙守衛**（`1e999`→Infinity 被 `Number.isFinite` 再攔；範圍外→fallback＋`warnConfig`）。⑫ 分頁
> page≤10⁶／size≤500 → max OFFSET 5×10⁸。⑬ **新增 Phase 206 守衛**（+38 行）：router dispatcher 完整性（全 `case N:`
> 無重複且 ≤ 394）；**檔案級注入負向控制**（追加重複 `case 13:` → **FAIL** → 還原 → **PASS**）。⑭ **驗證（全新實跑）**：`tsc` **0 錯誤**；
> `bun test` **317 pass / 0 fail / 79,172 expects / 4 檔**（+1 test／+8 expects）；coverage（lcov 重生）
> **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**（不變）／test LOC
> **49,719→49,757**／e2e **46,687**。⑮ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19990`-`19995`／metrics `20000`）。⑯
> **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon——與 §I 相同。⑰ **結論：0 真缺陷（src 未動）；新增
> Phase 206 守衛；唯一變更＝測試 1 檔（+38 行）；剩餘未知全為環境性設計性，非缺失**。⑱ **CI**：commit `aff54ba`（7 files／+73−5）→ **CI
> run 48953783415 success**。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#134）與 `docs/AUDIT_LOG.md`。

### 第五十五輪（2026-12-12）

> **2026-12-12 第五十五輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**CSPRNG/安全隨機面／timing side-channel／locale 相依字串
> API／排序比較子正確性／空 catch 分診／async FIFO dispatch 鏈／money math 整數截斷／SQL 排序白名單／router switch 重複 case／TS
> 跳脫面／Docker 加固／秘密掃描／依賴面**）。① **CSPRNG 全覆蓋**：`Math.random` **0 站**（`allocateAuthKey` 31-bit CSPRNG＋跨
> session 唯一性檢查；`node:crypto randomInt` 加權轉蛋池；`crypto.randomUUID`；`randomBytes(4)`）。② **timing
> side-channel**：metrics Bearer `timingSafeEqual(sha256 digest)`（等長常數時間）；in-game `authKey` 為 CSPRNG
> 房客鍵——非缺陷。③ **locale 相依字串 API 全 0 站**（`localeCompare`／`toLocale*`）；**排序比較子全減法、0 布林回傳**。④ **空 catch 26
> 站全標註 best-effort/close-race**，無吞真 bug 之空 catch。⑤ **async FIFO dispatch 鏈健壯**：
> `dispatchChain.then(run, run)`＋尾端 `.catch`＋`MAX_DISPATCH_QUEUE_DEPTH` flood 斷線；handler throw→
> `onError`；`onError` 再擲出亦吞——懸空鏈 **0**；`dispatchClientPacket` 僅 server.ts data 回調一處註冊。⑥ **money math
> 全整數截斷**（`applyMatchReward` clampInt Math.trunc；settlement `Math.round`＋0xffffffff 飽和；
> `market tax = Math.floor((price*bps)/10_000)`，乘積 ≤ 2.1e13 ≪ 2^53）——**累積浮點漂移 0**。⑦ **SQL 排序白名單**：
> `marketOrderClause(sortType)` switch 字面值；`json_each(?)` 單綁參數；**208 `.query` 全參數化**（2 站識別字白名單）。⑧
> **router switch 0 重複 case**；**TS 跳脫面全 0 站**（`@ts-ignore`／`@ts-expect-error`／`@ts-nocheck`／`as any`／
> `eslint-disable`）。⑨ **Docker 加固完整**（non-root `bun`、`read_only` rootfs、`no-new-privileges`、
> `cap_drop: ALL`、`pids_limit=256`／`mem_limit=512m`、HEALTHCHECK TCP＋UDP 雙探針、compose `:ro` 掛載）；**
> `config.example.json` 全量通過 `parseExternalConfigJson`**（economy 46 key 白名單＋型別/範圍驗證）；**deps＝
> `iconv-lite@0.7.3` 鎖定**。⑩ **新增 Phase 205 守衛**（+53 行）：14 條禁令——`Math.random(`／
> `createHash("md5"|"sha1")`／`localeCompare`／`toLocaleString`／`toLocaleDateString`／
> `toLocaleTimeString`／`toLocaleLowerCase`／`toLocaleUpperCase`／`@ts-ignore`／`@ts-expect-error`／
> `@ts-nocheck`／`as any`／`eslint-disable`——src 全掃 **0 命中**；**負向控制 ×4**（`Math.random()`／
> `createHash("md5")`／`localeCompare`／`@ts-ignore`）→ FAIL → 還原 → **PASS**。⑪ **驗證（全新實跑）**：`tsc` **0
> 錯誤**；`bun test` **316 pass / 0 fail / 79,164 expects / 4 檔**（+1 test／+39 expects）；coverage（lcov 重生）
> **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**（不變）／test LOC
> **49,666→49,719**／e2e **46,687**。⑫ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19980`-`19985`／metrics `19991`）。⑬
> **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon——與 §I 相同。⑭ **結論：0 真缺陷（src 未動）；新增
> Phase 205 守衛；唯一變更＝測試 1 檔（+53 行）；剩餘未知全為環境性／設計性，非缺失**。⑮ **CI**（commit a3391cb；run 48952426515）success。
> 詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#133）與 `docs/AUDIT_LOG.md`。

### 第五十四輪（2026-12-12）

> **2026-12-12 第五十四輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**位移運算／除法除數有界性／`||` 數字 fallback 誤判面／`Math.hypot`·`pow`·
> `**`／晦澀語言特性／全域解析器紀律**）。① **1 項一致性偏差已修**：`src/util/net.ts:29-30` 裸 `parseInt(…, 16)` →
> `Number.parseInt(…, 16)`（normIp IPv4-mapped hex→dotted 展開；radix 16／行為不變）。② **位移運算 165 站全安全**（`<<24`/
> `<<16` 全 `>>> 0` guard 或最終歸位；`1 << col` ≤16 bits）；**除法/模除法除數全有界或 prechecked 非零（除零 0）**：`cols`
> 1..256／`effectiveCols ≥ 1`／`scale` 1..16／`itemAnimTicks` 1..60／`gcdInt x||1`／`outA > 0` guard／
> `spawnPoolSize ≥ 1`／`cap = 249`；`||` 數字 fallback 12 站逐一判讀全為「0 非有效值 → fallback 1」刻意設計；`Math.round` 11
> 站全非負或飽和夾齊／`oleDateToUnixMs` 有限性檢查；**晦澀語言特性全 0 站**（`Math.hypot`／`Math.pow`／`**`／`structuredClone`／
> `for...in`／`for await`／generator／`console.assert`／`debugger`／`Object.assign`／global `isFinite`／
> `isNaN`／`parseFloat`）；logger text 剝 C0/DEL＋json NDJSON 轉義（log injection 面 0）；動態鍵寫入無原型污染（
> `String(number)`／數字模板鍵）；JSON.stringify 全有限物件；`Bun.password`（argon2id）／`udpSocket`／`serve`／`listen`／
> `connect`（tools）allow-list 全覆蓋；`node:` builtins 僅 fs/path/zlib/crypto/net/dgram；tsconfig
> `noUnusedLocals`／`noUncheckedIndexedAccess` 全開；Phase 編號 192..204 連續。③ **新增 Phase 204 守衛**（
> `tests/protocol_inventory.test.ts` +56 行）：12 條機械禁令（global `parseInt(`／`parseFloat(`／`isFinite(`／
> `isNaN(`／`Number.parseInt` 無 radix／`eval(`／`new Function(`／`structuredClone(`／`for...in`／`debugger`／
> `console.assert(`／throw 字面量）——src 全掃 0 命中；**負向控制 ×4**：`eval("1")`／`throw "boom"`／bare
> `parseInt("10")`／`Number.parseInt("10")` → FAIL → 還原 → PASS。④ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；
> `bun test` **315 pass / 0 fail / 79,125 expects / 4 檔**（+1 test／+20 expects）；coverage（lcov 重生）
> **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**（net.ts 僅符號替換、DA 不變）；src LOC
> **36,907**（net.ts 行數不變）／test LOC **49,610→49,666**／e2e **46,687**。⑤ **實機冒煙 7/7 PASS**（全新臨時實例 ports
> `19960`-`19965`／metrics `19971`）：UDP `030002b3`、TCP login ver=34、`ssdSync=[192,2,1,51]`、
> channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health`
> **36 B**；SIGTERM 乾淨停機（對子進程 `bun run src/index.ts` 補送 SIGTERM——同 #130/#131 教訓）、埠全關閉、臨時 DB `0600` 已刪。⑥
> **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon——與 §I 相同。⑦ **結論：本輪 1 項一致性偏差已修（radix
> 不變、行為不變）＋新增 Phase 204 守衛（負向控制 ×4 證非 vacuous）；0 真缺陷；剩餘未知全為環境性／設計性，非缺失**。⑧ **CI**（commit 7d21c9e（run
> 48950398291）＋ 96c198e（48950616920）＋ 814c15e（48950767396）＋ 55d66db（48951073077）＋ e706087（48951200250）
> ＋ a3391cb（48952426515）全 success。⑨ **收尾複核（續）**：「帶入待察」2 項結案（RegExp 逃逸/ReDoS 面 0；`1 << col` ≤ 0x8000
> 安全）；allocation 全有界（framing 256 KiB／UDP 上界／`PacketReader.check`）；0 無界遞迴（walk／dfsCycle 環偵測＋雙上界）；SQL
> 208 `.query` 全參數化（2 站識別字白名單）；704 export 全被引用；Phase `100..204` 連續；e2e 0 TODO/skip/only 標記；lcov
> 38/39（缺入口 `index.ts`，由冒煙驗證）——**0 真缺陷、0 檔案變更**。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#132）與
> `docs/AUDIT_LOG.md`。

### 第五十三輪（2026-12-12）

> **2026-12-12 第五十三輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**locale 相依 API／時間偏移字面／cp950 編碼失敗型態／SQL
> 起始關鍵字插值節律／BigInt 金額界**）。① **locale 相依 API 全庫 0 站**：`toLocaleLowerCase`／`toLocaleUpperCase`／
> `localeCompare`／`.normalize(` src **0**；`TW_TZ_OFFSET_MS` 固定 `+8h`（台灣無 DST）；`toLowerCase()` 108 站全
> Unicode-aware。② **cp950 編碼失敗型態**：iconv-lite 孤立代理／非 BMP／`U+FFFF` 皆輸出 `0x3F`；`hasUnencodableCp950` 預檢、
> `truncateCp950` 不割 surrogate pair、DB UTF-8／U+FFFD——有界且可接受。③ **SQL 起始關鍵字模板插值僅 2 站**：
> `PRAGMA busy_timeout = ${busyTimeoutMs}`（`clampOverrideInt` 整數界 `100..60_000`）與
> `PRAGMA table_info(${table})`（`/^[A-Za-z_][A-Za-z0-9_]*$/`＋RangeError）。④ **0 命中掃描**：`as any`／
> `@ts-ignore`／`@ts-nocheck`／TODO／FIXME／`eval(`／`new Function`／`require(`／global `isFinite`／`isNaN`／
> `parseFloat`／`Infinity`／`NaN` 字面／無 radix `parseInt`／空 catch／ReDoS 巢狀量詞／src `Math.random`／
> `allocUnsafe`——全 **0**；`JSON.parse` 2 站皆 try/catch（`externalConfig.ts`＋`smokeProbe.ts`）；`new RegExp`
> 僅 chat filter 單次預編譯；markets 金額界全安全（BigInt payout ≤ MAX_U32；稅額乘積 ≤ 2.15e13 < 2^53）；`.sort()`
> 無比較器全為字串陣列；`setInterval` 全 `unref()`＋graceful clear；`process.env` 直讀僅 tools；tools 無 `child_process`。
> ⑤ **新增 Phase 203 守衛**（`tests/protocol_inventory.test.ts` +36 行）：SQL 起始關鍵字語句模板插值機械禁令——全庫恰 2 站
> allow-list（`db/database.ts`）；識別子 regex 存在性斷言；internal negative control；**負向控制 ×1**：`util/text.ts` 注入
> `PRAGMA foreign_keys = ${flag}` → FAIL → 還原 → PASS。⑥ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test`
> **314 pass / 0 fail / 79,105 expects / 4 檔**（+1 test／+8 expects）；coverage（lcov 重生）**92.91%
> line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC
> **49,574→49,610**／e2e **46,687**。⑦ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19940`-`19945`／metrics `19951`）：
> UDP `030002b3`、TCP login ver=34、`ssdSync=[192,2,1,51]`、channel/shop/square ver=0/34、anon `/metrics`
> **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**；SIGTERM 乾淨停機（對子進程
> `bun run src/index.ts` 補送 SIGTERM——同 #130 教訓）、埠全關閉、臨時 DB `0600` 已刪。⑧ **未完成（環境限制，無法宣稱）**：Windows 實機
> CA.exe 端對端、官方 SSO／金流、Docker daemon——與 §I 相同。⑨
> **結論：本輪 0 真缺失；唯一交付為 Phase 203 守衛（非缺陷修補），已以負向控制 ×1 證非
> vacuous；剩餘未知全為環境性／設計性，非缺失**。⑩ **CI run `48947743510`（commit `0992f90`，branch
> `arena/4d7fcb9c-bnb-tw-34`）success**。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#131）與 `docs/AUDIT_LOG.md`
> 。

### 第五十二輪（2026-12-12）

> **2026-12-12 第五十二輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**env→config 載入閉環（env 嚴格 regex＋isInteger/isFinite＋
> `clampOverrideInt`／externalConfig JSON loader：4 MiB cap＋`isRecord`＋`assertAllowedKeys` 全 section
> 白名單＋typed readers——prototype pollution 面 0）／PacketWriter 位運算呼叫點全 clamp／`new Uint8Array` 全有界／TX
> `MAX_PENDING_TX_BYTES` 4 MiB 回壓／`cleanupSession` 全呼叫點 try/catch／`.replace` `$` 注入面 0／`new RegExp` 僅
> chat filter 單次預編譯／modulo 全非負／framing.ts 全讀**）。① **0 缺陷確認（全新角度，全綠）**：externalConfig 逐 section
> `assertAllowedKeys`
> （root/server/economy/settlement/rateLimits/channels/shopItem/mapDef/packageEntry/questDef/weightedPool/starterItem/welcomeCoupon）
> ＋`readInt`/`readOptNum` 嚴格 number＋界值——`__proto__` 會被「Unknown key」拒絕；**env 滲透 0**。② **TX 回壓全鏈**：
> `MAX_PENDING_TX_BYTES` 4 MiB 超限 `close()`＋`write(0)` break＋`drain` flush＋dispatch 256 上限。③ **tracked
> 檔無機密**（僅 `.env.example`；107 檔）；**env-key 文件閉環**：src 55 個 `BNB_*` 全文件化——0 缺。④ **新增 Phase 202 守衛**（
> `tests/protocol_inventory.test.ts` +47 行）：src 全 `BNB_*` ⊆ docs corpus；**負向控制 ×1**（注入未文件化
> `BNB_PHASE202_FAKE_KNOB_SENTINEL` → 紅 → 還原 → 綠）。⑤ **workspace 重建說明**：07:08 環境重新 clone 後工作樹與
> `origin/arena/4d7fcb9c-bnb-tw-34`（`a70a0b0`）逐位元組一致，本地分支 `reset --hard` 對齊遠端 tip（0 內容遺失）；bun
> 1.4.5＋node_modules 重裝；全套驗證重跑。⑥ **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test` **313 pass / 0 fail /
> 79,097 expects / 4 檔**（+1 test／+3 expects）；coverage（lcov 重生）**92.91% line（23,328/25,107）／96.03%
> function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC **49,527→49,574**／e2e **46,687**。⑦
> **實機冒煙 7/7 PASS**（全新臨時實例 ports `19930`-`19935`／metrics `19941`）：UDP `030002b3`、4×TCP ver=34、
> `ssdSync=[192,2,1,51]`、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36
> B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB `0600` 已刪。⑧ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker
> daemon——與 §I 相同。⑨ **結論：本輪 0 真缺失；唯一交付為 Phase 202 守衛（非缺陷修補），已以負向控制 ×1 證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。⑩
> **CI run `48946191585`（commit `b6e1556`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#130）與 `docs/AUDIT_LOG.md`。

### 第五十一輪（2026-12-12）

> **2026-12-12 第五十一輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**exp→S→C 結算鏈（`applyMatchReward`／`addCharacterExp`：
> exp/lucci/points/kills 飽和 `MIN(MAX_U32,…)`、level 不降級、`leveledUp` 隨 S→C 151 攜帶）／settlement 全鏈（單一
> transaction、`Math.min(0xffffffff, …)` 夾值、`isSoloSuicide` 歸零、couple ring 單調 1..6）／道具與過期鏈（
> `writeSlotAccessory` sliced／`handleExtendItem` oleDate ~100yr cap／`pruneExpiredInventory*`·
> `pruneExpiredGifts`·`pruneStaleQmarkDaily` 全接線／`handleBonusRewardDrop` `remaining/2` 有界）／config 全
> throw・clamp／port 碰撞 loadConfig fail-fast（`assertNoPortCollisions`／`hostsOverlap`）／機械掃描 0**）。① **0
> 缺陷確認（全新角度，全綠）**：結算鏈所有 wire 欄位（`totalExp`／`totalLucci` u32、`gainedLucci` u16、`guildBonus` u8
> saturate、`leveledUp` bool）皆 clamp 或 saturate；settlement 於單一 `db.transaction` 執行；quest rewardExp（
> `common.ts:523`）同 transaction、前置條件齊全——**無 partial ladder**。② **quest rewardExp/rewardLucci
> transaction**；**couple ring 單調**（ring_level 1..6 自動升級、gains once per married pair per match）。③
> **port 碰撞 loadConfig fail-fast**（TCP login/channel/shop/square＋metricsHttp／UDP login/relay；wildcard／
> `::`／`0.0.0.0`／方括號；port 0 ephemeral 跳過）——`RangeError` 取代 `EADDRINUSE`。④ **全新面機械掃描 0 命中**：
> decodeURIComponent／substr／Date.parse／全域 isFinite／`as number`／`allocUnsafe`／`eval(`／`new Function(`／
> `Promise.all`（僅 2 元）／src `Math.random`——皆 0；`LIKE ?` 全 `ESCAPE`／`ORDER BY` 字面量。⑤ **裁定（維持）**：
> `cp950.ts` `truncateCp950`／`hasUnencodableCp950` src 0 呼叫（僅 tests 衛士，Phase 63/67）——保留；`err.message`
> 僅 packArchive/packSubformats 診斷工具鏈、未送達 client；`TODO` 全庫僅 `deltaToDominoDir` 逆序 `ToDo` 假陽性——0 真 TODO。
> ⑥ **新增 Phase 201 守衛**（`tests/protocol_inventory.test.ts` +48 行）：(f) `process.exit(` 僅 `src/index.ts`
> ＋`src/tools/**`；(g) `console.(log|warn|error|info|debug)(` 僅
> allow-list（logger／index／config／net/udp／tools）；(h) `Bun.(listen|udpSocket|serve)(` 僅 `server.ts`／
> `net/udp.ts`；**負向控制 ×3**（console.log／process.exit／Bun.serve 注入 `util/text.ts` → 紅 → 還原 → 綠，全紅→綠）。⑦
> **驗證（HEAD 全新實跑）**：`tsc` **0 錯誤**；`bun test` **312 pass / 0 fail / 79,094 expects / 4 檔**（+1 test／+15
> expects）；coverage（lcov 重生）**92.92% line（23,329/25,107）／96.10% function（1,331/1,385）／files＝38**；src
> LOC **36,907**／test LOC **49,479→49,527**／e2e **46,687**。⑧ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19920`-
> `19925`／metrics `19931`）：UDP `030002b3`、4×TCP ver=34、`ssdSync=[192,2,1,51]`、anon `/metrics` **401**、
> Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**；SIGTERM 乾淨停機（`server.stopping signal=SIGTERM`）
> 、埠全關閉、臨時 DB `0600` 已刪。⑨ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon——與 §I 相同。⑩
> **結論：本輪 0 真缺失；唯一交付為 Phase 201 守衛（非缺陷修補），額以負向控制 ×3 證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。⑪ **CI run
> `48941017973`（commit `db49bc8`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#129）與 `docs/AUDIT_LOG.md`。

### 第五十輪（2026-12-12）

> **2026-12-12 第五十輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**解壓輸出上限（zip-bomb 面）機械閉環／argon2id 密碼雜湊全鏈／metrics HTTP
> 安全面／`/ban`・`/kick` 線上 session 驅逐／framing 界／`cleanupSession` 全路徑完整性／全新面機械掃描**）。① **解壓界（主面，全綠）**：4 個
> `inflateSync` 呼叫點（`smartStream.ts:104`／`packSubformats.ts:2100/2115`／`spritePng.ts:151`）**全帶
> `maxOutputLength`**；streaming `createInflateRaw` 僅 2 站且皆在 `packArchive.ts`——central directory 預檢
> `uncompressedSize > MAX_ASSET_FILE_BYTES` → throw；slice 預檢；streaming `data` handler
> `chunkEnd > meta.uncompressedSize` → `finishErr` 中Abort——**解壓炸彈面 0**。② **argon2id**：
> `Bun.password.hash/verify`；`createAccount` 先雜湊後 transaction；`verifyLogin` 對不存在帳號以 dummy hash
> 等量時序——**帳號列舉時序通道 0**。③ **metrics HTTP**：`no-store`＋`nosniff` 全回應攜帶；405（GET/HEAD 白名單，
> `allow: GET, HEAD`）／404／401（`www-authenticate`）；未認證 `/health` 最小 body（draining→503）。④ **`/ban`・
> `/kick` 即時生效**：`disconnectAccountSessions`（common.ts:943）刪除該帳號全數 `authTokens`＋`close()` 所有含該帳號
> players 的線上 session（先廣播 kick 訊息）——**非僅入口重查**。⑤ **framing**：`MAX_RX_PACKET_LEN=0x1fffe`（131,070 B）／
> `MAX_RX_BUFFER_BYTES=262,144`（超限清空 buffer＋斷線）。⑥ **`cleanupSession`**：`removeSession` 短路防重複 → couple
> proposals/guild invites/pkChallenges/invitedRooms 清理 → room/square leave——**全路徑無洩漏**。⑦ **
> `git fsck --full`** 僅 benign dangling blobs；**`bun audit`** 28 packages **0 漏洞**；tracked 無機密／無 `.db`
> ；⑧ **新增 Phase 200 守衛**（`tests/protocol_inventory.test.ts` +42 行）：(d) 全 src 每個 `inflateSync(` 語句必含
> `maxOutputLength`；(e) `createInflateRaw(`/`createUnzip(`/`createGunzip(` 僅准 `crypto/packArchive.ts`，
> 且該檔保留 `chunkEnd > meta.uncompressedSize` 中Abort＋`MAX_ASSET_FILE_BYTES`；**負向控制 ×2**：`smartStream.ts`
> 移除 `maxOutputLength` → FAIL → 還原 → PASS；`util/text.ts` 注入真實 `createInflateRaw()` → FAIL → 還原 →
> PASS（初版負向控制 payload 未帶括號＝vacuous，已改真實呼叫並紅→綠再驗證）。⑨ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；
> `bun test` **311 pass / 0 fail / 79,079 expects / 4 檔**（+1 test／+8 expects）；
> `--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
> ／files＝38**（純測試變更，DA 不變）；src LOC **36,907**／test LOC **49,437→49,479**（e2e **46,687**）。⑩ **實機冒煙 7/7
> PASS**（全新臨時實例 ports `19900`-`19904`／metrics `19911`）：UDP `030002b3`、4×TCP ver=34、
> `ssdSync=[192,2,1,51]`、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36
> B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／`schema_version=3`（含
> `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑪ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker
> daemon 實建——與 §I 相同。⑫ **結論：本輪 0 真缺失；唯一交付為 Phase 200 守衛，已以負向控制 ×2 證非 vacuous；真變更＝測試 1 檔（+42 行），零
> src／零協定／零行為變更**。⑬ **CI run `48938634399`（commit `1af27da`，branch `arena/4d7fcb9c-bnb-tw-34`）
> success**（push 後回填）。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#128）與 `docs/AUDIT_LOG.md`。

### 第四十九輪（2026-12-12）

> **2026-12-12 第四十九輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**金流/道具原子性（gacha／market list+buy／gift send+claim／coupon
> redeem／trade settle 全 transaction）／gacha CSPRNG／`ORDER BY ${orderBy}` 閉環／`LIKE ?` wildcard 逸脫／logger
> 掃描／channel config 交叉驗證**）。① **金流/道具原子性（全綠）**：`createMarketListing`（`database.ts:2237`，transaction 內
> capacity → equipped/expired 拒絕 → `deleteInventoryItem` → INSERT）；`buyMarketListing`（L2484，
> transaction 內 CAS `UPDATE … WHERE status = 0 AND expires_at > ?`＋自購拒絕＋容量預檢＋
> `Math.floor(price*bps/10000)` tax clamp 0..5000＋`adjustLucci` 飽和）——**雙花/重複售出 0**；gift `addGift` 前
> capacity → debit → insert 同 transaction、`claimGift` CAS（`WHERE claimed = 0`）——**重複領取 0**；trade
> settle（`room.ts`）transaction 內 re-verify（擁有/item_id/數量/未裝備/未過期）→ 先刪 → 再堆疊 → 容量 throw 回滾——**合併詐騙 0**；
> `handleGachaponSpin`（shop.ts:1486）ticket `role==='gacha_ticket'` 驗證＋netDelta 容量預檢＋同 transaction
> consume/debit/grant——**ticket 逃稅 0**。② **gacha RNG**：`pickWeightedShopItem` 預設 `randomInt`（
> `node:crypto` CSPRNG）、權重 1..1,000,000／總 ≤ 2^48−1／項目 ≤ 256／duplicate 拒絕——**可預測性 0**。③ **
> `ORDER BY ${orderBy}`**（6 站）全部插值 `GameDatabase.marketOrderClause`（switch 純字面量，default `m.id DESC`）
> ——**SQL 注入 0**；④ **`LIKE ?` 2 站皆 `ESCAPE '\'`＋`escapeLike`**——wildcard 注入 0。⑤ **logger 掃描**：無 packet
> payload／password／hash／token 內容入日誌。⑥ **channel config**：`maxLevel ≥ minLevel`（預設下界）、channel id 唯一性強制、
> economy `guildMaxMemberLimit ≥ guildInitialMemberLimit` 交叉驗證——**非法配置 fail-fast**。⑦ **UDP relay 複核**：
> dst 位址/port 只來自 peer 表（實測收到的 datagram），**不可注入任意目的地**（SSRF/放大攻擊面 0）。⑧ **新增 Phase 199 守衛**（
> `tests/protocol_inventory.test.ts`，+47 行）：三不變量——(a) `Math.random(` 禁入 src；(b) `LIKE ?` 必帶 `ESCAPE`；
> (c) `ORDER BY ${…}` 僅插值 `orderBy` 且每個 return 行必須是純字面量（`^\s*return\s+"[a-zA-Z0-9_.,\s]+"\s*;?$`）；
> **負向控制 ×3**：`Math.random()` 注入／`LIKE ?` 去 `ESCAPE`／`return "m.id DESC, " + Date.now()` → 全紅 → 還原 →
> 綠（初版單引字串擷取會被串接字面量誤導，已改逐行全等匹配並再驗證）。⑨ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **310 pass
> / 0 fail / 79,071 expects / 4 檔**（+1 test／+13 expects）；`--coverage --coverage-reporter=lcov` 重生
> **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**（兩次實跑一致；一次 transient
> 23,329/1,331 為 coverage 排程噪音，不採計）；src LOC **36,907**／test LOC **49,390→49,437**（e2e **46,687**）。⑩
> **實機冒煙 7/7 PASS**（全新臨時實例 ports `19800`-`19804`／metrics `19811`）：UDP `030002b3`、4×TCP ver=34、
> `ssdSync=[192,2,1,51]`、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36
> B**、Bearer `/health`；SIGTERM 乾淨停機、埠清零、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／
> `schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑪ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe
> 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑫ **結論：本輪 0 真缺失；唯一交付為 Phase 199 守衛，已以負向控制 ×3 證非 vacuous；
> 真變更＝測試 1 檔（+47 行），零 src／零協定／零行為變更**。⑬ **CI run `48936990601`（commit `1a0d264`，branch
> `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#127）與
> `docs/AUDIT_LOG.md`。⑭ **收尾復查（本輪續）**：handleMarketClaim（BigInt 精確總額＋wallet headroom clamp＋1,000
> 列有界游標，無增發）／weighted-pool `rollFn`（production 皆 CSPRNG、raw 全幅夾取、pool null uniform fallback）
> ／SmartStream（16 MiB 預檢＋`maxOutputLength` 綁定）／`placeSessionIntoRoom`（所有呼叫點同步 open-slots 預檢，放置前無
> await）／`handleRegister` TW（`dup1`/`dup2` 皆含 `containsFilteredWord`＋TW34_NAME_MAX＋控制字元剝離）／
> `pruneOldReports`・`pruneOldReadMemos`（僅 adminCli `prune-old-reports`/`prune-old-memos` 手動指令；
> `maintenanceIntervalMs` 預設 0 附啟用告警）——**全數實查確認，0 缺失**；詳見 `docs/AUDIT_LOG.md`「第四十九輪收尾復查」節。

### 第四十八輪（2026-12-12）

> **2026-12-12 第四十八輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**CP950 byte-length／iconv decode 安全／metrics timing-safe
> 比較／`Math.random` 0 命中／45 處 `.all()` 全有界／prune* 全接線／聊天過濾逸脫／GM fresh `is_gm` 重查／ban 服務入口重查／ZIP・pack
> 解壓界／session dispatch FIFO／normIp IPv4-mapped／`as any`＝0／handler 接線 184/184 機械閉環**）。① **CP950**：
> `PacketWriter.str()` 的 u16 前綴用**編碼位元組長度**（`encodeCp950(text).length`）非 UTF-16 code units——CJK
> 暱稱/公告封包結構正確；`decodeCp950` 為 iconv-lite，畸形位元組→U+FFFD 不拋擲；`truncateCp950` 以 code point 迭代不切 surrogate
> 對。② **metrics token**：SHA-256 digest＋`timingSafeEqual`（`server.ts:402-416`）——無時間側通道；匿名 `/metrics`
> **401**、Bearer **200**、prom 恰 **43** `# TYPE`（實機重驗）。③ **`Math.random` 0 命中**；`as any`／`: any`／
> `as unknown as` 全庫 **0**。④ **45 處 `.all()` 全有界**（LIMIT 常數／clamp／固定筆數；`pruneExpiredInventoryDetailed`
> 的無界 DISTINCT 為刪除前判讀且隨前次 DELETE 縮減——by design）。⑤ **prune* 全接線**：`pruneExpiredInventoryDetailed`／
> `pruneExpiredGifts`／`pruneStaleQmarkDaily` 經 maintenance timer（`runMaintenanceWithAffected`）；
> `pruneOldReports`／`pruneOldReadMemos` 為 adminCli operator 工具（刻意）。⑥ **聊天過濾**：`compileChatFilter` 全逸脫＋
> `MAX_CHAT_FILTER_TERMS`／`MAX_CHAT_FILTER_TOTAL_CHARS=32 KiB` 上限——無 ReDoS；`[\x00-\x1f\x7f]` 剝離 72
> 站（暱稱/guild/房間/公告/memo 入庫前同式）。⑦ **GM 指令**：先查 `freshAcc` 並要求 `is_gm===1`，否則拒絕並記 denial log（
> `enableOpenGmCommands` 預設 false）。⑧ **ban 重查**：login（`database.ts:630`）／secondary（`login.ts:771`）
> ／channel/shop 入口（`login.ts:1098`／`1527`）皆 `ban_until > now` 拒絕並撤銷 token。⑨ **ZIP/pack 解壓界**：中央目錄 ≤ 16
> MiB、member 解壓／切片／總入口皆 ≤ `MAX_ASSET_FILE_BYTES`——先界後配；⑩ **session dispatch**：
> `MAX_DISPATCH_QUEUE_DEPTH=256` 超限 `close()`＋`.then(run,run)`＋`.catch(()=>undefined)`——鏈永不 reject；
> interval callback 全同步＋外層 try/catch；`syncOnlineCharacterInventory`／`syncCharacterCustomTitle` 同步無浮動
> promise。⑪ **normIp**：`::ffff:a.b.c.d`（dotted／hex 對形式）統一展開＋小寫＋括號剝除——rate-limit key 一致。⑫ **handler
> 接線機械閉環**：184 個 `export (async )?function handle*`（src/handlers 除 router.ts）**全數**於 router.ts 被呼叫（
> `tests Phase 198` 機械釘死；＋名稱唯一性斷言；anti-vacuous >150）。⑬ **新增 Phase 198 守衛**（
> `tests/protocol_inventory.test.ts`，+28 行）：**負向控制**：router `social.handleGuildMembers(` 改寫為
> `social.handleGuildMembersWiringBroken(` → Phase 198 **FAIL**（3 expects）→
> `git checkout -- router.ts` 還原 → **PASS**（4 expects）——非 vacuous；測試本體另含
> `handleDefinitelyNotWiredAnywhere12345` 負向樣本斷言。⑭ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；
> `bun test` **309 pass / 0 fail / 79,058 expects / 4 檔**（+1 test／+4 expects）；
> `--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
> ／files＝38**（純測試變更，DA 不變）；src LOC **36,907**／test LOC **49,362→49,390**（e2e **46,687**）。⑮ **實機冒煙 7/7
> PASS**（全新臨時實例 ports `19700`-`19704`／metrics `19711`）：UDP `030002b3`、4×TCP ver=34（
> `ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36
> B**、Bearer `/health`（uptimeSec/sessions/rooms/activeMatches）；SIGTERM 乾淨停機、埠清零、臨時 DB 已刪；fresh DB
> `integrity_check=ok`／`fk_check` 空／`schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑯
> **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑰ **結論：本輪 0 真缺失（全新角度全綠）
> ；唯一交付為 Phase 198 守衛，已以負向控制證非 vacuous；真變更＝測試 1 檔（+28 行），零 src／零協定／零行為變更**。⑱ **CI run `48934818305`
> （commit `513f966`，branch `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#126）與 `docs/AUDIT_LOG.md`。

### 第四十七輪（2026-12-12）

> **2026-12-12 第四十七輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**SQL 模板插值／PRAGMA 界／bun:sqlite `.get()` null
> 語義實測／timers／EventEmitter／JSON.parse／CSPRNG authKey／inventory・coupon 交易飽和／payload MAX_RX 預夾＋非字面量 S→C
> opcode 機器守衛（Phase 197）**）。① **SQL 0 注入面**：全庫模板插值僅 3 站且全受控——`database.ts:332`（`hasColumn()` 內建
> `^[A-Za-z_][A-Za-z0-9_]*$` 白名單，呼叫點皆硬編碼字面量）／`adminCli.ts:1470`（同式 identifier 白名單＋硬編碼字面量）／
> `database.ts:293` `PRAGMA busy_timeout = ${busyTimeoutMs}`（`clampInt` 夾取）。② **bun:sqlite `.get()`
> 實測（2026-12-12 現場驗證）**：零列回傳 `null`（非 `undefined`）；`MAX(col)` 空集回 `{"m":null}`；全庫 **27 處** `=== null`
> 皆自家 `| null` 型或 SQL NULL 目標（`login.ts:263` `findAccountByUsername(...) === null`／`database.ts:2559`
> `chunk.max_id === null`／session/界面設計值）——**0 null/undefined 錯配**。③ **timers 0 洩漏**：`server.ts` 3 個
> interval（orphanReap／idle／maintenance）＋`gracefulDrainTimer` 皆 `.unref()` 並於 `stopAll()`（L328-330）清理；
> `udp.ts` probe sweeper／relay cleanup timer 皆 `.unref()` 且 `unref`+`close()` 清；`square.ts:481`
> fuseTimer 於爆炸 callback 先行 `delete`＋於 `clearAllTimers()`（`world.ts:760-761`）統一清掉（`squareBombTimers` 有
> `MAX_SQUARE_BOMBS` 上限）；`enqueueDispatch` `MAX_DISPATCH_QUEUE_DEPTH` 超限即 `close()`＋FIFO 鏈次生失敗防護（
> `.catch(()=>undefined)`）。④ **EventEmitter**：`packArchive.ts` 一次性 stream；`index.ts` 4 個 process
> handler 啟動時一次性註冊；`smokeProbe.ts` 一次性 socket——0 監聽器累積。⑤ **`JSON.parse` 2 站全 try/catch**（
> `externalConfig.ts:731` 轉帶上下文 Error＋root 白名單 `assertAllowedKeys`；`smokeProbe.ts:299` → `/health` 回
> `ok:false` 不崩潰）；⑥ **authKey CSPRNG**（`world.ts:688` `allocateAuthKey()` `crypto.getRandomValues`、排除
> 0、跨 `authTokens`／active sessions 唯一性檢查、64 次重試上限＋拋錯）——無預測性 authKey。⑦ **inventory／coupon 交易飽和**：
> `consumeInventoryQuantity`（`database.ts:1130`，transaction 內 `row.quantity <= 0 → 0`、
> `Math.min(row.quantity, count)`、歸零即 DELETE）——**不會出現負數庫存**；coupon `redeemCoupon`（L1421-1474）
> transaction 內先查 `used_count >= max_uses`／過期／`coupon_redemptions` 去重 → INSERT 後
> `UPDATE … used_count = MIN(?, used_count + 1)` 飽和——**不會超用**（market buy 條件式 UPDATE 原子 closure 裁決維持
> #116）。⑧ **payload MAX_RX 預夾**：memo list（`social.ts:234`）／guild requests（`social.ts:1360`）／inventory
> sync（`login.ts:1343` `perPlayerBudget`）／Square snapshot（`square.ts:250/258/268/310`）皆先估位元組、超標即停；
> `session.send()`（`session.ts:169`）`encodeServerPacket` `catch`→靜默 drop 為 net 層最終 backstop（net 層無
> logger 依賴屬刻意解耦；真實路徑已預夾，backstop 實際上不可及）。⑨ **新增 Phase 197 守衛**（`tests/protocol_inventory.test.ts`，+59
> 行）：非字面量 S→C opcode 發射面 4 類——login `syncTable` union `op: 192|2|1|51`、social `handleGuildMembers`
> union `replyOpcode: 301|302`、square `sendDominoError` union `opcode: 344|345`、square
> `buildSquarePlayerPacket` 單點字面量 330——皆 ⊆ packets/05..07 已文件 opcode（backtick 存在性＋1..381）；**負向控制**：
> `login.ts` union 注入未文件 opcode `77` → Phase 197 **FAIL**（line 527 斷言）→ `git checkout -- login.ts` 還原
> → **PASS**（非 vacuous）。⑩ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **308 pass / 0 fail /
> 79,054 expects / 4 檔**（+1 test／+36 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91%
> line（23,328/25,107）／96.03% function（1,330/1,385）／files＝38**（純測試變更，DA 不變）；src LOC **36,907**／test LOC
> **49,303→49,362**（e2e **46,687**）。⑪ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19600`-`19604`／metrics `19611`，
> `BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics`
> **401**、Bearer prom 恰 **43** `# TYPE`（`?format=prom`）、anon `/health` **36 B**、Bearer `/health`
> （uptimeSec/sessions/rooms/activeMatches）；SIGTERM 乾淨停機、埠清零、臨時 DB 已刪；fresh DB `integrity_check=ok`／
> `fk_check` 空／`schema_meta schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑫ **未完成（環境限制，
> 無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑬ **結論：本輪 0 真缺失（全新角度全綠）；唯一交付為
> Phase 197 守衛，已以負向控制證非 vacuous；真變更＝測試 1 檔（+59 行），零 src／零協定／零行為變更**。⑭ **CI run `48933166512`（commit
> `f384c1e`，branch `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。詳見 `docs/EXHAUSTIVE_INVENTORY.md`
> （#125）與 `docs/AUDIT_LOG.md`。

### 第四十六輪（2026-12-12）

> **2026-12-12 第四十六輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**全庫時間戳/算術 `u8/u16/u32` 具位稽核＋`buildMapDestructibleGrid`
> 像素分配界核查＋死狀態 `squareGlobalState` 消除＋C→S 文件↔router 機械對帳＋env 鍵消費點全量反查＋解析器／敏感面掃描**）。① **1 項真缺失（已修）**：
> `WorldState.squareGlobalState` — 公開欄位初始 `0`、全庫零 writer（`git log -S` 僅 `ca2ce29` 初始重寫引入；零 test／文件引用），
> `(world.squareGlobalState || Date.now()) >>> 0` 實際恆為 `Date.now() >>> 0`；已刪除欄位並改
> `p327.u32(Date.now() >>> 0)`（u32 於 2106 包裝）——**行為不變**（與 `#120` `syncObjects` 同類死狀態殘留）。② **時間戳型
> u-call 具位稽核（0 缺陷）**：全庫約 1,658 個 u-call（grep 1,640 行／python multiline 1,658 呼叫／非字面量具位 1,280 處）；時間戳僅 2
> 站（`common.ts:596` S→C 18 `serverTimeMs`、`square.ts:204` S→C 327 `serverTickMs`，皆 `Date.now() >>> 0`；
> `.u64(` 0）；u32 至 2106 且 `>>> 0` 截斷——**安全**；日期 u16 3 站 `getUTCMonth() + 1` 安全；`market.ts:196/248`
> `-21/-32 & 0xffff` 刻意無號包裝。③ **`buildMapDestructibleGrid` 分配界（疑慮解消）**：`parseMapHeader`（
> `packArchive.ts:610`）夾 `width/height ∈ 1..256`，`parseMapBinary` 另有截斷預檢——三個
> `Uint8Array(width*height)` ≤ 65,536 B；**疑慮排除，非缺失**；`MAX_MAP_RENDER_PIXELS`／`MAX_SCALED_PIXELS` 不變。④
> **`game.ts:101` sudden-death**（`Math.max(30, timeLimitSec - 60)`→u32；`matchTimeLimitSec` 經
> `parseIntEnv(…, 30, 3600)` clamp）／**`structs.ts:423/429` rank u8**（呼叫點僅 `1|2`，`?? i + 1` ≤ 8）／**
> `shop.ts:1588` param_a u32**（basket INSERT 硬編 1、無 UPDATE 路徑，`>>> 0` 截斷）——全數**安全**。⑤ **C→S 文件↔router
> 235/235 機械對帳**（router `case \d+:` 235 唯一、單 switch、default 僅 debug；`03` `### ` 121＋`04` `| ` 114＝235；
> `routed − doc = ∅`／`doc − routed = ∅`；`CS 119` 未使用／`case 119:` return 一致）；**env 鍵消費點全量反查 0 死鍵**（14
> 個僅 config.ts 之 token 皆經 externalConfig/economy 鏡像流入消費，消費點 5..13 處）；**解析器／敏感面掃描 0 命中**（敏感 logger／無
> radix parseInt／裸 isFinite／死分支／鬆散比較皆 0；`bun audit` 28 packages 0 漏洞；`.only/.skip` 0；可疑追蹤檔 0；
> `git fsck --full` exit 0）；**DB 飽和加法再確認**（`adjustCash` L678／`adjustLucci` L790；`characters.points`
> L843-858／`couples.points` L1650-1665，皆 `MIN(?, MAX(0, x + ?))`）。⑥ **驗證（HEAD 全新實跑）**：`tsc --noEmit`
> **0 錯誤**；`bun test` **307 pass / 0 fail / 79,018 expects / 4 檔**；
> `--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
> ／files＝38**；src LOC **36,908→36,907**（−1＝刪除死欄位）／test LOC **49,303**（e2e **46,687**）不變。⑦ **實機冒煙 7/7
> PASS**（全新臨時實例 ports `19500`-`19504`／metrics `19511`，`BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP
> ver=34、`ssdSync=[192,2,1,51]`、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`（`?format=prom`）、
> anon `/health` **36 B**、Bearer `/health`（uptimeSec/sessions/rooms/activeMatches）；SIGTERM 乾淨停機、埠全關閉、
> 臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／`schema_version=3`（含 `equip_slot_v2=1`）／**21**
> `idx_*`／19 表。⑧ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑨
> **剩餘未知全為環境性／設計性，非缺失；本輪 1 項真缺失（死狀態）已修；真變更＝2 檔 2 處**。⑩ **CI run `48930868718`（commit `1bde4ce`，branch
> `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#124）與
> `docs/AUDIT_LOG.md`。

### 第四十五輪（2026-12-12）

> **2026-12-12 第四十五輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**created_at 時間戳單位一致性（秒 vs 毫秒）
> ＋伺服器關閉流程完整性＋「PacketWriter.str() >0x7fff 靜默空字串路徑」＋覆蓋率最低檔風險判讀＋CI/Docker 最小權限複核**）。① **時間戳單位一致性（0 缺陷）
> **：`schema.sql` 全部 `created_at`／`expires_at`／`expire_at` 皆 `INTEGER NOT NULL`，無 SQLite 時間預設值（
> `strftime`／`unixepoch`／`CURRENT_TIMESTAMP` **0 命中**）；src 全部
> INSERT（accounts/gifts/memos/couples/guilds/guild_posts/guild_requests/market_listings/reports/basket_items）
> 皆 `Date.now()` 毫秒；`pruneOldReports`／`pruneOldReadMemos` cutoff 與 `runMaintenanceWithAffected` 推導
> `twDay` 同一毫秒基礎；`formatDateStr`／`formatDateTimeTw`（`ms + TW_TZ_OFFSET_MS`＋UTC getters → Taiwan 牆鐘）
> 正確——**全庫無秒/毫秒混用**。② **伺服器關閉流程完整性（0 缺陷）**：`stopAll()` 清 `gracefulDrainTimer`
> ／orphanReap・idle・maintenance 3 interval／`metricsServer.stop(true)`／逐 session `close()`＋
> `cleanupSession()`（逐 session try/catch 隔離、失敗計 `stop_cleanup_error`）／`world.clearAllTimers()`／TCP
> listeners／UDP probe・relay `close()`（各自清 timer）／`db.close()`（PASSIVE WAL checkpoint）；`gracefulStop`
> `draining=true`（新 accept 拒絕＋`tcpConnectionsRejected`）＋ notice 廣播＋unref'd `drainMs` clamp 0–5,000
> ms／無 active session 立即 stop；`index.ts` 註冊
> SIGINT/SIGTERM/uncaughtException/unhandledRejection——**全鏈無洩漏 timer**。③ **`PacketWriter.str()`
> >0x7fff 靜默空字串路徑（裁決＝刻意行為，補述文件）**：CP950 編碼超 0x7fff 無法以此協定 bounded u16 長度表示 → 刻意 `u16(0)` 空字串使封包結構有效；
> **e2e Phase 163 釘死此行為**（`custom_title = "稱".repeat(16384)`＝32,768 B → Square snapshot title `""`）；
> 本輪不改行為；新增說明註解於 `str()`（連帶 `encStr()` 一行）。④ **覆蓋率最低檔風險判讀（lcov 實測）**：`adminCli.ts` **69.73%
> line（1,182/1,695）**（deep-audit 報告格式化／APNG·PNG 匯出／CLI `main()` 參數解析——authentic assets 開發工具）／
> `makeMultisvr.ts` **73.72%**／`smokeProbe.ts` **84.47%**／`packArchive.ts` **84.80%**／`server.ts`
> **85.66%**（啟動失敗與 close-race catch 臂）／`framing.ts` **88.03%**（kernel/OS 防禦分支）——生產邏輯無未測缺口；CI 無覆蓋率門檻；
> **不寫 vacuous 測試**。⑤ **CI/Docker 最小權限複核**：新增 `actions/checkout` **`persist-credentials: false`**（本
> job 不 push）；Docker non-root `bun`／`read_only`／`cap_drop: ALL`／`no-new-privileges`／`pids_limit=256`／
> `mem_limit=512m`／tmpfs `noexec,nosuid`／`.dockerignore` 皆已達標；compose Argon2 **19456/2** 生產基線（
> `.env.example` 4096/1 為開發預設）；env parity **52=52**；`config.example.json` 以 loader 實測 `check-config`
> **Config OK**（fxAssets **12/12**）。⑥ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **307 pass
> / 0 fail / 79,018 expects / 4 檔**；`--coverage` lcov 重算 **92.91% line（23,325/25,104）／96.03%
> function（1,330/1,385）／files＝38**（與 #122 完全一致）；src LOC **36,901→36,908**（+7＝`packet.ts` 說明註解）／test
> LOC **49,303**（e2e **46,687**）。⑦ **實機冒煙 7/7 PASS**（全新臨時實例 ports `19410-19415`／metrics `19421`，
> `BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP ver=34、`ssdSync=[192,2,1,51]`、anon `/metrics` **401**、
> Bearer **200**（1,335 B）、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer `/health` **91
> B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／
> `schema_meta schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。⑧ **未完成（環境限制，無法宣稱）**：Windows
> 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。⑨ **剩餘未知全為環境性／設計性，非缺失；本輪 0 缺陷、2 檔衛生改進**（
> `packet.ts` 說明註解＋`ci.yml` `persist-credentials:false`）。⑩ **CI run `48926526179`（commit `4444301`，
> branch `arena/4d7fcb9c-bnb-tw-34`）success**（push 後回填）。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#123）與
> `docs/AUDIT_LOG.md`。

### 第四十四輪（2026-12-12）

> **2026-12-12 第四十四輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**客戶端 CCtrlEdit/CCtrlMultiEdit 欄位寬度證據閉環＋入站封包有界性終局裁決＋SQL
> 全量重比對**；同時補登 `7c19ee7`＝Phase 196 落地後遺留之文件數值同步）。① **兩個控制項 vftable slot 全讀出（先前未解之謎已閉環）**：
> `CCtrlEditORG` vftable VA `0x008296DC`（RVA `0x4296DC`）／`CCtrlMultiEditIME` VA `0x00829C58`（RVA
> `0x429C58`），各 8 slot 全解，皆為 **CObject/CNamedObject/CWnd/CCtrlWnd 基底虛擬＋IME `HIMC` 存取器**（
> `CCtrlEditORG::sub_737C53`＝dtor／`CNamedObject::sub_7256D0`／`CObject` 基底虛擬／`CWnd::nullsub_14`／
> `CWnd::sub_733738`／`sub_7335E7`／`sub_73368C`／`sub_7331BE`／`sub_7332B1`／`CCtrlWnd::sub_72B378`／
> `sub_72B330`／`CCtrlEditORG::sub_737C75`＝`HIMC` getter／`sub_737CC6`）——**無任何 maxLen 虛擬方法**；
> 客戶端字數上限僅由**提交虛擬依 `sub_46E5DC`（內層物件 vftable offset `204`＝`0xCC`，索引 51）做長度比較**強制（對話框專屬、無全域攔截）。②
> **表單守衛證據窮舉（≥／≤ 成對）**：角色建立／改名系與房間資訊修改系（`CCreateDlg::sub_48A5CB`@0048A5CB、
> `CCreateDlgRenew::sub_48AAA5`@0048AAA5、`CCreateDlgNpc::sub_48E6E9`@0048E6E9、
> `CCreateLadderDlg::sub_4906AE`@004906AE、`CCreateMissionDialog::sub_49189B`@0049189B、
> `CSimpleCreateDlg::sub_496C2F`@00496C2F；`CModifyRoomInfoDlg::sub_4A0656`@004A0656＝房間標題 edit
> `this+823`＝byte 3292、`CSimpleModifyRoomInfoDlg::sub_4A1E4C`@004A1E4C）全為 **≥1 且 ≤22**（edit 文字長度，
> 單位＝字元）；副欄 **≥0 且 ≤8**；NexonClub（`sub_477821`@00477821）與 CShopNexonPassCheckDlg（`sub_4A825C`
> @004A825C）**≥4 且 ≤20**（密碼類）。伺服器側為**寬鬆超集**（`TW34_NAME_MAX=24`／`MAX_PASSWORD_LEN=128`／
> `MAX_ROOM_TITLE_LEN=40`），不構成缺失，**維持**。③ **stack 描述子族再確認**：`CCoupleProposeDlg::sub_641358`（`CA.exe.c`
> 512230+）`v2[61]=40`（標題/暱稱 edit，this+184）／`v2[62]=120`（propose 訊息 edit）——
> **propose 訊息客戶端上限 ≈120，與伺服器
> `handleCouplePropose` `slice(0, 120)` 一致**（對應關係為推論，與 7c19ee7 裁決法一致，非新增伺服器語義）；`CShopUserTitleDlg`
> 子標題編輯 `[61]=[62]=14`（伺服器 `MAX_TARGET_NAME_LEN=32` 為寬鬆超集）；`CMyInfoWnd` else 分支 `[61]=30`／`[62]=90`
> （原始值入冊，語義未解，**不得引用**）；`CRegisterItemDlg`（`sub_5E21C4`@005E21C4）緊湊 5 欄描述子（geometry 12..16、無
> `[61]/[62]`）與 stack 描述子族並存——**兩個控制描述子家族待分類，非阻斷、無伺服器對齊需求**；`[62]` 全域語義未解（`sub_46E556` 定義仍未讀），
> **不影響已裁決項**。④ **BBS／公告 client↔server 對等裁決（維持、文件化）**：客戶端 `sub_5B62E8`（BBS 送出，`CGuildBBSWnd`）body
> **≥4**、`sub_5B8F9E`（CGuildNoticeDlg 公告送出）標題 **≥1**・內文 **≥1**，兩者皆須過 curse filter `sub_64F450`
> （失敗→「CurseWarnMsg」阻擋）；伺服器 `handleGuildBoardAction`（C→S 338）action 0 body **≥1**、action
> 2/4「標題與內文至少其一非空」、curse 以 `world.filterChat()` **遮罩（mask）而非拒絕**——刻意設計差異（伺服器不可輕信客戶端驗證；遮罩不破壞舊客戶端；
> 拒絕式對等會誤傷合法輸入），真上限（72／40／200）已於 `7c19ee7` 對齊；**最小長度不構成安全邊界**；**不實作拒絕式對等**。⑤ **入站字串有界性終局裁決**：
> **222 處
> `r.str()` 呼叫點全數有界**——`u16` 長度前綴 ≤65,535 B；socket RX 緩衝 `MAX_RX_BUFFER_BYTES=262,144`（S→C 側 512 KiB）、
> C→S 逐幀 payload `MAX_RX_PACKET_LEN=131,070` 超限即 `FramingError` 斷線計 `framingErrors`；
> `PacketReader.str()` 逐段 `check()` 越界 `RangeError`→`malformedPackets`；`enqueueDispatch` 深度 256 上限。同行無
> slice／常數之上界者（lobby 155／219、common 241／286／606–607、login
> 478／505／512／676–681／748／788／807／856／858／1028／1048／1491、room 268／271 等）為**語意放行**（讀取後 trim／比對或刻意丟棄），
> **非缺失、無需變更**。⑥ **SQL 全量重比對**：全部 src 之 `INSERT INTO`／`UPDATE` **70 條** vs `schema.sql`（已內建全部
> migration 欄位）→ **0 違例**；`runMigrations()` 僅服務 legacy 且 `hasColumn` 防護；`idx_reports_reporter_id`
> runtime-only 維持（file-level 會令 legacy 建索引失敗）。⑦ **Phase 196（`7c19ee7`）補登**：megaphone 每行→**64**／Guild
> BBS action 0 內文→**72**／公告 action 2/4 標題→**40**／內文→**200**；新增 e2e Phase 196 ×4 案例；`packets/03/04`
> 已補欄位寬度與截斷口徑；**`MAX_CHAT_TEXT_LEN=200` 裁決維持**；`7c19ee7` commit message 內 `78,018` 為誤植（實測 **79,018**）。
> ⑧ **驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **307 pass / 0 fail / 79,018 expects / 4 檔**（
> `7c19ee7` 後首次全新實跑再確認）；`--coverage` lcov 重算
> **92.91% line（23,325/25,104）／96.03% function（1,330/1,385）
> ／files＝38**（與 #121 一致，src 未動）；src LOC **36,901**（39 檔；`+21`＝`util/text.ts` 裁決常數）／test LOC
> **49,303**（e2e **46,687**）；**實機冒煙 7/7 PASS**（全新臨時實例 ports `19310-19315`／metrics `19321`，
> `BNB_METRICS_TOKEN` 配置下）：UDP `030002b3`、4×TCP ver=34、anon `/metrics` **401**、Bearer **200**（1,335 B）
> 、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer `/health`（含
> uptimeSec/sessions/rooms/activeMatches 4 營運欄位）；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB
> `integrity_check=ok`／`fk_check` 空／`schema_version=3`／**21** `idx_*`。⑨ **文件同步**：README／
> `server/README.md`（現行 307／79,018／92.91／96.03／36,901 行／test 49,303）、本報告／`docs/AUDIT_LOG.md`／
> `docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` 新增 #122 戳、`docs/EXHAUSTIVE_INVENTORY.md` #122 row／§H
> 測試列→**79,018**／§H 外鍵列→**307／79,018**／§I-2 e2e→**46,687**。⑩ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、
> 官方 SSO／金流、Docker daemon 實跑——與 §I 相同；⑪
> **剩餘未知全為環境性／設計性，非缺失；本輪零 src／零 test 變更**。⑫ **CI run
> `48922913741`（commit `b1245e9`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#122）與 `docs/AUDIT_LOG.md`。

### 第四十三輪（2026-12-12）

> **2026-12-12 第四十三輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度＝**FK-cascade 覆蓋面與 legacy reports 相容性**）。① **真缺失 2
> 項已修**：`guild_requests.char_id`／`coupon_redemptions.account_id`（PK 非左端：`PK(guild_id, char_id)`／
> `PK(code, account_id)`）先前無 leftmost `idx_*`，`foreign_keys=ON` 下 `deleteAccount` 級聯退化為全表掃描——
> `schema.sql` 新增 `idx_guild_requests_char_id`／`idx_coupon_redemptions_account_id`（file-level
> `CREATE INDEX` 17→**19**）；`reports.reporter_id` 同類缺口 → `runMigrations()` 建立
> `idx_reports_reporter_id`（`hasColumn` 防護；最舊支援之 legacy `reports` 無此欄，correct-by-construction 跳過——實測
> 20 `idx_*`）。② **新增 Phase 195 守衛**（ON DELETE CASCADE FK 欄必為某 index/PK/UNIQUE 左端；暫刪 3 索引負向控制復現紅／還原綠）。③
> **連帶修正**：e2e 兩處 `idx_%` 斷言 18→21、protocol_inventory Phase 192 17→19、`packets/09` SQLite 索引口徑同步。④
> **驗證**：`tsc` **0 錯誤**；`bun test` **306 pass / 0 fail / 78,953 expects / 4 檔**（連續 3 次全綠；同輪一次全量重跑出現 1
> flaky fail（重型 e2e 時序敏感）後全綠）；coverage（lcov 重生）**92.91% line（23,325/25,104）／96.03%
> function（1,330/1,385）／files＝38**；src LOC **36,880**／39 檔；test LOC **49,229**。⑤ **實機冒煙 7/7
> PASS**（ports `18900-18905`／metrics `18911`，`BNB_METRICS_TOKEN` 配置下；anon `/metrics` **401**、Bearer
> **200**、prom 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer `/health` **91 B**；SIGTERM 乾淨停機、埠全關閉、
> 臨時 DB 已刪、DB `0600`／`integrity_check=ok`／`fk_check` 空／`schema_version=3`／fresh **21** `idx_*`；另實測最舊
> `reports` 形狀 legacy DB → 20 `idx_*`、`idx_reports_reporter_id` 正確跳過、`schema_version=3`）。⑥
> 剩餘未知全為環境性／設計性，非缺失。⑦ **CI run `48914221799`（commit `3efb6ff`，branch `arena/4d7fcb9c-bnb-tw-34`）
> success**。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#121）與 `docs/AUDIT_LOG.md`。

### 第四十二輪（2026-12-12）

> **2026-12-12 第四十二輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**交叉驗證所有面向＋硬編碼逐一歸類**）。① **4 項真缺失已修**：死狀態
> `room.syncObjects`／`NetSyncObject` 整體移除（全庫零 writer；sync objects 為客戶端 → 客戶端 P2P（UDP opcode 4，TW v34
> `CNetSyncMan` `sub_5FD97C`／`sub_5FCBA1`），伺服器僅轉售 `C→S 138 → S→C 180` lifecycle，比對 `CA.exe.c` 確認）／
> `adminCli send-memo` 內文靜默截斷 200→**300**（`MAX_MEMO_BODY_LEN`，對齊 `C→S 300`）／房間標題 backstop
> 60→**40**（handler 本就 40；統一 `MAX_ROOM_TITLE_LEN`）／房間密碼 backstop 24→**16**（handler 本就 16；統一
> `MAX_ROOM_PASSWORD_LEN`；行為不變）。② **硬編碼歸名（新增 `server/src/util/text.ts`）**：8 個共用上限常數（
> `MAX_CHAT_TEXT_LEN` 200／`MAX_MEMO_BODY_LEN` 300／`MAX_TARGET_NAME_LEN` 32／`TW34_NAME_MAX` 24／
> `MAX_BROADCAST_TEXT_LEN` 240／`MAX_PASSWORD_LEN` 128／`MAX_ROOM_TITLE_LEN` 40／`MAX_ROOM_PASSWORD_LEN`
> 16），約 36 處 inline 字面值歸名；`MAX_PASSWORD_LEN` 由 login.ts function-local hoist 共用。剩餘 slice
> 字面（64/120/400/255…）皆單一用途有界，文件化。③ **機械交叉驗證全綠**：SQL↔schema 全量比對（INSERT
> /UPDATE/SELECT，含 9 欄
> `ALTER TABLE ADD COLUMN` migrations）0 違例（4 處 JOIN alias 假陽性核對無誤）；catalogs 完整性審計全綠
> （重複鍵 0、
> `SHOP_ITEM_MAP` 19/19、starter ⊆ catalog 0 缺、packages 0 缺/0 自參照）；Admin CLI HELP 44＝arity
> 43＋send-memo（variadic）、`COMMAND_FLAGS` per-command 白名單一致；`Math.random`／`eval`／`child_process`
> ／硬編碼憑證＝**0**；`process.env` 直讀僅 config/tools；`handleRaceCheckpoint`「checkpoint 驗證未實作」
> 裁定為**設計性**（CA.exe 無伺服器端 lap 驗證，client counter 不採信）。④ **驗證**：`tsc` **0 錯誤**；
> `bun test` **305 pass / 0
> fail / 78,949 expects / 4 檔**（移除 1 個 syncObjects expect；兩次重跑一致）；coverage（lcov 重生）**92.91%
> line（23,323/25,102）／96.03% function（1,330/1,385）／files＝38**（text.ts 100/100）；src LOC **36,874**／39
> 檔；test LOC **49,167**。⑤ **實機冒煙 7/7 PASS**（全新臨時實例 ports `18780-18790`／metrics `18811`，
> `BNB_METRICS_TOKEN` 配置下；anon `/metrics` **401**、Bearer **200**、prom 恰 **43** `# TYPE`、anon `/health`
> **36 B**、Bearer `/health` **91 B**；SIGTERM 乾淨停機、臨時 DB 已刪、DB `0600`）。⑥ 剩餘未知全為環境性／設
> 計性，非缺失。⑦ **CI run
> `48908860966`（commit `cc1a580`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#120）與 `docs/AUDIT_LOG.md`。

### 第四十一輪（2026-12-12）

> **2026-12-12 第四十一輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**全新面機械核驗「Map/Set 有界性總表」——handlers／tools／data／db 四層所有
> `new Map`／`new Set` 建立點覆核＋per-session／world 級有界性實測**）。① handlers 層 25 處（game 4／room 9（
> `VALID_GAME_MODES` readonly）／login 4／lobby 1／router 4 gating sets／square 常數上限 256·16·64·8·drops
> 49·fuse 2,500ms）、tools 層 20（adminCli 18 flag 白名單＋2 readonly flag Set）、data 層（externalConfig 13
> `ALLOWED_*` 白名單＋`SERVER_KEY_TO_ENV` 34 keys 1:1／packSubformats 33 解析期區域／packArchive 區域／catalogs 模組級
> readonly 靜態圖）、db 層 2——**全部區域常數或 readonly 文件化常數，0 無界狀態**。② per-session 有界性實測：`pendingProposals`
> ≤2（key＝1P/2P charId，第三方 proposer 覆寫同 key＋S→C 252(15) 解鎖）、`pendingPkChallenges` ≤32 FIFO、
> `invitedRooms` ≤32 FIFO、`pendingGuildInvite` 單一可空；disconnect／`C→S 12`／kick／password-change 全清。③
> world 級全綠：`pruneRateLimitTrackers` 15 tracker 全涵蓋；`authTokens` `MAX_AUTH_TOKENS` hard-cap＋
> `activeKeys`＋24h TTL；`sessionsByAuthKey` 空桶即時回收；`squareDominoes` 雙 TTL；`squareReservedRooms` 60s
> reap；`roomsByChannel` 空內層 Map 回收（#108）；`room.bombs` ≤512／slot ≤64；TX backlog 4 MiB／dispatch depth
> 256。④ 機械核驗全綠：`process.env` 直讀僅 config(7)/tools(3)；WorldMetrics 33 欄無死計數器；env 52=52；live prom 恰
> **43** `# TYPE`；markdown 表格（fence 排除法）**1,118 rows / 0 unclosed**；本地連結 **0 斷鏈**；`.skip`／`.only`／
> `Math.random`／`as any`／TODO＝**0**。⑤ **實機冒煙 7/7 PASS**（全新臨時實例 ports `18760-18770`／metrics `18791`，
> `BNB_METRICS_TOKEN` 配置下；anon `/metrics` **401**、Bearer `/metrics` **200**、anon `/health` **36 B**、
> Bearer `/health` **91 B**、Bearer prom 恰 **43** `# TYPE`；UDP `030002b3`；4×TCP ver=34；SIGTERM 乾淨停機、臨時
> DB 已刪、DB `0600`）；另記未設 token 之 localhost 實測 anon `/metrics` **200**（loopback＋無 token 設計性開放）。⑥ **本輪 0
> src／0 test 變更**；`tsc` **0 錯誤**；`bun test` **305 pass / 0 fail / 78,950 expects / 4 檔**（連續 3 次全綠，
> 數值不變）；coverage **92.91% line / 96.10% function**（23,311/25,089；functions 1,331/1,385；files=37）。⑦
> **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端／官方 SSO·金流／Docker daemon／官方營運資料／GameGuard——與前輪相同。**CI run
> `48905402479`（`7c3717c`）success**（`build-and-test` 全綠）。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#119）與
> `docs/AUDIT_LOG.md`。

### 第四十輪（2026-12-11）

> **2026-12-11 第四十輪 Login UDP 專項複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**Login UDP（`:3839`，`loginPort+1`）
> 及其相關之再三交叉盤點：probe framing／CRC8／per-IP PPS／tracker 表／metrics／smoke／docs**）。① **真缺失（已修）**：probe 的
> per-IP PPS 追蹤表只插入、過期條目恆留——1 秒窗過期後 entry 仍佔位（僅表滿 `maxUdpProbeIpTrackers`＝16,384 時才被動回收），
> `bnb_udp_probe_tracked_ips` gauge 與表本體單調增長。**修復**：`net/udp.ts` 新增 `PROBE_SWEEP_INTERVAL_MS = 15_000`
> 的 `unref` 週期 sweeper（`startLoginUdpProbe` 第 5 參數 `sweepIntervalMs`；`maxPpsPerIp <= 0` 或
> `sweepIntervalMs` 非有限／`<= 0` 時不建立；sweep 刪除 `windowStartMs > now` 或 `now - windowStartMs >= 1_000`
> 之條目後 gauge 歸零；sweep 內部例外隔離 `udp_probe_sweep_error`，listener 永不倒下；`close()` `clearInterval`）。② **新增
> Phase 194 ×3**（`tests/e2e_server.test.ts`）：20ms cadence gauge 1→0／`maxPpsPerIp=0` 不建 timer＋`close()`
> 冪等／故障注入下 sweeper catch 觸發 `udp_probe_sweep_error` 且 probe 續答。③ **文件錨點修復**：`00_INDEX` 登入 UDP 探測引用
> `08 §4`→**`08 §3`**；`08 §6` 編號第 4 項升格為 **`### 6.4`**（並補 `### 6.1`–`6.3` 標頭）——歷次引用 `08 §6.4` 現可解析。④
> **裁定**：`decodeMtUdpFrame`／`decodeMtUdpFrames` src 零呼叫（僅測試）——保留；TV7 CRC8（`A6`/`B3`）`bun -e` 實測一致；
> payload<2B／非 `op=5` 靜默忽略為設計性；S→C 127 不送等設計性決策不變。⑤ **實機冒煙 7/7 PASS**（臨時實例 ports `18730-18735`／metrics
> `18790`）：UDP `030002b3`、4×TCP ver=34、anon `/health` **36 B**、anon `/metrics` **401**、Bearer prom 恰
> **43** `# TYPE`、`bnb_udp_probe_tracked_ips 1`；SIGTERM 乾淨停機、臨時 DB 已刪、DB `0600`。⑥ **驗證**：`tsc` **0
> 錯誤**；`bun test` **305 pass / 0 fail / 78,950 expects / 4 檔**（+3 tests／+8 expects）；coverage **92.91%
> line / 96.10% function**（23,311/25,089；files=37；functions 1,331/1,385）；`net/udp.ts` **89.2%
> line（307/344）／90.9% function（20/22）**（剩餘 37 行＝kernel/OS 防禦臂＋relay catch 臂＋probe sweeper 結構性不可達 else
> 分支；未偽造覆蓋）；src LOC **36,843**／test LOC **49,169**。⑦ **未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端／官方
> SSO·金流／Docker daemon／官方營運資料／GameGuard——與前輪相同。
> **CI run `48902988217`（`f505158`）已 success（
> `build-and-test` 全綠）。** 詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#118）與 `docs/AUDIT_LOG.md`。

### 第三十九輪（2026-12-11）

> **2026-12-11 第三十九輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**機械掃描回歸＋repo-integrity 守護實作＋makeMultisvr 殘餘分支補覆蓋**）。①
> **機械掃描回歸 0 命中**：544 個匯出函式/常數/類別跨 src＋tests 引用計數→**0 真死匯出**；空 catch 4 處全數刻意（IPv4 驗證／euc-kr
> TextDecoder 能力偵測／missingSprites 累計 ×2，皆有註解）；
> `console.*` 僅 index/tools/logger＋3 處刻意 fallback；
> 機密樣式（私鑰/AKIA/ghp_/xox*/AIza*）tracked 檔 **0 真憑證**（僅文件自指陳述與測試 fixture）；`.gitignore` 涵蓋 `.env`/
> `config.json`/`*.db*`/`coverage/`；compose/Dockerfile/CI 複核（非 root、read-only、cap_drop ALL、
> no-new-privileges、SHA 釘選）一致。② **新增 Phase 192**（`tests/protocol_inventory.test.ts`）：repo-integrit
> y
> 守護——CA.exe `5,244,882` B、`CA.exe.c` `796,228` 行、`//----- (addr)` marker **32,625**（實測斷言）；
> PACKET_PROTOCOL headline 數值（`5,244,882`/`796,228`/`32,625`/`235`/`332`/`331`/`381`/`382`）；11 個
> packets/ 文件存在性；00_INDEX 覆蓋率表 `235`/`332` 首格；schema.sql **18 表（17 領域＋schema_meta）／17 `CREATE INDEX`
> **；bun 1.4.5 於 package.json／Dockerfile／CI／README 四處一致釘選。③ **新增 Phase 193**：makeMultisvr parser 錯
> 誤分支（
> `--entry` 三段/四段、port/group 越界、`--inspect`/`--out` 空白、預設建置路徑 127.0.0.1:3838 g0、`--port 0/65536`、
> `--group 256/z`）＋ multi-group .ssd 解析迴圈（合成 `groupCount=1` SmartStream 檔）——line 覆蓋率 makeMultisvr.
> ts
> **65.0→73.7%**。④ **全新實跑**：`tsc` **0 錯誤**；`bun test` **302 pass / 0 fail / 78,942 expects / 4 檔**
> （+2
> tests／+50 expects）；coverage **92.91% line（23,291/25,068）／96.03% function（1,329/1,384）** files=37；
> src
> LOC **36,806**／test LOC **49,072**。⑤ **實機冒煙 7/7 PASS**（全新臨時實例 ports 38960–38965／metrics 38926；UDP
> `030002b3`、login `ssdSync=[192,2,1,51]`、anon `/health` **36 B**、anon `/metrics` **401**、Bearer prom
> 恰 **43** `# TYPE`；SIGTERM 乾淨停機埠全關閉；DB `0600`、`integrity_check=ok`、`fk_check` 空、
> `schema_meta schema_version=3`、**runtime 19 表＝schema 18 表＋`sqlite_sequence`**）。⑥
> **未完成（環境限制，無法宣稱）**：
> Windows 實機 CA.exe 端對端／官方 SSO·金流／Docker daemon／官方營運資料／GameGuard；剩餘未知全數為環境性或設計性，非缺失。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#117）與 `docs/AUDIT_LOG.md`。**CI run `48895987712`（`ac60527`）已
> success（`build-and-test` 全綠）。**

### 第三十八輪（2026-12-11）

> **2026-12-11 第三十八輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**金流原子性路徑覆核＋Admin CLI 三重註冊閉合審計**）。① **金流原子性路徑覆核**：
> `buyMarketListing`（transaction＋條件式 `UPDATE ... WHERE status = 0` 防雙賣、扣款→入帳單一交易、稅額夾取、溢位安全 proce
> eds
> 分塊累加）、`claimGift`（transaction＋條件式 `UPDATE ... WHERE claimed = 0`＋`changes === 0` 即放棄、inventory
> cap
> 預檢）、`redeemCoupon`（transaction＋每帳號唯一 `coupon_redemptions` PK 硬性背板＋check-then-increment 同步序列化下安
> 全）；
> gachapon/weighted pool 以 `node:crypto.randomInt`（CSPRNG）抽獎、池上限 256 項／weight 1..1,000,000／total ≤
> 2^48−1 均有界。② **Admin CLI 三重註冊閉合審計並實作守護**：HELP_TEXT **44** 指令 = `COMMAND_MAX_POSITIONAL` 43 key
> s＋
> `send-memo` 特例 = main switch 38 cases＋6 個 pre-SQLite 離線處理器（`check-config`/`inspect-assets`/
> `list-assets`/`export-asset`/`export-map-catalog`/`render-font`）——dispatch↔known↔help 三集合完全相等、
> `isKnownAdminCommand` 閉合，且 `bun admin -- help` 實跑恰 **44** 指令 ✓ README 宣稱屬實。③ **新增
> `tests/protocol_inventory.test.ts` Phase 191**：上述 parity 釘死（44/43/38/6 結構性不變量＋三集合相等斷言）。④
> **實機冒煙 7/7
> PASS**（全新臨時實例 ports 38950–38955／metrics 38916；UDP `030002b3`、Login `ssdSync=[192,2,1,51]`、anon
> `/health` **36 B**、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機、埠全關閉、臨時 DB
> 已刪；
> DB `0600`／`integrity_check=ok`／`fk_check` 空／`schema_version=3`、18 表）。⑤ **驗證**：`tsc` **0 錯誤**；
> `bun test` **300 pass / 0 fail / 78,892 expects / 4 檔**（+1 test／+14 expects＝Phase 191）；coverage
> **92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384；src 不變）；src LOC
> **36,806**／test LOC **48,965**；`git fsck --full` exit **0**（10 個既知 benign dangling blobs）。⑥
> **依然未宣稱**：Windows 實機 CA.exe 端對端／官方 SSO·金流／Docker daemon／官方營運資料／GameGuard；剩餘未知
> 全數為環境性或設計性，非缺失。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#116）與 `docs/AUDIT_LOG.md`。**CI run `48892705552`（`32ace7a`）已
> success（`build-and-test` 全綠）。**

### 第三十七輪（2026-12-11）

> **2026-12-11 第三十七輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**封包文件交叉引用完整性機器化＋Phase 引用一致性＋安全面覆核**）。① **兩項新機械審計**：A.
> 全 docs 抽出 `C→S <n>`／`S→C <n>` 引用 →
> **`packets/03..07` 內全部引用皆指向已文件化 opcode（0 dangling）**；B. 全 docs 之
> `Phase NNN` 引用 ↔ src/tests 實作對照 → **0 缺漏**（測試 Phase 4..189 連續涵蓋、無文檔引用不存在階段）。②
> **安全面覆核**：密碼路徑
> `Bun.password.hash`（Argon2id）＋missing-user dummy-hash 延遲均攤＋auto-register TOCTOU 以條件式 `INSERT` 處理；
> 無
> `subprocess`／`eval`／`allocUnsafe`／`parseFloat`／無界 `new Array()`／path-with-client-var；`db.exec` 之
> 唯一插值
> `PRAGMA busy_timeout` 受 `clampInt` 夾取（已知安全）；gift claim 採 transaction＋條件式
> `UPDATE ... WHERE claimed = 0`（`changes === 0` 即放棄，杜絕重複領取）；無 `.only`／`.skip` 聚焦測試。③
> **新增
> `tests/protocol_inventory.test.ts` Phase 190**：`packets/03..07` 內每個 `C→S`／`S→C` opcode 引用皆 ∈ 已文件
> opcode 集（涵蓋率守護）。④ **實機冒煙 7/7 PASS**（全新臨時實例 ports 38940–38945／metrics 38914；UDP
> `030002b3`、Login
> `ssdSync=[192,2,1,51]`、anon `/health` **36 B**、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`
> ；SIGTERM 乾淨停機（正確單 PID kill）、埠全關閉、臨時 DB 已刪；DB `0600`／`integrity_check=ok`／`fk_check`
> 空／
> `schema_version=3`、18 表）。⑤ **驗證**：`tsc` **0 錯誤**；`bun test`
> **299 pass / 0 fail / 78,878 expects / 4
> 檔**（+1 test／+257 expects＝Phase 190）；coverage **92.87% line / 96.10% function**（23,280/25,068；
> files=37；functions 1,330/1,384）；src LOC **36,806**／test LOC **48,933**；`git fsck --full` exit **0**。
> ⑥ **依然未宣稱**：Windows 實機 CA.exe 端對端／官方 SSO·金流／Docker daemon／官方營運資料／GameGuard；剩餘未知全數
> 為環境性或設計性，非缺失。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#115）與 `docs/AUDIT_LOG.md`。⑦ **CI `48889333966`
> success**（2026-12-11 push `6c3df0e`）。

### 第三十六輪（2026-12-11）

> **2026-12-11 第三十六輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**沙箱 git 中繼資料損毀後之完整性失而復得＋config.example.json↔ALLOWED_*
> 白名單守護實作**）。① **沙箱 `.git` 中繼資料損毀並修復（關鍵）**：本輪開場即發現 `HEAD` 被重置為固定初始 commit `f31c03f`（全部 106 個追蹤檔變為
> untracked、本地分支參照與遠端追蹤分支參照遺失、fsck 僅列 33 個初始檔）——依 #85 先例 `git fetch origin arena/4d7fcb9c-bnb-tw-34`（→
> `FETCH_HEAD` = `af6f784`），**先逐檔 `hash-object` 對帳**（remote tree 106 檔：**0 missing／0 mismatch／0 額外
> untracked**，工作樹位元組級相同）才 `git reset --hard FETCH_HEAD` → HEAD 回復 `af6f784`、工作樹 clean、fsck exit **0**。
> ② **沙箱工具鏈遺失並重建**：`/usr/local/bin/bun` 消失＋`server/node_modules` 僅賸 1 項目錄 → `npm i -g bun@1.4.5`＋
> `bun install --frozen-lockfile`（8 packages，與 CI 路徑一致）。③ **新增 `tests/protocol_inventory.test.ts`
> Phase 189**：`config.example.json` 全部 root keys／`economy`／`settlement`／`rateLimits`／巢狀
> `extraShopItems`／`extraPackages`／`extraQuests`／`starterItems`／`gachaPool`／`eggPool` 均 ⊆ 對應
> `ALLOWED_*_KEYS` 且頂層／集合項數值釘死（`ALLOWED_ROOT_KEYS` 18、`ALLOWED_SERVER_KEYS` 34、`ECONOMY` 40、
> `SETTLEMENT` 19、`RATE_LIMIT` 34——皆與文件 `#86` 之 34 項紀錄一致）；初次誤植 `rootKeys.size=19`（實為 18）首跑即紅、修正後綠。④
> **冒煙 7/7 PASS**（全新臨時實例 ports 38930–38935／metrics 38912；UDP `030002b3`、Login `ssdSync=[192,2,1,51]`、
> anon `/health` **36 B**、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機——本輪初次
> kill 指向錯誤 PID、殘留進程已補殺、埠全關閉、殘留臨時檔已刪；DB `0600`／`integrity_check=ok`／`fk_check` 空／
> `schema_meta schema_version=3`、18 表）。⑤ **驗證**：`tsc` **0 錯誤**；`bun test`
> **298 pass / 0 fail / 78,621
> expects / 4 檔**（+1 test／+182 expects＝Phase 189）；coverage **92.86% line / 96.03% function**（src 不變）；
> src LOC **36,806**／test LOC **48,888**；`git fsck --full` exit **0**。⑥ **依然未宣稱**：Windows 實機 CA.exe
> 端對端／官方 SSO·金流／Docker daemon／官方營運資料／GameGuard；剩餘未知全數為環境性或設計性，非缺失。詳見 `docs/EXHAUSTIVE_INVENTORY.md`
> （#114）與 `docs/AUDIT_LOG.md`。⑦ **CI `48884848171` success**（2026-12-11 push `9ea2a47`）。

### 第三十五輪（2026-12-11）

> **2026-12-11 第三十五輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**C→S 文件數值口徑全庫審計＋gating sets 守護＋env 逐 token 複驗＋冒煙重跑**）。
> ① **發現並修正 docs 數值漂移**：`03_CS_GENERAL_AND_GAME.md` 引言與 `64..159` 部標題原稱
> **`PKT_GAME`「89 個」／「合計 120 個
> Opcode」**——實測 0..47＝**31**、64..159＝**90** 個紀錄（89 活躍＋保留 `CS 119`），合計 **121 個**；`04_CS_EXTENDED.md`
> 引言「03 的 120 個」→ **121 個紀錄（120 個活躍）**。②
> **新增 `tests/protocol_inventory.test.ts` Phase 188**：4 個
> gating sets（`PRE_AUTH`/`LOGIN_SERVICE`/`LOGIN_ONLY`/`SQUARE_ONLY`）⊇ documented 守護＋設計不變量（
> `LOGIN_ONLY ⊂ LOGIN_SERVICE`、`SQUARE_ONLY ∩ LOGIN_SERVICE = ∅`）＋03/04 文件宣稱數值（31／90／121／114／235）釘死。
> ③
> **env 複驗 1:1**：`BNB_*` src token **55** − 3 TS 常數 = **52** ↔ `.env.example` 50 active＋2 commented
> 別名（`BNB_CONFIG_FILE`/`BNB_PUBLIC_HOST`，皆 README 有列）——0 缺失 0 多餘；
> `admin -- check-config config.example.json` **exit
> 0**（economy/settlement/rateLimits/guild/prizePools/fxAssets 12/12 明細輸出）。④ **實機冒煙 7/7 PASS**（全新臨時實例
> ports 38920–38925／metrics 38910；anon `/health` 36 B、anon `/metrics` 401、Bearer `/health` 含 4 欄位、
> Bearer prom 恰 **43** `# TYPE`；UDP `030002b3`；SIGTERM 乾淨停機；DB `0600`／`integrity_check=ok`／`fk_check`
> 空／`schema_meta schema_version=3`（raw pragma `schema_version`＝SQLite 內部計數 36 屬常態、非應用版本；18 表）、臨時 DB
> 已刪）。⑤ **驗證**：`tsc` **0 錯誤**；`bun test` **297 pass / 0 fail / 78,439 expects / 4 檔**（+1 test／+50
> expects＝Phase 188）；coverage **92.86% line / 96.03% function**（23,279/25,068；files=37；src 不變）；src LOC
> **36,806**／test LOC **48,826**；`git fsck --full` exit **0**（同 10 個 benign dangling blobs）；markdown
> 表格 1,112 rows **0 issues**、連結 **0 斷鏈**。⑥ **依然未宣稱**：Windows 實機 CA.exe 端對端／官方 SSO·金流／Docker
> daemon／官方營運資料／GameGuard；剩餘未知全數為環境性或設計性，非缺失。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#113）與
> `docs/AUDIT_LOG.md`。⑦ **CI `48847023444` success**（2026-12-11 push `c10d79e`）。

### 第三十四輪（2026-12-11）

> **2026-12-11 第三十四輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**實機冒煙＋S→C 文件內部算術全面機械閉合＋inventory 守護測試實作**）。①
> **實機冒煙（全新臨時實例，高位埠段 38910–38915、metrics 38900）7/7 PASS**：UDP 探針 `030005a6`→`030002b3`、Lo
> gin TCP
> `ver=34 ssdSync=[192,2,1,51]`、Channel/Shop/Square TCP 握手、anon `/health` **36 B**（
> `{status:"ok",protocolVersion:34}`）、anon `/metrics` **401**、Bearer `/health` 含 4 營運欄位、Bearer
> `?format=prom` 恰 **43** `# TYPE`；SIGTERM 乾淨停機、臨時 DB 已刪。② **SQLite 覆核**：檔案 `0600`、
> `integrity_check=ok`、`foreign_key_check` 空、`schema_version=3`、18 表。③
> **S→C 文件內部算術首次機器閉合並入庫**：
> packets/05–07 全部記法（table rows＋compound cells `61, 64`/`226..234`/`39..45`/`375, 376`＋初始同步第二欄列
> 1/2/51/67＋bullets 128/131＋component tables 133/162/163/164/178）展開＝恰 **331**；∪ `00_INDEX` 54-entry
> 空號清單＝**381 slots 全覆蓋**；∩＝{35, 36, 37, 197}（4 條相容 no-op ack）——文件宣稱之「331 逐 opcode 文件＋50 空
> 號＋4 ack＝381」
> 現以程式證明，並新增 `tests/protocol_inventory.test.ts` **Phase 187** 守護。④ **驗證（HEAD 全新實跑）**：`tsc`
> **0 錯誤**；
> `bun test` **296 pass / 0 fail / 78,389 expects / 4 檔**（+1 test／+4 expects，Phase 187）；coverage
> **92.86% line / 96.03% function**（23,279/25,068；files=37；src 不變）；`adminCli stats` exit 0；
> `git fsck --full` exit 0；src LOC **36,806**／test LOC **48,782**。⑤ **依然未宣稱**：Windows 實機 CA.exe 端對端／官方
> SSO·金流／Docker daemon／官方營運資料／GameGuard；剩餘未知全數為環境性或設計性，非缺失。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#112）與
> `docs/AUDIT_LOG.md`。⑦ **CI `48841897401` success**（2026-12-11 push `736d7cc`；docs 記錄 commit
> `d0a6388` 被 concurrency 取消、`a2d00a0` CI `48842543895` success）。⑧ **git 物件健康覆核**：
> `git fsck --full`
> exit **0**，惟列 **10 個 dangling blobs**（皆 cat-file 抽驗為歷史文件／src 舊版快照：`FINAL_AUDIT_REPORT`／
> `SERVER_AUDIT` 舊版、`packets/09`、README、`server/README`、`EXHAUSTIVE_INVENTORY`、`handlers/square.ts`、
> `world.ts`、`tests/e2e_server.test.ts`、`EXHAUSTIVE_INVENTORY` 舊版）——**0 憑證、無指標殘留**、`.git`
> 未擅動；
> 先前「dangling blob 已不存在」筆記已與現況不符，本輪以實測值為準。

### 第三十三輪（2026-12-11）

> **2026-12-11 第三十三輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**config 死鍵全量反查＋git 物件健康＋branch diff 憑證掃描＋metrics
> parity 守護實作**）。① **Config 鍵全量反查 0 死鍵**：economy 39 鍵＋`aiBattleReward`、rateLimits 34 鍵、settlement 19
> 鍵**逐鍵反查 src 消費點（排除 config.ts 自身與測試）→ 全數有消費（0 未接線／0 硬編碼殘留）**。② **Git/憑證掃描**：`git fsck --full` exit 0；
> `master...arena` diff 之憑證樣式掃描（`BEGIN PRIVATE KEY`／`AKIA`／`ghp_`／`xox*`／`password:=`…）僅 2 筆假命中（測試
> fixture `pw\x07\x7f1` 控制字元密碼＋#88 文件自指陳述），**0 真憑證**。③ **新增 `tests/protocol_inventory.test.ts` Phase
> 186**：`WorldMetrics` 介面 33 欄（32 counter＋`startedAt`）↔ prom emitter 1:1 parity——每個 counter 欄恰被
> `counters.<field>` 引用一次、emitter 無界外引用、`# TYPE` 恰 43（32 counter＋11 gauge）；補 `m[1]!` 修正
> `noUncheckedIndexedAccess` 下 tsc 錯誤。④ **全新實跑**：`tsc` **0 錯誤**；`bun test` **295 pass / 0 fail /
> 78,385 expects / 4 檔**（+1 test／+70 expects，Phase 186）；coverage **92.86% line / 96.03%
> function**（23,279/25,068；files=37；functions 1,329/1,384，src 不變）；src LOC **36,806**／test LOC
> **48,714**。⑤ **依然未宣稱**：Windows 實機 CA.exe 端對端／官方 SSO·金流／Docker daemon／官方營運資料／GameGuard；
> 剩餘未知全數為環境性或設計性，非缺失。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#111）與 `docs/AUDIT_LOG.md`。

### 第三十二輪（2026-12-11）

> **2026-12-11 第三十二輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**全新面機械核驗第二輪＋協定文件 parity 守護實作**）。① **發現並修正
> `docs/SERVER_AUDIT.md` 第三十一輪章節 1 處錯誤**：timer 清單誤植不存在之 `metricsSweep(×2)` → 更正為
> `maintenanceTimer`
> （前輪文件出於記憶推斷所致）。② **新增 `tests/protocol_inventory.test.ts` Phase 185**：`src/` 全部
> `withOpcode(N)`／
> `sendEmpty(N)` 字面量皆必須出現於 packets/05–07 文件（S→C 189 個 emitter ↔ 文件 parity 守護；typed-union 參數
> 192|2|1|51、301|302、344|345、330 逐一核實；sendEmpty 實際呼叫點 48/70/316 皆文件有據）。③ 全面機械核
> 驗（全新執行，非引用前輪）：router C→S
> 235 case ↔ docs 03/04 精確一致（雙向差集皆 ∅）；WorldMetrics 33 欄 32 counter 0 死計數器；prom `# TYPE` 恰 43（32+11）、
> `service=` 4 label 全靜態；metrics 授權 SHA-256 digest＋`timingSafeEqual`；count→loop 16 處逐一重測夾取；timer 10
> 建立點全 `unref`；schema 18 表／索引 17（schema.sql）＋1（`idx_reports_target_char_id`，runMigrations 另 3 個為冪等
> no-op）／`SCHEMA_VERSION=3`；`.env.example` 與 src 55 個 `BNB_*` 1:1（3 個 `BNB_*` 常數為假陽性）；
> `multisvr.local.ssd` 與 `makeMultisvr` 新產 **byte-for-byte 相同**；
> `admin check-config config.example.json` exit 0（FX 資產 12/12）；
> `bun install --frozen-lockfile --dry-run` 通過；0 CRLF／`Math.random` 0／TODO 0。④
> **驗證（HEAD 全新實跑）**：`tsc`
> **0 錯誤**；`bun test` **294 pass / 0 fail / 78,315 expects / 4 檔**（+1 test／+2 expects，Phase 185）；
> coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions 1,329/1,384，src
> 不變）；src LOC **36,806**／test LOC **48,688**。⑤ **依然未宣稱**：Windows 實機 CA.exe 端對端／官方 SSO·金流／Docker
> daemon／官方營運資料／GameGuard；S→C 127 不發送決策（`#94`/`#96`）不變；剩餘未知全數為環境性或設計性，非缺失。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#110）與 `docs/AUDIT_LOG.md`。

### 第三十一輪（2026-12-11）

> **2026-12-11 第三十一輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**竭盡式交叉複驗：WorldMetrics 全量對帳／客戶端 count→loop 全枚舉／timer
> 建立點全覆核／in-memory Map 有界性總表／交易邊界覆核／依賴與鎖檔覆核／文件機械審計**）。① **本輪 0 新缺陷、0 src 變更**（逐項 checklist 見
> `docs/SERVER_AUDIT.md` 第三十一輪章節）。② 驗證（HEAD `8427932` 全新實跑）：`tsc` **0 錯誤**；`bun test` **293 pass / 0
> fail / 78,313 expects / 4 檔**；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；
> files=37；functions 1,329/1,384）；src LOC **36,806**／test LOC **48,651**。③ **依然未宣稱**：Windows 實機 CA.exe
> 端對端／官方 SSO·金流／Docker daemon／官方營運資料／GameGuard；S→C 127 不發送決策（`#94`/`#96`）不變；剩餘未知全數為環境性或設計性，非缺失。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#109）與 `docs/AUDIT_LOG.md`。

### 第三十輪（2026-12-11）

> **2026-12-11 第三十輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**timer／socket-event／microtask 回呼的異常隔離缺口＋session
> dispatch FIFO 鏈次生失敗再審**）。① **`ClientSession.enqueueDispatch`**：`onError` reporter 自身拋錯會使 dispatch 鏈
> reject、之後同一 session 的每個 packet 靜默被吞——現 `run` 內 `onError` 加 `try/catch`、`prev.then(run, run)`、尾端
> `.catch(() => undefined)` 三層保險（Phase 180 以 reporter 必拋案例驗證 FIFO 順序）。② **`maybeEmitMatchStart`**
> 改為先解析收件者再翻轉 `matchStarted`（enumeration 失敗維持可重試，不再膠著於無 S->C 137）。③
> **TCP `close`／`error`
> ／framing-error 清理／`queueMicrotask(cleanupSession)`／`stopAll` 逐 session 迴圈／idle sweep 逐
> session／orphan reaper tick／UDP relay peer sweep／metrics `/health`・`/metrics`（JSON）・
> `/metrics?format=prom` 渲染** 全部補上 `try/catch`＋結構化日誌（`maintenanceTimer` 與 handler dispatch 早已具備同級保護；
> 先前任何次生例外皆會經 `uncaughtException` 觸發整機停機）。④ **`roomsByChannel` 空內層 Map 回收**：`deleteRoomIfEmpty` 於內層
> `size===0` 時一併刪除外層 channel 鍵。⑤ **`allocateUniqueNickname` 最終回退**改為 CSPRNG 候選＋驗證＋16
> 次嘗試上限（取代依賴毫秒時鐘的未驗證回退），全敗明確拋錯並 rollback。⑥ Phase 180（×3）＋Phase 181（×2）＋Phase 182（×1）＋Phase 183（×2）
> ＋Phase 184（×2，`squareDominoes` 未點燃（`state ≠ 2`）chain 牆鐘 TTL：建立／延伸寫入 `updatedAtMs`，逾
> `DOMINO_STALE_TTL_MS`＝30 分鐘者由 `pruneExpiredDominoes` 一併回收、釋放 `MAX_DOMINO_CHAINS` 槽位）→ 測試
> **283→293
> pass / 0 fail / 78,313 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**92.86% line / 96.03%
> function**（23,279/25,068；functions 1,329/1,384——新增防禦 catch 臂多需故障注入，line 較 #107 下降 0.15pp，function
> 微升）；src LOC **36,583→36,806**、test LOC **48,255→48,651**。限制與前輪相同，不宣稱。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#108）。

### 第二十九輪（2026-12-11）

> **2026-12-11 第二十九輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**Sprite v2 雙層合成／admin CLI 資產匯出路徑的未驗證 canvas 配置＋
> object-id 計數器消耗再審**）。① `compositeLayeredSpriteV2AlignedFrames` 逐幀配置 `width × height × 4`，而 extents
> 由未驗證 int32 `hotX`/`hotY` 推導（四角各 1×1 幀、偏移 ±23,000 → ≈46,001² px ≈ **8.6 GB**；同檔
> `decodeSpriteV2AlignedFrames` 有 `MAX_SPRITE_PIXELS` 檢查、雙層合成缺失）→ 新增 **`MAX_SPRITE_PIXELS` 上限檢查**（
> `RangeError(/exceeds limit/)`；`MAX_SPRITE_PIXELS` 現匯出供測試引用）。② FX tile inline crop 兩路徑（
> `decodeStaticFrame`／`getTileFrame`）先前配置 `frame.width × frame.height × 4` 而未驗證 crop 是否越界 atlas（
> `decodeSpriteV2Frame` 有檢查、inline 缺失）→ 補同款 `RangeError` 預檢。③ `composeAlignedFramesToSheet` 先前無
> cell/grid 驗證 → 新增 cell 整數且 ≥1／cell 面積 ≤`MAX_SCALED_PIXELS`／sheet 總面積 ≤`MAX_SCALED_PIXELS`／`colsOpt`
> 整數且 ≥1 四道 `RangeError`。④ `allocItemBoxObjId` 探測迴圈改為**局部輪轉**（`(id % cap) + 1`），不再每次迭代消耗共享
> `allocRoomObjId` 計數器（終止性不變）。⑤ Phase 179（×3 案例）→ 測試 **280→283 pass / 0 fail / 77,994 expects / 4 檔**；
> `tsc` **0 錯誤**；coverage（lcov 重測）**93.01% line / 96.02% function**（23,169/24,911；functions
> 1,328/1,383）；src LOC **36,542→36,583**、test LOC **48,173→48,255**。限制與前輪相同，不宣稱。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#107）。

### 第二十八輪（2026-12-11）

> **2026-12-11 第二十八輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**外部 JSON catalog 陣列長度＋渲染器/upscaler 輸出像素預算（in-function
> 上限）**）。① `BNB_CONFIG_FILE` `extraShopItems`／`extraMaps`／`extraPackages`／`extraQuests` 先前僅有 4 MiB
> `MAX_TEXT_FILE_BYTES` 整檔包絡、無 per-catalog 條目上限（生成式/自動化配置可塞入數萬條目，startup 驗證／`Set` 去重／catalog merge
> 成本隨之膨脹）；新增 **`MAX_EXTRA_SHOP_ITEMS = 4096`／`MAX_EXTRA_MAPS = 2048`／`MAX_EXTRA_PACKAGES = 4096`／
> `MAX_EXTRA_QUESTS = 4096`**（逐項解析前 fail-fast；語義同既有 `root.channels exceeds client limit`）。②
> `renderMapCollisionGridToRgba`／`compositeTexturedMapToRgba` 先前無獨立像素預算（最壞 ≈268 M px／≈4.8 G px 單張
> RGBA）→ 新增共享 **`MAX_MAP_RENDER_PIXELS = 8192 × 8192`（256 MiB）**，超限 `RangeError(/pixel budget/)`，動畫
> APNG 逐幀亦受惠。③ `renderFftTextToRgba` 底層先前無文字長度限制（每 code unit ≤ ~32 px）→ 新增 **
> `MAX_FFT_TEXT_CODE_UNITS = 2048`** guard。④ `scaleRgbaNearest` 先前僅限 `scale 1..16`（多百萬 px atlas ×
> `--scale 16` 需 >16 GB）→ 新增 **`MAX_SCALED_PIXELS = 64 × 1024 × 1024`（256 MiB）**，超限 `RangeError`。⑤
> 已核對無缺口：handler `for` 計數皆 `Math.min(..., r.remaining/k, …)` 夾取；`world.clientChannels` ≤
> `MAX_CLIENT_CHANNELS = 1024`；`PacketWriter.str/encStr` >0x7fff→u16(0)；
> `MAX_RX_BUFFER_BYTES = 256 KiB`/socket；quest 先決條件 cycle 偵測 `visited` 集以 catalog 大小為上界；
> `allocItemBoxObjId` `size >= cap` failsafe；`writeSlotAccessory` 255 上限。⑥ Phase 177（×5 案例）＋Phase
> 178（×4 案例）→ 測試 **271→280 pass / 0 fail / 77,975 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）
> **93.02% line / 96.02% function**（23,153/24,890；functions 1,328/1,383）；src LOC **36,484→36,542**、
> test LOC **48,065→48,173**。限制與前輪相同，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#106）。

### 第二十七輪（2026-12-11）

> **2026-12-11 第二十七輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**git 物件完整性再驗＋credential／argv 暴露面收尾＋全倉機械掃描回歸**）。① **
> `git fsck --full` exit 0 且輸出為空**——#90 記錄的 2 個 dangling blob（`e2f01a0…`／`39351d5…`，皆文件舊版、無憑證）
> 現已不存在；
> `.git` 未擅改。② **`--metrics-token` argv 暴露提示**：`smokeProbe --metrics-token <tok>` 會出現在 process
> list／shell history；HELP_TEXT 現明文建議共享/生產主機改用 `BNB_METRICS_TOKEN` 環境變數（server README smoke 段同
> 步）；
> 旗標保留（向下相容）。③ **`PacketWriter.zeros()` 呼叫點更正**：先前記錄之「全倉無呼叫點（待定案）」不精確——
> `tests/e2e_server.test.ts`
> 多處直接使用（`:15565`／`:18943`／`:18944`／`:19590`／`:19594`／`:19596`／`:19936`），公共 codec API 保留、非缺陷。
> ④
> **全倉機械掃描複驗 0 命中**：tracked 檔 junk/secrets/CRLF/conflict marker/絕對路徑、測試 `.only`／`.skip`／vacuo
> us
> `expect(true)`／`TODO/FIXME/XXX`、裸空 catch、`Math.random`、`as any`／`@ts-ignore`、`child_process`；
> `git ls-files` 106 檔無敏感檔名。⑤ `#104` CI `48805462662` **success**。⑥ **驗證**：`tsc --noEmit`
> **0 錯誤**；
> `bun test` **271 pass / 0 fail / 77,958 expects / 4 檔**；coverage（lcov 重測）**93.01% line / 96.02%
> function**（23,130/24,867；functions 1,328/1,383）；src LOC **36,482→36,484**、test LOC **48,065**。
> 限制與前輪相同，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#105）。

### 第二十六輪（2026-12-11）

> **2026-12-11 第二十六輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**operator-supplied 非機密字串被廣播/shell 開啟時的低級但真實洩漏再審**）。①
> `BNB_CHARGE_URL`／config `chargeUrl` 先前僅檢查 protocol/length/whitespace，卻允許 **
> `https://user:pass@host/...` 內嵌 credential**——該 URL 會經 `S→C 16`／`S→C 224` 廣播至每個客戶端，洩漏帳密；
> `validateChargeUrl()` 現拒絕 `parsed.username || parsed.password`。② `filterstr.ssd` 聊天過濾編譯器（
> `compileChatFilter`）先前可將任意多片語合併成單一巨大 RegExp——client asset 錯配/惡意時 startup 或每次訊息掃描成本失控；新增 **
> `MAX_CHAT_FILTER_TERMS = 512`** 與 **`MAX_CHAT_FILTER_TOTAL_CHARS = 32 KiB`** 截斷（先 dedup
> longest-first、超限停止增加）。③ 新增 **Phase 176**（`chargeUrl` userinfo rejection、chat-filter 512-term ca
> p）；測試
> **269→271**、expects 77,953→**77,958**；`tsc` **0 錯誤**；coverage lcov 重測 **93.02% line / 96.02%
> function**（23,130/24,865；functions 1,328/1,383）；src LOC **36,468→36,482**、test LOC
> **48,048→48,065**。限制與前輪相同，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#104）。

### 第二十五輪（2026-12-11）

> **2026-12-11 第二十五輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**runtime config 中「會被廣播/雜湊」的字串缺少上限再審**）。① `BNB_MOTD`／
> `overrides.motd` 先前**未上限**：JSON config 路徑 `readStr`/`root.motd` 有 240 字元＋無控制字元檢查，但
> **env 路徑（
> `nonEmptyEnv("BNB_MOTD")`）繞過該驗證**——超大 MOTD 會進入每個 Mode 0 Connect packet、含控制字元可干擾客戶端顯
> 示；新增
> `MAX_MOTD_CHARS = 240`＋`validateMotd()`（type check、length、`\x00-\x1f`/`\x7f` 拒絕），env 與 programmatic
> override 皆同驗證。② `BNB_METRICS_TOKEN`／對應 override 先前**僅 `trim()`**，無長度/控制字元限制——
> `crypto.createHash("sha256")` 每次請求會 hash 任意長度 provided token；新增 `MAX_METRICS_TOKEN_CHARS = 256`＋
> `validateMetricsToken()`，env 與 override 同驗證。③ 新增 **Phase 175** 回歸測試（env `BNB_MOTD`
> 超長/控制字元、explicit
> override、env metricsToken 超長/控制字元）；測試 **268→269**、expects 77,945→**77,953**；`tsc` **0 錯誤**；covera
> ge
> lcov 重測 **93.02% line / 96.02% function**（23,121/24,856；functions 1,328/1,383）；src LOC
> **36,437→36,468**、test LOC **48,017→48,048**。限制與前輪相同，不宣稱。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#103）。

### #101（2026-12-11）

> **2026-12-11 第二十四輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**ZIP/pack/decoder 的 in-function 資源上限再審**）。① `#101`
> 已把直接 `readFileSync` 納入 cap；本輪盤點發現 `.idd.zip` 路徑仍可能由 **central directory `cdSize`**（僅受
> fileSize 限）
> 配置過大 Buffer、由 **ZIP member `uncompressedSize`**（deflate 不隨 compressedSize 受限）進而讓
> `readPackEntriesRaw`/slices 配置過大輸出、以及 tooling/API 繞過 reader 直接傳入超大 in-memory buffer 時缺少
> in-function
> guard。② 實作 **`MAX_ZIP_CENTRAL_DIRECTORY_BYTES = 16 MiB`**、`parsePackIndex` >32 MiB `RangeError`、
> `readPackEntryRaw`/`readPackEntriesRaw` direct `.idd` stat/total caps（`>256 MiB` fail-fast）、ZIP
> member `uncompressedSize >256 MiB` reject、`readZipMemberSlice`/`readZipMemberSlices` length/total
> caps，`decodeSsdFile` input >64 MiB fail-fast（先於 magic check）。③ 新增 **Phase 173**/**Phase 174**
> 回歸測試（sparse 17 MiB fake central directory、宣告 256 MiB+ `.idd`、absurd member uncompressed、API-cap
> preflight）；測試 **262→268**、expects 77,935→**77,945**。`tsc` **0 錯誤**；coverage（lcov 重測）
> **93.01% line /
> 96.02% function**（23,102/24,837）；src LOC **36,384→36,437**（仍 38 檔）、test LOC **47,898→48,017**。
> 限制與前輪相同，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#102）。

### 第二十三輪（2026-12-11）

> **2026-12-11 第二十三輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**同步讀取／網路回應全鏈的 byte-cap 缺口再審**）。① 盤點發現 `readFileSync`
> 仍直接散落於 config／schema-sql／pack `.idx`／deep-audit `.idd`／font `.fft`／工具路徑——最壞
> 情況會配置無上限 Buffer；新增 **
> `src/util/file.ts` `readFileCappedSync`**（`statSync` fresh size check → `RangeError`；cap：text
> `4 MiB`、pack index `32 MiB`、font `16 MiB`、whole-`.idd` deep audit `256 MiB`、工具 `.ssd` `4 MiB`）
> 並**全部直接讀取改走該助手**（`#100` 的 `.ssd` 也改為 cap-inside 而非 check-then-read，關閉 stat/read race）。②
> **smoke
> probe HTTP body 無上限** → 新增 `MAX_SMOKE_RESPONSE_BYTES = 1 MiB`＋`readSmokeResponseBodyCapped()`
> streaming byte cap（取消超限 stream、`content-length` 預檢、無 body fallback）。③ 新增
> **Phase 171**（capped file
> util）＋**Phase 172**（smoke body cap）回歸測試 → 測試 **260→262**、expects 77,929→**77,935**；coverage lcov 重
> 測
> **93.06% line / 96.08% function**（23,078/24,798）；src LOC **36,298→36,384**（38 檔）、test LOC
> **47,863→47,898**。限制與前輪相同，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#101）。

### 第二十二輪（2026-12-11）

> **2026-12-11 第二十二輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**不可信輸入邊界的全倉再審：archive→SmartStream→磁碟讀取**）。① **`.ssd`
> 啟動讀取上限（真實強化）**：`loadClientSsdAssets.loadOne` 與 deep-asset audit 的 `readFileSync(p)`（
> `catalogs.ts`／
> `packSubformats.ts`）**先前無大小上限**——資產目錄錯配為超大檔時會把整檔讀入記憶體；新增 `MAX_SSD_FILE_BYTES = 64 MiB`
> （真品
> `csysstr.ssd` 82 KB；四個數量級餘裕），超限視為缺失／明確錯誤（與「缺失即跳過」語義一致）。② **確認本就具備的上限（無變更）**：
> `SmartStream` inflate
> `maxOutputLength = min(expectedRawLen, 16 MiB)`、PACK0001 `32 MiB`、minimap `16 MiB`、ZIP slice 串流
> `chunkEnd > uncompressedSize` 即錯誤＋配置只含請求片段長度、central directory 迴圈每次前進 ≥46 B 無活鎖；ZIP 全解
> 析 bounded by
> 實體檔案大小。③ **環境重建**：本輪沙箱 bun/node_modules 遺失——以 `npm i -g bun@1.4.5`＋
> `bun install --frozen-lockfile`（與
> CI 相同路徑）重建後全綠。④ 新增 **Phase 170** 回歸測試（稀疏超限 `csysstr.ssd` 被跳過、真品 `filterstr.ssd` 仍可載入）→
> **259→260
> pass**、expects 77,926→**77,929**；src LOC 36,285→**36,298**；coverage **93.06% line / 96.08%
> function**（lcov 重測）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實
> 跑——與前輪相同。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#100）。

### 第二十一輪（2026-12-11）

> **2026-12-11 第二十一輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**「宣稱但無法重現」的驗證入庫＋全機械覆核**）。① **decoder fuzz 從「歷史性聲明」
> 轉為「入庫的性質測試」**：前輪記錄之 40,107 例 fuzz 為一次性腳本、他人無法重跑 → 新增
> `crypto_codec.test.ts` **Phase 169**（
> `xorshift32(0x5eed1234)` 固定 seed、無 `Math.random`）：20,000 純隨機 Datagram＋20,000 突變／截斷／尾接樣本＋
> `encode→decode` round-trip（每長度 1..254×8＝2,032 例）＝**42,032 案例、0 crash**，且全程斷言結構不變式（
> `consumedBytes == Σ(frame.length + 2)`、frame ≤ 254）；新增 3 項測試 → **256→259 pass**、expects
> 48,975→**77,926**。② **機械覆核全數綠**：668 個匯出符號×全樹引用計數＝**0 個零引用匯出**（死匯出掃描）；
> `schema.sql` **18 CREATE
> TABLE／17 CREATE INDEX** 與文件口徑一致；`bun install --frozen-lockfile` exit 0；env 對帳維持 52↔52。③ **src
> 零行為變更**；`tsc` **0 錯誤**；coverage 維持 **93.07% line / 96.08% function**（lcov 重測）；src LOC 36,285／test
> LOC **47,839**。④ 文件同步（README／server README 現行測試口徑、`packets/09`／`SERVER_AUDIT`／`FINAL_AUDIT_REPORT`
> 新增 `#99` 戳、`EXHAUSTIVE_INVENTORY` #99 row）。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker
> daemon 實跑——與前輪相同。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#99）。

### 第二十輪（2026-12-11）

> **2026-12-11 第二十輪全庫複核（超越下文歷史戳記）：** 同題再驗（無 UDP 限定的全庫新角度＝**env 對帳逐 token／SQL 樣板插值全倉／部署鏈靜態複核**）。① **env
> 對帳逐 token 複驗**：src 讀取之 `BNB_*` token − 3 個 TS 常數（`BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／
> `BNB_PLAYER_COLORS`，`export const`）= **52** ↔ `.env.example` **52**（含 `BNB_PUBLIC_HOST` 註解別名）一致；
> Dockerfile 刻意不設 JSON 覆寫型鍵（註解載明留給 compose/JSON）0 漂移。② **SQL 樣板插值全倉重掃**（前輪「0 命中」不精確之教訓）：命中 **3 處**——
> `database.ts` `PRAGMA busy_timeout = ${busyTimeoutMs}`（`clampInt` 夾取 100..60,000 整數，安全）、
> `PRAGMA table_info(${table})`（全部呼叫點傳硬編碼字面值，安全）、`adminCli` `stats` `COUNT(*) ... ${table}`（同理）
> ——**皆既存安全**，已加 `^[A-Za-z_][A-Za-z0-9_]*$` 識別符白名單防禦層（`hasColumn`／`stats count()`；行為不變，`RangeError` on
> violation）。③ **部署鏈靜態複核**：`bun install --frozen-lockfile` 重跑 **exit 0**（29 套件，CI 同步）；
> Dockerfile（multi-stage、`USER bun` 非 root、`HEALTHCHECK` TCP+UDP+metrics 探針）／compose（`read_only`＋
> `no-new-privileges`＋`cap_drop ALL`＋tmpfs `noexec,nosuid`＋pids/mem 上限）／`.dockerignore` 複查通過；CI
> `permissions: contents: read` 最小化＋action SHA 釘選維持。④ **零可利用發現**（機密 0、`as any`/`@ts-ignore`/TODO 0、
> `eval` 0、`console.log` 僅 index.ts/tools/logger、鎖定依賴一致）；**src 行為不變**；測試維持 **256 pass / 0 fail /
> 48,975 expects**；`tsc` **0 錯誤**；src LOC **36,275→36,285**（插值白名單防禦層）。**未完成（環境限制，無法宣稱）**：Windows 實機
> CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與前輪相同。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#98）。

### 第十九輪（2026-12-11）

> **2026-12-11 第十九輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**實機啟動冒煙新鮮實跑＋UDP 面未知項最終清點**）。① **實機冒煙新鮮實跑 7/7
> PASS**（ports 18630-18635／metrics 18690、臨時 DB `/tmp/bnb_smoke_97.db`，模式 `0600`、SIGTERM 乾淨停機）：UDP
> 探針回
> `030002b3`、4 個 TCP 服務 ver=34、`/health` 200、`/metrics` 200、`/metrics?format=prom` 恰 **43 個 `# TYPE`
> **（`bnb_udp_probe_replies_total 2`、`bnb_udp_probe_tracked_ips 1`、`bnb_udp_relay_peers 0`）。②
> **埠位／配置一致性複驗 0 漂移**：Dockerfile（`EXPOSE 3838/tcp 3839/udp 3840-3842/tcp 3850/udp`、
> `BNB_LOGIN_UDP_PORT=3839`／`BNB_UDP_RELAY_PORT=3850`）、docker-compose.yml（
> `${BNB_LOGIN_UDP_PORT:-3839}`／`${BNB_UDP_RELAY_PORT:-3850}`）、`.env.example`、`config.example.json`（
> `maxUdpPacketsPerSec=300`／`maxUdpProbePacketsPerSec=60`／`maxUdpRelayPeers=8192`／
> `udpRelayPeerTtlMs=60000`／`udpRelayPeerSweepIntervalMs=15000`／`maxUdpProbeIpTrackers=16384`）與
> `config.ts` 預設一致。③ **文件缺口修補**：relay 的**獨立（world-less）模式**（不帶 `world`：跳過 token／TCP-session／同房間三重勾
> 稽與
> per-IP PPS，僅 framing＋peer 表＋TTL）**此前未任何文件記載**——現已於 `docs/packets/08 §6.4`
> 明文為「僅供測試與離線對照」，生產一律經
> `startBnbServer` 傳入 world（e2e NTP 自癒測試即以此模式單獨驗 peer 表 TTL）。④ 靜態巡檢 0 待辦：
> `net/udp.ts`／`util/net.ts` 無
> TODO/FIXME/placeholder；`MAX_UDP_DATAGRAM_BYTES=4096`（協定上限）、`MAX_PROBE_DATAGRAM_BYTES=256`（coalesced
> CRC 工作上限）、`PROBE_MAX_PPS_PER_IP=60`（`rateLimits` 預設鏡射）皆有文件背書。
> **src 零行為變更、0 新增測試（維持 256 pass / 48,975
> expects）**；`tsc` **0 錯誤**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon
> 實跑——與前輪相同。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#97）。

### 第十八輪（2026-12-11）

> **2026-12-11 第十八輪全庫複核（超越下文歷史戳記）：**
> 同題再驗（新角度＝**UDP 全覆蓋裁定＋Phase 168 對抗測試**）。前輪誠實聲明 `net/udp.ts` 81.33%
> line 未逐行裁定 → 本輪新增 **13 項 e2e 對抗測試**（probe：尾端垃圾仍服務合法幀＋anomaly 1:1 計數／非-`op5`
> 與 sub-2B 幀靜默忽略／
> `maxUdpProbePacketsPerSec=0` 不限／tracker 滿載驅逐首鍵；relay：前導幀 CRC 無效丟棄／coalesced 子-9B
> 內層逐幀遞補／
> `srcAuthKey===0`／表滿先驅逐過期項再收新 peer／滿載全活躍拒絕新 peer／dst TTL 過期驅逐＋丟棄／dst endpoint ==
> src endpoint
> 丟棄／**NTP 倒退一小時 dst 自癒**／`dst.lastSeen > now` clamp）→ `udp.ts`
> **90.82% line / 90.48% function**。**剩餘
> 29 行逐一裁定為 kernel／OS 層防禦分支**（`MSG_TRUNC`×2、`send()` 回傳 `false`×2、`send()` 例外×2、socket `error`
> 回呼×2、外層
> catch），不可由 loopback 觸發，**未偽造覆蓋**；裁定記於 `EXHAUSTIVE_INVENTORY` §F-16。
> **src 零行為變更（缺陷為零）**；測試
> 244→**256**、expects 48,945→**48,975**。覆蓋率：全檔 **93.07% line / 96.08% function**（net.ts 100/95.65；
> src
> LOC 36,275／test LOC 47,746）。`tsc --noEmit` **0 錯誤**；markdown 表格審計 OK、連結審計 OK。
> **未完成（環境限制，無法宣稱）**：
> Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon 實跑——與前輪相同。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#96、
> §F-16）
> 。

### 第十七輪（2026-12-11）

> **2026-12-11 第十七輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度：**UDP 第八輪冷複查＋`normIp` v4-mapped 修正**
> ）。① **`normIp` 未處理
> IPv4-mapped IPv6 的十六進位雙元組形式**（`::ffff:7f00:1`）——部分 socket API 會以此書寫 IPv4-mapped 連線；
> 原實作僅剝去 `::ffff:`
> 前綴 → TCP session IP（如 `127.0.0.1`）↔ UDP endpoint IP 勾稽比對永遠不符 →
> **合法玩家的 relay 流量會被靜默丟棄**（relay「綁定活躍
> TCP session IP」防護的副作用版本）。**已修正**：`normIp` 現展開 `::ffff:hhhh:hhhh` → dotted-decima
> l（`192.168.1.5`／
> `255.255.255.255`／`0.0.0.0`／死位址 `222.173.190.239`）；`isLoopbackHost("::ffff:7f00:1")` 由 `false` 變
> `true`。② **測試同步**：e2e 新增 6 個 `normIp`＋2 個 `isLoopbackHost` 斷言 → expects **48,937→48,945**。③ **UDP
> 面本輪複驗（無變更）**：probe/relay 語意 vs `CA.exe.c sub_71E440`/`sub_675FE5`、MTUDP coalescing、8 counters＋2
> gauges（`bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips`）、CRC-8 TV7、`4096 B` 上限、埠位碰撞 fail-fast、
> `S→C 127` 決策（不發送，見 §F-14）。④ 覆蓋率：全檔 **95.70% function / 93.53% line**（`util/net.ts` 100/95.65、
> `net/udp.ts` 90.48/81.33）；`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,945 expects /
> 4 檔**（src LOC 36,275／test LOC 47,384）。**本輪 1 項真實修復（normIp）＋8 項新斷言**。環境限制不變，不宣稱。詳
> 見
> `docs/EXHAUSTIVE_INVENTORY.md`（#95）。

### 第十六輪（2026-12-11）

> **2026-12-11 第十六輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度：**UDP 全面交叉盤點＋C→S opcode 標註二進位糾正**
> ）。① **`C→S 137`
> 文件標注錯誤已更正**——原稱「回報本機 UDP 端點／NAT 資訊」，二進位證據（`sub_5FB44C` L446664，全 8 呼叫點：StageC
> lear 靈魂掃描 `param=1/2`、
> Bula `param=9`、`CEvent2004Component` `param=14`、`CMapActionRabbitCreate` `param=10`、通用事件
> `param=v27[0]`）payload 皆為**地圖／事件／物件生成結果**（`LOWORD/HIWORD` 像素座標），無任何網路端點欄位；已重寫
> `docs/03 §137`、
> `router.ts` 註解、`EXHAUSTIVE_INVENTORY` §A 並新增 **§F-14**；`SERVER_AUDIT #7` 措辭同步；
> **行為不變**（私服生成權威、靜默
> NO-OP）。② **UDP 實作覆核（文件對照 `net/udp.ts`）**：Relay inner payload 不透明原樣轉發（未定義 `type` 由 TW v34 client
> `sub_675FE5` 靜默丟棄；`type=4` keep-alive 消費不轉發）、outer drain 語義（尾端 CRC 無效／截斷計
> `bnb_udp_packets_dropped_total`，合法幀照轉發）、src/dst 雙端 TCP-session IP＋同房間綁定、TTL
> `udpRelayPeerTtlMs`
> (60s)／sweep(15s)、per-authKey `maxUdpPacketsPerSec`(300/s)、coalesced probe 幀逐 Op-5 幀各回覆＋各佔 per-IP
> PPS、`MAX_PROBE_DATAGRAM_BYTES=256`、8 counters＋2 gauges（`bnb_udp_relay_peers`／
> `bnb_udp_probe_tracked_ips`）——已補入 **`docs/packets/08 §6.4`** 與 `§F-14` 交叉參照。③
> **`S→C 127`（移除 UDP
> Peer）私服不發送**（Relay 同房間綁定＋TTL 已可剪枝端點；`sub_676292` 僅設 dead 標記、TW v34 未實機驗證跨局 sl
> ot 重用）——決策已記錄於 `§F-14`。
> ④ 驗證：`tsc --noEmit` **0 錯誤**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**（新鮮重跑）；markdown
> 表格審計 OK；連結審計 OK。**本輪文件修正 2 處事實錯誤（#137 標注＋router 註解），無 src 行為變更**。環境限制不變，不宣稱。詳
> 見
> `docs/EXHAUSTIVE_INVENTORY.md`（#94）。

### 第十五輪（2026-12-11）

> **2026-12-11 第十五輪全庫複核（超越下文歷史戳記）：** 同題再驗，本輪新角度＝**封包文件 opcode 覆蓋率機械對帳**。(1) **C→S 235 = 235**：`03` 含
> **121** 個 opcode 節（`0..47` **31** 個＋`64..159` **90** 個，含 `CS 119` 保留說明＝89 活躍）、`04` 含 **114** 個（
> `258..394`）——合計 **235**，與 router `case` 數（`protocol_inventory.test.ts` 斷言 235）一致；`0..47` 缺 17 個、
> `64..159` 缺 6 個（`69, 84, 102, 125, 152, 153`）皆為文件未列之非 opcode 空隙（文件口徑：`PKT_GEN` 固定 31 節、`PKT_GAME` 固定
> 89 活躍＋`CS 119` 保留說明）。(2) **S→C 331+Connect 逐 opcode 覆蓋實測**：全掃 backticked token（含逗號分隔 `375, 376`
> 與範圍語法 `39..45`）→ **1..381 全數可找到**，唯一缺席者為 17 個皆屬文件記載之 50 個空號（
> `210, 216..219, 223, 225, 236, 247, 265, 271, 307, 308, 321, 329, 360, 370`）；**規格層重計（heading／表格
> opcode 格／`- \`N\` (\`addr\`)` bullet／06 §4.1–§4.2 元件表第三欄／逗號分隔 opcode 格）：扣除 50 空號後 331 逐 opcode
> 全數有規格層文件**（`344, 345`、`375, 376` 為逗號格；`133/162/163/164/178` 見 06 元件表）；4 條相容 ack（`35/36/37/197`）皆在案；
> `0`＝op-0 Connect。(3) **PACKET_PROTOCOL.md** 與 packets 文件口徑一致（235/332/199/50 空號）。(4) **本地 markdown
> 連結審計**（剝離 fence＋code span）：**30 links / 0 斷鏈**。(5) 重驗：`tsc --noEmit` **0 錯誤**、`bun test` **244 pass
> / 0 fail / 48,937 expects / 4 檔**；**本輪無 src 變更；本輪覆核期後段精確化文件空隙措辭（#93 修正，無內容錯誤）。環境限制不變，不宣稱。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#93）。

### 第十四輪（2026-12-11）

> **2026-12-11 第十四輪全庫複核（超越下文歷史戳記）：** 同題再驗，本輪新角度＝**文件↔程式碼交叉引用對帳**。(1) **修正 2 處文件事實錯誤**：① 根 README
> 目錄結構表把 `CA.exe.c` 寫成「**Ghidra 輸出**」——實際為 **IDA Hex-Rays v9.5.0.261026**（`CA.exe.c` 檔頭自述；全庫其餘 9 處皆寫
> Hex-Rays）→ 已改寫。② `docs/inventory/I_ENV_LIMITS.md` §I-7「現行 `a43fe47`」為 #66 當時 HEAD 值（其後每輪皆入庫推送）→ 改標為
> #66 當時值。(2) **文件↔程式碼路徑引用對帳**：docs＋README 全掃 654 個 path-like code-span token，「missing」
> 者全數可歸類為**已追蹤檔／刻意未入庫**（`server/config.json`、`package-lock.json`、`node_modules/*`）／**client 資源字串**（
> `fxdynmapinfo.ssd`＝DYNAMICMAP_CACHE_FILE、`csysqstr.ssd`——皆已於 `CA.exe.c` 字串上下文確認存在）／**文件對歷史誤稿的刻意引用**（
> `fix_*.ts`、`net/udpProbe.ts` 等，皆標「已刪除」或「已改寫」）——**0 個未解釋的缺失引用**。(3) **S→C 實送 opcode 重計＝199**（188
> 個靜態字面值 − smokeProbe 之 C→S `0` ＋ 11 個變數 opcode 呼叫點：`login.ts` syncTable `192/2/1/51`、`social.ts`
> replyOpcode `301/302`、`square.ts` sendDominoError `344/345`、`session.ts` sendEmpty `48/70/316`）
> ——與文件逐位一致。(4) **SQLite schema 實測**：**18 表／17 索引**（`schema.sql` `CREATE TABLE`/`CREATE INDEX` 逐一計數）
> ——與文件一致；`check-config config.example.json` 實跑 **FX 資產 12/12 OK**。(5) **客戶端檔名雙影對帳**：
> `fxdynmapinfo.ssd`（DYNAMICMAP cache）vs `fxdynimginfo.ssd`（DYNAMICIMG cache，已追蹤）＝兩個不同 client 資源，
> docs/src 皆正確使用、非拼字錯誤。(6) **依賴現況**：`iconv-lite` 0.7.3／`@types/bun` 1.4.5／`bun` 1.4.5 皆為 registry
> `latest`；`typescript 7.1.1-rc` 維持（registry `latest=7.0.2`、`rc=7.1.1-rc`，7.1 仍無 stable）——server
> README 註記屬實。(7) 重驗：`tsc --noEmit` **0 錯誤**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；
> 本輪**僅 docs/README 兩處措辭修正，無 src 變更**。環境限制不變，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#92）。

### 第十三輪（2026-12-11）

> **2026-12-11 第十三輪全庫複核（超越下文歷史戳記）：** 同題再驗，本輪新角度＝**二進位實測級交叉驗證**。(1) **CA.exe 檔案級實測**
> ：`CA.exe`
> `5,244,882` B 精確吻合；`CA.exe.c` `796,228` 行精確吻合；`//----- (addr)` marker **32,625**
> 精確吻合＝**32,615**
> 個有函式本體＋**10** 個 Hex-Rays `#error`「call analysis failed」樁——`00_INDEX.md`／`PACKET_PROTOCOL.md`
> 二處「32,625 個函式」口徑**不精確，已改寫**為 marker 口徑（本輪唯一文件事實錯誤，已修正）。`L<n>` 引用最大 715,171 ≤ 796,
> 228 ✓；
> `CA.exe.c:<line>` 引用最大 711,767 ✓。(2) **client 資產深檢 `--deep` 重跑全綠**：12,351/12,351 外層 CRC OK
> （加密
> 576/576）、570/570 地圖、213/213 腳本、11,452 Sprite v2（125,857 影格／94,521 Atlas）、275/275 Ogg（5,514/5,514 頁）、
> 25/25 JPEG、4,239 ObjectTable 葉、8,488/8,886 可播狀態（2,915 雙層）、973/973 `mapTileLeavesOk`、40/40
> 固定道具（3,852
> 放置）、61/63 dropOverrides（同 2 筆原版拼字）、PACK0001 46/46＋36/36＋10/10＋20/20、5/5 字型、4/4 .ssd——
> **與文件逐項全數一致，0
> 漂移**。(3) **`sub_` 引用終局對帳**（裸＋表格逸出、大小寫正規化）：docs 共 **944** 個唯一 `sub_` 引用，其中 **934**
> 個對到 `CA.exe.c`
> marker、**10** 個無 marker —— 即 7 個 Fabricated 歷史更正註記（`4d9578`/`4d976a`/`4d9842`/`5027de`/`5d2411`/
> `5d4e3a`/`5d68b3`）＋ 3 個 Phase 177 刻意保留註記（`542a5b`/`655101`/`591adf`），
> **與文件記載集合完全一致**（舊「934 唯一引用」
> 為裸形不計逸出口徑）。(4) `multisvr.ssd` `--inspect` **16 組 TW 登入端點**（8×3838＋8×3848，210.208.92.71-78）
> 吻合；
> `export-map-catalog` **570/570**；`EmoTE.idd` `86,922,520` B 吻合。(5) 重驗：`tsc --noEmit` 0 錯誤、
> `bun test`
> **244 pass / 0 fail / 48,937 expects / 4 檔**、`--coverage` **93.58% line / 95.70% function**；**本輪僅
> docs 兩處措辭修正，無 src 變更**。環境限制不變，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#91）。

### 第十二輪（2026-12-11）

> **2026-12-11 第十二輪全庫複核（超越下文歷史戳記）：** 同題再驗，本輪新角度＋**實機活體驗證**。(1) **實機啟動冒煙（18810-18815、metrics 18899、
> token 已設）**：`smokeProbe --json` **7/7 PASS**（udp-probe `030002b3`、tcp-login
> `ver=34 ssdSync=[192,2,1,51]`、tcp-channel/shop/square、http-health 36 B、http-metrics）；anon `/metrics`
> **401**；anon `/health` 恰 `{status,protocolVersion}`；Bearer `/health` 含
> `uptimeSec/sessions/rooms/activeMatches`；`/metrics?format=prom` 恰 **43 個 `# TYPE`**；新建 DB 檔 mode
> **0600**；SIGTERM `server.stopping` 乾淨停機；臨時 DB／log 已刪。(2) **git fsck 現況**：`git fsck --full` exit
> **0** 但出現 **2 個 dangling blob**（`e2f01a0…`＝本文件舊版、`39351d5…`＝根 README 舊版；內容已抽驗、**無憑證/無敏感資料**）——`.git`
> 不擅改，僅如實記載（#64 時為 75 個、#52 時為空後再現，判定為快照點狀殘留，清理需使用者裁定）。(3)
> `.env.example` **52** ↔ src 55 token −3 TS
> 常數（**52**）↔ README env 表 **51 列**（`BNB_PUBLIC_HOST` 別名併列）**一致**；tracked binary 全為客戶端二進位；CRLF 掃描
> **0**；`bun install --frozen-lockfile` **8 installs 無變更**；`admin --help` **44** 指令；`iconv-lite`/
> `@types/bun`/`typescript` 皆實際使用（無未用相依）；docker-compose/Dockerfile **0 憑證**（全 `${VAR:-default}`）。(4)
> 重驗：`tsc --noEmit` 0 錯誤、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**、`--coverage` **93.58%
> line / 95.70% function**（雙跑一致）；**本輪無 src 行為變更**。環境限制不變，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#90）。

### 第十一輪（2026-12-11）

> **2026-12-11 第十一輪全庫複核（超越下文歷史戳記）：** 同題再驗，本輪新角度——(1) **coverage 真值再量測**：
> 刪除 #87 死匯出後
> `bun test --coverage` 實測 **93.58% line / 95.70% function**（現行值；根/server README 兩處已改寫，舊 93.57/95.60 為
> #85 當時值）。(2) **`.dockerignore` 硬化**：補 `coverage/`、`config.json`（本機 dev 設定）、`.env.*`（保留
> `!.env.example` 例外）——先前缺漏的本機設定不再進 build context。(3) vacuous-assert 掃描（0）、JSON.parse 全掃（2 處皆
> try/catch）、除零字面量掃描（0）、無過時期望數字、**成對重跑雙綠**（244×2）。(4) `tsc --noEmit` 0 錯誤、
> `bun test` **244 pass / 0
> fail / 48,937 expects / 4 檔**；**本輪無 src 行為變更**。環境限制不變，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#89）。

### 第十輪（2026-12-11）

> **2026-12-11 第十輪全庫複核（超越下文歷史戳記）：** 同題再驗，本輪新角度——(1) **CI 權限最小化**：workflow
> 原無 `permissions:`
> （GITHUB_TOKEN 沿用倉庫預設）→ 新增 `contents: read`＋同 ref `concurrency` 取消過時執行；bun YAML loader 真實解
> 析 OK。(2)
> **SHA 釘選活體複驗** via `gh api`：`actions/checkout` v4→`11d5960a…`、`oven-sh/setup-bun` v2→`0c5077e5…`，與
> ci.yml 完全一致。(3) 文件命令審計（0 過時）、本地 markdown 連結審計（剝離 code span 後
> **30 links / 0 斷鏈**）、docs 禁用語彙複掃（0）、追蹤檔
> 105 個敏感檔名／硬編碼憑證掃描（0）、`console.*` 面複核（僅 3 處刻意的 pre-logger fallback，全數保留）。(4) `bun test`
> **244 pass /
> 0 fail / 48,937 expects / 4 檔**；**本輪無 src 行為變更**（LOC 36,256）。環境限制（Windows 實機、官方 SSO/金流、Do
> cker
> daemon）不變，不宣稱。詳見 `docs/EXHAUSTIVE_INVENTORY.md`（#88）。

### 第九輪（2026-12-11）

> **2026-12-11 第九輪全庫複核（超越下文歷史戳記）：** 同題再驗（新角度：
> 死匯出機械掃描＋口徑全量複驗＋Markdown 表格 code-span 感知審計＋幻影指令清查）。(1)
> **真正刪除 5 個零引用死匯出**（`NATION_TW`、`QUEST_MAP`、`MAP_DEF_MAP`、`applyChatFilter`、
> `broadcastRoomListDeltaOrFull`）——文件早在 `#18`-`#20` 即宣稱「已移除」，實為 #67 merge 再帶入且從未移除；
> 現行代碼與文件一致。(2) 文件修正：
> 根 README `make-multisvr` 正確指令（原寫「adminCli makeMultisvr --write」，雙重錯誤）＋5
> 處「`makeMultisvr --write`」
> 誤寫全數改正；`§I-7「交付未 commit／未 push」`過時宣告改寫、`§E-5 assets/` 過時改寫、`e2e` 行數 45,018→45,
> 481。(3) Markdown
> 表格審計（code-span/`\|` 感知版）**ALL TABLES OK**（附帶修正 #82/#83/#84 三列尾端 `|`）。(4) 驗證：
> `tsc --noEmit` 0 錯誤、
> `bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**、冒煙 7/7 PASS（token 模式 /health 36 B、/metrics
> 401、43 `# TYPE`）、CLI 負面路徑 exit 1、`export-map-catalog` 570/570、`db-check` FK 0 violations。src LOC
> 36,272→**36,256**。環境限制（Windows 實機、官方 SSO/金流、Docker daemon）不變，不宣稱。詳見
> `docs/EXHAUSTIVE_INVENTORY.md`
> （#87）。

### 第八輪（2026-12-11）

> **2026-12-11 第八輪總盤點（超越下文歷史戳記）：** 全庫（src/tests/config/Docker/CI/docs）
> 未知／疑慮／硬編碼／缺失總查後實作：(1)
> `orphanReapTimer` 15s magic number → 外部化為 `BNB_ORPHAN_REAP_INTERVAL_MS`／
> `server.orphanReapIntervalMs`（env＋JSON，預設 15000、`0`=停用、`readOptInt` 夾取；`ALLOWED_SERVER_KEYS` 33→34；
> env 1:1 對帳 51→52；insecure-warning、`check-config`、Dockerfile/compose/.env.example/README 全數同步）；(2) 匿名
> `/health` 詳情脫敏（設 `BNB_METRICS_TOKEN` 時未認證僅回 `status`+`protocolVersion`；liveness 欄位固定開放）；
> (3) CI
> action commit-SHA 釘選（checkout `11d5960a`＝v4、setup-bun `0c5077e5`＝v2）；(4) 新增 Phase 123 測試 3
> 例（48,908→**48,937 expects**）。現行狀態：**244 pass / 0 fail / 48,937 expects / 4 檔**、`tsc --noEmit` 0 錯誤、
> coverage 93.57% line / 95.60% function（`% Funcs | % Lines`）、冒煙 7/7 PASS（token 模式 /health 36 B、
> /metrics 401）。殘餘環境限制（Windows 實機 CA.exe E2E、官方 SSO/金流、Docker daemon）與前輪相同，不宣稱。
> 詳見
> `docs/EXHAUSTIVE_INVENTORY.md`（#86）、`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md`（#86 覆核段）。

### A-61（2026-12-10）

> **2026-12-10 續（超越下文歷史戳記）：** 下文 `221/221` 為歷史重驗值。本日續盤點修復兩項缺失：(1) `PRAGMA foreign_keys = ON`
> （SQLite
> 連線級預設 OFF，schema 18 條 `REFERENCES` 原為裝飾；`deleteAccount` 級聯實際失效）；(2) DB 檔案開啟即 `chmod 0600`（
> 主檔與 `-wal`
> /`-shm` sidecar）。另新增 `tests/db_foreign_keys.test.ts`、`.github/workflows/ci.yml`（push/PR：
> typecheck＋bun test）與根目錄 `README.md`；`exactOptionalPropertyTypes` 經覆核維持 `false`（刻意）。現行狀態：
> **241 pass /
> 0 fail / 48,908 expects / 4 檔**、`tsc --noEmit` 0 錯誤。完整現行盤點與覆核：`docs/EXHAUSTIVE_INVENTORY.md`
> （§G-40..45、§H、§I）。下文內容保留為 Phase 177/178 歷史紀錄原貌。

---
