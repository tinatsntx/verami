// file: src/lib/logger.ts
/* eslint-disable no-console */
type LogLevel = 'info' | 'warn' | 'error' | 'debug';

const namespace = 'codex-backend';

const log = (level: LogLevel, message: string, meta?: Record<string, unknown>) => {
  const payload = meta ? ` ${JSON.stringify(meta)}` : '';
  const text = `[${namespace}] ${message}${payload}`;
  switch (level) {
    case 'info':
      console.log(text);
      break;
    case 'warn':
      console.warn(text);
      break;
    case 'error':
      console.error(text);
      break;
    case 'debug':
      if (process.env.NODE_ENV !== 'production') {
        console.debug(text);
      }
      break;
  }
};

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => log('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => log('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => log('error', message, meta),
  debug: (message: string, meta?: Record<string, unknown>) => log('debug', message, meta)
};
