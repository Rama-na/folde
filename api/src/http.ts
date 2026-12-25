import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Env } from "./env";

export interface App {
  Bindings: Env;
  Variables: { user: { id: string; name: string; email: string } };
}

/** A sentence somebody can read, because it goes on their screen as it is. */
export const fail = (c: Context<App>, status: ContentfulStatusCode, message: string) => c.json({ message }, status);

export async function readJson(c: Context<App>): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  return body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

export const whole = (value: unknown, least: number, most: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= least && value <= most ? value : null;
