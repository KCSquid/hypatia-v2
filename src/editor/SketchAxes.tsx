import { memo } from "react";
import { formatValue } from "../math/coords";
import { SKETCH_H, SKETCH_W, type Frame } from "./strokes";
import type { Box } from "./view";

const CX = SKETCH_W / 2;
const CY = SKETCH_H / 2;
/** Rough width of one character of the axis numbers. */
const CHAR = 6;

/** The grid lines between two edges, as whole numbers of squares from 0. */
function ticks(from: number, to: number, square: number): number[] {
  const first = Math.ceil(from / square);
  return Array.from({ length: Math.max(0, Math.floor(to / square) - first + 1) }, (_, i) => first + i);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The grid, the axes and their numbers, for the part of the graph in `box`.
 *  When an axis is off screen its numbers stay at the edge. `ink` is the size
 *  of lines and text in sketch units. */
export const SketchAxes = memo(function SketchAxes({ grid, box, ink }: { grid: Frame; box: Box; ink: number }) {
  const { x0, y0, x1, y1 } = box;
  const xs = ticks(x0 - CX, x1 - CX, grid.xSquare).map((k) => ({
    k,
    at: CX + k * grid.xSquare,
    text: formatValue(k * grid.xStep, grid.xStep),
  }));
  const ys = ticks(CY - y1, CY - y0, grid.ySquare).map((k) => ({
    k,
    at: CY - k * grid.ySquare,
    text: formatValue(k * grid.yStep, grid.yStep),
  }));
  const widest = (list: { text: string }[]) => Math.max(1, ...list.map((t) => t.text.length)) * CHAR * ink;
  // Long numbers (−5π/6) don't fit under every square, so some are skipped.
  const every = Math.ceil((widest(xs) + 4 * ink) / grid.xSquare);
  const seesX = CY > y0 && CY < y1;
  const seesY = CX > x0 && CX < x1;
  const numbersY = clamp(CY + 15 * ink, y0 + 14 * ink, y1 - 6 * ink);
  const numbersX = clamp(CX - 6 * ink, x0 + widest(ys) + 6 * ink, x1 - 6 * ink);
  const a = (n: number) => n * ink;
  return (
    <g aria-hidden="true">
      <path
        className="sketch-grid"
        d={xs.map((t) => `M${t.at} ${y0}V${y1}`).join("") + ys.map((t) => `M${x0} ${t.at}H${x1}`).join("")}
      />
      {seesX && (
        <path className="sketch-axis" d={`M${x0 + a(4)} ${CY}H${x1 - a(4)}m${-a(7)} ${-a(5)}l${a(7)} ${a(5)}l${-a(7)} ${a(5)}`} />
      )}
      {seesY && (
        <path className="sketch-axis" d={`M${CX} ${y1 - a(4)}V${y0 + a(4)}m${-a(5)} ${a(7)}l${a(5)} ${-a(7)}l${a(5)} ${a(7)}`} />
      )}
      {xs
        .filter((t) => t.k !== 0 && t.k % every === 0 && t.at > x0 + a(8) && t.at < x1 - a(8))
        .map((t) => (
          <text key={t.k} className="sketch-number" x={t.at} y={numbersY} textAnchor="middle">
            {t.text}
          </text>
        ))}
      {ys
        .filter((t) => t.k !== 0 && t.at > y0 + a(8) && t.at < y1 - a(8))
        .map((t) => (
          <text key={t.k} className="sketch-number" x={numbersX} y={t.at + a(4)} textAnchor="end">
            {t.text}
          </text>
        ))}
      {seesX && seesY && (
        <text className="sketch-number" x={CX - a(6)} y={CY + a(13)} textAnchor="end">
          0
        </text>
      )}
      {seesX && (
        <text className="sketch-axis-name" x={x1 - a(14)} y={CY - a(10)}>
          x
        </text>
      )}
      {seesY && (
        <text className="sketch-axis-name" x={CX + a(10)} y={y0 + a(16)}>
          y
        </text>
      )}
    </g>
  );
});
