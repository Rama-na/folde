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
  /** Every output is in. */
  done: boolean;
}

const IDLE: ToolJobState = {
  running: false,
  progress: null,
  outputs: [],
  skipped: [],
  error: null,
  quiet: false,
  done: false,
};

export function useToolJob() {
  const [state, setState] = useState<ToolJobState>(IDLE);
  const link = useRef<WorkerLink<ToolRequest, ToolResponse> | null>(null);

  useEffect(() => () => link.current?.end(), []);
  useLeaveWarning(state.running);

  const run = useCallback(
    (op: ToolOp) => {
      link.current ??= new WorkerLink(
        () => new Worker(new URL("../workers/tools.worker.ts", import.meta.url), { type: "module" }),
      );
      setState({ ...IDLE, running: true });

      link.current.start(op, {
        message(message) {
          switch (message.type) {
            case "progress":
              setState((s) => ({ ...s, progress: { ...message } }));
              break;
            case "output":
              setState((s) => ({ ...s, outputs: [...s.outputs, message.output] }));
              break;
            case "done":
              link.current?.finish();
              setState((s) => ({
                ...s,
                running: false,
                done: true,
                quiet: false,
                skipped: message.skipped ?? [],
              }));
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
    [],
  );

  const reset = useCallback(() => {
    link.current?.end();
    setState(IDLE);
  }, []);

  return { ...state, run, cancel: reset, reset };
}

const CRASHED =
  "This stopped partway, most likely because the device ran out of memory. Your files are untouched. " +
  "Try again, or try with fewer files at once.";
