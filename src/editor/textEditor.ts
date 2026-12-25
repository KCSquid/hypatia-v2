/**
 * The editor of a text block: an editable element that shows the text of the
 * block (see format/text.ts), one element per line, with math as small islands
 * in it. The text is what counts. Every edit is made to the text, and the lines
 * that differ are shown again. Only while an input method is composing, as
 * phone keyboards always do, does the browser write first and is the text read
 * back from the page.
 *
 * Math opens where it is: the island gets a <math-field> while the caret is in
 * it, and is plain markup otherwise. The arrow keys and Backspace go into it.
 */
import { convertAsciiMathToLatex, convertLatexToMarkup } from "mathlive";
import {
  closeDollars, dollarsToMath, enterInList, indent, lineAt, mathAt, mathToken, parseLine, pieces, replace, stepOut, toggleKind, TOKEN_EXTRA,
  type Edit,
} from "../format/text";
import { replayKeys } from "../commands";
import { beginTransfer, finishTransfer, type Caret, type EditorHandle } from "./focus";
import { createField, type Field } from "./mathField";

/** Invisible, and gives the caret a place beside math at the edge of a line. */
const EDGE = "\u2060";
const bare = (s: string) => s.replace(/[\u200b\u2060]/g, "").replaceAll("\u00a0", " ");
const toLatex = (typed: string) => (typed.includes("\\") ? typed : convertAsciiMathToLatex(typed));

type Where = "start" | "end" | number | { x: number; y: number };

interface TextEditor extends EditorHandle {
  destroy(): void;
}

const pen = document.createElement("canvas").getContext("2d");

/** How far the baseline of a font is under the middle of its row. */
function baseline(font: string): number {
  if (!pen) return 5;
  pen.font = font;
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText("x");
  return (Math.round(up) - Math.round(down)) / 2;
}

export function createTextEditor(root: HTMLElement, id: string, initial: string, onChange: (text: string, from: Caret, ownStep?: boolean) => void): TextEditor {
  let text = initial;
  /** The lines as they are on the page; null for one to be shown again. */
  let shown: (string | null)[] = [];
  let open: { field: Field; island: HTMLElement; start: number } | null = null;
  /** Where the caret was last. */
  let last: Caret = "end";
  let composing = false;
  /** The focus is going from the open math to the text around it. */
  let leaving = false;

  // -------------------------------------------------------------------------
  // Showing the text
  // -------------------------------------------------------------------------

  const islandOf = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(".text-math") ?? null;

  const fill = (island: HTMLElement) => {
    const latex = island.dataset.latex!;
    // LaTeX rendered by MathLive, which escapes it.
    island.innerHTML = convertLatexToMarkup(latex || "\\placeholder{}");
  };

  function makeLine(line: string, old: Element | undefined): HTMLElement {
    const { kind, prefix, indent, marker, body } = parseLine(line);
    const el = document.createElement("div");
    el.className = "text-line";
    el.dataset.kind = kind;
    if (prefix) el.dataset.prefix = prefix;
    if (marker) el.dataset.marker = marker;
    if (indent) el.style.setProperty("--indent", String(indent));
    // Math that was on the line already moves over as it is.
    const had = Array.from(old?.querySelectorAll<HTMLElement>(".text-math") ?? []);
    const all = pieces(body);
    all.forEach((p, i) => {
      if (!p.math) return el.append(p.value);
      if (!all[i - 1] || all[i - 1].math) el.append(EDGE);
      const at = had.findIndex((h) => h.dataset.latex === p.value);
      let island = at < 0 ? null : had.splice(at, 1)[0];
      if (!island) {
        island = document.createElement("span");
        island.className = "text-math";
        island.contentEditable = "false";
        island.dataset.latex = p.value;
        fill(island);
      }
      el.append(island);
      if (!all[i + 1]) el.append(EDGE);
    });
    if (!all.length) el.append(document.createElement("br"));
    return el;
  }

  function render() {
    const lines = text.split("\n");
    if (root.children.length !== shown.length || root.childNodes.length !== shown.length) {
      root.replaceChildren();
      shown = [];
    }
    let top = 0;
    while (top < lines.length && top < shown.length && shown[top] === lines[top]) top++;
    let bottom = 0;
    while (bottom < lines.length - top && bottom < shown.length - top && shown.at(-1 - bottom) === lines.at(-1 - bottom)) bottom++;
    const old = Array.from(root.children).slice(top, shown.length - bottom);
    const after = root.children[shown.length - bottom] ?? null;
    const made = lines.slice(top, lines.length - bottom).map((l, i) => makeLine(l, old[i]));
    for (const el of old) el.remove();
    for (const el of made) root.insertBefore(el, after);
    shown = lines;
    root.toggleAttribute("data-empty", !text);
    for (const el of made) el.querySelectorAll<HTMLElement>(".text-math").forEach(seat);
  }

  /** Gives tall math whole rows of the paper, so that the text stays on the
   *  lines. Fractions reach a little over and under a row, which is fine. Math
   *  that is wider than the page gets smaller, up to a point. */
  function seat(island: HTMLElement) {
    const line = island.parentElement;
    if (!line?.isConnected) return;
    const style = getComputedStyle(line);
    const row = parseFloat(style.lineHeight);
    // A field has some room of its own around the math.
    const inner = (island.firstElementChild?.shadowRoot ?? island).querySelector(".ML__latex") ?? island;
    island.style.margin = "0";
    island.style.fontSize = "";
    const room = line.clientWidth - parseFloat(style.paddingLeft) - 8;
    const { width } = inner.getBoundingClientRect();
    if (width > room) island.style.fontSize = `${1.14 * Math.max(0.65, room / width)}em`;
    const probe = document.createElement("span");
    probe.className = "text-probe";
    island.append(probe); // in it: before it can be on the row above
    const base = probe.getBoundingClientRect().bottom;
    probe.remove();
    const box = island.getBoundingClientRect();
    const math = inner.getBoundingClientRect();
    const above = row / 2 + baseline(style.font);
    const below = row - above;
    const up = base - box.top;
    const down = box.bottom - base;
    // Within the row it stays a pixel short: the text itself makes the row.
    const rows = (over: number) => Math.max(0, Math.ceil(over / row)) * row || -1;
    island.style.marginTop = `${above + rows(base - math.top - above - 3) - up}px`;
    island.style.marginBottom = `${below + rows(math.bottom - base - below - 6) - down}px`;
    // Too wide even so: it takes no more than the row, or it would leave an empty
    // one before it. The text block scrolls.
    if (box.width > room + 8) island.style.marginRight = `${room + 4 - box.width}px`;
  }
  const seatAll = () => root.querySelectorAll<HTMLElement>(".text-math").forEach(seat);

  // -------------------------------------------------------------------------
  // Places in the text and on the page
  // -------------------------------------------------------------------------

  const lengthOf = (node: Node): number => {
    if (node instanceof HTMLElement && node.classList.contains("text-math")) return node.dataset.latex!.length + TOKEN_EXTRA;
    return node instanceof Text ? bare(node.data).length : Array.from(node.childNodes).reduce((n, c) => n + lengthOf(c), 0);
  };

  function readLine(line: Node): string {
    const read = (node: Node): string => {
      if (node instanceof HTMLElement && node.classList.contains("text-math")) return mathToken(node.dataset.latex!);
      return node instanceof Text ? bare(node.data) : Array.from(node.childNodes).map(read).join("");
    };
    return ((line as HTMLElement).dataset?.prefix ?? "") + read(line);
  }

  /** The place in the text of a place on the page. */
  function offsetOf(node: Node, offset: number): number {
    const island = islandOf(node);
    if (island) [node, offset] = [island.parentNode!, Array.from(island.parentNode!.childNodes).indexOf(island)];
    const lines = Array.from(root.childNodes);
    if (node === root) {
      const before = lines.slice(0, offset).map(readLine);
      return offset < lines.length ? before.reduce((n, l) => n + l.length + 1, 0) + prefixOf(lines[offset]).length : text.length;
    }
    let n = node instanceof Text ? bare(node.data.slice(0, offset)).length : Array.from(node.childNodes).slice(0, offset).reduce((s, c) => s + lengthOf(c), 0);
    let at: Node = node;
    while (at.parentNode && at.parentNode !== root) {
      for (let s = at.previousSibling; s; s = s.previousSibling) n += lengthOf(s);
      at = at.parentNode;
    }
    n += prefixOf(at).length;
    for (let s = at.previousSibling; s; s = s.previousSibling) n += readLine(s).length + 1;
    return n;
  }
  const prefixOf = (line: Node) => (line as HTMLElement).dataset?.prefix ?? "";

  /** The place on the page of a place in the text. */
  function placeOf(at: number): [Node, number] {
    let i = 0;
    const lines = text.split("\n");
    while (i < lines.length - 1 && at > lines[i].length) at -= lines[i++].length + 1;
    const line = root.childNodes[i];
    if (!line) return [root, 0];
    at -= prefixOf(line).length;
    const nodes = Array.from(line.childNodes);
    for (let n = 0; n < nodes.length; n++) {
      const node = nodes[n];
      const length = lengthOf(node);
      if (node instanceof Text) {
        if (at <= length) return [node, node.data === EDGE ? 1 : Math.max(0, at)];
      } else if (length && at < length && at > 0) at = length; // never inside math
      at -= length;
    }
    return [line, nodes[0]?.nodeName === "BR" ? 0 : nodes.length];
  }

  function selection(): [number, number] | null {
    const s = getSelection();
    if (!s?.rangeCount || document.activeElement !== root || !root.contains(s.anchorNode)) return null;
    const r = s.getRangeAt(0);
    const from = offsetOf(r.startContainer, r.startOffset);
    return [from, r.collapsed ? from : Math.max(from, offsetOf(r.endContainer, r.endOffset))];
  }

  function setCaret(at: number) {
    const [node, offset] = placeOf(at);
    getSelection()?.collapse(node, offset);
    last = at;
  }

  function focusAt(at: number) {
    root.focus({ preventScroll: true });
    setCaret(at);
  }

  const caret = (): Caret => {
    if (open) return { math: open.start, at: open.field.mf.position };
    return selection()?.[1] ?? last;
  };
  /** The caret or selection, also just after the focus went to a menu. */
  const spot = (): [number, number] => {
    const now = selection();
    if (now) return now;
    const at = typeof last === "number" ? last : typeof last === "object" && "math" in last ? last.math : last === "start" ? 0 : text.length;
    return [Math.min(at, text.length), Math.min(at, text.length)];
  };

  // -------------------------------------------------------------------------
  // Editing
  // -------------------------------------------------------------------------

  /** With `ownStep`, undo takes this back apart from what was typed before. */
  function apply(edit: Edit, ownStep = false) {
    const before = caret();
    text = edit.text;
    render();
    setCaret(edit.at);
    onChange(text, before, ownStep);
  }

  /** Puts in text from the keyboard or the clipboard. */
  function insert(from: number, to: number, what: string) {
    const edit = replace(text, from, to, what);
    apply(edit);
    const math = what.endsWith("$") && closeDollars(edit.text, edit.at, toLatex);
    if (math) apply(math, true); // so undo brings the dollar signs back
  }

  /** Deletes a character on one side of the caret, or goes into math there. */
  function erase(dir: -1 | 1, at: number, range: [number, number] | null) {
    const out = dir === -1 ? stepOut(text, at) : null;
    if (out && at === lineAt(text, at).start + lineAt(text, at).prefix.length) return apply(out);
    const math = mathAt(text, at, dir === -1 ? "ends" : "starts");
    if (math) {
      openMath(math.at, dir === -1 ? "end" : "start");
      open?.field.mf.executeCommand(dir === -1 ? "deleteBackward" : "deleteForward");
      return;
    }
    let [from, to] = range ?? [at, at];
    if (from === to) [from, to] = dir === -1 ? [at - 1, at] : [at, at + 1];
    if (from >= 0 && to <= text.length) apply(replace(text, from, to, ""));
  }

  /** Where a selection starts. With several lines and all of them selected, the
   *  mark of the first line goes too, or an empty heading would stay. */
  const everything = (from: number, to: number) => {
    const first = lineAt(text, 0);
    return from <= first.prefix.length && to === text.length && to > first.end ? 0 : from;
  };

  function onBeforeInput(e: InputEvent) {
    if (islandOf(e.target as Node)) return; // MathLive's own
    if (e.isComposing || composing || e.inputType === "insertCompositionText" || !e.cancelable) return;
    e.preventDefault();
    const sel = selection();
    if (!sel) return;
    const [target] = e.getTargetRanges();
    const range: [number, number] = target ? [offsetOf(target.startContainer, target.startOffset), offsetOf(target.endContainer, target.endOffset)] : sel;
    // Half of some math can't go.
    range[0] = mathAt(text, range[0], "around")?.at ?? range[0];
    const cut = mathAt(text, range[1], "around");
    if (cut) range[1] = cut.at + cut.length;
    range[0] = everything(...range);
    const collapsed = sel[0] === sel[1];
    switch (e.inputType) {
      case "insertText":
      case "insertReplacementText":
      case "insertFromDrop":
      case "insertFromYank":
        insert(...range, bare(e.data ?? e.dataTransfer?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n"));
        break;
      case "insertParagraph":
      case "insertLineBreak":
        apply((e.inputType === "insertParagraph" && enterInList(text, ...sel)) || replace(text, ...sel, "\n"));
        break;
      default:
        if (!e.inputType.startsWith("delete")) return; // bold, the browser's own undo and such
        if (collapsed && e.inputType === "deleteContentBackward") erase(-1, sel[0], range);
        else if (collapsed && e.inputType === "deleteContentForward") erase(1, sel[0], range);
        else if (range[0] < range[1]) apply(replace(text, ...range, ""));
    }
  }

  /** The browser has written something itself. */
  function onInput(e: Event) {
    if (islandOf(e.target as Node)) return;
    const before = last;
    text = Array.from(root.childNodes).map(readLine).join("\n");
    root.toggleAttribute("data-empty", !text);
    const at = selection()?.[1] ?? text.length;
    last = at;
    if (!composing) tidyUp(at);
    onChange(text, before);
  }
  function tidyUp(at: number) {
    shown = [];
    render();
    setCaret(Math.min(at, text.length));
  }
  function onCompositionEnd() {
    composing = false;
    const at = selection()?.[1] ?? text.length;
    text = Array.from(root.childNodes).map(readLine).join("\n");
    tidyUp(at);
    onChange(text, at);
    const math = closeDollars(text, at, toLatex);
    if (math) apply(math, true);
  }

  function onCopy(e: ClipboardEvent) {
    const sel = selection();
    if (!sel || sel[0] === sel[1]) return;
    e.preventDefault();
    const [from, to] = sel;
    const first = lineAt(text, from);
    // A whole line takes its number or dash along.
    const whole = from === first.start + first.prefix.length && to >= first.end;
    e.clipboardData?.setData("text/plain", text.slice(whole ? first.start : from, to));
    if (e.type === "cut") apply(replace(text, everything(from, to), to, ""));
  }
  function onPaste(e: ClipboardEvent) {
    const sel = selection();
    if (!sel) return;
    e.preventDefault();
    const what = bare(e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
    if (!what) return;
    const { start, prefix } = lineAt(text, sel[0]);
    // What is pasted can bring a mark of its own.
    const from = sel[0] === start + prefix.length && parseLine(what.split("\n")[0]).prefix ? start : everything(...sel);
    apply(replace(text, from, sel[1], dollarsToMath(what, toLatex)));
  }

  // -------------------------------------------------------------------------
  // Math
  // -------------------------------------------------------------------------

  function openMath(start: number, at: Where) {
    if (open) leave(1);
    let island: HTMLElement | undefined;
    for (const el of root.querySelectorAll<HTMLElement>(".text-math"))
      if (offsetOf(el.parentNode!, Array.from(el.parentNode!.childNodes).indexOf(el)) === start) island = el;
    if (!island) return;
    const line = island.parentElement!;
    beginTransfer(id);
    island.replaceChildren();
    island.classList.add("open");
    const field = createField(
      island,
      id,
      island.dataset.latex!,
      {
        onInput(latex, from) {
          if (open?.field !== field || latex === island.dataset.latex) return;
          put(latex);
          onChange(text, { math: open.start, at: from });
        },
        onMoveOut: (dir) => leave(dir),
        onEnter: () => leave(1),
        onFocus() {
          // Once MathLive is done with this: the keys may close the field again.
          queueMicrotask(() => {
            const typed = finishTransfer(id);
            if (typed.length) replayKeys(typed);
          });
        },
        onBlur() {
          // Looking at another window is not leaving the math.
          if (open?.field === field && !leaving && document.hasFocus()) shut();
        },
        onPasteLines(latex, rest, from) {
          if (open?.field !== field) return;
          put(latex);
          const end = open.start + latex.length + TOKEN_EXTRA;
          text = replace(text, end, end, rest.map((l) => ` ${mathToken(l)}`).join("")).text;
          onChange(text, { math: open.start, at: from });
          leave(1);
        },
      },
      "text",
    );
    open = { field, island, start };
    shown[Array.from(root.children).indexOf(line)] = null; // to be shown again after
    root.removeAttribute("data-empty");
    field.focus();
    const { mf } = field;
    if (typeof at === "number") mf.position = Math.min(at, mf.lastOffset);
    else if (typeof at === "object") {
      // Once it has been drawn, it can say what is where.
      mf.executeCommand("moveToMathfieldEnd");
      requestAnimationFrame(() => open?.field === field && (mf.position = mf.getOffsetFromPoint(at.x, at.y, { bias: 0 })));
    } else mf.executeCommand(at === "start" ? "moveToMathfieldStart" : "moveToMathfieldEnd");
    requestAnimationFrame(() => island.isConnected && seat(island));
    island.scrollIntoView({ block: "nearest" });
  }

  /** The open math now reads `latex`. */
  function put(latex: string) {
    const { island, start } = open!;
    text = replace(text, start, start + island.dataset.latex!.length + TOKEN_EXTRA, mathToken(latex)).text;
    island.dataset.latex = latex;
    requestAnimationFrame(() => island.isConnected && seat(island));
  }

  /** Turns the open math back into markup, or into nothing if it is empty.
   *  Returns where in the text it starts and ends. */
  function shut(): [number, number] {
    const { field, island, start } = open!;
    field.settle();
    const latex = island.dataset.latex!;
    const before: Caret = { math: start, at: field.mf.position };
    open = null;
    const end = start + latex.length + TOKEN_EXTRA;
    island.classList.remove("open");
    if (latex.trim()) fill(island);
    else text = replace(text, start, end, "").text;
    render();
    last = latex.trim() ? end : start;
    if (!latex.trim()) onChange(text, before);
    return [start, last];
  }

  /** Goes on in the text before or after the open math. */
  function leave(dir: -1 | 1) {
    if (!open) return;
    leaving = true;
    root.focus({ preventScroll: true });
    leaving = false;
    const [from, to] = shut();
    setCaret(dir === -1 ? from : to);
  }

  function math() {
    if (open) return leave(1);
    const [from, to] = spot();
    const inside = mathAt(text, from, "around");
    if (inside) return openMath(inside.at, "end");
    const picked = text.slice(from, to);
    // Only words of one line can become math.
    const latex = picked && !picked.includes("\n") && !pieces(picked).some((p) => p.math) ? toLatex(picked.trim()) : "";
    if (document.activeElement !== root) focusAt(from);
    apply(replace(text, from, latex ? to : from, mathToken(latex)));
    openMath(from, "end");
  }

  // -------------------------------------------------------------------------
  // Keys, pointer and focus
  // -------------------------------------------------------------------------

  function onKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (open) {
      if (e.key === "Backspace" && !open.field.mf.value && !open.field.pending.is()) leave(-1);
      else if (["Enter", "Tab", "Escape", "$"].includes(e.key)) leave(e.key === "Tab" && e.shiftKey ? -1 : 1);
      else return false;
      return true;
    }
    const sel = selection();
    if (!sel) return false;
    const [from, to] = sel;
    let edit: Edit | null = null;
    if (e.key === "Enter" && !e.shiftKey) edit = enterInList(text, from, to);
    else if (e.key === "Tab") edit = indent(text, from, e.shiftKey ? -1 : 1);
    else if (from === to && !e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const left = e.key === "ArrowLeft";
      const piece = mathAt(text, from, left ? "ends" : "starts");
      if (!piece) return false;
      openMath(piece.at, left ? "end" : "start");
      return true;
    }
    if (!edit) return false;
    if (edit.text !== text) apply(edit);
    return true;
  }

  function atEdge(dir: -1 | 1): boolean {
    const s = getSelection();
    if (open || !s?.rangeCount || !s.isCollapsed) return false;
    const r = s.getRangeAt(0);
    const node = r.startContainer;
    const caret = r.getClientRects()[0] ?? (node instanceof Element ? node : node.parentElement!).getBoundingClientRect();
    const all = root.getBoundingClientRect();
    const row = parseFloat(getComputedStyle(root).lineHeight);
    const middle = (caret.top + caret.bottom) / 2;
    return dir === -1 ? middle < all.top + row : middle > all.bottom - row;
  }

  function onPointer(e: MouseEvent) {
    const island = islandOf(e.target as Node);
    if (!island || island === open?.island || e.button) return;
    e.preventDefault();
    const parent = island.parentNode!;
    let start = offsetOf(parent, Array.from(parent.childNodes).indexOf(island));
    const before = text;
    if (open) leave(1);
    // Empty math that closed before it is gone from the text.
    if (text !== before && start > (last as number)) start -= before.length - text.length;
    openMath(start, { x: e.clientX, y: e.clientY });
  }

  const onSelection = () => {
    const sel = !open && !composing && selection();
    if (sel) last = sel[1];
  };
  const onCompositionStart = () => void (composing = true);

  let width = 0;
  const observer = new ResizeObserver(() => {
    const now = root.clientWidth * 1000 + parseFloat(getComputedStyle(root).fontSize);
    if (now === width) return;
    width = now;
    seatAll();
  });

  const listening = new AbortController();
  const { signal } = listening;
  root.addEventListener("beforeinput", onBeforeInput, { signal });
  root.addEventListener("input", onInput, { signal });
  root.addEventListener("compositionstart", onCompositionStart, { signal });
  root.addEventListener("compositionend", onCompositionEnd, { signal });
  root.addEventListener("copy", onCopy, { signal });
  root.addEventListener("cut", onCopy, { signal });
  root.addEventListener("paste", onPaste, { signal });
  root.addEventListener("mousedown", onPointer, { signal });
  document.addEventListener("selectionchange", onSelection, { signal });
  render();
  observer.observe(root);
  // The fonts for math are only fetched when there is some, so it is often
  // measured before it has them.
  document.fonts?.addEventListener("loadingdone", seatAll, { signal });

  return {
    /** Math takes the focus a moment later. */
    get deferred() {
      return open !== null;
    },
    focus(at) {
      if (typeof at === "object" && "math" in at) {
        if (mathAt(text, at.math, "starts")) return openMath(at.math, at.at);
        at = at.math;
      }
      if (open) leave(1);
      const to = at === "start" ? lineAt(text, 0).prefix.length : typeof at === "number" ? Math.min(at, text.length) : text.length;
      focusAt(to);
      const node = placeOf(to)[0];
      (node instanceof Element ? node : node.parentElement)?.scrollIntoView({ block: "nearest" });
    },
    caret,
    isEmpty: () => text === "",
    setValue(value) {
      open = null;
      text = value;
      render();
    },
    type(what) {
      if (open) open.field.type(what);
      else for (const c of what) insert(...spot(), c);
    },
    command(name) {
      if (open) return void open.field.mf.executeCommand(name);
      const [from, to] = spot();
      if (name === "deleteBackward" || name === "deleteForward") {
        if (from < to) apply(replace(text, from, to, ""));
        else erase(name === "deleteBackward" ? -1 : 1, from, null);
        return;
      }
      const { start, end, prefix } = lineAt(text, from);
      const to2 = { moveToPreviousChar: from - 1, moveToNextChar: from + 1, moveToMathfieldStart: start + prefix.length, moveToMathfieldEnd: end }[name];
      setCaret(Math.max(0, Math.min(text.length, to2)));
    },
    pending: {
      is: () => open?.field.pending.is() ?? false,
      accept: () => open?.field.pending.accept(),
      cancel: () => open?.field.pending.cancel(),
    },
    settle: () => open?.field.settle(),
    math,
    toggle(kind) {
      if (open) leave(1);
      const [at] = spot();
      if (document.activeElement !== root) focusAt(at);
      apply(toggleKind(text, at, kind));
    },
    onKey,
    atEdge,
    destroy() {
      open = null;
      observer.disconnect();
      listening.abort();
      root.replaceChildren();
    },
  };
}
