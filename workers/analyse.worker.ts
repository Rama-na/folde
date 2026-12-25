/// <reference lib="webworker" />
import { analyse } from "@/modules/tools/analyse";
import type { AnalysedFile } from "@/modules/tools/offer";

/**
 * What a file is, worked out away from the page.
 *
 * Counting a PDF's pages needs the whole PDF library. On the main thread that was
 * most of the script the home page downloaded, paid for by everyone, including the
 * people who had only opened it to look.
 */

export interface AnalyseRequest {
  id: string;
  name: string;
  file: Blob;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener("message", async (event: MessageEvent<AnalyseRequest>) => {
  const { id, name, file } = event.data;
  let facts: AnalysedFile;
  try {
    facts = await analyse({ id, name, bytes: new Uint8Array(await file.arrayBuffer()) });
  } catch {
    facts = { id, name, size: file.size, kind: "unknown" };
  }
  scope.postMessage(facts);
});
