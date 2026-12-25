import { asGmailRequest } from "./message";
import type { Delivery, Transport } from "./send";

/**
 * Gmail's own send address, called from the browser. The documents go from this device to
 * Google and nowhere else.
 *
 * Not the `/upload` address, which the documentation points to for attachments. That one
 * takes the bytes from a browser and then answers without the header that lets a page
 * read the answer, so nobody could be told whether their email went. Tried from Chromium
 * on 2026-12-25; docs/BUILD_STATE.md has the results.
 */
export const GMAIL_SEND = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";

/** What an answer from Gmail means for the one question that matters: did it go? */
export function readAnswer(status: number, body: string): Delivery {
  if (status >= 200 && status < 300) return { result: "sent" };
  if (status === 401) return { result: "failed", stop: true, reason: "The permission from Google ran out. Send again to renew it." };
  if (status === 429 || (status === 403 && /rateLimit|quota|limitExceeded/i.test(body))) {
    return { result: "failed", stop: true, reason: "Gmail has a limit on how much you can send, and this account has reached it. Try again later." };
  }
  if (status === 403) return { result: "failed", stop: true, reason: "Google did not allow sending from this account. Send again and tick the box that lets you send email." };
  if (status === 413) return { result: "failed", reason: "Gmail says this email is too large to send this way. Use a smaller email limit." };
  if (status === 400) return { result: "failed", reason: "Gmail did not accept this email. Check the address it is going to." };
  // It may have been delivered before whatever went wrong went wrong.
  return { result: "unknown" };
}

/** How the bytes get there. See `canStream` for why there are two. */
type Carry = (body: Blob, token: string, onProgress: (share: number) => void, signal: AbortSignal) => Promise<Delivery>;

const DROPPED = "The connection dropped before this email had gone.";
const QUIET = "The connection went quiet before this email had gone.";
const STOPPED = "Stopped before it was sent.";
const PATIENCE = 120_000;
const CHUNK = 65_536;

export function gmailTransport(token: () => string): Transport {
  return {
    async deliver(message, onProgress, signal) {
      const body = await asGmailRequest(message);
      const carry = (await canStream()) ? asStream : asWhole;
      return carry(body, token(), onProgress, signal);
    },
  };
}

let streaming: Promise<boolean> | null = null;

/**
 * Whether this browser can send a body that it reads only once.
 *
 * It matters more than it looks. When a connection dies after a request has gone out and
 * before the answer, Chrome sends the whole request again without telling the page. For
 * an email that is a second copy, reported as one success. It cannot do that with a
 * stream, because there is nothing left to read again: the page hears that it failed.
 *
 * It needs HTTP/2 the whole way, which some office networks take apart, so it is tried
 * once with an empty request that Gmail refuses.
 */
export function canStream(): Promise<boolean> {
  streaming ??= (async () => {
    let read = false;
    try {
      const { headers } = new Request(GMAIL_SEND, {
        method: "POST",
        body: new ReadableStream(),
        get duplex() {
          read = true;
          return "half";
        },
      } as RequestInit);
      // A browser that does not know about streams turns one into the word "[object".
      if (!read || headers.has("Content-Type")) return false;
      await fetch(GMAIL_SEND, { method: "POST", body: new Blob(["{}"]).stream(), duplex: "half", headers: { "Content-Type": "application/json" } } as RequestInit);
      return true;
    } catch {
      streaming = null;
      return false;
    }
  })();
  return streaming;
}

const asStream: Carry = async (body, token, onProgress, signal) => {
  const stop = new AbortController();
  const abort = (): void => stop.abort();
  let read = 0;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const listen = (): void => {
    clearTimeout(quiet);
    quiet = setTimeout(abort, PATIENCE);
  };
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const piece = new Uint8Array(await body.slice(read, read + CHUNK).arrayBuffer());
        read += piece.length;
        controller.enqueue(piece);
        onProgress(read / body.size);
        listen();
        if (read >= body.size) controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  signal.addEventListener("abort", abort);
  listen();
  try {
    const response = await fetch(GMAIL_SEND, {
      method: "POST",
      body: stream,
      duplex: "half",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      signal: stop.signal,
    } as RequestInit);
    return readAnswer(response.status, await response.text().catch(() => ""));
  } catch {
    // Google cannot act on a message it has only part of.
    if (read >= body.size) return { result: "unknown" };
    return { result: "failed", reason: signal.aborted ? STOPPED : stop.signal.aborted ? QUIET : DROPPED };
  } finally {
    clearTimeout(quiet);
    signal.removeEventListener("abort", abort);
  }
};

const asWhole: Carry = (body, token, onProgress, signal) =>
  new Promise((resolve) => {
    const request = new XMLHttpRequest();
    let left = 0;
    let quiet: ReturnType<typeof setTimeout>;
    const listen = (): void => {
      clearTimeout(quiet);
      quiet = setTimeout(() => request.abort(), PATIENCE);
    };
    const stop = (): void => request.abort();
    const lost = (reason: string): void => {
      clearTimeout(quiet);
      signal.removeEventListener("abort", stop);
      resolve(left < body.size ? { result: "failed", reason } : { result: "unknown" });
    };
    request.upload.onprogress = (event) => {
      left = event.loaded;
      onProgress(Math.min(1, event.loaded / body.size));
      listen();
    };
    request.onload = () => {
      clearTimeout(quiet);
      signal.removeEventListener("abort", stop);
      resolve(readAnswer(request.status, request.responseText));
    };
    request.onerror = () => lost(DROPPED);
    request.onabort = () => lost(signal.aborted ? STOPPED : QUIET);
    signal.addEventListener("abort", stop);
    request.open("POST", GMAIL_SEND);
    request.setRequestHeader("Authorization", `Bearer ${token}`);
    request.setRequestHeader("Content-Type", "application/json");
    listen();
    request.send(body);
  });
