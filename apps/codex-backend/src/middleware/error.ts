// file: src/middleware/error.ts
import type { ErrorRequestHandler } from 'express';
import { logger } from '../lib/logger';

type HttpError = Error & {
  status?: number;
  code?: string;
  details?: unknown;
};

export const errorHandler: ErrorRequestHandler = (err: HttpError, _req, res, _next) => {
  const status = err.status ?? 500;
  const code = err.code ?? (status >= 500 ? 'internal_error' : 'bad_request');
  const message = status >= 500 ? 'Internal Server Error' : err.message;
  if (status >= 500) {
    logger.error(err.message, { stack: err.stack });
  } else {
    logger.warn(err.message, { code, details: err.details });
  }
  res.status(status).json({
    error: {
      code,
      message,
      details: err.details
    }
  });
};
