import { useLayoutEffect, useRef } from "react";
import { runFromButton } from "../commands";
import { BlockView } from "../editor/Blocks";
import { useCovers } from "../editor/covers";
import { registerEditor, requestFocus, type Caret } from "../editor/focus";
import { Icon } from "../editor/Icon";
import { autoSize, textCaret } from "../editor/textarea";
import { shortcutText } from "../keymap";
import { animate } from "../motion";
import { addBlockAfter, setSubtitle, setTitle, useNotebook } from "../store/notebook";
import { Glide } from "./Glide";
import { PageHeader } from "./PageHeader";

function focusFirstBlock() {
  const first = useNotebook.getState().page?.blocks[0];
  if (first) requestFocus(first.kind === "math" ? first.lines[0].id : first.id, "start");
  else addBlockAfter(null, "math", "title");
}

/** The title or the line under it. A long one wraps, but it is one line of
 *  text: Enter goes straight to the work, and the arrow keys go through both. */
function Heading({ id, value, placeholder, label, onChange }: { id: "title" | "subtitle"; value: string; placeholder: string; label: string; onChange(v: string, from: Caret): void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const from = useRef(0);
  useLayoutEffect(() => {
    const ta = ref.current!;
    const observer = new ResizeObserver(() => {
      const scale = getComputedStyle(ta).fontSize + ta.clientWidth;
      if (scale === ta.dataset.sizedFor) return;
      ta.dataset.sizedFor = scale;
      autoSize(ta);
    });
    observer.observe(ta);
    const unregister = registerEditor(id, { ...textCaret(ta), isEmpty: () => !ta.value });
    return () => {
      observer.disconnect();
      unregister();
    };
  }, [id]);
  useLayoutEffect(() => autoSize(ref.current!), [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={id}
      data-target-id={id}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      onBeforeInput={(e) => (from.current = e.currentTarget.selectionStart)}
      onChange={(e) => onChange(e.target.value.replace(/\s*[\r\n]+\s*/g, " "), from.current)}
      onKeyDown={(e) => {
        const { value: text, selectionStart: start, selectionEnd: end } = e.currentTarget;
        // In a title of several rows, up and down go through those first.
        const oneRow = e.currentTarget.clientHeight < 1.9 * parseFloat(getComputedStyle(e.currentTarget).lineHeight);
        const down = e.key === "ArrowDown" && (oneRow || start === text.length);
        const up = e.key === "ArrowUp" && (oneRow || end === 0);
        if (down && id === "title") requestFocus("subtitle");
        else if (up && id === "subtitle") requestFocus("title");
        else if (up && useNotebook.getState().page?.header) requestFocus("header.name");
        else if (e.key === "Enter" || down) focusFirstBlock();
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
  useCovers(ref);
  if (!blocks || !pageId) return null;

  return (
    <article ref={ref} className="page">
      <PageHeader />
      <Heading id="title" value={title} placeholder="Untitled" label="Page title" onChange={setTitle} />
      <Heading id="subtitle" value={subtitle} placeholder="Add a subtitle" label="Page subtitle" onChange={setSubtitle} />
      {/* Remounted from the store only when a page is opened. */}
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
  { command: "block.picture", icon: "picture", label: "Picture" },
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
