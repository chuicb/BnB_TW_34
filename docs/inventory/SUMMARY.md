<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` 統計總覽。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) 統計總覽。本文「本文件」皆指原文（即該索引檔）。

## 統計總覽

| 類別 | 數量 | 說明 |
|---|---:|---|
| TS 原始檔 / 行數 | 45 / 37,882 | `find server/src -name '*.ts' -print0 \| xargs -0 cat \| wc -l`（2026-12-14 `#168` 現行值：37,882 行／**45 檔**；`#167`：37,878；`#166`：37,847；2026-12-13 第二十輪現行值：37,795 行／**45 檔**；第十九輪文件值 37,767／45——本輪 src 零變更，差異待查；第六輪 37,413／45；第五輪：37,228／44；2026-12-12 `#132`：36,907／39；`#108` 當時值 36,806） |
| C→S opcode（文件=路由） | **235 = 235** | 含 `CS 119` 未使用說明；234 活躍 |
| S→C 文件口徑對帳 | 331（逐 opcode 文件）+ 1（op-0 Connect）= **332**；`1..381 = 331 + 50` | 54 空號中 4 條（`35/36/37/197`）為文件化相容 ack（伺服器送出，計入 331）；餘 50 條為 `00_INDEX` 未使用空號（零客戶端 dispatch）；`1..381` 全數覆蓋無遺漏 |
| S→C opcode 已發送 | **204**（`withOpcode(N)` 唯一字面值 **194**，含 `tools/smokeProbe.ts` 之 `withOpcode(0, 2)` C→S 探針，故 S→C 字面值 **193**；加 11 個變數 opcode 呼叫點：`login.ts` syncTable `192/2/1/51`、`social.ts` `301/302`、`square.ts` `344/345`、`session.ts` sendEmpty `48/70/316` → 193＋11＝204） | 204/204 皆有文件列；缺漏 0（2026-12-13 第六輪重驗：`61504f1` 新增 `289`、`f71b401` 新增 `335/336/338`） |
| S→C 文件列但刻意不發送 | **127**（第十九輪機器重驗：331−204；`emitted ∩ unused-54 = {35,36,37,197}`） | 見 §B |
| 靜默 NO-OP 之 C→S case | 33 | 見 §A，全部有註解與文件理由 |
| 文件修正（本次） | 24 處（§G #1–17、#21–22）＋#36–38（e2e 行數、adminCli 44、S→C 332 口徑、sub_/env 複驗註記、09 §3 對齊） | §G #18–20 為碼移除（死代碼），#23–35、#37 為驗證/打包/測試/逆向重建 |
| 二進位重驗（本次） | 13 項（F-1 ~ F-13） | 見 §F |
| Markdown 表格偏差 | **0** | repo-wide pipe 審計 |
| `as any` / `@ts-ignore` / TODO | **0** | src 與 tests 全文 |
| 寫死的憑證/金鑰/密碼 | **0** | 全文掃描 |
| CI 供應鏈閘（`#172`） | **`bun audit`＝CI build gate；Dependabot 週更（僅 github-actions）** | audit 乾淨樹 exit 0／含漏洞 fixture exit 1（已雙態實證）；Dependabot 首次 PR 依週期觸發，**尚未實測** |
| 日期戳全庫勘誤＋新角度複查（`#174`） | **93 處 `2026-12-05`→`2026-12-14`；tracked 143 不變** | 本輪含 `.git` 重建事件結案（`reset --mixed origin/arena/4d7fcb9c-bnb-tw-34`→`7b18b40`）；action SHA 釘選 API 驗證；compose↔Dockerfile EXPOSE 6/6 對齊；secrets／高熵掃描全綠；雙跑 `bun test` 850 pass 一致；詳見 [`MAINTENANCE_LOG.md`](./MAINTENANCE_LOG.md) `#174`／`F_CONCERNS_RESOLVED.md` `F-23`／`TRACKED_ASSETS.md` §G |
| 資產完整性重驗（`#173`） | **39 根目錄檔 SHA-256：36 一致／3 記載值更新** | **33 官方檔案 bit-perfect**；3 檔為已記載輪次之文件/設定變更（記錄於 `TRACKED_ASSETS` §C-1）；`bun.lock` 溯源 28/28 完整性雜湊、全預設 registry、授權全 MIT/Apache-2.0 |
| 四類再盤點＋`.gitignore` 缺口修補（`#177` 第九段） | **148 / 148** | 源碼深掃全綠（allocUnsafe/Math.random/SQL 插值閘/loose==/JSON.parse/process.env/err→wire/PII/.only/.skip 皆 0；Prometheus 標籤僅 `service` 4 固定值；setInterval 伺服未 unref 屬刻意；reaper 覆蓋 auth-token/rate-limit/UDP/孤兒房）；**`.gitignore` 補齊 `.env.*`＋`!.env.example`／`*.db-journal`／`*.pem|key|p12|pfx`**（誤 commit 密鑰缺口）；`.gitignore` SHA-256 記載值重蓋；詳見 [`MAINTENANCE_LOG.md`](./MAINTENANCE_LOG.md) `#177` 第九段／`F_CONCERNS_RESOLVED.md` `F-32` |
| owner 裁決落文：community health 文件（`#177` 第六段） | **148 / 148** | 新增 `CONTRIBUTING.md`＋`.github/PULL_REQUEST_TEMPLATE.md`＋`.github/ISSUE_TEMPLATE/{bug_report,feature_request}.md`（+6,267 B；不加 CODE_OF_CONDUCT／LICENSE——政策文本不代採用）；master 不動（您裁決）；備份分支 `backup/pre-mailmap-823c161` 與 `/tmp/{sha-map,mailmap}.txt` 依指示刪除；官方資產／src／tests 零變更；詳見 [`MAINTENANCE_LOG.md`](./MAINTENANCE_LOG.md) `#177` 第六段／`F_CONCERNS_RESOLVED.md` `F-29` |
| 歷史 metadata 最終稽核（`#177`） | **144 / 144** | 全歷史訊息/身分掃描 0 個 Gmail 位址；master 分歧定量（merge-base `f31c03f`；arena +249；master 獨有 5 commits，其中 4 含個 Gmail）；Dependabot alerts **disabled**（admin 設定）；community profile **0%**（master 分支）；`bun audit` 0；tracked 144 不變；詳見 [`MAINTENANCE_LOG.md`](./MAINTENANCE_LOG.md) `#177`／`F_CONCERNS_RESOLVED.md` `F-26`／`F-27`（#177 精度修正：Gmail 敘述 3→5、246→250） |
| 改寫後完整性覆驗（`#176`） | **144 / 144** | eol 111＋33、BOM 0、Windows 檔名 0、anchor **0 斷鏈**、33 官方二進位 SHA-256 重驗（37/39 一致；2 處重蓋記載值、官方資產 0 變更）、src/tests/lockfile byte-identity 空 diff；詳見 [`MAINTENANCE_LOG.md`](./MAINTENANCE_LOG.md) `#176`／`F_CONCERNS_RESOLVED.md` `F-25`／`TRACKED_ASSETS.md` §I |
| 歷史改寫＋SECURITY.md（`#175`） | **144 / 144** | root 39→**40**（`SECURITY.md`）；其餘 104 檔不變；`git filter-repo --mailmap` 改寫 `bd30d9b` 個 Gmail→noreply（246 commits 重雜湊、tree 全不變、548 處 SHA 文件參照對齊；`--force-with-lease` push；**master 未觸碰**）；PVR 啟用遭 403（需您於 GitHub 設定頁啟用）；詳見 [`MAINTENANCE_LOG.md`](./MAINTENANCE_LOG.md) `#175`／`F_CONCERNS_RESOLVED.md` `F-24`／`TRACKED_ASSETS.md` §H |
| 追蹤檔案完整性（`#169`／`#171`／`#172`） | **143 / 143** | 根目錄 39 檔逐一用途＋SHA-256 見 [`TRACKED_ASSETS.md`](./TRACKED_ASSETS.md)；`#171` fresh clone 覆驗 142 檔全 mode `100644`、0 零位元組、`git fsck` exit 0、`bun install`→`tsc`→`bun test`（850 pass）全綠；`#172` 新增 `.github/dependabot.yml` 後現行 **143** 檔（142+1） |

---
