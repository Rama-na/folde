"use client";

import { useEffect, useState } from "react";
import { PADDLE_TOKEN } from "@/lib/services";

interface Paddle {
  Environment: { set(name: "sandbox"): void };
  Initialize(options: { token: string; eventCallback: (event: { name?: string }) => void }): void;
}

/**
 * The payment window. The provider sends people here with a purchase in the address, and
 * its script opens its own window over the page. Card details never reach us.
 */
export function Pay() {
  const [state, setState] = useState<"opening" | "paid" | "closed" | "failed" | "nothing">("opening");
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("_ptxn")) {
      setState("nothing");
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.onload = () => {
      const paddle = (window as unknown as { Paddle?: Paddle }).Paddle;
      if (!paddle) {
        setState("failed");
        return;
      }
      if (PADDLE_TOKEN.startsWith("test_")) paddle.Environment.set("sandbox");
      paddle.Initialize({
        token: PADDLE_TOKEN,
        eventCallback: ({ name }) => {
          if (name === "checkout.completed") setState("paid");
          if (name === "checkout.closed") setState((now) => (now === "paid" ? now : "closed"));
          if (name === "checkout.error") setState("failed");
        },
      });
    };
    script.onerror = () => setState("failed");
    document.head.append(script);
    return () => script.remove();
  }, []);
  const [title, text] = {
    opening: ["Opening the payment window", "The payment is taken by Paddle, who also send the invoice."],
    paid: ["Paid. Thank you", "Close this tab to go back to your files. Your plan starts within a minute."],
    closed: ["Nothing was charged", "The payment window was closed. You can close this tab too."],
    failed: ["The payment window did not open", "Nothing was charged. Check your connection, or turn off anything that blocks scripts, and try again."],
    nothing: ["There is nothing to pay for here", "Plans are in your account."],
  }[state];
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5">
      <h1 className="title" role="status">
        {title}
      </h1>
      <p className="mt-2 text-soft">{text}</p>
      {state !== "opening" && (
        <div className="mt-8 grid gap-3">
          {(state === "failed" || state === "closed") && (
            <button type="button" className="btn btn-go btn-big" onClick={() => location.reload()}>
              Try again
            </button>
          )}
          <a href="/#/account" className="btn btn-plain btn-big">
            Go to your account
          </a>
        </div>
      )}
    </main>
  );
}
