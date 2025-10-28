import {
  Answer,
  Candidate,
  Evidence,
  FeatureRevelation,
  FeatureWeight,
  ProfilerRuntime,
  ProfileState,
  Question
} from "./types";

type FormRecord = Record<string, unknown>;

const VECTOR_DIM = 12;

export function initFromForm(form: FormRecord): ProfileState {
  const state: ProfileState = {
    hardConstraints: {},
    softPrefs: [],
    latentVector: new Array(VECTOR_DIM).fill(0),
    askedQuestions: [],
    evidenceLog: [],
    implicitSignals: {},
    runtime: {}
  };

  const preferences = asRecord(form.preferences);

  const seeking = uniqueStrings(
    readArray(form.seeking),
    readArray(form.seekingPreferences),
    readArray(form.orientation),
    readArray(form.preferredPartners)
  );
  if (seeking.length) {
    state.hardConstraints.seeking = seeking;
    state.evidenceLog.push(toEvidence("hardConstraints.seeking", seeking, "form"));
  }

  const orientation = uniqueStrings(readArray(form.orientation), readArray(form.preferredOrientation));
  if (orientation.length) {
    state.hardConstraints.orientation = orientation;
    state.evidenceLog.push(toEvidence("hardConstraints.orientation", orientation, "form"));
  }

  const ageRange =
    readRange(form.ageRange) ??
    readRange(form.age_range) ??
    readRange(form.preferredAge) ??
    (preferences ? readRange(preferences.ageRange) : undefined);
  if (ageRange) {
    state.hardConstraints.ageRange = ageRange;
    state.evidenceLog.push(toEvidence("hardConstraints.ageRange", ageRange, "form"));
  }

  const maxDistance =
    readNumber(form.maxDistance) ??
    readNumber(form.maxDistanceKm) ??
    readNumber(form.max_distance_km) ??
    readNumber(form.distance);
  if (typeof maxDistance === "number") {
    state.hardConstraints.maxDistanceKm = maxDistance;
    state.evidenceLog.push(toEvidence("hardConstraints.maxDistanceKm", maxDistance, "form"));
  }

  const normalizedDealbreakers = normalizeDealbreakers(form);
  if (Object.keys(normalizedDealbreakers).length) {
    state.hardConstraints.dealbreakers = {
      ...(state.hardConstraints.dealbreakers ?? {}),
      ...normalizedDealbreakers
    };
    Object.entries(normalizedDealbreakers).forEach(([key, value]) => {
      state.evidenceLog.push(toEvidence(`hardConstraints.dealbreakers.${key}`, value, "form"));
    });
  }

  const lifestyleSignals = extractLifestyleSignals(form);
  lifestyleSignals.forEach(({ feature, weight, confidence, sourceValue }) => {
    upsertSoftPref(state.softPrefs, feature, weight, confidence);
    state.evidenceLog.push(toEvidence(feature, sourceValue, "form"));
  });

  const intentValue = normalizeIntent(form.relationshipIntent ?? form.intent ?? form.intentLevel);
  if (intentValue) {
    const intentWeight =
      intentValue === "serious"
        ? 0.8
        : intentValue === "committed"
        ? 0.7
        : intentValue === "casual"
        ? -0.6
        : 0.3;
    upsertSoftPref(state.softPrefs, "intent.level", intentWeight, 0.85);
    state.evidenceLog.push(toEvidence("intent.level", intentValue, "form"));
    state.hardConstraints.intent = intentValue;
  }

  state.latentVector = recomputeLatentVector(state.softPrefs);
  return state;
}

export function applyAnswer(state: ProfileState, answer: Answer): ProfileState {
  const next: ProfileState = {
    hardConstraints: { ...state.hardConstraints, dealbreakers: cloneIfRecord(state.hardConstraints.dealbreakers) },
    softPrefs: state.softPrefs.map((pref) => ({ ...pref })),
    latentVector: [...state.latentVector],
    askedQuestions: state.askedQuestions.includes(answer.question.id)
      ? [...state.askedQuestions]
      : [...state.askedQuestions, answer.question.id],
    evidenceLog: [...state.evidenceLog],
    implicitSignals: { ...state.implicitSignals },
    runtime: cloneRuntime(state.runtime)
  };

  if (next.runtime?.adHocQuestions) {
    delete next.runtime.adHocQuestions[answer.question.id];
    if (Object.keys(next.runtime.adHocQuestions).length === 0) {
      delete next.runtime.adHocQuestions;
    }
  }

  const signals = buildSignals(answer.question, answer);

  for (const signal of signals) {
    const { reveal, direction, value, slot } = signal;
    if (reveal.kind === "hard" || slot.startsWith("hard.") || slot.startsWith("geo.") || slot.startsWith("dealbreakers")) {
      applyHardConstraint(next, slot, value ?? direction);
    } else if (slot === "latent_pairwise_preference") {
      const roundBoost = answer.question.id.includes("triad_round_2") ? 1.6 : 1;
      const impliedKey = `${answer.question.id}:${value ?? direction}`;
      next.implicitSignals[impliedKey] = (next.implicitSignals[impliedKey] ?? 0) + direction * roundBoost;
      if (typeof value === "string" && value.length) {
        const affinityKey = `triad_affinity:${value}`;
        next.implicitSignals[affinityKey] = (next.implicitSignals[affinityKey] ?? 0) + direction * 1.2 * roundBoost;
      }
    } else {
      const boost = reveal.confidenceBoost ?? Math.min(0.4, Math.abs(reveal.weight) * 0.6);
      upsertSoftPref(next.softPrefs, slot, reveal.weight * direction, boost);
    }
    next.evidenceLog.push(
      toEvidence(slot, value ?? direction, "chat")
    );
  }

  next.latentVector = recomputeLatentVector(next.softPrefs);
  return next;
}

export function applySlateSelection(state: ProfileState, candidate: Candidate): ProfileState {
  const next: ProfileState = {
    hardConstraints: { ...state.hardConstraints, dealbreakers: cloneIfRecord(state.hardConstraints.dealbreakers) },
    softPrefs: state.softPrefs.map((pref) => ({ ...pref })),
    latentVector: [...state.latentVector],
    askedQuestions: [...state.askedQuestions],
    evidenceLog: [...state.evidenceLog],
    implicitSignals: { ...state.implicitSignals },
    runtime: { ...(state.runtime ?? {}) }
  };

  next.implicitSignals[`slate_pick:${candidate.id}`] =
    (next.implicitSignals[`slate_pick:${candidate.id}`] ?? 0) + 1;

  if (Array.isArray(candidate.attractivenessWeights)) {
    for (const weight of candidate.attractivenessWeights) {
      const confidence = weight.confidence ?? 0.5;
      upsertSoftPref(next.softPrefs, weight.feature, weight.weight, confidence);
      next.evidenceLog.push(toEvidence(`slate_pick.${weight.feature}`, weight.weight, "implicit"));
    }
  }

  if (candidate.lifestyle) {
    Object.entries(candidate.lifestyle).forEach(([key, value]) => {
      upsertSoftPref(next.softPrefs, `lifestyle.${key}`, 0.6, 0.4);
      next.evidenceLog.push(toEvidence(`lifestyle.${key}`, value, "implicit"));
    });
  }

  next.latentVector = recomputeLatentVector(next.softPrefs);
  return next;
}

export function hasConfident(state: ProfileState, featureKey: string, threshold = 0.7): boolean {
  if (!featureKey) return false;
  if (featureKey.startsWith("hard.")) {
    const path = featureKey.slice(5);
    const value = resolveNested(state.hardConstraints, path);
    return valueExists(value);
  }
  if (featureKey.startsWith("geo.")) {
    if (featureKey === "geo.max_distance_km") {
      return typeof state.hardConstraints.maxDistanceKm === "number";
    }
    const path = featureKey.slice(4);
    const value = resolveNested(state.hardConstraints, path);
    return valueExists(value);
  }
  if (featureKey.startsWith("dealbreakers.")) {
    const path = featureKey.slice("dealbreakers.".length);
    const dealbreakers = state.hardConstraints.dealbreakers;
    if (!isRecord(dealbreakers)) return false;
    const flatMatch = (dealbreakers as Record<string, unknown>)[path];
    if (valueExists(flatMatch)) return true;
    const canonical = canonicalKey(path);
    return Object.entries(dealbreakers as Record<string, unknown>).some(([key, value]) => {
      return canonicalKey(key) === canonical && valueExists(value);
    });
  }
  const pref = state.softPrefs.find((item) => item.feature === featureKey);
  return pref ? pref.confidence >= threshold : false;
}

export function wasAsked(state: ProfileState, questionId: string): boolean {
  return state.askedQuestions.includes(questionId);
}

export function needsAnyOf(state: ProfileState, keys: string[], threshold = 0.7): boolean {
  return keys.some((key) => !hasConfident(state, key, threshold));
}

export function hasHighSignalPreference(state: ProfileState, weightThreshold = 0.35, confidenceThreshold = 0.6): boolean {
  return state.softPrefs.some((pref) => Math.abs(pref.weight) >= weightThreshold && pref.confidence >= confidenceThreshold);
}

function buildSignals(question: Question, answer: Answer) {
  const signals: Array<{
    reveal: FeatureRevelation;
    direction: number;
    value: unknown;
    slot: string;
  }> = [];

  if (question.kind === "single" || question.kind === "triad") {
    const choice = answer.choice ?? answer.selected?.[0];
    if (choice == null) return signals;
    for (const reveal of question.reveals) {
      const mappedValue = reveal.valueMap ? reveal.valueMap[choice] ?? reveal.valueMap["*"] : choice;
      signals.push({ reveal, direction: 1, value: mappedValue, slot: reveal.feature });
    }
    return signals;
  }

  if (question.kind === "bestworst") {
    const best = answer.best ?? answer.selected?.[0];
    const worst = answer.worst ?? answer.selected?.[1];
    question.reveals.forEach((reveal, index) => {
      const choice = question.choices[index];
      if (!choice) return;
      if (choice === best) {
        const mappedValue = reveal.valueMap ? reveal.valueMap[choice] ?? reveal.valueMap["best"] : best;
        signals.push({ reveal, direction: 1, value: mappedValue, slot: reveal.feature });
      } else if (choice === worst) {
        const mappedValue = reveal.valueMap ? reveal.valueMap[choice] ?? reveal.valueMap["worst"] : worst;
        signals.push({ reveal, direction: -1, value: mappedValue, slot: reveal.feature });
      }
    });
  }

  return signals;
}

type LifestyleSignal = {
  feature: string;
  weight: number;
  confidence: number;
  sourceValue: unknown;
};

function uniqueStrings(...lists: string[][]): string[] {
  const seen = new Set<string>();
  const results: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const value = typeof raw === "string" ? raw.trim() : "";
      if (!value.length) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(value);
    }
  }
  return results;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? (value as Record<string, unknown>) : null;
}

function normalizeDealbreakers(form: FormRecord): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const fromForm = asRecord(form.dealbreakers);
  if (fromForm) {
    flattenDealbreaker("", fromForm, result);
  }

  const lifestyle = asRecord(form.lifestyle);
  const dealbreakerLifestyle = asRecord(fromForm?.lifestyle);
  if (!valueExists(result["lifestyle.smoking"])) {
    const smoking =
      normalizeSmoking(dealbreakerLifestyle?.smoking) ??
      normalizeSmoking(fromForm?.["lifestyle.smoking"]) ??
      normalizeSmoking(lifestyle?.smoking ?? lifestyle?.smokePreference ?? form.smokingPreference);
    if (smoking) {
      result["lifestyle.smoking"] = smoking;
    }
  }

  const family = asRecord(form.family) ?? asRecord(fromForm?.family);
  const familyFromDealbreakers = asRecord(fromForm?.family);
  const wantsKids =
    normalizeKidsPreference(fromForm?.["family.wantsKids"]) ??
    normalizeKidsPreference(familyFromDealbreakers?.wantsKids ?? familyFromDealbreakers?.wants_kids) ??
    normalizeKidsPreference(family?.wantsKids ?? family?.wants_kids ?? form.wantsKids ?? form["wants_kids"]);
  if (wantsKids) {
    result["family.wantsKids"] = wantsKids;
  }

  const hasKids =
    normalizeHasKids(fromForm?.["family.hasKids"]) ??
    normalizeHasKids(familyFromDealbreakers?.hasKids ?? familyFromDealbreakers?.has_kids) ??
    normalizeHasKids(family?.hasKids ?? family?.has_kids ?? form.hasKids ?? form["has_kids"]);
  if (hasKids) {
    result["family.hasKids"] = hasKids;
  }

  const normalized: Record<string, unknown> = {};
  Object.entries(result).forEach(([key, value]) => {
    if (!valueExists(value)) return;
    const normalizedKey = key
      .split(".")
      .map((segment) => segment.replace(/[_\s]+([a-z])/g, (_, letter: string) => letter.toUpperCase()))
      .join(".");
    normalized[normalizedKey] = value;
  });
  return normalized;
}

function extractLifestyleSignals(form: FormRecord): LifestyleSignal[] {
  const signals = new Map<string, { weight: number; confidence: number; sourceValue: unknown }>();
  const register = (feature: string, weight: number, confidence: number, sourceValue: unknown) => {
    if (!feature) return;
    if (!Number.isFinite(weight)) return;
    const existing = signals.get(feature);
    if (!existing || confidence > existing.confidence) {
      signals.set(feature, { weight, confidence, sourceValue });
    }
  };

  const lifestyle = asRecord(form.lifestyle);
  if (lifestyle) {
    Object.entries(lifestyle).forEach(([key, value]) => {
      if (value == null) return;
      if (key === "smoking" || key === "drinking") return;
      if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
        register(`lifestyle.${key}`, interpretWeight(value), 0.65, value);
      }
    });
  }

  const preferences = asRecord(form.preferences);
  const lifestylePrefs = preferences ? asRecord(preferences.lifestyle) : null;
  if (lifestylePrefs) {
    Object.entries(lifestylePrefs).forEach(([key, value]) => {
      if (value == null) return;
      register(`lifestyle.${key}`, interpretWeight(value), 0.6, value);
    });
  }

  const keywordSources = [
    readArray(preferences?.values),
    readArray(preferences?.interests),
    readArray(preferences?.weekendStyle),
    readArray(form.interests),
    readArray(form.hobbies),
    readArray(form.weekendStyle),
    readArray(form.weekend_style)
  ];

  const keywordMap: Array<{ needles: string[]; feature: string; weight: number }> = [
    { needles: ["outdoor", "hiking", "trail", "adventure"], feature: "lifestyle.outdoorsy", weight: 0.7 },
    { needles: ["art", "museum", "gallery", "culture"], feature: "lifestyle.culture", weight: 0.65 },
    { needles: ["music", "nightlife", "club", "dj", "concert"], feature: "lifestyle.nightlife", weight: 0.7 },
    { needles: ["home", "cozy", "cooking", "homebody", "bake"], feature: "lifestyle.homebody", weight: 0.6 }
  ];

  keywordSources
    .flat()
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .forEach((entry) => {
      const lower = entry.toLowerCase();
      keywordMap.forEach(({ needles, feature, weight }) => {
        if (needles.some((needle) => lower.includes(needle))) {
          register(feature, weight, 0.7, entry);
        }
      });
    });

  return Array.from(signals.entries()).map(([feature, payload]) => ({
    feature,
    weight: payload.weight,
    confidence: payload.confidence,
    sourceValue: payload.sourceValue
  }));
}

function normalizeIntent(value: unknown): "serious" | "committed" | "casual" | "open" | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.length) return null;
  const lower = trimmed.toLowerCase();
  if (lower.includes("marriage") || lower.includes("long") || lower.includes("serious")) {
    return "serious";
  }
  if (lower.includes("committed") || lower.includes("exclusive") || lower.includes("partner")) {
    return "committed";
  }
  if (lower.includes("casual") || lower.includes("light") || lower.includes("friends")) {
    return "casual";
  }
  if (lower.includes("open") || lower.includes("explor") || lower.includes("figuring")) {
    return "open";
  }
  return "open";
}

function normalizeSmoking(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "boolean") {
    return value ? "no" : "any";
  }
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (!lower.length) return null;
    if (lower.includes("non") || lower.includes("never") || lower.includes("no")) return "no";
    if (lower.includes("social")) return "social";
    if (lower.includes("any") || lower.includes("open") || lower.includes("either")) return "any";
    if (lower.includes("yes")) return "yes";
    return lower;
  }
  return null;
}

function normalizeKidsPreference(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (!lower.length) return null;
    if (lower.includes("no") || lower.includes("never")) return "no";
    if (lower.includes("yes") || lower.includes("want")) return "yes";
    if (lower.includes("open") || lower.includes("maybe") || lower.includes("either")) return "open";
    return lower;
  }
  return null;
}

function normalizeHasKids(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return value > 0 ? "yes" : "no";
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (!lower.length) return null;
    if (lower.includes("no") || lower.includes("none")) return "no";
    if (lower.includes("yes") || lower.includes("have") || lower.includes("parent")) return "yes";
    return lower;
  }
  return null;
}

function flattenDealbreaker(prefix: string, value: unknown, target: Record<string, unknown>) {
  if (value == null) return;
  if (isRecord(value)) {
    Object.entries(value).forEach(([key, child]) => {
      const next = prefix ? `${prefix}.${key}` : key;
      flattenDealbreaker(next, child, target);
    });
    return;
  }
  if (Array.isArray(value)) {
    if (!value.length) return;
    target[prefix] = value;
    return;
  }
  target[prefix] = value;
}

function resolveNested(record: Record<string, unknown>, path: string): unknown {
  if (!path.length) return record;
  const segments = path.split(".");
  let current: unknown = record;
  for (const segment of segments) {
    if (!isRecord(current)) return undefined;
    const object = current as Record<string, unknown>;
    if (segment in object) {
      current = object[segment];
      continue;
    }
    const altKey = Object.keys(object).find((key) => canonicalKey(key) === canonicalKey(segment));
    if (!altKey) return undefined;
    current = object[altKey];
  }
  return current;
}

function canonicalKey(key: string): string {
  return key.replace(/[\s._-]+/g, "").toLowerCase();
}

function valueExists(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function applyHardConstraint(state: ProfileState, key: string, value: unknown) {
  if (key === "geo.max_distance_km") {
    const distance = typeof value === "number" ? value : readNumber(value);
    if (typeof distance === "number") {
      state.hardConstraints.maxDistanceKm = distance;
    }
    return;
  }

  if (key === "hard.age_range_min" || key === "hard.age_range_max") {
    const existing = state.hardConstraints.ageRange ?? [null, null];
    const numeric = readNumber(value);
    if (typeof numeric === "number") {
      const nextRange: [number, number] = [
        existing[0] ?? numeric,
        existing[1] ?? numeric
      ];
      if (key === "hard.age_range_min") {
        nextRange[0] = numeric;
      } else {
        nextRange[1] = numeric;
      }
      state.hardConstraints.ageRange = nextRange;
    }
    return;
  }

  if (key.startsWith("dealbreakers.")) {
    const [, path] = key.split(".", 2);
    if (!isRecord(state.hardConstraints.dealbreakers)) {
      state.hardConstraints.dealbreakers = {};
    }
    state.hardConstraints.dealbreakers![path] = value;
    return;
  }

  if (key === "hard.seeking") {
    state.hardConstraints.seeking = readArray(value);
    return;
  }

  state.hardConstraints[key] = value;
}

function recomputeLatentVector(prefs: FeatureWeight[]): number[] {
  if (!prefs.length) return new Array(VECTOR_DIM).fill(0);
  const vector = new Array(VECTOR_DIM).fill(0);
  for (const pref of prefs) {
    const basis = hashFeature(pref.feature);
    for (let i = 0; i < VECTOR_DIM; i += 1) {
      vector[i] += basis[i] * pref.weight * pref.confidence;
    }
  }
  const norm = Math.hypot(...vector);
  if (!norm) return vector;
  return vector.map((v) => v / norm);
}

function upsertSoftPref(list: FeatureWeight[], feature: string, delta: number, confidenceBoost: number) {
  const existing = list.find((item) => item.feature === feature);
  if (existing) {
    existing.weight = clamp(existing.weight + delta, -1.5, 1.5);
    existing.confidence = clamp(1 - (1 - existing.confidence) * (1 - confidenceBoost), 0, 1);
  } else {
    list.push({
      feature,
      weight: clamp(delta, -1.5, 1.5),
      confidence: clamp(confidenceBoost, 0, 1)
    });
  }
}

function hashFeature(feature: string): number[] {
  const vector: number[] = [];
  let hashed = hashString(feature);
  for (let i = 0; i < VECTOR_DIM; i += 1) {
    hashed = (hashed * 1664525 + 1013904223) % 2 ** 32;
    const value = Math.sin(hashed);
    vector.push(value);
  }
  return vector;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function readArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (typeof value === "string") {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function readRange(value: unknown): [number, number] | undefined {
  if (Array.isArray(value) && value.length >= 2) {
    const min = readNumber(value[0]);
    const max = readNumber(value[1]);
    if (typeof min === "number" && typeof max === "number") {
      return [min, max];
    }
  }
  if (isRecord(value) && typeof value.min === "number" && typeof value.max === "number") {
    return [value.min, value.max];
  }
  return undefined;
}

function readNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function interpretWeight(value: unknown): number {
  if (typeof value === "boolean") {
    return value ? 0.8 : -0.4;
  }
  if (typeof value === "number") {
    return clamp(value - 0.5, -1, 1);
  }
  if (typeof value === "string") {
    return value.toLowerCase().includes("yes") || value.toLowerCase().includes("often") ? 0.8 : 0.4;
  }
  return 0.2;
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function cloneIfRecord<T extends Record<string, unknown> | undefined>(value: T): T {
  if (value && typeof value === "object") {
    return { ...value } as T;
  }
  return value;
}

function cloneRuntime(runtime: ProfilerRuntime | undefined): ProfilerRuntime {
  if (!runtime) {
    return {};
  }
  const next: ProfilerRuntime = { ...runtime };
  if (runtime.triadPool) {
    next.triadPool = [...runtime.triadPool];
  }
  if (runtime.triadEligibility) {
    next.triadEligibility = { ...runtime.triadEligibility };
  }
  if (runtime.adHocQuestions) {
    next.adHocQuestions = { ...runtime.adHocQuestions };
  }
  return next;
}

function toEvidence(slot: string, value: unknown, source: Evidence["source"]): Evidence {
  return {
    slot,
    value,
    source,
    timestamp: Date.now()
  };
}
