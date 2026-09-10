import {
  resolveOpenAIModel,
  logOpenAIOutcome,
  openAIErrorReason,
} from '@duet/conversational-profiler';
import { createResponse, parseResponseJson } from './responsesClient';
import { photoTagsOutput, validateWorkflowOutput } from './workflowOutput';
/** Pure provider operation; persistence and authentication remain in the route. */
export async function analyzePhotoTags(imageUrl: string) {
  const model = resolveOpenAIModel('photos');
  try {
    const resp = await createResponse({
      tag: 'photo_analyze',
      model,
      jsonSchema: {
        name: 'photo_tags',
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['hair_color', 'hair_length', 'glasses', 'beard', 'smile', 'dominant_colors'],
          properties: {
            hair_color: {
              type: ['string', 'null'],
              enum: ['black', 'brown', 'blonde', 'red', 'gray', 'other', null],
            },
            hair_length: {
              type: ['string', 'null'],
              enum: ['short', 'medium', 'long', 'shaved/none', null],
            },
            glasses: { type: ['string', 'null'], enum: ['yes', 'no', null] },
            beard: { type: ['string', 'null'], enum: ['yes', 'no', 'n/a', null] },
            smile: { type: ['string', 'null'], enum: ['yes', 'no', null] },
            dominant_colors: {
              type: 'array',
              items: { type: 'string' },
              maxItems: 5,
            },
          },
        },
      },
      input: [
        {
          role: 'system',
          content:
            'You are a photo tagger for a dating app. ' +
            'Allowed values: hair_color in {black,brown,blonde,red,gray,other,null}; hair_length in {short,medium,long,shaved/none,null}; ' +
            'glasses in {yes,no,null}; beard in {yes,no,n/a,null}; smile in {yes,no,null}; dominant_colors up to 5 hex colors. ' +
            'NEVER infer or output sensitive traits (race/ethnicity/skin tone, religion, disability, medical/biometric attributes). ' +
            'If unknown, use null or [].',
        },
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: 'Analyze this single-face photo with ONLY the allowed JSON keys.',
            },
            { type: 'input_image', image_url: imageUrl },
          ],
        },
      ] as any,
    });

    const tags = validateWorkflowOutput(photoTagsOutput, parseResponseJson(resp));
    logOpenAIOutcome('photo_analyze', model, 'model', null);
    return tags;
  } catch (error) {
    logOpenAIOutcome('photo_analyze', model, 'error', openAIErrorReason(error));
    throw error;
  }
}
