"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FileOutcome, WorkerRequest, WorkerResponse } from "@/workers/protocol";
import { useLeaveWarning } from "./use-leave-warning";
import { WorkerLink } from "./worker-link";

/**
 * Drives the document worker from React.
 *
 * A job ends in one of four ways and they are not interchangeable. It used to be
 * worked out from "not running, and there are some outcomes", which made a cancelled
 * run of 42 files look like a finished run of 20.
 */
export type ShrinkPhase =
  | "idle"
  | "running"
  /** Every file has an outcome. The only phase that may be called done. */
  | "done"
  /** The person stopped it. Nothing is kept, and the files are still loaded. */
  | "cancelled"
  /** The worker died. What finished is kept, and the rest can be tried again. */
  | "interrupted";

export interface ShrinkJobFile {
  id: string;
  name: string;
  file: Blob;
}

export interface ShrinkJob {
  files: readonly ShrinkJobFile[];
  targets: ReadonlyMap<string, number | null>;
  /** Largest a single attachment may be, for a mail job. Null for a portal. */
  splitBelow: number | null;
  jpegOnly: boolean;
}

export interface ShrinkJobState {
  phase: ShrinkPhase;
  progress: { done: number; total: number; current: string } | null;
  outcomes: FileOutcome[];
  /** Names of the files with no outcome, when the job was interrupted. */
  unfinished: string[];
  /** Nothing has been heard from the worker for a while. */
  quiet: boolean;
}

const IDLE: ShrinkJobState = {
  phase: "idle",
  progress: null,
  outcomes: [],
  unfinished: [],
  quiet: false,
};

/** Pieces of a divided document carry the id of the file they came from. */
const sourceId = (outcome: FileOutcome): string => outcome.id.split("~")[0];

export function useShrinkJob() {
  const [state, setState] = useState<ShrinkJobState>(IDLE);
  const link = useRef<WorkerLink<WorkerRequest, WorkerResponse> | null>(null);
  const job = useRef<ShrinkJob | null>(null);
  const kept = useRef<FileOutcome[]>([]);

  useEffect(() => () => link.current?.end(), []);
  useLeaveWarning(state.phase === "running");

  const launch = useCallback((files: readonly ShrinkJobFile[]) => {
    const current = job.current;
    if (!current) return;
    link.current ??= new WorkerLink(
      () => new Worker(new URL("../workers/document.worker.ts", import.meta.url), { type: "module" }),
    );
    const already = current.files.length - files.length;
    const total = current.files.length;
    setState({
      ...IDLE,
      phase: "running",
      outcomes: kept.current,
      progress: { done: already, total, current: "" },
    });

    // A document divided into pieces arrives as several outcomes. If the worker dies
    // between them, the pieces that did arrive are not the document.
    let latest: string | null = null;

    link.current.start(
      {
        type: "shrink",
        files: files.map((f) => ({ id: f.id, name: f.name, file: f.file })),
        targets: files.map((f) => [f.id, current.targets.get(f.id) ?? null]),
        splitBelow: current.splitBelow,
        jpegOnly: current.jpegOnly,
      },
      {
        message(message) {
          switch (message.type) {
            case "progress":
              latest = null;
              setState((s) => ({
                ...s,
                progress: { done: already + message.done, total, current: message.current },
              }));
              break;
            case "file":
              latest = message.outcome.split ? sourceId(message.outcome) : null;
              kept.current = [...kept.current, message.outcome];
              setState((s) => ({ ...s, outcomes: kept.current }));
              break;
            case "done":
              link.current?.finish();
              setState((s) => ({ ...s, phase: "done", quiet: false }));
              break;
          }
        },
        crashed() {
          if (latest) kept.current = kept.current.filter((o) => sourceId(o) !== latest);
          const have = new Set(kept.current.map(sourceId));
          setState((s) => ({
            ...s,
            phase: "interrupted",
            quiet: false,
            outcomes: kept.current,
            unfinished: current.files.filter((f) => !have.has(f.id)).map((f) => f.name),
          }));
        },
        quiet: (quiet) => setState((s) => ({ ...s, quiet })),
      },
    );
  }, []);

  const run = useCallback(
    (next: ShrinkJob) => {
      job.current = next;
      kept.current = [];
      launch(next.files);
    },
    [launch],
  );

  /** Carry on from where it stopped, in a fresh worker. */
  const retryRest = useCallback(() => {
    const have = new Set(kept.current.map(sourceId));
    link.current?.end();
    launch(job.current?.files.filter((f) => !have.has(f.id)) ?? []);
  }, [launch]);

  const cancel = useCallback(() => {
    link.current?.end();
    kept.current = [];
    setState({ ...IDLE, phase: "cancelled" });
  }, []);

  const reset = useCallback(() => {
    link.current?.end();
    job.current = null;
    kept.current = [];
    setState(IDLE);
  }, []);

  return { ...state, running: state.phase === "running", run, retryRest, cancel, reset };
}
