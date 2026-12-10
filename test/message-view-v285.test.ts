// 말풍선 채팅 보기(v2.8.5): 카드 보기 ↔ 아이메시지형 말풍선 보기 전환과 localStorage 기억.
// 보기 판정·저장은 DOM을 모르는 message-view.js라서 여기서 그대로 돌려 본다.
// CSS 약속(둥근 말풍선·좌우 배치·78% 폭·말풍선 모드에서만 적용)은 Workers 테스트 풀에서 스타일시트를
// 글로 읽을 수 없어(mobile-chat-layout.test.ts와 같은 이유) 390px 라이트/다크·320px·데스크톱 스크린샷으로 확인한다.
import { expect, it } from "vitest";
import {
  DEFAULT_MESSAGE_VIEW,
  MESSAGE_VIEW_BUBBLE,
  MESSAGE_VIEW_CARD,
  MESSAGE_VIEWS,
  MESSAGE_VIEW_STORAGE_KEY,
  messageViewLabel,
  normalizeMessageView,
  readMessageView,
  toggleMessageView,
  writeMessageView,
} from "../public/js/message-view.js";
import app from "../public/js/app.js?raw";
import dom from "../public/js/dom.js?raw";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => (data.has(key) ? data.get(key) ?? null : null),
    setItem: (key: string, value: string) => data.set(key, String(value)),
    dump: (): Record<string, string> => Object.fromEntries(data),
  };
}

it("저장된 보기가 없으면 지금까지 쓰던 카드 보기로 시작한다", () => {
  expect(DEFAULT_MESSAGE_VIEW).toBe(MESSAGE_VIEW_CARD);
  expect(MESSAGE_VIEWS).toEqual([MESSAGE_VIEW_CARD, MESSAGE_VIEW_BUBBLE]);
  expect(readMessageView(memoryStorage())).toBe(MESSAGE_VIEW_CARD);
  expect(readMessageView(null)).toBe(MESSAGE_VIEW_CARD);
  expect(readMessageView(undefined)).toBe(MESSAGE_VIEW_CARD);
});

it("말풍선 보기를 기기에 기억하고, 알 수 없는 값은 카드 보기로 되돌린다", () => {
  const storage = memoryStorage();
  expect(writeMessageView(storage, MESSAGE_VIEW_BUBBLE)).toBe(MESSAGE_VIEW_BUBBLE);
  expect(storage.dump()[MESSAGE_VIEW_STORAGE_KEY]).toBe(MESSAGE_VIEW_BUBBLE);
  expect(readMessageView(storage)).toBe(MESSAGE_VIEW_BUBBLE);
  // 저장 키는 그대로 둔다(이름을 바꾸면 회장님의 보기 설정이 조용히 사라진다).
  expect(MESSAGE_VIEW_STORAGE_KEY).toBe("arsen.mailbox.v2.message_view");

  expect(normalizeMessageView("imessage")).toBe(MESSAGE_VIEW_CARD);
  expect(normalizeMessageView("")).toBe(MESSAGE_VIEW_CARD);
  expect(normalizeMessageView(null)).toBe(MESSAGE_VIEW_CARD);
  expect(writeMessageView(storage, "표")).toBe(MESSAGE_VIEW_CARD);
  expect(readMessageView(storage)).toBe(MESSAGE_VIEW_CARD);
});

it("저장소가 막혀 있어도(사생활 보호 모드) 화면은 기본 보기로 동작한다", () => {
  const blocked = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("SecurityError");
    },
  };
  expect(readMessageView(blocked)).toBe(MESSAGE_VIEW_CARD);
  expect(writeMessageView(blocked, MESSAGE_VIEW_BUBBLE)).toBe(MESSAGE_VIEW_BUBBLE);
});

it("단추를 누를 때마다 카드 보기 ↔ 말풍선 보기로 번갈아 바뀐다", () => {
  expect(toggleMessageView(MESSAGE_VIEW_CARD)).toBe(MESSAGE_VIEW_BUBBLE);
  expect(toggleMessageView(MESSAGE_VIEW_BUBBLE)).toBe(MESSAGE_VIEW_CARD);
  expect(toggleMessageView("모름")).toBe(MESSAGE_VIEW_BUBBLE);
  expect(messageViewLabel(MESSAGE_VIEW_CARD)).toBe("카드 보기");
  expect(messageViewLabel(MESSAGE_VIEW_BUBBLE)).toBe("말풍선 보기");
});

it("방 도구 줄에 보기 전환 단추가 있고, 누르면 표식만 바꿔 다시 그리지 않는다", () => {
  // 대화를 다시 그리지 않고 <html data-message-view> 만 바꾼다 — 스크롤·펼친 글이 그대로 남는다.
  expect(app).toContain("function applyMessageView(view) {");
  expect(app).toContain("root.dataset.messageView = MESSAGE_VIEW_BUBBLE;");
  expect(app).toContain("else delete root.dataset.messageView;");
  expect(app).toContain("applyMessageView(state.messageView);");
  expect(app).toContain('dataset: { messageViewToggle: "true" }');
  expect(app).toContain("setMessageView(toggleMessageView(state.messageView));");
  // 보기를 바꾼 뒤 좁아진 폭에서 5줄 '펼치기'가 달라질 수 있으니 다시 잰다.
  expect(app).toContain('scheduleClampMeasure(document.getElementById("messages-scroll-box"));');
  // 라벨은 스레드 단추와 같은 방식(보기 이름 + 켜짐 표시).
  expect(app).toContain('text: bubbleView ? "말풍선 보는 중" : "말풍선 보기"');
  expect(app).toContain('icon("chatBubble", "icon-sm")');
  expect(dom).toContain("chatBubble:");
});

it("말풍선 보기에도 5줄 펼치기·표 가로 스크롤·답글 인용·답변 상태가 그대로 붙는다", () => {
  // 말풍선 안에서도 같은 본문 그리기(buildSafeMessageNodes)와 5줄 접힘을 쓴다.
  expect(app).toContain("const bodyNode = buildSafeMessageNodes(m.text);");
  expect(app).toContain('if (hasBody && !expandedBefore) bodyNode.classList.add("is-clamped");');
  expect(app).toContain("m.choices ? buildChoiceButtons(m, { room, isGuest, auth, isCurrent, scrollBox }) : null,");
  expect(app).toContain("buildQuestionStatus(m, isGuest),");
});
