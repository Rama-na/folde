"use client";

import { useEffect, useRef, useState } from "react";
import type { AnalysedFile } from "@/modules/tools/offer";
import type { AnalyseRequest } from "@/workers/analyse.worker";
import { WorkerLink } from "./worker-link";

/**
 * What each loaded file is: its kind, its page count, whether it is locked.
 *
 * One file at a time, each read only when its turn comes, and each looked at once.
 * A file that takes the worker down with it is simply reported as unknown, and the
 * rest carry on in a new one.
 */
export function useAnalysis(files: readonly { id: string; name: string; file: Blob }[]): AnalysedFile[] {
  const [facts, setFacts] = useState<ReadonlyMap<string, AnalysedFile>>(new Map());
  const link = useRef<WorkerLink<AnalyseRequest, AnalysedFile> | null>(null);

  useEffect(() => () => link.current?.end(), []);

  const next = files.find((f) => !facts.has(f.id));
  useEffect(() => {
    if (!next) return;
    link.current ??= new WorkerLink(
      () => new Worker(new URL("../workers/analyse.worker.ts", import.meta.url), { type: "module" }),
    );
    const settle = (fact: AnalysedFile): void => {
      setFacts((known) => new Map(known).set(fact.id, fact));
    };
    const unknown = { id: next.id, name: next.name, size: next.file.size, kind: "unknown" as const };
    link.current.start(
      { id: next.id, name: next.name, file: next.file },
      {
        message(fact) {
          link.current?.finish();
          settle(fact);
        },
        crashed: () => settle(unknown),
        quiet(isQuiet) {
          if (!isQuiet) return;
          link.current?.end();
          settle(unknown);
        },
      },
    );
  }, [next]);

  return files.flatMap((f) => facts.get(f.id) ?? []);
}
