import { useLayoutEffect, useRef } from "react";
import { registerEditor, requestFocus } from "../editor/focus";
import { textCaret } from "../editor/textarea";
import { HEADER_FIELDS, headerId, setHeader, useNotebook, type HeaderField } from "../store/notebook";
import { rememberName } from "../store/settings";

const LABELS: Record<HeaderField, string> = { name: "Name", course: "Class", date: "Date" };

function Field({ field, value }: { field: HeaderField; value: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const from = useRef(0);
  const id = headerId(field);
  useLayoutEffect(() => {
    const input = ref.current!;
    return registerEditor(id, { ...textCaret(input), isEmpty: () => !input.value });
  }, [id]);
  return (
    <label>
      <span>{LABELS[field]}</span>
      <input
        ref={ref}
        data-target-id={id}
        value={value}
        placeholder="…"
        autoComplete="off"
        spellCheck={false}
        onBeforeInput={(e) => (from.current = e.currentTarget.selectionStart ?? 0)}
        onChange={(e) => setHeader(field, e.target.value, from.current)}
        onBlur={(e) => field === "name" && rememberName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== "ArrowDown") return;
          e.preventDefault();
          requestFocus("title");
        }}
      />
    </label>
  );
}

/** Name, class and date over the title, for work that is handed in. */
export function PageHeader() {
  const header = useNotebook((s) => s.page?.header);
  if (!header) return null;
  return (
    <div className="page-header">
      {HEADER_FIELDS.map((f) => (
        <Field key={f} field={f} value={header[f]} />
      ))}
    </div>
  );
}
