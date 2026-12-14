// 老師：帳號管理（在網站上建立家長 / 學生的登入帳號，不用到 Firebase 主控台）
import { db, collection, doc, getDocs, setDoc, updateDoc, deleteField, serverTimestamp, createLoginAccount } from "../../firebase.js";
import { requireRole } from "../../auth.js";
import { renderNav, showMessage, errorMessage, el, lineButton, formatDateTime } from "../../ui.js";

const $ = (id) => document.getElementById(id);
const ROLE_NAME = { parent: "家長", student: "學生" };

let me = null;
let users = [];     // [{ uid, name, email, role, previousRole?, createdAt? }]
let students = [];  // 用來顯示「綁定了哪位學生」、停用前檢查

async function load() {
  try {
    const [u, s] = await Promise.all([getDocs(collection(db, "users")), getDocs(collection(db, "students"))]);
    users = u.docs.map((d) => ({ uid: d.id, ...d.data() }));
    students = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    $("status").hidden = true;
    $("lists").hidden = false;
    render();
  } catch (err) {
    $("status").textContent = errorMessage(err);
    $("status").className = "notice error";
  }
}

// 這個帳號綁定的學生（家長可能有好幾位孩子）
function boundStudents(uid) {
  return students.filter((s) => s.parentUid === uid || s.studentUid === uid);
}

// ---------- 建立帳號 ----------
// 產生好念、好打的密碼：避開 0/O、1/l/I 這類容易看錯的字
function generatePassword() {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (set, n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => set[x % set.length]).join("");
  return pick(letters, 4) + pick(digits, 4);
}

$("a-generate").addEventListener("click", () => { $("a-password").value = generatePassword(); });

$("account-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorBox = $("account-error");
  errorBox.hidden = true;
  $("created").hidden = true;
  const fail = (text) => { errorBox.textContent = text; errorBox.hidden = false; };

  const name = $("a-name").value.trim();
  const email = $("a-email").value.trim().toLowerCase();
  const password = $("a-password").value;
  const role = document.querySelector("input[name=a-role]:checked").value;
  if (!name) return fail("請填寫姓名。");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Email 格式不正確。");
  if (password.length < 6) return fail("密碼至少要 6 個字元。");
  if (users.some((u) => (u.email ?? "").toLowerCase() === email)) return fail("這個 Email 已經在帳號列表裡了。");

  const save = $("account-save");
  save.disabled = true;
  save.textContent = "建立中…";
  try {
    const { uid, existed } = await createLoginAccount(email, password);
    // 帳號代碼（uid）由系統直接帶入，不會再有手動輸入打錯的問題
    await setDoc(doc(db, "users", uid), { name, email, role, createdAt: serverTimestamp() });
    showCreated({ name, email, password, role, existed });
    $("account-form").reset();
    await load();
  } catch (err) {
    fail(errorMessage(err));
  } finally {
    save.disabled = false;
    save.textContent = "建立帳號";
  }
});

// 建立成功：顯示登入資訊，可以直接分享到 LINE 給家長
function showCreated({ name, email, password, role, existed }) {
  const text = [
    `【伴學筆記】${name}的${ROLE_NAME[role]}帳號已開通`,
    `登入帳號（Email）：${email}`,
    `密碼：${password}`,
    "登入後點右上角自己的名字，就可以修改密碼。",
  ].join("\n");
  $("created").replaceChildren(
    el("strong", { text: existed ? `✅ 已沿用原本的登入帳號，開通 ${name}` : `✅ 已建立 ${name} 的帳號` }),
    el("p", { class: "pre small", text }),
    el("div", { class: "actions" }, [lineButton(() => text)]),
  );
  $("created").hidden = false;
}

// ---------- 帳號列表 ----------
function accountItem(u) {
  const bound = boundStudents(u.uid);
  const actions = [];
  if (u.role === "disabled") {
    const enable = el("button", { type: "button", class: "btn small", text: "重新開通" });
    enable.addEventListener("click", () => setEnabled(u, true));
    actions.push(enable);
  } else {
    const rename = el("button", { type: "button", class: "btn small", text: "改名稱" });
    rename.addEventListener("click", () => openRename(u));
    const disable = el("button", { type: "button", class: "btn small danger", text: "停用" });
    disable.addEventListener("click", () => setEnabled(u, false));
    actions.push(rename, disable);
  }
  const info = [u.email];
  if (u.role === "disabled" && u.previousRole) info.push(`原本是${ROLE_NAME[u.previousRole] ?? ""}`);
  if (u.createdAt) info.push(`${formatDateTime(u.createdAt)} 建立`);
  return el("li", { class: "record" }, [
    el("div", { class: "record-head" }, [el("strong", { text: u.name || u.email }), el("div", { class: "actions" }, actions)]),
    el("p", { class: "muted small", text: info.join("・") }),
    el("p", { class: "small", text: bound.length ? `綁定學生：${bound.map((s) => s.name).join("、")}` : "還沒有綁定學生" }),
  ]);
}

function render() {
  const byName = (a, b) => (a.name ?? "").localeCompare(b.name ?? "", "zh-Hant");
  const fill = (id, list, empty) => {
    $(id).replaceChildren(...(list.length ? list.sort(byName).map(accountItem) : [el("li", { class: "muted", text: empty })]));
  };
  fill("list-parent", users.filter((u) => u.role === "parent"), "還沒有家長帳號。");
  fill("list-student", users.filter((u) => u.role === "student"), "還沒有學生帳號。");
  const disabled = users.filter((u) => u.role === "disabled");
  $("disabled-box").hidden = disabled.length === 0;
  fill("list-disabled", disabled, "");
}

// 停用：把 role 改成 disabled（安全規則只認 parent / student / teacher，所以立刻看不到任何資料）
// 登入帳號本身留在 Firebase；刪除別人的登入帳號需要後端，網頁做不到。
async function setEnabled(u, enable) {
  try {
    if (enable) {
      await updateDoc(doc(db, "users", u.uid), { role: u.previousRole ?? "parent", previousRole: deleteField() });
      showMessage(`已重新開通 ${u.name}`, "success");
    } else {
      const bound = boundStudents(u.uid);
      if (bound.length) {
        showMessage(`請先到「學生」頁解除 ${bound.map((s) => s.name).join("、")} 的綁定，再停用這個帳號。`, "error");
        return;
      }
      if (!confirm(`確定停用「${u.name}」嗎？停用後無法登入，之後可以重新開通。`)) return;
      await updateDoc(doc(db, "users", u.uid), { role: "disabled", previousRole: u.role });
      showMessage(`已停用 ${u.name}`, "success");
    }
    await load();
  } catch (err) {
    showMessage(errorMessage(err), "error");
  }
}

// ---------- 改名稱 ----------
let renaming = null;
function openRename(u) {
  renaming = u;
  $("r-name").value = u.name ?? "";
  $("rename-error").hidden = true;
  $("rename-dialog").showModal();
}
$("rename-cancel").addEventListener("click", () => $("rename-dialog").close());
$("rename-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("r-name").value.trim();
  if (!name) {
    $("rename-error").textContent = "請填寫姓名。";
    $("rename-error").hidden = false;
    return;
  }
  try {
    await updateDoc(doc(db, "users", renaming.uid), { name });
    $("rename-dialog").close();
    showMessage("已更新名稱", "success");
    await load();
  } catch (err) {
    $("rename-error").textContent = errorMessage(err);
    $("rename-error").hidden = false;
  }
});

me = await requireRole(["teacher"]);
if (me) {
  renderNav(me);
  await load();
}
