import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";

import { AuthSessionProvider, useAuthSession } from "./useAuthSession";

const { mockGetSession, mockSignOut } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockSignOut: vi.fn(),
}));

vi.mock("../lib/authClient", () => ({
  getSession: mockGetSession,
  signOut: mockSignOut,
}));

function SessionProbe() {
  const { loading, session } = useAuthSession();

  return (
    <div>
      <p data-testid="loading">{String(loading)}</p>
      <p data-testid="email">{session?.user?.email ?? "none"}</p>
    </div>
  );
}

describe("useAuthSession", () => {
  beforeEach(() => {
    mockGetSession.mockReset();
    mockSignOut.mockReset();
  });

  it("clears loading in StrictMode after a successful session fetch", async () => {
    mockGetSession.mockResolvedValue({
      user: {
        id: "user-1",
        email: "strictmode@example.com",
      },
    });

    render(
      <StrictMode>
        <AuthSessionProvider>
          <SessionProbe />
        </AuthSessionProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    expect(screen.getByTestId("email")).toHaveTextContent("strictmode@example.com");
  });

  it("clears loading in StrictMode when session fetch fails", async () => {
    mockGetSession.mockRejectedValue(new Error("network_failed"));

    render(
      <StrictMode>
        <AuthSessionProvider>
          <SessionProbe />
        </AuthSessionProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    expect(screen.getByTestId("email")).toHaveTextContent("none");
  });
});
