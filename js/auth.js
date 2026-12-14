// 登入、登出、取得目前使用者與角色、頁面權限守衛。
// 注意：這裡的守衛只是讓畫面好用，真正的權限一律靠 firestore.rules。
import {
  auth, db, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, doc, getDoc,
} from "./firebase.js";

// 網站根目錄（js/ 的上一層）。用它組網址，
// 不論頁面在根目錄或 admin/ 底下、網站放在 GitHub Pages 的哪個子路徑，都能跳到正確位置。
export const ROOT = new URL("../", import.meta.url);
export const ROLES = ["parent", "student", "teacher"];

// 註冊 service worker（PWA：可以「加入主畫面」）。不支援的瀏覽器就略過，不影響使用。
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register(new URL("../sw.js", import.meta.url)).catch(() => {});
}
const HOME_PAGE = { parent: "home.html", student: "home.html", teacher: "admin/index.html" };

export function pageUrl(path) {
  return new URL(path, ROOT).href;
}

export function homeUrl(role) {
  return pageUrl(HOME_PAGE[role]);
}

// 等 Firebase 判斷完「目前有沒有人登入」（重新整理頁面後需要一點時間）
let authReady = null;
function waitForAuth() {
  if (!authReady) {
    authReady = new Promise((resolve) => {
      const stop = onAuthStateChanged(auth, (user) => {
        stop();
        resolve(user);
      });
    });
  }
  return authReady;
}

// 讀取 users/{uid}，回傳 { profile, problem }。
// 沒有文件或角色不正確時 profile 為 null（視為沒有開通），problem 說明原因，方便老師排查。
async function fetchProfile(user) {
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) {
    return { profile: null, problem: "資料庫中找不到這個帳號代碼的 users 文件" };
  }
  const data = snap.data();
  if (data.role === "disabled") {
    return { profile: null, problem: "這個帳號已被老師停用", disabled: true };
  }
  if (!ROLES.includes(data.role)) {
    // JSON.stringify 會把前後的空白也顯示出來，例如 "parent "
    return {
      profile: null,
      problem: `users 文件的 role 是 ${JSON.stringify(data.role)}，應為 "parent"、"student" 或 "teacher"`,
    };
  }
  const profile = { uid: user.uid, email: user.email, name: data.name || user.email, role: data.role };
  return { profile, problem: null };
}

// 讀取 users/{uid}。沒有開通時回傳 null
export async function loadProfile(user) {
  return (await fetchProfile(user)).profile;
}

// 目前登入者的資料；沒登入回傳 null
export async function getSignedInProfile() {
  const user = await waitForAuth();
  return user ? loadProfile(user) : null;
}

export async function login(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const { profile, problem, disabled } = await fetchProfile(cred.user);
  if (!profile) {
    await signOut(auth);
    const err = new Error(disabled ? "帳號已停用" : "帳號尚未開通");
    err.code = disabled ? "app/disabled" : "app/no-profile";
    err.uid = cred.user.uid; // 顯示給使用者，方便老師建立對應的 users 文件
    err.detail = problem;
    throw err;
  }
  return profile;
}

export async function logout() {
  await signOut(auth);
  location.replace(pageUrl("index.html"));
}

export function resetPassword(email) {
  return sendPasswordResetEmail(auth, email);
}

// 頁面守衛：每個頁面載入時呼叫，例如 await requireRole(["parent", "student"])
// 通過時回傳 { uid, email, name, role }；不通過會自動導頁並回傳 null
export async function requireRole(allowedRoles) {
  const user = await waitForAuth();
  if (!user) {
    location.replace(pageUrl("index.html"));
    return null;
  }

  let profile;
  try {
    profile = await loadProfile(user);
  } catch (err) {
    console.error(err);
    location.replace(pageUrl("index.html?reason=error"));
    return null;
  }

  if (!profile) {
    await signOut(auth);
    location.replace(pageUrl("index.html?reason=noaccess"));
    return null;
  }
  if (!allowedRoles.includes(profile.role)) {
    location.replace(homeUrl(profile.role));
    return null;
  }

  document.body.removeAttribute("data-guard"); // 通過檢查才顯示頁面
  watchAccountChange(profile.uid);
  return profile;
}

// 同一個瀏覽器的所有分頁共用登入狀態：如果在其他分頁登出或換了帳號，
// 這個分頁的畫面會跟實際身分不一致（例如還顯示老師後台，但身分已是家長）。
// 偵測到變化就重新整理，讓守衛重新判斷要顯示哪一頁。
function watchAccountChange(uid) {
  onAuthStateChanged(auth, (user) => {
    if (!user || user.uid !== uid) location.reload();
  });
}
