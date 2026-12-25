import { create } from "zustand";
import type { PictureBlock } from "../format/schema";

export interface Toast {
  id: number;
  message: string;
  kind: "info" | "error";
  action?: { label: string; run: () => void };
}

/** What the course box is open for. */
export type CourseTask = { file: string } | { rename: string };

type ShownPicture = Pick<PictureBlock, "picture" | "w" | "h">;

interface UI {
  palette: boolean;
  shortcuts: boolean;
  themes: boolean;
  course: CourseTask | null;
  /** The picture shown as big as the window. */
  picture: ShownPicture | null;
  toasts: Toast[];
}

export const useUI = create<UI>(() => ({
  palette: false,
  shortcuts: false,
  themes: false,
  course: null,
  picture: null,
  toasts: [],
}));

let toastSeq = 0;

export function toast(message: string, opts: Partial<Omit<Toast, "id" | "message">> & { seconds?: number } = {}): void {
  const id = ++toastSeq;
  const t: Toast = { id, message, kind: opts.kind ?? "info", action: opts.action };
  useUI.setState((s) => ({ toasts: [...s.toasts.slice(-2), t] }));
  setTimeout(() => dismissToast(id), (opts.seconds ?? (opts.kind === "error" ? 10 : 6)) * 1000);
}

export function dismissToast(id: number): void {
  useUI.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

/** One dialog at a time. */
const CLOSED = { palette: false, shortcuts: false, themes: false, course: null, picture: null };
export const isDialogOpen = (s: UI): boolean => s.palette || s.shortcuts || s.themes || s.course !== null || s.picture !== null;

export const openPalette = () => useUI.setState({ ...CLOSED, palette: true });
export const closePalette = () => useUI.setState({ palette: false });
export const togglePalette = () => useUI.setState((s) => ({ ...CLOSED, palette: !s.palette }));
export const toggleShortcuts = () => useUI.setState((s) => ({ ...CLOSED, shortcuts: !s.shortcuts }));
export const closeShortcuts = () => useUI.setState({ shortcuts: false });
export const openThemes = () => useUI.setState({ ...CLOSED, themes: true });
export const openCourse = (course: CourseTask) => useUI.setState({ ...CLOSED, course });
export const closeCourse = () => useUI.setState({ course: null });
export const openPicture = (picture: ShownPicture) => useUI.setState({ ...CLOSED, picture });
export const closePicture = () => useUI.setState({ picture: null });
export const closeThemes = () => useUI.setState({ themes: false });
