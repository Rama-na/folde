"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowsOut, MagnifyingGlassMinus, MagnifyingGlassPlus, X } from "@phosphor-icons/react";
import { formatBytes } from "@/lib/bytes";
import { useWorkspace, type Doc } from "@/lib/workspace";
import { Paper } from "@/components/ui/Paper";
import { FullScreen } from "@/components/ui/Sheet";

const ZOOMS = [1, 1.5, 2, 3, 4] as const;

/** Look at a document properly: every page, as large as somebody needs it. */
export function Viewer({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const { facts } = useWorkspace();
  const fact = facts.get(doc.id);
  return (
    <FullScreen label={doc.name} onClose={onClose}>
      <Head title={doc.name} detail={formatBytes(doc.size)} onClose={onClose} />
      {fact?.locked ? (
        <p className="m-auto max-w-sm px-6 text-center">This is locked with a password. Unlock it to see what is inside.</p>
      ) : (
        <Pages file={doc.file} id={doc.id} pages={fact?.pages ?? 1} />
      )}
    </FullScreen>
  );
}

/** The same spot in both files, one press apart. */
export function Compare({ before, after, name, onClose }: { before: Blob; after: Blob; name: string; onClose: () => void }) {
  const [side, setSide] = useState<"before" | "after">("after");
  const file = side === "before" ? before : after;
  const [pages, setPages] = useState(1);
  return (
    <FullScreen label={`Compare ${name}`} onClose={onClose}>
      <Head title={name} detail={`${formatBytes(before.size)} before, ${formatBytes(after.size)} after`} onClose={onClose} />
      <Pages key="pages" file={file} id={`${side}-${name}-${file.size}`} pages={pages} startAt={2} onPages={setPages} label={side} />
      <div className="border-t border-line bg-canvas px-4 pt-3 pb-[calc(12px+var(--safe))]">
        <div role="radiogroup" aria-label="Which one to show" className="mx-auto grid max-w-md grid-cols-2 gap-2">
          {(["before", "after"] as const).map((which) => (
            <button key={which} type="button" role="radio" aria-checked={side === which} className="choice !min-h-[52px]" onClick={() => setSide(which)}>
              {which === "before" ? "Original" : "Finished"}
            </button>
          ))}
        </div>
      </div>
    </FullScreen>
  );
}

function Head({ title, detail, onClose }: { title: string; detail: string; onClose: () => void }) {
  return (
    <div className="flex h-16 flex-none items-center gap-2 border-b border-line pr-2 pl-5">
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-semibold">{title}</h2>
        <p className="small truncate text-soft">{detail}</p>
      </div>
      <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
        <X size={20} weight="bold" aria-hidden />
      </button>
    </div>
  );
}

function Pages({
  file,
  id,
  pages: known,
  startAt = 0,
  onPages,
  label,
}: {
  file: Blob;
  id: string;
  pages: number;
  /** Index into ZOOMS. */
  startAt?: number;
  onPages?: (pages: number) => void;
  label?: string;
}) {
  const [zoom, setZoom] = useState(startAt);
  const [current, setCurrent] = useState(1);
  const [fit, setFit] = useState(320);
  const [count, setCount] = useState(known);
  const pages = Math.max(known, count);
  const scroller = useRef<HTMLDivElement>(null);
  const focus = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = (): void => setFit(Math.min(820, el.clientWidth - 32));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Keep the middle of the screen in the middle when the size changes.
  const width = Math.round(fit * ZOOMS[zoom]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !focus.current) return;
    el.scrollTo(focus.current.x * el.scrollWidth - el.clientWidth / 2, focus.current.y * el.scrollHeight - el.clientHeight / 2);
    focus.current = null;
  }, [width]);
  const change = (to: number): void => {
    const el = scroller.current;
    if (el) {
      focus.current = {
        x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
        y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
      };
    }
    setZoom(Math.max(0, Math.min(ZOOMS.length - 1, to)));
  };

  return (
    <div className="relative min-h-0 flex-1 bg-sunk">
      <div
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label={label ? `Pages, ${label}` : "Pages"}
        className="size-full overflow-auto overscroll-contain"
        onScroll={(event) => {
          const el = event.currentTarget;
          const middle = el.getBoundingClientRect().top + el.clientHeight / 2;
          const at = [...el.querySelectorAll("[data-page]")].findIndex((page) => page.getBoundingClientRect().bottom > middle);
          if (at !== -1) setCurrent(at + 1);
        }}
      >
        <div className="mx-auto grid w-max justify-items-center gap-4 p-4 pb-24">
          {Array.from({ length: pages }, (_, i) => (
            <div key={i} data-page={i + 1} style={{ width }}>
              <Paper
                file={file}
                id={id}
                page={i + 1}
                width={width}
                alt={pages === 1 ? "The document" : `Page ${i + 1}`}
                onDrawn={(drawn) => {
                  setCount(drawn.pages);
                  onPages?.(drawn.pages);
                }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
        <div className="pointer-events-auto flex items-center rounded-control bg-ink text-canvas">
          <button type="button" className="grid size-12 place-items-center disabled:opacity-40" aria-label="Zoom out" disabled={zoom === 0} onClick={() => change(zoom - 1)}>
            <MagnifyingGlassMinus size={21} weight="bold" aria-hidden />
          </button>
          <button type="button" className="grid size-12 place-items-center disabled:opacity-40" aria-label="Fit the width" disabled={zoom === 0} onClick={() => change(0)}>
            <ArrowsOut size={20} weight="bold" aria-hidden />
          </button>
          <button type="button" className="grid size-12 place-items-center disabled:opacity-40" aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => change(zoom + 1)}>
            <MagnifyingGlassPlus size={21} weight="bold" aria-hidden />
          </button>
          {pages > 1 && (
            <span className="min-w-20 pr-5 pl-2 text-center font-semibold" aria-live="polite">
              {current} of {pages}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
