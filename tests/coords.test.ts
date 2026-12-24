import { describe, expect, it } from "vitest";
import { setAngleUnit } from "../src/math/engine";
import { formatValue, parsePair, parseValue } from "../src/math/coords";

describe("coordinates", () => {
  it.each([
    ["2", 2],
    ["-0.5", -0.5],
    [".5", 0.5],
    ["14/3", 14 / 3],
    ["−pi/6", -Math.PI / 6],
    ["5π/6", (5 * Math.PI) / 6],
    ["sqrt(3)/2", Math.sqrt(3) / 2],
    ["2(1+3)", 8],
    ["-(2/2)+3", 2],
    ["2^3-7(2)+6", 0],
    ["-2^2", -4],
    ["2^-1", 0.5],
    ["(1/2)²×8÷4", 0.5],
    ["2sin(30)", 1],
    ["ln(1)+log(100)", 2],
  ])("reads %s", (text, value) => expect(parseValue(text)).toBeCloseTo(value, 12));

  it.each(["", "x", "2x", "1/0", "2,", "(2", "1 2", "1.2.3", "sqrt(-1)", "tan(90)", "sin pi/6", "constructor(1)", "2^"])("rejects %j", (text) =>
    expect(parseValue(text)).toBeNull(),
  );

  it("follows the angle unit", () => {
    setAngleUnit("rad");
    expect(parseValue("sin(pi/6)")).toBeCloseTo(0.5, 12);
    setAngleUnit("deg");
  });

  it("reads points with or without brackets", () => {
    expect(parsePair("2, -3")).toEqual({ x: 2, y: -3 });
    expect(parsePair("(2,-3)")).toEqual({ x: 2, y: -3 });
    expect(parsePair("(1+1), (4)")).toEqual({ x: 2, y: 4 });
    expect(parsePair("-(2/2)+3, 0")).toEqual({ x: 2, y: 0 });
    expect(parsePair("2 -3")).toBeNull();
    expect(parsePair("P(2), 3")).toBeNull();
  });

  it.each([
    [0, 1, "0"],
    [-3, 1, "−3"],
    [3.5, 1, "3.5"],
    [14 / 3, 1, "14/3"],
    [0.2134, 1, "0.21"],
    [Math.PI, Math.PI, "π"],
    [(-5 * Math.PI) / 6, Math.PI / 6, "−5π/6"],
    [0.1 * 3, 0.1, "0.3"],
    [0.0005, 0.001, "0.0005"],
    [2000, 500, "2000"],
  ])("shows %d", (value, step, text) => expect(formatValue(value, step)).toBe(text));
});
