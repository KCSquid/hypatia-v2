import { describe, expect, it } from "vitest";
import type { DivisionBlock } from "../src/format/schema";
import { cellsOf, checkCells, isTooLong, parseDivision, parseFrac, polyLatex, termLatex } from "../src/math/division";

describe("isTooLong", () => {
  it("tells a division with too high powers from something else", () => {
    expect(parseDivision("\\frac{x^{12}-1}{x-1}")).toBeNull();
    expect(isTooLong("\\frac{x^{12}-1}{x-1}")).toBe(true);
    expect(isTooLong("x+1")).toBe(false);
    expect(parseDivision("\\frac{x^{8}-1}{x-1}")).not.toBeNull();
  });
});

const table = (method: DivisionBlock["method"], latex: string, typed: string[] = []): DivisionBlock => {
  const block: DivisionBlock = { id: "d", kind: "division", method, cells: {}, ...parseDivision(latex)! };
  cellsOf(block).forEach((c, i) => typed[i] && (block.cells[c.key] = typed[i]));
  return block;
};
const statuses = (b: DivisionBlock) => {
  const s = checkCells(b);
  return cellsOf(b).map((c) => s[c.key]);
};
const allOk = (b: DivisionBlock) => statuses(b).every((s) => s === "ok");

describe("parseDivision", () => {
  it("reads fractions, slashes and ÷, filling in missing powers", () => {
    const want = { variable: "x", dividend: ["1", "0", "-7", "6"], divisor: ["1", "-2"] };
    expect(parseDivision("\\frac{x^3-7x+6}{x-2}")).toEqual(want);
    expect(parseDivision("\\left(x^3-7x+6\\right)\\div\\left(x-2\\right)")).toEqual(want);
    expect(parseDivision("(6-7x+x^3)/(x-2)")).toEqual(want);
    expect(parseDivision("Q(x)=\\frac{x^3-7x+6}{x-2}=")).toEqual(want);
  });

  it("reads fractions, decimals, products and other letters", () => {
    expect(parseDivision("\\frac{\\frac{1}{2}t^2-1.5t}{2t+1}")).toEqual({
      variable: "t",
      dividend: ["1/2", "-3/2", "0"],
      divisor: ["2", "1"],
    });
    expect(parseDivision("\\frac{(x+1)^2(x-3)}{x^2+1}")?.dividend).toEqual(["1", "-1", "-5", "-3"]);
  });

  it.each(["", "x^3-8", "\\frac{x^2}{3}", "\\frac{x-1}{x^2+1}", "\\frac{x^2+y}{x-1}", "\\frac{\\sin x}{x-1}", "\\frac{x^{20}}{x-1}", "\\frac{3}{4}"])(
    "rejects %s",
    (latex) => expect(parseDivision(latex)).toBeNull(),
  );
});

describe("synthetic division", () => {
  it("accepts correct work, including a remainder", () => {
    expect(allOk(table("synthetic", "\\frac{x^3-7x+6}{x-2}", ["1", "2", "2", "4", "-3", "-6", "0"]))).toBe(true);
    expect(allOk(table("synthetic", "\\frac{x^2+1}{x+3}", ["1", "-3", "-3", "9", "10"]))).toBe(true);
  });

  it("uses a fractional zero for divisors like 2x-1", () => {
    expect(allOk(table("synthetic", "\\frac{2x^2+3x+1}{2x-1}", ["2", "1", "4", "2", "3"]))).toBe(true);
    expect(allOk(table("synthetic", "\\frac{x^2+1}{2x-1}", ["1", "1/2", "0.5", "1/4", "5/4"]))).toBe(true);
  });

  it("flags a slip once, then follows the user's own numbers", () => {
    // 0+2 typed as 3; the rest is worked correctly from 3.
    expect(statuses(table("synthetic", "\\frac{x^3-7x+6}{x-2}", ["1", "2", "3", "6", "-1", "-2", "4"]))).toEqual([
      "ok", "ok", "wrong", "ok", "ok", "ok", "ok",
    ]);
  });

  it("doesn't judge a cell whose inputs are missing", () => {
    expect(statuses(table("synthetic", "\\frac{x^2-4}{x-2}", ["", "2", "2"]))).toEqual([
      "blank", "unknown", "ok", "blank", "blank",
    ]);
  });
});

describe("long division", () => {
  it("accepts correct work", () => {
    // (x^3-7x+6)/(x-2): x^2+2x-3
    const work = ["1", "1", "-2", "2", "2", "2", "-4", "-3", "-3", "-3", "6", "0"];
    expect(allOk(table("long", "\\frac{x^3-7x+6}{x-2}", work))).toBe(true);
  });

  it("handles quadratic divisors and non-monic leads", () => {
    // (2x^3+3x^2-x+5)/(x^2+1): 2x+3, remainder -3x+2
    const work = ["2", "2", "0", "2", "3", "-3", "3", "3", "0", "3", "-3", "2"];
    expect(allOk(table("long", "\\frac{2x^3+3x^2-x+5}{x^2+1}", work))).toBe(true);
  });

  it("accepts whole terms only in the matching column", () => {
    const b = table("long", "\\frac{x^2-4}{x-2}", ["x", "x^2", "-2x", "2x"]);
    expect(statuses(b).slice(0, 4)).toEqual(["ok", "ok", "ok", "ok"]);
    b.cells["q0"] = "x^2";
    expect(checkCells(b)["q0"]).toBe("wrong");
  });
});

describe("formatting", () => {
  it("parses numbers", () => {
    expect(parseFrac("-6/4")).toEqual({ n: -3, d: 2 });
    expect(parseFrac("−3")).toEqual({ n: -3, d: 1 });
    expect(["", "-", "1/0", "a", "1/"].map(parseFrac)).toEqual([null, null, null, null, null]);
  });

  it("writes LaTeX", () => {
    expect(polyLatex(["-1", "0", "1/2", "-6"], "x")).toBe("-x^{3}+\\frac{1}{2}x-6");
    expect(termLatex("0", 2, "x", true)).toBe("+0x^{2}");
    expect(termLatex("-1", 1, "x", true)).toBe("-x");
    expect(termLatex("1", 0, "x", true)).toBe("+1");
  });
});
