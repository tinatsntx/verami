import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WhyThisMatch } from "../WhyThisMatch";

describe("WhyThisMatch", () => {
  it("renders overlap bullets", () => {
    render(<WhyThisMatch bullets={["You both mention live music.", "You both value kindness."]} />);
    expect(screen.getByText("Why you two might click")).toBeInTheDocument();
    expect(screen.getByText("You both mention live music.")).toBeInTheDocument();
  });
});
