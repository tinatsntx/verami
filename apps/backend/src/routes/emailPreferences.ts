import { Router, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AppError, asyncHandler } from '../middleware/errors';
import {
  getAccountEmailPreferences,
  unsubscribeEmail,
  updateAccountEmailPreferences,
} from '../services/emailPreferences';

export const emailPreferencesRouter = Router();
export const emailUnsubscribeRouter = Router();
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
}) as unknown as RequestHandler;
const patchSchema = z
  .object({ launch: z.boolean().optional(), product: z.boolean().optional() })
  .strict()
  .refine((p) => p.launch !== undefined || p.product !== undefined);
const unsubscribeSchema = z
  .object({
    token: z.string().min(20).max(2048),
    category: z.enum(['launch', 'product', 'all']).default('all'),
  })
  .strict();
for (const router of [emailPreferencesRouter, emailUnsubscribeRouter]) {
  router.use(limiter, (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
}
emailPreferencesRouter.get(
  '/email-preferences',
  asyncHandler(async (req, res) => {
    if (!req.user?.id) throw new AppError(401, 'unauthorized');
    res.json({ data: await getAccountEmailPreferences(req.user.id) });
  }),
);
emailPreferencesRouter.patch(
  '/email-preferences',
  asyncHandler(async (req, res) => {
    if (!req.user?.id) throw new AppError(401, 'unauthorized');
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success)
      throw new AppError(400, 'invalid_preferences', 'Choose the email categories to update.');
    res.json({ data: await updateAccountEmailPreferences(req.user.id, parsed.data) });
  }),
);
emailUnsubscribeRouter.get('/unsubscribe', (_req, res) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({ error: 'Use POST to confirm an unsubscribe request.' });
});
emailUnsubscribeRouter.post(
  '/unsubscribe',
  asyncHandler(async (req, res) => {
    const parsed = unsubscribeSchema.safeParse(req.body);
    if (!parsed.success)
      throw new AppError(
        400,
        'invalid_unsubscribe_link',
        'Use the link in your email or contact privacy@verami.app.',
      );
    res.json({ data: await unsubscribeEmail(parsed.data.token, parsed.data.category) });
  }),
);
