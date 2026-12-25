# Hypatia

A minimal, keyboard-first math notebook. Write multi-step algebra and trig
work line by line (Shift+Enter copies a line down to edit into the next step), fill in synthetic and long division tables, and
sketch graphs freehand. Text blocks hold headings, lists and math among the
words, for word problems and notes.

It is a tool for learning, so it never does your steps for you. It lays out
the table, flags mistakes without giving the answer, and works as a calculator:
a line ending in `=` gets its value as ghost text (Tab accepts), but only when
there are no variables in it (`2\sin(\pi/5)=`, not `2x+4=`).

It also checks your steps: a line that doesn't follow from the ones above gets a
red bar beside it, without saying why.

Vite + React 19 + TypeScript, MathLive for editing, Compute Engine for math,
Dexie (IndexedDB) for storage, zustand for state.

```sh
pnpm install
pnpm dev          # http://localhost:5173
pnpm test         # vitest: format, converter, compute, steps, store, undo, saving, courses, search, text, pictures, keys
pnpm lint
pnpm build        # type-check + production build (works offline)
pnpm convert <in.json> [out.json]   # any old export → current format
```

## Layout

| Path | What |
|---|---|
| `src/format/` | Data format v6 (zod schemas) and `migrate()`: v0 to v5 → v6 |
| `src/format/text.ts` | The rules for math, headings and lists in a text block |
| `src/math/exact.ts` | Exact answers after `=`: unreduced fractions, multiples of π, roots |
| `src/math/engine.ts` | The single ComputeEngine: calculator answers, parsing |
| `src/math/division.ts` | Division tables: reading the problem, layout, checking |
| `src/math/steps.ts` | Checking steps: whether a line follows from the ones above |
| `src/pictures.ts` | Pasting, dropping and picking pictures, and making them smaller |
| `src/store/pictures.ts` | Where the pictures are kept, and how they go in files |
| `src/store/notebook.ts` | The store: single source of truth, debounced saves, undo/redo, pages, import/export |
| `src/store/ops.ts` | Pure block/line operations |
| `src/store/sidebar.ts` | The sidebar: beside the page, or over it on a narrow screen |
| `src/search.ts` | Search inside pages; math is compared as you'd type it, not as LaTeX |
| `src/components/Courses.tsx` | Choosing, naming and renaming a course |
| `src/questions.ts`, `src/practice.ts` | Telling questions from work; the practice copy, and covering the work |
| `src/editor/covers.ts` | The covers on the page |
| `src/handIn.ts` | The Word file, and copying a line to other programs |
| `src/word/` | LaTeX to Word equations and MathML, and the .docx file itself |
| `src/snapshot.ts` | Pictures of math, graphs and tables |
| `src/theme/themes.ts` | Every theme and accent, and the colour tokens made from them. Add a theme here |
| `src/store/settings.ts` | Settings, kept in localStorage; puts the theme on the page |
| `src/styles.css` | All styling, through those tokens; the easing curves, animations and print styles too |
| `src/motion.ts` | Movement CSS can't do: things leaving, blocks sliding. Focus and keys never wait for it |
| `src/keymap.ts` | Every shortcut; the shortcut sheet is generated from it |
| `src/commands.ts` | Command implementations and the one global key handler |
| `src/editor/` | Math lines (MathLive), text blocks, dividers, division tables, sketches, focus registry |
| `src/editor/mathField.ts` | Everything about MathLive itself: its options, and what it needs help with |
| `src/editor/textEditor.ts` | The editor of a text block. It never lets the browser edit the page, except while a word is composed |
| `scripts/convert.ts` | The `pnpm convert` CLI |
| `scripts/offline.ts`, `scripts/sw.js` | The service worker, written at build time with a list of every file |
| `TESTING.md` | Manual test script for what needs a real browser |

## How saving works

- The store holds the open page. Every edit is a store action that builds on
  the store's current state, so there are no stale snapshots.
- Editors are uncontrolled: a line is filled from the store once and then only
  reports edits. The store never writes into a field you are typing in. Undo
  and redo give the editors that changed their new value; opening a page
  remounts them all.
- There is one undo history per page. Typing, moving, deleting and drawing are
  all steps in it, in the order they were done.
- A line is plain markup until it is near the screen or gets the focus, so long
  pages open quickly.
- The page is saved 500 ms after the last change, and immediately on page
  switch, when the tab is hidden, and on `pagehide` / `beforeunload`.
- If a save fails, it is tried again every 5 seconds, and you can't leave the
  page until it works.
- Title, subtitle and blocks are one record with one writer.
- A page's course and pin are saved apart from that, at once, and don't count as
  a change to the page: its date stays, and undo leaves them alone. A course is
  only a name on its pages, so it is gone when the last one leaves it.
- Tabs tell each other what they save. If two wrote on the same page, the other
  version is kept as a page of its own.
- Pages are only in this browser. After two weeks without a backup the app
  offers one.

## How steps are checked

- A block of math is one piece of working. An empty line in it, or an answer like
  `x = 3`, ends that piece. Each line is held against the lines above it as they
  are written, so a slip is marked once, where it happened.
- Nothing is solved. Expressions are compared by their values in a few places, and
  equations by whether the solutions of one are solutions of the other.
- A wrong mark is worse than a missed mistake, so when in doubt there is none:
  equations with two unknowns (they can be a system), `y =` lines, calculus, units,
  a lost solution (it can be one case of several), and lines that could just as
  well be separate questions. A first wrong step is often marked only after the
  next one, which shows that these lines are steps.
- Rounding is allowed for, and angles may be in degrees or radians, whatever the
  calculator is set to.
- A line is checked when you leave it. The switch is in the sidebar.
- `tests/fixtures/right-steps.txt` has correct work that must never get a mark. Add
  to it when one turns up.

## How pictures are kept

- They are in a table of their own, and a page only has their names. So typing on a
  page never saves its pictures again, and opening the app doesn't load them.
- A picture is named after its contents (SHA-256), so the same one is stored once,
  and restoring a backup never doubles it.
- They are stored at 2.4 megapixels at most, as WebP (JPEG where the browser can't
  write that). Drawing them again also drops what a camera adds, like the place a
  photo was taken. Only small PNG and GIF files are kept as they are.
- Deleting a picture from a page doesn't delete it from the table, because undo may
  bring it back. When the app starts, it removes the ones no page has had for a week.

## How practising works

- The first line of a piece of working is its question; `src/questions.ts` tells it
  from the work, with `questionLines()` from the step checker for blocks that have
  several. Text, pictures and dividers belong to the question, tables and graphs to
  the work.
- Where that can't be told, a copy keeps the line and the cover hides it: a missing
  question is worse than an answer too many, and a cover is one click away.
- Covering changes nothing on the page. The editors stay as they are and get
  `inert`, and any change to the page ends it.

## How work is handed in

- A page is printed by the browser. Questions are kept whole by styles alone; only
  one that takes most of a sheet is marked, just before printing, as free to break.
- A Word file is made here, without a library: `src/word/` writes the XML and the
  zip. Math becomes Word's own equations, which Google Docs opens too.
- Math is converted completely or not at all. If something in a line isn't known to
  `src/word/math.ts`, the whole line becomes a picture, so nothing goes missing.
- Pictures of math, graphs and tables are drawn by `src/snapshot.ts` from the app's
  own styles, as they would be printed.

## Data format

```jsonc
{ "format": "hypatia", "version": 6,
  "page": { "id", "title", "subtitle"?, "course"?, "pinned"?, "createdAt", "updatedAt",
    "header"?: { "name", "course", "date" },
    "blocks": [ { "id", "kind": "math", "lines": [ { "id", "latex" } ] },
                { "id", "kind": "text", "text" },
                { "id", "kind": "divider" },
                { "id", "kind": "division", "method": "synthetic" | "long", "variable",
                  "dividend": ["1", "0", "-4"], "divisor": ["1", "-2"],
                  "cells": { "s0": "1" } },
                { "id", "kind": "sketch", "square": 30, "xStep": "1", "yStep": "pi/6",
                  "strokes": [ { "style": "solid" | "dashed" | "open", "color": "red", "points": [x0, y0, x1, y1], "endless": true } ],
                  "notes": [ { "id", "x", "y", "w", "h", "scale", "color": "yellow", "text" } ],
                  "view": { "x", "y", "zoom" },
                  "labels": [ { "id", "x", "y", "color", "text" } ] },
                { "id", "kind": "picture", "picture": "<name>", "w": 1789, "h": 1341, "width": 587 } ] },
  "pictures": { "<name>": "data:image/webp;base64,…" } }
```

`pictures` has every picture on the pages of the file, if there are any. Any block
can have `"newPage": true`, which has it printed at the top of a sheet.

The text of a text block is plain, with a few marks: `\(x^2\)` is math (LaTeX), and
a line that starts with `# ` or `## ` is a heading, with `- ` a point, and with
`1. ` or `a) ` a numbered one. Two spaces before a point put it further in.

"Export all" writes `{ "format": "hypatia", "version": 6, "pages": [...] }`, plus
an `"unreadable"` list if some stored pages can't be opened. Importing such a
backup only adds what is missing or has changed.
Import accepts that, single pages, v5 files (the same without pictures, headers and page breaks), v4 files (also without courses and pins), v3 files (also without subtitles), v2 files (also without divisions and sketches), the old app's v1 export
(`{ title, blocks: [{ type, latex, lines }] }`) and the older v0 format
(`{ title, rows: [...] }`). Older formats get fresh ids; LaTeX is kept
byte-for-byte.

## Moving from the old app

The old app's pages live in IndexedDB on its own origin (e.g.
`localhost:3000`), which this app cannot read. Export each page from the old
app, then use Ctrl+K → Import… here (you can select several files at once).
