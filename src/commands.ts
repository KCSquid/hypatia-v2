/**
 * Command implementations and the single global key dispatcher.
 */
import {
  activeTargetId,
  captureDuringTransfer,
  carryKeys,
  getEditor,
  isTransferring,
  setReplayer,
  type EditorHandle,
  type KeyRecord,
  type SketchTool,
} from "./editor/focus";
import type { MathfieldElement, Selector } from "mathlive";
import { KEYMAP, matches, type CommandId, type Scope } from "./keymap";
import type { DivisionBlock } from "./format/schema";
import { parseDivision } from "./math/division";
import * as nb from "./store/notebook";
import { findLine, targets, type Target } from "./store/ops";
import { stepTextSize, toggleSidebar } from "./store/settings";
import { toast, togglePalette, toggleShortcuts, useUI } from "./store/ui";

/** The focused line / text block / divider / table, or null (e.g. in the title). */
export function currentTarget(): Target | null {
  const id = activeTargetId();
  if (!id) return null;
  const page = nb.useNotebook.getState().page;
  if (!page) return null;
  return targets(page.blocks).find((t) => (t.kind === "line" ? t.lineId : t.blockId) === id) ?? null;
}

/** Sets up a blank division table under a line that states the problem. */
export function startDivision(method: DivisionBlock["method"], blockId: string, lineId: string): void {
  const page = nb.useNotebook.getState().page;
  const found = page && findLine(page.blocks, lineId);
  if (!found) return;
  const latex = getEditor(lineId)?.getValue?.() ?? found.block.lines[found.index].latex;
  const problem = parseDivision(latex);
  if (!problem) {
    toast("Write the division on this line first, like (x³ − 8)/(x − 2).");
    return;
  }
  if (method === "synthetic" && problem.divisor.length !== 2) {
    toast("Synthetic division needs a divisor like x − 2. Use long division for this one.");
    return;
  }
  nb.addDivisionAfterLine(blockId, lineId, method, problem);
}

/** Runs a command from a button. The button must not take the focus on
 *  mousedown, so that the command still applies to where the caret is. */
export function runFromButton(command: CommandId): void {
  run(command, { target: currentTarget(), event: new KeyboardEvent("keydown") });
}

const isLabel = (e: KeyboardEvent) => e.target instanceof HTMLInputElement && !!e.target.dataset.labelId;
const isTyping = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
/** Typing in a sketch's note, point or unit box, where undo is the browser's
 *  own. An empty point box counts as the drawing, so a point just added can be
 *  undone. */
const inSketchField = (e: KeyboardEvent) =>
  (e.target instanceof HTMLTextAreaElement && !!e.target.closest(".sketch")) ||
  (e.target instanceof HTMLInputElement && !!e.target.closest(".sketch") && !isLabel(e) && e.target.value !== "");
type SketchEditor = EditorHandle & Required<Pick<EditorHandle, "sketch">>;
/** Drawing keys work only while the graph is open full screen. */
const drawing = (editor: EditorHandle | undefined, e: KeyboardEvent): editor is SketchEditor =>
  !!editor?.sketch?.isFull() && !isTyping(e);

const inHeading = () => ["title", "subtitle"].includes(activeTargetId() ?? "");

type Ctx = { target: Target | null; event: KeyboardEvent };

/** Runs a command. Returns false when it did not apply, so the key falls
 *  through to the focused element (MathLive, the textarea, the browser). */
export function run(command: CommandId, { target, event }: Ctx): boolean {
  const focusId = target ? (target.kind === "line" ? target.lineId : target.blockId) : null;
  const editor = focusId ? getEditor(focusId) : undefined;
  const page = nb.useNotebook.getState().page;
  const lastBlockId = page?.blocks[page.blocks.length - 1]?.id ?? null;

  switch (command) {
    case "line.new":
      if (target?.kind !== "line") return false;
      nb.addLineAfter(target.blockId, target.lineId);
      return true;
    case "line.accept":
      return target?.kind === "line" ? (editor?.acceptSuggestion?.() ?? false) : false;
    case "line.deleteIfEmpty":
      if (!target || !editor?.isEmpty()) return false;
      if (target.kind === "line") nb.deleteLine(target.blockId, target.lineId);
      else nb.deleteBlock(target.blockId, focusId);
      return true;
    case "line.synthetic":
    case "line.longDivision":
      if (target?.kind !== "line") return false;
      startDivision(command === "line.synthetic" ? "synthetic" : "long", target.blockId, target.lineId);
      return true;
    case "cell.next":
      if (target?.kind !== "division") return false;
      if (!editor?.cells?.step(1)) nb.continueBelow(target.blockId);
      return true;
    case "cell.prev":
      return editor?.cells?.step(-1) ?? false;
    case "cell.back":
      return editor?.cells?.currentIsBlank() ? editor.cells.step(-1) : false;
    case "nav.up":
    case "nav.down": {
      if (!target || target.kind === "line") return false;
      if (editor?.sketch?.isFull()) return false; // the page is hidden behind it
      const up = command === "nav.up";
      if (target.kind === "text") {
        const ta = event.target as HTMLTextAreaElement;
        const atEdge = up
          ? ta.selectionStart === 0 && ta.selectionEnd === 0
          : ta.selectionStart === ta.value.length;
        if (!atEdge) return false;
      }
      if (editor?.cells?.moveRow(up ? -1 : 1)) return true;
      nb.navigate(target.blockId, up ? -1 : 1);
      return true;
    }
    case "item.moveUp":
    case "item.moveDown": {
      const dir = command === "item.moveUp" ? -1 : 1;
      if (!target) return false;
      if (target.kind === "line") nb.moveLine(target.blockId, target.lineId, dir);
      else nb.moveBlock(target.blockId, dir, focusId);
      return true;
    }
    case "block.moveUp":
    case "block.moveDown":
      if (!target) return false;
      nb.moveBlock(target.blockId, command === "block.moveUp" ? -1 : 1, focusId);
      return true;
    case "block.newMath":
      if (target?.kind === "text" && event.shiftKey) return false; // Shift+Enter: newline in text
      nb.addBlockAfter(target?.blockId ?? lastBlockId, "math", focusId);
      return true;
    case "block.newText":
      nb.addBlockAfter(target?.blockId ?? lastBlockId, "text", focusId);
      return true;
    case "block.divider":
      nb.addBlockAfter(target?.blockId ?? lastBlockId, "divider", focusId);
      return true;
    case "block.sketch":
      nb.addSketch(target);
      return true;
    case "sketch.pen":
    case "sketch.line":
    case "sketch.dashed":
    case "sketch.extend":
    case "sketch.open":
    case "sketch.move":
    case "sketch.label":
    case "sketch.note":
    case "sketch.eraser":
      if (!drawing(editor, event)) return false;
      editor.sketch.setTool(command.slice(7) as SketchTool);
      return true;
    case "sketch.point":
      if (!drawing(editor, event)) return false;
      editor.sketch.openPoint();
      return true;
    case "sketch.color":
      if (!drawing(editor, event)) return false;
      editor.sketch.setColor(Number(event.key));
      return true;
    case "sketch.zoomIn":
    case "sketch.zoomOut":
    case "sketch.zoomHome":
      if (!drawing(editor, event)) return false;
      editor.sketch.zoom(command === "sketch.zoomIn" ? "in" : command === "sketch.zoomOut" ? "out" : "home");
      return true;
    case "sketch.full":
      if (!editor?.sketch || isTyping(event)) return false;
      editor.sketch.setFull(!editor.sketch.isFull());
      return true;
    case "sketch.exitFull":
      // Esc in a box only leaves the box.
      if (!editor?.sketch?.isFull() || isTyping(event)) return false;
      editor.sketch.setFull(false);
      return true;
    case "sketch.done":
      if (target?.kind !== "sketch") return false;
      if (event.target instanceof HTMLTextAreaElement) return false; // a new line in a note
      if (editor?.sketch?.enterPoint()) return true;
      if (event.target instanceof HTMLInputElement) editor?.focus("end");
      else if (editor?.sketch?.isFull()) editor.sketch.setFull(false);
      else nb.continueBelow(target.blockId);
      return true;
    case "block.delete":
      if (!target) return false;
      nb.deleteBlock(target.blockId, focusId);
      return true;
    case "edit.undo": {
      // Typing and drawing undo belong to the editor; structural undo to the page.
      const s = nb.useNotebook.getState();
      const inEditor = !!target || inHeading();
      if (inSketchField(event)) return false;
      if (!isLabel(event) && editor?.sketch?.undo()) return true;
      if (inEditor && s.lastEdit !== "structure") return false;
      return nb.undo();
    }
    case "edit.redo": {
      const s = nb.useNotebook.getState();
      const inEditor = !!target || inHeading();
      if (inSketchField(event)) return false;
      if (!isLabel(event) && editor?.sketch?.redo()) return true;
      if (inEditor && s.lastEdit !== "structure") return false;
      return nb.redo();
    }
    case "app.palette":
      togglePalette();
      return true;
    case "app.sidebar":
      toggleSidebar();
      return true;
    case "app.textBigger":
    case "app.textSmaller":
      stepTextSize(command === "app.textBigger" ? 1 : -1);
      return true;
    case "app.shortcuts":
      toggleShortcuts();
      return true;
  }
}

function scopeMatches(scope: Scope, target: Target | null): boolean {
  switch (scope) {
    case "global":
      return true;
    case "block":
      return target !== null;
    case "line":
      return target?.kind === "line";
    case "text":
      return target?.kind === "text";
    case "divider":
    case "division":
    case "sketch":
      return target?.kind === scope;
  }
}

/** The one keydown handler for the whole app (capture phase, so it runs
 *  before MathLive's own handlers). */
export function handleKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return;
  if (captureDuringTransfer(event)) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  const ui = useUI.getState();
  const modalOpen = ui.palette || ui.shortcuts || ui.themes;
  const target = modalOpen ? null : currentTarget();

  // Most specific scope first, so e.g. Enter in a text block beats nothing.
  const candidates = KEYMAP.filter(
    (b) => (!modalOpen || b.command.startsWith("app.")) && scopeMatches(b.scope, target),
  ).sort((a, b) => Number(a.scope === "global") - Number(b.scope === "global"));

  for (const b of candidates) {
    if (b.fieldHandled && target?.kind === "line") continue;
    if (!b.keys.some((k) => matches(event, k))) continue;
    if (run(b.command, { target, event })) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
  }
}

const EDIT_KEYS: Record<string, Selector> = {
  Backspace: "deleteBackward",
  Delete: "deleteForward",
  ArrowLeft: "moveToPreviousChar",
  ArrowRight: "moveToNextChar",
  Home: "moveToMathfieldStart",
  End: "moveToMathfieldEnd",
};

/** Inserts typed text into whatever editor has focus. */
function insertText(text: string) {
  const el = document.activeElement as (HTMLElement & { executeCommand?: MathfieldElement["executeCommand"] }) | null;
  if (!el || !text) return;
  if (el.tagName === "MATH-FIELD" && el.executeCommand) el.executeCommand(["typedText", text]);
  else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    // execCommand keeps native undo and fires a normal input event.
    document.execCommand("insertText", false, text);
  }
}

/** Replays keys typed while focus was moving (see focus.ts): text is
 *  inserted as typed text, shortcuts run as commands. */
export function replayKeys(keys: KeyRecord[]): void {
  let text = "";
  const flushText = () => {
    insertText(text);
    text = "";
  };
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const plain = !k.ctrlKey && !k.metaKey && !k.altKey;
    if (plain && k.key.length === 1) {
      text += k.key;
      continue;
    }
    flushText();
    const el = document.activeElement ?? document.body;
    const event = new KeyboardEvent("keydown", { ...k, bubbles: true, cancelable: true });
    Object.defineProperty(event, "target", { value: el });
    handleKeyDown(event);
    if (event.defaultPrevented) {
      // The command moved focus again (e.g. Enter made a new line): the
      // remaining keys belong to the next editor.
      if (isTransferring()) {
        carryKeys(keys.slice(i + 1));
        return;
      }
      continue;
    }
    const mf = el as HTMLElement & { executeCommand?: MathfieldElement["executeCommand"] };
    if (plain && EDIT_KEYS[k.key] && mf.tagName === "MATH-FIELD") mf.executeCommand?.(EDIT_KEYS[k.key]);
  }
  flushText();
}

setReplayer(replayKeys);

export function reportError(message: string) {
  toast(message, { kind: "error" });
}
