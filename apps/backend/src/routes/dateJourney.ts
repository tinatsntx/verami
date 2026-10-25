import rateLimit from 'express-rate-limit';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { AppError, asyncHandler } from '../middleware/errors';
import { dateJourneyActionSchema, loadDateJourney, actOnDateJourney } from '../services/dateJourney';
import { mobileEnabled } from '../services/mobileEvents';
import { memberMatchParam } from '../middleware/memberInteraction';
export const dateJourneyRouter = Router();
dateJourneyRouter.param('matchId', memberMatchParam);
dateJourneyRouter.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
dateJourneyRouter.get('/matches/:matchId/journey', asyncHandler(async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.matchId);
  if (!id.success) throw new AppError(400, 'INVALID_MATCH');
  res.json(await loadDateJourney(req.user!.id, id.data));
}));
dateJourneyRouter.post('/matches/:matchId/journey', rateLimit({ windowMs: 60_000, limit: 30, keyGenerator: req => (req as unknown as { user: { id: string } }).user.id }) as unknown as RequestHandler, asyncHandler(async (req, res) => {
  if (!mobileEnabled()) throw new AppError(503, 'JOURNEY_UNAVAILABLE', 'Date planning is not enabled for this release yet.');
  const id = z.string().uuid().safeParse(req.params.matchId), input = dateJourneyActionSchema.safeParse(req.body);
  if (!id.success || !input.success) throw new AppError(400, 'INVALID_PLAN', 'Check your plan details and try again.');
  res.json(await actOnDateJourney(req.user!.id, id.data, input.data));
}));
