// 家長 / 學生頁面共用：讀取「我家的孩子」與切換孩子
import { db, collection, doc, getDoc, getDocs, query, where } from "./firebase.js";
import { el, todayStr, addDays } from "./ui.js";

// 只讀「最近兩個月」的課：資料一筆都不刪，只是預設不載入，避免資料越多越慢、讀取次數越多
export const RECENT_DAYS = 60;
export const recentFrom = () => addDays(todayStr(), -RECENT_DAYS);

// 家長用 parentUid 查、學生用 studentUid 查；查詢條件必須和安全規則一致
export function ownerField(me) {
  return me.role === "parent" ? "parentUid" : "studentUid";
}

// 學生不顯示任何價錢（見 AGENTS.md）
export function canSeePrices(me) {
  return me.role === "parent";
}

// 查某個 collection 中「我家」的資料，例如 familyDocs(me, "lessons")
export async function familyDocs(me, name) {
  const snap = await getDocs(query(collection(db, name), where(ownerField(me), "==", me.uid)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// 查「我家」某段日期的課（from、to 都含當天，可省略）。
// 需要複合索引：lessons（parentUid 遞增、date 遞增）與（studentUid 遞增、date 遞增），見 AGENTS.md
export async function familyLessons(me, { from, to } = {}) {
  const conditions = [where(ownerField(me), "==", me.uid)];
  if (from) conditions.push(where("date", ">=", from));
  if (to) conditions.push(where("date", "<=", to));
  const snap = await getDocs(query(collection(db, "lessons"), ...conditions));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// 查「我家」所有上完的課（課後報告一直保留、全部顯示）。只用等號條件，不需要複合索引
export async function familyDoneLessons(me) {
  const snap = await getDocs(query(
    collection(db, "lessons"), where(ownerField(me), "==", me.uid), where("status", "==", "done"),
  ));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// 申請紀錄指到的課如果比兩個月還早、沒有載入，就一筆一筆補讀（數量很少）
export async function addMissingLessons(lessons, ids) {
  const have = new Set(lessons.map((l) => l.id));
  const missing = [...new Set(ids)].filter((id) => id && !have.has(id));
  const snaps = await Promise.all(missing.map((id) => getDoc(doc(db, "lessons", id)).catch(() => null)));
  return [...lessons, ...snaps.filter((s) => s?.exists()).map((s) => ({ id: s.id, ...s.data() }))];
}

export async function loadChildren(me) {
  const children = await familyDocs(me, "students");
  return children.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
}

// 有兩個以上孩子時，在 container 放一個切換選單；回傳目前選中的孩子 id
// 選擇會記在這個分頁（sessionStorage），換頁時維持同一個孩子
const KEY = "selectedChild";
export function childSwitcher(container, children, onChange) {
  let saved = null;
  try { saved = sessionStorage.getItem(KEY); } catch { /* 無法使用時就不記 */ }
  let current = children.some((c) => c.id === saved) ? saved : children[0]?.id ?? null;

  if (children.length > 1) {
    const select = el("select", { "aria-label": "選擇孩子" },
      children.map((c) => el("option", { value: c.id, text: c.name })));
    select.value = current;
    select.addEventListener("change", () => {
      current = select.value;
      try { sessionStorage.setItem(KEY, current); } catch { /* 略過 */ }
      onChange(current);
    });
    container.replaceChildren(el("label", { class: "inline" }, [document.createTextNode("孩子 "), select]));
    container.hidden = false;
  } else {
    container.hidden = true;
  }
  return current;
}
