# Hypatia

A minimal, keyboard-first math notebook. Write multi-step algebra and trig
work line by line; lines ending in `=` get the answer as ghost text (Tab
accepts), and Simplify / Expand / Factor put their result on a new line so
the steps survive.

Vite + React 19 + TypeScript, MathLive for editing, Compute Engine for math,
Dexie (IndexedDB) for storage, zustand for state.

```sh
pnpm install
pnpm dev          # http://localhost:5173
pnpm test         # vitest: format, converter, compute, store
pnpm lint
pnpm build        # type-check + production build (works offline)
pnpm convert <in.json> [out.json]   # any old export → format v2
```

## Layout

| Path | What |
|---|---|
| `src/format/` | Data format v2 (zod schemas) and `migrate()`: v0 / v1 / v2 → v2 |
| `src/math/engine.ts` | The single ComputeEngine: suggestions, simplify, expand, factor |
| `src/store/notebook.ts` | The store: single source of truth, debounced saves, undo/redo, pages, import/export |
| `src/store/ops.ts` | Pure block/line operations |
| `src/keymap.ts` | Every shortcut; the shortcut sheet is generated from it |
| `src/commands.ts` | Command implementations and the one global key handler |
| `src/editor/` | Math lines (MathLive), text blocks, dividers, focus registry |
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
- Title and blocks are one record with one writer.

## Data format

```jsonc
{ "format": "hypatia", "version": 2,
  "page": { "id", "title", "createdAt", "updatedAt",
    "blocks": [ { "id", "kind": "math", "lines": [ { "id", "latex" } ] },
                { "id", "kind": "text", "text" },
                { "id", "kind": "divider" } ] } }
```

"Export all" writes `{ "format": "hypatia", "version": 2, "pages": [...] }`.
Import accepts that, single pages, the old app's v1 export
(`{ title, blocks: [{ type, latex, lines }] }`) and the older v0 format
(`{ title, rows: [...] }`). Older formats get fresh ids; LaTeX is kept
byte-for-byte.

## Moving from the old app

The old app's pages live in IndexedDB on its own origin (e.g.
`localhost:3000`), which this app cannot read. Export each page from the old
app, then use Ctrl+K → Import… here (you can select several files at once).
