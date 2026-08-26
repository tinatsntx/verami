import type { NextFunction, Request, Response } from 'express';
import { jest } from '@jest/globals';

import { prisma } from '../lib/prisma';
import * as ipGeoService from '../services/ipGeo';
import { requireLaunchGate } from '../middleware/requireLaunchGate';

const runGate = (request: Request): Promise<{ statusCode?: number; body?: unknown }> =>
  new Promise((resolve, reject) => {
    const responseState = {
      statusCode: undefined as number | undefined,
      body: undefined as unknown
    };
    const response = {
      status(code: number) {
        responseState.statusCode = code;
        return response;
      },
      json(body: unknown) {
        responseState.body = body;
        resolve({ statusCode: responseState.statusCode, body: responseState.body });
        return response;
      }
    } as unknown as Response;

    void requireLaunchGate()(request, response, ((error?: unknown) => {
      if (error) reject(error);
      else resolve({});
    }) as NextFunction);
  });

const texasIp = {
  ip: '203.0.113.20',
  country: 'US',
  region: 'TX',
  city: 'Houston',
  latitude: null,
  longitude: null
};

const foreignIp = {
  ip: '203.0.113.21',
  country: 'CA',
  region: 'BC',
  city: 'Vancouver',
  latitude: null,
  longitude: null
};

describe('codex requireLaunchGate', () => {
  const findUnique = jest.spyOn(prisma.user, 'findUnique');
  const update = jest.spyOn(prisma.user, 'update');
  const lookup = jest.spyOn(ipGeoService, 'lookupIpGeo');

  beforeEach(() => {
    findUnique.mockResolvedValue({
      profile: { location: null },
      intakes: []
    } as never);
    update.mockResolvedValue({} as never);
    lookup.mockReturnValue(null);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    findUnique.mockRestore();
    update.mockRestore();
    lookup.mockRestore();
  });

  it('keeps an existing IN_PILOT admission durable without re-checking geo', async () => {
    const response = await runGate({
      user: { id: 'existing-texas-member', launchMode: 'IN_PILOT' }
    } as unknown as Request);

    expect(response).toEqual({});
    expect(findUnique).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('uses persisted Texas state when the member has a foreign/VPN IP and stale launch mode', async () => {
    findUnique.mockResolvedValue({
      profile: { location: 'Austin, TX 78701' },
      intakes: []
    } as never);
    lookup.mockReturnValue(foreignIp);

    const response = await runGate({
      headers: { 'x-forwarded-for': '203.0.113.21' },
      socket: { remoteAddress: '203.0.113.21' },
      user: { id: 'texas-member', launchMode: 'OUT_OF_PILOT' }
    } as unknown as Request);

    expect(response).toEqual({});
    expect(update).toHaveBeenCalledWith({
      where: { id: 'texas-member' },
      data: expect.objectContaining({
        launchMode: 'IN_PILOT',
        launchRiskFlags: expect.any(Array)
      })
    });
  });

  it('uses persisted intake ZIP when the IP is missing', async () => {
    findUnique.mockResolvedValue({
      profile: { location: null },
      intakes: [{ payload: { location: { city: 'Houston', postalCode: '77001' } } }]
    } as never);

    const response = await runGate({
      headers: {},
      socket: { remoteAddress: undefined },
      user: { id: 'texas-zip-member', launchMode: null }
    } as unknown as Request);

    expect(response).toEqual({});
    expect(update).toHaveBeenCalledWith({
      where: { id: 'texas-zip-member' },
      data: expect.objectContaining({ launchMode: 'IN_PILOT' })
    });
  });

  it('lets a fresh Texas IP recover from a stale outside-state value', async () => {
    findUnique.mockResolvedValue({
      profile: { location: 'Oklahoma City, OK' },
      intakes: []
    } as never);
    lookup.mockReturnValue(texasIp);

    const response = await runGate({
      headers: {},
      socket: { remoteAddress: '203.0.113.20' },
      user: { id: 'texas-ip-member', launchMode: 'OUT_OF_PILOT' }
    } as unknown as Request);

    expect(response).toEqual({});
    expect(update).toHaveBeenCalledWith({
      where: { id: 'texas-ip-member' },
      data: expect.objectContaining({ launchMode: 'IN_PILOT' })
    });
  });

  it('does not hard-deny an accuracy-less stored border fix with Texas state evidence', async () => {
    findUnique.mockResolvedValue({
      profile: { location: null },
      intakes: [
        {
          payload: {
            location: {
              state: 'TX',
              coordinates: { latitude: 31.9016837655, longitude: -106.643247735 }
            }
          }
        }
      ]
    } as never);

    const response = await runGate({
      headers: {},
      socket: { remoteAddress: undefined },
      user: { id: 'texas-border-member', launchMode: 'OUT_OF_PILOT' }
    } as unknown as Request);

    expect(response).toEqual({});
    expect(update).toHaveBeenCalledWith({
      where: { id: 'texas-border-member' },
      data: expect.objectContaining({
        launchMode: 'IN_PILOT',
        launchRiskFlags: expect.arrayContaining(['GPS_BOUNDARY_UNCERTAINTY'])
      })
    });
  });

  it('rejects a persisted accurate coordinate outside Texas even when the IP is in Texas', async () => {
    findUnique.mockResolvedValue({
      profile: { location: null },
      intakes: [
        {
          payload: {
            location: {
              city: 'Oklahoma City',
              state: 'OK',
              coordinates: { latitude: 35.4676, longitude: -97.5164 }
            }
          }
        }
      ]
    } as never);
    lookup.mockReturnValue(texasIp);

    const response = await runGate({
      headers: {},
      socket: { remoteAddress: '203.0.113.20' },
      user: { id: 'oklahoma-member', launchMode: 'OUT_OF_PILOT' }
    } as unknown as Request);

    expect(response.statusCode).toBe(403);
    expect(response.body).toMatchObject({ ok: false, code: 'OUT_OF_PILOT' });
    expect(update).not.toHaveBeenCalled();
  });
});
