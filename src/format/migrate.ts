import { z } from "zod";
import {
  FORMAT_NAME,
  FORMAT_VERSION,
  fileSchema,
  newId,
  type Block,
  type HypatiaFile,
  type Page,
} from "./schema";

/** Thrown for any input that cannot be turned into pages. `message` is written
 *  for the user and is shown in the UI as-is. */
export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

// ---------------------------------------------------------------------------
// v1: the Next.js app's export format
// { id, title, createdAt, updatedAt, blocks: [{ id, type, latex, lines? }] }
// ---------------------------------------------------------------------------

const v1LineSchema = z.object({ id: z.string().optional(), latex: z.string() });
const v1BlockSchema = z.object({
  id: z.string().optional(),
  type: z.enum(["math", "text", "separator"]),
  latex: z.string().optional(),
  lines: z.array(v1LineSchema).optional(),
});
const v1PageSchema = z.object({
  title: z.string().optional(),
  createdAt: z.number().optional(),
  updatedAt: z.number().optional(),
  blocks: z.array(v1BlockSchema),
});

function fromV1(raw: unknown, now: number): Page {
  const page = parseOrThrow(v1PageSchema, raw, "Hypatia v1 page");
  const blocks: Block[] = page.blocks.map((b) => {
    switch (b.type) {
      case "math": {
        // Legacy math blocks have no `lines`; their content sits in `latex`.
        const lines =
          b.lines && b.lines.length > 0 ? b.lines : [{ latex: b.latex ?? "" }];
        return {
          id: newId(),
          kind: "math",
          lines: lines.map((l) => ({ id: newId(), latex: l.latex })),
        };
      }
      case "text":
        return { id: newId(), kind: "text", text: b.latex ?? "" };
      case "separator":
        return { id: newId(), kind: "divider" };
    }
  });
  const createdAt = page.createdAt ?? now;
  return {
    id: newId(),
    title: page.title ?? "Untitled",
    createdAt,
    updatedAt: page.updatedAt ?? createdAt,
    blocks,
  };
}

// ---------------------------------------------------------------------------
// v0: an older app's format
// { title, rows: [{ id, type: "math"|"separator", mode: "math"|"text", content, label }] }
// Text rows start with "\txt ".
// ---------------------------------------------------------------------------

const v0RowSchema = z.object({
  type: z.string(),
  mode: z.string().optional(),
  content: z.string().optional(),
  label: z.string().optional(),
});
const v0PageSchema = z.object({
  title: z.string().optional(),
  rows: z.array(v0RowSchema),
});

const TXT_PREFIX = /^\\txt\s?/;

function fromV0(raw: unknown, now: number): Page {
  const page = parseOrThrow(v0PageSchema, raw, "Hypatia v0 page");
  const blocks: Block[] = [];
  // Consecutive unlabelled math rows are grouped into one multi-line block.
  let openMath: Extract<Block, { kind: "math" }> | null = null;

  for (const row of page.rows) {
    const content = row.content ?? "";
    const label = (row.label ?? "").trim();
    if (row.type === "separator") {
      blocks.push({ id: newId(), kind: "divider" });
      openMath = null;
      continue;
    }
    const isText = row.mode === "text" || TXT_PREFIX.test(content);
    if (isText) {
      const text = content.replace(TXT_PREFIX, "");
      blocks.push({ id: newId(), kind: "text", text: label ? `${label} ${text}` : text });
      openMath = null;
      continue;
    }
    if (label) {
      blocks.push({ id: newId(), kind: "text", text: label });
      openMath = null;
    }
    if (openMath) {
      openMath.lines.push({ id: newId(), latex: content });
    } else {
      openMath = { id: newId(), kind: "math", lines: [{ id: newId(), latex: content }] };
      blocks.push(openMath);
    }
  }

  return {
    id: newId(),
    title: page.title ?? "Untitled",
    createdAt: now,
    updatedAt: now,
    blocks,
  };
}

// ---------------------------------------------------------------------------

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown, what: string): T {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue.path.length ? ` at "${issue.path.join(".")}"` : "";
  throw new MigrationError(`This doesn't look like a valid ${what}: ${issue.message}${where}.`);
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * Turns any supported Hypatia export (v0, v1, a v2 to v6 page or backup, or a
 * JSON array of any of those) into a list of current pages.
 *
 * v2 and later pages keep their ids; pages from older formats get fresh UUIDs for the
 * page, every block and every line. LaTeX strings are never modified.
 */
export function migrate(json: unknown, now: number = Date.now()): Page[] {
  if (Array.isArray(json)) return json.flatMap((item) => migrate(item, now));
  if (!isObject(json)) throw new MigrationError("This file is not a Hypatia export.");

  if ("format" in json) {
    if (json.format !== FORMAT_NAME) {
      throw new MigrationError(`Unknown file format "${String(json.format)}".`);
    }
    if (typeof json.version === "number" && json.version > FORMAT_VERSION) {
      throw new MigrationError(
        `This file was made by a newer version of Hypatia (format v${json.version}).`,
      );
    }
    const file = parseOrThrow(fileSchema, json, "Hypatia file");
    return "page" in file ? [file.page] : file.pages;
  }
  if (Array.isArray(json.blocks)) return [fromV1(json, now)];
  if (Array.isArray(json.rows)) return [fromV0(json, now)];
  throw new MigrationError("This file is not a Hypatia export (no blocks or rows found).");
}

const PICTURE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

/** The pictures that come with an export, as data URLs by name. Ones that
 *  aren't pictures are left out. */
export function picturesIn(json: unknown): Record<string, string> {
  if (Array.isArray(json)) return Object.assign({}, ...json.map(picturesIn)) as Record<string, string>;
  if (!isObject(json) || !isObject(json.pictures)) return {};
  return Object.fromEntries(
    Object.entries(json.pictures).filter((p): p is [string, string] => typeof p[1] === "string" && PICTURE.test(p[1])),
  );
}

/** Gives a page and all its blocks and lines new ids (used when importing a
 *  page whose id already exists). */
export function withFreshIds(page: Page): Page {
  return {
    ...page,
    id: newId(),
    blocks: page.blocks.map((b) =>
      b.kind === "math"
        ? { ...b, id: newId(), lines: b.lines.map((l) => ({ ...l, id: newId() })) }
        : { ...b, id: newId() },
    ),
  };
}

const withPictures = (pictures: Record<string, string>) => (Object.keys(pictures).length ? { pictures } : {});

export function exportPage(page: Page, pictures: Record<string, string> = {}): HypatiaFile {
  return { format: FORMAT_NAME, version: FORMAT_VERSION, page, ...withPictures(pictures) };
}

export function exportAll(pages: Page[], pictures: Record<string, string> = {}): HypatiaFile {
  return { format: FORMAT_NAME, version: FORMAT_VERSION, pages, ...withPictures(pictures) };
}
