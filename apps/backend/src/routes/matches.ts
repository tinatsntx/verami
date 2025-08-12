import { Router } from 'express';
import { conciergeChat } from '../ai/openai.js';

export const router = Router();

router.get('/suggestions', async (_req, res) => {
  // Placeholder: normally you'd query DB and run scoring. Here we call AI to mock a compact list.
  const content = await conciergeChat('matchmaker', [
    { role: 'user', content: 'Provide 3 candidate blurbs with values overlap chips and a one-liner "Why this could work". Keep each to 60-80 words.' }
  ]);
  res.json({ ok: true, suggestions: content });
});
