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
    // The engine takes 2.5(3) as a decimal that repeats, 2.5333…
    .replace(/(\d*\.\d+)\s*(?=(\\left\s*)?\()/g, "$1\\cdot ")
    // The engine takes \log_28 as a logarithm with base 28.
    .replace(/(\\log\s*_)\s*(\d)/g, "$1{$2}")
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

/** Formats a JS number for display: 10 significant digits, or as many as it
 *  takes to reach the decimal point. A number too big for that is written with
 *  a power of ten, so that rounded digits never pass for exact ones. */
function formatNumber(x: number): string {
  if (Object.is(x, -0)) x = 0;
  const size = Math.abs(x);
  const s =
    size >= 1e14
      ? x.toExponential(9).replace(/\.?0+e/, "e")
      : String(Number(x.toPrecision(size >= 1e10 ? 15 : 10)));
  const m = /^(-?[\d.]+)e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const power = `10^{${Number(m[2])}}`;
  return m[1] === "1" ? power : `${m[1]}\\times${power}`;
}

/** All the digits of a whole number, if the engine is sure of them (it works
 *  with 21). */
function wholeNumber(exact: Expr, value: number): string | null {
  if (Math.abs(value) >= 1e20 || !Number.isInteger(value)) return null;
  if (Math.abs(value) < 1e15) return String(value);
  const { json } = exact;
  // A plain number is one that JS can hold exactly.
  if (typeof json === "number") return String(BigInt(json));
  const digits = typeof json === "object" && json !== null && "num" in json ? String(json.num) : "";
  return /^-?\d+$/.test(digits) ? digits : null;
}

const NON_VALUE_OPS = new Set(["Delimiter", "Sequence", "Tuple", "List", "Pair", "Triple"]);
const FUNCTION_RE = /\\(sin|cos|tan|sec|csc|cot|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|sqrt|pi)(?![A-Za-z])|\\exponentialE/;
const TRIG_RE = /\\(sin|cos|tan|sec|csc|cot)(?![A-Za-z])/;

/** Units and other words among the numbers: "5 m + 3 cm" isn't 8. A label in
 *  front ("area = ") changes nothing. */
const hasWords = (latex: string): boolean =>
  /\\text\{[^}]*[^}\s][^}]*\}/.test(latex.replace(/^(\s|\\text\{[^}]*\})+/, ""));

/** n choose r, or the number of ways to arrange r out of n; as digits. */
function count(n: number, r: number, ordered: boolean): string | null {
  if (n > 1000) return null;
  let out = 1n;
  for (let i = 0n; i < BigInt(r); i++) {
    out *= BigInt(n) - i;
    if (!ordered) out /= i + 1n;
  }
  return out < 10n ** 20n ? String(out) : null;
}

/** Rewrites what people write and the engine doesn't read: 1,000 and
 *  \binom{5}{2}, 5C2, ₅P₂. */
export function readable(latex: string): string {
  let depth = 0;
  const src = latex
    .replace(/\{,\}/g, ",\u200b") // MathLive's own way to write a separator
    // Between brackets a comma can also be what separates two numbers.
    .replace(/[([{]|[)\]}]|(?<![\d.,])\d{1,3}(,\u200b?\d{3})+(?![\d.]*,|\d)/g, (m) => {
      if (m.length === 1) depth += /[([{]/.test(m) ? 1 : -1;
      else if (depth === 0 || m.includes("\u200b")) return m.replace(/[,\u200b]/g, "");
      return m;
    })
    .replace(/,\u200b/g, "{,}");
  const counted = (whole: string, n: string, r: string, ordered: boolean) => {
    const value = count(Number(n), Number(r), ordered);
    return value === null ? whole : `(${value})`;
  };
  const num = "(?:\\{(\\d{1,4})\\}|(\\d))";
  return src
    .replace(/\\[dt]?binom(?:\{(\d{1,4})\}|(\d))(?:\{(\d{1,4})\}|(\d))/g, (m, a, b, c, d) => counted(m, a ?? b, c ?? d, false))
    .replace(new RegExp(`(?:\\{\\})?[_^]${num}([CP])_${num}`, "g"), (m, a, b, kind, c, d) => counted(m, a ?? b, c ?? d, kind === "P"))
    .replace(/(?<![\d.])(\d{1,4})([CP])(\d{1,4})(?![\d.])/g, (m, n, kind, r) => counted(m, n, r, kind === "P"));
}

/** A sum or product is worked out only between whole numbers, and not too many
 *  of them. */
const MAX_TERMS = 1000;

/**
 * True if a pocket calculator could take this input: numbers, constants and
 * functions, but no variables, except the one a finite sum counts with.
 * Checked on the expression as typed, so `x-x` or `\int_0^1 x\,dx` don't slip
 * through because the variable cancels.
 */
function isCalculatorInput(json: MathJson): boolean {
  const walk = (json: MathJson, counters: string[]): boolean => {
    // Constants and function names are capitalised words ("Pi", "Sin").
    if (typeof json === "string") return json === "e" || counters.includes(json) || /^[A-Z][A-Za-z]+$/.test(json);
    if (!Array.isArray(json)) return true;
    if (json[0] === "Sum" || json[0] === "Product") {
      const [, body, range, ...more] = json;
      if (more.length || !Array.isArray(range) || range.length !== 4) return false;
      const [, counter, from, to] = range;
      if (typeof counter !== "string" || !Number.isInteger(from) || !Number.isInteger(to)) return false;
      if ((to as number) - (from as number) >= MAX_TERMS) return false;
      return walk(body, [...counters, counter]);
    }
    return json.slice(1).every((j) => walk(j as MathJson, counters));
  };
  return walk(json, []);
}

/** The engine has no real value for ∛−8. An odd root of a negative number is
 *  minus the root of the positive one. */
function oddRoots(json: MathJson): MathJson {
  if (!Array.isArray(json)) return json;
  const [op, ...args] = json;
  const out = [op, ...args.map((a) => oddRoots(a as MathJson))] as [string, ...MathJson[]];
  const degree = out[2];
  if (op !== "Root" || typeof degree !== "number" || degree % 2 !== 1) return out;
  const { re } = ce.box(out[1] as never).N();
  return re < 0 ? ["Negate", ["Root", ["Negate", out[1]], degree]] : out;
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
  if (hasWords(latex)) return [];
  const src = readable(cleanLatex(latex));
  if (!src) return [];
  const raw = rawJson(src);
  const expr = src.includes("\\sqrt[") ? ce.box(oddRoots(raw) as never) : ce.parse(src);
  if (!expr || hasErrors(expr)) return [];

  // Lists and tuples ("LS=RS,QED") are prose, not something to evaluate.
  if (NON_VALUE_OPS.has(expr.operator)) return [];
  if (!isCalculatorInput(raw)) return [];

  const exact = expr.evaluate();
  if (hasErrors(exact)) return [];

  const numeric = exact.N();
  if (!isLiteral(numeric)) return [];
  const { re, im } = numeric;
  if (!Number.isFinite(re) || !Number.isFinite(im)) return [];
  if (im !== 0) return [toLatex(numeric)];

  const decimal = wholeNumber(exact, re) ?? formatNumber(re);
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
    const typed = normalize(readable(cleanLatex(segment)));
    return answers(segment).find((a) => normalize(a) !== typed) ?? null;
  } catch {
    return null;
  }
}

/** For comparing an answer with what was typed: `\frac12` is `\frac{1}{2}`. */
function normalize(latex: string): string {
  return latex.replace(/[\s{}]+/g, "").replace(/\\left|\\right/g, "");
}
