// 폰 대화창 높이 확보(v2.8.3): 위쪽 연결 상태 띠를 감추고, 그 상태 점을 입력칸 위 호명 칩에 넣고,
// 검색줄은 돋보기 단추로 필요할 때만 연다.
// CSS는 Workers 테스트 풀에서 글로 읽히지 않으므로(bubble-colors.test.ts와 같은 이유) 스타일 약속은
// 390px 라이트/다크 스크린샷으로 확인하고, 여기서는 화면을 만드는 JS 쪽 약속만 문구로 고정한다.
import { expect, it } from "vitest";
import app from "../public/js/app.js?raw";

it("호명 칩이 참가자별 연결 상태 점을 들고 있다(폰에서 위쪽 상태 띠를 대신한다)", () => {
  expect(app).toContain('className: "call-chip-dot"');
  expect(app).toContain("dataset: { state: pillState, participantId: participant.participant_id }");
  // 15초 갱신은 칩을 다시 그리지 않고 점의 상태만 맞춘다(스크롤·포커스 보존).
  expect(app).toContain("composerChips?.syncStates?.()");
});

it("비서 칩을 길게 누르면 위쪽 띠의 사람 아이콘과 같은 참가자 정보 시트가 열린다", () => {
  expect(app).toContain("const CHIP_LONG_PRESS_MS = 550;");
  expect(app).toContain('chip.addEventListener("pointerup", () => endPress(true));');
  expect(app).toContain("onPick: isGuest ? null : (participant, trigger) => triggerParticipantDetail(participant, trigger)");
  // 길게 누른 뒤 따라오는 click(단독 멘션)은 버린다.
  expect(app).toContain("suppressClick = true;");
});

it("검색은 돋보기 단추로만 펼쳐지고, 결과의 '검색 닫기'도 그 줄을 접는다", () => {
  expect(app).toContain('className: state.searchQuery ? "chat-tools is-searching" : "chat-tools"');
  expect(app).toContain('searchToggle.addEventListener("click", () => setSearchOpen(!searchOpen()));');
  expect(app).toContain('if (typeof chatToolsCloseSearch === "function") chatToolsCloseSearch();');
  // 검색 단추는 폰 전용(mobile-only)이고, 넓은 화면에서는 검색칸이 늘 보인다.
  expect(app).toContain('className: "tool-chip tool-chip-icon mobile-only"');
});
