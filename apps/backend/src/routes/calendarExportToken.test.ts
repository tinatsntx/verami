import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { prisma } from '../db/prisma';
import { createCalendarExportToken, publicRouter } from './calendar';

const snapshotFindUniqueMock = vi.spyOn(prisma.conciergeSnapshot, 'findUnique');

afterEach(() => {
  snapshotFindUniqueMock.mockReset();
});

describe('calendar export capability tokens', () => {
  it('binds a stable token to both the account email and event id', () => {
    const token = createCalendarExportToken('Member@Example.com', 'event-1');

    expect(token).toBe(createCalendarExportToken('member@example.com', 'event-1'));
    expect(token).not.toBe(createCalendarExportToken('other@example.com', 'event-1'));
    expect(token).not.toBe(createCalendarExportToken('member@example.com', 'event-2'));
  });

  it('requires the matching capability before returning an ICS export', async () => {
    snapshotFindUniqueMock.mockResolvedValue({
      data: {
        calendar: {
          confirmations: [
            {
              id: 'event-1',
              title: 'Coffee',
              withName: 'Alex',
              day: 'Fri',
              window: '6-8 pm',
              status: 'confirmed',
            },
          ],
        },
      },
    } as any);
    const app = express().use('/v1/calendar', publicRouter);

    await request(app)
      .get('/v1/calendar/ics')
      .query({ email: 'member@example.com', id: 'event-1' })
      .expect(404);

    const token = createCalendarExportToken('member@example.com', 'event-1');
    const response = await request(app)
      .get('/v1/calendar/ics')
      .query({ email: 'member@example.com', id: 'event-1', token })
      .expect(200);

    expect(response.headers['content-type']).toContain('text/calendar');
    expect(response.text).toContain('SUMMARY:Coffee');
  });
});
