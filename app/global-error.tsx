"use client";

/** The last resort, for when even the page frame could not be drawn. No styles to rely on. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "4rem 1.25rem" }}>
        <main style={{ maxWidth: "34rem", margin: "0 auto", lineHeight: 1.6 }}>
          <h1 style={{ fontSize: "1.5rem" }}>This page stopped working</h1>
          <p>Your original files are untouched, and nothing was sent anywhere.</p>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 1.25rem", fontSize: "1rem" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
