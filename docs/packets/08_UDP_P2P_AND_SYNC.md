# 08 — UDP、P2P、中繼伺服器與遊戲物件同步協定

本文件完整記錄 `CA.exe`（TW v34）所有 UDP 封包格式，涵蓋底層 `MTUDPBase` 幀封裝、中繼（Relay）封頭、`CUDPPeerManBase` P
2P 節點控制、登入
UDP 探測，以及對戰期間全部 `CSendPacketUDP` Opcode（`0..5`, `7..11`）。

> **重要**：所有 UDP 內層封包（`CSendPacketUDP` / `CReceivedPacketBase`）皆使用 **Mode 0**（Big-Endian、**無 XOR 遮罩**
> 、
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
- **長度限制**：`frameLen = N + 1` 必須 `<= 255`（`0xFF`），否則 `sub_71E510` 回傳錯誤碼 `2`；單幀總長度為 `N + 2`
  bytes。
- **校驗演算法**：`sub_6F2590(seed=0, buf[0 .. frameLen-1], frameLen)`（MSB-first 多項式 `0x07`）。接收端計算
  `CRC8(0, buf[0 .. frameLen])`，因 CRC 性質合法幀必為 `0x00`。
- **接收迴圈**：
  - `CUDPSocket`：`sub_632893 -> MTUDPBase::sub_71F110`（`recvfrom` 於 `L498657`）
  - `CUDPPeerManBase`：`sub_675145`（`recvfrom` 於 `L558894`，非同步迴圈排空至 `WSAEWOULDBLOCK=10035`，忽略
    `WSAECONNRESET=10054`），呼叫 `vtable[+28](buf, len, hostIp, hostPort, tickCount)`。

### 1.2 中繼模式（Relay，`*(this + 76) != 0`，`sub_6756C6` / `sub_675A06` / `sub_675FE5`）

當雙方 NAT 穿透失敗改由 UDP Relay Server 轉發時，`sub_6756C6(relayIp, relayPort, myAuthKey, peerAuthKey)`
寫入：
- `*(this + 64)`: `u32 relayIp`
- `*(this + 68)`: `u16 relayPort`
- `*(this + 80)`: `u32 srcAuthKey`（發送端 `authKey`）
- `*(this + 84)`: `u32 dstAuthKey`（目標端 `authKey`）

`CUDPPeer::sub_675A06` 先用 **`sub_6F2630`（Big-Endian）** 組成 `[srcAuthKey][dstAuthKey][payload]`，再呼叫
`sub_71E510` 以 **外層 `MTUDPBase` 幀** 封裝送往 Relay Server；Relay 收到後剝除 8-byte 路由頭，重新以 `MTUDPBase`
封裝
`[payload]` 轉發給 `dstAuthKey`（對應接收端 `CUDPPeerManBase::sub_675FE5 -> sub_71E440` 直接讀取
`u8 pktType`）：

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

### 3.0 `HasFlag(25)` 的完整溯源（`#152` 源碼裁定，2026-12-12）

登入 UDP 探測在客戶端全鏈路皆以 `sub_6550AD(25)` 把關（`CStage::sub_4DB353` 重送節流、`CStage::sub_4DB7C8` 的 S→
C op5 計數、
`sub_4DB48D` 的 C→S 365 發送、`sub_4DB7C8`／`sub_4DB7F1` 等），本節補齊其判定來源（本輪逐行核對 `CA.exe.c`）：

1. `sub_6550AD(a1)`（`L530877`）→ `sub_654FE8(dword_921760, a1)`（`L530839`）：在 `dword_921760+7` 的 **std::map\<int,int\>** 中查找鍵
   `a1`，命中回傳值（皆為 `1`），未命中回傳 `0`（`sub_46832D` 查找）。
2. 該 map 僅由 `sub_65539A(this, N)`（`L531026`）填入 `N → 1`，而 `sub_65539A` 的**全部呼叫點都在 `sub_6553C1`（`L531041`）**
   ——依 *nation id* 決定寫入哪組鍵（以下鍵集合逐行抄錄自 `sub_6553C1`）：`case 1`（Korea，**43
    鍵**：`0,1,2,3,7,9,10,12,13,15,17,18,19,20,21,24,25,27,30,32,33,34,36,37,38,39,40,43,46,47,48,49,51,52,53,54,55,58,59,61,62,63,64`）
   含 **25**；
   `case 8`（**Taiwan**，**35 鍵**：`2,1,0,6,8,9,15,16,13,12,24,26,27,17,28,38,29,23,35,42,30,41,10,46,47,48,51,52,62,55,66,36,61,59,64`）**不含 25**；

   `case 2`（Japan，**11 鍵**：`1,2,6,9,10,12,13,15,16,22,38`）、`case 4`（China，**24
    鍵**：`0,1,2,6,8,10,12,13,15,16,17,23,24,27,30,35,37,41,46,50,52,55,59,64`）、
   `case 0x10`（English，**4 鍵**：`15,24,38,39`）亦不含 25；Thailand（32）落入 `default` 且 `*this != 64` → **完全不寫入任何旗標**；
   Vietnam（64，`default` 且 `*this == 64`，**28 鍵**：`0,1,2,8,9,10,11,12,15,16,17,20,21,23,24,26,27,30,37,38,41,46,49,52,56,59,60,65`）→
    寫入 **56** 等 25 **不含**的另一組。
3. nation id 來自 **embedded `xml/init` 資源**：啟動路徑為 `CFxApp` init（`L489635` 起）`sub_655B05` → `sub_6560AA`（`L531540`）
   → `sub_655CCB`（`L531387`）→ `CData::sub_6FC6F0(dword_974118, "xml/init")`——讀取 PE 內嵌資源的 `<init><nation name="...">`，
   `sub_655B40`（`L531313`）以 `_mbsicmp` 對 `korea`/`china`/`japan`/`taiwan`/`english`/`thiland`/`vietnam` 映射為
   `*this ∈ {1,4,2,8,16,32,64}`（`sub_654DBB` `L530679`），再呼叫 `sub_6553C1`。
4. **檔案版 init.xml 載入器 `sub_655DFD`（`L531447`）全庫 0 呼叫點**（檔案參數／`init.xml` 後備分支皆不可達）；換言之 TW v34 旗標
   完全由 binary 內嵌 nation 決定，**不可由外部設定翻轉**——`HasFlag(25) ≡ 0` 為客戶端硬保證（非伺服器／非 init.xml 可協商）。

> 結論：TW v34 客戶端**永不發送** op5 探測、永不發送 C→S 365、永不因 op5 S→C 計數；官方是否在 KR 服務端實作過 `loginPort+1`
> 回應者無法從 TW binary 證實。本私服的 probe responder 為**私有／相容用途的自設實作**（滿足文件化的 3839/udp 契約、供
> smokeProbe/Docker HEALTHCHECK 做 UDP 存活檢查、或非官方改裝 client），並非宣稱官方行為。

### 3.1 Opcode `5` — 登入階段 UDP 連通性探測（`CCheckLadderRestrict::sub_5CADEE`）
- **方向**：C → S（目標：`loginIp`, `loginPort + 1`，即 TW 預設 `3839` 或 `3849`）
- **Payload（2 bytes）**：`u16_BE(5)`（`00 05`）
- **MTUDPBase 完整線路（4 bytes）**：`03 00 05 <crc8>`（`CRC8(0, [03 00 05]) = 0xA6`）
- **客戶端重送節流**（`CStage::sub_4DB353` `L194683` 為節流驅動者；狀態欄位 `this+2..6` 屬
  `CCheckLadderRestrict` 單例
  （`dword_8D8EC0`，`this` 佈局 `2=state`、`3=首次探測時間`、`4=上次發送`、`5=attempts`、`6=responses`；
  `CCheckLadderRestrict`
  ctor `possible_ctor_or_dtor` 全零初始化 a1[2..6]，`sub_5CADEE`／`sub_4DB353` 讀寫欄位一致）：`state == 2` 且
  `timeGetTime() - 首次探測 > 5000 ms` → `responses >= 3 ? state = 0（完成）:
  state = 3（停止探測）`；`attempts < 3` 且距上次發送 > **1000 ms** → `sub_5CADEE` 重送（`attempts+1`、更新上次
  發送時間、首發時
  記錄首次探測時間）。收到 S→C op5 且 `HasFlag(25)` 時 `CStage::sub_4DB7C8` 呼叫 `sub_5CAD3E`：**responses += 1**，
  `responses >= 3 → state = 0`。收到帶 `u8 flag` 的 TCP 封包時進入共用的 `HasFlag(25)` 尾段（`sub_5CAF16`）：
  該尾段由
  **S→C `322`**（GameGuard 反作弊挑戰，客戶端會先自動回 `C→S 363`）與 **S→C `326`**（天梯限制旗標，`05_SC_CONNECT_AND_COMMON.md`
  §326）
  的分派分支共同到達；`flag==2 → state=1`；`flag==1 → state=2` 且清零 responses／attempts、經 `sub_675F79` 將
  loginIp:loginPort+1 註冊進 `dword_8D8EA8`（CUDPPeerMan）、立即發送首個探測；`flag==0 → state=0`。
- **對應 S→C（`CStage::sub_4DB7C8`）**：收到 `u16_BE(5)` 時，僅在 **`HasFlag(25)`（TW = 停用）** 下呼叫
  `sub_5CAD3E(dword_8D8EC0)`。

### 3.2 Opcode `2` — 登入伺服器 UDP 探測回應（`CLoginStage::sub_5D230F` / `CLoginStageChina::sub_5CD778`）

- **方向**：S → C（來源必須精確符合 `loginIp` 且 `srcPort == loginPort + 1`）
- **Payload（2 bytes）**：`u16_BE(2)`（`00 02`）
- **行為**（`sub_5D230F`／`sub_5CD778` 逐位核對）：先驗 `u16 payload 長度 == 2`（`sub_722920` 讀 u16 BE，減 2 須為 0），
  再驗 `*(_DWORD*)a3 == *(_DWORD*)(dword_8D2760 + 24)`（datagram 來源 IP == login 伺服器 IP）且
  `*(u16*)(a3 + 4) == ((u16)*(u16*)(dword_8D2760 + 28)) + 1`（來源埠 == loginPort+1，u16 環繞）；三者全過才呼叫
  `sub_71E860(dword_91F490)`——`sub_71E860`（`L708346`）`v2 = this+14`：先對 `this+14` 成員做虛呼叫 `vtable[+12](this+14, -1)`，
  再對 `this+4..6` 鏈表逐節點取 `v3[7] != nullptr` 時呼叫其虛函數 `vtable[0](v5, 1)`（`sub_67D650` 為取下一節），
  末了若 `i[4] != 0`（`i = this+4` 哨兵）對 `i[1]` 呼叫 `sub_71E2C0` 並將鏈表重設為空哨兵，再對 `v2` 做虛呼叫 `vtable[+16](v2)`
  ——**其內部語義（逐節點呼叫 member 7 的虛函數、銷毀 `this+14` 子物件）可逐行確認，但該虛呼叫是否經由網路送出 destroy 封包、
  以及客戶端內部是否 "關閉探測計時器" 無法由本二進位靜態定案**（先前「逐個送出 destroy」之敘述未經證實，已刪除）；
  因觸發時表中僅有 `sub_675F79` 於 flag==1 時註冊的 loginIp:loginPort+1 探測端點，效果等同「取消探測端點註冊」。
  若 `*(stage + 1712) != 0`（China 版 `stage+1627`）則通知 UI 解除等待（`sub_48946F(this + 1508)`／China 版 `sub_48946F(this + 1423)`）。

---

### 3.3 Relay 端點下發：S→C `137`（遊戲開始）／`369`（重入），非內建常數（`#152` 源碼裁定，2026-12-12）

`dword_8CE300`／`word_8CE304`（MTUDPPeer 的 "relay 全域預設端點"，`06` 文件舊稱 `relayIp/relayPort` 全域）**在整個 TW v34 binary 中從未被寫入**
（15 處引用全是讀取或 `&dword_8CE300` 傳給 `sub_6758FE` 的 `is-relay?` 比對；`.data` 段落原始位元組全 `00`）→
若客戶端僅靠此全域值，
Relay 路徑完全惰性（`sub_71EF60` 於 `ip==0||port==0` 直接回傳 0）。
**官方 TW 客戶端從不用它；Relay 端點一律由伺服器於遊戲開始封包下發**：

- **S→C `137`**（`0x0089`，`sub_51DE10`，`CGameStage` S→C 分派 `v11 = v3 - 137 == 0`）：`u32 randSeed, u32
  roundId, u32 timeLimitSec,
  u32 suddenDeathSec, u8 isSuddenDeath, u32 relayIpv4_host, u16 relayPort, u8 myPeerId` + `10 × (u8 hasPeer, [
  if !=0: 3 × (u32 ip, u16 port)])`。
  `relayIpv4_host` 以 **wire big-endian** 寫入（與一切 SmartStream u32 相同）；客戶端 BE 讀取後於
  `sub_51DE10` 內 `htonl()` 一次存入
  `this+1936`，發送 Relay 封包時 `sub_71E510` 又 `htonl()` 一次寫入 `sin_addr` → **雙重 htonl 抵消**，
  實務上伺服器寫 `ipv4ToHostU32(ip)`
  （`a<<24|b<<16|c<<8|d`）BE 即正確（`relayPort` 同理：BE 讀入→`htons` 寫入 `sin_port`，雙次轉換抵消）。
  `myPeerId` →
  `sub_67630E` 寫入 byte `1948`（該 u16 於 `sub_676434` 建 slot 時 `sub_6756E7(peer+128, byte1948)` ×1000 →
  `CUDPPeerClient+136`，
  語義為 **peer keep-alive 間隔 ms**——TW 實機未驗證其是否即 `1..10 s`；同一 byte `1948` 亦於 `sub_51DE10` 由
  `sub_67630E` 寫入）。
  若 `relayIpv4_host == 0` 則**完全不註冊**（client 直接走純直連路徑）；否則
  `sub_675FC3(dword_8D8EA8, htonl(relayIpv4_host), relayPort)`
  註冊進 `CUDPPeerManBase` 的 Relay 表（`this+8` 的 `MTUDPPeer` 表，`sub_71EF60` 建 host），並於 `sub_676434`
  建 slot 時對每個對手
  呼叫 `sub_6756C6(slot + 128, this+1936, this+1940, srcAuthKey, dstAuthKey)`（此處
  `slot+128`＝`CUDPPeerClient`）。
- **S→C `137` 的 direct-punch 語義**（`10 × (u8 hasPeer, 3 × (u32 ip, u16 port))`）：`hasPeer==1`
  表示該槽位有玩家且其 **direct** 端點
  可能透過 NAT 穿透互連——客戶端對每個非零 direct 端點呼叫 `sub_71EF60`（建直連 host）；全 0 端點則跳過 → 該對手走 R
  elay。
  私服（`server/src/handlers/game.ts maybeEmitMatchStart`）一律送 `hasPeer=1, 3 × u32(0)/u16(0)`：
  強制所有對手走 **Relay**，
  不嘗試直連打洞（LAN/公網皆可用，且不需要 peer 端內網位址揭露）。
- **S→C `369`**（`0x0171`，`sub_52110A`，Vietnam-only flag 56）：先 `sub_675F33(dword_8D8EA8)`（銷毀全部 12 個
  `CUDPPeerClient` slot、銷毀 `this+1808` 的 `CUDPPeerServer`、清零 byte 1956）再重跑 `sub_51DE10`——
  用於遊戲重入時清空重建 Relay 狀態。
  TW v34 flag 56 = 0（case 1/2/4/8/0x10 皆無 56；僅 Vietnam（default 分支且 `*this == 64`）集合含 56）→ TW
  死碼。
- **S→C `369` 與 `137` 攜帶的 Relay 端點為同一組欄位**；私服僅實作 `137`（文件化 `06_SC_LOBBY_ROOM_GAME.md`
  §137），未送 `369`
  （TW 不可達，同 F-14 裁定紋理：不在拿到實機客戶端前注入新封包）。
- **`myPeerId`（u8）的語義提醒**：私服送 `member.slotIdx`（0-9）。該 byte（peerman byte `1948`）在 TW v34
  中**雙重用途**——
  ① `sub_676434` 於建 slot 時 `sub_6756E7(peer+128, byte1948)`：
  `peer+136 := 1000 × byte1948`（`CUDPPeerClient` 的 keep-alive 門檻 ms，
  `CUDPPeerClient::sub_6756FB` 以 `Time - lastSeen <= 門檻` 閘控 keep-alive 簿記）；②
  **C→S `148` builder**（`L450247`）：`sub_720A40(v5,
  *(u8*)(this+1948))` 將其回送作為尾欄 u8（供伺服器辨識回報者）。**TW 官方伺服器實際下發值未知**（slotIdx 會使槽位 0
  的門檻為 0 ms；
  常數則失去回報者辨識）——私服選 slotIdx 以滿足 ② 的辨識語義；send `slotIdx` 與 `C→S 148` 回送一致。TW 實機未驗證
  ① 的確切效果。

> 結論：`publicIp:udpRelayPort`（預設 `3850`）經 S→C 137 下發，客戶端自行註冊並路由 in-game UDP 同步 → **`loginPort+1`（probe，flag 25，
> TW 死）與 `3850`（in-game Relay）是兩條互不相干的 UDP 路徑**，無任何衝突；客戶端從不自行決定 relay 埠，
> 完全由 `S→C 137` 攜帶。

### 3.4 `sub_5174ED`（`CGameStage` 開場時的重複註冊）與 `sub_653B88`（`sub_654DBB` 尾呼）

- `sub_5174ED`（`L247393`，呼叫點 `CGameStage::sub_51E591`，即進入對戰 `CGameStage` 建 `CNetSyncMan`
  的開場流程）：`memset(this+10500, 0, 0x28)`
  後再次 `sub_675F79(dword_8D8EA8, loginIp, loginPort+1)`——
  即**每次進入對戰都會再註冊一次 probe 端點**（重複註冊同一 host，
  `sub_71EF60` 內部以 `sub_675366` 查找後重建 `cHost`，無功能差異）；`this+10500..10539` 為 per-slot sync-
  object 生存旗標區，於開場刷新。
- `sub_653B88`（`L529070`）：`sub_654DBB`（nation 字串 → nation id）結尾尾呼——`switch(nation) { case 1:
  sub_6F08B0(949); case 2: (932);
  case 4: (936); case 8: (950); case 0x40: (1258); default: (1252); }`，即 **依 nation 設定系統碼頁**（KR
  949／JP 932／CN 936／TW 950／VN 1258／其餘 1252）。
  與 `HasFlag` 無關（`sub_6F08B0` 僅設定 codepage）。

### 3.5 `sub_655057` vs `sub_6550AD`（兩個同名風格不同的旗標 API，勿混用）

- `sub_6550AD(a1)`（`L530903`）：`sub_654FE8(dword_921760, a1)`——**map\<int,int\> 成員查找**（`sub_46832D`），回傳 `1`／`0`。**TW v34 的
  `HasFlag(25)`／`HasFlag(56)`／`HasFlag(34)`～`HasFlag(66)` 皆走此路徑**（nation → `sub_65539A` 寫入的旗標鍵集合）。
- `sub_655057(a1)`（`L530886`）：`(a1 & *(_DWORD *)dword_921760) != 0`——**raw bitmask 測試**（`*dword_921760` 為 32-bit mask），全檔約
  100+ 呼叫點，用於 `4/8/19/64/91` 等與 nation 旗標**不同的** bit 測試（疑為 `info` 區段 `attr0` 位元集合，由 `sub_655B40` 解析
  `<init><info name=".." attr0="..">` 寫入 `*(dword_921760)`——`sub_655B40` 以 `j__atol` 解析 attr0 成字串後 `sub_54B4C1(this+1, ..)` 存入
  `this+4` 指向的字串 map，bitmask 來源不在 `sub_655B40`；`*(dword_921760)` 的實際寫入點在本二進位中**不可見**——可能為
  `CNewConfig` ctor（`sub_655116` 寫 `this+80..88` = `sub_6885D0` 讀 `dword_8C9E6C`／`dword_8C9E80` 常數對照表）或 STL 內部，無法靜態定案；
  但**與 UDP 路徑無關**，列為未解疑點）。

### 3.6 LOWORD 截斷／loginPort 16-bit 語義

- `sub_5CADEE`：`LOWORD(v5) = *(_WORD *)(dword_8D2760 + 28) + 1`——login TCP port 於 `dword_8D2760+28` 以 **u16**
  儲存；`+1` 不進位
  （65535 → 0，u16 環繞，TW 未實機觀察）。私服 probe 綁定埠由 `BNB_LOGIN_UDP_PORT`
  ／`loginPort + 1`（`config.ts`，
  `loginPort >= 65535 → wrap 0`）一律以 u16 與客戶端對齊；`#152` 啟動 adviso
  ry（`collectLoginUdpPortWarnings`）於發散或 wrap 時警告。

## 4. 遊戲內 P2P UDP 封包（`CGameStage::sub_51BDDD`，`vtable[+228]`）

以下封包皆位於 `CUDPPeerManBase` `type = 1` 的 `innerMode0Packet` 內，開頭為 `u16_BE opcode`。當
`sub_516970(this) != 0` 或 `sub_516986()` 為真（遊戲暫停／結束）時全部忽略。

- `gameKey` = `*(u8*)(gameStage + 10476)`（本局遊戲金鑰，由 S→C 開局封包設定）
- `playerKey(slot)` = `sub_62A5DF(dword_8D1814, slot)`（各槽位 1-byte 防偽金鑰）
- 序號防重放（`seq`）：每槽記錄 `lastSeq = *(u8*)(gameStage + 10492 + slot)`；接受條件為
  `seq > lastSeq || (lastSeq - seq) >= 10`（允許 `u8` 捲繞）。每當 `seq % 5 == 0` 更新該 Peer
  的最後活躍時間（`sub_676338`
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

> `CA.exe` RTTI 中共存在 **17 個 `CSyncGameObject` 子類**（包含 NPC、地圖機關／移動物件等），均共用此 `objectId`
> 註冊表（`sub_5FC432` 查找）。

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
   路由頭）。**實作**：收到任一玩家 token 後，除 token 仍有效外，還要驗證來源 IP 與該 authKey 的
   **活躍 TCP session IP 一致**，並依 O(1)
   `sessionsByAuthKey` 找出同 channel/square 的同房間；僅當目的端 peer 亦已登錄、IP 有效、且同房間才剝除 8-
   byte 頭轉發。`type=4`
   keep-alive 僅用於註冊/刷新端點（不轉發），`4096 B` 硬上限（outer frame 數僅受 datagram 大小線性約束，無
   人為上限），per-authKey
   `maxUdpPacketsPerSec` 限流並驅逐過期/撤銷節點。
### 6.3 不依賴 UDP 做勝負判定

3. **不依賴 UDP 做勝負判定**：BnB 關鍵事件（放水球、爆破、撿道具、包泡、戳破、結算）均經由 TCP（如 `C→S 107..113`
   / `S→C 140..151`）同步，UDP 僅負責高頻座標平滑插值。

### 6.4 本私服已落地的實作（對照 `server/src/net/udp.ts`）

（2026-12-11 覆核；`#118` 補記 per-IP 追蹤表 sweeper）本節為 `#94`／`#97` 歷次引用的 `08 §6.4`
之正式小節位置（先前僅為 §6 編號第 4 項，無 `### 6.4` 標頭）：
- **Relay inner payload 原樣轉發**：不解構 opcode 語義；僅消費 `payload[0] === 4` 的 keep-alive；未定義
  `type` 由接收端 TW
  v34 依 `sub_675FE5` 靜默丟棄，私服不再額外過濾（e2e 回歸 Phase 27／Phase 95 以 `[0xde 0xad]`／`[9, …]` 作為
  opaque payload
  驗證通過語義不變）。**這是刻意的不透明中繼設計**，非未實作。
- **outer frame drain 語義**（`sub_71E440`）：逐幀解碼＋`DecodedMtUdpFrames`（`frames[], consumedBytes`）；
  `consumedBytes < datagram.length`（尾端 CRC 無效／截斷位元組）計 `bnb_udp_packets_dropped_total`，
  合法幀照常轉發。
- **雙重綁定**：src/dst 兩端皆需有效 token＋活躍 TCP session（`WorldState.sessionsByAuthKey` O(1) 索引）且
  session IP ==
  UDP endpoint IP，且同 channel/square 同房間；`dstAuthKey === 0` 或 `=== srcAuthKey` 丟棄；peer 表註冊先於
  keep-alive
  消費（`dst === src` 的自註冊仍會註冊成功，但不轉發）。
- **獨立（world-less）模式**：`startUdpRelay(host, port)` 不帶 `world` 時跳過 token／TCP-s
  ession／同房間三重勾稽與 per-IP
  PPS（僅保留 framing＋peer 表＋TTL sweep）——**僅供測試與離線對照，生產一律經 `startBnbServer` 傳入 world**；
  e2e
  的反向時鐘自癒測試即以此模式單獨驗證 peer 表 TTL 語意。
- **TTL／sweep**：`rateLimits.udpRelayPeerTtlMs`（預設 `60_000 ms`）、`udpRelayPeerSweepIntervalMs`（預設
  `15_000 ms`，timer `unref`）；過期或 token 失效／無活躍 TCP session 的 peer 週期驅逐；peer 容量
  `maxUdpRelayPeers`（預設
  `8_192`）；per-authKey `maxUdpPacketsPerSec`（預設 `300`／s，`0`=不限）。
- **覆蓋率裁定（`#96`；`#118` 重測補記）**：除 `MSG_TRUNC`／`send()` 回傳 `false` 或例外／socket `error`
  回呼（kernel／OS 層，
  loopback 不可觸發，`#96` 當時 29 行）外，probe/relay 全部路徑皆有 e2e 覆蓋（Phase 168；含尾端垃圾計
  `udpPacketsDropped`、
  coalesced 子-9B 內層逐幀遞補丟棄、dst TTL 驅逐、NTP 倒退 dst 自癒）——詳見 `docs/inventory/F_CONCERNS_RESOLVED.md` §F-16，
  未偽造覆蓋。`#118` 以現行
  lcov 重測：`net/udp.ts` **89.2% line（307/344）／90.9% function（20/22）**；剩餘 37 行＝上列 kernel／OS
  防禦臂＋relay
  per-frame catch／relay sweep catch（world-fault conceal 臂，與 probe sweep catch 同類；probe sweep catch
  已以
  Phase 194 故障注入覆蓋）＋probe sweeper `console.warn` else 分支（無 world 時結構性不可達）。
- **Login Probe**：只回覆 `op === 5` 且 **payload 恰為 2 bytes（`u16_BE(5)`）** 之幀（`#152`，2026-12-12：
  此前 op5 但 payload
  ≠ 2 bytes 之幀會被放大回覆且不計 malformed——依 CA.exe `sub_5CADEE` 只發 `03 00 05 <crc8>`、`sub_71E510`
  逐幀處理，TW v34 永不送出此類幀；
  現與客戶端線路契約完全一致：op5 非 2-byte payload **靜默忽略**，不回覆、不計 `malformed_total`）；coalesced
  datagram 逐 op-5 幀各回覆一次且各佔
  per-IP PPS（
  `rateLimits.maxUdpProbePacketsPerSec`，預設 `60`／s，`0`=不限）；`MAX_PROBE_DATAGRAM_BYTES = 256` 硬上限；
  畸形／CRC
  無效／截斷／越界 1:1 計 `bnb_udp_probe_malformed_total`（**不回覆**政策不變；CRC 合法但 payload ≠
  `u16_BE(5)` 之幀**靜默忽略**，不回覆、不計數）；
  per-IP 追蹤表上限 `maxUdpProbeIpTrackers`（預設 `16_384`），滿載先掃過期再退首鍵；`#152` 起 sweeper
  間隔外部化為
  `rateLimits.udpProbeSweepIntervalMs`（預設 `15_000 ms`，timer `unref`，**`0`（僅 `0`）= 停用**——探測 sweep
  兼作測試／停用開關；
  `sweepIntervalMs` 仍可於測試直接注入，`0`／`maxPpsPerIp=0` 時不建立），定期清除
  `windowStart > now 或 now - windowStart ≥ 1_000` 之過期 1 秒窗項目，修復追蹤表與
  `bnb_udp_probe_tracked_ips` gauge 只增不減之洩漏（close() 歸零不變）。**`#152` 另加**：啟動期
  `login_udp.port_mismatch`
  advisory——`loginUdpPort !== loginPort + 1`（`loginPort ≥ 65535` 時 wrap 到 `:0`）時於 insecure-defaults
  警告之後記 warn（stock TW flag 25 停用
  故為 advisory 非 error；`loginPort = 0`（ephemeral 測試）靜默）；`collectLoginUdpPortWarnings` 可單元測試。
- **/metrics**：counters `bnb_udp_packets_relayed_total`、`bnb_udp_packets_dropped_total`、
  `bnb_udp_probe_replies_total`、`bnb_udp_probe_throttled_total`、`bnb_udp_probe_malformed_total`、
  `bnb_udp_socket_errors_total`；gauges `bnb_udp_relay_peers`、`bnb_udp_probe_tracked_ips`（close() 歸零）。
- **私服不模擬** P2P 直連打洞（`type=0` 由 relay 原樣轉發）；Relay 為唯一傳輸路徑。
  **`S→C 127`（移除 UDP Peer）不發送**：peer
  到期／同房間綁定已可剪枝端點，且 `sub_676292` 僅設 dead 標記而不清除 endpoint、TW v34 未實機驗證跨局 slot 重
  用語義，故不在拿到實機客戶端前注入新封包（見
  `docs/inventory/F_CONCERNS_RESOLVED.md` §F-14）。
