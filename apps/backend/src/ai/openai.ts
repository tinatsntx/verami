// apps/backend/src/ai/openai.ts
import OpenAI from 'openai';
import { DEFAULTS } from '../config/defaults';

if (!process.env.OPENAI_API_KEY) {
  throw new Error('Missing OPENAI_API_KEY');
}
export const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export async function conciergeChat(
  role: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
) {
  const sys = {
    role: 'system' as const,
    content: `You are Duet Concierge (${role}). Prioritize safety, consent, accountability, and values alignment. Offer finite choices and decisive next steps.`,
  };
  const resp = await openai.chat.completions.create({
    model: DEFAULTS.openAiModel,
    messages: [sys, ...messages],
  });
  return resp.choices[0]?.message?.content ?? '';
}
