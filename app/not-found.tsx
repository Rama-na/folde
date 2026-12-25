import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">There is no page here</h1>
      <p className="mt-3 leading-relaxed text-ink-soft">
        The address may be mistyped, or the page may have moved.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-[44px] items-center self-start rounded-[12px] bg-accent px-5 font-medium text-accent-ink"
      >
        Fit files to a limit
      </Link>
    </main>
  );
}
