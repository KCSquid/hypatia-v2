/**
 * What on a page is a question, and what is the work on it. For practising: a
 * copy has only the questions, and the work can be covered.
 *
 * The first line of a piece of working is its question. Text, pictures and
 * dividers are part of the question too; tables and graphs are work. Where that
 * can't be told for sure, a copy keeps the line, because a question that is
 * missing is worse than an answer too many, and the cover hides it, because it
 * is one click away.
 */
import { newId, type Block, type Line, type MathBlock, type PageHeader } from "./format/schema";
import { parseLine } from "./format/text";
import { asked, continues, questionLines } from "./math/steps";

const isWork = (b: Block | undefined): boolean => b?.kind === "math" || b?.kind === "division" || b?.kind === "sketch";
const isDrawn = (b: Block): boolean => b.kind === "sketch" && b.strokes.length + b.labels.length + (b.notes?.length ?? 0) > 0;
const isBlank = (l: Line): boolean => !l.latex.trim();
/** A table or graph that was added in the middle of working cuts its block in
 *  two, so the lines under it can be more of the same. */
const cutBy = (blocks: Block[], i: number): Block | null => {
  const [above, before] = [blocks[i - 1], blocks[i - 2]];
  return (above?.kind === "division" || above?.kind === "sketch") && before?.kind === "math" ? above : null;
};

/** Pages of blocks with only the questions, and room to write under each. */
export function questionsOnly(blocks: Block[]): Block[] {
  const out: Block[] = [];
  blocks.forEach((b, i) => {
    const fresh = { ...b, id: newId() };
    switch (fresh.kind) {
      case "math": {
        const starts = questionLines(fresh.lines.map((l) => l.latex));
        const cut = cutBy(blocks, i);
        const above = blocks[i - 2];
        if (cut && above.kind === "math" && starts.length && above.lines.some((l) => continues(l.latex, fresh.lines[starts[0]].latex, cut.kind === "division"))) starts.shift();
        starts.forEach((at, n) => {
          const question = fresh.lines[at].latex;
          const block: MathBlock = { id: newId(), kind: "math", lines: [{ id: newId(), latex: asked(question) ?? question }, { id: newId(), latex: "" }] };
          if (!n && b.newPage) block.newPage = true;
          out.push(block);
        });
        break;
      }
      case "division":
        // One that belongs to a line above is work, to be set up again.
        if (blocks[i - 1]?.kind !== "math") out.push({ ...fresh, cells: {} });
        break;
      case "sketch":
        out.push({ ...fresh, strokes: [], labels: [], notes: undefined });
        break;
      default:
        out.push(fresh);
    }
  });
  return out;
}

/** The covered things, by line or block id. */
export interface Cover {
  /** What is uncovered one by one, for each question that has any. */
  questions: string[][];
  /** Lines of which only the end is covered, and the start of those. */
  asked: Map<string, string>;
}

export function coverOf(blocks: Block[]): Cover {
  const questions: string[][] = [[]];
  const starts = new Map<string, string>();
  const step = (id: string) => questions[questions.length - 1].push(id);
  blocks.forEach((b, i) => {
    switch (b.kind) {
      case "math": {
        const first = new Set(questionLines(b.lines.map((l) => l.latex)));
        const cut = cutBy(blocks, i);
        b.lines.forEach((l, n) => {
          if (isBlank(l)) return;
          const isFirst = first.has(n) && !(cut && n === Math.min(...first));
          if (!isFirst) return step(l.id);
          questions.push([]);
          const start = asked(l.latex);
          if (start === null) return;
          starts.set(l.id, start);
          step(l.id);
        });
        break;
      }
      case "division":
        // Without a line above, the question is in the table.
        if (blocks[i - 1]?.kind === "math") step(b.id);
        break;
      case "sketch":
        if (isDrawn(b)) step(b.id);
        break;
      case "text": {
        // "So the garden is 3 m wide." What is worked on comes before work.
        const next = blocks[i + 1];
        const conclusion = isWork(blocks[i - 1]) && (!next || next.kind === "divider") && !/^(h1|h2|ol)$/.test(parseLine(b.text.split("\n")[0]).kind);
        if (conclusion && b.text.trim()) step(b.id);
        else questions.push([]);
        break;
      }
      default:
        questions.push([]);
    }
  });
  return { questions: questions.filter((q) => q.length), asked: starts };
}

/** "Ch. 4" → "Ch. 4 (practice)", and from there "(practice 2)" and so on. */
export function practiceTitle(title: string, taken: string[]): string {
  const base = title.replace(/\s*\(practice(?: \d+)?\)$/, "") || "Untitled";
  for (let n = 1; ; n++) {
    const name = `${base} (practice${n > 1 ? ` ${n}` : ""})`;
    if (!taken.includes(name)) return name;
  }
}

export const freshHeader = (header: PageHeader | undefined): PageHeader | undefined =>
  header && { ...header, date: new Date().toLocaleDateString(undefined, { dateStyle: "long" }) };
