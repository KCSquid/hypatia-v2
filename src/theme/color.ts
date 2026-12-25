/** Small colour maths for the themes. Colours are "#rrggbb". */

type Rgb = [number, number, number];

export const isHex = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s);

const parse = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const format = (c: Rgb): string => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** `amount` of `b` mixed into `a`: 0 is all `a`, 1 all `b`. */
export function mix(a: string, b: string, amount: number): string {
  const [x, y] = [parse(a), parse(b)];
  return format(x.map((v, i) => v + (y[i] - v) * amount) as Rgb);
}

export function alpha(hex: string, opacity: number): string {
  return `rgb(${parse(hex).join(" ")} / ${opacity})`;
}

function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast, from 1 (the same) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Black or white, whichever is easier to read on `bg`. */
export const readableOn = (bg: string): string =>
  contrast("#ffffff", bg) >= contrast("#000000", bg) ? "#ffffff" : "#000000";

/** True when a background needs light text. */
export const isDark = (bg: string): boolean => readableOn(bg) === "#ffffff";

/** `color`, moved towards black or white only as far as it takes to stand out
 *  from every one of `backgrounds`. */
export function ensureContrast(color: string, backgrounds: string[], min: number): string {
  const enough = (c: string) => backgrounds.every((b) => contrast(c, b) >= min);
  const end = readableOn(backgrounds[0]);
  for (let i = 0; i <= 20; i++) {
    const c = mix(color, end, i / 20);
    if (enough(c)) return c;
  }
  return end;
}
