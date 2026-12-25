import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { startDivision } from "../commands";
import { shortcutText, type CommandId } from "../keymap";
import { addSketch, copyLineDown, deleteBlock, deleteLine, moveBlock, moveLine, toggleNewPage, useNotebook } from "../store/notebook";
import { copyAsPicture, copyForWord } from "../handIn";
import { farewell } from "../motion";
import type { Target } from "../store/ops";
import { getEditor } from "./focus";
import { Icon, type IconName } from "./Icon";

export interface MenuItem {
  label: string;
  icon: IconName;
  command?: CommandId;
  /** Shown where a shortcut would be: what to type for the same thing. */
  hint?: string;
  run: () => void;
  danger?: boolean;
}

/** The single per-row action spot: a small button at the right edge of the
 *  row, shown on hover and focus-within, that opens a menu. The menu is a
 *  popover: rows further down the page would otherwise lie on top of it. */
export function ActionMenu({
  items: given,
  label,
  focusId,
  children,
}: {
  /** As a function, asked for when the menu opens. */
  items: (MenuItem | "sep")[] | (() => (MenuItem | "sep")[]);
  label: string;
  /** What is on the button, instead of three dots. */
  children?: ReactNode;
  /** Editor to give focus back to after an action that doesn't move focus.
   *  Without one, as in the sidebar, the button itself takes the focus. */
  focusId?: string;
}) {
  const [open, setOpen] = useState(false);
  const items = !open ? [] : typeof given === "function" ? given() : given;
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const giveBack = () => {
    const editor = focusId && getEditor(focusId);
    if (editor) editor.focus(editor.caret?.() ?? "end");
    else if (focusId) return;
    else rootRef.current?.querySelector("button")?.focus();
  };

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    menu.showPopover();
    // Under the button, or over it when there is no room below.
    const at = rootRef.current!.getBoundingClientRect();
    const below = at.bottom + 4;
    const top = below + menu.offsetHeight <= innerHeight - 8 ? below : at.top - 4 - menu.offsetHeight;
    menu.style.top = `${Math.max(8, Math.min(top, innerHeight - 8 - menu.offsetHeight))}px`;
    menu.style.transformOrigin = top < below ? "bottom right" : "top right";
    menu.style.left = `${Math.max(8, at.right - menu.offsetWidth)}px`;
    menu.querySelector("button")?.focus({ preventScroll: true });

    const close = () => setOpen(false);
    const onOutside = (e: Event) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    // Capturing, so another row's menu button closes this one too.
    document.addEventListener("mousedown", onOutside, true);
    document.addEventListener("scroll", onOutside, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onOutside, true);
      document.removeEventListener("scroll", onOutside, true);
      window.removeEventListener("resize", close);
      farewell(menu);
    };
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const buttons = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const d = e.key === "ArrowDown" ? 1 : -1;
      buttons[(i + d + buttons.length) % buttons.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      giveBack();
    }
  };

  return (
    <div className={children ? "menu-host" : "row-actions"} ref={rootRef} onMouseDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={children ? "course-tag" : "icon-btn"}
        aria-label={label}
        title={children ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        tabIndex={focusId ? -1 : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {children ?? (
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="3.5" cy="8" r="1.25" fill="currentColor" />
            <circle cx="8" cy="8" r="1.25" fill="currentColor" />
            <circle cx="12.5" cy="8" r="1.25" fill="currentColor" />
          </svg>
        )}
      </button>
      {open && (
        <div className="menu" role="menu" popover="manual" ref={menuRef} onKeyDownCapture={onMenuKey}>
          {items.map((item, i) =>
            item === "sep" ? (
              <div key={i} className="menu-sep" role="separator" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={item.danger ? "danger" : undefined}
                onClick={() => {
                  setOpen(false);
                  giveBack();
                  item.run();
                }}
              >
                <Icon name={item.icon} />
                <span>{item.label}</span>
                {(item.command || item.hint) && <kbd>{item.hint ?? shortcutText(item.command!)}</kbd>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** For the block, or for what is under a line in it. */
function newPageItem(target: Target): MenuItem {
  const block = useNotebook.getState().page?.blocks.find((b) => b.id === target.blockId);
  const first = target.kind !== "line" || (block?.kind === "math" && block.lines[0].id === target.lineId);
  return { label: block?.newPage && first ? "Don't print on a new page" : "Print from here on a new page", icon: "page", run: () => toggleNewPage(target) };
}

export function LineMenu({ blockId, lineId }: { blockId: string; lineId: string }) {
  return (
    <ActionMenu
      label="Line actions"
      focusId={lineId}
      items={() => [
        { label: "Copy line down", icon: "copy", command: "line.copyDown", run: () => copyLineDown(blockId, lineId) },
        { label: "Copy as a picture", icon: "picture", run: () => void copyAsPicture(lineId) },
        { label: "Copy for Word", icon: "math", run: () => void copyForWord(lineId) },
        "sep",
        { label: "Synthetic division", icon: "synthetic", command: "line.synthetic", run: () => startDivision("synthetic", blockId, lineId) },
        { label: "Long division", icon: "longDivision", command: "line.longDivision", run: () => startDivision("long", blockId, lineId) },
        { label: "Sketch", icon: "graph", command: "block.sketch", run: () => addSketch({ kind: "line", blockId, lineId }) },
        "sep",
        { label: "Move line up", icon: "up", command: "item.moveUp", run: () => moveLine(blockId, lineId, -1) },
        { label: "Move line down", icon: "down", command: "item.moveDown", run: () => moveLine(blockId, lineId, 1) },
        { label: "Move block up", icon: "blockUp", command: "block.moveUp", run: () => moveBlock(blockId, -1, lineId) },
        { label: "Move block down", icon: "blockDown", command: "block.moveDown", run: () => moveBlock(blockId, 1, lineId) },
        newPageItem({ kind: "line", blockId, lineId }),
        "sep",
        { label: "Delete line", icon: "close", run: () => deleteLine(blockId, lineId), danger: true },
        { label: "Delete block", icon: "clear", command: "block.delete", run: () => deleteBlock(blockId, lineId), danger: true },
      ]}
    />
  );
}

const blockItems = (blockId: string): (MenuItem | "sep")[] => [
  { label: "Move up", icon: "blockUp", command: "item.moveUp", run: () => moveBlock(blockId, -1, blockId) },
  { label: "Move down", icon: "blockDown", command: "item.moveDown", run: () => moveBlock(blockId, 1, blockId) },
  newPageItem({ kind: "divider", blockId }), // any kind that is one place
  "sep",
  { label: "Delete", icon: "clear", command: "block.delete", run: () => deleteBlock(blockId, blockId), danger: true },
];

export function TextMenu({ blockId }: { blockId: string }) {
  const make = (kind: "h1" | "h2" | "ul" | "ol") => () => getEditor(blockId)?.toggle?.(kind);
  return (
    <ActionMenu
      label="Text actions"
      focusId={blockId}
      items={() => [
        { label: "Math", icon: "math", command: "text.math", run: () => getEditor(blockId)?.math?.() },
        { label: "Heading", icon: "label", hint: "#", run: make("h1") },
        { label: "Small heading", icon: "label", hint: "##", run: make("h2") },
        { label: "List", icon: "list", hint: "-", run: make("ul") },
        { label: "Numbered list", icon: "numbers", hint: "1.", run: make("ol") },
        "sep",
        ...blockItems(blockId),
      ]}
    />
  );
}

export function PictureMenu({ blockId, turn }: { blockId: string; turn(): void }) {
  const picture = () => getEditor(blockId)?.picture;
  return (
    <ActionMenu
      label="Picture actions"
      focusId={blockId}
      items={() => [
        { label: "View larger", icon: "expand", command: "picture.view", run: () => picture()?.view() },
        { label: "Turn", icon: "redo", run: turn },
        { label: "Bigger", icon: "zoomIn", command: "picture.bigger", run: () => picture()?.resize(1.25) },
        { label: "Smaller", icon: "zoomOut", command: "picture.smaller", run: () => picture()?.resize(0.8) },
        "sep",
        ...blockItems(blockId),
      ]}
    />
  );
}

export function BlockMenu({ blockId }: { blockId: string }) {
  return (
    <ActionMenu
      label="Block actions"
      focusId={blockId}
      items={() => blockItems(blockId)}
    />
  );
}
