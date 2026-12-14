# BnB TW v34 Server: Final Source Code Audit Report

> 現行值（2026-12-14 `#168`，見 [`docs/inventory/MAINTENANCE_LOG.md`](docs/inventory/MAINTENANCE_LOG.md) 最新條目）：`bun test` **850 pass／0 fail／2,339,686 expects／15 檔**；`tsc --noEmit` **0 錯誤**；src **37,882 行／45 檔**；test LOC **62,099**；coverage **99.08% line（25,439/25,676）／files＝44**；DA:0 **237 行／15 檔**（0 A 類、0 未裁定，不宣稱清零）；S→C 實送 **204**（刻意不送＝**127**）。`#152` coverage 數值為當時記錄，保留不動。
> 上一現值參考（2026-12-13 第二十輪，保留不動）：`bun test` **736 pass／0 fail／2,338,804 expects／15 檔**；`tsc --noEmit` **0 錯誤**；src **37,795 行／45 檔**；test LOC **58,303**（e2e LOC **47,460**）；coverage **98.09% line（25,143/25,632）／97.89% function（1,395/1,425）／files＝44**；DA:0 **489 行／20 檔**。

> **逐輪稽核戳記已整體移至 [`docs/AUDIT_LOG.md`](docs/audit/FINAL_AUDIT_REPORT_STAMPS.md) §A**（2026-12-10 續 → 2026-12-12 `#152`，
> 最新在該檔最上方）。本檔保留 Phase 176／177 主體與現行結論；現行驗證數值見 `README.md` 現況段與 [`docs/EXHAUSTIVE_INVENTORY.md`](docs/EXHAUSTIVE_INVENTORY.md)
> 統計總覽／§H。

**#152 覆核（2026-12-12，Login UDP 窮盡盤點＋Phase 227 實作）**：使用者指示盤點「Server 的 Login 的 UDP 部分」——
未知／疑慮／硬編碼／缺失未實作——全數徹底弄清並實作完整。源碼全量裁定（`CA.exe.c`）：`HasFlag(25)` TW≡0
客戶端硬保證（`sub_65539A` 呼叫點全在 `sub_6553C1`；korea case 1（43 鍵）含 25、taiwan case 8（35 鍵）無 25；`sub_655DFD`
0 呼叫點）；**Relay 端點僅由 S→C 137 下發**（`dword_8CE300`／`word_8CE304` 全 binary 無寫入點；`relayIpv4_host`
雙重 htonl 抵消）——`loginPort+1`（probe）與 Relay 為兩條互不相干路徑；S→C 369 Vietnam-only；`myPeerId`
雙重用途。已修（Phase 227）：probe op5 **exact-payload `u16_BE(5)` 閘**＋`rateLimits.udpProbeSweepIntervalMs`
外部化（0=停用／1_000..3_600_000／預設 15_000；35 鍵）；缺失已補：`collectLoginUdpPortWarnings`
（≠loginPort+1／65535 wrap → `login_udp.port_mismatch` advisory）。**驗證（全新實跑）**：`tsc --noEmit` **0 錯誤**；
`bun test` **452 pass／0 fail／2,325,956 expects／12 檔**；coverage（lcov 重生）**94.43% line（23,785/25,189）／97.06% function（1,355/1,396）
／files＝38**
（DA:0 **1,404／20** 不變）；src LOC **37,077**／test LOC **52,323**；**實機冒煙 PASS**（ports `18850`-`18854`
／`18870`-`18874`：probe `030005a6`→`030002b3`；advisory 於發散埠正確 warn、預設 +1 靜默；SIGTERM 乾淨停機；
臨時 DB 已刪）；**CI** commit `644fb30` → run `48995874835` success。明細見 `docs/audit/SERVER_AUDIT_REVALIDATION.md` §C
第七十四輪、`docs/packets/08_UDP_P2P_AND_SYNC.md` §3.0–3.6／§6.1／§6.4。

**#151 覆核（2026-12-12，零 src／零 test 變更）**：13 項殘留疑慮逐一源碼佐證——全部「非缺陷／刻意設計／已守衛」
（`str()/encStr()` >0x7fff 安全網、`systemTime()` 非法年份 fail-closed、`offset` 夾值＋`check()` 雙保險、`nextSessionId`
僅 log/metrics、`channelType=43`＝CA.exe `sub_62136D`、`u32(Date.now())` 線協定、SELECT LIMIT／`setInterval`
unref、`externalConfig.ts` 192 鍵閉合、catalogs 加權池／套件展開三重上限、UDP flood 閉環、`adminCli` 無拼接 SQL、
`runMigrations()` 冪等、`stripControlChars` 呼叫鏈全覆蓋）。現行值與 `#150` 完全一致；明細見 `docs/audit/SERVER_AUDIT_REVALIDATION.md`
§C 第七十三輪。

## 1. Goal and Verification
The core mandate was to:
1. Examine all `CA.exe.c` network operations.
2. Remove any unbacked hardcodes, missing endpoints, `throw new Error("Not implemented")`, `TODO`,
   `FIXME`, or skipped logics.
3. Finish them, align them byte-for-byte with the reverse-engineered `CA.exe` client, and document them.

## 2. Findings on "Hardcodes"
All hardcoded integers in the source code have been successfully cross-referenced with `CA.exe.c` and
documented.
- **249**: `CItemBoxMan` limit at `CA.exe.c:460116` (`sub_60879C`). Handled via `activeItemBoxIds`.
- **116**: `ItemAttr` maximum array slots allocated by `CItemResourceMan`. Handled by rejecting
  `itemId >= 116`.
- **1024**: Maximum client-side channel list table.
- **209**: `MAX_SQUARE_PLAYER_SLOTS`. NPCs map from 210+ (`sub_5F78A6`).
- **9999**: Coordinate sentinel to keep player in place (`if (v46 != 9999)` at `CA.exe.c:254069`).
- **0xFFFF / 0xFFFE**: Unassigned Bomb ID (`sub_50DFBD`).
- **0xFF / 255**: Client marker for unequipped items (`CA.exe.c L459386`).

**Conclusion**: These are not missing features or sloppy hardcodes; they are precise C++ memory
boundaries. Removing or dynamicizing them would cause a buffer overflow (Heap Overwrite) in the
player's client.

## 3. Findings on "No-ops" and "Ignored" fields
Several endpoints explicitly ignore fields or return `return;`:
- **`CS 158 (sub_4F89AF)`**: Checked `HasFlag(56)` in `CA.exe` meaning it's disabled in TW v34. Must not be proces
  sed.
- **`CS 297/304 (sub_4E2C22)`**: Emitting an ACK here causes the shop UI to glitch out due to spurious `S->C 224`.
- **`CS 325 (sub_4D27EA)`**: GM Chat. Ignored to prevent privilege escalation via malicious packets.
- **`rewardKind 0`**: Used in Gachapon and Extensions as a safe ACK to unlock the UI without giving illegal items.
- **`try { r.str() } catch {}`**: The client drops the string payload on some events (like `CS 156`
  voice). We safely catch EOF rather than crashing the server.

**Conclusion**: These are deliberate security Trust Boundaries and exact implementations of the
CA.exe network state machine.

## 4. Final Remaining Items in SERVER_AUDIT.md
`SERVER_AUDIT.md` notes three main "External Limits":
1. **Beanfun SSO & Real Payment Gateway**: We do not possess the Gamania SSO keys or a real payment
   sandbox. Implementing fake logic would be a critical security vulnerability.
2. **Mode 2 (Bula/Rabbit) Score Physics**: `sub_531842` was fully reverse-engineered (`L270826`):
   per-slot `this[slot+292] += tileCnt * scorePerTile` weighted score is result-screen display only (no
   client-side win/loss path); `sub_53303E` (`L272397`) elects the leader by the active-team bitmask
   with `this[team+54]` parent-tile counts and sets render-only CAreaIndicator elimination flags;
   `sub_533470` manages the neutral pool (`this[62]`) and per-team counts with `-1/-2` neutral
   detection. The server's parent-grid ownership counting is **exactly equivalent** to `this[54+team]`
   (each tile recorded once per team, flips overwrite), and the strict-leader timeout check matches
   `sub_53303E` leader election (ties → draw); see `SERVER_AUDIT #23`. No undocumented physics matrix
   remains unaccounted for.
3. **Live Load Testing**: Requires actual Windows PCs.

## 5. Packet-Level Defect Found in Final Cross-Check (Phase 176)
A last byte-exactness audit of every outgoing packet against `CA.exe.c` readers surfaced one real
protocol bug: the server appended **9 bytes not present in the TW v34 wire format** at the end of
`S→C 4` (login OK) — `u8 "extra flag for sync"` + `u32` + `u32` — before `u32 badgeDefCount`. The
client reads `badgeDefCount` immediately after `globalFlag680` (`sub_6631A6 → sub_652B92` →
`sub_722990`, exactly 4 bytes), so the login success packet was systematically misaligned for every
real client. The bogus bytes were removed; `S→C 4` now terminates as
`…globalFlag680, u32 badgeDefCount` exactly as documented in
`docs/packets/05_SC_CONNECT_AND_COMMON.md` and verified by `parseSc4LoginOk` (`remaining === 0`).

## 6. Phase 177 — Full Unknown/Doubtful Inventory Cross-Check (2026-12-10/11; date originally mis-stamped 2026-12-05 — see `#174` errata)

The follow-up mandate was to exhaustively re-audit the codebase for unknown, doubtful, hardcoded,
and unimplemented parts, fix everything, then re-verify. Key outcomes (all verified byte-for-byte
against `CA.exe.c`):

**Protocol/doc corrections (TW v34 dispatch re-verified in the final cross-check pass by
programmatically extracting every dispatcher comparison chain in `CA.exe.c` — see "Dispatch coverage
analysis" below; the first pass of Phase 177 misjudged `26/27/136`, corrected subsequently):**
- **S→C 26 / 27** (0x1A/0x1B): **ARE handled** — `CChatStage::sub_4D27EA` (`L186877`) dispatches them
  to `sub_4CD76B` (`eventGoldFlag`/`eventCoupon` broadcast; fires when `dword_8D1928 != 0`, message
  via `vtable[+280]`) and `sub_4C819D` (system chat-line append). Reachable through `CGameStage`/
  `CPrepareStage`/`CExchangeStage` (via `CSessionStage`) and directly through `CChattingStage`/
  `CLobbyStage`/`CSquareStage` fall-throughs (all reach `CChatStage`). `CLoginStage`/
  `CLoginStageChina`/`CSelectServerStage`/`CShopStageNew`/`CUserMarketStage`/`CCreditStage` fall
  through directly to `CStage` → `LABEL_152` (fan-out matches none → silently dropped). Server never
  sends them. Designation "Lobby preview canvas" was fabricated (handlers `sub\_4D9578`/`sub\_4D976A`
  do not exist) — that part stands; the "no handler anywhere" conclusion was wrong and is corrected in
  `docs/packets/05_SC_CONNECT_AND_COMMON.md`.
- **S→C 28** (0x1C): only handled by `CLobbyStage::sub_4EC102` (`L209090`); double payload shape
  selected by first record byte (`1` → RecommendMapDlg `(u8 1, str, u8, u8)[]`; `0` → EventNoticeDlg
  `str, str, u16 skip, 8×u16`). Server never sends it. Docs corrected.
- **S→C 35 / 36 / 37** (0x23/0x24/0x25): unhandled everywhere (`34..38` are unused slots); previously
  documented as "Beanfun OTP / password re-confirm / auth renew" with nonexistent handlers
  `sub\_5D2411`/`sub\_5D4E3A`/`sub\_5D68B3`. The server's opcode-35 (`u8 checkType, u8 taken`), 36 and
  37 (`u8 code`) are compat replies to `C→S 34/35/36`. Docs corrected.
- **S→C 136** (0x88): **IS handled** — `CSessionStage::sub_4D9538` (`L192693`) opcode-136 branch:
  reads `u8 hostSlot` → `sub_62A5B7(dword_8D1814, hostSlot)` (setter `L491051`, writes
  `*(dword_8D1814 + 356*4)`; getter `sub_62A5C4` `L491058`). Reachable ONLY from `CGameStage`
  (fall-through at `L258248`), `CPrepareStage` (`L229102`) and `CExchangeStage` (`L404216`) — room
  host transfer in TW v34 happens in the **prepare room** (stage 12), so it works there. `CLobbyStage`
  /`CSquareStage`/`CChattingStage` chains reach `CChatStage`, NOT `CSessionStage`, so 136 is silently
  dropped in those stages; likewise in Login/SelectServer/Shop/UserMarket/Credit (direct `CStage`
  fall-through, no 136 branch). Server sends it (`room.ts`, `u8 hostSlot`) plus `S→C 105` for
  `PRE_Bt_Start` toggling. First-pass claim "no `case 136:`/`case 0x88` anywhere → unhandled" was a
  switch-statement blind spot; corrected in `docs/packets/05_SC_CONNECT_AND_COMMON.md` (§CSessionStage
  row), `06_SC_LOBBY_ROOM_GAME.md` (opcode 136 row), `09_SERVER_ARCHITECTURE_NOTES.md`.
- **`docs/packets/00_INDEX.md`**: unused-slot list corrected back to 54 (`26/27/136` were wrongly
  added — they ARE dispatched; see corrective note below).
- **`docs/packets/06_SC_LOBBY_ROOM_GAME.md`**: opcode 152 and 186 rows and the §4.2
  `CTimebombComponent` row were rewritten after disassembling the binary directly (PE byte dumps +
  RTTI Complete Object Locators). **RTTI enumerates all 15 component vftables**: the complete-object
  (primary) vftables have COL `offset=0`; the CTimebombComponent `+12` subobject vftable is `0x80D3B0`
  (COL `offset=12`) and its primary vftable is `0x80D3C4` (COL `offset=0`). `sub_542630` is slot `+96`
  of the **`+12` subobject** vftable `0x80D3B0` (NOT the primary vftable — `0x80D3C4` slot `+96` is
  the shared `ret 4` stub `0x53082D`); it forwards the packet to the `CTimebombRoulette` display
  object (`component+32`) via `sub_542D28` and to the current phase state (`component+36`, dword `+9`)
  via `state->vt[+28]`. Opcode 152 itself (`CGameStage::sub_524A9A` `case 152` → `sub_518A17`,
  `L248674`) matches components by `vt[+100] == opcode` (slot `+25`, `0x530830` = component id
  `*(v7+2)`); **no TW v34 component has id 152**, so opcode 152 is silently dropped client-side and
  `sub_542630` is effectively unreachable. Opcode 186 is dispatched via the global S→C registry (
  `dword_8D8EC4`, thunk `sub_542762`, handler subobject at `component+12`, final vftable `0x80D3B0`,
  `vt[+12]` = `CTimebombComponent::sub_542657` @ `L285402`, forwarding the packet with `component+80`
  (dword `+20`) = `packet.subType` to the current phase state's `vt[+20]`); `CMainWnd::sub_6341F4` (
  `L500305`) consults the empty General dispatcher (`dword_92177C`, no registrations in TW v34) first,
  then the Game dispatcher (`dword_8D8EC4`), and only falls back to the active stage's
  **complete-object** vftable slot `+184` on a double miss (verified end-to-end: registration
  `L285686` / unregister `L285611`, vftable slot bytes, handler bodies, and the 17 stage
  complete-object vftable `+184` targets listed in `01` §8.2 (re-verified byte-for-byte against PE via
  COL `offset=0` Complete Object Locators this pass: `CGameStage` 0x80AE94→sub_524A9A, `CLobbyStage`
  0x809464→sub_4EC5C2, `CLoginStage` 0x8161B4→sub_5D5D83, `CChattingStage` 0x80816C→sub_4D846F,
  `CPrepareStage` 0x80A354→sub_5053AF, `CPrepareStagePractice` 0x809C5C→sub_4F79F4, `CExchangeStage`
  0x8152F4→sub_5C80FF, `CShopStageNew` 0x81232C→sub_58BD9E, `CUserMarketStage` 0x816D74→sub_5E140A,
  `CSquareStage` 0x817E74→sub_5F0B15, `CCreditStage` 0x80836C→sub_4D8632, `CSelectServerStage`
  0x8165B4→sub_5DAE29, `CLoginStageChina` 0x815D14→sub_5D0E7A, `CSessionStage` 0x80853C→sub_4D9538,
  `CChatStage` 0x807AD4→sub_4D27EA, `CSlotStage` 0x8086FC→sub_4D9538, `CStage` base
  0x8089D4→sub_4E1393 — all match)). The earlier `0x80D438` citation was transient — the component
  ctor overwrites `0x80D438` (slot `+12` = `0x006B1E63`) at `component+12` with `0x80D3B0` during
  construction (byte order at `0x542b45` vs `0x542ade`). The §4.2 component-dispatch table gained a
  dispatch-path preamble: unhandled opcodes in `CGameStage` `sub_524A9A` funnel into `LABEL_81` —
  `Block[7] = 0; sub_5FD97C(dword_9195CC, Block)` (object-lifetime: `178`/`179`/`180`), then a
  linked-list (`CGameStage+3798`) walk calling each component's complete-object `vtable[+36]` (bytes,
  slot 9), then `CSessionStage::sub_4D9538`. Verified byte-for-byte: `CEvent2004` vt+36→`sub_537D61` (
  `133`), `CBula`→`sub_531A9F` (`181`/`182`), `CSurvival`→`sub_540F3C` (`155`/`162`), `CStageClear`→
  `sub_5494BF` (`153`/`163`/`164`), `CRabbitCatch`→`sub_55E652` (`158`), `CAIBattle`→`sub_562BF4` (
  `106`/`139`/`140`/`142`/`143`/`144`/`145`/`174`/`272`/`279`), `CPractice`→`sub_53BCD5` (`139`/`140`/
  `142`/`143`/`144`/`147`/`149`/`162`/`174`/`184`；`141`/`145` 無 handler — 見 `CGameStage` 本體
  `sub_518882`), `CTutorial`→`sub_5748A7` (`139`/`140`/`142`/`143`/`144`/`145`/`174`), `CTimebomb`
  complete vt+36 = `0x542A57` (`ret 4`) — Timebomb has no `vtable[+36]` action. Explicit cases (`148`,
  `151`,`152`,`154`,`156`,`157`,`159`, all explicit `161–183` except `174` and `184`) `break` and
  return before `LABEL_81`; `174`/`184` broadcast after their own handlers. `CLobbyStage`/
  `CLoginStage`/etc. do NOT broadcast to components.
- **`docs/packets/07_SC_SHOP_TRADE_MARKET_SQUARE.md`**: opcode 197 row documents TW v34 has no handler
  (unused slot); server 197 ack is compat-only; real save flow terminates at `S→C 100`.

**Codebase-wide docs↔binary sweep:** 887 unique `sub_` references across all docs (Phase 177
contemporaneous count; re-verified 2026-12-10: **934** unique refs, see parenthetical below); 10 had
no decompiler marker at that time (re-verified 2026-12-10: **3**, all retained intentional
annotations) after cross-checking against every `//----- (XXXXXXXX)` marker in `CA.exe.c`; each was
resolved — 7 fabricated references removed and rows rewritten (`sub\_5D2411`/`sub\_5D4E3A`/
`sub\_5D68B3`, `sub\_4D9578`/`sub\_4D976A`/`sub\_4D9842`, `sub\_5027DE`), 3 retained as marked
intentional annotations (`sub\_655101` jmp-thunk, `sub\_591ADF` historical-error note, `sub\_542A5B`
ret-stub vtable slot). All `L<n>` line references verified ≤ 796,228 (total lines of `CA.exe.c`);
zero violations (re-verified 2026-12-10: 934 unique refs vs 32,625 markers — only the 3 Phase
177-retained intentional annotations lack markers; `L<n>` max 715,171; `CA.exe.c:<line>` refs all in
range). A server-emitted S→C opcode × docs coverage check (189 unique `withOpcode` static literals:
188 S→C + 1 C→S probe in `src/tools/smokeProbe.ts`, plus 11 variable-opcode call sites (`login.ts`
syncTable `192/2/1/51`, `social.ts` replyOpcode `301/302`, `square.ts` sendDominoError `344/345`,
`session.ts` sendEmpty `48/70/316`) for **199 unique S→C opcodes emitted**) found no missing rows,
no nonexistent handler references, and `emitted − documented = ∅` against 331 documented S→C rows.

**Dispatch coverage analysis (final cross-check, 2026-12-10/11 — originally mis-stamped 2026-12-05; see `#174` errata):** all 15 stage dispatchers + the 5
global sub-dispatchers were extracted programmatically (opcode variable tracked through subtract
chains and switches) and every S→C opcode `1..381` was classified dispatched vs. un-dispatched.
Findings: (1) the `LABEL_152` fan-out is not a no-op — it forwards every opcode to up to 5 global
sub-dispatchers: `sub_66CD65` → `246`, `sub_49CFD2` → `242..245`, `sub_59A573` →
`199/200/202/203/212/224/262/296/298..300/313/316/353/356`, `sub_59407A` → `220` plus children
`sub_59E66A` (`74`), `sub_58FABA` (`74/221/222`), `sub_5C28D0` (`296/306/310`), `sub_47816F` → `33`,
`sub_646DB8` → `200/257/258/259`, each gated on its subsystem singleton being initialized; (2) the
`00_INDEX` unused-slot list is now exactly the 54 un-dispatched opcodes (`26/27/136` removed after
this analysis); (3) docs stage-attribution spot checks against the extracted sets found no other
wrong "handled"/"unhandled" claims.

**Code fixes:**
- `server/src/codec/structs.ts buildConnectPayload` — aligned byte-for-byte with
  `CNetworkFacade::sub_66163D` (`L541502`): TW v34 `HasFlag(4)==0`, so no 3×u8 block and no trailing
  u16; login Connect ends with the unconditional `u8 patchFlag`; TV1 = **23 B**.
- `server/src/handlers/game.ts handlePickItem` — removed the impossible legacy **6-byte** extraReward
  branch; wire tail is exactly 12 B `(u32 p1, u32 p2, u32 p3, str tag?)`; non-zero triple adopted;
  all-zero → `isTwV34CoinRewardItem` → `{1,0,0}`.
- `server/src/data/catalogs.ts pickWeightedShopItem` — final unreachable fallback no longer able to
  yield a package-wrapper item.
- `game.ts` Bula score-map comment now matches the client model (tiebreak = uniquely owned
  parent-tiles per team; per-slot weighted score is result-screen display only).
- `shop.ts` S→C 197 header annotated as unused/compat-only.

**Verified with no changes required:** `S→C 57` (`sub_5D2565`, `L412528`) is dispatched only by
`CLoginStage` (msg box when `this+1712 != 0`, else `sub_62F929` forced-disconnect cleanup); the
server never sends it — docs kept (handler exists, wire `u8 code, str msg` correct). The five
`LABEL_152` global sub-dispatchers were fully decoded: `47816F`={33}, `66CD65`={246 via `sub_49CFD2`
}, `66CD65`/`49CFD2` chain handles {242..246}, `59407A`={220, plus leaves `sub_59E66A`={74},
`sub_58FABA`={74,221,222}, `sub_5C28D0`={296,306,310}; `sub_5A469C` is a pure flag check}, `59A573`
={199,200,202,203,212,224,262,296,298,299,300,313,316,353,356}, `646DB8`={200,257,258,259} (gated by
`HasFlag(17)`); none handle `26/27/28/35/36/37/136` (`26/27` are handled by `CChatStage`, `136` by
`CSessionStage` — see above).

**Re-verification:** `npx bun test` → **221 pass / 0 fail / 48,758 expect()** (3 test files);
`npx tsc --noEmit` → 0 errors; root (`npx bun test server/tests/`) and `server/` (`npx bun test`)
both green.

> **2026-12-10/12/13 現行數據（Phase 174 之後修訂不回頭改寫歷史記錄）**：本文件所有 221 pass / 48,758 expect() /
> 3 測試檔為當時記錄；現行為 **464
> pass / 0 fail / 2,330,945 expects / 13 檔**（2026-12-13 第六輪現行值；`#152` 為 2,325,956；
> `#130`–`#151` 之間逐輪值見
> `docs/inventory/H_REVERIFICATION.md` §H；另有 `tsc --noEmit` 0 errors）。
> Docker build 仍為環境限制未實跑。詳見 `README.md`、`docs/EXHAUSTIVE_INVENTORY.md`。

## 7. Final Status
All actionable gaps, packet mismatches, and `TODO`/`FIXME` labels have been fully eradicated (38
tracked audit items; see `docs/SERVER_AUDIT.md`). The codebase utilizes modern TypeScript with Bun
1.4.5, native SQLite (WAL mode), and passes **464/464 tests (2,330,945 expect() calls)** from both the
repository root and `server/`, verifying byte-exactness (**現行值，2026-12-13 第六輪竭盡式全庫複核**；`tsc --noEmit` 0
錯誤；`#152` coverage 94.43% line／97.06% function 為當時實測；歷史 224/224 為 2026-12-10 Phase 178 當時記錄，由後續 `#117`…`#151`
逐步演進至現行值)。

**The server logic is complete, verified, and pristine.**
