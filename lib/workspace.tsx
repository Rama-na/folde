"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { freeName, renamed } from "@/modules/deliver";
import type { AnalysedFile } from "@/modules/tools/offer";
import { useAnalysis } from "./use-analysis";

/**
 * Every document in this visit: the ones somebody brought, and the ones made here.
 *
 * Held in memory and nowhere else. Close the tab and they are gone, which on a shared
 * phone is the point. Because a finished file is a document like any other, anything
 * made by one tool can go straight into the next.
 */
export interface Doc {
  id: string;
  name: string;
  size: number;
  file: Blob;
  /** How it was made here, or null for a file somebody brought. */
  made: string | null;
}

export interface Notice {
  id: number;
  text: string;
  undo?: () => void;
}

interface Workspace {
  docs: readonly Doc[];
  facts: ReadonlyMap<string, AnalysedFile>;
  get(id: string): Doc | undefined;
  /** Files somebody chose, dropped, pasted or shared. Returns their ids, in order. */
  add(files: readonly File[]): string[];
  /** Something made here. Its name is made distinct from everything already present. */
  keep(outputs: readonly { name: string; file: Blob }[], made: string): string[];
  remove(ids: readonly string[]): void;
  rename(id: string, typed: string): void;
  notice: Notice | null;
  say(text: string, undo?: () => void): void;
  hush(): void;
}

const Context = createContext<Workspace | null>(null);

export function useWorkspace(): Workspace {
  const workspace = useContext(Context);
  if (!workspace) throw new Error("useWorkspace needs a WorkspaceProvider above it");
  return workspace;
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [docs, setDocs] = useState<readonly Doc[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const latest = useRef(docs);
  const count = useRef(0);
  const analysed = useAnalysis(docs);

  const put = useCallback((next: readonly Doc[]) => {
    latest.current = next;
    setDocs(next);
  }, []);

  const append = useCallback(
    (files: readonly { name: string; file: Blob }[], made: string | null): string[] => {
      // A finished file keeps the name of the one it came from. Only its own kind can clash.
      const same = latest.current.filter((doc) => (doc.made === null) === (made === null));
      const taken = new Set(same.map((doc) => doc.name.toLowerCase()));
      const fresh = files.map(({ name, file }): Doc => {
        const free = freeName(name, taken);
        taken.add(free.toLowerCase());
        return { id: crypto.randomUUID(), name: free, size: file.size, file, made };
      });
      put([...latest.current, ...fresh]);
      return fresh.map((doc) => doc.id);
    },
    [put],
  );

  const add = useCallback(
    (files: readonly File[]) => append(files.map((file) => ({ name: file.name || "Pasted image.png", file })), null),
    [append],
  );
  const keep = useCallback(
    (outputs: readonly { name: string; file: Blob }[], made: string) => append(outputs, made),
    [append],
  );

  const say = useCallback((text: string, undo?: () => void) => {
    count.current += 1;
    setNotice({ id: count.current, text, undo });
  }, []);
  const hush = useCallback(() => setNotice(null), []);

  const remove = useCallback(
    (ids: readonly string[]) => {
      const before = latest.current;
      const gone = before.filter((doc) => ids.includes(doc.id));
      if (gone.length === 0) return;
      put(before.filter((doc) => !ids.includes(doc.id)));
      say(gone.length === 1 ? `Removed ${gone[0].name}` : `Removed ${gone.length} files`, () => {
        // Back where they were, with anything added since still at the end.
        const since = latest.current.filter((doc) => !before.includes(doc));
        put([...before.filter((doc) => gone.includes(doc) || latest.current.includes(doc)), ...since]);
      });
    },
    [put, say],
  );

  const rename = useCallback(
    (id: string, typed: string) => {
      const made = latest.current.find((doc) => doc.id === id)?.made ?? null;
      const taken = new Set(
        latest.current
          .filter((doc) => doc.id !== id && (doc.made === null) === (made === null))
          .map((doc) => doc.name.toLowerCase()),
      );
      put(
        latest.current.map((doc) =>
          doc.id === id ? { ...doc, name: freeName(renamed(doc.name, typed), taken) } : doc,
        ),
      );
    },
    [put],
  );

  const value = useMemo<Workspace>(
    () => ({
      docs,
      facts: new Map(analysed.map((fact) => [fact.id, fact])),
      get: (id) => docs.find((doc) => doc.id === id),
      add,
      keep,
      remove,
      rename,
      notice,
      say,
      hush,
    }),
    [docs, analysed, add, keep, remove, rename, notice, say, hush],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
