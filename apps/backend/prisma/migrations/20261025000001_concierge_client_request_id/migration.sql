-- Native Vera retries are keyed by a unique client request id instead of a JSON metadata lookup.
ALTER TABLE "conversation_messages" ADD COLUMN IF NOT EXISTS "client_request_id" TEXT;
