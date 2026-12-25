import type { BillingEvent, BillingProvider, PaidPlan } from "./billing";
import type { Env } from "./env";

/**
 * Razorpay Subscriptions. We are the seller, so tax and invoices are ours.
 *
 * Three things about it shape this file. A plan paid for by UPI cannot be changed, so
 * moving up is a new subscription that replaces the old one. It has no page where a
 * customer can cancel, so ours does it. And it does not wait: an answer to an event that
 * takes more than five seconds counts as none.
 */
const BASE = "https://api.razorpay.com/v1";

/** Five years of months. It wants a number, and a mandate without an end worries people. */
const MONTHS = 60;

interface Subscription {
  id: string;
  status: string;
  plan_id?: string;
  customer_id?: string | null;
  /** Seconds, like every time here. */
  current_end?: number | null;
  ended_at?: number | null;
  created_at?: number;
  short_url?: string | null;
  /** An empty list when there are none. */
  notes?: { user_id?: unknown } | unknown[];
}

const OVER = new Set(["cancelled", "completed", "expired"]);

export function razorpay(env: Env): BillingProvider {
  const plans: Record<PaidPlan, string | undefined> = { solo: env.RAZORPAY_PLAN_SOLO, team: env.RAZORPAY_PLAN_TEAM };

  async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<Subscription> {
    const response = await fetch(BASE + path, {
      method,
      headers: { Authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) throw new Error(`razorpay ${method} subscriptions: ${response.status}`);
    return (await response.json()) as Subscription;
  }
  const at = (ref: string): string => `/subscriptions/${encodeURIComponent(ref)}`;

  return {
    name: "razorpay",
    async checkout({ userId, plan }) {
      const made = await call("POST", "/subscriptions", {
        plan_id: plans[plan],
        total_count: MONTHS,
        quantity: 1,
        // A page left open for a week should not still be able to take money.
        expire_by: Math.floor(Date.now() / 1000) + 86_400,
        customer_notify: true,
        notes: { user_id: userId },
      });
      if (!made.short_url?.startsWith("https://")) throw new Error("razorpay gave no address to pay at");
      return made.short_url;
    },
    async cancel(ref) {
      const now = await call("GET", at(ref));
      if (OVER.has(now.status)) return Math.min(Date.now(), (now.ended_at ?? Infinity) * 1000);
      // Only a month that has been paid for has an end worth waiting for.
      const wait = now.status === "active";
      const after = await call("POST", `${at(ref)}/cancel`, { cancel_at_cycle_end: wait });
      return wait && after.current_end ? after.current_end * 1000 : Date.now();
    },
    async running(ref) {
      return ["active", "pending"].includes((await call("GET", at(ref))).status);
    },
    async cancelNow(ref) {
      const now = await call("GET", at(ref));
      if (!OVER.has(now.status)) await call("POST", `${at(ref)}/cancel`, { cancel_at_cycle_end: false });
    },
    async read(request) {
      const body = await request.text();
      if (!(await signed(body, request.headers.get("X-Razorpay-Signature"), env.RAZORPAY_WEBHOOK_SECRET ?? ""))) return null;
      const event = JSON.parse(body) as RazorpayEvent;
      return { id: request.headers.get("x-razorpay-event-id") || (await digest(body)), change: changeIn(event, plans) };
    },
  };
}

interface RazorpayEvent {
  event: string;
  created_at: number;
  payload?: { subscription?: { entity?: Subscription } };
}

function changeIn({ event, created_at, payload }: RazorpayEvent, plans: Record<PaidPlan, string | undefined>): BillingEvent["change"] {
  const sub = payload?.subscription?.entity;
  if (!event.startsWith("subscription.") || !sub) return null;
  const userId = Array.isArray(sub.notes) ? undefined : sub.notes?.user_id;
  // The same Razorpay account may sell other things. Those are none of our business.
  const plan = (["solo", "team"] as const).find((id) => plans[id] && plans[id] === sub.plan_id);
  if (typeof userId !== "string" || !plan) return null;
  const now = created_at * 1000;
  const paidUntil = sub.current_end ? sub.current_end * 1000 : null;
  const facts = { userId, plan, customer: sub.customer_id ?? "", ref: sub.id, madeAt: (sub.created_at ?? created_at) * 1000, periodEnd: paidUntil, at: now };
  switch (sub.status) {
    case "active":
      // Only money arriving, or somebody resuming, says that it goes on after all.
      return { ...facts, state: "live", goesOn: /\.(activated|charged|resumed)$/.test(event) };
    case "pending":
      // A failed payment is retried for some days. Nobody is cut off in the meantime.
      return { ...facts, state: "live", goesOn: false };
    case "cancelled":
    case "completed":
    case "paused":
      // UPI lets people do this in their own app, in the middle of a month they have paid for.
      return { ...facts, state: paidUntil && paidUntil > now ? "ending" : "ended", goesOn: false };
    case "halted":
      return { ...facts, state: "ended", goesOn: false };
    default:
      // Made but not paid for yet.
      return null;
  }
}

const encoder = new TextEncoder();
const digest = async (body: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(body)))].map((n) => n.toString(16).padStart(2, "0")).join("");

/** An HMAC of the exact body, in hex. It carries no time, so order is judged by the event's own. */
export async function signed(body: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !secret || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  // `verify` compares in constant time.
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(body));
}
