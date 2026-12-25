import { PLANS, planById, type Plan } from "../../lib/plans";
import { LIVE } from "./billing";
import { features, type Env } from "./env";

/** Whose plan somebody is on: their own, or the team they belong to. */
export interface Standing {
  plan: Plan;
  /** The account that pays, which is also whose allowance is used. */
  payer: string;
  role: "owner" | "member" | "none";
}

export async function standing(env: Env, userId: string): Promise<Standing> {
  const db = env.DB;
  const own = await db.prepare(`SELECT plan FROM subscription WHERE user_id = ? AND ${LIVE}`).bind(userId).first<{ plan: string }>();
  if (own) return { plan: planById(own.plan), payer: userId, role: "owner" };
  const team = await db
    .prepare(`SELECT m.owner_id, s.plan FROM member m JOIN subscription s ON s.user_id = m.owner_id AND ${LIVE} WHERE m.user_id = ?`)
    .bind(userId)
    .first<{ owner_id: string; plan: string }>();
  if (team && planById(team.plan).people > 1) return { plan: planById(team.plan), payer: team.owner_id, role: "member" };
  // Until there is a way to pay, nobody is asked to: a free account gets what Solo gets.
  const plan = features(env).billing ? PLANS.free : { ...PLANS.free, emails: PLANS.solo.emails, links: PLANS.solo.links };
  return { plan, payer: userId, role: "none" };
}

/** Emails this month across everybody on the plan. One that may have gone counts. */
export async function usedThisMonth(db: D1Database, payer: string, now = new Date()): Promise<number> {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const row = await db.prepare("SELECT COALESCE(SUM(sent + unknown), 0) AS n FROM send WHERE payer_id = ? AND created_at >= ?").bind(payer, start).first<{ n: number }>();
  return row?.n ?? 0;
}
