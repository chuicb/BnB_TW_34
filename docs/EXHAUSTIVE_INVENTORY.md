# 全量盤點：未知／有疑慮／硬編碼／缺失未實作清單（Phase 178，2026-12-10，本輪續：FK pragma 修復＋config 對稱覆核）　**（#142 續：全庫盤點收尾＋官方 570 地圖 2.5D 全量渲染實測；§C-14／§E-7／§I-3 關閉）**　**（#143 續：供應鏈／build／env 閉環機械複核）**　**（#144 續：倉庫衛生／分支全量對帳／二進位資產完整性閉環）**　**（#145 續：README env 表↔src 預設值三方核對＋docs § 交叉引用機械對帳）**　**（#146 續：DB schema↔查詢↔索引覆蓋盤點＋`idx_guilds_master_id` 補建）**　**（#147 續：DA:0 覆蓋率補測＋docs 重組）**　**（#148 續：全庫未知／疑慮／硬編碼／缺失未實作總查＋metrics／S→C 12 O(C×S)→O(S) 效能修正＋logger 繞過修正＋防禦縱深輸入消毒＋Phase 226 守衛）**　**（#149 續：殘留待辦收尾 — TW34 客戶端名稱 code point 計數＋CP950 可編碼性拒絕＋Phase 227 守衛）**　**（#150 續：靜默丟包可觀測性 — S→C 超載封包 `onOversizedPacketDropped` hook＋`bnb_oversized_packets_dropped_total`＋Phase 228 守衛）**　**（#151 續：殘留疑慮裁定 — 13 項逐一源碼佐證、零 src／零 test 變更）**　**（#152 續：Login UDP 窮盡盤點 — 未知／疑慮／硬編碼／缺失全量裁定＋Phase 227 實作／TW v34 Relay 端點源碼定案）**　**（2026-12-12 續：md 重組＋server import 值循環清零；現行值見 `inventory/MAINTENANCE_LOG.md` 最新條目）**　**（2026-12-13 續：第六輪竭盡式四類全庫複核＋`packets/02` SmartStream 表格斷裂修復＋現行值文件全面同步；現行值見上方）**　**（2026-12-13 續：第二十輪：DA:0 補測＋裁定——Phase 231i/231j/231k 新增 40 條確定性測試；`docs/inventory/I_ENV_LIMITS.md` 新增「II. DA:0 裁定」章節；現行值見上方）**

> 現行值（2026-12-14 `#168`，見 [`docs/inventory/MAINTENANCE_LOG.md`](inventory/MAINTENANCE_LOG.md) 最新條目；`#163`／`#164`／`#165`／`#166`／`#167`／`#168` 六輪全新重跑複驗確認（`#165` src 修復僅 ACL gate；`#166` 僅 Prometheus `# HELP` 補齊＋e2e 斷言＋README 勘誤；`#167` `S→C 206` 選地圖清單空白修復：`DEFAULT_MAPS` themeType→0、`encodeMapListStream` +152/+205→1，src 37,847→37,878；`#168` 四類竭盡盤點第十八輪：錨點斷鏈修復＋Docker HEALTHCHECK probe 常數守門＋`extraMaps[]` 欄位語意文件，src 37,878→37,882）；`#153`–`#161` 為 DA:0 裁定／文件同步輪）：`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**（+`Phase 238` 3 例＋Phase 123 延伸 1 例）；`tsc --noEmit` **0 錯誤**；src **37,882 行／45 檔**；test LOC **62,099**；coverage **99.08% line（25,439/25,676）／files＝44**；lcov `DA:0` **237 行／15 檔**（0 行 A 類、0 行未裁定；裁定窮盡，**不宣稱清零**；本輪 instrumentation 落點 server.ts 回到 45，與 `#164` 分佈一致；`#166` 記 236 為當時值保留）；prom 現行 **44** `# TYPE`（11 gauge／33 counter）＋ **44** `# HELP`。下方第二十輪及 `#152` 數值為當時記錄，保留不動。
> **`#174` 日期戳勘誤（2026-12-14）**：本檔所有 `2026-12-05` 輪次戳（含上行 `#155`–`#168` 現值戳）已全改為 `2026-12-14`（git author date 佐證；原戳為 session 誤認，詳見 `inventory/MAINTENANCE_LOG.md` `#174`）；歷史數字與 CI run id 不動。
> **`#175` SHA 參照對齊（2026-12-14）**：`bd30d9b` 個 Gmail 經 `git filter-repo --mailmap` 改寫（全部 246 commits 重雜湊），本檔變更前之 commit SHA 參照已全數對齊至改寫後雜湊（詳見 `inventory/MAINTENANCE_LOG.md` `#175`）；`ca2ce29`／`f31c03f` 不變。
> **`#176`／`#177` 近況（2026-12-14）**：`#176` 改寫後全量完整性覆驗全綠；`#177` 歷史 metadata 最終稽核＋GitHub 安全姿態唯讀盤點（master 分歧定量：merge-base `f31c03f`、arena +249、master 獨有 5 commits，其中 4 含個 Gmail——**依您裁決：只動 arena 分支，master 不動**）；`#177` 第六段依裁決落文：新增 4 community-health 檔（`CONTRIBUTING.md`／`PULL_REQUEST_TEMPLATE.md`／`ISSUE_TEMPLATE/bug_report.md`／`feature_request.md`）、刪除備份分支與 /tmp 對照表——tracked **144→148**；現行值一貫以 [`inventory/MAINTENANCE_LOG.md`](inventory/MAINTENANCE_LOG.md) 最新條目為準。
> 上一現值參考（2026-12-13 第二十輪，保留不動）：`bun test` **736 pass／0 fail／2,338,804 expects／15 檔**；`tsc --noEmit` **0 錯誤**；src **37,795 行／45 檔**；test LOC **58,303**（e2e **47,460**）；coverage **98.09% line（25,143/25,632）／97.89% function（1,395/1,425）／files＝44**；lcov `DA:0` **489 行／20 檔**；prom 現行 **44** `# TYPE`（11 gauge／33 counter）。
> **本文件怎麼讀**（2026-12-12 `#152` 整理；2026-12-13 現行值見前段）
>
> - **最新狀態先看這裡**：`bun test` → **850 pass／0 fail／2,339,686 expects／15 檔**（2026-12-14 `#155`–`#167` 實測累積；`#168` 全新重跑＋Phase 123 延伸守門）；`tsc --noEmit` **0 錯誤**；coverage（lcov 重生）**99.08% line（25,439／25,676）／files＝44**；lcov `DA:0` **237 行／15 檔**（0 A 類、0 未裁定；裁定窮盡，**不宣稱清零**）
>   （2026-12-14 實測；`#154` 308／18 → `#155` 282 → `#156` 269 → `#157` 241 → `#158` 237／15；`#153` 391／19、第二十輪 489／20，文件值保留不動；`#166` 236 為當時值保留）。src
>   **37,882 行／45 檔**；test LOC **62,099**；prom 現行 **44** `# TYPE`（11 gauge／33 counter）＋ **44** `# HELP`；S→C 已發送
>   opcode **204**（unique literals 194 含 smokeProbe C→S `0`，S→C 193＋11 變數呼叫點；204/204 文件化；刻意不送＝331−204＝**127**，見 §B）。實機冒煙 PASS（ports
>   `18850`-`18854`／`18870`-`18874`：probe `030005a6`→`030002b3`、`login_udp.port_mismatch` advisory 正確觸發／靜默、SIGTERM 乾淨停機、臨時 DB 已刪）為 `#152` 當時記錄，第六輪未重跑實機冒煙。
> - **逐輪稽核紀錄**：`docs/AUDIT_LOG.md`（索引；§A＝`FINAL_AUDIT_REPORT.md` 戳記／§B＝`packets/09` 現行數值覆核戳記／§C＝
>   `SERVER_AUDIT.md` 再驗段；Phase 166 → `#152`／第七十四輪，最新在各節最上）。
> - **本文件結構**（2026-12-12 拆分為本索引＋ `docs/inventory/` 13 個分檔）：
>   - 現行值速覽與更新紀錄 → [`inventory/MAINTENANCE_LOG.md`](./inventory/MAINTENANCE_LOG.md)（`#147`–`#152`，最新在上方）
>   - 歷史沿革（2026-12-10 原始盤點背景）→ [`inventory/HISTORY.md`](./inventory/HISTORY.md)
>   - 追蹤檔案用途盤點（141 檔逐一裁定＋根目錄官方資產 SHA-256；本檔入庫後 142 檔；`#172` 新增 `.github/dependabot.yml` 後 143；`#175` 新增 `SECURITY.md` 後 144、`#177` 第六段新增 4 community-health 檔後 **148**；`#169` 新增）→ [`inventory/TRACKED_ASSETS.md`](./inventory/TRACKED_ASSETS.md)
>   - 統計總覽 → [`inventory/SUMMARY.md`](./inventory/SUMMARY.md)
>   - 盤點分類 → §A（靜默 NO-OP）＝[`inventory/A_NOOP_OPCODES.md`](./inventory/A_NOOP_OPCODES.md)／§B（文件列但不發送）
>     ＝[`inventory/B_SC_NOT_SENT.md`](./inventory/B_SC_NOT_SENT.md)／§C（缺失／刻意）
>     ＝[`inventory/C_MISSING_FEATURES.md`](./inventory/C_MISSING_FEATURES.md)／§D（硬編碼）
>     ＝[`inventory/D_HARDCODED.md`](./inventory/D_HARDCODED.md)／§E（設定落差）
>     ＝[`inventory/E_CONFIG_DATA_GAPS.md`](./inventory/E_CONFIG_DATA_GAPS.md)／§F（逐項回驗）
>     ＝[`inventory/F_CONCERNS_RESOLVED.md`](./inventory/F_CONCERNS_RESOLVED.md)
>   - 「本輪變更清單」→ §G ＝ [`inventory/G_PHASE178_CHANGES.md`](./inventory/G_PHASE178_CHANGES.md)（依變更編號 1–152 分節呈現，最新在末段「變更 152」）
>   - 「重驗清單」→ §H ＝ [`inventory/H_REVERIFICATION.md`](./inventory/H_REVERIFICATION.md)（逐項檢查改以小節＋定義列表呈現）
>   - 「環境限制」→ §I ＝ [`inventory/I_ENV_LIMITS.md`](./inventory/I_ENV_LIMITS.md)
>   - 文中仍以「§X」指代上列分檔（例如「§G #152 列」＝`G_PHASE178_CHANGES.md`「變更 152」段）。
> - 各段「當時值」為歷史紀錄，**現行值先看上方**；與 `README.md`／`server/README.md` 現行口徑一致。

## 目錄

- [文件維護紀錄（`#147`–`#152`，最新在上方）](./inventory/MAINTENANCE_LOG.md)
- [歷史沿革（2026-12-10 原始盤點背景）](./inventory/HISTORY.md)
- [追蹤檔案用途盤點（141 檔逐一裁定＋根目錄官方資產 SHA-256；本檔入庫後 142 檔、`#172` 後 143、`#175` 後 144、`#177` 第六段後 **148**）](./inventory/TRACKED_ASSETS.md)
- [統計總覽](./inventory/SUMMARY.md)
- [A. 靜默 NO-OP 之 C→S opcode（33 個）— 全部有文件或註解理由](./inventory/A_NOOP_OPCODES.md)
- [B. 文件有列、伺服器刻意不發送之 S→C opcode（127 個）](./inventory/B_SC_NOT_SENT.md)
- [C. 缺失／未實作功能（外部限制或刻意決定，非遺漏）](./inventory/C_MISSING_FEATURES.md)
- [D. 硬編碼值盤點 — 全部為精確二進位邊界或文件化常數](./inventory/D_HARDCODED.md)
- [E. 設定／資料落差與暫存物（不入庫）](./inventory/E_CONFIG_DATA_GAPS.md)
- [F. 有疑慮項目（本次逐一回到 `CA.exe.c` 重驗）](./inventory/F_CONCERNS_RESOLVED.md)
- [G. 本次（Phase 178）變更清單](./inventory/G_PHASE178_CHANGES.md)
- [H. 重新驗證（本次完執後逐項確認）](./inventory/H_REVERIFICATION.md)
- [I. 環境限制與明確未完成項（不虛報）](./inventory/I_ENV_LIMITS.md)
---
