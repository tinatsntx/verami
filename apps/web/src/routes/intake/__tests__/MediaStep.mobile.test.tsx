import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { MediaStep } from "../MediaStep";
import { createEmptyDraft } from "../../../schemas/intake";

const mocks = vi.hoisted(() => ({ create: vi.fn(), status: vi.fn(), update: vi.fn() }));
vi.mock("../../../hooks/useSession", () => ({ useSession: () => ({ session: { user: { id: "test-user" } } }) }));
vi.mock("../../../hooks/useIntakeWizard", () => ({ useIntakeWizard: () => ({ draft: createEmptyDraft(), updateDraft: mocks.update, validateSection: () => true, setCurrentStep: vi.fn(), saveDraft: vi.fn(), saving: false, validationErrors: {}, fieldErrors: {} }) }));
vi.mock("../../../api/identity", async () => ({ ...await vi.importActual<typeof import("../../../api/identity")>("../../../api/identity"), createSelfieSession: mocks.create, fetchIdentityStatus: mocks.status }));

describe("mobile selfie setup", () => {
  it("offers a direct camera link while retaining verification gating and an optional QR code", async () => {
    mocks.status.mockResolvedValue({ phoneVerified: true, selfieStatus: "none", selfieReview: { enabled: true, requiredForIntake: true }, faceCheck: { enabled: false }, ageGate: { enabled: false }, idAgeCheck: { enabled: false } });
    mocks.create.mockResolvedValue({ token: "test-token", captureUrl: "https://example.com/verify/selfie?token=test-token" });
    render(<MemoryRouter><MediaStep /></MemoryRouter>);
    await userEvent.click(await screen.findByRole("button", { name: "Prepare selfie camera" }));
    expect(mocks.create).toHaveBeenCalledWith("test-user");
    expect(await screen.findByRole("link", { name: "Open camera on this device" })).toHaveAttribute("href", "https://example.com/verify/selfie?token=test-token");
    expect(screen.getByText("Use another phone instead").closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Save and continue" })).toBeDisabled();
  });
});
