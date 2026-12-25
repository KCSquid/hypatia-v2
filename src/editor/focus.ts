/**
 * Focus registry. Every focusable editor (math line, text block, divider,
 * title) registers a handle under its id. Focus requests are explicit calls,
 * not props, so asking for the same id twice works, and a request for an
 * element that hasn't mounted yet is applied the moment it registers.
 *
 * Keystrokes typed while focus is moving are recorded and replayed into the
 * destination. This matters because MathLive moves its internal keyboard
 * focus 60 ms after `focus()` is called: without it, "ab⏎cd" typed fast would
 * put "cd" in the previous line.
 */
export type Caret = "start" | "end";

export type SketchTool = "pen" | "line" | "dashed" | "extend" | "open" | "move" | "label" | "note" | "eraser";

export interface EditorHandle {
  focus(at: Caret): void;
  /** True for math fields: focus lands later and the field calls
   *  finishTransfer itself from its focus event. */
  deferred?: boolean;
  /** Math lines only: accept the ghost suggestion. Returns false if none. */
  acceptSuggestion?(): boolean;
  /** Math lines only: the field's live value. */
  getValue?(): string;
  isEmpty(): boolean;
  /** Division tables only: moving between cells. Moves return false when
   *  there is no cell that way. */
  cells?: {
    currentIsBlank(): boolean;
    step(dir: 1 | -1): boolean;
    moveRow(dir: 1 | -1): boolean;
  };
  /** Sketches only. Undo and redo return false when there is nothing left. */
  sketch?: {
    setTool(tool: SketchTool): void;
    /** 0 is black/white, 1 to 7 the colours. */
    setColor(index: number): void;
    /** Opens the box for typing exact coordinates. */
    openPoint(): void;
    /** Enter in the point box. Returns false when it isn't focused. */
    enterPoint(): boolean;
    isFull(): boolean;
    setFull(full: boolean): void;
    zoom(to: "in" | "out" | "home"): void;
    undo(): boolean;
    redo(): boolean;
  };
}

export interface KeyRecord {
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** A new graph opens full screen as soon as it is on the page. */
let openFull: string | null = null;
export const requestFull = (id: string) => void (openFull = id);
export const isFullRequested = (id: string): boolean => openFull === id;
export const clearFullRequest = () => void (openFull = null);

type Replayer = (keys: KeyRecord[]) => void;

const handles = new Map<string, EditorHandle>();
let pending: { id: string; at: Caret } | null = null;
let transfer: { id: string; keys: KeyRecord[]; timer: ReturnType<typeof setTimeout> } | null = null;
let replayer: Replayer = () => {};

/** commands.ts installs the function that replays recorded keys. */
export function setReplayer(fn: Replayer): void {
  replayer = fn;
}

/** Applies the pending focus request if its editor is mounted. Runs as a
 *  microtask, i.e. after React has committed the render caused by the store
 *  update that came with the request. */
function applyPending() {
  if (!pending) return;
  const handle = handles.get(pending.id);
  if (!handle) return;
  const { id, at } = pending;
  pending = null;
  handle.focus(at);
  if (!handle.deferred) {
    const keys = finishTransfer(id);
    if (keys.length) replayer(keys);
  }
}

export function registerEditor(id: string, handle: EditorHandle): () => void {
  handles.set(id, handle);
  if (pending?.id === id) queueMicrotask(applyPending);
  return () => {
    if (handles.get(id) === handle) handles.delete(id);
  };
}

export function getEditor(id: string): EditorHandle | undefined {
  return handles.get(id);
}

/** Where the app itself last sent the focus. */
let intended: string | null = null;
export const isIntendedFocus = (id: string | undefined): boolean => intended === id;
export const intendFocus = (id: string) => void (intended = id);

export function requestFocus(id: string, at: Caret = "end"): void {
  intended = id;
  pending = { id, at };
  if (activeTargetId() !== id) beginTransfer(id);
  queueMicrotask(applyPending);
}

/** Blurs the current element right away and starts recording keys for `id`. */
function beginTransfer(id: string): void {
  if (typeof document === "undefined") return;
  if (transfer) clearTimeout(transfer.timer);
  const prev = document.activeElement as HTMLElement | null;
  if (prev && prev !== document.body) prev.blur();
  transfer = { id, keys: transfer?.keys ?? [], timer: setTimeout(() => (transfer = null), 500) };
}

export function isTransferring(): boolean {
  return transfer !== null;
}

/** Called by the global key handler before anything else. Returns true if
 *  the key was recorded for replay. */
export function captureDuringTransfer(e: KeyboardEvent): boolean {
  if (!transfer) return false;
  if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) return false;
  const { key, code, shiftKey, ctrlKey, altKey, metaKey } = e;
  transfer.keys.push({ key, code, shiftKey, ctrlKey, altKey, metaKey });
  return true;
}

/** Ends the transfer to `id` and returns the keys typed meanwhile. */
export function finishTransfer(id: string): KeyRecord[] {
  if (!transfer || transfer.id !== id) return [];
  clearTimeout(transfer.timer);
  const keys = transfer.keys;
  transfer = null;
  return keys;
}

/** Hands keys that still need replaying to a transfer that started during
 *  the replay (e.g. a replayed Enter created another line). */
export function carryKeys(keys: KeyRecord[]): void {
  if (transfer) transfer.keys.unshift(...keys);
}

/** The target (line / text / divider / title / subtitle) that has focus, from the DOM. */
export function activeTargetId(): string | null {
  if (typeof document === "undefined") return null;
  const el = document.activeElement as HTMLElement | null;
  const host = el?.closest<HTMLElement>("[data-target-id]");
  return host?.dataset.targetId ?? null;
}
