"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Plan, PlanId } from "./plans";
import { API_URL, services } from "./services";

/**
 * The account, when there is one.
 *
 * Nothing here runs until a screen that needs it is opened, and nothing that works
 * without an account waits for it. If the server cannot be reached the answer is "down",
 * and everything on the device carries on.
 */
export interface Me {
  user: { name: string; email: string };
  plan: PlanId;
  allowance: Pick<Plan, "emails" | "links">;
  role: "owner" | "member" | "none";
  used: number;
  subscription: { live: boolean; renews: number | null; ends: number | null } | null;
  team: { id: string; name: string; email: string }[] | null;
}
export interface Offered {
  google: boolean;
  email: boolean;
  billing: boolean;
  links: boolean;
}
export type Account =
  | { state: "none" | "loading" | "down"; offered: Offered; me: null }
  | { state: "out"; offered: Offered; me: null }
  | { state: "in"; offered: Offered; me: Me };

const NOTHING: Offered = { google: false, email: false, billing: false, links: false };
let account: Account = { state: services.account ? "loading" : "none", offered: NOTHING, me: null };
let asked = false;
const START = account;
const listeners = new Set<() => void>();

function set(next: Account): void {
  account = next;
  for (const listener of listeners) listener();
}

/** A refusal from the API, with its own words for the person reading. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const UNREACHABLE = "Your account could not be reached. Check your connection and try again.";

export async function request(method: string, path: string, body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method,
      credentials: "include",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  if (response.ok) return response;
  const said = (await response.json().catch(() => null)) as { message?: string } | null;
  throw new ApiError(response.status, said?.message ?? "That did not work. Try again in a minute.");
}

export const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => (await request(method, path, body)).json() as Promise<T>;

/** For showing after a failure, whatever failed. */
export const inWords = (error: unknown): string => (error instanceof ApiError ? error.message : "That did not work. Try again in a minute.");

/** Resolves to the plan somebody is on now, if anybody is signed in. */
export async function refresh(): Promise<string | null> {
  if (!services.account) return null;
  try {
    const offered = await api<Offered>("GET", "/v1/config");
    const me = await api<Me | { user: null }>("GET", "/v1/me");
    set(me.user ? { state: "in", offered, me: me as Me } : { state: "out", offered, me: null });
  } catch {
    set({ state: "down", offered: account.offered, me: null });
  }
  return account.me?.plan ?? null;
}

export const currentAccount = (): Account => account;

export function useAccount(): Account {
  const now = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => account,
    () => START,
  );
  useEffect(() => {
    if (asked) return;
    asked = true;
    void refresh();
  }, []);
  return now;
}

/* ------------------------------------------------------------------- signing in */

export async function sendCode(email: string): Promise<void> {
  await request("POST", "/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });
}

export async function enterCode(email: string, code: string): Promise<void> {
  try {
    await request("POST", "/api/auth/sign-in/email-otp", { email, otp: code });
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 429) {
      throw new ApiError(error.status, "That code is not right, or it is more than 10 minutes old. Check it, or ask for a new one.");
    }
    throw error;
  }
  await refresh();
}

/**
 * Google's sign-in, in a window of its own, so that the files open here are not lost.
 * The window comes back to /signed-in/, which says so and closes.
 */
export async function signInWithGoogle(): Promise<void> {
  const popup = window.open("", "sign-in", "width=480,height=640");
  if (!popup) throw new ApiError(0, "Your browser stopped the sign-in window. Allow windows for this site and try again.");
  try {
    const { url } = await api<{ url: string }>("POST", "/api/auth/sign-in/social", {
      provider: "google",
      callbackURL: `${location.origin}/signed-in/`,
      errorCallbackURL: `${location.origin}/signed-in/`,
      disableRedirect: true,
    });
    popup.location.href = url;
  } catch (error) {
    popup.close();
    throw error;
  }
  await new Promise<void>((resolve) => {
    const channel = new BroadcastChannel("signed-in");
    const done = (): void => {
      channel.close();
      removeEventListener("focus", late);
      resolve();
    };
    // Closed by hand, or a browser that keeps the two windows apart.
    const late = (): void => void setTimeout(done, 1_500);
    channel.onmessage = done;
    addEventListener("focus", late);
  });
  await refresh();
}

export async function signOut(): Promise<void> {
  await request("POST", "/api/auth/sign-out", {});
  await refresh();
}
