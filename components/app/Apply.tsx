"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { ArrowSquareOut, Plus, X } from "@phosphor-icons/react";
import { isImage } from "@/lib/file-type";
import { useFit } from "@/lib/fit";
import { onPaper, portalById, type Portal, type Profile } from "@/lib/presets";
import { go } from "@/lib/route";
import { ANY } from "@/lib/tools";
import { useWorkspace } from "@/lib/workspace";
import { formatBytes } from "@/lib/bytes";
import { describeRequirement } from "@/modules/prepare/check";
import { Paper } from "@/components/ui/Paper";
import { ActionBar, JobBar, JobLayout } from "./Bars";
import { useStarter } from "./starter";

const CropEditor = dynamic(() => import("./CropEditor").then((m) => m.CropEditor));

/** One application: every file it asks for, with the rule for each, in one place. */
export function Apply({ id }: { id: string }) {
  const portal = portalById(id);
  const { slots, startApplication, job } = useFit();
  if (!portal) {
    return (
      <>
        <JobBar title="Not found" onBack={() => go("", { replace: true })} />
        <main className="px-5 pt-10 text-center">
          <p>There are no rules for that form here. You can set exact rules yourself on the first screen.</p>
        </main>
      </>
    );
  }
  const filled = portal.items.filter((item) => slots.has(item.id)).length;
  return (
    <>
      <JobBar title={portal.name} />
      <JobLayout
        side={
          <>
            <Rules portal={portal} />
            <div className="lg:mt-8">
              <ActionBar note={job.running ? "Something else is still being worked on." : filled === 0 ? "Add the ones you need. You can leave any out." : null}>
                <button
                  type="button"
                  className="btn btn-go btn-big w-full"
                  disabled={filled === 0 || job.running}
                  onClick={() => {
                    startApplication(portal.id);
                    go("fit", { replace: true });
                  }}
                >
                  {filled <= 1 ? "Make it meet the rules" : filled === 2 ? "Make both meet the rules" : `Make all ${filled} meet the rules`}
                </button>
              </ActionBar>
            </div>
          </>
        }
      >
        <p className="mb-2 max-w-prose text-soft lg:mb-6 lg:text-lg">
          {portal.exam}. Add each file and it comes out the size and shape this form accepts.
        </p>
        {portal.note && <p className="mb-2 max-w-prose rounded-control bg-sunk p-4">{portal.note}</p>}
        <ul className="rows">
          {portal.items.map((item) => (
            <Slot key={item.id} item={item} />
          ))}
        </ul>
      </JobLayout>
    </>
  );
}

function Slot({ item }: { item: Profile }) {
  const { slots, fill, edits, edit } = useFit();
  const { get, facts, say } = useWorkspace();
  const { pick } = useStarter();
  const [cropping, setCropping] = useState(false);
  const doc = get(slots.get(item.id) ?? "");
  const fact = doc && facts.get(doc.id);
  const changed = edits.get(item.id);
  const wantsPicture = item.requirement.format === "jpeg";
  const croppable = wantsPicture && fact !== undefined && isImage(fact.kind);
  const needsLook = item.requirement.pixels?.kind === "exact" || item.kind === "signature";

  const add = (): void =>
    pick({ accept: ANY, many: false }, ([id]) => {
      if (!id) return;
      fill(item.id, id);
      // A form that names a shape nearly always needs the picture lined up, so that
      // screen comes to them.
      if (needsLook && wantsPicture) setCropping(true);
    });

  return (
    <li className="py-4" data-slot={item.id}>
      <div className="flex items-center gap-4">
        <button
          type="button"
          className="grid h-18 w-16 flex-none place-items-center rounded-control"
          aria-label={doc ? `Change ${item.label}` : `Add ${item.label}`}
          onClick={add}
        >
          {doc ? (
            <Paper file={doc.file} id={doc.id} width={56} alt="" turn={changed?.turn} crop={changed?.crop} className="max-h-18" />
          ) : (
            <span className="grid h-18 w-14 place-items-center rounded-paper bg-sunk">
              <Plus size={22} weight="bold" aria-hidden />
            </span>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{item.label}</h2>
          <p className="small text-soft">{describeRequirement(item.requirement)}</p>
          {doc && (
            <p className="small mt-0.5 truncate font-medium">
              {doc.name}, {formatBytes(doc.size)}
            </p>
          )}
          {doc && croppable && (
            <p className="small">
              {item.requirement.pixels?.kind === "exact" && !changed && !onPaper(item.kind) && "The edges will be trimmed to this shape. "}
              <button type="button" className="link min-h-[44px]" aria-label={`Line up ${item.label}`} onClick={() => setCropping(true)}>
                Line up
              </button>
            </p>
          )}
        </div>
        {!doc && (
          <button type="button" className="btn btn-plain" onClick={add} aria-label={`Choose ${item.label}`}>
            Add
          </button>
        )}
        {doc && (
          <button
            type="button"
            className="icon-btn -mr-2"
            aria-label={`Take out ${item.label}`}
            onClick={() => {
              const { id } = doc;
              fill(item.id, null);
              say(`Took out ${item.label.toLowerCase()}`, () => fill(item.id, id));
            }}
          >
            <X size={18} weight="bold" aria-hidden />
          </button>
        )}
      </div>
      {item.advice && <p className="small mt-2 pl-20 text-soft">{item.advice}</p>}
      {cropping && doc && croppable && (
        <CropEditor
          file={doc.file}
          title={item.label}
          rule={item.requirement}
          kind={item.kind}
          edit={changed}
          onSave={(next) => {
            edit(item.id, next);
            setCropping(false);
          }}
          onClose={() => setCropping(false)}
        />
      )}
    </li>
  );
}

/** Where the numbers come from, so nobody has to take this site's word for them. */
function Rules({ portal }: { portal: Portal }) {
  const sources = [...new Map(portal.items.map(({ source }) => [source.title, source])).values()];
  const date = new Date(`${portal.verified}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <section className="mt-6 border-t border-line pt-4 lg:mt-0 lg:border-0 lg:pt-0">
      <h2 className="label">Checked on {date}</h2>
      <ul className="small mt-1 grid gap-1 text-soft">
        {sources.map((source) => (
          <li key={source.title}>
            <a className="link inline-flex min-h-[44px] items-center gap-1.5 font-normal" href={source.url} target="_blank" rel="noreferrer">
              {source.title}
              <ArrowSquareOut size={15} className="flex-none" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
      <p className="small mt-1 text-soft">
        Rules change between exams. If your notice says something different, go by the notice and{" "}
        <button type="button" className="link" onClick={() => go("")}>
          set the rules yourself
        </button>
        .
      </p>
    </section>
  );
}
