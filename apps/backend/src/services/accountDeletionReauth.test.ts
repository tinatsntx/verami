import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  issueDeletionReauthProof,
  verifyDeletionReauthProof,
  type PrivacyReauthIntent,
} from './accountDeletionService';

const userId = 'synthetic-privacy-owner';
const now = 1792713600000;
const intents: PrivacyReauthIntent[] = ['deletion', 'export', 'cancel_deletion'];

beforeEach(() => {
  vi.stubEnv('ACCOUNT_DELETION_REAUTH_SECRET', 'synthetic-privacy-proof-secret');
  vi.spyOn(Date, 'now').mockReturnValue(now);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('privacy proof scope and timestamp boundary', () => {
  it.each(intents)('accepts the owner proof only for its %s intent', (issuedIntent) => {
    const proof = issueDeletionReauthProof(userId, issuedIntent);
    for (const consumedIntent of intents) {
      const verify = () =>
        verifyDeletionReauthProof(userId, String(proof.timestamp), proof.signature, consumedIntent);
      if (consumedIntent === issuedIntent) expect(verify).not.toThrow();
      else expect(verify).toThrow('could not be verified');
    }
    expect(() =>
      verifyDeletionReauthProof(
        'other-owner',
        String(proof.timestamp),
        proof.signature,
        issuedIntent,
      ),
    ).toThrow();
  });

  it.each([
    undefined,
    '',
    '0',
    '-1',
    `+${now}`,
    `0${now}`,
    ` ${now}`,
    `${now} `,
    `${now}suffix`,
    `${now}.1`,
    `${now}e0`,
    '0x123',
    '9007199254740993',
    'Infinity',
  ])('rejects a noncanonical timestamp %s even with the real signature', (timestamp) => {
    const proof = issueDeletionReauthProof(userId, 'deletion');
    expect(() =>
      verifyDeletionReauthProof(userId, timestamp, proof.signature, 'deletion'),
    ).toThrow();
  });

  it.each([-1, 15 * 60 * 1000 + 1])(
    'rejects a timestamp outside the validity window by age=%s',
    (age) => {
      vi.spyOn(Date, 'now').mockReturnValue(now - age);
      const proof = issueDeletionReauthProof(userId, 'export');
      vi.spyOn(Date, 'now').mockReturnValue(now);
      expect(() =>
        verifyDeletionReauthProof(userId, String(proof.timestamp), proof.signature, 'export'),
      ).toThrow('expired');
    },
  );

  it('rejects the former unscoped signature format', () => {
    const signature = createHmac('sha256', 'synthetic-privacy-proof-secret')
      .update(`${userId}:${now}`)
      .digest('hex');
    expect(() => verifyDeletionReauthProof(userId, String(now), signature, 'deletion')).toThrow();
  });

  it.each([undefined, '', 'forged', ' '.repeat(64)])(
    'rejects missing or invalid signature %s',
    (signature) => {
      expect(() => verifyDeletionReauthProof(userId, String(now), signature, 'deletion')).toThrow();
    },
  );
});
