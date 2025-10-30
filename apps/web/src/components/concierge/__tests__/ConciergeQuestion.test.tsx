import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { ConciergeQuestion } from "../ConciergeQuestion";
import type { ConciergeProfilerQuestion } from "../../../api/conciergeProfiler";

describe("ConciergeQuestion", () => {
  it("renders info gain badge and insight copy", () => {
    const question: ConciergeProfilerQuestion = {
      id: "q1",
      kind: "single",
      text: "How do you feel about long-distance intros?",
      choices: ["Prefer nearby", "Open to some distance"],
      optional: false
    };

    render(
      <ConciergeQuestion
        question={question}
        insight="Clarifies your distance flexibility"
        infoGain={0.153}
        busy={false}
        onSubmit={vi.fn()}
        onSkip={vi.fn()}
      />
    );

    expect(screen.getByText(/\+15\.3% lift/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Why this matters/i)).toHaveTextContent(
      "Clarifies your distance flexibility"
    );
  });
});

