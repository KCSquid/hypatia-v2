/**
 * Pure, immutable operations on a page's block list. The store wraps these;
 * keeping them pure makes them easy to test and impossible to apply to a
 * stale snapshot by accident (the store always passes its current state).
 */
import { newId, type Block, type Line, type MathBlock, type PictureBlock, type SketchBlock, type SketchDrawing } from "../format/schema";

export type Dir = -1 | 1;

/** Something the caret can sit in: a math line, a text block, a
 *  divider, a division table (which tracks its own cells), a sketch or a
 *  picture. */
export type Target =
  | { kind: "line"; blockId: string; lineId: string }
  | { kind: "text"; blockId: string }
  | { kind: "divider"; blockId: string }
  | { kind: "division"; blockId: string }
  | { kind: "sketch"; blockId: string }
  | { kind: "picture"; blockId: string };

export const targetId = (t: Target): string => (t.kind === "line" ? t.lineId : t.blockId);

export function newMathBlock(latex = ""): MathBlock {
  return { id: newId(), kind: "math", lines: [{ id: newId(), latex }] };
}

export function targets(blocks: Block[]): Target[] {
  return blocks.flatMap((b): Target[] =>
    b.kind === "math"
      ? b.lines.map((l) => ({ kind: "line", blockId: b.id, lineId: l.id }))
      : [{ kind: b.kind, blockId: b.id }],
  );
}

export function neighbour(blocks: Block[], id: string, dir: Dir): Target | null {
  const all = targets(blocks);
  const i = all.findIndex((t) => targetId(t) === id);
  if (i < 0) return null;
  return all[i + dir] ?? null;
}

export function findLine(blocks: Block[], lineId: string): { block: MathBlock; index: number } | null {
  for (const b of blocks) {
    if (b.kind !== "math") continue;
    const index = b.lines.findIndex((l) => l.id === lineId);
    if (index >= 0) return { block: b, index };
  }
  return null;
}

/** The nearest line above this one with something on it, in any block. */
export function mathAbove(blocks: Block[], lineId: string): string | null {
  const lines = blocks.flatMap((b) => (b.kind === "math" ? b.lines : []));
  const above = lines.slice(0, Math.max(0, lines.findIndex((l) => l.id === lineId)));
  return above.reverse().find((l) => l.latex.trim())?.latex ?? null;
}

const mapBlock = (blocks: Block[], id: string, fn: (b: Block) => Block): Block[] =>
  blocks.map((b) => (b.id === id ? fn(b) : b));

const mapMath = (blocks: Block[], id: string, fn: (b: MathBlock) => MathBlock): Block[] =>
  mapBlock(blocks, id, (b) => (b.kind === "math" ? fn(b) : b));

export function setLineLatex(blocks: Block[], blockId: string, lineId: string, latex: string): Block[] {
  return mapMath(blocks, blockId, (b) => ({
    ...b,
    lines: b.lines.map((l) => (l.id === lineId ? { ...l, latex } : l)),
  }));
}

export function setText(blocks: Block[], blockId: string, text: string): Block[] {
  return mapBlock(blocks, blockId, (b) => (b.kind === "text" ? { ...b, text } : b));
}

export function insertLineAfter(blocks: Block[], blockId: string, lineId: string, line: Line): Block[] {
  return mapMath(blocks, blockId, (b) => {
    const i = b.lines.findIndex((l) => l.id === lineId);
    const lines = [...b.lines];
    lines.splice(i + 1, 0, line);
    return { ...b, lines };
  });
}

export function setCell(blocks: Block[], blockId: string, key: string, value: string): Block[] {
  return mapBlock(blocks, blockId, (b) => {
    if (b.kind !== "division") return b;
    const cells = { ...b.cells };
    if (value) cells[key] = value;
    else delete cells[key];
    return { ...b, cells };
  });
}

export function setSketchView(blocks: Block[], blockId: string, view: SketchBlock["view"]): Block[] {
  return mapBlock(blocks, blockId, (b) => (b.kind === "sketch" ? { ...b, view } : b));
}

export function setSketch(blocks: Block[], blockId: string, drawing: SketchDrawing): Block[] {
  return mapBlock(blocks, blockId, (b) => (b.kind === "sketch" ? { ...b, ...drawing } : b));
}

/** Inserts a block right under a line. Lines below it move to a new math
 *  block after the inserted one. */
export function insertBlockAfterLine(blocks: Block[], blockId: string, lineId: string, block: Block): Block[] {
  const host = blocks.find((b) => b.id === blockId);
  if (host?.kind !== "math") return insertBlockAfter(blocks, blockId, block);
  const cut = host.lines.findIndex((l) => l.id === lineId) + 1;
  const rest = host.lines.slice(cut);
  if (cut === 0 || rest.length === 0) return insertBlockAfter(blocks, blockId, block);
  return blocks.flatMap((b): Block[] =>
    b.id === blockId
      ? [{ ...host, lines: host.lines.slice(0, cut) }, block, { id: newId(), kind: "math", lines: rest }]
      : [b],
  );
}

const isBlankMath = (b: Block | undefined): b is MathBlock => b?.kind === "math" && b.lines.length === 1 && !b.lines[0].latex.trim();

/** Puts pictures under where you are, or over it if nothing is written there,
 *  and says where to go on writing: right under them. A number is the place in
 *  the page they were dropped at, and then nothing else changes. */
export function insertPictures(
  blocks: Block[],
  place: Target | number | null,
  pictures: PictureBlock[],
): { blocks: Block[]; land: string } {
  const last = pictures[pictures.length - 1];
  if (typeof place === "number") return { blocks: [...blocks.slice(0, place), ...pictures, ...blocks.slice(place)], land: last.id };

  const end = blocks.length - 1;
  const at = place ? blocks.findIndex((b) => b.id === place.blockId) : isBlankMath(blocks[end]) ? end : -1;
  const host = blocks[at];
  let next: Block[];
  if (!host) next = [...blocks, ...pictures];
  else {
    let around: [Block[], Block[]] = host.kind === "text" && !host.text.trim() ? [[], [host]] : [[host], []];
    if (host.kind === "math") {
      const line = place?.kind === "line" ? host.lines.findIndex((l) => l.id === place.lineId) : 0;
      const cut = line < 0 ? host.lines.length : host.lines[line].latex.trim() ? line + 1 : line;
      const [over, under] = [host.lines.slice(0, cut), host.lines.slice(cut)];
      around = !over.length ? [[], [host]] : !under.length ? [[host], []] : [[{ ...host, lines: over }], [{ id: newId(), kind: "math", lines: under }]];
    }
    next = [...blocks.slice(0, at), ...around[0], ...pictures, ...around[1], ...blocks.slice(at + 1)];
  }
  const below = next[next.indexOf(last) + 1];
  if (below?.kind === "math") return { blocks: next, land: below.lines[0].id };
  if (below && below === host) return { blocks: next, land: below.id };
  const fresh = newMathBlock();
  return { blocks: insertBlockAfter(next, last.id, fresh), land: fresh.lines[0].id };
}

export function setPicture(blocks: Block[], blockId: string, patch: Partial<Omit<PictureBlock, "id" | "kind">>): Block[] {
  return mapBlock(blocks, blockId, (b) => (b.kind === "picture" ? { ...b, ...patch } : b));
}

/** Has a block start on a new page when printed, or no longer. From a line in
 *  the middle of a block, what is under it becomes a block of its own. */
export function toggleNewPage(blocks: Block[], target: Target): Block[] {
  const host = blocks.find((b) => b.id === target.blockId);
  const cut = target.kind === "line" && host?.kind === "math" ? host.lines.findIndex((l) => l.id === target.lineId) : 0;
  if (host?.kind === "math" && cut > 0) {
    const rest: MathBlock = { id: newId(), kind: "math", newPage: true, lines: host.lines.slice(cut) };
    return blocks.flatMap((b) => (b === host ? [{ ...host, lines: host.lines.slice(0, cut) }, rest] : [b]));
  }
  return mapBlock(blocks, target.blockId, (b) => ({ ...b, newPage: b.newPage ? undefined : true }));
}

/** Removes a line; removes the whole block when it was the last line. */
export function deleteLine(blocks: Block[], blockId: string, lineId: string): Block[] {
  const block = blocks.find((b) => b.id === blockId);
  if (!block || block.kind !== "math") return blocks;
  if (block.lines.length <= 1) return deleteBlock(blocks, blockId);
  return mapMath(blocks, blockId, (b) => ({ ...b, lines: b.lines.filter((l) => l.id !== lineId) }));
}

export function insertBlockAfter(blocks: Block[], afterId: string | null, block: Block): Block[] {
  const i = afterId ? blocks.findIndex((b) => b.id === afterId) : -1;
  const next = [...blocks];
  next.splice(i < 0 ? blocks.length : i + 1, 0, block);
  return next;
}

export function deleteBlock(blocks: Block[], blockId: string): Block[] {
  return blocks.filter((b) => b.id !== blockId);
}

export function moveBlock(blocks: Block[], blockId: string, dir: Dir): Block[] {
  const i = blocks.findIndex((b) => b.id === blockId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= blocks.length) return blocks;
  const next = [...blocks];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/**
 * Moves a line within its block. At the block's edge it crosses into the
 * neighbouring math block (or a new block if the neighbour is not math); a
 * block left empty is removed. Returns the block the line ended up in.
 */
export function moveLine(
  blocks: Block[],
  blockId: string,
  lineId: string,
  dir: Dir,
): { blocks: Block[]; blockId: string } {
  const bi = blocks.findIndex((b) => b.id === blockId);
  const block = blocks[bi];
  if (!block || block.kind !== "math") return { blocks, blockId };
  const li = block.lines.findIndex((l) => l.id === lineId);
  const lj = li + dir;

  if (lj >= 0 && lj < block.lines.length) {
    const lines = [...block.lines];
    [lines[li], lines[lj]] = [lines[lj], lines[li]];
    return { blocks: mapMath(blocks, blockId, (b) => ({ ...b, lines })), blockId };
  }

  // Crossing the edge of the block.
  const line = block.lines[li];
  const neighbourBlock = blocks[bi + dir];
  if (!neighbourBlock && block.lines.length === 1) return { blocks, blockId };

  let next = blocks;
  let destId: string;
  if (neighbourBlock?.kind === "math") {
    destId = neighbourBlock.id;
    next = mapMath(next, destId, (b) => ({
      ...b,
      lines: dir === -1 ? [...b.lines, line] : [line, ...b.lines],
    }));
  } else {
    // Hop over a text block or divider (or off the end) into a new math block.
    const fresh: MathBlock = { id: newId(), kind: "math", lines: [line] };
    destId = fresh.id;
    const at = dir === -1 ? bi - 1 : bi + 1;
    next = [...next];
    next.splice(dir === -1 ? Math.max(0, at) : at + (neighbourBlock ? 1 : 0), 0, fresh);
  }
  next = block.lines.length === 1
    ? deleteBlock(next, blockId)
    : mapMath(next, blockId, (b) => ({ ...b, lines: b.lines.filter((l) => l.id !== lineId) }));
  return { blocks: next, blockId: destId };
}
