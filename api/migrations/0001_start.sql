-- Signing in. Better Auth owns these; the columns for tokens, addresses and devices exist
-- because it expects them, and src/auth.ts makes sure they stay empty.
CREATE TABLE "user" ("id" text NOT NULL PRIMARY KEY, "name" text NOT NULL, "email" text NOT NULL UNIQUE, "emailVerified" integer NOT NULL, "image" text, "createdAt" date NOT NULL, "updatedAt" date NOT NULL);
CREATE TABLE "session" ("id" text NOT NULL PRIMARY KEY, "expiresAt" date NOT NULL, "token" text NOT NULL UNIQUE, "createdAt" date NOT NULL, "updatedAt" date NOT NULL, "ipAddress" text, "userAgent" text, "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE);
CREATE TABLE "account" ("id" text NOT NULL PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL, "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date NOT NULL, "updatedAt" date NOT NULL);
CREATE TABLE "verification" ("id" text NOT NULL PRIMARY KEY, "identifier" text NOT NULL, "value" text NOT NULL, "expiresAt" date NOT NULL, "createdAt" date NOT NULL, "updatedAt" date NOT NULL);
CREATE TABLE "rateLimit" ("id" text NOT NULL PRIMARY KEY, "key" text NOT NULL UNIQUE, "count" integer NOT NULL, "lastRequest" bigint NOT NULL);
CREATE INDEX "session_userId_idx" ON "session" ("userId");
CREATE INDEX "account_userId_idx" ON "account" ("userId");
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");

-- Times below are milliseconds since 1970.

CREATE TABLE subscription (
  user_id     TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  plan        TEXT NOT NULL,
  status      TEXT NOT NULL,             -- live | ended
  provider    TEXT NOT NULL,
  customer    TEXT NOT NULL,
  ref         TEXT NOT NULL,
  made_at     INTEGER NOT NULL,          -- when it was made, so that the newer of two is kept
  period_end  INTEGER,
  ends_at     INTEGER,                   -- set when it has been cancelled but is still paid for
  changed_at  INTEGER NOT NULL           -- when the provider says it happened, not when we heard
);

-- Every payment event ever acted on, so that one delivered twice is acted on once.
CREATE TABLE billing_event (id TEXT PRIMARY KEY, received_at INTEGER NOT NULL);

CREATE TABLE member (
  user_id    TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  owner_id   TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  joined_at  INTEGER NOT NULL
);
CREATE INDEX member_owner ON member (owner_id);

CREATE TABLE invite (
  token_hash  TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL
);

-- What was sent, without what it was or who it went to. There is no column for either.
CREATE TABLE send (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  payer_id    TEXT NOT NULL,
  parts       INTEGER NOT NULL,
  files       INTEGER NOT NULL,
  bytes       INTEGER NOT NULL,
  sent        INTEGER NOT NULL DEFAULT 0,
  failed      INTEGER NOT NULL DEFAULT 0,
  unknown     INTEGER NOT NULL DEFAULT 0,
  label       TEXT,                      -- only what somebody typed for this list
  created_at  INTEGER NOT NULL
);
CREATE INDEX send_user ON send (user_id, created_at);
CREATE INDEX send_payer ON send (payer_id, created_at);

-- An encrypted file waiting for whoever has the link. The key is not here, or anywhere.
CREATE TABLE link (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  bytes       INTEGER NOT NULL,
  ready       INTEGER NOT NULL DEFAULT 0,
  opens       INTEGER NOT NULL DEFAULT 0,
  max_opens   INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX link_user ON link (user_id);
CREATE INDEX link_expiry ON link (expires_at);
