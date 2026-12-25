import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../src/format/migrate";
import type { Block, SketchBlock } from "../src/format/schema";
import { asked, questionLines } from "../src/math/steps";
import { coverAgain, isPractising, leftOf, practiceCopy, showAll, showNext, startPractice, usePractice } from "../src/practice";
import { coverOf, practiceTitle, questionsOnly } from "../src/questions";
import { db } from "../src/store/db";
import * as nb from "../src/store/notebook";

const R = String.raw;
const math = (id: string, ...latex: string[]): Block => ({ id, kind: "math", lines: latex.map((l, i) => ({ id: `${id}${i}`, latex: l })) });
const text = (id: string, t: string): Block => ({ id, kind: "text", text: t });
const divider: Block = { id: "d", kind: "divider" };
const table: Block = { id: "table", kind: "division", method: "synthetic", variable: "x", dividend: ["1", "0", "-4"], divisor: ["1", "-2"], cells: { s0: "1" } };
const graph: SketchBlock = { id: "graph", kind: "sketch", strokes: [{ style: "solid", points: [0, 0, 9, 9] }], labels: [{ id: "l", x: 1, y: 1, text: "A" }], xStep: "pi/6", square: 40 };
/** The copy as text: lines joined with "|". */
const copied = (blocks: Block[]) => questionsOnly(blocks).map((b) => (b.kind === "math" ? b.lines.map((l) => l.latex).join("|") : b.kind === "text" ? b.text : b.kind));

describe("which lines are questions", () => {
  it.each<[string, string[], number[]]>([
    ["one piece of working", ["2x+4=10", "2x=6", "x=3"], [0]],
    ["an empty line between two", ["2x=6", "x=3", "", "3x=9", "x=3"], [0, 3]],
    ["empty lines at the start", ["", "", "2x=6"], [2]],
    ["two answers", ["x^2=4", "x=2", "x=-2"], [0]],
    ["another equation after an answer", ["2x=4", "x=2", "3x=9", "x=3"], [0, 2]],
    ["another letter after an answer", ["2x=4", "x=2", "3y=9", "y=3"], [0, 2]],
    ["an equation that uses the answer", ["m=2", "y-3=2(x-2)"], [0]],
    ["a system", ["y=2x+1", "3x+y=11", "5x+1=11", "x=2", "y=2(2)+1"], [0]],
    ["sums under each other", ["2+3=5", "4+4=8", "7+9=16"], [0, 1, 2]],
    ["sums that use the last one", [R`180\degree-52\degree=128\degree`, R`\frac{128}{2}=64`], [0]],
    ["simplifying", ["2x+3x", "=5x", "4y+y", "=5y"], [0, 2]],
    ["a proof", [R`\sin x\tan x=\sec x-\cos x`, R`\sin x\left(\frac{\sin x}{\cos x}\right)=\frac{1}{\cos x}-\cos x`, "LS=RS,QED"], [0]],
  ])("%s", (_, lines, starts) => expect(questionLines(lines)).toEqual(starts));

  it("finds one in each piece of all the correct work there is", () => {
    // Every line of that file is one piece, with " | " between its lines.
    const blocks = readFileSync("tests/fixtures/right-steps.txt", "utf8").trim().split(/\r?\n/).map((b) => b.split(" | "));
    expect(blocks.length).toBeGreaterThan(50);
    expect(blocks.filter((b) => questionLines(b).length > 1).map((b) => b.join(" | "))).toEqual([
      "x-4=0 | x=4 | x+1=0 | x=-1", // could just as well be two
    ]);
  });

  it("takes the answer off a sum, and leaves equations alone", () => {
    expect(asked(R`180\degree-52\degree=128\degree`)).toBe(R`180\degree-52\degree`);
    expect(asked("2+3=4+1=5")).toBe("2+3");
    for (const l of ["2x+4=10", "x=3", "=5", "2+3", "5=2x+1", ""]) expect(asked(l), l).toBeNull();
  });
});

describe("a copy with only the questions", () => {
  it("has each question with an empty line under it", () => {
    expect(copied([text("t", "Solve."), math("m", "2x=6", "x=3", "", "3+4=7"), divider])).toEqual(["Solve.", "2x=6|", "3+4|", "divider"]);
  });

  it("keeps the page breaks, once", () => {
    const out = questionsOnly([{ ...math("m", "2x=6", "", "3x=6"), newPage: true }]);
    expect(out.map((b) => b.newPage)).toEqual([true, undefined]);
  });

  it("empties graphs and leaves out tables, unless they are the question", () => {
    const [sketch] = questionsOnly([graph]);
    expect(sketch).toMatchObject({ kind: "sketch", strokes: [], labels: [], xStep: "pi/6", square: 40 });
    expect(copied([math("m", R`\frac{x^2-4}{x-2}`), table, math("n", "x+2")])).toEqual([R`\frac{x^2-4}{x-2}|`]);
    expect(questionsOnly([table])[0]).toMatchObject({ kind: "division", cells: {} });
  });

  it("keeps what may be another question", () => {
    expect(copied([math("m", "x^2-4"), table, math("n", "3x=12")])).toEqual(["x^2-4|", "3x=12|"]);
    expect(copied([math("m", "x^2-4"), graph, math("n", "3x=12")])).toEqual(["x^2-4|", "sketch", "3x=12|"]);
  });

  it("shares no ids with the page, and leaves it as it was", () => {
    const blocks = [text("t", "a"), math("m", "x"), table, graph, divider];
    const before = structuredClone(blocks);
    const ids = (bs: Block[]) => bs.flatMap((b) => [b.id, ...(b.kind === "math" ? b.lines.map((l) => l.id) : [])]);
    const all = ids(questionsOnly(blocks));
    expect(new Set([...all, ...ids(blocks)]).size).toBe(all.length + ids(blocks).length);
    expect(blocks).toEqual(before);
  });

  it("has every proof of a real page, once", () => {
    const [page] = migrate(JSON.parse(readFileSync("tests/fixtures/v1-trig-identities.json", "utf8")));
    const firsts = page.blocks.flatMap((b) => (b.kind === "math" && b.lines[0].latex ? [b.lines[0].latex] : []));
    const lines = questionsOnly(page.blocks).flatMap((b) => (b.kind === "math" ? [b.lines[0].latex] : []));
    for (const l of firsts) expect(lines).toContain(l);
    expect(lines.length).toBeLessThan(firsts.length * 1.15);
  });

  it("gets a name of its own", () => {
    expect(practiceTitle("Ch. 4", [])).toBe("Ch. 4 (practice)");
    expect(practiceTitle("Ch. 4 (practice)", ["Ch. 4", "Ch. 4 (practice)"])).toBe("Ch. 4 (practice 2)");
    expect(practiceTitle("", [])).toBe("Untitled (practice)");
  });
});

describe("covering the work", () => {
  it("covers everything but the questions", () => {
    const { questions, asked: starts } = coverOf([text("t", "Solve."), math("m", "2x=6", "x=3", "", "3+4=7"), graph, text("u", "So it is 7."), divider, text("v", "2) Next"), math("n", "5x=5")]);
    expect(questions).toEqual([["m1"], ["m3", "graph", "u"]]);
    expect([...starts]).toEqual([["m3", "3+4"]]);
  });

  it("covers what goes on under a table, and headings never", () => {
    expect(coverOf([math("m", "x^2-4"), table, math("n", "3x=12", "x=4")]).questions).toEqual([["table", "n0", "n1"]]);
    expect(coverOf([math("m", "x=1"), text("t", "# Part 2")]).questions).toEqual([]);
    expect(coverOf([table, { ...graph, strokes: [], labels: [] }]).questions).toEqual([]);
  });
});

describe("on the open page", () => {
  const page = () => nb.useNotebook.getState().page!;
  const shown = () => [...usePractice.getState().shown];
  beforeEach(async () => {
    nb.__resetForTests();
    await db.pages.clear();
    await nb.init();
    await nb.addPage({ title: "Ch. 4", course: "Math", header: { name: "Ada", course: "Math", date: "May 1" }, blocks: [math("a", "2x=6", "x=3"), math("b", "3x+3=6", "3x=3", "x=1")] }, null);
  });

  it("shows a step at a time, from where you are", () => {
    startPractice();
    expect(leftOf(usePractice.getState())).toBe(3);
    showNext("b2"); // the last line of it: the first covered one is shown
    expect(shown()).toEqual(["b1"]);
    showNext();
    showNext();
    expect(shown()).toEqual(["b1", "b2", "a1"]);
    showNext();
    coverAgain();
    expect(shown()).toEqual([]);
    showAll();
    expect(leftOf(usePractice.getState())).toBe(0);
  });

  it("stops when the page changes, but not when it is saved", async () => {
    nb.setTitle("Ch. 5");
    startPractice();
    await nb.flush();
    expect(isPractising()).toBe(true);
    nb.addLineAfter("a", "a1");
    expect(isPractising()).toBe(false);
    startPractice();
    await nb.createPage();
    expect(isPractising()).toBe(false);
  });

  it("opens a saved copy beside the page", async () => {
    const before = page();
    await practiceCopy();
    expect(page()).toMatchObject({ title: "Ch. 4 (practice)", course: "Math", header: { name: "Ada" } });
    expect(page().header!.date).not.toBe("May 1");
    expect((await db.pages.get(page().id))?.blocks).toEqual(page().blocks);
    expect((await db.pages.get(before.id))?.blocks).toEqual(before.blocks);
  });
});
