# 02 — 共用子結構與二進位型別規格

本文件整理 `CA.exe`（TW v34）在多個 TCP/UDP 封包中重複使用的核心序列化結構、頻道類型判斷函式與 `CTypedPacket`
物件。所有欄位皆遵循
`01_TRANSPORT_AND_CRYPTO.md` §6 的序列化規則（Mode 1/2/3 自動 XOR + Big-Endian）。

---

## 1. 頻道類型判斷輔助函式（`sub_62132B()` = `channelType`）

多數大廳與房間封包的條件欄位由當前頻道 `channelType` 決定：

| 函式位址 | 條件 | 語義 |
|---|---|---|
| `sub_62136D()` | `43 ≤ channelType ≤ 71` | 一般對戰／自由／分級等 10 槽支援頻道 |
| `sub_6214C9()` | `channelType == 80` | 特殊對戰／擂台頻道 A |
| `sub_6214D7()` | `channelType == 81` | 特殊對戰／擂台頻道 B |
| `sub_621489()` | `channelType == 120` | 天梯／特別競賽頻道 A |
| `sub_621497()` | `channelType == 121` | 天梯／特別競賽頻道 B |
| `sub_6214E5()` | `channelType ∈ {120, 121}` | 競賽／天梯頻道（多 1 個 `u16` 積分欄位） |
| `sub_621479()` | `channelType == 128` | 交易／聊天大廳（`CExchangeLobbyStrategy`） |

---

## 2. `UserSummary`（`sub_4C42FB` / `sub_4C4D20`）

用於大廳等待玩家清單（S→C `69, 240, 256`）、`CSetPlayerPacket`（S→C `103`）、對戰開始／回歸（S→C `115, 156, 368`）、
廣場玩家資料（S→C
`328, 330`）與 S→C `364`。兩函式線路格式**完全一致**：

```text
UserSummary {
  str  userName;           // 角色暱稱（CP950）
  u8   gender;             // 性別 / 基礎屬性 (+32/+36)
  u8   flag1;              // 狀態旗標 (+44/+48)
  u32  exp;                // 經驗值 (+56/+60)
  u16  level;              // 等級 (+68/+84)
  u32  wins;               // 勝場 (+80/+96)
  u32  losses;             // 敗場 (+156)
  u32  draws;              // 平手 (+108/+232)
  u32  pointsOrKills;      // 積分／擊殺數
  u8   pcBangOrVipFlag;    // 通行證／網咖旗標 (+180/+248)
  // [if HasFlag(30) — TW v34 啟用]
  u32  guildId;            // 公會 ID（0 = 無公會）
  str  guildName;          // 公會名稱（無公會為 ""）
  // [else (TW 不走)] u32 guildId;
  u16  emblemA;            // 徽章／段位 A (+228/+288)
  u16  emblemB;            // 徽章／段位 B (+240/+292)
  u16  emblemC;            // 徽章／段位 C (+252/+296)
  // [if sub_6214E5() — channelType ∈ {120, 121}]
  u16  ladderExtra;        // 天梯附加值
}
```

---

## 3. `CSetPlayerPacket`（`0x00437ED2`）

房間／會話槽位玩家加入資訊（`CSessionStage::vtable[+364]` = S→C `103`）：

```text
CSetPlayerPacket {
  u8          slotIdx;        // 槽位編號（0..7，部分模式 0..9）
  u32         authKey;        // 玩家會話 ID / UID
  u8          isAIOrSub;      // 非 0 表示附帶 extraByte（2P / 狀態）
  u8          teamId;         // 隊伍／顏色編號
  u8          charId;         // 角色 ID
  u8          reserved;       // 保留（讀後捨棄）
  // [if isAIOrSub != 0]
  u8          extraByte;      // 預設 -1 (0xFF)
  raw(3)      slotState3;     // 3 bytes 槽位位元組：
                              //   b0: bit0 (0x01) = isClosed (1=關閉/鎖定, 0=開啟/有效玩家; L218149/L220319/L221613)
                              //       bit1 (0x02) = isHost (sub_62C6C5 IsLocalPlayerHost -> 啟用 PRE_Bt_Start)
                              //       bit2..4 (0x1C) = status (0=一般, 0x04=READY [L219718], 0x1C=開局中 [L225996])
                              //   b1: bits 0..5 (0x3F) = charId
                              //   b2: bits 0..4 (0x1F) = teamId
  UserSummary user;           // 見 §2（sub_4C42FB）
  u32         userFlags;      // 取低位元組傳入 sub_4C408E
  u8          readyState;     // 準備／房主狀態
  // [if HasFlag(13) — TW v34 啟用]
  str         customTitle;    // 自訂稱號文字（CUser+264）
  u32         titleColorOrId; // 稱號 ID／樣式（CUser+288）
}
```

---

## 4. `CSlotAccessoryPacket`（`0x0043801F`）

角色穿戴外觀、裝備道具與輔助飾品清單（內嵌於 `CSetPlayerOnPreparePacket`、S→C `115`、`131`、`156`、`328`、`330`、
`335`）：

```text
CSlotAccessoryPacket {
  u16  unknownHeader;         // 讀後捨棄（版本／保留）

  u8   shortCount;            // 短項目數（基礎能力／槽位屬性）
  shortCount × {
    u8   key;
    u16  value;
  }

  u8   equipCount;            // 主穿戴裝備數
  equipCount × {
    u32  itemId;              // 道具 ID
    u32  subParamA;           // 類別／槽位參數 A
    u32  subParamB;           // 屬性／效果參數 B
  }

  u8   flagA;                 // (+29)
  u8   flagB;                 // (+30)
  u32  extraDword;            // (+32) 寵物／徽章／公會標誌

  u8   accCount;              // 附加飾品／裝飾數
  accCount × {
    u32  itemId;
    u32  subParamA;
    u32  subParamB;
  }
}
```

---

## 5. `CSetPlayerOnPreparePacket`（`0x00438259`）

`CSlotStage::sub_4DA8AE`（準備室、聊天室、交易室的 S→C `103`）：直接串接 `CSetPlayerPacket` + `CSlotAccessoryPacket`，
中間無任何額外分隔位元組。

```text
CSetPlayerOnPreparePacket {
  CSetPlayerPacket     player;
  CSlotAccessoryPacket accessory;
}
```

---

## 6. `SlotAppearanceCompact`（`sub_4BA9D3`）

用於商場／MyInfo／對方衣櫃預覽（S→C `220, 221`）：

```text
SlotAppearanceCompact {
  // sub_4B9713
  u8   baseCount;
  baseCount × {
    u8   slotType;
    u16  val;
  }
  u16  charOrHeader;
  u8   flag;
  u16  itemListACnt;
  itemListACnt × u32 itemIdA;
  u16  itemListBCnt;
  itemListBCnt × u32 itemIdB;
}
```

---

## 7. `InventoryItem`（`sub_6190FB`）

背包與倉庫單筆道具結構（用於 S→C `191, 196`）：

```text
InventoryItem {
  u32    itemId;          // 商品／道具模板 ID (+0，供 sub_61C8CF / sub_604DAE / sub_606E15 比對)
  u8     equipSlot;       // 穿戴槽位 (+84：**`0xFF` (`-1`) 表示未穿戴**［`sub_6082BE` `L459868`］；`0..23` 表示裝備欄槽位！)
  u32    quantity;        // 數量或剩餘次數 (+96)
  str    customText;      // 巨集語音／稱號／附註文字 (+108)
  raw(8) expireDateOle;   // OLE Automation DATE (+144，IEEE-754 float64_LE，供 VariantTimeToSystemTime 解析)
  u32    remainHours;     // **剩餘小時數** (+176，非 DB uid！`v/24` 天 `v%24` 時［`L149253`］；`<=0` 或 `>=240000` 為永久且可市集上架［`sub_61CC01` `L478592`］)
  u8     extraFlag;       // 狀態旗標 (+188：`0`=正常、`2`=市集上架販售中)
}
```

---

## 8. `StockContainer`（`sub_5C91A7` + `CStockInfo` `0x0064E44D`）

交易室／獎勵箱道具清單（用於 C→S `100 (action=3)`、S→C `130`、`211`）：

```text
StockContainer {
  u32 lucci;
  u8  count;              // 若大於容器上限則清空
  count × {
    u32        itemId;
    SYSTEMTIME expireTime; // 16 bytes (8×u16 / raw(16))
  }
}
```

---

## 9. `RoomListEntry`（S→C `85` `sub_4E3583` / S→C `87` `sub_4E368A`）與 `RoomDeltaUpdate`（S→C `88` `sub_4E4C7C`）

### 完整房間項目（S→C `85` `'U'` `sub_4E37F7`→`sub_4E3583`；S→C `87` `sub_4E3830`→`sub_4E368A` 不含 `isPlaying` 與 `mapCode`）
```text
RoomListEntry_Battle {
  u16 roomId;             // 由外層 sub_4E37F7 (SC 85) / sub_4E3830 (SC 87) 讀取
  u32 roomKey;
  str title;
  u8  gameMode;
  u8  hasPassword;
  u8  isPlaying;          // [僅 SC 85 sub_4E3583；SC 87 sub_4E368A 固定設 0]
  u16 mapCode;            // [僅 SC 85 sub_4E3583；SC 87 sub_4E368A 固定設 255]
  u8  curPlayers;
  u8  maxPlayers;
  u8  statusFlag;         // (+39)
  u8  roomOption;         // (+24)
  u32 mapId;              // (+45)
  u8  extraFlag;          // (+42)
}
```

### 房間增量更新（S→C `88` `sub_4E5298` → `sub_4E4C7C`；移除房間為 S→C `89` `sub_4E3FA0` → `sub_4E3B2F`）
```text
RoomDeltaUpdate {
  u16 roomId;
  u32 roomKey;            // 須符合現有 roomKey
  u16 mask;
  // bit 0x0001: u8  curPlayers
  // bit 0x0002: u16 mapCode, u32 mapId
  // bit 0x0004: u8  maxPlayers
  // bit 0x0008: u8  isPlaying
  // bit 0x0010: u8  gameMode
  // bit 0x0040: u8  hasPassword, str title
  // bit 0x0080: u8  hasPassword, str title, u8 flagA, u8 roomOption, u8 flagB
}
```

---

## 10. `GameResultData`（S→C `151`，`sub_523C29` + `sub_444*`）

對戰結算主封包（支援 `CGOGameResultNew` 及其 6 個子類）：

### 標頭（`sub_442C83`）
```text
u8 winTeamOrType;   // (+983)
u8 resultFlag1;     // (+984)
u8 isDrawOrSpecial; // (+985)
u8 resultFlag3;     // (+986)
u8 resultFlag4;     // (+987)
```

### 單一玩家結算 `PlayerResult`（`sub_444A19`，共 8 槽 `i = 0..7`）
```text
u8 slotKind;  // 0 = 空槽（無後續）, 1 = 真人玩家, 2 = AI 電腦

// slotKind == 2 (AI):
u8  teamId;
u8  isWinner;
u8  rank;
u16 score;

// slotKind == 1 (真人):
u32 authKey;
u8  teamId;
u8  isWinner;
u8  rank;
u8  killCount;
u32 totalExp;
u8  levelUpFlag;
u32 totalLucci;
u16 gainedExp;
u16 bonusExp;           // 顯示上限 999
u16 gainedLucci;
u8  bonusFlags;         // bitmask（0x08 = ComboExpBonus 等）
// [if HasFlag(8) — TW v34 啟用]
u8  emblemFlag;
u16 statA;
u16 statB;
u32 extraDword;
// [if HasFlag(30) — TW v34 啟用]
u8  guildExpOrBonus;
// [if HasFlag(58) — TW v34 停用]
// u16 extraBonus (cap 999), u32 ex1, u32 ex2
```

### 模式差異（`CComponent` 工廠 `sub_5308FD` `L269891–269974`；`CGameStage` 分派 `L257488–257511`）

> **重要規則**：
> 1. **`isDraw != 0` 強制回落標準格式**：`L257492` 檢查 `*((DWORD*)sub_442D04(doc) + 2) != 0`（5 位元組檔頭第
>    3 個 `u8` =
> `isDraw`）；若非 `0`，**任何模式皆直接呼叫 `sub_444D0B`**，不讀模式附加欄位。
> 2. **全部固定 8 槽（`0..7`）**：`sub_444D0B` (`L68969`)、`sub_444D64` (`L69007`)、`sub_444E0C` (`L69063`)
> 與後處理迴圈 (`L257522`) 皆硬編碼 `i < 8`；10 槽天梯頻道的槽 `8..9` 永不寫入 `S→C 151`。

| 模式（`gameMode` / `CComponent` ID） | 解析函式 | 每槽附加（`slotKind == 1` 時） | 8 槽之後 |
|---|---|---|---|
| 一般 (`0`) / Kart (`1`) / 捉兔 (`4`) / 刺蝟 (`11`) / 定時炸彈 (`13`) / 練習 (`15`) / AI 對戰 (`16`) | `sub_444D0B` (`L68964`) | 無 | `sub_442C4E`（每 `slotKind==1` 槽 1 個 `u8`） |
| Bula / 塗鴉 (`2`) | `sub_444D3A` (`L68975`) | 無（僅複製客戶端本地 `a3` 陣列至 `this+1310`） | `sub_442C4E` |
| Event2004 (`3`) | `sub_444DC3` (`L69012`) | 無（僅掃描本地 `a3` 寫入 `this+1318`） | `sub_442C4E` |
| 生存模式 Survival (`10`) | `sub_444E0C` (`L69039`) | `u8` (`+1024+40*slot`), `u8` (`+1025+40*slot`) | `sub_442C4E` |
| 隊長模式 Captain (`12`) | `sub_444D64` (`L68988`) | `u8` (`+1026+40*slot`), `u32 killerSlot`（`+1308`，初始 `-1`/`0xFFFFFFFF`，命中顯示圖示 `24`） | `sub_442C4E` |
| 過關模式 StageClear (`14`) | `sub_444DED` (`L69028`) | 無 | `sub_442C4E` + `u32 stageClearTimeOrScore` (`+1309`) |

---

## 11. `CTypedPacket` 物件（經 `CMainWnd::sub_6341F4` → `dword_8D8EC4` 優先分派）

TW v34 全客戶端僅向 S→C 註冊表 `dword_8D8EC4` 註冊 **2 個** `CTypedPacket`（`73` `PUserInfoResult`、`186`
`PTimebombServer`；General 註冊表 `dword_92177C` 無任何註冊，恆 miss）；其餘 S→C opcode 皆走 `CMainWnd+180` → stage
**完整 vftable** `vtable[+184]` 分派（見 `01` §8）。其數值讀取器 `sub_43732D(this, dst, N)` 呼叫
`R_raw(pkt, dst, N)`，因 `N ∈ {1, 2, 4}`，線路位元組與 `R_u8 / R_u16 / R_u32` 完全相同；字串讀取器
`sub_437311` 呼叫
`R_str`。

### 11.1 `PUserInfoResult`（S→C `73` / `0x0049`，`0x004374A5`）
```text
u32 found;                  // (+9) 0 = 查無此玩家（封包結束）
// [if found != 0]
u32 queryType;              // (+7) 1 = 查詢自己
// [if queryType == 1]
u8  playerIdx;              // (+8)
str userName;               // (+17)
u8  gender;                 // (+35)
str field109;               // (+109)
str field103;               // (+103)
u8  flag102;                // (+102)
// [if IsNation(4) CN — TW v34 停用!] str cnField78;
u32 f36, f37, f38;          // 經驗／勝／敗等戰績
u32 f41, f42, f43;          // 等級／平／殺等
u8  onlineState;            // (+345 B)
u32 channelId;              // (+87)
str channelName;            // (+88)
u16 roomId;                 // (+94)
str roomTitle;              // (+95)
u32 f101, f46;
u8  f47;
u32 f48, f49, f50, f51, f52, f53, f54; // 7 × u32 延伸統計
// [if HasFlag(8) — TW v34 啟用] 固定 10 組徽章／模式記錄
10 × { u32 a; u8 b; u32 c; }
u32 f39, f40;
str region;                 // (+115)
u16 f121;
str str11, str23, str29;    // 簽名／信箱／自介等
u32 f44, f45, f84, f85;
u8  f86;
u32 hasCouple;              // (+122)
// [if hasCouple != 0]
u32 coupleF123, coupleF124, coupleF125, coupleF126;
u32 f10, f127;
u8  f128;
str str129;                 // 情侶暱稱／稱號
u32 f135;
str str136, str142;         // 公會名稱／職稱等
// [if HasFlag(30) — TW v34 啟用]
u32 guildId;                // (+149)
u32 guildMark;              // (+150)
```

### 11.2 `PTimebombServer`（S→C `186` / `0x00BA`，`0x0043852F`）
```text
u32 subType;                // (+28)
// [if subType == 2 || subType == 3]
u32 param;                  // (+32)
```

---

## 12. 伺服器內嵌 `GuildBrief` 與 `GuildDetail`

### `GuildBrief`（S→C `292, 293`：`sub_5AC6F9` / `sub_5AC8D6`）
```text
u32 guildId;
str guildName;
str masterName;
u8  joinMode;     // +0x34: 0=PrivateGuild, 1=PublicGuild
u16 minLevel;     // +0x54: "%d Above" (CA.exe L382074 / L382954)
u32 memberCount;  // +0x38: "%d" 人數欄 (CA.exe L382047 / L382955)
str intro;        // +0x3C
u32 points;       // +0x58
u32 rank;         // +0x5C: "%d" (CA.exe L382147)
u16 guildTier;    // +0x60: 1-based GuildGrade(tier - 1)
```

### `GuildDetail`（S→C `306`：`sub_5B78E7` / `sub_5C0586`）
```text
u32 guildId;
str guildName;
str masterName;
str intro;
u8  joinMode;     // 0=PrivateGuild, 1=PublicGuild
u32 memberCount;  // +2272: "%d / %d" numerator (CA.exe L392118)
u16 minLevel;     // +2276: "%d Level Above" (CA.exe L392212)
str notice;       // +2328: CGuildInfoDlg edit box (CA.exe L391712)
u32 points;       // +2376
u16 guildTier;    // +2384: 1-based GuildGrade(tier - 1) (CA.exe L392097)
u32 guildMark;    // +2380
u32 memberLimit;  // +2392: "%d / %d" denominator (CA.exe L392118)
```

### `GuildMember`（S→C `297, 301, 302`：`sub_5B591F` / `sub_5BB834` / `sub_5BB9A0`）
```text
str userName;
u32 levelOrExp;
str gradeName;
u32 contribution;
u8  isOnline;
str lastLoginOrNote;
```

---

## 13. `SmartStream` 資源檔封包格式

以下封包皆以 `R_stream`（`u32 len` + `raw(len)`）傳輸 `ssi1` zlib 壓縮流（格式詳見 `01_TRANSPORT_AND_CRYPTO.md`
§7）：

| S→C Opcode | 處理函式 | 是否有前導 `u8 needUpdate` | 用途 |
|---|---|---|---|
| `1` | `sub_660D5A` | 是（`0`=無需更新，TW 為單流） | `multisvr.ssd` 登入伺服器端點表（**非** `filterstr.ssd`！） |
| `2` | `sub_65814A` | 是（`1`=後接 stream） | `csysstr.ssd` UI 系統字串表 |
| `10` | `sub_65CE39` | 是（`1`=後接 stream） | 伺服器／頻道清單表 |
| `11` | `sub_5D3AB8` | 否（直接 stream） | 登入頁公告／活動視窗；伺服器於登入成功時主動送出（見 `05_SC_CONNECT_AND_COMMON.md`） |
| `51` | `sub_64F1EA` | 是（`1`=後接 stream） | `filterstr.ssd` 髒話／敏感字過濾表 |
| `61, 64` | `sub_61D6AF` → `61C007` | 否（直接 stream） | 商品主目錄（`FxItem`：`u16 count` + `count × (u32 itemId[+8], u8 cat[+20], str resKey[+32], u32 attr1[+56], u32 attr2[+68], u32 qty[+80], str dispName[+92], u16 minLv[+116], u8 cur[+140], u8 marketable[+168])`；`cat=34` 檢 `+56==0\|1`、`cat=10` 檢 `+68∈{1,4,6,7}`、`cat=20` 檢 `+68∈{0,1}`） |
| `65` | `sub_4DB594` → `6182B2` | 否 | `fxstock.ini` 商場庫存／分類表（對應 `C→S 280`；`u16 count` + `count × ShopItem(sub_60C05D)`，經 `sub_60C3AB` → `sub_60B8BE`［主分頁 `0..4,6`］+ `sub_60B9BE`［子分頁］分入 `shelf[2]`［`0=Cash, 1=Lucci`，子陣列大小 `[8,3,5,7,7]`，`sub_617DFD`］） |
| `66` | `sub_4DB677` → `61852D` → `60B846` | 否 | `packagemap.ini` 商場禮包表（對應 **`C→S 258`**；`u16 count` + `count × (u32 pkgShopId, u32 childShopId, u32 repeatCount, u32 flags)`；須非空使 Adler-32(`seed=0`) ≠ `0`，否則 `sub_6186BD` 每次重抓） |
| `67` | `sub_657DDC` | 是（**`HasFlag(37)` TW=停用**） | 額外字串表 |
| `192` | `sub_4BBE30` | 是（`1`=後接 stream） | `fxdynimginfo.ssd` 動態公告圖快取（`dword_8D2A28`） |
| `201` | `sub_4DB5DB` → `6183F4` | 否 | `stringtable.ini` 商場字串表（對應 `C→S 282`；`u16 count` + `count × (u32 stringId, str text)`；須非空使 Adler-32(`seed=0`) ≠ `0`，否則 `sub_61875C` 每次重抓） |
| `206` | `sub_50BED9` | 否 | 地圖清單與設定表（`dword_8D18A8`） |
| `207` | `sub_5515D9` | 否 | 怪物／NPC／關卡資料表（`u16 cnt`, `cnt × (u32, u32, u32, str)`） |
| `255` | `sub_58739C` → `610661` → `60C05D` | 內嵌 | 轉蛋／抽獎單筆 `ShopItem`（21 欄無條件：`u32 shopId[+8], u8 cat[+20], str name[+32], u16[+80], u16[+92], u32 baseId[+104], u32 qty[+116], str desc[+128], u32 salePrice[+152], u32 listPrice[+164], u16 levelLimit[+176], u8 levelCmpMode[+188](0=min,1=max), u16 dailyLimit[+200], u16 durationHours[+212], u16[+224], u32 sortOrder[+236→+356], u8 eventType[+248](101=free), u8 currencyTab[+260](0=Cash,1=Lucci), u32[+272], u16[+284], u32 shopFlags[+296]`） |

---

## SmartStream 表補註：`206` 地圖清單表欄位序與客戶端可見性閘門

**S→C `206` 地圖目錄 entry 欄位序**（`sub_50BBA1` 讀序＝本服 `encodeMapListStream` 寫序；236-byte entry）：

```text
u32  id;            // +0
u8   themeType;     // +4  客戶端可見性 tier（非圖形 theme；圖形 theme 走 themeFile）——sub_50BADE 只保留
                    //     entry+4 == CDynamicMapMan+72（帳號權限桶；一般帳號==0，sub_5093F0 設置，
                    //     僅 entry+228==1 時有 premium/GM bypass）；非 0 即整個 entry 對一般帳號隱藏
str  name;          // +8..+79（inline 固定長）
str  desc;          // +80..+151（inline 固定長）
u8   flagA;         // +152  sub_509870：值 ∈ {1,5,6,7} 時繞過 MapGroupVisible registry 閘門
                    //     （sub_50AF68；全新安裝所有群組皆 hidden ⇒ 無 non-zero bypass 則永遠空白）。
                    //     本服送 1（不觸發 sub_5099B6／sub_5096C1 premium/special 檢查，且
                    //     CPrepareStage 起戰前驗證路徑 `!sub_509870` 為真時跳過 maxPlayers 比較）
u8   flagB;         // +153  子型別；110/180/245 為特殊（sub_5099DC）；本服送 0（sub_5098DB 要求 +153==0）
str  fileName;      // +156  Map/<fileName>
str  themeFile;     // +180  Map/<fileName>Newmap_Icon 等（select-screen 圖示來源）
u8   reqLevel;      // +204  0 = 無等級需求
u8   enabled;       // +205  sub_50983F —— sub_50A11E 正常大廳可見性閘門：==0 時無條件拒絕 entry
u32  rgbColor;      // +208
u8   modeFlags;     // +212  本服全 0；derived +228 = (modeFlags/10==1) ? 1 : 0（sub_50BADE bypass 用）
u8   minPlayers;    // +213  sub_50A11E 亦要求 != 2
u8   maxPlayers;    // +214
u32  z34;           // +216  恆 0
u8   b35;           // +220  恆 0
u32  z36;           // +224  恆 0
//     +228 u8 derived(modeFlags/10==1)；+232 theme 資源 handle（由客戶端自行裝入）
```

> **實測教訓（2026-12-14，`#167`）**：TW v34 全新帳號在選地圖畫面呈現**整個清單空白**的根因＝此 entry 三處同時為 0：`themeType: 1..10`（tier 不符 → `sub_50BADE` 整列剔除）、`+152 flagA: 0`（無 MapGroupVisible bypass）、`+205 enabled: 0`（`sub_50A11E` 硬性拒絕）。修復＝`DEFAULT_MAPS` 12 筆 `themeType` → `0`、`encodeMapListStream` `+152` → `1`、`+205` → `1`（`+153`／`+204` 維持 0）。空 `Fx.idd` **不是**成因（清單繪製不依賴 `Map/*` 圖素；該檔僅進入地圖時需要）——`Fx.idd.zip` 已隨附於 repo 供離線稽核與實機解壓。

---

## SmartStream 表補註：`10` 伺服器／頻道清單表欄位序

**S→C `10` 頻道大項目的欄位序**（`sub_65CCC7` 讀序＝本服 `encodeChannelListStream` 寫序）：

```text
str  name;          // 頻道名（CP950）
u16  capacity;      // 頻道容量（Square 頻道送 Square 容量）→ CChannelInfo+36884（sub_4C1229）；
                    // 選服格人數條 = 6 × (S→C 12 佔用數) / capacity + 1，佔用數 ≥ capacity 時格子停用（灰），
                    // 且 sub_4C1457 進入檢查：佔用數 > capacity → TooManyUser 對話框。內部 channel id 不上 wire——
                    // C→S 5／S→C 7 用 selectionGroup＋同組零起始序號（sub_65D050 反查）
u8   channelType;   // sub_62132B（43..71 對戰、128 交易/聊天、1/10 一般、50/51 16+、80/81 擂台、120/121 競賽）
u8   selectionGroup;// stored 值；可進入頻道必須為 18（客戶端格繪製要求 stored==18；sub_65D027 讀取時映為 10）
u16  community;     // 社群限制（預設 0）→ CChannelInfo+73748（受保護值，sub_4C1255）；
                    // sub_4C1457 進入檢查：低 byte == 0（任何人可進／無差別）或 == 玩家單一社群 byte
                    // （sub_662573；玩家無社群或多於一個時為 0）方可進入，否則彈 MustMatchCommunity
                    // 「只有屬於同一個頻道才能進入喔！」對話框
u8   subTypeA;      // 目前恆送 0
u8   subIdx;        // 選服分頁籤槽位（0=新手/1=自由/2=段位/3=特殊/4=活動）；客戶端只在相同槽位的分頁籤顯示此頻道
u8   flag1;         // minLevel clamp u8（sub_4C1305 對戰類頻道等級檢查；本服送 minLevel）
u8   flag2;         // maxLevel clamp u8（同上；本服送 maxLevel）
u16  minLevel;
u16  maxLevel;
u8   flag3;         // 目前恆送 0
u8   flag4;         // 必須為 0 才會被列入任何分頁籤
```

S→C `12`（`sub_65D0EF`）送 `u16 chCnt, chCnt × u16 occupancy`（本服鉗制 0..127）→ 寫入各頻道 CChannelInfo+24596
（受保護值，`sub_65CFDB`；ctor 初值 −1＝未知佔用），供人數條／TooManyUser 檢查使用。

客戶端解析時的改寫規則：`subIdx ∈ [5,9] 且 stored selectionGroup == 10` → `selectionGroup = 18、subIdx %= 5`。
詳見 `05_SC_CONNECT_AND_COMMON.md`「頻道 SmartStream」過濾鏈說明。
