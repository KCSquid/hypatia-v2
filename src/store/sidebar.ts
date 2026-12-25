import { create } from "zustand";
import { useSettings } from "./settings";

/** Where the sidebar lies over the page instead of beside it. The same width
 *  as in styles.css. */
const query = typeof matchMedia === "function" ? matchMedia("(max-width: 720px)") : null;

/** Over the page it is only there while it is needed, whatever it is set to
 *  on a wide screen. */
const useDrawer = create<{ narrow: boolean; open: boolean }>(() => ({ narrow: query?.matches ?? false, open: false }));
query?.addEventListener("change", (e) => useDrawer.setState({ narrow: e.matches, open: false }));

export const useDrawerOpen = () => useDrawer((s) => s.narrow && s.open);

export function useSidebarOpen(): boolean {
  const { narrow, open } = useDrawer();
  const beside = useSettings((s) => s.sidebarOpen);
  return narrow ? open : beside;
}

export function toggleSidebar(): void {
  if (useDrawer.getState().narrow) useDrawer.setState((s) => ({ open: !s.open }));
  else useSettings.setState((s) => ({ sidebarOpen: !s.sidebarOpen }));
}

export const closeDrawer = () => useDrawer.setState({ open: false });
