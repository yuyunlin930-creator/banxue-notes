// 老師：審核請假申請
// 核准請假：申請 → approved、那堂課 → leave、發通知，用 writeBatch 一次寫入
import { db, collection, doc, getDocs, writeBatch, query, where } from "../../firebase.js";
import { recentFrom, addMissingLessons } from "../../family.js";
import { requireRole } from "../../auth.js";
import { noticeData, newNoticeRef } from "../../notices.js";
import {
  renderNav, showMessage, errorMessage, el, formatDate, formatTimeRange, formatDateTime,
} from "../../ui.js";
import { REQUEST_TYPE, REQUEST_STATUS, LESSON_STATUS } from "../../data.js";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const listEl = $("list");
const tabButtons = [...document.querySelectorAll("[data-tab]")];

let students = new Map();
let lessons = new Map();
let requests = [];
let tab = "pending_teacher";

async function load() {
  statusEl.textContent = "載入中…";
  statusEl.className = "muted";
  statusEl.hidden = false;
  try {
    // 課只讀最近兩個月；較早的申請指到的課再補讀
    const [studentSnap, lessonSnap, requestSnap] = await Promise.all([
      getDocs(collection(db, "students")),
      getDocs(query(collection(db, "lessons"), where("date", ">=", recentFrom()))),
      getDocs(collection(db, "requests")),
    ]);
    const toMap = (snap) => new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    students = toMap(studentSnap);
    requests = requestSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const all = await addMissingLessons(lessonSnap.docs.map((d) => ({ id: d.id, ...d.data() })), requests.map((r) => r.lessonId));
    lessons = new Map(all.map((l) => [l.id, l]));
    render();
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}

function render() {
  const counts = {
    pending_teacher: requests.filter((r) => r.status === "pending_teacher").length,
    pending_parent: requests.filter((r) => r.status === "pending_parent").length,
  };
  for (const btn of tabButtons) {
    const t = btn.dataset.tab;
    btn.setAttribute("aria-pressed", String(t === tab));
    const base = { pending_teacher: "待我審核", pending_parent: "待家長同意", done: "已處理" }[t];
    btn.textContent = counts[t] ? `${base}（${counts[t]}）` : base;
  }

  const shown = requests
    .filter((r) => (tab === "done" ? !["pending_teacher", "pending_parent"].includes(r.status) : r.status === tab))
    .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));

  if (shown.length === 0) {
    statusEl.textContent = { pending_teacher: "目前沒有待審核的申請 👍", pending_parent: "沒有等待家長同意的申請。", done: "還沒有處理過的申請。" }[tab];
    statusEl.className = "muted";
    statusEl.hidden = false;
    listEl.replaceChildren();
    return;
  }
  statusEl.hidden = true;
  listEl.replaceChildren(...shown.map(requestCard));
}

function lessonInfo(lesson) {
  return lesson ? `${formatDate(lesson.date)} ${formatTimeRange(lesson.start, lesson.end)} ${lesson.subject}` : "（這堂課已被刪除）";
}

function requestCard(r) {
  const student = students.get(r.studentId);
  const byParent = student && r.createdBy === student.parentUid;
  const lesson = lessons.get(r.lessonId);

  const nodes = [
    el("div", { class: "lesson-head" }, [
      el("strong", { text: `${REQUEST_TYPE[r.type] ?? r.type}｜${student?.name ?? "（已刪除的學生）"}` }),
      el("span", { class: `badge req-${r.status}`, text: REQUEST_STATUS[r.status] ?? r.status }),
    ]),
    el("p", { text: lessonInfo(lesson) }),
    el("p", { class: "pre", text: `原因：${r.reason}` }),
    el("p", { class: "muted small", text: `由${byParent ? "家長" : "學生"}送出${r.createdAt ? `・${formatDateTime(r.createdAt)}` : ""}` }),
  ];
  if (r.teacherNote) nodes.push(el("p", { class: "notice small pre", text: `我的說明：${r.teacherNote}` }));

  if (r.status === "pending_teacher") {
    if (lesson && lesson.status !== "scheduled") {
      nodes.push(el("p", { class: "notice error small", text: `注意：這堂課目前是「${LESSON_STATUS[lesson.status]}」，不是已排定。` }));
    }
    nodes.push(reviewForm(r, { student, lesson }));
  }
  return el("article", { class: `card lesson${r.status === "pending_teacher" ? " unread" : ""}` }, nodes);
}

function reviewForm(r, { student, lesson }) {
  const note = el("textarea", { rows: "2", maxlength: "500", placeholder: "給家長的說明（可空白），例：已收到，補課時間再跟您約。" });
  const rejectBtn = el("button", { type: "button", class: "btn small danger", text: "退回" });
  const approveBtn = el("button", { type: "button", class: "btn small primary-outline", text: "核准請假" });

  async function decide(approve) {
    if (!approve && !note.value.trim() && !confirm("沒有填寫說明，確定直接退回嗎？")) return;
    rejectBtn.disabled = approveBtn.disabled = true;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, "requests", r.id), {
        status: approve ? "approved" : "rejected",
        teacherNote: note.value.trim(),
      });
      if (approve && lesson) {
        batch.update(doc(db, "lessons", lesson.id), { status: "leave" }); // 同步把課設為請假（kind 不變）
      }
      // 審核結果自動通知家長與學生
      if (student) {
        batch.set(newNoticeRef(), noticeData(student, {
          kind: approve ? "leave_approved" : "leave_rejected",
          title: `${approve ? "請假已核准" : "請假未核准"}：${lessonInfo(lesson)}`,
          body: note.value.trim(),
        }));
      }
      await batch.commit();
      showMessage(approve ? "已核准，這堂課已標示為請假" : "已退回申請", "success");
      await load();
    } catch (err) {
      showMessage(errorMessage(err), "error");
      rejectBtn.disabled = approveBtn.disabled = false;
    }
  }
  rejectBtn.addEventListener("click", () => decide(false));
  approveBtn.addEventListener("click", () => decide(true));

  return el("div", { class: "feedback stack" }, [
    el("label", { text: "給家長的說明" }, [note]),
    el("div", { class: "actions" }, [rejectBtn, approveBtn]),
  ]);
}

for (const btn of tabButtons) {
  btn.addEventListener("click", () => { tab = btn.dataset.tab; render(); });
}

const me = await requireRole(["teacher"]);
if (me) {
  renderNav(me);
  await load();
}
