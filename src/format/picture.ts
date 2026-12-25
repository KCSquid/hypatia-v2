/** Sizes of pictures. A photo from a phone is far bigger than reading or
 *  printing it takes, and all of them have to fit in a backup. */

/** About 1550 by 1550: a sheet of paper stays sharp in print. Counted in all,
 *  so that a tall screenshot stays wide enough to read. */
const MAX_PIXELS = 2_400_000;
const MAX_SIDE = 8000;
export const MIN_WIDTH = 60;
/** What a page has room for, and a height that leaves room to work under it. */
const FULL_WIDTH = 640;
const FULL_HEIGHT = 440;

export function storedSize(w: number, h: number): { w: number; h: number } {
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)), MAX_SIDE / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/** How wide a new picture is shown: as big as it is, if that fits. `density` is
 *  how many of its pixels go in one of the screen's units. */
export function shownWidth(w: number, h: number, density = 1): number {
  return Math.max(Math.min(MIN_WIDTH, w), Math.round(Math.min(w / density, FULL_WIDTH, (FULL_HEIGHT * w) / h)));
}
