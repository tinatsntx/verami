import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ChemistryStep } from "../ChemistryStep";
import * as dashboardApi from "../../../api/dashboard";

const navigateMock = vi.fn();
const confirmMock = vi.spyOn(window, "confirm");

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

const fetchDashboardChemistryMock = vi.spyOn(dashboardApi, "fetchDashboardChemistry");
const createDashboardChemistryMobileSessionMock = vi.spyOn(dashboardApi, "createDashboardChemistryMobileSession");
const resetDashboardChemistryMock = vi.spyOn(dashboardApi, "resetDashboardChemistry");

const chemistryFixture = (changes: Partial<dashboardApi.DashboardChemistryState> = {}): dashboardApi.DashboardChemistryState => ({
  enabled: true, v2Enabled: true, status: "off", updatedAt: null, photoCount: 0, maxPhotos: 12,
  consentAt: null, hasInsights: false, consentVersion: null,
  modules: { visualAttraction: true, styleTrendFit: true, premiumPolishCues: true, bodyPresentation: false },
  selectedPhotoIds: ["photo-1"], bodyConsentAt: null,
  availablePhotos: [{ id: "photo-1", url: "https://example.com/photo-1.jpg" }], insightsVersion: null,
  scan: { status: "not_started", createdAt: null, expiresAt: null, uploadedCount: 0, mobileDeepLink: null, mobileWebLink: null, sessionTtlMinutes: 20 },
  ...changes,
});

describe("ChemistryStep", () => {
  beforeEach(() => {
    navigateMock.mockReset();
    confirmMock.mockReset();
    confirmMock.mockReturnValue(true);
    fetchDashboardChemistryMock.mockReset();
    createDashboardChemistryMobileSessionMock.mockReset();
    resetDashboardChemistryMock.mockReset();
    sessionStorage.clear();
  });

  it.each([
    { status: "off" as const, consentAt: null },
    { status: "ready" as const, consentAt: null },
    { status: "error" as const, consentAt: "2026-09-25T12:00:00.000Z" },
  ])("does not show active or bypass saving for inconsistent saved state %j", async (changes) => {
    fetchDashboardChemistryMock.mockResolvedValue({ ok: true, chemistry: chemistryFixture({ hasInsights: true, ...changes }) });
    render(<MemoryRouter><ChemistryStep /></MemoryRouter>);
    const continueButton = await screen.findByRole("button", { name: "Continue with Chemistry" });
    await waitFor(() => expect(continueButton).toBeEnabled());
    expect(screen.queryByText(/Chemistry insights are active/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue to membership" })).not.toBeInTheDocument();
  });

  it("enables Continue after the saved photo selection finishes loading", async () => {
    let resolveState!: (value: Awaited<ReturnType<typeof dashboardApi.fetchDashboardChemistry>>) => void;
    fetchDashboardChemistryMock.mockReturnValue(new Promise((resolve) => { resolveState = resolve; }));
    render(<MemoryRouter><ChemistryStep /></MemoryRouter>);
    expect(screen.getByText("Loading Chemistry…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue with Chemistry" })).not.toBeInTheDocument();
    await act(async () => { resolveState({ ok: true, chemistry: chemistryFixture({ status: "error", consentAt: "2026-09-25T12:00:00.000Z", hasInsights: true }) }); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue with Chemistry" })).toBeEnabled());
    expect(createDashboardChemistryMobileSessionMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/Chemistry insights are active/)).not.toBeInTheDocument();
  });

  it("saves separately confirmed body choices instead of navigating past them", async () => {
    const saved = chemistryFixture({ status: "ready", hasInsights: true, consentAt: "2026-09-25T12:00:00.000Z" });
    fetchDashboardChemistryMock.mockResolvedValue({ ok: true, chemistry: saved });
    createDashboardChemistryMobileSessionMock.mockResolvedValue({ ok: true, token: "synthetic", expiresAt: "2026-09-25T13:00:00.000Z", mobileDeepLink: "verami://chemistry-scan", mobileWebLink: "https://example.com/scan", sessionTtlMinutes: 20, consent: null });
    render(<MemoryRouter><ChemistryStep /></MemoryRouter>);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: "Include body presentation" }));
    await user.click(screen.getByRole("button", { name: "I consent" }));
    expect(screen.getByRole("status")).toHaveTextContent("unsaved Chemistry choices");
    const updated = { ...saved, status: "pending" as const, bodyConsentAt: saved.consentAt, modules: { ...saved.modules, bodyPresentation: true } };
    fetchDashboardChemistryMock.mockResolvedValue({ ok: true, chemistry: updated });
    await user.click(screen.getByRole("button", { name: "Save Chemistry changes" }));
    await screen.findByText("Your Chemistry choices are saved. Open the scan below to finish turning on Chemistry.");
    expect(createDashboardChemistryMobileSessionMock).toHaveBeenCalledWith({ selectedPhotoIds: ["photo-1"], modules: updated.modules, bodyPresentationConfirmed: true });
    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: "Include body presentation" })).toBeChecked();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText(/Chemistry insights are active/)).not.toBeInTheDocument();
  });

  it("keeps unsaved body choices through polling and a failed save", async () => {
    const intervalSpy = vi.spyOn(window, "setInterval");
    try {
      fetchDashboardChemistryMock.mockResolvedValue({ ok: true, chemistry: chemistryFixture({ status: "pending", consentAt: "2026-09-25T12:00:00.000Z" }) });
      createDashboardChemistryMobileSessionMock.mockRejectedValue(new Error("offline"));
      render(<MemoryRouter><ChemistryStep /></MemoryRouter>);
      const user = userEvent.setup();
      await user.click(await screen.findByRole("checkbox", { name: "Include body presentation" }));
      await user.click(screen.getByRole("button", { name: "I consent" }));
      const poll = intervalSpy.mock.calls.at(-1)?.[0] as () => void;
      await act(async () => { poll(); });
      expect(screen.getByRole("checkbox", { name: "Include body presentation" })).toBeChecked();
      await user.click(screen.getByRole("button", { name: "Save Chemistry changes" }));
      await screen.findByText(/We couldn't start Chemistry/);
      expect(screen.getByRole("checkbox", { name: "Include body presentation" })).toBeChecked();
      expect(screen.getByRole("status")).toHaveTextContent("unsaved Chemistry choices");
      expect(navigateMock).not.toHaveBeenCalled();
    } finally { intervalSpy.mockRestore(); }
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

  it("shows a redo path when chemistry is ready and resets the intake state", async () => {
    fetchDashboardChemistryMock
      .mockResolvedValueOnce({
        ok: true,
        chemistry: {
          enabled: true,
          v2Enabled: true,
          status: "ready",
          updatedAt: "2026-03-06T20:00:00.000Z",
          photoCount: 2,
          maxPhotos: 12,
          consentAt: "2026-03-06T20:00:00.000Z",
          hasInsights: true,
          consentVersion: "v2",
          modules: {
            visualAttraction: true,
            styleTrendFit: true,
            premiumPolishCues: true,
            bodyPresentation: false,
          },
          selectedPhotoIds: ["photo-1", "photo-2"],
          bodyConsentAt: null,
          availablePhotos: [],
          insightsVersion: "v2",
          scan: {
            status: "completed",
            createdAt: "2026-03-06T20:00:00.000Z",
            expiresAt: "2026-03-06T20:20:00.000Z",
            uploadedCount: 2,
            mobileDeepLink: "verami://chemistry-scan?token=abc",
            mobileWebLink: "https://intake.verami.app/mobile/chemistry-scan?token=abc",
            sessionTtlMinutes: 20,
          },
        },
      })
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
          selectedPhotoIds: ["photo-1"],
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
      });
    resetDashboardChemistryMock.mockResolvedValue({ ok: true, reset: true });

    render(
      <MemoryRouter>
        <ChemistryStep />
      </MemoryRouter>,
    );

    const user = userEvent.setup();

    expect(await screen.findByRole("button", { name: "Redo Chemistry" })).toBeInTheDocument();
    expect(screen.getByText("2 previously selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Redo Chemistry" }));

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalled();
      expect(resetDashboardChemistryMock).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText("Chemistry reset. Choose profile photos and start again whenever you're ready.")).toBeInTheDocument();
    expect(screen.getByText("1/1 selected")).toBeInTheDocument();
  });
});
