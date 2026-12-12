<!-- 拆分自 `docs/AUDIT_LOG.md` §C（`docs/SERVER_AUDIT.md` 逐輪再驗段落）。索引見 [`../AUDIT_LOG.md`](../AUDIT_LOG.md)。 -->

> 拆分自 [`../AUDIT_LOG.md`](../AUDIT_LOG.md) §C（`docs/SERVER_AUDIT.md` 逐輪再驗段落）。本文「本文件」皆指原文（即該索引檔）。

## C. `docs/SERVER_AUDIT.md` 逐輪再驗段落


### 第九輪全庫複核（2026-12-11 本輪）

- **死匯出真正刪除 5 個**（`NATION_TW`、`QUEST_MAP`、`MAP_DEF_MAP`、`applyChatFilter`、
  `broadcastRoomListDeltaOrFull`）：文件 #18–#20 早期宣稱已移除，實為 #67 merge 再帶入；現行代
  碼與文件一致（無行為變更，
  `buildMergedCatalogs` 本就使用合併後的 map/quest map，chat filter 走 compiled 路徑）。
- **文件修正 5 處「`makeMultisvr --write`」幻影指令**（實為
  `bun run make-multisvr -- --out data/multisvr.local.ssd`
  ）及根 README 誤寫之「adminCli makeMultisvr --write」；Markdown 表格 code-span 感知審計 **ALL TABLES OK**；`#82`/
  `#83`/`#84` 三列補尾端 `|`。
- **過時宣告修正**：`EXHAUSTIVE_INVENTORY §I-7「交付未 commit／未 push」`（已入庫推送，改寫現狀）、
  `§E-5 assets/`（已於 #72 刪除）、e2e 行數 → **45,481**。
- **CLI 負面路徑實測**：壞 JSON／未知 `root.*`／未知 `server.*`／不存在路徑皆 **exit 1**；
  `export-map-catalog` **570/570**；
  `db-check` FK **0 violations**；`check-config` OK。
- **重驗**：`tsc --noEmit` **0 errors**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；冒煙 **7/7
  PASS**（Bearer 模式 `/health` 36 B 匿名／完整 body；anon `/metrics` 401；43 `# TYPE`）；src LOC **36,256**。
  Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第十輪全庫複核（2026-12-11 本輪）

- **CI 權限最小化**：`.github/workflows/ci.yml` 補上頂層 `permissions: { contents: read }`（先前未宣告、沿用 GITHUB_TOKEN
  倉庫預設）＋ `concurrency: ci-${{ github.workflow }}-${{ github.ref }}`（`cancel-in-progress: true`）；bun
  YAML loader 真實解析通過。
- **SHA 釘選活體複驗**（`gh api`）：`actions/checkout` v4 → `11d5960a326750d5838078e36cf38b85af677262`；
  `oven-sh/setup-bun` v2 → `0c5077e51419868618aeaa5fe8019c62421857d6`；與 workflow 完全一致（未漂移）。
- **文件命令審計**（`bun run X` ↔ package.json scripts）**0** 過時；**本地 markdown 連結審計**（剝離
  fence／code span）**30
  links / 0 斷鏈**；docs 禁用語彙複掃 **0**；`git ls-files` 105 檔，敏感檔名與硬編碼憑證樣式掃描 **0**。
- **`console.*` 面複核**：src 中僅 `index.ts`／`tools/*`／`logger.ts` 使用 console，外加 3 處刻意的 pre-logger
  fallback（`config.ts warnConfig`、`net/udp.ts` 兩處 socket error handler），全數為設計使然並保留。
- **重驗**：`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；本輪**無 src 行為變更**（LOC 36,256）。D
  ocker
  daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第十一輪全庫複核（2026-12-11 本輪）

- **coverage 真值再量測**（#87 刪除死匯出後必變）：`bun test --coverage` → **93.58% line / 95.70% function**；
  README／server README 兩處現行值已改寫（舊值 93.57/95.60 為 #85 當時值；歷史段落保留）。
- **`.dockerignore` 硬化**：補 `coverage/`、`config.json`（本機 dev 設定）、`.env.*`（`!.env.example` 例外保
  留）；本機設定不再進
  Docker build context；既有 Phase 斷言續通過。
- **機械掃描**：vacuous-assert 0；`JSON.parse` 2 處皆 try/catch；除零字面量 0；無過時期望數字（48,759/48,783/48,908
  /241 全倉 0
  命中）；成對重跑 **244/244 雙綠**。
- **重驗**：`tsc --noEmit` **0 錯誤**、`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；本輪**無 src
  行為變更**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第十二輪全庫複核（2026-12-11 本輪）

- **實機啟動冒煙（埠段 18810-18815、metrics 18899、Bearer token 已設）**：`smokeProbe --json` **7/7 PASS**
  （udp-probe
  `030002b3`、tcp-login `ver=34 ssdSync=[192,2,1,51]`、tcp-channel/shop/square、http-health 36 B、
  http-metrics 200）；anon `/metrics` **401**；anon `/health` 恰 `{status,protocolVersion}`；Bearer
  `/health` 含 `uptimeSec/sessions/rooms/activeMatches`；`/metrics?format=prom` 恰 **43 個 `# TYPE`**；新建
  DB 檔 mode **0600**；SIGTERM 乾淨停機；臨時 DB／log 已刪。
- **git fsck 現況如實記載**：`git fsck --full` exit **0**，出現
  **2 個 dangling blob**（`e2f01a0…`＝盤點文件舊版、
  `39351d5…`＝根 README 舊版；抽驗均為文件、無憑證）——不擅改 `.git`（清理需使用者裁定；#64 曾有 75 個、#52 時為空）。
- **對帳複驗**：`.env.example` 52 ↔ src 55 token −3 TS 常數 = 52 ↔ README env 表 51 列（`BNB_PUBLIC_HOST`
  別名併列）
  一致；tracked binary 全為客戶端二進位；CRLF **0**；`bun install --frozen-lockfile` 8 installs 無變更；
  `admin --help`
  **44**；無未用相依；compose/Dockerfile **0 憑證**。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；`--coverage`
  **93.58% line / 95.70% function**（雙跑一致）；本輪**無 src 行為變更**。Docker daemon／Windows 實機／官方 SSO
  依舊未實跑（見 §I）
  。

### 第十三輪全庫複核（2026-12-11 本輪）

- **CA.exe/CA.exe.c 檔案級實測**：`CA.exe` `5,244,882` B ✓；`CA.exe.c` `796,228` 行 ✓；`//----- (addr)` marker
  **32,625** ✓ ＝ **32,615** 有函式本體＋**10** 個 Hex-Rays `#error`「call analysis failed」樁（如 `6541A6`
  funcsize=9）；`L<n>` 最大 715,171／`CA.exe.c:<line>` 最大 711,767（皆 ≤ 796,228）✓。
  **修正 1 處文件事實錯誤**：
  `00_INDEX.md`／`PACKET_PROTOCOL.md`「32,625 個函式」→ 改寫為 marker 口徑（32,615 本體＋10 樁）。
- **`inspect-assets --deep` 重跑全綠、與文件逐項一致 0 漂移**：12,351/12,351 外層 CRC（576/576 加密）、570/570 地圖、21
  3/213
  腳本、11,452 Sprite v2（125,857 影格／94,521 Atlas）、275/275 Ogg（5,514/5,514 頁）、25/25 JPEG、4,239 Obj
  ectTable
  葉／8,488/8,886 可播狀態（2,915 雙層）／79,807 步、973/973 `mapTileLeavesOk`、40/40 固定道具（3,852 放置）、61/63
  dropOverrides（同 2 筆原版拼字 `Factory90:IItem/ItemBomb`／`mine98:BoxFixedItem`）、PACK0001 12→46/46＋36/36
  sprites＋10/10 ObjectTable＋20/20 雙層可播、5/5 Cx*.fft、4/4 .ssd、`xmlInitNation=taiwan`、
  `fxLangKeys=579`、
  `clientStringCount=4,920`、`tileInfoCount=1,589`。
- **`sub_` 引用終局對帳**（裸＋表格逸出、大小寫正規化）：docs 共 **944** 個唯一 `sub_` 引用；**934** 個對到 `CA.exe.c` marker；
  **10**
  個無 marker——即 7 個 Fabricated 歷史更正註記
  （`4d9578`/`4d976a`/`4d9842`/`5027de`/`5d2411`/`5d4e3a`/`5d68b3`）＋
  3 個 Phase 177 刻意保留註記（`542a5b`/`655101`/`591adf`），**與文件記載集合完全一致**（舊「934 唯一引用」
  為裸形不計逸出口徑）。
- **其他實測**：`multisvr.ssd --inspect` **16 組 TW 登入端點**（8×3838＋8×3848）✓；`export-map-catalog`
  **570/570**
  ✓；`EmoTE.idd` `86,922,520` B ✓；CI 結構完整（`permissions`／`concurrency`／SHA 釘選）✓。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；`--coverage`
  **93.58% line / 95.70% function**；本輪**僅 docs 兩處措辭修正，無 src 行為變更**。Docker daemon／Windows 實機／官方 SSO
  依舊未實跑（見 §I）。

### 第十四輪全庫複核（2026-12-11 本輪）

- **修正 2 處文件事實錯誤**：根 `README.md` 目錄結構表將 `CA.exe.c` 誤標為「**Ghidra 輸出**」——實為 **IDA Hex-Rays
  v9.5.0.261026**（`CA.exe.c` 檔頭自述，其餘 9 處皆為 Hex-Rays）→ 已改寫；`docs/inventory/I_ENV_LIMITS.md` §I-7「現行
  `a43fe47`」為 #66 當時 HEAD 值 → 標註為當時值。
- **文件↔程式碼路徑引用對帳**：docs＋README 全掃 **654** 個 path-like code-span token，「missing」全數可歸類（已追蹤／刻意未入庫／client
  資源字串／歷史誤稿刻意引用）——**0 個未解釋缺失引用**。
- **S→C 實送 opcode 重計＝199**（188 個靜態字面值 − smokeProbe 之 C→S `0` ＋ 11 個變數 opcode 呼叫點）——與文件一致；
  **SQLite
  schema 實測 18 表／17 索引**；`check-config config.example.json` 實跑 **FX 資產 12/12 OK**。
- **client 檔名雙影對帳**：`fxdynmapinfo.ssd`（DYNAMICMAP_CACHE_FILE）vs `fxdynimginfo.ssd`
  （DYNAMICIMG_CACHE_FILE，已追蹤）＝兩個不同 client 資源，非拼字錯誤；`csysqstr.ssd` 亦確認存在於 client 字串表。
- **依賴現況**：`iconv-lite` 0.7.3／`@types/bun` 1.4.5／`bun` 1.4.5 = registry `latest`；`typescript 7.1.1-rc`
  維持（registry `latest=7.0.2`、`rc=7.1.1-rc`，7.1 無 stable）——server README 註記屬實。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；本輪**僅
  docs/README 兩處措辭修正，無 src 行為變更**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第十五輪全庫複核（2026-12-11 本輪）

- **C→S opcode 覆蓋率機械對帳**：`03` **121** 節（`0..47` 31＋`64..159` 90 含 `CS 119` 保留＝89 活躍）、`04` **114**
  （
  `258..394`）——合計 **235**，與 router（`protocol_inventory.test.ts` 斷言 235）一致；`0..47` 缺 17、`64..159`
  缺 6（
  `69/84/102/125/152/153`）皆為文件未列之非 opcode 空隙（`PKT_GEN` 固定 31／`PKT_GAME` 固定 89＋保留 `119`）。
- **S→C 331+Connect 逐 opcode 覆蓋實測**：全掃 backticked token（逗號分隔 `375, 376`、範圍語法 `39..45`）→ `1..381`
  **全數覆蓋**，缺席 17 個皆 ∈ 文件 50 空號（
  `210, 216..219, 223, 225, 236, 247, 265, 271, 307, 308, 321, 329, 360, 370`）；4 條相容 ack（
  `35/36/37/197`）皆在案。
- **PACKET_PROTOCOL.md** 口徑一致（235／332／199／50 空號）；**本地 markdown 連結審計**
  **30 links / 0 斷鏈**。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；**本輪無 src
  行為變更**；本輪覆核期後段精確化文件空隙措辭（#93 修正，無內容錯誤）。Docker daemon／Windows 實機／官方 SSO 依舊
  未實跑（見 §I）。

### 第十六輪全庫複核（2026-12-11 本輪）

- **`C→S 137` 標注錯誤更正**：原「回報本機 UDP 端點／NAT 資訊」→ 二進位證據（`sub_5FB44C` L446664，全 8
  呼叫點）為**地圖／事件／物件生成回報**；
  `docs/03 §137`／`router.ts` 註解／`EXHAUSTIVE_INVENTORY` §A 已更正並新增 §F-14；`docs/SERVER_AUDIT` #7 措辭同步；
  **行為不變**（私服生成權威、靜默 NO-OP）。FPS 遙測（136）與 UDP peer 回報（148/150）標注維持正確。
- **UDP 實作覆核（`net/udp.ts` vs `docs/packets/08`）**：新增 `docs/packets/08 §6.4「本私服已落地的實作」`，逐條固化 inner
  payload 不透明轉發（`type=4` 消費、未定義 type 原樣轉發由 client `sub_675FE5` 丟棄）、outer drain 尾端
  garbage 計
  `bnb_udp_packets_dropped_total`、src/dst 雙端 TCP-IP＋同房間綁定、TTL/sweep/容量/PPS 上限、coalesced probe 幀逐 O
  p-5
  幀服務、2 gauges＋6 counters 對照 `/metrics`。
- **`S→C 127` 不發送**（決策記錄於 §F-14）：Relay 同房間綁定＋TTL sweep 已可剪枝端點；`sub_676292` 僅設 dead 標記，TW v34 未實機驗證
  跨局 slot 重用語義。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,937 expects / 4 檔**；markdown
  表格審計
  OK；本地連結審計 OK（0 斷鏈）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第十七輪全庫複核（2026-12-11 本輪）

- **`normIp` v4-mapped hex 修正（真實缺陷）**：`::ffff:7f00:1`（hex 雙元組書寫法）未正規化 → TCP↔UDP IP
  勾稽會靜默丟棄合法 relay 流量；
  現展開為 dotted-decimal；`isLoopbackHost` 同步受益（`::ffff:7f00:1` → `true`）。新增 8 項斷言（6 normIp＋2
  isLoopbackHost）。
- **覆蓋度複驗（無變更）**：probe/relay 與 `CA.exe.c sub_71E440`/`sub_675FE5` 對照、MTUDP coalescing、
  `4096 B`、CRC-8
  TV7、8 counters＋2 gauges、埠位碰撞 fail-fast、`S→C 127` 不發送決策（§F-14）、`C→S 137`
  地圖生成回報更正（§F-14）。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **244 pass / 0 fail / 48,945 expects / 4 檔**；coverage
  **95.70% function / 93.53% line**（`net/udp.ts` 90.48/81.33；`util/net.ts` 100/95.65）。Docker
  daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第十八輪全庫複核（2026-12-11 本輪）

- **新角度：UDP 覆蓋率逐行裁定（Phase 168，新增 13 項對抗測試）**：probe 尾端垃圾仍服務合法幀＋anomaly 1:1
  計數、coalesced probe 非-`op5`
  ／sub-2B 幀靜默忽略、`maxUdpProbePacketsPerSec=0` 不限、probe tracker 滿載先驅逐過期再退首鍵；relay 前導幀 CRC
  無效丟棄、coalesced
  子-9B 內層逐幀遞補丟棄、`srcAuthKey===0` 丟棄、peer 表滿載先驅逐過期項再收新 peer、滿載全活躍時拒絕新 peer
  而不驅逐活躍 peer、dst TTL 過期驅逐並丟棄、
  dst endpoint 與 src 完全相同（ip+port）丟棄、**NTP 倒退一小時 dst peer self-heal**。
- **剩餘 29 行逐一裁定為不可觸發之 kernel／OS 防禦分支**（`DA:<line>,0` 精確清單：
  117-118,170-171,173-174,178,180-184,278-279,444-446,448-450,456,458-459,463,465-469；lcov
  `net/udp.ts` `LF:316 / LH:287` → **90.82% line**）（`MSG_TRUNC`×2：117-118／278-279；`send()` 回傳 `false`
  ×2：170-171／444-446；`send()` 例外×2：173-174／448-450；socket `error` 回呼×2：178／180-184／463／465-469；
  外層
  catch：456／458-459——`encodeMtUdpFrame` 對 `payload ≤ 246` 不可在此丟出 `RangeError`，屬純防禦）——loopback
  無法注入，
  **未偽造覆蓋**；裁定記於 `docs/inventory/F_CONCERNS_RESOLVED.md` §F-16。
- **src 零行為變更**（本輪缺陷為零）；測試 **244→256**、expects **48,945→48,975**；`net/udp.ts` 覆蓋率
  **81.33→90.82% line
  / 90.48% function**；全檔 **93.53→93.07% line / 95.70→96.08% function**（插樁口徑，新增 362 行測試）；src LOC
  **36,275** 不變；test LOC **47,384→47,746**。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **256 pass / 0 fail / 48,975 expects / 4 檔**（新鮮重跑）。Docke
  r
  daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第十九輪全庫複核（2026-12-11 本輪）

- **實機啟動冒煙新鮮實跑 7/7 PASS**（臨時 ports/metrics/DB，模式 `0600`；SIGTERM 乾淨停機；臨時 DB 已刪）：UDP
  探針回 `030002b3`、4 個
  TCP 服務 ver=34 握手、`/health` 200（36B）、`/metrics` 200、`/metrics?format=prom` 恰 **43 個 `# TYPE`**；
  `bnb_udp_probe_replies_total 2`、`bnb_udp_probe_tracked_ips 1`、`bnb_udp_relay_peers 0`、malformed `0`。
- **埠位／配置一致性複驗（0 漂移）**：Dockerfile／docker-compose.yml／.env.example／config.example.json 與
  `config.ts`
  預設值全對齊（`3839/udp`、`3850/udp`、6 個 UDP rateLimits 鍵）。
- **文件缺口修補**：relay world-less（獨立）模式先前無文件——現於 `docs/packets/08 §6.4`
  明文為「僅供測試／離線對照」；生產一律經 `startBnbServer` 傳入 world。
- **src 零行為變更、無新增測試**（維持 `256 pass / 0 fail / 48,975 expects`）；靜態巡檢
  `net/udp.ts`／`util/net.ts` 無
  TODO/placeholder；`4096/256/60` 三組上限皆有文件背書。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見
  §I）。

### 第二十輪全庫複核（2026-12-11 本輪）

- **新角度：env 逐 token 對帳＋SQL 樣板插值全倉重掃＋部署鏈靜態複核**。`BNB_*` src 讀取 − 3 TS 常數 = **52** ↔ `.env.example`
  **52** 一致；Dockerfile 僅缺 JSON 覆寫型鍵（by design）。
- **SQL 樣板插值 3 處**（皆既存安全，已加識別符白名單防禦層）：`PRAGMA busy_timeout`（clampInt 100..60,000）、
  `PRAGMA table_info(${table})`（hasColumn，呼叫點全硬編碼）、`adminCli stats COUNT(${table})`（同理）——新增
  `^[A-Za-z_][A-Za-z0-9_]*$` 檢查，違反時 `RangeError`；行為不變。前輪 SERVER_AUDIT「0 命中」之記述過窄，本輪全倉重驗並如實修正。
- **部署鏈**：`bun install --frozen-lockfile` 重跑 exit 0；Dockerfile multi-stage／`USER bun`
  ／HEALTHCHECK（TCP+UDP+metrics）／compose（`read_only`、`cap_drop ALL`、tmpfs `noexec,nosuid`、pids 256、mem
  512m）／`.dockerignore`／CI `contents: read` 複查通過。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **256 pass / 0 fail / 48,975 expects / 4 檔**（新鮮重跑）；src LOC
  **36,275→36,285**（白名單防禦層）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第二十一輪全庫複核（2026-12-11 本輪）

- **「宣稱但不可重現」的驗證入庫**：MTUDPBase 三個 decoder（`decodeMtUdpFrame`／`decodeMtUdpFrames`／
  `decodeMtUdpFramesDetailed`）先前依 #84 只記「一次性 40,107 例 fuzz、0 crash」——腳本未入庫。本輪新增
  `crypto_codec.test.ts`
  **Phase 169** 確定性性質測試（`xorshift32(0x5eed1234)`）：20,000 純隨機＋20,000 突變／截斷／尾接＋round-trip
  1..254×8＝**42,032 案例、0 crash**；結構不變式（`consumedBytes == Σ(frame+2)`）全數斷言。
- **機械覆核全綠**：668 個匯出×全樹引用引用＝**0 零引用匯出**；`schema.sql` **18 表／17 索引**與文件一致；
  `bun install --frozen-lockfile` exit 0；env 對帳 **52↔52** 維持。
- **重驗**：`tsc --noEmit` **0 錯誤**；`bun test` **259 pass / 0 fail / 77,926 expects / 4 檔**；coverage 維持
  **93.07% line / 96.08% function**（lcov 重測）；src LOC **36,285**、test LOC **47,839**。Docker
  daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第二十二輪全庫複核（2026-12-11 本輪）

- **新角度：不可信輸入邊界全倉再審（磁碟→archive→SmartStream→inflate）**。先前**無上限**：`.ssd`
  啟動讀取（`loadClientSsdAssets`
  ／deep-asset audit）→ 新增 `MAX_SSD_FILE_BYTES = 64 MiB`（真品 82 KB，跳過缺失語義）；Phase 170 回歸測試稀疏超限檔驗證。
- **確認已具備的上限（無變更）**：SmartStream inflate `maxOutputLength = min(expectedRawLen, 16 MiB)`；PACK0001
  `32 MiB`；minimap `16 MiB`；ZIP slice 串流越宣告上限即錯誤、配置只含請求片段；central directory 迴圈前進 ≥46 B 無活鎖。
- **環境重建**：沙箱 bun/node_modules 遺失 → `npm i -g bun@1.4.5`＋`bun install --frozen-lockfile`（CI 相同路徑）
  重建；
  `tsc` **0 錯誤**；`bun test` **260 pass / 0 fail / 77,929 expects / 4 檔**；coverage **93.06% line /
  96.08% function**；src LOC **36,285→36,298**、test LOC **47,839→47,863**。Docker daemon／Windows 實機／官方
  SSO 依舊未實跑（見 §I）。

### 第二十三輪全庫複核（2026-12-11 本輪）

- **新角度：同步讀取／網路回應鏈 byte-cap 缺口再審**。① 新增 `src/util/file.ts` `readFileCappedSync`：fresh `statSync`
  size
  guard（`RangeError` on cap exceed），caps——text `4 MiB`（external config／schema.sql）、pack `.idx`
  `32 MiB`、font `.fft` `16 MiB`、deep-asset `.idd` whole-file `256 MiB`（authentic ≤86 MB）、工具 `.ssd`
  `4 MiB`；**所有直接 `readFileSync` 皆走此助手**（`parsePackIndex` 各呼叫點、`loadExternalConfigFile`、DB schema
  boot、
  `loadClientSsdAssets` #100 check-then-read race 也改為 cap-inside、deep audit `.idd`、font
  render／inspect／`.ssd` inspect）。② smoke probe HTTP response `res.text()` →
  `readSmokeResponseBodyCapped()`（streaming 1 MiB cap；cancel on overflow）。③ Phase 171/172 → **262 pass
  / 0 fail / 77,935 expects / 4 檔**；`tsc` **0 錯誤**；coverage **93.06% line / 96.08% function**；src LOC
  **36,298→36,384（38 檔）**、test LOC **47,863→47,898**。Docker daemon／Windows 實機／官方 SSO
  依舊未實跑（見 §I）。

### 第二十四輪全庫複核（2026-12-11 本輪）

- **新角度：ZIP/pack/decoder 的 in-function 資源上限再審**。#101 已統一 `readFileSync`，本輪補齊 reader/ZIP
  層：
  - **Central directory**：authentic `fx.idd.zip` 中央目錄極小；先前 `cdSize` 僅受實體 fileSize 限制 → 新增
    `MAX_ZIP_CENTRAL_DIRECTORY_BYTES = 16 MiB`，超限 `RangeError`（避開 allocation）。
  - **ZIP member 宣告 uncompressedSize**：deflate 不可由 compressedSize 推知；先前 `readPackEntriesRaw` 會信任
    `Fx.idx`/`.idd.zip` 宣告 → 新增 member `uncompressedSize > 256 MiB` reject、`.idd` stat/total entries
    caps、slice length/total caps（皆 fail-fast 於 allocation 前）。
  - **API in-memory defense**：`parsePackIndex` >32 MiB reject；`decodeSsdFile` input >64 MiB reject（先於 magic check）
    。
  - 新增 Phase 173/174 sparse-file 回歸測試 → **268 pass / 0 fail / 77,945 expects / 4 檔**；`tsc`
    **0 錯誤**；
    coverage（lcov 重測）**93.01% line / 96.02% function**；src LOC **36,437（38 檔）**、test LOC **48,017**。
    Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第二十五輪全庫複核（2026-12-11 本輪）

- **新角度：runtime config 中「會被廣播/雜湊」的字串缺少上限再審**。① `BNB_MOTD`／programmatic `motd`
  先前可為任意長度且可含 ASCII
  control chars（JSON config 雖檢查，env 路徑繞過）→ 新增 `MAX_MOTD_CHARS = 240`＋`validateMotd()`，
  env/override/default 皆檢查。② `BNB_METRICS_TOKEN`／programmatic `metricsToken` 先前僅 `trim()`→ 新增
  `MAX_METRICS_TOKEN_CHARS = 256`＋`validateMetricsToken()`，避免對任意長度 provided token 反覆 SHA-256。③
  `.env.example` 補充 MOTD/token caps；`server/README` env table 同步；Phase 175 → **269 pass / 0 fail /
  77,953 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.02% line / 96.02% function**；src LOC
  **36,468**、test LOC **48,048**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第二十六輪全庫複核（2026-12-11 本輪）

- **新角度：operator-supplied 非機密字串被廣播/shell 開啟時的低級但真實洩漏再審**。① `BNB_CHARGE_URL`／config `chargeUrl`
  先前允許
  `https://user:pass@host/...` 內嵌 credential，該 URL 會廣播給每個客戶端 → `validateChargeUrl()` 拒絕
  `parsed.username || parsed.password`。② `filterstr.ssd` 聊天過濾先前可編譯成任意大的 alternation regex →
  `compileChatFilter()` 新增 `MAX_CHAT_FILTER_TERMS = 512`／`MAX_CHAT_FILTER_TOTAL_CHARS = 32 KiB` 截斷。③
  `.env.example` 既有 `BNB_MOTD`／token 補充；server README env table 同步；Phase 176 → **271 pass / 0 fail /
  77,958 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.02% line / 96.02% function**；src LOC
  **36,482**、test LOC **48,065**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第二十七輪全庫複核（2026-12-11 本輪）

- **新角度：git 物件完整性再驗＋credential／argv 暴露面收尾＋全倉機械掃描回歸**。① `git fsck --full` exit **0**
  且輸出為空——`#90` 記錄之 2
  個 dangling blob（`e2f01a0…`／`39351d5…`，皆文件舊版、無憑證）現已不存在；`.git` 未擅改。②
  `smokeProbe --metrics-token <tok>` 暴露於 process list／shell history → HELP_TEXT 現明文
  建議共享/生產主機改用
  `BNB_METRICS_TOKEN` env（server `README.md` smoke 段同步；旗標保留向下相容）。③ `PacketWriter.zeros()`
  呼叫點更正：
  先前「全倉無呼叫點（待定案）」筆記不精確——`tests/e2e_server.test.ts` 多
  處直接使用（`:15565`／`:18943`／`:18944`／`:19590`／`:19594`
  ／`:19596`／`:19936`）；公共 codec API 保留、非缺陷。④ **全倉機械掃描複驗 0 命中**；`git ls-files` **106**
  檔無敏感檔名。⑤ `#104`
  CI `48805462662` **success**。⑥ **驗證**：`tsc` **0 錯誤**；`bun test` **271 pass / 0 fail / 77,958 expects
  / 4 檔**；coverage（lcov 重測）**93.01% line / 96.02% function**；src LOC **36,482→36,484**、test LOC
  **48,065**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第二十八輪全庫複核（2026-12-11 本輪）

- **新角度：外部 JSON catalog 陣列長度＋渲染器/upscaler 輸出像素預算（in-function 上限）再審**。① `BNB_CONFIG_FILE` 的
  `extraShopItems`／`extraMaps`／`extraPackages`／`extraQuests` 先前**只有 4 MiB 整檔 `MAX_TEXT_FILE_BYTES` 包絡、
  無 per-catalog 條目上限**——配置（尤其是生成式/自動化設定）可塞入數萬條目，startup 驗證、`id` 去重 `Set`、catalog merge/merge-sort
  與跨包交叉驗證成本全部隨之膨脹；新增 **`MAX_EXTRA_SHOP_ITEMS = 4096`／`MAX_EXTRA_MAPS = 2048`／
  `MAX_EXTRA_PACKAGES = 4096`／`MAX_EXTRA_QUESTS = 4096`**（`parseExternalConfigJson` 於逐項解析前 fail-fast，
  `RangeError` 語義與既有 `root.channels exceeds client limit` 一致；真品 TW v34 ≤570 地圖／商品目錄皆遠小於此）。② **渲染器配置**：
  `packSubformats.ts` `renderMapCollisionGridToRgba`（`grid.width × grid.height × cellSize (≤64)` 先前可達
  256×256×64² = 268 M px ≈ 1 GB）與 `compositeTexturedMapToRgba`（
  `cols ≤ 256 × tileSize ≤ 128 + pad ≤ 1024` 最壞 ≈ 34,816² px ≈ **4.8 GB** 單張 RGBA）皆無獨立像素預算；新增共享 **
  `MAX_MAP_RENDER_PIXELS = 8192 × 8192`（256 MiB）**，超限 `RangeError(/pixel budget/)`，動畫地圖 APNG
  路徑一併受惠（逐幀經 `compositeTexturedMapToRgba`）。③ **`renderFftTextToRgba`** 底層先前無文字長度限制（每 code unit 最多推進
  ~32 px：unicode plane adv ≤12 + letterSpacing ≤16，legacy adv ≤16；admin CLI 有 1..512 檢查，但函式自身無防禦線）；新增
  **`MAX_FFT_TEXT_CODE_UNITS = 2048`** guard（`RangeError`，遠大於合法 render 需求）。④ **`scaleRgbaNearest`**
  先前僅限 `scale 1..16` 而無輸出預算——多百萬像素 atlas × `--scale 16` 會要求 >16 GB；新增 **
  `MAX_SCALED_PIXELS = 64 × 1024 × 1024`（256 MiB）**，超限 `RangeError(/pixel budget/)`。⑤ **已核對無缺口（無變更）**：
  handler 全部 `for` 迴圈計數皆經 `Math.min(..., r.remaining/k, …)` 夾取（`game.ts`
  drop/ai/rawCnt/territory/items、`room.ts`/`shop.ts`/`square.ts`/`social.ts`/`lobby.ts`/`login.ts`
  全數逐一核對）；`world.clientChannels` 上限 `MAX_CLIENT_CHANNELS = 1024`（env JSON `root.channels` 與 built-in
  `catalogs` 皆 fail-fast）；`sendChannelUserCounts` u16 clamp；`PacketWriter.str/encStr` >0x7fff 寫
  u16(0)；`MAX_RX_BUFFER_BYTES = 256 KiB`/socket；quest 先決條件 cycle 偵測 `visited` 集以 catalog 大小為上界；
  `allocItemBoxObjId` `size >= cap` failsafe 驅逐最舊 ID，迴圈 ≤249 次必終止（每次 `allocRoomObjId` 推進取模 249 殘差輪轉全集）
  ；`writeSlotAccessory` 255 條目上限；sparse-file／`readFileCappedSync`／ZIP central directory／SmartStream
  `expectedRawLen ≤ 16 MiB` 皆維持。⑥ **Phase 177**（externalConfig caps ×5 案例）＋**Phase 178**（三個
  pixel/code-unit guards ×4 案例）→ 測試 **271→280 pass / 0 fail / 77,975 expects / 4 檔**；`tsc` **0 錯誤**；
  coverage（lcov 重測）**93.02% line / 96.02% function**（23,153/24,890；functions 1,328/1,383，37 files）；src
  LOC **36,484→36,542**（38 檔）、test LOC **48,065→48,173**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第二十九輪全庫複核（2026-12-11 本輪）

- **新角度：Sprite v2 雙層合成／admin CLI 資產匯出路徑的未驗證 canvas 配置（in-function 上限）＋ object-id 計數器消耗再審**。①
  `compositeLayeredSpriteV2AlignedFrames`（`spritePng.ts`）逐幀配置 `width × height × 4` canvas，而 `width`/
  `height` 由未經驗證的 int32 `hotX`/`hotY` 與 `right−left` 差值推導——四角各 1×1 幀、hot 偏移 ±23,000 即要求 ≈46,001² px ≈
  **8.6 GB**（`decodeSpriteV2AlignedFrames` 有 `MAX_SPRITE_PIXELS` 檢查，雙層合成完全沒有）；新增 **`MAX_SPRITE_PIXELS`
  上限檢查**（`RangeError(/exceeds limit/)`；`MAX_SPRITE_PIXELS` 現匯出供測試引用）。② `packSubformats.ts` FX tile 兩個
  inline frame-crop 路徑（`decodeStaticFrame`／`getTileFrame`）先前直接配置 `frame.width × frame.height × 4`
  卻**未驗證 crop 是否越界 atlas**（`decodeSpriteV2Frame` 有相同檢查、inline 版本缺失）→ 補同款 `RangeError` 預檢（fail-fast，與既有
  `MAX_MAP_RENDER_PIXELS` 風格一致）。③ `composeAlignedFramesToSheet`（ObjectTable sheet 匯出）先前無 cell/grid
  驗證（CLI `--cols` 有 1..256 綁，函式本身無防禦線）→ 新增 **cell 整數且 ≥1／cell 面積 ≤`MAX_SCALED_PIXELS`／sheet 總面積 ≤
  `MAX_SCALED_PIXELS`／`colsOpt` 整數且 ≥1** 四道 `RangeError`。④ `allocItemBoxObjId` 探測迴圈原每次迭代呼叫
  `allocRoomObjId`（消耗共享 bomb/object 計數器，最壞 249 次/次分配）→ 改為**局部輪轉**（`(id % cap) + 1`），終止性不變（failsafe 後
  `activeItemBoxIds.size < cap` 恆有自由 ID）、不再空耗計數器。⑤ **已核對無缺口（無變更）**：`parseSpriteV2` header/table 上限（
  `MAX_SPRITE_FRAMES`／`MAX_SPRITE_ATLASES`）；`decodeSpriteV2Atlas`／`decodeSpriteV2AlignedFrames`／
  `decodeSpriteV2Sheet`（`MAX_SPRITE_PIXELS` 檢查）；`renderFftTextToRgba`（`MAX_FFT_TEXT_CODE_UNITS`＋adv
  ≤16＋letterSpacing ≤16 → 寬度 ≤65,536 px）；framing `MAX_RX_BUFFER_BYTES`／session
  `MAX_PENDING_TX_BYTES = 4 MiB`／dispatch `MAX_DISPATCH_QUEUE_DEPTH = 256`；packArchive `entry.size`／
  `totalEntryBytes` caps；`readFileCappedSync`；metrics bearer `timingSafeEqual` 面（`#105`）；handler `for`
  計數皆 `Math.min(..., r.remaining/k, …)` 夾取（`#106` 複核）。⑥ **Phase 179**（composite 預算 ×2 案例＋sheet grid ×1
  案例）→ 測試 **280→283 pass / 0 fail / 77,994 expects / 4 檔**；`tsc` **0 錯誤**；coverage（lcov 重測）**93.01%
  line / 96.02% function**（23,169/24,911；functions 1,328/1,383，37 files）；src LOC **36,542→36,583**（38
  檔）、test LOC **48,173→48,255**。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第三十輪全庫複核（2026-12-11 本輪）

- **新角度：timer／socket-event／microtask 回呼的異常隔離缺口＋session dispatch FIFO 鏈次生失敗再審**。先前全庫僅
  `maintenanceTimer` 與 handler dispatch（`onError`）具備異常隔離；其餘背景回呼一旦拋錯（多半須連帶 SQLite/broadcast），會經
  `uncaughtException` 觸發**整機停機**。
- **① `ClientSession.enqueueDispatch`（`net/session.ts`）FIFO 鏈毒化**：`onError` reporter 自身拋錯時，先前
  `.then(run)` 連結持 rejecting promise——**同一 session 之後每一個 packet 靜默消失**（`run` 不再執行、`dispatchChain` 卡死）。
  現三層防護：`run` 內 `onError` `try/catch`、`prev.then(run, run)`、尾端 `.catch(() => undefined)`。Phase 180
  以「reporter 必拋」案例驗證順序 `handler→report→handler2`、session 不關閉。
- **② `maybeEmitMatchStart`（`handlers/game.ts`）狀態翻轉順序**：先驗證 `hasHuman`/`allLoaded`，現**先解析
  `world.getRoomSessions(room)` 再翻轉 `matchStarted=true`**——enumeration 失敗時房間維持「等待載入」可重試，不可能膠著於無 S→C
  137 的 `matchStarted=true`。Phase 182 以 stub 強制 throw 驗證（`matchStarted` 不翻轉、guard timer 僅觸發一次、server
  續健）。
- **③ TCP 回呼路徑全補（`server.ts`）**：`open` 後 `queueMicrotask(cleanupSession)` 加 `try/catch`＋最後手段 teardown（
  `removeSession` 再拋錯 inner `try/catch` 吞下）；`close`／`error` 回呼 `cleanupSession` 加 `try/catch`＋
  `tcp.*_cleanup_error`；framing-error 清理與 `enqueued=false` 強制清理兩路徑加 `try/catch`；`stopAll()` 逐 session
  改 per-session `try/catch`＋`stop_cleanup_error`（保證 `clearAllTimers`／listeners stop／`db.close()` 必執行）；
  idle sweep 逐 session `try/catch`（`idle_sweep.session_error`）；orphan reaper tick 整體 `try/catch`（
  `orphan_reap.failed`，對照既有 `maintenance.failed`）；metrics `/health`／`/metrics`（JSON）／
  `/metrics?format=prom` 三處加 `try/catch`→ HTTP 500（`metrics.*_failed`，Phase 181 實測 500 而非崩潰）。
- **④ UDP relay peer sweep（`net/udp.ts`）加 `try/catch`**（`udp_relay_sweep_error`；無 world 時退回 JSON `console.warn`）。
- **⑤ 一次性比賽/廣場 timer 全部加 `try/catch`＋`world.logger.warn`**：`matchTimeoutTimer`→`checkAndSettleMatch`（
  `match_timeout_settle_failed`）、`matchReturnTimer` probe（`match_return_probe_failed`；廣播失敗時
  force-return timer 仍照常排程）、`matchForceReturnTimer`（`match_force_return_failed`）、
  `room.ts matchLoadTimer`（`match_load_guard_failed`）、`square.ts` bomb fuse timer（
  `square_bomb_detonate_failed`）。
- **⑥ `roomsByChannel` 空內層 Map 洩漏回收**：`deleteRoomIfEmpty` 於內層 `size===0` 時一併刪除外層 channel 鍵（
  `createRoom`／`deleteRoomIfEmpty`／`reapOrphanRooms` 全路徑受惠，Phase 180 驗證）。
- **⑦ `allocateUniqueNickname` 最終回退修正**：先前回退回傳**未驗證**候選（`u${accountId}_${Date.now()...}`，撞 UNIQUE 索引即
  constraint error、且依賴毫秒時鐘）；現改為 CSPRNG 隨機候選＋`isNicknameTaken` 驗證＋16 次嘗試上限，全敗明確拋錯（transaction rollback，
  Phase 180 驗證；成功路徑 Phase 181 驗證）。
- **⑧ 已核對無缺口（無變更）**：handler dispatch `onError`（`malformedPackets`／`handlerErrors`）；`maintenanceTimer`
  `try/catch`；`net/udp.ts` relay message handler per-frame `try/catch`；session `writeRaw` 全程 guarded；
  `enqueueDispatch` 溢出 `this.close()`；`stopAll` listener/UDP/db close 各自 `try/catch`；`cleanupSession`
  首行 `world.removeSession` 短路未改動（上述各臂已覆蓋）。
- **Phase 184（同批補強）：`squareDominoes` 未點燃（`state ≠ 2`）chain 牆鐘 TTL**：未點燃鏈先前**永久殘留**——
  `pruneExpiredDominoes` 只回收 `state = 2`（已點燃，`DOMINO_IGNITED_TTL_MS`＝10s）；建立後永不觸發的鏈會永久佔用
  `MAX_DOMINO_CHAINS = 64` 槽位並透過 SC 343 快照廣播幽鬼鏈。現 `DominoState` 新增 `updatedAtMs?`（建立／延伸時寫入；`0`／
  `undefined`＝手動測試覆寫保留），`state ≠ 2` 者逾 `DOMINO_STALE_TTL_MS`（30 分鐘）未觸碰即由 `pruneExpiredDominoes`
  一併回收（未來時間戳 clamp 至 now，與 `ignitedAtMs` 語義一致；`state = 2` 仍由 `DOMINO_IGNITED_TTL_MS` 治理）；
  `pruneExpiredDominoes` 於 orphan reaper（15s tick）、SC 343 快照、CS 375／CS 376 路徑皆有呼叫，無需新增 timer。**Phase
  184**（handler 經建立→延伸→過時→回收 E2E ×1；全域 64 槽回收＋`state = 1` 對等＋legacy／`0`／未來時間戳豁免＋ignited 豁免 ×1）→ 測試
  **291→293 pass / 78,313 expects**。
- **⑨ 驗證**：`tsc` **0 錯誤**；`bun test` **293 pass / 0 fail / 78,313 expects / 4 檔**；coverage（lcov 重測）
  **92.86% line / 96.03% function**（23,279/25,068；files=37；較 #107 下降 0.15pp——全為新增防禦性 catch 臂插樁成本，
  多數需故障注入方可觸發；functions 1,329/1,384 反而微升）；src LOC **36,583→36,806**（38 檔）、test LOC **48,255→48,651**。
  **靜態複驗 0 命中**（diff 新增行無 conflict marker／`.only`／`.skip`／`Math.random`／`as any`／`@ts-ignore`／
  `child_process`；變更檔無 CRLF）。Docker daemon／Windows 實機／官方 SSO 依舊未實跑（見 §I）。

### 第三十一輪全庫複核（2026-12-11 本輪）

- **本輪性質：竭盡式交叉複驗（使用者指示「竭盡所能把它們全都仔細弄清楚並實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理」）。新角度＝全新面機械核驗（10 項面向），本輪 0 新缺陷、0 src
  變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① WorldMetrics 33 欄全量對帳**：33 個欄位逐一反查使用點——32 個 counter 各至少 1 個 increment 站點（**0 死計數器**）；
  `formatPrometheusMetrics` 輸出恰 **43** 行 `# TYPE`（32 counters + 11 gauges）；`service=` label 值全為靜態
  `login/channel/shop/square`（值固定來自 `sessionsByService`，無使用者控制字串）——**無 label injection / 無 prom
  語法注入**。
- **② 客戶端可控 `count`→loop 全枚舉**：`handlers/` 內全部 `for (... < cnt|count)`（16 處：common:416、
  game:1327/1766/1848/2031、login:926/1027/1046/1484、room:1992、shop:502/684/1413、social:1116/1138、
  square:799）**每一處**皆經 `Math.min(..., r.remaining/k, cap)` 夾取；`game.ts:1848` 另先
  `if (r.remaining < cnt * 2) return`。
- **③ timer 建立點 10 處全覆核**：game `matchTimeoutTimer`／`matchReturnTimer`／`matchForceReturnTimer`、room
  `matchLoadTimer`、square bomb `fuseTimer`、UDP relay `cleanupTimer`（interval）、server `orphanReapTimer`
  ／`idleTimer`／`maintenanceTimer`（interval）／`gracefulDrainTimer`——皆 `unref?.()` 且一次性 timer 於觸發後歸零；長駐
  interval 於 `stopAll()` 內 `clearInterval` 清理。**無遺忘 timer。**
- **④ in-memory Map/Set 有界性總表**（全庫逐一核對）：`sessions`（`maxConnections`/`maxConnectionsPerIp` 連線級上限）；
  `sessionsByAuthKey`（removeSession bucket 回收，空桶刪鍵）；`authTokens`（`pruneStaleAuthTokens` TTL）；
  `roomsByChannel`（`#108` 空內層 Map 回收）；`squarePlayers`／`squareDominoes`（`#108` un-ignited TTL
  30min＋ignited TTL 10s、Phase 184）／`squareBombTimers`／`squareBombOwnerById`（detonate／leaveSquare 分離）；
  `lastQmarkByCharId`／`dailyQmarkByCharId`／`lastMegaphoneByCharId`／`lastReportByCharId`／
  `lastSquareRoomByCharId`（`setBoundedCharEntry` ≤ `MAX_ACCOUNT_RATE_TRACKERS` FIFO 驅逐＋
  `pruneRateLimitTrackers` TTL 刪過期鍵）；`*AttemptsByAccount`／`loginFailuresByIp`／`registerAttemptsByIp`／
  `dupCheckAttemptsByIp`／`loginAttemptsByIp`（`setBoundedIpWindow` 滑動窗＋TTL 清空桶）；`roomVoteKicks`（
  `voteKickTtl`）；`squareReservedRooms`（orphan reaper，`SQUARE_RESERVATION_TTL_MS`）；
  `mapDestructibleGrids`（啟動期載入，鍵＝Fx.idx 地圖數）；`pendingPkChallenges`（≤32，FIFO 驅逐）；`menu/過濾詞/目錄` 全為建構期常量或
  4 MiB／條目上限外部化（`#104`/`#106`）。**無無界結構。**
- **⑤ 交易邊界覆核**：market list／buy（含 `UPDATE ... WHERE status = 0` 樂觀鎖＋`MIN(MAX_U32)` 夾取）／claim（BigInt
  溢位安全 SUM）／cancel；gift 發送（cash/lucci 扣款＋`addGift` 同一 tx＋`maxUnclaimedGiftsPerChar`）；exchange
  結算（stack-merge 順序、MAX_U32 上界、雙次 `countInventoryItems` 上限、throw→rollback）；guild request（maxPerGuild
  200／maxPerChar 10）／guild post（maxPosts 200）／coupon 兌換／AI battle reward／market 商品（
  `maxActiveMarketListings`）——**全數 `db.transaction` ＋ 交易內再驗證**。`adjustLucci` 於 SQL 內
  `MIN(?, MAX(0, lucci + ?))` 硬夾 MAX_U32。
- **⑥ metrics 授權面**：Bearer → SHA-256 digest 比對＋`timingSafeEqual`（等長 32 B）；無長度不符拋錯路徑；`/health` 匿名
  liveness 最小化（`status`＋`protocolVersion`），營運明細（uptime/sessions/rooms/activeMatches）需 Bearer。
- **⑦ 依賴／鎖檔覆核**：`bun install --frozen-lockfile --dry-run` 通過；直接依賴僅 `iconv-lite@0.7.3`（dep
  `safer-buffer`）＋devDeps（`typescript@7.1.1-rc`／`@types/node@26.6.11`→`undici-types`）；全部 SHA-512
  integrity 釘選。bun 1.4.5 無內建 `pm audit` 子命令（`bun pm` 僅 hash-string/cache/fetch/migrate/untrusted 等）
  ——依賴面以最小化＋鎖檔釘選控管。
- **⑧ 衛生掃描 0 命中**：追蹤文字檔 CRLF **0**；src `Math.random` **0**（全 `crypto.getRandomValues`／web crypto）；
  `TODO/FIXME/XXX/HACK/未實作` **0**；`console.log` 僅 index.ts／tools／util/logger（CLI 與啟動横幅，預期）；`.env` 及任何
  secrets 無入庫（`.gitignore` 覆蓋 `config.json`／`*.db*`／`coverage/`／`node_modules/`）。
- **⑨ 文件機械審計**：markdown 表格 code-span 感知審計（17 檔、1,108 列）**0 問題**；相對連結審計（30 個）**0 斷鏈**；metrics 現行值（43
  TYPE＝32+11）與實測一致；#109 現行值全數與 HEAD `8427932` 實測一致。
- **⑩ 驗證（HEAD `8427932` 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **293 pass / 0 fail / 78,313
  expects / 4 檔**；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions
  1,329/1,384）；src LOC **36,806**（38 檔）、test LOC **48,651**（e2e_server.test.ts 46,516）；CI
  `48830575209` **success**（2026-12-11 push）。
- **⑪ 本輪結論**：**伺服器側可實施之缺失／疑慮／硬編碼面已達本環境可達上限**；剩餘未知全數為**環境性**（Windows 實機 CA.exe 端對端渲染／GUI、官方 SSO／Beanfun
  IdP／金流、Docker daemon 實建、官方營運目錄與 `filterstr.ssd` 簽章）或**設計性決策**（S→C 127 不發送（`sub_676292` 僅 dead 標記；
  `#94`/`#96` 決策）、C→S 7/8/11 診斷性 no-op、C→S 137＝地圖／事件／物品探針（#94 二進位對照）、C→S 264/365/385–387 為
  KR／CN-flag-gated、GameGuard／反外掛、OP 7–11 semantic）——均已於 `docs/packets/03|08`、§I 與本文件記錄，**非缺失、非未實作**。
### 第三十二輪全庫複核（2026-12-11 本輪）

- **本輪性質：全新面機械核驗第二輪＋協定文件 parity 守護實作（使用者三十二度指示同題盤點）。發現並修正 1 處前輪文件錯誤；新增 1 項測試（Phase 185）；0 src
  變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 文件錯誤修正（本輪唯一缺陷，屬文件非 src）**：第三十一輪章節 timer 清單誤植不存在之 `metricsSweep(×2)` → 更正為 `maintenanceTimer`
  （前輪文件出於記憶推斷所致，本輪以 grep 機械核驗 10 建立點逐一對照清理點抓出：`game.ts:131/2607/2622`、`room.ts:1838`、`square.ts:481`、
  `udp.ts:476`、`server.ts` `orphanReapTimer`/`idleTimer`/`maintenanceTimer`（`stopAll` `clearInterval`）
  、`gracefulDrainTimer`；全部 `unref`；長駐 interval 於 `stopAll()` 清理）。
- **② 新增協定 parity 守護測試 Phase 185**（`tests/protocol_inventory.test.ts`）：`src/` 全部 `withOpcode(N)`／
  `sendEmpty(N)` 字面量皆必須出現於 `docs/packets/05|06|07` 文件（以 backtick 引用比對）；typed-union 參數（`login.ts`
  `op: 192|2|1|51`、`social.ts` `replyOpcode: 301|302`、`square.ts` `opcode: 344|345`、
  `buildSquarePlayerPacket` 330）與 `sendEmpty` 實際呼叫點（48／70／316）逐一核實文件有據；dynamic `withOpcode(var)` 僅上述
  typed-union 四處，TS 編譯期夾取。測試 **293→294 pass / 78,313→78,315 expects**。
- **③ 全新機械核驗（全面重測，非引用前輪）**：`tsc --noEmit` **0 錯誤**；router C→S 235 case ↔ docs 03/04 **雙向差集皆
  ∅**（protocol_inventory Phase 166 維持綠）；WorldMetrics 33 欄、32 counter **0 死計數器**（逐欄反查
  `metrics.<name>++`）；prom `# TYPE` 恰 43（32 counter＋11 gauge）；`service=` 4 label 全靜態常數；metrics 授權
  SHA-256 digest＋`timingSafeEqual`；client `count`→loop **16 處逐一重測夾取**（`common:416`、
  `game:1327/1766/1848/2031`、`login:926/1027/1046/1484`、`room:1992`、`shop:502/684/1413`、
  `social:1116/1138`、`square:799`）；SQLite 18 表／17 索引（schema.sql）＋1（`idx_reports_target_char_id`；
  `runMigrations` 另 3 個 `CREATE INDEX` 與 schema.sql 一致＝冪等 no-op）；`SCHEMA_VERSION=3`；`.env.example` ↔
  src **55 個 `BNB_*`** 1:1（3 個 `BNB_*` 識別字為 TS 常數假陽性）；跨平台 `.env.example`/Dockerfile/compose/CI(bun
  1.4.5) 一致；`multisvr.local.ssd`＝`makeMultisvr` 新產 **byte-for-byte**（25 B）；
  `admin check-config config.example.json` **exit 0**（channels 4、maps 12/12 FX 資產、starterItems
  1001/1002/1003）；`bun install --frozen-lockfile --dry-run` 通過；追蹤檔 **0 CRLF**、`Math.random` **0**、
  `TODO/FIXME` **0**。
- **④ 驗證**：`bun test` **294 pass / 0 fail / 78,315 expects / 4 檔**；coverage（lcov 重測）**92.86% line /
  96.03% function**（23,279/25,068；files=37；functions 1,329/1,384——src 不變，數值不變）；src LOC **36,806**（38
  檔）／test LOC **48,688**。
- **⑤ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）
  不變——與 §I 相同。
### 第三十三輪全庫複核（2026-12-11 本輪）

- **本輪性質：全新面機械核驗第三輪＋WorldMetrics↔prom parity 守護實作（使用者三十三度指示同題盤點）。新增 1 項測試（Phase 186）、修正 1 處測試型別夾錯；0
  src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① Config 鍵全量反查（0 死鍵）**：economy 39 鍵＋`aiBattleReward`（10 個使用點）、rateLimits 34 鍵、settlement 19 鍵，逐鍵以
  `\b<key>\b` 反查 `src/`（排除 `config.ts` 自身；測試僅作交叉參照）→ **全數有消費點，0 未接線／0 硬編碼殘留**；`DEFAULT_*_CONFIG` 皆外部化（
  `BNB_CONFIG_FILE` 走 `assertAllowedKeys` 白名單＋`readInt`/`readStr` 邊界驗證）；`.env.example` ↔ src 55 個
  `BNB_*` 1:1 覆蓋。
- **② Git 物件健康＋憑證掃描**：`git fsck --full` **exit 0**（dangling blob 皆歷史文件迭代殘留，無憑證）；
  `master...arena/4d7fcb9c-bnb-tw-34`（73 檔、+90,675）憑證樣式掃描（`BEGIN PRIVATE KEY`／`AKIA`／`ghp_`／
  `xox[bpas]-`／`password:=`／`api_key:=`）僅 2 筆假命中（測試 fixture 控制字元密碼、#88 文件自指陳述）→ **0 真憑證**；
  `.gitattributes`（二進位資產＋LF 治理）、`.editorconfig` 無異常。
- **③ 新增 WorldMetrics↔prom parity 守護 Phase 186**（`tests/protocol_inventory.test.ts`）：`WorldMetrics` 介面
  33 欄（32 counter＋`startedAt` 運行時種子）↔ prom emitter 靜態 1:1——每 counter 欄恰被 `counters.<field>` 引用**一次**；
  emitter 無界外 `counters.*` 引用；`# TYPE` 恰 **43** 行（`bnb_[a-z0-9_]+`）＝32 counter（`_total counter`）＋11
  gauge；任何「介面加欄不寫 emitter／emitter 寫錯欄名／多寫漏寫 `# TYPE`」漂移即紅。補 `m[1]!` 修正 `noUncheckedIndexedAccess`
  型別錯誤（tsc 夾錯，非行為變更）。
- **④ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **295 pass / 0 fail / 78,385 expects / 4 檔**（+1 test／+70
  expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions
  1,329/1,384——src 不變）；src LOC **36,806**（38 檔）／test LOC **48,714**。
- **⑤ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）
  不變——與 §I 相同。
### 第三十四輪全庫複核（2026-12-11 本輪）

- **本輪性質：實機冒煙＋S→C 文件內部算術全面機械閉合＋inventory 守護實作（使用者三十四度指示同題盤點）。新增 1 項測試（Phase 187）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 實機冒煙（全新臨時實例，高位埠段）7/7 PASS**：`BNB_*` 金絲雀配置（autoRegister=false、metrics token 已設）；UDP 探針 `030005a6`
  →`030002b3`；Login TCP `ver=34 ssdSync=[192,2,1,51]`；Channel/Shop/Square TCP 握手（ver=0/34,
  isLogin=false）；anon `/health` **36 B**（`{status:"ok",protocolVersion:34}`）、anon `/healthz` 同；anon
  `/metrics` **401**；Bearer `/health` 含 `uptimeSec/sessions/rooms/activeMatches` 4 營運欄位；Bearer
  `?format=prom` 恰 **43** `# TYPE`；SIGTERM `server.stopping` 乾淨停機；臨時 DB 已刪。
- **② SQLite 覆核**：DB 檔案 mode **`0600`**（主檔與 `-wal`/`-shm`）；`PRAGMA integrity_check=ok`；
  `foreign_key_check` 空；`schema_version=3`；18 表（`accounts … schema_meta`）；`adminCli stats` exit 0（臨時
  DB 已刪）。
- **③ S→C 文件內部算術首次機器閉合並入庫**：packets/05–07 全部記法展開＝恰 **331** documented（table rows 含 compound cells；
  初始同步第二欄列 1/2/51/67；bullets 128/131；component tables 133/162/163/164/178）；∪ `00_INDEX` 54-entry
  空號清單＝**381 slots 全覆蓋**；∩＝{35, 36, 37, 197}（4 相容 no-op ack）；`1..381 = 331 + 50`、`54 空號 = 50 + 4 ack`、
  Connect(0) 另計＝**332/382 雙口徑一致**。④ **新增 Phase 187**（`tests/protocol_inventory.test.ts`）守護三重不變量；
  首跑抓出記法解析遺漏（bullet 粗體／component-table 裸 cell／`op（addr）` 混合格式 ×5 個 opcode）——補齊 regex 後全綠。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **296 pass / 0 fail / 78,389 expects / 4 檔**（+1 test／+4
  expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions
  1,329/1,384——src 不變）；src LOC **36,806**（38 檔）／test LOC **48,782**；`git fsck --full` exit 0。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）
  不變——與 §I 相同。
- **⑦ 交叉驗證（文件→CI）**：push `736d7cc` 後 CI `48841897401` **success**（2026-12-11 第三十四輪；docs 記錄 commit
  `d0a6388` 被 concurrency 取消；`a2d00a0` CI `48842543895` success）。
- **⑧ git 物件健康覆核**：`git fsck --full` exit **0**，列 **10 個 dangling blobs**（皆 cat-file 抽驗為文件／src 舊版快照，如
  `FINAL_AUDIT_REPORT` 舊版、`handlers/square.ts`、`tests/e2e_server.test.ts` 舊版等）——**0 憑證、無敏感資料**；
  先前「dangling blob 已不存在」筆記不精確，本輪首次以實測值校正並提及。`.git` 未擅動；不刪除/不重寫任何物件。
### 第三十五輪全庫複核（2026-12-11 本輪）

- **本輪性質：C→S 文件數值口徑全庫審計＋gating sets 守護＋env 逐 token 複驗＋冒煙重跑（使用者三十五度指示同題盤點）。新增 1 項測試（Phase 188）＋2
  處文件數值修正；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 發現並修正 docs 數值漂移**：`docs/packets/03_CS_GENERAL_AND_GAME.md` 引言與 `64..159` 部標題原稱 **`PKT_GAME`「89 個
  Opcode」／`0..47`＋`64..159`「合計 120 個」**——實測 0..47＝**31**、64..159＝**90** 個紀錄（**89 活躍＋保留 `CS 119`**），合計
  **121 個 Opcode 紀錄（120 個活躍）**；`docs/packets/04_CS_EXTENDED.md` 引言「加上 03 的 120 個 Opcode」→ **121
  個紀錄（120 個活躍）**。全倉 grep「89 個／120 個」確認無其他殘留。
- **② 新增 Phase 188**（`tests/protocol_inventory.test.ts`）：`PRE_AUTH`／`LOGIN_SERVICE`／`LOGIN_ONLY`／
  `SQUARE_ONLY` 四個 gating sets 皆 ⊆ documented C→S opcode（orphans＝∅）＋設計不變量（`LOGIN_ONLY ⊂ LOGIN_SERVICE`
  、`SQUARE_ONLY ∩ LOGIN_SERVICE = ∅`、`SQUARE_ONLY ∩ LOGIN_ONLY = ∅`）＋釘死 03/04
  文件宣稱數值（31／90／121／114／235）。首跑即綠（無記法修補需求）。
- **③ env 複驗 1:1**：`BNB_*` src token **55** − 3 TS 常數 = **52** ↔ `.env.example` **50 active**＋2
  commented（`BNB_CONFIG_FILE`、`BNB_PUBLIC_HOST`——README env 表皆有列）＝一致；
  `admin -- check-config config.example.json` **exit
  0**（economy/settlement/rateLimits/guild/prizePools/fxAssets 12/12 OK）。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38920–38925／metrics 38910）：smokeProbe `--json` ok:true（UDP
  `030002b3`／Login `ver=34 ssdSync=[192,2,1,51]`／Channel/Shop/Square TCP handshake／anon `/health` **36
  B**／http-metrics 200）；anon `/metrics` **401**；Bearer `/health` 含
  `uptimeSec/sessions/rooms/activeMatches` 4 欄位；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機；DB `0600`、
  `integrity_check=ok`、`fk_check` 空、`schema_meta schema_version=3`（raw pragma `schema_version`=36 為
  SQLite 內部計數、非應用版本）、18 表；臨時 DB 已刪。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **297 pass / 0 fail / 78,439 expects / 4 檔**（+1 test／+50
  expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions
  1,329/1,384——src 不變）；src LOC **36,806**（38 檔）／test LOC **48,826**；`git fsck --full` exit **0**（同 10
  個 benign dangling blobs）；markdown 表格 **1,112 rows / 0 issues**、本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）
  不變——與 §I 相同。
- **⑦ 交叉驗證（文件→CI）**：push `c10d79e` 後 CI `48847023444` **success**（2026-12-11 第三十五輪）。
### 第三十六輪全庫複核（2026-12-11 本輪）

- **本輪性質：沙箱 git 中繼資料損毀修復＋config 白名單守護實作（使用者三十六度指示同題盤點）。新增 1 項測試（Phase 189）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 沙箱 `.git` 中繼資料損毀並修復（關鍵事件）**：本輪開場發現 `HEAD`＝固定初始 commit `f31c03f`（106 個追蹤檔全數變 untracked、
  本地分支及遠端追蹤參照遺失、`git ls-tree -r HEAD`=33）。依 `#85` 先例：`git fetch origin arena/4d7fcb9c-bnb-tw-34` →
  `FETCH_HEAD`=`af6f784`；**先對帳再 reset**—— remote tree 106 檔逐一 `git hash-object` 比對：**0 missing／0
  mismatch／0 額外 untracked**（工作樹位元組級相同）→ `git reset --hard FETCH_HEAD` → HEAD 回復 `af6f784`、工作樹 clean、
  `git fsck --full` exit **0**（10 個既知 benign dangling blobs 不變）。
- **② 沙箱工具鏈遺失並重建**：`/usr/local/bin/bun` 消失＋`server/node_modules` 僅賸 1 項目錄 → `npm i -g bun@1.4.5`＋
  `bun install --frozen-lockfile`（8 packages，與 CI 路徑一致；lint 進入點 0）。
- **③ 新增 Phase 189**（`tests/protocol_inventory.test.ts`）：`config.example.json` 全 root keys（18）＋巢狀集合項（
  `extraShopItems`/`extraPackages`/`extraQuests`/`starterItems`/`gachaPool`/`eggPool`）＆`economy`/
  `settlement`/`rateLimits` 皆 ⊆ 對應 `ALLOWED_*_KEYS`，且釘死項數：`ALLOWED_ROOT_KEYS` 18／`ALLOWED_SERVER_KEYS`
  **34**（與 `#86` 之 33→34 外部化紀錄一致）／`ECONOMY` 40／`SETTLEMENT` 19／`RATE_LIMIT` 34——新 checkout 不會因 example
  與白名單漂移而 `config error`；首版誤植 `rootKeys.size=19`（實為 18）→ 首跑即紅→修正後綠。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38930–38935／metrics 38912）：smokeProbe `--json` ok:true；anon
  `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`、`integrity_check=ok`、`fk_check` 空、
  `schema_meta schema_version=3`、18 表（raw pragma `schema_version`=36 為 SQLite 內部計數）。清理瑕疵：初次 kill 指向錯誤
  PID，殘留進程 `2356/2359` 已補殺、埠全關閉、臨時 DB 已刪。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **298 pass / 0 fail / 78,621 expects / 4 檔**（+1
  test／+182 expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（src 不變）；src LOC **36,806**（38
  檔）／test LOC **48,888**；`git fsck --full` exit **0**；markdown 表格 **1,113 rows / 0 issues**、本地連結 **0
  斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）
  不變——與 §I 相同。
- **⑦ 交叉驗證（文件→CI）**：push `9ea2a47` 後 CI `48884848171` **success**（2026-12-11 第三十六輪）。
- **⑧ 交叉驗證（文件→CI）**：push `6c3df0e` 後 CI `48889333966` **success**（2026-12-11 第三十七輪）。
### 第三十七輪全庫複核（2026-12-11 本輪）

- **本輪性質：封包文件交叉引用完整性機器化＋Phase 引用一致性＋安全面覆核（使用者三十七度指示同題盤點）。新增 1 項測試（Phase 190）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 兩項新機械審計**：A. 全 docs 抽出 `C→S <n>`／`S→C <n>` 引用 → **`packets/03..07` 內全部引用皆指向已文件化 opcode（0
  dangling）**——`packets/` 以外之 9 處 `C→S 235` 全為計數口徑（"235 個 case"類陳述）非 opcode 引用，假陽性已排除；B. 全 docs 之
  `Phase NNN` 引用 ↔ src/tests 實作對照 → **0 缺漏**。
- **② 安全面覆核**：密碼路徑 Argon2id（`Bun.password.hash`）、missing-user dummy-hash 延遲均攤、auto-register TOCTOU 以
  `INSERT` 競態收斂；無 `subprocess`／`eval`／`as any`／`allocUnsafe`／`parseFloat`／無界 `new Array()`
  ／path-with-client-var；`db.exec` 唯一插值 `PRAGMA busy_timeout` 受 `clampInt` 夾取（已知安全）；gift claim 採
  transaction＋條件式 `UPDATE ... WHERE claimed = 0`（`changes === 0` 即放棄，杜絕重複領取）；無 `.only`／`.skip` 聚焦測試。
- **③ 新增 Phase 190**（`tests/protocol_inventory.test.ts`）：`packets/03..07` 內每個 `C→S`／`S→C` opcode 引用皆 ∈
  已文件 opcode 集（首跑即綠）。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38940–38945／metrics 38914）：smokeProbe `--json` ok:true；anon
  `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機（正確單 PID kill）、埠全關閉、臨時 DB 已刪；DB `0600`、
  `integrity_check=ok`、`fk_check` 空、`schema_meta schema_version=3`、18 表。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **299 pass / 0 fail / 78,878 expects / 4 檔**（+1
  test／+257 expects）；coverage（lcov 重測）**92.87% line / 96.10% function**（23,280/25,068；files=37；
  functions 1,330/1,384）；src LOC **36,806**（38 檔）／test LOC **48,933**；`git fsck --full` exit **0**；
  markdown 表格 **1,114 rows / 0 issues**、本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）
  不變——與 §I 相同。
### 第三十八輪全庫複核（2026-12-11 本輪）

- **本輪性質：金流原子性路徑覆核＋Admin CLI 三重註冊閉合審計（使用者三十八度指示同題盤點）。新增 1 項測試（Phase 191）；0 src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 金流原子性路徑覆核**：`buyMarketListing`（transaction＋條件式 `UPDATE ... WHERE status = 0` 防雙賣；扣款→入帳單一交易；tax
  夾取 0..5000 bps；proceeds 分塊累加、`BigInt` 溢位安全）、`claimGift`（transaction＋條件式
  `UPDATE ... WHERE claimed = 0`＋`changes === 0` 即放棄；inventory cap 預檢）、`redeemCoupon`
  （transaction＋每帳號唯一 `coupon_redemptions` PK 硬背板＋同步序列化下 check-then-increment 安全）；gachapon/weighted
  pool 以 `node:crypto.randomInt`（CSPRNG）抽獎、池上限 256 項／weight 1..1,000,000／total ≤ 2^48−1。
- **② Admin CLI 三重註冊閉合審計並實作守護**：HELP_TEXT **44** 指令 = `COMMAND_MAX_POSITIONAL` 43 keys＋`send-memo` 特例
  = main switch **38** cases＋**6** 個 pre-SQLite 離線處理器（`check-config`/`inspect-assets`/`list-assets`/
  `export-asset`/`export-map-catalog`/`render-font`）；dispatch↔known↔help 三集合**完全相等**、
  `isKnownAdminCommand` 閉合；`bun admin -- help` 實跑恰 **44** 指令 ✓ README 宣稱屬實。
- **③ 新增 Phase 191**（`tests/protocol_inventory.test.ts`）：上述 parity 釘死（44/43/38/6 結構性不變量＋三集合相等斷言；首跑即綠）。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38950–38955／metrics 38916）：smokeProbe `--json` ok:true；anon
  `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；DB `0600`、
  `integrity_check=ok`、`fk_check` 空、`schema_meta schema_version=3`、18 表。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **300 pass / 0 fail / 78,892 expects / 4 檔**（+1 test／+14
  expects）；coverage（lcov 重測）**92.86% line / 96.03% function**（23,279/25,068；files=37；functions
  1,329/1,384）；src LOC **36,806**（38 檔）／test LOC **48,965**；`git fsck --full` exit **0**；markdown 表格
  **1,116 rows / 0 issues**、本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）
  不變——與 §I 相同。
- **⑦ CI**：run `48892705552`（commit `32ace7a`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
### 第三十九輪全庫複核（2026-12-11 本輪）

- **本輪性質：機械掃描回歸＋repo-integrity 守護實作＋makeMultisvr 殘餘分支補覆蓋（使用者三十九度指示同題盤點）。新增 2 個守護測試（Phase 192/193）；0
  src 變更**——伺服器側可實施之修復面已達本環境可達上限。
- **① 機械掃描回歸 0 命中**：544 個匯出函式/常數/類別跨 src＋tests 引用計數 → **0 真死匯出**；空 catch **4** 處全數刻意（有註解）；`console.*`
  僅 index/tools/logger＋3 處刻意 fallback；機密樣式 tracked 檔 **0 真憑證**（文件自指陳述與測試 fixture 除外）；`.env*` 僅官方範本；
  `.gitignore` 完備；compose/Dockerfile/CI 安全複核一致（非 root、read-only、cap_drop ALL、no-new-privileges）。
- **② 新增 Phase 192**（`tests/protocol_inventory.test.ts`）：repo-integrity 守護——CA.exe `5,244,882` B、
  `CA.exe.c` `796,228` 行、`//----- (addr)` marker **32,625**（皆實測斷言）；PACKET_PROTOCOL headline 數值（
  `5,244,882`/`796,228`/`32,625`/`235`/`332`/`331`/`381`/`382`）；11 個 packets/ 文件存在性；00_INDEX 覆蓋率表
  `235`/`332` 首格；schema.sql **18 表（17 領域＋schema_meta）／17 `CREATE INDEX`**；bun 1.4.5 於
  package.json／Dockerfile／ci.yml／README 四處一致。
- **③ 新增 Phase 193**（同檔）：makeMultisvr parser 錯誤分支＋ multi-group .ssd 解析迴圈（合成 `groupCount=1` 檔）——
  `makeMultisvr.ts` line 覆蓋率 **65.0%→73.7%**；`bun test` 302 pass。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports 38960–38965／metrics 38926）：smokeProbe `--json` ok:true；anon
  `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；`/health` **36 B**（
  `{status:"ok",protocolVersion:34}`）；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；DB `0600`、`integrity_check=ok`、
  `fk_check` 空、`schema_meta schema_version=3`、**runtime 19 表＝schema 18 表＋`sqlite_sequence`
  **（AUTOINCREMENT 簿記；文件「18 表」口徑仍為 schema.sql 定義值）。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **302 pass / 0 fail / 78,942 expects / 4 檔**（+2
  tests／+50 expects）；coverage（lcov 重測）**92.91% line / 96.03% function**（23,291/25,068；files=37；
  functions 1,329/1,384）；src LOC **36,806**（38 檔）／test LOC **49,072**；`git fsck --full` exit **0**；
  markdown 表格 **1,117 rows / 0 issues**；本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章；設計性決策（S→C 127 不發送、C→S 7/8/11 診斷性 no-op、C→S 137 探針、KR·CN-gated opcodes、GameGuard）
  不變——與 §I 相同。
- **⑦ CI**：run `48895987712`（commit `ac60527`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
### 第四十輪全庫複核（2026-12-11 本輪）

- **本輪性質：Login UDP 專項再三交叉盤點＋probe per-IP 追蹤表洩漏修復（使用者第四十度指示同題盤點）。新增 1 個真缺失修復（src）＋Phase 194 ×3 守護測試**。
- **① 真缺失（已修）**：Login UDP probe（`:3839`，`loginPort+1`）的 per-IP PPS 追蹤表（`ipPps`）只插入、`maxPpsPerIp <= 0`
  以外的過期條目恆留——1 秒 PPS 窗過期後 entry 仍佔位（僅當表滿 `maxUdpProbeIpTrackers`＝16,384 且需收新 IP 時「先掃過期再退首鍵」被動回收），
  `bnb_udp_probe_tracked_ips` gauge 與表本體隨不同來源 IP 單調增長，長期運作下洩漏至上限。**修復**（`server/src/net/udp.ts`）：新增
  `PROBE_SWEEP_INTERVAL_MS = 15_000` 的 `unref` 週期 sweeper；`startLoginUdpProbe` 新增可選第 5 參數
  `sweepIntervalMs`（預設 `15_000`）；sweep 刪除 `windowStartMs > now` 或 `now - windowStartMs >= 1_000` 之條目並
  `noteTrackedIps()`（gauge 歸零）；`maxPpsPerIp <= 0` 或 `sweepIntervalMs` 非有限／`<= 0`（`sweepEnabled` clamp）
  時不建立 timer；sweep 內部例外隔離（`udp_probe_sweep_error`，world→`logger.warn`／else JSON `console.warn`，
  listener 永不倒下）；`close()` `clearInterval`，gauge 歸零語義不變。
- **② 新增 Phase 194 ×3**（`tests/e2e_server.test.ts`）：20ms sweep cadence 下 1s 窗過期後 gauge 1→0；
  `maxPpsPerIp = 0` 不建 timer 且 `close()` 冪等；故障注入（throwing gauge setter）下 sweeper catch 觸發
  `udp_probe_sweep_error` 且 probe 續答（listener 存活）。
- **③ 文件錨點修復**：`docs/packets/00_INDEX.md` 登入 UDP 探測之 `08 §4`→**`08 §3`**（§4 為遊戲內 P2P）；
  `docs/packets/08` §6 編號第 4 項升格為**`### 6.4`**（並補 `### 6.1`–`6.3` 標頭）——歷次引用 `08 §6.4`（#94／#97／本文件第十六、
  十九輪）現可解析；§6.4 增 probe sweeper 補記（登入 UDP 探測口徑）。
- **④ 裁定**：`decodeMtUdpFrame`／`decodeMtUdpFrames` src 零呼叫（僅測試使用）——保留（canonical decoder／Detailed
  變體交叉驗證基準）；`00_INDEX TV7` CRC8（`03 00 05 → A6`、`03 00 02 → B3`）以 `bun -e` 自 `crc.ts` 實測一致，無需修改；
  「payload < 2 B／非 `op=5` 幀靜默忽略」為設計性（CA.exe 依據：`flag 25` TW 停用探測、回應來源須精確等於 loginIp:port+1）；S→C 127 不送、
  CS 157/158、KR·CN-gated opcodes——設計性不實作，不變。
- **⑤ 實機冒煙 7/7 PASS**（全新臨時實例 ports `18730-18735`／metrics `18790`）：UDP `030002b3`；4×TCP ver=34；anon
  `/health` **36 B**；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；
  `bnb_udp_probe_tracked_ips 1`／`bnb_udp_relay_peers 0`／probe replies `1`／malformed `0`；SIGTERM 乾淨停機、
  埠全關閉、臨時 DB 已刪；DB `0600`。
- **⑥ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **305 pass / 0 fail / 78,950 expects / 4 檔**（+3 tests／+8
  expects）；coverage（lcov 重測）**92.91% line / 96.10% function**（23,311/25,089；files=37；functions
  1,331/1,385）；`net/udp.ts` **89.2% line（307/344）／90.9% function（20/22）**；src LOC **36,843**／test LOC
  **49,169**（e2e 46,613 行）；markdown 表格 **1,118 rows / 0 issues**；本地連結 **0 斷鏈**。
- **⑦ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑧ CI**：run `48902988217`（commit `f505158`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
### 第四十一輪全庫複核（2026-12-12 本輪）

- **本輪性質：全新面機械核驗「Map/Set 有界性總表」（使用者第四十一度指示同題盤點）；0 src／0 test 變更**——
  伺服器側可實施之修復面已達本環境可達上限；本輪覆核未發現可實施之真缺失。
- **① handlers 層 25 處 `new Map`／`new Set` 全為區域常數／readonly 文件化常數**：game
  4×（`activeTeams`／`aliveTeams`／
  `remainingTeams` 等區域隊伍集合）；room 9（區域；`VALID_GAME_MODES` readonly 0..16）；login 4；lobby 1；
  router 4（
  `PRE_AUTH` 26 op／`LOGIN_SERVICE` 24 op／`LOGIN_ONLY`／`SQUARE_ONLY`，皆 readonly）；square 佇列上限
  `MAX_SQUARE_BOMBS`＝256、`MAX_SQUARE_BOMBS_PER_PLAYER`＝16、`MAX_DOMINO_CHAINS`＝64、
  `MAX_DOMINO_CHAINS_PER_PLAYER`＝8、drops/packet 49、fuse 2,500ms；lobby `ROOMS_PER_PAGE`＝8／
  `USERS_PER_PAGE`＝11。**0 無界狀態**。
- **② tools 層**：`adminCli.ts` **18** 處皆靜態 flag 白名單（`BOOLEAN_FLAGS`
  ／`VALUE_FLAGS`／`COMMAND_*`）或區域
  `tiMap` cache；`makeMultisvr.ts`（`MULTISVR_FLAGS`）、`smokeProbe.ts`（`VALUE_FLAGS`）各 1。**data 層**：
  `externalConfig.ts` **13**＝`ALLOWED_*` 白名單 readonly Set＋`SERVER_KEY_TO_ENV`（實測 **34 keys ↔
  `ServerRuntimeConfigOverrides` 型別 1:1**）；`packSubformats.ts` **33** 個 Map/Set 全為解析期區域暫存；
  `packArchive.ts` 區域（`decodedMapCache`）；`catalogs.ts` 模組級 readonly 靜態圖；`channelIdentity.ts`
  區域。**db
  層**：`database.ts` 2 處區域。**0 無界狀態**。
- **③ per-session 有界性實測**：`pendingProposals` ≤2（key＝1P/2P `targetChar.id`；第三方 proposer 覆寫同
  key＋S→C
  252(15) 通知解鎖）；`pendingPkChallenges` ≤32 FIFO（`size > 32` 退最舊）；`invitedRooms` ≤32 FIFO（lobby
  cap）；
  `pendingGuildInvite` 單一可空；皆隨 disconnect／`C→S 12`／kick／password-change 清空。
- **④ world 級有界性複核全綠**：`pruneRateLimitTrackers` **15 張 tracker 全涵蓋**；`authTokens` `MAX_AUTH_TOKENS`
  hard-cap＋`activeKeys` 保護＋24h TTL；`sessionsByAuthKey` O(1)＋空桶即時回收＋惰性清理；`squareDominoes`
  `DOMINO_STALE_TTL_MS`＝30min／`DOMINO_IGNITED_TTL_MS` 雙 TTL；`squareReservedRooms` 60s orphan reap＋
  `deleteRoomIfEmpty`；`squareBombTimers`／`squareBombOwnerById` 雙表 `clearSquareBombTimers`；
  `roomsByChannel` 空內層 Map 回收（#108）；`room.bombs` ≤512／slot ≤64；`MAX_PENDING_TX_BYTES`＝4 MiB／
  `MAX_DISPATCH_QUEUE_DEPTH`＝256（`net/session.ts`）；全 10+ timer 建立點皆 `unref` 或於 `stopAll`／
  `clearAllTimers` 清理。
- **⑤ 機械核驗全綠**：`process.env` 直讀僅 `config.ts`(7)／`tools/`(3)；WorldMetrics **33** 欄無死計數器；env
  parity
  **52=52**（55−3＝52 ↔ `.env.example` 52）；live prom 恰 **43** `# TYPE`；markdown 表格（fence 排除法）
  **1,118
  rows / 0 unclosed**；本地連結（剝 code span/fence）**0 斷鏈**；`.skip`／`.only`／vacuous
  expect／`Math.random`／
  `as any`／TODO＝**0**；`tsc --noEmit` **0 錯誤**；`bun test` **305 pass / 0 fail / 78,950 expects / 4
  檔**（連續 3 次全綠，數值不變）。
- **⑥ 實機冒煙 7/7 PASS**（全新臨時實例 ports `18760-18770`／metrics `18791`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`；4×TCP ver=34；anon `/metrics` **401**；Bearer `/metrics` **200**；anon `/health` **36 B**、
  Bearer `/health` **91 B**；Bearer prom 恰 **43** `# TYPE`；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪、DB
  `0600`。（另記：未設
  token 之 localhost 實測 anon `/metrics` **200**——loopback＋無 token 為設計性開放，README env 表已載。）
- **⑦ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon
  實建、官方營運資料／
  `filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑧ CI**：run `48905402479`（commit `7c3717c`，branch `arena/4d7fcb9c-bnb-tw-34`）
  **success**（`build-and-test` 全綠）。
### 第四十二輪全庫複核（2026-12-12 本輪）

- **本輪性質：交叉驗證所有面向＋硬編碼逐一歸類（使用者第四十二度指示同題盤點）。真缺失 4 項，皆已修；機械交叉驗證全綠。**
- **① 真缺失（已修）**：A. **死狀態 `room.syncObjects`／interface `NetSyncObject`**（world.ts field＋interface＋建立點、
  handlers/game.ts・handlers/room.ts 各 1 處 `.clear()`、e2e Phase 85 3 處、server/README 1 處）——全庫零
  writer（sync objects 為 client→client P2P，UDP opcode 4；TW v34 `CNetSyncMan`（`sub_5FD97C`／`sub_5FCBA1`）
  ；伺服器僅轉售 `C→S 138 → S→C 180` lifecycle），比對 `CA.exe.c` 確認後**整體移除**。B. **`adminCli send-memo` 內文靜默截斷
  200 → 300**（`MAX_MEMO_BODY_LEN`；對齊 `C→S 300` 的 300 上限；`--force` 路徑同修）。C. **房間標題 backstop 60 → 40**（
  `world.createRoom`；handlers C→S 75／C→S 83 本就 ≤40；統一 `MAX_ROOM_TITLE_LEN = 40`）。D. **房間密碼 backstop 24
  → 16**（同上；統一 `MAX_ROOM_PASSWORD_LEN = 16`；所有入站路徑本就 ≤16，行為不變）。
- **② 硬編碼歸名（新增 `server/src/util/text.ts`）**：`MAX_CHAT_TEXT_LEN`＝200（10 處）、`MAX_MEMO_BODY_LEN`＝300（2 處）
  、`MAX_TARGET_NAME_LEN`＝32（8 處）、`TW34_NAME_MAX`＝24（8 處）、`MAX_BROADCAST_TEXT_LEN`＝240（2 處 GM `/notice`
  ／`broadcastNotice`）、`MAX_PASSWORD_LEN`＝128（login.ts function-local hoisting ＋register inline
  ×2＋change-password＋adminCli reset-password）、`MAX_ROOM_TITLE_LEN`＝40（3 處）、`MAX_ROOM_PASSWORD_LEN`
  ＝16（4 處）——約 **36 處 inline 字面值歸名**；剩餘 `slice` 字面（64/120/400/255/12/60）單一用途、有界、隨語境自明，文件化於
  EXHAUSTIVE_INVENTORY #120 row。
- **③ 機械交叉驗證（本輪新角度，全綠）**：SQL↔schema 全量比對（INSERT 18 表／UPDATE SET／SELECT 識別子；`runMigrations()` 9 欄
  `ALTER TABLE ADD COLUMN` 納入驗證集）**0 違例**（4 處 JOIN alias 假陽性 `c.nickname AS reporter_nick`／
  `a.username` 逐一人工核對無誤）；**catalogs 完整性審計**（bun 直接 import 實跑）：重複鍵（questId/map id/code/itemId）**0**、
  `SHOP_ITEM_MAP` **19/19**、starter ⊆ catalog **0 缺**、packages 0 缺/0 自參照（2）、map `min ≤ max`、quests
  12／maps 12；**Admin CLI 三重閉合**：HELP 44 ＝ `COMMAND_MAX_POSITIONAL` 43＋send-memo（variadic，刻意無上限）、逐條
  arity↔文案 OK、`COMMAND_FLAGS` 白名單與派發一致；`Math.random`／`eval`／`child_process`／硬編碼憑證＝**0**；`process.env`
  直讀僅 `config.ts`(7)／`tools/`(3)；`handleRaceCheckpoint` 未實作 checkpoint 排名裁定為**設計性**（CA.exe 無伺服器端 lap
  驗證；client counter 不採信；註解已載明）。
- **④ 實機冒煙 7/7 PASS**（全新臨時實例 ports `18780-18790`／metrics `18811`）：UDP `030002b3`；4×TCP ver=34；anon
  `/metrics` **401**、Bearer `/metrics` **200**（body 1,335 B）；prom 恰 **43** `# TYPE`；anon `/health`
  **36 B**、Bearer `/health` **91 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪、DB `0600`。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **305 pass / 0 fail / 78,949 expects / 4 檔**；
  coverage（lcov 重生）**92.91% line（23,323/25,102）／96.03% function（1,330/1,385）／files＝38**；`util/text.ts`
  100/100；src LOC **36,874**（**39** 檔）／test LOC **49,167**（e2e 46,611）；markdown 表格 **1,120 rows / 0
  unclosed**；本地連結 **0 斷鏈**。
- **⑥ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑦ CI**：run `48908860966`（commit `cc1a580`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。

### 第四十三輪全庫複核（2026-12-12 本輪）

- **本輪性質：FK-cascade 覆蓋面與 legacy reports 相容性（使用者第四十三度指示同題盤點）。真缺失 2 項，皆已修；新增永久守衛 Phase 195。**
- **① 真缺失（已修）**：A. **`guild_requests.char_id`／`coupon_redemptions.account_id` 非左端 CASCADE FK 欄無
  leftmost 索引**——`guild_requests` `PK(guild_id, char_id)`、`coupon_redemptions` `PK(code, account_id)`，
  兩表之 CASCADE FK 欄皆不在 PK 左端且無任何 `idx_*` 覆蓋，`foreign_keys=ON` 連線級強制下，`deleteAccount`（`guild_requests`
  同時 `REFERENCES guilds(id)` 與 `REFERENCES characters(id)` 兩個 CASCADE、皆非左端受 PK 覆蓋；`coupon_redemptions`
  `REFERENCES accounts(id)`，非左端受 `PK(code, account_id)` 覆蓋）之父表刪除退化為全表掃描——**`schema.sql` 新增
  `idx_guild_requests_char_id`／`idx_coupon_redemptions_account_id`（file-level `CREATE INDEX` 17→19）**。
  B. **`reports.reporter_id` 同類缺口**（無 leftmost 索引；`submitReport` per-reporter `COUNT(*)`／`lastReport`
  限流亦全掃）——但最舊支援之 legacy `reports`（Phase-0 形狀：`reporter_char_id`／`target_name`／`reason`／`created_at`）
  **無此欄**，且 `schema.sql` 先於 `runMigrations()` 欄位 migration 執行，故索引**建於 `runMigrations()`** 並以
  `hasColumn("reports","reporter_id")` 防護（fresh/current DB 每次啟動皆建；legacy 舊表正確跳過——實測 20 個 `idx_*`、無錯誤、
  `schema_version=3`）。
- **② 新增 Phase 195 永久守衛**（`tests/protocol_inventory.test.ts`）：解析全部 `CREATE TABLE IF NOT EXISTS (…)`
  body、`CREATE INDEX`、table-level `PRIMARY KEY(...)`／`UNIQUE(...)` 與 inline 單欄 `col … PRIMARY KEY`／
  `col … UNIQUE` shorthand，斷言**每個 `ON DELETE CASCADE` FK 欄皆為某 index/PK/UNIQUE 之左端**。暫刪 3 索引之負向控制 →
  Phase 192＋195 如預期紅、還原 → 全綠；非空斷言。解析器初版漏掉 inline PK shorthand（`qmark_daily.char_id`）導致假紅，修正後全綠——佐證非
  vacuous。
- **③ 連帶修正**：e2e 兩處 `idx_%` 計數斷言 **18 → 21**（fresh＝19 file-level＋2 runtime；Phase 142 in-memory DB 與
  Phase 71 fresh-migration DB，兩者 reports 皆為 fresh 形狀，21 正確）；protocol_inventory Phase 192 file-level 計數
  **17 → 19**＋註解改寫；`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` SQLite 索引口徑同步（17→19 檔案級／18→21 執行期，
  實作狀態與頂部 `#121` 段）。
- **④ 裁定（維持）**：`guilds.master_id` 無 `ON DELETE` action（`deleteAccount` 預檢保護），非 CASCADE，不適用本守衛；
  `qmark_daily.char_id` 由 inline `INTEGER PRIMARY KEY` 覆蓋（解析器已納入）。
- **⑤ 驗證**：`tsc --noEmit` **0 錯誤**；`bun test` **306 pass / 0 fail / 78,953 expects / 4 檔**（連續 3 次全綠；
  另一次全量重跑出現 1 flaky fail（重型 e2e 時序敏感，§H 已記錄同類現象）後重跑全綠）；coverage（lcov 重生）**92.91% line（23,325/25,104）
  ／96.03% function（1,330/1,385）／files＝38**；src LOC **36,880**（39 檔）／test LOC **49,229**（e2e 46,613）。
- **⑥ 實機冒煙 7/7 PASS**（全新臨時實例 ports `18900-18905`／metrics `18911`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34、anon `/metrics` **401**、Bearer `/metrics` **200**（prom 1336 B；`?format=prom`
  恰 **43** `# TYPE`）、anon `/health` **36 B**、Bearer `/health` **91 B**（含 4 欄位）；SIGTERM 乾淨停機、埠全關閉、臨時 DB
  已刪、DB `0600`；fresh DB `integrity_check=ok`、`fk_check` 空、`schema_version=3`、19 表（含 sqlite_sequence）、
  **21** `idx_*`。另實測最舊 `reports` 形狀 legacy DB → migrations 正常、`idx_reports_target_char_id` 建、
  `idx_reports_reporter_id` 正確跳過、20 `idx_*`、`schema_version=3`。
- **⑦ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon 實建、官方營運資料／
  `filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑧ CI**：run `48914221799`（commit `3efb6ff`，branch `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。

### 第四十四輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十四度指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分」）；同時補登 `7c19ee7`（Phase 196）
落地後遺留之文件數值同步。**新角度＝客戶端 CCtrlEdit/CCtrlMultiEdit 欄位寬度證據閉環＋入站封包有界性終局裁決＋SQL 全量重比對。本輪零 src／零 test
變更（純證據考古＋文件整理）。**

- **① 兩個控制項 vftable slot 全讀出（先前未解之謎已閉環）**：`CCtrlEditORG` vftable VA `0x008296DC`（RVA `0x4296DC`）
  ／
  `CCtrlMultiEditIME` VA `0x00829C58`（RVA `0x429C58`），各 8 slot 全解，皆為
  **CObject/CNamedObject/CWnd/CCtrlWnd 基底虛擬＋IME `HIMC` 存取器**（`CCtrlEditORG::sub_737C53`＝dtor／
  `CNamedObject::sub_7256D0`@007256D0／`CObject` 基底虛擬（`0x725670`，無 marker）／
  `CWnd::nullsub_14`@00732EAA／
  `CWnd::sub_733738`@00733738／`CWnd::sub_7335E7`@007335E7／`CWnd::sub_73368C`@0073368C／
  `CWnd::sub_7331BE`@007331BE／`CWnd::sub_7332B1`@007332B1／`CCtrlWnd::sub_72B378`@0072B378／
  `CCtrlWnd::sub_72B330`@0072B330／`CCtrlEditORG::sub_737C75`@00737C75＝`HIMC` getter／
  `CCtrlEditORG::sub_737CC6`@00737CC6）——**無任何 maxLen 虛擬方法**；
  客戶端字數上限僅由**提交虛擬依 `sub_46E5DC`（內層物件 vftable
  offset `204`＝`0xCC`，索引 51）做長度比較**強制（對話框專屬、無全域攔截）。
- **② 表單守衛證據窮舉（≥／≤ 成對）**：角色建立／改名系與房間資訊修改系（`CCreateDlg::sub_48A5CB`@0048A5CB、
  `CCreateDlgRenew::sub_48AAA5`@0048AAA5、`CCreateDlgNpc::sub_48E6E9`@0048E6E9、
  `CCreateLadderDlg::sub_4906AE`@004906AE、`CCreateMissionDialog::sub_49189B`@0049189B、
  `CSimpleCreateDlg::sub_496C2F`@00496C2F；`CModifyRoomInfoDlg::sub_4A0656`@004A0656＝房間標題 edit
  `this+823`＝byte 3292；`CSimpleModifyRoomInfoDlg::sub_4A1E4C`@004A1E4C）全為 **≥1 且 ≤22**（edit 文字長度，
  單位＝字元）；副欄 **≥0 且 ≤8**；NexonClub（`sub_477821`@00477821）與 CShopNexonPassCheckDlg（`sub_4A825C`
  @004A825C）**≥4 且 ≤20**（密碼類）。伺服器側為**寬鬆超集**（`TW34_NAME_MAX=24`／`MAX_PASSWORD_LEN=128`／
  `MAX_ROOM_TITLE_LEN=40`），不構成缺失，**維持**。
- **③ stack 描述子族再確認**：`CCoupleProposeDlg::sub_641358`（`CA.exe.c` 512230+，@00641358）
  `v2[61]=40`（標題/暱稱
  edit，this+184）／`v2[62]=120`（propose 訊息 edit）——
  **propose 訊息客戶端上限 ≈120，與伺服器 `handleCouplePropose`
  `slice(0, 120)` 一致**（對應關係為推論，與 `7c19ee7` 裁決法一致，非新增伺服器語義）；
  `CShopUserTitleDlg::possible_ctor_or_dtor_0`（`CA.exe.c` 152300+，@004A8B5A 起）`v14[61]=14`／
  `v14[62]=14`（子標題編輯；伺服器 `MAX_TARGET_NAME_LEN=32` 為寬鬆超集）；`CMyInfoWnd` else 分支（`CA.exe.c` 369551+，
  @0059C624 區）`v14[61]=30`／`v14[62]=90`（原始值入冊，語義未解，**不得引用**）；
  `CRegisterItemDlg::sub_5E21C4`（`CA.exe.c`
  425137，@005E21C4）緊湊 5 欄描述子（geometry 12..16、無 `[61]/[62]`，OK/Cancel/Left/Right/edit/multiline
  六控制）與
  stack 描述子族並存——**兩個控制描述子家族待分類，非阻斷、無伺服器對齊需求**；`[62]` 全域語
  義未解（`sub_46E556` 定義仍未讀），**不影響已裁決項**。
- **④ BBS／公告 client↔server 對等裁決（維持、文件化）**：客戶端 `sub_5B62E8`@005B62E8（BBS 送出，
  `CGuildBBSWnd`）body
  **≥4**（否則彈「GuildNoticeContentShort」）、`sub_5B8F9E`@005B8F9E（`CGuildNoticeDlg` 公告送出）標題 **≥1**／內
  文
  **≥1**（`this+672`／`this+680`，否則彈對應 Short 字串），兩者皆須過 curse filter `sub_64F450`（失敗→
  「CurseWarnMsg」阻擋）；
  伺服器 `handleGuildBoardAction`（C→S 338，`social.ts`）action 0 body **≥1**、action 2
  /4「標題與內文至少其一非空」、curse
  以 `world.filterChat()`（`filterstr.ssd` 遮罩；`enableChatFilter` 開啟時生效）**遮罩（mask）
  而非拒絕**——刻意設計差異（伺服器不可輕信客戶端驗證；遮罩不破壞舊客戶端；拒絕式對等會誤傷合法輸入），真上
  限（72／40／200）已於 `7c19ee7` 對齊；**最小長度不構成安全邊界**；
  **不實作拒絕式對等**。
- **⑤ 入站字串有界性終局裁決**：**222 處 `r.str()` 呼叫點全數有界**——`u16` 長度前綴 ≤65,535 B；socket RX 緩衝
  `MAX_RX_BUFFER_BYTES=262,144`（`crypto/framing.ts:34`；S→C 側 512 KiB）、C→S 逐幀 payload
  `MAX_RX_PACKET_LEN=131,070`（`framing.ts:33`）超限即 `FramingError` 斷線計 `framingErrors`（
  `framing.ts:202-206`）；`PacketReader.str()`（`codec/packet.ts:374-379`）逐段 `check()` 越界 `RangeError`→
  `malformedPackets`（連線不斷）；`enqueueDispatch` 深度 256 上限。同行無 slice／常數之上界者（lobby 15
  5／219、common
  241／286／606–607、login 478／505／512／676–681／748／788／807／856／858／1028／1048／1491、room 268／271 等）
  為**語意放行**（讀取後 trim／比對或刻意丟棄；例：`room.ts` 之 title/password 隨後皆
  `slice(0, MAX_ROOM_TITLE_LEN/MAX_ROOM_PASSWORD_LEN)`＋`world.createRoom` backstop 再夾一次），
  **非缺失、無需變更**。
- **⑥ SQL 全量重比對**：全部 src 之 `INSERT INTO`／`UPDATE` **70 條** vs `schema.sql`（已內建全部 migration 欄位，含
  reports.reporter_id）→ **0 違例**（`schema.sql` 現為權威；`runMigrations()` 僅服務 legacy 且 `hasColumn` 防
  護）；
  `idx_reports_reporter_id` runtime-only 維持（file-level 會令 legacy 建索引失敗）。
- **⑦ Phase 196（`7c19ee7`）補登**：megaphone 每行→**64**（`MAX_MEGAPHONE_LINE_LEN`，`CSpeakerDlg` a2[62]=64
  證據）／Guild BBS action 0 內文→**72**（`MAX_GUILD_BOARD_POST_LEN`，`CGuildBBSWnd` a2[61]=72）／公告 action
  2/4
  標題→**40**（`MAX_GUILD_NOTICE_TITLE_LEN`，`CGuildNoticeDlg` a2[61]=40）／內文→**200**（
  `MAX_GUILD_NOTICE_BODY_LEN`，a2[62]=200）；新增 e2e Phase 196 ×4 案例；`packets/03/04`
  已補欄位寬度與截斷口徑；**
  `MAX_CHAT_TEXT_LEN=200` 裁決維持**；`7c19ee7` commit message 內 `78,018` 為誤植（實測 **79,018**）。
- **⑧ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test`
  **307 pass / 0 fail / 79,018 expects / 4 檔**（
  `7c19ee7` 後首次全新實跑再確認）；`--coverage` lcov 重算
  **92.91% line（23,325/25,104）／96.03% function（1,330/1,385）
  ／files＝38**（與 #121 一致，src 未動）；src LOC **36,901**（39 檔；`+21`＝`util/text.ts` 裁決常數）／test LOC
  **49,303**（e2e **46,687**）。
- **⑨ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19310-19315`／metrics `19321`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34、anon `/metrics` **401**、Bearer **200**（1,335 B）、Bearer prom 恰 **43**
  `# TYPE`、anon `/health` **36 B**、Bearer `/health`（含 uptimeSec/sessions/rooms/activeMatches 4 營運欄位）；
  SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／
  `schema_version=3`／**21**
  `idx_*`。
- **⑩ 文件同步**：README／`server/README.md`（現行 307／79,018／92.91／96.03／36,901 行／test 49,303）、
  FINAL_AUDIT_REPORT／`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` 新增 #122 戳、
  `docs/EXHAUSTIVE_INVENTORY.md` #122 row／§H 測試列→**79,018**／§H 外鍵列→**307／79,018**／§I-2 e2e→
  **46,687**。
- **⑪ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／Beanfun IdP／金流、Docker daemon
  實建、官方營運資料／
  `filterstr.ssd` 簽章、GameGuard——與 §I 相同。
- **⑫ 結論**：**剩餘未知全為環境性／設計性，非缺失；本輪零 src／零 test 變更**；所有先前「未解」
  之二進位問題（vftable slot、`[61]/[62]` 描述子家族、
  入站字串有界性、SQL↔schema 全量、BBS/公告對等）皆已閉環或裁決為設計差異。**CI**：run `48922913741`（commit
  `b1245e9`，branch
  `arena/4d7fcb9c-bnb-tw-34`）**success**（`build-and-test` 全綠）。
### 第四十五輪全庫複核（2026-12-12 本輪）

**背景**：使用者第四十五度指示同題盤點。**新角度＝created_at 時間戳單位一致性（秒 vs 毫秒）＋伺服器關閉流程完整性＋「PacketWriter.str() >0x7fff
靜默空字串路徑」＋覆蓋率最低檔風險判讀＋CI/Docker 最小權限複核**。**真變更 2 檔（`packet.ts` 說明註解＋`ci.yml`
`persist-credentials:false`）；零 src 邏輯／零 test／零協定變更。**

- **① 時間戳單位一致性（0 缺陷）**：`schema.sql` 全部 `created_at`／`expires_at`／`expire_at` 皆 `INTEGER NOT NULL`（
  `expire_at` L73／`expires_at` L141/152／`idx_reports_created_at` L219），無任何 SQLite 時間預設值（`strftime`／
  `unixepoch`／`CURRENT_TIMESTAMP` **0 命中**）；src 全部 `INSERT`
  （accounts／gifts／memos／couples／guilds／guild_posts／guild_requests／market_listings／reports／basket_items）
  皆 `Date.now()` **毫秒**；清理 cutoff（`pruneOldReports`／`pruneOldReadMemos`）與 `runMaintenanceWithAffected`
  推導 `twDay` 同一毫秒基礎；`formatDateStr`／`formatDateTimeTw`（`ms + TW_TZ_OFFSET_MS`＋UTC getters → Taiwan 牆鐘
  YYYY-MM-DD[ HH:mm]）正確，memos 列表 inline（`new Date(m.created_at + TW_TZ_OFFSET_MS)`）同式；
  `countUnclaimedGifts(Date.now())` 與 `expire_at` 同單位——**全庫無秒/毫秒混用**。
- **② 伺服器關閉流程完整性（0 缺陷）**：`stopAll()`（clear `gracefulDrainTimer`／orphanReap・idle・maintenance 3
  interval／`metricsServer.stop(true)`／逐 session `close()`＋`cleanupSession()`（逐 session try/catch 隔離，
  失敗計 `stop_cleanup_error` 不中斷 teardown）／`world.clearAllTimers()`（rooms／Square bomb timers）／TCP
  listeners `stop(true)`／`loginUdp`・`udpRelay` `close()`（各自清 sweeper/cleanup timer、`ipPps.clear()`）／
  `db.close()`（PASSIVE WAL checkpoint））；`gracefulStop`（`draining=true` 新 accept 拒絕並計
  `tcpConnectionsRejected`／`broadcastNotice`／`drainMs` clamp 0–5,000 ms unref'd／無 active session 立即
  `stopAll()`）；`index.ts` 註冊 `SIGINT`／`SIGTERM`／`unhandledRejection`／`uncaughtException`；UDP probe
  sweeper 與 relay cleanup timer 皆有對應清除路徑——**全鏈無洩漏 timer**。
- **③ `PacketWriter.str()` >0x7fff 靜默空字串路徑（裁決＝刻意行為，補述文件）**：CP950 編碼超 0x7fff 位元組無法以此協定 bounded u16 長度表示
  → 刻意寫 `u16(0)` 空字串使封包結構有效（非截斷機制）；**e2e Phase 163 釘死此行為**（`custom_title = "稱".repeat(16384)`＝32,768 B
  → Square snapshot title `""`）；本輪不改行為；新增說明註解於 `str()`（連帶 `encStr()` 一行）。
- **④ 覆蓋率最低檔風險判讀（lcov 實測）**：`src/tools/adminCli.ts` **69.73% line（1,182/1,695）**（513 行未覆蓋：deep-audit
  報告格式化 L528-558／APNG·PNG 匯出路徑 L1037-1100／CLI `main()` 參數解析 L2067-2277，需 authentic assets 與程序生成，
  屬開發工具非生產執行路徑）；`makeMultisvr.ts` **73.72%（101/137）**；`smokeProbe.ts` **84.47%（310/367）**；
  `packArchive.ts` **84.80%（904/1,066）**；`server.ts` **85.66%（442/516）**（啟動失敗與 close-race catch 臂）；
  `framing.ts` **88.03%（206/234）**（kernel/OS 防禦分支）。**生產邏輯無未測缺口；CI 無覆蓋率門檻；不為數字增寫 vacuous 測試。**
- **⑤ CI/Docker 最小權限複核**：CI 已 `permissions: contents: read`、actions 全數 SHA 釘選（
  `actions/checkout@11d5960a`／`oven-sh/setup-bun@0c5077e5`）、`--frozen-lockfile`、concurrency cancel、
  `timeout-minutes: 20`；本輪新增 **`actions/checkout` `persist-credentials: false`**（本 job 不 push）。Docker：
  non-root `bun`／`read_only`／`cap_drop: ALL`／`no-new-privileges`／`pids_limit=256`／`mem_limit=512m`
  ／tmpfs `noexec,nosuid,size=16m`；`.dockerignore` 已存在且排除 `node_modules`／`dist`／`tests`／`coverage`／
  `data/*.db*`／`.env`；compose 對齊（Argon2 **19456/2** 生產基線；`.env.example` 的 4096/1 屬開發預設，
  `collectInsecureConfigWarnings` 非 loopback 部署會警告，非缺失）；env parity 實測 **52=52**（`BNB_ANIM_TICK_MS`／
  `BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS` 為模組常數非 env）；`config.example.json` 以 loader 實測
  `check-config` **Config OK**（economy/settlement/rateLimits/guild/prizePools 全綠、fxAssets **12/12**）；
  `git ls-files` 無 .env／*.db／憑證（107 追蹤檔）。
- **⑥ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **307 pass / 0 fail / 79,018 expects / 4 檔**；
  `--coverage` lcov 重算 **92.91% line（23,325/25,104）／96.03% function（1,330/1,385）／files＝38**（與 #122
  完全一致）；src LOC **36,901→36,908**（+7＝`packet.ts` 說明註解）／test LOC **49,303**（e2e **46,687**）不變。
- **⑦ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19410-19415`／metrics `19421`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34、`ssdSync=[192,2,1,51]`、anon `/metrics` **401**、Bearer **200**（1,335 B）、
  Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**、Bearer `/health` **91 B**；SIGTERM 乾淨停機、埠全關閉、臨時
  DB 已刪（另以第二實例 metrics `-1` 驗證）；fresh DB `integrity_check=ok`／`fk_check` 空／
  `schema_meta schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。
- **⑧ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑨ 結論**：剩餘未知全為環境性／設計性，非缺失；本輪 0 缺陷、2 檔衛生改進。**CI**：run `48926526179`（commit `4444301`，branch
  `arena/4d7fcb9c-bnb-tw-34`）**success**（push 後回填）。
### 第四十六輪全庫複核（2026-12-12 本輪）

**背景**：
使用者第四十六度指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的
部分」）。**新角度＝全庫時間戳/算術 `u8/u16/u32` 具位稽核＋
`buildMapDestructibleGrid` 像素分配界核查＋死狀態 `squareGlobalState` 消除＋C→S 文件↔router 機械對帳＋env
鍵消費點全量反查＋解析器／敏感面掃描**。
**真變更 2 檔 2 處（`state/world.ts` 刪除死欄位＋`handlers/square.ts` S→C 327 構造行）；零
test／零協定／零行為變更**。

- **① 1 項真缺失（已修）**：`WorldState.squareGlobalState` — 公開欄位初始 `0`、全庫零 writer（`git log -S` → 僅 `ca2ce29`
  初始重寫引入；零 test／零文件引用），使 `(world.squareGlobalState || Date.now()) >>> 0` 實際恆為 `Date.now() >>> 0`，
  屬初始重寫之**死狀態**（與 `#120` 移除之 `syncObjects` 同類）；已刪除欄位，S→C 327 改為 `p327.u32(Date.now() >>> 0)`（u32 於
  2106 包裝備註）。**行為不變**（`squareGlobalState` 恆 0 → falsy → 本就取 `Date.now()`）；無 test 依賴此欄位，`tsc`／
  `bun test` 全綠確認無回歸。
- **② 時間戳型 u-call 具位稽核（0 缺陷）**：全庫約 **1,658** 個 `.u8(/.u16(/.u32(` 呼叫（grep 行數 1,640；python
  multiline-aware **1,658** 呼叫、非字面量具位 **1,280** 處／14 檔）；時間戳相關僅 2 站（`common.ts:596` S→C 18
  `serverTimeMs` 與 `square.ts:204` S→C 327 `serverTickMs`，皆 `Date.now() >>> 0`；`.u64(` **0** 命中）；u32 至
  2106 且 `>>> 0` 截斷——**安全**。日期算式 u16 3 站（`packet.ts:255`／`login.ts:297`／`social.ts:249`
  `getUTCMonth() + 1`）安全；`market.ts:196`／`248`（`-21 & 0xffff`／`-32 & 0xffff`）為刻意無號包裝，非缺陷。
- **③ `buildMapDestructibleGrid` 像素分配界（疑慮解消）**：`parseMapHeader`（`packArchive.ts:610`）
  `width === 0 || width > 256 || height === 0 || height > 256` → **throw**；`parseMapBinary` 另有
  `pos + cellCount * 8 > plain.length` 截斷預檢（`cellCount ≤ 65,536`）——`buildMapDestructibleGrid` 三個
  `Uint8Array(width*height)` 分配 ≤ 65,536 B；**疑慮排除，非缺失**；render 路徑 `MAX_MAP_RENDER_PIXELS`（
  `packSubformats.ts:955-968`）／`MAX_SCALED_PIXELS`（L3896）預算維持不變。
- **④ `game.ts:101`／`structs.ts:423/429`／`shop.ts:1588`（0 缺陷）**：sudden-death 閾值
  `Math.max(30, timeLimitSec - 60)` → u32，`matchTimeLimitSec` 經 `parseIntEnv(…, 30, 3600)` clamp（
  `config.ts:824-831`）——30..3600，非負且 ≪ 2^32，安全；`rank` u8：呼叫點僅傳 `1|2`（`game.ts:2419`／`2473`），
  `s.rank ?? i + 1` 退化 ≤ 8，`PacketWriter.u8` 以 `& 0xff` 截斷，安全；`w.u32(it.param_a)`（basket）：唯一寫入站
  `database.ts:2896` INSERT 硬編 `param_a=1, param_b=0`、無 UPDATE 路徑、`listBasket` LIMIT 128，
  `PacketWriter.u32` `>>> 0` 截斷——**安全（非缺陷）**。
- **⑤ C→S 文件↔router 機械對帳（0 交疊 0 缺漏）**：router `case \d+:` 抽取＝**235 唯一**（單一 switch、`default` 僅
  `logger.debug("packet.unhandled")`）；`packets/03` `### ` 標題 **121**（31 一般系統 + 90 核心遊戲，含 `CS 119`
  未使用說明）＋`packets/04` `| ` 表格列 **114**＝**235 筆全覆蓋**；`routed − doc = ∅`、`doc − routed = ∅`；`CS 119`
  ＝文件「未使用」／router `case 119:` 明文 return、零副作用——一致。
- **⑥ env 鍵消費點全量反查（0 死鍵）**：`config.ts` 50 個 `BNB_*` token；其中 14 個僅見於 config.ts 屬預期（economy 欄位經
  `externalConfig.ts` 鏡像）；逐一反查消費點：`chargeUrl` 13 用／`expPerLevel` 10 用／`expRate` 5 用／`gachaCashPrice` 5
  用／`giftExpireDays` 6 用／`lucciBrickReward` 5 用／`lucciRate` 6 用／`marketListingDays` 5 用／`marketTaxBps`
  5 用／`matchTimeLimitSec` 6 用／`qmarkLucciReward` 5 用／`uncatalogedExtendDays` 5 用／
  `uncatalogedExtendPrice` 6 用／`uncatalogedSellLucci` 6 用——**0 未接線**。`squareNextDominoId`／
  `squareNextItemSeq`／`squareNextBombId` 皆 live（`square.ts:761`／`604`／`446` 自增）。
- **⑦ 解析器／敏感面掃描（0 命中）**：password|token|secret|coupon|hash|salt|credential|ssn 之 logger **0**；無 radix
  `parseInt` **0**（含多行）；裸 `isFinite(`／裸 `isNaN(` **0**；`if (false)`／死分支 **0**；鬆散 `==/!=` **0**（排除 SQL
  字串）；console.* 僅 config/udp 刻意 stderr；`.only/.skip/xtest/xit` **0**；`bun audit` **28 packages 0 漏洞**；
  可疑追蹤檔（coverage/.db/.log/.orig/.rej/.bak）**0**；`git fsck --full` exit **0**（10 個 benign dangling
  blobs，逐一檢視已裁定）。
- **⑧ DB 飽和加法（再確認正確）**：`adjustCash` L678／`adjustLucci` L790（`clampInt` ±MAX_U32 ＋ SQL
  `MIN(?, MAX(0, x + ?))` 飽和）；`characters.points` L843-858／`couples.points` L1650-1665 同式飽和。
- **⑨ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **307 pass / 0 fail / 79,018 expects / 4 檔**；
  `--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
  ／files＝38**（adminCli 69.73%／makeMultisvr 73.72%／smokeProbe 84.47% 最低檔，維持裁決）；src LOC
  **36,908→36,907**（−1＝刪除死欄位）／test LOC **49,303**（e2e **46,687**）不變。
- **⑩ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19500`-`19504`／metrics `19511`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer `/health`
  **200**（uptimeSec/sessions/rooms/activeMatches）、Bearer `?format=prom` 恰 **43** `# TYPE`、anon
  `/health` **36 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／
  `schema_meta schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。
- **⑪ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑫ 結論**：本輪 **1 項真缺失（死狀態 `squareGlobalState`）已修**；時間戳/像素/rank/param_a/ sudden-death 全數裁決為安全；C→S
  文件↔router 與 env 消費點完成首次機器閉環。**剩餘未知全為環境性／設計性，非缺失**。**CI**：run `48930868718`（commit `1bde4ce`，branch
  `arena/4d7fcb9c-bnb-tw-34`）success（push 後回填）。
### 第四十七輪全庫複核（2026-12-12 本輪；`#125`）

**背景**：使用者第四十六輪後「繼續」。**新角度＝SQL 模板插值／`PRAGMA` 界／bun:sqlite `.get()` null
語義實測／timers／EventEmitter／
`JSON.parse`／CSPRNG authKey／inventory・coupon 交易飽和／payload MAX_RX 預夾＋非字面量 S→C opcode
機器守衛（Phase 197）
**。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +59 行）；零協定／零行為變更**。

- **① SQL 0 注入面**：全庫 SQL 模板插值僅 3 站且全受控——`database.ts:332` `PRAGMA table_info(${table})`（`hasColumn()`
  內建 `^[A-Za-z_][A-Za-z0-9_]*$` 白名單，全呼叫點皆硬編碼字面量）、`adminCli.ts:1470`
  `SELECT COUNT(*) AS c FROM ${table}`（同式 identifier 白名單＋硬編碼字面量）、`database.ts:293`
  `PRAGMA busy_timeout = ${busyTimeoutMs}`（`clampInt` 夾取）——**0 注入面**。
- **② bun:sqlite `.get()` 語義實測（2026-12-12 現場驗證）**：零列回傳 `null`（非 `undefined`）；`MAX(col)` 空集回
  `{"m":null}`；全庫 **27 處** `=== null` 嚴格比較皆為自家 `| null` 型或 SQL NULL 目標——**0 null/undefined 錯配**（
  `login.ts:263` `findAccountByUsername(...) === null`／`database.ts:2559` `chunk.max_id === null`／
  `448/298/556/12` 為 session/界面設計值，皆正確）。
- **③ timers 全有界**：`server.ts` 3 個 interval（orphanReap／idle／maintenance）＋`gracefulDrainTimer` 皆
  `.unref()` 並於 `stopAll()`（L328-330）清理；`udp.ts` probe sweeper／relay cleanup timer 皆 `.unref()` 且
  `unref`+`close()` 清除；`square.ts:481` fuseTimer 於爆炸 callback 先行 `delete`＋於 `clearAllTimers()`（
  `world.ts:760-761`）統一清掉；`squareBombTimers` 有 `MAX_SQUARE_BOMBS` 上限——**無洩漏 timer**。
- **④ EventEmitter**：`packArchive.ts` 一次性 inflater/src stream（data/end/error 各一次註冊即釋放）；`index.ts` 4 個
  process handler 啟動時一次性註冊；`smokeProbe.ts` 一次性 socket——**0 監聽器累積**。
- **⑤ `JSON.parse` 2 站全 try/catch**：`externalConfig.ts:731`（轉
  `Error: Invalid JSON in external config file…`，root 白名單 `assertAllowedKeys` 隨後強制）、
  `smokeProbe.ts:299`（失敗 → `/health` 檢查回 `ok:false` 而非崩潰）。
- **⑥ authKey CSPRNG**：`allocateAuthKey()`（`world.ts:688`）`crypto.getRandomValues`、排除 0、跨 `authTokens`
  ／active sessions 唯一性檢查（64 次重試上限＋拋錯）——**無預測性 authKey**；Map lookup 比對無 timing side channel。
- **⑦ inventory／coupon 交易飽和**：`consumeInventoryQuantity`（`database.ts:1130`）transaction 內
  `row.quantity <= 0 → 0`、`Math.min(row.quantity, count)`、扣到 0 即 DELETE——**不會出現負數庫存**；coupon
  `redeemCoupon`（L1421-1474）transaction 內先查 `used_count >= max_uses`／`expires_at`／`coupon_redemptions`
  去重 → INSERT 後 `UPDATE … used_count = MIN(?, used_count + 1)` 飽和——**不會超用**；market buy 條件式 UPDATE 原子
  closure（#116 裁決維持）。
- **⑧ payload MAX_RX 預夾**：memo list（`social.ts:234`）、guild requests（`social.ts:1360`）、inventory sync（
  `login.ts:1343` `perPlayerBudget`）、Square snapshot（`square.ts:250/258/268/310`）皆先估位元組、超標即停；
  `session.send()`（`session.ts:169`）`encodeServerPacket` `catch`→靜默 drop 為最終 backstop（所有真實路徑已預夾，
  backstop 實際上不可及，net 層無 logger 依賴屬刻意解耦）。
- **⑨ 新增 Phase 197 守衛**（`tests/protocol_inventory.test.ts`，+59 行）：非字面量 S→C opcode 發射面 4 類——login
  `syncTable` union `op: 192|2|1|51`、social `handleGuildMembers` union `replyOpcode: 301|302`、square
  `sendDominoError` union `opcode: 344|345`、square `buildSquarePlayerPacket` 單點字面量 330——皆 ⊆
  packets/05..07 已文件 opcode（backtick 存在性＋1..381）；**負向控制**：`login.ts` union 注入未文件 opcode `77` → Phase
  197 **FAIL**（line 527 斷言）→ `git checkout -- login.ts` 還原 → **PASS**——非 vacuous。
- **⑩ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **308 pass / 0 fail / 79,054 expects / 4
  檔**（+1 test／+36 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）
  ／96.03% function（1,330/1,385）／files＝38**（adminCli 69.73%／makeMultisvr 73.72%／smokeProbe 84.47% 最低檔，
  維持裁決）；src LOC **36,907**／test LOC **49,303→49,362**（e2e **46,687**）。
- **⑪ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19600`-`19604`／metrics `19611`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer `/health`
  **200**（uptimeSec/sessions/rooms/activeMatches）、Bearer `?format=prom` 恰 **43** `# TYPE`、anon
  `/health` **36 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／
  `schema_meta schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。
- **⑫ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑬ 結論**：本輪 **0 真缺失（全新角度全綠）；唯一交付為 Phase 197 守衛，已以負向控制證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。**CI**：run
  `48933166512`（commit `f384c1e`，branch `arena/4d7fcb9c-bnb-tw-34`）success（push 後回填）。
### 第四十八輪全庫複核（2026-12-12 本輪；`#126`）

**背景**：使用者第四十七輪後「繼續」。**新角度＝CP950 byte-length／iconv decode 安全／metrics timing-safe 比較／`Math.random` 0
命中／45 處 `.all()` 全有界／prune* 全接線／聊天過濾逸脫／GM fresh `is_gm` 重查／ban 服務入口重查／ZIP・pack 解壓界／session dispatch
FIFO／normIp IPv4-mapped／`as any`＝0／handler 接線 184/184 機械閉環**。**真 src 變更 0；新增 1 個守衛測試（
`tests/protocol_inventory.test.ts` +28 行）；零協定／零行為變更**。

- **① CP950**：`PacketWriter.str()` 的 u16 前綴用**編碼位元組長度**（`encodeCp950(text).length`），非 UTF-16 code
  units——CJK 暱稱/公告/memo 封包結構正確；`decodeCp950`＝iconv-lite，畸形位元組→U+FFFD 不拋擲；`truncateCp950` 以 code point
  迭代不切 surrogate 對。
- **② metrics token**：SHA-256 digest＋`timingSafeEqual`（`server.ts:402-416`）——無時間側通道；匿名 `/metrics`
  **401**、Bearer **200**、prom 恰 **43** `# TYPE`（實機重驗）。
- **③ `Math.random` 0 命中**；`as any`／`: any`／`as unknown as` 全庫 **0**。
- **④ 45 處 `.all()` 全有界**（LIMIT 常數／clampInt／固定筆數）；`pruneExpiredInventoryDetailed` 的無界 DISTINCT
  為刪除前判讀且隨前次 DELETE 縮減——by design。全部 45 處逐站複核，**0 無界配置**。
- **⑤ prune* 全接線**：`pruneExpiredInventoryDetailed`／`pruneExpiredGifts`／`pruneStaleQmarkDaily` 經
  maintenance timer（`runMaintenanceWithAffected`）；`pruneOldReports`／`pruneOldReadMemos` 為 adminCli
  operator 工具（刻意設計，adminCli `prune-memos`／`prune-reports`）——**0 死枝**。
- **⑥ 聊天過濾**：`compileChatFilter` 模式全逸脫（`escapeRegExp`）＋`MAX_CHAT_FILTER_TERMS`／
  `MAX_CHAT_FILTER_TOTAL_CHARS=32 KiB` 上限——**無 ReDoS**；`[\x00-\x1f\x7f]` 剝離 **72**
  站（暱稱/guild/房間/公告/memo/profile 入庫前皆同式）——log injection 面封閉。
- **⑦ GM 指令**（`/lucci` `/cash` `/notice` `/kick` `/ban` `/unban` `/give` `/who` `/help`）：先查 `freshAcc`
  並要求 `is_gm===1`（`enableOpenGmCommands` 預設 false），否則拒絕並記 denial log；`/lucci` `/cash` 受
  `gmMaxGrantAmount` 上限——**0 提權路徑**。
- **⑧ ban 重查**：login（`database.ts:630` `verifyCredentials`）／secondary（`login.ts:771`）／channel/shop
  服務入口（`login.ts:1098`／`1527`）皆以 `ban_until > Date.now()` 拒絕＋撤銷 token——**mid-session ban 於下一次服務入口生效**。
- **⑨ ZIP/pack 解壓界**：中央目錄 ≤ 16 MiB（`MAX_ZIP_CENTRAL_DIRECTORY_BYTES`）、member 解壓／單切片／總入口皆 ≤
  `MAX_ASSET_FILE_BYTES`——先界後配，zip-bomb 面封閉。SmartStream `inflateSync(…, { maxOutputLength })`（
  `smartStream.ts:104`）——網路入站路徑同界。
- **⑩ session dispatch**：`MAX_DISPATCH_QUEUE_DEPTH=256` 超限即 `close()`；`.then(run,run)` 保 FIFO＋
  `.finally` 計數歸還＋`.catch(()=>undefined)`——**鏈永不 reject**；interval callback 全同步＋外層 try/catch（
  `maintenanceTimer`／`orphanReapTimer`／`idleTimer`）；`syncOnlineCharacterInventory`／
  `syncCharacterCustomTitle` 同步——**0 浮動 promise**。
- **⑪ normIp**：`::ffff:a.b.c.d`（dotted／hex 對形式）統一展開＋小寫＋括號剝除——rate-limit key 全路徑一致（TCP tick-to-UDP relay 綁定同源）。
- **⑫ handler 接線機械閉環**：184 個 `export (async )?function handle*`（src/handlers 除 router.ts）**全數**於
  router.ts 被呼叫——與 #46 之 docs↔router 235/235、#125 之 Phase 197 opcode 界共同構成 **C→S 三層閉環**（docs → router
  → handler）。
- **⑬ 新增 Phase 198 守衛**（`tests/protocol_inventory.test.ts`，+28 行）：匯出 `handle*` ↔ router
  呼叫完整性＋名稱唯一性斷言＋anti-vacuous >150；**負向控制**：router `social.handleGuildMembers(` 改寫 → Phase 198
  **FAIL**（3 expects）→ `git checkout -- router.ts` 還原 → **PASS**（4 expects）——非 vacuous；測試本體另含
  `handleDefinitelyNotWiredAnywhere12345` 負向樣本斷言。
- **⑭ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **309 pass / 0 fail / 79,058 expects / 4
  檔**（+1 test／+4 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03%
  function（1,330/1,385）／files＝38**（adminCli 69.73%／makeMultisvr 73.72%／smokeProbe 84.47% 最低檔，維持裁決）；src
  LOC **36,907**／test LOC **49,362→49,390**（e2e **46,687**）。
- **⑮ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19700`-`19704`／metrics `19711`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer `/health`
  **200**（uptimeSec/sessions/rooms/activeMatches）、Bearer `?format=prom` 恰 **43** `# TYPE`、anon
  `/health` **36 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／
  `schema_meta schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。
- **⑯ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑰ 結論**：本輪 **0 真缺失（全新角度全綠）；唯一交付為 Phase 198 守衛，已以負向控制證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。**CI**：run
  `48934818305`（commit `513f966`，branch `arena/4d7fcb9c-bnb-tw-34`）success（push 後回填）。
### 第四十九輪全庫複核（2026-12-12 本輪；`#127`）

**背景**：使用者第四十八輪後「繼續」。**新角度＝金流/道具原子性（gacha／market list+buy／gift send+claim／coupon redeem／trade settle
全 transaction）／gacha CSPRNG／`ORDER BY ${orderBy}` 閉環／`LIKE ?` wildcard 逸脫／logger 掃描／channel config
交叉驗證**。**真 src 變更 0；新增 1 個守衛測試（`tests/protocol_inventory.test.ts` +47 行）；零協定／零行為變更**。

- **① 金流/道具原子性（0 缺口）**：`createMarketListing`（`database.ts:2237`，transaction 內 capacity(
  `maxActiveMarketListings` clamp 1..500) → equipped/expired 拒絕 → `deleteInventoryItem` → INSERT
  listing）；`buyMarketListing`（L2484，transaction 內 CAS
  `UPDATE market_listings SET status = 1 … WHERE id = ? AND status = 0 AND expires_at > ? AND (item_expire_ms <= 0 OR item_expire_ms > ?)`
  ，changes==0→SoldOut；自購拒絕 -41；capacity 預檢 `countNewInventorySlotsNeeded`；
  `Math.floor(price * bps / 10_000)`（bps clamp 0..5000）；`adjustLucci` 飽和）——**雙花/重複售出 0**。
- **② gift 原子性**：`handleSendGift`（shop.ts:767）transaction 內
  `countUnclaimedGifts >= maxUnclaimedGiftsPerChar` → 餘額檢查 → debit（cash/lucci）→ `addGift`；`claimGift`（
  `database.ts:1315`，transaction 內 CAS
  `UPDATE gifts SET claimed = 1 … WHERE id = ? AND to_char_id = ? AND claimed = 0`，changes==0→fail）
  ——**重複領取/扣款不同步 0**。
- **③ trade settle**（`room.ts`）transaction 內 re-verify 每件報價物（`getInventoryItem`／item_id／
  `Math.max(1,row.quantity)` 相等／未裝備／未過期）→ **先刪雙方全部報價列，再堆疊發放**（delete-before-stack 防 merge 吞噬）→
  `countInventoryItems > maxCap` 即 `throw` 回滾——**item 複製/吞噬 0**。
- **④ gachapon**：`handleGachaponSpin`（shop.ts:1486）`role === "gacha_ticket"` 驗證（拒絕白嫖消耗品）→ ticket
  未裝備/未過期 → 容量預檢（ticket 消耗 1 格之 netDelta 抵消）→ 同 transaction 內 `consumeOneInventoryItem`（ticket）或
  `adjustCash`（`gachaCashPrice`）→ `addOrStackInventoryItem`——**ticket/cash 逃稅 0**。
- **⑤ gacha RNG**：`pickWeightedShopItem` 預設 `(max) => randomInt(max)`（`node:crypto` CSPRNG）；權重
  1..1,000,000、總量 ≤ 2^48−1、項目 ≤ 256、duplicate itemId/package wrapper 拒絕——**機率可預測性 0**。
- **⑥ `ORDER BY ${orderBy}`**（6 站）全部插值 `GameDatabase.marketOrderClause(sortType)`——switch
  純字面量分支＋default `"m.id DESC"`；page/size 皆 clamp（offset ≤ 5×10^8）——**SQL 注入/全表掃描放大 0**。
- **⑦ `LIKE ?` 2 站**（`searchGuilds`／`searchGuildMembers`）皆 `ESCAPE '\'`＋`escapeLike`（`%`／`_`／`\` →
  `\%`／`\_`／`\\`）——**wildcard 注入 0**。
- **⑧ logger 掃描**：全庫無任何 packet payload／password／hash／salt／token 內容入日誌；`packet.unhandled` 僅 opcode＋byte
  長度；GS denial 僅 username/nickname（稽核必要）。
- **⑨ channel config 交叉驗證**：channel id 唯一性（duplicate → throw）、`maxLevel ≥ minLevel`（
  `readInt(raw,"maxLevel", minLevel, 999, p)`）、`maxUsers` ≤ Square 槽位界、economy
  `guildMaxMemberLimit ≥ guildInitialMemberLimit`、`marketTaxBps` 0..5000、rate 0.1..100——**非法配置一律
  startup fail-fast**。
- **⑩ UDP relay 複核**：目的位址/port 只取自 peer 表（實際收到的 datagram 來源），dst 不可由封包指定；src 綁定 TCP session IP＋同 room
  雙重驗證——**SSRF/放大面 0**。
- **⑪ 新增 Phase 199 守衛**（`tests/protocol_inventory.test.ts`，+47 行）：三不變量——(a) `Math.random(` 禁入
  src（CSPRNG-only）；(b) `LIKE ?` 必帶 `ESCAPE`（同行）；(c) `ORDER BY ${…}` 僅可插值 `orderBy`，且
  `marketOrderClause` **每個 return 行**必須是純字面量（逐行全等 `^\s*return\s+"[a-zA-Z0-9_.,\s]+"\s*;?$`）；**負向控制
  ×3**：① `Math.random()` 注入 `util/net.ts` → FAIL → 還原 → PASS；② `g.name LIKE ?` 去 `ESCAPE` → FAIL → 還原
  → PASS；③ `return "m.id DESC, " + Date.now()` → FAIL → 還原 → PASS（初版以 `return\s+"([^"]+)"`
  擷取字面量時會被串接誤導為綠——已改為逐行全等匹配並再次紅→綠確認）。
- **⑫ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **310 pass / 0 fail / 79,071 expects / 4
  檔**（+1 test／+13 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）
  ／96.03% function（1,330/1,385）／files＝38**（連續兩次實跑一致；一次 23,329/1,331 為 coverage 排程瞬間值，不採計）；src LOC
  **36,907**／test LOC **49,390→49,437**（e2e **46,687**）。
- **⑬ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19800`-`19804`／metrics `19811`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43**
  `# TYPE`、anon `/health` **36 B**、Bearer `/health`（uptimeSec/sessions/rooms/activeMatches）；SIGTERM
  乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／`fk_check` 空／`schema_version=3`（含 `equip_slot_v2=1`
  ）／**21** `idx_*`／19 表。
- **⑭ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑮ 結論**：本輪 **0 真缺失（全新角度全綠）；唯一交付為 Phase 199 守衛，已以負向控制 ×3 證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。**CI**：run
  `48936990601`（commit `1a0d264`，branch `arena/4d7fcb9c-bnb-tw-34`）success（push 後回填）。
### 第四十九輪收尾復查（2026-12-12，本輪續；`#127`）

**背景**：#127 提交（`1a0d264`）後之收尾核驗——將 `#127` 列為下一輪候選之三項（`handleMarketClaim`／weighted-
pool `rollFn`
／SmartStream inflate 上限）與 `#126` 遺留之三項未實查陳述逐一現場核對。
**0 缺失；純查證，無檔案變更（本節除外）**。

- **① `handleMarketClaim`（`market.ts:236`）＋ `claimMarketProceeds`（`database.ts:2575`）**：
  `allowWriteBurst` 節流 → transaction 內 `sumClaimableMarketLucci`（BigInt 精確、> INT64_MAX 不誤溢位）→ wallet
  headroom（`MAX_U32 − lucci`）clamp → 全額走 `status=3` 短路 UPDATE；部分抽取走有界 1,000 列游標逐筆扣，
  `row.price > need`
  時 `UPDATE … price = price - ?`（SQL 64-bit 減法，不失精度）→ `claimed === req` 全額才提交滿額路徑；
  `adjustLucci` 飽和。
  **無增發／無負數餘額／無清錯 listing**；S→C 287/281/282＋跨服務 push（僅 `claimed > 0`）——
  **與 #127 金流原子性角度一致，0 缺陷**。
- **② weighted-pool `rollFn` 邊界（`catalogs.ts:757`）**：production 呼叫點（`shop.ts:1498`／`1642`）皆傳
  `undefined` → 預設 `randomInt`（CSPRNG）；`rollFn` 為 TypeScript 函數參數，非設定／協定／環境面，僅測試注入可達；
  `raw`
  全幅夾取（非有限數→0、`Math.max(0, Math.min(total-1, trunc(raw)))`）；pool `null` → uniform fallback（
  `category ≤ 10` non-package）；`excludePackageMap` 防把 package wrapper 抽給玩家——**注入面 0**。
- **③ SmartStream inflate 上限（`smartStream.ts:104`）**：預檢 `expectedRawLen > 16 MiB` → `RangeError`；
  `inflateSync(zData, { maxOutputLength: Math.max(1, expectedRawLen) })` 將解壓輸出綁定至宣告長度；實長必等
  `expectedRawLen` 否則 throw——**解壓炸彈面 0**（`packSubformats.ts:2100` 同式 bound）。
- **④ `placeSessionIntoRoom` openSlots 前置（`room.ts:677`）**：所有呼叫點同步預檢——create/practice（全新房）、join（
  `openSlots.length < players.length` → `sendJoinFail(…, 2)`）、quick join（候選過濾 `>= players.length`）、
  return-to-room（`if (open.length >= session.players.length)`）；檢查→放置之間**無 await**，單一執行緒下
  slot 不被並發搶走；
  `assigned.length === 0` 靜默 return 在前置檢查成立時不可達，部分放置（`0 < assigned < players`）同理不可達——
  **#126 待決項，結論：
  正確**。
- **⑤ `handleRegister` TW 路徑 `containsFilteredWord`（`login.ts`）**：`dup1`（n1）／`dup2`（n2）皆含
  `world.containsFilteredWord(...)`（與 `isNicknameTaken`／account 唯一性並列檢查），且 n1/n2 皆
  `TW34_NAME_MAX`
  上限＋控制字元剝離——**過濾在位，#126 待決項閉環**。
- **⑥ `pruneOldReports`／`pruneOldReadMemos` 與 `maintenanceIntervalMs`**：`runMaintenanceWithAffected`（
  `database.ts:465`）僅呼叫 market reclaim／`pruneExpiredInventoryDetailed`／`pruneExpiredGifts`／
  `pruneStaleQmarkDaily`——**不呼叫** pruneOldReports/pruneOldReadMemos；後二者僅經 adminCli
  `prune-old-reports`
  ／`prune-old-memos` 手動指令（HELP_TEXT、`COMMAND_ARITY`（1..3650 天界）、處理器 `adminCli.ts:1998`/`2013` 實查在位）
  ——**#126 文件陳述「adminCli operator 工具（刻意）」屬實**；`maintenanceIntervalMs` 預設 **0**（
  `config.ts:1390`，
  停用時啟用期明確告警）、範圍 `0..86_400_000` clamp、timer `unref()`、callback 外層 try/catch——
  **無 surprise 背景寫入**。
- **結論**：上述六項全數實查確認，**0 缺失**；#127「0 真缺失／剩餘未知全為環境性／設計性」之陳述自此無未實查依據之部分（handleMarketClaim
  滿額路徑、rollFn 邊界、
  SmartStream 上限自此有明文實查記錄）。
### 第五十輪全庫複核（2026-12-12 本輪；`#128`）

**背景**：使用者第四十九輪收尾後再次指示同題盤點。**新角度＝解壓輸出上限（zip-bomb 面）機械閉環／argon2id 密碼雜湊全鏈／metrics HTTP 安全面／`/ban`・
`/kick` 線上 session 驅逐／framing 界／`cleanupSession` 全路徑完整性／全新面機械掃描**。**真 src 變更 0；新增 1 個守衛測試（
`tests/protocol_inventory.test.ts` +42 行）；零協定／零行為變更**。

- **① 解壓界（本輪主面，0 缺陷）**：4 個 `inflateSync` 呼叫點（`smartStream.ts:104`（
  `maxOutputLength: max(1, expectedRawLen)`）／`packSubformats.ts:2100`（`idx`，
  `maxOutputLength: maxUncompBytes`）／`packSubformats.ts:2115`（`idd`，同）／`spritePng.ts:151`（minimap，
  `maxOutputLength: maxUncompBytes`））**全部有界**；`createInflateRaw` streaming 解壓（ZIP member）僅 2 站（
  `packArchive.ts:870`／`1006`）——central directory 預檢 `uncompressedSize > MAX_ASSET_FILE_BYTES` →
  throw（L780）、slice 預檢（L830/947/962）、streaming `data` handler `chunkEnd > meta.uncompressedSize` →
  `finishErr` 中Abort（L894/1030）——**解壓炸彈／輸出放大面 0**。
- **② argon2id 全鏈**：`Bun.password.hash(password, this.hashOptions)`（`database.ts:564`）於 transaction
  **外**計算 → 事務內純 INSERT；`hashOptions` 經 `clampInt` 夾取（≥4096 KiB / ≥1 iter；低於 19456/2 觸發 production
  baseline 警告）；`verifyLogin` 對不存在帳號以 `getDummyPasswordHash()`（`bnb-tw34-dummy-timing-guard`）等量時序比對，
  封閉帳號列舉時序通道；concurrent auto-register TOCTOU 以 find-then-create 迴圈處理（L612-627）——**雜湊面 0 缺陷**。
- **③ metrics HTTP 安全面**：全回應攜帶 `cache-control: no-store`＋`x-content-type-options: nosniff`；method
  白名單（GET/HEAD，其餘 **405**＋`allow: GET, HEAD`）；路徑白名單 `/health`・`/healthz`・`/metrics`（其餘 404）；`/metrics`
  未授權 **401**＋`www-authenticate: Bearer realm="bnb-metrics"`；未認證 `/health` 僅
  `{status, protocolVersion}`（draining→**503**）；JSON 解析失敗與 snapshot 失敗皆獨立 try/catch → **500**（不洩漏內部錯誤）
  。
- **④ `/ban`・`/kick` 線上即時生效**：`disconnectAccountSessions`（`common.ts:943`）先刪除該帳號全數 `authTokens`（O(1)），
  再對 `world.sessions` 逐一比對 players——含該帳號者先 `sendSystemNotice`（若遊戲中）再 `s.close()`＋計數；ban 時效閘（`/^\d+$/`
  小時數 clamp 1..10 年；`perm`→`PERMANENT_BAN_SENTINEL_MS`）與 reason（120 字截斷、控制字元剝離）——**線上封鎖即時斷線＋token 撤銷，
  非僅下次入口生效**。
- **⑤ framing 界**：`MAX_RX_PACKET_LEN=0x1fffe`（131,070 B，17-bit；S->C Mode 3 payload 超限 throw）；
  `MAX_RX_BUFFER_BYTES=262,144`（per-socket C→S RX；超限即清空 buffer＋`FramingError` 斷線）；`encStr` length 與
  `u16` 前綴一致受 `check()` 界；lead byte／CRC-8 全驗（#125 已驗）。
- **⑥ `cleanupSession`（server.ts:641）全路徑**：`world.removeSession`（sessions.delete＋`sessionsByAuthKey`
  空桶回收）false→短路（防重複清理）→ `session.closed=true`＋`clearTxQueue()` → `abortIncomingCoupleProposals` →
  僅對「不再有活躍 gameplay session」的 charId 清理他人 `pendingGuildInvite`/`pendingProposals` →
  `pendingPkChallenges`/`invitedRooms`/`prevRoomId/Key` 歸零 → `roomId` 非 null → `leaveCurrentRoom`；
  square service → `leaveSquare`——**斷線清理全路徑無洩漏殘留狀態**。
- **⑦ 全新面機械掃描（0 命中）**：`allocUnsafe`＝0；`eval(`／`new Function(`＝0；`process.env` 直讀僅 `config.ts`(7)／
  `tools/`(3)（adminCli 之 `BNB_CONFIG_FILE` 為文件化 CLI 介面）；`Promise.all` 僅 2 元（有界）；src `Math.random`
  ＝0（Phase 199 重驗）。
- **⑧ repo 完整性**：`git fsck --full` 僅既往已裁定 benign dangling blobs；**`bun audit`** 28 packages **0 漏洞**；
  tracked 檔無機密／無 `.db`／無 `.log`；`.gitignore` 含 `coverage/`；`multisvr.local.ssd`（tracked，25 B 自指向，
  Dockerfile 註解明文）。
- **⑨ 新增 Phase 200 守衛**（`tests/protocol_inventory.test.ts`，+42 行）：三不變量——(d) 全 src 每個 `inflateSync(`
  所在語句必含 `maxOutputLength`（anti-vacuous：>0 site）；(e) `createInflateRaw(`／`createUnzip(`／
  `createGunzip(` 僅准出現於 `crypto/packArchive.ts`，且該檔必保留 `chunkEnd > meta.uncompressedSize` 中Abort＋
  `MAX_ASSET_FILE_BYTES`；**負向控制 ×2**：① `smartStream.ts` 移除 `maxOutputLength` → Phase 200 **FAIL** →
  `git checkout -- smartStream.ts` 還原 → **PASS**；② `util/text.ts` 注入真實 `createInflateRaw()` 呼叫（含
  import）→ **FAIL** → 還原 → **PASS**（初次負向控制 payload 未帶括號，guard 正確未命中而測試綠——**payload 無效＝vacuous
  control**，已改為真實呼叫並再次紅→綠確認）。
- **⑩ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **311 pass / 0 fail / 79,079 expects / 4
  檔**（+1 test／+8 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03%
  function（1,330/1,385）／files＝38**（純測試變更，DA 不變）；src LOC **36,907**／test LOC **49,437→49,479**（e2e
  **46,687**）。
- **⑪ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19900`-`19904`／metrics `19911`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43**
  `# TYPE`（1,334 B）、anon `/health` **36 B**；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪；fresh DB `integrity_check=ok`／
  `fk_check` 空／`schema_version=3`（含 `equip_slot_v2=1`）／**21** `idx_*`／19 表。
- **⑫ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑬ 結論**：本輪 **0 真缺失（全新角度全綠）；唯一交付為 Phase 200 守衛，已以負向控制 ×2 證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。**CI**：run
  `48938634399`（commit `1af27da`，branch `arena/4d7fcb9c-bnb-tw-34`）success（push 後回填）。

### 第五十一輪全庫複核（2026-12-12 本輪；`#129`）

**背景**：
使用者第五十輪收尾後再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失
未實作的部分——竭盡所能把它們全都徹底弄清楚並仔細實作完整——完畢後再確認是否真的完整且無誤無疑慮並做整理」
）。**新角度＝exp→S→C 結算鏈／settlement 全鏈／道具與過期鏈＋死碼衛士機械閉環**。
**真 src 變更 0；新增 1 個守衛測試（
`tests/protocol_inventory.test.ts` +48 行）；零協定／零行為變更**。

- **① exp→S→C 結算鏈（全有界，非缺陷）**：`applyMatchReward`（`database.ts:821`）對
  exp/lucci/points/kills/wins/losses/draws 皆 `MIN(MAX_U32, …)` 飽和；level 不降級（
  `Math.max(cur.level, computedLevel)`）；`leveledUp` 旗標回傳——**非未實作**。`addCharacterExp`（:807）同基礎。
  `settleMatch`（`game.ts:2400+`）整場於單一 `db.transaction` 結算：`isSoloSuicide` 全額歸零；`gainedExp`／
  `gainedLucci` `Math.min(0xffffffff, Math.max(0, Math.round(base × expRate/lucciRate)))`；
  `gainedPoints` 來自 settlement config；couple ring（`coupleRingThresholds`）單調 ring_level 1..6 自動升級；結算後
  `pushShopLucci` 同步；`leveledUp` 隨 **S→C 151**（`writeGameResultForMode`／`structs.ts:414-432`）攜帶（
  `w.bool(s.leveledUp ?? false)`），`totalExp`／`totalLucci` u32、`gainedLucci` u16、`guildBonus` u8
  saturate——**wire 全有界**。
- **② quest reward 路徑**：`common.ts:523` `addCharacterExp` 於同一 quest transaction 內；
  前置條件（minLevel／minWins／minMatches／prereqQuestId／requireAdvance／minStep）逐項檢查，未滿足不建立紀錄——**無 partial
  ladder**；`S→C 248` 回覆固定 `recordCnt=0`（`sub_64AEF9` 語義）。
- **③ 道具/過期鏈（全有界）**：`writeSlotAccessory`／`writeSlotAppearanceCompact`（`structs.ts:118`／`:570`）
  shorts/equips/accessories `slice(0,255)`、itemIds `slice(0,0xffff)`；`handleExtendItem`（`shop.ts:1001`
  ）transaction（`maxExpireMs = now + 36_500 * 86_400_000` oleDate ~100 年 cap、cash/lucci 雙幣別餘額 CAS
  比對＋扣款、uncataloged price 閘）；`pruneExpiredInventoryDetailed`／`pruneExpiredGifts`／
  `pruneStaleQmarkDaily` 經 `server.ts:558` maintenance timer（`runMaintenanceWithAffected`）與 adminCli
  `prune-old-reports`／`prune-old-memos` 接線；square `pruneExpiredDominoes` 於建立／噴發／離開多點回收——**無無上限過期殘留**。
- **④ bonus reward drop**：`handleBonusRewardDrop`（`game.ts:1748`）
  `cnt = min(rawCnt, floor(remaining/2))`、liveGrid 靜態遮罩越界/佔位格拒絕、全拒即 return——**有界**。
- **⑤ config 全 throw・clamp 有界（全數夾值或啟動期 fail-fast）**：`gachaCashPrice`(50, ≤`MAX_U32`)、`expPerLevel`
  (100..1e6)、`matchTimeLimitSec`(30..3600)、`marketListingDays`(1..365)、`maxInventoryItems`(2000；clamp
  1..5000)、`maxUnclaimedGiftsPerChar`(255；1..255)、`maxActiveMarketListings`(50；1..500)、
  `maxBrickRewardsPerRound`(0..512)、`maxRoomsPerChannel`、`maxMemosPerChar`(1..10000)、`maxGuildPosts`、
  `maxGuildRequestsPerGuild|PerChar`、`gmMaxGrantAmount`、`maxBasketItems`(1..128)、`hostIdleWarnMs`／
  `hostIdleTransferGraceMs`(1000..3.6e6)、`voteKickTtlMs`、`freeRescuesPerRound`（`clampOverrideInt`
  0..255）、`aiBattleReward`（itemId/quantity ≤ `MAX_U32`、days 0..36500）、`squarePkMapId`（clamp
  1..MAX_U32）。**無未校驗硬編碼**。
- **⑥ port 碰撞 loadConfig fail-fast**：`assertNoPortCollisions`（`config.ts:624-659,1342-1355`）分 TCP
  族（login/channel/shop/square＋`metricsPort>=0` 時 metricsHttp）與 UDP 族（login/relay）；`hostsOverlap`（:624）
  處理 wildcard／`0.0.0.0`／`::`／方括號剝離；port `0` ephemeral 跳過——以 `RangeError` 於 config 載入期 fail-fast（取代
  `EADDRINUSE` on bind）。
- **⑦ 全新面機械掃描（0 命中）**：`decodeURIComponent`／`.substr(`／`Date.parse`／全域 `isFinite(`／`as number`（0）／
  `allocUnsafe`（0）／`eval(`・`new Function(`（0）／`Promise.all`（僅 2 元，有界）／src `Math.random`（0）／`LIKE ?` 全
  `ESCAPE '\\'`／`ORDER BY` 字面量。`JSON.parse` 2 站全受保護（try/catch）；`JSON.stringify` 45 站（logger 內
  circular-safe replacer＋bigint→string＋Error→name/message＋控制字元剝離）。
- **⑧ 裁定（維持）**：`cp950.ts` `truncateCp950`／`hasUnencodableCp950` src 0 呼叫、僅 tests 衛士（Phase 63/67）
  ——**保留**，非缺陷；`err.message` 全出現於 packArchive/packSubformats 診斷工具鏈，未送達 client；`TODO`/`FIXME`/`HACK`
  全庫僅 1 處假陽性（`deltaToDominoDir` 逆序含 `ToDo`）——0 真 TODO；`process.exit(` 實地人工 allow-list：`src/index.ts`
  （fatal lifecycle）＋`src/tools/**`（CLI）——現由 Phase 201 機械化。
- **⑨ 新增 Phase 201 守衛**（`tests/protocol_inventory.test.ts`，+48 行）：三不變量——(f) `process.exit(` 僅
  `src/index.ts`＋`src/tools/**`（anti-vacuous >0 site 斷言）；(g) `console.(log|warn|error|info|debug)(` 僅
  allow-list（`util/logger.ts`／`index.ts`／`config.ts`／`net/udp.ts`／`tools/**`）；(h)
  `Bun.(listen|udpSocket|serve)(` 僅 `server.ts`（TCP/HTTP）＋`net/udp.ts`（UDP probe/relay）；**負向控制 ×3**：①
  `util/text.ts` 注入 `console.log("ctrl")` → Phase 201 **FAIL** → 還原 → **PASS**；② 注入 `process.exit(1);`
  → **FAIL** → 還原 → **PASS**；③ 注入真實 `Bun.serve({})`（含 `export default s;`）→ **FAIL** → 還原 → **PASS**。
- **⑩ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **312 pass / 0 fail / 79,094 expects / 4
  檔**（+1 test／+15 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.92% line（23,329/25,107）
  ／96.10% function（1,331/1,385）／files＝38**（純測試變更，DA 不變）；src LOC **36,907**／test LOC
  **49,479→49,527**（e2e **46,687**）。
- **⑪ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19920`-`19925`／metrics `19931`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43**
  `# TYPE`、anon `/health` **36 B**；SIGTERM 乾淨停機（`server.stopping signal=SIGTERM`）、埠全關閉、臨時 DB `0600`
  已刪。
- **⑫ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑬ 結論**：本輪 **0 真缺失（全新角度全綠）；唯一交付為 Phase 201 守衛（非缺陷修補），已以負向控制 ×3 證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。
  **CI**：run `48941017973`（commit `db49bc8`，branch `arena/4d7fcb9c-bnb-tw-34`）success。

### 第五十二輪全庫複核（2026-12-12 本輪；`#130`）

**背景**：
使用者第五十一輪收尾後再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺
失未實作的部分——竭盡所能把它們全都徹底弄清楚並仔細實作完整——完畢後再確認是否真的完整且無誤無疑慮並做整理」
）。**新角度＝env→config 載入閉環／wire 分配界／TX 回壓／`.replace`·`RegExp` 掃描＋env-key 文件閉環**。
**真 src 變更 0；新增 1
個守衛測試（`tests/protocol_inventory.test.ts` +47 行）；零協定／零行為變更**。

- **① env→config 載入閉環（0 滲透）**：`parseIntEnv`／`parseFloatEnv`（`config.ts:540`／`:556`）皆嚴格 regex（
  `STRICT_ENV_INT_RE`／`STRICT_ENV_FLOAT_RE`）＋`Number.isInteger`／`Number.isFinite`＋界外 warn＋fallback（無
  NaN/Infinity 滲透；`1e999`→非 Finite→fallback）；`clampOverrideInt`（:608）`Number.isFinite`＋`Math.trunc`
  ＋夾值；`nonEmptyEnv` 僅 `trim()===""` 視為空。**全部 env 入口皆有界或 fail-fast**。
- **② externalConfig JSON loader（prototype pollution 面 0）**：`readFileCappedSync` 4 MiB cap；
  `JSON.parse` try/catch＋`isRecord`（`externalConfig.ts:375`）；**`assertAllowedKeys` 逐 section 全覆蓋**——
  `root`／`server`／`economy`／`settlement`／`rateLimits`／`channels`／`shopItem`／`mapDef`／`packageEntry`／
  `questDef`／`weightedPool` entry／`starterItem`／`welcomeCoupon`（13 站）；`__proto__`／`constructor`
  會被「Unknown key」拒絕；`readInt`／`readOptInt`／`readOptNum` 嚴格 `typeof number`＋`Number.isInteger`＋界值檢查；
  `aiBattleReward`（itemId/quantity ≤ `MAX_U32`、days 0..36500）；weightedPool（≤256 項／權重 ≤1e6／總 ≤2^48−1／重複
  itemId 拒絕）。
- **③ PacketWriter 位運算**：`u8`／`u16`／`u32`（`packet.ts:114/128/140`）`& 0xff`／`& 0xffff`／`>>> 0`——NaN→0；
  呼叫點全 clamp（`clampFiniteUInt`／DB 飽和寫入／catalog 界）——**wire 無垃圾值**。
- **④ 分配界／TX 回壓**：`new Uint8Array(` 全有界（`transformRawDecode` ← framing `MAX_RX_PACKET_LEN`／packArchive
  ← `uncompressedSize` 預檢／spritePng ← chunk 和）；**TX 回壓**：`MAX_PENDING_TX_BYTES`（4 MiB，
  `net/session.ts:49`）超限即 `close()`、`socket.write` 回 `0` → break、`drain` → `flushPending`、
  partial-write 記帳＋64 門檻 compaction、`MAX_DISPATCH_QUEUE_DEPTH`（256）超限斷線——**慢速 client 不會吃爆記憶體**。
- **⑤ `cleanupSession` 全呼叫點 try/catch**（`server.ts` framing error／overflow／close／error 四路徑皆 logger.error 續行，不殺 process）。
- **⑥ `.replace(` 掃描（0 `$` 注入）**：全庫 97 站皆 literal 替換（`""`／`"/"`／`"*"`／控制字元剝離）；**`new RegExp` 僅 1
  站**（chat filter `compileChatFilter`：512 詞／32 KiB 上限、pattern 全 escaped、單次預編譯＋`lastIndex` 重置——ReDoS 面
  0）；chat filter 由 `world.ts:494` 啟動時單次編譯。
- **⑦ modulo／型別／`Number(` 掃描**：`allocRoomObjId` 恆 ≥1、`gcdInt` `Math.abs`、sortedTicks 非負；
  `Number.parseInt` 全帶 radix＋限定 hex/regex 來源；GM `/give` qty/days `Math.min` clamp、`itemId` map-lookup
  失敗安全；`Number(lastInsertRowid)` rows < 2^53。
- **⑧ framing.ts 全讀**（本輪新全讀）：RX buffer `MAX_RX_BUFFER_BYTES`（262,144 B）超限清空＋斷線、Mode-2 `len ≥ 2`、lead
  byte 全驗、CRC-8 全驗、Mode-3 `len ≤ 131,070`（`MAX_RX_PACKET_LEN=0x1fffe`）、client mirror 2× RX cap——**0
  漏網界**。
- **⑨ tracked 檔無機密**（僅 `.env.example` 範本；107 檔）；**env-key 文件閉環**：src 55 個 `BNB_*` 逐一反查全文件化（
  `server/.env.example`／`server/README.md`／README／docs）——**0 缺漏**。
- **⑩ 新增 Phase 202 守衛**（`tests/protocol_inventory.test.ts`，+47 行）：全 src 每個 `BNB_[A-Z0-9_]+` ⊆ 全
  tracked `.md`＋`.env.example`／`config.example.json`／`docker-compose.yml`／`Dockerfile`／READMEs；
  anti-vacuous ≥50 keys／≥10 doc files；**負向控制 ×1**：注入未文件化 `BNB_PHASE202_FAKE_KNOB_SENTINEL` → **FAIL**
  → 還原 → **PASS**。
- **⑪ workspace 重建說明**：2026-12-12 07:08 環境重新 clone 後，工作樹經暫存 index 比對確認與
  `origin/arena/4d7fcb9c-bnb-tw-34`（`a70a0b0`）**逐位元組一致**；本地分支 `git reset --hard` 對齊遠端 tip（0 內容遺失）；
  `bun` 1.4.5 與 `node_modules`（iconv-lite only）重裝；全套驗證重跑。
- **⑫ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **313 pass / 0 fail / 79,097 expects / 4
  檔**（+1 test／+3 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03%
  function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC **49,527→49,574**（e2e **46,687**）。
- **⑬ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19930`-`19935`／metrics `19941`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、4×TCP ver=34（`ssdSync=[192,2,1,51]`）、anon `/metrics` **401**、Bearer prom 恰 **43**
  `# TYPE`、anon `/health` **36 B**；SIGTERM 乾淨停機（`server.stopping signal=SIGTERM`）、埠全關閉、臨時 DB `0600`
  已刪。
- **⑭ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑮ 結論**：本輪 **0 真缺失（全新角度全綠）；唯一交付為 Phase 202 守衛（非缺陷修補），已以負向控制 ×1 證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。
  **CI**：run `48946191585`（commit `b6e1556`，branch `arena/4d7fcb9c-bnb-tw-34`）success。

### 第五十三輪全庫複核（2026-12-12 本輪；`#131`）

**背景**：
使用者第五十二輪收尾後再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺
失未實作的部分並全部實作完，完畢後再確認是否真的完整且無誤無疑慮並做整理」）。
**新角度＝locale 相依 API／時間偏移字面／cp950 編碼失敗型態／SQL 起始關鍵字插值節律／BigInt 金額界**。
**真 src 變更 0；新增 1 個守衛測試（
`tests/protocol_inventory.test.ts` +36 行）；零協定／零行為變更**。

- **① 0 缺陷確認（全新角度，全綠）**。
- **② locale 相依 API 全庫 0 站**：`toLocaleLowerCase`／`toLocaleUpperCase`／`localeCompare`／
  `String.prototype.normalize` src **0** 站；`TW_TZ_OFFSET_MS = 8 * 3_600_000` 固定 +8 h（台灣無 DST，無需 tz
  database）；`toLowerCase()`／`toUpperCase()` 108 站皆 Unicode simple case mapping、與 process locale 無關（非
  `toLocale*`）；`getDay()`／`getMonth()`／`toLocaleString()` 等 locale/tz 相依 API **0** 站。
- **③ cp950 編碼失敗型態**：iconv-lite 對孤立代理（lone surrogates）、非 BMP、`U+FFFF` 一律輸出單位元組 `0x3F`（`?`）（實測 `bun -e`
  ）；`hasUnencodableCp950` 預檢、`truncateCp950` 不割半 surrogate pair、DB 端存 UTF-8／解碼失敗位元 U+FFFD——有界且可接受（#126
  已記載，本輪以實測再確認）。
- **④ SQL 起始關鍵字模板插值僅 2 站**：`PRAGMA busy_timeout = ${busyTimeoutMs}`（
  `clampOverrideInt(..., 100, 60_000)` 整數界，`config.ts` 寫入前；`database.ts:293`）與
  `PRAGMA table_info(${table})`（`hasColumn` 入口，`/^[A-Za-z_][A-Za-z0-9_]*$/`＋RangeError，
  `database.ts:330`）——其餘 SQL 皆 `?` 綁定參數或 `marketOrderClause` 靜態 switch 字面量（#127 已閉環）；機械化為 **Phase 203
  守衛**。
- **⑤ 0 命中掃描**：`as any`／`@ts-ignore`／`@ts-nocheck`／`eslint-disable`／TODO／FIXME／XXX／HACK／`eval(`／
  `new Function`／`require(`／global `isFinite(`／`isNaN(`／`parseFloat(`／`Infinity`／`NaN` 字面／無 radix
  `parseInt`／空 catch／ReDoS 巢狀量詞正則／src `Math.random`／`allocUnsafe`——全 **0**。
- **⑥ `JSON.parse` 2 站皆 try/catch**（`externalConfig.ts:731` 包裝為
  `Invalid JSON in external config file: …`；`smokeProbe.ts:299` 捕獲後回報）。`externalConfig.ts` 之
  `readFileCappedSync` 4 MiB 上限、`isRecord`＋`assertAllowedKeys` 逐 section 白名單。
- **⑦ markets 金額界全安全**：BigInt payout（`handleSellItem`：
  `BigInt(basePayout) * BigInt(effectiveQty) / BigInt(baseUnitQty)`，`rawPayoutBig > MAX_U32` →
  ResellItemFail；`ch.lucci + payout > MAX_U32` 拒絕）；市場稅 `Math.floor(l.price * clampedBps / 10_000)`
  （price ≤ 4,294,967,295、bps ≤ 5,000 ⇒ 乘積 ≤ 2.147e13 < 2^53，無精度損失）；
  `netProceeds = Math.max(0, price - tax)`；`buyMarketListing` 單 transaction＋CAS（`WHERE status = 0`）。
- **⑧ `.sort()` 無比較器全為字串陣列**（`packSubformats.ts`）——`Array.prototype.sort()` 字串 UTF-16 code unit 預設序正確；
  `BigInt(` 7 站全 `isPosInt`／MAX_U32 界。
- **⑨ `setInterval` 建立點全 `unref()`＋gracefulStop `clearInterval`**（orphanReap/idle/maintenance/probe sweep/tx sweep）。
- **⑩ `process.env` 直讀僅 tools**（`adminCli.ts` ×2 config-file 選擇、`smokeProbe.ts` ×1 env 注入）——src 路徑全經
  `loadConfig`／`parse*Env`；**tools 無 `child_process`**；tracked 檔機密掃描 **0**；`.github/workflows/ci.yml`
  未改。
- **⑪ 新增 Phase 203 守衛**（`tests/protocol_inventory.test.ts` +36 行）：以單一 regex 掃描全 src 所有 SQL 起始關鍵字（
  `PRAGMA`／`ALTER TABLE`／`CREATE [UNIQUE] INDEX`／`CREATE TABLE`／`DROP TABLE|INDEX`／
  `INSERT INTO <ident>`／`UPDATE <ident> SET`）後直到反引號前之 `${…}`——**恰 2 站命中**（`db/database.ts`）；識別子路由
  `/^[A-Za-z_][A-Za-z0-9_]*$/`＋`unsafe table identifier` 字樣存在性斷言；anti-vacuous（命中陣列長度恰 2）；內建 negative
  control（`SELECT … WHERE id = ?` 不命中）；**負向控制 ×1**：`src/util/text.ts` 注入
  `PRAGMA foreign_keys = ${flag}` → Phase 203 **FAIL** → 還原（`git diff` 僅預期 1 檔）→ **PASS**。
- **⑫ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **314 pass / 0 fail / 79,105 expects / 4
  檔**（＋1 test／＋8 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）／96.03%
  function（1,330/1,385）／files＝38**（src 不變、DA 不變）；src LOC **36,907**（不變）／test LOC **49,574→49,610**（e2e
  **46,687**）。
- **⑬ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19940`-`19945`／metrics `19951`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、TCP login ver=34（`ssdSync=[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics`
  **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**；SIGTERM 乾淨停機（父進程 `bun run` 退出後對子進程
  `bun run src/index.ts` 補送 SIGTERM——同 #130 教訓）、埠全關閉、臨時 DB `0600` 已刪。
- **⑭ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑮ 結論**：本輪 **0 真缺失（全新角度全綠）；唯一交付為 Phase 203 守衛（非缺陷修補），已以負向控制 ×1 證非 vacuous；剩餘未知全為環境性／設計性，非缺失**。**CI
  run `48947743510`（commit `0992f90`，branch `arena/4d7fcb9c-bnb-tw-34`）success**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #131 戳、
`docs/EXHAUSTIVE_INVENTORY.md` #131 row／line 5／§H 測試列。

### 第五十四輪全庫複核（2026-12-12 本輪；`#132`）

**背景**：
使用者第五十三輪收尾後再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺
失未實作的部分並全部實作完，完畢後再確認是否真的完整且無誤無疑慮並做整理」）。
**新角度＝位移運算／除法除數有界性／`||` 數字 fallback 誤判面／`Math.hypot`·`pow`·`**`
／晦澀語言特性（structuredClone／for...in／debugger／console.assert／throw 字面量／Object.assign）
／全域解析器紀律**。

- **① 1 項一致性偏差已修**：`src/util/net.ts:29-30` 兩處**裸 `parseInt(m[1]!, 16)`／`parseInt(m[2]!, 16)`**（
  `normIp` IPv4-mapped hex→dotted 展開）→ 改 `Number.parseInt(…, 16)`（radix 16 不變；結果相同；Phase 204 機
  械禁令排除
  bare 呼叫）——**自 #131 以來首項 src 變更；行為不變（純符號替換）**。
- **② 位移運算 165 站全安全**：`<<24`／`<<16`／`>>>16`／`>>>8` 皆 `>>> 0` guard 或最終 `>>> 0` 歸位（
  `config.ts:502`
  `ipToHostU32`／`crc.ts:10` CRC-32 表／`packSubformats.ts:2569` OGG CRC 表——中間值可負、最終 `>>> 0`）；
  `1 << col`
  ≤ 16 bits（字型 glyph u8/u16 位元圖）；`(1 << (bsByte & 0x0f))` ≤ 2^15；xorCbc/packArchive/packArchive 尾端
  `>>> (j*8)`（j≤3）。
- **③ 除法/模除法除數全有界或 prechecked 非零**（**除零 0**）：`cols` 1..256（`composeAlignedFramesToSheet`／
  `decodeSpriteV2Sheet`）／`effectiveCols ≥ 1`／`scale` 整數 1..16 且 `scale === 1` 早退／`itemAnimTicks` 整數
  1..60／`tl.periodTicks ≥ 1`／`list.length === 0` 前置跳過／`gcdInt` `return x || 1`（gcd(0,0)→1）／
  `lcmCapped`
  早退／`outA > 0` guard ×2（alpha blend）／`510 - sum`（`max ≠ min` 時 d≥1 ⇒ sum<510）／
  `spawnPoolSize = Math.max(1, …)`／`cap = 249` 常數；`allocItemBoxObjId` 恆 ≥1；`activeIdx % spawnPoolSize`
  。
- **④ `||` 後接數字字面量 12 站逐一判讀**：全為「0 非有效值 → fallback 1」刻意設計（`x || 1` gcdInt／`mapId || 1`（0 非有效地圖
  鍵）／
  `aiDifficulty || 1`／`attr1 || 1`／`rawRing || 1`／`title_style || 1`／`levelOrAction || 1`／
  `(rnd & 0x7fffffff) || 1`／`spawnPoolSize`）——**非 0 誤判缺陷**。
- **⑤ `Math.round` 11 站**：`oleDateToUnixMs` 有 `Number.isFinite(ms)` 檢查（非有限 → 0）；
  `game.ts:2193/2434/2437` 皆 `Math.max(0, …)` 或 `Math.min(0xffffffff, …)` 飽和；其餘全為非負像素/alpha 混合
  值。
- **⑥ 晦澀語言特性全 0 站**：`Math.hypot`／`Math.pow`
  ／`**`／`structuredClone`／`for...in`／`for await`／generator／
  `console.assert`／`debugger`／`Object.assign`／global `isFinite(`／`isNaN(`／`parseFloat(`／`Infinity`／
  `NaN` 字面——全 **0**。
- **⑦ logger**：text 格式 string 值與 event 名剝除 C0/DEL（`\x00-\x1f\x7f → " "`）；json 格式 NDJSON
  `JSON.stringify` 自動轉義＋迴圈引用 WeakSet 偵測＋BigInt/Error replacer＋外層 try/catch——
  **log injection／NDJSON 破列
  0**。
- **⑧ 動態鍵寫入無原型污染**：typed-array 索引；`packArchive.ts:1563/1565` `versions[vk]`／`dimensions[dk]`（
  `vk = String(number)`、`dk` 數字模板——**不可能為 `__proto__`**）；`strings[lcid]` 數字鍵。
- **⑨ JSON.stringify 呼叫點**：全有限物件（env 原始字串／number 陣列／DB 列／logger 受控）——循環引用僅 logger 內（WeakSet 防護
  ）。
- **⑩ `Bun.password`（argon2id）／`Bun.udpSocket`／`Bun.serve`／`Bun.listen`／`Bun.connect`（tools client）／
  `Bun.Socket`（型別）**：全 allow-list（Phase 201）或工具客戶端；`node:` builtins 僅 fs/path/zlib/crypto/net/
  dgram。
  **tsconfig**：`noUnusedLocals`／`noUnusedParameters`／`noUncheckedIndexedAccess` 全開。**Phase
  編號連續**（192..204 全數存在）。
- **⑪ 新增 Phase 204 守衛**（`tests/protocol_inventory.test.ts` +56 行）：12 條 banPattern（global `parseInt(`
  ／global `parseFloat(`／global `isFinite(`／global `isNaN(`／`Number.parseInt` 無 radix／`eval(`／
  `new Function(`／`structuredClone(`／`for...in`／`debugger`／`console.assert(`／throw 字面量）——src 全掃 **0
  命中**；內建 negative controls（sanctioned 形式不被誤傷）；**負向控制 ×4**：注入 `eval("1")`／`throw "boom"`／bare
  `parseInt("10")`／`Number.parseInt("10")`（無 radix）→ Phase 204 **FAIL** → 還原 → **PASS**。
- **⑫ 驗證（HEAD 全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **315 pass / 0 fail / 79,125 expects / 4
  檔**（＋1 test／＋20 expects）；`--coverage --coverage-reporter=lcov` 重生 **92.91% line（23,328/25,107）
  ／96.03% function（1,330/1,385）／files＝38**（src net.ts 僅符號替換、DA 不變）；src LOC **36,907**（不變）／test LOC
  **49,610→49,666**（e2e **46,687**）。
- **⑬ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19960`-`19965`／metrics `19971`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、TCP login ver=34（`ssdSync=[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics`
  **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **36 B**；SIGTERM 乾淨停機（對子進程
  `bun run src/index.ts` 補送 SIGTERM——同 #130/#131 教訓）、埠全關閉、臨時 DB `0600` 已刪。
- **⑭ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑮ 結論**：本輪
  **1 項一致性偏差已修（net.ts bare parseInt → Number.parseInt；radix／行為不變）＋新增 Phase 204 守衛（12
  條機械禁令，負向控制 ×4 全紅→綠）；0 真缺陷；剩餘未知全為環境性／設計性，非缺失**。**CI**（commit 7d21c9e（run 48950398291）＋
  96c198e（48950616920）＋ 814c15e（48950767396）＋ 55d66db（48951073077）＋ e706087（48951200250）＋
  a3391cb（48952426515）全 success。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #132 戳、
`docs/EXHAUSTIVE_INVENTORY.md` #132 row／line 5／§H 測試列。

### 第五十四輪收尾複核（續，2026-12-12）

**範圍**：第五十四輪盤點結束後的收尾面複核（前述「帶入待察」2 項結案＋新增 8 組專項掃描）。**0 真缺陷、0 檔案修改**。

- **① `catalogs.ts:1206` `new RegExp(escaped.join("|"), "gi")`（聊天過濾器）**：escape 採 MDN 標準字元類
  `[.*+?^${}()|[\]\\] → \\$&`——JS regex 特定字元全覆蓋（含 `-` 不需跳脫；`[` 內寫法正確）；分支全為 flat literal
  **無量詞分支**（ReDoS/回溯災難面 **0**）；前置固化：`compileChatFilter` 先把 `patterns` 去重＋**最長優先排序**＋
  `MAX_CHAT_FILTER_TERMS=512`／`MAX_CHAT_FILTER_TOTAL_CHARS=32 KiB` 雙上界裁切；`applyCompiledChatFilter`／
  `containsChatFilterMatch` 每次 `lastIndex = 0` 重置——**逃逸面／DoS 面皆結案（安全）**。
- **② `packSubformats.ts:2365` `rowBits & (1 << col)`**：
  `bitsW = bytesPerRow===1 ? 8 : Math.min(16, b.glyphHeight)` → `col < bitsW ≤ 16` →
  `1 << col ≤ 0x8000`（ROL/位元運算安全）；`rowBits` 為 u8（LSB-first）或 u16 LE（`DataView.getUint16`）；`col < 16` 時
  `1 << col` 在 32-bit signed 內無溢位。**結案（安全）**。另：legacy `CxDefault.fft` 解析器在 `parseLegacyFontFftBlocks`
  內逐塊檢查 glyphHeight `1..32`、body 不溢位 EOF——**解析期即拒絕越界，渲染路徑 `dv.getUint16` 不會越界**。
- **③ allocation 尺寸界**：wire 路徑全有界——framing `MAX_RX_PACKET_LEN=131,070`（S→C len 驗證 `len<2||len>cap` 拒絕）
  ／`MAX_RX_BUFFER_BYTES=256 KiB`（超限→緩衝清空＋`FramingError` 斷線）；C→S Mode 2 len 為 16-bit（≤65,535）＋ `len<2`
  拒絕；UDP `MAX_PROBE_DATAGRAM_BYTES`／`MAX_UDP_DATAGRAM_BYTES` ＋ MT-UDP 編碼 payload ≤254 B、解碼逐帧 CRC-8；
  `PacketReader.check(n)` underflow → `RangeError`；`PacketWriter.ensure` 倍增（`Math.max(16, cap*2)`），
  `zeros()` **0 個呼叫點**；資產載入路徑全走 `readFileCappedSync(MAX_*_BYTES)`（啟動/CLI/worker 初始化）；
  `decodeStaticFrame` 前置驗證 FX frame crop ≤ atlas（否則 RangeError）——**無配置爆炸面**。
- **④ 遞迴深度**：`walk`（package DAG 展開）有 `active` Set 環偵測＋`MAX_PACKAGE_EXPAND_DEPTH`／`maxItems` 雙上界，超限即丟
  Error；`dfsCycle`（環偵測）以 `visitState 1|2` 去重、崩潰於裝載期（operator config）；`expandBounds`／`expandAll`／
  `sampleFrameAt`／`allocRoomObjId`／`evictRoomSlot`／`decodeStaticFrame` 皆**迭代或直接呼叫，非遞迴**；
  `stringifyWithReplacer` 為 `JSON.stringify` replacer（引擎內實作、WeakSet 防循環）——**0 無界遞迴**。
- **⑤ sync I/O**：`Sync(` 呼叫全數位於啟動/資源裝載/CLI/工具（`readFileCappedSync` 啟動預讀、`adminCli`／`makeMultisvr`／
  `smokeProbe` 缺寫輸出、`database.ts` `mkdirSync`/`chmodSync` 初始化）——無 per-packet 熱路徑同步 I/O；`deflateSync`/
  `inflateSync` 帶 `maxOutputLength` 上界。
- **⑥ SQL 注入面（全量）**：`.query(` 共 **208 站**，除 2 站外全部 `?` 參數化；2 站插值皆為**識別字**且有白名單正則守衛（`hasColumn` 與
  adminCli `stats`，`^[A-Za-z_][A-Za-z0-9_]*$`，否則 throw）；`PRAGMA busy_timeout = ${busyTimeoutMs}` 之
  `busyTimeoutMs = clampInt(..., 5000, 100, 60_000)`（整數有界）——**注入面 0**。`schema.sql` 僅啟動時 `exec`（常數檔案）。
- **⑦ 死碼/未引用 export**：以 `export function/const/class/interface/type/enum`＋`export {…}` 雙規則掃 **704 個具名
  export**，跨 src＋tests 出現次數 ≤ 定義數（僅自身模組出現）者 **0**——**無未使用 export**。
- **⑧ Phase 編號連續性**：測試引用 `Phase 100..204` 全數連續（count=103；`161`/`162` 從未指派、`1..99` 為歷史階段非測試 Phase 編制）；
  `192..204` 連續；max＝**204**。
- **⑨ e2e TODO/泛化標記對照**：`TODO|FIXME|XXX|HACK` word-boundary（-i）於 src/tests **1 命中**＝
  `e2e_server.test.ts:5648` 測試 payload 字串 `"hack"`（非標記）；`test/it/describe.skip/only/todo` **0 站**；
  `.skip(` 誤配（正則 `xit\(` 命中 `Exit(`）已於複掃排除——**無暫置測試、無已知未竟標記**。
- **⑩ Bun API allow-list 面**：`Bun.password`（argon2id，6 站）／`Bun.udpSocket`（3）／`Bun.serve`（2）／
  `Bun.listen`（2）／`Bun.connect`（tools/smokeProbe.ts client，1）／`Bun.version`（2，警示日誌）／`Bun.Socket`（型別，
  session.ts）——allow-list（Phase 201）或工具路徑全覆蓋；`node:` builtins 僅 fs/path/zlib/crypto/net/dgram。
  **tsconfig**：`noUnusedLocals`／`noUnusedParameters`／`noUncheckedIndexedAccess` 全開。
- **⑪ coverage 行為**：lcov 覆蓋 **38/39** src 檔——缺檔＝`src/index.ts`（入口 side-effect，任何 import 即
  `loadConfig()`＋可能 `process.exit`；由實機冒煙驗證入口路徑，不由單元測試 import）——非缺失。
- **⑫ 結論**：收尾複核 12 組專項**全數通過、0 真缺陷、0 檔案變更**；盤點範圍內**無剩餘未知/有疑慮項**；唯一剩餘為不可驗證之環境性限制（Windows CA.exe E2E／官方
  SSO／金流／Docker daemon／GameGuard／GM `C→S 325`）。

### 第五十五輪全庫複核（2026-12-12 本輪；`#133`）

**背景**：使用者第五十四輪收尾後再次指示同題盤點。**新角度＝安全隨機/CSPRNG 面／timing side-channel／locale 相依字串 API／排序比較子正確性／空 catch
分診／async FIFO dispatch 鏈健壯性／money math 整數截斷／SQL 排序白名單／router switch 重複 case／TS 跳脫面（@ts-ignore／as
any）／Docker 加固對照／config.example.json 實測／秘密掃描／依賴面**。

- **① CSPRNG/安全隨機面**：`Math.random` **0 站**（全庫無非密碼學隨機源）；所有 RNG 皆 crypto：`crypto.getRandomValues`（
  `allocateAuthKey` 31-bit＋跨 session 唯一性檢查；`room.randSeed`）、`node:crypto randomInt`（加權轉蛋/保底池）、
  `crypto.randomUUID`（帳號 ID 路徑）、`randomBytes(4)`（房間種子）。
- **② timing side-channel**：metrics Bearer
  `timingSafeEqual(sha256(configuredToken), sha256(provided))`——先比 digest（等長）、常數時間比較、`Bearer ` 前綴 +
  非空檢查；5 處 in-game `authKey ===` 比較為**遊戲內臨時房客鍵**（CSPRNG 31-bit、與 wire 綁定顏色、非 MAC），非秘密通道比對；
  **timing-safe 面通過**。
- **③ locale 相依字串 API**：`localeCompare`／`toLocaleString`／`toLocaleDateString`／`toLocaleTimeString`／
  `toLocaleLowerCase`／`toLocaleUpperCase` **全 0 站**；`toLowerCase`/`toUpperCase`（Unicode 預設大小寫折疊）用於
  ASCII 級識別字（guild search／name 比對），語意正確。
- **④ 排序比較子**：全庫 `.sort()` comparator 逐一判讀——全數相減型（`a.start - b.start`／`a.offset - b.offset`／
  `b.length - a.length`／`a.roomId - b.roomId` 等）＋**0 布林回傳型**（經典 `(a,b) => a > b` 錯誤流派不存在）；
  無符號位元/日期比較隱患。
- **⑤ 空 catch 分診 26 站**：全數標註 best-effort／close-race／非關鍵路徑（關機、socket 關閉競態、Inventory 過期標籤、
  timebomb/voice/NPC 文字截斷 Optional 讀取、DB shutdown read-only、Fx.idx 缺失回退、adminCli 可選名稱解析、smokeProbe
  close race）——**無吞掉真 bug 的空 catch**（真例 bug 走 log/metrics 計數路徑）。
- **⑥ async FIFO dispatch 鏈**：`enqueueDispatch` 以 `dispatchChain.then(run, run)` 保持 FIFO、`.finally()`
  遞減深度＋尾端 `.catch(() => undefined)` 保證 promise 不懸空；`MAX_DISPATCH_QUEUE_DEPTH` 洪水保護直接 `session.close()`
  ；handler throw 路由至 `onError`（RangeError→malformed 僅 debug log；其餘→`handlerErrors` metrics＋error log）；
  `enqueueDispatch` 的 `onError` 本身再擲出時亦吞掉（不 poison 鏈）——**不可懸空的 pending chain 面 0**；
  `dispatchClientPacket` 僅一處註冊點（`server.ts` data 回調），無 sync/async 混用誤呼叫。
- **⑦ money math 整數截斷**：`applyMatchReward`（clampInt Math.trunc→整數→u32 飽和→transaction 內）；settlement 使用
  `Math.round(base * rate)`（0.1..100 finite 夾齊）＋`Math.min(0xffffffff)` 飽和；
  `market tax = Math.floor((price * bps) / 10_000)`（price ≤ u32、bps ≤ 5000 → 乘積 ≤ 2.1e13 ≪ 2^53，f64
  精確）；`adjustLucci` 全走 MAX_U32 夾齊＋`applyMatchReward` 內 `MIN(MAX_U32, col + ?)` SQL 飽和——**累積浮點漂移面 0**。
- **⑧ wiring 寫入器 NaN 決定**：`u8/u16/u32/u64` writers 對 NaN/Infinity 靜默截斷為 0（`v & 0xffff`）——**上游全路徑經
  clampInt（Math.trunc＋isFinite）或整数化數值**（square tick/lucci/exp 直接算式），**非缺陷、已裁定**（非零 NaN 輸入須經兩層路徑失守方會出
  wire；屬型別設計取捨——與 CA.exe wire 語意一致：wire 是位元容器非數值語意）。
- **⑨ SQL 排序白名單**：`marketOrderClause(sortType: number)` switch 固定字面值（`m.price ASC, m.id DESC`／
  `m.price DESC …`／`m.item_id ASC …`／`m.id DESC` default）——插入式 orderBy **僅白名單字面量**；`market tax`／
  `item_expire_ms`／`expires_at` 比對皆參數化；`json_each(?)` 單綁參數陣列避免 SQLITE_MAX_VARIABLE_NUMBER——**排序/插值面 0
  注入**。
- **⑩ router switch 重複 case**：`grep -oP '^\s*case \d+:'` 排序去重後**0 重複**（258 個 unique 值）；opcode 0..394 全列出，非數字 case 0 站。
- **⑪ TS 跳脫面**：`@ts-ignore`／`@ts-expect-error`／`@ts-nocheck`／`as any`／`eslint-disable` **全 0 站**；
  `innerHTML`／`dangerouslySetInnerHTML`／`child_process`／`process.on('unhandledRejection')` 全 0
  站（無需注入監聽器——懸空鏈路徑已由 ⑥ 消滅）。
- **⑫ Docker 加固對照**：Dockerfile 兩段式（deps→runtime）；runtime `ENV` 全生產安全預設（`BNB_AUTO_REGISTER=false`、
  `MIN_PASSWORD_LEN=8`、argon2id `19456/2`、`IDLE_TIMEOUT=300000`、`MAINTENANCE_INTERVAL=300000`、
  `SEED_WELCOME_COUPON=false`）；non-root `bun` user；`EXPOSE` 與 compose 對齊；HEALTHCHECK 以 `bun -e` 直接 TCP
  連 login probe＋UDP `030002b3`＋（可選）metrics `/health` 三探針；docker-compose `read_only: true`＋
  `no-new-privileges`＋`cap_drop: ALL`＋`tmpfs noexec,nosuid`＋`pids_limit=256`＋`mem_limit=512m`＋`:ro`
  資產掛載＋non-root 註記——**加固面完整**。
- **⑬ `config.example.json` 實測**：`parseExternalConfigJson(readFileSync(...))` **通過嚴格驗證**（economy 段 46
  個 key 全數通過 `assertAllowedKeys` 白名單＋型別/範圍檢查；root ALLOWED_ROOT_KEYS 全數合法）。
- **⑭ 秘密掃描／依賴面**：`git ls-files` 無 `.env`／`*.pem`／`*.key`／憑證類檔案（僅 `.env.example` 占位符；`server/.env`、
  `config.json`、`*.db` 皆 .gitignore）；唯一 production dep＝`iconv-lite@0.7.3`（固定鎖定於 bun.lock）；devDeps＝
  `@types/bun`＋`typescript 7.1.1-rc`；**無漏網相依**。
- **⑮ Bun API allow-list 面（覆核）**：`Bun.password`／`Bun.udpSocket`／`Bun.serve`／`Bun.listen`／`Bun.connect`
  （tools）／`Bun.Socket`（型別）／`Bun.version`——allow-list（Phase 201）或工具路徑全覆蓋；`node:` builtins 僅
  fs/path/zlib/crypto/net/dgram。
- **⑯ Phase 編號連續**：測試引用 `Phase 100..205` 全數連續（count=104；max＝**205**）。
- **⑰ 新增 Phase 205 守衛**（`tests/protocol_inventory.test.ts` +53 行）：14 條 banPattern（`Math.random(`／
  `createHash("md5"/"sha1")`／`localeCompare(`／`toLocaleString`／`toLocaleDateString`／
  `toLocaleTimeString`／`toLocaleLowerCase`／`toLocaleUpperCase`／`@ts-ignore`／`@ts-expect-error`／
  `@ts-nocheck`／`as any`／`eslint-disable`）——src 全掃 **0 命中**；內建 negative controls（sanctioned 形式
  `createHash("sha256")`、`crypto.getRandomValues`、`as anySafeString` 不被誤傷）；**負向控制 ×4**：注入
  `Math.random()`／`createHash("md5")`／`a.localeCompare(b)`／`@ts-ignore` → Phase 205 **FAIL** → 還原 →
  **PASS**。
- **⑱ 驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **316 pass / 0 fail / 79,164 expects / 4 檔**（＋1
  test／＋39 expects）；coverage（lcov 重生）**92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
  ／files＝38**（測試變更不影響 src DA；`src/index.ts` entry side-effect 由冒煙覆蓋）；src LOC **36,907**（不變）／test LOC
  **49,666→49,719**／e2e 46,687。
- **⑲ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19980`-`19985`／metrics `19991`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、TCP login ver=34（`ssdSync=[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics`
  **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **200（36 B）**；SIGTERM 乾淨停機＋子進程補 TERM（同
  #130/#131/#132 教訓）、埠全關閉、臨時 DB `0600` 已刪。
- **⑳ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I
  相同。
- **㉑ 結論：0 真缺陷、0 檔案變更（src 未動）；新增 Phase 205 守衛；剩餘未知全為環境性/設計性，非缺失**。**CI**
  （commit a3391cb；run 48952426515）success。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #133 戳、
`docs/EXHAUSTIVE_INVENTORY.md` #133 row／line 5／§H 測試列。

### 第五十六輪全庫複核（2026-12-12 本輪；`#134`）

**背景**：使用者第五十五輪收尾後再次指示同題盤點。**新角度＝meta 級側面：rate-limit IP tracker 表有界性／TX 回壓／setInterval 生命週期／wiring
內部錯誤外洩面／metrics 洩資訊面／normIp IPv6 zone-id／regex ReDoS 全量機械掃描／`==` 鬆散相等／router switch 重複 case／SQL
schema NOCASE／env regex 雙守衛／分頁 OFFSET 界**。

- **① rate-limit IP tracker 表全有界**：`setBoundedIpWindow` 兩段式驅逐（TTL filter → `MAX_IP_RATE_TRACKERS` 上界 →
  仍滿則強制淘汰最老）；`isLoginRateLimited` 空窗自動 `.delete(ip)`——**多 IP 洪泛記憶體增長面 0**。
- **② TX 回壓有界**：`MAX_PENDING_TX_BYTES`＝4 MiB；`enqueueTx` 超限即 `session.close()`——client 不 drain 即斷線，**不可無界緩衝**。
- **③ setInterval 生命週期**：udp sweep／orphan-reap／idle／maintenance 四個 interval 全 `unref()`＋gracefulStop
  路徑全 `clearInterval`；每個 callback 皆 try/catch（失敗記 `*.failed`／`warn` log，不影響後續 tick）——**定時器漏洞／卡死面 0**。
- **④ wiring 無內部錯誤外洩**：`w.str(err…)`／`sendSystemNotice(err.message)`／`Notice(err)` 全庫 **0
  站**——內部路徑／表名／stack 不進 S→C payload。
- **⑤ metrics 洩資訊面**：全部計數器/gauge；`bnb_auth_tokens`＝活躍 token 數（**非 token 值**）；無
  path／file／secret／password 類 label；空 token＝刻意「無驗證」（loopback 預設＋
  `!isLoopbackHost(metricsHost) && !metricsToken` operator 啟動警告——**非 fail-open，operator-visible**）。
- **⑥ `normIp` IPv6 zone-id**：不剝除 `%zone`——kernel 端隨介面一致指派、TCP↔UDP 同 zone 即一致；最壞 fail-closed（丟包）非
  fail-open；裁定不修（無安全增益；避免誤傷 link-local 比對）。
- **⑦ regex ReDoS 全量掃描**：機械掃描 **1,234 支** regex literal（含註解/字串外註釋噪音過濾），**巢狀量詞／交替下量詞 0 命中**。
- **⑧ `==`/`!=` 鬆散相等**：排除 `== null` idiom 後**全庫 0 處真比較**（全為 SQL 字串、二進位證據註解、base64 常值）。
- **⑨ router switch 重複 case**：`grep -oP '^\s*case \d+:'` 排序去重——**235 unique case（max=394），0 重複**；
  switch 結構 `default:` 註記（unhandled→debug log `packet.unhandled`＋`return`）閉合。
- **⑩ SQL schema**：`UNIQUE COLLATE NOCASE`（username／nickname／guild name——**大小寫變體重複面 0**）；FK
  `ON DELETE CASCADE`（`PRAGMA foreign_keys = ON`）；**21 索引**（`inventory(char_id)`／`(char_id,item_id)`／
  `(expire_ms)`、market `(status, expires_at)`／`(seller_id,status)`／`(status,item_id,price)`、`gifts`／
  `memos`／`guild_posts`／`reports` 全熱路徑）。`UNIQUE(account_id, slot_index)`。
- **⑪ env regex 雙守衛**：`STRICT_ENV_INT_RE = /^[+-]?\d+$/`、
  `STRICT_ENV_FLOAT_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/`——hex/NaN/Infinity/千分位皆無法通過；
  `1e999`→`Infinity` 被 `Number.isFinite` 再攔；範圍外→fallback＋`warnConfig`——**無靜默夾齊**。
- **⑫ 分頁 OFFSET 界**：page ≤ 10⁶ × size ≤ 500 → max OFFSET 5×10⁸；icount/unsafe OFFSET 面 0。
- **⑬ 新增 Phase 206 守衛**（`tests/protocol_inventory.test.ts` +38 行）：router dispatcher 完整性——
  `src/handlers/router.ts` 全 `case N:` **無重複標籤且 ≤ 394**；純謂詞 `extractCases`／`duplicates`
  ＋內聯反向控制（duplicate→`[7]`、max→394）；**檔案級注入負向控制**：向 router.ts 追加重複 `case 13:` probe → Phase 206
  **FAIL** → 還原 → **PASS**；`git diff --stat` 還原後僅測試檔（+38）。
- **⑭ 驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **317 pass / 0 fail / 79,172 expects / 4 檔**（＋1
  test／＋8 expects）；coverage（lcov 重生）**92.91% line（23,328/25,107）／96.03% function（1,330/1,385）
  ／files＝38**；src LOC **36,907**（不變）／test LOC **49,719→49,757**（e2e **46,687**）。
- **⑮ 實機冒煙 7/7 PASS**（全新臨時實例 ports `19990`-`19995`／metrics `20000`，`BNB_METRICS_TOKEN` 配置下）：UDP
  `030002b3`、TCP login ver=34（`ssdSync=[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics`
  **401**、Bearer prom 恰 **43** `# TYPE`、anon `/health` **200（36 B）**；SIGTERM 乾淨停機＋子進程補 TERM、埠全關閉、臨時 DB
  `0600` 已刪。
- **⑯ 未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe 端對端、官方 SSO／金流、Docker daemon 實建——與 §I 相同。
- **⑰ 結論：0 真缺陷（src 未動）；新增 Phase 206 守衛；唯一變更＝測試 1 檔（+38 行）；剩餘未知全為環境性／設計性，非缺失**。**CI**：commit `aff54ba`
  （7 files／+73−5）→ **CI run 48953783415 success**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #134 戳、
`docs/EXHAUSTIVE_INVENTORY.md` #134 row／line 5／§H 測試列／§FK 值。

### 第五十七輪再確認收尾（2026-12-12 本輪；`#135`）

**背景**：使用者再次指示同題（盤點未知／疑慮／硬編碼／缺失未實作）。**新角度＝再確認收尾（meta 級交叉核對）**——
逐項重查上輪未落結論的子系統：

- **setTimeout 全生命週期**（8 站）：`matchTimeoutTimer`／`matchReturnTimer`／`matchForceReturnTimer`／
  `matchLoadTimer`／`fuseTimer`／`gracefulDrainTimer`／`smokeProbe`×2 —— 全部 `unref?.()`＋teardown 路徑全
  `clearTimeout`（`world.ts` room teardown＋`squareBombTimers` loop＋`stopAll()`＋`smokeProbe` `done()`）
  ＋callback 全 try/catch（失敗記 `*_failed` log，不影響後續）。**定時器漏洞／孤兒 timer／卡死面 0**。
- **sessions 上下限**：`BNB_MAX_CONNECTIONS`＝**2048**（`0..65535`；0＝disabled）＋`BNB_MAX_CONNECTIONS_PER_IP`
  ＝**64**（0..65535；0＝disabled）——socket-open 階段全量拒絕＋`tcpConnectionsRejected` metric。
  **連線洪泛記憶體面有界**。
- **`sessionsByAuthKey`**（`Map<authKey, Set<ClientSession>>`）：bucket 增刪 O(1)、`unindexSessionAuthKeys`
  空 bucket 即刪、`getActiveSessionsByAuthKey` 讀取即懶清理——**鍵洩漏面 0**。
- **authTokens 雙重有界**：`MAX_AUTH_TOKENS`＝**16,384**（>1000 時先 `pruneStaleAuthTokens` → 仍滿則強制淘汰：非活躍優先、活躍
  session 持有的 token 保留）；`AUTH_TOKEN_TTL_MS`=24h；`getValidAuthToken` 過期即刪；`allocateAuthKey`
  ＝**CSPRNG
  31-bit＋排除 0＋唯一性檢查×64 次重試**（碰撞/猜測面 0）。
- **FIFO dispatch 鏈**（`src/net/session.ts`）：`this.dispatchChain.then(run, run)`＋末端
  `.catch(()=>undefined)`——**rejection 絕不滯留鏈上**；`MAX_DISPATCH_QUEUE_DEPTH` flood 斷線；`dispatchDepth`
  歸零配對 `.finally()`。
- **process signal handlers**（`index.ts`）：SIGINT/SIGTERM → `shutdown()`（idempotent，`stopping` flag）；
  `unhandledRejection` → error log（不 exit）；`uncaughtException` → error log＋`stop()`。
  **二重註冊 0、冪等 ✓**。
- **BigInt↔JSON**：`util/logger.ts` replacer `bigint→String`＋`circular→[Circular]`＋
  `Error→{name,message}`＋雙層 try/catch fallback——**logger 不炸**；S→C payload **0** BigInt；metrics render
  為手動 prom 文本（非 JSON）。
- **per-packet `.on(`** in `handlers/`：**0 站**（listener 累積面 0）。
- **metrics HTTP 面**：GET／HEAD only（405＋`Allow` header）；`new URL` 失敗 → **400**；未知路徑 → **404**；無 Bearer
  → **401**（含 `WWW-Authenticate`）；`/health` 未授權 **僅** `status+protocolVersion`
  （uptimeSec/sessions/rooms/activeMatches 需 Bearer）；全部端點帶 `cache-control: no-store`＋
  `x-content-type-options: nosniff`。
- **`readFileCappedSync`**：stat-先-再-讀＋`Number.isSafeInteger` 檢查＋`maxBytes` RangeError——全 14
  站皆在啟動/資產路徑（**無每封包呼叫**）。
- **`PacketWriter.zeros()`**＝測試專用 wire 填零 helper（`e2e_server.test.ts` 18 站，含 `zeros(-3)`／
  `zeros(NaN)`
  負向覆蓋 `Number.isFinite` guard）——**非死碼**，結案。
- **authTokens 順手驗證**：`revokeAuthTokensForAccount`／`closeDuplicateServiceSessions` 皆先 `removeSession`
  再 `socket.end()`（teardown 順序正確，杜絕 self-closing 競態）。

**結論：0 新問題／0 src／0 test 變更**。**驗證**：本文档＋`EXHAUSTIVE_INVENTORY`#135 row＋`md` 審計 17
files／1,134＋rows／**0 broken links**；**實機冒煙 7/7 PASS**（全新臨時實例 ports `20990`-`20995`／metrics
`21000`；
token 下 anon `/metrics` **401**；anon `/health` **200**（36 B）；Bearer prom 恰 **43** `# TYPE`；SIGTERM
乾淨停機＋子進程補 TERM；埠全關、臨時 DB `0600` 已刪）。**CI**：`aff54ba` → run **48953783415 success**；
backfill
`7ccc043` → run **48954079122 success**（backfill 本身即終端態，不再回填——終止遞迴）。
**未竟項（環境限制，不宣稱完成）**：Windows 實機
CA.exe 端對端／官方 SSO／金流／Docker daemon／GameGuard／KR／CN／GM `C→S 325`。

### 第五十八輪跨服務 opcode 作用域（2026-12-12 本輪；`#136`）

**背景**：使用者再次指示同題盤點。**新角度＝cross-service opcode scope 完整性（router gate 機械閉環）**——
逐一手工核對並將結論固化為機械守衛。

- **① `isOpcodeAllowedForService` 全語義重導**（`src/handlers/router.ts:37-52`）：login 白名單（30 個 opcode、
  `continue`-式 default-deny）；`LOGIN_ONLY_OPCODES`（2/3/4/31/34/35）在任何非 login 服務**直接拒絕**；
  channel＝
  `opcode !== 37 && !SQUARE_ONLY_OPCODES`（default-allow 而排除 shop 交接 37 與方塊服務）；shop＝hq（排除
  388/389 與
  `74..199` 全部——`105/106` 除外）；square＝hq（排除 `37/388` 與 `74..199`——`76`（PK 房間）與 `105/106` 除外）。
- **② 235 unique case 逐一核對：0 dead case**（每個 switch 分支在 ≥1 socket 可達；實測腳本重導四個 Set＋case
  清單遍歷四服務）。
- **③ `LOGIN_ONLY ⊆ LOGIN_SERVICE`** ✓（login socket 自己接受這些 opcode，其餘服務全擋）。
- **④ `SQUARE_ONLY_OPCODES ∩ LOGIN_SERVICE_OPCODES ＝ ∅`** ✓（交接職權分離）。
- **⑤ PRE_AUTH_OPCODES（27 個）全有 switch
  分支**（7/11/32/33/39/45/46/264/312/358/359/363/365/378/384/385/386/387/394 皆 no-op 遙測，附 TW/KR/CN
  區域與
  HasFlag 註解、零狀態變更）。
- **⑥ LOGIN_ONLY 憑證 opcode 不可達**（channel/shop/square 皆 `return false` 早於 switch）。
- **⑦ 實作忠實度斷言（Phase 207 核心）**：router.ts **9 個 gate snippet 原站位存在**斷言——**直接注入**
  `return LOGIN_SERVICE_OPCODES.has(opcode) || SQUARE_ONLY_OPCODES.has(opcode)`（SQUARE→login 洩漏）→
  Phase 207 **FAIL** → 還原 → **PASS**。
- **⑧ 預認證安全性核對**：**C→S 37 shop 交接**＝login-issued 31-bit CSPRNG authKey＋`getValidAuthToken`（TTL
  24h）＋
  `ban_until` 重查＋duplicate-token session 清理＋**all-or-nothing**（未達門檻全拒，無半殘寫入）；
  **C→S 6 session re-auth**
  同型安全；**C→S 0/13/29/394** 安全（ping／crash-dump discard／secondary-auth（login-only pre-auth，
  channel/shop/square 皆拒））。
- **⑨ 預認證 handler 全速率限制**：`allowDupCheckForIp`／`allowRegisterForIp`／`isLoginRateLimited`／
  `recordLoginFailure`（皆 IP 滑動窗＋`setBoundedIpWindow` 有界＋`MAX_IP_RATE_TRACKERS`
  淘汰＋`authRateLimited`
  metric）——**帳號枚舉/撞庫/註冊洪水面有界**。
- **⑩ UDP relay 核對**：MSG_TRUNC 偵測＋`11..MAX_UDP_DATAGRAM_BYTES`＋MTUDP frame decode＋**雙端 authToken
  校驗**＋TCP session IP 匹配（`getActiveSessionsByAuthKey`＋`normIp`）＋**同房間約束**
  （`findRoomForSessionIp`）＋
  `peersByAuthKey` TTL sweep（`udpRelayPeerTtlMs`／`udpRelayPeerSweepIntervalMs` 外部化）——
  **中繼濫用面有界**。
- **⑪ Argon2id dummy-hash 時序均衡**（前輪已驗，re-verified）：無論帳號存在與否皆計算一次 argon2id，
  `401`/錯誤回應路徑恆定。
- **⑫ 結論：router pre-auth／跨服務作用域面 0 缺陷；src 零變更**；**新增 Phase 207 守衛**（
  `tests/protocol_inventory.test.ts`
  +103 行：re-derived closure（dead-case／LOGIN_ONLY／SQUARE_ONLY／PRE_AUTH）＋fidelity snippets＋16 個
  per-service 語義探針）。**318 pass / 79,284 expects / 4 檔**（＋1 test／＋112 expects）；coverage
  不變（**92.91%
  line／96.03% function／files＝38**）；src LOC **36,907**／test LOC **49,757→49,860**／e2e **46,687**。
  **實機冒煙
  7/7 PASS**（全新臨時實例 ports `21990`-`21995`／metrics `22000`；anon `/metrics` **401**；Bearer prom 恰 **43**
  `# TYPE`）。**CI**：commit `e4e7056`（7 files／+133−5）→ **CI run 48955210314 success**。**未竟項不變**：W
  indows
  CA.exe E2E／官方 SSO／金流／Docker daemon／GameGuard／KR／CN／GM——如實標註**不宣稱完成**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #136 戳、`EXHAUSTIVE_INVENTORY`
line 5／新增 #136 row／§H 測試列／§FK 值。

### 第五十九輪 SQLite／CP950 全盤（2026-12-12 本輪；`#137`）

**背景**：使用者再次指示同題盤點。**新角度＝SQLite 寫入路徑機械閉環＋CP950 全字元窮舉**。

- **① SQLite pragmas 全核對**：`busy_timeout`＝`clampInt(100..60_000)`（預設 5000，插值安全——
  非參數化但型別鎖死為整數）／
  `foreign_keys = ON`（**bun:sqlite 預設 OFF**；缺則 18 個 REFERENCES 裝飾化、`deleteAccount` 孤兒化）／
  `journal_mode = WAL`（schema.sql 首行）／`table_info(${table})` 識別子 regex＋RangeError／`wal_checkpoint`／
  `integrity_check`／`foreign_key_check` 全靜態；`checkpointWal("PASSIVE"|"TRUNCATE")` 供 adminCli 手動截斷 WAL。
- **② DB 權限**：`chmod 0600` two-pass（開啟前＋schema 套用後）涵蓋主檔＋`-wal`＋`-shm`；Windows umask
  0644／外掛檔案系統 chmod
  失敗皆 best-effort 不致崩潰。
- **③ CP950 全字元窮舉（Phase 208 守衛，新增）**：`encodeCp950`× **1,114,112 code point**：0 throw、1..2
  bytes/cp；
  **非替代 round-trip 精確**（`decodeCp950(encodeCp950(c)) === c`）；替代類（`0x3F` 且 cp≠0x3F）界定明確；
  **任意字串
  `bytes ≤ utf16Units×2`**（`u16` 長度前提）；`truncateCp950` 位元組預算＋prefix＋NaN/0 守衛；
  `hasUnencodableCp950`；
  **注入式負向控制**（強制全 `0x3F`）→ **FAIL** → 還原 → **PASS**；單一測試涵蓋 **2,241,889 個 expect**。
- **④ metrics prom cardinality**：值全為純數字模板
  插值＋**4 個靜態 `service=` label**（login/channel/shop/square）
  ——**無任何使用者控制字串、cardinality 恆定**（43 個 `# TYPE`）。
- **⑤ `busy_timeout` 雙站 clamp**（server.ts 與 adminCli.ts 皆經 `config.economy.dbBusyTimeoutMs`→`clampInt`）。
- **結論：SQLite／CP950／metrics 面 0 缺陷；src 零變更**；**新增 Phase 208 守衛**（
  `tests/crypto_codec.test.ts` +73 行）。
  **319 pass / 2,321,173 expects**（＋1 test／＋2,241,889 expects）；coverage 不變（**92.91% line／96.03%
  function／files＝38**）；src LOC **36,907**／test LOC **49,860→49,932**；e2e **46,687**；**實機冒煙 7/7
  PASS**（全新臨時實例 ports `22990`-`22995`／metrics `23000`；anon `/metrics` **401**；Bearer prom 恰 **43**
  `# TYPE`）。**CI**：commit `db020a5`（7 files／+97−6）→ **CI run 48956375491 success**。**未竟項不變**：W
  indows
  CA.exe E2E／官方 SSO／金流／Docker daemon／GameGuard／KR／CN／GM——**不宣稱完成**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #137 戳、`EXHAUSTIVE_INVENTORY`
line 5／#137 row／§H 測試列／§FK 值。

### 第六十輪 framing 分片窮舉（2026-12-12 本輪；`#138`）

**背景**：使用者再次指示同題盤點。**新角度＝TCP framing 分片完整性機械窮舉**（server C→S Mode 2／client S→C M
ode 3，`src/crypto/framing.ts`）。

- **① 實作核對**：mode 0 Connect（key 0..15 驗證、`encodeConnectFrame` lead 3+L 前綴、scSeq `>>>0` 回繞）
  ／mode 1/2/3
  general frames（兩位元組 pad 前綴／`LEN_MASK_16`/`LEN_MASK_32` XOR／CRC-8 over 解密明文 seed=seq）／
  `MAX_RX_PACKET_LEN`＝131,070／`MAX_RX_BUFFER_BYTES`＝262,144／`SetSessionKey` 不重置 seq（CA.exe 一致）／pad
  byte 接收忽略（CA.exe 未初始化記憶體對策）。
- **② 2-way split 全窮舉**（payload 2/5/64/300 B；每個 i=1..frameLen−1）：首 feed 回 0 包、次 feed 恰 1 包、
  payload 逐 byte 相同。
- **③ byte-at-a-time 餵入**：恰解碼一次且一致。
- **④ seam-split 全窮舉**（2 包拼接；每個 i=1..total−1）：跨兩 feed 恆恰 **2 包**、順序正確、逐 byte 相同（含 i=9
  正好分界：首 feed 已 flush 第 1 包）。
- **⑤ RX buffer 上限入口即拒**：fresh codec `pushClientBytes(262,145 B)` → **FramingError**（解析前拋）。
- **⑥ CRC-8 load-bearing（新增負載子測試）**：wire CRC byte 翻轉 → **FramingError**；payload 單 bit 翻轉 →
  **FramingError**。
- **⑦ lead-byte 雙射**：k=0..15 `deriveInitialKeyFromLead(computeLeadByte(102, 40, k), 102, 40) === k`。
- **⑧ garbage → FramingError**（server 與 client 兩側；永不 TypeError/RangeError/靜默接受）。
- **⑨ 注入式負向控制**：C→S CRC 檢查短路（`&& false`）→ Phase 209 **FAIL** → 還原 → **PASS**。**誠實註記**：
  payload 15-bit
  mask（`& 0x7fff`）注入在小 payload 不可觀測（bit15 恆 0）——未作負向控制、如實記錄。
- **結論：TCP framing 面 0 缺陷；src 零變更**；**新增 Phase 209 守衛**（`tests/crypto_codec.test.ts` +137 行）。
  **320
  pass / 2,322,457 expects**（＋1 test／＋1,284 expects）；coverage
  **92.95% line（23,337/25,107，＋9 行）／96.03%
  function（1,330/1,385）／files＝38**；src LOC **36,907**／test LOC **49,932→50,069**；e2e **46,687**（不變）；
  **實機冒煙 7/7 PASS**（全新臨時實例 ports `23990`-`23995`／metrics `24000`；anon `/metrics` **401**；Bearer
  prom 恰
  **43** `# TYPE`）。**CI**：commit `a10eeea`（7 files／+166−6）→ **CI run 48957552408 success**。
  **未竟項不變**：
  Windows CA.exe E2E／官方 SSO／金流／Docker daemon／GameGuard／KR／CN／GM——**不宣稱完成**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #138 戳、`EXHAUSTIVE_INVENTORY`
line 5／#138 row／§H 測試列／§FK 值。
### 第六十一輪 adminCli GM console arity／flags 契約閉環（2026-12-12 本輪；`#139`）

**背景**：使用者再次指示同題盤點。**新角度＝`src/tools/adminCli.ts`（2,279 行）GM/admin console arity／flags
五層閉環機械窮舉**——HELP 文本（操作員所讀）↔ dispatch switch（實際執行）↔ `COMMAND_MAX_POSITIONAL`（arity 上限；防
`ban alice 12` 少寫 `--hours` 變永久封禁）↔ per-command `COMMAND_FLAGS` allow-list（防拼寫錯誤旗標被靜默忽略）↔ 全域
`VALUE_FLAGS`（31）／`BOOLEAN_FLAGS`（17）。

- **① 機械交叉核對（萃取自 src）**：HELP 條目 **44**＝ dispatch targets **45**（−`help`）；`COMMAND_MAX_POSITIONAL` **43
  keys** 全數對映 dispatch target（排除 `send-memo` variadic join、`help`）、**0 死鍵／0 未派發**；`COMMAND_FLAGS`
  **14** 個命令 keys 全為真命令；VALUE（31）∩BOOLEAN（17）＝**∅**；allow-list ⊆ VALUE∪BOOLEAN；每個 VALUE/BOOLEAN
  flag（唯一例外：通用 BOOLEAN `--help`）至少被一命令使用；**HELP 文件與 allow-list 精確一致**（無缺、無矛盾）。
- **② 新增 Phase 210 守衛**（`tests/admin_cli_contract.test.ts`，+185 行）：文本萃取式契約斷言（anti-vacuous：HELP
  ≥44／dispatch ≥45／`COMMAND_MAX_POSITIONAL`＝43 keys／VALUE ≥31／BOOLEAN ≥17）＋in-memory
  `GameDatabase(":memory:", { seedWelcomeCoupon: false })` 行為探針：`stats` 成功路徑；`--` 分隔後 arity 仍強制；
  `give-lucci` `12.5`／`0x10`／超大整數 → deterministic `Invalid integer`；`send-memo` 缺 body →
  `Usage: send-memo…`；`--force=yes` → `does not accept a value`。
- **③ 注入式負向控制**：`ban` allow-list 注入未文件化 `--bogusflag` → **2 個子檢核 FAIL**（「COMMAND_FLAGS keys are r
  eal
  commands; flags exist in VALUE/BOOLEAN sets; sets are disjoint」＋「HELP documentation matches the
  per-command flag allow-lists exactly」）→ 還原 → **PASS**（9 pass／484 expects）。
- **④ 誠實註記**：本輪初稿曾誤把 Mode 1（CRC-32，reserved/legacy）framing encoder 契約併入同輪新增 Phase 211（
  `tests/crypto_codec.test.ts` append）——依「一輪至多一個新角度」之紀律已**整體回退**（
  `git checkout -- server/tests/crypto_codec.test.ts`，該測試檔未受任何改動）；Mode 1 encoder 面留待下一輪。
- **結論：0 真缺陷、src 零變更**；**新增 Phase 210 守衛**（測試 1 檔，+185 行）。
  **329 pass / 2,322,941 expects**（＋1 test
  file／＋9 tests／＋484 expects）；coverage（lcov 重生）**92.96% line（23,339/25,107，＋2 行）／96.03%
  function（1,330/1,385）／files＝38**（`adminCli.ts` 1,184/1,695＝**69.85% line**，Phase 210 行為探針未觸及互動式 CLI
  主流程——維持 #123 裁決）；src LOC **36,907**／test LOC **50,069→50,254**；e2e **46,687**（不變）；
  **實機冒煙 7/7
  PASS**（全新臨時實例 ports `24990`-`24995`／metrics `25000`；anon `/metrics` **401**；Bearer prom 恰 **43**
  `# TYPE`；DB `0600`、埠全關、臨時目錄已刪）。**CI**：commit `4cbf7ec`（7 files／+207−5）→
  **CI run 48959505695
  success**。**未竟項不變**：Windows CA.exe E2E／官方 SSO／金流／Docker daemon／GameGuard／KR／CN／GM——**不宣稱完成**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #139 戳、`EXHAUSTIVE_INVENTORY`
line 5／#139 row／§H 測試列。
### 第六十二輪 Mode 1（CRC-32，reserved）framing encoder 契約閉環（2026-12-12 本輪；`#140`）

**背景**：使用者再次指示同題盤點。**新角度＝Mode 1 general frame encoder（`src/crypto/framing.ts` `encodeGeneralFrame`
mode=1；reserved/legacy，CA.exe 相容面）**——server 本身不送 Mode 1（server TX＝Mode 3；client TX＝Mode 2），encoder
保留但先前零直接驗證（Phase 211 原為 #139 初稿誤列、當時依紀律回退，本輪正式落地）。

- **① wire layout 全釘死**（7 種 payload 尺寸：**0／1／6／255／256／1024／65,535**＝u16 邊界；seq=43、
  sessionKey=9）：
  `frame.length === 8 + len`；byte 0＝`computeLeadByte(CS_LEAD_BASE, seq, sessionKey)`；byte 1＝pad byte
  原樣回填（default 0 與非零 `0xee` 皆驗）；byte 2..3＝`(len ^ LEN_MASK_16) & 0xffff` big-endian；cipher＝
  `xorCbcDecrypt` 逐 byte 還原 payload；trailing 4 B CRC-32 **big-endian**＝`crc32(seq, payload) >>> 0`。
- **② boundary**：0xffff OK；**0x10000 → RangeError**（mode 1 與 mode 2 同一 u16 邊界；encoder 先加密後檢查——
  65,536 B
  仍一次性 XOR 後才拋，成本可忽略、非缺陷）。
- **③ cross-mode consistency**（Mode 1↔Mode 2）：lead／pad／maskedLen／cipher **全同**，僅 trailer 不同（Mode
  1：4 B
  CRC-32 seed=seq；Mode 2：1 B CRC-8 seed=seq&0xff）。
- **④ load-bearing CRC-32**：`crc32(seq, payload) !== crc32(0, payload)`（非 vacuous）；單 bit payload
  翻轉可被 CRC-32 偵測。
- **⑤ 注入式負向控制**：`dv.setUint32(4 + len, crc32(seq, payload), false)` → `crc32(0, payload)`（Mode 1
  trailer seed 短路）→ Phase 211 **FAIL**（1 fail）→ 還原 → **PASS**（330 pass）。
- **結論：0 真缺陷、src 零變更**；**新增 Phase 211 守衛**（`tests/crypto_codec.test.ts` +58 net 行，檔案現 2,
  303 行）。**330
  pass / 2,323,025 expects**（＋1 test／＋84 expects）；coverage（lcov 重生）
  **93.00% line（23,350/25,107，＋11 行）
  ／96.03% function（1,330/1,385）／files＝38**（`framing.ts` **226/234＝96.58% line**）；src LOC
  **36,907**／test LOC **50,254→50,312**；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（全新臨時實例 ports
  `25990`-
  `25995`／metrics `26000`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`、埠全關、
  臨時目錄已刪）。
  **CI**：commit `5c2ea53`（7 files／+82−6）→ **CI run 48961098669 success**。**未竟項不變**：Windows CA.exe
  E2E／官方 SSO／金流／Docker daemon／GameGuard／KR／CN／GM——**不宣稱完成**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #140 戳、`EXHAUSTIVE_INVENTORY`
line 5／#140 row／§H 測試列。
### 第六十三輪 Mode 0 Connect frame 契約閉環（2026-12-12 本輪；`#141`）

**背景**：使用者再次指示同題盤點。**新角度＝Mode 0 Connect frame（`encodeConnectFrame`／`tryDecodeConnectFrame`，handshake
首封包）逐 byte 契約機械窮舉**——完成 framing 家族全模式釘死（Mode 0 #141／Mode 1 #140／Mode 2/3 RX #138）。Wire format（
**無
length mask，RAW u16 big-endian**，與 Mode 1/2 對照）：`[lead, lenHi, lenLo, ...payload]`，scSeq≠0 時**首
payload byte 經 `sboxEnc(initKey, ·)`**。

- **① encoder 輸入驗證**：initKey −1／16／1.5／NaN → `RangeError`；payload 0／0x10000 → `RangeError`；
  1／0xffff
  OK（frame 4 B／65,538 B）。
- **② wire layout**（payload {1,5,300 B} × key {0,7,15} @ scSeq=40）：`frame.length === 3+len`；byte 0＝
  `computeLeadByte(SC_LEAD_BASE, seq, key)`；byte 1..2＝RAW big-endian len（**無 mask**——與 Mode 1/2
  maskedLen 明確對照）；byte 3＝`sboxEnc(key, payload[0])`；其餘 byte 全文原樣。
- **③ scSeq=0 特例**：全文無 sbox（`sboxEnc`/`sboxDec` 皆不觸發）。
- **④ decoder**：round-trip（兩 seq regime；`consumed === 3+len`）；byte-at-a-time／n < 3+len 皆回
  `null`（**不
  premature 回傳**）；零長度 → **FramingError**；lead=0x00 → initKey 167>15 → **FramingError**。
- **⑤ sbox 互逆**：key{0,1,7,8,15} × b∈0..255 `sboxDec(k, sboxEnc(k, b)) === b`（1,280 案例）；key 16／1.5 →
  `RangeError`。
- **⑥ `ServerFrameCodec.encodeConnect`**：latch（二次呼叫 → `/already encoded/`）；scSeq += `SEQ_STEP`（3）；
  sessionKey 換新（下一 S→C Mode 3 lead 以新 key、scSeq+3 導出——已測）。
- **⑦ 注入式負向控制**：首 byte sbox 短路（`out[3] = payload[0]!`）→ Phase 212 **FAIL** → 還原 → **PASS**
  （331 pass）。
- **結論：0 真缺陷、src 零變更**；**新增 Phase 212 守衛**（`tests/crypto_codec.test.ts` +100 net 行）。
  **331 pass /
  2,325,321 expects**（＋1 test／＋2,296 expects）；coverage（lcov 重生）
  **93.01% line（23,352/25,107，＋2 行）
  ／96.03% function（1,330/1,385）／files＝38**（`framing.ts` **228/234＝97.44% line**）；src LOC
  **36,907**／test LOC **50,312→50,412**；e2e **46,687**（不變）；**實機冒煙 7/7 PASS**（全新臨時實例 ports
  `26990`-
  `26995`／metrics `27000`；anon `/metrics` **401**；Bearer prom 恰 **43** `# TYPE`；DB `0600`、埠全關、
  臨時目錄已刪）。
  **CI**：commit `d82e74e`（7 files／+126−6）→ **CI run 48962217304 success**。**未竟項不變**：Windows CA.exe
  E2E／官方 SSO／金流／Docker daemon／GameGuard／KR／CN／GM——**不宣稱完成**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #141 戳、`EXHAUSTIVE_INVENTORY`
line 5／#141 row／§H 測試列。
### 第六十四輪 全庫盤點收尾＋570 地圖 2.5D 全量渲染實測（2026-12-12 本輪；`#142`）

**背景**：
使用者再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；
竭盡所能把它們全都徹底弄清楚並仔細實作完整；
完畢後再確認是否真的完整且無誤無疑慮並做整理」）。
**新角度＝真正關閉 `docs/inventory/C_MISSING_FEATURES.md` §C-14／§E-7／§I-3 所列「官方 570
地圖完整渲染未重做」缺口**——前輪僅完成 pack/表結構驗證與 3 張代表圖渲染，本輪對全部 `Fx:Map/*` 逐一 2.5D
實渲並重跑全庫機械複核。

- **① 570 張地圖 2.5D 全量渲染（一次性串流實測，`renderMapTexturedFromAssets(..., { drawItems: true })` 對
  `export-map-catalog` 清單逐張呼叫）**：**570/570 成功、`missingSprites` 全空、9,958 次 tile sprite 解析、3,852
  固定道具全部繪製**（與 `--deep` 之 `mapTotalFixedItems=3,852` 精確一致；含 1,601 空地＋2,251 箱內隱藏；40/40 唯一固定道具），總耗時
  **510.7 s**、**0 failures**。
- **② `inspect-assets --all-maps` 重跑**：**0 errors／0 warnings**；`allMapsSummary`＝total 570／crcOk
  570／crcFailed 0／parseFailed 0／versions `1000`×570／dimensions `15x13`×569＋`49x37`×1（`Square01`，
  fxMapIdx 499）／minSpawns 1／maxSpawns 8；12 張 `DEFAULT_MAPS` binary checks 全數 crcOk（含 Village10 等）。
- **③ `inspect-assets --deep` 重跑**：**0 errors／0 warnings**——12,351/12,351 外層 CRC（576/576 加密檔）、
  mapsFullOk 570／mapScripts 213/213／minimaps 570/570／spritesOk 11,452（125,857 frames／94,521 atlases）
  ／Ogg 275/275（5,514/5,514 頁）／JPEG 25/25／ObjectTable leaves 4,239/4,239／live states 8,488/8,886（2,915
  雙層）／`mapTileLeavesOk` 973/973／`itemAttrSpritesOk` 105／固定道具 40/40（0 fail）／dropOverrides 61/63（2 筆原版拼字
  → `mapDropOverridesUnknown`：`Map/Factory90:IItem/ItemBomb`、`Map/mine98:BoxFixedItem`，文件化 DeepQuirks）
  ／PACK0001 12/12（46/46 CRC、36/36 sprite、10/10 ObjectTable、20/20 雙層可播）／5/5 Cx*.fft／4/4 .ssd／TEXT docs
  3/3／`xmlInitNation=taiwan`／`fxLangKeys=579`／`clientStringCount=4,920`／`tileInfoCount=1,589`；
  `crossPackCollisions=1`（`icon/set_defaulticon` Fx↔EmoTE 刻意共存）／`trailingSpaceEntries=5`／
  `zeroByteEntries=1`（`EmoTE:Wave/Fanfare014`）——皆文件化原版特性。
- **④ 全庫機械複核（新鮮實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**；
  audit.py **17 files／1,143 rows／0 broken links**；tracked 檔憑證／TODO／`as any` 複掃維持 **0**。**README 快速開始殘留
  #130 舊值（313 pass）已更正為 #142/#141 現行口徑（331 pass／2,325,321 expects／5 檔）**。
- **⑤ 實機冒煙 7/7 PASS**（全新臨時實例 ports `27990`-`27995`／metrics `28000`；UDP `030002b3`、4×TCP `ver=34`，
  ssdSync `[192,2,1,51]`、anon `/metrics` **401**、Bearer prom 恰 **43** `# TYPE`、`/health` 200；SIGTERM
  乾淨停機、DB `0600`、臨時 DB 已刪）。
- **結論：0 真缺陷、src 零變更、test 零變更**——§C-14 缺口實測關閉；剩餘未完成項全數為環境性或設計性（Windows
  實機 CA.exe E2E／官方
  SSO／金流／**Docker daemon**（`which docker` → command not found）／官方營運資料／GameGuard／KR／CN／GM）——
  **不宣稱完成**。
  **CI**：commit `1b90bb5`（7 files／+29−11）→ **CI run 48964436404 success**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #142 戳、`packets/10` 570 地圖
bullet 補 #142 實測、`EXHAUSTIVE_INVENTORY` line 5／#142 row／§C-14／§E-7／§I-3／§H 測試列。
### 第六十五輪 供應鏈／build／env 閉環機械複核（2026-12-12 本輪；`#143`）

**背景**：
使用者再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；
竭盡所能把它們全都徹底弄清楚並仔細實作完整；
完畢後再確認是否真的完整且無誤無疑慮並做整理」）。**新角度＝供應鏈與 build/env 閉環的全機械複核**（前輪聚焦
crypto/asset/opcode/framing，本輪轉向「誰能進
build、lock 是否可重現、env 是否全消費、文件是否全對應」）。

- **① CI 釘選 SHA 活體複驗**：
  `gh api repos/actions/checkout/commits/11d5960a326750d5838078e36cf38b85af677262` → 上游真實 commit（
  `backport fixes to releases-v4 (#2524)`，2026-07-16，v4 線）；
  `gh api repos/oven-sh/setup-bun/commits/0c5077e51419868618aeaa5fe8019c62421857d6` →
  `release: v2.2.0 (#177)`（2026-03-14）——皆存在且與 `.github/workflows/ci.yml` 一致（含
  `persist-credentials: false`／頂層 `permissions: contents: read`／`concurrency` cancel-in-progress／
  `--frozen-lockfile`）。
- **② lock 可重現性**：`bun.lock` **28/28** packages 全帶 sha512 integrity、0 非預期 registry 來源；乾淨目錄（僅
  `package.json`＋`bun.lock`）`bun install --frozen-lockfile` **成功（8 packages）**；`bun audit` **0
  vulnerabilities（28 packages）**；唯一 runtime dependency＝`iconv-lite ^0.7.3`。
- **③ env 雙向閉環**：`.env.example` **52 keys 全數被 src 消費**（0 死鍵、0 未記載）；docker-compose 51 keys 全
  consumed（24 個刻意不入 Dockerfile ENV＝「留空不覆蓋 JSON config」設計，compose 註解明記）；Dockerfile 全部 ENV ⊆ src 消費面；
  docs／README／Dockerfile／compose／ci.yml／.env.example 之 `BNB_[A-Z0-9_]+` token 聯集 ↔ src token
  雙向差集僅文件化例外（`BNB_PHASE202_FAKE_KNOB_SENTINEL` 測試 sentinel；`BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／
  `BNB_PLAYER_COLORS` TS 常數——EXHAUSTIVE_INVENTORY 行 170 已文件化）。
- **④ Docker HEALTHCHECK 位元組級對帳**：探針請求 `[3,0,5,0xa6]`＝`LOGIN_PROBE_REQUEST`、回應驗證 `030002b3`＝
  `LOGIN_PROBE_RESPONSE`（`src/net/udp.ts`）；compose 埠映射（3838–3842/tcp、3839/3850 udp）與 Dockerfile EXPOSE
  一致；`.dockerignore` 排除 node_modules／tests／data/*.db／.env*。
- **⑤ 敏感面掃描**：`git ls-files` 敏感檔 0（`server/.env.example` 為唯一 `.env*` 官方範本）；憑證樣式（AKIA／ghp_／BEGIN
  PRIVATE KEY／xox\*/api_key:=）0 真命中；TODO／FIXME／`as any`／`@ts-ignore`／`@ts-expect-error` 全庫 0。
- **⑥ git 物件健康**：`git fsck --full` exit **0**（dangling blobs＝歷史文件迭代殘留，無憑證）。
- **⑦ 全新實跑**：`tsc --noEmit` **0 錯誤**；`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**；
  `check-config config.example.json` **Config OK**（fxAssets 12/12）；audit.py **17 files／1,144 rows／0
  broken**。
- **⑧ 實機冒煙 7/7 PASS**（全新臨時實例 ports `28990`-`28995`／metrics `29000`；UDP `030002b3`、4×TCP ver=34（login
  ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer
  `/metrics?format=prom` 恰 **43** `# TYPE`、`/health` 200（36 B）；SIGTERM 乾淨停機；DB `0600`；臨時 DB 已刪）。
- **結論：0 真缺陷、src 零變更、test 零變更**。**未經 daemon 實跑**：Docker HEALTHCHECK 邏輯經文件與常數對帳屬機械驗證，
  **Docker daemon
  不存在（`which docker` → command not found）——不宣稱 HEALTHCHECK 經 daemon 實測**；其餘未完成項全數為環境性或設計性——**不宣稱完成**。
  **CI**：commit `9baca91`（7 files／+31−10）→ **CI run 48965634798 success**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #143 戳、`EXHAUSTIVE_INVENTORY` #
143 row／行 5／§H 測試列。
### 第六十六輪 倉庫衛生／分支全量對帳／二進位資產完整性閉環（2026-12-12 本輪；`#144`）

**背景**：
使用者再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；
竭盡所能把它們全都徹底弄清楚並仔細實作完整；
完畢後再確認是否真的完整且無誤無疑慮並做整理」）。
**新角度＝倉庫衛生與分支累計對帳**（前輪聚焦供應鏈／crypto／asset render，本輪轉向「樹內有什麼、
二進位資產是否完整、
分支累計變了什麼、.git 是否健康」）。

- **① CA.exe.c 機械複核**：`wc -l` **796,228 行**；`grep -c -- "//----- ("` **32,625** markers——與 `00_INDEX`
  ／FINAL_AUDIT_REPORT 口徑完全一致。
- **② 二進位資產大小吻合**：`CA.exe` 5,244,882 B；`EmoTE.idd` 86,922,520 B；`CharTE.idd` 58,602,212 B；`Fx.idd.zip`
  55,842,724 B；`CxUni*.fft` 2,949,107 B×4；`d3dx9_30.dll` 2,388,176 B——與文件記載全數吻合。
- **③ 可重現 build 實測**：`bun run make-multisvr -- --host 127.0.0.1 --port 3838 --out <tmp>` → 25 B、md5 **
  `4e1c25676a29b336c8c0bbf9ee9a9d76`**——與追蹤檔 `server/data/multisvr.local.ssd` **逐位元組一致**（Dockerfile
  建置期同指令同預期）。
- **④ 行尾／編碼衛生**：`git ls-files --eol` — 75 text files 全 `i/lf w/lf`、33 binary `i/-text w/-text`、**0
  CRLF**；`.gitattributes` 二進位資產＋LF 雙軌治理完整。
- **⑤ 分支累計**：`master...HEAD`＝**127 commits／65 files／+6,890−635**；副檔名 37 ts／17
  md／Dockerfile／bun.lock／config.example.json；**0 二進位／PNG／DB 工件入庫**。
- **⑥ .git 健康**：106 MB（pack 92.19 MiB）；`git count-objects` garbage **0**；dangling
  blobs＝歷史文件迭代殘留（#111/#88 記錄，無憑證）。
- **⑦ 工作樹無散落工件**：`git status --ignored` 僅 ignored 目錄 `server/coverage/`（1.1 M）＋
  `server/node_modules/`
  （47 M）；#142 之 570 張地圖渲染未落入樹內；`server/data/` 僅追蹤之 `multisvr.local.ssd`；/tmp 本輪
  暫存已清除。
- **⑧ 全新實跑**：`tsc --noEmit` **0 錯誤**；`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**；audit.py
  **17 files／1,145 rows／0 broken links**。
- **⑨ 實機冒煙 7/7 PASS**（全新臨時實例 ports `29990`-`29995`／metrics `30000`；UDP `030002b3`、4×TCP
  ver=34（login
  ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer
  `/metrics?format=prom` 恰 **43** `# TYPE`、`/health` 200（36 B）；SIGTERM 乾淨停機；DB `0600`；臨時 DB 已刪）。
- **結論：0 真缺陷、src 零變更、test 零變更**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E／官方 SSO
  ／金流／Docker
  daemon／官方營運資料／GameGuard——與 §I 相同。**CI**：commit `fc8f450`（7 files／+29−10）→
  **CI run 48966307052
  success**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #144 戳、`EXHAUSTIVE_INVENTORY` #
144 row／行 5／§H 測試列。
### 第六十七輪 README env 表↔src DEFAULT_* 三方核對＋docs § 交叉引用機械對帳（2026-12-12 本輪；`#145`）

**背景**：
使用者再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；
竭盡所能把它們全都徹底弄清楚並仔細實作完整；
完畢後再確認是否真的完整且無誤無疑慮並做整理」）。**新角度＝文件內部一致性**（README env
表每個預設值是否等於程式碼實際預設；docs 內部 `§` 交叉引用是否全部可解析）。

- **① README env 表逐值核對**：`server/README.md` env 表 **51 rows**（`BNB_PUBLIC_IP` 列兼記 `BNB_PUBLIC_HOST`
  legacy alias＝52 keys，與 `.env.example` 52 keys 一致）——每 row 預設值與 `src/config.ts`／
  `DEFAULT_ECONOMY_CONFIG` 實際預設**51/51 一致，0 漂移**；38 條可正則抽取者機械
  核對（ports／`IDLE_TIMEOUT_MS` `0`／`MATCH_*`／
  `MAX_CONNECTIONS` `2048`／ARGON2 `4096`/`1`／ECONOMY 全欄等）；13 條難抽者逐一人工對源碼行確認（`BIND_HOST` `0.0.0.0`
  L1322／`PUBLIC_IP` `127.0.0.1` L703-708／`LOGIN_UDP_PORT`＝`loginPort+1` L1326／`CHANNEL` `3840` L687／
  `SQUARE` `3842` L694／`DB_PATH` L1366／`ASSETS_DIR` L1367／`CONFIG_FILE` L670／`CHARGE_URL` L1516／
  `LOG_FORMAT` `text` L463/516／`METRICS_PORT` `-1` L1336／`METRICS_HOST` L1340／`METRICS_TOKEN` L1500／
  `MOTD` L1519）。
- **② .env.example ↔ README 一致**（dev 預設：`MIN_PASSWORD_LEN=1`／ARGON2 `4096`/`1`／`IDLE_TIMEOUT_MS=0`／
  `MAINTENANCE_INTERVAL_MS=0`…）；**Dockerfile production 覆蓋全部為文件化刻意覆蓋**（README 逐 row 標注
  `(false in Docker)` 等，compose `:-8` 等對齊）。
- **③ docs § 交叉引用全掃**：16 個唯一編號引用（`§C-2/3/8/14`、`§E-5/7`、`§F-1/3/14/15/16`、`§G-30/40`、`§I-2/3/7`）
  ——**全部可解析、0 斷鏈**；unnumbered `§A`–`§I` 章節全存在。
- **④ Docker daemon 再確認**：`which docker` → command not found（§I 維持）。
- **⑤ 全新實跑**：`tsc --noEmit` **0 錯誤**；`bun test` **331 pass／0 fail／2,325,321 expects／5 檔**；
  `check-config` **Config OK**（fxAssets 12/12）；audit.py **17 files／1,146 rows／0 broken links**。
- **⑥ 實機冒煙 7/7 PASS**（全新臨時實例 ports `30990`-`30995`／metrics `31000`；UDP `030002b3`、4×TCP ver=34（logi
  n
  ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43**
  `# TYPE`、`/health` 200（36 B）；SIGTERM 乾淨停機；DB `0600`；臨時 DB 已刪）。
- **結論：0 真缺陷、src 零變更、test 零變更**。**未完成（環境限制，無法宣稱）**：Windows 實機 CA.exe E2E／官方 SSO
  ／金流／Docker
  daemon／官方營運資料／GameGuard——與 §I 相同。**CI**：commit `a25855a`（7 files／+29−10）→
  **CI run 48967138997
  success**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #145 戳、`EXHAUSTIVE_INVENTORY` #
145 row／行 5／§H 測試列。

### 第六十八輪 DB schema↔查詢↔索引覆蓋盤點（`#146`）

**背景**：
使用者再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；
竭盡所能把它們全都徹底弄清楚並仔細實作完整；
完畢後再確認是否真的完整且無誤無疑慮並做整理」）。
**新角度＝DB 查詢↔索引覆蓋面機械盤點（EXPLAIN QUERY PLAN 實測）**。

- **① 真缺失 1 項（已修）**：`guilds.master_id` — schema 中唯一無 leftmost 覆蓋之 FK 欄（17 FK 中 16 條 CASCADE
  由 Phase
  195 守衛保證 leftmost 覆蓋；`master_id` 為 NO ACTION 非 CASCADE，`#121` 之「不適用 CASCADE 守衛」
  裁定**維持**）。
  `deleteAccount` 預檢 `SELECT id, name FROM guilds WHERE master_id = ? LIMIT 1` 對每個擁有角色各執行一次，
  實測
  `EXPLAIN QUERY PLAN`＝`SCAN guilds`——`schema.sql` 新增 **`idx_guilds_master_id`**（file-level
  `CREATE INDEX IF NOT EXISTS`；`master_id` 為 guilds 原始欄位，fresh／legacy DB 每次啟動皆建；補應用查詢面，
  非 CASCADE 守衛面）。
  修復後 `EXPLAIN`＝`SEARCH guilds USING INDEX idx_guilds_master_id (master_id=?)`。
- **② EXPLAIN QUERY PLAN 全量覆核（fresh in-memory DB）**：hot path 全走索引——reclaim-expired 掃帚（
  `status = 0 AND (expires_at <= ? OR item_expire_ms …)`，`id > lastId` 分頁）→
  `idx_market_listings_status_expires`（status=0 前綴即活躍子集）；market 列表（含 `item_expire_ms` OR 分支、
  main/sub
  cat、keyword/itemId 分頁）→同上；seller-active→`idx_market_listings_seller_status`；equipped→
  `idx_inventory_char_id`（equip_slot／expire_ms 為列內殘差過濾）；unequipped-by-item／item_id IN 掃帚（
  `json_each(?)` 綁參）→`idx_inventory_char_item`；guild rank→`idx_guilds_points`（covering）；leaderboard→
  同上
  SCAN；member-count→`idx_characters_guild_id` covering；couples→MULTI-INDEX OR（UNIQUE autoindex ×2）；
  memos／gifts／basket_items／guild_posts／guild_requests／quests／macros／accounts／coupon_redemptions——全
  leftmost；`idx_inventory_expire` 供過期維護清掃。market 列表 `USE TEMP B-TREE FOR ORDER BY`（`ORDER BY`
  為動態
  switch 白名單）屬可接受殘差。
- **③ FK 17 欄 leftmost 覆蓋 17/17**（16 CASCADE＋本輪補 NO ACTION `master_id`）。
- **④ 連帶修正**：`tests/protocol_inventory.test.ts` Phase 192 註解改寫＋file-level `CREATE INDEX` 斷言
  **19→20**；
  `tests/e2e_server.test.ts` Phase 46（`verifyLogin` 段註解「14 total」→ 22／`idxNames.size` **21→22**）、P
  hase
  71（legacy fresh-migration `idx_%` **21→22**）；`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md` SQLite
  口徑同步（**18 表／20 個 file-level 索引／22 個執行期索引**）。
- **⑤ 全新實跑**：`tsc --noEmit` **0 錯誤**；`bun test`
  **331 pass／0 fail／2,325,321 expects／5 檔**（expects 不變）；
  fresh DB **22** `idx_*`／`integrity_check=ok`／`fk_check` 空／`schema_version=3`；legacy Phase-0
  `reports` 形狀 DB 開機正常（**21** `idx_*`：`idx_reports_reporter_id` 正確跳過、`idx_guilds_master_id`
  正確建立）；
  `check-config` 未重跑（無 config 變更）。
- **⑥ 實機冒煙 7/7 PASS**（全新臨時實例 ports `31990`-`31995`／metrics `32000`；UDP `030002b3`、4×TCP
  ver=34（login
  ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom 恰 **43**
  `# TYPE`、DB `0600`；SIGTERM 乾淨停機、埠全關閉、臨時 DB 已刪）；audit.py
  **17 files／1,147 rows／0 broken links**。
- **結論：1 項真缺失（索引缺口）已修；零 src TS 邏輯變更、零協定變更、零行為變更**（`schema.sql` +1
  索引＋test 斷言 3 處更名＋docs）。**未完成（環境限制，
  無法宣稱）**：Windows 實機 CA.exe E2E／官方 SSO／金流／Docker daemon／官方營運資料／GameGuard——與 §I 相同。**CI**：
  commit
  `22a8b31`（9 files／+37−12）→ **CI run 48969531018 success**。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／`packets/09` 新增 #146 戳、`EXHAUSTIVE_INVENTORY`
#146 row／行 1／行 5／§H 測試列。
### 第六十九輪 DA:0 行枚舉分類＋覆蓋率補測＋docs 重組（`#147`）

**背景**：使用者指示枚舉分類全部 lcov `DA:0` 行、可測可修者補齊，再 docs→audit→
commit/push→CI→回填；後續追加指示「仔細整理各 md，並使用更乾淨更易讀的方式來寫
server，完畢後再確認是否真的完整且無誤無疑慮並做整理」。**新角度＝lcov `DA:0`
行機械枚舉分類＋守衛條款補測＋文件全面重組。**

- **① 基線與分類**：`#146` 後 coverage 重建的起點為 **1,476 行／21 檔**。逐行分類結果：
  - **可直測（已補齊）**：`spritePng.ts`（minimap/sprite v2/RLE 解碼邊界）、
    `smokeProbe.ts`（HTTP body cap／CLI 解析／host 正規化／dead-port probe）、
    `makeMultisvr.ts`（SSD round-trip／CLI 錯誤分支）、
    `net/session.ts`（partial-write 佇列擲錯收尾／close race）、
    `data/catalogs.ts`（corrupt-pool fall-through）、`e2e`（Phase 213/214/218）。
  - **僅子程序可觸及（不計入）**：`makeMultisvr.ts`（36 行，全為 `import.meta.main` CLI 區）、
    `smokeProbe.ts`（469–500 行 CLI 重複區；spawn 子程序不納入 `bun test --coverage` 計數）。
  - **需真實客戶端資產／協定 socket（留待後續輪次）**：`packSubformats.ts`（261）／
    `packArchive.ts`（131）／`login.ts`（98）／`server.ts`（74）／`game.ts`（73）／
    `social.ts`（70）／`room.ts`（40）／`common.ts`（34）／`shop.ts`（34）／
    `router.ts`（20）／`square.ts`（16）／`world.ts`（15）／`database.ts`（11）／
    `lobby.ts`（10）／`udp.ts`（37，kernel/OS 截斷旗標與 socket error 回呼）。
  - **`adminCli.ts`（377）**：GM console 面，多數為 deep-audit 報告格式化與 PNG/APNG 匯出，
    需真實資產＋程序生成；列入後續輪次。
  - **`spritePng.ts` 餘 10 行**：`1233–1241`（`blitStraightAlphaOver` 部分 alpha blend 臂——
    RLE 只產 0/255 alpha，經公開 API 不可達）、`1267`
    （`compositeLayeredSpriteV2AlignedFrames` 零幀層——`parseSpriteV2` 拒 `frameCount=0`，
    不可達）——不可達之防禦臂，保留。
- **② 新增測試（Phase 213–225）**：7 個新測試檔＋e2e 追加 3 組——
  Phase 213（`e2e_server.test.ts`：C→S 74 lobby refresh 無回應、C→S 97 隊伍聊天僅同隊收、
  C→S 106 伺服器時間、C→S 324 market-leave 重設 stage）、
  Phase 214（guild-mark 購買：無公會拒 status 1 不扣款；master 購買同事務更新 `guilds.mark`）、
  Phase 215（`admin_cli_assets.test.ts` 13 例）、
  Phase 216（`admin_cli_maintenance.test.ts` 7 例）、
  Phase 217（`defensive_branches.test.ts` 41 例）、
  Phase 218（shop 服務公開聊天僅 echo 給發送者）、
  Phase 219/222（`sprite_png.test.ts` 19 例）、
  Phase 220/223（`smoke_probe.test.ts` 11 例）、
  Phase 221（`make_multisvr.test.ts` 8 例）、
  Phase 224（`defensive_branches.test.ts` 追加 corrupt-pool fall-through）、
  Phase 225（`session_guards.test.ts` 4 例）。
- **③ 結果**：lcov `DA:0` **1,476 → 1,395 行／20 檔**
  （`spritePng.ts` 72→10、`net/session.ts` 8→0 已自清單移除、`catalogs.ts` 2→1、
  `smokeProbe.ts` 57→47）。**`tsc --noEmit` 0 錯誤**；**`bun test` 全新重跑
  438 pass／0 fail／2,325,895 expects／12 檔**；coverage（lcov 重生）
  **94.44% line（23,712/25,107）／97.19% function（1,349/1,388）／files＝38**；
  src LOC **36,907**（39 檔）不變；test LOC **50,413→52,058**。
- **④ docs 全面重組（本輪追加指示）**：根 `README.md` 改寫為現況導覽（現行值＋文件索引）；
  `server/README.md` 新增目錄導覽＋Verification status 段、移除測試歷史 megastat 行；
  本文件新增閱讀指引、長行 CJK 句界重排（內容 byte 級保留，以 whitespace 正規化對帳驗證）；
  `FINAL_AUDIT_REPORT.md` 戳記 CJK 句界重排；`packets/09_SERVER_ARCHITECTURE_NOTES.md`／
  `PACKET_PROTOCOL.md`／`packets/00_INDEX.md` 同步 CJK 句界重排；
  `docs/EXHAUSTIVE_INVENTORY.md` 新增閱讀指引＋目錄＋文件維護紀錄＋#147 row。
  **內容完整性**：所有重排檔案以「whitespace 正規化後逐 byte 對帳」驗證，0 字元遺失。
- **⑤ 實機冒煙 7/7 PASS**（全新臨時實例 ports `33990`-`33995`／metrics `33996`；
  UDP `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、
  anon `/metrics` **401**、Bearer `/metrics?format=prom` 恰 **43** `# TYPE`、`/health` 200（36 B）；
  SIGTERM 乾淨停機、埠全關閉、臨時 DB `0600` 已刪、臨時目錄已刪）；未驗證 Windows 實機 CA.exe、
  官方 SSO／金流、Docker daemon——與 §I 相同，不宣稱。

**結論：0 src 變更、0 協定變更、0 行為變更；覆蓋率量化提升
（DA:0 −81 行／−1 檔；line +1.53pp、function +1.16pp）；docs 全面可讀化重組且內容
逐 byte 保留；實機冒煙 7/7。** **CI**：commit `bbb3a84`＋`7e3191a` → **CI run 48979481094 success**（`#147`，head `7e3191a`）。

**文件同步**：README／`server/README.md` 現況段改寫（僅現行值＋連結）、
FINAL_AUDIT_REPORT／`packets/09` 新增 #147 戳、`EXHAUSTIVE_INVENTORY`
#147 row／§H 測試列／§I-2 e2e 行數、本文件 #147 段。

---

### 第七十輪 全庫未知／疑慮／硬編碼／缺失未實作總查（`#148`）

**背景**：
使用者再次指示同題盤點（「仔細再三交叉確認來盤點總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分；
竭盡所能把它們全都徹底弄清楚並仔細實作完整；完畢後再確認是否真的完整且無誤無疑慮並做整理」）。**新角度＝控制字元 strip 覆蓋率（全 `r.str()`／`r.encStr(` 呼叫點 119 個）、metrics/Prometheus 暴露面、60+
 個裸 `r.str()` 呼叫點逐一人工分類、BigInt→Number／`Number()`／`parseInt` radix／LIKE wildcard／動態 RegExp／logger 繞過／inventory add-path
 上限、`as any`／`@ts-ignore`／`Math.random`／TODO 機械掃描。**

- **① 機械掃描結果（全 0 或已裁定）**：`parseInt` 全帶 radix；`Date.parse` 無解析使用者字串（全 ms 時間戳）；`as any`
  ／`@ts-ignore`／`@ts-expect-error` **0**（且 `protocol_inventory` 守衛測試禁新增）；`Math.random` **0**；TODO
  /FIXME/HACK/XXX **0**（唯一命中 `deltaToDominoDir` 假陽性）；IP 字面值全為 RFC1918
  文件範例（`makeMultisvr`／`smokeProbe` help）與 loopback；無 child_process／eval／new Function；`.env.example`
  為唯一 env 範本、0 secrets；`git ls-files` 敏感樣式 **0**；`sessionsByAuthKey`／`authTokens`／UDP peer
  表皆有上限與 unindex 清理；LIKE 全部 `escapeLike`＋`ESCAPE '\'`（market／guild search／guild member）；動態 R
  egExp 僅 chat filter（`[.*+?^${}()|[\]\\]`
  全跳脫＋`MAX_CHAT_FILTER_TERMS=512`／`MAX_CHAT_FILTER_TOTAL_CHARS=32Ki` 雙上限——無 ReDoS）；`metrics`
  僅輸出數值（counters/gauges）、`/metrics` Bearer 以 `timingSafeEqual`＋SHA-256 digest 比對、method
  allowlist、`no-store`／`nosniff`；`formatPrometheusMetrics()` 無使用者字串、無標籤注入。
- **② 逐一人工分類 119 個裸字串呼叫點**：大多數比對對象為已驗證過的 stored 值（`resolveSessionPlayerByNick` 走 ASCII
  折疊比對＋fail-closed fallback、
  `getCharacterByNickname`／`findGuildMemberByNickname`／`searchGuilds`／`approveGuildRequest` 皆參數化查詢——查不到即拒、拒絕即安全）、註
  冊 id 有 `[\x00-\x1f\x7f]` regex 拒絕、密碼走 Argon2id 雜湊或 `foldAsciiLower` 比對（任意位元組皆合法）、
  create-room title/password 有 inline `filterChat+strip+slice`——全屬 fail-closed 或拒絕式驗證。
  **真正需實作的僅 5 類**（見 ③）。
- **③ 已實作修正（7 項）**：
  1. **`world.ts`（效能／正確性）**：`getMetricsSnapshot()` 原每 advertised channel 掃一遍全部
     sessions（`countChannelUsers`），且 Square 頻道重複計算 `countSquarePlayers()`——新增
     `tallyChannelUsers()` 單次 O(sessions) 聚合（`Map<channelId, players>`，謂詞：
     `!closed && service==="channel" && isAuthenticated && channelId>0`），
     `getMetricsSnapshot()`／`countChannelUsers()`／`sendChannelUserCounts()` 全部改用；
     `sendChannelUserCounts` 另將 `countSquarePlayers()` 提升出迴圈。1024 chan × 2048 sess worst-case 自 ~2M
     次謂詞降至 1 次掃描。
  2. **`net/udp.ts`（logger 繞過×4）**：
     `udp_probe_socket_error`／`udp_probe_sweep_error`／`udp_relay_socket_error`／`udp_relay_sweep_error` 之
     `console.warn(JSON.stringify(...))` 改經 shared `createLogger`（world-less 路徑，`BNB_LOG_FORMAT` 現
     讀現用）——保留 `world.logger` 優先序不變。
  3. **`config.ts`（logger 繞過×1）**：`warnConfig` 手刻 JSON（不消毒控制字元、無 circular 保護）改經
     `createLogger(...).warn(event, {...fields, message})`——`Phase 93` 測試（`config.invalid_env` JSON lines）
     行為不變（fresh logger per call 現讀 `BNB_LOG_FORMAT`）。
  4. **`server.ts`**：`log.info("Loaded authoritative map tile grids")` → `map_tile_grids_loaded`（snake_case 一致性）。
  5. **`room.ts`（`tryReadPasswordJoin`）**：join 側密碼未 strip——stored 密碼於 create 時已
     `stripControlChars+slice(0, MAX_ROOM_PASSWORD_LEN)`，join 側含控制字元者永遠配不到（fail-closed 但不透明）——改為與
     create **同一正規化**（`stripControlChars`＋slice），兩路徑位元組序列一致。
  6. **輸入消毒共享 helper（`util/text.ts`）**：新增 `stripControlChars`（去 C0/DEL，保留其餘）與
     `containsControlChars`（REJECT 用）——market `rawKeyword`／guild search keyword／guild member search
     keyword 改用（query 消毒，行為僅影響控制字元）。
  7. **coupon code（`shop.ts`）**：`containsControlChars(code)` → 直接回 `NotFound(6)`（**不** strip-then-mat
     ch——避免 `"abc\x00def"` 兌換到 coupon `"abcdef"`）；與空碼路徑相同處理。
- **④ 刻意保留／已查證安全（零變更）**：give-back 路徑（market reclaim/cancel/adminCancel/`buyMarketListing` 前 reclai
  m）不受 `maxInventoryItems` 限制（不得毀玩家物品）；全部 add-path（shop 購買／gacha／彩蛋／禮物領取／coupon
  兌換／market 購買／exchange 事務后檢查）皆有上限；`Number()` 全部有 `^\d+$` 或 safe-integer 守衛；
  `sumClaimableMarketLucci` BigInt 累加＋分批（不溢位）；`database.ts` `Number(total)` 已有 `exceedsU32` 預檢；
  `adminCli.ts:367` `Number` 有 `/^[+-]?\d+$/`＋`isSafeInteger`；`IPv4` parser 有 regex＋range；
  `parseBoolEnv/parseIntEnv/parseFloatEnv` 全拒絕式；`name` 欄位 DB 為 SQLite TEXT（無 byte 截斷問題）；
  `renameCharacter` 雙層驗證（handler＋DB）；`AUTH_TOKEN`／UDP PPS 追蹤表有 TTL＋上限＋NTP clock-jump 防護（#109/#110）；`sendFullInventory`
  有 `MAX_RX_PACKET_LEN` 預算裁剪＋`inventory.truncated` 告警；`getInventory` 讀取 `LIMIT 5000` 硬上限。
- **⑤ 新增測試（Phase 226，`defensive_branches.test.ts` +4 例）**：`tallyChannelUsers` 謂詞（clos
  ed／login／shop／square／未認證／channelId<=0／多人 2P 計數／跨頻道聚合）×2、`stripControlChars`（CJK 保留、C
  0/DEL 去除）、`containsControlChars`。**`tsc --noEmit` 0 錯誤**；
  **`bun test` 全新重跑 442 pass／0 fail／2,325,908 expects／12 檔**；coverage（lcov 重生）
  **94.43% line（23,722/25,120）／97.13% function（1,352/1,392）／files＝38**；DA:0
  **1,398 行／20 檔**（`udp.ts` 37→40：world-less socket-error/sweep 臂，stub-world UDP 測試不觸及）；src LOC
  **36,958**／test LOC **52,107**；**實機冒煙 7/7 PASS**（全新臨時實例 ports `34990`-`34995`／metrics `34996`：UDP
  `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics`
  **401**、Bearer `/metrics?format=prom` 恰 **43** `# TYPE`、`/health` 200（36 B）；SIGTERM 乾淨停機、埠全關、臨時 DB `0600`
  已刪）。未驗證 Windows 實機 CA.exe、官方 SSO／金流、Docker daemon——與 §I 相同，不宣稱。

**結論：2 項效能缺陷已修（O(C×S)→O(S)）；5 項 logger 繞過已統一至 shared logger；3 項防禦縱深缺口已補（room-pwd join 正規化／keyword 消毒／coupon REJECT）；0 協定變更、0
 行為變更（除控制字元邊界）。** **CI**：commit `93b4d43`（feat，11 files／+131−31）→ **CI run 48984353975 success**；docs commit `2abb1b9` → **CI
 run 48986487294 success**（`#148`，head `2abb1b9`）。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #148 戳、
本文件 #148 段（§A／§B／§C／現行值速覽／目錄）、`EXHAUSTIVE_INVENTORY` #148 row／§H 測試列／§I-2 e2e 行數。

---

### 第七十一輪 殘留待辦收尾：TW34 客戶端名稱 code point＋CP950 可編碼性（`#149`）

**背景**：使用者要求接續 `#148` 後清單中列為「殘留待辦」的項目逐項處理並更新。**新角度＝逐項源碼級佐證（實作修正或出示守衛證明）＋ inline strip 呼叫點統一與否之裁決。**

- **① 已實作修正：TW34 客戶端暱稱／公會名驗證 UTF-16 → code point（`#148` 遺留）**：先前 `newName.length`
  ／`TW34_NAME_MAX` 比較以 UTF-16 code units 計數——非 BMP 字元（emoji／擴展 B 區）以 2 計，24 限制名存實亡；
  且名稱未檢查 CP950 可編碼性，無法表示之字元會靜默退化為 `0x3F` 回顯（兩個不同 emoji 名顯示為同一串 `????`）。
  新增 `codePointLength()`（`util/text.ts`，`for…of` 以 code point 迭代計數，不配置陣列），並一律加上 `hasUnencodableCp950()`
  拒絕（`cp950.ts` 既有 helper）：
  | 檔案 | 站點 | 變更 |
  |---|---|---|
  | `handlers/login.ts` | auto-register eligibility（`c.username`） | codePointLength＋encodability |
  | `handlers/login.ts` | `handleCheckDuplicate`（C→S 3 dup-check） | codePointLength＋encodability |
  | `handlers/login.ts` | TW Beanfun 建立 nickname `n1` ／ `n2` | codePointLength＋encodability |
  | `handlers/login.ts` | `handleRegister`（標準 register，`id`） | codePointLength＋encodability |
  | `handlers/login.ts` | `handleExtCheckDuplicate`（C→S 34，`value`） | codePointLength＋encodability |
  | `handlers/login.ts` | `handleExtRegister`（C→S 35，`id`） | codePointLength＋encodability |
  | `handlers/shop.ts` | `handleRenameCharacter`（`newName`） | codePointLength＋encodability＋`TW34_NAME_MAX`（原字面量 24） |
  | `db/database.ts` | `renameCharacter` backstop（handler／adminCli 共用） | codePointLength＋encodability＋`TW34_NAME_MAX`（原字面量 24） |
  | `tools/adminCli.ts` | `rename-char` UX 檢查 | codePointLength＋encodability＋`TW34_NAME_MAX`；錯誤訊息改「CP950 printable characters」 |
  | `handlers/social.ts` | `handleGuildCheckName`（C→S 349） | codePointLength＋encodability＋`TW34_NAME_MAX` |
  | `handlers/social.ts` | `handleGuildCreate`（C→S 342） | codePointLength＋encodability＋`TW34_NAME_MAX` |
  | `util/text.ts` | 新增 `codePointLength()` | `for (const _ of input) n += 1`（迭代 code point，不配置陣列） |
  合法 BMP 中文名（每字 2 code units／1 code point）行為完全不變；非 BMP 名稱現在以 1 計且不可編碼即被拒絕。
- **② 已查證安全（零變更，出示守衛證明）**：
  1. **`shop.ts:1133` `Number(rawPayoutBig)`**：上一行 `if (rawPayoutBig > BigInt(MAX_U32))` 已拒絕，`Number(rawPayoutBig)` 精確（≤ 2^32−1，
     遠小於 2^53）——保留。
  2. **`adminCli.ts:367` `requireInt`**：`/^[+-]?\d+$/` regex 拒絕非數字，`Number(trimmed)` 後 `Number.isSafeInteger(n)` 拒絕越界——保留。
  3. **`util/net.ts` `parseIpv4Octets`／`isValidIpv4` `Number(octet)`**：octets 先過 `^(?:0|[1-9]\d{0,2})$`（≤3 位）、再 `< 0 || > 255` 夾取——保留。
  4. **`common.ts` `/ban` 小時數 `Number(durToken)`**：`/^\d+$/` 後 `Math.max(1, …)`＋`Math.min(24 * 365 * 10, …)` 雙夾取——保留。
  5. **gift／coupon／market `maxInventoryItems` 傳入（全數到位）**：`claimGift`（`shop.ts` `claimPendingGift`
      傳入 `world.config.economy.maxInventoryItems`）／`redeemCoupon`（`shop.ts`）／`buyMarketListing`（`market.ts`）
     皆傳入；`purchase`（`shop.ts:340` 區塊）／coupon／gacha（`shop.ts:1529`）／trade settle（`room.ts:2078` transaction 內 re-verify＋throw rollback）
     皆有同事務或前置計數預檢；GM `/give`（`common.ts:865`）前置預檢；gift 入箱上限由 `tryAddGift`／`maxUnclaimedGiftsPerChar` 把關（入箱 ≠ 背包）；market reclaim／cancel
      give-back 刻意不擋（#148 裁決維持）。
- **③ inline strip 呼叫點統一與否（裁決：維持現狀）**：全庫 `replace(/[\x00-\x1f\x7f]/g, "")` 慣例與 `stripControlChars` 語義逐 byte 相同；inline
   站幾乎全數緊接 `.trim()`／`.slice()`／`filterChat()`（`login.ts` id/pwd、`room.ts` title/password、`common.ts` `/ban` reason、custom title、
  guild notice/intro/tag 等）——全部為「剝離後再夾寬或過濾」之鏈式上下文。機械替換不會改變任何行為（同 regex、同順序），只會引入 119+ 處零行為差異 churn 與 review 面擴大；
  且本輪才為名稱驗證新增 `codePointLength`，再加一層全域替換風險不成比例。**`stripControlChars`／`containsControlChars` 保留供新程式碼與 market／guild search／coupon
   拒絕路徑使用；未強制統一、未排程統一。** 若未來決定統一，建議以 codemod 一次完成並以全套測試＋coverage 對帳。
- **④ 新增測試（Phase 227，`defensive_branches.test.ts` +3 例）**：`codePointLength`（ASCII／CJK／非 BMP emoji 3 例計數）、`TW34_NAME_MAX` code-point
   邊界（24 emoji＝48 UTF-16 units 恰在上限、25 越界）、`hasUnencodableCp950`（CJK／fullwidth ASCII 可編碼、emoji／簡體不可編碼）＋`containsControlChars`
   鄰接語義。**`tsc --noEmit` 0 錯誤**；**`bun test` 全新重跑 445 pass／0 fail／2,325,920 expects／12 檔**；coverage（lcov 重生）**94.44%
   line（23,740/25,138）／97.13% function（1,353/1,393）／files＝38**；DA:0 **1,398 行／20 檔**（不變；新增 18 行全數覆蓋）；src LOC **36,983**（+25）／test
   LOC **52,132**（+25）。**實機冒煙 7/7 PASS**（全新臨時實例 ports `35990`-`35994`／metrics `35996`：UDP `030002b3`、4×TCP ver=34（login
   ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer `/metrics?format=prom`
   恰 **43** `# TYPE`、`/health` 200（36 B）；SIGTERM 乾淨停機、埠全關、臨時 DB `0600` 已刪）。未驗證 Windows 實機 CA.exe、官方 SSO／金流、Docker daemon——與 §I 相同，
  不宣稱。

**結論：1 項遺留缺陷已修（TW34 名稱 UTF-16→code point＋CP950 可編碼性，13 站）；4 類 `Number()`／`maxInventoryItems` 遺留全數源碼級查證安全、零變更；1 項統一化裁決（維持現狀）；0
 協定變更、0 行為變更（除拒絕不可編碼暱稱/公會名之 fail-closed 收緊）。** **CI**：commit `d2bf7ff`（feat，7 files／+72−22）→ **CI run 48987466653
 success**（`#149`）。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #149 戳、
本文件 #149 段（§A／§B／§C／現行值速覽／目錄）、`EXHAUSTIVE_INVENTORY` #149 row／§H 測試列／§I-2 e2e 行
數／文件維護紀錄。

---
### 第七十二輪 靜默丟包可觀測性：S→C 超載封包 hook＋`bnb_oversized_packets_dropped_total`（`#150`）

**背景**：使用者要求接續盤點「未知／有疑慮／硬編碼／缺失未實作」之項目，逐項徹底查清並竭盡實作，
完畢後再確認是否真的完整且無誤無疑慮並做整理。**新角度＝全庫 `catch { … }` 靜默吞錯逐點分類（約 130 處）＋同類缺口閉環——凡曾靜默無聲丟棄真實工作的路徑，逐一補上 metric／log。**

- **① 已修：`ClientSession.send()` S→C 超載封包靜默丟棄（`net/session.ts`）**：序列化後 payload > `MAX_RX_PACKET_LEN`
  （131,070 B；CA.exe RX cap；Mode-3 17-bit framing 上限）時，`encodeServerPacket()` 擲 `FramingError`；原先 `catch { return; }`
  —**無 metric、無 log、session 照常活著、client 端連斷線都不會、完全無法從營運側發現「這個封包從未送達」**。
  修復：
  - `net/session.ts` 新增可選 hook `onOversizedPacketDropped(bytes: number): void`；`send()` 的 `catch` 分支改
    為 **hook 先行**（恰傳入序列化位元組數）、hook 內例外皆吞掉（hook 丟錯不得拖垮 session——封包照丟但 session 活
    著，hook 永不成為新的 DoS）；
  - `server.ts` TCP connect 建立 session 時註冊：`world.metrics.oversizedPacketsDropped++` ＋
    `world.logger.warn("net.packet_too_large_dropped", { service, sessionId, bytes })`；
  - `state/world.ts` `WorldMetrics` 新增 `oversizedPacketsDropped: number`（init `0`）；prom 新增
    **`# TYPE bnb_oversized_packets_dropped_total counter`** ＋
    **`bnb_oversized_packets_dropped_total ${snap.counters.oversizedPacketsDropped}`** → 現行 prom 恰 **44** `# TYPE`（11 gauge／33 counter）；
  - a. 既有超載防線複核（**零變更**）：`login.ts sendItemCatalog` 以
    `perPlayerBudget = floor((MAX_RX_PACKET_LEN − 256) / players)` 逐筆夾取；`social.ts`
    公會成員列表（`MAX_RX_PACKET_LEN − 512`）／公會申請列表（`− 256`＋`reqs.length >= 200`）；
    `handlers/square.ts` 以 `MAX_SQUARE_PLAYER_SLOTS` 天然有界——這些真正可能巨大的 S→C 路徑本來就不該超載；
    超載分支自此有計數有日誌，僅作最後防線時可被告警發現。
- **② 同類缺口複掃（約 130 個 `catch` 逐點分類）——0 真缺陷**：全部為 close-race（socket `end()` 擲錯→close 忽略）、best-effort
  rollback（1P Beanfun 2P 建立失敗之 1P 自動回收）、bool
  旗標窄化（`ok = false`／`parsed = false`／`renameOk = false`，呼叫點隨即判斷）、close teardown secondary failure、shutdown path `ignore close race`
   等**有界且預期**
  之路徑——無任何其他「靜默丟棄真實工作」之缺口。`index.ts` startup console.error、`tools/*` 診斷工具之
  `errors.push(...)` 累加、`packArchive`/`packSubformats` diagnostics 皆非封包靜默丟棄路徑。
- **③ 新增 Phase 228 守衛**（`tests/defensive_branches.test.ts` +3 例）：
  1. `send()` 於 140,000 B payload 觸發 hook 恰收到 `140_000` 且 `socket.write` 從不呼叫（封包被丟棄、session 不受影響）；
  2. `send()` 於正常小封包（`PacketWriter.withOpcode(3).u8(1)`）不觸發 hook、`socket.write` 確實被呼叫；
  3. hook 自身丟錯（`throw new Error("hook exploded")`）不得帶倒 `session.send()`（no-throw、session 活著）。
  另同步更新既有斷言：**e2e** Phase 102／103／121 之 prom counter `# TYPE` 32→**33**；Phase
  186（`protocol_inventory.test.ts`）1:1 parity 32→33 counter fields／44 總 `# TYPE`／33 `_total counter`。**零協定變更、零行為變更**
  （唯一可觀測差異＝metrics 新增一列、超載時才會出現 warn log——實務上不會發生，僅為營運可見性）。
- **④ 驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test`
  **448 pass／0 fail／2,325,929 expects／12 檔**；coverage（lcov 重生）
  **94.42% line（23,748/25,152）／97.06% function（1,353/1,394）／files＝38**（+6 未覆蓋行皆為 `server.ts` 新增之 hook 註
  冊段——僅真超過 131,070 B 之 S→C 封包可觸發，測試環境不可達）；DA:0 **1,398 → 1,404 行／20 檔**；`server.ts` 74→80；s
  rc LOC **36,983→37,010**（+27）／test LOC **52,132→52,195**（+63）；e2e **46,867** 不變。
- **⑤ 實機冒煙 7/7 PASS**（全新臨時實例 ports `36000`-`36004`／metrics `36006`，2026-12-12）：UDP `030002b3`、4×TCP
  ver=34（login ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、anon `/metrics` **401**、Bearer prom
   恰 **44** `# TYPE`（含 `bnb_oversized_packets_dropped_total`，值 0）、`/health` 200（36 B
  ）；SIGTERM 乾淨停機、埠全關、臨時 DB `0600` 已刪。未驗證 Windows 實機 CA.exe、官方 SSO／金流、Docker dae
  mon——與 §I 相同，不宣稱。

**結論：1 項靜默丟包缺口已修（S→C 超載封包自此可觀測，metric＋warn log，hook 自我防護）；同類缺口複掃 0；0 協定變更、0 行為變更（除 metrics 多一列）；prom 恰 44 `# TYPE`。** **CI**：
commit `772668d`（feat，13 files／+201−66）→ **CI run 48991402500 success**（`#150`）。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #150 戳、
本文件 #150 段（§A／§B／§C／現行值速覽／目錄）、`EXHAUSTIVE_INVENTORY` #150 row／§H 測試列／文件維護紀錄／§I-
2 e2e 行數／prom 43→44 全量同步。

---
### 第七十三輪 殘留疑慮裁定：13 項逐一源碼佐證、零變更（`#151`）

**背景**：使用者要求接續 `#150` 清單中列為「仍有疑慮／尚未裁定」之項目，逐項徹底弄清。**本輪＝裁定輪：13 項逐一源碼級佐證，全部「非缺陷／刻意設計／已守衛」，0 src／0 test 變更。**

- **① `PacketWriter.str()`／`encStr()` > 0x7fff → 空字串（`codec/packet.ts:203-228`）**：u16 length 線協定無法表示超過 0x7fff 位元組之 CP950 字串；
  靜默退化為 `u16(0)` 而非輸出截斷或 corrupt frame。**佐證**：e2e Phase 163（`custom_title="稱".repeat(16384)` 之 Square 廣播 snapshot——209 位玩家 `title`
   全為 `""`、`frame ≤ MAX_RX_PACKET_LEN` 且解析後 `remaining===0`）、`tests/defensive_branches.test.ts`
   Phase 217（`encStr("a".repeat(33_000))` → `[0x00, 0x00]`）、`tests/crypto_codec.test.ts` Phase 208（全 1,114,112 code points CP950
   encode totality／≤2 B／round-trip／`truncateCp950` 預算不變量）。**裁定：非缺陷，不改。**
- **② `systemTime()` 非法年份歸零（`packet.ts:244`）**：`!date` 或 `year < 0 || year > 9999` → 寫 8 個 `u16(0)`；`SYSTEMTIME` 之 year 欄位為
   u16（0..9999），超出者無法表示；與 null 分支同一 fail-closed 語義；writer（`systemTime(date)`）與
   reader（`structs.ts:271 parseWindowsSystemTime`；`room.ts:1998`）對稱。**裁定：非缺陷，不改。**
- **③ `PacketReader.offset` setter／`seek()` 靜默夾值（`packet.ts:291-306`）**：夾至 `[0, buf.length]`；
  三處呼叫點（`game.ts:1286`、`login.ts:676`、`shop.ts:1202`）皆為 `r.offset = start` 回放先前擷取之在界位置；即便傳入越界值，夾值後後續 `check()`
   仍會擲 `Packet underflow`——雙保險。**裁定：非缺陷，不改**（註：夾值語義 ≠ 靜默吞錯——check() 仍拒未宣告的越界讀）。
- **④ `nextSessionId` 不封頂（`net/session.ts:47`）**：`let nextSessionId = 1; this.id = nextSessionId++`；`session.id` 僅用於 log／metrics（全庫
   grep：router.ts／server.ts 皆為 structured log 欄位）、永不序列化進 u32 線協定；JS Number 精確至 2^53。**裁定：非缺陷，不改。**
- **⑤ `channelType=43`（`config.ts:1549`）**：CA.exe `sub_62136D`（`isTenSlotChannel`：43..71 ＝ 10-slot ladder/team battle channel）
  ＋header comment 已載明；`structs.ts:21` 解析一致，實際頻道設定 `minLevel 0`/`maxLevel 99` 合理。**裁定：刻意值，不改。**
- **⑥ `u32(Date.now())`（`handlers/common.ts:596` C→S 106→S→C 18／`handlers/square.ts:204` S→C 327）**：線協定 `u32` 欄位，`>>> 0` 明確 uint32
   截斷；代碼註記「wall-clock server tick（u32 wraps in 2106）」；DB 時鐘（毫秒）與協定欄位為兩回事。**裁定：協定要求，不改。**
- **⑦ LIMIT／`setInterval` unref 覆核**：全庫 51 個 SELECT 字面量機械核對——點查（`WHERE id = ?`/`uid = ?` 等）、`COUNT(*)`（天然 ≤ 表大小）、`schema_meta` 單值列、
  內插識別子（adminCli `stats`，限字面量＋regex）皆不需 LIMIT；其餘列表查詢有明確 `LIMIT ?`（market/guild/coupon/memos 等）；`pruneExpiredInventoryDetailed`
   之 `SELECT DISTINCT char_id … expire_ms <= ?` 無顯式 LIMIT——上限＝角色總數（distinct），維護路徑、`expire_ms` 為系統標記、非攻擊者可控，文件記載。5
   處 `setInterval`（server.ts orphan/idle/maintenance、udp.ts probe sweep/relay sweep）**全部** `?.unref()`／`.unref()`，shutdown
   路徑 `clearInterval`。**裁定：無需變更。**
- **⑧ `externalConfig.ts` ALLOWED_* ↔ 型閉合（1,116 行逐行）**：13 個白名單 Set 共 **192 鍵**（18 root／34 server／40 economy／19 settlement／34
   rateLimits／9 channel／14 shopItem／12 mapDef／4 packageEntry／9 questDef／2 starterItem／2 weightedPoolEntry／5 welcomeCoupon）。逐鍵核對：
  每鍵皆有對應解析（`readOpt*` 或 `validate*`／dotted access：channels/starterItems/…/logFormat 等皆經 dotted 讀取），只有 `$schema`/`_comment` 為刻意接受不解析之
   metadata；**反向**（解析了卻不在 Set）：0。跨 Set 重複鍵：0（`days`/`itemId`/`maxUses` 等為刻意同名異 Set、context 隔離）。**裁定：閉合，不改。**
- **⑨ catalogs 加權池／套件展開（`data/catalogs.ts:687-980`）**：`pickWeightedShopItem` 用 CSPRNG `crypto.randomInt`（或測試注入 rollFn）；per-entry
   weight 1..1e6、total ≤ 2^48−1（`randomInt` 上限）、≤256 項、duplicate itemId 拒絕、package wrapper 不得直接入池；fallback uniform pool 排除
   package；`expandPackageItems`：cycle 偵測（`active` set）＋深度上限 `MAX_PACKAGE_EXPAND_DEPTH`＋`maxItems` 上限（leaf 推入前檢查）
  ＋`repeatCount ≤ 99`＋巢狀自我參照在設定載入期即拒（`extraPackages` 自我參照／未知 child／未知 package 全拒）；config 大小非攻擊者輸入。**裁定：穩健，不改。**
- **⑩ UDP flood 細節（`net/udp.ts`）**：relay：datagram 長度 11..MAX_UDP_DATAGRAM_BYTES 夾取、`flags.truncated` 即丟（MSG_TRUNC）、CRC/frame
   解碼失敗即丟、`type=0/1` 才轉發、`type=4` keep-alive 僅消費；src token 必須有效 **且** 存在同 authKey、源 IP 相符之存活 TCP session（防 24h 開放 relay tunnel／peer
   table 污染）；`peersByAuthKey` 上限 `MAX_UDP_RELAY_PEERS`（LRU 式掃帚）；per-key PPS 視窗 `maxUdpPacketsPerSec`；端點三元組（IP+port）
  同房間綁定（`findRoomForAuthKey`×2、頻道一致 roomId 一致）；自送目標即丟；`send()` 回 false → `udpSocketErrors++`。probe：per-IP PPS、IP 追蹤表上限＋sweep（unref）
  、255 B 夾取。**裁定：閉環，不改。**
- **⑪ `adminCli` 覆核**：`stats` 之內插識別子僅來自 11 個字面量呼叫點＋`/^[A-Za-z_][A-Za-z0-9_]*$/` 防禦縱深；`set-title` 控制字元 regex 拒絕＋1..32
   字元；`rename-char` code-point 2..24＋CP950 可編碼性（`#149`）；`requireInt` `^[+-]?\d+$`＋`Number.isSafeInteger`；全庫**零**字串拼接進
   SQL（皆 `.query("…?".run(...))` 參數化）；`backup-db`（`VACUUM INTO`）拒絕覆寫＋`:memory:`＋控制字元路徑。**裁定：可信，不改。**
- **⑫ `releaseSql`／`runMigrations`**：**`releaseSql` 非本庫符號**（全庫 grep 0——應為前輪口述之泛指「發行版 SQL 執行面」）；`runMigrations()`（`database.ts:337`）
  ：`hasColumn`（identifier regex 白名單＋`PRAGMA table_info`）＋`IF NOT EXISTS`＋`equip_slot_v2` transaction＋`schema_version` 自動升級，
  全冪等；`PRAGMA busy_timeout=5000`（clamp 100..60_000）、`foreign_keys=ON`、DB 檔 0600（`tightenPermissions`，含 -wal/-shm）。文件宣稱 22
   個執行期 `idx_*` 與 `SCHEMA_VERSION=3` 與實機一致（`#146` 重驗）。**裁定：正確，不改。**
- **⑬ `stripControlChars` 呼叫鏈**：helper（`util/text.ts:69`）6 處直接呼叫（market keyword `:213`／room pwd `:589`／guild
   search `:827`／`:873`／shop coupon `:943`＋`codePointLength` 鏈／social）＋119+ inline `replace(/[\x00-\x1f\x7f]/g, "")` 站點（房 title/pwd、
  自訂稱號、guild post/notice/intro/tag、memo、`/ban` reason、coupon 鄰接、login id/pwd）——#149 裁定 inline 與 helper 逐 byte 相同且站點皆緊接
   trim/slice/filterChat 鏈；outbound chat 內容不存入 DB／不進 logger 前皆已消毒（`createLogger` `controlChars` 消毒）。**grep 複掃遺漏：0**（`common.ts` GM
   指令 payload、`social.ts` 邀請 `pendingGuildInvite`／memo body、`market.ts` custom_text 皆在消毒或唯讀路徑）。**裁定：覆蓋完整，不改。**

**結論：13/13 全部裁定「非缺陷／刻意設計／已守衛」——0 src／0 test 變更；現行值與 `#150` 完全一致（448 pass／2,325,929 expects／12 檔；coverage 不變 94.42% line／97.06%
 function；DA:0 1,404／20）。** **CI**：docs-only commit（`#151`）——以該 commit 之 CI 綠為準（文件不回填自身 run id）。

**文件同步**：README／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09`（戳記範圍）／本文件 #151
段（§A／§B／§C／現行值速覽／目錄）、`EXHAUSTIVE_INVENTORY` #151 row／文件維護紀錄／§H 測試列／行 5–6。
### 第七十四輪 Login UDP 窮盡盤點＋Phase 227 實作（`#152`）

**背景**：使用者指示——「仔細再三交叉確認來盤點 Server 的 Login 的 UDP
部分總共有哪些未知的部分和有疑慮的部分和硬編碼和缺失未實作的部分。竭盡所能把它們全都徹底弄清楚並仔細實作完整。」
**本輪＝CA.exe.c 逐行源碼裁定（`CA.exe.c` 796,228 行）＋針對 Login UDP 路徑之小幅實作（Phase 227）**。

- **① 未知 → 已釐清（源碼定案；完整紀錄於 `docs/packets/08_UDP_P2P_AND_SYNC.md` §3.0–3.6／§6.1／§6.4）**：
  1. **`HasFlag(25)` 判定來源**（`CStage::sub_4DB353` 重送節流／`sub_4DB7C8` op5 計數／`sub_4DB48D` C→S 365 發送皆以其把關）：`sub_6550AD(a1)`
      → `sub_654FE8(dword_921760, a1)`（`L530839`；`std::map<int,int>` 成員 `dword_921760+7`，鍵命中回 1、否則 0，`sub_46832D` 查找）；map
      僅由 `sub_65539A(this, N)`（`N→1`）寫入，**全部呼叫點都在 `sub_6553C1`**（`L531041`）——nation switch 逐行抄錄：**case 1（Korea，43 鍵）
     含 25**；**case 8（Taiwan，35 鍵：`2,1,0,6,8,9,15,16,13,12,24,26,27,17,28,38,29,23,35,42,30,41,10,46,47,48,51,52,62,55,66,36,61,59,64`）
     無 25**；case 2 Japan（11 鍵）／case 4 China（24 鍵）／case 0x10 English（4 鍵：`15,24,38,39`）皆無；thailand（32）落 `default` 且 `*this != 64`
      → **完全不寫入任何旗標**；vietnam（64，`default` 且 `*this == 64`，28
      鍵：`0,1,2,8,9,10,11,12,15,16,17,20,21,23,24,26,27,30,37,38,41,46,49,52,56,59,60,65`）→ 寫入含 **56**（Vietnam-only；S→C 369
      把關）**而不含 25**。nation id ← `sub_654DBB`（`_mbsicmp`：korea 1／china 4／japan 2／taiwan 8／english 16／thiland 32／vietnam 64，未知→16）
     ← **內嵌 `xml/init` PE 資源**（`CFxApp` init → `sub_655B05` → `sub_6560AA` → `sub_655CCB`
      → `CData::sub_6FC6F0(dword_974118, "xml/init")`，TiXmlDocument 解析 `<init><nation name="…">`＋多筆 `<info name attr0>`）
     。**檔案版載入器 `sub_655DFD`（`L531447`）全庫 0 呼叫點**（檔案參數／`init.xml` 後備分支不可達）——TW v34 旗標完全由 binary 內嵌 nation 決定，**不可由外部設定／init.xml
      翻轉**；`HasFlag(25) ≡ 0` 為客戶端硬保證。官方 KR 服務端是否實作過 `loginPort+1` 回應者，TW binary 無法證實。
  2. **Relay 端點下發源碼定案**（先前「relay 3850 vs 客戶端 loginPort+1 登錄」未解疑點）：`dword_8CE300`／`word_8CE304`（MTUDPPeer「relay 全域預設端點」，`.data`
      段原始位元組全 `00`）**全 binary 15 處引用皆讀取或 `&dword_8CE300` 傳給 `sub_6758FE` is-relay 比對，無任何寫入點** → TW 客戶端從不使用全域 relay（`sub_71EF60`
      於 `ip==0||port==0` 直接回傳 0，Relay 路徑惰性）。官方 TW 的 Relay 端點一律由 **S→C 137**（`0x0089`，`sub_51EE2C`→`sub_51DE10`，`CGameStage` S→C
      分派 `v11 = v3 - 137 == 0`）攜帶：`u32 randSeed, u32 roundId, u32 timeLimitSec, u32 suddenDeathSec, u8 isSuddenDeath, u32 relayIpv4_host, u16 relayPort, u8 myPeerId`＋`10 × (u8 hasPeer, [if≠0: 3 × (u32 ip, u16 port)])`。`relayIpv4_host` 以 **wire BE** 寫入 → 客戶端 `sub_722990` BE 讀取 → `sub_51DE10` 內 `htonl()` 存 `this+1936` → `sub_71E510` 建 `sin_addr` 時 **再 `htonl()` 一次 → 雙重 htonl 抵消**（`relayPort` 同理 BE→`htons`→`sin_port` 雙次抵消）——私服寫 `ipv4ToHostU32(ip)`（`a<<24|b<<16|c<<8|d`）BE 即正確（`127.0.0.1` 紙面驗算：`7F 00 00 01`）。私服（`maybeEmitMatchStart`）送 hostlong≠0 → 客戶端 `sub_675FC3` 註冊進 `this+8` 的 `MTUDPPeer` 表 → in-game UDP 走 **Relay（3850）**；10 個 slot 一律 `hasPeer=1, 3×零端點` → 客戶端跳過直連打洞。**`loginPort+1`（probe，flag 25 死）與 `publicIp:udpRelayPort`（S→C 137 下發，in-game 生效）為兩條互不相干 UDP 路徑，無衝突**——疑點裁定完畢。
  3. **S→C 369**（`0x0171`，`sub_52110A`）：Vietnam-only flag 56（case 1/2/4/8/0x10 皆無 56；僅 Vietnam default 分支含）→ TW 死碼；先 `sub_675F33`（銷毀 12
      個 `CUDPPeerClient` slot＋`this+1808` `CUDPPeerServer`＋清 byte 1956）再重跑 `sub_51DE10`——用於遊戲重入清空重建 Relay 狀態。私服不送（F-14 紋理）。
  4. **S→C 322／326 共用 `HasFlag(25)` 尾段**（`CStage` S→C 分派；322＝GameGuard 挑戰，客戶端先自動回 `C→S 363` 並 CP950 轉換挑戰字串；326＝天梯旗標，`u8 flag`）：
     尾段 `sub_7228C0(a2)` 讀 `u8 flag`→`sub_5CAF16`：`flag==2 → state=1`；`flag==1 → state=2＋清零 responses/attempts（this+6/this+5）＋`sub_675F79` 註冊 loginIp:loginPort+1 至 `dword_8D8EA8`＋立即 `sub_5CADEE` 發首個探測`；`flag==0 → state=0`。
  5. **`sub_653B88`**（`L529070`）：`sub_654DBB`（nation→id）**`switch` 靜態尾呼**——korea→949／japan→932／china→936／taiwan→950／vietnam（0x40）
     →1258／default→1252＝**nation→codepage**（`sub_6F08B0`，與 `HasFlag` 無關）。
  6. **`sub_655057` vs `sub_6550AD`**（兩個旗標 API 勿混用）：`sub_655057(a1) = (a1 & *(_DWORD*)dword_921760) != 0`（raw bitmask，~100+ 呼叫點，
     疑為 `<info attr0>` 位元集合）；`sub_6550AD(a1) = sub_654FE8(dword_921760, a1)`（map 查找回 1/0）——**UDP 路徑 HasFlag
      皆走後者**。`*(dword_921760)`（bitmask 本體）的寫入點在二進位中不可見（可能為 `CNewConfig` ctor 對照 `dword_8C9E6C/8C9E80` 常數表或 STL 內部），列為**未解疑點**（與 UDP 無關）
     。
  7. **`sub_5174ED`**（`L247393`，呼叫點 `CGameStage::sub_51E591`＝進對戰建 `CNetSyncMan` 開場）：`memset(this+10500, 0, 0x28)`
      後再次 `sub_675F79(dword_8D8EA8, loginIp, loginPort+1)`——**每次進對戰重複註冊 probe 端點**（`sub_71EF60` 先 `sub_675366` 查找後重建 `cHost`，無功能差異）
     ；`this+10500..10539` 為 per-slot sync-object 生存旗標區。
  8. **LOWORD 截斷**：`sub_5CADEE` 以 `LOWORD(v5) = *(_WORD*)(dword_8D2760+28) + 1` 推導埠——login TCP 埠以 **u16** 儲存、`+1` 不進位（65535→0 wrap）；私服
      probe 綁定埠由 `BNB_LOGIN_UDP_PORT`／`loginPort+1`（`config.ts`，`loginPort ≥ 65535 → wrap 0`）對齊 u16。
  9. **probe 無 auth 為設計**（僅埠探測＋per-IP PPS＋CRC；relay 才勾稽 TCP session）——非缺失；**probe vs relay 兩路徑互不相干**。
  10. **`myPeerId`（u8）雙重用途**：byte `1948` ① `sub_676434` 建 slot 時 `sub_6756E7(peer+128, byte1948)`
       → `peer+136 := 1000 × byte1948`（`CUDPPeerClient` keep-alive 門檻 ms；`CUDPPeerClient::sub_6756FB` 以 `Time - lastSeen ≤ 門檻` 閘控
       keep-alive 簿記）；② **C→S 148**（`L450247`）builder `sub_720A40(v5, *(u8*)(this+1948))` 回送作尾欄 u8 供伺服器辨識回報者。**TW 官方下發值未知**（slotIdx
       使槽位 0 門檻為 0 ms；常數則失去回報者辨識）——私服選 `slotIdx`（滿足 ②），TW 實機未驗證 ①。
- **② 有疑慮 → 已裁定**（每項皆有源碼佐證，非感覺）：
  1. **S→C 137 `myPeerId` 下發值**：見上 ⑩——私服選 slotIdx；TW 實機未驗證（文件化，不宣稱）。
  2. **`relayIpv4_host` 的 wire 位元組序**：紙面驗算 `127.0.0.1` → bytes `7F 00 00 01`（`ipv4ToHostU32`＋BE 寫入）正確；雙重 htonl 抵消，無 htonl 端序 bug。
  3. **`sub_71E860` 的內部語義**（原先文件宣稱「逐個送出 destroy 封包」）：**未證實，已刪除該敘述**——`sub_71E860`（`L708346`）實際行為：`v2 = this + 14`；
     先 `*(vtable+12)(this+14, -1)` 虛呼叫；對 `this+4..6` 鏈表（哨兵 `this+4`、起點 `this+6`、`sub_67D650` 取下一節）逐節點：若 `v3[7] != nullptr` 呼叫 `v3[7]`
      虛函數 `vtable[0](v5, 1)`；若哨兵 `i[4] != 0`，`sub_71E2C0(i[1])` 並重設鏈表為空哨兵；最後 `*(vtable+16)(v2)` 虛呼叫。**三個虛呼叫的語義（是否經網路送出 destroy、是否僅本地釋放）
     無法由本二進位靜態定案**；因觸發時表中僅有 `sub_675F79` 於 flag==1 時註冊的 loginIp:loginPort+1 探測端點，效果等同「取消探測端點註冊」。`packets/08 §3.2` 已同步改寫。
  4. **`§3.0` Korea 旗標枚舉誤列**（原文列舉 `65/66/28/29/26` 為 Korea 成員——實為 case 8/vietnam 成員）：已逐行抄錄 `sub_6553C1` 修正（見上 ①-1）。
  5. **`CCheckLadderRestrict` 歸屬**：`sub_5CADEE`／`sub_5CAF16`／`sub_5CAEB4` 皆為 `CCheckLadderRestrict`（`CObject, TSingleton`，
     單例 `dword_8D8EC0`）成員；節流驅動者為 `CStage::sub_4DB353`（讀 `dword_8D8EC0` 狀態欄位）——`packets/08 §3.1` 已精確化。
  6. **op2 srcPort 驗證**（`CLoginStage::sub_5D230F`／`CLoginStageChina::sub_5CD778` 逐位核對）：先驗 u16 長度==2（`sub_722920` 減 2 須為 0）、
     再驗 `*(_DWORD*)a3 == *(_DWORD*)(dword_8D2760+24)`（來源 IP == login IP）、
     再驗 `*(u16*)(a3+4) == (u16)(*(u16*)(dword_8D2760+28)) + 1`（來源埠 == loginPort+1，u16 環繞）——三者全過才 `sub_71E860`；`*(stage+1712)≠0`（China
      版 `this+1627`）才 `sub_48946F` 通知 UI 解除等待。私服 probe 僅綁定 port+1，非來源 IP/埠勾稽——**設計選擇**（flag 25 死、TW 永不發探測；私服 probe 供 smoke/HEALTHCHECK
      相容用途），文件化。
  7. **probe 回覆僅限 `u16_BE(5)` exact**（見下 ③）；**coalesced op5 逐幀各回覆並各佔 PPS**；**`MAX_PROBE_DATAGRAM_BYTES = 256`**；**CRC 合法但
      payload≠2-byte → 靜默忽略（不回覆、不計 malformed）**；**CRC 無效／截斷／越界／MSG_TRUNC → `bnb_udp_probe_malformed_total` 1:1 計數（不回覆政策不變）**。
  8. **`login_udp.port_mismatch` advisory**（`#152` 新增）：`loginUdpPort ≠ loginPort+1`（`loginPort ≥ 65535` wrap `:0`）→ 啟動 warn；
     loginPort=0（ephemeral 測試）靜默；stock TW flag 25 停用 → advisory 非 error。
- **③ 硬編碼 → 已外部化（Phase 227，唯一 src 常數變更）**：
  1. **`PROBE_SWEEP_INTERVAL_MS = 15_000`**（probe per-IP 追蹤表 1 秒窗 sweeper 間隔，此前僅測試可注入）→
      新增 **`rateLimits.udpProbeSweepIntervalMs`**：**`0`（僅 0）= 停用**；
     否則夾 **1_000..3_600_000**（clamp `readOptInt(…, 0, 3_600_000)`，`loadConfig` IIFE 與 JSON 雙路徑一致）；
     預設 **15_000**；`RateLimitConfig`／`DEFAULT_RATE_LIMIT_CONFIG`／`ALLOWED_RATE_LIMIT_KEYS`（34→**35**）／`config.example.json` 同步；
     adminCli `check-config` 輸出 `probeSweep=15000ms`；world-less `startUdpProbe` 回退 `PROBE_SWEEP_INTERVAL_MS = 15_000`（server.ts 線路一致；
     comment 明載）。
  2. **探測 op5 任意 payload 皆放大回覆**（`net/udp.ts` 此前 `op === 5` 即回覆，CRC 合法之 op5 長 payload 一樣回覆）→ **嚴格 `payload.length === 2 && op === 5`**；
     其餘 op5 幀靜默忽略（不回覆、不計 `malformed_total`）——與 CA.exe `sub_5CADEE` 只發 `03 00 05 <crc8>` 完全一致（防護網式收斂，零 TW 行為差異）。
- **④ 缺失未實作 → 已補（Phase 227）**：**`collectLoginUdpPortWarnings()`**（`config.ts`）：回傳陣列（currently 0–1 項）
  ——`loginUdpPort !== loginPort + 1`（含 `loginPort ≥ 65535` wrap 到 `:0` 特判）時產生 1 條 advisory 字串；`loginPort === 0`（ephemeral 測試）→
   回傳 `[]`（靜默）。`index.ts` 於 `collectInsecureConfigWarnings`
   之後逐條 `world.logger.warn("login_udp.port_mismatch", { message })`；`tests/e2e_server.test.ts` Phase 227 +4 例：① world-less probe
   對 `03 00 05 a6` 回覆 `03 00 02 b3`、③ op5 長 payload 靜默、④ coalesced op5 幀逐幀各回覆、⑤ `udpProbeSweepIntervalMs: 0` 不建 sweep timer／`1`
   夾到 `1_000`；⑥ `collectLoginUdpPortWarnings` 三態（對齊靜默／發散 warn／wrap/ephemeral 邊界）
  。**實作檔案**：`src/net/udp.ts`、`src/config.ts`、`src/data/externalConfig.ts`、`src/server.ts`、`src/index.ts`、`src/tools/adminCli.ts`、`config.example.json`、`tests/e2e_server.test.ts`（+4
   例 Phase 227）、`tests/defensive_branches.test.ts`（Phase 217 NaN 補鍵）、`tests/protocol_inventory.test.ts`（34→35 鍵 parity）。
- **⑤ 驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **452 pass／0 fail／2,325,956 expects／12 檔**（72.61 s；+4 例 vs `#151`）；coverage（lcov
   重生）**94.43% line（23,785/25,189）／97.06% function（1,355/1,396）／files＝38**（新增 67 行 src 全數覆蓋——LF 25,152→25,189／LH 23,748→23,785；DA:0
   維持 **1,404 行／20 檔**）；src LOC **37,010 → 37,077**（+67；11 files／+320−25）／test LOC **52,195 → 52,323**；e2e **46,867 → 46,993**
   行（7,997 `expect(`）；prom 維持 **44** `# TYPE`；`check-config config.example.json`
   → `relayPeers=8192(ttl=60000ms,sweep=15000ms,trackers=16384,probeSweep=15000ms)`。
- **⑥ 實機冒煙 PASS**（全新臨時實例 ports `18850`-`18854`／`18870`-`18874`，2026-12-12）：UDP
   探針 `030005a6`→`030002b3`；`BNB_LOGIN_UDP_PORT=18899`（loginPort=18870）→ `login_udp.port_mismatch` advisory 正確 warn；預設對齊 +1 靜默；
  SIGTERM 乾淨停機、埠全關、臨時 DB 已刪。

**結論**：Login UDP 面之「未知／疑慮／硬編碼／缺失未實作」全數徹底弄清；可實作者（op5 exact-payload 閘、sweep
外部化、port-mismatch advisory）已實作並附 e2e 守衛；其餘未知皆為**設計性**（probe 無 auth、Relay 唯一傳輸）
或**環境性**（Windows 實機、TW 官方 Relay 實際下發值、KR 服務端是否回應 op5），非缺失；**TW 官方行為不宣稱**。**CI**：
commit `644fb30`（feat，11 files／+320−25）→ **CI run `48995874835` success**（push 後回填）。

**文件同步**：README／`server/README.md`／FINAL_AUDIT_REPORT／SERVER_AUDIT／`packets/09` 新增 #152 戳、本文件 #
152 段（§A／§B／§C／現行值速覽／目錄）、`EXHAUSTIVE_INVENTORY` #152 row／文件維護紀錄／§H 測試列／§I-2 e2e
行數、`packets/08` §3.0–3.6／§6.1／§6.4 全面補述及修正（Korea 旗標枚舉逐字核對、`sub_71E860` 未證實之「送出
destroy」敘述刪除、`CCheckLadderRestrict` 歸屬精確化）。

---
