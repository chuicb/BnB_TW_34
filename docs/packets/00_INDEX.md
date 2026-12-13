# 00 — BnB TW v34 封包協定文件總索引

本系列文件由實際客戶端執行檔 **`CA.exe`**（5,244,882 bytes，Unpacked 32-bit VC++ PE with RTTI）與完整 IDA Hex-R
ays 反編譯碼
**`CA.exe.c`**（796,228 行、32,625 個 Hex-Rays `//----- (addr)` marker（＝32,615 個有函式本體＋10 個 `#error`
call-analysis-failed 樁；marker 口徑與 `docs/audit/FINAL_AUDIT_REPORT_STAMPS.md`（§A／§C，原 `SERVER_AUDIT`／`FINAL_AUDIT_REPORT`
戳記）一致）），搭配 4 個 `ssi1` zlib 資源檔（
`multisvr.ssd`、`csysstr.ssd`、`filterstr.ssd`、`fxdynimginfo.ssd`）逐一逆向提取並以自動化腳本交叉驗證完成。

---

## 1. 覆蓋率稽核總表（100% 驗證通過）

| 類別 | 客戶端實際總數 | 文件覆蓋數 | 缺漏 | 備註 |
|---|---:|---:|---:|---|
| **TCP 傳輸模式** | 4 (`Mode 0..3`) | 4 | 0 | 含 Lead Byte、S-Box、XOR-CBC、CRC32/CRC8、TV1～TV7 |
| **C→S TCP Opcodes** | **235** | **235** | **0** | `0..47` (31) + `64..159` (89 活躍，另附 1 條未使用說明 `CS 119`) + `258..394` (114)；含 `CSendPacketBase` 專用 `2, 31` |
| **S→C TCP Opcodes** | **332** | **332** | **0** | 文件口徑（計數口徑見下方「S→C 計數口徑」註） |
| **UDP 協定** | 100% | 100% | 0 | `MTUDPBase` 直連 / 8B Relay、`CUDPPeerManBase` (`0/1/4`)、Login Probe (`5/2`)、P2P `CSendPacketUDP` (`0..4`, flag-56 `7..11`) |
| **`.ssd` `SmartStream` 檔** | 4 | 4 | 0 | 全部解壓驗證完畢（含 `multisvr.ssd` 16 組 TW 登入端點） |
| **`.idx`/`.idd` Pack 資源** | `12,351` | `12,351` | `0` | `Fx` (`5,115`) + `CharTE` (`3,695`) + `EmoTE` (`3,541`)、`570` 地圖 / `570` 縮圖 / `11,452` Sprite v2 / `275` Ogg / `4,239` ObjectTable 葉 / `12` `PACK0001` |

> **S→C 計數口徑**：op-0 `Connect` (`0`) + **331** 個逐 opcode 文件；`1..381` 共 **381** 個 slot
>（**331** 個逐 opcode 文件，涵蓋 16 個 `CStage`、18+ 子分派器、`sub_626F1D` 初始同步、2 個 `CTypedPacket` `73, 186`、
> 全域子分派器 `33, 74, 220..222, 242..246, 257..259, 296, 298..300, 306, 310, 313, 316`；原始 slot 列舉口徑為 **382**
>（Connect + `1..381`），非文件計數口徑（文件口徑 **332**）；54 個空號無客戶端 dispatch：其中 `35/36/37/197` 文件化為伺服器相容
> no-op ack（計入 331），餘 50 個為未逐列規格之空號清單；`26/27/136` 已於 Phase 177 覆核從空號移除）

> 註：S→C `1..381` 中共有 54 個未使用空號（
> `3, 8, 29, 32, 34..38, 46, 49, 52, 54, 62..63, 68, 71, 75, 77, 92..93, 95..99, 101..102, 134, 146, 150, 165..166, 175, 195, 197, 209..210, 216..219, 223, 225, 236, 247, 265, 271, 307..308, 321, 329, 360, 370`
> ），均經全 binary 全部分派器掃描確認無處理分支（Phase 177 覆核以程式化擷取全部分派器比較鏈覆核：`26`/`27` 為 `CChatStage::sub_4D27EA`（
> `L186877`）→ `sub_4CD76B`/`sub_4C819D`（活動廣播／系統聊天欄訊息），可由 `CGameStage`/`CSessionStage`/`CLobbyStage`/
> `CSquareStage`/`CChattingStage`/`CPrepareStage`/`CExchangeStage` fallthrough 鏈可達；`136` 為
> `CSessionStage::sub_4D9538`（`L192693`）136 分支 → `sub_62A5B7`（`u8 hostSlot` setter），僅 `CGameStage`/
> `CPrepareStage`/`CExchangeStage` 鏈可達；三者皆**非**空號，Phase 177 初版此三項之「全無 dispatch」結論錯誤，已修正）。`S→C 28` 僅由
> `CLobbyStage::sub_4EC102` 處理；`S→C 35/36/37` 及 `197` 列於空號（客戶端無分派），但**伺服器確實送出**四者作為相容 no-op ack（`35` 對
> `C→S 34`、`36` 對 `C→S 35`、`37` 對 `C→S 36`、`197` 對市集儲存），文件化於 05／07 並計入逐 opcode 文件 **331** 與實送 **204**（2026-12-13 第十九輪機器重驗：`withOpcode(N)` 193 個唯一 S→C 字面值＋11 個變數呼叫點；`emitted ∩ unused-54 = {35,36,37,197}`；刻意不送＝331−204＝**127**，見 `docs/inventory/B_SC_NOT_SENT.md`）；
> 54 空號扣除此四條後之**餘 50 條**（見 `docs/inventory/B_SC_NOT_SENT.md §B`）為零客戶端 dispatch、零伺服器送出、零逐列文件規格，`00_INDEX`
> 不渲染其欄位規格。

---

## 2. 文件導覽

| 檔案 | 內容摘要 |
|---|---|
| [`01_TRANSPORT_AND_CRYPTO.md`](./01_TRANSPORT_AND_CRYPTO.md) | `CNewConfig` TW v34 旗標表、雙 Socket 熱切換、`CPacketSocket` / Lead Byte、TCP Mode `0..3` 框架、S-Box (`0x8CE480/8CF480`)、XOR-CBC、CRC32/CRC8、原始型別序列化、`SmartStream` `.ssd` 格式、Stage `vtable[+184]` 表、**TV1～TV7 測試向量** |
| [`02_SHARED_STRUCTS.md`](./02_SHARED_STRUCTS.md) | 頻道類型判斷函式、`UserSummary`、`CSetPlayerPacket`、`CSlotAccessoryPacket`、`CSetPlayerOnPreparePacket`、`SlotAppearanceCompact`、`InventoryItem`、`StockContainer`、`RoomListEntry` / `RoomDeltaUpdate`、`GameResultData`、`CTypedPacket` (`73` `PUserInfoResult` / `186` `PTimebombServer`)、公會結構與 `SmartStream` 封包總表 |
| [`03_CS_GENERAL_AND_GAME.md`](./03_CS_GENERAL_AND_GAME.md) | **C→S TCP `0..47` (31) 與 `64..159` (89) = 120 ops**：握手同步、登入認證、選服、心跳、聊天、邀請、大廳開房／進房、準備室操作、交易室、對戰核心（水球／推箱／道具／狀態／死亡／結算／物件同步） |
| [`04_CS_EXTENDED.md`](./04_CS_EXTENDED.md) | **C→S TCP `258..394` = 114 ops**：商場查詢／購買／酷碰／回售、背包與巨集、禮物盒、他人衣櫃、紙條、情侶、轉蛋／購物車、玩家市集、公會管理、安全心跳／`363`（僅線路欄位）、GM 指令、祕密花園廣場 |
| [`05_SC_CONNECT_AND_COMMON.md`](./05_SC_CONNECT_AND_COMMON.md) | **S→C 握手、登入、選服與全 Stage 共通**：Mode 0 `Connect`、初始阻斷同步 (`192, 2, [67], 1, 51`)、`CLoginStage`、`CLoginStageChina`、`CSelectServerStage`、`CStage`、`CChatStage`、`CSessionStage`、紙條／情侶／安全心跳 |
| [`06_SC_LOBBY_ROOM_GAME.md`](./06_SC_LOBBY_ROOM_GAME.md) | **S→C 大廳、準備室與對戰核心**：`CLobbyStage`、`CPrepareStage` / `Practice` / `AIBattle` / `Tutorial`、`S→C 115` 開局切場、`CGameStage`、`CNetSyncMan` (`178..180`) 與全部 13 個 `CComponent` 模式元件 |
| [`07_SC_SHOP_TRADE_MARKET_SQUARE.md`](./07_SC_SHOP_TRADE_MARKET_SQUARE.md) | **S→C 商場、MyPage、公會、交易、市集與廣場**：`CShopStageNew`、轉蛋購物車、`MyPage`、公會 `292..316`、`CChattingStage`、`CExchangeStage`、`CUserMarketStage`、`CSquareStage` |
| [`08_UDP_P2P_AND_SYNC.md`](./08_UDP_P2P_AND_SYNC.md) | **`MTUDPBase` 直連與 8B Relay 框架**、`CUDPPeerManBase` (`type 0/1/4`)、登入 UDP 探測 (`5`→`2`, CRC8 `0xA6`/`0xB3`)、P2P `CSendPacketUDP` (`0..4`, flag-56 `7..11`) 與 17 種 `CSyncGameObject` |
| [`09_SERVER_ARCHITECTURE_NOTES.md`](./09_SERVER_ARCHITECTURE_NOTES.md) | **TypeScript 7.1 + Bun 1.4.5 + SQLite** 重寫架構筆記：服務拓樸、防雷清單、Phase 1~4 實作路線圖（歷史規劃，已全數實作）、`bun:sqlite` Schema 實際清單與實際目錄結構 |
| [`10_PACK_ARCHIVE_AND_ASSETS.md`](./10_PACK_ARCHIVE_AND_ASSETS.md) | **Pack Archive 與客戶端資源二進位規格書**：`Fx`/`CharTE`/`EmoTE` v15 索引與多項式 XOR-CBC、`CDataI16` Sprite v2 RLE（BGR24 / RGB565）、`_mm` zlib 縮圖、`570/570` 完整 `Map/*` 與 `<mapscript>`、`TileInfoList` 52B、`ObjectTable` 動畫狀態機、`ClientString`/`FxLang`/`PACK0001`/`*.fft` 與官方打包瑕疵 |

---

## 3. 核心請求／回應快速對照表（C→S ↔ S→C）

| 流程 | C→S Opcode | S→C Opcode | 參考文件 |
|---|---|---|---|
| TCP 連線握手 | *(連線建立)* | `Mode 0 Connect (0x00)` | `01`, `05` §1.1 |
| 初始 `.ssd` 同步 | `0` | `192` → `2` → `1` → `51`（皆 Mode 3） | `05` §1.2 |
| 登入 UDP 探測 | UDP `03 00 05 a6` | UDP `03 00 02 b3` | `08` §3 |
| 帳號登入驗證 | `2` / `3` / `31` | `4` | `03`, `05` §2 |
| 伺服器清單與人數 | `9` | `10` (清單), `12` (人數) | `03`, `05` §2 |
| 選擇／切換頻道 | `5` | `7` (新 IP:Port) → 連新埠送 `6` | `03`, `05` §2 |
| 心跳 Ping | `13` | `18` | `03`, `05` §3 |
| 公開聊天／密語／公會／喇叭 | `16` / `20` / `47` / `72` | `20` / `22, 23` / `17` / `80` | `03`, `05` §4 |
| 查詢玩家詳細／位置 | `66` / `68` | `73` (`PUserInfoResult`) / `74` | `02` §11, `05` §4 |
| 大廳房間列表／詳情 | `79` (等待玩家), `67` (房詳情) | `69`, `85/86`, `87` (增改), `88/89` (刪) | `03`, `06` §1 |
| 建立／加入／快速加入房間 | `75` / `76` / `77` | `82` / `83` / `84` + `103` | `03`, `06` §1 |
| 準備／換隊／換角／選圖 | `85` / `87` / `88` / `86` | `107` / `108` / `109` / `111` | `03`, `06` §2 |
| 開始對戰 → 載入完成 | `93` → `130` | `115` (切場) → `137` (開局＋UDP) | `03`, `06` §2~3 |
| 放泡／踢泡／引爆／推箱 | `107` / `108` / `109` / `110` | `140` / `142` / `139, 141` / `143` | `03`, `06` §3 |
| 撿寶／燒寶／包泡死亡／結算 | `111` / `112` / `113` / `146` | `144` / `145` / `147` / `151` → `156` | `03`, `06` §3 |
| 背包／巨集／點數／購買／酷碰 | `280` / `282` / `272` / `273` / `284` | `196` / `198` / `199` / `200` / `205` | `04`, `05` §3, `07` §1 |
| 紙條（Memo） | `300..303` | `242..246` | `04`, `05` §3 |
| 情侶（Couple） | `307..309` | `250..254` | `04`, `05` §3 |
| 玩家市集（Market） | `328..333` | `281..291` | `04`, `07` §5 |
| 公會（Guild） | `335..356` | `292..316` | `04`, `07` §3 |
| 祕密花園廣場（Square） | `388` → `366..394` | `373` → `327..355, 375..380` | `04`, `07` §6 |
