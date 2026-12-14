<!-- 拆分自 `docs/EXHAUSTIVE_INVENTORY.md` §I（環境限制與明確未完成項）。索引見 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md)。 -->

> 拆分自 [`../EXHAUSTIVE_INVENTORY.md`](../EXHAUSTIVE_INVENTORY.md) §I（環境限制與明確未完成項）。本文「本文件」皆指原文（即該索引檔）。

## I. 環境限制與明確未完成項（不虛報）

1. ~~`bun test` 未重跑~~ **已解決（2026-12-10）**：`bun` 1.4.5 由 npm registry（`registry.npmjs.org`）
   安裝成功；完整重跑
   **221 pass / 0 fail / 48,759 expects / 3 檔**；並修正 Phase 143 doc-parity 測試之過期 `187 → 189` 斷言（見
   §G-30）。
   `tsc --noEmit` 亦通過。
2. **無 Windows 實機**：CA.exe 端對端渲染／GUI 行為未驗證；僅逆向＋協定級 E2E（`e2e_server.test.ts`，46,993 行；
   `#152` 為當時值；現行值見 `docs/inventory/MAINTENANCE_LOG.md` 最新條目）覆蓋。
3. **官方營運資料**：catalogs 為重建/示範；`.ssd` 官方簽章驗證不存在（僅 CRC/表結構）；
   **570 地圖 2.5D 全量渲染已於 `#142` 實測完成**（570/570、0
   missingSprites、9,958 sprite 解析、3,852 固定道具全部繪製、0 failures）；官方營運資料（catalogs 為重建/示範；`.ssd`
   官方簽章驗證不存在）
   仍為外部限制。
4. **外部契約**：SSO／金流／官方 IdP 無法補齊（無金鑰）；Beanfun 為本機 dev 預設。
5. **歷史暫存檔**：`fix_*.ts`、`*.patch`、`test_wrapper*.js`、
   `tests_backup/`（實為**設定＋`.ssd` 備份，非測試程式**，名稱具誤導性）、
   `run_test_server_cwd*.js`、`C`（16 B，內容 `=== S- 130/131:`，shell 重定向殘留）等根目錄暫存物（untracked）
   **已於 #72
   依使用者裁定刪除**。
5b. **重複目錄**：根目錄 `assets/`（93 KB）與 `server/assets/`（83 KB）皆為 4 個 `.ssd` 之
**未被任何程式碼／文件／compose 引用**的
byte-identical 副本（md5 與根目錄 loose `.ssd` 完全一致；compose 僅掛載根目錄 `../csysstr.ssd` 等 loose 檔）——
屬冗餘重複，**已於
#72 依使用者裁定刪除**。
5c. **`tests_backup/config.json`**：舊 dev 設定（`127.0.0.1`、`0.0.0.0` 綁定、Argon2id `4096 KiB`／`time=1`、
Argon2id 弱參），**無任何密鑰／憑證**；僅供對照，**已於 #72 依使用者裁定刪除**。**（本輪第五續位元級複核：`tests_backup/` 全 6 檔皆與倉庫內對應檔逐位相同，
零唯一資料——已於 #72 裁定刪除。）**
6. **Lockfile**：`server/bun.lock` 已於 2026-12-10 以 `bun install --lockfile-only` 重新產生並**入庫**（bun 1.4.5、
   29 packages），`Dockerfile` 之 `--frozen-lockfile` 建置與 fresh clone 一致；`npm` 產物 `package-lock.json` 不存在、
   未產生。
7. ~~交付未 commit／未 push~~ **已解決（2026-12-10 #66 起）**：`docs/`、根目錄 `*.md`、`.github/workflows/ci.yml`、
   `server/` 原始碼與資產均已入庫並推送至 `origin arena/4d7fcb9c-bnb-tw-34`（merge `2788458` 起；`a43fe47` 為 #66 當時之現行值，
   其後每輪皆入庫並推送，現行 HEAD 見 `git log`）；`assets/` 重複目錄已於 #72 刪除。唯一不入庫者為 `.gitignore` 列舉之本機檔（
   `server/config.json`、`server/data/*.db*`、`node_modules/`、`coverage/` 等）。
   - **2026-12-13 第十五輪勘誤**：上述「每輪皆入庫並推送」於**本 clone 原先不成立**——此 clone（2026-12-13 11:26 自 `github.com/chuicb/BnB_TW_34` clone）的 `HEAD`＝`f31c03f`「Initial commit」，僅 33 個客戶端二進位為 tracked，`README.md`／`docs/`／`server/` 等全部為 untracked（`git status` 全 `??`）；先前各輪 commit 記錄不在本 clone 中。**結案（同日）**：`git fetch` 後確認遠端 `arena/4d7fcb9c-bnb-tw-34` 實為完整歷史（178 commits，頂端 `dac068c` 第十三輪）；本樹工作成果以僅九檔差分 **`c753996`** 入庫並推送（`dac068c..c753996`；`da46cb3` 全量 import 暫存 commit 未推送，其樹與 `c753996` 相同）。**CI run `49108394024` success（build-and-test）**。
8. **Docker build 未實際執行**：沙箱無 `docker` daemon；Dockerfile 為靜態審核＋測試 `Docker & doc parity` 斷言（
   `net.createConnection`／`030002b3`／`/health`，通過）＋
   `bun install --frozen-lockfile --production --dry-run` 驗證依賴解析（通過）＋`makeMultisvr.ts` CLI
   實際產生並比對位元組（通過）＋**2026-12-13 第十二輪腳本級重驗**：HEALTHCHECK 內嵌 `bun -e` 探針
   （第十二輪已修正其 `/health` fetch 未捕獲例外路徑——改 `.catch(() => null)`＋`!r || !r.ok` clean exit 1）對真實實例實測——
   健康 exit 0／TCP 關閉 exit 1／UDP probe 關閉 exit 1／metrics 關閉 clean exit 1（修正前 metrics 關閉＝未捕獲
   `TypeError`＋exit 1）；`docker build .` 與 compose 起服務須於具備 Docker 的環境驗證。

## II. DA:0 裁定（lcov 未覆蓋執行行，2026-12-13 第二十輪）

> 測量方法：`bun test --coverage --coverage-reporter=lcov` 重生 `coverage/lcov.info`，以 `DA:<line>,0` 計數；`coverage/`
> 為 `.gitignore` 產物，驗後即刪。現行值（2026-12-13 第二十輪，本條目落筆時實測）：**全量 736 pass／0 fail／2,338,804 expects／15 檔**；
> `tsc --noEmit` **0 錯誤**；lcov **98.09% line（25,143/25,632）／97.89% function（1,395/1,425）／files＝44**；
> **DA:0 ＝ 489 行／20 檔**（2026-12-13 第十九輪 lcov 基準為 530 行／20 檔；Δ＝−41，本輪新增 40 條確定性測試：
> Phase 231i ×29／231j ×9／231k ×1，`tests/da0_handler_arms.test.ts` 1,011→1,878 行）；src **37,795 行／45 檔**（本輪 src **零變更**）。
>
> **誠實聲明（必讀）**
> 1. **DA:0 不等於缺陷**，亦不等於「待補測工作清單」。lcov 的 DA 是「執行行未被任何測試路徑觸發」，很多是程序邊界、
>    競態防禦、或工具進入點；把它們全數寫成測試會迫使偽造不可能的場景。
> 2. 本章**不虛報**：A 類（可確定性直測）者，本輪落測者即標「已補」；**未落測者如實列出**，不併入 B/C/D 充數。
> 3. 本章未逐行展開者，按檔案分組裁定（組內以檔案主要可達性判定）；逐行清單不入庫（測量易漂移），以本章的裁定為準。
> 4. 本章**不改寫**歷史稽核段落中任何過去數字。

### II-1. 裁定類別

- **A（直測候選）**：確定性可補測。本輪已補 → Phase 231i／231j／231k；本輪未補者 → 見 II-4「仍待補測」。
- **B（競態／故障注入）**：需 mid-flow 干預（socket 於 await 中關閉、DB 交易中被另一連線搶先改變、TOCTOU 轉瞬空窗）。
  單程序確定性測試不可構造；以**同步清理路徑**（見 server.ts `handleSessionClose` 之 `clearOutboundSocialPending`／
  `abortIncomingCoupleProposals`）已證明這些臂在同一執行緒內順序執行下不可達。不補測、不 faked-green。
- **C（環境／工具不可達）**：CLI 工具進入點、真實網路錯誤回呼、`Bun.serve` 在呼叫 `fetch` **之前**即拒絕畸形 request-target
  （`*`、反斜線、absolute-form；probe 實測空回應）等；於本沙箱（無 docker、無真實網路錯誤、無 CA.exe）不可觸發。
- **D（縱深防禦／結構不可達）**：上層守衛已排除的下層防禦臂、恆真前置條件保證的 `else` 分支。

### II-2. 本輪**已補**的 DA:0 臂（Phase 231i／231j／231k，`tests/da0_handler_arms.test.ts`）

| 臂（src 行，第二十輪 lcov 前口徑） | 測試（節選） |
|---|---|
| `social.ts` 空 receiver／自寄／空 body → S->C 242 u8 11/12/13 | memo ×4（空 receiver、空 body、查詢窗耗盡 14、memo 窗耗盡 14、收件箱滿 BoxFull 14）＋ASCII NOCASE sender 解析 |
| `social.ts` couple propose 空 target／自寄／同 account 不同大小寫／同 2P socket 伴侶 | S->C 253 u8 0 u8 4/5 ×4 |
| `social.ts` board action 0/1/2/4 短包、action>4、guildId=0 → S->C 309 | 短包解析臂 ×7（含 962-963、983-984 兩條 action 入口閘） |
| `social.ts` board 非成員 query 窗耗盡 → 309 u8 u8 0；成員 memo 窗耗盡 → 309 u8 0 u8 0 | 非成員 deny、officer memo deny ×2 |
| `social.ts` guild create 未達 guildCreateFee → 296 u8 0；basic-info 查無公會 → 295 u32 0 u8 0 | gate ×2 |
| `social.ts` guild apply 全員（member_count == member_limit）→ 298 u8 3；非 officer 成員 CS 339 拒絕 → 300 u8 0；action 1 拒絕不存在請求 → 300 u8 0 | guild ×3 |
| `social.ts` CS 357 invite reply：dangling targetCharId → pending targetName；兩者皆缺 → 收件方 own nickname | invite fallback ×2 |
| `social.ts` CS 352 stale-cached officer memo 窗耗盡（DB 已有 officer 身分、session 快取仍為非成員）→ 312 u8 0；CS 353 wait-summary 無公會無 pending → 310 str("") str("") u32(0) | stale-officer deny；wait-summary 空紀錄 |
| `social.ts` board delete 於 author_char_id=0 舊帖 → nickname fallback 授權 → 309 u8 1 u8 1；submaster（grade 2）降 officer → 300 u8 1 | board author fallback；demote arm |
| `shop.ts` 已裝備商品不可賣 → 212 u8 1；sellBackLucci=0 商品不可賣且不銷毀 → 212 u8 1；lucci+payout 溢位 MAX_U32 → 212 u8 1 不付款；gacha ticket 已裝備 → 255 u8 0 | sell ×3、gacha ×1 |
| `social.ts` invite reply fallback、couple propose——見上 | — |

### II-3. 逐檔裁定（現行 489 行／20 檔，2026-12-13 第二十輪實測）

**`server.ts`（65）**：89–101、113（啟動／解析／banner CLI 分支，C）；186–191、220–225、244–262、267–268、282–295
（啟動期子系統錯誤／`EADDRINUSE` 等環境分支，C）；64、429–430（metrics 埠：`Bun.serve` 在 `fetch` 前即拒絕畸形
request-target，`*`、反斜線、absolute-form probe 皆空回應——不可構造，C）；506、519、574–577、589（`gracefulStop`／
reaper／`drainMs` 競態與 process-exit 路徑，B）。→ **C/B 為主，無 A 直測候選剩餘**（II-4 未列入 server.ts 項）。

**`game.ts`（63）**：120–130（match timeout 結算 `forceSingleSurvivor`＋timeout tiebreaks：mode 1/10 kills、2 bula tiles、
4 rabbit scores、12 captain、13 timebomb holder，**A 直測候選，本輪未落測**）；172–173、181（`′` 旗標 glue，D）；
289–291、613–615（monster／stage-clear 補賞臂，A 候選）；553（extraReward 全零 → 預設 coin tail，**A，未落測**）；
916、949–950（case14 voiceIdx 尾隨 str 截斷 catch、freeRescuesLeft 耗盡）；1271、1278–1279（CS 132 `b0` 分支）；
1385、1405、1419–1423、1446、1522–1524、2178、2191–2192、2398–2399、2442–2443、2504、2533–2534、2590–2624、2693–2694
（settlement／互動磚／拾取／couple 積分段之兜底臂——多數 A 候選、少數需多 session 併發（B））。→ **A 候選為主，見 II-4**。

**`login.ts`（61）**：310–312、360–362、374–400、564–565、615–617、642–658（密碼錯誤／鎖表／`createAccount` 於
`session.closed`／rollback 之 `catch` 臂）；693–714（`createAccount` catch → SC 6 u8(1) 群；多為 rollback 路徑，需故障注入，B）；
796–798、882–888、941–942（auto-ban／token revoke 競態，B）；1176–1179、1219、1247–1250（GM／鎖定兜底，D）。

**`room.ts`（32）**：369–370（`password` `str()` catch → 格式壞包 throw，B：Bun 內建 reader 對截斷 str 會 throw，已由 C 類
壞包覆蓋之外的新形態）；417–420（Square reservation TTL 刪除競態，B）；508–510、774–779（join-fail／room-count 兜底，
B/D；774–779 為 A 候選）；1312–1313、1378–1379、1384–1385、1436–1437、1524–1526、1617–1618、1706、1788–1789、2056、
2083–2084（容量／清理／kick 路徑競態，B）。

**`social.ts`（15）**：494（couple reply `proposer` 離線 fallback——socket close／return-to-select-server 皆**同步**清除他 session 之
外發提案（`server.ts` close path 與 `login.ts` C->S 12 路徑），單執行緒不可達，D/B）；517（couple purge loop 之
第三方 `pr.fromCharId === p.character.id` 自參臂，B）；606（`pendingGuildInvite` 無 `targetCharId` 舊欄位後援，D）；
783（`resolveSessionPlayerByNick` 必回落 `session.primary`，ch 恆真，`: null` 臂結構不可達，D）；
1026–1029（`chargedAccId !== p.account.id` 之二次 burst 閘——需 2P 雙 session 於快取與 DB 之間分歧，B）；
1273–1277（`addGuildMemberDirect` 於 pre-check 通過後於交易內轉敗之 TOCTOU 空窗，B）；
1336–1338（`removeGuildMember` 對已確認 guild_id>0 的角色回 false，縱深防禦，D）。

**`shop.ts`（31）**：129、130（`bestEquipped` tie-break `equip_slot` 相等比較臂，A 候選）；289（category 38 title-ticket 價格級
臂，A 候選）；297–298（`acc`／`ch` 缺失 → `sendBuyFail(1)`，故障注入，B）；315–317（`expandPackageItems` 拋例外之 catch →
`sendBuyFail(1)`，**A 候選**：外部 config 可構造壞 package）；477–478（gift claim 展開 catch，A 候選）；
711–712、725（空白 custom title 清除 → `titleTextCleared` 臂，A 候選）；802–803（`hasNonGiftableChild` catch，A 候選）；
960–965（coupon 展開拋例外 → S->C u8 99 ErrorCoupon，**A 候選**：coupon 白盒可 seed）；
1089–1090（sell 之 owner account 缺失，B）；1535–1537、1673–1674（gacha／egg-hammer 已用 ticket 與獎品同 itemId 且
stackable 之 netDelta=0 最佳化臂，A 候選但 setup 長）；1859–1861（guild mark 消耗失敗，D）；1900–1901（egg-hammer
`GUILD_LIMIT_MAX` 拋例外路徑，B/D）。→ **多數 A 候選（configure package／coupon 注入），見 II-4**。

**`udp.ts`（40）／`smokeProbe.ts`（40）／`makeMultisvr.ts`（36）／`packArchive.ts`（18）／`packSubformats.ts`（16）／`spritePng.ts`（10）／`adminCli.ts`（5）**：
CLI／socket／服務工具進入點與錯誤回呼；於本沙箱（無真實網路錯誤、Windows 實機、正式官方簽章）不可構造，**C**；
少量為解析器防禦臂（D）。

**`square.ts`（16）／`world.ts`（15）／`lobby.ts`（10）／`common.ts`（9）／`database.ts`（5）／`catalogs.ts`（1）／`router.ts`（1）**：
多人競態／輻射與兜底臂，B/D；`world.ts` 之 1211、1215–1217（sliding-window tracker 滿額驅逐臂，C 需要
`MAX_ACCOUNT_RATE_TRACKERS` 條目——可白盒構造但成本高，列入 II-4 A 候選）；`database.ts` 5 臂為 schema 遷移兜底（D）。

### II-4. 已知仍可直測、**本輪未落測**（A 類待補，不併入 B/C/D 充數）

1. `game.ts` 120–130（timeout settle forceSingleSurvivor／tiebreaks）、553（extraReward 全零）、916、949–950（case14）、
   1271、1278–1279（CS 132 b0）；
2. `game.ts` 1385、1405、1419–1423、1446、1522–1524、2178、2191–2192（互動磚／NPC／拾取兜底臂）；
3. `game.ts` 2398–2399、2442–2443、2504、2533–2534、2590–2624、2693–2694（settlement couple／captainKillerSlot 兜底）；
4. `room.ts` 774–779、369–370（cfg 擋板）、508–510（join fail 補強）；
5. `login.ts` 796–798、882–888、1247–1250（auto-ban／GM 兜底）；
6. `shop.ts` 129、130、289、315–317、477–478、711–712、725、802–803、960–965、1535–1537、1673–1674；
7. `social.ts` 1026–1029（需 2P 雙 session 快取／DB 分歧——接近 B，若有雙 session fixture 可轉化）；
   `world.ts` 1211、1215–1217（tracker 滿額驅逐）、`lobby.ts` 全數；
8. `192→567` 連線中斷鏈不變量（既有 Phase 231 之 DA:0 不構造新 payload writer 的口徑不變）。

### II-5. 不宣稱

- Docker 未實跑；CA.exe 未點按；官方營運資料＝重建／示範；`.ssd` 無官方簽章驗證。
- 本章**不**宣稱「DA:0 已清零」或「全覆蓋」；僅宣稱 489 行已逐檔裁定，且其中可直測者之處置如上。
- CI 綠燈不外推至官方環境；`bun test` 為 TW v34 協定級黑箱 E2E＋單元，不等於 Windows 實機 GUI 驗證。

### II-6. 現況更新（2026-12-05，`#154` 第三十輪實測）

> 覆蓋率口徑已隨補測演進（#153→本輪）：DA:0 **391 行／19 檔（#153）→ 349 行／19 檔（Phase 234c–234e）→ 308 行／18 檔（本輪實測）**；
> 測試 **774 → 798 → 812 → 813 pass／0 fail**；expects **2,339,043 → 2,339,235**；15 檔；`tsc --noEmit` **0 錯誤**；
> lcov **98.80% line（25,324/25,632）／files＝44**（驗後 `coverage/` 已刪）。src **零變更**（本輪全部為
> `tests/da0_handler_arms.test.ts` 新增 16 例 deterministic 測試；全檔現 153 例）。

- **`login.ts` 61 → 6 行**（本輪 Phase 234c/234e/234f 共消化 55 行）：
  - 已落測：TW rename-card 交易 1P/2P 消費失敗與 2P rename 衝突（`642/645-649` 系，white-box 注入
    `consumeOneInventoryItem` false／`renameCharacter` false，交易回滾、SC 6 u8 1）；Beanfun create 失敗
    三態（首筆 throw、第二筆 throw＋orphan rollback｜orphan rollback 的 DELETE 亦 throw → best-effort 吞掉，
    `693-705` 系）；C→S 29 str 宣告長度超限 → `796-798` SC 33 u8 7；password-change socket 於
    `updatePassword` 後、revoke 前關閉 → `941-942`（撤銷 token 靜默返回）；channel 重驗 token 指向
    方形/未知頻道且「預設 battle ch」亦為 square 時 `1176-1179` SC 14 u8 2；TW Beanfun mode 2 無
    secondary／第二 nickname 預存／rename tx `consumeOneInventoryItem` throw／截斷 n2 吞包＋session 續答／
    C→S 4 截斷吞包／C→S 29 截斷 username／C→S 6 重認證先 leaveCurrentRoom／`allocateSquareSlot()=-1` →
    `564-565/615-618/642-714/796-798/882-888/941-942/1176-1179/1219/1247-1250` 系全部消化（Phase 234d 十一行
    中的十行＋`1219/1247-1250`）。
  - 仍存（**D 級縱深防禦，數學/結構不可達**）：`310-312`（`until` 恆為 `(Date.now(), Date.now()+10年)`
    有限 ms 值，`new Date(until + TW_TZ_OFFSET_MS)` 恆為有效 Date——內層 `else` 無效日期臂不可達）；
    `615-617`（mode 2 且 `session.players[1]` 缺失於 `:571` 先行拒絕，到達處恆 `secondary !== undefined`——
    雙重檢查之下層防禦臂）。
- **`lobby.ts` 10 → 0 行**（`241-242`：invitedRooms 超出 32 筆驅逐最舊者——white-box 預填 32 筆 stale 條目後
  以 C→S 21 邀請觸發，pass）。
- **`game.ts` 16 行、`room.ts` 12 行、`square.ts` 13 行、`social.ts` 15 行、`shop.ts` 7 行、`world.ts` 6 行、
  `packArchive.ts` 18 行、`packSubformats.ts` 16 行、`spritePng.ts` 10 行、`server.ts` 65 行、`udp.ts` 40 行、
  `smokeProbe.ts`／`makeMultisvr.ts`／`adminCli.ts`／`catalogs.ts`／`common.ts`／`router.ts`（共 95 行）**：
  裁定分類沿用 II-3（B/C/D 為主）；其中 `game.ts`、`room.ts` 的 A 候選（II-4 §1–§4）與 `shop.ts`、`social.ts`、
  `world.ts` 之 A 候選（II-4 §6–§7）仍未落測，列於 II-4 不變。
- **II-4 第 5 項（login.ts 796–798、882–888、1247–1250）已全部落測完畢**，此後 II-4 原第 5 項不再列待補；
  II-4 其餘項不變。
- 本章**不**宣稱「DA:0 已清零」；現行 308 行已更新裁定如上；歷史數字（489/530/448/391/349）一律保留不動。

---

*本文件為 Phase 178 竭盡式盤點之權威清單；後續若發現新項目標，請更新本表並重跑 §H 驗證。*

### II-7. 現況更新（2026-12-05，`#155` Phase 234g／234h 實測）

> 覆蓋率口徑隨補測演進（#154 308 行／18 檔 → 本輪實測）：DA:0 **282 行／17 檔（本輪實測）**；
> 測試 **813 → 828 pass／0 fail**；expects **2,339,235 → 2,339,383**；15 檔；`tsc --noEmit` **0 錯誤**；
> lcov **98.85% line（25,350/25,632）／files＝44**（驗後 `coverage/` 已刪）。src **零變更**（本輪
> `tests/da0_handler_arms.test.ts` 新增 15 例；全檔現 **167 例**）。

- **`game.ts` 16 → 2 行**（`2191`、`2192`）：pairs 建構段已以 `width/height = min(grid.width|height, TW_V34_ITEM_GRID_DIMENSION)`
  箝位且越界直接 `continue`（計入 `mapTileRejected`），內層雙重檢查在 `tileGrid` 存在時數學不可達
  —— **D 級縱深防禦**，與 II-6 `login.ts` 310-312／615-617 同級定性，**任何測試不得宣稱覆蓋此二行**；
  Phase 234g 之測② 原名稱／註解標註「game.ts 2191-2192」屬**虛標**，本輪已更名為「pairs-clamp arm …… NOT game.ts 2191-2192」。
  其餘 14 行（172-173/181、2398-2399、2442-2443、2504、2533-2534、2590-2591、2693-2694）皆由 Phase 234g 落測。
- **`room.ts` 12 → 0 行**（全數落測，Phase 234h 7 例）：
  - kick 驅逐（`evictRoomSlot` 1312-1313）／vote-kick（`handleVoteReply` 1384-1385）之
    `players[playerIdx]?.nickname ?? primary?.nickname ?? ""` 鏈——白箱清空目標 session `players` 後，`players[0]`
    亦缺 → 落到 `""`；assert S→C 112 `str == ""`／`handleVoteReply` ballot 建立（S→C 113 u8 0）。require：≥3 human sessions、kind≠exchange。
  - C→S 101 SSN confirm（`handleExchangeTargetConfirm` 1617-1618）：declare `str` 長度 > remaining → `r.str()` throw → catch 靜默 return；client 需送超限 payload 並以 ping sync 驗活（無 S→C 132 發出）。
  - start-game `startTileGrid` else 臂（1706）：白箱清空 `world.mapDefMap` 使 `startMapDef` falsy → `room.liveBoxGridRef = null` 照常建局；assert 115 仍抵達且 `room.mapId > 0`。
  - ten-slot S→C 115 DB 回退鏈（1788-1789）：ten-slot 通道（channelType 43）+ `slot.session.players = []` → cachedPl/players.find 雙 miss → `world.db.getCharacterById` 命中編碼；assert ≥1 端仍收 115 且內容源自 DB row。
  - exchange 完成鏈：title ticket 觸發 `syncCharacterCustomTitle`（2056）；`otherNick` 之 DB 回退（2083）與 `""` 終臂（2084）。
    關鍵素材更正：**catalog itemId 3001（自訂稱號券）`marketable:false`，exchange offer 拾取路徑會靜默丟棄**
    （`if (!def || !def.marketable) continue;`）——前輪 memory 註記「3001 為標準測試素材」**證偽**，本輪改以
    `extraShopItems` 注入 synthetic marketable title ticket（itemId 9904，category 36，role `title_ticket`）。
    tax 臂需 `economy.exchangeTaxBps > 0`（預設 0 使 tax 塊永不可達），以 `loadConfig override` 2000（20%）啟用；
    20% of 100 = 20 稅燃（`[INFO] exchange_tax_collected` 實證）。2084 以 call-counting white-box 注入
    「A 角色第 3 次起 `getCharacterById` 回 `null`」（tx 一次、cache sync 一次、tax notice 一次），assert 送出的 partner name 為 `""` 而非 throw。
    2056 僅當 **partner（非確認方）offer 含 title ticket** 時觸發（`offB.items.some(isTitleTicketDef)` → `syncCharacterCustomTitle(otherSlot.charId)`），測試之 tickets 置 A 方、由 B 確認成交落測。
- **`login.ts` 6 行**（310-312／615-617）D 級不變（II-6 裁定不動）；`social.ts` 15、`square.ts` 13、`shop.ts` 7、
  `server.ts` 65、`udp.ts` 40、`smokeProbe.ts` 40、`makeMultisvr.ts` 36、`adminCli.ts` 5、`world.ts` 6、
  `packArchive.ts` 18、`packSubformats.ts` 16、`spritePng.ts` 10、`catalogs.ts` 1、`common.ts` 1、`router.ts` 1、
  `game.ts` 2 → 合計 **282 行／17 檔**（本輪實測驗證後數字）。
- 本章**不**宣稱「DA:0 已清零」；歷史數字（489／448／391／349／308／294）一律保留不動。

### II-8. 現況更新（2026-12-05，`#156` Phase 235 實測）

> 覆蓋率口徑隨補測演進（#155 282 行／17 檔 → 本輪實測）：DA:0 **269 行／15 檔（本輪實測）**；
> 測試 **828 → 835 pass／0 fail**；expects **2,339,383 → 2,339,408**；15 檔；`tsc --noEmit` **0 錯誤**；
> lcov **98.95% line（25,363/25,632）／files＝44**（驗後 `coverage/` 已刪）。src **零變更**（本輪
> `tests/da0_handler_arms.test.ts` 新增 **7 例**；全檔現 **174 例**）。

- **`world.ts` 6 → 0 行（全數消化）**：
  - `727-728`（`sessions` 內既有玩家帶 `authKey` 碰撞 → `inUse=true;break`）：white-box 腳本化
    `crypto.getRandomValues` 序列（0x0badc0de → 0x1234abc0），前者被假 session 占用，斷言第二次發 key 回傳後者、呼叫次數＝2。
  - `733`（64 次 CSPRNG 全產生 0 key → `throw new Error("Failed to allocate unique CSPRNG authKey")`）：white-box
    patch `getRandomValues` 恆 0（0 → `continue` 臂一併覆蓋），`WorldState.prototype.allocateAuthKey.call(fake)` 斷言 throw。
  - `1498-1499`（通道滿額 → `reapOrphanRooms(60_000)` 收回 stale 0-player 房間 → **第二次掃描命中 slot**）：
    `startSrv({ economy: { maxRoomsPerChannel: 1 } })`，先建 battle 房間並 `createdAt -= 120_000`，再建房斷言 roomId 復用回 1。
  - `1746`（`Fx.idx` 讀取 throw → catch → 回傳空表，callers 依賴 pre-defined `MapDef.fxMapIdx`）：對 `assetsDir`
    放一個名為 `Fx.idx` 的**目錄**（`existsSync` 通過、`readFileCappedSync` 拋 EISDIR），斷言回傳空 Map。
- **`common.ts` 1 → 0 行**：`825`（package 子項 `days=0` 且 `/give` 未給 `daysRaw` → `expireMs = 0` 臂）——GM `/give`
  9909→9908(days=0) 無 daysRaw，斷言 child `expire_ms === 0`。
- **`shop.ts` 7 → 2 行**：
  - 已落測：`1859-1861`（C→S 377 `handleUseGuildMarkItem`：`consumeOneInventoryItem` white-box stub→false →
    tx 回 false → **S→C 353 u8(27)** UseInvalidItem，不消耗、不成敗時回落 0）；`1900-1901`（C→S 383
    `handleUseGuildLimitItem`：`expandGuildMemberLimit` stub→null → tx 內拋 `GUILD_LIMIT_MAX` → **catch 臂** →
    `expanded=false` → S→C 356 u8(27)；member_limit 仍小於 `guildMaxMemberLimit`，`!expanded` 臂經 catch 而非 `return false` 進入）。
  - 仍存：`1089-1090`（生效中續費為 cash 幣種之**第二個**帳號於 tx 後 `getAccountById` 回 null →
    `handleQueryBalance` 回退；account 列消失只能經 FK cascade，現行 schema 不可產生 → **D 級縱深防禦**）。
- **`server.ts` 65 → 64 行**：1 行隨 Phase 235 新測之 socket drain/close 路徑附帶消化，**未刻意針對、亦未指名宣稱**；
  其餘裁定（64 行）如下（號次沿用 II-3）：
  - `64`（`ignoreCloseRace` catch，shutdown close race）→ C；`89-96`（`strictMapTileValidation`＋損毀 `Fx.idx` →
    啟動照常、warn 降級）→ **A 候選**（`startSrv({ strictMapTileValidation: true, assetsDir: <含損毀 Fx.idx 目錄> })` 可直測）；
    `99-101`（`WorldState` ctor 拋錯 → db.close＋rethrow）→ C（無注入 hook）；`113`（`rejectConnection` `socket.end()` 拋錯，
    close race）→ C；`186-191`（`onOversizedPacketDropped` → `oversizedPacketsDropped++`＋warn）→ **A 候選**（white-box stub
    `session.codec.encodeServerPacket` 使其 throw，斷言 metric 與 warn 事件；payload 需 >131,070 B 或直接 stub）；
    `220-225`（framing error → cleanup → `cleanupSession` 再拋 → `tcp.framing_cleanup_error`）→ C；`244`（非 RangeError handler
    例外 → `handlerErrors++`）→ **A 候選**（stub 任一 handler 路徑 DB 拋錯即可，如 guild op 內 `db.getGuildById`→throw）；
    `252-262`（`enqueueDispatch` 回 false → `cleanupSession`＋break；`MAX_DISPATCH_QUEUE_DEPTH=256` 觸頂或 session 已關閉）→ C/B
    （需派發深度 256 觸頂且 handler 掛起）；`267-268`（`drain` → `flushPending`）、`282-295`（`close`/`error` 事件雜項與
    cleanup 再拋）→ B/C；`429-430`（metrics `Bun.serve` 在 `fetch` 前即拒絕畸形 request-target）→ C（probe 實測空回應，不可構造）；
    `506`／`519`／`574-577`／`589`（reaper／gracefulStop／`drainMs` 競態與 process-exit）→ B。→ **A 候選 3 群（89-96、186-191、244），見 II-4 補充**。
- **`udp.ts` 40 行**（沿用 II-3 定性，補充可達性註記）：`29-31`（world-less standalone logger fallback）→ C；
  `140-141`／`331-332`（kernel `flags.truncated` MSG_TRUNC）→ C；`196-197`（world 存在時 `sock.send` 回 false →
  `udpSocketErrors++`；`if (sent)` 成功臂 194-195 已由 e2e UDP probe 測試覆蓋）→ C（OS 拒發不可構造）；`199-200`
  （`sock.send` 拋錯 → `udpSocketErrors++`）→ C；`204`／`206-210`（probe `error` 事件）→ C；`234-235`（probe sweep catch）→ D；
  `497-503`（relay reply-fail／`sock.send` throw → `drop()`＋`udpSocketErrors++`）→ B/C；`509`／`511-512`（`relayOneFrame` catch →
  drop＋`udpSocketErrors++`）→ A/B（大 inner payload 誘發 `encodeMtUdpFrame` RangeError 大概率可達，需 relay 整合 fixture，**待驗證**）；
  `516`／`518-522`（relay `error` 事件）→ C；`542`／`544-548`（relay sweep catch；內部僅 Map 操作與 logger，不會拋）→ D。
- **`social.ts` 15 行**：`494`（couple reply，`proposer` 不在 active gameplay → `prop.fromPlayerIdx` 回退）→ **A 候選**（channel 端
  雙人 couple 協議 fixture；既有 couple 測試皆於 match 內，故此臂未觸發）；`517`（purge loop 第三方自參臂
  `pr.fromCharId === p.character.id`）→ B（需多 session/2P fixture）；`606`（`pendingGuildInvite` 無 `targetCharId` 舊欄位後援——
  現行路徑恆寫 `targetCharId`）→ D；`783`（`ch` falsy → `: null`——`resolveSessionPlayerByNick` 恆回落 `session.primary`）→ D；
  `1026`（`isDelete` 且 `allowWriteBurst` 耗盡靜默 return）→ **A 候選**（`maxWritesPerWindow=1`，board delete 臂）；
  `1028-1029`（`allowMemoBurst` 耗盡 → `sendReply(false)`＋return）→ **A 候選**；`1273-1277`（open recruitment join，
  `addGuildMemberDirect` 於 pre-check 後 tx 內轉敗 → **S→C 298 u8 3** CannotJoinOverflow）→ **A 候選**（stub `addGuildMemberDirect`→null，同 234h call-counting 模式）；
  `1336-1338`（非 master `removeGuildMember` 回 false → `w.u32(0)`）→ **A 候選**（stub `removeGuildMember`→false）。
- **`square.ts` 13 行**：`253-254`（`measured.length + 4 > MAX_RX_PACKET_LEN` → `session.close()`；現行 serializer 無法產生此大包，
  「fail closed if a FUTURE serializer violates that」）→ D；`506`（domino ignite **head 臂**：blast 命中 `headX/headY` 而非
  `startX/startY`）→ **A 候選**（多格 domino＋爆破落在 head tile；既有 domino 測試只命中 start 臂與 1 格 domino）；
  `527`／`529-534`（fuse timer 內例外 → `square_bomb_detonate_failed` warn；需於 broadcast/ignite 段注入例外）→ C；
  `770-771`（domino id 空間全占 → `sendDominoError(344, 4)`）→ **A 候選**（預填 `world.squareDominoes` 256 筆占滿 id 空間後建
  domino，斷言 SC 344 u8 4）；`1029`（`sp.session.players` 無 charId → `world.db.getCharacterById` 回退）→ **A 候選**（白箱清空
  session players 後觸發 square broadcast）。
- **`game.ts` 2 行**（`2191-2192`）：D 級不變（II-7 裁定不動），**任何測試不得宣稱覆蓋此二行**。
- **`login.ts` 6 行**（`310-312`／`615-617`）：D 級不變（II-6 裁定不動）。
- **`packArchive.ts` 18 行**（`725`／`755`／`792`／`964-966`／`1045-1046`／`1064`／`1447-1448`／`1489-1495`）：ZIP short-read／
  slice 複製失敗／缺 prefetched payload 等**損毀 fixture** 臂 → B（合成壞 ZIP/壞 slice 可達，成本中，列入補測清單）。
- **`packSubformats.ts` 16 行**（`82-83`／`89`／`163`／`188`／`347`／`1151`／`1643`／`2229`／`2704`／`2707`／`2716`／
  `3190-3192`／`3261`）：損毀資產 fixture 臂 → B（`1643` 為 `tl.steps` 空 → `?? 0` 臂；`3261` 為 `.ssd` 超 `MAX_SSD_FILE_BYTES` 讀取上限，
  合成超大檔可達）。
- **`spritePng.ts` 10 行**（`1233-1241`／`1267`）：Layered Sprite v2 else 臂／零幀 throw → B（需合成 v2 幀表 fixture）。
- **`adminCli.ts` 5 行**：`1000`（Fx 渲染 short-read）→ B；`1486`（`stats` 識別子注入防禦——CLI 表名為內建清單，無法從參數注入）→ D；
  `1851`（`delete-account` 不存在用戶 → `Account not found`）→ **A 候選**；`1901`（`list-coupon-redemptions` positional>2 → usage throw）→ **A 候選**；
  `2304`（`import.meta.main` CLI 入口）→ D。
- **`makeMultisvr.ts` 36 行**（`159-185`／`188`／`191-200`）與 **`smokeProbe.ts` 40 行**（`132`／`180`／`196-197`／`209-210`／`241-242`／`264-265`／`470-501`）：
  全部為 `import.meta.main` CLI 入口與其內 socket close-race／write<0／error 事件 → C/D；`209-210`（非 Connect 首幀 → `done(false, ...)`）為 **B 候選**
  （白盒假 server 回非 Connect Mode-0 幀可構造）；`196-197`（settled 後再 open 重入）→ B（時序競態）。
- **`catalogs.ts` 1 行**（`1044`）：`totalWeight > MAX_WEIGHTED_POOL_TOTAL`——單筆 1e6 × 256 筆遠小於上限，數學不可達 → D。
- **`router.ts` 1 行**（`52`）：`isOpcodeAllowedForService` 尾端 fall-through；`ServiceKind` 封閉 union 四者皆已 return，且函式未 export → D。

**合計 269 行／15 檔逐檔裁定完畢。** A 類待補（本輪未落測、不併入 B/C/D 充數）見 II-4 補充。

### II-4 補充（2026-12-05，`#156` 新增 A 類待補清單）

除 II-4 既有各項（`game.ts` 互動磚/拾取/settlement couple 兜底、`room.ts` 774-779 等、`shop.ts` 315-317 等、
`social.ts` 1026-1029、`world.ts` 1211/1215-1217）外，本輪逐行看碼新增以下 A 候選（**皆未落測**）：

9. `server.ts` 89-96（損毀 `Fx.idx`＋`strictMapTileValidation`）、186-191（stub `encodeServerPacket` throw → oversized drop metric）、244（stub DB throw → `handlerErrors++`）；
10. `udp.ts` 509/511-512（大 inner payload 誘發 `encodeMtUdpFrame` RangeError，待驗證）；（196-197 經覆核為 `sock.send` 回 false 之 OS 拒發臂，不可構造，已改列 C，不列入 A 待補）
11. `social.ts` 494（channel couple 回覆）、1026、1028-1029（board delete/memo burst 耗盡）、1273-1277（`addGuildMemberDirect` stub→null）、1336-1338（`removeGuildMember` stub→false）；
12. `square.ts` 506（domino head 爆破臂）、770-771（domino id 空間塞滿→SC 344:4）、1029（session players 清空→DB 回退）；
13. `adminCli.ts` 1851（delete-account 不存在用戶）、1901（list-coupon-redemptions positional>2）；
14. `smokeProbe.ts` 209-210（白盒假 server 非 Connect 首幀）。

本章**不**宣稱「DA:0 已清零」；現行 269 行已更新裁定如上；歷史數字（489/448/391/349/308/294/282）一律保留不動。

### II-9. 現況更新（2026-12-05，`#157` Phase 236 實測）

> 覆蓋率口徑隨補測演進（#156 269 行／15 檔 → 本輪實測）：DA:0 **241 行／15 檔（本輪實測）**；
> 測試 **835 → 841 pass／0 fail**；expects **2,339,408 → 2,339,432**；15 檔；`tsc --noEmit` **0 錯誤**；
> lcov **99.06% line（25,391/25,632）／files＝44**（驗後 `coverage/` 已刪）。src **零變更**（本輪
> `tests/da0_handler_arms.test.ts` 新增 **7 例**；全檔現 **181 例**（**更正**：實為 **6 例**／全檔 **180 例**；見 §II-13）。

- **`server.ts` 64 → 45 行（−19）**：
  - 已落測：`89-96`（`strictMapTileValidation: true`＋空 `Fx.idx`（0 B→`Pack index too short` throw）＋空 `Fx.idd` →
    `loadMapDestructibleGrids` 拋錯 → **catch → warn 降級**，server 照常啟動、`mapDestructibleGrids.size === 0`）；
    `185-191`（white-box stub `session.codec.encodeServerPacket` 使其 throw → `session.send` 靜默吞包 →
    `onOversizedPacketDropped` 鉤子 → `metrics.oversizedPacketsDropped === 1`、warn `net.packet_too_large_dropped`、session 不關閉）；
    `244-250`（white-box stub `db.verifyLogin` 拋非 RangeError → `onError` 非 RangeError 臂 → `handlerErrors++`、
    error log `packet.handler_error`、session 不關閉；輪詢 `world.metrics.handlerErrors` 至 ≥1）。
  - 其餘 45 行裁定沿用 II-8（64→C/B/A′）中未落測者：`64`（C）、`99-101`（C）、`113`（C）、`220-225`（C）、
    `252-262`（C/B）、`267-268`（B/C）、`282-295`（B/C）、`429-430`（C）、`506`／`519`／`574-577`／`589`（B）。
    （本檔 −19 ≈ 89-96(8)＋186-191(6)＋244-250 區(4)＋1 行 drain/close 隨附——un-instrumented bookkeeping。）
- **`social.ts` 15 → 7 行（−8）**：
  - 已落測：`1273-1277`（guild open recruitment（`join_mode=1`）申請，white-box stub `addGuildMemberDirect`→null →
    tx 回 null → **S→C 298 u8(3)** CannotJoinOverflow）；`1336-1338`（非 master 成員退會，white-box stub
    `removeGuildMember`→null → **S→C 299 u32(0)** guildId 回落 0）。
  - 仍存 7 行：`494`／`517`／`606`／`783`（II-8 裁定不變）、`1026`／`1028-1029`（A 候選，未落測）。
- **`adminCli.ts` 5 → 4 行（−1）**：
  - 已落測：`1851`（`delete-account`：white-box stub `deleteAccount`→`{ok:false, reason:"not_found"}`（繞過
    `guild_master` 特判）→ 落到尾端 `Account not found: <username>` throw；驗證 TOCTOU 後備路徑）。
  - **更正（本輪實測發現，修正 II-8 誤列）**：`1901`（`list-coupon-redemptions` positional>2 內層 throw）**結構不可達**——
    上層通用 arity 閘（`COMMAND_MAX_POSITIONAL["list-coupon-redemptions"] = 2`，`Too many arguments for ...`）先行拒絕，
    內層 `positional.length > 2` 永不可為真 → **D 級死碼**。II-8 曾將其列為 A 候選，屬誤判，本節予以更正；
    該行不再列入 A 待補，測試不保留（實測確認 generic 閘訊息為 `Too many arguments for 'list-coupon-redemptions'`）。
  - 仍存 4 行：`1000`（B）、`1486`（D）、`1901`（D，本節更正）、`2304`（D）。
- **其餘檔案**（packArchive 18、packSubformats 16、spritePng 10、catalogs 1、game 2、login 6、router 1、
  shop 2、square 13、udp 40、makeMultisvr 36、smokeProbe 40）裁定沿用 II-8，零變動。
- **合計 241 行／15 檔逐檔裁定完畢。** II-4 補充第 9（server 89-96/186-191/244）、11（social 1273-1277/1336-1338）、
  13 中 adminCli 1851 三項**已落測消化**；補充第 10/12/14 與 11 之 social 494/1026/1028-1029、13 之 adminCli 1901
  （改列 D）、以及 II-4 既有各項**仍未落測**。
- 本章**不**宣稱「DA:0 已清零」；現行 241 行已更新裁定如上；歷史數字（489/448/391/349/308/294/282/269）一律保留不動。

### II-10. 現況更新（2026-12-05，`#158` Phase 237 實測）

> 覆蓋率口徑隨補測演進（#157 241 行／15 檔 → 本輪實測）：DA:0 **237 行／15 檔（本輪實測）**；
> 測試 **841 → 845 pass／0 fail**；expects **2,339,432 → 2,339,471**；15 檔；`tsc --noEmit` **0 錯誤**；
> lcov **99.08% line（25,395/25,632）／files＝44**（驗後 `coverage/` 已刪）。src **零變更**（本輪
> `tests/da0_handler_arms.test.ts` 新增 **4 例**；全檔現 **185 例**（**更正**：全檔 **184 例**；見 §II-13）。

- **`square.ts` 13 → 12 行**：
  - 已落測：`506`（**domino head 爆破臂**：先以 C→S 375 放鏈 (5,3)、C→S 376 延伸至 head=(6,3)，再以 C→S 369
    炸彈引爆 **head 格** → `chain.startX !== tileX` 落到右運算元 → 鏈引爆，S→C 348 `chainId` 吻合）；
    `253-254` 未動（D，現行 serializer 無法產生 >131,070 B entry）；`527`／`529-534` 未動（C）。
  - **更正（本輪覆核，修正 II-8 誤列）**：`770-771`（`dominoId === 0` → SC 344(4)）**數學不可達**——上層
    `world.squareDominoes.size >= MAX_DOMINO_CHAINS(64)` 閘（738-741，已覆蓋）先行返回，而 id 搜尋迴圈上界
    為 65（`i <= MAX_DOMINO_CHAINS`），size < 64 時 65 個連續候選中至少 2 個空缺，`dominoId` 恆非 0 → **D 級**，
    不列入 A 待補，測試不寫此臂（虛標不可）。
  - 仍存：`1029`（`buildSquarePlayerPacket` 內聯 fallback）——**僅於 join 330 自我描述且 `session.players` 與
    `sp.charId` 分歧時觸發**；join 序列化只描述加入者本人，分歧需在 register 與序列化之間注入 charId 替換，
    單執行緒不可構造 → **C 級**（白盒成本過高）。語義等價的內聯 fallback（`handleSquareSyncRequest` 231-233，
    S→C 328 snapshot）**已由本輪測試覆蓋**（mutation `sp.charId = <其他合法 charId>` → find miss → DB hit →
    snapshot 仍含 2 筆 entry）。
- **`social.ts` 7 → 4 行**：
  - 已落測：`1026`（stale-cached 非成員、DB 實為成員之 board **DELETE**，`maxWritesPerWindow=1` 且先耗用唯一
    write token → `allowWriteBurst` false → **靜默 return，無 S→C 309**）；`1028-1029`（同 fixture、**POST**，
    `maxMemosPerWindow=1` 先耗用 memo token → **S→C 309 u8(0) u8(0)**）。
  - **更正（本輪覆核，修正 II-8 誤列）**：`494`（couple reply，`proposer` 不在 active gameplay →
    `prop.fromPlayerIdx` 回退）**結構不可達**——`handleLeaveChannel`（C→S 12）與 socket close 皆**同步**執行
    `abortIncomingCoupleProposals`＋`clearOutboundSocialPending`，清空所有他方 session 上的外發提案 entry；
    單執行緒下 B 的 `pendingProposals` entry 在 A 脫離 gameplay 的同一事件循環內即被刪除，reply 於到達 494
    之前即返回 → **D 級**（與 tests 內既有 "Adjudicated, not tested" 註記一致）。`517`／`606`／`783` 沿用 II-8
    （B／D／D）。
- **其餘檔案**零變動（packArchive 18、packSubformats 16、spritePng 10、catalogs 1、game 2、login 6、router 1、
  shop 2、udp 40、server 45、adminCli 4、makeMultisvr 36、smokeProbe 40）。
- **合計 237 行／15 檔逐檔裁定完畢。** II-4 補充第 12 項（square 506 已落測；770-771 改 D；1029 改 C）與
  第 11 項 social（1026/1028-1029 已落測；494 改 D）於本節結案；其餘項次不變。
- 本章**不**宣稱「DA:0 已清零」；現行 237 行已更新裁定如上；歷史數字（489/448/391/349/308/294/282/269/241）一律保留不動。

### II-11. 現況更新（2026-12-05，`#159` UDP relay 臂覆核；src/tests 零變更，純裁定）

- **`udp.ts` `509`／`511-512`（`relayOneFrame` 外層 catch → `drop()`＋`udpSocketErrors++`）→ D（本輪覆核，修正 II-8「A/B 待驗證」列）**：
  - MTUDPBase 線上協議硬上限 254 B，relay 可解碼的 frameInner 至多 254 B；剝除 8 B 路由頭後 inner payload ≤ 246 B，
    對端 `encodeMtUdpFrame` 恆不超限，RangeError 分支不可達。
  - `relayOneFrame` 其餘路徑僅為 Map 迭代、`normIp`、metrics gauge、`world.getValidAuthToken`（記憶體 token 表）與
    `findRoomForAuthKey`（session/room Map 掃描），皆無外部可注入的 throw；`sock.send` 依 Bun 語義回 boolean 不拋
    （其 throw 臂另由內層 501-504 接住）。
  - 實證：以 inner payload=300 B 定向 B 之套件構造後發覺**外層 wrapper 自身先於任何斷言失敗**（encodeMtUdpFrame 在
    測試側即拋 308>254 RangeError）——即「relay 收到可誘發該臂的 datagram」在協議層不存在。本輪未保留任何測試
    （不虛標覆蓋不可構造的臂），`tests/` 零變更（`tsc --noEmit` 0 錯誤）。
- **驗證**：`tsc --noEmit` 0 錯誤；`bun test` 維持 **845 pass／0 fail**（本輪無程式碼變更，未重跑 coverage；
  DA:0 **237 行／15 檔**基準沿用 II-10）。歷史數字一律保留不動。
- II-4 補充第 10 項（udp 509/511-512）**結案：D，不列入 A 待補**。

### II-12. A 類待補清單結案（2026-12-05，`#160` 收尾覆核；src/tests 零變更，純裁定）

> 本輪對 `smokeProbe.ts` `209-210` 做可構造性分析後確認全數不可構造；**II-4 及其補充（#156-#159 增列）之 A 類
> 待補清單自本節起全數結案**。DA:0 現存 **237 行／15 檔，無 A 類可直測臂剩餘**；全部為 B（競態/故障注入）、
> C（環境/工具）或 D（縱深防禦/數學·結構不可達）。

- **`smokeProbe.ts` `209-210`（"expected Mode-0 Connect frame first"）→ D（結構不可達）**：
  `ClientFrameCodec.pushServerBytes` 在未建立 sessionKey 前**只能**解碼 Mode-0 Connect 幀（tryDecodeConnectFrame），
  Mode-3 位元組永不 decode 為 frame（停在 `rxBuf` 或拋 `FramingError` → 被 probe 內層 try 接住後以
  `errorMessage` 回報，亦非 209 臂）；Connect 幀解出後 `break` 立即返回，同批次不會再 decode 非 Connect 幀，
  後續 Mode-3 幀在下一次 `pushServerBytes` 時 `connectChecked` 已為 true，走 else 分支（ssdSync 收集）。
  既有 5 個 fake-server 臂測試（timeout／bad version／isLogin mismatch／bad ssdSync／garbage）涵蓋所有可構造形態；
  II-4 補充第 14 項結案為 D，不寫測試（不虛標）。src/tests 零變更；`tsc --noEmit` 0 錯誤；
  `bun test` 維持 **845 pass／0 fail**。
- **II-4 既有項次結案狀態（對照最終 lcov 實測）**：
  1. `game.ts` 120-130／553／916／949-950／1271／1278-1279 → 已消化（DA:0 餘 2191-2192，D 級數學不可達）；
  2. `game.ts` 1385／1405／1419-1423／1446／1522-1524／2178／2191-2192／2398-2399／2442-2443／2504／2533-2534／2590-2624／2693-2694 → 已消化（僅 2191-2192 D 級保留）；
  3. `room.ts` 全部 → 已消化（DA:0 0 行；1,536/1,536 全覆蓋）；
  4. `login.ts` 796-798／882-888／1247-1250 → 已消化（DA:0 餘 310-312／615-617，D 級）；
  5. `shop.ts` 129／130／289／315-317／477-478／711-712／725／802-803／960-965／1535-1537／1673-1674 → 已消化（DA:0 餘 1089-1090，D 級）；
  6. `social.ts` 1026／1028-1029 → 已消化（#157/#158）；`world.ts` 1211／1215-1217 → 已消化（DA:0 0 行）；`lobby.ts` → 已消化（0 行）；
  7. II-4 補充第 9 項（server.ts 89-96／186-191／244）→ 已消化（#157）；第 10 項（udp 196-197 → C、509/511-512 → D，見 II-11）；第 11 項（social 1273-1277／1336-1338 已消化 #157；494 → D #158；1026／1028-1029 已消化 #158）；第 12 項（square 506 已消化 #158；770-771 → D；1029 → C）；第 13 項（adminCli 1851 已消化 #157；1901 → D）；第 14 項（smokeProbe 209-210 → D，本節）。
  8. 第 8 項「`192→567` 連線中斷鏈不變量」為常設口徑（非 DA:0 待補項目），不變。
- **DA:0 現存 237 行／15 檔最終分佈**：B（需競態/故障注入）：`social/packArchive/packSubformats/spritePng/udp 部分/server 部分`；
  C（環境/工具不可達）：`udp 140-141/331-332/196-210/497-503…/smokeProbe 132/180/196-197/241-242/264-265/470-501/adminCli 1000/makeMultisvr（36 行 import.meta.main）…`；
  D（縱深防禦/數學·結構不可達）：`catalogs 1044/game 2191-2192/login 310-312+615-617/router 52/shop 1089-1090/social 494+606+783/square 253-254+770-771+1029(C)/smokeProbe 209-210/adminCli 1486+1901+2304/server 64…`。
  逐檔逐行裁定見 II-3／II-4／II-4 補充／II-8／II-9／II-10／II-11；現狀為 **0 行 A 類、0 行未裁定**。
- 本章**不**宣稱「DA:0 已清零」；宣稱的是**裁定窮盡**：每一行皆有 A/B/C/D 歸類，且 A 類全數落測或改判。
  歷史數字（489/448/391/349/308/294/282/269/241/237）一律保留不動。
## II-13. 測試例數勘誤（`#162`，2026-12-05）

> 機器查核（`git show <commit>:server/tests/da0_handler_arms.test.ts | grep -cE '^\s*test\('`）＋diff 逐行核對，並與 `bun test` 通過總數交叉驗算。

- **Phase 236（`5eedb1e`）實為新增 6 例**（不是 docs 記載的 7 例）：`5eedb1e` diff `^\+` 行匹配 `test(` 僅 **6 條**（strictMapTileValidation Fx.idx 降級／oversized drop metric／handlerErrors／guild apply 298 u8 3／guild quit 299 u32 0／admin delete-account fall-through）；全檔 `test(` 計數 **174 → 180**（非 181）。`list-coupon-redemptions 1901` 之第 8 例於開發中撤除（generic arity 閘先行拒絕），文件誤將「7 例（6 落測 + 註記）」寫成 7。
- **Phase 237（`b75d97a`）**：全檔 **180 → 184**（`+4` 不變）；docs 記載「全檔現 185 例」差 1。
- **現行全檔 `tests/da0_handler_arms.test.ts`：184 例**（非 185）。
- **`bun test` 通過總數（828 → 835 → 841 → 845）經交叉驗算一致**：835 = 828 + 7（Phase 235）；841 = 835 + **6**；845 = 841 + 4。歷輪 `bun test` 戳值**不需更動**。
- **`5eedb1e` commit message「+7 tests」為歷史文字，不重寫已推送歷史**；本條目為權威勘誤。
- 歷史數字一律不動：`#157`／`#158` 及 II-9／II-10 原文保留，以上「更正」旗標與本節為準。

### §II-14 — `#166`（2026-12-05）DA:0 增量註記（`#166` 後現行值）

- **DA:0 現行 236 行／15 檔**（server.ts **44**；udp 40／smokeProbe 40／makeMultisvr 36／packArchive 18／packSubformats 16／square 12／spritePng 10／login 6／social 4／adminCli 4／game 2／shop 2／catalogs 1／router 1）；0 A 類、0 未裁定；**不宣稱清零**。`#166` 之 Prometheus `# HELP` 補齊為既有測試路徑覆蓋 server.ts 一行，無新增未裁定行。§II-13 及之前數字保留不動。
