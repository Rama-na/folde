"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { ArrowsLeftRight, CaretDown, DownloadSimple, Export, PencilSimple } from "@phosphor-icons/react";
import { formatBytes } from "@/lib/bytes";
import { useFit, type Finished } from "@/lib/fit";
import { go } from "@/lib/route";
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
import { RenameSheet } from "./RenameSheet";

const Compare = dynamic(() => import("./Viewer").then((m) => m.Compare));

/** Everything on this screen was measured on the file that is about to be saved. */
export function Results() {
  const { asked, finished, again } = useFit();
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
        <JobLayout sideFirst side={<Summary good={good} bad={bad} />}>
          {bad.length > 0 && <Refused items={bad} />}
          <Divided items={finished} />
          {asked.mode === "mail" ? <Emails items={good} limit={asked.limit} /> : <FormFiles items={good} />}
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
  const limit = rule?.maxBytes ?? asked?.limit ?? outcome.size;
  const untouched = outcome.ok && outcome.rung === "passthrough";
  return (
    <JobLayout
      side={
        <>
          <Receipt checks={outcome.checks} />
          <Notes item={item} />
          <div className="lg:mt-8">{outcome.ok ? <SaveBar files={[deliverable(item)]} /> : <TryAgainBar />}</div>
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
      {outcome.shortfall && <p className="mt-6 max-w-prose font-medium">{outcome.shortfall}</p>}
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

function Summary({ good, bad }: { good: readonly Finished[]; bad: readonly Finished[] }) {
  const { asked, finished } = useFit();
  const mail = asked?.mode === "mail";
  const before = finished.reduce((n, { outcome }) => (outcome.split && outcome.split.part > 1 ? n : n + outcome.originalSize), 0);
  const after = finished.reduce((n, { outcome }) => n + outcome.size, 0);
  const plan = useMemo(() => (mail && asked ? batchesFor(good, asked.limit, false).batches.length : 0), [asked, good, mail]);
  const figure = mail ? plan : good.length;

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
      <div className="lg:mt-8">{good.length > 0 ? <SaveBar files={good.map(deliverable)} /> : <TryAgainBar />}</div>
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
          className="icon-btn -mr-2 bg-tape text-tape-ink"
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
          <div className="flex flex-wrap items-center gap-x-5">
            {original && outcome.rung !== "passthrough" && (
              <button type="button" className="link min-h-[44px]" onClick={() => setComparing(true)}>
                Compare with the original
              </button>
            )}
            <Name item={item} />
          </div>
        </div>
      )}
      {comparing && original && <Compare before={original} after={outcome.file} name={doc?.name ?? outcome.name} onClose={() => setComparing(false)} />}
    </li>
  );
}

function Refused({ items }: { items: readonly Finished[] }) {
  return (
    <section role="alert" className="mb-8 rounded-control p-5 shadow-[inset_0_0_0_2px_var(--color-miss)]">
      <h2 className="title text-miss">
        {items.length} {items.length === 1 ? "file does" : "files do"} not fit
      </h2>
      <ul className="mt-3 grid gap-4">
        {items.map(({ outcome, label }) => (
          <li key={outcome.id}>
            <p className="font-semibold break-words">{label ? `${label}: ${outcome.name}` : outcome.name}</p>
            <p className="mt-0.5 text-soft">{outcome.shortfall}</p>
          </li>
        ))}
      </ul>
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

function Emails({ items, limit }: { items: readonly Finished[]; limit: number }) {
  const [zip, setZip] = useState(false);
  const { batches, oversized } = useMemo(() => batchesFor(items, limit, zip), [items, limit, zip]);
  const { say } = useWorkspace();

  const filesIn = (batch: Batch): DeliverableFile[] =>
    distinctNames(
      batch.items.flatMap(({ id }) => {
        const item = items.find(({ outcome }) => outcome.id === id);
        return item ? [deliverable(item)] : [];
      }),
    );
  const attachments = async (batch: Batch): Promise<DeliverableFile[]> => {
    const files = filesIn(batch);
    return zip ? [{ name: batchFileName(batch, batches.length, "zip"), file: await zipFiles(files) }] : files;
  };
  const names = (batch: Batch): string[] =>
    zip ? [batchFileName(batch, batches.length, "zip")] : batch.items.map(({ name }) => name);

  return (
    <section aria-label="Emails">
      {oversized.length > 0 && (
        <p role="alert" className="mb-6 font-medium text-miss">
          {oversized.map(({ name }) => name).join(", ")} {oversized.length === 1 ? "is" : "are"} still too big to send even alone.
        </p>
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
            <ul className="rows mt-2">
              {batch.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="flex-none text-soft">{formatBytes(item.size)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2">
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
              <button type="button" className="btn btn-plain" onClick={async () => downloadAll(await attachments(batch))}>
                <DownloadSimple size={19} weight="bold" aria-hidden />
                {zip ? `Save ${batchFileName(batch, batches.length, "zip")}` : batch.items.length === 1 ? "Save this file" : `Save these ${batch.items.length}`}
              </button>
            </div>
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

export function SaveBar({ files: given }: { files: readonly DeliverableFile[] }) {
  const { say } = useWorkspace();
  const files = distinctNames(given);
  const [busy, setBusy] = useState(false);
  const sharing = canShareNames(files.map(({ name }) => name));
  return (
    <ActionBar>
      <div className="flex gap-3">
        <button
          type="button"
          className="btn btn-save btn-big min-w-0 flex-1"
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

function TryAgainBar() {
  const { again, asked } = useFit();
  return (
    <ActionBar>
      <button
        type="button"
        className="btn btn-go btn-big w-full"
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
