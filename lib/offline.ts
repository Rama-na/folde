"use client";

import { useEffect } from "react";

/**
 * Keeping the app, and never a document, on the device.
 *
 * `sw.js` is written by scripts/finish-static.ts and only exists in the static build. It
 * stores the site's own files so everything works with no connection after one visit.
 *
 * The manifest is added once the service worker is running, and not in the page itself.
 * It is what lets a phone share files to the installed app, and those have to be caught
 * on the device. Installed without the worker, a phone would post them to the server.
 */
export function useOffline(): void {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_OFFLINE !== "1" || !("serviceWorker" in navigator)) return;
    // Somebody who asked their phone to save data has not agreed to a megabyte in advance.
    const saver = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saver) return;
    const start = (): void => {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      void navigator.serviceWorker.ready.then(() => {
        if (document.querySelector('link[rel="manifest"]')) return;
        const link = document.createElement("link");
        link.rel = "manifest";
        link.href = "/manifest.webmanifest";
        document.head.append(link);
      });
    };
    if (document.readyState === "complete") {
      start();
      return;
    }
    addEventListener("load", start, { once: true });
    return () => removeEventListener("load", start);
  }, []);
}

/** Files another app shared to this one. The service worker held them in memory only. */
export async function takeShared(): Promise<File[]> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return [];
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve([]), 5_000);
    channel.port1.onmessage = (event: MessageEvent<unknown>) => {
      clearTimeout(timer);
      resolve(Array.isArray(event.data) ? event.data.filter((item): item is File => item instanceof File) : []);
    };
    worker.postMessage("take-shared", [channel.port2]);
  });
}
