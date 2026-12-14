// 老師：排課、編輯課程、填寫課後報告
import {
  db, collection, doc, getDocs, updateDoc, deleteDoc, query, where, writeBatch, deleteField,
} from "../../firebase.js";
import { requireRole } from "../../auth.js";
import { noticeData, newNoticeRef } from "../../notices.js";
import {
  renderNav, showMessage, errorMessage, el, todayStr, formatDate, formatTimeRange,
  addDays, monthRange, shiftMonth, formatMonth, lineButton,
} from "../../ui.js";
import {
  subjectsOf, money, LESSON_STATUS, LESSON_KIND, TEACHER_REACTIONS, reactionFor, movedLabel,
} from "../../data.js";

// ---------- 畫面元素 ----------
const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const listEl = $("list");
const summaryEl = $("summary");
const monthLabel = $("month-label");
const filterStudent = $("filter-student");

const lessonDialog = $("lesson-dialog");
const lessonForm = $("lesson-form");
const lessonTitle = $("lesson-dialog-title");
const lStudent = $("l-student");
const lSubject = $("l-subject");
const lFee = $("l-fee");
const lDate = $("l-date");
const lStart = $("l-start");
const lEnd = $("l-end");
const lKind = $("l-kind");

const lRepeat = $("l-repeat");
const repeatField = $("repeat-field");
const notifyField = $("notify-field");
const lNotify = $("l-notify");
const lessonError = $("lesson-form-error");
const lessonSave = $("lesson-save");

const feedbackDialog = $("feedback-dialog");
const fbSub = $("fb-sub");
const fbText = $("fb-text");
const fbEmojis = $("fb-emojis");

const reportDialog = $("report-dialog");
const reportForm = $("report-form");
const reportTitle = $("report-title");
const reportSub = $("report-sub");
const rStatus = $("r-status");
const rReport = $("r-report");
const rHomework = $("r-homework");
const parentBox = $("parent-box");
const reportError = $("report-form-error");
const reportSave = $("report-save");

// ---------- 資料 ----------
let month = todayStr().slice(0, 7); // 目前顯示的月份 "YYYY-MM"
let students = new Map();           // id → 學生資料
let lessons = [];                   // 目前月份的課
let editing = null;                 // 正在編輯的課；新增時為 null
let reporting = null;               // 正在填報告的課

document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => btn.closest("dialog").close());
});

function showError(box, text) {
  box.textContent = text;
  box.hidden = false;
}

function studentName(id) {
  return students.get(id)?.name ?? "（已刪除的學生）";
}

// ---------- 載入 ----------
async function loadStudents() {
  const snap = await getDocs(collection(db, "students"));
  students = new Map(
    snap.docs
      .map((d) => [d.id, { id: d.id, ...d.data() }])
      .sort((a, b) => a[1].name.localeCompare(b[1].name, "zh-Hant")),
  );
  filterStudent.replaceChildren(
    el("option", { value: "", text: "全部學生" }),
    ...[...students.values()].map((s) => el("option", { value: s.id, text: s.name })),
  );
}

// 查某段日期內的所有課（只用 date 一個欄位做範圍查詢，不需要複合索引）
async function fetchLessons(first, last) {
  const snap = await getDocs(query(
    collection(db, "lessons"),
    where("date", ">=", first),
    where("date", "<=", last),
  ));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function loadMonth() {
  monthLabel.textContent = formatMonth(month);
  statusEl.textContent = "載入中…";
  statusEl.className = "muted";
  statusEl.hidden = false;
  try {
    const { first, last } = monthRange(month);
    lessons = await fetchLessons(first, last);
    render();
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}

// ---------- 列表 ----------
function render() {
  const filter = filterStudent.value;
  const shown = lessons
    .filter((l) => !filter || l.studentId === filter)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  const done = shown.filter((l) => l.status === "done");
  const income = done.reduce((sum, l) => sum + (Number(l.fee) || 0), 0);
  const count = (status) => shown.filter((l) => l.status === status).length;
  summaryEl.textContent = `本月 ${shown.length} 堂，已上課 ${done.length} 堂（上課收入 ${money(income)}），請假 ${count("leave")} 堂，停課 ${count("cancelled")} 堂`;

  if (shown.length === 0) {
    statusEl.textContent = "這個月還沒有排課。";
    statusEl.hidden = false;
    listEl.replaceChildren();
    return;
  }
  statusEl.hidden = true;

  // 依日期分組
  const byDate = new Map();
  for (const l of shown) {
    if (!byDate.has(l.date)) byDate.set(l.date, []);
    byDate.get(l.date).push(l);
  }
  const today = todayStr();
  listEl.replaceChildren(
    ...[...byDate.entries()].map(([date, items]) =>
      el("section", { class: `day${date === today ? " today" : ""}` }, [
        el("h2", { class: "day-title", text: formatDate(date) + (date === today ? "　今天" : "") }),
        ...items.map(lessonCard),
      ]),
    ),
  );
}

function badge(text, type) {
  return el("span", { class: `badge ${type}`, text });
}

function lessonCard(l) {
  const reportBtn = el("button", { type: "button", class: "btn small", text: "課後報告" });
  reportBtn.addEventListener("click", () => openReport(l));
  const editBtn = el("button", { type: "button", class: "btn small", text: "編輯" });
  editBtn.addEventListener("click", () => openLessonDialog(l));
  const delBtn = el("button", { type: "button", class: "btn small danger", text: "刪除" });
  delBtn.addEventListener("click", () => removeLesson(l));

  const badges = [badge(LESSON_STATUS[l.status] ?? l.status, `status-${l.status}`)];
  if (l.kind && l.kind !== "regular") badges.push(badge(LESSON_KIND[l.kind], "kind"));
  if (l.movedFrom) badges.push(badge(movedLabel(l, formatDate), "moved"));
  if (l.status === "done" && l.report) badges.push(badge(l.parentRead ? "家長已讀" : "家長未讀", l.parentRead ? "ok" : "muted"));
  if (l.parentFeedback) {
    // 可以點的「家長回饋」標籤：已回應顯示 emoji，未回應用醒目顏色提醒
    const reaction = reactionFor(l);
    const fbBtn = el("button", {
      type: "button",
      class: `badge badge-btn ${reaction ? "info" : "attention"}`,
      text: reaction ? `💬 家長回饋　${reaction}` : "💬 家長回饋（未回應）",
      title: "查看家長回饋",
    });
    fbBtn.addEventListener("click", () => openFeedback(l));
    badges.push(fbBtn);
  }

  return el("article", { class: "card lesson" }, [
    el("div", { class: "lesson-head" }, [
      el("strong", { text: `${formatTimeRange(l.start, l.end)}　${studentName(l.studentId)}・${l.subject}` }),
      el("span", { class: "muted small", text: money(l.fee) }),
    ]),
    el("div", { class: "badges" }, badges),
    l.report ? el("p", { class: "lesson-report", text: l.report }) : "",
    el("div", { class: "actions" }, [...lineButtons(l), delBtn, editBtn, reportBtn]),
  ]);
}

// 複製成 LINE 訊息：上完課、有寫報告的課，可以複製課後報告
function lineButtons(l) {
  const head = `${studentName(l.studentId)} ${formatDate(l.date)} ${formatTimeRange(l.start, l.end)} ${l.subject}`;
  if (l.status === "done" && l.report) {
    return [lineButton(() => [
      `【課後報告】${head}`,
      `上課內容：${l.report}`,
      l.homework ? `作業：${l.homework}` : "",
    ].filter(Boolean).join("\n"))];
  }
  return [];
}

// ---------- 排課 / 編輯 ----------
function fillStudentOptions() {
  lStudent.replaceChildren(
    el("option", { value: "", text: "請選擇學生" }),
    ...[...students.values()].map((s) => {
      const hasSubjects = subjectsOf(s).length > 0;
      const opt = el("option", { value: s.id, text: hasSubjects ? s.name : `${s.name}（沒有上課科目）` });
      if (!hasSubjects) opt.disabled = true;
      return opt;
    }),
  );
}

function fillSubjectOptions(selected) {
  const student = students.get(lStudent.value);
  const subjects = student ? subjectsOf(student) : [];
  lSubject.replaceChildren(...subjects.map((s) => el("option", { value: s.name, text: `${s.name}（${money(s.fee)}）` })));
  // 編輯舊課時，科目可能已從學生資料中移除，仍保留顯示
  if (selected && !subjects.some((s) => s.name === selected)) {
    lSubject.append(el("option", { value: selected, text: `${selected}（已不在科目清單）` }));
  }
  if (selected) lSubject.value = selected;
}

function feeForSelectedSubject() {
  const student = students.get(lStudent.value);
  const sub = student ? subjectsOf(student).find((s) => s.name === lSubject.value) : null;
  return sub ? sub.fee : "";
}

lStudent.addEventListener("change", () => {
  fillSubjectOptions();
  lFee.value = feeForSelectedSubject();
});
lSubject.addEventListener("change", () => {
  lFee.value = feeForSelectedSubject();
});
// 開始時間改了，結束時間自動往後推 90 分鐘（方便輸入）
lStart.addEventListener("change", () => {
  if (!lStart.value || editing) return;
  const [h, m] = lStart.value.split(":").map(Number);
  const end = h * 60 + m + 90;
  if (end < 24 * 60) lEnd.value = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
});

function openLessonDialog(lesson = null) {
  editing = lesson;
  lessonTitle.textContent = lesson ? "編輯課程" : "排課";
  fillStudentOptions();
  lStudent.value = lesson?.studentId ?? (filterStudent.value || "");
  fillSubjectOptions(lesson?.subject);
  lFee.value = lesson ? lesson.fee : feeForSelectedSubject();

  lDate.value = lesson?.date ?? todayStr();
  lStart.value = lesson?.start ?? "";
  lEnd.value = lesson?.end ?? "";
  lKind.value = lesson?.kind ?? "regular";
  lRepeat.value = "1";
  repeatField.hidden = Boolean(lesson); // 編輯時不能重複排
  notifyField.hidden = !lesson;         // 只有編輯（調課）時才需要通知
  lNotify.checked = true;
  lessonError.hidden = true;
  lessonDialog.showModal();
}

// 兩段時間是否重疊（同一天）
function overlaps(a, b) {
  return a.date === b.date && a.start < b.end && b.start < a.end;
}

lessonForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  lessonError.hidden = true;

  const student = students.get(lStudent.value);
  const fee = Number(lFee.value);
  if (!student) return showError(lessonError, "請選擇學生。");
  if (!lSubject.value) return showError(lessonError, "請選擇科目。");
  if (lFee.value === "" || !Number.isInteger(fee) || fee < 0) return showError(lessonError, "學費請填 0 以上的整數。");
  if (!lDate.value || !lStart.value || !lEnd.value) return showError(lessonError, "請填寫日期與上課時間。");
  if (lEnd.value <= lStart.value) return showError(lessonError, "結束時間要晚於開始時間。");

  const repeat = editing ? 1 : Number(lRepeat.value);
  const dates = Array.from({ length: repeat }, (_, i) => addDays(lDate.value, i * 7));
  const base = {
    studentId: student.id,
    parentUid: student.parentUid,          // 重複存放，讓規則與查詢簡單
    studentUid: student.studentUid ?? null,
    start: lStart.value,
    end: lEnd.value,
    subject: lSubject.value,
    fee,                                   // 這堂課的學費快照
    kind: lKind.value,
  };

  lessonSave.disabled = true;
  try {
    // 衝堂檢查：老師只有一位，任何時間重疊的課都算衝堂（請假的課不算）
    const existing = await fetchLessons(dates[0], dates[dates.length - 1]);
    const conflicts = dates.flatMap((date) =>
      existing.filter((l) => l.id !== editing?.id && l.status !== "leave" && l.status !== "cancelled"
        && overlaps({ date, start: base.start, end: base.end }, l)),
    );
    if (conflicts.length > 0) {
      const list = conflicts.slice(0, 3)
        .map((c) => `${formatDate(c.date)} ${formatTimeRange(c.start, c.end)} ${studentName(c.studentId)}`).join("、");
      const more = conflicts.length > 3 ? ` 等 ${conflicts.length} 堂` : "";
      if (!confirm(`和已排的課時間重疊：${list}${more}。\n確定還是要排嗎？`)) return;
    }

    if (editing) {
      const moved = editing.date !== lDate.value || editing.start !== base.start || editing.end !== base.end;
      const batch = writeBatch(db);
      const update = { ...base, date: lDate.value };
      if (moved) {
        // 記下「最早的原始時間」；調了好幾次也只記第一次的。改回原時間就清除標示。
        const origin = editing.movedFrom ?? { date: editing.date, start: editing.start, end: editing.end };
        const backToOrigin = origin.date === lDate.value && origin.start === base.start && origin.end === base.end;
        update.movedFrom = backToOrigin ? deleteField() : origin;
      }
      batch.update(doc(db, "lessons", editing.id), update);
      // 調課：改了日期或時間，就同時發通知（老師應已先和家長、學生聯絡好）
      if (moved && lNotify.checked && editing.status === "scheduled") {
        batch.set(newNoticeRef(), noticeData(student, {
          kind: "reschedule",
          title: `課程異動：${formatDate(editing.date)} ${formatTimeRange(editing.start, editing.end)} → ${formatDate(lDate.value)} ${formatTimeRange(base.start, base.end)}`,
          body: `${base.subject}課改到 ${formatDate(lDate.value)} ${formatTimeRange(base.start, base.end)}，請留意新的上課時間。`,
        }));
      }
      await batch.commit();
      showMessage(moved && lNotify.checked ? "已調課，並通知家長與學生" : "已更新課程", "success");
    } else {
      const batch = writeBatch(db); // 重複排課一次寫入
      for (const date of dates) {
        batch.set(doc(collection(db, "lessons")), {
          ...base,
          date,
          status: "scheduled",
          report: "",
          homework: "",
          parentRead: false,
          parentFeedback: "",
          teacherReaction: "",
          reactedFeedback: "",
        });
      }
      await batch.commit();
      showMessage(repeat > 1 ? `已排好 ${repeat} 堂課（每週一次）` : "已排課", "success");
    }
    lessonDialog.close();
    await loadMonth();
  } catch (err) {
    showError(lessonError, errorMessage(err));
  } finally {
    lessonSave.disabled = false;
  }
});

async function removeLesson(l) {
  if (!confirm(`確定刪除 ${formatDate(l.date)} ${formatTimeRange(l.start, l.end)} ${studentName(l.studentId)} 的課嗎？\n刪除後無法復原。學生請假請改用「課後報告」把狀態設為請假。`)) return;
  try {
    await deleteDoc(doc(db, "lessons", l.id));
    showMessage("已刪除課程", "success");
    await loadMonth();
  } catch (err) {
    showMessage(errorMessage(err), "error");
  }
}

// ---------- 家長回饋與 emoji 回應 ----------
let feedbackLesson = null;

function renderEmojis() {
  const current = reactionFor(feedbackLesson);
  fbEmojis.replaceChildren(...TEACHER_REACTIONS.map((emoji) => {
    const btn = el("button", {
      type: "button",
      class: `emoji-btn${emoji === current ? " selected" : ""}`,
      text: emoji,
      "aria-pressed": String(emoji === current),
      "aria-label": `用 ${emoji} 回應`,
    });
    btn.addEventListener("click", () => react(emoji === current ? "" : emoji));
    return btn;
  }));
}

function openFeedback(l) {
  feedbackLesson = l;
  fbSub.textContent = `${studentName(l.studentId)}・${formatDate(l.date)} ${l.subject}`;
  fbText.textContent = l.parentFeedback;
  renderEmojis();
  feedbackDialog.showModal();
}

async function react(emoji) {
  const l = feedbackLesson;
  const update = { teacherReaction: emoji, reactedFeedback: emoji ? l.parentFeedback : "" };
  fbEmojis.querySelectorAll("button").forEach((b) => { b.disabled = true; });
  try {
    await updateDoc(doc(db, "lessons", l.id), update);
    Object.assign(l, update);
    renderEmojis();
    render(); // 更新列表上的標籤
    showMessage(emoji ? `已用 ${emoji} 回應家長` : "已取消回應", "success");
  } catch (err) {
    showMessage(errorMessage(err), "error");
    renderEmojis();
  }
}

// ---------- 課後報告 ----------
function openReport(l) {
  reporting = l;
  reportTitle.textContent = `課後報告：${studentName(l.studentId)}`;
  reportSub.textContent = `${formatDate(l.date)} ${formatTimeRange(l.start, l.end)}・${l.subject}`;
  // 報告通常在上完課後填，預設把狀態帶成「已上課」
  rStatus.value = l.status === "scheduled" && l.date <= todayStr() ? "done" : l.status;
  rReport.value = l.report ?? "";
  updateReportLabel();
  rHomework.value = l.homework ?? "";

  const parentLines = [];
  if (l.parentRead) parentLines.push("✅ 家長已讀");
  if (l.parentFeedback) {
    const reaction = reactionFor(l);
    parentLines.push(`💬 家長回饋：${l.parentFeedback}${reaction ? `　（已回應 ${reaction}）` : ""}`);
  }
  parentBox.textContent = parentLines.join("\n");
  parentBox.hidden = parentLines.length === 0;

  reportError.hidden = true;
  reportDialog.showModal();
}

// 停課時，內容欄改成填寫停課原因（會放進通知裡）
function updateReportLabel() {
  const cancelled = rStatus.value === "cancelled";
  $("r-report-label").textContent = cancelled
    ? "停課原因（會寫在給家長與學生的通知裡，可空白）"
    : "上課內容與進度（家長、學生看得到）";
  rReport.placeholder = cancelled
    ? "例：老師身體不適，這週暫停一次。"
    : "例：講解二元一次方程式的代入消去法，小明已能獨立完成課本例題。";
  $("r-homework-field").hidden = cancelled; // 停課不需要作業欄
}
rStatus.addEventListener("change", updateReportLabel);

reportForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  reportError.hidden = true;
  const report = rReport.value.trim();
  const homework = rHomework.value.trim();
  if (rStatus.value === "done" && !report) {
    return showError(reportError, "狀態是「已上課」時，請填寫上課內容，家長才看得到進度。");
  }

  const update = { status: rStatus.value, report, homework };
  // 報告或作業有改，就重設「家長已讀」
  if (report !== (reporting.report ?? "") || homework !== (reporting.homework ?? "")) {
    update.parentRead = false;
  }

  const cancelling = rStatus.value === "cancelled" && reporting.status !== "cancelled";
  if (cancelling && !confirm("確定把這堂課設為「老師停課」嗎？會自動通知家長與學生，這堂課不計費。")) return;

  reportSave.disabled = true;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "lessons", reporting.id), update);
    if (cancelling) {
      const student = students.get(reporting.studentId);
      batch.set(newNoticeRef(), noticeData(student, {
        kind: "cancel",
        title: `停課：${formatDate(reporting.date)} ${formatTimeRange(reporting.start, reporting.end)} ${reporting.subject}`,
        body: (report ? `${report}\n` : "") + "補課時間老師會再與您聯絡。",
      }));
    }
    await batch.commit();
    showMessage(cancelling ? "已設為停課，並通知家長與學生" : "已儲存課後報告", "success");
    reportDialog.close();
    await loadMonth();
  } catch (err) {
    showError(reportError, errorMessage(err));
  } finally {
    reportSave.disabled = false;
  }
});

// ---------- 月份與篩選 ----------
$("prev-month").addEventListener("click", () => { month = shiftMonth(month, -1); loadMonth(); });
$("next-month").addEventListener("click", () => { month = shiftMonth(month, 1); loadMonth(); });
$("this-month").addEventListener("click", () => { month = todayStr().slice(0, 7); loadMonth(); });
filterStudent.addEventListener("change", render);
$("add-btn").addEventListener("click", () => openLessonDialog());

// ---------- 開始 ----------
const me = await requireRole(["teacher"]);
if (me) {
  renderNav(me);
  try {
    await loadStudents();
    await loadMonth();
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}
