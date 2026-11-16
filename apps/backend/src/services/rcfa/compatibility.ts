import type { RcfaCompatibilityResult, RcfaValidityReport } from "./types";

type ProfileRecord = {
  userId: string;
  constructScores: Record<string, { score: number; count: number; uncertainty: number }>;
  preferenceProfile: Record<string, string | null> | null;
  validity: RcfaValidityReport;
};

type PreferenceInput = string | string[];

// Bump whenever buildCompatibilityVector output changes so cached results from older logic miss.
// "cv2": foundational dimensions with no comparable stated preferences are UNKNOWN, not STRONG.
export const RCFA_COMPATIBILITY_ALGORITHM_VERSION = "cv2";

export function buildRcfaCompatibilityCacheVersion(
  results: Array<{ id: string; userId: string }>,
): string {
  const orderedResultIds = [...results]
    .sort((left, right) => left.userId.localeCompare(right.userId))
    .map((result) => result.id);
  return `rcfa_v1:${RCFA_COMPATIBILITY_ALGORITHM_VERSION}:${orderedResultIds.join(":")}`;
}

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
  return value
    .normalize("NFKD")
    .replace(/[’‘‛]/g, "'")
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function readPreferenceValue(
  preferences: Record<string, string | null>,
  input: PreferenceInput,
): string {
  const keys = Array.isArray(input) ? input : [input];
  for (const key of keys) {
    const value = preferences[key];
    if (typeof value === "string" && value.trim()) {
      return normalizePreference(value);
    }
  }
  return "";
}

function getKidsPreference(value: string): "want" | "dont_want" | "neutral" | null {
  if (!value || value.includes("prefer not to say")) return null;
  if (value.includes("don't want kids")) return "dont_want";
  if (value.includes("want kids") || value.includes("want more")) return "want";
  return "neutral";
}

function getRelationshipStructure(value: string): "monogamy" | "non_monogamy" | "exploring" | null {
  if (!value || value.includes("prefer not to say")) return null;
  if (value.includes("prefer monogamy")) return "monogamy";
  if (value.includes("consensual non-monogamy")) return "non_monogamy";
  return "exploring";
}

function getRelationshipGoal(value: string): "casual" | "committed" | "exploring" | "flexible" | null {
  if (!value || value.includes("prefer not to say")) return null;
  if (value.includes("depending on the connection") || value.startsWith("open to ")) return "flexible";
  if (value.includes("committed") || value.includes("long-term")) return "committed";
  if (value.includes("casual")) return "casual";
  return "exploring";
}

function comparePreferenceInput(
  preferencesA: Record<string, string | null>,
  preferencesB: Record<string, string | null>,
  input: PreferenceInput,
): "match" | "diff" | null {
  const valueA = readPreferenceValue(preferencesA, input);
  const valueB = readPreferenceValue(preferencesB, input);
  if (!valueA || !valueB) return null;
  return valueA === valueB ? "match" : "diff";
}

export function buildCompatibilityVector(
  profileA: ProfileRecord,
  profileB: ProfileRecord,
): RcfaCompatibilityResult {
  const eligible =
    profileA.validity.interpretability !== "NOT_INTERPRETABLE" &&
    profileB.validity.interpretability !== "NOT_INTERPRETABLE";

  if (!eligible) {
    return {
      vector: [],
      foundationalFit: { mismatches: [], notes: [] },
      rankValue: null,
      eligibleForRanking: false,
    };
  }

  const vector: RcfaCompatibilityResult["vector"] = [];
  const foundationalNotes: string[] = [];
  const mismatches: string[] = [];

  const prefA = profileA.preferenceProfile ?? {};
  const prefB = profileB.preferenceProfile ?? {};

  const kidsA = getKidsPreference(readPreferenceValue(prefA, ["kids_preference", "children_preference"]));
  const kidsB = getKidsPreference(readPreferenceValue(prefB, ["kids_preference", "children_preference"]));
  if ((kidsA === "want" && kidsB === "dont_want") || (kidsB === "want" && kidsA === "dont_want")) {
    mismatches.push("Kids preference mismatch");
  }

  const structureA = getRelationshipStructure(readPreferenceValue(prefA, "relationship_structure"));
  const structureB = getRelationshipStructure(readPreferenceValue(prefB, "relationship_structure"));
  if (
    (structureA === "monogamy" && structureB === "non_monogamy") ||
    (structureB === "monogamy" && structureA === "non_monogamy")
  ) {
    mismatches.push("Relationship structure mismatch");
  }

  const goalA = getRelationshipGoal(readPreferenceValue(prefA, "relationship_goal"));
  const goalB = getRelationshipGoal(readPreferenceValue(prefB, "relationship_goal"));
  if ((goalA === "casual" && goalB === "committed") || (goalB === "casual" && goalA === "committed")) {
    mismatches.push("Relationship goal mismatch");
  }

  const foundationalDimensions = [
    {
      id: "direction_pacing",
      label: "Direction & pacing",
      inputs: ["relationship_goal", ["exclusivity_timeline", "relationship_timeline"], "future_talk_timing"] as PreferenceInput[],
    },
    { id: "structure_exclusivity", label: "Structure & exclusivity", inputs: ["relationship_structure", "relationship_goal"] },
    { id: "family_plans", label: "Family plans", inputs: [["kids_preference", "children_preference"]] as PreferenceInput[] },
    {
      id: "lifestyle_rhythm",
      label: "Lifestyle & communication rhythm",
      inputs: [
        ["cohabitation_preference", "living_arrangement_preference"],
        ["social_rhythm_preference", "social_energy_preference"],
        "communication_frequency_preference",
        "long_distance_openness",
        "future_talk_timing",
      ] as PreferenceInput[],
    },
  ];

  foundationalDimensions.forEach((dimension) => {
    const statuses: string[] = [];
    dimension.inputs.forEach((input) => {
      const status = comparePreferenceInput(prefA, prefB, input);
      if (status) {
        statuses.push(status);
      }
    });
    const diffCount = statuses.filter((value) => value === "diff").length;
    const status: RcfaCompatibilityResult["vector"][number]["status"] =
      statuses.length === 0
        ? "UNKNOWN"
        : diffCount === 0
          ? "STRONG"
          : diffCount === 1
            ? "GOOD"
            : diffCount === 2
              ? "MIXED"
              : "WATCH";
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



