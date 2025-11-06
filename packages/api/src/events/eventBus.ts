import pino from "pino";

type EventName =
  | "match.created"
  | "match.expired"
  | "match.extended"
  | "convo.started"
  | "like.sent"
  | "incognito.toggled";

const logger = pino({ name: "verami-events" });

export function publishEvent(name: EventName, payload: Record<string, unknown>) {
  logger.info({ event: name, payload }, "domain-event");
}
