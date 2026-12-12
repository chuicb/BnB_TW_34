<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §A（靜默 NO-OP 之 C→S opcode）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §A（靜默 NO-OP 之 C→S opcode）。本文「本文件」皆指原文（即該索引檔）。

## A. 靜默 NO-OP 之 C→S opcode（33 個）— 全部有文件或註解理由

| Opcode | 原因（已驗證） | 文件位置 |
|---|---|---|
| `C→S 7, 11, 32, 33, 39, 45, 46` | 遙測／FPS／NAT／crash／硬體規格／多密碼對話框相容；不落盤、不撤銷 Token | `router.ts` 註解、`SERVER_AUDIT #7`、Phase 166 #189 |
| `C→S 8` | Crash Dump 上傳（`sub_65941E/sub_65879D`）；僅丟棄診斷位元組，不撤銷轉服 Token | `SERVER_AUDIT #1`、`docs/03 §8` |
| `C→S 119` | TW v34 無送出點（`sub_4FD63F`-adjacent 保留） | `docs/03 §119`、`router.ts` |
| `C→S 136, 137, 148, 149, 150` | FPS 遙測（`136`）／地圖・事件生成回報（`137`，`sub_5FB44C`，**非** NAT）／UDP peer 超時・切換 Relay 回報（`148`）／水球同步錯誤（`149`）／UDP peer 斷線（`150`）；皆私服靜默 NO-OP | `docs/03 §136..§150`、`router.ts`、本文件 §F-14 |
| `C→S 142, 144` | 客戶端背包數量同步／具名道具觸發；伺服器無需回應 | `docs/03 §142/§144`、`router.ts` |
| `C→S 157` | **客戶端防卡死回報**（見 §F-1）；位置客戶端權威、無需對帳 | `docs/03 §157`（本次重寫）、`router.ts`、`SERVER_AUDIT #7` |
| `C→S 158` | 請求中途加入全場快照（`HasFlag(56)`，TW=停用） | `docs/03 §158`、`router.ts` |
| `C→S 264, 312, 358, 359, 363, 365, 378, 384, 385, 386, 387, 394` | 非 TW／停用旗標／KR／CN 專用（`HasFlag(14/25)`、`IsNation(1)` KR、`CLoginStageChina` E-Card 2FA） | `router.ts` 群組註解、`SERVER_AUDIT #7` |
| `C→S 297, 304` | `297`= 大廳進入請求（`sub_4E2C22`，空 payload）；`304`= **`IsNation(1)` KR 專用**（`sub_4EF2D0` L212387，TW 不送出）；皆**勿回 `S→C 224`** | `docs/04 §297/§304`、`router.ts` |
| `C→S 324` | 離開玩家市集（`CUserMarketStage::sub_5DEE00` `L422647`）：客戶端本地退出 stage 後僅通知伺服器，CA.exe 不期待任何 `S→C` 回覆；私服僅將 `channel`＋非房間之 session `stage` 重設為 `lobby`，不送任何封包 | `router.ts case 324` 註解（2026-12-10 覆核補記）、`docs/07 §324` |
| `router` `default:` | 未識別 opcode 僅寫 debug log（`packet.unhandled`），不影響連線 | `router.ts default` |

S→C 側對應無處理（TW v34 客戶端本身丟棄）：

- `S→C 152`：`CGameStage::sub_524A9A` → `sub_518A17` 依元件 `vt[+100] == 152` 派送；TW v34 **無任何元件 id==152**
  → 恆靜默丟棄（`docs/06` op-152 列、`FINAL_AUDIT_REPORT`）。
- `S→C 186`：經 `dword_8D8EC4` 註冊表 → Timebomb `+12` base subobject vt[+12] `sub_542657`；僅 Timebomb
  `CTimebombServer` 處理；一般 stage complete-object vftable 不經 `vt[+36]`（`docs/06 §4.2`）。

---
