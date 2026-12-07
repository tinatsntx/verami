-- AlterTable
ALTER TABLE "match_messages" ADD COLUMN     "client_request_id" UUID;

-- CreateTable
CREATE TABLE "mobile_devices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "messages" BOOLEAN NOT NULL DEFAULT true,
    "introductions" BOOLEAN NOT NULL DEFAULT true,
    "plans" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "mobile_events" (
    "id" BIGSERIAL NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "match_id" UUID,
    "dedupe_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mobile_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mobile_deliveries" (
    "id" UUID NOT NULL,
    "event_id" BIGINT NOT NULL,
    "device_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error_code" TEXT,
    "delivered_at" TIMESTAMP(3),

    CONSTRAINT "mobile_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_read_states" (
    "user_id" UUID NOT NULL,
    "match_id" UUID NOT NULL,
    "read_through_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "match_read_states_pkey" PRIMARY KEY ("user_id","match_id")
);

-- CreateIndex
CREATE INDEX "mobile_devices_user_id_idx" ON "mobile_devices"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "mobile_devices_token_environment_key" ON "mobile_devices"("token", "environment");

-- CreateIndex
CREATE INDEX "mobile_events_user_id_id_idx" ON "mobile_events"("user_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "mobile_events_user_id_dedupe_key_key" ON "mobile_events"("user_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "mobile_deliveries_status_next_attempt_at_idx" ON "mobile_deliveries"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "mobile_deliveries_event_id_device_id_key" ON "mobile_deliveries"("event_id", "device_id");

-- CreateIndex
CREATE INDEX "match_messages_history_idx" ON "match_messages"("match_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "match_messages_request_unique" ON "match_messages"("match_id", "sender_id", "client_request_id");

-- AddForeignKey
ALTER TABLE "mobile_devices" ADD CONSTRAINT "mobile_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_devices" ADD CONSTRAINT "mobile_devices_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "native_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_events" ADD CONSTRAINT "mobile_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_deliveries" ADD CONSTRAINT "mobile_deliveries_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "mobile_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_deliveries" ADD CONSTRAINT "mobile_deliveries_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "mobile_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_read_states" ADD CONSTRAINT "match_read_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_read_states" ADD CONSTRAINT "match_read_states_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

