import { getJSON } from "./http";

export type GeoResult = {
  label: string;
  city: string | null;
  region: string | null;
  country: string | null;
  postalCode: string | null;
  latitude: number;
  longitude: number;
};

type GeocodeResponse = {
  ok: boolean;
  results: GeoResult[];
};

type ReverseResponse = {
  ok: boolean;
  result: GeoResult | null;
};

export async function geocodeLocations(
  query: string,
  options?: { limit?: number; country?: string },
): Promise<GeoResult[]> {
  const params = new URLSearchParams();
  params.set("query", query);
  if (options?.limit) {
    params.set("limit", String(options.limit));
  }
  if (options?.country) {
    params.set("country", options.country);
  }
  const data = await getJSON<GeocodeResponse>(`/v1/geo/geocode?${params.toString()}`, {
    cache: "no-store",
  });
  return data?.results ?? [];
}

export async function reverseGeocodeLocation(lat: number, lng: number): Promise<GeoResult | null> {
  const params = new URLSearchParams();
  params.set("lat", String(lat));
  params.set("lng", String(lng));
  const data = await getJSON<ReverseResponse>(`/v1/geo/reverse?${params.toString()}`, {
    cache: "no-store",
  });
  return data?.result ?? null;
}
