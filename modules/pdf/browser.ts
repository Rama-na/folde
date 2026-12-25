/**
 * pdf.js, as this product needs it: on demand, inside a worker, drawing without a page.
 *
 * It is the largest dependency here and most visits never touch it, so it is fetched
 * the first time something has to be drawn or read.
 *
 * The *legacy* build, deliberately. The modern one calls
 * `Map.prototype.getOrInsertComputed`, which shipping browsers do not all have, and it
 * fails while rendering with an error no user could act on.
 */
export type PdfJs = typeof import("pdfjs-dist");
export type PdfDocument = import("pdfjs-dist").PDFDocumentProxy;
export type PdfPage = import("pdfjs-dist").PDFPageProxy;

const WORKER_URL = "/pdf.worker.min.mjs";
let cached: Promise<PdfJs> | null = null;
let worker: InstanceType<PdfJs["PDFWorker"]> | null = null;
let workerFailed = false;

function load(): Promise<PdfJs> {
  cached ??= (import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJs>).then((pdfjs) => {
    // Served from public/, copied there by scripts/copy-pdfjs-worker.
    pdfjs.GlobalWorkerOptions.workerSrc = WORKER_URL;
    return pdfjs;
  });
  return cached;
}

/** Open a PDF for drawing or reading. The caller must call `close`. */
export async function openPdf(source: Uint8Array): Promise<{ doc: PdfDocument; close(): Promise<void> }> {
  const pdfjs = await load();
  const port = getWorker(pdfjs);
  const task = pdfjs.getDocument({
    // pdf.js takes ownership of the buffer it is given, so it gets its own copy.
    data: source.slice(),
    ...(port ? { worker: port } : {}),
    CanvasFactory: OffscreenCanvasFactory,
  });
  return { doc: await task.promise, close: () => task.destroy() };
}

/** Draw one page at a scale, where 1 is 72 pixels to the inch. */
export async function drawPage(page: PdfPage, scale: number): Promise<OffscreenCanvas> {
  const viewport = page.getViewport({ scale });
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.floor(viewport.width)),
    Math.max(1, Math.floor(viewport.height)),
  );
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable in this worker");
  // Pages render with a transparent background and JPEG has no alpha, so without this
  // every page would come out black.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({
    // The documented way to draw on an OffscreenCanvas: no canvas, just its context.
    canvas: null,
    canvasContext: ctx as unknown as CanvasRenderingContext2D,
    viewport,
  }).promise;
  page.cleanup();
  return canvas;
}

/**
 * Canvases for pdf.js, made with OffscreenCanvas instead of the DOM.
 *
 * pdf.js needs scratch canvases of its own while drawing, and its default way of making
 * one needs a document, which a worker does not have. The failure is worse than an
 * exception: a page at full size works, and the same page at a reduced size hangs for
 * ever with nothing logged. pdf.js only checks the shape of this, so it is copied here.
 */
class OffscreenCanvasFactory {
  #willReadFrequently: boolean;

  constructor({ enableHWA = false }: { enableHWA?: boolean } = {}) {
    this.#willReadFrequently = !enableHWA;
  }

  create(width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error("Invalid canvas size");
    const canvas = new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext("2d", { willReadFrequently: this.#willReadFrequently }) };
  }

  reset(held: { canvas: OffscreenCanvas | null }, width: number, height: number) {
    if (!held.canvas) throw new Error("Canvas is not specified");
    if (width <= 0 || height <= 0) throw new Error("Invalid canvas size");
    held.canvas.width = width;
    held.canvas.height = height;
  }

  destroy(held: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (!held.canvas) return;
    // Zeroing the size releases the memory now rather than whenever it is collected.
    held.canvas.width = 0;
    held.canvas.height = 0;
    held.canvas = null;
    held.context = null;
  }
}

/**
 * Start pdf.js's own worker and hand it over.
 *
 * Left to itself it will not start one from in here: it asks for `window.location`,
 * swallows the error, and quietly draws on this thread instead, which turns seconds
 * into minutes. One worker, reused, because it refuses more than one per port.
 */
function getWorker(pdfjs: PdfJs): InstanceType<PdfJs["PDFWorker"]> | null {
  if (worker || workerFailed) return worker;
  try {
    worker = new pdfjs.PDFWorker({
      // Typed as null-only, but this is the documented way to supply a worker.
      port: new Worker(WORKER_URL, { type: "module" }) as unknown as null,
    });
  } catch {
    // Some older browsers cannot start a worker from a worker. Slow beats refusing.
    workerFailed = true;
    worker = null;
  }
  return worker;
}
