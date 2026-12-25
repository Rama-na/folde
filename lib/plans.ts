import { MB } from "./bytes";

/**
 * What each plan includes. The site, the API and the payment provider all read this one
 * file, so a price on the page is the price that is charged for.
 *
 * Every tool that runs on somebody's own device is in every plan, with no account.
 */
export type PlanId = "free" | "solo" | "team";

export interface Plan {
  id: PlanId;
  name: string;
  /** Per month, in the currency's ordinary unit. */
  price: { amount: number; currency: "INR" | "USD" } | null;
  /**
   * Emails a month. A fair-use figure and not a lock: sending happens on the person's own
   * device, through their own Gmail, so nothing here could truly prevent it.
   */
  emails: number;
  people: number;
  /** Encrypted links for files too large to email. */
  links: { live: number; bytes: number; days: number } | null;
}

export const PLANS: Record<PlanId, Plan> = {
  free: { id: "free", name: "Free", price: null, emails: 0, people: 1, links: null },
  solo: { id: "solo", name: "Solo", price: { amount: 499, currency: "INR" }, emails: 200, people: 1, links: { live: 10, bytes: 90 * MB, days: 7 } },
  team: { id: "team", name: "Team", price: { amount: 99, currency: "USD" }, emails: 2_000, people: 5, links: { live: 50, bytes: 90 * MB, days: 30 } },
};

export const PAID: readonly Plan[] = [PLANS.solo, PLANS.team];

export function planById(id: string | null | undefined): Plan {
  return id === "solo" || id === "team" ? PLANS[id] : PLANS.free;
}

export function priceText({ price }: Plan): string {
  if (!price) return "Free";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: price.currency, maximumFractionDigits: 0 }).format(price.amount).replace("US$", "$");
}
