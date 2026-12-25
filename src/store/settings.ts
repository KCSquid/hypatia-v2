import { create } from "zustand";
import { setAngleUnit, setAnswerForm, type AngleUnit, type AnswerForm } from "../math/engine";
import { still } from "../motion";
import { isHex } from "../theme/color";
import { ACCENTS, findTheme, resolveLook, themeTokens, type Look, type Mode } from "../theme/themes";

/** Sizes for what is on the page, in percent. The app around it stays put. */
export const TEXT_SIZES = [85, 100, 115, 130, 150, 175];

export interface Settings {
  mode: Mode;
  /** Each mode keeps its own theme, accent and background. */
  light: Look;
  dark: Look;
  textSize: number;
  angle: AngleUnit;
  /** How the calculator answers after "=". */
  answers: AnswerForm;
  /** As last written on a page, for the next one. */
  name: string;
  /** Marks lines that don't follow from the one above. */
  checkSteps: boolean;
  sidebarOpen: boolean;
  /** Courses folded shut in the sidebar. */
  foldedCourses: string[];
}

const KEY = "hypatia.settings";

const plainLook = (theme: string): Look => ({ theme, accent: null, background: null });

function readLook(saved: unknown, mode: Mode): Look {
  const look = (typeof saved === "object" && saved !== null ? saved : {}) as Partial<Look>;
  return {
    theme: findTheme(look.theme, mode).id,
    accent: isHex(look.accent) || ACCENTS.some((a) => a.id === look.accent) ? look.accent! : null,
    background: isHex(look.background) ? look.background : null,
  };
}

/** Turns whatever was stored into settings. Before themes there was only
 *  `theme: "light" | "dark"`, which is what `mode` is now. */
export function readSettings(raw: string | null, systemDark: boolean): Settings {
  let saved: Partial<Settings> & { theme?: unknown } = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "{}");
    if (typeof parsed === "object" && parsed !== null) saved = parsed;
  } catch {
    // not readable: start from the defaults
  }
  const mode = [saved.mode, saved.theme].find((m) => m === "light" || m === "dark") as Mode | undefined;
  return {
    mode: mode ?? (systemDark ? "dark" : "light"),
    light: readLook(saved.light, "light"),
    dark: readLook(saved.dark, "dark"),
    textSize: TEXT_SIZES.includes(saved.textSize as number) ? saved.textSize! : 100,
    angle: saved.angle === "rad" ? "rad" : "deg",
    answers: saved.answers === "decimal" ? "decimal" : "fraction",
    name: typeof saved.name === "string" ? saved.name : "",
    checkSteps: saved.checkSteps !== false,
    sidebarOpen: typeof saved.sidebarOpen === "boolean" ? saved.sidebarOpen : true,
    foldedCourses: Array.isArray(saved.foldedCourses) ? saved.foldedCourses.filter((c) => typeof c === "string") : [],
  };
}

function load(): Settings {
  const systemDark =
    typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)").matches : true;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // storage unavailable: use the defaults
  }
  return readSettings(raw, systemDark);
}

/** Settings live in memory (and localStorage); nothing reads them from the DB
 *  per keystroke. */
export const useSettings = create<Settings>(() => load());

/** Lets the next change of theme fade. Declared as colours, the tokens
 *  themselves are what moves, so everything drawn with them moves together. */
let fading: ReturnType<typeof setTimeout> | undefined;
let first = true;
function fadeColours(names: string[]) {
  const root = document.documentElement;
  const colours = names.filter((n) => !n.startsWith("--shadow"));
  if (first) {
    first = false;
    for (const name of colours) CSS.registerProperty?.({ name, syntax: "<color>", inherits: true, initialValue: "#888" });
    return;
  }
  if (still()) return;
  root.dataset.recolour = "";
  root.style.transition = colours.map((n) => `${n} 0.45s var(--smooth)`).join();
  clearTimeout(fading);
  fading = setTimeout(() => {
    root.style.transition = "";
    delete root.dataset.recolour;
  }, 500);
}

function apply(s: Settings) {
  setAngleUnit(s.angle);
  setAnswerForm(s.answers);
  if (typeof document === "undefined") return;
  const theme = resolveLook(s[s.mode], s.mode);
  const { style } = document.documentElement;
  const tokens = Object.entries(themeTokens(theme));
  if (tokens.some(([name, value]) => style.getPropertyValue(name) !== value)) fadeColours(tokens.map(([name]) => name));
  for (const [name, value] of tokens) style.setProperty(name, value);
  style.colorScheme = theme.mode;
  style.setProperty("--text-scale", String(s.textSize / 100));
}

apply(useSettings.getState());
useSettings.subscribe((s) => {
  apply(s);
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage unavailable: settings just won't persist
  }
});

export const setMode = (mode: Mode) => useSettings.setState({ mode });
export const toggleMode = () => useSettings.setState((s) => ({ mode: s.mode === "dark" ? "light" : "dark" }));

/** Switches to a theme as it comes, and to its mode. */
export function pickTheme(id: string, mode: Mode): void {
  useSettings.setState({ mode, [mode]: plainLook(id) });
}

const setLook = (patch: Partial<Look>) =>
  useSettings.setState((s) => ({ [s.mode]: { ...s[s.mode], ...patch } }));
/** Null goes back to the theme's own. */
export const setAccent = (accent: string | null) => setLook({ accent });
export const setBackground = (background: string | null) => setLook({ background });

export function stepTextSize(dir: 1 | -1): void {
  useSettings.setState((s) => ({ textSize: TEXT_SIZES[TEXT_SIZES.indexOf(s.textSize) + dir] ?? s.textSize }));
}

export const toggleAngle = () =>
  useSettings.setState((s) => ({ angle: s.angle === "deg" ? "rad" : "deg" }));
export const toggleAnswers = () =>
  useSettings.setState((s) => ({ answers: s.answers === "fraction" ? "decimal" : "fraction" }));
export const rememberName = (name: string) => useSettings.setState({ name });
export const toggleSteps = () => useSettings.setState((s) => ({ checkSteps: !s.checkSteps }));
export const toggleCourse = (course: string) =>
  useSettings.setState(({ foldedCourses: all }) => ({
    foldedCourses: all.includes(course) ? all.filter((c) => c !== course) : [...all, course],
  }));
export const setAngle = (angle: AngleUnit) => useSettings.setState({ angle });
