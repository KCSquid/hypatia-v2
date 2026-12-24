/**
 * Pure drawing logic for sketches. Points are flat [x0, y0, x1, y1, …] lists
 * in sketch units (SKETCH_W × SKETCH_H at first, origin top left).
 *
 * `unit` is the sketch size of one unit as first shown: below 1 when zoomed in,
 * so that what your hand does feels the same at any zoom.
 */
import type { SketchBlock, SketchDrawing, SketchNote, Stroke } from "../format/schema";
import { formatValue, parseValue } from "../math/coords";

export const SKETCH_W = 640;
export const SKETCH_H = 440;
/** Side of a grid square in new sketches. */
export const SQUARE = 30;
/** Sketches made before the axes had numbers. */
const OLD_SQUARE = 20;
/** Closest two stored points of a stroke may be, and the spacing used when a
 *  straight line is filled in. */
const STEP = 3;
export const ERASER = 9;

export interface Point {
  x: number;
  y: number;
}

function round(v: number, unit = 1): number {
  const f = 10 * Math.max(1, 1 / unit);
  return Math.round(v * f) / f;
}

/** Adds a point unless the pen has barely moved. */
export function addPoint(points: number[], { x, y }: Point, unit = 1): number[] {
  const n = points.length;
  if (n >= 2 && Math.hypot(points[n - 2] - x, points[n - 1] - y) < STEP * unit) return points;
  return [...points, round(x, unit), round(y, unit)];
}

/** A straight run of points, dense enough to be erased in parts. */
export function straight(from: Point, to: Point, unit = 1): number[] {
  const steps = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / (STEP * unit)));
  return Array.from({ length: steps + 1 }, (_, i) => [
    round(from.x + ((to.x - from.x) * i) / steps, unit),
    round(from.y + ((to.y - from.y) * i) / steps, unit),
  ]).flat();
}

export const isDot = (points: number[]): boolean => points.length === 2;

/** SVG path through the points, smoothed by curving through midpoints. */
export function strokePath(p: number[]): string {
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) {
    d += `Q${p[i]} ${p[i + 1]} ${(p[i] + p[i + 2]) / 2} ${(p[i + 1] + p[i + 3]) / 2}`;
  }
  if (p.length > 2) d += `L${p[p.length - 2]} ${p[p.length - 1]}`;
  return d;
}

function distanceToSegment(x: number, y: number, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len));
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

/** Fills long gaps near the eraser with extra points: a fast stroke has few of
 *  its own. Far-away parts are left alone, since a changed scale can stretch
 *  them to any length. */
function dense(p: number[], a: Point, b: Point, unit: number): number[] {
  const out = p.slice(0, 2);
  const apart = (u: number, v: number, s: number, t: number) =>
    Math.max(u, v) < Math.min(s, t) - ERASER * unit || Math.min(u, v) > Math.max(s, t) + ERASER * unit;
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    if (Math.hypot(x1 - x0, y1 - y0) > STEP * unit && !apart(x0, x1, a.x, b.x) && !apart(y0, y1, a.y, b.y)) {
      const x = (x0 + x1) / 2;
      const y = (y0 + y1) / 2;
      add(x0, y0, x, y);
      add(x, y, x1, y1);
    } else out.push(x1, y1);
  };
  for (let i = 2; i < p.length; i += 2) add(p[i - 2], p[i - 1], p[i], p[i + 1]);
  return out;
}

/** Rubs out whatever the eraser touches going from `a` to `b`. A stroke
 *  rubbed out in the middle becomes two. */
export function erase(strokes: Stroke[], a: Point, b: Point, unit = 1): Stroke[] {
  let changed = false;
  const next = strokes.flatMap((s): Stroke[] => {
    if (s.endless) {
      // Half an endless line makes no sense, so it goes as a whole.
      if (!touchesEndless(s.points, a, b, ERASER * unit)) return [s];
      changed = true;
      return [];
    }
    const pieces: number[][] = [[]];
    const points = dense(s.points, a, b, unit);
    for (let i = 0; i < points.length; i += 2) {
      if (distanceToSegment(points[i], points[i + 1], a, b) <= ERASER * unit) pieces.push([]);
      else pieces[pieces.length - 1].push(points[i], points[i + 1]);
    }
    if (pieces.length === 1) return [s];
    changed = true;
    // A lone leftover point would turn into a dot, so it goes too.
    return pieces.filter((p) => p.length > 2).map((points) => ({ ...s, points }));
  });
  return changed ? next : strokes;
}

export const isBlankDrawing = (d: SketchDrawing): boolean => d.strokes.length === 0 && d.labels.length === 0 && !d.notes?.length;

/** How sketch units map to graph coordinates: the size of a grid square and
 *  what it is worth, for each axis. (0, 0) is the centre of the first view. */
export interface Frame {
  xSquare: number;
  ySquare: number;
  xStep: number;
  yStep: number;
}

const CX = SKETCH_W / 2;
const CY = SKETCH_H / 2;

/** A usable size for one grid square, or null. */
export function parseStep(text: string): number | null {
  const v = parseValue(text);
  return v !== null && v >= 1e-6 && v <= 1e9 ? v : null;
}

export const frameOf = (b: Pick<SketchBlock, "square" | "xStep" | "yStep">): Frame => ({
  xSquare: b.square ?? OLD_SQUARE,
  ySquare: b.square ?? OLD_SQUARE,
  xStep: parseStep(b.xStep ?? "1") ?? 1,
  yStep: parseStep(b.yStep ?? "1") ?? 1,
});

export const toGraph = (p: Point, f: Frame): Point => ({
  x: ((p.x - CX) / f.xSquare) * f.xStep,
  y: ((CY - p.y) / f.ySquare) * f.yStep,
});

export const fromGraph = (p: Point, f: Frame): Point => ({
  x: CX + (p.x / f.xStep) * f.xSquare,
  y: CY - (p.y / f.yStep) * f.ySquare,
});

export function formatPoint(p: Point, f: Frame): string {
  const g = toGraph(p, f);
  return `${formatValue(g.x, f.xStep)}, ${formatValue(g.y, f.yStep)}`;
}

/** Pulls one coordinate to a grid line, or to a whole, half or third of a step
 *  if one is close. Lines and whole steps pull from a little further. */
function snapAxis(v: number, square: number, gridSquare: number, unit: number): number {
  const nearest = (size: number) => Math.round(v / size) * size;
  const strong = [nearest(gridSquare), nearest(square)];
  const weak = [nearest(square / 2), nearest(square / 3), nearest(gridSquare / 2)];
  const closest = (list: number[]) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
  const line = strong.find((c) => Math.abs(c - v) <= 5 * unit);
  if (line !== undefined) return line;
  const part = closest(weak);
  return Math.abs(part - v) <= 3 * unit ? part : v;
}

/** Where a dot placed at `p` was probably meant to go. `grid` is the grid on
 *  screen, which differs from the chosen steps when zoomed. */
export const snap = (p: Point, f: Frame, grid = f, unit = 1): Point => ({
  x: CX + snapAxis(p.x - CX, f.xSquare, grid.xSquare, unit),
  y: CY + snapAxis(p.y - CY, f.ySquare, grid.ySquare, unit),
});

/** True if the pen hardly left where it went down: a click, not a line. */
export function isTap(points: number[], unit = 1): boolean {
  for (let i = 2; i < points.length; i += 2) {
    if (Math.hypot(points[i] - points[0], points[i + 1] - points[1]) > 4 * unit) return false;
  }
  return true;
}

/** Index of the dot under the pointer, or -1. */
export function dotAt(strokes: Stroke[], p: Point, unit = 1): number {
  let best = -1;
  let distance = 9 * unit;
  strokes.forEach((s, i) => {
    const d = isDot(s.points) ? Math.hypot(s.points[0] - p.x, s.points[1] - p.y) : Infinity;
    if (d <= distance) [best, distance] = [i, d];
  });
  return best;
}

/** Adds a dot (or an open circle), replacing one that is already in that exact place. */
export function putDot(strokes: Stroke[], p: Point, color: Stroke["color"], style: "solid" | "open" = "solid"): Stroke[] {
  const same = (s: Stroke) => isDot(s.points) && Math.hypot(s.points[0] - p.x, s.points[1] - p.y) < 0.5;
  return [...strokes.filter((s) => !same(s)), { style, color, points: [p.x, p.y] }];
}

/** Height of the strip along the top of a note, which holds its buttons. */
export const NOTE_STRIP = 12;

/** Resizes a note, text and all. The text follows the note's area, so the same
 *  words keep filling the same share of it whatever shape it is dragged to. */
export function resizeNote(n: SketchNote, w: number, h: number): SketchNote {
  return { ...n, w, h, scale: n.scale * Math.sqrt((w * h) / (n.w * n.h)) };
}

/** A blank note with its strip under the cursor. */
export function newNote(id: string, at: Point, scale: number, color: SketchNote["color"]): SketchNote {
  const w = 170 * scale;
  return { id, x: at.x - w / 2, y: at.y - (NOTE_STRIP / 2) * scale, w, h: 130 * scale, scale, color, text: "" };
}

/** Changes the units, moving everything so it keeps its coordinates. What no
 *  longer fits is kept outside the visible area. */
export function rescale(d: SketchDrawing, square: number, xStep: string, yStep: string): SketchDrawing {
  const old = frameOf({ ...d, square });
  const next = frameOf({ square, xStep, yStep });
  const kx = old.xStep / next.xStep;
  const ky = old.yStep / next.yStep;
  const x = (v: number) => CX + (v - CX) * kx;
  const y = (v: number) => CY + (v - CY) * ky;
  return {
    strokes: d.strokes.map((s) => ({ ...s, points: s.points.map((v, i) => (i % 2 ? y(v) : x(v))) })),
    labels: d.labels.map((l) => ({ ...l, x: x(l.x), y: y(l.y) })),
    ...(d.notes && { notes: d.notes.map((n) => ({ ...n, x: x(n.x), y: y(n.y) })) }),
    xStep,
    yStep,
  };
}

/** The ends of a line drawn with Shift. Each lands on one of your dots if there
 *  is one there, or else where a dot would; a line that is almost level or
 *  upright becomes exactly so, unless it ends on a dot. */
export function neatLine(from: Point, to: Point, strokes: Stroke[], land: (p: Point) => Point, unit = 1): [Point, Point] {
  const dot = (p: Point): Point | null => {
    const i = dotAt(strokes, p, unit);
    return i < 0 ? null : { x: strokes[i].points[0], y: strokes[i].points[1] };
  };
  const a = dot(from) ?? land(from);
  const onDot = dot(to);
  if (onDot) return [a, onDot];
  const b = { ...land(to) };
  // Judged by the hand, not by where it landed: snapping can add to the tilt.
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  if (dy < 10 * unit && dy * 4 < dx) b.y = a.y;
  else if (dx < 10 * unit && dx * 4 < dy) b.x = a.x;
  return [a, b];
}

/** Where a line starts and which way it runs. */
function direction(p: number[]): { x: number; y: number; ux: number; uy: number } {
  const dx = p[p.length - 2] - p[0];
  const dy = p[p.length - 1] - p[1];
  const len = Math.hypot(dx, dy) || 1;
  return { x: p[0], y: p[1], ux: dx / len, uy: dy / len };
}

/** How far a point is to the side of the endless line, signed. */
function sideways(p: number[], q: Point): number {
  const { x, y, ux, uy } = direction(p);
  return (q.x - x) * uy - (q.y - y) * ux;
}

function touchesEndless(p: number[], a: Point, b: Point, reach: number): boolean {
  const s = sideways(p, a);
  const t = sideways(p, b);
  return s * t <= 0 || Math.min(Math.abs(s), Math.abs(t)) <= reach;
}

/** Only straight lines can be extended; a curve has no one way to go on. */
export function isStraight(p: number[]): boolean {
  if (p.length < 4 || Math.hypot(p[p.length - 2] - p[0], p[p.length - 1] - p[1]) === 0) return false;
  for (let i = 2; i < p.length; i += 2) if (Math.abs(sideways(p, { x: p[i], y: p[i + 1] })) > 0.5) return false;
  return true;
}

/** Index of the topmost straight line under the cursor, or -1. */
export function straightAt(strokes: Stroke[], q: Point, unit = 1): number {
  const reach = 9 * unit;
  const near = ({ points: p, endless }: Stroke) => {
    if (!isStraight(p)) return false;
    if (endless) return Math.abs(sideways(p, q)) <= reach;
    return distanceToSegment(q.x, q.y, { x: p[0], y: p[1] }, { x: p[p.length - 2], y: p[p.length - 1] }) <= reach;
  };
  return strokes.map(near).lastIndexOf(true);
}

/** The part of an endless line that covers `box`, and how far the line's own
 *  start is from its beginning, so that dashes stay put when the view moves. */
export function acrossBox(p: number[], box: { x0: number; y0: number; x1: number; y1: number }): { points: number[]; before: number } {
  const { x, y, ux, uy } = direction(p);
  const along = [box.x0, box.x1].flatMap((cx) => [box.y0, box.y1].map((cy) => (cx - x) * ux + (cy - y) * uy));
  const from = Math.min(...along);
  const to = Math.max(...along);
  return { points: [x + from * ux, y + from * uy, x + to * ux, y + to * uy], before: -from };
}
