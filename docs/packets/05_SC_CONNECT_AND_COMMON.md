# 05 — S→C TCP 封包完整規格（握手、登入、選服與全 Stage 共通）

本文件涵蓋：
1. **初始握手 `Connect`（`0x00`, Mode 0）** 與 **同步阻斷階段**（`sub_626F1D`：`192, 2, [67], 1, 51`）
2. **`CLoginStage`**（`0x005D5D83`，TW 使用）與 **`CLoginStageChina`**（`0x005D0E7A`，CN 專用）
3. **`CSelectServerStage`**（`0x005DAE29`）與 **`CCreditStage`**（`0x004D8632`）
4. **`CStage`**（`0x004E1393`）與 **`CChatStage`**（`0x004D27EA`）全遊戲共通封包
5. **`CSessionStage`**（`0x004D9538`）共通房間封包與 **全域子分派器**（紙條 `66CD65`/`49CFD2`、密碼確認 `47816F`）

> 除非註明 `Mode 0`，所有封包開頭皆為 `u16 opcode`（Mode 2/3 XOR `0xA569` + Big-Endian）。表中僅列 opcode **之後**
> 的欄位。

---

## 1. 連線握手與初始資源同步

### 1.1 `Connect` (`0x00`, **Mode 0 明文**) — `CNetworkFacade::sub_66163D`
TCP 連線建立後，伺服器**主動**送出的第一包（不帶 `u16 opcode`，以 `u8 0` 開頭）：
```text
u8   packetType = 0x00;
i16  reservedOrSub;
i16  serverVersion;     // 必須 == 34（TW v34；sub_62EE5B()）
u32  sessionKey;        // XOR-CBC 金鑰（原值，不遮罩！）
str  serverMsg;         // 歡迎字串／公告（CP950）
u8   isLoginServer;     // 1 = Login 伺服器；0 = Channel/Shop/Market/Square
// [if isLoginServer == 1]: 另含 login 額外狀態欄位（詳見 01_TRANSPORT_AND_CRYPTO.md §9）
```
客戶端呼叫 `SetSessionKey(sessionKey)`（**不重置** `sendSeq`/`recvSeq`）。

### 1.2 初始同步阻斷迴圈（`sub_626F1D`，僅 Login 首次連線）
收到 `Connect` 後客戶端送出 `C→S 0`，並在 **10 秒逾時**下**嚴格依序**等待下列 4 包（TW v34）：

| 順序 | S→C Opcode | 處理函式 | 欄位（opcode 後） | 備註 |
|---|---|---|---|---|
| 1 | `192` (`0x00C0`) | `sub_4BBE30` | `u8 needUpdate`, *`[if != 0: SmartStream]`* | **`fxdynimginfo.ssd`**（`0` = 使用快取） |
| 2 | `2` (`0x0002`) | `sub_65814A` | `u8 needUpdate`, *`[if != 0: SmartStream]`* | **`csysstr.ssd`** |
| *(跳過)* | `67` (`0x0043`) | `sub_657DDC` | *僅 `HasFlag(37)`（TW=停用）* | — |
| *(重設)* | — | `CPacketSocket::sub_724E70(sock, 3)` | — | 重申 `*(this+8) = 3`（註：`sub_66163D` 收到 `Connect` 時**已**切為 Mode 3，因此 `192, 2, 1, 51` 四包**全部皆為 Mode 3**） |
| 3 | `1` (`0x0001`) | `sub_660D5A` | `u8 needUpdate`, *`[if != 0: SmartStream]`* | **`multisvr.ssd`**（TW 單流；注意私服應回傳指向自身的端點，避免覆蓋本機設定！） |
| 4 | `51` (`0x0033`) | `sub_64F1EA` | `u8 needUpdate`, *`[if != 0: SmartStream]`* | **`filterstr.ssd`** |

> **實作重點**：若伺服器端不需要更新本地 `.ssd`，4 包皆回傳 `u8 0`（僅 3 bytes payload：`u16 opcode + u8 0`）
> 即可瞬間完成同步！

---

## 2. 登入階段封包（`CLoginStage` `0x005D5D83` / `CLoginStageChina` `0x005D0E7A`）

### `4` (`0x0004`) — 登入驗證結果（`sub_5D5042` + `sub_5D346B`，TW v34）
- 首 byte `u8 resultCode`：
  - **`0` = 登入成功**（`HasFlag(5)` TW=停用，無前導 2 bytes），緊接 `sub_5D346B`：
    ```text
    u16 serverFlag;                // 須非 0（如 1）；0 會觸發 ForbiddenAuthenForOne/TwoPlayer 查表！
    u8  playerCount;               // 1 或 2（寫入 dword_8D1AD0+8）
    playerCount × {                // 每位登入角色（TW: NotNation(2)=True, HasFlag(30)=True，共 20 欄）
      u32 permissionId;            // f1: sub_676AC0（bit 10 控制 S->C 80 喇叭解析，一般玩家填 0！）
      u32 restrictionId;           // f2: sub_676ADA（非 0 會觸發 sub_5DAA22 禁言/封鎖彈窗！）
      u16 restrictionMonth;        // f3: 限制解除月
      u16 restrictionDay;          // f4: 限制解除日
      u32 permOverride;            // f5: sub_676B6D
      u32 authKey;                 // f6: sub_662276（客戶端於 C->S 6 與 C->S 37 原樣回傳！）
      str nickName;                // f7: sub_66229B
      u8  subFlagOrGender;         // f8: sub_6623CD
      str accountName;             // f9: sub_6622D2（無條件讀取！）
      u32 vipHours;                // f10: sub_676A78
      u8  vipAllMapPass;           // f11: sub_5CD8AE
      u16 level;                   // f12: sub_676A5F
      u8  flagA;                   // f13: sub_676A06
      // [if HasFlag(30) — TW=啟用]
      u16 guildState;              // f14a: sub_4DC7EC (0=無公會, 1=待審申請中, 2=正式成員)
      u16 guildGrade;              // f14b: sub_4DC7A6 (3=會長, 2=副會長, 1=幹部, 0=一般成員)
      u32 guildId;                 // f15: sub_6623E7 -> sub_662547（於 C->S 6 與 389 回傳！）
      u8  flagB;                   // f16: sub_662440
      u8  flagC;                   // f17: sub_66245A
      u32 extraDword;              // f18: sub_662426
      u8  flagD;                   // f19: sub_5D24D8
    }
    u8  globalFlag288;
    u8  globalFlag292;
    u8  globalFlagTemp;
    u8  globalFlag368;
    u16 globalFlag512;
    u8  globalFlag680;
    // [if IsNation(1) KR — TW=停用] u8 globalFlag684;
    // [if HasFlag(8) — TW=啟用] sub_6631A6 -> sub_652B92:
    u32 badgeDefCount;
    badgeDefCount × {
      u32 id;
      u16 group;
      u8  flagA;
      str name;
      u8  flagB;
    }
    ```
    成功後客戶端自動送出 **`C→S 9`**（請求伺服器清單）。
    **伺服器亦會主動送出 `S→C 11`（登入公告，TW 為空公告）**——這是 `Dlg_LO-Wait`（「傳輸中」）
    遮罩關閉的必要封包：`S→C 4` 使遮罩 state `0→2`（`sub_489435`），`S→C 11` 使 `2→1`
    （`sub_5D3AB8` 尾部 `if (this[1712]) sub_489452`），每幀 tick（`CWaitForLoginDlg::sub_4894E5`，
    >300 ms）再使 `1→3` 並關閉遮罩（result `3` → `CLoginStage` `case 3`）。未送 `S→C 11` 時遮罩恆卡在
    `state==2`，20 s（TW，`sub_655101(4)==0`）逾時後走 `call(this, 5)` → `case 5` → `ErrBadNetwork`
    （`網路連線狀態不穩定`）。
  - **非 `0` = 登入失敗**（對應 `csysstr.ssd`）：
    - 帳密錯誤 → `"ErrLoginNotRegistered"`
    - 已在線 → `"ErrLoginAlready"`（詢問是否踢下線，確認後送 `C→S 10`）
    - 停權封鎖 → 讀 `u8`, `u16 month`, `u16 day`（`HasFlag(32)` TW=停用無尾 byte）→
      `"ErrLoginConnectionForbiddenUntil"`（若月日皆 0 則 `"ErrLoginConnectionForbidden"`）
    - 多人驗證異常 → 讀 `u8 count`, `count × u8`
    - 其他 → `"ErrLoginUnknown"`

### 其餘登入／選服封包

| Opcode | Hex | Stage | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|---|
| `4` | `0x0004` | Login | `sub_5D5042` | `u8 code` (0=成功), `[20-field TW player info]` | **登入驗證結果**（對應 `C→S 2` / `31`） |
| `5` | `0x0005` | Login | `sub_5D2FD8` | `u8 status`（`0`=可用 `ErrIdOk`, `1`=已存在 `ErrAlreadyId`, 其他=`ErrInCheckingId`；JP `status==0` 多 `u8`） | 檢查帳號重複結果 |
| `6` | `0x0006` | Login | `sub_5D4D12` | `u8 status`（`0`=成功, `1`=已存在, 其他=`ErrInRegisteringId`） | 註冊／建角結果 |

### `7`（`0x0007`）

- **Stage**：SelectServer / Lobby / Session / Credit
- **處理函式**：`5D7652`, `4E75E8`, `4D9281`, `4D4B07`, `4D861A`
- **欄位（opcode 後）**：`u8 code`：<br>**SelectServer**：`1`（或非下列錯誤碼）
  接 `u8 selectionGroup, u32 groupOrdinal, u32 ipv4, u16 port`；`0`=ErrCannotConnect, `2`=PremiumRecommend, `4`=ErrVersionMisMatch, `5`=ErrServerNotActive, `11`=ErrCheckingServer, `12`=AdultOnlyCh, `13`=NexClubRegNotice, `14`=`str customMsg`, `15`=TournamentAlreadyStarted, `16`=2PCannotEnterTournament, `17`=TournamentChannelChecking<br>**Lobby/Session**：`u8 ok`（`!=0` 接 `u8 selectionGroup, u32 groupOrdinal, u32 ipv4, u16 port`）
- **說明**：**頻道／伺服器轉移位址回覆**（收到後連向新 IP:Port 並送 `C→S 6`）

| Opcode | Hex | Stage | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|---|
| `9` | `0x0009` | CStage | `sub_4DAA8D` → `sub_65879D` | `u32 offset` | **伺服器要求上傳客戶端崩潰傾印**：客戶端讀取 `<WindowsDir>\Crash_CA.dmp` 自 `offset` 起最多 `0x3E80` bytes，以 **C→S 8**（`u32 1`, `u32 size`, raw bytes）回傳；送完即 `DeleteFileA` 刪除傾印檔（`sub_65879D` L533739） |
| `10` | `0x000A` | CStage | `sub_65D2A1` → `65CE39` | `u8 needUpdate`, *`[if != 0: SmartStream]`* | **伺服器／頻道清單**（後呼 `sub_661200`） |
| `11` | `0x000B` | Login | `sub_5D3AB8` | `SmartStream`（內含 `str, u16, u16, u16, u8 mode, ...`） | 登入畫面公告／活動資訊；**伺服器於登入成功時主動送出**（空公告：`str ""`、`u16×3=0`、`u8 mode=0`、`u16 linkCount=0`、`u16 trailing=0`；無前導 `u8`），驅動 `Dlg_LO-Wait` 遮罩 `state 2→1` 以關閉登入「傳輸中」視窗 |
| `12` | `0x000C` | CStage / Login / SelectServer / Square | `65D0EF`, `5D24FD`, `5D7499`, `5E9BA6` | `u16 channelCount`, `channelCount × u16 userCount` | **各頻道即時在線人數更新** |
| `13` | `0x000D` | CStage (`+192`) | `4DB6BE` / `4E31A0` | `u8 flag17` *(TW=啟)*, `u8 flag23` *(TW=啟)*, `u8 chFlagA`, `u8 chFlagB` | 頻道功能開關（轉蛋／市集／狀態） |

### `14`（`0x000E`）

- **Stage**：CStage（offset-0 vtable slot 50，byte `+200`）
- **處理函式**：`4DAAC6`（`ret 4` 純 no-op；subobject 對應 `CStage::sub_4D0AEC` `return 0`）
- **欄位（opcode 後）**：*(tiny no-op)*
- **說明**：保留；**已逐一核驗 TW v34 所有 CStage 子類別 offset-0 vtable 之 slot 50
   皆為 `ret 4`（`0x4DAAC6`）**（Lobby/Login/LoginChina/SelectServer/Shop/UserMarket/Square/Game/Prepare/PreparePractice/Exchange/Chat/Chatting/Credit/Session/Slot；
  全數對 `CA.exe` 位元組級比對）。私有伺服器將本封包複用為 deny/kick 提示（`u8 1`=重複登入被踢、`u8 2`=驗證／進入遭拒）；**真實 TW v34 客戶端對此封包為完全無感知**（`CStage` 確有 dispatch →
   offset-0 vtable byte `+200` slot 50；全子類別皆為 `ret 4` no-op），故真實客戶端需依賴 TCP 斷線感知重複登入。進入拒絕不主動斷線（重新驗證遭拒時既有已認證 session 必須保留；未認證拒絕由 idle
   timeout 回收）；重複踢下線則於提示後 `s.close()`

| Opcode | Hex | Stage | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|---|

### `26`（`0x001A`）

- **Stage**：Chat（經 `CGameStage`/`CSessionStage`/`CLobbyStage`/`CSquareStage`/`CChattingStage`/`CPrepareStage`/`CExchangeStage` 之
   fallthrough 鏈可達；`CLoginStage`/`CSelectServerStage`/`CShopStageNew`/`CUserMarketStage`/`CCreditStage` 直跳 `CStage`，此鏈不含 CChatStage）
- **處理函式**：`CChatStage::sub_4D27EA`（`L186877`）→ `sub_4CD76B`
- **欄位（opcode 後）**：`u8 eventType, str winnerName`（`eventType == 12` → `eventGoldFlag`，否則 `eventCoupon`）
- **說明**：**活動獲獎廣播**（黃金旗幟／酷碰券）。TW v34 客戶端於可達 `CChatStage` 之 stage 皆會處理（本檔 §4 `CChatStage` 表同列）；直跳 `CStage`
   之鏈落入 `LABEL_152`（無相符全域子分派器）→ 靜默丟棄。私服從未送出。舊版所列 `sub\_4D9578` 在 `CA.exe` 中**不存在**（Phase 177 移除捏造 handler 名，但誤將整列標為「無 handler」，
  Phase 177 覆核已更正）

| Opcode | Hex | Stage | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|---|

### `27`（`0x001B`）

- **Stage**：Chat（fallthrough 鏈同 `26`）
- **處理函式**：`CChatStage::sub_4D27EA`（`L186877`）→ `sub_4C819D`
- **欄位（opcode 後）**：`str message`
- **說明**：**系統聊天欄訊息**。`sub_4C819D` 讀取 `str` 後呼叫 vtable[+280]（聊天欄附加顯示）。TW v34 客戶端於可達 `CChatStage` 之 stage 皆會處理（本檔 §4 `CChatStage` 表同列）
  ；直跳 `CStage` 之鏈落入 `LABEL_152`（無相符全域子分派器）→ 靜默丟棄。私服從未送出。舊版所列 `sub\_4D976A` 在 `CA.exe` 中**不存在**（Phase 177 移除捏造 handler 名，但誤將整列標為「無
   handler」，Phase 177 覆核已更正）

| Opcode | Hex | Stage | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|---|

### `28`（`0x001C`）

- **Stage**：Lobby
- **處理函式**：`CLobbyStage::sub_4EC102` (`L209090`)
- **欄位（opcode 後）**：依首筆 record `u8 type` 分流雙形態：<br>**A**：`u8 count>0`，`count × (u8 1, str mapName, u8 a, u8 b)`
   → `RecommendMapDlg`（推薦地圖；語義依對話框類別推斷）<br>**B**：首筆 `u8 0`，接續 `str s1, str s2, u16 skip(讀取後忽略), 8×u16 eventIds`
   → `CEventNoticeDlg`（8 個 u16，餘欄位歸零）
- **說明**：推薦地圖／活動公告對話框（僅 `CLobbyStage` 處理；`count==0` 時直接結束）。私服從未送出。舊版所列 `sub\_4D9842`（不存在）及「預覽畫布完整還原」語義經比對二進位確認為憑空捏造

| Opcode | Hex | Stage | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|---|
| `15` | `0x000F` | SelectServer / Lobby | `5D81AD`, `4E7D9E` | *(empty)* | 提示 `"GuildUserOnly"` 並退回 |
| `39..45` | `0x27..0x2D` | LoginChina | `5CF04C, 5CCEAC, 5CE66D/8B9/C84` | CN 專用二級安全碼／註冊流程（TW 不進入 `CLoginStageChina`） | — |
| `57` | `0x0039` | Login | `sub_5D2565` | `u8 code`, `str msg` | 登入訊息通知 |
| `59` | `0x003B` | Login | `sub_5D59B3` | *`[HasFlag(11) TW=停用]`* `u8 code` (`0`=`str, str`) | 密碼變更回覆 |
| `60` | `0x003C` | LoginChina | `sub_4AFEBF` | `u8 ok` | CN 驗證對話框結果 |
| `64` | `0x0040` | Shop | `sub_61D6AF` | `SmartStream` (無 `u32` 版本前綴) | 道具屬性清單更新（`CItemAttr`） |
| `65` | `0x0041` | Shop | `sub_6182B2` | `SmartStream` | 商場上架商品清單（`fxstock.ini`，對應 `C→S 280`） |
| `66` | `0x0042` | Shop | `sub_61852D` | `SmartStream` | 禮包內容映射表（`packagemap.ini`，對應 `C→S 258`） |

### `73`（`0x0049`）

- **Stage**：**S→C registry（`dword_8D8EC4`）** — 不經 stage opcode switch（`CStage` 無 `73` case；base fallthrough `LABEL_152` 亦不命中）
- **處理函式**：thunk `sub_4DB0BC`（`L194572`）→ stage `+180` 之 `CServerPacketHandler<PUserInfoResult>` subobject → `vt[+12]`：base `CStage`
   完整物件鏈為 `CGameServerPacketHandler<PUserInfoResult>` subobject vftable；TW v34 各 stage 的 `+180` subobject vftable slot `+12`（RTTI
   全 17 個皆已逐一驗證）：CChatStage 家族 11 類（`CChatStage`/`CSessionStage`/`CChattingStage`/`CPrepareStage`/`CPrepareStagePractice`/`CExchangeStage`/`CGameStage`/`CSlotStage`/`CShopStageNew`/`CUserMarketStage`/`CSquareStage`）= `sub_4C6122`（`L176792`，先讀目前 stage id（`dword_8D189C+188`）∉ {13,14,19,20}（遊戲／商場／市集／廣場）時呼叫 `sub_73436C(dword_8D2744, *(member+116))`，再呼叫 base handler `CGameServerPacketHandler::sub_4DDDCB`，`L197272`）；`CLobbyStage` = `sub_4E2B9D`（`L201444`，先 `vt[+252]` 清零再轉 `sub_4C6122`）；`CCreditStage`/`CLoginStage`/`CLoginStageChina`/`CSelectServerStage`（＋base `CStage`）= 直接 `sub_4DDDCB`（`0x004DDDCB`）
- **欄位（opcode 後）**：`CTypedPacket` (`PUserInfoResult`)
- **說明**：玩家詳細資料查詢回覆（對應 `C→S 66`）。TW v34 **確有 handler**，走全域 S→C 註冊表：所有派生自 `CServerPacketHandler<PUserInfoResult, enGameServerPacket>`
   之 stage 類別（CStage、CChatStage、CChattingStage、CCreditStage、CPrepareStage、CPrepareStagePractice、CLobbyStage、CSessionStage、
  CGameStage、CExchangeStage、CSquareStage、CUserMarketStage、CShopStageNew、CSlotStage、CLoginStageChina、CLoginStage、CSelectServerStage
   共 17 類）於 ctor/dtor 註冊 `73`→`sub_4DB0BC`（shared
   ctor `CServerPacketHandler<PUserInfoResult>::possible_ctor_or_dtor_2`／`_1`，`L199539`／`L197975`，`sub_4E0C46`→`sub_4DD184`
   remove-then-insert）；`CMainWnd::sub_6341F4`（`L500305`）收到封包先查 `dword_92177C`（TW v34 **無任何註冊**，恆 miss）、
  再查 `dword_8D8EC4`（`sub_634190`→`sub_6340D2` broadcast，`L500275`），皆未命中才 fallthrough active stage（`CMainWnd+180` → stage **完整
   vftable** slot `+184` bytes；見 `01` §8.2 分派表）。舊版所列 `CStage`/`sub\_4374A5`（`L55956` 實為 `PUserInfoResult::sub_4374A5@<eax>`，
  係 `PUserInfoResult` 封包類別之成員函式，非 handler）錯誤

| Opcode | Hex | Stage | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|---|
| `357..359` | `0x165..0x167` | LoginChina | `5CF2CD, 5CF44A, 5D0728` | `357`: `u8 idx, 3×u8 coord`；`358`: `2×(u8 has, [u8, 3×u8])`；`359`: E-Key 挑戰 | CN 密保卡／E-Key 驗證請求 |

> 頻道 SmartStream 每項 `name, u16 capacity` 後的兩個 `u8` 依 `sub_65D2A1 → sub_65D144` 分別是 **遊戲 channelType**
> （
> `sub_62132B`）及 **selectionGroup**（`sub_65D027`，`18` 映為 `10`）。`C→S 5`／`S→C 7` 使用 group 與同組零起始序
> 號，由
> `sub_65D050` 反查；非內部 id。位置 2 的 `u16` 是**頻道容量**（`CChannelInfo+36884`，`sub_4C1229`）：選服格人數條、
> `occupancy >= capacity` 停用規則、以及進入檢查的 TooManyUser 閘門皆讀此值（佔用數來自 S→C 12，存於
> `CChannelInfo+24596`，初值 −1）。位置 5 的 `u16` 是**社群限制**（`CChannelInfo+73748`，`sub_4C1255`）：
> 詳見下方進入檢查鏈。`CChannelInfo::sub_65D3FB` 配置 1024 項，本服拒絕超過上限的設定。
>
> **選服對話框（`CSelectServerStage`）頻道格過濾鏈**（TW v34，`HasFlag(8)` → 4 個分頁籤：`新手`／`自由`／`段位`／`特殊`；`HasFlag(5)` → 5 個，加 `活動`）：
> - SmartStream 解析（`sub_65CCC7`）會把 `(subIdx ∈ [5,9] 且 group == 10)` 改寫為 `group = 18、subIdx %= 5`；
>   讀取時 `sub_65D027` 一律把 `18` 映為 `10`。本服不送出此組合。
> - 分頁籤切換（`sub_5D8B42`，`*(this+4226)`＝目前分頁籤索引）過濾條件：**`sub_5D7483(ch) == 目前分頁籤`**
>   （`sub_5D7483`＝`subIdx` 位元組，即 S→C 10 第 7 個欄位、`sub_65D144` 第 10 參數）、**`sub_4C12EF(ch) == 0`**
>   （`flag4`，最後一個 `u8`）、**`sub_65D027(ch) ∈ {10, 18}`**（實際上固定回傳 10 或原值）。
> - 頻道格繪製（`sub_5D826D`）只有 **stored group == 18**（或 `sub_663141(dword_8D1790) != 0` 的全域模式）才算「可進入」，
>   否則格子畫出但呈停用（灰色）；`sub_4C1305` 另用 `flag1`／`flag2`（u8，存 `minLevel`／`maxLevel` clamp 到 0..255）
>   對本機角色做等級過濾（僅 `channelType ∈ [50,65]∪{70}`，即 `sub_4C0F35`）。
> - 分頁籤說明文字 = `ChannelExplain%d`（`dword_8D606C` 無關，csysstr.ssd）：`0`=新手專用（10級以下）、`1`=自由（任何人）、
>   `2`=段位（16級以上）、`3`=特殊、`4`=活動專用。
> - **進入檢查鏈（`sub_4C1457`，點選頻道格／`C→S 5` 前與 `C→S 5` 發送端 `sub_4C22B6` 共用）**：① `stored group == 18`
>   （或 `sub_663141(dword_8D1790) != 0` 全域模式）否則 GoToSlowChannel；② 逐一比對玩家各社群等級（`sub_676BEA`）
>   落在 `[minLevel, maxLevel]`（`sub_4C12C3`／`sub_4C12D9` ← `minLevel`／`maxLevel` u16）否則 UpperLevelOnly／LowerLevelOnly；
>   ③ `sub_4C0F35(subTypeA)`（`channelType ∈ [50,65]∪{70}`，即 16+/天梯類）時先過 `sub_4C1305`（flag1／flag2 等級閘）；
>   ④ **佔用數 > capacity → TooManyUser 對話框**；⑤ **`(u8)community == 0` 或 `(u8)community == sub_662573(玩家社群 byte)`**
>   方可進入，否則彈 **MustMatchCommunity**「只有屬於同一個頻道才能進入喔！」對話框。
> - **本服編碼（`encodeChannelListStream`）**：`subIdx = ChannelDef.tabSlot ?? 1`（自由），`serverGroup` 預設頻道送 `18`
>   （可進入），Square fallback（祕密花園，`serverGroup = 120`）對所有分頁籤不可見（僅供 `sub_65D050` 反查 Square stage 路由）；
>   位置 2 `u16` = **容量**（`maxUsers`／Square 容量；**非**內部 channel id——內部 id 不上 wire），位置 5 `u16` =
>   **`ChannelDef.community ?? 0`**（無差別頻道必須為 0，否則客戶端彈 MustMatchCommunity 而無法進入；本服無社群模型，
>   非 0 值沒有伺服器端授予途徑，請謹慎設定）；`flag1`／`flag2` = `minLevel`／`maxLevel` clamp u8；`flag4 = 0`。
>   **2026-12-13 修正**：先前位置 2 送內部 `id`（1..4，使佔用數 ≥ id、格子停用）、位置 5 送 `maxUsers`（500/300 ≠ 0 →
>   MustMatchCommunity 對話框擋住所有進入）——兩欄錯位，已修正並補回歸測試。

---

## 3. `CStage` 全域共通封包（`0x004E1393`）

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `16` | `0x0010` | `sub_4DD3B1` | `u8 playerIdx, u8 flag(676A06), u32(676A1C), u32 lucci(676CD1), u32 fxstockVer(618615), u32 strtblVer(61875C), u32 pkgVer(6186BD), str chargeBaseUrl(91D2C0)`, *`[flag18 TW=停]`*, `u32 cnt, cnt×(u8, u32, str)` (`sub_617874`) | **進入新版商場 Stage 14（`CShopStageNew`，回應 `C→S 37`；勿於頻道登入時預發！）** |
| `18` | `0x0012` | inline + `vtable[+196]` | `u32 serverTimeMs, u32 clientEchoMs` | **心跳 Ping 回覆**（對應 `C→S 13`） |
| `19` | `0x0013` | `CStage::sub_4DC534` (`+220`) → `676FA7` | `u8 cnt`, `cnt × (u16 level, u8(676879), u32(676895), u8(6768B1), u8(60F067), u32 lucci, u32 vipHours, u8 vipPass, u32 permId, u8 charId[12=rand], u16(60D76B), u8(60D785), u8 walletMult[1→3M上限], str(676F6B), u8 coupleRingLv[+560], u8 coupleState[+562], u32(676BB6))`, `u32(676BD0)` *(`HasFlag(46)` TW=啟，迴圈外僅 1 個)* | **登入角色數值總表（`CUserInfoMan`）** |
| `21` | `0x0015` | `CStage::sub_4E01B6` (`+212`) | `u8 type`：`0`=`str notice`；`1`=`u32 mins`（天梯頻道關閉倒數）；`2`=`u32 mins`（擂台賽即將開始） | 系統全頻公告／倒數提示 |
| `31` | `0x001F` | `4DD50A` / `4E7C49` (`+224`) | `u8 code`；`0`=`str msg`（Lobby 額外處理 `code==3` 接 `u16`） | 伺服器彈窗／強制登出訊息 |
| `35` | `0x0023` | 擴展註冊（compat）— **無 handler**（`CStage::sub_4E1393` 之 `LABEL_152` 無操作；全 Stage dispatcher 及 5 個全域子分派器 `47816F`/`66CD65`/`59407A`/`59A573`/`646DB8` 皆不含此 op） | `u8 checkType, u8 taken` (`0`=未占用, `1`=已占用/過濾) | 擴展註冊查重回覆（對應 `C→S 34`；TW v34 客戶端無 dispatch，僅餘伺服器 compat 行為；文件舊版所列之 `sub\_5D2411`/`Beanfun OTP` 語義經比對二進位確認**不存在**） |
| `36` | `0x0024` | 擴展註冊（compat）— **無 handler**（同上 LABEL_152 無操作） | `u8 code` (`0`=成功, `1`=失敗) | 擴展註冊結果（對應 `C→S 35`；TW v34 客戶端無 handler；舊版所列之 `sub\_5D4E3A`/`密碼二次確認` 語義經比對二進位確認**不存在**） |
| `37` | `0x0025` | 修改密碼（compat）— **無 handler**（同上 LABEL_152 無操作） | `u8 code` (`0`=成功, `1`=失敗) | 修改密碼結果（對應 `C→S 36`；TW v34 客戶端無 handler；舊版所列之 `sub\_5D68B3`/`Auth 票證續期` 語義經比對二進位確認**不存在**） |
| `33` | `0x0021` | `sub_4779BB` / `5C441C` | `u8 errCode` (`0`=成功, `1`=NotExist, `2`=PWNotMatch, `3`=BlackByFail 10分, `4`=Warning, `5`=ParentAuthen, `6`=StolenSSN, `7`=Failed, `8`=Admin) | 二次帳密驗證結果（對應 `C→S 29`） |
| `48` | `0x0030` | `sub_4BF108` (`'0'`) | `while (pos < len) { ... }`（可送**空封包**，迴圈讀至封包尾） | 權限管理員（`CPermissionMan`）旗標 |
| `50` | `0x0032` | `sub_4DBDE4` (SelectServer) | `u32 a, u32 b` | 伺服器時間／狀態更新 |
| `53, 58` | `0x35,0x3A` | `sub_6631B1` → `649EB8` | `u32 cnt, cnt × (u32 id, str text)` | 系統公告／跑馬燈清單 |
| `61, 64` | `0x3D,0x40` | `sub_4DB638` → `61D6AF` | `SmartStream`（`FxItem` 商品主表） | 載入商場道具目錄 |
| `65, 66` | `0x41,0x42` | `4DB594` / `4DB677` | `SmartStream` | 商場分類表 A / B |
| `69` | `0x0045` | `sub_4C50F2` | `u16 pageIdx, u8 cnt, cnt × UserSummary` | **大廳等待玩家清單分頁**（對應 `C→S 79`） |
| `72` | `0x0048` | `sub_4C5051` | `u16 pageIdx, u8 cnt, cnt × UserSummary` | **頻道全體玩家清單分頁**（對應 `C→S 64`；清除 `*(+1049)=0`） |
| `78` | `0x004E` | `sub_4DB48D` | `u32 cnt, cnt × (u32, str)`（`6631B1`） | 進頻道完成通知（自動送 `C→S 9` 與 `C→S 82`；本服於 `C→S 82` 後重送 `S→C 208` 以清除載入中提示） |
| `79` | `0x004F` | `sub_4DB449` | `u32 expectedVer` ＋若相符接 `sub_65D2A1` (`u8, [SmartStream]`) | 條件式更新伺服器清單 |
| `81` | `0x0051` | `sub_4DB987` → `617874` | `u32 cnt, cnt × (u8 idx, u32 val, str text)` | 更新玩家快捷／屬性文字表 |
| `91` | `0x005B` | `sub_4DB9A9` | `u8 playerIdx, u32 lucci` | 即時同步玩家 Lucci 餘額 |
| `100` | `0x0064` | `sub_4DBE0A` (`Shop`:`584602`, `UM`:`5DEEF0`) | `u16 resultCode` | 返回房間／離開商場結果 |
| `124` | `0x007C` | `sub_4DCE4B` | `u8 playerIdx, u32 itemId, str msg` | 獲得獎勵／活動通知 |
| `125` | `0x007D` | `sub_4DB54F` | `u8 cnt, cnt × (u8 a, u8 b)` | 玩家狀態位更新 |
| `188` | `0x00BC` | `4E0405` / `4D6848` (`+304`) | `u16 val, u8 flag` | 系統／房間計時狀態 |
| `189` | `0x00BD` | `sub_4DB3E7` | `u32 a, u32 b` | 伺服器時間／參數同步 |
| `191` | `0x00BF` | `sub_4DBE57` → `6196DC` | `u8 playerCnt, playerCnt × (u32 itemCnt, itemCnt × InventoryItem)` | **倉庫／增量背包同步** |
| `192` | `0x00C0` | `sub_4BBE30` | `u8 needUpdate, [SmartStream]` | 動態更新資源表 A |
| `196` | `0x00C4` | `sub_4DB622` → `619550` | `u8 playerCnt, playerCnt × (u32 itemCnt, itemCnt × InventoryItem)` | **完整背包道具清單**（對應 `C→S 280`） |
| `198` | `0x00C6` | `sub_4DB62D` → `61B9DB` | `u8 playerCnt, playerCnt × 8 × (u32 itemId, str text)` | **8 格語音／稱號巨集清單**（對應 `C→S 282`） |
| `201` | `0x00C9` | `sub_4DB5DB` → `6183F4` | `SmartStream` | 商場促銷表 |
| `204` | `0x00CC` | `sub_4DB643` → `619D29` (`L476242–477408`) | `u8 localPlayerCnt`（**`1` 或 `2`，嚴禁 `>2` 否則溢位 `v177+33364` 之 `bool[2]`！**）, `localPlayerCnt × (u8 giftCnt, giftCnt × (u32 giftId, u8 giftType(200=贈禮/201=活動/202=新手/203=VIP/205=情人針), u32 itemId, u32 qtyOrDays, u8 autoAccepted, u8 f2, u16 qty, str sender, str msg))` | **收到禮物／活動道具推播**（內層依 `playerIdx` 各自回送 `C→S 275(u8 playerIdx, u16 cnt, ...)`） |
| `206` | `0x00CE` | `sub_50BED9` | `SmartStream` | 地圖目錄表 |
| `207` | `0x00CF` | `sub_5515D9` | `SmartStream`（`u16 cnt, cnt × (u32, u32, u32, str)`） | 過關／怪物資料表 |
| `208` | `0x00D0` | `sub_4DEF00` (`Square`:`5E897C`) | `u8 flag72, u32 val, u8 f2, u16 roomId, u32 roomKey, u8 cnt, cnt × u8` | 頻道／大廳進入參數同步 |
| `211` | `0x00D3` | `sub_4DB8F5` | `StockContainer`（`u32 lucci, u8 cnt, cnt × (u32, SYSTEMTIME)`） | 個人交易／保管箱道具同步 |
| `213` | `0x00D5` | `4DE4F2` / `5844F1` (`+236`) | `u8 ok, u8 sub, [str text]` | 俱樂部／商場帳號變更結果 |
| `224` | `0x00E0` | `sub_4DB992` / `598B49` | `CStage`: empty（`state=3`）；`MyPage`: `u8 ok`（`1`=接 `u32, u32, u32, str, sub_617874`） | 商場狀態／個人資料儲存結果 |
| `232` | `0x00E8` | `sub_4DB40D` (`+244`) | `u32 a, u32 b` | 伺服器計時同步 |
| `235` | `0x00EB` | `sub_4DBDE4` | `u32 a, u32 b` | 時間／活動參數同步 |
| `237` | `0x00ED` | `sub_4DC567` | `u16 cnt, cnt × (u16, u16, u16, u16)` | 活動／排行數值表 |
| `240` | `0x00F0` | `sub_4C5168` (`L175570`) | `u8 cnt`（**上限 3**，寫入 `CUserMap+8388` 固定 3 格）, `cnt × UserSummary` | 大廳前 3 名排行／頒獎台（對應 `C→S 299`） |
| `242` | `0x00F2` | `sub_49C1ED` | `u8 code`: `10`=成功, `11`=無此ID, `12`=不可寄給自己, `13`=長度錯誤, `14`=信箱已滿, `17`=Lucci不足 | **寄送紙條結果**（對應 `C→S 300`） |
| `243` | `0x00F3` | `sub_49CDCF` | `u8 code==15, u8 cnt, cnt×(u32 id, str from, str msg, 4×u16 time, u8 isRead)` | **信箱紙條列表**（對應 `C→S 301`） |
| `244` | `0x00F4` | `sub_497DFC` | `u8 ok` | **單筆刪除結果**（對應 `C→S 302`） |
| `245` | `0x00F5` | `sub_497E13` | `u8 ok` | **清空紙條結果**（對應 `C→S 303`） |
| `250` | `0x00FA` | `sub_63FA88` | `u8 cnt, cnt × (u8 has, [if has: u8 charId, str name], u16 annivDays)` | 情侶名單／狀態（對應 `C→S 306`） |
| `251` | `0x00FB` | `sub_63DD3F` | `u8 targetIdx, str fromName, str msg, u8 ringType` | 收到情侶邀請對話框 |
| `252` | `0x00FC` | `sub_63FD1D` | `u8 result, u8 playerIdx, str nameA, str nameB, u8 flag` | 情侶邀請最終結果／解除通知 |
| `253` | `0x00FD` | `sub_63FC3C` | `u8 playerIdx, u8 code, str targetName` | 情侶邀請發送進度／錯誤回覆 |
| `254` | `0x00FE` | `sub_63FCE9` | `u8 playerIdx` | 請求解除情侶回覆（無結果碼） |
| `246` | `0x00F6` | `sub_66C92C` | `u8 unreadCount` | 新紙條未讀通知 |
| `248` | `0x00F8` | `sub_4DBE62` / `5A45D7` | `u8 playerIdx, u32 questId`, *(若 `CStage` 須 `playerIdx < localCnt`)* `u32 recCnt, recCnt × raw(36)`（`sub_64AEF9`，`HasFlag(34)` TW=False）, `u8 hasActive`, `[if !=0: sub_64AC4E: u32 cnt, cnt × (u32 questId, u8 flag, 6 × u32 progress)]`（**`flag==0` 與 `flag!=0` 兩分支皆讀 `6 × u32`！**） | 任務進度同步 |

| `256` | `0x0100` | `sub_4DB778` → `4C51BC` (`L175599`) | `playerCnt × (u8 has, [if !=0: UserSummary, u32, u8])` | 自身大廳資料刷新並清除 `CUserMap[2572]=0`（對應 `C→S 314`） |
| `260` | `0x0104` | inline | `u8 val` | Stage 旗標 |
| `263` | `0x0107` | inline | `u8 flag39, u32 param` | 觸發重抓背包（自動送 `C→S 280`） |
| `267` | `0x010B` | `sub_4DBF1D` → `6062CD` | `u8 cnt, cnt × (u32 n, n × (u32, u32, u32))` | 批次道具設定同步 |
| `268` | `0x010C` | `sub_4DD5B0` | `str name, u8 ok, [if ok: u32], u8 flag` | 玩家狀態／稱號通知 |
| `269` | `0x010D` | `sub_4DAAA7` | `u16 val` | 輔助數值通知 |
| `280` | `0x0118` | `sub_4DE88D` (`Prepare`:`4F8A00`) | `u8 errCode` | 無法進入拍賣中心錯誤通知 |
| `298` | `0x012A` | `sub_4DFC86` / `59A573` | `u8 code, u8 pIdx, str guildName, [if code==1: u32 guildId, u32 guildMark]` | 公會申請／入會結果通知（`0`=失敗、`1`=入會成功、`2`=待審、`3`=人數滿、`4`=等級不足） |
| `306` | `0x0132` | `sub_5B78E7` | `GuildDetail`（見 `02` §12） | 公會詳細資料 |
| `311` | `0x0137` | `sub_4E0571` | `str inviter, str guildName, u32 guildId, u32 mark, str targetName` | 收到公會邀請（若在廣場自動回 `C→S 357` `u8 2, str target, str inviter`） |
| `315` | `0x013B` | `sub_4E092D` | `u8 reason, str targetName` (`1`=拒絕, `2`=在廣場, 其他=設定拒收) | 公會邀請拒絕回覆（對應 `C→S 357`） |
| `317` | `0x013D` | `sub_4DBF28` | *(empty)* | 要求主連線心跳（觸發 `C→S 358`） |
| `318` | `0x013E` | `sub_4DC913` | `u16 n, n × u32, u32 tail` | 安全檢查清單 A |
| `319` | `0x013F` | `sub_4E11B6` | `u16 n, n × u32, n × u32, u32 tail` | 安全檢查清單 B |
| `320` | `0x0140` | `sub_4DC9E8` | *(empty)* | 要求主連線摘要（觸發 `C→S 359`） |
| `322` | `0x0142` | inline `CStage` | `u32 len, raw(len)` | GameGuard 反作弊二進位挑戰（觸發 `C→S 363`；僅記錄線路欄位） |
| `326` | `0x0146` | inline `CStage` | *`[HasFlag(25) TW=停用]`* `u8 flag` | 天梯限制旗標 |
| `362` | `0x016A` | inline `CStage` | `str itemName` | 整點活動中獎個人通知（`TimeGiftYouSelectedWiningUser`） |
| `363` | `0x016B` | `sub_4DBFD2` | *(empty)* | 清除旗標（`*(obj+4)=0`） |
| `364` | `0x016C` | `sub_4DF80E` | `u8 f1, u8 f2, u8 f3, u32 id, u16 port, UserSummary, u32, u32` | 玩家資訊／跨服同步 |
| `365..367` | `0x16D..0x16F` | `4DC058/046/06A` | *(empty)* | 設定 `dword_8D1814+1516`（`365`=`2`, `366`=`1`, `367`=`3`或`0`） |
| `374` | `0x0176` | `vtable[+216]` (`4E2BFF`/`5E8B40`) | `Lobby`: 同 `13`；`Square`: `u8 flag17, u8 flag23` | 動態功能開關刷新 |
| `381` | `0x017D` | `sub_630792(2)` | *(empty)* | 強制切換回大廳（觸發 `C→S 389`） |

> **`S→C 208` 與 `LoadingChannelInfo`（「頻道連線中請稍候…」）**：`csysstr.ssd` 中 `LoadingChannelInfo` 的顯示者是 `CLobbyStage::sub_4EF2D0`（`CA.exe.c:212402`）——僅在 `sub_655106(64)`（TW v34 預設收到 `!HasFlag(64)`）且 `CFxContext+386 != 0` 時，以無按鈕 `CNoticeDlgWithoutButton` 顯示。該載入旗標由客戶端送出 `C→S 5`（選頻道）時設為 `1`（`sub_4C1124`）。`CA.exe.c:200452` 的 `CStage` 路徑 `sub_4DEF00` 只會設 map SmartStream hash，不會清除旗標；`CA.exe.c:209519` 的 `CLobbyStage::sub_4EC5C2` case `208` 才會在同樣條件下呼叫 `lobby+30852` 的 `vtbl+152(this, 1)` 隱藏對話框，並 `sub_62A825(..., 0)` 清旗標。因此伺服器必須在大廳已建立後再送一次相同 `S→C 208`；本服在 `handleChannelInitReady()`（客戶端 `C→S 82` 之後，`session.service === "channel"` 且 `stage === "lobby"`）重送，而 bootstrap 的 pre-206 208 維持不變（`fxdynmapinfo.ssd` 驗證需要）。

---

## 4. `CChatStage`（`0x004D27EA`）聊天與系統訊息封包

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `17` | `0x0011` | `sub_4D146C` | `str sender, [str text, u32 guildId, u8 color]` | **公會聊天廣播** |
| `20` | `0x0014` | `sub_4D1115` (`Game`:`521D89`, `Square`:`5EF40F`) | `str sender, [str text], u8 chatType` | **公開聊天廣播**（對應 `C→S 16`） |
| `22` | `0x0016` | `sub_4C81EB` (`Game`:`521F98`) | `str text` | **悄悄話／密語接收** |
| `23` | `0x0017` | `sub_4CFFF6` | `u8 ok`, *`[if ok == 0: str targetName]`* | 密語結果（`0`=`NotInSameChannel`） |
| `25` | `0x0019` | `sub_4CB8F4` | `str textOrKey, u8 strMode`（`0`=字面字串, `1`=查 `csysstr.ssd`, `2`=查 `csysqstr.ssd`） | 系統／對話氣泡文字訊息（**第 2 欄非 `slotIdx`**） |
| `26` | `0x001A` | `sub_4CD76B` | `u8 eventType, str winnerName` | 活動獲獎廣播（黃金旗幟／酷碰券） |
| `27` | `0x001B` | `sub_4C819D` | `str message` | 系統聊天欄訊息 |
| `30` | `0x001E` | `sub_4CBCAD` | `u16 cnt, cnt × str line` | 多行系統／GM 公告 |
| `47` | `0x002F` | `sub_4CC803` | `str message` | 綠色／特殊系統訊息 |
| `55` | `0x0037` | `sub_4C89B0` | `14 × u32` | 伺服器／頻道統計資訊 |
| `56` | `0x0038` | `sub_4CD513` | `u32 a, u32 itemId, str userName, str extra` | 轉蛋／抽獎／喇叭全頻廣播 |
| `74` | `0x004A` | `4CDD43` / `4CE82E` / `58F8E6` / `59E450` | `u8 found`, *`[if found!=0: str name, u8 state, u32 chId, str chName, u16 roomId, str roomTitle, u8 inSquare]`* | **查詢玩家位置結果（`/find`）** |
| `76` | `0x004C` | `sub_4D185E` (`+344`) | `u8 subType`: `0`=`str name, u8 flag`（收到邀請 `AskExYesOrNo`）；`1,2,5,6,8,9`=`str name`（`1`=Yes、`2`=No、`5`=NoUser、`6`=CantAsk、`8`=Busy、`9`=2PUser／`AskEx2PUser`）；`3`=`u16 roomId, u32 roomKey`；`4,7`=empty（`4`=NoAvailableExchangeSlot、`7`=CantEnter；**`4` 無 `str`！**） | **交易／好友邀請通知與結果**（對應 `C→S 70`；case 9 走 `dword_8D1928 != 0` → `AskEx2PUser`） |
| `80` | `0x0050` | `sub_4CAE54` | `u8 megaType, u8 lineCnt, lineCnt × str` | **大喇叭／巨型廣播**（對應 `C→S 72`） |
| `122` | `0x007A` | `sub_4CD97D` | `u8 mode`（`0`=`str`, else `u16`）, `u16 val, u8 flag` | 房間／通行證升級提示 |
| `194` | `0x00C2` | `sub_4CED17` (`Game`:`52217C`) | `u16 slot, u8 reason` | 異常程式衝突強制踢除通知（`BannedByHack`） |
| `226..234` | `0xE2..0xEA` | `4C801D, 4C7909, 4C7A0A, 4C7BDC, 4C7DAE, 4CA8CA, 4C811E` | `226`: `u8, str, u32`; `227`: `u8`; `228..230`: `u8, str`; `233`: `str, u8, u8`; `234`: `str, u32` | 校園霸主／OngameNet 舊式活動指令回覆（無 `231, 232`） |
| `249` | `0x00F9` | `sub_4CC866` | `str text, u32 a, u32 b, u8 c` | 系統特別訊息 |
| `264` | `0x0108` | inline + `4CB8F4` | `u8 a, u8 b, str name, u8 flag` | 玩家選項更新 |
| `266` | `0x010A` | inline + `46F88D` | `u8 ok`, *`[if ok!=0: u32 cnt, (cnt+1) × str]`* | 搜尋結果清單對話框 |
| `323` | `0x0143` | inline | *(empty)* | 重顯跑馬燈公告 |
| `324` | `0x0144` | inline | *(empty)* | 彈出特殊輸入對話框（確認後送 `C→S 325`） |
| `325` | `0x0145` | inline | *(empty)* | 聊天欄顯示頻道提示 |
| `361` | `0x0169` | `sub_4D025E` | `u8 day, u8 hour, str winnerName` | 整點活動中獎全頻廣播（`TimeGiftWinningMsg`） |

---

## 5. `CSessionStage`（`0x004D9538`）共通會話封包

| Opcode | Hex | 處理函式 | 欄位（opcode 後） | 說明 |
|---|---|---|---|---|
| `103` | `0x0067` | `vtable[+364]` (`4D91E0` / `4DA8AE`) | `CGameStage`: `CSetPlayerPacket`<br>`CPrepare/CChatting/CExchange`: `CSetPlayerOnPreparePacket` | **玩家加入槽位**（見 `02` §3~5） |
| `104` | `0x0068` | `vtable[+372]` (`4D9BB1`/`4D5B13`/`4FBB93`/`518585`/`5C5F7C`) | `u8 slotIdx, u32 authKey, u8 reason`（踢除／反制／自離）<br>*註：`CPrepareStage::4FBB93` 讀 `u16, u8` 視呼叫前重定位* | **玩家離開／被踢出槽位** |
| `135` | `0x0087` | `sub_4D921F` | `u8 slotIdx, u8 val` | 槽位狀態小更新 |
| `136` | `0x0088` | inline（`CSessionStage::sub_4D9538`，`L192693`；`v8 == 0` 分支）：`sub_7228C0` 讀 `u8 hostSlot` → `sub_62A5B7(dword_8D1814, hostSlot)` | `u8 hostSlot` | **更新房間 Host / 房主槽位**（寫入 `*(dword_8D1814 + 356*4)`；getter `sub_62A5C4`，遊戲結束邏輯以其 `!= 0` 判定房間有房主）。僅 `CGameStage`/`CPrepareStage`/`CExchangeStage` 鏈可達（其餘 stage 靜默丟棄，詳見 `06` 之 `136` 列） |
| `190` | `0x00BE` | `sub_4D9264` | `u8 val` | 會話旗標更新 |
