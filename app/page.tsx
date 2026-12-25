"use client";

import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { CircleNotch } from "@phosphor-icons/react";
import { BRAND } from "@/lib/brand";
import { formatBytes } from "@/lib/bytes";
import type { Preset } from "@/lib/presets";
import { useShrinkJob } from "@/lib/use-shrink-job";
import { ActionBar, FileSummary, StepRail, type Step } from "@/components/app/Shell";
import { Dropzone } from "@/components/Dropzone";
import { Landing } from "@/components/landing/Landing";
import { LockedNotice, ToolOffers } from "@/components/tools/ToolOffers";
import type { ToolId } from "@/modules/tools/offer";
import { useAnalysis } from "@/lib/use-analysis";
import { FileList, type ListedFile } from "@/components/FileList";
import { Roadmap } from "@/components/Roadmap";
import { TargetPicker } from "@/components/TargetPicker";
import { planDelivery } from "@/modules/pack/strategy";
import { largestSendableFile, type PackItem } from "@/modules/pack";

// Fetched when they are first needed. Neither is on screen when the page opens, and
// most of what they weigh is only of use to somebody who already has a result.
const Results = dynamic(() => import("@/components/Results").then((m) => m.Results));
const ToolPanel = dynamic(() => import("@/components/tools/ToolPanel").then((m) => m.ToolPanel));

interface Held extends ListedFile {
  file: File;
}

export default function Home() {
  const [files, setFiles] = useState<Held[]>([]);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [tool, setTool] = useState<Exclude<ToolId, "fit"> | null>(null);
  /** Phone only: the file list is a summary until somebody asks for the list. */
  const [listOpen, setListOpen] = useState(false);
  const analysed = useAnalysis(files);
  const job = useShrinkJob();

  const total = useMemo(() => files.reduce((n, f) => n + f.size, 0), [files]);

  const addFiles = useCallback((incoming: File[]) => {
    setFiles((current) => [
      ...current,
      ...incoming.map((file) => ({
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        file,
      })),
    ]);
  }, []);

  const chooseTool = useCallback((id: ToolId) => {
    if (id === "fit") return;
    setTool(id);
  }, []);

  const readFile = useCallback(
    (id: string): Blob => files.find((f) => f.id === id)?.file ?? new Blob(),
    [files],
  );

  /**
   * What we are about to do, worked out before doing any of it, so the user is
   * told the plan rather than watching a bar and hoping.
   */
  const strategy = useMemo(() => {
    if (!preset || files.length === 0) return null;
    const items: PackItem[] = files.map((f) => ({
      id: f.id,
      name: f.name,
      size: f.size,
    }));

    if (preset.mode === "upload") {
      // A portal takes one file at a time, so there is nothing to batch: every
      // file is simply held to the limit, and one already under it is left alone.
      return {
        reason: `Each file will be brought under ${formatBytes(preset.bytes)}. Anything already smaller is left untouched.`,
        targets: items.map((i): [string, number | null] => [i.id, preset.bytes]),
      };
    }

    const plan = planDelivery(items, { cap: preset.bytes });
    return { reason: plan.reason, targets: [...plan.targets.entries()] };
  }, [files, preset]);

  const start = useCallback(() => {
    if (!strategy || !preset) return;
    job.run({
      files,
      targets: new Map(strategy.targets),
      // Only a mail job may divide a document. A portal form asking for one document
      // is not helped by being handed three.
      splitBelow: preset.mode === "mail" ? largestSendableFile(preset.bytes) : null,
      jpegOnly: preset.mode === "upload",
    });
  }, [files, job, preset, strategy]);

  const startOver = useCallback(() => {
    job.reset();
    setFiles([]);
    setPreset(null);
    setTool(null);
  }, [job]);

  // Said by the job, never inferred. "Stopped, and there are some results" is not the
  // same thing as finished, and the difference is somebody's missing documents.
  const finished = job.phase === "done";
  const interrupted = job.phase === "interrupted";

  /*
   * Which step a phone is on, read off what has happened rather than driven by a
   * wizard.
   *
   * There is no "next" button that only advances a counter, and nothing to get out
   * of step with reality: files or no files, working or not, finished or not. The
   * one consequence worth knowing is that dropping a file moves you on immediately,
   * which is also what somebody who just dropped a file wants.
   */
  const step: Step = job.running
    ? "working"
    : finished
      ? "done"
      : files.length === 0
        ? "files"
        : "limit";

  /** Shown on a phone only when it is this step's turn; desktop shows everything. */
  const onStep = (...steps: Step[]) =>
    steps.includes(step) ? "" : "hidden lg:block";

  // Nothing loaded and nothing running: the only moment the case for the product is
  // worth anybody's screen. The instant a file arrives this is a tool, and a tool
  // with a sales pitch stapled underneath is a worse tool.
  const idle = files.length === 0 && !job.running && !finished;

  return (
    <div className="min-h-dvh pb-36 lg:pb-0">
      <main className="mx-auto max-w-5xl px-5 py-6 sm:py-10 lg:py-14">
        <header className="flex items-baseline gap-3">
          <span className="text-xl font-semibold tracking-tight">
            {BRAND.name}
          </span>
          <span className="hidden text-sm text-ink-soft sm:inline">
            {BRAND.tagline}
          </span>
        </header>

        {!idle && tool === null && (
          <div className="mt-5">
            <StepRail step={step} />
          </div>
        )}

        {finished && preset ? (
          <div className="mx-auto mt-8 max-w-2xl">
            <Results outcomes={job.outcomes} preset={preset} />
            <button
              type="button"
              onClick={startOver}
              className="mt-6 inline-flex min-h-[44px] items-center text-sm text-ink-soft transition-colors duration-150 hover:text-accent"
            >
              Start over
            </button>
          </div>
        ) : (
          /*
           * Asymmetric on desktop, single column on a phone. The left column is
           * the thing you came to use; the right carries state once there is any,
           * and is not rendered at all when empty rather than reserving space.
           */
          <div
            id="drop"
            className="mt-8 grid scroll-mt-8 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-8"
          >
            <div className="space-y-6">
              {tool !== null && (
                <ToolPanel
                  tool={tool}
                  files={analysed}
                  read={readFile}
                  onBack={() => setTool(null)}
                />
              )}

              {tool === null && idle && (
                <div className="max-w-2xl">
                  <h1 className="text-3xl font-semibold leading-[1.1] tracking-tight sm:text-[2.6rem] lg:text-[3.25rem]">
                    Name the limit. Get files that land under it.
                  </h1>
                  <p className="mt-4 max-w-prose text-lg leading-relaxed text-ink-soft">
                    A scan, a passport photograph, or a folder of forty. Every
                    size you see here has been measured on the real output, on
                    your device — nothing is uploaded and nothing is guessed.
                  </p>
                </div>
              )}

              {tool === null && files.length > 0 && (
                <FileSummary
                  count={files.length}
                  bytes={formatBytes(total)}
                  onEdit={() => setListOpen((v) => !v)}
                />
              )}

              {tool === null && (
                <div className={files.length === 0 || listOpen ? "" : "hidden lg:block"}>
                  <Dropzone
                    onFiles={addFiles}
                    disabled={job.running}
                    compact={files.length > 0}
                  />
                </div>
              )}

              {/* The full list, on a phone, only when it has been asked for. */}
              {tool === null && listOpen && files.length > 0 && (
                <div className="lg:hidden">
                  <FileList
                    files={files}
                    total={total}
                    onRemove={
                      job.running
                        ? undefined
                        : (id) => setFiles((c) => c.filter((f) => f.id !== id))
                    }
                    onClear={job.running ? undefined : () => setFiles([])}
                  />
                </div>
              )}

              {tool === null && files.length > 0 && (
                <div className={onStep("limit")}>
                  <LockedNotice files={analysed} onChoose={chooseTool} />
                </div>
              )}

              {tool === null && files.length > 0 && (
                <div className={onStep("limit")}>
                  <TargetPicker selected={preset} onSelect={setPreset} />
                </div>
              )}

              {job.running && job.progress && (
                <div className="flex min-h-[55svh] flex-col justify-center lg:block lg:min-h-0">
                  <Progress
                    done={job.progress.done}
                    total={job.progress.total}
                    current={job.progress.current}
                    onCancel={job.cancel}
                  />
                </div>
              )}

              {job.running && job.quiet && (
                <div className="rounded-[12px] border border-edge bg-surface p-4 text-sm leading-relaxed">
                  <p>Nothing has changed for a while. It may still finish.</p>
                  <button
                    type="button"
                    onClick={job.retryRest}
                    className="inline-flex min-h-[44px] items-center font-medium text-accent"
                  >
                    Restart the unfinished files
                  </button>
                </div>
              )}

              {interrupted && (
                <Interrupted
                  done={files.length - job.unfinished.length}
                  unfinished={job.unfinished}
                  onRetry={job.retryRest}
                />
              )}

              {job.phase === "cancelled" && (
                <p role="status" className="rounded-[12px] border border-edge bg-surface p-4 text-sm leading-relaxed">
                  Stopped. Nothing was made, and your files are still loaded.
                </p>
              )}

              {/*
                Below the size picker, never above it. Fitting a limit is the job
                people arrived for; this is the answer to "while I am here", and the
                list is short because everything that does not apply to these
                particular files has already been thrown away.
              */}
              {tool === null && strategy && !job.running && !interrupted && (
                <ActionBar
                  label="Make it fit"
                  detail={strategy.reason}
                  onPress={start}
                />
              )}

              {tool === null && !job.running && analysed.length > 0 && (
                <div className={onStep("limit")}>
                  <ToolOffers files={analysed} onChoose={chooseTool} />
                </div>
              )}

              {/*
                Last on the page, under everything that works. It is the only
                part of this column that is not a thing you can do right now,
                so it goes where the eye arrives having run out of those.
              */}
              {tool === null && !job.running && files.length > 0 && (
                <div className={onStep("limit")}>
                  <Roadmap />
                </div>
              )}
            </div>

            {/*
              The right column, which used to be a file list and then a thousand
              pixels of nothing.

              Three files is three rows; the column emptied out below them and the
              whole page read as one narrow strip on a wide screen. The explainer
              now stays underneath rather than being swapped out — it is the fact
              that answers "why is my 4.7 MB email bouncing", which is a live
              question while somebody is choosing between 5 and 25 MB, not only
              before they have loaded anything.
            */}
            <aside className="hidden space-y-6 lg:sticky lg:top-14 lg:block lg:self-start">
              {files.length > 0 && (
                <FileList
                  files={files}
                  total={total}
                  onRemove={
                    job.running
                      ? undefined
                      : (id) => setFiles((c) => c.filter((f) => f.id !== id))
                  }
                  onClear={job.running ? undefined : () => setFiles([])}
                />
              )}
              <WhyItBounces />
            </aside>
          </div>
        )}
      </main>

      {idle && <Landing />}

      <footer className="mx-auto mt-16 max-w-5xl px-5 pb-10 text-sm text-ink-soft lg:mt-10">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-edge pt-6">
          <span>
            <span className="font-medium text-ink">{BRAND.name}</span>{" "}
            {BRAND.separator} {BRAND.tagline}
          </span>
          <span>
            Everything here happens on your device. Your documents are never
            uploaded.
          </span>
        </div>
        <nav className="flex flex-wrap gap-x-5">
          {[
            ["/legal/privacy", "Privacy"],
            ["/legal/terms", "Terms"],
            ["/legal/refunds", "Refunds"],
          ].map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className="inline-flex min-h-[44px] items-center transition-colors duration-150 hover:text-accent"
            >
              {label}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}

/** The worker died. What finished is safe, and what did not is named. */
function Interrupted({
  done,
  unfinished,
  onRetry,
}: {
  done: number;
  unfinished: readonly string[];
  onRetry: () => void;
}) {
  return (
    <section role="alert" className="rounded-[12px] border border-wont/40 bg-wont/5 p-4 text-sm leading-relaxed">
      <h2 className="font-semibold">
        This stopped with {unfinished.length} file{unfinished.length === 1 ? "" : "s"} left to do
      </h2>
      <p className="mt-1 text-ink-soft">
        Most often the device ran out of memory.{" "}
        {done > 0 && `The ${done} already finished ${done === 1 ? "is" : "are"} kept. `}
        Closing other tabs helps.
      </p>
      <ul className="mt-2 max-h-40 overflow-y-auto">
        {unfinished.map((name, i) => (
          <li key={`${name}-${i}`} className="truncate">{name}</li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex min-h-[44px] items-center rounded-[12px] bg-accent px-5 font-medium text-accent-ink"
      >
        Try the rest again
      </button>
    </section>
  );
}

/**
 * The most interesting true thing about the product, stated plainly.
 *
 * It sits where the file list will go, so an empty right column says something
 * useful instead of holding space. It is also the fact that explains why a
 * carefully-sized attachment still bounces, which is the exact confusion that
 * brought most people here.
 */
function WhyItBounces() {
  return (
    <section className="rounded-[12px] border border-edge bg-surface p-5">
      <h2 className="text-sm font-semibold">
        A 5 MB limit is not 5 MB of files
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">
        Mail servers measure the encoded message, and encoding inflates every
        attachment by about 37% before headers are counted. A 5 MB cap is really
        about 3.5 MB of files.
      </p>
      <p className="mt-3 text-sm leading-relaxed text-ink-soft">
        It is why a carefully-trimmed 4.7 MB email still bounces. On the wire it
        weighs <span className="tabular font-medium text-ink">6.4 MB</span>.
      </p>
    </section>
  );
}

/**
 * Real progress only.
 *
 * The count is files actually finished, not an animation. A bar that moves on a
 * timer while somebody waits on a deadline is a lie they can feel.
 */
function Progress({
  done,
  total,
  current,
  onCancel,
}: {
  done: number;
  total: number;
  current: string;
  onCancel: () => void;
}) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <section className="rounded-[12px] border border-edge bg-surface p-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-medium">
          <CircleNotch
            size={15}
            weight="bold"
            className="animate-spin text-accent"
            aria-hidden
          />
          <span className="tabular">
            {done} of {total}
          </span>{" "}
          done
        </p>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] text-sm text-ink-soft transition-colors duration-150 hover:text-wont"
        >
          Cancel
        </button>
      </div>

      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-edge"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>

      {current && (
        <p className="mt-2 truncate text-sm text-ink-soft">{current}</p>
      )}
    </section>
  );
}
