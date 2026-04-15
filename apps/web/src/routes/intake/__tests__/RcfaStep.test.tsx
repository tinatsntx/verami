import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RcfaStep } from "../RcfaStep";
import * as rcfaApi from "../../../api/rcfa";

const navigateMock = vi.fn();
const startRcfaMock = vi.spyOn(rcfaApi, "startRcfa");
const submitRcfaMock = vi.spyOn(rcfaApi, "submitRcfa");

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

function makeLikertItem(id: string, stem: string) {
  return {
    id,
    format: "likert5",
    stem,
    required: true,
    allowNotApplicable: false,
  };
}

describe("RcfaStep", () => {
  beforeEach(() => {
    startRcfaMock.mockReset();
    submitRcfaMock.mockReset();
    navigateMock.mockReset();
  });

  it("offers a one-time recheck and revisits recent answers", async () => {
    startRcfaMock.mockResolvedValue({
      ok: true,
      session: {
        sessionId: "session-1",
        form: "QUICK",
        status: "IN_PROGRESS",
        item: makeLikertItem("Q1", "Question one"),
        totalItems: 44,
        answered: 0,
        recheckSuggested: false,
        completed: false,
      },
    });

    submitRcfaMock
      .mockResolvedValueOnce({
        ok: true,
        session: {
          sessionId: "session-1",
          form: "QUICK",
          status: "IN_PROGRESS",
          item: makeLikertItem("Q2", "Question two"),
          totalItems: 44,
          answered: 1,
          recheckSuggested: false,
          completed: false,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        session: {
          sessionId: "session-1",
          form: "QUICK",
          status: "IN_PROGRESS",
          item: makeLikertItem("Q3", "Question three"),
          totalItems: 44,
          answered: 2,
          recheckSuggested: true,
          completed: false,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        session: {
          sessionId: "session-1",
          form: "QUICK",
          status: "IN_PROGRESS",
          item: makeLikertItem("Q3", "Question three"),
          totalItems: 44,
          answered: 2,
          recheckSuggested: true,
          completed: false,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        session: {
          sessionId: "session-1",
          form: "QUICK",
          status: "IN_PROGRESS",
          item: makeLikertItem("Q3", "Question three"),
          totalItems: 44,
          answered: 2,
          recheckSuggested: true,
          completed: false,
        },
      });

    render(
      <MemoryRouter>
        <RcfaStep />
      </MemoryRouter>,
    );

    const user = userEvent.setup();

    await screen.findByText("Question one");
    await user.click(screen.getByRole("button", { name: "Agree" }));

    await screen.findByText("Question two");
    await user.click(screen.getByRole("button", { name: "Agree" }));

    await screen.findByText("A couple of answers don't match earlier responses. Want to quickly revisit your last two answers?");
    await user.click(screen.getByRole("button", { name: "Revisit answers" }));

    await screen.findByText("Question two");
    await user.click(screen.getByRole("button", { name: "Agree" }));

    await screen.findByText("Question one");
    await user.click(screen.getByRole("button", { name: "Agree" }));

    await screen.findByText("Question three");
    await waitFor(() => {
      expect(submitRcfaMock).toHaveBeenNthCalledWith(1, "session-1", "Q1", { value: 4 }, expect.any(Number));
      expect(submitRcfaMock).toHaveBeenNthCalledWith(2, "session-1", "Q2", { value: 4 }, expect.any(Number));
      expect(submitRcfaMock).toHaveBeenNthCalledWith(3, "session-1", "Q2", { value: 4 }, expect.any(Number));
      expect(submitRcfaMock).toHaveBeenNthCalledWith(4, "session-1", "Q1", { value: 4 }, expect.any(Number));
    });
  });

  it("hands completed RCFA flow off to Chemistry", async () => {
    startRcfaMock.mockResolvedValue({
      ok: true,
      session: {
        sessionId: "session-1",
        form: "QUICK",
        status: "COMPLETED",
        item: null,
        totalItems: 44,
        answered: 44,
        recheckSuggested: false,
        completed: true,
      },
    });

    render(
      <MemoryRouter>
        <RcfaStep />
      </MemoryRouter>,
    );

    const user = userEvent.setup();

    await screen.findByText("Thanks - you're done.");
    await user.click(screen.getByRole("button", { name: "Continue to Chemistry" }));

    expect(navigateMock).toHaveBeenCalledWith("/intake/chemistry");
  });

  it("shows neutral retake guidance when a completed session suggests a recheck", async () => {
    startRcfaMock.mockResolvedValue({
      ok: true,
      session: {
        sessionId: "session-1",
        form: "QUICK",
        status: "COMPLETED",
        item: null,
        totalItems: 44,
        answered: 44,
        recheckSuggested: true,
        completed: true,
      },
    });

    render(
      <MemoryRouter>
        <RcfaStep />
      </MemoryRouter>,
    );

    await screen.findByText("Some answers may reduce interpretability. You can retake later to improve accuracy.");
  });
});
