/**
 * Every keyboard shortcut in the app, in one table. The global key handler
 * (commands.ts) dispatches from this table and the shortcut sheet is rendered
 * from it, so they cannot drift apart.
 *
 * Key syntax: modifiers joined with "+", then a key. "Mod" is Ctrl (Cmd on
 * macOS). Keys are KeyboardEvent.key values, except punctuation, which has the
 * name of the key it's on: "Minus", "Slash", "Backslash", "Period", "Comma".
 */

export const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Where a binding applies. "line" = a math line, "text" = a text block,
 *  "divider" = a focused divider, "division" = a cell of a division table,
 *  "sketch" = a sketch, "picture" = a picture, "block" = any of those,
 *  "practice" = anywhere while work is covered, "global" = anywhere. */
export type Scope = "global" | "block" | "line" | "text" | "divider" | "division" | "sketch" | "picture" | "practice";

export type CommandId =
  | "line.new"
  | "line.copyDown"
  | "text.math"
  | "line.accept"
  | "line.deleteIfEmpty"
  | "line.synthetic"
  | "line.longDivision"
  | "cell.next"
  | "cell.prev"
  | "cell.back"
  | "nav.up"
  | "nav.down"
  | "item.moveUp"
  | "item.moveDown"
  | "block.moveUp"
  | "block.moveDown"
  | "block.newMath"
  | "block.newText"
  | "block.divider"
  | "block.sketch"
  | "block.picture"
  | "picture.view"
  | "picture.bigger"
  | "picture.smaller"
  | "picture.done"
  | "sketch.pen"
  | "sketch.line"
  | "sketch.dashed"
  | "sketch.extend"
  | "sketch.open"
  | "sketch.point"
  | "sketch.move"
  | "sketch.color"
  | "sketch.label"
  | "sketch.note"
  | "sketch.eraser"
  | "sketch.zoomIn"
  | "sketch.zoomOut"
  | "sketch.zoomHome"
  | "sketch.full"
  | "sketch.exitFull"
  | "sketch.done"
  | "practice.next"
  | "practice.done"
  | "block.delete"
  | "edit.undo"
  | "edit.redo"
  | "app.palette"
  | "app.sidebar"
  | "app.textBigger"
  | "app.textSmaller"
  | "app.shortcuts";

export interface Binding {
  command: CommandId;
  keys: string[];
  scope: Scope;
  group: "Writing" | "Moving around" | "Math" | "Division tables" | "Sketches" | "Pictures" | "Practice" | "App";
  label: string;
  /** Handled inside the math field (e.g. via MathLive's move-out event)
   *  rather than by the global dispatcher; listed for the shortcut sheet. */
  fieldHandled?: boolean;
}

export const KEYMAP: Binding[] = [
  // Writing
  { command: "line.new", keys: ["Enter"], scope: "line", group: "Writing", label: "New line in this block" },
  { command: "line.copyDown", keys: ["Shift+Enter"], scope: "line", group: "Writing", label: "Copy this line down to edit it (on an empty line: copy the one above)" },
  { command: "block.newMath", keys: ["Mod+Enter"], scope: "global", group: "Writing", label: "New math block below" },
  { command: "block.newText", keys: ["Mod+Shift+Enter"], scope: "global", group: "Writing", label: "New text block below" },
  { command: "block.newMath", keys: ["Enter"], scope: "text", group: "Writing", label: "In text: new math block (Shift+Enter for a new paragraph)" },
  { command: "text.math", keys: ["Mod+E"], scope: "text", group: "Writing", label: "In text: math, and back to words (or type $x^2$)" },
  { command: "block.divider", keys: ["Mod+Shift+Minus"], scope: "global", group: "Writing", label: "Insert divider" },
  // Before line.deleteIfEmpty: Backspace steps back through blank cells first.
  { command: "cell.back", keys: ["Backspace"], scope: "division", group: "Division tables", label: "In a blank cell: previous cell" },
  { command: "line.deleteIfEmpty", keys: ["Backspace"], scope: "block", group: "Writing", label: "Delete an empty line, text block, divider, table or sketch, or a picture" },
  { command: "block.delete", keys: ["Mod+Shift+Backspace"], scope: "block", group: "Writing", label: "Delete block" },
  { command: "edit.undo", keys: ["Mod+Z"], scope: "global", group: "Writing", label: "Undo" },
  { command: "edit.redo", keys: ["Mod+Shift+Z", "Mod+Y"], scope: "global", group: "Writing", label: "Redo" },

  // Moving around
  { command: "nav.up", keys: ["ArrowUp"], scope: "block", group: "Moving around", label: "Previous line (at the top edge)", fieldHandled: true },
  { command: "nav.down", keys: ["ArrowDown"], scope: "block", group: "Moving around", label: "Next line (at the bottom edge)", fieldHandled: true },
  { command: "item.moveUp", keys: ["Alt+ArrowUp"], scope: "block", group: "Moving around", label: "Move line up" },
  { command: "item.moveDown", keys: ["Alt+ArrowDown"], scope: "block", group: "Moving around", label: "Move line down" },
  { command: "block.moveUp", keys: ["Alt+Shift+ArrowUp"], scope: "block", group: "Moving around", label: "Move block up" },
  { command: "block.moveDown", keys: ["Alt+Shift+ArrowDown"], scope: "block", group: "Moving around", label: "Move block down" },

  // Math
  { command: "line.accept", keys: ["Tab"], scope: "line", group: "Math", label: "Accept the calculator answer after =" },
  { command: "line.synthetic", keys: ["Mod+Shift+S"], scope: "line", group: "Division tables", label: "Synthetic division table for this line" },
  { command: "line.longDivision", keys: ["Mod+Shift+L"], scope: "line", group: "Division tables", label: "Long division table for this line" },
  { command: "cell.next", keys: ["Space", "Enter", "Tab"], scope: "division", group: "Division tables", label: "Next cell (after the last: new line below)" },
  { command: "cell.prev", keys: ["Shift+Tab"], scope: "division", group: "Division tables", label: "Previous cell" },

  // Sketches
  { command: "block.sketch", keys: ["Mod+Shift+G"], scope: "global", group: "Sketches", label: "New graph below" },
  { command: "sketch.pen", keys: ["P"], scope: "sketch", group: "Sketches", label: "Pen (click for a dot, Shift for a straight line that snaps to points, hold " + (isMac ? "⌘" : "Ctrl") + " to see where you are)" },
  { command: "sketch.line", keys: ["S"], scope: "sketch", group: "Sketches", label: "Straight line" },
  { command: "sketch.dashed", keys: ["D"], scope: "sketch", group: "Sketches", label: "Dashed line, for asymptotes" },
  { command: "sketch.extend", keys: ["X"], scope: "sketch", group: "Sketches", label: "Extend: click a straight line to make it endless, and again to undo that" },
  { command: "sketch.open", keys: ["O"], scope: "sketch", group: "Sketches", label: "Open circle, for holes and endpoints" },
  { command: "sketch.point", keys: ["A"], scope: "sketch", group: "Sketches", label: "Add a point by typing it; it does math too, like 2^3-7, 0" },
  { command: "sketch.move", keys: ["M"], scope: "sketch", group: "Sketches", label: "Move a dot or label, or drag the graph itself (click a dot to type a new place)" },
  { command: "sketch.color", keys: ["1", "2", "3", "4", "5", "6", "7", "0"], scope: "sketch", group: "Sketches", label: "Red, blue, green, yellow, orange, purple, pink, black/white" },
  { command: "sketch.label", keys: ["L"], scope: "sketch", group: "Sketches", label: "Label (click where it goes, then type)" },
  { command: "sketch.note", keys: ["N"], scope: "sketch", group: "Sketches", label: "Sticky note (drag to move, drag the corner to resize)" },
  { command: "sketch.eraser", keys: ["E"], scope: "sketch", group: "Sketches", label: "Eraser" },
  { command: "sketch.zoomIn", keys: ["="], scope: "sketch", group: "Sketches", label: "Zoom in (or scroll up over the graph)" },
  { command: "sketch.zoomOut", keys: ["Minus"], scope: "sketch", group: "Sketches", label: "Zoom out (or scroll down)" },
  { command: "sketch.zoomHome", keys: ["Home"], scope: "sketch", group: "Sketches", label: "Back to the first view" },
  { command: "sketch.full", keys: ["F"], scope: "sketch", group: "Sketches", label: "Open the graph full screen to draw, and back" },
  { command: "sketch.exitFull", keys: ["Escape"], scope: "sketch", group: "Sketches", label: "Leave full screen" },
  { command: "sketch.done", keys: ["Enter"], scope: "sketch", group: "Sketches", label: "Finish typing, or move on to the line below" },

  // Pictures
  { command: "block.picture", keys: ["Mod+Shift+U"], scope: "global", group: "Pictures", label: "Add a picture below (or paste one, or drop it on the page)" },
  { command: "picture.view", keys: ["Space"], scope: "picture", group: "Pictures", label: "View it larger (or double-click it)" },
  { command: "picture.bigger", keys: ["="], scope: "picture", group: "Pictures", label: "Bigger (or drag its corner)" },
  { command: "picture.smaller", keys: ["Minus"], scope: "picture", group: "Pictures", label: "Smaller" },
  { command: "picture.done", keys: ["Enter"], scope: "picture", group: "Pictures", label: "Move on to the line below" },

  // Practice
  { command: "practice.next", keys: ["Space"], scope: "practice", group: "Practice", label: "While the work is covered: show the next step (or click a covered line)" },
  { command: "practice.done", keys: ["Escape"], scope: "practice", group: "Practice", label: "Show the work again and go back to writing" },

  // App
  { command: "app.palette", keys: ["Mod+K"], scope: "global", group: "App", label: "Command palette: pages, settings, export, import" },
  { command: "app.sidebar", keys: ["Mod+Backslash"], scope: "global", group: "App", label: "Toggle sidebar" },
  { command: "app.textBigger", keys: ["Mod+Shift+Period"], scope: "global", group: "App", label: "Bigger text on the page" },
  { command: "app.textSmaller", keys: ["Mod+Shift+Comma"], scope: "global", group: "App", label: "Smaller text on the page" },
  { command: "app.shortcuts", keys: ["Mod+Slash"], scope: "global", group: "App", label: "Show shortcuts" },
];

const SYMBOLS: Record<string, string> = { Minus: "-", Slash: "/", Backslash: "\\", Period: ".", Comma: ",", "=": "=" };
/** What Shift makes of those on a US keyboard. */
const SHIFTED: Record<string, string> = { _: "-", "?": "/", "|": "\\", ">": ".", "<": "," };
const CODES: Record<string, string> = { "=": "Equal" };

/** Whether the event is this key, whatever the layout. What a key writes comes
 *  first (Z is elsewhere on a German keyboard), and where it is only counts if
 *  it writes nothing we know, as on a Russian one, or for the digits on a
 *  French one. */
function isKey(e: KeyboardEvent, key: string): boolean {
  if (key === "Space") return e.code === "Space" || e.key === " ";
  const symbol = SYMBOLS[key];
  if (!symbol && key.length > 1) return e.key === key;
  const wrote = SHIFTED[e.key] ?? e.key;
  if (/^[a-z0-9]$/i.test(wrote) || Object.values(SYMBOLS).includes(wrote)) return wrote.toUpperCase() === (symbol ?? key).toUpperCase();
  return e.code === (symbol ? (CODES[key] ?? key) : `${/\d/.test(key) ? "Digit" : "Key"}${key.toUpperCase()}`);
}

/** True if the event matches one key combo like "Mod+Shift+S". */
export function matches(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.split("+");
  const key = parts.pop()!;
  const mods = new Set(parts);
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (mods.has("Mod") !== mod) return false;
  // Some layouts need Shift to write the symbol at all.
  if (mods.has("Shift") !== e.shiftKey && !(e.shiftKey && e.key === SYMBOLS[key])) return false;
  if (mods.has("Alt") !== e.altKey) return false;
  // The other platform modifier must not be held (e.g. Ctrl on macOS).
  if (isMac ? e.ctrlKey : e.metaKey) return false;
  return isKey(e, key);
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
  Period: ".",
  Comma: ",",
  Backspace: "Backspace",
  Escape: "Esc",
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
