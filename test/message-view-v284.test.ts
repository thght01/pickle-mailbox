// 대화창 마감 개선(v2.8.4): 긴 글 4줄+'더보기', 최신 글 단추가 글자를 가리지 않음, 숫자 표는 가로 스크롤.
// 표 해석·접힘 기준은 DOM을 모르는 message-tables.js라서 여기서 그대로 돌려 본다.
// CSS 문구는 Workers 테스트 풀에서 글로 읽히지 않으므로(mobile-chat-layout.test.ts와 같은 이유)
// 390px 라이트/다크·320px·데스크톱 스크린샷으로 확인한다.
import { expect, it } from "vitest";
import { MESSAGE_CLAMP_LINES, findTables, isLongMessage, isNumericCell, splitMessageBlocks } from "../public/js/message-tables.js";
import app from "../public/js/app.js?raw";
import dom from "../public/js/dom.js?raw";

const TABLE = `[인스팅트 #1108-2 표] 엔진별 결과입니다.

| 엔진 | OOS 수익률 | MDD | 거래 수 |
| --- | --- | --- | --- |
| 피클 cap_engine3 | +50.57% | 11.73% | 1,284 |
| 인스팅트 S6 포함 | +51.03% | 12.16% | 1,311 |

표 아래 설명입니다.`;

it("마크다운 파이프 표를 찾아 머리줄·본문 줄로 나눈다", () => {
  const tables = findTables(TABLE);
  expect(tables).toHaveLength(1);
  expect(tables[0].header).toEqual(["엔진", "OOS 수익률", "MDD", "거래 수"]);
  expect(tables[0].rows).toHaveLength(2);
  expect(tables[0].rows[0]).toEqual(["피클 cap_engine3", "+50.57%", "11.73%", "1,284"]);
  // 표 앞뒤 글은 일반 글로 남는다.
  const blocks = splitMessageBlocks(TABLE);
  expect(blocks.map((b) => b.kind)).toEqual(["text", "table", "text"]);
  expect(blocks[2]).toMatchObject({ kind: "text", text: expect.stringContaining("표 아래 설명입니다.") });
});

it("구분줄이 없는 파이프 글은 표로 만들지 않는다", () => {
  expect(findTables("A | B | C\n값1 | 값2 | 값3")).toHaveLength(0);
  expect(findTables("그냥 글입니다. 파이프 | 기호 하나")).toHaveLength(0);
  const row = splitMessageBlocks("보통 글\n둘째 줄")[0];
  expect(row.kind).toBe("text");
});

it("숫자 칸만 오른쪽 정렬 대상으로 본다", () => {
  expect(isNumericCell("+50.57%")).toBe(true);
  expect(isNumericCell("1,284")).toBe(true);
  expect(isNumericCell("11.73")).toBe(true);
  expect(isNumericCell("2026-04-08")).toBe(false);
  expect(isNumericCell("반영")).toBe(false);
});

it("4줄을 넘길 만한 글만 접힘 후보로 삼는다(실제 4줄 여부는 그린 뒤 다시 잰다)", () => {
  expect(MESSAGE_CLAMP_LINES).toBe(4);
  expect(isLongMessage("한 줄")).toBe(false);
  expect(isLongMessage("한 줄\n두 줄\n세 줄")).toBe(false);
  expect(isLongMessage("한 줄\n두 줄\n세 줄\n네 줄")).toBe(true);
  expect(isLongMessage("가".repeat(70))).toBe(false);
  expect(isLongMessage("가".repeat(71))).toBe(true);
});

it("긴 글은 '더보기'로 펼치고 '접기'로 다시 접는다", () => {
  expect(app).toContain("dataset: { msgMore: String(m.id) }");
  expect(app).toContain('btn.textContent = willExpand ? "접기" : "더보기";');
  expect(app).toContain('btn.setAttribute("aria-expanded", String(willExpand));');
  // 접힘은 4줄 높이로 자른다.
  expect(dom).toContain('className: "msg-table-wrap"');
  expect(app).toContain("const overflowing = body.scrollHeight - body.clientHeight > 2;");
  expect(app).toContain('if (!overflowing) body.dataset.clampFit = "1";');
  // 검색으로 찾아간 글은 접힌 채 두지 않는다.
  expect(app).toContain('const moreBtn = node.querySelector("[data-msg-more]");');
});

it("최신 글 단추는 대화 글 위에 띄우지 않고 아래 줄에 넣는다", () => {
  expect(app).toContain('className: "jump-latest-row"');
  expect(app).toContain('el("span", { text: "최신 글" })');
  expect(app).toContain("const reserved = row.hidden ? 0 : row.offsetHeight;");
  // 줄이 보였다 숨었다 해도 갭이 흔들리지 않게 줄 높이를 빼고 잰다.
  expect(app).toContain("scrollBox.clientHeight - reserved;");
});
