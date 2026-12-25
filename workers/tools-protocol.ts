import type { PageFit } from "@/modules/images/page";
import type { PagePlan } from "@/modules/tools/types";

/**
 * The contract between the page and the tools worker.
 *
 * A second worker rather than more messages on the first. The document worker exists
 * to run one long compression job and report its progress; the tools run short,
 * unrelated operations that must not queue behind a forty-file shrink. Keeping them
 * apart also keeps either protocol readable, which the first one stopped being the
 * moment it grew a second purpose.
 */

export interface ToolFile {
  name: string;
  /** The file itself, read by the worker only when it is needed. */
  file: Blob;
}

export type ToolOp =
  | { kind: "merge"; files: ToolFile[] }
  | { kind: "rebuild"; file: ToolFile; plan: PagePlan[] }
  | { kind: "extract"; file: ToolFile; ranges: string }
  | { kind: "images-to-pdf"; files: ToolFile[]; fit: PageFit }
  | { kind: "pdf-to-images"; file: ToolFile }
  | { kind: "protect"; files: ToolFile[]; password: string }
  | { kind: "unlock"; file: ToolFile; password: string }
  /** Small renders of every page, for the organise grid to show real pages. */
  | { kind: "thumbnails"; file: ToolFile };

export type ToolRequest = ToolOp;

export interface ToolOutput {
  name: string;
  bytes: ArrayBuffer;
  /** Measured length of `bytes`. Never an estimate. */
  size: number;
  /** What happened to anything that is not visible on the page. */
  notes?: string[];
}

export type ToolResponse =
  | {
      type: "progress";
      done: number;
      total: number;
      current: string;
    }
  /** Streamed rather than collected: a long document is hundreds of megabytes. */
  | { type: "output"; output: ToolOutput }
  | { type: "thumbnail"; page: number; of: number; bytes: ArrayBuffer }
  | {
      type: "done";
      /** Files that could not be used, named. Never silently dropped. */
      skipped?: { name: string; reason: string }[];
    }
  | { type: "error"; message: string };
