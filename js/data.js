// 共用的資料小工具（多個頁面都會用到的資料轉換）

// 學生的科目清單：[{ name, fee }]
// 舊格式（單一 subject + feePerLesson）也轉成新格式，讓早期建立的資料不用刪掉重建；
// 老師下次在學生管理頁編輯儲存時，就會改存成新格式。
export function subjectsOf(student) {
  if (Array.isArray(student.subjects)) return student.subjects;
  if (student.subject || student.feePerLesson !== undefined) {
    return [{ name: student.subject || "未命名科目", fee: Number(student.feePerLesson) || 0 }];
  }
  return [];
}

// 金額格式：800 → "NT$ 800"
export function money(n) {
  return `NT$ ${Number(n).toLocaleString("zh-TW")}`;
}

// ---------- 進度規劃服務 ----------
// 週費固定（老師的定價）。不接分科測驗，所以沒有分科選項。
export const PLAN_TYPES = {
  cap:        { label: "會考", fee: 100 },
  gsat:       { label: "學測", fee: 100 },
  elementary: { label: "國小一般進度", fee: 30 },
  junior:     { label: "國中一般進度（段考等）", fee: 50 },
  senior:     { label: "高中一般進度（段考等）", fee: 70 },
};

export function planLabel(plan) {
  return PLAN_TYPES[plan?.type]?.label ?? "進度規劃";
}

// ---------- 作文精改 ----------
export const ESSAY_FEE = 200; // 每篇費用

// ---------- Google 日曆 ----------
// 老師可以貼「日曆 ID」（例：abc123@group.calendar.google.com）或任何含 src= 的日曆網址，
// 這裡統一取出日曆 ID。取不出來時回傳空字串。
export function parseCalendarId(input) {
  const text = (input || "").trim();
  if (!text) return "";
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const src = url.searchParams.get("src") || url.searchParams.get("cid");
      if (!src) return "";
      // cid 參數是 base64 編碼的日曆 ID
      if (!url.searchParams.get("src")) {
        try { return atob(src.replace(/-/g, "+").replace(/_/g, "/")); } catch { return ""; }
      }
      return src;
    } catch {
      return "";
    }
  }
  return text.includes("@") ? text : "";
}

// 嵌入網頁用的日曆網址（議程模式較適合手機）
export function calendarEmbedUrl(calendarId, mode = "AGENDA") {
  const params = new URLSearchParams({ src: calendarId, ctz: "Asia/Taipei", mode, hl: "zh_TW" });
  return `https://calendar.google.com/calendar/embed?${params}`;
}

// ---------- 帳務：進度規劃的計費週數 ----------
// 以「週一」為準：該月中、落在服務期間內的週一有幾個，就算幾週。
// month："YYYY-MM"；endDate 空白表示持續中（算到月底）。
export function planWeeksInMonth(plan, month) {
  if (!plan?.startDate) return 0;
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let weeks = 0;
  for (let d = 1; d <= lastDay; d++) {
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCDay() !== 1) continue; // 只看週一
    const str = date.toISOString().slice(0, 10);
    if (str < plan.startDate) continue;
    if (plan.endDate && str > plan.endDate) continue;
    weeks++;
  }
  return weeks;
}

// ---------- 課程 ----------
export const LESSON_STATUS = {
  scheduled: "已排定",
  done: "已上課",
  leave: "請假",
  cancelled: "老師停課",
};

export const LESSON_KIND = {
  regular: "一般",
  makeup: "補課",
  extra: "加課",
};

// 調課標籤文字：有 movedFrom 時回傳「🔁 已調課（原 12/14 18:20）」，否則空字串
export function movedLabel(lesson, formatDate) {
  const m = lesson.movedFrom;
  if (!m) return "";
  return `🔁 已調課（原 ${formatDate(m.date)} ${m.start}）`;
}

// ---------- 老師用 emoji 回應家長回饋 ----------
export const TEACHER_REACTIONS = ["👍", "❤️", "😊", "🙏", "💪", "👏"];

// 老師的回應只對「回應當時的那段回饋」有效：家長之後改了回饋內容，舊的回應就不顯示，
// 老師會再看到「未回應」。（家長依規則只能改 parentRead、parentFeedback，不能清除老師的回應，所以用比對的方式判斷）
export function reactionFor(lesson) {
  if (!lesson.parentFeedback || !lesson.teacherReaction) return "";
  return lesson.reactedFeedback === lesson.parentFeedback ? lesson.teacherReaction : "";
}

// ---------- 申請（請假） ----------
export const REQUEST_TYPE = {
  leave: "請假",
};

export const REQUEST_STATUS = {
  pending_parent: "待家長同意",
  pending_teacher: "待老師審核",
  approved: "已核准",
  rejected: "已退回",
  cancelled: "已撤回",
};

export function isPending(status) {
  return status === "pending_parent" || status === "pending_teacher";
}

// ---------- 重要通知 ----------
export const NOTICE_KIND = {
  manual: "老師通知",
  reschedule: "課程異動",
  cancel: "老師停課",
  leave_approved: "請假已核准",
  leave_rejected: "請假未核准",
  billing: "帳單",
};

export const NOTICE_AUDIENCE = {
  all: "家長與學生",
  parent: "只給家長",
};

// ---------- 帳務：計算某位學生某個月的應收金額 ----------
// lessons / essays 傳入「這位學生」的資料即可；回傳金額明細（見 AGENTS.md「帳務計算」）
export function computeBill(student, month, lessons, essays) {
  const inMonth = (date) => date?.startsWith(month);
  const doneLessons = lessons.filter((l) => inMonth(l.date) && l.status === "done");
  const monthEssays = essays.filter((e) => inMonth(e.date));
  const planWeeks = student.plan ? planWeeksInMonth(student.plan, month) : 0;
  const lessonAmount = doneLessons.reduce((sum, l) => sum + (Number(l.fee) || 0), 0);
  const planAmount = planWeeks * (Number(student.plan?.weeklyFee) || 0);
  const essayAmount = monthEssays.reduce((sum, e) => sum + (Number(e.fee) || 0), 0);
  return {
    lessonCount: doneLessons.length,
    lessonAmount,
    planWeeks,
    planAmount,
    essayCount: monthEssays.length,
    essayAmount,
    amount: lessonAmount + planAmount + essayAmount,
  };
}

// 帳務文件 id 固定為「學生 id_月份」，同一個月重新結帳會覆蓋同一筆，不會重複
export function paymentId(studentId, month) {
  return `${studentId}_${month}`;
}


