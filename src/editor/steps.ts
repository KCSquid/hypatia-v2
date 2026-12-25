/**
 * When steps are checked: once you leave a line, never while you are typing in
 * it. The rules are in math/steps.ts.
 */
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import type { Line } from "../format/schema";
import { checkSteps, type Mark } from "../math/steps";
import { useSettings } from "../store/settings";

/** The line that has been typed in and not been left since. */
const useTyping = create<{ lineId: string | null }>(() => ({ lineId: null }));
export const startTyping = (lineId: string) => {
  if (useTyping.getState().lineId !== lineId) useTyping.setState({ lineId });
};
export const stopTyping = (lineId: string) => {
  if (useTyping.getState().lineId === lineId) useTyping.setState({ lineId: null });
};

/** A few milliseconds at a time, so a long page still opens at once and typing
 *  never waits. */
const SLICE = 10;
const waiting = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
function work() {
  const end = performance.now() + SLICE;
  for (const job of waiting) {
    waiting.delete(job);
    job();
    if (performance.now() > end) break;
  }
  timer = waiting.size ? setTimeout(work, 25) : undefined;
}
function soon(job: () => void): () => void {
  waiting.add(job);
  timer ??= setTimeout(work, 25);
  return () => void waiting.delete(job);
}

/** The mark of each line of a block. */
export function useSteps(lines: Line[]): (line: Line) => Mark {
  const on = useSettings((s) => s.checkSteps);
  const typing = useTyping((s) => lines.some((l) => l.id === s.lineId));
  // Kept with what the line said, so a mark goes as soon as the line changes.
  const [marks, setMarks] = useState<Record<string, { mark: Mark; latex: string }>>({});

  const cancel = useRef(() => {});
  useEffect(() => () => cancel.current(), []);
  useEffect(() => {
    // What was to be checked still is when you type on in the next line.
    if (!on || typing) return;
    cancel.current();
    cancel.current = soon(() => {
      const found = checkSteps(lines.map((l) => l.latex));
      const now = Object.fromEntries(lines.flatMap((l, i) => (found[i] ? [[l.id, { mark: found[i], latex: l.latex }]] : [])));
      setMarks((old) => (JSON.stringify(old) === JSON.stringify(now) ? old : now));
    });
  }, [lines, on, typing]);

  return (line) => (on && marks[line.id]?.latex === line.latex ? marks[line.id].mark : null);
}
