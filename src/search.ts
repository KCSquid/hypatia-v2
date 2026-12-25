/**
 * Search inside pages. Math is compared by what you would type for it, not by
 * its LaTeX, so "x^2+4" and "1/2" find what they look like.
 */
import type { Page } from "./format/schema";
import { pieces, plainText } from "./format/text";
import { db } from "./store/db";
import type { PageMeta } from "./store/notebook";

/** Something on a page that can be found. */
interface Entry {
  /** The line or block to go to. */
  id: string;
  kind: "math" | "text";
  /** As written: LaTeX or text. */
  source: string;
  /** What the search looks in. */
  key: string;
  /** Math with its brackets, which tell 1/2 from (x+1)/(2x). */
  strict?: string;
}

export interface Hit extends Entry {
  page: PageMeta;
  /** Where in the text it was found. */
  at: number;
}

// ---------------------------------------------------------------------------
// Making things comparable
// ---------------------------------------------------------------------------

/** Without capitals and accents, and as long as it was. */
export const fold = (s: string): string => s.replace(/[À-ɏ]/g, (c) => c.normalize("NFD")[0]).toLowerCase();

const SYMBOLS: Record<string, string> = {
  "×": "*", "·": "*", "⋅": "*", "÷": "/", "−": "-", "±": "+-", "≤": "<=", "≥": ">=", "≠": "!=", "√": "sqrt", "∛": "root3",
  "∞": "infinity", "π": "pi", "θ": "theta", "α": "alpha", "β": "beta", "→": "->",
};
const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** Math as one run of characters, however it was spaced. */
const tidy = (s: string): string =>
  fold(s)
    .replace(/[⁰¹²³⁴-⁹]+/g, (run) => `^${[...run].map((c) => SUPERSCRIPTS.indexOf(c)).join("")}`)
    .replace(/\*\*/g, "^")
    .replace(/[^\x20-\x7e]/g, (c) => SYMBOLS[c] ?? c)
    .replace(/[\s{}]/g, "");
/** Brackets don't have to be right either. */
const loosen = (s: string): string => s.replace(/[()[\]]/g, "");

/** What people type for a command, if it isn't its name. */
const TYPED: Record<string, string> = {
  cdot: "*", times: "*", div: "/", pm: "+-", le: "<=", leq: "<=", leqslant: "<=", ge: ">=", geq: ">=", geqslant: ">=",
  ne: "!=", neq: "!=", infty: "infinity", to: "->", rightarrow: "->", implies: "=>", Rightarrow: "=>", prime: "'",
  circ: "°", degree: "°", exponentialE: "e", imaginaryI: "i", differentialD: "d", vert: "|", lvert: "|", rvert: "|", mid: "|",
  lt: "<", gt: ">", ldots: "...", cdots: "...", dots: "...",
  // These only say how it looks.
  left: "", right: "", limits: "", displaystyle: "", quad: "", qquad: "", text: "", mathrm: "", operatorname: "",
  mathbf: "", mathit: "", textbf: "", textit: "", boxed: "", placeholder: "",
};

/** The top or bottom of a fraction, in brackets if it needs them. */
const part = (s: string, simple: RegExp) => (!s || simple.test(tidy(s)) ? s : `(${s})`);

/** LaTeX as it would be typed: \frac{x^{2}}{2x} is x^2/(2x). */
export function typedMath(latex: string): string {
  let i = 0;
  const until = (end: string): string => {
    let out = "";
    while (i < latex.length && latex[i] !== end) out += next();
    i++;
    return out;
  };
  const argument = (): string => {
    while (latex[i] === " ") i++;
    return i < latex.length ? next() : "";
  };
  const next = (): string => {
    const c = latex[i++];
    if (c === "{") return until("}");
    if (c === "}" || c === "&") return "";
    if (c !== "\\") return c;
    const name = /^[a-zA-Z]+/.exec(latex.slice(i, i + 30))?.[0] ?? latex[i] ?? "";
    i += name.length;
    if (/^[dtc]?frac$/.test(name)) return `${part(argument(), /^[^-+*/=]*$/)}/${part(argument(), /^(\d+|[a-z](\^\w)?)$/)}`;
    if (/^[dt]?binom$/.test(name)) return `${argument()}C${argument()}`;
    if (name === "sqrt") {
      if (latex[i] !== "[") return `sqrt${argument()}`;
      i++;
      return `root${until("]")}${argument()}`;
    }
    if (name === "begin" || name === "end") {
      argument();
      return "";
    }
    if (/^[^a-zA-Z]$/.test(name)) return /[%$#_{}|]/.test(name) ? name : "";
    return TYPED[name] ?? name;
  };
  let out = "";
  while (i < latex.length) out += next();
  return tidy(out).replace(/\^°/g, "°");
}

// ---------------------------------------------------------------------------
// Searching
// ---------------------------------------------------------------------------

function mathKeys(latex: string) {
  const strict = typedMath(latex);
  return { strict, key: loosen(strict) };
}

export function entriesOf(page: Page): Entry[] {
  const text = (id: string, source: string): Entry => ({ id, kind: "text", source, key: fold(source) });
  return page.blocks
    .flatMap((b): Entry[] => {
      if (b.kind === "math") return b.lines.map((l) => ({ id: l.id, kind: "math", source: l.latex, ...mathKeys(l.latex) }));
      if (b.kind === "text")
        return [
          text(b.id, plainText(b.text, typedMath)),
          ...pieces(b.text).flatMap((p): Entry[] => (p.math ? [{ id: b.id, kind: "math", source: p.value, ...mathKeys(p.value) }] : [])),
        ];
      if (b.kind === "sketch") return [...b.labels, ...(b.notes ?? [])].map((l) => text(b.id, l.text));
      return [];
    })
    .filter((e) => e.key.trim());
}

/** What the sidebar and the search say about a page. */
export const headingOf = (p: PageMeta): string => fold(`${p.title} ${p.subtitle ?? ""} ${p.course ?? ""}`);

const PER_PAGE = 3;
const IN_ALL = 30;

/** The lines and blocks that match, those with just what was typed in one piece
 *  first. Words from the page's heading can be left to it, so "trig sin(2x)"
 *  finds sin(2x) on pages about trig. */
export function search(query: string, pages: { meta: PageMeta; entries: Entry[] }[]): Hit[] {
  const whole = fold(query.trim().replace(/\s+/g, " "));
  if (whole.length < 2) return [];
  const math = (s: string) => (s.includes("\\") ? typedMath(s) : tidy(s));
  const asTyped = math(query);
  const exact: Hit[] = [];
  const loose: Hit[] = [];
  for (const { meta, entries } of pages) {
    const heading = headingOf(meta);
    const rest = whole.split(" ").filter((w) => !(/\p{L}{3}/u.test(w) && heading.includes(w)));
    const find = (e: Entry): [Hit[], number] | null => {
      if (e.kind === "math") {
        if (asTyped && e.strict!.includes(asTyped)) return [exact, 0];
        return [asTyped, math(rest.join(" "))].map(loosen).some((q) => q && e.key.includes(q)) ? [loose, 0] : null;
      }
      const at = e.key.replace(/\s/g, " ").indexOf(whole);
      if (at >= 0) return [exact, at];
      return rest.length && rest.every((w) => e.key.includes(w)) ? [loose, e.key.indexOf(rest[0])] : null;
    };
    const found = entries.flatMap((e) => {
      const it = find(e);
      return it ? [{ list: it[0], hit: { ...e, page: meta, at: it[1] } }] : [];
    });
    found.sort((a, b) => Number(a.list === loose) - Number(b.list === loose));
    // Math in a text is there on its own too, but both lead to the same place.
    const once = found.filter(({ hit }, i) => found.findIndex((f) => f.hit.id === hit.id) === i);
    for (const { list, hit } of once.slice(0, PER_PAGE)) list.push(hit);
  }
  return [...exact, ...loose].slice(0, IN_ALL);
}

/** Text around where it was found, in three pieces. */
export function excerpt({ source, at }: Hit, length: number): [string, string, string] {
  const from = at > 30 ? source.lastIndexOf(" ", at - 20) + 1 : 0;
  return [(from ? "…" : "") + source.slice(from, at), source.slice(at, at + length), source.slice(at + length, at + length + 120)];
}

const cache = new Map<string, { updatedAt: number; entries: Entry[] }>();

/** What is on every page. The open one is as on screen; the others only have to
 *  be read again if they have changed. */
export async function readPages(metas: PageMeta[], open: Page | null): Promise<{ meta: PageMeta; entries: Entry[] }[]> {
  const stale = metas.filter((m) => m.id !== open?.id && cache.get(m.id)?.updatedAt !== m.updatedAt);
  for (const page of await db.pages.bulkGet(stale.map((m) => m.id)))
    if (page) cache.set(page.id, { updatedAt: page.updatedAt, entries: entriesOf(page) });
  return metas.map((meta) => ({ meta, entries: meta.id === open?.id ? entriesOf(open) : (cache.get(meta.id)?.entries ?? []) }));
}
