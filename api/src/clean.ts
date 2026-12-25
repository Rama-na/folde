import { PLANS } from "../../lib/plans";
import type { Env } from "./env";

/**
 * Every ten minutes: delete what has run out.
 *
 * Expiry itself is enforced on every request. This is what makes the bytes go away too. A
 * bucket lifecycle rule would take up to a day, so there is one only as a backstop.
 */
export async function clearUp(env: Env, now = Date.now()): Promise<{ links: number }> {
  const { results } = await env.DB.prepare("SELECT id FROM link WHERE expires_at <= ?1 OR opens >= max_opens OR (ready = 0 AND created_at < ?2) LIMIT 500")
    .bind(now, now - 36e5)
    .all<{ id: string }>();
  const ids = results.map(({ id }) => id);
  if (ids.length > 0 && env.LINKS) {
    // The file before the row. If this fails, the row is still here to try again with.
    await env.LINKS.delete(ids);
    for (let i = 0; i < ids.length; i += 50) {
      const some = ids.slice(i, i + 50);
      await env.DB.prepare(`DELETE FROM link WHERE id IN (${some.map(() => "?").join()})`).bind(...some).run();
    }
  }
  // Anything older than the longest link there can be has no row left to find it by.
  const oldest = now - (Math.max(...Object.values(PLANS).map((plan) => plan.links?.days ?? 0)) + 1) * 864e5;
  const listed = await env.LINKS?.list({ limit: 1_000 });
  const lost = listed?.objects.filter((object) => object.uploaded.getTime() < oldest).map(({ key }) => key) ?? [];
  if (lost.length > 0) await env.LINKS?.delete(lost);

  const iso = new Date(now).toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM "session" WHERE expiresAt < ?').bind(iso),
    env.DB.prepare('DELETE FROM "verification" WHERE expiresAt < ?').bind(iso),
    // Holds network addresses, for as long as it takes to notice somebody guessing codes.
    env.DB.prepare('DELETE FROM "rateLimit" WHERE lastRequest < ?').bind(now - 36e5),
    env.DB.prepare("DELETE FROM invite WHERE expires_at < ?").bind(now),
    env.DB.prepare("DELETE FROM billing_event WHERE received_at < ?").bind(now - 180 * 864e5),
  ]);
  return { links: ids.length };
}
