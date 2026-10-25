CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "conversation_messages_client_request_unique" ON "conversation_messages"("thread_id", "role", "client_request_id");
