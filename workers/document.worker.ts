/// <reference lib="webworker" />
import { leavePhoto, shrinkFile } from "@/modules/shrink";
import { browserCodec } from "@/modules/shrink/codec-browser";
import { rasterizePdf } from "@/modules/shrink/rasterize-browser";
import { outputName } from "@/lib/file-type";
import { pieceName, splitToFit } from "@/modules/split";
import { transferable } from "./transfer";
import type { FileOutcome, WorkerFile, WorkerRequest, WorkerResponse } from "./protocol";

/**
 * All the heavy lifting, off the main thread.
 *
 * Files are processed one at a time on purpose. Running them in parallel would
 * finish a small batch marginally sooner and put a mid-range phone into an
 * out-of-memory kill on a large one, losing work the user has already waited for.
 * Each is read only when its turn comes, for the same reason.
 *
 * There is no cancel message. Stopping a job ends the worker, because one that is
 * halfway through a large picture cannot hear anything until it has finished.
 */

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  void runJob(event.data);
});

async function runJob(request: WorkerRequest): Promise<void> {
  const { files } = request;
  const targets = new Map(request.targets);

  for (const [index, file] of files.entries()) {
    let last = "";
    const say = (stage?: string): void => {
      const current = stage ? `${file.name}: ${stage}` : file.name;
      // Posted only when the text actually changes. The picture rung reports once
      // per picture per pass, which would otherwise be hundreds of messages.
      if (current === last) return;
      last = current;
      post({ type: "progress", done: index, total: files.length, current });
    };
    say();

    // One unreadable file must not cost the other forty-one.
    try {
      await handle(file, targets.get(file.id) ?? null, request, say);
    } catch (err) {
      emit({
        id: file.id,
        name: file.name,
        originalSize: file.file.size,
        size: file.file.size,
        // Reading it may be what failed, so nothing is handed back but the reason.
        bytes: new ArrayBuffer(0),
        rung: "passthrough",
        ok: false,
        textPreserved: true,
        shortfall:
          err instanceof Error && err.message
            ? `This file could not be processed: ${err.message}`
            : "This file could not be processed.",
      });
    }
  }

  post({ type: "progress", done: files.length, total: files.length, current: "" });
  post({ type: "done" });
}

async function handle(
  file: WorkerFile,
  target: number | null,
  request: WorkerRequest,
  say: (stage?: string) => void,
): Promise<void> {
  const source = new Uint8Array(await file.file.arrayBuffer());

  // No target means this file is already small enough to carry as it is. A file that
  // already fits is never re-encoded; a photo only loses its hidden details.
  if (target === null) {
    const left = leavePhoto(source);
    emit({
      id: file.id,
      name: file.name,
      originalSize: source.length,
      size: left.bytes.length,
      bytes: transferable(left.bytes),
      rung: "passthrough",
      ok: true,
      textPreserved: true,
      notes: left.notes,
    });
    return;
  }

  const result = await shrinkFile(source, target, {
    codec: browserCodec,
    rasterizer: rasterizePdf,
    jpegOnly: request.jpegOnly,
    onStage: say,
  });

  // The ladder has been all the way down and this still will not travel alone.
  // Dividing it by page is the only thing left that is not "sorry", and it only
  // happens here: for email, for a PDF, after everything else.
  const { splitBelow = null } = request;
  if (splitBelow !== null && result.kind === "pdf" && result.size > splitBelow) {
    if (await emitPieces(file, source, result.size, splitBelow, say)) return;
  }

  emit({
    id: file.id,
    // "passthrough" is exactly the rung that does not re-encode, so it is exactly
    // the rung that must keep the source name.
    name: outputName(file.name, result.kind, result.rung === "passthrough"),
    originalSize: result.originalSize,
    size: result.size,
    bytes: transferable(result.bytes),
    rung: result.rung,
    ok: result.ok,
    textPreserved: result.textPreserved,
    shortfall: result.shortfall,
    notes: result.notes,
  });
}

/**
 * Divide one document and report the pieces as separate files.
 *
 * Returns false when there was nothing to divide, so the caller falls through and
 * reports the honest refusal it already had rather than swallowing it.
 *
 * Each piece becomes its own outcome, which is exactly what it is from here on: every
 * one of them is a whole PDF that opens by itself. Nothing downstream needs to know
 * they were once one file except the notice that tells the user they were.
 */
async function emitPieces(
  file: WorkerFile,
  source: Uint8Array,
  compressedSize: number,
  target: number,
  say: (stage?: string) => void,
): Promise<boolean> {
  const divided = await splitToFit(source, target, {
    codec: browserCodec,
    rasterizer: rasterizePdf,
    compressedSize,
    onPage: (page, of) => say(`dividing, page ${page} of ${of}`),
  });
  if (!divided.split || divided.pieces.length < 2) return false;

  for (const [index, piece] of divided.pieces.entries()) {
    emit({
      // A distinct id per piece: the packer treats these as separate attachments,
      // and two attachments sharing an id would silently collapse into one.
      id: `${file.id}~${index + 1}`,
      name: pieceName(file.name, piece),
      originalSize: source.length,
      size: piece.size,
      bytes: transferable(piece.bytes),
      rung: piece.textPreserved ? "downsample" : "rasterize",
      ok: piece.ok,
      textPreserved: piece.textPreserved,
      shortfall: piece.shortfall,
      split: {
        source: file.name,
        part: index + 1,
        of: divided.pieces.length,
        fromPage: piece.fromPage,
        toPage: piece.toPage,
      },
    });
  }
  return true;
}

function emit(outcome: FileOutcome): void {
  // Transferred rather than copied. A structured clone of every output would double
  // peak memory at exactly the worst moment.
  scope.postMessage({ type: "file", outcome } satisfies WorkerResponse, [outcome.bytes]);
}

function post(message: WorkerResponse): void {
  scope.postMessage(message);
}
