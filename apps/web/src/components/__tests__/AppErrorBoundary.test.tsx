import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppErrorBoundary } from "../AppErrorBoundary";

function Broken(): JSX.Element {
  throw new Error("secret internal detail");
}

function renderApp(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <nav>
        <Link to="/healthy">Healthy page</Link>
      </nav>
      <AppErrorBoundary>
        <Routes>
          <Route path="/broken" element={<Broken />} />
          <Route path="/healthy" element={<p>Healthy content</p>} />
          <Route path="/" element={<p>Home content</p>} />
        </Routes>
      </AppErrorBoundary>
    </MemoryRouter>,
  );
}

describe("AppErrorBoundary", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a calm fallback without the error details and recovers on navigation", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    renderApp("/broken");

    const fallback = screen.getByRole("alert");
    expect(fallback).toHaveTextContent("Something went wrong");
    expect(fallback).toHaveTextContent("This page hit a problem. Your account and answers are safe.");
    expect(screen.getByRole("button", { name: "Reload page" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to home" })).toHaveAttribute("href", "/");
    expect(screen.queryByText(/secret internal detail/)).not.toBeInTheDocument();
    expect(consoleError).toHaveBeenCalled();

    await userEvent.click(screen.getByRole("link", { name: "Healthy page" }));

    expect(screen.getByText("Healthy content")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("returns home from the fallback link", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    renderApp("/broken");
    await userEvent.click(screen.getByRole("link", { name: "Go to home" }));

    expect(screen.getByText("Home content")).toBeInTheDocument();
  });

  it("renders its children when nothing throws", () => {
    renderApp("/healthy");
    expect(screen.getByText("Healthy content")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
