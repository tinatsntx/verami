import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft } from "../schemas/intake";

const SYNTHETIC_EMAIL = "synthetic-member@example.com";

const mocks = vi.hoisted(() => ({
  fetchDraft: vi.fn(),
  startEmail: vi.fn(),
}));

vi.mock("./useSession", () => ({
  useSession: () => ({
    session: null,
    status: "unauthenticated",
    loading: false,
    refresh: vi.fn().mockResolvedValue(undefined),
    saveDraft: vi.fn().mockResolvedValue(undefined),
    submitDraft: vi.fn().mockResolvedValue(undefined),
    error: null,
    startEmail: mocks.startEmail,
  }),
}));

vi.mock("./useAuthSession", () => ({
  useAuthSession: () => ({
    session: null,
    loading: false,
    refreshSession: vi.fn(),
    signOut: vi.fn(),
  }),
}));

vi.mock("../api/intakeDraft", () => ({
  fetchIntakeDraft: mocks.fetchDraft,
  saveIntakeDraft: vi.fn(),
  submitIntakeDraftLegacy: vi.fn(),
}));

vi.mock("../api/intakeStatus", () => ({
  setLocalIntakeProgress: vi.fn(),
}));

vi.mock("../api/intakeStorage", () => ({
  writeLocalIntakeDraft: vi.fn(),
}));

import { IntakeWizardProvider, useIntakeWizard } from "./useIntakeWizard";

function Probe() {
  const wizard = useIntakeWizard();
  return (
    <div>
      <button type="button" onClick={() => wizard.updateDraft("account", { email: SYNTHETIC_EMAIL })}>
        Set email
      </button>
      <span data-testid="email">{wizard.draft.account.email}</span>
      <span data-testid="status">{wizard.sessionReauthStatus}</span>
      <span data-testid="message">{wizard.sessionErrorMessage}</span>
      <button type="button" onClick={() => void wizard.resendSessionLink()}>
        Resend
      </button>
    </div>
  );
}

async function renderWithEmail() {
  const user = userEvent.setup();
  render(
    <IntakeWizardProvider>
      <Probe />
    </IntakeWizardProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Set email" }));
  await waitFor(() => expect(screen.getByTestId("email")).toHaveTextContent(SYNTHETIC_EMAIL));
  return user;
}

describe("IntakeWizardProvider resendSessionLink", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    mocks.fetchDraft.mockReset().mockResolvedValue(createEmptyDraft());
    mocks.startEmail.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not claim a link was sent when the email is already verified", async () => {
    mocks.startEmail.mockResolvedValue({ ok: true, alreadyVerified: true });
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => {
      expect(screen.getByTestId("message")).toHaveTextContent(
        "This email is already verified, so we didn't send a new link. Sign in the way you did before.",
      );
    });
    expect(mocks.startEmail).toHaveBeenCalledWith(SYNTHETIC_EMAIL);
    expect(screen.getByTestId("status")).toHaveTextContent("already-verified");
    expect(screen.getByTestId("message")).not.toHaveTextContent("We just emailed");
    expect(screen.getByTestId("message")).not.toHaveTextContent("We sent a link");
  });

  it("confirms the verification email was sent on the normal path", async () => {
    mocks.startEmail.mockResolvedValue({ ok: true });
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => {
      expect(screen.getByTestId("message")).toHaveTextContent(
        `We sent a link to ${SYNTHETIC_EMAIL} to confirm your email address.`,
      );
    });
    expect(screen.getByTestId("status")).toHaveTextContent("sent");
    expect(screen.getByTestId("message")).not.toHaveTextContent(/sign/i);
  });

  it("treats an empty response body as a normal send", async () => {
    mocks.startEmail.mockResolvedValue(undefined);
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("sent"));
  });

  it("shows verification wording when sending fails", async () => {
    mocks.startEmail.mockRejectedValue(new Error("synthetic failure"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => {
      expect(screen.getByTestId("message")).toHaveTextContent(
        "We couldn't send the verification email. Please try again in a moment.",
      );
    });
    expect(screen.getByTestId("status")).toHaveTextContent("error");
  });
});
