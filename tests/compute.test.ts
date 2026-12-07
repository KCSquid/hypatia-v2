import { afterEach, describe, expect, it } from "vitest";
import {
  cleanLatex,
  setAngleUnit,
  splitTopLevelEquals,
  suggestCompletion,
  transformLatex,
} from "../src/math/engine";

afterEach(() => setAngleUnit("deg"));

describe("suggestCompletion", () => {
  it("only suggests for lines ending in =", () => {
    expect(suggestCompletion("2+3")).toBeNull();
    expect(suggestCompletion("2+3=")).toBe("5");
    expect(suggestCompletion("2+3 = ")).toBe("5");
  });

  it("uses degrees by default: sin(30)= → 0.5", () => {
    expect(suggestCompletion("\\sin(30)=")).toBe("0.5");
    expect(suggestCompletion("\\sin 30=")).toBe("0.5");
    expect(suggestCompletion("\\cos(60)=")).toBe("0.5");
    expect(suggestCompletion("\\sin(40)=")).toBe("0.6427876097");
  });

  it("respects radians", () => {
    setAngleUnit("rad");
    expect(suggestCompletion("\\sin(\\pi/6)=")).toBe("0.5");
    expect(suggestCompletion("\\sin\\left(\\frac{\\pi}{6}\\right)=")).toBe("0.5");
    expect(suggestCompletion("\\sin(30)=")).toBe("-0.9880316241");
  });

  it("keeps exact fractions for plain fraction arithmetic", () => {
    expect(suggestCompletion("\\frac{1}{3}+\\frac{1}{6}=")).toBe("\\frac{1}{2}");
    expect(suggestCompletion("\\frac{6}{3}=")).toBe("2");
  });

  it("shows decimals for roots and constants", () => {
    expect(suggestCompletion("\\sqrt{2}=")).toBe("1.414213562");
    expect(suggestCompletion("2\\pi=")).toBe("6.283185307");
    expect(suggestCompletion("0.1+0.2=")).toBe("0.3");
  });

  it("evaluates symbolic expressions", () => {
    expect(suggestCompletion("x+x=")).toBe("2x");
  });

  it("evaluates the segment before the trailing = in a chain", () => {
    expect(suggestCompletion("a=2+3=")).toBe("5");
    expect(suggestCompletion("2+3=5=")).toBeNull(); // 5 is already 5
  });

  it("strips \\text{} and MathLive artifacts", () => {
    expect(suggestCompletion("\\text{area }2\\cdot3=")).toBe("6");
    expect(suggestCompletion("\\left.\\left(1+2\\right)\\right.^2=")).toBe("9");
    expect(cleanLatex("x_{}+1")).toBe("x+1");
  });

  it("returns null for nonsense instead of throwing", () => {
    expect(suggestCompletion("=")).toBeNull();
    expect(suggestCompletion("\\frac{}{}=")).toBeNull();
    expect(suggestCompletion("LS=RS,QED=")).toBeNull();
    expect(suggestCompletion("5=")).toBeNull();
  });
});

describe("splitTopLevelEquals", () => {
  it("ignores = inside braces", () => {
    expect(splitTopLevelEquals("a=\\sum_{i=1}^n i")).toEqual(["a", "\\sum_{i=1}^n i"]);
  });
});

describe("transformLatex", () => {
  it("simplifies", () => {
    expect(transformLatex("simplify", "\\sin^2x+\\cos^2x")).toEqual({
      ok: true,
      latex: "1",
      changed: true,
    });
  });

  it("expands", () => {
    const r = transformLatex("expand", "(x+1)^2");
    expect(r).toMatchObject({ ok: true, latex: "x^2+2x+1", changed: true });
  });

  it("factors", () => {
    expect(transformLatex("factor", "x^2+2x+1")).toMatchObject({ ok: true, latex: "(x+1)^2" });
    expect(transformLatex("factor", "x^2-1")).toMatchObject({ ok: true, latex: "(x-1)(x+1)" });
  });

  it("transforms each side of an equation", () => {
    expect(transformLatex("factor", "x^2-1=y^2+2y+1")).toMatchObject({
      ok: true,
      latex: "(x-1)(x+1)=(y+1)^2",
    });
  });

  it("reports no change", () => {
    expect(transformLatex("simplify", "x+1")).toMatchObject({ ok: true, changed: false });
  });

  it("simplify respects the angle unit (the old bug)", () => {
    expect(transformLatex("simplify", "\\sin(90)+x")).toMatchObject({ latex: "x+1" });
    setAngleUnit("rad");
    const r = transformLatex("simplify", "\\sin(90)+x");
    expect(r.ok && r.latex).not.toBe("x+1");
    expect(transformLatex("simplify", "\\sin(\\frac{\\pi}{2})+x")).toMatchObject({ latex: "x+1" });
  });

  it("fails cleanly on unparseable input", () => {
    expect(transformLatex("simplify", "")).toEqual({ ok: false });
    expect(transformLatex("simplify", "\\frac{}{")).toEqual({ ok: false });
  });
});
