import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { migrate } from "../src/format/migrate";
import { checkSteps } from "../src/math/steps";

/** The numbers of the marked lines, from 1. */
const marked = (lines: string[]) => checkSteps(lines).flatMap((m, i) => (m ? [i + 1] : []));

describe("correct work gets no marks", () => {
  const right: Record<string, string[]> = {
    "a linear equation": ["2x+4=10", "2x=6", "x=3"],
    "both sides shown": ["2x+4=10", "2x+4-4=10-4", "2x=6", "\\frac{2x}{2}=\\frac{6}{2}", "x=3"],
    "sides swapped": ["10=2x+4", "2x=6", "3=x"],
    "a fraction as the answer": ["3x+1=2", "3x=1", "x=\\frac13"],
    "a rounded answer": ["3x=2", "x=0.67"],
    "a cut off answer": ["3x=2", "x=0.66"],
    "a quadratic": ["x^2-5x+6=0", "\\left(x-2\\right)\\left(x-3\\right)=0", "x=2,3"],
    "one case after the other": ["x^2+x-6=0", "\\left(x+3\\right)\\left(x-2\\right)=0", "x+3=0", "x=-3", "x-2=0", "x=2"],
    "cases joined by or": ["x^2=9", "x=3\\text{ or }x=-3"],
    "plus or minus": ["\\left(x-1\\right)^2=9", "x-1=\\pm3", "x=1\\pm3", "x=4", "x=-2"],
    "the quadratic formula": ["2x^2+3x-1=0", "x=\\frac{-3\\pm\\sqrt{3^2-4\\left(2\\right)\\left(-1\\right)}}{2\\left(2\\right)}", "x=\\frac{-3\\pm\\sqrt{17}}{4}", "x=0.28", "x=-1.78"],
    "completing the square": ["x^2+6x+5=0", "x^2+6x+9=4", "\\left(x+3\\right)^2=4", "x+3=\\pm2", "x=-1,-5"],
    "a double root": ["x^2-4x+4=0", "\\left(x-2\\right)^2=0", "x=2"],
    "an extraneous root": ["\\sqrt{x+6}=x", "x+6=x^2", "x^2-x-6=0", "\\left(x-3\\right)\\left(x+2\\right)=0", "x=3,-2", "\\sqrt4=-2"],
    "a check at the end": ["2x+4=10", "x=3", "2\\left(3\\right)+4=10", "10=10"],
    "no solution": ["2x+4=2x+6", "4=6"],
    "logs": ["\\log x+\\log\\left(x-3\\right)=1", "\\log\\left(x\\left(x-3\\right)\\right)=1", "x\\left(x-3\\right)=10", "x^2-3x-10=0", "x=5"],
    "an exponential": ["2^{x+1}=16", "2^{x+1}=2^4", "x+1=4", "x=3"],
    "an exponential with logs": ["5^x=12", "x\\log5=\\log12", "x=\\frac{\\log12}{\\log5}", "x=1.54"],
    "a trig equation in degrees": ["2\\sin x=1", "\\sin x=\\frac12", "x=30,150"],
    "one with a degree sign": ["2\\sin x=1", "\\sin x=\\frac12", "x=30^{\\circ}"],
    "a trig equation in radians": ["2\\cos x-1=0", "\\cos x=\\frac{1}{2}", "x=\\frac{\\pi}{3},\\frac{5\\pi}{3}"],
    "a trig equation with an identity": ["2\\sin^2x+3\\cos x=3", "2\\left(1-\\cos^2x\\right)+3\\cos x=3", "2\\cos^2x-3\\cos x+1=0", "\\left(2\\cos x-1\\right)\\left(\\cos x-1\\right)=0", "\\cos x=\\frac12", "\\cos x=1"],
    "an identity written down to be used": ["\\sin^2x+\\cos^2x=1", "2\\sin^2x+\\cos x=1", "2\\left(1-\\cos^2x\\right)+\\cos x=1"],
    "an absolute value": ["\\left|x-2\\right|=3", "x-2=3", "x-2=-3", "x=5", "x=-1"],
    "a substitution": ["x^4-5x^2+4=0", "u^2-5u+4=0", "\\left(u-1\\right)\\left(u-4\\right)=0", "u=1", "x^2=1", "x=\\pm1"],
    "dividing by the unknown": ["x^2=3x", "x=3"],
    "an inequality": ["2x+4>10", "2x>6", "x>3"],
    "an inequality that turns around": ["-2x+1\\le7", "-2x\\le6", "x\\ge-3"],
    "a double inequality": ["-1<2x+1<7", "-2<2x<6", "-1<x<3"],
    "a quadratic inequality": ["x^2-4>0", "\\left(x-2\\right)\\left(x+2\\right)>0", "x>2", "x<-2"],
    "a system": ["2x+y=5", "x-y=1", "3x=6", "x=2", "y=1"],
    "a system of lines": ["y=2x+1", "y=-x+4", "2x+1=-x+4", "3x=3", "x=1"],
    "a formula with numbers put in": ["A=\\pi r^2", "A=\\pi\\left(3\\right)^2", "A=9\\pi", "A=28.3"],
    "a formula in one line": ["b=\\frac{a\\sin B}{\\sin A}=\\frac{10\\left(0.63\\right)}{1}=6.3"],
    "a formula turned around": ["v=v_0+at", "v-v_0=at", "a=\\frac{v-v_0}{t}"],
    "a rounded whole number": ["h=\\frac{55}{\\cos35}", "h=67"],
    "expanding": ["2\\left(x+3\\right)", "2x+6"],
    "expanding with an equals sign": ["\\left(x+3\\right)^2", "=\\left(x+3\\right)\\left(x+3\\right)", "=x^2+6x+9"],
    "arithmetic": ["3+4\\cdot2", "=3+8", "=11"],
    "a decimal": ["\\frac{10}{3}", "=3.33"],
    "a square root": ["\\sqrt{x^2+6x+9}", "=\\sqrt{\\left(x+3\\right)^2}", "=x+3"],
    "a function": ["f\\left(x\\right)=2\\left(x+3\\right)", "f\\left(x\\right)=2x+6", "f\\left(2\\right)=2\\left(2\\right)+6", "=10"],
    "a derivative": ["f\\left(x\\right)=x^3", "f'\\left(x\\right)=3x^2"],
    "units": ["d=5\\text{ m}", "d=500\\text{ cm}"],
    "a mixed number": ["x=2\\frac12", "x=\\frac52"],
    "questions one after the other": ["x+3=5", "x-2=7", "2x=8"],
    "solved questions one after the other": ["2x+4=10", "x=3", "3x-1=5", "3x=6", "x=2"],
    "questions with an empty line between": ["2x+4=10", "2x=6", "", "2x+4=12", "2x=8"],
    "expressions to factor": ["x^2+5x+6", "\\left(x+2\\right)\\left(x+3\\right)", "x^2-9", "\\left(x+3\\right)\\left(x-3\\right)"],
    "given values": ["x=2", "x=5", "t=3"],
    "graphs to draw": ["y=x^2", "y=\\left(x-3\\right)^2", "y=x^2+2"],
    "a function that comes right before brackets": ["\\sin x\\left(1+\\cos x\\right)", "=\\sin x+\\sin x\\cos x"],
    "a line that isn't finished": ["2x+4=10", "2x="],
    "words": ["\\text{Let }x\\text{ be the width}", "2x+4=10", "LS=RS,QED"],
    "an approximation": ["x^2=20", "x=\\sqrt{20}", "x\\approx4.47"],
    "money": ["C=12.5\\left(1.13\\right)", "C=14.13"],
    "a proportion": ["\\frac{x}{4}=\\frac{9}{12}", "12x=36", "x=3"],
    "a rational equation": ["\\frac{1}{x}+\\frac{1}{2}=\\frac{3}{4}", "\\frac1x=\\frac14", "x=4"],
    "a cube root": ["x^3=-8", "x=\\sqrt[3]{-8}", "x=-2"],
    "an imaginary answer": ["x^2=-4", "x=\\pm2i"],
    "an inverse function": ["\\tan\\theta=\\frac{12}{9}=\\frac43", "\\theta=\\arctan\\left(\\frac43\\right)=53.13"],
    "law of cosines": ["x=\\sqrt{25^2+20^2-2\\left(25\\right)\\left(20\\right)\\cos42}", "=\\sqrt{625+400-1000\\cos42}=\\sqrt{1025-743.144825}=\\sqrt{281.855175}=16.8"],
    "a double angle": ["\\sin2x", "=2\\sin x\\cos x"],
    "cos without a backslash": ["\\frac{1-\\cos^2x}{2}", "=\\frac{1-cos^2x}{2}"],
    "a function times something": ["\\sin x\\cdot2", "=2\\sin x"],
    "a function of a fraction, times something": ["\\cos\\frac{x}{2}\\left(3\\right)", "=3\\cos\\frac{x}{2}"],
    "scientific notation": ["1230000", "=1.23\\times10^6"],
    "significant figures": ["v=\\frac{8650}{7}", "v=1240"],
    "log rules": ["\\ln x^2+\\ln y", "=2\\ln x+\\ln y", "=\\ln\\left(x^2y\\right)"],
    "a big answer": ["\\frac{x}{50}=125", "x=6250"],
    "a compound interest": ["2000=1000\\left(1.05\\right)^n", "2=1.05^n", "n=\\frac{\\log2}{\\log1.05}", "n=14.2"],
  };
  it.each(Object.entries(right))("%s", (_, lines) => expect(marked(lines)).toEqual([]));

  it("more of it, from all over school", () => {
    const blocks = readFileSync("tests/fixtures/right-steps.txt", "utf8").trim().split(/\r?\n/);
    expect(blocks.filter((b) => marked(b.split(" | ")).length)).toEqual([]);
  });

  it("a real page of proofs, except for its three slips", () => {
    const [page] = migrate(JSON.parse(readFileSync("tests/fixtures/v1-trig-identities.json", "utf8")));
    const found = page.blocks.flatMap((b) => (b.kind === "math" ? marked(b.lines.map((l) => l.latex)).map((n) => b.lines[n - 1].latex) : []));
    expect(found).toHaveLength(3);
    // The right side lost what it was divided by.
    expect(found[0]).toBe("1+\\frac{\\cos x\\sin y}{\\cos y\\sin x}=\\cos x\\sin y");
    // An x is missing: 2 sin cos x.
    expect(found[1]).toContain("=2\\sin\\cos x");
    // π/2 where it should be x/2.
    expect(found[2]).toContain("{2\\sin\\left(\\frac{\\pi}{2}\\right)\\cos\\left(\\frac{\\pi}{2}\\right)}");
  });

  it("two more pages, except for 180−52=127", () => {
    const found: string[] = [];
    for (const file of ["v0-daily-assignment.json", "v1-legacy-latex.json"])
      for (const page of migrate(JSON.parse(readFileSync(`tests/fixtures/${file}`, "utf8"))))
        for (const b of page.blocks) if (b.kind === "math") found.push(...marked(b.lines.map((l) => l.latex)).map((n) => b.lines[n - 1].latex));
    expect(found).toEqual(["180\\degree-52\\degree=127\\degree"]);
  });
});

describe("a slip is marked once, where it happened", () => {
  const wrong: [string, string[], number[]][] = [
    ["a sign", ["2x+4=10", "2x=14", "x=7"], [2]],
    ["dividing", ["2x+4=10", "2x=6", "x=4"], [3]],
    ["straight to the answer", ["2x+4=10", "x=7"], [2]],
    ["factoring", ["x^2-5x+6=0", "\\left(x-2\\right)\\left(x+3\\right)=0", "x=2,-3"], [2]],
    ["a root of the wrong number", ["\\left(x-1\\right)^2=9", "x-1=\\pm3", "x=5"], [3]],
    ["the second answer", ["x^2-5x+6=0", "\\left(x-2\\right)\\left(x-3\\right)=0", "x=2", "x=-3"], [4]],
    ["no real solutions left", ["x^2-4=0", "x^2=-4", "x=\\pm2"], [2]],
    ["expanding a square", ["\\left(x+3\\right)^2", "=x^2+9"], [2]],
    ["distributing", ["2\\left(x+3\\right)+1", "=2x+6+1", "=2x+8"], [3]],
    ["without an equals sign", ["2\\left(x+3\\right)", "2x+5", "2x+3+2"], [2]],
    ["adding", ["3+4\\cdot2", "=7\\cdot2", "=14"], [2]],
    ["rounding too far off", ["\\frac{10}{4}", "=2.6"], [2]],
    ["an inequality that should turn around", ["-2x>6", "x>-3"], [2]],
    ["an inequality", ["2x+4>10", "2x>6", "x>4"], [3]],
    ["a log rule", ["\\log x+\\log\\left(x-3\\right)", "=\\log\\left(2x-3\\right)"], [2]],
    ["a power", ["2^{x+1}=16", "x+1=8"], []], // one step alone could be another question
    ["a power, solved", ["2^{x+1}=16", "x=7"], [2]],
    ["a trig value", ["2\\sin x=1", "\\sin x=\\frac12", "x=60"], [3]],
    ["a trig identity", ["\\sin2x", "=2\\sin x"], [2]],
    ["in a chain", ["A=\\frac12\\left(6\\right)\\left(4\\right)=24"], [1]],
    ["in arithmetic", ["2+3=6"], [1]],
    ["in a formula", ["A=\\pi\\left(3\\right)^2", "A=18.8"], [2]],
    ["in a function", ["f\\left(2\\right)=2\\left(2\\right)+6=8"], [1]],
    ["a fraction", ["\\frac{x+2}{2}", "=x+1"], [2]],
    ["a root of a sum", ["\\sqrt{x^2+9}", "=x+3"], [2]],
  ];
  it.each(wrong)("%s", (_, lines, where) => expect(marked(lines)).toEqual(where));

  it("says whether it is the step or the line itself", () => {
    expect(checkSteps(["2+3=6"])).toEqual(["equal"]);
    expect(checkSteps(["2x=6", "x=4"])).toEqual([null, "step"]);
  });
});
