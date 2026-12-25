import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { still } from "../motion";
import { between, type View } from "./view";

const MS = 480;
/** The same settling spring as --smooth. */
const spring = (t: number) => 1 - (1 + 9 * t) * Math.exp(-9 * t);

/** Zoom buttons and keys move a sketch's view there smoothly. The wheel and
 *  dragging set it directly, since they are already smooth. */
export function useGlidingView(view: View, setView: (v: View) => void) {
  const now = useRef(view);
  const glide = useRef<{ to: View; frame: number } | null>(null);
  useLayoutEffect(() => {
    now.current = view;
  });

  const stopGlide = useCallback(() => {
    if (glide.current) cancelAnimationFrame(glide.current.frame);
    glide.current = null;
  }, []);
  useEffect(() => stopGlide, [stopGlide]);

  /** `next` gets where the view is heading, so quick presses add up. */
  const glideTo = useCallback(
    (next: (v: View) => View) => {
      const from = now.current;
      const to = next(glide.current?.to ?? from);
      stopGlide();
      if (still()) return setView(to);
      const start = performance.now();
      const step = (time: number) => {
        const t = Math.max(0, (time - start) / MS);
        if (t >= 1) {
          glide.current = null;
          return setView(to);
        }
        setView(between(from, to, spring(t)));
        glide.current = { to, frame: requestAnimationFrame(step) };
      };
      glide.current = { to, frame: requestAnimationFrame(step) };
    },
    [setView, stopGlide],
  );
  return { glideTo, stopGlide };
}
