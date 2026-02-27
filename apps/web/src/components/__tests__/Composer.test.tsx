import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Composer } from "../messages/Composer";

describe("Composer", () => {
  it("sends on enter and keeps shift+enter as newline", async () => {
    const onSend = vi.fn(async () => {});
    const onChange = vi.fn();

    render(
      <Composer
        value="Hello"
        onChange={onChange}
        onSend={onSend}
      />,
    );

    const textarea = screen.getByPlaceholderText("Write a message…");
    fireEvent.keyDown(textarea, { key: "Enter", code: "Enter" });
    expect(onSend).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(textarea, { key: "Enter", code: "Enter", shiftKey: true });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
