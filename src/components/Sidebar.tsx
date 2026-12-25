import { Icon } from "../editor/Icon";
import { shortcutText } from "../keymap";
import { createPage, deletePage, openPage, useNotebook } from "../store/notebook";
import { setMode, stepTextSize, TEXT_SIZES, toggleAngle, toggleAnswers, useSettings } from "../store/settings";
import { openPalette, openThemes, toggleShortcuts } from "../store/ui";
import { findTheme } from "../theme/themes";

function relativeTime(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** One of two, side by side. */
function Toggle({ label, options, second, onToggle }: { label: string; options: [string, string]; second: boolean; onToggle(): void }) {
  return (
    <div className="setting">
      <span>{label}</span>
      <div className="toggle" role="group" aria-label={label}>
        {options.map((o, i) => (
          <button key={o} type="button" aria-pressed={second === (i === 1)} onClick={() => second !== (i === 1) && onToggle()}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Sidebar() {
  const pages = useNotebook((s) => s.pages);
  const currentId = useNotebook((s) => s.page?.id);
  const mode = useSettings((s) => s.mode);
  const theme = useSettings((s) => findTheme(s[s.mode].theme, s.mode));
  const angle = useSettings((s) => s.angle);
  const answers = useSettings((s) => s.answers);
  const textSize = useSettings((s) => s.textSize);
  const open = useSettings((s) => s.sidebarOpen);

  return (
    <aside className="sidebar" aria-label="Pages" inert={!open}>
      <div className="brand">Hypatia</div>
      <button type="button" className="nav-item nav-new" onClick={() => void createPage()}>
        <span className="nav-badge">
          <Icon name="zoomIn" size={16} />
        </span>
        New page
      </button>
      <button type="button" className="nav-item" onClick={openPalette}>
        <Icon name="search" />
        Search
        <kbd>{shortcutText("app.palette")}</kbd>
      </button>

      <h2 className="sidebar-label">Pages</h2>
      <nav className="page-list">
        {pages.map((p) => (
          <div key={p.id} className={`page-item${p.id === currentId ? " active" : ""}`}>
            <button
              type="button"
              className="page-link"
              aria-current={p.id === currentId ? "page" : undefined}
              title={p.subtitle}
              onClick={() => void openPage(p.id)}
            >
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
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <Toggle label="Angles" options={["Degrees", "Radians"]} second={angle === "rad"} onToggle={toggleAngle} />
        <Toggle label="Answers" options={["Fraction", "Decimal"]} second={answers === "decimal"} onToggle={toggleAnswers} />
        <Toggle label="Mode" options={["Light", "Dark"]} second={mode === "dark"} onToggle={() => setMode(mode === "dark" ? "light" : "dark")} />
        <button type="button" className="setting" onClick={openThemes}>
          <span>Theme</span>
          <span className="setting-value">
            <i className="setting-dot" />
            {theme.name}
            <Icon name="chevron" size={15} />
          </span>
        </button>
        <div className="setting">
          <span>Text size</span>
          <div className="text-size" role="group" aria-label="Text size">
            <button type="button" aria-label="Smaller text" title={`Smaller text (${shortcutText("app.textSmaller")})`} disabled={textSize === TEXT_SIZES[0]} onClick={() => stepTextSize(-1)}>
              A
            </button>
            <output>{textSize}%</output>
            <button type="button" aria-label="Bigger text" title={`Bigger text (${shortcutText("app.textBigger")})`} disabled={textSize === TEXT_SIZES.at(-1)} onClick={() => stepTextSize(1)}>
              A
            </button>
          </div>
        </div>
        <button type="button" className="setting" onClick={toggleShortcuts}>
          <span>Shortcuts</span>
          <kbd>{shortcutText("app.shortcuts")}</kbd>
        </button>
      </div>
    </aside>
  );
}
