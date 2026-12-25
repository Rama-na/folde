import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 py-16">
      <p aria-hidden className="figure text-[9rem] lg:text-[13rem]">
        404
      </p>
      <span aria-hidden className="ruled mt-4 h-12" />
      <h1 className="title mt-8">There is no page here</h1>
      <p className="mt-2 text-soft">The address may be mistyped, or the page may have moved.</p>
      <Link href="/" className="btn btn-go btn-big mt-8 self-stretch sm:self-start">
        Fit files to a limit
      </Link>
    </main>
  );
}
