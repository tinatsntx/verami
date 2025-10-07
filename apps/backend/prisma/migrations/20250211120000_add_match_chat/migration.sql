-- Add chat consent tracking columns to matches and introduce match messages table

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

ALTER TABLE "matches"
  ADD COLUMN "a_chat_confirmed_at" TIMESTAMP(3),
  ADD COLUMN "b_chat_confirmed_at" TIMESTAMP(3),
  ADD COLUMN "chat_opened_at" TIMESTAMP(3);

CREATE TABLE "match_messages" (
  "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
  "match_id" UUID NOT NULL,
  "sender_id" UUID NOT NULL,
  "body" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "match_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "match_messages_match_id_idx" ON "match_messages" ("match_id");

ALTER TABLE "match_messages"
  ADD CONSTRAINT "match_messages_match_id_fkey"
  FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "match_messages"
  ADD CONSTRAINT "match_messages_sender_id_fkey"
  FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
