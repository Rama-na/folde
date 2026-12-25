"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Export, LockKey } from "@phosphor-icons/react";
import { useAccount } from "@/lib/account";
import { formatBytes } from "@/lib/bytes";
import { inWords, makeLink, sealedSize, type Step } from "@/lib/links";
import { useLeaveWarning } from "@/lib/use-leave-warning";
import { distinctNames, zipFiles, type DeliverableFile } from "@/modules/deliver";
import { Sheet } from "@/components/ui/Sheet";
import { useGate } from "./Plans";

const OPENS = [1, 5, 20] as const;
const DAYS = [1, 3, 7, 30] as const;

/** Files too large to email, behind a link that runs out. */
export function LinkSheet({ files, onClose }: { files: readonly DeliverableFile[]; onClose: () => void }) {
  const account = useAccount();
  const gate = useGate("links");
  const rules = account.me?.allowance.links ?? null;
  const [days, setDays] = useState(3);
  const [opens, setOpens] = useState(5);
  const [step, setStep] = useState<Step | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useLeaveWarning(step !== null || (link !== null && !copied));
  useEffect(() => () => abort.current?.abort(), []);

  const size = files.reduce((n, { file }) => n + file.size, 0);
  const tooBig = rules !== null && sealedSize(size) > rules.bytes;

  const make = async (): Promise<void> => {
    abort.current = new AbortController();
    setTrouble(null);
    try {
      const names = distinctNames(files);
      const one = names.length === 1 ? names[0] : { name: "Documents.zip", file: await zipFiles(names) };
      setLink(await makeLink(one.file, one.name, { days, opens }, setStep, abort.current.signal));
    } catch (error) {
      if (!abort.current.signal.aborted) setTrouble(inWords(error));
    } finally {
      setStep(null);
    }
  };

  if (gate) {
    return (
      <Sheet title="Send as a link" onClose={onClose}>
        {gate}
      </Sheet>
    );
  }
  if (link) {
    return (
      <Sheet title="Your link is ready" onClose={onClose}>
        <p className="rounded-control bg-sunk p-4 font-medium break-all select-all">{link}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            className="btn btn-go btn-big flex-1"
            onClick={() =>
              void navigator.clipboard.writeText(link).then(
                () => setCopied(true),
                () => setTrouble("This browser would not copy it. Press and hold the link to copy it yourself."),
              )
            }
          >
            <Copy size={21} weight="bold" aria-hidden />
            {copied ? "Copied" : "Copy the link"}
          </button>
          {"share" in navigator && (
            <button type="button" className="btn btn-plain btn-big" onClick={() => void navigator.share({ url: link }).then(() => setCopied(true), () => undefined)}>
              <Export size={21} weight="bold" aria-hidden />
              Share
            </button>
          )}
        </div>
        {trouble && (
          <p role="alert" className="mt-3 font-medium text-miss">
            {trouble}
          </p>
        )}
        <p className="mt-5">
          It lasts {days === 1 ? "one day" : `${days} days`} and can be opened {opens === 1 ? "once" : `${opens} times`}. You can switch it off sooner in your account.
        </p>
        <p className="mt-3 text-soft">
          Copy it now. Anybody who has the whole link can open {files.length === 1 ? "the file" : "the files"}, and we cannot show it to you again, because the
          key is in the link and we never see it.
        </p>
      </Sheet>
    );
  }

  return (
    <Sheet
      title="Send as a link"
      onClose={onClose}
      footer={
        step ? (
          <button type="button" className="btn btn-plain btn-big w-full" onClick={() => abort.current?.abort()}>
            Stop
          </button>
        ) : (
          <button type="button" className="btn btn-go btn-big w-full" disabled={!rules || tooBig} onClick={() => void make()}>
            <LockKey size={22} weight="bold" aria-hidden />
            Encrypt and upload {formatBytes(size)}
          </button>
        )
      }
    >
      {step ? (
        <div aria-live="polite">
          <p className="font-semibold">{step.step === "sealing" ? "Encrypting on this device" : "Uploading the encrypted copy"}</p>
          <div role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(step.share * 100)} className="mt-3 h-12 overflow-hidden bg-sunk">
            <div className="ruled h-full" style={{ clipPath: `inset(0 ${(1 - step.share) * 100}% 0 0)` }} />
          </div>
        </div>
      ) : (
        <div className="grid gap-6">
          <p>
            <strong className="font-semibold">An encrypted copy will leave this device</strong> and wait on our server. It is locked before it goes, and the key is only in
            the link. We cannot open it or see its name.
          </p>
          <Choice label="It lasts" value={days} options={DAYS.filter((n) => !rules || n <= rules.days)} text={(n) => (n === 1 ? "1 day" : `${n} days`)} onChange={setDays} />
          <Choice label="It can be opened" value={opens} options={OPENS} text={(n) => (n === 1 ? "Once" : `${n} times`)} onChange={setOpens} />
          {tooBig && rules && (
            <p role="alert" className="font-medium text-miss">
              This is {formatBytes(size)}, and a link holds up to {formatBytes(rules.bytes)}. Send fewer files, or fit them to a smaller limit first.
            </p>
          )}
          {trouble && (
            <p role="alert" className="font-medium text-miss">
              {trouble}
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}

function Choice({ label, value, options, text, onChange }: { label: string; value: number; options: readonly number[]; text: (n: number) => string; onChange: (n: number) => void }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div role="radiogroup" aria-label={label} className="choices mt-2">
        {options.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} className="choice" onClick={() => onChange(n)}>
            {text(n)}
          </button>
        ))}
      </div>
    </div>
  );
}
