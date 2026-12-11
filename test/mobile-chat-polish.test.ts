import { expect, it } from "vitest";
import app from "../public/js/app.js?raw";
import { replyPreview } from "../public/js/message-tables.js";

it("대화 화면 전환과 방 제목의 도구를 나눈다", () => {
  expect(app).toContain('className: "pane-topbar room-chat-topbar"');
  expect(app).toContain('buildChatTools(chatHeader, buildViewTabs("chat"))');
  expect(app).toContain('className: "chat-tools-row" }, viewTabs');
  expect(app).toContain('className: "composer-input",\n    rows: "1"');
});

it("원글의 첫 줄만 인용하고 이미지나 빈 본문에는 대체 텍스트를 쓴다", () => {
  expect(replyPreview({ id: 42, text: "첫 줄\r\n둘째 줄" })).toBe("첫 줄");
  expect(replyPreview({ id: 42, image: true })).toBe("이미지");
  expect(replyPreview({ id: 42, text: "\n둘째 줄" })).toBe("#42 글");
  expect(replyPreview({ id: 42, text: "🍀".repeat(121) })).toBe("🍀".repeat(120) + "…");
  expect(app).toContain('text: replyPreview(parent)');
  expect(app).toContain('href: `#message-${parent.id}`');
  expect(app).toContain('jumpToMessage(parent.id, { focus: true })');
});

it("답변이 없으면 버튼을 숨기고 한 건 보기와 여러 건 비교를 구분한다", () => {
  expect(app).toContain('const compareBtn = compareCount > 0');
  expect(app).toContain('compareCount === 1 ? "single" : "multiple"');
  expect(app).toContain('compareCount === 1 ? "답변 1개" : `답변 비교 (${compareCount})`');
});

it("모바일 방 도구와 @ 호명은 필요할 때만 열리고 현황판 등록은 글 메뉴에만 둔다", () => {
  expect(app).toContain('className: "chat-mobile-actions" }, searchToggle, moreBtn');
  expect(app).toContain('action("말풍선 보기", () => viewBtn.click()');
  expect(app).toContain('className: "call-chips-slot", hidden: true');
  expect(app).toContain('mentionToggle, textarea, sendBtn');
  expect(app).toContain('title: "메시지 도구", trigger');
  expect(app).toContain('const footer = compareBtn ? el("div", { className: "msg-footer-actions" }, compareBtn)');
  expect(app).toContain('m.text ? bodyNode : null,\n      moreBtn,');
});
