import { describe, expect, it } from 'vitest';

import { accountEmailMatches, normalizeAccountEmail } from './authenticatedAccount';

describe('authenticated account email binding', () => {
  it('normalizes ordinary case and whitespace without changing ownership', () => {
    expect(normalizeAccountEmail('  Member@Example.com ')).toBe('member@example.com');
    expect(accountEmailMatches('member@example.com', ' MEMBER@example.com ')).toBe(true);
  });

  it('rejects missing and cross-account email selectors', () => {
    expect(accountEmailMatches('member@example.com', undefined)).toBe(false);
    expect(accountEmailMatches('member@example.com', 'other@example.com')).toBe(false);
  });
});
