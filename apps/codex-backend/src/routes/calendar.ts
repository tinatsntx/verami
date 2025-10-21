
import { Router } from 'express';
import { z } from 'zod';

export const calendarRouter = Router();

const emailSchema = z.string().email();

calendarRouter.get('/list', (req, res) => {
  const email = req.query.email;
  if (!email || !emailSchema.safeParse(email).success) {
    res.status(400).json({ ok: false, error: 'invalid_email' });
    return;
  }
  res.json({ ok: true, events: [] });
});

calendarRouter.post('/cancel', (_req, res) => {
  res.status(400).json({ ok: false, error: 'unsupported' });
});

calendarRouter.post('/reminder/set', (_req, res) => {
  res.status(400).json({ ok: false, error: 'unsupported' });
});

calendarRouter.post('/reminder/clear', (_req, res) => {
  res.status(400).json({ ok: false, error: 'unsupported' });
});

calendarRouter.post('/reminder/dismiss', (_req, res) => {
  res.status(400).json({ ok: false, error: 'unsupported' });
});

calendarRouter.post('/reschedule', (_req, res) => {
  res.status(400).json({ ok: false, error: 'unsupported' });
});

calendarRouter.post('/suggest', (_req, res) => {
  res.status(200).json({ ok: true, suggestions: [] });
});
