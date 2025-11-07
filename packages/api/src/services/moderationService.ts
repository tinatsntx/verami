import { ModerationEventType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { featureFlags } from "../featureFlags/sdk";
import { env } from "../config/env";
import { adjustRiskScore, getRiskSummary } from "./riskService";
import { moderationBlockCounter, nudgeAcceptCounter, reportPerThousandCounter } from "../analytics/metrics";
import { publishEvent } from "../events/eventBus";
import { recordSafetyKpi } from "../analytics/dashboards";

const TOXIC_WORDS = ["idiot", "stupid", "hate you", "moron", "trash", "loser", "kill you"];
const SEXUAL_WORDS = ["sext", "nude", "onlyfans", "hookup", "explicit"];
const THREAT_WORDS = ["kill", "hurt you", "dox", "fight you", "stalk"];
const CELEBRITY_NAMES = ["beyonce", "taylor swift", "zendaya", "rihanna", "drake"];

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_REGEX = /\b(?:\+?\d{1,2}\s?)?(?:\(?\d{3}\)?[\s.-]?){2}\d{4}\b/g;

export type ModerationAction = "allow" | "nudge" | "throttle" | "restrict";

export interface ModerationEventInput {
  userId: string;
  type: ModerationEventType;
  text?: string;
  imageLabels?: string[];
  contentRef?: string;
  reporterId?: string;
  acknowledged?: boolean;
  manualScore?: number;
}

export interface ModerationDecision {
  action: ModerationAction;
  score: number;
  riskScore: number;
  riskStatus: "ok" | "warn" | "restricted";
  nudges: string[];
  flags: string[];
}

function scoreForMatches(text: string, needles: string[]): number {
  const haystack = text.toLowerCase();
  const hits = needles.filter((needle) => haystack.includes(needle));
  if (!hits.length) return 0;
  return clamp01(hits.length / needles.length);
}

function detectPii(text: string): string[] {
  const matches: string[] = [];
  if (text.match(EMAIL_REGEX)) {
    matches.push("email");
  }
  if (text.match(PHONE_REGEX)) {
    matches.push("phone");
  }
  return matches;
}

export const detectPiiMatches = (text: string) => detectPii(text);
export const analyzeTextSample = (text: string) => analyzeText(text);

function analyzeText(text?: string) {
  if (!text) {
    return {
      toxicity: 0,
      sexual: 0,
      threat: 0,
      pii: [] as string[]
    };
  }

  return {
    toxicity: scoreForMatches(text, TOXIC_WORDS),
    sexual: scoreForMatches(text, SEXUAL_WORDS),
    threat: scoreForMatches(text, THREAT_WORDS),
    pii: detectPii(text)
  };
}

function analyzeImage(labels: string[] = []) {
  const normalized = labels.map((label) => label.toLowerCase());
  const nudity = normalized.some((label) => ["lingerie", "underwear", "bikini", "nude"].includes(label)) ? 0.8 : 0;
  const minor = normalized.some((label) => ["child", "kid", "toddler", "baby"].includes(label)) ? 0.9 : 0;
  const celebrity = normalized.some((label) => CELEBRITY_NAMES.includes(label)) ? 0.6 : 0;

  return { nudity, minor, celebrity };
}

function determineAction(score: number, nudges: string[]): ModerationAction {
  if (score >= env.MODERATION_TOXICITY_THRESHOLD) {
    return "restrict";
  }
  if (score >= env.MODERATION_NUDGE_THRESHOLD || nudges.length) {
    return score >= env.MODERATION_TOXICITY_THRESHOLD * 0.85 ? "throttle" : "nudge";
  }
  return "allow";
}

export async function processModerationEvent(input: ModerationEventInput): Promise<ModerationDecision> {
  if (!(await featureFlags.isEnabled("ai_guardrails_v1"))) {
    const summary = await getRiskSummary(input.userId);
    return {
      action: "allow",
      score: 0,
      riskScore: summary.score,
      riskStatus: summary.status,
      nudges: [],
      flags: []
    };
  }

  const textAnalysis = analyzeText(input.text);
  const imageAnalysis = input.type === "image" ? analyzeImage(input.imageLabels) : { nudity: 0, minor: 0, celebrity: 0 };

  const piiNudges = textAnalysis.pii.length ? ["Avoid sharing personal emails or codes in chat."] : [];
  const nudges: string[] = [...piiNudges];

  if (textAnalysis.toxicity > 0.4) {
    nudges.push("Consider softening your tone—kindness lands better.");
  }
  if (textAnalysis.sexual > 0.4) {
    nudges.push("Keep messages PG until both of you opt-in.");
  }
  if (textAnalysis.threat > 0.2) {
    nudges.push("Threats violate community rules and pause your chats.");
  }
  if (imageAnalysis.nudity >= 0.5) {
    nudges.push("Profile photos must be safe-for-work. Try a portrait or candid moment.");
  }
  if (imageAnalysis.minor >= 0.5) {
    nudges.push("We block photos of kids to protect their privacy.");
  }
  if (imageAnalysis.celebrity >= 0.5) {
    nudges.push("We only allow your own photos—celebrity shots are confusing.");
  }

  let baseScore = Math.max(
    textAnalysis.toxicity,
    textAnalysis.sexual,
    textAnalysis.threat,
    imageAnalysis.nudity,
    imageAnalysis.minor,
    imageAnalysis.celebrity,
    input.manualScore ?? 0
  );

  if (input.type === "report") {
    reportPerThousandCounter.add(1);
    baseScore = Math.max(baseScore, 0.45);
  }

  if (input.type === "block") {
    baseScore = Math.max(baseScore, 0.35);
    recordSafetyKpi("blocks");
  }

  const action = determineAction(baseScore, nudges);

  const event = await prisma.moderationEvent.create({
    data: {
      userId: input.userId,
      type: input.type,
      contentRef: input.contentRef,
      score: baseScore,
      action,
      metadata: {
        reporterId: input.reporterId,
        textAnalysis,
        imageAnalysis,
        nudges
      }
    }
  });

  const risk = await adjustRiskScore(input.userId, baseScore, {
    decay: action === "allow",
    relax: action === "allow" && baseScore < 0.1
  });

  let effectiveAction = action;
  if (risk.status === "restricted") {
    effectiveAction = "restrict";
  } else if (risk.status === "warn" && action === "allow") {
    effectiveAction = "throttle";
  }

  if (effectiveAction === "restrict") {
    moderationBlockCounter.add(1, { reason: "content" });
  }
  if (effectiveAction !== "allow") {
    recordSafetyKpi("moderationActions");
  }

  if (effectiveAction === "nudge" && input.acknowledged) {
    nudgeAcceptCounter.add(1);
  }

  publishEvent("moderation.event.logged", {
    eventId: event.id,
    userId: input.userId,
    action: effectiveAction,
    score: baseScore
  });

  return {
    action: effectiveAction,
    score: baseScore,
    riskScore: risk.score,
    riskStatus: risk.status,
    nudges,
    flags: [...textAnalysis.pii]
  };
}
