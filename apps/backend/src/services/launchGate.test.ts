import { describe, expect, it } from "vitest";

import { launchGateConfig, normalizeLaunchRegionKey } from "../config/launchGate";
import {
  evaluateLaunchGate,
  isCoordinateInTexas,
  isTexasState,
  isTexasZip,
} from "./launchGate";

describe("evaluateLaunchGate", () => {
  it.each(["dfw", "Dallas", "Dallas-Fort-Worth"])("canonicalizes legacy region key %s", (regionKey) => {
    expect(normalizeLaunchRegionKey(regionKey)).toBe("texas");
  });

  it("allows a valid Texas ZIP without requiring GPS permission", () => {
    const decision = evaluateLaunchGate({
      zip: "75201",
    });

    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe("IN_PILOT");
    expect(decision.reasonCodes).toContain("ZIP_IN_TEXAS");
  });

  it("accepts Texas ZIP and IP coarse-region signals", () => {
    const decision = evaluateLaunchGate({
      zip: "75201",
      ipGeo: {
        ip: "203.0.113.10",
        country: "US",
        region: "TX",
        city: "Dallas",
        latitude: launchGateConfig.pilotCenterLat,
        longitude: launchGateConfig.pilotCenterLng,
      },
    });

    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe("IN_PILOT");
    expect(decision.reasonCodes).toContain("ZIP_IN_TEXAS");
  });

  it("does not let ZIP override an accurate GPS out-of-pilot result", () => {
    const decision = evaluateLaunchGate({
      lat: 35.4676,
      lng: -97.5164,
      accuracyMeters: 20,
      zip: "75201",
    });

    expect(decision.allowed).toBe(false);
    expect(decision.mode).toBe("OUT_OF_PILOT");
    expect(decision.reasonCodes).toContain("GPS_OUT_OF_PILOT");
    expect(decision.reasonCodes).not.toContain("ZIP_CITY_OVERRIDE_GPS_OUT_OF_PILOT");
  });

  it("does not treat coordinates without accuracy as confident GPS", () => {
    const decision = evaluateLaunchGate({
      lat: 35.4676,
      lng: -97.5164,
    });

    expect(decision.mode).toBe("UNKNOWN");
    expect(decision.allowed).toBe(false);
    expect(decision.reasonCodes).toContain("LOW_ACCURACY_GPS");
  });

  it.each([
    ["El Paso", 31.7619, -106.485],
    ["Amarillo", 35.222, -101.831],
    ["Dalhart", 36.06, -102.51],
    ["Texarkana", 33.4251, -94.0477],
    ["Galveston", 29.3013, -94.7977],
    ["Laredo", 27.5306, -99.4803],
    ["Eagle Pass", 28.7091, -100.4995],
    ["Presidio", 29.5607, -104.3721],
    ["Beaumont", 30.0802, -94.1266],
    ["Brownsville", 25.9017, -97.4975],
  ])("allows accurate GPS in %s", (_city, lat, lng) => {
    expect(isCoordinateInTexas(lat, lng)).toBe(true);
    const decision = evaluateLaunchGate({ lat, lng, accuracyMeters: 25 });
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe("IN_PILOT");
    expect(decision.reasonCodes).toContain("GPS_IN_TEXAS");
  });

  it.each([
    ["Oklahoma City", 35.4676, -97.5164],
    ["Shreveport", 32.5252, -93.7502],
    ["Las Cruces", 32.319, -106.763],
    ["Texarkana, Arkansas", 33.4251, -94.035],
  ])("does not classify neighboring %s as Texas", (_city, lat, lng) => {
    expect(isCoordinateInTexas(lat, lng)).toBe(false);
    const decision = evaluateLaunchGate({ lat, lng, accuracyMeters: 25 });
    expect(decision.allowed).toBe(false);
    expect(decision.mode).toBe("OUT_OF_PILOT");
    expect(decision.reasonCodes).toContain("GPS_OUT_OF_TEXAS");
      expect(decision.reasonCodes).not.toContain("GPS_IN_PILOT");
    });

  it.each([
    ["full-ring boundary", 26.032131, -97.758838],
    ["full-ring interior one meter from the boundary", 26.0213, -97.6504],
  ])("keeps GPS-only %s Texas coordinates eligible", (_label, lat, lng) => {
    expect(isCoordinateInTexas(lat, lng)).toBe(true);
    const decision = evaluateLaunchGate({ lat, lng, accuracyMeters: 20 });
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe("IN_PILOT");
    expect(decision.reasonCodes).toContain("GPS_IN_TEXAS");
  });

  it("does not hard-block an outside fix whose accuracy circle overlaps the Texas boundary", () => {
    const lat = 31.9016837655;
    const lng = -106.643247735;
    const decision = evaluateLaunchGate({
      lat,
      lng,
      accuracyMeters: 25,
    });

    expect(isCoordinateInTexas(lat, lng)).toBe(false);
    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe("IN_PILOT");
    expect(decision.recommendedNextStep).toBe("CONTINUE");
    expect(decision.recommendedAction).toBe("ALLOW_STEP_UP");
    expect(decision.reasonCodes).toContain("GPS_NEAR_TEXAS_BOUNDARY");
    expect(decision.reasonCodes).not.toContain("GPS_OUT_OF_TEXAS");
  });

  it("does not use a broad legacy radius to admit an accurate GPS point outside Texas", () => {
    const decision = evaluateLaunchGate(
      { lat: 35.4676, lng: -97.5164, accuracyMeters: 25 },
      { ...launchGateConfig, pilotRegionKey: "texas", pilotRadiusMiles: 500 },
    );
    expect(decision.allowed).toBe(false);
    expect(decision.mode).toBe("OUT_OF_PILOT");
    expect(decision.reasonCodes).toContain("GPS_OUT_OF_TEXAS");
    expect(decision.reasonCodes).not.toContain("GPS_IN_PILOT");
    expect(decision.reasonCodes).toContain("GPS_WITHIN_LEGACY_RADIUS");
  });

  it.each(["73301", "75001", "77001", "78701", "79901", "88510"])(
    "recognizes Texas ZIP %s",
    (zip) => {
      expect(isTexasZip(zip)).toBe(true);
      expect(evaluateLaunchGate({ zip }).allowed).toBe(true);
    },
  );

  it.each(["70001", "80014", "88001", "90001", "99999", "7870"])(
    "rejects non-Texas or invalid ZIP %s",
    (zip) => {
      expect(isTexasZip(zip)).toBe(false);
    },
  );

  it.each(["TX", "Texas", "US-TX", "Texas, USA", "TX, United States", "State of Texas"])(
    "accepts exact Texas state value %s",
    (state) => {
    expect(isTexasState(state)).toBe(true);
    expect(evaluateLaunchGate({ state }).allowed).toBe(true);
    },
  );

  it.each(["Austin, TX", "Houston, Texas"])("accepts an embedded Texas suffix in city evidence: %s", (city) => {
    const decision = evaluateLaunchGate({ city });

    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe("IN_PILOT");
    expect(decision.reasonCodes).toContain("CITY_STATE_IN_TEXAS");
  });

  it("keeps plain city names and explicit non-Texas state evidence from being treated as Texas", () => {
    expect(evaluateLaunchGate({ city: "Austin" }).allowed).toBe(false);
    expect(evaluateLaunchGate({ city: "Austin, TX", state: "OK" }).allowed).toBe(false);
    expect(evaluateLaunchGate({ city: "Oklahoma City, OK" }).allowed).toBe(false);
  });

  it.each(["New Texas", "North Texas", "TEXAS COUNTY", "Oklahoma"])(
    "does not accept non-state value %s",
    (state) => {
      expect(isTexasState(state)).toBe(false);
    },
  );

  it("accepts a US IP geolocated to Texas", () => {
    const decision = evaluateLaunchGate({
      ipGeo: {
        ip: "203.0.113.10",
        country: "US",
        region: "TX",
        city: "Austin",
        latitude: 30.2672,
        longitude: -97.7431,
      },
    });
    expect(decision.allowed).toBe(true);
    expect(decision.reasonCodes).toContain("IP_IN_TEXAS");
  });

  it("treats non-US IP as coarse signal requiring geo confirmation", () => {
    const decision = evaluateLaunchGate({
      ipGeo: {
        ip: "203.0.113.99",
        country: "CA",
        region: "ON",
        city: "Toronto",
        latitude: 43.65,
        longitude: -79.38,
      },
    });

    expect(decision.mode).toBe("UNKNOWN");
    expect(decision.allowed).toBe(false);
    expect(decision.reasonCodes).toContain("IP_OUTSIDE_US_COARSE");
  });
});
