/**
 * What this Worker is given. Anything marked optional switches a feature on by being
 * there: with none of them set, there is nothing to sign in with and nothing to buy, and
 * the site shows neither.
 */
export interface Env {
  DB: D1Database;
  /** Encrypted links. Ciphertext only. A bucket of its own. */
  LINKS?: R2Bucket;
  /** Where the site is served from. The only origin allowed to call this. */
  SITE_URL: string;
  /** Where this is served from. */
  API_URL: string;
  AUTH_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** For sign-in codes and team invitations. */
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  /** A key made in test mode takes test payments. There is no other switch. */
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  RAZORPAY_PLAN_SOLO?: string;
  RAZORPAY_PLAN_TEAM?: string;
}

export const features = (env: Env) => ({
  google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  email: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
  billing: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET && env.RAZORPAY_PLAN_SOLO && env.RAZORPAY_PLAN_TEAM),
  links: Boolean(env.LINKS),
});
