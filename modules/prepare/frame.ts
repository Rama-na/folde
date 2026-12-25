import type { PixelRule } from "@/lib/presets";
import type { Crop } from "./types";

/**
 * A picture moving under a fixed frame.
 *
 * On a phone that is easier than dragging the frame's corners with a thumb that covers
 * them. `zoom` 1 is the smallest the picture can be and still fill the frame, and the
 * centre is where the frame looks, both as fractions of the upright picture.
 *
 * Writing on paper may go smaller than that, down to `wholeZoom`, where all of it is in
 * the frame with white round it. A face may not: a form wants a photo without borders.
 */
export interface View {
  zoom: number;
  x: number;
  y: number;
}

export interface Shape {
  width: number;
  height: number;
}

/** The part of the picture inside the frame. */
export function cropFor(view: View, picture: Shape, aspect: number): Crop {
  const wide = picture.width / picture.height > aspect;
  const full = wide
    ? { width: (picture.height * aspect) / picture.width, height: 1 }
    : { width: 1, height: picture.width / aspect / picture.height };
  const width = full.width / view.zoom;
  const height = full.height / view.zoom;
  return {
    x: start(view.x, width),
    y: start(view.y, height),
    width,
    height,
  };
}

/** Where the frame starts along one side. Longer than the picture, and it is centred. */
const start = (centre: number, length: number): number => (length >= 1 ? (1 - length) / 2 : clamp(centre - length / 2, 0, 1 - length));

/** The zoom at which nothing is cut off. */
export function wholeZoom(picture: Shape, aspect: number): number {
  const fills = cropFor({ zoom: 1, x: 0.5, y: 0.5 }, picture, aspect);
  return Math.min(1, fills.width, fills.height);
}

/** All of a picture, inside a frame of the right shape, with room round it. */
export const wholeCrop = (picture: Shape, aspect: number): Crop =>
  cropFor({ zoom: wholeZoom(picture, aspect), x: 0.5, y: 0.5 }, picture, aspect);

/** The view that shows a crop made earlier. */
export function viewFor(crop: Crop, picture: Shape, aspect: number): View {
  const whole = cropFor({ zoom: 1, x: 0.5, y: 0.5 }, picture, aspect);
  return { zoom: whole.width / crop.width, x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 };
}

/** Move by a distance measured in frame widths and heights, staying on the picture. */
export function moved(view: View, dx: number, dy: number, picture: Shape, aspect: number): View {
  const crop = cropFor(view, picture, aspect);
  return {
    zoom: view.zoom,
    x: start(view.x - dx * crop.width, crop.width) + crop.width / 2,
    y: start(view.y - dy * crop.height, crop.height) + crop.height / 2,
  };
}

/** Never so close that a form which names its pixels would need them invented. */
export function maxZoom(picture: Shape, aspect: number, rule: PixelRule | undefined): number {
  const crop = cropFor({ zoom: 1, x: 0.5, y: 0.5 }, picture, aspect);
  const least = rule?.kind === "exact" ? rule.width : Math.max(rule?.minWidth ?? 0, 120);
  return Math.max(1, Math.min(8, (crop.width * picture.width) / least));
}

/** The frame a rule calls for, or null when any shape will do. */
export function aspectFor(rule: PixelRule | undefined): number | null {
  if (rule?.kind === "exact") return rule.width / rule.height;
  if (rule?.maxWidth && rule.maxHeight) return rule.maxWidth / rule.maxHeight;
  return null;
}

export const turnedShape = (picture: Shape, turn: number): Shape =>
  turn % 180 === 0 ? picture : { width: picture.height, height: picture.width };

const clamp = (n: number, lo: number, hi: number): number => Math.min(Math.max(lo, hi), Math.max(lo, n));
