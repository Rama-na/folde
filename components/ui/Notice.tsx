"use client";

import { useEffect } from "react";
import { X } from "@phosphor-icons/react";
import { useWorkspace } from "@/lib/workspace";

/** What just happened, and the way to take it back. */
export function NoticeBar() {
  const { notice, hush } = useWorkspace();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(hush, notice.undo ? 9_000 : 4_000);
    return () => clearTimeout(timer);
  }, [notice, hush]);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(148px+var(--safe))] z-40 flex justify-center px-4 lg:bottom-8"
    >
      {notice && (
        <div
          key={notice.id}
          className="enter pointer-events-auto flex min-h-[52px] max-w-md items-center gap-1 rounded-control bg-ink py-1 pr-1 pl-5 text-canvas"
        >
          <span className="min-w-0 truncate font-medium">{notice.text}</span>
          {notice.undo && (
            <button
              type="button"
              className="min-h-[44px] rounded-control px-4 font-bold underline underline-offset-4"
              onClick={() => {
                notice.undo?.();
                hush();
              }}
            >
              Undo
            </button>
          )}
          <button type="button" aria-label="Dismiss" className="grid size-11 flex-none place-items-center" onClick={hush}>
            <X size={16} weight="bold" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
