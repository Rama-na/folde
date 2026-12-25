"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { CaretDown, CaretUp, Eye, EyeSlash, LockSimple, Plus, X } from "@phosphor-icons/react";
import { formatBytes } from "@/lib/bytes";
import { useFit } from "@/lib/fit";
import { back, go } from "@/lib/route";
import { usable, type Tool } from "@/lib/tools";
import { movedTo, useReorder } from "@/lib/use-reorder";
import { useToolJob } from "@/lib/use-tool-job";
import { useWorkspace, type Doc } from "@/lib/workspace";
import { parseRanges, spansOf } from "@/modules/tools/ranges";
import type { PagePlan } from "@/modules/tools/types";
import type { ToolFile, ToolOp } from "@/workers/tools-protocol";
import { Figure } from "@/components/ui/Figure";
import { Progress } from "@/components/ui/Gauge";
import { Paper } from "@/components/ui/Paper";
import { ActionBar, JobBar, JobLayout } from "./Bars";
import { OtherJobs } from "./Fit";
import { ArrangePages, PickPages } from "./PageGrid";
import { SaveBar } from "./Results";
import { useStarter } from "./starter";

const Viewer = dynamic(() => import("./Viewer").then((m) => m.Viewer));

/** One tool, from the files to what it made. One button at a time. */
export function ToolScreen({
  tool,
  ids,
  onIds,
}: {
  tool: Tool;
  ids: readonly string[];
  onIds: (ids: readonly string[]) => void;
}) {
  const { docs, facts, keep, get, hush } = useWorkspace();
  const { pick, open } = useStarter();
  const { replace } = useFit();
  const job = useToolJob();

  const files = ids.flatMap((id) => docs.find((doc) => doc.id === id) ?? []);
  const good = files.filter((doc) => usable(tool.id, facts.get(doc.id)));
  const locked = files.filter((doc) => tool.id !== "unlock" && facts.get(doc.id)?.locked);
  const wrong = files.filter((doc) => usable(tool.id, facts.get(doc.id)) === false && !locked.includes(doc));
  const reading = files.some((doc) => !facts.has(doc.id));
  const first: Doc | undefined = good[0];
  const pages = first ? (facts.get(first.id)?.pages ?? 1) : 0;

  const [plan, setPlan] = useState<{ of: string; pages: readonly PagePlan[] } | null>(null);
  const [ranges, setRanges] = useState("");
  const [password, setPassword] = useState("");
  const [paper, setPaper] = useState<"a4" | "image">("a4");
  const whole = Array.from({ length: pages }, (_, i): PagePlan => ({ from: i + 1 }));
  const arranged = first && plan?.of === first.id ? plan.pages : whole;
  const taken = parseRanges(ranges, pages);

  // What it made joins the other files the moment it is finished.
  const [made, setMade] = useState<readonly string[] | null>(null);
  const stored = useRef<unknown>(null);
  const { done, outputs } = job;
  useEffect(() => {
    if (!done || stored.current === outputs) return;
    stored.current = outputs;
    const fresh = keep(outputs, tool.made);
    setMade(fresh);
    // A file waiting to be fitted is swapped for its unlocked copy, so that job can go on.
    if (tool.id === "unlock" && first && fresh[0]) replace(first.id, fresh[0]);
  }, [done, outputs, keep, tool, first, replace]);

  const add = (): void =>
    pick({ accept: tool.accept, many: tool.many }, (fresh) => {
      job.reset();
      setMade(null);
      onIds(tool.many ? [...ids, ...fresh] : fresh);
      setRanges("");
      setPlan(null);
    });

  const start = (): void => {
    if (!first) return;
    // Undoing a removed page means nothing once the new file is being made.
    hush();
    const give = ({ name, file }: Doc): ToolFile => ({ name, file });
    const file = give(first);
    const all = good.map(give);
    const op: Record<Tool["id"], ToolOp> = {
      merge: { kind: "merge", files: all },
      organise: { kind: "rebuild", file, plan: [...arranged] },
      extract: { kind: "extract", file, ranges },
      "from-images": { kind: "images-to-pdf", files: all, fit: paper },
      "to-images": { kind: "pdf-to-images", file },
      "to-word": { kind: "to-word", file },
      protect: { kind: "protect", files: all, password },
      unlock: { kind: "unlock", file, password },
    };
    job.run(op[tool.id]);
  };

  if (job.running) return <Busy title={tool.title} job={job} />;

  if (job.done && made) {
    const results = made.flatMap((id) => get(id) ?? []);
    return (
      <Made
        tool={tool}
        docs={results}
        notes={[...new Set(job.outputs.flatMap((output) => output.notes ?? []))]}
        skipped={job.skipped}
        onAgain={() => {
          job.reset();
          setMade(null);
        }}
      />
    );
  }

  if (files.length === 0) {
    return (
      <>
        <JobBar title={tool.title} />
        <main className="mx-auto max-w-lg px-5 pt-16 text-center">
          <h2 className="display text-4xl">{tool.label}</h2>
          <p className="mt-3 text-soft">{tool.detail}.</p>
          <button type="button" className="btn btn-go btn-big mt-8 w-full" onClick={add}>
            {tool.many ? "Choose files" : "Choose a file"}
          </button>
        </main>
      </>
    );
  }

  const least = tool.id === "merge" ? 2 : 1;
  const unchanged = arranged.length === pages && arranged.every((page, i) => page.from === i + 1 && !page.rotate);
  const waiting = ((): string | null => {
    if (reading) return "Reading the files.";
    if (good.length < least) return tool.id === "merge" ? "Add at least two files to join." : null;
    if (tool.id === "extract" && taken.length === 0) return "Pick the pages to keep. The rest are left out.";
    if (tool.id === "organise" && arranged.length === 0) return "Every page is gone. Keep at least one.";
    if (tool.id === "organise" && unchanged) return "Tap a page to turn or remove it. Hold and drag to move it.";
    if (tool.id === "protect" && password.length < 4) return "Use at least 4 characters.";
    if (tool.id === "unlock" && password === "") return "Type the password it opens with.";
    return null;
  })();
  const blocked = reading || good.length < least || (waiting !== null && !(tool.id === "organise" && good.length > 0 && arranged.length > 0 && !unchanged));

  const controls = (
    <>
      {tool.id === "from-images" && <PaperSize value={paper} onChange={setPaper} />}
      {tool.id === "extract" && first && <Ranges pages={pages} value={ranges} taken={taken} onChange={setRanges} />}
      {(tool.id === "protect" || tool.id === "unlock") && first && <Password making={tool.id === "protect"} value={password} onChange={setPassword} onEnter={() => !blocked && start()} />}
      {tool.id === "to-word" && first && (
        <p>
          You get the words, headings and paragraphs, ready to edit. Tables, pictures and exact layout do not come across, so treat it as a draft.
        </p>
      )}
      {tool.id === "to-images" && first && (
        <p>
          {pages === 1 ? "The page becomes a JPG." : `Each of the ${pages} pages becomes its own JPG, numbered in order.`} Text in a photo can no longer be selected.
        </p>
      )}
      {job.error && (
        <p role="alert" className="mt-6 rounded-control p-4 font-medium shadow-[inset_0_0_0_2px_var(--color-miss)]">
          {job.error}
        </p>
      )}
    </>
  );

  return (
    <>
      <JobBar title={tool.title} />
      <JobLayout
        sideFirst={tool.id === "extract"}
        side={
          <>
            {controls}
            <div className="lg:mt-8">
              <ActionBar note={waiting}>
                <button type="button" className="btn btn-go btn-big w-full" disabled={blocked} onClick={start}>
                  {tool.id === "extract" && taken.length > 0 ? `Keep ${taken.length} ${taken.length === 1 ? "page" : "pages"}` : tool.action}
                </button>
              </ActionBar>
            </div>
          </>
        }
      >
        {locked.length > 0 && (
          <Trouble
            icon
            text={`${locked.map((doc) => doc.name).join(", ")} ${locked.length === 1 ? "is" : "are"} locked with a password.`}
            action="Unlock"
            onAct={() => open("unlock", locked.map((doc) => doc.id))}
          />
        )}
        {wrong.length > 0 && (
          <Trouble
            text={`${wrong.map((doc) => doc.name).join(", ")} cannot be used for this.`}
            action={good.length > 0 ? "Leave out" : "Choose another"}
            onAct={() => (good.length > 0 ? onIds(ids.filter((id) => !wrong.some((doc) => doc.id === id))) : add())}
          />
        )}
        {tool.id === "organise" && first ? (
          <ArrangePages doc={first} pages={arranged} total={pages} onChange={(next) => setPlan({ of: first.id, pages: next })} />
        ) : tool.id === "extract" && first ? (
          <PickPages doc={first} pages={pages} taken={taken} onChange={(next) => setRanges(spansOf(next))} />
        ) : tool.many ? (
          <Pile docs={files.filter((doc) => !wrong.includes(doc) && !locked.includes(doc))} ordered={tool.id !== "protect"} all={ids} onIds={onIds} onAdd={add} />
        ) : (
          first && <Single doc={first} pages={pages} />
        )}
      </JobLayout>
    </>
  );
}

function Trouble({ text, action, onAct, icon = false }: { text: string; action: string; onAct: () => void; icon?: boolean }) {
  return (
    <section role="status" className="mb-5 flex items-center gap-4 rounded-control bg-sunk p-4">
      {icon && <LockSimple size={24} weight="bold" className="flex-none" aria-hidden />}
      <p className="min-w-0 flex-1 break-words">{text}</p>
      <button type="button" className="btn btn-go" onClick={onAct}>
        {action}
      </button>
    </section>
  );
}

/** Several files, in the order they will go in. */
function Pile({
  docs,
  ordered,
  all,
  onIds,
  onAdd,
}: {
  docs: readonly Doc[];
  ordered: boolean;
  all: readonly string[];
  onIds: (ids: readonly string[]) => void;
  onAdd: () => void;
}) {
  const { facts, say } = useWorkspace();
  const [looking, setLooking] = useState<Doc | null>(null);
  const keys = docs.map((doc) => doc.id);
  const move = (id: string, to: number): void => onIds(movedTo(all, all.indexOf(id), all.indexOf(keys[Math.max(0, Math.min(keys.length - 1, to))])));
  const { container, held } = useReorder<HTMLOListElement>(keys, ordered ? move : () => undefined);

  return (
    <>
      {ordered && docs.length > 1 && <p className="pb-2 text-soft">They go in from top to bottom. Hold one to move it.</p>}
      <ol ref={container} className="rows relative select-none" aria-label="Files in order">
        {docs.map((doc, i) => {
          const pages = facts.get(doc.id)?.pages;
          return (
            <li
              key={doc.id}
              data-item={doc.id}
              className={`flex items-center gap-2 bg-canvas py-3 transition-shadow ${held === doc.id ? "relative z-10 rounded-control shadow-[0_0_0_3px_var(--color-ink)]" : ""}`}
            >
              <button type="button" className="flex min-w-0 flex-1 items-center gap-4 text-left" aria-label={`Look at ${doc.name}`} onClick={() => setLooking(doc)}>
                <span className="grid h-16 w-13 flex-none place-items-center">
                  <Paper file={doc.file} id={doc.id} width={46} alt="" className="max-h-16" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{doc.name}</span>
                  <span className="small block text-soft">
                    {pages && pages > 1 ? `${pages} pages, ` : ""}
                    {formatBytes(doc.size)}
                  </span>
                </span>
              </button>
              {ordered && docs.length > 1 && (
                <span className="flex" data-still>
                  <button type="button" className="icon-btn" aria-label={`Move ${doc.name} up`} disabled={i === 0} onClick={() => move(doc.id, i - 1)}>
                    <CaretUp size={19} weight="bold" aria-hidden />
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Move ${doc.name} down`} disabled={i === docs.length - 1} onClick={() => move(doc.id, i + 1)}>
                    <CaretDown size={19} weight="bold" aria-hidden />
                  </button>
                </span>
              )}
              <button
                type="button"
                data-still
                className="icon-btn -mr-2"
                aria-label={`Leave out ${doc.name}`}
                onClick={() => {
                  onIds(all.filter((id) => id !== doc.id));
                  say(`Left out ${doc.name}`, () => onIds(all));
                }}
              >
                <X size={18} weight="bold" aria-hidden />
              </button>
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn btn-plain mt-4" onClick={onAdd}>
        <Plus size={18} weight="bold" aria-hidden />
        Add more
      </button>
      {looking && <Viewer doc={looking} onClose={() => setLooking(null)} />}
    </>
  );
}

function Single({ doc, pages }: { doc: Doc; pages: number }) {
  const { facts } = useWorkspace();
  const [looking, setLooking] = useState(false);
  return (
    <div className="flex items-center gap-5 pb-6 lg:block">
      <button type="button" className="flex-none lg:mx-auto lg:block" aria-label={`Look at ${doc.name}`} onClick={() => setLooking(true)}>
        <Paper file={doc.file} id={doc.id} width={112} alt="" locked={facts.get(doc.id)?.locked} className="lg:!w-[300px]" />
      </button>
      <div className="min-w-0 lg:mt-6 lg:text-center">
        <p className="font-semibold break-words">{doc.name}</p>
        <p className="text-soft">
          {pages > 1 ? `${pages} pages, ` : ""}
          {formatBytes(doc.size)}
        </p>
      </div>
      {looking && <Viewer doc={doc} onClose={() => setLooking(false)} />}
    </div>
  );
}

function PaperSize({ value, onChange }: { value: "a4" | "image"; onChange: (value: "a4" | "image") => void }) {
  return (
    <fieldset className="mt-6 lg:mt-0">
      <legend className="label">Page size</legend>
      <div role="radiogroup" aria-label="Page size" className="choices mt-2">
        {(
          [
            ["a4", "A4"],
            ["image", "Same as the photo"],
          ] as const
        ).map(([option, label]) => (
          <button key={option} type="button" role="radio" aria-checked={value === option} className="choice" onClick={() => onChange(option)}>
            {label}
          </button>
        ))}
      </div>
      <p className="small mt-3 text-soft">
        {value === "a4" ? "Each photo is centred on an A4 page, with nothing cut off." : "Each page is exactly the photo, with no margin."}
      </p>
    </fieldset>
  );
}

function Ranges({ pages, value, taken, onChange }: { pages: number; value: string; taken: readonly number[]; onChange: (value: string) => void }) {
  return (
    <div className="mt-6 lg:mt-0">
      <label htmlFor="range" className="label">
        Which pages
      </label>
      <input id="range" className="field mt-2" type="text" inputMode="text" autoComplete="off" placeholder="1-3, 7" value={value} onChange={(event) => onChange(event.target.value)} />
      <p className="small mt-2 text-soft" aria-live="polite">
        {value.trim() === ""
          ? `There are ${pages} pages.`
          : taken.length === 0
            ? "None of those are pages in this PDF."
            : `${taken.length} ${taken.length === 1 ? "page" : "pages"}: ${taken.slice(0, 12).join(", ")}${taken.length > 12 ? " and more" : ""}`}
      </p>
    </div>
  );
}

function Password({ making, value, onChange, onEnter }: { making: boolean; value: string; onChange: (value: string) => void; onEnter: () => void }) {
  const [shown, setShown] = useState(making);
  return (
    <form
      className="mt-2 lg:mt-0"
      onSubmit={(event) => {
        event.preventDefault();
        onEnter();
      }}
    >
      <label htmlFor="password" className="label">
        {making ? "New password" : "Password"}
      </label>
      <div className="relative mt-2">
        <input
          id="password"
          className="field pr-14"
          type={shown ? "text" : "password"}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="button" className="icon-btn absolute top-1 right-1" aria-label={shown ? "Hide the password" : "Show the password"} onClick={() => setShown((now) => !now)}>
          {shown ? <EyeSlash size={21} aria-hidden /> : <Eye size={21} aria-hidden />}
        </button>
      </div>
      <p className="small mt-3 text-soft">
        {making
          ? "Write it down. If it is lost, nobody can open the file again, and nobody here can help."
          : "You need to know the password. This does not guess it."}
      </p>
    </form>
  );
}

function Busy({ title, job }: { title: string; job: ReturnType<typeof useToolJob> }) {
  const { done = 0, total = 0, current = "" } = job.progress ?? {};
  return (
    <>
      <JobBar title={title} onBack={job.cancel} />
      <main className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-3xl flex-col justify-center px-5 pb-44 lg:min-h-[calc(100dvh-10rem)] lg:pb-10">
        {total > 1 ? (
          <>
            <p className="figure text-[8.5rem] lg:text-[13rem]" aria-hidden>
              {done}
              <span className="figure-unit text-soft">of {total}</span>
            </p>
            <div className="mt-8">
              <Progress done={done} total={total} label={`${done} of ${total} done`} />
            </div>
          </>
        ) : (
          <div className="skeleton h-14" />
        )}
        <div className="mt-5 min-h-[4rem]" role="status">
          <p className="truncate text-lg font-semibold">{current || "Working on it"}</p>
          {job.quiet && <p className="mt-2 text-soft">Nothing has changed for a while. It may still finish.</p>}
        </div>
        <ActionBar>
          <button type="button" className="btn btn-plain btn-big w-full" onClick={job.cancel}>
            Stop
          </button>
        </ActionBar>
      </main>
    </>
  );
}

function Made({
  tool,
  docs,
  notes,
  skipped,
  onAgain,
}: {
  tool: Tool;
  docs: readonly Doc[];
  notes: readonly string[];
  skipped: readonly { name: string; reason: string }[];
  onAgain: () => void;
}) {
  const { choose, again, job } = useFit();
  const [looking, setLooking] = useState<Doc | null>(null);
  const total = docs.reduce((n, doc) => n + doc.size, 0);
  const fits = docs.filter((doc) => !/\.docx$/i.test(doc.name) && tool.id !== "protect");
  return (
    <>
      <JobBar title={tool.title} onBack={() => (onAgain(), back())} />
      <JobLayout
        side={
          <>
            {skipped.length > 0 && (
              <section role="alert" className="mb-6 rounded-control p-4 shadow-[inset_0_0_0_2px_var(--color-miss)]">
                <h2 className="font-semibold text-miss">
                  {skipped.length} {skipped.length === 1 ? "file was" : "files were"} left out
                </h2>
                <ul className="mt-2 grid gap-2">
                  {skipped.map(({ name, reason }) => (
                    <li key={name}>
                      <span className="font-semibold">{name}</span> <span className="text-soft">{reason}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {notes.length > 0 && (
              <ul className="grid gap-2">
                {notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
            <div className="lg:mt-8">
              <SaveBar files={docs} />
            </div>
            <div className="mt-6 flex flex-wrap gap-x-6 border-t border-line pt-3">
              {fits.length > 0 && !job.running && (
                <button
                  type="button"
                  className="link min-h-[44px]"
                  onClick={() => {
                    again();
                    choose(fits.map((doc) => doc.id));
                    go("fit");
                  }}
                >
                  Fit {fits.length === 1 ? "it" : "them"} under a limit
                </button>
              )}
              <button type="button" className="link min-h-[44px]" onClick={onAgain}>
                Change something
              </button>
            </div>
            {tool.id !== "protect" && <OtherJobs docs={docs} heading="Use them for something else" />}
          </>
        }
      >
        <p role="status" className="text-xl font-bold">
          {docs.length === 1 ? "Done" : `${docs.length} files, done`}
        </p>
        <p>
          <Figure bytes={total} className="enter mt-4 [--max:8.5rem] lg:[--max:12rem]" />
        </p>
        <ul className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-5 lg:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
          {docs.map((doc) => (
            <li key={doc.id} className="min-w-0">
              <button type="button" className="w-full text-left" aria-label={`Look at ${doc.name}`} onClick={() => setLooking(doc)}>
                <span className="grid h-40 place-items-center rounded-control bg-sunk p-3">
                  <Paper file={doc.file} id={doc.id} width={96} alt="" locked={tool.id === "protect"} className="max-h-34" />
                </span>
                <span className="mt-2 block truncate font-semibold">{doc.name}</span>
                {docs.length > 1 && <span className="small block text-soft">{formatBytes(doc.size)}</span>}
              </button>
            </li>
          ))}
        </ul>
        {looking && <Viewer doc={looking} onClose={() => setLooking(null)} />}
      </JobLayout>
    </>
  );
}

