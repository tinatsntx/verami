/**
 * Environment Variables:
 * - CONCIERGE_STATE_SECRET: HMAC secret for encoding the profiler state token.
 * - CONCIERGE_DEBUG: Set to "1" to enable additional profiler debug logging.
 * - PROFILER_ENABLED: Set to "false" to disable profiler interactions.
 */
import crypto from "crypto";
import { Router } from "express";
import { z } from "zod";

import {
  CONFIDENCE_TARGET,
  MAX_QUESTIONS,
  applyAnswer,
  applySlateSelection,
  initFromForm,
  InMemoryTwoTowerIndex,
  proposeNextTurn,
  questionBank,
  type Candidate,
  type ProfileState,
  type ProfilerRuntime,
  type Question
} from "@duet/conversational-profiler";

import { CANDIDATES as LEGACY_CANDIDATES } from "../data/candidates";

const DEBUG_ENABLED = process.env.CONCIERGE_DEBUG === "1";
const PROFILER_ENABLED = process.env.PROFILER_ENABLED !== "false";
const STATE_SECRET = process.env.CONCIERGE_STATE_SECRET ?? "dev-only-insecure";
const TOKEN_TTL_SECONDS = 60 * 60 * 2;
const NODE_ENV = process.env.NODE_ENV ?? "development";
const SHOULD_SEED_FALLBACK = NODE_ENV !== "production";
const KM_TO_MILES = 0.621371;
const MIN_QUESTIONS_FOR_SUBMIT = 4;
const TERMINAL_STOP_REASONS: ReadonlySet<string> = new Set([
  "confidence_target_met",
  "confidence_target_met_low_slate",
  "low_information_gain",
  "question_limit_reached"
]);
const SOFT_STOP_REASONS: ReadonlySet<string> = new Set(["no_candidates"]);

const questionMap = new Map(questionBank.map((question) => [question.id, question]));

const index = new InMemoryTwoTowerIndex();
const candidateRegistry = new Map<string, Candidate>();

type RuntimeWithAdHoc = ProfilerRuntime & { adHocQuestions?: Record<string, Question> };

type SessionMetrics = {
  turns: number;
  firstSlateTurn?: number;
  triadQuestions: number;
};

const sessionMetrics = new Map<string, SessionMetrics>();

function ensureSessionMetrics(sessionId: string): SessionMetrics {
  const existing = sessionMetrics.get(sessionId);
  if (existing) return existing;
  const seeded: SessionMetrics = { turns: 0, triadQuestions: 0 };
  sessionMetrics.set(sessionId, seeded);
  return seeded;
}

function computeRedundancyRate(askedIds: string[]): number {
  if (askedIds.length === 0) return 0;
  const uniqueCount = new Set(askedIds).size;
  return 1 - uniqueCount / askedIds.length;
}

function readStopReason(meta: Record<string, unknown> | null | undefined): string | null {
  if (!meta) return null;
  const raw = meta["stopReason"];
  return typeof raw === "string" ? raw : null;
}

function registerCandidate(candidate: Candidate) {
  candidateRegistry.set(candidate.id, candidate);
  index.addProfile(candidate);
}

if (SHOULD_SEED_FALLBACK) {
  LEGACY_CANDIDATES.forEach((candidate, order) => {
    const mapped = mapCandidate(candidate, order);
    registerCandidate(mapped);
  });
  console.info("[concierge-profiler] seeded in-memory candidate index:", candidateRegistry.size);
} else {
  console.info("[concierge-profiler] waiting for external candidate source in production mode");
}

const answerSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string().min(1),
    kind: z.literal("single"),
    choice: z.string().min(1)
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal("bestworst"),
    most: z.string().min(1),
    least: z.string().min(1)
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal("triad"),
    choice: z.enum(["A", "B", "C"])
  })
]);

const turnSchema = z.object({
  sessionId: z.string().min(1),
  formData: z.record(z.any()).optional(),
  stateToken: z.string().min(1).optional(),
  answer: answerSchema.optional(),
  slatePick: z.string().min(1).optional(),
  skipQuestionId: z.string().min(1).optional()
});

export const conciergeProfilerRouter = Router();

conciergeProfilerRouter.get("/ping", (_req, res) => {
  res.json({ ok: PROFILER_ENABLED, route: "profiler" });
});

conciergeProfilerRouter.post("/turn", async (req, res) => {
  if (!PROFILER_ENABLED) {
    res.status(503).json({ error: "profiler_disabled" });
    return;
  }
  try {
    const parsed = turnSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });
      return;
    }

    const { sessionId, formData, stateToken, answer, slatePick, skipQuestionId } = parsed.data;
    const metrics = ensureSessionMetrics(sessionId);

    let state: ProfileState | null = null;
    if (stateToken) {
      const decoded = decodeState(stateToken);
      if (decoded.ok === false) {
        const status = decoded.error === "expired" ? 401 : 400;
        res.status(status).json({ error: decoded.error });
        return;
      }
      state = decoded.state;
    }

    if (!state) {
      if (!formData) {
        res.status(400).json({ error: "missing_form_data" });
        return;
      }
      state = initFromForm(formData);
      try {
        const keys = Object.keys(formData ?? {});
        console.info("[concierge-profiler] init state from seed keys:", keys.join(", "));
      } catch {
        console.info("[concierge-profiler] init state from seed");
      }
    }

    if (answer) {
      const question = questionMap.get(answer.id);
      if (!question) {
        res.status(400).json({ error: "unknown_question", questionId: answer.id });
        return;
      }

      if (question.kind !== answer.kind) {
        res.status(400).json({ error: "question_kind_mismatch", questionId: answer.id });
        return;
      }

      const libraryAnswer =
        answer.kind === "single"
          ? ({ question, choice: answer.choice } as const)
          : answer.kind === "bestworst"
          ? ({ question, best: answer.most, worst: answer.least } as const)
          : ({ question, choice: answer.choice } as const);

      state = applyAnswer(state, libraryAnswer as any);
      console.info("[concierge-profiler] applied answer for question:", question.id);
    }

    if (slatePick) {
      const selected = candidateRegistry.get(slatePick);
      if (selected) {
        state = applySlateSelection(state, selected);
        console.info("[concierge-profiler] slate selection preference recorded:", selected.displayName);
      } else {
        console.info("[concierge-profiler] slate selection id not found:", slatePick);
      }
    }

    if (skipQuestionId && !state.askedQuestions.includes(skipQuestionId)) {
      const nextRuntime: RuntimeWithAdHoc = { ...(state.runtime ?? {}) } as RuntimeWithAdHoc;
      if (nextRuntime.adHocQuestions) {
        const { [skipQuestionId]: _removed, ...rest } = nextRuntime.adHocQuestions;
        nextRuntime.adHocQuestions = Object.keys(rest).length ? rest : undefined;
      }
      state = {
        ...state,
        askedQuestions: [...state.askedQuestions, skipQuestionId],
        runtime: nextRuntime
      };
      console.info("[concierge-profiler] skipped question:", skipQuestionId);
    }

    const turn = await proposeNextTurn(state, index, {
      candidateSampleSize: 60,
      explorationRate: 0.1
    });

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

    metrics.turns += 1;
    if (turn.question?.kind === "triad") {
      metrics.triadQuestions += 1;
    }
    if (!metrics.firstSlateTurn && payloadSlate && payloadSlate.length > 0) {
      metrics.firstSlateTurn = metrics.turns;
    }

    const confidence = turn.meta?.confidence ?? 0;
    const askedCount = state.askedQuestions.length;
    const issuedAtSeconds = Math.floor(Date.now() / 1000);
    const stateTokenPayload = encodeState(state, issuedAtSeconds);
    const stateTokenExpiresAt = issuedAtSeconds + TOKEN_TTL_SECONDS;
    const baseMeta: Record<string, unknown> = {
      ...(turn.meta ?? {}),
      confidence,
      askedQuestions: askedCount,
      stateTokenIssuedAt: issuedAtSeconds,
      stateTokenExpiresAt
    };
    const stopReason = readStopReason(turn.meta);
    const statsFromTurn = ((turn.meta?.stats ?? {}) as Record<string, unknown>) ?? {};
    const fallbackTop =
      payloadSlate && payloadSlate[0] && typeof payloadSlate[0].score === "number"
        ? payloadSlate[0].score
        : 0;
    const rawTopReciprocal: number =
      typeof statsFromTurn.topReciprocal === "number" ? statsFromTurn.topReciprocal : fallbackTop;
    const summarizedTop = Number.isFinite(rawTopReciprocal)
      ? Number(rawTopReciprocal.toFixed(3))
      : 0;
    baseMeta.stats = {
      ...statsFromTurn,
      askedQuestions: askedCount,
      turns: metrics.turns,
      triadQuestions: metrics.triadQuestions,
      firstSlateTurn: metrics.firstSlateTurn ?? null,
      topReciprocal: summarizedTop
    };

    const terminalStop = stopReason ? TERMINAL_STOP_REASONS.has(stopReason) : false;
    const softStop = stopReason ? SOFT_STOP_REASONS.has(stopReason) : false;
    const flowClosed =
      Boolean(turn.meta?.flowClosed) ||
      terminalStop ||
      softStop ||
      confidence >= CONFIDENCE_TARGET ||
      askedCount >= MAX_QUESTIONS;

    if (flowClosed) {
      baseMeta.flowClosed = true;
    } else if ("flowClosed" in baseMeta) {
      delete baseMeta.flowClosed;
    }

    baseMeta.stopReason = stopReason ?? null;

    const existingNextAction =
      typeof baseMeta.nextAction === "string" ? (baseMeta.nextAction as string) : undefined;
    if (flowClosed && terminalStop && askedCount >= MIN_QUESTIONS_FOR_SUBMIT && !existingNextAction) {
      baseMeta.nextAction = "submit";
    } else if (existingNextAction) {
      baseMeta.nextAction = existingNextAction;
    } else if ("nextAction" in baseMeta) {
      delete baseMeta.nextAction;
    }

    const stateTokenResponse = flowClosed ? null : stateTokenPayload;

    const printableTop = Number.isFinite(summarizedTop) ? summarizedTop.toFixed(3) : "n/a";
    console.info(
      `[concierge-profiler] turn summary session=${sessionId} turn=${metrics.turns} stop=${
        stopReason ?? "none"
      } confidence=${confidence.toFixed(3)} top=${printableTop} asked=${askedCount} flowClosed=${flowClosed}`
    );

    if (DEBUG_ENABLED) {
      const lastAsked = state.askedQuestions.slice(-5);
      const redundancyRate = computeRedundancyRate(state.askedQuestions);
      const slateIds = payloadSlate?.map((entry) => entry.id) ?? [];
      const stopReason = readStopReason(turn.meta) ?? "none";
      const triadRate = metrics.turns ? metrics.triadQuestions / metrics.turns : 0;
      const nextLabel = payloadQuestion
        ? `question=${payloadQuestion.id}/${payloadQuestion.kind}`
        : slateIds.length
        ? `slate=${slateIds.join(",")}`
        : "idle";
      console.info(
        `[concierge-profiler][debug] session=${sessionId} turn=${metrics.turns} last_asked=${JSON.stringify(
          lastAsked
        )} ${nextLabel} stop=${stopReason}`
      );
      console.info(
        `[concierge-profiler][debug] session=${sessionId} counters turns_to_slate=${
          metrics.firstSlateTurn ?? "n/a"
        } redundancy_rate=${redundancyRate.toFixed(3)} triad_shown_rate=${triadRate.toFixed(3)}`
      );
    }

    if (slatePick) {
      const pickedEntry = payloadSlate?.find((entry) => entry.id === slatePick);
      const pickedLabel =
        typeof pickedEntry?.displayName === "string" && pickedEntry.displayName.length
          ? pickedEntry.displayName
          : slatePick;
      const acknowledgement = flowClosed
        ? `Got it - ${pickedLabel} feels closest to your vibe. I'll line up the intro and nudge you once there's a mutual opt-in.`
        : `Noted - ${pickedLabel} feels closest to your vibe right now. I'll use that to tune the next slate.`;
      res.json({
        message: flowClosed
          ? acknowledgement
          : turn.message
          ? `${acknowledgement} ${turn.message}`
          : acknowledgement,
        question: flowClosed ? null : payloadQuestion,
        slate: flowClosed ? null : payloadSlate ?? null,
        stateToken: stateTokenResponse,
        meta: baseMeta
      });
      return;
    }

    res.json({
      message: turn.message,
      question: flowClosed ? null : payloadQuestion,
      slate: flowClosed ? null : payloadSlate ?? null,
      stateToken: stateTokenResponse,
      meta: baseMeta
    });
  } catch (error) {
    console.error("[concierge-profiler] turn error", error);
    res.status(500).json({ error: "internal_error" });
  }
});

type SlatePayloadEntry = Record<string, unknown> & { id: string };

function toSlatePayload(entry: {
  id: string;
  displayName?: string;
  summary?: string;
  age?: number;
  photoUrl?: string;
  score?: number;
  extras?: Record<string, unknown>;
}): SlatePayloadEntry {
  const slateCard: SlatePayloadEntry = { id: entry.id };
  if (entry.displayName) slateCard.displayName = entry.displayName;
  if (entry.summary) slateCard.summary = entry.summary;
  if (entry.age != null) slateCard.age = entry.age;
  if (entry.photoUrl) slateCard.photoUrl = entry.photoUrl;
  if (entry.score != null) slateCard.score = entry.score;
  if (entry.extras && Object.keys(entry.extras).length) slateCard.extras = entry.extras;
  return slateCard;
}

function ensureSlateSize(
  slate: SlatePayloadEntry[] | undefined,
  state: ProfileState
): SlatePayloadEntry[] | undefined {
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

function mapCandidate(
  candidate: (typeof LEGACY_CANDIDATES)[number],
  order: number
): Candidate {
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
        acc[`tag_${tag.replace(/\s+/g, "_").toLowerCase()}`] = 1;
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

interface StateTokenEnvelope {
  state: ProfileState;
  iat: number;
  exp: number;
}

type DecodeStateResult =
  | { ok: true; state: ProfileState }
  | { ok: false; error: "expired" | "invalid" };

function encodeState(state: ProfileState, issuedAtSeconds = Math.floor(Date.now() / 1000)): string {
  const envelope: StateTokenEnvelope = {
    state,
    iat: issuedAtSeconds,
    exp: issuedAtSeconds + TOKEN_TTL_SECONDS
  };
  const payloadJson = JSON.stringify(envelope);
  const payload = Buffer.from(payloadJson, "utf8").toString("base64url");
  const signature = crypto.createHmac("sha256", STATE_SECRET).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function decodeState(token: string, nowSeconds = Math.floor(Date.now() / 1000)): DecodeStateResult {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return { ok: false, error: "invalid" };
  }
  const [payload, signature] = parts;

  try {
    const expectedBuffer = crypto.createHmac("sha256", STATE_SECRET).update(payload).digest();
    const providedBuffer = Buffer.from(signature, "base64url");
    if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
      return { ok: false, error: "invalid" };
    }
  } catch {
    return { ok: false, error: "invalid" };
  }

  try {
    const envelopeJson = Buffer.from(payload, "base64url").toString("utf8");
    const parsed = JSON.parse(envelopeJson) as Partial<StateTokenEnvelope>;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.iat !== "number" ||
      typeof parsed.exp !== "number" ||
      typeof parsed.state !== "object" ||
      parsed.state === null
    ) {
      return { ok: false, error: "invalid" };
    }
    if (parsed.exp <= nowSeconds) {
      return { ok: false, error: "expired" };
    }
    if (parsed.iat > nowSeconds + 300) {
      return { ok: false, error: "invalid" };
    }
    return { ok: true, state: parsed.state as ProfileState };
  } catch {
    return { ok: false, error: "invalid" };
  }
}

function serializeQuestion(question: (typeof questionBank)[number], state: ProfileState) {
  const base = {
    id: question.id,
    kind: question.kind,
    text: question.text,
    choices: question.choices,
    dealbreaker: Boolean(question.dealbreaker),
    estimatedSeconds: question.estimatedSeconds
  };

  if (question.kind === "triad") {
    if (question.cards && question.cards.length) {
      return { ...base, cards: question.cards };
    }
    const preview = index.query(state.latentVector, 3).map((candidate) => ({
      id: candidate.id,
      displayName: candidate.displayName,
      summary: candidate.summary,
      age: candidate.age,
      photoUrl: candidate.photoUrl,
      distanceKm: candidate.distanceKm
    }));
    return { ...base, cards: preview };
  }

  return base;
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


