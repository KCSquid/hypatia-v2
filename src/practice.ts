/** Practising from a finished page: on a copy without the work, or with the
 *  work covered. */
import { create } from "zustand";
import { settleEditor } from "./editor/focus";
import type { Block } from "./format/schema";
import { coverOf, freshHeader, practiceTitle, questionsOnly, type Cover } from "./questions";
import { addPage, useNotebook } from "./store/notebook";
import { toast } from "./store/ui";

export async function practiceCopy(): Promise<void> {
  settleEditor();
  const { page, pages } = useNotebook.getState();
  if (!page) return;
  const blocks = questionsOnly(page.blocks);
  if (!blocks.some((b) => b.kind !== "divider")) return toast("There is nothing on this page to practise yet.");
  const first = blocks.find((b) => b.kind === "math");
  const { subtitle, course } = page;
  const made = await addPage(
    { title: practiceTitle(page.title, pages.map((p) => p.title)), subtitle, course, header: freshHeader(page.header), blocks },
    first?.kind === "math" ? first.lines[1].id : null,
  );
  if (made) toast("Made a copy with only the questions. The first line of each block counts as the question.", { seconds: 9 });
}

interface Practice {
  /** The page as it was when it was covered; null when nothing is. */
  blocks: Block[] | null;
  cover: Cover;
  shown: ReadonlySet<string>;
  /** The question that something was last shown of. */
  at: number;
}

const OFF: Practice = { blocks: null, cover: { questions: [], asked: new Map() }, shown: new Set(), at: 0 };
export const usePractice = create<Practice>(() => OFF);
export const isPractising = (): boolean => usePractice.getState().blocks !== null;
export const leftOf = ({ cover, shown }: Practice): number => cover.questions.flat().filter((id) => !shown.has(id)).length;

export function startPractice(): void {
  settleEditor();
  const blocks = useNotebook.getState().page?.blocks;
  if (!blocks) return;
  const cover = coverOf(blocks);
  if (!cover.questions.length) return toast("There is no work to cover on this page.");
  usePractice.setState({ ...OFF, blocks, cover }, true);
}
export const stopPractice = () => usePractice.setState(OFF, true);

/** Shows the next step: of the question something is covered of, or else going
 *  on from where you are. */
export function showNext(id?: string): void {
  const { cover, shown, at } = usePractice.getState();
  const { questions } = cover;
  const left = (q: string[]) => q.find((step) => !shown.has(step));
  const from = id === undefined ? at : questions.findIndex((q) => q.includes(id));
  if (from < 0) return;
  for (let n = 0; n < questions.length; n++) {
    const i = (from + n) % questions.length;
    const step = left(questions[i]);
    if (step) return usePractice.setState({ shown: new Set(shown).add(step), at: i });
  }
}
export const showAll = () => usePractice.setState((s) => ({ shown: new Set(s.cover.questions.flat()) }));
export const coverAgain = () => usePractice.setState({ shown: new Set(), at: 0 });

// Any change to the page, or another page, and what is covered isn't right.
useNotebook.subscribe((s) => {
  const { blocks } = usePractice.getState();
  if (blocks && s.page?.blocks !== blocks) stopPractice();
});
