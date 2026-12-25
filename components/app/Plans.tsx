"use client";

import { useEffect, useRef, useState } from "react";
import { formatBytes } from "@/lib/bytes";
import { api, inWords, refresh, useAccount } from "@/lib/account";
import { PAID, priceText, type Plan } from "@/lib/plans";
import { services } from "@/lib/services";
import { useWorkspace } from "@/lib/workspace";
import { SignIn } from "./SignIn";

const includes = (plan: Plan): string[] => [
  `${plan.emails.toLocaleString("en-IN")} emails a month from your own Gmail`,
  "A record of what was sent and when",
  ...(plan.links ? [`Encrypted links for files up to ${formatBytes(plan.links.bytes)}, for up to ${plan.links.days} days`] : []),
  ...(plan.people > 1 ? [`${plan.people} people on one plan`] : []),
];

/** What can be paid for. Only shown where paying is possible. */
export function Plans({ current }: { current: string }) {
  const { say } = useWorkspace();
  const account = useAccount();
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [asking, setAsking] = useState<Plan | null>(null);
  const [paying, setPaying] = useState<Plan | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  if (!services.payments || !account.offered.billing) return null;

  const choose = async (plan: Plan): Promise<void> => {
    // In a tab of its own, so the files open in this one are not lost.
    const tab = window.open("", "pay");
    setBusy(true);
    setTrouble(null);
    try {
      const { url } = await api<{ url: string }>("POST", "/v1/billing/checkout", { plan: plan.id });
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else location.href = url;
      setAsking(null);
      setPaying(plan);
      setBusy(false);
      // The payment provider tells our server, and that can take a moment.
      for (let i = 0; i < 200 && alive.current; i++) {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        if (document.visibilityState !== "visible") continue;
        if ((await refresh()) !== plan.id) continue;
        say(`You are on ${plan.name}`);
        break;
      }
      setPaying(null);
    } catch (error) {
      tab?.close();
      setTrouble(inWords(error));
      setBusy(false);
    }
  };
  const mine = account.me?.role === "owner" ? PAID.find(({ id }) => id === current) : undefined;

  return (
    <div>
      {account.state === "out" && <p className="mb-3 font-semibold">Sign in first, then choose one of these.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {PAID.map((plan) => (
          <li key={plan.id} className="flex flex-col rounded-control p-5 shadow-[inset_0_0_0_1.5px_var(--color-line)]">
            <h3 className="font-semibold">{plan.name}</h3>
            <p className="mt-2">
              <span className="figure text-5xl">{priceText(plan)}</span> <span className="text-soft">a month</span>
            </p>
            <ul className="mt-4 mb-5 grid gap-1.5 text-soft">
              {includes(plan).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {current === plan.id ? (
              <p className="mt-auto flex min-h-[48px] items-center font-semibold">Your plan</p>
            ) : account.state === "in" && account.me.role !== "member" ? (
              mine && PAID.indexOf(plan) < PAID.indexOf(mine) ? (
                <p className="small mt-auto">To move to {plan.name}, cancel {mine.name}. You can choose {plan.name} when it ends.</p>
              ) : asking === plan && mine ? (
                <div className="mt-auto grid gap-2">
                  <p className="small">
                    You pay {priceText(plan)} today and a new month starts. {mine.name} stops then, and its remaining days are not refunded.
                  </p>
                  <button type="button" className="btn btn-go" disabled={busy} onClick={() => void choose(plan)}>
                    Pay for {plan.name}
                  </button>
                </div>
              ) : (
                <button type="button" className="btn btn-plain mt-auto" disabled={busy} onClick={() => (mine ? setAsking(plan) : void choose(plan))}>
                  {mine ? `Change to ${plan.name}` : `Get ${plan.name}`}
                </button>
              )
            ) : null}
          </li>
        ))}
      </ul>
      {paying && (
        <p role="status" className="mt-3 font-medium">
          Razorpay&apos;s payment page is open in another tab. Pay there and come back here. {paying.name} starts by itself, usually within a minute.
        </p>
      )}
      {trouble && (
        <p role="alert" className="mt-3 font-medium text-miss">
          {trouble}
        </p>
      )}
      <p className="small mt-3 text-soft">Every tool that works on your own device stays free, with no account. Cancel at any time.</p>
    </div>
  );
}

/**
 * Stands in front of something that needs a plan, and says which. If the account cannot
 * be reached this steps aside: our trouble should not stop somebody's work.
 */
export function useGate(needs: "emails" | "links"): React.ReactNode {
  const account = useAccount();
  if (!services.account || account.state === "none" || account.state === "loading") return null;
  if (account.state === "down") {
    return needs === "links" ? <p className="font-medium">Links need our server, and it cannot be reached. Try again in a minute.</p> : null;
  }
  if (account.state === "in" && (needs === "emails" ? account.me.allowance.emails > 0 : account.me.allowance.links)) return null;
  const what = needs === "emails" ? "Sending from here" : "Making a link";
  return (
    <section aria-label="What this needs" className="grid gap-6">
      <p className="max-w-prose">
        {account.state === "out"
          ? account.offered.billing
            ? `${what} needs an account and a paid plan, from ${priceText(PAID[0])} a month. Saving and sharing the files yourself is free.`
            : `${what} needs an account. Saving and sharing the files yourself does not.`
          : `${what} is part of a paid plan. Saving and sharing the files yourself is free.`}
      </p>
      {account.state === "out" ? <SignIn offered={account.offered} /> : null}
      <Plans current={account.me?.plan ?? "free"} />
    </section>
  );
}
