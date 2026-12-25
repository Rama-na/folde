"use client";

import { useEffect, useState } from "react";
import { useFit } from "@/lib/fit";
import { go } from "@/lib/route";
import { Progress } from "@/components/ui/Gauge";
import { ActionBar, JobBar } from "./Bars";

/** Real progress: files finished, and what is happening to the one in hand. */
export function Working() {
  const { job, asked } = useFit();
  const { done = 0, total = 1, current = "" } = job.progress ?? {};
  // "scan.pdf: converting page 3 of 12"
  const cut = current.lastIndexOf(": ");
  const name = cut > 0 ? current.slice(0, cut) : current;
  const stage = cut > 0 ? current.slice(cut + 2) : "opening it";
  // One file has nothing to count but its own pages or pictures, so those are the figure.
  const count = total === 1 ? /(\w+) (\d+) of (\d+)$/.exec(stage) : null;
  const [at, of] = count ? [Number(count[2]), Number(count[3])] : [done, total];
  const alone = total === 1 && !count;
  return (
    <>
      <JobBar title={asked?.title ?? "Working"} onBack={() => go("", { replace: true })} />
      <main className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-3xl flex-col justify-center px-5 pb-44 lg:min-h-[calc(100dvh-10rem)] lg:pb-10">
        {alone ? (
          <p className="display text-6xl lg:text-8xl" aria-hidden>
            Working
          </p>
        ) : (
          <>
            <p className="figure text-[8.5rem] lg:text-[13rem]" aria-hidden>
              {at}
              <span className="figure-unit text-soft">
                of {of}
                {count ? ` ${count[1]}s` : ""}
              </span>
            </p>
            <div className="mt-8">
              <Progress done={at} total={of} label={count ? `${count[1]} ${at} of ${of}` : `${done} of ${total} files done`} />
            </div>
          </>
        )}
        <div className="mt-5 min-h-[5.5rem]" role="status">
          <p className="truncate text-lg font-semibold">{name || "Starting"}</p>
          <p className="text-soft first-letter:uppercase">{name ? stage : "Getting ready"}</p>
          <Elapsed />
          {job.quiet && <p className="mt-3">Nothing has changed for a while. It may still finish.</p>}
        </div>
        <ActionBar note="This happens on your device. You can look at other screens while it works.">
          <div className="flex gap-3">
            {job.quiet && (
              <button type="button" className="btn btn-go btn-big flex-1" onClick={job.retryRest}>
                Restart what is left
              </button>
            )}
            <button type="button" className="btn btn-plain btn-big flex-1" onClick={job.cancel}>
              Stop
            </button>
          </div>
        </ActionBar>
      </main>
    </>
  );
}

/** Something true that never stands still, for a file that takes a while. */
function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const began = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - began) / 1000)), 1_000);
    return () => clearInterval(timer);
  }, []);
  if (seconds < 3) return null;
  const minutes = Math.floor(seconds / 60);
  return (
    <p className="text-soft" aria-hidden>
      {minutes > 0 ? `${minutes} min ` : ""}
      {seconds % 60} s so far
    </p>
  );
}

/** The browser stopped the work. What finished is safe, and what did not is named. */
export function Interrupted() {
  const { job, asked, again } = useFit();
  const total = asked?.items.length ?? job.unfinished.length;
  const done = total - job.unfinished.length;
  return (
    <>
      <JobBar title="Stopped early" onBack={again} />
      <main className="mx-auto w-full max-w-2xl px-5 pt-6 pb-44 lg:pt-12" role="alert">
        <h2 className="display text-4xl lg:text-5xl">
          {job.unfinished.length} of {total} {total === 1 ? "file" : "files"} left to do
        </h2>
        <p className="mt-4 max-w-prose text-soft">
          The browser stopped partway, most often because the device ran out of memory. Closing other tabs helps.
          {done > 0 && ` The ${done} already finished ${done === 1 ? "is" : "are"} safe in Files.`}
        </p>
        <ul className="rows mt-6">
          {job.unfinished.map((name, i) => (
            <li key={`${name}-${i}`} className="truncate py-3 font-medium">
              {name}
            </li>
          ))}
        </ul>
        <div className="mt-8">
          <ActionBar>
            <button type="button" className="btn btn-go btn-big w-full" onClick={job.retryRest}>
              Try the rest again
            </button>
          </ActionBar>
        </div>
      </main>
    </>
  );
}
