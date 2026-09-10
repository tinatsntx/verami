import { buildPersonaPrompt, formatRerankInstruction } from '../ai/matchmakerPersona';
import {
  createResponse,
  getOpenAIClient,
  parseResponseJson,
  toResponseInput,
} from '../ai/responsesClient';
import {
  getMaxExplanationTokens,
  getRerankMaxOutputTokens,
  getRerankModel,
  getRerankTopK,
} from '../config/flags';
import type { MatchAnalysis, MatchContext } from './matchingEngine';
import {
  logOpenAIOutcome,
  openAIErrorReason,
  OpenAIRequestError,
} from '@duet/conversational-profiler';

export type PersonaRerankItem = {
  id: string;
  score: number;
  reasons?: string[];
  conflicts?: string[];
};

export type PersonaRerankResult = {
  items: PersonaRerankItem[];
  narrative?: string;
};

export type PersonaRerankInput = {
  seeker: { context: MatchContext };
  analyses: MatchAnalysis[];
};

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function sanitizeStringList(value: unknown, limit = 4): string[] {
  if (!Array.isArray(value)) return [];
  const deduped = value
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .map((entry) => entry.trim());
  return Array.from(new Set(deduped)).slice(0, limit);
}

function trimText(value: string | null | undefined, limit = 280): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, limit - 1)}…`;
}

function toCandidatePayload(analysis: MatchAnalysis) {
  const payload: Record<string, unknown> = {
    id: analysis.candidate.id,
    deterministicScore: analysis.score,
  };

  if (analysis.candidate.city) {
    payload.city = analysis.candidate.city;
  }

  if (analysis.candidate.values?.length) {
    payload.values = analysis.candidate.values.slice(0, 6);
  }

  if (analysis.candidate.interests?.length) {
    payload.interests = analysis.candidate.interests.slice(0, 6);
  }

  const breakdown = analysis.breakdown;
  if (typeof breakdown.distanceKm === 'number') {
    payload.distanceKm = Math.round(breakdown.distanceKm * 10) / 10;
  }
  payload.deterministicBreakdown = {
    interest: Number.parseFloat(breakdown.interestRatio.toFixed(3)),
    availability: Number.parseFloat(breakdown.availabilityRatio.toFixed(3)),
    lifestyle: Number.parseFloat(breakdown.lifestyleAffinity.toFixed(3)),
  };

  if (analysis.candidate.lifestyle) {
    const filtered: Record<string, string> = {};
    const lifestyle = analysis.candidate.lifestyle;
    (Object.keys(lifestyle) as Array<keyof typeof lifestyle>).forEach((key) => {
      const value = lifestyle[key];
      if (typeof value === 'string' && value !== 'open') {
        filtered[key] = value;
      }
    });
    if (Object.keys(filtered).length > 0) {
      payload.lifestyle = filtered;
    }
  }

  const about = trimText(analysis.candidate.about ?? analysis.candidate.tagline);
  if (about) {
    payload.about = about;
  }

  if (analysis.features.interestOverlap.length > 0) {
    payload.overlapInterests = analysis.features.interestOverlap.slice(0, 5);
  }

  return payload;
}

function toSeekerPayload(context: MatchContext) {
  const payload: Record<string, unknown> = {};

  if (context.intent) {
    payload.intent = context.intent;
  }

  if (Array.isArray(context.interests) && context.interests.length > 0) {
    payload.interests = context.interests.slice(0, 6);
  }

  if (Array.isArray(context.values) && context.values.length > 0) {
    payload.values = context.values.slice(0, 6);
  }

  if (Array.isArray(context.availability) && context.availability.length > 0) {
    payload.availability = context.availability.slice(0, 6);
  }

  if (context.lifestyle) {
    payload.lifestyle = context.lifestyle;
  }

  if (typeof context.maxDistanceKm === 'number') {
    payload.maxDistanceKm = context.maxDistanceKm;
  }

  return payload;
}

function extractJson(content: string): PersonaRerankResult | null {
  const trimmed = content.trim();
  const withoutFence = trimmed.replace(/^```json\s*/i, '').replace(/```$/i, '');

  try {
    const parsed = JSON.parse(withoutFence);
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }

    const rawItems = Array.isArray((parsed as any).items) ? (parsed as any).items : [];
    const items: PersonaRerankItem[] = rawItems
      .map((item: any) => {
        const id = typeof item.id === 'string' ? item.id : '';
        const score = Number.parseFloat(String(item.score ?? '0'));
        return {
          id,
          score: clampScore(score),
          reasons: sanitizeStringList(item.reasons, 5),
          conflicts: sanitizeStringList(item.conflicts, 5),
        };
      })
      .filter((item: PersonaRerankItem) => item.id.length > 0);

    const narrative =
      typeof (parsed as any).narrative === 'string' ? (parsed as any).narrative.trim() : undefined;

    return {
      items,
      narrative: narrative && narrative.length > 0 ? narrative : undefined,
    };
  } catch (error) {
    return null;
  }
}

export async function reRankWithPersona({
  seeker,
  analyses,
}: PersonaRerankInput): Promise<PersonaRerankResult | null> {
  const model = getRerankModel();
  if (!getOpenAIClient()) {
    logOpenAIOutcome('persona_rerank', model, 'fallback', 'not_configured');
    return null;
  }

  const shortlist = analyses.slice(0, Math.max(1, getRerankTopK()));
  if (shortlist.length === 0) {
    return null;
  }

  const payload = {
    seeker: toSeekerPayload(seeker.context),
    shortlist: shortlist.map(toCandidatePayload),
  };

  try {
    const response = await createResponse({
      tag: 'persona_rerank',
      model,
      maxOutputTokens: getRerankMaxOutputTokens(),
      jsonSchema: {
        name: 'persona_rerank',
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['items', 'narrative'],
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'score', 'reasons', 'conflicts'],
                properties: {
                  id: { type: 'string' },
                  score: { type: 'number' },
                  reasons: { type: 'array', items: { type: 'string' } },
                  conflicts: { type: 'array', items: { type: 'string' } },
                },
              },
            },
            narrative: { type: ['string', 'null'] },
          },
        },
      },
      input: toResponseInput([
        {
          role: 'system',
          content: buildPersonaPrompt(seeker.context),
        },
        {
          role: 'user',
          content: `${formatRerankInstruction()} Keep the narrative within approximately ${getMaxExplanationTokens()} tokens.\n\nPAYLOAD:\n${JSON.stringify(payload)}`,
        },
      ]),
    });

    const json = parseResponseJson<PersonaRerankResult>(response);
    const text = json ? JSON.stringify(json) : '';
    if (!text) {
      throw new OpenAIRequestError('invalid_output');
    }
    const result = extractJson(text);
    const expectedIds = new Set(shortlist.map((entry) => entry.candidate.id));
    if (
      !result?.items.length ||
      result.items.some((item) => !expectedIds.has(item.id)) ||
      new Set(result.items.map((item) => item.id)).size !== result.items.length
    ) {
      throw new OpenAIRequestError('invalid_output');
    }
    logOpenAIOutcome('persona_rerank', model, 'model', null);
    return result;
  } catch (error) {
    logOpenAIOutcome('persona_rerank', model, 'fallback', openAIErrorReason(error));
    return null;
  }
}
