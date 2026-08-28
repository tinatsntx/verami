import { describe, expect, it } from 'vitest';

import { hashDeletedIdentity, tokenWasIssuedAfterDeletion } from './deletedIdentity';

describe('deleted account identity tombstones', () => {
  it('normalizes email addresses into a non-plaintext stable hash', () => {
    const hash = hashDeletedIdentity(' Deleted@Example.com ');

    expect(hash).toBe(hashDeletedIdentity('deleted@example.com'));
    expect(hash).not.toContain('deleted@example.com');
  });

  it('only treats tokens minted after completed deletion as fresh', () => {
    const completedAt = new Date('2026-01-01T00:00:00Z');

    expect(tokenWasIssuedAfterDeletion(completedAt.getTime() / 1000 - 1, completedAt)).toBe(false);
    expect(tokenWasIssuedAfterDeletion(completedAt.getTime() / 1000 + 1, completedAt)).toBe(true);
    expect(tokenWasIssuedAfterDeletion(undefined, completedAt)).toBe(false);
  });
});
