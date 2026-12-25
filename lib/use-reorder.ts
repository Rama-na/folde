import { useEffect, useLayoutEffect, useRef, useState } from "react";

const HOLD_MS = 280;
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Putting things in order by moving them.
 *
 * With a mouse, drag. With a finger, hold first, so an ordinary swipe still scrolls the
 * page. The others move aside as it passes, and the screen scrolls at its edges. Every
 * place this is used also has buttons that do the same thing, for a keyboard or a hand
 * that cannot hold still.
 *
 * Each item needs `data-item` with its own key.
 */
export function useReorder<E extends HTMLElement>(keys: readonly string[], onMove: (key: string, to: number) => void) {
  const container = useRef<E>(null);
  const [held, setHeld] = useState<string | null>(null);
  const now = useRef({ keys, onMove });
  useEffect(() => {
    now.current = { keys, onMove };
  });

  // Slide everything from where it was to where it is.
  const places = useRef(new Map<string, DOMRect>());
  const order = keys.join("\n");
  useBeforePaint(() => {
    const el = container.current;
    if (!el) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, DOMRect>();
    for (const item of el.querySelectorAll<HTMLElement>("[data-item]")) {
      const key = item.dataset.item ?? "";
      const to = new DOMRect(item.offsetLeft, item.offsetTop, item.offsetWidth, item.offsetHeight);
      const from = places.current.get(key);
      next.set(key, to);
      if (still || !from || (from.x === to.x && from.y === to.y)) continue;
      item.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: "none" }], {
        duration: 180,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      });
    }
    places.current = next;
  }, [order]);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let key: string | null = null;
    let start = { x: 0, y: 0 };
    let at = { x: 0, y: 0 };
    let active = false;
    let frame = 0;

    const settle = (): void => {
      const over = document
        .elementsFromPoint(at.x, at.y)
        .map((node) => node.closest<HTMLElement>("[data-item]"))
        .find((item) => item && el.contains(item));
      const target = over?.dataset.item;
      if (!key || !target || target === key) return;
      const { keys: list, onMove: move } = now.current;
      move(key, list.indexOf(target));
    };
    const tick = (): void => {
      const edge = 90;
      const by = at.y < edge + 40 ? -9 : at.y > innerHeight - edge - 70 ? 9 : 0;
      if (by) {
        scrollBy(0, by);
        settle();
      }
      frame = requestAnimationFrame(tick);
    };
    const begin = (): void => {
      active = true;
      setHeld(key);
      navigator.vibrate?.(12);
      frame = requestAnimationFrame(tick);
    };
    const end = (): void => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (active) {
        // The click that follows letting go is the end of the move, not a press.
        const swallow = (event: Event): void => {
          event.stopPropagation();
          event.preventDefault();
        };
        el.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => el.removeEventListener("click", swallow, { capture: true }), 60);
      }
      active = false;
      key = null;
      setHeld(null);
    };

    const down = (event: PointerEvent): void => {
      const target = event.target as HTMLElement;
      const item = target.closest<HTMLElement>("[data-item]");
      if (!item || event.button !== 0 || target.closest("[data-still]")) return;
      key = item.dataset.item ?? null;
      start = at = { x: event.clientX, y: event.clientY };
      clearTimeout(timer);
      if (event.pointerType !== "mouse") timer = setTimeout(begin, HOLD_MS);
    };
    const moveTo = (event: PointerEvent): void => {
      if (!key) return;
      at = { x: event.clientX, y: event.clientY };
      const far = Math.hypot(at.x - start.x, at.y - start.y);
      if (!active) {
        if (event.pointerType === "mouse" && far > 6) begin();
        else if (event.pointerType !== "mouse" && far > 10) end();
        return;
      }
      settle();
    };
    // Only this can stop a phone from scrolling once an item has been picked up.
    const touch = (event: TouchEvent): void => {
      if (active) event.preventDefault();
    };
    const menu = (event: Event): void => {
      if (key) event.preventDefault();
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("touchmove", touch, { passive: false });
    el.addEventListener("contextmenu", menu);
    addEventListener("pointermove", moveTo);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    return () => {
      end();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("touchmove", touch);
      el.removeEventListener("contextmenu", menu);
      removeEventListener("pointermove", moveTo);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
    };
  }, []);

  return { container, held };
}

/** The list with one thing moved to a new place. */
export function movedTo<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
  return next;
}
