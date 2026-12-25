import { describe, expect, it } from "vitest";
import { closeDollars, dollarsToMath, enterInList, indent, mathAt, parseLine, pieces, plainText, stepOut, toggleKind, type Edit } from "../src/format/text";

/** The caret is written as "|". */
const at = (s: string): [string, number] => [s.replace("|", ""), s.indexOf("|")];
const show = (e: Edit | null) => e && `${e.text.slice(0, e.at)}|${e.text.slice(e.at)}`;
const same = (s: string) => s;

describe("lines", () => {
  it.each([
    ["# Vectors", "h1", "Vectors"],
    ["## Part 2", "h2", "Part 2"],
    ["- point", "ul", "point"],
    ["  * point", "ul", "point"],
    ["12. question", "ol", "question"],
    ["a) part", "ol", "part"],
    ["#6 on page 4", "p", "#6 on page 4"],
    ["-5 degrees", "p", "-5 degrees"],
    ["3.5 m", "p", "3.5 m"],
    ["a cat", "p", "a cat"],
  ])("%s", (line, kind, body) => expect(parseLine(line)).toMatchObject({ kind, body }));

  it("knows the number and how far in", () => expect(parseLine("    3) x")).toMatchObject({ marker: "3)", indent: 2, prefix: "    3) " }));
});

describe("math in text", () => {
  it("is cut out with its place", () => {
    expect(pieces("Let \\(x\\) be \\(\\left(2\\right)\\)")).toEqual([
      { math: false, value: "Let ", at: 0, length: 4 },
      { math: true, value: "x", at: 4, length: 5 },
      { math: false, value: " be ", at: 9, length: 4 },
      { math: true, value: "\\left(2\\right)", at: 13, length: 18 },
    ]);
    expect(pieces("a \\( b")).toEqual([{ math: false, value: "a \\( b", at: 0, length: 6 }]);
  });

  it("is found from where it starts and ends, and inside", () => {
    const text = "a\\(x\\)b";
    expect(mathAt(text, 1, "starts")?.value).toBe("x");
    expect(mathAt(text, 6, "ends")?.value).toBe("x");
    expect(mathAt(text, 3, "around")?.value).toBe("x");
    expect(mathAt(text, 1, "around")).toBeUndefined();
  });

  it("comes from dollar signs, but money doesn't", () => {
    const close = (s: string) => show(closeDollars(...at(s), same));
    expect(close("Let $x^2$| be")).toBe("Let \\(x^2\\)| be");
    expect(close("It costs $5 and $|")).toBeNull();
    expect(close("from $5-$|")).toBeNull();
    expect(close("$20/h for cats or$|")).toBeNull();
    expect(close("$$|")).toBeNull();
    expect(close("$5\nx$|")).toBeNull();
    expect(dollarsToMath("If $a=1$ then $$b$$ costs $5 or $10", same)).toBe("If \\(a=1\\) then \\(b\\) costs $5 or $10");
  });

  it("is read as typed by the search", () => {
    expect(plainText("# Let \\(x\\)\n2. so \\(y\\)", (l) => `<${l}>`)).toBe("Let <x>\n2. so <y>");
  });
});

describe("lists", () => {
  const enter = (s: string) => show(enterInList(...at(s)));
  it("go on with Enter, and end in an empty point", () => {
    expect(enter("- a|b")).toBe("- a\n- |b");
    expect(enter("9. a|")).toBe("9. a\n10. |");
    expect(enter("  b) a|\nc")).toBe("  b) a\n  c) |\nc");
    expect(enter("- a\n- |")).toBe("- a\n|");
    expect(enter("- a\n  - |")).toBe("- a\n- |");
    expect(enter("plain|")).toBeNull();
    expect(enter("# Heading|")).toBeNull();
  });

  it("step out with Backspace, only at the start", () => {
    const back = (s: string) => show(stepOut(...at(s)));
    expect(back("x\n- |a")).toBe("x\n|a");
    expect(back("# |a")).toBe("|a");
    expect(back("  - |a")).toBe("- |a");
    expect(back("- a|")).toBeNull();
    expect(back("|a")).toBeNull();
  });

  it("go in and out with Tab", () => {
    const tab = (s: string, dir: 1 | -1) => show(indent(...at(s), dir));
    expect(tab("- a|b", 1)).toBe("  - a|b");
    expect(tab("  - a|b", -1)).toBe("- a|b");
    expect(tab("- a|", -1)).toBe("- a|");
    expect(tab("      - a|", 1)).toBe("      - a|");
    expect(tab("a|", 1)).toBeNull();
  });

  it("are switched on and off from the menu", () => {
    const toggle = (s: string, kind: "h1" | "ul" | "ol") => show(toggleKind(...at(s), kind));
    expect(toggle("a|b", "h1")).toBe("# a|b");
    expect(toggle("# a|b", "h1")).toBe("a|b");
    expect(toggle("# a|b", "ul")).toBe("- a|b");
    expect(toggle("1. a\nb|", "ol")).toBe("1. a\n2. b|");
  });
});
