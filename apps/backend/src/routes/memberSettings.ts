import { Router } from 'express';
import { AppError, asyncHandler } from '../middleware/errors';
import { readMemberPreferences, updateMemberPreferences } from '../services/memberPreferences';
export const memberSettingsRouter = Router();
memberSettingsRouter.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
memberSettingsRouter.get('/preferences', asyncHandler(async (req, res) => {
  if (process.env.NATIVE_MEMBER_SETTINGS_ENABLED !== 'true') throw new AppError(404, 'NOT_FOUND');
  res.json(await readMemberPreferences(req.user!.id));
}));
memberSettingsRouter.patch('/preferences', asyncHandler(async (req, res) => {
  if (process.env.NATIVE_MEMBER_SETTINGS_ENABLED !== 'true') throw new AppError(404, 'NOT_FOUND');
  res.json(await updateMemberPreferences(req.user!.id, req.body));
}));
