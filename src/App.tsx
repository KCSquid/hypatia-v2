import { useEffect } from "react";
import { handleKeyDown } from "./commands";
import { CommandPalette, SaveIndicator, ShortcutSheet, Toasts } from "./components/Overlays";
import { CourseBox, CourseTag } from "./components/Courses";
import { AddBar, PageView } from "./components/PageView";
import { Sidebar } from "./components/Sidebar";
import { ThemePanel } from "./components/ThemePanel";
import { Icon } from "./editor/Icon";
import { shortcutText } from "./keymap";
import { settleEditor } from "./editor/focus";
import { remindBackup } from "./files";
import { flush, flushNow, hasUnsavedChanges, init, useNotebook } from "./store/notebook";
import { toggleAngle, useSettings } from "./store/settings";
import { closeDrawer, toggleSidebar, useDrawerOpen, useSidebarOpen } from "./store/sidebar";
import { toast } from "./store/ui";

export function App() {
  const ready = useNotebook((s) => s.ready);
  const sidebarOpen = useSidebarOpen();
  const drawerOpen = useDrawerOpen();
  const angle = useSettings((s) => s.angle);

  useEffect(() => {
    init()
      .then(remindBackup)
      .catch((e: unknown) => toast(`Couldn't open the notebook: ${(e as Error).message}`, { kind: "error" }));

    const onHidden = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    const onPageHide = () => flushNow();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      settleEditor();
      void flush();
      if (hasUnsavedChanges()) e.preventDefault();
    };
    // A PDF is named after the document's title.
    const onBeforePrint = () => void (document.title = useNotebook.getState().page?.title || "Untitled");
    const onAfterPrint = () => void (document.title = "Hypatia");
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    window.addEventListener("beforeprint", onBeforePrint);
    window.addEventListener("afterprint", onAfterPrint);
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      window.removeEventListener("beforeprint", onBeforePrint);
      window.removeEventListener("afterprint", onAfterPrint);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  return (
    <div className={`app${sidebarOpen ? "" : " sidebar-closed"}`}>
      <Sidebar />
      {drawerOpen && <button type="button" className="backdrop" aria-label="Close the sidebar" onClick={closeDrawer} />}
      <main className="main" inert={drawerOpen}>
        <div className="scroll">
          <header className="topbar">
            <button
              type="button"
              className="icon-btn"
              aria-label="Toggle sidebar"
              title={`Toggle sidebar (${shortcutText("app.sidebar")})`}
              onClick={toggleSidebar}
            >
              <Icon name="sidebar" />
            </button>
            <CourseTag />
            <SaveIndicator />
            {/* The wrong unit gives wrong answers, so it is never out of sight. */}
            {!sidebarOpen && (
              <button type="button" className="angle-tag" title={`Answers use ${angle === "deg" ? "degrees" : "radians"}. Click to switch.`} onClick={toggleAngle}>
                {angle === "deg" ? "Degrees" : "Radians"}
              </button>
            )}
          </header>
          {ready && <PageView />}
        </div>
        {ready && <AddBar />}
      </main>
      <CommandPalette />
      <CourseBox />
      <ShortcutSheet />
      <ThemePanel />
      <Toasts />
    </div>
  );
}
