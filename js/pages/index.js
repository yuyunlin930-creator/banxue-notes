// 登入頁
import { isConfigured } from "../firebase.js";
import { login, resetPassword, getSignedInProfile, homeUrl } from "../auth.js";
import { errorMessage } from "../ui.js";

const form = document.getElementById("login-form");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const loginBtn = document.getElementById("login-btn");
const resetBtn = document.getElementById("reset-btn");
const message = document.getElementById("form-message");
const showPassword = document.getElementById("show-password");

// 顯示 / 隱藏密碼（各瀏覽器都能用，不依賴 Edge 內建的眼睛圖示）
showPassword.addEventListener("change", () => {
  passwordInput.type = showPassword.checked ? "text" : "password";
});

function show(text, type) {
  message.textContent = text;
  message.className = `notice ${type}`;
  message.hidden = false;
}

function setBusy(busy) {
  loginBtn.disabled = busy;
  resetBtn.disabled = busy;
  loginBtn.textContent = busy ? "登入中…" : "登入";
}

if (!isConfigured) {
  document.getElementById("config-warning").hidden = false;
  loginBtn.disabled = true;
  resetBtn.disabled = true;
} else {
  // 被其他頁面導回來時，說明原因
  const reason = new URLSearchParams(location.search).get("reason");
  if (reason === "noaccess") show("這個帳號還沒有開通或已停用，請聯絡老師。", "error");
  if (reason === "error") show("讀取帳號資料失敗，請檢查網路後重新登入。", "error");

  // 已經登入的人直接進入首頁
  if (!reason) {
    try {
      const profile = await getSignedInProfile();
      if (profile) location.replace(homeUrl(profile.role));
    } catch (err) {
      show(errorMessage(err), "error");
    }
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  if (!email || !password) {
    show("請輸入 Email 和密碼。", "error");
    return;
  }

  message.hidden = true;
  setBusy(true);
  try {
    const profile = await login(email, password);
    location.replace(homeUrl(profile.role));
  } catch (err) {
    let text = errorMessage(err);
    // 沒開通時附上帳號代碼（UID），老師用它建立 users 文件
    if (err.code === "app/no-profile") text += `（帳號代碼：${err.uid}；原因：${err.detail}）`;
    show(text, "error");
    setBusy(false);
  }
});

resetBtn.addEventListener("click", async () => {
  const email = emailInput.value.trim();
  if (!email) {
    show("請先在上方輸入 Email，再按「忘記密碼」。", "error");
    emailInput.focus();
    return;
  }
  setBusy(true);
  try {
    await resetPassword(email);
    // 為了不透露哪些 Email 有帳號，不論有沒有帳號都顯示同樣的訊息
    show("如果這個 Email 有帳號，重設密碼的信已經寄出，請到信箱收信（也請檢查垃圾郵件）。", "success");
  } catch (err) {
    show(errorMessage(err), "error");
  } finally {
    setBusy(false);
  }
});

