import { describe, expect, it } from "vitest";
import { formatPoint, fromGraph, snap, straight } from "../src/editor/strokes";
import { between, boundsOf, gridFrame, HOME, PAGE_SIZE, previewView, visibleBox, zoomAt, zoomToFit, zoomToInclude } from "../src/editor/view";

const frame = (xStep = 1, yStep = 1) => ({ xSquare: 30, ySquare: 30, xStep, yStep });

describe("view", () => {
  it("starts with the whole page view, and shows more on a wider screen", () => {
    expect(visibleBox(HOME, PAGE_SIZE)).toEqual({ x0: 0, y0: 0, x1: 640, y1: 440 });
    const wide = visibleBox(HOME, { w: 2000, h: 880 });
    expect([wide.y0, wide.y1]).toEqual([0, 440]);
    expect([wide.x0, wide.x1]).toEqual([-180, 820]);
  });

  it("zooms around the cursor and undoes itself", () => {
    const at = { x: 100, y: 50 };
    const near = zoomAt(HOME, at, 2);
    const box = visibleBox(near, PAGE_SIZE);
    expect((at.x - box.x0) / (box.x1 - box.x0)).toBeCloseTo(100 / 640, 10);
    const back = zoomAt(near, at, 0.5);
    expect(back.x).toBeCloseTo(HOME.x, 10);
    expect(back.zoom).toBe(1);
  });

  it("holds the cursor's point still all the way through a glide", () => {
    const at = { x: 100, y: 50 };
    const to = zoomAt(HOME, at, 4);
    for (const t of [0.2, 0.5, 0.9]) {
      const box = visibleBox(between(HOME, to, t), PAGE_SIZE);
      expect((at.x - box.x0) / (box.x1 - box.x0)).toBeCloseTo(100 / 640, 10);
    }
    expect(between(HOME, to, 0.5).zoom).toBeCloseTo(2, 10);
    // Moving without zooming.
    expect(between(HOME, { ...HOME, x: HOME.x + 10 }, 0.5).x).toBeCloseTo(HOME.x + 5, 10);
  });

  it("stops at its limits without drifting", () => {
    let v = HOME;
    for (let i = 0; i < 50; i++) v = zoomAt(v, { x: 0, y: 0 }, 0.5);
    expect(v.zoom).toBe(0.1);
    expect(zoomAt(v, { x: 9, y: 9 }, 0.5)).toEqual(v);
  });

  it("zooms out to show a far point, but not without end", () => {
    const point = (x: number) => ({ x0: x, y0: 200, x1: x, y1: 200 });
    expect(zoomToInclude(HOME, point(300), PAGE_SIZE)).toBe(HOME);
    const v = zoomToInclude(HOME, point(1000), PAGE_SIZE)!;
    expect(visibleBox(v, PAGE_SIZE).x1).toBeGreaterThan(1000);
    expect(zoomToInclude(HOME, point(1e6), PAGE_SIZE)).toBeNull();
  });

  it("fits what is drawn", () => {
    const drawing = { strokes: [{ style: "solid" as const, points: [-400, 0, 900, 700] }], labels: [] };
    const box = visibleBox(zoomToFit(boundsOf(drawing)!, PAGE_SIZE), PAGE_SIZE);
    expect(box.x0).toBeLessThan(-400);
    expect(box.y1).toBeGreaterThan(700);
    expect(boundsOf({ strokes: [], labels: [] })).toBeNull();
  });
});

describe("preview", () => {
  it("shows everything, and is the plain view when that already does", () => {
    const at = (x: number, y: number) => ({ strokes: [{ style: "solid" as const, points: [x, y] }], labels: [] });
    expect(previewView(HOME, at(300, 200), PAGE_SIZE)).toBe(HOME);
    expect(visibleBox(previewView(HOME, at(300, -100), PAGE_SIZE), PAGE_SIZE).y0).toBeLessThan(-100);
    expect(visibleBox(previewView(HOME, at(1e5, 200), PAGE_SIZE), PAGE_SIZE).x1).toBeGreaterThan(1e5);
  });
});

describe("grid at each zoom", () => {
  const steps = (step: number, zoom: number) => gridFrame(frame(step), zoom).xStep;

  it("is the chosen step at first, then 2, 5, 10 or 0.5, 0.2, 0.1", () => {
    expect(steps(1, 1)).toBe(1);
    expect(steps(1, 0.5)).toBe(2);
    expect(steps(1, 0.2)).toBe(5);
    expect(steps(1, 0.1)).toBeCloseTo(10);
    expect(steps(1, 2)).toBeCloseTo(0.5);
    expect(steps(1, 4)).toBeCloseTo(0.2);
    expect(steps(1, 8)).toBeCloseTo(0.1);
  });

  it("uses tidy fractions of π", () => {
    const sixth = Math.PI / 6;
    expect(steps(sixth, 1)).toBeCloseTo(sixth);
    expect(steps(sixth, 0.35)).toBeCloseTo(Math.PI / 2);
    expect(steps(sixth, 0.2)).toBeCloseTo(Math.PI);
    expect(steps(sixth, 0.1)).toBeCloseTo(2 * Math.PI);
    expect(steps(sixth, 2)).toBeCloseTo(Math.PI / 12);
  });

  it("keeps squares a readable size at every zoom", () => {
    for (const step of [1, 0.25, 3, Math.PI / 6, Math.PI / 4, Math.PI]) {
      for (let zoom = 0.1; zoom <= 20; zoom *= 1.1) {
        const size = gridFrame(frame(step), zoom).xSquare * zoom;
        expect(size).toBeGreaterThan(23.9);
        expect(size).toBeLessThan(100);
      }
    }
  });

  it("snaps to what is on screen", () => {
    const lands = (x: number, zoom: number) => {
      const f = frame();
      const g = gridFrame(f, zoom);
      return formatPoint(snap(fromGraph({ x, y: 0 }, f), f, g, 1 / zoom), g).split(",")[0];
    };
    expect(lands(1.22, 4)).toBe("1.2"); // between the snaps of the first view
    expect(lands(1.35, 4)).toBe("4/3");
    expect(lands(7.2, 0.4)).toBe("7");
  });

  it("draws finer when zoomed in", () => {
    const a = { x: 0, y: 0 };
    expect(straight(a, { x: 3, y: 0 }, 0.1).length).toBeGreaterThan(straight(a, { x: 3, y: 0 }).length);
  });
});
