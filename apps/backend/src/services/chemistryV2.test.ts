import { describe, expect, it } from "vitest";

import {
  buildChemistryProfilePhotoId,
  buildChemistrySelectableProfilePhotos,
  computeChemistryV2PairFit,
  generateChemistryInsightsV2,
  parseChemistryConsentV2,
  sanitizeChemistryInsightsV2,
} from "./chemistryV2";

describe("chemistry v2 helpers", () => {
  it("builds deterministic selectable profile photo ids and filters unsafe remotes", () => {
    const photos = buildChemistrySelectableProfilePhotos(
      [
        "profile-photos/user-1/photo-a.jpg",
        "https://cdn.example.com/photo-b.jpg",
        "http://localhost/internal.jpg",
      ],
      12,
    );

    expect(photos).toHaveLength(2);
    expect(photos[0]?.id).toBe(buildChemistryProfilePhotoId("profile-photos/user-1/photo-a.jpg"));
    expect(photos[1]?.kind).toBe("remote");
  });

  it("filters unavailable photo ids from consent payloads", () => {
    const availableId = buildChemistryProfilePhotoId("profile-photos/user-1/photo-a.jpg");
    const parsed = parseChemistryConsentV2(
      {
        enabled: true,
        version: "v2",
        capturedAt: new Date().toISOString(),
        bodyConsentAt: null,
        modules: {
          visualAttraction: true,
          styleTrendFit: true,
          premiumPolishCues: true,
          bodyPresentation: false,
        },
        selectedPhotoIds: [availableId, "missing-photo"],
      },
      [availableId],
    );

    expect(parsed?.selectedPhotoIds).toEqual([availableId]);
  });

  it("strips protected-trait and price-like strings from insights", () => {
    const sanitized = sanitizeChemistryInsightsV2({
      version: "v2",
      provider: "test-provider",
      generatedAt: new Date().toISOString(),
      selectedPhotoIds: ["chem_1"],
      confidence: 0.82,
      authenticity: {
        suspectedHeavyFiltering: false,
        confidencePenalty: 0.12,
      },
      styleTrendFit: {
        aesthetics: ["classic", "ethnicity-coded", "luxury_forward", "$250_blazer"],
        trendForwardScore: 64,
        polishScore: 71,
        venueSignals: ["city_social", "price_signal"],
      },
      premiumPolishCues: {
        premiumCueLevel: "high",
        notes: ["elevated_presentation", "wealth_marker"],
      },
      bodyPresentation: {
        enabled: true,
        visible: true,
        vibeTags: ["athletic", "exact_measurements"],
      },
      exclusions: ["ignored"],
      exactPriceEstimate: 250,
      ethnicityGuess: "hidden",
    });

    expect(sanitized.styleTrendFit?.aesthetics).toEqual(["classic", "luxury_forward"]);
    expect(sanitized.styleTrendFit?.venueSignals).toEqual(["city_social"]);
    expect(sanitized.premiumPolishCues?.notes).toEqual(["elevated_presentation"]);
    expect(sanitized.bodyPresentation?.vibeTags).toEqual(["athletic"]);
    expect("exactPriceEstimate" in (sanitized as Record<string, unknown>)).toBe(false);
    expect("ethnicityGuess" in (sanitized as Record<string, unknown>)).toBe(false);
  });

  it("computes conservative pair fit tokens without a public score construct", () => {
    const fit = computeChemistryV2PairFit(
      {
        version: "v2",
        provider: "stub",
        generatedAt: new Date().toISOString(),
        selectedPhotoIds: ["chem_a"],
        confidence: 0.9,
        authenticity: { suspectedHeavyFiltering: false },
        visualAttraction: { warmth: 68, grooming: 74, expressiveness: 62, cameraPresence: 70, notes: [] },
        styleTrendFit: {
          aesthetics: ["classic", "polished"],
          trendForwardScore: 58,
          polishScore: 72,
          venueSignals: ["city_social"],
        },
        premiumPolishCues: { premiumCueLevel: "high", notes: [] },
        exclusions: [
          "no_sensitive_traits",
          "no_ethnicity_inference",
          "no_exact_price_estimation",
          "no_public_hotness_score",
        ],
      },
      {
        version: "v2",
        provider: "stub",
        generatedAt: new Date().toISOString(),
        selectedPhotoIds: ["chem_b"],
        confidence: 0.88,
        authenticity: { suspectedHeavyFiltering: false },
        visualAttraction: { warmth: 70, grooming: 70, expressiveness: 60, cameraPresence: 68, notes: [] },
        styleTrendFit: {
          aesthetics: ["classic", "polished"],
          trendForwardScore: 60,
          polishScore: 70,
          venueSignals: ["city_social"],
        },
        premiumPolishCues: { premiumCueLevel: "high", notes: [] },
        exclusions: [
          "no_sensitive_traits",
          "no_ethnicity_inference",
          "no_exact_price_estimation",
          "no_public_hotness_score",
        ],
      },
    );

    expect(fit?.score).toBeGreaterThan(0);
    expect(fit?.tokens).toContain("style_fit");
    expect(fit?.tokens).toContain("polish_fit");
  });

  it("only returns insights for the chemistry modules the user selected", async () => {
    const insights = await generateChemistryInsightsV2({
      modules: {
        visualAttraction: true,
        styleTrendFit: false,
        premiumPolishCues: false,
        bodyPresentation: false,
      },
      selectedPhotoIds: ["chem_a"],
      photos: [
        {
          id: "chem_a",
          sourceValue: "profile-photos/user-1/photo-a.jpg",
          tags: ["concerts", "live_music"],
          blurry: false,
          lowLight: false,
          brightness: 124,
          contrast: 28,
          saturation: 52,
          redMean: 124,
          greenMean: 116,
          blueMean: 108,
          faceCoverage: 0.24,
        },
      ],
    });

    expect(insights.visualAttraction).toBeTruthy();
    expect(insights.styleTrendFit).toBeUndefined();
    expect(insights.premiumPolishCues).toBeUndefined();
    expect(insights.bodyPresentation).toBeUndefined();
  });
});
