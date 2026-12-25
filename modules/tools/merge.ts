import { assemble, type Take } from "@/modules/pdf/assemble";
import { detectType, isImage } from "@/lib/file-type";
import { imagesToPdf } from "./images";
import { open } from "./pages";
import { produced, refused, type ToolResult } from "./types";

export interface MergeInput {
  name: string;
  bytes: Uint8Array;
}

/**
 * Several PDFs and photos into one PDF, in the order given. A photo gets an A4 page.
 *
 * The order is the caller's and is never sorted here. "Merge these four" almost
 * always means "in the order I have just spent a minute arranging them", and a tool
 * that quietly alphabetises a scanned contract has broken the document.
 *
 * One unreadable file does not cost the rest — the same rule the worker follows for
 * a batch. It is named, skipped, and reported, because a merge that silently drops
 * page 40 of 42 is the failure this whole product exists to make impossible.
 */
export async function mergePdfs(
  inputs: readonly MergeInput[],
): Promise<ToolResult & { skipped?: { name: string; reason: string }[] }> {
  if (inputs.length < 2) {
    return refused("Joining needs at least two files.");
  }

  const takes: Take[] = [];
  const skipped: { name: string; reason: string }[] = [];
  let merged = 0;

  for (const input of inputs) {
    const opened = await openEither(input);
    if (!opened.ok) {
      skipped.push({ name: input.name, reason: opened.reason });
      continue;
    }
    for (const page of opened.doc.getPageIndices()) takes.push({ doc: opened.doc, page });
    merged += 1;
  }

  if (merged === 0) {
    return {
      ...refused(
        skipped.length === 1
          ? skipped[0].reason
          : "None of these files could be opened.",
      ),
      skipped,
    };
  }
  if (merged === 1) {
    return {
      ...refused(
        "Only one of these could be opened, so there is nothing to merge it with.",
      ),
      skipped,
    };
  }

  const { bytes, notes } = await assemble(takes);
  return {
    ...produced(bytes, notes),
    ...(skipped.length > 0 ? { skipped } : {}),
  };
}

async function openEither(input: MergeInput): ReturnType<typeof open> {
  if (!isImage(detectType(input.bytes).kind)) return open(input.bytes);
  const page = await imagesToPdf([input], "a4");
  return page.ok ? open(page.bytes) : page;
}
