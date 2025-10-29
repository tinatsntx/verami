/**
 * Environment Variables:
 * - CONCIERGE_STATE_SECRET: HMAC secret for encoding the profiler state token.
 * - CONCIERGE_DEBUG: Set to "1" to enable additional profiler debug logging.
 * - PROFILER_ENABLED: Set to "false" to disable profiler interactions.
 */
import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';

import {
  CONFIDENCE_TARGET,
  MAX_QUESTIONS,
  applyAnswer,
  applySlateSelection,
  initFromForm,
  InMemoryTwoTowerIndex,
  proposeNextTurn,
  questionBank,
  type Answer,
  type Candidate,
  type ProfileState,
  type ProfilerRuntime,
  type Question
} from '@duet/conversational-profiler';
import { formatDistance } from '@duet/conversational-profiler/dist/dialogueManager';

import { CANDIDATES as LEGACY_CANDIDATES } from '../data/candidates';

const DEBUG_ENABLED = process.env.CONCIERGE_DEBUG === '1';
const PROFILER_ENABLED = process.env.PROFILER_ENABLED !== 'false';
const STATE_SECRET = process.env.CONCIERGE_STATE_SECRET ?? 'dev-only-insecure';
const TOKEN_TTL_SECONDS = 60 * 60 * 2;
const NODE_ENV = process.env.NODE_ENV ?? 'development';
const SHOULD_SEED_FALLBACK = process.env.PROFILER_SEED_FALLBACK !== '0';
const MIN_QUESTIONS_FOR_SUBMIT = 4;
const TERMINAL_STOP_REASONS: ReadonlySet<string> = new Set([
  'confidence_target_met',
  'confidence_target_met_low_slate',
  'low_information_gain',
  'question_limit_reached'
]);
const SOFT_STOP_REASONS: ReadonlySet<string> = new Set(['no_candidates']);

type RuntimeWithAdHoc = ProfilerRuntime & { adHocQuestions?: Record<string, Question> };

type QuestionDefinition = (typeof questionBank)[number];

const questionMap = new Map<string, QuestionDefinition>(
  questionBank.map((question: QuestionDefinition) => [question.id, question] as const)
);

const index = new InMemoryTwoTowerIndex();
const candidateRegistry = new Map<string, Candidate>();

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
  const raw = meta['stopReason'];
  return typeof raw === 'string' ? raw : null;
}

function registerCandidate(candidate: Candidate) {
  candidateRegistry.set(candidate.id, candidate);
  index.addProfile(candidate);
}

let fallbackSeeded = false;

function seedFallbackCandidates(reason: string) {
  if (fallbackSeeded || !SHOULD_SEED_FALLBACK) {
    return;
  }
  LEGACY_CANDIDATES.forEach((candidate, order) => {
    const mapped = mapCandidate(candidate);
    registerCandidate(mapped);
  });
  fallbackSeeded = true;
  console.info('[concierge-profiler] seeded in-memory candidate index:', candidateRegistry.size, `(reason: ${reason})`);
}

if (SHOULD_SEED_FALLBACK) {
  seedFallbackCandidates('startup');
} else {
  console.info('[concierge-profiler] waiting for external candidate source');
}

const answerSchema = z.discriminatedUnion('kind', [
  z.object({
    id: z.string().min(1),
    kind: z.literal('single'),
    choice: z.string().min(1)
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('bestworst'),
    most: z.string().min(1),
    least: z.string().min(1)
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('triad'),
    choice: z.enum(['A', 'B', 'C'])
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

conciergeProfilerRouter.get('/ping', (_req, res) => {
  res.json({ ok: PROFILER_ENABLED, route: 'profiler' });
});

conciergeProfilerRouter.post('/turn', async (req, res) => {
  if (!PROFILER_ENABLED) {
    res.status(503).json({ error: 'profiler_disabled' });
    return;
  }
  try {
    const parsed = turnSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_request', details: parsed.error.flatten() });
      return;
    }

    const { sessionId, formData, stateToken, answer, slatePick, skipQuestionId } = parsed.data;

    if (!candidateRegistry.size && SHOULD_SEED_FALLBACK) {
      seedFallbackCandidates('runtime');
    }
    const metrics = ensureSessionMetrics(sessionId);

    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) {
      res.status(400).json({ error: 'invalid_session' });
      return;
    }

    let previousState: ProfileState | null = null;

    if (stateToken) {
      const decoded = decodeState(stateToken);
      if (!decoded.ok) {
        res.status(decoded.error === 'expired' ? 401 : 400).json({ error: decoded.error });
        return;
      }
      previousState = decoded.state;
    }

    if (!previousState) {
      if (!formData || typeof formData !== 'object') {
        res.status(400).json({ error: 'missing_form_data' });
        return;
      }
      try {
        previousState = initFromForm(formData);
      } catch (error) {
        console.error('[concierge-profiler] init error', error);
        res.status(400).json({ error: 'invalid_form_data' });
        return;
      }
    }

    if (!previousState) {
      res.status(500).json({ error: 'state_init_failed' });
      return;
    }

    const normalizedAnswer = answer ? buildAnswerPayload(answer) : null;
    if (answer && !normalizedAnswer) {
      res.status(400).json({ error: 'invalid_answer' });
      return;
    }

    const appliedState = (() => {
      if (normalizedAnswer) {
        metrics.turns += 1;
        if (normalizedAnswer.question.kind === 'triad') {
          metrics.triadQuestions += 1;
        }
        try {
          return applyAnswer(previousState!, normalizedAnswer);
        } catch (error) {
          console.error('[concierge-profiler] apply answer error', error);
          return previousState!;
        }
      }
      if (slatePick) {
        const candidate = candidateRegistry.get(slatePick);
        if (!candidate) {
          console.warn('[concierge-profiler] unknown slate pick', slatePick);
          return previousState!;
        }
        metrics.turns += 1;
        try {
          return applySlateSelection(previousState!, candidate);
        } catch (error) {
          console.error('[concierge-profiler] apply slate pick error', error);
          return previousState!;
        }
      }
      if (skipQuestionId) {
        metrics.turns += 1;
        if (!previousState!.askedQuestions.includes(skipQuestionId)) {
          const runtime: RuntimeWithAdHoc = { ...(previousState!.runtime ?? {}) } as RuntimeWithAdHoc;
          if (runtime.adHocQuestions) {
            const { [skipQuestionId]: _removed, ...rest } = runtime.adHocQuestions;
            runtime.adHocQuestions = Object.keys(rest).length ? rest : undefined;
          }
          return {
            ...previousState!,
            askedQuestions: [...previousState!.askedQuestions, skipQuestionId],
            runtime
          };
        }
        return previousState!;
      }
      return previousState!;
    })();

    const proposal = proposeNextTurn(appliedState, index);
    const confidence =
      typeof proposal.meta?.confidence === 'number' ? proposal.meta.confidence : proposal.meta?.confidence ?? 0;
    const askedIds = appliedState.askedQuestions;
  const statsFromProposal = ((proposal.meta?.stats ?? {}) as Record<string, unknown>) ?? {};
  const fallbackTop =
    proposal.slate && proposal.slate[0] && typeof proposal.slate[0].score === 'number' ? proposal.slate[0].score : 0;
  const rawTopReciprocal =
    typeof statsFromProposal.topReciprocal === 'number' ? statsFromProposal.topReciprocal : fallbackTop;
  const summarizedTop = Number.isFinite(rawTopReciprocal) ? Number(rawTopReciprocal.toFixed(3)) : 0;

    const stopReason = readStopReason(proposal.meta);
    const terminalStop = stopReason ? TERMINAL_STOP_REASONS.has(stopReason) : false;
    const softStop = stopReason ? SOFT_STOP_REASONS.has(stopReason) : false;

    const payloadQuestion = proposal.question ? serializeQuestion(proposal.question, appliedState) : null;
    const payloadSlate = proposal.slate ?? null;
    if (!metrics.firstSlateTurn && payloadSlate && payloadSlate.length > 0) {
      metrics.firstSlateTurn = (metrics.turns || 0) + 1;
    }

    const flowClosed =
      Boolean(proposal.meta?.flowClosed) ||
      terminalStop ||
      softStop ||
      confidence >= CONFIDENCE_TARGET ||
      askedIds.length >= MAX_QUESTIONS;

    const issuedAt = Math.floor(Date.now() / 1000);
    const stateTokenNext = encodeState(appliedState, issuedAt);
    const stateTokenExpiresAt = issuedAt + TOKEN_TTL_SECONDS;

    const meta: Record<string, unknown> = {
      ...(proposal.meta ?? {}),
      confidence,
      askedQuestions: askedIds.length,
      stopReason: stopReason ?? null,
      stateTokenIssuedAt: issuedAt,
      stateTokenExpiresAt,
      stats: {
        ...statsFromProposal,
        askedQuestions: askedIds.length,
        turns: metrics.turns,
        triadQuestions: metrics.triadQuestions,
        firstSlateTurn: metrics.firstSlateTurn ?? null,
        topReciprocal: summarizedTop
      }
    };

    if (flowClosed) {
      meta.flowClosed = true;
    } else if ('flowClosed' in meta && meta.flowClosed !== true) {
      delete meta.flowClosed;
    }

    const existingNextAction = typeof meta.nextAction === 'string' ? (meta.nextAction as string) : undefined;
    if (flowClosed && terminalStop && askedIds.length >= MIN_QUESTIONS_FOR_SUBMIT && !existingNextAction) {
      meta.nextAction = 'submit';
    } else if (!flowClosed && existingNextAction === 'submit') {
      delete meta.nextAction;
    }

    const responsePayload = {
      message: proposal.message ?? '',
      question: flowClosed ? null : payloadQuestion,
      slate: flowClosed ? null : payloadSlate,
      stateToken: flowClosed ? null : stateTokenNext,
      meta
    };

    const printableTop = Number.isFinite(summarizedTop) ? summarizedTop.toFixed(3) : 'n/a';
    console.info(
      `[concierge-profiler] turn summary session=${sessionId} stop=${stopReason ?? 'none'} confidence=${confidence.toFixed(
        3
      )} top=${printableTop} asked=${askedIds.length} flowClosed=${flowClosed}`
    );

    if (DEBUG_ENABLED) {
      console.info('[concierge-profiler] response payload preview', {
        sessionId,
        questionId: payloadQuestion?.id ?? null,
        slateSize: payloadSlate?.length ?? 0,
        confidence,
        flowClosed,
        stopReason
      });
    }

    res.json(responsePayload);
  } catch (error) {
    console.error('[concierge-profiler] turn error', error);
    res.status(500).json({ error: 'turn_failed' });
  }
});

function mapCandidate(candidate: {
  id: string;
  name: string;
  age: number;
  distance_km: number;
  lifestyle: { smoking: string; drinking: string };
  tags: string[];
}): Candidate {
  return {
    id: candidate.id,
    displayName: candidate.name,
    summary: `${candidate.age} \\u00B7 ${formatDistance(candidate.distance_km)}`,
    age: candidate.age,
    photoUrl: `https://dummyimage.com/240x320/eff1f5/1f2937&text=${encodeURIComponent(candidate.name)}`,
    distanceKm: candidate.distance_km,
    lifestyle: {
      smoking: candidate.lifestyle.smoking,
      drinking: candidate.lifestyle.drinking
    },
    traits: { tags: candidate.tags },
    attributes: candidate.tags.reduce<Record<string, number>>((acc, tag) => {
      acc[`tag_${tag.replace(/\s+/g, '_').toLowerCase()}`] = 1;
      return acc;
    }, {}),
    embedding: generateEmbedding(candidate.id),
    attractivenessWeights: [
      {
        feature: 'lifestyle.outdoorsy',
        weight: candidate.tags.includes('hiking') ? 0.8 : 0.4,
        confidence: 0.6
      },
      {
        feature: 'values.pet_flexible',
        weight: candidate.tags.includes('pets') ? 0.7 : 0.3,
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

type DecodeStateResult = { ok: true; state: ProfileState } | { ok: false; error: 'expired' | 'invalid' };

function encodeState(state: ProfileState, issuedAtSeconds = Math.floor(Date.now() / 1000)): string {
  const envelope: StateTokenEnvelope = {
    state,
    iat: issuedAtSeconds,
    exp: issuedAtSeconds + TOKEN_TTL_SECONDS
  };
  const payloadJson = JSON.stringify(envelope);
  const payload = Buffer.from(payloadJson, 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', STATE_SECRET).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function decodeState(token: string, nowSeconds = Math.floor(Date.now() / 1000)): DecodeStateResult {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return { ok: false, error: 'invalid' };
  }
  const [payload, signature] = parts;

  try {
    const expectedBuffer = crypto.createHmac('sha256', STATE_SECRET).update(payload).digest();
    const providedBuffer = Buffer.from(signature, 'base64url');
    if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
      return { ok: false, error: 'invalid' };
    }
  } catch {
    return { ok: false, error: 'invalid' };
  }

  try {
    const envelopeJson = Buffer.from(payload, 'base64url').toString('utf8');
    const parsed = JSON.parse(envelopeJson) as Partial<StateTokenEnvelope>;
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.state !== 'object' ||
      parsed.state === null
    ) {
      return { ok: false, error: 'invalid' };
    }
    if (parsed.exp <= nowSeconds) {
      return { ok: false, error: 'expired' };
    }
    if (parsed.iat > nowSeconds + 300) {
      return { ok: false, error: 'invalid' };
    }
    return { ok: true, state: parsed.state as ProfileState };
  } catch {
    return { ok: false, error: 'invalid' };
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

  if (question.kind === 'triad') {
    if (question.cards && question.cards.length) {
      return { ...base, cards: question.cards };
    }
    const preview = index.query(state.latentVector, 3).map((candidate: Candidate) => ({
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

type RawAnswer = z.infer<typeof answerSchema>;

function buildAnswerPayload(raw: RawAnswer): Answer | null {
  const question = questionMap.get(raw.id);
  if (!question) {
    return null;
  }
  switch (raw.kind) {
    case 'single':
      return { question, choice: raw.choice };
    case 'bestworst':
      return { question, best: raw.most, worst: raw.least };
    case 'triad':
      return { question, choice: raw.choice };
    default:
      return null;
  }
}

