// 오피스 맵 자리표. 좌표는 16:9 배경 그림(public/img/office-bg.png) 위의 % 값이다(x: 왼쪽에서, y: 위에서, 아바타 가운데 기준).
// 값은 Pickle이 배경 그림에서 확인한 좌표다. 그림을 바꾸면 이 표만 고치면 된다.
// kind: desk(책상) · round(원탁) · lounge(휴게 공간).
// 앉는 순서: 일하는 사람(검수 대기·열일 중)은 창가 책상 → 오른쪽 책상, 쉬는 사람은 원탁 → 휴게 공간.

const pts = (kind, prefix, list) => list.map(([x, y], i) => ({ id: `${prefix}-${i + 1}`, kind, x, y }));

const WINDOW_DESKS = pts("desk", "window", [[20, 42], [26, 36], [31, 30], [37, 24]]);
const TOP_ROUND = pts("round", "round-top", [[48, 35], [54, 38], [47, 45], [55, 45]]);
const BOTTOM_ROUND = pts("round", "round-bottom", [[46, 60], [53, 62], [45, 69], [52, 70]]);
const RIGHT_DESKS = pts("desk", "right", [[75, 36], [81, 43], [72, 50], [79, 57], [68, 63], [76, 68]]);
const LOUNGE_SEATS = pts("lounge", "lounge", [[20, 73], [27, 77]]);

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
/** 말풍선까지 포함한 한 자리의 대략적인 차지 범위(%): 가로 ±9, 위로 13, 아래로 5. */
export const OFFICE_SEAT_BOX = Object.freeze({ left: 9, right: 9, up: 13, down: 5 });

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
