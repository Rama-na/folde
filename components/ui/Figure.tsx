import { formatBytes } from "@/lib/bytes";

/** A size, set as large as there is room for. The largest thing on any screen that has one. */
export function Figure({ bytes, className = "" }: { bytes: number; className?: string }) {
  const [figure, unit] = formatBytes(bytes).split(" ");
  return (
    <span className={`figure figure-fit block ${className}`} style={{ "--n": figure.length } as React.CSSProperties}>
      {figure}
      <span className="figure-unit">{unit}</span>
    </span>
  );
}
