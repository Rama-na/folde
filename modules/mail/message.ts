/**
 * An email, written on the device.
 *
 * The finished message is what a mail server weighs, so it is built in full and measured
 * before anybody is asked to send it. Nothing here touches the network.
 */
export interface Draft {
  to: readonly string[];
  subject: string;
  text: string;
  files: readonly { name: string; file: Blob }[];
}

const LINE = 76;
/** A multiple of both 57 (one line of base64) and 3, so pieces join without padding. */
const PIECE = 57 * 3 * 4_096;

export async function buildMessage(draft: Draft): Promise<Blob> {
  const boundary = `part-${crypto.randomUUID()}`;
  const pieces: (string | Blob)[] = [
    `To: ${draft.to.map(plain).join(", ")}\r\n`,
    `Subject: ${encodeHeader(plain(draft.subject))}\r\n`,
    // The same on every copy, so that if a browser repeats itself, mail programs can tell.
    `Message-ID: <${crypto.randomUUID()}@${globalThis.location?.hostname ?? "localhost"}>\r\n`,
    "MIME-Version: 1.0\r\n",
    `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n`,
    `--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n`,
    wrap(toBase64(new TextEncoder().encode(draft.text.replace(/\r?\n/g, "\r\n")))),
  ];
  for (const { name, file } of draft.files) {
    pieces.push(
      `\r\n--${boundary}\r\nContent-Type: ${mimeType(name)}\r\nContent-Transfer-Encoding: base64\r\n` +
        `Content-Disposition: attachment; ${encodeFilename(plain(name))}\r\n\r\n`,
    );
    for (let at = 0; at < file.size; at += PIECE) {
      const bytes = new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer());
      // One Blob a piece, so the browser may keep forty megabytes somewhere other than here.
      pieces.push(new Blob([wrap(toBase64(bytes)), at + PIECE < file.size ? "\r\n" : ""]));
    }
  }
  pieces.push(`\r\n--${boundary}--\r\n`);
  return new Blob(pieces, { type: "message/rfc822" });
}

/** The same message inside the JSON that Gmail's ordinary send address takes. */
export async function asGmailRequest(message: Blob): Promise<Blob> {
  const pieces: (string | Blob)[] = ['{"raw":"'];
  for (let at = 0; at < message.size; at += PIECE) {
    const text = toBase64(new Uint8Array(await message.slice(at, at + PIECE).arrayBuffer()));
    pieces.push(new Blob([text.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")]));
  }
  pieces.push('"}');
  return new Blob(pieces, { type: "application/json" });
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32_768) binary += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return btoa(binary);
}

const wrap = (text: string): string => text.match(new RegExp(`.{1,${LINE}}`, "g"))?.join("\r\n") ?? "";

/** A line break inside a header would let its value start another header. */
const plain = (text: string): string => text.replace(/[\r\n\0]+/g, " ").trim();

/** RFC 2047, in words short enough for a header line. */
function encodeHeader(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const words: string[] = [];
  let word = "";
  const encoder = new TextEncoder();
  for (const character of text) {
    if (encoder.encode(word + character).length > 45) {
      words.push(word);
      word = "";
    }
    word += character;
  }
  words.push(word);
  return words.map((part) => `=?UTF-8?B?${toBase64(encoder.encode(part))}?=`).join("\r\n ");
}

/** The name twice: once for old software, and once exactly (RFC 2231). */
function encodeFilename(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  if (ascii === name) return `filename="${ascii}"`;
  const exact = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `filename="${ascii}"; filename*=UTF-8''${exact}`;
}

function mimeType(name: string): string {
  const types: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", zip: "application/zip", txt: "text/plain" };
  return types[/\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? ""] ?? "application/octet-stream";
}

/** Addresses as somebody types them, and the ones that are not addresses. */
export function readAddresses(typed: string): { good: string[]; bad: string[] } {
  const all = [...new Set(typed.split(/[\s,;]+/).map((part) => part.replace(/^<|>$/g, "")).filter(Boolean))];
  const looksRight = (text: string): boolean => /^[^\s@<>"(),:;[\]\\]+@[^\s@.]+(\.[^\s@.]+)+$/.test(text);
  return { good: all.filter(looksRight), bad: all.filter((text) => !looksRight(text)) };
}
