import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';

import { readStableRuntimeSecret } from '../config/runtimeSecrets';
import { AppError } from '../middleware/errors';
import type { AuthenticatedAccount } from './authenticatedAccount';

const CONSENT_PROOF_TTL_SECONDS = 10 * 60;
const PURPOSE = 'auth-consent';
const AUDIENCE = 'verami:consent';
const ISSUER = 'verami:otp';

function signingKey(): Buffer {
  // Keep enrollment proofs outside the access-token trust domain: the generic
  // bearer verifier accepts signed subjects without checking token purpose.
  const secret = readStableRuntimeSecret('JWT_SECRET', ['JWT_ACCESS_SECRET']);
  return createHmac('sha256', secret).update('verami:auth-consent:v1').digest();
}

export function issueConsentProof(account: AuthenticatedAccount): string {
  return jwt.sign({ email: account.email.toLowerCase(), purpose: PURPOSE }, signingKey(), {
    algorithm: 'HS256',
    subject: account.id,
    audience: AUDIENCE,
    issuer: ISSUER,
    expiresIn: CONSENT_PROOF_TTL_SECONDS,
  });
}

export function verifyConsentProof(token: string): AuthenticatedAccount {
  try {
    const payload = jwt.verify(token, signingKey(), {
      algorithms: ['HS256'],
      audience: AUDIENCE,
      issuer: ISSUER,
      maxAge: CONSENT_PROOF_TTL_SECONDS,
    });
    if (
      typeof payload === 'string' ||
      payload.purpose !== PURPOSE ||
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      typeof payload.email !== 'string' ||
      !payload.email ||
      typeof payload.exp !== 'number'
    ) {
      throw new Error('invalid_consent_subject');
    }
    return { id: payload.sub, email: payload.email };
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Verify your email again before saving consent.', {
      reason: 'consent_proof_invalid',
    });
  }
}
