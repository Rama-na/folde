"use client";

import { useCallback, useSyncExternalStore } from "react";
import { MAIL_PRESETS, UPLOAD_PRESETS, type PresetMode } from "./presets";

/**
 * The limit somebody is working to.
 *
 * Remembered on the device, because the same person usually fills in the same form
 * twice. It is a mode and a number and nothing else.
 */
export interface Goal {
  mode: PresetMode;
  /** One limit per mode, so looking at the other tab loses nothing. */
  upload: number;
  mail: number;
}

const KEY = "readypdf.limit";
const START: Goal = { mode: "upload", upload: UPLOAD_PRESETS[4].bytes, mail: MAIL_PRESETS[0].bytes };

let current: Goal | null = null;
const listeners = new Set<() => void>();

function read(): Goal {
  if (current) return current;
  current = START;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Goal> | null;
    const sane = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 1_000 && n <= 1e9;
    if (saved && (saved.mode === "upload" || saved.mode === "mail") && sane(saved.upload) && sane(saved.mail)) {
      current = { mode: saved.mode, upload: saved.upload, mail: saved.mail };
    }
  } catch {
    // Storage switched off, or something else wrote there. The defaults are fine.
  }
  return current;
}

export function useGoal(): [Goal, (change: Partial<Goal>) => void] {
  const goal = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => START,
  );
  const change = useCallback((next: Partial<Goal>) => {
    current = { ...read(), ...next };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // Not being able to remember it is not worth interrupting anybody for.
    }
    for (const listener of listeners) listener();
  }, []);
  return [goal, change];
}
