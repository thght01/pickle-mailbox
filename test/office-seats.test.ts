import { describe, expect, it } from "vitest";
import {
  OFFICE_KEEP_CLEAR,
  OFFICE_SEATS,
  OFFICE_STAGE,
  assignOfficeSeats,
  officeSeatBox,
} from "../public/js/office-seats.js";

const person = (state: string, n: number) => ({ state, name: `p${n}` });
const coords = (kind: string) => OFFICE_SEATS.filter((s) => s.kind === kind).map((s) => [s.x, s.y]);
const bubbles = (kind: string) => OFFICE_SEATS.filter((s) => s.kind === kind).map((s) => s.bubble);

type Box = { l: number; r: number; t: number; b: number };
const overlaps = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

describe("office seats", () => {
  it("matches the confirmed 16:9 background coordinates", () => {
    expect(coords("desk")).toEqual([
      [20, 42], [26, 36], [31, 30], [37, 24], // window desks
      [75, 36], [81, 43], [72, 50], [79, 57], [68, 63], [76, 68], // right area
    ]);
    expect(coords("round")).toEqual([
      [48, 35], [54, 38], [47, 45], [55, 45], // top-center table
      [46, 60], [53, 62], [45, 69], [52, 70], // bottom-center table
    ]);
    expect(coords("lounge")).toEqual([[20, 73], [27, 77]]);
    expect(OFFICE_SEATS).toHaveLength(20);
  });

  it("has an explicit bubble direction on every seat, fanning out at the round tables", () => {
    for (const s of OFFICE_SEATS) expect(["up", "down", "left", "right"]).toContain(s.bubble);
    // 원탁 4자리는 상하좌우로 벌어져 말풍선이 서로를 가리지 않는다
    expect(bubbles("round")).toEqual(["up", "right", "left", "down", "up", "right", "left", "down"]);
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

  it("never overlaps two bubble boxes at the 1200px stage, even at max bubble width", () => {
    const boxes = OFFICE_SEATS.map((s) => ({ seat: s, box: officeSeatBox(s, OFFICE_STAGE.width, OFFICE_STAGE.height) }));
    for (const { seat, box } of boxes) {
      // 무대 밖으로 나가는 말풍선도 없어야 한다
      expect(box.l, `${seat.id} left edge`).toBeGreaterThanOrEqual(0);
      expect(box.r, `${seat.id} right edge`).toBeLessThanOrEqual(OFFICE_STAGE.width);
      expect(box.t, `${seat.id} top edge`).toBeGreaterThanOrEqual(0);
      expect(box.b, `${seat.id} bottom edge`).toBeLessThanOrEqual(OFFICE_STAGE.height);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(
          overlaps(boxes[i].box, boxes[j].box),
          `${boxes[i].seat.id} and ${boxes[j].seat.id} bubbles overlap`,
        ).toBe(false);
      }
    }
  });

  it("seatsworkers at window then right desks, resters at round tables then lounge", () => {
    const { seated, extra } = assignOfficeSeats([person("review", 1), person("working", 2), person("resting", 3), person("resting", 4)]);
    expect(seated.map((s) => [s.name, s.seat.id])).toEqual([
      ["p1", "window-1"], ["p2", "window-2"], ["p3", "round-top-1"], ["p4", "round-top-2"],
    ]);
    expect(extra).toEqual([]);
    const workers = assignOfficeSeats(Array.from({ length: 6 }, (_, i) => person("working", i)));
    expect(workers.seated.map((s) => s.seat.id.split("-")[0])).toEqual(["window", "window", "window", "window", "right", "right"]);
  });

  it("spills workers to tables then lounge, and lists the rest as extra", () => {
    const many = assignOfficeSeats(Array.from({ length: 11 }, (_, i) => person("working", i)));
    expect(many.seated[10].seat.kind).toBe("round");
    const resters = assignOfficeSeats(Array.from({ length: 12 }, (_, i) => person("resting", i)));
    expect(resters.seated.map((s) => s.seat.kind)).toEqual([...Array(8).fill("round"), "lounge", "lounge"]);
    expect(resters.extra).toHaveLength(2);
    const all = assignOfficeSeats(Array.from({ length: 25 }, (_, i) => person("working", i)));
    expect(all.seated).toHaveLength(20);
    expect(all.extra).toHaveLength(5);
    expect(new Set(all.seated.map((s) => s.seat.id)).size).toBe(20);
  });
});
