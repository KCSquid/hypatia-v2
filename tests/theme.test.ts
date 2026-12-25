import { describe, expect, it } from "vitest";
import { readSettings } from "../src/store/settings";
import { contrast, isDark } from "../src/theme/color";
import { ACCENTS, resolveLook, THEMES, themeTokens, type Look } from "../src/theme/themes";

const look = (patch: Partial<Look> = {}): Look => ({ theme: "hypatia-light", accent: null, background: null, ...patch });

function expectReadable(tokens: Record<string, string>) {
  for (const surface of ["--bg", "--side", "--card", "--active"]) {
    expect(contrast(tokens["--fg"], tokens[surface])).toBeGreaterThanOrEqual(4.5);
    for (const text of ["--muted", "--strong", "--danger"])
      expect(contrast(tokens[text], tokens[surface]), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
  }
  expect(contrast(tokens["--on-accent"], tokens["--accent"])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(tokens["--on-danger"], tokens["--danger-bg"])).toBeGreaterThanOrEqual(4.5);
  for (const [name, color] of Object.entries(tokens))
    if (name.startsWith("--ink-")) expect(contrast(color, tokens["--card"]), name).toBeGreaterThanOrEqual(3);
}

describe("themes", () => {
  it("have unique ids, and a mode that matches their background", () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    for (const t of THEMES) expect(isDark(t.bg), t.id).toBe(t.mode === "dark");
  });

  it.each(THEMES.map((t) => [t.id, t] as const))("%s is readable, with every accent", (_, t) => {
    expectReadable(themeTokens(t));
    for (const a of ACCENTS) expectReadable(themeTokens(resolveLook(look({ theme: t.id, accent: a.id }), t.mode)));
  });

  it("stay readable on any background of your own, even a mid grey", () => {
    for (const background of ["#000000", "#ffffff", "#777777", "#808080", "#ff0000", "#ffee00", "#0033cc"])
      for (const mode of ["light", "dark"] as const) {
        const theme = resolveLook(look({ background, accent: "#777777" }), mode);
        expect(theme.bg).toBe(background);
        const tokens = themeTokens(theme);
        expect(contrast(tokens["--fg"], background), background).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("a dark background in light mode gets light text", () => {
    expect(resolveLook(look({ background: "#101010" }), "light").mode).toBe("dark");
  });
});

describe("settings", () => {
  it("keep light or dark from before there were themes", () => {
    const s = readSettings('{"theme":"light","angle":"rad","answers":"decimal","sidebarOpen":false}', true);
    expect(s).toMatchObject({ mode: "light", angle: "rad", answers: "decimal", sidebarOpen: false, textSize: 100 });
    expect(s.light.theme).toBe("hypatia-light");
  });

  it("ignore anything they don't know", () => {
    const s = readSettings('{"mode":"dark","dark":{"theme":"gone","accent":"red;","background":"#12"},"textSize":3}', false);
    expect(s).toMatchObject({ mode: "dark", dark: { theme: "hypatia-dark", accent: null, background: null }, textSize: 100 });
    expect(readSettings("not json", false).mode).toBe("light");
    expect(readSettings("{}", false).checkSteps).toBe(true);
    expect(readSettings('{"checkSteps":false}', false).checkSteps).toBe(false);
  });

  it("remember a theme, accent and background per mode", () => {
    const saved = { mode: "dark", light: look({ accent: "saffron" }), dark: look({ theme: "dracula", background: "#101020" }) };
    expect(readSettings(JSON.stringify(saved), false)).toMatchObject(saved);
  });
});
