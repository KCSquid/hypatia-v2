import { ComputeEngine } from "@cortex-js/compute-engine";

/**
 * The one ComputeEngine instance. Every operation (evaluate, simplify, expand,
 * factor) goes through it, so the angle unit applies everywhere. Never import
 * the library's free functions (`simplify`, `expandAll`, …): they use a
 * different, default engine.
 */
const ce = new ComputeEngine();
ce.angularUnit = "deg";

export type AngleUnit = "deg" | "rad";
export type TransformOp = "simplify" | "expand" | "factor";

export function setAngleUnit(unit: AngleUnit): void {
  ce.angularUnit = unit;
}

export function getAngleUnit(): AngleUnit {
  return ce.angularUnit === "rad" ? "rad" : "deg";
}

type Expr = NonNullable<ReturnType<typeof ce.parse>>;

const isLiteral = (e: Expr): boolean =>
  (e as unknown as { isNumberLiteral?: boolean }).isNumberLiteral === true;

/** Removes things the parser can't handle or that carry no math:
 *  `\text{…}`, MathLive's `\left.`/`\right.` null delimiters, empty sub- and
 *  superscripts, placeholders and spacing commands. */
export function cleanLatex(latex: string): string {
  return latex
    .replace(/\\text\{[^}]*\}/g, "")
    .replace(/\\left\./g, "")
    .replace(/\\right\./g, "")
    .replace(/[_^]\{\}/g, "")
    .replace(/\\placeholder(\[[^\]]*\])?\{\}/g, "")
    .replace(/\\(displaystyle|,|;|!|quad|qquad)/g, " ")
    .trim();
}

/** Splits on `=` signs that are not inside braces or brackets. */
export function splitTopLevelEquals(latex: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < latex.length; i++) {
    const c = latex[i];
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth = Math.max(0, depth - 1);
    else if (c === "=" && depth === 0) {
      parts.push(latex.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(latex.slice(start));
  return parts;
}

function hasErrors(expr: Expr): boolean {
  return !expr.isValid || JSON.stringify(expr.json).includes('"Error"');
}

function toLatex(expr: Expr): string {
  return expr.toLatex({ digitGroupSeparator: "" });
}

/** Formats a JS number for display: at most 10 significant digits, no
 *  exponent notation in LaTeX. */
function formatNumber(x: number): string {
  if (Object.is(x, -0)) x = 0;
  const rounded = Number(x.toPrecision(10));
  const s = String(rounded);
  const m = /^(-?[\d.]+)e([+-]\d+)$/.exec(s);
  if (!m) return s;
  return `${m[1]}\\times10^{${Number(m[2])}}`;
}

const NON_VALUE_OPS = new Set(["Delimiter", "Sequence", "Tuple", "List", "Pair", "Triple"]);
const FUNCTION_RE = /\\(sin|cos|tan|sec|csc|cot|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|sqrt|pi)\b|\\exponentialE|\./;
const FRACTION_RE = /\\frac|\/|\\div/;

/**
 * Evaluates a closed or symbolic expression and returns display LaTeX.
 *
 * Display policy:
 * - integers are shown as integers;
 * - an exact fraction stays a fraction when the input was plain fraction
 *   arithmetic (`\frac{1}{3}+\frac{1}{6}` → `\frac{1}{2}`);
 * - anything else numeric (trig, roots, π, decimals in the input) is shown as
 *   a decimal (`\sin(30)` in degrees → `0.5`, `\sqrt{2}` → `1.414213562`);
 * - expressions with unknowns are shown in evaluated symbolic form (`x+x` → `2x`).
 */
export function evaluateLatex(latex: string): string | null {
  const src = cleanLatex(latex);
  if (!src) return null;
  const expr = ce.parse(src);
  if (!expr || hasErrors(expr)) return null;

  // Lists and tuples ("LS=RS,QED") are prose, not something to evaluate.
  if (NON_VALUE_OPS.has(expr.operator)) return null;

  const exact = expr.evaluate();
  if (hasErrors(exact)) return null;

  if (exact.unknowns.length > 0) return toLatex(exact);

  const numeric = exact.N();
  if (!isLiteral(numeric)) return toLatex(exact);
  const re = numeric.re;
  const im = numeric.im;
  if (!Number.isFinite(re) || !Number.isFinite(im)) return toLatex(exact);
  if (im !== 0) return toLatex(numeric);

  if (isLiteral(exact) && Number.isInteger(re) && Math.abs(re) < 1e15) return String(re);
  const isRational = exact.operator === "Rational" || (isLiteral(exact) && exact.isRational);
  if (isRational && FRACTION_RE.test(src) && !FUNCTION_RE.test(src)) return toLatex(exact);
  return formatNumber(re);
}

/**
 * The ghost suggestion for a line ending in `=`: the value of the segment
 * right before the trailing `=`. Returns null when there is nothing useful to
 * show (no trailing `=`, parse error, or the value is just the input again).
 */
export function suggestCompletion(latex: string): string | null {
  const trimmed = latex.trimEnd();
  if (!trimmed.endsWith("=")) return null;
  const parts = splitTopLevelEquals(trimmed).slice(0, -1).map((p) => p.trim());
  const segment = [...parts].reverse().find((p) => cleanLatex(p) !== "");
  if (!segment) return null;
  try {
    const result = evaluateLatex(segment);
    if (result === null) return null;
    if (normalize(result) === normalize(cleanLatex(segment))) return null;
    return result;
  } catch {
    return null;
  }
}

function normalize(latex: string): string {
  return latex.replace(/\s+/g, "").replace(/\\left|\\right/g, "");
}

export type TransformResult =
  | { ok: true; latex: string; changed: boolean }
  | { ok: false };

function applyOp(op: TransformOp, expr: Expr): Expr {
  switch (op) {
    case "simplify":
      return expr.simplify();
    case "expand":
      return ce.box(["ExpandAll", expr]).evaluate();
    case "factor":
      return ce.box(["Factor", expr]).evaluate();
  }
}

/**
 * Simplify, expand or factor a line. For equations (`a = b`) each side is
 * transformed separately, so proof lines like `LS = RS` keep their shape.
 */
export function transformLatex(op: TransformOp, latex: string): TransformResult {
  const src = cleanLatex(latex).replace(/=\s*$/, "");
  if (!src) return { ok: false };
  try {
    const sides = splitTopLevelEquals(src).map((s) => s.trim());
    if (sides.some((s) => s === "")) return { ok: false };
    const before: string[] = [];
    const after: string[] = [];
    for (const side of sides) {
      const expr = ce.parse(side);
      if (!expr || hasErrors(expr)) return { ok: false };
      const out = applyOp(op, expr);
      if (hasErrors(out)) return { ok: false };
      before.push(toLatex(expr));
      after.push(toLatex(out));
    }
    const result = after.join("=");
    return { ok: true, latex: result, changed: normalize(result) !== normalize(before.join("=")) };
  } catch {
    return { ok: false };
  }
}
