<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` 統計總覽。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) 統計總覽。本文「本文件」皆指原文（即該索引檔）。

## 統計總覽

| 類別 | 數量 | 說明 |
|---|---:|---|
| TS 原始檔 / 行數 | 39 / 36,907 | `find server/src -name '*.ts' -print0 \| xargs -0 cat \| wc -l`（2026-12-12 `#132` 現行值：36,907 行／**39 檔**（新增 `util/text.ts`）；`#131`／`#130` 36,907；`#120` 36,874／39；`#119` 36,843／38；2026-12-11 `#118` 36,843；`#108` 當時值 36,806） |
| C→S opcode（文件=路由） | **235 = 235** | 含 `CS 119` 未使用說明；234 活躍 |
| S→C 文件口徑對帳 | 331（逐 opcode 文件）+ 1（op-0 Connect）= **332**；`1..381 = 331 + 50` | 54 空號中 4 條（`35/36/37/197`）為文件化相容 ack（伺服器送出，計入 331）；餘 50 條為 `00_INDEX` 未使用空號（零客戶端 dispatch）；`1..381` 全數覆蓋無遺漏 |
| S→C opcode 已發送 | **199**（`withOpcode(N)` 唯一字面值 189，含 `tools/smokeProbe.ts` 之 `withOpcode(0, 2)` C→S 探針；加 11 個變數 opcode 呼叫點：`login.ts` syncTable `192/2/1/51`、`social.ts` `301/302`、`square.ts` `344/345`、`session.ts` sendEmpty `48/70/316`） | 199/199 皆有文件列；缺漏 0 |
| S→C 文件列但刻意不發送 | **132** | 見 §B |
| 靜默 NO-OP 之 C→S case | 33 | 見 §A，全部有註解與文件理由 |
| 文件修正（本次） | 24 處（§G #1–17、#21–22）＋#36–38（e2e 行數、adminCli 44、S→C 332 口徑、sub_/env 複驗註記、09 §3 對齊） | §G #18–20 為碼移除（死代碼），#23–35、#37 為驗證/打包/測試/逆向重建 |
| 二進位重驗（本次） | 13 項（F-1 ~ F-13） | 見 §F |
| Markdown 表格偏差 | **0** | repo-wide pipe 審計 |
| `as any` / `@ts-ignore` / TODO | **0** | src 與 tests 全文 |
| 寫死的憑證/金鑰/密碼 | **0** | 全文掃描 |

---
