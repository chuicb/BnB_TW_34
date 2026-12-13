# 06 — S→C TCP 封包完整規格（大廳、準備室與對戰核心）

本文件涵蓋：
- **`CLobbyStage`**（`0x004EC5C2`）與 5 個 `CLobbyStrategy` 子類
- **`CPrepareStage`**（`0x005053AF`）、**`CPrepareStagePractice`**（`0x004F79F4`）、
  `CPrepareStrategyAIBattle`（`0x00507817`）、`CPrepareStrategyTutorial`（`0x00507D2B`）
- **`CGameStage`**（`0x00524A9A`）、`CNetSyncMan`（`0x005FD97C`）與所有
  **13 個 `CComponent` 模式元件**（derived：
  `CBonus`/`CKart`/`CBula`/`CEvent2004`/`CRabbitCatch`/`CSurvival`/`CHedgehog`/`CCaptain`/`CTimebomb`/
  `CStageClear`/`CPractice`/`CTutorial`/`CAIBattle`；連 base `CComponent` 共 14 個 complete-object
  vftable，加 `CTimebombComponent` `+12` subobject vftable 共 15 個元件 vftable）

---

## 1. 大廳階段（`CLobbyStage` `0x004EC5C2`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `24` | `0x0018` | `sub_4EA384` | `u16 roomId, u32 roomKey, str inviter`, *`[if ch==128: u8 kind]`*, `str roomTitle`, *`[if ch==128: u8 flag]`* | **收到房間邀請**（對應 `C→S 21`；回覆 `C→S 104` 或 `76`） |
| `28` | `0x001C` | `sub_4EC102` | `u8 hasData`, 槽位迴圈 (`u8 1, str name, u8, u8` ... `0` 結束), `str, str, u16, 8 × u16` | 擂台／活動對戰表資訊 |
| `70` | `0x0046` | `sub_4E3246` | *(empty)* | 清空／刷新大廳房間清單 |

### `82`（`0x0052`）

- **處理函式**：`sub_4E52D1`
- **欄位（opcode 後）**：`u8 resultCode`：<br>`0`=成功，依 `CLobbyStrategy::vtable[+16]` 接：<br>· **Normal**
   (`4F2EA6`): `u16 roomId, u32 roomKey, u8 roomOption (62B5CA), u8 gameMode (62A785), u8 hostSlot (62A5B7)` →
   stage 12<br>· **Ladder/Mission/Special** (`4F15CF/4F2233/4F3ED2`): `u16 roomId, u32 roomKey, u8 roomOption` →
   stage 12<br>· **Exchange** (`4F0C5D`, `ch==128`): `u8 isChatting` (`1`=stage 16 聊天室, `0`=stage 17
   交易室), `u16 roomId, u32 roomKey`<br>失敗碼：`1`=SameRoomExist, `2`=NoEmptySlot, `3`=CantCreateRoom, `4`=NoAuthority, `5`=InvalidGradeCreate, `6`=InvalidLucciCreate, `7/8`=DontHaveTMItemCreate, `9`=UserRejectCreateSession, `10/11`=TournamentAlreadyStarted
- **說明**：**建立房間回覆**（對應 `C→S 75`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|

### `83`（`0x0053`）

- **處理函式**：`sub_4E5BAD`
- **欄位（opcode 後）**：`u8 resultCode`：<br>`0`=成功，依 `CLobbyStrategy::vtable[+24]` 接 **`sub_4E3FD9`**
   (`u16 roomId, u8 gameMode, u8 roomOption`)：<br>· **Normal/Mission**
   (`4F2C4B/4F220B`): `u8 hostSlot (62A5B7), u16 roomId, u8 gameMode, u8 roomOption` → stage 12<br>· **Ladder/Special**
   (`4F15BF/4F3EC2`): *(無 `hostSlot`)* `u16 roomId, u8 gameMode, u8 roomOption` → stage 12<br>· **Exchange**
   (`4F0B66`, `ch==128`): `u8 isChatting (1=16, 0=17), u16 roomId, u8 gameMode, u8 roomOption`<br>`1`=WrongPassword, `2`=CantJoinRoom, `3`=InvalidGrade, `4/5/6`=DontHaveTMItemJoin, `7`=UserRejectJoinSession
- **說明**：**加入房間回覆**（對應 `C→S 76`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `84` | `0x0054` | `sub_4E62D9` | `u8 resultCode`：`0`=`u16 roomId, u32 roomKey, u8 gameMode (62A785), u8 roomOption (62B5CA)`（`vtable[+20]` 皆不讀額外位元組）; `2`=CantFindEmptyRoom; `3..8`=同 `83` | **快速加入回覆**（對應 `C→S 77`） |
| `85` | `0x0055` | `vtable[+372]` `4E37F7`→`4E3583` | `u16 roomId, u32 roomKey, str title, u8 mode, u8 hasPwd, u8 isPlaying, u16 mapCode, u8 cur, u8 max, u8 status, u8 roomOpt, u32 mapId, u8 extra` | **大廳完整房間項目新增／覆寫**（含 `isPlaying` 與 `mapCode`） |
| `86` | `0x0056` | `sub_4E51B3` | `u8 ok`（**`1`/非 `0`=成功**，依 `vtable[+28]` `4F319F`/`4F0EB2` 讀 `8` 槽（`ch==128` 為 `12` 槽）：`u8 occ, [if occ: u8 charId, str name, u16 lv, u8 team, u8 ready]` + `u32 mapId`；**`0`=`NotValidRoomInfo`**！） | **房間詳細資訊回覆**（對應 `C→S 67`；**非 `85`！**） |
| `87` | `0x0057` | `vtable[+376]` `4E3830`→`4E368A` | `u16 roomId, u32 roomKey, str title, u8 mode, u8 hasPwd, u8 cur, u8 max, u8 status, u8 roomOpt, u32 mapId, u8 extra`（**不含** `isPlaying` 與 `mapCode`，固定設 `0`/`255`） | 大廳新房精簡通知 |
| `88` | `0x0058` | `vtable[+380]` `4E5298`→`4E4C7C` | `u16 roomId, u32 roomKey, u16 mask, ...`（依位元遮罩差量更新欄位） | 大廳房間差量更新 |
| `89` | `0x0059` | `sub_4E3FA0` → `4E3B2F` | `u16 roomId, u32 roomKey`（將 `active` 設為 `0`） | **大廳移除房間**（**非 `88`！**） |
| `90` | `0x005A` | `sub_4E693D` | `u8 resultCode`（`0`=`vtable[+52]` `4F2C80`: `u16 roomId, u32 roomKey` → stage 18; 失敗同 `82`） | 進入練習模式回覆（對應 `C→S 80`） |
| `239` | `0x00EF` | `sub_4EA2BC` | *(empty)* | 自動建立特別房間觸發（`sub_4F3409`） |
| `241` | `0x00F1` | `sub_4EAF19` | `str name, 7 × u32`（舊段位／新段位／排名／變動／WP 扣分等） | 天梯段位升降通知 |
| `261` | `0x0105` | `sub_4E2BDF` → `577CA3` | `u8 ok`（非 `0`=成功，客戶端於主 TCP 送 `C→S 37`；`0`=`CannotConnectToShopServer`） | 請求進商場結果（對應 `C→S 319`） |
| `263` | `0x0107` | `CStage` | `u8 shopReady, u32 fxstockVer` | **頻道登入解鎖商場按鈕**（`*(dword_8D1AC0+39)=1`；應於頻道 bootstrap 下發） |
| `280` | `0x0118` | `sub_4DE88D` | `u8 ok`（`1`=成功切入 stage 19 `CUserMarketStage`） | **請求進入玩家市集結果**（對應 `C→S 326`） |
| `289` | `0x0121` | `sub_4EA99E` | `str userName, u32 cnt, cnt × u32 itemId` | 市集拍賣道具到期通知 |
| `290` | `0x0122` | `sub_4EAC8B` | `str userName, u32 cnt, cnt × (u32 itemId, u32 earnedLucci)` | 市集拍賣道具售出通知 |
| `366` | `0x016E` | `sub_4E3305` | *(empty)* | 狀態重設（`+1516 = 1`） |
| `373` | `0x0175` | `sub_4E789C` | `u8 code`：`1`=`u8 selectionGroup, u32 groupOrdinal, u32 ipv4, u16 port`（建立廣場連線；按已公布的 Square 頻道表項映射）；其餘顯示 `SquareErr*` | **進入廣場伺服器位址回覆**（對應 `C→S 388`） |

> 本服廣場轉移前以共用 Square 最小容量與帳號數預檢；容量不足回 `373 code=0`，且不變更 token。最終 `C→S 6`
> 仍重新檢查，避免轉移期間容量變動。未配置 Square
> 且頻道表少於 1024 項時，啟動時增補可解析的隱含廣場項目；表已滿則拒絕轉址與直接廣場認證。原版 Windows
> 客戶端實測仍待完成。

> `CLobbyStage` 在呼叫 `CChatStage` 後亦針對 `64`（刷新人物外觀）、`196`（刷新水球預覽）、`208`
> （重解析進入參數：`!HasFlag(64)` 且 `CFxContext+386 != 0` 時隱藏 `LoadingChannelInfo` 並清旗標；否則不動 UI）、`299`（公會解散刷新）做額外 UI 更新。

---

## 2. 準備室階段（`CPrepareStage` `0x005053AF` / `CPrepareStagePractice` `0x004F79F4`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `94` | `0x005E` | `sub_501DBA` | 對戰準備室（`CPrepareGameStage::sub_4FE0FE`，所有非交易頻道無條件）：`str title, str pwd, u8 opt1, u8 opt2`；聊天/交易室（`4FDF83`）：`str title, str pwd` | 房間設定變更廣播（對應 `C→S 83`） |
| `105` | `0x0069` | `vtable[+392]` (`L225942` / `4F749F` / `L189985`) | `u8 slotIdx, raw(3) slotState3`（`b0`: bit0=`isClosed`, bit1=`isHost`, bit2=`0x04` READY），依場景續讀：<br>· **Normal** (`L225942`): `u8 colorIdx`<br>· **Practice** (`4F749F`): `u8 isAi, [if isAi: u16 aiLevel]`<br>· **Exchange/Chatting** (`L189985`): 無 | **準備狀態／房主權限 `SlotState3` 同步**（對應 `C→S 85`；清除 `*(this+2555)==4` 並更新 `PRE_Bt_Start`！） |
| `106` | `0x006A` | `sub_505D3A` (AIBattle) / `507F7E` (Tutorial) | `u16 targetSlot, u8 enabled (0=移除/1=新增更新), u16 hostSlot, u16 aiLevel`（清除 `*(this+3724)==1`） | **AI 對戰／教學模式槽位設定**（對應 `C→S 89`；**非 `110`！**） |
| `107` | `0x006B` | `sub_4FBE7D` | `u8 packed` (`(slot<<4)\|team`), `u8 colorId`, `u8 swapPacked` (`0xFF`=無交換) | **切換隊伍廣播**（對應 `C→S 87`） |
| `108` | `0x006C` | `4FA757` / `4F73BC` | `u8 slotIdx, u8 charId, u8 reserved` | **切換角色廣播**（對應 `C→S 88`；`charId` 限 `{0..10, 12, 20..24}`） |
| `109` | `0x006D` | `sub_4F9108` / `4F76FB` (`+396`) | `u8 packed` (`(slot<<4)\|closedBit`)（**僅改 bit0 `isClosed` 並清除 `*(this+2555)==2`！** `Practice` `4F76FB` 於 `closedBit==0` 開啟 AI 槽時續讀 `u16 aiLevel`） | **房主開關／鎖定槽位廣播**（對應 `C→S 90`；**非 `C→S 85`！**） |
| `110` | `0x006E` | `sub_4F7693` (`Practice`) | `u8 slot, u16 newLevel`（清除 `*(this+2555)==8` 鎖定） | **練習模式 NPC 等級變更**（對應 `C→S 96`） |
| `111` | `0x006F` | `sub_4FA2E6` | `u16 mapCode, u32 mapId` | **地圖選擇廣播**（對應 `C→S 86`） |
| `112` | `0x0070` | `sub_502AE6` | `u32 targetKey, str targetName` | 收到房主發起投票踢人確認（`BanAgree`） |
| `113` | `0x0071` | `sub_504DBE` | `u8 code`：`0`=SendBanMsg, `1`=ProcessBanMsg, `2`=`str`(過半踢出), `3`=`str`(未過半), `5`=`str`(反制踢除), `7`=保留 | 投票踢人進度／結果 |
| `114` | `0x0072` | `sub_50151A` | `u8 errCode` (`0..21`) | 開始遊戲失敗原因 |
| `115` | `0x0073` | **`sub_5015A8`** | **進入對戰切場封包！**（見下詳解） | **開始遊戲（切換至 `CGameStage` 13）** |
| `116` | `0x0074` | `sub_4FCE8B` | `str message` | 房間系統訊息 |
| `117` | `0x0075` | `sub_4F9BD3` / `4D39F9` / `5C3072` | `u8 slot, u8 cat, u8 flag, u8 actionId, u16 itemId`（`4F9BD3` 續讀 `u8 opt`，`4D39F9`/`5C3072` 讀 6 B） | 準備室／聊天室／交易室表情動作廣播（對應 `C→S 95`；`cat` 限 `{0..10, 20..24}`、`CPrepareStage` `slot < 8`） |
| `118` | `0x0076` | `sub_502D04` | `u8 type`：`0`=`u16 sec`(未開局警告), `1`=`u16 sec`(單數警告), `2..4`=無(強制踢出) | 房主掛機／單數人數警告 |
| `119` | `0x0077` | `sub_4FD63F` | `u8 reason`（房主離開房間卡失效／擂台淘汰） | 強制解散離開房間 |
| `120` | `0x0078` | `sub_4FD893` | *(empty)* | 天梯配對開始（`"正在搜尋對手中"`） |
| `121` | `0x0079` | `sub_4FD94B` | *(empty)* | 天梯配對取消（`"沒有找到適合的對手"`） |
| `123` | `0x007B` | `sub_4D533A` | `u8 slotIdx, u16 itemId, u8 kind` | 更新聊天室人物展示道具（對應 `C→S 99`） |
| `126` | `0x007E` | `sub_4FDA0B` | `u8 reason`（等級／Lucci／指定道具不足） | 無法開局／參賽提示 |

### `136`（`0x0088`）

- **處理函式**：Session（僅 `CGameStage`/`CPrepareStage`/`CExchangeStage` 鏈可達）→ `CSessionStage::sub_4D9538`（`L192693`）之 `v8 == 0`
   分支（opcode `136`）：讀 `u8 hostSlot` → `sub_62A5B7(dword_8D1814, hostSlot)`（setter，寫入 `*(dword_8D1814 + 356*4)`；getter
   為 `sub_62A5C4`）
- **欄位（opcode 後）**：`u8 hostSlot`
- **說明**：**指定房間新房主**（準備室／遊戲內生效）。TW v34 **確有 handler**，但**僅上述三鏈可達**（`CGameStage::sub_524A9A`
   → `CSessionStage`、`CPrepareStage::sub_5053AF` → `CSessionStage`、`CExchangeStage::sub_5C80FF` → `CSessionStage`；`CSessionStage`
   dispatch 先於其 fallthrough）。`CLobbyStage`/`CSquareStage`/`CChattingStage` 鏈 fallthrough 的是 `CChatStage` 而**非** `CSessionStage`，136
   在該等 stage 與 Login/SelectServer/Shop/UserMarket/Credit（直跳 `CStage` → `LABEL_152`）皆被靜默丟棄。Phase 177 曾誤判為「無 handler／真實客戶端忽略」，
  Phase 177 覆核已逐鏈核驗更正；舊版所列 `sub\_5027DE` 在 `CA.exe` 中**不存在**。私服送出 `u8 hostSlot`（`room.ts`）並同步送 `S→C 105` 以切換 `PRE_Bt_Start`

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `129` | `0x0081` | `sub_5C6916` | `u8 sub`（`1`=ExUnlocked, `2`=ExUnlockPlzInvite, `3`=ExUnlockWait, `4`=ExConfirm, `5`=ExWaitToConfirm, `6`=ExCanceled, `7`=ExReset, `8`=ExExchangePressed, `9`=ExWaitExchange, `10`=（無字串；開啟 `CExchangeSuccessDlg` 交換成功對話框）, `11`=ExLeaved, `12`=ExJoined, `13`=ExResetOnError, `14`=ExLucciTax（`str partnerName, u32 grossLucci, u32 taxLucci`）, `15`=ExExceededLimit, `16`=ExAlreadyHave, `17`=ExIllegalLucci, `18`=FullOfItemBagOfOpposite） | 交易室狀態廣播（交換、確認、取消，對應 `C→S 100`；本私服送出 `4`/`6`/`10`，另於 `economy.exchangeTaxBps > 0` 時對每位受稅方送出 `14`，逐 case 已對照 `CA.exe.c` `sub_5C6916` 逐一核驗） |
| `130` | `0x0082` | `sub_5C2D9C` | `u8 slotIdx, StockContainer` | 交易室放上道具廣播（對應 `C→S 100`） |
| `132` | `0x0084` | `sub_5C4352` | `u8 ok` | 二次密碼/SSN交易驗證結果（對應 `C→S 101`） |
| `168` | `0x00A8` | `sub_4F9807` | `u8 a, u16 b, u16 c` | 準備室槽位／小遊戲計數 |
| `187` | `0x00BB` | `sub_4FE475` | `u8 val` | 準備室模式旗標 |
| `231` | `0x00E7` | `sub_4FBA15` | `u8 ok`（`1`=已變更密碼；else=失敗） | 變更密碼回覆 |
| `261` | `0x0105` | `sub_4F898F` → `577CA3` | `u8 err` | 進入商場回覆 |
| `272` | `0x0110` | `sub_506B91` / `sub_56299E` (AIBattle) | `u16 slotIdx, u16 eventType, u16 msgId` | AI 對戰語音／表情；`sub_56299E` 先檢查 10 格座位佔用，後直接解參照 `sub_50D35D(slotIdx)`，因此伺服器僅轉發實例化的對戰水球人 `slotIdx < 8` |
| `273` | `0x0111` | `sub_505C72` (AIBattle) | `u8 a, u8 b` | AI 對戰狀態更新 |
| `274` | `0x0112` | `sub_5074C2` (AIBattle) | `str userName, u8 a, u8 monsterId` | 解鎖隱藏怪物通知（`OpenHiddenMonster`） |
| `279` | `0x0117` | `sub_562191` (AIBattle) | `u8 slotIdx, u8 ok, u16 paramA, u16 paramB, u32 itemId, u32 qty, u32 days, str itemName` | AI 對戰特殊道具通知；僅轉發實例化的水球人 `slotIdx < 8`；未整合官方獎勵來源時尾段皆為零值，非實際發放獎勵 |
| `280` | `0x0118` | `sub_4F8A00` | `u8 val` | 準備室市集狀態 |
| `365..367` | `0x16D..0x16F` | `4F99C4/A6/D6` | *(empty)* | 狀態機切換 |
| `368` | `0x0170` | `sub_501DF4` | *`[HasFlag(56) TW=停用]`* 結構近 `115`（中途加入用；每筆 active slot 為 **7 B**：`u8 slotIdx, i8 resolvedCharId, i8 resolvedTeamId, i32 userState`，不含 `spawnPointIdx` 與 `reserved`） | 觀戰／中途加入對戰 |

### S→C `115` (`0x0073`) `StartGame` 完整結構（`sub_5015A8`）
```text
// [if ch ∈ {43..71, 80, 81}]: 固定 10 個槽位
10 × {
  u8 isEmpty;
  // [if isEmpty != 0]
  raw(3) emptyState;
  // [else (有人)]
  u32                  authKey;
  UserSummary          user;          // sub_4C42FB
  raw(3)               slotState3;
  u8                   extraFlag;
  // [if HasFlag(13) — TW=啟用]
  str                  customTitle;
  u32                  titleStyle;
  CSlotAccessoryPacket accessory;     // sub_43801F
}
u32 randSeed;                         // sub_62A67A: 局內隨機亂數種子
u16 fxMapIdx;                         // sub_52E70C(dword_9192A8, idx): Fx.idx Map/* 0-based 索引（越界會崩潰）
str mapFileName;                      // _mbsnbcmp 比對 Map/<fileName> 名稱；無效則顯示 InvalidMapReturnToLobby
u32 mapCatalogIdx;                    // sub_5094E2(dword_8D18A8, idx): S->C 206 地圖清單 0-based 索引
u8  gameMode;                         // 0=一般, 12/14/15/16 等
u8  isAuthorityOrPcMap;               // sub_62A5CB (CA.exe.c:251998): 非 hostSlot（P2P 房主由 S->C 136 指定）
u8  activeSlotCount;                  // sub_62B770: 必須列出所有作用中真人／AI 槽（0..7），空／關閉槽不得送出（保留 -1）；
                                      // 否則 CPrepareStage::sub_4F951C / CPrepareStagePractice::sub_4F794B 驗不過會直接踢回大廳！
activeSlotCount × {                   // 每筆固定 9 B（CA.exe.c:226242..226256）
  u8  slotIdx;                        // 槽位索引 (0..7)
  i8  spawnPointIdx;                  // sub_62B697 (+104): 地圖二進位出生點索引（須取模地圖 spawnCount，避免 sub_527383 越界）
  i8  resolvedCharId;                 // sub_62B637 (+80): 局內實際角色 ID（Random 12 須解析為已載入之 0..10 C00..C10，不可留 12）
  i8  resolvedTeamId;                 // sub_62B657 (+92): 局內隊伍 ID（0..7，對應 CA.exe.c:272426 stack bool[8]）
  u8  reserved;                       // 保留位元組（固定 0，sub_7228C0 讀取後忽略）
  i32 userState;                      // >= 0 呼叫 sub_4C4086(sub_62A5F6(slot), v25)；固定送 -1 (0xFFFFFFFF) 跳過（避免 AI 槽 NULL 解參考）
}
u8  hasExtraModeData;                 // != 0 時呼叫 sub_650C37(dword_9192AC, a2)
```
客戶端載入完地圖後送出 **`C→S 130` (`u8 1`)**，等待伺服器送出 **`S→C 137`** 正式開戰！

---

## 3. 對戰階段（`CGameStage` `0x00524A9A`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `105` | `0x0069` | `sub_517851` | `u8 slotIdx, raw(3) state` | 遊戲中槽位狀態更新 |
| `117` | `0x0075` | `sub_5167EE` (`+384`) | `u8 slot, u8 cat, u8 act, u8 f, u16 itemId`, *`[if slot<=7: u8]`* | 遊戲中表情動作 |
| `122` | `0x007A` | `sub_51FA39` | `u8 subType` + 依 `subType` 讀取 `u16/u32/u8/str`（含連殺／道具提示；`sub_4CD97D`） | 遊戲中狀態／獎勵橫幅 |
| `127` | `0x007F` | inline | `u8 peerId` | 移除 UDP Peer（`sub_676292`） |
| `137` | `0x0089` | **`sub_51EE2C` → `51DE10`** | `u32 randSeed, u32 roundId, u32 timeLimitSec, u32 suddenDeathSec, u8 isSuddenDeath`（秒數×1000）, **`u32 relayIpv4_host, u16 relayPort, u8 myPeerId`**, `10 × (u8 hasPeer, [if !=0: 3 × (u32 ip, u16 port)])`（**有人槽必須送 `1 + 18×0x00`**，送 `0` 會呼叫 `sub_62D253` 清除槽位並跳過 `sub_676434` Relay 註冊！） | **正式開局同步＋UDP P2P/Relay 端點下發**（詳見 `08` §2） |
| `138` | `0x008A` | `sub_51686F` | `u8 val` | 開始倒數／波次狀態 |
| `139` | `0x008B` | **`sub_51791E` → `50DFBD`** | `u8 cnt, cnt × (u16 serverBombId [*(bomb+144)], u8 action [0=引爆(52D9BE) + u32 a4(截斷 i16), 1=踢出落地停止並將 id 重設為 -1])` | **廣播水球引爆／踢球落地**（對應 `C→S 109`；**非 `141`！**） |

### `140`（`0x008C`）

- **處理函式**：**`sub_5186CA`**
- **欄位（opcode 後）**：`u16 mapSeq` *(須符當前)*, `u8 ownerSlot, u32 clientBombId [*(bomb+316)], u32 v15, u32 v16` *(傳入 `CBombOwner::vtable[+68]=00438AFE`
   空函式 `ret 8`)*, **`u8 tileY, u8 tileX`**, `u8 style, u8 flags` *(bit `0x20`
   → **`u8 dstY, u8 dstX, u8 dir`**)*, `u16 serverBombId [*(bomb+144), 1..0xFFFE], u16 w2, u8 extType` *(`1`或`2` → `u8`)*
- **說明**：**廣播放置水球確認**（對應 `C→S 107`；`sub_4482AB` `L71707` 轉像素 `(40*tileX, 40*tileY+39)`；查無 `clientBombId` 時回報 `C→S 149`；伺服器 ID
   迴繞時跳過 `room.bombs` 中仍在使用的 ID，避免覆蓋別人的活水球）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `141` | `0x008D` | `sub_518882` → `50D417` → `4394AA` | `u16 kind (<=1), u16 ownerSlot, u32 clientBombId [*(bomb+316)]` | **取消／移除未確認之本地水球**（`SetActive(0)`，**並非引爆！**） |
| `142` | `0x008E` | `sub_519BF3` | `u8 packed, u16 bombId, u8 srcY, u8 srcX, u8 dstY, u8 dstX` | **廣播踢／拋水球**（對應 `C→S 108`） |
| `143` | `0x008F` | `sub_5188E5` | **`u8 boxId, u8 srcY, u8 srcX, u8 dstY, u8 dstX, u8 slot`** | 廣播推動方塊（對應 `C→S 110` → `sub_52D801` `L266964`） |
| `144` | `0x0090` | **`sub_519D37`** | `u8 slot (<8), u8 tileY, u8 tileX, u8 objIdx, u8 itemId (<116)`, *`[if itemType ∈ {97,99}: u8 coinMult, u8 bonusFlag, u32 bonusVal]`*（與 `C→S 111` 順序相同，`objIdx` 在前；TW v34 `Fx:Attr/ItemAttr` 中 `97`=`50..54`、`99`=`37..47`，缺省時伺服器補 `(1, 0, 0)` 防 `CReceivedPacketBase` 下溢與假倍數特效，`slot >= 8` 拒絕防 `sub_50D35D` 空指標） | **廣播撿取道具**（對應 `C→S 111`） |
| `145` | `0x0091` | `sub_518971` | `u8 slot, u8 tileY, u8 tileX` | 廣播燒毀道具（對應 `C→S 112`） |

### `147`（`0x0093`）

- **處理函式**：**`sub_51F086`**
- **欄位（opcode 後）**：`u8 packed` (`(subType<<4)|slot`), `u16 x, u16 y`
   ＋依 `subType`：<br>· `0`: `u8, u8, u8`（用道具）<br>· `1,2,6,7,9,10,12`:
   無（下馬／包泡／無敵等）<br>· `3`: `u8 rescuer`（救援／自救）<br>· `4`: `u8 killer, u8 dropCnt, dropCnt×(u8 tileY, u8 tileX, u8 itemId)` + *`[if HasFlag(64) TW=啟 && mode==16: u8 n, n×(u8 itemType, u16 tileY, u16 tileX)]`*（**死亡＋掉寶**，`sub_5299F2` / `sub_52677D` 步幅 `51`）<br>· `5`: `u8 n, n×(u8 targetSlot, u16 px, u16 py)`（`9999,9999`=保留原位，`sub_50D35D` `L254059`）<br>· `8`: **`u8 tileY, u8 tileX, u8 packed`**（`(kind<<4)|dir`，`sub_44AA3C` `L74328`）<br>· `11`: `u8 partnerSlot` + *`[if local: u32 itemId]`*（情侶針，`L254132 → LABEL_65`）<br>· `13`: `u8, u8`<br>· `14`: *`[if local: u8 hasUid, [if !=0: u32 uid]]`*
- **說明**：**廣播玩家對戰狀態事件**（對應 `C→S 113`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `158` | `0x009E` | `sub_55E652`(`+36`) | `u16 slotIdx, u16 playerScore, u16 deltaFlag, u16 teamId, u16 teamScore` | 抓兔兔（Mode 4）分數廣播 |
| `148` | `0x0094` | `sub_5177BC` | `u8 type`（`0`=`u16 pixelX, u16 pixelY, u8 dir, u16 distPx`） | 飛鏢投擲 `CGODart::sub_439C25`（對應 `C→S 121`）；dir 必須為 0..3，即使未載入碰撞 grid（`sub_43E6FF` 無檢查方向表索引） |
| `153` | `0x0099` | `sub_5494BF`(`+36`) | `(發起 C→S 114)` | 關卡物品生成（`CStageClearComponent::sub_548D82`） |
| `155` | `0x009B` | `sub_540F3C`(`+36`) | `5 × u8` | 擊殺／分數（`CSurvivalComponent::sub_540C4B`） |
| `149` | `0x0095` | `sub_5198E5` | `u8 flags, u8 tileY, u8 tileX` | 地面效果（C→S 122；種類 1..4，bit 6/7 修飾） |
| `151` | `0x0097` | **`sub_523C29` (`+388`)** | `GameResultData`（詳見 `02` §10） | **單局結算（勝敗／EXP／Lucci）** |

### `152`（`0x0098`）

- **處理函式**：**TW v34 實質無 handler**（`CGameStage` 分派後恆靜默丟棄；無其他 stage 處理）
- **欄位（opcode 後）**：`u16 compId, ...`。僅 `CGameStage::sub_524A9A`（`L258124`）之 `case 152:`（`L258412`）→ `sub_518A17`（`L248674`）：
  遍歷 `this+3798` 元件鏈（節點 `i[2]`＝元件），對每個元件 `v7` 以 `vt[+100](v7) == opcode(152)`（`sub_722920`）比對，相符才 `vt[+96](v7, a2)`。`vt[+100]`：RTTI
   全 15 個元件 vftable 中，base `CComponent` 及其餘 13
   個類別（`CBonus` 0、`CKart` 1、`CBula` 2、`CEvent2004` 3、`CRabbitCatch` 4、`CSurvival` 10、`CHedgehog` 11、`CCaptain` 12、`CTimebomb` 13（完整物件
   vftable `0x80D3C4`）、`CStageClear` 14、`CPractice` 15、`CTutorial` 15、`CAIBattle` 16）皆為 `0x530830`（`L269824`，`mov eax,[ecx+8]`，
  回傳 `*(v7+2)`＝元件 id）— **無 id==152**；唯 `CTimebombComponent` **`+12` subobject vftable `0x80D3B0`**（RTTI COL `offset=12`）
  slot `+100` = 裸 `c3` `0x542A5B`（無 decompiler marker），亦非 152。**TW v34 無任何元件 id==152 → `case 152` 恆不匹配 → 封包靜默丟棄**（slot `+25` 是元件 id，
  不是事件代號）。`vt[+96]`：僅三式有實質函式 — `CRabbitCatchComponent::sub_55E5D3`（`L312879`，讀 `u16`）、`CStageClearComponent::sub_548734`（`L291771`，
  讀 `u16`＋`u8`）、`CTimebombComponent` **`+12` subobject vftable `0x80D3B0`**
   slot `+96` = `0x542630`＝`CTimebombComponent::sub_542630`（`L285389`）`L285391`；`sub_542D28(component+32, a2)`（`component+32`
   即 `CTimebombRoulette` 顯示物件，component dword `+8`）；再 `state->vt[+28](state, a2)`（slot 7；`component+36`＝dword `+9`＝當前 phase state，
  ctor 為 `0`）。其餘 12 個 vftable slot `+96` = 裸 `ret 4` `0x53082D`（base `CComponent`＋10 個元件類別＋`CTimebombComponent` 完整物件
   vftable `0x80D3C4` 皆繼承此 stub）→ 靜默 no-op。`0x542630` 僅存在於 `+12` subobject vftable，無任何直接 caller，且 op `152` 恆不匹配 timebomb（id=13）
  → **TW v34 實質不可達**（完整物件 vftable `0x80D3C4` slot `+96` = `0x53082D`）
- **說明**：遊戲模式元件事件（伺服器 `handleNpcAttack` 相容包；TW v34 客戶端實際丟棄）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `154` | `0x009A` | `sub_51EED5` | `u16 p1, u16 p2, u8 groupCnt, groupCnt × (u8 subCnt, u16 itemType, subCnt × (u16 objId, u8 tileX, u8 tileY))` | 批次生成過關道具（`L253860` `!sub_5299F2(map, tileY, tileX)`） |
| `156` | `0x009C` | `sub_51F7AE` | `u8 roomOption (sub_62B5CA)`, *`[if ch∈{43..71,80,81}: 3 槽同 115 格式]`* | **結束結算，返回準備室 `CPrepareStage`** |
| `157` | `0x009D` | `sub_517974` | `u8 tileY, u8 tileX, u8 packed`（`actor << 4 + dir`） | 場景格物件踢除與角色動作（C→S 124；actor 存活且可控制，dir 0..3） |
| `159` | `0x009F` | `sub_51A021` | `u8 npcSlot, i8 ownerSlot`, *`[if ownerSlot < 0: u8, u8]`* | NPC／載具歸屬變更 |
| `160` | `0x00A0` | `sub_51A12A` | `u8 npcSlot`（`0..7`，`8×2528=20224 B`） | NPC／載具解除／死亡（`>=8` 越界虛呼叫） |
| `161` | `0x00A1` | `sub_5238EB` | `u8 slotIdx` | 角色變身幽靈（`RebirthToGhost`） |
| `167` | `0x00A7` | `sub_51AB23` | `u8 cnt, cnt × (u8 x, u8 invY)` | 方塊狀態／染色批次更新 |
| `168` | `0x00A8` | `sub_517E86` | `u8 a, u16 b, u16 c` | 遊戲內計數事件 |
| `169` | `0x00A9` | `sub_520917` | `u8 mode, u32 roundId, u16 stageVal` ＋依 `mode`：`0`=無尾端、`1`=`8×u8`（`sub_51A93E`）、`2`=`u16, u8`（`sub_51A83A`） | 過關模式下一波次資訊 |
| `170` | `0x00AA` | `sub_51AA63` | `u32 timeMs, u8 cnt, cnt × u8` | 階段計時／陣列同步 |
| `171` | `0x00AB` | `sub_5209CD` | `u32 seed, u32 timeLimit, u32 tick, u8 flag` | 過關模式波次開始（對應 `C→S 131`） |
| `172` | `0x00AC` | `sub_52463F` | `u16 mapSeq, u16 mapCode, u8 ownerSlot, u32 serverTickMs, u8 cnt [<=width], cnt × (u8 itemId [0..115], u8 itemObjId [1..249], u8 tileY, u8 tileX)` | **廣播隨機掉落道具生成**（對應 `C→S 132`）；未載入碰撞 grid 時仍依原版 battle map 的 15 欄限制 `cnt`，裁切項目不扣配額／不配置 ID |
| `173` | `0x00AD` | `sub_51788F` | `u8 itemType [0..115], u8 boxId [1..249], u32 lucciA, u32 lucciB, u8 tileY, u8 tileX` | 獎勵／Lucci 磚塊掉落（`sub_52677D`，對應 `C→S 134`） |
| `174` | `0x00AE` | `sub_519A3A` | `u8 packed, u8 param [0..249], u8 srcY, u8 srcX, u8 dstY, u8 dstX` | 廣播特殊滑行水球（`sub_5266A9`，對應 `C→S 135`） |
| `176` | `0x00B0` | `sub_51ACB4` | `u32 a, u32 b, u8 f, u8 cnt, cnt × (u8 itemType, u8 repeatCnt)` | 活動／獎勵道具權重表同步（`sub_51ACB4` 展開至堆疊 `_DWORD Src[100]`，含 `while (v8 != 100)` 邊界保護） |
| `177` | `0x00B1` | `sub_516BF6` | `u16 val` | 倒數／提示事件 |
| `179` | `0x00B3` | `sub_5FD97C` | `u16 objId, u8 reason` | 銷毀同步物件（`CNetSyncMan`） |
| `180` | `0x00B4` | `sub_5FCBA1` | `u16 objId, u32 reason` | 移除並銷毀同步物件（對應 `C→S 138`） |
| `181` | `0x00B5` | `sub_531A9F`(`+36`) | `u8 cnt, cnt × (u8 subY, u8 subX, u8 slot)` | 廣播 Mode 2 塗色子格（對應 `C→S 139`） |
| `182` | `0x00B6` | `sub_531A9F`(`+36`) | `u8 slot, u8 cnt1, cnt1×(u8 y, u8 x), u8 mult, u8 cnt2, cnt2×(u8 itemType, u8 boxId, u8 objY, u8 objX)` | 廣播 Mode 2 佔領／道具（對應 `C→S 140`） |
| `183` | `0x00B7` | `sub_517F13` | `u8 slotIdx (<8), u8 itemType [0..115], u8 tileY, u8 tileX` | 生成地圖道具／金幣袋特效（`sub_5289D0`＋`sub_52677D`，對應 `C→S 143`） |
| `184` | `0x00B8` | `sub_51BC2E` | `u8 slot (<8), u8 stateOrFlag [0..249], u8 tileY, u8 tileX` | 地圖格子／道具狀態更新（`sub_5266A9`，`L251360` 無條件解參考 `sub_50D35D(slot)`，拒 `slot >= 8`，對應 `C→S 126`） |
| `185` | `0x00B9` | `sub_5167AB` | *(empty)* | **伺服器主動**詢問單局結束確認（`CA.exe` 無條件回送 `C→S 146(u8 1)` — **絕不可**作為 `C→S 146` 的 ACK 回播！） |

### `186`（`0x00BA`）

- **處理函式**：**S→C registry（`dword_8D8EC4`）** — 不經 stage opcode switch；thunk `sub_542762`（`L285473`）→ `CTimebombComponent`
   之 `CGameServerPacketHandler<PTimebombServer>` subobject（`component+12`）→ `vt[+12]` = `CTimebombComponent::sub_542657`（`L285402`）
  。**final vftable = `0x80D3B0`**（RTTI COL `offset=12`，`CTimebombComponent`）：建構 `CGameServerPacketHandler<PTimebombServer>` 時暫存
   vftable `0x80D438`（COL `offset=0`，slot `+12` = `0x006B1E63`），隨後 `CTimebombComponent` ctor 重寫 `+12`
   為 `0x80D3B0`（slot `+12` = `0x542657`）→ 有效 handler 即 `sub_542657`
- **欄位（opcode 後）**：`CTypedPacket` (`PTimebombServer`)
- **說明**：Timebomb 元件封包（對應 `C→S 147`）。TW v34 **確有 handler**，走全域 S→C 註冊表而非任何 stage
   dispatcher：`CServerPacketHandler<PTimebombServer, enGameServerPacket>::possible_ctor_or_dtor/_0`（`sub_54299C`
   區段 `L285611`／`L285686`，shared ctor，`sub_4DD184`→`sub_4E0C46` remove-then-insert）
  註冊 `186`→`sub_542762`；`CMainWnd::sub_6341F4`（`L500305`）收到封包先查 `dword_92177C`（TW v34 **無任何註冊**，恆 miss）、
  再查 `dword_8D8EC4`（`sub_634190`→`sub_6340D2` broadcast，`L500275`），皆未命中才 fallthrough active stage（`CMainWnd+180` 指针 → stage **完整
   vftable** slot `+184`（bytes）；各 stage 分派函式見 `01` §8.2）—— registry 命中時 stage S→C switch 不會看到 `186`。`sub_542657`
   將 `packet.subType`（`u32 @+28`，見 `02` §11.2）寫入 `component+80`（dword `+20`），整包 forward 給當前 state 物件（`component+36`，dword `+9`；ctor
   時為 `0`；`sub_5426E6`（`L285438`）依 phase 切換 `CTimebombNondetermined`（dword `+10`）/`CTimebombDetermining`（dword `+11`）
  /`CTimebombRouletteStopping`（dword `+12`）/`CTimebombDetermined`（dword `+13`），舊 state 呼叫 `vt[+16]`、新 state 呼叫 `vt[+12]`）
  之 `vtable[+20]`：`CTimebombState::sub_544D11`（`L287798`，base：`subType==1` → 前進至 Determining）；`CTimebombNondetermined::sub_544B14`
   僅接受 base 分支（非 1 → `sub_6EFF50` 格式化錯誤 log，經 `sub_542714` 以 opcode `147` 帶出）
  ；`CTimebombDetermining::sub_544968`（`L287536`：`subType==2` → `component+28`（bytes 28，dword `+7`）＝`packet.param`
   並轉 `CTimebombRouletteStopping`）；`CTimebombRouletteStopping::sub_544CA1` 僅接受 base
   分支；`CTimebombDetermined::sub_544781`（`L287402`：`subType==3` → `component+32`（`CTimebombRoulette`，dword `+8`）之 `+8` bytes 處
   ＝`packet.param`，再 `sub_5445A2(state, param)`、`*(state+3)=0`，並呼叫 `sub_4C34FF(dword_8D1818, 159, (char*)1, 0)`）。`subType 2/3`
   時續讀 `u32 param @+32`。`sub_542630`（op `152` 路徑元件端，見上列）非 op `186` handler；`+12` subobject vftable `0x80D3B0`
   slot `+36`（bytes）= `0x542770`（`L285479`；`sub_5426E6(this, 0)`，state reset）但無呼叫端；`LABEL_81` 廣播呼叫的是**完整**物件 vftable `0x80D3C4`
   slot `+36` = `0x542A57`（`ret 4` 空函式）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `187` | `0x00BB` | `sub_51D9E4` | `u8 flag` | 遊戲旗標 |
| `193` | `0x00C1` | `sub_51D45C` | *(empty)* | 網路不穩斷線（`BadNetwork`，退回大廳） |
| `270` | `0x010E` | `sub_518045` | `u8 type, u8 tileX, u8 tileY`（若 `type==9` 續讀 `5×u8, u32`；無 `u16 objId`） | 腳本水球／特殊物件生成（對應 `C→S 155`） |
| `275` | `0x0113` | `sub_51C37A` | `u8 slot, u32 uid, u16 a, u16 b, u32 c, u32 d, str name` | 遊戲中獲得寶箱／特殊道具通知 |
| `276` | `0x0114` | `sub_520F79` | `u8 slot, u32 itemId, u32 qty, u32 days, u8 f1, u8 f2` | 遊戲中道具即時入包 |
| `277` | `0x0115` | `sub_51ADB1` | `u8 slot, u32 a, u32 b, u32 c` | 裝備耐久／狀態更新 |
| `278` | `0x0116` | `sub_523AB4` | `u16 slot, u16 subType` (`4`=`u16 cnt, cnt × (u16, u16, u16)`) | AI 對戰批次方塊同步（對應 `C→S 154`） |
| `369` | `0x0171` | `sub_52110A` | *`[HasFlag(56) TW=停用]`* 同 `137` | 中途加入開局同步 |
| `371` | `0x0173` | `sub_51C680` | *`[HasFlag(56) TW=停用]`* `u8 slot` (`8..9`), 槽位資料, `3 × (u32 ip, u16 port)` | 觀戰者中途加入通知 |

---

## 4. `CNetSyncMan` 與模式元件（`CGameStage` 尾段迴圈呼叫）

### 4.1 `CNetSyncMan::sub_5FD97C`（`dword_9195CC`，同步物件生命週期）
- **`178` (`0x00B2`) 生成物件**：`u16 objId, u8 ownerSlot, u16 classType, raw(24) initData`（上限 50 個物件）
- **`179` (`0x00B3`) 銷毀物件**：`u16 objId, u8 reason`
- **`180` (`0x00B4`) 移除並銷毀同步物件（`sub_5FCBA1`）**：`u16 objId, u32 reason`（僅對應 **`C→S 138`**
  `L448168`；會呼叫
  `sub_5FBDAB` 與 `vtable[+156]` 解構，**不可**用於 `C→S 117/118/120` 活體 NPC／怪物動作！）

### 4.2 模式 `CComponent` 子分派器（`vtable[+36]`）

**派遣路徑（TW v34）**：`CGameStage::sub_524A9A`（`L258124`）對於 opcode 未被任何 switch/if 分支消耗、或顯式 `goto LABEL_81`
的情況，會：
1. `Block[7] = 0; sub_5FD97C(dword_9195CC, Block)` — 物件生命週期分派（僅消耗 `178`/`179`/`180`）
2. 以 linked list（`CGameStage+3798`）逐一取出元件節點 `i[2]`，對每個元件完整物件呼叫
   `vtable[+36](comp, Block)`（bytes，slot 9）
3. `CSessionStage::sub_4D9538(this, Block)` — session-stage 預設鏈

（`case 148`, `151`, `152`, `154`, `156`, `157`, `159` 與 `> 160` 中除 `174`/`184` 等之外多數明確 case
於處理後
`break` 直接**返回**，不會進入 `LABEL_81`；`CLobbyStage`、`CLoginStage` 等非 game stage 不發生元件廣播。）
下表列出各元件於 `vtable[+36]` 內部以 `sub_722920` 讀 `u16 opcode` 後可處理的專屬 opcode：

| 元件 | 函式 | 額外專屬 Opcode | 欄位（opcode 後） |
|---|---|---|---|
| `CEvent2004Component` | `sub_537D61` | `133` | `str eventWinnerOrMsg` |
| `CBulaComponent` | `sub_531A9F` | `181`（`5310DF`）<br>`182`（`531842`） | `181`: `u8 cnt, cnt × (u8 subY, u8 subX, u8 slot)`（`26×45` 子格染色）<br>`182`: `u8 slot, u8 cnt1, cnt1×(u8 y [0..12], u8 x [0..14]), u8 mult, u8 cnt2, cnt2×(u8 itemType [0..115], u8 boxId [1..249], u8 objY, u8 objX)`（堆疊 `v22[196]` = `13×15`） |
| `CSurvivalComponent` | `sub_540F3C` | `155`（`540C4B`）<br>`162`（`54022E`） | `155`: `5 × u8`（擊殺／分數）<br>`162`: `u8 slot, u8 lives, u32 respawnTime` |
| `CStageClearComponent` | `sub_5494BF` | `153`（`548D82`）<br>`163`（`549345`）<br>`164`（`549174`） | `153`: 關卡物品生成（並觸發 Host 回 `C→S 114`）<br>`163`: `u8 slot, u8 flag, u32 timer`（復活之光）<br>`164`: `u8 savior, u8 saved, u16 x, u16 y, u32 timer`（救活隊友） |
| `CRabbitCatchComponent` | `sub_55E652` | `158` | `u16 slotIdx, u16 playerScore, u16 deltaFlag, u16 teamId, u16 teamScore`（`sub_55E415` 更新側欄槽位 `slotIdx` 捕獲數並以 `deltaFlag != 1` 選取浮字；`sub_55EE1B` 更新 `teamScore <= 99`） |
| `CAIBattleComponent` | `sub_562BF4` | `106`（`5618D3`）<br>`139`（`5627FF`）<br>`140`（`562712`）<br>`142`（`561670`）<br>`143`（`561828`）<br>`144`（`561B10`）<br>`145`（`5616E2`）<br>`174`（`561E1D`）<br>`272`（`56299E`）<br>`279`（`562191`）<br>（`141` 無 handler） | `106`: `u16, u8, u16, u16`（見 `106` 列）；其餘 opcode 的 payload 與 broadcast 前本體 handler 一致（`139`–`145`、`174` 列），AIBattle 依自己的狀態機消費 |

### `CPracticeComponent` / `CTutorialComponent`

- **函式**：`53BCD5` / `5748A7`
- **額外專屬 Opcode**：`CPracticeComponent`：<br>`139`（`53BBB3`）<br>`140`（`53B3A2`）<br>`142`（`53B458`）<br>`143`（`53B4A8`）<br>`144`（`53B50E`）<br>`147`（`53BACE`）<br>`149`（`53B362`）<br>`162`（`53B565`）<br>`174`（`53BA20`）<br>`184`（`53B994`）<br>（`141`／`145` 無 handler）<br>`CTutorialComponent`：<br>`139`（`5746EC`）<br>`140`（`5745FF`）<br>`142`（`573E6C`）<br>`143`（`573E09`）<br>`144`（`573DC5`）<br>`145`（`573EDE`）<br>`174`（`5741C3`）<br>（`141` 無 handler）
- **欄位（opcode 後）**：`CPracticeComponent` 另處理 `162` (`u8, u8, u32`，見 `162` 列)；`141` 由 `CGameStage` 本體 `sub_518882` 取消本地水球後於 broadcast
   觸達元件（三元件皆無 `141` handler）

| 元件 | 函式 | 額外專屬 Opcode | 欄位（opcode 後） |
|---|---|---|---|

### `CTimebombComponent`

- **函式**：無註冊進 broadcast（完整物件 vftable `0x80D3C4` slot `+36` = `0x542A57`，`ret 4`；`CGameStage` `LABEL_81` 廣播對 Timebomb 為 no-op）
- **額外專屬 Opcode**：無（`vt[+36]` 無動作；`186` 走 S→C registry → `sub_542762` → `+12` base-subobject `CServerPacketHandler<PTimebombServer>`
   vt[+12] `sub_542657`，見上方 `186` 節）
- **欄位（opcode 後）**：op `186`（`CTypedPacket` ／ `PTimebombServer`）不經 `vt[+36]` — 走 `dword_8D8EC4` 註冊表（`L285611` 反註冊／`L285686` 註冊）
  ；`sub_542657`（`L285402`）寫 `subobject+0x44`（＝`component+80`，dword `+20`）＝`packet.subType`（`u32 @+28`），並以 `vt[+20]` 轉呼叫 current
   phase state（`component+36`，dword `+9`）。註：`+12` subobject vftable `0x80D3B0`
   slot `+36` = `0x542770`（`L285479`，`sub_5426E6(this, 0)`，重置回 `CTimebombNondetermined`）**無任何呼叫端**；`0x80D3B0`
   slot `+96` = `0x542630`（`L285389`，`CTimebombComponent::sub_542630`，`L285391`）為 op `152` 元件端（TW v34 無 compId==152 → 不可達）；完整物件
   slot `+96` = `0x53082D`（`ret 4`），slot `+100` = `0x530830`（回傳元件 id `*(this+2)`＝13）；`+12` subobject
   slot `+100` = `0x542A5B`（裸 `c3`）
