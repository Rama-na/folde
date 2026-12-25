/**
 * One worker, and what happens when it goes wrong.
 *
 * A worker can die without a word: the module fails to load, a phone takes its memory
 * back, a decoder faults. Nothing listened for that, so the screen sat on "0 of 1
 * done" for ever. Everything that can end a job is handled here, once, and each job
 * hears about exactly one ending.
 *
 * Cancelling ends the worker rather than asking it to stop. A worker halfway through
 * a large picture cannot hear a message until it has finished, which on a phone is
 * long enough to look like the button does nothing.
 */

export type LinkEnding = "finished" | "crashed";

export interface LinkHandlers<Out> {
  message(message: Out): void;
  /** The worker is gone. Whatever it had already sent is still good. */
  crashed(): void;
  /** Nothing has been heard for a while. It may still be working. */
  quiet(isQuiet: boolean): void;
}

/** Longer than any single step takes on a slow phone. */
export const QUIET_AFTER_MS = 45_000;

export class WorkerLink<In, Out> {
  private worker: Worker | null = null;
  private handlers: LinkHandlers<Out> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isQuiet = false;

  constructor(private readonly create: () => Worker) {}

  start(message: In, handlers: LinkHandlers<Out>, transfer: Transferable[] = []): void {
    if (this.handlers) this.end();
    this.handlers = handlers;
    this.listen();
    try {
      this.worker ??= this.open();
      this.worker.postMessage(message, transfer);
    } catch {
      this.crash();
    }
  }

  /** The job said it was done. The worker stays, warm, for the next one. */
  finish(): void {
    clearTimeout(this.timer);
    this.handlers = null;
    this.isQuiet = false;
  }

  /** Stop now, whatever it is doing. */
  end(): void {
    this.finish();
    this.worker?.terminate();
    this.worker = null;
  }

  private open(): Worker {
    const worker = this.create();
    worker.addEventListener("message", (event: MessageEvent<Out>) => {
      if (worker !== this.worker) return;
      this.listen();
      this.handlers?.message(event.data);
    });
    const died = (event: Event): void => {
      event.preventDefault();
      if (worker === this.worker) this.crash();
    };
    worker.addEventListener("error", died);
    worker.addEventListener("messageerror", died);
    return worker;
  }

  private crash(): void {
    const { handlers } = this;
    this.end();
    handlers?.crashed();
  }

  /** Restart the clock on how long it has been since anything was heard. */
  private listen(): void {
    clearTimeout(this.timer);
    if (this.isQuiet) {
      this.isQuiet = false;
      this.handlers?.quiet(false);
    }
    if (!this.handlers) return;
    this.timer = setTimeout(() => {
      this.isQuiet = true;
      this.handlers?.quiet(true);
    }, QUIET_AFTER_MS);
  }
}
