// file: src/services/ipGeo.ts
import geoip from 'geoip-lite';

export type IpGeo = {
  ip: string;
  country: string | null;
  region: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
};

const normalizeIp = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.length) return null;
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
};

export const lookupIpGeo = (input: string | null | undefined): IpGeo | null => {
  const ip = normalizeIp(input);
  if (!ip) return null;
  const result = geoip.lookup(ip);
  if (!result) return null;
  const [lat, lng] = Array.isArray(result.ll) ? result.ll : [null, null];
  return {
    ip,
    country: result.country ?? null,
    region: result.region ?? null,
    city: result.city ?? null,
    latitude: typeof lat === 'number' ? lat : null,
    longitude: typeof lng === 'number' ? lng : null
  };
};
