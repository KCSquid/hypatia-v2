import { create } from "zustand";

export interface Toast {
  id: number;
  message: string;
  kind: "info" | "error";
  action?: { label: string; run: () => void };
}

interface UI {
  palette: boolean;
  shortcuts: boolean;
  themes: boolean;
  toasts: Toast[];
}

export const useUI = create<UI>(() => ({
  palette: false,
  shortcuts: false,
  themes: false,
  toasts: [],
}));

let toastSeq = 0;

export function toast(message: string, opts: Partial<Omit<Toast, "id" | "message">> = {}): void {
  const id = ++toastSeq;
  const t: Toast = { id, message, kind: opts.kind ?? "info", action: opts.action };
  useUI.setState((s) => ({ toasts: [...s.toasts.slice(-2), t] }));
  setTimeout(() => dismissToast(id), opts.kind === "error" ? 10000 : 6000);
}

export function dismissToast(id: number): void {
  useUI.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

/** One dialog at a time. */
const CLOSED = { palette: false, shortcuts: false, themes: false };

export const openPalette = () => useUI.setState({ ...CLOSED, palette: true });
export const closePalette = () => useUI.setState({ palette: false });
export const togglePalette = () => useUI.setState((s) => ({ ...CLOSED, palette: !s.palette }));
export const toggleShortcuts = () => useUI.setState((s) => ({ ...CLOSED, shortcuts: !s.shortcuts }));
export const closeShortcuts = () => useUI.setState({ shortcuts: false });
export const openThemes = () => useUI.setState({ ...CLOSED, themes: true });
export const closeThemes = () => useUI.setState({ themes: false });
