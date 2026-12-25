import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "../editor/Icon";
import { useFarewell } from "../motion";

export interface PickerItem {
  id: string;
  icon: IconName;
  label: ReactNode;
  hint?: string;
  run: () => void;
}

/** A box to type in with a list under it to choose from. What is in the list
 *  is up to whoever shows it. */
export function Picker({
  label,
  placeholder,
  query,
  onQuery,
  items,
  empty = "No matches",
  staysPut = false,
  onClose,
}: {
  label: string;
  placeholder: string;
  query: string;
  onQuery(query: string): void;
  items: PickerItem[];
  empty?: string;
  /** Choosing something leaves you where you were, so the focus goes back. */
  staysPut?: boolean;
  onClose(): void;
}) {
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const overlayRef = useFarewell<HTMLDivElement>();
  const restoreFocus = useRef(document.activeElement as HTMLElement | null);
  const selected = Math.min(index, Math.max(0, items.length - 1));

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const close = (refocus = true) => {
    onClose();
    if (refocus) restoreFocus.current?.focus?.();
  };
  const choose = (item: PickerItem | undefined) => {
    if (!item) return;
    close(staysPut);
    item.run();
  };

  return (
    <div ref={overlayRef} className="overlay" onMouseDown={() => close()}>
      <div className="palette" role="dialog" aria-label={label} onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-head">
          <Icon name="search" size={21} />
          <input
            autoFocus
            className="palette-input"
            placeholder={placeholder}
            aria-label={placeholder}
            value={query}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              onQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((selected + 1) % Math.max(1, items.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((selected - 1 + items.length) % Math.max(1, items.length));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(items[selected]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
            }}
          />
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {items.length === 0 && <div className="palette-empty">{empty}</div>}
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={i === selected}
              data-index={i}
              className="palette-item"
              onMouseMove={() => setIndex(i)}
              onClick={() => choose(item)}
            >
              <Icon name={item.icon} />
              <span className="palette-label">{item.label}</span>
              {item.hint && <span className="muted">{item.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
