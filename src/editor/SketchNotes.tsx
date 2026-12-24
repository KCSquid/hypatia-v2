import { useRef } from "react";
import { NOTE_COLORS, type SketchNote } from "../format/schema";
import { NOTE_STRIP, resizeNote } from "./strokes";

/** Smallest size on screen, in pixels. */
const MIN_W = 60;
const MIN_H = 44;
const TEXT_SIZE = 19;

interface Props {
  note: SketchNote;
  /** Screen pixels per sketch unit. */
  px: number;
  position: React.CSSProperties;
  /** On the page a note is only shown, not edited. */
  editable: boolean;
  /** While it is being dragged or resized. */
  onDrag(note: SketchNote): void;
  onDrop(keep: boolean): void;
  onChange(patch: Partial<SketchNote>): void;
  onDelete(): void;
  onFocus(): void;
  onBlur(): void;
  onDone(): void;
}

/** A sticky note: drag it anywhere to move it, click it to type, drag the
 *  corner to resize it, text included. It grows by itself when the text needs more room. */
export function StickyNote({ note, px, position, editable, onDrag, onDrop, onChange, onDelete, onFocus, onBlur, onDone }: Props) {
  const drag = useRef<{ x: number; y: number; note: SketchNote; resize: boolean; moved: boolean } | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const unit = note.scale * px;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    // While typing, dragging in the text selects it.
    if (e.button !== 0 || !e.isPrimary || target.tagName === "TEXTAREA" || target.closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, note, resize: "resize" in target.dataset, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const from = d.note;
    onDrag(
      d.resize
        ? resizeNote(from, Math.max(Math.min(from.w, MIN_W / px), from.w + dx / px), Math.max(Math.min(from.h, MIN_H / px), from.h + dy / px))
        : { ...from, x: from.x + dx / px, y: from.y + dy / px },
    );
  };
  const end = (keep: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) {
      // The words can wrap differently at the new size: make room for them.
      const text = textRef.current;
      if (keep && d.resize && text && text.scrollHeight > text.clientHeight + 1)
        onDrag({ ...note, h: (text.offsetTop + text.scrollHeight) / px });
      onDrop(keep);
    }
    else if (keep && !d.resize) {
      const text = textRef.current;
      text?.focus({ preventScroll: true });
      text?.setSelectionRange(text.value.length, text.value.length);
    }
  };

  return (
    <div
      className={`sketch-note note-${note.color}`}
      data-note-id={note.id}
      data-editable={editable || undefined}
      style={{ ...position, width: note.w * px, height: note.h * px, fontSize: TEXT_SIZE * unit }}
      onPointerDown={editable ? onPointerDown : undefined}
      onPointerMove={onPointerMove}
      onPointerUp={() => end(true)}
      onPointerCancel={() => end(false)}
    >
      <div className="sketch-note-strip" style={{ height: NOTE_STRIP * unit }}>
        {editable && (
          // Keeps the focus in the text while a colour is picked.
          <span className="sketch-note-buttons" onMouseDown={(e) => e.preventDefault()}>
            {NOTE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                tabIndex={-1}
                className={`note-${c}`}
                aria-label={`${c[0].toUpperCase()}${c.slice(1)} note`}
                aria-pressed={c === note.color}
                onClick={() => onChange({ color: c })}
              />
            ))}
            <button type="button" tabIndex={-1} className="sketch-note-delete" aria-label="Delete note" title="Delete note" onClick={onDelete}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
              </svg>
            </button>
          </span>
        )}
      </div>
      <textarea
        ref={textRef}
        aria-label="Sticky note"
        value={note.text}
        readOnly={!editable}
        tabIndex={editable ? 0 : -1}
        spellCheck={false}
        placeholder={editable ? "Write a note" : ""}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone();
        }}
        onChange={(e) => {
          const el = e.currentTarget;
          const h = (el.offsetTop + el.scrollHeight) / px;
          onChange({ text: el.value, ...(el.scrollHeight > el.clientHeight ? { h: Math.max(note.h, h) } : {}) });
        }}
      />
      {editable && <span className="sketch-note-corner" data-resize title="Drag to resize" />}
    </div>
  );
}
