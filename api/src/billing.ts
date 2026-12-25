import type { PlanId } from "../../lib/plans";
import type { Env } from "./env";
import { paddle } from "./paddle";

/**
 * Whoever takes the money. Everything outside this interface speaks of plans and people,
 * so changing provider is one new file.
 */
export interface BillingProvider {
  readonly name: string;
  /** Somewhere to pay. Returns the address to open. */
  checkout(buyer: { userId: string; email: string; plan: PaidPlan }): Promise<string>;
  /** Move an existing subscription to another plan. */
  change(ref: string, plan: PaidPlan): Promise<void>;
  /** Where somebody changes their card, sees invoices or cancels. */
  portal(customer: string, ref: string): Promise<string>;
  cancelNow(ref: string): Promise<void>;
  /** What an incoming message says, or null if it was not signed by the provider. */
  read(request: Request): Promise<BillingEvent | null>;
}

export type PaidPlan = Exclude<PlanId, "free">;

export interface BillingEvent {
  id: string;
  /** Null for anything that does not change a subscription. */
  change: {
    userId: string;
    plan: PaidPlan;
    live: boolean;
    customer: string;
    ref: string;
    periodEnd: number | null;
    endsAt: number | null;
    at: number;
  } | null;
}

export function billingProvider(env: Env): BillingProvider {
  return paddle(env);
}

/**
 * Act on an event once, however many times it arrives and in whatever order.
 *
 * The record that it was seen and the change it makes are one transaction. Without that, a
 * crash between the two would either lose the change or make it twice.
 */
export async function apply(db: D1Database, provider: string, event: BillingEvent): Promise<"done" | "seen"> {
  const seen = await db.prepare("SELECT 1 FROM billing_event WHERE id = ?").bind(event.id).first();
  if (seen) return "seen";
  const work = [db.prepare("INSERT INTO billing_event (id, received_at) VALUES (?, ?)").bind(event.id, Date.now())];
  const { change } = event;
  // Somebody may have deleted their account between paying and this arriving.
  const known = change && (await db.prepare('SELECT 1 FROM "user" WHERE id = ?').bind(change.userId).first());
  if (change && known) {
    work.push(
      db
        .prepare(
          `INSERT INTO subscription (user_id, plan, status, provider, customer, ref, period_end, ends_at, changed_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
           ON CONFLICT (user_id) DO UPDATE SET plan = ?2, status = ?3, provider = ?4, customer = ?5, ref = ?6, period_end = ?7, ends_at = ?8, changed_at = ?9
           -- An older event about this subscription, or the end of one already replaced, changes nothing.
           WHERE (subscription.ref = ?6 AND subscription.changed_at <= ?9) OR (subscription.ref <> ?6 AND ?3 = 'live')`,
        )
        .bind(change.userId, change.plan, change.live ? "live" : "ended", provider, change.customer, change.ref, change.periodEnd, change.endsAt, change.at),
    );
  }
  try {
    await db.batch(work);
  } catch (error) {
    // The same event arriving twice at once: one of them recorded it first.
    if (await db.prepare("SELECT 1 FROM billing_event WHERE id = ?").bind(event.id).first()) return "seen";
    throw error;
  }
  return "done";
}
