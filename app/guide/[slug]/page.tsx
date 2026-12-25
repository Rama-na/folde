import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuideStart } from "@/components/GuideStart";
import { Page } from "@/components/Page";
import { BRAND } from "@/lib/brand";
import { GUIDES, guideBySlug, type Guide } from "@/lib/guides";
import type { Portal, Profile } from "@/lib/presets";
import { sharing } from "@/lib/sharing";
import { describeRequirement } from "@/modules/prepare/check";

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;
export const generateStaticParams = (): { slug: string }[] => GUIDES.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = guideBySlug((await params).slug);
  if (!guide) return {};
  return { title: guide.title, description: guide.description, ...sharing(`/guide/${guide.slug}/`, guide.slug) };
}

export default async function GuidePage({ params }: Props) {
  const guide = guideBySlug((await params).slug);
  if (!guide) notFound();
  return (
    <Page wide>
      <div className="lg:grid lg:grid-cols-[minmax(0,680px)_360px] lg:justify-between lg:gap-16">
        <article>
          <h1>{guide.heading}</h1>
          <p className="max-w-prose text-lg text-soft">{guide.lead}</p>
          <div className="mt-6 lg:hidden">
            <Begin guide={guide} />
          </div>
          {guide.portal && <Rules portal={guide.portal} />}
          {guide.sections.map((section) => (
            <section key={section.heading}>
              <h2>{section.heading}</h2>
              {section.text?.map((text) => <p key={text}>{text}</p>)}
              {section.steps && (
                <ul>
                  {section.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          <More guide={guide} />
        </article>
        <aside className="hidden lg:block">
          <div className="sticky top-10 rounded-sheet bg-surface p-6">
            <p aria-hidden className="figure !mt-0 text-[clamp(2.75rem,5vw,4.5rem)]">
              {guide.figure}
            </p>
            <span aria-hidden className="ruled mt-5 mb-6 block h-8" />
            <Begin guide={guide} />
          </div>
        </aside>
      </div>
    </Page>
  );
}

function Begin({ guide }: { guide: Guide }) {
  return (
    <>
      <GuideStart start={guide.start} />
      <p className="small text-center text-soft">Done on your own device. Nothing is uploaded.</p>
    </>
  );
}

function Rules({ portal }: { portal: Portal }) {
  const sources = [...new Map(portal.items.map(({ source }) => [source.title, source])).values()];
  const quoted = sources.some(({ evidence }) => evidence === "quoted");
  const checked = new Date(`${portal.verified}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <section>
      <h2>What to upload</h2>
      <p className="text-soft">{portal.exam}</p>
      <ul className="rows !mt-3 !list-none !p-0">
        {portal.items.map((item) => (
          <Item key={item.id} item={item} />
        ))}
      </ul>
      {portal.note && <p>{portal.note}</p>}
      <p className="small text-soft">
        Checked on {checked} against{" "}
        {sources.map((source, i) => (
          <span key={source.title}>
            {i > 0 && " and "}
            <a href={source.url} rel="noopener">
              {source.title}
            </a>
          </span>
        ))}
        . {quoted && "The site would not open from where this was checked, so the figures come from a copy of the notice in search results. "}
        Rules change between exams. If your own notice says something else, follow the notice, and type its figures in on the first screen.{" "}
        {BRAND.name} is not connected with any exam body.
      </p>
    </section>
  );
}

function Item({ item }: { item: Profile }) {
  return (
    <li className="!mt-0 py-4">
      <h3 className="!mt-0">{item.label}</h3>
      <p className="!mt-1 tabular-nums">{describeRequirement(item.requirement)}</p>
      {item.advice && <p className="small !mt-1 text-soft">{item.advice}</p>}
    </li>
  );
}

/** Two or three others, chosen for being the next thing somebody here tends to need. */
function More({ guide }: { guide: Guide }) {
  const next = guide.portal ? ["join-pdf-and-photos", "pdf-under-200-kb", "pdf-password"] : ["photo-under-50-kb", "pdf-under-200-kb", "send-files-over-email-limit", "join-pdf-and-photos"];
  return (
    <section>
      <h2>Often needed next</h2>
      <ul className="!mt-2 !list-none !p-0">
        {next
          .filter((slug) => slug !== guide.slug)
          .slice(0, 3)
          .map((slug) => (
            <li key={slug} className="!mt-0">
              <Link href={`/guide/${slug}/`} className="inline-flex min-h-[44px] items-center">
                {guideBySlug(slug)?.heading}
              </Link>
            </li>
          ))}
      </ul>
    </section>
  );
}
