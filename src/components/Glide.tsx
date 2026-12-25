import { Component, createRef, type ReactNode } from "react";
import { animate } from "../motion";

type Places = Map<Element, number>;

/** Where every block is, and every line within its block. */
function places(root: HTMLElement): Places {
  const out: Places = new Map();
  for (const block of root.children) {
    const top = block.getBoundingClientRect().top;
    out.set(block, top);
    if (block.matches(".block-math")) for (const line of block.children) out.set(line, line.getBoundingClientRect().top - top);
  }
  return out;
}

/** The blocks of a page. When one is added, moved or deleted, the others slide
 *  to their new places instead of jumping there. */
export class Glide extends Component<{ shape: string; children: ReactNode }> {
  private root = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(prev: { shape: string }): Places | null {
    return prev.shape === this.props.shape ? null : places(this.root.current!);
  }

  componentDidUpdate(_props: unknown, _state: unknown, before: Places | null) {
    if (!before) return;
    // Measured at rest; `before` already has where a running slide had got to.
    for (const el of this.root.current!.querySelectorAll(".block, .block > .line"))
      el.getAnimations().forEach((a) => a.id === "glide" && a.cancel());
    for (const [el, top] of places(this.root.current!)) {
      if (el.querySelector("[data-full]")) continue;
      const was = before.get(el);
      if (was !== undefined) {
        if (Math.abs(was - top) > 0.5) animate(el, { translate: `0 ${was - top}px` }, 420, "glide");
      } else if (el.matches(".block") || before.has(el.parentElement!)) {
        animate(el, { opacity: 0, translate: "0 -10px" }, 420, "glide");
      }
    }
  }

  render() {
    return (
      <div className="blocks" ref={this.root}>
        {this.props.children}
      </div>
    );
  }
}
