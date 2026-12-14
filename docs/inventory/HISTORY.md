<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` 歷史沿革（2026-12-10 原始盤點背景）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) 歷史沿革（2026-12-10 原始盤點背景）。本文「本文件」皆指原文（即該索引檔）。

## 歷史沿革（2026-12-10 原始盤點背景，逐輪戳記見本節）

本文件為 2026-12-10 針對整個 `BnB_TW_34` 原始碼與文件的**竭盡式盤點**結果。方法：

1. 靜態掃描 `server/src`（38 個 TS 檔、36,484 行（`#87` 後現行值；`#96` 複核不變；`#98`／`#100`／`#101`／`#102`／`#103`／`#104`／
   `#105` 現行值；`#106` externalConfig catalog 上限＋渲染器像素預算／FFT code-unit 上限／upscaler 輸出預算，36,484→36,542；
   `#107` Sprite v2 雙層合成像素預算／FX inline frame-crop 越界預檢／`composeAlignedFramesToSheet` cell·grid
   預算／itemBox object-id 局部輪轉，36,542→**36,583**；`#108` 背景 timer／socket-event／microtask 異常隔離＋
   `enqueueDispatch` FIFO 鏈次生失敗防護／`roomsByChannel` 空內層 Map 回收／`allocateUniqueNickname` 驗證化回退，
   36,583→**36,806**；`#118` probe sweeper＋`sweepIntervalMs` 第 5 參數＋`sweepEnabled` clamp，
   36,806→**36,843**；`#119` 全新面 Map/Set 有界性總表＋`handlers`／`tools`／`data`／`db` 四層 `new Map`／`new Set`
   建立點覆核＋per-session／world 級有界性複核，**0 src／0 test 變更，36,843 不變**；`#120` 第四十二輪：死狀態 `syncObjects`／
   `NetSyncObject` 整體移除＋`adminCli send-memo` 內文截斷 200→300（`MAX_MEMO_BODY_LEN`）對齊 `C→S 300`＋房間標題（handler
   40／backstop 60→40）與房間密碼（handler 16／backstop 24→16）上限統一＋新增 `util/text.ts` 共用常數（約 36 處 inline 上限字面值歸名）
   ＋SQL↔schema 全量交叉驗證（INSERT/UPDATE/SELECT，含 migrations）＋catalogs 完整性審計（重複鍵／自參照／子項目 0 缺）＋Admin CLI
   HELP↔arity↔flags 閉合，36,843→**36,874**（38→39 檔）；`#122` 第四十四輪：Phase 196 `3df870e` 落地後補登＋文件數值同步
   36,880→**36,901**（`util/text.ts` 裁決常數；本輪零 src／test 變更）；`#123` 第四十五輪：created_at 單位一致性＋關閉流程完整性＋
   `PacketWriter.str()` >0x7fff 裁決（說明註解；刻意行為，e2e Phase 163 釘死）＋覆蓋率最低檔風險判讀（lcov）＋CI/Docker 最小權限複核（
   `ci.yml` 新增 checkout `persist-credentials:false`；真變更 2 檔：`packet.ts`＋`ci.yml`）；36,901→**36,908**（+7
   說明註解）；test 不變（307／79,018）；`#124` 第四十六輪：全庫時間戳/算術 u-call 具位稽核＋`buildMapDestructibleGrid` 像素分配界核查（
   `parseMapHeader` 1..256 夾取）＋**死狀態 `WorldState.squareGlobalState` 消除**（初始 0、全庫零 writer；S→C 327
   `serverTickMs` 恆用 `Date.now()`；同 `syncObjects` 類殘留，已刪除）＋C→S 文件↔router **235/235 機械對帳**＋env
   鍵消費點全量反查（0 死鍵）＋敏感日誌/無 radix parseInt/裸 isFinite／死分支掃描（0 命中）；36,908→**36,907**（−1＝刪除死欄位）；test
   不變（307／79,018）；`#125` 第四十七輪：全新角度全綠（SQL 模板插值／PRAGMA 界／bun:sqlite `.get()` null
   語義實測／timers／EventEmitter／JSON.parse／CSPRNG authKey／inventory・coupon 交易飽和／payload MAX_RX 預夾）＋**新增
   Phase 197 守衛**（非字面量 S→C opcode union／call site ⊆ 已文件 opcode；負向控制：union 注入未文件 opcode 77 → 紅 → 還原 → 綠）
   ；**308 pass / 79,054 expects**（＋1 test／＋36 expects）；src 不變（36,907）；`#126` 第四十八輪：CP950
   byte-length／iconv ✕拋擲安全／`Math.random` 0 命中／`: any`＝0／45 處 `.all()` 全有界／prune* 全接線（maintenance timer
   或 adminCli）／`token` SHA-256+`timingSafeEqual`／聊天過濾逸脫＋有界／GM fresh `is_gm` 重查／ban 於 login/service
   entry 重查／ZIP・pack 解壓界／session dispatch FIFO `.catch(()=>undefined)`／handler 接線 **184/184** 機械閉環＋**新增
   Phase 198 守衛**（匯出 `handle*` ↔ router 呼叫完整性；負向控制：router 呼叫改寫 → 紅 → 還原 → 綠）；**309 pass / 79,058
   expects**（＋1 test／＋4 expects）；src 不變（36,907）；`#127` 第四十九輪：金流/道具原子性全
   transaction（gacha/market/gift/coupon/trade，compare-and-swap 更新＋capacity 預檢＋刪除先於堆疊）／gacha CSPRNG（
   `randomInt`）／`ORDER BY ${orderBy}` 靜態 switch／`LIKE` 全 ESCAPE／log 無 payload・憑證／channel config
   交叉驗證＋**新增 Phase 199 守衛**（`Math.random` 禁入 src／`LIKE ?` 必 ESCAPE／`ORDER BY ${}` 僅限
   `marketOrderClause` 純字面量分支；**負向控制 ×3**）；**310 pass / 79,071 expects**（＋1 test／＋13 expects）；src
   不變（36,907）；`#128` 第五十輪：全新面＝**解壓輸出上限機械閉環（zip-bomb 面）**（4 個 `inflateSync` 全帶 `maxOutputLength`＋
   `createInflateRaw` 僅限 packArchive streaming 解壓＋`chunkEnd > meta.uncompressedSize`
   中Abort＋uncompressedSize 預檢 ≤ `MAX_ASSET_FILE_BYTES`）／argon2id dummy-hash 時序均衡／metrics HTTP
   安全標頭＋405/no-sniff／`/ban`・`/kick` 線上 session 驅逐＋authTokens 撤銷／framing `MAX_RX_PACKET_LEN`・
   `MAX_RX_BUFFER_BYTES`／`cleanupSession` 全路徑完整性＋**新增 Phase 200 守衛**（inflate 輸出有界：(d) `inflateSync` 必帶
   `maxOutputLength`、(e) streaming inflate 僅准 `crypto/packArchive.ts` 且保留 declared-size 中Abort；**負向控制
   ×2**）；**311 pass / 79,079 expects**（＋1 test／＋8 expects）；src 不變（36,907）；`#129` 第五十一輪：全庫再驗（exp→S→C
   結算鏈：`applyMatchReward`／`addCharacterExp` 飽和 MAX_U32・level 不降級・`leveledUp` 隨 S→C 151 攜帶／settlement
   `Math.min(0xffffffff)`＋`isSoloSuicide` 歸零／quest rewardExp transaction／couple ring 單調／
   `writeSlotAccessory`·`writeSlotAppearanceCompact` sliced／`handleExtendItem` oleDate ~100yr
   cap／expire・prune 全接線／`handleBonusRewardDrop` remaining/2 有界／config 全 throw・clamp／port 碰撞 loadConfig
   fail-fast／`process.exit`・`console.*`・`Bun.listen`·`udpSocket`·`serve` allow-list 限縮）＋**新增 Phase 201
   守衛**（死碼衛士機械閉環：process.exit／console／Bun listener；**負向控制 ×3**）；**0 真缺失**；**312 pass / 79,094
   expects**（＋1 test／＋15 expects）；src 不變（36,907）／test 49,479→**49,527**）；`#130` 第五十二輪：全庫再驗（config
   載入全閉環：env 嚴格 regex＋Number.isInteger/isFinite＋clampOverrideInt／externalConfig JSON loader（4 MiB cap＋
   `isRecord`＋`assertAllowedKeys` 全 section 白名單＋typed readers——prototype pollution 面 0）／PacketWriter
   位運算呼叫點全 clamp／`new Uint8Array` 全有界／TX `MAX_PENDING_TX_BYTES` 4 MiB 回壓／`cleanupSession` 全呼叫點
   try/catch／`.replace` \`$\` 注入面 0／`new RegExp` 僅 chat filter 單次預編譯／modulo 全非負／`Number.parseInt`
   全守衛／framing.ts 全讀／tracked 檔僅 `.env.example` 無機密）＋**env-key 文件閉環**（src 55 個 `BNB_*` 全文件化，0 缺）＋**新增
   Phase 202 守衛**（env-key 文件閉環：src 全 `BNB_*` ⊆ docs corpus；**負向控制 ×1**）；**0 真缺失**；**313 pass / 79,097
   expects**（＋1 test／＋3 expects）；src 不變（36,907）／test 49,527→**49,574**）；`#131` 第五十三輪：全庫再驗（locale 相依 API
   **0 站**（`toLocaleLowerCase`／`toLocaleUpperCase`／`localeCompare`／`.normalize(` 全 src **0**；
   `TW_TZ_OFFSET_MS` 固定 `+8h` 無 DST；`toLowerCase()` 108 站全 Unicode simple case mapping、與 process locale
   無關）／cp950 編碼失敗型態（iconv-lite 孤立代理／非 BMP／`U+FFFF` 皆輸出 `0x3F`；`hasUnencodableCp950` 預檢＋`truncateCp950`
   不割 surrogate pair；DB 端 UTF-8／U+FFFD——有界且可接受）／**SQL 起始關鍵字模板插值僅 2 站**（
   `PRAGMA busy_timeout = ${busyTimeoutMs}` ← `clampOverrideInt` 整數界 `100..60_000`；
   `PRAGMA table_info(${table})` ← `/^[A-Za-z_][A-Za-z0-9_]*$/`＋RangeError）／`as any`／`@ts-ignore`／
   `@ts-nocheck`／TODO／FIXME／`eval(`／`new Function`／`require(`／global `isFinite`／`isNaN`／`parseFloat`／
   `Infinity`／`NaN` 字面／無 radix `parseInt`／空 catch／ReDoS 巢狀量詞——全 **0 站**／`JSON.parse` 2 站皆 try/catch（
   `externalConfig.ts`＋`smokeProbe.ts`）／`new RegExp` 僅 chat filter 單次預編譯（512 詞／32 KiB 上限）／`Math.random`
   src **0**／markets 金額界全安全（BigInt payout ≤ MAX_U32；稅額乘積 ≤ 2.15e13 < 2^53）／`.sort()`
   無比較器全為字串陣列／setInterval 全 `unref()`＋graceful clear／`process.env` 直讀僅 tools／tools 無 child_process）
   ＋**新增 Phase 203 守衛**（SQL 起始關鍵字語句模板插值機械禁令：全庫 2 站 allow-list（`db/database.ts` `busy_timeout`／
   `table_info`）＋識別子 regex 存在性斷言；anti-vacuous 唯一命中恰 2；**負向控制 ×1**）；**0 真缺失**；**314 pass / 79,105
   expects**（＋1 test／＋8 expects）；src 不變（36,907）／test 49,574→**49,610**）；`#132` 第五十四輪：全庫再驗（位移運算 165
   站全安全（`<<24`/`<<16` 皆 `>>> 0` guard 或最終 `>>> 0`；`1 << col` ≤ 16 bits）／除法/模除法除數全有界-prechecked 非零（
   `cols` 1..256、`effectiveCols`≥1、`scale` 1..16、`itemAnimTicks` 1..60、`gcdInt` 回 `x||1`、`outA>0`
   guard、`spawnPoolSize`≥1、`cap`=249）——**除零 0**／`||` 後接數字字面量 12 站逐一判讀全為「0 非有效值 → fallback」
   刻意設計（aiDifficulty／titleStyle／attr1／ring／`mapId||1`）／`Math.round` 全非負或 ±2^53 安全（`oleDateToUnixMs`
   有限性檢查）／`Math.hypot`／`Math.pow`／`**`／`structuredClone`／`for...in`／`for await`／generator／
   `console.assert`／`debugger` 全 **0 站**／logger text 剝 C0/DEL＋json NDJSON 轉義——**log injection 面 0**／
   `Object.assign` **0 站**；動態鍵寫入無原型污染（`String(number)`／數字模板鍵）／JSON.stringify 呼叫點全有限物件／全域 `parseInt` 2
   站（`util/net.ts:29-30` IPv4-mapped hex→dotted 展開）→ **已改 `Number.parseInt(…, 16)`（radix 不變、行為不變）**／
   `Number.parseInt` 無 radix **0 站**／`Bun.password`（argon2id）／`Bun.udpSocket`／`Bun.serve`／`Bun.listen`／
   `Bun.connect`——allow-list 全覆蓋；tsconfig `noUnusedLocals`／`noUncheckedIndexedAccess` 全開／Phase 編號
   192..204 連續）＋**新增 Phase 204 守衛**（高風險語言特性＆全域解析器禁令：global parseInt／parseFloat／isFinite／isNaN／
   `Number.parseInt` 無 radix／eval／new Function／structuredClone／for...in／debugger／console.assert／throw
   字面量——全 0 站機械禁令；**負向控制 ×4**：注入 `eval("1")`／`throw "boom"`／bare `parseInt("10")`／
   `Number.parseInt("10")`（無 radix）→ 全 FAIL → 還原 → PASS）＋**真變更 2 檔 2 站**（src net.ts ×2
   `Number.parseInt`）；**315 pass / 79,125 expects**（＋1 test／＋20 expects）；src LOC 36,907（不變）／test
   49,610→**49,666**）；`#134` 第五十六輪：全庫再驗（meta 級側面——**rate-limit IP tracker 表全有界**（`setBoundedIpWindow`
   兩段式：`MAX_IP_RATE_TRACKERS` 上界＋TTL 過濾＋超限強制淘汰——多 IP 洪泛 **不可無界增長**）／**TX 回壓有界**（`MAX_PENDING_TX_BYTES`
   4 MiB，超限 `session.close()`）／setInterval 全 `unref()`＋`clearInterval` 配對（udp
   sweep／orphan-reap／idle／maintenance 全 try/catch——**定時器漏洞面 0**）／**無內部錯誤訊息外洩 S→C**（`err.message` 從未寫入
   payload）／**metrics 僅計數器/gauge**（`bnb_auth_tokens`＝活躍 token 數；無 path/file/secret label）／metrics 空
   token＝刻意無驗證（loopback 預設＋非 loopback 無 token 啟動警告——operator-visible，非 fail-open）／`normIp` IPv6 zone-id
   不剝除（kernel 隨介面一致指派、最壞 fail-closed，裁定不修）／**regex 全量 1,234 支、巢狀量詞 0 命中**／**鬆散相等 `==` 全庫 0 處真比較**（皆
   SQL/註解/base64）／**router switch 235 unique case**（max=394、0 重複）／**SQL schema**：
   `UNIQUE COLLATE NOCASE`＋FK `ON DELETE CASCADE`＋21 索引全覆蓋熱路徑／**env regex 雙守衛**（`1e999`→Infinity 被
   `Number.isFinite` 攔截）／分頁 `clampInt(page, 0, 0, 1M)`×size 1..500／max OFFSET 5×10⁸ 安全）＋**新增 Phase 206
   守衛**（router dispatcher 完整性：`src/handlers/router.ts` 全 `case N:` 無重複標籤且 ≤ 394；純謂詞＋內聯反向控制；**注入式負向控制**：
   追加重複 `case 13:` probe → **FAIL** → 還原 → **PASS**）＋**真變更＝0 src 檔**（僅 tests/protocol_inventory.test.ts
   +38 行）；**317 pass / 79,172 expects**（＋1 test／＋8 expects）；src 36,907（不變）／test 49,719→**49,757**）；**
   `#134` commit `2d5e89f`／CI run **48953783415** **success**；**`#138` 第六十輪（framing 分片窮舉）**：新角度＝**TCP
   framing 分片完整性機械窮舉**——`ServerFrameCodec.pushClientBytes`／`ClientFrameCodec.pushServerBytes` 在任意 TCP
   chunk 邊界下的解碼一致性：① **每個 2-way split point 窮舉**（4 種 payload 尺寸：2/5/64/300 B，逐一注入 i=1..frameLen-1）——**首
   feed 回 0 包、次 feed 恰回 1 包、payload 逐 byte 相同**；② **逐 byte 餵入**（byte-at-a-time）恰解碼一次且一致；③ **seam-split
   窮舉**（兩包拼接、每個 i=1..total-1）——**跨兩 feed 恆恰 2 包、順序正確、逐 byte 相同**（含 i=9 剛好分界：首 feed 已 flush 第 1 包、次 feed
   回 1 包——total 不變量）；④ **RX buffer 上限入口即拒**（`262,145 B` → `FramingError`，解析前拋）；⑤ **CRC-8
   負載測試（load-bearing）**：wire CRC byte 翻轉 → `FramingError`、payload 單 bit 翻轉 → `FramingError`；⑥
   **鉛位元組導出雙射**（k=0..15 `deriveInitialKeyFromLead(computeLeadByte(102, 40, k), 102, 40) === k`）；⑦
   **垃圾輸入永遠 `FramingError`**（永不 TypeError/RangeError/靜默接受）；⑧ **注入式負向控制**（C→S CRC 檢查短路 `&& false` →
   Phase 209 **FAIL** → 還原 → **PASS**；payload 15-bit mask 注入無效於小 payload——**誠實記錄為未觸發、放棄作負向控制**）；**0
   真缺陷、src 零變更**；**新增 Phase 209 守衛**（`tests/crypto_codec.test.ts` +137 行）。**320 pass / 2,322,457
   expects**（＋1 test／＋1,284 expects）；coverage **92.95% line（23,337/25,107，＋9 行）／96.03%
   function／files＝38**；src LOC 36,907／test LOC **49,932→50,069**；**實機冒煙 7/7 PASS**（ports `23990`-
   `23995`／metrics `24000`）；**CI**：commit `92ce638`（7 files／+166−6）→ **CI run 48957552408 success**；**
   `#137` 第五十九輪（SQLite／CP950 全盤）**：新角度＝**SQLite 寫入路徑機械閉環＋CP950 全字元窮舉**——① **SQLite pragmas 全核對**：
   `busy_timeout`（`clampInt` 100..60,000 插值安全）／`foreign_keys = ON`（bun:sqlite 預設 OFF！）／
   `journal_mode = WAL`（schema.sql 首行）／`table_info(${table})` 識別子 regex 白名單＋RangeError（Phase 203 既有守衛）／
   `wal_checkpoint`（PASSIVE/TRUNCATE 靜態字串）／`integrity_check`／`foreign_key_check`／**DB＋`-wal`＋`-shm`
   chmod 0600**（Argon2id 雜湊＋現金餘額保護＋Windows umask 0644 對策）；② **WAL 模式開啟＝崩潰自動還原**（-wal 存在即 recovery；
   checkpointWal() 供 adminCli 手動截斷）；③ **CP950 全字元窮舉不變量（新 Phase 208 守衛）**：`encodeCp950` 對 **全部 1,114,112
   個 code point** **永不拋例外**（單字元 1..2 bytes）；非替代字元 round-trip `decodeCp950(encodeCp950(c)) === c`；替代類（
   `0x3F` 裸字元且 cp≠0x3F）界定明確；**任意字串 `bytes ≤ utf16Units × 2`**（`u16` 框架長度依賴）；`truncateCp950`
   位元組預算不變量＋prefix 性質＋NaN/0 守衛；`hasUnencodableCp950` 三態驗證；**注入式負向控制**（強制 encode 全回 `0x3F` → **FAIL** →
   還原 → **PASS**）；④ metrics prom 值皆為**純數字模板插值＋4 個靜態 service label**（無使用者控制字串、無動態名稱、**cardinality 恆定**）；
   **0 真缺陷、src 零變更**。**319 pass / 2,321,173 expects**（＋1 test／＋2,241,889 expects，CP950 窮舉）；coverage
   不變（92.91% line／96.03% function／files＝38）；src LOC 36,907／test LOC **49,860→49,932**；**實機冒煙 7/7
   PASS**（ports `22990`-`22995`／metrics `23000`）；**CI**：commit `04e27f5`（7 files／+97−6）→ **CI run
   48956375491 success**；**`#136` 第五十八輪（跨服務 opcode 作用域）**：新角度＝**cross-service opcode-scope
   完整性**——router gate 機械閉環：① `isOpcodeAllowedForService` 四 socket 全套語義重導（`LOGIN_SERVICE_OPCODES`／
   `LOGIN_ONLY_OPCODES`／`SQUARE_ONLY_OPCODES`／channel `!==37&&!SQUARE_ONLY`／shop `388/389`＋`74..199` 排除
   `105/106`／square `37/388`＋`74..199` 排除 `76/105/106`）；② 235 case **0 dead case**；③
   `LOGIN_ONLY ⊆ LOGIN_SERVICE`；④ `SQUARE_ONLY ∩ LOGIN_SERVICE＝∅`；⑤ PRE_AUTH 27 opcode 全有 switch 分支；⑥
   LOGIN_ONLY 憑證 opcode（2/3/4/31/34/35）在 channel/shop/square **全不可達**；⑦ **實作忠實度**：router.ts 9 個 gate
   snippet 原站位存在性斷言——注入 SQUARE_ONLY→login 洩漏 → **FAIL** → 還原 → **PASS**；⑧ 遙測 no-op
   case（264/312/358/363/365/378/384/385–387/394）有明確 TW/KR/CN 區域與 HasFlag 註解、零狀態變更；⑨ **C→S 37 shop
   交接**＝login-issued 31-bit CSPRNG authKey＋TTL＋ban 重查＋duplicate-token 清理＋all-or-nothing（未驗證不交接）；⑩ **C→S
   6 session re-auth** 同型安全；⑪ 預認證 handler 全速率限制（IP 滑動窗＋`MAX_IP_RATE_TRACKERS` 有界）——**帳號枚舉/註冊洪水面有界**；⑫
   **UDP relay** 有界（MSG_TRUNC 偵測、11..MAX 位元組、雙端 token、同房間約束、`peersByAuthKey` TTL sweep）；**0 真缺陷、src
   零變更**；**新增 Phase 207 守衛**（語義＋注入式負向控制紅→綠）。**318 pass / 79,284 expects**（＋1 test／＋112 expects）；
   coverage 不變（92.91% line／96.03% function／files＝38）；src LOC 36,907／test LOC **49,757→49,860**；**實機冒煙
   7/7 PASS**（ports `21990`-`21995`／metrics `22000`）；**CI**：commit `8f25869`（7 files／+133−5）→ **CI run
   48955210314 success**；**`#135` 第五十七輪（再確認收尾）**：新角度＝**setTimeout 生命週期／sessions 上下限（
   `BNB_MAX_CONNECTIONS` 2048／`BNB_MAX_CONNECTIONS_PER_IP` 64，socket-open 拒絕＋`tcpConnectionsRejected`
   metric）／`sessionsByAuthKey` bucket 同步與懶清理／authTokens 雙重有界（`MAX_AUTH_TOKENS` 16,384＋TTL
   24h＋active-aware 驅逐；`allocateAuthKey` CSPRNG 31-bit＋64 次唯一性重試）／FIFO dispatch 鏈無 rejection 滯留／process
   signal handler 冪等（`stopping` flag）／BigInt↔JSON（logger replacer `bigint→String`）／per-packet `.on(`
   ＝0／metrics HTTP GET・HEAD only（405／400／404／401）／`readFileCappedSync`＝stat-先-讀／`PacketWriter.zeros()`
   僅測試使用（非死碼）；**0 新問題、0 src／0 test 變更**；全新實機冒煙 7/7 PASS（ports `20990`-`20995`／metrics `21000`；anon
   `/metrics` 401／`/health` 200／prom 43 `# TYPE`）；CI 回填 `2d5e89f`（48953783415）→ backfill `1bca1c4`（run
   **48954079122 success**）**：TODO/FIXME/HACK/placeholder/stub/`as any`/`@ts-ignore`/`eslint-disable`/
   `console.log`/重複旗標——全部有明確結論（見 §H）。（`#139` 第六十一輪：adminCli GM console arity／flags 契約閉環——HELP
   44＝dispatch 45（−`help`）／`COMMAND_MAX_POSITIONAL` 43 keys 0 死鍵／`COMMAND_FLAGS` 14 keys 全真命令／VALUE
   31∩BOOLEAN 17＝∅／HELP↔allow-list 精確一致；in-memory DB 行為探針；**注入式負向控制 ×1**（`ban` allow-list 注入未文件化
   `--bogusflag` → 兩子檢核 FAIL → 還原 → PASS）；誠實註記：同輪誤列 Phase 211（Mode 1 CRC-32 encoder）已依一輪一角度紀律整體回退；**0
   真缺陷、src 零變更**；**新增 Phase 210 守衛**（`tests/admin_cli_contract.test.ts` +185 行）；**329 pass / 2,322,941
   expects / 5 檔**；coverage（lcov 重生）**92.96% line（23,339/25,107，＋2 行）／96.03% function（1,330/1,385）
   ／files＝38**；src LOC 36,907／test LOC **50,069→50,254**；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（ports
   `24990`-`24995`／metrics `25000`）；**CI**：commit `e55d410`（7 files／+207−5）→ **CI run 48959505695
   success**）。（`#140` 第六十二輪：Mode 1（CRC-32，reserved）framing encoder 契約閉環——encodeGeneralFrame mode=1 逐
   byte wire layout 全釘死（7 種 payload 尺寸 0／1／6／255／256／1024／65,535＝u16 邊界：lead／pad 原樣回填／maskedLen
   big-endian／xorCbcDecrypt round-trip／trailing CRC-32 seed=seq big-endian）；0x10000 → RangeError（mode
   1/2）；Mode 1↔Mode 2 cross-mode consistency（lead/pad/mask/cipher 全同，trailer 4 B vs 1 B）；
   **注入式負向控制**（CRC-32 seed `seq`→`0` → **FAIL** → 還原 → **PASS**）；**0 真缺陷、src 零變更**；**新增 Phase 211 守衛**（
   `tests/crypto_codec.test.ts` +58 net 行）；**330 pass / 2,323,025 expects / 5 檔**；coverage（lcov 重生）
   **93.00% line（23,350/25,107，＋11 行）／96.03% function（1,330/1,385）／files＝38**；src LOC 36,907／test LOC
   **50,254→50,312**；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（ports `25990`-`25995`／metrics `26000`）；
   **CI**：commit `03513ac`（7 files／+82−6）→ **CI run 48961098669 success**）。（`#141` 第六十三輪：Mode 0 Connect
   frame 契約閉環——`encodeConnectFrame`／`tryDecodeConnectFrame` 逐 byte 釘死（initKey 0..15 RangeError／payload
   1..0xffff／lead／RAW u16 big-endian 無 mask／scSeq≠0 時首 byte sboxEnc／scSeq=0 全文原樣／decoder 3+len
   齊才回傳／零長度→FramingError／initKey>15→FramingError／sboxEnc↔sboxDec 互逆（4-bit key×256））；
   `ServerFrameCodec.encodeConnect` latch＋scSeq+3＋換 key；**注入式負向控制**（首 byte sbox 短路 → **FAIL** → 還原 →
   **PASS**）；**0 真缺陷、src 零變更**；**新增 Phase 212 守衛**（`tests/crypto_codec.test.ts` +100 net 行）；**331 pass
   / 2,325,321 expects / 5 檔**；coverage（lcov 重生）**93.01% line（23,352/25,107，＋2 行）／96.03%
   function（1,330/1,385）／files＝38**（framing.ts **228/234＝97.44% line**）；src LOC 36,907／test LOC
   **50,312→50,412**；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（ports `26990`-`26995`／metrics `27000`）；
   **CI**：commit `8a0d5c5`（7 files／+126−6）→ **CI run 48962217304 success**）；**`#142` 第六十四輪：
   全庫盤點收尾＋§C-14／§E-7／§I-3 關閉**——`renderMapTexturedFromAssets(..., { drawItems: true })` 對全部 **570/570**
   張 `Fx:Map/*` 逐一 2.5D 實渲（**9,958** 次 tile sprite 解析、**3,852** 固定道具全部繪製、**0 missingSprites／0
   failures**、510.7 s）；`inspect-assets --all-maps` 重跑 **570/570** CRC/parse OK；`--deep` 重跑 **0 errors／0
   warnings**（12,351/12,351 outer CRC、973/973 `mapTileLeavesOk`、11,452 sprites、40/40 fixed items）；**本輪
   0 src／0 test 變更**；`bun test` 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；實機冒煙 **7/7 PASS**（ports `27990`
   -`27995`／metrics `28000`；anon `/metrics` 401；Bearer prom 恰 **43** `# TYPE`；DB `0600`）；**CI**：commit
   `a657cc9`（7 files／+29−11）→ **CI run 48964436404 success**；**`#143` 第六十五輪：供應鏈／build／env 閉環機械複核（0
   src／0 test 變更）**——① CI 兩顆釘選 SHA 活體複驗：`actions/checkout@11d5960a…`（v4，
   `backport fixes to releases-v4 (#2524)`，2026-07-16）與 `oven-sh/setup-bun@0c5077e5…`（v2.2.0，
   2026-03-14）經 `gh api` 解析皆為上游真實 commit，與 ci.yml 一致；② `bun.lock` 28/28 packages 全為 sha512 integrity、0
   非 registry 來源；乾淨 `bun install --frozen-lockfile`（僅 package.json+bun.lock 於臨時目錄）**install 成功（8
   packages）**；`bun audit` **0 vulnerabilities（28 packages）**；唯一 runtime dependency＝`iconv-lite`；③
   `.env.example` ↔ src 消費面 **52/52** 全對應（0 死鍵、0 未記載）；compose 51 keys 全 consumed、Dockerfile ENV ⊆ src；
   docs（含 compose/Dockerfile/ci.yml/.env.example）↔ src 的 `BNB_*` token 雙向閉環（唯一行外＝Phase 202 測試 sentinel
   與 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` 三個 TS 常數，皆文件化）；④ Docker HEALTHCHECK
   探針位元組與 `LOGIN_PROBE_REQUEST/RESPONSE` 常數一致（`030002b3`／`[3,0,5,0xa6]`）、compose 埠對應 Dockerfile EXPOSE；
   ⑤ `git ls-files` 無敏感檔（`.env.example` 唯一，屬範本）；憑證/TODO/`as any` 掃描 0；⑥ git fsck 0；`tsc` 0 錯誤；
   `bun test` 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；`check-config` **Config OK**（fxAssets 12/12）；實機冒煙
   **7/7 PASS**（ports `28990`-`28995`／metrics `29000`；anon `/metrics` **401**；Bearer
   `/metrics?format=prom` 恰 **43** `# TYPE`；`/health` 200；SIGTERM 乾淨停機；臨時 DB 已刪）；**CI**：commit
   `c2a9eab`（7 files／+31−10）→ **CI run 48965634798 success**；**`#144` 第六十六輪：倉庫衛生／分支全量對帳／二進位資產完整性閉環（0
   src／0 test 變更）**——① CA.exe.c **796,228 行／32,625 marker** 與文件一致；② `CA.exe` 5,244,882 B 等二進位資產大小與文件吻合；
   ③ `makeMultisvr` 新鮮實跑產出 md5 `4e1c25676a29b336c8c0bbf9ee9a9d76` 與追蹤檔 `server/data/multisvr.local.ssd`
   **逐位元組一致**（可重現 build）；④ `git ls-files --eol` 75 text files 全 `i/lf w/lf`、33 binary `-text`、**0 CRLF
   違規**；.gitattributes 二進位／LF 治理完整；⑤ 分支累計 `master...HEAD`＝**127 commits／65 files／+6,890−635／0
   二進位工件入庫**；106 MB `.git`（pack 92.19 MiB、garbage 0）；⑥ 工作樹無散落 render/PNG 工件（僅 ignored
   `server/coverage/` 1.1 M＋`server/node_modules/` 47 M）；`server/data/` 僅含追蹤之 `multisvr.local.ssd`；⑦
   `tsc` **0 錯誤**；`bun test` 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；實機冒煙 **7/7 PASS**（ports `29990`-
   `29995`／metrics `30000`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`；SIGTERM
   乾淨停機；臨時 DB 已刪）；audit.py **17 files／1,145 rows／0 broken**；**CI**：commit `fd40990`（7 files／+29−10）→
   **CI run 48966307052 success**；**`#145` 第六十七輪：README env 表↔src DEFAULT_* 預設值三方核對＋docs § 交叉引用機械對帳（0
   src／0 test 變更）**——① server/README env 表 **51 rows**（含 `BNB_PUBLIC_HOST` legacy alias＝52 keys）與
   `config.ts` 逐鍵核對：**51/51 一致、0 漂移**（13 條正則難抽之 row 逐一人工對源碼確認：BIND_HOST `0.0.0.0`／PUBLIC_IP `127.0.0.1`
   ／LOGIN_UDP_PORT＝loginPort+1／CHANNEL `3840`／SQUARE `3842`
   ／DB_PATH／ASSETS_DIR／CONFIG_FILE／CHARGE_URL／LOG_FORMAT `text`／METRICS_PORT `-1`
   ／METRICS_HOST／METRICS_TOKEN／MOTD 均吻合）；② `.env.example` dev 預設 ↔ README 一致；Dockerfile 之 production
   覆蓋全部為文件化刻意覆蓋（`(false in Docker)` 等）；③ docs 內部 `§[A-Z]-N` 交叉引用全掃：**16 個唯一編號引用（§C-2/3/8/14、§E-5/7、
   §F-1/3/14/15/16、§G-30/40、§I-2/3/7）全部可解析、0 斷鏈**；④ Docker daemon 再確認 `which docker` → command not
   found（§I 維持）；⑤ `tsc` **0 錯誤**；`bun test` 新鮮重跑 **331 pass／2,325,321 expects／5 檔**；`check-config`
   **Config OK**（fxAssets 12/12）；實機冒煙 **7/7 PASS**（ports `30990`-`30995`／metrics `31000`；anon
   `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`；SIGTERM 乾淨停機；臨時 DB 已刪）；audit.py **17
   files／1,146 rows／0 broken**；**CI**：commit `500d3a7`（7 files／+29−10）→ **CI run 48967138997 success**）
   ；**`#146` 第六十八輪：DB schema↔查詢↔索引覆蓋盤點（EXPLAIN QUERY PLAN 實測＋`idx_guilds_master_id` 補建；file-level
   `CREATE INDEX` 19→**20**／執行期 `idx_*` 21→**22**；FK 17 欄 leftmost 覆蓋 17/17）**——① **1 項真缺失已修**：
   `guilds.master_id` 為唯一無 leftmost 覆蓋之 FK 欄（16 條 CASCADE 由 Phase 195 守衛保證；NO ACTION 之 `master_id` 非
   CASCADE 守衛面，`#121` 裁定維持）；`deleteAccount` 預檢
   `SELECT id, name FROM guilds WHERE master_id = ? LIMIT 1` 每擁有角色一次，原 `EXPLAIN`＝`SCAN guilds`；
   `schema.sql` 新增 `idx_guilds_master_id`（file-level，fresh／legacy 皆建）；② **EXPLAIN QUERY PLAN 全量覆核（fresh
   in-memory）**：hot path 全走索引——reclaim-expired／market 列表→`idx_market_listings_status_expires`、
   seller-active→`idx_market_listings_seller_status`、equipped→`idx_inventory_char_id`、item
   sweep／unequip-by-item→`idx_inventory_char_item`、guild rank／leaderboard→`idx_guilds_points`、
   member-count→`idx_characters_guild_id` covering、couples→MULTI-INDEX OR、
   memos／gifts／basket／guild_posts／guild_requests／quests／macros／accounts／coupons 全 leftmost（market 列表
   `USE TEMP B-TREE FOR ORDER BY`＝動態 switch，可接受殘差）；③ **FK 17 欄 leftmost 覆蓋 17/17**；④ **連帶修正**：
   `tests/protocol_inventory.test.ts` Phase 192 註解＋file-level 19→**20**、`tests/e2e_server.test.ts`
   Phase 46（註解同步）／Phase 71 `idx_%` 21→**22**、`docs/packets/09` SQLite 口徑同步（18 表／**20**
   file-level／**22** 執行期）；⑤ `tsc` **0 錯誤**；`bun test` 新鮮重跑 **331 pass／0 fail／2,325,321 expects／5
   檔**（expects 不變）；fresh DB **22** `idx_*`／`integrity_check=ok`／`fk_check` 空／`schema_version=3`；legacy
   Phase-0 `reports` 形狀 DB 開機正常 **21** `idx_*`（`idx_reports_reporter_id` 跳過＋`idx_guilds_master_id` 建）；⑥
   **實機冒煙 7/7 PASS**（ports `31990`-`31995`／metrics `32000`；UDP `030002b3`、4×TCP ver=34（login ssdSync
   `[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、DB `0600`、SIGTERM 乾淨停機、臨時 DB
   已刪）；audit.py **17 files／1,147 rows／0 broken**；**真變更＝schema.sql +1 索引＋test 斷言 3 處＋docs；零 src TS 變更**；
   **CI**：commit `6d1d976`（9 files／+37−12）→ **CI run 48969531018 success**）。
2. **opcode 雙向覆蓋驗證**：`docs/packets/03..06` 抽出的 C→S（235）= `router.ts` 的 `case` 標籤（235），逐 opcode 相等；S→C
   發送 opcode（`withOpcode(N)` 唯一字面值 189，含 smokeProbe 之 `withOpcode(0, 2)` C→S 探針；另 11 個變數 opcode 呼叫點
   `login.ts` syncTable `192/2/1/51`、`social.ts` `301/302`、`square.ts` `344/345`、`session.ts` sendEmpty
   `48/70/316`；S→C 實送 **199**）逐一對照文件無缺漏。
3. **所有靜默分支逐一回到 `CA.exe.c` 反編譯碼覆核**（`sub_…` 函式體、RTTI、設計意圖）。
4. 所有文件表格 pipe 審計：0 偏差。

> 約定：**「已修正」**= 本次變更已套用並重驗；**「已文件化」**= 刻意如此、文件內有完整理由、非缺陷；**「刻意限制」**=
> 因無外部資源／隱私／反作弊／範圍理由而刻意不做，文件內有理由；
> **「環境限制」**= 沙箱無法驗證，已明確標示且未虛報。

---
