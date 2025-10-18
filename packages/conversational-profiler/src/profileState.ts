import {
  Answer,
  Candidate,
  Evidence,
  FeatureRevelation,
  FeatureWeight,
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
    implicitSignals: {}
  };

  const seeking = readArray(form.seeking || form.orientation || form.seekingPreferences);
  if (seeking.length) {
    state.hardConstraints.seeking = seeking;
    state.evidenceLog.push(toEvidence("hardConstraints.seeking", seeking, "form"));
  }

  const ageRange = readRange(form.ageRange ?? form.preferredAge);
  if (ageRange) {
    state.hardConstraints.ageRange = ageRange;
    state.evidenceLog.push(toEvidence("hardConstraints.ageRange", ageRange, "form"));
  }

  const maxDistance = readNumber(form.maxDistance ?? form.maxDistanceKm ?? form.distance);
  if (typeof maxDistance === "number") {
    state.hardConstraints.maxDistanceKm = maxDistance;
    state.evidenceLog.push(toEvidence("hardConstraints.maxDistanceKm", maxDistance, "form"));
  }

  if (isRecord(form.dealbreakers)) {
    state.hardConstraints.dealbreakers = { ...(state.hardConstraints.dealbreakers ?? {}), ...form.dealbreakers };
    state.evidenceLog.push(toEvidence("hardConstraints.dealbreakers", form.dealbreakers, "form"));
  }

  if (isRecord(form.lifestyle)) {
    Object.entries(form.lifestyle).forEach(([key, value]) => {
      if (value == null) return;
      upsertSoftPref(state.softPrefs, `lifestyle.${key}`, interpretWeight(value), 0.6);
      state.evidenceLog.push(toEvidence(`lifestyle.${key}`, value, "form"));
    });
  }

  if (isRecord(form.preferences)) {
    Object.entries(form.preferences).forEach(([key, value]) => {
      if (value == null) return;
      const weight = typeof value === "number" ? (value - 0.5) * 1.2 : 0.6;
      upsertSoftPref(state.softPrefs, `pref.${key}`, weight, 0.5);
      state.evidenceLog.push(toEvidence(`pref.${key}`, value, "form"));
    });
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
    implicitSignals: { ...state.implicitSignals }
  };

  const signals = buildSignals(answer.question, answer);

  for (const signal of signals) {
    const { reveal, direction, value, slot } = signal;
    if (reveal.kind === "hard" || slot.startsWith("hard.") || slot.startsWith("geo.") || slot.startsWith("dealbreakers")) {
      applyHardConstraint(next, slot, value ?? direction);
    } else if (slot === "latent_pairwise_preference") {
      next.implicitSignals[`${answer.question.id}:${value ?? direction}`] = (next.implicitSignals[`${answer.question.id}:${value ?? direction}`] ?? 0) + direction;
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
    implicitSignals: { ...state.implicitSignals }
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

function toEvidence(slot: string, value: unknown, source: Evidence["source"]): Evidence {
  return {
    slot,
    value,
    source,
    timestamp: Date.now()
  };
}
