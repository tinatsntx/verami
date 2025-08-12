import { Router } from 'express';
export const router = Router();

router.post('/feedback', async (req, res) => {
  const { date_id, scores, notes } = req.body || {};
  // TODO: persist to DB
  res.json({ ok: true, saved: { date_id, scores, notes } });
});
