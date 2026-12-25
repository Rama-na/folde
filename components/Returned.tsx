"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/** Where Google's sign-in window comes back to. It tells the window behind it, and goes. */
export function Returned() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const wrong = new URLSearchParams(location.search).has("error");
    setFailed(wrong);
    const channel = new BroadcastChannel("signed-in");
    channel.postMessage("done");
    channel.close();
    if (!wrong) window.close();
  }, []);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5">
      <h1 className="title">{failed ? "You are not signed in" : "You are signed in"}</h1>
      <p className="mt-2 text-soft">{failed ? "Google did not finish signing you in. Close this window and try again." : "You can close this window. Your files are where you left them."}</p>
      <Link href="/#/account" className="btn btn-plain btn-big mt-8">
        Go to your account
      </Link>
    </main>
  );
}
