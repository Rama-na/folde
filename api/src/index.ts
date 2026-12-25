import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { createAuth } from "./auth";
import { PLANS } from "../../lib/plans";
import { apply, billingProvider, LIVE } from "./billing";
import { features, type Env } from "./env";
import { log as record } from "../../lib/log";
import { clearUp } from "./clean";
import { links } from "./links";
import { standing, usedThisMonth } from "./people";
import { fail, readJson, whole, type App } from "./http";

const app = new Hono<App>();

app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});
app.use("*", (c, next) =>
  cors({ origin: c.env.SITE_URL, credentials: true, allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"], allowHeaders: ["Content-Type"], maxAge: 86_400 })(c, next),
);
app.onError((error, c) => {
  // The kind of fault and where. Never what was in the request.
  record.error("api.fault", { method: c.req.method, place: c.req.path.split("/").slice(0, 3).join("/"), kind: error.message.slice(0, 80) });
  return fail(c, 500, "Something went wrong here. Nothing was changed. Try again in a minute.");
});

app.get("/v1/config", (c) => c.json(features(c.env)));

app.on(["GET", "POST"], "/api/auth/*", (c) => createAuth(c.env).handler(c.req.raw));

/* The payment provider calls this one. It has a signature and no session. */
app.post("/v1/billing/events", async (c) => {
  if (!features(c.env).billing) return fail(c, 404, "Not here.");
  const provider = billingProvider(c.env);
  const event = await provider.read(c.req.raw);
  if (!event) return fail(c, 401, "Not signed.");
  return c.json({ result: await apply(c.env.DB, provider, event) });
});

/* Opening a link needs the link and nothing else. */
app.route("/v1/links", links);

/* Being signed out is an answer and not a fault, so a browser has nothing to complain of. */
app.get("/v1/me", async (c, next) => {
  const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  return session ? next() : c.json({ user: null });
});

/* ---------------------------------------------------- everything below: signed in */

app.use("/v1/*", async (c, next) => {
  // Cookies travel with any request, so a change has to come from our own page.
  if (c.req.method !== "GET" && c.req.header("Origin") !== c.env.SITE_URL) return fail(c, 403, "Not from here.");
  const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return fail(c, 401, "Sign in first.");
  c.set("user", { id: session.user.id, name: session.user.name, email: session.user.email });
  await next();
});

app.get("/v1/me", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const { plan, payer, role } = await standing(c.env, user.id);
  const [used, subscription, people] = await Promise.all([
    usedThisMonth(db, payer),
    db.prepare(`SELECT ${LIVE} AS live, period_end, ends_at FROM subscription WHERE user_id = ?`).bind(user.id).first<{ live: number; period_end: number | null; ends_at: number | null }>(),
    role === "owner" && plan.people > 1
      ? db.prepare('SELECT u.id, u.name, u.email FROM member m JOIN "user" u ON u.id = m.user_id WHERE m.owner_id = ? ORDER BY m.joined_at').bind(user.id).all<{ id: string; name: string; email: string }>()
      : null,
  ]);
  return c.json({
    user: { name: user.name, email: user.email },
    plan: plan.id,
    allowance: { emails: plan.emails, links: c.env.LINKS ? plan.links : null },
    role,
    used,
    subscription: subscription && { live: subscription.live === 1, renews: subscription.period_end, ends: subscription.ends_at },
    team: people?.results ?? null,
  });
});

/* -------------------------------------------------------------------- sent log */

app.post("/v1/sends", async (c) => {
  const body = await readJson(c);
  const parts = whole(body.parts, 1, 500);
  const files = whole(body.files, 1, 5_000);
  const bytes = whole(body.bytes, 1, 1e11);
  if (parts === null || files === null || bytes === null) return fail(c, 400, "That is not something that can be sent.");
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 80) || null : null;
  const user = c.get("user");
  const { plan, payer } = await standing(c.env, user.id);
  const used = await usedThisMonth(c.env.DB, payer);
  if (plan.emails === 0) return fail(c, 402, "Sending from here is part of a paid plan. You can still save or share the files.");
  if (used + parts > plan.emails) {
    return fail(c, 402, `This would be ${used + parts} emails this month, and the ${plan.name} plan covers ${plan.emails}. You can still save or share the files.`);
  }
  const id = crypto.randomUUID();
  await c.env.DB.prepare("INSERT INTO send (id, user_id, payer_id, parts, files, bytes, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, user.id, payer, parts, files, bytes, label, Date.now())
    .run();
  return c.json({ id }, 201);
});

app.patch("/v1/sends/:id", async (c) => {
  const body = await readJson(c);
  const [sent, failed, unknown] = [body.sent, body.failed, body.unknown].map((n) => whole(n, 0, 500));
  if (sent === null || failed === null || unknown === null) return fail(c, 400, "Those counts do not make sense.");
  const done = await c.env.DB.prepare("UPDATE send SET sent = ?1, failed = ?2, unknown = ?3 WHERE id = ?4 AND user_id = ?5 AND ?1 + ?2 + ?3 <= parts")
    .bind(sent, failed, unknown, c.req.param("id"), c.get("user").id)
    .run();
  return done.meta.changes === 1 ? c.json({ ok: true }) : fail(c, 404, "There is no record of that.");
});

interface SendRow {
  id: string; name: string; parts: number; files: number; bytes: number; sent: number; failed: number; unknown: number; label: string | null; created_at: number;
}

/** Their own, and for the owner of a team, everybody's. */
const log = (c: Context<App>, before: number, count: number) =>
  c.env.DB.prepare(
    `SELECT s.id, u.name, s.parts, s.files, s.bytes, s.sent, s.failed, s.unknown, s.label, s.created_at
     FROM send s JOIN "user" u ON u.id = s.user_id WHERE (s.user_id = ?1 OR s.payer_id = ?1) AND s.created_at < ?2 ORDER BY s.created_at DESC LIMIT ?3`,
  )
    .bind(c.get("user").id, before, count)
    .all<SendRow>();

app.get("/v1/sends", async (c) => {
  const before = Number(c.req.query("before")) || Date.now() + 1;
  const { results } = await log(c, before, 51);
  return c.json({ sends: results.slice(0, 50), more: results.length > 50 });
});

app.get("/v1/sends.csv", async (c) => {
  const { results } = await log(c, Date.now() + 1, 50_000);
  // A label that starts with one of these would run as a formula in a spreadsheet.
  const cell = (value: string | number | null): string => {
    const text = String(value ?? "");
    const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  const rows = results.map((row) => [new Date(row.created_at).toISOString(), row.name, row.label, row.parts, row.sent, row.failed, row.unknown, row.files, row.bytes].map(cell).join(","));
  c.header("Content-Type", "text/csv; charset=utf-8");
  c.header("Content-Disposition", 'attachment; filename="sent.csv"');
  return c.body(["Date,Sent by,Label,Emails,Sent,Not sent,Not certain,Files,Bytes", ...rows].join("\r\n") + "\r\n");
});

/* --------------------------------------------------------------------- billing */

app.post("/v1/billing/checkout", async (c) => {
  if (!features(c.env).billing) return fail(c, 404, "Not here.");
  const { plan } = await readJson(c);
  if (plan !== "solo" && plan !== "team") return fail(c, 400, "There is no such plan.");
  const user = c.get("user");
  const now = await c.env.DB.prepare(`SELECT plan, ends_at FROM subscription WHERE user_id = ? AND ${LIVE}`).bind(user.id).first<{ plan: "solo" | "team"; ends_at: number | null }>();
  // Paying twice for one thing is the mistake to prevent here.
  if (now?.plan === plan) return fail(c, 409, now.ends_at ? "You have already paid for this plan. You can choose it again when it ends." : "You are already on this plan.");
  // Moving down would mean paying now for less than somebody already has.
  if (now && now.plan === "team") return fail(c, 409, `Cancel ${PLANS.team.name} first. You can choose ${PLANS[plan].name} when it ends.`);
  // Moving up is a new subscription. The old one is stopped once this one has been paid for.
  return c.json({ url: await billingProvider(c.env).checkout({ userId: user.id, plan }) });
});

app.post("/v1/billing/cancel", async (c) => {
  const id = c.get("user").id;
  const row = await c.env.DB.prepare(`SELECT ref, ends_at FROM subscription WHERE user_id = ? AND ${LIVE}`).bind(id).first<{ ref: string; ends_at: number | null }>();
  if (!row || !features(c.env).billing) return fail(c, 404, "There is no plan to cancel on this account.");
  if (row.ends_at) return c.json({ ends: row.ends_at });
  const ends = await billingProvider(c.env).cancel(row.ref);
  // Written down here, because the provider says nothing more until the day it stops.
  await c.env.DB.prepare("UPDATE subscription SET ends_at = ?1, changed_at = MAX(changed_at, ?2) WHERE user_id = ?3 AND ref = ?4").bind(ends, Date.now(), id, row.ref).run();
  return c.json({ ends });
});

/* ------------------------------------------------------------------------ team */

const hash = async (text: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((n) => n.toString(16).padStart(2, "0")).join("");

app.post("/v1/team/invites", async (c) => {
  const user = c.get("user");
  const { plan, role } = await standing(c.env, user.id);
  if (role !== "owner" || plan.people < 2) return fail(c, 403, "Only the owner of a team plan can add people.");
  const token = [...crypto.getRandomValues(new Uint8Array(24))].map((n) => n.toString(36).padStart(2, "0")).join("");
  await c.env.DB.prepare("INSERT INTO invite (token_hash, owner_id, expires_at) VALUES (?, ?, ?)").bind(await hash(token), user.id, Date.now() + 7 * 864e5).run();
  return c.json({ url: `${c.env.SITE_URL}/#/join/${token}` }, 201);
});

app.post("/v1/team/join", async (c) => {
  const { token } = await readJson(c);
  const user = c.get("user");
  const key = await hash(typeof token === "string" ? token : "");
  const invite = await c.env.DB.prepare("SELECT owner_id FROM invite WHERE token_hash = ? AND expires_at > ?").bind(key, Date.now()).first<{ owner_id: string }>();
  if (!invite) return fail(c, 404, "This invitation has been used or is out of date. Ask for a new one.");
  if (invite.owner_id === user.id) return fail(c, 409, "This is your own team.");
  const own = await standing(c.env, user.id);
  if (own.role === "owner") return fail(c, 409, "You have a plan of your own. Cancel it before joining a team.");
  const owner = await standing(c.env, invite.owner_id);
  // Counted and added in one statement, so two people cannot take the last place.
  const [joined] = await c.env.DB.batch([
    c.env.DB
      .prepare("INSERT OR REPLACE INTO member (user_id, owner_id, joined_at) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM member WHERE owner_id = ?2 AND user_id <> ?1) + 1 < ?4")
      .bind(user.id, invite.owner_id, Date.now(), owner.role === "owner" ? owner.plan.people : 0),
    c.env.DB.prepare("DELETE FROM invite WHERE token_hash = ?1 AND EXISTS (SELECT 1 FROM member WHERE user_id = ?2 AND owner_id = invite.owner_id)").bind(key, user.id),
  ]);
  return joined.meta.changes === 1 ? c.json({ ok: true }) : fail(c, 409, "That team is full.");
});

/** The owner removes somebody, or somebody leaves. */
app.delete("/v1/team/:id", async (c) => {
  const me = c.get("user").id;
  const who = c.req.param("id") === "me" ? me : c.req.param("id");
  const gone = await c.env.DB.prepare("DELETE FROM member WHERE user_id = ?1 AND (owner_id = ?2 OR user_id = ?2)").bind(who, me).run();
  return gone.meta.changes === 1 ? c.json({ ok: true }) : fail(c, 404, "They are not on this team.");
});

/* -------------------------------------------------------------------- your data */

app.get("/v1/export", async (c) => {
  const id = c.get("user").id;
  const all = async (sql: string) => (await c.env.DB.prepare(sql).bind(id).all()).results;
  const data = {
    account: (await all('SELECT name, email, emailVerified, createdAt FROM "user" WHERE id = ?'))[0],
    signIns: await all('SELECT providerId, createdAt FROM "account" WHERE userId = ?'),
    subscription: await all("SELECT plan, status, provider, customer, ref, period_end, ends_at FROM subscription WHERE user_id = ?"),
    team: await all('SELECT u.name, u.email, m.joined_at FROM member m JOIN "user" u ON u.id = m.user_id WHERE m.owner_id = ?'),
    sends: await all("SELECT created_at, label, parts, files, bytes, sent, failed, unknown FROM send WHERE user_id = ?"),
    links: await all("SELECT id, bytes, opens, max_opens, created_at, expires_at FROM link WHERE user_id = ?"),
  };
  c.header("Content-Disposition", 'attachment; filename="my-data.json"');
  return c.json(data);
});

app.delete("/v1/me", async (c) => {
  const { id, email } = c.get("user");
  const { confirm } = await readJson(c);
  if (confirm !== email) return fail(c, 400, "Type your email address exactly to delete the account.");
  const db = c.env.DB;
  const plan = await db.prepare("SELECT ref FROM subscription WHERE user_id = ?").bind(id).first<{ ref: string }>();
  // First, because an account that is gone but still being charged is the worst outcome.
  // If the provider cannot be reached this throws, and nothing has been deleted.
  if (plan && features(c.env).billing) await billingProvider(c.env).cancelNow(plan.ref);
  const files = await db.prepare("SELECT id FROM link WHERE user_id = ?").bind(id).all<{ id: string }>();
  if (files.results.length > 0) await c.env.LINKS?.delete(files.results.map((file) => file.id));
  await db.batch([
    ...["send WHERE user_id", "link WHERE user_id", "member WHERE owner_id", "member WHERE user_id", "invite WHERE owner_id", "subscription WHERE user_id", '"session" WHERE userId', '"account" WHERE userId', '"user" WHERE id'].map((where) =>
      db.prepare(`DELETE FROM ${where} = ?`).bind(id),
    ),
    db.prepare('DELETE FROM "verification" WHERE identifier LIKE ?').bind(`%${email}`),
  ]);
  return c.json({ ok: true });
});

app.notFound((c) => fail(c, 404, "Not here."));

export default {
  fetch: app.fetch,
  scheduled: async (_event: ScheduledController, env: Env) => {
    record.info("api.cleared", await clearUp(env));
  },
};
