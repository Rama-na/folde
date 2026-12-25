import { detectType } from "@/lib/file-type";

/** Finished bytes as a file, labelled by what they are and not by what they were called. */
export function asBlob(bytes: Uint8Array, type = detectType(bytes).mime ?? "application/octet-stream"): Blob {
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
}
