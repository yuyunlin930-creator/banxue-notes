// 家長 / 學生：首頁總覽（下一堂課、最新報告、讀書計畫日曆、作文批改）
import { requireRole } from "../auth.js";
import { renderNav, showMessage, errorMessage, el, todayStr, formatDate, formatTimeRange, formatMonth } from "../ui.js";
import { money, planLabel, calendarEmbedUrl, LESSON_KIND, REQUEST_STATUS, movedLabel } from "../data.js";
import { loadChildren, familyDocs, familyLessons, recentFrom, addMissingLessons, childSwitcher, canSeePrices } from "../family.js";
import { myNotices, isRead, markRead, noticeCard } from "../notices.js";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const content = $("content");

let me = null;
let children = [];
let lessons = [];  // 我家所有的課
let essays = [];   // 我家所有的作文批改紀錄
let requests = []; // 我家所有的申請
let notices = [];  // 我看得到的通知
let payments = []; // 帳務（只有家長讀得到）
let currentChild = null;

// ---------- 重要通知 ----------
function renderNotices(childId) {
  const mine = notices.filter((n) => n.studentId === childId);
  const pinned = mine.filter((n) => n.pinned); // 置頂：不論讀過與否都排最上面
  const unread = mine.filter((n) => !n.pinned && !isRead(n, me.uid));
  const past = mine.filter((n) => !n.pinned && isRead(n, me.uid)).slice(0, 10);
  const items = [];
  const onRead = async (notice) => {
    try {
      await markRead(notice, me.uid);
      renderNotices(currentChild);
    } catch (err) {
      showMessage(errorMessage(err), "error");
      throw err;
    }
  };

  for (const n of pinned) {
    items.push(noticeCard(n, isRead(n, me.uid) ? {} : { onRead }));
  }

  // 需要家長處理的事：孩子的申請等家長同意（從申請狀態即時算出，不另外存）
  if (me.role === "parent") {
    for (const r of requests.filter((x) => x.studentId === childId && x.status === "pending_parent")) {
      const lesson = lessons.find((l) => l.id === r.lessonId);
      const when = lesson ? `${formatDate(lesson.date)} ${formatTimeRange(lesson.start, lesson.end)} ${lesson.subject}` : "";
      items.push(el("div", { class: "todo-item" }, [
        el("span", { text: `🙋 孩子申請請假（${when}），${REQUEST_STATUS.pending_parent}` }),
        el("a", { href: "requests.html", class: "btn small primary-outline", text: "去處理" }),
      ]));
    }
  }

  for (const n of unread) items.push(noticeCard(n, { onRead }));

  $("notice-list").replaceChildren(...(items.length ? items : [el("p", { class: "muted", text: "目前沒有新通知。" })]));
  $("past-notices").hidden = past.length === 0;
  $("past-list").replaceChildren(...past.map((n) => noticeCard(n)));
}

function render(childId) {
  currentChild = childId;
  renderNotices(childId);
  const child = children.find((c) => c.id === childId);
  const showPrice = canSeePrices(me);
  const today = todayStr();
  const mine = lessons.filter((l) => l.studentId === childId);

  // ---------- 下一堂課 ----------
  const next = mine
    .filter((l) => l.status === "scheduled" && l.date >= today)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0];
  $("next-lesson").replaceChildren(
    next
      ? el("div", {}, [
          el("p", { class: "big", text: `${formatDate(next.date)}　${formatTimeRange(next.start, next.end)}` }),
          el("p", {
            class: "muted",
            text: [next.subject, next.kind !== "regular" ? LESSON_KIND[next.kind] : "", movedLabel(next, formatDate)].filter(Boolean).join("・")
              + (next.date === today ? "　（今天）" : ""),
          }),
        ])
      : el("p", { class: "muted", text: "目前沒有排定的課。" }),
  );
  $("next-lesson-card").hidden = mine.length === 0 && !child.subjects?.length;

  // ---------- 最新課後報告 ----------
  const reported = mine
    .filter((l) => l.status === "done" && l.report)
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start));
  const unread = reported.filter((l) => !l.parentRead).length;
  const latest = reported[0];
  const reportNodes = [];
  if (me.role === "parent" && unread > 0) {
    reportNodes.push(el("p", { class: "notice", text: `有 ${unread} 份課後報告還沒看，到「課後報告」頁按「已閱讀」讓老師知道。` }));
  }
  if (latest) {
    reportNodes.push(
      el("p", { class: "muted small", text: `${formatDate(latest.date)}・${latest.subject}` }),
      el("p", { class: "pre", text: latest.report }),
    );
    if (latest.homework) {
      reportNodes.push(el("p", { class: "pre" }, [el("strong", { text: "作業：" }), document.createTextNode(latest.homework)]));
    }
  } else {
    reportNodes.push(el("p", { class: "muted", text: "還沒有課後報告。" }));
  }
  $("latest-report").replaceChildren(...reportNodes);
  $("report-card").hidden = mine.length === 0;

  // ---------- 讀書計畫（Google 日曆） ----------
  const plan = child.plan;
  $("plan-card").hidden = !plan;
  if (plan) {
    const period = `${formatDate(plan.startDate)} 起${plan.endDate ? `，至 ${formatDate(plan.endDate)}` : ""}`;
    const nodes = [
      el("p", {}, [
        el("strong", { text: planLabel(plan) }),
        document.createTextNode(`　${period}${showPrice ? `　${money(plan.weeklyFee)} / 週` : ""}`),
      ]),
    ];
    if (plan.endDate && plan.endDate < today) {
      nodes.push(el("p", { class: "muted small", text: "這個讀書計畫已結束。" }));
    }
    if (plan.calendarId) {
      const url = calendarEmbedUrl(plan.calendarId);
      nodes.push(
        el("div", { class: "calendar-frame" }, [
          el("iframe", { src: url, title: "讀書計畫日曆", loading: "lazy" }),
        ]),
        el("a", { href: calendarEmbedUrl(plan.calendarId, "MONTH"), target: "_blank", rel: "noopener", class: "btn small", text: "在新分頁開啟完整日曆 ↗" }),
        el("p", {
          class: "muted small",
          text: "看不到內容時：請用老師共用日曆的那個 Google 帳號登入 Google，或在 Google 日曆 App 裡查看（老師共用後，日曆會自動出現在您的 Google 日曆）。",
        }),
      );
    } else {
      nodes.push(el("p", { class: "muted", text: "老師還在準備讀書計畫，完成後會出現在這裡。" }));
    }
    $("plan-info").replaceChildren(...nodes);
  }

  // ---------- 帳務（只給家長；學生不顯示任何價錢） ----------
  const bills = payments.filter((p) => p.studentId === childId).sort((a, b) => b.month.localeCompare(a.month)).slice(0, 6);
  $("bill-card").hidden = !showPrice || bills.length === 0;
  $("bill-list").replaceChildren(...bills.map((p) => {
    const parts = [];
    if (p.lessonCount) parts.push(`上課 ${p.lessonCount} 堂 ${money(p.lessonAmount)}`);
    if (p.planWeeks) parts.push(`進度規劃 ${p.planWeeks} 週 ${money(p.planAmount)}`);
    if (p.essayCount) parts.push(`作文精改 ${p.essayCount} 篇 ${money(p.essayAmount)}`);
    const adjusted = p.amount !== p.lessonAmount + p.planAmount + p.essayAmount;
    return el("li", { class: "record" }, [
      el("div", { class: "record-head" }, [
        el("strong", { text: `${formatMonth(p.month)}　${money(p.amount)}` }),
        el("span", { class: `badge ${p.paid ? "ok" : "attention"}`, text: p.paid ? "已繳費" : "未繳費" }),
      ]),
      el("p", { class: "muted small", text: parts.join("、") + (adjusted ? "（老師已調整金額）" : "") }),
    ]);
  }));

  // ---------- 作文批改 ----------
  const myEssays = essays
    .filter((e) => e.studentId === childId)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);
  $("essay-card").hidden = myEssays.length === 0;
  $("essay-list").replaceChildren(
    ...myEssays.map((e) => el("li", { class: "record" }, [
      el("strong", { text: `${formatDate(e.date)}　${e.title}${showPrice ? `　${money(e.fee)}` : ""}` }),
      e.note ? el("p", { class: "record-note", text: e.note }) : "",
    ])),
  );
}

me = await requireRole(["parent", "student"]);
if (me) {
  renderNav(me);
  $("greeting").textContent = `${me.name}，您好`;
  try {
    [children, lessons, essays, requests, notices, payments] = await Promise.all([
      loadChildren(me),
      familyLessons(me, { from: recentFrom() }), // 最近兩個月＋之後的課
      familyDocs(me, "essays"),
      familyDocs(me, "requests"),
      myNotices(me),
      me.role === "parent" ? familyDocs(me, "payments") : [], // 學生依規則讀不到帳務，不查
    ]);
    lessons = await addMissingLessons(lessons, requests.filter((r) => r.status === "pending_parent").map((r) => r.lessonId));
    if (children.length === 0) {
      statusEl.textContent = me.role === "parent"
        ? "老師還沒有把孩子的資料綁定到您的帳號，請聯絡老師。"
        : "老師還沒有把您的資料綁定到這個帳號，請聯絡老師。";
    } else {
      statusEl.hidden = true;
      content.hidden = false;
      const first = childSwitcher($("child-switch"), children, render);
      render(first);
    }
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}
