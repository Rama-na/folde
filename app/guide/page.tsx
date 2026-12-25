import type { Metadata } from "next";
import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { Page } from "@/components/Page";
import { JOB_GUIDES, PORTAL_GUIDES, type Guide } from "@/lib/guides";
import { sharing } from "@/lib/sharing";

export const metadata: Metadata = {
  title: "Form rules and how-tos",
  description: "What each exam form accepts for a photo, signature and certificate, checked against its own notice, and how to do every job here.",
  ...sharing("/guide/", "guide"),
};

export default function Guides() {
  return (
    <Page wide>
      <h1>Every form, and every job</h1>
      <p className="text-soft">Rules are here only when they were checked against the form&rsquo;s own notice.</p>
      <div className="grid gap-x-16 lg:grid-cols-2">
        <List heading="What each form accepts" guides={PORTAL_GUIDES} />
        <List heading="What you can do here" guides={JOB_GUIDES} />
      </div>
    </Page>
  );
}

function List({ heading, guides }: { heading: string; guides: readonly Guide[] }) {
  return (
    <section>
      <h2>{heading}</h2>
      <ul className="rows !mt-3 !list-none !p-0">
        {guides.map((guide) => (
          <li key={guide.slug} className="!mt-0">
            <Link href={`/guide/${guide.slug}/`} className="row-btn !no-underline">
              <span className="flex-1">{guide.heading}</span>
              <CaretRight size={16} weight="bold" className="text-soft" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
