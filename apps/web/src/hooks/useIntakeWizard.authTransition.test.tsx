import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft, type IntakeDraft } from "../schemas/intake";

const mocks = vi.hoisted(() => ({
  authSession: { session: null as any, loading: false },
  session: { session: null as any, status: "unauthenticated", loading: false },
  fetchDraft: vi.fn(),
  refreshSession: vi.fn(),
  saveServerDraft: vi.fn(),
  submitServerDraft: vi.fn(),
}));

vi.mock("./useSession", () => ({
  useSession: () => ({
    ...mocks.session,
    refresh: mocks.refreshSession,
    saveDraft: mocks.saveServerDraft,
    submitDraft: mocks.submitServerDraft,
    error: null,
    startEmail: vi.fn(),
  }),
}));

vi.mock("./useAuthSession", () => ({
  useAuthSession: () => ({
    ...mocks.authSession,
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

function makeDraft(displayName: string, email: string): IntakeDraft {
  const draft = createEmptyDraft();
  draft.account.email = email;
  draft.basics.displayName = displayName;
  return draft;
}

function Probe({ onDraftRender }: { onDraftRender?: (draft: IntakeDraft) => void }) {
  const wizard = useIntakeWizard();
  onDraftRender?.(wizard.draft);
  return (
    <div>
      <span data-testid="email">{wizard.draft.account.email}</span>
      <span data-testid="display-name">{wizard.draft.basics.displayName}</span>
      <span data-testid="account-error">{wizard.validationErrors.account}</span>
      <button type="button" onClick={() => void wizard.saveDraft()}>
        Save draft
      </button>
      <button type="button" onClick={() => void wizard.submitDraft()}>
        Submit draft
      </button>
      <button type="button" onClick={() => void wizard.saveDraft({ currentStep: "media" })}>Continue to photos</button>
    </div>
  );
}

function provider(children: ReactNode) {
  return <IntakeWizardProvider>{children}</IntakeWizardProvider>;
}

describe("IntakeWizardProvider authenticated draft transition", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    mocks.authSession.session = null;
    mocks.authSession.loading = false;
    mocks.session.session = null;
    mocks.session.status = "unauthenticated";
    mocks.session.loading = false;
    mocks.fetchDraft.mockReset();
    mocks.refreshSession.mockReset();
    mocks.refreshSession.mockResolvedValue(undefined);
    mocks.saveServerDraft.mockReset();
    mocks.saveServerDraft.mockResolvedValue(undefined);
    mocks.submitServerDraft.mockReset();
    mocks.submitServerDraft.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persists the destination step with the account-owned draft", async () => {
    mocks.session.status = "authenticated";
    mocks.session.session = { user: { id: "owner-1", email: "owner@example.com" } };
    mocks.authSession.session = mocks.session.session;
    mocks.fetchDraft.mockResolvedValue(makeDraft("Owner", "owner@example.com"));
    render(provider(<Probe />));
    await waitFor(() => expect(screen.getByTestId("display-name")).toHaveTextContent("Owner"));
    await userEvent.click(screen.getByRole("button", { name: "Continue to photos" }));
    expect(mocks.saveServerDraft).toHaveBeenCalledWith(expect.objectContaining({
      basics: expect.objectContaining({ displayName: "Owner" }),
    }), "media");
  });

  it("discards a prior browser draft before loading the authenticated account draft", async () => {
    const renderedNames: string[] = [];
    const priorDraft = makeDraft("Prior browser user", "prior@example.com");
    const serverDraft = makeDraft("Account owner", "owner@example.com");
    let resolveServerDraft: (draft: IntakeDraft) => void = () => undefined;
    const pendingServerDraft = new Promise<IntakeDraft>((resolve) => {
      resolveServerDraft = resolve;
    });
    mocks.fetchDraft.mockImplementation((params: { authenticated?: boolean }) =>
      params.authenticated ? pendingServerDraft : Promise.resolve(priorDraft),
    );
    window.localStorage.setItem("email", "prior@example.com");

    const view = render(
      provider(
        <Probe
          onDraftRender={(renderedDraft) =>
            renderedNames.push(renderedDraft.basics.displayName ?? "")
          }
        />,
      ),
    );
    await waitFor(() => {
      expect(screen.getByTestId("display-name")).toHaveTextContent("Prior browser user");
    });

    const authenticatedRenderStart = renderedNames.length;
    await act(async () => {
      mocks.session.status = "authenticated";
      mocks.session.session = {
        user: { id: "owner-1", email: "owner@example.com" },
      };
      mocks.authSession.session = {
        user: { id: "owner-1", email: "owner@example.com" },
      };
      view.rerender(
        provider(
          <Probe
            onDraftRender={(renderedDraft) =>
              renderedNames.push(renderedDraft.basics.displayName ?? "")
            }
          />,
        ),
      );
    });

    expect(renderedNames.slice(authenticatedRenderStart)).not.toContain("Prior browser user");

    await waitFor(() => {
      expect(screen.getByTestId("email")).toHaveTextContent("owner@example.com");
      expect(screen.getByTestId("display-name")).toBeEmptyDOMElement();
    });

    await act(async () => {
      resolveServerDraft(serverDraft);
      await pendingServerDraft;
    });

    await waitFor(() => {
      expect(screen.getByTestId("display-name")).toHaveTextContent("Account owner");
    });
    expect(mocks.fetchDraft).toHaveBeenLastCalledWith({
      userId: "owner-1",
      email: "owner@example.com",
      authenticated: true,
    });
  });

  it("blocks authenticated saves and submits after a transient draft load failure", async () => {
    const user = userEvent.setup();
    mocks.session.status = "authenticated";
    mocks.session.session = {
      user: { id: "owner-1", email: "owner@example.com" },
    };
    mocks.authSession.session = {
      user: { id: "owner-1", email: "owner@example.com" },
    };
    mocks.fetchDraft.mockRejectedValue(new TypeError("network unavailable"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(provider(<Probe />));

    await waitFor(() => {
      expect(screen.getByTestId("account-error")).toHaveTextContent("saving is paused");
    });
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await user.click(screen.getByRole("button", { name: "Submit draft" }));

    expect(mocks.saveServerDraft).not.toHaveBeenCalled();
    expect(mocks.submitServerDraft).not.toHaveBeenCalled();
  });
});
