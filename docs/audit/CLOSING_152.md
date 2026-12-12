<!-- 拆分自 `docs/AUDIT_LOG.md` §D（`#152` 文件收尾）。索引見 [`../AUDIT_LOG.md`](../AUDIT_LOG.md)。 -->

> 拆分自 [`../AUDIT_LOG.md`](../AUDIT_LOG.md) §D（`#152` 文件收尾）。本文「本文件」皆指原文（即該索引檔）。

## D. `#152` 文件收尾（2026-12-12，晚於上段 ⑤ 寫入，docs-only）

> 上段 ⑤／⑥ 之數值即為 **本輪（2026-12-12）`bun test --coverage --coverage-reporter=lcov` 實跑重生**（`server/coverage/lcov.info`，2026-12-12 20:54
>  UTC，452 pass／0 fail／2,325,956 expects／12 檔）之實測結果：**94.43% line（23,785/25,189）／97.06% function（1,355/1,396）／files＝38；DA:0 ＝ 1,404
>  行／20 檔**。`check-config config.example.json`
>  已實跑：`rateLimits … relayPeers=8192(ttl=60000ms,sweep=15000ms,trackers=16384,probeSweep=15000ms)`（FX 資產 12/12 通過）
> 。**實機冒煙主張屬實**（ports `18850`-`18854`／`18870`-`18874`；advisory 於 `BNB_LOGIN_UDP_PORT=18899`（loginPort=18870）正確 warn、預設對齊 +1 靜默；
> SIGTERM 乾淨停機；臨時 DB 已刪）。**本輪 §D 僅補 docs 與現場勘誤，未動 src/tests**。
>
> **本輪額外現場勘誤（不動歷史數字，僅改 #152 新寫入段／現行值速覽／相關 cross-doc 指標；`#150`/`#151` 及更早戳記原樣保留）**：① `#152` 段 coverage 改為本輪實測 **94.43%（23,785/25,189）
> ／97.06% function（1,355/1,396）／files＝38**（原稿為先前估算之 94.42%（23,748/25,152）／1,353/1,394；
> LF 25,152→25,189／LH 23,748→23,785／FNF 1,394→1,396／FNH 1,353→1,355；皆為 #152 新增 67 行 src 全數覆蓋所致）；② `BNB_LOGIN_UDP_PORT=18899` 對應
>  loginPort 勘誤（18850→**18870**，advisory 覆核段兩處）；③ `SERVER_AUDIT.md` 現行值速覽由 `#151` 戳記改為 `#152`；④ `FINAL_AUDIT_REPORT.md` 新增 #152
>  覆核段（位於 #151 覆核段上方）並同步閉尾段落現行值（§7 Final Status：448→452 tests／2,325,929→2,325,956／`#150`→`#152`）；⑤ `packets/09`
>  戳記範圍 `#82`–`#151`→`#82`–`#152`；⑥ `README.md`／`server/README.md`／`EXHAUSTIVE_INVENTORY.md` 之 #152 驗證數值同步（README
>  覆核段已改為 18850→**18870** 勘誤）；⑦ 相位編號撞號註記：`e2e_server.test.ts` 之「Phase 227」（Login UDP，`#152`）與 `defensive_branches.test.ts`
>  之「Phase 227」（TW34 名稱 code point，`#149`）為**同號不同檔、不同輪**，已於 README／server/README 註記；⑧ `#149` Phase 227（TW34 名稱）與 `#152`（Login UDP）
> 在 `EXHAUSTIVE_INVENTORY.md` §H「Phase 227」字樣之交叉引用仍指向 `#149` 段，與測試檔案為準。**本輪 §D 不新增／不修改任何 src 行為；CI 覆核以上述 `644fb30` 為準；
> 本文件從 `origin/arena/4d7fcb9c-bnb-tw-34`（＝`644fb30`）分支基礎上追加 docs-only 收尾。**
> **2026-12-12 22:0x UTC 文件收尾後實機覆核（docs-only 追加，補充之前 ⑥ 佐證）**：
> 新一例臨時實例（ports `28850`-`28854`／metrics `28860`，`BNB_LOGIN_UDP_PORT=28851` ＝ loginPort+1 對齊靜默路徑）重跑 `smokeProbe --json` → **7/7
>  PASS**（`udp-probe:28851 030002b3 OK`、`tcp-login ver=34 ssdSync=[192,2,1,51]`、`http-health 200（36B）`、`http-metrics 200（1362B）`）
> ；`server.started`／`server.stopping` 事件正常；臨時 DB／log 已刪。該覆核確認本輪 docs-only 編輯未動任何 src／tests；發散埠 advisory 路徑以先前 B
>  組實跑（`BNB_LOGIN_UDP_PORT=18899` vs loginPort `18870`，warn 正確記錄）為準。
