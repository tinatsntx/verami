import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as httpApi from "../../api/http";
import * as rcfaApi from "../../api/rcfa";
import * as verificationApi from "../../api/verification";
import { ResultsPage } from "./ResultsPage";

const navigateMock = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

vi.mock("../../api/feedback", () => ({
  sendFeedback: vi.fn(),
}));

vi.mock("../../hooks/useIntakeWizard", () => ({
  useIntakeWizard: () => null,
}));

vi.mock("../concierge/hooks/useStoredEmail", () => ({
  useStoredEmail: () => "viewer@example.com",
}));

vi.mock("../../api/verification", () => ({
  getVerificationLevelStatus: vi.fn().mockResolvedValue(null),
}));

describe("ResultsPage RCFA gate", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    navigateMock.mockReset();
    vi.mocked(verificationApi.getVerificationLevelStatus).mockResolvedValue(null);
    sessionStorage.clear();
  });

  it("fails closed when RCFA status cannot be verified", async () => {
    vi.spyOn(rcfaApi, "getRcfaStatus").mockRejectedValue(new Error("rcfa unavailable"));
    const getJsonSpy = vi.spyOn(httpApi, "getJSON");

    render(
      <MemoryRouter>
        <ResultsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("We couldn't verify RCFA completion.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue RCFA quick check-in" })).toBeInTheDocument();
    expect(getJsonSpy).not.toHaveBeenCalled();
  });

  it("enforces RCFA completion before membership gating", async () => {
    sessionStorage.setItem("verami:rcfa-membership-gate", "1");
    vi.spyOn(rcfaApi, "getRcfaStatus").mockResolvedValue({ ok: true, latest: null, session: null });
    const getJsonSpy = vi.spyOn(httpApi, "getJSON");

    render(
      <MemoryRouter>
        <ResultsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("RCFA quick check-in is required before matchmaking.")).toBeInTheDocument();
    expect(getJsonSpy).not.toHaveBeenCalled();
  });

  it("routes to membership after RCFA completion when membership gate is set", async () => {
    sessionStorage.setItem("verami:rcfa-membership-gate", "1");
    vi.spyOn(rcfaApi, "getRcfaStatus").mockResolvedValue({
      ok: true,
      latest: { completedAt: "2026-02-17T00:00:00.000Z" },
      session: null,
    });
    const getJsonSpy = vi.spyOn(httpApi, "getJSON");

    render(
      <MemoryRouter>
        <ResultsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith("/membership?next=%2Fresults", { replace: true });
    });
    expect(getJsonSpy).not.toHaveBeenCalled();
  });
});
