import type { PlanId } from "../../lib/plans";
import type { Env } from "./env";
import { razorpay } from "./razorpay";

/**
 * Whoever takes the money. Everything outside this interface speaks of plans and people,
 * so changing provider is one new file.
 */
export interface BillingProvider {
  readonly name: string;
  /** Somewhere to pay. Returns the address to open. */
  checkout(buyer: { userId: string; plan: PaidPlan }): Promise<string>;
  /** No more payments. Returns when the plan stops, which is the end of what is paid for. */
  cancel(ref: string): Promise<number>;
  /** Stop it today. Already stopped is not a fault. */
  cancelNow(ref: string): Promise<void>;
  /** Whether it is taking payments at this moment. */
  running(ref: string): Promise<boolean>;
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
    /** `ending` is no more payments, with time left that has been paid for. */
    state: "live" | "ending" | "ended";
    /** Whether this undoes an earlier cancelling. */
    goesOn: boolean;
    customer: string;
    ref: string;
    /** When the subscription was made, and not when this happened to it. */
    madeAt: number;
    periodEnd: number | null;
    at: number;
  } | null;
}

export function billingProvider(env: Env): BillingProvider {
  return razorpay(env);
}

/** Working now: paid for, and not past an end that somebody asked for. */
export const LIVE = "status = 'live' AND (ends_at IS NULL OR ends_at > unixepoch('subsec') * 1000)";

/**
 * Act on an event once, however many times it arrives and in whatever order.
 *
 * One person has one subscription. Moving up a plan makes a second, and so does paying in
 * two tabs, so whichever was made first is stopped here. That comes before anything is
 * written down: if it fails, the event is not recorded, and the provider sends it again.
 *
 * The record that it was seen and the change it makes are one transaction. Without that, a
 * crash between the two would either lose the change or make it twice.
 */
export async function apply(db: D1Database, provider: BillingProvider, event: BillingEvent): Promise<"done" | "seen"> {
  const seen = await db.prepare("SELECT 1 FROM billing_event WHERE id = ?").bind(event.id).first();
  if (seen) return "seen";
  const work = [db.prepare("INSERT INTO billing_event (id, received_at) VALUES (?, ?)").bind(event.id, Date.now())];
  const { change } = event;
  if (change) {
    const known = await db.prepare('SELECT 1 FROM "user" WHERE id = ?').bind(change.userId).first();
    const now = await db
      .prepare(`SELECT ref, made_at, ${LIVE} AND ends_at IS NULL AS going FROM subscription WHERE user_id = ?`)
      .bind(change.userId)
      .first<{ ref: string; made_at: number; going: number }>();
    const other = now !== null && now.ref !== change.ref;
    let ours = known !== null;
    if (change.state === "live" && !known) {
      // Paid for after the account was deleted. Nobody should go on paying.
      await provider.cancelNow(change.ref);
    } else if (change.state === "live" && other) {
      if (now.going && change.madeAt < now.made_at) {
        ours = false;
        await provider.cancelNow(change.ref);
      } else {
        // With nothing else going on, this may be late word of one that has stopped since.
        ours = Boolean(now.going) || (await provider.running(change.ref));
        if (ours) await provider.cancelNow(now.ref);
      }
    }
    // The end of a subscription that has been replaced says nothing about the new one.
    if (ours && (change.state === "live" || !other)) {
      const endsAt = change.state === "ending" ? change.periodEnd : null;
      const keepEnd = change.state === "live" && !change.goesOn;
      work.push(
        db
          .prepare(
            `INSERT INTO subscription (user_id, plan, status, provider, customer, ref, period_end, ends_at, changed_at, made_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?11)
             ON CONFLICT (user_id) DO UPDATE SET plan = ?2, status = ?3, provider = ?4, customer = ?5, ref = ?6, period_end = ?7,
               ends_at = CASE WHEN ?10 AND subscription.ref = ?6 THEN subscription.ends_at ELSE ?8 END, changed_at = ?9, made_at = ?11
             WHERE (subscription.ref = ?6 AND subscription.changed_at <= ?9) OR (subscription.ref = ?12 AND ?12 <> ?6)`,
          )
          .bind(change.userId, change.plan, change.state === "ended" ? "ended" : "live", provider.name, change.customer, change.ref, change.periodEnd, endsAt, change.at, keepEnd ? 1 : 0, change.madeAt, now?.ref ?? change.ref),
      );
    }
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
