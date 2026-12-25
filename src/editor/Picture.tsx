import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MIN_WIDTH } from "../format/picture";
import type { PictureBlock } from "../format/schema";
import { turnPicture } from "../pictures";
import { setPicture } from "../store/notebook";
import { getPicture } from "../store/pictures";
import { closePicture, openPicture, useUI } from "../store/ui";
import { registerEditor } from "./focus";
import { PictureMenu } from "./LineMenu";

/** The address of a stored picture: undefined until it is known, and null if
 *  the picture isn't there. */
function usePicture(id: string): string | null | undefined {
  const [found, setFound] = useState<{ id: string; url: string | null }>();
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    const show = (blob: Blob | null) => {
      if (gone) return;
      url = blob && URL.createObjectURL(blob);
      setFound({ id, url });
    };
    getPicture(id).then(show, () => show(null));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return found?.id === id ? found.url : undefined;
}

/** The width nearest to this that the page has room for. */
function fitted(el: HTMLElement, width: number): number {
  const line = el.parentElement!;
  const { paddingLeft, paddingRight } = getComputedStyle(line);
  const room = line.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
  return Math.round(Math.max(MIN_WIDTH, Math.min(width, room)));
}

/** A picture on the page, sized by its corner. */
export const Picture = memo(function Picture({ block }: { block: PictureBlock }) {
  const { id, picture, w, h } = block;
  const ref = useRef<HTMLDivElement>(null);
  const url = usePicture(picture);
  /** Its width while the corner is dragged. */
  const [dragged, setDragged] = useState<number | null>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);

  const fit = (width: number) => fitted(ref.current!, width);

  useLayoutEffect(() => {
    const el = ref.current!;
    return registerEditor(id, {
      focus: () => el.focus(),
      isEmpty: () => true,
      picture: {
        resize: (by) => setPicture(id, { width: fitted(el, el.offsetWidth * by) }),
        view: () => openPicture({ picture, w, h }),
      },
    });
  }, [id, picture, w, h]);

  const release = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const width = fit(drag.current.width + e.clientX - drag.current.x);
    drag.current = null;
    setDragged(null);
    if (e.type === "pointerup") setPicture(id, { width });
  };

  return (
    <div className="block block-picture" data-new-page={block.newPage}>
      <div className="line">
        <div
          ref={ref}
          className="picture"
          data-target-id={id}
          tabIndex={0}
          role="group"
          aria-label="Picture"
          style={{ width: dragged ?? block.width, aspectRatio: `${w} / ${h}` }}
          onDoubleClick={() => url && openPicture({ picture, w, h })}
        >
          {url && <img src={url} alt="" draggable={false} />}
          {url === null && <p>This picture isn't on this device.</p>}
          <span
            className="picture-corner"
            title="Drag to resize"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, width: ref.current!.offsetWidth };
            }}
            onPointerMove={(e) => drag.current && setDragged(fit(drag.current.width + e.clientX - drag.current.x))}
            onPointerUp={release}
            onPointerCancel={release}
            onDoubleClick={(e) => e.stopPropagation()}
          />
        </div>
        <PictureMenu blockId={id} turn={() => void turnPicture(block)} />
      </div>
    </div>
  );
});

/** A picture as big as the window, to read what is small on it. */
export function PictureView() {
  const open = useUI((s) => s.picture);
  return open && <PictureViewInner {...open} />;
}

function PictureViewInner({ picture, w, h }: { picture: string; w: number; h: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  const url = usePicture(picture);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="picture-view" aria-label="Picture" onClose={() => ref.current?.open || closePicture()} onClick={() => ref.current!.close()}>
      {url && <img src={url} alt="" style={{ aspectRatio: `${w} / ${h}` }} />}
    </dialog>
  );
}
