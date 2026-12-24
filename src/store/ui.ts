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
  toasts: Toast[];
}

export const useUI = create<UI>(() => ({
  palette: false,
  shortcuts: false,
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

export const openPalette = () => useUI.setState({ palette: true, shortcuts: false });
export const closePalette = () => useUI.setState({ palette: false });
export const togglePalette = () => useUI.setState((s) => ({ palette: !s.palette, shortcuts: false }));
export const toggleShortcuts = () => useUI.setState((s) => ({ shortcuts: !s.shortcuts, palette: false }));
export const closeShortcuts = () => useUI.setState({ shortcuts: false });
