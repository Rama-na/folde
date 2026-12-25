"use client";

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

/**
 * Which screen is showing.
 *
 * Kept in the address after the `#`, so the back button and the back swipe on a phone
 * step through screens instead of leaving. It says where somebody is and never what
 * they have loaded.
 */
export type Route =
  | { screen: "home" }
  | { screen: "tools" }
  | { screen: "files" }
  | { screen: "fit" }
  | { screen: "send" }
  | { screen: "account" }
  | { screen: "join"; id: string }
  | { screen: "apply"; id: string }
  | { screen: "tool"; id: string };

const listeners = new Set<() => void>();
let depth = 0;

const path = (): string => (typeof location === "undefined" ? "" : location.hash.replace(/^#\/?/, ""));

export function parseRoute(text: string): Route {
  const [screen, id] = text.split("/");
  if (screen === "tools" || screen === "files" || screen === "fit" || screen === "send" || screen === "account") return { screen };
  if ((screen === "apply" || screen === "tool" || screen === "join") && id) return { screen, id };
  return { screen: "home" };
}

function changed(animate: boolean): void {
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (animate && !still && "startViewTransition" in document && document.visibilityState === "visible") {
    document.startViewTransition(() => {
      flushSync(tell);
      scrollTo(0, 0);
    });
    return;
  }
  tell();
  scrollTo(0, 0);
}

export function go(to: string, options: { replace?: boolean } = {}): void {
  if (path() === to) return;
  const url = to ? `#/${to}` : location.pathname + location.search;
  if (options.replace) history.replaceState(null, "", url);
  else {
    history.pushState(null, "", url);
    depth += 1;
  }
  changed(true);
}

/** One step back inside the app, or home if this is where they came in. */
export function back(): void {
  if (depth > 0) history.back();
  else go("", { replace: true });
}

export function useRoute(): Route {
  const text = useSyncExternalStore(subscribe, path, () => "");
  return parseRoute(text);
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) addEventListener("hashchange", onPop);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) removeEventListener("hashchange", onPop);
  };
}

function onPop(): void {
  depth = Math.max(0, depth - 1);
  // The phone draws its own back animation. A second one on top looks like a stutter.
  changed(false);
}
