import { shortcutText } from "../keymap";
import { createPage, deletePage, openPage, useNotebook } from "../store/notebook";
import { toggleAngle, toggleAnswers, toggleTheme, useSettings } from "../store/settings";
import { openPalette, toggleShortcuts } from "../store/ui";

function relativeTime(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function Sidebar() {
  const pages = useNotebook((s) => s.pages);
  const currentId = useNotebook((s) => s.page?.id);
  const theme = useSettings((s) => s.theme);
  const angle = useSettings((s) => s.angle);
  const answers = useSettings((s) => s.answers);

  return (
    <aside className="sidebar" aria-label="Pages">
      <div className="sidebar-head">
        <span className="brand">Hypatia</span>
        <button type="button" className="btn" onClick={() => void createPage()}>
          New page
        </button>
      </div>

      <button type="button" className="search" onClick={openPalette}>
        <span>Search pages and commands</span>
        <kbd>{shortcutText("app.palette")}</kbd>
      </button>

      <nav className="page-list">
        {pages.map((p) => (
          <div key={p.id} className={`page-item${p.id === currentId ? " active" : ""}`}>
            <button type="button" className="page-link" onClick={() => void openPage(p.id)}>
              <span className="page-name">{p.title || "Untitled"}</span>
              <span className="page-time">{relativeTime(p.updatedAt)}</span>
            </button>
            <button
              type="button"
              className="icon-btn page-delete"
              aria-label={`Delete page ${p.title || "Untitled"}`}
              title="Delete page"
              onClick={() => void deletePage(p.id)}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className="segmented" role="group" aria-label="Angle unit">
          <button type="button" aria-pressed={angle === "deg"} onClick={() => angle !== "deg" && toggleAngle()}>
            Degrees
          </button>
          <button type="button" aria-pressed={angle === "rad"} onClick={() => angle !== "rad" && toggleAngle()}>
            Radians
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Answers after =">
          <button type="button" aria-pressed={answers === "fraction"} onClick={() => answers !== "fraction" && toggleAnswers()}>
            Fraction
          </button>
          <button type="button" aria-pressed={answers === "decimal"} onClick={() => answers !== "decimal" && toggleAnswers()}>
            Decimal
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Theme">
          <button type="button" aria-pressed={theme === "light"} onClick={() => theme !== "light" && toggleTheme()}>
            Light
          </button>
          <button type="button" aria-pressed={theme === "dark"} onClick={() => theme !== "dark" && toggleTheme()}>
            Dark
          </button>
        </div>
        <button type="button" className="link-btn" onClick={toggleShortcuts}>
          Shortcuts <kbd>{shortcutText("app.shortcuts")}</kbd>
        </button>
      </div>
    </aside>
  );
}
