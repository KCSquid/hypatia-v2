import { create } from "zustand";
import { setAngleUnit, setAnswerForm, type AngleUnit, type AnswerForm } from "../math/engine";

export type Theme = "light" | "dark";

interface Settings {
  theme: Theme;
  angle: AngleUnit;
  /** How the calculator answers after "=". */
  answers: AnswerForm;
  sidebarOpen: boolean;
}

const KEY = "hypatia.settings";

function load(): Settings {
  const systemDark =
    typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)").matches : true;
  const defaults: Settings = { theme: systemDark ? "dark" : "light", angle: "deg", answers: "fraction", sidebarOpen: true };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<Settings>;
    return {
      theme: saved.theme === "light" || saved.theme === "dark" ? saved.theme : defaults.theme,
      angle: saved.angle === "rad" ? "rad" : "deg",
      answers: saved.answers === "decimal" ? "decimal" : "fraction",
      sidebarOpen: typeof saved.sidebarOpen === "boolean" ? saved.sidebarOpen : true,
    };
  } catch {
    return defaults;
  }
}

/** Settings live in memory (and localStorage); nothing reads them from the DB
 *  per keystroke. */
export const useSettings = create<Settings>(() => load());

function apply(s: Settings) {
  setAngleUnit(s.angle);
  setAnswerForm(s.answers);
  if (typeof document !== "undefined") document.documentElement.dataset.theme = s.theme;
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

export const toggleTheme = () =>
  useSettings.setState((s) => ({ theme: s.theme === "dark" ? "light" : "dark" }));
export const toggleAngle = () =>
  useSettings.setState((s) => ({ angle: s.angle === "deg" ? "rad" : "deg" }));
export const toggleAnswers = () =>
  useSettings.setState((s) => ({ answers: s.answers === "fraction" ? "decimal" : "fraction" }));
export const setAngle = (angle: AngleUnit) => useSettings.setState({ angle });
export const toggleSidebar = () => useSettings.setState((s) => ({ sidebarOpen: !s.sidebarOpen }));
