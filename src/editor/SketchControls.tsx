import { convertLatexToMarkup } from "mathlive";
import { useLayoutEffect, useRef, useState } from "react";
import type { SketchBlock, SketchColor } from "../format/schema";
import { shortcutText, type CommandId } from "../keymap";
import { useNotebook } from "../store/notebook";
import type { SketchTool } from "./focus";
import { Icon } from "./Icon";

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
      <Icon name={t.tool} />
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
  const [shown, setShown] = useState(true);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [shown]);
  if (lines.length === 0) return null;
  // Keeps the focus on the graph, so its keys go on working.
  const toggle = { type: "button", tabIndex: -1, onMouseDown: (e: React.MouseEvent) => e.preventDefault() } as const;
  if (!shown)
    return (
      <button {...toggle} className="sketch-above-show glass" onClick={() => setShown(true)}>
        <Icon name="math" size={17} />
        Show math
      </button>
    );
  return (
    <div className="sketch-above glass">
      <div ref={ref} className="sketch-above-lines" aria-label="Math above this graph">
        {lines.map((l) => (
          <div key={l.id} dangerouslySetInnerHTML={{ __html: convertLatexToMarkup(l.latex) }} />
        ))}
      </div>
      <button {...toggle} className="icon-btn" aria-label="Hide the math" title="Hide the math" onClick={() => setShown(false)}>
        <Icon name="zoomOut" size={17} />
      </button>
    </div>
  );
}
