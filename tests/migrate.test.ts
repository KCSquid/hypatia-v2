import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MigrationError, exportAll, exportPage, migrate, withFreshIds } from "../src/format/migrate";
import type { Page } from "../src/format/schema";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(resolve(__dirname, "fixtures", name), "utf8"));

type V1 = { title: string; createdAt: number; blocks: { type: string; lines?: { latex: string }[] }[] };

const allLatex = (page: Page) =>
  page.blocks.flatMap((b) => (b.kind === "math" ? b.lines.map((l) => l.latex) : []));

const sorted = (xs: string[]) => [...xs].sort();

describe("migrate: v1 real fixture", () => {
  const raw = fixture("v1-trig-identities.json") as V1;
  const [page] = migrate(raw);

  it("produces one page with the right title and createdAt", () => {
    expect(migrate(raw)).toHaveLength(1);
    expect(page.title).toBe("Lots of Trigonometric Identities");
    expect(page.createdAt).toBe(raw.createdAt);
  });

  it("maps 34 blocks to 31 math, 3 dividers, 0 text", () => {
    expect(page.blocks).toHaveLength(34);
    const count = (k: string) => page.blocks.filter((b) => b.kind === k).length;
    expect(count("math")).toBe(31);
    expect(count("divider")).toBe(3);
    expect(count("text")).toBe(0);
  });

  it("keeps all 210 lines byte-for-byte (same multiset)", () => {
    const before = raw.blocks.flatMap((b) => (b.lines ?? []).map((l) => l.latex));
    const after = allLatex(page);
    expect(after).toHaveLength(210);
    expect(sorted(after)).toEqual(sorted(before));
    // and in the same order
    expect(after).toEqual(before);
  });

  it("drops the stray latex field and uses UUIDs", () => {
    const uuid = /^[0-9a-f-]{36}$/;
    expect(page.id).toMatch(uuid);
    for (const b of page.blocks) {
      expect(b.id).toMatch(uuid);
      expect(b).not.toHaveProperty("latex");
      expect(b).not.toHaveProperty("type");
      if (b.kind === "math") for (const l of b.lines) expect(l.id).toMatch(uuid);
    }
  });

  it("round-trips v2 → export → import losslessly", () => {
    const text = JSON.stringify(exportPage(page));
    const [again] = migrate(JSON.parse(text));
    expect(again).toEqual(page);
  });

  it("round-trips an Export all backup", () => {
    const other = withFreshIds(page);
    const backup = JSON.parse(JSON.stringify(exportAll([page, other])));
    expect(migrate(backup)).toEqual([page, other]);
  });
});

describe("migrate: v2 files", () => {
  it("reads them unchanged", () => {
    const page = { id: "p", title: "T", createdAt: 1, updatedAt: 2, blocks: [{ id: "b", kind: "text", text: "hi" }] };
    expect(migrate({ format: "hypatia", version: 2, page })).toEqual([page]);
    expect(migrate({ format: "hypatia", version: 3, page })).toEqual([page]);
    expect(migrate({ format: "hypatia", version: 2, pages: [page] })).toEqual([page]);
  });
});

describe("migrate: legacy and older shapes", () => {
  it("wraps a legacy math block's latex as a single line", () => {
    const [page] = migrate(fixture("v1-legacy-latex.json"));
    expect(page.title).toBe("Hypatia Test");
    expect(page.blocks).toHaveLength(1);
    const b = page.blocks[0];
    expect(b.kind).toBe("math");
    if (b.kind === "math") expect(b.lines.map((l) => l.latex)).toEqual(["A'(x) = 120 - 4x"]);
  });

  it("maps v1 text and separator blocks", () => {
    const [page] = migrate({
      title: "T",
      blocks: [
        { id: "a", type: "text", latex: "hello" },
        { id: "b", type: "separator", latex: "" },
        { id: "c", type: "math", latex: "", lines: [{ id: "l", latex: "x=1" }] },
      ],
    });
    expect(page.blocks.map((b) => b.kind)).toEqual(["text", "divider", "math"]);
    expect(page.blocks[0]).toMatchObject({ kind: "text", text: "hello" });
  });

  it("converts the v0 rows format", () => {
    const [page] = migrate(fixture("v0-daily-assignment.json"));
    expect(page.title).toBe("Daily Assignment 4.4 Part 1");
    expect(page.blocks[0]).toMatchObject({ kind: "text", text: "Pages 254-255\n\n#1-8" });
    expect(page.blocks[1]).toMatchObject({ kind: "divider" });
    // "1a)" label + text row, then two math rows grouped into one block
    expect(page.blocks[2]).toMatchObject({ kind: "text", text: "1a) Sine law." });
    const math = page.blocks[3];
    expect(math.kind).toBe("math");
    if (math.kind === "math") expect(math.lines).toHaveLength(2);
  });
});

describe("migrate: invalid input", () => {
  it.each([
    ["null", null],
    ["a string", "hello"],
    ["an unrelated object", { foo: 1 }],
    ["a bad block type", { title: "x", blocks: [{ type: "image" }] }],
    ["a v2 file with a broken page", { format: "hypatia", version: 2, page: { id: "x" } }],
    ["a division block with bad coefficients", { format: "hypatia", version: 3, page: { id: "x", title: "", createdAt: 0, updatedAt: 0, blocks: [{ id: "d", kind: "division", method: "long", variable: "x", dividend: [1], divisor: [1], cells: {} }] } }],
    ["a newer version", { format: "hypatia", version: 99, page: {} }],
    ["another app's format", { format: "notion", version: 2 }],
  ])("rejects %s with a readable MigrationError", (_label, input) => {
    expect(() => migrate(input)).toThrow(MigrationError);
  });
});
