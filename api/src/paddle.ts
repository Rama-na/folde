import type { BillingEvent, BillingProvider, PaidPlan } from "./billing";
import type { Env } from "./env";

/** Paddle Billing. It is the seller of record, so tax and invoices are its business. */
export function paddle(env: Env): BillingProvider {
  const base = env.PADDLE_ENVIRONMENT === "production" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com";
  const prices: Record<PaidPlan, string | undefined> = { solo: env.PADDLE_PRICE_SOLO, team: env.PADDLE_PRICE_TEAM };

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${env.PADDLE_API_KEY}`, "Content-Type": "application/json", "Paddle-Version": "1" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error(`paddle ${method} ${path.split("/")[1]}: ${response.status}`);
    return ((await response.json()) as { data: T }).data;
  }

  const items = (plan: PaidPlan) => [{ price_id: prices[plan], quantity: 1 }];

  return {
    name: "paddle",
    async checkout({ userId, plan }) {
      const sale = await call<{ checkout: { url: string | null } | null }>("POST", "/transactions", {
        items: items(plan),
        custom_data: { user_id: userId },
      });
      if (!sale.checkout?.url) throw new Error("paddle gave no checkout address");
      return sale.checkout.url;
    },
    async change(ref, plan) {
      await call("PATCH", `/subscriptions/${encodeURIComponent(ref)}`, { items: items(plan), proration_billing_mode: "prorated_immediately" });
    },
    async portal(customer, ref) {
      const session = await call<{ urls: { general: { overview: string } } }>("POST", `/customers/${encodeURIComponent(customer)}/portal-sessions`, { subscription_ids: [ref] });
      return session.urls.general.overview;
    },
    async cancelNow(ref) {
      await call("POST", `/subscriptions/${encodeURIComponent(ref)}/cancel`, { effective_from: "immediately" });
    },
    async read(request) {
      const body = await request.text();
      if (!(await signed(body, request.headers.get("Paddle-Signature"), env.PADDLE_WEBHOOK_SECRET ?? "", Date.now()))) return null;
      const event = JSON.parse(body) as PaddleEvent;
      return { id: event.event_id, change: changeIn(event, prices) };
    },
  };
}

interface PaddleEvent {
  event_id: string;
  event_type: string;
  occurred_at: string;
  data: {
    id: string;
    status?: string;
    customer_id?: string;
    custom_data?: { user_id?: unknown } | null;
    current_billing_period?: { ends_at: string } | null;
    scheduled_change?: { action: string; effective_at: string } | null;
    items?: { price?: { id: string } }[];
  };
}

function changeIn({ event_type, occurred_at, data }: PaddleEvent, prices: Record<PaidPlan, string | undefined>): BillingEvent["change"] {
  if (!event_type.startsWith("subscription.")) return null;
  const userId = data.custom_data?.user_id;
  const price = data.items?.[0]?.price?.id;
  const plan = (["solo", "team"] as const).find((id) => prices[id] && prices[id] === price);
  if (typeof userId !== "string" || !plan || !data.customer_id) return null;
  return {
    userId,
    plan,
    // A failed payment is retried for a while. Nobody is cut off in the meantime.
    live: data.status === "active" || data.status === "trialing" || data.status === "past_due",
    customer: data.customer_id,
    ref: data.id,
    periodEnd: data.current_billing_period ? Date.parse(data.current_billing_period.ends_at) : null,
    endsAt: data.scheduled_change?.action === "cancel" ? Date.parse(data.scheduled_change.effective_at) : null,
    at: Date.parse(occurred_at),
  };
}

/** `ts=1700000000;h1=<hex>`, an HMAC of the time and the exact body. Five minutes old at most. */
export async function signed(body: string, header: string | null, secret: string, now: number): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(";").map((part) => part.split("=") as [string, string]);
  const time = parts.find(([name]) => name === "ts")?.[1] ?? "";
  if (!/^\d+$/.test(time) || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const [name, hex] of parts) {
    if (name !== "h1" || !/^[0-9a-f]{64}$/i.test(hex)) continue;
    const signature = Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
    // `verify` compares in constant time.
    if (await crypto.subtle.verify("HMAC", key, signature, encoder.encode(`${time}:${body}`))) return true;
  }
  return false;
}
