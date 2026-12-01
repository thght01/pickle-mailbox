import { describe, expect, it } from "vitest";
import { OFFICE_SEATS, assignOfficeSeats } from "../public/js/office-seats.js";

const person = (state: string, n: number) => ({ state, name: `p${n}` });

describe("office seats", () => {
  it("has 12 desks, 2 round tables of 4 and a lounge, all inside the 16:9 frame with unique ids", () => {
    const count = (kind: string) => OFFICE_SEATS.filter((s) => s.kind === kind).length;
    expect(count("desk")).toBe(12);
    expect(count("round")).toBe(8);
    expect(count("lounge")).toBeGreaterThan(0);
    expect(new Set(OFFICE_SEATS.map((s) => s.id)).size).toBe(OFFICE_SEATS.length);
    for (const s of OFFICE_SEATS) {
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(100);
      expect(s.y).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(100);
    }
    expect(OFFICE_SEATS.every((s) => ["r", "l", "t"].includes(s.side))).toBe(true);
    const spots = new Set(OFFICE_SEATS.map((s) => `${s.x},${s.y}`));
    expect(spots.size).toBe(OFFICE_SEATS.length);
  });

  it("seats workers at desks and resters at round tables, then spills over, then lists the rest", () => {
    const { seated, extra } = assignOfficeSeats([person("review", 1), person("working", 2), person("resting", 3)]);
    expect(seated.map((s) => [s.name, s.seat.kind])).toEqual([["p1", "desk"], ["p2", "desk"], ["p3", "round"]]);
    expect(extra).toEqual([]);

    const many = Array.from({ length: 14 }, (_, i) => person("working", i));
    const spill = assignOfficeSeats(many);
    expect(spill.seated.slice(0, 12).every((s) => s.seat.kind === "desk")).toBe(true);
expect(spill.seated[12].seat.kind).toBe("round");

    const full = assignOfficeSeats(Array.from({ length: OFFICE_SEATS.length + 3 }, (_, i) => person("resting", i)));
    expect(full.seated).toHaveLength(OFFICE_SEATS.length - 12);
    expect(full.extra).toHaveLength(15);
    expect(new Set(full.seated.map((s) => s.seat.id)).size).toBe(full.seated.length);
  });
});
