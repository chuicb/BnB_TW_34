# Crazy Arcade / 爆爆王 TW v34 (`CA.exe`) 完整網路封包協定規格書

> 基於 `CA.exe`（TW v34, `5,244,882` B）與 IDA Hex-Rays 反編譯碼 `CA.exe.c`（`796,228` 行、`32,625` 個 Hex-Rays
> `//----- (addr)` marker（＝32,615 個有函式本體＋10 個 `#error` call-analysis-failed 樁））完整逆向分析與自動化交叉稽核。
> 完整分冊文件位於 **`docs/packets/`**，總索引請見 [**`docs/packets/00_INDEX.md`**](./docs/packets/00_INDEX.md)。

---

## 快速總覽

- **目標版本**：TW v34（`serverVersion == 34`，`IsNation(8) == true`，字元編碼 **CP950 / Big5**）
- **TCP 框架與加密**（詳見 [`01_TRANSPORT_AND_CRYPTO.md`](./docs/packets/01_TRANSPORT_AND_CRYPTO.md)）：
  - `Mode 0`（明文）：僅用於連線首包 `S→C Connect`（`0x00`，下發 `serverVersion=34` 與 `sessionKey`）
  - `Mode 2`（**所有 TCP C→S**）：`[lead][pad][u16_BE(L ^ 0xA569)][XOR-CBC(P, seq)][CRC8(seq, P)]`
  - `Mode 3`（**連線後所有 TCP S→C**）：`[lead][pad][u32_BE(L ^ 0x96CA5395)][XOR-CBC(P, seq)][CRC8(seq, P)]`
  - 原始型別序列化：Mode 1/2/3 自動套用固定 XOR 遮罩與 Big-Endian（`u16 ^ 0xA569`、`u32 ^ 0x96CA5395`、`u64 ^ 0x71B18589`、
    `u8 ^ 0x5A`）；CRC-8 多項式 `0x07`（MSB-first）對**明文 `P`** 計算。
  - 雙靜態 S-Box：`0x008CE480`（4 KB）與 `0x008CF480`（4 KB），並附 **TV1～TV7 單元測試向量**。
- **UDP 協定**（詳見 [`08_UDP_P2P_AND_SYNC.md`](./docs/packets/08_UDP_P2P_AND_SYNC.md)）：
  - `MTUDPBase` 幀格式：`[u8 frameLen (= N+1)][payload (N B)][u8 CRC8(0, frame[0..N])]`
  - Relay 封裝：外層 `MTUDPBase` 幀包覆 8 bytes 大端序路由標頭 `[u32_be srcAuthKey][u32_be dstAuthKey]` +
    `[innerPayload]`（`CUDPPeer::sub_675A06` / `sub_71E510`）；Relay 轉發給目標端時剝除 8B 路由標頭並重包 `MTUDPBase` 幀（
    `sub_675FE5`）
  - 登入 UDP 探測（`tcpPort + 1`）：收到 `03 00 05 a6` → 原址回覆 `03 00 02 b3`
- **Opcode 100% 完整覆蓋**：
  - **C→S TCP**：**235** 個唯一 opcode（234 活躍＋`CS 119` 未使用說明；0 缺漏）
  - **S→C TCP**：**332** 個 record（文件口徑：op-0 `Connect` + **331** 個逐 opcode 文件（含 4 條相容 ack `35/36/37/197`））
    ；`1..381` 共 **381** 個 slot 全數覆蓋——`331` 文件化 + `50` 個為 `00_INDEX.md` 列入之未使用空號（零客戶端 dispatch）；原始 slot
    列舉口徑為 **382**（Connect + 1..381），非文件計數口徑；`0` 缺漏）
  - **UDP**：Login 探測 (`5`/`2`)、`CUDPPeerManBase` (`0`/`1`/`4`)、P2P (`0..4`, flag-56 `7..11`)

---

## 文件地圖

| 編號 | 檔案路徑 | 主題 |
|---|---|---|
| 00 | [`docs/packets/00_INDEX.md`](./docs/packets/00_INDEX.md) | 總索引、覆蓋率稽核與 C→S ↔ S→C 快速對照表 |
| 01 | [`docs/packets/01_TRANSPORT_AND_CRYPTO.md`](./docs/packets/01_TRANSPORT_AND_CRYPTO.md) | 傳輸層、雙 Socket、Mode 0~3、加密演算法、序列化、`.ssd` 與測試向量 |
| 02 | [`docs/packets/02_SHARED_STRUCTS.md`](./docs/packets/02_SHARED_STRUCTS.md) | 共用子結構（`UserSummary`、`CSetPlayer*`、`Accessory`、`GameResultData`、`CTypedPacket` 等） |
| 03 | [`docs/packets/03_CS_GENERAL_AND_GAME.md`](./docs/packets/03_CS_GENERAL_AND_GAME.md) | C→S TCP `0..47` 與 `64..159`（120 ops：登入、大廳、房間、對戰） |
| 04 | [`docs/packets/04_CS_EXTENDED.md`](./docs/packets/04_CS_EXTENDED.md) | C→S TCP `258..394`（114 ops：商場、背包、社交、市集、公會、廣場） |
| 05 | [`docs/packets/05_SC_CONNECT_AND_COMMON.md`](./docs/packets/05_SC_CONNECT_AND_COMMON.md) | S→C 握手、初始同步、登入、選服與全 Stage 共通封包 |
| 06 | [`docs/packets/06_SC_LOBBY_ROOM_GAME.md`](./docs/packets/06_SC_LOBBY_ROOM_GAME.md) | S→C 大廳、準備室、對戰核心、`CNetSyncMan` 與 14 種模式元件 |
| 07 | [`docs/packets/07_SC_SHOP_TRADE_MARKET_SQUARE.md`](./docs/packets/07_SC_SHOP_TRADE_MARKET_SQUARE.md) | S→C 商場、MyPage、公會、聊天室、交易室、市集與廣場 |
| 08 | [`docs/packets/08_UDP_P2P_AND_SYNC.md`](./docs/packets/08_UDP_P2P_AND_SYNC.md) | UDP 幀、Relay、Peer 管理、登入探測與 P2P 同步物件 |
| 09 | [`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md`](./docs/packets/09_SERVER_ARCHITECTURE_NOTES.md) | **TypeScript 7.1 + Bun 1.4.5 + SQLite** 伺服器重寫架構筆記（含 Schema 實際清單與目錄結構） |
| 10 | [`docs/packets/10_PACK_ARCHIVE_AND_ASSETS.md`](./docs/packets/10_PACK_ARCHIVE_AND_ASSETS.md) | Pack Archive（`.idx`/`.idd`/`.idd.zip`）、`Sprite v2`、`Map/*`、`ObjectTable` 與字型規格 |
