import { useEffect, useRef, useState } from "react";
import { startDivision } from "../commands";
import { shortcutText, type CommandId } from "../keymap";
import { addSketch, deleteBlock, deleteLine, moveBlock, moveLine } from "../store/notebook";
import { getEditor } from "./focus";

export interface MenuItem {
  label: string;
  command?: CommandId;
  run: () => void;
  danger?: boolean;
}

/** The single per-row action spot: a small button at the right edge of the
 *  row, shown on hover and focus-within, that opens a menu. */
export function ActionMenu({
  items,
  label,
  focusId,
}: {
  items: (MenuItem | "sep")[];
  label: string;
  /** Editor to give focus back to after an action that doesn't move focus. */
  focusId: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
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
      setOpen(false);
      getEditor(focusId)?.focus("end");
    }
  };

  return (
    <div className="row-actions" ref={rootRef} onMouseDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="icon-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        tabIndex={-1}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="3.5" cy="8" r="1.25" fill="currentColor" />
          <circle cx="8" cy="8" r="1.25" fill="currentColor" />
          <circle cx="12.5" cy="8" r="1.25" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="menu" role="menu" ref={menuRef} onKeyDownCapture={onMenuKey}>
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
                  getEditor(focusId)?.focus("end");
                  item.run();
                }}
              >
                <span>{item.label}</span>
                {item.command && <kbd>{shortcutText(item.command)}</kbd>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function LineMenu({ blockId, lineId }: { blockId: string; lineId: string }) {
  return (
    <ActionMenu
      label="Line actions"
      focusId={lineId}
      items={[
        { label: "Synthetic division", command: "line.synthetic", run: () => startDivision("synthetic", blockId, lineId) },
        { label: "Long division", command: "line.longDivision", run: () => startDivision("long", blockId, lineId) },
        { label: "Sketch", command: "block.sketch", run: () => addSketch({ kind: "line", blockId, lineId }) },
        "sep",
        { label: "Move line up", command: "item.moveUp", run: () => moveLine(blockId, lineId, -1) },
        { label: "Move line down", command: "item.moveDown", run: () => moveLine(blockId, lineId, 1) },
        { label: "Move block up", command: "block.moveUp", run: () => moveBlock(blockId, -1, lineId) },
        { label: "Move block down", command: "block.moveDown", run: () => moveBlock(blockId, 1, lineId) },
        "sep",
        { label: "Delete line", run: () => deleteLine(blockId, lineId), danger: true },
        { label: "Delete block", command: "block.delete", run: () => deleteBlock(blockId, lineId), danger: true },
      ]}
    />
  );
}

export function BlockMenu({ blockId }: { blockId: string }) {
  return (
    <ActionMenu
      label="Block actions"
      focusId={blockId}
      items={[
        { label: "Move up", command: "item.moveUp", run: () => moveBlock(blockId, -1, blockId) },
        { label: "Move down", command: "item.moveDown", run: () => moveBlock(blockId, 1, blockId) },
        "sep",
        { label: "Delete", command: "block.delete", run: () => deleteBlock(blockId, blockId), danger: true },
      ]}
    />
  );
}
