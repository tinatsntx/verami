// file: src/app.ts
import express, { type RequestHandler } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import { corsOptions } from './config/cors';
import authRouter from './routes/auth';
import onboardingRouter from './routes/onboarding';
import matchesRouter from './routes/matches';
import conversationsRouter from './routes/conversations';
import notificationsRouter from './routes/notifications';
import adminRouter from './routes/admin';
import identityRouter from './routes/identity';
import launchRouter from './routes/launch';
import profilesRouter from './routes/profiles';
import { errorHandler } from './middleware/error';
import { logger } from './lib/logger';
import { conciergeProfilerRouter } from './routes/conciergeProfiler';
import { createConciergeRouter } from './routes/concierge';
import { calendarRouter } from './routes/calendar';
import { createLegacyProxyRouter } from './routes/legacyProxy';
import verificationRouter from './routes/verification';

export const createApp = () => {
  const app = express();

  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));
  app.use(cookieParser() as unknown as RequestHandler);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/', (_req, res) => res.status(200).send('Verami API OK'));
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', environment: env.NODE_ENV });
  });
  app.post('/webhooks/ping', (req, res) => {
    logger.info('[PING]', { method: req.method, path: req.path });
    res.status(200).send('ok');
  });
  app.post('/webhooks/twilio/sms', (req, res) => {
    logger.info('[TWILIO SMS INBOUND]', { method: req.method, path: req.path });
    res.type('text/xml').status(200).send('<Response></Response>');
  });
  app.post('/webhooks/twilio/voice', (req, res) => {
    logger.info('[TWILIO VOICE INBOUND]', { method: req.method, path: req.path });
    res
      .type('text/xml')
      .status(200)
      .send('<Response><Say voice="alice">Hello from Verami!</Say></Response>');
  });

  app.use('/v1/concierge/profiler', conciergeProfilerRouter);
  app.use('/v1/concierge', createConciergeRouter());
  app.use('/v1/calendar', calendarRouter);
  app.use('/v1/launch', launchRouter);
  app.use('/v1/verification', verificationRouter);

  app.get('/v1/csrf-token', (_req, res) => res.json({ ok: true, csrfEnabled: false, csrfToken: null }));
  app.use('/auth', authRouter);
  app.use('/api/identity', identityRouter);
  app.use(onboardingRouter);
  app.use(profilesRouter);
  app.use(matchesRouter);
  app.use(conversationsRouter);
  app.use(notificationsRouter);
  app.use(adminRouter);

  app.use(errorHandler);
  app.use((_req, res) => res.status(404).send('not found'));

  app.on('mount', () => {
    logger.info('Express app mounted');
  });

  return app;
};
