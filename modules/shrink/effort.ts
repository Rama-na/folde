/**
 * The effort scalar.
 *
 * Compression quality is really two knobs — resolution and JPEG quality — and
 * searching a 2D space to hit a byte target is both slow and ambiguous (many
 * (dpi, quality) pairs produce the same size at very different legibility).
 *
 * So the product commits to one curve through that space, parameterised by a single
 * `effort` in [0, 1], and searches along it. The curve is chosen so that legibility
 * degrades as gracefully as possible: resolution is given up before quality, because
 * a slightly soft 150 DPI scan reads better than a blocky 300 DPI one at quality 0.3.
 */

export interface EffortPoint {
  /** Target resolution for embedded images. */
  dpi: number;
  /** JPEG quality, 0..1. */
  quality: number;
}

/** Resolution ceiling. Above this, rescanning detail nobody will look at. */
export const MAX_DPI = 300;
/** Below this, text inside a scanned image stops being reliably readable. */
export const MIN_DPI = 50;

export const MAX_QUALITY = 0.92;
export const MIN_QUALITY = 0.3;

/**
 * Map effort to a (dpi, quality) pair.
 *
 * Resolution falls across the whole range; quality is held high for the first half
 * and only then allowed to drop. That ordering is the legibility choice above.
 */
export function effortPoint(effort: number): EffortPoint {
  const t = clamp01(effort);
  const dpi = Math.round(MAX_DPI - t * (MAX_DPI - MIN_DPI));

  // Quality stays at its ceiling until effort passes 0.5, then falls to the floor.
  const qt = Math.max(0, (t - 0.5) / 0.5);
  const quality = MAX_QUALITY - qt * (MAX_QUALITY - MIN_QUALITY);

  return { dpi, quality: round2(quality) };
}

/**
 * The scale factor to apply to an image that is currently at `sourceDpi`, to bring
 * it to the effort point's target DPI. Never upscales — an image that is already
 * below the target resolution is left at its own size.
 */
export function scaleForDpi(sourceDpi: number, targetDpi: number): number {
  if (!Number.isFinite(sourceDpi) || sourceDpi <= 0) return 1;
  return Math.min(1, targetDpi / sourceDpi);
}

/**
 * Effective DPI of an image drawn into a box of a given size on the page.
 *
 * A PDF places an image into a rectangle measured in points (1/72 inch). An image
 * of 2480 pixels drawn into a 595pt-wide box is being displayed at 300 DPI, however
 * large the pixel buffer happens to be.
 */
export function effectiveDpi(pixels: number, points: number): number {
  if (points <= 0) return MAX_DPI;
  return (pixels / points) * 72;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * The effort curve for a standalone image.
 *
 * The PDF curve is expressed in DPI, which is meaningful for a scan placed on a page
 * and meaningless for a photograph that has no page. This one maps effort to a plain
 * scale factor instead, keeping the same shape and the same reasoning: resolution is
 * given up across the whole range while quality holds at its ceiling until halfway,
 * because a slightly smaller photo reads better than a blocky one.
 */
export interface ImageEffortPoint {
  /** Multiplier on each dimension, 0..1. */
  scale: number;
  quality: number;
}

/** Past this the image is too small for a form that also checks pixel dimensions. */
export const MIN_LONG_EDGE_PX = 400;

/**
 * Map effort to a scale and a quality for an image of this size.
 *
 * The far end of the curve is the pixel floor itself, whatever the image started at.
 * It used to be a fixed fifth of the original, which for a 4000-pixel phone photo is
 * 800 pixels: twice the floor, and the reason some photos were refused that would
 * have fitted. Scale falls geometrically, so each step costs the same proportion of
 * detail whether the photo is 1000 pixels wide or 8000.
 */
export function imageEffortPoint(effort: number, longEdge: number): ImageEffortPoint {
  const t = clamp01(effort);
  const smallest = longEdge > MIN_LONG_EDGE_PX ? MIN_LONG_EDGE_PX / longEdge : 1;
  const qt = Math.max(0, (t - 0.5) / 0.5);
  const quality = MAX_QUALITY - qt * (MAX_QUALITY - MIN_QUALITY);
  return { scale: smallest ** t, quality: round2(quality) };
}

/**
 * Apply a scale to an image without shrinking it past usefulness.
 *
 * Portals that cap a photograph at 50 KB usually also demand a minimum pixel size
 * and reject anything under it. A file that hits the byte target and is refused for
 * being too small has solved nothing, so the long edge has a floor. An image already
 * below the floor is never scaled further, and nothing is ever scaled up: enlarging a
 * photo adds bytes and no detail.
 */
export function scaledSize(
  width: number,
  height: number,
  scale: number,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  const floorScale = longEdge <= MIN_LONG_EDGE_PX ? 1 : MIN_LONG_EDGE_PX / longEdge;
  const effective = Math.min(1, Math.max(scale, floorScale));

  return {
    width: Math.max(1, Math.round(width * effective)),
    height: Math.max(1, Math.round(height * effective)),
  };
}
