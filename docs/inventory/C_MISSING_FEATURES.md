<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §C（缺失／未實作功能）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §C（缺失／未實作功能）。本文「本文件」皆指原文（即該索引檔）。

## C. 缺失／未實作功能（外部限制或刻意決定，非遺漏）

| # | 項目 | 理由／處置 | 文件位置 |
|---|---|---|---|
| 1 | 官方 Beanfun/SSO 登入 | 無 Gamania 金鑰；`BNB_ALLOW_BEANFUN_AUTO_LOGIN` 本機預設 `true`、Docker 預設 `false` | `SERVER_AUDIT #5`、README env 表 |
| 2 | 真實金流（`C→S 281 → S→C 202`） | 僅零值 billing probe；`BNB_CHARGE_URL` 只宣告 URL；無法虛構付款成功 | `SERVER_AUDIT #4`、README |
| 3 | Mode 2（Bula）分數 `sub_531842`／`sub_53303E`／`sub_533470`／`sub_532B40`／`sub_530C10` | **已完整逆向重建（2026-12-10）**：per-slot 加權顯示分數（`this[292+slot] += tileCnt × scorePerTile`）與 CAreaIndicator 出局旗標均為純本地渲染、無封包/勝負分支；伺服器 `room.bulaTiles` per-team 統計與客戶端 `this[54+team]` **精確等價**（靜態牆常駐拒絕染色、中立格不計入）；timeout 嚴格領先比較 ≡ client leader 選舉；平手 → draw。無需程式碼變更 | `SERVER_AUDIT #23`、`docs/03 §140` |
| 4 | 權威競速／地面驗證（`C→S 129` 夾點迴圈） | 刻意不採信客戶端計數（顯示用 HUD 值）；不發放進度、不製造移動 | `game.ts handleRaceCheckpoint` 註解 |
| 5 | 防卡死對帳引擎（`C→S 157`） | 位置客戶端權威；§F-1 已二進位重驗後確認無需實作 | `docs/03 §157` |
| 6 | Crash dump 收集服務 | 隱私與容量政策；僅丟棄、不落盤、不撤銷 Token | `SERVER_AUDIT #7`、`docs/03 §8` |
| 7 | 反作弊驗證（`sub_438F32` 混淆計數器、`HasFlag(56)` mid-game 快照） | 無官方反作弊服務；伺服器不實作 | `SERVER_AUDIT #7` |
| 8 | 官方歷史營運資料（570 地圖／商品／任務／獎池／經濟） | `catalogs.ts` 為重建/示範；`extraMaps` 等可外部 JSON 覆蓋；非官方原版 | `SERVER_AUDIT #8`、`README` |
| 9 | 跨區功能（KR/CN 專用 opcode） | TW v34 客戶端不送出；恢復前須核對 flag | `SERVER_AUDIT #7`、`01 §1` |
| 10 | 實機（Windows + CA.exe）端對端驗證 | 沙箱無 Windows 客戶端；僅 binary 逆向＋協定級 E2E | `FINAL_AUDIT_REPORT` §4 |
| 11 | GM 指令（`C→S 325`） | 防特權提升；刻意忽略 | `FINAL_AUDIT_REPORT` |
| 12 | P2P NAT 穿透模擬 | 伺服器為 Relay 中繼，不模擬穿刺；`udp.ts` 逐帧對照 `docs/08` | `docs/08`、`src/net/udp.ts` |
| 13 | Timebomb 元件路徑（`S→C 186` 成分鏈、op `152`） | TW v34 元件 id 152 不存在；`sub_542630` 不可達；Timebomb 走旗標註冊表 | `docs/06 §4.2`、`op-152` 列 |
| 14 | 官方 570 地圖完整渲染驗證 | **已於 2026-12-12 `#142` 實測完成**：`renderMapTexturedFromAssets`（`drawItems: true`）對全部 **570/570** 張 `Fx:Map/*` 逐一 2.5D 渲染——**0 missingSprites／0 failures、9,958 sprite 解析、3,852 固定道具全部繪製**（510.7 s）；`inspect-assets --all-maps` 570/570 CRC/parse OK；`--deep` 0 errors／0 warnings（973/973 tile leaves、40/40 固定道具）；`export-map-catalog` 570/570 | `docs/10` |

---
