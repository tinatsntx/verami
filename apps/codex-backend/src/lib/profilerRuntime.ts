import { inferTraits } from '@duet/trait-engine';
import { pickNextQuestion, defaultTopN, calibrationConfidence, type Traits } from '@duet/conversational-profiler';
import { rerankWithFairness, defaultGroupKey, globalExposureStore, type FairnessMetrics } from '@duet/reciprocal-matcher';

type Candidate = {
  id: string;
  profileText: string;
  metadata: {
    distanceMiles?: number;
    age?: number;
    smoking?: string;
    [key: string]: any;
  };
};

export interface TurnInput {
  evidence: {
    intake?: Record<string, any>;
    freeText?: string[];
    calibration?: Record<string, any>;
    conciergeMessageIds?: string[];
  };
  askedQuestions: string[];
  candidatePool: Candidate[];
  targetConfidence: number;
  K: number;
}

export interface TurnOutput {
  traits: Traits;
  insights: string[];
  meta: {
    confidence: number;
    topReciprocal: number;
    infoGain: number;
    askedQuestions: string[];
    stopReason?: 'confidence_target_met' | 'low_information_gain' | 'question_limit_reached';
    flowClosed: boolean;
    fairness: FairnessMetrics;
  };
  slates: Array<{
    id: string;
    score: number;
    reasons: string[];
    extras: { distanceMiles?: number };
  }>;
  nextQuestionId: string | null;
}

type RankedEntry = {
  id: string;
  score: {
    reciprocal: number;
    reasons?: string[];
  };
};

function resolveTopN(): (traits: Traits, candidates: Candidate[], K: number) => RankedEntry[] {
  try {
    
    const matcher = require('@duet/reciprocal-matcher');
    if (matcher?.topN) {
      return matcher.topN as (traits: Traits, candidates: Candidate[], K: number) => RankedEntry[];
    }
  } catch {
    // fall through to deterministic fallback
  }
  return (traits: Traits, candidates: Candidate[], K: number) =>
    defaultTopN(traits, candidates, K).map((entry) => ({
      id: entry.id,
      score: { reciprocal: entry.score.reciprocal, reasons: [] as string[] }
    }));
}

function fallbackReasons(traits: Traits, candidate: Candidate | undefined): string[] {
  const reasons: string[] = [];
  const distance = candidate?.metadata?.distanceMiles;
  const max = Number(traits?.distance_flex?.value ?? 25);
  if (typeof distance === 'number') {
    if (distance <= max) {
      reasons.push(`Close by (~${Math.round(distance)} miles)`);
    } else {
      reasons.push(`Within ~${Math.round(distance)} miles (you prefer up to ${max})`);
    }
  }
  const smokingPref = String(traits?.smoking?.value ?? 'any');
  if (smokingPref === 'no' && candidate?.metadata?.smoking === 'no') {
    reasons.push('Non-smoker match');
  }
  return reasons.length ? reasons : ['Good overall compatibility'];
}

export interface RunProfilerOptions {
  enableFairness?: boolean;
  fairnessParams?: {
    gamma?: number;
    exposureCap?: number;
    penaltyPerExposure?: number;
  };
}

export function runProfilerTurn(input: TurnInput, options?: RunProfilerOptions): TurnOutput {
  const useLLM = process.env.TRAIT_ENGINE_USE_LLM === '1';
  const { traits, insights } = inferTraits(input.evidence, { useLLM });
  const userTraits = traits as Traits;

  const topN = resolveTopN();
  const ranked = topN(userTraits, input.candidatePool, input.K);
  const prelim = ranked.map((entry) => ({
    id: entry.id,
    relevance: Number(entry.score?.reciprocal ?? 0)
  }));

  const fairnessEnabled = Boolean(options?.enableFairness);
  const fairnessParams = options?.fairnessParams ?? {};
  let fairnessResult: { ranked: typeof prelim; metrics: FairnessMetrics } = {
    ranked: prelim,
    metrics: {
      exposure_gini: 0,
      group_coverage: 0,
      per_group: {},
      total_selected: prelim.length
    }
  };

  if (fairnessEnabled) {
    fairnessResult = rerankWithFairness(
      prelim,
      input.candidatePool as unknown as Array<{ id: string; metadata: Record<string, unknown> }>,
      input.K,
      globalExposureStore,
      {
        gamma: fairnessParams.gamma,
        exposureCap: fairnessParams.exposureCap,
        penaltyPerExposure: fairnessParams.penaltyPerExposure,
        groupKey: defaultGroupKey
      }
    );
  }

  const rankedById = new Map(ranked.map((entry) => [entry.id, entry]));
  const reordered = fairnessResult.ranked
    .map((scoredEntry) => rankedById.get(scoredEntry.id))
    .filter((entry): entry is RankedEntry => Boolean(entry));
  const rankedFair = reordered.length ? reordered : ranked;
  const topScore = rankedFair[0]?.score?.reciprocal ?? 0;
  const minQuestionsRaw = Number(process.env.MIN_QUESTIONS_BEFORE_STOP ?? '2');
  const minQuestionsBeforeStop = Math.max(0, Number.isFinite(minQuestionsRaw) ? minQuestionsRaw : 2);

  const eig = pickNextQuestion(
    {
      askedQuestions: input.askedQuestions || [],
      candidatePool: input.candidatePool,
      userTraits: userTraits,
      targetConfidence: input.targetConfidence,
      K: input.K
    },
    { eps: Number(process.env.EIG_EPS ?? 0.01), minQuestionsBeforeStop },
    { topN }
  );

  const askedCount = input.askedQuestions?.length ?? 0;
  const confidence = calibrationConfidence(userTraits);
  const stopByConfidence = confidence >= input.targetConfidence && askedCount >= minQuestionsBeforeStop;
  const stopByLowGain =
    eig.stop && eig.stopReason === 'low_information_gain' && askedCount >= minQuestionsBeforeStop;
  const stopByLimit = eig.stop && eig.stopReason === 'question_limit_reached';
  const flowClosed = Boolean(stopByConfidence || stopByLowGain || stopByLimit);

  const slates = rankedFair.map((entry) => {
    const candidate = input.candidatePool.find((c) => c.id === entry.id);
    const reasons =
      entry.score?.reasons && entry.score.reasons.length
        ? entry.score.reasons
        : fallbackReasons(userTraits, candidate);
    return {
      id: entry.id,
      score: Number(entry.score?.reciprocal ?? 0),
      reasons,
      extras: { distanceMiles: candidate?.metadata?.distanceMiles }
    };
  });

  return {
    traits: userTraits,
    insights,
    meta: {
      confidence,
      topReciprocal: Number(topScore),
      infoGain: Number(eig.expectedLift ?? 0),
      askedQuestions: input.askedQuestions || [],
      stopReason: eig.stop ? eig.stopReason : undefined,
      flowClosed,
      fairness: fairnessResult.metrics
    },
    slates,
    nextQuestionId: flowClosed ? null : eig.id
  };
}

