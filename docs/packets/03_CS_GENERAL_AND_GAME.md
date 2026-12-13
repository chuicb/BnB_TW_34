# 03 — C→S TCP 封包完整規格（一般系統 `0..47` 與核心遊戲 `64..159`）

本文件涵蓋 `CA.exe`（TW v34）所有 **Mode 2** 的 C→S TCP 封包中，編號 **`0..47`**（`PKT_GEN`，31 個）與 **`64..159`**
（
`PKT_GAME`，90 個紀錄：89 個活躍 + `CS 119` 未使用說明），合計 **121 個 Opcode 紀錄**（120 個活躍）。其餘 114
個擴充 Opcode（
`258..394`）見 `04_CS_EXTENDED.md`。

> **共通前綴**：每包明文 payload `P` 開頭皆為 2 bytes `u16 opcode`（經 `^ 0xA569` Big-Endian 寫入），
> 以下欄位表僅列出 opcode **之後**的欄位。
> **發送通道標記**：
> - `TCP`：`SEND_TCP`（`sub_5FDCA3`，當前活動 Socket `+80` 立即 flush）
> - `TCP_BUF`：`SEND_TCP_EX`（`sub_5FDCB5`，當前活動 Socket `+64` 排入緩衝）
> - `TCP_200ms`：`sub_661042`（當前活動 Socket，200 ms 節流 `dword_965C7C`）
> - `PRI`：`sub_6612F4`（強制走主連線 `*(facade+13)`；`PRI_200ms` = `sub_66107F`）
> - `SQR`：`sub_6612E0`（強制走副連線／廣場 `*(facade+14)`）
> - 未加註則為 `TCP`。

---

## 第一部：一般系統封包（`0..47`，共 31 個 Opcode）

### `0` (`0x0000`) — 客戶端資源版本同步請求
- **呼叫點**：`sub_626F1D` (`L488104`)，收到 S→C `Connect` 後送出
- **欄位**：
  - `u32` `dynImgVer`（`*(dword_8D2A28 + 8)` → 對應 S→C `192` `sub_4BBE30` `fxdynimginfo.ssd`）
  - `u32` `csysstrVer`（`*(dword_8D1928 + 88)` → 對應 S→C `2` `sub_65814A` `csysstr.ssd`）
  - *`[if HasFlag(37), TW=停用]`* `u32` `verFlag37`（`*(dword_8D89F4 + 88)` → 對應 S→C `67`）
  - `u32` `multisvrVer`（`*(dword_8D5E64 + 108)` → 對應 S→C `1` `sub_660D5A` `multisvr.ssd`）
  - `u32` `filterVer`（`sub_64E8AB(dword_921774)` → 對應 S→C `51` `sub_64F1EA` `filterstr.ssd`）
  - *`[if IsNation(4), TW=停用]`* `u32` `cnFilterVer`（`*(dword_8D5E64 + 112)`）
- **TW v34 總長**：`2 + 16 = 18` bytes（4 × `u32`）。伺服器依序回傳 S→C `192, 2, [67 if flag37], 1, 51`。

### `2` (`0x0002`) — 帳號密碼登入請求（Login Auth）
- **呼叫點**：`sub_661B90` (`L541788`，`CSendPacketBase` 直接建構)
- **支援 1P / 2P 同時登入**（`playerCount` 為 `1` 或 `2`）
- **欄位**：
  - `u8` `playerCount`（`1` 或 `2`）
  - 迴圈 `playerCount` 次：
    - *`[if IsNation(2) JP, TW=停用]`* `u32 tokenLen`, `raw(tokenLen)`
    - *`[else, TW=啟用]`*：
      - `encStr(0x11223344)` `userId`（帳號，key=`287454020`）
      - `encStr(0x44332211)` `password`（密碼，key=`1144201745`；若 `a4 != 0` 傳
        `"Invalid User Id and Password!"`）
      - *`[if IsNation(4) CN, TW=停用]`* `str secondPwd("%06d")`, `u8 cnFlag`
  - `raw(16)` `clientHashOrMac`（16 bytes 裝置／驗證雜湊）
  - `u32` `loginParam`（`a3`）
  - `u32` `localIpv4`（`gethostbyname(hostname)->h_addr_list[0]`）

### `3` (`0x0003`) — 檢查帳號／暱稱重複
- **變體 A**（`sub_4B1A3F`, `L158981`，角色／2P 建立）：`str name`, `u8 slotIdx`
- **變體 B**（`sub_4B334B`, `L160121`，註冊畫面）：`str name`

### `4` (`0x0004`) — 建立角色／註冊帳號
- **變體 A**（`sub_4B1CAE`, `L159101`/`L159158`，角色建立）：
  - **TW / 一般**：`u8 mode` (`0`/`1`/`2`), `str nick1`, `u8 gender1`, *`[if mode==2: str nick2, u8 gender2]`*
  - *`[if IsNation(4) CN, TW=停用]`* 且雙人：`u8 2`, `str nick1`, `str id1`, `u8 gender1`, `str nick2`,
    `str id2`, `u8 gender2`（單人同理）
- **變體 B**（`sub_4B35B1`, `L160251`，帳號註冊）：
  - `str id`, `str pwd`, `str field3`, `str field4`, `str field5`, `u8 gender`（`*(this+159) != 4`）

### `5` (`0x0005`) — 請求選擇頻道／伺服器連線資訊
- **呼叫點**：`sub_4C1124` (`L172184`)
- **欄位**：
  - `u8` `selectionGroup`（`sub_65D027`；將值 `18` 視為 `10`，即 `sub_4C1124` 送出的是 **remapped** group，正常可進入頻道為 `10`）
  - `u32` `groupOrdinal`（`sub_65D0AB`：同 group 前面項目數，從 `0` 起；**不是**伺服器內部 `ChannelDef.id`。`sub_65D0AB` 內部以 `u16` 計數，`sub_720A80` 以 `u32` 寫出）
  - *`[if HasFlag(5), TW=停用]`* `u16` `pcBangOrSubId`
  - 觸發條件：所選頻道與目前選擇（`dword_8D2760+12/16/20`）不同時才送出；相同選擇改送 `CSendPacket 368`（或視窗關閉分支送出 368）。

### `6` (`0x0006`) — 會話轉移驗證（切換頻道／商場／廣場／市集 Token Auth）
4 處呼叫點依目標伺服器類型有 3 種欄位變體：
- **變體 A — 標準重連／頻道驗證**（`sub_4E75E8` `L205663`, `sub_6617D9` `L541585`）：
  - `u8 count`, `count × (str userId, u32 authKey)`
- **變體 B — 帶目標旗標驗證**（`sub_6619F7` `L541691`）：
  - `u8 count`, `count × (str userId, u32 authKey)`, `u8 subType`
- **變體 C — 頻道／主服切換驗證（含公會／附加參數）**（`sub_66189D` `L541631`）：
  - `u8 count`, `count × (str userId, u32 authKey, u32 guildId)`
  - `u8 flag`（`*(facade+8)`，送出後清 0）
  - `u32 paramA`, `u32 paramB`
  - *`[if HasFlag(50), TW=停用]`* `u8 extCount`, `extCount × (str name, u32 val)`

### `7` (`0x0007`) — 上傳客戶端錯誤／Crash 日誌字串
- **呼叫點**：`sub_62D843` (`L494271`), `sub_6589AD` (`L533856`)
- **欄位**：`str logText`（最多讀取 `0x10000` B，受 `W_str` 上限 `0x7FFF` 限制）

### `8` (`0x0008`) — 上傳客戶端檔案分塊（Crash Dump / 截圖）
- **子類型 `0`**（`sub_65941E` `L534346`，開始）：`u8 0`, `u32 totalSize`
- **子類型 `1`**（`sub_65879D` `L533767`，資料塊）：`u8 1`, `u32 chunkLen`, `raw(chunkLen)`
- **伺服器策略**：此為診斷上傳，不是 logout。忽略內容、不落盤、不撤銷登入／轉服 Token（Phase 166 回歸 #189）。

### `9` (`0x0009`) — 請求伺服器／頻道清單（登入成功後）
- **呼叫點**：`sub_4DB48D` (`L194810`), `sub_5CFA34` (`L411044`), `sub_5D346B` (`L413563`)
- **欄位**：`u32 serverListVersion`（`sub_65CC09(dword_8D275C)`）

### `10` (`0x000A`) — 請求玩家狀態／登入後確認
- **變體 A**（`sub_5CFA34` `L410828`，CN）：`str userId`
- **變體 B**（`sub_5D5042` `L415069`，TW `CLoginStage`）：無欄位（empty）

### `11` (`0x000B`) — 回報硬體／系統環境資訊（System Spec）
- **呼叫點**：`sub_4E7E6A` (`L206027`)
- **欄位**：
  - `u8 hasInfo`
  - 若 `hasInfo == 1`：`str os`, `str cpu`, `str mem`, `str gpu`, `str driver`, `u32 crcHash`, `u32 extra`

### `12` (`0x000C`) — 離開當前頻道／登出返回選服
- **呼叫點**：`sub_4CE82E` (`L183935`), `sub_4E325D` (`L201960`), `sub_5EA1E7` (`L431890`)
- **欄位**：無（empty）

### `13` (`0x000D`) — 心跳 / 延遲量測（Ping / Keep-Alive）
- **呼叫點**：`sub_62F4F7` (`L495937`)
- **欄位**：
  - `u32 clientTimeMs`（`timeGetTime()`）
  - `u32 statA`（`*(dword_92176C + 24)`）
  - `u32 statB`（`*(dword_92176C + 28)`）
  - *`[if HasFlag(53), TW=停用]`* `u32 extra`

### `16` (`0x0010`) — 一般公開聊天（大廳／房間／廣場／商場）
- **呼叫點**：`sub_4C2765` (`L173300`, `TCP`), `sub_4CF61D` (`L184831`, `TCP_200ms`)
- **欄位**：`u8 lineCount`, `lineCount × (str message)`（一般輸入 `lineCount = 1`）

### `20` (`0x0014`) — 悄悄話／密語（Whisper）`PRI_200ms`
- **呼叫點**：`sub_4CF61D` (`L184627`)
- **欄位**：`str targetName`, `str message`

### `21` (`0x0015`) — 邀請玩家進入房間 `TCP_200ms`
- **呼叫點**：`sub_4D6F47` (`CChattingStage`, 尾附 `u8 1`), `sub_5034D7` (`CPrepareStage`, 無尾 byte),
  `sub_5C779E` (`CExchangeStage`, 尾附 `u8 0`), `sub_6747FF` (無尾 byte)
- **欄位**：`u16 roomId`, `u32 roomKey`, `str targetName`, *`[optional u8 roomKind]`*（`0`=交易房,
  `1`=聊天房）

### `22` (`0x0016`) — 角色頭頂泡泡／快捷聊天語句
- **呼叫點**：共 9 處（`CChattingStage`, `CPrepareStage`, `CGameStage`, `CSquareStage`, 道具語音）
- **欄位**：`u8 slotIdx`, `str text`

### `29` (`0x001D`) — 二次密碼／帳密驗證對話框
- **呼叫點**：`sub_4778C7` (`L113398`)
- **欄位**：`str id`, `str pwd`（VN `IsNation(64)` 做 `sub_653575` 雜湊，TW 明文）

### `31` (`0x001F`) — 副帳號／重新驗證登入（Encrypted Creds）
- **呼叫點**：`sub_661531` (`L541476`, `CSendPacketBase`)
- **欄位**：`u8 count` (`1..2`), `count × (encStr(0x11223344) userId, encStr(0x44332211) password)`

### `32` (`0x0020`) — 二級安全碼提交（CN/通用防盜對話框）
- **呼叫點**：`sub_5CB203` (`L406809`)
- **欄位**：`u8 count`, `count × (str pinOr000000, u8 flag, u32 token)`

### `33` (`0x0021`) — 含安全碼之登入提交（`PKT_MODE(33, 2)`）
- **呼叫點**：`sub_5CCB9B` (`L408246`)
- **欄位**：`u8 count`, `u8 modeFlag`,
  `count × (encStr(0x11223344) userId, encStr(0x44332211) password, str pinOr000000, u8 slotFlag)`

### `34` (`0x0022`) — 進階註冊欄位重複檢查
- **呼叫點**：`sub_4B7EB9` (`L163548`, `type=0`), `sub_4B80E3` (`L163663`, `type=1`)
- **欄位**：`u8 checkType` (`0`/`1`), `str value`

### `35` (`0x0023`) — 進階帳號註冊（含綁定資訊）
- **呼叫點**：`sub_4B83F6` (`L163788`)
- **欄位**：`str f1`, `str f2`, `str f3`, `str f4`, `str f5`, `u8 gender` (`*(this+1812)==4`), `str ext1`,
  `str ext2`

### `36` (`0x0024`) — 修改密碼／子帳號建立
- **呼叫點**：`sub_4B8FD3` (`L164195`)
- **欄位**：`str pwd1`, `str pwd2`, `u8 gender` (`*(this+1812)==4`)

### `37` (`0x0025`) — 商場／市集連線驗證（`CShopStageNew` / `CUserMarketStage`）
- **呼叫點**：`sub_577B7D` (`L340061`)
- **欄位**：`u8 destType`（`2` 時緊接著送 C→S `321`）, `u8 count`, `count × (str userId, u32 authKey)`,
  `u8 subParam`, `u32 shopDataVer`（`*(dword_8D2A24 + 8)`）

### `39` (`0x0027`) — 權限管理員（`CPermissionMan`）重置／關閉通知
- **呼叫點**：`sub_4BF2DE` (`L170082`)
- **欄位**：`u8 0`

### `43` (`0x002B`) — 任務獎勵領取／操作（`CQuestWnd`）
- **呼叫點**：`sub_5A3B6A` (`L375246`)
- **欄位**：`u8 playerIdx`, `u32 questId`, `u32 stepOrIndex`

### `44` (`0x002C`) — 任務進度查詢／清單分頁（`CQuestWnd`）
- **呼叫點**：`sub_59F41B` (`L371831`)
- **欄位**：`u8 playerIdx`, `u32 questTabOrId`, `u32 page`

### `45` (`0x002D`) — 變更密碼／身分驗證（含 3 欄位）
- **呼叫點**：`sub_4B0BCB` (`L158229`)
- **欄位**：`str id`, `str pwd`（TW 明文）, `str extra`

### `46` (`0x002E`) — 雙欄驗證提交（動態 opcode `v14=46`）
- **呼叫點**：`sub_4AF885` (`L157333`)
- **欄位**：`str field1`, `str field2`

### `47` (`0x002F`) — 公會頻道聊天 `TCP_200ms`
- **呼叫點**：`sub_4CF61D` (`L184825`，當聊天模式 `v14[2540] == 1`)
- **欄位**：`u32 guildId`, `u8 1`, `str message`

---

## 第二部：大廳、房間、準備室與對戰核心封包（`64..159`，共 90 個 Opcode 紀錄：89 個活躍 + `CS 119` 未使用說明）

> 缺號（客戶端從未發送）：`69`, `84`, `102`, `119`, `125`, `152`, `153`。

### `64` (`0x0040`) — 請求頻道全體玩家清單分頁（對應 `S→C 72` `sub_4C5051`）
- `sub_4C4798` (`L175090`): `u16 pageIdx`（設定 `*(CUserListMan+1049)=1`，待 `S→C 72` 清除）

### `65` (`0x0041`) — 儲存個人資料（MyInfo Profile）
- `sub_598BB3` (`L366732`): `u8 playerIdx`, `str name`, `str field2`, `u8 gender` (`*(this+1124)!=4`),
  `str region`, `u8 flag`, `str emailOrNote`, `str intro`, `u8 privacyFlag`

### `66` (`0x0042`) — 查詢玩家詳細資訊（對應 S→C `73` `PUserInfoResult`）
- 9 處呼叫點（好友／房間詳情／公會／情侶求婚／自身）
- 查詢他人：`str targetName`, `u8 0`（或 `a2`）
- 查詢自身（`sub_4DE34D`, `sub_4DE3F0`）：`str selfName`, `u8 1`, `u8 playerIdx`

### `67` (`0x0043`) — 查詢房間詳細資訊
- `sub_4E3EEB` (`L202648`), `sub_4E70F2` (`L205509`): `u16 roomId`, `u32 roomKey`

### `68` (`0x0044`) — 查詢玩家角色資料／外觀／相片
- 5 處呼叫點：`str targetName`

### `70` (`0x0046`) — 交易／好友邀請與回覆（`sub_4D036A` / `sub_4D185E`）
- 提出邀請（`TCP_200ms`）：`u8 0`, `str targetName`
- 接受邀請：`u8 1`, `str targetName`
- 拒絕邀請（含自動拒絕）：`u8 2`, `str targetName`

### `71` (`0x0047`) — 更新玩家狀態（忙碌／邀請開關）
- `sub_4C6177` (`L176824`): `u8 state`

### `72` (`0x0048`) — 廣播喇叭／巨型聊天 `PRI` + `SQR`（雙線發送！）
- `sub_4C2765` (`L173288`): `u8 playerIdx`, `u8 megaphoneType`, `u8 lineCount`, `lineCount × (str line)`
- TW v34 客戶端欄位寬度（2026-12-12 二進位覆核）：一般喇叭 `CSpeakerDlg` 輸入上限 **64**（`sub_47FE61`
  參數區塊 `a2[62]`=64；
  `CSpeakerDlg::sub_47F418` 送出閘 ∈[1,64]）；巨型聊天 `CSpeakerMultiLineDlg` 三個單行欄位各上限 **46**（`sub_48265C`
  `a2[61]`=46）。伺服器每行截斷 **64**（兩 UI 共用同一 opcode，`megaType` 為道具子型 0..11 與 UI 無法對應，
  故採兩者上限之較大值 64；CP950 字）

### `73` (`0x0049`) — 同步目前選擇角色 ID
- `sub_4DBD68`, `sub_59601C`: `u8 playerCount`, `playerCount × (u8 charId)`
- **TW v34 `CBomberAttr` 邊界**（`CA.exe.c:522522, 522557, 522725..522778`）：`dword_8D181C` 固定 32 格（
  `0..31`，stride `412` B），僅 16 格由 `Fx:Attr/BomberAttr` 初始化（`0..10` `C00..C10`、`20..24` `N01..N05`），
  `12` 為隨機哨兵（`sub_676B16` `L560532`）。伺服器對 `charId & 0x3f` 僅接受 `{0..10, 12, 20..24}`，未初始化（
  `11, 13..19, 25..31`）與越界（`32..63`）值會被略過不寫入 DB。

### `74` (`0x004A`) — 更新角色裝備／選項小欄位
- `sub_67698A` (`L560413`): `u8 playerIdx`, `u8 value`

### `75` (`0x004B`) — 建立房間（Create Room）
依大廳策略有 3 種變體（**TW 伺服器須依頻道類型解析**）：
- **聊天／特殊大廳（`sub_4F0D01` `L212812`）**：
  - `a4 != 0`：`u8 a4`, `str title`, `str password`, `u8 playerCnt`, `playerCnt × u8 charId`（特定狀態送 `12`）,
    `u8 subOpt`
  - `a4 == 0`：`u8 0`, `str title`, `u8 playerCnt`, `playerCnt × u8 charId`
- **一般對戰大廳 / 練習（`sub_4F165D`, `sub_4F3F60`）**：
  - `str title`, `str password`, `u8 gameMode`, `u8 playerCnt`, `playerCnt × u8 charId`, `u32 mapId`
- **擴充對戰大廳 / 廣場轉開房（`sub_4F22C1`, `sub_4F3409`, `sub_5EE727`）**：
  - `str title`, `str password`, `u8 gameMode`, `u8 playerCnt`, `playerCnt × u8 charId`, `u8 roomOption`,
    `u32 mapId`

### `76` (`0x004C`) — 加入房間（Join Room）
- **帶密碼（`sub_4E6C69`, `sub_5EC6B5`）**：`u16 roomId`, `u32 roomKey`, *`[if sub_621479(): u8 1]`*,
  `str password`, `u8 playerCnt`, `playerCnt × u8 charId`
- **受邀加入（`sub_4EA384`）**：`u16 roomId`, `u32 roomKey`, `u8 0`, `u8 playerCnt`, `playerCnt × u8 charId`

### `77` (`0x004D`) — 快速加入房間（Quick Join）
- `sub_4E86E4` (`L206464`): `u8 playerCnt`, `playerCnt × u8 charId`, `u8 preferredMode`（`HasFlag(61)`
  TW=啟用 讀自 `dword_8D1ACC+340`）

### `78` (`0x004E`) — 離開房間返回大廳
- `sub_62F476` (`L495902`): 無（empty）

### `79` (`0x004F`) — 請求大廳等待玩家清單分頁
- `sub_4C4815` (`L175116`): `u16 pageIdx`

### `80` (`0x0050`) — 進入單人練習／教學模式房
- `sub_4F2D3A` (`L214411`): `u8 playerCnt`, `playerCnt × u8 charId`, `u32 mapId`

### `81` (`0x0051`) — 從商場／市集返回原房間／大廳
- `sub_584602`, `sub_5DEEF0`: `u16 prevRoomId`, `u32 prevRoomKey`

### `82` (`0x0052`) — 進入頻道後初始化資料請求
- `sub_4DB48D` (`L194818`): 無（empty）

### `83` (`0x0053`) — 變更房間標題與密碼（房主）
- **變體 A**（`sub_4FDDDB`）：`str title`, `str password`, `u8 opt1`, `u8 opt2`
- **變體 B**（`sub_4FDEBA`）：`str title`, `str password`

### `85` (`0x0055`) — 準備 / 取消準備（Ready Toggle）`TCP_200ms`
- **聊天房（`sub_4D3A76`）**：`u8 isReady`
- **對戰準備室（`sub_4FCF18`）**：`u8 isReady`, `u32 mapCrcOrOption`（`*(dword_9192AC + 136)`）
- **伺服器回覆**：`S→C 105`（`SlotState3` 同步，清除 `*(this+2555)==4` 並更新 bit 2 `0x04` READY；
  **非 `S→C 109`！**）

### `86` (`0x0056`) — 開啟／關閉房間空槽位或地圖選擇 `TCP_200ms`
- **聊天房（`sub_4D3BA3`）**：`u16 mapOrSlot`
- **對戰準備室（`sub_4F9562`）**：`u16 value`, `u32 mapId`

### `87` (`0x0057`) — 切換隊伍／顏色 `TCP_200ms`
- `sub_4D9FBE`, `sub_4F95F2`: `u8 packed`（高 4 bits = `playerIdx` (`0`/`1`), 低 4 bits = `teamId`）

### `88` (`0x0058`) — 在準備室切換角色 `TCP_200ms`
- `sub_4DA048`, `sub_4F7327`, `sub_4F9697`: `u8 playerIdx`, `u8 charId`
- **伺服器驗證**：`charId & 0x3f` 須為 TW v34 有效角色 `{0..10, 12, 20..24}`（封鎖未初始化/越界
  `412 * charId + dword_8D181C` 讀取，例如 `CA.exe.c:69278, 432526, 437515`）。

### `89` (`0x0059`) — 設定 AI / 電腦玩家槽位（難度／角色／隊伍）
- `sub_505BD7`, `sub_506254`, `sub_507D72` (`TCP_200ms`), `sub_50803B` (`TCP`):
  - `u8 hostSlot`, `u8 targetSlot`, `u8 charOrAction`, `u8 teamOrDifficulty`
  - **伺服器回覆**：`S→C 106`（`CPrepareStrategyAIBattle::sub_505D3A`:
    `u16 targetSlot, u8 enabled, u16 hostSlot, u16 aiLevel`；**非 `S→C 110`！**）
  - **伺服器驗證**：`targetSlot <= 7`；新增時 `aiDifficulty` 保留原始 `charOrAction`，`selectedChar` 正規化為已載入之
    `CBomberAttr` 索引 `{0..10, 20..24}`（否則回退 `0`）。

### `90` (`0x005A`) — 房主變更槽位狀態（開／關／鎖定）`TCP_200ms`
- `sub_4DA0C5`, `sub_4F975D`: `u8 packed`（高 4 bits = `slotIdx`, 低 4 bits = `closedBit`，`1`=鎖定關閉、`0`=
  開啟）
- **伺服器回覆**：`S→C 109`（`sub_4F9108`: `u8 packed`；練習房 `sub_4F76FB` 於 `closedBit==0` 續附
  `u16 aiLevel`；清除
  `*(this+2555)==2`；**非 `S→C 105`！**）

### `91` (`0x005B`) — 房主強制踢人（Kick）`TCP_200ms`
- `sub_4D69C8`, `sub_5031B5`: `u32 targetAuthKey`, `u8 reason`

### `92` (`0x005C`) — 回覆房主轉移／投票確認
- `sub_4D6180`, `sub_502AE6`: `u32 targetKey`, `u8 accept`

### `93` (`0x005D`) — 房主請求開始遊戲（Start Game）`TCP_200ms`
- **呼叫點**：`sub_4FD1C5` (`L223027`) + `sub_50B1C6`
- **欄位**：
  - `u32 resolvedMapId`（若為隨機地圖則為已抽出的 `mapId`）
  - `u32 mapFlags`（`sub_50953B(mapId)`）
  - `u8 0`
  - `u32 selectedMapId`（原始選擇的 `mapId`）
  - `u8 isSpecialFlag`（`sub_50AC53(mapId) == 0 ? 1 : 0`）
  - *`[if sub_62A749(dword_8D1814) != 0]`*：
    - `u8 skipCrc`（`1` = 無需 CRC；`0` = 後接 `u32 mapFileCrc32`，`CRC32(0, mapFileBytes)`）
  - `u32 extraOption`（`*(dword_9192AC + 136)`）

### `94` (`0x005E`) — 房間內玩家指令（如委任房主／鎖定）`TCP_200ms`
- `sub_4D6F47`, `sub_5034D7`, `sub_5C779E`: `str targetName`

### `95` (`0x005F`) — 播放表情動作（Emoticon / Motion）
- 6 處呼叫點：`u8 slotIdx`, `u8 category`, `u8 actionId`, `u16 itemId`
- **TW v34 安全邊界**：`category` 直接作為 `CBomberAttr` 索引傳入 `sub_64D1F3`（`CA.exe.c:522896`，
  `sprintf("%s%c%03d", dword_8D181C + 412 * category + 348)`），伺服器常駐僅允許已載入之 16 個索引
  `{0..10, 20..24}`（封鎖
  `11..19`（含隨機 `12`）與 `25..31` 未初始化堆指標及 `32..255` 最高 `+105,408` B 越界讀取）；對戰／練習準備室（
  `CPrepareStage::sub_4F9BD3` `L220300`）另常駐攔截 `slotIdx >= 8`（`this + 37912` 為固定 8 格 `CSafeInt[8]`
  `L228385/228530`，10 人房 `slotIdx = 9` 會覆寫 `+38024` `CGameObject` 虛表；`CChattingStage` `L191336` 配置 12
  格 `0..11`、`CExchangeStage` `L404231` 配置 8 格且上限 2 人）。

### `96` (`0x0060`) — 練習模式調整 NPC 等級 `TCP_200ms`
- `sub_4F7858` (`L218213`): `u8 slotIdx`, `u8 direction` (`0`=降, 非0=升；範圍 1..31)

### `97` (`0x0061`) — 隊伍聊天（Team Chat）`TCP_200ms`
- `sub_4CF61D` (`L184649`): `str message`

### `98` (`0x0062`) — 切換外觀／狀態小旗標
- `sub_4DAB2E` (`L193982`): `u8 value`

### `99` (`0x0063`) — 聊天室更新展示道具／裝飾
- `sub_4D4213` (`L188504`): `u8 slotIdx`, `u16 count`, `count × (u32 category, u32 subSlot, u32 itemId)`
- 安全邊界（對應 `CChattingStage::sub_4D533A` `L189394..189458`）：`itemId === 0`（卸除槽位）時，`CA.exe` 以未檢查之
  `u32 subSlot` 直接索引固定陣列——`category === 10`（`sub_4B9561` `CGOSlotDecorator[9]`，`0..8`）、
  `category === 12`（`sub_4B9583` `CGOCharDecoratorSet[9]`，`0..8`；越界觸發 `(*v5+144)(v5)` 任意虛表呼叫）、
  `category === 19`（`sub_61D938 → sub_44587A` `CGOAvatar[12]`，`0..11`）。伺服器常駐濾除越界卸除三元組（單包上限 `64`；若
  `count > 0` 且全數濾除則略過 `S→C 123` 廣播）。

### `100` (`0x0064`) — 交易室操作（`CExchangeStage`）
- `sub_5C37AD` (`L400601`): `u8 action`
  - 若 `action == 3`（提交交易清單，見 `sub_5C8912` + `sub_64E4AD`）：
    - `u32 lucciAmount`
    - `u8 itemCount`
    - `itemCount × (u32 itemId, SYSTEMTIME expireTime [16 B])`（`CStockInfo +8` 為商品 `item_id`，**非**
      伺服器 DB `uid`）

### `101` (`0x0065`) — 交易室搜尋／確認對象
- `sub_5C42F1` (`L401140`): `str targetName`

### `103` (`0x0067`) — MyPage 關閉時儲存設定（`HasFlag(0)` TW=啟用）
- `sub_593DFD` (`L363262`): `u8 playerIdx`, `u8 optionVal`

### `104` (`0x0068`) — 回覆房間邀請（接受／拒絕）
- `sub_4E1D7C` (`L200517`): `u16 roomId`, `u32 roomKey`, `u8 response`

### `105` (`0x0069`) — 檢舉玩家（Report / GM 懲處）
- `sub_488713` (`L127223`): `str targetName`, `u16 reasonCode`, `u8 subCode`, `str description`, *
  `[if HasFlag(32), TW=停用: u8 flag]`*

### `106` (`0x006A`) — 請求伺服器時間／排行小資訊
- `sub_4BB968` (`L166569`): 無（empty）

### `107` (`0x006B`) — **遊戲內放置水球（Place Bomb）** `TCP_BUF`

- Phase 174：拋球尾段的 `dir` 必須為 `0..3`；客戶端 `sub_447392` 直接索引方向表，無 assets 時也強制驗證。
- **呼叫點**：`CGameMsgCache::sub_5121C7` (`L242189`)
- **欄位**：
  - `u16 bombSeqOrPower`（`*(u16*)(entry + 4)`）
  - `u8 ownerSlot`
  - `u32 bombClientId`（`*(u32*)(entry + 8)`）
  - `u8 tileY`（`*(u8*)(entry + 12)`，列索引 `< height`，`sub_4482AB` `L71707` 轉 `py = 40*tileY + 39`）
  - `u8 tileX`（`*(u8*)(entry + 16)`，欄索引 `< width`，`sub_4482AB` `L71707` 轉 `px = 40*tileX`）
  - `u8 bombStyle`（`*(u8*)(entry + 36)`）
  - `u8 flagsAndPower`：`power | (flag24 ? 0x80 : 0) | (flag28 ? 0x40 : 0) | (hasExtra ? 0x20 : 0)`
  - *`[if (flagsAndPower & 0x20) != 0]`*：`u8 dstY`, `u8 dstX`, `u8 dir`, `u16 ex4`（`sub_446FE0` `L70732`）
- **格式檢查**：若設 `0x20` 但尾段不足 5 bytes，整包拒絕；不補零、不配置物件 ID、不廣播水球。

### `108` (`0x006C`) — **踢水球／拋水球（Kick / Throw Bomb）** `TCP_BUF`
- `sub_512568` (`L242384`): `u8 packed` (`slot & 0xF | (type << 4)`), `u16 bombId`, `u8 srcY`,
  `u8 srcX`, `u8 dstY`, `u8 dstX`, `u16 durationMs`（`sub_511CDE` `L86982` / `sub_447A5E` `L71264`）

- **伺服器驗證**（Phase 167）：packed 低四位 actor 必須為 `0..7` 的存活、已佔用且受發起 session
  控制的玩家／AI；房主僅能代控 AI，不能冒充其他真人。高四位
  motionKind 限 `0..7`（`0..3` 踢球方向，`4..7` 拋球方向）。允許以自己角色踢其他玩家的球，不將水球 owner 當成
  actor。

### `109` (`0x006D`) — **水球引爆／連鎖爆破通知** (`TCP` / `TCP_BUF`)
- 5 處呼叫點（`44BDB6`, `452B96`, `459D15`, `45A4E9`, `51A58A`）
- **欄位**：`u16 serverBombId` (`*(bomb+144)`), **`u8 tileY`** (`*(bomb+39)`), **`u8 tileX`** (
  `*(bomb+42)`), `u16 delayMs`（`sub_44BDB6` `L75386..75389`；即時引爆為 `0`；部分情況 `300`）
- **伺服器回覆**：`S→C 139`（`sub_51791E` → `sub_50DFBD` → `sub_52D9BE`：
  `u8 cnt, cnt × (u16 serverBombId, u8 action [0=引爆 + u32 a4])`；**非 `S→C 141`！** `S→C 141` 為取消未確認之
  `clientBombId`）

### `110` (`0x006E`) — 推動地圖方塊（Push Block）`TCP_BUF`
- `sub_5124DA` (`L242356`，由 `sub_511C0C` `L241874` 寫入): **`u8 boxId`, `u8 srcY`, `u8 srcX`, `u8 dstY`,
  `u8 dstX`, `u8 slotIdx`**（對應 `S→C 143` `sub_5188E5` `L248635` → `sub_52D801` `L266964`）

### `111` (`0x006F`) — **撿取地圖掉落道具（Pick Item）** `TCP_BUF`
- `CGameMsgCache::sub_5122EB` (`L242258`，由 `sub_511A79` 寫入): `u8 slotIdx`, `u8 tileY`, `u8 tileX`,
  `u8 objIdx` (`*(item+124)`), `u8 itemId` (`*(item+136)`), `u32 p1`, `u32 p2`, `u32 p3`,
  `str itemName`（**`objIdx` 在前、`itemId` 在後**，與 `S→C 144` 順序一致，不可互換！）

### `112` (`0x0070`) — 摧毀地圖掉落道具（水柱燒毀）`TCP_BUF`
- `sub_5123CA` (`L242299`): `u8 slotIdx`, `u8 tileY`, `u8 tileX`（對應 `S→C 145` `sub_518971` `L248658`）

### `113` (`0x0071`) — **玩家對戰狀態事件（包泡／救援／死亡／針／道具使用）**
- 首 byte `packed = (subType << 4) | (slot & 0x0F)`，後接 `u16 x`, `u16 y`，依高 4 bits `subType`（共 16
  處呼叫點）決定尾隨欄位：

| `subType` | 高 nibble | 尾隨欄位（在 `u8 packed, u16 x, u16 y` 之後） | 語義 |
|---|---|---|---|
| `0x0` | `0x00` | `u8 freeCnt`, `u8 slotIdx`, `u8 shopCnt`, *`[if shopCnt > 0: u32 itemId]`* (`L77267`) | 使用主動道具（針／飛鏢／護盾等；`S→C 147` 僅回傳前 3×`u8`） |
| `0x1` | `0x10` | `u32 killerOrBombId`, `u32 gameTimeMs` | 騎乘載具被打下（脫離載具） |
| `0x2` | `0x20` | `u32 killerOrBombId`, `u32 gameTimeMs` | 被水柱擊中進入包泡（Trapped） |
| `0x3` | `0x30` | `u8 rescuerSlot` (`0xFF`=自救/無), `u8 subFlag` (`0`/`1`) | 脫離包泡（隊友救援／超時／用針） |
| `0x4` | `0x40` | `u8 killerSlot` (`0xFF`=自爆), `u8 dropCnt`, `dropCnt × (u8 tileY, u8 tileX, u8 itemId)` (`sub_50FC65`), *`[if HasFlag(64) TW=啟用 && gameMode==16 (site14): u8 extraCnt, extraCnt × (u8 itemType, u16 tileY, u16 tileX)]`* (`sub_52677D` 步幅 `51`) | 角色死亡（爆泡淘汰）＋掉落道具清單 |
| `0x5` | `0x50` | `u8 cnt`, `cnt × (u8 targetSlot, u16 px, u16 py)`（`9999, 9999` = 保留原位哨兵，`SC 147` `sub_51F086` `L254059`） | 批次復活／傳送（伺服器過濾越界 `targetSlot` 防止 `sub_50D35D` 空指標崩潰） |
| `0x6` | `0x60` | （無） | 特殊移動／傳送完成 |
| `0x7` | `0x70` | （無） | 方向鎖定／反轉觸發 |
| `0x8` | `0x80` | **`u8 tileY`, `u8 tileX`**, `u8 packed` (`(kind << 4) \| (dir & 0xF)`，`sub_44AA3C` `L74328..74334`) | 特殊技能／彈跳／滑行位移 |
| `0xA` | `0xA0` | （無） | 護盾／無敵抵擋水柱 |
| `0xB` | `0xB0` | `u8 partnerSlot`, `u32 itemId` (`L81402`) | 使用情侶針（`CGOCoupleNeedleEffect`；`S→C 147` 本機發送方於 `LABEL_65` `L254165` 讀 `u32 itemId` 扣背包顯示，巨集語音另送 `C→S 22`） |
| `0xD` | `0xD0` | `u8 itemSubId`, `u8 1` | 觸發特殊裝備效果 |
| `0xE` | `0xE0` | `u8 freeCnt`, `u8 slotIdx`, `u8 shopCnt`, *`[if shopCnt > 0: u32 itemId, u8 voiceIdx (0xFF=無；否則接 str voiceText)]`* (`L81516`) | 使用復活幣（`CGORescueCoinEffect`；`S→C 147` 本機發送方讀 `u8 flag [, if flag!=0: u32 itemId]` `L254162`） |

### `114` (`0x0072`) — 過關模式（StageClear）地圖物品生成
- `sub_548D82` (`L292151`): `u16 p1`, `u16 p2`, `u16 count`, `count × (u8 x, u8 y)`

### `115` (`0x0073`) — NPC / 怪物狀態切換
- 5 處呼叫點（`CGONpcAttackMon`, `CGONpcBasicMon` 等）：`u16 npcId`, `u16 newState`

### `116` (`0x0074`) — 攻擊型 NPC 攻擊事件
- `sub_55217B` (`L300890`): `u16 npcId`, `u16 targetSlot`

### `117` (`0x0075`) — **地圖腳本／NPC 動作同步（`CMapAction*` / `CGONpc*`）**
共 21 處呼叫點，統一前綴 `u16 objId, u16 actionType`：
- `0`: `str sayText`（NPC 說話）
- `1`: `u8 state`
- `2`: `u32 seed`, `u16 subType`, *`[if subType == 6: u16 p1, u16 p2]`*
- `4, 5, 6, 7`: 無（冰怪／特殊怪狀態觸發）
- `8, 9, 10`: `u16 x, u16 y`
- `11`: `u8 subIdx` (`0`/`1`/`2`), `u8 value`
- `12`: `u16 value`
- `13, 15, 17, 18`: 無
- `14, 16`: `u8 value`

### `118` (`0x0076`) — 怪物／Boss 放水球與特殊攻擊
統一前綴 `u16 npcId, u8 subType`：
- `subType=1` (`sub_5169B1`): `u8 a3, u8 a6, u8 a5, u8 a4`
- `subType=2` (`sub_516ABB`): `u8 a5, u8 a4, u8 a3`
- `subType=3` (`sub_516B45`): `u8 flags|0x20, u8 a6, u8 a7, u8 a8, u16 a9, u8 a4, u8 a3`
- `subType=4` (`sub_516A31`): `u8 a5, u8 a4, u8 a3`
- `subType=6` (`sub_554DB5` `L303732..303755` 飛彈): `u8 1`, **`u8 tileY`** (`0..12`), **`u8 tileX`**
  (`0..14`)

### `119` (`0x0077`) — 未使用／保留（TW v34 無發送點）
- TW v34 `CA.exe` 未實作發送端；伺服器 `router.ts` 保留為靜默 NO-OP 以避免誤報未知封包。

### `120` (`0x0078`) — 捉兔模式 `CGORabbit` 行為事件（5 處）
統一前綴 `u16 subType`：
- `0` (`sub_55CC9E` `L311337`): `u16 1`, `u32 npcId`, `u32 catcherSlot`（`0..7` 來自 `sub_44CCCE(bomber)`
  捕獲；`0xFFFFFFFF` = 消失／逾時，見 `sub_55CD18` / `L311487`）, **`u16 tileY`**, **`u16 tileX`**（
  `sub_462652/40` 列、`sub_46261A/40` 欄）
- `1` (`sub_55CB9E`): `u32 npcId`, `u16 a2`, `u16 a3`
- `2` (`sub_55CBF7`): `u16 npcId`
- `3` (`sub_55C9ED` `L311157`): `u16 v2`, `u32 npcId`, **`u16 tileY`**, **`u16 tileX`**
- `4` (`sub_55CB3B` `L311246`): `u32 npcId`, **`u16 tileY`**, **`u16 tileX`**

### `121` (`0x0079`) — 飛鏢投擲 `CGODart` `TCP_BUF`
- `sub_512458` (`L242314`) / `sub_511DDA` (`L80395`): `u8 0`, `u16 pixelX` (`40 * tileX`),
  `u16 pixelY` (`40 * (tileY + 1)`), `u8 dir` (`0..3`), `u16 distPx`（射程像素 `40 × 步數`；對應 `S→C 148`
  `sub_5177BC` → `CGODart::sub_439C25`）

- **安全界限**（Phase 168）：無 collision assets 時也必須拒絕 `dir >3`，因 `CGODart::sub_43E6FF` 直接以 `2*dir`
  索引方向表；合法 0..3 不受影響。

### `122` (`0x007A`) — 地面效果
- `CGOBomber::sub_453209` → CGOGameBomber vtable `+420` (`sub_45A142`) → `sub_518CAA`: `u8 actor`,
  `u8 flags`, `u8 tileY`, `u8 tileX`；對應 `S→C 149` 的後三個欄位。伺服器要求 actor 可控制且存活、kind 1..4、
  bit 0x30 為零，允許
  0x40/0x80。

### `123` (`0x007B`) — 遊戲內頭頂泡泡／巨集語音（`CGOBomber`）
- `sub_452B11` (`L80308`): `u8 slotIdx`, `str text`

### `124` (`0x007C`) — 踢除／觸發場景格物件
- `sub_452FC9`: `u8 tileY`, `u8 tileX`, `u8 packed` (`actor << 4 | dir`)；對應 `S→C 157` `sub_517974`。
  伺服器要求 actor 可控制且存活、dir 0..3 與格子邊界有效。

### `126` (`0x007E`) — 傳送門／機關格子觸發
- `sub_51A70F` (`L250235`): `u8 tileY`, `u8 tileX`, `u8 slot`, `u8 flag`（`CItemBoxMan` `0..249`；
  `CGOTile::sub_464C79` `L96165`，對應 `S→C 184` `sub_51BC2E`）

### `127` (`0x007F`) — 怪物死亡／擊殺通知
- `sub_52011D`, `sub_548BF5`: `u8 npcSlot`（**僅 `0..7` 有效**；`CA.exe.c:292053` `20224 = 8 × 2528`，
  `sub_51A12A` `L249952` 無邊界檢查直接虛呼叫 `*(base + 2528 * npcSlot + 8)`）

### `128` (`0x0080`) — 請求下一階段／關卡觸發
- `sub_516906` (`L246483`): `u8 stageVal`

### `129` (`0x0081`) — 競速／檢查點圈數回報
- `sub_450204` (`L78492`), `sub_453DDB` (`L81303`): `u8 slotIdx`, `u8 lapCount`, `u8 nextCheckpoint`（
  `*(this+9020)+1`）；尚無可信下行映射或權威競速邏輯，伺服器不轉送、不採計。

### `130` (`0x0082`) — **地圖載入完成（Loading Complete / Ready to Start）**
- `sub_51A93E` (`L250351`): `u8 1`

### `131` (`0x0083`) — 過關模式波次／關卡載入完成
- `sub_51A83A` (`L250309`): `u8 1`

### `132` (`0x0084`) — 遊戲中隨機掉落道具生成請求（Host）
- `sub_520B4F`, `sub_520CD3`: `u16 gameTick`, `u16 mapCode`, `u8 count`（`sub_52463F` 要求 `1..map.width`
  ，對戰圖 `15`）, `count × (u8 itemId [0..115], u8 y, u8 x)`

### `133` (`0x0085`) — 獎勵道具／金幣灑落通知（Host）
- `sub_51D530` (`L252501`): `u8 count`, `u16 a5`, `u16 a4`, `u8 a2`, `u16 a9`, `count × (u8 y, u8 x)`

### `134` (`0x0086`) — 靜態 Lucci 磚塊生成（`CGOTileStaticLucci`）
- `sub_546DFF` (`L290121`): `u8 itemType`（`sub_546C4F` 選取 ItemAttr `0..115`，`S→C 173` 第一個 byte）,
  `u32 lucciA`, `u32 lucciB`, `count × (u8 y, u8 x)`；固定 header 為 9 bytes，尾段必須是完整座標對；零
  個座標不觸發生成或獎勵。

### `135` (`0x0087`) — 特殊移動水球（如滑行／彈跳）`TCP_BUF`
- `sub_51260C` (`L242415`): `u8 packed` (`slot & 0xF | (type << 4)`), `u8 param`（`CItemBoxMan`
  `0..249`）, **`u8 srcY`, `u8 srcX`, `u8 dstY`, `u8 dstX`**, `u16 durationMs`（對應 `S→C 174`
  `sub_519A3A` `L249667..249701` 檢查 `!sub_5299F2(map, dstY, dstX, 1, 0)` 並呼叫 `sub_5266A9`）

- **安全界限**（Phase 168）：packed 低四位 actor 必須是發起 session 控制的存活、已佔用 `<8` 玩家／host AI，
  高四位方向限 0..3。
  `sub_45ED7C` 直接索引方向表，此限制不依賴可選 collision grid。

### `136` (`0x0088`) — 回報遊戲結束統計／幀率效能數據
- `sub_5176EA` (`L247534`): `5 × u32`（皆為 `floor(double * 10000.0)`）

### `137` (`0x0089`) — 地圖／物件生成回報（事件型別）
- `sub_5FB44C` (`L446664`): `u16 param`（事件型別；已確認之呼叫點：`1`=InnerSoul 生成、`2`=OuterSoul
  生成（StageClear
  靈魂掃描，`L273224`／`L273290`／`L276820`／`L276886`）、`9`=物件／事件生成（Bula 模式，`L307292`）、
  `10`=兔子生成（
  `CMapActionRabbitCreate::sub_560FA6`，`L315463`）、`14`=目標達成生成（`CEvent2004Component`，`L307317`）；
  另有通用事件參數路徑 `L307682`），`raw(24)`（生成描述；依 `param` 而異，皆含 `LOWORD/HIWORD` 像素座標
  `40*tile[+39]` 與物件/槽位欄位）
- **二進位證據**（2026-12-11 重驗）：`sub_5FB44C` 全 8 個呼叫點皆為**地圖／事件生成結果上報**，payload
  無任何網路端點／NAT 欄位；舊標注「回報本機 UDP
  端點／NAT 資訊」**錯誤**（與 `router.ts`、`docs/inventory/A_NOOP_OPCODES.md` §A 連帶修正，見 §F-14）。
  生成由伺服器權威決定，私服靜默丟棄。

### `138` (`0x008A`) — 同步物件事件（`CNetSyncMan`）
- `sub_5FC494` (`L448168`): `u16 objId`, `u32 eventVal`

### `139` (`0x008B`) — 染色／塗鴉子格回報（Mode 2 `CBulaComponent`）
- `sub_514BC6` (`L244629`): `u8 slotIdx`, `u8 count`, **`count × (u8 subY, u8 subX)`**（子格解析度為 **
  `(2×height) × (3×width)`** = `26×45`（`sub_5329D7` `L272026`、`sub_533AE9` `L273046` 步幅 `1530/34=45`）；
  父格座標 `tileY = subY >> 1, tileX = floor(subX / 3)`）；無 grid 時使用原版 `26×45` 邊界；父格佔有計數與客戶
  端
  `this[54+team]` 精確等價（見下方 `140` 列之完整逆向重建）；宣告的 count 必須完整。

### `140` (`0x008C`) — 區域佔領與道具更新（Host）
- `sub_533807` (`L272997`): `u8 slot`, `u8 tileCnt`, `tileCnt × (u8 y [0..12], u8 x [0..14])`,
  `u8 objCnt`, **`objCnt × (u8 type [0..115], u8 objY, u8 objX)`**（`sub_531842` `L270846..270888` 堆疊點陣
  `v22[196]` 固定 `13×15 = 195`，並呼叫 `sub_52677D` `L259954` 步幅 `3213/63=51`）；必須完整提供宣告的兩段與 objCnt，
  最多處理 32
  個物件；SC 182 物件為 `(itemType, boxId, objY, objX)`，boxId 由伺服器分配。
- **客戶端完整語義**（`sub_531842` `L270826`，`v22[196]` 固定 `13×15 = 195`；parent-tile 所有權網格位於 `this + 64..258`，
  per-team 擁有數位於 `this + 54..61`，`this + 62` = 未佔領池（claim 遞減），`this + 63` = 累計從中立 claim 數）：
  1. 每個被染的 `13×15` parent-tile 經 `sub_533470`（`L272655`）寫入 `v22[15*y+x]=1` 並更新所有權：若舊擁有者
     `== -1 || -2`（中立）
     → `this[62]--`、`this[63]++`；否則舊擁有者隊 `this[old+54]--`；新擁有者隊 `this[new+54]++`；`this[slot+281]++`
     （per-slot 計數）。
  2. `v6 = tileCnt × u8 scorePerTile`；`this[slot+292] += v6`（per-slot 加權顯示分數；TW v34 客戶端無任何以此值決勝負
     的路徑）；若
     slot 為 AI（`sub_62BEE3(dword_8D1814, slot)`），同步把 `v6` 累加到該角色的全域 AI 分數（`dword_8D1AD0`）。
  3. `sub_532B40`（`L272068`）：逐格檢查水球元件全滅（vt[+88]==1）且 `sub_5326F6(...)` 未達標的元件，先 `vt[+128]` 清零再
     `vt[+92](v4, 2)` 換成狀態 2；同理全滅且 `sub_53264C == 0` 者呼叫 `sub_5341E2`／`sub_534128(v4, 11)`（目前無此路
     徑觸發條件之成員）
     。
  4. 最後 `sub_53303E`（`L272397`）：以存活玩家（`this+88[vt] != 1`）標記活躍隊 bitmask → 取活躍隊中 `this[team+54]` 最
     大者為
     v11/v12 → 逐玩家檢查 `(this[62] + this[team+54]) < v12` 者以 `sub_530C10` 將其隊旗標（`this + 40081`，
     `CAreaIndicator` 陣列）設為 `1`（數學上已出局），否則 `0`。此旗標純渲染用（領先隊尾追可能性指示），**無網路封包、無勝負決策、無 AI 行為分支**。
- **私服等價性**：伺服器 `room.bulaTiles`（`Map<key((y<<8)|x), teamId>`）逐格覆寫新擁有者，per-team 統計 `values()`
  即與客戶端
  `this[54+team]` 完全一致（中立格不計入任何隊，靜態牆格伺服器常駐拒絕染色）；timeout 決勝以「嚴格領先」比較，與 `sub_53303E` 的 leader 選
  舉一致；平手 →
  draw（設計決定）。加權顯示分數（`this[292+slot]`）與 CAreaIndicator 出局旗標對客戶端為本地渲染資料、不產生封包亦不改變勝負，伺服器無需重現。

### `141` (`0x008D`) — 遊戲模式計時／階段完成
- `sub_53401D` (`L273339`): `u8 0`

### `142` (`0x008E`) — 道具欄／裝備狀態同步
- `sub_608911` (`L460235`): `u8 slotIdx`, `u8 itemId`, `u8 countOrFlag`

### `143` (`0x008F`) — 地圖道具／金幣特效生成快取 `TCP_BUF`
- `CGameMsgCache::sub_511E5D` (`L242025`): `u8 slotIdx`, `u8 itemType`（`CItemAttr` `0..115`）, **
  `u8 tileY`**, **`u8 tileX`**（對應 `S→C 183` `sub_517F13` `L247971`，呼叫 `sub_5289D0` `L262744` 與
  `sub_52677D` 步幅 `51`）

### `144` (`0x0090`) — 使用／觸發名稱型道具（如寵物／特殊效果）
- `sub_60A86F` (`L461831`): `str itemName`, `u8 slotIdx`, `u8 itemId`

### `145` (`0x0091`) — 玩家復活請求（Respawn）
- `sub_53B635`, `sub_5406F8`, `sub_548A16`: `u8 slotIdx`

### `146` (`0x0092`) — 單局結束確認（回到準備室）
- `sub_5167AB` (`L246388`): `u8 1`（**全 binary 唯一呼叫點！** 由伺服器主動發送 `S→C 185` 觸發；伺服器收到 `C→S 146` **絕不可**
  回送
  `S→C 185`，否則造成指數級 $2^N$ 無限迴圈風暴；待全員回報後送 `S→C 156`）

### `147` (`0x0093`) — 定時炸彈模式事件（`CTimebomb*`，對應 `PTimebombClient`）
- `sub_544AA7`: `u8 1`（等待 20 秒逾時未決定）
- `sub_5448E6`: `u8 2`（倒數 3 秒決定完成）
- `sub_542671`: `u8 3`, `u8 targetSlot`（傳遞炸彈）
- `sub_5438E1`, `sub_5445A2`: `u8 4`（引爆／狀態推進）
- `sub_544688`: `u8 5`, `u32 value`（狀態回報）
- `sub_542714`: `u8 6`, `str msg`

### `148` (`0x0094`) — UDP Peer 逾時／切換 Relay 回報
- `CUDPPeerMan::sub_5FE581` (`L450250`): `u8 peerId`, `u32 elapsedMs`, `u8 flag`

### `149` (`0x0095`) — 水球異常／同步錯誤回報
- `CBombOwner::sub_439531`, `sub_517D8C`: `u8 slotIdx` (`0xFF`=自己), `u32 authKey`, `u8 errType`,
  `u32 detail` (`0xFFFFFFFF`=-1)

### `150` (`0x0096`) — UDP Peer 斷線通知
- `CUDPPeerMan::sub_5FE581` (`L450260`): `u8 peerId`

### `151` (`0x0097`) — 準備室請求重新同步
- `sub_4F8958` (`L219071`): 無（empty）

### `154` (`0x009A`) — **對戰核心事件同步（AI Battle / 通用爆破）**
統一前綴 `u16 slotIdx, u16 subType`：
- `0` (`CGOBomber::sub_44E2AD`, `TCP`): `u16 prevItemA`, `u16 prevItemB`（道具欄變更）
- `1` (`CGOGameBomb::sub_459D15` `TCP`, `CGamePlayMap::sub_516139` `TCP_BUF`):
  `u32 bombClientId`（水球爆破確認）
- `2` (`CGOGameBomber::sub_45A05E`, `TCP`): 無（角色狀態事件 A）
- `3` (`CGOGameBomber::sub_45A0D0`, `TCP`): 無（角色狀態事件 B）
- `4` (`CGamePlayMap::sub_516139`, `TCP_BUF`): `u16 count`,
  `count × (u16 f0, u16 f1, u16 f2)`（批次方塊摧毀／掉落）

### `155` (`0x009B`) — 地圖腳本生成水球／物件（`case 9`）
- `sub_55868C` (`L307348`): `u16 objId`, `u8 tileX`, `u8 tileY`, `u8 9`, `u8 p1`, `u8 p2`, `u8 p3`,
  `u8 p4`, `u8 p5`, `u32 p6`

### `156` (`0x009C`) — AI 對戰語音／表情事件（`CAIBattle*`）
- 5 處呼叫點：`u16 slotIdx`, `u16 eventType` (`0,1,3,4,8,...`), `u16 msgId`

### `157` (`0x009D`) — 對戰防卡死回報（實體卡住超過 `0x2710` ms 後送出）
- `sub_50D681`（實體連續 12 次判定卡住、且卡住逾 `0x2710` ms）: `u16 0`, `u16 sub_62BECD(dword_8D1814, 0)`（
  `sub_438F32(ctx+368)`，CFxContext 第 1 個反作弊保護計數器之解密值，**非可信 `mySlot`**）, `u16 slotIdx`（卡住的實
  體槽位 `0..7`）
- `sub_50F769`（實體立於阻擋磚格逾 `0x2710` ms；`v16={x, y}` 寫入有序集合）: `u16 1`,
  `u16 sub_62BECD(dword_8D1814, 0)`
  （同上）, `u16 slotIdx`, `u16 count`（清單長，來源 `+88` per-slot 結構）, `count × (u16 x, u16 y)`（阻擋磚
  格座標，`x` ≤
  `sub_527F92(map)-1`、`y` ≤ `sub_527F9D(map)-1`）
- 三欄／五欄皆由 `CSendPacketBase::sub_720A60` 寫入 `u16`；TW client 於 `sub_50D681`/`sub_50F769` 迴圈每
  幀呼叫，
  僅在逾時條件成立時送出。伺服器**不需**對帳（位置採客戶端權威），可靜默丟棄

### `158` (`0x009E`) — 請求中途加入全場快照（**`HasFlag(56)`, TW=停用**）
- `sub_4F89AF` (`L219097`): 無（empty）

### `159` (`0x009F`) — AI 對戰使用特殊道具（`itemType == 95`）
- `sub_561B10` (`L316272`): `u8 slotIdx`, `u16 paramA`, `u16 paramB`
