"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Check, PaperPlaneTilt, WarningCircle, X } from "@phosphor-icons/react";
import { inWords, useAccount } from "@/lib/account";
import { formatBytes } from "@/lib/bytes";
import { askPermission, currentPass, dropPass, prepareGoogle, type Permission } from "@/lib/google";
import { draftFor, useOutbox, type Words } from "@/lib/outbox";
import { back, go } from "@/lib/route";
import { canStream, gmailTransport } from "@/modules/mail/gmail";
import { readAddresses } from "@/modules/mail/message";
import { outstanding, type Letter } from "@/modules/mail/send";
import { Sheet } from "@/components/ui/Sheet";
import { ActionBar, JobBar, JobLayout } from "./Bars";
import { useGate } from "./Plans";

const count = (n: number): string => `${n} ${n === 1 ? "email" : "emails"}`;

const NOT_ALLOWED: Record<Exclude<Permission, "given">, string> = {
  refused: "Google did not get your permission to send email, so nothing was sent. Try again and leave the box ticked.",
  closed: "The Google window was closed, so nothing was sent.",
  blocked: "Your browser stopped Google's window from opening. Allow windows for this site and try again.",
  unavailable: "Google could not be reached, so nothing was sent. Check your connection, or save the files and attach them yourself.",
};

/** Sending the emails that were just measured, from the person's own Gmail. */
export function Send() {
  const { parcel, letters } = useOutbox();
  const gate = useGate("emails");
  const begun = letters.some(({ state }) => state !== "waiting");
  useEffect(() => {
    void prepareGoogle().catch(() => undefined);
    void canStream();
  }, []);

  if (!parcel) {
    return (
      <>
        <JobBar title="Send" />
        <main className="mx-auto max-w-lg px-5 pt-14 pb-32 text-center">
          <p className="text-soft">There is nothing ready to send. Fit some files for an email first.</p>
          <button type="button" className="btn btn-go btn-big mt-8 w-full max-w-xs" onClick={() => go("", { replace: true })}>
            Choose files
          </button>
        </main>
      </>
    );
  }
  if (gate && !begun) {
    return (
      <>
        <JobBar title={`Send ${count(parcel.parts.length)}`} />
        <main className="mx-auto w-full max-w-2xl px-5 pt-4 pb-24">{gate}</main>
      </>
    );
  }
  return begun ? <Progress /> : <Write />;
}

/* -------------------------------------------------------------------- writing */

function Write() {
  const { parcel, send, words: before } = useOutbox();
  const account = useAccount();
  const [to, setTo] = useState(before?.to.join(", ") ?? "");
  const [subject, setSubject] = useState(before?.subject ?? "Documents");
  const [text, setText] = useState(before?.text ?? "Hello,\n\nPlease find the documents attached.");
  const [label, setLabel] = useState(before?.label ?? "");
  const [checked, setChecked] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  if (!parcel) return null;
  const { good, bad } = readAddresses(to);
  const wrong =
    bad.length > 0
      ? `${bad.join(", ")} ${bad.length === 1 ? "is not an email address" : "are not email addresses"}.`
      : good.length === 0
        ? "Who is it going to?"
        : null;
  const words: Words = { to: good, subject: subject.trim() || "Documents", text, label };
  const parts = parcel.parts.length;

  const review = (): void => {
    setChecked(true);
    setTrouble(null);
    if (wrong) document.getElementById("to")?.focus();
    else setReviewing(true);
  };
  const sendNow = async (): Promise<void> => {
    setAsking(true);
    const permission = await askPermission();
    setAsking(false);
    if (permission !== "given") {
      setTrouble(NOT_ALLOWED[permission]);
      return;
    }
    try {
      await send(words, gmailTransport(currentPass));
    } catch (error) {
      setTrouble(inWords(error));
    }
  };

  return (
    <>
      <JobBar title={`Send ${count(parts)}`} />
      <JobLayout
        side={
          <>
            <Contents />
            <div className="lg:mt-8">
              <ActionBar>
                <button type="button" className="btn btn-go btn-big w-full" onClick={review}>
                  Check and send
                </button>
              </ActionBar>
            </div>
          </>
        }
      >
        <form
          className="grid max-w-2xl gap-5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            review();
          }}
        >
          <div>
            <label htmlFor="to" className="label">
              To
            </label>
            <input
              id="to"
              className="field mt-2"
              type="text"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="name@example.com"
              value={to}
              aria-invalid={checked && wrong !== null}
              aria-describedby={checked && wrong ? "to-wrong" : undefined}
              onChange={(event) => setTo(event.target.value)}
            />
            {checked && wrong && (
              <p id="to-wrong" role="alert" className="small mt-1.5 font-medium text-miss">
                {wrong}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="subject" className="label">
              Subject
            </label>
            <input id="subject" className="field mt-2" type="text" autoComplete="off" value={subject} onChange={(event) => setSubject(event.target.value)} />
          </div>
          <div>
            <label htmlFor="message" className="label">
              Message
            </label>
            <textarea id="message" className="field mt-2 min-h-36 py-3" value={text} onChange={(event) => setText(event.target.value)} />
          </div>
          {account.state === "in" && (
            <div>
              <label htmlFor="label" className="label">
                Note for your sent log <span className="font-normal text-soft">(optional)</span>
              </label>
              <input id="label" className="field mt-2" type="text" autoComplete="off" maxLength={80} value={label} onChange={(event) => setLabel(event.target.value)} />
              <p className="small mt-1.5 text-soft">Only what you type here is kept. The address and the file names are not.</p>
            </div>
          )}
        </form>
      </JobLayout>
      {reviewing && (
        <Sheet
          title="This is what will be sent"
          onClose={() => setReviewing(false)}
          footer={
            <>
              {trouble && (
                <p role="alert" className="mb-3 font-medium text-miss">
                  {trouble}
                </p>
              )}
              <button type="button" className="btn btn-go btn-big w-full" disabled={asking} onClick={() => void sendNow()}>
                <PaperPlaneTilt size={22} weight="bold" aria-hidden />
                {asking ? "Waiting for Google" : `Send ${count(parts)}`}
              </button>
            </>
          }
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            <dt className="text-soft">To</dt>
            <dd className="font-semibold break-words">{good.join(", ")}</dd>
            <dt className="text-soft">From</dt>
            <dd className="font-semibold">{currentPass() ? "The Gmail account you chose" : "Your own Gmail. Google asks which account next."}</dd>
          </dl>
          <ol className="rows mt-4 border-y border-line">
            {parcel.parts.map((files, i) => {
              const draft = draftFor(parcel, words, i + 1);
              return (
                <li key={draft.subject} className="py-3">
                  <p className="flex justify-between gap-4">
                    <span className="min-w-0 font-semibold break-words">{draft.subject}</span>
                    <span className="flex-none text-soft">{formatBytes(parcel.weights[i])}</span>
                  </p>
                  <p className="small mt-1 break-words text-soft">{files.map(({ name }) => name).join(", ")}</p>
                </li>
              );
            })}
          </ol>
          <p className="mt-4">
            {parts === 1 ? "This email and its files go" : "These emails and their files go"} from this device to Google, which delivers
            {parts === 1 ? " it" : " them"}. They do not pass through us. Google will ask for permission to send email for you, and for nothing
            else.
          </p>
        </Sheet>
      )}
    </>
  );
}

function Contents() {
  const { parcel } = useOutbox();
  if (!parcel) return null;
  return (
    <ol className="grid gap-5" aria-label="Emails">
      {parcel.parts.map((files, i) => (
        <li key={i}>
          <p className="flex items-baseline justify-between gap-4 font-semibold">
            <span>{parcel.parts.length === 1 ? "One email" : `Email ${i + 1} of ${parcel.parts.length}`}</span>
            <span className="text-pass">{formatBytes(parcel.weights[i])}</span>
          </p>
          <p className="small mt-1 line-clamp-3 break-words text-soft">{files.map(({ name }) => name).join(", ")}</p>
        </li>
      ))}
    </ol>
  );
}

/* -------------------------------------------------------------------- sending */

function Progress() {
  const { parcel, letters, words, sending, noted, send, settle, stop, startAgain } = useOutbox();
  const account = useAccount();
  const [trouble, setTrouble] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  if (!parcel || !words) return null;
  const sent = letters.filter(({ state }) => state === "sent").length;
  const unknown = letters.filter(({ state }) => state === "unknown").length;
  const left = outstanding(letters);
  const all = letters.length;
  const now = letters.find(({ state }) => state === "sending");

  const again = async (): Promise<void> => {
    setTrouble(null);
    // A pass that Google refused is no use a second time.
    if (left.some(({ reason }) => reason && /permission|did not allow/.test(reason))) dropPass();
    setAsking(true);
    const permission = await askPermission();
    setAsking(false);
    if (permission !== "given") {
      setTrouble(NOT_ALLOWED[permission]);
      return;
    }
    await send(words, gmailTransport(currentPass)).catch((error: unknown) => setTrouble(inWords(error)));
  };

  const headline = sending
    ? `Sending email ${now?.index ?? 1} of ${all}`
    : sent === all
      ? `Sent to ${words.to.join(", ")}`
      : unknown > 0
        ? `${unknown === 1 ? "One email" : `${unknown} emails`} may or may not have been sent`
        : sent === 0
          ? "Nothing was sent"
          : `${count(left.length)} still to send`;

  return (
    <>
      <JobBar title={sending ? "Sending" : sent === all ? "Sent" : "Not finished"} />
      <JobLayout
        sideFirst
        side={
          <section aria-label="Summary">
            <p className={`figure text-[8.5rem] lg:text-[11rem] ${sent === all ? "text-pass" : ""}`}>
              {sent}
              <span className="figure-unit">{sent === all ? (all === 1 ? "email sent" : "emails sent") : `of ${all} sent`}</span>
            </p>
            <p role="status" className="mt-4 text-lg font-semibold break-words">
              {headline}
            </p>
            {sending && <p className="mt-1 text-soft">Keep this open until it is done.</p>}
            {!sending && sent > 0 && left.length > 0 && (
              <p className="mt-1 text-soft">Sending again sends only what has not gone.</p>
            )}
            {!sending && account.state !== "none" && noted === false && (
              <p className="mt-1 text-soft">Your account could not be reached, so this is not in your sent log.</p>
            )}
            {trouble && (
              <p role="alert" className="mt-3 font-medium text-miss">
                {trouble}
              </p>
            )}
            <div className="lg:mt-8">
              <ActionBar>
                {sending ? (
                  <button type="button" className="btn btn-plain btn-big w-full" onClick={stop}>
                    Stop
                  </button>
                ) : left.length > 0 ? (
                  <button type="button" className="btn btn-go btn-big w-full" disabled={asking} onClick={() => void again()}>
                    <PaperPlaneTilt size={22} weight="bold" aria-hidden />
                    {asking ? "Waiting for Google" : left.length === all ? "Try again" : `Send the other ${left.length === 1 ? "one" : left.length}`}
                  </button>
                ) : (
                  <button type="button" className="btn btn-go btn-big w-full" onClick={back}>
                    Back to the files
                  </button>
                )}
              </ActionBar>
            </div>
            {!sending && unknown === 0 && (
              <button type="button" className="link mt-3 min-h-[44px]" onClick={startAgain}>
                {sent === 0 ? "Change the address or the message" : all === 1 ? "Send it to somebody else" : `Send all ${all} to somebody else`}
              </button>
            )}
          </section>
        }
      >
        <ol className="rows" aria-label="Emails">
          {letters.map((letter) => (
            <Line key={letter.index} letter={letter} of={all} files={parcel.parts[letter.index - 1].map(({ name }) => name)} onSettle={(was) => settle(letter.index, was)} />
          ))}
        </ol>
      </JobLayout>
    </>
  );
}

const SAID: Record<Letter["state"], string> = { waiting: "Waiting", sending: "Sending", sent: "Sent", failed: "Not sent", unknown: "Not certain" };

function Line({ letter, of, files, onSettle }: { letter: Letter; of: number; files: readonly string[]; onSettle: (wasSent: boolean) => void }) {
  const { state, progress, reason, index } = letter;
  return (
    <li className="py-4">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-semibold">{of === 1 ? "Your email" : `Email ${index} of ${of}`}</h2>
        <span className={`inline-flex items-center gap-1.5 font-semibold ${state === "sent" ? "text-pass" : state === "failed" ? "text-miss" : state === "waiting" ? "text-soft" : ""}`}>
          {state === "sent" && <Check size={16} weight="bold" aria-hidden />}
          {state === "failed" && <X size={16} weight="bold" aria-hidden />}
          {state === "unknown" && <WarningCircle size={18} weight="bold" aria-hidden />}
          {state === "sending" ? (progress >= 1 ? "Waiting for Google" : `${Math.round(progress * 100)}%`) : SAID[state]}
        </span>
      </div>
      <p className="small mt-1 line-clamp-2 break-words text-soft">{files.join(", ")}</p>
      {state === "sending" && (
        <div role="progressbar" aria-label={`Email ${index}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="mt-3 h-3 overflow-hidden bg-sunk">
          <div className="ruled h-full" style={{ clipPath: `inset(0 ${(1 - progress) * 100}% 0 0)` }} />
        </div>
      )}
      {reason && <p className="mt-2">{reason}</p>}
      {state === "unknown" && (
        <div className="mt-3 rounded-control bg-sunk p-4">
          <p>
            All of it went out, and then no answer came back. Look for it in{" "}
            <a className="link whitespace-nowrap" href="https://mail.google.com/mail/u/0/#sent" target="_blank" rel="noreferrer">
              your Sent folder
              <ArrowUpRight size={15} weight="bold" className="ml-0.5 inline" aria-hidden />
            </a>
            . It will not be sent again unless you say it is missing.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-line" onClick={() => onSettle(true)}>
              It is there
            </button>
            <button type="button" className="btn btn-line" onClick={() => onSettle(false)}>
              It is missing
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
