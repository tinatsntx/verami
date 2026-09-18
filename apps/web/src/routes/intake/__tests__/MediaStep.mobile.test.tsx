import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaStep } from "../MediaStep";
import { createEmptyDraft } from "../../../schemas/intake";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  fetchPhotos: vi.fn(),
  removePhoto: vi.fn(),
  status: vi.fn(),
  update: vi.fn(),
  uploadPhoto: vi.fn(),
}));
vi.mock("../../../hooks/useSession", () => ({ useSession: () => ({ session: { user: { id: "test-user" } } }) }));
vi.mock("../../../hooks/useIntakeWizard", () => ({ useIntakeWizard: () => ({ draft: createEmptyDraft(), updateDraft: mocks.update, validateSection: () => true, setCurrentStep: vi.fn(), saveDraft: vi.fn(), saving: false, validationErrors: {}, fieldErrors: {} }) }));
vi.mock("../../../api/identity", async () => ({ ...await vi.importActual<typeof import("../../../api/identity")>("../../../api/identity"), createSelfieSession: mocks.create, fetchIdentityStatus: mocks.status }));
vi.mock("../../../api/dashboard", () => ({
  fetchDashboardProfilePhotos: mocks.fetchPhotos,
  removeDashboardProfilePhoto: mocks.removePhoto,
  uploadDashboardProfilePhoto: mocks.uploadPhoto,
}));

describe("mobile selfie setup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchPhotos.mockResolvedValue({ ok: true, photos: [], limit: 3, remaining: 3, tier: "FREE_CORE" });
    mocks.status.mockResolvedValue({ phoneVerified: true, selfieStatus: "none", selfieReview: { enabled: true, requiredForIntake: true }, faceCheck: { enabled: false }, ageGate: { enabled: false }, idAgeCheck: { enabled: false } });
  });

  it("offers a direct camera link while retaining verification gating and an optional QR code", async () => {
    mocks.create.mockResolvedValue({ token: "test-token", captureUrl: "https://example.com/verify/selfie?token=test-token" });
    render(<MemoryRouter><MediaStep /></MemoryRouter>);
    await userEvent.click(await screen.findByRole("button", { name: "Prepare selfie camera" }));
    expect(mocks.create).toHaveBeenCalledWith("test-user");
    expect(await screen.findByRole("link", { name: "Open camera on this device" })).toHaveAttribute("href", "https://example.com/verify/selfie?token=test-token");
    expect(screen.getByText("Use another phone instead").closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Save and continue" })).toBeDisabled();
  });

  it("opens a device image picker and uploads the selected photo during intake", async () => {
    mocks.uploadPhoto.mockResolvedValue({
      ok: true,
      photos: ["https://api.example.com/uploads/profile-photos/test-user/photo.jpg"],
      limit: 3,
      remaining: 2,
      tier: "FREE_CORE",
    });
    render(<MemoryRouter><MediaStep /></MemoryRouter>);

    const picker = await screen.findByLabelText("Choose a photo from your device");
    expect(picker).toHaveAttribute("type", "file");
    expect(picker).toHaveAttribute("accept", expect.stringContaining("image/heic"));

    const file = new File(["photo-bytes"], "portrait.jpg", { type: "image/jpeg" });
    await userEvent.upload(picker, file);

    expect(mocks.uploadPhoto).toHaveBeenCalledWith(file);
    expect(await screen.findByRole("img", { name: "Profile photo 1" })).toHaveAttribute(
      "src",
      "https://api.example.com/uploads/profile-photos/test-user/photo.jpg",
    );
    expect(screen.getByText("Photo added from your device.")).toBeInTheDocument();
  });
});
