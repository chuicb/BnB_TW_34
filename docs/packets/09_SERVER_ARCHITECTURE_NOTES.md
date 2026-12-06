# 09 — 伺服器重寫架構筆記（TypeScript 7.1 + Bun 1.4.5 + SQLite）

本文件原為 **TypeScript 7.1 + Bun 1.4.5 + `bun:sqlite`** 重寫 `BnB TW v34` 伺服器的實作藍圖與防雷手冊。

> **實作狀態同步（Phase 118）**：`server/` 已完整實作並通過 `tsc --noEmit` 與全套自動化測試；實際檔案與 Schema 以程式碼為準：
> - **SQLite 共 18 張表、14 個索引**（`server/src/db/schema.sql`，啟用 `WAL` + `synchronous = NORMAL` + `foreign_keys = ON`）：除下方 §4 藍圖所列 11 張核心表外，另包含 `coupons`（含 `expires_at`）、`coupon_redemptions`、`quests`、`reports`（含 `target_char_id` 與 `target_name` / `created_at` 索引）、`basket_items`、`qmark_daily`、`schema_meta`（`gifts` 含 `sender_char_id` / `expire_at`、`memos` 含 `from_char_id`、`guilds` 含 `member_limit`、`guild_posts` 含 `author_char_id`、`inventory.equip_slot` 預設 `255` = `0xFF`，並含過期維護複合索引；`guild_posts` / `gifts` / `memos` / `reports` 均透過 `LEFT JOIN characters` + `COALESCE` 回傳即時暱稱並保留刪除／系統快照；全部 `.all()` 查詢均具明確 `LIMIT` 防護，並於 DB 層提供 `tryAddMemo` / `tryAddGift` / `countUnclaimedGifts` 原子上限寫入）。
> - **核心目錄**（`server/src/`）：`config.ts`、`index.ts`、`server.ts`、`util/{logger,net}.ts`、`crypto/{sbox,crc,xorCbc,framing,packArchive}.ts`、`codec/{cp950,packet,smartStream,structs}.ts`、`data/{catalogs,externalConfig}.ts`、`db/{schema.sql,database.ts}`、`net/{session,udp}.ts`、`state/world.ts`、`handlers/{router,login,lobby,common,room,game,shop,social,market,square}.ts`（`228` C→S `case` / `182` 靜態字面量 `withOpcode(N)`，含 `CShopStageNew` 離商場 `S→C 100` stage `11/12/16/17/18` 回房路由）、`tools/{adminCli,makeMultisvr,smokeProbe}.ts`（39 項 WAL 離線／線上管理指令含嚴格 `--flag` 驗證、支援多節點 `--entry` 的 `.ssd` 產生器與支援 IPv4/IPv6 雙棧的 `bun run smoke [--json]` 線上部署探針）。
> - **設定與維運**：完整環境變數清單（`47` 項 `BNB_*`）、全層級嚴格白名單外部 JSON 覆寫（`root` / `server` 29 項非機密執行期鍵且 `overrides > env > JSON > default`，`metricsToken` 維持僅限環境變數，並於啟動日誌與 `check-config` 自動回報被非空 `BNB_*` 遮蔽的 `server.*` 鍵 / `economy` / `settlement` / `rateLimits` / `channels` / `starterItems` / `extraShopItems` / `extraMaps` / `extraPackages` / `extraQuests` / `gachaPool` / `eggPool` / `guildTierThresholds` / `welcomeCoupon`）、JSON-aware 無效環境變數警告、Per-IP 與 Per-Account/Char 滑動視窗／冷卻表硬上限（`MAX_IP_RATE_TRACKERS = 16,384`、`MAX_ACCOUNT_RATE_TRACKERS = 16,384`）、拍賣／公會分頁查詢防洪限流（`rateLimits.{queryWindowMs,maxQueriesPerWindow}`，預設 `10s / 120`）、選用式永久消耗品堆疊（`economy.stackConsumables`，預設 `false`，上限 `MAX_U32` 並精確計算新格數涵蓋商場／禮包／禮物／序號／轉蛋／破蛋／拍賣／交易／維護回收）與外部化 `economy.{guildInitialMemberLimit,maxBrickRewardsPerRound,maxRoomsPerChannel,maxMemosPerChar,maxUnclaimedGiftsPerChar,gmMaxGrantAmount,hostIdleWarnMs,hostIdleTransferGraceMs,maxActiveMarketListings,maxGuildPosts,maxGuildRequestsPerGuild,maxGuildRequestsPerChar,maxBasketItems}`（共 `35` 項）、UDP Relay O(1) `sessionsByAuthKey` 二級索引查找、拍賣懶回收堆疊一致傳遞、2P Cash `C→S 285` 續費即時回報持有人 `S→C 199` 餘額、GM 指令結構化稽核日誌（`gm.command.denied` / `gm.lucci.grant` / `gm.cash.grant` / `gm.notice.broadcast`）、Captain 隊長早退／StageClear NPC+關卡計分／RabbitCatch `C→S 120` → `S→C 158` 捕獲計分／Timebomb 持彈者逾時判定／Kart & Survival 擊殺領先逾時結算／Mode `3` (`CEvent2004`)・`11` (`CHedgehog`)・`16` (`CAIBattle`) 存活數→擊殺數逾時結算／`/metrics` 24 項維運計數器（含 UDP 轉發／丟棄與查詢／寫入／聊天／備忘錄／邀請／認證／序號／問號箱／廣播／檢舉／廣場捷徑限流）／`CS 100` `action=3` 改用 `listUnequippedInventoryByItemId` 索引查找取代全背包掃描且 `action=4` 雙向堆疊交換先刪後加防掉寶／`CS 286` 堆疊消耗品等比 BigInt 售回防扣損／`SC 205`・`SC 255` 堆疊增量回報／`CS 6(重認證)/9/10/12(閒置)/37(重認證)/43(查任務)/47(未快取)/64/66/67/68/76(缺房,密碼)/77/78(大廳閒置)/79/81(回退)/82(重複)/151/258/272/279(空更新)/280/281/282/285(空地圖表)/288(禮物)/292/293/298/299/300(查暱稱)/301/305/306/314/316/317/318(清單)/319/321/326/327/335/340(查公會)/349/350/353/354(查邀請)/356/366/367/388/389/393` 查詢／同步限流（共 62 處，真正 100% 涵蓋全站 `sendFullInventory`／`sendRoomListPage`／`.smartStream` 與雙跳 DB 快照入口；`CS 299` 補認證與 `createGuildNameLookup` 去 N+1、`CS 82` 首次進頻免扣並於重複呼叫限流且 `sendLobbySelfInfo` 去 N+1、`CS 151` 房內重同步限流、`CS 94` 委任房主改讀 session 快取免 8×N+1 DB 查詢、`CS 47` 公會聊天先走快取＋`allowChatBurst` 再重整 DB（未快取／無公會改受 `allowQueryBurst` 節流）、`CS 354` 非幹部查庫前補 `allowQueryBurst`、`CS 43` `getQuest` 查庫補 `allowQueryBurst`（仍回 `SC 248`）、`sweepIdleRoomHosts` 補 NTP 時鐘回撥自癒、`CS 21` 空暱稱提前返回、`CS 66/68` 空暱稱免查 DB、`CS 68` `/find` 與 `SC 298(1)`/`SC 316` 離頻 `channelId<=0` 隔離、`CS 300` 先檢空收件人／自寄／空內文再查 DB 消除 `11` vs `13` 零配額暱稱列舉、`CS 340` `guildId<=0` 免查 DB、`CS 72` 扣費前補 `allowChatBurst` 防餘額不足 SQLite 交易與 `megaphoneCooldownMs=0` 廣播洪水、`CS 72/105/288/390/391` 與 `pruneRateLimitTrackers` 補 NTP 時鐘回撥防護（`now >= lastAt`／清理 `ts > now`）、`CS 109` 阻擋陣亡非房主偽造未知 `bombId` 爆炸（保留己方存活水球）與 `CS 131` 限房主廣播 `SC 171`、`CS 20` 密語略過已離頻 `channelId<=0` 改退回 Square/Shop 且 `CS 300` 不對離頻連線推 `SC 246`、`CS 0` 單連線限同步一次防 ~83 KB `.ssd` 放大、`CS 2/29/31` 停權與 1P==2P 重複登入計入 `loginFailuresByIp` 防 Argon2id CPU-DoS（且 2P 自動註冊改兩階段驗證＋`created: true` 精確回滾防失敗殘留孤兒帳號）、`CS 6/37` 重認證／踢線／斷線一併清除 `invitedRooms`、`prevRoomId`/`prevRoomKey` 與離線舊角外送情侶／公會邀請（防跨帳號重認證繼承私房與 PK 邀請權限）、`CS 12` 離頻同步清除外送 `pendingGuildInvite` 且 `CS 357` 略過已離頻邀請者、`enqueueDispatch` 溢位斷線立即中斷批次迴圈防虛增 `packetsDispatched`、`CS 5` 未認證提前拒絕免掃描、`CS 9/10` 移出 `PRE_AUTH_OPCODES` 並補認證、`CS 335` 嚴格 `playerIdx` 防 1P 會長階級洩漏、`CS 76` 密碼檢查先限流防靜默爆破、`CS 285` 空包與 `CS 298/305` 補認證檢查、實際離頻／離房 `CS 12/78` 與無密碼／受邀入房不受阻）、`rateLimits.{writeWindowMs,maxWritesPerWindow}`（預設 `10s / 60`，`0` 不限）42 處（40 opcode）SQLite 寫入／日誌突發限流（含已認證 `CS 4` Beanfun 改名且 1P `mode=2` 提前免查庫拒絕、`CS 103`、`CS 105` 檢舉、`CS 113(subType 0/11/14)` 戰場消耗品交易 2P 精確節流、`CS 288` 問號箱交易、`CS 338 action=1/3` 與 `CS 364`；`CS 2/4/6/31/37`、`findOnlineByNicknameOnService`（`CS 20/21/70`）、`CS 94`、`resolveSessionPlayerByNick` 與 `adminCli create-coupon` 全面採 ASCII-only 大小寫摺疊對齊 SQLite `COLLATE NOCASE`（杜絕離線／跨服務全形 CP950 劫持與不可兌換序號），`CS 331` 拍賣搜尋保留原大小寫傳入 SQLite `LOWER()` 正確區分全形賣家暱稱、`db.listReports` 改以 ASCII-only `COLLATE NOCASE` 查詢即時與歷史快照暱稱、`adminCli` 遵循 `--db > BNB_DB_PATH > BNB_CONFIG_FILE server.dbPath > default` 優先序且 `send-memo` 尊重 `economy.maxMemosPerChar`、`list-users` 共用 `createGuildNameLookup` 去 N+1、UDP relay `existingPeer.lastSeen` 於 NTP 回跳時自我校正鉗制以防跨 IP 劫持並維持正常 TTL 過期、並以統一 `WorldState.isActiveGameplaySession()` 補齊離場 `channel` / `square`（`squareSlot < 0 && roomId === null`）與 `shop`（`C→S 12` 後 `stage === "select_server"`）連線的完整三服務隔離（`C→S 5`/`388`/Square `C→S 6` 容量僅計在場 `squareSlot >= 0`、`C→S 388`/`389` 拒絕離頻 `channelId <= 0` 且 `C→S 389` 鎖定既有 `channel` 防跨頻繞過 `C→S 6` 容量／等級 ACL、`C→S 307`/`354` 不誤判 `CannotProposeToSquareUser`/`RefuseGuildInviteBySquare`、`C→S 12` 統一清零 `channelId` 並於無其他活躍連線時清除外送待回邀請、`C→S 16/22/47/70/72/76/307/354` 發送端阻擋及 `C→S 20/66/68`/`S→C 17/21/80/196/199/204/281/282/290` 接收端排除）；`db.findGuildMemberByNickname`／`findGuildRequesterByNickname` 統一提供精確優先＋公會限定 ASCII `COLLATE NOCASE` 查找涵蓋 `approveGuildRequest`／`rejectGuildRequest`／`transferGuildMaster`／`setGuildMemberGrade`／`removeGuildMember` 與即時 `C→S 339 action=0..3`（相容舊版 `BINARY` 資料庫跨公會異大小寫碰撞且不摺疊 CP950 全形字元，`C→S 357` `S→C 315` 回傳改名後即時暱稱），斷線 `cleanupSession` 與 `C→S 6`/`37` 跨帳號重認證及 2P 同服務重複踢線（`closeDuplicateServiceSessions` 先移除再 `s.close()` 避免同步 TCP close 誤清重連者自身邀請，並納入被提前移除之 `dupe.players` 離線 2P 夥伴）全面改查 `findActiveGameplay`（僅剩離場連線或被踢 2P 離線時正確清除外送情侶／公會邀請），`C→S 20` 密語發送端補齊 `isActiveGameplaySession` 隔離（對齊 `C→S 16/22/47/70/72/307/354`），`C→S 100` 交易室改配對遠端連線主槽位（修正 2P 雙開誤配己方 2P 槽位導致無法重設對方確認與完成交易），`C→S 331`／`db.searchMarket` 空關鍵字免掃目錄與 `json_each(?)`/`LIKE '%%'`，`C→S 277`（`clearInventoryEquipSlot(..., excludeUid)` 與 `updateInventoryEquip` `AND equip_slot != ?`）對未變更裝備格零寫入，`C→S 283` 空收件人與 `C→S 284` 空序號提前免查庫／交易（保留 `17` 優先於 `6`），`C→S 67` 房間詳情、廣場 `C→S 366`/`S→C 330` 與 10 槽 `S→C 115`/`S→C 156` 優先讀 session 快取免重複 DB 查詢，`C→S 2` `kickDuplicateSessions`、framing 錯誤／dispatch 溢位與 `idleTimeoutMs` 逾時改同步移除並執行 `cleanupSession`／`clearOutboundSocialPending`（避免半開 TCP 連線殘留房間、廣場、authKey 索引與外送邀請），UDP Relay 達 `MAX_UDP_RELAY_PEERS` 上限時同步驅逐已撤銷／斷線節點（對齊 15 秒清理），`db.searchGuilds`/`searchGuildMembers` 空關鍵字免 `LIKE '%%'`，並補齊 `setAccountGm`/`updateCharacterCharId`/`updateCharacterProfile`/`updateCharacterStatusFlag`/`addCharacterExp`/`updateInventoryText`/`setCoupleRingLevel`/`addCouplePoints`/`updateGuildSettings`/`updateGuildMark` 冪等零寫入，`C→S 366` 補 `squareSlot >= 0` 防離場快照掃描，`resolveSquareTargetChannel` 僅選取非廣場／非交易之對戰頻道（`C→S 380` 無對戰頻道時回 `S→C 351(slot, 1)`、`C→S 390`/`391` 扣冷卻前返回），`db.getMemos(charId, limit = 255)` 對齊 `S→C 243` `u8` 255 封上限且 `db.markMemoRead` 補 `AND is_read = 0` 免重複寫入，`C→S 338 action=4` 先 `allowMemoBurst` 再查 `getGuildPostById`（空編輯仍優先免扣）並略過未變更公告 `UPDATE`，`C→S 352` 遇併發解散回 `S→C 312(0)`，`C→S 134` 魯幣磚與結算經驗／魯幣統一鉗制於 `MAX_U32`，並移除 `ClientSession` 唯寫死欄位 `pendingInviteFrom`；`CS 72`（`SC 80`）、GM `/notice` 與 `broadcastNotice`（`SC 21`）、跨玩家 `CS 284` 序號背包推送（`SC 196`）及發送端 `CS 16/22/47/72` 均排除已離頻 `channelId <= 0` 連線、`CS 6/37` 帳號已刪除時即時回收孤兒 `authTokens`、`buildSetPlayerOnPreparePacket` 改為 null-safe（全站 `0` 處 `world.db.*(...)!`）並於入房／`CS 151` 重同步共用 `createGuildNameLookup` 去 N+1；未認證 `CS 4/35` 註冊查重與 `CS 29` 二次密碼驗證前先受 `allowDupCheckForIp` 節流防帳號列舉與有效帳號 Argon2id CPU-DoS、`CS 258/306/314/316/317/318/336/343/349/350/353/355` 補嚴格認證、全站 wall-clock `now - ts` 含 per-IP 輔助函式／`setBoundedIpWindow`／`pruneRateLimitTrackers` 全部 15 張限流表／`pruneStaleAuthTokens`・`getValidAuthToken`／`reapOrphanRooms`・`isRoomReservedForOther`・廣場預約入房／`pruneExpiredDominoes`／`idleTimer`／UDP 全部 4 處 `lastSeen` 統一防 NTP 時鐘回撥、新增 `WorldState.findActiveGameplay` 統一離頻 `channelId<=0` 隔離涵蓋 `SC 17`/`SC 252`/`SC 254`/`CS 357`(`SC 315`)/`CS 66`/公會成員在線燈號 `SC 296/297/302` 且 `CS 307` 離頻免查 DB、`CS 354` 改用精確 `targetChar.id` 查找並於 `findOnlineByNicknameOnService`／`resolveSessionPlayerByNick`／`handleDelegateHost` 優先精確比對及修正 `CS 307/354/338(action=1 舊文)` 大小寫誤判（防 SQLite ASCII-only `COLLATE NOCASE` 下全形 CP950／Unicode 與舊版 `BINARY` 異大小寫暱稱跨帳號劫持）、`CS 338 action=4` 空編輯免查 DB、`CS 100` 取消改讀快取暱稱；`writeAttemptsByAccount`／`bnb_write_rate_limited_total`，空 `CS 277` 離商場與無變更 no-op 不受阻）、`CS 36` `maxPasswordChangesPerWindow`（預設 `5`）防有效密碼 Argon2id CPU-DoS、UDP Relay 每 `authKey` `maxUdpPacketsPerSec`（預設 `300` PPS，O(1) 內嵌 `RelayPeer` 並防時鐘回撥）、`CS 390/391` `lastSquareRoomByCharId` 跨重連冷卻、`getClaimableMarketLucci`／`claimMarketProceeds`（BigInt 分塊加總＋SQL 端 `price - ?` 防 `INT64_MAX`/float64 溢位）／`getGuildMemberIds`／`reclaimExpiredMarketListings` 有界游標分批、`config.example.json` `economy(35)/settlement(19)/rateLimits(23)` 全鍵對稱與 `check-config` 摘要擴充、`setCouponExpiry`／`create-coupon` 不分大小寫一致、`countNewInventorySlotsNeeded` 排除滿疊列、`getEquippedInventory`／`countGuildRequests`／`createGuildNameLookup` 熱路徑優化／`adminCli` 消耗品堆疊對齊／嚴格 1P/2P `playerIdx` 檢核與 2P 精確 `uid` 道具操作（`C→S 274/285/286/329`）、`gracefulStop` 關服系統公告與 TX 排空、`index.ts` 雙次訊號強制停機與未捕捉例外 WAL 安全關閉、Docker 安全預設與實機啟動前置條件見 [`server/README.md`](../../server/README.md)。

---

## 1. 服務拓樸與埠口配置

客戶端透過 `multisvr.ssd`（16 個端點）連線登入伺服器，後續透過 `S→C 7` / `S→C 373` 取得目標 IPv4 (`u32`) 與 Port (`u16`) 並建立第二條 TCP 連線（雙 Socket 熱切換，見 `01` §2）。

在單一 Bun 程序內即可同時啟動多個監聽器：

| 服務模組 | 協定 | 建議預設埠 | 職責 |
|---|---|---|---|
| **Login TCP** | TCP | `3838` | `Connect` 握手、`.ssd` 初始同步、帳密驗證（`C→S 2/3`）、伺服器清單（`C→S 9`）、UDP 端點回報、頻道轉移（`C→S 8` → `S→C 7`） |
| **Login UDP Probe** | UDP | `3839` (`tcpPort + 1`) | 回應 `[0x03, 0x00, 0x05, 0xa6]` → `[0x03, 0x00, 0x02, 0xb3]` |
| **Channel / Game TCP** | TCP | `3840` | 大廳、準備室、對戰核心（水球／方塊／道具／死亡／結算）、聊天、紙條、情侶、公會、交易室 |
| **Shop / Market TCP** | TCP | `3841`（可與 Channel 共用） | 商場目錄／購買／酷碰／轉蛋、玩家拍賣市集（經 `C→S 6` 驗證 `authKey`） |
| **Square TCP** | TCP | `3842` | 祕密花園廣場（批次移動、水球、骨牌、廣場 PK） |
| **Game UDP Relay** | UDP | `3850` | 8-byte `[headerA][headerB]` 封裝之 P2P Relay 轉發與 `type=4` keep-alive |

> **本機測試提示**：`multisvr.ssd` 為 `ssi1` zlib 格式，開發階段可另建指向 `127.0.0.1:3838` 的測試版 `multisvr.ssd`（保留原檔備份），並於 `S→C 7` 回傳可達 IP（注意確認 `u32` 位元組序與客戶端 `inet_ntoa` 慣例一致）。

---

## 2. 編碼與加密實作要點（必讀防雷）

1. **Mode 0 `Connect` 不加密、無 `u16 opcode`**：
   - 連線建立後伺服器主動送出 Mode 0 幀（Lead Byte 低位元組指示 Mode 0），首 byte 為 `0x00`，`serverVersion` 必須為 **`34`**。
   - `sessionKey` 以原值寫入，**不可**預先遮罩；設定後 `sendSeq` 與 `recvSeq` 維持既有遞增邏輯。
2. **收發 Mode 不對稱**：
   - 客戶端 **C→S 全部走 Mode 2**（2-byte length `L ^ 0xA569` + XOR-CBC + 尾 1-byte `CRC8(seq, P)`）。
   - 伺服器 **S→C 連線後走 Mode 3**（4-byte length `L ^ 0x96CA5395` + XOR-CBC + 尾 1-byte `CRC8(seq, P)`）；收到 `Connect` 時 `sub_66163D` 即呼叫 `CPacketSocket::sub_724E70(sock, 3)` 切換至 Mode 3（`sub_626F1D` 於 `S→C 2` 與 `S→C 1` 間再次重申）。
3. **CRC-8 計算對象**：
   - 一律對**解密後的明文 payload `P`**（仍含欄位 XOR-BE 編碼）計算 `CRC8(seq, P)`，多項式 `0x07`（MSB-first）。
   - 上線前務必以 `01_TRANSPORT_AND_CRYPTO.md` §10 的 **TV1～TV7** 撰寫 `bun test` 單元測試驗證 100% 位元組一致！
4. **字元編碼 CP950（Big5）**：
   - `CA.exe` TW v34 使用 Windows Code Page 950（`sub_653B88`）。字串長度前綴為 `u16` 位元組數（含/不含 NUL 請嚴格依 `01` §6 `R_str`/`W_str` 規格）。
   - 建議在 Bun 中使用 `iconv-lite` 或預編譯 Big5/CP950 查表，避免 UTF-8 導致繁體中文亂碼或截斷。
5. **64-bit `u64` 與 `raw` 規則**：
   - `u64` 採 `XOR 0x71B18589`（詳見 `01` §6，切勿只看 Hex-Rays 忽略 `edx`）。
   - `SmartStream` 封包（`S→C 1, 2, 10, 51, 61, 64, 65, 66, 192, 201, 206, 207`）需原樣回傳 `u32 len + raw(len)`；若不需更新 `.ssd`，`192 / 2 / 1 / 51` 直接送 `u8 0` 即可。
6. **TW v34 條件旗標（`CNewConfig`）**：
   - **啟用 (`true`)**：`HasFlag(8)` 徽章/戰績、`HasFlag(13)` 自訂稱號、`HasFlag(17)` 轉蛋/購物車、`HasFlag(23)` 玩家市集、`HasFlag(30)` 公會系統、`HasFlag(36)` 廣場、`HasFlag(46)` 延伸數值、`HasFlag(64)` 模式16掉寶、`IsNation(8)` 台灣。
   - **停用 (`false`)**：`HasFlag(5)`、`HasFlag(11)`、`HasFlag(18)`、`HasFlag(25)`、`HasFlag(32)`、`HasFlag(34)`、`HasFlag(37)`（**勿送 S→C `67`！**）、`HasFlag(56)`（中途觀戰）、`HasFlag(58)`、`IsNation(1/2/4)`（KR/JP/CN 欄位一律省略）。
7. **反作弊與 NMCO**：
   - `S→C 322` / `C→S 363`（GameGuard）由伺服器主動發起；私有／開發測試伺服器若不主動發送 `S→C 322`，客戶端不會阻塞於挑戰流程。
   - `nmco3.dll`（Nexon Messenger）為獨立外部行程通訊，非核心遊戲 TCP 協定必要條件。

---

## 3. 分階段實作路線圖（MVP → 完整版）

### Phase 1：可進入選服與大廳（Vertical Slice 1）
```text
[TCP Connect → Login :3838]
  S→C  Mode0 Connect(ver=34, sessionKey, isLogin=1)
  C→S  0  (version/ssd checksums)
  S→C  192(0), 2(0), 1(0), 51(0)        # 4 包各 1 byte u8(0)
  C→S  2 / 31  (Login credentials)
  S→C  4  (result=0, serverFlag, playerCount, PlayerLoginInfo..., badgeDefs)
  C→S  9  (Request server list)
  S→C  10 (needUpdate=1, SmartStream server/channel list)
  S→C  12 (channel user counts)
  C→S  5  (Select channel: u8 chType, u32 chId)
  S→C  7  (ok=1, chType, chId, ipv4_host_u32, port=3840)

[TCP Connect → Channel :3840]
  S→C  Mode0 Connect(ver=34, sessionKey2, isLogin=0)
  C→S  6  (Session auth token / authKey)
  S→C  16 (Player state), 19 (CUserInfoMan), 48 (Permissions)
  S→C  208 (Enter lobby params + mapStreamAdler32), 206 (Map table)
  S→C  64 (Item catalog), 196 (Inventory), 198 (8 macros)
  S→C  13 (Channel feature flags -> switches to CLobbyStage), 78 (Ready)
  C→S  13 ↔ S→C 18 (Heartbeat ping every ~15-30s)
```

### Phase 2：大廳聊天、開房與準備室（Vertical Slice 2）
- 聊天：`C→S 16` → `S→C 20`；密語 → `S→C 22/23`；等待清單 `C→S 79` → `S→C 69`。
- 開房／進房：`C→S 75/76/77` → `S→C 82/83/84` + 大廳廣播 `S→C 87`（移除 `S→C 88`）。
- 槽位同步：`S→C 103`（`CSetPlayerOnPreparePacket`）、`S→C 104`（離房）、`S→C 136`（Host）。
- 準備／換隊／換角／選圖：`C→S 85/87/88/86` → `S→C 107/108/109/111`。

### Phase 3：核心對戰循環與 UDP Relay（Vertical Slice 3）
- 開局：`C→S 93` → `S→C 115`（切入 `CGameStage`）→ 等待全員 `C→S 130 (u8 1)` → `S→C 137`（含 `randSeed`、秒數時限與 UDP Relay `ip:port` + 10 槽 Peer 清單）。
- 移動：`MTUDPBase` 8-byte relay 轉發 P2P `CSendPacketUDP` ops `0..4`。
- 戰鬥：`C→S 107` 放泡 → `S→C 140`；`C→S 109` 引爆 → `S→C 139/141`；`C→S 108` 踢泡 → `S→C 142`；`C→S 110` 推箱 → `S→C 143`；`C→S 111/112` 撿/燒道具 → `S→C 144/145`；`C→S 113` 包泡/救援/死亡 → `S→C 147`。
- 結算與回歸：判定單隊存活／時間到 → `S→C 151`（`GameResultData`，更新 SQLite EXP/Lucci/戰績）→ `S→C 156`（回 `CPrepareStage`）。

### Phase 4：經濟、社交與進階模式
- **商場與背包**：`C→S 272..286` ↔ `S→C 191, 196, 199, 200, 203, 204, 205, 212, 255`。
- **MyInfo / 紙條 / 情侶**：`PUserInfoResult` (`S→C 73`)、`Memo` (`300..303` ↔ `242..246`)、`Couple` (`307..309` ↔ `250..254`)。
- **公會系統**：`C→S 335..356` ↔ `S→C 292..316`。
- **交易室 / 玩家市集**：`CExchangeStage` (`128..132`)、`CUserMarketStage` (`328..333` ↔ `281..291`)。
- **祕密花園廣場**：`CSquareStage` (`366..394` ↔ `327..355, 375..380`)。
- **特殊模式元件**：Captain、Survival、StageClear、Bula、RabbitCatch、AIBattle、Timebomb (`S→C 186`)、`CNetSyncMan` (`178..180`)。

---

## 4. 建議 `bun:sqlite` 資料表設計（WAL 模式）

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE accounts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  username     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,         -- Bun.password.hash() (argon2id)
  cash_balance INTEGER NOT NULL DEFAULT 0,
  ban_until    INTEGER,                -- NULL = 正常；unix timestamp
  created_at   INTEGER NOT NULL
);

CREATE TABLE characters (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id   INTEGER NOT NULL REFERENCES accounts(id),
  slot_index   INTEGER NOT NULL DEFAULT 0,
  nickname     TEXT NOT NULL UNIQUE,
  gender       INTEGER NOT NULL DEFAULT 0,
  level        INTEGER NOT NULL DEFAULT 1,
  exp          INTEGER NOT NULL DEFAULT 0,
  lucci        INTEGER NOT NULL DEFAULT 10000,
  wins         INTEGER NOT NULL DEFAULT 0,
  losses       INTEGER NOT NULL DEFAULT 0,
  draws        INTEGER NOT NULL DEFAULT 0,
  kills        INTEGER NOT NULL DEFAULT 0,
  points       INTEGER NOT NULL DEFAULT 0,
  custom_title TEXT NOT NULL DEFAULT '',
  title_style  INTEGER NOT NULL DEFAULT 0,
  intro        TEXT NOT NULL DEFAULT '',
  guild_id     INTEGER DEFAULT 0,
  guild_grade  INTEGER NOT NULL DEFAULT 0,
  emblem_a     INTEGER NOT NULL DEFAULT 0,
  emblem_b     INTEGER NOT NULL DEFAULT 0,
  emblem_c     INTEGER NOT NULL DEFAULT 0,
  UNIQUE(account_id, slot_index)
);

CREATE TABLE inventory (
  uid          INTEGER PRIMARY KEY AUTOINCREMENT,
  char_id      INTEGER NOT NULL REFERENCES characters(id),
  item_id      INTEGER NOT NULL,
  equip_slot   INTEGER NOT NULL DEFAULT 0,
  quantity     INTEGER NOT NULL DEFAULT 1,
  custom_text  TEXT NOT NULL DEFAULT '',
  expire_at    INTEGER NOT NULL DEFAULT 0, -- __time64_t (0 = 永久)
  flags        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE macros (
  char_id      INTEGER NOT NULL REFERENCES characters(id),
  slot_idx     INTEGER NOT NULL CHECK(slot_idx BETWEEN 0 AND 7),
  item_id      INTEGER NOT NULL DEFAULT 0,
  text         TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(char_id, slot_idx)
);

CREATE TABLE gifts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  to_char_id   INTEGER NOT NULL REFERENCES characters(id),
  sender_name  TEXT NOT NULL,
  gift_type    INTEGER NOT NULL DEFAULT 200,
  item_id      INTEGER NOT NULL,
  qty_or_days  INTEGER NOT NULL DEFAULT 1,
  message      TEXT NOT NULL DEFAULT '',
  claimed      INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE memos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  to_char_id   INTEGER NOT NULL REFERENCES characters(id),
  from_name    TEXT NOT NULL,
  body         TEXT NOT NULL,
  is_read      INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE couples (
  char_a_id    INTEGER NOT NULL UNIQUE REFERENCES characters(id),
  char_b_id    INTEGER NOT NULL UNIQUE REFERENCES characters(id),
  ring_level   INTEGER NOT NULL DEFAULT 1,
  points       INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE guilds (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL UNIQUE,
  master_id    INTEGER NOT NULL REFERENCES characters(id),
  join_mode    INTEGER NOT NULL DEFAULT 0,
  min_level    INTEGER NOT NULL DEFAULT 1,
  mark         INTEGER NOT NULL DEFAULT 0,
  intro        TEXT NOT NULL DEFAULT '',
  notice       TEXT NOT NULL DEFAULT '',
  points       INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE guild_posts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id     INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  is_notice    INTEGER NOT NULL DEFAULT 0,
  author_name  TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);

CREATE TABLE guild_requests (
  guild_id     INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  char_id      INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  message      TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  PRIMARY KEY(guild_id, char_id)
);

CREATE TABLE market_listings (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id    INTEGER NOT NULL REFERENCES characters(id),
  item_id      INTEGER NOT NULL,
  main_cat     INTEGER NOT NULL,
  sub_cat      INTEGER NOT NULL,
  price        INTEGER NOT NULL,
  quantity     INTEGER NOT NULL DEFAULT 1,
  status       INTEGER NOT NULL DEFAULT 0, -- 0=販售中, 1=已售未領, 2=已到期, 3=已結案
  expires_at   INTEGER NOT NULL,
  created_at   INTEGER NOT NULL
);
```

---

## 5. 建議專案目錄結構（TypeScript 7.1 + Bun 1.4.5）

```text
server/
  package.json
  tsconfig.json
  src/
    index.ts                  # 啟動 Login / Channel / Shop / Square / UDP
    config.ts                 # 埠口、版本(34)、頻道表、旗標
    crypto/
      sbox.ts                 # 0x8CE480 / 0x8CF480 靜態表
      crc.ts                  # CRC-32 + CRC-8 (poly 0x07)
      xorCbc.ts               # XOR-CBC + Lead Byte 編解碼
      framing.ts              # Mode 0/1/2/3 TCP 拆包與封包狀態機
    codec/
      cp950.ts                # Big5/CP950 編解碼
      reader.ts               # PacketReader (XOR-BE primitives)
      writer.ts               # PacketWriter (含 backpatch)
      smartStream.ts          # ssi1 zlib 壓縮/解壓
      structs.ts              # UserSummary / CSetPlayer / Accessory / GameResult
    db/
      schema.sql
      database.ts             # bun:sqlite 封裝
    net/
      session.ts              # TCP 連線上下文、sendSeq/recvSeq、Stage 狀態
      udpProbe.ts             # 登入 UDP 探測 (port+1)
      udpRelay.ts             # 8B header P2P Relay
    handlers/
      login/                  # 0, 2, 3, 8, 9, 10, 31...
      common/                 # 6, 13, 16, 29, 70, 72...
      lobby/                  # 67, 75..82...
      prepare/                # 83..98...
      game/                   # 107..159 + Room/Match 狀態機
      shop/                   # 272..293, 310..319
      social/                 # Memo 300..303, Couple 307..309, Guild 335..356
      market/                 # 328..333
      square/                 # 366..394
    tests/
      crypto.test.ts          # TV1..TV7 + CRC8 探測向量
```
