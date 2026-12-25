"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { DotsThreeVertical, Plus } from "@phosphor-icons/react";
import { formatBytes } from "@/lib/bytes";
import { useFit } from "@/lib/fit";
import { go } from "@/lib/route";
import { ANY } from "@/lib/tools";
import { useWorkspace, type Doc } from "@/lib/workspace";
import { canShareNames, downloadAll, shareFiles } from "@/modules/deliver";
import { Paper } from "@/components/ui/Paper";
import { Sheet } from "@/components/ui/Sheet";
import { ActionBar } from "./Bars";
import { OtherJobs } from "./Fit";
import { LinkButton } from "./LinkButton";
import { RenameSheet } from "./RenameSheet";
import { useStarter } from "./starter";

const Viewer = dynamic(() => import("./Viewer").then((m) => m.Viewer));

/** Everything from this visit: what was brought, and what was made from it. */
export function FilesScreen() {
  const { docs, remove } = useWorkspace();
  const { choose, again, job } = useFit();
  const { pick } = useStarter();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [acting, setActing] = useState(false);
  const picked = docs.filter((doc) => chosen.includes(doc.id));
  const made = docs.filter((doc) => doc.made !== null);
  const brought = docs.filter((doc) => doc.made === null);
  const add = (): void => pick({ accept: ANY, many: true }, () => undefined);
  const toggle = (id: string): void => setChosen((now) => (now.includes(id) ? now.filter((other) => other !== id) : [...now, id]));

  if (docs.length === 0) {
    return (
      <main className="mx-auto max-w-lg px-5 pt-14 pb-32 text-center lg:pt-32">
        <Stack />
        <h1 className="display mt-9 text-4xl">Nothing here yet</h1>
        <p className="mx-auto mt-3 max-w-[34ch] text-soft">
          Files you open and files you make stay here until you close this tab. Then they are gone from here, and nothing is kept.
        </p>
        <button type="button" className="btn btn-go btn-big mt-8 w-full max-w-xs" onClick={add}>
          Add files
        </button>
      </main>
    );
  }

  const list = (title: string, items: readonly Doc[]) =>
    items.length > 0 && (
      <section aria-label={title} className="mt-8 first-of-type:mt-6">
        <h2 className="label text-soft">{title}</h2>
        <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(138px,1fr))] gap-x-5 gap-y-7 lg:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">
          {items.map((doc) => (
            <Card key={doc.id} doc={doc} chosen={chosen.includes(doc.id)} onToggle={() => toggle(doc.id)} />
          ))}
        </ul>
      </section>
    );

  return (
    <main className="mx-auto max-w-[1360px] px-5 pt-3 pb-52 lg:px-10 lg:pt-10 lg:pb-32">
      <div className="flex items-end justify-between gap-4">
        <h1 className="display text-[2.5rem] lg:text-6xl">Files</h1>
        <button type="button" className="btn btn-plain" onClick={add}>
          <Plus size={18} weight="bold" aria-hidden />
          Add
        </button>
      </div>
      <p className="mt-2 text-soft">Here until you close this tab.</p>
      {list("Made here", made)}
      {list("Yours", brought)}

      {picked.length > 0 && (
        <div className="lg:sticky lg:bottom-8 lg:mx-auto lg:mt-10 lg:max-w-md lg:rounded-[20px] lg:bg-surface lg:p-3 lg:shadow-[0_8px_40px_rgb(0_0_0/0.18)]">
          <ActionBar tabs>
            <div className="flex gap-3">
              <button type="button" className="btn btn-go btn-big flex-1" onClick={() => setActing(true)}>
                Use {picked.length === 1 ? "this file" : `these ${picked.length}`}
              </button>
              <button type="button" className="btn btn-plain btn-big" onClick={() => setChosen([])}>
                Clear
              </button>
            </div>
          </ActionBar>
        </div>
      )}
      {acting && picked.length > 0 && (
        <Sheet title={picked.length === 1 ? picked[0].name : `${picked.length} files`} onClose={() => setActing(false)}>
          <div className="grid gap-3">
            <button
              type="button"
              className="btn btn-go btn-big"
              disabled={job.running}
              onClick={() => {
                again();
                choose(picked.map((doc) => doc.id));
                go("fit");
              }}
            >
              Fit a limit
            </button>
            <div className="flex gap-3">
              <button type="button" className="btn btn-save flex-1" onClick={() => void downloadAll(picked)}>
                Save
              </button>
              {canShareNames(picked.map((doc) => doc.name)) && (
                <button type="button" className="btn btn-plain flex-1" onClick={() => void shareFiles(picked, "Documents")}>
                  Share
                </button>
              )}
              <button
                type="button"
                className="btn btn-plain flex-1"
                onClick={() => {
                  remove(picked.map((doc) => doc.id));
                  setChosen([]);
                  setActing(false);
                }}
              >
                Remove
              </button>
            </div>
          </div>
          <LinkButton files={picked} className="btn btn-plain mt-3 w-full" />
          <OtherJobs docs={picked} heading="Or use them for" />
        </Sheet>
      )}
    </main>
  );
}

function Card({ doc, chosen, onToggle }: { doc: Doc; chosen: boolean; onToggle: () => void }) {
  const { facts, remove } = useWorkspace();
  const [looking, setLooking] = useState(false);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const fact = facts.get(doc.id);
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-pressed={chosen}
        aria-label={`Choose ${doc.name}`}
        className={`grid h-44 w-full place-items-center rounded-control p-3 transition-shadow lg:h-56 ${chosen ? "bg-sunk shadow-[inset_0_0_0_3px_var(--color-ink)]" : "bg-sunk"}`}
        onClick={onToggle}
      >
        <Paper file={doc.file} id={doc.id} width={108} alt="" locked={fact?.locked} className="max-h-38 lg:max-h-50" />
      </button>
      <div className="mt-2 flex items-start gap-1">
        <button type="button" className="min-h-[44px] min-w-0 flex-1 text-left" onClick={() => setLooking(true)} aria-label={`Look at ${doc.name}`}>
          <span className="block truncate font-semibold">{doc.name}</span>
          <span className="small block truncate text-soft">
            {formatBytes(doc.size)}
            {doc.made && `, ${doc.made.charAt(0).toLowerCase()}${doc.made.slice(1)}`}
          </span>
        </button>
        <button type="button" className="icon-btn -mr-2" aria-label={`More for ${doc.name}`} onClick={() => setMenu(true)}>
          <DotsThreeVertical size={22} weight="bold" aria-hidden />
        </button>
      </div>
      {looking && <Viewer doc={doc} onClose={() => setLooking(false)} />}
      {renaming && <RenameSheet doc={doc} onClose={() => setRenaming(false)} />}
      {menu && (
        <Sheet title={doc.name} onClose={() => setMenu(false)}>
          <ul className="rows">
            {(
              [
                ["Look at it", () => setLooking(true)],
                ["Rename", () => setRenaming(true)],
                ["Save", () => void downloadAll([doc])],
                ["Remove from here", () => remove([doc.id])],
              ] as const
            ).map(([label, act]) => (
              <li key={label}>
                <button
                  type="button"
                  className="row-btn text-lg font-semibold"
                  onClick={() => {
                    setMenu(false);
                    act();
                  }}
                >
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </li>
  );
}

/** Blank sheets, waiting. */
function Stack() {
  return (
    <div aria-hidden className="relative mx-auto h-40 w-40">
      {[-9, 7, 0].map((tilt, i) => (
        <span key={tilt} className="paper absolute inset-x-6 inset-y-0" style={{ transform: `rotate(${tilt}deg)`, zIndex: i }}>
          {i === 2 && <span className="ruled absolute inset-x-0 bottom-6 h-7" />}
        </span>
      ))}
    </div>
  );
}
