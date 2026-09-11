import { randomUUID } from "crypto";

import type { Prisma } from "../prismaClient";
import { prisma } from "../db/prisma";
import {
  conciergeRequiresTapToSend,
  getConciergeCopyVariantsVersion,
  getConciergeMaxSuggestions,
  getConciergeMode,
  getFaceCheckThresholdsVersion,
  getLinkInterstitialAllowlistVersion,
  getRiskCooldownSecondsDefault,
  getRiskEngineMode,
  type ConciergeMode,
  type RiskEngineMode,
} from "../config/flags";
import { claimFaceCheckAttemptForProcessing, getFaceCheckMode, processFaceCheckAttempt } from "./faceCheck";
import { DOMAIN_EVENT_TYPES, recordDomainEvent } from "./domainEvents";

export type ConciergeSurface = "discovery" | "inbox" | "post_match";
export type AgentSuggestionType = "why_match" | "opener" | "nudge" | "date_plan";
export type AgentFeedbackOutcome = "accepted" | "edited" | "rejected" | "ignored" | "sent";
export type RiskAction = "message" | "photo" | "account_change" | "link" | "profile";
export type RiskDecisionValue = "allow" | "challenge" | "block";
export type InterstitialAction = "shown" | "bypassed";

type SuggestionContext = {
  surface: ConciergeSurface;
  matchId?: string;
  partnerName?: string;
  lastMessage?: string;
  profile?: {
    interests?: string[];
    values?: string[];
    chemistryTags?: string[];
  };
};

type SuggestionDraft = {
  type: AgentSuggestionType;
  text: string;
  rationales: string[];
};

type AgentFlagsSnapshot = {
  conciergeMode: ConciergeMode;
  conciergeMaxSuggestions: number;
  conciergeRequireTapToSend: boolean;
  conciergeCopyVariantsVersion: string;
  faceCheckMode: ReturnType<typeof getFaceCheckMode>;
  faceCheckThresholdsVersion: string;
  riskEngineMode: RiskEngineMode;
  riskCooldownSecondsDefault: number;
  linkInterstitialAllowlistVersion: string;
  idAgeStubEnabled: string | null;
};

const DEFAULT_LINK_ALLOWLIST = new Set([
  "verami.app",
  "www.verami.app",
  "intake.verami.app",
  "api.verami.app",
  "duet-concierge-web.onrender.com",
]);

const SHORTENER_DOMAINS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "cutt.ly",
  "rb.gy",
  "lnkd.in",
]);

const MONEY_OR_PAYMENT_PATTERN =
  /\b(cashapp|venmo|paypal|zelle|wire|crypto|bitcoin|gift\s*card|send\s+money|loan|investment)\b/i;
const OFF_PLATFORM_CONTACT_PATTERN =
  /\b(whatsapp|telegram|signal|snapchat|kik|google\s+chat|text\s+me|call\s+me|my\s+number)\b/i;
const ACCOUNT_CHANGE_PATTERN = /\b(password|email|phone|payment|billing|bank|delete|credential)\b/i;

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function sentenceList(values: string[]): string {
  if (values.length <= 1) {
    return values[0] ?? "clear intent";
  }
  if (values.length === 2) {
    return `${values[0]} and ${values[1]}`;
  }
  return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

function intersection(left: string[], right: string[]): string[] {
  const rightTokens = new Map(right.map((value) => [normalizeToken(value), value]));
  const output: string[] = [];
  for (const entry of left) {
    const token = normalizeToken(entry);
    const match = rightTokens.get(token);
    if (match && !output.some((value) => normalizeToken(value) === token)) {
      output.push(match);
    }
  }
  return output.slice(0, 3);
}

function dedupe(values: string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    const token = normalizeToken(trimmed);
    if (!trimmed || seen.has(token)) {
      continue;
    }
    seen.add(token);
    output.push(trimmed);
  }
  return output;
}

function readMapSummary(value: unknown): {
  interests: string[];
  values: string[];
  chemistryTags: string[];
  relationshipIntent: string | null;
} {
  const map = asRecord(value);
  return {
    interests: asStringArray(map.interests),
    values: asStringArray(map.values),
    chemistryTags: asStringArray(map.chemistry_tags),
    relationshipIntent: asString(map.relationship_intent),
  };
}

function buildRationales(input: {
  viewer: ReturnType<typeof readMapSummary>;
  partner: ReturnType<typeof readMapSummary>;
  fallback?: string[];
}): string[] {
  const sharedInterests = intersection(input.viewer.interests, input.partner.interests);
  const sharedValues = intersection(input.viewer.values, input.partner.values);
  const sharedChemistry = intersection(input.viewer.chemistryTags, input.partner.chemistryTags);
  const rationales = [
    sharedValues.length ? `Shared value signal: ${sentenceList(sharedValues)}.` : null,
    sharedInterests.length ? `Shared interest signal: ${sentenceList(sharedInterests)}.` : null,
    sharedChemistry.length ? `Optional chemistry overlap: ${sentenceList(sharedChemistry)}.` : null,
    input.viewer.relationshipIntent && input.partner.relationshipIntent
      ? "Relationship intent is available for a calmer first-message frame."
      : null,
    ...(input.fallback ?? []),
  ];
  return dedupe(rationales.filter((entry): entry is string => Boolean(entry))).slice(0, 4);
}

function buildFallbackRationales(context: SuggestionContext): string[] {
  const profile = context.profile ?? {};
  return dedupe([
    ...(profile.values ?? []).slice(0, 2).map((value) => `Value signal: ${value}.`),
    ...(profile.interests ?? []).slice(0, 2).map((value) => `Interest signal: ${value}.`),
    ...(profile.chemistryTags ?? []).slice(0, 1).map((value) => `Optional chemistry signal: ${value}.`),
  ]).slice(0, 3);
}

function buildSuggestionDrafts(input: {
  partnerName: string;
  rationales: string[];
  lastMessage?: string | null;
  requestedTypes?: AgentSuggestionType[];
}): SuggestionDraft[] {
  const basis = input.rationales.length
    ? input.rationales[0].replace(/\.$/, "").toLowerCase()
    : "your profiles have enough signal for a warm, low-pressure start";
  const partnerName = input.partnerName || "your match";
  const lastMessage = input.lastMessage?.trim();
  const available: SuggestionDraft[] = [
    {
      type: "why_match",
      text: `You and ${partnerName} have a few grounded reasons to start a conversation: ${input.rationales
        .slice(0, 2)
        .join(" ") || "shared intent and profile signals line up well enough for an easy first chat."}`,
      rationales: input.rationales,
    },
    {
      type: "opener",
      text: `I noticed ${basis}. What does that usually look like in a good week for you?`,
      rationales: input.rationales,
    },
    {
      type: "nudge",
      text: lastMessage
        ? `A gentle follow-up could build on the last message without adding pressure: "That sounds interesting. What part of that has been your favorite lately?"`
        : `A low-pressure nudge could invite ${partnerName} in without overcommitting: "I liked your profile and would enjoy hearing what has been lighting you up lately."`,
      rationales: input.rationales,
    },
    {
      type: "date_plan",
      text: `If the chat feels mutual, keep the first plan public and easy: coffee, a walk, or a low-key spot with a clear end time.`,
      rationales: input.rationales,
    },
  ];

  if (!input.requestedTypes?.length) {
    return available;
  }
  const requested = new Set(input.requestedTypes);
  return available.filter((draft) => requested.has(draft.type));
}

function modeAllowsSurface(mode: ConciergeMode, surface: ConciergeSurface): boolean {
  return mode === "all" || mode === surface;
}

function getEnvList(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

function linkAllowlist(): Set<string> {
  return new Set([...DEFAULT_LINK_ALLOWLIST, ...getEnvList("LINK_INTERSTITIAL_ALLOWLIST_DOMAINS")]);
}

function extractUrls(input: string): string[] {
  const matches = input.match(/https?:\/\/[^\s<>"')]+/gi) ?? [];
  return matches.map((value) => value.replace(/[.,!?;:]+$/, ""));
}

function domainForUrl(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

function remediationFor(reason: string): string {
  switch (reason) {
    case "external_short_link":
      return "Use a normal, recognizable link or keep the conversation in Verami.";
    case "untrusted_external_link":
      return "Open links only when you recognize the destination and the context feels right.";
    case "off_platform_contact_request":
      return "Stay in Verami until both people are comfortable moving elsewhere.";
    case "payment_or_money_request":
      return "Do not send money, payment links, gift cards, or crypto through dating messages.";
    case "sensitive_account_change":
      return "Confirm account or payment changes from trusted Verami settings only.";
    default:
      return "Pause and confirm this action is expected before continuing.";
  }
}

export function getAgentFlagSnapshot(): AgentFlagsSnapshot {
  return {
    conciergeMode: getConciergeMode(),
    conciergeMaxSuggestions: getConciergeMaxSuggestions(),
    conciergeRequireTapToSend: conciergeRequiresTapToSend(),
    conciergeCopyVariantsVersion: getConciergeCopyVariantsVersion(),
    faceCheckMode: getFaceCheckMode(),
    faceCheckThresholdsVersion: getFaceCheckThresholdsVersion(),
    riskEngineMode: getRiskEngineMode(),
    riskCooldownSecondsDefault: getRiskCooldownSecondsDefault(),
    linkInterstitialAllowlistVersion: getLinkInterstitialAllowlistVersion(),
    idAgeStubEnabled:
      typeof process.env.ID_AGE_STUB_ENABLED === "string" ? process.env.ID_AGE_STUB_ENABLED.trim() : null,
  };
}

export function getAgentClientFlags() {
  const snapshot = getAgentFlagSnapshot();
  return {
    concierge: {
      mode: snapshot.conciergeMode,
      enabled: snapshot.conciergeMode !== "off",
      maxSuggestions: snapshot.conciergeMaxSuggestions,
      requireTapToSend: snapshot.conciergeRequireTapToSend,
      copyVariantsVersion: snapshot.conciergeCopyVariantsVersion,
    },
    sentinel: {
      faceCheckMode: snapshot.faceCheckMode,
      faceCheckThresholdsVersion: snapshot.faceCheckThresholdsVersion,
      riskEngineMode: snapshot.riskEngineMode,
      riskCooldownSecondsDefault: snapshot.riskCooldownSecondsDefault,
      linkInterstitialAllowlistVersion: snapshot.linkInterstitialAllowlistVersion,
    },
  };
}

async function resolveMatchContext(memberId: string, context: SuggestionContext) {
  if (!context.matchId) {
    return null;
  }
  const match = await prisma.match.findFirst({
    where: {
      id: context.matchId,
      OR: [{ a: memberId }, { b: memberId }],
    },
    include: {
      userA: {
        select: {
          id: true,
          chemistryTags: true,
          valuesMap: { select: { map: true } },
          profile: { select: { displayName: true } },
        },
      },
      userB: {
        select: {
          id: true,
          chemistryTags: true,
          valuesMap: { select: { map: true } },
          profile: { select: { displayName: true } },
        },
      },
    },
  });
  if (!match) {
    return null;
  }
  const viewer = match.userA?.id === memberId ? match.userA : match.userB;
  const partner = match.userA?.id === memberId ? match.userB : match.userA;
  if (!viewer || !partner) {
    return null;
  }
  const viewerSummary = readMapSummary(viewer.valuesMap?.map ?? {});
  viewerSummary.chemistryTags = dedupe([...viewerSummary.chemistryTags, ...viewer.chemistryTags]);
  const partnerSummary = readMapSummary(partner.valuesMap?.map ?? {});
  partnerSummary.chemistryTags = dedupe([...partnerSummary.chemistryTags, ...partner.chemistryTags]);
  return {
    partnerName: partner.profile?.displayName ?? context.partnerName ?? "your match",
    viewer: viewerSummary,
    partner: partnerSummary,
  };
}

export async function createAgentSuggestions(input: {
  memberId: string;
  context: SuggestionContext;
  types?: AgentSuggestionType[];
  requestId?: string | null;
}) {
  const flagSnapshot = getAgentFlagSnapshot();
  if (!modeAllowsSurface(flagSnapshot.conciergeMode, input.context.surface)) {
    return {
      enabled: false,
      mode: flagSnapshot.conciergeMode,
      suggestions: [],
    };
  }

  const matchContext = await resolveMatchContext(input.memberId, input.context);
  const fallback = buildFallbackRationales(input.context);
  const rationales = matchContext
    ? buildRationales({
        viewer: matchContext.viewer,
        partner: matchContext.partner,
        fallback,
      })
    : fallback.length
      ? fallback
      : ["Profile details provide enough context for a calm, respectful opener."];
  const partnerName = matchContext?.partnerName ?? input.context.partnerName ?? "your match";
  const drafts = buildSuggestionDrafts({
    partnerName,
    rationales,
    lastMessage: input.context.lastMessage ?? null,
    requestedTypes: input.types,
  }).slice(0, flagSnapshot.conciergeMaxSuggestions);

  const created = await prisma.$transaction(async (tx) => {
    const rows = [];
    for (const draft of drafts) {
      const row = await tx.agentSuggestion.create({
        data: {
          memberId: input.memberId,
          type: draft.type,
          text: draft.text,
          rationales: draft.rationales,
          trackingId: `agent_${randomUUID()}`,
          requiresConfirm: flagSnapshot.conciergeRequireTapToSend,
          contextJson: input.context as Prisma.InputJsonValue,
          flagSnapshotJson: flagSnapshot as Prisma.InputJsonValue,
          copyVariantsVersion: flagSnapshot.conciergeCopyVariantsVersion,
        },
        select: {
          id: true,
          type: true,
          text: true,
          rationales: true,
          trackingId: true,
          requiresConfirm: true,
          createdAt: true,
        },
      });
      rows.push(row);
      await recordDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.agentConciergeSuggested,
        aggregateType: "agent_suggestion",
        aggregateId: row.id,
        payload: {
          memberId: input.memberId,
          suggestionId: row.id,
          trackingId: row.trackingId,
          suggestionType: row.type,
          requestId: input.requestId ?? null,
          actor: "system",
          timestamp: row.createdAt.toISOString(),
          flagSnapshot,
          reasons: row.rationales,
        },
      });
    }
    return rows;
  });

  return {
    enabled: true,
    mode: flagSnapshot.conciergeMode,
    suggestions: created,
  };
}

export async function recordAgentFeedback(input: {
  memberId: string;
  trackingId: string;
  outcome: AgentFeedbackOutcome;
  suggestionId?: string | null;
  reason?: string | null;
  requestId?: string | null;
}) {
  const suggestion = await prisma.agentSuggestion.findFirst({
    where: {
      memberId: input.memberId,
      OR: [{ trackingId: input.trackingId }, ...(input.suggestionId ? [{ id: input.suggestionId }] : [])],
    },
    select: { id: true, trackingId: true },
  });
  const trackingId = suggestion?.trackingId ?? input.trackingId;
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.agentFeedback.create({
      data: {
        suggestionId: suggestion?.id ?? null,
        trackingId,
        memberId: input.memberId,
        outcome: input.outcome,
        reason: input.reason?.trim() || null,
      },
      select: {
        id: true,
        suggestionId: true,
        trackingId: true,
        outcome: true,
        createdAt: true,
      },
    });
    await recordDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.agentConciergeFeedback,
      aggregateType: "agent_feedback",
      aggregateId: created.id,
      payload: {
        memberId: input.memberId,
        feedbackId: created.id,
        suggestionId: created.suggestionId,
        trackingId: created.trackingId,
        outcome: created.outcome,
        requestId: input.requestId ?? null,
        actor: `member:${input.memberId}`,
        timestamp: created.createdAt.toISOString(),
        flagSnapshot: getAgentFlagSnapshot(),
      },
    });
    return created;
  });

  return row;
}

export function assessRisk(input: {
  action: RiskAction;
  text?: string | null;
  urls?: string[];
}): { decision: RiskDecisionValue; reasons: string[]; remediations: string[] } {
  const text = input.text ?? "";
  const urls = dedupe([...(input.urls ?? []), ...extractUrls(text)]);
  const allowlist = linkAllowlist();
  const reasons: string[] = [];

  for (const url of urls) {
    const domain = domainForUrl(url);
    if (!domain) {
      reasons.push("untrusted_external_link");
      continue;
    }
    if (SHORTENER_DOMAINS.has(domain)) {
      reasons.push("external_short_link");
    } else if (!allowlist.has(domain)) {
      reasons.push("untrusted_external_link");
    }
  }

  if (OFF_PLATFORM_CONTACT_PATTERN.test(text)) {
    reasons.push("off_platform_contact_request");
  }
  if (MONEY_OR_PAYMENT_PATTERN.test(text)) {
    reasons.push("payment_or_money_request");
  }
  if (input.action === "account_change" && ACCOUNT_CHANGE_PATTERN.test(text)) {
    reasons.push("sensitive_account_change");
  }

  const uniqueReasons = dedupe(reasons);
  const highRisk = uniqueReasons.includes("payment_or_money_request") && urls.length > 0;
  const decision: RiskDecisionValue = highRisk
    ? "block"
    : uniqueReasons.length
      ? "challenge"
      : "allow";
  return {
    decision,
    reasons: uniqueReasons,
    remediations: uniqueReasons.map(remediationFor),
  };
}

export async function evaluateAgentRisk(input: {
  memberId: string;
  action: RiskAction;
  text?: string | null;
  urls?: string[];
  context?: Record<string, unknown>;
  requestId?: string | null;
}) {
  const flagSnapshot = getAgentFlagSnapshot();
  const mode = flagSnapshot.riskEngineMode;
  const assessment =
    mode === "off"
      ? { decision: "allow" as RiskDecisionValue, reasons: [], remediations: [] }
      : assessRisk({ action: input.action, text: input.text, urls: input.urls });
  const enforced = mode === "enforce" && assessment.decision !== "allow";
  const cooldownSeconds =
    assessment.decision === "allow" ? null : flagSnapshot.riskCooldownSecondsDefault;
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.riskDecision.create({
      data: {
        memberId: input.memberId,
        action: input.action,
        decision: assessment.decision,
        enforced,
        reasons: assessment.reasons,
        remediationsJson: assessment.remediations as Prisma.InputJsonValue,
        contextJson: {
          ...(input.context ?? {}),
          urlCount: dedupe([...(input.urls ?? []), ...extractUrls(input.text ?? "")]).length,
        } as Prisma.InputJsonValue,
        flagSnapshotJson: flagSnapshot as Prisma.InputJsonValue,
        thresholdVersion: flagSnapshot.linkInterstitialAllowlistVersion,
        cooldownSeconds,
      },
      select: {
        id: true,
        action: true,
        decision: true,
        enforced: true,
        reasons: true,
        remediationsJson: true,
        cooldownSeconds: true,
        createdAt: true,
      },
    });
    await recordDomainEvent(tx, {
      type:
        created.decision === "block"
          ? DOMAIN_EVENT_TYPES.agentSentinelRiskBlock
          : created.decision === "challenge"
            ? DOMAIN_EVENT_TYPES.agentSentinelRiskChallenge
            : DOMAIN_EVENT_TYPES.agentSentinelRiskAllow,
      aggregateType: "risk_decision",
      aggregateId: created.id,
      payload: {
        memberId: input.memberId,
        riskDecisionId: created.id,
        action: created.action,
        decision: created.decision,
        enforced: created.enforced,
        reasons: created.reasons,
        requestId: input.requestId ?? null,
        actor: "system",
        timestamp: created.createdAt.toISOString(),
        flagSnapshot,
      },
    });
    return created;
  });

  return {
    id: row.id,
    mode,
    action: row.action,
    decision: row.decision as RiskDecisionValue,
    enforced: row.enforced,
    reasons: row.reasons,
    remediations: Array.isArray(row.remediationsJson) ? (row.remediationsJson as string[]) : [],
    cooldownSeconds: row.cooldownSeconds,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function recordMessagingInterstitial(input: {
  memberId: string;
  riskDecisionId: string;
  action: InterstitialAction;
  requestId?: string | null;
}) {
  const eventType =
    input.action === "shown"
      ? DOMAIN_EVENT_TYPES.memberMessagingInterstitialShown
      : DOMAIN_EVENT_TYPES.memberMessagingInterstitialBypassed;
  await recordDomainEvent(prisma, {
    type: eventType,
    aggregateType: "risk_decision",
    aggregateId: input.riskDecisionId,
    payload: {
      memberId: input.memberId,
      riskDecisionId: input.riskDecisionId,
      requestId: input.requestId ?? null,
      actor: `member:${input.memberId}`,
      timestamp: new Date().toISOString(),
      flagSnapshot: getAgentFlagSnapshot(),
    },
  });
}

export async function submitSentinelFaceCheck(input: { memberId: string; attemptId: string }) {
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: input.attemptId },
    select: { id: true, userId: true, expiresAt: true },
  });
  if (!attempt || attempt.userId !== input.memberId) {
    throw new Error("facecheck_attempt_not_found");
  }
  if (attempt.expiresAt && attempt.expiresAt.getTime() < Date.now()) {
    throw new Error("facecheck_attempt_expired");
  }
  await claimFaceCheckAttemptForProcessing({ attemptId: input.attemptId, userId: input.memberId });
  const result = await processFaceCheckAttempt(input.attemptId);
  return {
    status: result.status === "passed" ? ("approved" as const) : ("rejected" as const),
    score: result.profileMatchScore,
    reasons: result.reasonCodes,
    reviewToken: null as string | null,
  };
}

export const agentTestExports = {
  buildSuggestionDrafts,
  assessRisk,
  modeAllowsSurface,
};

/** Typed member-approved drafts share the existing audit and privacy lifecycle. */
export async function recordConciergeActionCards(input: {
  memberId: string; mode: 'coach' | 'comms' | 'planner' | 'profile'; texts: string[]; matchId?: string;
}, tx: Prisma.TransactionClient = prisma) {
  const flags = getAgentFlagSnapshot();
  if (!modeAllowsSurface(flags.conciergeMode, input.matchId ? 'post_match' : 'inbox')) return [];
  const kind = input.mode === 'comms' ? 'message_draft' : input.mode === 'planner' ? 'plan_idea' : input.mode === 'profile' ? 'profile_draft' : 'reflection';
  const cards = [];
  for (const text of input.texts.slice(0, flags.conciergeMaxSuggestions)) {
    const card = await tx.agentSuggestion.create({ data: {
      memberId: input.memberId, type: kind, text: text.slice(0, 400), trackingId: `agent_${randomUUID()}`,
      requiresConfirm: true, rationales: [], contextJson: { surface: 'native_concierge', mode: input.mode, matchId: input.matchId ?? null },
      flagSnapshotJson: flags as Prisma.InputJsonValue, copyVariantsVersion: flags.conciergeCopyVariantsVersion,
    } });
    await recordDomainEvent(tx, { type: DOMAIN_EVENT_TYPES.agentConciergeSuggested, aggregateType: 'agent_suggestion', aggregateId: card.id,
      payload: { memberId: input.memberId, suggestionId: card.id, trackingId: card.trackingId, suggestionType: kind, actor: 'system', timestamp: card.createdAt.toISOString(), flagSnapshot: flags, reasons: [] } });
    cards.push({ id: card.id, kind, text: card.text, trackingId: card.trackingId, requiresConfirm: true });
  }
  return cards;
}
