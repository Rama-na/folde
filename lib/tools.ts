import { isImage } from "@/lib/file-type";
import type { AnalysedFile, ToolId } from "@/modules/tools/offer";

/**
 * The tools, in the words a person would use for the job.
 *
 * Three short groups and not a grid. Picking one opens the file picker straight away,
 * so finding a tool never costs a screen of its own.
 */
export interface Tool {
  id: Exclude<ToolId, "fit">;
  label: string;
  detail: string;
  /** Heading once files are in. */
  title: string;
  /** The button that does it. */
  action: string;
  /** For the file picker. */
  accept: string;
  many: boolean;
  /** How the finished file is described among the others. */
  made: string;
}

const PDF = ".pdf,application/pdf";
const PHOTOS = "image/*,.heic,.heif";
export const ANY = `${PDF},${PHOTOS}`;

export const TOOLS: Record<Tool["id"], Tool> = {
  merge: {
    id: "merge",
    label: "Join files",
    detail: "PDFs and photos into one PDF",
    title: "Join files",
    action: "Join them",
    accept: ANY,
    many: true,
    made: "Joined",
  },
  organise: {
    id: "organise",
    label: "Arrange pages",
    detail: "Move, turn or remove pages",
    title: "Arrange pages",
    action: "Make the new PDF",
    accept: PDF,
    many: false,
    made: "Rearranged",
  },
  extract: {
    id: "extract",
    label: "Keep some pages",
    detail: "A new PDF of only the pages you pick",
    title: "Keep some pages",
    action: "Keep them",
    accept: PDF,
    many: false,
    made: "Some of the pages",
  },
  "from-images": {
    id: "from-images",
    label: "Photos to PDF",
    detail: "One photo on each page",
    title: "Photos to PDF",
    action: "Make the PDF",
    accept: PHOTOS,
    many: true,
    made: "Made from photos",
  },
  "to-images": {
    id: "to-images",
    label: "PDF to photos",
    detail: "A JPG of every page",
    title: "PDF to photos",
    action: "Make the photos",
    accept: PDF,
    many: false,
    made: "From a PDF",
  },
  "to-word": {
    id: "to-word",
    label: "PDF to Word",
    detail: "The text, as a draft to edit",
    title: "PDF to Word",
    action: "Make the Word file",
    accept: PDF,
    many: false,
    made: "Word draft",
  },
  protect: {
    id: "protect",
    label: "Add a password",
    detail: "Nobody opens it without one",
    title: "Add a password",
    action: "Lock it",
    accept: PDF,
    many: true,
    made: "Locked",
  },
  unlock: {
    id: "unlock",
    label: "Remove a password",
    detail: "If you know what it is",
    title: "Remove a password",
    action: "Unlock it",
    accept: PDF,
    many: false,
    made: "Unlocked",
  },
};

export const GROUPS: readonly { name: string; tools: readonly Tool["id"][] }[] = [
  { name: "Arrange", tools: ["merge", "organise", "extract"] },
  { name: "Convert", tools: ["from-images", "to-images", "to-word"] },
  { name: "Lock", tools: ["protect", "unlock"] },
];

/** Whether a tool can do anything with this file, or null while it is still being read. */
export function usable(tool: Tool["id"], fact: AnalysedFile | undefined): boolean | null {
  if (!fact) return null;
  const pdf = fact.kind === "pdf" && !fact.locked;
  switch (tool) {
    case "merge":
      return pdf || isImage(fact.kind);
    case "from-images":
      return isImage(fact.kind);
    case "unlock":
      return Boolean(fact.locked);
    default:
      return pdf;
  }
}
