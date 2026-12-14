# 貢獻指南 / Contributing

感謝關注本專案。**動手前請先讀本檔**；它只包含工程事實，不包含任何社群政策文本（行為準則、LICENSE 等）——那些是維護者裁決事項，見文末。

## 專案性質

- 爆爆王 TW v34 伺服器的 TypeScript／Bun 1.4.5／SQLite **重寫**（位元組級協定相容實作；私服／研究／互通目的）。
- 根目錄官方客戶端二進位（`CA.exe` 等）為逆向對照基準：**唯讀，不隨本倉庫修改**。官方客戶端本身的漏洞請向原廠商通報。
- 營運資料（禮物碼、商品目錄、原廠設定）為重建／示範性質；請以現場二進位為準。

## 開發環境

| 需求 | 版本 |
|---|---|
| Bun | **1.4.5**（`engines.bun >= 1.4.5`；CI 釘選 `1.4.5`） |
| Git | 任意近期版本 |
| OS | Linux／macOS／Windows（Windows CA.exe 實機點按**未經維護者驗證**） |

## 日常開發命令（於 `server/` 目錄）

```bash
bun install --frozen-lockfile   # 嚴格依 lockfile 安裝（CI 同）
bun run typecheck               # tsc --noEmit，須 0 錯誤
bun test                        # 全量 unit + e2e，須全綠（不得刪減斷言）
bun audit                       # 已知漏洞稽核，須 0
bun run admin -- check-config config.example.json   # 外部 JSON 設定驗證（不落 DB）
```

## PR 規範

1. **小步提交**；一個 PR 只做一件事。
2. **官方資產零變更**：不得修改 `CA.exe`／`*.dll`／`*.ssd`／`Fx.*`／`*.idx`／`*.idd`／`*.fft`／`nm.bik` 等官方資產及 `bun.lock` 的既有條目。
3. **測試不得削弱**：e2e 斷言數量與嚴謹度只允許上升；新增功能須附測試。
4. **文件同步**：變更 tracked 檔案數時，須同輪同步現行值文件（`README.md`、`docs/inventory/SUMMARY.md`、`docs/inventory/TRACKED_ASSETS.md` 等）——歷史條目數字保留不動，現行值以實跑為準。
5. **CI 全綠**（`tsc --noEmit`＋`bun install --frozen-lockfile`＋`bun audit`＋`bun test`）才可合併；CI 通過前不要 merge／force-push。
6. 提交訊息請以白話描述「改了什麼、為什麼」；含安全性疑慮請改走 [SECURITY.md](SECURITY.md) 的回報流程，**勿在公開 issue／PR 張貼 exploit**。

## 程式碼風格

- TypeScript strict；**禁止** `as any`（`server/src` 目前 0 命中）。
- 輸入一律視為不可信：有界讀取（長度前綴 u16 ≤ 65,535 B）、型別守門、`stripControlChars` 消毒。
- 新增 env 變數須同時更新：`server/src/config.ts`、`server/.env.example`、`server/Dockerfile`（生產基線）、`server/docker-compose.yml`、兩份 README 的 env 表——四處不一致視為缺陷。
- 禁止引入 `child_process`／動態 `eval`；禁止硬編碼外部主機、IP、金鑰。

## 回報問題（非安全性）

使用 GitHub issue（bug 回報請附：重現步驟、預期／實際行為、環境：OS／Bun 版本／commit SHA、相關 log）。功能請求請說明使用情境與相容性影響。

## 維護者裁決事項（不代為決定）

- LICENSE（現況：**未附**；如需變更請開 issue 徵詢）
- 行為準則（CODE_OF_CONDUCT；現況：未附）
- default branch（`master`）歷史與合併策略
- private vulnerability reporting、Dependabot alerts（需 repo admin 於 Settings 啟用）

## 授權聲明

除另有標注外，本重寫程式碼**不附帶授權**（維護者裁決）；根目錄官方資產之一切權利屬原廠商。本檔僅為工程指引，不具法律效力。
