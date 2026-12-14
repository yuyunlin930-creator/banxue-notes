// 老師：學生管理（學生資料、多科目學費、進度規劃服務、帳號綁定、作文批改、學習紀錄）
import {
  db, collection, doc, getDocs, addDoc, updateDoc, deleteDoc, query, where, writeBatch, deleteField,
} from "../../firebase.js";
import { requireRole } from "../../auth.js";
import { renderNav, showMessage, errorMessage, el, todayStr, formatDate } from "../../ui.js";
import {
  subjectsOf, money, PLAN_TYPES, planLabel, ESSAY_FEE, parseCalendarId,
} from "../../data.js";

// ---------- 畫面元素 ----------
const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");

const studentDialog = document.getElementById("student-dialog");
const studentForm = document.getElementById("student-form");
const studentTitle = document.getElementById("student-dialog-title");
const fName = document.getElementById("f-name");
const fGrade = document.getElementById("f-grade");
const subjectRows = document.getElementById("subject-rows");
const fParent = document.getElementById("f-parent");
const fStudent = document.getElementById("f-student");
const pActive = document.getElementById("p-active");
const planFields = document.getElementById("plan-fields");
const pType = document.getElementById("p-type");
const pFee = document.getElementById("p-fee");
const pStart = document.getElementById("p-start");
const pEnd = document.getElementById("p-end");
const pCalendar = document.getElementById("p-calendar");
const studentError = document.getElementById("student-form-error");
const studentSave = document.getElementById("student-save");

const recordsDialog = document.getElementById("records-dialog");
const recordsTitle = document.getElementById("records-title");
const recordForm = document.getElementById("record-form");
const rDate = document.getElementById("r-date");
const rSubject = document.getElementById("r-subject");
const rScore = document.getElementById("r-score");
const rNote = document.getElementById("r-note");
const recordError = document.getElementById("record-form-error");
const recordSave = document.getElementById("record-save");
const recordList = document.getElementById("record-list");

const essaysDialog = document.getElementById("essays-dialog");
const essaysTitle = document.getElementById("essays-title");
const essayForm = document.getElementById("essay-form");
const eDate = document.getElementById("e-date");
const eTitle = document.getElementById("e-title");
const eNote = document.getElementById("e-note");
const essayError = document.getElementById("essay-form-error");
const essaySave = document.getElementById("essay-save");
const essayList = document.getElementById("essay-list");
document.getElementById("essays-fee-note").textContent =
  `作文為實體批改，這裡只記錄批改了哪幾篇。精改每篇 ${money(ESSAY_FEE)}，月底計入帳務；家長與學生看得到題目與評語。`;

// ---------- 資料 ----------
let users = new Map();     // uid → { name, email, role }
let students = [];         // [{ id, name, grade, subjects: [{ name, fee }], parentUid, studentUid }]
let editingId = null;      // 正在編輯的學生 id；新增時為 null
let recordsStudent = null; // 正在看學習紀錄的學生
let essaysStudent = null;  // 正在看作文批改的學生

// 對話框裡的「取消 / 關閉」按鈕
document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => btn.closest("dialog").close());
});

function showError(box, text) {
  box.textContent = text;
  box.hidden = false;
}

function accountLabel(uid) {
  if (!uid) return null;
  const user = users.get(uid);
  return user ? user.name : "（找不到這個帳號）";
}

// ---------- 載入與列表 ----------
async function loadAll() {
  statusEl.textContent = "載入中…";
  statusEl.className = "muted";
  statusEl.hidden = false;
  try {
    const [userSnap, studentSnap] = await Promise.all([
      getDocs(collection(db, "users")),
      getDocs(collection(db, "students")),
    ]);
    users = new Map(userSnap.docs.map((d) => [d.id, d.data()]));
    students = studentSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    renderList();
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}

function renderList() {
  if (students.length === 0) {
    statusEl.textContent = "還沒有學生，按「＋ 新增學生」開始。";
    statusEl.hidden = false;
    listEl.replaceChildren();
    return;
  }
  statusEl.hidden = true;
  listEl.replaceChildren(...students.map(studentCard));
}

function studentCard(s) {
  const editBtn = el("button", { type: "button", class: "btn small", text: "編輯" });
  editBtn.addEventListener("click", () => openStudentDialog(s));
  const recordsBtn = el("button", { type: "button", class: "btn small", text: "學習紀錄" });
  recordsBtn.addEventListener("click", () => openRecords(s));
  const essaysBtn = el("button", { type: "button", class: "btn small", text: "作文批改" });
  essaysBtn.addEventListener("click", () => openEssays(s));

  const subjects = subjectsOf(s);
  const subjectLines = subjects.length
    ? subjects.map((sub) => el("span", { class: "line", text: `${sub.name}　${money(sub.fee)} / 堂` }))
    : [el("span", { class: "line muted", text: "沒有上課" })];

  const planLines = s.plan
    ? [
        el("span", { class: "line", text: `${planLabel(s.plan)}　${money(s.plan.weeklyFee)} / 週` }),
        el("span", {
          class: "line muted small",
          text: `${s.plan.startDate} 起${s.plan.endDate ? `，至 ${s.plan.endDate}` : ""}　${s.plan.calendarId ? "📅 已連結日曆" : "⚠️ 尚未填日曆"}`,
        }),
      ]
    : [el("span", { class: "line muted", text: "沒有" })];

  return el("article", { class: "card stack" }, [
    el("div", {}, [
      el("h2", { class: "card-title", text: s.name }),
      s.grade ? el("p", { class: "muted small", text: s.grade }) : "",
    ]),
    el("dl", { class: "meta" }, [
      el("dt", { text: "科目" }),
      el("dd", {}, subjectLines),
      el("dt", { text: "進度規劃" }),
      el("dd", {}, planLines),
      el("dt", { text: "家長帳號" }),
      el("dd", { text: accountLabel(s.parentUid) ?? "未綁定" }),
      el("dt", { text: "學生帳號" }),
      el("dd", { text: accountLabel(s.studentUid) ?? "沒有帳號" }),
    ]),
    el("div", { class: "actions" }, [recordsBtn, essaysBtn, editBtn]),
  ]);
}

// ---------- 科目列（新增 / 編輯對話框裡） ----------
function addSubjectRow(name = "", fee = "") {
  const nameInput = el("input", {
    type: "text", class: "sub-name", maxlength: "20", placeholder: "科目，例：數學", "aria-label": "科目",
  });
  nameInput.value = name;
  const feeInput = el("input", {
    type: "number", class: "sub-fee", min: "0", step: "1", inputmode: "numeric",
    placeholder: "學費", "aria-label": "每堂學費",
  });
  feeInput.value = fee;
  const removeBtn = el("button", { type: "button", class: "btn small", text: "✕", "aria-label": "移除這個科目" });
  const row = el("div", { class: "subject-row" }, [nameInput, feeInput, removeBtn]);
  removeBtn.addEventListener("click", () => row.remove());
  subjectRows.append(row);
  return nameInput;
}

document.getElementById("add-subject").addEventListener("click", () => addSubjectRow().focus());

// 讀出對話框中的科目；有錯時回傳錯誤訊息字串
function readSubjects() {
  const rows = [...subjectRows.querySelectorAll(".subject-row")];
  const subjects = [];
  for (const row of rows) {
    const name = row.querySelector(".sub-name").value.trim();
    const feeText = row.querySelector(".sub-fee").value;
    if (!name && feeText === "") continue; // 整列空白就略過
    const fee = Number(feeText);
    if (!name) return "有科目沒有填名稱。";
    if (feeText === "" || !Number.isInteger(fee) || fee < 0) return `「${name}」的學費請填 0 以上的整數。`;
    if (subjects.some((s) => s.name === name)) return `科目「${name}」重複了。`;
    subjects.push({ name, fee });
  }
  return subjects; // 可以是空的（只買進度規劃或作文批改）
}

// ---------- 進度規劃服務（新增 / 編輯對話框裡） ----------
pType.replaceChildren(
  ...Object.entries(PLAN_TYPES).map(([value, t]) => el("option", { value, text: `${t.label}（${money(t.fee)} / 週）` })),
);

function updatePlanFee() {
  const t = PLAN_TYPES[pType.value];
  pFee.textContent = t ? `週費 ${money(t.fee)}，依開始日起每個週一計 1 週，每月最後一天結帳。` : "";
}
pType.addEventListener("change", updatePlanFee);
pActive.addEventListener("change", () => {
  planFields.hidden = !pActive.checked;
  if (pActive.checked && !pStart.value) pStart.value = todayStr();
});

function fillPlan(plan) {
  pActive.checked = Boolean(plan);
  planFields.hidden = !plan;
  pType.value = plan?.type ?? "cap";
  pStart.value = plan?.startDate ?? "";
  pEnd.value = plan?.endDate ?? "";
  pCalendar.value = plan?.calendarId ?? "";
  updatePlanFee();
}

// 讀出進度規劃設定；沒有購買回傳 null，有錯回傳錯誤訊息字串
function readPlan() {
  if (!pActive.checked) return null;
  const type = pType.value;
  if (!PLAN_TYPES[type]) return "請選擇進度規劃類型。";
  if (!pStart.value) return "請填寫進度規劃的開始日。";
  if (pEnd.value && pEnd.value < pStart.value) return "進度規劃的結束日不能早於開始日。";
  const calendarId = parseCalendarId(pCalendar.value);
  if (pCalendar.value.trim() && !calendarId) {
    return "看不懂這個日曆 ID，請貼「日曆 ID」（通常是 …@group.calendar.google.com 或 Gmail 地址）。";
  }
  return {
    type,
    weeklyFee: PLAN_TYPES[type].fee, // 週費快照
    startDate: pStart.value,
    endDate: pEnd.value,
    calendarId,
  };
}

// ---------- 新增 / 編輯學生 ----------
function fillAccountOptions(current) {
  const all = [...users.entries()].map(([uid, u]) => ({ uid, ...u }));
  const byName = (a, b) => a.name.localeCompare(b.name, "zh-Hant");

  const parents = all.filter((u) => u.role === "parent").sort(byName);
  fParent.replaceChildren(
    el("option", { value: "", text: "請選擇家長" }),
    ...parents.map((u) => el("option", { value: u.uid, text: `${u.name}（${u.email}）` })),
  );

  // 學生帳號一個只能綁一位學生：已被其他學生綁定的不列出
  const taken = new Set(students.filter((s) => s.id !== current?.id && s.studentUid).map((s) => s.studentUid));
  const studentAccounts = all.filter((u) => u.role === "student" && !taken.has(u.uid)).sort(byName);
  fStudent.replaceChildren(
    el("option", { value: "", text: "（沒有帳號）" }),
    ...studentAccounts.map((u) => el("option", { value: u.uid, text: `${u.name}（${u.email}）` })),
  );

  fParent.value = current?.parentUid ?? "";
  fStudent.value = current?.studentUid ?? "";
}

function openStudentDialog(student = null) {
  editingId = student?.id ?? null;
  studentTitle.textContent = student ? `編輯：${student.name}` : "新增學生";
  fName.value = student?.name ?? "";
  fGrade.value = student?.grade ?? "";
  subjectRows.replaceChildren();
  const subjects = student ? subjectsOf(student) : [];
  if (subjects.length) subjects.forEach((s) => addSubjectRow(s.name, s.fee));
  else addSubjectRow();
  fillPlan(student?.plan ?? null);
  fillAccountOptions(student);
  studentError.hidden = true;
  studentDialog.showModal();
  fName.focus();
}

// 綁定的帳號改變時，這位學生已有的課、申請、帳務也要一起更新 parentUid / studentUid，
// 否則新綁定的家長會看不到舊資料（這些 collection 有重複存放這兩個欄位）。
async function updateWithRelated(id, data) {
  const byStudent = (name) => getDocs(query(collection(db, name), where("studentId", "==", id)));
  const [lessons, requests, essays, notices, payments] = await Promise.all([
    byStudent("lessons"), byStudent("requests"), byStudent("essays"), byStudent("notices"), byStudent("payments"),
  ]);
  const batch = writeBatch(db);
  batch.update(doc(db, "students", id), data);
  for (const d of [...lessons.docs, ...requests.docs, ...essays.docs, ...notices.docs]) {
    batch.update(d.ref, { parentUid: data.parentUid, studentUid: data.studentUid });
  }
  for (const d of payments.docs) {
    batch.update(d.ref, { parentUid: data.parentUid });
  }
  await batch.commit(); // 一次寫入：要嘛全部成功，要嘛全部失敗
  return lessons.size + requests.size + essays.size + notices.size + payments.size;
}

studentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  studentError.hidden = true;

  const subjects = readSubjects();
  const plan = readPlan();
  const data = {
    name: fName.value.trim(),
    grade: fGrade.value.trim(),
    subjects,
    plan,
    parentUid: fParent.value,
    studentUid: fStudent.value || null,
  };

  if (!data.name) return showError(studentError, "請填寫姓名。");
  if (typeof subjects === "string") return showError(studentError, subjects);
  if (typeof plan === "string") return showError(studentError, plan);
  if (!data.parentUid) return showError(studentError, "請選擇家長帳號。");

  studentSave.disabled = true;
  try {
    if (!editingId) {
      await addDoc(collection(db, "students"), data);
      showMessage(`已新增學生「${data.name}」`, "success");
    } else {
      // 順便移除舊格式的欄位（單一科目時代留下的）
      const update = { ...data, subject: deleteField(), feePerLesson: deleteField() };
      const old = students.find((s) => s.id === editingId);
      const bindingChanged = old.parentUid !== data.parentUid || (old.studentUid ?? null) !== data.studentUid;
      if (bindingChanged) {
        const count = await updateWithRelated(editingId, update);
        showMessage(`已更新，並同步 ${count} 筆相關資料的帳號綁定`, "success");
      } else {
        await updateDoc(doc(db, "students", editingId), update);
        showMessage("已更新學生資料", "success");
      }
    }
    studentDialog.close();
    await loadAll();
  } catch (err) {
    showError(studentError, errorMessage(err));
  } finally {
    studentSave.disabled = false;
  }
});

// ---------- 作文批改 ----------
async function openEssays(student) {
  essaysStudent = student;
  essaysTitle.textContent = `${student.name} 的作文批改`;
  eDate.value = todayStr();
  eTitle.value = "";
  eNote.value = "";
  essayError.hidden = true;
  essaysDialog.showModal();
  await loadEssays();
}

async function loadEssays() {
  essayList.replaceChildren(el("li", { class: "muted", text: "載入中…" }));
  try {
    const snap = await getDocs(query(collection(db, "essays"), where("studentId", "==", essaysStudent.id)));
    const items = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => b.date.localeCompare(a.date));
    essayList.replaceChildren(
      ...(items.length ? items.map(essayItem) : [el("li", { class: "muted", text: "還沒有批改紀錄。" })]),
    );
  } catch (err) {
    essayList.replaceChildren(el("li", { class: "notice error", text: errorMessage(err) }));
  }
}

function essayItem(e) {
  const delBtn = el("button", { type: "button", class: "btn small danger", text: "刪除" });
  delBtn.addEventListener("click", async () => {
    if (!confirm(`確定刪除「${e.title}」的批改紀錄嗎？如果這個月已結帳，記得一併修改帳務。`)) return;
    try {
      await deleteDoc(doc(db, "essays", e.id));
      showMessage("已刪除批改紀錄", "success");
      await loadEssays();
    } catch (err) {
      showMessage(errorMessage(err), "error");
    }
  });
  return el("li", { class: "record" }, [
    el("div", { class: "record-head" }, [
      el("strong", { text: `${formatDate(e.date)}　${e.title}　${money(e.fee)}` }),
      delBtn,
    ]),
    e.note ? el("p", { class: "record-note", text: e.note }) : "",
  ]);
}

essayForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  essayError.hidden = true;
  const title = eTitle.value.trim();
  if (!eDate.value) return showError(essayError, "請選擇批改日期。");
  if (!title) return showError(essayError, "請填寫作文題目。");

  essaySave.disabled = true;
  try {
    await addDoc(collection(db, "essays"), {
      studentId: essaysStudent.id,
      parentUid: essaysStudent.parentUid,   // 重複存放，讓規則與查詢簡單
      studentUid: essaysStudent.studentUid ?? null,
      date: eDate.value,
      title,
      fee: ESSAY_FEE, // 單篇費用快照
      note: eNote.value.trim(),
    });
    eTitle.value = "";
    eNote.value = "";
    showMessage("已新增批改紀錄", "success");
    await loadEssays();
  } catch (err) {
    showError(essayError, errorMessage(err));
  } finally {
    essaySave.disabled = false;
  }
});

// ---------- 學習紀錄 ----------
async function openRecords(student) {
  recordsStudent = student;
  recordsTitle.textContent = `${student.name} 的學習紀錄`;
  rDate.value = todayStr();
  rSubject.replaceChildren(
    el("option", { value: "", text: "（不分科目）" }),
    ...subjectsOf(student).map((s) => el("option", { value: s.name, text: s.name })),
  );
  rScore.value = "";
  rNote.value = "";
  recordError.hidden = true;
  recordsDialog.showModal();
  await loadRecords();
}

async function loadRecords() {
  recordList.replaceChildren(el("li", { class: "muted", text: "載入中…" }));
  try {
    // 只用 where 查詢、在前端排序，就不需要另外建立複合索引
    const snap = await getDocs(query(collection(db, "records"), where("studentId", "==", recordsStudent.id)));
    const items = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => b.date.localeCompare(a.date));
    if (items.length === 0) {
      recordList.replaceChildren(el("li", { class: "muted", text: "還沒有紀錄。" }));
    } else {
      recordList.replaceChildren(...items.map(recordItem));
    }
  } catch (err) {
    recordList.replaceChildren(el("li", { class: "notice error", text: errorMessage(err) }));
  }
}

function recordItem(r) {
  const parts = [formatDate(r.date)];
  if (r.subject) parts.push(r.subject);
  if (r.score !== null && r.score !== undefined) parts.push(`${r.score} 分`);

  const delBtn = el("button", { type: "button", class: "btn small danger", text: "刪除" });
  delBtn.addEventListener("click", async () => {
    if (!confirm(`確定刪除 ${formatDate(r.date)} 的紀錄嗎？刪除後無法復原。`)) return;
    try {
      await deleteDoc(doc(db, "records", r.id));
      showMessage("已刪除紀錄", "success");
      await loadRecords();
    } catch (err) {
      showMessage(errorMessage(err), "error");
    }
  });
  return el("li", { class: "record" }, [
    el("div", { class: "record-head" }, [el("strong", { text: parts.join("　") }), delBtn]),
    r.note ? el("p", { class: "record-note", text: r.note }) : "",
  ]);
}

recordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  recordError.hidden = true;

  const note = rNote.value.trim();
  const score = rScore.value === "" ? null : Number(rScore.value);
  if (!rDate.value) return showError(recordError, "請選擇日期。");
  if (!note && score === null) return showError(recordError, "分數和筆記至少要填一個。");

  recordSave.disabled = true;
  try {
    await addDoc(collection(db, "records"), {
      studentId: recordsStudent.id,
      date: rDate.value,
      subject: rSubject.value,
      score,
      note,
    });
    rScore.value = "";
    rNote.value = "";
    showMessage("已新增紀錄", "success");
    await loadRecords();
  } catch (err) {
    showError(recordError, errorMessage(err));
  } finally {
    recordSave.disabled = false;
  }
});

document.getElementById("add-btn").addEventListener("click", () => openStudentDialog());

// ---------- 開始 ----------
const me = await requireRole(["teacher"]);
if (me) {
  renderNav(me);
  await loadAll();
}
