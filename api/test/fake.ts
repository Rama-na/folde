/**
 * The Worker as it is deployed, running here with a real D1 and a real R2, and with
 * everybody it talks to replaced: Google, Razorpay and the email sender.
 */
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare, Response as FakeResponse } from "miniflare";

const HERE = join(import.meta.dirname, "..");
export const WEBHOOK_SECRET = "whsec_test";
export const RAZORPAY_PLANS = { solo: "plan_solo", team: "plan_team" };

export interface World {
  mf: Miniflare;
  api: string;
  site: string;
  /** Sign-in codes, by address, newest last. */
  mail: { to: string; subject: string; text: string }[];
  /** What was asked of the payment provider. */
  razorpay: { method: string; path: string; body: Record<string, unknown> | null }[];
  /** How each subscription stands there. One it has not heard of is taken to be running. */
  subscriptions: Map<string, string>;
  /** Make the payment provider unreachable. */
  razorpayDown: boolean;
  google: { scope: string | null }[];
  strangers: string[];
  sql(statement: string, ...values: unknown[]): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
}

export async function world(options: { port: number; site: string; bare?: boolean }): Promise<World> {
  const bundle = join(HERE, "dist", "index.js");
  if (!existsSync(bundle)) throw new Error("No bundle. Run npm run bundle in api/ first.");
  const api = `http://127.0.0.1:${options.port}`;
  const state = { mail: [] as World["mail"], razorpay: [] as World["razorpay"], subscriptions: new Map<string, string>(), google: [] as World["google"], strangers: [] as string[], razorpayDown: false };
  const mf = new Miniflare(convertV4MiniflareOptions({
    port: options.port,
    host: "127.0.0.1",
    modulesRoot: join(HERE, "dist"),
    modules: [{ type: "ESModule", path: bundle, contents: readFileSync(bundle, "utf8") }],
    compatibilityDate: "2026-09-11",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: { DB: "test" },
    ...(options.bare ? {} : { r2Buckets: { LINKS: "links" } }),
    bindings: {
      SITE_URL: options.site,
      API_URL: api,
      AUTH_SECRET: "a-test-secret-with-enough-entropy-8Jx2mQ9vRk4w",
      ...(options.bare
        ? {}
        : {
            GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret",
            RESEND_API_KEY: "re_test", EMAIL_FROM: "ReadyPDF <hello@example.com>",
            RAZORPAY_KEY_ID: "rzp_test_key", RAZORPAY_KEY_SECRET: "rzp-secret", RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
            RAZORPAY_PLAN_SOLO: RAZORPAY_PLANS.solo, RAZORPAY_PLAN_TEAM: RAZORPAY_PLANS.team,
          }),
    },
    outboundService: async (request) => {
      const url = new URL(request.url);
      if (url.hostname === "api.resend.com") {
        const { to, subject, text } = (await request.json()) as { to: string[]; subject: string; text: string };
        state.mail.push({ to: to[0], subject, text });
        return FakeResponse.json({ id: "1" });
      }
      if (url.hostname === "api.razorpay.com") {
        if (state.razorpayDown) return new FakeResponse("down", { status: 503 });
        if (request.headers.get("Authorization") !== `Basic ${btoa("rzp_test_key:rzp-secret")}`) return new FakeResponse("no", { status: 401 });
        const body = request.method === "POST" ? ((await request.json()) as Record<string, unknown>) : null;
        state.razorpay.push({ method: request.method, path: url.pathname, body });
        const [, , , ref = `sub_made${state.subscriptions.size + 1}`, doing] = url.pathname.split("/");
        const before = state.subscriptions.get(ref) ?? (request.method === "POST" && !doing ? "created" : "active");
        // As documented: what is over cannot be cancelled again.
        if (doing === "cancel" && ["cancelled", "completed", "expired"].includes(before)) {
          return FakeResponse.json({ error: { code: "BAD_REQUEST_ERROR", description: `Subscription is not cancellable in ${before} status.`, field: "status" } }, { status: 400 });
        }
        const status = doing === "cancel" && body?.cancel_at_cycle_end === false ? "cancelled" : before;
        state.subscriptions.set(ref, status);
        return FakeResponse.json({ id: ref, entity: "subscription", status, current_end: status === "created" ? null : MONTH_END(), ended_at: null, short_url: `https://rzp.io/rzp/${ref}` });
      }
      if (url.hostname === "oauth2.googleapis.com" && url.pathname === "/token") {
        const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
        const now = Math.floor(Date.now() / 1000);
        const id = `${part({ alg: "none" })}.${part({ iss: "https://accounts.google.com", aud: "test-client", sub: "g-1", email: "google.person@example.com", email_verified: true, name: "Google Person", picture: "https://example.com/p.jpg", iat: now, exp: now + 3600 })}.x`;
        return FakeResponse.json({ access_token: "GOOGLE-ACCESS", refresh_token: "GOOGLE-REFRESH", id_token: id, expires_in: 3600, token_type: "Bearer", scope: "openid email profile" });
      }
      state.strangers.push(request.url);
      return new FakeResponse("nobody here", { status: 599 });
    },
  }));
  await mf.ready;
  const db = await mf.getD1Database("DB");
  for (const file of readdirSync(join(HERE, "migrations")).sort()) {
    const sql = readFileSync(join(HERE, "migrations", file), "utf8").replace(/--.*$/gm, "");
    for (const statement of sql.split(";")) if (statement.trim()) await db.prepare(statement).run();
  }
  return Object.assign(state, {
    mf,
    api,
    site: options.site,
    sql: async (statement: string, ...values: unknown[]) => (await db.prepare(statement).bind(...values).all()).results as Record<string, unknown>[],
    close: () => mf.dispose(),
  });
}

/** In seconds, as Razorpay gives its times. */
const MONTH_END = (): number => Math.floor(Date.now() / 1000) + 30 * 86_400;

export interface PaymentEvent {
  body: string;
  headers: Record<string, string>;
}

/** A payment event, signed the way Razorpay signs one: the time is inside, the id is outside. */
export function signedEvent(event: object, options: { secret?: string; id?: string } = {}): PaymentEvent {
  const body = JSON.stringify(event);
  return {
    body,
    headers: {
      "X-Razorpay-Signature": createHmac("sha256", options.secret ?? WEBHOOK_SECRET).update(body).digest("hex"),
      "x-razorpay-event-id": options.id ?? crypto.randomUUID(),
    },
  };
}

export function subscriptionEvent(
  user: string | null,
  plan: keyof typeof RAZORPAY_PLANS | "something-else",
  change: { status?: string; at?: number; ref?: string; type?: string; end?: number; made?: number } = {},
): object {
  const status = change.status ?? "active";
  return {
    entity: "event", account_id: "acc_1", event: `subscription.${change.type ?? (status === "active" ? "charged" : status)}`, contains: ["subscription"],
    payload: {
      subscription: {
        entity: {
          id: change.ref ?? "sub_1", entity: "subscription", plan_id: plan === "something-else" ? "plan_other" : RAZORPAY_PLANS[plan], customer_id: "cust_1", status,
          current_end: change.end ? Math.floor(change.end / 1000) : MONTH_END(), notes: user === null ? [] : { user_id: user }, created_at: Math.floor((change.made ?? change.at ?? Date.now()) / 1000),
        },
      },
    },
    created_at: Math.floor((change.at ?? Date.now()) / 1000),
  };
}

let people = 0;

/** Somebody with a browser: keeps cookies, and says which page it is on. */
export class Person {
  private cookies = new Map<string, string>();
  private readonly address = `198.51.${Math.floor(people / 250)}.${(people++ % 250) + 1}`;
  constructor(private readonly at: World) {}

  async call(method: string, path: string, body?: unknown, options: { origin?: string | null; raw?: Uint8Array; headers?: Record<string, string> } = {}): Promise<Response> {
    const response = await fetch(this.at.api + path, {
      method,
      redirect: "manual",
      headers: {
        ...(options.origin === null ? {} : { Origin: options.origin ?? this.at.site }),
        "cf-connecting-ip": this.address,
        Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...options.headers,
      },
      ...(options.raw ? { body: options.raw as BodyInit } : body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      if (/max-age=0/i.test(cookie)) this.cookies.delete(pair.slice(0, at));
      else this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  }
  async json<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T & { status: number }> {
    const response = await this.call(method, path, body);
    return { ...((await response.json().catch(() => ({}))) as T), status: response.status };
  }
  async signIn(email: string): Promise<string> {
    await this.call("POST", "/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" });
    const code = /\d{6}/.exec(this.at.mail.findLast((mail) => mail.to === email)?.subject ?? "")?.[0] ?? "";
    const result = await this.json<{ user?: { id: string } }>("POST", "/api/auth/sign-in/email-otp", { email, otp: code });
    return result.user?.id ?? "";
  }
}
