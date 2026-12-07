import { Router, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { authMiddleware } from '../middleware/auth';
import { asyncHandler } from '../middleware/errors';
import {
  exchangeNativeGrant,
  issueNativeGrant,
  refreshNativeSession,
  revokeNativeSession,
} from '../services/nativeAuth';

export const nativeAuthRouter = Router();
nativeAuthRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
nativeAuthRouter.use(
  rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { userMessage: 'Please pause a moment before trying again.' },
  }) as unknown as RequestHandler,
);
nativeAuthRouter.post(
  '/grant',
  authMiddleware(),
  asyncHandler(async (req, res) => {
    res.json(await issueNativeGrant(req.user!.id, req.body?.challenge));
  }),
);
nativeAuthRouter.post(
  '/exchange',
  asyncHandler(async (req, res) => {
    res.json(await exchangeNativeGrant(req.body?.code, req.body?.verifier));
  }),
);
nativeAuthRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    res.json(await refreshNativeSession(req.body?.refreshToken));
  }),
);
nativeAuthRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    res.json(await revokeNativeSession(req.body?.refreshToken));
  }),
);
