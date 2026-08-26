import { jest } from '@jest/globals';
import request from 'supertest';

import {
  evaluateLaunchGate,
  isCoordinateInTexas,
  isTexasState,
  isTexasStatewideLaunch,
  isTexasZip
} from '../services/launchGate';
import { launchGateConfig } from '../config/launchGate';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';
import { signAccessToken } from '../lib/jwt';

describe('Texas statewide launch gate', () => {
  const app = createApp();

  test('uses the canonical Texas region by default', () => {
    expect(launchGateConfig.pilotRegionKey).toBe('texas');
    expect(launchGateConfig.pilotRegionName).toBe('Texas');
    expect(launchGateConfig.pilotCenterLat).toBe(31);
    expect(launchGateConfig.pilotCenterLng).toBe(-99.9);
    expect(launchGateConfig.pilotRadiusMiles).toBe(450);
    expect(isTexasStatewideLaunch()).toBe(true);
  });

  test.each([
    ['Houston', 29.7604, -95.3698],
    ['El Paso', 31.7619, -106.485],
    ['Laredo', 27.5036, -99.5076],
    ['Galveston', 29.3, -94.8],
    ['Eagle Pass', 28.7091, -100.4995],
    ['Presidio', 29.56, -104.37],
    ['Brownsville', 25.9017, -97.4975],
    ['Texarkana TX', 33.4251, -94.0477]
  ])('allows accurate GPS in %s statewide', (_city, lat, lng) => {
    expect(isCoordinateInTexas(lat, lng)).toBe(true);
    const decision = evaluateLaunchGate({ lat, lng, accuracyMeters: 20 });
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('IN_PILOT');
  });

  test('allows a low-accuracy Texas fix while retaining its risk flag', () => {
    const decision = evaluateLaunchGate({ lat: 31.7619, lng: -106.485, accuracyMeters: 10000 });
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('IN_PILOT');
    expect(decision.reasonCodes).toContain('GPS_IN_TEXAS_COARSE');
    expect(decision.riskFlags).toContain('LOW_ACCURACY_GPS');
  });

  test.each([
    ['Oklahoma City', 35.4676, -97.5164],
    ['Hobbs', 32.7026, -103.136],
    ['Juarez', 31.6904, -106.4245],
    ['Shreveport', 32.5252, -93.7502],
    ['Las Cruces', 32.319, -106.763],
    ['Texarkana AR', 33.4251, -94.035]
  ])('does not fall back to the old city radius for accurate GPS outside Texas (%s)', (_city, lat, lng) => {
    const decision = evaluateLaunchGate({ lat, lng, accuracyMeters: 20 });
    expect(decision.allowed).toBe(false);
    expect(decision.mode).toBe('OUT_OF_PILOT');
    expect(decision.reasonCodes).toContain('GPS_OUT_OF_TEXAS');
  });

  test.each([
    ['full-ring boundary', 26.032131, -97.758838],
    ['full-ring interior one meter from the boundary', 26.0213, -97.6504]
  ])('keeps GPS-only %s Texas coordinates eligible', (_label, lat, lng) => {
    expect(isCoordinateInTexas(lat, lng)).toBe(true);
    const decision = evaluateLaunchGate({ lat, lng, accuracyMeters: 20 });
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('IN_PILOT');
    expect(decision.reasonCodes).toContain('GPS_IN_TEXAS');
  });

  test('does not hard-block an outside fix whose accuracy circle overlaps the Texas boundary', () => {
    const lat = 31.9016837655;
    const lng = -106.643247735;
    const decision = evaluateLaunchGate({ lat, lng, accuracyMeters: 25 });

    expect(isCoordinateInTexas(lat, lng)).toBe(false);
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('IN_PILOT');
    expect(decision.recommendedNextStep).toBe('CONTINUE');
    expect(decision.reasonCodes).toContain('GPS_NEAR_TEXAS_BOUNDARY');
    expect(decision.reasonCodes).not.toContain('GPS_OUT_OF_TEXAS');
  });

  test('never uses the legacy radius to admit an accurate non-Texas fix', () => {
    const decision = evaluateLaunchGate(
      { lat: 35.4676, lng: -97.5164, accuracyMeters: 20 },
      { ...launchGateConfig, pilotRadiusMiles: 5000 }
    );
    expect(decision.allowed).toBe(false);
    expect(decision.mode).toBe('OUT_OF_PILOT');
    expect(decision.reasonCodes).toContain('GPS_OUT_OF_TEXAS');
  });

  test.each(['73301', '75001-1234', '77001', '79901', '88501'])('allows Texas ZIP %s', (zip) => {
    expect(isTexasZip(zip)).toBe(true);
    const decision = evaluateLaunchGate({ zip });
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('IN_PILOT');
  });

  test.each(['Austin, TX', 'Houston, Texas'])('accepts an embedded Texas suffix in city evidence: %s', (city) => {
    const decision = evaluateLaunchGate({ city });

    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('IN_PILOT');
    expect(decision.reasonCodes).toContain('CITY_STATE_IN_TEXAS');
  });

  test('keeps plain city names and explicit non-Texas state evidence from being treated as Texas', () => {
    expect(evaluateLaunchGate({ city: 'Austin' }).allowed).toBe(false);
    expect(evaluateLaunchGate({ city: 'Austin, TX', state: 'OK' }).allowed).toBe(false);
    expect(evaluateLaunchGate({ city: 'Oklahoma City, OK' }).allowed).toBe(false);
  });

  test('accepts explicit state signals and parses aliases exactly', () => {
    expect(isTexasState('TX')).toBe(true);
    expect(isTexasState('Texas')).toBe(true);
    expect(isTexasState('US-TX')).toBe(true);
    expect(isTexasState('United States, Texas')).toBe(true);
    expect(isTexasState('STATE OF TEXAS')).toBe(true);
    expect(isTexasState('NOT TX')).toBe(false);
    expect(isTexasState('CA')).toBe(false);

    const decision = evaluateLaunchGate({ state: 'TX' });
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('IN_PILOT');
  });

  test('accepts a Texas IP state when browser GPS and ZIP are unavailable', () => {
    const decision = evaluateLaunchGate({
      ipGeo: {
        ip: '203.0.113.10',
        country: 'US',
        region: 'TX',
        city: 'Houston',
        latitude: null,
        longitude: null
      }
    });
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe('IN_PILOT');
  });

  test('does not trust a foreign IP country paired with a Texas region as a Texas signal', () => {
    const decision = evaluateLaunchGate({
      ipGeo: {
        ip: '203.0.113.11',
        country: 'CA',
        region: 'TX',
        city: 'Houston',
        latitude: null,
        longitude: null
      }
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reasonCodes).not.toContain('IP_STATE_IN_TEXAS_COARSE');
  });

  test('does not persist a Texas member to the waitlist endpoint', async () => {
    const waitlistCreate = jest.spyOn(prisma.waitlistEntry, 'create');
    const response = await request(app)
      .post('/v1/launch/waitlist')
      .send({ email: 'texas-member@example.com', state: 'TX' })
      .expect(409);

    expect(response.body.error).toMatchObject({
      code: 'TEXAS_ALREADY_LIVE',
      details: {
        reason: 'TEXAS_ELIGIBLE',
        eligible: true,
        allowed: true,
        needsWaitlist: false,
        recommendedNextStep: 'CONTINUE',
        coverage: 'STATEWIDE'
      }
    });
    expect(waitlistCreate).not.toHaveBeenCalled();
    waitlistCreate.mockRestore();
  });

  test.each(['Austin, TX', 'Houston, Texas'])('does not persist city-only Texas evidence to the waitlist endpoint: %s', async (city) => {
    const waitlistCreate = jest.spyOn(prisma.waitlistEntry, 'create');
    const response = await request(app)
      .post('/v1/launch/waitlist')
      .send({ email: `${city.replace(/[^a-z]+/gi, '-').toLowerCase()}@example.com`, city });

    expect(response.status).toBe(409);
    expect(response.body.error).toMatchObject({
      code: 'TEXAS_ALREADY_LIVE',
      details: {
        reason: 'TEXAS_ELIGIBLE',
        allowed: true,
        needsWaitlist: false,
        recommendedNextStep: 'CONTINUE'
      }
    });
    expect(response.body.error.details.reasonCodes).toContain('CITY_STATE_IN_TEXAS');
    expect(waitlistCreate).not.toHaveBeenCalled();
    waitlistCreate.mockRestore();
  });

  test.each(['Austin, TX', 'Houston, Texas'])(
    'does not persist city-only Texas evidence to the waitlist endpoint: %s',
    async (city) => {
      const waitlistCreate = jest.spyOn(prisma.waitlistEntry, 'create');
      const response = await request(app)
        .post('/v1/launch/waitlist')
        .set('X-Forwarded-For', city.startsWith('Austin') ? '198.51.100.51' : '198.51.100.52')
        .send({ email: `${city.replace(/[^a-z]+/gi, '-').toLowerCase()}@example.com`, city });

      expect(response.status).toBe(409);
      expect(response.body.error).toMatchObject({
        code: 'TEXAS_ALREADY_LIVE',
        details: {
          reason: 'TEXAS_ELIGIBLE',
          allowed: true,
          needsWaitlist: false,
          recommendedNextStep: 'CONTINUE'
        }
      });
      expect(waitlistCreate).not.toHaveBeenCalled();
      waitlistCreate.mockRestore();
    }
  );

  test('does not persist a GPS-near-boundary Texas member to the waitlist endpoint', async () => {
    const waitlistCreate = jest.spyOn(prisma.waitlistEntry, 'create');
    const response = await request(app)
      .post('/v1/launch/waitlist')
      .send({
        email: 'texas-boundary@example.com',
        lat: 31.9016837655,
        lng: -106.643247735,
        accuracyMeters: 25,
        state: 'TX'
      });

    expect(response.status).toBe(409);
    expect(response.body.error).toMatchObject({
      code: 'TEXAS_ALREADY_LIVE',
      details: {
        reason: 'TEXAS_ELIGIBLE',
        eligible: true,
        allowed: true,
        needsWaitlist: false,
        recommendedNextStep: 'CONTINUE'
      }
    });
    expect(response.body.error.details.reasonCodes).toContain('GPS_NEAR_TEXAS_BOUNDARY');
    expect(response.body.error.details.recommendedNextStep).not.toBe('JOIN_WAITLIST');
    expect(waitlistCreate).not.toHaveBeenCalled();
    waitlistCreate.mockRestore();
  });

  test('keeps Texas public and out of the waitlist under restrictive launch env values', async () => {
    const envNames = [
      'LAUNCH_MODE_DEFAULT',
      'PILOT_WAITLIST_ONLY',
      'PILOT_REGION_DISABLED',
      'PILOT_ADMITS_PAUSED',
      'PILOT_INVITES_PAUSED',
      'PILOT_NEW_MEMBER_DAILY_CAP',
      'PILOT_ACTIVE_MEMBER_CAP'
    ] as const;
    const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
    const waitlistCreate = jest.spyOn(prisma.waitlistEntry, 'create');

    try {
      process.env.LAUNCH_MODE_DEFAULT = 'WAITLIST_ONLY';
      process.env.PILOT_WAITLIST_ONLY = 'true';
      process.env.PILOT_REGION_DISABLED = 'true';
      process.env.PILOT_ADMITS_PAUSED = 'true';
      process.env.PILOT_INVITES_PAUSED = 'true';
      process.env.PILOT_NEW_MEMBER_DAILY_CAP = '1';
      process.env.PILOT_ACTIVE_MEMBER_CAP = '1';

      const status = await request(app).get('/v1/launch/status').expect(200);
      expect(status.body).toMatchObject({
        regionKey: 'texas',
        name: 'Texas',
        mode: 'PUBLIC',
        regionEnabled: true,
        enabled: true,
        admitsPaused: false,
        invitesPaused: false,
        newMemberDailyCap: null,
        activeMemberCap: null,
        inviteRequired: false,
        coverage: 'STATEWIDE'
      });

      const statusDecision = await request(app)
        .post('/v1/launch/status')
        .send({ state: 'TX' })
        .expect(200);
      expect(statusDecision.body).toMatchObject({
        allowed: true,
        mode: 'IN_PILOT',
        needsWaitlist: false,
        reason: 'IN_PILOT',
        recommendedNextStep: 'CONTINUE'
      });

      await request(app)
        .post('/v1/launch/waitlist')
        .send({ email: 'texas-restrictive-env@example.com', state: 'TX' })
        .expect(409);
      expect(waitlistCreate).not.toHaveBeenCalled();
    } finally {
      for (const name of envNames) {
        if (previous[name] === undefined) delete process.env[name];
        else process.env[name] = previous[name];
      }
      waitlistCreate.mockRestore();
    }
  });

  test('keeps an authenticated existing admission open with no fresh geo', async () => {
    const userId = 'texas-existing-pilot-user';
    const envNames = [
      'LAUNCH_MODE_DEFAULT',
      'PILOT_WAITLIST_ONLY',
      'PILOT_REGION_DISABLED',
      'PILOT_ADMITS_PAUSED',
      'PILOT_INVITES_PAUSED',
      'PILOT_NEW_MEMBER_DAILY_CAP',
      'PILOT_ACTIVE_MEMBER_CAP'
    ] as const;
    const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
    const userFindUnique = jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      id: userId,
      email: 'existing-texas-member@example.com',
      state: 'VERIFIED_ONBOARDING',
      role: 'MEMBER',
      launchMode: 'IN_PILOT'
    } as any);
    const waitlistCreate = jest.spyOn(prisma.waitlistEntry, 'create');
    const token = signAccessToken({ sub: userId, state: 'VERIFIED_ONBOARDING', role: 'MEMBER' });

    try {
      process.env.LAUNCH_MODE_DEFAULT = 'WAITLIST_ONLY';
      process.env.PILOT_WAITLIST_ONLY = 'true';
      process.env.PILOT_REGION_DISABLED = 'true';
      process.env.PILOT_ADMITS_PAUSED = 'true';
      process.env.PILOT_INVITES_PAUSED = 'true';
      process.env.PILOT_NEW_MEMBER_DAILY_CAP = '1';
      process.env.PILOT_ACTIVE_MEMBER_CAP = '1';

      const statusDecision = await request(app)
        .post('/v1/launch/status')
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(200);
      expect(statusDecision.body).toMatchObject({
        allowed: true,
        mode: 'IN_PILOT',
        needsWaitlist: false,
        reason: 'EXISTING_PILOT',
        recommendedNextStep: 'CONTINUE'
      });

      await request(app)
        .post('/v1/launch/waitlist')
        .set('Authorization', `Bearer ${token}`)
        .send({ email: 'existing-texas-member@example.com' })
        .expect(409);
      expect(waitlistCreate).not.toHaveBeenCalled();
    } finally {
      for (const name of envNames) {
        if (previous[name] === undefined) delete process.env[name];
        else process.env[name] = previous[name];
      }
      userFindUnique.mockRestore();
      waitlistCreate.mockRestore();
    }
  });
});
