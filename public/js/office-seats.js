// 오피스 맵 자리표. 좌표는 16:9 배경 그림(public/img/office-bg.png) 위의 % 값이다(x: 왼쪽에서, y: 위에서, 아바타 가운데 기준).
// 그림을 바꾸면 이 표만 고치면 된다. kind: desk(책상) · round(원탁) · lounge(휴게 공간).
// side: 말풍선이 아바타 옆 어느 쪽에 뜨는지(r 오른쪽 · l 왼쪽 · t 위). 가까운 자리끼리 서로 가리지 않게 정한다.
// 앞의 책상부터 일하는 사람이 앉고, 쉬는 사람은 원탁 → 휴게 공간 순으로 앉는다.

const DESK_Y = [20, 32, 44, 56, 68, 80];
const ROUND_TABLES = [
  { id: "round-a", x: 42, y: 36 },
  { id: "round-b", x: 58, y: 64 },
];
const ROUND_OFFSETS = [[-8, 0], [8, 0], [0, -12], [0, 12]];

function deskSeats() {
  const seats = [];
  DESK_Y.forEach((y, i) => {
    seats.push({ id: `desk-l${i + 1}`, kind: "desk", side: "r", x: 12, y });
    seats.push({ id: `desk-r${i + 1}`, kind: "desk", side: "l", x: 88, y });
  });
  return seats;
}

function roundSeats() {
  return ROUND_TABLES.flatMap((table) =>
    ROUND_OFFSETS.map(([dx, dy], i) => ({ id: `${table.id}-${i + 1}`, kind: "round", side: dx < 0 ? "t" : "r", x: table.x + dx, y: table.y + dy })),
  );
}

const LOUNGE_SEATS = [34, 44, 56, 66].map((x, i) => ({ id: `lounge-${i + 1}`, kind: "lounge", side: "t", x, y: 90 }));

export const OFFICE_ASPECT = "16 / 9";
export const OFFICE_BG_URL = "/img/office-bg.png";
export const OFFICE_SEATS = Object.freeze([...deskSeats(), ...roundSeats(), ...LOUNGE_SEATS]);
export const OFFICE_TABLES = Object.freeze(ROUND_TABLES);

const byKind = (kind) => OFFICE_SEATS.filter((seat) => seat.kind === kind);

/** people: [{ person, state }] 이미 정렬된 순서. state: working | review | resting.
 * 돌려주는 값: { seated: [{ person, state, seat }], extra: [{ person, state }] } — 자리가 모자라면 extra에 남긴다. */
export function assignOfficeSeats(people) {
  const desks = byKind("desk");
  const rounds = byKind("round");
  const lounge = byKind("lounge");
  const seated = [];
  const extra = [];
  const queues = { desk: [...desks], round: [...rounds], lounge: [...lounge] };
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
