import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ConvoStarters } from "../ConvoStarters";

describe("ConvoStarters", () => {
  it("inserts selected starter text", () => {
    const onSelect = vi.fn();
    render(
      <ConvoStarters
        starters={["Opening move: what does your ideal Sunday look like?"]}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /opening move/i }));
    expect(onSelect).toHaveBeenCalledWith("Opening move: what does your ideal Sunday look like?");
  });
});
