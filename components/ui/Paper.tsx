"use client";

import { useEffect, useRef, useState } from "react";
import { FileDoc, FileX, LockSimple } from "@phosphor-icons/react";
import { drawPreview, type Preview } from "@/lib/preview";
import type { Crop } from "@/modules/prepare/types";

/**
 * A page or a photo, drawn as itself.
 *
 * Nothing is drawn until it is near the screen, and nothing is kept once it is gone.
 * While it waits it is a blank sheet of about the right shape, so nothing jumps.
 */
export function Paper({
  file,
  id,
  page = 1,
  width,
  alt,
  turn = 0,
  crop,
  locked = false,
  className = "",
  onDrawn,
}: {
  file: Blob;
  id: string;
  page?: number;
  /** In CSS pixels. Drawn at the screen's own density, up to twice that. */
  width: number;
  alt: string;
  turn?: number;
  /** Shows only this part, after the turn. */
  crop?: Crop;
  locked?: boolean;
  className?: string;
  onDrawn?: (preview: Preview) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [drawn, setDrawn] = useState<{ url: string; width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const report = useRef(onDrawn);
  useEffect(() => {
    report.current = onDrawn;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), {
      rootMargin: "300px",
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!near || locked) return;
    const stop = new AbortController();
    let url: string | null = null;
    const density = Math.min(2, window.devicePixelRatio || 1);
    void drawPreview(file, id, page, width * density, stop.signal).then((result) => {
      if (stop.signal.aborted) return;
      if (!result) return setFailed(true);
      url = URL.createObjectURL(result.image);
      setDrawn({ url, width: result.width, height: result.height });
      report.current?.(result);
    });
    return () => {
      stop.abort();
      // Not at once: the picture may still be loading from it.
      const old = url;
      if (old) setTimeout(() => URL.revokeObjectURL(old), 2_000);
    };
  }, [near, locked, file, id, page, width]);

  const sideways = turn % 180 !== 0;
  if (drawn && crop) {
    const up = sideways ? { width: drawn.height, height: drawn.width } : drawn;
    const percent = (n: number): string => `${n * 100}%`;
    return (
      <div ref={ref} className={`paper relative ${className}`} style={{ width, maxWidth: "100%", aspectRatio: `${crop.width * up.width} / ${crop.height * up.height}` }}>
        <div
          className="absolute"
          style={{ width: percent(1 / crop.width), height: percent(1 / crop.height), left: percent(-crop.x / crop.width), top: percent(-crop.y / crop.height) }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={drawn.url}
            alt={alt}
            draggable={false}
            className="absolute top-1/2 left-1/2 max-w-none"
            style={{
              width: percent(sideways ? up.height / up.width : 1),
              height: percent(sideways ? up.width / up.height : 1),
              transform: `translate(-50%, -50%) rotate(${turn}deg)`,
            }}
          />
        </div>
      </div>
    );
  }
  return (
    <div
      ref={ref}
      className={`paper relative grid place-items-center ${className}`}
      style={{ width, maxWidth: "100%", aspectRatio: drawn ? `${drawn.width} / ${drawn.height}` : "210 / 297" }}
    >
      {drawn ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={drawn.url}
          alt={alt}
          draggable={false}
          className="size-full object-contain transition-transform duration-200"
          style={{
            transform: `rotate(${turn}deg) scale(${sideways ? Math.min(drawn.width / drawn.height, drawn.height / drawn.width) : 1})`,
          }}
        />
      ) : locked || failed ? (
        <span className="grid size-full place-items-center bg-sunk text-soft" role="img" aria-label={alt}>
          {locked ? (
            <LockSimple size={Math.min(28, width / 2.5)} weight="bold" aria-hidden />
          ) : /word/.test(file.type) ? (
            <FileDoc size={Math.min(32, width / 2)} aria-hidden />
          ) : (
            <FileX size={Math.min(32, width / 2)} aria-hidden />
          )}
        </span>
      ) : (
        <span className="skeleton size-full" role="img" aria-label={`${alt}, loading`} />
      )}
    </div>
  );
}
