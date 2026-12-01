// 오피스 맵 확대·이동 계산(화면과 무관한 순수 함수). view = { s: 배율, x, y }: 무대 왼쪽 위기준 이동량(px).
export const OFFICE_MIN_SCALE = 1;
export const OFFICE_MAX_SCALE = 4;
export const OFFICE_VIEW_RESET = Object.freeze({ s: 1, x: 0, y: 0 });

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

/** 배율은 1~4, 그림이 무대 밖으로 빠져 빈 곳이 보이지 않게 이동량을 묶는다. */
export function clampView(view, width, height) {
  const s = clamp(Number.isFinite(view.s) ? view.s : 1, OFFICE_MIN_SCALE, OFFICE_MAX_SCALE);
  const x = clamp(Number.isFinite(view.x) ? view.x : 0, Math.min(0, width * (1 - s)), 0);
  const y = clamp(Number.isFinite(view.y) ? view.y : 0, Math.min(0, height * (1 - s)), 0);
  return { s, x, y };
}

/** (px, py) 지점이 화면에서 제자리에 머물도록 factor배 확대·축소한다. */
export function zoomAt(view, factor, px, py, width, height) {
  const s = clamp(view.s * factor, OFFICE_MIN_SCALE, OFFICE_MAX_SCALE);
  const ratio = s / view.s;
  return clampView({ s, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }, width, height);
}

export function panBy(view, dx, dy, width, height) {
  return clampView({ s: view.s, x: view.x + dx, y: view.y + dy }, width, height);
}

/** 참가자 칩 클릭 한 번의 결과: 같은 칩이면 강조 해제, 다른 칩이면 그 칩 강조.
 * 대화로 가는 동작은 칩이 아니라 아래 막대의 "대화 열기" 버튼만 담당한다. */
export function chipFocusNext(focus, id) {
  return focus === id ? null : id;
}
