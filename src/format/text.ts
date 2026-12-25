/**
 * What is written in a text block. It is plain text, in which
 *
 *   \(x^2\)        is math, as LaTeX
 *   "# ", "## "    start a heading
 *   "- ", "* "     start a point in a list
 *   "1. ", "a) "   start a numbered one, with the number that is written
 *   two spaces     before a point put it further in
 *
 * so it reads the same in a file or pasted somewhere else. These are the rules
 * for that text; the editor (editor/textEditor.ts) shows it.
 */

export type LineKind = "p" | "h1" | "h2" | "ul" | "ol";

export interface TextLine {
  kind: LineKind;
  /** What makes it that kind: "- ", "  2. ", or nothing. */
  prefix: string;
  indent: number;
  /** The number of a numbered point. */
  marker: string;
  body: string;
}

const LIST = /^( {0,8})([-*•]|\d{1,3}[.)]|[a-z]\)) /;

export function parseLine(line: string): TextLine {
  const heading = /^#{1,3} /.exec(line);
  if (heading) return { kind: line[1] === " " ? "h1" : "h2", prefix: heading[0], indent: 0, marker: "", body: line.slice(heading[0].length) };
  const list = LIST.exec(line);
  if (!list) return { kind: "p", prefix: "", indent: 0, marker: "", body: line };
  const [prefix, space, mark] = list;
  const kind = /^[-*•]$/.test(mark) ? "ul" : "ol";
  return { kind, prefix, indent: space.length >> 1, marker: kind === "ol" ? mark : "", body: line.slice(prefix.length) };
}

export const mathToken = (latex: string): string => `\\(${latex}\\)`;
/** How much longer math is in the text than its LaTeX. */
export const TOKEN_EXTRA = 4;

export interface Piece {
  math: boolean;
  /** Text, or LaTeX. */
  value: string;
  /** Where it starts, and how long it is there. */
  at: number;
  length: number;
}

/** Text cut into what is math and what isn't. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let done = 0;
  const words = (to: number) => {
    if (to > done) out.push({ math: false, value: text.slice(done, to), at: done, length: to - done });
  };
  for (const m of text.matchAll(/\\\((.*?)\\\)/g)) {
    words(m.index);
    out.push({ math: true, value: m[1], at: m.index, length: m[0].length });
    done = m.index + m[0].length;
  }
  words(text.length);
  return out;
}

/** The math that starts, ends or lies around a place in the text. */
export const mathAt = (text: string, at: number, side: "starts" | "ends" | "around"): Piece | undefined =>
  pieces(text).find(
    (p) => p.math && (side === "starts" ? p.at === at : side === "ends" ? p.at + p.length === at : p.at < at && at < p.at + p.length),
  );

export interface Edit {
  text: string;
  /** Where the caret goes. */
  at: number;
}

export const replace = (text: string, from: number, to: number, by: string): Edit => ({
  text: text.slice(0, from) + by + text.slice(to),
  at: from + by.length,
});

/** The line a place is in, and where it starts. */
export function lineAt(text: string, at: number): TextLine & { start: number; end: number } {
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const next = text.indexOf("\n", at);
  const end = next < 0 ? text.length : next;
  return { ...parseLine(text.slice(start, end)), start, end };
}

const isList = (l: TextLine) => l.kind === "ul" || l.kind === "ol";

/** 3. after 2., c) after b). */
function nextMarker(marker: string): string {
  const mark = marker.slice(0, -1);
  const next = /\d/.test(mark) ? String(Number(mark) + 1) : mark === "z" ? "z" : String.fromCharCode(mark.charCodeAt(0) + 1);
  return next + marker.slice(-1);
}

/** Enter in a list goes on with it, or ends it in a point with nothing in it.
 *  Null when it isn't in a list. */
export function enterInList(text: string, from: number, to = from): Edit | null {
  const line = lineAt(text, from);
  if (!isList(line)) return null;
  if (!line.body) return stepOut(text, from);
  const at = Math.max(from, line.start + line.prefix.length);
  const space = "  ".repeat(line.indent);
  return replace(text, at, Math.max(to, at), `\n${space}${line.marker ? nextMarker(line.marker) : line.prefix.trim()} `);
}

/** Backspace at the start of a point or heading: further out, and then an
 *  ordinary line. Null when there is nothing to undo there. */
export function stepOut(text: string, at: number): Edit | null {
  const line = lineAt(text, at);
  if (!line.prefix || at > line.start + line.prefix.length) return null;
  const by = line.indent ? line.prefix.slice(2) : "";
  return replace(text, line.start, line.start + line.prefix.length, by);
}

const MOST_INDENT = 3;

/** Tab and Shift+Tab in a list. Null when it isn't in one. */
export function indent(text: string, at: number, dir: 1 | -1): Edit | null {
  const line = lineAt(text, at);
  if (!isList(line)) return null;
  if (dir === 1 ? line.indent >= MOST_INDENT : !line.indent) return { text, at };
  const out = dir === 1 ? replace(text, line.start, line.start, "  ") : replace(text, line.start, line.start + 2, "");
  return { text: out.text, at: Math.max(line.start, at + 2 * dir) };
}

const PREFIX: Record<Exclude<LineKind, "p">, string> = { h1: "# ", h2: "## ", ul: "- ", ol: "1. " };

/** Makes the line this kind, or an ordinary one if it is that already. */
export function toggleKind(text: string, at: number, kind: Exclude<LineKind, "p">): Edit {
  const line = lineAt(text, at);
  let prefix = line.kind === kind ? "" : PREFIX[kind];
  if (prefix && kind === "ol" && line.start) {
    const above = lineAt(text, line.start - 1);
    if (above.kind === "ol") prefix = `${nextMarker(above.marker)} `;
  }
  const inBody = Math.max(0, at - line.start - line.prefix.length);
  return { text: replace(text, line.start, line.start + line.prefix.length, prefix).text, at: line.start + prefix.length + inBody };
}

/** Whether what is between two dollar signs is meant as math. In "$5 and $10"
 *  and "$20/h or $30" it isn't. */
const isMath = (s: string) => /^\S(.*\S)?$/.test(s) && !/[-+*/=(,]$/.test(s) && (s.includes("\\") || !/\p{L}{3,}\s+\p{L}{2,}/u.test(s));

/** $x^2$ becomes math when the second dollar sign is typed. `at` is right
 *  after it. */
export function closeDollars(text: string, at: number, toLatex: (typed: string) => string): Edit | null {
  if (text[at - 1] !== "$") return null;
  const { start } = lineAt(text, at);
  const open = text.lastIndexOf("$", at - 2);
  if (open < start || pieces(text).some((p) => p.math && p.at < at && open < p.at + p.length)) return null;
  const typed = text.slice(open + 1, at - 1);
  return isMath(typed) ? replace(text, open, at, mathToken(toLatex(typed))) : null;
}

/** The same for all of a text that is pasted. */
export const dollarsToMath = (text: string, toLatex: (typed: string) => string): string =>
  text.replace(/\$\$?([^$\n]+?)\$\$?(?!\d)/g, (whole, typed: string) => (isMath(typed) ? mathToken(toLatex(typed)) : whole));

/** The text without what only says how it looks, its math as `typed` writes it. */
export const plainText = (text: string, typed: (latex: string) => string): string =>
  text
    .split("\n")
    .map((line) => {
      const { marker, body } = parseLine(line);
      return (marker && `${marker} `) + pieces(body).map((p) => (p.math ? typed(p.value) : p.value)).join("");
    })
    .join("\n");
