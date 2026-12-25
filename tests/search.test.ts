import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { migrate } from "../src/format/migrate";
import type { Block, Page } from "../src/format/schema";
import { entriesOf, excerpt, readPages, search, typedMath } from "../src/search";
import { db } from "../src/store/db";

let ids = 0;
const math = (...lines: string[]): Block => ({ id: `b${++ids}`, kind: "math", lines: lines.map((latex) => ({ id: `l${++ids}`, latex })) });
const text = (t: string): Block => ({ id: `b${++ids}`, kind: "text", text: t });
const make = (title: string, blocks: Block[], more: Partial<Page> = {}): Page => ({ id: `p${++ids}`, title, createdAt: 0, updatedAt: ++ids, blocks, ...more });
const find = (query: string, ...pages: Page[]) => search(query, pages.map((p) => ({ meta: p, entries: entriesOf(p) })));
const sources = (query: string, ...pages: Page[]) => find(query, ...pages).map((h) => h.source);

describe("typedMath", () => {
  it.each([
    ["\\frac{x^{2}}{2}", "x^2/2"],
    ["\\frac12", "1/2"],
    ["\\frac{x+1}{2x}", "(x+1)/(2x)"],
    ["\\dfrac{\\sqrt{3}}{2}+\\sqrt[3]{x}", "sqrt3/2+root3x"],
    ["\\sin\\left(2x\\right)\\cdot\\pi", "sin(2x)*pi"],
    ["x\\le5,\\ y\\ne2", "x<=5,y!=2"],
    ["30^{\\circ}", "30°"],
    ["x=2\\text{ or }x=3", "x=2orx=3"],
    ["\\begin{cases}x=1\\\\ y=2\\end{cases}", "x=1y=2"],
    ["\\frac{", "/"],
    ["\\", ""],
  ])("%s", (latex, typed) => expect(typedMath(latex)).toBe(typed));
});

describe("search", () => {
  it("finds math by typing it, spaces and brackets or not", () => {
    const page = make("A", [math("x^{2}+4x=0", "\\frac{1}{2}\\sin\\left(2x\\right)", "y=3")]);
    for (const q of ["x^2+4x", "x^2 + 4x", "x²+4x", "x**2+4x", "x^{2}+4x"]) expect(sources(q, page)).toEqual(["x^{2}+4x=0"]);
    for (const q of ["1/2", "sin(2x)", "sin 2x", "\\frac{1}{2}"]) expect(sources(q, page)).toEqual(["\\frac{1}{2}\\sin\\left(2x\\right)"]);
    expect(sources("x+4", page)).toEqual([]);
  });

  it("puts a half before other things over two", () => {
    const page = make("A", [math("\\frac{x+1}{2x}", "\\frac{1}{2}")]);
    expect(sources("1/2", page)).toEqual(["\\frac{1}{2}", "\\frac{x+1}{2x}"]);
    expect(sources("(x+1)/(2x)", page)).toEqual(["\\frac{x+1}{2x}"]);
    expect(sources("x+1/2x", page)).toEqual(["\\frac{x+1}{2x}"]);
  });

  it("finds text whatever the capitals, accents or order of the words", () => {
    const page = make("A", [text("The Vertex of a parabola"), text("Théorème de Pythagore")]);
    expect(sources("vertex", page)).toEqual(["The Vertex of a parabola"]);
    expect(sources("parabola vertex", page)).toEqual(["The Vertex of a parabola"]);
    expect(sources("theoreme", page)).toEqual(["Théorème de Pythagore"]);
    expect(sources("circle", page)).toEqual([]);
  });

  it("lets words from the title or course say which page", () => {
    const trig = make("Trig identities", [math("\\sin2x")]);
    const other = make("Sketching", [math("\\sin2x")], { course: "Physics 11" });
    expect(find("trig sin(2x)", trig, other).map((h) => h.page.id)).toEqual([trig.id]);
    expect(find("physics sin(2x)", trig, other).map((h) => h.page.id)).toEqual([other.id]);
  });

  it("puts the whole query in one piece first, and at most three from a page", () => {
    const a = make("A", [text("square the root"), text("root"), text("the square root")]);
    expect(sources("square root", a)).toEqual(["the square root", "square the root"]);
    expect(find("xx", make("B", [math("xx", "xx1", "xx2", "xx3")]))).toHaveLength(3);
  });

  it("finds math inside a text, once for each text", () => {
    const page = make("A", [text("# Widths\nLet \\(x\\) be the width, so \\(2x+4=10\\).")]);
    expect(sources("so 2x+4", page)).toEqual(["Widths\nLet x be the width, so 2x+4=10."]);
    expect(sources("2x + 4", page)).toEqual(["2x+4=10"]);
    expect(find("2x+4", page)).toHaveLength(1);
  });

  it("finds what is written on graphs, and leads to the graph", () => {
    const sketch: Block = { id: "g", kind: "sketch", strokes: [], labels: [{ id: "l", x: 0, y: 0, text: "Hole at (2, 4)" }], notes: [] };
    expect(find("hole", make("A", [sketch]))[0]).toMatchObject({ id: "g", at: 0 });
  });

  it("waits for a second character", () => {
    expect(sources("x", make("A", [math("x")]))).toEqual([]);
    expect(sources("  ", make("A", [text("a  b")]))).toEqual([]);
  });

  it("shows the words around what it found", () => {
    const long = `${"word ".repeat(20)}the vertex is here`;
    const [hit] = find("vertex", make("A", [text(long)]));
    expect(excerpt(hit, 6)).toEqual([expect.stringMatching(/^…word .*the $/), "vertex", " is here"]);
  });

  it("reads real pages, the open one as on screen, and notices changes", async () => {
    const [page] = migrate(JSON.parse(readFileSync(resolve(__dirname, "fixtures/v1-trig-identities.json"), "utf8")));
    const open = make("Open", [text("stored")]);
    await db.pages.bulkPut([page, open]);
    const onScreen = { ...open, blocks: [text("typed just now")] };
    let read = await readPages([page, open], onScreen);
    expect(read[0].entries.length).toBeGreaterThan(200);
    expect(search("typed just", read)).toHaveLength(1);
    expect(search("stored", read)).toHaveLength(0);

    const changed = { ...page, updatedAt: page.updatedAt + 1, blocks: [text("new words")] };
    await db.pages.put(changed);
    read = await readPages([changed, open], onScreen);
    expect(search("new words", read)).toHaveLength(1);
  });
});
