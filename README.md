# 伴學筆記

給實體家教用的課務管理網站（家教聯絡簿）：家長、學生看課表、課後報告、請假與重要通知；老師在後台排課、寫報告、審核請假、管理帳務。

- 網站：https://yuyunlin930-creator.github.io/banxue-notes/
- 技術：HTML／CSS／JavaScript（ES modules，不用框架）、Firebase Authentication、Cloud Firestore、GitHub Pages、PWA（可加入手機主畫面）
- 安全規則：`firestore.rules`
- 規格與設計說明：`AGENTS.md`

> Firebase 的網頁設定（apiKey 等）本來就會出現在前端，資料安全由 Firestore 安全規則與「授權網域」把關。

本專案為課程期末作業，帳號由老師建立，不開放註冊。
