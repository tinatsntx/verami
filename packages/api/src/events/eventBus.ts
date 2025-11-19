import { createLogger } from "../lib/logger";

type EventName =
  | "match.created"
  | "match_created"
  | "match.expired"
  | "match_expired"
  | "match.extended"
  | "match_extended"
  | "convo.started"
  | "like.sent"
  | "incognito.toggled"
  | "call.started"
  | "call_started"
  | "call.ended"
  | "call_ended"
  | "call.feedback"
  | "call_feedback_submitted"
  | "report.filed"
  | "opening_move_saved"
  | "idv.approved"
  | "verification_approved"
  | "idv.declined"
  | "verification_declined"
  | "verification_attempted"
  | "idv.retry"
  | "proxy.session.created"
  | "proxy.session.closed"
  | "moderation.event.logged"
  | "risk.score.updated"
  | "experiment.exposure"
  | "account.deletion_requested";

const logger = createLogger("verami-events");

export function publishEvent(name: EventName, payload: Record<string, unknown>) {
  logger.info({ event: name, payload }, "domain-event");
}
