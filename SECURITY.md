# 安全政策 / Security Policy

本倉庫為台灣爆爆王（Crazy Arcade / BnB）TW v34 伺服器之**重寫**專案（TypeScript／Bun 1.4.5／SQLite），以互通與研究為目的。根目錄官方客戶端二進位僅為逆向對照基準，不隨本倉庫修改；官方客戶端本身之漏洞請向原廠商通報。

## 支援版本

| 版本 | 支援 |
|---|---|
| `arena/4d7fcb9c-bnb-tw-34` 分支現行 HEAD | ✅ 接受安全修補 |
| 其他分支／任何標籤／歷史 commit（含 2026-12-14 歷史改寫前之舊 SHA） | ❌（本專案無 release 線、無 LTS） |

## 回報漏洞

本專案為小型、小規模維護、非商業、無專職安全團隊的重寫工程。請**勿在公開 issue 附上可直接利用的 exploit 細節**；請只描述影響範圍、重現條件、預期與實際行為。

1. **首選**：本倉庫的 [Security Advisories 頁面](https://github.com/chuicb/BnB_TW_34/security/advisories/new)。注意：**本倉庫目前並未啟用 GitHub private vulnerability reporting**（維護者於 2026-12-14 嘗試以 API 啟用，遭 `403 Resource not accessible by integration` 拒絕）——若你進入該頁面時僅見「Report a vulnerability」表單可直接送出私密回報，即代表已啟用；若不可用，請改走方式 2。
2. **替代**：經 GitHub 個人資料頁 [@chuicb](https://github.com/chuicb) 以**私密方式**聯繫維護者（例如透過其公開聯繫方式或 GitHub Security Advisories 草稿）。

收到回報後，會確認影響範圍並儘快協調修補與揭露時程；在修補發佈前，請給予合理的修補時間。無賞金（no bounty）。

## 範圍

- **在範圍內**：本倉庫自有程式碼（`server/` TypeScript／SQLite）、文件（`docs/`）、CI 設定（`.github/`）。
- **不在範圍內**：官方客戶端二進位本身之漏洞（請向原廠商通報）；重建／示範性質之營運資料正確性（文件已明示）；第三方依賴之既存 advisory——由 CI `bun audit` 閘門把關（見 `.github/workflows/ci.yml`）。

## 揭露政策

協調式揭露（coordinated disclosure）：修補合併並驗證後，再公開細節。
