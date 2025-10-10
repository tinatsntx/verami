// file: src/tests/setup.ts
import dotenv from 'dotenv';
import { jest } from '@jest/globals';

dotenv.config({ path: process.env.TEST_ENV_FILE ?? '.env.test' });

jest.setTimeout(20000);

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? 'test-access-secret-1234567890abcd';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? 'test-refresh-secret-1234567890abcdef';
process.env.APP_URL = process.env.APP_URL ?? 'http://localhost:4000';
process.env.FRONTEND_URL = process.env.FRONTEND_URL ?? 'http://localhost:3000';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://duet_concierge_db_user:CkWmQuXkxK4QgtGmRdXkWpnS1Y3tWDcV@dpg-d38t9pffte5s73ccpj0g-a.oregon-postgres.render.com/duet_concierge_db?sslmode=require';
process.env.SMTP_URL = process.env.SMTP_URL ?? 'smtp://user:pass@localhost:1025';
process.env.EMAIL_FROM = process.env.EMAIL_FROM ?? 'test@example.com';
