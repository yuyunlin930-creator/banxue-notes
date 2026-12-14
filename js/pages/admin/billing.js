// 老師：帳務（每月最後一天結帳；上課＋進度規劃＋作文精改）
import { db, collection, doc, getDocs, query, where, updateDoc, writeBatch } from "../../firebase.js";
import { requireRole } from "../../auth.js";
import {
  renderNav, showMessage, errorMessage, el, todayStr, formatDate, monthRange, shiftMonth, formatMonth, lineButton,
} from "../../ui.js";
import { money, computeBill, paymentId, planLabel } from "../../data.js";
import { noticeData, newNoticeRef } from "../../notices.js";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const listEl = $("list");

let month = todayStr().slice(0, 7);
let students = [];
let lessons = [];         // 這個月的課
let essays = [];          // 全部作文紀錄（量小，前端篩月份）
let payments = new Map(); // studentId → 這個月的帳務

async function load() {
  $("month-label").textContent = formatMonth(month);
  statusEl.textContent = "載入中…";
  statusEl.className = "muted";
  statusEl.hidden = false;
  try {
    const { first, last } = monthRange(month);
    const [s, l, e, p] = await Promise.all([
      getDocs(collection(db, "students")),
      getDocs(query(collection(db, "lessons"), where("date", ">=", first), where("date", "<=", last))),
      getDocs(collection(db, "essays")),
      getDocs(query(collection(db, "payments"), where("month", "==", month))),
    ]);
    students = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    lessons = l.docs.map((d) => ({ id: d.id, ...d.data() }));
    essays = e.docs.map((d) => ({ id: d.id, ...d.data() }));
    payments = new Map(p.docs.map((d) => [d.data().studentId, { id: d.id, ...d.data() }]));
    render();
  } catch (err) {
    statusEl.textContent = errorMessage(err);
    statusEl.className = "notice error";
  }
}

function billFor(student) {
  return computeBill(
    student, month,
    lessons.filter((l) => l.studentId === student.id),
    essays.filter((e) => e.studentId === student.id),
  );
}

function render() {
  // 月底提醒：本月還沒結束時先結帳，之後新增的課不會自動算進去
  const { last } = monthRange(month);
  const today = todayStr();
  const hint = $("month-hint");
  if (month === today.slice(0, 7) && today < last) {
    hint.textContent = `本月結帳日是 ${formatDate(last)}。現在先結帳的話，之後新上的課或作文需要再按「重新計算」。`;
    hint.hidden = false;
  } else {
    hint.hidden = true;
  }

  const rows = students
    .map((s) => ({ student: s, bill: billFor(s), payment: payments.get(s.id) }))
    .filter((r) => r.bill.amount > 0 || r.payment); // 這個月沒有收費、也沒結過帳的學生不顯示

  const billed = rows.filter((r) => r.payment);
  const total = billed.reduce((sum, r) => sum + (Number(r.payment.amount) || 0), 0);
  const paid = billed.filter((r) => r.payment.paid).reduce((sum, r) => sum + (Number(r.payment.amount) || 0), 0);
  $("summary").textContent = `已結帳 ${billed.length}／${rows.length} 位，應收 ${money(total)}，已收 ${money(paid)}，未收 ${money(total - paid)}`;
  $("bill-all").disabled = rows.every((r) => r.payment);

  if (rows.length === 0) {
    statusEl.textContent = "這個月沒有需要收費的項目。";
    statusEl.hidden = false;
    listEl.replaceChildren();
    return;
  }
  statusEl.hidden = true;
  listEl.replaceChildren(...rows.map(billCard));
}

function line(label, count, amount) {
  return [el("dt", { text: label }), el("dd", { text: `${count}　${money(amount)}` })];
}

function billCard({ student, bill, payment }) {
  const changed = payment && (payment.lessonAmount !== bill.lessonAmount
    || payment.planAmount !== bill.planAmount || payment.essayAmount !== bill.essayAmount);

  const nodes = [
    el("div", { class: "lesson-head" }, [
      el("h2", { class: "card-title", text: student.name }),
      payment
        ? el("span", { class: `badge ${payment.paid ? "ok" : "attention"}`, text: payment.paid ? "已繳費" : "已結帳・未繳" })
        : el("span", { class: "badge muted", text: "尚未結帳" }),
    ]),
    el("dl", { class: "meta" }, [
      ...line("上課", `${bill.lessonCount} 堂`, bill.lessonAmount),
      ...line(student.plan ? `規劃（${planLabel(student.plan)}）` : "進度規劃", `${bill.planWeeks} 週`, bill.planAmount),
      ...line("作文精改", `${bill.essayCount} 篇`, bill.essayAmount),
      el("dt", { text: "計算合計" }),
      el("dd", {}, [el("strong", { text: money(bill.amount) })]),
    ]),
  ];

  // 明細：列出這個月算進去的課與作文，方便核對
  const doneLessons = lessons.filter((l) => l.studentId === student.id && l.status === "done")
    .sort((a, b) => a.date.localeCompare(b.date));
  const monthEssays = essays.filter((e) => e.studentId === student.id && e.date.startsWith(month));
  if (doneLessons.length || monthEssays.length) {
    nodes.push(el("details", { class: "help" }, [
      el("summary", { text: "看明細" }),
      el("ul", {}, [
        ...doneLessons.map((l) => el("li", { text: `${formatDate(l.date)} ${l.subject}　${money(l.fee)}` })),
        ...monthEssays.map((e) => el("li", { text: `${formatDate(e.date)} 作文「${e.title}」　${money(e.fee)}` })),
      ]),
    ]));
  }

  if (!payment) {
    const btn = el("button", { type: "button", class: "btn small primary-outline", text: `結帳 ${money(bill.amount)}` });
    btn.addEventListener("click", () => settle([{ student, bill }], btn));
    nodes.push(el("div", { class: "actions" }, [btn]));
    return el("article", { class: "card stack" }, nodes);
  }

  // 已結帳：可以手動調整應收金額、標記已繳、重新計算
  const amountInput = el("input", { type: "number", min: "0", step: "1", inputmode: "numeric", class: "amount-input" });
  amountInput.value = payment.amount;
  const saveAmount = el("button", { type: "button", class: "btn small", text: "改金額" });
  saveAmount.addEventListener("click", () => {
    const value = Number(amountInput.value);
    if (amountInput.value === "" || !Number.isInteger(value) || value < 0) {
      showMessage("金額請填 0 以上的整數", "error");
      return;
    }
    updatePayment(payment, { amount: value }, "已修改應收金額");
  });
  const paidBox = el("input", { type: "checkbox" });
  paidBox.checked = Boolean(payment.paid);
  paidBox.addEventListener("change", () =>
    updatePayment(payment, { paid: paidBox.checked }, paidBox.checked ? "已標記為已繳費" : "已改回未繳"));
  const recalc = el("button", { type: "button", class: "btn small", text: "重新計算" });
  recalc.addEventListener("click", () => settle([{ student, bill }], recalc, payment));

  if (changed) {
    nodes.push(el("p", { class: "notice small", text: "結帳後資料有變動（例如新上了課），和目前計算的金額不同，可以按「重新計算」。" }));
  }
  if (payment.amount !== payment.lessonAmount + payment.planAmount + payment.essayAmount) {
    nodes.push(el("p", { class: "muted small", text: "應收金額已手動調整過。" }));
  }
  nodes.push(
    el("div", { class: "amount-row" }, [
      el("label", { class: "inline" }, [document.createTextNode("應收"), amountInput]),
      saveAmount,
      el("label", { class: "check" }, [paidBox, document.createTextNode(" 已繳費")]),
    ]),
    el("div", { class: "actions" }, [
      lineButton(() => [
        `【${formatMonth(month)}帳單】${student.name}`,
        payment.lessonCount ? `上課 ${payment.lessonCount} 堂　${money(payment.lessonAmount)}` : "",
        payment.planWeeks ? `進度規劃 ${payment.planWeeks} 週　${money(payment.planAmount)}` : "",
        payment.essayCount ? `作文精改 ${payment.essayCount} 篇　${money(payment.essayAmount)}` : "",
        `應收合計：${money(payment.amount)}${payment.paid ? "（已收到，謝謝您）" : ""}`,
      ].filter(Boolean).join("\n")),
      recalc,
    ]),
  );
  return el("article", { class: "card stack" }, nodes);
}

// 結帳（或重新計算）：寫入 payments，第一次結帳時可同時發帳單通知給家長
async function settle(items, button, existing = null) {
  const notify = $("notify-parent").checked && !existing; // 重新計算不重複通知
  if (button) button.disabled = true;
  try {
    const batch = writeBatch(db);
    for (const { student, bill } of items) {
      batch.set(doc(db, "payments", paymentId(student.id, month)), {
        studentId: student.id,
        parentUid: student.parentUid,
        month,
        lessonCount: bill.lessonCount,
        lessonAmount: bill.lessonAmount,
        planWeeks: bill.planWeeks,
        planAmount: bill.planAmount,
        essayCount: bill.essayCount,
        essayAmount: bill.essayAmount,
        amount: bill.amount,
        paid: existing?.paid ?? false, // 重新計算保留已繳狀態
      });
      if (notify) {
        const parts = [];
        if (bill.lessonCount) parts.push(`上課 ${bill.lessonCount} 堂 ${money(bill.lessonAmount)}`);
        if (bill.planWeeks) parts.push(`進度規劃 ${bill.planWeeks} 週 ${money(bill.planAmount)}`);
        if (bill.essayCount) parts.push(`作文精改 ${bill.essayCount} 篇 ${money(bill.essayAmount)}`);
        batch.set(newNoticeRef(), noticeData(student, {
          kind: "billing",
          audience: "parent",
          title: `${formatMonth(month)}帳單：${student.name} ${money(bill.amount)}`,
          body: `${parts.join("、")}。明細可在首頁「帳務」查看，謝謝您。`,
        }));
      }
    }
    await batch.commit();
    showMessage(existing ? "已重新計算" : `已結帳 ${items.length} 位${notify ? "，並通知家長" : ""}`, "success");
    await load();
  } catch (err) {
    showMessage(errorMessage(err), "error");
    if (button) button.disabled = false;
  }
}

async function updatePayment(payment, update, message) {
  try {
    await updateDoc(doc(db, "payments", payment.id), update);
    showMessage(message, "success");
    await load();
  } catch (err) {
    showMessage(errorMessage(err), "error");
  }
}

$("bill-all").addEventListener("click", () => {
  const items = students
    .filter((s) => !payments.has(s.id))
    .map((s) => ({ student: s, bill: billFor(s) }))
    .filter((x) => x.bill.amount > 0);
  if (items.length === 0) return;
  if (!confirm(`要替 ${items.length} 位學生結帳 ${formatMonth(month)} 嗎？`)) return;
  settle(items, $("bill-all"));
});
$("prev-month").addEventListener("click", () => { month = shiftMonth(month, -1); load(); });
$("next-month").addEventListener("click", () => { month = shiftMonth(month, 1); load(); });
$("this-month").addEventListener("click", () => { month = todayStr().slice(0, 7); load(); });

const me = await requireRole(["teacher"]);
if (me) {
  renderNav(me);
  await load();
}
