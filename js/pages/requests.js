// 家長 / 學生：申請請假、家長同意學生的申請、撤回申請
// 狀態流程：學生送出 → pending_parent →（家長同意）→ pending_teacher →（老師）→ approved / rejected
//          家長送出 → 直接 pending_teacher；待審期間可撤回 → cancelled
// 這些限制都寫在 firestore.rules，這裡的按鈕只是讓操作方便。
import { db, collection, doc, addDoc, updateDoc, serverTimestamp } from "../firebase.js";
import { requireRole } from "../auth.js";
import {
  renderNav, showMessage, errorMessage, el, todayStr, formatDate, formatTimeRange, formatDateTime,
} from "../ui.js";
import { REQUEST_TYPE, REQUEST_STATUS, isPending } from "../data.js";
import { loadChildren, familyDocs, familyLessons, recentFrom, addMissingLessons, childSwitcher } from "../family.js";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");

let me = null;
let children = [];
let lessons = [];
let requests = [];
let childId = null;

const child = () => children.find((c) => c.id === childId);
const lessonById = (id) => lessons.find((l) => l.id === id);

function lessonText(l) {
  return l ? `${formatDate(l.date)} ${formatTimeRange(l.start, l.end)} ${l.subject}` : "（這堂課已被刪除）";
}

async function reload() {
  [lessons, requests] = await Promise.all([familyLessons(me, { from: recentFrom() }), familyDocs(me, "requests")]);
  lessons = await addMissingLessons(lessons, requests.map((r) => r.lessonId)); // 較早的申請指到的課
  render();
}

function render() {
  renderLeaveForm();
  renderList();
}

// 共用：送出申請（欄位必須和規則的檢查一致）
async function submitRequest(extra) {
  const c = child();
  await addDoc(collection(db, "requests"), {
    studentId: c.id,
    parentUid: c.parentUid,
    studentUid: c.studentUid ?? null,
    createdBy: me.uid,
    status: me.role === "student" ? "pending_parent" : "pending_teacher",
    createdAt: serverTimestamp(),
    ...extra,
  });
}

function showError(box, text) {
  box.textContent = text;
  box.hidden = false;
}

// ---------- 申請請假 ----------
function renderLeaveForm() {
  const today = todayStr();
  // 已經有審核中或已核准請假申請的課，不再列出
  const taken = new Set(requests
    .filter((r) => r.type === "leave" && (isPending(r.status) || r.status === "approved"))
    .map((r) => r.lessonId));
  const options = lessons
    .filter((l) => l.studentId === childId && l.status === "scheduled" && l.date >= today && !taken.has(l.id))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  $("leave-lesson").replaceChildren(
    el("option", { value: "", text: options.length ? "請選擇" : "目前沒有可以請假的課" }),
    ...options.map((l) => el("option", { value: l.id, text: lessonText(l) })),
  );
  $("leave-save").disabled = options.length === 0;
  $("leave-hint").textContent = me.role === "student"
    ? "送出後會先請家長同意，家長同意後再由老師審核。"
    : "送出後由老師審核，核准後那堂課會標示為請假。";
}

$("leave-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorBox = $("leave-error");
  errorBox.hidden = true;
  const lesson = lessonById($("leave-lesson").value);
  const reason = $("leave-reason").value.trim();
  if (!lesson) return showError(errorBox, "請選擇要請假的課。");
  if (!reason) return showError(errorBox, "請填寫請假原因，讓老師了解狀況。");

  const save = $("leave-save");
  save.disabled = true;
  try {
    await submitRequest({ type: "leave", lessonId: lesson.id, reason });
    $("leave-reason").value = "";
    showMessage(me.role === "student" ? "已送出，等待家長同意" : "已送出，等待老師審核", "success");
    await reload();
  } catch (err) {
    showError(errorBox, errorMessage(err));
  } finally {
    save.disabled = false;
  }
});

// ---------- 申請紀錄 ----------
function renderList() {
  const mine = requests
    .filter((r) => r.studentId === childId)
    .sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
  $("request-list").replaceChildren(
    ...(mine.length ? mine.map(requestCard) : [el("p", { class: "muted", text: "還沒有申請紀錄。" })]),
  );
}

function requestCard(r) {
  const c = child();
  const byParent = r.createdBy === c.parentUid;
  const isParent = me.role === "parent";
  const actions = [];

  // 家長：同意或不同意學生的申請
  if (isParent && r.status === "pending_parent") {
    actions.push(
      actionBtn("不同意", "btn small danger", () => setStatus(r, "rejected", "已退回孩子的申請")),
      actionBtn("同意，送老師審核", "btn small primary-outline", () => setStatus(r, "pending_teacher", "已同意，等待老師審核")),
    );
  }
  // 撤回：家長可撤回孩子的申請；學生只能撤回自己送出的
  if (isPending(r.status) && (isParent || r.createdBy === me.uid)) {
    actions.unshift(actionBtn("撤回", "btn small", () => {
      if (confirm("確定撤回這個申請嗎？")) setStatus(r, "cancelled", "已撤回申請");
    }));
  }

  const what = lessonText(lessonById(r.lessonId));
  return el("article", { class: `card lesson${r.status === "pending_parent" && isParent ? " unread" : ""}` }, [
    el("div", { class: "lesson-head" }, [
      el("strong", { text: `${REQUEST_TYPE[r.type] ?? r.type}｜${what}` }),
      el("span", { class: `badge req-${r.status}`, text: REQUEST_STATUS[r.status] ?? r.status }),
    ]),
    el("p", { class: "pre", text: `原因：${r.reason}` }),
    el("p", {
      class: "muted small",
      text: `由${byParent ? "家長" : "學生"}送出${r.createdAt ? `・${formatDateTime(r.createdAt)}` : ""}`,
    }),
    r.teacherNote ? el("p", { class: "notice small pre", text: `老師說明：${r.teacherNote}` }) : "",
    actions.length ? el("div", { class: "actions" }, actions) : "",
  ]);
}

function actionBtn(text, cls, onClick) {
  const btn = el("button", { type: "button", class: cls, text });
  btn.addEventListener("click", onClick);
  return btn;
}

async function setStatus(r, status, message) {
  try {
    await updateDoc(doc(db, "requests", r.id), { status }); // 規則只允許家長、學生改 status 這一個欄位
    showMessage(message, "success");
    await reload();
  } catch (err) {
    showMessage(errorMessage(err), "error");
  }
}

me = await requireRole(["parent", "student"]);
if (me) {
  renderNav(me);
  try {
    children = await loadChildren(me);
    if (children.length === 0) {
      statusEl.textContent = "還沒有綁定的學生資料，請聯絡老師。";
    } else {
      childId = childSwitcher($("child-switch"), children, (id) => { childId = id; render(); });
      statusEl.hidden = true;
      $("content").hidden = false;
      await reload();
    }
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}
