import { randomUUID } from "crypto";
import { Router } from "express";
import { z } from "zod";

import {
  applyAnswer,
  CONFIDENCE_TARGET,
  hasConfident,
  InMemoryTwoTowerIndex,
  initFromForm,
  MAX_QUESTIONS,
  questionBank,
  proposeNextTurn,
  type Candidate,
  type ProfileState,
  type Question
} from "@duet/conversational-profiler";
import { prisma } from "../db/prisma";
import { asyncHandler } from "../middleware/errors";
import { CANDIDATES as LEGACY_CANDIDATES } from "../data/candidates";
import { decodeConciergeTurnState, encodeConciergeTurnState } from "../services/conciergeTurnState";
import { sanitizeMemberSlate } from "../services/memberSlate";

const router = Router();

const NODE_ENV = process.env.NODE_ENV ?? "development";
const SHOULD_SEED_FALLBACK = NODE_ENV !== "production";
const KM_TO_MILES = 0.621371;
const QUESTION_MAP = new Map(questionBank.map((question) => [question.id, question]));
const index = new InMemoryTwoTowerIndex();
const candidateRegistry = new Map<string, Candidate>();

type SnapshotSeed = {
  valuesMap: Record<string, unknown>;
  identity?: Record<string, unknown> | null;
};

type MissingSignalDef = {
  id: string;
  label: string;
  questionId: string;
  check(state: ProfileState): boolean;
};

const MISSING_SIGNAL_DEFS: MissingSignalDef[] = [
  {
    id: "seeking",
    label: "Who you're hoping to meet",
    questionId: "dealbreaker_orientation",
    check: (state) => hasConfident(state, "hard.seeking")
  },
  {
    id: "age_range",
    label: "Age range",
    questionId: "dealbreaker_age_range",
    check: (state) => hasConfident(state, "hard.ageRange")
  },
  {
    id: "distance",
    label: "Distance range",
    questionId: "dealbreaker_distance",
    check: (state) => hasConfident(state, "geo.max_distance_km")
  },
  {
    id: "smoking",
    label: "Smoking preference",
    questionId: "dealbreaker_smoking",
    check: (state) => hasConfident(state, "dealbreakers.lifestyle.smoking")
  },
  {
    id: "kids",
    label: "Family plans",
    questionId: "dealbreaker_children",
    check: (state) => hasConfident(state, "dealbreakers.family.wantsKids")
  },
  {
    id: "intent",
    label: "Relationship intent",
    questionId: "intent_level",
    check: (state) => hasConfident(state, "intent.level")
  }
];

const TERMINAL_STOP_REASONS = new Set([
  "confidence_target_met",
  "confidence_target_met_low_slate",
  "low_information_gain",
  "question_limit_reached",
  "question_bank_exhausted",
  "stable_top_k",
  "no_candidates"
]);

const answerValueSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("single"),
    choice: z.string().min(1)
  }),
  z.object({
    kind: z.literal("bestworst"),
    most: z.string().min(1),
    least: z.string().min(1)
  }),
  z.object({
    kind: z.literal("triad"),
    choice: z.enum(["A", "B", "C"])
  })
]);

const eventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("start"),
    questionId: z.string().min(1).optional(),
    value: z.any().optional()
  }),
  z.object({
    type: z.literal("skip"),
    questionId: z.string().min(1),
    value: z.any().optional()
  }),
  z.object({
    type: z.literal("answer"),
    questionId: z.string().min(1),
    value: answerValueSchema
  })
]);

const turnSchema = z
  .object({
    stateToken: z.string().min(1).optional().nullable(),
    event: eventSchema,
    metadata: z
      .object({
        client: z.string().optional(),
        version: z.string().optional(),
        locale: z.string().optional()
      })
      .optional()
  })
  .strict();

function registerCandidate(candidate: Candidate) {
  candidateRegistry.set(candidate.id, candidate);
  index.addProfile(candidate);
}

function mapCandidate(candidate: (typeof LEGACY_CANDIDATES)[number], order: number): Candidate {
  const tagSummary = candidate.tags.slice(0, 2).join(" & ");
  const summary = `${candidate.name} - ${tagSummary}`;
  return {
    id: candidate.id,
    displayName: candidate.name,
    summary,
    age: candidate.age,
    distanceKm: candidate.distance_km,
    lifestyle: {
      smoking: candidate.lifestyle.smoking,
      drinking: candidate.lifestyle.drinking
    },
    attributes: {
      group: order % 2 === 0 ? "primary" : "secondary",
      lifestyle: {
        smoking: candidate.lifestyle.smoking,
        drinking: candidate.lifestyle.drinking
      },
      values: candidate.tags.reduce<Record<string, number>>((acc, tag) => {
        acc[`tag_${tag.replace(/\\s+/g, "_").toLowerCase()}`] = 1;
        return acc;
      }, {})
    },
    embedding: generateEmbedding(candidate.id),
    attractivenessWeights: [
      {
        feature: "lifestyle.outdoorsy",
        weight: candidate.tags.includes("hiking") ? 0.8 : 0.4,
        confidence: 0.6
      },
      {
        feature: "values.pet_flexible",
        weight: candidate.tags.includes("pets") ? 0.7 : 0.3,
        confidence: 0.5
      }
    ]
  };
}

function generateEmbedding(id: string): number[] {
  const vector: number[] = [];
  let hash = 0;
  for (let idx = 0; idx < id.length; idx += 1) {
    hash = (hash << 5) - hash + id.charCodeAt(idx);
    hash |= 0;
  }
  for (let i = 0; i < 12; i += 1) {
    hash = (hash * 1103515245 + 12345) % 2 ** 31;
    vector.push(((hash % 1000) - 500) / 500);
  }
  return vector;
}

function toSlatePayload(entry: {
  id: string;
  displayName?: string;
  summary?: string;
  age?: number;
  photoUrl?: string;
  score?: number;
  extras?: Record<string, unknown>;
}): Record<string, unknown> & { id: string } {
  const slateCard: Record<string, unknown> & { id: string } = { id: entry.id };
  if (entry.displayName) slateCard.displayName = entry.displayName;
  if (entry.summary) slateCard.summary = entry.summary;
  if (entry.age != null) slateCard.age = entry.age;
  if (entry.photoUrl) slateCard.photoUrl = entry.photoUrl;
  if (entry.score != null) slateCard.score = entry.score;
  if (entry.extras && Object.keys(entry.extras).length) slateCard.extras = entry.extras;
  return slateCard;
}

function ensureSlateSize(
  slate: Array<Record<string, unknown> & { id: string }> | undefined,
  state: ProfileState
): Array<Record<string, unknown> & { id: string }> | undefined {
  if (!slate) return slate;
  if (slate.length >= 3) return slate;
  if (!Array.isArray(state.latentVector) || state.latentVector.length === 0) {
    return slate;
  }

  const seen = new Set(slate.map((entry) => entry.id));
  const fallbackCandidates = index.query(state.latentVector, 12);

  for (const candidate of fallbackCandidates) {
    if (seen.has(candidate.id)) continue;
    candidateRegistry.set(candidate.id, candidate);

    const extras: Record<string, unknown> = {};
    if (typeof candidate.distanceKm === "number") {
      extras.distanceKm = candidate.distanceKm;
      const miles = Math.round(candidate.distanceKm * KM_TO_MILES);
      if (Number.isFinite(miles) && miles > 0) {
        extras.distanceMiles = miles;
      }
    }
    const candidateSmoking = candidate.lifestyle?.["smoking"];
    if (typeof candidateSmoking === "string") {
      extras.smoking = candidateSmoking;
    }

    slate.push(
      toSlatePayload({
        id: candidate.id,
        displayName: candidate.displayName,
        summary: candidate.summary,
        age: candidate.age,
        photoUrl: candidate.photoUrl,
        extras: Object.keys(extras).length ? extras : undefined
      })
    );
    seen.add(candidate.id);
    if (slate.length >= 3) break;
  }

  return slate;
}

function serializeQuestion(question: Question, state: ProfileState) {
  const base = {
    id: question.id,
    kind: question.kind,
    text: question.text,
    choices: question.choices,
    dealbreaker: Boolean(question.dealbreaker),
    optional: Boolean(question.optional),
    estimatedSeconds: question.estimatedSeconds
  };

  if (question.kind === "triad") {
    if (question.cards && question.cards.length) {
      return { ...base, cards: sanitizeMemberSlate(question.cards) };
    }
    const preview = index.query(state.latentVector, 3).map((candidate) => ({
      id: candidate.id,
      displayName: candidate.displayName,
      summary: candidate.summary,
      age: candidate.age,
      photoUrl: candidate.photoUrl,
      distanceKm: candidate.distanceKm
    }));
    return { ...base, cards: sanitizeMemberSlate(preview) };
  }

  return base;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const trimmed = value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0);
  return Array.from(new Set(trimmed));
}

function readNumber(value: unknown): number | undefined {
  const numberValue = typeof value === "number" ? value : Number(value);
  if (Number.isFinite(numberValue)) {
    return numberValue;
  }
  return undefined;
}

function readNestedNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return readNumber(value);
}

function readNestedString(record: Record<string, unknown>, path: string): string | undefined {
  const direct = record[path];
  if (typeof direct === "string") return direct;
  const segments = path.split(".");
  let current: unknown = record;
  for (const segment of segments) {
    if (!isRecord(current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === "string" ? current : undefined;
}

function readNestedStringFrom(record: Record<string, unknown>, paths: string[]): string | undefined {
  for (const path of paths) {
    const value = readNestedString(record, path);
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return undefined;
}

function resolveIntentLabel(intent: string | null): "long_term" | "casual" | "exploring" | null {
  if (!intent) return null;
  const lower = intent.toLowerCase();
  if (lower.includes("serious") || lower.includes("committed") || lower.includes("long")) {
    return "long_term";
  }
  if (lower.includes("casual")) {
    return "casual";
  }
  if (lower.includes("open") || lower.includes("explor") || lower.includes("unsure")) {
    return "exploring";
  }
  return null;
}

function extractSnapshotSeed(snapshot?: Record<string, unknown> | null): SnapshotSeed {
  if (!snapshot || !isRecord(snapshot)) {
    return { valuesMap: {}, identity: null };
  }
  const valuesMap = isRecord(snapshot.valuesMap) ? (snapshot.valuesMap as Record<string, unknown>) : {};
  const identity = isRecord(snapshot.identity) ? (snapshot.identity as Record<string, unknown>) : null;
  return { valuesMap, identity };
}

function buildSeedFromSources(
  seed: SnapshotSeed,
  preferences?: { ageMin?: number | null; ageMax?: number | null; maxDistanceKm?: number | null; dealbreakers?: unknown } | null
): Record<string, unknown> {
  const valuesMap = seed.valuesMap ?? {};
  const identity = seed.identity ?? null;
  const seeking = readStringArray(identity?.genderIdentities ?? valuesMap.gender_identities);
  const orientation = readStringArray(identity?.sexualOrientations ?? valuesMap.orientation);
  const relationshipIntent =
    typeof valuesMap.intent === "string"
      ? valuesMap.intent
      : typeof valuesMap.relationship_intent === "string"
      ? valuesMap.relationship_intent
      : typeof valuesMap.relationshipIntent === "string"
      ? valuesMap.relationshipIntent
      : undefined;

  const ageMin = preferences?.ageMin ?? readNestedNumber(valuesMap, "age_min");
  const ageMax = preferences?.ageMax ?? readNestedNumber(valuesMap, "age_max");
  const ageRange =
    typeof ageMin === "number" && typeof ageMax === "number"
      ? [ageMin, ageMax]
      : isRecord(valuesMap.age_range)
      ? [
          readNumber((valuesMap.age_range as Record<string, unknown>).min),
          readNumber((valuesMap.age_range as Record<string, unknown>).max)
        ].filter((value): value is number => typeof value === "number")
      : [];

  const maxDistanceKm =
    typeof preferences?.maxDistanceKm === "number"
      ? preferences.maxDistanceKm
      : readNestedNumber(valuesMap, "distance_km");

  const lifestyleMap = isRecord(valuesMap.lifestyle) ? (valuesMap.lifestyle as Record<string, unknown>) : {};
  const familyMap = isRecord(valuesMap.family) ? (valuesMap.family as Record<string, unknown>) : {};

  const dealbreakers = isRecord(preferences?.dealbreakers)
    ? (preferences?.dealbreakers as Record<string, unknown>)
    : {};
  const dealbreakerSmoking = readNestedStringFrom(dealbreakers, [
    "lifestyle.smoking",
    "lifestyle_smoking",
    "lifestyleSmoking"
  ]);
  const dealbreakerDrinking = readNestedStringFrom(dealbreakers, [
    "lifestyle.drinking",
    "lifestyle_drinking",
    "lifestyleDrinking"
  ]);
  const dealbreakerWantsKids = readNestedStringFrom(dealbreakers, [
    "family.wantsKids",
    "family.wants_kids",
    "family_wantsKids",
    "family_wants_kids"
  ]);

  const lifestyleSmoking =
    typeof lifestyleMap.smoking === "string"
      ? lifestyleMap.smoking
      : dealbreakerSmoking;
  const lifestyleDrinking =
    typeof lifestyleMap.drinking === "string"
      ? lifestyleMap.drinking
      : dealbreakerDrinking;
  const wantsKids =
    typeof familyMap.wants_kids === "string"
      ? familyMap.wants_kids
      : typeof familyMap.wantsKids === "string"
      ? familyMap.wantsKids
      : dealbreakerWantsKids;

  const values = readStringArray(valuesMap.values);
  const interests = readStringArray(valuesMap.interests);
  const availability = readStringArray(valuesMap.availability);

  const seedPayload: Record<string, unknown> = {};
  if (seeking.length) seedPayload.seeking = seeking;
  if (orientation.length) seedPayload.orientation = orientation;
  if (relationshipIntent) seedPayload.relationshipIntent = relationshipIntent;
  if (typeof maxDistanceKm === "number") seedPayload.maxDistanceKm = maxDistanceKm;
  if (ageRange.length === 2) seedPayload.ageRange = ageRange;

  const lifestyleSeed: Record<string, string> = {};
  if (lifestyleSmoking) lifestyleSeed.smoking = lifestyleSmoking;
  if (lifestyleDrinking) lifestyleSeed.drinking = lifestyleDrinking;
  if (Object.keys(lifestyleSeed).length) seedPayload.lifestyle = lifestyleSeed;

  const dealbreakerSeed: Record<string, Record<string, string>> = {};
  if (lifestyleSmoking) {
    dealbreakerSeed.lifestyle = { smoking: lifestyleSmoking };
  }
  if (wantsKids) {
    dealbreakerSeed.family = { wantsKids };
  }
  if (Object.keys(dealbreakerSeed).length) {
    seedPayload.dealbreakers = dealbreakerSeed;
  }

  const preferencesSeed: Record<string, unknown> = {};
  if (values.length) preferencesSeed.values = values;
  if (interests.length) preferencesSeed.interests = interests;
  if (Object.keys(preferencesSeed).length) seedPayload.preferences = preferencesSeed;

  if (availability.length) seedPayload.availability = availability;

  return seedPayload;
}

function buildSnapshotFromState(state: ProfileState, seed: SnapshotSeed): Record<string, unknown> {
  const valuesMap: Record<string, unknown> = { ...(seed.valuesMap ?? {}) };
  const identity = seed.identity ?? null;

  const intent = resolveIntentLabel(state.hardConstraints.intent as string | null);
  if (intent) {
    valuesMap.intent = intent;
  }

  if (typeof state.hardConstraints.maxDistanceKm === "number") {
    valuesMap.distance_km = state.hardConstraints.maxDistanceKm;
  }

  if (Array.isArray(state.hardConstraints.ageRange)) {
    const [min, max] = state.hardConstraints.ageRange;
    valuesMap.age_range = {
      min: typeof min === "number" ? min : undefined,
      max: typeof max === "number" ? max : undefined
    };
  }

  const lifestyleMap = isRecord(valuesMap.lifestyle) ? { ...(valuesMap.lifestyle as Record<string, unknown>) } : {};
  const dealbreakers = isRecord(state.hardConstraints.dealbreakers)
    ? (state.hardConstraints.dealbreakers as Record<string, unknown>)
    : {};
  const dealbreakerSmoking = readNestedStringFrom(dealbreakers, [
    "lifestyle.smoking",
    "lifestyle_smoking",
    "lifestyleSmoking"
  ]);
  const dealbreakerDrinking = readNestedStringFrom(dealbreakers, [
    "lifestyle.drinking",
    "lifestyle_drinking",
    "lifestyleDrinking"
  ]);
  if (dealbreakerSmoking) {
    lifestyleMap.smoking = dealbreakerSmoking;
  }
  if (dealbreakerDrinking) {
    lifestyleMap.drinking = dealbreakerDrinking;
  }
  if (Object.keys(lifestyleMap).length) {
    valuesMap.lifestyle = lifestyleMap;
  }

  const familyMap = isRecord(valuesMap.family) ? { ...(valuesMap.family as Record<string, unknown>) } : {};
  const dealbreakerWantsKids = readNestedStringFrom(dealbreakers, [
    "family.wantsKids",
    "family.wants_kids",
    "family_wantsKids",
    "family_wants_kids"
  ]);
  if (dealbreakerWantsKids) {
    familyMap.wants_kids = dealbreakerWantsKids;
  }
  if (Object.keys(familyMap).length) {
    valuesMap.family = familyMap;
  }

  if (identity) {
    valuesMap.pronouns = identity.pronouns ?? valuesMap.pronouns;
    valuesMap.gender_identities = identity.genderIdentities ?? valuesMap.gender_identities;
    valuesMap.orientation = identity.sexualOrientations ?? valuesMap.orientation;
    valuesMap.relationship_styles = identity.relationshipStyles ?? valuesMap.relationship_styles;
  }

  return {
    valuesMap,
    identity
  };
}

function isEligibleQuestion(question: Question, state: ProfileState): boolean {
  if (state.askedQuestions.includes(question.id)) return false;
  if (!question.when(state)) return false;
  return question.depends_on.every((dependency) => state.askedQuestions.includes(dependency));
}

function computeMissingSignals(state: ProfileState): string[] {
  return MISSING_SIGNAL_DEFS.filter((def) => !def.check(state)).map((def) => def.label);
}

function buildFollowUps(state: ProfileState, currentQuestionId?: string | null) {
  const followups: Array<{ id: string; text: string; kind: Question["kind"] }> = [];
  for (const def of MISSING_SIGNAL_DEFS) {
    if (def.questionId === currentQuestionId) continue;
    const question = QUESTION_MAP.get(def.questionId);
    if (!question) continue;
    if (!isEligibleQuestion(question, state)) continue;
    followups.push({ id: question.id, text: question.text, kind: question.kind });
    if (followups.length >= 3) {
      return followups;
    }
  }

  if (followups.length < 3) {
    for (const question of questionBank) {
      if (question.id === currentQuestionId) continue;
      if (!isEligibleQuestion(question, state)) continue;
      followups.push({ id: question.id, text: question.text, kind: question.kind });
      if (followups.length >= 3) break;
    }
  }
  return followups;
}

async function loadSeedData(userId: string): Promise<{ seed: Record<string, unknown>; snapshotSeed: SnapshotSeed }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { valuesMap: true, preferences: true }
  });
  if (!user) {
    throw new Error("user_not_found");
  }

  let snapshotSeed: SnapshotSeed = { valuesMap: {}, identity: null };
  if (user.email) {
    try {
      const record = await prisma.conciergeSnapshot.findUnique({ where: { email: user.email } });
      if (record) {
        const snapshot =
          (record.snapshot && isRecord(record.snapshot) ? record.snapshot : null) ??
          (isRecord(record.data) && isRecord((record.data as Record<string, unknown>).snapshot)
            ? ((record.data as Record<string, unknown>).snapshot as Record<string, unknown>)
            : null);
        if (snapshot) {
          snapshotSeed = extractSnapshotSeed(snapshot);
        }
      }
    } catch (error) {
      console.warn("[concierge-turn] snapshot lookup failed:", error);
    }
  }

  if (!Object.keys(snapshotSeed.valuesMap).length && isRecord(user.valuesMap?.map)) {
    snapshotSeed = { valuesMap: user.valuesMap?.map as Record<string, unknown>, identity: null };
  }

  const seed = buildSeedFromSources(snapshotSeed, user.preferences);
  return { seed, snapshotSeed };
}

function normalizeConfidence(raw: number, flowClosed: boolean): number {
  if (!Number.isFinite(raw) || raw < 0) return 0;
  const bounded = Math.max(0, Math.min(raw, 1));
  if (!flowClosed && bounded >= 1) {
    return 0.99;
  }
  return bounded;
}

if (SHOULD_SEED_FALLBACK) {
  LEGACY_CANDIDATES.forEach((candidate, order) => {
    registerCandidate(mapCandidate(candidate, order));
  });
}

router.post("/", asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  const requestId = (req as any).requestId ?? null;
  const parsed = turnSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_request", details: parsed.error.flatten(), requestId });
    return;
  }

  const { stateToken, event } = parsed.data;

  if (!stateToken && event.type !== "start") {
    res.status(400).json({ error: "missing_state_token", requestId });
    return;
  }

  let sessionId: string = randomUUID();
  let state: ProfileState | null = null;

  if (stateToken) {
    const decoded = decodeConciergeTurnState(stateToken, userId);
    if ("error" in decoded) {
      const status = decoded.error === "expired" ? 401 : decoded.error === "user_mismatch" ? 403 : 400;
      res.status(status).json({ error: decoded.error, requestId });
      return;
    }
    state = decoded.state;
    sessionId = decoded.sessionId;
  }

  let snapshotSeed: SnapshotSeed = { valuesMap: {}, identity: null };
  let seedPayload: Record<string, unknown> = {};
  try {
    const loaded = await loadSeedData(userId);
    snapshotSeed = loaded.snapshotSeed;
    seedPayload = loaded.seed;
  } catch (error) {
    const message = error instanceof Error ? error.message : "server_error";
    const status = message === "user_not_found" ? 404 : 500;
    res.status(status).json({ error: message, requestId });
    return;
  }

  if (!state) {
    state = initFromForm(seedPayload);
  }

  if (event.type === "skip") {
    const question = QUESTION_MAP.get(event.questionId);
    if (!question) {
      res.status(400).json({ error: "unknown_question", questionId: event.questionId, requestId });
      return;
    }
    if (!state.askedQuestions.includes(question.id)) {
      state = {
        ...state,
        askedQuestions: [...state.askedQuestions, question.id],
      };
    }
  } else if (event.type === "answer") {
    const question = QUESTION_MAP.get(event.questionId);
    if (!question) {
      res.status(400).json({ error: "unknown_question", questionId: event.questionId, requestId });
      return;
    }
    if (question.kind !== event.value.kind) {
      res.status(400).json({ error: "question_kind_mismatch", questionId: event.questionId, requestId });
      return;
    }

    const libraryAnswer =
      event.value.kind === "single"
        ? ({ question, choice: event.value.choice } as const)
        : event.value.kind === "bestworst"
        ? ({ question, best: event.value.most, worst: event.value.least } as const)
        : ({ question, choice: event.value.choice } as const);

    state = applyAnswer(state, libraryAnswer as any);
  }

  const turn = proposeNextTurn(state, index, { candidateSampleSize: 60, explorationRate: 0.08 });
  const payloadQuestion = turn.question ? serializeQuestion(turn.question, state) : null;
  const initialSlate = turn.slate?.map((entry) =>
    toSlatePayload({
      id: entry.id,
      displayName: entry.displayName,
      summary: entry.summary,
      age: entry.age,
      photoUrl: entry.photoUrl,
      score: entry.score,
      extras: entry.extras
    })
  );
  const payloadSlate = ensureSlateSize(initialSlate, state);
  const memberSlate = sanitizeMemberSlate(payloadSlate);
  const stopReason = typeof turn.meta?.stopReason === "string" ? turn.meta.stopReason : null;
  const hasSlate = Boolean(payloadSlate && payloadSlate.length);
  const terminalStop = stopReason ? TERMINAL_STOP_REASONS.has(stopReason) : false;
  const flowClosed =
    Boolean(turn.meta?.flowClosed) ||
    terminalStop ||
    (turn.meta?.confidence ?? 0) >= CONFIDENCE_TARGET ||
    state.askedQuestions.length >= MAX_QUESTIONS ||
    (!payloadQuestion && hasSlate);

  const normalizedConfidence = normalizeConfidence(turn.meta?.confidence ?? 0, flowClosed);
  const missingSignals = computeMissingSignals(state);
  const followUps = buildFollowUps(state, payloadQuestion?.id ?? null);

  const snapshot = buildSnapshotFromState(state, snapshotSeed);
  const responseToken = flowClosed ? null : encodeConciergeTurnState({ userId, sessionId, state });

  console.info(
    "[concierge-turn] turn",
    JSON.stringify({
      requestId,
      userId,
      event: event.type,
      questionId: payloadQuestion?.id ?? null,
      flowClosed,
      confidence: normalizedConfidence
    })
  );

  res.json({
    stateToken: responseToken,
    confidence: {
      overall: normalizedConfidence,
      byDimension: {
        seeking: hasConfident(state, "hard.seeking") ? 1 : 0,
        ageRange: hasConfident(state, "hard.ageRange") ? 1 : 0,
        distance: hasConfident(state, "geo.max_distance_km") ? 1 : 0,
        smoking: hasConfident(state, "dealbreakers.lifestyle.smoking") ? 1 : 0,
        intent: hasConfident(state, "intent.level") ? 1 : 0
      }
    },
    missingSignals,
    followUps,
    turn: flowClosed
      ? {
          type: "done",
          snapshot,
          slate: memberSlate.length ? memberSlate : null,
          explanations: [
            "We have enough signal to draft your profile and start matching.",
            stopReason ? `Stop reason: ${stopReason}` : "Stop reason: confidence_target_met"
          ]
        }
      : payloadQuestion
      ? { type: "question", question: payloadQuestion }
      : hasSlate
      ? { type: "slate", slate: memberSlate }
      : {
          type: "done",
          snapshot,
          slate: memberSlate.length ? memberSlate : null,
          explanations: ["We paused here because there are no higher-value prompts left."]
        },
    requestId
  });
}));

export { router as conciergeTurnRouter };
