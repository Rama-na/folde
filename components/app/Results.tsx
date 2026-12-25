"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { ArrowsLeftRight, CaretDown, DownloadSimple, Export, PaperPlaneTilt, PencilSimple } from "@phosphor-icons/react";
import { formatBytes } from "@/lib/bytes";
import { useAccount } from "@/lib/account";
import { useFit, type Finished } from "@/lib/fit";
import { PAID, priceText } from "@/lib/plans";
import { useOutbox } from "@/lib/outbox";
import { GMAIL_SEND_MAX, MAIL_PRESETS } from "@/lib/presets";
import { go } from "@/lib/route";
import { services } from "@/lib/services";
import { useWorkspace } from "@/lib/workspace";
import {
  batchFileName,
  buildManifest,
  canShareNames,
  distinctNames,
  downloadAll,
  downloadFile,
  shareFiles,
  zipFiles,
  type DeliverableFile,
} from "@/modules/deliver";
import { planBatches, type Batch } from "@/modules/pack";
import { Figure } from "@/components/ui/Figure";
import { Gauge } from "@/components/ui/Gauge";
import { Paper } from "@/components/ui/Paper";
import { Receipt } from "@/components/ui/Receipt";
import { ActionBar, JobBar, JobLayout } from "./Bars";
import { OtherJobs } from "./Fit";
import { LinkButton } from "./LinkButton";
import { RenameSheet } from "./RenameSheet";
import { useStarter } from "./starter";

const Compare = dynamic(() => import("./Viewer").then((m) => m.Compare));

/** Everything on this screen was measured on the file that is about to be saved. */
export function Results() {
  const { asked, finished, again } = useFit();
  const [zip, setZip] = useState(false);
  if (!asked) return null;
  const good = finished.filter(({ outcome }) => outcome.ok);
  const bad = finished.filter(({ outcome }) => !outcome.ok);
  const leave = (): void => (asked.portal ? (again(), go(`apply/${asked.portal}`, { replace: true })) : again());

  return (
    <>
      <JobBar title={asked.title} onBack={leave} />
      {finished.length === 1 && asked.mode === "form" ? (
        <One item={finished[0]} />
      ) : (
        <JobLayout sideFirst side={<Summary good={good} bad={bad} zip={zip} />}>
          {bad.length > 0 && <Refused items={bad} />}
          <Divided items={finished} />
          {asked.mode === "mail" ? <Emails items={good} limit={asked.limit} zip={zip} setZip={setZip} /> : <FormFiles items={good} />}
          <After items={good} />
        </JobLayout>
      )}
    </>
  );
}

const deliverable = ({ outcome, doc }: Finished): DeliverableFile => ({
  name: doc?.name ?? outcome.name,
  file: outcome.file,
});

/* ------------------------------------------------------------- a single file */

function One({ item }: { item: Finished }) {
  const { outcome, rule } = item;
  const { asked } = useFit();
  const pages = useWorkspace().facts.get(item.source)?.pages;
  const limit = rule?.maxBytes ?? asked?.limit ?? outcome.size;
  const untouched = outcome.ok && outcome.rung === "passthrough";
  return (
    <JobLayout
      side={
        <>
          <Receipt checks={outcome.checks} />
          <Notes item={item} />
          <div className="lg:mt-8">{outcome.ok ? <SaveBar files={[deliverable(item)]} /> : <TryAgainBar item={item} />}</div>
          <After items={outcome.ok ? [item] : []} />
        </>
      }
    >
      <div className="flex items-end gap-5">
        <Paper
          file={outcome.ok ? outcome.file : (item.doc?.file ?? outcome.file)}
          id={`out-${outcome.id}-${outcome.size}`}
          width={96}
          alt={outcome.name}
          className="enter"
        />
        <div className="min-w-0 pb-1">
          {outcome.originalSize !== outcome.size && <p className="text-soft">Was {formatBytes(outcome.originalSize)}</p>}
          <p className={`text-xl font-bold ${outcome.ok ? "text-pass" : "text-miss"}`} role="status">
            {outcome.ok ? (untouched ? "Already fits" : "Fits") : "Does not fit"}
          </p>
        </div>
      </div>
      <p>
        <Figure bytes={outcome.size} className={`enter mt-7 [--max:10rem] lg:[--max:15rem] ${outcome.ok ? "text-pass" : "text-miss"}`} />
      </p>
      <div className="mt-6">
        <Gauge size={outcome.size} limit={limit} original={outcome.originalSize} ok={outcome.ok} />
      </div>
      {outcome.shortfall && (
        <p className="mt-6 max-w-prose font-medium">
          {outcome.shortfall}
          {(pages ?? 0) > 1 && ` It has ${pages} pages. With fewer it gets smaller, so keep only the ones the form asks for.`}
        </p>
      )}
      <Name item={item} />
    </JobLayout>
  );
}

function Name({ item }: { item: Finished }) {
  const [renaming, setRenaming] = useState(false);
  if (!item.doc || !item.outcome.ok) return null;
  return (
    <div className="mt-6 flex items-center gap-1 border-t border-line pt-2">
      <span className="min-w-0 truncate font-semibold">{item.doc.name}</span>
      <button type="button" className="icon-btn" aria-label={`Rename ${item.doc.name}`} onClick={() => setRenaming(true)}>
        <PencilSimple size={19} aria-hidden />
      </button>
      {renaming && <RenameSheet doc={item.doc} onClose={() => setRenaming(false)} />}
    </div>
  );
}

/** Anything that changed and cannot be seen by looking. */
function Notes({ item }: { item: Finished }) {
  const { outcome } = item;
  const notes = [
    ...(outcome.ok && !outcome.textPreserved && outcome.kind === "pdf"
      ? ["The pages were turned into pictures to get this small. They look the same, but the text can no longer be selected or searched."]
      : []),
    ...outcome.notes,
  ];
  if (notes.length === 0) return null;
  return (
    <ul className="small grid gap-2 border-t border-line pt-4 text-soft">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}

/* -------------------------------------------------------------- several files */

function Summary({ good, bad, zip }: { good: readonly Finished[]; bad: readonly Finished[]; zip: boolean }) {
  const { asked, finished } = useFit();
  const mail = asked?.mode === "mail";
  const before = finished.reduce((n, { outcome }) => (outcome.split && outcome.split.part > 1 ? n : n + outcome.originalSize), 0);
  const after = finished.reduce((n, { outcome }) => n + outcome.size, 0);
  const batches = useMemo(() => (mail && asked ? batchesFor(good, asked.limit, zip).batches : []), [asked, good, mail, zip]);
  const figure = mail ? batches.length : good.length;

  return (
    <section aria-label="Summary">
      <p role="status" className={`figure enter text-[8.5rem] lg:text-[11rem] ${good.length > 0 && bad.length === 0 ? "text-pass" : ""}`}>
        {figure}
        <span className="figure-unit">
          {mail ? (figure === 1 ? "email" : "emails") : bad.length > 0 ? `of ${finished.length} fit` : figure === 1 ? "file fits" : "files fit"}
        </span>
      </p>
      <p className="mt-4 text-soft">
        {before > after ? `${formatBytes(before)} became ${formatBytes(after)}.` : "Everything was small enough already, so nothing was re-encoded."}
        {mail && asked && ` Every email is under ${formatBytes(asked.limit)}, counted the way a mail server counts it.`}
      </p>
      <div className="lg:mt-8">
        {good.length === 0 ? (
          <TryAgainBar />
        ) : asked && batches.length > 0 && services.gmail ? (
          <SendBar items={good} batches={batches} zip={zip} limit={asked.limit} />
        ) : (
          // With several emails the way through is one at a time, and this is the other way.
          <SaveBar files={good.map(deliverable)} quiet={batches.length > 1} />
        )}
      </div>
    </section>
  );
}

function FormFiles({ items }: { items: readonly Finished[] }) {
  return (
    <ul className="rows" aria-label="Finished files">
      {items.map((item) => (
        <FormFile key={item.outcome.id} item={item} />
      ))}
    </ul>
  );
}

function FormFile({ item }: { item: Finished }) {
  const { outcome, doc, label, rule } = item;
  const [open, setOpen] = useState(Boolean(label));
  const [comparing, setComparing] = useState(false);
  const { asked } = useFit();
  const limit = rule?.maxBytes ?? asked?.limit ?? outcome.size;
  const original = useOriginal(item);
  return (
    <li className="py-4">
      <div className="flex items-center gap-4">
        <Paper file={outcome.file} id={`out-${outcome.id}-${outcome.size}`} width={52} alt="" className="max-h-18 flex-none" />
        <button type="button" className="min-w-0 flex-1 text-left" aria-expanded={open} onClick={() => setOpen((now) => !now)}>
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold">{label ?? doc?.name ?? outcome.name}</span>
            <CaretDown size={14} weight="bold" className={`flex-none text-soft transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </span>
          {label && <span className="small block truncate text-soft">{doc?.name ?? outcome.name}</span>}
          <span className="mt-1.5 grid grid-cols-[1fr_auto] items-center gap-3">
            <Gauge compact size={outcome.size} limit={limit} original={outcome.originalSize} ok={outcome.ok} />
            <span className="font-bold text-pass">{formatBytes(outcome.size)}</span>
          </span>
        </button>
        <button
          type="button"
          className="icon-btn bg-tape text-tape-ink"
          aria-label={`Save ${doc?.name ?? outcome.name}`}
          onClick={() => downloadFile(deliverable(item))}
        >
          <DownloadSimple size={20} weight="bold" aria-hidden />
        </button>
      </div>
      {open && (
        <div className="enter pt-3 pl-[68px]">
          <Receipt checks={outcome.checks} />
          <Notes item={item} />
          <Name item={item} />
          {original && outcome.rung !== "passthrough" && (
            <button type="button" className="link min-h-[44px]" onClick={() => setComparing(true)}>
              Compare with the original
            </button>
          )}
        </div>
      )}
      {comparing && original && <Compare before={original} after={outcome.file} name={doc?.name ?? outcome.name} onClose={() => setComparing(false)} />}
    </li>
  );
}

/** Too big and will not open are different troubles, and another limit only helps one of them. */
function Refused({ items }: { items: readonly Finished[] }) {
  const { facts } = useWorkspace();
  const shut = ({ source }: Finished): boolean => {
    const fact = facts.get(source);
    return fact !== undefined && (fact.locked || fact.kind === "unknown" || (fact.kind === "pdf" && !fact.pages));
  };
  const groups = [
    { items: items.filter((item) => !shut(item)), one: "file does not fit", many: "files do not fit" },
    { items: items.filter(shut), one: "file could not be opened", many: "files could not be opened" },
  ].filter((group) => group.items.length > 0);
  return (
    <section role="alert" className="mb-8 grid gap-7 rounded-control p-5 shadow-[inset_0_0_0_2px_var(--color-miss)]">
      {groups.map((group) => (
        <div key={group.one}>
          <h2 className="title text-miss">
            {group.items.length} {group.items.length === 1 ? group.one : group.many}
          </h2>
          <ul className="mt-3 grid gap-4">
            {group.items.map(({ outcome, label }) => (
              <li key={outcome.id}>
                <p className="font-semibold break-words">{label ? `${label}: ${outcome.name}` : outcome.name}</p>
                <p className="mt-0.5 text-soft">{outcome.shortfall}</p>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** A document that had to be divided to travel at all. They chose one file and have three. */
function Divided({ items }: { items: readonly Finished[] }) {
  const sources = new Map<string, { of: number; pages: number }>();
  for (const { outcome } of items) {
    if (!outcome.split) continue;
    const { source, of, toPage } = outcome.split;
    sources.set(source, { of, pages: Math.max(sources.get(source)?.pages ?? 0, toPage) });
  }
  if (sources.size === 0) return null;
  return (
    <section className="mb-8 rounded-control bg-sunk p-5">
      <h2 className="font-semibold">{sources.size === 1 ? "One document was" : `${sources.size} documents were`} divided</h2>
      {[...sources].map(([name, { of, pages }]) => (
        <p key={name} className="mt-1 text-soft">
          {name} was too big for one email even on its own, so its {pages} pages are now {of} separate PDFs.
        </p>
      ))}
      <p className="mt-1 text-soft">Each one opens by itself. Nobody has to join anything back together.</p>
    </section>
  );
}

/* --------------------------------------------------------------------- email */

const batchesFor = (items: readonly Finished[], cap: number, zip: boolean) =>
  planBatches(
    items.map(({ outcome, doc }) => ({ id: outcome.id, name: doc?.name ?? outcome.name, size: outcome.size })),
    { cap, zip },
  );

/** Exactly what goes in one email. */
async function attachmentsFor(items: readonly Finished[], batch: Batch, of: number, zip: boolean): Promise<DeliverableFile[]> {
  const files = distinctNames(
    batch.items.flatMap(({ id }) => {
      const item = items.find(({ outcome }) => outcome.id === id);
      return item ? [deliverable(item)] : [];
    }),
  );
  return zip ? [{ name: batchFileName(batch, of, "zip"), file: await zipFiles(files) }] : files;
}

function Emails({ items, limit, zip, setZip }: { items: readonly Finished[]; limit: number; zip: boolean; setZip: (zip: boolean) => void }) {
  const { batches, oversized } = useMemo(() => batchesFor(items, limit, zip), [items, limit, zip]);
  const { say } = useWorkspace();

  const attachments = (batch: Batch) => attachmentsFor(items, batch, batches.length, zip);
  const names = (batch: Batch): string[] =>
    zip ? [batchFileName(batch, batches.length, "zip")] : batch.items.map(({ name }) => name);

  return (
    <section aria-label="Emails">
      {oversized.length > 0 && (
        <p role="alert" className="mb-6 font-medium text-miss">
          {oversized.map(({ name }) => name).join(", ")} {oversized.length === 1 ? "is" : "are"} still too big to send even alone.
        </p>
      )}
      {batches.length > 1 && (
        <p className="mb-6 font-medium">Do one email at a time: save its files, attach them, send it, then do the next.</p>
      )}
      <ol className="grid gap-8">
        {batches.map((batch) => (
          <li key={batch.index}>
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="title">
                {batches.length === 1 ? "Your email" : `Email ${batch.index} of ${batches.length}`}
              </h2>
              <span className="font-bold text-pass">{formatBytes(batch.encodedBytes)} as sent</span>
            </div>
            <div className="mt-3">
              <Gauge compact size={batch.encodedBytes} limit={limit} original={batch.encodedBytes} ok={batch.encodedBytes <= limit} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {canShareNames(names(batch)) && (
                <button
                  type="button"
                  className="btn btn-plain"
                  onClick={async () => {
                    const title = batches.length === 1 ? "Documents" : `Documents, ${batch.index} of ${batches.length}`;
                    if (!(await shareFiles(await attachments(batch), title))) say("This device could not share them. Save them instead.");
                  }}
                >
                  <Export size={19} weight="bold" aria-hidden />
                  Share
                </button>
              )}
              <button type="button" className={`btn ${batches.length > 1 ? "btn-save" : "btn-plain"}`} onClick={async () => downloadAll(await attachments(batch))}>
                <DownloadSimple size={19} weight="bold" aria-hidden />
                {zip ? `Save ${batchFileName(batch, batches.length, "zip")}` : batch.items.length === 1 ? "Save this file" : `Save these ${batch.items.length}`}
              </button>
            </div>
            <ul className="rows mt-2">
              {batch.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="flex-none text-soft">{formatBytes(item.size)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <div className="mt-8 border-t border-line pt-3">
        <div role="radiogroup" aria-label="How to attach them" className="choices">
          {(
            [
              [false, "Separate files"],
              [true, "One ZIP each"],
            ] as const
          ).map(([value, label]) => (
            <button key={label} type="button" role="radio" aria-checked={zip === value} className="choice" onClick={() => setZip(value)}>
              {label}
            </button>
          ))}
        </div>
        <p className="small mt-3 text-soft">
          {zip ? "Some offices block ZIP files. If it bounces, send separate files." : "Separate files get through almost everywhere."}
        </p>
        {batches.length > 0 && (
          <button
            type="button"
            className="link mt-1 min-h-[44px]"
            onClick={() => downloadFile({ name: "What is in each email.txt", file: new Blob([buildManifest(batches)], { type: "text/plain" }) })}
          >
            Save a list of what is in each email
          </button>
        )}
      </div>
    </section>
  );
}

/* ----------------------------------------------------------- what to do next */

/** For emails, when this build can send them. Saving is still one press away. */
function SendBar({ items, batches, zip, limit }: { items: readonly Finished[]; batches: readonly Batch[]; zip: boolean; limit: number }) {
  const { say } = useWorkspace();
  const { setGoal, again } = useFit();
  const { prepare } = useOutbox();
  const [busy, setBusy] = useState(false);
  const files = distinctNames(items.map(deliverable));
  const tooBig = batches.some(({ encodedBytes }) => encodedBytes > GMAIL_SEND_MAX);
  const smaller = MAIL_PRESETS[0];
  // Said before the press and not after it.
  const account = useAccount();
  const covered = account.state === "in" && account.me.allowance.emails > 0;
  const known = account.state === "in" || account.state === "out";
  const cost = tooBig || covered || !known
    ? null
    : account.offered.billing
      ? `Sending from here is a paid extra, from ${priceText(PAID[0])} a month. Saving is free.`
      : account.state === "out"
        ? "Sending from here needs an account. Saving does not."
        : null;
  const send = async (): Promise<void> => {
    setBusy(true);
    prepare({
      key: JSON.stringify([zip, limit, batches.map((batch) => batch.items.map(({ id, name, size }) => [id, name, size]))]),
      limit,
      weights: batches.map(({ encodedBytes }) => encodedBytes),
      parts: await Promise.all(batches.map((batch) => attachmentsFor(items, batch, batches.length, zip))),
    });
    go("send");
  };
  return (
    <>
      {tooBig && (
        <p className="mt-4 mb-4 text-soft lg:mt-0">
          Emails this big can only be sent from your own mail app. If each is under {formatBytes(smaller.bytes)} you can send them from here.{" "}
          <button
            type="button"
            className="link min-h-[44px]"
            onClick={() => {
              again();
              setGoal({ mode: "mail", mail: smaller.bytes });
            }}
          >
            Fit under {formatBytes(smaller.bytes)}
          </button>
        </p>
      )}
      <ActionBar note={cost}>
        {/* The big one is never the one that asks for money. */}
        <div className={`flex gap-3 ${cost ? "flex-row-reverse" : ""}`}>
          {!tooBig && (
            <button type="button" className={`btn btn-big ${cost ? "btn-plain" : "btn-go min-w-0 flex-1"}`} disabled={busy} onClick={() => void send()}>
              <PaperPlaneTilt size={22} weight="bold" aria-hidden />
              Send {batches.length === 1 ? "it" : `all ${batches.length}`}
            </button>
          )}
          <button
            type="button"
            className={`btn btn-save btn-big ${tooBig || cost ? "min-w-0 flex-1" : ""}`}
            onClick={async () => {
              await downloadAll(files);
              say(files.length === 1 ? "Saved to your downloads" : `Saved ${files.length} files to your downloads`);
            }}
          >
            <DownloadSimple size={22} weight="bold" aria-hidden />
            {files.length > 1 && (tooBig || cost) ? `Save all ${files.length}` : "Save"}
          </button>
        </div>
      </ActionBar>
    </>
  );
}

export function SaveBar({ files: given, quiet = false }: { files: readonly DeliverableFile[]; quiet?: boolean }) {
  const { say } = useWorkspace();
  const files = distinctNames(given);
  const [busy, setBusy] = useState(false);
  const sharing = canShareNames(files.map(({ name }) => name));
  return (
    <ActionBar>
      <div className="flex gap-3">
        <button
          type="button"
          className={`btn btn-big min-w-0 flex-1 ${quiet ? "btn-plain" : "btn-save"}`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await downloadAll(files);
            setBusy(false);
            say(files.length === 1 ? "Saved to your downloads" : `Saved ${files.length} files to your downloads`);
          }}
        >
          <DownloadSimple size={22} weight="bold" aria-hidden />
          {files.length === 1 ? "Save" : files.length === 2 ? "Save both" : `Save all ${files.length}`}
        </button>
        {sharing && (
          <button
            type="button"
            className="btn btn-plain btn-big"
            onClick={async () => {
              if (!(await shareFiles(files, "Documents"))) say("This device could not share them. Save them instead.");
            }}
          >
            <Export size={22} weight="bold" aria-hidden />
            Share
          </button>
        )}
      </div>
    </ActionBar>
  );
}

function TryAgainBar({ item }: { item?: Finished }) {
  const { again, asked } = useFit();
  const { facts } = useWorkspace();
  const { open } = useStarter();
  // The form's limit is not going to move, so the way through is a shorter document.
  const long = item && (facts.get(item.source)?.pages ?? 0) > 1;
  return (
    <ActionBar>
      {long && (
        <button type="button" className="btn btn-go btn-big mb-3 w-full" onClick={() => open("extract", [item.source])}>
          Choose pages to keep
        </button>
      )}
      <button
        type="button"
        className={`btn btn-big w-full ${long ? "btn-plain" : "btn-go"}`}
        onClick={() => {
          again();
          if (asked?.portal) go(`apply/${asked.portal}`, { replace: true });
        }}
      >
        {asked?.portal ? "Change something" : "Try another limit"}
      </button>
    </ActionBar>
  );
}

function After({ items }: { items: readonly Finished[] }) {
  const { again, asked, choose } = useFit();
  const [comparing, setComparing] = useState(false);
  const docs = items.flatMap(({ doc }) => doc ?? []);
  const only = items.length === 1 ? items[0] : null;
  const original = useOriginal(only);
  return (
    <div className="mt-8 border-t border-line pt-3">
      <div className="flex flex-wrap gap-x-6">
        {only && original && only.outcome.rung !== "passthrough" && (
          <button type="button" className="link inline-flex min-h-[44px] items-center gap-2" onClick={() => setComparing(true)}>
            <ArrowsLeftRight size={18} aria-hidden />
            Compare with the original
          </button>
        )}
        {items.length > 0 && (
          <button
            type="button"
            className="link min-h-[44px]"
            onClick={() => {
              again();
              if (asked?.portal) go(`apply/${asked.portal}`, { replace: true });
            }}
          >
            {asked?.portal ? "Change something" : "Try another limit"}
          </button>
        )}
        {docs.length > 0 && <LinkButton files={docs} />}
        <button
          type="button"
          className="link min-h-[44px]"
          onClick={() => {
            again();
            choose([]);
            go("", { replace: true });
          }}
        >
          Start over
        </button>
      </div>
      {docs.length > 0 && <OtherJobs docs={docs} heading="Use them for something else" />}
      {comparing && only && original && (
        <Compare before={original} after={only.outcome.file} name={only.doc?.name ?? only.outcome.name} onClose={() => setComparing(false)} />
      )}
    </div>
  );
}

/** The file a result was made from, if it is still loaded. */
function useOriginal(item: Finished | null): Blob | null {
  const { get } = useWorkspace();
  if (!item || item.outcome.split) return null;
  return get(item.source)?.file ?? null;
}
