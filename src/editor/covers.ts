import { useLayoutEffect, type RefObject } from "react";
import { convertLatexToMarkup } from "mathlive";
import { animate } from "../motion";
import { showNext, usePractice } from "../practice";

/** Covers the lines of the page. It is done to the elements themselves: they
 *  are editors, which stay as they are underneath and can't be used meanwhile. */
export function useCovers(ref: RefObject<HTMLElement | null>) {
  const blocks = usePractice((s) => s.blocks);
  const cover = usePractice((s) => s.cover);

  useLayoutEffect(() => {
    const page = ref.current;
    if (!page || !blocks) return;
    const covered = new Map<string, HTMLElement>();
    const lines = [...page.querySelectorAll<HTMLElement>(".blocks > .block:not(.leaving) > .line:not(.leaving)")];
    const ids = blocks.flatMap((b) => (b.kind === "math" ? b.lines.map((l) => l.id) : [b.id]));
    const steps = new Set(cover.questions.flat());
    const uncover = (el: HTMLElement) => {
      delete el.dataset.covered;
      el.querySelector(":scope > .asked")?.remove();
    };
    const putOn = (id: string, el: HTMLElement) => {
      const start = cover.asked.get(id);
      el.dataset.covered = start === undefined ? "all" : "end";
      covered.set(id, el);
      if (start === undefined) return;
      const asked = document.createElement("div");
      asked.className = "asked";
      // LaTeX rendered by MathLive, which escapes it.
      asked.innerHTML = convertLatexToMarkup(start);
      el.append(asked);
      el.style.setProperty("--asked", `${asked.offsetWidth}px`);
    };

    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    page.dataset.practice = "";
    const setInert = (on: boolean) => lines.forEach((el) => (el.inert = on));
    setInert(true);
    lines.forEach((el, i) => steps.has(ids[i]) && putOn(ids[i], el));
    // An editor that is printed while it is inert takes no typing in Chrome
    // after that, not even when it isn't inert any more.
    const beforePrint = () => setInert(false);
    const afterPrint = () => setInert(true);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    const byId = new Map(lines.map((el, i) => [ids[i], el]));

    const stopListening = usePractice.subscribe(({ shown }) => {
      const news = [...covered].filter(([id]) => shown.has(id));
      for (const [id, el] of news) {
        covered.delete(id);
        uncover(el);
        for (const child of el.children) animate(child as HTMLElement, { opacity: 0, translate: "0 -6px" }, 380);
      }
      if (news.length === 1) news[0][1].scrollIntoView({ block: "nearest", behavior: "smooth" });
      for (const id of steps) if (!shown.has(id) && !covered.has(id)) putOn(id, byId.get(id)!);
    });
    // What is inert gets no clicks of its own; the page gets them instead.
    const onClick = (e: MouseEvent) => {
      for (const [id, el] of covered) {
        const box = el.getBoundingClientRect();
        if (e.clientY >= box.top && e.clientY < box.bottom && e.clientX >= box.left && e.clientX < box.right) return showNext(id);
      }
    };
    page.addEventListener("click", onClick);
    return () => {
      stopListening();
      page.removeEventListener("click", onClick);
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
      delete page.dataset.practice;
      setInert(false);
      lines.forEach(uncover);
    };
  }, [ref, blocks, cover]);
}
