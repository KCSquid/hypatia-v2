import { convertLatexToMarkup } from "mathlive";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { replayKeys } from "../commands";
import { shortcutText } from "../keymap";
import { suggestCompletion } from "../math/engine";
import { addLineAfter, endRun, navigate, pasteLines, setLineLatex } from "../store/notebook";
import { useSettings } from "../store/settings";
import type { Mark } from "../math/steps";
import { toast } from "../store/ui";
import { finishTransfer, registerEditor, type Caret } from "./focus";
import { LineMenu } from "./LineMenu";
import { createField, PLACEHOLDER, type Field } from "./mathField";
import { whenNear } from "./near";
import { startTyping, stopTyping } from "./steps";

const SUGGEST_DELAY = 150;

interface Props {
  blockId: string;
  lineId: string;
  /** Read once, on mount. The field is uncontrolled after that. */
  initialLatex: string;
  mark: Mark;
}

/** What a mark means. It doesn't say what is wrong: finding that is the point. */
const MEANING = {
  step: "This doesn't follow from the line above",
  equal: "Something in this line isn't equal",
};

/** Tells the styles how wide the math is for its text size, so that a line
 *  that is too long for the page gets smaller until it fits. */
function measure(host: HTMLElement) {
  const el = host.firstElementChild;
  const math = (el?.shadowRoot ?? el)?.querySelector(".ML__latex");
  if (!el || !math) return;
  const ems = math.getBoundingClientRect().width / parseFloat(getComputedStyle(el).fontSize);
  if (ems > 0) host.style.setProperty("--ems", (ems + 0.6).toFixed(2));
}

/**
 * One line of math. The <math-field> is created imperatively and owned by
 * this component: it is filled from the store once, reports every edit
 * upward, and is only written to from outside for things that weren't typed
 * in it (undo, accepting a suggestion).
 *
 * A field takes a few milliseconds to make, which adds up on a long page. So
 * a line starts as plain markup that looks the same, and gets its field when
 * it is close to being on screen or takes the focus.
 */
export const MathLine = memo(function MathLine({ blockId, lineId, initialLatex, mark }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<Field | null>(null);
  const initial = useRef(initialLatex);
  const acceptRef = useRef<() => boolean>(() => false);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const suggestionRef = useRef<string | null>(null);
  const angle = useSettings((s) => s.angle);
  const answers = useSettings((s) => s.answers);

  // Debounced, cancellable suggestions: a request counter drops stale results.
  const requestSeq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleSuggestion = useRef((value: string) => {
    const seq = ++requestSeq.current;
    if (timer.current) clearTimeout(timer.current);
    if (!value.trimEnd().endsWith("=")) {
      suggestionRef.current = null;
      setSuggestion(null);
      return;
    }
    timer.current = setTimeout(() => {
      const result = suggestCompletion(value);
      if (seq !== requestSeq.current) return;
      suggestionRef.current = result;
      setSuggestion(result);
    }, SUGGEST_DELAY);
  });

  useLayoutEffect(() => {
    const host = hostRef.current!;
    /** What the line shows. */
    let latex = initial.current;
    let frame = 0;
    const remeasure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure(host)); // after MathLive has drawn it
    };

    const showMarkup = () => {
      const still = document.createElement("div");
      still.className = "line-still";
      // LaTeX rendered by MathLive, which escapes it. An empty line is as tall
      // as the placeholder it will have.
      still.innerHTML = convertLatexToMarkup(latex || PLACEHOLDER);
      still.toggleAttribute("data-empty", !latex);
      host.replaceChildren(still);
      remeasure();
    };

    const field = (): Field => {
      if (fieldRef.current) return fieldRef.current;
      host.replaceChildren();
      const made = createField(host, lineId, latex, {
        onInput(value, from) {
          latex = value;
          startTyping(lineId);
          setLineLatex(blockId, lineId, value, from);
          scheduleSuggestion.current(value);
          remeasure();
        },
        onMoveOut: (dir) => navigate(lineId, dir),
        onFocus() {
          const typed = finishTransfer(lineId);
          if (typed.length) replayKeys(typed);
          scheduleSuggestion.current(made.mf.value);
        },
        onBlur() {
          stopTyping(lineId);
          requestSeq.current++;
          suggestionRef.current = null;
          setSuggestion(null);
        },
        onEnter: () => addLineAfter(blockId, lineId),
        onPasteLines(value, rest, from) {
          latex = value;
          pasteLines(blockId, lineId, value, rest, from);
          remeasure();
        },
      });
      fieldRef.current = made;
      remeasure();
      return made;
    };

    acceptRef.current = () => {
      const { mf } = field();
      // Tab can come before the answer is on the screen.
      const s = suggestionRef.current ?? suggestCompletion(mf.value);
      if (!s) return false;
      requestSeq.current++;
      const from = mf.position;
      mf.executeCommand("moveToMathfieldEnd");
      mf.insert(s, { format: "latex", insertionMode: "insertAfter", selectionMode: "after", silenceNotifications: true });
      suggestionRef.current = null;
      setSuggestion(null);
      latex = mf.value;
      endRun();
      setLineLatex(blockId, lineId, latex, from);
      endRun();
      remeasure();
      return true;
    };

    const place = (at: Caret) => {
      const { mf } = field();
      if (typeof at === "number") mf.position = Math.min(at, mf.lastOffset);
      else mf.executeCommand(at === "start" ? "moveToMathfieldStart" : "moveToMathfieldEnd");
    };

    showMarkup();
    const unregister = registerEditor(lineId, {
      deferred: true,
      focus(at) {
        field().focus();
        place(at);
      },
      isEmpty: () => (fieldRef.current ? !fieldRef.current.pending.is() && fieldRef.current.mf.value.trim() === "" : latex.trim() === ""),
      getValue: () => fieldRef.current?.mf.value ?? latex,
      setValue(value) {
        latex = value;
        if (fieldRef.current) {
          fieldRef.current.setValue(value);
          if (fieldRef.current.mf.hasFocus()) scheduleSuggestion.current(value);
          remeasure();
        } else showMarkup();
      },
      caret: () => fieldRef.current?.mf.position ?? "end",
      type: (text) => field().type(text),
      command: (name) => void field().mf.executeCommand(name),
      pending: {
        is: () => fieldRef.current?.pending.is() ?? false,
        accept: () => fieldRef.current?.pending.accept(),
        cancel: () => fieldRef.current?.pending.cancel(),
      },
      settle: () => fieldRef.current?.settle(),
      acceptSuggestion: () => acceptRef.current(),
    });
    const forget = whenNear(host, field);

    const t = timer;
    return () => {
      forget();
      stopTyping(lineId);
      unregister();
      cancelAnimationFrame(frame);
      if (t.current) clearTimeout(t.current);
      initial.current = latex; // for React's development double run
      host.replaceChildren();
      fieldRef.current = null;
    };
  }, [blockId, lineId]);

  // Re-evaluate the ghost when a calculator setting changes.
  useEffect(() => {
    const mf = fieldRef.current?.mf;
    if (mf?.hasFocus()) scheduleSuggestion.current(mf.value);
  }, [angle, answers]);

  const onRowMouseDown = (e: React.MouseEvent) => {
    // Clicking the empty part of a row puts the caret at the end of the line.
    if (e.target === e.currentTarget) {
      e.preventDefault();
      const line = fieldRef.current;
      line?.focus();
      line?.mf.executeCommand("moveToMathfieldEnd");
    }
  };

  return (
    <div className="line" onMouseDown={onRowMouseDown}>
      {mark && (
        <button
          type="button"
          className="doubt"
          tabIndex={-1}
          title={MEANING[mark]}
          aria-label={MEANING[mark]}
          onMouseDown={(e) => e.preventDefault()}
          // Fingers can't point at it to see what it means.
          onClick={() => toast(`${MEANING[mark]}.`)}
        />
      )}
      <div className="line-field" ref={hostRef} />
      {suggestion && (
        <button
          type="button"
          className="ghost"
          tabIndex={-1}
          aria-label={`Answer: ${suggestion}. Press Tab to accept.`}
          // Keeps the focus in the line.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => acceptRef.current()}
          // Rendered by MathLive from LaTeX produced by the compute engine.
          dangerouslySetInnerHTML={{ __html: convertLatexToMarkup(suggestion) }}
        />
      )}
      {suggestion && <kbd aria-hidden="true">{shortcutText("line.accept")}</kbd>}
      <LineMenu blockId={blockId} lineId={lineId} />
    </div>
  );
});
