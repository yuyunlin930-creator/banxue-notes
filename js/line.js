// LINE 分享（不用伺服器）：用 LINE 官方提供的網址打開 LINE App 的分享畫面
// 參考：LINE Developers「Use LINE features with the LINE URL scheme」

// 打開 LINE 的分享畫面，選好友或群組後送出指定文字
export function lineShareUrl(text) {
  return `https://line.me/R/share?text=${encodeURIComponent(text)}`;
}
