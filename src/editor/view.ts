/**
 * What part of a sketch is on screen: panning, zooming and the grid that goes
 * with it. Drawings live in fixed sketch units; the view only looks at them.
 */
import type { SketchDrawing } from "../format/schema";
import { SKETCH_H, SKETCH_W, type Frame, type Point } from "./strokes";

/** The sketch point in the middle, and the zoom (1 = as first shown). */
export interface View {
  x: number;
  y: number;
  zoom: number;
}

/** Size on screen, in pixels. */
export interface Size {
  w: number;
  h: number;
}

/** A rectangle in sketch units. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const HOME: View = { x: SKETCH_W / 2, y: SKETCH_H / 2, zoom: 1 };
export const PAGE_SIZE: Size = { w: SKETCH_W, h: SKETCH_H };
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 20;

export const isHome = (v: View): boolean => v.x === HOME.x && v.y === HOME.y && v.zoom === 1;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Pixels per sketch unit at zoom 1: the first view always fits. */
export const baseScale = (s: Size): number => Math.min(s.w / SKETCH_W, s.h / SKETCH_H);

export function visibleBox(v: View, s: Size): Box {
  const scale = baseScale(s) * v.zoom;
  const w = s.w / scale / 2;
  const h = s.h / scale / 2;
  return { x0: v.x - w, y0: v.y - h, x1: v.x + w, y1: v.y + h };
}

export const contains = (b: Box, p: Point): boolean => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;

/** Zooms so that `at` stays where it is on screen. */
export function zoomAt(v: View, at: Point, factor: number): View {
  const zoom = clampZoom(v.zoom * factor);
  const k = v.zoom / zoom;
  return { x: at.x + (v.x - at.x) * k, y: at.y + (v.y - at.y) * k, zoom };
}

/** Part of the way from one view to another. Moves with the scale, so a point
 *  that both show in the same place stays there all along. */
export function between(a: View, b: View, t: number): View {
  const zoom = a.zoom * (b.zoom / a.zoom) ** t;
  const k = Math.abs(b.zoom / a.zoom - 1) < 1e-6 ? t : (1 / zoom - 1 / a.zoom) / (1 / b.zoom - 1 / a.zoom);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, zoom };
}

/** Zooms out just enough to bring `b` into view, or null if that is too far. */
export function zoomToInclude(v: View, b: Box, s: Size): View | null {
  const box = visibleBox(v, s);
  if (contains(box, { x: b.x0, y: b.y0 }) && contains(box, { x: b.x1, y: b.y1 })) return v;
  const reachX = Math.max(v.x - b.x0, b.x1 - v.x) / (v.x - box.x0);
  const reachY = Math.max(v.y - b.y0, b.y1 - v.y) / (v.y - box.y0);
  const zoom = v.zoom / (Math.max(reachX, reachY) * 1.06);
  return zoom < MIN_ZOOM ? null : { ...v, zoom };
}

/** The view that shows all of `b`, with some room around it. */
export function zoomToFit(b: Box, s: Size): View {
  const room = 30;
  const base = baseScale(s);
  const zoom = Math.min(s.w / base / (b.x1 - b.x0 + 2 * room), s.h / base / (b.y1 - b.y0 + 2 * room));
  return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, zoom: Math.min(4, clampZoom(zoom)) };
}

/** Everything drawn. */
export function boundsOf(d: SketchDrawing): Box | null {
  const b: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x: number, y: number) => {
    b.x0 = Math.min(b.x0, x);
    b.y0 = Math.min(b.y0, y);
    b.x1 = Math.max(b.x1, x);
    b.y1 = Math.max(b.y1, y);
  };
  for (const s of d.strokes) for (let i = 0; i < s.points.length; i += 2) add(s.points[i], s.points[i + 1]);
  for (const l of d.labels) {
    add(l.x, l.y);
    add(l.x + 8 * (l.text.length + 1), l.y);
  }
  for (const n of d.notes ?? []) {
    add(n.x, n.y);
    add(n.x + n.w, n.y + n.h);
  }
  return b.x0 === Infinity ? null : b;
}

/** The small preview on the page: the view as you left it, zoomed out if that
 *  is needed to show everything. */
export function previewView(v: View, d: SketchDrawing, s: Size): View {
  const b = boundsOf(d);
  return b ? (zoomToInclude(v, b, s) ?? zoomToFit(b, s)) : v;
}

/** How many of the chosen steps one drawn square should be worth at this zoom:
 *  1 at first, then 2, 5, 10… going out and 0.5, 0.2, 0.1… going in. Steps of
 *  π go to the next tidy fraction or multiple of π instead. */
function squareFactor(step: number, zoom: number): number {
  const need = 0.8 / zoom;
  const inPi = step / Math.PI;
  const tidy = (v: number) => Math.abs(v - Math.round(v)) < 1e-6 && Math.round(v) > 0;
  if (tidy(inPi * 720)) {
    if (need <= 0.5) return 2 ** -Math.floor(Math.log2(1 / need) + 1e-9);
    for (let m = 1; m < 1000; m++) {
      if (m >= need && (m === 1 || tidy(inPi * m) || tidy(1 / (inPi * m)))) return m;
    }
  }
  const power = 10 ** Math.floor(Math.log10(need) + 1e-9);
  return [1, 2, 5, 10].map((n) => n * power).find((m) => m >= need - 1e-9)!;
}

/** The grid to draw at this zoom. It measures the same coordinates. */
export function gridFrame(f: Frame, zoom: number): Frame {
  const mx = squareFactor(f.xStep, zoom);
  const my = squareFactor(f.yStep, zoom);
  return { xSquare: f.xSquare * mx, ySquare: f.ySquare * my, xStep: f.xStep * mx, yStep: f.yStep * my };
}
