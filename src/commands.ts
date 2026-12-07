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
  type KeyRecord,
} from "./editor/focus";
import type { MathfieldElement, Selector } from "mathlive";
import { KEYMAP, matches, type CommandId, type Scope } from "./keymap";
import { transformLatex, type TransformOp } from "./math/engine";
import * as nb from "./store/notebook";
import { findLine, targets, type Target } from "./store/ops";
import { toggleSidebar } from "./store/settings";
import { flash, toast, togglePalette, toggleShortcuts, useUI } from "./store/ui";

/** The focused line / text block / divider, or null (e.g. in the title). */
export function currentTarget(): Target | null {
  const id = activeTargetId();
  if (!id) return null;
  const page = nb.useNotebook.getState().page;
  if (!page) return null;
  return targets(page.blocks).find((t) => (t.kind === "line" ? t.lineId : t.blockId) === id) ?? null;
}

const OP_LABEL: Record<TransformOp, [string, string]> = {
  simplify: ["simplified", "simplify"],
  expand: ["expanded", "expand"],
  factor: ["factored", "factor"],
};

/** Simplify / expand / factor a line; the result goes on a new line below. */
export function runTransform(op: TransformOp, blockId: string, lineId: string): void {
  const page = nb.useNotebook.getState().page;
  if (!page) return;
  const found = findLine(page.blocks, lineId);
  if (!found) return;
  const latex = getEditor(lineId)?.getValue?.() ?? found.block.lines[found.index].latex;
  const result = transformLatex(op, latex);
  if (!result.ok) {
    flash(lineId, `can't ${OP_LABEL[op][1]} this`);
    return;
  }
  if (!result.changed) {
    flash(lineId, "no change");
    return;
  }
  const id = nb.addLineAfter(blockId, lineId, result.latex);
  flash(id, OP_LABEL[op][0]);
}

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
    case "line.simplify":
    case "line.expand":
    case "line.factor":
      if (target?.kind !== "line") return false;
      runTransform(command.slice(5) as TransformOp, target.blockId, target.lineId);
      return true;
    case "nav.up":
    case "nav.down": {
      if (!target || target.kind === "line") return false;
      const up = command === "nav.up";
      if (target.kind === "text") {
        const ta = event.target as HTMLTextAreaElement;
        const atEdge = up
          ? ta.selectionStart === 0 && ta.selectionEnd === 0
          : ta.selectionStart === ta.value.length;
        if (!atEdge) return false;
      }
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
    case "block.delete":
      if (!target) return false;
      nb.deleteBlock(target.blockId, focusId);
      return true;
    case "edit.undo": {
      // Typing undo belongs to the field; structural undo to the page.
      const s = nb.useNotebook.getState();
      const inEditor = !!target || activeTargetId() === "title";
      if (inEditor && s.lastEdit !== "structure") return false;
      return nb.undo();
    }
    case "edit.redo": {
      const s = nb.useNotebook.getState();
      const inEditor = !!target || activeTargetId() === "title";
      if (inEditor && s.lastEdit !== "structure") return false;
      return nb.redo();
    }
    case "app.palette":
      togglePalette();
      return true;
    case "app.sidebar":
      toggleSidebar();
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
      return target?.kind === "divider";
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
  const modalOpen = ui.palette || ui.shortcuts;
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
