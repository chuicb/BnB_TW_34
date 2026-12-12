# 01 — 傳輸層、封包框架、加密演算法與序列化規範

本文件詳述 **Crazy Arcade / 爆爆王 TW v34 (`CA.exe`)** 的底層 TCP 傳輸層、封包框架（Framing）、
加密演算法（Lead Byte、S-Box、
XOR-CBC）、校驗碼（CRC32 / CRC8）、欄位序列化格式、`.ssd` 資源檔格式、區域／功能旗標（TW v34），以及可重現的 P
ython / TypeScript 測試向量。
所有細節均直接交叉驗證自 `CA.exe.c`（Hex-Rays 反編譯）與 `CA.exe` x86 機器碼（`objdump -d -M intel`）。

---

## 1. 客戶端基本參數與區域設定（`CNewConfig`）

- 單例全域指標：`dword_921760`
- 檢查函式：
  - `sub_655057(mask)` 與 `sub\_655101(mask)`（直接 `jmp 0x655057`）：`IsNation(mask)`，檢查
    `(nation & mask) != 0`
  - `sub_655106(mask)`：`NotNation(mask)`，檢查 `(nation & mask) == 0`
  - `sub_6550AD(flagId)`：`HasFlag(flagId)`，檢查功能旗標位元是否啟用
- 區域旗標（`Nation` bitmask）：

| Bit | 值 | 區域 | 說明 |
|---|---|---|---|
| 0 | `1` (`0x01`) | `KR` | 韓國 |
| 1 | `2` (`0x02`) | `JP` | 日本 |
| 2 | `4` (`0x04`) | `CN` | 中國（啟用 `CLoginStageChina`） |
| 3 | `8` (`0x08`) | `TW` | **台灣（本客戶端）** |
| 4 | `16` (`0x10`) | `EN` | 國際／英文 |
| 5 | `32` (`0x20`) | `TH` | 泰國 |
| 6 | `64` (`0x40`) | `VN` | 越南 |

- **TW v34 固定參數**：
  - 區域：`TW` (`8`)
  - 協定版本號：`34`（`0x0022`，驗證於 `sub_62EE5B`）
  - 字串編碼：`CP950` / Big5（`sub_653B88`）
  - Patch URL：`http://tw.patch.bnb.gamania.com/bnb/`
  - 封裝檔金鑰（Pack Keys）：`Fx` = `0x719CAB30`；`CharTE` / `EmoTE` = `0x05B201FC`
- **TW v34 啟用的 35 個功能旗標**（`sub_6553C1`）：
`0, 1, 2, 6, 8, 9, 10, 12, 13, 15, 16, 17, 23, 24, 26, 27, 28, 29, 30, 35, 36, 38, 41, 42, 46, 47, 48, 51, 52, 55, 59, 61, 62, 64, 66`
  - 常見**停用**旗標（TW = `False`，解析封包時該條件欄位**不存在**）：`4`, `25`, `37`, `50`, `56` 等其餘所有編號。
  - 後續所有封包文件中皆會標註 `TW=啟用` 或 `TW=停用`。

---

## 2. Winsock 網路呼叫總覽

整個 `CA.exe` 僅有以下 6 處 Winsock I/O 呼叫點（已以 `rg` 全檔掃描確認無其他隱藏連線）：

| 函式 | `CA.exe.c` 行號 | 所屬函式 | 用途 |
|---|---|---|---|
| `connect` | `L714848` | `sub_7264B0`（由 `sub_661453` 呼叫） | TCP 連線建立 |
| `recv` | `L715139` | `CSocket` 接收 | TCP 串流讀取 |
| `send` | `L715171` | `CSocket` 傳送 | TCP 串流寫入 |
| `sendto` | `L708239` | `MTUDPBase::sub_71E510` | UDP 發送（P2P／中繼／登入探測） |
| `recvfrom` | `L498657` | `sub_632893 -> MTUDPBase::sub_71F110` | UDP 接收（`CUDPSocket`） |
| `recvfrom` | `L558894` | `sub_675145` | UDP 接收（`CUDPPeerManBase`，迴圈排空至 `WSAEWOULDBLOCK=10035`，忽略 `WSAECONNRESET=10054`） |

### 雙 TCP Socket 架構（`CNetworkFacade`）

- 單例全域指標：`dword_8D2760`，vtable `0x0081D9A4`
- 關鍵欄位：
  - `*(this + 10)` (`+0x28`)：**當前活動 Socket**（`CClientSocket*`，`SEND_TCP` / `SEND_TCP_EX` 寫入對象）
  - `*(this + 13)` (`+0x34`)：**主連線 Socket**（Login / Channel / Game / Shop / Market 連線）
  - `*(this + 14)` (`+0x38`)：**副連線 Socket**（進入廣場 `CSquareStage` 時的 Square Server 連線）
- 切換函式：`sub_66132A` 負責在主／副 Socket 之間交換當前活動指標。
- 發送路徑差異：
  - `CSendPacket::sub_5FDCA3` (`SEND_TCP`) → `sub_6612CC` → `activeSock->vtable[+80]` (
    `CPacketSocket::sub_724FD0`，排入送出佇列並立即呼叫 `+72` flush)。
  - `CSendPacket::sub_5FDCB5` (`SEND_TCP_EX`) → `sub_6612A9` → `activeSock->vtable[+64]` (
    `CClientSocket::sub_5FB22D -> CPacketSocket::sub_7252F0`，僅排入送出緩衝區，待 flush 批次送出)。
  - `sub_62F011(pkt)` → 呼叫 `pkt->vtable[+96]`（即 `SEND_TCP`）。
  - `sub_6612F4(facade, pkt)` → 明確透過 **主連線 `*(facade + 13)`** 的 `vtable[+80]` 發送（用於身處廣場 `CSquareStage`
    時，仍須向主頻道伺服器回報的封包，如 GameGuard 回應 `363`、廣場開房 `390`、心跳等）。

---

## 3. `CPacketSocket` 連線狀態機與 Lead Byte 演算法

實作於 `CClientSocket`（vtable `0x00818DBC`、建構 `sub_5FB053`）與 `CPacketSocket`（`0x00724D10..0x00725580`）。

### 3.1 緩衝區與常數

| 欄位（`this` 偏移） | 初始值 | 名稱 | 說明 |
|---|---|---|---|
| RX Buffer | `0x1FFFE` (131,070 B) | 接收緩衝區 | 單次接收上限 |
| TX Buffer | `0xC000` (49,152 B) | 傳送緩衝區 | 空間不足時最多加倍擴容 3 次（`sub_7252F0`） |
| `+0x24` (`+9` dw) | `0` | `sessionKey` | 目前會話金鑰（**初始 Connect 必須落在 `0..15`**） |
| `+0x28` (`+10` dw) | `102` (`0x66`) | `recvBase` | 客戶端**接收**（S→C）Lead Byte 基底 |
| `+0x2C` (`+11` dw) | `192` (`0xC0`) | `sendBase` | 客戶端**傳送**（C→S）Lead Byte 基底 |
| `+0x30` (`+12` dw) | `231` (`0xE7`) | `keySalt` | 金鑰鹽值 |
| `+0x34` (`+13` dw) | `40` (`0x28`) | `recvSeq` | 客戶端**接收**（S→C）序號 |
| `+0x38` (`+14` dw) | `40` (`0x28`) | `sendSeq` | 客戶端**傳送**（C→S）序號 |
| `+0x3C` (`+15` dw) | `3` | `recvStep` | 每次接收成功後 `recvSeq += 3`（`!=0` 亦啟用動態 Lead Byte） |
| `+0x40` (`+16` dw) | `3` | `sendStep` | 每次傳送成功後 `sendSeq += 3`（`!=0` 亦啟用動態 Lead Byte） |
| `+0x78` (`+30` dw) | `0` | `hasKey` | 是否已從首包 `Connect` 取得 `sessionKey` |

> **伺服器視角提醒**：伺服器端的「送出（S→C）」對應客戶端的 `recvBase = 102`、`recvSeq`；伺服器端的「接收（C→S）」
> 對應客戶端的 `sendBase = 192`、`sendSeq`。

### 3.2 Lead Byte 驗證與生成

**客戶端接收（S→C，`CPacketSocket::sub_724F30`）**：
```c
// b0 = wire[0]
if (!hasKey) {
    // 僅限連線後的第一個封包（S->C Connect 0x00）
    sessionKey = ((b0 ^ ((recvBase + recvSeq) & 0xFF)) - keySalt) & 0xFF;
    // 以初始值計算: ((b0 ^ 0x8E) - 0xE7) & 0xFF
    hasKey = 1;
    return true;
} else {
    uint8_t expected = (recvStep != 0)
        ? (((sessionKey + keySalt) & 0xFF) ^ ((recvBase + recvSeq) & 0xFF))
        : (recvBase & 0xFF);
    return b0 == expected;
}
// 成功解包後：recvSeq += 3（uint32 遞增，Lead Byte 取低 8 位）
```

**客戶端傳送（C→S，`CPacketSocket::sub_724FA0`）**：
```c
wire[0] = (sendStep != 0)
    ? (((sessionKey + keySalt) & 0xFF) ^ ((sendBase + sendSeq) & 0xFF))
    : (sendBase & 0xFF);
// 成功封包後：sendSeq += 3
```

### 3.3 三個關鍵實作陷阱（已以機器碼驗證）

1. **S-Box 越界風險（`sub_725560` / `sub_725580` 未做 `& 0xF`）**：
   - `S_enc`（`0x008CE480`）與 `S_dec`（`0x008CF480`）各為 `16 × 256 = 4096` bytes 查表陣列，索引公式為
     `table[sessionKey * 256 + byte]`，**完全沒有對 `sessionKey` 做 `& 0x0F` 遮罩**。
   - **伺服器強制規定**：首包 `S->C Connect` 推導出的初始 `sessionKey` **必須在 `0..15`**（例如 `initKey = 0` →
     `b0 = ((0 + 231) ^ (102 + 40)) & 0xFF = 0x69`），否則 `CReceivedPacketConnect` 解 S-Box 時會讀
     取越界記憶體。
   - `Connect` 封包內攜帶的 `u32 newSessionKey` 會透過 `SetSessionKey`（`sub_724E90`）更新 `sessionKey`，後續 TCP 封包改走
     mode 2 / mode 3（不再查 S-Box），但為保險起見建議 `newSessionKey` 亦維持合理值（如 `0..15` 或 `0..255`）。
2. **`SetSessionKey`（`sub_724E90`）不會重置序號**：
   - `sub_724E90` 只寫入 `*(this + 0x24) = newKey` 與 `*(this + 0x78) = 1`，
     **完全不動 `recvSeq` 與 `sendSeq`**。
   - 因此，收到 `S->C Connect` 後的緊接著下一組序號是：
     - **S→C 下一包**：`recvSeq = 40 + 3 = 43`（`0x2B`）
     - **C→S 第一包**：`sendSeq = 40`（`0x28`）
3. **`wire[1]` 保留位元組未歸零**：
   - Mode 1/2/3 的 `CSendPacketBase` 寫入 2-byte 前綴 `[lead, pad]`，但 `sub_7252F0` 只寫入 `wire[0] = lead`，
     `wire[1]` 保留傳送緩衝區先前殘留值。伺服器接收時**必須忽略 `wire[1]`**，切勿驗證 `wire[1] == 0`。（Mode 0
     的 `Connect` 例外：其 wire 為
     `[lead][u16_BE(L)][P]` 共 `3 + L` bytes、無 pad，見 §4.1 與 TV1。）

---

## 4. TCP 封包框架（Framing Modes 0 / 1 / 2 / 3）

實作於 `sub_721230`（`CSendPacketBase` 封包）、`sub_7217C0`（`CReceivedPacketBase` 解包）、`sub_722370`
（`CReceivedPacketConnect` 解包）。
其中 `L = len(P)` 為**純 payload 長度**（包含開頭 1-byte 或 2-byte opcode，不含框架標頭與尾部 CRC）。`Enc(P, seq)`
為 XOR-CBC（見 §5.1）。

### 4.1 連線首包專用框架（`CReceivedPacketConnect`, `sub_722370`，1-byte 前綴 `[lead]`）

僅用於 TCP 建立連線後伺服器送出的**第一個**封包（opcode 為 1-byte `0x00`），**固定使用 Mode 0**：

```text
+------------+---------------+--------------------+
| lead (1B)  | u16_BE(L)     | payload P (L B)    |
+------------+---------------+--------------------+
  offset 0     offset 1..2     offset 3..(3+L-1)
```
- 總長度：`3 + L` bytes。
- 若 `recvSeq != 0`（初始為 `40`），客戶端對 `P[0]` 執行 `P[0] = S_dec[sessionKey][P[0]]`。由於所有 `k ∈ 0..15` 皆
  滿足
  `S_dec[k][0x00] == 0x00`，因此 opcode `0x00` 在線路上仍為 `0x00`。
- 收到後由 `CNetworkFacade::sub_66163D` 解析，並呼叫 `SetSessionKey(newKey)` 與 `sub_724E70(3)` 將後續所有 S→C
  接收模式切換為
  **Mode 3**（經 `rg` 全檔掃描確認 `sub_724E70` 僅傳入參數 `3`）。

### 4.2 一般封包框架（`CSendPacketBase` / `CReceivedPacketBase`，2-byte 前綴 `[lead, pad]`）

| Mode | 實際用途 | 線路格式 | 總長度 | Opcode 處理 |
|---|---|---|---|---|
| **0** | 僅用於 UDP 內層封包（TCP 不使用） | `[lead][pad][u16_BE(L)][P]` | `4 + L` | 若 `seq != 0`：封包寫 `buf[0]=S_enc[k][op_lo]`, `buf[1]=S_enc[k][op_hi]`（**注意高低位元組互換**）；解包逆向還原 |
| **1** | 保留（TW v34 未使用） | `[lead][pad][u16_BE(L ^ 0xA569)][Enc(P, seq)][u32_BE(CRC32(seq, P))]` | `8 + L` | 含於 `P[0..1]`（XOR-BE `op ^ 0xA569`） |
| **2** | **所有 TCP C→S 封包** | `[lead][pad][u16_BE(L ^ 0xA569)][Enc(P, seq)][u8(CRC8(seq, P))]` | `5 + L` | 含於 `P[0..1]`（XOR-BE `op ^ 0xA569`） |
| **3** | **連線後所有 TCP S→C 封包** | `[lead][pad][u32_BE(L ^ 0x96CA5395)][Enc(P, seq)][u8(CRC8(seq, P))]` | `7 + L` | 含於 `P[0..1]`（XOR-BE `op ^ 0xA569`） |

> **CRC 計算對象**：Mode 1/2/3 的 CRC 皆對**解密後的明文 payload `P`** 計算（即先 XOR-BE 序列化欄位後、XOR-CBC
> 加密**前**的位元組），
> 種子為該封包的 `seq`（`u32`；CRC8 取 `seq & 0xFF`）。

---

## 5. 加密與校驗演算法（機器碼驗證）

### 5.1 XOR-CBC 串流／區塊加密（`sub_720F10` 加密 / `sub_720FB0` 解密）

> **注意**：雖然慣稱 XOR-CBC，其回饋鏈結使用的是 **前一個明文區塊 `p[i-1]`**（Plaintext Feedback），
> 加密與解密皆鏈結 `p[i-1]`。區塊端序為
> **Little-Endian `u32`**。

```typescript
const XOR_CBC_INIT = 0x53351d9c;
const XOR_CBC_STEP = 0x63caace3; // k = (k - 0x63CAACE3) >>> 0  ===  (k + 0x9C35531D) >>> 0

export function xorCbcEncrypt(plain: Uint8Array, key: number): Uint8Array {
  const out = new Uint8Array(plain.length);
  const pv = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const ov = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const n = plain.length >>> 2;
  const rem = plain.length & 3;
  let k = (key ^ XOR_CBC_INIT) >>> 0;
  let tailKey = k;

  if (n > 0) {
    let prev = pv.getUint32(0, true);
    ov.setUint32(0, (prev ^ k) >>> 0, true);
    for (let i = 1; i < n; i++) {
      const cur = pv.getUint32(i * 4, true);
      k = (k - XOR_CBC_STEP) >>> 0;
      ov.setUint32(i * 4, (cur ^ prev ^ k) >>> 0, true);
      prev = cur;
    }
    tailKey = prev;
  }
  for (let j = 0; j < rem; j++) {
    out[n * 4 + j] = plain[n * 4 + j]! ^ ((tailKey >>> (8 * j)) & 0xff);
  }
  return out;
}

export function xorCbcDecrypt(cipher: Uint8Array, key: number): Uint8Array {
  const out = new Uint8Array(cipher.length);
  const cv = new DataView(cipher.buffer, cipher.byteOffset, cipher.byteLength);
  const ov = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const n = cipher.length >>> 2;
  const rem = cipher.length & 3;
  let k = (key ^ XOR_CBC_INIT) >>> 0;
  let tailKey = k;

  if (n > 0) {
    let prev = (cv.getUint32(0, true) ^ k) >>> 0;
    ov.setUint32(0, prev, true);
    for (let i = 1; i < n; i++) {
      const c = cv.getUint32(i * 4, true);
      k = (k - XOR_CBC_STEP) >>> 0;
      const cur = (c ^ prev ^ k) >>> 0;
      ov.setUint32(i * 4, cur, true);
      prev = cur;
    }
    tailKey = prev;
  }
  for (let j = 0; j < rem; j++) {
    out[n * 4 + j] = cipher[n * 4 + j]! ^ ((tailKey >>> (8 * j)) & 0xff);
  }
  return out;
}
```

### 5.2 CRC-32（`sub_6F2400`，表初始化 `sub_6F2360`）

- 多項式：`0x04C11DB7`（MSB-first / 非反轉）
- 初始值：`seed >>> 0`（封包序號 `seq`）
- 輸出 XOR：`0x00000000`（無反相）

### 5.3 CRC-8（`sub_6F2590`）

- 多項式：`0x07`（MSB-first / 非反轉，即 CRC-8/SMBUS 多項式）
- 初始值：`seed & 0xFF`（TCP 為 `seq & 0xFF`；UDP `MTUDPBase` 為 `0x00`）
- 輸出 XOR：`0x00`（無反相）
- 性質：`CRC8(0, data || [CRC8(0, data)]) === 0`（`MTUDPBase` 接收端依賴此性質驗包）

### 5.4 S-Box 查表（`0x008CE480` / `0x008CF480`）

- `S_enc`：VA `0x008CE480`，大小 `4096` bytes（16 列 × 256 位元組），SHA-256：
  `6eee0700c7096c57a992b1cf787e06d2b661cfb0fd8871c481e089c3a55fabfe`
- `S_dec`：VA `0x008CF480`，大小 `4096` bytes（16 列 × 256 位元組），SHA-256：
  `89a66b67ca44457bc782c85cffff41abb45930c723983fd03bd9f2bc20b331d7`
- 性質：對所有 `k ∈ [0, 15]`、`x ∈ [0, 255]`，皆滿足 `S_dec[k][S_enc[k][x]] === x`，且 `S_enc[k][0] === S_dec[k][0] === 0`。
- 第 0 列前 32 位元組校驗樣本：
  - `enc[0][0..31]`: `00012923be84e16cd6ae529049f1bbe9ebb3a6db3c870c3e99245e0d1c06b747`
  - `dec[0][0..31]`: `000155279f901d92b22a37ab161b8ccfd8a52135469171e394f1f9d01c736f26`

---

## 6. 欄位序列化格式（`CSendPacketBase` / `CReceivedPacketBase`）

所有純量整數在線路上皆為 **Big-Endian**；在 **Mode 0** 不做 XOR，在 **Mode 1 / 2 / 3** 則先對數值做 XOR
遮罩再以 Big-Endian 寫入。

| 型別 | 寫入函式 | 讀取函式 | 大小 | Mode 0 | Mode 1 / 2 / 3 |
|---|---|---|---|---|---|
| `u8` / `i8` / `bool` | `sub_720A40` | `sub_7228C0`（`At`: `721A80`） | 1 B | `v` | `v ^ 0x5A` |
| `u16` / `i16` | `sub_720A60` | `sub_722920`（`At`: `721AC0`） | 2 B | `BE(v)` | `BE(v ^ 0xA569)` |
| `u32` / `i32` | `sub_720A80` | `sub_722990`（`At`: `721B00`） | 4 B | `BE(v)` | `BE(v ^ 0x96CA5395)` |
| `u64` / `i64` | `sub_720AA0` | `sub_7229F0` | 8 B | `BE(v)` | `BE(v ^ 0x0000000071B18589)`（註1） |
| `raw(N)` | `sub_720BF0` → `sub_6F2900` | `sub_722A50`（`At`: `721B80` → `6F2AB0`） | N B | `memcpy` | 貪婪 **4 / 2 / 1 B** 切塊：LE 讀取 → XOR → BE 寫入（註2） |
| `str` | `sub_720AD0` → `sub_722DC0` | `sub_723680` / `sub_7236A0` → `sub_7231A0` | `2 + L` B | `u16(L)` + `bytes` | `u16(L)` + `raw(L)`（`L ≤ 0x7FFF`，CP950） |
| `encStr(key)` | `sub_720AF0` → `sub_722EE0` | `sub_723300`（`At`） | `2 + L` B | `u16(L)` + `Enc(s, key)` | `u16(L)` + **`xorCbcEncrypt(s, key)`**（註3） |
| `SYSTEMTIME` | `sub_720B20` | `sub_722A90` | 16 B | 8 × `u16` | 依序 8 × `u16`（year, month, dayOfWeek, day, hour, min, sec, ms） |
| `TIMESTAMP` | `sub_720B50` | `sub_722B00` | 16 B | ODBC `TIMESTAMP_STRUCT` | `i16` year, `u16` month, day, hour, min, sec, `u32` fraction |
| `SmartStream` | `sub_720B70` → `sub_7216B0` | `sub_722A70`（`At`: `721BE0`） | 變長 | 直接接 stream | `u32(L)` + `raw(L)`（見 §7） |

- **註 1（`u64` XOR 常數）**：經 `objdump` 驗證 `sub_6F2750` / `sub_6F2A20`（Hex-Rays 省略了 `edx` 高 32 位）：
  高 32 位
  `^ 0x00000000`（不變），低 32 位 `^ 0x71B18589`。
- **註 2（`WriteRaw` / `ReadRaw`, `sub_6F2900` / `sub_6F2AB0`）**：
  - 在 Mode 1..3 中，先盡可能以 4 bytes 為單位做 `le_u32(src) ^ 0x96CA5395 -> be_u32(dst)`；餘數 ≥ 2 時做
    `le_u16(src) ^ 0xA569 -> be_u16(dst)`；最後餘 1 byte 做 `src[i] ^ 0x5A`。
  - 此行為與逐欄位寫入純量完全等價，因此 `CTypedPacket`（`sub_43732D`）直接對 C++ struct 成員做 `WriteRaw`
    仍與純量相容。
  - 若 `WriteString` 傳入長度 `> 0x7FFF`，寫入 `u16(0)`（空字串，不寫內容）。
- **註 3（`WriteEncString` / `ReadEncString` 重大細節）**：
  - `sub_722EE0` / `sub_723300` 的長度前綴 `u16(L)` 走一般 Mode XOR（`L ^ 0xA569`），
    **但字串內容直接呼叫 `sub_720F10` /
    `sub_720FB0`（XOR-CBC），完全不經過 `WriteRaw`（`sub_6F2900`）！**
  - 常見金鑰：帳號 `0x11223344`、密碼 `0x44332211`（登入 C→S `2` / `6` / `31`）。
- **寫入／讀取游標**：`CReceivedPacketBase` 的 `this + 0x1C` (`a2[7]`) 為 `readOffset`，`this + 0x18`
  (`a2[6]`) 為
  `payloadLen`。多層子分派器（sub-dispatcher）會先重設 `a2[7] = 0` 再重新 `R_u16(a2)` 讀取 opcode。

---

## 7. `SmartStream` 與 `.ssd` 檔案格式

`SmartStream`（`0x007238D0..0x00724C30`）用於封包內嵌序列化資料與本機 `.ssd` 檔案。**其內部欄位一律為 Little-Endian、無 XOR
遮罩**（但在 TCP Mode 1..3 傳送時，外層 `u32(L) + raw(L)` 會套用 `WriteRaw`）。

### 7.1 `.ssd` 容器格式

```text
Offset  Size   Field
0       4      magic = "ssi1" (0x31697373)
4       4      u32_le adler32 = zlib.adler32(encodedBuf, 0)  // 注意初始值為 0，非預設 1！
8       N      encodedBuf（TCP `R_stream` 傳輸 `u32(N) + raw(encodedBuf)`）：
  +0    1        headerByte = 0x18 (24)（`CISmartStream::SetBuffer` 檢查）
  +1    4        u32_le bodyLen（`compressed==1` 為 `compressedLen + 5`；`compressed==0` 為 `rawLen + 1`）
  +5    1        u8 compressed（1 = zlib level 9, 0 = raw）
  // 當 compressed == 1：
  +6    4        u32_le rawLen（解壓後大小）
  +10   ...      zlib 資料（compressedLen bytes）
  // 當 compressed == 0：
  +6    ...      raw 資料（rawLen bytes）
```
- **串流內部字串**（`sub_724C30` `CISmartStream::DecodeStr`）：採 **`u32_le` 位元組長度** + CP950 bytes（不含 NUL），
  與 TCP 的 `u16` 長度前綴不同。
- **串流校驗值**（`sub_7238C0`）：`adler32(encodedBuf[5..], init=0)`（供 `S→C 208` → `S→C 206` 地圖表驗證）。

### 7.2 倉庫內 4 個 `.ssd` 檔案解析結果

| 檔案 | 檔案大小 | 解壓大小 | Adler32(init=0) | 內容摘要 |
|---|---|---|---|---|
| `multisvr.ssd` | 74 B | 116 B | `0xCF451835` | 台灣登入伺服器清單（見下） |
| `csysstr.ssd` | 82,481 B | 226,599 B | — | 5,335 筆 UI／錯誤訊息字串表（CP950） |
| `filterstr.ssd` | 173 B | 410 B | — | 髒話／敏感字過濾表 |
| `fxdynimginfo.ssd` | 166 B | 281 B | — | 動態公告圖快取（2009 年 6 月 TBNB 公告） |

#### `multisvr.ssd` 精確結構（`sub_6606F1`）

```text
u8   groupCount                 // TW = 0
  repeat groupCount:
    str    name
    str    desc
    u32_le flags
u16_le serverCount              // TW = 16 (0x0010)
  repeat serverCount (7 B/entry):
    u32_le ipv4_in_addr         // 網路位元組序 4 bytes 直接轉 struct in_addr
    u16_le port                 // 主機端序 port (3838 或 3848)
    u8     groupIdx             // TW = 0
u8   trailerFlag                // TW = 0
```
- **TW v34 預設 16 組登入端點**：`210.208.92.71` ~ `210.208.92.78` 各開放 TCP `3838` 與 `3848`（共 8 × 2 = 16
  組；登入
  UDP 探測埠為 `loginPort + 1`，即 `3839` / `3849`）。

---

## 8. 客戶端 Stage 狀態機與分派管線

### 8.1 TCP 接收分派順序

1. `CClientSocket` 解開 Mode 0（首包）或 Mode 3（後續封包）。
2. 首包 `Connect`（`0x00`）由 `CNetworkFacade::sub_66163D` 處理，設定 `newSessionKey` 並切至 Mode 3。
3. 其餘所有 S→C 封包送入 `CMainWnd::sub_6341F4`（`L500305`；vtable `+160`）：
   - **步驟 A**：`CPacketDispatcher<enGeneralServerPacket>`（全域 `dword_92177C`）— TW v34 **無任何註冊**（
     `CA.exe.c`
     僅出現單例建立、exit hook 與 `sub_6341C2` 查詢三處），恆 miss。
   - **步驟 B**：`CPacketDispatcher<enGameServerPacket>`（全域 `dword_8D8EC4`）攔截已註冊的 `CTypedPacket`（TW v34
     僅註冊
     **2 個**：opcode `73` `PUserInfoResult` 與 opcode `186` `PTimebombServer`）。
   - **步驟 C**：上述皆 miss 才 fallthrough 當前活動 Stage 的 **完整 vftable** `vtable[+184]`（bytes，slot 46；
     `CMainWnd+180` 為 stage 指针，`*(stage)` 即完整 vftable；各 stage 分派函式見下表）。
   - **步驟 D**：Stage 分派器未完全消耗 opcode 時，呼叫鏈依繼承而定：`CChattingStage`→
     `CChatStage::sub_4D27EA`（`L186875`）→
     `CSessionStage::sub_4D9538`（`L192691`，op `136`）→`CStage::sub_4E1393`（`L199887`，`LABEL_152`，連鎖派發
     5
     個全域子系統與 9 個三級對話框／元件分派器，仍未命中則靜默丟棄）；Login／Shop／UserMarket／Credit 等
     直接落入 `CStage::sub_4E1393`。

### 8.2 Stage ID 對照表（`CMainWnd::ChangeStage`, `sub_63394B`）

| Stage ID | 類別名稱 | 條件 | `vtable[+184]` 分派函式 |
|---|---|---|---|
| `1` | `CLoginStage` | 非 CN（**TW 使用**） | `sub_5D5D83` |
| `1` | `CLoginStageChina` | `IsNation(4)`（TW 停用） | `sub_5D0E7A` |
| `3` | `CCreditStage` | — | `sub_4D8632` |
| `10` | `CSelectServerStage` | — | `sub_5DAE29` |
| `11` | `CLobbyStage` | — | `sub_4EC5C2` |
| `12` | `CPrepareStage` | — | `sub_5053AF` |
| `13` | `CGameStage` | — | `sub_524A9A`（`+188` 為 `sub_51E99D` `OnLucciChanged`） |
| `14` | `CShopStageNew` | — | `sub_58BD9E` |
| `16` | `CChattingStage` | — | `sub_4D846F` |
| `17` | `CExchangeStage` | — | `sub_5C80FF` |
| `18` | `CPrepareStagePractice` | — | `sub_4F79F4` |
| `19` | `CUserMarketStage` | `HasFlag(23)`（TW 啟用） | `sub_5E140A` |
| `20` | `CSquareStage` | `HasFlag(36)`（TW 啟用） | `sub_5F0B15` |

> 中間抽象基底類：`CStage` (`004E1393`) → `CChatStage` (`004D27EA`) → `CSessionStage` (`004D9538`) →
> `CSlotStage`；共 17 個 `CStage` 繼承體系類別。

---

## 9. 已驗證之線路測試向量（Test Vectors）

以下全部由直接翻譯 `CA.exe` 機器碼的 Python 腳本計算並雙向 round-trip 驗證通過（`hex` 以空白分隔）：

| 編號 | 說明 | 結果 |
|---|---|---|
| **TV1** | S→C `Connect` 首包（Mode 0, `initKey=0`, `seq=40`, `ver1=0`, `ver2=34`, `newKey=5`, `msg=""`, `isLogin=1`, `res=0`, `url=""`, `dynImgVer=0`, `patchFlag=0`） | `69 00 14 00 00 00 00 22 00 00 00 05 00 00 01 00 00 00 00 00 00 00 00`（23 B） |
| **TV2** | 首包 C→S `op=0`（Mode 2, `sendSeq=40`, `key=5`, 4×`u32(0)`） | Plain (18 B): `a5 69 96 ca 53 95 96 ca 53 95 96 ca 53 95 96 ca 53 95`<br>Wire (23 B): `04 00 a5 7b 11 74 a3 99 27 8c 6a ef ee c3 9f 8b 0b 17 d5 27 00 00 ed` |
| **TV3** | `Connect` 後首包 S→C `op=192`（Mode 3, `recvSeq=43`, `key=5`, `u8(0)`） | Plain (3 B): `a5 a9 5a`<br>Wire (10 B): `7d 00 96 ca 53 96 12 b4 6f 03` |
| **TV4** | `WriteString("ABCDE")`（Mode 1..3） | `a5 6c d2 89 11 d4 1f`（`len=5^0xA569`, 4B `"ABCD"` LE→XOR→BE, 1B `'E'^0x5A`） |
| **TV5** | `WriteEncString("test", 0x11223344)`（Mode 1..3） | `a5 6d ac 4b 64 36`（`len=4^0xA569`, 直接 XOR-CBC，無 `WriteRaw`） |
| **TV6** | `CRC32` 校驗 | `CRC32(40, "123456789") = 0x38A36B66`<br>`CRC32(0, "123456789") = 0x89A1897F` |
| **TV7** | `CRC8` 校驗（`MTUDPBase` 範例） | `CRC8(0, [0x03, 0x00, 0x00]) = 0xBD`（`[.., 0xBD]→0x00`）；登入探測 `03 00 05 → 0xA6`、回覆 `03 00 02 → 0xB3` |

---

## 10. 客戶端封裝檔 `.idx` / `.idd` 加解密格式（TW v34 實測驗證）

> 對應 `CA.exe` `CPackSysMan::sub_6FD940` (`L680670`)、`CPackData::Load` (`L680506..680566`)、伺服器唯讀解碼器
> `server/src/crypto/packArchive.ts` 及 `adminCli inspect-assets`。

- **封裝檔索引金鑰**（`CA.exe.c:489224..489231`）：
  - `Fx.idx` / `Fx.idd`（或 `Fx.idd.zip`）：`0x719CAB30`（v15，`5,115` 筆；`574` 筆加密 = `3` `Attr/*` + `570`
    `Map/*` + `ObjectTable/ObjectTable`）
  - `CharTE.idx` / `CharTE.idd`：`0x05B201FC`（v15，`3,695` 筆；`1` 筆加密 = `ObjectTable/CharTEObjectTable`）
  - `EmoTE.idx` / `EmoTE.idd`：`0x05B201FC`（v15，`3,541` 筆；`1` 筆加密 = `ObjectTable/EmoTEObjectTable`）
- **`.idx` 索引解密（`sub_6FBE50`, `CA.exe.c:679330`）**：
  - 32-bit little-endian 明文回饋 XOR-CBC：`plain[0] = cipher[0] ^ key`，`plain[i] = cipher[i] ^ plain[i-1]`；
    尾端 1..3 bytes 與最後一個 `plain` dword（或 `key`）低位元組 XOR。
  - 表頭：`w0 == 0 && w1 == 15` → v15（`u32 count` 接於 `offset 8`）；否則為舊版 v0（`count = w0`）。
  - 每筆目錄項：`u32 nameLen`（`1 <= nameLen < 128`）、`char[nameLen]`（CP950，查詢時 `_mbsicmp` 不分大小寫）、
    `u32 offset`、
    `u32 size`、`u32 entryKey`、`[v15: u32 entryCrc]`。
- **`.idd` 項目解密（`sub_6FBEE0`, `CA.exe.c:679391`）**：
  - `entryKey == 0`：未加密（直接讀取原始位元組）。
  - `entryKey != 0`：32-bit LE 多項式 XOR-CBC（必須以 32-bit 整數乘法 `mod 2^32`，例如 JS `Math.imul`，否則
    `i >= 9,742`（約
    39 KB）時 `i^4` 會超出 IEEE-754 `2^53` 精確範圍）：
    - `out[0] = entryKey ^ in[0] ^ 0x9C6C95CE`
    - `out[i] = out[i-1] ^ in[i] ^ (i * i * (i + 966) * (i + 2020)) ^ 0x9C6C95CE`（`mod 2^32`）
    - 尾端 1..3 bytes 與最後一個 `out` dword 低位元組 XOR。
- **完整性校驗（`sub_6F2400`, `CA.exe.c:680547..680566`）**：
  - `entryCrc == 0` 略過；`entryCrc == 1` 為哨兵值，允許 `CRC32(entryKey, plain) <= 1`；其餘須完全等於
    `CRC32(entryKey, plain)`（MSB-first `0x04C11DB7`，無最終 XOR）。
  - 實檔驗證向量：
    - `Fx/Attr/BomberAttr`（`912 B`, `key=0x970E1760`）→ `CRC32 = 0x94D19963`（`16` 名角色：`C00..C10`, `N01..N05`）
    - `Fx/Attr/ItemAttr`（`8,569 B`, `key=0x1520FE8C`）→ `CRC32 = 0x26E0660C`（`dropRate=60`, `12` 騎寵/載具,
      `116` 戰場掉落道具）
    - `Fx/Attr/MapGroup`（`663 B`, `key=0x852BFEB5`）→ `CRC32 = 0xCD7F27E1`（`PraticeMapGroup(45)`,
      `LadderMapGroup(6)`, `ReBirthMapGroup(2)`）
    - `Fx/ObjectTable/ObjectTable`（`474,425 B`, `key=0x0C96F898`）→ `CRC32 = 0xC540D5C8`（`1,944` 筆：`88` 目錄
      / `1,856` 葉節點，`tableEndOffset = 61,294`）
    - `CharTE/ObjectTable/CharTEObjectTable`（`204,713 B`, `key=0xAC831FD8`）→ `CRC32 = 0x4D163299`（`726` 筆，
      `tableEndOffset = 21,851`）
    - `EmoTE/ObjectTable/EmoTEObjectTable`（`478,753 B`, `key=0xEB61F278`）→ `CRC32 = 0xC86F4C4C`（`1,668` 筆，
      `tableEndOffset = 45,779`）
- **`ObjectTable` 目錄索引格式（`parseObjectTableIndex`）**：
  - `u32 count`，後接 `count` 筆 `(u32 nameLen, cp950[nameLen] name, i32 offset)`；`offset == -1` 為目錄節點，
    `offset >= tableEndOffset` 指向後續物件定義區段。
- **`Map/*` 二進位地圖檔頭格式（`sub_52CD14`, `CA.exe.c:266481..266540` / `L268335..268418`）**：
  - 全 `Fx.idd.zip` 共 **570 / 570** 份 `Map/*` 通過 `sub_6F2400(entryKey, plain)` CRC-32 驗證（全為
    `version = 1000`：`569` 份 `15×13` 對戰圖 + `1` 份 `49×37` `Map/Square01`）。
  - 載入時 `sub_52CD14` 會額外計算無種子完整度雜湊 `mapCrc0 = sub_6F2400(0, plain)` 存入 `this+409502`。
  - 標頭（`u32` LE，`ver >= 1000` 共 19 個 dword = 76 B；舊版 `ver < 1000` 省略前 3 個 dword 並正規化為
    `ver=232, teamCount=8, perTeam=1`）：
    - `hdr[0]=version`, `hdr[1]=teamCount`, `hdr[2]=perTeam`, `hdr[3]=width`, `hdr[4]=height`,
      `hdr[5]=spawnCount`
    - `hdr[10]=extraTimerMs`, `hdr[11]=hurryUpMs`（常為 `60000`）, `hdr[12]=suddenDeathMs`（常為 `22000`）,
      `hdr[13..16]=flags[4]`
    - 後接 `spawnCount` 組 `(u32 x, u32 y)` 出生點與 `u32 extraCount`。
  - **12 張 `DEFAULT_MAPS` 實測出生點／隊伍配置**（可由 `adminCli inspect-assets .. --maps` 即時串流核驗；預設保留
    `maxPlayers=8`
    並輸出 4 筆 `[WARN]` 供營運依需求透過 `BNB_CONFIG_FILE` 覆寫）：
    - `8` 出生點（`8×1`）：`Cemetery01`, `Cookie01`, `Factory01`, `Forest07`, `Ocean01`, `Patrit01`,
      `Patrit14`
    - `8` 出生點（`2×4` 隊伍圖）：`Camp01`
    - `6` 出生點（`8×1`）：`Mine01`, `Village10`
    - `4` 出生點（`8×1`）：`Desert01`, `Ice01`
