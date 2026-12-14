// 重要通知：建立（老師）、查詢（家長 / 學生）、標記已讀、顯示卡片
import { db, collection, doc, getDocs, updateDoc, query, where, serverTimestamp } from "./firebase.js";
import { el, formatDateTime } from "./ui.js";
import { NOTICE_KIND } from "./data.js";

// 建立通知的資料（老師用）。學生資料裡的 parentUid / studentUid 重複存放，讓規則與查詢簡單。
// 用法：batch.set(doc(collection(db, "notices")), noticeData(student, {...}))
// pinned：置頂通知（例如春節停課），家長看過後仍留在首頁最上方，直到老師取消置頂。
export function noticeData(student, { kind = "manual", audience = "all", title, body = "", pinned = false }) {
  return {
    studentId: student.id,
    parentUid: student.parentUid,
    studentUid: student.studentUid ?? null,
    audience,
    kind,
    title,
    body,
    pinned,
    createdAt: serverTimestamp(),
    readBy: {},
  };
}

export function newNoticeRef() {
  return doc(collection(db, "notices"));
}

// 查「我」看得到的通知。學生的查詢要加上 audience == "all"，和規則一致才不會被擋。
export async function myNotices(me) {
  const conditions = me.role === "parent"
    ? [where("parentUid", "==", me.uid)]
    : [where("studentUid", "==", me.uid), where("audience", "==", "all")];
  const snap = await getDocs(query(collection(db, "notices"), ...conditions));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
}

export function isRead(notice, uid) {
  return Boolean(notice.readBy?.[uid]);
}

// 按「知道了」：只在 readBy 加上自己（規則只允許這個改動）
export async function markRead(notice, uid) {
  await updateDoc(doc(db, "notices", notice.id), { [`readBy.${uid}`]: true });
  notice.readBy = { ...(notice.readBy ?? {}), [uid]: true };
}

// 通知卡片。onRead 有傳時顯示「知道了」按鈕。
export function noticeCard(notice, { onRead, extra } = {}) {
  const head = el("div", { class: "notice-head" }, [
    notice.pinned ? el("span", { class: "badge pinned", text: "📌 置頂" }) : null,
    el("span", { class: `badge notice-${notice.kind}`, text: NOTICE_KIND[notice.kind] ?? "通知" }),
    el("span", { class: "muted small", text: formatDateTime(notice.createdAt) }),
  ].filter(Boolean));
  const nodes = [head, el("strong", { class: "notice-title", text: notice.title })];
  if (notice.body) nodes.push(el("p", { class: "pre notice-body", text: notice.body }));
  if (extra) nodes.push(extra);
  if (onRead) {
    const btn = el("button", { type: "button", class: "btn small primary-outline", text: "知道了" });
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try { await onRead(notice); } catch { btn.disabled = false; }
    });
    nodes.push(el("div", { class: "actions" }, [btn]));
  }
  return el("article", { class: `notice-item${notice.pinned ? " notice-pinned" : ""}` }, nodes);
}
