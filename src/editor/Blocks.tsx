import { memo, useLayoutEffect, useRef } from "react";
import type { Block, MathBlock as MathBlockT, TextBlock as TextBlockT } from "../format/schema";
import { setText } from "../store/notebook";
import { useSettings } from "../store/settings";
import { DivisionTable } from "./DivisionTable";
import { registerEditor } from "./focus";
import { BlockMenu } from "./LineMenu";
import { MathLine } from "./MathLine";
import { Sketch } from "./Sketch";

const MathBlockView = memo(function MathBlockView({ block }: { block: MathBlockT }) {
  return (
    <div className="block block-math">
      {block.lines.map((line) => (
        <MathLine
          key={line.id}
          blockId={block.id}
          lineId={line.id}
          initialLatex={line.latex}
        />
      ))}
    </div>
  );
});

function autoSize(ta: HTMLTextAreaElement) {
  ta.style.height = "auto";
  ta.style.height = `${ta.scrollHeight}px`;
}

/** Uncontrolled textarea: filled once from the store, reports edits upward. */
const TextBlockView = memo(function TextBlockView({ block }: { block: TextBlockT }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const initial = useRef(block.text);
  const blockId = block.id;

  useLayoutEffect(() => {
    const ta = ref.current!;
    ta.value = initial.current;
    autoSize(ta);
    return registerEditor(blockId, {
      focus(at) {
        ta.focus();
        const pos = at === "start" ? 0 : ta.value.length;
        ta.setSelectionRange(pos, pos);
      },
      isEmpty: () => ta.value === "",
    });
  }, [blockId]);

  // The same words take more or fewer rows at another text size or width.
  const textSize = useSettings((s) => s.textSize);
  useLayoutEffect(() => {
    const ta = ref.current!;
    let width = 0;
    const observer = new ResizeObserver(() => {
      if (ta.clientWidth === width) return;
      width = ta.clientWidth;
      autoSize(ta);
    });
    observer.observe(ta);
    return () => observer.disconnect();
  }, [textSize]);

  return (
    <div className="block block-text">
      <div className="line">
        <textarea
          ref={ref}
          className="text-input"
          data-target-id={blockId}
          rows={1}
          placeholder="Write something…"
          aria-label="Text"
          onInput={(e) => {
            autoSize(e.currentTarget);
            setText(blockId, e.currentTarget.value);
          }}
        />
        <BlockMenu blockId={blockId} />
      </div>
    </div>
  );
});

const DividerView = memo(function DividerView({ blockId }: { blockId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    return registerEditor(blockId, { focus: () => el.focus(), isEmpty: () => true });
  }, [blockId]);
  return (
    <div className="block block-divider">
      <div className="line">
        <div
          ref={ref}
          className="divider"
          data-target-id={blockId}
          tabIndex={0}
          role="separator"
          aria-label="Divider"
        />
        <BlockMenu blockId={blockId} />
      </div>
    </div>
  );
});

export function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "math":
      return <MathBlockView block={block} />;
    case "text":
      return <TextBlockView block={block} />;
    case "divider":
      return <DividerView blockId={block.id} />;
    case "division":
      return <DivisionTable block={block} />;
    case "sketch":
      return <Sketch block={block} />;
  }
}
