import { Hono } from "hono";
import { createAuth } from "./auth";
import { fail, readJson, whole, type App } from "./http";
import { standing } from "./people";

/**
 * Encrypted files that wait to be collected.
 *
 * They are encrypted on the sender's device, and the key is in the part of the link after
 * the `#`, which browsers do not send. So this holds bytes it cannot read: no name, no
 * type, and no way to find out. The time limit is checked on every request and does not
 * depend on when the file is really deleted, which is a few minutes later.
 */
export const links = new Hono<App>();

interface Row {
  bytes: number; opens: number; max_opens: number; expires_at: number;
}
const GONE = "This link has run out or was switched off. Ask whoever sent it for a new one.";

links.use("*", async (c, next) => (c.env.LINKS ? next() : fail(c, 404, "Not here.")));

links.get("/:id/public", async (c) => {
  const row = await c.env.DB.prepare("SELECT bytes, opens, max_opens, expires_at FROM link WHERE id = ? AND ready = 1 AND expires_at > ? AND opens < max_opens").bind(c.req.param("id"), Date.now()).first<Row>();
  if (!row) return fail(c, 410, GONE);
  return c.json({ bytes: row.bytes, expires: row.expires_at, left: row.max_opens - row.opens });
});

links.post("/:id/open", async (c) => {
  if (c.req.header("Origin") !== c.env.SITE_URL) return fail(c, 403, "Not from here.");
  const id = c.req.param("id");
  // Checked and counted in one statement, so two people at once cannot both be the last.
  const counted = await c.env.DB.prepare("UPDATE link SET opens = opens + 1 WHERE id = ? AND ready = 1 AND expires_at > ? AND opens < max_opens").bind(id, Date.now()).run();
  if (counted.meta.changes !== 1) return fail(c, 410, GONE);
  const object = await c.env.LINKS!.get(id);
  if (!object) return fail(c, 410, GONE);
  return new Response(object.body, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(object.size) } });
});

links.use("*", async (c, next) => {
  if (c.req.method !== "GET" && c.req.header("Origin") !== c.env.SITE_URL) return fail(c, 403, "Not from here.");
  const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return fail(c, 401, "Sign in first.");
  c.set("user", { id: session.user.id, name: session.user.name, email: session.user.email });
  await next();
});

links.get("/", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, bytes, opens, max_opens, created_at, expires_at FROM link WHERE user_id = ? AND ready = 1 AND expires_at > ? ORDER BY created_at DESC").bind(c.get("user").id, Date.now()).all();
  return c.json({ links: results });
});

links.post("/", async (c) => {
  const body = await readJson(c);
  const user = c.get("user");
  const { plan } = await standing(c.env.DB, user.id);
  if (!plan.links) return fail(c, 402, "Links are part of a paid plan.");
  const bytes = whole(body.bytes, 1, plan.links.bytes);
  const days = whole(body.days, 1, plan.links.days);
  const opens = whole(body.opens, 1, 100);
  if (bytes === null) return fail(c, 413, "That is too large for a link.");
  if (days === null || opens === null) return fail(c, 400, "Choose how long it lasts and how often it can be opened.");
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, "0")).join("");
  const made = await c.env.DB.prepare(
    "INSERT INTO link (id, user_id, bytes, max_opens, created_at, expires_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM link WHERE user_id = ?2 AND expires_at > ?5) < ?7",
  )
    .bind(id, user.id, bytes, opens, Date.now(), Date.now() + days * 864e5, plan.links.live)
    .run();
  if (made.meta.changes !== 1) return fail(c, 409, `You have ${plan.links.live} links at once, which is the most the ${plan.name} plan allows. Switch one off first.`);
  return c.json({ id }, 201);
});

links.put("/:id/content", async (c) => {
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT bytes FROM link WHERE id = ? AND user_id = ? AND ready = 0").bind(id, c.get("user").id).first<{ bytes: number }>();
  if (!row) return fail(c, 404, "There is no link waiting for this file.");
  if (Number(c.req.header("Content-Length")) !== row.bytes || !c.req.raw.body) return fail(c, 400, "The file is not the size that was promised.");
  await c.env.LINKS!.put(id, c.req.raw.body);
  await c.env.DB.prepare("UPDATE link SET ready = 1 WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

links.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT 1 FROM link WHERE id = ? AND user_id = ?").bind(id, c.get("user").id).first();
  if (!row) return fail(c, 404, "That link is already gone.");
  // Off first. Whatever happens to the file after this, nobody can open it.
  await c.env.DB.prepare("UPDATE link SET expires_at = 0 WHERE id = ?").bind(id).run();
  await c.env.LINKS!.delete(id);
  await c.env.DB.prepare("DELETE FROM link WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});
