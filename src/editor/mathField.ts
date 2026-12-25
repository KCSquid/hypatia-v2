/**
 * Everything that depends on how MathLive behaves: making a <math-field>, and
 * the places where it needs a hand. MathLine.tsx decides when there is one.
 */
import { convertAsciiMathToLatex, MathfieldElement } from "mathlive";
import { onTouch } from "./touch";

MathfieldElement.fontsDirectory = null; // fonts come from mathlive/fonts.css (bundled, offline)
MathfieldElement.soundsDirectory = null;

export const PLACEHOLDER = "\\text{Write math}";

export interface FieldEvents {
  /** The math changed; `from` is where the caret was before. */
  onInput(latex: string, from: number): void;
  onMoveOut(dir: -1 | 1): void;
  onFocus(): void;
  onBlur(): void;
  /** Enter on the on-screen keyboard. A real one never gets this far. */
  onEnter(): void;
  /** Several lines were pasted. The first is in the field already. */
  onPasteLines(latex: string, rest: string[], from: number): void;
}

/** Words that come up between the math. MathLive would make "for x" into
 *  "f ∨ x" and "since" into "sin ce". */
const WORDS = ["for", "or", "and", "if", "then", "when", "where", "since", "because", "let", "factor", "expand", "simplify", "solve", "check"];
let shortcuts: MathfieldElement["inlineShortcuts"] | null = null;

/** Set again whenever the field is moved on the page: MathLive makes a new
 *  one inside the element then, and forgets some of these. */
function configure(mf: MathfieldElement) {
  mf.mathVirtualKeyboardPolicy = onTouch() ? "auto" : "manual";
  mf.menuItems = [];
  mf.smartFence = true;
  if (!shortcuts) {
    // The words are for onInlineShortcut, which is only asked for what isn't here.
    const own = Object.entries(mf.inlineShortcuts).filter(([typed]) => !WORDS.includes(typed));
    shortcuts = { ...Object.fromEntries(own), therefore: "\\therefore" };
  }
  mf.inlineShortcuts = shortcuts;
}

/** MathLive makes room for its keyboard; this keeps the line you are on in view. */
if (typeof window !== "undefined" && window.mathVirtualKeyboard)
  window.mathVirtualKeyboard.addEventListener("geometrychange", () => {
    requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: "nearest" }));
  });

/** One piece of the math, as MathLive keeps it. Not part of its public API,
 *  which is why its version is pinned. */
interface Atom {
  parentBranch?: unknown;
  hasNoSiblings: boolean;
  parent?: { type: string };
}

const modelOf = (mf: MathfieldElement) =>
  (mf as unknown as { _mathfield?: { model: { mode: string; at(i: number): Atom | undefined } } })._mathfield?.model;
const atomAt = (mf: MathfieldElement) => modelOf(mf)?.at(mf.position);

/** MathLive takes the focus from the field that had it. If that one was removed
 *  or moved while the window wasn't active, it never noticed losing it, and
 *  MathLive crashes on what is left of it. */
function forgetRemoved(mf: MathfieldElement) {
  const inner = (mf as unknown as { _mathfield?: object })._mathfield;
  const all = inner?.constructor as { _globallyFocusedMathfield?: { element?: unknown } } | undefined;
  if (all?._globallyFocusedMathfield && !all._globallyFocusedMathfield.element) all._globallyFocusedMathfield = undefined;
}

/** Where MathLive jumps back to the base line after the first digit. */
function inEmptyExponent(mf: MathfieldElement): boolean {
  const atom = atomAt(mf);
  return (
    atom?.parentBranch === "superscript" &&
    atom.hasNoSiblings &&
    !["mop", "operator", "extensible-symbol"].includes(atom.parent?.type ?? "")
  );
}

/** The lines of pasted text, as LaTeX; null if it is one formula. */
export function pastedLines(text: string): string[] | null {
  if (text.includes("\\begin")) return null;
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^\$+|\$+$|\\\\$/g, "").trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  return lines.map((l) => (/\\[a-zA-Z]|[_^]\{/.test(l) ? l.replace(/(^|[^\\])&/g, "$1") : convertAsciiMathToLatex(l)));
}

/** A field for a line of its own, or for math in a text. */
export function createField(host: HTMLElement, id: string, latex: string, events: FieldEvents, where: "line" | "text" = "line") {
  const mf = new MathfieldElement();
  mf.dataset.targetId = id;
  mf.setAttribute("aria-label", where === "line" ? "Math line" : "Math in the text");
  mf.setAttribute("placeholder", where === "line" ? PLACEHOLDER : "\\text{math}");
  if (where === "text") mf.setAttribute("default-mode", "inline-math");
  host.appendChild(mf);
  // Options can only be set once the element is connected, so also setUp().

  /** Where the caret was before the change that is being made. */
  let from: number | null = null;
  let last = 0;
  /** Where the caret landed after jumping out of an exponent. */
  let leap: number | null = null;
  let leaping = false;
  let inserting = false;
  /** Where the caret is right after a word, which brings its own space. */
  let afterWord: number | null = null;
  let typedWord = false;

  /** MathLive says that something changed a moment later, so this can come
   *  first when there is a hurry. The store ignores what it knows already. */
  const report = () => {
    const before = from ?? last;
    from = null;
    last = mf.position;
    events.onInput(mf.value, before);
  };

  const pending = {
    is: () => mf.mode === "latex",
    accept() {
      mf.executeCommand(["complete", "accept-all"]);
      // Only the backslash was there.
      if (mf.position > 0 && mf.getValue(mf.position - 1, mf.position).trim() === "\\") mf.executeCommand("deleteBackward");
      report();
    },
    cancel: () => void mf.executeCommand(["complete", "reject"]),
  };

  const onBeforeInput = (e: InputEvent) => {
    if (e.inputType === "insertLineBreak" || e.data === "insertLineBreak") {
      e.preventDefault();
      events.onEnter();
      return;
    }
    if (inserting) return;
    from ??= mf.position;
    leaping = false;
    afterWord = null;
    if (!/^\d$/.test(e.data ?? "")) {
      leap = null;
      return;
    }
    if (leap === null || mf.position !== leap) {
      leaping = inEmptyExponent(mf);
      return;
    }
    // Another digit right after x² means x²³: it goes into the exponent.
    e.preventDefault();
    inserting = true;
    mf.executeCommand("moveToPreviousChar");
    mf.executeCommand(["typedText", e.data!]);
    mf.executeCommand("moveAfterParent");
    inserting = false;
    leap = mf.position;
  };
  const onSelection = () => {
    if (leaping && atomAt(mf)?.parentBranch !== "superscript") {
      leaping = false;
      leap = mf.position;
    }
    if (typedWord) {
      typedWord = false;
      afterWord = mf.position;
      // Not with mf.mode: that forgets what was typed, and "for" can still
      // become "therefore".
      const model = modelOf(mf);
      if (model?.mode === "text") model.mode = "math";
    }
    if (from === null) last = mf.position;
  };
  /** After a word the math goes on. MathLive would take the space people type
   *  there as the start of more text. */
  const isSpaceAfterWord = (key: string) => {
    const it = key === " " && afterWord !== null && afterWord === mf.position;
    if (it) afterWord = null;
    return it;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.ctrlKey && !e.altKey && !e.metaKey && isSpaceAfterWord(e.key)) {
      e.preventDefault();
      e.stopPropagation();
    }
    // Moving the caret by hand ends the exponent.
    if (e.key.length > 1 && !["Shift", "Control", "Alt", "Meta"].includes(e.key)) leap = null;
  };
  const onPointerDown = () => void (leap = null);
  const onMoveOut = (e: Event) => {
    const { direction } = (e as CustomEvent<{ direction: string }>).detail;
    e.preventDefault();
    events.onMoveOut(direction === "upward" || direction === "backward" ? -1 : 1);
  };
  const onBlur = () => {
    leap = null;
    // Looking at another window is not leaving the line.
    if (pending.is() && document.hasFocus()) pending.accept();
    events.onBlur();
  };
  const onPaste = (e: ClipboardEvent) => {
    if (pending.is()) return;
    const lines = pastedLines(e.clipboardData?.getData("text/plain") ?? "");
    if (!lines) return;
    e.preventDefault();
    e.stopPropagation();
    const before = mf.position;
    mf.insert(lines[0], { format: "latex", insertionMode: "replaceSelection", selectionMode: "after", silenceNotifications: true });
    from = null;
    events.onPasteLines(mf.value, lines.slice(1), before);
  };
  const setUp = () => {
    configure(mf);
    mf.onInlineShortcut = (_, typed) => {
      if (!WORDS.includes(typed)) return "";
      from ??= mf.position;
      typedWord = true;
      const first = mf.position < typed.length;
      return `\\text{${first ? "" : " "}${typed} }`;
    };
  };
  let mounted = false;
  const onMount = () => {
    if (mounted) setUp();
    mounted = true;
  };

  setUp();
  mf.value = latex;
  last = mf.position;

  mf.addEventListener("focus", () => forgetRemoved(mf), { capture: true });
  // It opens with the focus. Once closed, a tap brings it back.
  mf.addEventListener("click", () => {
    if (onTouch() && mf.hasFocus()) window.mathVirtualKeyboard.show({ animate: true });
  });
  mf.addEventListener("beforeinput", onBeforeInput);
  mf.addEventListener("input", report);
  mf.addEventListener("selection-change", onSelection);
  mf.addEventListener("keydown", onKeyDown, { capture: true });
  mf.addEventListener("pointerdown", onPointerDown, { capture: true });
  mf.addEventListener("move-out", onMoveOut);
  mf.addEventListener("focus", events.onFocus);
  mf.addEventListener("blur", onBlur);
  mf.addEventListener("paste", onPaste, { capture: true });
  mf.addEventListener("mount", onMount);

  return {
    mf,
    pending,
    settle: () => (pending.is() ? pending.accept() : report()),
    /** Goes the way real keys go, so that "sin", "/" and "\\" mean what they
     *  do when typed. The events stay inside the field. */
    type(text: string) {
      const sink = mf.shadowRoot?.querySelector("[part~=keyboard-sink]");
      if (!sink) return void mf.executeCommand(["typedText", text]);
      for (const c of text) {
        if (isSpaceAfterWord(c)) continue;
        const key = new KeyboardEvent("keydown", { key: c, cancelable: true });
        if (sink.dispatchEvent(key)) sink.dispatchEvent(new InputEvent("input", { data: c, inputType: "insertText", cancelable: true }));
      }
    },
    focus() {
      forgetRemoved(mf);
      mf.focus();
    },
    setValue(value: string) {
      mf.setValue(value, { silenceNotifications: true });
      leap = from = null;
      last = mf.position;
    },
  };
}

export type Field = ReturnType<typeof createField>;
