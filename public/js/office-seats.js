// 오피스 맵 자리표. 좌표는 16:9 배경 그림(public/img/office-bg.png) 위의 % 값이다(x: 왼쪽에서, y: 위에서, 아바타 가운데 기준).
// 값은 Pickle이 배경 그림에서 확인한 좌표다. 그림을 바꾸면 이 표만 고치면 된다.
// kind: desk(책상) · round(원탁) · lounge(휴게 공간).
// bubble: 말풍선이 캐릭터 기준으로 열리는 방향(up·down·left·right). 원탁처럼 자리가 가까운 곳은
// 바깥쪽으로 벌어지게 잡아 말풍선끼리 겹치지 않게 한다. officeSeatBox 테스트가 이 배치를 검증한다.
// 앉는 순서: 일하는 사람(검수 대기·열일 중)은 창가 책상 → 오른쪽 책상, 쉬는 사람은 원탁 → 휴게 공간.

const pts = (kind, prefix, list) =>
  list.map(([x, y, bubble = "up"], i) => ({ id: `${prefix}-${i + 1}`, kind, x, y, bubble }));

const WINDOW_DESKS = pts("desk", "window", [[34, 29.1], [28, 37.6], [22.3, 45.1]]);
const TOP_ROUND = pts("round", "round-top", [[50.5, 36], [57.5, 36.5, "right"], [50.5, 49, "left"], [57.5, 48.5, "right"]]);
const BOTTOM_ROUND = pts("round", "round-bottom", [[46.5, 58.5, "left"], [53.5, 58.5, "right"], [46.5, 71, "down"], [53.5, 70.5, "right"]]);
const RIGHT_DESKS = pts("desk", "right", [[76.3, 37.3], [84.7, 41, "down"], [73.5, 49.1], [82.2, 52.9], [70.7, 60.3], [79.4, 64.1]]);
const LOUNGE_SEATS = pts("lounge", "lounge", [[21.3, 80.8, "left"], [29.4, 80.2], [33.9, 80.2, "down"]]);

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
  maxWidthPx: 116, // .office-seat .office-bubble max-width
  heightPx: 22, // 11px * 1.3 line-height + 위아래 padding
  gapPx: 2, // 자리 요소와 말풍선 사이(CSS calc 의 2px)
  seatWidthPct: 13, // .office-seat width (무대 너비의 %)
  seatHeightPx: 90, // 1200px 무대 기준 값(officeSeatHeight 참고). 실제 계산은 무대 폭을 따른다.
});

/** 자리 하나의 세로 크기(px): 캐릭터(자리 폭의 40%, 최대 64px) + 이름 알약 한 줄. */
export function officeSeatHeight(stageW) {
  const charW = Math.min(64, Math.max(20, 0.4 * 0.13 * stageW));
  return (charW * 80) / 64 + 12;
}
/** 테스트·검증에 쓰는 기준 무대 크기(16:9). */export const OFFICE_STAGE = Object.freeze({ width: 1200, height: 675 });

/** 좌석 군집의 가로 중심(%): 세로로 긴 무대에서 잘라 보여 줄 때 이 중심을 화면 가운데에 둔다. */
export const OFFICE_FOCUS_X = 53.5;

/** 무대 안에 배경 그림을 채우는 상자(px). 16:9 그림을 'cover' 로 채우므로 무대가 16:9보다 세로로 길면
 * 상자가 무대보다 넓어지고(좌우가 잘린다), 가로로 길면 위아래가 잘린다. 자리 % 값은 항상 이 상자 기준이라
 * 화면 비율이 달라도 캐릭터가 책상 위에 그대로 앉는다. left·top 은 무대 기준 상자의 시작점(음수 가능).
 * focusX(0~1)는 세로로 긴 무대에서 어느 지점을 화면 가운데에 둘지 정한다(기본: 그림 가운데). */
export function officeWorldBox(stageW, stageH, aspect = 16 / 9, focusX = 0.5) {
  const w = Math.max(1, Number(stageW) || 1);
  const h = Math.max(1, Number(stageH) || 1);
  const fitByWidth = w / aspect; // 가로를 꽉 채웠을 때 높이
  if (fitByWidth >= h) return { w, h: fitByWidth, left: 0, top: Math.round((h - fitByWidth) / 2) };
  const boxH = h;
  const boxW = h * aspect;
  const focus = Math.min(1, Math.max(0, Number(focusX) || 0.5));
  return { w: boxW, h: boxH, left: Math.round((w - boxW) / 2 - (focus - 0.5) * boxW), top: 0 };
}

/** 한 자리의 말풍선 상자(px). CSS 배치와 같은 계산:
 * up/down은 자리 가운데에 걸쳐 위·아래로, left/right는 자리 요소(폭 13%) 바깥 옆으로 연다. */
export function officeSeatBox(seat, stageW = OFFICE_STAGE.width, stageH = OFFICE_STAGE.height) {
  const cx = (seat.x / 100) * stageW;
  const cy = (seat.y / 100) * stageH;
  const bw = OFFICE_BUBBLE.maxWidthPx;
  const bh = OFFICE_BUBBLE.heightPx;
  const halfW = ((OFFICE_BUBBLE.seatWidthPct / 100) * stageW) / 2;
  const halfH = officeSeatHeight(stageW) / 2;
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

/** 아직 아무도 앉지 않은 자리(회색 장식 캐릭터로 채운다). */
export function emptyOfficeSeats(seated) {
  const used = new Set(seated.map((entry) => entry.seat.id));
  return OFFICE_SEATS.filter((seat) => !used.has(seat.id));
}

const overlap = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/** 자리 캐릭터의 대략적인 상자(px). */
export function officeSeatBodyBox(seat, stageW = OFFICE_STAGE.width, stageH = OFFICE_STAGE.height) {
  const cx = (seat.x / 100) * stageW;
  const cy = (seat.y / 100) * stageH;
  const charW = Math.min(64, Math.max(20, 0.4 * 0.13 * stageW));
  const charH = (charW * 80) / 64;
  return { l: cx - charW / 2, r: cx + charW / 2, t: cy - charH / 2, b: cy + charH / 2 };
}

/** 자리 이름 알약의 대략적인 상자(px). 캐릭터 아래 가운데에 놓이는 이름표라, 말풍선이 이 위로 열리면
 * 글자가 가려진다. 이름 길이로 폭을 어림한다(CSS 의 9~11px 글자 기준). */
export function officeSeatLabelBox(seat, name, stageW = OFFICE_STAGE.width, stageH = OFFICE_STAGE.height) {
  const cx = (seat.x / 100) * stageW;
  const cy = (seat.y / 100) * stageH;
  const charW = Math.min(64, Math.max(20, 0.4 * 0.13 * stageW));
  const charH = (charW * 80) / 64;
  const width = Math.min(96, Math.max(24, String(name ?? "").length * 9 + 10));
  const top = cy + charH / 2 - 8; // CSS 의 이름 알약 margin-top(-6px) 만큼 위로 당겨 잡는다
  return { l: cx - width / 2, r: cx + width / 2, t: top, b: top + 16 };
}

/** 기본으로 띄울 말풍선. 우선순위(검수 대기 → 열일 중 → 쉬는 중) 순으로, 이미 고른 말풍선·네온 사인·
 * 무대 밖으로 나가는 자리는 건너뛰고 서로 겹치지 않는 자리만 고른다. 같은 순위 안에서는 이미 고른 자리에서
 * 가장 먼 자리를 먼저 골라 말풍선이 한쪽에 몰리지 않게 한다.
 * 돌려주는 값: [{ seatId, bubble }] (최대 max개). 화면 밖으로 나가는 방향은 다른 쪽으로 바꿔 단다. */
export function pickOfficeBubbles(seated, { stageW = OFFICE_STAGE.width, stageH = OFFICE_STAGE.height, view = null, max = 3 } = {}) {
  const rank = { review: 0, working: 1, resting: 2 };
  // view: 실제로 보이는 부분(배경 상자 좌표계). 없으면 상자 전체가 보인다고 본다.
  const viewX = view ? view.x : 0;
  const viewY = view ? view.y : 0;
  const viewW = view ? view.w : stageW;
  const viewH = view ? view.h : stageH;
  const sign = {
    l: (OFFICE_KEEP_CLEAR.x1 / 100) * stageW,
    r: (OFFICE_KEEP_CLEAR.x2 / 100) * stageW,
    t: (OFFICE_KEEP_CLEAR.y1 / 100) * stageH,
    b: (OFFICE_KEEP_CLEAR.y2 / 100) * stageH,
  };
  const groups = new Map();
  seated.forEach((entry, index) => {
    const key = rank[entry.state] ?? 9;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ entry, index });
  });
  const picked = [];
  const boxes = [];
  const pickedSeats = [];
  // 다른 자리의 이름 알약은 가리지 않는다(자기 이름표는 제외).
  const labels = seated.map((entry) => ({
    seatId: entry.seat.id,
    box: officeSeatLabelBox(entry.seat, entry.person?.name, stageW, stageH),
  }));
  // 자리마다 정해진 방향이 화면 밖으로 나가거나 이름표를 가리면 다음 방향을 시도한다.
  const roomFor = (seat, strict) => {
    for (const bubble of [seat.bubble, "up", "down", "right", "left"]) {
      const box = officeSeatBox({ ...seat, bubble }, stageW, stageH);
      if (box.l < viewX || box.r > viewX + viewW || box.t < viewY || box.b > viewY + viewH) continue;
      if (overlap(box, sign)) continue;
      // 자기 이름표까지 가리면 안 된다(아래로 여는 말풍선이 이름을 덮는 경우).
      if (labels.some((label) => overlap(label.box, box))) continue;
      // strict: 이웃 캐릭터도 가리지 않는 자리만. 모자라면 느슨하게(이름표만 보호) 채운다.
      if (strict && seated.some((entry) => entry.seat.id !== seat.id && overlap(officeSeatBodyBox(entry.seat, stageW, stageH), box))) continue;
      if (boxes.some((taken) => overlap(taken, box))) continue;
      return { box, bubble };
    }
    return null;
  };
  for (const key of [...groups.keys()].sort((a, b) => a - b)) {
    for (const strict of [true, false]) {
      const pool = groups.get(key).map((item) => item).sort((a, b) => a.index - b.index);
      while (picked.length < max && pool.length) {
        const fits = pool
          .filter((item) => !picked.some((pick) => pick.seatId === item.entry.seat.id))
          .map((item) => ({ ...item, ...roomFor(item.entry.seat, strict) }))
          .filter((item) => item.box);
        if (!fits.length) break;
        let best = fits[0];
        let bestDistance = -1;
        for (const candidate of fits) {
          const distance = pickedSeats.length
            ? Math.min(...pickedSeats.map((seat) => Math.hypot(candidate.entry.seat.x - seat.x, candidate.entry.seat.y - seat.y)))
            : 1;
          if (distance > bestDistance) { bestDistance = distance; best = candidate; }
        }
        picked.push({ seatId: best.entry.seat.id, bubble: best.bubble });
        boxes.push(best.box);
        pickedSeats.push(best.entry.seat);
      }
    }
  }
  return picked;
}
