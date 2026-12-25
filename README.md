# Hypatia

A minimal, keyboard-first math notebook. Write multi-step algebra and trig
work line by line, fill in synthetic and long division tables, and
sketch graphs freehand.

It is a tool for learning, so it never does your steps for you. It lays out
the table, flags mistakes without giving the answer, and works as a calculator:
a line ending in `=` gets its value as ghost text (Tab accepts), but only when
there are no variables in it (`2\sin(\pi/5)=`, not `2x+4=`).

Vite + React 19 + TypeScript, MathLive for editing, Compute Engine for math,
Dexie (IndexedDB) for storage, zustand for state.

```sh
pnpm install
pnpm dev          # http://localhost:5173
pnpm test         # vitest: format, converter, compute, store
pnpm lint
pnpm build        # type-check + production build (works offline)
pnpm convert <in.json> [out.json]   # any old export → current format
```

## Layout

| Path | What |
|---|---|
| `src/format/` | Data format v4 (zod schemas) and `migrate()`: v0 to v3 → v4 |
| `src/math/exact.ts` | Exact answers after `=`: unreduced fractions, multiples of π, roots |
| `src/math/engine.ts` | The single ComputeEngine: calculator answers, parsing |
| `src/math/division.ts` | Division tables: reading the problem, layout, checking |
| `src/store/notebook.ts` | The store: single source of truth, debounced saves, undo/redo, pages, import/export |
| `src/store/ops.ts` | Pure block/line operations |
| `src/theme/themes.ts` | Every theme and accent, and the colour tokens made from them. Add a theme here |
| `src/store/settings.ts` | Settings, kept in localStorage; puts the theme on the page |
| `src/styles.css` | All styling, through those tokens; the easing curves, animations and print styles too |
| `src/motion.ts` | Movement CSS can't do: things leaving, blocks sliding. Focus and keys never wait for it |
| `src/keymap.ts` | Every shortcut; the shortcut sheet is generated from it |
| `src/commands.ts` | Command implementations and the one global key handler |
| `src/editor/` | Math lines (MathLive), text blocks, dividers, division tables, sketches, focus registry |
| `scripts/convert.ts` | The `pnpm convert` CLI |
| `TESTING.md` | Manual test script for what needs a real browser |

## How saving works

- The store holds the open page. Every edit is a store action that builds on
  the store's current state, so there are no stale snapshots.
- Editors are uncontrolled: a line is filled from the store once and then only
  reports edits. The store never writes into a field you are typing in. On
  undo/redo or page open, the page's editors are remounted from the store.
- The page is saved 500 ms after the last change, and immediately on page
  switch, when the tab is hidden, and on `pagehide` / `beforeunload`.
- Title, subtitle and blocks are one record with one writer.

## Data format

```jsonc
{ "format": "hypatia", "version": 4,
  "page": { "id", "title", "subtitle"?, "createdAt", "updatedAt",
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
                  "labels": [ { "id", "x", "y", "color", "text" } ] } ] } }
```

"Export all" writes `{ "format": "hypatia", "version": 4, "pages": [...] }`.
Import accepts that, single pages, v3 files (the same without subtitles), v2 files (also without divisions and sketches), the old app's v1 export
(`{ title, blocks: [{ type, latex, lines }] }`) and the older v0 format
(`{ title, rows: [...] }`). Older formats get fresh ids; LaTeX is kept
byte-for-byte.

## Moving from the old app

The old app's pages live in IndexedDB on its own origin (e.g.
`localhost:3000`), which this app cannot read. Export each page from the old
app, then use Ctrl+K → Import… here (you can select several files at once).
