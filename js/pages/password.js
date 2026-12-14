// 帳號設定：修改自己的密碼（家長、學生、老師都能用）
import { changeMyPassword } from "../firebase.js";
import { requireRole } from "../auth.js";
import { renderNav, showMessage, errorMessage } from "../ui.js";

const $ = (id) => document.getElementById(id);
const fields = ["p-current", "p-new", "p-confirm"].map($);

// 顯示 / 隱藏三個密碼欄
$("p-show").addEventListener("change", (e) => {
  for (const f of fields) f.type = e.target.checked ? "text" : "password";
});

$("password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorBox = $("password-error");
  errorBox.hidden = true;
  const fail = (text) => { errorBox.textContent = text; errorBox.hidden = false; };

  const [current, next, confirmed] = fields.map((f) => f.value);
  if (!current) return fail("請輸入目前的密碼。");
  if (next.length < 6) return fail("新密碼至少要 6 個字元。");
  if (next !== confirmed) return fail("兩次輸入的新密碼不一樣。");
  if (next === current) return fail("新密碼和目前的密碼一樣。");

  const save = $("password-save");
  save.disabled = true;
  try {
    await changeMyPassword(current, next);
    $("password-form").reset();
    for (const f of fields) f.type = "password";
    showMessage("密碼已修改，下次請用新密碼登入", "success");
  } catch (err) {
    // 目前的密碼打錯時，Firebase 回傳的是「帳號或密碼錯誤」，這裡講清楚是哪一個
    const wrong = ["auth/invalid-credential", "auth/wrong-password"].includes(err.code);
    fail(wrong ? "目前的密碼不正確。" : errorMessage(err));
  } finally {
    save.disabled = false;
  }
});

const me = await requireRole(["parent", "student", "teacher"]);
if (me) {
  renderNav(me);
  $("account-info").textContent = `登入帳號：${me.email}`;
}
