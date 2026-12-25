"use client";

import { useState } from "react";
import { ArrowClockwise, ArrowLeft, ArrowRight, Check, MagnifyingGlassPlus, Trash } from "@phosphor-icons/react";
import dynamic from "next/dynamic";
import { movedTo, useReorder } from "@/lib/use-reorder";
import { useWorkspace, type Doc } from "@/lib/workspace";
import type { PagePlan, Rotation } from "@/modules/tools/types";
import { Paper } from "@/components/ui/Paper";

const Viewer = dynamic(() => import("./Viewer").then((m) => m.Viewer));

const GRID = "grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(130px,1fr))] lg:gap-x-6 lg:gap-y-8";

/**
 * Every page, laid out to be moved, turned and removed.
 *
 * Press pages to choose them and the tools for them appear at the bottom. Hold one to
 * move it. Nothing is final until the button at the end, and removing can be undone.
 */
export function ArrangePages({
  doc,
  pages,
  total,
  onChange,
}: {
  doc: Doc;
  pages: readonly PagePlan[];
  total: number;
  onChange: (pages: readonly PagePlan[]) => void;
}) {
  const { say } = useWorkspace();
  const [chosen, setChosen] = useState<readonly number[]>([]);
  const keys = pages.map((page) => String(page.from));
  const { container, held } = useReorder<HTMLOListElement>(keys, (key, to) => onChange(movedTo(pages, keys.indexOf(key), to)));
  const toggle = (from: number): void => setChosen((now) => (now.includes(from) ? now.filter((n) => n !== from) : [...now, from]));
  const picked = pages.filter((page) => chosen.includes(page.from));

  /** One place earlier or later, keeping several together. */
  const shift = (by: -1 | 1): void => {
    let next = [...pages];
    const order = by === -1 ? picked : [...picked].reverse();
    for (const page of order) {
      const at = next.indexOf(page);
      const to = at + by;
      if (to < 0 || to >= next.length || chosen.includes(next[to].from)) continue;
      next = movedTo(next, at, to);
    }
    onChange(next);
  };

  return (
    <>
      <p className="pb-4 text-soft">{pages.length === total ? `${total} ${total === 1 ? "page" : "pages"}` : `${pages.length} of ${total} pages kept`}</p>
      <ol ref={container} className={`${GRID} relative select-none`} aria-label="Pages in order">
        {pages.map((page, i) => {
          const on = chosen.includes(page.from);
          return (
            <li key={page.from} data-item={page.from} className={`transition-[scale] ${held === String(page.from) ? "relative z-10 scale-105" : ""}`}>
              <button type="button" aria-pressed={on} aria-label={`Page ${page.from}, in place ${i + 1}`} className="grid w-full grid-cols-[minmax(0,1fr)] justify-items-center gap-2" onClick={() => toggle(page.from)}>
                <PageFace doc={doc} page={page.from} turn={page.rotate} on={on || held === String(page.from)} />
                <span className={`small min-w-7 rounded-md px-1.5 text-center font-semibold ${on ? "bg-ink text-canvas" : ""}`}>{i + 1}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {picked.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-ink px-2 pt-2 pb-[calc(8px+var(--safe))] text-canvas lg:sticky lg:bottom-6 lg:mx-auto lg:mt-8 lg:w-max lg:rounded-[20px] lg:p-2">
          <div role="toolbar" aria-label={`${picked.length} ${picked.length === 1 ? "page" : "pages"} chosen`} className="mx-auto flex max-w-lg justify-between gap-1">
            <Act label="Earlier" onClick={() => shift(-1)} icon={<ArrowLeft size={22} weight="bold" aria-hidden />} />
            <Act label="Later" onClick={() => shift(1)} icon={<ArrowRight size={22} weight="bold" aria-hidden />} />
            <Act
              label="Turn"
              onClick={() =>
                onChange(pages.map((page) => (chosen.includes(page.from) ? { ...page, rotate: (((page.rotate ?? 0) + 90) % 360) as Rotation } : page)))
              }
              icon={<ArrowClockwise size={22} weight="bold" aria-hidden />}
            />
            <Act
              label="Remove"
              onClick={() => {
                const before = pages;
                onChange(pages.filter((page) => !chosen.includes(page.from)));
                setChosen([]);
                say(picked.length === 1 ? `Removed page ${picked[0].from}` : `Removed ${picked.length} pages`, () => onChange(before));
              }}
              icon={<Trash size={22} weight="bold" aria-hidden />}
            />
            <Act label="Done" onClick={() => setChosen([])} icon={<Check size={22} weight="bold" aria-hidden />} />
          </div>
        </div>
      )}
    </>
  );
}

function Act({ label, icon, onClick }: { label: string; icon: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="grid min-h-[56px] min-w-[64px] flex-1 place-content-center justify-items-center gap-1 rounded-control text-[13px] font-semibold active:opacity-60 lg:min-w-[84px]" onClick={onClick}>
      {icon}
      {label}
    </button>
  );
}

/** Press the pages to keep. */
export function PickPages({ doc, pages, taken, onChange }: { doc: Doc; pages: number; taken: readonly number[]; onChange: (pages: readonly number[]) => void }) {
  const [looking, setLooking] = useState(false);
  return (
    <>
      <div className="flex min-h-[44px] items-center justify-between pb-3">
        <p className="text-soft">{taken.length === 0 ? "Press the pages you want" : `${new Set(taken).size} of ${pages} chosen`}</p>
        <button type="button" className="link inline-flex min-h-[44px] items-center gap-2" onClick={() => setLooking(true)}>
          <MagnifyingGlassPlus size={18} aria-hidden />
          Look closer
        </button>
      </div>
      <ol className={GRID} aria-label="Pages">
        {Array.from({ length: pages }, (_, i) => i + 1).map((n) => {
          const on = taken.includes(n);
          return (
            <li key={n}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={`Page ${n}`}
                className="grid w-full grid-cols-[minmax(0,1fr)] justify-items-center gap-2"
                onClick={() => onChange(on ? taken.filter((page) => page !== n) : [...taken, n])}
              >
                <PageFace doc={doc} page={n} on={on} />
                <span className={`small min-w-7 rounded-md px-1.5 text-center font-semibold ${on ? "bg-ink text-canvas" : ""}`}>{n}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {looking && <Viewer doc={doc} onClose={() => setLooking(false)} />}
    </>
  );
}

function PageFace({ doc, page, turn, on }: { doc: Doc; page: number; turn?: number; on: boolean }) {
  return (
    <span className={`relative grid aspect-[3/4] w-full grid-cols-[minmax(0,1fr)] place-items-center rounded-lg bg-sunk p-2 transition-shadow ${on ? "shadow-[0_0_0_3px_var(--color-ink)]" : ""}`}>
      <Paper file={doc.file} id={doc.id} page={page} width={112} alt="" turn={turn} className="max-h-full" />
      {on && (
        <span className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-ink text-canvas">
          <Check size={14} weight="bold" aria-hidden />
        </span>
      )}
    </span>
  );
}
