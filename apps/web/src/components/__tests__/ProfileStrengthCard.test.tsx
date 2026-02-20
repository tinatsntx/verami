import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProfileStrengthCard } from "../ProfileStrengthCard";

describe("ProfileStrengthCard", () => {
  it("shows completion progress across checklist", () => {
    render(
      <ProfileStrengthCard
        photoCount={4}
        promptCount={1}
        headlineSet
        lookingForSet
        verificationComplete={false}
      />,
    );
    expect(screen.getByText("Profile strength")).toBeInTheDocument();
    expect(screen.getByText("3/5 complete")).toBeInTheDocument();
  });
});
