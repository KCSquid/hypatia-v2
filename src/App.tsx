import { useEffect } from "react";
import { handleKeyDown } from "./commands";
import { CommandPalette, SaveIndicator, ShortcutSheet, Toasts } from "./components/Overlays";
import { PageView } from "./components/PageView";
import { Sidebar } from "./components/Sidebar";
import { shortcutText } from "./keymap";
import { flush, hasUnsavedChanges, init, useNotebook } from "./store/notebook";
import { toggleSidebar, useSettings } from "./store/settings";
import { toast } from "./store/ui";

export function App() {
  const ready = useNotebook((s) => s.ready);
  const sidebarOpen = useSettings((s) => s.sidebarOpen);

  useEffect(() => {
    init().catch((e: unknown) => toast(`Couldn't open the notebook: ${(e as Error).message}`, { kind: "error" }));

    const onHidden = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const onPageHide = () => void flush();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      void flush();
      if (hasUnsavedChanges()) e.preventDefault();
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  return (
    <div className={`app${sidebarOpen ? "" : " sidebar-closed"}`}>
      {sidebarOpen && <Sidebar />}
      <main className="main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn"
            aria-label="Toggle sidebar"
            title={`Toggle sidebar (${shortcutText("app.sidebar")})`}
            onClick={toggleSidebar}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="3" width="12" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.25" />
              <path d="M6 3v10" stroke="currentColor" strokeWidth="1.25" />
            </svg>
          </button>
          <SaveIndicator />
        </header>
        {ready && <PageView />}
      </main>
      <CommandPalette />
      <ShortcutSheet />
      <Toasts />
    </div>
  );
}
