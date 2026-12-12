# 04 — C→S TCP 封包完整規格（擴充系統 `258..394`）

本文件涵蓋 `CA.exe`（TW v34）所有 **Mode 2** 的 C→S TCP 擴充封包（`PKT_GAME`，編號 **`258..394`**，合計 **114 個 Opcode**
）
，涵蓋：購物商場、背包／裝備、禮物盒、轉蛋（Gachapon）、紙條（Memo）、好友／情侶、玩家市集（UserMarket）、
公會（Guild）、安全驗證、GM 指令與廣場（Square）。

> 加上 `03_CS_GENERAL_AND_GAME.md` 的 121 個 Opcode 紀錄（120 個活躍），**全客戶端 235 筆 C→S TCP Opcode 紀錄 100%
> 完整收錄**（**234 個活躍** + `CS 119` 未使用說明，見 `03`）。
> 通道標記同 `03`：`TCP`（預設，含 `sub_62F011`）、`TCP_BUF`、`PRI`（`sub_6612F4` 主連線）、`SQR`（`sub_6612E0` 廣場副連線）。

---

## 第一部：商場、背包、禮物、情侶、轉蛋與紙條（`258..326`，共 52 個 Opcode）

| Opcode | Hex | 呼叫點 | 欄位（opcode 之後） | 說明 |
|---|---|---|---|---|
| `258` | `0x0102` | `sub_6186BD` (`L474697`) | *(empty)* | 請求 `packagemap.ini` SmartStream（回 `S→C 66`） |
| `264` | `0x0108` | `sub_4EF2D0` | *(empty)* | 特定頻道（`79`）大廳事件（**`HasFlag(14)` TW=停用**） |
| `272` | `0x0110` | `sub_5844F1/586535/60CF9C` | `u8 type` (`0`=初次, `1`=重整) | 查詢點數／Lucci 餘額 |
| `273` | `0x0111` | `sub_6128FF` + `60E293` | `u32 shopItemId`, `u32 periodOrOpt`<br>＋條件尾隨欄位（見下註 1） | **購買商場商品**（TW 全品項走此包） |
| `274` | `0x0112` | `sub_602373` (`L453891`) | `u32 itemId` (`sub_6000F5` 讀 `*(entry+0)`), *`[if HasFlag(21): str confirmStr]`*（**TW=False，不送字串！**）, `u32 slotIdx`（`0`-based 背包索引；**TW 固定 8 B**） | 刪除／丟棄背包道具（回 `S→C 203`：`2`=成功） |
| `275` | `0x0113` | `sub_619D29` (`L477382`) | `u8 playerIdx`, `u16 count`, `count × (u32 giftId, u32 accepted)` | **禮物彈窗收拒回執**（`S→C 204` 彈出 `PresentReceiveWarning` / `CRetNoticeDlg`：`1`=接受、`0`=拒絕；切勿回 `S→C 267`） |
| `277` | `0x0115` | 6 處（`474790`, `5840BC/1E3/313`, `58BD9E`, `593DFD`） | `u8 saveMode` (`0`=一般, `1`=離商場, `2`=切換, `3`=離MyPage), `u8 playerIdx`, `u16 dirtyCnt`, `dirtyCnt × (u8 equipSlot [0xFF=卸除], u32 itemId)` (`sub_6047F4` 讀 `*(entry+84)` 與 `*(entry+0)`)<br>＋**當 `saveMode` 為 `1` 或 `3` 時尾附**：`u8 playerCnt`, `u8 isShop` (`1`/`0`) | **儲存角色穿戴／裝備變更**（僅送出 dirty 欄位） |
| `278` | `0x0116` | 4 處（`590677`, `6191B0`, `63E8AC/AD7`） | `u8 playerIdx`, `u8 macroSlot` (`7`=情侶), `u32 itemUid`, `str text` | 設定／清除快捷語音或稱號文字 |
| `279` | `0x0117` | `CShopTextDlg::sub_4A77DC` | `u8 playerIdx`, `u8 count`, `count × (u32 itemUid, str text)` | 批次更新商場文字型道具內容（最多 24 格） |
| `280` | `0x0118` | `sub_618615` | *(empty)* | 請求 `fxstock.ini` SmartStream（回 `S→C 65`） |
| `281` | `0x0119` | `sub_60CF5B` | *(empty)* | 請求點數儲值網址（回 `S→C 202` → `ShellExecuteA`） |
| `282` | `0x011A` | `sub_61875C` | *(empty)* | 請求 `stringtable.ini` SmartStream（回 `S→C 201`） |
| `283` | `0x011B` | `sub_57A0BB` (`flag=0`), `sub_612C03` (`flag=1`) | `u32 shopItemId`, `str targetName`, `str giftMsg`, *`[if KR(1)/VN(64) TW=停用: str pwd]`*, `u8 isFromBasket` (`0`/`1`) | **贈送禮物（Gift Item）** |
| `284` | `0x011C` | `sub_4AA48D` / `sub_4AEF28` | `str couponCode`, `str targetName`（自用為空字串 `""`） | 兌換序號／酷碰券（Coupon） |
| `285` | `0x011D` | `sub_50903B` (`50BE81` / `50BBA1` / `4FF6D0`) | *(empty)* | **請求重送 `fxdynmapinfo.ssd` 動態地圖清單**（本地檔缺失或雜湊不符時送出，回 **`S→C 206`** `sub_50BED9`；切勿回 `S→C 200(1)`！） |
| `286` | `0x011E` | `sub_610886` (`L468604`) | `u32 itemId` (`*(itemInfo+8)`), `u32 itemUid` | **道具回售換半價 Lucci**（`itemId` 在前、`itemUid` 在後；回覆 `S→C 212`；Phase 37：未收錄道具 fallback 可由 `economy.uncatalogedSellLucci` / `BNB_UNCATALOGED_SELL_LUCCI` 設定，預設 `100`、`0` 拒絕） |
| `287` | `0x011F` | `sub_4DF000` (3 sites) | `u8 playerIdx`, `str field1`, `str field2` | 使用改名／密碼／特殊功能券（Phase 36：支援 2 字串 `sub_4DF000` 原生格式、1 字串格式及舊版 `u32 itemUid, str newName`） |
| `288` | `0x0120` | `sub_63AFFB` (`L507070`) | *(empty)* | **問號優惠券輪盤停止（`Shop/S_BtStopAni`）**（回覆 `S→C 214`） |
| `289` | `0x0121` | `sub_639D3A` (`L506245`) | `u32 couponUid` | **刪除折扣優惠券（`"DeleteDC"`）**（伺服器相容領取同 PK 未領禮物；Phase 37：支援 2P 同連線領取且禁止跨連線） |
| `291` | `0x0123` | `sub_585EFA` | `u32 playerIdx`, `u32 count`, `count × (u32 itemId, u32 field59, u32 field74)` | GM / 商場 FxItem 屬性更新（後接 C→S `364 "/sc" "UpdateFxItem"`；單 `u32` 舊格式拒絕禮物 Phase 37 支援 2P 同連線） |
| `292` | `0x0124` | `sub_598DF5` | `str targetName` | 查詢對方 MyInfo 留言／戰績 |
| `293` | `0x0125` | `sub_58D1EB` | `str targetName` | 查詢對方商場／衣櫃預覽 |
| `295` | `0x0127` | `sub_598BB3` | `u8 playerIdx`, `str text` | 更新個人簽名／心情小語 |
| `296` | `0x0128` | `sub_58D1EB` (`L357921`) | `str targetName` | 查詢對方自我介紹（回 `S→C 222` `sub_58DBB5`） |
| `297` | `0x0129` | `sub_4E2C22` | *(empty)* | 大廳初始化／請求活動狀態（勿回 `S→C 224`） |
| `298` | `0x012A` | `sub_58454F` | `u8 playerIdx` | 商場切換 1P / 2P 角色（同步 `S→C 224`） |
| `299` | `0x012B` | `sub_4C487E` (`L175127`) | *(empty)* | **請求大廳前 3 名排行/頒獎台**（回 `S→C 240` `sub_4C5168`，最多 3 筆） |
| `300` | `0x012C` | `sub_499935` | `str senderName`, `str receiverName`, `str memoText` | **發送紙條（Memo）**（Phase 36：僅限比對同連線 `session.players`，支援 2P 且阻擋跨連線冒名） |
| `301` | `0x012D` | `sub_497D38` (`0`), `sub_66D3F8` (`1`) | `str userName`, `u8 isAutoCheck` (`0`=開窗查清單, `1`=背景查未讀) | 請求紙條清單／未讀數（2P 依 `userName` 隔離） |
| `302` | `0x012E` | `sub_498569` | `str userName`, `u32 memoId` | 刪除單筆紙條（2P 依 `userName` 隔離） |
| `303` | `0x012F` | `sub_497DA0` | `str userName` | 刪除全部紙條／關閉紙條箱（Phase 36：改讀 `userName`，避免 2P 誤刪 1P 紙條箱） |
| `304` | `0x0130` | `sub_4EF2D0` | *(empty)* | 進入大廳請求個人/活動狀態（**`IsNation(1)` KR 專用**，TW 不送出；空 payload） |
| `305` | `0x0131` | `sub_4DE3F0` (`L197557`) | *(empty)* | 由非商場介面開啟 MyPage 時同步商場目錄雜湊（回 `S→C 224` `sub_598B49 -> sub_595CD2`） |
| `306` | `0x0132` | `4DCD28/587D68/5A3A11` | `u8 0` | 請求情侶／MyInfo 道具同步（`HasFlag(1)` TW=啟用） |
| `307` | `0x0133` | `sub_63DCD3` | `u8 playerIdx`, `str targetName`, `str message` | **情侶求婚（Couple Propose）** |
| `308` | `0x0134` | `sub_63DA1C` | `u8 playerIdx`, `u8 accept` | 回覆情侶求婚 |
| `309` | `0x0135` | `sub_63E8AC` | `u8 playerIdx` | 解除情侶關係（分手） |
| `310` | `0x0136` | `CGachaponDlg::sub_647DC8` | `u32 gachaItemId` | **抽轉蛋（Gachapon Spin）** |
| `311` | `0x0137` | `CBasketDlg::643199` (`L514161`) / `CGachaponDlg::6471C1` (`L517549`) | *(empty)* | 關閉驚喜蛋／轉蛋視窗單向通知（送出後立即呼叫 `vtable[+152]` 關閉，無需回包） |
| `312` | `0x0138` | `sub_6128FF` + `60E9D4` | `str nexonPass`, `u32 shopItemId`, `u32 periodOrOpt` ＋同 `273` 尾隨 | KR 專用密碼確認購（**`IsNation(1)` TW=停用**） |
| `313` | `0x0139` | `sub_612C03` (`L471701`) | `u8 playerIdx` | 使用 `category==35` 特殊功能道具後之單向通知（已先更新本地旗標，無需回包） |
| `314` | `0x013A` | `4C48B5` (`L175140`, 設 `CUserMap[2572]=1`) | *(empty)* | **請求自身 1P/2P 大廳名片刷新**（回 **`S→C 256`** `sub_4C51BC` 清除 `CUserMap[2572]=0`） |
| `315` | `0x013B` | `sub_646201` (`L516785`) | `u8 playerIdx`, `u32 basketId (f8)`, `u32 hammerItemId (f4)`, `u32 groupId (f0)`, `u32 eggSlot` (`5 - remain`) | **驚喜蛋敲蛋（`CBasketDlg`, `"BasketDlgBreakingEgg"`）**（回 **`S→C 257`** `loc_6469F7`！） |
| `316` | `0x013C` | `CBasketDlg::sub_6451E1` (`L516127`) | *(empty)* | **開啟驚喜蛋視窗：請求獎池清單**（緊接送 `317`；回 **`S→C 259`** `sub_64436D`，設 `this[52]=1` 已載入旗標） |
| `317` | `0x013D` | `CBasketDlg::sub_6451E1` (`L516130`) | `u8 playerIdx` | **開啟驚喜蛋視窗：請求彩蛋籃子清單**（回 **`S→C 258`** `sub_646C3A`） |
| `318` | `0x013E` | `sub_643138` (`L514150`) | `u32 itemId`, `u8 playerIdx` | **驚喜蛋籃子重洗／開局登記**（`BasketDlgThrowAwayEggs` `L516688` 與首敲前 `L516784` 呼叫；回 `S→C 258`） |
| `319` | `0x013F` | `sub_577A6C`（動態 `v10=319`） | `u8 subParam` | 請求進入商場伺服器位址（Shop/Market） |
| `320` | `0x0140` | `sub_57780C` (`L339787`, 呼叫點 `CMyPageDialog` 分頁 `9` `CGameCardWnd` `L364034`) | `u8 playerIdx` | 未連上商場（`!sub_593B0D()`）時切換 MyPage 分頁 9 觸發；回 `S→C 261(u8 1)`（若在房間內切勿覆寫 `stage`） |
| `321` | `0x0141` | `sub_577B7D` | *(empty)* | 進入市集（`destType == 2`）後緊接送出之初始化請求 |
| `324` | `0x0144` | `CUserMarketStage::sub_5DEE00` | `u8 playerCnt`, `u8 playerIdx` | 離開玩家市集 |
| `325` | `0x0145` | `CChatStage::sub_4D27EA` (`L187036`) | `str selfName`, `str inputText` | GM 特權指令（需 `sub_676ED8(2)`） |
| `326` | `0x0146` | `CChatStage::sub_4DE6C3` | `u8 playerIdx`, `u8 itemDataVer` | 請求進入玩家市集（回 **`S→C 280`** `sub_4DE88D`，切入 stage 19；**非** `S→C 261`！） |

> **註 1（C→S `273` 條件尾隨欄位，依商品 `category = sub_43699F(item + 20)`）**：
> - `category == 36`（自訂稱號券，`sub_60F1C5`）：`str customTitle`
> - `category == 38`（特殊 ID 道具）：`u32 extraId`（`*(this + 55)`）
> - `category == 39` 且 `sub_438F32(info + 56) == 0`（公會徽章編輯券，`sub_60FFF4`）：`u32 guildMarkCode`
> - 其餘品項：無尾隨欄位。

---

## 第二部：玩家市集（UserMarket，`327..333`，共 7 個 Opcode）

| Opcode | Hex | 呼叫點 | 欄位（opcode 之後） | 說明 |
|---|---|---|---|---|
| `327` | `0x0147` | `sub_5DECBD` | `u8 playerIdx` | 進入市集／請求我的拍賣資料 |
| `328` | `0x0148` | `sub_5DD664` | `u8 mainCat`, `u8 subCat`, `u16 page`, `u8 sortType` | 依分類瀏覽市集商品清單 |
| `329` | `0x0149` | `sub_5E2669` | `u32 itemId`, `u32 price` | 上架販售道具（回 `S→C 284`：`u16 res, u32 itemId`） |
| `330` | `0x014A` | `sub_5DB948` | `u32 listingId` | 下架／取消上架（回 `S→C 285`：`u16 res, u32 itemId`；Phase 37：支援 2P 取消自己同連線之掛單） |
| `331` | `0x014B` | `sub_5DBA7A` | `str keyword`, `u16 page`, `u8 sortType` | 關鍵字搜尋市集商品 |
| `332` | `0x014C` | `sub_5DF3EA` (`L422964`) | `u8 playerIdx`, `u32 withdrawAmount`（`j__atol` 輸入框提領金額，非 `listingId`！） | 提領市集收益 Lucci（回 `S→C 287`：`u16 res, u32 newPlayerLucci, u32 remainMarketLucci`） |
| `333` | `0x014D` | `sub_5E491F` | `u32 listingId` | 購買市集商品 |

---

## 第三部：公會系統（Guild，`335..357`，共 22 個 Opcode；無 `351`）

| Opcode | Hex | 呼叫點 | 欄位（opcode 之後） | 說明 |
|---|---|---|---|---|
| `335` | `0x014F` | `5B1317`, `5BCCD0` | `u8 playerIdx`, `u32 guildId` | 請求公會基本資訊（Phase 36：依 `playerIdx` 查詢 1P/2P 最新 DB `myGrade`） |
| `336` | `0x0150` | `5AA269`, `5AA8F7`（動態 `v24=336`） | `str userName`, `u32 pageOrId`, `u8 tab`, `u8 flag` | 瀏覽／查詢公會清單（`CFindGuildDlg`） |
| `337` | `0x0151` | `sub_5B5B42` | `u32 guildId`, `u16 page` | 請求公會留言板／公告清單 |

### `338`（`0x0152`）

- **呼叫點**：`5B62E8`, `5B64EA`, `5B8C89`, `5B8E87`
- **欄位（opcode 之後）**：`u8 action`, `u32 guildId`
   ＋依 `action`：<br>`0`=`str text`（發文）<br>`1`=`u32 postId`（刪文）<br>`2`=`str title, str body`（新增公告）<br>`3`=`u32 postId`（刪公告）<br>`4`=`u32 postId, str title, str body`（編輯公告）

- **說明**：公會留言板／公告操作（回覆 **`S→C 309`**；`action≤1` 重載留言板、`2..4` 觸發 `C→S 348` 重載公告）<br>（伺服器截斷：留言 **72**／公告標題 **40**／公告內文 **200** CP950
   字——TW v34 客戶端欄位寬度，2026-12-12 二進位覆核：`CGuildBBSWnd` `a2[61]`=72／`CGuildNoticeDlg` 標題 `a2[61]`=40／內文 `CCtrlMultiEdit` `a2[62]`=200）

| Opcode | Hex | 呼叫點 | 欄位（opcode 之後） | 說明 |
|---|---|---|---|---|
| `339` | `0x0153` | `5B24D4/5B5`, `5B4334` | `u8 action`, `u32 guildId` ＋依 `action`：<br>`0`=`u16 cnt, cnt × str name`（核准入會）<br>`1`=`u16 cnt, cnt × str name`（拒絕入會）<br>`2`=`str name, u16 grade`（變更職位，`dword_8C59D8`：`3`=會長轉讓、`2`=副會長、`1`=幹部、`0`=成員）<br>`3`=`str name`（踢出成員） | 公會成員管理（回覆 **`S→C 300`**；核准推播 `S→C 298(1)`、踢出推播 `S→C 316`） |
| `340` | `0x0154` | `5B882F`, `5C24AA` | `str userName`, `u32 guildId` | **申請加入公會**（`ConfirmGuildJoin` / `AlreadyRequestGuild`；回覆 **`S→C 298`**） |
| `341` | `0x0155` | `sub_5BA0E0` | `str userName`, `u32 guildId` | **退出／解散公會**（`ConfirmQuit` / `GuildMasterCannotQuit`；回覆 **`S→C 299`**） |
| `342` | `0x0156` | `sub_5ADB8B` | `str userName`, `str guildName`, `str intro`, `str notice`, `str tag`, `u32 opt` | **建立公會** |
| `343` | `0x0157` | `5AA412` (`str user, str kw`), `5BC5BF` (`str kw`) | 變體 A：`str userName, str keyword`<br>變體 B：`str keyword`（長度 ≥ 4） | 搜尋公會（名稱） |
| `344` | `0x0158` | `sub_5B9FCE` | `u32 guildId`, `str keyword`（長度 ≥ 4） | 搜尋公會成員 |
| `345` | `0x0159` | `5B1317`, `5B9DD6`, `5BA3B7` | `u32 guildId`, `u32 page`, `u32 pageSize` (固定 `10`) | 請求公會成員清單 |
| `346` | `0x015A` | `5AF6C2`, `5B1317`, `5B2699` | `u32 guildId`, `u32 page`, `u32 pageSize` (固定 `12`) | 請求公會管理成員分頁 |
| `347` | `0x015B` | `5B0E34`, `5B1317`, `5B1FCB` | `str userName`, `u32 guildId`, `u32 page` | 請求待審核入會申請清單 |
| `348` | `0x015C` | `5BC7C1`, `5BCA52` | `str userName`, `u32 guildId` | **請求公會公告列表**（`MyInfo/MP_BarGuildNotice`；回覆 **`S→C 305`**） |
| `349` | `0x015D` | `sub_5ACDC9` | `str userName`, `str guildName` | 檢查公會名稱是否重複 |
| `350` | `0x015E` | `5B7637`, `5C1AE2`, `5C28D0` | `str userName`, `u32 guildId` | **請求公會詳細資料卡**（回覆 **`S→C 306`**） |
| `352` | `0x0160` | `sub_5B0968` | `u32 guildId`, `u8 joinMode`, `str intro`, `u32 minLevel`, `str notice` | 修改公會設定與簡介（`ConfirmChangeGuildInfo`；回覆 **`S→C 312`**） |
| `353` | `0x0161` | `sub_5C1AE2` | `str userName`, `str waitTarget` | **查詢待審入會公會摘要**（`guildState==1` `MPGuildWaitMessage`；回覆 **`S→C 310`**） |
| `354` | `0x0162` | `sub_5C173B` | `str inviterName`, `str targetName`, `u32 guildId`, `u32 guildMark` | **邀請玩家加入公會**（`ConfirmInviteToGuild`；向對方推播 **`S→C 311`**，廣場拒絕回 **`S→C 315`**） |
| `355` | `0x0163` | `sub_5BFED0` | `str userName` | **取消待審入會申請**（`WannaCancelGuildJoinWait`；回覆 **`S→C 313`**） |
| `356` | `0x0164` | `5B1317`, `5B1FCB` | `u32 guildId` | 請求待審人數統計（緊接送 `347`） |
| `357` | `0x0165` | `sub_4E0571` (`site 1` 走 `PRI`) | `u8 reason` (`1`=拒絕, `2`=在廣場自動拒, `3`=設定拒收), `str targetName`, `str inviterName` | 拒絕公會邀請（接受時改開 `CGuildInfoDlg` 走 `C→S 340`；Phase 36：回覆 `S→C 315` 使用 `pendingGuildInvite` 記錄之受邀者暱稱，支援 2P） |

---

## 第四部：安全、GM 指令、廣場（Square）與雜項（`358..394`，共 33 個 Opcode）

> 缺號：`360`, `361`, `362`, `381`。

| Opcode | Hex | 通道 | 呼叫點 | 欄位（opcode 之後） | 說明 |
|---|---|---|---|---|---|
| `358` | `0x0166` | `PRI` | `sub_4DBF28` | `u32 tickOrChecksum` (`sub_4DA9B9`) | 主連線心跳／狀態回報 |
| `359` | `0x0167` | `PRI` | `sub_4DC9E8` | `u32 value` (`dword_8D8EB8`) | 主連線安全／防外掛摘要 |
| `363` | `0x016B` | `PRI` | `CStage::sub_4E1393` | `u32 len`, `raw(len)` | 回應 S→C `322`（GameGuard 反作弊二進位驗證資料，僅記錄線路欄位） |
| `364` | `0x016C` | `TCP` | `488713`, `4D2F23`, `585EFA` | `str cmd`（如 `"/kickoff"`, `"/sc"`）, `str args` | 斜線指令／GM 指令 |
| `365` | `0x016D` | `TCP` | `sub_4DB48D` | *(empty)* | 登入後查詢天梯限制（**`HasFlag(25)` TW=停用**） |
| `366` | `0x016E` | `TCP` | `CSquareStage::sub_5EE8B4` | *(empty)* | 進入廣場完成／請求初始同步 |
| `367` | `0x016F` | `TCP` | `sub_5F08BF` | *(empty)* | 廣場地圖載入完成（伺服器回送冪等 **`S→C 343`** 骨牌快照以清除 `DominoNotInit`） |
| `368` | `0x0170` | `TCP` | `5E9BA6` (4 sites), `62F4B5` | *(empty)* | 離開廣場 |
| `369` | `0x0171` | `TCP_BUF` | `CSquareMsgCache::sub_5E8199` | `u16 slotIdx`, `u32 bombClientId`, `u8 tileY`, `u8 tileX`, `u8 bombStyle`, `u8 flagsAndPower` (`power \| 0x80? \| 0x40?`) | **廣場放置水球**；stock sender 不送拋球尾段。伺服器保留既有 `0x20` extension，但必須完整帶 `u8 dstY,dstX,dir` 且 `dir` 為 `0..3`，否則整包拒絕，不建立 timer／ID（Phase 167、174） |
| `370` | `0x0172` | `TCP_BUF` | `CSquareMsgCache::sub_5E825D` | `u16 slotIdx`, `u8 tileY`, `u8 tileX`, `u8 itemObjId`, `u8 itemId` | **廣場撿取道具**（伺服器常駐限制 `itemObjId < 250`、`itemId < 116`） |
| `371` | `0x0173` | `TCP` | `CGOSquareBomber::sub_5E6595` | `u8 slotIdx`, `str text` | 廣場角色頭頂泡泡語句 |
| `372` | `0x0174` | `TCP` | `CSquareMsgCache::sub_5E80FB` | `raw(8)`（2×`u32_LE`：`slot \| (x<<16)`, `y \| (dir<<16)`） | **廣場角色移動同步** |
| `373` | `0x0175` | `TCP` | `5EA44F`, `5EA5F6` | `u16 slotIdx`, `u8 actionId`, `u16 itemId` | 廣場播放表情動作 |
| `374` | `0x0176` | `TCP` | `sub_5E9547` | `u16 slotIdx`, `u8 state` | 廣場角色狀態變更 |
| `375` | `0x0177` | `TCP` | `sub_5EBB42` (`L433216`) | `u16 slotIdx`, `u8 tileX`, `u8 tileY` | **廣場放置骨牌**（檢查 `sub_5F5E73` / `DominoNotInit` / `DominoDisablePos`；回 **`S→C 346`** `sub_5E87C8`；不足 4 bytes 靜默丟棄） |
| `376` | `0x0178` | `TCP` | `CGOSquareBomber::sub_5E632C` (`L428445`) | `u16 slotIdx`, `u32 dominoId`, `u8 tileX`, `u8 tileY` | **廣場延伸骨牌**（依 `dword_8C81BC` 轉換 `(dx,dy)→dir∈0..3`；回 **`S→C 347`** `sub_5E8B8B`，非法／反轉／已點燃／滿格回 `S→C 345`；不足 8 bytes 靜默丟棄） |
| `377` | `0x0179` | `TCP` | `60278F`, `602B74` + `60FFF4` (`L454071`) | `u32 itemId`, `u32 guildMarkCode` | 背包使用**公會徽章**道具（`type == 0`，回覆 `S→C 353`；Phase 37：支援 2P 會長並回傳實際 `playerIdx` `0\|1`） |
| `378` | `0x017A` | `TCP` | `sub_5EE11E` | `u16 targetSlot` | 廣場互動（**`IsNation(1)` KR 專用**，TW 僅送出？註：`if (IsNation(1))` 才送） |
| `379` | `0x017B` | `TCP` | `sub_5EBA2C` | `u16 mySlot`, `u16 targetSlot` | 廣場向玩家發起互動／小遊戲 |
| `380` | `0x017C` | `TCP` | `sub_5EF20B` | `u16 mySlot`, `u16 targetSlot`, `u8 code` (`0`=同意, `2`=申請者無效, `3`=拒絕, `4`=自動拒絕) | 廣場回覆玩家 PK 申請 |
| `382` | `0x017E` | `TCP` | `sub_5EB200` | `u8 mapW`, `u8 mapH`, `u16 count`, `count × (u8 y, u8 x)` | 廣場地圖可走／物品格子回報 |
| `383` | `0x017F` | `TCP` | `60278F` (`L454064`) | `u32 itemId` | 背包使用**公會人數上限擴充**道具（`type == 2`，回覆 `S→C 356`；Phase 37：支援 2P 會長並回傳實際 `playerIdx` `0\|1`） |
| `384` | `0x0180` | `TCP` | `436D08` (`0`), `436E77` (`1`), `436FC9` (`2`) | `u8 type`, `u32 param`, `u32 chunkCnt`, `chunkCnt × str pipeSeparated`（`type 0/1` 每 30 個整數切段；`type 2` 每 3 個字串切段，以 `"\|"` 分隔） | 客戶端行為／系統遙測批次上報 |
| `385` | `0x0181` | `TCP` | `sub_5CF2CD`（`CLoginStageChina`） | `3 × u8`（各 `0..99`） | 密保卡（E-Card）3 組座標驗證（CN） |
| `386` | `0x0182` | `TCP` | `sub_5CF44A`（`CLoginStageChina`） | 2 輪（1P/2P）：`u8 hasCard`；若 `1` 接 `3 × u8`（`0..99`） | 雙人密保卡驗證（CN） |
| `387` | `0x0183` | `TCP` | `sub_5D0728`（`CLoginStageChina`） | 2 輪（1P/2P）：`u8 hasKey`；若 `1` 接 `str keyStr` | E-Key 動態密碼驗證（CN，僅記錄線路欄位） |
| `388` | `0x0184` | `TCP` | `CLobbyStage::sub_4E4E45` | *(empty)* | 大廳請求進入廣場 |
| `389` | `0x0185` | `TCP` | `sub_630792` | `u32 guildId` | 從廣場切換回大廳通知 |
| `390` | `0x0186` | `PRI` | `sub_5ED03F`（動態 `v13=390`） | `u8 roomMode` | 在廣場請求建立對戰房 |
| `391` | `0x0187` | `PRI` | `sub_5E9A2E` | `u8 preferredMode` | 在廣場請求快速加入對戰房 |
| `392` | `0x0188` | `SQR` | `sub_5FA01B` | `u16 slotIdx`, `u8 state` | 廣場副連線角色動作／狀態同步 |
| `393` | `0x0189` | `TCP` | `sub_499D7D`（動態 `v65=393`） | `str userName`, `u32 memoId` | 標記單筆紙條為已讀 |
| `394` | `0x018A` | `TCP` | `473B9D` (`0xFFFF`), `482D39` (`id`) | `u16 id`（`0xFFFF`=取消/關閉） | 選擇／關閉特定 UI 項目或稱號／活動 |
