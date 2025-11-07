import pino from "pino";

type EventName =
  | "match.created"
  | "match.expired"
  | "match.extended"
  | "convo.started"
  | "like.sent"
  | "incognito.toggled"
  | "call.started"
  | "call.ended"
  | "call.feedback"
  | "report.filed"
  | "idv.approved"
  | "idv.declined"
  | "idv.retry"
  | "proxy.session.created"
  | "proxy.session.closed"
  | "moderation.event.logged"
  | "risk.score.updated";

const logger = pino({ name: "verami-events" });

export function publishEvent(name: EventName, payload: Record<string, unknown>) {
  logger.info({ event: name, payload }, "domain-event");
}
