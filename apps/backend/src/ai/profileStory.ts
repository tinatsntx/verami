import { resolveOpenAIModel } from '@duet/conversational-profiler';
import {
  logOpenAIOutcome,
  openAIErrorReason,
  OpenAIRequestError,
} from '@duet/conversational-profiler';
import type { IntakeSubmitInput } from '../schemas/intake';
import { PROFILE_STORY_PROMPT } from './intakePrompts';
import { shouldUseStub } from './openai';
import { createResponse, parseResponseJson, toResponseInput } from './responsesClient';

export interface ProfileStoryInput {
  intake: IntakeSubmitInput;
}

export interface ProfileStory {
  summary: string;
  tagline?: string;
}

export type GenerateProfileStory = (input: ProfileStoryInput) => Promise<ProfileStory>;

export const generateProfileStoryStub: GenerateProfileStory = async ({ intake }) => {
  const intent = intake.basics.relationshipIntent;
  const goal =
    intent === 'long_term'
      ? 'find a long-term partner'
      : intent === 'casual'
        ? 'keep things casual'
        : 'explore what feels right';
  const city = intake.location.city;
  const vibe =
    (intake.preferences.values && intake.preferences.values.slice(0, 2).join(', ')) ||
    (intake.preferences.interests && intake.preferences.interests.slice(0, 2).join(', ')) ||
    'values-first';
  const budget = intake.location.availability?.budget || 'any';

  return {
    summary: `You want to ${goal} around ${city}, with a ${vibe} vibe. We’ll respect your budget (${budget}) and availability while proposing matches and plans that fit.`,
    tagline: 'Clear intentions, curated matches.',
  };
};

export const generateProfileStory: GenerateProfileStory = async ({ intake }) => {
  const model = resolveOpenAIModel('profile');
  if (shouldUseStub()) {
    logOpenAIOutcome('profile_story', model, 'fallback', 'not_configured');
    return generateProfileStoryStub({ intake });
  }

  try {
    const resp = await createResponse({
      tag: 'profile_story',
      model,
      jsonSchema: {
        name: 'profile_story',
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['summary', 'tagline'],
          properties: {
            summary: { type: 'string' },
            tagline: { type: ['string', 'null'] },
          },
        },
      },
      input: toResponseInput([
        { role: 'system', content: PROFILE_STORY_PROMPT },
        { role: 'user', content: JSON.stringify(intake, null, 2) },
      ]),
    });
    const parsed = parseResponseJson<Partial<ProfileStory>>(resp);
    if (
      typeof parsed?.summary === 'string' &&
      parsed.summary.trim() &&
      (parsed.tagline === null || typeof parsed.tagline === 'string')
    ) {
      logOpenAIOutcome('profile_story', model, 'model', null);
      return {
        summary: parsed.summary,
        tagline: typeof parsed.tagline === 'string' ? parsed.tagline : undefined,
      };
    }
    throw new OpenAIRequestError('invalid_output');
  } catch (error) {
    logOpenAIOutcome('profile_story', model, 'fallback', openAIErrorReason(error));
    return generateProfileStoryStub({ intake });
  }
};
