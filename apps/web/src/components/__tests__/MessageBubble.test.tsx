import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MessageBubble } from "../messages/MessageBubble";

describe("MessageBubble", () => {
  it("renders outgoing bubbles with width constraint and brand styling", () => {
    render(
      <MessageBubble
        id="msg-1"
        direction="outgoing"
        text="Hello there"
        timestamp="9:10 AM"
        senderName="You"
      />,
    );

    const bubble = screen.getByTestId("message-bubble-outgoing");
    expect(bubble).toHaveClass("max-w-[75%]");
    expect(bubble).toHaveClass("bg-[var(--verami-color-primary)]");
    expect(screen.getByText("Hello there")).toBeInTheDocument();
  });
});
