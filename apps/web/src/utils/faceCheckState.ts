import type { IdentityStatusResponse } from "../api/identity";

type FaceCheckState = IdentityStatusResponse["faceCheck"];

export function withPendingFaceCheckAttempt(
  status: IdentityStatusResponse | null,
  attemptId: string,
): IdentityStatusResponse | null {
  if (!status?.faceCheck?.enabled) {
    return status;
  }
  return {
    ...status,
    faceCheck: {
      ...status.faceCheck,
      status: "pending",
      lastReason: null,
      latestAttemptId: attemptId,
      nextAction: "wait",
    },
  };
}

export function mergeIdentityStatusForActiveFaceCheck(
  current: IdentityStatusResponse | null,
  next: IdentityStatusResponse,
  activeAttemptId: string | null,
): IdentityStatusResponse {
  if (!activeAttemptId) {
    return next;
  }
  const currentFaceCheck = current?.faceCheck;
  if (!currentFaceCheck?.enabled) {
    return next;
  }
  if (currentFaceCheck.status !== "pending" || currentFaceCheck.latestAttemptId !== activeAttemptId) {
    return next;
  }
  const nextFaceCheck = next.faceCheck;
  if (!nextFaceCheck?.enabled) {
    return {
      ...next,
      faceCheck: currentFaceCheck,
    };
  }
  if (nextFaceCheck.latestAttemptId !== activeAttemptId) {
    return {
      ...next,
      faceCheck: currentFaceCheck,
    };
  }
  return next;
}

export function faceCheckResolvedForAttempt(faceCheck: FaceCheckState, attemptId: string | null): boolean {
  if (!faceCheck?.enabled || !attemptId) {
    return false;
  }
  return faceCheck.latestAttemptId === attemptId && faceCheck.status !== "pending";
}
