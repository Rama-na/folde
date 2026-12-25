/**
 * What a photo says about its owner, and how to take it out without touching the photo.
 *
 * A phone writes the make, the time and often the exact place a picture was taken
 * into the file. None of that is wanted by a form or a colleague. It lives in
 * segments beside the picture data, so it can be cut out and the compressed pixels
 * copied across byte for byte. That is the one exception to handing back untouched
 * files exactly as they came: the pixels are untouched, the file is not.
 *
 * Orientation is the exception to the exception. It sits in the same block as the
 * location, and dropping it turns the photo on its side, so it is written back alone.
 */

export interface JpegInfo {
  /** As stored, before any orientation is applied. */
  width: number;
  height: number;
  /** 1 grey, 3 colour, 4 CMYK. */
  components: number;
  /** EXIF orientation, 1 to 8. 1 when there is none. */
  orientation: number;
}

const SOI = 0xd8, EOI = 0xd9, SOS = 0xda, COM = 0xfe;
const APP0 = 0xe0, APP1 = 0xe1, APP2 = 0xe2, APP14 = 0xee, APP15 = 0xef;

interface Segment {
  marker: number;
  /** Offset of the 0xff. */
  start: number;
  /** Offset just past the segment. For SOS, past the entropy-coded data too. */
  end: number;
  body: Uint8Array;
}

function* segments(b: Uint8Array): Generator<Segment> {
  let at = 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return;
    let marker = b[at + 1];
    while (marker === 0xff && at + 2 < b.length) marker = b[++at + 1];
    if (marker === EOI) return;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const length = (b[at + 2] << 8) | b[at + 3];
    let end = at + 2 + length;
    if (length < 2 || end > b.length) return;
    const body = b.subarray(at + 4, end);
    if (marker === SOS) {
      // Entropy-coded data runs until a marker that is neither stuffing nor a restart.
      while (end + 1 < b.length) {
        if (b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7) && b[end + 1] !== 0xff) break;
        end += 1;
      }
      if (end + 1 >= b.length) end = b.length;
    }
    yield { marker, start: at, end, body };
    at = end;
  }
}

const ascii = (b: Uint8Array, at: number, text: string): boolean => {
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
};

export function jpegInfo(bytes: Uint8Array): JpegInfo | null {
  if (bytes[0] !== 0xff || bytes[1] !== SOI) return null;
  let size: Omit<JpegInfo, "orientation"> | null = null;
  let orientation = 1;
  for (const { marker, body } of segments(bytes)) {
    // Every SOF except the ones that define Huffman tables, arithmetic coding or JPG.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      size ??= { height: (body[1] << 8) | body[2], width: (body[3] << 8) | body[4], components: body[5] };
    } else if (marker === APP1 && ascii(body, 0, "Exif\0\0")) {
      orientation = tiffOrientation(body.subarray(6)) ?? orientation;
    } else if (marker === SOS) {
      break;
    }
  }
  return size && { ...size, orientation };
}

/** Whether a photo has to be turned on its side to be seen the right way up. */
export function swapsSides(orientation: number): boolean {
  return orientation >= 5 && orientation <= 8;
}

function tiffOrientation(tiff: Uint8Array): number | null {
  const little = ascii(tiff, 0, "II");
  if (!little && !ascii(tiff, 0, "MM")) return null;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  try {
    const ifd = view.getUint32(4, little);
    const count = view.getUint16(ifd, little);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (view.getUint16(entry, little) !== 0x0112) continue;
      const value = view.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : null;
    }
  } catch {
    // A truncated block says nothing we can use.
  }
  return null;
}

/** A TIFF block whose only entry is the orientation. */
function orientationTiff(orientation: number): Uint8Array {
  const out = new Uint8Array(26);
  out.set([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation]);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * Drop everything that describes the person, keep everything that draws the picture.
 *
 * Kept: JFIF, colour profiles, Adobe's colour-transform marker. Dropped: EXIF, XMP,
 * IPTC, comments, thumbnails, and anything after the end of the picture, which is
 * where phones append a second full-size image or a short video.
 */
export function stripJpeg(
  bytes: Uint8Array,
  keep: { orientation?: boolean; profile?: boolean } = {},
): Uint8Array {
  const info = jpegInfo(bytes);
  if (!info) return bytes;

  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  const jfif: Uint8Array[] = [];
  let sawScan = false;
  for (const s of segments(bytes)) {
    const raw = bytes.subarray(s.start, s.end);
    if (s.marker === SOS) sawScan = true;
    if (s.marker === APP0 && ascii(s.body, 0, "JFIF\0")) {
      jfif.push(raw);
      continue;
    }
    const app = s.marker >= APP0 && s.marker <= APP15;
    const profile = keep.profile !== false && s.marker === APP2 && ascii(s.body, 0, "ICC_PROFILE\0");
    if (s.marker === COM || (app && !profile && s.marker !== APP14)) continue;
    kept.push(raw);
  }
  if (!sawScan) return bytes;

  const orientation =
    keep.orientation !== false && info.orientation !== 1
      ? [concat([new Uint8Array([0xff, APP1, 0, 34]), new TextEncoder().encode("Exif\0\0"), orientationTiff(info.orientation)])]
      : [];
  const out = concat([kept[0], ...jfif, ...orientation, ...kept.slice(1), new Uint8Array([0xff, EOI])]);

  // Never return something that no longer reads as the same picture.
  const check = jpegInfo(out);
  return check && check.width === info.width && check.height === info.height ? out : bytes;
}

const PNG_PRIVATE = new Set(["tEXt", "zTXt", "iTXt", "tIME", "eXIf"]);

export function stripPng(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + view.getUint32(at);
    if (end > bytes.length) return bytes;
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (!PNG_PRIVATE.has(type)) kept.push(bytes.subarray(at, end));
    at = end;
    if (type === "IEND") return kept.length > 2 ? concat(kept) : bytes;
  }
  return bytes;
}

export function pngInfo(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || !ascii(bytes, 1, "PNG")) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * HEIC keeps its metadata in the middle of a container whose offsets are absolute,
 * so nothing can be cut out. It is overwritten in place instead, at the same length.
 */
export function scrubHeic(bytes: Uint8Array): Uint8Array {
  const out = bytes.slice();
  const text = "Exif\0\0";
  for (let i = 0; i + 14 < out.length; i++) {
    if (out[i] !== 0x45 || !ascii(out, i, text)) continue;
    const tiff = i + 6;
    const little = ascii(out, tiff, "II*\0");
    if (!little && !ascii(out, tiff, "MM\0*")) continue;
    const length = tiffLength(out.subarray(tiff), little);
    const orientation = tiffOrientation(out.subarray(tiff)) ?? 1;
    out.fill(0, tiff, tiff + length);
    out.set(orientationTiff(orientation), tiff);
    i = tiff + length;
  }
  const open = "<x:xmpmeta", close = "</x:xmpmeta>";
  for (let i = 0; i + open.length < out.length; i++) {
    if (out[i] !== 0x3c || !ascii(out, i, open)) continue;
    let end = i;
    while (end + close.length <= out.length && !ascii(out, end, close)) end += 1;
    if (end + close.length > out.length) break;
    out.fill(0x20, i, end + close.length);
    i = end;
  }
  return out;
}

/** How far a TIFF block reaches, by following every directory and value in it. */
function tiffLength(tiff: Uint8Array, little: boolean): number {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const sizes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  const seen = new Set<number>();
  let furthest = 26;
  const walk = (ifd: number): void => {
    if (ifd <= 0 || ifd + 2 > tiff.length || seen.has(ifd)) return;
    seen.add(ifd);
    const count = view.getUint16(ifd, little);
    const end = ifd + 2 + count * 12;
    if (end + 4 > tiff.length) return;
    furthest = Math.max(furthest, end + 4);
    let thumbAt = 0, thumbLength = 0;
    for (let i = 0; i < count; i++) {
      const at = ifd + 2 + i * 12;
      const tag = view.getUint16(at, little);
      const bytes = (sizes[view.getUint16(at + 2, little)] ?? 1) * view.getUint32(at + 4, little);
      const value = view.getUint32(at + 8, little);
      if (bytes > 4 && value + bytes <= tiff.length) furthest = Math.max(furthest, value + bytes);
      if (tag === 0x8769 || tag === 0x8825 || tag === 0xa005) walk(value);
      if (tag === 0x0201) thumbAt = value;
      if (tag === 0x0202) thumbLength = value;
    }
    if (thumbAt && thumbAt + thumbLength <= tiff.length) furthest = Math.max(furthest, thumbAt + thumbLength);
    walk(view.getUint32(end, little));
  };
  walk(view.getUint32(4, little));
  return furthest;
}

/** Metadata out, pixels untouched, whichever kind of photo it is. */
export function stripPhoto(bytes: Uint8Array, kind: string): Uint8Array {
  try {
    if (kind === "jpeg") return stripJpeg(bytes);
    if (kind === "png") return stripPng(bytes);
    if (kind === "heic") return scrubHeic(bytes);
  } catch {
    // A file too odd to parse is handed back as it came rather than damaged.
  }
  return bytes;
}
