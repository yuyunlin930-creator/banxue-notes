# AGENTS.md — 家教資料庫平台

給 AI 程式助手看的專案說明。開始任何修改前先讀完這份文件；資料結構或規則有變動時，請一併更新這份文件。

## 專案概要

網站名稱：**伴學筆記**。一個給「實體家教」用的課務管理網站（家教聯絡簿）。

- **家長、學生**：登入後看課表、課後報告（上課進度）、作業、讀書計畫日曆、作文批改紀錄，並可線上請假、回饋。
- 家長與學生可把網站「加入主畫面」，像 App 一樣全螢幕使用（PWA）；不上架 App Store／Google Play。
- **LINE 分享（不用伺服器）**：老師端的課後報告、通知、帳單都有「💬 分享到 LINE」（用 LINE URL scheme `line.me/R/share?text=` 打開 LINE 分享畫面，選家長送出）和「📋 複製」按鈕。加好友、傳訊息給老師的按鈕評估後覺得多餘，不做。
- **不做 LINE 自動推播**（Messaging API）：channel access token 不能放在公開的前端，需要後端（Cloud Functions 要付費方案），還要做 LINE 帳號綁定；免費方案每月只有 200 則。列為未來發展。
- **老師（管理者，只有一位）**：在後台記錄學生學習狀況、排課、管理帳務、審核請假。補課、加課的時間由老師和家長在 LINE 上約好，再由老師在後台排課。
- 老師提供三種收費服務：**上課**（按堂）、**進度規劃**（按週，老師人工規劃後放在 Google 日曆）、**作文精改**（按篇）。學生可以只買其中一種，例如只買進度規劃、沒有上課。
- 上課與教材都是**實體**，網站只負責課務管理與親師溝通。**不放線上講義、不上傳檔案、不做簡報或 wiki。**

## 技術選擇（不要更換）

| 項目 | 使用 |
| --- | --- |
| 前端 | 純 HTML + CSS + JavaScript（ES modules），**不用框架、不用打包工具** |
| 網站代管 | GitHub Pages（靜態網站，沒有後端） |
| 登入 | Firebase Authentication（Email + 密碼） |
| 資料庫 | Cloud Firestore |
| 權限 | Firestore Security Rules（`firestore.rules`） |
| Firebase SDK | 從 `https://www.gstatic.com/firebasejs/<版本>/...` 以 ES module 匯入，固定版本 **13.2.0**，只在 `js/firebase.js` 匯入，其他檔案一律從 `js/firebase.js` 匯入 Firebase 函式 |

不使用：Firebase Storage、Cloud Functions、任何需要付費方案或伺服器的服務、npm 套件。

## 檔案結構

```
/
├── index.html              登入頁（含忘記密碼）
├── home.html               家長 / 學生：首頁總覽
├── schedule.html           家長 / 學生：課表（月曆）
├── reports.html            家長 / 學生：課後報告與作業
├── requests.html           家長 / 學生：請假
├── password.html         帳號設定：修改自己的密碼（三種身分共用）
├── admin/
│   ├── index.html          老師：後台儀表板
│   ├── students.html       老師：學生與帳號綁定、學習紀錄
│   ├── accounts.html       老師：建立家長／學生帳號、改名稱、停用
│   ├── lessons.html        老師：排課、填寫課後報告
│   ├── requests.html       老師：審核請假
│   └── billing.html        老師：堂數與學費
├── manifest.json           PWA 設定（加入主畫面時的名稱、圖示、顏色）
├── sw.js                   Service worker（網路優先，斷線時用快取；不快取 Firebase 資料）
├── icons/                  App 圖示（192、512、maskable、apple-touch-icon）
├── css/style.css
├── js/
│   ├── firebase.js         初始化 Firebase，匯出 auth、db
│   ├── auth.js             登入、登出、取得目前使用者與角色、頁面權限守衛
│   ├── ui.js               共用的畫面小工具（導覽列、訊息提示、日期格式）
│   ├── data.js             共用的資料小工具（學生科目清單 subjectsOf、金額格式）
│   ├── family.js           家長／學生頁面共用（查我家的資料、多個孩子切換、是否顯示價錢）
│   ├── notices.js          通知共用（建立通知、查我的通知、標記已讀、顯示通知卡片）
│   ├── line.js             LINE 分享網址
│   └── pages/              每個頁面各自一支 js，路徑與頁面對應
│       ├── index.js        （index.html）
│       ├── home.js …       （根目錄其他頁面）
│       └── admin/          （admin/ 底下的頁面，例如 admin/index.js）
├── firestore.rules
├── serve.ps1 / start-server.bat  本機測試用的小型伺服器（只在自己電腦用）
├── 開發紀錄.md            每完成一個功能記錄做法、問題與取捨（期末反思用）
├── AI協作紀錄.md          每個主要步驟的 Prompt 摘要與 AI 生成結果（作業註二用）
├── screenshots/           佐證用截圖
└── AGENTS.md
```

## 使用者角色

`users/{uid}.role` 有效值只有三種：`parent`、`student`、`teacher`；另有 `disabled`（老師停用的帳號，原本的身分存在 `previousRole`，安全規則不認得 `disabled`，所以停用後讀不到任何資料）。

- **不開放自行註冊（網站沒有註冊頁）。** 老師在後台「帳號」頁（`admin/accounts.html`）填姓名、Email、身分、初始密碼建立帳號：`js/firebase.js` 的 `createLoginAccount()` 用**第二個 Firebase app（記憶體保存）**建立登入帳號，老師自己的登入不受影響；接著自動寫入 `users/{uid}`，不必手動貼 UID。Email 已有登入帳號（例如以前在主控台建的）時，輸入原本的密碼即可沿用並開通。
- 取捨：從網頁建帳號需要 Firebase 允許 Email 建立帳號（sign-up），所以懂技術的人理論上也能自己建登入帳號；但沒有老師建立的 `users` 文件就沒有任何權限，實際風險低。
- 網頁只能**停用**帳號（`role` 改成 `disabled`），不能刪除別人的登入帳號、也不能改別人的密碼（需要後端）；改密碼由本人處理：登入後點導覽列右上角自己的名字，進入「帳號設定」（`password.html`，三種身分共用）輸入目前密碼與新密碼修改（Firebase 規定先用目前密碼重新驗證）；忘記密碼則在登入頁按「忘記密碼？」。停用前必須先在學生頁解除綁定。
- Firebase 網頁設定是公開的，任何人都可能自己建立 Auth 帳號，所以規則必須把**沒有 `users` 文件或沒有有效 `role`** 的帳號視為完全沒有權限。
- 需要登入的頁面 `<body>` 加上 `data-guard`（守衛通過前隱藏畫面），並在頁面 js 開頭呼叫 `const me = await requireRole([...])`，回傳 `null` 時不要繼續執行。守衛規則：未登入 → 導回 `index.html`；角色不符 → 導回該角色的首頁。
- 前端守衛只是方便使用，**真正的權限一律靠 `firestore.rules`**。

## 資料結構（Firestore）

日期一律存成字串 `YYYY-MM-DD`，時間存成 `HH:mm`，時區以台灣時間（Asia/Taipei）為準。唯一例外是 `requests.createdAt`，用 `serverTimestamp()` 存成 Firestore Timestamp。

為了讓安全規則與查詢簡單，`lessons`、`requests`、`essays`、`notices` **重複存放** `parentUid` 與 `studentUid`，`payments` 重複存放 `parentUid`（反正規化），查詢時用這些欄位過濾。

| Collection | 欄位 | 誰能讀 | 誰能寫 |
| --- | --- | --- | --- |
| `users/{uid}` | `name`, `email`, `role` | 本人、老師 | 老師 |
| `students/{id}` | `name`, `grade`, `subjects`（陣列，每項 `{ name, fee }`：科目名稱與每堂學費，可為空）, `plan`（進度規劃服務，見下方；沒有則為 `null`）, `parentUid`, `studentUid` | 該學生、其家長、老師 | 老師 |
| `lessons/{id}` | `studentId`, `parentUid`, `studentUid`, `date`, `start`, `end`, `subject`, `fee`, `status`, `kind`, `movedFrom`（調課前的原始 `{ date, start, end }`，沒調過則沒有此欄）, `report`, `homework`, `parentRead`, `parentFeedback`, `teacherReaction`（老師用 emoji 回應家長回饋）, `reactedFeedback`（回應當時的回饋內容；與 `parentFeedback` 不同時，回應視為失效） | 該學生、其家長、老師 | 老師；家長只能改 `parentRead`、`parentFeedback` |
| `requests/{id}` | `type`, `studentId`, `parentUid`, `studentUid`, `lessonId`, `reason`, `createdBy`, `status`, `teacherNote`, `createdAt` | 該學生、其家長、老師 | 見下方「申請流程」 |
| `records/{id}` | `studentId`, `date`, `subject`（可空字串＝不分科目）, `score`, `note` | 老師 | 老師 |
| `essays/{id}` | `studentId`, `parentUid`, `studentUid`, `date`, `title`, `fee`, `note` | 該學生、其家長、老師 | 老師 |
| `notices/{id}` | `studentId`, `parentUid`, `studentUid`, `audience`, `kind`, `title`, `body`, `createdAt`, `readBy`（map：`uid → true`） | 老師；其家長；該學生（僅 `audience == "all"`） | 老師；家長／學生只能在 `readBy` 加上自己 |
| `payments/{id}` | `studentId`, `parentUid`, `month`（`YYYY-MM`）, `lessonCount`, `lessonAmount`, `planWeeks`, `planAmount`, `essayCount`, `essayAmount`, `amount`（應收總額，老師可手動改）, `paid` | 其家長、老師 | 老師 |

一位學生可以上多個科目：`students.subjects` 科目名稱不可重複；每堂課記錄上的是哪一科（`lessons.subject`）。只買進度規劃或作文批改的學生，`subjects` 可以是空陣列。

`students.plan`（進度規劃服務）：

```
{
  type: "cap" | "gsat" | "elementary" | "junior" | "senior",
  weeklyFee: 100,          // 依 type 自動帶入的週費快照
  startDate: "YYYY-MM-DD", // 服務開始日
  endDate: "YYYY-MM-DD" 或 "",  // 空字串＝持續中
  calendarId: "..."        // Google 日曆 ID（老師貼上），可為空字串
}
```

- `type` 與週費（固定，寫在 `js/data.js` 的 `PLAN_TYPES`）：`cap` 會考 100、`gsat` 學測 100、`elementary` 國小一般 30、`junior` 國中一般 50、`senior` 高中一般 70。**不接分科測驗**，不要加分科選項。
- 進度由老師**人工規劃**，直接排在 Google 日曆。網站只存 `calendarId`，在家長／學生頁面嵌入該日曆並提供「在 Google 日曆開啟」連結；**不呼叫 Google Calendar API、不由網站產生或寫入行程**。
- 老師要在 Google 日曆把該日曆「共用」給學生與家長的 Google 帳號，對方登入 Google 後才看得到內容。

`essays`（作文精改）：每批改一篇記一筆，`fee` 為建立當下的單篇費用快照（目前一律 200，定義在 `js/data.js` 的 `ESSAY_FEE`）。作文為實體批改，**不上傳檔案**，`note` 可寫給家長看的簡短評語。


列舉值：

- `lessons.status`：`scheduled`（已排定）、`done`（已上課）、`leave`（學生請假）、`cancelled`（老師停課，不計費）——只表示「上了沒」
- `lessons.kind`：`regular`（一般）、`makeup`（補課）、`extra`（加課）——只表示「哪一種課」，請假後也不變
- `requests.type`：目前只有 `leave`（請假）
- `requests.status`：`pending_parent`（待家長同意）→ `pending_teacher`（待老師審核）→ `approved`（已核准）或 `rejected`（已退回）；待審期間可撤回 → `cancelled`（已撤回）

每位學生只綁定**一位**家長（`students.parentUid` 只有一個值），目前不支援爸媽各自有帳號。

`records` 是老師的私人觀察筆記，**家長與學生不可讀**。家長看得到的內容只放在 `lessons.report`。Firestore 規則以整筆文件為單位，無法隱藏單一欄位，所以私人內容必須放在獨立的 collection。

## 請假流程

1. **學生**送出申請 → `status = pending_parent`
2. **家長**同意 → `pending_teacher`；不同意 → `rejected`
3. **家長**自己送出的申請，直接從 `pending_teacher` 開始
4. **老師**核准 → `approved`，並同步更新（用 `writeBatch` 一次寫入，避免只成功一半）：
   - 請假：對應 `lessons.status = leave`（`kind` 不變）
5. **老師**退回 → `rejected`，可附 `teacherNote`。
6. 申請還在 `pending_parent` 或 `pending_teacher` 時，**送出者本人或該學生的家長**可以撤回 → `cancelled`。
7. 申請**只有老師能刪除**。

規則要確保：

- **建立申請時**：
  - `createdBy == request.auth.uid`
  - `parentUid`、`studentUid` 與 `students/{studentId}` 文件中的值一致，且送出者是該學生本人或其家長
  - 學生送出時 `status` 必須是 `pending_parent`；家長送出時必須是 `pending_teacher`
  - 請假：`lessonId` 對應的課屬於這位學生
- **狀態轉換**：學生只能把申請改成 `cancelled`；只有家長能把 `pending_parent` 改成 `pending_teacher` 或 `rejected`；只有老師能設成 `approved`。
- **家長、學生更新申請時只能改 `status`**，不能改 `reason`、`lessonId` 等其他欄位。

## 重要通知

三方首頁最上方都有「📢 重要通知」欄。

- **只有老師能建立通知**（`notices`），一位學生一筆，家長與學生共用；`audience` 為 `all`（家長、學生都看得到）或 `parent`（只給家長）。
- `kind`：`manual`（老師手動，例如進度或作業變動）、`reschedule`（調課）、`cancel`（老師停課）、`leave_approved`／`leave_rejected`（請假審核結果）、`billing`（帳單，`audience` 固定為 `parent`）。
- 自動通知由**老師的操作**順便建立，和原本的寫入放在同一個 `writeBatch`：
  - 排課頁編輯課程、改了日期或時間 → `reschedule`（可取消勾選「通知家長與學生」），並在課上記錄 `movedFrom`，課表顯示「🔁 已調課（原 …）」。調課不是一種課程類型（`kind`），而是同一堂課換時間。
  - 課後報告把狀態設為「老師停課」→ `cancel`。
  - 審核頁核准／退回請假 → `leave_approved`／`leave_rejected`。
- 家長、學生按「知道了」→ 在 `readBy` 加上自己的 uid；老師在總覽頁看得到誰已讀。
- **置頂**（`pinned: true`）：發布時可勾選，或在「最近發出的通知」按「📌 置頂／取消置頂」（同一次發布給多位學生的通知一起切換）。置頂通知在家長、學生首頁永遠排最上面，讀過也不會收進「過去的通知」，直到老師取消置頂；適合春節停課這類長期有效的公告。只有老師能改 `pinned`（規則中家長、學生只能改 `readBy`），所以**不需要改規則**。
- 家長／學生那一方需要處理的事（例如孩子的請假等家長同意）、老師需要處理的事（待審核申請、未回應的家長回饋）**不另外存通知**，直接從 `requests`、`lessons` 的狀態即時算出來顯示在通知欄，避免資料不同步、也不必讓家長和學生擁有建立通知的權限。
- 調課、停課的實務流程：老師先用電話或訊息和家長、學生聯絡好，再到系統修改；系統只負責記錄並通知。

## 帳務計算

**每月最後一天結帳**，每位學生每月一筆 `payments`，金額由三部分加總：

1. **上課**：該月 `status` 為 `done` 的課的 `lessons.fee` 加總（不分 `kind`）。`lessonCount` = 堂數。`lessons.fee` 是**排課當下**從 `students.subjects` 複製的學費快照，之後調整學費不影響已排的課。
2. **進度規劃**：`planWeeks` × `plan.weeklyFee`。計費週以**週一**為準：該月中、落在服務期間（`startDate`～`endDate`，`endDate` 空白則算到月底）內的**週一有幾個**，就算幾週。
3. **作文精改**：該月 `essays` 的 `fee` 加總，`essayCount` = 篇數。

`amount` = 三者相加；特殊情況由老師手動修改 `amount`，不要自動處理複雜的計費規則（例如按天折算、請假退費）。

- 計算邏輯集中在 `js/data.js` 的 `computeBill()`；`payments` 的文件 id 固定為 `學生id_YYYY-MM`（`paymentId()`），重新結帳會覆蓋同一筆、不會重複。
- 結帳時可勾選「通知家長」，自動發 `billing` 通知（只給家長）。家長在首頁「帳務」區塊看到各月明細與是否已繳；學生看不到。
- 重新計算會更新堂數與金額，但保留 `paid`（已繳狀態）。

## 視覺設計

- **配色**（`css/style.css` 的 `:root` 變數）：主色深靛藍 `--primary #2e3278`（頂欄、主要按鈕），點綴薰衣草 `--accent #c9c6f2`（目前所在分頁等小面積），底色淡灰紫 `--bg #f4f3fa`，卡片白色。紅色只用於錯誤與刪除，綠色用於成功與已讀；置頂通知用金黃色左邊框。
- 選色理由（有查研究，見 `開發紀錄.md`）：深藍最能建立信任感（家長要付費），冷色調利於專注；紅色在成就情境可能引起逃避動機，所以不當主色；紫色研究證據較弱，只當點綴。
- **字體**：明體 Noto Serif TC（Google Fonts），離線時退回系統的明體（PMingLiU 等）。
- **圓角**：所有按鈕 `border-radius: 999px`（膠囊形），輸入框與提示 12px，卡片 14px。
- 新增元件時用 CSS 變數，不要寫死舊的藍色 `#2563eb`。
- App 圖示：深靛藍底、白色明體「伴學」、薰衣草底線。

## 程式撰寫規範

- 介面文字一律使用**繁體中文**；程式碼、變數、欄位名稱用英文。
- 家長與學生看到的介面，稱呼對方一律用「**您**」，不用「你」（例：「王媽媽，您好」「老師回應了您的回饋」）。
- **手機優先**的排版（家長多半用手機看），寬螢幕再調整。
- 每個頁面的邏輯放在 `js/pages/<頁面名>.js`，共用的功能放進 `js/` 底下的共用模組，不要複製貼上。
- **學生的畫面不顯示任何價錢**（每堂學費、週費、作文費、帳務）。家長與學生共用的頁面要依 `me.role` 判斷，`student` 時不顯示金額。這只是畫面隱藏：單價和學生資料存在同一份文件，Firestore 無法只隱藏單一欄位，懂技術的學生仍可能讀到自家單價；帳務總額 `payments` 則由規則確實擋住。這是刻意的取捨（見開發紀錄）。
- 查詢盡量只用 `where`（等於條件）並在前端排序，避免需要建立複合索引；真的需要時再建，並記錄在「已建立的索引」。
- **只讀最近兩個月（資料不刪除）**：`js/family.js` 的 `RECENT_DAYS = 60`。家長／學生首頁、請假頁、老師總覽、審核頁只讀 `date >= 兩個月前` 的課（審核與請假紀錄指到更早的課時，用 `addMissingLessons()` 個別補讀）；課表一次只讀正在看的月份；老師總覽的通知只讀兩個月內的，加上所有置頂通知。**課後報告**（`familyDoneLessons()`：`status == 'done'` 的課）與**作文批改**一律全部讀取、一直保留。排課頁、帳務頁本來就只讀單一月份。
- 老師修改學生的帳號綁定（`parentUid`、`studentUid`）時，要用 `writeBatch` 同步更新該學生所有 `lessons`、`requests`、`essays`、`notices` 的兩個欄位與 `payments.parentUid`，否則新家長看不到舊資料。一個學生帳號只能綁定一位學生。
- Firestore 查詢的條件必須跟安全規則一致（例如家長查 `lessons` 一定要加 `where('parentUid', '==', uid)`），否則會被規則擋下。
- 顯示使用者輸入的文字時用 `textContent`，**不要用 `innerHTML` 插入使用者資料**（避免 XSS）。
- 讀取、寫入失敗時，要在畫面上顯示看得懂的中文錯誤訊息，不要只寫在 console。
- 保持簡單：能用原生 HTML 元素（`<input type="date">`、`<dialog>`、`<table>`）就不要自己刻。

## 安全注意事項

- Firebase 的網頁設定（`apiKey` 等）放在 `js/firebase.js` 是正常的，可以公開；安全性靠規則。
- **絕對不要**把服務帳戶金鑰、管理員密碼或任何 private key 放進 repo。
- **不要**把真實學生的姓名、成績、聯絡方式寫進程式碼或範例資料；測試資料用假名（小明、小華、王媽媽、陳爸爸）。
- 修改 `firestore.rules` 時，要說明改了什麼、為什麼，並提醒我到 Firebase 主控台重新發布與測試。

## 部署與手動設定

- **PWA**：每個頁面的 `<head>` 都要有 manifest、theme-color、icon、apple-touch-icon 四行（`admin/` 底下的頁面路徑前加 `../`）；service worker 在 `js/auth.js` 註冊。不做推播通知（需要後端，不在範圍內）。
- 本機測試要用本機伺服器開啟（ES module 不能直接雙擊 html 開啟）：雙擊 `start-server.bat`（用 Windows 內建 PowerShell 執行 `serve.ps1`，不需安裝任何東西），會自動開啟 `http://localhost:8000`；測試期間不要關掉那個視窗。
- 修改 `firestore.rules` 後，要到 Firebase 主控台重新發布。
- 部署到 GitHub Pages 後，要把 `<GitHub帳號>.github.io` 加進 Firebase Authentication →「設定」→「授權網域」，否則無法登入。
- 需要複合索引的查詢（例如 `where('parentUid', '==', uid)` 加上 `orderBy('date')`）第一次執行會失敗，錯誤訊息裡有建立索引的連結；點開建立後，把索引記錄在下面。

已建立的索引（Firestore →「索引」→「複合」）：

| 集合 | 欄位 | 用途 |
| --- | --- | --- |
| `lessons` | `parentUid` 遞增、`date` 遞增 | 家長查某段日期的課（首頁、課表、請假） |
| `lessons` | `studentUid` 遞增、`date` 遞增 | 學生查某段日期的課 |

## 測試方式

準備四個測試帳號：老師、家長（王媽媽）、學生（小明），以及另一位家長（陳爸爸）。每完成一個功能，確認：

1. 該角色看得到、做得到應有的事。
2. 王媽媽看**不到**陳爸爸家小孩的任何資料。
3. 學生**不能**代替家長同意申請，也不能按「已閱讀」。
4. 家長與學生都**讀不到** `records`；學生**讀不到** `payments`。
5. 沒有 `users` 文件的帳號讀不到任何資料；王媽媽**不能**替陳爸爸家小孩送出申請。
6. 王媽媽看不到陳爸爸家小孩的 `essays` 與讀書計畫日曆連結。
7. 小明看不到 `audience == "parent"` 的通知；家長、學生不能建立或刪除通知，也不能替別人標記已讀。

可以用 Firebase 主控台的 Rules Playground 驗證規則。

## 不在範圍內（不要實作）

- 自行註冊，以及忘記密碼以外的帳號功能（忘記密碼要做，用 Firebase 內建的重設密碼信）
- 檔案上傳、線上講義、wiki、簡報產生
- LINE 自動推播、Email、手機推播通知（Web Push）：發送端都需要後端與保密金鑰，Firebase Cloud Functions 要綁信用卡（Blaze 方案）。溝通以 LINE 為主，重要消息由老師按「💬 分享到 LINE」傳給家長；站內只做「重要通知」欄。
- 線上付款
- 分科測驗的進度規劃
- 題庫（題目要一題一題輸入、數量少，實用性不如直接找現成題庫印考卷，已移除）
- 教案與課前預告（已移除；下堂課的規劃由老師直接寫在課後報告裡）
- 開放時段與線上預約補課／加課（實務上由老師和家長在 LINE 約好時間，再由老師在排課頁新增，課程類型選「補課」或「加課」）
- 用 Google Calendar API 讀寫行程（只嵌入日曆與提供連結）
- 上架 App Store／Google Play、推播通知（目前為單一老師版本，商業化需改成多位老師與訂閱制，見開發紀錄）
- 多位老師

## 與 AI 協作的方式

- 一次只做一個頁面或一個功能，完成後告訴我要怎麼測試。
- 需要我在 Firebase 主控台或 GitHub 上手動操作的步驟，要一步一步寫清楚。
- 不確定需求時先問我，不要自己加功能。
- 改到資料結構、角色權限或檔案結構時，同步更新這份 AGENTS.md。
- **每完成一個和專案成品有關的主要步驟**（一個功能、一次規格修改、一次重要除錯；討論時程、範圍或紀錄方式等不記），在 `AI協作紀錄.md` 末尾新增一筆：編號、日期、我的 Prompt（短的照原文，長的寫摘要）、AI 生成結果（做了什麼、改了哪些檔案、遇到的問題）、需要的截圖（📸＋☐），以及留給我自己寫的「我的理解」欄。不要替我寫「我的理解」。
- 截圖收到後存進 `screenshots/`，在紀錄的 📸 行打勾 ✅，並在該行下方加上 `![檔名](<screenshots/檔名>)` 嵌入圖片。
- 需要截圖佐證時（例如重要的 AI 回答、成果畫面、主控台設定結果），在回覆最後直接提醒我要截哪一張、存成什麼檔名。
- 反思用的設計取捨、遇到的問題與解法，同步寫進 `開發紀錄.md`。
