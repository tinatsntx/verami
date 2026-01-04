type GeoPoint = {
  label: string;
  latitude: number;
  longitude: number;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  countryCode?: string | null;
};

type GeoQueryOptions = {
  limit?: number;
  countryCode?: string;
};

const MAPBOX_TOKEN =
  process.env.MAPBOX_ACCESS_TOKEN?.trim() ||
  process.env.MAPBOX_TOKEN?.trim() ||
  process.env.MAPBOX_API_KEY?.trim() ||
  "";

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";

const buildUserAgent = () => {
  const support = process.env.APP_SUPPORT_EMAIL?.trim() || process.env.MAIL_REPLY_TO?.trim() || "support@verami.app";
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) {
    return `verami-intake (${appUrl}; ${support})`;
  }
  return `verami-intake (${support})`;
};

const normalizeText = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const toNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const clampLimit = (value?: number) => {
  if (!value || !Number.isFinite(value)) return 5;
  return Math.min(10, Math.max(1, Math.round(value)));
};

const mapboxFeatureToPoint = (feature: any): GeoPoint | null => {
  if (!feature || !Array.isArray(feature.center) || feature.center.length < 2) {
    return null;
  }
  const longitude = toNumber(feature.center[0]);
  const latitude = toNumber(feature.center[1]);
  if (latitude == null || longitude == null) {
    return null;
  }
  const label = normalizeText(feature.place_name) ?? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

  const context = Array.isArray(feature.context) ? feature.context : [];
  const place = context.find((item: any) => typeof item?.id === "string" && item.id.startsWith("place."));
  const region = context.find((item: any) => typeof item?.id === "string" && item.id.startsWith("region."));
  const postcode = context.find((item: any) => typeof item?.id === "string" && item.id.startsWith("postcode."));
  const country = context.find((item: any) => typeof item?.id === "string" && item.id.startsWith("country."));

  return {
    label,
    latitude,
    longitude,
    city: normalizeText(place?.text) ?? normalizeText(feature.text),
    region: normalizeText(region?.text),
    postalCode: normalizeText(postcode?.text),
    country: normalizeText(country?.text),
    countryCode: normalizeText(country?.short_code)?.toUpperCase() ?? null,
  };
};

const nominatimToPoint = (entry: any): GeoPoint | null => {
  if (!entry) return null;
  const latitude = toNumber(entry.lat);
  const longitude = toNumber(entry.lon);
  if (latitude == null || longitude == null) return null;

  const address = typeof entry.address === "object" && entry.address !== null ? entry.address : {};
  const label = normalizeText(entry.display_name) ?? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
  const city =
    normalizeText((address as any).city) ??
    normalizeText((address as any).town) ??
    normalizeText((address as any).village) ??
    normalizeText((address as any).hamlet) ??
    normalizeText((address as any).county);
  const region =
    normalizeText((address as any).state) ??
    normalizeText((address as any).region) ??
    normalizeText((address as any).state_district);
  const postalCode = normalizeText((address as any).postcode);
  const country = normalizeText((address as any).country);
  const countryCode = normalizeText((address as any).country_code)?.toUpperCase() ?? null;

  return {
    label,
    latitude,
    longitude,
    city,
    region,
    postalCode,
    country,
    countryCode,
  };
};

async function mapboxGeocode(query: string, options: GeoQueryOptions = {}): Promise<GeoPoint[]> {
  const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`);
  url.searchParams.set("access_token", MAPBOX_TOKEN);
  url.searchParams.set("limit", clampLimit(options.limit).toString());
  url.searchParams.set("types", "postcode,place,locality,neighborhood,address");
  url.searchParams.set("language", "en");
  if (options.countryCode) {
    url.searchParams.set("country", options.countryCode);
  }

  const response = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`mapbox geocode failed (${response.status})`);
  }
  const payload = (await response.json()) as { features?: any[] };
  return (payload.features ?? [])
    .map(mapboxFeatureToPoint)
    .filter((entry): entry is GeoPoint => entry !== null);
}

async function mapboxReverse(latitude: number, longitude: number): Promise<GeoPoint | null> {
  const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${longitude},${latitude}.json`);
  url.searchParams.set("access_token", MAPBOX_TOKEN);
  url.searchParams.set("limit", "1");
  url.searchParams.set("types", "postcode,place,locality,neighborhood,address");
  url.searchParams.set("language", "en");
  const response = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`mapbox reverse failed (${response.status})`);
  }
  const payload = (await response.json()) as { features?: any[] };
  const first = payload.features?.[0];
  return mapboxFeatureToPoint(first);
}

async function nominatimGeocode(query: string, options: GeoQueryOptions = {}): Promise<GeoPoint[]> {
  const url = new URL(`${NOMINATIM_BASE}/search`);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", clampLimit(options.limit).toString());
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("q", query);
  if (options.countryCode) {
    url.searchParams.set("countrycodes", options.countryCode.toLowerCase());
  }

  const response = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
      "User-Agent": buildUserAgent(),
    },
  });
  if (!response.ok) {
    throw new Error(`nominatim geocode failed (${response.status})`);
  }
  const payload = (await response.json()) as any[];
  return payload.map(nominatimToPoint).filter((entry): entry is GeoPoint => entry !== null);
}

async function nominatimReverse(latitude: number, longitude: number): Promise<GeoPoint | null> {
  const url = new URL(`${NOMINATIM_BASE}/reverse`);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", latitude.toString());
  url.searchParams.set("lon", longitude.toString());
  url.searchParams.set("addressdetails", "1");

  const response = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
      "User-Agent": buildUserAgent(),
    },
  });
  if (!response.ok) {
    throw new Error(`nominatim reverse failed (${response.status})`);
  }
  const payload = await response.json();
  return nominatimToPoint(payload);
}

export async function geocodeAddress(query: string, options: GeoQueryOptions = {}): Promise<GeoPoint[]> {
  if (!query.trim()) return [];
  if (MAPBOX_TOKEN) {
    return mapboxGeocode(query, options);
  }
  return nominatimGeocode(query, options);
}

export async function reverseGeocode(latitude: number, longitude: number): Promise<GeoPoint | null> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (MAPBOX_TOKEN) {
    return mapboxReverse(latitude, longitude);
  }
  return nominatimReverse(latitude, longitude);
}

export type { GeoPoint };
