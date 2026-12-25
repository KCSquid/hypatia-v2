/**
 * Movement that CSS alone can't do. The curves are springs, written once in
 * styles.css (--smooth settles, --spring goes a touch past and comes back).
 * Everything here does nothing when the system asks for less motion.
 */
import { useLayoutEffect, useRef } from "react";

export const still = (): boolean =>
  typeof matchMedia === "undefined" || matchMedia("(prefers-reduced-motion: reduce)").matches;

const LEAVING_MS = 240;

export function animate(el: Element, from: Keyframe, ms: number, id?: string): void {
  if (still()) return;
  const easing = getComputedStyle(document.documentElement).getPropertyValue("--smooth").trim() || "ease-out";
  el.animate([from, {}], { duration: ms, easing, id });
}

/** Ends whatever is moving the elements around `el`. A graph that fills the
 *  screen is placed by its nearest moving ancestor otherwise. */
export function settle(el: Element | null): void {
  for (let n = el?.parentElement; n && !n.matches(".scroll"); n = n.parentElement) n.getAnimations().forEach((a) => a.cancel());
}

/** Shows `el` leaving, as a lifeless copy. The real one goes at once, so focus
 *  and keys never wait for an animation. */
export function farewell(el: HTMLElement): void {
  if (still()) return;
  const copy = el.cloneNode(true) as HTMLElement;
  for (const n of [copy, ...Array.from(copy.querySelectorAll("[data-target-id]"))]) n.removeAttribute("data-target-id");
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.classList.add("leaving");
  if (el.isConnected && el.matches(".toast")) {
    const r = el.getBoundingClientRect();
    Object.assign(copy.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px` });
  }
  const scrolled = Array.from(el.querySelectorAll("*")).map((n) => n.scrollTop);
  queueMicrotask(() => {
    if (el.isConnected && !el.matches(".sketch")) return; // still there: React's development double run
    document.body.append(copy);
    if (copy.popover) copy.showPopover();
    Array.from(copy.querySelectorAll("*")).forEach((n, i) => scrolled[i] && (n.scrollTop = scrolled[i]));
    setTimeout(() => copy.remove(), LEAVING_MS);
  });
}

/** For the outermost element of something that opens and closes. */
export function useFarewell<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    return () => farewell(el);
  }, []);
  return ref;
}
