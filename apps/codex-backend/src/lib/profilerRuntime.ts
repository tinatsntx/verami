import { inferTraits } from '@duet/trait-engine';
import { pickNextQuestion, defaultTopN, calibrationConfidence, type Traits } from '@duet/conversational-profiler';
import { rerankWithFairness, defaultGroupKey, globalExposureStore, type FairnessMetrics } from '@duet/reciprocal-matcher';
import { scoreRisk, type Risk } from '@duet/anti-abuse';
import { createPipelineLogger, type PipelineContext } from './pipelineDiagnostics';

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

const SCENARIO_IDS = new Set<string>([
  'weekend_tempo',
  'first_meet_style',
  'comm_cadence',
  'conflict_style',
  'planning_preference',
  'stability_vs_excitement',
  'chronotype',
  'social_energy',
  'pet_friendly',
  'budget_comfort'
]);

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
  meta?: {
    sensitiveConsent?: boolean;
  };
}

type TraitInferenceMeta = {
  meta?: {
    sdsScore?: number;
    anchoring?: { used?: boolean };
    sensitive?: { consent?: boolean };
  };
};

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
    stealthAsked?: number;
    fairness: FairnessMetrics;
    sensitive?: { consent?: boolean };
    bias?: { sdsScore?: number; anchoringUsed?: boolean };
    risk?: { score: number; reasons: string[]; actions: string[] };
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

function buildRiskEvidence(evidence: TurnInput['evidence']) {
  const intake = evidence?.intake ?? {};
  const freeText = Array.isArray(evidence?.freeText) ? evidence.freeText : [];
  const firstMsg = freeText[0];
  const lastMsg = freeText[freeText.length - 1];
  const createdAt = typeof intake.createdAt === 'number' && Number.isFinite(intake.createdAt)
    ? intake.createdAt
    : Date.now();
  const photos = Array.isArray(intake.photos) ? intake.photos.length : Number(intake.photoCount ?? intake.mediaCount ?? 0);
  return {
    account: {
      id: String(intake.userId ?? intake.email ?? intake.accountId ?? 'anonymous'),
      createdAt,
      emailDomain: typeof intake.email === 'string' && intake.email.includes('@') ? intake.email.split('@')[1] : undefined,
      phoneRegion: intake.phoneRegion
    },
    profile: {
      hasFace: intake.hasFace ?? photos > 0,
      faceMatchOK: intake.faceMatchOK,
      livenessOK: intake.livenessOK,
      images: photos
    },
    network: {
      ipCountry: intake.ipCountry,
      lastCountries: Array.isArray(intake.lastCountries) ? intake.lastCountries : [],
      deviceId: intake.deviceId,
      devicesSeen: intake.devicesSeen
    },
    behavior: {
      likeRate: intake.likeRate,
      msgRate: intake.msgRate,
      linkRate: intake.linkRate,
      replyRate: intake.replyRate,
      velocity: intake.velocity
    },
    text: {
      firstMsg,
      lastMsg,
      containsCryptoTerms: /crypto|bitcoin/i.test(`${firstMsg ?? ''} ${lastMsg ?? ''}`),
      moneyAsk: Boolean(intake.moneyAsk),
      externalLink: Boolean(intake.externalLink)
    },
    graph: {
      outDegree: intake.outDegree,
      inDegree: intake.inDegree,
      triads: intake.triads
    }
  };
}

export interface RunProfilerOptions {
  enableFairness?: boolean;
  fairnessParams?: {
    gamma?: number;
    exposureCap?: number;
    penaltyPerExposure?: number;
  };
  diagnostics?: PipelineContext;
}

export function runProfilerTurn(input: TurnInput, options?: RunProfilerOptions): TurnOutput {
  const diagnostics = options?.diagnostics ? createPipelineLogger(options.diagnostics) : null;

  const useLLM = process.env.TRAIT_ENGINE_USE_LLM === '1';
  const sensitiveConsent = Boolean(input.meta?.sensitiveConsent);
  diagnostics?.emit({ svc: 'trait', stage: 'load', payload: input.evidence });
  const inference = diagnostics
    ? (diagnostics.measure(
        { svc: 'trait', stage: 'derive', payload: input.evidence },
        () =>
          inferTraits(
            input.evidence,
            { useLLM, sensitiveConsent } as Parameters<typeof inferTraits>[1]
          )
      ) as ReturnType<typeof inferTraits> & TraitInferenceMeta)
    : (inferTraits(
        input.evidence,
        { useLLM, sensitiveConsent } as Parameters<typeof inferTraits>[1]
      ) as ReturnType<typeof inferTraits> & TraitInferenceMeta);
  diagnostics?.emit({ svc: 'trait', stage: 'write', payload: inference.traits });
  diagnostics?.emit({
    svc: 'trait',
    stage: 'publish',
    payload: { traits: inference.traits, insights: inference.insights, summary: inference.summary ?? null }
  });
  const userTraits = inference.traits as Traits;

  const riskEnabled = (process.env.RISK_ENABLE ?? '1') !== '0';
  const risk = riskEnabled ? scoreRisk(buildRiskEvidence(input.evidence)) : { score: 0, reasons: [], actions: [] };
  const riskActions = new Set(risk.actions ?? []);

  const topN = resolveTopN();
  let candidatePool = input.candidatePool;
  if (riskActions.has('shadowban')) {
    candidatePool = [];
  }
  diagnostics?.emit({
    svc: 'matcher',
    stage: 'fetch_candidates',
    qDepth: candidatePool.length,
    payload: candidatePool
  });
  const asked = Array.isArray(input.askedQuestions) ? input.askedQuestions : [];
  const ranked = diagnostics
    ? (diagnostics.measure(
        { svc: 'matcher', stage: 'score', qDepth: candidatePool.length, payload: userTraits },
        () => topN(userTraits, candidatePool, input.K)
      ) as RankedEntry[])
    : topN(userTraits, candidatePool, input.K);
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
    fairnessResult = diagnostics
      ? (diagnostics.measure(
          { svc: 'matcher', stage: 'filter', qDepth: candidatePool.length, payload: prelim },
          () =>
            rerankWithFairness(
              prelim,
              candidatePool as unknown as Array<{ id: string; metadata: Record<string, unknown> }>,
              input.K,
              globalExposureStore,
              {
                gamma: fairnessParams.gamma,
                exposureCap: fairnessParams.exposureCap,
                penaltyPerExposure: fairnessParams.penaltyPerExposure,
                groupKey: defaultGroupKey
              }
            )
        ) as { ranked: typeof prelim; metrics: FairnessMetrics })
      : rerankWithFairness(
          prelim,
          candidatePool as unknown as Array<{ id: string; metadata: Record<string, unknown> }>,
          input.K,
          globalExposureStore,
          {
            gamma: fairnessParams.gamma,
            exposureCap: fairnessParams.exposureCap,
            penaltyPerExposure: fairnessParams.penaltyPerExposure,
            groupKey: defaultGroupKey
          }
        );
  } else {
    diagnostics?.emit({
      svc: 'matcher',
      stage: 'filter',
      qDepth: candidatePool.length,
      payload: prelim
    });
  }

  const rankedById = new Map(ranked.map((entry) => [entry.id, entry]));
  const reordered = fairnessResult.ranked
    .map((scoredEntry) => rankedById.get(scoredEntry.id))
    .filter((entry): entry is RankedEntry => Boolean(entry));
  const rankedFair = reordered.length ? reordered : ranked;
  const topScore = rankedFair[0]?.score?.reciprocal ?? 0;
  diagnostics?.emit({
    svc: 'matcher',
    stage: 'topk',
    qDepth: Math.min(input.K, rankedFair.length),
    payload: rankedFair.slice(0, input.K)
  });

  const stateForEig: Parameters<typeof pickNextQuestion>[0] = {
    askedQuestions: asked,
    candidatePool,
    userTraits,
    targetConfidence: input.targetConfidence,
    K: input.K
  };
  (stateForEig as any).sensitiveConsent = sensitiveConsent;
  const eig = pickNextQuestion(
    stateForEig,
    { eps: Number(process.env.EIG_EPS ?? 0.01) },
    { topN }
  );

  const confidence = calibrationConfidence(userTraits);
  const allowedStops = new Set([
    'confidence_target_met',
    'low_information_gain',
    'question_limit_reached'
  ]);
  const MIN_STEALTH = Number(process.env.MIN_STEALTH_QUESTIONS ?? 3);
  const askedStealth = asked.filter((id) => SCENARIO_IDS.has(id)).length;
  const target = Number(input.targetConfidence ?? process.env.TARGET_CONFIDENCE ?? 0.82);
  const canCloseByConfidence = confidence >= target;
  const metStealthArc = askedStealth >= MIN_STEALTH;

  let flowClosed = false;
  let stopReason = eig.stop ? eig.stopReason : undefined;

  if (canCloseByConfidence && metStealthArc) {
    flowClosed = true;
  } else if (eig.stop && metStealthArc && stopReason && allowedStops.has(stopReason)) {
    flowClosed = true;
  } else if (eig.stop && !metStealthArc) {
    flowClosed = false;
    stopReason = undefined;
  }

  const slates = rankedFair.map((entry) => {
    const candidate = candidatePool.find((c) => c.id === entry.id);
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

  const nextQuestionId = !flowClosed && !eig.stop ? eig.id : null;
  diagnostics?.emit({
    svc: 'matcher',
    stage: 'notify_ready',
    qDepth: slates.length,
    payload: { slates, nextQuestionId, flowClosed }
  });

  return {
    traits: userTraits,
    insights: inference.insights,
    meta: {
      confidence,
      topReciprocal: Number(topScore),
      infoGain: Number(eig.expectedLift ?? 0),
      askedQuestions: asked,
      stopReason,
      stealthAsked: askedStealth,
      flowClosed,
      fairness: fairnessResult.metrics,
      sensitive: inference.meta?.sensitive ?? { consent: sensitiveConsent },
      bias: {
        sdsScore: inference.meta?.sdsScore,
        anchoringUsed: Boolean(inference.meta?.anchoring?.used)
      },
      risk: { score: risk.score, reasons: risk.reasons ?? [], actions: risk.actions ?? [] }
    },
    slates,
    nextQuestionId
  };
}

