import { z } from "zod";

/** Current on-disk / in-DB data format. Bump FORMAT_VERSION and add a step in
 *  migrate.ts whenever this shape changes. */
export const FORMAT_NAME = "hypatia";
export const FORMAT_VERSION = 6;
/** Older ones are the same shape with less in it, so they are read as-is: v5
 *  has no pictures, headers or page breaks, v4 also no courses or pins, v3 also no subtitles, and v2 also no division and
 *  sketch blocks. */
const READABLE_VERSIONS = z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(FORMAT_VERSION)]);

export const lineSchema = z.object({
  id: z.string().min(1),
  latex: z.string(),
});

const anyBlock = {
  id: z.string().min(1),
  /** Printed at the top of a page. */
  newPage: z.boolean().optional(),
};

export const mathBlockSchema = z.object({
  ...anyBlock,
  kind: z.literal("math"),
  lines: z.array(lineSchema).min(1),
});

export const textBlockSchema = z.object({
  ...anyBlock,
  kind: z.literal("text"),
  text: z.string(),
});

export const dividerBlockSchema = z.object({
  ...anyBlock,
  kind: z.literal("divider"),
});

const coefficients = z.array(z.string()).min(2);

/** A division table. Coefficients run from the highest power down, as exact
 *  numbers ("-3", "1/2"). `cells` holds what the user typed, by cell key (see
 *  math/division.ts); blank cells are left out. */
export const divisionBlockSchema = z.object({
  ...anyBlock,
  kind: z.literal("division"),
  method: z.enum(["synthetic", "long"]),
  variable: z.string().min(1),
  dividend: coefficients,
  divisor: coefficients,
  cells: z.record(z.string()),
});

/** "ink" is black or white, whichever the theme writes in. */
export const SKETCH_COLORS = ["ink", "red", "blue", "green", "yellow", "orange", "purple", "pink"] as const;
const sketchColor = z.enum(SKETCH_COLORS).optional();

const strokeSchema = z.object({
  style: z.enum(["solid", "dashed", "open"]),
  color: sketchColor,
  /** [x0, y0, x1, y1, …] in sketch units (see editor/strokes.ts). A single
   *  point is a dot; "open" ones are open circles, for holes. */
  points: z.array(z.number()).min(2).refine((p) => p.length % 2 === 0, "points must come in pairs"),
  /** A straight line that runs on past both ends, however far you look. */
  endless: z.boolean().optional(),
});

const sketchLabelSchema = z.object({
  id: z.string().min(1),
  x: z.number(),
  y: z.number(),
  color: sketchColor,
  text: z.string(),
});

export const NOTE_COLORS = ["yellow", "pink", "blue", "green"] as const;

/** A sticky note on a graph. Position and size are in sketch units; `scale` is
 *  the size of its text and buttons, and follows the note's own size. */
const sketchNoteSchema = z.object({
  id: z.string().min(1),
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  scale: z.number().positive(),
  color: z.enum(NOTE_COLORS),
  text: z.string(),
});

/** A freehand graph sketch. `square` is the side of a grid square in sketch
 *  units; `xStep` and `yStep` are what one square is worth, as typed ("2",
 *  "pi/6"). Sketches from before the axes had numbers lack all three. */
export const sketchBlockSchema = z.object({
  ...anyBlock,
  kind: z.literal("sketch"),
  strokes: z.array(strokeSchema),
  labels: z.array(sketchLabelSchema),
  notes: z.array(sketchNoteSchema).optional(),
  square: z.number().positive().optional(),
  xStep: z.string().optional(),
  yStep: z.string().optional(),
  /** Where the graph was left: the sketch point in the middle, and the zoom. */
  view: z.object({ x: z.number(), y: z.number(), zoom: z.number().positive() }).optional(),
});

/** A picture, by its name in store/pictures.ts. `w` and `h` are its size in
 *  pixels, and `width` is how wide it is shown, if the page has the room. */
export const pictureBlockSchema = z.object({
  ...anyBlock,
  kind: z.literal("picture"),
  picture: z.string().min(1),
  w: z.number().positive(),
  h: z.number().positive(),
  width: z.number().positive(),
});

export const blockSchema = z.discriminatedUnion("kind", [
  mathBlockSchema,
  textBlockSchema,
  dividerBlockSchema,
  divisionBlockSchema,
  sketchBlockSchema,
  pictureBlockSchema,
]);

export const pageSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  /** A line under the title, like "4.2 #6. Factor fully". */
  subtitle: z.string().optional(),
  /** Who handed it in, for what and when, as printed over the title. */
  header: z.object({ name: z.string(), course: z.string(), date: z.string() }).optional(),
  /** The course it is filed under, by name. A course is nothing more than the
   *  pages that name it. */
  course: z.string().min(1).optional(),
  /** Kept at the top of the sidebar. */
  pinned: z.boolean().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
  blocks: z.array(blockSchema),
});

/** The pictures on the pages of a file, as data URLs by name. */
const picturesSchema = z.record(z.string()).optional();

export const fileSchema = z.union([
  z.object({
    format: z.literal(FORMAT_NAME),
    version: READABLE_VERSIONS,
    page: pageSchema,
    pictures: picturesSchema,
  }),
  z.object({
    format: z.literal(FORMAT_NAME),
    version: READABLE_VERSIONS,
    pages: z.array(pageSchema),
    pictures: picturesSchema,
  }),
]);

export type Line = z.infer<typeof lineSchema>;
export type MathBlock = z.infer<typeof mathBlockSchema>;
export type TextBlock = z.infer<typeof textBlockSchema>;
export type DividerBlock = z.infer<typeof dividerBlockSchema>;
export type DivisionBlock = z.infer<typeof divisionBlockSchema>;
export type Stroke = z.infer<typeof strokeSchema>;
export type SketchColor = (typeof SKETCH_COLORS)[number];
export type SketchNote = z.infer<typeof sketchNoteSchema>;
export type NoteColor = SketchNote["color"];
export type SketchLabel = z.infer<typeof sketchLabelSchema>;
export type SketchBlock = z.infer<typeof sketchBlockSchema>;
export type SketchDrawing = Pick<SketchBlock, "strokes" | "labels" | "notes" | "xStep" | "yStep">;
export type PictureBlock = z.infer<typeof pictureBlockSchema>;
export type Block = z.infer<typeof blockSchema>;
export type Page = z.infer<typeof pageSchema>;
export type PageHeader = NonNullable<Page["header"]>;
/** Where a page is kept, as opposed to what is on it. */
export type Filing = Pick<Page, "course" | "pinned">;
export type HypatiaFile = z.infer<typeof fileSchema>;

export function newId(): string {
  return crypto.randomUUID();
}
