import { formatBytes, formatMinimum } from "@/lib/bytes";
import { detectType, isImage, type FileKind } from "@/lib/file-type";
import type { PixelRule, Requirement } from "@/lib/presets";
import {
  imageEffortPoint,
  leavePhoto,
  MIN_LONG_EDGE_PX,
  scaledSize,
  shrinkFile,
  shrinkPdf,
  type RenderPages,
  type Rung,
  type ShrinkOptions,
} from "@/modules/shrink";
import { imagesToPdf } from "@/modules/tools/images";
import { open } from "@/modules/tools/pages";
import { checkAgainst, describePixels } from "./check";
import { whitenPaper } from "./clean";
import { aspectFor, wholeCrop } from "./frame";
import { padJpeg, padPdf } from "./pad";
import type { Check, Crop, Edit } from "./types";

export * from "./types";
export { checkAgainst, describePixels, describeRequirement, pixelSize } from "./check";

/**
 * Make one file meet everything a form asks for.
 *
 * The answer is never "should be fine". Whatever comes out is opened again and held
 * against every rule, and `ok` is true only if every line passed.
 */

export interface MeetOptions extends ShrinkOptions {
  /** Draws a PDF page, for a form that wants a picture of a document. */
  renderPages?: RenderPages;
}

export interface MeetResult {
  ok: boolean;
  bytes: Uint8Array;
  /** Measured length of `bytes`. */
  size: number;
  originalSize: number;
  /** What came in. */
  sourceKind: FileKind;
  /** What is going out. */
  kind: FileKind;
  rung: Rung;
  textPreserved: boolean;
  checks: Check[];
  notes: string[];
  /** Always set when `ok` is false. */
  shortfall?: string;
}

type Made = Pick<MeetResult, "bytes" | "rung" | "textPreserved"> & { notes: string[]; shortfall?: string };

const WHOLE: Crop = { x: 0, y: 0, width: 1, height: 1 };

export async function meetRequirement(
  source: Uint8Array,
  rule: Requirement,
  edit: Edit,
  options: MeetOptions,
): Promise<MeetResult> {
  const { kind: sourceKind, mime } = detectType(source);

  let made: Made;
  if (sourceKind === "pdf") {
    made = rule.format === "jpeg" ? await pageAsPicture(source, rule, edit, options) : await pdfWithin(source, rule, options);
  } else if (isImage(sourceKind) && mime) {
    made = rule.format === "pdf" ? await pictureAsPdf(source, rule, options) : await pictureWithin(source, mime, rule, edit, options);
  } else {
    made = refuse(source, "This is not a PDF or a photo, so there is nothing here that can be made to fit.");
  }

  const checks = checkAgainst(made.bytes, rule);
  const ok = !made.shortfall && checks.every((check) => check.ok);
  return {
    ok,
    bytes: made.bytes,
    size: made.bytes.length,
    originalSize: source.length,
    sourceKind,
    kind: detectType(made.bytes).kind,
    rung: made.rung,
    textPreserved: made.textPreserved,
    checks,
    notes: made.notes,
    ...(ok ? {} : { shortfall: made.shortfall ?? explain(checks) }),
  };
}

const refuse = (bytes: Uint8Array, shortfall: string): Made => ({
  bytes,
  rung: "passthrough",
  textPreserved: true,
  notes: [],
  shortfall,
});

function explain(checks: readonly Check[]): string {
  const missed = checks.filter((check) => !check.ok);
  return missed.map((check) => `${check.label} is ${check.got}, and the form asks for ${check.asked}.`).join(" ");
}

/* ---------------------------------------------------------------- documents */

async function pdfWithin(source: Uint8Array, rule: Requirement, options: MeetOptions): Promise<Made> {
  const { bytes, rung, textPreserved, notes = [], shortfall } = await shrinkPdf(source, rule.maxBytes, options);
  if (shortfall || !rule.minBytes || bytes.length >= rule.minBytes) {
    return { bytes, rung, textPreserved, notes, shortfall };
  }
  const padded = padPdf(bytes, rule.minBytes);
  if (!padded) return { bytes, rung, textPreserved, notes };
  return {
    bytes: padded,
    rung,
    textPreserved,
    notes: [...notes, fillerNote(padded.length - bytes.length, rule.minBytes, "The pages are")],
  };
}

/** A photo of a certificate, for a form that only takes PDF. */
async function pictureAsPdf(source: Uint8Array, rule: Requirement, options: MeetOptions): Promise<Made> {
  const { bytes: clean } = leavePhoto(source);
  let picture = clean;
  if (detectType(source).kind === "heic") {
    const shrunk = await shrinkFile(source, Math.max(rule.maxBytes, 2_000_000), { ...options, jpegOnly: true });
    if (!shrunk.ok) return refuse(source, shrunk.shortfall ?? "This photo could not be read.");
    picture = shrunk.bytes;
  }
  const pdf = await imagesToPdf([{ name: "photo", bytes: picture }], "a4");
  if (!pdf.ok) return refuse(source, pdf.reason);
  const made = await pdfWithin(pdf.bytes, rule, options);
  return { ...made, notes: ["Your photo was placed on an A4 page and saved as a PDF.", ...made.notes] };
}

/** One page of a PDF, for a form that only takes JPG. */
async function pageAsPicture(source: Uint8Array, rule: Requirement, edit: Edit, options: MeetOptions): Promise<Made> {
  const opened = await open(source);
  if (!opened.ok) return refuse(source, opened.reason);
  if (opened.pages > 1) {
    return refuse(
      source,
      `The form wants a picture, and this PDF has ${opened.pages} pages. Use Keep some pages to get the one you need, then add that.`,
    );
  }
  if (!options.renderPages) return refuse(source, "The form wants a picture (JPG), and this is a PDF.");
  let drawn: Uint8Array | null = null;
  await options.renderPages(source, { dpi: 200, quality: 0.95 }, (page) => {
    drawn = page.bytes;
  });
  if (!drawn) return refuse(source, "This page could not be drawn as a picture.");
  const made = await pictureWithin(drawn, "image/jpeg", rule, edit, options);
  return { ...made, rung: "rasterize", notes: ["The page was turned into a picture, as the form asks.", ...made.notes] };
}

/* ----------------------------------------------------------------- pictures */

const isEdited = (edit: Edit): boolean => Boolean(edit.turn || edit.clean || (edit.crop && !isWhole(edit.crop)));
const isWhole = (crop: Crop): boolean => crop.x <= 0 && crop.y <= 0 && crop.width >= 1 && crop.height >= 1;

async function pictureWithin(
  source: Uint8Array,
  mime: string,
  rule: Requirement,
  edit: Edit,
  options: MeetOptions,
): Promise<Made> {
  // Already right, and nothing was asked of it: only the hidden details go.
  if (!isEdited(edit)) {
    const left = leavePhoto(source);
    if (
      detectType(source).kind === "jpeg" &&
      checkAgainst(left.bytes, rule).every((check) => check.ok || check.id === "minimum")
    ) {
      return filled({ bytes: left.bytes, rung: "passthrough", textPreserved: true, notes: left.notes ?? [] }, rule);
    }
  }

  // Only a size was named, so the ordinary ladder does it.
  if (!isEdited(edit) && !rule.pixels && !rule.minBytes) {
    const { bytes, rung, notes = [], shortfall } = await shrinkFile(source, rule.maxBytes, { ...options, jpegOnly: true });
    return { bytes, rung, textPreserved: true, notes, shortfall };
  }

  let natural;
  try {
    natural = await options.codec.probeSize(source, mime);
  } catch {
    // Same words as everywhere else for a photo this browser cannot open.
    const failed = await shrinkFile(source, 1, { ...options, jpegOnly: true });
    return refuse(source, failed.shortfall ?? "This image could not be read.");
  }

  const turn = edit.turn ?? 0;
  const turned = turn % 180 === 0 ? natural : { width: natural.height, height: natural.width };
  const crop = edit.whole && !edit.crop ? roomFor(turned, rule.pixels) : fitCrop(edit.crop ?? WHOLE, turned, rule.pixels);
  const region = {
    width: Math.max(1, Math.round(crop.width * turned.width)),
    height: Math.max(1, Math.round(crop.height * turned.height)),
  };
  const sizes = sizesToTry(region, rule.pixels);
  if (typeof sizes === "string") return refuse(source, sizes);

  const notes: string[] = [];
  if (crop.width > 1.005 || crop.height > 1.005) notes.push("White space was left round it to make the shape the form asks for, so nothing was cut off.");
  else if (!sameShape(crop, edit.crop ?? WHOLE)) notes.push("The edges were trimmed evenly to match the shape the form asks for.");
  if (edit.clean) notes.push("The paper behind the ink was made white. The ink was not redrawn.");

  options.onStage?.("fitting the picture");
  let closest: Uint8Array | null = null;
  for (const size of sizes) {
    const picture = await options.codec.prepare(source, {
      sourceType: mime,
      turn,
      crop,
      ...size,
      retouch: edit.clean ? whitenPaper : undefined,
    });
    try {
      const best = await bestQuality(picture.encode, rule.maxBytes);
      if (best.fits) return filled({ bytes: best.bytes, rung: "downsample", textPreserved: true, notes }, rule);
      if (!closest || best.bytes.length < closest.length) closest = best.bytes;
    } finally {
      picture.close();
    }
  }
  const smallest = closest ?? source;
  return {
    bytes: smallest,
    rung: "downsample",
    textPreserved: true,
    notes,
    shortfall:
      `The smallest this goes at the dimensions the form asks for is ${formatBytes(smallest.length)}, ` +
      `still over ${formatBytes(rule.maxBytes)}. A plainer background or a tighter crop usually fixes it.`,
  };
}

/**
 * The best-looking encode that fits.
 *
 * Dimensions are already settled, so quality is the only thing left to give. Every
 * candidate is really encoded and really measured.
 */
async function bestQuality(
  encode: (quality: number) => Promise<Uint8Array>,
  max: number,
): Promise<{ bytes: Uint8Array; fits: boolean }> {
  let best = await encode(0.95);
  if (best.length <= max) return { bytes: best, fits: true };
  const roughest = await encode(LOWEST_QUALITY);
  if (roughest.length > max) return { bytes: roughest, fits: false };
  best = roughest;
  let low = LOWEST_QUALITY;
  let high = 0.95;
  for (let i = 0; i < 6 && high - low > 0.02; i++) {
    const quality = (low + high) / 2;
    const bytes = await encode(quality);
    if (bytes.length <= max) {
      low = quality;
      if (bytes.length > best.length) best = bytes;
      if (bytes.length >= max * 0.95) break;
    } else {
      high = quality;
    }
  }
  return { bytes: best, fits: true };
}

/** Below this a face or a signature is visibly blocky. */
const LOWEST_QUALITY = 0.4;

/** Dimensions to try, best first, or the sentence saying why there are none. */
function sizesToTry(
  region: { width: number; height: number },
  rule: PixelRule | undefined,
): { width: number; height: number }[] | string {
  if (rule?.kind === "exact") {
    if (region.width < rule.width || region.height < rule.height) {
      return tooFewPixels(region, `${rule.width} × ${rule.height}`);
    }
    return [{ width: rule.width, height: rule.height }];
  }

  const min = { width: rule?.minWidth ?? 1, height: rule?.minHeight ?? 1 };
  if (region.width < min.width || region.height < min.height) {
    return tooFewPixels(region, rule ? describePixels(rule) : "more");
  }
  const largest = Math.min(1, (rule?.maxWidth ?? Infinity) / region.width, (rule?.maxHeight ?? Infinity) / region.height);
  const smallest = Math.max(min.width / region.width, min.height / region.height);
  if (largest < smallest - 1e-9) {
    return `This shape cannot be ${rule ? describePixels(rule) : ""} at once. Crop it closer to a square.`;
  }

  const longEdge = Math.max(region.width, region.height);
  const seen = new Set<string>();
  const sizes: { width: number; height: number }[] = [];
  for (let step = 0; step <= 8; step++) {
    const { scale } = imageEffortPoint(step / 8, longEdge);
    // Without a minimum of its own, a form gets the floor everything else has.
    const wanted = rule?.minWidth || rule?.minHeight ? scale : Math.max(scale, Math.min(1, MIN_LONG_EDGE_PX / longEdge));
    const applied = Math.min(largest, Math.max(smallest, wanted));
    const size = rule
      ? {
          width: Math.max(min.width, Math.round(region.width * applied)),
          height: Math.max(min.height, Math.round(region.height * applied)),
        }
      : scaledSize(region.width, region.height, applied);
    const key = `${size.width}x${size.height}`;
    if (!seen.has(key)) sizes.push(size);
    seen.add(key);
  }
  return sizes;
}

const tooFewPixels = (region: { width: number; height: number }, wanted: string): string =>
  `This picture is ${region.width} × ${region.height} pixels where it is cropped, and the form asks for ${wanted.replace(/ px.*$/, "")}. ` +
  `Enlarging it would only blur it. Crop less of it away, or take a closer photo.`;

/** Trim a crop, evenly, to the shape an exact size needs. */
export function fitCrop(crop: Crop, picture: { width: number; height: number }, rule: PixelRule | undefined): Crop {
  if (rule?.kind !== "exact") return crop;
  const want = rule.width / rule.height;
  const width = crop.width * picture.width;
  const height = crop.height * picture.height;
  // Within a pixel of the right shape already: leave what the person chose.
  if (Math.abs(width - height * want) <= 1.5 || Math.abs(height - width / want) <= 1.5) return crop;
  if (width / height > want) {
    const kept = (height * want) / picture.width;
    return { ...crop, x: crop.x + (crop.width - kept) / 2, width: kept };
  }
  const kept = width / want / picture.height;
  return { ...crop, y: crop.y + (crop.height - kept) / 2, height: kept };
}

/** All of it, with white round it only if the form would refuse its own shape. */
function roomFor(picture: { width: number; height: number }, rule: PixelRule | undefined): Crop {
  const aspect = aspectFor(rule);
  if (aspect === null) return WHOLE;
  if (rule?.kind === "range") {
    const own = picture.width / picture.height;
    const widest = (rule.maxWidth ?? Infinity) / (rule.minHeight ?? 1);
    const tallest = (rule.minWidth ?? 1) / (rule.maxHeight ?? Infinity);
    if (own <= widest && own >= tallest) return WHOLE;
  }
  return wholeCrop(picture, aspect);
}

const sameShape = (a: Crop, b: Crop): boolean =>
  Math.abs(a.width - b.width) < 0.005 && Math.abs(a.height - b.height) < 0.005;

/** Make up the difference when a picture is smaller than the form allows. */
function filled(made: Made, rule: Requirement): Made {
  const { minBytes } = rule;
  if (!minBytes || made.bytes.length >= minBytes) return made;
  const bytes = padJpeg(made.bytes, minBytes);
  return {
    ...made,
    bytes,
    notes: [...made.notes, fillerNote(bytes.length - made.bytes.length, minBytes, "The picture is")],
  };
}

const fillerNote = (added: number, min: number, what: string): string =>
  `The form refuses files under ${formatMinimum(min)}, so this one was made ${formatBytes(added)} bigger with empty space. ${what} exactly the same.`;
