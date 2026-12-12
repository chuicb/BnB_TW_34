<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §D（硬編碼值盤點）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §D（硬編碼值盤點）。本文「本文件」皆指原文（即該索引檔）。

## D. 硬編碼值盤點 — 全部為精確二進位邊界或文件化常數

| 類別 | 例子 | 依據 |
|---|---|---|
| 客戶端記憶體邊界 | `116`（`CItemResourceMan` 槽位上限，`itemId >= 116` 拒收）、`1024`（頻道表）、`209`（`MAX_SQUARE_PLAYER_SLOTS`）、`0xFF`（未裝備標記，`L459386`）、`1..249`（boxId） | `FINAL_AUDIT_REPORT` §1 |
| Wire sentinel | `9999`（`S→C 147` 保留原位 `sub_51F086`）、`0xFFFF`（取消/關閉 UI、socket 斷線旗標）、`0xFF`（`0xFF`=自救/無 rescuer） | `game.ts:837` 註解對照 `CA.exe.c L254059`、`docs/03 §3/§5` |
| 位置/房間邊界 | TW v34 對戰圖 `15×13`（`TW_V34_BATTLE_MAP_WIDTH/HEIGHT`，569 張庫存圖）、道具盤 `51×51`、`MAX_DROPPED_ITEMS_PER_ROUND=256`、`MAX_DROPPED_ITEMS_PER_PACKET=32`、房間槽 `<8` | `game.ts` 註解、`docs/03 §132` |
| 防卡死計時 | `0x2710` ms（10 s）、連續 12 次（`0xC`）判定 | `docs/03 §157`（本次二進位重驗） |
| 經濟 fallback | `uncatalogedExtendPrice/Days/uncatalogedSellLucci` — 文件化 fallback，可由 `economy.*` 覆蓋 | `config.ts`、`externalConfig.ts`、`shop.ts`、README |
| 安全佔位 | dummy password hash（anti-timing）— 刻意，Timing attack 防護 | `login.ts` |
| 指標/旗標 | `0xfffe`、`0xC0`、`0x7fffffff` 等 wire/CRC 邊界 | `crypto/*` 對照 `CA.exe.c` |
| 外部限制 | `BNB_METRICS_PORT=-1`（預設停用）、`metricsHost=127.0.0.1`、`/metrics` 非迴圈 + 無 token 時啟動警告 | `config.ts`、README |

掃描結論：`0xff/0xffff/0xffffffff` 等 279 處全數落在上述類別；無無註解 magic number；`console.log` 僅 `index.ts`
／`tools/*`
／`logger.ts`；`as any`／`@ts-ignore`／TODO 全庫 0。

---
