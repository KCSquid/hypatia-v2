/**
 * The notebook store: the single source of truth for the open page.
 *
 * Rules:
 * - Every change goes through an action here. Nothing else writes to the DB.
 * - Actions always build on the store's *current* state, never on a snapshot
 *   captured by a component.
 * - Editors are uncontrolled: they report text upward, and this store never
 *   pushes text back into a field the user is typing in. When editors must
 *   show different content (undo/redo, opening a page) `epoch` is bumped and
 *   the page view remounts them from the store.
 * - The open page is saved ~500 ms after the last change, and flushed
 *   immediately on page switch and when the tab is hidden or closed.
 */
import { create } from "zustand";
import { exportAll, exportPage, migrate, MigrationError, withFreshIds } from "../format/migrate";
import { SQUARE } from "../editor/strokes";
import { newId, type Block, type DivisionBlock, type Page, type SketchBlock, type SketchDrawing } from "../format/schema";
import { requestFocus, requestFull, type Caret } from "../editor/focus";
import { db, loadAllPages } from "./db";
import * as ops from "./ops";
import { toast } from "./ui";

export interface PageMeta {
  id: string;
  title: string;
  subtitle?: string;
  updatedAt: number;
}

export type SaveStatus = "saved" | "saving" | "unsaved" | "error";

interface Snapshot {
  blocks: Block[];
  focus: string | null;
}

interface NotebookState {
  ready: boolean;
  pages: PageMeta[];
  page: Page | null;
  epoch: number;
  undo: Snapshot[];
  redo: Snapshot[];
  /** Whether the most recent change was typing or a structural edit; decides
   *  whether Ctrl+Z goes to the field or to the page. */
  lastEdit: "text" | "structure" | null;
  saveStatus: SaveStatus;
}

export const useNotebook = create<NotebookState>(() => ({
  ready: false,
  pages: [],
  page: null,
  epoch: 0,
  undo: [],
  redo: [],
  lastEdit: null,
  saveStatus: "saved",
}));

const get = () => useNotebook.getState();
const set = useNotebook.setState;

const UNDO_LIMIT = 200;
const SAVE_DELAY = 500;
const LAST_PAGE_KEY = "hypatia.lastPage";

const sortMeta = (pages: PageMeta[]) => [...pages].sort((a, b) => b.updatedAt - a.updatedAt);
const metaOf = (p: Page): PageMeta => ({ id: p.id, title: p.title, subtitle: p.subtitle, updatedAt: p.updatedAt });

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let changeSeq = 0;
let savedSeq = 0;
let saveChain: Promise<void> = Promise.resolve();

function scheduleSave() {
  changeSeq++;
  if (get().saveStatus !== "unsaved") set({ saveStatus: "unsaved" });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flush(), SAVE_DELAY);
}

/** Writes the open page now if it has unsaved changes. Always writes the
 *  store's current page, so it can never save stale data. */
export function flush(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const page = get().page;
  const seq = changeSeq;
  if (!page || seq === savedSeq) return saveChain;
  savedSeq = seq;
  set({ saveStatus: "saving" });
  saveChain = saveChain
    .then(() => db.pages.put(page))
    .then(() => {
      if (changeSeq === seq) set({ saveStatus: "saved" });
    })
    .catch((e: unknown) => {
      savedSeq = Math.min(savedSeq, seq - 1);
      set({ saveStatus: "error" });
      toast(`Couldn't save: ${(e as Error).message}`, { kind: "error" });
    });
  return saveChain;
}

export function hasUnsavedChanges(): boolean {
  return changeSeq !== savedSeq;
}

// ---------------------------------------------------------------------------
// Internal mutation helpers
// ---------------------------------------------------------------------------

/** Applies a change to the open page's blocks. Structural changes are undoable. */
function change(
  fn: (blocks: Block[]) => Block[],
  kind: "text" | "structure" | "view",
  focusBefore: string | null = null,
) {
  const { page, undo } = get();
  if (!page) return;
  const blocks = fn(page.blocks);
  if (blocks === page.blocks) return;
  const now = Date.now();
  const next: Page = { ...page, blocks, updatedAt: now };
  set({
    page: next,
    pages: bumpMeta(next),
    ...(kind === "view" ? {} : { lastEdit: kind }), // looking around is not an edit to undo
    ...(kind === "structure"
      ? { undo: [...undo, { blocks: page.blocks, focus: focusBefore }].slice(-UNDO_LIMIT), redo: [] }
      : {}),
  });
  scheduleSave();
}

function bumpMeta(page: Page): PageMeta[] {
  const pages = get().pages;
  const first = pages[0];
  // Fast path for typing: the open page is already first, just patch it.
  if (first?.id === page.id) {
    if (first.title === page.title && first.subtitle === page.subtitle && first.updatedAt === page.updatedAt) return pages;
    return [metaOf(page), ...pages.slice(1)];
  }
  return sortMeta([metaOf(page), ...pages.filter((p) => p.id !== page.id)]);
}

const blocks = () => get().page?.blocks ?? [];
const focus = (id: string | null | undefined, at: Caret = "end") => {
  if (id) requestFocus(id, at);
};

// ---------------------------------------------------------------------------
// Text edits (not undoable at page level: MathLive / the textarea own them)
// ---------------------------------------------------------------------------

export function setLineLatex(blockId: string, lineId: string, latex: string) {
  change((b) => ops.setLineLatex(b, blockId, lineId, latex), "text");
}

export function setText(blockId: string, text: string) {
  change((b) => ops.setText(b, blockId, text), "text");
}

export function setCell(blockId: string, key: string, value: string) {
  change((b) => ops.setCell(b, blockId, key, value), "text");
}

export function setSketch(blockId: string, drawing: SketchDrawing) {
  change((b) => ops.setSketch(b, blockId, drawing), "text");
}

export function setSketchView(blockId: string, view: SketchBlock["view"]) {
  change((b) => ops.setSketchView(b, blockId, view), "view");
}

export function setTitle(title: string) {
  setHeading({ title });
}

/** An empty subtitle is left out of the page altogether. */
export function setSubtitle(subtitle: string) {
  setHeading({ subtitle: subtitle || undefined });
}

function setHeading(patch: Partial<Pick<Page, "title" | "subtitle">>) {
  const page = get().page;
  if (!page) return;
  const next = { ...page, ...patch, updatedAt: Date.now() };
  if (next.title === page.title && next.subtitle === page.subtitle) return;
  set({ page: next, pages: bumpMeta(next) });
  scheduleSave();
}

// ---------------------------------------------------------------------------
// Structural edits (undoable)
// ---------------------------------------------------------------------------

export function addLineAfter(blockId: string, lineId: string, latex = ""): string {
  const line = { id: newId(), latex };
  change((b) => ops.insertLineAfter(b, blockId, lineId, line), "structure", lineId);
  focus(line.id);
  return line.id;
}

/** Deletes a line and puts the caret at the end of the previous one. */
export function deleteLine(blockId: string, lineId: string) {
  const before = blocks();
  const prev = ops.neighbour(before, lineId, -1) ?? ops.neighbour(before, lineId, 1);
  change((b) => ops.deleteLine(b, blockId, lineId), "structure", lineId);
  focus(prev && ops.targetId(prev));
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
  change(
    (b) => {
      let next = ops.insertBlockAfter(b, afterBlockId, block);
      if (block.kind === "divider") {
        const i = next.findIndex((x) => x.id === block.id);
        if (next[i + 1]?.kind !== "math") next = ops.insertBlockAfter(next, block.id, ops.newMathBlock());
        after = ops.neighbour(next, block.id, 1);
      }
      return next;
    },
    "structure",
    focusBefore,
  );
  if (block.kind === "math") focus(block.lines[0].id, "start");
  else if (block.kind === "text") focus(block.id, "start");
  else focus(after ? ops.targetId(after) : block.id, "start");
}

/** Puts a blank division table right under the line that states the problem. */
export function addDivisionAfterLine(
  blockId: string,
  lineId: string,
  method: DivisionBlock["method"],
  problem: Pick<DivisionBlock, "variable" | "dividend" | "divisor">,
) {
  const block: DivisionBlock = { id: newId(), kind: "division", method, ...problem, cells: {} };
  change((b) => ops.insertBlockAfterLine(b, blockId, lineId, block), "structure", lineId);
  focus(block.id, "start");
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
    "structure",
    target && ops.targetId(target),
  );
  requestFull(block.id);
  focus(block.id);
}

/** Moves on from a finished block: to the math below it, or to a new line. */
export function continueBelow(blockId: string) {
  const all = blocks();
  const next = all[all.findIndex((b) => b.id === blockId) + 1];
  if (next?.kind === "math") focus(next.lines[0].id, "start");
  else addBlockAfter(blockId, "math", blockId);
}

export function deleteBlock(blockId: string, focusBefore: string | null) {
  const before = blocks();
  const ids = ops.targets(before);
  const firstIdx = ids.findIndex((t) => t.blockId === blockId);
  let lastIdx = firstIdx;
  while (ids[lastIdx + 1]?.blockId === blockId) lastIdx++;
  const next = ids[firstIdx - 1] ?? ids[lastIdx + 1];
  change((b) => ops.deleteBlock(b, blockId), "structure", focusBefore);
  if (next) focus(ops.targetId(next));
}

export function moveBlock(blockId: string, dir: ops.Dir, keepFocus: string | null) {
  change((b) => ops.moveBlock(b, blockId, dir), "structure", keepFocus);
  focus(keepFocus);
}

export function moveLine(blockId: string, lineId: string, dir: ops.Dir) {
  change((b) => ops.moveLine(b, blockId, lineId, dir).blocks, "structure", lineId);
  focus(lineId);
}

/** Navigate to the neighbouring line/block. */
export function navigate(fromId: string, dir: ops.Dir) {
  const t = ops.neighbour(blocks(), fromId, dir);
  if (t) focus(ops.targetId(t), dir === -1 ? "end" : "start");
}

export function canUndo() {
  return get().undo.length > 0;
}

export function undo() {
  const { page, undo, redo } = get();
  const snap = undo[undo.length - 1];
  if (!page || !snap) return false;
  set({
    page: { ...page, blocks: snap.blocks, updatedAt: Date.now() },
    undo: undo.slice(0, -1),
    redo: [...redo, { blocks: page.blocks, focus: snap.focus }],
    epoch: get().epoch + 1,
    lastEdit: "structure",
  });
  scheduleSave();
  focusAfterRestore(snap.focus);
  return true;
}

export function redo() {
  const { page, undo, redo } = get();
  const snap = redo[redo.length - 1];
  if (!page || !snap) return false;
  set({
    page: { ...page, blocks: snap.blocks, updatedAt: Date.now() },
    redo: redo.slice(0, -1),
    undo: [...undo, { blocks: page.blocks, focus: snap.focus }],
    epoch: get().epoch + 1,
    lastEdit: "structure",
  });
  scheduleSave();
  focusAfterRestore(snap.focus);
  return true;
}

function focusAfterRestore(id: string | null) {
  const all = ops.targets(blocks());
  const target = all.find((t) => ops.targetId(t) === id) ?? all[0];
  if (target) focus(ops.targetId(target));
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

function blankPage(): Page {
  const now = Date.now();
  return { id: newId(), title: "", createdAt: now, updatedAt: now, blocks: [ops.newMathBlock()] };
}

function show(page: Page) {
  set((s) => ({
    page,
    epoch: s.epoch + 1,
    undo: [],
    redo: [],
    lastEdit: null,
    saveStatus: "saved",
  }));
  try {
    localStorage.setItem(LAST_PAGE_KEY, page.id);
  } catch {
    // ignore
  }
}

let initPromise: Promise<void> | null = null;

/** Loads pages and opens the last one. Safe to call more than once. */
export function init(): Promise<void> {
  initPromise ??= doInit();
  return initPromise;
}

async function doInit(): Promise<void> {
  const { pages, skipped } = await loadAllPages();
  if (skipped) toast(`${skipped} saved page(s) could not be read and were skipped.`, { kind: "error" });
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

export async function openPage(id: string): Promise<void> {
  if (get().page?.id === id) return;
  await flush();
  const page = await db.pages.get(id);
  if (!page) return;
  show(page);
}

export async function createPage(): Promise<void> {
  await flush();
  const page = blankPage();
  await db.pages.put(page);
  set((s) => ({ pages: sortMeta([metaOf(page), ...s.pages]) }));
  show(page);
  focus("title");
}

export async function deletePage(id: string): Promise<void> {
  await flush();
  const page = await db.pages.get(id);
  if (!page) return;
  await db.pages.delete(id);
  const remaining = get().pages.filter((p) => p.id !== id);
  set({ pages: remaining });
  if (get().page?.id === id) {
    if (remaining[0]) {
      const next = await db.pages.get(remaining[0].id);
      if (next) show(next);
    } else {
      const fresh = blankPage();
      await db.pages.put(fresh);
      set({ pages: [metaOf(fresh)] });
      show(fresh);
    }
  }
  toast(`Deleted “${page.title || "Untitled"}”`, {
    action: {
      label: "Undo",
      run: () => void restorePage(page),
    },
  });
}

async function restorePage(page: Page) {
  await flush();
  await db.pages.put(page);
  set((s) => ({ pages: sortMeta([metaOf(page), ...s.pages.filter((p) => p.id !== page.id)]) }));
  show(page);
}

/** Imports pages from parsed JSON (any supported format). Returns the number
 *  of pages imported; shows a readable error toast on failure. */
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
  await flush();
  const now = Date.now();
  const existing = new Set((await db.pages.toCollection().primaryKeys()) as string[]);
  const imported = pages.map((p, i) => {
    const page = existing.has(p.id) ? withFreshIds(p) : p;
    existing.add(page.id);
    return { ...page, updatedAt: now - i };
  });
  await db.pages.bulkPut(imported);
  set((s) => ({ pages: sortMeta([...imported.map(metaOf), ...s.pages]) }));
  show(imported[0]);
  toast(imported.length === 1 ? `Imported “${imported[0].title || "Untitled"}”` : `Imported ${imported.length} pages`);
  return imported.length;
}

export async function exportCurrentJson(): Promise<{ name: string; json: string } | null> {
  await flush();
  const page = get().page;
  if (!page) return null;
  const slug = (page.title || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { name: `${slug || "untitled"}.hypatia.json`, json: JSON.stringify(exportPage(page), null, 2) };
}

export async function exportAllJson(): Promise<{ name: string; json: string }> {
  await flush();
  const { pages } = await loadAllPages();
  const date = new Date().toISOString().slice(0, 10);
  return { name: `hypatia-backup-${date}.json`, json: JSON.stringify(exportAll(pages), null, 2) };
}

/** Test helper: resets module state between tests. */
export function __resetForTests() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  changeSeq = 0;
  savedSeq = 0;
  saveChain = Promise.resolve();
  initPromise = null;
  useNotebook.setState({
    ready: false,
    pages: [],
    page: null,
    epoch: 0,
    undo: [],
    redo: [],
    lastEdit: null,
    saveStatus: "saved",
  });
}
