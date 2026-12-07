/**
 * Every keyboard shortcut in the app, in one table. The global key handler
 * (commands.ts) dispatches from this table and the shortcut sheet is rendered
 * from it, so they cannot drift apart.
 *
 * Key syntax: modifiers joined with "+", then a key. "Mod" is Ctrl (Cmd on
 * macOS). Keys are KeyboardEvent.key values, except single letters and
 * punctuation, which are matched by physical key (KeyboardEvent.code) so that
 * Shift doesn't change them: "Minus", "Slash", "Backslash", "S".
 */

/** Where a binding applies. "line" = a math line, "text" = a text block,
 *  "divider" = a focused divider, "block" = any of those three, "global" = anywhere. */
export type Scope = "global" | "block" | "line" | "text" | "divider";

export type CommandId =
  | "line.new"
  | "line.accept"
  | "line.deleteIfEmpty"
  | "line.simplify"
  | "line.expand"
  | "line.factor"
  | "nav.up"
  | "nav.down"
  | "item.moveUp"
  | "item.moveDown"
  | "block.moveUp"
  | "block.moveDown"
  | "block.newMath"
  | "block.newText"
  | "block.divider"
  | "block.delete"
  | "edit.undo"
  | "edit.redo"
  | "app.palette"
  | "app.sidebar"
  | "app.shortcuts";

export interface Binding {
  command: CommandId;
  keys: string[];
  scope: Scope;
  group: "Writing" | "Moving around" | "Math" | "App";
  label: string;
  /** Handled inside the math field (e.g. via MathLive's move-out event)
   *  rather than by the global dispatcher; listed for the shortcut sheet. */
  fieldHandled?: boolean;
}

export const KEYMAP: Binding[] = [
  // Writing
  { command: "line.new", keys: ["Enter"], scope: "line", group: "Writing", label: "New line in this block" },
  { command: "block.newMath", keys: ["Mod+Enter"], scope: "global", group: "Writing", label: "New math block below" },
  { command: "block.newText", keys: ["Mod+Shift+Enter"], scope: "global", group: "Writing", label: "New text block below" },
  { command: "block.newMath", keys: ["Enter"], scope: "text", group: "Writing", label: "In text: new math block (Shift+Enter for a new paragraph)" },
  { command: "block.divider", keys: ["Mod+Shift+Minus"], scope: "global", group: "Writing", label: "Insert divider" },
  { command: "line.deleteIfEmpty", keys: ["Backspace"], scope: "block", group: "Writing", label: "Delete an empty line, text block or divider" },
  { command: "block.delete", keys: ["Mod+Shift+Backspace"], scope: "block", group: "Writing", label: "Delete block" },
  { command: "edit.undo", keys: ["Mod+Z"], scope: "global", group: "Writing", label: "Undo (inside a line: undo typing)" },
  { command: "edit.redo", keys: ["Mod+Shift+Z", "Mod+Y"], scope: "global", group: "Writing", label: "Redo" },

  // Moving around
  { command: "nav.up", keys: ["ArrowUp"], scope: "block", group: "Moving around", label: "Previous line (at the top edge)", fieldHandled: true },
  { command: "nav.down", keys: ["ArrowDown"], scope: "block", group: "Moving around", label: "Next line (at the bottom edge)", fieldHandled: true },
  { command: "item.moveUp", keys: ["Alt+ArrowUp"], scope: "block", group: "Moving around", label: "Move line up" },
  { command: "item.moveDown", keys: ["Alt+ArrowDown"], scope: "block", group: "Moving around", label: "Move line down" },
  { command: "block.moveUp", keys: ["Alt+Shift+ArrowUp"], scope: "block", group: "Moving around", label: "Move block up" },
  { command: "block.moveDown", keys: ["Alt+Shift+ArrowDown"], scope: "block", group: "Moving around", label: "Move block down" },

  // Math
  { command: "line.accept", keys: ["Tab"], scope: "line", group: "Math", label: "Accept the suggested answer" },
  { command: "line.simplify", keys: ["Mod+Shift+S"], scope: "line", group: "Math", label: "Simplify (result goes on a new line)" },
  { command: "line.expand", keys: ["Mod+Shift+E"], scope: "line", group: "Math", label: "Expand" },
  { command: "line.factor", keys: ["Mod+Shift+F"], scope: "line", group: "Math", label: "Factor" },

  // App
  { command: "app.palette", keys: ["Mod+K"], scope: "global", group: "App", label: "Command palette: pages, settings, export, import" },
  { command: "app.sidebar", keys: ["Mod+Backslash"], scope: "global", group: "App", label: "Toggle sidebar" },
  { command: "app.shortcuts", keys: ["Mod+Slash"], scope: "global", group: "App", label: "Show shortcuts" },
];

export const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const CODE_KEYS: Record<string, string> = {
  Minus: "Minus",
  Slash: "Slash",
  Backslash: "Backslash",
};

/** True if the event matches one key combo like "Mod+Shift+S". */
export function matches(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.split("+");
  const key = parts.pop()!;
  const mods = new Set(parts);
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (mods.has("Mod") !== mod) return false;
  if (mods.has("Shift") !== e.shiftKey) return false;
  if (mods.has("Alt") !== e.altKey) return false;
  // The other platform modifier must not be held (e.g. Ctrl on macOS).
  if (isMac ? e.ctrlKey : e.metaKey) return false;
  if (CODE_KEYS[key]) return e.code === key;
  if (key.length === 1) return e.code === `Key${key.toUpperCase()}` || e.key.toUpperCase() === key.toUpperCase();
  return e.key === key;
}

const LABELS: Record<string, string> = {
  Mod: isMac ? "⌘" : "Ctrl",
  Alt: isMac ? "⌥" : "Alt",
  Shift: isMac ? "⇧" : "Shift",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Minus: "-",
  Slash: "/",
  Backslash: "\\",
  Backspace: "Backspace",
};

/** "Mod+Shift+S" → ["Ctrl", "Shift", "S"] for display. */
export function keyLabels(combo: string): string[] {
  return combo.split("+").map((k) => LABELS[k] ?? k);
}

export function bindingFor(command: CommandId): Binding | undefined {
  return KEYMAP.find((b) => b.command === command);
}

export function shortcutText(command: CommandId): string {
  const b = bindingFor(command);
  return b ? keyLabels(b.keys[0]).join(isMac ? "" : "+") : "";
}
