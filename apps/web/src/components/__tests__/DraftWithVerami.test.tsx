import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DraftWithVerami } from "../DraftWithVerami";

describe("DraftWithVerami", () => {
  it("generates drafts and inserts selected option", async () => {
    const onInsert = vi.fn();
    render(<DraftWithVerami matchName="Ari" interest="live music" onInsert={onInsert} />);

    fireEvent.click(screen.getByRole("button", { name: /generate drafts/i }));

    const insertButtons = await screen.findAllByRole("button", { name: /insert into message/i });
    expect(insertButtons.length).toBeGreaterThanOrEqual(1);

    fireEvent.click(insertButtons[0]);
    expect(onInsert).toHaveBeenCalledTimes(1);
  });
});
