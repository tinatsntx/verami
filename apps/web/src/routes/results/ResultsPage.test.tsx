import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as httpApi from "../../api/http";
import * as rcfaApi from "../../api/rcfa";
import { ResultsPage } from "./ResultsPage";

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
});

