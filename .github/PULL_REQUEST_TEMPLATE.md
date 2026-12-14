# Pull Request

## 說明

<!-- 白話描述「改了什麼、為什麼」；小步提交，一個 PR 只做一件事 -->

## 類型

- [ ] 文件（docs-only）
- [ ] 伺服器源碼（`server/src`）
- [ ] 測試（`server/tests`）
- [ ] 官方資產／lockfile（**應保持零變更，除非本 PR 明確為資產輪次**）
- [ ] CI／建置（`.github/`、`Dockerfile`）

## 檢查清單（全部勾選才請求 review）

- [ ] `bun run typecheck` → 0 錯誤（`server/` 目錄）
- [ ] `bun test` 全綠；斷言數量與嚴謹度未刪減
- [ ] `bun install --frozen-lockfile` 無 drift；`bun.lock` 未被意外修改
- [ ] `bun audit` → 0 vulnerabilities
- [ ] 官方二進位／資產 **0 位元變更**（`git diff --exit-code -- CA.exe Fx.idx Fx.idd.zip *.dll *.ssd *.idx *.idd *.fft *.bik *.asi *.des`）
- [ ] tracked 檔案數如有變動：現行值文件（`README.md`、`docs/inventory/SUMMARY.md`、`docs/inventory/TRACKED_ASSETS.md` 等）已同輪同步
- [ ] 新增 env／設定項：`server/src/config.ts`＋`server/.env.example`＋`server/Dockerfile`＋`docker-compose.yml`＋兩份 README env 表已同步
- [ ] CI 全綠（過關才合併；禁止在紅燈上 merge／force-push）

## 安全性

<!-- 含 exploit 細節請勿張貼於公開 PR；改走 SECURITY.md 回報流程 -->

## 關聯

<!-- 關聯 issue／里程碑；如無留空 -->
