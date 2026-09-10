import {
  OPENAI_WORKLOADS,
  resolveOpenAIModel,
  openAIReasoning,
  openAIOutputBudget,
} from '../src/openaiModels';

describe('per-request workload routing', () => {
  const original = process.env;
  beforeEach(() => {
    process.env = { ...original };
    for (const name of Object.keys(process.env)) {
      if (/^(OPENAI_|RERANK_|CHEMISTRY_V2_)/.test(name)) delete process.env[name];
    }
  });
  afterAll(() => {
    process.env = original;
  });

  it('preserves the current default without enabling Astra', () => {
    for (const workload of Object.keys(OPENAI_WORKLOADS) as (keyof typeof OPENAI_WORKLOADS)[]) {
      expect(resolveOpenAIModel(workload)).toBe('gpt-5.2');
    }
  });
  it('gives every workload override precedence over the global model', () => {
    process.env.OPENAI_MODEL = 'gpt-4o-mini';
    for (const [workload, variable] of Object.entries(OPENAI_WORKLOADS)) {
      process.env[variable] = 'gpt-5.2';
      expect(resolveOpenAIModel(workload as keyof typeof OPENAI_WORKLOADS)).toBe('gpt-5.2');
    }
  });
  it('enables concierge alone and rolls back to its unchanged model on the next request', () => {
    process.env.OPENAI_MODEL = 'gpt-4o-mini';
    process.env.OPENAI_CONCIERGE_MODEL = 'gpt-5.2';
    process.env.OPENAI_ASTRA_WORKLOADS = 'concierge';
    expect(resolveOpenAIModel('concierge')).toBe('gpt-5.2');
    process.env.OPENAI_ASTRA_ENABLED = 'true';
    expect(resolveOpenAIModel('concierge')).toBe('gpt-6-astra');
    expect(resolveOpenAIModel('photos')).toBe('gpt-4o-mini');
    process.env.OPENAI_ASTRA_ENABLED = 'false';
    expect(resolveOpenAIModel('concierge')).toBe('gpt-5.2');
  });
  it('blocks direct and pinned Astra selection when the kill switch is off', () => {
    process.env.OPENAI_MODEL = 'gpt-6-astra';
    process.env.OPENAI_BASELINE_MODEL = 'gpt-4o-mini';
    process.env.OPENAI_PROFILE_MODEL = 'gpt-6-astra-2026-09-01';
    process.env.OPENAI_PROFILE_BASELINE_MODEL = 'gpt-5.2';
    expect(resolveOpenAIModel('photos')).toBe('gpt-4o-mini');
    expect(resolveOpenAIModel('profile')).toBe('gpt-5.2');
    process.env.OPENAI_BASELINE_MODEL = 'gpt-6-astra';
    expect(() => resolveOpenAIModel('photos')).toThrow('rollback');
  });
  it.each(['unknown', 'constructor', '__proto__'])('rejects unknown workload %s', (workload) => {
    process.env.OPENAI_ASTRA_WORKLOADS = workload;
    expect(() => resolveOpenAIModel('concierge')).toThrow('WORKLOADS');
  });
  it('adds supported reasoning and a total token budget only to Astra', () => {
    expect(openAIReasoning('gpt-5.2', 'profile_story')).toBeUndefined();
    expect(openAIOutputBudget('gpt-5.2')).toBeUndefined();
    expect(openAIReasoning('gpt-6-astra', 'profile_story')).toEqual({ effort: 'low' });
    expect(openAIOutputBudget('gpt-6-astra')).toBe(4096);
    process.env.OPENAI_PROFILE_REASONING_EFFORT = 'medium';
    expect(openAIReasoning('gpt-6-astra', 'profile_story')).toEqual({ effort: 'medium' });
    process.env.OPENAI_PROFILE_REASONING_EFFORT = 'none';
    expect(() => openAIReasoning('gpt-6-astra', 'profile_story')).toThrow('reasoning');
    process.env.OPENAI_ASTRA_MAX_OUTPUT_TOKENS = '240';
    expect(() => openAIOutputBudget('gpt-6-astra')).toThrow('budget');
  });
});
