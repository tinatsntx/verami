import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IntakeLayout } from "../IntakeLayout";

const { state, rcfaStatus, setCurrentStep } = vi.hoisted(() => ({
  state: { submitted: true }, rcfaStatus: vi.fn(), setCurrentStep: vi.fn(),
}));
vi.mock("../../../api/rcfa", () => ({ getRcfaStatus: rcfaStatus }));
vi.mock("../../../config/featureFlags", () => ({ FEATURE_RCFA_ENABLED: true }));
vi.mock("../../../hooks/useSession", () => ({ useSession: () => ({ session: { user: { intakeComplete: state.submitted }, intake: { status: state.submitted ? "SUBMITTED" : "DRAFT" } } }) }));
vi.mock("../../../hooks/useAuthSession", () => ({ useAuthSession: () => ({ session: { user: { id: "synthetic" } } }) }));
vi.mock("../../../hooks/useIntakeWizard", () => ({ useIntakeWizard: () => ({
  setCurrentStep, currentStep: "account", validationErrors: {}, sessionReauthStatus: "idle", saveDraft: vi.fn(), saving: false, loadingDraft: false,
}) }));
vi.mock("../../../components/SignedInBar", () => ({ SignedInBar: () => null }));

describe("IntakeLayout saved progress", () => {
  beforeEach(() => { state.submitted = true; rcfaStatus.mockReset(); window.scrollTo = vi.fn(); });

  it("shows submitted progress without telling a returning member to start over", async () => {
    rcfaStatus.mockResolvedValue({ latest: { completedAt: "2026-09-25T12:00:00.000Z" } });
    render(<MemoryRouter initialEntries={["/intake/account"]}><IntakeLayout /></MemoryRouter>);
    expect(await screen.findByText("RCFA check-in completed. Chemistry is optional.")).toBeInTheDocument();
    expect(screen.getByText("Your profile is submitted")).toBeInTheDocument();
    expect(screen.getAllByText("Saved")).toHaveLength(8);
    expect(screen.getByRole("link", { name: "See my next step" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("link", { name: "Check selfie review status" })).toHaveAttribute("href", "/dashboard/verification");
    expect(screen.queryByText("Action needed")).not.toBeInTheDocument();
    expect(screen.queryByText("Up next")).not.toBeInTheDocument();
  });

  it("offers RCFA when the server says it is unfinished", async () => {
    rcfaStatus.mockResolvedValue({ latest: null });
    render(<MemoryRouter initialEntries={["/intake/account"]}><IntakeLayout /></MemoryRouter>);
    expect(await screen.findByRole("link", { name: "Continue my RCFA check-in" })).toHaveAttribute("href", "/intake/rcfa");
    expect(screen.getAllByText("Saved")).toHaveLength(7);
  });

  it("does not claim RCFA completion when its status fails to load", async () => {
    rcfaStatus.mockRejectedValue(new Error("offline"));
    render(<MemoryRouter initialEntries={["/intake/account"]}><IntakeLayout /></MemoryRouter>);
    await waitFor(() => expect(rcfaStatus).toHaveBeenCalled());
    expect(screen.queryByText(/RCFA check-in completed/)).not.toBeInTheDocument();
    expect(screen.getAllByText("Saved")).toHaveLength(7);
  });

  it("does not mark draft answers as submitted", () => {
    state.submitted = false;
    render(<MemoryRouter initialEntries={["/intake/account"]}><IntakeLayout /></MemoryRouter>);
    expect(screen.queryByText("Your profile is submitted")).not.toBeInTheDocument();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    expect(rcfaStatus).not.toHaveBeenCalled();
  });
});
