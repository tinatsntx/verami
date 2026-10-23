import type { RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errors';
import { authorizeDateStake } from '../services/dateStakeAuthorization';

const authorizeSchema = z
  .object({
    userId: z.string().uuid().optional(),
    orderId: z.string().trim().min(1).optional(),
    payerId: z.string().trim().min(1).optional(),
  })
  .strict();

function parseOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function pickStakesReturnBase(req: any): string {
  const origin = req.get('origin')?.trim();
  const allowedEnv = parseOrigins(process.env.ALLOWED_ORIGINS ?? process.env.FRONTEND_ORIGIN);
  const extraAllowed = [
    'https://duet-concierge-web.onrender.com',
    'https://verami-intake-web-node.onrender.com',
    'https://verami.app',
    'https://www.verami.app',
    'https://intake.verami.app',
  ];

  const allowlist = new Set<string>([...allowedEnv, ...extraAllowed]);
  if (process.env.NODE_ENV !== 'production') {
    [
      'http://127.0.0.1:5173',
      'http://localhost:5173',
      'http://127.0.0.1:4173',
      'http://localhost:4173',
    ].forEach((candidate) => allowlist.add(candidate));
  }

  if (origin && allowlist.has(origin)) {
    return origin.replace(/\/+$/, '');
  }

  return (
    process.env.SELFIE_CAPTURE_BASE_URL ??
    process.env.FRONTEND_ORIGIN ??
    process.env.APP_URL ??
    'https://intake.verami.app'
  ).replace(/\/+$/, '');
}

export const authorizeDateStakeHandler: RequestHandler = async (req, res) => {
  try {
    if (!req.user?.id) return void res.status(401).json({ ok: false, error: 'unauthorized' });
    const parsed = authorizeSchema.safeParse(req.body ?? {});
    if (!parsed.success)
      return void res.status(400).json({ ok: false, error: 'invalid_authorization_request' });
    const result = await authorizeDateStake({
      stakeId: req.params.id,
      userId: req.user.id,
      orderId: parsed.data.orderId,
      returnBase: pickStakesReturnBase(req),
      requestId: (req as any).requestId ?? null,
    });
    res.status(result.ok ? 200 : 409).json(result);
  } catch (error) {
    if (error instanceof AppError) {
      return void res
        .status(error.statusCode)
        .json({ ok: false, error: error.code, message: error.message });
    }
    console.error('[date-stakes] authorize failed', (error as Error)?.message);
    res.status(503).json({ ok: false, error: 'authorize_failed' });
  }
};
