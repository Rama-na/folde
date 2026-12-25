"use client";

import { useState } from "react";
import { CaretRight, Camera, X } from "@phosphor-icons/react";
import { formatBytes, rawAttachmentBudget } from "@/lib/bytes";
import { useFit } from "@/lib/fit";
import { MAIL_PRESETS, PORTALS, UPLOAD_PRESETS } from "@/lib/presets";
import { go } from "@/lib/route";
import { GROUPS, TOOLS } from "@/lib/tools";
import { describeRequirement } from "@/modules/prepare/check";
import { Figure } from "@/components/ui/Figure";
import { Tape } from "@/components/ui/Tape";
import { ActionBar } from "./Bars";
import { RuleSheet } from "./RuleSheet";
import { useStarter } from "./starter";
import { TOOL_ICONS } from "./ToolIcons";

const FORM_STOPS = UPLOAD_PRESETS.map((preset) => preset.bytes);
const MAIL_STOPS = MAIL_PRESETS.map((preset) => preset.bytes);

/** The two questions a stranger has before choosing a file: what it costs, and where it goes. */
const PROMISE = "Free. Your PDFs and photos stay on this device.";

/** Name the limit, hand over the files. Everything else is further down or one tap away. */
export function Home() {
  const { job, asked, finished, chosen, goal } = useFit();
  const { pickToFit, photograph } = useStarter();
  const underway = job.running || job.phase === "done" || job.phase === "interrupted";

  return (
    <main className="pb-52 lg:pb-0">
      {(underway || chosen.length > 0) && (
        <div className="mx-auto max-w-[1360px] px-5 pb-2 lg:px-10">
          <button
            type="button"
            className="flex min-h-[52px] w-full items-center justify-between gap-4 rounded-control bg-sunk px-4 text-left font-semibold"
            onClick={() => go("fit")}
          >
            <span className="truncate">
              {job.running
                ? `Working on ${asked?.items.length ?? 0} ${asked?.items.length === 1 ? "file" : "files"}`
                : underway
                  ? `Your last ${finished.length === 1 ? "file is" : `${finished.length} files are`} here`
                  : `Carry on with ${chosen.length} ${chosen.length === 1 ? "file" : "files"}`}
            </span>
            <CaretRight size={18} weight="bold" aria-hidden />
          </button>
        </div>
      )}

      <Limit />

      <div className="mx-auto max-w-[1360px] px-5 lg:px-10">
        {goal.mode === "upload" && (
          <section className="pt-5 lg:hidden">
            <Forms />
          </section>
        )}
        <ActionBar tabs note={<span className="lg:hidden">{PROMISE}</span>}>
          <div className="flex gap-3 lg:hidden">
            <button type="button" className="btn btn-go btn-big flex-1" onClick={() => pickToFit()}>
              Choose files
            </button>
            <button type="button" className="btn btn-plain btn-big !px-0 w-[60px]" aria-label="Take a photo" onClick={photograph}>
              <Camera size={24} weight="bold" aria-hidden />
            </button>
          </div>
        </ActionBar>
        <EverythingElse />
      </div>
    </main>
  );
}

/** The limit itself: the largest thing on the screen, because it is the whole question. */
function Limit() {
  const { goal, setGoal, rule, setRule } = useFit();
  const { pickToFit } = useStarter();
  const [exact, setExact] = useState(false);
  const mail = goal.mode === "mail";
  const value = mail ? goal.mail : (rule?.maxBytes ?? goal.upload);

  return (
    <section aria-labelledby="ask">
      <div className="mx-auto grid max-w-[1360px] px-5 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-16 lg:px-10">
        <div>
          <div role="tablist" aria-label="Where the files are going" className="segments pt-1 lg:pt-6">
            {(["upload", "mail"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={goal.mode === mode}
                onClick={() => setGoal({ mode })}
              >
                {mode === "mail" ? "For an email" : "For a form"}
              </button>
            ))}
          </div>
          <div className="pt-6 pb-4 text-center lg:pt-14 lg:pb-12 lg:text-left">
            <h1 id="ask" className="text-lg font-medium text-soft lg:text-2xl">
              Make my files fit {mail ? "an email limit of" : "under"}
            </h1>
            <button
              type="button"
              className="mt-4 rounded-control lg:mt-6"
              aria-label={`${formatBytes(value)}. Change the limit`}
              onClick={() => setExact(true)}
            >
              <Figure bytes={value} className="[--max:9.25rem] lg:[--max:clamp(13rem,20vw,18rem)]" />
            </button>
            <div className="mt-4 min-h-[44px] lg:mt-8">
              {mail ? (
                <div className="text-soft">
                  <p className="small mx-auto max-w-[36ch] lg:mx-0 lg:text-base">
                    Files get heavier inside an email. About {formatBytes(rawAttachmentBudget(goal.mail, 1))} of them fills {formatBytes(goal.mail)}, and that is counted for you.
                  </p>
                  <Typed onType={() => setExact(true)}>another limit</Typed>
                </div>
              ) : rule ? (
                <span className="inline-flex items-center gap-1 rounded-control bg-sunk pl-4 font-semibold">
                  <button type="button" className="min-h-[44px]" onClick={() => setExact(true)}>
                    {describeRequirement(rule)}
                  </button>
                  <button type="button" className="icon-btn" aria-label="Clear these rules" onClick={() => setRule(null)}>
                    <X size={16} weight="bold" aria-hidden />
                  </button>
                </span>
              ) : (
                <Typed onType={() => setExact(true)}>your form&apos;s rules</Typed>
              )}
            </div>
          </div>
        </div>

        <div className="hidden content-end pb-12 lg:grid">
          {!mail && <Forms />}
          <button type="button" className="btn btn-go btn-big mt-10 w-full" onClick={() => pickToFit()}>
            Choose files
          </button>
          <p className="small mt-3 text-center text-soft">{PROMISE} You can drop them anywhere on this page.</p>
        </div>
      </div>

      <div className="pt-3">
        <Tape
          stops={mail ? MAIL_STOPS : FORM_STOPS}
          value={value}
          label={mail ? "Email limit" : "Size limit"}
          onChange={(bytes) => (mail ? setGoal({ mail: bytes }) : rule ? setRule({ ...rule, maxBytes: bytes }) : setGoal({ upload: bytes }))}
        />
      </div>
      {exact && <RuleSheet onClose={() => setExact(false)} />}
    </section>
  );
}

/** Says that the tape moves, and offers the keyboard to anybody who would rather type. */
function Typed({ children, onType }: { children: React.ReactNode; onType: () => void }) {
  return (
    <p className="text-soft">
      Slide the tape, or{" "}
      <button type="button" className="link min-h-[44px] text-ink" onClick={onType}>
        type {children}
      </button>
    </p>
  );
}

function Forms() {
  return (
    <div>
      <h2 className="label">Filling in one of these? Use its own rules.</h2>
      <ul className="choices mt-3">
        {PORTALS.map((portal) => (
          <li key={portal.id}>
            <button type="button" className="choice" onClick={() => go(`apply/${portal.id}`)}>
              {portal.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Desktop only. On a phone this is the next tab, and a long page would hide it. */
function EverythingElse() {
  const { open } = useStarter();
  return (
    <section aria-label="Tools" className="hidden grid-cols-3 gap-16 pt-14 pb-20 lg:grid">
      {GROUPS.map((group) => (
        <div key={group.name}>
          <h2 className="label text-soft">{group.name}</h2>
          <ul className="rows mt-2">
            {group.tools.map((id) => {
              const Icon = TOOL_ICONS[id];
              return (
                <li key={id}>
                  <button type="button" className="row-btn group" onClick={() => open(id)}>
                    <Icon size={24} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{TOOLS[id].label}</span>
                      <span className="small block text-soft">{TOOLS[id].detail}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

