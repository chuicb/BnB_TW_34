# 08 — UDP、P2P、中繼伺服器與遊戲物件同步協定

本文件完整記錄 `CA.exe`（TW v34）所有 UDP 封包格式，涵蓋底層 `MTUDPBase` 幀封裝、中繼（Relay）封頭、`CUDPPeerManBase` P2P 節點控制、登入
UDP 探測，以及對戰期間全部 `CSendPacketUDP` Opcode（`0..5`, `7..11`）。

> **重要**：所有 UDP 內層封包（`CSendPacketUDP` / `CReceivedPacketBase`）皆使用 **Mode 0**（Big-Endian、**無 XOR 遮罩**、
> **無 XOR-CBC 加密**、**無 Lead Byte**，直接在 `MTUDPBase` 幀內傳送，以 CRC-8 保護完整性）。

---

## 1. 底層 `MTUDPBase` 幀格式（`sub_71E510` / `sub_71F110`）

單一 UDP Datagram 上限 **4096 bytes**，支援在同一個 Datagram 內串接（coalesce）多個幀。

### 1.1 直連模式（`relayEnabled == 0`，即 `*(this + 76) == 0`）

```text
+-------------------+-------------------------+---------------+
| u8 frameLen       | payload (N bytes)       | u8 crc8       |
+-------------------+-------------------------+---------------+
  frameLen = N + 1    0 <= N <= 254             CRC8(0, [frameLen, ...payload])
```
- **長度限制**：`frameLen = N + 1` 必須 `<= 255`（`0xFF`），否則 `sub_71E510` 回傳錯誤碼 `2`；單幀總長度為 `N + 2` bytes。
- **校驗演算法**：`sub_6F2590(seed=0, buf[0 .. frameLen-1], frameLen)`（MSB-first 多項式 `0x07`）。接收端計算
  `CRC8(0, buf[0 .. frameLen])`，因 CRC 性質合法幀必為 `0x00`。
- **接收迴圈**：
  - `CUDPSocket`：`sub_632893 -> MTUDPBase::sub_71F110`（`recvfrom` 於 `L498657`）
  - `CUDPPeerManBase`：`sub_675145`（`recvfrom` 於 `L558894`，非同步迴圈排空至 `WSAEWOULDBLOCK=10035`，忽略
    `WSAECONNRESET=10054`），呼叫 `vtable[+28](buf, len, hostIp, hostPort, tickCount)`。

### 1.2 中繼模式（Relay，`*(this + 76) != 0`，`sub_6756C6` / `sub_675A06` / `sub_675FE5`）

當雙方 NAT 穿透失敗改由 UDP Relay Server 轉發時，`sub_6756C6(relayIp, relayPort, myAuthKey, peerAuthKey)` 寫入：
- `*(this + 64)`: `u32 relayIp`
- `*(this + 68)`: `u16 relayPort`
- `*(this + 80)`: `u32 srcAuthKey`（發送端 `authKey`）
- `*(this + 84)`: `u32 dstAuthKey`（目標端 `authKey`）

`CUDPPeer::sub_675A06` 先用 **`sub_6F2630`（Big-Endian）** 組成 `[srcAuthKey][dstAuthKey][payload]`，再呼叫
`sub_71E510` 以 **外層 `MTUDPBase` 幀** 封裝送往 Relay Server；Relay 收到後剝除 8-byte 路由頭，重新以 `MTUDPBase` 封裝
`[payload]` 轉發給 `dstAuthKey`（對應接收端 `CUDPPeerManBase::sub_675FE5 -> sub_71E440` 直接讀取 `u8 pktType`）：

```text
C -> Relay:
+-------------+------------------+------------------+-------------+-----------+
| u8 frameLen | u32_BE srcAuthKey| u32_BE dstAuthKey| payload ... | u8 CRC8   |
+-------------+------------------+------------------+-------------+-----------+
  8 + N + 1     *(this + 80)       *(this + 84)       N bytes       outer CRC8

Relay -> C:
+-------------+-------------+-----------+
| u8 frameLen | payload ... | u8 CRC8   |
+-------------+-------------+-----------+
  N + 1         N bytes       (8-byte header stripped)
```

---

## 2. `CUDPPeerManBase` 控制層（`sub_675FE5`，單例 `dword_8D8EA8`）

對戰期間 `MTUDPBase` 解出的每個 `payload`（長度 `v5`）先由 `CUDPPeerManBase::sub_675FE5` 解析開頭 1-byte `type`：

| `type` | 線路格式 | 說明 |
|---|---|---|
| `0` | `[u8 0][u8 peerId]`（probe 亦見 `[0, 0/1, id]`） | **P2P 連線探測／打洞（NAT Punch）**。若 `peerId <= 12`（`0x0C`），呼叫 `sub_675C2A(peer[peerId], addrInfo)` 記錄／確認來源 IP:Port。不向上傳遞。 |
| `1` | `[u8 1][u8 peerId][innerMode0Packet...]` | **遊戲 UDP 封包**。若 `peerId <= 12` 且 `sub_675C2A` 通過，剝除前 2 bytes（`memmove(buf, buf+2, len-2)`）後將 `innerMode0Packet` 交由當前 Stage 的 `vtable[+228]`（`OnUdpPacket`）處理。 |
| `4` | `[u8 4]` | **Relay / Peer Keep-Alive 時間戳記**。呼叫 `vtable[+36]`（`CUDPPeerManBase::sub_6760F3`），更新 `*(this + 489) = timeGetTime()`。不向上傳遞。 |

- **Peer 上限**：`peerId ∈ [0, 12]`（最多 13 個槽位，每槽 stride = `35 * 4 = 140` bytes，起始於 `this + 32*4`）。
- **發送封裝（`CSendPacketUDP`，vtable `0x00818F24`）**：
  - `sub_5FDCE9` / `sub_5FDCF7`：呼叫 `dword_8D8EA8->vtable[+52](pkt)`（廣播給所有連線 Peer）。
  - `sub_5FDD05(peerId)` → `sub_5FE645` → `CUDPPeerManBase::sub_6761C0(peerId, data, len)`（單播給指定 Peer）。

---

## 3. 登入與通用 UDP 封包（無 `CUDPPeerManBase` 2-byte 封頭）

透過全域 `dword_91F490`（`MTUDPBase`）直接發送與接收：

### 3.1 Opcode `5` — 登入階段 UDP 連通性探測（`CCheckLadderRestrict::sub_5CADEE`）

- **方向**：C → S（目標：`loginIp`, `loginPort + 1`，即 TW 預設 `3839` 或 `3849`）
- **Payload（2 bytes）**：`u16_BE(5)`（`00 05`）
- **MTUDPBase 完整線路（4 bytes）**：`03 00 05 <crc8>`
- **對應 S→C（`CStage::sub_4DB7C8`）**：收到 `u16_BE(5)` 時，僅在 **`HasFlag(25)`（TW = 停用）** 下呼叫 `sub_5CAD3E(dword_8D8EC0)`。

### 3.2 Opcode `2` — 登入伺服器 UDP 探測回應（`CLoginStage::sub_5D230F` / `CLoginStageChina::sub_5CD778`）

- **方向**：S → C（來源必須精確符合 `loginIp` 且 `srcPort == loginPort + 1`）
- **Payload（2 bytes）**：`u16_BE(2)`（`00 02`）
- **行為**：關閉探測計時器（`sub_71E860(dword_91F490)`），若 `*(stage + 1712) != 0` 則通知 UI 解除等待（`sub_48946F`）。

---

## 4. 遊戲內 P2P UDP 封包（`CGameStage::sub_51BDDD`，`vtable[+228]`）

以下封包皆位於 `CUDPPeerManBase` `type = 1` 的 `innerMode0Packet` 內，開頭為 `u16_BE opcode`。當
`sub_516970(this) != 0` 或 `sub_516986()` 為真（遊戲暫停／結束）時全部忽略。

- `gameKey` = `*(u8*)(gameStage + 10476)`（本局遊戲金鑰，由 S→C 開局封包設定）
- `playerKey(slot)` = `sub_62A5DF(dword_8D1814, slot)`（各槽位 1-byte 防偽金鑰）
- 序號防重放（`seq`）：每槽記錄 `lastSeq = *(u8*)(gameStage + 10492 + slot)`；接受條件為
  `seq > lastSeq || (lastSeq - seq) >= 10`（允許 `u8` 捲繞）。每當 `seq % 5 == 0` 更新該 Peer 的最後活躍時間（`sub_676338`
  ）。

> 以下「總長 `a2[6]`」包含開頭 2-byte `u16_BE opcode`。

### 4.1 Opcode `0` — 玩家精簡位置同步（8 bytes，TW 啟用）

| 偏移 | 大小 | 型別 | 欄位 | 說明 |
|---|---|---|---|---|
| 0 | 2 | `u16_BE` | `opcode` | `0` |
| 2 | 1 | `u8` | `keyXor` | 必須等於 `gameKey ^ playerKey(slot)` |
| 3 | 4 | `u32_LE` (raw) | `packed` | Bit `0..3`: `slot` (4 bits)<br>Bit `4..13`: `x` (10 bits, 0..1023)<br>Bit `14..23`: `y` (10 bits, 0..1023)<br>Bit `24..31`: `dir` (8 bits) |
| 7 | 1 | `u8` | `seq` | 遞增序號（防重放／亂序） |

- 處理函式：`sub_44E85E(player, dir, x, y)` → `sub_449232(player, dir)` → `sub_44940D(player)`。
- **發送點**：`CGameMsgCache`（`L242117`）。

### 4.2 Opcode `1` — 玩家位置與動作／水球狀態同步（13 bytes，TW 啟用）

| 偏移 | 大小 | 型別 | 欄位 | 說明 |
|---|---|---|---|---|
| 0 | 2 | `u16_BE` | `opcode` | `1` |
| 2 | 1 | `u8` | `gameKey` | 必須等於 `*(gameStage + 10476)` |
| 3 | 1 | `u8` | `slot` | 玩家槽位 |
| 4 | 1 | `u8` | `playerKey` | 必須等於 `playerKey(slot)` |
| 5 | 1 | `u8` | `dir` | 面向方向 |
| 6 | 2 | `u16_BE` | `x` | X 座標（像素） |
| 8 | 2 | `u16_BE` | `y` | Y 座標（像素） |
| 10 | 1 | `u8` | `param1` | 動作／狀態參數 1 |
| 11 | 1 | `u8` | `param2` | 動作／狀態參數 2 |
| 12 | 1 | `u8` | `param3` | 動作／狀態參數 3 |

- 若角色狀態 `sub_438F32(player + 120) == 10`，正規化為 `4`；呼叫 `sub_44B64D` 與 `sub_458F52`。
- **發送點**：`CGameMsgCache`（`L242093`）。

### 4.3 Opcode `2` — NPC / 怪物位置同步（9 bytes，TW 啟用）

| 偏移 | 大小 | 型別 | 欄位 | 說明 |
|---|---|---|---|---|
| 0 | 2 | `u16_BE` | `opcode` | `2` |
| 2 | 1 | `u8` | `gameKey` | 必須等於 `*(gameStage + 10476)` |
| 3 | 1 | `u8` | `npcSlot` | 取低 4 bits（`& 0x0F`，stride `2528` B） |
| 4 | 1 | `u8` | `dir` | 方向 |
| 5 | 2 | `u16_BE` | `x` | X 座標 |
| 7 | 2 | `u16_BE` | `y` | Y 座標 |

- 僅當該 NPC 存活且啟用（`sub_438F32 != 0 && sub_45E343 != 0`）時呼叫 `sub_45EB6B(npc, dir, x, y)`。
- **發送點**：`CGameMsgCache`（`L242147`）。

### 4.4 Opcode `3` — 玩家物理／慣性移動同步（26 bytes，TW 啟用）

| 偏移 | 大小 | 型別 | 欄位 | 說明 |
|---|---|---|---|---|
| 0 | 2 | `u16_BE` | `opcode` | `3` |
| 2 | 1 | `u8` | `keyXor` | 必須等於 `gameKey ^ playerKey(slot)` |
| 3 | 4 | `u32_LE` (raw) | `packed` | 同 Opcode `0`：`slot`(4b) \| `x`(10b) \| `y`(10b) \| `dir`(8b) |
| 7 | 16 | `f64_LE[2]` (raw) | `vec` | 2 個 IEEE-754 雙精度浮點數（速度／慣性向量，如冰地／載具滑行） |
| 23 | 1 | `u8` | `param1` | 物理狀態參數 1 |
| 24 | 1 | `u8` | `param2` | 物理狀態參數 2 |
| 25 | 1 | `u8` | `seq` | 遞增序號 |

- 處理函式：`sub_44EB63(player, dir, x, y, vec, param1, param2)` → `sub_44940D(player)`。
- **發送點**：`CGameMsgCache`（`L242082`）。

### 4.5 Opcode `4` — `CNetSyncMan` 通用同步物件（變長，TW 啟用）

- **分派路徑**：`CGameStage::sub_51BDDD` → `sub_5FC817(dword_9195CC, pkt)` → `sub_5FC451`
- **發送點**：
  - 單一物件節流同步（≥ 50 ms / `0x32` ms）：`sub_5FB97B`（`L447366`）
  - 全部物件批次同步：`sub_5FC085`（`L447942`）

| 偏移 | 大小 | 型別 | 欄位 | 說明 |
|---|---|---|---|---|
| 0 | 2 | `u16_BE` | `opcode` | `4` |
| 2 | 1 | `u8` | `gameKey` | 必須等於 `*(gameStage + 10476)` |
| 3 | 2 | `u16_BE` | `objectId` | 物件同步 ID（`*(u16*)(obj + 144)`） |
| 5 | 變長 | — | `objPayload` | 由該 `CSyncGameObject` 子類 `vtable[+140]` 寫入、`vtable[+136]` 讀取（預設含 `u8 state, u16 x, u16 y`） |

> `CA.exe` RTTI 中共存在 **17 個 `CSyncGameObject` 子類**（包含 NPC、地圖機關／移動物件等），均共用此 `objectId` 註冊表（`sub_5FC432` 查找）。

### 4.6 Opcode `7..11` — 斷線重連／中途觀戰全場快照（**`HasFlag(56)`，TW = 停用**）

以下 5 個 Opcode 僅在 `HasFlag(56)` 為真時處理（TW v34 為 `False`），為完整性一併記錄：

| Opcode | 接收函式 | 發送行號 | Payload 結構（不含 2B opcode） | 用途 |
|---|---|---|---|---|
| `7` | `sub_51B3C3` | `L250675` | `u8 movableCount` + `movableCount × (u8 row, u8 col)`（`0xFF`=已摧毀）+ `u8 cols` + `u8 rows` + `rows × u16_BE rowBitmask` | 同步可推動／可破壞地圖方塊狀態 |
| `8` | `sub_516E29` | `L250772` | `u8 type`, `u16_BE id`, `u8 row`, `u8 col` | 單一地圖道具／方塊放置（座標 `40*row, 40*col+39`） |
| `9` | `sub_516E8B` | `L246801` | `u8 count`, `SmartStream`（內含 `count × (u8 slot, u16_LE itemId)`） | 同步場上掉落道具表 |
| `10` | `sub_51B635` | `L250803` | 對每個玩家槽 `0..maxSlot-1`：`u8 alive`；若 `alive != 0` 接 `u8 rideId`（`0xFF`=無載具）, `u8 state` | 同步所有玩家存活、騎乘載具與狀態 |
| `11` | `sub_516F00` | `L250863` | `u8 count`, `SmartStream`（內含 `count × (u8 state, u8 npcSlot)`） | 同步場上所有 NPC 狀態 |

---

## 5. 全體 UDP Opcode 速查表

| Opcode | 層級 | 方向 | 總長 | TW v34 | 用途 |
|---|---|---|---|---|---|
| `0` | Peer type 1 | P2P | 8 B | **啟用** | 玩家精簡位置同步（4b slot / 10b x / 10b y / 8b dir） |
| `1` | Peer type 1 | P2P | 13 B | **啟用** | 玩家位置與動作狀態同步 |
| `2` | 裸 MTUDPBase | S→C | 2 B | **啟用** | 登入 UDP 探測回應（`loginPort + 1`） |
| `2` | Peer type 1 | P2P | 9 B | **啟用** | NPC 位置同步 |
| `3` | Peer type 1 | P2P | 26 B | **啟用** | 玩家物理滑行同步（含 2 × `f64_LE`） |
| `4` | Peer type 1 | P2P | ≥5 B | **啟用** | `CNetSyncMan` 同步物件更新 |
| `5` | 裸 MTUDPBase | C↔S | 2 B | C→S 探測 / S→C 停用 | 登入 UDP 探測（`flag 25` 關閉） |
| `7` | Peer type 1 | P2P | 變長 | 停用 (`flag 56`) | 地圖方塊位元遮罩快照 |
| `8` | Peer type 1 | P2P | 7 B | 停用 (`flag 56`) | 單一方塊／物件同步 |
| `9` | Peer type 1 | P2P | 變長 | 停用 (`flag 56`) | 掉落道具 `SmartStream` 快照 |
| `10` | Peer type 1 | P2P | 變長 | 停用 (`flag 56`) | 玩家存活與載具快照 |
| `11` | Peer type 1 | P2P | 變長 | 停用 (`flag 56`) | NPC 狀態 `SmartStream` 快照 |

---

## 6. 伺服器實作建議（TypeScript / Bun）

### 6.1 登入 UDP 探測埠

1. **登入 UDP 探測埠**：每個登入伺服器 TCP 埠（如 `3838`）旁綁定 `3839`（`port + 1`）；收到合法 `MTUDPBase` 幀
   `[0x03, 0x00, 0x05, 0xa6]`（`CRC8(0, [0x03, 0x00, 0x05]) = 0xA6`）後，原 IP:Port 回傳
   `[0x03, 0x00, 0x02, CRC8(0, [0x03, 0x00, 0x02])]`（即 **`03 00 02 b3`**）。
### 6.2 UDP Relay Server

2. **UDP Relay Server**：以 CA.exe 指紋 `[u32_be srcAuthKey][u32_be dstAuthKey]` 封裝外層 `MTUDPBase`（8-byte
   路由頭）。**實作**：收到任一玩家 token 後，除 token 仍有效外，還要驗證來源 IP 與該 authKey 的**活躍 TCP session IP 一致**，並依 O(1)
   `sessionsByAuthKey` 找出同 channel/square 的同房間；僅當目的端 peer 亦已登錄、IP 有效、且同房間才剝除 8-byte 頭轉發。`type=4`
   keep-alive 僅用於註冊/刷新端點（不轉發），`4096 B` 硬上限（outer frame 數僅受 datagram 大小線性約束，無人為上限），per-authKey
   `maxUdpPacketsPerSec` 限流並驅逐過期/撤銷節點。
### 6.3 不依賴 UDP 做勝負判定

3. **不依賴 UDP 做勝負判定**：BnB 關鍵事件（放水球、爆破、撿道具、包泡、戳破、結算）均經由 TCP（如 `C→S 107..113` / `S→C 140..151`）同步，UDP 僅負責高頻座標平滑插值。

### 6.4 本私服已落地的實作（對照 `server/src/net/udp.ts`）

（2026-12-11 覆核；`#118` 補記 per-IP 追蹤表 sweeper）本節為 `#94`／`#97` 歷次引用的 `08 §6.4` 之正式小節位置（先前僅為 §6 編號第 4 項，無 `### 6.4` 標頭）：
- **Relay inner payload 原樣轉發**：不解構 opcode 語義；僅消費 `payload[0] === 4` 的 keep-alive；未定義 `type` 由接收端 TW
  v34 依 `sub_675FE5` 靜默丟棄，私服不再額外過濾（e2e 回歸 Phase 27／Phase 95 以 `[0xde 0xad]`／`[9, …]` 作為 opaque payload
  驗證通過語義不變）。**這是刻意的不透明中繼設計**，非未實作。
- **outer frame drain 語義**（`sub_71E440`）：逐幀解碼＋`DecodedMtUdpFrames`（`frames[], consumedBytes`）；
  `consumedBytes < datagram.length`（尾端 CRC 無效／截斷位元組）計 `bnb_udp_packets_dropped_total`，合法幀照常轉發。
- **雙重綁定**：src/dst 兩端皆需有效 token＋活躍 TCP session（`WorldState.sessionsByAuthKey` O(1) 索引）且 session IP ==
  UDP endpoint IP，且同 channel/square 同房間；`dstAuthKey === 0` 或 `=== srcAuthKey` 丟棄；peer 表註冊先於 keep-alive
  消費（`dst === src` 的自註冊仍會註冊成功，但不轉發）。
- **獨立（world-less）模式**：`startUdpRelay(host, port)` 不帶 `world` 時跳過 token／TCP-session／同房間三重勾稽與 per-IP
  PPS（僅保留 framing＋peer 表＋TTL sweep）——**僅供測試與離線對照，生產一律經 `startBnbServer` 傳入 world**；e2e
  的反向時鐘自癒測試即以此模式單獨驗證 peer 表 TTL 語意。
- **TTL／sweep**：`rateLimits.udpRelayPeerTtlMs`（預設 `60_000 ms`）、`udpRelayPeerSweepIntervalMs`（預設
  `15_000 ms`，timer `unref`）；過期或 token 失效／無活躍 TCP session 的 peer 週期驅逐；peer 容量 `maxUdpRelayPeers`（預設
  `8_192`）；per-authKey `maxUdpPacketsPerSec`（預設 `300`／s，`0`=不限）。
- **覆蓋率裁定（`#96`；`#118` 重測補記）**：除 `MSG_TRUNC`／`send()` 回傳 `false` 或例外／socket `error` 回呼（kernel／OS 層，
  loopback 不可觸發，`#96` 當時 29 行）外，probe/relay 全部路徑皆有 e2e 覆蓋（Phase 168；含尾端垃圾計 `udpPacketsDropped`、
  coalesced 子-9B 內層逐幀遞補丟棄、dst TTL 驅逐、NTP 倒退 dst 自癒）——詳見 `EXHAUSTIVE_INVENTORY` §F-16，未偽造覆蓋。`#118` 以現行
  lcov 重測：`net/udp.ts` **89.2% line（307/344）／90.9% function（20/22）**；剩餘 37 行＝上列 kernel／OS 防禦臂＋relay
  per-frame catch／relay sweep catch（world-fault conceal 臂，與 probe sweep catch 同類；probe sweep catch 已以
  Phase 194 故障注入覆蓋）＋probe sweeper `console.warn` else 分支（無 world 時結構性不可達）。
- **Login Probe**：只回覆 `op === 5` 幀；coalesced datagram 逐 Op-5 幀各回覆一次且各佔 per-IP PPS（
  `rateLimits.maxUdpProbePacketsPerSec`，預設 `60`／s，`0`=不限）；`MAX_PROBE_DATAGRAM_BYTES = 256` 硬上限；畸形／CRC
  無效／截斷／越界 1:1 計 `bnb_udp_probe_malformed_total`（**不回覆**政策不變；CRC 合法但 payload < 2 bytes 或非 `op=5`
  之幀**靜默忽略**，不回覆、不計數）；per-IP 追蹤表上限 `maxUdpProbeIpTrackers`（預設 `16_384`），滿載先掃過期再退首鍵；`#118` 起另有
  `PROBE_SWEEP_INTERVAL_MS`（預設 `15_000 ms`，timer `unref`；`sweepIntervalMs` 可於測試注入，`0`／`maxPpsPerIp=0`
  時不建立）定期清除 `windowStart > now 或 now - windowStart ≥ 1_000` 之過期 1 秒窗項目，修復追蹤表與
  `bnb_udp_probe_tracked_ips` gauge 只增不減之洩漏（close() 歸零不變）。
- **/metrics**：counters `bnb_udp_packets_relayed_total`、`bnb_udp_packets_dropped_total`、
  `bnb_udp_probe_replies_total`、`bnb_udp_probe_throttled_total`、`bnb_udp_probe_malformed_total`、
  `bnb_udp_socket_errors_total`；gauges `bnb_udp_relay_peers`、`bnb_udp_probe_tracked_ips`（close() 歸零）。
- **私服不模擬** P2P 直連打洞（`type=0` 由 relay 原樣轉發）；Relay 為唯一傳輸路徑。**`S→C 127`（移除 UDP Peer）不發送**：peer
  到期／同房間綁定已可剪枝端點，且 `sub_676292` 僅設 dead 標記而不清除 endpoint、TW v34 未實機驗證跨局 slot 重用語義，故不在拿到實機客戶端前注入新封包（見
  `EXHAUSTIVE_INVENTORY` §F-14）。
