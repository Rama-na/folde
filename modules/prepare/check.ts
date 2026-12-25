import { formatBytes, formatMinimum } from "@/lib/bytes";
import { detectType } from "@/lib/file-type";
import type { PixelRule, Requirement } from "@/lib/presets";
import { jpegInfo, pngInfo, swapsSides } from "@/modules/images/metadata";
import type { Check } from "./types";

/**
 * Open the finished file and hold it against every rule.
 *
 * Nothing here is told what was attempted. It reads the bytes that are about to be
 * saved, which is the only thing a form will see, so a mistake anywhere upstream shows
 * up as a failed line and not as a rejected application.
 */
export function checkAgainst(bytes: Uint8Array, rule: Requirement): Check[] {
  const { kind } = detectType(bytes);
  const checks: Check[] = [
    {
      id: "size",
      label: "Size",
      asked: `up to ${formatBytes(rule.maxBytes)}`,
      got: formatBytes(bytes.length),
      ok: bytes.length > 0 && bytes.length <= rule.maxBytes,
    },
  ];
  if (rule.minBytes) {
    checks.push({
      id: "minimum",
      label: "Minimum size",
      asked: `at least ${formatMinimum(rule.minBytes)}`,
      got: formatBytes(bytes.length),
      ok: bytes.length >= rule.minBytes,
    });
  }
  if (rule.format !== "same") {
    checks.push({
      id: "format",
      label: "Format",
      asked: rule.format === "pdf" ? "PDF" : "JPG",
      got: { pdf: "PDF", jpeg: "JPG", png: "PNG", heic: "HEIC", unknown: "unknown" }[kind],
      ok: kind === rule.format,
    });
  }
  if (rule.pixels) {
    const size = pixelSize(bytes);
    checks.push({
      id: "pixels",
      label: "Dimensions",
      asked: describePixels(rule.pixels),
      got: size ? `${size.width} × ${size.height} px` : "not readable",
      ok: size !== null && pixelsFit(size, rule.pixels),
    });
  }
  return checks;
}

/** Width and height the way up a person sees it. */
export function pixelSize(bytes: Uint8Array): { width: number; height: number } | null {
  const jpeg = jpegInfo(bytes);
  if (jpeg) {
    return swapsSides(jpeg.orientation)
      ? { width: jpeg.height, height: jpeg.width }
      : { width: jpeg.width, height: jpeg.height };
  }
  return pngInfo(bytes);
}

export function pixelsFit(size: { width: number; height: number }, rule: PixelRule): boolean {
  if (rule.kind === "exact") return size.width === rule.width && size.height === rule.height;
  return (
    size.width >= (rule.minWidth ?? 0) &&
    size.height >= (rule.minHeight ?? 0) &&
    size.width <= (rule.maxWidth ?? Infinity) &&
    size.height <= (rule.maxHeight ?? Infinity)
  );
}

export function describePixels(rule: PixelRule): string {
  if (rule.kind === "exact") return `${rule.width} × ${rule.height} px`;
  const side = (min?: number, max?: number): string | null =>
    min && max ? `${min} to ${max}` : min ? `at least ${min}` : max ? `up to ${max}` : null;
  const wide = side(rule.minWidth, rule.maxWidth);
  const tall = side(rule.minHeight, rule.maxHeight);
  if (wide && wide === tall) return `${wide} px each side`;
  return [wide && `${wide} px wide`, tall && `${tall} px tall`].filter(Boolean).join(", ");
}

/** One line for a whole rule: "JPG, 20 to 50 KB, 200 × 230 px". */
export function describeRequirement(rule: Requirement): string {
  const max = formatBytes(rule.maxBytes);
  const size = rule.minBytes ? `${formatMinimum(rule.minBytes).replace(/ [KM]B$/, "")} to ${max}` : `up to ${max}`;
  return [
    rule.format === "same" ? null : rule.format === "pdf" ? "PDF" : "JPG",
    size,
    rule.pixels ? describePixels(rule.pixels) : null,
  ]
    .filter(Boolean)
    .join(", ");
}
