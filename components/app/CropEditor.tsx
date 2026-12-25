"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowClockwise, Minus, Plus, X } from "@phosphor-icons/react";
import { onPaper, type ItemKind, type Requirement } from "@/lib/presets";
import { drawPreview } from "@/lib/preview";
import { whitenPaper } from "@/modules/prepare/clean";
import { aspectFor, cropFor, maxZoom, moved, turnedShape, viewFor, wholeZoom, type Shape, type View } from "@/modules/prepare/frame";
import type { Edit } from "@/modules/prepare/types";
import { FullScreen } from "@/components/ui/Sheet";

const CENTRE: View = { zoom: 1, x: 0.5, y: 0.5 };
/** Drawn as small as it is allowed to be. */
const OUT: View = { ...CENTRE, zoom: 0 };
const SHAPES = [
  { id: "whole", label: "All of it", aspect: null },
  { id: "portrait", label: "Portrait", aspect: 35 / 45 },
  { id: "square", label: "Square", aspect: 1 },
  { id: "wide", label: "Wide", aspect: 3 },
] as const;

/**
 * Line a photo or a signature up with what the form wants.
 *
 * The frame is already the right shape and stays still. The picture moves under it: drag
 * it, pinch it, or use the slider, the arrow keys, plus and minus. The small picture is
 * drawn at the exact size the form will get, because a face that looks fine filling a
 * phone can be too small at 200 pixels.
 */
export function CropEditor({
  file,
  title,
  rule,
  kind,
  edit,
  onSave,
  onClose,
}: {
  file: Blob;
  title: string;
  rule: Requirement | null;
  kind?: ItemKind;
  edit: Edit | undefined;
  onSave: (edit: Edit) => void;
  onClose: () => void;
}) {
  const fixed = aspectFor(rule?.pixels);
  const inky = onPaper(kind);
  const [picture, setPicture] = useState<{ url: string; bitmap: ImageBitmap; shape: Shape } | null>(null);
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState<NonNullable<Edit["turn"]>>(edit?.turn ?? 0);
  const [clean, setClean] = useState(edit?.clean ?? false);
  const [shape, setShape] = useState<(typeof SHAPES)[number]["id"]>("whole");
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    let url: string | null = null;
    void (async () => {
      // A copy small enough to drag smoothly. The real one is only touched at the end.
      const drawn = await drawPreview(file, `crop-${title}-${file.size}`, 1, 1_400, stop.signal);
      if (stop.signal.aborted) return;
      if (!drawn) return setFailed(true);
      const bitmap = await createImageBitmap(drawn.image);
      const natural = await naturalShape(file, drawn);
      if (stop.signal.aborted) return;
      url = URL.createObjectURL(drawn.image);
      setPicture({ url, bitmap, shape: natural });
    })();
    return () => {
      stop.abort();
      // Not at once: the picture may still be loading from it.
      const old = url;
      if (old) setTimeout(() => URL.revokeObjectURL(old), 2_000);
    };
  }, [file, title]);

  const upright = picture ? turnedShape(picture.shape, turn) : { width: 3, height: 4 };
  const aspect = fixed ?? SHAPES.find(({ id }) => id === shape)?.aspect ?? upright.width / upright.height;
  // Writing starts with all of it in the frame. A photo always fills the frame.
  const least = inky ? wholeZoom(upright, aspect) : 1;
  const wanted = view ?? (edit?.crop && picture && turn === (edit.turn ?? 0) && shape === "whole" && fixed ? viewFor(edit.crop, upright, aspect) : { ...CENTRE, zoom: least });
  const shown = { ...wanted, zoom: Math.max(least, wanted.zoom) };
  const furthest = maxZoom(upright, aspect, rule?.pixels);
  const crop = cropFor(shown, upright, aspect);

  const move = (dx: number, dy: number): void => setView((now) => moved(now ?? shown, dx, dy, upright, aspect));
  const zoomTo = (zoom: number): void =>
    setView((now) => moved({ ...(now ?? shown), zoom: Math.min(furthest, Math.max(least, zoom)) }, 0, 0, upright, aspect));

  return (
    <FullScreen label={`Line up ${title}`} onClose={onClose}>
      <div className="flex h-16 flex-none items-center gap-2 pr-2 pl-5">
        <h2 className="title min-w-0 flex-1 truncate">{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close without saving" onClick={onClose}>
          <X size={20} weight="bold" aria-hidden />
        </button>
      </div>

      {failed ? (
        <p className="m-auto max-w-sm px-6 text-center">This photo could not be opened here. It may be damaged, or in a format this browser does not read.</p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <Frame picture={picture} turn={turn} aspect={aspect} crop={crop} zoom={shown.zoom} furthest={furthest} onMove={move} onZoom={zoomTo} />

          <div className="grid flex-none gap-5 overflow-y-auto px-5 pt-4 pb-[calc(16px+var(--safe))] lg:w-[400px] lg:content-end lg:px-10 lg:pb-10">
            <div className="flex items-center gap-5">
              <ExactSize picture={picture} turn={turn} crop={crop} clean={clean} rule={rule} aspect={aspect} />
              <p className="small text-soft">
                This is what the form gets
                {rule?.pixels?.kind === "exact" && rule.pixels.width <= 240 && rule.pixels.height <= 230 ? ", at its real size" : ""}. Drag the picture to move it.
                {crop.width < 0.995 || crop.height < 0.995 ? " What is outside the frame is cut off." : ""}
              </p>
            </div>

            {fixed === null && (
              <div role="radiogroup" aria-label="Shape" className="choices">
                {SHAPES.filter(({ id }) => !inky || id === "whole" || id === "wide").map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={shape === id}
                    className="choice"
                    onClick={() => {
                      setShape(id);
                      setView(OUT);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1">
              <button type="button" className="icon-btn" aria-label="Zoom out" disabled={shown.zoom <= least + 0.001} onClick={() => zoomTo(shown.zoom / 1.15)}>
                <Minus size={20} weight="bold" aria-hidden />
              </button>
              <input
                type="range"
                aria-label="Zoom"
                className="h-11 min-w-0 flex-1 accent-ink"
                min={0}
                max={100}
                disabled={furthest / least <= 1.01}
                value={furthest > least ? (Math.log(shown.zoom / least) / Math.log(furthest / least)) * 100 : 0}
                onChange={(event) => zoomTo(least * (furthest / least) ** (Number(event.target.value) / 100))}
              />
              <button type="button" className="icon-btn" aria-label="Zoom in" disabled={shown.zoom >= furthest - 0.001} onClick={() => zoomTo(shown.zoom * 1.15)}>
                <Plus size={20} weight="bold" aria-hidden />
              </button>
              <button
                type="button"
                className="btn btn-plain ml-2"
                onClick={() => {
                  setTurn((now) => ((now + 90) % 360) as NonNullable<Edit["turn"]>);
                  setView(OUT);
                }}
              >
                <ArrowClockwise size={19} weight="bold" aria-hidden />
                Turn
              </button>
            </div>

            {inky && (
              <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-4 border-t border-line pt-4">
                <span>
                  <span className="block font-semibold">Make the paper white</span>
                  <span className="small block text-soft">Removes shadows and grey. The ink stays as it is.</span>
                </span>
                <input type="checkbox" className="size-6 flex-none accent-ink" checked={clean} onChange={(event) => setClean(event.target.checked)} />
              </label>
            )}

            <button
              type="button"
              className="btn btn-go btn-big w-full"
              disabled={!picture}
              onClick={() => onSave({ turn, crop, ...(clean ? { clean } : {}) })}
            >
              Use this
            </button>
          </div>
        </div>
      )}
    </FullScreen>
  );
}

function Frame({
  picture,
  turn,
  aspect,
  crop,
  zoom,
  furthest,
  onMove,
  onZoom,
}: {
  picture: { url: string; shape: Shape } | null;
  turn: number;
  aspect: number;
  crop: { x: number; y: number; width: number; height: number };
  zoom: number;
  furthest: number;
  onMove: (dx: number, dy: number) => void;
  onZoom: (zoom: number) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 320, height: 320 });
  const fingers = useRef(new Map<number, { x: number; y: number }>());

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setRoom({ width: el.clientWidth, height: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // As large as the space allows, with enough picture showing round it to aim by.
  const width = Math.max(60, Math.min(room.width - 48, (room.height - 40) * aspect, 620));
  const height = width / aspect;
  const full = { width: width / crop.width, height: height / crop.height };
  const sideways = turn % 180 !== 0;

  return (
    <div
      ref={stage}
      role="application"
      tabIndex={0}
      aria-label="Picture under the frame. Arrow keys move it, plus and minus zoom."
      className="relative min-h-[180px] flex-1 cursor-move touch-none overflow-hidden bg-[#1a1c18] select-none"
      onKeyDown={(event) => {
        const step = event.shiftKey ? 0.1 : 0.02;
        const by = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
        if (by) onMove(by[0], by[1]);
        else if (event.key === "+" || event.key === "=") onZoom(zoom * 1.1);
        else if (event.key === "-") onZoom(zoom / 1.1);
        else return;
        event.preventDefault();
      }}
      onWheel={(event) => onZoom(zoom * Math.exp(-event.deltaY / 500))}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      }}
      onPointerMove={(event) => {
        const was = fingers.current.get(event.pointerId);
        if (!was) return;
        const now = { x: event.clientX, y: event.clientY };
        const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
        fingers.current.set(event.pointerId, now);
        if (other) {
          const from = Math.hypot(was.x - other.x, was.y - other.y);
          const to = Math.hypot(now.x - other.x, now.y - other.y);
          if (from > 0) onZoom(Math.min(furthest, (zoom * to) / from));
        }
        const share = other ? 0.5 : 1;
        onMove(((now.x - was.x) / width) * share, ((now.y - was.y) / height) * share);
      }}
      onPointerUp={(event) => fingers.current.delete(event.pointerId)}
      onPointerCancel={(event) => fingers.current.delete(event.pointerId)}
    >
      <div className="pointer-events-none absolute top-1/2 left-1/2 bg-paper" style={{ width, height, transform: "translate(-50%, -50%)" }}>
        {picture ? (
          <div className="absolute" style={{ width: full.width, height: full.height, left: -crop.x * full.width, top: -crop.y * full.height }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={picture.url}
              alt=""
              draggable={false}
              className="absolute top-1/2 left-1/2 max-w-none"
              style={{
                width: sideways ? full.height : full.width,
                height: sideways ? full.width : full.height,
                transform: `translate(-50%, -50%) rotate(${turn}deg)`,
              }}
            />
          </div>
        ) : (
          <div className="skeleton size-full" />
        )}
        {/* Everything outside the frame, dimmed by one very large shadow. */}
        <div className="absolute inset-0 shadow-[0_0_0_2px_#fff,0_0_0_4000px_rgb(16_18_15/0.66)]" />
        {(["top-0 left-0 border-t-4 border-l-4", "top-0 right-0 border-t-4 border-r-4", "bottom-0 left-0 border-b-4 border-l-4", "right-0 bottom-0 border-r-4 border-b-4"] as const).map((corner) => (
          <span key={corner} className={`absolute size-6 border-tape ${corner}`} />
        ))}
      </div>
    </div>
  );
}

/** The finished picture at its real size, drawn the way the finished file will be. */
function ExactSize({
  picture,
  turn,
  crop,
  clean,
  rule,
  aspect,
}: {
  picture: { bitmap: ImageBitmap } | null;
  turn: number;
  crop: { x: number; y: number; width: number; height: number };
  clean: boolean;
  rule: Requirement | null;
  aspect: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useMemo(() => {
    const pixels = rule?.pixels;
    if (pixels?.kind === "exact") return { width: pixels.width, height: pixels.height };
    const width = pixels?.maxWidth ?? (aspect >= 1 ? 240 : 180);
    return { width, height: Math.max(1, Math.round(width / aspect)) };
  }, [aspect, rule]);

  const { x, y, width, height } = crop;
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d", { willReadFrequently: true });
    if (!el || !ctx || !picture) return;
    const frame = requestAnimationFrame(() => {
      const { bitmap } = picture;
      const turned = turnedShape(bitmap, turn);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.scale(size.width / (width * turned.width), size.height / (height * turned.height));
      ctx.translate(-x * turned.width + turned.width / 2, -y * turned.height + turned.height / 2);
      ctx.rotate((turn * Math.PI) / 180);
      ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
      if (clean) {
        const pixels = ctx.getImageData(0, 0, size.width, size.height);
        whitenPaper(pixels.data, size.width, size.height);
        ctx.putImageData(pixels, 0, 0);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [picture, turn, x, y, width, height, clean, size]);

  // One picture pixel to one screen point, unless that would not fit.
  return (
    <canvas
      ref={canvas}
      width={size.width}
      height={size.height}
      aria-label="The finished picture at its real size"
      role="img"
      className={`paper h-auto w-auto max-w-[min(240px,58vw)] flex-none ${rule?.pixels ? "max-h-[230px]" : "max-h-[104px] lg:max-h-[230px]"}`}
    />
  );
}

/** The photo's own pixels, the way up it is seen, without decoding it at full size. */
async function naturalShape(file: Blob, drawn: Shape): Promise<Shape> {
  const { pixelSize } = await import("@/modules/prepare/check");
  const head = new Uint8Array(await file.slice(0, 1_500_000).arrayBuffer());
  return pixelSize(head) ?? drawn;
}
