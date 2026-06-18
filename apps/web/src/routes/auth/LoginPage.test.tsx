import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoginPage } from "./LoginPage";

const authClientMocks = vi.hoisted(() => ({
  devSignIn: vi.fn(),
  getProviders: vi.fn(),
  signIn: vi.fn(),
}));

const authSessionMock = vi.hoisted(() => ({
  refreshSession: vi.fn(),
  state: {
    session: null,
    loading: false,
    refreshSession: vi.fn(),
  },
}));

vi.mock("../../lib/authClient", () => ({
  devSignIn: authClientMocks.devSignIn,
  getProviders: authClientMocks.getProviders,
  signIn: authClientMocks.signIn,
}));

vi.mock("../../hooks/useAuthSession", () => ({
  useAuthSession: () => authSessionMock.state,
}));

vi.mock("../../api/session", () => ({
  fetchSession: vi.fn(),
}));

const renderLoginPage = (path = "/login") => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <LoginPage />
    </MemoryRouter>,
  );
};

describe("LoginPage", () => {
  afterEach(() => {
    vi.clearAllMocks();
    authSessionMock.state = {
      session: null,
      loading: false,
      refreshSession: vi.fn(),
    };
  });

  it("renders only Google and Apple public provider buttons", async () => {
    authClientMocks.getProviders.mockResolvedValue({
      google: { id: "google", name: "Google" },
      apple: { id: "apple", name: "Apple" },
      email: { id: "email", name: "Email" },
    });

    renderLoginPage();

    expect(await screen.findByRole("button", { name: /continue with google/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /continue with apple/i })).toBeInTheDocument();
    expect(screen.queryByText(/continue with email/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/send magic link/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /email/i })).not.toBeInTheDocument();
  });

  it("starts Apple sign-in with a sanitized callback URL", async () => {
    authClientMocks.getProviders.mockResolvedValue({
      google: { id: "google", name: "Google" },
      apple: { id: "apple", name: "Apple" },
    });

    renderLoginPage("/login?callbackUrl=https%3A%2F%2Fevil.example%2Fdashboard");

    fireEvent.click(await screen.findByRole("button", { name: /continue with apple/i }));

    await waitFor(() => {
      expect(authClientMocks.signIn).toHaveBeenCalledWith("apple", "/intake/account");
    });
  });
});
