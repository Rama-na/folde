"use client";

import { useState } from "react";
import { GoogleLogo } from "@phosphor-icons/react";
import { enterCode, inWords, sendCode, signInWithGoogle, type Offered } from "@/lib/account";

/** Google, or a code by email. There are no passwords to forget or to leak. */
export function SignIn({ offered }: { offered: Offered }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const attempt = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setTrouble(null);
    try {
      await work();
    } catch (error) {
      setTrouble(inWords(error));
    } finally {
      setBusy(false);
    }
  };
  const ask = (): Promise<void> =>
    attempt(async () => {
      await sendCode(email.trim());
      setSentTo(email.trim());
    });

  return (
    <div className="grid gap-4">
      {offered.google && !sentTo && (
        <button type="button" className="btn btn-go btn-big w-full" disabled={busy} onClick={() => void attempt(signInWithGoogle)}>
          <GoogleLogo size={22} weight="bold" aria-hidden />
          Sign in with Google
        </button>
      )}
      {offered.email && !sentTo && (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ask();
          }}
        >
          <label htmlFor="sign-in-email" className="label">
            {offered.google ? "Or use your email address" : "Your email address"}
          </label>
          <input id="sign-in-email" className="field" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          <button type="submit" className={`btn btn-big w-full ${offered.google ? "btn-plain" : "btn-go"}`} disabled={busy || !email.includes("@")}>
            Email me a code
          </button>
        </form>
      )}
      {sentTo && (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void attempt(() => enterCode(sentTo, code.trim()));
          }}
        >
          <label htmlFor="sign-in-code" className="label">
            The 6 digits sent to {sentTo}
          </label>
          <input
            id="sign-in-code"
            className="field !text-2xl font-bold tracking-[0.3em]"
            autoFocus
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
          />
          <button type="submit" className="btn btn-go btn-big w-full" disabled={busy || code.length !== 6}>
            Sign in
          </button>
          <div className="flex flex-wrap gap-x-6">
            <button type="button" className="link min-h-[44px]" disabled={busy} onClick={() => void ask()}>
              Send a new code
            </button>
            <button
              type="button"
              className="link min-h-[44px]"
              onClick={() => {
                setSentTo(null);
                setCode("");
                setTrouble(null);
              }}
            >
              Use another address
            </button>
          </div>
        </form>
      )}
      {trouble && (
        <p role="alert" className="font-medium text-miss">
          {trouble}
        </p>
      )}
    </div>
  );
}
