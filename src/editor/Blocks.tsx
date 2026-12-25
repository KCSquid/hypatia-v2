import { memo, useLayoutEffect, useRef } from "react";
import type { Block, MathBlock as MathBlockT, TextBlock as TextBlockT } from "../format/schema";
import { shortcutText } from "../keymap";
import { endRun, setText } from "../store/notebook";
import { DivisionTable } from "./DivisionTable";
import { registerEditor } from "./focus";
import { BlockMenu, TextMenu } from "./LineMenu";
import { MathLine } from "./MathLine";
import { Picture } from "./Picture";
import { Sketch } from "./Sketch";
import { useSteps } from "./steps";
import { createTextEditor } from "./textEditor";

const MathBlockView = memo(function MathBlockView({ block }: { block: MathBlockT }) {
  const markOf = useSteps(block.lines);
  return (
    <div className="block block-math" data-new-page={block.newPage}>
      {block.lines.map((line) => (
        <MathLine
          key={line.id}
          blockId={block.id}
          lineId={line.id}
          initialLatex={line.latex}
          mark={markOf(line)}
        />
      ))}
    </div>
  );
});

/** Filled once from the store, reports edits upward (see textEditor.ts). */
const TextBlockView = memo(function TextBlockView({ block }: { block: TextBlockT }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(block.text);
  const blockId = block.id;

  useLayoutEffect(() => {
    const editor = createTextEditor(ref.current!, blockId, latest.current, (text, from, ownStep) => {
      latest.current = text; // for React's development double run
      if (ownStep) endRun();
      setText(blockId, text, from);
      if (ownStep) endRun();
    });
    const unregister = registerEditor(blockId, editor);
    return () => {
      unregister();
      editor.destroy();
    };
  }, [blockId]);

  return (
    <div className="block block-text" data-new-page={block.newPage}>
      <div className="line">
        <div
          ref={ref}
          className="text-input"
          data-target-id={blockId}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Text"
          data-placeholder={`Write something… (${shortcutText("text.math")} for math)`}
        />
        <TextMenu blockId={blockId} />
      </div>
    </div>
  );
});

const DividerView = memo(function DividerView({ blockId, newPage }: { blockId: string; newPage?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    return registerEditor(blockId, { focus: () => el.focus(), isEmpty: () => true });
  }, [blockId]);
  return (
    <div className="block block-divider" data-new-page={newPage}>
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
      return <DividerView blockId={block.id} newPage={block.newPage} />;
    case "division":
      return <DivisionTable block={block} />;
    case "sketch":
      return <Sketch block={block} />;
    case "picture":
      return <Picture block={block} />;
  }
}
