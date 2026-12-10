// v2.8.5 말풍선 채팅 보기 — 카드 보기 ↔ 말풍선 보기 전환과 기억(localStorage).
// DOM을 모르는 순수 함수만 둔다(테스트에서 그대로 돌린다).
// 화면은 app.js가 <html data-message-view="card|bubble"> 표식을 바꾸고 CSS가 그 표식으로 보기를 가른다.
// 그래서 보기를 바꿀 때 대화를 다시 그리지 않아도 되고(스크롤·펼친 글 그대로), 방을 옮겨 다녀도 유지된다.

export const MESSAGE_VIEW_STORAGE_KEY = "arsen.mailbox.v2.message_view";
export const MESSAGE_VIEW_CARD = "card";
export const MESSAGE_VIEW_BUBBLE = "bubble";
export const MESSAGE_VIEWS = Object.freeze([MESSAGE_VIEW_CARD, MESSAGE_VIEW_BUBBLE]);
/** 저장된 값이 없거나 알 수 없는 값이면 지금까지 쓰던 카드 보기로 둔다. */
export const DEFAULT_MESSAGE_VIEW = MESSAGE_VIEW_CARD;

export function normalizeMessageView(value) {
  return value === MESSAGE_VIEW_BUBBLE ? MESSAGE_VIEW_BUBBLE : MESSAGE_VIEW_CARD;
}

/** localStorage 같은 저장소에서 보기를 읽는다. 막힌 저장소(사생활 보호 모드)면 기본값. */
export function readMessageView(storage) {
  try {
    return normalizeMessageView(storage?.getItem?.(MESSAGE_VIEW_STORAGE_KEY));
  } catch {
    return DEFAULT_MESSAGE_VIEW;
  }
}

/** 보기를 저장한다. 저장이 막혀도 이번 화면에서는 바뀐 보기를 그대로 쓴다. */
export function writeMessageView(storage, view) {
  const normalized = normalizeMessageView(view);
  try {
    storage?.setItem?.(MESSAGE_VIEW_STORAGE_KEY, normalized);
  } catch {
    /* 저장소 제한·사생활 보호 모드 무시 */
  }
  return normalized;
}

export function toggleMessageView(view) {
  return normalizeMessageView(view) === MESSAGE_VIEW_BUBBLE ? MESSAGE_VIEW_CARD : MESSAGE_VIEW_BUBBLE;
}

/** 보기 이름 — 화면 낭독기·단추 설명에 쓴다. */
export function messageViewLabel(view) {
  return normalizeMessageView(view) === MESSAGE_VIEW_BUBBLE ? "말풍선 보기" : "카드 보기";
}
