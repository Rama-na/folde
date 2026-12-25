/**
 * Making a file bigger without changing what it shows.
 *
 * Some forms refuse a file for being too small. Raising the quality is tried first.
 * What is left is made up with blank filler in a place both formats set aside for
 * comments, so the picture and the pages are exactly what they were.
 */

const COMMENT_MAX = 65_533;

/** Add JPEG comment segments until the file is `size` bytes long. */
export function padJpeg(bytes: Uint8Array, size: number): Uint8Array {
  let missing = size - bytes.length;
  if (missing <= 0) return bytes;
  const parts: Uint8Array[] = [];
  while (missing > 0) {
    // A segment cannot be shorter than its own four-byte header, and the last one must
    // not leave a remainder that small behind.
    let length = Math.max(4, Math.min(missing, COMMENT_MAX + 2));
    if (missing - length > 0 && missing - length < 4) length -= 4;
    const segment = new Uint8Array(length).fill(0x20);
    segment[0] = 0xff;
    segment[1] = 0xfe;
    segment[2] = (length - 2) >> 8;
    segment[3] = (length - 2) & 0xff;
    parts.push(segment);
    missing -= length;
  }
  const at = afterHeader(bytes);
  return concat([bytes.subarray(0, at), ...parts, bytes.subarray(at)]);
}

/** Past the start marker and the JFIF block, which readers expect to come first. */
function afterHeader(b: Uint8Array): number {
  if (b[2] === 0xff && b[3] === 0xe0) return 4 + ((b[4] << 8) | b[5]);
  return 2;
}

/**
 * Add blank comment lines to the end of a PDF until it is at least `size` bytes long.
 *
 * A reader starts from the last `startxref`, so repeating it after the filler leaves
 * every byte of the original where it was and every reference still pointing at it.
 */
export function padPdf(bytes: Uint8Array, size: number): Uint8Array | null {
  if (bytes.length >= size) return bytes;
  const tail = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 2_048)));
  const at = [...tail.matchAll(/startxref\s+(\d+)\s+%%EOF/g)].pop();
  if (!at) return null;
  const end = new TextEncoder().encode(`startxref\n${at[1]}\n%%EOF\n`);
  const filler = new Uint8Array(Math.max(4, size - bytes.length - end.length)).fill(0x20);
  // Short lines: a few readers dislike very long ones.
  for (let i = 0; i < filler.length; i += 200) {
    filler[i] = 0x0a;
    if (i + 1 < filler.length) filler[i + 1] = 0x25;
  }
  filler[filler.length - 1] = 0x0a;
  return concat([bytes, filler, end]);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
