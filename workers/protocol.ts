import type { FileKind } from "@/lib/file-type";
import type { Requirement } from "@/lib/presets";
import type { Check, Edit } from "@/modules/prepare/types";
import type { Rung } from "@/modules/shrink/types";

/**
 * The contract between the page and the worker.
 *
 * Kept in its own module so both sides import the same types and a change to the
 * message shape cannot compile on one side and not the other.
 */

/** What to do with one file. */
export type FileTask =
  /** Already small enough to travel as it is. */
  | { kind: "leave" }
  /** An email attachment: get under this many bytes. */
  | { kind: "fit"; target: number }
  /** A form: meet every rule it has. */
  | {
      kind: "meet";
      rule: Requirement;
      edit?: Edit;
      /** The form asks for this name, so it is not to be touched. */
      named?: boolean;
    };

export interface WorkerFile {
  id: string;
  name: string;
  /**
   * The file itself, not its bytes. Passing one costs nothing, so the worker can read
   * them one at a time and forty scans never have to fit in memory together.
   */
  file: Blob;
  task: FileTask;
}

export interface WorkerRequest {
  type: "shrink";
  files: WorkerFile[];
  /**
   * The largest a single attachment can be, for a mail job.
   *
   * Null for a form, which is how the worker knows not to divide anything: a form
   * asking for one document is not helped by three.
   */
  splitBelow: number | null;
}

export interface FileOutcome {
  id: string;
  name: string;
  originalSize: number;
  /** Measured length of the file below. Never an estimate. */
  size: number;
  /** A Blob, so a phone can keep finished files on disk and not in memory. */
  file: Blob;
  kind: FileKind;
  rung: Rung;
  ok: boolean;
  textPreserved: boolean;
  shortfall?: string;
  /** The receipt: every rule, read back from the finished file. */
  checks: Check[];
  /** Anything that changed and cannot be seen by looking at the file. */
  notes: string[];
  /**
   * Set when this outcome is one piece of a document that had to be divided to
   * travel at all. The user has to be told this happened — they are about to send
   * somebody three files where they chose one.
   */
  split?: {
    /** The name of the document these pieces came from. */
    source: string;
    part: number;
    of: number;
    fromPage: number;
    toPage: number;
  };
}

export type WorkerResponse =
  | {
      type: "progress";
      /** Files finished so far, out of the total. */
      done: number;
      total: number;
      /** The file being worked on right now, for the status line. */
      current: string;
    }
  | { type: "file"; outcome: FileOutcome }
  | { type: "done" };
