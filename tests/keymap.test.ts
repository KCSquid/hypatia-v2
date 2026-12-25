import { describe, expect, it } from "vitest";
import { matches } from "../src/keymap";

/** What a browser reports: what the key writes, where it is, and Ctrl/Shift/Alt. */
const press = (key: string, code: string, mods = "") =>
  ({
    key,
    code,
    ctrlKey: mods.includes("c"),
    shiftKey: mods.includes("s"),
    altKey: mods.includes("a"),
    metaKey: false,
  }) as KeyboardEvent;

describe("matches", () => {
  it("reads a US keyboard", () => {
    expect(matches(press("z", "KeyZ", "c"), "Mod+Z")).toBe(true);
    expect(matches(press("Z", "KeyZ", "cs"), "Mod+Shift+Z")).toBe(true);
    expect(matches(press("Z", "KeyZ", "cs"), "Mod+Z")).toBe(false);
    expect(matches(press(">", "Period", "cs"), "Mod+Shift+Period")).toBe(true);
    expect(matches(press("<", "Comma", "cs"), "Mod+Shift+Comma")).toBe(true);
    expect(matches(press("_", "Minus", "cs"), "Mod+Shift+Minus")).toBe(true);
    expect(matches(press("\\", "Backslash", "c"), "Mod+Backslash")).toBe(true);
    expect(matches(press("?", "Slash", "cs"), "Mod+Slash")).toBe(false);
    expect(matches(press("=", "Equal"), "=")).toBe(true);
    expect(matches(press(" ", "Space"), "Space")).toBe(true);
  });

  it("goes by what a German keyboard writes: Z and Y are swapped", () => {
    expect(matches(press("z", "KeyY", "c"), "Mod+Z")).toBe(true);
    expect(matches(press("z", "KeyY", "c"), "Mod+Y")).toBe(false);
    expect(matches(press("y", "KeyZ", "c"), "Mod+Y")).toBe(true);
    expect(matches(press("-", "Slash"), "Minus")).toBe(true);
    expect(matches(press("-", "Slash", "c"), "Mod+Slash")).toBe(false);
    expect(matches(press("/", "Digit7", "cs"), "Mod+Slash")).toBe(true);
    expect(matches(press("#", "Backslash", "c"), "Mod+Backslash")).toBe(true);
    expect(matches(press("=", "Digit0", "s"), "=")).toBe(true);
  });

  it("finds digits and letters on a French keyboard", () => {
    expect(matches(press("&", "Digit1"), "1")).toBe(true);
    expect(matches(press("-", "Digit6"), "6")).toBe(false);
    expect(matches(press("-", "Digit6"), "Minus")).toBe(true);
    expect(matches(press("a", "KeyQ"), "A")).toBe(true);
  });

  it("goes by the place of the key where letters aren't Latin", () => {
    expect(matches(press("я", "KeyZ", "c"), "Mod+Z")).toBe(true);
    expect(matches(press("л", "KeyK", "c"), "Mod+K")).toBe(true);
    expect(matches(press("л", "KeyK", "c"), "Mod+L")).toBe(false);
  });
});
