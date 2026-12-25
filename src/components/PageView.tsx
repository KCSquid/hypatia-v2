import { useLayoutEffect, useRef } from "react";
import { runFromButton } from "../commands";
import { BlockView } from "../editor/Blocks";
import { registerEditor, requestFocus } from "../editor/focus";
import { Icon } from "../editor/Icon";
import { shortcutText } from "../keymap";
import { animate } from "../motion";
import { addBlockAfter, setSubtitle, setTitle, useNotebook } from "../store/notebook";
import { Glide } from "./Glide";

function focusFirstBlock() {
  const first = useNotebook.getState().page?.blocks[0];
  if (first) requestFocus(first.kind === "math" ? first.lines[0].id : first.id, "start");
  else addBlockAfter(null, "math", "title");
}

/** The title or the line under it. Enter goes straight to the work; the arrow
 *  keys go through both. */
function Heading({ id, value, placeholder, label, onChange }: { id: "title" | "subtitle"; value: string; placeholder: string; label: string; onChange(v: string): void }) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(
    () =>
      registerEditor(id, {
        focus: () => ref.current?.focus(),
        isEmpty: () => !ref.current?.value,
      }),
    [id],
  );
  return (
    <input
      ref={ref}
      className={id}
      data-target-id={id}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" && id === "title") requestFocus("subtitle");
        else if (e.key === "ArrowUp" && id === "subtitle") requestFocus("title");
        else if (e.key === "Enter" || e.key === "ArrowDown") focusFirstBlock();
        else return;
        e.preventDefault();
      }}
    />
  );
}

export function PageView() {
  const blocks = useNotebook((s) => s.page?.blocks);
  const pageId = useNotebook((s) => s.page?.id);
  const title = useNotebook((s) => s.page?.title ?? "");
  const subtitle = useNotebook((s) => s.page?.subtitle ?? "");
  const epoch = useNotebook((s) => s.epoch);
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (ref.current) animate(ref.current, { opacity: 0, translate: "0 12px" }, 480);
  }, [pageId]);
  if (!blocks || !pageId) return null;

  return (
    <article ref={ref} className="page">
      <Heading id="title" value={title} placeholder="Untitled" label="Page title" onChange={setTitle} />
      <Heading id="subtitle" value={subtitle} placeholder="Add a subtitle" label="Page subtitle" onChange={setSubtitle} />
      {/* Remounted from the store only on page open and undo/redo. */}
      <Glide key={`${pageId}:${epoch}`} shape={blocks.map((b) => (b.kind === "math" ? [b.id, ...b.lines.map((l) => l.id)].join() : b.id)).join()}>
        {blocks.map((b) => (
          <BlockView key={b.id} block={b} />
        ))}
      </Glide>
    </article>
  );
}

const ADD = [
  { command: "block.newMath", icon: "math", label: "Math" },
  { command: "block.newText", icon: "text", label: "Text" },
  { command: "block.sketch", icon: "graph", label: "Graph" },
  { command: "block.divider", icon: "divider", label: "Divider" },
] as const;

/** Adds below the block you are in, or at the end of the page. */
export function AddBar() {
  return (
    <div className="add-bar glass" role="toolbar" aria-label="Add a block" onMouseDown={(e) => e.preventDefault()}>
      {ADD.map((a) => (
        <button key={a.command} type="button" title={`${a.label} (${shortcutText(a.command)})`} onClick={() => runFromButton(a.command)}>
          <Icon name={a.icon} size={18} />
          <span>{a.label}</span>
        </button>
      ))}
    </div>
  );
}
