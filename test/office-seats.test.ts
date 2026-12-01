import { describe, expect, it } from "vitest";
import {
  OFFICE_BUBBLE,
  OFFICE_FOCUS_X,
  OFFICE_KEEP_CLEAR,
  OFFICE_SEATS,
  OFFICE_SEAT_SPAN,
  OFFICE_STAGE,
  assignOfficeSeats,
  emptyOfficeSeats,
  officeNameKey,
  officeSeatBodyBox,
  officeSeatBox,
  officeSeatLabelBox,
  officeUniqueByName,
  officeWorldBox,
  pickOfficeBubbles,
  officeBubbleText,
} from "../public/js/office-seats.js";
import { officeCharacterId, officeCharacterSvg, OFFICE_CHARACTER_IDS } from "../public/js/office-characters.js";

const person = (state: string, n: number) => ({ state, name: `p${n}` });
const coords = (kind: string) => OFFICE_SEATS.filter((s) => s.kind === kind).map((s) => [s.x, s.y]);
const bubbles = (kind: string) => OFFICE_SEATS.filter((s) => s.kind === kind).map((s) => s.bubble);
const seatById = (id: string) => OFFICE_SEATS.find((s) => s.id === id);

type Box = { l: number; r: number; t: number; b: number };
const overlaps = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

describe("office seats", () => {
  it("matches the 1672×941 background coordinates", () => {
    // 인스팅트가 실제 배경 그림(1672×941)에서 찍은 책상·원탁·휴게 자리 좌표
    expect(coords("desk")).toEqual([
      [34, 29.1], [28, 37.6], [22.3, 45.1], // window desks
      [76.3, 37.3], [84.7, 41], [73.5, 49.1], [82.2, 52.9], [70.7, 60.3], [79.4, 64.1], // right area
    ]);
    expect(coords("round")).toEqual([
      [50.5, 36], [57.5, 36.5], [50.5, 49], [57.5, 48.5], // top-center table
      [46.5, 58.5], [53.5, 58.5], [46.5, 71], [53.5, 70.5], // bottom-center table
    ]);
    expect(coords("lounge")).toEqual([[21.3, 80.8], [29.4, 80.2], [33.9, 80.2]]);
    expect(OFFICE_SEATS).toHaveLength(20);
  });

  it("has an explicit bubble direction on every seat, fanning out at the round tables", () => {
    for (const s of OFFICE_SEATS) expect(["up", "down", "left", "right"]).toContain(s.bubble);
    // 원탁 4자리는 상하좌우로 벌어져 말풍선이 서로를 가리지 않는다
    expect(bubbles("round")).toEqual(["up", "right", "left", "right", "left", "right", "down", "right"]);
  });

  it("has unique ids and positions, all inside the frame", () => {
    expect(new Set(OFFICE_SEATS.map((s) => s.id)).size).toBe(OFFICE_SEATS.length);
    expect(new Set(OFFICE_SEATS.map((s) => `${s.x},${s.y}`)).size).toBe(OFFICE_SEATS.length);
    for (const s of OFFICE_SEATS) {
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(100);
      expect(s.y).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(100);
    }
  });

  it("keeps the PICKLE OFFICE sign area free of every bubble box at 1200px", () => {
    const { x1, y1, x2, y2 } = OFFICE_KEEP_CLEAR;
    expect(x1 <= 72 && 72 <= x2 && y1 <= 15 && 15 <= y2).toBe(true); // the sign at (72,15) is inside the zone
    const sign: Box = {
      l: (x1 / 100) * OFFICE_STAGE.width,
      r: (x2 / 100) * OFFICE_STAGE.width,
      t: (y1 / 100) * OFFICE_STAGE.height,
      b: (y2 / 100) * OFFICE_STAGE.height,
    };
    for (const s of OFFICE_SEATS) {
      const box = officeSeatBox(s, OFFICE_STAGE.width, OFFICE_STAGE.height);
      expect(overlaps(box, sign), `${s.id} bubble covers the sign`).toBe(false);
    }
  });

  it("keeps every bubble box inside the stage at 1200px", () => {
    for (const s of OFFICE_SEATS) {
      const box = officeSeatBox(s, OFFICE_STAGE.width, OFFICE_STAGE.height);
      expect(box.l, `${s.id} left edge`).toBeGreaterThanOrEqual(0);
      expect(box.r, `${s.id} right edge`).toBeLessThanOrEqual(OFFICE_STAGE.width);
      expect(box.t, `${s.id} top edge`).toBeGreaterThanOrEqual(0);
      expect(box.b, `${s.id} bottom edge`).toBeLessThanOrEqual(OFFICE_STAGE.height);
    }
  });

  it("never puts a bubble over another seat's name pill", () => {
    const people = ["피클", "인스팅트", "뮤즈", "부이", "팰리", "키링", "큐", "하크", "포크", "클로드"];
    const seated = OFFICE_SEATS.map((seat, i) => ({ state: i < 4 ? "working" : "resting", seat, person: { name: people[i % people.length] } }));
    for (const [stageW, stageH] of [[OFFICE_STAGE.width, OFFICE_STAGE.height], [533, 300]]) {
      const picked = pickOfficeBubbles(seated, { stageW, stageH, max: 4 });
      for (const pick of picked) {
        const box = officeSeatBox({ ...seatById(pick.seatId)!, bubble: pick.bubble }, stageW, stageH);
        for (const entry of seated) {
          if (entry.seat.id === pick.seatId) continue;
          const label = officeSeatLabelBox(entry.seat, entry.person.name, stageW, stageH);
          expect(overlaps(box, label), `${pick.seatId} bubble covers ${entry.seat.id} label at ${stageW}`).toBe(false);
        }
      }
    }
  });

  it("picks only non-overlapping bubbles, review first, never more than asked", () => {
    const seated = OFFICE_SEATS.map((seat, i) => ({ state: i === 5 ? "review" : i % 2 ? "working" : "resting", seat }));
    for (const [stageW, stageH, max] of [[OFFICE_STAGE.width, OFFICE_STAGE.height, 4], [640, 360, 3], [390, 360, 3]]) {
      const picked = pickOfficeBubbles(seated, { stageW, stageH, max });
      expect(picked.length).toBeGreaterThanOrEqual(2);
      expect(picked.length).toBeLessThanOrEqual(max);
      const boxes = picked.map((pick) => officeSeatBox({ ...seatById(pick.seatId)!, bubble: pick.bubble as "up" }, stageW, stageH));
      for (const box of boxes) {
        expect(box.l).toBeGreaterThanOrEqual(0);
        expect(box.r).toBeLessThanOrEqual(stageW);
        expect(box.t).toBeGreaterThanOrEqual(0);
        expect(box.b).toBeLessThanOrEqual(stageH);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(overlaps(boxes[i], boxes[j]), `${picked[i].seatId} and ${picked[j].seatId} overlap at ${stageW}`).toBe(false);
        }
      }
    }
    // 16:9 무대에서는 검수 대기 자리가 늘 첫 번째
    const wide = pickOfficeBubbles(seated, { max: 4 });
    expect(wide[0].seatId).toBe(OFFICE_SEATS[5].id);
    // 같은 순위에서는 서로 먼 자리를 골라 말풍선이 한쪽에 몰리지 않는다
    const xs = wide.map((pick) => seatById(pick.seatId)!.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(30);
  });
});

describe("office world box", () => {
  it("uses exactly the stage when it is already 16:9", () => {
    expect(officeWorldBox(1200, 675)).toEqual({ w: 1200, h: 675, left: 0, top: 0 });
  });

  it("keeps the full 20-seat span on screen on a tall phone stage", () => {
    const box = officeWorldBox(372, 268, 16 / 9, OFFICE_FOCUS_X / 100);
    // 미니멀 16:9 상자는 폰 무대(372×268)에서 465×262 정도로 잡힌다
    expect(box.w).toBeGreaterThan(372);
    expect(box.w).toBeLessThan(372 / (OFFICE_BUBBLE.seatWidthPct / 100) - 1);
    expect(box.h).toBeGreaterThan(250);
    expect(box.h).toBeLessThanOrEqual(268);
    for (const seat of OFFICE_SEATS) {
      const body = officeSeatBodyBox(seat, box.w, box.h);
      const label = officeSeatLabelBox(seat, "인스팅트", box.w, box.h);
      for (const part of [body, label]) {
        expect(box.left + part.l, `${seat.id} left edge`).toBeGreaterThanOrEqual(0);
        expect(box.left + part.r, `${seat.id} right edge`).toBeLessThanOrEqual(372);
      }
    }
  });

  it("never lets the edge seats or their name pills leave the stage on any phone size", () => {
    // 실제 폰 폭(320~430)과 카드 안쪽 여백을 뺀 무대 크기들. 세로로 긴 무대에서도 좌우가 잘리면 안 된다.
    const stages: [number, number][] = [
      [320, 230], [372, 268], [390, 280], [390, 300], [414, 300], [430, 310], [390, 360], [768, 420], [820, 300],
    ];
    for (const [w, h] of stages) {
      const box = officeWorldBox(w, h, 16 / 9, OFFICE_FOCUS_X / 100);
      // 배경 상자가 무대보다 높으면(넓고 낮은 화면) 위아래는 잘리는 것이 맞다. 그때는 좌우만 지킨다.
      const verticalFits = box.h <= h + 0.5;
      for (const seat of OFFICE_SEATS) {
        const body = officeSeatBodyBox(seat, box.w, box.h);
        const label = officeSeatLabelBox(seat, "인스팅트", box.w, box.h);
        for (const part of [body, label]) {
          expect(box.left + part.l, `${seat.id} left at ${w}x${h}`).toBeGreaterThanOrEqual(0);
          expect(box.left + part.r, `${seat.id} right at ${w}x${h}`).toBeLessThanOrEqual(w);
          if (!verticalFits) continue;
          expect(box.top + part.t, `${seat.id} top at ${w}x${h}`).toBeGreaterThanOrEqual(0);
          expect(box.top + part.b, `${seat.id} bottom at ${w}x${h}`).toBeLessThanOrEqual(h);
        }
      }
    }
  });

  it("crops the top and bottom on a wide, short stage", () => {
    expect(officeWorldBox(1000, 300)).toEqual({ w: 1000, h: 562.5, left: 0, top: -131 });
  });
});

describe("office participants by name", () => {
  const person = (name: string, id: string, seen: number, text = 0) => ({
    participant_id: id,
    name,
    last_seen_at: seen,
    last_text_at: text,
  });

  it("keeps the assistant's own task on the bubble in quiet and chatty modes", () => {
    const base = { label: "회의 중", status: "meeting", statusTask: "주간 회의", excerpt: "마지막으로 올린 글" };
    expect(officeBubbleText({ ...base, chatty: false })).toBe("회의 중 · 주간 회의");
    expect(officeBubbleText({ ...base, chatty: true })).toBe("마지막으로 올린 글 · 주간 회의");
    // 할 일이 없거나 직접 올린 상태가 아니면 말풍선은 그대로
    expect(officeBubbleText({ ...base, statusTask: null, chatty: false })).toBe("회의 중");
    expect(officeBubbleText({ ...base, status: null, chatty: false })).toBe("회의 중");
    expect(officeBubbleText({ ...base, statusTask: null, chatty: true })).toBe("마지막으로 올린 글");
  });

  it("seats off-duty assistants at the tables and lounge like resting ones", () => {
    const { seated } = assignOfficeSeats([
      { state: "working", name: "w" }, { state: "off", name: "o" }, { state: "meeting", name: "m" }, { state: "resting", name: "r" },
    ]);
    expect(seated.map((s) => [s.name, s.seat.kind])).toEqual([
      ["w", "desk"], ["o", "round"], ["m", "desk"], ["r", "round"],
    ]);
  });

  it("keeps one participant per assistant name, the most recently active one", () => {
    const raw = [
      person("피클", "p-old", 100),
      person("인스팅트", "i-1", 300),
      person("피클", "p-new", 900),
      person("뮤즈", "m-1", 50),
      person("인스팅트", "i-2", 200),
      person("피클", "p-text", 400, 1200), // 마지막 글이 가장 최근이면 그 참가자가 대표
    ];
    const kept = officeUniqueByName(raw);
    expect(kept.map((p) => p.participant_id)).toEqual(["i-1", "m-1", "p-text"]);
    expect(new Set(kept.map((p) => p.name)).size).toBe(kept.length);
    // 원래 배열은 건드리지 않는다
    expect(raw).toHaveLength(6);
  });

  it("falls back to the participant id when a name is empty", () => {
    const raw = [person("", "a", 10), person("  ", "b", 20), person("", "c", 30)];
    expect(officeUniqueByName(raw)).toHaveLength(3);
    expect(officeNameKey({ name: "  ", participant_id: "z" })).toBe("z");
  });
});

describe("seat assignment extras", () => {
  it("lists the seats nobody took", () => {
    const { seated } = assignOfficeSeats([person("working", 1), person("resting", 2)]);
    const empty = emptyOfficeSeats(seated);
    expect(empty).toHaveLength(18);
    expect(empty.map((s) => s.id)).not.toContain("window-1");
  });
});

describe("office characters", () => {
  it("draws a self-contained SVG for every assistant without external assets", () => {
    for (const id of OFFICE_CHARACTER_IDS) {
      const svg = officeCharacterSvg(id);
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).toContain('viewBox="0 0 64 80"');
      expect(svg).not.toContain("style="); // CSP: style 속성은 막힌다
      expect(svg).not.toContain("<image");
      expect(svg).not.toContain("url(");
      expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
    }
    expect(new Set(OFFICE_CHARACTER_IDS).size).toBe(OFFICE_CHARACTER_IDS.length);
  });

  it("gives the empty seats a gray character with closed eyes", () => {
    const idle = officeCharacterSvg("python", { idle: true });
    expect(idle).toContain("#AEB4BC");
    expect(idle).not.toContain("#241E1B"); // 웃는 눈이 아니라 감은 눈
  });

  it("draws every assistant seated on a chair, not standing on feet", () => {
    for (const id of OFFICE_CHARACTER_IDS) {
      const svg = officeCharacterSvg(id);
      // 의자 등받이·좌판과 바닥 그림자가 들어 있어야 앉은 자세로 읽힌다.
      expect(svg, `${id} chair back`).toContain('fill="#3A3B44"');
      expect(svg, `${id} seat cushion`).toContain('fill="#33343C"');
      expect(svg, `${id} floor shadow`).toContain('rx="15.6" ry="3.2"');
      // 다리·발처럼 아래로 길게 뻗은 몸통(예전 서 있는 모양)은 그리지 않는다.
      expect(svg).not.toContain("72.4");
    }
  });

  it("maps each assistant name to its own character", () => {
    expect(officeCharacterId({ name: "피클" })).toBe("pickle");
    expect(officeCharacterId({ name: "인스팅트" })).toBe("instinct");
    expect(officeCharacterId({ name: "뮤즈" })).toBe("muse");
    expect(officeCharacterId({ name: "부이" })).toBe("vooy");
    expect(officeCharacterId({ name: "팰리" })).toBe("pali");
    expect(officeCharacterId({ name: "키링" })).toBe("keyring");
    expect(officeCharacterId({ name: "하크" })).toBe("hark");
    expect(officeCharacterId({ name: "큐" })).toBe("cue");
    expect(officeCharacterId({ name: "포크" })).toBe("fork");
    expect(officeCharacterId({ name: "이름없는비서" }, "pickle")).toBe("pickle");
    expect(officeCharacterId({ name: "이름없는비서" }, "없는종류")).toBe("other");
    expect(officeCharacterId(null)).toBe("other");
  });
});
