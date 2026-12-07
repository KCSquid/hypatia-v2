# Manual test script

Automated tests (`pnpm test`) cover the data format, the converter, the
compute engine and the store (no stale writes, one writer, flush on page
switch, undo/redo, import/export). This script covers what needs a real
browser and real keystrokes. Run it against `pnpm dev` and again against
`pnpm build && pnpm preview` (for the offline check).

In dev builds, `window.__hypatia` exposes the store (`notebook`) and the
focus registry (`focus`) so you can read the true state from the console:

```js
const s = __hypatia.notebook.useNotebook.getState();
s.page.blocks.map(b => b.kind === "math" ? b.lines.map(l => l.latex) : b.kind)
```

## 1. Typing never loses or reverts input

1. New page. Type a title, press **Enter**, then type as fast as you can,
   without pausing: `ab` **Enter** `cd` **Enter** `ef` **Enter** **Backspace** **Backspace** `g`.
   - Expect three lines `ab`, `cd`, `eg`, caret at the end of `eg`.
   - The store (console snippet above) matches the screen exactly.
2. Click into line 1, type `x`, click into line 3, type `y`, click the title
   and type `!` — all within a second. Wait for "Saved". Reload.
   - All three edits are there.
3. Type in a line and reload **immediately** (Ctrl+R) while the indicator
   still says "Saving…". The edit survives (flush on `pagehide`).
4. Type in a line, then within half a second switch pages from the sidebar,
   then switch back. The edit is there.
5. While typing anywhere, the caret never jumps and no text reappears or
   disappears on its own.

## 2. Real data

1. Import `tests/fixtures/v1-trig-identities.json` (Ctrl+K → Import…).
   - Title "Lots of Trigonometric Identities", 31 math blocks, 3 dividers,
     210 lines (`document.querySelectorAll("math-field").length === 210`).
2. Ctrl+K → Export page. Re-import the exported file: a second identical copy
   appears (new ids).
3. `pnpm convert tests/fixtures/v1-trig-identities.json out.json` prints
   "34 blocks, 210 math lines".
4. Import something that is not a Hypatia file: a readable error toast
   appears; nothing is added.

## 3. Math

1. Degrees (sidebar or Ctrl+K → Use degrees): type `sin(30)=` — ghost `0.5`
   appears; **Tab** accepts it.
2. Radians: type `sin(\pi/6)=` (type `pi` for π) — ghost `0.5`.
3. Type `(x+1)^2`, press **Ctrl+Shift+E** — `x^2+2x+1` appears on a new line
   below with an "expanded" label; the original line is unchanged.
4. **Ctrl+Shift+F** on `x^2-1` → `(x-1)(x+1)`; **Ctrl+Shift+S** on
   `\sin^2x+\cos^2x` → `1`. On `x+1` simplify shows "no change".
5. In degrees, simplify `\sin(90)+x` → `x+1`; in radians it doesn't.

## 4. Keyboard

1. Ctrl+/ opens the shortcut sheet. Try every entry; each does what it says.
   The sheet is generated from `src/keymap.ts`, so it cannot drift.
2. ↑/↓ at the top/bottom edge of a line, ←/→ at its ends, move between lines
   and blocks. Alt+↑/↓ moves a line (crossing into the next block at the
   edge), Alt+Shift+↑/↓ moves a block.
3. Ctrl+Z after deleting/moving a line or block restores it; Ctrl+Z right
   after typing undoes the typing inside the line instead.
4. Delete a page from the sidebar; "Undo" in the toast brings it back.
5. Ctrl+K reaches: pages, New page, Rename, theme, angle, Export page,
   Export all, Import, Undo/Redo, sidebar, shortcuts, Delete page.

## 5. Offline

1. `pnpm build && pnpm preview`, open the app once, then stop the network
   (DevTools → Network → Offline) and reload. The app loads and math renders
   with its fonts (everything is bundled; nothing comes from a CDN).
