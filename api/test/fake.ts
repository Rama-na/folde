/**
 * The Worker as it is deployed, running here with a real D1 and a real R2, and with
 * everybody it talks to replaced: Google, Paddle and the email sender.
 */
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare, Response as FakeResponse } from "miniflare";

const HERE = join(import.meta.dirname, "..");
export const WEBHOOK_SECRET = "pdl_ntfset_test";
export const PRICES = { solo: "pri_solo", team: "pri_team" };

export interface World {
  mf: Miniflare;
  api: string;
  site: string;
  /** Sign-in codes, by address, newest last. */
  mail: { to: string; subject: string; text: string }[];
  paddle: { method: string; path: string; body: unknown }[];
  /** Make the payment provider unreachable. */
  paddleDown: boolean;
  google: { scope: string | null }[];
  strangers: string[];
  sql(statement: string, ...values: unknown[]): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
}

export async function world(options: { port: number; site: string; bare?: boolean }): Promise<World> {
  const bundle = join(HERE, "dist", "index.js");
  if (!existsSync(bundle)) throw new Error("No bundle. Run npm run bundle in api/ first.");
  const api = `http://127.0.0.1:${options.port}`;
  const state = { mail: [] as World["mail"], paddle: [] as World["paddle"], google: [] as World["google"], strangers: [] as string[], paddleDown: false };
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
            PADDLE_API_KEY: "pdl_test", PADDLE_WEBHOOK_SECRET: WEBHOOK_SECRET, PADDLE_ENVIRONMENT: "sandbox",
            PADDLE_PRICE_SOLO: PRICES.solo, PADDLE_PRICE_TEAM: PRICES.team,
          }),
    },
    outboundService: async (request) => {
      const url = new URL(request.url);
      if (url.hostname === "api.resend.com") {
        const { to, subject, text } = (await request.json()) as { to: string[]; subject: string; text: string };
        state.mail.push({ to: to[0], subject, text });
        return FakeResponse.json({ id: "1" });
      }
      if (url.hostname === "sandbox-api.paddle.com") {
        if (state.paddleDown) return new FakeResponse("down", { status: 503 });
        state.paddle.push({ method: request.method, path: url.pathname, body: await request.json().catch(() => null) });
        if (url.pathname === "/transactions") return FakeResponse.json({ data: { id: "txn_1", checkout: { url: `${options.site}/pay/?_ptxn=txn_1` } } });
        if (url.pathname.endsWith("/portal-sessions")) return FakeResponse.json({ data: { urls: { general: { overview: "https://customer-portal.paddle.com/x" } } } });
        return FakeResponse.json({ data: { id: "ok" } });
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

/** A payment event, signed the way Paddle signs one. */
export function signedEvent(event: object, options: { secret?: string; at?: number } = {}): { body: string; signature: string } {
  const body = JSON.stringify(event);
  const ts = Math.floor((options.at ?? Date.now()) / 1000);
  const h1 = createHmac("sha256", options.secret ?? WEBHOOK_SECRET).update(`${ts}:${body}`).digest("hex");
  return { body, signature: `ts=${ts};h1=${h1}` };
}

export function subscriptionEvent(user: string, plan: keyof typeof PRICES, change: { id?: string; status?: string; at?: number; ref?: string; type?: string } = {}): object {
  return {
    event_id: change.id ?? `evt_${crypto.randomUUID()}`,
    event_type: `subscription.${change.type ?? "updated"}`,
    occurred_at: new Date(change.at ?? Date.now()).toISOString(),
    data: {
      id: change.ref ?? "sub_1", status: change.status ?? "active", customer_id: "ctm_1", custom_data: { user_id: user },
      current_billing_period: { ends_at: new Date(Date.now() + 30 * 864e5).toISOString() }, scheduled_change: null, items: [{ price: { id: PRICES[plan] } }],
    },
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
