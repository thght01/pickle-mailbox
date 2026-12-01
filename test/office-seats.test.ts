import { describe, expect, it } from "vitest";
import { OFFICE_KEEP_CLEAR, OFFICE_SEATS, OFFICE_SEAT_BOX, assignOfficeSeats } from "../public/js/office-seats.js";

const person = (state: string, n: number) => ({ state, name: `p${n}` });
const coords = (kind: string) => OFFICE_SEATS.filter((s) => s.kind === kind).map((s) => [s.x, s.y]);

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

  it("keeps the PICKLE OFFICE sign area free of any avatar or bubble", () => {
    const { x1, y1, x2, y2 } = OFFICE_KEEP_CLEAR;
    expect(x1 <= 72 && 72 <= x2 && y1 <= 15 && 15 <= y2).toBe(true); // the sign at (72,15) is inside the zone
    for (const s of OFFICE_SEATS) {
      const box = { l: s.x - OFFICE_SEAT_BOX.left, r: s.x + OFFICE_SEAT_BOX.right, t: s.y - OFFICE_SEAT_BOX.up, b: s.y + OFFICE_SEAT_BOX.down };
      const overlaps = box.l < x2 && box.r > x1 && box.t < y2 && box.b > y1;
      expect(overlaps, `${s.id} covers the sign`).toBe(false);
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
