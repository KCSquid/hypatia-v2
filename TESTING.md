# Manual test script

Automated tests (`pnpm test`) cover the data format, the converter, the
calculator, division checking, shortcuts on other keyboards and the store (no
stale writes, one writer, failed saves, two tabs, undo/redo, backups, courses, search). This script covers what needs a real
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
5. Open the page in a second tab and type there: it shows in the first. Type in
   both within half a second: one version stays, the other becomes a page
   called "… (other version)".
6. Type `x^10+1`: `x¹⁰ + 1`. Type `\alp` and click elsewhere: it is not lost.
   Type `for x`, `x=2 or x=3`: words, with math after them.
7. Paste three lines of LaTeX into a line: three lines. One **Ctrl+Z** takes
   them back.
8. Type `2x+4=10` and press **Shift+Enter**: the same line below, caret in the
   same place. Without pausing, **Shift+Enter** and type `+1`: it goes into the
   newest copy. **Enter**, then **Shift+Enter** on the empty line: it fills with
   the line above. **Ctrl+Z** takes back one copy at a time.
9. A very long line gets smaller to fit; a very long title wraps.
10. In a text block, without pausing: `Let ` **Ctrl+E** `x+1/2` **Enter** ` be`:
   words with math in them. Type `$x^2$`: math; one **Ctrl+Z** brings the dollar
   signs back. "It costs $5 and $10" stays as it is.
11. ←/→ and **Backspace** go into the math from both sides, and math you empty
   is gone. Select some typed math and press **Ctrl+E**. Tall fractions leave the
   words on the ruled lines.
12. `# `, `- ` and `1. ` at the start of a line make a heading, a list and a
   numbered list (**Shift+Enter** starts a new line). In a list, **Enter** goes on
   and in an empty point ends it, and **Tab** / **Shift+Tab** move in and out.
   Copy and paste all of it: it is the same. Everything here can be undone.
13. While typing anywhere, the caret never jumps and no text reappears or
   disappears on its own.

## 2. Real data

1. Import `tests/fixtures/v1-trig-identities.json` (Ctrl+K → Import…).
   - Title "Lots of Trigonometric Identities", 31 math blocks, 3 dividers,
     210 lines (`document.querySelectorAll(".block-math > .line").length === 210`).
     It opens without a pause, and scrolling never shows a line jump.
2. Ctrl+K → Export page. Re-import the exported file: a second identical copy
   appears (new ids).
3. `pnpm convert tests/fixtures/v1-trig-identities.json out.json` prints
   "34 blocks, 210 math lines".
4. Export all pages, delete one and import the backup: only that one comes back.
   Import it again: everything is already here.
5. Import something that is not a Hypatia file: a readable error toast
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
3. Full screen, **Ctrl+Z** / **Ctrl+Y** step through the drawing and stop where
   it began. Reload: the sketch is still there.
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

6. Type `2x+4=10` **Enter** `2x=14` **Enter** `x=7` **Enter**: a red bar beside
   `2x=14` and nowhere else. No bar shows while you type in a line. Point at the
   bar: it says that the line doesn't follow, not why. Change it to `2x=6`: its bar
   goes, and `x=7` gets one. **Ctrl+Z** brings the first one back.
7. Sidebar → Steps → Off: no bars. They aren't printed either.

## 4. Keyboard

1. Ctrl+/ opens the shortcut sheet. Try every entry; each does what it says.
   The sheet is generated from `src/keymap.ts`, so it cannot drift.
2. ↑/↓ at the top/bottom edge of a line, ←/→ at its ends, move between lines
   and blocks. Alt+↑/↓ moves a line (crossing into the next block at the
   edge), Alt+Shift+↑/↓ moves a block.
3. Type in a line, delete another, change the title, then press Ctrl+Z three
   times: each is taken back, last one first, with the caret where it was.
4. Delete a page from the sidebar; "Undo" in the toast brings it back.
5. Ctrl+K reaches: pages, New page, Rename, theme, light/dark, text size, angle,
   Print, Export page, Export all, Import, Undo/Redo, sidebar, shortcuts, Delete
   page. Typing a theme's name finds it, and part of a subtitle finds its page.
6. The bar at the bottom adds below the block you are in, or at the end of the
   page when you are in none.
7. Click "Add to a course" at the top of a page and type `Math 12`: the sidebar
   groups the page under it. "New page" makes the next one in the same course.
   Point at a course: + adds a page, ⋯ renames or removes it. Fold it: only the
   open page stays. Point at a page: ⋯ pins, moves or deletes it.
8. Ctrl+K, then type something that is on a page, as math (`sin(2x)`, `1/2`,
   `x^2+4`) or words. **Enter** opens the page with the caret in that line, and
   the line in view, also far down a long page and on the page you are on.

9. Copy part of the screen (Windows: **Win+Shift+S**) and press **Ctrl+V** on an
   empty line: the picture is there, with the caret on the line under it. On a line
   with math the picture goes under it. **Ctrl+Z** takes it back.
10. Drop a photo on the page: a bar shows where it lands. Drag its corner, or use
   **=** and **-**, to size it. **Space** or a double-click shows it larger, and
   **Esc** closes that. ⋯ → Turn turns it.
11. Back up, delete the page and restore the backup: the pictures are back too.
12. Copy cells from Excel or words from Word: they paste as text, not as a picture.

### Practising

1. **Practice** (top right) → Cover the work: the first line of each block and the
   text stay, the rest is covered. "180 − 52 = 128" shows only "180 − 52".
2. **Space** shows the next step. Click a covered line in another question: its first
   covered step shows, and Space goes on from there. Nothing can be typed.
3. Show all, Cover again, and **Esc** or Done: everything is back and can be edited.
4. Print while it is covered: what is covered is blank, to be written in. After Done
   you can type in every line again.
5. Practice → Copy only the questions: a new page "… (practice)" in the same course,
   an empty line under each question, graphs empty. The page itself is unchanged.

### Handing in

1. **Hand in** (top right) → Add name, class and date: the class is the page's
   course, and the caret is in the name. Next time the name is filled in. **Ctrl+Z**
   takes the header away. A field that is left empty isn't printed.
2. Print a page with several questions, each with a text block over it: no question
   is cut in two, and the text stays with its question.
3. A line's ⋯ → Print from here on a new page: a dashed "New page" line shows, and
   the print starts a page there. The same menu takes it away.
4. Hand in → Save as a Word document. In Word: math can be clicked and edited,
   and graphs, tables and photos are pictures. Upload it to Google Drive and
   open it with Google Docs: the same.
5. A line's ⋯ → Copy as a picture, and paste it in Google Docs. ⋯ → Copy for Word,
   and paste it in Word with Keep Text Only: it becomes an equation.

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
   a graph and a picture: only the page, black on white, with every line in it.
6. Add, move and delete blocks: the others slide into place. Type fast across
   an **Enter**: no letter is lost. Open a graph and start drawing at once: the
   line is where you drew it.
7. Turn off animations in the system settings (Windows: Accessibility → Visual
   effects): nothing moves.

## 6. Offline

1. `pnpm build && pnpm preview`, open the app once, then stop the network
   (DevTools → Network → Offline) and reload. The app loads and math renders
   with its fonts (everything is bundled; nothing comes from a CDN).
2. Build again after a change and reload online: the new version opens.

## 7. Phone or tablet

1. On a narrow screen the sidebar starts closed, lies over the page, and closes
   when you open a page, press × or tap beside it.
2. Tap a line: the math keyboard opens, and the line stays in view above it.
   Its Enter key makes a new line. Tap the answer after `=` to accept it.
3. Tap Picture: you can take a photo or choose one. It is the right way up.
