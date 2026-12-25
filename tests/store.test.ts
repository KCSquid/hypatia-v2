import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { MathBlock } from "../src/format/schema";
import { db } from "../src/store/db";
import * as nb from "../src/store/notebook";
import * as ops from "../src/store/ops";

const state = () => nb.useNotebook.getState();
const page = () => state().page!;
const latexOf = () =>
  page().blocks.map((b) => (b.kind === "math" ? b.lines.map((l) => l.latex) : b.kind));

beforeEach(async () => {
  nb.__resetForTests();
  await db.pages.clear();
  await nb.init();
});

describe("notebook store", () => {
  it("creates a blank page on first run", () => {
    expect(state().pages).toHaveLength(1);
    expect(page().blocks).toHaveLength(1);
  });

  it("edits in two places in the same tick don't revert each other", () => {
    const first = page().blocks[0] as MathBlock;
    nb.addLineAfter(first.id, first.lines[0].id);
    const [a, b] = (page().blocks[0] as MathBlock).lines;
    // Interleave fast edits on two lines and the title without awaiting.
    nb.setLineLatex(first.id, a.id, "x");
    nb.setLineLatex(first.id, b.id, "y");
    nb.setTitle("T");
    nb.setLineLatex(first.id, a.id, "x+1");
    nb.setLineLatex(first.id, b.id, "y+1");
    expect(latexOf()).toEqual([["x+1", "y+1"]]);
    expect(page().title).toBe("T");
  });

  it("title and blocks share one record and one writer", async () => {
    const first = page().blocks[0] as MathBlock;
    nb.setTitle("Proofs");
    nb.setLineLatex(first.id, first.lines[0].id, "\\sin x");
    await nb.flush();
    const stored = await db.pages.get(page().id);
    expect(stored?.title).toBe("Proofs");
    expect((stored?.blocks[0] as MathBlock).lines[0].latex).toBe("\\sin x");
    expect(state().saveStatus).toBe("saved");
  });

  it("saves a subtitle, lists it with the page, and drops it when emptied", async () => {
    nb.setSubtitle("4.2 #6");
    await nb.flush();
    expect((await db.pages.get(page().id))?.subtitle).toBe("4.2 #6");
    expect(state().pages[0].subtitle).toBe("4.2 #6");
    nb.setSubtitle("");
    await nb.flush();
    expect((await db.pages.get(page().id))?.subtitle).toBeUndefined();
  });

  it("exports and imports a subtitle", async () => {
    nb.setTitle("Cubics");
    nb.setSubtitle("4.2 #6");
    const { json } = (await nb.exportCurrentJson())!;
    await nb.importJson(JSON.parse(json));
    expect(state().pages).toHaveLength(2);
    expect(page()).toMatchObject({ title: "Cubics", subtitle: "4.2 #6" });
  });

  it("debounces saves and flush writes the latest state", async () => {
    const first = page().blocks[0] as MathBlock;
    nb.setLineLatex(first.id, first.lines[0].id, "a");
    expect(state().saveStatus).toBe("unsaved");
    expect(nb.hasUnsavedChanges()).toBe(true);
    nb.setLineLatex(first.id, first.lines[0].id, "ab");
    await nb.flush();
    const stored = await db.pages.get(page().id);
    expect((stored?.blocks[0] as MathBlock).lines[0].latex).toBe("ab");
    expect(nb.hasUnsavedChanges()).toBe(false);
  });

  it("flushes the open page before switching pages", async () => {
    const firstId = page().id;
    const block = page().blocks[0] as MathBlock;
    nb.setLineLatex(block.id, block.lines[0].id, "kept");
    await nb.createPage();
    expect(page().id).not.toBe(firstId);
    await nb.openPage(firstId);
    expect(latexOf()).toEqual([["kept"]]);
  });

  it("undo/redo restores structure and bumps the editor epoch", () => {
    const epoch = state().epoch;
    const block = page().blocks[0] as MathBlock;
    nb.addBlockAfter(block.id, "divider", null);
    expect(latexOf()).toEqual([[""], "divider", [""]]);
    expect(nb.undo()).toBe(true);
    expect(latexOf()).toEqual([[""]]);
    expect(state().epoch).toBe(epoch + 1);
    expect(nb.redo()).toBe(true);
    expect(latexOf()).toEqual([[""], "divider", [""]]);
  });

  it("typing is not page-undoable (the field owns it)", () => {
    const block = page().blocks[0] as MathBlock;
    nb.setLineLatex(block.id, block.lines[0].id, "x");
    expect(state().lastEdit).toBe("text");
    expect(nb.canUndo()).toBe(false);
  });

  it("puts a division table under its line, saves cells, and undoes cleanly", async () => {
    const block = page().blocks[0] as MathBlock;
    const first = block.lines[0].id;
    nb.addLineAfter(block.id, first, "later work");
    nb.addDivisionAfterLine(block.id, first, "synthetic", { variable: "x", dividend: ["1", "0", "-4"], divisor: ["1", "-2"] });
    expect(latexOf()).toEqual([[""], "division", ["later work"]]);
    const table = page().blocks[1].id;
    nb.setCell(table, "s0", "1");
    nb.setCell(table, "p1", "2");
    nb.setCell(table, "p1", "");
    const out = await nb.exportCurrentJson();
    const { migrate } = await import("../src/format/migrate");
    expect(migrate(JSON.parse(out!.json))).toEqual([page()]);
    expect(page().blocks[1]).toMatchObject({ cells: { s0: "1" } });
    expect((await db.pages.get(page().id))?.blocks).toEqual(page().blocks);
    nb.undo();
    expect(latexOf()).toEqual([["", "later work"]]);
  });

  it("puts a sketch under its line and round-trips the drawing", async () => {
    const block = page().blocks[0] as MathBlock;
    nb.addSketch({ kind: "line", blockId: block.id, lineId: block.lines[0].id });
    expect(latexOf()).toEqual([[""], "sketch"]);
    const drawing = {
      strokes: [{ style: "dashed" as const, color: "red" as const, points: [1, 2, 3, 4] }],
      labels: [{ id: "l", x: 5, y: 6, color: "ink" as const, text: "x = 2" }],
      notes: [{ id: "n", x: 1, y: 2, w: 130, h: 110, scale: 1, color: "yellow" as const, text: "check end\nbehaviour" }],
      xStep: "pi/6",
      yStep: "2",
    };
    nb.setSketch(page().blocks[1].id, drawing);
    expect(state().lastEdit).toBe("text");
    const out = await nb.exportCurrentJson();
    const { migrate } = await import("../src/format/migrate");
    expect(migrate(JSON.parse(out!.json))).toEqual([page()]);
    expect(page().blocks[1]).toMatchObject(drawing);
    nb.addSketch(null);
    expect(latexOf()).toEqual([[""], "sketch", "sketch"]);
  });

  it("deleting a page can be undone from the toast", async () => {
    nb.setTitle("Doomed");
    const id = page().id;
    await nb.deletePage(id);
    expect(state().pages.find((p) => p.id === id)).toBeUndefined();
    expect(await db.pages.get(id)).toBeUndefined();
    const { useUI } = await import("../src/store/ui");
    const t = useUI.getState().toasts.at(-1)!;
    t.action!.run();
    await new Promise((r) => setTimeout(r, 10));
    expect((await db.pages.get(id))?.title).toBe("Doomed");
  });

  it("imports the real v1 fixture and exports it losslessly", async () => {
    const raw = JSON.parse(
      readFileSync(resolve(__dirname, "fixtures/v1-trig-identities.json"), "utf8"),
    );
    expect(await nb.importJson(raw, "trig.json")).toBe(1);
    expect(page().title).toBe("Lots of Trigonometric Identities");
    const lines = page().blocks.flatMap((b) => (b.kind === "math" ? b.lines : []));
    expect(lines).toHaveLength(210);
    const out = await nb.exportCurrentJson();
    const { migrate } = await import("../src/format/migrate");
    expect(migrate(JSON.parse(out!.json))).toEqual([page()]);
    // Importing the same file again creates a copy with new ids.
    expect(await nb.importJson(JSON.parse(out!.json))).toBe(1);
    expect(state().pages.filter((p) => p.title === "Lots of Trigonometric Identities")).toHaveLength(2);
  });

  it("reports invalid imports instead of throwing", async () => {
    expect(await nb.importJson({ nope: true }, "bad.json")).toBe(0);
    const { useUI } = await import("../src/store/ui");
    expect(useUI.getState().toasts.at(-1)?.kind).toBe("error");
  });
});

describe("ops", () => {
  const blocks = () => {
    const a = ops.newMathBlock("a1");
    a.lines.push({ id: "a2", latex: "a2" });
    const t = { id: "t", kind: "text" as const, text: "hi" };
    const b = ops.newMathBlock("b1");
    return [a, t, b];
  };

  it("moves a line within its block", () => {
    const bs = blocks();
    const { blocks: out } = ops.moveLine(bs, bs[0].id, "a2", -1);
    expect((out[0] as MathBlock).lines.map((l) => l.latex)).toEqual(["a2", "a1"]);
  });

  it("moves a line across a text block into a new block, removing an emptied block", () => {
    const bs = blocks();
    const b1 = (bs[2] as MathBlock).lines[0].id;
    const { blocks: out } = ops.moveLine(bs, bs[2].id, b1, -1);
    // b's only line hops over the text block into a new block before it.
    expect(out.map((b) => b.kind)).toEqual(["math", "math", "text"]);
    expect((out[1] as MathBlock).lines.map((l) => l.latex)).toEqual(["b1"]);
  });

  it("moves a line into the neighbouring math block", () => {
    const a = ops.newMathBlock("a");
    const b = ops.newMathBlock("b");
    const { blocks: out } = ops.moveLine([a, b], b.id, b.lines[0].id, -1);
    expect(out).toHaveLength(1);
    expect((out[0] as MathBlock).lines.map((l) => l.latex)).toEqual(["a", "b"]);
  });

  it("deleting the last line removes the block", () => {
    const a = ops.newMathBlock("a");
    expect(ops.deleteLine([a], a.id, a.lines[0].id)).toEqual([]);
  });

  it("navigation order covers lines, text and dividers", () => {
    const bs = blocks();
    expect(ops.targets(bs).map(ops.targetId)).toEqual([
      (bs[0] as MathBlock).lines[0].id,
      "a2",
      "t",
      (bs[2] as MathBlock).lines[0].id,
    ]);
  });
});
