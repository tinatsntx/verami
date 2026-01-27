import type { RcfaCompatibilityResult, RcfaScoringKey, RcfaValidityReport } from "./types";

type ProfileRecord = {
  userId: string;
  constructScores: Record<string, { score: number; count: number; uncertainty: number }>;
  preferenceProfile: Record<string, string | null> | null;
  validity: RcfaValidityReport;
};

function scoreToStatus(diff: number): RcfaCompatibilityResult["vector"][number]["status"] {
  if (Number.isNaN(diff)) return "UNKNOWN";
  if (diff <= 0.4) return "STRONG";
  if (diff <= 0.8) return "GOOD";
  if (diff <= 1.2) return "MIXED";
  return "WATCH";
}

function makeExplanation(label: string, status: RcfaCompatibilityResult["vector"][number]["status"]): string {
  switch (status) {
    case "STRONG":
      return `${label} looks well aligned.`;
    case "GOOD":
      return `${label} seems compatible with a few small differences.`;
    case "MIXED":
      return `${label} shows some differences to talk through.`;
    case "WATCH":
      return `${label} could be a stretch unless you communicate about it early.`;
    default:
      return `${label} needs more info.`;
  }
}

function normalizePreference(value: string | null | undefined): string {
  if (!value) return "";
  return value.toLowerCase();
}

function isKidsWant(value: string): boolean {
  return value.includes("want kids") || value.includes("want more");
}

function isKidsDontWant(value: string): boolean {
  return value.includes("don't want kids");
}

function isMonogamy(value: string): boolean {
  return value.includes("monogamy");
}

function isNonMonogamy(value: string): boolean {
  return value.includes("non-monogamy");
}

function isCasual(value: string): boolean {
  return value.includes("casual");
}

function isCommitted(value: string): boolean {
  return value.includes("committed") || value.includes("long-term");
}

export function buildCompatibilityVector(
  scoringKey: RcfaScoringKey,
  profileA: ProfileRecord,
  profileB: ProfileRecord,
): RcfaCompatibilityResult {
  const eligible =
    profileA.validity.interpretability !== "NOT_INTERPRETABLE" &&
    profileB.validity.interpretability !== "NOT_INTERPRETABLE";

  const vector: RcfaCompatibilityResult["vector"] = [];
  const foundationalNotes: string[] = [];
  const mismatches: string[] = [];

  const prefA = profileA.preferenceProfile ?? {};
  const prefB = profileB.preferenceProfile ?? {};

  const kidsA = normalizePreference(prefA.children_preference as string);
  const kidsB = normalizePreference(prefB.children_preference as string);
  if ((isKidsWant(kidsA) && isKidsDontWant(kidsB)) || (isKidsWant(kidsB) && isKidsDontWant(kidsA))) {
    mismatches.push("Kids preference mismatch");
  }

  const structureA = normalizePreference(prefA.relationship_structure as string);
  const structureB = normalizePreference(prefB.relationship_structure as string);
  if ((isMonogamy(structureA) && isNonMonogamy(structureB)) || (isMonogamy(structureB) && isNonMonogamy(structureA))) {
    mismatches.push("Relationship structure mismatch");
  }

  const goalA = normalizePreference(prefA.relationship_goal as string);
  const goalB = normalizePreference(prefB.relationship_goal as string);
  if ((isCasual(goalA) && isCommitted(goalB)) || (isCasual(goalB) && isCommitted(goalA))) {
    mismatches.push("Relationship goal mismatch");
  }

  const foundationalDimensions = [
    { id: "direction_pacing", label: "Direction & pacing", inputs: ["relationship_goal", "relationship_timeline", "future_talk_timing"] },
    { id: "structure_exclusivity", label: "Structure & exclusivity", inputs: ["relationship_structure", "relationship_goal"] },
    { id: "family_plans", label: "Family plans", inputs: ["children_preference"] },
    { id: "lifestyle_rhythm", label: "Lifestyle & communication rhythm", inputs: ["living_arrangement_preference", "social_energy_preference", "communication_frequency_preference", "long_distance_openness", "future_talk_timing"] },
  ];

  foundationalDimensions.forEach((dimension) => {
    const statuses: string[] = [];
    dimension.inputs.forEach((key) => {
      const a = normalizePreference((prefA as Record<string, string | null>)[key]);
      const b = normalizePreference((prefB as Record<string, string | null>)[key]);
      if (!a || !b) return;
      if (a === b) statuses.push("match");
      else statuses.push("diff");
    });
    const diffCount = statuses.filter((value) => value === "diff").length;
    const status: RcfaCompatibilityResult["vector"][number]["status"] =
      diffCount === 0 ? "STRONG" : diffCount === 1 ? "GOOD" : diffCount === 2 ? "MIXED" : "WATCH";
    vector.push({
      id: dimension.id,
      label: dimension.label,
      type: "FOUNDATIONAL",
      status,
      explanation: makeExplanation(dimension.label, status),
    });
  });

  const processDimensions = [
    { id: "stress_regulation", label: "Stress regulation synergy", uses: ["ES", "ER"] },
    { id: "conflict_repair", label: "Conflict & repair fit", uses: ["CR", "AG", "CO"] },
    { id: "closeness_space", label: "Closeness-space fit", uses: ["AA", "AV", "ACP"] },
    { id: "empathy_responsiveness", label: "Empathy & responsiveness fit", uses: ["EM", "AG"] },
    { id: "trust_forgiveness", label: "Trust & forgiveness fit", uses: ["TF", "AG"] },
  ];

  processDimensions.forEach((dimension) => {
    const diffs: number[] = [];
    dimension.uses.forEach((construct) => {
      const scoreA = profileA.constructScores[construct]?.score;
      const scoreB = profileB.constructScores[construct]?.score;
      if (scoreA == null || scoreB == null) return;
      diffs.push(Math.abs(scoreA - scoreB));
    });
    const diff = diffs.length ? diffs.reduce((sum, v) => sum + v, 0) / diffs.length : Number.NaN;
    const status = scoreToStatus(diff);
    vector.push({
      id: dimension.id,
      label: dimension.label,
      type: "PROCESS",
      status,
      explanation: makeExplanation(dimension.label, status),
    });
  });

  if (mismatches.length) {
    foundationalNotes.push("Some explicit preferences do not align.");
  }

  const rankValue = eligible
    ? vector.reduce((sum, item) => {
        switch (item.status) {
          case "STRONG":
            return sum + 3;
          case "GOOD":
            return sum + 2;
          case "MIXED":
            return sum + 1;
          case "WATCH":
            return sum;
          default:
            return sum + 0.5;
        }
      }, 0)
    : null;

  return {
    vector,
    foundationalFit: { mismatches, notes: foundationalNotes },
    rankValue,
    eligibleForRanking: eligible,
  };
}


