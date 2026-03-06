import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ChemistryStep } from "../ChemistryStep";
import * as dashboardApi from "../../../api/dashboard";

const navigateMock = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

const fetchDashboardChemistryMock = vi.spyOn(dashboardApi, "fetchDashboardChemistry");
const createDashboardChemistryMobileSessionMock = vi.spyOn(dashboardApi, "createDashboardChemistryMobileSession");

describe("ChemistryStep", () => {
  beforeEach(() => {
    navigateMock.mockReset();
    fetchDashboardChemistryMock.mockReset();
    createDashboardChemistryMobileSessionMock.mockReset();
    sessionStorage.clear();
  });

  it("starts chemistry with selected profile photos and default modules", async () => {
    fetchDashboardChemistryMock
      .mockResolvedValueOnce({
        ok: true,
        chemistry: {
          enabled: true,
          v2Enabled: true,
          status: "off",
          updatedAt: null,
          photoCount: 0,
          maxPhotos: 12,
          consentAt: null,
          hasInsights: false,
          consentVersion: null,
          modules: {
            visualAttraction: true,
            styleTrendFit: true,
            premiumPolishCues: true,
            bodyPresentation: false,
          },
          selectedPhotoIds: [],
          bodyConsentAt: null,
          availablePhotos: [{ id: "photo-1", url: "https://example.com/photo-1.jpg" }],
          insightsVersion: null,
          scan: {
            status: "not_started",
            createdAt: null,
            expiresAt: null,
            uploadedCount: 0,
            mobileDeepLink: null,
            mobileWebLink: null,
            sessionTtlMinutes: 20,
          },
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        chemistry: {
          enabled: true,
          v2Enabled: true,
          status: "pending",
          updatedAt: "2026-03-06T20:00:00.000Z",
          photoCount: 1,
          maxPhotos: 12,
          consentAt: "2026-03-06T20:00:00.000Z",
          hasInsights: false,
          consentVersion: "v2",
          modules: {
            visualAttraction: true,
            styleTrendFit: true,
            premiumPolishCues: true,
            bodyPresentation: false,
          },
          selectedPhotoIds: ["photo-1"],
          bodyConsentAt: null,
          availablePhotos: [{ id: "photo-1", url: "https://example.com/photo-1.jpg" }],
          insightsVersion: null,
          scan: {
            status: "active",
            createdAt: "2026-03-06T20:00:00.000Z",
            expiresAt: "2026-03-06T20:20:00.000Z",
            uploadedCount: 0,
            mobileDeepLink: "verami://chemistry-scan?token=abc",
            mobileWebLink: "https://intake.verami.app/mobile/chemistry-scan?token=abc",
            sessionTtlMinutes: 20,
          },
        },
      });

    createDashboardChemistryMobileSessionMock.mockResolvedValue({
      ok: true,
      token: "abc",
      expiresAt: "2026-03-06T20:20:00.000Z",
      mobileDeepLink: "verami://chemistry-scan?token=abc",
      mobileWebLink: "https://intake.verami.app/mobile/chemistry-scan?token=abc",
      sessionTtlMinutes: 20,
      consent: null,
    });

    render(
      <MemoryRouter>
        <ChemistryStep />
      </MemoryRouter>,
    );

    const user = userEvent.setup();

    await screen.findByText("Included in Chemistry");
    await user.click(screen.getByRole("button", { name: "Continue with Chemistry" }));

    await waitFor(() => {
      expect(createDashboardChemistryMobileSessionMock).toHaveBeenCalledWith({
        selectedPhotoIds: ["photo-1"],
        modules: {
          visualAttraction: true,
          styleTrendFit: true,
          premiumPolishCues: true,
          bodyPresentation: false,
        },
        bodyPresentationConfirmed: false,
      });
    });
    expect(await screen.findByText("Continue Chemistry on your phone")).toBeInTheDocument();
  });

  it("lets members skip chemistry and continue to membership", async () => {
    fetchDashboardChemistryMock.mockResolvedValue({
      ok: true,
      chemistry: {
        enabled: true,
        v2Enabled: true,
        status: "off",
        updatedAt: null,
        photoCount: 0,
        maxPhotos: 12,
        consentAt: null,
        hasInsights: false,
        consentVersion: null,
        modules: {
          visualAttraction: true,
          styleTrendFit: true,
          premiumPolishCues: true,
          bodyPresentation: false,
        },
        selectedPhotoIds: [],
        bodyConsentAt: null,
        availablePhotos: [],
        insightsVersion: null,
        scan: {
          status: "not_started",
          createdAt: null,
          expiresAt: null,
          uploadedCount: 0,
          mobileDeepLink: null,
          mobileWebLink: null,
          sessionTtlMinutes: 20,
        },
      },
    });

    render(
      <MemoryRouter>
        <ChemistryStep />
      </MemoryRouter>,
    );

    const user = userEvent.setup();

    await screen.findByText("Chemistry");
    await user.click(screen.getByRole("button", { name: "Skip for now" }));

    expect(sessionStorage.getItem("verami:rcfa-membership-gate")).toBe("1");
    expect(navigateMock).toHaveBeenCalledWith("/membership?next=%2Fresults");
  });
});
