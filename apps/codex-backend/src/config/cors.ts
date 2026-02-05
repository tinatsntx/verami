// file: src/config/cors.ts
import type { CorsOptions } from 'cors';
import { env } from './env';

const normalizeOrigin = (value: string): string => {
  const trimmed = value.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const port =
      parsed.port && !['80', '443'].includes(parsed.port) ? `:${parsed.port}` : '';
    return `${protocol}//${host}${port}`;
  } catch {
    return trimmed.toLowerCase();
  }
};

const extractHostname = (origin: string): string | null => {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
};

const configuredOrigins = env.FRONTEND_URL.split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

const defaultOrigins = [
  'https://verami.app',
  'https://www.verami.app',
  'https://intake.verami.app',
  'https://duet-concierge-web.onrender.com',
  'https://verami-intake-web-node.onrender.com',
];

const allowedOrigins = new Set(
  [...configuredOrigins, ...defaultOrigins].map((origin) => normalizeOrigin(origin))
);
const allowedHosts = new Set(
  [...allowedOrigins]
    .map((origin) => extractHostname(origin))
    .filter((host): host is string => Boolean(host))
);
const allowedHostSuffixes = new Set(['verami.app']);

export const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }
    const normalized = normalizeOrigin(origin);
    if (allowedOrigins.size === 0 || allowedOrigins.has(normalized)) {
      callback(null, true);
      return;
    }
    const host = extractHostname(normalized);
    if (host && (allowedHosts.has(host) || [...allowedHostSuffixes].some((suffix) => host === suffix || host.endsWith(`.${suffix}`)))) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} not allowed by CORS`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'X-CSRF-Token',
    'X-Invite-Token'
  ],
  exposedHeaders: ['set-cookie']
};
