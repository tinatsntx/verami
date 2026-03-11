import { describe, it, expect } from 'vitest';
import { loadEnv, redactEnvValues, EnvValidationError } from '../src/env';

describe('env', () => {
  describe('loadEnv', () => {
    it('loads default values successfully', () => {
      const env = loadEnv({});
      expect(env.NODE_ENV).toBe('development');
      expect(env.PORT).toBe(4000);
      expect(env.OPENAI_MODEL).toBe('gpt-5.2');
      expect(env.STAKE_DEFAULT_CENTS).toBe(500);
      expect(env.PILOT_CITY).toBe('Dallas');
      expect(env.LOG_LEVEL).toBe('info');
      expect(env.OTP_RATE_LIMIT_PER_MIN).toBe(5);
    });

    it('parses valid input correctly', () => {
      const env = loadEnv({
        NODE_ENV: 'test',
        PORT: '5000',
        DATABASE_URL: 'postgres://localhost/db',
        OPENAI_API_KEY: 'sk-12345',
        STAKE_DEFAULT_CENTS: '1000',
        LOG_LEVEL: 'debug',
      });
      expect(env.NODE_ENV).toBe('test');
      expect(env.PORT).toBe(5000);
      expect(env.DATABASE_URL).toBe('postgres://localhost/db');
      expect(env.OPENAI_API_KEY).toBe('sk-12345');
      expect(env.STAKE_DEFAULT_CENTS).toBe(1000);
      expect(env.LOG_LEVEL).toBe('debug');
    });

    it('trims whitespace from string values', () => {
      const env = loadEnv({
        PILOT_CITY: ' Austin  ',
        OPENAI_MODEL: '  gpt-4  ',
      });
      expect(env.PILOT_CITY).toBe('Austin');
      expect(env.OPENAI_MODEL).toBe('gpt-4');
    });

    it('throws EnvValidationError on invalid input', () => {
      expect(() => {
        loadEnv({ PORT: 'not-a-number' });
      }).toThrow(EnvValidationError);

      expect(() => {
        loadEnv({ NODE_ENV: 'invalid-env' });
      }).toThrow(EnvValidationError);

      expect(() => {
        loadEnv({ DATABASE_URL: 'not-a-url' });
      }).toThrow(EnvValidationError);
    });

    it('exposes validation issues in EnvValidationError', () => {
      try {
        loadEnv({ PORT: '-10' });
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(EnvValidationError);
        if (error instanceof EnvValidationError) {
          expect(error.issues.length).toBeGreaterThan(0);
          expect(error.issues[0].path).toContain('PORT');
        }
      }
    });
  });

  describe('redactEnvValues', () => {
    it('redacts sensitive keys', () => {
      const input = {
        OPENAI_API_KEY: 'sk-abcdef1234567890',
        STRIPE_SECRET_KEY: 'sk_test_12345',
        STRIPE_WEBHOOK_SECRET: 'whsec_12345',
        NON_SENSITIVE: 'public_value',
      };
      const redacted = redactEnvValues(input);
      expect(redacted.OPENAI_API_KEY).toBe('sk****90');
      expect(redacted.STRIPE_SECRET_KEY).toBe('sk****45');
      expect(redacted.STRIPE_WEBHOOK_SECRET).toBe('wh****45');
      expect(redacted.NON_SENSITIVE).toBe('public_value');
    });

    it('handles short sensitive values correctly', () => {
      const input = {
        OPENAI_API_KEY: 'sk',
      };
      const redacted = redactEnvValues(input);
      expect(redacted.OPENAI_API_KEY).toBe('****');
    });

    it('preserves non-string values or undefined', () => {
      const input = {
        OPENAI_API_KEY: undefined,
        OTHER_KEY: undefined,
      };
      const redacted = redactEnvValues(input);
      expect(redacted.OPENAI_API_KEY).toBeUndefined();
      expect(redacted.OTHER_KEY).toBeUndefined();
    });
  });
});
