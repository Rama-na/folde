"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ToolOp,
  ToolOutput,
  ToolRequest,
  ToolResponse,
} from "@/workers/tools-protocol";
import { useLeaveWarning } from "./use-leave-warning";
import { WorkerLink } from "./worker-link";

/**
 * Drives the tools worker from React.
 *
 * Every state a tool run can be in is represented here, because a tool that only
 * models success is a tool that shows a spinner forever the first time something
 * goes wrong. Idle, running with real progress, finished with measured outputs, or
 * failed with a sentence — and the sentence is always present on failure.
 */

export interface ToolProgress {
  done: number;
  total: number;
  current: string;
}

export interface ToolJobState {
  running: boolean;
  progress: ToolProgress | null;
  outputs: ToolOutput[];
  /** Files the operation could not use, named rather than dropped. */
  skipped: { name: string; reason: string }[];
  error: string | null;
  /** Nothing has been heard from the worker for a while. */
  quiet: boolean;
  /** Thumbnails arrive one at a time, keyed by page number. */
  thumbnails: Map<number, string>;
  thumbnailsOf: number;
}

const IDLE: ToolJobState = {
  running: false,
  progress: null,
  outputs: [],
  skipped: [],
  error: null,
  quiet: false,
  thumbnails: new Map(),
  thumbnailsOf: 0,
};

export function useToolJob() {
  const [state, setState] = useState<ToolJobState>(IDLE);
  const link = useRef<WorkerLink<ToolRequest, ToolResponse> | null>(null);
  // Object URLs outlive React state, so they are tracked separately and revoked on
  // the way out. A hundred un-revoked page thumbnails is a hundred leaked bitmaps.
  const urlsRef = useRef<string[]>([]);

  const releaseUrls = useCallback(() => {
    for (const url of urlsRef.current) URL.revokeObjectURL(url);
    urlsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      link.current?.end();
      releaseUrls();
    };
  }, [releaseUrls]);

  useLeaveWarning(state.running);

  const run = useCallback(
    (op: ToolOp) => {
      link.current ??= new WorkerLink(
        () => new Worker(new URL("../workers/tools.worker.ts", import.meta.url), { type: "module" }),
      );
      releaseUrls();
      setState({ ...IDLE, running: true, thumbnails: new Map() });

      link.current.start(op, {
        message(message) {
          switch (message.type) {
            case "progress":
              setState((s) => ({ ...s, progress: { ...message } }));
              break;
            case "output":
              setState((s) => ({ ...s, outputs: [...s.outputs, message.output] }));
              break;
            case "thumbnail": {
              const url = URL.createObjectURL(new Blob([message.bytes], { type: "image/jpeg" }));
              urlsRef.current.push(url);
              setState((s) => ({
                ...s,
                thumbnails: new Map(s.thumbnails).set(message.page, url),
                thumbnailsOf: message.of,
              }));
              break;
            }
            case "done":
              link.current?.finish();
              setState((s) => ({ ...s, running: false, quiet: false, skipped: message.skipped ?? [] }));
              break;
            case "error":
              link.current?.finish();
              setState((s) => ({ ...s, running: false, quiet: false, error: message.message }));
              break;
          }
        },
        crashed() {
          // Half a set of outputs reads as a whole one, so none are offered.
          setState((s) => ({ ...s, running: false, quiet: false, outputs: [], error: CRASHED }));
        },
        quiet: (quiet) => setState((s) => ({ ...s, quiet })),
      });
    },
    [releaseUrls],
  );

  const reset = useCallback(() => {
    link.current?.end();
    releaseUrls();
    setState({ ...IDLE, thumbnails: new Map() });
  }, [releaseUrls]);

  return { ...state, run, cancel: reset, reset };
}

const CRASHED =
  "This stopped partway, most likely because the device ran out of memory. Your files are untouched. " +
  "Try again, or try with fewer files at once.";
