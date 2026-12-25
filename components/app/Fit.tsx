"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { CaretRight, Crop as CropIcon, LockSimple, Plus, X } from "@phosphor-icons/react";
import { formatBytes } from "@/lib/bytes";
import { isImage } from "@/lib/file-type";
import { useFit } from "@/lib/fit";
import { MAIL_PRESETS, UPLOAD_PRESETS } from "@/lib/presets";
import { ANY, TOOLS } from "@/lib/tools";
import { useWorkspace, type Doc } from "@/lib/workspace";
import { describeRequirement } from "@/modules/prepare/check";
import { offeredTools } from "@/modules/tools/offer";
import { Figure } from "@/components/ui/Figure";
import { Paper } from "@/components/ui/Paper";
import { Tape } from "@/components/ui/Tape";
import { ActionBar, JobBar, JobLayout } from "./Bars";
import { RuleSheet } from "./RuleSheet";
import { useStarter } from "./starter";
import { TOOL_ICONS } from "./ToolIcons";
import { Interrupted, Working } from "./Working";

const Results = dynamic(() => import("./Results").then((m) => m.Results));
const CropEditor = dynamic(() => import("./CropEditor").then((m) => m.CropEditor));
const Viewer = dynamic(() => import("./Viewer").then((m) => m.Viewer));

/** One job from files in to files out. Which part shows depends on what has happened. */
export function Fit() {
  const { job } = useFit();
  if (job.running) return <Working />;
  if (job.phase === "interrupted") return <Interrupted />;
  if (job.phase === "done") return <Results />;
  return <Choose />;
}

function Choose() {
  const { chosen, goal, rule, plan, start, include, exclude, job } = useFit();
  const { facts, say } = useWorkspace();
  const { pick } = useStarter();
  const locked = chosen.filter((doc) => facts.get(doc.id)?.locked);
  const papers = chosen.filter((doc) => facts.get(doc.id)?.kind === "pdf");
  const mail = goal.mode === "mail";
  const limit = mail ? goal.mail : (rule?.maxBytes ?? goal.upload);
  const total = chosen.reduce((n, doc) => n + doc.size, 0);
  const add = (): void => pick({ accept: ANY, many: true }, include);

  if (chosen.length === 0) {
    return (
      <>
        <JobBar title="Fit a limit" />
        <main className="mx-auto max-w-lg px-5 pt-16 text-center">
          <h2 className="display text-4xl">No files yet</h2>
          <p className="mt-3 text-soft">Pick the documents or photos that have to fit.</p>
          <button type="button" className="btn btn-go btn-big mt-8 w-full" onClick={add}>
            Choose files
          </button>
        </main>
      </>
    );
  }

  return (
    <>
      <JobBar title={chosen.length === 1 ? "1 file" : `${chosen.length} files`}>
        <span className="px-3 font-medium text-soft">{formatBytes(total)}</span>
      </JobBar>
      <JobLayout
        sideFirst
        side={
          <>
            <LimitCard limit={limit} />
            {/* The mistake that costs a second rejection: a photo at the size a certificate may be. */}
            {!mail && !rule && papers.length > 0 && papers.length < chosen.length && (
              <p className="mt-5">
                Forms often want photos smaller.{" "}
                <button
                  type="button"
                  className="link min-h-[44px]"
                  onClick={() => {
                    for (const doc of papers) exclude(doc.id);
                    say(papers.length === 1 ? `Left out ${papers[0].name}` : `Left out ${papers.length} PDFs`, () => include(papers.map(({ id }) => id)));
                  }}
                >
                  Do just the photos first
                </button>
              </p>
            )}
            {job.phase === "cancelled" && (
              <p role="status" className="mt-6 font-medium">
                Stopped. Nothing was made, and your files are still here.
              </p>
            )}
            <div className="lg:mt-8">
              <ActionBar note={plan}>
                <button type="button" className="btn btn-go btn-big w-full" disabled={locked.length === chosen.length} onClick={start}>
                  {mail
                    ? `Fit under ${formatBytes(limit)} an email`
                    : rule
                      ? "Make it meet the rules"
                      : `Fit under ${formatBytes(limit)}`}
                </button>
              </ActionBar>
            </div>
          </>
        }
      >
        {locked.length > 0 && <Locked docs={locked} />}
        <ul className="rows" aria-label="Files">
          {chosen.map((doc) => (
            <FileRow
              key={doc.id}
              doc={doc}
              limit={mail ? null : limit}
              onRemove={() => {
                exclude(doc.id);
                say(`Left out ${doc.name}`, () => include([doc.id]));
              }}
            />
          ))}
        </ul>
        <button type="button" className="btn btn-plain mt-4" onClick={add}>
          <Plus size={18} weight="bold" aria-hidden />
          Add more
        </button>
        <OtherJobs docs={chosen} />
      </JobLayout>
    </>
  );
}

/** The limit again, small, still a tape and still yours to pull. */
function LimitCard({ limit }: { limit: number }) {
  const { goal, setGoal, rule, setRule } = useFit();
  const [exact, setExact] = useState(false);
  const mail = goal.mode === "mail";
  return (
    <section aria-label="Limit">
      <div role="tablist" aria-label="Where the files are going" className="segments">
        {(["upload", "mail"] as const).map((mode) => (
          <button key={mode} type="button" role="tab" aria-selected={goal.mode === mode} onClick={() => setGoal({ mode })}>
            {mode === "mail" ? "For an email" : "For a form"}
          </button>
        ))}
      </div>
      <div className="mt-4 flex items-end justify-between gap-4 pb-6">
        <button
          type="button"
          className="rounded-control"
          aria-label={`${formatBytes(limit)}. Change the limit`}
          onClick={() => setExact(true)}
        >
          <Figure bytes={limit} className="[--max:5.5rem] lg:[--max:7.5rem]" />
        </button>
        <button type="button" className="link min-h-[44px] flex-none text-right" onClick={() => setExact(true)}>
          {mail ? "Type a limit" : rule ? "Change the rules" : "Type the rules"}
        </button>
      </div>
      <div className="-mx-5 lg:mx-0">
        <Tape
          stops={(mail ? MAIL_PRESETS : UPLOAD_PRESETS).map((preset) => preset.bytes)}
          value={limit}
          label={mail ? "Email limit" : "Size limit"}
          onChange={(bytes) => (mail ? setGoal({ mail: bytes }) : rule ? setRule({ ...rule, maxBytes: bytes }) : setGoal({ upload: bytes }))}
        />
      </div>
      {rule && !mail && (
        <p className="mt-3 flex items-center justify-between gap-3 font-semibold">
          {describeRequirement(rule)}
          <button type="button" className="icon-btn" aria-label="Clear these rules" onClick={() => setRule(null)}>
            <X size={16} weight="bold" aria-hidden />
          </button>
        </p>
      )}
      {exact && <RuleSheet onClose={() => setExact(false)} />}
    </section>
  );
}

function FileRow({ doc, limit, onRemove }: { doc: Doc; limit: number | null; onRemove: () => void }) {
  const { facts } = useWorkspace();
  const { edits, edit, rule, goal } = useFit();
  const [looking, setLooking] = useState(false);
  const [cropping, setCropping] = useState(false);
  const fact = facts.get(doc.id);
  const picture = fact ? isImage(fact.kind) : false;
  const changed = edits.get(doc.id);
  const status = fact?.locked
    ? "Locked with a password"
    : fact?.kind === "unknown"
      ? "Not a PDF or a photo"
      : fact?.kind === "pdf" && !fact.pages
        ? "Cannot be opened, it may be damaged"
      : [
          fact?.pages && fact.pages > 1 ? `${fact.pages} pages` : null,
          limit === null ? null : fact?.kind === "png" || fact?.kind === "heic" ? "will become a JPG, as forms ask" : doc.size <= limit ? "small enough already" : "over the limit",
        ]
          .filter(Boolean)
          .join(", ");

  return (
    <li className="flex items-center gap-2 py-3">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-4 text-left" onClick={() => setLooking(true)} aria-label={`Look at ${doc.name}`}>
        <span className="grid h-16 w-13 flex-none place-items-center">
          <Paper file={doc.file} id={doc.id} width={picture ? 52 : 46} alt="" locked={fact?.locked} turn={changed?.turn} crop={changed?.crop} className="max-h-16" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{doc.name}</span>
          <span className="small block text-soft">
            {formatBytes(doc.size)}
            {status && `, ${status}`}
          </span>
        </span>
      </button>
      {picture && goal.mode === "upload" && (
        <button type="button" className={`icon-btn ${changed ? "bg-sunk" : ""}`} aria-label={`Crop or turn ${doc.name}`} onClick={() => setCropping(true)}>
          <CropIcon size={22} aria-hidden />
        </button>
      )}
      <button type="button" className="icon-btn -mr-2" aria-label={`Leave out ${doc.name}`} onClick={onRemove}>
        <X size={18} weight="bold" aria-hidden />
      </button>
      {looking && <Viewer doc={doc} onClose={() => setLooking(false)} />}
      {cropping && (
        <CropEditor
          file={doc.file}
          title={doc.name}
          rule={rule}
          edit={changed}
          onSave={(next) => {
            edit(doc.id, next);
            setCropping(false);
          }}
          onClose={() => setCropping(false)}
        />
      )}
    </li>
  );
}

/** Said first, because nothing else can be done to a file that will not open. */
function Locked({ docs }: { docs: readonly Doc[] }) {
  const { open } = useStarter();
  return (
    <section role="status" className="mb-4 flex items-center gap-4 rounded-control bg-sunk p-4">
      <LockSimple size={24} weight="bold" className="flex-none" aria-hidden />
      <p className="min-w-0 flex-1">
        <strong className="font-semibold">{docs.length === 1 ? docs[0].name : `${docs.length} of these`}</strong>{" "}
        {docs.length === 1 ? "needs" : "need"} a password before anything can be done with {docs.length === 1 ? "it" : "them"}.
      </p>
      <button type="button" className="btn btn-go" onClick={() => open("unlock", docs.map((doc) => doc.id))}>
        Unlock
      </button>
    </section>
  );
}

/** What else these particular files are good for. Anything that does not apply is not here. */
export function OtherJobs({ docs, heading = "Or do something else with them" }: { docs: readonly Doc[]; heading?: string }) {
  const { facts } = useWorkspace();
  const { open } = useStarter();
  // Until every file has been looked at, the last answer stays. Half an answer would offer
  // something and take it away again.
  const known = docs.flatMap((doc) => facts.get(doc.id) ?? []);
  const last = useRef<ReturnType<typeof offeredTools>>([]);
  if (known.length === docs.length) last.current = offeredTools(known).filter(({ id }) => id !== "fit" && id !== "unlock");
  const offers = last.current;
  if (offers.length === 0) return null;
  return (
    <section aria-label={heading} className="mt-10">
      <h2 className="label text-soft">{docs.length === 1 ? heading.replace("them", "it") : heading}</h2>
      <ul className="rows mt-1">
        {offers.map((offer) => {
          if (offer.id === "fit") return null;
          const Icon = TOOL_ICONS[offer.id];
          const { id } = offer;
          return (
            <li key={id}>
              <button type="button" className="row-btn" onClick={() => open(id, docs.map((doc) => doc.id))}>
                <Icon size={24} className="flex-none" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{docs.length > 1 ? offer.label : TOOLS[id].label}</span>
                  <span className="small block text-soft">{offer.detail}</span>
                </span>
                <CaretRight size={16} weight="bold" className="text-soft" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

