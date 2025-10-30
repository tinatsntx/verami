import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UnifiedProfilerPanel } from "../UnifiedProfilerPanel";
import { createEmptyDraft } from "@/schemas/intake";
import { vi } from "vitest";

declare const process: NodeJS.Process;

const initTurnMock = vi.fn();
const advanceTurnMock = vi.fn();

vi.mock("../../../../hooks/useIntakeWizard", () => ({
  useIntakeWizard: () => ({
    submitDraft: vi.fn().mockResolvedValue(undefined)
  })
}));

vi.mock("../../../../api/conciergeProfiler", () => ({
  initTurn: (...args: unknown[]) => initTurnMock(...args),
  advanceTurn: (...args: unknown[]) => advanceTurnMock(...args),
  buildProfilerFormPayload: (draft: unknown) => ({
    relationshipIntent: (draft as { basics?: { relationshipIntent?: string } }).basics?.relationshipIntent ?? null
  })
}));

describe("UnifiedProfilerPanel", () => {
  beforeEach(() => {
    initTurnMock.mockReset();
    advanceTurnMock.mockReset();
    initTurnMock.mockResolvedValue({
      message: "Calibration complete",
      question: null,
      slate: [],
      stateToken: null,
      meta: {
        confidence: 0.82,
        stopReason: "confidence_target_met",
        flowClosed: true,
        traitInsights: ["Distance dialed in"],
        infoGain: 0
      }
    });
  });

  it("surfaces terminal CTA when stop reason is terminal", async () => {
    process.env.PROFILER_ENABLED = "true";
    const draft = createEmptyDraft();
    draft.basics.relationshipIntent = "long_term";

    render(
      <MemoryRouter>
        <UnifiedProfilerPanel intakeDraft={draft} snapshot={null} onCalibrationUpdate={vi.fn()} />
      </MemoryRouter>
    );

    await waitFor(() => expect(initTurnMock).toHaveBeenCalled());

    expect(await screen.findByText(/Ready to intro/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Adjust filters/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Chat with AI Matchmaker/i })).toBeInTheDocument();
  });
});

