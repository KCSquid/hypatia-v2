/**
 * Getting pictures onto the page: pasted, dropped or picked. They are made
 * smaller and stored first (see store/pictures.ts), and then added.
 */
import { currentTarget } from "./commands";
import { getEditor } from "./editor/focus";
import type { PictureBlock } from "./format/schema";
import { shownWidth, storedSize } from "./format/picture";
import { addPictures, setPicture, useNotebook } from "./store/notebook";
import { targetId, type Target } from "./store/ops";
import { getPicture, putPicture } from "./store/pictures";
import { isDialogOpen, toast, useUI } from "./store/ui";

type Stored = Pick<PictureBlock, "picture" | "w" | "h">;

const QUALITY = 0.85;
/** Smaller than this, a screenshot is kept exactly as it is. */
const SMALL = 500_000;

const isPicture = (f: File) => f.type.startsWith("image/") || /\.(heic|heif|avif)$/i.test(f.name);

async function decode(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("no size");
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, QUALITY));

/** Draws a picture on white, turned if asked, and stores it. This also leaves
 *  out what a camera adds, like where the photo was taken. */
async function store(img: HTMLImageElement, w: number, h: number, turned = false): Promise<Stored> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = turned ? [h, w] : [w, h];
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.imageSmoothingQuality = "high";
  if (turned) {
    c.translate(h, 0);
    c.rotate(Math.PI / 2);
  }
  c.drawImage(img, 0, 0, w, h);
  // Browsers that can't write WebP give a PNG instead, which is big for a photo.
  let blob = await encode(canvas, "image/webp");
  if (blob?.type !== "image/webp") blob = await encode(canvas, "image/jpeg");
  if (!blob) throw new Error("this browser can't save it");
  return { picture: await putPicture(new Uint8Array(await blob.arrayBuffer()), blob.type), w: canvas.width, h: canvas.height };
}

async function take(file: File): Promise<Stored> {
  const img = await decode(file);
  const [w, h] = [img.naturalWidth, img.naturalHeight];
  const size = storedSize(w, h);
  if (file.size < SMALL && size.w === w && /^image\/(png|gif)$/.test(file.type)) {
    return { picture: await putPicture(new Uint8Array(await file.arrayBuffer()), file.type), w, h };
  }
  return store(img, size.w, size.h);
}

/** Adds the pictures among some files, all as one step to undo. */
async function add(files: File[], place: Target | number | null) {
  const pageId = useNotebook.getState().page?.id;
  const taken: Omit<PictureBlock, "id" | "kind">[] = [];
  for (const file of files) {
    try {
      const p = await take(file);
      taken.push({ ...p, width: shownWidth(p.w, p.h, file.type === "image/png" ? devicePixelRatio : 1) });
    } catch (e) {
      const name = file.name ? `“${file.name}”` : "That picture";
      const why = e instanceof DOMException && e.name === "EncodingError";
      toast(why ? `${name} can't be opened here. Save it as a JPEG or PNG first.` : `Couldn't add ${name}: ${(e as Error).message}`, { kind: "error" });
    }
  }
  if (!taken.length) return;
  if (useNotebook.getState().page?.id !== pageId) toast("The picture wasn't added, because you opened another page.");
  else addPictures(place, taken);
}

/** Turns a picture a quarter to the right. It keeps its size on the page. */
export async function turnPicture(block: PictureBlock) {
  try {
    const blob = await getPicture(block.picture);
    if (!blob) return;
    const turned = await store(await decode(blob), block.w, block.h, true);
    setPicture(block.id, { ...turned, width: Math.round((block.width * block.h) / block.w) });
  } catch (e) {
    toast(`Couldn't turn the picture: ${(e as Error).message}`, { kind: "error" });
  }
}

/** Opens the file picker, which on a phone offers the camera too. */
export function pickPictures(place: Target | null) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.multiple = true;
  input.onchange = () => void add([...(input.files ?? [])], place);
  input.click();
}

/** The page is out of sight, so nothing should land on it. */
function isCovered(): boolean {
  if (isDialogOpen(useUI.getState())) return true;
  const target = currentTarget();
  return !!target && !!getEditor(targetId(target))?.sketch?.isFull();
}

function onPaste(e: ClipboardEvent) {
  const data = e.clipboardData;
  const files = [...(data?.files ?? [])].filter(isPicture);
  if (!files.length || isCovered()) return;
  // Word and Excel add a picture of the text you copied; a copied file comes
  // with its name.
  const text = data!.getData("text/plain").trim();
  if (text && !files.some((f) => text.endsWith(f.name))) return;
  e.preventDefault();
  e.stopPropagation();
  void add(files, currentTarget());
}

// ---------------------------------------------------------------------------
// Dropping
// ---------------------------------------------------------------------------

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");

function mark(at: number | null) {
  const blocks = document.querySelectorAll<HTMLElement>(".blocks > .block");
  blocks.forEach((b, i) => {
    if (at !== null && i === at - 1) b.dataset.drop = "after";
    else if (at === 0 && i === 0) b.dataset.drop = "before";
    else delete b.dataset.drop;
  });
}

/** Between which blocks the mouse is. */
function placeAt(y: number): number {
  const blocks = [...document.querySelectorAll(".blocks > .block")];
  const under = blocks.findIndex((b) => {
    const { top, height } = b.getBoundingClientRect();
    return y < top + height / 2;
  });
  return under < 0 ? blocks.length : under;
}

function onDragOver(e: DragEvent) {
  if (!hasFiles(e)) return;
  e.preventDefault(); // or the browser opens the file instead of Hypatia
  e.stopPropagation();
  const ok = !isCovered();
  e.dataTransfer!.dropEffect = ok ? "copy" : "none";
  mark(ok ? placeAt(e.clientY) : null);
}

function onDrop(e: DragEvent) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.stopPropagation();
  mark(null);
  if (isCovered()) return;
  const files = [...e.dataTransfer!.files];
  const pictures = files.filter(isPicture);
  if (pictures.length) void add(pictures, placeAt(e.clientY));
  else if (files.length) toast("Only pictures can be dropped on a page. To open a Hypatia file, use Import in Ctrl+K.");
}

const onDragLeave = (e: DragEvent) => {
  if (!e.relatedTarget) mark(null);
};

/** Takes pictures from anywhere in the window, before the fields get them. */
export function listenForPictures(): () => void {
  const stop = new AbortController();
  const options = { capture: true, signal: stop.signal };
  window.addEventListener("paste", onPaste, options);
  window.addEventListener("dragover", onDragOver, options);
  window.addEventListener("dragleave", onDragLeave, options);
  window.addEventListener("drop", onDrop, options);
  return () => stop.abort();
}
