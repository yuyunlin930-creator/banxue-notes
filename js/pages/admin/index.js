// 老師：後台總覽（待辦、今天的課、發布通知、通知已讀狀況）
import { db, collection, doc, getDocs, deleteDoc, writeBatch, query, where, Timestamp } from "../../firebase.js";
import { recentFrom } from "../../family.js";
import { requireRole } from "../../auth.js";
import {
  renderNav, showMessage, errorMessage, el, todayStr, formatDate, formatTimeRange, formatDateTime, lineButton,
} from "../../ui.js";
import { reactionFor, NOTICE_KIND, NOTICE_AUDIENCE, LESSON_STATUS } from "../../data.js";
import { noticeData, newNoticeRef } from "../../notices.js";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");

let students = new Map();
let lessons = [];
let requests = [];
let notices = [];

async function load() {
  try {
    // 課與通知只讀最近兩個月（置頂通知不論多久都讀），資料再多也不會越來越慢；舊資料沒有刪除
    const since = recentFrom();
    const [s, l, r, n, pinned] = await Promise.all([
      getDocs(collection(db, "students")),
      getDocs(query(collection(db, "lessons"), where("date", ">=", since))),
      getDocs(collection(db, "requests")),
      getDocs(query(collection(db, "notices"), where("createdAt", ">=", Timestamp.fromDate(new Date(`${since}T00:00:00+08:00`))))),
      getDocs(query(collection(db, "notices"), where("pinned", "==", true))),
    ]);
    students = new Map(s.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    lessons = l.docs.map((d) => ({ id: d.id, ...d.data() }));
    requests = r.docs.map((d) => ({ id: d.id, ...d.data() }));
    const noticeMap = new Map([...n.docs, ...pinned.docs].map((d) => [d.id, { id: d.id, ...d.data() }]));
    notices = [...noticeMap.values()];
    statusEl.hidden = true;
    renderTodos();
    renderToday();
    renderStudentChecks();
    renderSent();
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}

const nameOf = (studentId) => students.get(studentId)?.name ?? "（已刪除的學生）";

// ---------- 待辦（從資料狀態即時算出來，不另外存） ----------
function todoItem(text, href, linkText) {
  return el("div", { class: "todo-item" }, [
    el("span", { text }),
    el("a", { href, class: "btn small", text: linkText }),
  ]);
}

function renderTodos() {
  const items = [];
  const pending = requests.filter((r) => r.status === "pending_teacher");
  if (pending.length) items.push(todoItem(`🙋 有 ${pending.length} 筆申請等您審核`, "requests.html", "去審核"));

  const feedback = lessons.filter((l) => l.parentFeedback && !reactionFor(l))
    .sort((a, b) => b.date.localeCompare(a.date));
  for (const l of feedback.slice(0, 5)) {
    items.push(todoItem(`💬 ${nameOf(l.studentId)}的家長回饋了 ${formatDate(l.date)} ${l.subject}：「${l.parentFeedback.slice(0, 20)}${l.parentFeedback.length > 20 ? "…" : ""}」`, "lessons.html", "去回應"));
  }

  const today = todayStr();
  const noReport = lessons.filter((l) => l.status === "scheduled" && l.date < today);
  if (noReport.length) items.push(todoItem(`📝 有 ${noReport.length} 堂已過日期的課還沒填課後報告`, "lessons.html", "去填寫"));

  $("todo-list").replaceChildren(...(items.length ? items : [el("p", { class: "muted", text: "目前沒有待處理的事 👍" })]));
}

function renderToday() {
  const today = todayStr();
  const list = lessons.filter((l) => l.date === today).sort((a, b) => a.start.localeCompare(b.start));
  $("today-list").replaceChildren(...(list.length
    ? list.map((l) => el("div", { class: "todo-item" }, [
        el("span", { text: `${formatTimeRange(l.start, l.end)}　${nameOf(l.studentId)}・${l.subject}` }),
        el("span", { class: `badge status-${l.status}`, text: LESSON_STATUS[l.status] }),
      ]))
    : [el("p", { class: "muted", text: "今天沒有課。" })]));
}

// ---------- 發布通知 ----------
function renderStudentChecks() {
  const sorted = [...students.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
  $("n-students").replaceChildren(...sorted.map((s) =>
    el("label", { class: "check" }, [
      el("input", { type: "checkbox", value: s.id, class: "n-student" }),
      document.createTextNode(` ${s.name}`),
    ])));
}

$("n-all").addEventListener("change", (e) => {
  document.querySelectorAll(".n-student").forEach((box) => { box.checked = e.target.checked; });
});

$("notice-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorBox = $("notice-error");
  errorBox.hidden = true;
  const ids = [...document.querySelectorAll(".n-student:checked")].map((b) => b.value);
  const audience = document.querySelector("input[name=n-audience]:checked").value;
  const title = $("n-title").value.trim();
  const body = $("n-body").value.trim();
  const pinned = $("n-pinned").checked;
  const fail = (text) => { errorBox.textContent = text; errorBox.hidden = false; };
  if (ids.length === 0) return fail("請至少選一位學生。");
  if (!title) return fail("請填寫標題。");

  const save = $("notice-save");
  save.disabled = true;
  try {
    const batch = writeBatch(db); // 每位學生一筆，一次寫入
    for (const id of ids) batch.set(newNoticeRef(), noticeData(students.get(id), { kind: "manual", audience, title, body, pinned }));
    await batch.commit();
    $("n-title").value = "";
    $("n-body").value = "";
    document.querySelectorAll(".n-student, #n-all, #n-pinned").forEach((b) => { b.checked = false; });
    showMessage(`已發布給 ${ids.length} 位學生`, "success");
    await load();
  } catch (err) {
    fail(errorMessage(err));
  } finally {
    save.disabled = false;
  }
});

// ---------- 最近發出的通知與已讀狀況 ----------
function readMark(label, uid, notice) {
  if (!uid) return null;
  const read = Boolean(notice.readBy?.[uid]);
  return el("span", { class: `badge ${read ? "ok" : "muted"}`, text: `${label}${read ? "已讀" : "未讀"}` });
}

function renderSent() {
  // 置頂的排最前面，其餘依時間新到舊
  const list = [...notices]
    .sort((a, b) => (Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
      || ((b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)))
    .slice(0, 30);
  $("sent-list").replaceChildren(...(list.length ? list.map((n) => {
    const marks = [readMark("家長", n.parentUid, n)];
    if (n.audience === "all") marks.push(readMark("學生", n.studentUid, n));
    const del = el("button", { type: "button", class: "btn small danger", text: "刪除" });
    del.addEventListener("click", async () => {
      if (!confirm("確定刪除這則通知嗎？家長與學生將不會再看到。")) return;
      try {
        await deleteDoc(doc(db, "notices", n.id));
        showMessage("已刪除通知", "success");
        await load();
      } catch (err) {
        showMessage(errorMessage(err), "error");
      }
    });
    // 置頂 / 取消置頂：同一次發布（同標題、同時間）給多位學生的通知一起切換
    const pin = el("button", { type: "button", class: "btn small primary-outline", text: n.pinned ? "取消置頂" : "📌 置頂" });
    pin.addEventListener("click", async () => {
      const stamp = n.createdAt?.toMillis?.();
      const group = notices.filter((x) => x.id === n.id
        || (x.title === n.title && stamp && x.createdAt?.toMillis?.() === stamp));
      pin.disabled = true;
      try {
        const batch = writeBatch(db);
        for (const x of group) batch.update(doc(db, "notices", x.id), { pinned: !n.pinned });
        await batch.commit();
        showMessage(`${n.pinned ? "已取消置頂" : "已置頂"}（${group.length} 位學生）`, "success");
        await load();
      } catch (err) {
        pin.disabled = false;
        showMessage(errorMessage(err), "error");
      }
    });
    return el("li", { class: `record${n.pinned ? " notice-pinned" : ""}` }, [
      el("div", { class: "record-head" }, [
        el("strong", { text: `${n.pinned ? "📌 " : ""}${nameOf(n.studentId)}｜${n.title}` }),
        el("div", { class: "actions" }, [pin, del]),
      ]),
      el("p", { class: "muted small", text: `${NOTICE_KIND[n.kind] ?? "通知"}・${NOTICE_AUDIENCE[n.audience] ?? ""}・${formatDateTime(n.createdAt)}` }),
      n.body ? el("p", { class: "record-note", text: n.body }) : "",
      el("div", { class: "badges" }, marks.filter(Boolean)),
      el("div", { class: "actions" }, [
        lineButton(() => `【${NOTICE_KIND[n.kind] ?? "通知"}】${nameOf(n.studentId)}\n${n.title}${n.body ? `\n${n.body}` : ""}`),
      ]),
    ]);
  }) : [el("li", { class: "muted", text: "還沒有發過通知。" })]));
}

const me = await requireRole(["teacher"]);
if (me) {
  renderNav(me);
  $("greeting").textContent = `${me.name}，您好`;
  await load();
}
