import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequireIntakeComplete } from "./RequireIntakeComplete";

type MockSessionState = {
  status: "initial" | "loading" | "authenticated" | "unauthenticated" | "error";
  loading: boolean;
  session: unknown;
  refresh: ReturnType<typeof vi.fn>;
};

const mocks = vi.hoisted(() => ({
  sessionState: {
    status: "authenticated",
    loading: false,
    session: null,
    refresh: vi.fn(),
  } as MockSessionState,
}));

vi.mock("../hooks/useSession", () => ({
  useSession: () => mocks.sessionState,
}));

function IntakeLocation() {
  const location = useLocation();
  return <div data-testid="intake-location">{`${location.pathname}${location.search}`}</div>;
}

function renderGuard(initialEntry = "/dashboard?tab=matches") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route
          path="/dashboard"
          element={
            <RequireIntakeComplete>
              <div>Member dashboard</div>
            </RequireIntakeComplete>
          }
        />
        <Route path="/intake/account" element={<IntakeLocation />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("RequireIntakeComplete", () => {
  beforeEach(() => {
    mocks.sessionState = {
      status: "authenticated",
      loading: false,
      session: null,
      refresh: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("shows a recoverable retry card instead of redirecting when the session failed to load", () => {
    mocks.sessionState.status = "error";

    renderGuard();

    expect(screen.getByRole("alert")).toHaveTextContent(/could not load your account/i);
    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute("type", "button");
    expect(screen.queryByTestId("intake-location")).not.toBeInTheDocument();
    expect(screen.queryByText("Member dashboard")).not.toBeInTheDocument();
  });

  it("calls refresh when Try again is clicked and shows progress while it runs", async () => {
    let finishRefresh: () => void = () => {};
    mocks.sessionState.status = "error";
    mocks.sessionState.refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishRefresh = resolve;
        }),
    );

    renderGuard();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(mocks.sessionState.refresh).toHaveBeenCalledTimes(1);
    const busyButton = screen.getByRole("button", { name: "Trying again..." });
    expect(busyButton).toBeDisabled();

    finishRefresh();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it("renders the protected content when intake is complete", () => {
    mocks.sessionState.session = { user: { id: "user-1", intakeComplete: true }, intake: null };

    renderGuard();

    expect(screen.getByText("Member dashboard")).toBeInTheDocument();
  });

  it("redirects to intake with an encoded callbackUrl when intake is incomplete", () => {
    mocks.sessionState.session = { user: { id: "user-1" }, intake: { status: "DRAFT" } };

    renderGuard("/dashboard?tab=matches");

    expect(screen.getByTestId("intake-location")).toHaveTextContent(
      `/intake/account?callbackUrl=${encodeURIComponent("/dashboard?tab=matches")}`,
    );
    expect(screen.queryByText("Member dashboard")).not.toBeInTheDocument();
  });

  it("still redirects an unauthenticated visitor to intake", () => {
    mocks.sessionState.status = "unauthenticated";

    renderGuard("/dashboard");

    expect(screen.getByTestId("intake-location")).toHaveTextContent(
      `/intake/account?callbackUrl=${encodeURIComponent("/dashboard")}`,
    );
  });

  it("keeps the loading card while the session is loading", () => {
    mocks.sessionState.loading = true;
    mocks.sessionState.status = "loading";

    renderGuard();

    expect(screen.getByText("Checking intake progress...")).toBeInTheDocument();
    expect(screen.queryByTestId("intake-location")).not.toBeInTheDocument();
  });
});
