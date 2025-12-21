// file: src/config/cors.ts
import type { CorsOptions } from 'cors';
import { env } from './env';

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

const allowedOrigins = Array.from(new Set([...configuredOrigins, ...defaultOrigins]));

export const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }
    if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origin ${origin} not allowed by CORS`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposedHeaders: ['set-cookie']
};
