// file: src/middleware/requireLaunchGate.ts
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { launchGateConfig } from '../config/launchGate';
import { getRequestIp } from '../services/requestIp';
import {
  evaluateLaunchGate,
  isTexasState,
  isTexasStatewideLaunch,
  isTexasZip,
  normalizeZip
} from '../services/launchGate';
import { lookupIpGeo } from '../services/ipGeo';

const normalizeRiskFlags = (value: unknown): string[] => {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === 'string');
  }
  return [];
};

type StoredLaunchLocation = {
  zip: string | null;
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  city: string | null;
  state: string | null;
};

const EMPTY_LOCATION: StoredLaunchLocation = {
  zip: null,
  lat: null,
  lng: null,
  accuracyMeters: null,
  city: null,
  state: null
};

const US_STATE_CODES = new Set(
  'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' '
  )
);

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const firstString = (...values: unknown[]): string | null => {
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (trimmed) return trimmed;
  }
  return null;
};

const parseZip = (value: unknown): string | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  const exact = normalizeZip(text);
  if (exact) return exact;
  const embedded = text.match(/\b(\d{5})(?:-\d{4})?\b/);
  return embedded?.[1] ?? null;
};

const parseNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const parseCoordinates = (value: unknown): { lat: number; lng: number } | null => {
  if (Array.isArray(value) && value.length >= 2) {
    const lat = parseNumber(value[0]);
    const lng = parseNumber(value[1]);
    return lat !== null && lng !== null ? { lat, lng } : null;
  }
  const object = asRecord(value);
  if (!object) {
    if (typeof value !== 'string') return null;
    const match = value.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/);
    if (!match) return null;
    const lat = parseNumber(match[1]);
    const lng = parseNumber(match[2]);
    return lat !== null && lng !== null ? { lat, lng } : null;
  }

  const lat = parseNumber(object.latitude ?? object.lat);
  const lng = parseNumber(object.longitude ?? object.lng ?? object.lon);
  return lat !== null && lng !== null ? { lat, lng } : null;
};

const parseState = (value: unknown): string | null => {
  const text = firstString(value);
  if (!text) return null;
  if (isTexasState(text)) return text;

  const candidates = text
    .toUpperCase()
    .replace(/[^A-Z]+/g, ' ')
    .split(' ')
    .filter(Boolean);
  return candidates.find((candidate) => US_STATE_CODES.has(candidate)) ?? null;
};

const parseLocationText = (value: unknown): StoredLaunchLocation => {
  const text = firstString(value);
  if (!text) return { ...EMPTY_LOCATION };
  const parts = text.split(/[,|\n]+/).map((part) => part.trim()).filter(Boolean);
  const state = parts.map(parseState).find((candidate): candidate is string => Boolean(candidate)) ?? parseState(text);
  return {
    ...EMPTY_LOCATION,
    zip: parseZip(text),
    city: parts[0] ?? text,
    state
  };
};

const parseLocationRecord = (value: unknown): StoredLaunchLocation => {
  const record = asRecord(value);
  if (!record) return parseLocationText(value);

  const nestedLocation = record.location;
  const nestedRecord = asRecord(nestedLocation);
  const coordinates =
    parseCoordinates(record.coordinates ?? record.coordinate ?? record.point) ??
    parseCoordinates(nestedRecord?.coordinates ?? nestedLocation) ??
    parseCoordinates({
      latitude: record.latitude ?? nestedRecord?.latitude,
      longitude: record.longitude ?? nestedRecord?.longitude
    });
  const coordinatesRecord =
    asRecord(record.coordinates ?? record.coordinate ?? record.point) ??
    asRecord(nestedRecord?.coordinates ?? nestedLocation);
  const accuracyMeters = parseNumber(
    record.accuracyMeters ??
      record.accuracy ??
      nestedRecord?.accuracyMeters ??
      nestedRecord?.accuracy ??
      coordinatesRecord?.accuracyMeters ??
      coordinatesRecord?.accuracy
  );
  const state =
    parseState(record.state) ??
    parseState(record.stateCode) ??
    parseState(record.state_code) ??
    parseState(record.region) ??
    parseState(nestedRecord?.state) ??
    parseState(nestedRecord?.stateCode);
  const city = firstString(record.city, record.cityName, record.city_name, nestedRecord?.city, nestedRecord?.cityName);
  const zip =
    parseZip(record.postalCode) ??
    parseZip(record.postal_code) ??
    parseZip(record.zip) ??
    parseZip(record.zipCode) ??
    parseZip(record.zip_code) ??
    parseZip(nestedRecord?.postalCode) ??
    parseZip(nestedRecord?.postal_code) ??
    parseZip(nestedRecord?.zip);

  return {
    zip,
    lat: coordinates?.lat ?? null,
    lng: coordinates?.lng ?? null,
    accuracyMeters,
    city,
    state
  };
};

const mergeLocation = (primary: StoredLaunchLocation, fallback: StoredLaunchLocation): StoredLaunchLocation => ({
  zip: primary.zip ?? fallback.zip,
  lat: primary.lat ?? fallback.lat,
  lng: primary.lng ?? fallback.lng,
  accuracyMeters: primary.accuracyMeters ?? fallback.accuracyMeters,
  city: primary.city ?? fallback.city,
  state: primary.state ?? fallback.state
});

const readStoredLaunchLocation = async (userId: string): Promise<StoredLaunchLocation> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        profile: { select: { location: true } },
        intakes: {
          orderBy: { updatedAt: 'desc' },
          take: 1,
          select: { payload: true }
        }
      }
    });

    const profileLocation = parseLocationText(user?.profile?.location);
    const intakePayload = asRecord(user?.intakes?.[0]?.payload);
    const intakeLocation = intakePayload
      ? parseLocationRecord(intakePayload.location ?? intakePayload)
      : { ...EMPTY_LOCATION };
    return mergeLocation(intakeLocation, profileLocation);
  } catch (error) {
    // A location lookup must never turn a protected request into a 500. The
    // evaluator can still use a fresh IP signal, and the caller can request a
    // fresh browser location when no reliable signal remains.
    void error;
    return { ...EMPTY_LOCATION };
  }
};

const hasKnownOutsideState = (state: string | null): boolean => {
  if (!state || isTexasState(state)) return false;
  const normalized = state.toUpperCase().replace(/[^A-Z]+/g, ' ').trim();
  return US_STATE_CODES.has(normalized);
};

const normalizeLaunchMode = (value: unknown): 'IN_PILOT' | 'OUT_OF_PILOT' | 'UNKNOWN' | null => {
  if (value === 'IN_PILOT' || value === 'OUT_OF_PILOT' || value === 'UNKNOWN') return value;
  return null;
};

export const requireLaunchGate = () => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }

    // IN_PILOT is durable. Once admitted, an IP change, VPN, or unavailable
    // geo database must not revoke access on a later authenticated request.
    const launchMode = normalizeLaunchMode(req.user.launchMode);
    if (launchMode === 'IN_PILOT') {
      next();
      return;
    }

    const storedLocation = await readStoredLaunchLocation(req.user.id);
    const ipGeo = lookupIpGeo(getRequestIp(req));
    const storedCoordinatesPresent = storedLocation.lat !== null && storedLocation.lng !== null;
    const storedLocationPresent = Boolean(storedLocation.state || storedLocation.zip || storedCoordinatesPresent);

    // IP is only a coarse positive signal for the statewide launch. A foreign
    // or missing/VPN IP alone cannot prove that an authenticated Texas member
    // is outside the state, so do not let it produce a hard waitlist result.
    const ipCountry = ipGeo?.country ? ipGeo.country.toUpperCase() : null;
    const ipIsAllowedCountry = ipCountry
      ? launchGateConfig.allowedCountryCodes.includes(ipCountry)
      : null;
    const hasPositiveTexasIpSignal =
      isTexasState(ipGeo?.region) && ipIsAllowedCountry !== false;
    const evaluatorIpGeo =
      isTexasStatewideLaunch(launchGateConfig) && !storedLocationPresent && !hasPositiveTexasIpSignal
        ? null
        : ipGeo;
    const decision = evaluateLaunchGate({
      lat: storedLocation.lat,
      lng: storedLocation.lng,
      // Older intake payloads did not persist browser accuracy. Treat those
      // coordinates as uncertain up to the configured admission threshold,
      // rather than incorrectly treating a rounded border fix as exact.
      accuracyMeters:
        storedLocation.accuracyMeters ??
        (storedCoordinatesPresent ? launchGateConfig.maxGpsAccuracyMeters : null),
      zip: storedLocation.zip,
      city: storedLocation.city,
      state: storedLocation.state,
      ipGeo: evaluatorIpGeo
    });

    // A recognized non-Texas state is a real coarse outside control. The
    // generic evaluator intentionally treats unknown states as unresolved;
    // tighten that case here without trusting arbitrary free-form text.
    const resolvedMode =
      decision.mode !== 'IN_PILOT' &&
      hasKnownOutsideState(storedLocation.state) &&
      !storedCoordinatesPresent &&
      !isTexasZip(storedLocation.zip)
        ? 'OUT_OF_PILOT'
        : decision.mode;

    if (resolvedMode === 'IN_PILOT') {
      try {
        await prisma.user.update({
          where: { id: req.user.id },
          data: {
            launchMode: 'IN_PILOT',
            launchCheckedAt: new Date(),
            launchRiskFlags: decision.riskFlags
          }
        });
      } catch {
        // Admission is still valid for this request if persistence is
        // temporarily unavailable; the next request can re-evaluate it.
      }
      next();
      return;
    }

    if (resolvedMode === 'UNKNOWN') {
      res.status(428).json({
        ok: false,
        code: 'GEO_REQUIRED',
        pilotRegionName: launchGateConfig.pilotRegionName
      });
      return;
    }

    res.status(403).json({
      ok: false,
      code: 'OUT_OF_PILOT',
      pilotRegionName: launchGateConfig.pilotRegionName,
      waitlistUrl: '/waitlist'
    });
  };
};

export const requireHighTrust = () => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }

    const riskFlags = normalizeRiskFlags(req.user.launchRiskFlags);
    if (riskFlags.includes('GPS_IP_MISMATCH')) {
      res.status(403).json({
        ok: false,
        code: 'ADDITIONAL_VERIFICATION_REQUIRED'
      });
      return;
    }

    next();
  };
};
