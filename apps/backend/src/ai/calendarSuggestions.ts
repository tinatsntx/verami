import {
  resolveOpenAIModel,
  logOpenAIOutcome,
  openAIErrorReason,
  OpenAIRequestError,
} from '@duet/conversational-profiler';
import {
  createResponse,
  parseResponseJson,
  toResponseInput,
  shouldUseStub,
} from './responsesClient';
import { calendarSuggestionsOutput, validateWorkflowOutput } from './workflowOutput';
export type CalendarSuggestion = {
  day: string;
  window: string;
  vibe: string;
  area: string;
  why: string;
};
export type CalendarSuggestionInput = {
  base: Omit<CalendarSuggestion, 'why'>;
  yourWindows: string[];
  theirWindows: string[];
  candidates: CalendarSuggestion[];
};
export async function pickCalendarSuggestions(
  input: CalendarSuggestionInput,
): Promise<CalendarSuggestion[]> {
  const model = resolveOpenAIModel('calendar');
  const { day: Bday, window: Bwin, vibe: Bvibe, area: Barea } = input.base;
  const { yourWindows: yourWins, theirWindows: theirWins, candidates: cands } = input;
  if (shouldUseStub()) {
    logOpenAIOutcome('calendar_suggest', model, 'fallback', 'not_configured');
    return cands.slice(0, 3);
  }
  try {
    const resp = await createResponse({
      tag: 'calendar_suggest',
      model,
      jsonSchema: {
        name: 'calendar_suggestions',
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['suggestions'],
          properties: {
            suggestions: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['day', 'window', 'vibe', 'area', 'why'],
                properties: {
                  day: { type: 'string' },
                  window: { type: 'string' },
                  vibe: { type: 'string' },
                  area: { type: 'string' },
                  why: { type: 'string' },
                },
              },
            },
          },
        },
      },
      input: toResponseInput([
        {
          role: 'system',
          content:
            'You are a scheduling assistant for a dating app. ' +
            "Pick the best 2-3 options that satisfy overlap between BOTH people's typical windows when provided. " +
            'Prefer short travel and clear times. ' +
            "Rules: day must be one of Sun/Mon/Tue/Wed/Thu/Fri/Sat; window like '6-8 pm'; 'why' <= 20 words; keep area unchanged; never include sensitive traits.",
        },
        {
          role: 'user',
          content: JSON.stringify({
            base: { day: Bday, window: Bwin, vibe: Bvibe, area: Barea },
            yourWindows: yourWins,
            theirWindows: theirWins,
            candidates: cands,
          }),
        },
      ]),
    });

    const out = validateWorkflowOutput(calendarSuggestionsOutput, parseResponseJson(resp));
    if (out.suggestions.some((item) => item.area !== Barea))
      throw new OpenAIRequestError('invalid_output');
    logOpenAIOutcome('calendar_suggest', model, 'model', null);
    // This workspace disables strictNullChecks; the runtime schema requires every field.
    return out.suggestions as CalendarSuggestion[];
  } catch (error) {
    logOpenAIOutcome('calendar_suggest', model, 'fallback', openAIErrorReason(error));
    return cands.slice(0, 3);
  }
}
