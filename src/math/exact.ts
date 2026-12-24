/**
 * Exact answers for the calculator: fractions, multiples of π and roots.
 *
 * Arithmetic on fractions keeps its common denominator (9π/4 − π/4 = 8π/4):
 * reducing it is a step of its own.
 */
import type { MathJson } from "./engine";

/** (n / d) · π^k, not reduced. d > 0. */
interface Frac {
  n: number;
  d: number;
  k: number;
}

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));

/** Follows plain arithmetic as typed. `steps` counts the operations done, so a
 *  lone fraction is told apart from a calculation. Null if the input has
 *  anything else in it (functions, decimals, π added to a number). */
function follow(json: MathJson): { value: Frac; steps: number } | null {
  let steps = 0;
  const make = (n: number, d: number, k: number): Frac | null => {
    if (d === 0 || !Number.isSafeInteger(n) || !Number.isSafeInteger(d)) return null;
    return d < 0 ? { n: -n, d: -d, k } : { n, d, k };
  };
  const add = (a: Frac, b: Frac): Frac | null => {
    if (a.n !== 0 && b.n !== 0 && a.k !== b.k) return null;
    steps++;
    const d = (a.d / gcd(a.d, b.d)) * b.d;
    return make(a.n * (d / a.d) + b.n * (d / b.d), d, a.n === 0 ? b.k : a.k);
  };
  const isPi = (a: Frac) => a.n === 1 && a.d === 1 && a.k === 1;
  const times = (a: Frac, b: Frac): Frac | null => {
    if (!isPi(a) && !isPi(b)) steps++;
    return make(a.n * b.n, a.d * b.d, a.k + b.k);
  };
  const walk = (j: MathJson): Frac | null => {
    if (typeof j === "number") return make(j, 1, 0);
    if (j === "Pi") return make(1, 1, 1);
    if (!Array.isArray(j)) return null;
    const args = j.slice(1).map((a) => walk(a as MathJson));
    if (args.length === 0 || args.some((a) => a === null)) return null;
    const [a, b] = args as Frac[];
    const all = (f: (x: Frac, y: Frac) => Frac | null) =>
      (args as Frac[]).slice(1).reduce<Frac | null>((x, y) => x && f(x, y), a);
    switch (j[0]) {
      case "Delimiter":
        return args.length === 1 ? a : null;
      case "Negate":
        return make(-a.n, a.d, a.k);
      case "Add":
        return all(add);
      case "Subtract":
        return all((x, y) => add(x, { ...y, n: -y.n }));
      case "Multiply":
      case "InvisibleOperator":
        return all(times);
      case "Divide":
      case "Rational":
        if (args.length !== 2) return null;
        if (a.d !== 1 || b.d !== 1) steps++;
        return make(a.n * b.d, a.d * b.n, a.k - b.k);
      case "Power": {
        const e = b?.d === 1 && b.k === 0 ? b.n : NaN;
        if (!(Math.abs(e) <= 64) || a.k !== 0) return null;
        steps++;
        return e < 0 ? make(a.d ** -e, a.n ** -e, 0) : make(a.n ** e, a.d ** e, 0);
      }
      default:
        return null;
    }
  };
  const value = walk(json);
  return value && { value, steps };
}

/** LaTeX for (n / d) · symbol. */
function fracLatex(n: number, d: number, symbol = ""): string {
  if (n === 0) return "0";
  const size = Math.abs(n);
  const top = symbol && size === 1 ? symbol : `${size}${symbol}`;
  return `${n < 0 ? "-" : ""}${d === 1 ? top : `\\frac{${top}}{${d}}`}`;
}

/** The answer to fraction arithmetic, or null if it isn't that or there is
 *  nothing left to do. `reduce` asks for lowest terms straight away. */
export function fractionAnswer(json: MathJson, expected: number, reduce: boolean): string | null {
  const result = follow(json);
  if (!result) return null;
  const { value, steps } = result;
  const { k } = value;
  if (k !== 0 && k !== 1) return null;
  // The engine reads 1½ as a mixed number; when the two disagree, it is right.
  const size = (value.n / value.d) * Math.PI ** k;
  if (Math.abs(size - expected) > 1e-9 * Math.max(1, Math.abs(expected))) return null;
  let { n, d } = value;
  if (steps === 0 || reduce) {
    const g = gcd(n, d);
    if (steps === 0 && g === 1) return null;
    n /= g;
    d /= g;
  }
  return fracLatex(n, d, k === 1 ? "\\pi" : "");
}

const SQUAREFREE = [2, 3, 5, 6, 7, 10, 11, 13, 14, 15, 17, 19, 21, 22, 23, 26, 29, 30];

/** Recognises a value a function gave as a simple fraction, a fraction of π or
 *  a fraction of a root (0.866… → √3/2). */
export function recognise(value: number, allowFraction: boolean): string | null {
  const units: [number, string][] = [
    ...(allowFraction ? [[1, ""] as [number, string]] : []),
    [Math.PI, "\\pi"],
    ...SQUAREFREE.map((m): [number, string] => [Math.sqrt(m), `\\sqrt{${m}}`]),
  ];
  for (const [unit, symbol] of units) {
    for (let d = 1; d <= 24; d++) {
      const x = (value / unit) * d;
      const n = Math.round(x);
      if (n !== 0 && Math.abs(n) <= 1000 && Math.abs(x - n) < 1e-12 * Math.max(1, Math.abs(n))) {
        return fracLatex(n, d, symbol);
      }
    }
  }
  return null;
}
