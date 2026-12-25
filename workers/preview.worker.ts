/// <reference lib="webworker" />
import { detectType } from "@/lib/file-type";
import { drawPage, openPdf, type PdfDocument } from "@/modules/pdf/browser";

/**
 * Pictures of pages, drawn when somebody is about to look at them.
 *
 * One document is kept open at a time. Scrolling through forty pages would otherwise
 * read the file forty times, and keeping several open is how a phone runs out of memory.
 */

export interface PreviewRequest {
  id: number;
  file: Blob;
  /** Which document this is, so the next page of the same one is quick. */
  key: string;
  page: number;
  /** Width in real pixels. */
  width: number;
}

export type PreviewReply =
  | { id: number; ok: true; image: Blob; width: number; height: number; pages: number }
  | { id: number; ok: false };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let held: { key: string; doc: PdfDocument; close(): Promise<void> } | null = null;

scope.addEventListener("message", (event: MessageEvent<PreviewRequest>) => {
  void answer(event.data);
});

async function answer({ id, file, key, page, width }: PreviewRequest): Promise<void> {
  try {
    const head = new Uint8Array(await file.slice(0, 1_100).arrayBuffer());
    const canvas = detectType(head).kind === "pdf" ? await fromPdf(file, key, page, width) : await fromPhoto(file, width);
    const image = await canvas.drawn.convertToBlob({ type: "image/jpeg", quality: 0.86 });
    reply({ id, ok: true, image, width: canvas.drawn.width, height: canvas.drawn.height, pages: canvas.pages });
  } catch {
    reply({ id, ok: false });
  }
}

async function fromPdf(file: Blob, key: string, number: number, width: number) {
  if (held?.key !== key) {
    await held?.close();
    held = null;
    held = { key, ...(await openPdf(new Uint8Array(await file.arrayBuffer()))) };
  }
  const page = await held.doc.getPage(number);
  const natural = page.getViewport({ scale: 1 });
  return { drawn: await drawPage(page, width / natural.width), pages: held.doc.numPages };
}

async function fromPhoto(file: Blob, width: number) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, width / bitmap.width);
  const drawn = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  const ctx = drawn.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable in this worker");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, drawn.width, drawn.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, drawn.width, drawn.height);
  bitmap.close();
  return { drawn, pages: 1 };
}

const reply = (message: PreviewReply): void => scope.postMessage(message);
