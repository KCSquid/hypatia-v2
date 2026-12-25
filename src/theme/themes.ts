import type { SketchColor } from "../format/schema";
import { alpha, contrast, ensureContrast, isDark, mix, readableOn } from "./color";

export type Mode = "light" | "dark";
type Inks = Record<Exclude<SketchColor, "ink">, string>;

export interface Theme {
  id: string;
  name: string;
  mode: Mode;
  /** The page. */
  bg: string;
  /** The sidebar and the frame around a full-screen graph. */
  side: string;
  /** Graphs, menus and dialogs. */
  card: string;
  fg: string;
  muted: string;
  accent: string;
  /** Drawing colours. Any a palette doesn't have come from Hypatia's own. */
  inks?: Partial<Inks>;
}

const INKS: Record<Mode, Inks> = {
  light: { red: "#b8433a", blue: "#3f78ae", green: "#5f7f45", yellow: "#b88a1e", orange: "#cf7136", purple: "#7a62a8", pink: "#c46686" },
  dark: { red: "#e88379", blue: "#7fb2e0", green: "#9cc17f", yellow: "#e3bd5c", orange: "#efa06c", purple: "#b6a1e2", pink: "#ec9bb7" },
};

/** Accents that can go with any theme, with a shade for each mode. */
export const ACCENTS = [
  { id: "verdigris", name: "Verdigris", light: "#1f7a72", dark: "#5db5a9" },
  { id: "tyrian", name: "Tyrian purple", light: "#87305f", dark: "#d687b0" },
  { id: "blue", name: "Egyptian blue", light: "#2a4e9e", dark: "#86a6ea" },
  { id: "saffron", name: "Saffron", light: "#d9992b", dark: "#e5af4b" },
] as const;

/** Hypatia's own first, then well-known palettes, light before dark. */
export const THEMES: Theme[] = [
  { id: "hypatia-light", name: "Hypatia", mode: "light", bg: "#f9f9f6", side: "#f2f3ee", card: "#ffffff", fg: "#191c1b", muted: "#626966", accent: "#1f7a72" },
  { id: "papyrus", name: "Papyrus", mode: "light", bg: "#faf5e9", side: "#f3ecdb", card: "#fffdf7", fg: "#2a2318", muted: "#6f6551", accent: "#d9992b" },
  { id: "marble", name: "Marble", mode: "light", bg: "#ffffff", side: "#f4f5f7", card: "#ffffff", fg: "#16181d", muted: "#626874", accent: "#2a4e9e" },
  {
    id: "catppuccin-latte", name: "Catppuccin Latte", mode: "light", bg: "#eff1f5", side: "#e6e9ef", card: "#f8f9fb", fg: "#4c4f69", muted: "#6c6f85", accent: "#8839ef",
    inks: { red: "#d20f39", blue: "#1e66f5", green: "#40a02b", yellow: "#df8e1d", orange: "#fe640b", purple: "#8839ef", pink: "#ea76cb" },
  },
  {
    id: "gruvbox-light", name: "Gruvbox Light", mode: "light", bg: "#fbf1c7", side: "#f2e5bc", card: "#fdf7dc", fg: "#3c3836", muted: "#7c6f64", accent: "#af3a03",
    inks: { red: "#9d0006", blue: "#076678", green: "#79740e", yellow: "#b57614", orange: "#af3a03", purple: "#8f3f71" },
  },
  {
    id: "rose-pine-dawn", name: "Rosé Pine Dawn", mode: "light", bg: "#faf4ed", side: "#f2e9e1", card: "#fffaf3", fg: "#464261", muted: "#797593", accent: "#907aa9",
    inks: { red: "#b4637a", blue: "#286983", yellow: "#ea9d34", purple: "#907aa9", pink: "#d7827e" },
  },
  {
    id: "solarized-light", name: "Solarized Light", mode: "light", bg: "#fdf6e3", side: "#eee8d5", card: "#fffbf0", fg: "#073642", muted: "#586e75", accent: "#268bd2",
    inks: { red: "#dc322f", blue: "#268bd2", green: "#859900", yellow: "#b58900", orange: "#cb4b16", purple: "#6c71c4", pink: "#d33682" },
  },

  { id: "hypatia-dark", name: "Hypatia", mode: "dark", bg: "#1f2221", side: "#191b1a", card: "#282c2a", fg: "#f0f2ee", muted: "#a3aaa6", accent: "#5db5a9" },
  { id: "tyrian", name: "Tyrian", mode: "dark", bg: "#231a21", side: "#1b1419", card: "#2e232b", fg: "#f4ecf1", muted: "#b3a3ae", accent: "#d687b0" },
  { id: "observatory", name: "Observatory", mode: "dark", bg: "#151b2b", side: "#101522", card: "#1e263a", fg: "#e9edf6", muted: "#9ba6bf", accent: "#e5af4b" },
  { id: "obsidian", name: "Obsidian", mode: "dark", bg: "#000000", side: "#0b0c0c", card: "#141615", fg: "#eceeeb", muted: "#9aa09d", accent: "#5db5a9" },
  {
    id: "catppuccin-frappe", name: "Catppuccin Frappé", mode: "dark", bg: "#303446", side: "#292c3c", card: "#3a3f54", fg: "#c6d0f5", muted: "#a5adce", accent: "#ca9ee6",
    inks: { red: "#e78284", blue: "#8caaee", green: "#a6d189", yellow: "#e5c890", orange: "#ef9f76", purple: "#ca9ee6", pink: "#f4b8e4" },
  },
  {
    id: "catppuccin-macchiato", name: "Catppuccin Macchiato", mode: "dark", bg: "#24273a", side: "#1e2030", card: "#2e3248", fg: "#cad3f5", muted: "#a5adcb", accent: "#c6a0f6",
    inks: { red: "#ed8796", blue: "#8aadf4", green: "#a6da95", yellow: "#eed49f", orange: "#f5a97f", purple: "#c6a0f6", pink: "#f5bde6" },
  },
  {
    id: "catppuccin-mocha", name: "Catppuccin Mocha", mode: "dark", bg: "#1e1e2e", side: "#181825", card: "#28283b", fg: "#cdd6f4", muted: "#a6adc8", accent: "#cba6f7",
    inks: { red: "#f38ba8", blue: "#89b4fa", green: "#a6e3a1", yellow: "#f9e2af", orange: "#fab387", purple: "#cba6f7", pink: "#f5c2e7" },
  },
  {
    id: "dracula", name: "Dracula", mode: "dark", bg: "#282a36", side: "#21222c", card: "#343746", fg: "#f8f8f2", muted: "#a9b1cf", accent: "#bd93f9",
    // Dracula has no blue; cyan is its nearest.
    inks: { red: "#ff5555", blue: "#8be9fd", green: "#50fa7b", yellow: "#f1fa8c", orange: "#ffb86c", purple: "#bd93f9", pink: "#ff79c6" },
  },
  {
    id: "gruvbox-dark", name: "Gruvbox Dark", mode: "dark", bg: "#282828", side: "#1d2021", card: "#32302f", fg: "#ebdbb2", muted: "#a89984", accent: "#fe8019",
    inks: { red: "#fb4934", blue: "#83a598", green: "#b8bb26", yellow: "#fabd2f", orange: "#fe8019", purple: "#d3869b" },
  },
  {
    id: "nord", name: "Nord", mode: "dark", bg: "#2e3440", side: "#292e39", card: "#3b4252", fg: "#eceff4", muted: "#b3bccb", accent: "#88c0d0",
    inks: { red: "#bf616a", blue: "#81a1c1", green: "#a3be8c", yellow: "#ebcb8b", orange: "#d08770", purple: "#b48ead" },
  },
  {
    id: "one-dark", name: "One Dark", mode: "dark", bg: "#282c34", side: "#21252b", card: "#323842", fg: "#d7dae0", muted: "#abb2bf", accent: "#61afef",
    inks: { red: "#e06c75", blue: "#61afef", green: "#98c379", yellow: "#e5c07b", orange: "#d19a66", purple: "#c678dd" },
  },
  {
    id: "rose-pine", name: "Rosé Pine", mode: "dark", bg: "#191724", side: "#14121e", card: "#1f1d2e", fg: "#e0def4", muted: "#908caa", accent: "#c4a7e7",
    inks: { red: "#eb6f92", blue: "#9ccfd8", yellow: "#f6c177", purple: "#c4a7e7", pink: "#ebbcba" },
  },
  {
    id: "solarized-dark", name: "Solarized Dark", mode: "dark", bg: "#002b36", side: "#00242e", card: "#073642", fg: "#eee8d5", muted: "#93a1a1", accent: "#2aa198",
    inks: { red: "#dc322f", blue: "#268bd2", green: "#859900", yellow: "#b58900", orange: "#cb4b16", purple: "#6c71c4", pink: "#d33682" },
  },
  {
    id: "tokyo-night", name: "Tokyo Night", mode: "dark", bg: "#1a1b26", side: "#16161e", card: "#24283b", fg: "#c0caf5", muted: "#a9b1d6", accent: "#7aa2f7",
    inks: { red: "#f7768e", blue: "#7aa2f7", green: "#9ece6a", yellow: "#e0af68", orange: "#ff9e64", purple: "#bb9af7" },
  },
];

export const DEFAULT_THEME: Record<Mode, string> = { light: "hypatia-light", dark: "hypatia-dark" };

export const findTheme = (id: unknown, mode: Mode): Theme =>
  THEMES.find((t) => t.id === id && t.mode === mode) ?? THEMES.find((t) => t.id === DEFAULT_THEME[mode])!;

/** What the user picked for one mode. `accent` and `background` replace the
 *  theme's own when set; `accent` is an ACCENTS id or a colour. */
export interface Look {
  theme: string;
  accent: string | null;
  background: string | null;
}

export const accentHex = (accent: string, mode: Mode): string => ACCENTS.find((a) => a.id === accent)?.[mode] ?? accent;

/** The theme with the user's own background and accent put in. A background
 *  that needs the other colour of text gets it. */
export function resolveLook(look: Look, mode: Mode): Theme {
  let theme = findTheme(look.theme, mode);
  if (look.background) {
    const bg = look.background;
    const actual: Mode = isDark(bg) ? "dark" : "light";
    if (actual !== theme.mode) theme = { ...findTheme(null, actual), accent: theme.accent };
    theme = {
      ...theme,
      bg,
      side: actual === "dark" ? mix(bg, "#000000", 0.2) : mix(bg, "#1a2420", 0.035),
      card: mix(bg, "#ffffff", actual === "dark" ? 0.05 : 0.65),
    };
  }
  return look.accent ? { ...theme, accent: accentHex(look.accent, theme.mode) } : theme;
}

/** Every colour the stylesheet uses. Text is nudged where a palette is too
 *  faint to read: 4.5:1 for words, 3:1 for lines and drawings. */
export function themeTokens(t: Theme): Record<string, string> {
  const dark = t.mode === "dark";
  const surfaces = [t.bg, t.side, t.card];
  const active = mix(t.bg, t.fg, dark ? 0.035 : 0.025);
  const words = (c: string, min = 4.5) => ensureContrast(c, [...surfaces, active, mix(t.side, t.fg, 0.08)], min);
  const inks = { ...INKS[t.mode], ...t.inks };
  const danger = words(INKS[t.mode].red);
  const badBg = mix(t.bg, inks.red, dark ? 0.24 : 0.14);
  const accentOn = contrast("#ffffff", t.accent) >= 4 ? "#ffffff" : mix(t.accent, readableOn(t.accent), 0.82);
  return {
    "--bg": t.bg,
    "--side": t.side,
    "--card": t.card,
    "--active": active,
    "--fg": words(t.fg, 7),
    "--muted": words(t.muted),
    "--faint": ensureContrast(mix(t.muted, t.bg, 0.4), surfaces, 3),
    "--line": alpha(t.fg, dark ? 0.14 : 0.13),
    "--tint": alpha(t.fg, 0.08),
    /** The chosen one of two. */
    "--chosen": alpha(t.fg, dark ? 0.09 : 0.055),
    "--accent": t.accent,
    "--on-accent": ensureContrast(accentOn, [t.accent], 4.5),
    /** The accent where it has to be read: answers, the caret, icons. */
    "--strong": words(t.accent),
    "--soft": alpha(t.accent, dark ? 0.2 : 0.14),
    "--danger": danger,
    "--danger-bg": badBg,
    "--on-danger": ensureContrast(danger, [badBg], 4.5),
    "--grid": mix(t.card, t.fg, dark ? 0.07 : 0.085),
    "--axis": ensureContrast(mix(t.muted, t.card, 0.25), [t.card], 3),
    "--glass": alpha(mix(t.card, t.fg, dark ? 0.04 : 0), 0.8),
    "--shadow": dark
      ? "0 8px 28px rgb(0 0 0 / 0.45), 0 1px 4px rgb(0 0 0 / 0.3)"
      : `0 6px 26px ${alpha(t.fg, 0.14)}, 0 1px 4px ${alpha(t.fg, 0.1)}`,
    /** For what lies on the page, or is big enough to stand out by itself. */
    "--shadow-soft": dark ? "0 3px 14px rgb(0 0 0 / 0.2)" : `0 3px 14px ${alpha(t.fg, 0.06)}`,
    ...Object.fromEntries(Object.entries(inks).map(([k, c]) => [`--ink-${k}`, ensureContrast(c, [t.card], 3)])),
  };
}
