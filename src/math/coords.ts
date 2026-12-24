import { getAngleUnit } from "./engine";

/**
 * Reading and showing graph coordinates. Values are plain numbers; this turns
 * "5pi/6" or "14/3" into one, and back into the form you would write.
 */

/** Trig follows the app's angle unit. */
const angle = (f: (x: number) => number) => (x: number) => f(getAngleUnit() === "deg" ? (x * Math.PI) / 180 : x);
const FUNCTIONS: Record<string, (x: number) => number> = {
  sin: angle(Math.sin),
  cos: angle(Math.cos),
  // Undefined at 90°, where rounding would give a huge number instead.
  tan: angle((x) => (Math.abs(Math.cos(x)) < 1e-12 ? NaN : Math.tan(x))),
  log: Math.log10,
  ln: Math.log,
  abs: Math.abs,
};

/** Works out a number typed the way a calculator takes it: + − × ÷, powers,
 *  fractions, π, √, brackets, sin(…) and the like, no variables. Null if it
 *  isn't one. */
export function parseValue(text: string): number | null {
  const src = text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[−–]/g, "-")
    .replace(/π/g, "pi")
    .replace(/√/g, "sqrt")
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .trim();
  const tokens = src.match(/\d+\.?\d*|\.\d+|pi|[a-z]+|[^\s]/g) ?? [];
  let i = 0;
  const fail = (): never => {
    throw new SyntaxError("not a number");
  };

  const atom = (): number => {
    const t = tokens[i++] ?? fail();
    if (/^[\d.]*\d\.?$/.test(t)) return Number(t);
    if (t === "pi") return Math.PI;
    if (t === "sqrt") return Math.sqrt(atom());
    const f = Object.hasOwn(FUNCTIONS, t) ? FUNCTIONS[t] : null;
    // Brackets are needed: "sin pi/6" could mean two things.
    if (f) return tokens[i] === "(" ? f(atom()) : fail();
    if (t !== "(") return fail();
    const value = sum();
    return tokens[i++] === ")" ? value : fail();
  };
  const power = (): number => {
    const base = atom();
    if (tokens[i] !== "^") return base;
    i++;
    return base ** signed(); // 2^-1, and 2^3^2 from the right
  };
  const signed = (): number => {
    if (tokens[i] !== "-") return power();
    i++;
    return -signed();
  };
  const product = (): number => {
    let value = signed();
    for (;;) {
      const t = tokens[i];
      if (t === "*" || t === "/") {
        i++;
        const next = signed();
        value = t === "*" ? value * next : value / next;
      } else if (t === "(" || /^[a-z]/.test(t ?? "")) value *= power(); // 3pi, 2(5)
      else return value;
    }
  };
  const sum = (): number => {
    let value = product();
    while (tokens[i] === "+" || tokens[i] === "-") value += tokens[i++] === "+" ? product() : -product();
    return value;
  };

  try {
    const value = sum();
    return i === tokens.length && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Reads "2, -3" or "(2, -3)". */
export function parsePair(text: string): { x: number; y: number } | null {
  const parts = text.split(",");
  if (parts.length !== 2) return null;
  let [a, b] = parts.map((p) => p.trim());
  if (a.startsWith("(") && b.endsWith(")") && parseValue(a) === null) {
    a = a.slice(1);
    b = b.slice(0, -1);
  }
  const x = parseValue(a);
  const y = parseValue(b);
  return x === null || y === null ? null : { x, y };
}

const minus = (s: string) => s.replace("-", "−");

/** Shows a value exactly when it has a simple form (3, 3.5, 14/3, 5π/6), else
 *  rounded. `step` is the size of one grid square: it sets the precision. */
export function formatValue(value: number, step: number): string {
  const eps = step * 1e-6;
  const near = (v: number) => Math.abs(v - Math.round(v));
  if (near(value) < eps) return minus(String(Math.round(value) || 0));

  for (let d = 1; d <= 36; d++) {
    const n = Math.round((value / Math.PI) * d);
    if (n === 0 || Math.abs((n * Math.PI) / d - value) >= eps) continue;
    const top = `${n < 0 ? "−" : ""}${Math.abs(n) === 1 ? "" : Math.abs(n)}π`;
    return d === 1 ? top : `${top}/${d}`;
  }

  const digits = Math.min(12, Math.max(2, Math.ceil(-Math.log10(step) - 1e-9) + 2));
  const decimal = Number(value.toFixed(digits)) || 0;
  if (Math.abs(decimal - value) >= eps) {
    for (let d = 3; d <= 12; d++) {
      const n = Math.round(value * d);
      if (Math.abs(n / d - value) < eps) return minus(`${n}/${d}`);
    }
  }
  return minus(String(decimal));
}
