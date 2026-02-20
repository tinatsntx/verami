import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ConversationPrompts } from "../ConversationPrompts";

describe("ConversationPrompts", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("generates prompt answers and reports completion", () => {
    const onAnsweredCountChange = vi.fn();
    render(
      <ConversationPrompts
        storageKey="test-prompts"
        context={{
          interests: ["live music"],
          values: ["playfulness"],
          dealbreakers: ["non-communicator"],
        }}
        onAnsweredCountChange={onAnsweredCountChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /generate prompt answers with verami/i }));
    const answerInputs = screen.getAllByRole("textbox");
    expect((answerInputs[0] as HTMLTextAreaElement).value.length).toBeGreaterThan(0);
    expect(onAnsweredCountChange).toHaveBeenCalled();
  });
});
