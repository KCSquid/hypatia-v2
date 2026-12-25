import { afterEach, describe, expect, it } from "vitest";
import {
  cleanLatex,
  setAngleUnit,
  setAnswerForm,
  splitTopLevelEquals,
  suggestCompletion,
} from "../src/math/engine";

afterEach(() => {
  setAngleUnit("deg");
  setAnswerForm("fraction");
});

describe("suggestCompletion", () => {
  it("only suggests for lines ending in =", () => {
    expect(suggestCompletion("2+3")).toBeNull();
    expect(suggestCompletion("2+3=")).toBe("5");
    expect(suggestCompletion("2+3 = ")).toBe("5");
  });

  it("uses degrees by default: sin(30)= → 1/2", () => {
    expect(suggestCompletion("\\sin(30)=")).toBe("\\frac{1}{2}");
    expect(suggestCompletion("\\sin 30=")).toBe("\\frac{1}{2}");
    expect(suggestCompletion("\\cos(60)=")).toBe("\\frac{1}{2}");
    expect(suggestCompletion("\\sin(40)=")).toBe("0.6427876097");
  });

  it("respects radians", () => {
    setAngleUnit("rad");
    expect(suggestCompletion("\\sin(\\pi/6)=")).toBe("\\frac{1}{2}");
    expect(suggestCompletion("\\sin\\left(\\frac{\\pi}{6}\\right)=")).toBe("\\frac{1}{2}");
    expect(suggestCompletion("\\sin(30)=")).toBe("-0.9880316241");
  });

  it.each([
    ["\\frac{9\\pi}{4}-\\frac{\\pi}{4}=", "\\frac{8\\pi}{4}"],
    ["\\frac{9\\pi}{4}-\\frac{\\pi}{4}=\\frac{8\\pi}{4}=", "2\\pi"],
    ["2\\pi=", "6.283185307"],
    ["\\frac{1}{3}+\\frac{1}{6}=", "\\frac{3}{6}"],
    ["\\frac36=", "\\frac{1}{2}"],
    ["\\frac12=", "0.5"],
    ["\\frac{6}{3}=", "2"],
    ["\\frac{1}{4}-\\frac{3}{4}=", "-\\frac{2}{4}"],
    ["\\frac13-\\frac13=", "0"],
    ["(\\frac{2}{3})^{-2}=", "\\frac{9}{4}"],
    ["1\\frac12=", "\\frac{3}{2}"], // a mixed number
    ["8\\div2\\cdot3=", "12"],
    ["2\\cdot\\frac{\\pi}{4}=", "\\frac{2\\pi}{4}"],
  ])("answers in fractions, leaving the reducing: %s", (latex, answer) => expect(suggestCompletion(latex)).toBe(answer));

  it("gives exact values of special angles", () => {
    expect(suggestCompletion("\\sin(60)=")).toBe("\\frac{\\sqrt{3}}{2}");
    expect(suggestCompletion("\\tan(30)=")).toBe("\\frac{\\sqrt{3}}{3}");
    expect(suggestCompletion("\\sin(15)=")).toContain("\\sqrt{6}");
    setAngleUnit("rad");
    expect(suggestCompletion("\\sin^{-1}(0.5)=")).toBe("\\frac{\\pi}{6}");
  });

  it("falls back to decimals when there is no simple exact form", () => {
    expect(suggestCompletion("\\sqrt{2}=")).toBe("1.414213562");
    expect(suggestCompletion("\\frac{\\pi}{2}+1=")).toBe("2.570796327");
    expect(suggestCompletion("0.1+0.2=")).toBe("0.3");
    expect(suggestCompletion("0.25+0.5=")).toBe("0.75");
  });

  it("answers in decimals when set to", () => {
    setAnswerForm("decimal");
    expect(suggestCompletion("\\frac{9\\pi}{4}-\\frac{\\pi}{4}=")).toBe("6.283185307");
    expect(suggestCompletion("\\frac{1}{3}+\\frac{1}{6}=")).toBe("0.5");
    expect(suggestCompletion("\\sin(60)=")).toBe("0.8660254038");
    expect(suggestCompletion("\\frac{6}{3}=")).toBe("2");
  });

  it("works like a calculator", () => {
    expect(suggestCompletion("\\log_2(8)=")).toBe("3");
    expect(suggestCompletion("\\ln \\exponentialE=")).toBe("1");
    expect(suggestCompletion("\\sin^{-1}(0.5)=")).toBe("30");
    expect(suggestCompletion("\\sqrt[3]{8}=")).toBe("2");
    expect(suggestCompletion("2^3-7(2)+6=")).toBe("0");
    setAngleUnit("rad");
    expect(suggestCompletion("2\\sin(\\frac{\\pi}{5})=")).toBe("1.175570505");
  });

  it.each(["2x+4=", "x+x=", "x-x=", "0x=", "P(2)=", "\\frac{x^2-4}{x-2}=", "\\sin^2\\theta+\\cos^2\\theta=", "\\int_0^1 x dx="])(
    "leaves algebra to the user: %s",
    (latex) => expect(suggestCompletion(latex)).toBeNull(),
  );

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

describe("answers that were wrong or missing", () => {
  it.each([
    ["999999999\\times999999999", "999999998000000001"],
    ["2^{60}", "1152921504606846976"],
    ["2^{53}+1", "9007199254740993"],
    ["20!", "2432902008176640000"],
    ["25!", "1.551121004\\times10^{25}"],
    ["123456789012.5\\times3", "370370367037.5"],
    ["\\sqrt8", "2\\sqrt{2}"],
    ["\\log_28", "3"],
    ["2.5(3)", "7.5"],
    ["25.6\\left(70\\right)", "1792"],
    ["\\tan60", "\\sqrt{3}"],
    ["\\sqrt[3]{-8}", "-2"],
    ["\\sqrt[3]{-27}+1", "-2"],
    ["5C2", "10"],
    ["5P2", "20"],
    ["\\binom{5}{2}", "10"],
    ["{}_{52}C_5", "2598960"],
    ["\\sum_{n=1}^{4}n^2", "30"],
    ["\\prod_{k=1}^{4}k", "24"],
    ["1,000+1", "1001"],
    ["1{,}000+1", "1001"],
    ["\\max(1,200)", "200"],
    ["\\text{area }2\\cdot3", "6"],
  ])("%s= is %s", (latex, answer) => {
    expect(suggestCompletion(`${latex}=`)).toBe(answer);
  });

  it.each([
    "5\\text{ m}+3\\text{ cm}",
    "\\sqrt[4]{-8}",
    "\\sum_{n=1}^{4}nx",
    "\\sum_{n=1}^{\\infty}\\frac{1}{n^2}",
    "\\sum_{n=1}^kn",
    "\\int_0^1 x dx",
    "x=1,2",
    "5Cx",
  ])("%s= has no answer", (latex) => {
    expect(suggestCompletion(`${latex}=`)).toBeNull();
  });
});

describe("splitTopLevelEquals", () => {
  it("ignores = inside braces", () => {
    expect(splitTopLevelEquals("a=\\sum_{i=1}^n i")).toEqual(["a", "\\sum_{i=1}^n i"]);
  });
});
