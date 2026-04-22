import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as paypalApi from "../../api/paypal";
import { SubscribeCancelPage } from "./SubscribeCancelPage";
import { SubscribeSuccessPage } from "./SubscribeSuccessPage";

const fetchPaypalSubscriptionStatusMock = vi.spyOn(paypalApi, "fetchPaypalSubscriptionStatus");

describe("subscription return pages", () => {
  beforeEach(() => {
    fetchPaypalSubscriptionStatusMock.mockReset();
  });

  it("routes a successful PayPal approval back into payments and matches", async () => {
    fetchPaypalSubscriptionStatusMock.mockResolvedValue({
      id: "sub_123",
      status: "ACTIVE",
      planId: "plan_123",
      payerId: "payer_123",
      planStatus: "active_paid",
      nextBillingTime: null,
    });

    render(
      <MemoryRouter initialEntries={["/subscribe/success?subscription_id=sub_123"]}>
        <SubscribeSuccessPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Membership active")).toBeInTheDocument();
    expect(screen.getByText("Member journey")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open payment status" })).toHaveAttribute(
      "href",
      "/dashboard/payments",
    );
    expect(screen.getByRole("link", { name: "See curated matches" })).toHaveAttribute("href", "/results");
  });

  it("keeps checkout cancellation connected to membership and matches", () => {
    render(
      <MemoryRouter>
        <SubscribeCancelPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("Checkout canceled")).toBeInTheDocument();
    expect(screen.getByText("Member journey")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Restart checkout" })).toHaveAttribute("href", "/membership");
    expect(screen.getByRole("link", { name: "Continue to matches" })).toHaveAttribute("href", "/results");
  });
});
