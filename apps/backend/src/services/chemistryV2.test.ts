import { afterEach, describe, expect, it, vi } from "vitest";

const {
  createResponseMock,
  parseResponseJsonMock,
  shouldUseStubMock,
} = vi.hoisted(() => ({
  createResponseMock: vi.fn(),
  parseResponseJsonMock: vi.fn(),
  shouldUseStubMock: vi.fn(() => true),
}));

vi.mock("../ai/responsesClient", () => ({
  createResponse: createResponseMock,
  parseResponseJson: parseResponseJsonMock,
  shouldUseStub: shouldUseStubMock,
}));

import {
  buildChemistryProfilePhotoId,
  buildChemistrySelectableProfilePhotos,
  computeChemistryV2PairFit,
  generateChemistryInsightsV2,
  parseChemistryConsentV2,
  parseChemistryInsightsV2,
  sanitizeChemistryInsightsV2,
  downloadChemistrySourcePhotoBytes,
} from "./chemistryV2";

afterEach(() => {
  createResponseMock.mockReset();
  parseResponseJsonMock.mockReset();
  shouldUseStubMock.mockReset();
  shouldUseStubMock.mockReturnValue(true);
  delete process.env.CHEMISTRY_V2_PROVIDER;
  delete process.env.OPENAI_API_KEY;
});

describe("chemistry v2 helpers", () => {
  it.each([null, undefined, {}, [], "", { version: "v2" }])("does not fabricate saved insights from %j", (value) => {
    expect(parseChemistryInsightsV2(value)).toBeNull();
  });

  it("reads a completed scan while retaining sensitive-token filtering", () => {
    const stored = sanitizeChemistryInsightsV2({
      provider: "test-provider",
      selectedPhotoIds: ["chem_1"],
      styleTrendFit: { aesthetics: ["classic"], venueSignals: [], polishScore: 60, trendForwardScore: 40 },
    });
    stored.styleTrendFit!.aesthetics.push("ethnicity-coded");
    expect(parseChemistryInsightsV2(stored)?.styleTrendFit?.aesthetics).toEqual(["classic"]);
    expect(parseChemistryInsightsV2(stored)?.generatedAt).toBe(stored.generatedAt);
  });

  it("builds deterministic selectable profile photo ids and filters unsafe remotes", () => {
    const photos = buildChemistrySelectableProfilePhotos(
      [
        "profile-photos/user-1/photo-a.jpg",
        "https://cdn.example.com/photo-b.jpg",
        "http://localhost/internal.jpg",
      ],
      12,
    );

    expect(photos).toHaveLength(1);
    expect(photos[0]?.id).toBe(buildChemistryProfilePhotoId("profile-photos/user-1/photo-a.jpg"));
    expect(photos[0]?.kind).toBe("stored");
  });

  it("never fetches member-controlled remote photo URLs", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(
      downloadChemistrySourcePhotoBytes("https://cdn.example.com/photo-b.jpg"),
    ).rejects.toThrow("chemistry_remote_photo_blocked");
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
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

  it("uses the OpenAI chemistry provider when configured and applies authenticity penalty internally", async () => {
    process.env.CHEMISTRY_V2_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "test-key";
    shouldUseStubMock.mockReturnValue(false);
    createResponseMock.mockResolvedValue({ id: "resp_123" });
    parseResponseJsonMock.mockReturnValue({
      confidence: 0.86,
      authenticity: {
        suspectedHeavyFiltering: true,
        confidencePenalty: 0.18,
      },
      visualAttraction: {
        warmth: 73,
        grooming: 76,
        expressiveness: 68,
        cameraPresence: 72,
        notes: ["warm_expression", "clear_primary_face"],
      },
      styleTrendFit: {
        aesthetics: ["polished", "fashion_forward"],
        trendForwardScore: 66,
        polishScore: 74,
        venueSignals: ["city_social", "date_night"],
      },
      premiumPolishCues: {
        premiumCueLevel: "high",
        notes: ["elevated_presentation", "consistent_polish"],
      },
      bodyPresentation: {
        enabled: true,
        visible: true,
        vibeTags: ["athletic"],
      },
    });

    const insights = await generateChemistryInsightsV2({
      modules: {
        visualAttraction: true,
        styleTrendFit: true,
        premiumPolishCues: true,
        bodyPresentation: false,
      },
      selectedPhotoIds: ["chem_a"],
      photos: [
        {
          id: "chem_a",
          sourceValue: "profile-photos/user-1/photo-a.jpg",
          tags: ["concerts"],
          blurry: false,
          lowLight: false,
          brightness: 118,
          contrast: 25,
          saturation: 48,
          redMean: 124,
          greenMean: 117,
          blueMean: 111,
          faceCoverage: 0.24,
        },
      ],
      providerPhotos: [
        {
          id: "chem_a",
          imageDataUrl: "data:image/jpeg;base64,ZmFrZQ==",
          detail: "low",
        },
      ],
    });

    expect(createResponseMock).toHaveBeenCalledTimes(1);
    expect(insights.provider).toBe("openai_visual_profile_v1");
    expect(insights.authenticity.suspectedHeavyFiltering).toBe(true);
    expect(insights.authenticity.confidencePenalty).toBe(0.18);
    expect(insights.confidence).toBe(0.68);
    expect(insights.bodyPresentation).toBeUndefined();
    expect(insights.styleTrendFit?.aesthetics).toEqual(["polished", "fashion_forward"]);
  });

  it("falls back to the stub provider when the real chemistry provider errors", async () => {
    process.env.CHEMISTRY_V2_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "test-key";
    shouldUseStubMock.mockReturnValue(false);
    createResponseMock.mockRejectedValue(new Error("provider unavailable"));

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
          tags: ["live_music"],
          blurry: false,
          lowLight: false,
          brightness: 120,
          contrast: 27,
          saturation: 54,
          redMean: 124,
          greenMean: 116,
          blueMean: 108,
          faceCoverage: 0.24,
        },
      ],
      providerPhotos: [
        {
          id: "chem_a",
          imageDataUrl: "data:image/jpeg;base64,ZmFrZQ==",
          detail: "low",
        },
      ],
    });

    expect(insights.provider).toBe("stub_visual_profile_v1");
    expect(insights.visualAttraction).toBeTruthy();
  });
});
