/**
 * The notebook store: the single source of truth for the open page.
 *
 * Rules:
 * - Every change goes through an action here. Nothing else writes to the DB.
 * - Actions always build on the store's *current* state, never on a snapshot
 *   captured by a component.
 * - Editors are uncontrolled: they report text upward, and this store never
 *   pushes text back into a field the user is typing in. When a line must show
 *   something else (undo, or a change made in another tab) its editor is given
 *   the new value; opening a page bumps `epoch`, which remounts them all.
 * - Everything that changes the page is one step in one history, typing
 *   included, so undo always takes back the last thing that was done.
 * - The open page is saved ~500 ms after the last change, and right away on
 *   page switch and when the tab is hidden or closed. A page with changes that
 *   can't be saved is never swapped for another one.
 */
import { create } from "zustand";
import { exportAll, exportPage, migrate, MigrationError, picturesIn, withFreshIds } from "../format/migrate";
import { SQUARE } from "../editor/strokes";
import { newId, pageSchema, type Block, type DivisionBlock, type Filing, type Line, type Page, type PageHeader, type PictureBlock, type SketchBlock, type SketchDrawing } from "../format/schema";
import { activeTargetId, getEditor, requestFocus, requestFull, settleEditor, type Caret } from "../editor/focus";
import { db, loadAllPages } from "./db";
import * as ops from "./ops";
import { packPictures, unpackPictures } from "./pictures";
import { toast } from "./ui";

export interface PageMeta {
  id: string;
  title: string;
  subtitle?: string;
  course?: string;
  pinned?: boolean;
  updatedAt: number;
}

export type SaveStatus = "saved" | "saving" | "unsaved" | "error";

/** What undo brings back. */
type Doc = Pick<Page, "title" | "subtitle" | "header" | "blocks">;

interface Place {
  id: string;
  at: Caret;
}

interface Step {
  /** The page on the other side of this step: before it in `undo`, after it in
   *  `redo`. */
  doc: Doc;
  /** Where the caret was before the change, and where the change left it. */
  before: Place | null;
  after: Place | null;
  /** The line, block or heading whose contents changed; null when blocks or
   *  lines were added, moved or deleted. */
  target: string | null;
}

interface NotebookState {
  ready: boolean;
  pages: PageMeta[];
  page: Page | null;
  epoch: number;
  undo: Step[];
  redo: Step[];
  saveStatus: SaveStatus;
}

const EMPTY: NotebookState = {
  ready: false,
  pages: [],
  page: null,
  epoch: 0,
  undo: [],
  redo: [],
  saveStatus: "saved",
};

export const useNotebook = create<NotebookState>(() => EMPTY);

const get = () => useNotebook.getState();
const set = useNotebook.setState;

const UNDO_LIMIT = 200;
const SAVE_DELAY = 500;
const RETRY_DELAY = 5000;
const LAST_PAGE_KEY = "hypatia.lastPage";

const sortMeta = (pages: PageMeta[]) => [...pages].sort((a, b) => b.updatedAt - a.updatedAt);
const metaOf = (p: Page): PageMeta => ({
  id: p.id,
  title: p.title,
  subtitle: p.subtitle,
  course: p.course,
  pinned: p.pinned,
  updatedAt: p.updatedAt,
});
/** The list with these pages in it, new or changed. */
const withMeta = (metas: PageMeta[]) => {
  const ids = new Set(metas.map((m) => m.id));
  return sortMeta([...metas, ...get().pages.filter((p) => !ids.has(p.id))]);
};
const nameOf = (p: { title: string }) => p.title || "Untitled";

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** Counts changes to the open page; `savedSeq` is how far the DB has got. */
let changeSeq = 0;
let savedSeq = 0;
/** The save that is running. Its result says whether everything is saved. */
let writing: Promise<boolean> | null = null;
/** True from a failed save until one succeeds. */
let failing = false;
/** `updatedAt` of the open page as this tab last loaded or saved it. Another
 *  value in the DB means that another tab wrote the page since. */
let base = 0;
/** The same for a save made while the tab was closing. */
let lastWords = 0;
/** What another tab says it saved the open page as. */
let heard: number | null = null;
/** A page being deleted, which must not be saved again. */
let doomed: string | null = null;
let askedToPersist = false;

function scheduleSave(delay = SAVE_DELAY) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flush(), delay);
}

function changed() {
  changeSeq++;
  if (!failing && get().saveStatus !== "unsaved") set({ saveStatus: "unsaved" });
  scheduleSave();
}

/** Saves the open page now if it has unsaved changes, with any made in the
 *  meantime. Always writes the store's current page, so it can never save
 *  stale data. Resolves to false if it couldn't be saved. */
export function flush(): Promise<boolean> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  writing ??= write().finally(() => {
    writing = null;
    if (hasUnsavedChanges() && !saveTimer) scheduleSave();
  });
  return writing;
}

async function write(): Promise<boolean> {
  while (hasUnsavedChanges()) {
    const { page } = get();
    const seq = changeSeq;
    if (!page || page.id === doomed) return true;
    if (!failing) set({ saveStatus: "saving" });
    try {
      const other = await save(page);
      if (other) {
        set({ pages: withMeta([metaOf(other)]) });
        toast(`This page was also changed in another tab. That version is kept as “${other.title}”.`);
      }
      announce([page, ...(other ? [other] : [])]);
    } catch (e) {
      set({ saveStatus: "error" });
      if (!failing) toast(`Couldn't save: ${(e as Error).message}. Trying again every few seconds.`, { kind: "error" });
      failing = true;
      scheduleSave(RETRY_DELAY);
      return false;
    }
    savedSeq = Math.max(savedSeq, seq);
    base = page.updatedAt;
    heard = null;
    failing = false;
    askToPersist();
  }
  if (get().saveStatus !== "saved") set({ saveStatus: "saved" });
  return true;
}

/** Writes a page. If another tab wrote it since this one last did, that
 *  version is kept as a page of its own, which is returned. */
function save(page: Page): Promise<Page | null> {
  return db.transaction("rw", db.pages, async () => {
    const stored = await db.pages.get(page.id);
    let other: Page | null = null;
    if (stored && stored.updatedAt !== base && stored.updatedAt !== lastWords) {
      const theirs = pageSchema.safeParse(stored);
      if (theirs.success && contents(theirs.data) !== contents(page)) {
        other = withFreshIds({ ...theirs.data, title: `${nameOf(theirs.data)} (other version)` });
        await db.pages.put(other);
      }
    }
    // Where a page is filed is only ever changed by filePages.
    await db.pages.put(stored ? { ...page, course: stored.course, pinned: stored.pinned } : page);
    return other;
  });
}

/** For when the tab closes: there is no time to read what is stored first, so
 *  this only writes. */
export function flushNow(): void {
  settleEditor();
  let { page } = get();
  if (!page || !hasUnsavedChanges() || page.id === doomed) return;
  const seq = changeSeq;
  const clash = heard !== null && heard !== base;
  if (clash) page = withFreshIds({ ...page, title: `${nameOf(page)} (other version)` });
  else lastWords = page.updatedAt;
  const written = page;
  void db.pages.put(written).then(
    () => {
      savedSeq = Math.max(savedSeq, seq);
      announce([written]);
    },
    () => {},
  );
}

export function hasUnsavedChanges(): boolean {
  return changeSeq !== savedSeq;
}

/** Asks the browser not to clear the notebook when the disk gets full. */
function askToPersist() {
  if (askedToPersist || typeof navigator === "undefined" || !navigator.storage?.persist) return;
  askedToPersist = true;
  void navigator.storage.persisted().then((already) => already || navigator.storage.persist()).catch(() => {});
}

/** What is on a page, for telling whether two are the same. Leaves out ids,
 *  dates, where it is filed and where a graph was last looked at. */
function contents(page: Page): string {
  return JSON.stringify([page.title, page.subtitle ?? "", page.header, page.blocks], (key, value: unknown) =>
    key === "id" || key === "view" ? undefined : value,
  );
}

// ---------------------------------------------------------------------------
// Other tabs
// ---------------------------------------------------------------------------

type News =
  | { type: "saved"; pages: PageMeta[] }
  | { type: "filed"; ids: string[]; filing: Filing }
  | { type: "deleted"; id: string };

let channel: BroadcastChannel | null = null;

/** Keeps this tab up to date with what others save, and them with this one. */
export function connectTabs(to: BroadcastChannel): void {
  channel = to;
  to.onmessage = (e: MessageEvent<News>) => void hear(e.data);
}

const announce = (pages: Page[]) => channel?.postMessage({ type: "saved", pages: pages.map(metaOf) } satisfies News);

async function hear(news: News) {
  const { ready, page } = get();
  if (!ready) return;
  if (news.type === "filed") refile(news.ids, news.filing);
  else if (news.type === "saved") {
    set({ pages: withMeta(news.pages) });
    const mine = news.pages.find((p) => p.id === page?.id);
    if (!mine || mine.updatedAt === base) return;
    heard = mine.updatedAt;
    await adopt(mine.id);
  } else if (page?.id !== news.id) set({ pages: get().pages.filter((p) => p.id !== news.id) });
  else if (!hasUnsavedChanges()) {
    // With changes of its own, this tab's next save brings the page back.
    const next = await pageAfter(news.id);
    if (get().page?.id !== news.id || hasUnsavedChanges()) return;
    set({ pages: withMeta([metaOf(next)]).filter((p) => p.id !== news.id) });
    show(next);
    toast(`“${nameOf(page)}” was deleted in another tab.`);
  }
}

/** Shows what another tab wrote on the open page, unless there are changes
 *  here too: those are sorted out when they are saved. */
async function adopt(id: string) {
  const theirs = await db.pages.get(id);
  const { page } = get();
  if (!theirs || page?.id !== id || hasUnsavedChanges()) return;
  endRun();
  base = theirs.updatedAt;
  heard = null;
  const next = { ...theirs, blocks: keepViews(theirs.blocks) };
  set({ page: next, undo: [], redo: [] });
  refill(page.blocks, next.blocks);
}

// ---------------------------------------------------------------------------
// Changing the page
// ---------------------------------------------------------------------------

/** Puts changes on the open page and has them saved. */
function put(patch: Partial<Doc>, more: Partial<NotebookState> = {}) {
  const page: Page = { ...get().page!, ...patch, updatedAt: Date.now() };
  set({ page, pages: bumpMeta(page), ...more });
  changed();
}

const docOf = ({ title, subtitle, header, blocks }: Page): Doc => ({ title, subtitle, header, blocks });
const push = (step: Step) => ({ undo: [...get().undo, step].slice(-UNDO_LIMIT), redo: [] });

/** Adds, moves or deletes lines or blocks. Returns whether anything changed. */
function change(fn: (blocks: Block[]) => Block[], from: Place | string | null): boolean {
  const { page } = get();
  if (!page) return false;
  const blocks = fn(page.blocks);
  if (blocks === page.blocks) return false;
  endRun();
  const before = typeof from === "string" ? { id: from, at: getEditor(from)?.caret?.() ?? "end" } : from;
  put({ blocks }, push({ doc: docOf(page), before, after: null, target: null }));
  return true;
}

/** Typing in one place counts as one step until you pause, go on for long, or
 *  switch between writing and deleting. */
const RUN_PAUSE = 600;
const RUN_LENGTH = 4000;
let run: { key: string; growing: boolean; start: number; last: number } | null = null;

/** The next change of text starts a step of its own. */
export function endRun(): void {
  run = null;
}

/** Changes what is written somewhere. `key` tells apart fields that share a
 *  focus target; `from` is where the caret was. */
function typed(patch: Partial<Doc>, growing: boolean, target: string, from: Caret = "end", key = target) {
  const { page, undo } = get();
  if (!page) return;
  const now = Date.now();
  const top = undo[undo.length - 1];
  const after = { id: target, at: getEditor(target)?.caret?.() ?? "end" };
  if (top && run?.key === key && run.growing === growing && now - run.last < RUN_PAUSE && now - run.start < RUN_LENGTH) {
    run.last = now;
    put(patch, { undo: [...undo.slice(0, -1), { ...top, after }], redo: [] });
  } else {
    run = { key, growing, start: now, last: now };
    put(patch, push({ doc: docOf(page), before: { id: target, at: from }, after, target }));
  }
}

function bumpMeta(page: Page): PageMeta[] {
  const pages = get().pages;
  const first = pages[0];
  // Fast path for typing: the open page is already first, just patch it.
  if (first?.id === page.id) {
    if (first.title === page.title && first.subtitle === page.subtitle && first.updatedAt === page.updatedAt) return pages;
    return [metaOf(page), ...pages.slice(1)];
  }
  return withMeta([metaOf(page)]);
}

const blocks = () => get().page?.blocks ?? [];
const blockOf = <K extends Block["kind"]>(id: string, kind: K) =>
  blocks().find((b): b is Extract<Block, { kind: K }> => b.id === id && b.kind === kind);

/** Moves the caret to where a change leaves it, and has redo do the same. */
function land(id: string | null | undefined, at: Caret = "end", didChange = true) {
  if (!id) return;
  const { undo } = get();
  const top = undo[undo.length - 1];
  if (didChange && top) set({ undo: [...undo.slice(0, -1), { ...top, after: { id, at } }] });
  requestFocus(id, at);
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

export function setLineLatex(blockId: string, lineId: string, latex: string, from?: Caret) {
  const old = blockOf(blockId, "math")?.lines.find((l) => l.id === lineId)?.latex;
  if (old === undefined || old === latex) return;
  typed({ blocks: ops.setLineLatex(blocks(), blockId, lineId, latex) }, latex.length >= old.length, lineId, from);
}

export function setText(blockId: string, text: string, from?: Caret) {
  const old = blockOf(blockId, "text")?.text;
  if (old === undefined || old === text) return;
  typed({ blocks: ops.setText(blocks(), blockId, text) }, text.length >= old.length, blockId, from);
}

export function setCell(blockId: string, key: string, value: string) {
  const table = blockOf(blockId, "division");
  const old = table?.cells[key] ?? "";
  if (!table || old === value) return;
  typed({ blocks: ops.setCell(blocks(), blockId, key, value) }, value.length >= old.length, blockId, { cell: key }, `${blockId}:${key}`);
}

export function setTitle(title: string, from?: Caret) {
  const old = get().page?.title;
  if (old === undefined || old === title) return;
  typed({ title }, title.length >= old.length, "title", from);
}

/** An empty subtitle is left out of the page altogether. */
export function setSubtitle(subtitle: string, from?: Caret) {
  const { page } = get();
  const old = page?.subtitle ?? "";
  if (!page || old === subtitle) return;
  typed({ subtitle: subtitle || undefined }, subtitle.length >= old.length, "subtitle", from);
}

export type HeaderField = keyof PageHeader;
export const HEADER_FIELDS: HeaderField[] = ["name", "course", "date"];
/** What the focus knows a field by. */
export const headerId = (field: HeaderField) => `header.${field}`;
const isHeading = (id: string) => ["title", "subtitle", ...HEADER_FIELDS.map(headerId)].includes(id);

export function setHeader(field: HeaderField, value: string, from?: Caret) {
  const old = get().page?.header;
  if (!old || old[field] === value) return;
  typed({ header: { ...old, [field]: value } }, value.length >= old[field].length, headerId(field), from);
}

/** Puts name, class and date over the title, filled in as far as they are
 *  known, or takes them away. */
export function toggleHeader(name: string) {
  settleEditor();
  const { page } = get();
  if (!page) return;
  endRun();
  const header = page.header
    ? undefined
    : { name, course: page.course ?? "", date: new Date().toLocaleDateString(undefined, { dateStyle: "long" }) };
  const id = activeTargetId();
  put({ header }, push({ doc: docOf(page), before: id ? { id, at: getEditor(id)?.caret?.() ?? "end" } : null, after: null, target: null }));
  const blank = header && HEADER_FIELDS.find((f) => !header[f]);
  if (blank) land(headerId(blank));
}

// ---------------------------------------------------------------------------
// Sketches
// ---------------------------------------------------------------------------

/** One change to a drawing, as a step of its own. */
export function setSketch(blockId: string, drawing: SketchDrawing) {
  const { page } = get();
  if (!page || !blockOf(blockId, "sketch")) return;
  endRun();
  const place: Place = { id: blockId, at: "end" };
  put({ blocks: ops.setSketch(page.blocks, blockId, drawing) }, push({ doc: docOf(page), before: place, after: place, target: blockId }));
}

/** Typing in a label or note. It becomes a step when it ends, with
 *  `rememberSketch`: until then undo is the box's own. */
export function typeInSketch(blockId: string, drawing: SketchDrawing) {
  if (blockOf(blockId, "sketch")) put({ blocks: ops.setSketch(blocks(), blockId, drawing) });
}

/** Makes everything typed since `before` one step. */
export function rememberSketch(blockId: string, before: SketchDrawing) {
  const { page } = get();
  if (!page || !blockOf(blockId, "sketch")) return;
  endRun();
  const place: Place = { id: blockId, at: "end" };
  const doc = { ...docOf(page), blocks: ops.setSketch(page.blocks, blockId, before) };
  set(push({ doc, before: place, after: place, target: blockId }));
}

/** Looking around is saved, but is nothing to undo. */
export function setSketchView(blockId: string, view: SketchBlock["view"]) {
  if (blockOf(blockId, "sketch")) put({ blocks: ops.setSketchView(blocks(), blockId, view) });
}

// ---------------------------------------------------------------------------
// Lines and blocks
// ---------------------------------------------------------------------------

export function addLineAfter(blockId: string, lineId: string, latex = ""): string {
  const line = { id: newId(), latex };
  land(line.id, "end", change((b) => ops.insertLineAfter(b, blockId, lineId, line), lineId));
  return line.id;
}

/** Repeats a line under itself, with the caret in the same place, to be made
 *  into the next step. An empty line takes on the nearest math above it. */
export function copyLineDown(blockId: string, lineId: string) {
  settleEditor();
  const latex = blockOf(blockId, "math")?.lines.find((l) => l.id === lineId)?.latex;
  if (latex === undefined) return;
  if (latex.trim()) {
    const line = { id: newId(), latex };
    const at = getEditor(lineId)?.caret?.() ?? "end";
    land(line.id, at, change((b) => ops.insertLineAfter(b, blockId, lineId, line), lineId));
    return;
  }
  const above = ops.mathAbove(blocks(), lineId);
  if (!above) return;
  const did = change((b) => ops.setLineLatex(b, blockId, lineId, above), lineId);
  getEditor(lineId)?.setValue?.(above);
  land(lineId, "end", did);
}

/** Pasting several lines: the first has gone into the line it was pasted in,
 *  which now reads `latex`; the others become lines under it. */
export function pasteLines(blockId: string, lineId: string, latex: string, rest: string[], from: Caret) {
  const lines: Line[] = rest.map((l) => ({ id: newId(), latex: l }));
  const did = change(
    (b) =>
      lines.reduceRight(
        (out, line) => ops.insertLineAfter(out, blockId, lineId, line),
        ops.setLineLatex(b, blockId, lineId, latex),
      ),
    { id: lineId, at: from },
  );
  land(lines[lines.length - 1]?.id ?? lineId, "end", did);
}

/** Deletes a line and puts the caret at the end of the previous one. */
export function deleteLine(blockId: string, lineId: string) {
  const before = blocks();
  const prev = ops.neighbour(before, lineId, -1) ?? ops.neighbour(before, lineId, 1);
  const did = change((b) => ops.deleteLine(b, blockId, lineId), lineId);
  land(prev && ops.targetId(prev), "end", did);
}

/** Inserts a block after `afterBlockId` (or at the end) and focuses it. */
export function addBlockAfter(afterBlockId: string | null, kind: "math" | "text" | "divider", focusBefore: string | null) {
  const block: Block =
    kind === "math"
      ? ops.newMathBlock()
      : kind === "text"
        ? { id: newId(), kind: "text", text: "" }
        : { id: newId(), kind: "divider" };
  // A divider is followed by an empty math block so you can keep writing,
  // unless a math block is already right below it.
  let after = null as ops.Target | null;
  change((b) => {
    let next = ops.insertBlockAfter(b, afterBlockId, block);
    if (block.kind === "divider") {
      const i = next.findIndex((x) => x.id === block.id);
      if (next[i + 1]?.kind !== "math") next = ops.insertBlockAfter(next, block.id, ops.newMathBlock());
      after = ops.neighbour(next, block.id, 1);
    }
    return next;
  }, focusBefore);
  if (block.kind === "math") land(block.lines[0].id, "start");
  else if (block.kind === "text") land(block.id, "start");
  else land(after ? ops.targetId(after) : block.id, "start");
}

/** Puts a blank division table right under the line that states the problem. */
export function addDivisionAfterLine(
  blockId: string,
  lineId: string,
  method: DivisionBlock["method"],
  problem: Pick<DivisionBlock, "variable" | "dividend" | "divisor">,
) {
  const block: DivisionBlock = { id: newId(), kind: "division", method, ...problem, cells: {} };
  change((b) => ops.insertBlockAfterLine(b, blockId, lineId, block), lineId);
  land(block.id, "start");
}

/** Adds a blank sketch and opens it full screen: under the given line, else after the given block, else
 *  at the end of the page. */
export function addSketch(target: ops.Target | null) {
  const block: SketchBlock = { id: newId(), kind: "sketch", strokes: [], labels: [], square: SQUARE, xStep: "1", yStep: "1" };
  change(
    (b) =>
      target?.kind === "line"
        ? ops.insertBlockAfterLine(b, target.blockId, target.lineId, block)
        : ops.insertBlockAfter(b, target?.blockId ?? null, block),
    target && ops.targetId(target),
  );
  requestFull(block.id);
  land(block.id);
}

/** Adds pictures that are stored already (see ops.insertPictures). */
export function addPictures(place: ops.Target | number | null, pictures: Omit<PictureBlock, "id" | "kind">[]) {
  settleEditor();
  const added = pictures.map((p): PictureBlock => ({ id: newId(), kind: "picture", ...p }));
  let to: string | null = null;
  const did = change((b) => {
    const next = ops.insertPictures(b, place, added);
    to = next.land;
    return next.blocks;
  }, activeTargetId());
  land(to, "start", did);
}

/** Another size for a picture, or the picture turned. */
export function setPicture(blockId: string, patch: Partial<Omit<PictureBlock, "id" | "kind">>) {
  const { page } = get();
  const old = blockOf(blockId, "picture");
  if (!page || !old || contentsOf({ ...old, ...patch }) === contentsOf(old)) return;
  endRun();
  const place: Place = { id: blockId, at: "end" };
  put({ blocks: ops.setPicture(page.blocks, blockId, patch) }, push({ doc: docOf(page), before: place, after: place, target: blockId }));
}
const contentsOf = (b: PictureBlock) => [b.picture, b.width].join();

/** Moves on from a finished block: to the math below it, or to a new line. */
export function continueBelow(blockId: string) {
  const all = blocks();
  const next = all[all.findIndex((b) => b.id === blockId) + 1];
  if (next?.kind === "math") requestFocus(next.lines[0].id, "start");
  else addBlockAfter(blockId, "math", blockId);
}

export function deleteBlock(blockId: string, focusBefore: string | null) {
  const before = blocks();
  const ids = ops.targets(before);
  const firstIdx = ids.findIndex((t) => t.blockId === blockId);
  let lastIdx = firstIdx;
  while (ids[lastIdx + 1]?.blockId === blockId) lastIdx++;
  const next = ids[firstIdx - 1] ?? ids[lastIdx + 1];
  const did = change((b) => ops.deleteBlock(b, blockId), focusBefore);
  land(next && ops.targetId(next), "end", did);
}

export function moveBlock(blockId: string, dir: ops.Dir, keepFocus: string | null) {
  const did = change((b) => ops.moveBlock(b, blockId, dir), keepFocus);
  land(keepFocus, "end", did);
}

export function toggleNewPage(target: ops.Target) {
  const id = ops.targetId(target);
  land(id, "end", change((b) => ops.toggleNewPage(b, target), id));
}

export function moveLine(blockId: string, lineId: string, dir: ops.Dir) {
  const did = change((b) => ops.moveLine(b, blockId, lineId, dir).blocks, lineId);
  land(lineId, "end", did);
}

/** Navigate to the neighbouring line/block. */
export function navigate(fromId: string, dir: ops.Dir) {
  const t = ops.neighbour(blocks(), fromId, dir);
  if (t) requestFocus(ops.targetId(t), dir === -1 ? "end" : "start");
}

// ---------------------------------------------------------------------------
// Undo
// ---------------------------------------------------------------------------

export const canUndo = () => get().undo.length > 0;

/** Takes back the last change. With `only`, just if it was made in that
 *  block. */
export const undo = (only?: string) => travel("undo", only);
export const redo = (only?: string) => travel("redo", only);

function travel(from: "undo" | "redo", only?: string): boolean {
  settleEditor();
  const s = get();
  const step = s[from][s[from].length - 1];
  if (!s.page || !step || (only && step.target !== only)) return false;
  endRun();
  const to = from === "undo" ? "redo" : "undo";
  const next = keepViews(step.doc.blocks);
  put({ ...step.doc, blocks: next }, { [from]: s[from].slice(0, -1), [to]: [...s[to], { ...step, doc: docOf(s.page) }] });
  refill(s.page.blocks, next);
  const place = from === "undo" ? step.before : step.after;
  if (place && ((isHeading(place.id) && (step.doc.header || !place.id.startsWith("header."))) || ops.targets(next).some((t) => ops.targetId(t) === place.id))) {
    requestFocus(place.id, place.at);
  }
  return true;
}

/** Graphs stay zoomed and placed as they are now. */
function keepViews(next: Block[]): Block[] {
  return next.map((b) => {
    if (b.kind !== "sketch") return b;
    const now = blockOf(b.id, "sketch");
    return now && now.view !== b.view ? { ...b, view: now.view } : b;
  });
}

/** Has the editors that are open show what changed between two versions of the
 *  page. Those that are new fill themselves. */
function refill(old: Block[], next: Block[]) {
  const was = new Map<string, Line | Block>();
  for (const b of old) {
    if (b.kind === "math") for (const l of b.lines) was.set(l.id, l);
    else was.set(b.id, b);
  }
  for (const b of next) {
    if (b.kind === "math") {
      for (const l of b.lines) {
        const before = was.get(l.id);
        if (before && before !== l && "latex" in before && before.latex !== l.latex) getEditor(l.id)?.setValue?.(l.latex);
      }
    } else if (was.has(b.id) && was.get(b.id) !== b) {
      if (b.kind === "text") getEditor(b.id)?.setValue?.(b.text);
      else if (b.kind === "division") getEditor(b.id)?.cells?.setAll(b.cells);
    }
  }
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

function blankPage(): Page {
  const now = Date.now();
  return { id: newId(), title: "", createdAt: now, updatedAt: now, blocks: [ops.newMathBlock()] };
}

/** Opens a page that is in the DB. Unsaved changes to the one before it are
 *  dropped, so `swap` is what to use unless it was deleted. */
function show(page: Page) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  savedSeq = changeSeq;
  failing = false;
  base = page.updatedAt;
  heard = null;
  endRun();
  set((s) => ({ page, epoch: s.epoch + 1, undo: [], redo: [], saveStatus: "saved" }));
  try {
    localStorage.setItem(LAST_PAGE_KEY, page.id);
  } catch {
    // ignore
  }
}

/** Saves the open page before leaving it. False if that failed, so it must
 *  stay open. */
async function leave(): Promise<boolean> {
  settleEditor();
  if (await flush()) return true;
  toast(`“${nameOf(get().page!)}” can't be saved right now, so it stays open. Export it to keep a copy.`, { kind: "error" });
  return false;
}

/** Leaves the open page, whatever is typed there until the last moment
 *  included, and opens another. */
async function swap(page: Page): Promise<boolean> {
  settleEditor();
  while (hasUnsavedChanges()) if (!(await leave())) return false;
  show(page);
  return true;
}

/** Runs something that writes to the DB, and says so if it fails. */
async function attempt(what: string, fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    toast(`Couldn't ${what}: ${(e as Error).message}`, { kind: "error" });
    return false;
  }
}

let initPromise: Promise<void> | null = null;

/** Loads pages and opens the last one. Safe to call more than once. */
export function init(): Promise<void> {
  initPromise ??= doInit();
  return initPromise;
}

async function doInit(): Promise<void> {
  if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") connectTabs(new BroadcastChannel("hypatia"));
  const { pages, unreadable } = await loadAllPages();
  if (unreadable.length) {
    toast(`${unreadable.length} saved page(s) can't be read. They are still stored, and included when you export all pages.`, { kind: "error" });
  }
  let last: string | null = null;
  try {
    last = localStorage.getItem(LAST_PAGE_KEY);
  } catch {
    // ignore
  }
  const metas = sortMeta(pages.map(metaOf));
  let open = pages.find((p) => p.id === last) ?? pages.find((p) => p.id === metas[0]?.id);
  if (!open) {
    open = blankPage();
    await db.pages.put(open);
    metas.unshift(metaOf(open));
  }
  set({ pages: metas, ready: true });
  show(open);
}

/** The page asked for last is the one that opens. */
let opening = 0;

export async function openPage(id: string): Promise<void> {
  const turn = ++opening;
  if (get().page?.id === id) return;
  if (!(await leave())) return;
  const page = await db.pages.get(id);
  if (page && turn === opening) await swap(page);
}

/** A new page goes in the course of the one you are on, unless told where. */
export async function createPage(course = get().page?.course): Promise<void> {
  await addPage({ course }, "title");
}

/** Makes a page and opens it, with the caret in `focus`. */
export async function addPage(given: Partial<Page>, focus: string | null): Promise<boolean> {
  const turn = ++opening;
  if (!(await leave())) return false;
  const page: Page = { ...blankPage(), ...given };
  if (!(await attempt("make a page", () => db.pages.put(page)))) return false;
  set({ pages: withMeta([metaOf(page)]) });
  announce([page]);
  if (turn === opening && (await swap(page)) && focus) requestFocus(focus);
  return true;
}

/** Opens a page with the caret in one of its lines or blocks. */
export async function openPageAt(id: string, target: string): Promise<void> {
  await openPage(id);
  if (get().page?.id === id) requestFocus(target, "start");
}

/** What to open when `id` is gone: the page changed last, else a blank one. */
async function pageAfter(id: string): Promise<Page> {
  const next = get().pages.find((p) => p.id !== id);
  const page = next && (await db.pages.get(next.id));
  if (page) return page;
  const fresh = blankPage();
  await db.pages.put(fresh);
  announce([fresh]);
  return fresh;
}

export async function deletePage(id: string): Promise<void> {
  opening++;
  settleEditor();
  let page = get().page?.id === id ? get().page! : await db.pages.get(id);
  if (!page) return;
  let next: Page | null = null;
  doomed = id;
  const deleted = await attempt("delete the page", async () => {
    await writing;
    if (get().page?.id === id) next = await pageAfter(id);
    await db.pages.delete(id);
  });
  if (deleted) {
    // As it was on screen, in case its last changes weren't saved.
    if (get().page?.id === id) page = get().page!;
    set({ pages: get().pages.filter((p) => p.id !== id) });
    if (next) {
      set({ pages: withMeta([metaOf(next)]) });
      show(next);
    }
    channel?.postMessage({ type: "deleted", id } satisfies News);
  }
  doomed = null;
  if (!deleted) {
    if (hasUnsavedChanges()) scheduleSave();
    return;
  }
  const kept = page;
  toast(`Deleted “${nameOf(kept)}”`, { action: { label: "Undo", run: () => void restorePage(kept) } });
}

async function restorePage(page: Page) {
  opening++;
  if (!(await leave())) return;
  if (!(await attempt("bring the page back", () => db.pages.put(page)))) return;
  set({ pages: withMeta([metaOf(page)]) });
  announce([page]);
  await swap(page);
}

// ---------------------------------------------------------------------------
// Courses and pins
// ---------------------------------------------------------------------------

/** Files pages under a course, or pins them. This isn't a change to what is on
 *  them: it keeps their dates, is saved at once, and undo leaves it alone. */
export async function filePages(ids: string[], filing: Filing): Promise<boolean> {
  const done = await attempt("move the page", () =>
    db.transaction("rw", db.pages, async () => {
      for (const id of ids) await db.pages.update(id, filing);
    }),
  );
  if (!done) return false;
  refile(ids, filing);
  channel?.postMessage({ type: "filed", ids, filing } satisfies News);
  return true;
}

function refile(ids: string[], filing: Filing) {
  const { pages, page } = get();
  set({
    pages: pages.map((p) => (ids.includes(p.id) ? { ...p, ...filing } : p)),
    page: page && ids.includes(page.id) ? { ...page, ...filing } : page,
  });
}

/** The courses there are, by name. */
export const coursesOf = (pages: PageMeta[]): string[] =>
  [...new Set(pages.flatMap((p) => p.course ?? []))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

const inCourse = (course: string) => get().pages.filter((p) => p.course === course).map((p) => p.id);

/** With the name of another course, the two become one. */
export async function renameCourse(from: string, to: string): Promise<void> {
  const ids = inCourse(from);
  const merging = inCourse(to).length > 0;
  if (!(await filePages(ids, { course: to })) || !merging) return;
  toast(`Merged “${from}” into “${to}”`, { action: { label: "Undo", run: () => void filePages(ids, { course: from }) } });
}

/** Its pages stay, in no course. */
export async function removeCourse(course: string): Promise<void> {
  const ids = inCourse(course);
  if (!(await filePages(ids, { course: undefined }))) return;
  toast(`Removed “${course}”. Its ${ids.length === 1 ? "page is" : "pages are"} still here.`, {
    action: { label: "Undo", run: () => void filePages(ids, { course }) },
  });
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/** Imports pages from parsed JSON (any supported format). Returns the number
 *  of pages added; shows a readable error toast on failure.
 *
 *  A page file always adds a page. A backup only adds what is missing: pages
 *  that are here already, word for word, are left alone, and one that has
 *  changed since is added next to the one that is here. */
export async function importJson(json: unknown, fileName = "file"): Promise<number> {
  let pages: Page[];
  try {
    pages = migrate(json);
  } catch (e) {
    const msg = e instanceof MigrationError ? e.message : (e as Error).message;
    toast(`Couldn't import ${fileName}: ${msg}`, { kind: "error" });
    return 0;
  }
  if (pages.length === 0) {
    toast(`${fileName} has no pages in it.`, { kind: "error" });
    return 0;
  }
  if (!(await leave())) return 0;
  const isBackup = typeof json === "object" && json !== null && "pages" in json;
  const now = Date.now();
  let added: Page[] = [];
  let copies = 0;
  const done = await attempt(`import ${fileName}`, async () => {
    const ids = new Set((await db.pages.toCollection().primaryKeys()) as string[]);
    const here = new Set(isBackup ? (await loadAllPages()).pages.map(contents) : []);
    added = pages.flatMap((p, i): Page[] => {
      const taken = ids.has(p.id);
      if (isBackup && taken && here.has(contents(p))) return [];
      if (taken) copies++;
      const page = taken ? withFreshIds(p) : p;
      ids.add(page.id);
      return [isBackup ? page : { ...page, pinned: undefined, updatedAt: now - i }];
    });
    await unpackPictures(picturesIn(json));
    await db.pages.bulkPut(added);
  });
  if (!done) return 0;
  const same = pages.length - added.length;
  if (added.length) {
    set({ pages: withMeta(added.map(metaOf)) });
    announce(added);
    await swap(isBackup ? added.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a)) : added[0]);
  }
  const count = (n: number) => `${n} page${n === 1 ? "" : "s"}`;
  if (!isBackup) toast(added.length === 1 ? `Imported “${nameOf(added[0])}”` : `Imported ${count(added.length)}`);
  else if (!added.length) toast("Everything in this backup is already here.");
  else {
    toast(
      `Restored ${count(added.length)}.` +
        (copies ? ` ${copies} had changed since the backup, so both versions are here.` : "") +
        (same ? ` ${same} ${same === 1 ? "was" : "were"} already here.` : ""),
    );
  }
  return added.length;
}

/** A page's title as the name of a file. */
export const slugOf = (page: { title: string }): string =>
  (page.title || "untitled").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "untitled";

export async function exportCurrentJson(): Promise<{ name: string; json: string } | null> {
  settleEditor();
  await flush();
  const page = get().page;
  if (!page) return null;
  return { name: `${slugOf(page)}.hypatia.json`, json: JSON.stringify(exportPage(page, await packPictures(page)), null, 2) };
}

/** Every page, as on screen for the open one. Pages that can't be read are put
 *  in as they are stored, so that nothing is missing from a backup. */
export async function exportAllJson(): Promise<{ name: string; json: string; unreadable: number }> {
  settleEditor();
  await flush();
  const { pages, unreadable } = await loadAllPages();
  const { page: open } = get();
  const all = open ? [open, ...pages.filter((p) => p.id !== open.id)] : pages;
  const file = { ...exportAll(all, await packPictures([all, unreadable])), ...(unreadable.length ? { unreadable } : {}) };
  return { name: `hypatia-backup-${localDate()}.json`, json: JSON.stringify(file, null, 2), unreadable: unreadable.length };
}

/** 2026-12-24, where you are. */
function localDate(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Test helper: resets module state between tests. */
export function __resetForTests() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  changeSeq = savedSeq = base = lastWords = opening = 0;
  writing = initPromise = run = heard = doomed = channel = null;
  failing = false;
  useNotebook.setState(EMPTY);
}
