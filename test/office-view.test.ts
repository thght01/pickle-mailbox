import { describe, expect, it } from "vitest";
import { OFFICE_MAX_SCALE, clampView, panBy, zoomAt } from "../public/js/office-view.js";

const W = 800;
const H = 450;

describe("office view", () => {
  it("clamps scale to 1..4 and keeps the picture covering the stage", () => {
    expect(clampView({ s: 9, x: 0, y: 0 }, W, H).s).toBe(OFFICE_MAX_SCALE);
    expect(clampView({ s: 0.2, x: 50, y: 50 }, W, H)).toEqual({ s: 1, x: 0, y: 0 });
    expect(clampView({ s: 2, x: 100, y: 100 }, W, H)).toEqual({ s: 2, x: 0, y: 0 });
    expect(clampView({ s: 2, x: -9999, y: -9999 }, W, H)).toEqual({ s: 2, x: -W, y: -H });
    expect(clampView({ s: Number.NaN, x: Number.NaN, y: 3 }, W, H)).toEqual({ s: 1, x: 0, y: 0 });
  });

  it("zooms around a point so that point stays put", () => {
    const v = zoomAt({ s: 1, x: 0, y: 0 }, 2, 400, 225, W, H);
    expect(v).toEqual({ s: 2, x: -400, y: -225 });
    // 확대 전후 같은 지점(400,225)이 화면에서 같은 자리
    expect((400 - v.x) / v.s).toBe(400);
    const corner = zoomAt({ s: 1, x: 0, y: 0 }, 2, 0, 0, W, H);
    expect(corner).toEqual({ s: 2, x: 0, y: 0 });
    expect(zoomAt({ s: 4, x: -W * 3, y: -H * 3 }, 2, 100, 100, W, H).s).toBe(4);
    expect(zoomAt(v, 0.25, 400, 225, W, H)).toEqual({ s: 1, x: 0, y: 0 });
  });

  it("pans only when zoomed in and never past the edges", () => {
    expect(panBy({ s: 1, x: 0, y: 0 }, -50, -50, W, H)).toEqual({ s: 1, x: 0, y: 0 });
    expect(panBy({ s: 2, x: 0, y: 0 }, -50, -30, W, H)).toEqual({ s: 2, x: -50, y: -30 });
    expect(panBy({ s: 2, x: -790, y: 0 }, -50, 20, W, H)).toEqual({ s: 2, x: -W, y: 0 });
  });
});
