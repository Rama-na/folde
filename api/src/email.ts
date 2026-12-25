import type { Env } from "./env";

/** Email from us: a sign-in code or an invitation. Never anybody's documents. */
export async function sendEmail(env: Env, message: { to: string; subject: string; text: string }): Promise<void> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new Error("email is not set up");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text }),
  });
  if (!response.ok) throw new Error(`email refused: ${response.status}`);
}
