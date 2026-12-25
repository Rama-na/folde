"use client";

import { GMAIL_SCOPE } from "@/modules/mail/gmail";
import { GOOGLE_CLIENT_ID } from "./services";

/**
 * Permission from Google to send email as somebody, and nothing else.
 *
 * Asked for when they press Send, in Google's own window. What comes back is a pass that
 * lasts an hour. It is held in this variable and nowhere else, and it is gone when the
 * tab closes.
 */
interface TokenAnswer {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
}
interface TokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}
interface GoogleIdentity {
  accounts: {
    oauth2: {
      initTokenClient(options: {
        client_id: string;
        scope: string;
        callback: (answer: TokenAnswer) => void;
        error_callback: (error: { type?: string }) => void;
      }): TokenClient;
    };
  };
}

let pass: { token: string; until: number } | null = null;
let loading: Promise<GoogleIdentity> | null = null;

const present = (): GoogleIdentity | undefined => (window as unknown as { google?: GoogleIdentity }).google;

/** Fetch Google's script. Called when the sending screen opens and not before. */
export function prepareGoogle(): Promise<GoogleIdentity> {
  loading ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => {
      const google = present();
      if (google) resolve(google);
      else reject(new Error("missing"));
    };
    script.onerror = () => reject(new Error("blocked"));
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

export const hasPass = (): boolean => pass !== null && pass.until > Date.now();
export const currentPass = (): string => pass?.token ?? "";
export const dropPass = (): void => {
  pass = null;
};

export type Permission = "given" | "refused" | "closed" | "blocked" | "unavailable";

/** Must be called straight from a press, or a phone will not open Google's window. */
export async function askPermission(): Promise<Permission> {
  if (hasPass()) return "given";
  let google = present();
  try {
    google ??= await prepareGoogle();
  } catch {
    return "unavailable";
  }
  const { oauth2 } = google.accounts;
  return new Promise((resolve) => {
    oauth2
      .initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: GMAIL_SCOPE,
        callback: (answer) => {
          // Somebody can continue without ticking the box, which gives a pass that cannot send.
          if (!answer.access_token || !answer.scope?.split(" ").includes(GMAIL_SCOPE)) {
            resolve("refused");
            return;
          }
          pass = { token: answer.access_token, until: Date.now() + (Number(answer.expires_in ?? 3_600) - 60) * 1_000 };
          resolve("given");
        },
        error_callback: ({ type }) => resolve(type === "popup_failed_to_open" ? "blocked" : "closed"),
      })
      .requestAccessToken({ prompt: "" });
  });
}
