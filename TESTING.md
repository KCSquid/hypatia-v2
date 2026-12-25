# Manual test script

Automated tests (`pnpm test`) cover the data format, the converter, the
calculator, division checking and the store (no stale writes, one writer, flush on page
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

1. Degrees (sidebar or Ctrl+K → Use degrees): type `sin(30)=` — ghost `1/2`
   appears; **Tab** accepts it.
2. Radians: type `sin(\pi/6)=` (type `pi` for π) — ghost `1/2`.
   Type `9pi/4 - pi/4 =`: `8π/4`. Accept it and type `=` again: `2π`; again: a
   decimal. Set the sidebar to **Decimal**: the first answer is `6.283185307`.
3. Type `2x+4=` and `x-x=` — no ghost: only calculator input is answered.
4. Type `(x^3-7x+6)/(x-2)`, press **Ctrl+Shift+S**. A table opens under the
   line with `2` on the left and `1 0 -7 6` on top, caret in the first cell.
   Type `1` `2` `2` `4` `-3` `-6` `0`, pressing **Space** after each: nothing
   turns red, and the last Space moves to a new line. With a divisor like `2x-1`,
   a note then says the bottom row isn't the quotient yet.
5. Change a number to a wrong one and leave the cell: only that cell and
   numbers that no longer follow from it turn red. The right number is never
   shown.
6. Same line, **Ctrl+Shift+L**: a long division table. Fill it the same way.
   `3x^2` in an x² column counts as `3`; in another column it is wrong.
7. **Shift+Tab**, **Backspace** in a blank cell, and the arrow keys move
   between cells. Reload: the numbers are still there.
8. Press Ctrl+Shift+S on a line that isn't a division: a message says what to
   write; nothing is added.

### Sketches

1. **Ctrl+Shift+G** on a line adds a graph under it and opens it full screen.
   On the page it is only a preview: clicking it, or **F**, opens it again.
   Everything below happens full screen. Draw a curve; click
   once for a dot; hold **Shift** for a straight line.
   With Shift, the pen, **S** and **D** all snap both ends to your dots or to
   common points, and an almost level or upright line becomes exactly so.
2. **D**, then drag: a dashed line. **L**, click, type `x = 2`, **Enter**: a
   label; clicking away from an empty one removes it. **E**, then drag: only
   what you touch is rubbed out.
3. **Ctrl+Z** / **Ctrl+Y** step through the drawing without touching lines
   typed elsewhere. Reload: the sketch is still there.
4. **Enter** goes back to the page, and again moves on to the line below.
   **Backspace** on a blank preview
   deletes it.
5. **1**–**7** and **0** change the colour of what you draw next.
6. With the pen, a faint ring shows where a dot will land; it pulls to whole,
   half and third squares. Hovering a dot shows its coordinates. Holding
   **Ctrl** shows the cursor's. Hovering a curve shows nothing.
7. **A**, `2, -3`, **Enter**, `pi/2, 1`, **Enter**: two dots; the box stays open
   until **Esc**. A point off the graph zooms out to show it;
   one too far out is refused with a message.
8. **M**: drag a dot or label; drag an empty spot to move the whole graph (the
   middle mouse button does that with any tool). Click a dot and type to place it exactly.
9. Tools are on the left, settings on the right, and the math above the graph
   floats on it; its button hides it and brings it back. **Esc**, **Enter** or **F** goes
   back; Esc in the point box only closes the box.
10. Set the x step to `pi/6`: the numbers change and everything drawn keeps its
   coordinates. Set it back: anything that went off the graph returns.
11. Scroll over the graph: it zooms around the cursor, the numbers
   change to suit, and lines keep their thickness. On the
   page, scrolling over the preview scrolls the page. **Home** goes back. Reload: the
   zoom is remembered.
12. **S**, then drag: a straight line. **O**, then click: an open circle.
13. In the point box, `-(2/2)+3, 2^3-7` shows `= (2, 1)` before you press Enter.
14. **N**, click, type: a sticky note. Drag it to move it, its corner to resize
   it, text and buttons included; pick a colour or delete it from its top strip. Click it to edit. Each of
   these is one **Ctrl+Z**. It grows when the text needs room.
15. **X**, then click a straight or dashed line: it runs past both ends, also
   after zooming, moving around and going back to the page. Click it again: it
   is as you drew it. The eraser removes an endless line as a whole.

## 4. Keyboard

1. Ctrl+/ opens the shortcut sheet. Try every entry; each does what it says.
   The sheet is generated from `src/keymap.ts`, so it cannot drift.
2. ↑/↓ at the top/bottom edge of a line, ←/→ at its ends, move between lines
   and blocks. Alt+↑/↓ moves a line (crossing into the next block at the
   edge), Alt+Shift+↑/↓ moves a block.
3. Ctrl+Z after deleting/moving a line or block restores it; Ctrl+Z right
   after typing undoes the typing inside the line instead.
4. Delete a page from the sidebar; "Undo" in the toast brings it back.
5. Ctrl+K reaches: pages, New page, Rename, theme, light/dark, text size, angle,
   Print, Export page, Export all, Import, Undo/Redo, sidebar, shortcuts, Delete
   page. Typing a theme's name finds it, and part of a subtitle finds its page.
6. The bar at the bottom adds below the block you are in, or at the end of the
   page when you are in none.

## 5. Looks

1. Sidebar → Theme: every pick shows on the page at once. **Esc** or a click
   outside closes it. Light and Dark each remember their own theme, accent and
   background. Reload: all of it is kept.
2. Pick a very dark, a very light and a mid-grey background: text stays
   readable.
3. **Ctrl+Shift+.** and **Ctrl+Shift+,** change the size of what is on the page,
   not of the app around it.
4. Hide the sidebar: the angle unit shows at the top right, and a click switches it.
5. Ctrl+K → Print or save as PDF, from a dark theme, with fractions, a table
   and a graph: only the page, black on white, with every line in it.
6. Add, move and delete blocks: the others slide into place. Type fast across
   an **Enter**: no letter is lost. Open a graph and start drawing at once: the
   line is where you drew it.
7. Turn off animations in the system settings (Windows: Accessibility → Visual
   effects): nothing moves.

## 6. Offline

1. `pnpm build && pnpm preview`, open the app once, then stop the network
   (DevTools → Network → Offline) and reload. The app loads and math renders
   with its fonts (everything is bundled; nothing comes from a CDN).
