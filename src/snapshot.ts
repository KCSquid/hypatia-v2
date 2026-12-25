/**
 * Pictures of things on the page, for programs that can't show them any other
 * way. A copy is drawn with the app's own styles, as it would be printed.
 */
import { convertLatexToMarkup } from "mathlive";
import type { Shot } from "./word/docx";

const PAD = 6;

const base64 = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error ?? new Error("can't read a font"));
    reader.readAsDataURL(blob);
  });

const fonts = new Map<string, Promise<string>>();
const inlineFont = (url: string) => {
  if (!fonts.has(url)) fonts.set(url, fetch(url).then((r) => r.blob()).then(base64));
  return fonts.get(url)!;
};

/** Every style of the app, with the print ones applied, and the fonts that are
 *  used in it: a picture can't load anything. */
async function stylesFor(families: Set<string>): Promise<string> {
  const out: string[] = [];
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (rule instanceof CSSMediaRule && rule.media.mediaText === "print") {
        for (const inner of rule.cssRules) if (!(inner instanceof CSSPageRule)) out.push(inner.cssText);
      } else if (rule instanceof CSSFontFaceRule) {
        if (!families.has(rule.style.getPropertyValue("font-family").replace(/["']/g, ""))) continue;
        const src = /url\(["']?([^"')]+)["']?\)/.exec(rule.style.getPropertyValue("src"))?.[1];
        if (!src) continue;
        const data = await inlineFont(new URL(src, sheet.href ?? document.baseURI).href);
        out.push(rule.cssText.replace(/src:[^;]+;/, `src: url("${data}");`));
      } else out.push(rule.cssText);
    }
  }
  return out.join("\n");
}

/** Draws an element that is on the page, whose styles come from its ancestors'
 *  classes, given as a selector for the outermost of them. */
async function draw(el: HTMLElement, width: number, height: number, scale: number, outer?: string): Promise<Shot> {
  await document.fonts.ready;
  const families = new Set<string>();
  for (const n of [el, ...el.querySelectorAll("*")]) families.add(getComputedStyle(n).fontFamily.split(",")[0].replace(/["']/g, "").trim());

  let copy = el.cloneNode(true) as HTMLElement;
  const fields = el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  copy.querySelectorAll("input, textarea").forEach((n, i) => {
    if (n instanceof HTMLInputElement) n.setAttribute("value", fields[i].value);
    else n.textContent = fields[i].value;
  });
  Object.assign(copy.style, { position: "static", width: `${width}px`, height: `${height}px`, margin: "0", visibility: "visible" });
  for (let n = el.parentElement; outer && n && !el.matches(outer); n = n.parentElement) {
    const around = n.cloneNode(false) as HTMLElement;
    Object.assign(around.style, { margin: "0", padding: "0", border: "0", width: `${width}px`, minWidth: "0", maxWidth: "none", display: "block" });
    around.append(copy);
    copy = around;
    if (n.matches(outer)) break;
  }

  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("width", String(width * scale));
  svg.setAttribute("height", String(height * scale));
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("style", document.documentElement.style.cssText);
  const style = document.createElementNS(svgNs, "style");
  style.textContent = await stylesFor(families);
  const foreign = document.createElementNS(svgNs, "foreignObject");
  foreign.setAttribute("width", "100%");
  foreign.setAttribute("height", "100%");
  const body = document.createElement("div");
  body.setAttribute("style", "font-family: var(--font); font-size: 15px; line-height: 1.5; color: #000;");
  body.append(copy);
  foreign.append(body);
  svg.append(style, foreign);

  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(img, 0, 0);
  return { type: "png", data: await png(canvas), w: width, h: height };
}

async function png(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("this browser can't make the picture");
  return new Uint8Array(await blob.arrayBuffer());
}

/** One line of math. */
export async function shootMath(latex: string, size: number, scale: number): Promise<Shot> {
  const el = document.createElement("div");
  el.style.cssText = `position: fixed; left: 0; top: 0; visibility: hidden; box-sizing: border-box; width: max-content; padding: ${PAD}px; font-size: ${size}px; white-space: nowrap; color: #000;`;
  el.innerHTML = convertLatexToMarkup(latex);
  document.body.append(el);
  try {
    // The fonts it needs may not have been used on the page yet.
    const used = [...el.querySelectorAll("*")].map((n) => getComputedStyle(n)).map((s) => `${s.fontStyle} ${s.fontWeight} ${size}px ${s.fontFamily}`);
    await Promise.all([...new Set(used)].map((f) => document.fonts.load(f).catch(() => [])));
    const { width, height } = el.getBoundingClientRect();
    return await draw(el, Math.ceil(width) + 1, Math.ceil(height), scale);
  } finally {
    el.remove();
  }
}

/** A graph or a division table, as it is on the page. */
export function shootBlock(id: string): Promise<Shot> | null {
  const el = document.querySelector(`[data-target-id="${id}"]`)?.closest<HTMLElement>(".block")?.querySelector<HTMLElement>(".sketch-canvas, .division");
  if (!el) return null;
  return draw(el, el.matches(".division") ? el.scrollWidth : el.offsetWidth, el.matches(".division") ? el.scrollHeight : el.offsetHeight, 2, ".blocks");
}

/** A stored picture in a format that Word knows; it can't open WebP. */
export async function shootPicture(blob: Blob, w: number, h: number, width: number): Promise<Shot> {
  const shown = { w: width, h: (width * h) / w };
  if (blob.type === "image/png" || blob.type === "image/jpeg")
    return { type: blob.type === "image/png" ? "png" : "jpeg", data: new Uint8Array(await blob.arrayBuffer()), ...shown };
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [w, h];
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
  if (!jpeg) throw new Error("this browser can't convert a picture");
  return { type: "jpeg", data: new Uint8Array(await jpeg.arrayBuffer()), ...shown };
}
