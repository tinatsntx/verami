import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { createEmptyDraft } from "@/schemas/intake";
import { vi } from "vitest";

import { UnifiedProfilerPanel } from "../UnifiedProfilerPanel";
import * as intakeWizardHooks from "../../../../hooks/useIntakeWizard";
import * as conciergeProfilerApi from "../../../../api/conciergeProfiler";

declare const process: NodeJS.Process;

describe("UnifiedProfilerPanel", () => {
  beforeEach(() => {
    vi.restoreAllMocks();

    vi.spyOn(intakeWizardHooks, "useIntakeWizard").mockReturnValue({
      submitDraft: vi.fn().mockResolvedValue(undefined),
    } as unknown as ReturnType<typeof intakeWizardHooks.useIntakeWizard>);

    vi.spyOn(conciergeProfilerApi, "buildProfilerFormPayload").mockImplementation((draft) => ({
      relationshipIntent: (draft as { basics?: { relationshipIntent?: string } }).basics?.relationshipIntent ?? null,
    }));

    vi.spyOn(conciergeProfilerApi, "advanceTurn").mockResolvedValue({
      message: "Calibration complete",
      question: null,
      slate: [],
      stateToken: null,
      meta: {
        confidence: 0.82,
        stopReason: "confidence_target_met",
        flowClosed: true,
        traitInsights: ["Distance dialed in"],
        infoGain: 0,
      },
    } as unknown as Awaited<ReturnType<typeof conciergeProfilerApi.advanceTurn>>);

    vi.spyOn(conciergeProfilerApi, "initTurn").mockResolvedValue({
      message: "Calibration complete",
      question: null,
      slate: [],
      stateToken: null,
      meta: {
        confidence: 0.82,
        stopReason: "confidence_target_met",
        flowClosed: true,
        traitInsights: ["Distance dialed in"],
        infoGain: 0,
      },
    } as unknown as Awaited<ReturnType<typeof conciergeProfilerApi.initTurn>>);
  });

  it("surfaces terminal CTA when stop reason is terminal", async () => {
    process.env.PROFILER_ENABLED = "true";
    const draft = createEmptyDraft();
    draft.basics.relationshipIntent = "long_term";

    render(
      <MemoryRouter>
        <UnifiedProfilerPanel intakeDraft={draft} snapshot={null} onCalibrationUpdate={vi.fn()} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(conciergeProfilerApi.initTurn).toHaveBeenCalled());

    expect(await screen.findByText(/Ready to intro/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Adjust filters/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Chat with AI Matchmaker/i })).toBeInTheDocument();
  });
});
