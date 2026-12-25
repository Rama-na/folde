import {
  PDFDocument,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from "@cantoo/pdf-lib";
import { detectType } from "@/lib/file-type";
import { jpegInfo, stripPhoto, stripJpeg, swapsSides } from "./metadata";

/**
 * A4 in PDF points, and the margin a printer will not eat.
 *
 * Photographs of documents are the input here almost every time, and what they are
 * wanted for is a portal that asks for a PDF or a printer. Both want a page, not a
 * canvas the shape of somebody's camera sensor.
 */
const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 28;

export type PageFit =
  /** One A4 page per image, the image centred and scaled to fit inside a margin. */
  | "a4"
  /** The page is exactly the image. No margin, no rescaling, nothing added. */
  | "image";

/**
 * Add one photograph to a document as a page. Returns a sentence when it cannot.
 *
 * A phone held upright saves a sideways picture and a note saying which way is up. A
 * PDF has nowhere to keep that note, so it is acted on here: the page takes the shape
 * a person sees and the picture is turned as it is drawn. The JPEG itself is copied
 * in without being re-encoded.
 */
export async function addImagePage(
  out: PDFDocument,
  bytes: Uint8Array,
  fit: PageFit,
): Promise<string | null> {
  const { kind } = detectType(bytes);
  if (kind !== "jpeg" && kind !== "png") {
    return kind === "heic"
      ? "This is an iPhone HEIC photo, and this browser cannot read those."
      : "This is not a JPEG or a PNG.";
  }

  try {
    const orientation = kind === "jpeg" ? (jpegInfo(bytes)?.orientation ?? 1) : 1;
    const image =
      kind === "jpeg"
        ? await out.embedJpg(stripJpeg(bytes, { orientation: false }))
        : await out.embedPng(stripPhoto(bytes, "png"));
    const seen = swapsSides(orientation)
      ? { width: image.height, height: image.width }
      : { width: image.width, height: image.height };

    const page = out.addPage(
      fit === "image" ? [seen.width, seen.height] : [A4.width, A4.height],
    );
    // Never enlarged past the paper, and never enlarged past its own pixels either:
    // blowing a 400px signature up to fill A4 makes it blurry and no more legible.
    const scale =
      fit === "image"
        ? 1
        : Math.min(
            (A4.width - MARGIN * 2) / seen.width,
            (A4.height - MARGIN * 2) / seen.height,
            1,
          );
    const w = seen.width * scale;
    const h = seen.height * scale;
    const x = (page.getWidth() - w) / 2;
    const y = (page.getHeight() - h) / 2;

    const name = page.node.newXObject("Photo", image.ref);
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...placement(orientation, x, y, w, h)),
      drawObject(name),
      popGraphicsState(),
    );
    return null;
  } catch {
    return "This image could not be read. It may be damaged.";
  }
}

/** The matrix that puts a picture, stored any of the eight ways, upright in a box. */
function placement(
  orientation: number,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number, number, number, number, number] {
  switch (orientation) {
    case 2:
      return [-w, 0, 0, h, x + w, y];
    case 3:
      return [-w, 0, 0, -h, x + w, y + h];
    case 4:
      return [w, 0, 0, -h, x, y + h];
    case 5:
      return [0, -h, -w, 0, x + w, y + h];
    case 6:
      return [0, -h, w, 0, x, y + h];
    case 7:
      return [0, h, w, 0, x, y];
    case 8:
      return [0, h, -w, 0, x + w, y];
    default:
      return [w, 0, 0, h, x, y];
  }
}
