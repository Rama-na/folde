/**
 * Which outside services this build is connected to.
 *
 * With nothing configured, which is the default, the answer is none: the browser is told
 * to refuse any connection that is not to this site, and nothing about accounts, sending
 * or plans appears. Each service is switched on by one setting when the site is built.
 * DEPLOY.md says where each of them comes from.
 */
export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
export const PADDLE_TOKEN = process.env.NEXT_PUBLIC_PADDLE_TOKEN ?? "";

export const services = {
  gmail: GOOGLE_CLIENT_ID !== "",
  account: API_URL !== "",
  payments: API_URL !== "" && PADDLE_TOKEN !== "",
} as const;

export interface Connections {
  connect: string[];
  script: string[];
  frame: string[];
  style: string[];
}

/** `paying` is the one page that opens the payment window. No other page may. */
export function allowedConnections(paying: boolean): Connections {
  const allowed: Connections = { connect: [], script: [], frame: [], style: [] };
  if (services.gmail) {
    allowed.connect.push("https://gmail.googleapis.com", "https://accounts.google.com/gsi/");
    allowed.script.push("https://accounts.google.com/gsi/client");
    allowed.frame.push("https://accounts.google.com/gsi/");
  }
  if (services.account) allowed.connect.push(API_URL);
  if (services.payments && paying) {
    allowed.script.push("https://cdn.paddle.com/paddle/v2/paddle.js");
    allowed.frame.push("https://buy.paddle.com", "https://sandbox-buy.paddle.com");
    allowed.style.push("https://cdn.paddle.com");
  }
  return allowed;
}
