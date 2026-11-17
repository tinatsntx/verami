import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft, type IntakeDraft } from "../../../schemas/intake";

const mocks = vi.hoisted(() => ({
  owner: { user: { id: "owner-1", email: "owner@example.com" } },
  fetchDraft: vi.fn(),
  refreshSession: vi.fn(),
  saveServerDraft: vi.fn(),
}));

vi.mock("../../../hooks/useSession", () => ({
  useSession: () => ({
    session: mocks.owner,
    status: "authenticated",
    loading: false,
    refresh: mocks.refreshSession,
    saveDraft: mocks.saveServerDraft,
    submitDraft: vi.fn(),
    error: null,
    startEmail: vi.fn(),
  }),
}));
vi.mock("../../../hooks/useAuthSession", () => ({
  useAuthSession: () => ({ session: mocks.owner, loading: false, refreshSession: vi.fn(), signOut: vi.fn() }),
}));
vi.mock("../../../api/intakeDraft", () => ({
  fetchIntakeDraft: mocks.fetchDraft,
  saveIntakeDraft: vi.fn(),
  submitIntakeDraftLegacy: vi.fn(),
}));
vi.mock("../../../api/intakeStatus", () => ({ setLocalIntakeProgress: vi.fn() }));
vi.mock("../../../api/intakeStorage", () => ({ writeLocalIntakeDraft: vi.fn() }));
vi.mock("../../../api/rcfa", () => ({ getRcfaStatus: vi.fn() }));
vi.mock("../../../components/SignedInBar", () => ({ SignedInBar: () => null }));

import { IntakeWizardProvider, useIntakeWizard } from "../../../hooks/useIntakeWizard";
import { IntakeLayout } from "../IntakeLayout";

const NOTICE = "We couldn't load your saved answers, so saving is paused to protect them.";

function savedDraft(): IntakeDraft {
  const draft = createEmptyDraft();
  draft.account.email = "owner@example.com";
  draft.basics.displayName = "Saved Owner";
  return draft;
}

function BasicsProbe() {
  const wizard = useIntakeWizard();
  return (
    <div>
      <span data-testid="display-name">{wizard.draft.basics.displayName}</span>
      <button type="button" onClick={() => void wizard.saveDraft()}>
        Save progress
      </button>
    </div>
  );
}

function renderBasicsStep() {
  return render(
    <MemoryRouter initialEntries={["/intake/basics"]}>
      <IntakeWizardProvider>
        <Routes>
          <Route path="/intake" element={<IntakeLayout />}>
            <Route path="basics" element={<BasicsProbe />} />
          </Route>
        </Routes>
      </IntakeWizardProvider>
    </MemoryRouter>,
  );
}

describe("IntakeLayout saved draft load failure", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.scrollTo = vi.fn();
    mocks.fetchDraft.mockReset();
    mocks.refreshSession.mockReset();
    mocks.refreshSession.mockResolvedValue(undefined);
    mocks.saveServerDraft.mockReset();
    mocks.saveServerDraft.mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a retry notice on a non-Account step, keeps saving paused, and recovers the saved answers", async () => {
    const user = userEvent.setup();
    let resolveRetry: (draft: IntakeDraft) => void = () => undefined;
    mocks.fetchDraft
      .mockRejectedValueOnce(new TypeError("network unavailable"))
      .mockImplementationOnce(
        () =>
          new Promise<IntakeDraft>((resolve) => {
            resolveRetry = resolve;
          }),
      );

    renderBasicsStep();

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent(NOTICE);
    expect(screen.getByTestId("display-name")).toBeEmptyDOMElement();

    await user.click(screen.getByRole("button", { name: "Save progress" }));
    expect(mocks.saveServerDraft).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Trying again…" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(NOTICE);

    resolveRetry(savedDraft());

    await waitFor(() => expect(screen.getByTestId("display-name")).toHaveTextContent("Saved Owner"));
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.fetchDraft).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole("button", { name: "Save progress" }));
    expect(mocks.saveServerDraft).toHaveBeenCalledWith(
      expect.objectContaining({ basics: expect.objectContaining({ displayName: "Saved Owner" }) }),
      "basics",
    );
  });

  it("keeps the notice and saving paused when the retry also fails", async () => {
    const user = userEvent.setup();
    mocks.fetchDraft.mockRejectedValue(new TypeError("network unavailable"));

    renderBasicsStep();

    expect(await screen.findByRole("alert")).toHaveTextContent(NOTICE);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.fetchDraft).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(NOTICE);

    await user.click(screen.getByRole("button", { name: "Save progress" }));
    expect(mocks.saveServerDraft).not.toHaveBeenCalled();
  });
});
