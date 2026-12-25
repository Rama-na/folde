import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFObject,
  PDFRawStream,
  PDFRef,
} from "@cantoo/pdf-lib";
import { effectiveDpi, scaleForDpi, type EffortPoint } from "./effort";
import { readPicture, type Picture } from "@/modules/pdf/picture";
import { type ImageCodec, throwIfAborted } from "./types";

/**
 * Rung 2 — downsample the images inside a PDF, leave everything else alone.
 *
 * This is the rung that handles the overwhelming majority of real documents. A
 * scanned Aadhaar card or a photographed salary slip is almost entirely image bytes;
 * text and vector content is nearly free by comparison. Re-encoding only the images
 * gets the size down while leaving real text crisp, selectable and searchable —
 * which is the whole reason not to jump straight to rasterizing.
 *
 * Two kinds of picture are touched: JPEGs, which is what scanners and phone cameras
 * produce, and plain zipped pixels, which is what Word and screenshots produce.
 * Anything whose colours are not certain is left exactly as it is. The rules, and the
 * reason for each, are in `modules/pdf/picture`.
 *
 * The work is organised as a *session* because hitting a byte target takes several
 * encode passes. Parsing the PDF is the expensive step that does not depend on the
 * effort being tried, so a session parses once and holds the document across probes,
 * swapping streams in and out rather than reloading.
 */

/** Below this, an image is not worth a re-encode and may well grow. */
const MIN_IMAGE_BYTES = 4 * 1024;

interface Slot {
  ref: PDFRef;
  dict: PDFDict;
  /** The stream as it was loaded, restored after every probe. */
  original: PDFRawStream;
  /** Bytes it takes up now, which a replacement has to beat. */
  storedSize: number;
  picture: Picture;
  colourSpace: PDFObject;
  widthPx: number;
  heightPx: number;
  /** Width in points of the page this image appears on, for the DPI estimate. */
  pageWidthPt: number;
}

export interface DownsampleSession {
  /** How many images this rung is willing to touch. Zero means it cannot help. */
  readonly candidates: number;
  /**
   * The resolution this document is actually at, taken as the median of its images.
   *
   * The median rather than the mean: one full-bleed background image at 600 DPI
   * should not decide where to start searching for a document whose twenty pages of
   * scanned text are at 200.
   */
  readonly typicalDpi: number;
  /** Megapixels re-encoded so far, across every probe. */
  readonly spentMegapixels: number;
  /**
   * Re-encode at the given effort and return the resulting document, or null if
   * nothing could usefully be replaced at this setting.
   */
  probe(
    point: EffortPoint,
    signal?: AbortSignal,
    onImage?: (index: number, of: number) => void,
  ): Promise<Uint8Array | null>;
}

/**
 * Open a downsampling session over a PDF, or return null when the rung has nothing
 * to work with — no eligible images, or the file will not parse.
 */
/**
 * Close enough to full size that re-encoding is a waste.
 *
 * Two per cent: a 1 per cent linear reduction is a 2 per cent pixel reduction, which
 * no JPEG encoder turns into a saving worth a decode. Anything at or above this and
 * at near-source quality is a probe that costs everything and tells us nothing.
 */
const NO_GAIN_SCALE = 0.98;
const NO_GAIN_QUALITY = 0.9;

export async function openDownsampleSession(
  source: Uint8Array,
  codec: ImageCodec,
): Promise<DownsampleSession | null> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(source, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
  } catch {
    return null;
  }

  const slots = collectSlots(doc);
  if (slots.length === 0) return null;

  const dpis = slots
    .map((slot) => effectiveDpi(slot.widthPx, slot.pageWidthPt))
    .sort((a, b) => a - b);

  let spent = 0;

  return {
    candidates: slots.length,
    typicalDpi: dpis[Math.floor(dpis.length / 2)],
    get spentMegapixels() {
      return spent;
    },

    async probe(point, signal, onImage) {
      const replacements: Array<{ slot: Slot; stream: PDFRawStream }> = [];

      for (const [index, slot] of slots.entries()) {
        throwIfAborted(signal);
        onImage?.(index + 1, slots.length);

        // How small does this image need to be to hit the target DPI on its page?
        const sourceDpi = effectiveDpi(slot.widthPx, slot.pageWidthPt);
        const scale = scaleForDpi(sourceDpi, point.dpi);

        // Nothing to gain from a re-encode at essentially full size and near-full
        // quality, so do not spend one.
        //
        // The tolerance is the whole point and it was missing. A 300 DPI scan on an
        // A4 page measures 2479px / 8.264pt-inches = 300.0004 DPI, so asking for 300
        // gives a scale of 0.999987 — under one by a rounding error, past the guard,
        // and into a full-size re-encode of every image in the document that comes
        // back the same size it went in. On the fixture corpus that was 26 of the 92
        // megapixels a single file cost, spent to learn nothing, every time. A phone
        // pays for that in seconds.
        //
        // Zipped pixels are the exception: turning those into a JPEG at full size is
        // most of the saving there is.
        if (
          slot.picture.kind === "jpeg" &&
          scale >= NO_GAIN_SCALE &&
          point.quality >= NO_GAIN_QUALITY
        ) {
          continue;
        }

        const width = Math.max(1, Math.round(slot.widthPx * scale));
        const height = Math.max(1, Math.round(slot.heightPx * scale));
        spent += (width * height) / 1e6;

        let encoded: Uint8Array;
        try {
          const { quality } = point;
          encoded =
            slot.picture.kind === "jpeg"
              ? await codec.transcodeJpeg(slot.picture.bytes, {
                  width,
                  height,
                  quality,
                  sourceType: "image/jpeg",
                })
              : await codec.encodePixels(slot.picture.read(), { width, height, quality });
        } catch {
          // A single undecodable image must not fail the whole document. Leaving
          // it costs bytes; dropping it would corrupt someone's paperwork.
          continue;
        }

        // Never accept a re-encode that made things worse. Recompressing an
        // already-heavily-compressed JPEG routinely does exactly that.
        if (encoded.length >= slot.storedSize) continue;

        replacements.push({
          slot,
          stream: buildImageStream(doc, slot, encoded, width, height),
        });
      }

      if (replacements.length === 0) return null;

      // Swap in the re-encoded images, serialise, then put the originals back so
      // the next probe starts from the untouched document rather than from this
      // probe's output. Without the restore, successive probes would compound.
      for (const { slot, stream } of replacements) {
        doc.context.assign(slot.ref, stream);
      }
      try {
        return await doc.save({ useObjectStreams: true });
      } finally {
        for (const { slot } of replacements) {
          doc.context.assign(slot.ref, slot.original);
        }
      }
    },
  };
}

function buildImageStream(
  doc: PDFDocument,
  slot: Slot,
  encoded: Uint8Array,
  width: number,
  height: number,
): PDFRawStream {
  const dict = slot.dict.clone(doc.context);
  dict.set(PDFName.of("Width"), doc.context.obj(width));
  dict.set(PDFName.of("Height"), doc.context.obj(height));
  dict.set(PDFName.of("Length"), doc.context.obj(encoded.length));
  dict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
  dict.set(PDFName.of("BitsPerComponent"), doc.context.obj(8));
  dict.set(PDFName.of("ColorSpace"), slot.colourSpace);
  dict.delete(PDFName.of("DecodeParms"));

  return PDFRawStream.of(dict, encoded);
}

/**
 * Find every image the ladder is willing to touch, with the width of the page it
 * sits on.
 *
 * The page width is a proxy for how large the image is actually drawn. Working out
 * the true placement means walking content streams and tracking the transformation
 * matrix; for the dominant case — one full-page scan per page — the page width is
 * the same answer for far less machinery. Where an image is drawn smaller than the
 * page this over-estimates its DPI and so downsamples slightly harder than strictly
 * necessary, which is the safe direction to be wrong in.
 */
function collectSlots(doc: PDFDocument): Slot[] {
  const slots: Slot[] = [];
  const seen = new Set<string>();

  const visit = (resources: PDFDict | undefined, pageWidthPt: number, depth: number): void => {
    const xObjects = resources?.lookup(PDFName.of("XObject"));
    if (!(xObjects instanceof PDFDict) || depth > 8) return;

    for (const [, value] of xObjects.entries()) {
      if (!(value instanceof PDFRef) || seen.has(value.toString())) continue;
      seen.add(value.toString());
      const stream = doc.context.lookup(value);
      if (!(stream instanceof PDFRawStream)) continue;

      // Phones and scanner apps often wrap the page's picture in a form of its own.
      if (stream.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Form")) {
        const inner = stream.dict.lookup(PDFName.of("Resources"));
        if (inner instanceof PDFDict) visit(inner, pageWidthPt, depth + 1);
        continue;
      }

      if (stream.getContentsSize() < MIN_IMAGE_BYTES) continue;
      const readable = readPicture(stream);
      if (!readable) continue;
      slots.push({
        ref: value,
        dict: stream.dict,
        original: stream,
        storedSize: stream.getContentsSize(),
        picture: readable.picture,
        colourSpace: readable.colourSpace,
        widthPx: readable.width,
        heightPx: readable.height,
        pageWidthPt,
      });
    }
  };

  for (const page of doc.getPages()) visit(page.node.Resources(), page.getWidth(), 0);
  return slots;
}
