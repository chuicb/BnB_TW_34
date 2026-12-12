# BnB TW v34（爆爆王 Crazy Arcade）伺服器重寫專案

> 非官方、逆向工程重構的 **爆爆王（Crazy Arcade / BnB）Taiwan v34** 私服伺服器（TypeScript 7.1 + Bun 1.4.5 + SQLite），目標為與原始 `CA.exe` 客戶端**位元級相容**的協議實作。本專案與 Nexon／Beanfun 官方沒有任何關聯，僅供互通性研究與 preservation 用途。

## 目錄結構

| 路徑 | 內容 |
|---|---|
| `CA.exe`、`CA.exe.c` | 原始 TW v34 客戶端二進位與其 `CA.exe.c` 參考反編譯碼（IDA Hex-Rays v9.5.0.261026，僅供對照） |
| `Fx.idx`、`Fx.idd.zip`、`CharTE.*`、`EmoTE.*`、`*.ssd`、`Cx*.fft`、`Map/*` | 原始客戶端資料檔（協定逆向與離線資產稽核的必要參考） |
| 根目錄 `*.ssd`（`csysstr`／`filterstr`／`fxdynimginfo`／`multisvr`） | 伺服器 `C→S 0` 熱同步與 `check-config` 交叉校驗所需原始資產（`BNB_ASSETS_DIR` 預設 `..`＝repo root；設空資料夾可停用；`server/data/multisvr.local.ssd` 由 `bun run make-multisvr -- --out data/multisvr.local.ssd` 再生）。Docker 映像以唯讀掛載 `/assets`（`docker-compose.yml` bind `../*.ssd`＋`Fx.idx`）提供同一資產 |
| `server/` | **伺服器本體**（原始碼、測試、Dockerfile、README）——使用說明見 [`server/README.md`](./server/README.md) |
| `docs/` | 封包規格文件（`docs/packets/00..10`）、`SERVER_AUDIT.md`、`AUDIT_LOG.md`、`EXHAUSTIVE_INVENTORY.md` |
| `PACKET_PROTOCOL.md` | 封包協定總表（C→S 235／S→C 332 口徑） |
| `FINAL_AUDIT_REPORT.md` | 稽核總報告（Phase 176／177 主體；逐輪戳記見 `docs/AUDIT_LOG.md` §A） |

## 快速開始

```bash
cd server
bun install
bun test            # 448 pass / 0 fail / 2,325,929 expects / 12 檔（2026-12-12 #150 重驗；#149 為 445 pass / 2,325,920 expects / 12 檔）
bun run typecheck   # tsc --noEmit（strict）
bun run start       # 啟動 6 個服務（預設 127.0.0.1:3838..3850）
```

完整環境變數、設定白名單、GM 指令、Docker（非 root／read-only／cap_drop ALL）與部署說明：[`server/README.md`](./server/README.md)。

## 現況（2026-12-12，`#150` 後）

- **自動測試**：協定級 E2E（模擬 `CA.exe` 客戶端）全綠——
  **448 pass / 0 fail / 2,325,929 expects / 12 檔**（`tests/` 12 檔、52,195 行；
  `#150` 新增 Phase 228 守衛（`defensive_branches.test.ts`：S→C 超載丟包可觀測性）；
  `#149` 新增 Phase 227 守衛；`#148` 新增 Phase 226 守衛；`#147` 新增 Phase 213–225 補測）。
- **測試覆蓋率**（`bun test --coverage --coverage-reporter=lcov`，2026-12-12 `#150` 實測）：
  全檔 **94.42% line（23,748/25,152）／97.06% function（1,353/1,394）**，files＝38；
  lcov `DA:0`（未覆蓋行）自 `#149` 之 **1,398 行／20 檔** 升至 **1,404 行／20 檔**
  （`LF` 25,138→25,152／`LH` 23,740→23,748——+6 未覆蓋行皆為 `server.ts` 新增之
  超載封包丟包 hook 註冊段，僅真超過 131,070 B 之 S→C 封包可觸發，測試環境不可達）。
- **實機冒煙**（2026-12-12，全新臨時實例 ports `36000`-`36004`／metrics `36006`）：7/7 PASS
  （UDP `030002b3`、4×TCP ver=34（login ssdSync `[192,2,1,51]`）、channel/shop/square ver=0/34、
  anon `/metrics` 401、Bearer prom 恰 44 `# TYPE`（新增 `bnb_oversized_packets_dropped_total`）、
  `/health` 200（36 B）；SIGTERM 乾淨停機；臨時 DB `0600` 已刪）。
- **原始碼**：src LOC **37,010**（39 檔；`#150` 本輪有 src 變更：S→C 超載封包
  丟包可觀測性 hook＋`bnb_oversized_packets_dropped_total` 指標）；test LOC **52,195**。
- **文件**：逐輪稽核紀錄見 `docs/AUDIT_LOG.md`（§A＝`FINAL_AUDIT_REPORT.md` 戳記／§B＝`packets/09` 現行數值覆核戳記／§C＝`SERVER_AUDIT.md` 再驗段；最新在各節最上）；
  逐項追蹤主體見 `docs/SERVER_AUDIT.md`（`FINAL_AUDIT_REPORT.md` 保留 Phase 176／177 主體）、`docs/EXHAUSTIVE_INVENTORY.md`
  （§A–§I 盤點總表，§G 輪次表、§H 重驗清單）。
- **CI**：`.github/workflows/ci.yml`（push/PR 跑 typecheck + 測試；action 以 commit SHA 釘選；
  `contents: read`；同 ref concurrency 取消過時執行）。

## 現況與限制（誠實聲明）

- **無 Windows 實機驗證**：`CA.exe` 端對端渲染／GUI 行為未驗證；僅協定級與逆向靜態對照。
- **官方營運資料**：道具／商店／任務目錄為重建／示範資料，非官方正式值；`.ssd` 官方簽章驗證不存在（僅結構與 CRC 檢查）。
- **外部契約**：SSO／金流／官方 IdP 無法補齊（無金鑰）；Beanfun 為本機 dev 預設。
- **客戶端信任模型**：部分 C→S 語意（如競速計數器、地面狀態驗證）客戶端本就不授權伺服器權威，屬刻意限制（見 `docs/EXHAUSTIVE_INVENTORY.md` §I）。
- 本儲存庫包含原始客戶端二進位僅為逆向與互通性研究目的；重新散布前請自行評估當地法律。

## 稽核與盤點

- `docs/EXHAUSTIVE_INVENTORY.md`：全部未知／有疑慮／硬編碼／缺失項目之盤點與修復紀錄（含 2026-12-10 FK pragma／chmod 0600 修復）。
- `docs/SERVER_AUDIT.md`：逐項追蹤主體（Phase 166–177，38 項審查清單）。
- `docs/AUDIT_LOG.md`：逐輪稽核紀錄彙編（`#79`–`#151`，§A／§B／§C 三節，最新在各節最上）。
- `docs/packets/`：協定規格分冊（`00_INDEX`–`10_PACK_ARCHIVE_AND_ASSETS`），含覆蓋率稽核與型別清單。
- 歷次逐輪數值（測試數／coverage／冒煙／CI run）以 `docs/EXHAUSTIVE_INVENTORY.md` §H 與 `docs/AUDIT_LOG.md` 各輪紀錄為權威；本 README 僅保留現行值。
