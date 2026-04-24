type RelationshipIntent = string | null;

export type SnapshotSummaryLike = {
  relationshipIntent: RelationshipIntent;
  ageRange: { min: number | null; max: number | null } | null;
  distanceKm: number | null;
  values: string[];
  interests: string[];
  dealbreakers: string[];
  politicsConsent: boolean;
  politics: {
    leaning: string;
    importance: string;
    openness: string;
  } | null;
};

export type RelationshipBehaviorSignals = {
  activeDays30: number;
  chatsOpened30: number;
  messagesSent30: number;
  successfulDates90: number;
  noShowOrFailedDates90: number;
  reportsAgainst90: number;
};

export type RelationshipProfileInput = {
  profileReadinessPercent: number;
  intakeStatus: "not_started" | "in_progress" | "submitted";
  membershipTier: "FREE_CORE" | "FOUNDING" | "MEMBER";
  snapshotSummary: SnapshotSummaryLike;
  verification: {
    phoneVerified: boolean;
    selfieStatus: string;
    faceCheckStatus?: string | null;
  };
  chemistry: {
    status: string;
    hasInsights: boolean;
    tagCount: number;
  };
  rcfa: {
    status: string;
    interpretability: "INTERPRETABLE" | "CAUTION" | "NOT_INTERPRETABLE" | null;
    dataQualityScore: number | null;
    highlights: string[];
  };
  behavior: RelationshipBehaviorSignals;
};

export type RelationshipProfileSummary = {
  band: "FOUNDATION" | "GROWING" | "HIGH_SIGNAL";
  overallScore: number;
  trustScore: number;
  outcomeScore: number;
  explicitSignals: {
    relationshipIntent: RelationshipIntent;
    valuesCount: number;
    interestsCount: number;
    dealbreakerCount: number;
    politicsConsent: boolean;
  };
  verification: {
    phoneVerified: boolean;
    selfieApproved: boolean;
    faceCheckPassed: boolean;
  };
  chemistry: {
    status: string;
    hasInsights: boolean;
    tagCount: number;
  };
  rcfa: {
    status: string;
    interpretability: "INTERPRETABLE" | "CAUTION" | "NOT_INTERPRETABLE" | null;
    dataQualityScore: number | null;
    highlights: string[];
  };
  behavior: RelationshipBehaviorSignals & {
    outcomeScore: number;
  };
  summaryBullets: string[];
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number): number {
  return Math.round(value);
}

function normalizeSelfieApproved(status: string): boolean {
  return status.trim().toLowerCase() === "approved";
}

function normalizeFaceCheckPassed(status: string | null | undefined): boolean {
  return (status ?? "").trim().toLowerCase() === "passed";
}

function normalizeRcfaStatus(status: string | null | undefined): string {
  return (status ?? "").trim().toUpperCase();
}

function isRcfaComplete(status: string | null | undefined): boolean {
  const normalized = normalizeRcfaStatus(status);
  return normalized === "COMPLETE" || normalized === "COMPLETED";
}

export function computeRelationshipOutcomeScore(input: RelationshipBehaviorSignals): number {
  const activeScore = clamp((input.activeDays30 / 8) * 30, 0, 30);
  const chatsScore = clamp((input.chatsOpened30 / 4) * 15, 0, 15);
  const messagesScore = clamp((input.messagesSent30 / 10) * 20, 0, 20);
  const datesScore = clamp((input.successfulDates90 / 2) * 35, 0, 35);
  const noShowPenalty = clamp(input.noShowOrFailedDates90 * 10, 0, 20);
  const reportPenalty = clamp(input.reportsAgainst90 * 18, 0, 36);

  return round(clamp(activeScore + chatsScore + messagesScore + datesScore - noShowPenalty - reportPenalty, 0, 100));
}

function computeTrustScore(input: RelationshipProfileInput): number {
  let score = 0;
  if (input.verification.phoneVerified) score += 25;
  if (normalizeSelfieApproved(input.verification.selfieStatus)) score += 35;
  if (normalizeFaceCheckPassed(input.verification.faceCheckStatus)) score += 15;
  if (input.membershipTier !== "FREE_CORE") score += 10;
  if (input.chemistry.hasInsights) score += 5;
  if (input.rcfa.interpretability === "INTERPRETABLE") score += 10;
  else if (input.rcfa.interpretability === "CAUTION") score += 5;
  return clamp(score, 0, 100);
}

function computeOverallScore(input: RelationshipProfileInput, trustScore: number, outcomeScore: number): number {
  const explicitSignalCount =
    (input.snapshotSummary.relationshipIntent ? 1 : 0) +
    (input.snapshotSummary.values.length > 0 ? 1 : 0) +
    (input.snapshotSummary.interests.length > 0 ? 1 : 0);
  const explicitSignalBonus = explicitSignalCount * 3;
  const intakeBonus = input.intakeStatus === "submitted" ? 5 : input.intakeStatus === "in_progress" ? 2 : 0;

  const composite =
    input.profileReadinessPercent * 0.45 +
    trustScore * 0.3 +
    outcomeScore * 0.2 +
    explicitSignalBonus +
    intakeBonus;

  return round(clamp(composite, 0, 100));
}

function toBand(score: number): RelationshipProfileSummary["band"] {
  if (score >= 80) return "HIGH_SIGNAL";
  if (score >= 55) return "GROWING";
  return "FOUNDATION";
}

function buildSummaryBullets(
  input: RelationshipProfileInput,
  trustScore: number,
  outcomeScore: number,
  band: RelationshipProfileSummary["band"],
): string[] {
  const bullets: string[] = [];

  if (input.snapshotSummary.relationshipIntent) {
    bullets.push(`Intent is set to ${input.snapshotSummary.relationshipIntent.replace(/_/g, " ")}.`);
  } else {
    bullets.push("Add a clear dating intent to improve how matches are prioritized.");
  }

  if (trustScore >= 80) {
    bullets.push("Your trust stack is strong across verification, profile, and matching signals.");
  } else if (trustScore >= 55) {
    bullets.push("Verification is in progress and already improving your match quality.");
  } else {
    bullets.push("Verification and profile completion are the fastest ways to increase match quality.");
  }

  if (input.rcfa.interpretability === "INTERPRETABLE" && input.rcfa.highlights.length) {
    bullets.push(`RCFA is usable for matching and currently highlights ${input.rcfa.highlights[0]}.`);
  } else if (input.rcfa.interpretability === "CAUTION") {
    bullets.push("RCFA is available with caution, so match explanations stay more conservative.");
  } else if (!isRcfaComplete(input.rcfa.status)) {
    bullets.push("RCFA is still incomplete, so your profile relies more on explicit preferences and activity.");
  }

  if (input.chemistry.hasInsights) {
    bullets.push("Chemistry scan is active, adding attraction and presentation fit signals to ranking.");
  }

  if (outcomeScore >= 70) {
    bullets.push("Recent activity shows strong follow-through once a match opens.");
  } else if (outcomeScore <= 35) {
    bullets.push("More recent replies and date follow-through will sharpen your next match drop.");
  }

  if (band === "HIGH_SIGNAL") {
    bullets.push("Your profile is high-signal enough to support tighter reranking and clearer explanations.");
  }

  return bullets.slice(0, 4);
}

export function buildRelationshipProfileSummary(input: RelationshipProfileInput): RelationshipProfileSummary {
  const outcomeScore = computeRelationshipOutcomeScore(input.behavior);
  const trustScore = computeTrustScore(input);
  const overallScore = computeOverallScore(input, trustScore, outcomeScore);
  const band = toBand(overallScore);

  return {
    band,
    overallScore,
    trustScore,
    outcomeScore,
    explicitSignals: {
      relationshipIntent: input.snapshotSummary.relationshipIntent,
      valuesCount: input.snapshotSummary.values.length,
      interestsCount: input.snapshotSummary.interests.length,
      dealbreakerCount: input.snapshotSummary.dealbreakers.length,
      politicsConsent: input.snapshotSummary.politicsConsent,
    },
    verification: {
      phoneVerified: input.verification.phoneVerified,
      selfieApproved: normalizeSelfieApproved(input.verification.selfieStatus),
      faceCheckPassed: normalizeFaceCheckPassed(input.verification.faceCheckStatus),
    },
    chemistry: {
      status: input.chemistry.status,
      hasInsights: input.chemistry.hasInsights,
      tagCount: input.chemistry.tagCount,
    },
    rcfa: {
      status: input.rcfa.status,
      interpretability: input.rcfa.interpretability,
      dataQualityScore: input.rcfa.dataQualityScore,
      highlights: input.rcfa.highlights.slice(0, 2),
    },
    behavior: {
      ...input.behavior,
      outcomeScore,
    },
    summaryBullets: buildSummaryBullets(input, trustScore, outcomeScore, band),
  };
}

export function computeRelationshipProfileBoost(overallScore: number, maxBoost: number): number {
  const normalized = clamp((overallScore - 40) / 60, 0, 1);
  return Number((normalized * maxBoost).toFixed(3));
}

export function extractRcfaHighlights(profileSummary: unknown): string[] {
  if (!profileSummary || typeof profileSummary !== "object") {
    return [];
  }
  const rawConstructs = (profileSummary as { constructs?: unknown }).constructs;
  if (!Array.isArray(rawConstructs)) {
    return [];
  }

  const highlights = rawConstructs
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }
      const record = item as { name?: unknown; summary?: unknown };
      const name = typeof record.name === "string" ? record.name.trim() : "";
      const summary = typeof record.summary === "string" ? record.summary.trim() : "";
      if (!name || !summary) {
        return null;
      }
      return `${name.toLowerCase()}: ${summary}`;
    })
    .filter((value): value is string => Boolean(value));

  return highlights.slice(0, 2);
}
