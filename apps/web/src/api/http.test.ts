import { describe, expect, it } from 'vitest';

import { resolveApiBases } from './http';

describe('resolveApiBases', () => {
  it('defaults every production host to the canonical API', () => {
    const resolved = resolveApiBases({
      host: 'verami-intake-web-node.onrender.com',
    });

    expect(resolved.api).toBe('https://api.verami.app');
    expect(resolved.isLegacyIntake).toBe(false);
    expect(resolved.memberApi).toBe('https://api.verami.app');
  });

  it('honors an explicit member API override when provided', () => {
    const resolved = resolveApiBases({
      host: 'verami-intake-web-node.onrender.com',
      explicitMember: 'https://member-api.example.com',
    });

    expect(resolved.api).toBe('https://api.verami.app');
    expect(resolved.memberApi).toBe('https://member-api.example.com');
  });

  it('honors an explicit primary override for local or staging runs', () => {
    const resolved = resolveApiBases({
      explicitPrimary: 'http://127.0.0.1:4010',
    });

    expect(resolved.api).toBe('http://127.0.0.1:4010');
    expect(resolved.memberApi).toBe('http://127.0.0.1:4010');
    expect(resolved.isLegacyIntake).toBe(false);
  });
});
