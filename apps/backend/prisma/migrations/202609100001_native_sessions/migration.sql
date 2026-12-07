-- CreateTable
CREATE TABLE "native_auth_grants" (
    "code_hash" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "native_auth_grants_pkey" PRIMARY KEY ("code_hash")
);

-- CreateTable
CREATE TABLE "native_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "native_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "native_refresh_tokens" (
    "token_hash" TEXT NOT NULL,
    "session_id" UUID NOT NULL,
    "consumed_at" TIMESTAMP(3),

    CONSTRAINT "native_refresh_tokens_pkey" PRIMARY KEY ("token_hash")
);

-- CreateIndex
CREATE INDEX "native_auth_grants_expires_at_idx" ON "native_auth_grants"("expires_at");

-- CreateIndex
CREATE INDEX "native_sessions_user_id_idx" ON "native_sessions"("user_id");

-- CreateIndex
CREATE INDEX "native_sessions_expires_at_idx" ON "native_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "native_refresh_tokens_session_id_idx" ON "native_refresh_tokens"("session_id");

-- AddForeignKey
ALTER TABLE "native_auth_grants" ADD CONSTRAINT "native_auth_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "native_sessions" ADD CONSTRAINT "native_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "native_refresh_tokens" ADD CONSTRAINT "native_refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "native_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
