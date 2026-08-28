import { afterEach, describe, expect, it, vi } from 'vitest';

import { prisma } from '../../db/prisma';
import { submitRcfaResponse } from './session';

const sessionFindFirstMock = vi.spyOn(prisma.rcfaAssessmentSession, 'findFirst');

afterEach(() => {
  sessionFindFirstMock.mockReset();
});

describe('RCFA session ownership', () => {
  it('looks up a submitted session within the authenticated user boundary', async () => {
    sessionFindFirstMock.mockResolvedValue(null);

    await expect(
      submitRcfaResponse(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        'item-1',
        { value: 3 },
        1000,
      ),
    ).rejects.toThrow('RCFA session not found');

    expect(sessionFindFirstMock).toHaveBeenCalledWith({
      where: {
        id: '22222222-2222-4222-8222-222222222222',
        userId: '11111111-1111-4111-8111-111111111111',
      },
      include: { responses: true, result: true },
    });
  });
});
