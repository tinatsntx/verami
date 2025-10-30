/* eslint-disable @typescript-eslint/no-explicit-any */
import { inferTraits } from '@duet/trait-engine';
import { pickNextQuestion, defaultTopN, type Traits } from '@duet/conversational-profiler';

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
    // eslint-disable-next-line @typescript-eslint/no-var-requires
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

function meanConfidence(traits: Traits): number {
  const values = Object.values(traits ?? {});
  if (!values.length) return 0;
  return (
    values.reduce((total, trait) => total + (trait?.confidence ?? 0), 0) / values.length
  );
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

export function runProfilerTurn(input: TurnInput): TurnOutput {
  const useLLM = process.env.TRAIT_ENGINE_USE_LLM === '1';
  const { traits, insights } = inferTraits(input.evidence, { useLLM });
  const userTraits = traits as Traits;

  const topN = resolveTopN();
  const ranked = topN(userTraits, input.candidatePool, input.K);
  const topScore = ranked[0]?.score?.reciprocal ?? 0;

  const eig = pickNextQuestion(
    {
      askedQuestions: input.askedQuestions || [],
      candidatePool: input.candidatePool,
      userTraits: userTraits,
      targetConfidence: input.targetConfidence,
      K: input.K
    },
    { eps: Number(process.env.EIG_EPS ?? 0.01) },
    { topN }
  );

  const confidence = meanConfidence(userTraits);
  const flowClosed = Boolean(eig.stop || confidence >= input.targetConfidence);

  const slates = ranked.map((entry) => {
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
      flowClosed
    },
    slates,
    nextQuestionId: eig.stop ? null : eig.id
  };
}
