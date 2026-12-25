"use client";

import { useEffect } from "react";

/** When a screen breaks. Files are held in memory, so say plainly what that means. */
export default function ErrorScreen({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">This page stopped working</h1>
      <p className="mt-3 leading-relaxed text-ink-soft">
        Your original files are untouched, and nothing was sent anywhere. Anything you had not
        saved yet will need to be made again.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-[44px] items-center rounded-[12px] bg-accent px-5 font-medium text-accent-ink"
        >
          Try again
        </button>
        {/* A full load on purpose: whatever broke is not carried into the next page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="inline-flex min-h-[44px] items-center px-2 font-medium text-accent">
          Start over
        </a>
      </div>
    </main>
  );
}
