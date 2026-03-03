import { describe, expect, it } from "vitest";

import { evaluateLaunchGate, haversineMiles } from "../src/services/launchGate";
import type { LaunchGateConfig } from "../src/config/launchGate";
import type { IpGeo } from "../src/services/ipGeo";

const config: LaunchGateConfig = {
  allowedCountryCodes: ["US"],
  pilotRegionKey: "dfw",
  pilotRegionName: "Dallas-Fort Worth",
  pilotCenterLat: 32.7767,
  pilotCenterLng: -96.797,
  pilotRadiusMiles: 40,
  geoMismatchThresholdMiles: 100,
  maxGpsAccuracyMeters: 5000,
  zipPrefixesInPilot: ["750", "751", "752"],
  pilotCities: [
    "dallas",
    "dallas-fort worth",
    "fort worth",
    "arlington",
    "garland",
    "plano",
    "irving",
    "frisco",
    "mesquite",
  ],
  defaultLaunchMode: "PUBLIC",
  promoteVerifiedWauThreshold: 300,
  promoteMaxReportsPer100Wau: 5,
  promoteMinConsecutiveDays: 3,
};

describe("launch gate utilities", () => {
  it("computes distance between nearby points", () => {
    const miles = haversineMiles(32.7767, -96.797, 32.7767, -96.797);
    expect(miles).toBeCloseTo(0, 5);
  });

  it("allows GPS in pilot even when IP is non-US", () => {
    const ipGeo: IpGeo = {
      ip: "8.8.8.8",
      country: "DE",
      region: "BE",
      city: "Berlin",
      latitude: 52.52,
      longitude: 13.405,
    };

    const decision = evaluateLaunchGate(
      {
        lat: 32.7767,
        lng: -96.797,
        accuracyMeters: 120,
        ipGeo,
      },
      config,
    );

    expect(decision.allowed).toBe(true);
    expect(decision.mode).toBe("IN_PILOT");
    expect(decision.riskFlags).toContain("GPS_IP_MISMATCH");
  });

  it("requires precise geo confirmation when ZIP is in pilot but coarse signals are incomplete", () => {
    const decision = evaluateLaunchGate({ zip: "75201" }, config);
    expect(decision.allowed).toBe(false);
    expect(decision.mode).toBe("UNKNOWN");
    expect(decision.reasonCodes).toContain("ZIP_IN_PILOT_COARSE");
    expect(decision.reasonCodes).toContain("COARSE_SIGNAL_NEEDS_GEO_CONFIRMATION");
  });
});
