import { expect, it } from "vitest";
import app from "../public/js/app.js?raw";
import { replyPreview } from "../public/js/message-tables.js";

it("방 제목 아래 한 줄에 화면 전환과 대화 도구를 함께 둔다", () => {
  expect(app).toContain('className: "pane-topbar room-chat-topbar"');
  expect(app).toContain('buildChatTools(buildViewTabs("chat"))');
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
  expect(app).toContain('compareCount === 1 ? "답변 보기 (1)" : `⚖️ 답변 비교 (${compareCount})`');
});
