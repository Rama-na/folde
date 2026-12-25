"use client";

import { ApiError, api, inWords } from "./account";
import { API_URL } from "./services";
import { SITE_URL } from "./site";
import { seal, open, sealedSize, type Opened } from "@/modules/links/seal";

/** Making a link: encrypted here, and only then sent. */
export { sealedSize };

export interface LinkRules {
  days: number;
  opens: number;
}
export type Step = { step: "sealing" | "sending"; share: number };

export async function makeLink(file: Blob, name: string, rules: LinkRules, onStep: (step: Step) => void, signal: AbortSignal): Promise<string> {
  onStep({ step: "sealing", share: 0 });
  // Asked first, so nobody waits for the encryption to be told their plan has run out.
  const { id } = await api<{ id: string }>("POST", "/v1/links", { bytes: sealedSize(file.size), ...rules });
  try {
    const sealed = await seal(file, name, (share) => onStep({ step: "sealing", share }));
    signal.throwIfAborted();
    await upload(`${API_URL}/v1/links/${id}/content`, sealed.bytes, (share) => onStep({ step: "sending", share }), signal);
    // The page this is on, so that a copy running somewhere else makes links to itself.
    return `${typeof location === "undefined" ? SITE_URL : location.origin}/s/#${id}.${sealed.key}`;
  } catch (error) {
    void api("DELETE", `/v1/links/${id}`).catch(() => undefined);
    throw error;
  }
}

function upload(url: string, body: Blob, onProgress: (share: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const stop = (): void => request.abort();
    signal.addEventListener("abort", stop);
    request.upload.onprogress = (event) => onProgress(Math.min(1, event.loaded / body.size));
    request.onloadend = () => signal.removeEventListener("abort", stop);
    request.onload = () => (request.status < 300 ? resolve() : reject(new ApiError(request.status, "Our server did not take the file. Nothing was kept. Try again.")));
    request.onerror = () => reject(new ApiError(0, "The connection dropped before the file had gone. Nothing was kept. Try again."));
    request.onabort = () => reject(new DOMException("stopped", "AbortError"));
    request.open("PUT", url);
    request.withCredentials = true;
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.send(body);
  });
}

/** What a link says about itself before it is opened. The key is not sent. */
export interface LinkFacts {
  bytes: number;
  expires: number;
  left: number;
}
export function readLink(hash: string): { id: string; key: string } | null {
  const [, id, key] = /^#([0-9a-f]{32})\.([\w-]{43})$/.exec(hash) ?? [];
  return id && key ? { id, key } : null;
}
export const linkFacts = (id: string): Promise<LinkFacts> => api<LinkFacts>("GET", `/v1/links/${id}/public`);

export async function openLink(id: string, key: string, onProgress: (share: number) => void): Promise<Opened> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/v1/links/${id}/open`, { method: "POST" });
  } catch {
    throw new ApiError(0, "The file could not be fetched. Check your connection and try again.");
  }
  if (!response.ok || !response.body) {
    const said = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(response.status, said?.message ?? "The file could not be fetched. Try again in a minute.");
  }
  const total = Number(response.headers.get("Content-Length")) || 0;
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  try {
    const reader = response.body.getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      pieces.push(next.value);
      got += next.value.length;
      if (total) onProgress(got / total);
    }
  } catch {
    throw new ApiError(0, "The connection dropped partway. Try again.");
  }
  try {
    return await open(new Blob(pieces), key);
  } catch {
    throw new ApiError(422, "This file does not match its link, so it was not opened. The link may be missing its last few characters. Copy it again in full.");
  }
}
export { inWords };
