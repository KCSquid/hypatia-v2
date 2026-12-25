/** One observer for every line on the page. */
const waiting = new Map<Element, () => void>();
let observer: IntersectionObserver | null = null;

/** Runs `then` once, when `el` is on screen or about a screen away from it.
 *  Returns a function that calls it off. */
export function whenNear(el: Element, then: () => void): () => void {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const run = e.isIntersecting && waiting.get(e.target);
        if (!run) continue;
        waiting.delete(e.target);
        observer!.unobserve(e.target);
        run();
      }
    },
    // The page scrolls inside this, so the margin has to be around it.
    { root: el.closest(".scroll"), rootMargin: "700px 0px" },
  );
  waiting.set(el, then);
  observer.observe(el);
  return () => {
    waiting.delete(el);
    observer!.unobserve(el);
  };
}
