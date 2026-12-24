import { describe, expect, it } from "vitest";
import type { Stroke } from "../src/format/schema";
import {
  addPoint,
  dotAt,
  erase,
  formatPoint,
  frameOf,
  fromGraph,
  isDot,
  isBlankDrawing,
  isTap,
  acrossBox,
  isStraight,
  neatLine,
  straightAt,
  newNote,
  resizeNote,
  putDot,
  rescale,
  snap,
  straight,
  strokePath,
} from "../src/editor/strokes";

const line: Stroke = { style: "solid", points: straight({ x: 0, y: 50 }, { x: 100, y: 50 }) };

describe("strokes", () => {
  it("skips points that barely moved", () => {
    const p = addPoint([], { x: 10, y: 10 });
    expect(isDot(p)).toBe(true);
    expect(addPoint(p, { x: 11, y: 10 })).toBe(p);
    expect(addPoint(p, { x: 20, y: 10 })).toEqual([10, 10, 20, 10]);
  });

  it("makes paths that start and end where the stroke does", () => {
    expect(strokePath([0, 0, 10, 0, 20, 10])).toBe("M0 0Q10 0 15 5L20 10");
    expect(strokePath([0, 0, 10, 0])).toBe("M0 0L10 0");
  });

  it("erasing the middle leaves two pieces", () => {
    const out = erase([line], { x: 50, y: 0 }, { x: 50, y: 100 });
    expect(out).toHaveLength(2);
    expect(Math.max(...out[0].points.filter((_, i) => i % 2 === 0))).toBeLessThan(42);
    expect(Math.min(...out[1].points.filter((_, i) => i % 2 === 0))).toBeGreaterThan(58);
  });

  it("erases between the far-apart points of a fast stroke", () => {
    const fast: Stroke = { style: "solid", points: [0, 0, 200, 0] };
    expect(erase([fast], { x: 100, y: 0 }, { x: 100, y: 0 })).toHaveLength(2);
  });

  it("extends straight lines over whatever is in view", () => {
    expect(isStraight(line.points)).toBe(true);
    expect(isStraight([0, 0, 50, 20, 100, 0])).toBe(false);
    expect(acrossBox(line.points, { x0: -500, y0: -10, x1: 900, y1: 80 })).toEqual({ points: [-500, 50, 900, 50], before: 500 });
    const far = { x: 700, y: 52 };
    const endless = { ...line, endless: true };
    expect(straightAt([line], far)).toBe(-1);
    expect(straightAt([line, endless], far)).toBe(1);
    // Rubbing any part of it, even in one fast sweep across, removes it all.
    expect(erase([endless], { x: 700, y: 0 }, { x: 700, y: 100 })).toEqual([]);
    expect(erase([line], { x: 700, y: 0 }, { x: 700, y: 100 })).toEqual([line]);
  });

  it("leaves untouched strokes alone and removes dots", () => {
    const strokes = [line];
    expect(erase(strokes, { x: 50, y: 200 }, { x: 60, y: 200 })).toBe(strokes);
    expect(erase([{ style: "solid", points: [5, 5] }], { x: 5, y: 5 }, { x: 5, y: 5 })).toEqual([]);
  });
});

describe("graph coordinates", () => {
  const frame = { xSquare: 30, ySquare: 30, xStep: 1, yStep: 1 };
  const landsOn = (x: number, y: number) => formatPoint(snap(fromGraph({ x, y }, frame), frame), frame);

  it("pulls dots to whole, half and third squares, and leaves others alone", () => {
    expect(landsOn(0.0213, -0.062)).toBe("0, 0");
    expect(landsOn(3.52, 4.64)).toBe("3.5, 14/3");
    expect(landsOn(-2.31, 1.95)).toBe("−7/3, 2");
    expect(landsOn(1.2, 3)).toBe("1.2, 3");
  });

  it("keeps coordinates when the units change, and gets back where it was", () => {
    const at = fromGraph({ x: 8, y: -3 }, frame);
    const before = { strokes: putDot([], at, "red"), labels: [], xStep: "1", yStep: "1" };
    const after = rescale(before, 30, "pi/6", "2");
    const f = frameOf({ square: 30, xStep: "pi/6", yStep: "2" });
    expect(formatPoint({ x: after.strokes[0].points[0], y: after.strokes[0].points[1] }, f)).toBe("8, −3");
    const back = rescale(after, 30, "1", "1").strokes[0].points;
    expect(back[0]).toBeCloseTo(at.x, 8);
    expect(back[1]).toBeCloseTo(at.y, 8);
  });

  it("keeps notes at their coordinates, and their size, when the units change", () => {
    const note = newNote("n", { x: 405, y: 106 }, 1, "pink"); // corner at (320, 100): on the y axis
    const before = { strokes: [], labels: [], notes: [note], xStep: "1", yStep: "1" };
    expect(isBlankDrawing(before)).toBe(false);
    const [moved] = rescale(before, 30, "2", "2").notes!;
    expect(moved).toMatchObject({ x: 320, y: 160, w: note.w, h: note.h });
  });

  it("tidies the ends of a line drawn with Shift", () => {
    const land = (p: { x: number; y: number }) => snap(p, frame, frame);
    const ends = (a: [number, number], b: [number, number], dots: [number, number][] = []) => {
      const at = ([x, y]: [number, number]) => fromGraph({ x, y }, frame);
      const strokes = dots.map((d) => ({ style: "solid" as const, points: [at(d).x, at(d).y] }));
      return neatLine(at(a), at(b), strokes, land).map((p) => formatPoint(p, frame));
    };
    expect(ends([0.03, -0.04], [2.96, 4.05])).toEqual(["0, 0", "3, 4"]);
    // One of your own dots wins over a common point nearby.
    expect(ends([0, 0], [3, 4], [[3.2, 4.1]])).toEqual(["0, 0", "3.2, 4.1"]);
    // Almost level or upright.
    expect(ends([-5, 2], [5, 2.2])).toEqual(["−5, 2", "5, 2"]);
    expect(ends([4.07, -6.6], [4.3, 3.2])).toEqual(["4, −20/3", "4, 3.2"]);
    const [l, r] = ends([-9.5, -8.15], [-4.2, -8.38]).map((e) => e.split(", ")[1]);
    expect(l).toBe(r);
    expect(ends([2, -6], [2.2, 6])).toEqual(["2, −6", "2, 6"]);
  });

  it("scales a note's text with its size, and back again", () => {
    const note = newNote("n", { x: 0, y: 0 }, 1, "yellow");
    const big = resizeNote(note, note.w * 2, note.h * 2);
    expect(big.scale).toBeCloseTo(2, 12);
    expect(resizeNote(resizeNote(big, note.w, big.h), note.w, note.h).scale).toBeCloseTo(1, 12);
  });

  it("reads old sketches as one unit per square", () => {
    expect(frameOf({})).toEqual({ xSquare: 20, ySquare: 20, xStep: 1, yStep: 1 });
  });

  it("tells clicks from lines, finds dots, and never stacks two in one place", () => {
    expect(isTap([10, 10, 13, 10])).toBe(true);
    expect(isTap([10, 10, 20, 10])).toBe(false);
    const one = putDot([line], { x: 30, y: 30 }, "red");
    expect(dotAt(one, { x: 34, y: 30 })).toBe(1);
    expect(dotAt(one, { x: 50, y: 50 })).toBe(-1); // on the line, not a dot
    const two = putDot(one, { x: 30, y: 30 }, "blue");
    expect(two).toHaveLength(2);
    expect(two[1].color).toBe("blue");
  });

  it("erases a hugely stretched stroke without filling all of it", () => {
    const long: Stroke = { style: "solid", points: [-1e8, 50, 1e8, 50] };
    const out = erase([long], { x: 100, y: 50 }, { x: 100, y: 50 });
    expect(out).toHaveLength(2);
    expect(out[0].points.length).toBeLessThan(200);
  });
});
