"use client";

import { useCallback, useEffect, useState } from "react";
import { DownloadSimple } from "@phosphor-icons/react";
import { api, inWords, refresh, request, signOut, useAccount, type Me } from "@/lib/account";
import { formatBytes } from "@/lib/bytes";
import { planById } from "@/lib/plans";
import { go } from "@/lib/route";
import { useWorkspace } from "@/lib/workspace";
import { downloadFile } from "@/modules/deliver";
import { JobBar } from "./Bars";
import { Plans } from "./Plans";
import { SignIn } from "./SignIn";

const day = (at: number): string => new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const moment = (at: number): string => new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Who somebody is here, what they have paid for, and everything we keep about them. */
export function Account() {
  const account = useAccount();
  return (
    <>
      <JobBar title="Account" />
      <main className="mx-auto w-full max-w-[1360px] px-5 pt-2 pb-24 lg:px-10 lg:pt-6">
        {account.state === "loading" ? (
          <div aria-label="Loading" className="skeleton h-40 max-w-2xl rounded-control" />
        ) : account.state === "down" ? (
          <div className="max-w-xl">
            <p className="text-lg font-semibold">Your account cannot be reached</p>
            <p className="mt-1 text-soft">Every tool still works, because they run on this device. Only the sent log, plans and links have to wait.</p>
            <button type="button" className="btn btn-go btn-big mt-6 w-full sm:w-auto" onClick={() => void refresh()}>
              Try again
            </button>
          </div>
        ) : account.state === "out" ? (
          <div className="grid gap-10 lg:grid-cols-[400px_minmax(0,1fr)] lg:gap-16">
            <div>
              <p className="mb-6">An account is only for sending emails, keeping a record of them, and making links. Everything else works without one.</p>
              <SignIn offered={account.offered} />
            </div>
            <Plans current="free" />
          </div>
        ) : account.state === "in" ? (
          <Inside me={account.me} billing={account.offered.billing} links={account.offered.links} />
        ) : null}
      </main>
    </>
  );
}

function Inside({ me, billing, links }: { me: Me; billing: boolean; links: boolean }) {
  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_1fr] lg:gap-x-16">
      <div className="min-w-0 lg:col-start-2">
        <Usage me={me} billing={billing} />
      </div>
      <div className="grid min-w-0 content-start gap-12 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <Log />
        {links && me.allowance.links && <Links />}
        {me.role === "owner" && me.team && planById(me.plan).people > 1 && <Team me={me} />}
        {me.role !== "member" && billing && (
          <section>
            <h2 className="title mb-4">Plans</h2>
            <Plans current={me.plan} />
          </section>
        )}
      </div>
      <div className="min-w-0 lg:col-start-2">
        <Yours me={me} />
      </div>
    </div>
  );
}

/** One line of trouble for a section, and the running of something that might cause it. */
function useAttempt(): [string | null, boolean, (work: () => Promise<void>) => Promise<void>] {
  const [trouble, setTrouble] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setTrouble(null);
    try {
      await work();
    } catch (error) {
      setTrouble(inWords(error));
    } finally {
      setBusy(false);
    }
  }, []);
  return [trouble, busy, attempt];
}
const Trouble = ({ text }: { text: string | null }) =>
  text && (
    <p role="alert" className="mt-3 font-medium text-miss">
      {text}
    </p>
  );

function Usage({ me, billing }: { me: Me; billing: boolean }) {
  const [trouble, busy, attempt] = useAttempt();
  const [stopping, setStopping] = useState(false);
  const { emails } = me.allowance;
  return (
    <section aria-label="Your plan">
      {emails > 0 ? (
        <>
          <p className="figure text-8xl">
            {me.used.toLocaleString("en-IN")}
            <span className="figure-unit">of {emails.toLocaleString("en-IN")}</span>
          </p>
          <div className="mt-4 h-3 bg-sunk" role="img" aria-label={`${me.used} of ${emails} emails used`}>
            <div className="h-full bg-ink" style={{ width: `${Math.min(100, (me.used / emails) * 100)}%` }} />
          </div>
          <p className="mt-3 text-soft">emails sent this month{me.role !== "none" ? ` on the ${planById(me.plan).name} plan` : ""}</p>
        </>
      ) : (
        <p>You are on the free plan. Every tool that works on your device is included.</p>
      )}
      {me.role === "member" && <p className="mt-2 text-soft">You share this with your team.</p>}
      {me.subscription?.live && (
        <p className="mt-2 text-soft">
          {me.subscription.ends ? `It works until ${day(me.subscription.ends)}, and then stops. No more payments are due.` : me.subscription.renews ? `Renews on ${day(me.subscription.renews)}.` : ""}
        </p>
      )}
      {billing && me.role === "owner" && me.subscription?.live && !me.subscription.ends && (
        stopping ? (
          <div className="mt-3 grid gap-3">
            <p>
              No more payments will be taken. {planById(me.plan).name} keeps working until the end of the month you have paid for. This cannot be undone, but you can
              choose a plan again after that.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="btn btn-line text-miss"
                disabled={busy}
                onClick={() =>
                  void attempt(async () => {
                    await api("POST", "/v1/billing/cancel", {});
                    await refresh();
                    setStopping(false);
                  })
                }
              >
                Cancel {planById(me.plan).name}
              </button>
              <button type="button" className="btn btn-plain" onClick={() => setStopping(false)}>
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="link mt-1 min-h-[44px]" onClick={() => setStopping(true)}>
            Cancel the plan
          </button>
        )
      )}
      <Trouble text={trouble} />
    </section>
  );
}

interface Sent {
  id: string; name: string; parts: number; files: number; bytes: number; sent: number; failed: number; unknown: number; label: string | null; created_at: number;
}

function Log() {
  const [sends, setSends] = useState<Sent[] | null>(null);
  const [more, setMore] = useState(false);
  const [trouble, busy, attempt] = useAttempt();
  const load = useCallback(
    (before?: number) =>
      attempt(async () => {
        const page = await api<{ sends: Sent[]; more: boolean }>("GET", `/v1/sends${before ? `?before=${before}` : ""}`);
        setSends((now) => [...(before ? (now ?? []) : []), ...page.sends]);
        setMore(page.more);
      }),
    [attempt],
  );
  useEffect(() => void load(), [load]);
  return (
    <section>
      <div className="flex items-center justify-between gap-4">
        <h2 className="title">Sent log</h2>
        {sends && sends.length > 0 && (
          <button
            type="button"
            className="btn btn-plain"
            onClick={() => void attempt(async () => downloadFile({ name: "sent.csv", file: await (await request("GET", "/v1/sends.csv")).blob() }))}
          >
            <DownloadSimple size={19} weight="bold" aria-hidden />
            CSV
          </button>
        )}
      </div>
      {!sends && !trouble && <div aria-label="Loading" className="skeleton mt-4 h-24 rounded-control" />}
      {sends?.length === 0 && <p className="mt-2 max-w-prose text-soft">Nothing sent yet. When you send emails from here, this will list when, how many and how large. It never lists the files or who they went to.</p>}
      {sends && sends.length > 0 && (
        <ul className="rows mt-2">
          {sends.map((send) => {
            const waiting = send.parts - send.sent - send.unknown;
            return (
              <li key={send.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-3.5">
                <span className="min-w-0 font-semibold break-words">{send.label ?? moment(send.created_at)}</span>
                <span className={`font-semibold ${send.sent === send.parts ? "text-pass" : send.unknown > 0 ? "" : "text-miss"}`}>
                  {send.sent === send.parts ? "Sent" : send.unknown > 0 ? "Not certain" : `${waiting} not sent`}
                </span>
                <span className="small col-span-2 text-soft">
                  {send.label ? `${moment(send.created_at)}, ` : ""}
                  {send.parts} {send.parts === 1 ? "email" : "emails"}, {send.files} {send.files === 1 ? "file" : "files"}, {formatBytes(send.bytes)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {more && sends && (
        <button type="button" className="btn btn-plain mt-3 w-full" disabled={busy} onClick={() => void load(sends[sends.length - 1].created_at)}>
          Show older
        </button>
      )}
      <Trouble text={trouble} />
    </section>
  );
}

interface Live {
  id: string; bytes: number; opens: number; max_opens: number; created_at: number; expires_at: number;
}

function Links() {
  const [links, setLinks] = useState<Live[] | null>(null);
  const [trouble, busy, attempt] = useAttempt();
  const load = useCallback(() => attempt(async () => setLinks((await api<{ links: Live[] }>("GET", "/v1/links")).links)), [attempt]);
  useEffect(() => void load(), [load]);
  return (
    <section>
      <h2 className="title">Links</h2>
      {links?.length === 0 && <p className="mt-2 max-w-prose text-soft">No links are open. You can make one from any finished files, or from Files.</p>}
      {links && links.length > 0 && (
        <ul className="rows mt-2">
          {links.map((link) => (
            <li key={link.id} className="flex items-center justify-between gap-4 py-3">
              <span className="min-w-0">
                <span className="block font-semibold">
                  {formatBytes(link.bytes)}, made {moment(link.created_at)}
                </span>
                <span className="small block text-soft">
                  Opened {link.opens} of {link.max_opens} times. Ends {moment(link.expires_at)}.
                </span>
              </span>
              <button
                type="button"
                className="btn btn-plain flex-none"
                disabled={busy}
                aria-label={`Switch off the link made ${moment(link.created_at)}`}
                onClick={() =>
                  void attempt(async () => {
                    await request("DELETE", `/v1/links/${link.id}`);
                    setLinks((now) => now?.filter(({ id }) => id !== link.id) ?? null);
                  })
                }
              >
                Switch off
              </button>
            </li>
          ))}
        </ul>
      )}
      <Trouble text={trouble} />
    </section>
  );
}

function Team({ me }: { me: Me }) {
  const { say } = useWorkspace();
  const [trouble, busy, attempt] = useAttempt();
  const [invite, setInvite] = useState<string | null>(null);
  const places = planById(me.plan).people;
  const people = me.team ?? [];
  return (
    <section>
      <h2 className="title">Team</h2>
      <p className="mt-1 text-soft">
        {people.length + 1} of {places} places used. Everybody shares the plan, and you can see how much each person has sent.
      </p>
      <ul className="rows mt-2">
        {people.map((person) => (
          <li key={person.id} className="flex items-center justify-between gap-4 py-3">
            <span className="min-w-0">
              <span className="block truncate font-semibold">{person.name || person.email}</span>
              {person.name && <span className="small block truncate text-soft">{person.email}</span>}
            </span>
            <button
              type="button"
              className="btn btn-plain flex-none"
              disabled={busy}
              aria-label={`Remove ${person.name || person.email}`}
              onClick={() =>
                void attempt(async () => {
                  await request("DELETE", `/v1/team/${person.id}`);
                  await refresh();
                })
              }
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      {invite ? (
        <div className="mt-3">
          <p className="rounded-control bg-sunk p-4 font-medium break-all select-all">{invite}</p>
          <button type="button" className="btn btn-go mt-3" onClick={() => void navigator.clipboard.writeText(invite).then(() => say("Copied"), () => say("Press and hold the link to copy it"))}>
            Copy the invitation
          </button>
          <p className="small mt-3 text-soft">Send it to one person. It works once, for 7 days.</p>
        </div>
      ) : (
        people.length + 1 < places && (
          <button
            type="button"
            className="btn btn-plain mt-3"
            disabled={busy}
            onClick={() => void attempt(async () => setInvite((await api<{ url: string }>("POST", "/v1/team/invites")).url))}
          >
            Invite somebody
          </button>
        )
      )}
      <Trouble text={trouble} />
    </section>
  );
}

function Yours({ me }: { me: Me }) {
  const { say } = useWorkspace();
  const [trouble, busy, attempt] = useAttempt();
  const [leaving, setLeaving] = useState(false);
  const [typed, setTyped] = useState("");
  return (
    <section aria-label="Your account" className="border-t border-line pt-5">
      <p className="font-semibold break-words">{me.user.name || me.user.email}</p>
      {me.user.name && <p className="break-words text-soft">{me.user.email}</p>}
      <div className="mt-2 grid justify-items-start">
        <button type="button" className="link min-h-[44px]" disabled={busy} onClick={() => void attempt(signOut)}>
          Sign out
        </button>
        <button
          type="button"
          className="link min-h-[44px]"
          disabled={busy}
          onClick={() => void attempt(async () => downloadFile({ name: "my-data.json", file: await (await request("GET", "/v1/export")).blob() }))}
        >
          Save everything kept about me
        </button>
        {me.role === "member" && (
          <button
            type="button"
            className="link min-h-[44px]"
            disabled={busy}
            onClick={() =>
              void attempt(async () => {
                await request("DELETE", "/v1/team/me");
                await refresh();
              })
            }
          >
            Leave the team
          </button>
        )}
        {!leaving && (
          <button type="button" className="link min-h-[44px] text-miss" onClick={() => setLeaving(true)}>
            Delete my account
          </button>
        )}
      </div>
      {leaving && (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void attempt(async () => {
              await request("DELETE", "/v1/me", { confirm: typed.trim() });
              await refresh();
              say("Your account and everything in it is gone");
              go("", { replace: true });
            });
          }}
        >
          <p>
            This deletes your sent log{me.allowance.links ? ", switches off your links" : ""}
            {me.subscription?.live && me.role === "owner" ? ", and cancels your plan today" : ""}. It cannot be undone.
          </p>
          <label htmlFor="confirm" className="label">
            Type {me.user.email} to confirm
          </label>
          <input id="confirm" className="field" type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={(event) => setTyped(event.target.value)} />
          <div className="flex gap-3">
            <button type="submit" className="btn btn-line text-miss" disabled={busy || typed.trim() !== me.user.email}>
              Delete everything
            </button>
            <button type="button" className="btn btn-plain" onClick={() => setLeaving(false)}>
              Keep it
            </button>
          </div>
        </form>
      )}
      <Trouble text={trouble} />
    </section>
  );
}

/** Where an invitation leads. */
export function Join({ token }: { token: string }) {
  const account = useAccount();
  const [trouble, busy, attempt] = useAttempt();
  return (
    <>
      <JobBar title="Join a team" onBack={() => go("", { replace: true })} />
      <main className="mx-auto w-full max-w-lg px-5 pt-4 pb-24">
        <p className="mb-6">
          Somebody has invited you to share their plan. They will see how many emails you send and when, with any note you add. They will not see your files or who
          you write to.
        </p>
        {account.state === "out" && <SignIn offered={account.offered} />}
        {account.state === "in" && (
          <button
            type="button"
            className="btn btn-go btn-big w-full"
            disabled={busy}
            onClick={() =>
              void attempt(async () => {
                await request("POST", "/v1/team/join", { token });
                await refresh();
                go("account", { replace: true });
              })
            }
          >
            Join as {account.me.user.email}
          </button>
        )}
        {account.state === "down" && <p className="font-medium">Our server cannot be reached. Try again in a minute.</p>}
        <Trouble text={trouble} />
      </main>
    </>
  );
}
