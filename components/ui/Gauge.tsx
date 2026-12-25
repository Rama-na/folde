import { formatBytes } from "@/lib/bytes";

/**
 * A finished file, held against its limit.
 *
 * The tape is as long as the limit and the bar is as long as the file, to scale. It
 * starts where the original was and reels in to where the file is now.
 */
export function Gauge({
  size,
  limit,
  original,
  ok,
  compact = false,
}: {
  size: number;
  limit: number;
  original: number;
  ok: boolean;
  compact?: boolean;
}) {
  const share = Math.min(1.06, size / limit);
  const began = Math.min(2.4, original / limit);
  return (
    <div
      className="relative"
      role="img"
      aria-label={`${formatBytes(size)} of a ${formatBytes(limit)} limit`}
    >
      <div className={`relative overflow-hidden ${compact ? "h-3" : "h-14"}`}>
        <div className="absolute inset-y-0 left-0 w-[88%]">
          <div className={`absolute inset-0 ${compact ? "bg-tape" : "ruled"}`} />
        </div>
        <div className="absolute inset-y-0 left-0 w-[88%]">
          <div
            className={`absolute bottom-0 left-0 ${compact ? "h-[6px]" : "h-4"} ${ok ? "bg-pass-bar" : "bg-miss-bar"} reel-in origin-left`}
            style={
              {
                width: `${share * 100}%`,
                "--from": Math.max(1, began / share),
              } as React.CSSProperties
            }
          />
        </div>
        <div className={`absolute inset-y-0 left-[88%] bg-ink ${compact ? "w-[3px]" : "w-[5px]"}`} />
      </div>
      {!compact && (
        <div className="small mt-1.5 flex text-soft">
          <span className="w-[88%] text-right">{formatBytes(limit)} limit</span>
        </div>
      )}
    </div>
  );
}

/** How far through a job is, on the same tape. Only ever driven by finished work. */
export function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const share = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      className="relative h-14 overflow-hidden bg-sunk"
    >
      <div
        className="ruled absolute inset-y-0 left-0 w-full origin-left transition-[clip-path] duration-500 ease-out"
        style={{ clipPath: `inset(0 ${(1 - Math.max(share, 0.015)) * 100}% 0 0)` }}
      />
      <div
        className="absolute inset-y-0 w-[4px] bg-ink transition-[left] duration-500 ease-out"
        style={{ left: `calc(${Math.max(share, 0.015) * 100}% - 4px)` }}
      />
    </div>
  );
}
