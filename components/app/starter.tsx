"use client";

import { createContext, useContext } from "react";
import type { Tool } from "@/lib/tools";

/** Opening the phone's own file picker, and what happens to what comes back. */
export interface Starter {
  /** Pick files, then go to fitting them under the limit. */
  pickToFit(): void;
  photograph(): void;
  /** Pick files for one tool, then go to it. With files already chosen, go straight there. */
  open(tool: Tool["id"], ids?: readonly string[]): void;
  /** Just the picker. */
  pick(options: { accept: string; many: boolean; camera?: boolean }, then: (ids: string[]) => void): void;
}

export const StarterContext = createContext<Starter | null>(null);

export function useStarter(): Starter {
  const starter = useContext(StarterContext);
  if (!starter) throw new Error("useStarter needs the App above it");
  return starter;
}
