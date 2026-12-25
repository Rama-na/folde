/**
 * Encrypting a file so that only somebody with the link can open it.
 *
 * AES-256-GCM with a key made here for this one file. The file is sealed a megabyte at a
 * time, so a phone never holds two copies of it, and each piece carries its place and
 * whether it is the last. Pieces moved, repeated or cut off the end do not open.
 *
 *   salt (8 bytes) | sealed header | sealed piece | sealed piece | ...
 *
 * The header holds the name and type, encrypted like everything else, so the server
 * learns the size and nothing more.
 */
const PIECE = 1_048_576;
const TAG = 16;
const SALT = 8;
const HEADER = 1_024;

export interface Sealed {
  bytes: Blob;
  /** For the part of the link after the `#`. Never sent to a server. */
  key: string;
}
export interface Opened {
  name: string;
  file: Blob;
}

/** What a file will weigh once sealed, known before the work is done. */
export const sealedSize = (size: number): number => SALT + HEADER + TAG + size + Math.max(1, Math.ceil(size / PIECE)) * TAG;

export async function seal(file: Blob, name: string, onProgress: (share: number) => void = () => undefined): Promise<Sealed> {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const salt = crypto.getRandomValues(new Uint8Array(SALT));
  const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["encrypt"]);
  const count = Math.max(1, Math.ceil(file.size / PIECE));
  const out: BlobPart[] = [salt, await crypto.subtle.encrypt(rule(salt, 0, false), key, header(name, file))];
  for (let i = 0; i < count; i++) {
    const piece = await file.slice(i * PIECE, (i + 1) * PIECE).arrayBuffer();
    out.push(new Blob([await crypto.subtle.encrypt(rule(salt, i + 1, i === count - 1), key, piece)]));
    onProgress((i + 1) / count);
  }
  return { bytes: new Blob(out), key: toText(secret) };
}

/** Throws if the key is wrong or a single byte has changed. */
export async function open(sealed: Blob, keyText: string): Promise<Opened> {
  const key = await crypto.subtle.importKey("raw", fromText(keyText), "AES-GCM", false, ["decrypt"]);
  const salt = new Uint8Array(await sealed.slice(0, SALT).arrayBuffer());
  const start = SALT + HEADER + TAG;
  const head = new Uint8Array(await crypto.subtle.decrypt(rule(salt, 0, false), key, await sealed.slice(SALT, start).arrayBuffer()));
  const { name, type } = JSON.parse(new TextDecoder().decode(head).trimEnd()) as { name: string; type: string };
  const count = Math.max(1, Math.ceil((sealed.size - start) / (PIECE + TAG)));
  const out: BlobPart[] = [];
  for (let i = 0; i < count; i++) {
    const at = start + i * (PIECE + TAG);
    const piece = await sealed.slice(at, at + PIECE + TAG).arrayBuffer();
    out.push(new Blob([await crypto.subtle.decrypt(rule(salt, i + 1, i === count - 1), key, piece)]));
  }
  return { name, file: new Blob(out, { type }) };
}

/** A different number used once for every piece, and the piece's place bound into it. */
function rule(salt: Uint8Array, index: number, last: boolean): AesGcmParams {
  const iv = new Uint8Array(12);
  iv.set(salt);
  new DataView(iv.buffer).setUint32(SALT, index);
  return { name: "AES-GCM", iv, additionalData: new Uint8Array([last ? 1 : 0]) };
}

/** Always the same length, so the length of a name gives nothing away. */
function header(name: string, file: Blob): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  let short = name;
  let text = "";
  do {
    text = JSON.stringify({ name: short, type: file.type || "application/octet-stream" });
    short = short.slice(0, Math.floor(short.length * 0.3)) + short.slice(Math.ceil(short.length * 0.4));
  } while (encoder.encode(text).length > HEADER);
  const out = new Uint8Array(HEADER).fill(32);
  out.set(encoder.encode(text));
  return out;
}

function toText(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function fromText(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
