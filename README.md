# BnB TW v34（爆爆王 Crazy Arcade）伺服器重寫專案

> 非官方、逆向工程重構的 **爆爆王（Crazy Arcade / BnB）Taiwan v34** 私服伺服器（TypeScript 7.1 + Bun 1.4.5 + SQL
> ite），目標為與原始 `CA.exe` 客戶端**位元級相容**的協議實作。本專案與 Nexon／Beanfun 官方沒有任何關聯，
> 僅供互通性研究與 preservation 用途。

## 目錄結構

| 路徑 | 內容 |
|---|---|
| `CA.exe`、`CA.exe.c` | 原始 TW v34 客戶端二進位與其 `CA.exe.c` 參考反編譯碼（IDA Hex-Rays v9.5.0.261026，僅供對照） |
| `Fx.idx`、`Fx.idd.zip`、`CharTE.*`、`EmoTE.*`、`*.ssd`、`Cx*.fft` | 原始客戶端資料檔（協定逆向與離線資產稽核的必要參考）；**`Map/*` 圖素不入庫**（官方客戶端自備；`Fx.idd.zip` 內含 `Map/` 素材 `Fx.idd` 113,797,734 B） |
| 根目錄 `*.ssd`（`csysstr`／`filterstr`／`fxdynimginfo`／`multisvr`） | 伺服器 `C→S 0` 熱同步與 `check-config` 交叉校驗所需原始資產（`BNB_ASSETS_DIR` 預設 `..`＝repo root；設空資料夾可停用；`server/data/multisvr.local.ssd` 由 `bun run make-multisvr -- --out data/multisvr.local.ssd` 再生）。Docker 映像以唯讀掛載 `/assets`（`docker-compose.yml` bind `../*.ssd`＋`Fx.idx`）提供同一資產 |
| `server/` | **伺服器本體**（原始碼、測試、Dockerfile、README）——使用說明見 [`server/README.md`](server/README.md) |
| `docs/` | 封包規格文件（`docs/packets/00..10`）、`SERVER_AUDIT.md`、`docs/AUDIT_LOG.md`、`docs/EXHAUSTIVE_INVENTORY.md` |
| `PACKET_PROTOCOL.md` | 封包協定總表（C→S 235／S→C 332 口徑） |
| `FINAL_AUDIT_REPORT.md` | 稽核總報告（Phase 176／177 主體；逐輪戳記見 `docs/audit/FINAL_AUDIT_REPORT_STAMPS.md` §A） |

## 快速開始

```bash
cd server
bun install
bun test            # 850 pass / 0 fail / 2,339,686 expects / 15 檔（2026-12-14 `#168` 現行值；assert 數會隨文件一致性檢核而變動）
bun run typecheck   # tsc --noEmit（strict）
bun run start       # 啟動 6 個服務（預設 127.0.0.1:3838..3850）
```

完整環境變數、設定白名單、GM 指令、Docker（非 root／read-only／cap_drop ALL）與部署說明：[`server/README.md`](server/README.md)
。

## 現況（2026-12-12，`#152` 後）

- **自動測試**：協定級 E2E（模擬 `CA.exe` 客戶端）全綠——
  **452 pass / 0 fail / 2,325,956 expects / 12 檔**（`tests/` 12 檔、52,323 行；
  `#152` 新增 Phase 227 守衛（`e2e_server.test.ts`：op5 精確 payload 閘／coalesced bogus+good／
  `udpProbeSweepIntervalMs` 旋鈕／`collectLoginUdpPortWarnings`）；
  `#151` 為零 src／零 test 變更裁定輪；`#150` 新增 Phase 228 守衛；`#149` 新增 Phase 227 守衛（
  `defensive_branches.test.ts`；與 `e2e_server.test.ts` 的 Phase 227 同號、不同檔）。
- **測試覆蓋率**（`bun test --coverage --coverage-reporter=lcov`，2026-12-12 `#152` 實測）：
  全檔 **94.43% line（23,785/25,189）／97.06% function（1,355/1,396）**，files＝38；
  lcov `DA:0`（未覆蓋行）維持 **1,404 行／20 檔**（`#152` 新增 67 行 src 皆有測試覆蓋，DA:0 不變）。
- **實機冒煙**（2026-12-12，全新臨時實例 ports `18850`-`18854`／`18870`-`18874`）：PASS
  （`#152`：probe `030005a6` → `030002b3`；`BNB_LOGIN_UDP_PORT=18899`（loginPort=18870，≠ loginPort+1）→
  `login_udp.port_mismatch` warn 正確記錄、預設對齊（+1）時靜默；SIGTERM 乾淨停機；臨時 DB 已刪）。
- **原始碼**：src LOC **37,077**（39 檔；`#152` 本輪有 src 變更：probe exact-payload 閘＋
  `rateLimits.udpProbeSweepIntervalMs` 外部化＋`collectLoginUdpPortWarnings` 啟動 advisory）；
  test LOC **52,323**。
- **文件**：逐輪稽核紀錄見 `docs/audit/FINAL_AUDIT_REPORT_STAMPS.md`（§A＝`FINAL_AUDIT_REPORT.md` 戳記／§B＝`packets/09` 現行數值覆
  核戳記／§C＝`SERVER_AUDIT.md` 再驗段；最新在各節最上）；
  逐項追蹤主體見 `docs/SERVER_AUDIT.md`（`FINAL_AUDIT_REPORT.md` 保留 Phase 176／177 主體）、
  `docs/EXHAUSTIVE_INVENTORY.md`
  （§A–§I 盤點總表，§G 輪次表、§H 重驗清單）。
- **CI**：`.github/workflows/ci.yml`（push/PR 跑 typecheck + 測試；action 以 commit SHA 釘選；
  `contents: read`；同 ref concurrency 取消過時執行）。

## 現況（2026-12-12，`20dee91` 整理後）

> 上節 `#152` 戳值保留不動；本節只追加本整理輪實測現值（md 重組＋server import 值循環清零；文件維護紀錄見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目）。

- **自動測試**：不變——**452 pass / 0 fail / 2,325,956 expects / 12 檔**（`20dee91` 兩次本地重跑，CI run `49044820983`／`49045068776` success；測試檔零變更，`tsc --noEmit` 0 錯誤）。
- **測試覆蓋率**（2026-12-12 重生）：全檔 **94.54% line（23,815/25,190）／96.54% function（1,366/1,415）**，files＝43；lcov `DA:0` **1,375 行／21 檔**。
- **原始碼**：src LOC **37,143**（**44 檔**；test LOC 52,330）；server import value 循環（含 handlers）**0**；新增 `src/protocol.ts`、`handlers/inventorySync.ts`／`balancePush.ts`／`roomBroadcast.ts`，
  `codec/clientLimits.ts` 擴充 TW v34 id 定義域；`packArchive.ts` deep audit 惰性載入。
- **文件**：全庫 **34 檔 md、336 連結 0 斷鏈、34/34 皆被引用（零孤立）**；歷史戳記不改寫。
- **實機加驗**：`bun run admin -- check-config config.example.json` → `Config OK`（`fxAssets` 12/12）；實機冒煙 **7/7 PASS**（全新臨時實例，臨時 DB 已刪；`MAINTENANCE_LOG.md` 最新條目有完整埠號與明細）。
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker 未實跑）不變——見下節。

## 現況（2026-12-13，竭盡式全庫複核後）

> 上節 `20dee91` 戳值保留不動；本節只追加本複核輪實測現值（未知／疑慮／硬編碼／缺失四類全量重驗；詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目）。

- **自動測試**：**453 pass / 0 fail / 2,330,515 expects / 12 檔**（2026-12-13 第五輪新增 Phase 42 交換稅例；`tsc --noEmit` 0 錯誤）。
- **測試覆蓋率**（2026-12-13 第五輪 lcov 重生）：**94.54% line（23,857/25,234）／96.54% function（1,367/1,416）／files＝43**；lcov `DA:0` **1,377 行／21 檔**。
- **原始碼**：src LOC **37,228**（**44 檔**；test LOC **52,485**）；`bun install --frozen-lockfile` ✓（29 packages）。
- **機器掃描結論**：`TODO/FIXME/HACK/placeholder/stub/as any/@ts-ignore/eslint-disable/Math.random` 全庫 **0**；空 `catch {}` **58 處皆具明確失敗處置**（無靜默吞錯）；exported 符號交叉引用 **0 死代碼**；`.u8/.u16/.u32` 非零字面全數為具註解之 sentinel／協定常數（4 處裸 sentinel 已補註解）。
- **config／metrics／DB 維度**：`ServerConfig` 51 鍵全數實際讀取；`config.example.json` 全部鍵全落 `ALLOWED_*` 白名單（`check-config` → `Config OK`，`fxAssets` 12/12；`economy` 現行 41 鍵含新增 `exchangeTaxBps`，`protocol_inventory` 守衛逐鍵機械驗證白名單收錄）；metrics 33 counter 全數有 `metrics.<name>` 命中、`# TYPE` 44＝11 gauge／33 counter（Phase 186 守衛）；`schema.sql` 18 表／20 索引。
- **文件**：全庫 34 檔 md、342 條相對連結全部可解析、34/34 被引用（零孤立）；coupon `S→C 205` 錯誤碼已對照 `CA.exe.c` `sub_588A62` 逐 case→字串映射完整化註解（`99=ErrorCoupon`），行為不變。
- **修正**：4 處註解補充（`shop.ts` coupon 錯誤碼文件／`lobby.ts` `sub_4D185E case 5`／`room.ts` `sub_5C6916 case 6`／`social.ts` memo-list `code==15`）；**新增缺陷 0**。
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker 未實跑／無 LICENSE 檔）不變——見下節。

## 現況（2026-12-13，第六輪竭盡式全庫複核＋選服分頁籤修復後）

> 上節戳值保留不動；本節只追加本輪實測現值（未知／疑慮／硬編碼／缺失未實作四類全量重驗；詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目）。

- **自動測試**：**464 pass / 0 fail / 2,330,945 expects / 13 檔**（`tsc --noEmit` 0 錯誤；13 檔與上輪 `9464650` 一致，本輪零測試碼變更，僅重跑確認）。
- **測試覆蓋率**（本輪 lcov 重生）：**94.56% line（23,946/25,323）／96.55% function（1,372/1,421）／files＝44**；lcov `DA:0` **1,377 行／21 檔**。
- **原始碼**：src LOC **37,413**（**45 檔**；test LOC **53,015**，e2e LOC **47,442**）；`bun install --frozen-lockfile` ✓（29 packages）。
- **修復**：① `docs/packets/02_SHARED_STRUCTS.md` 上輪新增區塊被插入 SmartStream 表格中間導致表格斷裂——已移至文末獨立節並將表格復原為完整連續表格；② 同 commit 系列內 `9464650`（選服分頁籤）未同步的現行值文件區塊全部更新。
- **機器掃描結論（全數重驗，與上輪一致＝零新缺陷）**：`TODO/FIXME/HACK/placeholder/stub/as any/@ts-ignore/eslint-disable/Math.random` 全庫 **0**；全空 `catch {}` **21 處**（註解樣式，資源關閉競態／best-effort rollback／選用資產名稱解析；無任何靜默吞錯）；exported 符號交叉引用 **0 死代碼**；非零數字 `.u8/.u16/.u32` 字面全數為具註解之 sentinel／協定常數；機密／外部端點寫死 **0**。
- **config／metrics／DB 維度**：`ServerConfig` 全數實際讀取；`config.example.json` 全部鍵全落 `ALLOWED_*` 白名單（`check-config` → `Config OK`，`fxAssets` 12/12）；metrics 33 counter 全數被引用、`# TYPE` 44＝11 gauge／33 counter；`schema.sql` 18 表／20 索引。
- **S→C 已發送 opcode**：**204**（`withOpcode(N)` 唯一字面值 **193**（不含 `tools/smokeProbe.ts` 之 C→S 探針 `0`；`61504f1` 新增 `289`、`f71b401` 新增 `335/336/338`）＋ 11 個變數 opcode 呼叫點）；204/204 皆有文件列舉，缺漏 0。
- **文件**：全庫 **34 檔 md**（tracked；原文「46 檔」係誤計入 `server/node_modules/` 12 個相依套件 README——**第九輪勘誤**），連結現行值 **350 條（126 檔案＋224 錨點）0 斷鏈**（第九輪 tracked 重測）；repo-wide markdown 表格 pipe 審計 **0 偏差**。
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker 未實跑／無 LICENSE 檔）不變——見下節。

## 現況（2026-12-13，第七輪全新攻擊面重掃後）

> 上節戳值保留不動；本節只追加本輪實測現值（刻意不沿用前六輪結論，改以往輪未深入之攻擊面逐類重掃；詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第七輪條目）。

- **自動測試**：`bun test` **464 pass / 0 fail / 2,330,945 expects / 13 檔**（本輪零測試碼變更，重跑確認）；`tests/protocol_inventory.test.ts` **22 pass / 910 expects**；`tsc --noEmit` **0 錯誤**。
- **供應鏈**：**本輪實跑 `bun audit` → No vulnerabilities found（28 packages）**；CI `9d02c03`／`c9c8f69` 皆 `success`（runs `49067405594`／`49067577898`）。
- **全新角度掃描結論（零 src 缺陷）**：SQL 注入 0（`ORDER BY` 白名單／`${table}` 識別字守衛／LIKE `escapeLike`／`json_each(?)` 參數化）；Lucci/Cash 扣款 17 處呼叫點全數位於 `db.transaction` 內（餘為 GM 管理員路徑）；zip/pack 解壓上限齊全（`maxOutputLength`／中央目錄 16 MiB／member 256 MiB）；regex 巢狀量詞 **0**；`/metrics` 授權＝SHA-256＋`timingSafeEqual`（loopback 預設；非 loopback 缺 token 為啟動警告、非硬性拒絕——如實描述）；全空 `catch {}` **21 處、無註解 0、靜默 0**；線協定遮罩常數與 `CA.exe.c` 逐一對照一致（`0xA569`/`0x5A`/`0x96CA5395`/`0x71B18589`／`MAX_RX_PACKET_LEN=0x1FFFE`）。
- **變更**：`server/.dockerignore` 新增 `.git`；`docs/` 兩處「#152 現行值」舊標改「#152 為當時值」（數字與歷史保留）；`MAINTENANCE_LOG` 新增第七輪條目（並修正該條目兩處表述）。**零 `src/`、零 `tests/` 變更。**
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker 未實跑／無 LICENSE 檔）不變——見下節。


## 現況（2026-12-13，第八輪全新角度再掃後）

> 上節戳值保留不動；本節只追加本輪實測現值（第八輪刻意再換一組全新檢查角度；詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第八輪條目）。

- **自動測試**：`bun test` **464 pass / 0 fail / 2,330,945 expects / 13 檔**；`tests/protocol_inventory.test.ts` **22 pass / 910 expects**；`tsc --noEmit` **0 錯誤**。
- **全新角度結論（零新缺陷）**：UDP 中繼全路徑審計（token＋來源 IP 雙驗、peer 表上限＋TTL sweep、同 room 轉發、PPS 視窗、CRC 界檢、例外隔離）；密鑰落盤面 0（logger/console 無 password/token/authKey）；輸出有界性（dispatch FIFO ≤256、聊天/速率滑動視窗、packet 讀取界檢）；`adjustLucci` clamp ±MAX_U32＋SQL `MIN/MAX(0)` 雙保險、所有 `LIMIT ?` 經 `clampInt`；路由器 235 個 `case` 標籤機器審計（200 群組，全部為處理器或文件化 NO-OP；0 個未文件化靜默 opcode）；依賴鎖檔（integrity hash＋npmjs registry＋0 個 lifecycle script）；測試自檢（0 skip／0 tautology／0 weaken）；文件連結重測：「tracked 相對連結 334 條」應為 **126 檔案連結＋224 錨點連結（共 350 條）0 斷鏈**（第九輪統一口徑）；repo 機密樣式掃描 0。
- **變更**：`docs/inventory/MAINTENANCE_LOG.md` 新增第八輪條目。**零 `src/`、零 `tests/`、零行為變更。**
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker 未實跑／無 LICENSE 檔）不變——見下節。


## 現況（2026-12-13，第九輪全新克隆可重現性驗證後）

> 上節戳值保留不動；本節只追加本輪實測現值（第九輪聚焦最終可重現性／穩定性／自述一致性；詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第九輪條目）。

- **全新克隆可重現性**：`git clone --depth 1`（HEAD `bb95f57`）→ `bun install --frozen-lockfile`（bun 輸出「Checked 8 installs across 29 packages」；lockfile 28 套件條目、全 integrity、全 npm registry）→ `tsc --noEmit` **0 錯誤** → `bun test` **464 pass／0 fail／2,330,945 expects／13 檔**（克隆已刪除）。
- **測試穩定性**：本次連續 2 次重跑（連同先前 5+ 次與 fresh clone）皆全綠；e2e 埠號全部 ephemeral，無固定埠依賴、無 flake 跡象。
- **錯誤勘誤（誠實更正）**：「全庫 46 檔 md」係誤計入 `server/node_modules/` 12 個相依套件 README；以 `git ls-files '*.md'` tracked 口徑重測＝**34 檔 md；126 檔案連結＋224 錨點連結（共 350 條）0 斷鏈**（第九輪值；第十輪後為 352 條，亦 0 斷鏈）；修正：`README.md` 第六輪節、`server/README.md` 第六輪節、`MAINTENANCE_LOG` 第六輪條目加「第九輪勘誤」註記。
- **其餘全新檢查（零缺陷）**：路由器 235 `case` 標籤 **0 重複**（`noFallthroughCasesInSwitch` 編譯期強制）；`clampInt`/`parseIntEnv`/`parseFloatEnv` NaN/Infinity 不可入庫；登入/註冊軌跡（每 IP 失敗視窗、dummy-hash 防枚舉、2P 先驗證再踢線、rename card 原子消耗＋回滾）複核一致；`setInterval` 全數 `unref()`；`check-config` → `Config OK`（`fxAssets` 12/12）；`.git` ≈107 MB（客戶端資產刻意入庫；garbage 0）。
- **變更**：文件勘誤＋現況段（`README.md`、`server/README.md`、`MAINTENANCE_LOG.md`）。**零 `src/`、零 `tests/` 變更。**
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker 未實跑／無 LICENSE 檔）不變——見下節。

## 現況（2026-12-13，第十輪 GM/離線工具鏈深讀＋1 項真實修正）

> 上節戳值保留不動；本節只追加本輪實測現值（第十輪聚焦 adminCli/GM 工具鏈、交易原子性、IP 正規化；詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十輪條目）。

- **修正（真實缺陷）**：`adminCli reset-password` 過去只防過長（>128），未防過短——GM 可把帳號密碼重設為 1 字元，低於伺服器登入強制的 `minPasswordLength`（Docker 預設 8）。現已於重設前讀取與運行中伺服器一致的設定（`BNB_MIN_PASSWORD_LEN` ＞ `BNB_CONFIG_FILE` ＞ 預設）並拒絕低於政策的密碼。HELP 文字同步標注。
- **無缺陷確認**：交易結算（C→S 100）於單一 SQLite 交易內重驗全部 offered 道具（item_id/數量/裝備/過期/所屬）＋雙方 Lucci 餘額與 `MAX_U32` 上限；先刪後加防堆疊併單；超過 `maxInventoryItems` → 整體 rollback；聊天/whisper/megaphone 全過 `stripControlChars`＋長度 slice＋滑動視窗限流；`normIp` 雙形 `::ffff:` 展開＋括號去除＋大小寫統一（TCP↔UDP 比對不可能因格式放行/誤擋）；`maxConnections`／`maxConnectionsPerIp` 於 `open` 即拒絕；Prometheus 僅固定 `service` 標籤（無 PII／無基數爆炸）；text/JSON 日誌皆防單行 log 注入。
- **GM/離線工具其餘命令覆核**：`give-lucci` 刻意不限量（offline 修復工具；遊戲內 `/lucci` 有 `gmMaxGrantAmount` 上限）；`ban` hours clamp；`send-memo` 100 匣上限（`--force` 顯式）；`give-item`／`create-coupon` 皆 clamp；全命令參數化 SQL；`delete-account` 拒絕 guild master；`backup` 為 `VACUUM INTO` 原子快照。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **464 pass／0 fail／2,330,945 expects／13 檔**（~88 s；全量重跑無回歸）；`bun audit` **0 漏洞／28 packages**；`protocol_inventory` 隨全量 22 pass／910 expects。
- **變更**：`server/src/tools/adminCli.ts`（防禦性檢查＋HELP 註解）＋文件。協定行為不變。
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker 未實跑／無 LICENSE 檔）不變——見下節。

## 現況（2026-12-13，第十二輪 Dockerfile HEALTHCHECK 強化＋.env.example 開發預設警示＋全庫再複核）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十二輪條目）。

- **Dockerfile HEALTHCHECK 修正（真實缺陷，小）**：內嵌 `bun -e` 探針之 `/health` fetch 先前無錯誤處理——當 metrics server 不可達時，fetch 丟出例外、以未捕獲 `TypeError` 終止（Bun 當下仍以 exit 1 判定失敗，但輸出含 stack trace，且依賴未文件化之 crash 退出碼）。已改為 `.catch(() => null)`＋`!r || !r.ok` → clean `process.exit(1)`。**原樣重驗（本次真實實例，2284x 埠段）**：健康實例 exit 0；TCP 關閉 exit 1；UDP probe 關閉 exit 1；metrics 埠關閉 → 修正後 clean exit 1（無 stack trace）。`docker build`/compose 仍不宣稱（sandbox 無 docker daemon）。
- **`.env.example` 開發預設警示**：檔頭新增「DEVELOPMENT defaults」警示區塊——明示其與 `server/Dockerfile` 生產預設（`MIN_PASSWORD_LEN=8`／Argon2id `19456 KiB`/`2`／auto-register off／beanfun auto-login off／welcome coupon off）之對照；`BNB_AUTO_REGISTER`／`BNB_MIN_PASSWORD_LEN=1` 逐行補 WARNING；合併重複之 `BNB_CHARGE_URL` 註解。**零行為/設定鍵變更**。
- **全庫再複核（零新缺陷、零 src/test 行為變更）**：無 shell-out／`eval`／`new Function` 呼叫點；`writeFileSync` 僅 admin CLI／`makeMultisvr` 明確 outPath；`compileChatFilter` 已界限（≤512 terms／≤32 KiB／escaped alternation）且所有 filter 輸入先 `stripControlChars`＋長度 slice；SQL 字串插值僅 2 處且皆有白名單/clamp 防線；後綴 `.get(...)!` 型非空斷言 **0** 命中（約 200 處 `x[i]!` 全數落在陣列索引已知界限之型別慣用，`noUncheckedIndexedAccess` 下必要）；定時器 23 處全數有 try/catch（可 unref 者皆 unref）。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **468 pass／0 fail／2,330,974 expects／13 檔**（~85 s）；`bun audit` **0 漏洞／28 packages**；本輪僅變更 `server/Dockerfile`、`server/.env.example`、`README.md`、`server/README.md`、`docs/inventory/MAINTENANCE_LOG.md`、`docs/inventory/I_ENV_LIMITS.md`。
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker daemon 未實跑——僅腳本級驗證／官方營運資料為重建/示範／無 LICENSE 檔）不變——見下節。

## 現況（2026-12-13，第十一輪 S→C 10 頻道清單 wire 欄位錯位修正）

> 上節戳值保留不動；本節只追加本輪實測現值（第十一輪：使用者回報 TW v34 選服對話框彈出「只有屬於同一個頻道才能進入喔！」（`MustMatchCommunity`）公告——根因為伺服器 S→C 10 頻道清單兩個 `u16` 欄位錯位；詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十一輪條目與 [`docs/packets/05_SC_CONNECT_AND_COMMON.md`](docs/packets/05_SC_CONNECT_AND_COMMON.md) 進入檢查鏈說明）。

- **根因（CA.exe 逆向確認）**：`sub_65CCC7` 解析 S→C 10 → `sub_65D2A1` → `sub_65D144`：wire 位置 2 `u16` → `CChannelInfo+36884`（容量；選服格人數條／`occupancy >= capacity` 停用／TooManyUser 進入檢查）；wire 位置 5 `u16` → `CChannelInfo+73748`（**社群限制**；`sub_4C1457` 進入檢查僅容許 `(u8)community == 0` 或 `== sub_662573(玩家社群 byte)`，否則彈 MustMatchCommunity 對話框）。本服舊編碼於位置 2 送內部 `id`（1..4）、位置 5 送 `maxUsers`（500/300，非 0）——兩欄皆錯，且進入閘門永遠不通過——**所有預設頻道皆無法進入**。
- **修正**：位置 2 送**容量**（`maxUsers`；Square 送 Square 容量 209）；位置 5 送 **`ChannelDef.community ?? 0`**（新增可選欄位，整數 0..65535，編碼器與 `BNB_CONFIG_FILE` `channels[]` 解析皆驗證；預設 0＝無差別，任何人可進）。Square fallback、C→S 5／S→C 7 選服路由（group＋序號）、S→C 12 佔用數鉗制（127）皆不變。
- **測試**：`channel_select_tabs.test.ts` **+4 例**（預設 community=0／capacity=500/500/300/300／Square 209；顯式 community roundtrip；超界 community 拋錯；外部設定 community 解析與拒絕 65536）；2 例 e2e（Phase 163/165）同步更正。測試總數 **464 → 468 pass／2,330,974 expects**。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **468 pass／0 fail／2,330,974 expects／13 檔**（~88 s）；全新解碼實測 `encodeChannelListStream(buildClientChannels(loadConfig({}).channels))` → 5 筆、community 全 0、remaining=0；`bun audit` **0 漏洞／28 packages**；`docs` 分冊同步更新（02/05），完整性機器檢核（tracked 34 md；**131 檔案連結＋226 錨點連結＝357 條相對連結、0 斷鏈**，本輪全倉重測）。
- **變更**：`server/src/data/catalogs.ts`、`server/src/config.ts`、`server/src/data/externalConfig.ts`、`server/tests/channel_select_tabs.test.ts`、`server/tests/e2e_server.test.ts`＋文件。協定變更：**位置 2/5 語義修正**（舊值錯誤，屬修復非破壞性變更——舊行為＝所有頻道無法進入）。
- **誠實聲明**：Docker 未實跑；Windows CA.exe 未實機驗證（閘門依 decompile 靜態判讀）；官方營運資料為重建/示範；無 LICENSE——皆維持不變。修正未經實機點按驗證；`community != 0` 無伺服器端授予途徑（文件已註明）。

## 現況（2026-12-13，第十三輪 內建商城目錄重建擴充——40 種道具全上架＋統一低價（重建/示範））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十三輪條目）。

- **範圍（使用者選定）**：擴充內建目錄＝重建完整商城，**20~40 種**、CP950 安全字串、價格標注重建；定價＝**全部統一低價**（可單賣 Lucci 100／sell-back 50；Cash 10／無 sell-back；禮包 100 lucci／不可交易）。
- **官方依據**：解密 `Fx.idx`＋`Fx.idd.zip` 內嵌 `Attr/ItemAttr`（8,569 B、CRC `0x26e0660c` 通過；記錄 A×12＝Ship id 1–12、記錄 B×116＝掉落/道具表）——提供官方英文資源鍵與屬性旗標，作為商品命名/分類依據；**價格無權威來源**，`f0/f1/tail` 語義未確認，不宣稱官方定價。
- **目錄重建（`server/src/data/catalogs.ts`）**：`DEFAULT_SHOP_ITEMS` **19 → 40 種**（新增 21 種，含新禮包 `8002`「爆發力禮包」，`DEFAULT_SHOP_PACKAGES` 5 entries）；全部 `resourceName` 對 `Fx.idx` **exact match 40/40**（`inspect-assets`／`check-config` 實測）；類別維持 `sub_60B8BE/60B9BE` 有效集合；季節/特殊道具（`1020 Item/ChristmasTree`、`1017 Item/SpringG` 等）以真實資源鍵命名。
- **測試同步**：`crypto_codec` Phase 38（checked/exactMatches 19→40）、e2e Phase 21/26/34/38/77/214 斷言與硬編碼餘額跟價重算；**468 pass／0 fail／2,331,598 expects／13 檔**（~81 s）；`tsc --noEmit` 0 錯誤。
- **文件**：`server/README.md` 目錄行同步（40 種＋重建/示範聲明）；`MAINTENANCE_LOG.md` 第十三輪條目（含 ItemAttr 格式修訂說明——先前反推有誤，實測為檔頭 3×int32＋記錄 A×12＋記錄 B×116 恰好消耗 8569 B）。
- **其餘聲明**（Windows CA.exe 無實機驗證／官方 SSO／金流／Docker daemon 未實跑／**官方商城價格與描述均為重建/示範值、統一低價**／無 LICENSE 檔）不變——見下節。

## 現況（2026-12-13，第十九輪 四類竭盡交叉對帳 — 204/127 勘誤＋ItemAttr 105/116 全解）

> 上節戳值保留不動；本節只追加本輪新角度（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十九輪條目）。

- **觸發**：使用者令「仔細再三交叉確認…盤點…竭盡所能徹底弄清楚並仔細實作完整…完畢後再確認並做整理」。本輪以**程式逐項比對文件宣稱與程式實況**。
- **C→S 對帳**：`router.ts` `case` **235＝235**（機器重驗相等，含保留 CS 119）。
- **S→C 勘誤（真實文件漂移）**：多處「實送 **199**」／「刻意不送 **132**」為過期口徑——本輪重算 `withOpcode(N)` 194（含 smokeProbe C→S `0`；S→C 193）＋11 變數呼叫點＝**204**；`emitted ∩ unused-54 = {35,36,37,197}`；documented 331 → 刻意不送＝**127**（精確清單見 [`docs/inventory/B_SC_NOT_SENT.md`](docs/inventory/B_SC_NOT_SENT.md)）。已同步 `00_INDEX`／`09_SERVER_ARCHITECTURE_NOTES`／`SERVER_AUDIT` 現行區／`EXHAUSTIVE_INVENTORY`／`SUMMARY`／`server/README`。歷史戳記一律不改寫。
- **Phase 230 新增守衛**（`protocol_inventory.test.ts`）：機器重算並凍結 emitted=204／documented=331／notSent=**127**（全清單）＋負向控制——日後 opcode 或文件漂移即紅。
- **ItemAttr `105/116` 長期疑慮全解**：機器查核 116 筆 icon——缺的恰好是 `Icon/EventItem00..10` 共 11 筆（官方 Fx.idx 未附事件道具圖示；對應 `Item/EventItem00..10`）；fixedItems 40/40 全數解析；伺服器商城為重建/示範、不依賴這 11 筆。**非缺陷、不臆造圖示**。
- **現行值全面同步**（第二十輪重生）：`bun test` **736 pass／0 fail／2,338,804 expects／15 檔**；`tsc --noEmit` **0 錯誤**；coverage **98.09% line（25,143/25,632）／97.89% function（1,395/1,425）／files＝44**；DA:0 **489 行／20 檔**；src **37,795／45 檔**（本輪 src 零變更）；test LOC **58,303**（e2e **47,460**）；prom **44 # TYPE**（11 gauge／33 counter）。
- **零 src／零 test 程式碼變更**（僅 `protocol_inventory.test.ts` 新增 Phase 230 與 e2e 兩處文件期望值改動；斷言未刪改語義）。
- **入庫**：commit `b539ae9` 已推送；CI run `49121178399` **success**。
- **不變**：Docker daemon 未實跑；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範。

## 現況（2026-12-13，第十八輪 安全／供應鏈／git 歷史竭盡稽核 — 零缺陷）

> 上節戳值保留不動；本節只追加本輪新角度（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十八輪條目）。

- **原始碼攻擊面**：`Math.random`／`eval`／`new Function`／`child_process` **0 命中**；密碼＝argon2id（production baseline 19456 KiB／time 2，低於 baseline 會警告）；metrics token＝SHA-256 digest＋`timingSafeEqual`；session/房間 key 全部 CSPRNG。
- **速率限制/配額**：per-IP 登入失敗／註冊／重複檢查窗口＋UDP probe 16,384-tracker 上限＋15 s sweeper＋連線總數/每 IP 上限，皆外部化且有測試鎖定。
- **git 全歷史機密掃描（181 commits）**：0 真憑證——命中全數為 docs 引述樣式本身、e2e 測試假值、env 插值；歷史上僅 `server/.env.example`（官方範本）入庫。
- **CI/供應鏈**：`permissions: contents: read`、actions pin 至完整 commit SHA、`persist-credentials: false`、`--frozen-lockfile`；runtime 依賴僅 `iconv-lite`（零傳遞依賴）；`bun.lock` 全帶 sha512 integrity；`bun install --frozen-lockfile` 重裝 8 packages OK；`bun audit` **0 漏洞**。
- **容器**：Dockerfile non-root `bun`＋production argon2 baseline；compose `read_only`＋`cap_drop ALL`＋`no-new-privileges`＋tmpfs `noexec`＋資產唯讀掛載。
- **SSRF/檔案寫入面**：`fetch(` 僅用於本機 metrics 自測與 incoming handler；檔案寫入僅 offline `adminCli`＋DB 目錄；請求路徑零寫入；`git fsck --full` 乾淨；無 `100755` tracked 檔；無硬編碼公網 IP。
- **零 src／零 test 變更**；`bun test` **469 pass／0 fail／2,337,554 expects**（入庫前本機重跑值一致）。
- **入庫**：commit `afc4726` 已推送；CI run `49118421140` **success**。
- **不變**：Docker daemon 未實跑；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範。

## 現況（2026-12-13，第十七輪 真實資產逐位複核）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十七輪條目）。

- **觸發**：續令「繼續」；本輪新角度＝直接對根目錄真實 `.ssd`／`Fx.idx`／`Fx.idd.zip` 做結構級覆核。
- **`inspect-assets --deep`（repo root，2.4 s）全綠**：外層 CRC **12,351/12,351（576 加密檔 fail=0）**；地圖 **570/570**、minimaps 570、sprites **11,452 OK（frames 125,857）**、OGG 275、JPEG 25/25、mapTiles 973、fixedItems 40、pack0001 12 OK（inner 46）、fonts 5、ssd 4。
- **`.ssd` 覆核**：4 檔 `ssi1` magic＋Adler-32 全數相符（`csysstr`／`fxdynimginfo`／`filterstr`／`multisvr`）。
- **`csysstr.ssd` 實解（閉環第十四輪證據鏈）**：`LoadingChannelInfo`（byte offset 44083）→ CP950 **「頻道連線中請稍候…」**；`LobbyButton` → 前往大廳；`LoggedInLoginServer` → 連線中——與實機截圖及 docs 宣告逐字一致。
- **串流 round-trip**：`mapListStream`（12 地圖，hash `0x1554d7e8`）與 `itemCatalogStream`（40 項，hash `0xc63be1de`）encode→decode hash 完全一致。
- **`check-config config.example.json`** → `Config OK`（`fxAssets OK (12/12)`）。
- **零 src／零 test 變更**；`bun test` **469 pass／2,337,554 expects**（第十六輪實跑值；第十七輪入庫前於本機重跑亦 **469 pass／0 fail／2,337,554 expects**）。
- **入庫**：commit `6a89650` 已推送；CI run `49115584474` **success**。
- **仍不變**：Docker daemon 未實跑（沙箱無 docker CLI）；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範；官方二進位「消毒驗證」不宣稱。

## 現況（2026-12-13，第十六輪 DA:0 補測＋活體冒煙重驗）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十六輪條目）。

- **實作**：Phase 229 測試「S→C 196 full inventory overflow guard」（`defensive_branches.test.ts`）——實庫實插兩件 33,000 字元 `custom_text` 物品，驗證封包 itemCnt 與 `inventory.truncated` warn 之 `sent` 一致。**`inventorySync.ts` DA:0 全數覆蓋**；**469** pass／0 fail／expects **2,337,554**。
- **活體冒煙（全新實例 ports `19300`-`19306`，臨時 DB `0600` 已刪）**：UDP probe `030002b3` OK／4×TCP Connect（login `ssdSync=[192,2,1,51]`）／`/health` 200 (36B)／`/metrics` Bearer 200 (1363B)（`catalogItems:40`）／匿名 `/metrics` **401**／SIGTERM 乾淨停機（所有 TCP 埠釋出）。
- **供應鏈**：`bun audit` **0 漏洞／28 packages**；`rm -rf node_modules && bun install --frozen-lockfile` 重裝 **8 packages** 成功。
- **機密掃描**：`git grep`（私鑰／AKIA／ghp_／xox*／sk_live_）僅歷史文件引述、**0 真憑證**；tracked 檔無 node_modules/coverage/.env/db。
- **仍不變**：Docker daemon 未實跑（沙箱無 docker CLI）；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範。DA:0 剩餘 **1,371 行／21 檔**（皆 CLI 進入、畸形輸入防禦臂、或標注之不可達防禦臂）。

## 現況（2026-12-13，第十五輪 竭盡式四類全庫複核重驗）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十五輪條目）。

- **觸發**：重申盤點「未知／有疑慮／硬編碼／缺失未實作」並竭盡實作完整，最後再確認整理。本輪為**逐一複核重驗輪**（新角度：覆蓋率 DA:0 全量枚舉、文件機器連結稽核、git 事態勘誤）。
- **實作**：`tests/defensive_branches.test.ts` 追加 1 斷言（prize pool 禁止直接放 package wrapper 8001）——**無 src 變更**；測試數不變（468 pass／0 fail）、expects **2,337,545**。
- **DA:0 全量枚舉＝1,378 行／21 檔**：CLI 進入點 450（adminCli 367＋smokeProbe 47＋makeMultisvr 36）／二進位解析防禦臂 402（packSubformats 261＋packArchive 131＋spritePng 10）／協定層防禦臂 525／`catalogs.ts` 1（受 256×1e6 權重上限限制之不可達防禦臂）——合計 1,378 ✓；**無一為缺失實作之證據**，**不虛報 100% coverage**。
- **機器連結稽核**：34 md 檔、**344 條相對連結（剝 code span 口徑）0 斷鏈**。
- **勘誤**：`I_ENV_LIMITS.md` 項 7（已入庫）於此 clone 不成立（原 HEAD＝`f31c03f` Initial commit、全部工作檔 untracked）；已加註記。**2026-12-13 已入庫並推送**：遠端 `arena/4d7fcb9c-bnb-tw-34` 實為完整歷史（178 commits，頂端＝`5507e55` 第十三輪），本輪將工作樹套用為僅九檔差分 `5507e55..0a0aeaa`（`da46cb3` 為過程中暫存之全量 import 樹，內容與 `0a0aeaa` 樹相同，未推送）；CI run `49108394024` **success**（build-and-test）。
- **複核結論**：`S→C 13＝心跳` 誤述查無（docs 正確）；SQL 插值 3 處皆有防線；機密 0；「server should send」義務（208／137／199）逐項對照均已正確實作；`as any`／TODO＝0。**Docker daemon 未實跑；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範**——皆不變。

## 現況（2026-12-13，第十四輪 實機登入後「頻道連線中請稍候…」根因修復）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 第十四輪條目與 [`docs/packets/05_SC_CONNECT_AND_COMMON.md`](docs/packets/05_SC_CONNECT_AND_COMMON.md) 的 `S→C 208` 註記）。

- **實機回報**：Windows TW v34 已登入並進入大廳（左下 `1234567 Lv.1` 可見），但中央「公告」對話框仍停在「頻道連線中請稍候…」；第一行 MOTD「歡迎來到爆爆王 TW v34 伺服器！」已正常顯示。
- **根因（CA.exe 逆向，非伺服器設定值缺失）**：行2 文字＝`csysstr.ssd` key `LoadingChannelInfo`；唯一顯示點是 `CLobbyStage::sub_4EF2D0`（`CA.exe.c:212402`），條件 `sub_655106(64) && sub_62A832(dword_8D1814) != 0`——`CFxContext+386` 是選頻道時 `C→S 5` 發送途中由客戶端設為 `1` 的載入旗標（`sub_4C1124`）。大廳的 no-button `CNoticeDlgWithoutButton` 只會在 `CLobbyStage::sub_4EC5C2` 的 `case 208` 收到 `S→C 208` 時隱藏並清旗標（`CA.exe.c:209519`）。私服此前只在大廳建立前送唯一一次 `S→C 208`（給 `S→C 206` 的 map SmartStream hash 用），大廳未取得它，導致載入中提示永久停留。
- **修復（最小）**：保留 bootstrap 的 pre-206 `S→C 208`；`handleChannelInitReady()` 於客戶端 `C→S 82`（已進大廳）後，在 `service === "channel" && stage === "lobby"` 時重送相同 `S→C 208`，`case 208` 依客戶端既有邏輯清旗標並隱藏對話框。Square／非大廳不重送。
- **測試同步**：`tests/e2e_server.test.ts` 的 `loginAndEnterChannel()` 改為精確解碼兩次 `S→C 208`（首次取 `mapHash`，`C→S 82` 後第二次斷言同 hash 且 tail `remaining === 0`）；既有 `S→C 256/70/21` 與斷言零削弱。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **468 pass／0 fail／2,337,544 expects／13 檔**（~86 s；文件 `sub_` 交叉引用數會使 expect 總數隨文件變動）。e2e 單檔 255 pass／52,307 expects。
- **誠實聲明**：本輪**仍未在真實 Windows CA.exe 上點按驗證**；正確性依據為二進位逐行對照＋協定級 e2e。請在真實客戶端確認進入大廳後該 no-button 對話框消失；Docker 未實跑；無 LICENSE；官方營運資料仍為重建/示範。另：工作樹既有文件戳值 `2,331,598 expects` 與本次實跑 `2,337,544` 相差不一致，本輪僅確認當前全綠；未將該落差歸因於本次修復（本次程式改動本身只新增十餘個斷言）。
- **變更**：`server/src/handlers/login.ts`、`server/tests/e2e_server.test.ts`、`docs/packets/05_SC_CONNECT_AND_COMMON.md`、`docs/packets/06_SC_LOBBY_ROOM_GAME.md`、README/server README/`MAINTENANCE_LOG.md`。**2026-12-13 已併第十五輪一併以 `0a0aeaa` 入庫並推送；CI run `49108394024` success**。

## 現況（2026-12-14，`#173` 第二十三輪：供應鏈溯源／完整性全量重驗＋跨平台檔名稽核（零 src／零 test 變更））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-22`、[`docs/inventory/TRACKED_ASSETS.md`](docs/inventory/TRACKED_ASSETS.md) §C-1）。

- **記載 SHA-256 全量重驗（新角度核心）**：C 節 39 根目錄檔逐位元重算 → **36/39 與記載值一致**（**33 個官方客戶端檔案全數 bit-perfect**，含全部官方二進位/資產；另 3 倉庫自有文字檔亦一致）；**3 檔記載值早於已記載輪次編輯**（`README.md`＋`#171/#172`；`FINAL_AUDIT_REPORT.md`、`.gitattributes` 皆 `4013108` `#169` 同輪）→ 記載值已更新並新增「C-1 `#173` 全量重驗」註記。**官方資產 0 位元變更**。
- **`bun.lock` 溯源稽核（全綠）**：28 個 package entry 全數含 `sha512-` 完整性雜湊；`resolved` 全為預設 registry.npmjs.org（**0 個非預設主機、0 個 git/file/tarball 依賴**）；直接依賴 `iconv-lite ^0.7.3`、dev `@types/bun 1.4.5`／`typescript 7.1.1-rc`（exact pin）；`--frozen-lockfile` 無漂移。
- **依賴授權清單（全 permissive）**：MIT ×6（`@types/bun`／`@types/node`／`bun-types`／`iconv-lite`／`safer-buffer`／`undici-types`）＋Apache-2.0 ×2（`typescript`、`@typescript/typescript-linux-x64`）——**無 copyleft／無 NOASSERTION**。
- **跨平台檔名／連結／行尾（全綠）**：Windows 非法字元／尾端點空格／保留裝置名 **0**；最長路徑 46 字元；`git ls-files -s` 非 `100644` **0**；無 `.gitmodules`；`git ls-files --eol`＝`i/lf` 110＋`i/-text` 33（0 crlf/mixed）；tracked 文字檔尾端空白僅 `CA.exe.c` 2 行（反編譯參考，刻意保留）；`git ls-files -i -c --exclude-standard`＝**0**。
- **追蹤檔計數複核**：`git ls-files | wc -l`＝**143**（與 `#172` 收尾一致；本輪新增 **0**——`#172` 之教訓已落實為輪次動作）。
- **驗證（全新實跑；docs-only）**：`bun run typecheck` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（156.0 s）。**src／tests／官方二進位零變更。**
- **未變更（不虛標）**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑（僅靜態覆核）；無 LICENSE；Dependabot 未觸發（`#172`）；git 歷史個 Gmail 未改寫（**需您明確指示**才處理）。

## 現況（2026-12-14，`#177` 第二十七輪：改寫後歷史 metadata 最終稽核＋GitHub repo 安全姿態唯讀盤點（read-only））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目 `#177` 與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-26`）。**本輪零檔案內容變更（docs 同步除外）**。

- **歷史 metadata 最終稽核（全綠）**：`git log %B` 全文＋作者／提交者身分兩管道掃描——**@gmail.com 位址 0 命中**（5 處描述性 `Gmail` 字樣，無位址；含 `4df590f` 自身敘述 2 處）；身分 census＝`364932275+chuicb@…`／`314798627+chuccb@…`（noreply）＋`arena-agent@localhost`，**無任何 Gmail 網域位址**。
- **`master` 分歧分析（重要發現）**：merge-base(HEAD, master)＝`f31c03f`；arena 領先 **249** commits；master 獨有 **5** commits（`2e223b4`／`41ba289`／`46bfaf2`／`af379bd`／`bd30d9b`），其內容皆以改寫形式存在於 arena 歷史（merge `2679cc93` 帶入改寫後的 master 線）。**master 本身仍含個 Gmail 於 4 個 commit**：`2e223b4`、`41ba289`、`46bfaf2`、`bd30d9b`（author 欄；`af379bd` 為 noreply）——如要全倉庫清除，需另以相同 mailmap 改寫 master 並 force push（**需您明確指示**）。
- **GitHub repo 安全姿態（唯讀）**：`dependabot/alerts` → **disabled**（「Dependabot alerts are disabled for this repository」；啟用屬 admin 設定、本 session 無權啟用）；`vulnerability-alerts` → 403（同權限限制）；default branch＝`master`、issues 啟用、public。
- **community profile health：0%**（預設分支 master 缺 README／SECURITY.md／CONTRIBUTING／issue templates；另含 3 個一次性修正腳本 `fix_docs.ts`／`fix_externalConfig.ts`／`fix_game.ts`）——arena 分支齊備 README／SECURITY.md 等，**要讓預設分支達標需您裁決是否將 arena 併入 master**（本 session 不會也未動 master）。
- **供應鏈複核（全綠）**：`bun audit` **0 vulnerabilities**（28 packages，2026-12-14 重跑 exit 0）；`bun install --frozen-lockfile` 無漂移（8 installs／29 packages）。
- **官方 33 個二進位與 src／tests／lockfile byte-identity**：與 `#176` 一致，空 diff ✓。
- **驗證（docs-only；本輪無碼變更）**：`bun test` **850 pass／2,339,686 expects／15 檔**（`#176` 後重跑一致）。**tracked 144 不變。**
- **`#177` 精度修正與補充盤點（同日，`F-27`）**：F-26／README／server README「3 處描述性 Gmail 字樣／246 commits」→ **5 處／250 commits（`4b6b7fb` 實測；`4df590f` 自身敘述列入計數）**；`@gmail.com` 位址全歷史 0；機密樣式掃描（KEY block／`ghp_`／`AKIA`／`xox`／`github_pat_`／URL `user:pass@host`／高熵賦值）→ **0 真憑證**（僅歷史文件引述與測試夾具）；CI least-privilege（`contents: read`）＋釘 SHA＋`persist-credentials: false` ✓；編輯器殘留／非 ASCII 檔名／symlink／bidi 控制字元 → **0**。詳見 `docs/inventory/F_CONCERNS_RESOLVED.md` `F-27`。
- **`#177` 後續複核（同日第三次，read-only）**：`docker-compose.yml` 全文衛生（`read_only`／`cap_drop: ALL`／`no-new-privileges`／tmpfs `noexec`／`pids_limit`／`mem_limit`；env 全 production-safe；僅 `./data`＋4 client 資產 ro 掛載）✓；`.dockerignore` 排除 `.env*`（`!.env.example` 豁免）✓；`config.example.json` JSON 解析 ✓＋`admin check-config` **實跑 exit 0**（`fxAssets: OK (12/12 maps & themes present in Fx.idx)`；channels 4／maps 12／shopItems 42(+2)）✓；src 硬編碼 URL／非 loopback IP 唯文件註解，`console.*` 僅 CLI／logger ✓；md anchor／連結第三次複核（剝離 code spans）：36 md、**395 候選、0 斷鏈** ✓；編輯檔尾端 LF／無 BOM／無 CR ✓；`git fsck` exit 0。詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) `#177` 後續複核。
- **fresh-clone 遠端複驗（同日第四次，read-only）**：自 GitHub HTTPS `git clone --single-branch --branch arena/4d7fcb9c-bnb-tw-34`（@ **`5ce05c6`**）→ `git fsck` exit 0 → tracked **144** → clone 全新 `git grep -i gmail` 僅文件敘述性提及（0 個人位址）→ 官方資產 SHA-256 逐位元與工作樹一致（`CA.exe` `f1128774…`／`Fx.idx` `6908c82f…`／`CharTE.idd` `43266e92…`／`EmoTE.idd` `df0b5123…`）→ `bun install --frozen-lockfile` → `tsc --noEmit` **0 錯誤** → `bun test` **850 pass／2,339,686 expects／15 檔**（160.6 s）→ 工作樹乾淨、clone 驗後已刪。詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) `#177` 後續複核第四段。
- **GitHub 端唯讀盤點＋全歷史機密重掃（同日第五次）**：repo meta——description **空**／topics 無／LICENSE none（您裁決維持）／非 fork／public；issues／**wiki**／**projects** 皆 enabled（**公共 wiki 之攻擊面；本 session 未動，建議您 Settings 關閉 wiki／projects（如未使用）**）。releases **0**；issues **0**；open PR **0**；歷史 PR 5 筆皆 `chuicb`（`#1`／`#2`／`#3`／`#5` 2026-12-09 merged、`#4` CLOSED 未 merge）。branch protection 查詢 **403**（未知）。`git rev-list --all` × `git grep -I` 全歷史重掃（KEY blocks／`ghp_`／`github_pat_`／`AKIA`／`xox`／`sk_live_`／`kaokaocc`）：命中 **2750** 處**全數為 11 個文件引述掃描樣式本身**；src／tests／CI／config **0 命中**；`kaokaocc` **0 命中**。hidden tracked files 僅預期 7 檔；db／log **0**。詳見 `docs/inventory/MAINTENANCE_LOG.md` `#177` 第五段／`F_CONCERNS_RESOLVED.md` `F-28`。
- **未變更／需您裁決**：`master` 不動（個 Gmail 仍存在其中）；Dependabot alerts 未啟用；PVR 未啟用（403）；LICENSE 不加（您裁決）；GitHub 快取舊 SHA 仍存在。

## 現況（2026-12-14，`#176` 第二十六輪：改寫＋機械替換後全量完整性覆驗（零 src／零 test 邏輯變更））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目 `#176` 與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-25`）。

- **追蹤檔完整性重驗（144 檔）**：modes 全 `100644`；`i/lf` **111**＋`i/-text` **33**＝144（**0 crlf／0 mixed**）；strict UTF-8 通過（非 UTF-8 僅 33 二進位，預期）；BOM **0**；Windows 非法檔名／尾端點空格／保留裝置名 **0**（最長路徑 46）；`--exclude-standard` 矛盾 **0**；零位元組 **0**；尾端空白僅 `CA.exe.c` 2 行（刻意保留）；`git fsck` exit **0**（僅 1 個 benign dangling blob `dff3fd1…`——已確認為 `#174` 撤回之 SECURITY.md v1，從未入庫、不影響任何 clone）。
- **anchor 機械覆核（548 處 SHA 替換後）**：36 md 檔以 GitHub 相容 slugger 全量檢查——**0 斷鏈**（首輪以自製 slugger 誤報 2 筆，係 `_` 處理差異所致；改用正確演算法後全綠）。相對路徑連結重掃 **0** 真斷鏈。
- **官方 33 個二進位 SHA-256 重驗**：39 筆記載值重算——**37 一致**（33 官方＋`PACKET_PROTOCOL.md`／`.gitignore`／`.gitattributes`／`.editorconfig`）；**2 處重蓋記載值**（`README.md`、`FINAL_AUDIT_REPORT.md`——兩檔於 `#174`／`#175` 有編輯與日期勘誤，記載值早於現值；官方資產 **0 位元變更**）。見 `TRACKED_ASSETS.md` §I／§C。
- **src／tests／lockfile／官方二進位 byte-identity**：`git diff 823c161..HEAD -- server/src server/tests server/bun.lock server/package.json CA.exe Fx.idx .github`＝**空**（改寫後至今工作樹僅文件差異）。
- **驗證（全新實跑；docs-only）**：`bun run typecheck` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**。**src／tests 邏輯零變更；官方二進位零變更；tracked 144 不變。**
- **未變更**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；Dependabot 未觸發；`master` 仍含改寫前 `bd30d9b`（未指示不改寫）；GitHub 仍快取改寫前 SHA 連結；private vulnerability reporting 未啟用（`403`，需您於 Settings 啟用）。

## 現況（2026-12-14，`#175` 第二十五輪：git 歷史個 Gmail 改寫＋SECURITY.md 入庫＋SHA 參照全自動對齊（使用者明確指示））

> 上節戳值保留不動；本節為使用者裁決事項之執行輪（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目 `#175` 與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-24`）。

- **git 歷史個 Gmail 改寫（使用者明確指示執行）**：`bd30d9b` 之 author `chuicb <redacted-gmail>` 以 `git filter-repo --mailmap` 改為 `364932275+chuicb@users.noreply.github.com`（name `chuicb` 不變；committer `GitHub <noreply@github.com>` 為 GitHub web-flow 通用址、無個資，保留）。**246 個 commit 全部重新雜湊**（root `f31c03f` 除外，SHA 不變）；**所有 tree 逐一比對不變**；filter-repo 同時自動改寫 78 則 commit message 內的 commit SHA 參照。以 `--force-with-lease` push 至 `arena/4d7fcb9c-bnb-tw-34`（lease 驗證遠端尖端＝`823c161` 後才改寫）。**master 分支未觸碰**（仍含改寫前之 `bd30d9b`；其改寫與否需您另行裁決，見 `#175` 待辦）。
- **SHA 參照全自動對齊**：改寫後舊 SHA 全數失效——以舊→新對照表（按 tree＋message＋author date 逐對驗證、246/246 配對、root 不變）於 17 個追蹤文件中**替換 548 處** SHA 參照（含前綴長度 7–40）；測試零參照（0 處）故 expects 不變。
- **SECURITY.md 入庫（`#174` 撤回項，現依您裁決補正入庫）**：新增於根目錄（tracked **143→144**；root 39→40）。內容：支援版本（僅現行分支 HEAD）、回報管道與協調式揭露；**如實載明本倉庫目前未啟用 GitHub private vulnerability reporting**（於 2026-12-14 嘗試 API 啟用遭 `403 Resource not accessible by integration` 拒絕——需您於 GitHub Settings → Security 手動啟用或以有 repo admin 權限之 token 重試）。
- **LICENSE**：維持無 LICENSE（您裁決「不加 LICENSE，維持原樣」）。
- **驗證（全新實跑）**：改寫後 tip `7b5772e` 於 GitHub CI **run `49322413187` success**（2m31s；build-and-test 全綠）；`git fsck` 乾淨；本地備份分支 `backup/pre-mailmap-823c161` 保留改寫前尖端（未推送）。工作區已同步至 `7b5772e`（工作樹零差異）。
- **未變更／侷限**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；Dependabot 未觸發；**GitHub 仍快取改寫前 commit／CI run 之舊 SHA 連結**（run `49319225015` 等紀錄頁顯示改寫前 SHA，屬 GitHub 歷史紀錄、無法移除）；`master` 仍含個 Gmail（未改寫——您只指示了 arena 分支）；Phase 177 里程碑日期沿用 `2026-12-10/11`（您裁決接受）。

## 現況（2026-12-14，`#174` 第二十四輪：`.git` 重建修復＋`#174` 無效量測重跑＋日期戳全庫勘誤（零 src／零 test 邏輯變更））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目 `#174` 與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-23`）。

- **`.git` 重建事件結案（本輪前提）**：本機 clone 曾被重建為僅 `f31c03f`（Initial commit）之 shallow——tracked 僅 33 個官方二進位、其餘全 untracked、HEAD 降級——已以 `git reset --mixed origin/arena/4d7fcb9c-bnb-tw-34` 復原為 `7b18b40`（tracked **143**、工作樹乾淨、`git log` 恢復 `7b18b40→28a3be8` 鏈；工作樹與 origin 位元組一致、備份覆核）。**`#174` 首輪量測全面作廢**（實際掃了 0 個文字檔），修復後全面重跑。
- **日期戳全庫勘誤（新角度核心）**：`#153`–`#173` 全數輪次實際落地 2026-12-14（`git log --format=%cI` 逐輪可證；文件最早入庫 2026-12-10 `ca2ce29`）——舊戳 `2026-12-05` 為 session 誤認「今天是 2026-12-05」（該日僅 Initial commit）。本輪 15 個檔之 **93 處** `2026-12-05` 全面修正（僅保留 `e2e_server.test.ts` fixture `2026-12-05T12:34:56.789Z`）；Phase 177 兩處里程碑戳改 `2026-12-10/11` 並註明佐證；`packets/09`「四個階段的功能已於 2026-12-05 前全部實作」→「2026-12-10 前（`ca2ce29`）」——舊句與 git 史實矛盾（Initial commit 零原始碼）。**歷史數字／CI run id 不動。**
- **action SHA 釘選驗證（新角度）**：`actions/checkout` `v4` tag→`11d5960a…`＝ci.yml 釘選 SHA ✓；`oven-sh/setup-bun` `v2` tag→`0c5077e5…`＝ci.yml 釘選 SHA ✓（GitHub API 實測，逐字一致）。
- **docker-compose ↔ Dockerfile EXPOSE 對齊**：兩者六端口逐項一致（`3838/tcp`、`3839/udp`、`3840–3842/tcp`、`3850/udp`；metrics 預設停用）✓。
- **secrets／高熵掃描重跑（修復後有效）**：JWT／PEM／`ghp_`／`xox`／`AKIA`／`eyJ` **0 命中**；高熵 token 148 筆全為 `sbox.ts` Blowfish S-box 常數與文件 action SHA 註解——**0 秘密**；`bun.lock` `sha512-` 28/28、全預設 registry ✓。雙跑 `bun test` 皆 **850 pass／2,339,686 expects／15 檔** ✓。
- **`TRACKED_ASSETS.md` §C 算式過期勘誤**：「其餘 102 檔（`docs/` 30）」→ **104 檔（`docs/` 31）**（143−39＝104）。
- **驗證（全新實跑；docs＋1 行測試註解）**：`tsc --noEmit` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（159.5 s；expects 與 `#171`–`#173` 逐位一致）。**src／tests 邏輯零變更；官方二進位零變更；143 檔不變。**
- **未變更／未裁決（不擅自決定）**：Windows CA.exe 實機點按未驗證；Docker daemon 未實跑；無 LICENSE；無 security policy（public repo）；Dependabot 未觸發；git 歷史個 Gmail 未改寫（**需您明確指示**）；本輪曾誤建 `SECURITY.md` 後**已撤回**——是否入庫及 LICENSE 與否由您裁決（見 `#174` 待裁決清單）。

## 現況（2026-12-14，`#172` 第二十二輪：供應鏈自動化補強——CI `bun audit` 閘＋Dependabot（零 src／零 test 變更））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-21`）。

- **新發現並修復（缺失）**：CI 每次從零安裝依賴卻**從未執行 `bun audit`**——「0 漏洞」僅是本地文件宣稱，未進入任何自動閘門 → ci.yml 於 `bun install --frozen-lockfile` 之後、type-check 之前新增 `Audit dependencies` 步驟。閘門真實性已雙態實證：乾淨樹 `bun audit` exit **0**；含已知漏洞 fixture（`lodash@4.17.11`）`bun audit` 列出 6 個 advisory（1 critical／3 high／2 moderate）且 exit **1**。
- **新增 `.github/dependabot.yml`**：僅 `github-actions` ecosystem、weekly、`open-pull-requests-limit: 5`——本 repo 兩顆 actions 皆以 SHA 釘選＋tag 註解，Dependabot 會同步 bump SHA 與 tag 註解（符合 ci.yml 的「bump together with the tag comment」慣例）；PR **不會自動合併**，一律由 CI 把關。**誠實限制：此設定尚未實際觸發過**（首次 PR 最遲一個週期後出現），未經實測。
- **本輪新角度複核（全綠）**：檔名大小寫不敏感碰撞 **0**；檔名 Unicode NFC 不正規化 **0**；tracked 文字檔缺尾端換行 **0**；`bun install --frozen-lockfile` 無漂移（8 installs／29 packages）；commit message 內 email 稽核——`agent@arena.ai` ×3 為前輪 Arena 段落之 `Co-Authored-By` 軌跡（非個資）、`7b9088a` body 僅 noreply trailers、**<redacted-gmail> 仍僅見於 `7b9088a` author 欄**（同 `F-20`；歷史**未**改寫）；README／server README 的 `bun run …`／`bun test`／`bun audit` 命令 ↔ `package.json` scripts 全覆蓋；YAML 全檔通過解析（ci.yml 步驟序＝install→**audit**→typecheck→test）。
- **已複核無缺口（不改動）**：metrics HTTP server＝`no-store`／`nosniff`＋Bearer token SHA-256 digest＋`timingSafeEqual`（常數時間比較）＋最小未認證 liveness payload；Argon2id（config floor 19456 KiB／time 2，production compose/Dockerfile 已釘選）；session／authKey 全由 `crypto.getRandomValues` CSPRNG；Docker 僅靜態覆核（non-root／`read_only`／`cap_drop: ALL`／`no-new-privileges`／tmpfs `noexec`／HEALTHCHECK 常數由 e2e 守衛）——**daemon 未實跑**；Windows CA.exe 實機點按**未驗證**；**無 LICENSE**；git 歷史個 Gmail 未改寫（**需您明確指示**才處理）。
- **驗證（全新實跑）**：`bun run typecheck` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（156 s）。本輪 push 將是新 `bun audit` 步驟的首次線上實跑（clean tree 預期 success）。
- **追蹤檔再次漂移（推送後複核發現並勘誤）**：`.github/dependabot.yml` 入庫使追蹤檔 **142→143**（`#171` 才剛修完 141→142）；現行值文件全數同步（`EXHAUSTIVE_INVENTORY`／`SUMMARY`／`TRACKED_ASSETS`＋本段＋`server/README.md`／`F-21`／`MAINTENANCE_LOG` 勘誤）；此漂移為**本輪推送後才複核發現**，已誠實補記——凡新增追蹤檔的輪次，都必須同步現行值文件。

## 現況（2026-12-14，`#171` 第二十一輪：fresh-clone 可重現性驗證通過＋git 歷史隱私疑慮記錄）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-20`）。

- **Fresh clone 可重現性（本輪中心驗證）**：以本地路徑全新 `git clone`（`--no-hardlinks`，HEAD `0f5e365`）→ `git fsck` exit 0 → `bun install` → `tsc --noEmit` **0 錯誤** → `bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（157.5 s）→ `git status` 乾淨——**倉庫從提交狀態完整自足**（不需任何本機未提交物）。
- **追蹤檔數量漂移勘誤**：`TRACKED_ASSETS.md` 入庫使追蹤檔 **141→142**；現況口徑已全數同步（`SUMMARY.md` 覆核列、README 稽核與盤點、`EXHAUSTIVE_INVENTORY`、本檔）；`#171` fresh clone 覆驗 **142/142** 全 mode `100644`、0 零位元組、0 執行位元。
- **絕對路徑／個資掃描**：tracked 檔僅 1 命中（`docs/inventory/G_PHASE178_CHANGES.md` 描述本掃描本身之假陽性）；**git 歷史含 1 筆個人 Gmail**（`7b9088a`，`<redacted-gmail>`）——**不擅自改寫歷史**（破壞性操作）；建議使用者自行評估以 `git filter-repo`＋mailmap 換成 GitHub noreply（詳見 `F-20`）。GitHub noreply 身分（`364932275+chuicb@…`）無個資；本工作階段 commit 皆以該 noreply 身分入庫。
- **觀察（非缺陷）**：`CA.exe.c:540592/540596/540600/540808` 有官方遊戲伺服器 IP `203.141.248.38`（`gethostbyname`）——隨官方客戶端散布之公開資料；本專案不連線、不使用（連線由 `multisvr.ssd`／runtime config 驅動）；不修改 `CA.exe.c`。
- **npm registry 對照**：`iconv-lite` latest＝**0.7.3**；`typescript` **7.1.1-rc** 為刻意釘選（超前 stable 7.0.2）——不降級。
- **誠實聲明**：真實 Windows CA.exe 實機點按仍未驗證；Docker daemon 未實跑；無 LICENSE。

## 現況（2026-12-14，`#170` 第二十輪：隱寫 Unicode／docs commit-SHA 存在性等新角度掃描）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-19`）。

- **新角度機器掃描全新實跑（src 零變更）**：**隱寫 Unicode**（tracked 文字檔全文）發現 **1 項並已修復**——`server/tests/protocol_inventory.test.ts:968` 測試註解誤植 U+200B（「onto」）；復掃全 repo **0 隱寫字元／0 BOM／0 非 UTF-8**。**docs 引用 commit SHA 存在性全量核對**（112 筆含 a–f 者）：104 筆存在；8 筆皆為既知假陽性（2 probe packet bytes／4 GitHub action 釘選 SHA／1 md5／1 文件明記未推送暫存 commit `da46cb3`）——**0 缺失引用**。
- **其餘新角度全綠**：md 現行值跨檔一致（`#168` 口徑，15 處）；md 表格 pipe 審計 **0 偏差**（2 筆 `\|` 刻意轉義為假陽性）；35 檔 md **0 orphan**；`git check-ignore` **0 矛盾**；npm registry 對照（`iconv-lite` **0.7.3**＝latest；`typescript` 7.1.1-rc 為刻意釘選、超前 stable，不降級）；測試執行不污染 repo。
- **驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（tests 僅 1 註解字元修正，數值與 `#169` 逐位一致）；lcov **99.08% line（25,440/25,676）／files＝44**；`DA:0` **236／15 檔**（`server.ts` 44，同 `#169` 重生值）；`coverage/` 驗後即刪；md 連結＋錨點複掃 **0 斷鏈**。
- **誠實聲明**：真實 Windows CA.exe 實機點按仍未驗證；Docker daemon 未實跑；無 LICENSE。

## 現況（2026-12-14，`#169` 第十九輪：追蹤檔案用途盤點＋零引用官方二進位裁定＋`.gitattributes` 補齊＋現行值文件勘誤）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目與 [`docs/inventory/TRACKED_ASSETS.md`](docs/inventory/TRACKED_ASSETS.md)）。

- **新角度**：先前文件核對只證明「文件提到的檔案存在」——本輪反向證明「**追蹤的 141 個檔案各自是什麼**」。
- **零引用官方二進位用途裁定**（`DWK.dll`／`Mss32.dll`／`NDA.dll`／`NPA.dll`／`WFC.exe`／`dbghelp.dll`／`ijl15.dll`／`mssogg.asi`，先前全庫 0 提及）：以 PE 版本資源字串（`strings -e l`）＋`CA.exe.c` 交叉引用逐一裁定——`Mss32.dll`＝Miles Sound System 7.0s ©1991-2006 RAD Game Tools、`ijl15.dll`＝Intel JPEG Library ©1998-2001 Intel、`dbghelp.dll`＝Microsoft Corporation；`DWK.dll`（`InstallDWK`/`UninstallDWK` 間接關聯）／`NDA.dll`／`NPA.dll`／`WFC.exe`／`mssogg.asi`【推定】／`Patcher.exe` **無足夠證據，明確標「不臆測」**。其餘低引用檔亦完成裁定（`nmco3.dll`／`NMCOSrv.exe`＝Nexon Messenger ©2004、`NewPatcher.exe`＝Nexon Game Launcher `NGLC_Nexon` ©2005、`GameGuard.des`＝INCA GameGuard 2000-2008、`binkw32.dll`＝Bink 1.5J ©1994-2002 RAD Game Tools、`nm.bik`＝開場 Bink 影片、`CharTE`／`EmoTE`／`Fx`／`Cx*.fft`／`.ssd` 皆有 `CA.exe.c` 交叉證據）。完整 39 根目錄檔案用途＋SHA-256 清單見 [`docs/inventory/TRACKED_ASSETS.md`](docs/inventory/TRACKED_ASSETS.md)；`Fx.idd.zip` `testzip()` 完整性 **PASS**；`Fx.idd` 113,797,734 B。
- **`.gitattributes` 缺口修復**：`*.sql`／`*.example`／`.dockerignore` 三類追蹤檔案先前未宣告 `text eol=lf`（Windows `core.autocrlf=true` 檢出可能引入 CRLF，`.env.example` 值尾 `\r` 有真實解析風險）——已補齊；141 檔全數被規則涵蓋（`#171` fresh clone 覆驗 142 檔——涵蓋本檔）；repo 內文字檔 0 CR 位元組。
- **README 目錄結構勘誤**：`Map/*` 原列為追蹤資產但 **0 個 Map 檔入庫**——已改註明「不入庫」（官方客戶端自備；`Fx.idd.zip` 內含 `Fx.idd`）。
- **現行值文件勘誤**：`FINAL_AUDIT_REPORT.md`／`docs/AUDIT_LOG.md` 兩處「現行值（2026-12-13 第二十輪）」降級為「上一現值參考（保留不動）」並置入 `#168` 現行值；README 快速開始 `bun test` 736→**850 pass／2,339,686 expects**（`#168` 現行值）。
- **驗證（全新實跑）**：見 `docs/inventory/MAINTENANCE_LOG.md` `#169` 條目（本輪 src／tests **零變更**）。
- **誠實聲明**：真實 Windows CA.exe 實機點按仍未驗證；Docker daemon 未實跑；無 LICENSE。

## 現況（2026-12-14，`#168` 四類竭盡盤點第十八輪：機器掃描全綠＋新角度 4 項實測發現修復）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-17`）。

- **機器掃描全綠（全新實跑）**：TODO/FIXME/`as any`/ts-ignore/空 catch **0**；死匯出 **0**（528 個 src 匯出符號全域引用掃描）；混合控制字元 **0**；`BNB_*` env src 56 token ↔ `.env.example` 53 **0 缺 0 多**（3 個差額＝TS 常數）；documented opcode ↔ router case **235 = 235**；md 相對連結＋**錨點**複掃 **0 斷鏈**（新角度：此前僅查檔案路徑）；`git fsck` **exit 0**；追蹤檔 **141**（0 執行位／0 零位元組）；`bun audit` **0 漏洞**。
- **新發現並修復（4 項）**：① `server/README.md` 導覽列錨點斷鏈（`…loading-channel-info-fix` → 實際 GitHub slug `…loadingchannelinfo-fix`）；② Docker HEALTHCHECK probe 常數（`Buffer.from([3,0,5,0xa6])`／`030002b3`）此前無測試守門——新增 Phase 123 延伸測試自 `LOGIN_PROBE_REQUEST/RESPONSE` 推導對帳，drift 即紅；③ `extraMaps[]` 運算子面零文件——新增 `server/README.md` 欄位語意區塊＋`externalConfig.ts` 註解，明確載明 `themeType`＝客戶端可見性 tier（一般帳號 `0` 可見，非 0 隱藏），重演 `#167` 誤配的文件缺口已補齊；④ 文件引用 `catalogs.ts` 行號基於 `#167` 前狀態——記錄為勘誤（歷史行號不改寫），並記錄 `CxUni.fft`≡`CxUniGulim.fft`、`CxUniBold.fft`≡`CxUniGulimBold.fft` 為官方套件同內容異名（不刪不改）。
- **新增測試**：`tests/e2e_server.test.ts` Phase 123 延伸 1 例（Docker HEALTHCHECK 漂移守門）——`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**；`tsc --noEmit` **0 錯誤**；coverage（lcov 重生、驗後即刪）**99.08% line（25,439/25,676）／files＝44**、lcov `DA:0` **237 行／15 檔**（逐檔分佈與 `#167` 完全一致）；src **37,882 行／45 檔**；test LOC **62,099**。
- **誠實聲明**：真實 Windows CA.exe 實機點按仍未驗證；Docker daemon 未實跑（僅 Dockerfile/compose/CI 靜態對帳＋HEALTHCHECK 常數守門測試）；無 LICENSE。
- **變更**：`server/README.md`、`server/src/data/externalConfig.ts`（註解）、`server/tests/e2e_server.test.ts`、`docs/inventory/F_CONCERNS_RESOLVED.md`、`docs/inventory/MAINTENANCE_LOG.md`、README／`docs/EXHAUSTIVE_INVENTORY.md`／`docs/SERVER_AUDIT.md`／`docs/inventory/SUMMARY.md`（現行值）。
- **CI**：run `49278396015` **success**（HEAD `e0e5d42`，2m35s）。

## 現況（2026-12-14，`#167` 選地圖畫面清單空白根因修復）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目與 [`docs/packets/02_SHARED_STRUCTS.md`](docs/packets/02_SHARED_STRUCTS.md) §13「206 地圖清單表欄位序與客戶端可見性閘門」）。

- **實機回報**：TW v34 全新帳號進入選地圖畫面，**清單一片空白**（重現＝選地圖畫面／blank_list／無 `Fx.idd`／`bun run` 啟動）。
- **根因（CA.exe 逆向，非伺服器設定缺漏、非 `Fx.idd` 缺失）**：`S→C 206` map SmartStream entry 有三道客戶端可見性閘門同時不成立——`+4 themeType: 1..10`（`sub_50BADE` 只保留 `entry+4 == CDynamicMapMan+72`＝一般帳號權限桶 `0`；非 0 整列剔除）、`+152 flagA: 0`（`sub_50AF68` MapGroupVisible registry 閘門，全新安裝各群組全 hidden；`sub_509870` ∈ {1,5,6,7} 才繞過）、`+205 enabled: 0`（`sub_50A11E` 正常大廳閘門，`sub_50983F` 硬性拒絕）。`Fx.idd` 僅供進入地圖時裝入 `Map/*` 圖素，清單繪製不依賴它。
- **修復（最小）**：`DEFAULT_MAPS` 12 筆 `themeType` → **`0`**；`encodeMapListStream` `+152` → **`1`**、`+205` → **`1`**（`+153 flagB`、`+204 reqLevel` 維持 0；`1` 不觸發 `sub_5099B6`/`sub_5096C1` premium/special 檢查，且起戰前驗證路徑 `!sub_509870` 跳過 maxPlayers 比較）。`+228` derived 維持 modeFlags=0 ⇒ 0。
- **驗證（全新實跑，環境重建後）**：`tsc --noEmit` **0 錯誤**；`bun test` **849 pass／0 fail／2,339,681 expects／15 檔**（新增 `tests/crypto_codec.test.ts` `Phase 238` 3 例守衛 206 可見性閘門）；`bun audit` **0 漏洞**（28 packages）；coverage（lcov 重生、驗後即刪）**99.08% line（25,439/25,676）／files＝44**、lcov `DA:0` **237 行／15 檔**（與 `#164` 分佈一致；`#166` 的 236 為當時值保留，不改歷史）；src **37,878 行／45 檔**；test LOC **62,085**。述詞模擬（`sub_50BADE`／`sub_509870`／`sub_50983F`／`sub_509F1A`）：全新一般帳號視角 **12/12 可見**（修復前 0/12）。另：沙箱 `.git` 淺 clone 索引僅認 33 個二進位、`server/` 全數 untracked——本輪已以 `git fetch` + `git reset --mixed 0cebd4b` 重建（工作樹零改動、僅 `catalogs.ts` 為修復）；解壓驗證用 `Fx.idd`（113,797,734 B）已刪；`bun install` 補齊 `node_modules`（本輪初 `bun test` 中斷：`iconv-lite` 缺失，19/14/14，不計為修復結論）。
- **誠實聲明**：本輪**仍未在真實 Windows CA.exe 上點按驗證**；正確性依據為二進位逐行對照＋協定級 e2e＋述詞模擬。請在真實客戶端確認選地圖畫面出現 12 筆地圖。Docker 未實跑；無 LICENSE。
- **變更**：`server/src/data/catalogs.ts`、`server/tests/crypto_codec.test.ts`（`Phase 238` ×3）、`docs/packets/02_SHARED_STRUCTS.md`、`docs/inventory/MAINTENANCE_LOG.md`、README／server README／`docs/EXHAUSTIVE_INVENTORY.md`／`docs/SERVER_AUDIT.md`（現行值）。
- **CI**：run `49273690926` **success**（HEAD `39aedc9`，2m16s）。

## 現況（2026-12-14，`#155`–`#160` DA:0 裁定輪）

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/I_ENV_LIMITS.md`](docs/inventory/I_ENV_LIMITS.md) §II-7～§II-12 與 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) `#155`–`#160`）。

- **src 零變更**：本段全部輪次僅 `tests/da0_handler_arms.test.ts`（現 **184 例**）＋ docs 變更；src 維持 **37,795 行／45 檔**，test **61,914 行**。
- **驗證（最終實跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **845 pass／0 fail／2,339,471 expects／15 檔**；`bun --coverage` **99.08% line（25,395/25,632）／files＝44**（驗後 `coverage/` 已刪）。
- **覆驗（`#163`，2026-12-14；HEAD `9a73cdd` 全新重跑）**：`tsc --noEmit` **0 錯誤**；`bun test` **845 pass／0 fail／2,339,471 expects／15 檔**（142.5 s）；lcov **99.08% line（25,395/25,632）／files＝44**；DA:0 **237 行／15 檔**逐檔分佈與 `#158` 完全一致（server 45／udp 40／smokeProbe 40／makeMultisvr 36／packArchive 18／packSubformats 16／square 12／spritePng 10／login 6／social 4／adminCli 4／game 2／shop 2／catalogs 1／router 1）；`coverage/` 驗後即刪；`#161`／`#162` 純文件輪無漂移。
- **竭盡式四類全庫複核（`#164`，2026-12-14；HEAD `8a5ec50`；環境重建後全新實跑）**：TODO/FIXME/`as any`/ts-ignore/空 catch **0**；靜默 catch 79 處逐一歸因全為刻意；switch default **8/8**；`process.env` config.ts 外僅 4 處刻意且有註解、**51 個 `BNB_*` 全有文件記載**；`bun audit` **0 漏洞**；md 相對連結 **0 斷鏈**；`tsc --noEmit` **0 錯誤**；`bun test` **845 pass／0 fail／2,339,471 expects**；lcov **99.08% line／files＝44**；DA:0 **237 行／15 檔**（分佈不變）；**零 src 變更**。本輪含 `.git` 重建為淺 clone 之修復紀實（141/141 檔 byte-exact 比對＋`reset --mixed`）。
- **商場進不去修復（`#165`，2026-12-14）**：根因＝TW v34 主連線 TCP 共用（Login/Channel/Game/Shop/Market）與本服 ACL 封鎖 C→S 37 衝突；`router.ts` gate 放寬（channel/square rides 37，與 CS 6 同認證語義）、新增 e2e 回歸測試；**846 pass／2,339,559 expects；99.08% line／DA:0 237 行／15 檔不變**；Phase 32 (8)/Phase 207 依新語義更新。CI run `49256795811` **success**（HEAD `b39e27d`）。

- **`#166` 全庫再盤點與 Prometheus HELP 補齊（2026-12-14）**：四類（未知／有疑慮／硬編碼／缺失未實作）再機器複核——TODO/FIXME/`as any`/ts-ignore/空 catch **0**；`adminCli stats` 之 SQL identifier 已有 `/^[A-Za-z_][A-Za-z0-9_]*$/` 防護；`.env.example` ↔ src 53 個真實 `BNB_*` env **0 缺 0 多**（56 個 token − 3 個 TS 常數 `BNB_ANIM_TICK_MS`／`BNB_ITEM_ANIM_TICKS`／`BNB_PLAYER_COLORS`）；documented opcode ↔ router case **234/234**；`prom` 44 `# TYPE` ＋ **新增 44 `# HELP`**（`formatPrometheusMetrics`；e2e 斷言 HELP 44 條、且 HELP/TYPE 指標名集合一致）；README `#164` 條目重複句勘誤。**現行值**：`bun test` **846 pass／0 fail／2,339,561 expects／15 檔**；coverage **99.08% line（25,440/25,676）／files＝44**；lcov `DA:0` **236 行／15 檔**（server.ts 45→**44**；其餘逐檔不變；不宣稱清零）；src **37,847 行／45 檔**；test LOC **61,967**；`bun audit` **0 漏洞**（28 packages）。CI run `49260508362` **success**（HEAD `ba34b6d`）。
- **DA:0 裁定窮盡**：lcov `DA:0` **237 行／15 檔，0 行 A 類、0 行未裁定**（489→448→391→349→308→294→282→269→241→237 演進；每行皆落測或歸入 B/C/D，詳見 I_ENV_LIMITS §II-3～§II-12）。**不宣稱清零**。
- **新增守衛（`tests/da0_handler_arms.test.ts` Phase 234g–237）**：room eviction/vote-kick 空目標、C→S 101 超限吞包、mapDefMap 清空 fallback、exchange title-ticket/ExLucciTax 全鏈、`allocateAuthKey` 碰撞/64 次耗盡 throw、`createRoom` 通道滿額→reaper 回收復用、`Fx.idx` 不可讀 fallback、GM `/give` days=0 子項、guild mark/limit 券 tx 失敗→353/356 u8 27、guild open-join tx 失敗→298 u8 3、退會 `removeGuildMember` 失敗→299 u32 0、domino **head** 爆破臂、stale-cache board 靜默/309 u8 0、strictMapTileValidation 空 `Fx.idx` 啟動降級、oversized packet drop metric、non-RangeError handler→`handlerErrors++`、admin `delete-account` fall-through。
- **裁定更正（誠實揭露）**：`adminCli 1901`（A→D，上層通用 arity 閘先拒絕）、`square.ts 770-771`（A→D，size≥64 閘＋65-bound id scan 數學不可達）、`social.ts 494`（A→D，leaveChannel/close 同步清提案 entry）、`square.ts 1029`（A→C，join 330 自我描述分歧不可構造；語義等價 inline twin 231-233 已覆蓋）、`udp.ts 509/511-512`（A/B→D，MTUDPBase 254B 硬上限）、`smokeProbe.ts 209-210`（A→D，Mode-0 Connect 前僅能 decode Connect）。
- **入庫**：`56fd839`／`931e737`／`99cba1b`（Phase 235/236/237 補測）＋ `2370c52`／`2986c05`（裁定輪）＋ docs 回填；CI run `49198714065`／`49199498342`／`49200297448`／`49200732833`／`49201179240` 皆 **success**。
- **不變**：Docker daemon 未實跑；Windows CA.exe 未實機點按驗證；無 LICENSE；官方營運資料為重建/示範。

## 現況與限制（誠實聲明）

- **無 Windows 實機驗證**：`CA.exe` 端對端渲染／GUI 行為未驗證；僅協定級與逆向靜態對照。
- **官方營運資料**：道具／商店／任務目錄為重建／示範資料，非官方正式值；`.ssd` 官方簽章驗證不存在（僅結構與 CRC 檢查）。
- **外部契約**：SSO／金流／官方 IdP 無法補齊（無金鑰）；Beanfun 為本機 dev 預設。
- **客戶端信任模型**：部分 C→S 語意（如競速計數器、地面狀態驗證）客戶端本就不授權伺服器權威，屬刻意限制（見
  `docs/inventory/I_ENV_LIMITS.md` §I）。
- 本儲存庫包含原始客戶端二進位僅為逆向與互通性研究目的；重新散布前請自行評估當地法律。

## 稽核與盤點

- `docs/EXHAUSTIVE_INVENTORY.md`：全部未知／有疑慮／硬編碼／缺失項目之盤點與修復紀錄（含 2026-12-10 FK
  pragma／chmod 0600 修復）。
- `docs/SERVER_AUDIT.md`：逐項追蹤主體（Phase 166–177，38 項審查清單）。
- `docs/AUDIT_LOG.md`：逐輪稽核紀錄彙編（`#79`–`#152`，本索引＋`docs/audit/` 四個分檔 §A／§B／§C／§D，最新在各節最上）。
- `docs/packets/`：協定規格分冊（`00_INDEX`–`10_PACK_ARCHIVE_AND_ASSETS`），含覆蓋率稽核與型別清單。
- `docs/inventory/TRACKED_ASSETS.md`：148 個追蹤檔案之用途裁定（`#172` 新增 `.github/dependabot.yml` 後 142+1→143；`#175` 入庫 `SECURITY.md` 後 143+1→144；`#177` 第六段入庫 4 個 community-health 文件後 144+4→**148**；原 142 檔於 `#171` 覆驗）（含根目錄官方二進位之零引用檔逐一佐證、完整 SHA-256、尺寸核對、不臆測清單）。
- 歷次逐輪數值（測試數／coverage／冒煙／CI run）以 `docs/inventory/H_REVERIFICATION.md` §H 與 `docs/AUDIT_LOG.md`
  各輪紀錄為權威；本 README 僅保留現行值。

## 現況（2026-12-14，`#177` 第六段：owner 裁決落文 — community health 文件＋備份刪除（tracked 144→148））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) `#177` 第六段與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-29`）。**本輪零 src／零 test 變更。**

- **裁決（您於 2026-12-14 明示）**：① `master` **完全不動**——不改寫、不併入；`#176`／`#177` 所列 master 4 個含個 Gmail commit 保持原樣，不另行裁處。② 備份分支 `backup/pre-mailmap-823c161`（尖端 `823c161`，僅本地、遠端從無）已依指示**刪除**；`/tmp/sha-map.txt`／`/tmp/mailmap.txt`（含個 Gmail 之對照表）已**刪除**。③ LICENSE 維持**不加**。④ community health 文件——**本輪採最優自定**：僅加工程事實類文件（`CONTRIBUTING.md`／`.github/PULL_REQUEST_TEMPLATE.md`／`.github/ISSUE_TEMPLATE/bug_report.md`／`.github/ISSUE_TEMPLATE/feature_request.md`）；**不含政策文本**（CODE_OF_CONDUCT／LICENSE 屬維護者政策裁決，不代為採用；如需請開 issue 徵詢）。⑤ Settings 項目（PVR／Dependabot alerts／wiki／projects／branch protection）session token 無 admin 權限（403／disabled），**不動**；最優可行動作＝完整如實記載＋owner checklist（見下）。⑥「只動 `arena/4d7fcb9c-bnb-tw-34`」——本輪全部變更均於該分支，master 未觸碰。
- **新增文件（4 檔，+6,267 B）**：`CONTRIBUTING.md`（工程事實：環境、開發命令、PR 鐵律、env 一致性四處、裁決事項）、`PULL_REQUEST_TEMPLATE.md`（資產零變更／docs 現行值同步／CI 全綠檢查表）、`ISSUE_TEMPLATE/bug_report.md`（含「安全性漏洞改走 SECURITY.md」警示）、`ISSUE_TEMPLATE/feature_request.md`。
- **tracked：144→148**；官方資產／src／tests／lockfile **零變更**；表單與連結已隨提交同過 md anchor／LF／BOM 複掃（0 斷鏈）。
- **歷史條目保留**：`#175`／`#176`／`#177` 各條目中「備份分支保留」為**歷史當時值**，不改；現況以本節為準（備份已依您指示刪除）。
- **仍需您裁決／Settings 操作（不變）**：PVR 啟用（403）；Dependabot alerts 啟用（disabled）；wiki／projects 如未使用建議關閉（公共 wiki 攻擊面）；branch protection 是否已設（403，未知）；CoC 採用與否；arena→master 合併時機（您現指示不動 master）。

## 現況（2026-12-14，`#177` 第七段：入庫後收尾覆驗＋`/tmp` 清理（read-only；docs-only））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) `#177` 第七段與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-30`）。**本輪零 src／零 test 變更。**

- **遠端覆驗（arena 分支，`b553233` 後）**：contents API 逐檔確認 4 個 community health 檔存在且大小與本地逐位一致 ✓。
- **eol／mode 複核**：4 新檔 `check-attr` → `text=set`／`eol=lf`；全庫 `i/lf` **115**＋`i/-text` **33**＝**148**；modes 148×`100644` ✓。
- **YAML 實跑解析**：`ci.yml`／`dependabot.yml`／2 個 issue template frontmatter 全解析（`on`→`True` 屬 YAML 1.1 慣例，GitHub Actions 為字串鍵，非缺陷）✓。
- **md anchor 複掃**：40 md／403 候選連結／**0 斷鏈** ✓；present-tense `144` 殘留：**0**（全數歸位 148；剩餘皆歷史當時值）✓。
- **community profile（default＝master）**：health **0%** 不變（master 不動，您裁決）；arena 側已齊備，併入後即達標。`issues/templates` REST 端點不存在（404，僅記錄）。
- **`/tmp` 清理**：`pre-repair-README.md`／`origin-README.md`（各含個 Gmail ×2）、`pre-rewrite-log.txt`（改寫前 SHA/subject dump，同 `/tmp/sha-map.txt` 類）、`dangling_1113b586.md`、`ws_sha.txt`、**`/tmp/rewrite`（340 MB；改寫後 clone，實測 0 個人 Gmail、身分全 noreply，與遠端冗餘）**——/tmp 400+ MB → **22 MB**。保留：`filterrepo/`（`filter-repo` 工具，如您日後指示改寫 master 備用）、清單類 txt（無個人資料）、`bnb-noassets-*`（出處不明，未刪）、平台目錄（未動）。
- **tracked 148**；工作樹乾淨；官方資產／src／tests／lockfile **零變更**。

## 現況（2026-12-14，`#177` 第八段：公開面盤點＋fresh-clone 終驗 HEAD `31a6bdd`（read-only；docs-only））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) `#177` 第八段與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-31`）。**本輪零 src／零 test 變更。**

- **遠端 refs 盤點**：`arena/4d7fcb9c-bnb-tw-34`＝`31a6bdd`＝本地 HEAD ✓；`master`＝`bd30d9b`（未動）；`refs/pull/1..5/head`＝`e19e4fc`／`b62f818`／`fb7e26d`／`af379bd`／`d323de6`，**作者經 API 驗證全為 GitHub noreply**（無個人 Gmail）；`e19e4fc`／`b62f818`／`fb7e26d`／`d323de6` 僅遠端存在（PR 紀錄，無法刪除、亦無個資）。arena 領先 master **264** commits。
- **wiki**：`wiki.git` → **Repository not found**——**無任何已發佈頁面**（公共 wiki 攻擊面實際為空；旗標是否關閉仍待您 Settings 裁決）。
- **projects**：REST 404（classic projects 無內容）。
- **actions/permissions、webhooks、deploy keys**：全 **403**（admin 需要；未知，未動）。`annotations` 端點 404（路徑不符；僅記錄）。
- **fresh-clone 終驗（HTTPS，`--single-branch` @ `31a6bdd`）**：`git fsck` **0 dangling** → tracked **148** → 4 個 community health 檔齊 ✓ → `bun install --frozen-lockfile` → `tsc --noEmit` **0 錯誤** → `bun test` **850 pass／2,339,686 expects／15 檔**（157.1 s）→ clone 驗後已刪。
- **結論**：公開面盤點完畢；fresh-clone 終驗全綠；**無任何個人 Gmail 新暴露面**；剩餘風險＝`master` 4 commits（您裁決不動）＋GitHub 快取（不可移除）。

## 現況（2026-12-14，`#177` 第九段：四類竭盡再盤點之源碼深掃＋`.gitignore` 缺口修補（docs＋`.gitignore`；零 src／零 test））

> 上節戳值保留不動；本節只追加本輪實測現值（詳見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) `#177` 第九段與 [`docs/inventory/F_CONCERNS_RESOLVED.md`](docs/inventory/F_CONCERNS_RESOLVED.md) `F-32`）。**tracked 148；官方資產／src／tests／lockfile 零變更。**

- **新發現並已補實（缺失）**：`.gitignore` 缺三類規則——① `.env.*`（原僅 `server/.env`；`server/.env.production`／`.local` 未忽略，有誤提交真密鑰風險）→ 補 `.env`／`.env.*`（`!.env.example` 例外，實測 `.env.example` 仍可追蹤）；② `server/data/*.db-journal`；③ `*.pem`／`*.key`／`*.p12`／`*.pfx`。`git ls-files -i -c --exclude-standard` **0**；`.gitignore` 記載 SHA-256（TRACKED_ASSETS §C）已重蓋為 `1d30a667…`。
- **源碼深掃全綠**：`Buffer.allocUnsafe` **0**；`Math.random`（src）**0**（一律 CSPRNG）；SQL 插值僅 `adminCli stats` 且上有 `^[A-Za-z_][A-Za-z0-9_]*$` 識別碼閘（RangeError）✓；loose `==` 全為註解／base64；`parseInt` 皆帶 radix 16；`JSON.parse` 僅 2 處且皆 try/catch；`process.env` 於 src 僅 4 處且有註解；`err.message`→wire **0**；log PII **0**；測試 `.only/.skip/fit/xit` **0**。
- **疑慮裁定**：Prometheus 唯一 label `service`＝login/channel/shop/square **固定四值**（無 user-controlled）→ 無 cardinality bomb ✓；`setInterval` ×8（伺服模式刻意常駐；`SIGTERM/SIGINT`→`gracefulStop`→`process.exit(0)`；`unhandledRejection` 有 handler）✓；Map/Set 約 70 處枚舉——auth-token／rate-limit／UDP probe／relay／孤兒房皆有 orphan reaper（預設 15 s）；`externalConfig` 常數表；CLI 一次性——**0 新未實作項**。
- **界限（誠實）**：world.ts 會話狀態 Map 未逐一通讀（以 e2e 全綠與 `gracefulStop` 路徑為據）；不宣稱逐行審計。
