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

export function gmailTransport(token: () => string): Transport {
  return {
    async deliver(message, onProgress, signal) {
      const body = await asGmailRequest(message);
      return new Promise<Delivery>((resolve) => {
        const request = new XMLHttpRequest();
        let left = 0;
        let quiet: ReturnType<typeof setTimeout>;
        const listen = (): void => {
          clearTimeout(quiet);
          quiet = setTimeout(() => request.abort(), 120_000);
        };
        const lost = (reason: string): void => {
          clearTimeout(quiet);
          signal.removeEventListener("abort", stop);
          // Google cannot act on a message it has only part of.
          resolve(left < body.size ? { result: "failed", reason } : { result: "unknown" });
        };
        const stop = (): void => request.abort();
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
        request.onerror = () => lost("The connection dropped before this email had gone.");
        request.onabort = () => lost(signal.aborted ? "Stopped before it was sent." : "The connection went quiet before this email had gone.");
        signal.addEventListener("abort", stop);
        request.open("POST", GMAIL_SEND);
        request.setRequestHeader("Authorization", `Bearer ${token()}`);
        request.setRequestHeader("Content-Type", "application/json");
        listen();
        request.send(body);
      });
    },
  };
}
