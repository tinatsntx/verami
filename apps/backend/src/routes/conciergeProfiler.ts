/**
 * Environment Variables:
 * - CONCIERGE_STATE_SECRET: HMAC secret for encoding the profiler state token.
 * - CONCIERGE_DEBUG: Set to "1" to enable additional profiler debug logging.
 * - PROFILER_ENABLED: Set to "false" to disable profiler interactions.
 */
import crypto from "crypto";
import { Router, type Request } from "express";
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
import {
  inferTraits,
  type TraitEvidence,
  type TraitInference
} from "@duet/trait-engine";
import {
  ReciprocalMatcher,
  type CandidateProfile as MatcherCandidateProfile,
  type UserProfile as MatcherUserProfile
} from "@duet/reciprocal-matcher";
import { runProfilerTurn, type TurnInput } from "../lib/profilerRuntime";
import { asyncHandler } from "../middleware/errors";
import { createPipelineLogger } from "../lib/pipelineDiagnostics";
import { readStableRuntimeSecret } from "../config/runtimeSecrets";
import { sanitizeMemberProfilerMeta, sanitizeMemberSlate } from "../services/memberSlate";

import { CANDIDATES as LEGACY_CANDIDATES } from "../data/candidates";

const DEBUG_ENABLED = process.env.CONCIERGE_DEBUG === "1";
const PROFILER_ENABLED = process.env.PROFILER_ENABLED !== "false";
const STATE_SECRET = readStableRuntimeSecret("CONCIERGE_STATE_SECRET");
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
const MIN_STEALTH_QUESTIONS = Number(process.env.MIN_STEALTH_QUESTIONS ?? 3);
const SCENARIO_IDS = new Set([
  "weekend_tempo",
  "first_meet_style",
  "comm_cadence",
  "conflict_style",
  "planning_preference",
  "stability_vs_excitement",
  "chronotype",
  "social_energy",
  "pet_friendly",
  "budget_comfort"
]);

const questionMap = new Map(questionBank.map((question) => [question.id, question]));

const index = new InMemoryTwoTowerIndex();
const candidateRegistry = new Map<string, Candidate>();
const knownGroups = new Set<string>();
const exposureCounts = new Map<string, number>();
const matcher = new ReciprocalMatcher({ embeddingDimensions: 48, topN: 5 });

type RuntimeWithAdHoc = ProfilerRuntime & { adHocQuestions?: Record<string, Question> };

type SessionMetrics = {
  turns: number;
  firstSlateTurn?: number;
  triadQuestions: number;
};

const sessionMetrics = new Map<string, SessionMetrics>();

function readHeaderValue(req: Request, key: string): string | null {
  const value = req.headers[key];
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : null;
  }
  if (Array.isArray(value) && value.length) {
    const trimmed = value[0].trim();
    return trimmed.length ? trimmed : null;
  }
  return null;
}

function resolveCorrelationId(req: Request, fallback?: string | null): string {
  return (
    readHeaderValue(req, "x-corr-id") ??
    readHeaderValue(req, "x-correlation-id") ??
    fallback ??
    `corr_${crypto.randomUUID()}`
  );
}

function resolveUserId(req: Request, payload?: Record<string, unknown> | null): string | null {
  const authUser = (req as any).user;
  if (authUser && typeof authUser.id === "string" && authUser.id.trim().length) {
    return authUser.id.trim();
  }
  const record = payload ?? {};
  const candidate =
    record.userId ?? record.user_id ?? record.accountId ?? record.email ?? record.sessionId;
  if (typeof candidate === "string" && candidate.trim().length) {
    return candidate.trim();
  }
  return null;
}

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
  knownGroups.add(readCandidateGroup(candidate));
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
  skipQuestionId: z.string().min(1).optional(),
  meta: z.record(z.any()).optional()
});

export const conciergeProfilerRouter = Router();

conciergeProfilerRouter.get("/ping", (_req, res) => {
  res.json({ ok: PROFILER_ENABLED, route: "profiler" });
});

conciergeProfilerRouter.post("/turn", asyncHandler(async (req, res) => {
  if (!PROFILER_ENABLED) {
    res.status(503).json({ error: "profiler_disabled" });
    return;
  }
  try {
    const requestId = (req as any).requestId ?? null;
    const corrId = resolveCorrelationId(req, requestId);
    const body = req.body as Record<string, unknown> | undefined;
    if (
      body &&
      typeof body === "object" &&
      "candidatePool" in body &&
      "evidence" in body
    ) {
      const cast = body as Partial<TurnInput> & { sessionId?: string };
      const evidence = (cast.evidence ?? {}) as TurnInput["evidence"];
      const askedQuestions: string[] = Array.isArray(cast.askedQuestions)
        ? (cast.askedQuestions as string[])
        : [];
      const candidatePool: TurnInput["candidatePool"] = Array.isArray(cast.candidatePool)
        ? (cast.candidatePool as TurnInput["candidatePool"])
        : [];
      const targetConfidence =
        typeof cast.targetConfidence === "number" ? cast.targetConfidence : 0.78;
      const K = typeof cast.K === "number" ? cast.K : 5;
      const sensitiveConsent = Boolean(
        (cast.meta as Record<string, unknown> | undefined)?.["sensitiveConsent"]
      );
      const opId = typeof cast.sessionId === "string" ? cast.sessionId : requestId ?? corrId;
      const intakePayload = evidence.intake ?? null;
      const userId = resolveUserId(req, intakePayload);
      const diagnostics = createPipelineLogger({ corrId, userId, opId });

      diagnostics.emit({ svc: "profiler", stage: "validate", payload: body });
      diagnostics.emit({ svc: "profiler", stage: "collect_signals", payload: evidence });

      const fairnessEnabled = (process.env.MATCHER_FAIRNESS_ENABLED ?? "1") !== "0";
      const gamma = Number(process.env.FAIRNESS_GAMMA ?? "0.2");
      const exposureCapRaw = Number(process.env.FAIRNESS_EXPOSURE_CAP);
      const penaltyRaw = Number(process.env.FAIRNESS_PENALTY ?? "0.01");
      const output = runProfilerTurn(
        {
          evidence: evidence as TurnInput["evidence"],
          askedQuestions,
          candidatePool,
          targetConfidence,
          K,
          meta: { sensitiveConsent }
        },
        {
          enableFairness: fairnessEnabled,
          fairnessParams: {
            gamma: Number.isFinite(gamma) ? gamma : undefined,
            exposureCap: Number.isFinite(exposureCapRaw) ? exposureCapRaw : undefined,
            penaltyPerExposure: Number.isFinite(penaltyRaw) ? penaltyRaw : undefined,
          },
          diagnostics: { corrId, userId, opId },
        }
      );

      const logger = (req as any).log;
      const stealthAsked = askedQuestions.filter((id) => SCENARIO_IDS.has(id)).length;
      logger?.info?.({
        evt: "concierge_profiler_turn",
        stopReason: output.meta.stopReason,
        infoGain: output.meta.infoGain,
        topReciprocal: output.meta.topReciprocal,
        confidence: output.meta.confidence,
        asked_total: askedQuestions.length,
        stealthAsked,
        minStealth: MIN_STEALTH_QUESTIONS,
        fairness: {
          exposure_gini: output.meta.fairness.exposure_gini,
          group_coverage: output.meta.fairness.group_coverage,
          per_group: output.meta.fairness.per_group
        },
        sensitiveConsent,
        bias: output.meta.bias,
        risk: output.meta.risk
      });

      const responsePayload = {
        meta: sanitizeMemberProfilerMeta(output.meta),
        insights: output.insights,
        slates: sanitizeMemberSlate(output.slates),
        nextQuestionId: output.nextQuestionId
      };
      diagnostics.emit({ svc: "profiler", stage: "persist", payload: output.meta });
      diagnostics.emit({ svc: "profiler", stage: "publish", payload: responsePayload });
      res.json(responsePayload);
      return;
    }

    const parsed = turnSchema.safeParse(req.body);
    if (!parsed.success) {
      const diagnostics = createPipelineLogger({
        corrId,
        userId: resolveUserId(req, null),
        opId: requestId ?? corrId,
      });
      diagnostics.emit({
        svc: "profiler",
        stage: "validate",
        err: "invalid_request",
        payload: parsed.error.flatten(),
      });
      res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });
      return;
    }

    const { sessionId, formData, stateToken, answer, slatePick, skipQuestionId, meta: requestMeta } = parsed.data;
    const userId = resolveUserId(req, formData ?? null);
    const diagnostics = createPipelineLogger({ corrId, userId, opId: sessionId });
    diagnostics.emit({ svc: "profiler", stage: "validate", payload: parsed.data });
    const sensitiveConsent = Boolean(
      requestMeta && typeof requestMeta === "object"
        ? (requestMeta as Record<string, unknown>)["sensitiveConsent"]
        : false
    );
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

    const collectStart = process.hrtime.bigint();
    const traitEvidence = buildTraitEvidence({
      sessionId,
      intake: formData ?? {},
      state,
      answer
    });
    const collectLatMs = Number(process.hrtime.bigint() - collectStart) / 1_000_000;
    diagnostics.emit({
      svc: "profiler",
      stage: "collect_signals",
      latMs: collectLatMs,
      payload: traitEvidence
    });
    let traitSnapshot: TraitInference | null = null;
    diagnostics.emit({ svc: "trait", stage: "load", payload: traitEvidence });
    try {
      traitSnapshot = await diagnostics.measure(
        { svc: "trait", stage: "derive", payload: traitEvidence },
        () =>
          inferTraits(
            traitEvidence,
            { sensitiveConsent } as Parameters<typeof inferTraits>[1]
          )
      );
    } catch (error) {
      console.warn("[concierge-profiler] trait inference failed:", error);
    }
    const userProfile = traitSnapshot ? buildUserProfile(sessionId, state, traitSnapshot) : null;
    if (traitSnapshot) {
      diagnostics.emit({ svc: "trait", stage: "write", payload: traitSnapshot.traits });
      diagnostics.emit({
        svc: "trait",
        stage: "publish",
        payload: { traits: traitSnapshot.traits, insights: traitSnapshot.insights, summary: traitSnapshot.summary ?? null }
      });
    }

    const candidateIds = Array.from(candidateRegistry.keys());
    const turn = await diagnostics.measure(
      {
        svc: "matcher",
        stage: "fetch_candidates",
        qDepth: candidateIds.length,
        payload: candidateIds
      },
      () =>
        proposeNextTurn(state, index, {
          candidateSampleSize: 60,
          explorationRate: 0.1
        })
    );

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
    let payloadSlate = diagnostics.measure(
      {
        svc: "matcher",
        stage: "filter",
        qDepth: initialSlate?.length ?? 0,
        payload: initialSlate
      },
      () => ensureSlateSize(initialSlate, state)
    );
    const fairnessResult = diagnostics.measure(
      {
        svc: "matcher",
        stage: "score",
        qDepth: payloadSlate?.length ?? 0,
        payload: payloadSlate
      },
      () =>
        applyFairnessBlend({
          slate: payloadSlate,
          state,
          user: userProfile,
          traits: traitSnapshot
        })
    );
    payloadSlate = fairnessResult.slate;
    const fairnessMetrics = fairnessResult.metrics;
    diagnostics.emit({
      svc: "matcher",
      stage: "topk",
      qDepth: payloadSlate?.length ?? 0,
      payload: payloadSlate
    });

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
    const stateTokenPayload = diagnostics.measure(
      { svc: "profiler", stage: "persist", payload: state },
      () => encodeState(state, issuedAtSeconds)
    );
    const stateTokenExpiresAt = issuedAtSeconds + TOKEN_TTL_SECONDS;
    const baseMeta: Record<string, unknown> = {
      ...(turn.meta ?? {}),
      confidence,
      askedQuestions: askedCount,
      sensitiveConsent,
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
    const derivedInfoGain =
      typeof statsFromTurn.infoGain === "number" ? Number(statsFromTurn.infoGain) : 0;
    const normalizedInfoGain = Number(derivedInfoGain.toFixed(4));
    baseMeta.stats = {
      ...statsFromTurn,
      askedQuestions: askedCount,
      turns: metrics.turns,
      triadQuestions: metrics.triadQuestions,
      firstSlateTurn: metrics.firstSlateTurn ?? null,
      topReciprocal: summarizedTop,
      infoGain: normalizedInfoGain,
      fairness: fairnessMetrics
    };
    baseMeta.topReciprocal = summarizedTop;
    baseMeta.infoGain = normalizedInfoGain;
    if (traitSnapshot) {
      baseMeta.traits = traitSnapshot.traits;
      baseMeta.traitInsights = traitSnapshot.insights;
      baseMeta.traitSummary = traitSnapshot.summary ?? null;
    }
    if (fairnessMetrics) {
      baseMeta.fairness = fairnessMetrics;
      console.info("[concierge-profiler] fairness metrics", fairnessMetrics);
    }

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
      const responsePayload = {
        message: flowClosed
          ? acknowledgement
          : turn.message
          ? `${acknowledgement} ${turn.message}`
          : acknowledgement,
        question: flowClosed ? null : payloadQuestion,
        slate: flowClosed ? null : sanitizeMemberSlate(payloadSlate),
        stateToken: stateTokenResponse,
        meta: sanitizeMemberProfilerMeta(baseMeta)
      };
      diagnostics.emit({
        svc: "matcher",
        stage: "notify_ready",
        qDepth: payloadSlate?.length ?? 0,
        payload: { slate: responsePayload.slate, question: responsePayload.question }
      });
      diagnostics.emit({ svc: "profiler", stage: "publish", payload: responsePayload });
      res.json(responsePayload);
      return;
    }

    const responsePayload = {
      message: turn.message,
      question: flowClosed ? null : payloadQuestion,
      slate: flowClosed ? null : sanitizeMemberSlate(payloadSlate),
      stateToken: stateTokenResponse,
      meta: sanitizeMemberProfilerMeta(baseMeta)
    };
    diagnostics.emit({
      svc: "matcher",
      stage: "notify_ready",
      qDepth: payloadSlate?.length ?? 0,
      payload: { slate: responsePayload.slate, question: responsePayload.question }
    });
    diagnostics.emit({ svc: "profiler", stage: "publish", payload: responsePayload });
    res.json(responsePayload);
  } catch (error) {
    console.error("[concierge-profiler] turn error", error);
    if (res.headersSent) {
      return;
    }
    const sessionId =
      typeof (req.body as { sessionId?: unknown } | undefined)?.sessionId === "string"
        ? ((req.body as { sessionId: string }).sessionId || "").trim()
        : "";
    if (sessionId.length) {
      res.json({
        message:
          "Concierge calibration is temporarily unavailable. You can continue and submit your intake now.",
        question: null,
        slate: null,
        stateToken: null,
        meta: {
          confidence: 0,
          askedQuestions: 0,
          flowClosed: true,
          stopReason: "fallback_unavailable",
          degraded: true
        }
      });
      return;
    }
    res.status(500).json({ error: "internal_error" });
  }
}));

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
    knownGroups.add(readCandidateGroup(candidate));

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

type TraitEvidenceInput = {
  sessionId: string;
  intake: Record<string, unknown>;
  state: ProfileState;
  answer?: unknown;
};

type EvidenceLogEntry = {
  slot?: string;
  source?: string;
  value?: unknown;
};

type FairnessBlendArgs = {
  slate: SlatePayloadEntry[] | undefined;
  state: ProfileState;
  user: MatcherUserProfile | null;
  traits: TraitInference | null;
};

type FairnessMetrics = {
  exposureGini: number;
  groupCoverage: number;
};

function buildTraitEvidence(input: TraitEvidenceInput): TraitEvidence {
  const sanitizedIntake = sanitizeIntakeRecord(input.intake);
  const evidenceLog: EvidenceLogEntry[] = Array.isArray(input.state.evidenceLog)
    ? (input.state.evidenceLog as EvidenceLogEntry[])
    : [];
  const freeText = evidenceLog
    .filter((entry: EvidenceLogEntry) => typeof entry.value === "string" && entry.source !== "form")
    .slice(-12)
    .map((entry: EvidenceLogEntry) => String(entry.value));
  const calibration = evidenceLog.slice(-18).reduce<Record<string, unknown>>(
    (acc, entry: EvidenceLogEntry, index: number) => {
      const key = entry.slot ? String(entry.slot) : `slot_${index}`;
      acc[key] = stringifyEvidenceValue(entry.value);
      return acc;
    },
    {}
  );
  const conciergeMessageIds = input.state.askedQuestions
    .slice(-6)
    .map((id: string, index: number) => `${id}:${index}`);
  return {
    intake: sanitizedIntake,
    freeText,
    calibration,
    conciergeMessageIds
  };
}

function sanitizeIntakeRecord(record: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value == null) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      output[key] = value;
    } else if (Array.isArray(value)) {
      output[key] = value
        .slice(0, 12)
        .map((item) => (typeof item === "string" || typeof item === "number" ? item : String(item)))
        .filter((item) => item != null);
    } else if (typeof value === "object") {
      output[key] = sanitizeIntakeRecord(value as Record<string, unknown>);
    }
  }
  return output;
}

function stringifyEvidenceValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function buildUserProfile(sessionId: string, state: ProfileState, traits: TraitInference): MatcherUserProfile {
  const maxDistanceKm =
    typeof state.hardConstraints.maxDistanceKm === "number" ? state.hardConstraints.maxDistanceKm : undefined;
  const ageRange = Array.isArray(state.hardConstraints.ageRange)
    ? { min: state.hardConstraints.ageRange[0], max: state.hardConstraints.ageRange[1] }
    : undefined;
  const smokingPreference = readSmokingPreference(state);
  return {
    id: sessionId,
    traits: traits.traits as MatcherUserProfile["traits"],
    filters: {
      maxDistanceMiles: maxDistanceKm != null ? Math.round(maxDistanceKm * KM_TO_MILES) : undefined,
      ageRange,
      smoking: smokingPreference
    },
    interactions: []
  };
}

function buildCandidateProfile(candidate: Candidate): MatcherCandidateProfile {
  const distanceMiles =
    typeof candidate.distanceKm === "number" ? Math.round(candidate.distanceKm * KM_TO_MILES) : 0;
  const tags = collectCandidateTags(candidate);
  const replyRate =
    typeof (candidate.attributes?.replyRate as number | undefined) === "number"
      ? Number(candidate.attributes?.replyRate)
      : undefined;
  return {
    id: candidate.id,
    profileText: [candidate.summary, candidate.attributes?.headline]
      .filter((segment) => typeof segment === "string")
      .join(" "),
    metadata: {
      distanceMiles,
      age: typeof candidate.age === "number" ? candidate.age : 0,
      smoking: readCandidateSmoking(candidate),
      tags,
      headline: candidate.summary ?? undefined,
      replyRate,
      recentInteractionDays: 0
    },
    stats: {
      exposures: exposureCounts.get(candidate.id) ?? 0,
      likes: 0,
      replies: 0
    }
  };
}

function applyFairnessBlend(args: FairnessBlendArgs): {
  slate: SlatePayloadEntry[] | undefined;
  metrics: FairnessMetrics;
} {
  const { slate, user } = args;
  if (!slate || !slate.length) {
    return {
      slate,
      metrics: {
        exposureGini: Number(computeExposureGini(exposureCounts).toFixed(4)),
        groupCoverage: Number(computeGroupCoverage().toFixed(4))
      }
    };
  }

  const groupExposureTotals = computeGroupExposureTotals();
  const enriched = slate.map((entry) => {
    const candidate = candidateRegistry.get(entry.id) ?? null;
    const group = readCandidateGroup(candidate ?? undefined);
    const priorExposure = exposureCounts.get(entry.id) ?? 0;
    const extras: Record<string, unknown> = { ...(entry.extras as Record<string, unknown> | undefined ?? {}) };
    let matchScore = {
      reciprocal: typeof entry.score === "number" ? entry.score : 0.5,
      userLikes: 0.5,
      candLikes: 0.5,
      reasons: [] as string[]
    };
    if (candidate && user) {
      const profile = buildCandidateProfile(candidate);
      matchScore = matcher.scoreReciprocal(user, profile);
      if (!matchScore.reasons.length) {
        matchScore.reasons = buildFallbackReasons(candidate);
      }
    } else if (candidate) {
      matchScore.reasons = buildFallbackReasons(candidate);
    }
    extras.reasons = matchScore.reasons;
    extras.reciprocal = Number(matchScore.reciprocal.toFixed(3));
    extras.userLikes = Number(matchScore.userLikes.toFixed(3));
    extras.candLikes = Number(matchScore.candLikes.toFixed(3));
    if (candidate?.distanceKm != null && extras.distanceMiles == null) {
      extras.distanceMiles = Math.round(candidate.distanceKm * KM_TO_MILES);
    }
    const groupExposure = groupExposureTotals.get(group) ?? 0;
    const fairnessPenalty = priorExposure * 0.25 + groupExposure * 0.05;
    const fairnessScore = Math.max(0, matchScore.reciprocal - fairnessPenalty);
    extras.fairnessPenalty = Number(fairnessPenalty.toFixed(3));
    extras.fairnessScore = Number(fairnessScore.toFixed(3));
    extras.exposureCount = priorExposure;
    return {
      entry: {
        ...entry,
        score: Number(matchScore.reciprocal.toFixed(3)),
        extras
      },
      candidate,
      fairnessScore
    };
  });

  const reRanked = enriched.sort((a, b) => b.fairnessScore - a.fairnessScore).map((item) => item.entry);
  reRanked.slice(0, Math.min(3, reRanked.length)).forEach((entry) => {
    const candidate = candidateRegistry.get(entry.id);
    const nextExposure = (exposureCounts.get(entry.id) ?? 0) + 1;
    exposureCounts.set(entry.id, nextExposure);
    matcher.markExposure(entry.id);
    const extras: Record<string, unknown> =
      typeof entry.extras === "object" && entry.extras !== null
        ? (entry.extras as Record<string, unknown>)
        : {};
    extras.exposureCount = nextExposure;
    entry.extras = extras;
    knownGroups.add(readCandidateGroup(candidate ?? undefined));
  });

  const metrics = {
    exposureGini: Number(computeExposureGini(exposureCounts).toFixed(4)),
    groupCoverage: Number(computeGroupCoverage().toFixed(4))
  };
  return { slate: reRanked, metrics };
}

function computeGroupExposureTotals(): Map<string, number> {
  const totals = new Map<string, number>();
  for (const [id, count] of exposureCounts.entries()) {
    if (!count) continue;
    const candidate = candidateRegistry.get(id);
    const group = readCandidateGroup(candidate ?? undefined);
    totals.set(group, (totals.get(group) ?? 0) + count);
  }
  return totals;
}

function computeExposureGini(exposures: Map<string, number>): number {
  const values = Array.from(exposures.values()).filter((value) => value > 0).sort((a, b) => a - b);
  if (!values.length) return 0;
  const n = values.length;
  const sum = values.reduce((acc, value) => acc + value, 0);
  if (sum === 0) return 0;
  let cumulative = 0;
  for (let index = 0; index < n; index += 1) {
    cumulative += (index + 1) * values[index];
  }
  const gini = (2 * cumulative) / (n * sum) - (n + 1) / n;
  return Number.isFinite(gini) ? gini : 0;
}

function computeGroupCoverage(): number {
  if (!exposureCounts.size) return 0;
  const served = new Set<string>();
  for (const [id, count] of exposureCounts.entries()) {
    if (count <= 0) continue;
    const candidate = candidateRegistry.get(id);
    served.add(readCandidateGroup(candidate ?? undefined));
  }
  const denominator = knownGroups.size || served.size || 1;
  return served.size / denominator;
}

function collectCandidateTags(candidate: Candidate): string[] | undefined {
  const tags: string[] = [];
  const candidateTags = candidate.attributes?.tags;
  if (Array.isArray(candidateTags)) {
    candidateTags.forEach((tagItem: unknown) => {
      if (typeof tagItem === "string" && tagItem.trim().length) {
        tags.push(tagItem.trim().toLowerCase());
      } else if (tagItem != null) {
        const coerced = String(tagItem).trim().toLowerCase();
        if (coerced.length) {
          tags.push(coerced);
        }
      }
    });
  }
  const summary = typeof candidate.summary === "string" ? candidate.summary : "";
  if (summary) {
    summary
      .split(/[,.;]+/)
      .map((segment: string) => segment.trim().toLowerCase())
      .filter((segment: string) => segment.length && segment.length <= 24)
      .forEach((segment: string) => tags.push(segment));
  }
  return tags.length ? Array.from(new Set(tags)).slice(0, 12) : undefined;
}

function readSmokingPreference(state: ProfileState): "never" | "social" | "regular" | "open" | undefined {
  const dealbreakers = state.hardConstraints.dealbreakers ?? {};
  const value = dealbreakers["lifestyle.smoking"];
  if (value === "no" || value === "never") return "never";
  if (value === "social") return "social";
  if (value === "regular") return "regular";
  return undefined;
}

function readCandidateSmoking(candidate?: Candidate | null): "never" | "social" | "regular" | "open" | undefined {
  if (!candidate) return undefined;
  const smoking = (candidate.lifestyle?.["smoking"] ?? candidate.attributes?.["lifestyle.smoking"]) as string | undefined;
  if (!smoking) return undefined;
  const normalized = smoking.toLowerCase();
  if (normalized.includes("never") || normalized.includes("non")) return "never";
  if (normalized.includes("social") || normalized.includes("casual")) return "social";
  if (normalized.includes("daily") || normalized.includes("regular")) return "regular";
  return "open";
}

function readCandidateGroup(candidate?: Candidate | null): string {
  if (!candidate) return "unknown";
  const attributeGroup = candidate.attributes?.group;
  if (typeof attributeGroup === "string" && attributeGroup.trim().length) {
    return attributeGroup.trim().toLowerCase();
  }
  if (candidate.traits && typeof candidate.traits["group"] === "string") {
    return String(candidate.traits["group"]).toLowerCase();
  }
  return "primary";
}

function buildFallbackReasons(candidate: Candidate): string[] {
  const reasons: string[] = [];
  if (candidate.summary) {
    reasons.push(candidate.summary.slice(0, 80));
  }
  if (candidate.lifestyle?.["smoking"] === "no") {
    reasons.push("Non-smoker aligned with stated preference");
  }
  if (candidate.distanceKm != null) {
    const miles = Math.round(candidate.distanceKm * KM_TO_MILES);
    reasons.push(`Approximately ${miles} miles away`);
  }
  return reasons.slice(0, 3);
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



