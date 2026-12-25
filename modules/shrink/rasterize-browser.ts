import { PDFDocument } from "@cantoo/pdf-lib";
import { drawPage, openPdf } from "@/modules/pdf/browser";
import {
  throwIfAborted,
  type PageProgress,
  type RenderPages,
} from "./types";

/**
 * Rung 3 — render every page to an image and rebuild the document around them.
 *
 * This always reaches any sane target, and it permanently costs the user selectable,
 * searchable, copyable text. So it is the last rung, it never runs silently, and the
 * result is flagged `textPreserved: false` so the interface can say what was given
 * up before the user sends the file anywhere.
 *
 * It exists for the cases rung 2 cannot touch: a PDF whose images are Flate-encoded
 * rather than JPEG, a vector-heavy document with no images at all, or a target so
 * far below the content that nothing else gets there.
 *
 * Browser only — it needs a PDF renderer and a canvas. The ladder takes it as an
 * injected capability, so under the test runner it is simply absent and the ladder
 * refuses honestly instead.
 */
export const renderPdfPages: RenderPages = async (
  source,
  { dpi, quality, onStart },
  onPage,
  signal,
) => {
  const { doc, close } = await openPdf(source);
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      throwIfAborted(signal);
      onStart?.(n, doc.numPages);

      const page = await doc.getPage(n);
      // The page keeps its original dimensions in points; only the pixel density of the
      // image drawn onto it changes. Otherwise a scanned A4 page would come back as some
      // other paper size.
      const { width, height } = page.getViewport({ scale: 1 });
      const canvas = await drawPage(page, dpi / 72);
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      await onPage({
        page: n,
        of: doc.numPages,
        bytes: new Uint8Array(await blob.arrayBuffer()),
        widthPt: width,
        heightPt: height,
      });
    }
  } finally {
    await close();
  }
};

/**
 * Rung 3 itself: draw every page, then rebuild a document around the drawings.
 *
 * The drawing half is `renderPdfPages` above, which "PDF to images" also uses. They
 * were one function until there were two callers, and the parts that were hard to
 * get right — the legacy build, the self-constructed worker, the OffscreenCanvas
 * factory — are all in the half that is now shared, which is where they should be.
 */
export async function rasterizePdf(
  source: Uint8Array,
  dpi: number,
  quality: number,
  signal?: AbortSignal,
  onPage?: PageProgress,
): Promise<Uint8Array> {
  const out = await PDFDocument.create();

  await renderPdfPages(
    source,
    { dpi, quality, onStart: onPage },
    async (rendered) => {
      const image = await out.embedJpg(rendered.bytes);
      const page = out.addPage([rendered.widthPt, rendered.heightPt]);
      page.drawImage(image, {
        x: 0,
        y: 0,
        width: rendered.widthPt,
        height: rendered.heightPt,
      });
    },
    signal,
  );

  return out.save({ useObjectStreams: true });
}
