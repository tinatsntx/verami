import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";

import { AuthSessionProvider, useAuthSession } from "./useAuthSession";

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
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears loading in StrictMode after a successful session fetch", async () => {
    fetchMock.mockImplementation(async () =>
      new Response(
        JSON.stringify({
          user: {
            id: "user-1",
            email: "strictmode@example.com",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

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
    expect(fetchMock).toHaveBeenCalled();
  });

  it("clears loading in StrictMode when session fetch fails", async () => {
    fetchMock.mockRejectedValue(new Error("network_failed"));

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
    expect(fetchMock).toHaveBeenCalled();
  });
});
