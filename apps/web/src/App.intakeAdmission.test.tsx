import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, Navigate, Outlet, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  admitted: false,
  fetchDraft: vi.fn(),
  refresh: vi.fn(),
  session: { user: { id: "member-1", email: "member@example.com" } },
}));

vi.mock("./hooks/useAuthSession", () => ({
  AuthSessionProvider: ({ children }: { children: ReactNode }) => children,
  useAuthSession: () => ({ session: mocks.session, loading: false }),
}));
vi.mock("./hooks/useSession", () => ({
  SessionProvider: ({ children }: { children: ReactNode }) => children,
  useSession: () => ({
    session: mocks.session, status: "authenticated", loading: false,
    refresh: mocks.refresh, error: null,
  }),
}));
vi.mock("./api/intakeDraft", () => ({
  fetchIntakeDraft: mocks.fetchDraft,
  saveIntakeDraft: vi.fn(),
  submitIntakeDraftLegacy: vi.fn(),
}));
vi.mock("./components/RequireAuth", () => ({ RequireAuth: () => <Outlet /> }));
vi.mock("./components/RequireLaunchGate", () => ({
  RequireLaunchGate: ({ children }: { children?: ReactNode }) =>
    mocks.admitted ? (children ?? <Outlet />) : <Navigate to="/launch-gate" replace />,
}));
vi.mock("./routes/launch/LaunchGatePage", () => ({
  LaunchGatePage: () => {
    const navigate = useNavigate();
    return <button onClick={() => { mocks.admitted = true; navigate("/intake/account"); }}>Complete Texas check</button>;
  },
}));
vi.mock("./routes/intake/IntakeLayout", () => ({ IntakeLayout: () => <Outlet /> }));
vi.mock("./routes/intake/AccountStep", () => ({
  AccountStep: () => {
    const wizard = useIntakeWizard();
    const navigate = useNavigate();
    return <>
      <span>{wizard.draft.basics.displayName}</span>
      <span>{wizard.validationErrors.account}</span>
      <button onClick={() => {
        wizard.updateDraft("basics", { displayName: "Edited draft" });
        navigate("/intake/basics");
      }}>Next intake step</button>
    </>;
  },
}));
vi.mock("./routes/intake/BasicsStep", () => ({
  BasicsStep: () => <span>{useIntakeWizard().draft.basics.displayName}</span>,
}));

import { App } from "./App";
import { useIntakeWizard } from "./hooks/useIntakeWizard";
import { createEmptyDraft } from "./schemas/intake";

describe("intake admission routing", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    mocks.admitted = false;
    mocks.fetchDraft.mockReset();
    mocks.fetchDraft.mockImplementation(async () => {
      if (!mocks.admitted) throw new Error("Launch check required");
      const draft = createEmptyDraft();
      draft.account.email = mocks.session.user.email;
      draft.basics.displayName = "Saved member draft";
      return draft;
    });
  });

  it("loads the account draft only after admission and keeps edits between intake steps", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={["/intake/account"]}><App /></MemoryRouter>);
    await screen.findByRole("button", { name: "Complete Texas check" });
    expect(mocks.fetchDraft).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Complete Texas check" }));
    await screen.findByText("Saved member draft");
    expect(screen.queryByText(/saving is paused/)).not.toBeInTheDocument();
    expect(mocks.fetchDraft).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Next intake step" }));
    await waitFor(() => expect(screen.getByText("Edited draft")).toBeInTheDocument());
    expect(mocks.fetchDraft).toHaveBeenCalledTimes(1);
  });
});
