CREATE TABLE IF NOT EXISTS "user_contact_prefs" (
  "user_id" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  "e164" TEXT,
  "sms_opt_in" BOOLEAN NOT NULL DEFAULT FALSE,
  "preferred_order" TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  "timezone" TEXT,
  "locale" TEXT,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "concierge_opt_ins" (
  "user_id" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  "channel" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "locale" TEXT,
  "source" TEXT,
  "ts" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "concierge_message_log" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
  "channel" TEXT NOT NULL,
  "template" TEXT,
  "body" TEXT,
  "provider_id" TEXT,
  "status" TEXT,
  "error_code" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "concierge_message_log_user_id_idx" ON "concierge_message_log" ("user_id");

CREATE TABLE IF NOT EXISTS "inbound_messages" (
  "id" TEXT PRIMARY KEY,
  "from_e164" TEXT,
  "to_e164" TEXT,
  "body" TEXT,
  "keyword" TEXT,
  "raw" JSONB,
  "received_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "sms_send_quota" (
  "user_id" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  "day" DATE NOT NULL DEFAULT CURRENT_DATE,
  "sent" INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS "message_templates" (
  "id" TEXT PRIMARY KEY,
  "channel" TEXT NOT NULL,
  "key" TEXT NOT NULL UNIQUE,
  "body" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'enabled',
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
