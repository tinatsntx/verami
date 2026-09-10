export const OPENAI_WORKLOADS = {
  intake: 'OPENAI_INTAKE_MODEL',
  concierge: 'OPENAI_CONCIERGE_MODEL',
  profile: 'OPENAI_PROFILE_MODEL',
  compatibility: 'OPENAI_COMPAT_MODEL',
  rerank: 'RERANK_MODEL',
  chemistry: 'CHEMISTRY_V2_MODEL',
  calendar: 'OPENAI_CALENDAR_MODEL',
  photos: 'OPENAI_PHOTOS_MODEL',
  openers: 'OPENAI_OPENERS_MODEL',
  explanations: 'OPENAI_EXPLANATIONS_MODEL',
} as const;

export type OpenAIWorkload = keyof typeof OPENAI_WORKLOADS;
export const ASTRA_MODEL = 'gpt-6-astra';
const isAstra = (model: string) => model === ASTRA_MODEL || model.startsWith(`${ASTRA_MODEL}-`);
const setting = (name: string) => process.env[name]?.trim() || undefined;

/** Read on each request so a workload switch and the global kill switch take effect together. */
export function resolveOpenAIModel(workload: OpenAIWorkload): string {
  const variable = OPENAI_WORKLOADS[workload];
  const global = setting('OPENAI_MODEL');
  const requested = setting(variable) || global || 'gpt-5.2';
  const enabled = ['1', 'true'].includes(
    (setting('OPENAI_ASTRA_ENABLED') || 'false').toLowerCase(),
  );
  const selected = (setting('OPENAI_ASTRA_WORKLOADS') || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (selected.some((value) => !Object.prototype.hasOwnProperty.call(OPENAI_WORKLOADS, value)))
    throw new Error('Invalid OPENAI_ASTRA_WORKLOADS');
  if (enabled && selected.includes(workload)) return ASTRA_MODEL;
  if (!isAstra(requested) || enabled) return requested;
  const baseline =
    setting(variable.replace(/_MODEL$/, '_BASELINE_MODEL')) ||
    setting('OPENAI_BASELINE_MODEL') ||
    (global && !isAstra(global) ? global : 'gpt-5.2');
  if (isAstra(baseline)) throw new Error('Astra rollback model must not be Astra');
  return baseline;
}

const TAG_WORKLOAD: Record<string, OpenAIWorkload> = {
  concierge_chat: 'intake',
  extract_snapshot: 'intake',
  dashboard_concierge: 'concierge',
  profile_story: 'profile',
  compatibility_llm: 'compatibility',
  persona_rerank: 'rerank',
  chemistry_v2_visual_profile: 'chemistry',
  calendar_suggest: 'calendar',
  draft_intro_plan: 'calendar',
  photo_analyze: 'photos',
  first_message_openers: 'openers',
  why_this_could_work: 'explanations',
};

/** Matched, model-independent limits for the active member-product operations. */
export function openAIOperationOutputBudget(tag: string): number | undefined {
  if (tag === 'dashboard_concierge') return 1024;
  const workload = TAG_WORKLOAD[tag];
  return workload && !['compatibility', 'rerank'].includes(workload) ? 4096 : undefined;
}

export function openAIReasoning(
  model: string,
  tag: string,
): { effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max' } | undefined {
  if (!isAstra(model)) return undefined;
  const workload = TAG_WORKLOAD[tag];
  const variable = workload
    ? OPENAI_WORKLOADS[workload].replace(/_MODEL$/, '_REASONING_EFFORT')
    : '';
  const effort =
    (variable && setting(variable)) || setting('OPENAI_ASTRA_REASONING_EFFORT') || 'low';
  if (!['low', 'medium', 'high', 'xhigh', 'max'].includes(effort))
    throw new Error('Invalid Astra reasoning effort');
  return { effort: effort as 'low' | 'medium' | 'high' | 'xhigh' | 'max' };
}

export function openAIOutputBudget(model: string): number | undefined {
  if (!isAstra(model)) return undefined;
  const budget = Number(setting('OPENAI_ASTRA_MAX_OUTPUT_TOKENS') || 4096);
  if (!Number.isInteger(budget) || budget < 512 || budget > 16384)
    throw new Error('Invalid Astra output budget');
  return budget;
}
