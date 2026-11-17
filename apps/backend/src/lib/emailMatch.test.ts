import { describe, expect, it } from 'vitest';

import { exactEmailInsensitive } from './emailMatch';

describe('exactEmailInsensitive', () => {
  it('lower-cases and trims ordinary emails without other changes', () => {
    expect(exactEmailInsensitive('  Mary.Smith@Example.TEST ')).toEqual({
      equals: 'mary.smith@example.test',
      mode: 'insensitive',
    });
  });

  it('escapes LIKE wildcards and the escape character', () => {
    expect(exactEmailInsensitive('mary_smith%x\\y@example.test').equals).toBe('mary\\_smith\\%x\\\\y@example.test');
  });
});
