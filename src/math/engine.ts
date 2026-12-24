import { ComputeEngine } from "@cortex-js/compute-engine";
import { fractionAnswer, recognise } from "./exact";

/**
 * The one ComputeEngine instance, so the angle unit applies everywhere. Never
 * import the library's free functions (`evaluate`, `compile`, …): they use a
 * different, default engine.
 *
 * Hypatia is for learning: the engine is used as a calculator and to read what
 * was typed, never to do algebra for the user.
 */
const ce = new ComputeEngine();
ce.angularUnit = "deg";

export type AngleUnit = "deg" | "rad";

export function setAngleUnit(unit: AngleUnit): void {
  ce.angularUnit = unit;
}

export function getAngleUnit(): AngleUnit {
  return ce.angularUnit === "rad" ? "rad" : "deg";
}

export type AnswerForm = "fraction" | "decimal";
let answerForm: AnswerForm = "fraction";

export function setAnswerForm(form: AnswerForm): void {
  answerForm = form;
}

/** The parts of MathJSON we read. */
export type MathJson = number | string | { num: string } | [string, ...MathJson[]];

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

/** The expression exactly as typed, before the engine reorders or simplifies it. */
export function rawJson(latex: string): MathJson {
  return ce.parse(latex, { form: "raw" }).json as MathJson;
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
const FUNCTION_RE = /\\(sin|cos|tan|sec|csc|cot|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|sqrt|pi)\b|\\exponentialE/;
const TRIG_RE = /\\(sin|cos|tan|sec|csc|cot)\b/;

/**
 * True if a pocket calculator could take this input: numbers, constants and
 * functions, but no variables. Checked on the expression as typed, so `x-x`
 * or `\int_0^1 x\,dx` don't slip through because the variable cancels.
 */
function isCalculatorInput(src: string): boolean {
  const walk = (json: MathJson): boolean => {
    // Constants and function names are capitalised words ("Pi", "Sin").
    if (typeof json === "string") return json === "e" || /^[A-Z][A-Za-z]+$/.test(json);
    if (Array.isArray(json)) return json.slice(1).every(walk);
    return true;
  };
  return walk(rawJson(src));
}

/** True for sums of plain roots, like the exact value of sin 15°. Roots inside
 *  roots (sin 36°) are better as a decimal. */
function isRootExpression(json: MathJson): boolean {
  if (typeof json === "number") return Number.isInteger(json);
  if (!Array.isArray(json)) return false;
  if (json[0] === "Sqrt") return typeof json[1] === "number";
  return (
    ["Add", "Subtract", "Multiply", "Divide", "Rational", "Negate"].includes(json[0]) &&
    json.slice(1).every((j) => isRootExpression(j as MathJson))
  );
}

/** The exact form of an evaluated expression, or null if it has no simple one. */
function exactAnswer(src: string, exact: Expr, value: number): string | null {
  const hasDecimals = src.includes(".");
  if (!hasDecimals) {
    // Typing ÷ asks for the result of a division, not for a fraction.
    const fraction = fractionAnswer(rawJson(src), value, src.includes("\\div"));
    if (fraction) return fraction;
    if (isLiteral(exact) && exact.isRational && Math.abs(value) < 1e15) {
      const latex = toLatex(exact);
      return latex.length <= 30 ? latex : null;
    }
  }
  if (!FUNCTION_RE.test(src)) return null;
  const known = recognise(value, !hasDecimals);
  if (known) return known;
  return TRIG_RE.test(src) && isRootExpression(exact.json as MathJson) ? toLatex(exact) : null;
}

/**
 * Evaluates a calculator expression. Returns the answers worth offering, best
 * first, as display LaTeX; none if it has variables or no finite value.
 *
 * With answers as fractions, the exact form comes first (see exact.ts) and the
 * decimal is what is left when there is no exact form, or when the line
 * already shows it. With decimals, there is only the decimal.
 */
function answers(latex: string): string[] {
  const src = cleanLatex(latex);
  if (!src) return [];
  const expr = ce.parse(src);
  if (!expr || hasErrors(expr)) return [];

  // Lists and tuples ("LS=RS,QED") are prose, not something to evaluate.
  if (NON_VALUE_OPS.has(expr.operator)) return [];
  if (!isCalculatorInput(src)) return [];

  const exact = expr.evaluate();
  if (hasErrors(exact)) return [];

  const numeric = exact.N();
  if (!isLiteral(numeric)) return [];
  const { re, im } = numeric;
  if (!Number.isFinite(re) || !Number.isFinite(im)) return [];
  if (im !== 0) return [toLatex(numeric)];

  const decimal = Number.isInteger(re) && Math.abs(re) < 1e15 ? String(re) : formatNumber(re);
  const form = answerForm === "fraction" ? exactAnswer(src, exact, re) : null;
  return form ? [form, decimal] : [decimal];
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
    const typed = normalize(cleanLatex(segment));
    return answers(segment).find((a) => normalize(a) !== typed) ?? null;
  } catch {
    return null;
  }
}

/** For comparing an answer with what was typed: `\frac12` is `\frac{1}{2}`. */
function normalize(latex: string): string {
  return latex.replace(/[\s{}]+/g, "").replace(/\\left|\\right/g, "");
}
