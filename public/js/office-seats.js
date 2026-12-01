// 오피스 맵 자리표. 좌표는 16:9 배경 그림(public/img/office-bg.png) 위의 % 값이다(x: 왼쪽에서, y: 위에서, 아바타 가운데 기준).
// 값은 Pickle이 배경 그림에서 확인한 좌표다. 그림을 바꾸면 이 표만 고치면 된다.
// kind: desk(책상) · round(원탁) · lounge(휴게 공간).
// bubble: 말풍선이 아바타 기준으로 열리는 방향(up·down·left·right). 원탁처럼 자리가 가까운 곳은
// 바깥쪽으로 벌어지게 잡아 말풍선끼리 겹치지 않게 한다. officeSeatBox 테스트가 이 배치를 검증한다.
// 앉는 순서: 일하는 사람(검수 대기·열일 중)은 창가 책상 → 오른쪽 책상, 쉬는 사람은 원탁 → 휴게 공간.

const pts = (kind, prefix, list) =>
  list.map(([x, y, bubble = "up"], i) => ({ id: `${prefix}-${i + 1}`, kind, x, y, bubble }));

const WINDOW_DESKS = pts("desk", "window", [[20, 42], [26, 36], [31, 30], [37, 24]]);
const TOP_ROUND = pts("round", "round-top", [[48, 35], [54, 38, "right"], [47, 45, "left"], [55, 45, "down"]]);
const BOTTOM_ROUND = pts("round", "round-bottom", [[46, 60], [53, 62, "right"], [45, 69, "left"], [52, 70, "down"]]);
const RIGHT_DESKS = pts("desk", "right", [[75, 36], [81, 43], [72, 50], [79, 57], [68, 63], [76, 68, "down"]]);
const LOUNGE_SEATS = pts("lounge", "lounge", [[20, 73], [27, 77, "down"]]);

export const OFFICE_ASPECT = "16 / 9";
export const OFFICE_BG_URL = "/img/office-bg.png";
export const OFFICE_SEATS = Object.freeze([...WINDOW_DESKS, ...RIGHT_DESKS, ...TOP_ROUND, ...BOTTOM_ROUND, ...LOUNGE_SEATS]);
// 원탁 가운데(그림이 없을 때 대신 그리는 탁자 위치): 두 원탁 자리의 평균.
const center = (seats) => ({
  x: Math.round(seats.reduce((s, p) => s + p.x, 0) / seats.length),
  y: Math.round(seats.reduce((s, p) => s + p.y, 0) / seats.length),
});
export const OFFICE_TABLES = Object.freeze([
  { id: "round-top", ...center(TOP_ROUND) },
  { id: "round-bottom", ...center(BOTTOM_ROUND) },
]);
/** 'PICKLE OFFICE' 네온 사인 자리(%): 아바타·말풍선이 이 상자를 가리면 안 된다. */
export const OFFICE_KEEP_CLEAR = Object.freeze({ x1: 62, y1: 8, x2: 82, y2: 22 });

/** 말풍선 크기·간격. styles.css 의 .office-seat / .office-seat .office-bubble 값과 맞춰야 한다.
 * 너비는 최악의 경우(max-width) 기준이다. 실제 글자가 짧으면 이보다 좁다. */
export const OFFICE_BUBBLE = Object.freeze({
  maxWidthPx: 140, // .office-seat .office-bubble max-width
  heightPx: 22, // 11px * 1.3 line-height + 위아래 padding
  gapPx: 2, // 자리 요소와 말풍선 사이(CSS calc 의 2px)
  seatWidthPct: 12, // .office-seat width (무대 너비의 %)
  seatHeightPx: 40, // 아바타 24px(.avatar-sm) + 이름 한 줄
});
/** 테스트·검증에 쓰는 기준 무대 크기(16:9). */
export const OFFICE_STAGE = Object.freeze({ width: 1200, height: 675 });

/** 한 자리의 말풍선 상자(px). CSS 배치와 같은 계산:
 * up/down은 자리 가운데에 걸쳐 위·아래로, left/right는 자리 요소(폭 12%) 바깥 옆으로 연다. */
export function officeSeatBox(seat, stageW = OFFICE_STAGE.width, stageH = OFFICE_STAGE.height) {
  const cx = (seat.x / 100) * stageW;
  const cy = (seat.y / 100) * stageH;
  const bw = OFFICE_BUBBLE.maxWidthPx;
  const bh = OFFICE_BUBBLE.heightPx;
  const halfW = ((OFFICE_BUBBLE.seatWidthPct / 100) * stageW) / 2;
  const halfH = OFFICE_BUBBLE.seatHeightPx / 2;
  const gap = OFFICE_BUBBLE.gapPx;
  switch (seat.bubble) {
    case "down":
      return { l: cx - bw / 2, r: cx + bw / 2, t: cy + halfH + gap, b: cy + halfH + gap + bh };
    case "left":
      return { l: cx - halfW - gap - bw, r: cx - halfW - gap, t: cy - bh / 2, b: cy + bh / 2 };
    case "right":
      return { l: cx + halfW + gap, r: cx + halfW + gap + bw, t: cy - bh / 2, b: cy + bh / 2 };
    default: // "up"
      return { l: cx - bw / 2, r: cx + bw / 2, t: cy - halfH - gap - bh, b: cy - halfH - gap };
  }
}

const byKind = (kind) => OFFICE_SEATS.filter((seat) => seat.kind === kind);

/** people: [{ person, state }] 이미 정렬된 순서. state: working | review | resting.
 * 돌려주는 값: { seated: [{ person, state, seat }], extra: [{ person, state }] } — 자리가 모자라면 extra에 남긴다. */
export function assignOfficeSeats(people) {
  const queues = { desk: byKind("desk"), round: byKind("round"), lounge: byKind("lounge") };
  const seated = [];
  const extra = [];
  const take = (order) => {
    for (const kind of order) if (queues[kind].length) return queues[kind].shift();
    return null;
  };
  for (const entry of people) {
    const seat = entry.state === "resting" ? take(["round", "lounge"]) : take(["desk", "round", "lounge"]);
    if (seat) seated.push({ ...entry, seat });
    else extra.push(entry);
  }
  return { seated, extra };
}
