import { useCallback, memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  newId,
  SKETCH_COLORS,
  type SketchBlock,
  type SketchColor,
  type SketchDrawing,
  type NoteColor,
  type SketchLabel,
  type SketchNote,
  type Stroke,
} from "../format/schema";
import { shortcutText } from "../keymap";
import { parsePair } from "../math/coords";
import { farewell, settle } from "../motion";
import { setSketch, setSketchView, useNotebook } from "../store/notebook";
import { toast } from "../store/ui";
import { clearFullRequest, getEditor, intendFocus, isFullRequested, isIntendedFocus, registerEditor, type SketchTool } from "./focus";
import { BlockMenu } from "./LineMenu";
import { SketchAxes } from "./SketchAxes";
import { StickyNote } from "./SketchNotes";
import { Icon } from "./Icon";
import { useGlidingView } from "./useGlidingView";
import { MathAbove, Steps, Swatches, ToolButtons } from "./SketchControls";
import {
  addPoint,
  dotAt,
  ERASER,
  erase,
  formatPoint,
  frameOf,
  fromGraph,
  isBlankDrawing,
  isDot,
  isTap,
  acrossBox,
  neatLine,
  straightAt,
  newNote,
  parseStep,
  putDot,
  rescale,
  snap,
  straight,
  strokePath,
  type Point,
} from "./strokes";
import {
  baseScale,
  boundsOf,
  contains,
  gridFrame,
  HOME,
  isHome,
  PAGE_SIZE,
  previewView,
  visibleBox,
  zoomAt,
  zoomToFit,
  zoomToInclude,
  type Box,
  type Size,
  type View,
} from "./view";

const colorClass = (c: SketchColor | undefined) => (c ? ` ink-${c}` : "");

const HISTORY_LIMIT = 100;

interface Step {
  drawing: SketchDrawing;
  /** How many page-level steps came before this one, so Ctrl+Z can take back
   *  strokes and page changes in the order they were made. */
  pageSteps: number;
}

/** By block id: kept outside the component because page undo remounts it. */
const histories = new Map<string, { past: Step[]; future: Step[] }>();
const historyOf = (id: string) => histories.get(id) ?? { past: [], future: [] };
const pageSteps = () => useNotebook.getState().undo.length;

type Moving = { kind: "dot"; index: number } | { kind: "label"; id: string };

/**
 * A freehand sketch on numbered axes, for showing the main idea of a graph. On
 * the page it is a preview; clicking it opens it full screen to draw. It
 * never plots a function or points anything out; it only tells you where your
 * cursor and your own dots are. Like a text field, it owns its undo history; the page
 * only undoes adding, moving or deleting the block.
 */
export const Sketch = memo(function Sketch({ block }: { block: SketchBlock }) {
  const blockId = block.id;
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [tool, setTool] = useState<SketchTool>("pen");
  /** What is on screen during a drag, before it is saved on release. */
  const [draft, setDraft] = useState<SketchDrawing | null>(null);
  const drag = useRef<{ from: Point; last: Point; drawing: SketchDrawing; moving?: Moving } | null>(null);
  const [color, setColor] = useState<SketchColor>("blue");
  /** Where the mouse is over the graph. */
  const [hover, setHover] = useState<Point | null>(null);
  const [modHeld, setModHeld] = useState(false);
  /** The box for exact coordinates: adding points, or placing one dot again. */
  const [entry, setEntry] = useState<{ dot: Stroke | null } | null>(null);
  const entryRef = useRef<HTMLInputElement>(null);
  /** What the numbers typed in that box come to. */
  const [entryText, setEntryText] = useState("");
  const [full, setFull] = useState(() => isFullRequested(blockId));
  const [noteColor, setNoteColor] = useState<NoteColor>("yellow");
  const canvasRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>(PAGE_SIZE);
  const [view, setView] = useState<View>(block.view ?? HOME);
  const { glideTo, stopGlide } = useGlidingView(view, setView);
  /** Dragging the graph itself: where the mouse and the view were. */
  const pan = useRef<{ x: number; y: number; view: View } | null>(null);
  /** A label or note that was just placed, to be focused. */
  const newText = useRef<string | null>(null);
  /** The drawing from before the label or note being typed in. */
  const textBefore = useRef<SketchDrawing | null>(null);

  const saved = drawingOf(block);
  const current = useRef(saved);
  useLayoutEffect(() => {
    current.current = drawingOf(block);
  }, [block]);
  const frame = frameOf(block);
  useEffect(clearFullRequest, []);

  const shown = full ? view : previewView(view, saved, size);
  const box = visibleBox(shown, size);
  const base = baseScale(size);
  /** Lines and text in sketch units. They grow only a little with a bigger
   *  graph, and not at all with zooming, so there is more room to work in. */
  const ink = (base > 1 ? (1 + (base - 1) / 4) / base : 1) / shown.zoom;
  /** See strokes.ts: keeps the feel of drawing the same at any zoom. */
  const unit = 1 / shown.zoom;
  const grid = gridFrame(frame, shown.zoom);
  const snapped = (p: Point) => snap(p, frame, grid, unit);
  const at = (p: Point) => ({
    left: `${((p.x - box.x0) / (box.x1 - box.x0)) * 100}%`,
    top: `${((p.y - box.y0) / (box.y1 - box.y0)) * 100}%`,
  });

  const remember = (before: SketchDrawing) => {
    const past = [...historyOf(blockId).past, { drawing: before, pageSteps: pageSteps() }];
    histories.set(blockId, { past: past.slice(-HISTORY_LIMIT), future: [] });
  };
  const commit = (next: SketchDrawing) => {
    remember(current.current);
    current.current = next;
    setSketch(blockId, next);
  };

  /** Enter in the point box: adds the point, or moves the chosen dot to it. */
  const enterPoint = (): boolean => {
    const input = entryRef.current;
    if (!entry || !input || document.activeElement !== input) return false;
    const close = () => {
      setEntry(null);
      setEntryText("");
      rootRef.current?.focus({ preventScroll: true });
    };
    const text = input.value.trim();
    // Nothing typed, or a dot left where it was.
    if (!text || (entry.dot && text === input.defaultValue)) {
      close();
      return true;
    }
    const pair = parsePair(text);
    if (!pair) {
      toast("Type a point as two numbers with a comma, like 2, -3 or 2^3-7, pi/2.");
      return true;
    }
    const at = fromGraph(pair, frame);
    const wider = zoomToInclude(view, { x0: at.x, y0: at.y, x1: at.x, y1: at.y }, size);
    if (!wider) {
      toast("That point is too far out to show. Make the x or y step bigger to fit it.");
      return true;
    }
    setView(wider);
    const now = current.current;
    if (entry.dot) {
      const index = now.strokes.indexOf(entry.dot);
      if (index >= 0) commit({ ...now, strokes: now.strokes.map((s, i) => (i === index ? { ...s, points: [at.x, at.y] } : s)) });
      close();
    } else {
      commit({ ...now, strokes: putDot(now.strokes, at, color, tool === "open" ? "open" : "solid") });
      input.value = "";
      setEntryText("");
    }
    return true;
  };
  const enterPointRef = useRef(enterPoint);
  useLayoutEffect(() => {
    enterPointRef.current = enterPoint;
  });

  useLayoutEffect(() => {
    if (!entry) return;
    entryRef.current?.focus();
    entryRef.current?.select();
  }, [entry]);

  const focusRoot = () => rootRef.current?.focus({ preventScroll: true });

  const changeFull = (next: boolean, focus = true) => {
    if (drag.current || pan.current) return;
    if (!next) {
      setEntry(null);
      setEntryText("");
    }
    stopGlide();
    if (!next && full) farewell(rootRef.current!);
    setFull(next);
    setHover(null);
    if (focus) focusRoot();
  };
  const zoomBy = (factor: number) => glideTo((v) => zoomAt(v, v, factor));
  const live = useRef({ full, changeFull, size });
  useLayoutEffect(() => {
    live.current = { full, changeFull, size };
  });

  const measure = useCallback(() => {
    const { clientWidth: w, clientHeight: h } = canvasRef.current!;
    if (w > 0 && h > 0) setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
  }, []);
  // At once, so a click right after opening lands where it was made.
  useLayoutEffect(measure, [full, measure]);
  useLayoutEffect(() => {
    if (full) settle(rootRef.current);
  }, [full]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current!;
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    const onWheel = (e: WheelEvent) => {
      if (!live.current.full) return; // the preview scrolls with the page
      e.preventDefault();
      if (drag.current || pan.current) return;
      stopGlide();
      const lines = e.deltaMode === 0 ? e.deltaY : e.deltaY * 33;
      const factor = Math.exp(-Math.max(-300, Math.min(300, lines)) * (e.ctrlKey && Math.abs(lines) < 40 ? 0.01 : 0.0018));
      const r = canvas.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width;
      const fy = (e.clientY - r.top) / r.height;
      setView((v) => {
        const b = visibleBox(v, live.current.size);
        return zoomAt(v, { x: b.x0 + fx * (b.x1 - b.x0), y: b.y0 + fy * (b.y1 - b.y0) }, factor);
      });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [measure, stopGlide]);

  // Remembered with the page, once the zooming settles.
  const savedView = useRef(view);
  useEffect(() => {
    if (view === savedView.current) return;
    const timer = setTimeout(() => {
      savedView.current = view;
      setSketchView(blockId, isHome(view) ? undefined : view);
    }, 300);
    return () => clearTimeout(timer);
  }, [blockId, view]);

  useEffect(() => {
    if (!full) return;
    intendFocus(blockId);
    // Anything that moves you elsewhere on the page also brings the page back.
    // A focus nobody asked for doesn't: a math field you had just clicked can
    // still take it a moment after the graph opened.
    const onFocus = (e: FocusEvent) => {
      const host = (e.target as Element | null)?.closest?.<HTMLElement>("[data-target-id]");
      if (!host || host === rootRef.current) return;
      if (isIntendedFocus(host.dataset.targetId)) live.current.changeFull(false, false);
      else rootRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, [full, blockId]);

  const hovering = hover !== null;
  useEffect(() => {
    if (!hovering) return;
    // So the readout appears without having to move the mouse.
    const onKey = (e: KeyboardEvent) => setModHeld(e.ctrlKey || e.metaKey);
    const onBlur = () => setModHeld(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [hovering]);

  const setStep = (axis: "xStep" | "yStep", input: HTMLInputElement) => {
    const text = input.value.trim();
    const old = current.current[axis] ?? "1";
    if (text === old) return;
    if (parseStep(text) === null) {
      toast("A step is what one square is worth: a positive number like 2, 0.5 or pi/6.");
      input.value = old;
      return;
    }
    const steps = { xStep: current.current.xStep ?? "1", yStep: current.current.yStep ?? "1", [axis]: text };
    setEntry(null);
    commit(rescale(current.current, frame.xSquare, steps.xStep, steps.yStep));
    stopGlide();
    setView(HOME); // where one square is worth exactly the step
  };

  useLayoutEffect(() => {
    const travel = (from: "past" | "future", to: "past" | "future"): boolean => {
      const h = historyOf(blockId);
      const step = h[from][h[from].length - 1];
      if (!step || drag.current) return false;
      // The page changed after this stroke: that change goes first.
      const { lastEdit } = useNotebook.getState();
      if (from === "past" && lastEdit === "structure" && pageSteps() > step.pageSteps) return false;
      histories.set(blockId, {
        ...h,
        [from]: h[from].slice(0, -1),
        [to]: [...h[to], { drawing: current.current, pageSteps: step.pageSteps }],
      });
      current.current = step.drawing;
      setSketch(blockId, step.drawing);
      return true;
    };
    return registerEditor(blockId, {
      focus: () => rootRef.current?.focus(),
      isEmpty: () => document.activeElement === rootRef.current && isBlankDrawing(current.current),
      sketch: {
        setTool,
        setColor: (index) => setColor(SKETCH_COLORS[index]),
        openPoint: () => setEntry({ dot: null }),
        enterPoint: () => enterPointRef.current(),
        isFull: () => live.current.full,
        setFull: (next) => live.current.changeFull(next),
        zoom: (to) => glideTo((v) => (to === "home" ? HOME : zoomAt(v, v, to === "in" ? 1.25 : 0.8))),
        undo: () => travel("past", "future"),
        redo: () => travel("future", "past"),
      },
    });
  }, [blockId, glideTo]);

  // A label or note that was just placed takes focus so you can type straight away.
  useLayoutEffect(() => {
    if (!newText.current) return;
    const id = newText.current;
    newText.current = null;
    rootRef.current?.querySelector<HTMLElement>(`[data-label-id="${id}"], [data-note-id="${id}"] textarea`)?.focus({ preventScroll: true });
  }, [block.labels, block.notes]);

  const toPoint = (e: { clientX: number; clientY: number }): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    return {
      x: box.x0 + clamp((e.clientX - r.left) / r.width) * (box.x1 - box.x0),
      y: box.y0 + clamp((e.clientY - r.top) / r.height) * (box.y1 - box.y0),
    };
  };

  /** Ids of the labels under the pointer. */
  const labelsAt = (e: React.PointerEvent) =>
    [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-label-id]") ?? [])]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      })
      .map((el) => el.dataset.labelId!);

  const rub = (d: SketchDrawing, a: Point, b: Point, e: React.PointerEvent): SketchDrawing => {
    const hit = labelsAt(e);
    const strokes = erase(d.strokes, a, b, unit);
    if (strokes === d.strokes && hit.length === 0) return d;
    return { ...d, strokes, labels: hit.length ? d.labels.filter((l) => !hit.includes(l.id)) : d.labels };
  };

  const show = (drawing: SketchDrawing, last: Point) => {
    drag.current = { ...drag.current!, last, drawing };
    setDraft(drawing);
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drag.current || pan.current || !e.isPrimary) return;
    stopGlide();
    if (e.button === 1) {
      focusRoot();
      e.currentTarget.setPointerCapture(e.pointerId);
      pan.current = { x: e.clientX, y: e.clientY, view };
      return;
    }
    if (e.button !== 0 || tool === "label" || tool === "note") return;
    focusRoot();
    if (tool === "extend") {
      const { strokes } = current.current;
      const index = straightAt(strokes, toPoint(e), unit);
      if (index < 0) toast("Click a straight line to extend it. Curves can't be extended.");
      else commit({ ...current.current, strokes: strokes.map((s, i) => (i === index ? { ...s, endless: !s.endless } : s)) });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toPoint(e);
    const base = current.current;
    drag.current = { from: p, last: p, drawing: base };
    if (tool === "move") {
      const index = dotAt(base.strokes, p, unit);
      const id = labelsAt(e)[0];
      if (index >= 0) drag.current.moving = { kind: "dot", index };
      else if (id) drag.current.moving = { kind: "label", id };
      else {
        drag.current = null;
        pan.current = { x: e.clientX, y: e.clientY, view };
      }
      return;
    }
    if (tool === "eraser") show(rub(base, p, p, e), p);
    else if (tool === "open") show({ ...base, strokes: putDot(base.strokes, snapped(p), color, "open") }, p);
    else show({ ...base, strokes: [...base.strokes, { style: tool === "dashed" ? "dashed" : "solid", color, points: addPoint([], p, unit) }] }, p);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pan.current) {
      const { x, y, view: from } = pan.current;
      const scale = base * from.zoom;
      setHover(null);
      setView({ ...from, x: from.x - (e.clientX - x) / scale, y: from.y - (e.clientY - y) / scale });
      return;
    }
    const d = drag.current;
    const p = toPoint(e);
    if (e.pointerType !== "touch") {
      setHover(p);
      setModHeld(e.ctrlKey || e.metaKey);
    }
    if (!d) return;
    const { moving } = d;
    if (moving) {
      // A click that wobbles isn't a move.
      if (d.drawing === current.current && Math.hypot(p.x - d.from.x, p.y - d.from.y) < 4 * unit) return;
      const base = current.current;
      if (moving.kind === "dot") {
        const at = snapped(p);
        show({ ...base, strokes: base.strokes.map((s, i) => (i === moving.index ? { ...s, points: [at.x, at.y] } : s)) }, p);
      } else {
        const place = (l: SketchLabel) => ({ ...l, x: l.x + p.x - d.from.x, y: l.y + p.y - d.from.y });
        show({ ...base, labels: base.labels.map((l) => (l.id === moving.id ? place(l) : l)) }, p);
      }
      return;
    }
    if (tool === "eraser") {
      show(rub(d.drawing, d.last, p, e), p);
      return;
    }
    if (tool === "open") {
      const now = current.current;
      show({ ...now, strokes: putDot(now.strokes, snapped(p), color, "open") }, p);
      return;
    }
    const strokes = d.drawing.strokes.slice(0, -1);
    const stroke: Stroke = d.drawing.strokes[d.drawing.strokes.length - 1];
    let points: number[];
    if (e.shiftKey) points = straight(...neatLine(d.from, p, strokes, snapped, unit), unit);
    else if (tool !== "pen") points = straight(d.from, p, unit);
    else {
      // Fast strokes: the browser batches the in-between positions.
      const batch = e.nativeEvent.getCoalescedEvents?.() ?? [];
      points = (batch.length ? batch.map(toPoint) : [p]).reduce((line, q) => addPoint(line, q, unit), stroke.points);
    }
    show({ ...d.drawing, strokes: [...strokes, { ...stroke, points }] }, p);
  };

  const endDrag = (keep: boolean) => {
    pan.current = null;
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDraft(null);
    if (d.moving) {
      if (!keep) return;
      if (d.drawing !== current.current) commit(d.drawing);
      else if (d.moving.kind === "dot") setEntry({ dot: current.current.strokes[d.moving.index] });
      return;
    }
    const last = d.drawing.strokes[d.drawing.strokes.length - 1];
    // A click makes a dot with the pen, but means nothing for a straight line.
    if (keep && tool === "pen" && last && isTap(last.points, unit)) {
      commit({ ...current.current, strokes: putDot(current.current.strokes, snapped(d.from), color) });
      return;
    }
    const stray = (tool === "line" || tool === "dashed") && last && isTap(last.points, unit);
    if (keep && !stray && d.drawing !== current.current) commit(d.drawing);
  };

  /** Changes that belong to typing: remembered as one step when it ends. */
  const update = (patch: Partial<SketchDrawing>) => {
    current.current = { ...current.current, ...patch };
    setSketch(blockId, current.current);
  };

  const onClick = (e: React.MouseEvent) => {
    if (tool !== "label" && tool !== "note") return;
    const p = toPoint(e);
    const id = newId();
    newText.current = id;
    textBefore.current = current.current;
    if (tool === "label") {
      const label: SketchLabel = { id, x: Math.min(p.x, box.x1 - 40 * ink), y: p.y, color, text: "" };
      update({ labels: [...current.current.labels, label] });
    } else {
      update({ notes: [...(current.current.notes ?? []), newNote(id, p, unit, noteColor)] });
      setTool("move"); // so that the next click finishes the note instead of adding another
    }
  };

  const onTextFocus = () => void (textBefore.current ??= current.current);
  const onNoteBlur = () => {
    const before = textBefore.current;
    textBefore.current = null;
    if (before && before !== current.current) remember(before);
  };

  const onLabelBlur = (id: string) => {
    const before = textBefore.current;
    textBefore.current = null;
    const label = current.current.labels.find((l) => l.id === id);
    if (!label) return;
    if (!label.text.trim()) update({ labels: current.current.labels.filter((l) => l.id !== id) });
    const old = before?.labels.find((l) => l.id === id)?.text ?? "";
    if (before && old !== label.text.trim()) remember(before);
  };

  const changeNote = (id: string, patch: Partial<SketchNote>) => {
    const notes = (current.current.notes ?? []).map((n) => (n.id === id ? { ...n, ...patch } : n));
    if (patch.color) setNoteColor(patch.color);
    if (textBefore.current) update({ notes });
    else commit({ ...current.current, notes });
  };
  const dragNote = (note: SketchNote) => {
    // Always leave enough in sight to grab it again.
    const edge = 30 * note.scale;
    const x = Math.max(box.x0 + edge - note.w, Math.min(box.x1 - edge, note.x));
    const y = Math.max(box.y0, Math.min(box.y1 - edge, note.y));
    // The one you touched last lies on top.
    const others = (current.current.notes ?? []).filter((n) => n.id !== note.id);
    const next = { ...current.current, notes: [...others, { ...note, x, y }] };
    drag.current = { from: note, last: note, drawing: next };
    // Reordering now would drop the mouse, so that waits for the release.
    setDraft({ ...next, notes: (current.current.notes ?? []).map((n) => (n.id === note.id ? { ...note, x, y } : n)) });
  };
  const dropNote = (keep: boolean) => {
    const next = drag.current?.drawing;
    drag.current = null;
    setDraft(null);
    if (keep && next) commit(next);
    focusRoot();
  };
  const deleteNote = (id: string) => {
    focusRoot(); // ends any typing first, as a step of its own
    commit({ ...current.current, notes: (current.current.notes ?? []).filter((n) => n.id !== id) });
  };

  const drawing = draft ?? saved;
  const movingDot = draft && drag.current?.moving?.kind === "dot" ? drag.current.moving.index : -1;
  const overDot = movingDot >= 0 ? movingDot : hover && !draft ? dotAt(drawing.strokes, hover, unit) : -1;
  const target = hover && snapped(hover);
  const toExtend = tool === "extend" && hover ? drawing.strokes[straightAt(drawing.strokes, hover, unit)] : undefined;
  /** Where the coordinates are shown: your dot, or the cursor while Ctrl is held. */
  const readout: Point | null =
    overDot >= 0
      ? { x: drawing.strokes[overDot].points[0], y: drawing.strokes[overDot].points[1] }
      : modHeld
        ? target
        : null;
  const chosen = entry?.dot;

  const pickTool = (t: SketchTool) => {
    setTool(t);
    focusRoot();
  };
  const pickColor = (c: SketchColor) => {
    setColor(c);
    focusRoot();
  };
  const blank = isBlankDrawing(saved);
  const px = base * shown.zoom;
  const result = parsePair(entryText);
  const resultText = result && `(${formatPoint(fromGraph(result, frame), frame)})`;

  const entryField = (
    <label className="sketch-field sketch-entry">
      {chosen ? "Move to" : "Add point"}
      <input
        key={chosen ? chosen.points.join() : "new"}
        ref={entryRef}
        type="text"
        autoComplete="off"
        spellCheck={false}
        placeholder="2, -3"
        defaultValue={chosen ? formatPoint({ x: chosen.points[0], y: chosen.points[1] }, frame) : ""}
        onFocus={() => entry ?? setEntry({ dot: null })}
        onInput={(e) => setEntryText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.currentTarget.value = "";
          setEntryText("");
          setEntry(null);
          focusRoot();
        }}
      />
      {entry && (
        <span>
          {resultText && <output>= {resultText}</output>}
          {chosen ? "Enter to move it, Esc to cancel" : "Enter to add it, Esc when done"}
        </span>
      )}
    </label>
  );

  return (
    <div className="block block-sketch">
      <div className="line">
        <div ref={rootRef} className="sketch" data-target-id={blockId} data-tool={tool} data-full={full || undefined} tabIndex={0} role="group" aria-label="Graph">
          {full && (
            <div className="sketch-rail" role="toolbar" aria-label="Sketch tools">
              <h2>Sketch</h2>
              <ToolButtons tool={tool} onPick={pickTool} />
              <div className="sketch-rail-end">
                <button type="button" className="sketch-btn" tabIndex={-1} disabled={historyOf(blockId).past.length === 0} title={`Undo (${shortcutText("edit.undo")})`} onClick={() => getEditor(blockId)?.sketch?.undo()}>
                  <Icon name="undo" />
                  <span>Undo</span>
                </button>
                <button type="button" className="sketch-btn" tabIndex={-1} disabled={historyOf(blockId).future.length === 0} title={`Redo (${shortcutText("edit.redo")})`} onClick={() => getEditor(blockId)?.sketch?.redo()}>
                  <Icon name="redo" />
                  <span>Redo</span>
                </button>
                <button type="button" className="sketch-btn" tabIndex={-1} disabled={blank} title="Clear the whole graph (undo brings it back)" onClick={() => commit({ ...current.current, strokes: [], labels: [], notes: [] })}>
                  <Icon name="clear" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          )}
          <div className="sketch-main">
            {full && <MathAbove blockId={blockId} />}
            <div ref={canvasRef} className="sketch-canvas" title={full ? undefined : `Open graph (${shortcutText("sketch.full")})`} onClick={full ? undefined : () => changeFull(true)}>
              <svg
                ref={svgRef}
                style={{ "--ink": ink } as React.CSSProperties}
                viewBox={`${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0}`}
                role="img"
                aria-label="Hand-drawn graph on x and y axes"
                {...(full && {
                  onMouseDown: (e: React.MouseEvent) => e.button === 1 && e.preventDefault(),
                  onPointerDown,
                  onPointerMove,
                  onPointerUp: () => endDrag(true),
                  onPointerCancel: () => endDrag(false),
                  onPointerLeave: () => setHover(null),
                  onClick,
                })}
              >
                <SketchAxes grid={grid} box={box} ink={ink} />
                {drawing.strokes.map((s, i) => (
                  <StrokeShape key={i} stroke={s} box={s.endless ? box : undefined} />
                ))}
                {toExtend && !toExtend.endless && (
                  <g className="sketch-would-extend">
                    <StrokeShape stroke={{ ...toExtend, endless: true }} box={box} />
                  </g>
                )}
                {chosen && drawing.strokes.includes(chosen) && (
                  <circle className="sketch-ring" cx={chosen.points[0]} cy={chosen.points[1]} r={9 * ink} />
                )}
                {target && (tool === "pen" || tool === "open") && !draft && overDot < 0 && (
                  <circle className={`sketch-ring ink-${color}`} cx={target.x} cy={target.y} r={5 * ink} />
                )}
                {hover && tool === "eraser" && <circle className="sketch-ring" cx={hover.x} cy={hover.y} r={ERASER * unit} />}
              </svg>
              {!full && (
                <span className="sketch-open-hint glass" aria-hidden="true">
                  <Icon name="expand" size={16} />
                  {blank ? "Click to draw" : "Open"}
                </span>
              )}
              {readout && (
                <output
                  className="sketch-readout"
                  data-left={box.x1 - readout.x < 130 * ink || undefined}
                  data-below={readout.y - box.y0 < 40 * ink || undefined}
                  style={at(readout)}
                >
                  ({formatPoint(readout, grid)})
                </output>
              )}
              {drawing.labels.filter((l) => contains(box, l)).map((l) => (
                <input
                  key={l.id}
                  className={`sketch-label${colorClass(l.color)}`}
                  data-label-id={l.id}
                  style={at(l)}
                  type="text"
                  tabIndex={tool === "label" ? 0 : -1}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Sketch label"
                  value={l.text}
                  onFocus={onTextFocus}
                  onChange={(e) => {
                    const text = e.currentTarget.value;
                    update({ labels: current.current.labels.map((x) => (x.id === l.id ? { ...x, text } : x)) });
                  }}
                  onBlur={() => onLabelBlur(l.id)}
                />
              ))}
              {drawing.notes?.map((n) => (
                <StickyNote
                  key={n.id}
                  note={n}
                  px={px}
                  position={at(n)}
                  editable={full}
                  onDrag={dragNote}
                  onDrop={dropNote}
                  onChange={(patch) => changeNote(n.id, patch)}
                  onDelete={() => deleteNote(n.id)}
                  onFocus={onTextFocus}
                  onBlur={onNoteBlur}
                  onDone={focusRoot}
                />
              ))}
            </div>
          </div>
          {full && (
            <div className="sketch-rail sketch-panel">
              <button type="button" className="sketch-btn" tabIndex={-1} title="Leave full screen" onClick={() => changeFull(false)}>
                <Icon name="shrink" />
                <span>Back to page</span>
                <kbd>{shortcutText("sketch.exitFull")}</kbd>
              </button>
              <section>
                <h3>Colour</h3>
                <Swatches color={color} onPick={pickColor} />
              </section>
              <section>
                <h3>Exact point</h3>
                {entryField}
              </section>
              <section>
                <h3>Axes</h3>
                <Steps block={block} onSet={setStep} />
              </section>
              <section>
                <h3>View</h3>
                <div className="sketch-zoom">
                  <button type="button" className="sketch-btn" tabIndex={-1} aria-label="Zoom out" title={`Zoom out (${shortcutText("sketch.zoomOut")})`} onClick={() => { zoomBy(0.8); focusRoot(); }}>
                    <Icon name="zoomOut" />
                  </button>
                  <output>{Math.round(view.zoom * 100)}%</output>
                  <button type="button" className="sketch-btn" tabIndex={-1} aria-label="Zoom in" title={`Zoom in (${shortcutText("sketch.zoomIn")})`} onClick={() => { zoomBy(1.25); focusRoot(); }}>
                    <Icon name="zoomIn" />
                  </button>
                </div>
                <button type="button" className="sketch-btn" tabIndex={-1} disabled={blank} title="Show everything you've drawn" onClick={() => { const b = boundsOf(current.current); if (b) glideTo(() => zoomToFit(b, size)); focusRoot(); }}>
                  <Icon name="fit" />
                  <span>Fit drawing</span>
                </button>
                <button type="button" className="sketch-btn" tabIndex={-1} disabled={isHome(view)} title="Back to the first view" onClick={() => { glideTo(() => HOME); focusRoot(); }}>
                  <Icon name="home" />
                  <span>Reset</span>
                  <kbd>{shortcutText("sketch.zoomHome")}</kbd>
                </button>
              </section>
            </div>
          )}
        </div>
        <BlockMenu blockId={blockId} />
      </div>
    </div>
  );
});

const drawingOf = (b: SketchBlock): SketchDrawing => ({
  strokes: b.strokes,
  labels: b.labels,
  notes: b.notes,
  xStep: b.xStep,
  yStep: b.yStep,
});

const StrokeShape = memo(function StrokeShape({ stroke: s, box }: { stroke: Stroke; box?: Box }) {
  if (s.endless && box) {
    const { points, before } = acrossBox(s.points, box);
    return <path className={`sketch-${s.style}${colorClass(s.color)}`} d={strokePath(points)} strokeDashoffset={-before} />;
  }
  return isDot(s.points) ? (
    <circle className={`sketch-dot${s.style === "open" ? " sketch-open" : ""}${colorClass(s.color)}`} cx={s.points[0]} cy={s.points[1]} />
  ) : (
    <path className={`sketch-${s.style}${colorClass(s.color)}`} d={strokePath(s.points)} />
  );
});
