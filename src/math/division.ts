/**
 * Polynomial division tables: reading the problem from a line, laying out the
 * cells, and checking what the user typed.
 *
 * Checking says only *that* a cell is wrong, never what it should be. Each
 * cell is judged against the user's own earlier numbers, so one slip is
 * flagged once, where it happened, instead of turning everything after it red.
 */
import type { DivisionBlock } from "../format/schema";
import { cleanLatex, rawJson, splitTopLevelEquals, type MathJson } from "./engine";

// ---------------------------------------------------------------------------
// Exact fractions
// ---------------------------------------------------------------------------

export interface Frac {
  n: number;
  d: number;
}

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));

function frac(n: number, d = 1): Frac {
  const g = gcd(n, d) || 1;
  const s = d < 0 ? -1 : 1;
  return { n: (s * n) / g || 0, d: (s * d) / g };
}

const ZERO = frac(0);
const add = (a: Frac, b: Frac) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d);
const neg = (a: Frac) => frac(-a.n, a.d);
const div = (a: Frac, b: Frac) => frac(a.n * b.d, a.d * b.n);
const same = (a: Frac, b: Frac) => a.n === b.n && a.d === b.d;

export const fracText = (f: Frac): string => (f.d === 1 ? String(f.n) : `${f.n}/${f.d}`);

/** Reads "-3", "1.5" or "-3/2". */
export function parseFrac(text: string): Frac | null {
  const m = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:\/(\d+))?$/.exec(text.trim().replace(/−/g, "-"));
  if (!m || Number(m[3] ?? 1) === 0) return null;
  const decimals = m[2].split(".")[1]?.length ?? 0;
  const scale = 10 ** decimals;
  const n = Math.round(Number(m[2]) * scale);
  const f = frac(m[1] === "-" ? -n : n, scale * Number(m[3] ?? 1));
  return Number.isSafeInteger(f.n) && Number.isSafeInteger(f.d) ? f : null;
}

// ---------------------------------------------------------------------------
// Reading the problem
// ---------------------------------------------------------------------------

/** The highest power a table goes up to. */
export const MAX_DEGREE = 8;
/** Beyond this a line isn't worth multiplying out. */
const LONGEST = 40;
let limit = MAX_DEGREE;

/** A polynomial, lowest power first. */
type Poly = Frac[];

const trim = (p: Poly): Poly => {
  let end = p.length;
  while (end > 1 && p[end - 1].n === 0) end--;
  return p.slice(0, end);
};
const polyAdd = (a: Poly, b: Poly): Poly =>
  trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => add(a[i] ?? ZERO, b[i] ?? ZERO)));
const polyNeg = (a: Poly): Poly => a.map(neg);
function polyMul(a: Poly, b: Poly): Poly | null {
  if (a.length + b.length - 2 > limit) return null;
  const out: Poly = Array.from({ length: a.length + b.length - 1 }, () => ZERO);
  a.forEach((x, i) => b.forEach((y, j) => (out[i + j] = add(out[i + j], mul(x, y)))));
  return trim(out);
}

/** Reads a polynomial in one variable; null if it is anything else. */
function toPoly(json: MathJson, seen: Set<string>): Poly | null {
  if (typeof json === "number" || (typeof json === "object" && !Array.isArray(json))) {
    const f = parseFrac(String(typeof json === "number" ? json : json.num));
    return f && [f];
  }
  if (typeof json === "string") {
    if (!/^[a-z]$/i.test(json)) return null;
    seen.add(json);
    return seen.size === 1 ? [ZERO, frac(1)] : null;
  }
  const [op, ...args] = json;
  if (op === "Power") {
    const base = toPoly(args[0], seen);
    const exp = args[1];
    if (!base || typeof exp !== "number" || !Number.isInteger(exp) || exp < 0 || exp > limit) return null;
    let out: Poly | null = [frac(1)];
    for (let i = 0; i < exp && out; i++) out = polyMul(out, base);
    return out;
  }
  const polys: Poly[] = [];
  for (const a of args) {
    const p = toPoly(a, seen);
    if (!p) return null;
    polys.push(p);
  }
  const [a, b] = polys;
  if (!a) return null;
  switch (op) {
    case "Delimiter":
      return polys.length === 1 ? a : null;
    case "Negate":
      return polyNeg(a);
    case "Add":
      return polys.reduce(polyAdd);
    case "Subtract":
      return b ? polyAdd(a, polyNeg(b)) : null;
    case "Multiply":
    case "InvisibleOperator":
      return polys.reduce<Poly | null>((p, q) => p && polyMul(p, q), [frac(1)]);
    case "Divide":
    case "Rational":
      return b && b.length === 1 && b[0].n !== 0 ? a.map((x) => div(x, b[0])) : null;
    default:
      return null;
  }
}

/** The coefficients of a polynomial in one variable, lowest power first; null
 *  if it is anything else. */
export function coefficients(json: MathJson): number[] | null {
  return toPoly(json, new Set())?.map((f) => f.n / f.d) ?? null;
}

export type DivisionProblem = Pick<DivisionBlock, "variable" | "dividend" | "divisor">;

/** Finds a polynomial division like `\frac{x^3-8}{x-2}` in a line (in the last
 *  part that has one, if the line has `=` signs). */
export function parseDivision(latex: string): DivisionProblem | null {
  for (const part of splitTopLevelEquals(cleanLatex(latex)).reverse()) {
    let json: MathJson;
    try {
      json = rawJson(part);
    } catch {
      continue;
    }
    while (Array.isArray(json) && json[0] === "Delimiter" && json.length === 2) json = json[1] as MathJson;
    if (!Array.isArray(json) || json[0] !== "Divide") continue;
    const seen = new Set<string>();
    const dividend = toPoly(json[1] as MathJson, seen);
    const divisor = toPoly(json[2] as MathJson, seen);
    if (!dividend || !divisor || divisor.length < 2 || dividend.length < divisor.length) continue;
    const texts = (p: Poly) => p.map(fracText).reverse();
    return { variable: [...seen][0], dividend: texts(dividend), divisor: texts(divisor) };
  }
  return null;
}

/** True for a division that is only left out because its powers are too high. */
export function isTooLong(latex: string): boolean {
  limit = LONGEST;
  try {
    return parseDivision(latex) !== null;
  } finally {
    limit = MAX_DEGREE;
  }
}

/** LaTeX for coefficients given from the highest power down. */
export function polyLatex(coefficients: string[], variable: string): string {
  let out = "";
  coefficients.forEach((text, i) => {
    const f = parseFrac(text) ?? ZERO;
    if (f.n === 0) return;
    const power = coefficients.length - 1 - i;
    const size = f.d === 1 ? String(Math.abs(f.n)) : `\\frac{${Math.abs(f.n)}}{${f.d}}`;
    out += f.n < 0 ? "-" : out ? "+" : "";
    if (size !== "1" || power === 0) out += size;
    if (power > 0) out += variable;
    if (power > 1) out += `^{${power}}`;
  });
  return out || "0";
}

/** LaTeX for one term, keeping zeros ("0x^2") so no column looks empty. With
 *  `signed`, a plus sign is written out. */
export function termLatex(coefficient: string, power: number, variable: string, signed: boolean): string {
  const f = parseFrac(coefficient) ?? ZERO;
  const body = f.n === 0
    ? `0${power > 0 ? variable : ""}${power > 1 ? `^{${power}}` : ""}`
    : polyLatex([fracText(f), ...Array<string>(power).fill("0")], variable);
  return signed && f.n >= 0 ? `+${body}` : body;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export interface Cell {
  key: string;
  row: number;
  /** Column, 0 = the dividend's highest power. */
  col: number;
  /** Power of the variable this column stands for (long division only). */
  power?: number;
  label: string;
}

type Shape = Pick<DivisionBlock, "method" | "variable" | "dividend" | "divisor">;

/** The number that goes on the left of a synthetic table: the divisor's zero. */
export function syntheticRoot(block: Shape): Frac {
  const [a, b] = block.divisor.map((c) => parseFrac(c) ?? ZERO);
  return neg(div(b, a));
}

/** Number of quotient terms, i.e. rounds of long division. */
export const stepCount = (b: Shape): number => b.dividend.length - b.divisor.length + 1;

/** Every cell the user fills in, in the order the work is done. */
export function cellsOf(block: Shape): Cell[] {
  const n = block.dividend.length;
  const cells: Cell[] = [];
  if (block.method === "synthetic") {
    for (let i = 0; i < n; i++) {
      if (i > 0) cells.push({ key: `p${i}`, row: 1, col: i, label: `Product, column ${i + 1}` });
      cells.push({ key: `s${i}`, row: 2, col: i, label: `Bottom row, column ${i + 1}` });
    }
    return cells;
  }
  const m = block.divisor.length - 1;
  const cell = (key: string, row: number, col: number, label: string) =>
    cells.push({ key, row, col, power: n - 1 - col, label: `${label}, column ${col + 1}` });
  for (let j = 0; j < stepCount(block); j++) {
    // Quotient terms sit above the dividend term with the same power.
    cell(`q${j}`, 0, j + m, "Quotient");
    for (let i = 0; i <= m; i++) cell(`p${j}.${i}`, 2 + 2 * j, j + i, `Round ${j + 1} product`);
    for (let i = 1; i <= m; i++) cell(`r${j}.${i}`, 3 + 2 * j, j + i, `Round ${j + 1} difference`);
  }
  return cells;
}

// ---------------------------------------------------------------------------
// Checking
// ---------------------------------------------------------------------------

/** Reads a cell: a number, or a whole term like "3x^2" where the column has
 *  a power. */
export function parseCell(text: string, cell: Cell, variable: string): Frac | null {
  const t = text.replace(/\s/g, "").replace(/−/g, "-");
  const at = t.indexOf(variable);
  if (at < 0) return parseFrac(t);
  if (cell.power === undefined) return null;
  const tail = /^\^?(\d+)?$/.exec(t.slice(at + variable.length));
  if (!tail || Number(tail[1] ?? 1) !== cell.power) return null;
  const head = t.slice(0, at);
  return parseFrac(/^[+-]?$/.test(head) ? `${head}1` : head);
}

export type CellStatus = "blank" | "ok" | "wrong" | "unknown";

/** Status of every cell. "unknown" means a number it depends on is missing. */
export function checkCells(block: DivisionBlock): Record<string, CellStatus> {
  const cells = cellsOf(block);
  const typed = new Map<string, Frac | null>();
  for (const c of cells) {
    const text = block.cells[c.key];
    if (text?.trim()) typed.set(c.key, parseCell(text, c, block.variable));
  }
  const a = block.dividend.map((c) => parseFrac(c) ?? ZERO);
  const d = block.divisor.map((c) => parseFrac(c) ?? ZERO);
  const val = (key: string): Frac | null => typed.get(key) ?? null;

  const expected = (key: string): Frac | null => {
    const kind = key[0];
    if (block.method === "synthetic") {
      const i = Number(key.slice(1));
      if (kind === "p") {
        const prev = val(`s${i - 1}`);
        return prev && mul(prev, syntheticRoot(block));
      }
      if (i === 0) return a[0];
      const product = val(`p${i}`);
      return product && add(a[i], product);
    }
    const [j, i = 0] = key.slice(1).split(".").map(Number);
    /** Term i of the row round j starts from: the dividend, or the last
     *  difference with the next term brought down. */
    const start = (i: number): Frac | null =>
      j === 0 || i === d.length - 1 ? a[j + i] : val(`r${j - 1}.${i + 1}`);
    if (kind === "q") {
      const lead = start(0);
      return lead && div(lead, d[0]);
    }
    if (kind === "p") {
      const q = val(`q${j}`);
      return q && mul(q, d[i]);
    }
    const from = start(i);
    const product = val(`p${j}.${i}`);
    return from && product && add(from, neg(product));
  };

  return Object.fromEntries(
    cells.map((c): [string, CellStatus] => {
      if (!typed.has(c.key)) return [c.key, "blank"];
      const got = val(c.key);
      if (!got) return [c.key, "wrong"];
      const want = expected(c.key);
      return [c.key, !want ? "unknown" : same(got, want) ? "ok" : "wrong"];
    }),
  );
}
