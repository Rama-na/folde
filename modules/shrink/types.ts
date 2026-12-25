/**
 * The rungs of the compression ladder, in the order they are attempted.
 *
 * Climb no further than the target requires. Each rung costs the user something the
 * previous one did not, and `rasterize` costs them text selection permanently.
 */
export type Rung =
  /** Already under target. Original bytes, untouched. */
  | "passthrough"
  /** Structural only — nothing visible changes. */
  | "lossless"
  /** Embedded images downsampled and re-encoded. Text and vectors untouched. */
  | "downsample"
  /** Pages rendered to images. Hits any target; loses text selection. */
  | "rasterize";

export const RUNG_ORDER: readonly Rung[] = [
  "passthrough",
  "lossless",
  "downsample",
  "rasterize",
];

export interface TranscodeRequest {
  width: number;
  height: number;
  /** JPEG quality, 0..1. */
  quality: number;
  /**
   * Media type of the input.
   *
   * The browser decodes from a Blob and a Blob needs its type: labelling a PNG as
   * JPEG leaves the decode to content sniffing, which mostly works and fails
   * exactly where it matters least predictably.
   */
  sourceType: string;
}

/** Eight bits a sample, rows packed with no padding. */
export interface RawPixels {
  data: Uint8Array;
  width: number;
  height: number;
  /** 1 grey, 3 RGB. */
  channels: 1 | 3;
}

export interface ImageSize {
  width: number;
  height: number;
}

/**
 * Turn, then crop, then resize. The crop is in fractions of the turned picture, and
 * where it reaches past the edge there is white.
 */
export interface PrepareRequest {
  sourceType: string;
  turn: 0 | 90 | 180 | 270;
  crop: { x: number; y: number; width: number; height: number };
  width: number;
  height: number;
  /** Changes the finished pixels (RGBA) in place, before encoding. */
  retouch?: (data: Uint8ClampedArray, width: number, height: number) => void;
}

/** A finished picture, ready to be encoded as many times as a search needs. */
export interface PreparedPicture {
  encode(quality: number): Promise<Uint8Array>;
  close(): void;
}

/**
 * One operation: JPEG in, smaller JPEG out.
 *
 * Deliberately not a decode/encode pair. Both engines can decode straight to a
 * reduced size — libjpeg's shrink-on-load under `sharp`, `createImageBitmap`'s
 * resize options in the browser — which is several times faster than decoding at
 * full resolution and resampling afterwards, and never materialises the pixel
 * buffer. That matters: one A4 page at 300 DPI is roughly 35 MB of RGBA, so a
 * decode-then-resize design puts a mid-range phone into an out-of-memory kill
 * partway through someone's paperwork.
 *
 * Abstracted because the browser and the test runner have different engines
 * underneath. The ladder and the target search above this interface are shared, so
 * the logic that actually carries bugs is exercised by the same tests either way.
 */
export interface ImageCodec {
  /**
   * JPEG bytes from raw pixels, resized on the way.
   *
   * For pictures a PDF stores uncompressed-then-zipped rather than as JPEG, which is
   * how Word, screenshots and most office scanners store them.
   */
  encodePixels(
    pixels: RawPixels,
    request: { width: number; height: number; quality: number },
  ): Promise<Uint8Array>;
  transcodeJpeg(
    source: Uint8Array,
    request: TranscodeRequest,
  ): Promise<Uint8Array>;
  /** Turn, crop and resize once, for a form that names exact dimensions. */
  prepare(source: Uint8Array, request: PrepareRequest): Promise<PreparedPicture>;
  /**
   * Pixel dimensions of an image the way up a person sees it.
   *
   * Needed before any scale can be computed. Called once per file and cached by
   * the caller, so a slightly expensive implementation is acceptable — but never
   * inside the probe loop.
   */
  probeSize(source: Uint8Array, sourceType: string): Promise<ImageSize>;
}

/** One probe of the ladder at a given effort. */
export interface Attempt {
  bytes: Uint8Array;
  /** Measured length of `bytes`. Never an estimate. */
  size: number;
  rung: Rung;
  /** False once pages have been rasterized — the user must be told. */
  textPreserved: boolean;
}

export interface ShrinkResult extends Attempt {
  /** Did we actually meet the target? */
  ok: boolean;
  target: number;
  /** Size of the input, for reporting the saving. */
  originalSize: number;
  /**
   * Set when `ok` is false: the reason we could not get there, in language fit to
   * show a user. Never left empty on failure — silent failure is the one thing that
   * destroys trust in this product.
   */
  shortfall?: string;
  /** Anything that changed and cannot be seen by looking at the file. */
  notes?: string[];
}

/** Called as each page is rendered, so a long pass can say where it has got to. */
export type PageProgress = (page: number, of: number) => void;

/** One page, drawn. Dimensions are the page's own, in points, not the image's. */
export interface RenderedPage {
  /** 1-based. */
  page: number;
  of: number;
  /** JPEG bytes of the rendered page. */
  bytes: Uint8Array;
  widthPt: number;
  heightPt: number;
}

/**
 * Draw every page of a PDF, handing each one over as it is finished.
 *
 * Browser only — it needs a PDF renderer and a canvas — so it is injected wherever
 * it is used, which keeps everything above it testable under Node.
 *
 * Pages are handed over one at a time rather than returned as an array on purpose: a
 * 120-page scan at 300 DPI is hundreds of megabytes of JPEG, and a caller that only
 * needs to write each one out should never be holding them all.
 */
export type RenderPages = (
  source: Uint8Array,
  options: {
    dpi: number;
    quality: number;
    /**
     * Called as each page begins, before any of the work.
     *
     * Separate from the per-page handler below, which necessarily fires after a
     * page is drawn. On a 120-page document the difference is whether the first
     * message appears immediately or half a second in, and whether the number on
     * screen is the page being worked on or the last one finished.
     */
    onStart?: PageProgress;
  },
  onPage: (rendered: RenderedPage) => void | Promise<void>,
  signal?: AbortSignal,
) => Promise<void>;

export class Cancelled extends Error {
  constructor() {
    super("Cancelled");
    this.name = "Cancelled";
  }
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Cancelled();
}
