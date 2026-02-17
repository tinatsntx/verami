CREATE TABLE IF NOT EXISTS "match_slates" (
  "id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "generated_at" TIMESTAMP(3) NOT NULL,
  "next_drop_at" TIMESTAMP(3) NOT NULL,
  "tier" TEXT NOT NULL,
  "slate_size" INTEGER NOT NULL,
  "data" JSONB NOT NULL,
  CONSTRAINT "match_slates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "match_slates_user_id_key" UNIQUE ("user_id"),
  CONSTRAINT "match_slates_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "match_slates_next_drop_at_idx" ON "match_slates"("next_drop_at");
