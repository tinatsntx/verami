import { metrics } from "@opentelemetry/api";

const meter = metrics.getMeter("verami-api");

export const matchCreatedCounter = meter.createCounter("match.created.count", {
  description: "Number of matches created"
});

export const matchExpiredCounter = meter.createCounter("match.expired.count", {
  description: "Number of matches expired"
});

export const matchExtensionCounter = meter.createCounter("extend.usage.rate", {
  description: "Count of single-use extensions"
});

export const openingMoveStartCounter = meter.createCounter("opening_move.start.rate", {
  description: "Count of opening moves started via prompt"
});

export const firstMessageWithin24hCounter = meter.createCounter("match.first_message.within_24h.rate", {
  description: "Matches where the first message was sent within 24h"
});

export const incognitoToggleCounter = meter.createCounter("incognito.toggle.count", {
  description: "Number of times users toggle incognito mode"
});

export const incognitoRevealCounter = meter.createCounter("incognito.reveal.count", {
  description: "Incognito profiles revealed due to likes or curation"
});
