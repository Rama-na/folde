/// <reference lib="webworker" />
import { renderPdfPages } from "@/modules/shrink/rasterize-browser";
import {
  extractPages,
  imagesToPdf,
  mergePdfs,
  pdfToImages,
  protectPdf,
  rebuildPdf,
  unlockPdf,
} from "@/modules/tools";
import { transferable } from "./transfer";
import type {
  ToolFile,
  ToolOp,
  ToolRequest,
  ToolResponse,
} from "./tools-protocol";

/**
 * The tools, off the main thread.
 *
 * Merging forty scanned documents, or rendering a hundred page thumbnails, is
 * seconds of solid work. On the main thread that is a frozen page and a cancel
 * button that cannot be pressed.
 *
 * Every operation here ends in exactly one `done` or one `error`, and anything it
 * could not use is named in the `done` rather than quietly missing.
 */

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener("message", (event: MessageEvent<ToolRequest>) => {
  void run(event.data);
});

async function run(op: ToolOp): Promise<void> {
  try {
    switch (op.kind) {
      case "merge": {
        post({
          type: "progress",
          done: 0,
          total: op.files.length,
          current: "Reading the documents",
        });
        const result = await mergePdfs(await readAll(op.files));
        if (!result.ok) return fail(result.reason);
        emit("Merged.pdf", result.bytes, result.notes);
        return finish(result.skipped);
      }

      case "rebuild": {
        const result = await rebuildPdf(await read(op.file), op.plan);
        if (!result.ok) return fail(result.reason);
        emit(suffixed(op.file.name, "rearranged"), result.bytes, result.notes);
        return finish();
      }

      case "extract": {
        const result = await extractPages(await read(op.file), op.ranges);
        if (!result.ok) return fail(result.reason);
        emit(suffixed(op.file.name, `pages ${op.ranges}`), result.bytes, result.notes);
        return finish();
      }

      case "images-to-pdf": {
        const result = await imagesToPdf(await readAll(op.files), op.fit);
        if (!result.ok) return fail(result.reason);
        emit("Photos.pdf", result.bytes);
        return finish(result.skipped);
      }

      case "pdf-to-images": {
        const result = await pdfToImages(
          await read(op.file),
          renderPdfPages,
          {
            baseName: op.file.name,
            onStart: (page, of) =>
              post({
                type: "progress",
                      done: page - 1,
                total: of,
                current: `Drawing page ${page} of ${of}`,
              }),
            onImage: (image) => emit(image.name, image.bytes),
          },
        );
        if (!result.ok) return fail(result.reason);
        return finish();
      }

      case "protect": {
        const skipped: { name: string; reason: string }[] = [];
        let made = 0;
        for (const [index, file] of op.files.entries()) {
          post({
            type: "progress",
              done: index,
            total: op.files.length,
            current: file.name,
          });
          const result = await protectPdf(await read(file), op.password);
          if (!result.ok) {
            skipped.push({ name: file.name, reason: result.reason });
            continue;
          }
          emit(suffixed(file.name, "locked"), result.bytes);
          made += 1;
        }
        if (made === 0) {
          return fail(
              skipped[0]?.reason ?? "None of these could be locked.",
          );
        }
        return finish(skipped);
      }

      case "unlock": {
        const result = await unlockPdf(await read(op.file), op.password);
        if (!result.ok) return fail(result.reason);
        emit(suffixed(op.file.name, "unlocked"), result.bytes);
        return finish();
      }

      case "thumbnails": {
        // Deliberately tiny. These exist so somebody can tell page 7 from page 8
        // while dragging them around, and a legible thumbnail at 36 DPI is a
        // hundredth of the memory of a legible page.
        await renderPdfPages(
          await read(op.file),
          { dpi: 36, quality: 0.6 },
          (rendered) => {
            post(
              {
                type: "thumbnail",
                      page: rendered.page,
                of: rendered.of,
                bytes: transferable(rendered.bytes),
              },
              true,
            );
          },
        );
        return finish();
      }
    }
  } catch (err) {
    fail(
        err instanceof Error && err.message
        ? err.message
        : "Something went wrong running this.",
    );
  }
}

async function read({ file }: ToolFile): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

async function readAll(files: readonly ToolFile[]) {
  return Promise.all(files.map(async (f) => ({ name: f.name, bytes: await read(f) })));
}

/**
 * "Statement.pdf" becomes "Statement (locked).pdf".
 *
 * The original name is kept whole so the file is still findable by the name the
 * person knows it by, and what happened to it is added rather than substituted.
 */
function suffixed(name: string, what: string): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem} (${what}).pdf`;
}

function emit(name: string, output: Uint8Array, notes?: string[]): void {
  const buffer = transferable(output);
  post(
    { type: "output", output: { name, bytes: buffer, size: buffer.byteLength, notes } },
    true,
  );
}

function finish(
  skipped?: { name: string; reason: string }[],
): void {
  post({
    type: "done",
    ...(skipped && skipped.length > 0 ? { skipped } : {}),
  });
}

function fail(message: string): void {
  post({ type: "error", message });
}

function post(message: ToolResponse, transfer = false): void {
  if (!transfer) {
    scope.postMessage(message);
    return;
  }
  const buffer =
    message.type === "output"
      ? message.output.bytes
      : message.type === "thumbnail"
        ? message.bytes
        : null;
  // Transferred rather than copied. A structured clone of every page of a long
  // document would double peak memory at exactly the wrong moment.
  scope.postMessage(message, buffer ? [buffer] : []);
}


