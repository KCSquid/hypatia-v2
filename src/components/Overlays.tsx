import { useEffect, useMemo, useState } from "react";
import { Icon } from "../editor/Icon";
import { exportCurrent, exportEverything, pickAndImport, printPage } from "../files";
import { saveAsWord } from "../handIn";
import { KEYMAP, keyLabels, shortcutText, type Binding } from "../keymap";
import { convertLatexToMarkup } from "mathlive";
import { useFarewell } from "../motion";
import { practiceCopy, startPractice, stopPractice } from "../practice";
import { excerpt, fold, headingOf, readPages, search, type Hit } from "../search";
import { addSketch, createPage, deletePage, filePages, openPage, openPageAt, redo, toggleHeader, undo, useNotebook } from "../store/notebook";
import { pickTheme, stepTextSize, toggleAngle, toggleAnswers, toggleMode, toggleSteps, useSettings } from "../store/settings";
import { toggleSidebar } from "../store/sidebar";
import { closePalette, closeShortcuts, dismissToast, openCourse, openThemes, toggleShortcuts, useUI, type Toast } from "../store/ui";
import { THEMES } from "../theme/themes";
import { requestFocus } from "../editor/focus";
import { Picker, type PickerItem } from "./Picker";

interface PaletteItem extends PickerItem {
  label: string;
  hint?: string;
  /** Only listed once you type, so the list starts short. */
  searchOnly?: boolean;
}

export function CommandPalette() {
  const open = useUI((s) => s.palette);
  if (!open) return null;
  return <PaletteInner />;
}

/** A line or piece of text that was found, with the page it is on. */
function hitItem(hit: Hit, query: string): PickerItem {
  const [before, found, after] = hit.kind === "text" ? excerpt(hit, query.trim().length) : [];
  return {
    id: `hit:${hit.page.id}:${hit.id}:${hit.at}:${hit.source}`,
    icon: hit.kind,
    label:
      hit.kind === "math" ? (
        // LaTeX rendered by MathLive, which escapes it.
        <span className="hit-math" dangerouslySetInnerHTML={{ __html: convertLatexToMarkup(hit.source) }} />
      ) : (
        <>
          {before}
          <mark>{found}</mark>
          {after}
        </>
      ),
    hint: hit.page.title || "Untitled",
    run: () => {
      stopPractice(); // it may be covered
      void openPageAt(hit.page.id, hit.id);
    },
  };
}

function PaletteInner() {
  const pages = useNotebook((s) => s.pages);
  const current = useNotebook((s) => s.page);
  const mode = useSettings((s) => s.mode);
  const angle = useSettings((s) => s.angle);
  const answers = useSettings((s) => s.answers);
  const steps = useSettings((s) => s.checkSteps);
  const [query, setQuery] = useState("");

  /** What is on the pages, read once when this opens. */
  const [contents, setContents] = useState<Awaited<ReturnType<typeof readPages>>>([]);
  useEffect(() => {
    const { pages, page } = useNotebook.getState();
    let gone = false;
    void readPages(pages, page).then(
      (all) => !gone && setContents(all),
      () => {}, // titles and commands can still be searched
    );
    return () => void (gone = true);
  }, []);

  const items = useMemo<PickerItem[]>(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const has = (text: string) => words.every((w) => text.includes(w));
    const pageItems = pages
      .filter((p) => p.id !== current?.id && has(headingOf(p)))
      .map((p): PickerItem => ({ id: `page:${p.id}`, icon: "page", label: p.title || "Untitled", hint: [p.course, p.subtitle].filter(Boolean).join(" · ") || "Page", run: () => void openPage(p.id) }));
    const commands: PaletteItem[] = [
      { id: "new", icon: "zoomIn", label: "New page", hint: current?.course && `In ${current.course}`, run: () => void createPage() },
      { id: "sketch", icon: "graph", label: "New sketch", hint: shortcutText("block.sketch"), run: () => addSketch(null) },
      { id: "rename", icon: "pen", label: "Rename page", run: () => requestFocus("title") },
      ...(current
        ? [
            { id: "course", icon: "course" as const, label: current.course ? "Move page to another course" : "Add page to a course", hint: current.course, run: () => openCourse({ file: current.id }) },
            { id: "pin", icon: "pin" as const, label: current.pinned ? "Unpin page" : "Pin page", run: () => void filePages([current.id], { pinned: current.pinned ? undefined : true }) },
          ]
        : []),
      { id: "theme", icon: "theme", label: "Change theme, accent or background", run: openThemes },
      { id: "mode", icon: mode === "dark" ? "sun" : "moon", label: mode === "dark" ? "Switch to light mode" : "Switch to dark mode", run: toggleMode },
      { id: "bigger", icon: "textSize", label: "Bigger text", hint: shortcutText("app.textBigger"), run: () => stepTextSize(1) },
      { id: "smaller", icon: "textSize", label: "Smaller text", hint: shortcutText("app.textSmaller"), run: () => stepTextSize(-1) },
      { id: "angle", icon: "angle", label: angle === "deg" ? "Use radians" : "Use degrees", run: toggleAngle },
      { id: "answers", icon: "half", label: answers === "fraction" ? "Answer in decimals" : "Answer in fractions", run: toggleAnswers },
      { id: "steps", icon: "check", label: steps ? "Stop checking steps" : "Check steps", run: toggleSteps },
      { id: "cover", icon: "hide", label: "Practice: cover the work", run: startPractice },
      { id: "practice", icon: "copy", label: "Practice: copy only the questions", run: () => void practiceCopy() },
      { id: "header", icon: "label", label: current?.header ? "Remove name, class and date" : "Add name, class and date", run: () => toggleHeader(useSettings.getState().name) },
      { id: "word", icon: "export", label: "Save as a Word document (also for Google Docs)", run: () => void saveAsWord() },
      { id: "print", icon: "print", label: "Print or save as PDF", run: printPage },
      { id: "export", icon: "export", label: "Export page", run: () => void exportCurrent() },
      { id: "exportAll", icon: "export", label: "Export all pages (backup)", run: () => void exportEverything() },
      { id: "import", icon: "import", label: "Import…", run: pickAndImport },
      { id: "undo", icon: "undo", label: "Undo", hint: shortcutText("edit.undo"), run: () => void undo() },
      { id: "redo", icon: "redo", label: "Redo", hint: shortcutText("edit.redo"), run: () => void redo() },
      { id: "sidebar", icon: "sidebar", label: "Toggle sidebar", hint: shortcutText("app.sidebar"), run: toggleSidebar },
      { id: "shortcuts", icon: "keyboard", label: "Show shortcuts", hint: shortcutText("app.shortcuts"), run: toggleShortcuts },
      ...(current
        ? [{ id: "delete", icon: "clear" as const, label: `Delete page “${current.title || "Untitled"}”`, run: () => void deletePage(current.id) }]
        : []),
      ...THEMES.map((t) => ({
        id: `theme:${t.id}`,
        icon: "theme" as const,
        label: `Theme: ${t.name}`,
        hint: t.mode === "light" ? "Light" : "Dark",
        searchOnly: true,
        run: () => pickTheme(t.id, t.mode),
      })),
    ];
    return [
      ...pageItems,
      ...commands.filter((c) => (words.length ? has(fold(`${c.label} ${c.hint ?? ""}`)) : !c.searchOnly)),
      ...search(query, contents).map((hit) => hitItem(hit, query)),
    ];
  }, [pages, current, mode, angle, answers, steps, query, contents]);

  return <Picker label="Command palette" placeholder="Search pages, what's on them, and commands" query={query} onQuery={setQuery} items={items} onClose={closePalette} />;
}

export function ShortcutSheet() {
  const open = useUI((s) => s.shortcuts);
  return open && <ShortcutSheetInner />;
}

function ShortcutSheetInner() {
  const overlayRef = useFarewell<HTMLDivElement>();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeShortcuts();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const groups = new Map<string, Binding[]>();
  for (const b of KEYMAP) groups.set(b.group, [...(groups.get(b.group) ?? []), b]);

  return (
    <div ref={overlayRef} className="overlay" onMouseDown={closeShortcuts}>
      <div className="sheet" role="dialog" aria-label="Keyboard shortcuts" onMouseDown={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Keyboard shortcuts</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={closeShortcuts}>
            <Icon name="close" />
          </button>
        </div>
        <div className="sheet-body">
          {[...groups].map(([group, bindings]) => (
            <section key={group}>
              <h3>{group}</h3>
              <dl>
                {bindings.map((b) => (
                  <div key={b.command + b.keys.join()} className="sheet-row">
                    <dt>{b.label}</dt>
                    <dd>
                      {b.keys.map((k, i) => (
                        <span key={k} className="combo">
                          {i > 0 && <span className="muted"> or </span>}
                          {keyLabels(k).map((l, j) => (
                            <kbd key={j}>{l}</kbd>
                          ))}
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p className="muted sheet-foot">
          In text, start a line with # for a heading, - for a list or 1. for a numbered one. Tab moves a point further in. In math, MathLive's own
          typing shortcuts work, like / for a fraction.
        </p>
      </div>
    </div>
  );
}

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <ToastView key={t.id} toast={t} />
      ))}
    </div>
  );
}

function ToastView({ toast: t }: { toast: Toast }) {
  const ref = useFarewell<HTMLDivElement>();
  return (
    <div ref={ref} className={`toast ${t.kind}`}>
      <span>{t.message}</span>
      {t.action && (
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            dismissToast(t.id);
            t.action!.run();
          }}
        >
          {t.action.label}
        </button>
      )}
      <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

export function SaveIndicator() {
  const status = useNotebook((s) => s.saveStatus);
  const text = { saved: "Saved", saving: "Saving…", unsaved: "Saving…", error: "Not saved" }[status];
  return (
    <span className={`save-status ${status}`} aria-live="polite">
      {text}
    </span>
  );
}
