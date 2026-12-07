import { useLayoutEffect, useRef } from "react";
import { BlockView } from "../editor/Blocks";
import { registerEditor, requestFocus } from "../editor/focus";
import { shortcutText } from "../keymap";
import { addBlockAfter, setTitle, useNotebook } from "../store/notebook";

function TitleInput() {
  const title = useNotebook((s) => s.page?.title ?? "");
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(
    () =>
      registerEditor("title", {
        focus: () => ref.current?.focus(),
        isEmpty: () => !ref.current?.value,
      }),
    [],
  );
  return (
    <input
      ref={ref}
      className="title"
      data-target-id="title"
      value={title}
      placeholder="Untitled"
      aria-label="Page title"
      spellCheck={false}
      onChange={(e) => setTitle(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "ArrowDown") {
          e.preventDefault();
          const first = useNotebook.getState().page?.blocks[0];
          if (first) {
            const id = first.kind === "math" ? first.lines[0].id : first.id;
            requestFocus(id, "start");
          } else addBlockAfter(null, "math", "title");
        }
      }}
    />
  );
}

export function PageView() {
  const blocks = useNotebook((s) => s.page?.blocks);
  const pageId = useNotebook((s) => s.page?.id);
  const epoch = useNotebook((s) => s.epoch);
  if (!blocks || !pageId) return null;

  return (
    <article className="page">
      <TitleInput />
      {/* Remounted from the store only on page open and undo/redo. */}
      <div className="blocks" key={`${pageId}:${epoch}`}>
        {blocks.map((b) => (
          <BlockView key={b.id} block={b} />
        ))}
      </div>
      <button
        type="button"
        className="add-block"
        onClick={() => addBlockAfter(null, "math", null)}
      >
        New block <kbd>{shortcutText("block.newMath")}</kbd>
      </button>
    </article>
  );
}
