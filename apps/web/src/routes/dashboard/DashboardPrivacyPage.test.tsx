import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DashboardPrivacyPage } from "./DashboardPrivacyPage";
import * as accountDeletionApi from "../../api/accountDeletion";
import { HttpError } from "../../api/http";

const fetchAccountDeletionStateMock = vi.spyOn(accountDeletionApi, "fetchAccountDeletionState");
const fetchDataExportStatusMock = vi.spyOn(accountDeletionApi, "fetchDataExportStatus");

describe("DashboardPrivacyPage", () => {
  beforeEach(() => {
    fetchAccountDeletionStateMock.mockReset();
    fetchDataExportStatusMock.mockReset();
  });

  it("renders the manual fallback without unfinished-product copy when the API is unavailable", async () => {
    const notFound = new HttpError(new Response("", { status: 404 }));
    fetchAccountDeletionStateMock.mockRejectedValue(notFound);
    fetchDataExportStatusMock.mockRejectedValue(notFound);

    render(
      <MemoryRouter>
        <DashboardPrivacyPage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("Privacy request API is unavailable in this environment"),
    ).toBeInTheDocument();
    expect(screen.getByText("What happens here")).toBeInTheDocument();
    expect(screen.queryByText("Privacy workflows are being finalized")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request data export" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request account deletion" })).toBeInTheDocument();
  });
});
