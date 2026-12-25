import type { EditorHandle } from "./focus";

/** Makes a text box as tall as what is in it. */
export function autoSize(ta: HTMLTextAreaElement): void {
  ta.style.height = "auto";
  ta.style.height = `${ta.scrollHeight}px`;
}

/** Placing the caret in a text box, and telling where it is. */
export const textCaret = (ta: HTMLTextAreaElement | HTMLInputElement): Pick<EditorHandle, "focus" | "caret"> => ({
  focus(at) {
    ta.focus();
    const pos = at === "start" ? 0 : typeof at === "number" ? at : ta.value.length;
    ta.setSelectionRange(pos, pos);
  },
  caret: () => ta.selectionEnd ?? "end",
});
