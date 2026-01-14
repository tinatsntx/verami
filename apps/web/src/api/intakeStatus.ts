import { backendRequest, BackendError } from "./backendClient";
import { IS_LEGACY_INTAKE } from "./http";
import { readLocalIntakeStatus, writeLocalIntakeStatus } from "./intakeStorage";
import { intakeSteps } from "../config/intakeSteps";

export type IntakeStatus = {
  progressPercent: number;
  nextStepPath: string;
  isComplete: boolean;
  statusLabel: string;
};

type BackendStatusResponse = {
  progressPercent?: number;
  nextStepPath?: string;
  isComplete?: boolean;
};

const defaultStatus = (): IntakeStatus => ({
  progressPercent: 0,
  nextStepPath: intakeSteps[0]?.path ?? "/intake/account",
  isComplete: false,
  statusLabel: "Not started",
});

const computeStatusLabel = (progressPercent: number, isComplete: boolean) => {
  if (isComplete) return "Complete";
  if (progressPercent <= 0) return "Not started";
  return "In progress";
};

export async function fetchIntakeStatus(params: {
  userId?: string | null;
  email?: string | null;
}): Promise<IntakeStatus> {
  if (IS_LEGACY_INTAKE) {
    const fallback = readLocalIntakeStatus(params.userId, params.email);
    if (fallback) {
      return {
        progressPercent: fallback.progressPercent,
        nextStepPath: fallback.nextStepPath,
        isComplete: fallback.isComplete,
        statusLabel: computeStatusLabel(fallback.progressPercent, fallback.isComplete),
      };
    }
    return defaultStatus();
  }
  try {
    const data = await backendRequest<BackendStatusResponse>("/v1/intake/status");
    const progressPercent = Math.min(100, Math.max(0, data.progressPercent ?? 0));
    const isComplete = Boolean(data.isComplete);
    const nextStepPath = data.nextStepPath ?? defaultStatus().nextStepPath;
    const status: IntakeStatus = {
      progressPercent,
      nextStepPath,
      isComplete,
      statusLabel: computeStatusLabel(progressPercent, isComplete),
    };
    writeLocalIntakeStatus(
      {
        progressPercent,
        nextStepPath,
        isComplete,
      },
      params.userId,
      params.email,
    );
    return status;
  } catch (error) {
    if (error instanceof BackendError && (error.status === 404 || error.status === 401)) {
      const fallback = readLocalIntakeStatus(params.userId, params.email);
      if (fallback) {
        return {
          progressPercent: fallback.progressPercent,
          nextStepPath: fallback.nextStepPath,
          isComplete: fallback.isComplete,
          statusLabel: computeStatusLabel(fallback.progressPercent, fallback.isComplete),
        };
      }
      return defaultStatus();
    }
    const fallback = readLocalIntakeStatus(params.userId, params.email);
    if (fallback) {
      return {
        progressPercent: fallback.progressPercent,
        nextStepPath: fallback.nextStepPath,
        isComplete: fallback.isComplete,
        statusLabel: computeStatusLabel(fallback.progressPercent, fallback.isComplete),
      };
    }
    return defaultStatus();
  }
}

export function setLocalIntakeProgress(params: {
  userId?: string | null;
  email?: string | null;
  stepId?: string | null;
  isComplete?: boolean;
}) {
  const stepIndex = intakeSteps.findIndex((step) => step.id === params.stepId);
  const total = intakeSteps.length || 1;
  const progressPercent =
    stepIndex >= 0 ? Math.round(((stepIndex + 1) / total) * 100) : 0;
  const nextStepPath = intakeSteps[stepIndex]?.path ?? intakeSteps[0]?.path ?? "/intake/account";
  const isComplete = Boolean(params.isComplete);
  writeLocalIntakeStatus(
    {
      progressPercent: isComplete ? 100 : progressPercent,
      nextStepPath,
      isComplete,
    },
    params.userId,
    params.email,
  );
}
