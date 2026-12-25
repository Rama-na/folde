"use client";

import { useEffect } from "react";

/** When a screen breaks. Files are held in memory, so say plainly what that means. */
export default function ErrorScreen({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 py-16">
      <h1 className="display text-5xl">This page stopped working</h1>
      <p className="mt-4 text-soft">
        Your original files are untouched, and nothing was sent anywhere. Anything you had not saved yet will need to be made
        again.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="btn btn-go btn-big">
          Try again
        </button>
        {/* A full load on purpose: whatever broke is not carried into the next page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="btn btn-plain btn-big">
          Start over
        </a>
      </div>
    </main>
  );
}
