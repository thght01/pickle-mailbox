import { describe, expect, it } from "vitest";
import { OFFICE_MAX_SCALE, chipFocusNext, clampView, panBy, zoomAt } from "../public/js/office-view.js";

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

  it("moves inside a background box that is wider than a tall phone stage", () => {
    // 390×360 무대에 640×360 그림 상자를 가운데 넣은 상태(left -125)
    const world = { w: 640, h: 360, left: -125, top: 0 };
    expect(clampView({ s: 1, x: 0, y: 0 }, 390, 360, world)).toEqual({ s: 1, x: 0, y: 0 });
    expect(clampView({ s: 1, x: -9999, y: 0 }, 390, 360, world)).toEqual({ s: 1, x: -125, y: 0 });
    expect(clampView({ s: 1, x: 9999, y: 0 }, 390, 360, world)).toEqual({ s: 1, x: 125, y: 0 });
    // 2배로 키우면 좀 더 멀리까지 이동할 수 있다
    expect(clampView({ s: 2, x: -9999, y: -9999 }, 390, 360, world)).toEqual({ s: 2, x: -765, y: -360 });
    // 상자 안쪽으로만 이동한다: 어떤 값이든 그림이 빈 곳을 보이지 않는다
    const zoomed = zoomAt({ s: 1, x: 0, y: 0 }, 2, 195, 180, 390, 360, world);
    expect(zoomed.s).toBe(2);
    expect(zoomed.x).toBeLessThanOrEqual(125);
    expect(zoomed.y).toBeLessThanOrEqual(0);
  });
});

describe("office chip pointer flow", () => {
  const clicks = (ids: string[]) => ids.reduce<string | null>((focus, id) => chipFocusNext(focus, id), null);

  it("clicking a chip highlights it, clicking it again clears the highlight instead of navigating", () => {
    // 칩을 두 번 눌러도 대화로 이동하지 않는다(이동은 "대화 열기" 버튼만). 두 번째 클릭은 강조 해제.
    expect(clicks(["p1"])).toBe("p1");
    expect(clicks(["p1", "p1"])).toBeNull();
    expect(clicks(["p1", "p1", "p1"])).toBe("p1");
  });

  it("clicking another chip moves the highlight without clearing first", () => {
    expect(clicks(["p1", "p2"])).toBe("p2");
    expect(clicks(["p1", "p2", "p2"])).toBeNull();
    expect(clicks(["p1", "p2", "p1"])).toBe("p1");
  });
});
