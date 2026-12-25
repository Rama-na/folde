"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { formatBytes } from "@/lib/bytes";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The limit, on a tape measure you pull.
 *
 * It is a scroller, so a thumb gets the phone's own momentum and snapping for free, and
 * to a keyboard or a screen reader it is a slider. A figure somebody typed joins the
 * tape as a mark of its own, in its proper place.
 */
export function Tape({
  stops,
  value,
  onChange,
  label,
}: {
  stops: readonly number[];
  value: number;
  onChange: (bytes: number) => void;
  label: string;
}) {
  const marks = useMemo(() => [...new Set([...stops, value])].sort((a, b) => a - b), [stops, value]);
  const at = marks.indexOf(value);
  const scroller = useRef<HTMLDivElement>(null);
  const settling = useRef(false);
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const placed = useRef(false);

  const cell = (): number => {
    const stop = scroller.current?.querySelector<HTMLElement>(".tape-stop");
    return stop?.offsetWidth ?? 96;
  };

  // Follow the value when it changes from anywhere but a thumb on the tape itself.
  useBeforePaint(() => {
    const el = scroller.current;
    if (!el) return;
    const place = (behavior: ScrollBehavior): void => {
      const left = at * cell();
      if (Math.abs(el.scrollLeft - left) < 1) return;
      settling.current = true;
      el.scrollTo({ left, behavior });
    };
    place(placed.current ? "smooth" : "instant");
    placed.current = true;
    const resized = new ResizeObserver(() => place("instant"));
    resized.observe(el);
    return () => resized.disconnect();
  }, [at, marks]);

  const read = (): void => {
    const el = scroller.current;
    if (!el || settling.current) return;
    const nearest = marks[Math.max(0, Math.min(marks.length - 1, Math.round(el.scrollLeft / cell())))];
    if (nearest !== value) onChange(nearest);
  };

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const settled = (): void => {
      settling.current = false;
    };
    el.addEventListener("scrollend", settled);
    // For browsers without `scrollend`, and for a scroll that turned out not to move.
    const taken = (): void => {
      settling.current = false;
    };
    el.addEventListener("pointerdown", taken);
    el.addEventListener("wheel", taken, { passive: true });
    const timer = setInterval(() => {
      if (settling.current && Math.abs(el.scrollLeft - at * cell()) < 1) settling.current = false;
    }, 250);
    return () => {
      el.removeEventListener("scrollend", settled);
      el.removeEventListener("pointerdown", taken);
      el.removeEventListener("wheel", taken);
      clearInterval(timer);
    };
  }, [at]);

  const step = (by: number): void => onChange(marks[Math.max(0, Math.min(marks.length - 1, at + by))]);

  return (
    <div className="relative">
      <div
        ref={scroller}
        className="tape"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={marks.length - 1}
        aria-valuenow={at}
        aria-valuetext={formatBytes(value)}
        onScroll={read}
        onKeyDown={(event) => {
          const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -99, End: 99 }[event.key];
          if (!move) return;
          event.preventDefault();
          step(move);
        }}
        onPointerDown={(event) => {
          if (event.pointerType !== "mouse" || event.button !== 0) return;
          drag.current = { x: event.clientX, from: event.currentTarget.scrollLeft, moved: false };
        }}
        onPointerMove={(event) => {
          const held = drag.current;
          if (!held) return;
          if (!held.moved && Math.abs(event.clientX - held.x) > 4) {
            held.moved = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.classList.add("dragging");
          }
          if (held.moved) event.currentTarget.scrollLeft = held.from - (event.clientX - held.x);
        }}
        onPointerUp={(event) => {
          const held = drag.current;
          drag.current = null;
          event.currentTarget.classList.remove("dragging");
          if (!held?.moved) return;
          const el = event.currentTarget;
          el.scrollTo({ left: Math.round(el.scrollLeft / cell()) * cell(), behavior: "smooth" });
        }}
        onPointerCancel={(event) => {
          drag.current = null;
          event.currentTarget.classList.remove("dragging");
        }}
      >
        <div className="tape-track">
          {marks.map((mark) => {
            const [figure, unit] = formatBytes(mark).split(" ");
            return (
              <button
                key={mark}
                type="button"
                tabIndex={-1}
                aria-hidden
                className="tape-stop"
                style={mark === value ? ({ scrollInitialTarget: "nearest" } as React.CSSProperties) : undefined}
                onClick={() => onChange(mark)}
              >
                {figure}
                <small>{unit}</small>
              </button>
            );
          })}
        </div>
      </div>
      {/* The line the limit is read against. */}
      <div aria-hidden className="pointer-events-none absolute -top-3 left-1/2 h-[54px] w-[4px] -translate-x-1/2 bg-tape-ink lg:h-[62px]">
        <span className="absolute inset-x-0 top-0 h-3 bg-ink" />
      </div>
    </div>
  );
}
