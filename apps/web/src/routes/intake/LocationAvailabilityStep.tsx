import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as L from "leaflet";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { intakeSteps } from "../../config/intakeSteps";
import { geocodeLocations, reverseGeocodeLocation, type GeoResult } from "../../api/geo";

const TIMEZONES = [
  "America/Chicago",
  "America/New_York",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Anchorage",
  "Pacific/Honolulu",
];

const AVAILABILITY_PRESETS = [
  "Weeknights",
  "Weekends",
  "Lunch hours",
  "Early mornings",
  "Flexible",
];

const KM_PER_MILE = 1.60934;
const MAX_TRAVEL_MILES = 310;
const DEFAULT_CENTER = { latitude: 39.5, longitude: -98.35 };
const DEFAULT_ZOOM = 4;
const FOCUSED_ZOOM = 12;
const ZIP_AUTOFILL_MIN = 5;

type Coordinates = { latitude: number; longitude: number };
type TimezoneLabel = (typeof TIMEZONES)[number];

const TIMEZONE_BY_REGION: Record<string, TimezoneLabel> = {
  al: "America/Chicago",
  alaska: "America/Anchorage",
  ak: "America/Anchorage",
  ar: "America/Chicago",
  arkansas: "America/Chicago",
  az: "America/Phoenix",
  arizona: "America/Phoenix",
  ca: "America/Los_Angeles",
  california: "America/Los_Angeles",
  co: "America/Denver",
  colorado: "America/Denver",
  ct: "America/New_York",
  connecticut: "America/New_York",
  dc: "America/New_York",
  de: "America/New_York",
  delaware: "America/New_York",
  fl: "America/New_York",
  florida: "America/New_York",
  ga: "America/New_York",
  georgia: "America/New_York",
  hi: "Pacific/Honolulu",
  hawaii: "Pacific/Honolulu",
  ia: "America/Chicago",
  iowa: "America/Chicago",
  id: "America/Denver",
  idaho: "America/Denver",
  il: "America/Chicago",
  illinois: "America/Chicago",
  in: "America/New_York",
  indiana: "America/New_York",
  ks: "America/Chicago",
  kansas: "America/Chicago",
  ky: "America/New_York",
  kentucky: "America/New_York",
  la: "America/Chicago",
  louisiana: "America/Chicago",
  ma: "America/New_York",
  massachusetts: "America/New_York",
  md: "America/New_York",
  maryland: "America/New_York",
  me: "America/New_York",
  maine: "America/New_York",
  mi: "America/New_York",
  michigan: "America/New_York",
  mn: "America/Chicago",
  minnesota: "America/Chicago",
  mo: "America/Chicago",
  missouri: "America/Chicago",
  ms: "America/Chicago",
  mississippi: "America/Chicago",
  mt: "America/Denver",
  montana: "America/Denver",
  nc: "America/New_York",
  "north carolina": "America/New_York",
  nd: "America/Chicago",
  "north dakota": "America/Chicago",
  ne: "America/Chicago",
  nebraska: "America/Chicago",
  nh: "America/New_York",
  "new hampshire": "America/New_York",
  nj: "America/New_York",
  "new jersey": "America/New_York",
  nm: "America/Denver",
  "new mexico": "America/Denver",
  nv: "America/Los_Angeles",
  nevada: "America/Los_Angeles",
  ny: "America/New_York",
  "new york": "America/New_York",
  oh: "America/New_York",
  ohio: "America/New_York",
  ok: "America/Chicago",
  oklahoma: "America/Chicago",
  or: "America/Los_Angeles",
  oregon: "America/Los_Angeles",
  pa: "America/New_York",
  pennsylvania: "America/New_York",
  ri: "America/New_York",
  "rhode island": "America/New_York",
  sc: "America/New_York",
  "south carolina": "America/New_York",
  sd: "America/Chicago",
  "south dakota": "America/Chicago",
  tn: "America/Chicago",
  tennessee: "America/Chicago",
  tx: "America/Chicago",
  texas: "America/Chicago",
  ut: "America/Denver",
  utah: "America/Denver",
  va: "America/New_York",
  virginia: "America/New_York",
  vt: "America/New_York",
  vermont: "America/New_York",
  wa: "America/Los_Angeles",
  washington: "America/Los_Angeles",
  wi: "America/Chicago",
  wisconsin: "America/Chicago",
  wv: "America/New_York",
  "west virginia": "America/New_York",
  wy: "America/Denver",
  wyoming: "America/Denver",
};

const normalizeCoordinates = (value: unknown): Coordinates | null => {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) {
    const latitude = Number(value[0]);
    const longitude = Number(value[1]);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const latitude = Number(record.latitude);
    const longitude = Number(record.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  return null;
};

const formatResultLabel = (result: GeoResult) => {
  if (result.label) return result.label;
  const parts = [result.city, result.region, result.country, result.postalCode].filter(Boolean);
  return parts.length ? parts.join(", ") : "Pinned location";
};

const normalizeRegionKey = (value?: string | null) => (value ?? "").trim().toLowerCase();

/** Persist a compact state code when geocoding provides one. */
export const normalizeStateFromGeo = (value?: string | null): string | null => {
  const normalized = normalizeRegionKey(value).replace(/\./g, "");
  if (!normalized) return null;
  if (normalized === "tx" || normalized === "texas") return "TX";
  if (/^[a-z]{2}$/.test(normalized)) return normalized.toUpperCase();
  return value?.trim() || null;
};

const resolveTimezoneFromGeo = (result: GeoResult): TimezoneLabel | null => {
  const regionKey = normalizeRegionKey(result.region);
  if (regionKey && TIMEZONE_BY_REGION[regionKey]) {
    return TIMEZONE_BY_REGION[regionKey];
  }

  const countryKey = normalizeRegionKey(result.country);
  const isUs =
    countryKey === "united states" ||
    countryKey === "united states of america" ||
    countryKey === "usa" ||
    countryKey === "us";
  if (!isUs) {
    return null;
  }

  const lng = result.longitude;
  if (!Number.isFinite(lng)) {
    return null;
  }
  if (lng <= -140) return "America/Anchorage";
  if (lng <= -115) return "America/Los_Angeles";
  if (lng <= -102) return "America/Denver";
  if (lng <= -87) return "America/Chicago";
  return "America/New_York";
};

export function LocationAvailabilityStep() {
  const navigate = useNavigate();
  const {
    draft,
    updateDraft,
    validateSection,
    setCurrentStep,
    saveDraft,
    saving,
    validationErrors,
    fieldErrors,
  } = useIntakeWizard();
  const currentIndex = intakeSteps.findIndex((step) => step.id === "location");
  const previous = intakeSteps[currentIndex - 1];
  const next = intakeSteps[currentIndex + 1];
  const cityValue = (draft.location.city ?? "").trim();
  const postalValue = (draft.location.postalCode ?? "").trim();
  const canContinue = Boolean(cityValue && draft.location.availability?.timezone);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const reverseRequestRef = useRef(0);
  const invalidateTimerRef = useRef<number | null>(null);
  const autoLookupRef = useRef<string | null>(null);
  const autoLookupTimerRef = useRef<number | null>(null);
  const applyCoordinatesRef = useRef<
    (point: Coordinates, reason: string, withReverse?: boolean) => void
  >(() => undefined);

  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searchResults, setSearchResults] = useState<GeoResult[]>([]);
  const [activeResultIndex, setActiveResultIndex] = useState<number | null>(null);

  const coordinates = useMemo(
    () => normalizeCoordinates(draft.location.coordinates),
    [draft.location.coordinates],
  );
  const coordinateLat = coordinates?.latitude ?? null;
  const coordinateLng = coordinates?.longitude ?? null;
  const initialCoordinatesRef = useRef<Coordinates | null>(coordinates);

  const setMapPoint = useCallback((point: Coordinates, zoom = FOCUSED_ZOOM) => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    const container = map.getContainer?.();
    if (!container || !container.isConnected) return;
    marker.setLatLng([point.latitude, point.longitude]);
    map.setView([point.latitude, point.longitude], zoom, { animate: true });
  }, []);

  const applyCoordinates = useCallback(
    async (point: Coordinates, reason: string, withReverse = false) => {
      updateDraft("location", {
        coordinates: point,
      });
      setMapPoint(point);
      setGeoMessage(reason);
      setGeoError(null);

      if (!withReverse) {
        return;
      }

      const requestId = ++reverseRequestRef.current;
      try {
        const result = await reverseGeocodeLocation(point.latitude, point.longitude);
        if (reverseRequestRef.current !== requestId) {
          return;
        }
        if (!result) {
          setGeoMessage(reason);
          return;
        }
        const nextCity = result.city ?? draft.location.city ?? "";
        const nextState = normalizeStateFromGeo(result.region) ?? draft.location.state ?? "";
        const nextPostal = result.postalCode ?? draft.location.postalCode ?? "";
        const currentTimezone = (draft.location.availability?.timezone ?? "").trim();
        const nextTimezone = resolveTimezoneFromGeo(result);
        const shouldSetTimezone = !currentTimezone && Boolean(nextTimezone);
        const timezonePatch =
          shouldSetTimezone && nextTimezone
            ? {
                availability: {
                  ...(draft.location.availability ?? {}),
                  timezone: nextTimezone,
                },
              }
            : {};
        updateDraft("location", {
          city: nextCity || draft.location.city,
          state: nextState || draft.location.state,
          postalCode: nextPostal || draft.location.postalCode,
          ...timezonePatch,
        });
        setGeoMessage(`Pinned ${formatResultLabel(result)}`);
      } catch {
        if (reverseRequestRef.current === requestId) {
          setGeoMessage(reason);
        }
      }
    },
    [draft.location.availability, draft.location.city, draft.location.postalCode, draft.location.state, setMapPoint, updateDraft],
  );

  useEffect(() => {
    applyCoordinatesRef.current = (point, reason, withReverse) => {
      void applyCoordinates(point, reason, withReverse);
    };
  }, [applyCoordinates]);

  const applySearchResult = useCallback(
    (result: GeoResult, index: number) => {
      const nextPoint = { latitude: result.latitude, longitude: result.longitude };
      const nextCity = result.city ?? draft.location.city ?? "";
      const nextState = normalizeStateFromGeo(result.region) ?? draft.location.state ?? "";
      const nextPostal = result.postalCode ?? draft.location.postalCode ?? "";
      const currentTimezone = (draft.location.availability?.timezone ?? "").trim();
      const nextTimezone = resolveTimezoneFromGeo(result);
      const shouldSetTimezone = !currentTimezone && Boolean(nextTimezone);
      const timezonePatch =
        shouldSetTimezone && nextTimezone
          ? {
              availability: {
                ...(draft.location.availability ?? {}),
                timezone: nextTimezone,
              },
            }
          : {};
      updateDraft("location", {
        city: nextCity || draft.location.city,
        state: nextState || draft.location.state,
        postalCode: nextPostal || draft.location.postalCode,
        coordinates: nextPoint,
        ...timezonePatch,
      });
      setActiveResultIndex(index);
      setMapPoint(nextPoint);
      setGeoMessage(`Pinned ${formatResultLabel(result)}`);
      setGeoError(null);
    },
    [draft.location.availability, draft.location.city, draft.location.postalCode, draft.location.state, setMapPoint, updateDraft],
  );

  const handleFindOnMap = useCallback(async () => {
    const query = [postalValue, cityValue].filter(Boolean).join(" ").trim();
    if (!query) {
      setGeoError("Enter a city or postal code to find your location.");
      setGeoMessage(null);
      return;
    }
    setSearching(true);
    setGeoError(null);
    setGeoMessage(null);
    try {
      const results = await geocodeLocations(query, { limit: 5 });
      setSearchResults(results);
      if (!results.length) {
        setGeoError("No matching locations found. Try adding a postal code.");
        setActiveResultIndex(null);
        return;
      }
      applySearchResult(results[0], 0);
    } catch {
      setGeoError("We couldn't look up that location right now. Try again.");
    } finally {
      setSearching(false);
    }
  }, [applySearchResult, cityValue, postalValue]);

  useEffect(() => {
    if (autoLookupTimerRef.current) {
      window.clearTimeout(autoLookupTimerRef.current);
      autoLookupTimerRef.current = null;
    }
    const normalizedPostal = postalValue.replace(/\s+/g, "");
    const timezoneValue = (draft.location.availability?.timezone ?? "").trim();
    const needsAutofill = (!cityValue || !timezoneValue) && normalizedPostal.length >= ZIP_AUTOFILL_MIN;
    if (!needsAutofill) {
      return;
    }
    if (autoLookupRef.current === normalizedPostal) {
      return;
    }

    autoLookupTimerRef.current = window.setTimeout(async () => {
      autoLookupRef.current = normalizedPostal;
      try {
        const isUsZip = /^\d{5}(-\d{4})?$/.test(normalizedPostal);
        const results = await geocodeLocations(normalizedPostal, {
          limit: 1,
          ...(isUsZip ? { country: "US" } : {}),
        });
        if (!results.length) {
          return;
        }
        applySearchResult(results[0], 0);
      } catch {
        autoLookupRef.current = null;
      }
    }, 450);

    return () => {
      if (autoLookupTimerRef.current) {
        window.clearTimeout(autoLookupTimerRef.current);
        autoLookupTimerRef.current = null;
      }
    };
  }, [applySearchResult, cityValue, draft.location.availability?.timezone, postalValue]);

  const handleUseMyLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoError("Location services are not available on this device.");
      setGeoMessage(null);
      return;
    }
    setLocating(true);
    setGeoError(null);
    setGeoMessage(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nextPoint = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        void applyCoordinates(nextPoint, "Location updated from your device.", true).finally(() => {
          setLocating(false);
        });
      },
      () => {
        setLocating(false);
        setGeoError("We couldn't access your location. Check your browser permissions.");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }, [applyCoordinates]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) {
      return;
    }

    // Leaflet markers need explicit asset URLs when bundled.
    delete (L.Icon.Default.prototype as { _getIconUrl?: () => void })._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: new URL("leaflet/dist/images/marker-icon-2x.png", import.meta.url).toString(),
      iconUrl: new URL("leaflet/dist/images/marker-icon.png", import.meta.url).toString(),
      shadowUrl: new URL("leaflet/dist/images/marker-shadow.png", import.meta.url).toString(),
    });

    const initialPoint = initialCoordinatesRef.current;
    const startPoint = initialPoint ?? DEFAULT_CENTER;
    const startZoom = initialPoint ? FOCUSED_ZOOM : DEFAULT_ZOOM;
    const map = L.map(mapContainerRef.current, { zoomControl: true }).setView(
      [startPoint.latitude, startPoint.longitude],
      startZoom,
    );
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    const marker = L.marker([startPoint.latitude, startPoint.longitude], { draggable: true }).addTo(map);

    marker.on("dragend", () => {
      const point = marker.getLatLng();
      applyCoordinatesRef.current({ latitude: point.lat, longitude: point.lng }, "Pin updated from map.", true);
    });

    map.on("click", (event: L.LeafletMouseEvent) => {
      marker.setLatLng(event.latlng);
      applyCoordinatesRef.current(
        { latitude: event.latlng.lat, longitude: event.latlng.lng },
        "Pin updated from map.",
        true,
      );
    });

    mapRef.current = map;
    markerRef.current = marker;

    invalidateTimerRef.current = window.setTimeout(() => {
      const container = map.getContainer?.();
      if (!container || !container.isConnected) {
        return;
      }
      map.invalidateSize();
    }, 0);

    return () => {
      if (invalidateTimerRef.current) {
        window.clearTimeout(invalidateTimerRef.current);
        invalidateTimerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (coordinateLat == null || coordinateLng == null) return;
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    const container = map.getContainer?.();
    if (!container || !container.isConnected) return;
    marker.setLatLng([coordinateLat, coordinateLng]);
    map.setView([coordinateLat, coordinateLng], Math.max(map.getZoom(), FOCUSED_ZOOM));
  }, [coordinateLat, coordinateLng]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("location")) return;
    if (next) {
      if (await saveDraft({ currentStep: next.id }) === false) return;
      setCurrentStep(next.id);
      navigate(next.path);
    }
  };

  const toggleAvailability = (value: string) => {
    const current = draft.location.availability?.typicalWeek ?? [];
    const exists = current.includes(value);
    const updated = exists ? current.filter((item) => item !== value) : [...current, value];
    updateDraft("location", {
      availability: {
        ...draft.location.availability,
        typicalWeek: updated,
      },
    });
  };

  const travelMiles =
    draft.location.willingToTravelKm == null
      ? ""
      : Math.round(draft.location.willingToTravelKm / KM_PER_MILE);

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Where are you based and when are you free?</legend>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="city" className="block text-sm font-medium text-slate-700">
              City or neighborhood
            </label>
            <input
              required
              id="city"
              name="city"
              aria-invalid={fieldErrors["location.city"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["location.city"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.location.city ?? ""}
              onChange={(event) => updateDraft("location", { city: event.target.value })}
            />
            {fieldErrors["location.city"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["location.city"]}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="state" className="block text-sm font-medium text-slate-700">
              State or region
            </label>
            <input
              id="state"
              name="state"
              autoComplete="address-level1"
              aria-invalid={fieldErrors["location.state"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["location.state"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.location.state ?? ""}
              onChange={(event) => updateDraft("location", { state: event.target.value })}
            />
            {fieldErrors["location.state"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["location.state"]}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="postalCode" className="block text-sm font-medium text-slate-700">
              Postal or ZIP code
            </label>
            <input
              id="postalCode"
              name="postalCode"
              aria-invalid={fieldErrors["location.postalCode"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["location.postalCode"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.location.postalCode ?? ""}
              onChange={(event) => updateDraft("location", { postalCode: event.target.value })}
            />
            {fieldErrors["location.postalCode"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["location.postalCode"]}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-slate-700">Pin your location</p>
              <p className="text-xs text-slate-500">
                Use a city or postal code to place a pin, then fine-tune for accurate distance matching.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleFindOnMap}
                disabled={searching}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-brand-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {searching ? "Searching..." : "Find on map"}
              </button>
              <button
                type="button"
                onClick={handleUseMyLocation}
                disabled={locating}
                className="rounded-md bg-brand-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {locating ? "Locating..." : "Use my location"}
              </button>
            </div>
          </div>
          {geoError && <p className="text-sm text-red-600">{geoError}</p>}
          {!geoError && geoMessage && <p className="text-sm text-emerald-700">{geoMessage}</p>}
          {searchResults.length > 1 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Suggested matches</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {searchResults.map((result, index) => (
                  <button
                    key={`${result.latitude}-${result.longitude}-${index}`}
                    type="button"
                    onClick={() => applySearchResult(result, index)}
                    className={`rounded-md border px-3 py-2 text-left text-xs font-medium transition ${
                      activeResultIndex === index
                        ? "border-brand-500 bg-brand-50 text-brand-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-brand-300"
                    }`}
                  >
                    {formatResultLabel(result)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="h-64 overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div ref={mapContainerRef} className="h-full w-full" />
          </div>
          <p className="text-xs text-slate-500">Click the map or drag the pin to fine-tune your location.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="timezone" className="block text-sm font-medium text-slate-700">
              Preferred timezone
            </label>
            <select
              required
              id="timezone"
              name="timezone"
              aria-invalid={fieldErrors["location.availability.timezone"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["location.availability.timezone"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.location.availability?.timezone ?? ""}
              onChange={(event) =>
                updateDraft("location", {
                  availability: {
                    ...draft.location.availability,
                    timezone: event.target.value,
                  },
                })
              }
            >
              <option value="" disabled>
                Select timezone
              </option>
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            {fieldErrors["location.availability.timezone"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["location.availability.timezone"]}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="budget" className="block text-sm font-medium text-slate-700">
              Typical date budget
            </label>
            <select
              id="budget"
              name="budget"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              value={draft.location.availability?.budget ?? ""}
              onChange={(event) => {
                const raw = event.target.value as "$" | "$$" | "$$$" | "$$$$" | "";
                updateDraft("location", {
                  availability: {
                    ...(draft.location.availability ?? {}),
                    budget: raw === "" ? undefined : raw,
                  },
                });
              }}
            >
              <option value="">Select range</option>
              <option value="$">$ - Coffee walk</option>
              <option value="$$">$$ - Dinner & experiences</option>
              <option value="$$$">$$$ - Premium evenings</option>
              <option value="$$$$">$$$$ - Luxe outings</option>
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">When do first meetings usually work?</span>
          <div className="flex flex-wrap gap-2">
            {AVAILABILITY_PRESETS.map((preset) => {
              const active = (draft.location.availability?.typicalWeek ?? []).includes(preset);
              return (
                <button
                  type="button"
                  key={preset}
                  onClick={() => toggleAvailability(preset)}
                  className={`rounded-full border px-4 py-2 text-xs font-medium transition ${
                    active
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-300 bg-white text-slate-600 hover:border-brand-300"
                  }`}
                  aria-pressed={active}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="travel" className="block text-sm font-medium text-slate-700">
            How far are you open to traveling for intros? (mi)
          </label>
          <input
            id="travel"
            name="travel"
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_TRAVEL_MILES}
            className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["location.willingToTravelKm"] ? "border-red-500" : "border-slate-300"}`}
            value={travelMiles}
            onChange={(event) => {
              const raw = event.target.value;
              if (!raw) {
                updateDraft("location", { willingToTravelKm: undefined });
                return;
              }
              const miles = Number(raw);
              if (Number.isNaN(miles)) {
                updateDraft("location", { willingToTravelKm: undefined });
                return;
              }
              const km = Math.round(Math.min(500, miles * KM_PER_MILE));
              updateDraft("location", { willingToTravelKm: km });
            }}
          />
          <p className="text-xs text-slate-500">Choose a distance that feels realistic for meeting in person.</p>
          {fieldErrors["location.willingToTravelKm"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["location.willingToTravelKm"]}
            </p>
          )}
        </div>
      </fieldset>

      {validationErrors.location && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.location}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        backLabel="Back"
        onNext={() => undefined}
        nextLabel="Save and continue"
        onSave={() => saveDraft()}
        saving={saving}
        disableNext={!canContinue}
        saveLabel="Save progress"
      />
    </form>
  );
}
