import { PDFArray, PDFDict, PDFName, PDFNumber, PDFObject, PDFRawStream } from "@cantoo/pdf-lib";
import { unzlibSync } from "fflate";
import { jpegInfo, stripJpeg } from "@/modules/images/metadata";
import type { RawPixels } from "@/modules/shrink/types";

/**
 * Reading a picture out of a PDF, or declining to.
 *
 * Re-encoding a picture is only safe when it is certain what its numbers mean. Get
 * that wrong and somebody's Aadhaar scan comes back as a photographic negative. So
 * this accepts the kinds it can be sure of and leaves every other picture exactly as
 * it was: a slightly larger file beats a wrong one.
 */

export type Picture =
  | { kind: "jpeg"; bytes: Uint8Array }
  | { kind: "pixels"; read: () => RawPixels };

export interface ReadablePicture {
  picture: Picture;
  width: number;
  height: number;
  /** What the re-encoded copy must declare, given that it will be a colour JPEG. */
  colourSpace: PDFObject;
}

/** Above this, inflating it is more memory than a phone should be asked for. */
const MAX_PIXELS = 60_000_000;

const N = (key: string): PDFName => PDFName.of(key);
const RGB = N("DeviceRGB");

export function readPicture(stream: PDFRawStream): ReadablePicture | null {
  const { dict } = stream;
  if (dict.lookup(N("Subtype")) !== N("Image")) return null;
  // A stencil is one bit deep and not meaningfully a photograph.
  if (dict.has(N("ImageMask"))) return null;
  // Remaps the samples, most often to invert a print scan. A re-encode would drop it.
  if (dict.has(N("Decode"))) return null;
  // One exact colour marks the transparent parts, and JPEG does not keep colours exact.
  if (dict.lookup(N("Mask")) instanceof PDFArray) return null;
  // The picture was blended with a backing colour that only makes sense at full size.
  const soft = dict.lookup(N("SMask"));
  if (soft instanceof PDFRawStream && soft.dict.has(N("Matte"))) return null;

  const width = whole(dict.lookup(N("Width")));
  const height = whole(dict.lookup(N("Height")));
  if (!width || !height || width * height > MAX_PIXELS) return null;

  const colour = readColour(dict.lookup(N("ColorSpace")), dict.get(N("ColorSpace")));
  if (!colour) return null;

  const filters = names(dict.lookup(N("Filter")));
  if (!filters) return null;
  const parameters = settings(dict.lookup(N("DecodeParms")), filters.length);
  if (!parameters) return null;

  try {
    switch (filters.join(" ")) {
      case "DCTDecode":
        return jpeg(stream.getContents(), width, height, colour);
      case "FlateDecode DCTDecode":
        if (parameters[0]) return null;
        return jpeg(unzlibSync(stream.getContents()), width, height, colour);
      case "FlateDecode": {
        if (whole(dict.lookup(N("BitsPerComponent"))) !== 8) return null;
        const channels = colour.channels;
        const predictor = readPredictor(parameters[0], channels, width);
        if (predictor === null) return null;
        return {
          width,
          height,
          colourSpace: colour.keep,
          picture: {
            kind: "pixels",
            read: () => ({
              width,
              height,
              channels,
              data: inflate(stream.getContents(), width, height, channels, predictor),
            }),
          },
        };
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
}

function jpeg(bytes: Uint8Array, width: number, height: number, colour: Colour): ReadablePicture | null {
  const info = jpegInfo(bytes);
  // Four channels is print ink, whatever the document says it is.
  if (!info || info.components !== colour.channels) return null;
  return {
    width,
    height,
    colourSpace: colour.keep,
    // A PDF reader ignores the orientation and the colour profile inside the JPEG and
    // goes by the document. A decoder does not, so both are taken out before it looks.
    picture: { kind: "jpeg", bytes: stripJpeg(bytes, { orientation: false, profile: false }) },
  };
}

interface Colour {
  channels: 1 | 3;
  keep: PDFObject;
}

function readColour(value: PDFObject | undefined, reference: PDFObject | undefined): Colour | null {
  if (value === N("DeviceRGB")) return { channels: 3, keep: RGB };
  if (value === N("DeviceGray")) return { channels: 1, keep: RGB };
  if (!(value instanceof PDFArray)) return null;
  const family = value.lookup(0);
  if (family === N("DeviceRGB")) return { channels: 3, keep: RGB };
  if (family === N("DeviceGray") || family === N("CalGray")) return { channels: 1, keep: RGB };
  if (family === N("CalRGB")) return { channels: 3, keep: reference ?? RGB };
  if (family !== N("ICCBased")) return null;
  const profile = value.lookup(1);
  const channels = profile instanceof PDFRawStream ? whole(profile.dict.lookup(N("N"))) : null;
  // The samples pass through unchanged, so the profile that described them still does.
  if (channels === 3) return { channels: 3, keep: reference ?? RGB };
  if (channels === 1) return { channels: 1, keep: RGB };
  return null;
}

function names(value: PDFObject | undefined): string[] | null {
  if (value instanceof PDFName) return [value.decodeText()];
  if (!(value instanceof PDFArray)) return null;
  const list: string[] = [];
  for (let i = 0; i < value.size(); i++) {
    const name = value.lookup(i);
    if (!(name instanceof PDFName)) return null;
    list.push(name.decodeText());
  }
  return list;
}

function settings(value: PDFObject | undefined, count: number): (PDFDict | undefined)[] | null {
  if (value instanceof PDFDict) return count === 1 ? [value] : null;
  const list: (PDFDict | undefined)[] = new Array(count).fill(undefined);
  if (value instanceof PDFArray) {
    for (let i = 0; i < count && i < value.size(); i++) {
      const entry = value.lookup(i);
      if (entry instanceof PDFDict) list[i] = entry;
    }
  }
  return list;
}

type Predictor = "none" | "tiff" | "png";

function readPredictor(dict: PDFDict | undefined, channels: number, width: number): Predictor | null {
  const predictor = whole(dict?.lookup(N("Predictor"))) ?? 1;
  if (predictor === 1) return "none";
  const matches =
    (whole(dict?.lookup(N("Colors"))) ?? 1) === channels &&
    (whole(dict?.lookup(N("Columns"))) ?? 1) === width &&
    (whole(dict?.lookup(N("BitsPerComponent"))) ?? 8) === 8;
  if (!matches) return null;
  if (predictor === 2) return "tiff";
  return predictor >= 10 && predictor <= 15 ? "png" : null;
}

function inflate(
  zipped: Uint8Array,
  width: number,
  height: number,
  channels: number,
  predictor: Predictor,
): Uint8Array {
  const row = width * channels;
  const raw = unzlibSync(zipped);
  const needed = (predictor === "png" ? row + 1 : row) * height;
  if (raw.length < needed) throw new Error("The picture is shorter than it claims to be");
  if (predictor === "none") return raw.subarray(0, needed);

  if (predictor === "tiff") {
    for (let y = 0; y < height; y++) {
      for (let x = channels; x < row; x++) raw[y * row + x] += raw[y * row + x - channels];
    }
    return raw.subarray(0, needed);
  }

  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    const from = y * (row + 1) + 1;
    const to = y * row;
    for (let x = 0; x < row; x++) {
      const left = x >= channels ? out[to + x - channels] : 0;
      const up = y > 0 ? out[to + x - row] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const corner = x >= channels && y > 0 ? out[to + x - row - channels] : 0;
        const p = left + up - corner;
        const a = Math.abs(p - left);
        const b = Math.abs(p - up);
        const c = Math.abs(p - corner);
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      } else if (filter > 4) throw new Error("Unknown row filter");
      out[to + x] = raw[from + x] + guess;
    }
  }
  return out;
}

function whole(value: PDFObject | undefined): number | null {
  if (!(value instanceof PDFNumber)) return null;
  const n = value.asNumber();
  return Number.isInteger(n) && n > 0 ? n : null;
}
