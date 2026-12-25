import { convertLatexToMarkup, MathfieldElement } from "mathlive";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { replayKeys } from "../commands";
import { shortcutText } from "../keymap";
import { suggestCompletion } from "../math/engine";
import { navigate, setLineLatex } from "../store/notebook";
import { useSettings } from "../store/settings";
import { finishTransfer, registerEditor } from "./focus";
import { LineMenu } from "./LineMenu";

MathfieldElement.fontsDirectory = null; // fonts come from mathlive/fonts.css (bundled, offline)
MathfieldElement.soundsDirectory = null;

const SUGGEST_DELAY = 150;

interface Props {
  blockId: string;
  lineId: string;
  /** Read once, on mount. The field is uncontrolled after that. */
  initialLatex: string;
}

/**
 * One line of math. The <math-field> is created imperatively and owned by
 * this component: it is filled from the store once, reports every edit
 * upward, and is never written to from outside except by explicit actions
 * on this very field (accepting a suggestion).
 */
export const MathLine = memo(function MathLine({ blockId, lineId, initialLatex }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<MathfieldElement | null>(null);
  const initial = useRef(initialLatex);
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
    const mf = new MathfieldElement();
    mf.dataset.targetId = lineId;
    mf.setAttribute("aria-label", "Math line");
    mf.setAttribute("placeholder", "\\text{Write math}");
    host.appendChild(mf);
    // Options can only be set once the element is connected.
    mf.mathVirtualKeyboardPolicy = "manual";
    mf.menuItems = [];
    mf.smartFence = true;
    mf.value = initial.current;
    fieldRef.current = mf;

    const onInput = () => {
      const v = mf.value;
      setLineLatex(blockId, lineId, v);
      scheduleSuggestion.current(v);
    };
    const onMoveOut = (e: Event) => {
      const dir = (e as CustomEvent<{ direction: string }>).detail.direction;
      if (dir === "upward" || dir === "backward") {
        e.preventDefault();
        navigate(lineId, -1);
      } else if (dir === "downward" || dir === "forward") {
        e.preventDefault();
        navigate(lineId, 1);
      }
    };
    const onBlur = () => {
      suggestionRef.current = null;
      setSuggestion(null);
    };
    const onFocus = () => {
      const typed = finishTransfer(lineId);
      if (typed.length) replayKeys(typed);
      scheduleSuggestion.current(mf.value);
    };
    mf.addEventListener("input", onInput);
    mf.addEventListener("move-out", onMoveOut);
    mf.addEventListener("blur", onBlur);
    mf.addEventListener("focus", onFocus);

    const unregister = registerEditor(lineId, {
      deferred: true,
      focus(at) {
        mf.focus();
        mf.executeCommand(at === "start" ? "moveToMathfieldStart" : "moveToMathfieldEnd");
      },
      isEmpty: () => mf.value.trim() === "",
      getValue: () => mf.value,
      acceptSuggestion() {
        const s = suggestionRef.current;
        if (!s) return false;
        mf.executeCommand("moveToMathfieldEnd");
        mf.insert(s, { format: "latex", insertionMode: "insertAfter", selectionMode: "after" });
        suggestionRef.current = null;
        setSuggestion(null);
        setLineLatex(blockId, lineId, mf.value);
        return true;
      },
    });

    const t = timer;
    return () => {
      unregister();
      if (t.current) clearTimeout(t.current);
      mf.removeEventListener("input", onInput);
      mf.removeEventListener("move-out", onMoveOut);
      mf.removeEventListener("blur", onBlur);
      mf.removeEventListener("focus", onFocus);
      mf.remove();
      fieldRef.current = null;
    };
  }, [blockId, lineId]);

  // Re-evaluate the ghost when a calculator setting changes.
  useEffect(() => {
    const mf = fieldRef.current;
    if (mf && mf.hasFocus()) scheduleSuggestion.current(mf.value);
  }, [angle, answers]);

  const onRowMouseDown = (e: React.MouseEvent) => {
    // Clicking the empty part of a row puts the caret at the end of the line.
    if (e.target === e.currentTarget) {
      e.preventDefault();
      const mf = fieldRef.current;
      mf?.focus();
      mf?.executeCommand("moveToMathfieldEnd");
    }
  };

  return (
    <div className="line" onMouseDown={onRowMouseDown}>
      <div className="line-field" ref={hostRef} />
      {suggestion && (
        <span
          className="ghost"
          aria-label={`Suggestion: ${suggestion}. Press Tab to accept.`}
          // Rendered by MathLive from LaTeX produced by the compute engine.
          dangerouslySetInnerHTML={{ __html: convertLatexToMarkup(suggestion) }}
        />
      )}
      {suggestion && <kbd aria-hidden="true">{shortcutText("line.accept")}</kbd>}
      <LineMenu blockId={blockId} lineId={lineId} />
    </div>
  );
});
