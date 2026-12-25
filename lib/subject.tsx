"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { Tool } from "./tools";

/** The tool somebody is using and the files it was opened with. */
interface Subject {
  tool: Tool["id"];
  ids: readonly string[];
  /** Goes up each time a tool is opened, so opening the same one again starts it fresh. */
  turn: number;
}

interface SubjectState {
  subject: Subject;
  begin(tool: Tool["id"], ids: readonly string[]): void;
  change(tool: Tool["id"], ids: readonly string[]): void;
}

const Context = createContext<SubjectState | null>(null);

export function useSubject(): SubjectState {
  const state = useContext(Context);
  if (!state) throw new Error("useSubject needs a SubjectProvider above it");
  return state;
}

export function SubjectProvider({ children }: { children: React.ReactNode }) {
  const [subject, setSubject] = useState<Subject>({ tool: "merge", ids: [], turn: 0 });
  const begin = useCallback<SubjectState["begin"]>((tool, ids) => setSubject((now) => ({ tool, ids, turn: now.turn + 1 })), []);
  const change = useCallback<SubjectState["change"]>((tool, ids) => setSubject((now) => ({ tool, ids, turn: now.turn })), []);
  const state = useMemo(() => ({ subject, begin, change }), [subject, begin, change]);
  return <Context.Provider value={state}>{children}</Context.Provider>;
}
