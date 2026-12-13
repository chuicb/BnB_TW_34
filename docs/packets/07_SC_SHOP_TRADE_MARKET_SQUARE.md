# 07 — S→C TCP 封包完整規格（商場、MyPage、公會、交易、市集與廣場）

本文件涵蓋所有非對戰專用 Stage 與視窗子分派器的 S→C TCP 封包：
1. **`CShopStageNew`**（`0x0058BD9E`）與 **轉蛋／購物車**（`sub_646DB8`）
2. **`MyPage` / `MyInfo` 視窗**（`sub_59A573`, `sub_59407A`, `sub_58FABA`, `sub_59E66A`）
3. **公會系統（Guild，`HasFlag(30)` TW=啟用）**（`sub_5BE9D6`, `sub_5C28D0`, `sub_5ACB65`, `sub_5AF294`）
4. **`CChattingStage`**（`0x004D846F`）與 **`CExchangeStage`**（`0x005C80FF`）
5. **`CUserMarketStage`**（`0x005E140A`，`HasFlag(23)` TW=啟用）
6. **`CSquareStage`**（`0x005F0B15`，`HasFlag(36)` TW=啟用）

---

## 1. 購物商場（`CShopStageNew` `0x0058BD9E`）與轉蛋（`sub_646DB8`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `100` | `0x0064` | `sub_584602` | `u16 targetStage`（`sub_4DAC0B`：`12`=`CPrepareStage`、`16`=`CChattingStage`、`17`=`CExchangeStage`、`18`=`CPracticeStage`；其餘如 `11` 依 `sub_6214E5()` 切 `20` `CSquareStage` 或 `11` `CLobbyStage`） | **離開商場確認**（對應 `C→S 277 saveMode=1, isShop=1`；房間 stage 會自動送 `C→S 81(roomId, roomKey)` 返回原房；另伺服器於 `100` 前保留歷史相容空號 `197` 供既有測試使用，`CA.exe` 會直接忽略 `197`） |
| `104` | `0x0068` | `sub_5845A7` | `u8 slot, u32 authKey` | 原房間成員離房同步 |
| `118` | `0x0076` | `sub_58662A` | `u8 code` | 商場狀態提示 |
| `197` | `0x00C5` | *(無 — TW v34 全 43 個分派器皆無 `197` 分支；`00_INDEX` 保留空號清單所列)* | *(本文件歷史版本曾誤列不存在的 `sub\_591ADF`，已更正)* | **未被 TW v34 客戶端處理的空號**。私有伺服器仍送出相容 ack（`u8 0, u8 saveMode, u8 replyIdx`，`code=0`）供既有私有測試使用；`CA.exe` 直接忽略。真正的儲存裝備流程結尾為 `CShopStageNew::sub_584313` → **`S→C 100`**（見上行） |
| `199` | `0x00C7` | `sub_586535` / `595C4A` | `u32 cashBalance`, `u8 okFlag`（TW 須送 **`1`**；送 **`0`** 會觸發 `Sleep(5)` + 重送 `C→S 272(1)` 迴圈！） *(CN `IsNation(4)` 另接 `str`)* | **點數餘額查詢回覆**（對應 `C→S 272`） |

### `200`（`0x00C8`）

- **處理函式**：`sub_587D68` / `59998F` / `642AAA` + **`sub_612C03`**
- **欄位（opcode 後）**：**直接為 `BuyResult`（無前導 `playerIdx`／`shopItemId`！**三處函式皆先 `a2[7]=0; R_u16(a2);` 倒回重讀封包 `opcode=200`，`587D68`
   開頭 `R_u8` 僅預讀 `status`！）<br>**`BuyResult` (`sub_612C03`)**：`u8 status`：<br>· `0, 2, 21` = 成功：`raw(8) expireTime64`<br>· `4` =
   對方已持有：`u32 itemId, str target, str msg` *(KR 另有 `str`)*<br>· `6, 9, 15, 18` = 額度／數量／期限／前置限制：`u32 limitOrReqItemId`<br>·
   其他失敗碼：`1/5/22`=ErrorBuying, `3`=NotRegisteredUser, `7`=GiftUnderAge, `8`=NotReadyFunction, `10/11`=SSNMismatched, `12`=NexonPassMismatched, `13`=YouGotFreeItemAlready, `16`=CannotPresentForLevel, `19`=QuestItemFail, `20`=CoupleBuyFail
- **說明**：**購買商品／續期回覆**（對應 `C→S 273 / 285`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `202` | `0x00CA` | `sub_60F3F8` | `u8 status, u32 a, u32 b` | **點數儲值網頁啟動**（對應 `C→S 281`；會**最小化 `CA.exe` 並呼叫 `ShellExecuteA("open", url)`**，切勿於 `C→S 37` 登入商場時自動下發！） |
| `203` | `0x00CB` | `sub_595DA6` (`MyPage`) | `u8 code`（**`2`=刪除成功**，後接 `u32 itemId`［傳入 `sub_606E15` 比對 `*(entry+0)`］, `u32 uid`［unused］；**`0`=`ErrorWhileDeletingItems`**；`1`=SSNMismatched；`3`=NexonPassMismatched） | 刪除背包道具回覆（對應 `C→S 274`） |

### `205`（`0x00CD`）

- **處理函式**：`sub_58A45C` + **`588A62`**
- **欄位（opcode 後）**：`u8 code`（**TW `IsNation(8)`** 走 `sub_588A62` 錯誤碼表；**非零成功極性：`code==1` 為成功**）：<br>· 成功（`code==1`）
  ：`u32 cnt, raw(8) serverNowOleDate, cnt × (u32 itemId, u32 qty, u32 days, u32 uid)`（`days==0` 視為永久 `100000` 日）<br>·
   TW `sub_588A62` 失敗碼：`2`=UsedCoupon、`3`=InvalidForAWhileCoupon、`4`=NotYetCoupon、`5`=ExpiredCoupon、`6/9/14`=WrongCouponNo、`7`=InvalidIDCoupon、`8/16`=CantUseCoupon、`17`=NotRegisteredUser、`18`=CouponNotUsed、**`19`=CantPresentExceed（+ `u16 maxCount`）**、`20`=CouponSNIsNotExist、`99`=ErrorCoupon（非TW `IsNation(8)==0` 才走 `58A45C` 內建 `case 9`）
- **說明**：**序號／酷碰券兌換回覆**（對應 `C→S 284`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `212` | `0x00D4` | `sub_59967C` (`MyPage`) | `u8 code`：`0`=`str nick, u32 itemId`［傳入 `sub_606E15` 比對 `*(entry+0)`］`, u32 uid (unused), u32 deltaPayout`（**第 4 欄為增量 Lucci，`cur + delta`！**）；`1`=失敗；`2`=功能關閉 | **道具回售換 Lucci 回覆**（對應 `C→S 286`） |
| `214` | `0x00D6` | `sub_58991E` | `u32 rewardKind`：`0`=無/略過；`1`=`u32 uid, u32 itemId, u32 param`（道具）；`2`=`u32 lucciWon, u32 unused`（加 Lucci 並顯示 `QMarkSysMsgGetLucci`） | **問號優惠券輪盤獎勵回覆**（對應 `C→S 288`） |
| `215` | `0x00D7` | inline | `u32 itemId` | 刷新單一商品顯示 |
| `238` | `0x00EE` | `sub_58599C` | `str targetName, u32 shopItemId, raw(8) time64` + `BuyResult` | 贈送禮物確認結果 |
| `255` | `0x00FF` | `sub_58739C` | `u8 ok`（**非零成功極性：`0`=`ErrorBuying` 無尾欄；`!=0`（送 `1`）為成功**）：`u32 consumedItemId`（`sub_6189CD→604ECE` 扣本地背包）, `str msg`, `SmartStream shopItem`（`sub_610661→60C3AB→60C05D` **單筆 21 欄 `ShopItem`**，非空清單！）, `4 × (u32 itemId, u32 qty)` | **轉蛋／抽獎開獎結果**（對應 `C→S 310`） |

### `257`（`0x0101`）

- **處理函式**：`sub_646DB8` → **`loc_6469F7`** *(IDA 未反編譯；PE x86 反組譯確認)*
- **欄位（opcode 後）**：**`u8 ok`**（**非空！** `0`=`ErrorBuying` 1B 無尾欄；`!=0`（送 `1`）為成功）：`u32 consumedItemId`（`0x646AE2`，傳入 `sub_6189CD`
   扣鎚子，null-safe）, `str rewardMsg`（`0x646AF0`）, `SmartStream shopItem`（`0x646B0D` → `sub_610661→60C3AB→60C05D` **單筆 21
   欄 `ShopItem`**）, `u32 totalCnt`（`0x646B24`，後接 `dec eax; jle` → 迴圈 `max(0, totalCnt-1)` 次）：`(u32 otherItemId, u32 otherQty)`
- **說明**：**驚喜蛋敲蛋開獎結果**（對應 **`C→S 315`**；舊版送 0B 會讀取越界 EOF！）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `258` | `0x0102` | `sub_646C3A` | `u32 cnt, cnt × (u32, u32, u32, str)`（`0` 時顯示 `ErrorBasketInfoEmpty`） | 驚喜蛋彩蛋籃子清單（對應 `C→S 317 / 318`） |
| `259` | `0x0103` | `sub_64436D` | `u32 cnt, cnt × (u32 itemId, u32 qty)`（`sub_644346` 設 `this[52]=1`） | **驚喜蛋獎池清單**（對應 **`C→S 316`** 開窗查詢！） |
| `289, 290` | `0x121,0x122` | `589C86` / `589F59` | 同 `CLobbyStage`（拍賣到期／售出通知） | — |
| `366` | `0x016E` | `sub_584719` | *(empty)* | 商場狀態重設 |
| `372` | `0x0174` | `sub_618B11` | `u8 flag` | 裝備／背包狀態旗標 |

---

## 2. MyPage / 他人資訊（`59A573`, `59407A`, `58FABA`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `220` | `0x00DC` | `sub_5935F6` → `4BA9D3` | `SlotAppearanceCompact`（見 `02` §6） | 自身衣櫃預覽 |
| `221` | `0x00DD` | `sub_58D3EB` | `SlotAppearanceCompact, u32 a, u32 b`（`charId` 經 `sanitizeTwV34CharId(..., false, 0)` 正規化為已載入角色） | 他人商場／衣櫃預覽（對應 `C→S 293`） |
| `222` | `0x00DE` | `sub_58DBB5` | `str introText` | 他人個人簽名／留言（對應 `C→S 292`） |
| `262` | `0x0106` | `sub_593DF2` (`L368099`) / `sub_4DB987` (`L195107`) → `617874` (`L473974`) | `u32 cnt, cnt × (u8 idx [<12], u32 val, str name)` | 商場分類／看板對照表更新（配置固定 `12` 格 `28B` 結構，同 `S→C 224` 尾段） |
| `353` | `0x0161` | `sub_596A60` | `u8 err`（`0`=`u32 itemId, u8 playerIdx`［`sub_606E15` 比對 `*(entry+0)` 從該角色背包移除道具並重送 `C→S 314`］；`24`=非成員, `25`=非會長, `27`=無效道具） | 使用**公會徽章**道具結果（對應 `C→S 377`） |
| `356` | `0x0164` | `sub_596D8D` | `u8 err`（`0`=`u32 itemId, u8 playerIdx`［`sub_606E15` 比對 `*(entry+0)` 移除道具、顯示 `GuildMemberLimitChanged` 並重送 `C→S 314`］；`24,25,27`=錯誤） | 使用**公會人數上限擴充**道具結果（對應 `C→S 383`） |

---

## 3. 公會系統（`HasFlag(30)` TW=啟用；`5BE9D6`, `5C28D0`, `5ACB65`, `5AF294`, `59A573`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `292` | `0x0124` | `sub_5AC6F9` | `u16 cnt, cnt × GuildBrief, u32 totalCount` | 瀏覽公會清單分頁（對應 `C→S 336`） |
| `293` | `0x0125` | `sub_5AC8D6` | `u16 cnt, cnt × GuildBrief`（`0`=`NoSearchResult`） | 搜尋公會結果（對應 `C→S 343`） |
| `294` | `0x0126` | `sub_5B735C` | `u32 total, u16 cnt, cnt × (u32 postId, str author, str titleOrBody, str date)` | 公會留言板／公告清單（對應 `C→S 337`） |
| `295` | `0x0127` | `sub_5BDDF3` | `u32 myGrade, u8 hasGuild`, *`[if !=0: u32 id, str name, str master, u8 joinMode, str intro, u32 memberCount (+3948), u16 minLevel (+3952), str notice, u32 pts, u8 f1, u16 guildTier (+4096, 1-based), u32 mark (+4060), u32 rank (+4064), u32 myGrade3 (+4068), str createdDate, u32 memberLimit (+4104)]`*（`myGrade3==3` 啟用會長管理介面；`"%d / %d"` = `memberCount / memberLimit`） | 公會完整資訊（對應 `C→S 335`） |
| `296` | `0x0128` | `5AEFAE` / `5C28D0` | `u8 ok`（**非零成功：`1`=成功、`0`=失敗**）, *`[if ok!=0: str guildName, u32 guildId]`* | **建立公會結果**（對應 `C→S 342`） |
| `297` | `0x0129` | `sub_5BB9A0` | `u16 cnt, cnt × GuildMember`（`0`=`NoSearchResult`） | 搜尋公會成員結果（對應 `C→S 344`） |
| `298` | `0x012A` | `59A573` / `4DFC86` | `u8 code`（`0`=`CannotJoinGuild`, `1`=`GuildJoinSuccess`＋`sub_4DC7EC(2)`, `2`=`GuildWaitRequest`＋`sub_4DC7EC(1)`, `3`=`CannotJoinOverflow`, `4`=`CannotJoinLevellimit`）, `u8 pIdx, str name`, *`[if code==1: u32 guildId, u32 mark]`* | **申請／核准入會結果**（對應 `C→S 340` 及 `C→S 339` 核准推播） |
| `299` | `0x012B` | `sub_5BC339` | `u32 ok`（**非零成功：`1`=`GuildQuitSuccess` 並清空 `guildId/mark/grade/state=0/name`、`0`=失敗**） | **退出／解散公會結果**（對應 `C→S 341`） |
| `300` | `0x012C` | `sub_5B1317` | `u8 ok`（**`1`=成功 `JobSuccess`/`GuildMasterChanged`**, `0`=失敗）, `u8 action`, `u8 extra` | 成員管理操作結果（對應 `C→S 339`） |
| `301` | `0x012D` | `sub_5BB834` | `u16 cnt, cnt × GuildMember` | 公會成員清單分頁（對應 `C→S 345`） |
| `302` | `0x012E` | `sub_5B591F` | `u16 cnt, cnt × GuildMember` | 公會管理成員分頁（對應 `C→S 346`） |
| `303` | `0x012F` | `sub_5B57E1` | `u16 cnt, cnt × (str name, u32 lv, str msg, str date)` | 待審核入會申請清單（對應 `C→S 347`） |
| `304` | `0x0130` | `sub_5AE71D` | `u8 exists`（**`0`=可用、`1`=`IsExistGuild` 已存在**） | 檢查公會名稱重複結果（對應 `C→S 349`） |
| `305` | `0x0131` | `sub_5BE8B7` | `u16 cnt, cnt × (u32 id, str title, str body, str date)`（上限 4 筆，寫入 `this+4187` `MP_BarGuildNotice`） | **公會公告列表**（對應 `C→S 348`） |
| `306` | `0x0132` | `5B78E7` / `5C0586` | `GuildDetail`（12 欄直接讀取，**無前置 `u8`**；見 `02` §12） | **公會詳細資料**（對應 `C→S 350`） |
| `309` | `0x0135` | `sub_5BC7C1` | `u8 action, u8 ok`（**非零成功：`1`=成功**；`action≤1` 重載 BBS、`2..4` 觸發 `C→S 348`） | **公會留言板／公告 CRUD 結果**（對應 `C→S 338`） |
| `310` | `0x0136` | `5C28D0` → `5BFE59` | `str guildName, str masterName, u32 guildId` | **待審入會公會摘要回覆**（對應 `C→S 353`） |
| `312` | `0x0138` | `sub_5BD11B` | `u8 ok`（**非零成功：`1`=`GuildInfoChangeSuccess`**）, *`[if ok!=0: u8 joinMode (+4100), u32 minLevel (+3952)]`* | **修改公會設定結果**（對應 `C→S 352`） |
| `313` | `0x0139` | `59A573` | `u8 ok`（**非零成功：`1`=`CancelGuildJoinWait` 並呼叫 `sub_4DC7EC(pIdx, 0)`**） | **取消待審入會申請結果**（對應 `C→S 355`） |
| `314` | `0x013A` | `5BE9D6` | `u32 pendingCount` | 待審核申請人數（對應 `C→S 356`） |
| `316` | `0x013C` | `5BE9D6` | *(empty)* | 被踢出公會通知（`UserBannedGuild`） |

---

## 4. 聊天室（`CChattingStage` `0x004D846F`）與交易室（`CExchangeStage` `0x005C80FF`）

### 4.1 `CChattingStage`（共用 `103/104/112/113/116/118/119/188/261` 同準備室）
- `105` (`4D6015`): `u8 slot, raw(3) state`
- `107` (`4D37FF`): `u8 readyPacked`
- `108` (`4D38AD`): `u8 slot, u8 team`
- `109` (`4D3975`): `u8 charPacked`
- `111` (`4D37C3`): `u16 bgOrMap`
- `117` (`4D39F9`): `u8 slot, u8 cat, u8 act, u8 f, u16 itemId`
- `123` (`4D533A`): `u8 slot, u16 cnt, cnt × (u32 category, u32 subSlot, u32 itemId)`（展示道具更新，對應
  `C→S 99`；`*(v4-1)=category, *v4=subSlot, v4[1]=itemId`；`itemId===0` 卸除時 `cat 10/12` 僅允許
  `subSlot 0..8`、`cat 19` 僅允許 `0..11`）
- `187` (`4D4679`): `u8 flag`

### 4.2 `CExchangeStage`（共用 `7, 20, 33, 103, 104, 116, 118`）
- `105` (`5C33FC`): `u8 slot, raw(3) state`
- `107` (`4DA5AB`): `u8 ready`
- `108` (`5C2E50`): `u8 slot, u8 team`
- `117` (`5C3072`): `u8 slot, u8 cat, u8 act, u8 f, u16 itemId`
- `128` (`5C80D9`): `u8 flag` + 同 `129`
- `129` (`5C6916`): **交易狀態機事件** `u8 code`：
  - `1`=ExUnlocked (`str`), `2`=PlzInvite, `3`=UnlockWait, `4`=ExConfirm (`str`), `5`=WaitToConfirm, `6`
    =ExCanceled (`str`), `7`=ExReset (`str`), `8`=ExPressed (`str`), `9`=WaitExchange, **`10`=交易完成（後接
    `2 × StockContainer`：slot 0 與 slot 1 收到之清單，觸發 `CExchangeSuccessDlg`）**, `11`=Leaved,
    `12`=Joined,
    `13`=ResetOnError, `14`=ExLucciTax (`str partnerName, u32 grossLucci, u32 taxLucci`; 私服於 `economy.exchangeTaxBps > 0` 時對每位受稅方送出，稅於同一結算 transaction 內銷毀), `15/16`=AlreadyHave, `17`
    =IllegalLucci, `18`=BagFull
- `130` (`5C2D9C`): `u8 side` (`0`/`1`), `StockContainer`（對方／自己上架之 Lucci 與道具清單）
- `131` (`5C3E04`): `CSlotAccessoryPacket`（角色外觀刷新）
- `132` (`5C4352`): `u8 ok`（`0`=`SSNMismatched`）

---

## 5. 玩家市集（`CUserMarketStage` `0x005E140A`，`HasFlag(23)` TW=啟用）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `100` | `0x0064` | `sub_5DEEF0` | `u16 result` | 離開市集確認 |
| `261` | `0x0105` | `sub_5DEC5A` → `577CA3` | `u8 err` | 連線結果 |
| `281` | `0x0119` | `sub_5DF121` | `u32 myLucci` | 更新持有 Lucci |
| `282` | `0x011A` | `sub_5DF105` | `u32 claimableLucci` | 更新可領取拍賣收益 |
| `283` | `0x011B` | `sub_5DD7C6` | `u8 mainCat, u8 subCat, u16 cnt, cnt × MarketItem` | **分類瀏覽清單**（對應 `C→S 328`） |
| `284` | `0x011C` | `sub_5E08D6` | `i16 result`（`0`=成功；負值走 `sub_5DFE6D`：`-10`=InvalidPrice, `-14`=InvalidItem, `-15`=NeedTicket）, `u32 itemId`（`sub_604DAE` + `sub_61C8CF`） | 上架道具結果（對應 `C→S 329`） |
| `285` | `0x011D` | `sub_5E0AFE` | `i16 result`（`0`=成功；`-21`=InvalidSellingItem）, `u32 itemId`（`sub_604DAE` + `sub_61C8CF`） | 下架道具結果（對應 `C→S 330`） |
| `286` | `0x011E` | `sub_5DE1D7` → `5DD92F` | `u16 cnt, cnt × MarketItem`（`0`=`UMItemNotFound`） | **關鍵字搜尋結果**（對應 `C→S 331`） |
| `287` | `0x011F` | `sub_5E0CBA` | `i16 result`（`0`=成功；`-32`=InsufficientLucci, `-33`=ExccedLucci）, `u32 newPlayerLucci, u32 remainMarketLucci`（`sub_58441F` 設錢包、`this+23657` 設剩餘收益！） | 提領收益結果（對應 `C→S 332`） |
| `288` | `0x0120` | `sub_5E0DBC` | `i16 result`（`0`=成功；`-41`=InvalidSeller, `-43`=NotEnoughLucci, `-45`=AlreadySoldOut, `-47`=AlreadyHaveItem, `-48`=FullItemBag）, `u32 itemId, u32 newBuyerLucci, raw(8) expireTime64` | 購買市集商品結果（對應 `C→S 333`） |
| `289` | `0x0121` | `sub_589C86` | `str nick, u32 cnt, cnt × u32 itemId`（清 `entry[+188]=0`，顯示 `UMItemExpired1`） | 市集上架到期推播（Shop / Market） |
| `290` | `0x0122` | `sub_589F59` | `str nick, u32 cnt, cnt × (u32 itemId, u32 price)`（移除背包道具並顯示 `UMItemSold1`） | 市集售出即時推播（Shop / Market） |
| `291` | `0x0123` | `sub_5DEC81` | `u32 cnt, cnt × u32 itemId`（對目錄執行 `sub_61CC71(id, 1)` 啟用 `+168` 可交易旗標並清 `*(cat+8)=0`；**切勿送 DB `listing.id`！**） | 市集可交易目錄動態覆寫清單 |
| `366` | `0x016E` | `sub_5DEFAD` | *(empty)* | 市集狀態重設 |

> **`MarketItem` 結構**：`u32 listingId, u32 itemId, str sellerName, u32 price, u16 remainHoursOrQty`。

---

## 6. 祕密花園廣場（`CSquareStage` `0x005F0B15`，`HasFlag(36)` TW=啟用）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `12, 20, 82, 83, 208, 261, 374` | — | 專屬覆寫 | `82`: 廣場 PK 開房回覆；`83`: PK 加入回覆（`0`=`u8, u16, u8, u8`）；其餘同共通／大廳 | 廣場共用封包 |
| `327` | `0x0147` | `sub_5EACED` | `str mapName, str themeName, u32 serverTickMs` | **廣場地圖資訊**（`Map/<mapName>` 如 `Square01`、`Theme/<themeName>` 如 `Square`，對應 `C→S 366`） |
| `328` | `0x0148` | `sub_5F08BF` → `5F08A0` | `u16 playerCnt, playerCnt × SquarePlayer` | **廣場初始全體玩家清單**（見下；本服精確計算序列化長度，僅送一包含自己的 328，溢出由後續 330 補齊） |
| `330` | `0x014A` | `sub_5F0878` | `SquarePlayer` | **新玩家進入廣場**（`UserSummary` 條件尾欄依接收者當前 channelType 序列化） |
| `331` | `0x014B` | `sub_5EAE0D` | `u16 slotIdx` | **玩家離開廣場** |
| `332` | `0x014C` | `sub_5E9763` | `u16 cnt, cnt × raw(8)`（2×`u32_LE`: `slot\|(x<<16)`, `y\|(dir<<16)`） | **批次移動同步**（對應 `C→S 372`） |
| `333` | `0x014D` | `sub_5E9803` | `u16 slot, u8 act, u16 itemId, u8 hasExtra, [if !=0: u8]` | 廣場表情動作（對應 `C→S 373`） |
| `334` | `0x014E` | `sub_5EB1A0` | `u16 slot, u8 state` | 廣場角色狀態變更（對應 `C→S 374`） |
| `335` | `0x014F` | `sub_5EAE9D` | `u16 slot, u8 charId, CSlotAccessoryPacket` | 廣場角色外觀刷新 |
| `336` | `0x0150` | `sub_5EDD00` | `u16 slot, str customTitle, u32 titleStyle` | 廣場角色稱號刷新 |
| `337` | `0x0151` | `sub_5EDDA1` | `u16 slot, u8 flag` | 廣場角色旗標刷新 |
| `338` | `0x0152` | `sub_5EDDCB` | `u16 slot, u32 guildId, str guildName` | 廣場角色公會刷新 |
| `339` | `0x0153` | `sub_5E8705` | `u16 cnt, cnt × (u16 objId [1..0xFFFE], u8 flag, [if flag==0: u32 bombId])` | 廣場水球引爆同步（`objId` 嚴格迴繞於 `1..0xFFFE`，避開 `sub_50DFBD` `-1`/`0xFFFF` 哨兵與 `0`） |
| `340` | `0x0154` | `sub_5E8DB5` | 同 S→C `140`（但開頭為 `u16 slot`，無 `u16 mapSeq`；`seqObjId` 嚴格 `1..0xFFFE` 且不與同時在場的廣場水球重複） | **廣場放置水球**（對應 `C→S 369`；`S→C 339` 引爆前保留 ID，碰到 u16／u32 迴繞時跳過仍被佔用的 ID） |
| `341` | `0x0155` | `sub_5E98A9` | `u16 slot, u8 tileY, u8 tileX, u8 itemObjId, u8 itemId (<116), [if type∈{97,99}: u8 coinMult, u8 bonusFlag, u32 bonusVal]` | **廣場撿取道具**（對應 `C→S 370`；`itemObjId` 無條件限 `< 250`、`itemId` 限 `< 116`；官方金幣／寶物 `37..47`、`50..54` 未附尾端 6 B 時補預設 `(1, 0, 0)` 防下溢） |
| `342` | `0x0156` | `sub_5F09D7` | `u8 flag, u32 key, u8 cnt (1..width, square01=49), cnt × (u8 itemId <116, u8 itemObjId <250, u8 tileY, u8 tileX)` | 廣場掉落道具生成（`cnt > sub_527F92(map)` 整包丟棄；`sub_60B0CE` 未檢 `itemObjId <= 249`） |
| `343` | `0x0157` | `sub_5E9DC0` → `sub_5F5A20` | `u16 cnt, cnt × (u32 id, u8 startX, u8 startY, u16 linkCnt, linkCnt×u8 dir, u8 state, [if state==2: u32 igniteTick])` | **骨牌（Domino）完整快照**（設 `*(CDominoManager+2)=1` 清除 `DominoNotInit`；`dir` 見 `347`） |
| `344, 345` | `0x158,0x159` | `5EB304` / `5EB4DE` | `u8 errCode`（`0`=ok, `1`=`DominoInvalid`, `3`=`DominoAlreadyIgnite`, `4`=`DominoFull`） | 骨牌起點（`344`）／延伸（`345`）錯誤 |
| `346` | `0x015A` | `sub_5E87C8` → `sub_5F6947` | `u32 dominoId, u8 startX, u8 startY` | **廣場新增骨牌起點**（對應 **`C→S 375`** `sub_5EBB42`） |
| `347` | `0x015B` | `sub_5E8B8B` → `sub_5F637F` | `u16 slot, u32 dominoId, u8 dir`（`dword_8C81BC`: `0=(-1,0)` 左, `1=(0,-1)` 上, `2=(+1,0)` 右, `3=(0,+1)` 下；禁止 `\|dir-prev\|==2`） | **廣場延伸骨牌**（對應 **`C→S 376`** `sub_5E632C`） |
| `348` | `0x015C` | `sub_5EF600` → `5F6317` | `u16 chainCnt, chainCnt × (u32 dominoId, u32 igniteTick, u16 winCnt, winCnt×u16 slot, u8 isEventComplete)` | 骨牌點燃連鎖（`state=2`, `tick=igniteTick`）／任務完成通知；水球原主已離開時 `winCnt=0`，不將重用槽位者當成得分者 |
| `349` | `0x015D` | `sub_5EDE68` | *`[IsNation(1) KR 專用]`* `u16 slot, str text` | KR 廣場訊息 |
| `350` | `0x015E` | `sub_5EF20B` | `u16 challengerSlot` | 收到 PK 對戰申請（`PlayWithYou`） |
| `351` | `0x015F` | `sub_5EEA6F` | `u16 targetSlot, u8 code` (`0`=同意, `1`=找不到對象, `2`=申請者無效, `3`=拒絕, `4`=設定拒收, `5`=對戰中, `6`=其他場景, `7`=已邀他人, `8`=等待回應) | PK 對戰申請結果 |
| `352` | `0x0160` | `sub_5EC6B5` | `u16 roomId, u32 roomKey` | PK 雙方自動轉入對戰房（觸發 `C→S 76`） |
| `354` | `0x0162` | `sub_5EB200` | *(empty)* | 要求回報廣場格子（觸發 `C→S 382`） |
| `355` | `0x0163` | `sub_5E8772` | `u8 state` | 廣場全域狀態 |
| `375, 376` | `0x177,0x178` | `5ECE69` / `5ECF54` | `u8 err`（非 0：`NoEmptySlot` / `CantFindEmptyRoom`） | 廣場開房／快速加入失敗 |
| `377` | `0x0179` | `sub_5E8838` | *(empty)* | 廣場小物件狀態重設 |
| `378` | `0x017A` | `sub_5E8855` | `u8 val` | 廣場副狀態更新 |
| `379` | `0x017B` | `sub_5E8D56` | `u8 a, u8 b` | 廣場互動狀態 |
| `380` | `0x017C` | `sub_5E88AB` | `u16 cnt, cnt × (u16 slot, u16 state)` | 廣場角色狀態批次同步 |

> 本服將玩家可見槽位保守限制為 `1..209`（客戶端配置 220 項、地圖 NPC 從 210 起）；同一 Square 連線的 1P/2P
> 共用一個槽位但按兩帳號計容量。多個 `isSquare`
> 頻道共享廣場，採其最小容量（最多 209）；未配置且頻道表未滿時加入上限 209 的隱含廣場項；若已有 1024
> 項則拒絕廣場進入。這是靜態分析所得的伺服器限制，尚未以原版 Windows
> 客戶端驗證。`328` 不可分成多包，因客戶端每包均初始化並發 `C→S 367`；超長舊資料藉 `330` 補齊，
> 但極端資料量對慢連線仍受 4 MiB 傳送佇列上限保護，可能斷線。CP950
> 字串超過 `0x7fff` bytes 時序列化為空字串。

### `SquarePlayer` 結構（`sub_5F08A0` → `sub_5EF80B`）
```text
u16                  slotIdx;
u32                  authKey;
UserSummary          user;            // sub_4C42FB
// [if HasFlag(13) — TW=啟用]
str                  customTitle;
u32                  titleStyle;
u8                   charId;
u8                   teamOrColor;
u16                  posX;
u16                  posY;
u8                   dir;
u16                  hasPetOrRide;
// [if hasPetOrRide != 0]
u32                  petOrRideId;
CSlotAccessoryPacket accessory;       // sub_43801F
// [if IsNation(1) KR — TW=停用]: u8 hasKrStr, [if !=0: str]
```
