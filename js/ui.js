// 共用的畫面小工具：導覽列、訊息提示、錯誤訊息、日期格式。
import { pageUrl, logout } from "./auth.js";
import { lineShareUrl } from "./line.js";

const FAMILY_NAV = [
  ["home.html", "首頁"],
  ["schedule.html", "課表"],
  ["reports.html", "課後報告"],
  ["requests.html", "請假"],
];

const NAV = {
  parent: FAMILY_NAV,
  student: FAMILY_NAV,
  teacher: [
    ["admin/index.html", "總覽"],
    ["admin/students.html", "學生"],
    ["admin/accounts.html", "帳號"],
    ["admin/lessons.html", "排課"],
    ["admin/requests.html", "審核"],
    ["admin/billing.html", "帳務"],
  ],
};

export const ROLE_LABEL = { parent: "家長", student: "學生", teacher: "老師" };

// 建立元素的小工具。文字一律用 textContent 放入，避免 XSS。
// 例：el("p", { class: "muted", text: lesson.report })
export function el(tag, options = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined || value === null) continue;
    if (key === "text") node.textContent = value;
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

function currentPath() {
  const path = location.pathname;
  return path.endsWith("/") ? path + "index.html" : path;
}

// 在頁面最上方放導覽列
export function renderNav(profile) {
  const logoutBtn = el("button", { type: "button", class: "btn small", text: "登出" });
  logoutBtn.addEventListener("click", logout);

  const top = el("div", { class: "topbar-row" }, [
    el("span", { class: "brand", text: "伴學筆記" }),
    // 點名字進入「帳號設定」（修改密碼）
    el("a", { class: "who", href: pageUrl("password.html"), title: "帳號設定：修改密碼", text: `${profile.name}（${ROLE_LABEL[profile.role]}）⚙` }),
    logoutBtn,
  ]);

  const links = NAV[profile.role].map(([path, label]) => {
    const href = pageUrl(path);
    const a = el("a", { href, text: label });
    if (new URL(href).pathname === currentPath()) a.setAttribute("aria-current", "page");
    return a;
  });

  const header = el("header", { class: "topbar" }, [top, el("nav", { class: "nav" }, links)]);
  document.body.prepend(header);
}

// 畫面下方的訊息提示。type：info、success、error
let toastTimer = null;
export function showMessage(text, type = "info") {
  let box = document.getElementById("toast");
  if (!box) {
    box = el("div", { id: "toast", role: "status", "aria-live": "polite" });
    document.body.append(box);
  }
  box.textContent = text;
  box.className = `toast ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), type === "error" ? 6000 : 3500);
}

// 把 Firebase 的錯誤轉成看得懂的中文
export function errorMessage(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-credential": "Email 或密碼錯誤。",
    "auth/wrong-password": "Email 或密碼錯誤。",
    "auth/user-not-found": "Email 或密碼錯誤。",
    "auth/invalid-email": "Email 格式不正確。",
    "auth/missing-password": "請輸入密碼。",
    "auth/user-disabled": "這個帳號已被停用，請聯絡老師。",
    "auth/too-many-requests": "嘗試次數太多，請稍後再試。",
    "auth/network-request-failed": "網路連線失敗，請檢查網路後再試。",
    "app/no-profile": "這個帳號還沒有開通，請聯絡老師。",
    "app/disabled": "這個帳號已停用，請聯絡老師。",
    "auth/email-already-in-use": "這個 Email 已經有登入帳號。如果要沿用，請在密碼欄輸入它原本的密碼。",
    "auth/weak-password": "密碼至少要 6 個字元。",
    "auth/requires-recent-login": "為了安全，請先登出再重新登入，然後再修改密碼。",
    "auth/operation-not-allowed": "Firebase 沒有開放用 Email 建立帳號，請到 Authentication 的設定開啟。",
    "auth/admin-restricted-operation": "Firebase 關閉了「建立帳號」，請到 Authentication →「設定」→「使用者動作」勾選允許建立。",
    "permission-denied": "沒有權限讀取或修改這筆資料。",
    "unavailable": "暫時連不上資料庫，請檢查網路後再試。",
    "failed-precondition": "資料庫還缺少索引，請通知老師（詳細訊息在瀏覽器主控台）。",
    "not-found": "找不到這筆資料，可能已被刪除。",
  };
  if (map[code]) return map[code];
  if (code.startsWith("auth/api-key") || code === "auth/invalid-api-key") {
    return "Firebase 設定不正確，請檢查 js/firebase.js。";
  }
  console.error(err);
  return `發生錯誤，請稍後再試。${code ? `（${code}）` : ""}`;
}

// 今天的日期（台灣時間），格式 YYYY-MM-DD
export function todayStr() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

// "2026-12-12" → "12/12（六）"
export function formatDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}/${d}（${WEEKDAYS[weekday]}）`;
}

// "14:00", "15:30" → "14:00–15:30"
export function formatTimeRange(start, end) {
  return `${start}–${end}`;
}

// 日期字串加減天數："2026-12-12", 7 → "2026-12-19"
export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

// "2026-12" → { first: "2026-12-01", last: "2026-12-31" }
export function monthRange(month) {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(lastDay).padStart(2, "0")}` };
}

// "2026-12", +1 → "2027-01"
export function shiftMonth(month, delta) {
  const [y, m] = month.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

// "2026-12" → "2026 年 12 月"
export function formatMonth(month) {
  const [y, m] = month.split("-").map(Number);
  return `${y} 年 ${m} 月`;
}

// Firestore Timestamp → "12/13 16:30"（台灣時間）；還沒寫入伺服器時間時回傳空字串
export function formatDateTime(ts) {
  if (!ts?.toDate) return "";
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(ts.toDate());
}

// ---------- 分享 / 複製成 LINE 訊息 ----------
// 訊息結尾附上網站連結
function withSiteLink(text) {
  return `${text}\n\n詳情請見伴學筆記網站：${pageUrl("index.html")}`;
}

// 複製文字到剪貼簿（電腦上沒有 LINE App 時用）
export async function copyForLine(text) {
  const full = withSiteLink(text);
  try {
    await navigator.clipboard.writeText(full);
  } catch {
    // 舊瀏覽器或沒有剪貼簿權限時，改用隱藏的文字框複製
    const area = el("textarea", { style: "position:fixed;opacity:0" });
    area.value = full;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  showMessage("已複製，可以直接貼到 LINE", "success");
}

// 「💬 分享到 LINE」＋「📋 複製」兩顆按鈕
// 分享：打開 LINE 的分享畫面，選家長或群組就能送出（手機上最方便）
// 複製：電腦上沒裝 LINE、或想自己改文字時用
export function lineButton(getText) {
  const share = el("button", { type: "button", class: "btn small line-share", text: "💬 分享到 LINE" });
  share.addEventListener("click", () => {
    window.open(lineShareUrl(withSiteLink(getText())), "_blank", "noopener");
  });
  const copy = el("button", { type: "button", class: "btn small line-btn", text: "📋 複製" });
  copy.addEventListener("click", () => copyForLine(getText()));
  return el("span", { class: "line-group" }, [share, copy]);
}
