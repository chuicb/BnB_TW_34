# 10 — Pack Archive 與客戶端資源二進位格式規格書

> **Phase 173 更正：** 下列歷史紀錄中若把 SC 173／182 寫成 `(allocated ItemAttr ID, incoming box ID)` 或將 CS
> 134
> 類型界限定為 250，均已被 client sender/receiver 比對推翻；正確為 `(itemType <116, allocated boxId <250)`，見
> `../SERVER_AUDIT.md` 第 27–28 項。

> **Phase 169 更正：** 以下歷史稽核紀錄若將 CS 122 接到 SC 184、CS 124 接到 SC 149，或將 CS 129 視為 SC 157
> packed-slot，
> 均已被新證據推翻。現況及伺服器端權威競速／地面邊界驗證，請以 `../SERVER_AUDIT.md` 第 21 項及封包文件為準。

本文件完整記錄 Crazy Arcade / 爆爆王 **TW v34** 客戶端三組封裝資源檔（`Fx`、`CharTE`、`EmoTE`）、巢狀 `PACK0001`
（
`CharTE/IDDX/*`）、自研 `CDataI16` v2 Sprite RLE 影像、zlib 縮圖（`Etc/*_mm`）、完整
`Map/*` 二進位關卡與 `<mapscript>`、
`TileInfoList` 52-byte 磚塊屬性、`Attr/*` 數值表、
`ObjectTable/*` 動畫狀態機、本地化字串表、Ogg Vorbis 音訊、`*.ssd` 與
`Cx*.fft` 點陣字型之精確位元組規格。

所有結構均由 **`CA.exe`** / **`CA.exe.c`** 反編譯碼逐行確認，並透過
`server/src/crypto/{packArchive,packSubformats,spritePng}.ts` 對全部 **`12,351`** 個真實檔案（`259,322,466 B`
/ `247.31 MiB`）執行單趟全量驗證，**0 錯誤、100% 精確解析至 EOF**。

---

## 1. 封裝檔總覽與掛載優先序

`CA.exe` 於啟動時透過 `sub_6282FE`（`CA.exe.c:489205..489259`）依序掛載三組 `.idx` / `.idd`；查詢函式 `CPackSysMan`
（
`CA.exe.c:679630..679714`）採**反向掃描**（後掛載優先，覆蓋順序：`EmoTE` → `CharTE` → `Fx`）。額外動態補丁
`.pak` 由
`CA.exe.c:544955..545019` 掛載；開發期磁碟路徑對映位於 `sub_6FCC80`（`CA.exe.c:680055..680254`）。

| Pack | `.idx` 金鑰 (`u32`) | `.idx` 大小 (B) | `.idd` 大小 (B) | 版本 | 條目數 | 目錄數 | 加密條目數 | 備註 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| **`Fx`** | `0x719CAB30` | `206,159` | `113,797,734` | `v15` | `5,115` | `74` | `574` | Repo 以 `Fx.idd.zip` 保存（`55,842,578 B`，CRC `0x517eadd3`，`2009-06-05 10:13:36`）；`570` `Map/*` + `3` `Attr/*` + `1` `ObjectTable` |
| **`CharTE`** | `0x05B201FC` | `187,784` | `58,602,212` | `v15` | `3,695` | `9` | `1` | 含 `12` 個巢狀 `PACK0001`（`IDDX/*`）與 `ObjectTable/CharTEObjectTable` |
| **`EmoTE`** | `0x05B201FC` | `157,672` | `86,922,520` | `v15` | `3,541` | `7` | `1` | 含 `18` 個 `Wave/*`（`Wave/Fanfare014` 為 `0 B`）與 `ObjectTable/EmoTEObjectTable` |
| **合計** | — | `551,615` | `259,322,466` | `v15` | **`12,351`** | `90` | **`576`** | 0 間隙、0 重疊、全純 ASCII、`_mbsicmp` 排序、`576` 組唯一條目金鑰 |

- **跨 Pack 同名碰撞（唯 1 筆）**：`Icon/Set_defaulticon`（`Fx` `2,950 B` ≠ `EmoTE` `2,157 B`；
  因反向掛載實際由 `EmoTE` 勝出）。
- **防竄改雜湊**：`sub_62697F`（`CA.exe.c:487691`）對 `Fx.idx` / `Fx.idd` 執行全檔完整性檢驗。

---

## 2. `.idx` 索引格式與加解密演算法

### 2.1 `.idx` 解密 — `sub_6FBE50`（`CA.exe.c:679330`）

32-bit Little-Endian **明文回授（plaintext-feedback）XOR-CBC**，初始 `prev = packKey`：

```text
for i in 0 .. floor(len / 4) - 1:
    plain[i] = cipher[i] ^ prev
    prev     = plain[i]
for j in 0 .. (len % 4) - 1:
    out[4*n + j] = in[4*n + j] ^ ((prev >> (j * 8)) & 0xFF)
```

### 2.2 `.idx` 二進位結構（v15 vs v0）

| Offset | Type | 欄位 | 說明 |
|---:|---|---|---|
| `0` | `u32` | `d0` | `0` 表示新格式（讀取 `version`）；`!= 0` 表示舊版 `v0`（`d0` 即為 `entryCount`，無 `crc` 欄位） |
| `4` | `u32` | `version` | TW v34 三檔皆為 `15`（`0x0F`） |
| `8` | `u32` | `entryCount` | 條目總數（12-byte 檔頭，非 8-byte） |
| `12..` | repeat | `entry[i]` | `u32 nameLen`, `char name[nameLen]` (ASCII/CP950, 無 `\0`), `u32 offset`, `u32 size`, `u32 key`, `u32 crc`（v0 省略 `crc`） |

### 2.3 `.idd` 條目解密 — `sub_6FBEE0`（`CA.exe.c:679391`）

當 `entry.key == 0` 時為未加密明文；否則採**多項式明文回授 XOR-CBC**（全部 `mod 2^32`）：

```text
out[0] = entryKey ^ in[0] ^ 0x9C6C95CE
for i in 1 .. floor(len / 4) - 1:
    poly   = (i * i * (i + 966) * (i + 2020)) & 0xFFFFFFFF
    out[i] = out[i - 1] ^ in[i] ^ poly ^ 0x9C6C95CE
for j in 0 .. (len % 4) - 1:
    out[4*n + j] = in[4*n + j] ^ ((prev >> (j * 8)) & 0xFF)
```

> **重要**：尾端 `len & 3` 零散位元組**必須**以最後一個明文 dword 的低位元組 XOR（否則 `Attr/MapGroup` 等非 4
> 倍數檔案尾字會亂碼）。

### 2.4 CRC-32 檢驗 — `sub_6F2400` / `CPackData::Load`（`CA.exe.c:669910`, `680517..680566`）

- 演算法為 Nexon 自訂 MSB-first CRC-32（與 PNG IEEE 802.3 反射式 CRC-32 不同），初始種子為 `entry.key`，
  對**解密後明文**計算。
- 若 `entry.crc == 0` 則略過；`entry.crc == 1` 為客戶端哨兵值（匹配 `actual <= 1`）。
- 失敗錯誤字串：`"Kikutake-Chandra-Kirpichov's On-flow Algorithm Crashed!"`。

---

## 3. 全量檔案分類統計（`Fx.idd` + `CharTE.idd` + `EmoTE.idd`）

| 類別 | `Fx` | `CharTE` | `EmoTE` | 合計 | 說明 |
|---|---:|---:|---:|---:|---|
| **Sprite v2 (`CDataI16`)** | `3,678` | `3,682` | `3,522` | `10,882` | 另加 `570` 個 `_mm` 縮圖後合計 **`11,452`** 個 Sprite v2 |
| **zlib 縮圖 (`Etc/*_mm`)** | `570` | `0` | `0` | `570` | 與 `570` 張 `Map/*` 1:1 對應，解壓後為 `bgr24-rle` Sprite v2 |
| **加密地圖 (`Map/*`)** | `570` | `0` | `0` | `570` | `569` × `15×13` + `Map/Square01` `49×37`，全為 `ver=1000` |
| **Ogg Vorbis 音訊** | `258` | `0` | `17` | `275` | `Fx`: `55` `MP3/*` (`16.92 MiB`) + `203` `Wave/*` (`3.91 MiB`)；`EmoTE`: `17` 非空 + `1` 空檔 |
| **JFIF JPEG (`CAStage/*`)** | `25` | `0` | `0` | `25` | 標準 `FF D8 FF` JPEG 影像 |
| **巢狀 `PACK0001` (`IDDX/*`)** | `0` | `12` | `0` | `12` | 雙段 zlib（`.idx` + `.idd`） |
| **加密屬性表 (`Attr/*`)** | `3` | `0` | `0` | `3` | `BomberAttr`, `ItemAttr`, `MapGroup` |
| **加密物件表 (`ObjectTable/*`)** | `1` | `1` | `1` | `3` | `ObjectTable`, `CharTEObjectTable`, `EmoTEObjectTable` |
| **特殊 XML / 文字 / 語系檔** | `7` | `0` | `0` | `7` | `TileInfoList`, `ClientString`, `FxLang`, `Credit`, `Contract`, `Help`, `XML/init` |
| **殘留 `Thumbs.db` (OLE2)** | `3` | `0` | `0` | `3` | `SelectServerStage`, `Square`, `Tutorial`（共 `415,744 B`） |
| **空檔 (`0 B`)** | `0` | `0` | `1` | `1` | `EmoTE:Wave/Fanfare014` |
| **總計** | **`5,115`** | **`3,695`** | **`3,541`** | **`12,351`** | **100% 分類覆蓋，0 未知檔案** |

---

## 4. `CDataI16` Sprite v2 與 `Etc/*_mm` 縮圖格式

對應反編譯：`CA.exe.c:683555..683674`（GDI 載入器 → `sub_6F44F0`）、`CA.exe.c:685015..685134`（`CDataI16` → `sub_6FADE0`
）。

### 4.1 `Etc/*_mm` zlib 封裝（`CA.exe.c:680515..680527`）

`CPackData::Load` 只要檔名包含 `"_mm"`（PE `0x008021EC` = `0x006D6D5F`）即先剝除 8-byte 檔頭並以 zlib 解壓：

```text
[u32 compSize][u32 uncompSize][u8 zlibData[compSize]]  ->  Sprite v2 (length == uncompSize)
```

### 4.2 Sprite v2 容器結構

| 區塊 | 格式 | 說明 |
|---|---|---|
| **Header (`16 B`)** | `u32 frameCount`, `u32 version (=2)`, `u32 atlasCount`, `u32 reserved` | `reserved` 常殘留打包機 WinXP 堆疊指標（如 `0x7C93D9DA`） |
| **Atlas 尺寸表** | `atlasCount × (u32 height, u32 width)` | **注意：`height` 在前、`width` 在後！**（`sub_6F44F0(dst, 3*v17[1], src, v17[1], v17[0])`） |
| **Frame 描述表** | `frameCount × 48 B` (`12 × i32`) | `[0] hotX, [1] hotY, [2] flag (-1), [3] atlasIdx, [4] left, [5] top, [6] right, [7] bottom, [8] canvasW, [9] canvasH, [10] trimX, [11] trimY` |
| **Atlas RLE 資料** | `atlasCount × (u32 dataLen, u8 rleData[dataLen])` | `dataLen == 0` 表全透明空 Atlas（共 `6,241` 個） |

### 4.3 RLE 像素位元組碼 — `sub_6F44F0` / `sub_6F8BA0` / `sub_6F7030`

判斷 `rleData[0] & 0xC0`：
- **`== 0xC0`（`bgr24-rle`，`Fx` 全部 `9,356` 個非空 Atlas）**：跳過首 byte `0xC0`，每像素
  **3 bytes (`B, G, R`)**，
  `alpha = 255`（`sub_7017A0(&out, v4[2], v4[1], v4[0])`）。
- **`!= 0xC0`（`rgb565-rle`，`CharTE` `68,850` + `EmoTE` `10,074` = `78,924` 個非空 Atlas）**：從 offset `0`
  開始，每像素 **`u16le` RGB565**，依 `sub_71B7B0`（`CA.exe.c:705507`）高位補齊展開：
  ```text
  r = (px >> 8) & 0xF8;  r += r >> 5
  g = (px >> 3) & 0xFC;  g += g >> 6
  b = (px & 0x1F) << 3;  b += b >> 5
  ```

每筆 RLE 標籤 `tag = *p++`（逐列解碼，`x == width` 時歸零換列至 `y == height`）：

| `tag` 範圍 | 語意 | 像素數 `cnt` | 後續位元組 |
|---|---|---:|---|
| `0x80..0xBF` (`tag & 0x80`) | **透明跳過**（`RGBA = 0,0,0,0`；客戶端色鍵 `RGB(255,0,255)`） | `tag & 0x3F` | `0 B` |
| `0x40..0x7F` (`tag & 0x40`) | **重複填色**（RLE run） | `tag & 0x3F` | `1 × bpp` (`3 B` 或 `2 B`) |
| `0x00..0x3F` | **原始像素**（literal run） | `tag` | `cnt × bpp` |

> 全庫驗證：**`11,452 / 11,452` OK**（`125,857` 影格、`94,521` Atlas、`0` 失敗）。實作見 `server/src/crypto/spritePng.ts`
> 。

---

## 5. `Map/*` 完整二進位格式（`570/570` 精確至 EOF）

對應反編譯：`sub_52CD14`（`CA.exe.c:266481..266759`）、隨機掉落 `sub_60967B`（`CA.exe.c:460940`）。

| 順序 | 區塊 | 二進位結構 | TW v34 實測統計 |
|---:|---|---|---|
| 1 | **Header (`76 B`)** | `19 × u32`（`ver>=1000`）：`[0] version(1000)`, `[1] teamCount`, `[2] perTeam`, `[3] width`, `[4] height`, `[5] spawnCount`, `[10] extraTimerMs`, `[11] hurryUpMs`, `[12] suddenDeathMs`, **`[13] mode`**（`0`=標準 `510`, `1`=Kart `18`, `2`=Bula `26`, `3`=Event `5`, `4`=Rabbit `11`） | 舊版 `ver<1000` 為 `16×u32`；部分保留 dword 含未初始化 WinXP 記憶體 `0x010EF5CC, 1, 0x7C9400B8` |
| 2 | **出生點** | `spawnCount × (u32 x, u32 y)` | 單位為格座標 |
| 3 | **額外矩形** | `u32 extraCount` + `extraCount × (i32 x0, y0, x1, y1)` | 全庫皆為 `0` |
| 4 | **磚塊網格** | `(width * height) × (i32 groundObjIdx, i32 blockObjIdx)`（row-major `y * width + x`） | 索引指向 `Fx:ObjectTable/ObjectTable`（`-1` 表空）；`569` 張 `15×13` + `Square01` `49×37` |
| 5 | **隨機掉落覆寫** | `u32 dropCount` + `[u32 len, cstr name, u32 weight]*` | 合計 **`6,812`** 筆 |
| 6 | **掉落率與固定道具** | `u32 dropRatePct` + `u32 fixedCount` + `[u32 len, cstr name, u8 x, u8 y, u8 prob]*` | `dropRatePct`: `100` (`544`), `60` (`15`), `70` (`11`)；固定道具合計 **`3,852`** 筆（**3 B/筆**） |
| 7 | **巡邏路徑 (`this+96`)** | `u32 pathCount` + `[u32 ptCount, ptCount × (u32 x, u32 y)]*` | 合計 **`71`** 條（`26` 張 `Bula*` + `EventForest00` / `EventPatrit00`） |
| 8 | **模式 NPC / 鬼魂** | `u32 npcCount` + `[u32 len, cstr name, u8 x, u8 y, u32 param0, u32 param1, u32 pathIndex]*` | 合計 **`112`** 筆（字串後 **`14 B`/筆**，如 `OuterSoul`、`InnerSoul`） |
| 9 | **內嵌腳本 XML** | `u32 scriptLen` + `u8 cp949Xml[scriptLen]` | **`213`** 張含 `<mapscript>` |

- **5 組位元組完全相同地圖**：`Camp07 == Hidden01`、`forest21 == Hidden03`、`Hidden02 == PangLand15`、
  `Monster45 == Monster92`、`Ocean26 == Ocean99`。
- **`<mapscript>` 類型分布（213 張）**：`StageClearScript` (`154`)、`RabbitCatchScript` (`11`)、
  `GlobalScript` (
  `2`)、`SquareScript` (`1`)、`TutorialScript` (`1`) 等；常見觸發器 `Default` / `BomberDie` / `Die` /
  `BomberLocked` / `SelfLocked` / `SelfReleased`；高頻動作 `say` (`7,981`)、`setState` (`4,229`)、`pattern` (
  `3,813`)、`wait` (`3,468`)、`playAnim` (`2,765`)、`move` (`1,753`)、`attack` (`1,694`)、`turn` (`1,408`)、
  `createObj` (`642`)。

---

## 6. `TileInfo/TileInfoList` 52-byte (`0x34`) 結構

封裝：`[u32 xmlByteLen][XML]`（`252,683 B`，**`1,589`** 筆 `<Tile Name="..." Data="<104 hex>" />`）。由
`sub_64E00E`（`CA.exe.c:523780`）將 104 字元十六進位轉回 52-byte 結構：

| Offset | Type | 欄位 / 函式 | 語意 |
|---:|---|---|---|
| `+0` | `i32` | `kind` | `0` = 地面 (`CGOTileGround`), `1` = 不可破壞靜態障礙, `2` = 可破壞方塊, `3` = 可穿越草叢 (`CGOTilePassable`) |
| `+4` | `i32` | `widthTiles` (`sub_52652F`) | `kind < 2` 時佔地寬度格數；`kind 2/3` 固定為 `1` |
| `+8` | `i32` | `heightTiles` / `isMovable` (`sub_52654B`) | `kind < 2` 時佔地高度格數（由 `(x, y)` **向上 `y-h+1..y`、向右 `x..x+w-1`** 展開）；`kind == 2` 時 `0` = **`CGOTileFixedBox`**（例 `BoxOrange`）、`!= 0` = **`CGOTileMovableBox`** 可推箱（例 `BoxGray`） |
| `+12` | `i32` | `subFlag` (`sub_5264B6`) | `kind == 1` 時回傳之旗標 |
| `+20..+23` | `u8[4]` / `i32` | `edgeFlags` (`sub_5264D5`) / `groundParam` | `kind == 1` 為 4 方向邊界旗標；`kind == 0` 時 `-1` 為預設地面候選 |
| `+24` | `i32` | `solidGround` / `passableFlag` | `sub_52649A` 阻擋判定：`kind == 1 \|\| kind == 2 \|\| (kind == 0 && d[6] != 0)`；`kind == 3` 由 `sub_5264B6` 回傳 |
| `+32..+43` | `u8[12]` | *(編輯器未初始化殘留)* | 常見 Win32 指標 `0x011DCCE8` / `0x0041378E` |
| `+40` | `u8` | `isLapTile` (`sub_5298E8`) | `kind == 0 && byte[40] != 0` → `CGOTileLap`（賽車終點/圈數線） |
| `+42` | `i16` | `specialGround` (`sub_526512`) | `kind == 0 && i16[21] >= 10000` → 特殊地面（輸送帶／冰面／機關） |

---

## 7. `ObjectTable/*`、`Attr/*` 與其他子格式

### 7.1 `ObjectTable/*`（`4,239 / 4,239` 葉節點連續驗證通過）

- **目錄表**：`u32 entryCount`, `entryCount × (u32 nameLen, cp950 name, i32 offset)`（`offset == -1`
  表示目錄節點）。
- **葉節點動畫狀態機（自 `offset` 起）**：
  ```text
  u32 stateCount
  repeat stateCount:
      u32 stateNameLen,  cstr stateName
      u32 spritePathLen, cstr spritePath
      u32 stepCount
      repeat stepCount:
          u32 frameIndex
          i32 delayTicks
  ```
- **實測統計**：`Fx` `1,944` (`88` 目錄 / `1,856` 葉，`4,920` 狀態 / `24,576` 步)、`CharTE` `726` (`6` / `720`，
  `2,096` / `11,026`)、`EmoTE` `1,668` (`5` / `1,663`，`1,870` / `44,205`)；合計 **`4,239` 葉、`8,886` 狀態、
  `79,807` 步**。

### 7.2 `Attr/*` 加密數值表

- **`Attr/BomberAttr`**（`912 B`，`CA.exe.c:522707`）：`16` 名角色屬性（`tier 3` 對應欄位 `20+`）。
- **`Attr/ItemAttr`**（`8,569 B`，`CA.exe.c:462487`）：`dropRate=60`、`12` 種座騎／船隻 + 自 offset `631` 直至 EOF 的
  **`116`** 個戰鬥道具（無 `itemCount` 欄位，權重總和 `12,928`）。
- **`Attr/MapGroup`**（`663 B`）：`PraticeMapGroup` (`45`)、`LadderMapGroup` (`6`)、`ReBirthMapGroup` (`2`)。

### 7.3 文字、XML 與 `Etc/FxLang` (`ISTF` v1)

- **`ClientData/ClientString`**（`597,795 B`）：`u32 byteLen` + CP950 XML，共 **`4,920`** 筆 `<Elem>`（
  `LangID=1028`；註：`key="Above"` 使用 `<string xml:space="preserve"> </string>`）。
- **`XML/init`**（`117 B`）：`u32 byteLen` + `<init>`（`nation="taiwan"`, `couple="1"`, `quest="1"`）。
- **`Etc/FxLang`**（`53,836 B`，精確至 EOF）：
  - Header (`32 B`)：`"ISTF"` + `u32 version(1)` + `u16 flags(31)` + `u16 lcidCount(4)` +
    `4×u32 lcids [1028, 1041, 1042, 2052]` + `u16 primaryLcid(1042)` + `u16 secondaryLcid(2052)`。
  - Body：群組
    `[u16 gLen, ascii, u16 subCnt, [u16 sLen, ascii, u16 entCnt, [u16 kLen, ascii, (u16 lcid != 0 ? u16 byteLen + utf16le[byteLen] : break)*]]]`
    ；含 `1` 群組 `General` / `1` 子群組 `General` / **`579`** 鍵（`0x0412` 韓文 `460`、`0x0804` 簡中 `457`）。
- **純文字（無長度前綴）**：`StageCredit/Credit`（`13,512 B`, CP949）、`NoticeImg/Contract`（`11,434 B`, CP950）、
  `Help/Help`（`2,116 B`, CP949）。

### 7.4 `PACK0001` 巢狀封裝（`CharTE/IDDX/*`，`CA.exe.c:543810`）

共 **`12`** 檔，100% 精確至 EOF：

```text
[char magic[8] = "PACK0001"]
[u32 idxCompSize][u32 idxUncompSize][u8 zlib(encIdx)]   // encIdx 以 0x05B201FC (sub_6FBE50) 解密為 v15 .idx
[u32 iddCompSize][u32 iddUncompSize][u8 zlib(rawIdd)]
```

### 7.5 外部伴隨檔（`*.ssd` 與 `Cx*.fft`）

- **`*.ssd`（`ssi1` + zlib）**：
  - `multisvr.ssd`（`74 B`）：offset `3` 起為 `16 × 7 B`（`4B IP + u16 port + 1B flag`），尾端 `0x00`，對應
    `210.208.92.71..78:3838/3848`。
  - `fxdynimginfo.ssd`（`166 B`、`8` 條路徑）、`filterstr.ssd`（`173 B`）、`csysstr.ssd`（`81 KB`）。
- **`CxUni*.fft`**（`CxUni`, `CxUniBold`, `CxUniGulim`, `CxUniGulimBold`）：均為 **`2,949,107 B` 雙平面 UCS-2
  點陣字型**（非交錯單筆 45 B，而是兩個獨立平面）：
  - `0..31`（`32 B` 檔頭）：`u32 magic(0xFFFF0000)`, `u32 rangeStart(0)`, `u32 rangeEnd(65535)`,
    `u32 glyphW(12)`, `u32 glyphH(12)`, `u32 ascent(10)`, `u32 descent(2)`, `u32 fillBitmapBytes(18)`。
  - **Plane 0 填色字形**（offset `32`，`65,535 × 19 B = 1,245,165 B`）：每字 `[u8 advanceWidth][u8 bits[18]]`（
    `12×12` MSB-first 1bpp，如 `'A'` `w=6`、`'爆'` `U+7206` `w=12`）。
  - **Plane 1 1px 外框字形**（offset `1,245,197`，`65,535 × 26 B = 1,703,910 B`）：每字
    `[u8 advanceWidth][u8 bits[25]]`（`14×14` MSB-first 1bpp 中空外框，`advanceWidth = fillW + 2`）。
  - **舊版 `CxDefault.fft`（`278,144 B` 精確 4 區塊分區點陣字型，共 `11,652` 字）**：由連續區塊
    `[u16 startCp, u16 endCp, u32 glyphHeight(12)]` + **LSB-first** 1bpp 點陣組成（`endCp <= 0x00FF` 半形每列
    `u8` = `12 B/字`，全形每列 `u16 LE` = `24 B/字`）：
    - Block 0（offset `0`）：`U+3130..U+318F`（`96 × 24 B`，`2,312 B`，韓文相容字母含缺字框 `□`）
    - Block 1（offset `2,312`）：`U+1100..U+11FF`（`256 × 24 B`，`6,152 B`，韓文字母 Jamo）
    - Block 2（offset `8,464`）：`U+0000..U+007F`（`128 × 12 B`，`1,544 B`，半形 ASCII `6×12`）
    - Block 3（offset `10,008`）：`U+AC00..U+D7A3`（`11,172 × 24 B`，`268,136 B`，現代韓文音節 `가..힣`）
    - 總計 `2,312 + 6,152 + 1,544 + 268,136 = 278,144 B`（零剩餘位元組）。

---

## 8. 官方打包瑕疵與歷史彩蛋

1. **殘留 Windows `Thumbs.db`（3 筆，415,744 B）**：`Fx:SelectServerStage/Thumbs.db`、`Fx:Square/Thumbs.db`、
   `Fx:Tutorial/Thumbs.db`。
2. **檔名尾端空白（5 筆）**：`Fx` 3 筆、`EmoTE` 2 筆（均經 `.idx` 原樣保留）。
3. **跨 Pack 同名遮蔽（1 筆）**：`Icon/Set_defaulticon`（`EmoTE` 覆蓋 `Fx`）。
4. **0-byte 音訊檔（1 筆）**：`EmoTE:Wave/Fanfare014`。
5. **拼字錯誤與命名錯位**：`PraticeMapGroup`、`Boss_Warnig`、`SItem_DoNotUseIt`；`CharTE:IDDX/A06_20_0007` 內部實際封
   裝 `A06_20_0006_*`。
6. **未初始化記憶體殘留**：Sprite v2 `dword[3]` 含 WinXP `ntdll` 指標 `0x7C93D9DA`；`Map/*` Header 含
   `0x010EF5CC / 0x7C9400B8`；`TileInfoList` `+32..+43` 含 `0x011DCCE8 / 0x0041378E`。

---

## 9. 伺服器實作與 CLI 使用指南

- **模組**：
  - `server/src/crypto/packArchive.ts`：`.idx`/`.idd`/`.idd.zip` 串流讀取與解密、`Attr/*`、`Map/*` 檔頭、
    `ObjectTable` 目錄、cross-check。
  - `server/src/crypto/packSubformats.ts`：完整 `Map/*`、`buildMapDestructibleGrid`、
    `renderMapCollisionGridToRgba`、`TileInfoList`、`ObjectTable` 葉節點、`ClientString`、`XML/init`、`FxLang`、
    `PACK0001`（含 `outer!inner` 巢狀讀取）、`Cx*.fft` 雙平面字型檔頭與 `renderFftTextToRgba`、`listPackAssets`、單趟全量深度稽核
    `runDeepAssetAudit`。
  - `server/src/crypto/spritePng.ts`：`CDataI16` v2 Sprite RLE 解碼、單影格裁剪、`decodeSpriteV2Sheet` 精靈圖集、
    `decodeSpriteV2AlignedFrames`（`hotX`/`hotY` 錨點對齊）、`_mm` zlib 解壓、純 TS RGBA8888 → PNG / 無損 W3C APNG
    1.0 編碼器（`encodeRgbaToPng` / `encodeRgbaFramesToApng`，`node:zlib`）、Ogg Vorbis 檔頭解析。
- **權威地圖磚塊、即時推箱與廣場碰撞驗證（opt-in）**：設定 `BNB_STRICT_MAP_TILE_VALIDATION=true`（或 JSON
  `server.strictMapTileValidation: true`）且 `assetsDir` 指向含 `Fx.idx` + `Fx.idd(.zip)` 目錄時，
  啟動時於單趟串流自動載入全部已設定對戰地圖與廣場 `Map/Square01`（`49×37`，`90` 靜態錨點展開為 `134` 阻擋格；未開啟或缺少資源檔時安全退回舊有檢查），
  並於每局開戰複製可變 `room.liveBoxMask`（`0`=空、`1`=固定箱、`2`=可推箱）：
  - `C→S 107`（放水球，含 `0x20` 拋泡尾端 `dstY, dstX`）／`C→S 108`（踢水球）／`C→S 135`（滑行水球 `sub_519A3A`）：皆採 **
    `(tileY, tileX)`** 線路順序，拒絕越界與永久靜態障礙（`kind=1` 含 `233` 種多格物件展開與 `48` 種阻擋地面）。
  - `C→S 110`（推箱，`sub_5188E5` 線路順序 `boxId, srcY, srcX, dstY, dstX, slotIdx`）：驗證起終點在界內、正交 1 格步進、
    目標非靜態障礙且非另一未動可推箱、起點確實存在 `liveBoxMask === 2`，並即時搬移 `liveBoxMask`（同時解除目標格舊 `brokenBricks` 佔位，仍受單調
    `brokenBrickCount` 總上限控管）。
  - `C→S 132`（房主掉寶）：於扣除 `droppedItemCount` 配額前過濾越界與靜態牆內道具。
  - `C→S 134`（撿取／破壞磚塊獎勵）：拒絕越界、靜態障礙與無活方塊格（`liveBoxMask === 0`），實際入帳時清除 `liveBoxMask` 並將單局磚塊獎勵上限收緊至
    `min(maxBrickRewardsPerRound, grid.totalDestructible)`。
  - `C→S 139` / `140`（Mode 2 塗色／佔領）：`C→S 139` 依 `CBulaComponent`（`sub_5329D7`）驗證 **
    `(2×height)×(3×width)` = `26×45` 子格 `(subY, subX)`** 及其父格靜態牆；`C→S 140` 驗證佔領格 `(y, x)` 與物件尾端
    `(objY, objX)`（`sub_52677D` 步幅 `51`）。
  - `C→S 111` / `112` / `122` / `124` / `126`（`y, x`）與 `C→S 155`（`x, y`）（撿／炸道具、方塊損傷、飛鏢、傳送門、腳本水球）：
    強制核對實際地圖邊界（不誤擋 `Bonus03..07`／`Kart06/12`／`MonPen22` 等 7 張原版地圖之靜態裝飾重疊固定道具；其中 `C→S 112` 亦常駐
    `allowBattleAction` 限流）。
  - **廣場 `Square01`**：`C→S 369`（廣場水球，`y, x`）拒絕越界與 `134` 格靜態障礙；`C→S 370`（廣場撿道具，`y, x`）拒絕越界；`C→S 375` /
    `376`（骨牌起點／延伸，`x, y`）遇靜態障礙回覆原生 `S→C 344(1)` / `345(1)`（`DominoInvalid`）。
  - `C→S 109`（引爆水球，`sub_44BDB6` `tileY, tileX`）：對未追蹤 `bombId` 檢查邊界（不阻擋 `room.bombs` 合法水球引爆）；
    `C→S 113 subType=4`（死亡掉寶，`sub_51F086`）過濾越界與靜態牆 `(tileY, tileX, itemId)` 及 Mode 16
    `(itemType, u16 tileY, u16 tileX)` 且絕不阻擋死亡結算；`C→S 113 subType=5`（批次復活／傳送，`sub_51F086` `L254059`）
    常態過濾越界 `targetSlot` 並於嚴格模式過濾非 `9999,9999` 哨兵之越界 `(px, py)`；`C→S 113 subType=8`（技能位移，`sub_44AA3C`
    `tileY, tileX, packed`）、`C→S 120 subType=0`（捉兔捕獲，`sub_55CC9E` `u16 tileY, u16 tileX`）與 `C→S 143`
    （道具／金幣袋特效，`sub_517F13` `slot, itemType, tileY, tileX`）拒絕越界；`C→S 121`（飛鏢投擲 `CGODart`，`sub_512458` /
    `L80395` `type=0, u16 pixelX, u16 pixelY, u8 dir, u16 distPx`）驗證像素邊界、方向 `0..3` 與射程上限。
  - **額外獎勵掉寶與觀測指標**：`C→S 133`（`handleBonusRewardDrop` → `S→C 176`）過濾越界與靜態牆 `(tileY, tileX)`（若 `cnt > 0`
    且全遭過濾則略過廣播）；Phase 155–156 補齊 `C→S 113:5` 單軸 `9999` 哨兵、`C→S 132`/`140`/`143`/`370`
    `itemId/type < 116`、`C→S 113:4`/`122`/`126`/`134`/`135` `CItemBoxMan` `0..249`（封鎖 `sub_5266A9`/
    `sub_52677D` → 未檢查 `sub_608B39` 寫穿 `+64,204` 與 `sub_60879C(-1)` 下溢）、`C→S 132` 單包寬度上限
    `liveGrid.width`（`15`，對齊 `sub_52463F`）、`allocItemBoxObjId`（`1..249`）／`allocItemAttrObjId`（`1..115`）、
    常駐 `C→S 127` `npcSlot < 8`（`sub_51A12A`）與 `C→S 140` `13×15` `v22[196]` 堆疊邊界（`sub_531842`）、`C→S 114`
    `(tileX, tileY)`、`C→S 118:6` `(tileY, tileX)` 與廣場 `C→S 372` `i16` 像素邊界（`0..1960 × 0..1480`）；全部 **29
    條**（24 對戰＋5 廣場）座標與道具路徑之拒絕皆累加 `world.metrics.mapTileRejected`，並於 `/metrics` 暴露
    `bnb_map_tile_grids_loaded`（gauge，啟用時為 `13`）與 `bnb_map_tile_rejected_total`（counter）。
  - **570 圖磚塊精靈、`ItemAttr` 固定道具、100% 密碼學深檢、`ObjectTable` 動畫、`PACK0001` 內嵌稽核與 9 色雙層精靈合成**：
    `runDeepAssetAudit()` 驗證全部 **`12,351/12,351`** 外層 `.idx` CRC-32（`576/576` 加密檔）、`Attr/BomberAttr`（
    `16`）、`Attr/MapGroup`（`3`）、`25/25` JPEG（`SOF`+`SOS`+`EOI`）、`275/275` Ogg Vorbis（`5,514/5,514` 頁 RFC
    3533 CRC-32）、`213/213` 地圖 XML 腳本成對標籤、`3/3` CP950 純文字文件（`Help`/`Contract`/`Credit`）與 `5/5` `Cx*.fft`
    完整字形位元組邊界；同時交叉比對全部 `570/570` 張 `Fx:Map/*` 使用之 `973/973` 個唯一 `ObjectTable` 葉節點（
    `mapTileLeavesOk=973, mapTileLeavesFailed=0`）、依 `CA.exe` `sub_6094C0`（`L460838` 剝離 `Item/Item`／
    `Item/` 前綴）驗證 `Fx:Attr/ItemAttr` `105/116` 精靈（餘 11 筆為 `Icon/EventItem00..10`）、全部 **`40/40`** 唯一固定道具（
    `3,852/3,852` 放置點、`0` 缺失；含 1,601 空地＋2,251 箱內隱藏）與 `61/63` 唯一隨機掉落覆寫（2 筆原版拼字：
    `Map/Factory90:IItem/ItemBomb`、`Map/mine98:BoxFixedItem` 歸入 `DeepQuirks`）、三包內可直接播放之有效狀態數（
    `objectTableLiveStates=8,488 / 8,886`，其中直接單層 `5,573`＋雙層 `LayerStatic`/`LayerAdjust`
    `objectTableLayeredStates=2,915`；`Fx` `4,911/4,912` [99.98%]、`EmoTE` `1,866/1,870` [99.79%]、`CharTE`
    `1,711/2,096`），並深入驗證全部 `12` 個 `CharTE:IDDX/*` `PACK0001` 內嵌檔（`46/46` CRC-32、`36/36` `Sprite v2` RLE、
    `10/10` 內嵌 `ObjectTable` / `20/20` 雙層可播狀態，外層＋內層合計 **`12,397` 檔**）。`export-asset` 支援
    `--state <name> --color <0..8|name> --apng [--tick-ms 30]`（含 `CharTE:IDDX/<item>!ObjectTable/<item>`
    ），並支援 `Fx:Map/* --png --textured [--spawns] [--items]` 與
    `Fx:Map/* --apng [--spawns] [--items] [--max-frames N] [--item-anim-ticks N] [--max-cycle-ticks N] [--tick-ms 30]`
    事件驅動 2.5D 動態地圖 APNG 匯出；`export-map-catalog` 可單趟串流匯出全部 `570` 張（或 `--exclude-defaults` `558` 張）
    `BNB_CONFIG_FILE` 相容 `extraMaps` JSON。（2026-12-12 `#142` 實測補記：已以
    `renderMapTexturedFromAssets(..., { drawItems: true })` 對全部 **570/570** 張 `Fx:Map/*` 逐一 2.5D 實渲——**0
    missingSprites／0 failures、9,958 次 sprite 解析、3,852 固定道具全部繪製**、總耗時 **510.7 s**；
    `inspect-assets --all-maps` 重跑 **0 errors／0 warnings**（569×15×13＋`Square01` 49×37）；`--deep` 重跑 **0
    errors／0 warnings**（973/973 tile leaves、40/40 固定道具）。）
- **離線 CLI（不建立／不開啟 SQLite，直接串流 `Fx.idd.zip`）**：
  ```bash
  # 瀏覽／篩選全部 12,351 筆索引（亦支援檢視 PACK0001 內部）
  bun run --cwd server admin -- list-assets Fx --prefix Map/Bula --assets-dir ..
  bun run --cwd server admin -- list-assets CharTE:IDDX/A06_20_0005 --assets-dir ..
  bun run --cwd server admin -- list-assets Fx:ObjectTable/ObjectTable --prefix Bomb/ --assets-dir ..

  # 全量深度稽核（12,351 筆 pack 資源 + 5 份 Cx*.fft 字型檔 + 4 份 *.ssd SmartStream 檔）
  bun run --cwd server admin -- inspect-assets .. --deep

  # 匯出縮圖 / Sprite 單影格 / 精靈圖集 (--sheet) / 無損 RGBA APNG 動畫 (--apng) / 整數縮放 (--scale) / PACK0001! / 碰撞網格 / 2.5D 原版貼圖地圖 PNG
  bun run --cwd server admin -- export-asset Fx:Etc/Village10_mm --assets-dir .. --png --out /tmp/village10.png
  bun run --cwd server admin -- export-asset Fx:Bomb/Bomb00 --assets-dir .. --png --sheet --cols 4 --out /tmp/bomb00_sheet.png
  bun run --cwd server admin -- export-asset Fx:Bomb/Bomb00 --assets-dir .. --apng --fps 10 --scale 2 --out /tmp/bomb00_anim.png
  bun run --cwd server admin -- export-asset Fx:ObjectTable/ObjectTable!Tile00_Box/BoxOrange --state Broken --assets-dir .. --apng --scale 2 --out /tmp/box_broken.png
  bun run --cwd server admin -- export-asset Fx:ObjectTable/ObjectTable!Character/C00_A --state "23 Walk Down" --color blue --assets-dir .. --apng --scale 3 --out /tmp/bazzi_blue.png
  bun run --cwd server admin -- export-asset CharTE:IDDX/A06_20_0005!ObjectTable/A06_20_0005 --state 00 --color purple --assets-dir .. --png --scale 3 --out /tmp/iddx_avatar.png
  bun run --cwd server admin -- export-asset Fx:Map/Factory01 --assets-dir .. --apng --out /tmp/factory01_anim.png
  bun run --cwd server admin -- export-asset Fx:Map/Bonus01 --assets-dir .. --apng --items --out /tmp/bonus01_coins.png
  bun run --cwd server admin -- export-asset Fx:Map/Camp01 --assets-dir .. --png --textured --items --spawns --out /tmp/camp01_items.png
  bun run --cwd server admin -- export-asset EmoTE:ObjectTable/EmoTEObjectTable!Fanfare/Fanfare001 --assets-dir .. --apng --out /tmp/fanfare001.png
  bun run --cwd server admin -- export-asset CharTE:IDDX/A06_20_0005!AvatarDeco/A06_20_0005_0LayerAdjust --assets-dir .. --png --frame 0 --out /tmp/iddx_f0.png
  bun run --cwd server admin -- export-asset Fx:Map/Village10 --assets-dir .. --png --out /tmp/village10_grid.png
  bun run --cwd server admin -- export-asset Fx:Map/Square01 --assets-dir .. --png --cell-size 12 --out /tmp/square01_grid.png
  bun run --cwd server admin -- export-asset Fx:Map/Village10 --assets-dir .. --png --textured --spawns --out /tmp/village10_25d.png
  bun run --cwd server admin -- export-asset Fx:Map/Square01 --assets-dir .. --png --textured --out /tmp/square01_25d.png

  # 使用原版 TW v34 點陣字型渲染 RGBA PNG（支援 CxUni*.fft 雙平面外框與 CxDefault.fft 韓英字型）
  bun run --cwd server admin -- render-font CxUni "爆爆王 TW v34!" --assets-dir .. --scale 3 --fg "#FFF5A0" --outline "#122040" --bg "#2A5894" --out /tmp/banner.png
  bun run --cwd server admin -- render-font CxDefault "BnB 크레이지아케이드" --assets-dir .. --scale 3 --out /tmp/kr.png

  # 匯出結構化 JSON（Map/*、Attr/*、ObjectTable/*、TileInfoList、ClientString、FxLang、IDDX/*、Ogg、Sprite）
  bun run --cwd server admin -- export-asset Fx:Map/Village10 --assets-dir .. --json --out /tmp/village10.json

  # 匯出全部 570 張（或 558 張額外）Fx:Map/* 為 BNB_CONFIG_FILE extraMaps JSON（不建立 SQLite）
  bun run --cwd server admin -- export-map-catalog --assets-dir .. --exclude-defaults --wrap-config --out /tmp/all_maps_config.json

  # 匯出原始解密檔（如可直接播放之 .ogg / .jpg / 解密 .map；完整保留官方尾空白檔名）
  bun run --cwd server admin -- export-asset Fx:MP3/Village --assets-dir .. --out /tmp/village.ogg
  ```
