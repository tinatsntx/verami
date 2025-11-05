import { SENSITIVE_STEALTH } from "./questions_sensitive";
import { SCENARIOS, type Scenario } from "./stealth_bank";

export type Trait = { value: unknown; confidence: number };
export type Traits = Record<string, Trait>;
export interface Candidate { id: string; profileText: string; metadata: Record<string, unknown> }

export interface ActiveState {
  askedQuestions: string[];
  candidatePool: Candidate[];
  userTraits: Traits;
  targetConfidence: number; // e.g., 0.78
  K: number;                // e.g., 5
  maxQuestions?: number;    // optional override
  sensitiveConsent?: boolean;
}

export type StopReason =
  | "low_information_gain"
  | "confidence_target_met"
  | "question_limit_reached";

export interface NextQuestion {
  id: string;
  expectedLift: number;
  stop: boolean;
  stopReason?: StopReason;
  expectedEntropyReduction?: number;
}

type TraitDelta = {
  trait: string;
  setValue?: unknown;
  deltaValue?: number;
  deltaConfidence?: number;
};

export interface QuestionOption {
  id: string;
  label: string;
  prior: number; // option prior; sum to ~1 per question
  deltas: TraitDelta[];
}

export interface Question {
  id: string;
  options: QuestionOption[];
  when?: (traits: Traits) => boolean; // optional gating
}

// Safe env lookup without Node typings
function env(name: string, fallback?: string): string | undefined {
  const g: any = globalThis as any;
  return (g && g.process && g.process.env ? g.process.env[name] : fallback) as string | undefined;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const EPS = Number(env("EIG_EPS", "0.01"));

const sensitivePrefsEnabled = (): boolean =>
  ((globalThis as any)?.process?.env?.SENSITIVE_PREFS_ENABLED ?? "0") === "1";

const readNumber = (key: string, fallback: number) => {
  const raw = env(key, String(fallback));
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const getScenarioWeightMultiplier = () => readNumber("SCENARIO_WEIGHT_MULTIPLIER", 1);
const getMinStealthQuestions = () => readNumber("MIN_STEALTH_QUESTIONS", 0);
const getTargetConfidenceFallback = () => readNumber("TARGET_CONFIDENCE", 0.82);

export const CALIBRATION_KEYS = ['distance_flex','smoking','relationship_intent'] as const;
export const CALIBRATION_CONF_GATE = Number(
  (globalThis as any)?.process?.env?.CALIBRATION_CONF_GATE ?? 0.8
);

export function calibrationConfidence(traits: Traits): number {
  const vals = (CALIBRATION_KEYS as readonly string[])
    .map((key) => traits?.[key]?.confidence ?? 0)
    .filter((confidence) => confidence > 0);
  if (!vals.length) return 0;
  return vals.reduce((sum, confidence) => sum + confidence, 0) / vals.length;
}

function deepCloneTraits(t: Traits): Traits {
  const out: Traits = {};
  for (const k of Object.keys(t || {})) {
    const v = t[k] || { value: undefined, confidence: 0 };
    out[k] = { value: v.value, confidence: v.confidence ?? 0 };
  }
  return out;
}

function applyDeltas(base: Traits, deltas: TraitDelta[]): Traits {
  const t = deepCloneTraits(base);
  for (const d of deltas || []) {
    const cur = t[d.trait] ?? { value: undefined, confidence: 0 };
    let newVal = cur.value;
    if (typeof d.setValue !== "undefined") newVal = d.setValue;
    if (typeof d.deltaValue !== "undefined") {
      if (typeof newVal === "number") newVal = (Number(newVal) || 0) + d.deltaValue;
      else newVal = d.deltaValue;
    }
    const newConf = clamp01((cur.confidence ?? 0) + (d.deltaConfidence ?? 0));
    t[d.trait] = { value: newVal, confidence: newConf };
  }
  return t;
}

/** Minimal, deterministic question bank with option priors and trait deltas. */
export const QUESTION_BANK: Question[] = [
  {
    id: "distance_flex",
    when: (traits) => (traits?.distance_flex?.confidence ?? 0) < CALIBRATION_CONF_GATE,
    options: [
      { id: "very_close", label: "<=10 miles", prior: 0.3, deltas: [{ trait: "distance_flex", setValue: 10,  deltaConfidence: 0.15 }] },
      { id: "metro_area", label: "<=25 miles", prior: 0.4, deltas: [{ trait: "distance_flex", setValue: 25,  deltaConfidence: 0.20 }] },
      { id: "open_long",  label: "open to long distance", prior: 0.3, deltas: [{ trait: "distance_flex", setValue: 100, deltaConfidence: 0.25 }] },
    ],
  },
  {
    id: "smoking_pref",
    when: (traits) => (traits?.smoking?.confidence ?? 0) < CALIBRATION_CONF_GATE,
    options: [
      { id: "never",         label: "prefer non-smoker",    prior: 0.6, deltas: [{ trait: "smoking", setValue: "no",        deltaConfidence: 0.25 }] },
      { id: "sometimes_ok",  label: "occasionally is fine", prior: 0.3, deltas: [{ trait: "smoking", setValue: "sometimes", deltaConfidence: 0.15 }] },
      { id: "open",          label: "open either way",      prior: 0.1, deltas: [{ trait: "smoking", setValue: "any",       deltaConfidence: 0.10 }] },
    ],
  },
  {
    id: "relationship_intent",
    when: (traits) => (traits?.relationship_intent?.confidence ?? 0) < CALIBRATION_CONF_GATE,
    options: [
      { id: "serious", label: "relationship-oriented", prior: 0.5, deltas: [{ trait: "relationship_intent", setValue: "serious", deltaConfidence: 0.25 }] },
      { id: "casual",  label: "casual",                prior: 0.3, deltas: [{ trait: "relationship_intent", setValue: "casual",  deltaConfidence: 0.20 }] },
      { id: "unsure",  label: "unsure",                prior: 0.2, deltas: [{ trait: "relationship_intent", setValue: "unsure",  deltaConfidence: 0.10 }] },
    ],
  },
];

const scenarioMap = new Map<string, Scenario>(SCENARIOS.map((scenario) => [scenario.id, scenario]));
const scenarioIdSet = new Set<string>(SCENARIOS.map((scenario) => scenario.id));

const isScenarioId = (id: string) => scenarioIdSet.has(id);

function scenarioToQuestion(scenario: Scenario): Question {
  return {
    id: scenario.id,
    options: scenario.options.map((option) => ({
      id: option.id,
      label: option.id.replace(/_/g, " "),
      prior: option.prior,
      deltas: option.deltas
    }))
  };
}

function sensitiveQuestions(traits: Traits, asked: Set<string>) {
  return SENSITIVE_STEALTH.filter((question) => !asked.has(question.id) && question.when(traits)).map((question) => ({
    id: question.id,
    options: question.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      prior: opt.prior,
      deltas: opt.deltas
    }))
  }));
}

function availableQuestions(
  traits: Traits,
  asked: Set<string>,
  consent: boolean,
  confCal: number
) {
  const base = QUESTION_BANK.filter((q) => !asked.has(q.id) && (q.when ? q.when(traits) : true));
  const scenarios = SCENARIOS.filter((scenario) => !asked.has(scenario.id) && scenario.when(traits)).map(
    scenarioToQuestion
  );

  const gate = Number((globalThis as any)?.process?.env?.CALIBRATION_CONF_GATE ?? 0.8);
  let combined = [...base, ...scenarios];

  if (consent && sensitivePrefsEnabled() && confCal >= gate) {
    combined = [...combined, ...sensitiveQuestions(traits, asked)];
  }

  const seen = new Set<string>();
  return combined.filter((question) => {
    if (!question?.id) return false;
    if (seen.has(question.id)) return false;
    seen.add(question.id);
    return true;
  });
}

function nextScenarioQuestion(traits: Traits, asked: Set<string>): Question | null {
  const scenario = SCENARIOS.find((entry) => !asked.has(entry.id) && entry.when(traits));
  return scenario ? scenarioToQuestion(scenario) : null;
}

function entropy(xs: number[]): number {
  const sum = xs.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0) return 0;
  const probs = xs.map((x) => Math.max(0, x) / sum);
  return -probs.reduce((acc, p) => (p > 0 ? acc + p * Math.log(p) : acc), 0);
}

// Expected TopN signature (dependency injected)
export type TopN = (
  userTraits: Traits,
  candidates: Candidate[],
  K: number
) => { id: string; score: { reciprocal: number } }[];

/** Deterministic local TopN fallback (distance + smoking). */
export function defaultTopN(
  userTraits: Traits,
  candidates: Candidate[],
  K: number
) {
  const distFlex = Number(userTraits?.distance_flex?.value ?? 25);
  const smokingPref = userTraits?.smoking?.value ?? "any";

  const scored = (candidates || []).map((c) => {
    const d = Number(c?.metadata?.distanceMiles ?? 999);
    const base = 0.4;

    const distBoost = d <= distFlex ? 0.4 : Math.max(0, 0.4 - 0.004 * (d - distFlex));

    let smokeBoost = 0;
    if (smokingPref === "no") {
      smokeBoost = (c?.metadata?.smoking === "no") ? 0.25 : -0.15;
    } else if (smokingPref === "sometimes") {
      smokeBoost = (c?.metadata?.smoking !== "yes") ? 0.1 : -0.05;
    }

    const rec = clamp01(base + distBoost + smokeBoost);
    return { id: c.id, score: { reciprocal: rec } };
  }).sort((a, b) => b.score.reciprocal - a.score.reciprocal);

  return scored.slice(0, Math.max(0, K || 0));
}

function avgReciprocalAtK(
  userTraits: Traits,
  candidates: Candidate[],
  K: number,
  tn: TopN
): { avg: number; scores: number[] } {
  const top = tn(userTraits, candidates, K);
  const scores = top.map((x) => x.score?.reciprocal ?? 0);
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
  return { avg, scores };
}

/** Pick next question by Expected Top-K Reciprocal Lift; includes stop rules. */
export function pickNextQuestion(
  state: ActiveState,
  opts?: { eps?: number },
  deps?: { topN?: TopN }
): NextQuestion {
  const eps = typeof opts?.eps === "number" ? opts.eps! : EPS;
  const maxQ = state.maxQuestions ?? Number(env("PROFILER_MAX_QUESTIONS", "6"));
  const asked = new Set(state.askedQuestions ?? []);
  const askedScenarioCount = (state.askedQuestions ?? []).filter((id) => isScenarioId(id)).length;

  const conf = calibrationConfidence(state.userTraits || {});
  const targetConfidence =
    typeof state.targetConfidence === "number" ? state.targetConfidence : getTargetConfidenceFallback();

  const tn = deps?.topN ?? defaultTopN;
  const { avg: baseAvg, scores: baseScores } =
    avgReciprocalAtK(state.userTraits, state.candidatePool, state.K, tn);

  let best: { q: Question | null; expectedLift: number; expectedEntropyReduction: number; weighted: number } = {
    q: null,
    expectedLift: -Infinity,
    expectedEntropyReduction: 0,
    weighted: -Infinity
  };

  const available = availableQuestions(
    state.userTraits || {},
    asked,
    Boolean(state.sensitiveConsent),
    conf
  );

  if (asked.size >= maxQ) {
    return { id: "", expectedLift: 0, stop: true, stopReason: "question_limit_reached" };
  }

  const minStealth = getMinStealthQuestions();
  if (conf >= targetConfidence && askedScenarioCount < minStealth) {
    const scenarioCandidate =
      available.find((question) => isScenarioId(question.id)) ??
      nextScenarioQuestion(state.userTraits || {}, asked);
    if (scenarioCandidate) {
      return { id: scenarioCandidate.id, expectedLift: 0, stop: false };
    }
  }

  if (!available.length) {
    return { id: "", expectedLift: 0, stop: true, stopReason: "low_information_gain" };
  }

  if (conf >= targetConfidence) {
    return { id: "", expectedLift: 0, stop: true, stopReason: "confidence_target_met" };
  }

  const entBase = entropy(baseScores);
  const scenarioWeightBoost = getScenarioWeightMultiplier();

  for (const q of available) {
    let expLift = 0;
    let expEntropyReduction = 0;
    const priorSum = q.options.reduce((a, o) => a + (o.prior ?? 0), 0) || 1;

    for (const opt of q.options) {
      const p = (opt.prior ?? 0) / priorSum;
      const traitsPrime = applyDeltas(state.userTraits, opt.deltas || []);
      const { avg: altAvg, scores } =
        avgReciprocalAtK(traitsPrime, state.candidatePool, state.K, tn);

      const lift = Math.max(0, altAvg - baseAvg);
      const entAlt = entropy(scores);
      const entropyReduction = Math.max(0, entBase - entAlt);

      expLift += p * lift;
      expEntropyReduction += p * entropyReduction;
    }

    const scenarioEntry = scenarioMap.get(q.id);
    const scenarioWeight = scenarioEntry ? (scenarioEntry.weight ?? 1) * scenarioWeightBoost : 1;
    const weightedLift = scenarioEntry ? expLift * scenarioWeight : expLift;
    if (weightedLift > best.weighted) {
      best = { q, expectedLift: expLift, expectedEntropyReduction: expEntropyReduction, weighted: weightedLift };
    }
  }

  if (!best.q) {
    return {
      id: "",
      expectedLift: best.expectedLift === -Infinity ? 0 : best.expectedLift,
      stop: true,
      stopReason: "low_information_gain",
      expectedEntropyReduction: best.expectedEntropyReduction
    };
  }

  if (best.weighted < eps) {
    return {
      id: "",
      expectedLift: best.expectedLift,
      stop: true,
      stopReason: "low_information_gain",
      expectedEntropyReduction: best.expectedEntropyReduction
    };
  }

  return {
    id: best.q.id,
    expectedLift: best.expectedLift,
    stop: false,
    expectedEntropyReduction: best.expectedEntropyReduction
  };
}




