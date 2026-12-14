# 追蹤檔案用途盤點（`#169`，2026-12-14）

> 先前所有文件核對只證明「文件提到的檔案存在」；本檔補齊反向證明：**追蹤的檔案各自是什麼、為何追蹤**（本檔入庫後 142 個；`#171` fresh clone 覆驗 142/142 全 mode `100644`；`#172` 再入庫 `.github/dependabot.yml` 後現行 **143**）。
> 生成方式（`#169` 全新實跑）：`git ls-files -s`（141 檔全 mode `100644`；0 執行位元、0 零位元組；`#171` fresh clone 覆驗擴及 **142 檔**；`#172` 再入庫 `.github/dependabot.yml`，現行 **143**）＋ `sha256sum` ＋ PE 版本資源字串（`strings -e l`）＋ `CA.exe.c` 交叉引用 ＋ 文件尺寸核對。
> **本專案不產生、不修改任何官方二進位**；下表裁定僅依倉庫內可驗證證據，凡無證據者明確標示「不臆測」。

## A. 機器實證（`#169`）

- `git ls-files -s`：**141 檔全數 mode 100644**（`#171` fresh clone 覆驗 **142/142**；`#172` 後現行 **143**）；0 執行位元；0 零位元組；`git fsck` **exit 0**。
- `Fx.idd.zip` 完整性：`python zipfile.testzip()` → **PASS**（單一 entry `Fx.idd`，解壓後 113,797,734 B）。
- `CxUni.fft`≡`CxUniGulim.fft`、`CxUniBold.fft`≡`CxUniGulimBold.fft`（sha256 完全一致；官方套件同內容異名，不刪不改——`#168` 記錄）。
- 文件記載尺寸核對全數吻合：`CharTE.idd` 58,602,212 B／`Fx.idd.zip` 55,842,724 B／`CxUni*.fft` 2,949,107 B ×4／`d3dx9_30.dll` 2,388,176 B。
- `Cx*.fft` 內部字形與授權條款未經本倉庫獨立驗證（見下表【間接】列）。

## B. 根目錄 39 檔用途裁定

| 檔案 | 大小 | 用途裁定（證據） |
|---|---:|---|
| `CA.exe` | 5,244,882 B | **【已證實】**TW v34 官方客戶端本體（`sub_*` 逆向基準；全庫 849 處引用）。本專案不修改、不產生 |
| `CA.exe.c` | 反編譯參考碼 | **【已證實】**IDA Hex-Rays v9.5.0.261026 反編譯輸出——逆向證據主文件（286 處 docs／src／tests 引用） |
| `CharTE.idd` | 58,602,212 B | **【已證實】**角色貼圖包。`CA.exe.c:104913` 註冊 `ObjectTable/CharTEObjectTable`；`CA.exe.c:489230` 以 `sub_6FD940` 驗證 `CharTE` 存在；文件記載尺寸全數吻合 |
| `CharTE.idx` | 187,784 B | **【已證實】**CharTE 索引（同上證據鏈） |
| `EmoTE.idd` | 86,922,520 B | **【已證實】**表情貼圖包。`CA.exe.c:104912` `ObjectTable/EmoTEObjectTable`；`CA.exe.c:489231` `EmoTE` 驗證；docs 尺寸吻合 |
| `EmoTE.idx` | 157,672 B | **【已證實】**EmoTE 索引（同上證據鏈） |
| `Fx.idx` | 206,159 B | **【已證實】**特效／圖像 pack 索引。`export-asset`/`check-config` 校驗對象；`Fx:Attr/ItemAttr` 表來源（11 筆官方未附事件圖示為官方事實，見 `E_CONFIG_DATA_GAPS` row 8） |
| `Fx.idd.zip` | 55,842,724 B | **【已證實】**Fx pack（zip 單一 entry `Fx.idd` 113,797,734 B；`#169` 以 `python zipfile.testzip()` 完整性 PASS；文件記載尺寸吻合） |
| `CxDefault.fft` | 278,144 B | **【間接】**Nexon BnB 預設點陣字型（Cx*.fft 字族其一）；本倉庫無獨立證據驗證內部字形與授權條款 |
| `CxUni.fft` | 2,949,107 B | **【間接】**Nexon Uni 字型；與 `CxUniGulim.fft` **sha256 完全一致**（官方套件同內容異名事實，`#168` 記錄） |
| `CxUniGulim.fft` | 2,949,107 B | **【間接】**同上（≡ CxUni.fft） |
| `CxUniBold.fft` | 2,949,107 B | **【間接】**Nexon Uni Bold 字型；≡ `CxUniGulimBold.fft`（同內容異名） |
| `CxUniGulimBold.fft` | 2,949,107 B | **【間接】**同上（≡ CxUniBold.fft） |
| `csysstr.ssd` | 82,481 B | **【已證實】**官方系統字串資產（`CA.exe.c` 1 處引用；伺服器 `BNB_ASSETS_DIR` 預設掛載之一；`server/README` 與 `check-config` 涵蓋） |
| `filterstr.ssd` | 173 B | **【已證實】**官方過濾字串資產（`CA.exe.c` 1 處引用；同上掛載） |
| `fxdynimginfo.ssd` | 166 B | **【間接】**動態圖像資訊（`CA.exe.c` 2 處引用；同上掛載） |
| `multisvr.ssd` | 74 B | **【已證實】**多伺服器清單資產（`CA.exe.c` 9 處引用；伺服器 `C→S 0` 熱同步來源、`S→C 1` 由 runtime config 再生；`makeMultisvr` 工具可重建本機版） |
| `binkw32.dll` | 358,963 B | **【版本資源】**Bink and Smacker 1.5J，©1994-2002 RAD Game Tools, Inc.；`CA.exe.c:490656/490662` 自 System/Windows 目錄載入；開場動畫 `nm.bik` 播放器 |
| `nm.bik` | 445,876 B | **【已證實】**開場 Bink 影片（`CA.exe.c:168181` `BinkOpen("nm.bik", 0)`＋`BinkOpenDirectSound`） |
| `d3dx9_30.dll` | 2,388,176 B | **【版本資源】**Microsoft Corporation（DirectX 9 D3DX，檔名 `d3dx9_30`＝DirectX SDK 2005/2006 系列）；文件記載尺寸吻合 |
| `Mss32.dll` | 381,952 B | **【版本資源】**Miles Sound System 7.0s，©1991-2006 RAD Game Tools, Inc.（版本字串明確含 `Miles Sound System`） |
| `mssogg.asi` | 99,840 B | **【推定】**`.asi`＝Miles Sound System 外掛架構（與 `Mss32.dll` 同族）；`mssogg` 命名慣例對應 OGG Vorbis 外掛；**本體無任何可辨識版本字串——推定非證實** |
| `ijl15.dll` | 352,256 B | **【版本資源】**Intel JPEG Library，©1998-2001 Intel Corporation |
| `dbghelp.dll` | 1,038,848 B | **【版本資源】**Microsoft Corporation（Windows 除錯輔助庫；含 `SOFTWARE\Microsoft\Windows NT\CurrentVersion\Hotfix` 字串） |
| `GameGuard.des` | 276,673 B | **【版本資源】**INCA Internet Co., Ltd.，GameGuard，2000-2008；`CA.exe.c:519026` 註冊機碼 `SOFTWARE\INCAInternet\nProtectGameGuard\Update`；`server/README` 記載客戶端啟動探測；本倉庫不散布客戶端、不繞過反作弊 |
| `DWK.dll` | 49,152 B | **【間接】**`CA.exe.c` 有 `InstallDWK`/`UninstallDWK` 呼叫點（如 194618／195226／534316 行）；**本體無版本資源、全名與確切功能未經本倉庫獨立確認——不臆測** |
| `NDA.dll` | 102,400 B | **【版本資源】**VS_VERSION_INFO：`NDA` 1.0.0.1，©2002，**CompanyName 空白**；確切功能未經本倉庫獨立確認——不臆測 |
| `NPA.dll` | 286,720 B | **【版本資源】**`Copyright (C) 2002`；內嵌 MSAA（`IAccessible`）UI 元件特徵；確切功能未經本倉庫獨立確認——不臆測 |
| `nmco3.dll` | 319,488 B | **【版本資源】**Nexon，"NexonMessenger Dynamic Link Library"，©2004；`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md`：Nexon Messenger 為獨立外部行程通訊，非核心遊戲 TCP 協定；`server/README` 記載客戶端啟動探測 |
| `NMCOSrv.exe` | 761,856 B | **【版本資源】**Nexon，"NexonMessenger Core"，©2004；`server/README` 記載客戶端啟動探測 NMCOSrv.exe／nmco3.dll；非本伺服器協定的一部分 |
| `WFC.exe` | 225,280 B | **【特徵僅】**內嵌 MSAA（`IAccessible`）UI 元件特徵字串；無版本資源值；用途未經本倉庫獨立確認——不臆測 |
| `Patcher.exe` | 2,334,720 B | **【部分】**VS_VERSION_INFO 鍵存在（`ProductName`／`FileDescription` 等）；Nexon 更新體系成員（對照 `NewPatcher.exe`）；與 `NewPatcher.exe` 的職責分工無倉庫內直接證據——不臆測 |
| `NewPatcher.exe` | 712,704 B | **【版本資源】**Nexon Corporation ©2005，產品 `NGLC_Nexon`（"Nexon Game Launcher"，內部名 `NGLC_Nexon.exe`）；`CA.exe.c` 7 處引用；`Patcher.exe` 的父行程／啟動器角色無直接證據，不臆測 |
| `README.md` | 本倉庫文件 | **【倉庫自有】**繁中說明（目錄結構／快速開始／歷輪現況／誠實聲明） |
| `PACKET_PROTOCOL.md` | 本倉庫文件 | **【倉庫自有】**封包協定總表（C→S 235／S→C 332 口徑） |
| `FINAL_AUDIT_REPORT.md` | 本倉庫文件 | **【倉庫自有】**Phase 176／177 稽核總報告主體（逐輪戳記移至 `docs/AUDIT_LOG.md` §A） |
| `.gitignore` | 本倉庫設定 | **【倉庫自有】**忽略規則（`/Fx.idd`、`server/config.json`、`coverage/`、`.env`／`.env.*`＋`!.env.example`、`server/data/*.db-journal`、`*.pem`／`*.key`／`*.p12`／`*.pfx` 等；`#177` 第九段補強） |
| `.gitattributes` | 本倉庫設定 | **【倉庫自有】**行尾／二進位宣告（`#169` 補齊 `*.sql`／`*.example`／`.dockerignore` LF 宣告） |
| `.editorconfig` | 本倉庫設定 | **【倉庫自有】**編輯器一致性（LF／UTF-8／2 空格） |

## C. 完整 SHA-256（根目錄 39 檔）

```
f11287744a295710554eb480e221963443e6dd76002c7414a1e57d2eb7b0b14f  CA.exe
78786f2acc1a0fb887e5d9c229558f0257b58ead9b8fb22ffbc1c753b3eab2b3  CA.exe.c
43266e92321d546c6512a3df37db86b5b99487f31aa1057198b915121da98e42  CharTE.idd
a50710813e59ddba14e51348517f6d0f8a34e3be4a5dbb0ad01ffc2cee02bace  CharTE.idx
df0b51231f2884a0421a4e9f2e74a02d4e8407940ab2695e3f3698e01f3cd29d  EmoTE.idd
8bbbd055f469a039c43910157041e90b7dc7314e9c8d4577e116d1fb0201a8f4  EmoTE.idx
6908c82f101b8e1e6f9fbc7daf731648aa9e97f4aafa567ba7fdb108f8a24f19  Fx.idx
c8aee9bf23e338d7d114b2633ba8850b38ae180c27e10e9ec2be58a974f75241  Fx.idd.zip
8e957031e2e7827de0bf071ca9ffe0550105bb3f75011160d23afe6f43cd81b0  CxDefault.fft
b878dcf9cfdf95c9d49faa941dccac27f14a568dacb485c02fcbe8ab79b58e82  CxUni.fft
b878dcf9cfdf95c9d49faa941dccac27f14a568dacb485c02fcbe8ab79b58e82  CxUniGulim.fft
e5b2077211e3ec219919514a9dbe3a243ca550f2ccd66c929435bce1f0bd4840  CxUniBold.fft
e5b2077211e3ec219919514a9dbe3a243ca550f2ccd66c929435bce1f0bd4840  CxUniGulimBold.fft
791955204189af1f9b61a1fb15e0c110dd9b90acafd7330fa892c07a25d0a975  csysstr.ssd
14ebc9792c94096cc4101a73eab2f6f67db80256b364e9fe13020e8dfd2e3ef0  filterstr.ssd
510f9fce0c68e6607acfb64f481cf93b2ad0ca8df5b9b84a32eb9b88c59bbfb3  fxdynimginfo.ssd
268d32282fb1c4823ff344b06be61ec2b4f9c5062dea0546c595f4ed125f538d  multisvr.ssd
892a51c4056efcb22297a3b44a3491e3f5888f28b08ed1b17030f24acffedb44  binkw32.dll
d42f9a126dcb27831c9adec7bbaf2251b75574b0d9664cf9c822ddd9cc09f33b  nm.bik
5edeed79f2359527a55b8189cfa8b9b121cd608d44eead905a0f3436938ad532  d3dx9_30.dll
5cafd1f6910e6eddaacf6b33cc42ea93e2835e61dc9cb91c6f8aca79f6a02e9b  Mss32.dll
6e9189f85f7049e4b5475d597a89039d516c2682bf7dc04b6003c5cebbae10f4  mssogg.asi
41d37bfb0a39017497e0aa373dc01f71ac9c5046c75f7cd269bee52112a5f3a1  ijl15.dll
72877fb0af03745e2a78414ddaa05f1871703ad4c0d16d43d4ae62971ff52f0b  dbghelp.dll
39e3337aa4713d9d8c691ef4bd3b28e37f61d104df93709fdcf42dc2a68834d3  GameGuard.des
9a0ca695977270208ec37ef67db248341a85a6c1d2801d37e20025a4131d60c0  DWK.dll
c88ace56c1c8ae81c8f5f84cba01209dec8f3b19dbaa343657a8cbdadf6881e4  NDA.dll
dfe0cf5f7eedc9a76deb1456ab8a3bdea1331ede86053895043f5531237598d7  NPA.dll
2a05a1c5ea954af63a1047a1d3e7750216bc43d843bf57f8247cc43b4e48c27b  nmco3.dll
986804e6cb2766726af25bd59b38d8fe1309812f51ca24ab713f5c6fd1ec6700  NMCOSrv.exe
f6c695636ac68ce48ce7436e741c68c6eecf24f0d574a2b610e4426bea38adac  WFC.exe
594fa43f962e9bd1f661f8488d105dbc4aa2e9dc11a8295838afbe7fed9b24c1  Patcher.exe
08a1d08ea0bdb79dffa83302647f7ebc79e8aa14d890ca4ab7695431e6f18b4c  NewPatcher.exe
29c6a3b59e6726e7063ad28bccf24cc586b480d5ab3e8e1a14632aeee3bca373  README.md
4e0c99c12b511f3660c1bb5ba992423dac9c0ce493da5df8c57b49628130f7f0  PACKET_PROTOCOL.md
ddefd9e38a12d96471f43701dde9e75b878d86a67c4c5330af9ee90a4be91e13  FINAL_AUDIT_REPORT.md
1d30a667c419467c65535803514cbb00d4731d457f5d3f5f6fd629e88b97660b  .gitignore
fcf700fc9c5e05c34c688b7bfad4b2f37f95c2a9afb5ef4e8ce8a30bd92d501e  .gitattributes
f5b251297d36f483e33aedf591b35c19809093bcce665a148225afb9ea56f83d  .editorconfig
```

其餘 **104** 檔（`server/` 71、`docs/` **31**、`.github/` **2**（`workflows/ci.yml`＋`dependabot.yml`；`#172` 入庫）），為倉庫自有源碼／測試／文件／CI，合計 `39 + 104` ＝ **143** 檔（`#174` 覆核；原檔寫「102／docs/ 30」為 `#169` 時點之過期算式，已勘誤），完整性由 git 內容定址保證（`git fsck` exit 0）；如需複核：

```bash
git ls-files -z | xargs -0 sha256sum
```

## C-1. `#173` 全量重驗（2026-12-14）

對本節記載的 39 檔重新逐位元計算 SHA-256：**36/39 與記載值完全一致**（其中 **33 個官方客戶端二進位／資產全部 bit-perfect**——`CA.exe`／`CA.exe.c`／`CharTE`／`EmoTE`／`Fx.idd.zip`／`Fx.idx`／`Cx*.fft`／`csysstr.ssd`／`multisvr.ssd` 等，含 2 組同內容異名 `CxUni*.fft`，以及官方隨附之 Nexon/INCA/RAD 元件；僅 `PACKET_PROTOCOL.md`／`.gitignore`／`.editorconfig` 3 個倉庫自有文字檔一併位元一致）；**3 檔因已記載輪次的文件／設定變更而更新記載值**：

- `FINAL_AUDIT_REPORT.md`（`4013108`，`#169` 現行值降級勘誤輪有編輯）、`.gitattributes`（`4013108`，`#169` 補 `*.sql`／`*.example`／`.dockerignore` 三規則）——**記載值早於同輪編輯**，屬記錄時點先後差異、非位元衝突；
- `README.md`（`#171`／`#172` 文件同步）。

官方二進位／資產 **0 位元變更**（`git diff` 亦證明官方二進位自入庫後從未被修改）。

## D. 「用途未經本倉庫獨立確認」檔案（不臆測原則）

以下官方客戶端隨附檔案在倉庫內**無直接證據**證明其確切功能；僅記錄可觀測特徵，不下未經證據支持的結論：

- `DWK.dll`——`InstallDWK`/`UninstallDWK` 呼叫點存在；本體無版本資源。
- `NDA.dll`——版本資源 `NDA` 1.0.0.1（©2002），`CompanyName` 空白。
- `NPA.dll`——MSAA UI 元件特徵（©2002）。
- `WFC.exe`——MSAA UI 元件特徵；無版本資源值。
- `mssogg.asi`——僅【推定】為 Miles OGG 外掛（無版本字串）。
- `Patcher.exe`——版本資源鍵存在但值無法區分與 `NewPatcher.exe` 之職責分工。

以上皆為官方客戶端運行期隨附檔案；本專案**不修改、不依賴、不重新散布**它們，亦不宣稱其功能。對實機行為有疑義時，以使用者本機官方客戶端安裝目錄中的同名檔案 `sha256sum` 比對為準（本表 B/C 節即為比對基準）。

## E. 法律與散布

根目錄官方客戶端二進位／資產僅為逆向與互通性研究目的追蹤於本倉庫；重新散布前請自行評估當地法律（無 LICENSE；見 README「現況與限制」）。

## F. `#172` 附記（2026-12-14）

- **新增追蹤檔 `.github/dependabot.yml`**（GitHub Actions 供應鏈自動化：週更 SHA 釘選＋tag 註解同步 bump；`open-pull-requests-limit: 5`；僅 `github-actions` ecosystem）。用途＝CI 供應鏈維護，非遊戲資產；內容以文字檔直接入庫，本表未另列 SHA-256（無官方資產意義；以 `git show afa8134:.github/dependabot.yml` 可取）。
- **追蹤檔現行總數：142（`#171` 後）＋1＝143**；本檔覆蓋範圍自動涵蓋新檔（本節即為其用途裁定）。

## G. `#174` 勘誤（2026-12-14）

- **日期戳全庫勘誤**：`#153`–`#173` 各輪 `2026-12-05` 輪次戳全改為 `2026-12-14`（git author date 佐證：各輪 commit 皆落在 2026-12-14；文件最早入庫 2026-12-10 `ca2ce29`）；保留唯一例外 `server/tests/e2e_server.test.ts` `2026-12-05T12:34:56.789Z`（fixture）。`FINAL_AUDIT_REPORT.md` Phase 177 兩處里程碑戳→`2026-12-10/11`（行內註明佐證、非逐位實測）；`docs/packets/09_SERVER_ARCHITECTURE_NOTES.md`「四個階段的功能已於 2026-12-05 前全部實作」→「2026-12-10 前（`ca2ce29`）」。詳見 `MAINTENANCE_LOG.md` `#174`／`F_CONCERNS_RESOLVED.md` `F-23`。
- **§C 算式過期修正**：「其餘 102 檔（`docs/` 30）」→ **104 檔（`docs/` 31、`.github/` 2）**（143−39＝104；2026-12-14 `#174` 實測覆核；`#169` 時點之算式已過期）。
- **`.git` 重建事件結案（非本檔變更，附記）**：本機 clone 曾被重建為 `f31c03f` 基底 shallow（tracked 僅 33 二進位、其餘 untracked）；已 `git reset --mixed origin/arena/4d7fcb9c-bnb-tw-34` 復原 `7b18b40`（tracked **143**、工作樹乾淨、位元組比對一致）。本檔 SHA-256 基準值自 `#169` 起未因二進位資產變動而改寫。
- **現行追蹤檔總數**：**143**（`#174` 無新增；`git ls-files | wc -l` 覆核）。

## H. `#175` 歷史改寫＋`SECURITY.md` 入庫（2026-12-14）

- **`SECURITY.md` 入庫（2026-12-14，使用者裁決）**：新增於根目錄——root 39→**40** 檔用途裁定：**安全回報政策**（支援版本僅現行分支 HEAD；回報管道＝Security Advisories 頁面＋GitHub 個人資料頁 @chuicb 聯繫；協調式揭露；範圍限本倉庫自有程式碼）。**如實載明：本倉庫目前未啟用 GitHub private vulnerability reporting**（2026-12-14 以 API 啟用遭 `403 Resource not accessible by integration`；需有 repo admin 權限者於 Settings → Security 啟用）。
- **git 歷史個 Gmail 改寫（使用者明確指示）**：`bd30d9b` author `chuicb <redacted-gmail>` → `364932275+chuicb@users.noreply.github.com`（name 不變；committer `GitHub <noreply@github.com>` 保留）。`git filter-repo --mailmap` 改寫 **全部 246 個 commit 重新雜湊**（root `f31c03f` 不變）；**246/246 tree 逐一比對不變**；filter-repo 自動改寫 78 則 commit message 內之 commit SHA 參照。`--force-with-lease` push（lease＝`823c161…`）。**master 分支未觸碰**（仍含改寫前 `bd30d9b`，其改寫與否需您另行裁決）→ merge-base 將成為 `f31c03f`；兩分支舊 SHA 參照不通用。
- **文件 SHA 參照全自動對齊**：舊→新對照表（按 tree＋message＋author date 逐對驗證，246/246 配對）於 17 個追蹤文件中遞迴替換 **548 處**（前綴長度 7–40；最長優先）；測試零參照（expects 不變）；**`ca2ce29`、`f31c03f` 因不在 `bd30d9b` 之後代，SHA 不變**；`.github/`／Dockerfile 等無 SHA 參照；`CA.exe.c` 排除（僅掃描文件類文字檔）。
- **現行追蹤檔總數**：**144**（root 40＋其餘 104；`#175`）。
- **誠實限制**：GitHub 仍快取改寫前 commit／CI run 之舊 SHA（run `49319225015` 等紀錄頁顯示舊 SHA，無法移除）；改寫前之 CI 全綠紀錄與改寫後 tip `7b5772e` 之 CI **run `49322413187` success**（2m31s）並存；本地備份分支 `backup/pre-mailmap-823c161` 保留改寫前尖端（未推送；如需回滾以此為準）。

## I. `#176` 改寫後完整性覆驗（2026-12-14）

- **`.gitignore` 記載值重蓋（`#177` 第九段，2026-12-14）**：`1d30a667…` ← 原 `b629567a…`（本輪新增 `.env`／`.env.*`（`!.env.example` 例外）／`server/data/*.db-journal`／`*.pem`／`*.key`／`*.p12`／`*.pfx` 規則）。
- **記載 SHA-256 重驗**：對本檔 §C 記載之 39 根目錄檔重新計算——**37 一致**（33 個官方客戶端檔案＋`PACKET_PROTOCOL.md`／`.gitignore`／`.gitattributes`／`.editorconfig`）；**2 檔因 `#174`／`#175` 之編輯與日期勘誤而重蓋記載值**：
  - `README.md` → `29c6a3b59e6726e7063ad28bccf24cc586b480d5ab3e8e1a14632aeee3bca373`
  - `FINAL_AUDIT_REPORT.md` → `ddefd9e38a12d96471f43701dde9e75b878d86a67c4c5330af9ee90a4be91e13`
  （**官方資產 0 位元變更**；`#173` 記載之「36/39」同型時點差異，性質相同）
- **144 檔衛生重驗**：modes 全 `100644`；`i/lf` **111**＋`i/-text` **33**＝144（0 crlf／0 mixed）；strict UTF-8 通過（非 UTF-8 僅 33 二進位、預期）；BOM **0**；Windows 非法檔名／尾端點空格／保留裝置名 **0**（最長路徑 46）；`git ls-files -i -c --exclude-standard`＝**0**；零位元組 **0**；尾端空白僅 `CA.exe.c` 2 行（刻意保留）。
- **anchor 覆核**：36 md 檔以 GitHub 相容 slugger 全量檢查——**0 斷鏈**（初驗以自製 slugger 誤報 2 筆 CJK anchor，係 `_` 處理差異；改用正確演算法後全綠）；相對連結重掃 **0** 真斷鏈。
- **src／tests／lockfile／官方二進位 byte-identity**：`git diff 823c161..HEAD -- server/src server/tests server/bun.lock server/package.json CA.exe Fx.idx .github` ＝**空**（`#175` 以來僅文件差異）。
- **現行追蹤檔總數**：**144**（`SECURITY.md` 計入；root **40**＋其餘 **104**）。

## J. `#177` 歷史 metadata 最終稽核補記（2026-12-14）

- **全歷史訊息/身分掃描**：個 Gmail 位址 **0 命中**；身分 census 全為 GitHub noreply／`arena-agent@localhost`。
- **master 分歧定量**：merge-base `f31c03f`；arena +249；master 獨有 5 commits（其中 **4 含個 Gmail**：`2e223b4`／`41ba289`／`46bfaf2`／`bd30d9b`；`af379bd` 為 noreply）——**master 未改寫**（未指示）。
- **供應鏈重跑**：`bun audit` 0 vulnerabilities；`--frozen-lockfile` 無漂移。
- **tracked 總數**：**144**（不變）。

- **`#177` 精度修正（`F-27`）**：Gmail 描述性字樣計數 3→5（`7034945f`×2／`0b635b6`×1／`4df590f`×2）；`@gmail.com` 位址全歷史 0；250 commits（`4b6b7fb` 實測）。tracked **144** 不變。
- **`#177` fresh-clone（`5ce05c6`）官方資產逐位元一致**：`CA.exe` `f1128774…`／`Fx.idx` `6908c82f…`／`CharTE.idd` `43266e92…`／`EmoTE.idd` `df0b5123…` 與工作樹 diff 空。

## K. `#177` 第六段 community health 文件（2026-12-14；+4）

| 檔案 | 尺寸 | 用途 |
|---|---:|---|
| `CONTRIBUTING.md` | 3,554 B | 工程事實貢獻指南（環境／命令／PR 鐵律／env 四處同步／裁決事項） |
| `.github/PULL_REQUEST_TEMPLATE.md` | 1,378 B | PR 檢查表（官方資產零變更、docs 現行值同步、CI 全綠） |
| `.github/ISSUE_TEMPLATE/bug_report.md` | 848 B | bug 回報表單（安全性改走 SECURITY.md） |
| `.github/ISSUE_TEMPLATE/feature_request.md` | 487 B | 功能請求表單 |

- tracked 144 → **148**（top-level **40→41**（`CONTRIBUTING.md`）、`.github/` **2→5**（+PR template、+2 issue templates）；其餘 104 不變）。
- CODE_OF_CONDUCT／LICENSE **未加**（政策文本，維護者裁決）。
- 備份分支 `backup/pre-mailmap-823c161` 與 `/tmp/{sha-map,mailmap}.txt` 已依您指示**刪除**。

## L. `#177` 第九段 `.gitignore` 缺口修補（2026-12-14）

- 新增忽略規則：`.env`／`.env.*`（`!.env.example` 例外保留追蹤）、`server/data/*.db-journal`、`*.pem`／`*.key`／`*.p12`／`*.pfx`。
- `.gitignore` 記載 SHA-256 已重蓋為 `1d30a667c419467c65535803514cbb00d4731d457f5d3f5f6fd629e88b97660b`（原 `b629567a…`，本輪編輯）；`.gitattributes` 不變。
- tracked **148** 不變；`git ls-files -i -c --exclude-standard` **0**；`.env.example`（root／server）皆可追蹤。
