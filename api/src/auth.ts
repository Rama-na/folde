import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { BRAND } from "../../lib/brand";
import { features, type Env } from "./env";
import { sendEmail } from "./email";

/**
 * Signing in: Google, or a code sent by email. No passwords, so there are none to lose.
 *
 * Google is asked who somebody is and nothing more. The permission to send email is a
 * separate request, made by the page at the first send, and its token never comes here.
 */
export function createAuth(env: Env) {
  const { google, email } = features(env);
  return betterAuth({
    appName: BRAND.name,
    database: env.DB,
    baseURL: env.API_URL,
    basePath: "/api/auth",
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.SITE_URL],
    socialProviders: google ? { google: { clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET!, prompt: "select_account" } } : {},
    account: { accountLinking: { enabled: true, trustedProviders: ["google"] } },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    plugins: email
      ? [
          emailOTP({
            otpLength: 6,
            expiresIn: 600,
            allowedAttempts: 5,
            storeOTP: "hashed",
            sendVerificationOTP: async ({ email: to, otp }) => {
              await sendEmail(env, {
                to,
                subject: `${otp} is your ${BRAND.name} code`,
                text: `Your code is ${otp}\n\nIt works for 10 minutes. If you did not ask for it, ignore this email and nothing will happen.`,
              });
            },
          }),
        ]
      : [],
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      // By address, and a phone network puts many people behind one. Three a minute, the
      // usual figure, would lock out strangers. A code itself allows five guesses.
      customRules: { "/email-otp/send-verification-otp": { window: 60, max: 12 }, "/sign-in/email-otp": { window: 60, max: 12 } },
    },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    databaseHooks: {
      user: { create: { before: async (user) => ({ data: { ...user, image: null } }) } },
      // Neither is needed to keep somebody signed in, so neither is kept.
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
      // Google hands over tokens along with the name. They are never used, so never stored.
      account: {
        create: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
        update: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
      },
    },
  });
}

const NO_TOKENS = { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null };

export type Auth = ReturnType<typeof createAuth>;
