import Link from "next/link";
import { BRAND } from "@/lib/brand";

const LINKS = [
  ["/guide/", "Form rules"],
  ["/legal/privacy/", "Privacy"],
  ["/legal/terms/", "Terms"],
  ["/legal/refunds/", "Refunds"],
] as const;

/** A page of words: rules for a form, or the small print. */
export function Page({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="mx-auto max-w-[1360px] px-5 lg:px-10">
      <header className="flex h-16 items-center justify-between lg:h-20">
        <Link href="/" className="wordmark -ml-1 inline-flex min-h-[44px] items-center rounded-control px-1">
          {BRAND.name}
        </Link>
        <Link href="/" className="btn btn-plain !min-h-[44px]">
          Open the app
        </Link>
      </header>
      <main className={`prose pt-6 pb-16 lg:pt-12 ${wide ? "" : "max-w-[680px]"}`}>{children}</main>
      <footer className="border-t border-line py-6">
        <nav aria-label="Other pages">
          <ul className="-mx-2 flex flex-wrap gap-x-3">
            {LINKS.map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="inline-flex min-h-[44px] items-center px-2 font-medium text-soft hover:text-ink">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </footer>
    </div>
  );
}
