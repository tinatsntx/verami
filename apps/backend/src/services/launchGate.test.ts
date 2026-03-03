import { describe, expect, it } from "vitest";

import { launchGateConfig } from "../config/launchGate";
import { evaluateLaunchGate } from "./launchGate";

describe("evaluateLaunchGate", () => {
  it("does not allow pilot access from ZIP-only coarse signal", () => {
    const decision = evaluateLaunchGate({
      zip: "75201",
    });

    expect(decision.allowed).toBe(false);
    expect(decision.mode).toBe("UNKNOWN");
    expect(decision.reasonCodes).toContain("ZIP_IN_PILOT_COARSE");
    expect(decision.reasonCodes).toContain("COARSE_SIGNAL_NEEDS_GEO_CONFIRMATION");
  });

  it("allows pilot access when ZIP and IP coarse region agree", () => {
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
    expect(decision.reasonCodes).toContain("COARSE_SIGNALS_CONSISTENT");
  });

  it("does not let ZIP override an accurate GPS out-of-pilot result", () => {
    const decision = evaluateLaunchGate({
      lat: launchGateConfig.pilotCenterLat + 3,
      lng: launchGateConfig.pilotCenterLng,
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
      lat: launchGateConfig.pilotCenterLat + 3,
      lng: launchGateConfig.pilotCenterLng,
      zip: "75201",
    });

    expect(decision.mode).toBe("UNKNOWN");
    expect(decision.allowed).toBe(false);
    expect(decision.reasonCodes).toContain("LOW_ACCURACY_GPS");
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
