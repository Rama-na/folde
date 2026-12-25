"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { largestSendableFile, type PackItem } from "@/modules/pack";
import { planDelivery } from "@/modules/pack/strategy";
import type { AnalysedFile } from "@/modules/tools/offer";
import type { Edit } from "@/modules/prepare/types";
import type { FileOutcome, WorkerFile } from "@/workers/protocol";
import { formatBytes } from "./bytes";
import { useGoal, type Goal } from "./goal";
import { onPaper, portalById, type Profile, type Requirement } from "./presets";
import { useShrinkJob } from "./use-shrink-job";
import { useWorkspace, type Doc } from "./workspace";

/**
 * Fitting files to a limit: what is chosen, what is running, and what came back.
 *
 * It lives above the screens, so leaving the screen does not stop the work. Somebody
 * who opens another tool halfway through forty files comes back to a job that carried on.
 */

/** What a run was asked for. Kept with its results, because the dial can move after. */
export interface Asked {
  mode: "form" | "mail";
  /** The size limit, for a mail job the limit on the whole message. */
  limit: number;
  title: string;
  /** Which form, when it was one of ours. */
  portal: string | null;
  items: readonly { id: string; source: string; name: string; label: string | null; rule: Requirement | null }[];
}

export interface Finished {
  outcome: FileOutcome;
  /** The finished file in the workspace. Missing when there is nothing to hand back. */
  doc: Doc | undefined;
  /** The file it was made from. */
  source: string;
  label: string | null;
  rule: Requirement | null;
}

interface Fit {
  goal: Goal;
  setGoal(change: Partial<Goal>): void;
  /** Exact rules typed in by hand. They win over the dial until cleared. */
  rule: Requirement | null;
  setRule(rule: Requirement | null): void;

  /** Files picked for the plain "fit a limit" job, in order. */
  chosen: readonly Doc[];
  choose(ids: readonly string[]): void;
  include(ids: readonly string[]): void;
  exclude(id: string): void;
  replace(id: string, by: string): void;

  edits: ReadonlyMap<string, Edit>;
  edit(key: string, edit: Edit): void;

  /** Which file is in which place on a form's list. Keyed by profile. */
  slots: ReadonlyMap<string, string>;
  fill(profile: string, id: string | null): void;

  /** What will happen, said before it does. */
  plan: string | null;
  start(): void;
  startApplication(portal: string): void;

  job: ReturnType<typeof useShrinkJob>;
  asked: Asked | null;
  finished: readonly Finished[];
  /** Put the results away and go back to choosing. The files stay. */
  again(): void;
}

const Context = createContext<Fit | null>(null);

export function useFit(): Fit {
  const fit = useContext(Context);
  if (!fit) throw new Error("useFit needs a FitProvider above it");
  return fit;
}

export function FitProvider({ children }: { children: React.ReactNode }) {
  const workspace = useWorkspace();
  const { keep } = workspace;
  const job = useShrinkJob();
  const [goal, changeGoal] = useGoal();
  const [rule, setRule] = useState<Requirement | null>(null);
  const [ids, setIds] = useState<readonly string[]>([]);
  const [edits, setEdits] = useState<ReadonlyMap<string, Edit>>(new Map());
  const [slots, setSlots] = useState<ReadonlyMap<string, string>>(new Map());
  const [asked, setAsked] = useState<Asked | null>(null);
  const [kept, setKept] = useState<ReadonlyMap<string, string>>(new Map());

  const chosen = useMemo(
    () => ids.flatMap((id) => workspace.docs.find((doc) => doc.id === id) ?? []),
    [ids, workspace.docs],
  );

  const setGoal = useCallback(
    (change: Partial<Goal>) => {
      setRule(null);
      changeGoal(change);
    },
    [changeGoal],
  );

  // A finished file joins the others as soon as the job is over, so it can go straight
  // into something else.
  const { phase, outcomes } = job;
  const stored = useRef<readonly FileOutcome[] | null>(null);
  useEffect(() => {
    if ((phase !== "done" && phase !== "interrupted") || !asked) return;
    const fresh = outcomes.filter((outcome) => outcome.ok && !stored.current?.includes(outcome));
    stored.current = outcomes;
    if (fresh.length === 0) return;
    const made = asked.mode === "mail" ? `For an email under ${formatBytes(asked.limit)}` : asked.title;
    // A file that already fitted is the same file, not a second copy of it.
    const from = (outcome: FileOutcome) => asked.items.find(({ id }) => id === outcome.id);
    const changed = fresh.filter((outcome) => outcome.rung !== "passthrough" || from(outcome)?.name !== outcome.name);
    const ids = keep(changed.map(({ name, file }) => ({ name, file })), made);
    setKept((before) => {
      const next = new Map(before);
      for (const outcome of fresh) next.set(outcome.id, ids[changed.indexOf(outcome)] ?? from(outcome)?.source ?? "");
      return next;
    });
  }, [phase, outcomes, asked, keep]);

  const items = useMemo((): PackItem[] => chosen.map(({ id, name, size }) => ({ id, name, size })), [chosen]);
  const delivery = useMemo(
    () => (goal.mode === "mail" && items.length > 0 ? planDelivery(items, { cap: goal.mail }) : null),
    [goal, items],
  );

  const begin = useCallback(
    (next: Asked, files: WorkerFile[], splitBelow: number | null) => {
      stored.current = null;
      setKept(new Map());
      setAsked(next);
      job.run({ files, splitBelow });
    },
    [job],
  );

  const start = useCallback(() => {
    if (chosen.length === 0) return;
    if (goal.mode === "mail" && delivery) {
      begin(
        {
          mode: "mail",
          limit: goal.mail,
          title: `Under ${formatBytes(goal.mail)} an email`,
          portal: null,
          items: chosen.map((doc) => ({ id: doc.id, source: doc.id, name: doc.name, label: null, rule: null })),
        },
        chosen.map((doc) => {
          const target = delivery.targets.get(doc.id) ?? null;
          return { ...pick(doc), task: target === null ? { kind: "leave" } : { kind: "fit", target } };
        }),
        largestSendableFile(goal.mail),
      );
      return;
    }
    const wanted: Requirement = rule ?? { maxBytes: goal.upload, format: "same" };
    begin(
      {
        mode: "form",
        limit: wanted.maxBytes,
        title: `Under ${formatBytes(wanted.maxBytes)}`,
        portal: null,
        items: chosen.map((doc) => ({ id: doc.id, source: doc.id, name: doc.name, label: null, rule: wanted })),
      },
      chosen.map((doc) => ({ ...pick(doc), task: { kind: "meet", rule: wanted, edit: edits.get(doc.id) } })),
      null,
    );
  }, [begin, chosen, delivery, edits, goal, rule]);

  const startApplication = useCallback(
    (id: string) => {
      const portal = portalById(id);
      if (!portal) return;
      const ready = portal.items.flatMap((item): { item: Profile; doc: Doc }[] => {
        const doc = workspace.get(slots.get(item.id) ?? "");
        return doc ? [{ item, doc }] : [];
      });
      if (ready.length === 0) return;
      begin(
        {
          mode: "form",
          limit: Math.max(...ready.map(({ item }) => item.requirement.maxBytes)),
          title: portal.name,
          portal: id,
          items: ready.map(({ item, doc }) => ({ id: item.id, source: doc.id, name: doc.name, label: item.label, rule: item.requirement })),
        },
        // Keyed by the place on the form and not by the file: one scan may fill two.
        ready.map(({ item, doc }) => ({
          ...pick(doc),
          id: item.id,
          name: item.saveAs ? item.saveAs + (/\.\w+$/.exec(doc.name)?.[0] ?? "") : doc.name,
          task: { kind: "meet", rule: item.requirement, edit: edits.get(item.id) ?? (onPaper(item.kind) ? { whole: true } : undefined) },
        })),
        null,
      );
    },
    [begin, edits, slots, workspace],
  );

  const finished = useMemo((): Finished[] => {
    if (!asked) return [];
    return outcomes.map((outcome) => {
      const item = asked.items.find(({ id }) => id === outcome.id.split("~")[0]);
      return {
        outcome,
        doc: workspace.docs.find((doc) => doc.id === kept.get(outcome.id)),
        source: item?.source ?? "",
        label: item?.label ?? null,
        rule: item?.rule ?? null,
      };
    });
  }, [asked, outcomes, kept, workspace.docs]);

  const value: Fit = {
    goal,
    setGoal,
    rule,
    setRule,
    chosen,
    choose: useCallback((next: readonly string[]) => setIds([...new Set(next)]), []),
    include: useCallback((next: readonly string[]) => setIds((now) => [...new Set([...now, ...next])]), []),
    exclude: useCallback((id: string) => setIds((now) => now.filter((other) => other !== id)), []),
    replace: useCallback((id: string, by: string) => setIds((now) => now.map((other) => (other === id ? by : other))), []),
    edits,
    edit: useCallback((key: string, edit: Edit) => setEdits((now) => new Map(now).set(key, edit)), []),
    slots,
    fill: useCallback((profile: string, id: string | null) => {
      setSlots((now) => {
        const next = new Map(now);
        if (id) next.set(profile, id);
        else next.delete(profile);
        return next;
      });
      // A crop belongs to the picture it was drawn on.
      setEdits((now) => {
        const next = new Map(now);
        next.delete(profile);
        return next;
      });
    }, []),
    plan: planText(goal, rule, chosen, workspace.facts, delivery?.reason ?? null),
    start,
    startApplication,
    job,
    asked,
    finished,
    again: job.reset,
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

const pick = ({ id, name, file }: Doc) => ({ id, name, file });

function planText(
  goal: Goal,
  rule: Requirement | null,
  chosen: readonly Doc[],
  facts: ReadonlyMap<string, AnalysedFile>,
  delivery: string | null,
): string | null {
  if (chosen.length === 0) return null;
  if (goal.mode === "mail") return delivery;
  const limit = rule?.maxBytes ?? goal.upload;
  // A form wants JPG, so any other kind of photo is converted however small it is.
  const stays = (doc: Doc): boolean => {
    const fact = facts.get(doc.id);
    return fact?.kind === "jpeg" || (fact?.kind === "pdf" && Boolean(fact.pages) && !fact.locked);
  };
  const small = chosen.filter((doc) => doc.size <= limit && stays(doc)).length;
  if (rule) return "Each file is checked against every rule you set.";
  // The mistake that costs a second rejection: a photo at the size a certificate may be.
  const kinds = new Set(chosen.flatMap((doc) => facts.get(doc.id)?.kind ?? []));
  if (kinds.has("pdf") && kinds.size > 1) return "All of these get the same limit. If your form has another one for photos, do those on their own.";
  if (small === 0) return null;
  if (small === chosen.length) {
    return chosen.length === 1
      ? "This is already small enough, so it will be left as it is."
      : "These are already small enough, so they will be left as they are.";
  }
  if (small === 1) return `${chosen.find((doc) => doc.size <= limit && stays(doc))?.name} is already small enough and will be left alone.`;
  return `${small} of these are already small enough and will be left alone.`;
}
