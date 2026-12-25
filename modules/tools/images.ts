import { PDFDocument } from "@cantoo/pdf-lib";
import { addImagePage, type PageFit } from "@/modules/images/page";
import type { RenderPages } from "@/modules/shrink/types";
import { produced, refused, type ToolResult } from "./types";

export type { PageFit };

export interface ImageInput {
  name: string;
  bytes: Uint8Array;
}

/**
 * Photographs into a PDF, one per page, in the order given.
 *
 * Dispatches on each file's bytes rather than its name, like everything else here:
 * phones and scanner apps write `.jpg` onto PNG data often enough that trusting the
 * extension means telling somebody their perfectly good photograph is damaged.
 *
 * One bad image does not cost the rest.
 */
export async function imagesToPdf(
  inputs: readonly ImageInput[],
  fit: PageFit = "a4",
): Promise<ToolResult & { skipped?: { name: string; reason: string }[] }> {
  if (inputs.length === 0) return refused("There are no images here.");

  const out = await PDFDocument.create();
  const skipped: { name: string; reason: string }[] = [];

  for (const input of inputs) {
    const problem = await addImagePage(out, input.bytes, fit);
    if (problem) skipped.push({ name: input.name, reason: problem });
  }

  if (out.getPageCount() === 0) {
    return {
      ...refused(
        skipped.length === 1
          ? skipped[0].reason
          : "None of these files could be read as images.",
      ),
      skipped,
    };
  }

  return {
    ...produced(await out.save({ useObjectStreams: true })),
    ...(skipped.length > 0 ? { skipped } : {}),
  };
}

export interface PageImage {
  name: string;
  bytes: Uint8Array;
  page: number;
  of: number;
}

/**
 * The other direction: every page of a PDF as its own JPEG.
 *
 * Takes the renderer as a capability rather than importing it, so everything above
 * this line stays testable under Node — the same arrangement rung 3 of the
 * compression ladder uses, and for the same reason.
 *
 * Pages are handed over as they are drawn rather than collected here. A 120-page
 * scan at 200 DPI is several hundred megabytes of JPEG, and a phone that has to hold
 * all of it at once is a phone that stops.
 */
export async function pdfToImages(
  source: Uint8Array,
  render: RenderPages,
  options: {
    dpi?: number;
    quality?: number;
    baseName: string;
    onImage: (image: PageImage) => void | Promise<void>;
    onStart?: (page: number, of: number) => void;
  },
  signal?: AbortSignal,
): Promise<{ ok: true; pages: number } | { ok: false; reason: string }> {
  let pages = 0;
  const stem = options.baseName.replace(/\.pdf$/i, "");

  try {
    await render(
      source,
      {
        // 150 DPI is the point where a scanned page stops looking like a screenshot
        // and starts looking like a page, without quadrupling the bytes for detail
        // nobody is going to look at.
        dpi: options.dpi ?? 150,
        quality: options.quality ?? 0.85,
        onStart: options.onStart,
      },
      async (rendered) => {
        pages += 1;
        await options.onImage({
          // Zero-padded so a folder of them sorts the way the document reads. Page
          // 10 sorting before page 2 is a small thing that makes a 40-page export
          // useless.
          name: `${stem} ${String(rendered.page).padStart(
            String(rendered.of).length,
            "0",
          )}.jpg`,
          bytes: rendered.bytes,
          page: rendered.page,
          of: rendered.of,
        });
      },
      signal,
    );
  } catch (err) {
    if (err instanceof Error && err.name === "Cancelled") throw err;
    return {
      ok: false,
      reason: "This PDF could not be opened for rendering — it may be damaged.",
    };
  }

  if (pages === 0) return { ok: false, reason: "This PDF has no pages." };
  return { ok: true, pages };
}
