import type { PreviewReply, PreviewRequest } from "@/workers/preview.worker";
import { WorkerLink } from "./worker-link";

/**
 * A queue of pages to draw, one at a time, newest request first.
 *
 * Newest first because the page somebody just scrolled to matters more than the one
 * they scrolled past. The worker is let go after a quiet spell: on a phone the memory
 * is wanted by the compression that usually comes next.
 */

export interface Preview {
  image: Blob;
  width: number;
  height: number;
  /** How many pages the document has. 1 for a photo. */
  pages: number;
}

interface Waiting {
  request: PreviewRequest;
  settle(result: Preview | null): void;
}

const REST_AFTER_MS = 20_000;
const queue: Waiting[] = [];
let busy = false;
let rest: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;
let link: WorkerLink<PreviewRequest, PreviewReply> | null = null;

/** Null when the page cannot be drawn: damaged, locked, or not something with pages. */
export function drawPreview(
  file: Blob,
  key: string,
  page: number,
  width: number,
  signal?: AbortSignal,
): Promise<Preview | null> {
  return new Promise((resolve) => {
    const waiting: Waiting = {
      request: { id: nextId++, file, key, page, width: Math.round(width) },
      settle: resolve,
    };
    queue.push(waiting);
    signal?.addEventListener("abort", () => {
      const at = queue.indexOf(waiting);
      if (at !== -1) queue.splice(at, 1);
      resolve(null);
    });
    next();
  });
}

function next(): void {
  if (busy) return;
  const waiting = queue.pop();
  if (!waiting) {
    clearTimeout(rest);
    rest = setTimeout(() => link?.end(), REST_AFTER_MS);
    return;
  }
  clearTimeout(rest);
  busy = true;
  link ??= new WorkerLink(
    () => new Worker(new URL("../workers/preview.worker.ts", import.meta.url), { type: "module" }),
  );
  const done = (result: Preview | null): void => {
    busy = false;
    waiting.settle(result);
    next();
  };
  link.start(waiting.request, {
    message(reply) {
      link?.finish();
      done(reply.ok ? reply : null);
    },
    crashed: () => done(null),
    quiet(isQuiet) {
      if (!isQuiet) return;
      link?.end();
      done(null);
    },
  });
}
