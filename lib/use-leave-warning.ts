"use client";

import { useEffect } from "react";

/**
 * Warn before a refresh throws away a running job.
 *
 * Nothing is persisted, on purpose: browser storage on a shared or family device is
 * the wrong place for someone's Aadhaar. The cost is that a mistimed reload during a
 * forty-file run loses all of it, so the browser's own confirmation is the
 * mitigation. It is armed only while work is in flight; a standing "are you sure" on
 * an idle page trains people to click through.
 */
export function useLeaveWarning(armed: boolean): void {
  useEffect(() => {
    if (!armed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [armed]);
}
