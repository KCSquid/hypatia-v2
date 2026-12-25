import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MathBlock, SketchDrawing } from "../src/format/schema";
import { db } from "../src/store/db";
import * as nb from "../src/store/notebook";

const state = () => nb.useNotebook.getState();
const page = () => state().page!;
const latexOf = () => page().blocks.map((b) => (b.kind === "math" ? b.lines.map((l) => l.latex) : b.kind === "text" ? b.text : b.kind));
const block = () => page().blocks[0] as MathBlock;
const type = (latex: string, line = 0) => nb.setLineLatex(block().id, block().lines[line].id, latex);

let now = 1_000_000;
const wait = (ms: number) => (now += ms);

beforeEach(async () => {
  nb.__resetForTests();
  await db.pages.clear();
  await nb.init();
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => vi.restoreAllMocks());

describe("one history", () => {
  it("takes back the last thing done, whatever it was, in order", () => {
    type("x");
    wait(1000);
    nb.addLineAfter(block().id, block().lines[0].id);
    type("y", 1);
    nb.setTitle("T");
    nb.addBlockAfter(block().id, "text", null);
    const text = page().blocks[1].id;
    nb.setText(text, "hi");

    const seen = [];
    while (nb.undo()) seen.push([page().title, ...latexOf()]);
    expect(seen).toEqual([
      ["T", ["x", "y"], ""],
      ["T", ["x", "y"]],
      ["", ["x", "y"]],
      ["", ["x", ""]],
      ["", ["x"]],
      ["", [""]],
    ]);
    while (nb.redo());
    expect([page().title, ...latexOf()]).toEqual(["T", ["x", "y"], "hi"]);
  });

  it("makes one step of typing without a pause, and a new one after it", () => {
    for (const latex of ["a", "ab", "abc"]) {
      type(latex);
      wait(100);
    }
    wait(1000);
    type("abcd");
    nb.undo();
    expect(latexOf()).toEqual([["abc"]]);
    nb.undo();
    expect(latexOf()).toEqual([[""]]);
    expect(nb.canUndo()).toBe(false);
  });

  it("starts a step when you go from writing to deleting", () => {
    type("ab");
    type("abc");
    type("ab");
    nb.undo();
    expect(latexOf()).toEqual([["abc"]]);
  });

  it("doesn't let one long burst of typing be a single step", () => {
    let latex = "";
    for (let i = 0; i < 100; i++) {
      type((latex += "a"));
      wait(100);
    }
    nb.undo();
    expect(block().lines[0].latex.length).toBeGreaterThan(50);
  });

  it("forgets what was undone once something else is typed", () => {
    type("a");
    nb.undo();
    expect(state().redo).toHaveLength(1);
    type("b");
    expect(nb.redo()).toBe(false);
    expect(latexOf()).toEqual([["b"]]);
  });

  it("pastes several lines as one step", () => {
    type("ab");
    nb.pasteLines(block().id, block().lines[0].id, "a1b", ["2", "3"], 1);
    expect(latexOf()).toEqual([["a1b", "2", "3"]]);
    nb.undo();
    expect(latexOf()).toEqual([["ab"]]);
  });

  it("copies a line down as one step", () => {
    type("x+1=3");
    nb.copyLineDown(block().id, block().lines[0].id);
    expect(latexOf()).toEqual([["x+1=3", "x+1=3"]]);
    expect(block().lines[1].id).not.toBe(block().lines[0].id);
    type("x=3", 1);
    expect(latexOf()).toEqual([["x+1=3", "x=3"]]);
    nb.undo();
    nb.undo();
    expect(latexOf()).toEqual([["x+1=3"]]);
  });

  it("puts the copy right under the line, not at the end of the block", () => {
    type("a");
    nb.addLineAfter(block().id, block().lines[0].id, "b");
    nb.copyLineDown(block().id, block().lines[0].id);
    expect(latexOf()).toEqual([["a", "a", "b"]]);
  });

  it("fills an empty line with the nearest math above it, whatever is between", () => {
    type("a");
    nb.addLineAfter(block().id, block().lines[0].id);
    nb.addBlockAfter(block().id, "text", null);
    nb.addBlockAfter(page().blocks[1].id, "math", null);
    const last = page().blocks[2] as MathBlock;
    nb.copyLineDown(last.id, last.lines[0].id);
    expect(latexOf()).toEqual([["a", ""], "", ["a"]]);
    nb.undo();
    expect(latexOf()).toEqual([["a", ""], "", [""]]);
  });

  it("copies nothing when there is no math above an empty line", () => {
    nb.addLineAfter(block().id, block().lines[0].id, "below");
    const steps = state().undo.length;
    nb.copyLineDown(block().id, block().lines[0].id);
    expect(latexOf()).toEqual([["", "below"]]);
    expect(state().undo).toHaveLength(steps);
  });

  it("has a step for each change to a drawing, but none for looking around", () => {
    nb.addSketch(null);
    const id = page().blocks[1].id;
    const drawing = (n: number): SketchDrawing => ({
      strokes: Array.from({ length: n }, () => ({ style: "solid" as const, color: "red" as const, points: [1, 2, 3, 4] })),
      labels: [],
      notes: [],
      xStep: "1",
      yStep: "1",
    });
    nb.setSketch(id, drawing(1));
    nb.setSketch(id, drawing(2));
    const steps = state().undo.length;
    nb.setSketchView(id, { x: 1, y: 2, zoom: 3 });
    expect(state().undo).toHaveLength(steps);
    nb.undo();
    expect(page().blocks[1]).toMatchObject({ strokes: drawing(1).strokes, view: { x: 1, y: 2, zoom: 3 } });
  });

  it("starts over with every page", async () => {
    type("x");
    await nb.createPage();
    expect(nb.canUndo()).toBe(false);
  });
});
