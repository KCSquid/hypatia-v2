/**
 * Checking steps: does a line follow from the ones above it?
 *
 * It says only *that* a line doesn't, never why or what it should be. A mark on
 * correct work is worse than a mistake that goes unnoticed, so whatever can't
 * be read, or could have been meant in another way, gets no mark. A block of
 * math is one piece of working; an empty line in it starts another.
 *
 * Nothing is solved symbolically. Expressions are compared by their values in a
 * few places, and equations by whether the solutions of one are solutions of
 * the other.
 */
import { coefficients } from "./division";
import { cleanLatex, rawJson, readable, splitTopLevelEquals, type MathJson } from "./engine";

/** "step": doesn't follow from the line above. "equal": two things in the line
 *  itself aren't equal. */
export type Mark = "step" | "equal" | null;

type Unit = "deg" | "rad";
type Env = Record<string, number>;
type Fn = (env: Env) => number;
/** Lines give their angles in either unit, whatever the calculator is set to:
 *  something is only wrong if it is wrong in both. */
type Verdict = "follows" | "differs" | "unsure";

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

class Unreadable extends Error {}

const TRIG: Record<string, (x: number) => number> = {
  Sin: Math.sin,
  Cos: Math.cos,
  Tan: Math.tan,
  Sec: (x) => 1 / Math.cos(x),
  Csc: (x) => 1 / Math.sin(x),
  Cot: (x) => Math.cos(x) / Math.sin(x),
};
const INVERSE: Record<string, (x: number) => number> = {
  Arcsin: Math.asin,
  Arccos: Math.acos,
  Arctan: Math.atan,
};
const PLAIN: Record<string, (x: number) => number> = {
  Negate: (x) => -x,
  Abs: Math.abs,
  Sqrt: Math.sqrt,
  Square: (x) => x * x,
  Exp: Math.exp,
  Ln: Math.log,
  Lb: Math.log2,
  Sinh: Math.sinh,
  Cosh: Math.cosh,
  Tanh: Math.tanh,
};

const isNumber = (json: MathJson) => typeof json === "number" || (typeof json === "object" && !Array.isArray(json));
const isWholeFraction = (json: MathJson) =>
  Array.isArray(json) && (json[0] === "Divide" || json[0] === "Rational") && json.slice(1).every((j) => Number.isInteger(j));

function root(x: number, n: number): number {
  return x < 0 && Math.abs(n % 2) === 1 ? -((-x) ** (1 / n)) : x ** (1 / n);
}

/** A power with a fraction like 1/3 for its exponent is a root, which negative
 *  numbers can have. */
function compilePower(base: Fn, json: MathJson, power: Fn): Fn {
  if (isWholeFraction(json)) {
    const [, n, d] = json as [string, number, number];
    return (e) => root(base(e), d) ** n;
  }
  return (e) => base(e) ** power(e);
}

function compile(json: MathJson, unit: Unit, vars: Set<string>): Fn {
  if (typeof json === "number") return () => json;
  if (typeof json === "string") {
    if (json === "Pi") return () => Math.PI;
    if (json === "ExponentialE" || json === "e") return () => Math.E;
    // One letter, a Greek name, or one of those with an index.
    if (!/^[a-z]+(_\w+)?$|^[A-Z](_\w+)?$/.test(json) || json === "i") throw new Unreadable();
    vars.add(json);
    return (e) => e[json];
  }
  if (!Array.isArray(json)) {
    const value = Number(json.num);
    if (!Number.isFinite(value)) throw new Unreadable();
    return () => value;
  }
  const [op, ...parts] = json;
  const turn = unit === "deg" ? Math.PI / 180 : 1;
  if (op === "Apply" && Array.isArray(parts[0]) && parts[0][0] === "InverseFunction" && parts.length === 2)
    return compile([`Arc${String(parts[0][1]).toLowerCase()}`, parts[1]], unit, vars);
  // 2½ or 2·½?
  if (op === "InvisibleOperator" && parts.some((p, i) => i > 0 && isNumber(parts[i - 1]) && (isNumber(p) || isWholeFraction(p))))
    throw new Unreadable();

  const args = parts.map((p) => compile(p, unit, vars));
  const [a, b] = args;
  if (!a) throw new Unreadable();
  switch (op) {
    case "Add":
      return (e) => args.reduce((s, f) => s + f(e), 0);
    case "Multiply":
    case "InvisibleOperator":
      return (e) => args.reduce((s, f) => s * f(e), 1);
    case "Log":
      return b ? (e) => Math.log(a(e)) / Math.log(b(e)) : (e) => Math.log10(a(e));
  }
  if (args.length === 2) {
    switch (op) {
      case "Subtract":
        return (e) => a(e) - b(e);
      case "Divide":
      case "Rational":
        return (e) => a(e) / b(e);
      case "Power":
        return compilePower(a, parts[1], b);
      case "Root":
        return (e) => root(a(e), b(e));
    }
  }
  if (args.length === 1) {
    if (op === "Delimiter" || op === "List") return a;
    if (op in TRIG) return (e) => TRIG[op](a(e) * turn);
    if (op in INVERSE) return (e) => INVERSE[op](a(e)) / turn;
    if (op in PLAIN) return (e) => PLAIN[op](a(e));
  }
  throw new Unreadable();
}

/** One side of an equation, or an expression. */
interface Side {
  latex: string;
  json: MathJson;
  vars: string[];
  /** The value, with angles in degrees and in radians. */
  deg: Fn;
  rad: Fn;
  trig: boolean;
  /** How far off rounded decimals can make it, as a part of its value. */
  slack: number;
  /** The last digit of a number written without decimals: 1230 can be 1234.5
   *  rounded. */
  digit: number;
}

const FUNCTIONS = "arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|ln|log";
/** Something in braces, or a single sign. */
function group(latex: string, at: number): number {
  if (latex[at] !== "{") return /^(\\[A-Za-z]+\s*|[\s\S]|$)/.exec(latex.slice(at))![0].length + at;
  let depth = 0;
  for (let i = at; i < latex.length; i++) {
    if (latex[i] === "{") depth++;
    else if (latex[i] === "}" && --depth === 0) return i + 1;
  }
  return latex.length;
}

/** Puts brackets where people mean them: in "sin x(1+cos x)" and "sin x·2" the
 *  engine would take everything after "sin" as the angle. */
function untangle(latex: string): string {
  const name = new RegExp(`\\\\(?:${FUNCTIONS})(?![A-Za-z])`, "g");
  const skip = (at: number) => at + /^\s*/.exec(latex.slice(at))![0].length;
  let out = "";
  let done = 0;
  for (let m = name.exec(latex); m; m = name.exec(latex)) {
    let at = skip(m.index + m[0].length);
    while (/[_^]/.test(latex[at] ?? "")) at = skip(group(latex, at + 1));
    const start = at;
    let letters = false;
    if (/^\\[dt]?frac(?![A-Za-z])/.test(latex.slice(at))) {
      at = group(latex, skip(group(latex, skip(group(latex, at)))));
      letters = true;
    } else
      for (;;) {
        const part = /^(?:[\d.]+|([A-Za-z]|\\(?:theta|alpha|beta|gamma|phi|varphi|omega|lambda|delta|mu|rho|sigma|tau|pi)(?![A-Za-z])))\s*/.exec(latex.slice(at));
        if (!part) break;
        at += part[0].length;
        letters ||= !!part[1];
        while (/[_^]/.test(latex[at] ?? "")) at = skip(group(latex, at + 1));
      }
    if (at === start) continue;
    // "sin 2(x+1)" and "sin 2·30" are read in two ways.
    if (!letters && /^(\\left\s*[([|]|[([]|\\(cdot|times|[dt]?frac|sqrt)(?![A-Za-z]))/.test(latex.slice(at))) throw new Unreadable();
    out += `${latex.slice(done, m.index)}(${latex.slice(m.index, at)})`;
    done = at;
  }
  return out + latex.slice(done);
}

function readSide(source: string): Side {
  const latex = untangle(source).trim();
  // "6÷2(1+2)" is read in two ways.
  if (/\\div|\//.test(latex) && /(\\div|\/)\s*[\d.]+\s*([A-Za-z]|\\left|[([]|\\[a-z]*(sqrt|frac))/.test(latex)) throw new Unreadable();
  const json = rawJson(latex);
  if (JSON.stringify(json).includes('"Error"')) throw new Unreadable();
  const vars = new Set<string>();
  const deg = compile(json, "deg", vars);
  const rad = compile(json, "rad", vars);
  let slack = 0;
  for (const [text, , decimals] of latex.matchAll(/(\d*)\.(\d+)/g))
    slack += Number(text) ? (0.7 * 10 ** -decimals.length) / Number(text) : 0;
  const whole = /^-?\d*?[1-9]?(0*)$/.exec(latex.replace(/\s/g, ""));
  return {
    latex: latex.replace(/\\left|\\right|\\cdot|\s/g, ""),
    json,
    vars: [...vars].sort(),
    deg,
    rad,
    trig: new RegExp(`\\\\(?:arc)?(?:sin|cos|tan|sec|csc|cot)(?!h)`).test(latex),
    slack: slack && slack + 0.005,
    digit: whole ? 10 ** whole[1].length : 0,
  };
}

const unitsOf = (...sides: Side[]): Unit[] => (sides.some((s) => s.trig) ? ["deg", "rad"] : ["deg"]);

/** Wrong only if it is wrong whichever unit the angles are in. */
function inAnyUnit(units: Unit[], judge: (unit: Unit) => Verdict): Verdict {
  const verdicts = units.map(judge);
  if (verdicts.includes("follows")) return "follows";
  return verdicts.every((v) => v === "differs") ? "differs" : "unsure";
}

const PLACES = [0.37, 1.21, 2.63, 3.94, 5.31, 7.72, 0.83, 13.1, 1.77, 23.9, 4.48, 41.3];

/** Whether two expressions are the same. Only for positive values: people
 *  write √x² = x and mean those. */
function compare(a: Side, b: Side): Verdict {
  const tolerance = 1e-7 + a.slack + b.slack;
  const vars = [...new Set([...a.vars, ...b.vars])];
  return inAnyUnit(unitsOf(a, b), (unit) => {
    const close = (x: number, y: number) => Math.abs(x - y) <= tolerance * Math.max(Math.abs(x), Math.abs(y)) + 1e-9;
    if (!vars.length) {
      const [x, y] = [a[unit]({}), b[unit]({})];
      if (!Number.isFinite(x) || !Number.isFinite(y)) return "unsure";
      if (close(x, y)) return "follows";
      // Rounded to a whole number, when it doesn't come out even.
      const digit = Math.max(a.digit, b.digit);
      const even = !a.slack && !b.slack && [x, y].every((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6);
      return !even && Math.abs(x - y) <= digit ? "unsure" : "differs";
    }
    let valid = 0;
    let off = 0;
    for (let i = 0; i < PLACES.length; i++) {
      const env = Object.fromEntries(vars.map((v, k) => [v, PLACES[(i * (2 * k + 1) + 5 * k) % PLACES.length] * (1 + 0.013 * k)]));
      const [x, y] = [a[unit](env), b[unit](env)];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      valid++;
      if (!close(x, y)) off++;
    }
    if (valid < 4) return "unsure";
    if (!off) return "follows";
    // A variable that is gone has had a number put in its place.
    return off >= 0.6 * valid && a.vars.join() === b.vars.join() ? "differs" : "unsure";
  });
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

type Sign = "=" | "<" | ">";
/** One of the things a line says; "x = 2 or x = 3" says two. */
interface Claim {
  sides: Side[];
  sign: Sign;
}

interface Statement {
  /** It starts with "=", so it goes on from the line above. */
  goesOn: boolean;
  claims: Claim[];
  /** "f(x)" for a line that starts with "f(x) =". */
  name: string | null;
  latex: string;
}

/** Things with a meaning of their own, that values don't tell. */
const BEYOND =
  /\\(ne|neq|in|int|iint|oint|lim|sum|prod|infty|begin|partial|nabla|vec|overline|bar|hat|dot|cup|cap|forall|exists|ldots|cdots|dots|mathrm|operatorname|equiv|propto|sim|to|binom|imaginaryI|differentialD|lfloor|lceil|rightarrow|leftrightarrow|Leftrightarrow|iff|parallel|perp|angle|triangle)(?![A-Za-z])|\\not|'|\\prime|[?!;:&]|\\frac\{?d(\}|[a-z]\})|\\frac\{d\^/;

/** Splits where nothing is open. A separator comes back with what follows it. */
function split(latex: string, separator: RegExp): { by: string; text: string }[] {
  const out = [{ by: "", text: "" }];
  let depth = 0;
  for (let i = 0; i < latex.length; ) {
    const rest = latex.slice(i);
    const token = /^\\[A-Za-z]+|^[\s\S]/.exec(rest)![0];
    const found = depth === 0 && separator.exec(token)?.[0];
    if (found) out.push({ by: found, text: "" });
    else {
      if (/^[{([]$/.test(token)) depth++;
      if (/^[})\]]$/.test(token)) depth = Math.max(0, depth - 1);
      out[out.length - 1].text += token;
    }
    i += token.length;
  }
  return out;
}

const SIGNS: Record<string, Sign> = {
  "=": "=", "\\approx": "=", "<": "<", "\\lt": "<", "\\le": "<", "\\leq": "<", "\\leqslant": "<",
  ">": ">", "\\gt": ">", "\\ge": ">", "\\geq": ">", "\\geqslant": ">",
};
const NAMED = /^\s*([fghFGHPQR](?:_(?:\w|\{\w+\}))?\s*(?:\\left)?\([^()=]*\))\s*$/;

const cache = new Map<string, Statement | null>();

/** What a line says; null if it can't be read for sure. */
function read(line: string): Statement | null {
  const known = cache.get(line);
  if (known !== undefined) return known;
  let statement: Statement | null = null;
  try {
    statement = parse(line);
  } catch {
    // Unreadable, or something the engine trips over.
  }
  if (cache.size > 2000) cache.clear();
  cache.set(line, statement);
  return statement;
}

function parse(line: string): Statement | null {
  let latex = line
    .replace(/\\text\{\s*(or|and)\s*\}/gi, "\\lor ")
    .replace(/\\land(?![A-Za-z])|\\vee(?![A-Za-z])|\\wedge(?![A-Za-z])/g, "\\lor ");
  if (/\\text\{[^}]*[^}\s][^}]*\}/.test(latex)) return null;
  // "x = 30,150": two answers, or thirty thousand?
  if (/(?<![\d.,])\d{1,3}(,\d{3})+(?![\d,])/.test(latex)) return null;
  latex = readable(cleanLatex(latex))
    .replace(/^\s*(\\(therefore|implies|Rightarrow|Longrightarrow)(?![A-Za-z])\s*)+/, "")
    .replace(/\^\s*(\{\s*\\circ\s*\}|\\circ)|\\degree|°/g, " ")
    // "cos x" typed as three letters.
    .replace(new RegExp(`(?<![A-Za-z\\\\])(${FUNCTIONS})(?=[\\s^_({\\\\]|[a-z](?![a-z]))`, "g"), "\\$1 ");
  if (!latex.trim() || BEYOND.test(latex)) return null;

  let goesOn = false;
  let name: string | null = null;
  const claims: Claim[] = [];
  const parts = split(latex, /^(,|\\lor)$/);
  for (const [i, { text }] of parts.entries()) {
    const pieces = split(text, /^(=|<|>|\\approx|\\lt|\\gt|\\leq?|\\geq?|\\leqslant|\\geqslant)$/);
    const signs = [...new Set(pieces.slice(1).map((p) => SIGNS[p.by]))];
    if (signs.length > 1) return null;
    let texts = pieces.map((p) => p.text);
    if (texts.length > 1 && !texts[texts.length - 1].trim()) texts.pop(); // "2+3=", not finished
    if (texts.length > 1 && !texts[0].trim()) {
      if (i > 0 || parts.length > 1 || signs[0] !== "=") return null;
      goesOn = true;
      texts = texts.slice(1);
    }
    const named = !goesOn && texts.length > 1 && NAMED.exec(texts[0]);
    if (named) {
      if (parts.length > 1 || signs[0] !== "=") return null;
      name = named[1].replace(/\\left|\s/g, "");
      texts = texts.slice(1);
    }
    // f(2) in the middle of something isn't f times 2.
    if (texts.some((t) => /(?<![A-Za-z\\])[fgh]\s*(\\left)?\(/.test(t))) return null;
    if (texts.some((t) => !t.trim())) return null;
    for (const [plus, minus] of texts.some((t) => /\\(pm|mp)(?![A-Za-z])/.test(t)) ? [["+", "-"], ["-", "+"]] : [["", ""]]) {
      const sides = texts.map((t) => readSide(t.replace(/\\pm(?![A-Za-z])/g, plus).replace(/\\mp(?![A-Za-z])/g, minus)));
      // "x = 2, 3"
      if (i > 0 && sides.length === 1 && claims[0]?.sides.length > 1 && claims[0].sign === "=") sides.unshift(claims[0].sides[0]);
      claims.push({ sides, sign: signs[0] ?? "=" });
    }
  }
  // A list of expressions, or of inequalities, can mean anything.
  if (claims.length > 1 && claims.some((c) => c.sides.length === 1 || c.sign !== "=")) return null;
  return { goesOn, claims, name, latex: latex.replace(/\\left|\\right|\s/g, "") };
}

// ---------------------------------------------------------------------------
// Equations and inequalities
// ---------------------------------------------------------------------------

/** What is left of a line for the next one to follow from. */
interface Relation {
  claims: { left: Side; right: Side; sides: Side[]; sign: Sign }[];
  vars: string[];
  latex: string;
}

function relationOf({ claims, latex }: Pick<Statement, "claims" | "latex">): Relation {
  return {
    claims: claims.map(({ sides, sign }) => ({ left: sides[0], right: sides[sides.length - 1], sides, sign })),
    vars: [...new Set(claims.flatMap((c) => [c.sides[0], c.sides[c.sides.length - 1]].flatMap((s) => s.vars)))].sort(),
    latex,
  };
}

const sidesOf = (r: Relation) => r.claims.flatMap((c) => [c.left, c.right]);
const slackOf = (r: Relation) => Math.max(...r.claims.map((c) => c.left.slack + c.right.slack));

/** "x = (something without letters)" */
const isSolved = (r: Relation): boolean =>
  r.claims.every(({ left, right }) => {
    const [a, b] = left.vars.length ? [left, right] : [right, left];
    return a.json === a.vars[0] && !b.vars.length;
  });
/** "x = 3", also at the end of a longer line: nothing left to work out. */
const isDone = (r: Relation): boolean =>
  isSolved(r) && sidesOf(r).every((s) => s.vars.length > 0 || /^-?[\d.]+$|^-?\\frac(\{\d+\}|\d)(\{\d+\}|\d)$/.test(s.latex));

type Complex = [number, number];

const evaluate = (p: number[], [x, y]: Complex): Complex => {
  let re = 0;
  let im = 0;
  for (let i = p.length - 1; i >= 0; i--) [re, im] = [re * x - im * y + p[i], re * y + im * x];
  return [re, im];
};

/** All the zeros of a polynomial, also those that aren't real (Durand–Kerner). */
function zeros(p: number[]): Complex[] {
  const n = p.length - 1;
  const monic = p.map((c) => c / p[n]);
  const size = 1 + Math.max(...monic.slice(0, n).map(Math.abs));
  let z: Complex[] = Array.from({ length: n }, (_, i) => {
    const angle = (2 * Math.PI * i) / n + 0.4;
    const r = Math.min(size, 1 + Math.abs(monic[0]) ** (1 / n));
    return [r * Math.cos(angle), r * Math.sin(angle)];
  });
  for (let step = 0; step < 300; step++) {
    let moved = 0;
    z = z.map((zi, i) => {
      const [a, b] = evaluate(monic, zi);
      let [c, d]: Complex = [1, 0];
      z.forEach((zj, j) => {
        if (j !== i) [c, d] = [c * (zi[0] - zj[0]) - d * (zi[1] - zj[1]), c * (zi[1] - zj[1]) + d * (zi[0] - zj[0])];
      });
      const m = c * c + d * d || 1e-30;
      const [re, im] = [(a * c + b * d) / m, (b * c - a * d) / m];
      moved = Math.max(moved, Math.hypot(re, im));
      return [zi[0] - re, zi[1] - im];
    });
    if (moved < 1e-13 * size) break;
  }
  return z;
}

/** left − right as a polynomial, for each claim; null if one of them isn't. */
function polynomials(r: Relation): number[][] | null {
  const out: number[][] = [];
  for (const { left, right } of r.claims) {
    const [a, b] = [coefficients(left.json), coefficients(right.json)];
    if (!a || !b) return null;
    const p = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) - (b[i] ?? 0));
    while (p.length > 1 && Math.abs(p[p.length - 1]) < 1e-12) p.pop();
    if (p.length < 2) return null;
    out.push(p);
  }
  return out;
}

function comparePolynomials(before: number[][], after: number[][], slack: number): Verdict {
  const [a, b] = [before.flatMap(zeros), after.flatMap(zeros)];
  const near = ([x, y]: Complex, all: Complex[]) =>
    all.some(([u, v]) => Math.hypot(x - u, y - v) <= (slack * 2 + 1e-4) * Math.max(Math.hypot(x, y), Math.hypot(u, v), 1e-3));
  const rounded = (z: Complex, all: Complex[]) =>
    // 67.14 written as 67
    z[1] === 0 && Number.isInteger(z[0]) && all.some(([u]) => Math.abs(u - z[0]) <= 0.5 && (slack > 0 || Math.abs(u * 100 - Math.round(u * 100)) > 1e-4));
  const inside = (some: Complex[], all: Complex[]) => some.every((z) => near(z, all) || rounded(z.map((c) => (Math.abs(c) < 1e-9 ? 0 : c)) as Complex, all));
  return inside(b, a) || inside(a, b) ? "follows" : "differs";
}

/** Where to look for solutions: close together near zero, further apart away
 *  from it. */
const GRID: number[] = (() => {
  const half: number[] = [0];
  for (let x = 0.0713; x < 1e6; x += x < 12 ? 0.127 : x < 800 ? 2.713 : x * 0.21) half.push(x);
  return [...half.slice(1).map((x) => -x).reverse(), ...half];
})();

const NEAR = GRID.filter((x) => Math.abs(x) < 400);

const difference = (r: Relation, unit: Unit) =>
  r.claims.map(({ left, right }) => {
    const v = r.vars[0];
    const at = (side: Side, x: number) => side[unit]({ [v]: x });
    return {
      f: (x: number) => at(left, x) - at(right, x),
      size: (x: number) => Math.abs(at(left, x)) + Math.abs(at(right, x)),
    };
  });

/** Solutions that can be found by looking for them. */
function solutions(r: Relation, unit: Unit): number[] {
  const key = `${unit} ${r.latex}`;
  let found = solved.get(key);
  if (!found) {
    if (solved.size > 500) solved.clear();
    solved.set(key, (found = search(r, unit)));
  }
  return found;
}
const solved = new Map<string, number[]>();

function search(r: Relation, unit: Unit): number[] {
  const found: number[] = [];
  // Angles come back every turn, so there is no need to go far.
  const grid = sidesOf(r).some((s) => s.trig) ? NEAR : GRID;
  const add = (value: number) => {
    const x = Math.abs(value - Math.round(value)) < 1e-9 * Math.max(1, Math.abs(value)) ? Math.round(value) : value;
    if (!found.some((y) => Math.abs(x - y) < 1e-6 * Math.max(1, Math.abs(x)))) found.push(x);
  };
  for (const { f, size } of difference(r, unit)) {
    const isZero = (x: number) => Math.abs(f(x)) <= 1e-8 * (size(x) + 1e-3);
    for (let x = -30; x <= 30; x++) if (isZero(x)) add(x);
    // Where a curve only touches zero there is no change of sign to find.
    for (let k = -48; k <= 48; k++) for (const x of [k * 15, (k * Math.PI) / 12]) if (isZero(x)) add(x);
    let [x0, y0] = [grid[0], f(grid[0])];
    for (const x1 of grid.slice(1)) {
      const y1 = f(x1);
      if (y0 * y1 < 0) {
        let [lo, hi] = [x0, x1];
        for (let i = 0; i < 80 && hi - lo > 1e-14 * Math.abs(lo); i++) {
          const mid = (lo + hi) / 2;
          if (f(mid) * y0 > 0) lo = mid;
          else hi = mid;
        }
        if (isZero(lo) || isZero(hi)) add(isZero(lo) ? lo : hi); // or it jumps there, as tan does
      }
      [x0, y0] = [x1, y1];
    }
  }
  return found;
}

/** Whether a number solves it, or comes as close as rounding allows. */
function solves(x: number, r: Relation, unit: Unit, slack: number): boolean {
  return difference(r, unit).some(({ f, size }) => {
    const y = f(x);
    if (!Number.isFinite(y)) return true; // who knows
    if (Math.abs(y) <= 1e-6 * (size(x) + 1e-3)) return true;
    const reach = Math.max(slack * 2 * Math.abs(x), Number.isInteger(x) && Math.abs(x) > 3 && !(unit === "rad" && sidesOf(r).some((s) => s.trig)) ? 0.5 : 0);
    if (!reach) return false;
    return f(x - reach) * f(x + reach) <= 0 || (slack > 0 && Math.abs(y) <= slack * size(x));
  });
}

function compareEquations(before: Relation, after: Relation): Verdict {
  const slack = slackOf(before) + slackOf(after);
  const [p, q] = [polynomials(before), polynomials(after)];
  if (p && q) return comparePolynomials(p, q, slack);
  return inAnyUnit(unitsOf(...sidesOf(before), ...sidesOf(after)), (unit) => {
    const [a, b] = [solutions(before, unit), solutions(after, unit)];
    if (!a.length || !b.length) return "unsure";
    return b.every((x) => solves(x, before, unit, slack)) || a.every((x) => solves(x, after, unit, slack)) ? "follows" : "differs";
  });
}

function compareInequalities(before: Relation, after: Relation): Verdict {
  const slack = slackOf(before) + slackOf(after);
  const holds = (r: Relation, unit: Unit) => (x: number) =>
    r.claims.every(({ sides, sign }) =>
      sides.slice(1).every((s, i) => {
        const [a, b] = [sides[i][unit]({ [r.vars[0]]: x }), s[unit]({ [r.vars[0]]: x })];
        return sign === "<" ? a < b : a > b;
      }),
    );
  return inAnyUnit(unitsOf(...before.claims.concat(after.claims).flatMap((c) => c.sides)), (unit) => {
    /** Where one starts or stops being true. */
    const edges = (test: (x: number) => boolean) => {
      const out: { at: number; on: boolean }[] = [];
      for (let i = 1; i < GRID.length; i++) {
        let [lo, hi] = [GRID[i - 1], GRID[i]];
        const start = test(lo);
        if (start === test(hi)) continue;
        for (let k = 0; k < 60; k++) {
          const mid = (lo + hi) / 2;
          if (test(mid) === start) lo = mid;
          else hi = mid;
        }
        out.push({ at: hi, on: !start });
      }
      return out;
    };
    const [a, b] = [edges(holds(before, unit)), edges(holds(after, unit))];
    if (!a.length || !b.length) return "unsure";
    const same = (x: { at: number; on: boolean }, y: { at: number; on: boolean }) =>
      x.on === y.on && Math.abs(x.at - y.at) <= (slack * 2 + 1e-6) * Math.max(1, Math.abs(x.at));
    if (a.length === b.length && a.every((x, i) => same(x, b[i]))) return "follows";
    if (a.length === 1 && b.length === 1) return "differs";
    // One of the parts, or both parts taken together, is fine.
    const [inA, inB] = [holds(before, unit), holds(after, unit)];
    const clear = GRID.filter((x) => ![...a, ...b].some((e) => Math.abs(e.at - x) <= (slack * 2 + 1e-6) * Math.max(1, Math.abs(x))));
    return clear.some((x) => inA(x) && !inB(x)) && clear.some((x) => inB(x) && !inA(x)) ? "differs" : "unsure";
  });
}

/** True whatever the letters are. */
const isIdentity = (r: Relation): boolean =>
  r.vars.length > 0 && r.claims.length === 1 && r.claims[0].sign === "=" && compare(r.claims[0].left, r.claims[0].right) === "follows";

/** Sides that the two lines have in common. */
const shared = (a: Relation, b: Relation): Side[] =>
  sidesOf(b).filter((s) => sidesOf(a).some((t) => s.vars.join() === t.vars.join() && compare(t, s) === "follows"));

function follows(before: Relation, after: Relation): Verdict {
  if (before.latex === after.latex) return "follows";
  const [x, y] = [before.claims[0].sign, after.claims[0].sign];
  if ((x === "=") !== (y === "=")) return "unsure";
  if (!before.vars.length || !after.vars.length) return "unsure";
  if (x === "=") {
    if (isIdentity(before)) {
      if (isIdentity(after)) return "follows";
      // A proof usually changes one side at a time. Anything else can be an
      // identity that was written down to be used.
      return after.claims.length === 1 &&
        after.vars.every((v) => before.vars.includes(v)) &&
        sidesOf(after).every((s) => s.vars.length) &&
        compare(after.claims[0].left, after.claims[0].right) === "differs" &&
        shared(before, after).length
        ? "differs"
        : "unsure";
    }
    if (isIdentity(after)) return "unsure";
  }
  if (before.vars.join() !== after.vars.join()) return "unsure";
  if (before.vars.length === 1) return x === "=" ? compareEquations(before, after) : compareInequalities(before, after);
  // Two unknowns can be two equations of a system.
  const [a, b] = [before.claims[0], after.claims[0]];
  return before.claims.length === 1 && after.claims.length === 1 && x === "=" && compare(a.left, b.left) === "follows" && compare(a.right, b.right) === "follows"
    ? "follows"
    : "unsure";
}

/** Whether a line looks like the one above with something changed, and not like
 *  another question. */
function alike(before: Relation, after: Relation): boolean {
  const same = shared(before, after);
  if (same.some((s) => s.vars.length)) return true;
  const [[p] = [], [q] = []] = [polynomials(before) ?? [], polynomials(after) ?? []];
  if (p && q) return likeCoefficients(p, q);
  if (same.some((s) => Math.abs(s.deg({})) > 1)) return true;
  // Something like "sin x" or "x+5" is in both.
  const [a, b] = [before, after].map((r) => new Set(sidesOf(r).flatMap((s) => partsOf(s.json))));
  return [...b].some((part) => a.has(part));
}

/** The parts of an expression with a letter in them, letters themselves aside. */
function partsOf(json: MathJson): string[] {
  if (!Array.isArray(json)) return [];
  if (json[0] === "Delimiter" && json.length === 2) return partsOf(json[1] as MathJson);
  const inside = json.slice(1).flatMap((j) => partsOf(j as MathJson));
  const letter = json.slice(1).some((j) => typeof j === "string" && j !== "Pi");
  return letter || inside.length ? [...inside, JSON.stringify(json)] : [];
}

function likeCoefficients(p: number[], q: number[]): boolean {
  if (p.length !== q.length) return false;
  // Give or take a sign, which is what goes wrong most.
  const same = p.map((c, i) => Math.abs(Math.abs(c) - Math.abs(q[i])) < 1e-9 && Math.abs(c) > 1e-9);
  return same.filter(Boolean).length > 1 || same.some((s, i) => s && i > 0 && Math.abs(Math.abs(p[i]) - 1) > 1e-9);
}

// ---------------------------------------------------------------------------
// A block of lines
// ---------------------------------------------------------------------------

interface Entry {
  index: number;
  relation: Relation | null;
  /** For lines without "=", and what a line that starts with "=" goes on from. */
  last: Side | null;
  name: string | null;
  /** It was seen to follow from a line above, which it isn't a copy of. */
  proven: boolean;
}

/** Looks at a block line by line. Each line is held against what is written
 *  above it, right or wrong, so a slip is marked once, where it happened. */
export function checkSteps(lines: string[]): Mark[] {
  const marks: Mark[] = lines.map(() => null);
  /** The lines of the working so far. */
  let chain: Entry[] = [];
  /** Marked only if there is more to say that these lines are steps. */
  let doubts: number[] = [];
  const settle = () => {
    for (const index of doubts) if (chain.some((e) => e.proven)) marks[index] = "step";
    doubts = [];
  };
  const restart = () => {
    settle();
    chain = [];
  };

  lines.forEach((line, index) => {
    if (!cleanLatex(line) && !line.includes("\\text")) return restart();
    const statement = read(line);
    const above = chain.at(-1);
    if (!statement) return void chain.push({ index, relation: null, last: null, name: null, proven: false });
    const { claims, goesOn, name } = statement;
    const { sides, sign } = claims[0];
    const last = claims.length === 1 && sign === "=" ? sides[sides.length - 1] : null;

    // Parts of the line that should be equal. In "y = 2x+4 = 10" only numbers
    // can be held against each other.
    if (sign === "=" && claims.length === 1) {
      const chained = goesOn || name !== null;
      const alone = !chained && sides.length === 2;
      const hasLetters = chain.some((e) => e.relation?.vars.length || e.last?.vars.length || !e.last);
      let sure = chained;
      for (let i = 1; i < sides.length; i++) {
        const [a, b] = [sides[i - 1], sides[i]];
        const verdict = compare(a, b);
        const numbers = !a.vars.length && !b.vars.length;
        // "4 = −2" under an equation is how a solution is shown not to work.
        if (verdict === "differs" && (numbers ? !(alone && hasLetters) : sure)) marks[index] = "equal";
        sure ||= verdict === "follows" && a.vars.length > 0;
      }
    }

    if (goesOn) {
      const verdict = above?.last ? compare(above.last, sides[0]) : "unsure";
      if (verdict === "differs") marks[index] = "step";
      const first = above?.relation?.claims.length === 1 ? above.relation.claims[0].left : null;
      const relation = first ? relationOf({ claims: [{ sides: [first, last!], sign: "=" }], latex: `${first.latex}=${last!.latex}` }) : null;
      return void chain.push({ index, relation, last, name: above?.name ?? null, proven: verdict === "follows" && above!.last!.latex !== sides[0].latex });
    }

    if (name !== null || sides.length === 1) {
      const same = [...chain].reverse().filter((e) => e.last && (name === null ? !e.relation && !e.name : e.name === name));
      const verdicts = same.map((e) => compare(e.last!, last!));
      const proven = same.some((e, i) => verdicts[i] === "follows" && e.last!.latex !== last!.latex);
      if (above && same[0] === above && verdicts[0] === "differs" && !verdicts.includes("follows")) {
        const [p, q] = [coefficients(above.last!.json), coefficients(last!.json)];
        if (p && q && p.length > 1 && likeCoefficients(p, q)) doubts.push(index);
      }
      return void chain.push({ index, relation: null, last, name, proven });
    }

    const relation = relationOf(statement);
    const entry: Entry = { index, relation, last, name, proven: false };
    if (!relation.vars.length) return void chain.push(entry);
    const earlier = [...chain].reverse().filter((e) => e.relation?.vars.length);
    const verdicts = earlier.map((e) => follows(e.relation!, relation));
    if (verdicts.includes("follows")) {
      entry.proven = earlier.some((e, i) => verdicts[i] === "follows" && e.relation!.latex !== relation.latex);
    } else if (above?.relation && isDone(above.relation) && above.relation.vars.join() === relation.vars.join()) {
      // The line above is an answer. Another answer has to come from the same
      // equation; anything else is a new question.
      const work = earlier.findIndex((e) => !isDone(e.relation!));
      if (isDone(relation) && work >= 0 && verdicts[work] === "differs") marks[index] ??= "step";
      else restart();
    } else if (above && earlier[0] === above && verdicts[0] === "differs") {
      if (isSolved(relation)) marks[index] ??= "step";
      else if (alike(above.relation!, relation)) {
        if (isIdentity(above.relation!)) marks[index] ??= "step";
        else doubts.push(index);
      }
    }
    chain.push(entry);
  });
  settle();
  return marks;
}

// ---------------------------------------------------------------------------
// Where a question starts
// ---------------------------------------------------------------------------

const isNumeric = (s: Statement): boolean => s.claims.every((c) => c.sides.every((side) => !side.vars.length));
const lettersOf = (s: Statement): string[] => s.claims.flatMap((c) => c.sides.flatMap((side) => side.vars));
const numbersIn = (latex: string): string[] => latex.match(/\d+(\.\d+)?/g) ?? [];

/** Whether a line under finished working is something new. */
function startsAnew(above: (Statement | null)[], line: Statement | null): boolean {
  const last = above.at(-1);
  if (!last || !line || line.goesOn || line.name !== null) return false;
  const known = above.filter((s) => s !== null);
  const result = last.claims.length === 1 ? last.claims[0].sides.at(-1)! : null;
  const [first, ...more] = line.claims[0].sides;
  if (!more.length) {
    // An expression, under one that has been worked out.
    const letters = known.flatMap(lettersOf);
    const other = letters.length > 0 && first.vars.length > 0 && !first.vars.some((v) => letters.includes(v));
    return result !== null && (last.goesOn || last.claims[0].sides.length > 1) && known.every((s) => s.goesOn || !isRelation(s)) && (other || compare(result, first) === "differs");
  }
  if (isNumeric(line)) {
    // Sums, one under the other. One that uses an earlier result goes on.
    const results = known.flatMap((s) => numbersIn(s.claims[0].sides.at(-1)!.latex));
    return known.length === above.length && known.every((s) => isNumeric(s) && s.claims[0].sides.length > 1) && !numbersIn(line.latex).some((n) => results.includes(n));
  }
  if (last.goesOn || last.name !== null || !isRelation(last)) return false;
  const [before, after] = [relationOf(last), relationOf(line)];
  // "y = 2(5) + 1" works something out; nobody is asked that.
  if (!isDone(before) || isSolved(after)) return false;
  if (known.some((s) => isRelation(s) && !s.goesOn && follows(relationOf(s), after) === "follows")) return false;
  const seen = new Set(known.flatMap(lettersOf));
  if (before.vars.join() === after.vars.join()) return true;
  // The slope that was found goes into the equation of the line.
  const used = after.vars.length > 1 && numbersIn(result?.latex ?? "").some((n) => numbersIn(line.latex).includes(n));
  return !used && !after.vars.some((v) => seen.has(v));
}
const isRelation = (s: Statement): boolean => s.name === null && s.claims[0].sides.length > 1;

/** The lines of a block that are questions, by index: the first of every piece
 *  of working. */
export function questionLines(lines: string[]): number[] {
  const out: number[] = [];
  let above: (Statement | null)[] = [];
  lines.forEach((line, index) => {
    if (!cleanLatex(line) && !line.includes("\\text")) return void (above = []);
    const statement = read(line);
    if (!above.length || startsAnew(above, statement)) {
      above = [];
      out.push(index);
    }
    above.push(statement);
  });
  return out;
}

/** Whether a line is surely more of the same working as one above it, with a
 *  table or graph between them. */
export function continues(above: string, line: string, afterDivision: boolean): boolean {
  const [a, b] = [read(above), read(line)];
  if (!a || !b) return false;
  const sides = (s: Statement) => s.claims.flatMap((c) => c.sides).filter((side) => side.vars.length);
  if (sides(b).some((s) => sides(a).some((t) => compare(t, s) === "follows"))) return true;
  if (!isRelation(a) || !isRelation(b) || a.goesOn || b.goesOn) return afterDivision && isRelation(b) && isIdentity(relationOf(b));
  // Dividing is often checked with "dividend = divisor · quotient".
  return isIdentity(relationOf(b)) ? afterDivision : follows(relationOf(a), relationOf(b)) === "follows";
}

/** "180 − 52 = 128" → "180 − 52": what was asked, if a line has only numbers and
 *  its own answer. Null for any other line. */
export function asked(line: string): string | null {
  const statement = read(line);
  if (!statement || statement.goesOn || statement.name !== null || statement.claims.length > 1) return null;
  const [{ sign, sides }] = statement.claims;
  if (sign !== "=" || sides.length < 2 || !isNumeric(statement)) return null;
  return splitTopLevelEquals(line)[0].trim() || null;
}
