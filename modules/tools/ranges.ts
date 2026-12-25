/**
 * Read a page range the way a person writes one: `1-3, 7, 11-`.
 *
 * Returns page numbers in the order given, so `5-7,1` means exactly that. Out-of-range
 * numbers are clamped away rather than rejected — somebody typing `1-999` on a
 * twelve-page document means "all of it", and refusing to understand that is not
 * precision, it is obstruction.
 */
export function parseRanges(input: string, pages: number): number[] {
  const out: number[] = [];
  for (const part of input.split(",")) {
    const piece = part.trim();
    if (!piece) continue;

    const match = /^(\d+)?\s*-\s*(\d+)?$/.exec(piece);
    if (match) {
      const from = Math.max(1, Number(match[1] ?? 1));
      const to = Math.min(pages, Number(match[2] ?? pages));
      for (let n = from; n <= to; n++) out.push(n);
      continue;
    }

    const single = Number(piece);
    if (Number.isInteger(single) && single >= 1 && single <= pages) {
      out.push(single);
    }
  }
  return out;
}

/** 1, 2, 3, 7 written as 1-3, 7. */
export function spansOf(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const spans: [number, number][] = [];
  for (const n of sorted) {
    const last = spans[spans.length - 1];
    if (last && last[1] === n - 1) last[1] = n;
    else spans.push([n, n]);
  }
  return spans.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)).join(", ");
}
