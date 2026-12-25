import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "../editor/Icon";
import { exportCurrent, exportEverything, pickAndImport, printPage } from "../files";
import { KEYMAP, keyLabels, shortcutText, type Binding } from "../keymap";
import { useFarewell } from "../motion";
import { addSketch, createPage, deletePage, openPage, redo, undo, useNotebook } from "../store/notebook";
import { pickTheme, stepTextSize, toggleAngle, toggleAnswers, toggleMode, toggleSidebar, useSettings } from "../store/settings";
import { closePalette, closeShortcuts, dismissToast, openThemes, toggleShortcuts, useUI, type Toast } from "../store/ui";
import { THEMES } from "../theme/themes";
import { requestFocus } from "../editor/focus";

interface PaletteItem {
  id: string;
  icon: IconName;
  label: string;
  hint?: string;
  /** Only listed once you type, so the list starts short. */
  searchOnly?: boolean;
  run: () => void;
}

export function CommandPalette() {
  const open = useUI((s) => s.palette);
  if (!open) return null;
  return <PaletteInner />;
}

function PaletteInner() {
  const pages = useNotebook((s) => s.pages);
  const current = useNotebook((s) => s.page);
  const mode = useSettings((s) => s.mode);
  const angle = useSettings((s) => s.angle);
  const answers = useSettings((s) => s.answers);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const overlayRef = useFarewell<HTMLDivElement>();
  const restoreFocus = useRef(document.activeElement as HTMLElement | null);

  const items = useMemo<PaletteItem[]>(() => {
    const pageItems: PaletteItem[] = pages
      .filter((p) => p.id !== current?.id)
      .map((p) => ({ id: `page:${p.id}`, icon: "page", label: p.title || "Untitled", hint: p.subtitle || "Page", run: () => void openPage(p.id) }));
    const commands: PaletteItem[] = [
      { id: "new", icon: "zoomIn", label: "New page", run: () => void createPage() },
      { id: "sketch", icon: "graph", label: "New sketch", hint: shortcutText("block.sketch"), run: () => addSketch(null) },
      { id: "rename", icon: "pen", label: "Rename page", run: () => requestFocus("title") },
      { id: "theme", icon: "theme", label: "Change theme, accent or background", run: openThemes },
      { id: "mode", icon: mode === "dark" ? "sun" : "moon", label: mode === "dark" ? "Switch to light mode" : "Switch to dark mode", run: toggleMode },
      { id: "bigger", icon: "textSize", label: "Bigger text", hint: shortcutText("app.textBigger"), run: () => stepTextSize(1) },
      { id: "smaller", icon: "textSize", label: "Smaller text", hint: shortcutText("app.textSmaller"), run: () => stepTextSize(-1) },
      { id: "angle", icon: "angle", label: angle === "deg" ? "Use radians" : "Use degrees", run: toggleAngle },
      { id: "answers", icon: "half", label: answers === "fraction" ? "Answer in decimals" : "Answer in fractions", run: toggleAnswers },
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
    const all = [...pageItems, ...commands];
    const q = query.trim().toLowerCase();
    if (!q) return all.filter((i) => !i.searchOnly);
    // The hint counts too: for a page, that is its subtitle.
    return all.filter((i) => q.split(/\s+/).every((w) => `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(w)));
  }, [pages, current, mode, angle, answers, query]);

  const selected = Math.min(index, Math.max(0, items.length - 1));

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const close = (refocus = true) => {
    closePalette();
    if (refocus) restoreFocus.current?.focus?.();
  };
  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    close(false);
    item.run();
  };

  return (
    <div ref={overlayRef} className="overlay" onMouseDown={() => close()}>
      <div className="palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-head">
          <Icon name="search" size={21} />
          <input
            autoFocus
            className="palette-input"
            placeholder="Search pages and commands"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((selected + 1) % Math.max(1, items.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((selected - 1 + items.length) % Math.max(1, items.length));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(items[selected]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
            }}
          />
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {items.length === 0 && <div className="palette-empty">No matches</div>}
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={i === selected}
              data-index={i}
              className="palette-item"
              onMouseMove={() => setIndex(i)}
              onClick={() => choose(item)}
            >
              <Icon name={item.icon} />
              <span className="palette-label">{item.label}</span>
              {item.hint && <span className="muted">{item.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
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
        <p className="muted sheet-foot">MathLive's own typing shortcuts (like / for a fraction) work inside lines.</p>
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
