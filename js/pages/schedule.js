// 家長 / 學生：課表（月曆）
import { requireRole } from "../auth.js";
import {
  renderNav, errorMessage, el, todayStr, formatDate, formatTimeRange, monthRange, shiftMonth, formatMonth,
} from "../ui.js";
import { LESSON_STATUS, LESSON_KIND, movedLabel } from "../data.js";
import { loadChildren, familyLessons, childSwitcher } from "../family.js";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const calendarEl = $("calendar");
const dayTitle = $("day-title");
const dayList = $("day-list");

const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

let me = null;
let children = [];
let lessons = [];       // 目前月份的課
const monthCache = new Map(); // 月份 → 那個月的課；看過的月份不重複讀取
let childId = null;
let month = todayStr().slice(0, 7);
let selectedDate = null; // 點選的日期；null 表示顯示整個月

// 只讀正在看的那個月（換月份時才讀，資料再多也不會變慢）
async function loadMonth() {
  if (!monthCache.has(month)) {
    statusEl.textContent = "載入中…";
    statusEl.className = "muted";
    statusEl.hidden = false;
    const { first, last } = monthRange(month);
    monthCache.set(month, await familyLessons(me, { from: first, to: last }));
  }
  lessons = monthCache.get(month);
}

async function show() {
  try {
    await loadMonth();
    render();
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
    statusEl.hidden = false;
  }
}

function monthLessons() {
  return lessons
    .filter((l) => l.studentId === childId)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

function render() {
  $("month-label").textContent = formatMonth(month);
  const items = monthLessons();
  const byDate = new Map();
  for (const l of items) {
    if (!byDate.has(l.date)) byDate.set(l.date, []);
    byDate.get(l.date).push(l);
  }
  renderCalendar(byDate);
  renderList(items);
}

function renderCalendar(byDate) {
  const { last } = monthRange(month);
  const [y, m] = month.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = Number(last.slice(8));
  const today = todayStr();

  const cells = WEEK.map((w) => el("div", { class: "cal-head", text: w }));
  for (let i = 0; i < firstWeekday; i++) cells.push(el("div", { class: "cal-cell empty" }));
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const dayLessons = byDate.get(date) ?? [];
    const classes = ["cal-cell"];
    if (date === today) classes.push("today");
    if (date === selectedDate) classes.push("selected");
    if (dayLessons.length) classes.push("has-lesson");

    const cell = el("button", {
      type: "button",
      class: classes.join(" "),
      "aria-label": `${formatDate(date)}，${dayLessons.length} 堂課`,
    }, [
      el("span", { class: "cal-day", text: String(d) }),
      el("span", { class: "cal-dots" }, dayLessons.map((l) => el("span", { class: `dot status-${l.status}` }))),
    ]);
    cell.addEventListener("click", () => {
      selectedDate = selectedDate === date ? null : date; // 再點一次取消選取
      render();
    });
    cells.push(cell);
  }
  calendarEl.replaceChildren(...cells);
  calendarEl.hidden = false;
}

function renderList(items) {
  const shown = selectedDate ? items.filter((l) => l.date === selectedDate) : items;
  dayTitle.textContent = selectedDate ? `${formatDate(selectedDate)} 的課` : "本月課程";
  statusEl.hidden = true;
  if (shown.length === 0) {
    dayList.replaceChildren(el("p", { class: "muted", text: selectedDate ? "這天沒有課。" : "這個月沒有課。" }));
    return;
  }
  dayList.replaceChildren(...shown.map((l) => {
    const badges = [el("span", { class: `badge status-${l.status}`, text: LESSON_STATUS[l.status] })];
    if (l.kind && l.kind !== "regular") badges.push(el("span", { class: "badge kind", text: LESSON_KIND[l.kind] }));
    if (l.movedFrom) badges.push(el("span", { class: "badge moved", text: movedLabel(l, formatDate) }));
    return el("article", { class: "card lesson" }, [
      el("div", { class: "lesson-head" }, [
        el("strong", { text: `${formatDate(l.date)}　${formatTimeRange(l.start, l.end)}` }),
        el("span", { class: "muted", text: l.subject }),
      ]),
      el("div", { class: "badges" }, badges),
      l.status === "done" && l.report
        ? el("a", { href: "reports.html", class: "small", text: "看這堂的課後報告 →" })
        : "",
    ]);
  }));
}

$("prev-month").addEventListener("click", () => { month = shiftMonth(month, -1); selectedDate = null; show(); });
$("next-month").addEventListener("click", () => { month = shiftMonth(month, 1); selectedDate = null; show(); });
$("this-month").addEventListener("click", () => { month = todayStr().slice(0, 7); selectedDate = null; show(); });

me = await requireRole(["parent", "student"]);
if (me) {
  renderNav(me);
  try {
    children = await loadChildren(me);
    if (children.length === 0) {
      statusEl.textContent = "還沒有綁定的學生資料，請聯絡老師。";
    } else {
      childId = childSwitcher($("child-switch"), children, (id) => { childId = id; selectedDate = null; render(); });
      await show();
    }
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}
