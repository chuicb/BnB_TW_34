<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §E（設定／資料落差與暫存物）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §E（設定／資料落差與暫存物）。本文「本文件」皆指原文（即該索引檔）。

## E. 設定／資料落差與暫存物（不入庫）

| # | 項目 | 處置 |
|---|---|---|
| 1 | `server/config.json`（本機 `publicIp=127.0.0.1`）— 不入庫 | `.gitignore`；`config.example.json` 為範本 |
| 2 | `server/data/multisvr.local.ssd`（25 B，已入庫） | 本機 `.ssd` 定位檔；以 `bun run make-multisvr -- --out data/multisvr.local.ssd` 重建 |
| 3 | `server/node_modules/`（本次 `npm install --no-save typescript @types/bun` 產生，僅供 `tsc --noEmit`） | `.gitignore` 已涵蓋；Lockfile 已由 npm 產生並**移至 /tmp 暫存**（非 Bun 工作流） |
| 4 | 根目錄 `fix_*.ts`、`fix_*.patch`、`patch_all_tests.patch`、`test_wrapper*.js`、`run_test_server_cwd*.js`、`tests_backup/` | 歷史工作暫存（untracked）；**已於 #72 依使用者裁定刪除** |
| 5 | `assets/`、`server/assets/` 重複目錄（2026-12-10 前 untracked） | **已於 #72 刪除**；現行 repo 僅根目錄 loose `.ssd`，`docs/` 與 `*.md` 均已入庫並推送（見 #66 起 commit 鏈） |
| 6 | `Dockerfile`／`docker-compose.yml`／`.env.example`／`bun.lock` 存在且與 README 一致；Dockerfile 不再依賴未追蹤 `data/multisvr.local.ssd`（build-time 產生）；`.gitignore` 納入 `server/config.json` 與 `server/data/multisvr.local.ssd` | 文件敘述屬實（2026-12-10 強化） |
| 7 | 官方 570 地圖／Fx 資源為二進位資產 | 結構/表驗證（`#102`、`#142` `--deep` 0 errors）＋**2.5D 全量渲染已於 `#142` 實測完成**（570/570、0 missingSprites）；官方原版營運資料（catalogs/歷史經濟）仍為重建/示範，見 §C-8 |
| 8 | `Attr/ItemAttr` 116 筆 icon 中 11 筆缺失（`Icon/EventItem00`…`Icon/EventItem10`，對應 `Item/EventItem00..10`） | **官方 Fx.idx 未附**（TW v34 事件道具；ItemAttr 表引用不存在資源）；`--deep` 計 `itemAttr=105/116`；`fixedItems` 40/40 全數解析、dropOverrides 無影響；商城為重建/示範、不依賴；**不臆造圖示**；2026-12-13 第十九輪機器逐筆查核定案（詳見 `MAINTENANCE_LOG.md` 第十九輪條目） |

---
