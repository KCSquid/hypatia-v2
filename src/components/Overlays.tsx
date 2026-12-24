import { useEffect, useMemo, useRef, useState } from "react";
import { exportCurrent, exportEverything, pickAndImport } from "../files";
import { KEYMAP, keyLabels, shortcutText, type Binding } from "../keymap";
import { addSketch, createPage, deletePage, openPage, redo, undo, useNotebook } from "../store/notebook";
import { toggleAngle, toggleAnswers, toggleSidebar, toggleTheme, useSettings } from "../store/settings";
import { closePalette, closeShortcuts, dismissToast, toggleShortcuts, useUI } from "../store/ui";
import { requestFocus } from "../editor/focus";

interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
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
  const theme = useSettings((s) => s.theme);
  const angle = useSettings((s) => s.angle);
  const answers = useSettings((s) => s.answers);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(document.activeElement as HTMLElement | null);

  const items = useMemo<PaletteItem[]>(() => {
    const pageItems: PaletteItem[] = pages
      .filter((p) => p.id !== current?.id)
      .map((p) => ({ id: `page:${p.id}`, label: p.title || "Untitled", hint: "Page", run: () => void openPage(p.id) }));
    const commands: PaletteItem[] = [
      { id: "new", label: "New page", run: () => void createPage() },
      { id: "sketch", label: "New sketch", hint: shortcutText("block.sketch"), run: () => addSketch(null) },
      { id: "rename", label: "Rename page", run: () => requestFocus("title") },
      { id: "theme", label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme", run: toggleTheme },
      { id: "angle", label: angle === "deg" ? "Use radians" : "Use degrees", run: toggleAngle },
      { id: "answers", label: answers === "fraction" ? "Answer in decimals" : "Answer in fractions", run: toggleAnswers },
      { id: "export", label: "Export page", run: () => void exportCurrent() },
      { id: "exportAll", label: "Export all pages (backup)", run: () => void exportEverything() },
      { id: "import", label: "Import…", run: pickAndImport },
      { id: "undo", label: "Undo", hint: shortcutText("edit.undo"), run: () => void undo() },
      { id: "redo", label: "Redo", hint: shortcutText("edit.redo"), run: () => void redo() },
      { id: "sidebar", label: "Toggle sidebar", hint: shortcutText("app.sidebar"), run: toggleSidebar },
      { id: "shortcuts", label: "Show shortcuts", hint: shortcutText("app.shortcuts"), run: toggleShortcuts },
      ...(current
        ? [{ id: "delete", label: `Delete page “${current.title || "Untitled"}”`, run: () => void deletePage(current.id) }]
        : []),
    ];
    const all = [...pageItems, ...commands];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((i) => q.split(/\s+/).every((w) => i.label.toLowerCase().includes(w)));
  }, [pages, current, theme, angle, answers, query]);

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
    <div className="overlay" onMouseDown={() => close()}>
      <div className="palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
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
              <span>{item.label}</span>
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
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeShortcuts();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open) return null;

  const groups = new Map<string, Binding[]>();
  for (const b of KEYMAP) groups.set(b.group, [...(groups.get(b.group) ?? []), b]);

  return (
    <div className="overlay" onMouseDown={closeShortcuts}>
      <div className="sheet" role="dialog" aria-label="Keyboard shortcuts" onMouseDown={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Keyboard shortcuts</h2>
          <button type="button" className="btn" onClick={closeShortcuts}>
            Close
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
        <div key={t.id} className={`toast ${t.kind}`}>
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
            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      ))}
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
