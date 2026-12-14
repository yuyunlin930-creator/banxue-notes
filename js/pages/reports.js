// 家長 / 學生：課後報告與作業（家長可按「已閱讀」並回饋），以及作文批改紀錄
import { db, doc, updateDoc } from "../firebase.js";
import { requireRole } from "../auth.js";
import { renderNav, showMessage, errorMessage, el, formatDate, formatTimeRange } from "../ui.js";
import { money, LESSON_KIND, reactionFor } from "../data.js";
import { loadChildren, familyDocs, familyDoneLessons, childSwitcher, canSeePrices } from "../family.js";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const listEl = $("list");
const filterSubject = $("filter-subject");
const unreadOnly = $("unread-only");

let me = null;
let children = [];
let lessons = [];
let essays = [];
let childId = null;

function childLessons() {
  return lessons
    .filter((l) => l.studentId === childId && l.status === "done" && l.report)
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
}

function fillSubjects() {
  const subjects = [...new Set(childLessons().map((l) => l.subject))];
  const current = filterSubject.value;
  filterSubject.replaceChildren(
    el("option", { value: "", text: "全部" }),
    ...subjects.map((s) => el("option", { value: s, text: s })),
  );
  filterSubject.value = subjects.includes(current) ? current : "";
}

function render() {
  const isParent = me.role === "parent";
  let items = childLessons();
  if (filterSubject.value) items = items.filter((l) => l.subject === filterSubject.value);
  if (isParent && unreadOnly.checked) items = items.filter((l) => !l.parentRead);

  if (items.length === 0) {
    statusEl.textContent = unreadOnly.checked ? "沒有未讀的報告 👍" : "還沒有課後報告。";
    statusEl.className = "muted";
    statusEl.hidden = false;
    listEl.replaceChildren();
  } else {
    statusEl.hidden = true;
    listEl.replaceChildren(...items.map(reportCard));
  }
  renderEssays();
}

function reportCard(l) {
  const isParent = me.role === "parent";
  const title = `${formatDate(l.date)}　${formatTimeRange(l.start, l.end)}　${l.subject}`
    + (l.kind && l.kind !== "regular" ? `（${LESSON_KIND[l.kind]}）` : "");

  const nodes = [
    el("div", { class: "lesson-head" }, [
      el("strong", { text: title }),
      l.parentRead
        ? el("span", { class: "badge ok", text: "家長已讀" })
        : el("span", { class: "badge muted", text: "家長未讀" }),
    ]),
    el("p", { class: "pre", text: l.report }),
  ];
  if (l.homework) {
    nodes.push(el("div", { class: "homework" }, [
      el("strong", { text: "📚 作業" }),
      el("p", { class: "pre", text: l.homework }),
    ]));
  }

  const reaction = reactionFor(l);
  if (isParent) {
    nodes.push(feedbackForm(l, reaction));
  } else if (l.parentFeedback) {
    nodes.push(el("p", { class: "muted small pre", text: `家長回饋：${l.parentFeedback}` }));
    if (reaction) nodes.push(el("p", { class: "reaction", text: `老師回應 ${reaction}` }));
  }

  return el("article", { class: `card lesson${l.parentRead ? "" : " unread"}` }, nodes);
}

// 家長：已閱讀 + 回饋（規則只允許家長改 parentRead 與 parentFeedback 兩個欄位）
function feedbackForm(l, reaction) {
  const textarea = el("textarea", {
    rows: "2", maxlength: "1000", placeholder: "想跟老師說的話（可空白），例：孩子回家有複習，謝謝老師！",
  });
  textarea.value = l.parentFeedback ?? "";
  const readBtn = el("button", { type: "button", class: "btn small primary-outline", text: "✓ 已閱讀" });
  const sendBtn = el("button", { type: "submit", class: "btn small", text: "送出回饋" });
  readBtn.hidden = Boolean(l.parentRead);

  async function save(update, message) {
    readBtn.disabled = sendBtn.disabled = true;
    try {
      await updateDoc(doc(db, "lessons", l.id), update);
      Object.assign(l, update);
      showMessage(message, "success");
      render();
    } catch (err) {
      showMessage(errorMessage(err), "error");
      readBtn.disabled = sendBtn.disabled = false;
    }
  }

  readBtn.addEventListener("click", () => {
    // 回饋欄有改過但沒按「送出」，按「已閱讀」時一起存，避免打好的字不見
    const text = textarea.value.trim();
    if (text !== (l.parentFeedback ?? "")) save({ parentRead: true, parentFeedback: text }, "已標記已閱讀，並送出回饋");
    else save({ parentRead: true }, "已標記為已閱讀，老師會看到");
  });
  const form = el("form", { class: "feedback stack" }, [
    el("label", { text: "給老師的回饋" }, [textarea]),
    reaction ? el("p", { class: "reaction", text: `老師回應了您的回饋 ${reaction}` }) : "",
    el("div", { class: "actions" }, [readBtn, sendBtn]),
  ]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    // 送出回饋也代表看過了
    save({ parentRead: true, parentFeedback: textarea.value.trim() }, "已送出回饋");
  });
  return form;
}

function renderEssays() {
  const showPrice = canSeePrices(me);
  const mine = essays.filter((e) => e.studentId === childId).sort((a, b) => b.date.localeCompare(a.date));
  $("essay-section").hidden = mine.length === 0;
  $("essay-list").replaceChildren(
    ...mine.map((e) => el("li", { class: "record" }, [
      el("strong", { text: `${formatDate(e.date)}　${e.title}${showPrice ? `　${money(e.fee)}` : ""}` }),
      e.note ? el("p", { class: "record-note", text: e.note }) : "",
    ])),
  );
}

filterSubject.addEventListener("change", render);
unreadOnly.addEventListener("change", render);

me = await requireRole(["parent", "student"]);
if (me) {
  renderNav(me);
  $("unread-only-label").hidden = me.role !== "parent";
  try {
    [children, lessons, essays] = await Promise.all([
      loadChildren(me), familyDoneLessons(me), familyDocs(me, "essays"), // 課後報告、作文批改都一直保留
    ]);
    if (children.length === 0) {
      statusEl.textContent = "還沒有綁定的學生資料，請聯絡老師。";
    } else {
      childId = childSwitcher($("child-switch"), children, (id) => { childId = id; fillSubjects(); render(); });
      fillSubjects();
      render();
    }
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}
