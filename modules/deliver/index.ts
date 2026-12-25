import { Zip, ZipPassThrough } from "fflate";
import type { Batch } from "@/modules/pack";

/**
 * Getting the finished files off the device.
 *
 * Nothing here uploads anything. Every path is local: a download, or a handover to
 * whatever the operating system's own share sheet offers. That is the whole of
 * delivery for now, and it is deliberately the whole of it — sending on the user's
 * behalf means their documents reaching a server, which is a promise to break
 * carefully and visibly rather than by default.
 */

export interface DeliverableFile {
  name: string;
  file: Blob;
}

/**
 * Bundle a batch into a single ZIP.
 *
 * Stored, not deflated. The contents are PDFs and JPEGs, which are already
 * compressed — deflating them again burns seconds of phone battery to save
 * approximately nothing, and it is also what the packer's size arithmetic assumes.
 */
export async function zipFiles(files: readonly DeliverableFile[]): Promise<Blob> {
  const parts: BlobPart[] = [];
  const finished = new Promise<void>((resolve, reject) => {
    const zip = new Zip((error, chunk, final) => {
      if (error) return reject(error);
      parts.push(chunk as Uint8Array<ArrayBuffer>);
      if (final) resolve();
    });
    void (async () => {
      for (const { name, file } of distinctNames(files)) {
        const entry = new ZipPassThrough(name);
        zip.add(entry);
        entry.push(new Uint8Array(await file.arrayBuffer()), true);
      }
      zip.end();
    })().catch(reject);
  });
  await finished;
  return new Blob(parts, { type: "application/zip" });
}

/**
 * The same files, with no two sharing a name.
 *
 * Two photos called `image.jpg` land in a downloads folder as `image.jpg` and
 * `image (1).jpg`, in whichever order the browser felt like, and in a ZIP the second
 * replaces the first. Naming them here means the names on the screen are the names of
 * the files.
 */
export function distinctNames<T extends { name: string }>(files: readonly T[]): T[] {
  const taken = new Set<string>();
  return files.map((file) => {
    const name = freeName(file.name, taken);
    taken.add(name.toLowerCase());
    return name === file.name ? file : { ...file, name };
  });
}

export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let n = 2;
  while (taken.has(`${stem} (${n})${ext}`.toLowerCase())) n++;
  return `${stem} (${n})${ext}`;
}

/** What a person typed, made safe to be a file name, with its ending kept. */
export function renamed(from: string, typed: string): string {
  const dot = from.lastIndexOf(".");
  const ext = dot > 0 ? from.slice(dot) : "";
  const stem = typed
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  const bare = ext && stem.toLowerCase().endsWith(ext.toLowerCase()) ? stem.slice(0, -ext.length).trim() : stem;
  return bare ? `${bare.slice(0, 120)}${ext}` : from;
}

/**
 * The name a batch's parts should carry.
 *
 * Numbered "01 of 04" rather than "part1", because the recipient's question is never
 * "which one is this" — it is "do I have all of them". The count belongs in every
 * filename so a glance at the attachment list answers it.
 */
export function batchFileName(
  batch: Batch,
  total: number,
  extension: string,
): string {
  const width = Math.max(2, String(total).length);
  const index = String(batch.index).padStart(width, "0");
  const of = String(total).padStart(width, "0");
  return `${index} of ${of}.${extension}`;
}

/**
 * A plain-text list of what is in each message.
 *
 * Included with the first batch so the recipient can check the set is complete
 * without opening anything. The anxiety this product exists to remove is not "is it
 * compressed" — it is "did all forty-two of them arrive".
 */
export function buildManifest(batches: readonly Batch[]): string {
  const total = batches.length;
  const fileCount = batches.reduce((n, b) => n + b.items.length, 0);

  const lines: string[] = [
    `${fileCount} file(s), sent in ${total} part(s).`,
    "",
  ];

  for (const batch of batches) {
    lines.push(
      `Part ${String(batch.index).padStart(2, "0")} of ${String(total).padStart(2, "0")}`,
    );
    for (const item of batch.items) lines.push(`    ${item.name}`);
    lines.push("");
  }

  lines.push("Each part is complete on its own. Nothing needs reassembling.");
  return lines.join("\n");
}

/**
 * Save a file to the user's device.
 *
 * The address is let go a minute later, not at once: Safari has not finished reading it
 * when the click returns, and letting go too early saves nothing and says nothing.
 */
export function downloadFile(file: DeliverableFile): void {
  const url = URL.createObjectURL(file.file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Save several files.
 *
 * Browsers throttle or silently drop rapid consecutive downloads, so these are
 * spaced out. It is slower than firing them all at once, and unlike firing them all
 * at once it actually delivers every file.
 */
export async function downloadAll(
  files: readonly DeliverableFile[],
  gapMs = 350,
): Promise<void> {
  for (const [i, file] of files.entries()) {
    downloadFile(file);
    if (i < files.length - 1) await delay(gapMs);
  }
}

/** Whether this device can hand files to its own share sheet. */
export function canShareFiles(files: readonly DeliverableFile[]): boolean {
  if (typeof navigator === "undefined" || !navigator.canShare) return false;
  return navigator.canShare({ files: files.map(toWebFile) });
}

/**
 * The same question, asked by name instead of by content.
 *
 * `navigator.canShare` decides on the count and the types, never the bytes. Asking
 * it with the real files means building a `File` per attachment, and a `Blob`
 * copies — so a render of three batches holding 40 MB copied 40 MB to find out
 * whether a button should be visible, every single render. Empty probes answer the
 * identical question for nothing.
 */
export function canShareNames(names: readonly string[]): boolean {
  if (typeof navigator === "undefined" || !navigator.canShare) return false;
  try {
    return navigator.canShare({
      files: names.map(
        (name) => new File([new Uint8Array(0)], name, { type: mimeFor(name) }),
      ),
    });
  } catch {
    return false;
  }
}

/**
 * Hand the files to the operating system's share sheet — Mail, Gmail, WhatsApp,
 * Drive, whatever the user actually has.
 *
 * This is the good path on a phone, and it is the only way to get an attachment
 * into a mail app without uploading it somewhere first. Returns false when the
 * device cannot do it, so the caller can fall back to a download rather than
 * leaving the user with nothing.
 */
export async function shareFiles(
  files: readonly DeliverableFile[],
  title: string,
): Promise<boolean> {
  if (!canShareFiles(files)) return false;
  try {
    await navigator.share({ files: files.map(toWebFile), title });
    return true;
  } catch (err) {
    // The user closing the share sheet is not a failure worth reporting.
    if ((err as Error)?.name === "AbortError") return true;
    return false;
  }
}

function toWebFile(file: DeliverableFile): File {
  return new File([file.file], file.name, {
    type: mimeFor(file.name),
  });
}

function mimeFor(name: string): string {
  const ext = name.toLowerCase().split(".").pop();
  switch (ext) {
    case "pdf":
      return "application/pdf";
    case "zip":
      return "application/zip";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "txt":
      return "text/plain";
    default:
      return "application/octet-stream";
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
