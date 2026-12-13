<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §I（環境限制與明確未完成項）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §I（環境限制與明確未完成項）。本文「本文件」皆指原文（即該索引檔）。

## I. 環境限制與明確未完成項（不虛報）

1. ~~`bun test` 未重跑~~ **已解決（2026-12-10）**：`bun` 1.4.5 由 npm registry（`registry.npmjs.org`）
   安裝成功；完整重跑
   **221 pass / 0 fail / 48,759 expects / 3 檔**；並修正 Phase 143 doc-parity 測試之過期 `187 → 189` 斷言（見
   §G-30）。
   `tsc --noEmit` 亦通過。
2. **無 Windows 實機**：CA.exe 端對端渲染／GUI 行為未驗證；僅逆向＋協定級 E2E（`e2e_server.test.ts`，46,993 行；
   `#152` 為當時值；現行值見 `docs/inventory/MAINTENANCE_LOG.md` 最新條目）覆蓋。
3. **官方營運資料**：catalogs 為重建/示範；`.ssd` 官方簽章驗證不存在（僅 CRC/表結構）；
   **570 地圖 2.5D 全量渲染已於 `#142` 實測完成**（570/570、0
   missingSprites、9,958 sprite 解析、3,852 固定道具全部繪製、0 failures）；官方營運資料（catalogs 為重建/示範；`.ssd`
   官方簽章驗證不存在）
   仍為外部限制。
4. **外部契約**：SSO／金流／官方 IdP 無法補齊（無金鑰）；Beanfun 為本機 dev 預設。
5. **歷史暫存檔**：`fix_*.ts`、`*.patch`、`test_wrapper*.js`、
   `tests_backup/`（實為**設定＋`.ssd` 備份，非測試程式**，名稱具誤導性）、
   `run_test_server_cwd*.js`、`C`（16 B，內容 `=== S- 130/131:`，shell 重定向殘留）等根目錄暫存物（untracked）
   **已於 #72
   依使用者裁定刪除**。
5b. **重複目錄**：根目錄 `assets/`（93 KB）與 `server/assets/`（83 KB）皆為 4 個 `.ssd` 之
**未被任何程式碼／文件／compose 引用**的
byte-identical 副本（md5 與根目錄 loose `.ssd` 完全一致；compose 僅掛載根目錄 `../csysstr.ssd` 等 loose 檔）——
屬冗餘重複，**已於
#72 依使用者裁定刪除**。
5c. **`tests_backup/config.json`**：舊 dev 設定（`127.0.0.1`、`0.0.0.0` 綁定、Argon2id `4096 KiB`／`time=1`、
Argon2id 弱參），**無任何密鑰／憑證**；僅供對照，**已於 #72 依使用者裁定刪除**。**（本輪第五續位元級複核：`tests_backup/` 全 6 檔皆與倉庫內對應檔逐位相同，
零唯一資料——已於 #72 裁定刪除。）**
6. **Lockfile**：`server/bun.lock` 已於 2026-12-10 以 `bun install --lockfile-only` 重新產生並**入庫**（bun 1.4.5、
   29 packages），`Dockerfile` 之 `--frozen-lockfile` 建置與 fresh clone 一致；`npm` 產物 `package-lock.json` 不存在、
   未產生。
7. ~~交付未 commit／未 push~~ **已解決（2026-12-10 #66 起）**：`docs/`、根目錄 `*.md`、`.github/workflows/ci.yml`、
   `server/` 原始碼與資產均已入庫並推送至 `origin arena/4d7fcb9c-bnb-tw-34`（merge `2788458` 起；`a43fe47` 為 #66 當時之現行值，
   其後每輪皆入庫並推送，現行 HEAD 見 `git log`）；`assets/` 重複目錄已於 #72 刪除。唯一不入庫者為 `.gitignore` 列舉之本機檔（
   `server/config.json`、`server/data/*.db*`、`node_modules/`、`coverage/` 等）。
   - **2026-12-13 第十五輪勘誤**：上述「每輪皆入庫並推送」於**本 clone 原先不成立**——此 clone（2026-12-13 11:26 自 `github.com/chuicb/BnB_TW_34` clone）的 `HEAD`＝`f31c03f`「Initial commit」，僅 33 個客戶端二進位為 tracked，`README.md`／`docs/`／`server/` 等全部為 untracked（`git status` 全 `??`）；先前各輪 commit 記錄不在本 clone 中。**結案（同日）**：`git fetch` 後確認遠端 `arena/4d7fcb9c-bnb-tw-34` 實為完整歷史（178 commits，頂端 `dac068c` 第十三輪）；本樹工作成果以僅九檔差分 **`c753996`** 入庫並推送（`dac068c..c753996`；`da46cb3` 全量 import 暫存 commit 未推送，其樹與 `c753996` 相同）。**CI run `49108394024` success（build-and-test）**。
8. **Docker build 未實際執行**：沙箱無 `docker` daemon；Dockerfile 為靜態審核＋測試 `Docker & doc parity` 斷言（
   `net.createConnection`／`030002b3`／`/health`，通過）＋
   `bun install --frozen-lockfile --production --dry-run` 驗證依賴解析（通過）＋`makeMultisvr.ts` CLI
   實際產生並比對位元組（通過）＋**2026-12-13 第十二輪腳本級重驗**：HEALTHCHECK 內嵌 `bun -e` 探針
   （第十二輪已修正其 `/health` fetch 未捕獲例外路徑——改 `.catch(() => null)`＋`!r || !r.ok` clean exit 1）對真實實例實測——
   健康 exit 0／TCP 關閉 exit 1／UDP probe 關閉 exit 1／metrics 關閉 clean exit 1（修正前 metrics 關閉＝未捕獲
   `TypeError`＋exit 1）；`docker build .` 與 compose 起服務須於具備 Docker 的環境驗證。

---

*本文件為 Phase 178 竭盡式盤點之權威清單；後續若發現新項目標，請更新本表並重跑 §H 驗證。*
