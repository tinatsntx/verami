type Trait = {
  value:
    | string
    | number
    | boolean
    | string[]
    | number[]
    | boolean[]
    | Record<string, unknown>
    | null;
  confidence: number;
};

type RuleResult = {
  traits: Record<string, Trait>;
  insights: string[];
};

type Evidence = {
  intake: Record<string, any>;
  calibration: Record<string, any>;
  freeText: string[];
  conciergeMessageIds: string[];
  sdsAnswers?: Record<string, number>;
  anchors?: Record<string, string[]>;
};

const CONFIDENCE = {
  high: 0.9,
  mid: 0.7,
  medium: 0.65,
  low: 0.5,
};

const MAX_INSIGHTS = 3;

export function inferFromEvidence(evidence: Evidence): RuleResult {
  const traits: Record<string, Trait> = {};
  const insights: string[] = [];

  applyIntentRules(evidence, traits, insights);
  applyLifestyleRules(evidence, traits, insights);
  applyDistanceRules(evidence, traits, insights);
  applyAvailabilityRules(evidence, traits, insights);
  applyCalibrationRules(evidence, traits, insights);
  applyIntakeCalibrationOverrides(evidence.intake ?? {}, traits);
  applyDefaultCalibrationTraits(traits);

  return {
    traits,
    insights: dedupeInsights(insights).slice(0, MAX_INSIGHTS),
  };
}

function applyIntentRules(evidence: Evidence, traits: Record<string, Trait>, insights: string[]) {
  const intentSource =
    readString(evidence.intake, ["relationshipIntent", "relationship_intent", "intent"]) ??
    readString(evidence.calibration, ["intent"]);

  if (!intentSource) return;

  const normalized = normalizeIntent(intentSource);
  traits.relationship_intent = {
    value: normalized,
    confidence: CONFIDENCE.high,
  };

  if (normalized === "long_term") {
    insights.push("Focused on long-term alignment.");
  } else if (normalized === "casual") {
    insights.push("Prefers low-pressure connections.");
  } else if (normalized === "friendship_first") {
    insights.push("Seeks companionship before commitment.");
  }

  const openness = readString(evidence.intake, ["openness", "relationshipOpenness"]);
  if (openness) {
    const normalizedOpenness = normalizeOpenness(openness);
    traits.relationship_openness = {
      value: normalizedOpenness,
      confidence: CONFIDENCE.medium,
    };
    if (normalizedOpenness === "open_to_relocation") {
      insights.push("Open to relocating for the right match.");
    }
  }
}

function applyLifestyleRules(evidence: Evidence, traits: Record<string, Trait>, insights: string[]) {
  const smoking =
    readString(evidence.intake, ["smoking", "lifestyle.smoking"]) ??
    readString(evidence.intake, ["habits.smoking"]);

  if (smoking) {
    const normalized = normalizeSmoking(smoking);
    traits.smoking_preference = {
      value: normalized,
      confidence: CONFIDENCE.mid,
    };
    traits.smoking = {
      value: normalized === "never" ? "no" : normalized === "social" ? "sometimes" : "any",
      confidence: CONFIDENCE.mid,
    };
    if (normalized === "never") {
      insights.push("Prefers non-smoking matches.");
    }
  }

  const drinking = readString(evidence.intake, ["drinking", "habits.drinking"]);
  if (drinking) {
    traits.drinking_preference = {
      value: normalizeDrinking(drinking),
      confidence: CONFIDENCE.low,
    };
  }
}

function applyDistanceRules(evidence: Evidence, traits: Record<string, Trait>, insights: string[]) {
  const distanceMiles =
    readNumber(evidence.intake, ["maxDistanceMiles", "preferredDistanceMiles"]) ??
    kmToMiles(readNumber(evidence.intake, ["maxDistanceKm", "distance_km"]));

  if (distanceMiles != null) {
    const rounded = Math.max(1, Math.round(distanceMiles));

    traits.distance_preference_miles = {
      value: rounded,
      confidence: CONFIDENCE.mid,
    };
    traits.distance_flex = {
      value: rounded,
      confidence: CONFIDENCE.mid,
    };
    insights.push(`Comfortable meeting within ~${rounded} miles.`);
  }
}

function applyAvailabilityRules(evidence: Evidence, traits: Record<string, Trait>, insights: string[]) {
  const availability =
    readString(evidence.intake, ["weekendAvailability", "availability"]) ??
    readString(evidence.calibration, ["availability"]);

  if (!availability) return;

  const normalized = normalizeAvailability(availability);
  traits.availability_pattern = {
    value: normalized,
    confidence: CONFIDENCE.low,
  };

  if (normalized === "weekend_mornings") {
    insights.push("Weekend mornings are preferred for first meets.");
  } else if (normalized === "weekday_evenings") {
    insights.push("Prefers coordinated weekday evenings.");
  }
}

function applyCalibrationRules(evidence: Evidence, traits: Record<string, Trait>, insights: string[]) {
  const distanceFlex = readString(evidence.calibration, ["distanceFlex", "distance_flex"]);
  if (distanceFlex) {
    const miles = extractFirstNumber(distanceFlex);
    if (miles != null) {
      traits.distance_flexibility_miles = {
        value: miles,
        confidence: CONFIDENCE.low + 0.1,
      };
      traits.distance_flex = {
        value: miles,
        confidence: CONFIDENCE.low + 0.1,
      };
    }
  }

  const relocation = readString(evidence.calibration, ["openness"]);
  if (relocation && relocation.toLowerCase().includes("relocat")) {
    traits.relocation_openness = {
      value: "future_relocation",
      confidence: CONFIDENCE.medium,
    };
    insights.push("Willing to relocate when the fit is right.");
  }
}

function readString(record: Record<string, any>, keys: string[]): string | null {
  for (const key of keys) {
    const value = readPath(record, key);
    if (typeof value === "string" && value.trim().length) {
      return value.trim();
    }
  }
  return null;
}

function readNumber(record: Record<string, any>, keys: string[]): number | null {
  for (const key of keys) {
    const value = readPath(record, key);
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string") {
      const numeric = Number(value.replace(/[^\d.]/g, ""));
      if (!Number.isNaN(numeric)) {
        return numeric;
      }
    }
  }
  return null;
}

function readPath(record: Record<string, any>, path: string): unknown {
  if (!record) return undefined;
  if (path.includes(".")) {
    const segments = path.split(".");
    let current: any = record;
    for (const segment of segments) {
      if (current == null) break;
      current = current[segment];
    }
    return current;
  }
  return record[path];
}

function normalizeIntent(intent: string): string {
  const value = intent.toLowerCase();
  if (value.includes("long")) return "long_term";
  if (value.includes("marriage")) return "long_term";
  if (value.includes("serious")) return "long_term";
  if (value.includes("casual") || value.includes("short")) return "casual";
  if (value.includes("friend")) return "friendship_first";
  if (value.includes("explor")) return "exploring";
  return value.replace(/\s+/g, "_");
}

function normalizeOpenness(value: string): string {
  const normalized = value.toLowerCase();
  if (normalized.includes("relocat")) return "open_to_relocation";
  if (normalized.includes("monogamy")) return "prefers_monogamy";
  if (normalized.includes("poly")) return "open_to_non_monogamy";
  return normalized.replace(/\s+/g, "_");
}

function normalizeSmoking(value: string): string {
  const normalized = value.toLowerCase();
  if (normalized.includes("never") || normalized.includes("non")) return "never";
  if (normalized.includes("social") || normalized.includes("rare")) return "social";
  if (normalized.includes("daily") || normalized.includes("regular")) return "habitual";
  return normalized.replace(/\s+/g, "_");
}

function normalizeDrinking(value: string): string {
  const normalized = value.toLowerCase();
  if (normalized.includes("sober") || normalized.includes("never")) return "never";
  if (normalized.includes("social") || normalized.includes("occasion")) return "social";
  if (normalized.includes("frequent") || normalized.includes("daily")) return "frequent";
  return normalized.replace(/\s+/g, "_");
}

function normalizeAvailability(value: string): string {
  const normalized = value.toLowerCase();
  if (normalized.includes("saturday") || normalized.includes("sunday")) {
    if (normalized.includes("morning")) {
      return "weekend_mornings";
    }
    if (normalized.includes("evening") || normalized.includes("night")) {
      return "weekend_evenings";
    }
    return "weekends";
  }
  if (normalized.includes("weekday") && normalized.includes("evening")) {
    return "weekday_evenings";
  }
  return normalized.replace(/\s+/g, "_");
}

function kmToMiles(value: number | null): number | null {
  if (value == null) return null;
  return value * 0.621371;
}

function extractFirstNumber(value: string): number | null {
  const match = value.match(/\d{1,3}/);
  if (!match) return null;
  const numeric = Number(match[0]);
  return Number.isFinite(numeric) ? numeric : null;
}

function dedupeInsights(insights: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const insight of insights) {
    const trimmed = insight.trim();
    if (!trimmed.length) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function applyIntakeCalibrationOverrides(intake: Record<string, any>, traits: Record<string, Trait>): void {
  const intakeDistanceRaw = intake.distance_flex ?? intake.distanceFlex;
  const intakeDistance =
    typeof intakeDistanceRaw === "number"
      ? intakeDistanceRaw
      : typeof intakeDistanceRaw === "string"
        ? extractFirstNumber(intakeDistanceRaw)
        : null;
  if (typeof intakeDistance === "number" && Number.isFinite(intakeDistance)) {
    traits.distance_flex = {
      value: Math.max(1, Math.round(intakeDistance)),
      confidence: 0.92,
    };
  }

  const intakeSmokingRaw =
    typeof intake.smoking === "string" ? intake.smoking : undefined;
  if (intakeSmokingRaw) {
    const normalized = normalizeSmoking(intakeSmokingRaw);
    traits.smoking_preference = {
      value: normalized,
      confidence: 0.92,
    };
    traits.smoking = {
      value: normalized === "never" ? "no" : normalized === "social" ? "sometimes" : "any",
      confidence: 0.92,
    };
  }

  const intakeIntentRaw =
    typeof intake.relationship_intent === "string"
      ? intake.relationship_intent
      : typeof intake.relationshipIntent === "string"
        ? intake.relationshipIntent
        : undefined;
  if (intakeIntentRaw) {
    const normalized = normalizeIntent(intakeIntentRaw);
    traits.relationship_intent = {
      value: normalized,
      confidence: 0.92,
    };
  }
}

function applyDefaultCalibrationTraits(traits: Record<string, Trait>): void {
  if (!traits.distance_flex) {
    traits.distance_flex = { value: 25, confidence: 0.25 };
  }
  if (!traits.smoking) {
    traits.smoking = { value: "any", confidence: 0.2 };
  }
  if (!traits.relationship_intent) {
    traits.relationship_intent = { value: "unsure", confidence: 0.2 };
  }
}
