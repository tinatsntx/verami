import { Router } from 'express';
import type { Request, Response } from 'express';

const LEGACY_BASE = process.env.LEGACY_BACKEND_URL ?? 'https://duet-concierge.onrender.com';

function buildTargetUrl(originalUrl: string): string {
  if (!LEGACY_BASE) {
    throw new Error('LEGACY_BACKEND_URL is not configured');
  }
  if (LEGACY_BASE.endsWith('/')) {
    return `${LEGACY_BASE.replace(/\/+$/, '')}${originalUrl}`;
  }
  return `${LEGACY_BASE}${originalUrl}`;
}

export function createLegacyProxyRouter(): Router {
  const router = Router();

  router.all('*', async (req: Request, res: Response) => {
    if (!LEGACY_BASE) {
      res.status(503).json({ ok: false, error: 'legacy_backend_unavailable' });
      return;
    }

    try {
      const target = buildTargetUrl(req.originalUrl);
      const headers: Record<string, string> = {};
      for (const [key, value] of Object.entries(req.headers)) {
        if (!value) continue;
        if (key.toLowerCase() === 'host') continue;
        if (Array.isArray(value)) {
          headers[key] = value.join(', ');
        } else {
          headers[key] = value;
        }
      }

      const method = req.method.toUpperCase();
      const init: RequestInit = {
        method,
        headers
      };

      if (!['GET', 'HEAD'].includes(method)) {
        headers['content-type'] = headers['content-type'] ?? 'application/json';
        init.body = headers['content-type'].startsWith('application/json')
          ? JSON.stringify(req.body ?? {})
          : req.body;
      }

      const response = await fetch(target, init);
      const buffer = Buffer.from(await response.arrayBuffer());
      const contentType = response.headers.get('content-type');
      if (contentType) {
        res.set('content-type', contentType);
      }
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'content-type') return;
        res.set(key, value);
      });
      res.status(response.status).send(buffer);
    } catch (error) {
      console.error('[legacy-proxy] upstream error', error);
      res.status(502).json({ ok: false, error: 'legacy_upstream_error' });
    }
  });

  return router;
}
