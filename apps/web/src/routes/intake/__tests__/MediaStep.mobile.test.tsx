import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../../../api/http";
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
vi.mock("../../../api/dashboard", async () => ({
  ...await vi.importActual<typeof import("../../../api/dashboard")>("../../../api/dashboard"),
  fetchDashboardProfilePhotos: mocks.fetchPhotos,
  removeDashboardProfilePhoto: mocks.removePhoto,
  uploadDashboardProfilePhoto: mocks.uploadPhoto,
}));

describe("mobile selfie setup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchPhotos.mockResolvedValue({ ok: true, photos: [], photoIds: [], limit: 3, remaining: 3, tier: "FREE_CORE" });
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
    expect(await screen.findByRole("img", { name: "Profile 1" })).toHaveAttribute(
      "src",
      "https://api.example.com/uploads/profile-photos/test-user/photo.jpg",
    );
    expect(screen.getByText("Photo added from your device.")).toBeInTheDocument();
  });

  it("passes a HEIC device selection to the existing upload handler", async () => {
    mocks.uploadPhoto.mockResolvedValue({ ok: true, photos: ["https://api.example.com/converted.jpg"], limit: 3, remaining: 2, tier: "FREE_CORE" });
    render(<MemoryRouter><MediaStep /></MemoryRouter>);
    const file = new File(["synthetic-picker-bytes"], "portrait.heic", { type: "image/heic" });
    await userEvent.upload(await screen.findByLabelText("Choose a photo from your device"), file);
    expect(mocks.uploadPhoto).toHaveBeenCalledWith(file);
    expect(await screen.findByRole("img", { name: "Profile 1" })).toHaveAttribute("src", "https://api.example.com/converted.jpg");
  });

  it("retains the server-loaded photo and announces an upload failure", async () => {
    mocks.fetchPhotos.mockResolvedValue({ ok: true, photos: ["https://api.example.com/saved.jpg"], limit: 3, remaining: 2, tier: "FREE_CORE" });
    mocks.uploadPhoto.mockRejectedValue(new Error("Synthetic upload unavailable"));
    render(<MemoryRouter><MediaStep /></MemoryRouter>);
    expect(await screen.findByRole("img", { name: "Profile 1" })).toHaveAttribute("src", "https://api.example.com/saved.jpg");
    await userEvent.upload(screen.getByLabelText("Choose a photo from your device"), new File(["synthetic"], "new.jpg", { type: "image/jpeg" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Profile 1" })).toHaveAttribute("src", "https://api.example.com/saved.jpg");
    expect(screen.queryByText("Photo added from your device.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Choose a photo from your device")).toBeEnabled();
  });

  it("sends the rendered ID and refreshes a stale selection without retrying", async () => {
    mocks.fetchPhotos.mockResolvedValue({ ok: true, photos: ["https://example.com/a.jpg", "https://example.com/b.jpg"], photoIds: ["id-a", "id-b"], limit: 3 });
    mocks.removePhoto.mockRejectedValue(new HttpError(new Response(JSON.stringify({ error: {
      code: "PHOTO_SELECTION_STALE", details: { photos: ["profile-photos/current.jpg"], photoIds: ["id-current"], limit: 3 },
    } }), { status: 409 })));
    render(<MemoryRouter><MediaStep /></MemoryRouter>);
    await userEvent.click((await screen.findAllByRole("button", { name: "Remove" }))[1]);
    expect(mocks.removePhoto).toHaveBeenCalledWith(1, "id-b");
    expect(await screen.findByText("Your photos changed. Check and try again.")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Profile 1" })).toHaveAttribute("src", expect.stringContaining("/uploads/profile-photos/current.jpg"));
    expect(screen.queryByRole("img", { name: "Profile 2" })).not.toBeInTheDocument();
    expect(mocks.removePhoto).toHaveBeenCalledTimes(1);
    mocks.removePhoto.mockResolvedValue({ ok: true, photos: [], photoIds: [], limit: 3 });
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(mocks.removePhoto).toHaveBeenLastCalledWith(0, "id-current");
    expect(await screen.findByText("Photo removed.")).toBeInTheDocument();
  });

  it("disables removal of legacy photos without IDs", async () => {
    mocks.fetchPhotos.mockResolvedValue({ ok: true, photos: ["https://example.com/legacy.jpg"], limit: 3 });
    render(<MemoryRouter><MediaStep /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "Remove" })).toBeDisabled();
    expect(mocks.removePhoto).not.toHaveBeenCalled();
  });

});
