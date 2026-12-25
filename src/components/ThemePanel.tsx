import { useEffect, useRef } from "react";
import { Icon } from "../editor/Icon";
import { useFarewell } from "../motion";
import { pickTheme, setAccent, setBackground, useSettings } from "../store/settings";
import { closeThemes, useUI } from "../store/ui";
import { isHex } from "../theme/color";
import { accentHex, ACCENTS, findTheme, resolveLook, themeTokens, THEMES, type Mode, type Theme } from "../theme/themes";

export function ThemePanel() {
  const open = useUI((s) => s.themes);
  if (!open) return null;
  return <ThemePanelInner />;
}

/** Sits at the side with nothing dimmed, so every pick shows on the page. */
function ThemePanelInner() {
  const mode = useSettings((s) => s.mode);
  const look = useSettings((s) => s[s.mode]);
  const theme = findTheme(look.theme, mode);
  const shown = resolveLook(look, mode);
  const ref = useRef<HTMLDivElement>(null);
  const overlayRef = useFarewell<HTMLDivElement>();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeThemes();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, []);

  const customAccent = isHex(look.accent);
  return (
    <div ref={overlayRef} className="overlay clear" onMouseDown={closeThemes}>
      <div ref={ref} className="themes" role="dialog" aria-label="Theme" tabIndex={-1} onMouseDown={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Theme</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={closeThemes}>
            <Icon name="close" />
          </button>
        </div>
        <div className="themes-body">
          <section>
            <h3>Accent</h3>
            <div className="chips" role="group" aria-label="Accent">
              <Chip color={theme.accent} label={`${theme.name}'s own`} on={look.accent === null} onPick={() => setAccent(null)} />
              {ACCENTS.filter((a) => accentHex(a.id, theme.mode) !== theme.accent).map((a) => (
                <Chip key={a.id} color={accentHex(a.id, shown.mode)} label={a.name} on={look.accent === a.id} onPick={() => setAccent(a.id)} />
              ))}
              <Picker label="Your own accent" value={shown.accent} on={customAccent} onPick={setAccent} />
            </div>
          </section>
          <section>
            <h3>Background</h3>
            <div className="chips" role="group" aria-label="Background">
              <Chip color={theme.bg} label={`${theme.name}'s own`} on={look.background === null} onPick={() => setBackground(null)} />
              <Picker label="Your own background" value={shown.bg} on={look.background !== null} onPick={setBackground} />
            </div>
          </section>
          {(["light", "dark"] as Mode[]).map((m) => (
            <section key={m}>
              <h3>{m === "light" ? "Light" : "Dark"}</h3>
              <div className="theme-grid" role="group" aria-label={`${m} themes`}>
                {THEMES.filter((t) => t.mode === m).map((t) => (
                  <ThemeCard key={t.id} theme={t} on={mode === m && look.theme === t.id} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function Chip({ color, label, on, onPick }: { color: string; label: string; on: boolean; onPick(): void }) {
  return (
    <button type="button" className="chip" style={{ "--chip": color } as React.CSSProperties} aria-label={label} aria-pressed={on} title={label} onClick={onPick} />
  );
}

/** Any colour, from the browser's own colour picker. */
function Picker({ label, value, on, onPick }: { label: string; value: string; on: boolean; onPick(color: string): void }) {
  return (
    <label className="chip-custom" data-on={on || undefined} title={label}>
      <input type="color" aria-label={label} value={value} onChange={(e) => onPick(e.target.value)} />
      Custom
    </label>
  );
}

/** A tiny page in the theme's own colours. */
function ThemeCard({ theme, on }: { theme: Theme; on: boolean }) {
  const t = themeTokens(theme);
  return (
    <button type="button" className="theme-card" aria-pressed={on} onClick={() => pickTheme(theme.id, theme.mode)}>
      <span className="theme-mini" style={{ background: t["--bg"], color: t["--fg"] }} aria-hidden="true">
        <i style={{ background: t["--side"] }}>
          <b style={{ background: t["--accent"] }} />
        </i>
        <span>
          2 + 2 = <em style={{ color: t["--strong"] }}>4</em>
        </span>
      </span>
      {theme.name}
    </button>
  );
}
