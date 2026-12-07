import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft } from "../schemas/intake";

const SYNTHETIC_EMAIL = "synthetic-member@example.com";

const SENT_MESSAGE = `If ${SYNTHETIC_EMAIL} needs verifying, we've sent a link to confirm your email address.`;

const mocks = vi.hoisted(() => ({
  fetchDraft: vi.fn(),
  startEmail: vi.fn(),
  sessionError: null as string | null,
  isTurnstileConfigured: vi.fn(),
  getTurnstileToken: vi.fn(),
}));

vi.mock("../lib/turnstile", () => ({
  isTurnstileConfigured: mocks.isTurnstileConfigured,
  getTurnstileToken: mocks.getTurnstileToken,
}));

vi.mock("./useSession", () => ({
  useSession: () => ({
    session: null,
    status: "unauthenticated",
    loading: false,
    refresh: vi.fn().mockResolvedValue(undefined),
    saveDraft: vi.fn().mockResolvedValue(undefined),
    submitDraft: vi.fn().mockResolvedValue(undefined),
    error: mocks.sessionError,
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

import { HttpError } from "../api/http";
import { IntakeWizardProvider, useIntakeWizard } from "./useIntakeWizard";

function turnstileRejection(reason: "turnstile_required" | "turnstile_failed") {
  const message = "Complete the security check and try again.";
  return new HttpError(
    new Response(
      JSON.stringify({
        error: {
          code: "VALIDATION_ERROR",
          message,
          requestId: null,
          details: { reason, retryable: false, fields: { turnstileToken: [message] } },
        },
      }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    ),
  );
}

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
    mocks.sessionError = null;
    mocks.isTurnstileConfigured.mockReset().mockReturnValue(false);
    mocks.getTurnstileToken.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows non-committal sent copy on the normal path", async () => {
    mocks.startEmail.mockResolvedValue({ ok: true });
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => {
      expect(screen.getByTestId("message")).toHaveTextContent(SENT_MESSAGE);
    });
    expect(screen.getByTestId("status")).toHaveTextContent("sent");
    expect(screen.getByTestId("message")).not.toHaveTextContent(/sign/i);
    expect(screen.getByTestId("message")).not.toHaveTextContent("We sent a link");
    expect(screen.getByTestId("message")).not.toHaveTextContent(/already verified/i);
  });

  it("calls startEmail without a token when Turnstile isn't configured", async () => {
    mocks.startEmail.mockResolvedValue({ ok: true });
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("sent"));
    expect(mocks.getTurnstileToken).not.toHaveBeenCalled();
    expect(mocks.startEmail).toHaveBeenCalledWith(SYNTHETIC_EMAIL, null);
  });

  it("obtains a Turnstile token and passes it to startEmail", async () => {
    mocks.isTurnstileConfigured.mockReturnValue(true);
    mocks.getTurnstileToken.mockResolvedValue("synthetic-turnstile-token");
    mocks.startEmail.mockResolvedValue({ ok: true });
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => expect(screen.getByTestId("message")).toHaveTextContent(SENT_MESSAGE));
    expect(mocks.getTurnstileToken).toHaveBeenCalledWith("email_verification");
    expect(mocks.startEmail).toHaveBeenCalledTimes(1);
    expect(mocks.startEmail).toHaveBeenCalledWith(SYNTHETIC_EMAIL, "synthetic-turnstile-token");
  });

  it("shows the security-check message and skips the API when token acquisition fails", async () => {
    mocks.isTurnstileConfigured.mockReturnValue(true);
    mocks.getTurnstileToken.mockRejectedValue(new Error("turnstile_timeout"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => {
      expect(screen.getByTestId("message")).toHaveTextContent(
        "Security check failed. Please disable blockers/VPN and try again.",
      );
    });
    expect(screen.getByTestId("status")).toHaveTextContent("error");
    expect(mocks.startEmail).not.toHaveBeenCalled();
  });

  it.each(["turnstile_required", "turnstile_failed"] as const)(
    "shows the security-check message when the server rejects the token (%s)",
    async (reason) => {
      mocks.isTurnstileConfigured.mockReturnValue(true);
      mocks.getTurnstileToken.mockResolvedValue("synthetic-turnstile-token");
      mocks.startEmail.mockRejectedValue(turnstileRejection(reason));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const user = await renderWithEmail();

      await user.click(screen.getByRole("button", { name: "Resend" }));

      await waitFor(() => {
        expect(screen.getByTestId("message")).toHaveTextContent("Complete the security check and try again.");
      });
      expect(screen.getByTestId("status")).toHaveTextContent("error");
      expect(screen.getByTestId("message")).not.toHaveTextContent("We couldn't send");
    },
  );

  it("keeps the generic failure copy for a 400 that isn't a Turnstile rejection", async () => {
    mocks.startEmail.mockRejectedValue(
      new HttpError(
        new Response(JSON.stringify({ error: "valid_email_required" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => {
      expect(screen.getByTestId("message")).toHaveTextContent(
        "We couldn't send the verification email. Please try again in a moment.",
      );
    });
    expect(screen.getByTestId("message")).not.toHaveTextContent("security check");
  });

  it.each([
    ["an empty response body", undefined],
    ["an empty object", {}],
    ["ok: false", { ok: false }],
  ])("does not claim a send for %s", async (_label, body) => {
    mocks.startEmail.mockResolvedValue(body);
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("error"));
    expect(screen.getByTestId("message")).toHaveTextContent(
      "We couldn't confirm the verification email was sent. Please try again in a moment.",
    );
    expect(screen.getByTestId("message")).not.toHaveTextContent("We sent a link");
  });

  it("shows the cooldown message when sending is rate limited", async () => {
    const cooldownError = new Error("Please wait 30 seconds before trying again.") as Error & {
      cooldownMs?: number;
    };
    cooldownError.cooldownMs = 30_000;
    mocks.startEmail.mockRejectedValue(cooldownError);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const user = await renderWithEmail();

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() => {
      expect(screen.getByTestId("message")).toHaveTextContent("Please wait 30 seconds before trying again.");
    });
    expect(screen.getByTestId("status")).toHaveTextContent("error");
    expect(screen.getByTestId("message")).not.toHaveTextContent("We couldn't send");
  });

  it("points session errors to the login page instead of an email link", async () => {
    mocks.sessionError = "Your session expired.";
    await renderWithEmail();

    expect(screen.getByTestId("message")).toHaveTextContent(
      "Your session expired. Sign in again from the login page to keep going.",
    );
    expect(screen.getByTestId("message")).not.toHaveTextContent(/verification email/i);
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
