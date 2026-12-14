// Firebase 初始化。全站的 SDK 版本與專案設定只寫在這支檔案。
// 其他檔案需要的 Firebase 函式，一律從這裡匯入，確保全站版本一致。
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js";
import {
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from "https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js";

// 到 Firebase 主控台 →「專案設定」→「你的應用程式」複製設定，取代下面的值。
// 這些值本來就是公開的，放在前端沒關係；資料安全靠 firestore.rules。
const firebaseConfig = {
  apiKey: "AIzaSyAe17ypGi-FGg9AVQ87ZbGMx4P451L_LwQ",
  authDomain: "finl-project-44afb.firebaseapp.com",
  projectId: "finl-project-44afb",
  storageBucket: "finl-project-44afb.firebasestorage.app",
  messagingSenderId: "989003316744",
  appId: "1:989003316744:web:0290095ec822f824655bbd",
  measurementId: "G-JTXZHRGJSC",
};

// 還沒貼上設定時為 false，登入頁會顯示提醒
export const isConfigured = !firebaseConfig.apiKey.startsWith("PASTE");

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = "zh-TW"; // 重設密碼信使用繁體中文
export const db = getFirestore(app);

export { onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail };

// 修改自己的密碼：Firebase 規定改密碼前要用目前的密碼再驗證一次
export async function changeMyPassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

// ---------- 老師在網站上建立家長 / 學生的登入帳號 ----------
// 直接用 createUserWithEmailAndPassword 會讓「目前登入的老師」被換成新帳號。
// 所以另外開一個獨立的 Firebase 連線（第二個 app）專門建帳號，而且只存在記憶體，
// 老師原本的登入完全不受影響。建完立刻登出這個連線。
let creatorAuth = null;
function accountCreatorAuth() {
  if (!creatorAuth) {
    const creatorApp = initializeApp(firebaseConfig, "account-creator");
    creatorAuth = initializeAuth(creatorApp, { persistence: inMemoryPersistence });
  }
  return creatorAuth;
}

// 回傳 { uid, existed }。existed = true 表示這個 Email 之前就有登入帳號
// （例如以前在 Firebase 主控台建的），而且輸入的密碼正確，可以沿用。
export async function createLoginAccount(email, password) {
  const creator = accountCreatorAuth();
  try {
    const cred = await createUserWithEmailAndPassword(creator, email, password);
    return { uid: cred.user.uid, existed: false };
  } catch (err) {
    if (err.code !== "auth/email-already-in-use") throw err;
    try {
      const cred = await signInWithEmailAndPassword(creator, email, password);
      return { uid: cred.user.uid, existed: true };
    } catch {
      throw err; // 密碼不對：維持「Email 已被使用」的錯誤
    }
  } finally {
    await signOut(creator).catch(() => {});
  }
}

export {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  writeBatch,
  serverTimestamp,
  Timestamp,
  deleteField,
  arrayRemove,
} from "https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js";
