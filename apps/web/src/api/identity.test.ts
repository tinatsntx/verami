// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  clearBackendToken: vi.fn(),
  ensureBackendToken: vi.fn(),
  getSession: vi.fn(),
}));

const inviteMocks = vi.hoisted(() => ({
  readInviteToken: vi.fn(),
}));

vi.mock("../lib/authClient", () => authMocks);
vi.mock("../lib/inviteStorage", () => inviteMocks);

import { getChemistryScanSessionStatus, updateChemistryScanSessionSelection } from "./identity";

describe("chemistry mobile session api", () => {
  beforeEach(() => {
    authMocks.clearBackendToken.mockReset();
    authMocks.ensureBackendToken.mockReset().mockResolvedValue("mobile-session-token");
    authMocks.getSession.mockReset();
    inviteMocks.readInviteToken.mockReset().mockReturnValue(null);
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads chemistry session status from the provided api base", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            status: "active",
            expiresAt: "2026-03-24T18:00:00.000Z",
            uploadedCount: 0,
            selectedPhotoCount: 2,
            selectedPhotoIds: ["chem_1", "chem_2"],
            bodyConsentAt: null,
            availablePhotos: [
              { id: "chem_1", url: "https://images.example.com/chem-1.jpg" },
              { id: "chem_2", url: "https://images.example.com/chem-2.jpg" },
            ],
            modules: {
              visualAttraction: true,
              styleTrendFit: true,
              premiumPolishCues: true,
              bodyPresentation: false,
            },
            version: "v2",
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const response = await getChemistryScanSessionStatus("scan-token", {
      apiBaseUrl: "https://api.verami.app",
    });

    expect(response.version).toBe("v2");
    expect(response.selectedPhotoIds).toEqual(["chem_1", "chem_2"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.verami.app/api/identity/chemistry/session/scan-token");
  });

  it("updates chemistry session selection with bearer auth and no csrf", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            status: "active",
            expiresAt: "2026-03-24T18:00:00.000Z",
            uploadedCount: 0,
            selectedPhotoCount: 1,
            selectedPhotoIds: ["chem_2"],
            bodyConsentAt: null,
            availablePhotos: [{ id: "chem_2", url: "https://images.example.com/chem-2.jpg" }],
            modules: {
              visualAttraction: true,
              styleTrendFit: false,
              premiumPolishCues: true,
              bodyPresentation: false,
            },
            version: "v2",
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await updateChemistryScanSessionSelection({
      token: "scan-token",
      selectedPhotoIds: ["chem_2"],
      modules: {
        visualAttraction: true,
        styleTrendFit: false,
        premiumPolishCues: true,
        bodyPresentation: false,
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.verami.app/api/identity/chemistry/session/scan-token");

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(init.method).toBe("PATCH");
    expect(headers.Authorization).toBe("Bearer mobile-session-token");
    expect(headers["X-CSRF-Token"]).toBeUndefined();
    expect(init.body).toBe(
      JSON.stringify({
        selectedPhotoIds: ["chem_2"],
        modules: {
          visualAttraction: true,
          styleTrendFit: false,
          premiumPolishCues: true,
          bodyPresentation: false,
        },
        bodyPresentationConfirmed: undefined,
      }),
    );
  });
});
