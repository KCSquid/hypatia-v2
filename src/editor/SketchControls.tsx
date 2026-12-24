import { convertLatexToMarkup } from "mathlive";
import { useLayoutEffect, useRef } from "react";
import type { SketchBlock, SketchColor } from "../format/schema";
import { shortcutText, type CommandId } from "../keymap";
import { useNotebook } from "../store/notebook";
import type { SketchTool } from "./focus";

const ICONS = {
  pen: "M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.8zM14.5 6l3.5 3.5",
  line: "M5 19L19 5",
  dashed: "M5 19l2.8-2.8M10.6 13.4l2.8-2.8M16.2 7.8L19 5",
  extend: "M4 20L20 4M14.5 4H20v5.5M9.5 20H4v-5.5",
  open: "M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10M3 12h4M17 12h4",
  move: "M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5",
  label: "M5 7V5h14v2M12 5v14M9 19h6",
  note: "M5 4h14v10l-5 6H5zM14 20v-6h5M8.5 8.5h7M8.5 12h4",
  eraser: "M8 20l-4.3-4.3a1.8 1.8 0 0 1 0-2.6l8.9-8.9a1.8 1.8 0 0 1 2.6 0l4.6 4.6a1.8 1.8 0 0 1 0 2.6L11.5 20zM8.2 8.8l7 7M8 20h12",
  point: "M12 4v4M12 16v4M4 12h4M16 12h4M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2",
  undo: "M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9",
  redo: "M16 5l4 4l-4 4M20 9H10a5.5 5.5 0 0 0 0 11h5",
  clear: "M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13",
  zoomIn: "M12 5v14M5 12h14",
  zoomOut: "M5 12h14",
  fit: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9h6v6H9z",
  home: "M4 11.5L12 4l8 7.5M6.5 9.5V20h11V9.5",
  expand: "M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7",
  shrink: "M10 4v6H4M14 20v-6h6M10 10L4 4M14 14l6 6",
};

export function Icon({ name, size = 18 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

const TOOLS: { tool: SketchTool; label: string; command: CommandId }[] = [
  { tool: "pen", label: "Pen", command: "sketch.pen" },
  { tool: "line", label: "Line", command: "sketch.line" },
  { tool: "dashed", label: "Dashed", command: "sketch.dashed" },
  { tool: "extend", label: "Extend", command: "sketch.extend" },
  { tool: "open", label: "Open circle", command: "sketch.open" },
  { tool: "label", label: "Label", command: "sketch.label" },
  { tool: "note", label: "Sticky note", command: "sketch.note" },
  { tool: "move", label: "Move", command: "sketch.move" },
  { tool: "eraser", label: "Eraser", command: "sketch.eraser" },
];

const SWATCHES: { color: SketchColor; label: string; key: number }[] = [
  { color: "red", label: "Red", key: 1 },
  { color: "blue", label: "Blue", key: 2 },
  { color: "green", label: "Green", key: 3 },
  { color: "yellow", label: "Yellow", key: 4 },
  { color: "orange", label: "Orange", key: 5 },
  { color: "purple", label: "Purple", key: 6 },
  { color: "pink", label: "Pink", key: 7 },
  { color: "ink", label: "Black/white", key: 0 },
];

export function ToolButtons({ tool, onPick }: { tool: SketchTool; onPick(tool: SketchTool): void }) {
  return TOOLS.map((t) => (
    <button
      key={t.tool}
      type="button"
      className="sketch-btn"
      tabIndex={-1}
      aria-label={t.label}
      aria-pressed={tool === t.tool}
      title={`${t.label} (${shortcutText(t.command)})`}
      onClick={() => onPick(t.tool)}
    >
      <Icon name={t.tool} size={22} />
      <span>{t.label}</span>
      <kbd>{shortcutText(t.command)}</kbd>
    </button>
  ));
}

export function Swatches({ color, onPick }: { color: SketchColor; onPick(color: SketchColor): void }) {
  return (
    <span className="sketch-swatches" role="group" aria-label="Colour">
      {SWATCHES.map((s) => (
        <button
          key={s.color}
          type="button"
          tabIndex={-1}
          className={`ink-${s.color}`}
          aria-label={s.label}
          aria-pressed={color === s.color}
          title={`${s.label} (${s.key})`}
          onClick={() => onPick(s.color)}
        />
      ))}
    </span>
  );
}

export function Steps({
  block,
  onSet,
}: {
  block: SketchBlock;
  onSet(axis: "xStep" | "yStep", input: HTMLInputElement): void;
}) {
  return (
    <span className="sketch-steps">
      {(["xStep", "yStep"] as const).map((axis) => (
        <label key={axis} className="sketch-field" title="What one square is worth at 100% zoom, like 2, 0.5 or pi/6">
          {axis[0]} step
          <input
            key={block[axis]}
            type="text"
            autoComplete="off"
            spellCheck={false}
            defaultValue={block[axis] ?? "1"}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => onSet(axis, e.currentTarget)}
          />
        </label>
      ))}
    </span>
  );
}

/** The math just above the graph, so you can see what you are drawing. */
export function MathAbove({ blockId }: { blockId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const above = useNotebook((s) => {
    const blocks = s.page?.blocks ?? [];
    return blocks.slice(0, blocks.findIndex((b) => b.id === blockId)).filter((b) => b.kind === "math").at(-1);
  });
  const lines = above?.kind === "math" ? above.lines.filter((l) => l.latex.trim()) : [];
  // The last line is the one the graph was put under.
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, []);
  if (lines.length === 0) return null;
  return (
    <div ref={ref} className="sketch-above" aria-label="Math above this graph">
      {lines.map((l) => (
        <div key={l.id} dangerouslySetInnerHTML={{ __html: convertLatexToMarkup(l.latex) }} />
      ))}
    </div>
  );
}
