import { convertLatexToMarkup } from "mathlive";
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DivisionBlock } from "../format/schema";
import {
  cellsOf,
  checkCells,
  fracText,
  polyLatex,
  stepCount,
  syntheticRoot,
  termLatex,
  type Cell,
} from "../math/division";
import { setCell } from "../store/notebook";
import { registerEditor } from "./focus";
import { BlockMenu } from "./LineMenu";

const Tex = memo(function Tex({ latex }: { latex: string }) {
  // Built by us from validated coefficients and a single-letter variable.
  return <span dangerouslySetInnerHTML={{ __html: convertLatexToMarkup(latex) }} />;
});

/** Grid position: column 1 holds the divisor, term columns start at 2. */
const at = (row: number, col: number, span = 1): React.CSSProperties => ({
  gridRow: row + 1,
  gridColumn: `${col + 2} / span ${span}`,
});

/**
 * A synthetic or long division table. The app draws the layout and copies the
 * problem in; every number that takes working out is typed by the user. A
 * wrong number turns red once you leave its cell.
 *
 * Inputs are uncontrolled, like every other editor: filled from the store on
 * mount, then only reporting edits.
 */
export const DivisionTable = memo(function DivisionTable({ block }: { block: DivisionBlock }) {
  const blockId = block.id;
  const { method, variable, dividend, divisor } = block;
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const lastKey = useRef<string | null>(null);
  const initial = useRef(block.cells);
  /** The cell being typed in: not judged until you leave it. */
  const [editing, setEditing] = useState<string | null>(null);

  const cells = useMemo(
    () => cellsOf({ method, variable, dividend, divisor }),
    [method, variable, dividend, divisor],
  );
  const status = checkCells(block);
  const done = editing === null || status[editing] === "ok" ? cells.every((c) => status[c.key] === "ok") : false;

  useLayoutEffect(() => {
    const focusCell = (key: string | undefined): boolean => {
      const el = key === undefined ? undefined : inputs.current.get(key);
      if (!el) return false;
      el.focus();
      el.select();
      return true;
    };
    const currentIndex = () => cells.findIndex((c) => inputs.current.get(c.key) === document.activeElement);
    const isBlank = (c: Cell) => !inputs.current.get(c.key)?.value;

    return registerEditor(blockId, {
      focus(caret) {
        if (typeof caret === "object" && "cell" in caret && focusCell(caret.cell)) return;
        const target =
          caret === "start"
            ? (cells.find(isBlank) ?? cells[0])
            : (cells.find((c) => c.key === lastKey.current) ?? cells[cells.length - 1]);
        focusCell(target.key);
      },
      caret: () => (lastKey.current ? { cell: lastKey.current } : "start"),
      isEmpty: () => cells.every(isBlank),
      cells: {
        setAll(values) {
          for (const [key, input] of inputs.current) input.value = values[key] ?? "";
          setEditing(null);
        },
        currentIsBlank: () => {
          const c = cells[currentIndex()];
          return !c || isBlank(c);
        },
        step: (dir) => focusCell(cells[currentIndex() + dir]?.key),
        moveRow(dir) {
          const from = cells[currentIndex()];
          if (!from) return false;
          const beyond = cells.filter((c) => (c.row - from.row) * dir > 0);
          const row = dir === 1 ? Math.min(...beyond.map((c) => c.row)) : Math.max(...beyond.map((c) => c.row));
          const nearest = beyond
            .filter((c) => c.row === row)
            .sort((a, b) => Math.abs(a.col - from.col) - Math.abs(b.col - from.col))[0];
          return focusCell(nearest?.key);
        },
      },
    });
  }, [blockId, cells]);

  const onArrow = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    const el = e.currentTarget;
    const dir =
      e.key === "ArrowLeft" && el.selectionEnd === 0
        ? -1
        : e.key === "ArrowRight" && el.selectionStart === el.value.length
          ? 1
          : 0;
    const next = dir && cells[index + dir];
    if (!next) return;
    e.preventDefault();
    inputs.current.get(next.key)?.focus();
  };

  const n = dividend.length;
  const long = method === "long";
  const m = divisor.length - 1;

  return (
    <div className="block block-division" data-new-page={block.newPage}>
      <div className="line">
        <div
          className={`division division-${method}`}
          data-target-id={blockId}
          role="group"
          aria-label={`${long ? "Long" : "Synthetic"} division table`}
          style={{ gridTemplateColumns: `auto repeat(${n}, auto)` }}
        >
          <div className="division-side" style={{ gridRow: long ? 2 : 1, gridColumn: 1 }}>
            <Tex latex={long ? polyLatex(divisor, variable) : numberLatex(fracText(syntheticRoot(block)))} />
          </div>
          {long && <div className="division-rule" style={at(1, 0, n)} />}
          {dividend.map((c, i) => (
            <div key={i} className="division-given" style={at(long ? 1 : 0, i)}>
              <Tex latex={long ? termLatex(c, n - 1 - i, variable, i > 0) : numberLatex(c)} />
            </div>
          ))}
          {!long && <div className="division-rule" style={at(2, 0, n)} />}
          {long &&
            Array.from({ length: stepCount(block) }, (_, j) => (
              <Round key={j} j={j} m={m} broughtDown={dividend[j + m + 1]} power={n - 2 - j - m} variable={variable} />
            ))}
          {cells.map((c, i) => {
            const wrong = status[c.key] === "wrong" && editing !== c.key;
            const typedTerm = block.cells[c.key]?.includes(variable);
            return (
              <div key={c.key} className="division-cell" style={at(c.row, c.col)}>
                <input
                  ref={(el) => {
                    if (el) inputs.current.set(c.key, el);
                    else inputs.current.delete(c.key);
                  }}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  defaultValue={initial.current[c.key] ?? ""}
                  aria-label={c.label}
                  aria-invalid={wrong}
                  onInput={(e) => {
                    setEditing(c.key);
                    setCell(blockId, c.key, e.currentTarget.value.trim());
                  }}
                  onFocus={() => (lastKey.current = c.key)}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(e) => onArrow(e, i)}
                />
                {c.power !== undefined && c.power > 0 && (
                  <span className="division-power" data-hidden={typedTerm || undefined}>
                    <Tex latex={termLatex("1", c.power, variable, false)} />
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <BlockMenu blockId={blockId} />
      </div>
      <p className="division-note" aria-live="polite">
        {done && doneMessage(block)}
      </p>
    </div>
  );
});

/** The fixed parts of one round of long division: the minus sign, the line
 *  under the product, and the next term brought down. */
function Round({
  j,
  m,
  broughtDown,
  power,
  variable,
}: {
  j: number;
  m: number;
  broughtDown: string | undefined;
  power: number;
  variable: string;
}) {
  return (
    <>
      <div className="division-minus" style={{ gridRow: 3 + 2 * j, gridColumn: j + 1 }}>
        −
      </div>
      <div className="division-rule" style={at(3 + 2 * j, j, m + 1)} />
      {broughtDown !== undefined && (
        <div className="division-given" style={at(3 + 2 * j, j + m + 1)}>
          <Tex latex={termLatex(broughtDown, power, variable, true)} />
        </div>
      )}
    </>
  );
}

const numberLatex = (text: string) => termLatex(text, 0, "x", false);

function doneMessage(block: DivisionBlock): string {
  const lead = block.divisor[0];
  if (block.method === "synthetic" && lead !== "1") {
    return `The divisor starts with ${lead}${block.variable}, not ${block.variable}, so the bottom row isn't the quotient yet.`;
  }
  return "";
}
