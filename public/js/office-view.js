// 오피스 맵 확대·이동 계산(화면과 무관한 순수 함수). view = { s: 배율, x, y }: 배경 상자의 기준 위치에서 더 이동한 px.
export const OFFICE_MIN_SCALE = 1;
export const OFFICE_MAX_SCALE = 4;
export const OFFICE_VIEW_RESET = Object.freeze({ s: 1, x: 0, y: 0 });

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

/** 배율은 1~4. 배경 그림 상자가 무대를 벗어나 빈 곳이 보이지 않도록 이동량을 묶는다.
 * world 를 주면 무대보다 넓은 상자(모바일 세로 무대)에서도 그 상자 안에서만 움직인다.
 * world = { w, h, left, top } — 무대 안에서 상자가 시작하는 위치(px, 음수 가능). */
export function clampView(view, width, height, world = null) {
  const s = clamp(Number.isFinite(view.s) ? view.s : 1, OFFICE_MIN_SCALE, OFFICE_MAX_SCALE);
  const x0 = Number.isFinite(view.x) ? view.x : 0;
  const y0 = Number.isFinite(view.y) ? view.y : 0;
  if (!world) return { s, x: clamp(x0, Math.min(0, width * (1 - s)), 0), y: clamp(y0, Math.min(0, height * (1 - s)), 0) };
  const { w, h, left = 0, top = 0 } = world;
  const minX = width - w * s - left; // 오른쪽 끝이 무대 왼쪽 끝에 닿는 지점
  const maxX = -left; // 왼쪽 끝이 무대 왼쪽 끝에 닿는 지점
  const minY = height - h * s - top;
  const maxY = -top;
  // 상자가 무대보다 좁아지면(아직 크기를 못 잰 순간) 양 끝을 묶을 수 없으니 가운데에 둔다.
  const x = minX > maxX ? ((width - w * s) / 2 || 0) : clamp(x0, minX, maxX);
  const y = minY > maxY ? ((height - h * s) / 2 || 0) : clamp(y0, minY, maxY);
  return { s, x: x === 0 ? 0 : x, y: y === 0 ? 0 : y };
}

/** (px, py) 지점이 화면에서 제자리에 머물도록 factor배 확대·축소한다. */
export function zoomAt(view, factor, px, py, width, height, world = null) {
  const s = clamp(view.s * factor, OFFICE_MIN_SCALE, OFFICE_MAX_SCALE);
  const ratio = s / view.s;
  return clampView({ s, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }, width, height, world);
}

export function panBy(view, dx, dy, width, height, world = null) {
  return clampView({ s: view.s, x: view.x + dx, y: view.y + dy }, width, height, world);
}

/** 참가자 칩 클릭 한 번의 결과: 같은 칩이면 강조 해제, 다른 칩이면 그 칩 강조.
 * 대화로 가는 동작은 칩이 아니라 아래 막대의 "대화 열기" 버튼만 담당한다. */
export function chipFocusNext(focus, id) {
  return focus === id ? null : id;
}
