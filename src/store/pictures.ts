/**
 * Where the pictures themselves are kept: apart from the pages, which only
 * name them, so that saving a page and opening the app stay quick.
 *
 * A picture is named after its contents, so the same one is stored once and
 * means the same in every backup. Nothing deletes one right away, since undo or
 * another tab may still want it: tidyPictures does, once none has for a week.
 */
import { db, type StoredPicture } from "./db";

const WEEK = 7 * 24 * 60 * 60 * 1000;

async function nameOf(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stores a picture and returns its name. */
export async function putPicture(data: Uint8Array<ArrayBuffer>, type: string): Promise<string> {
  const id = await nameOf(data);
  await db.pictures.put({ id, type, data });
  return id;
}

export async function getPicture(id: string): Promise<Blob | null> {
  const stored = await db.pictures.get(id);
  return stored ? new Blob([stored.data], { type: stored.type }) : null;
}

/** The names of the pictures in anything made of pages, even ones that can't
 *  be read. */
export function picturesOn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) picturesOn(v, found);
  else if (typeof value === "object" && value !== null) {
    const { kind, picture } = value as Record<string, unknown>;
    if (kind === "picture" && typeof picture === "string") found.add(picture);
    for (const v of Object.values(value)) if (typeof v === "object") picturesOn(v, found);
  }
  return found;
}

/** Removes pictures that no page has used for a week. */
export async function tidyPictures(now = Date.now()): Promise<void> {
  if (!(await db.pictures.count())) return;
  await db.transaction("rw", db.pages, db.pictures, async () => {
    const used = new Set<string>();
    await db.pages.each((page) => void picturesOn(page, used));
    const marks = new Map<string, number | undefined>();
    await db.pictures.each((p) => void marks.set(p.id, p.unused));
    for (const [id, unused] of marks) {
      if (used.has(id)) {
        if (unused !== undefined) await db.pictures.update(id, { unused: undefined });
      } else if (unused === undefined) await db.pictures.update(id, { unused: now });
      else if (now - unused > WEEK) await db.pictures.delete(id);
    }
  });
}

// ---------------------------------------------------------------------------
// In files
// ---------------------------------------------------------------------------

function toDataUrl({ type, data }: StoredPicture): string {
  let text = "";
  for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(text)}`;
}

function fromDataUrl(id: string, url: string): StoredPicture[] {
  try {
    const data = Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    return [{ id, type: url.slice(5, url.indexOf(";")), data }];
  } catch {
    return []; // damaged: no reason to keep the pages out
  }
}

/** The pictures on some pages, as they go in a file. */
export async function packPictures(pages: unknown): Promise<Record<string, string>> {
  const stored = await db.pictures.bulkGet([...picturesOn(pages)]);
  return Object.fromEntries(stored.flatMap((p) => (p ? [[p.id, toDataUrl(p)]] : [])));
}

/** Stores those of a file that aren't here yet. */
export async function unpackPictures(pictures: Record<string, string>): Promise<void> {
  const here = new Set(await db.pictures.toCollection().primaryKeys());
  await db.pictures.bulkPut(
    Object.entries(pictures).flatMap(([id, url]) => (here.has(id) ? [] : fromDataUrl(id, url))),
  );
}
