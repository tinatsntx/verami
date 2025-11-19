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

export const callStartCounter = meter.createCounter("call.start.counter", {
  description: "Number of RTC calls initiated"
});

export const callDurationHistogram = meter.createHistogram("call.duration.seconds", {
  description: "Histogram of completed call durations in seconds"
});

export const callDropCounter = meter.createCounter("call.drop.rate", {
  description: "Count of calls that ended unexpectedly or were cancelled"
});

export const turnUsageCounter = meter.createCounter("turn.usage.rate", {
  description: "Number of sessions that required TURN relay"
});

export const incognitoToggleCounter = meter.createCounter("incognito.toggle.count", {
  description: "Number of times users toggle incognito mode"
});

export const incognitoRevealCounter = meter.createCounter("incognito.reveal.count", {
  description: "Incognito profiles revealed due to likes or curation"
});

export const idvApproveCounter = meter.createCounter("idv.approve.rate", {
  description: "Approved AI-only verifications"
});

export const idvDeclineCounter = meter.createCounter("idv.decline.rate", {
  description: "Declined AI-only verifications"
});

export const idvRetryCounter = meter.createCounter("idv.retry.rate", {
  description: "Verification retries issued"
});

export const idvFalseAcceptCounter = meter.createCounter("idv.false_accept_suspect.counter", {
  description: "Suspect false accepts flagged by heuristics"
});

export const proxySessionCounter = meter.createCounter("proxy.session.created", {
  description: "Number of masked PSTN sessions created"
});

export const proxySessionDuration = meter.createHistogram("proxy.session.duration.seconds", {
  description: "Duration of proxy sessions in seconds"
});

export const proxySmsCounter = meter.createCounter("proxy.sms.count", {
  description: "SMS relays via proxy numbers"
});

export const proxyVoiceCounter = meter.createCounter("proxy.voice.count", {
  description: "Voice relays via proxy numbers"
});

export const moderationBlockCounter = meter.createCounter("moderation.block.rate", {
  description: "Count of users auto-throttled or blocked by guardrails"
});

export const reportPerThousandCounter = meter.createCounter("report.per_1k", {
  description: "Reports filed per thousand users"
});

export const nudgeAcceptCounter = meter.createCounter("nudge.accept.rate", {
  description: "Number of guardrail nudges acknowledged by users"
});

export const riskScoreHistogram = meter.createHistogram("risk.score.avg", {
  description: "Distribution of risk scores assigned to users"
});

export const smsSentCounter = meter.createCounter("sms.sent.count", {
  description: "Number of concierge SMS successfully handed to Twilio"
});

export const smsFailedCounter = meter.createCounter("sms.failed.count", {
  description: "Concierge SMS attempts that failed before reaching Twilio"
});

export const smsQueuedCounter = meter.createCounter("sms.queued.count", {
  description: "Concierge SMS enqueued for delivery (including immediate sends)"
});

export const smsOptInCounter = meter.createCounter("sms.opt_in.count", {
  description: "Count of concierge SMS opt-in events"
});

export const smsOptOutCounter = meter.createCounter("sms.opt_out.count", {
  description: "Count of concierge SMS opt-out events"
});

export const accountDeletionRequestsCounter = meter.createCounter("account_deletion.requests.count", {
  description: "Account deletion requests by state"
});

export const accountDeletionDurationHistogram = meter.createHistogram("account_deletion.duration.seconds", {
  description: "Time from request to completion in seconds"
});

export const accountDeletionBlockedCounter = meter.createCounter("account_deletion.blocked.count", {
  description: "Count of blocked account deletion attempts"
});

export const accountDeletionProviderFailureCounter = meter.createCounter("account_deletion.provider_failures.count", {
  description: "Failures when scrubbing data from third parties"
});
