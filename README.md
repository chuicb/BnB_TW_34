# BnB TW v34（爆爆王 Crazy Arcade）伺服器重寫專案

> 非官方、逆向工程重構的 **爆爆王（Crazy Arcade / BnB）Taiwan v34** 私服伺服器（TypeScript 7.1 + Bun 1.4.5 + SQLite），目標為與原始 `CA.exe` 客戶端**位元級相容**的協議實作。本專案與 Nexon／Beanfun 官方沒有任何關聯，僅供互通性研究與 preservation 用途。

## 目錄結構

| 路徑 | 內容 |
|---|---|
| `CA.exe`、`CA.exe.c` | 原始 TW v34 客戶端二進位與其 `CA.exe.c` 參考反編譯碼（IDA Hex-Rays v9.5.0.261026，僅供對照） |
| `Fx.idx`、`Fx.idd.zip`、`CharTE.*`、`EmoTE.*`、`*.ssd`、`Cx*.fft`、`Map/*` | 原始客戶端資料檔（協定逆向與離線資產稽核的必要參考） |
| 根目錄 `*.ssd`（`csysstr`／`filterstr`／`fxdynimginfo`／`multisvr`） | 伺服器 `C→S 0` 熱同步與 `check-config` 交叉校驗所需原始資產（`BNB_ASSETS_DIR` 預設 `..`＝repo root；設空資料夾可停用；`server/data/multisvr.local.ssd` 由 `bun run make-multisvr -- --out data/multisvr.local.ssd` 再生）。Docker 映像以唯讀掛載 `/assets`（`docker-compose.yml` bind `../*.ssd`＋`Fx.idx`）提供同一資產 |
| `server/` | **伺服器本體**（原始碼、測試、Dockerfile、README）——使用說明見 [`server/README.md`](./server/README.md) |
| `docs/` | 封包規格文件（`docs/packets/00..10`）與 `SERVER_AUDIT.md`、`EXHAUSTIVE_INVENTORY.md` |
| `PACKET_PROTOCOL.md` | 封包協定總表（C→S 235／S→C 332 口徑） |
| `FINAL_AUDIT_REPORT.md` | 稽核總報告 |

## 快速開始

```bash
cd server
bun install
bun test            # 299 pass / 0 fail / 78,878 expects / 4 檔（2026-12-11 重驗，#115；#108–#114 為當時值）
bun run typecheck   # tsc --noEmit（strict）
bun run start       # 啟動 6 個服務（預設 127.0.0.1:3838..3850）
```

完整環境變數、設定白名單、GM 指令、Docker（非 root／read-only／cap_drop ALL）與部署說明：[`server/README.md`](./server/README.md)。

## 現況與限制（誠實聲明）

- **自動測試**：協定級 E2E（模擬 CA.exe 客戶端）全綠（299 pass / 78,878 expects / 4 檔（`#115` 新增 Phase 190：packets/03..07 opcode 交叉引用守護——每個 `C→S`／`S→C` 引用皆 ∈ 已文件 opcode；`#114` Phase 189：config.example.json↔ALLOWED_* 白名單守護——root/集合項全 ⊆ 白名單＋18/34/40/19/34 項數釘死；`#113` Phase 188：router gating sets ⊆ documented＋03/04 文件數值釘死；`#112` Phase 187：S→C opcode inventory 完整性守護——331 documented＋54 empty 空號清單＝1..381 全覆蓋；`#111` Phase 186：WorldMetrics↔prom parity；`#110` Phase 185：S→C 文件據守護）；`#108`：timer／socket-event／microtask 回呼異常隔離（TCP close/error/framing cleanup、queueMicrotask cleanupSession、stopAll 逐 session、idle sweep、orphan reaper、UDP relay sweep、metrics 500 paths）、`enqueueDispatch` FIFO 鏈次生失敗防護（`onError` reporter 拋錯不再吞掉後續封包）、`maybeEmitMatchStart` 先解析收件者再翻轉 `matchStarted`、`roomsByChannel` 空內層 Map 回收、`allocateUniqueNickname` CSPRNG 驗證化回退、`squareDominoes` 未點燃（`state ≠ 2`）chain 牆鐘 TTL（建立／延伸時寫入 `updatedAtMs`，逾 `DOMINO_STALE_TTL_MS`＝30 分鐘未點燃者由 `pruneExpiredDominoes` 一併回收、釋放 `MAX_DOMINO_CHAINS` 槽位；`state = 2` 仍由 `DOMINO_IGNITED_TTL_MS` 治理）；Phase 180 ×3＋Phase 181 ×2＋Phase 182 ×1＋Phase 183 ×2＋Phase 184 ×2 案例）；`tsc --noEmit` 0 錯誤；**孤兒掃除排程外部化**（`BNB_ORPHAN_REAP_INTERVAL_MS`／`server.orphanReapIntervalMs`，預設 `15000`、`0`=停用、`readOptInt` 0..86,400,000；只保留 liveness 欄位的匿名 `/health`——`/health` 的營運明細（uptime/sessions/rooms/activeMatches）於設定 `BNB_METRICS_TOKEN` 後需 Bearer 才能讀取，探針必要的 `status`／`protocolVersion` 固定開放）；CI action 全數以 commit SHA 釘選（`actions/checkout@11d5960a`／`oven-sh/setup-bun@0c5077e5`）；**實機啟動端對端探針 7/7 PASS**（2026-12-11 `#97` 再度新鮮實跑：ports 18630-18635／metrics 18690、臨時 DB `0600`、SIGTERM 乾淨停機、`/metrics?format=prom` 恰 43 個 `# TYPE`；`smokeProbe --json`：UDP 探針、4 個 TCP 服務握手 ver=34、`/health`、`/metrics`；`/metrics?format=prom` 恰 43 個 `# TYPE`（32 counters + 11 gauges；`bnb_udp_probe_malformed_total` counter＋`bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips` 2 gauges 新增），SIGTERM 乾淨停機，DB 即時實測 `0600`）；UDP Relay/Probe 四項營運上限（`rateLimits.{maxUdpRelayPeers,udpRelayPeerTtlMs,udpRelayPeerSweepIntervalMs,maxUdpProbeIpTrackers}`，預設 `8192`／`60s`／`15s`／`16384`）已外部化至 rateLimits JSON（`check-config` 可查）；probe 對畸形/截斷/CRC 無效 Datagram 1:1 計入 `bnb_udp_probe_malformed_total`（與 relay 對稱；不回覆政策不變）；Relay peer 表與 Probe per-IP 追蹤表 size 即時暴露為 `bnb_udp_relay_peers`／`bnb_udp_probe_tracked_ips` live gauges（`close()` 歸零）；type=4 keep-alive 與 per-peer 活動時間戳經二進位證據確認為 TW v34 write-only 死欄位，relay 消費不轉發安全；UDP Relay 現已以 **來源/目的 TCP session IP + 同房間** 雙重綁定且 `4096 B` 上限（outer frame 數無人為上限）；UDP Probe 對串接合併幀逐幀回覆（每幀各查 per-IP PPS 預算）；Relay 對 Datagram 尾端 CRC 無效/截斷位元組計入 `udpPacketsDropped`；啟動時 TCP/UDP 埠位碰撞（含 `/metrics` HTTP 埠；族感知——`::` 涵蓋雙棧、`0.0.0.0` 僅 IPv4）以 `RangeError` **fail-fast**（`src/index.ts` 印單行 `Configuration error:` 並 exit 1，取代不透明 `EADDRINUSE`／uncaught stack trace）；probe/relay 雙 socket 釘定 `binaryType=uint8array`，所有 MTUDPBase decoder 通過 **已入庫的確定性 fuzz／round-trip 性質測試**（`crypto_codec.test.ts` Phase 169：20,000 純隨機 Datagram＋20,000 突變／截斷／尾接＋`encode→decode` round-trip 每長度 1..254×8＝**42,032 案例**，xorshift32 固定 seed，**0 crash**；結構不變式（`consumedBytes == Σ(frame+2)`）全數斷言）；`normIp` 全小寫正規化（IPv6 大小寫不造成端點比對誤拒）；雙棧（`::`）實測 IPv4 客戶端經 `::ffff:a.b.c.d` 抵達且 raw 位址回送成功。
- **測試覆蓋率**（`bun test --coverage`，2026-12-11 `#108` 實測；`#109` 第三十一輪全新實跑數值不變）：全檔 **92.86% line / 96.03% function**（bun coverage 欄序為 `% Funcs | % Lines`；先前 #82-#84 段之「line/function」標籤對調，`#85` 更正；`#87` 刪除死匯出後數值微升至 93.58/95.70；`#96` 新增 Phase 168 共 13 項 UDP 對抗測試、`#99` 新增 Phase 169 確定性 fuzz、`#100` 新增 `.ssd` 讀取上限、`#101` 新增 capped sync-read util＋smoke body cap、`#102` 新增 ZIP/pack/decoder in-function caps、`#103` 新增 config MOTD/metricsToken bounds、`#104` 新增 chargeUrl userinfo rejection／chat filter compile cap 後插樁口徑 93.02/96.02；`#105` smokeProbe HELP_TEXT 字串行 +2（23,130/24,867、line −0.01%，functions 1,328/1,383 不變）、`#106` 新增 externalConfig catalog 條目上限（`MAX_EXTRA_SHOP_ITEMS`/`MAX_EXTRA_MAPS`/`MAX_EXTRA_PACKAGES`/`MAX_EXTRA_QUESTS`）、渲染器像素預算（`MAX_MAP_RENDER_PIXELS = 8192×8192`）、`MAX_FFT_TEXT_CODE_UNITS = 2048`、`MAX_SCALED_PIXELS = 64×1024×1024` 後插樁口徑 93.02%（23,153/24,890；functions 1,328/1,383 不變））；`net/udp.ts` 81.33→**90.82**% line，剩餘 29 行全數裁定為不可由 loopback 觸發之 kernel/OS 防禦分支（`#100` 以 lcov `DA:<line>,0` 精確重驗：117-118,170-171,173-174,178,180-184,278-279,444-446,448-450,456,458-459,463,465-469；見 `EXHAUSTIVE_INVENTORY` §F-16），`#107` 新增 Sprite v2 雙層合成 `MAX_SPRITE_PIXELS` 上限（`compositeLayeredSpriteV2AlignedFrames` 逐幀 canvas 先前由未驗證 int32 `hotX`/`hotY` 推導，四角 1×1 幀偏移 ±23,000 → ≈8.6 GB）、FX tile inline crop 越界預檢（同 `decodeSpriteV2Frame` 語義）、`composeAlignedFramesToSheet` cell·grid·`colsOpt` 驗證後插樁口徑 93.01%（23,169/24,911；functions 1,328/1,383 不變；`MAX_SPRITE_PIXELS` 現匯出）、`#108` 新增 timer／socket-event／microtask 異常隔離（TCP close/error/framing cleanup、`queueMicrotask(cleanupSession)`、`stopAll` 逐 session、idle sweep、orphan reaper tick、UDP relay peer sweep、metrics `/health`・`/metrics`・`/metrics?format=prom` 500 paths）、`enqueueDispatch` FIFO 鏈次生失敗防護（`onError` reporter 拋錯不再吞掉後續封包；session dispatch chain 永不 reject）、`maybeEmitMatchStart` 先解析收件者再翻轉 `matchStarted`、`roomsByChannel` 空內層 Map 回收、`allocateUniqueNickname` CSPRNG 驗證化回退（`u${accountId}_<rand>`，16 次嘗試上限）、`squareDominoes` 未點燃 chain 牆鐘 TTL（`updatedAtMs`＋`DOMINO_STALE_TTL_MS`＝30 分鐘；`pruneExpiredDominoes` 一併回收 `state ≠ 2` chain，Phase 184 ×2 案例）後插樁口徑 **92.86%**（23,279/25,068；functions 1,329/1,384，function 微升）——較 #107 下降 0.15pp 全為新增防禦性 catch 臂插樁成本（多數需故障注入方可觸發；`server.ts` 76.0→85.6%）；`bun test` 與 `--coverage` 兩種模式皆 291 pass / 0 fail（Phase 146 深度資產審計測試已調整為 30 s 逾時以容納插樁開銷）。`#110` 第三十二輪全新實跑（新增 Phase 185 協定文件 parity 守護，src 不變）：**294 pass / 0 fail / 78,315 expects / 4 檔**；coverage **92.86% line / 96.03% function**（23,279/25,068；files=37）不變；`docs/SERVER_AUDIT.md` 第三十一輪 timer 列 `metricsSweep(×2)` 誤植更正為 `maintenanceTimer`。`#111` 第三十三輪全新實跑（新增 Phase 186 WorldMetrics↔prom parity 守護，src 不變）：**295 pass / 0 fail / 78,385 expects / 4 檔**；config 鍵全量反查 0 死鍵；coverage 不變。`#112` 第三十四輪全新實跑（實機冒煙 7/7＋新增 Phase 187 S→C inventory 完整性守護，src 不變）：**296 pass / 0 fail / 78,389 expects / 4 檔**；S→C 331/54/381 文件算術首次機器閉合。`#113` 第三十五輪全新實跑（C→S 文件數值口徑修正——`03`/`04` 引言 89/120→90/121 紀錄；新增 Phase 188 gating-sets 守護，src 不變；env 52=52 複驗；實機冒煙 7/7）：**297 pass / 0 fail / 78,439 expects / 4 檔**。`#114` 第三十六輪全新實跑（沙箱 git 中繼資料損毀→`fetch`＋hash-object 對帳 106/106 後 reset 修復；bun/node_modules 重建；新增 Phase 189 config↔白名單守護，src 不變；實機冒煙 7/7）：**298 pass / 0 fail / 78,621 expects / 4 檔**。`#115` 第三十七輪全新實跑（opcode 交叉引用審計 0 dangling＋Phase 引用審計 0 缺漏；新增 Phase 190 交叉引用守護，src 不變；實機冒煙 7/7）：**299 pass / 0 fail / 78,878 expects / 4 檔**。
- **無 Windows 實機驗證**：CA.exe 端對端渲染／GUI 行為未驗證；僅協定級與逆向靜態對照。
- **官方營運資料**：道具／商店／任務目錄為重建／示範資料，非官方正式值；`.ssd` 官方簽章驗證不存在（僅結構與 CRC 檢查）。
- **外部契約**：SSO／金流／官方 IdP 無法補齊（無金鑰）；Beanfun 為本機 dev 預設。
- **客戶端信任模型**：部分 C→S 語意（如競速計數器、地面狀態驗證）客戶端本就不授權伺服器權威，屬刻意限制（見 `docs/EXHAUSTIVE_INVENTORY.md` §I）。
- 本儲存庫包含原始客戶端二進位僅為逆向與互通性研究目的；重新散布前請自行評估當地法律。

## 稽核與盤點

- `docs/EXHAUSTIVE_INVENTORY.md`：全部未知／有疑慮／硬編碼／缺失項目之盤點與修復紀錄（含 2026-12-10 FK pragma／chmod 0600 修復）。
- `docs/SERVER_AUDIT.md`：逐項稽核紀錄。
- CI：`.github/workflows/ci.yml`（push/PR 跑 typecheck + 測試；`actions/checkout`／`oven-sh/setup-bun` 以 commit SHA 釘選；workflow 最小權限 `contents: read`＋同 ref concurrency 取消過時執行）。
