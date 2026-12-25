/** Getting work out of Hypatia: into Word, Google Docs, or anything that takes
 *  a picture. */
import { getEditor, settleEditor } from "./editor/focus";
import { download } from "./files";
import { stopPractice } from "./practice";
import { shootBlock, shootMath, shootPicture } from "./snapshot";
import { slugOf, useNotebook } from "./store/notebook";
import { getPicture } from "./store/pictures";
import { toast } from "./store/ui";
import { toDocx, unwritable, type Shots } from "./word/docx";
import { toMathMl } from "./word/math";

const fail = (what: string) => (e: unknown) => toast(`Couldn't ${what}: ${(e as Error).message}`, { kind: "error" });

/** Where paper is Letter; everywhere else it is A4. */
const usesLetter = () => /-(US|CA|MX|PH|CL|CO|VE)$/i.test(navigator.language) || navigator.language === "en";

async function shots(): Promise<Shots> {
  const page = useNotebook.getState().page!;
  const out: Shots = { blocks: new Map(), math: new Map() };
  for (const latex of unwritable(page)) out.math.set(latex, await shootMath(latex, 15, 3));
  for (const b of page.blocks) {
    const blob = b.kind === "picture" ? await getPicture(b.picture) : null;
    const shot = b.kind === "picture" ? blob && (await shootPicture(blob, b.w, b.h, b.width)) : b.kind === "sketch" || b.kind === "division" ? await shootBlock(b.id) : null;
    if (shot) out.blocks.set(b.id, shot);
  }
  return out;
}

export async function saveAsWord(): Promise<void> {
  stopPractice(); // what is covered couldn't be drawn
  settleEditor();
  const { page } = useNotebook.getState();
  if (!page) return;
  try {
    const data = toDocx(page, await shots(), usesLetter() ? "letter" : "a4");
    download(`${slugOf(page)}.docx`, new Blob([data], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
    toast("Saved as a Word document. For Google Docs, upload it to Drive and open it there.");
  } catch (e) {
    fail("make the Word document")(e);
  }
}

const latexOf = (lineId: string): string => {
  settleEditor();
  const lines = useNotebook.getState().page?.blocks.flatMap((b) => (b.kind === "math" ? b.lines : [])) ?? [];
  return (getEditor(lineId)?.getValue?.() ?? lines.find((l) => l.id === lineId)?.latex ?? "").trim();
};

/** For Google Docs, a message, or anywhere else that takes pictures. */
export async function copyAsPicture(lineId: string): Promise<void> {
  const latex = latexOf(lineId);
  if (!latex) return toast("There is nothing on this line to copy.");
  // The promise goes in as it is: the browser only allows this during a click.
  const png = shootMath(latex, 16, 2).then(({ data }) => new Blob([data as Uint8Array<ArrayBuffer>], { type: "image/png" }));
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    toast("Copied as a picture");
  } catch (e) {
    fail("copy the picture")(e);
  }
}

/** Word makes an equation of MathML that is pasted as text. */
export async function copyForWord(lineId: string): Promise<void> {
  const latex = latexOf(lineId);
  if (!latex) return toast("There is nothing on this line to copy.");
  const mathMl = toMathMl(latex);
  if (!mathMl) return toast("Something on this line can't be a Word equation. Copy it as a picture instead.");
  try {
    await navigator.clipboard.writeText(mathMl);
    toast("Copied. In Word, paste it with Keep Text Only and it becomes an equation.");
  } catch (e) {
    fail("copy the equation")(e);
  }
}
