import { HttpError, getJSON, getLegacyJSON, getPrimaryJSON, patchJSON, postFormData, postJSON, postLegacyJSON } from "./http";

export type IdentityStatusResponse = {
  phoneVerified: boolean;
  phoneVerifiedAt?: string | null;
  selfieStatus: "none" | "uploading" | "pending" | "needs_manual_review" | "approved" | "rejected";
  selfieReviewReason?: string | null;
  ageGate?: {
    enabled: boolean;
    bucket: "likely_adult" | "unsure" | "likely_minor" | null;
    checkedAt: string | null;
    reasonCodes: string[];
    retriesRemaining: number;
    requiresIdAgeCheck: boolean;
    blocked: boolean;
  };
  idAgeCheck?: {
    enabled: boolean;
    required: boolean;
    status: "not_configured" | "not_required" | "required" | "passed" | "failed" | "unavailable";
    ageVerified: boolean | null;
    faceMatch: boolean | null;
    checkedAt: string | null;
    reasonCodes: string[];
    providerCheckId: string | null;
  };
  faceCheck?: {
    enabled: boolean;
    mode: "off" | "optional" | "required_for_matching" | "required_for_messaging";
    status: "not_started" | "pending" | "passed" | "failed" | "needs_retry";
    lastReason: string | null;
    passedAt: string | null;
    duplicateRiskScore: number | null;
    latestAttemptId: string | null;
    nextAction: "start" | "retry" | "wait" | "complete";
  };
};

type ChemistryApiOptions = {
  apiBaseUrl?: string | null;
};

export type ChemistrySessionModules = {
  visualAttraction: boolean;
  styleTrendFit: boolean;
  premiumPolishCues: boolean;
  bodyPresentation: boolean;
};

export type ChemistrySessionPhotoOption = {
  id: string;
  url: string;
};

export type ChemistryScanSessionStatusResponse = {
  ok: true;
  status: "active" | "completed" | "expired";
  expiresAt: string;
  uploadedCount: number;
  selectedPhotoCount: number;
  selectedPhotoIds: string[];
  bodyConsentAt: string | null;
  availablePhotos: ChemistrySessionPhotoOption[];
  modules: ChemistrySessionModules | null;
  version: "v2" | null;
};

function buildChemistrySessionPath(token: string, suffix = "", options?: ChemistryApiOptions): string {
  const encoded = encodeURIComponent(token);
  const basePath = `/api/identity/chemistry/session/${encoded}${suffix}`;
  const rawBase = options?.apiBaseUrl?.trim();
  if (!rawBase) {
    return basePath;
  }
  const normalizedBase = rawBase.replace(/\/+$/, "");
  return `${normalizedBase}${basePath}`;
}

export type LegacyPhoneVerificationStatus = {
  status: "pending" | "approved" | "canceled" | "denied";
  phone?: string;
  carrierType?: string | null;
  carrierName?: string | null;
  verifiedAt?: string | null;
  lastSentAt?: string | null;
  provider?: string | null;
};

type LegacyPhoneStatusEnvelope = {
  ok: boolean;
  status: LegacyPhoneVerificationStatus | null;
  provider?: string | null;
};

const APPROVAL_REASONS = new Set(["auto_approved", "manual_approved"]);
const REJECTION_REASONS = new Set([
  "manual_rejected",
  "resolution_too_low",
  "too_dark",
  "too_bright",
  "low_contrast",
  "invalid_image",
  "file_too_large",
]);
const MANUAL_REVIEW_REASONS = new Set(["blurry"]);

type StartPhoneParams = {
  phoneNumber: string;
  email: string;
  country?: string;
  preferLegacy?: boolean;
  turnstileToken?: string | null;
};

type CheckPhoneParams = {
  phoneNumber: string;
  code: string;
  email: string;
  country?: string;
  preferLegacy?: boolean;
};

export async function startPhoneVerification(params: StartPhoneParams) {
  const init = params.turnstileToken
    ? {
        headers: {
          "x-turnstile-token": params.turnstileToken,
        },
      }
    : undefined;
  const legacyPayload = {
    email: params.email,
    phone: params.phoneNumber,
    country: params.country,
  };
  if (params.preferLegacy) {
    return postLegacyJSON<{ ok: boolean; error?: string }>("/v1/verification/phone/start", legacyPayload, init);
  }
  try {
    return await postJSON<{ ok: boolean; error?: string }>(
      "/api/identity/phone/start",
      {
        phoneNumber: params.phoneNumber,
      },
      init,
    );
  } catch (error) {
    const shouldFallbackToLegacy =
      !(error instanceof HttpError) ||
      error.response.status === 401 ||
      error.response.status === 404 ||
      error.response.status === 405 ||
      error.response.status >= 500;
    if (shouldFallbackToLegacy) {
      return postLegacyJSON<{ ok: boolean; error?: string }>("/v1/verification/phone/start", legacyPayload, init);
    }
    throw error;
  }
}

export async function checkPhoneVerification(params: CheckPhoneParams) {
  const legacyPayload = {
    email: params.email,
    phone: params.phoneNumber,
    code: params.code,
    country: params.country,
  };
  if (params.preferLegacy) {
    return postLegacyJSON<{ ok: boolean; result?: { status?: string } }>("/v1/verification/phone/check", legacyPayload);
  }
  try {
    return await postJSON<{ ok: boolean; phoneVerified: boolean }>("/api/identity/phone/check", {
      phoneNumber: params.phoneNumber,
      code: params.code,
    });
  } catch (error) {
    const shouldFallbackToLegacy =
      !(error instanceof HttpError) ||
      error.response.status === 401 ||
      error.response.status === 404 ||
      error.response.status === 405 ||
      error.response.status >= 500;
    if (shouldFallbackToLegacy) {
      return postLegacyJSON<{ ok: boolean; result?: { status?: string } }>("/v1/verification/phone/check", legacyPayload);
    }
    throw error;
  }
}

export async function fetchIdentityStatus(userId: string): Promise<IdentityStatusResponse> {
  const encoded = encodeURIComponent(userId);
  const path = `/api/identity/status?userId=${encoded}`;
  const settled = await Promise.allSettled([
    getPrimaryJSON<IdentityStatusResponse>(path, { cache: "no-store" }),
    getLegacyJSON<IdentityStatusResponse>(path, { cache: "no-store" }),
  ]);

  const successes = settled
    .filter((result): result is PromiseFulfilledResult<IdentityStatusResponse> => result.status === "fulfilled")
    .map((result) => normalizeIdentityStatus(result.value));

  if (successes.length > 0) {
    return mergeIdentityStatuses(successes);
  }

  const lastRejected = [...settled]
    .reverse()
    .find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (lastRejected) {
    throw lastRejected.reason;
  }
  return getJSON<IdentityStatusResponse>(path, { cache: "no-store" });
}

export async function fetchPhoneVerificationStatus(email: string): Promise<LegacyPhoneVerificationStatus | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  const response = await getJSON<LegacyPhoneStatusEnvelope>(
    `/v1/verification/phone/status?email=${encodeURIComponent(normalized)}`,
  );
  if (!response.ok) {
    return null;
  }
  return response.status ?? null;
}

export type SelfieSessionResponse = {
  ok: boolean;
  token: string;
  captureUrl: string;
};

export async function createSelfieSession(userId: string): Promise<SelfieSessionResponse> {
  return postJSON<SelfieSessionResponse>("/api/identity/selfie/session", { userId });
}

export async function createIdAgeCheckSession(userId: string): Promise<
  | {
      ok: true;
      alreadyVerified: true;
      idAgeCheck: NonNullable<IdentityStatusResponse["idAgeCheck"]>;
    }
  | SelfieSessionResponse
> {
  return postJSON<
    | {
        ok: true;
        alreadyVerified: true;
        idAgeCheck: NonNullable<IdentityStatusResponse["idAgeCheck"]>;
      }
    | SelfieSessionResponse
  >("/api/identity/id-age-check/session", { userId });
}

export async function getSelfieSessionStatus(token: string): Promise<{ ok: boolean }> {
  return getJSON<{ ok: boolean }>(`/api/identity/selfie/session/${encodeURIComponent(token)}`, { cache: "no-store" });
}

export async function getChemistryScanSessionStatus(
  token: string,
  options?: ChemistryApiOptions,
): Promise<ChemistryScanSessionStatusResponse> {
  return getJSON<ChemistryScanSessionStatusResponse>(buildChemistrySessionPath(token, "", options), { cache: "no-store" });
}

export async function updateChemistryScanSessionSelection(
  payload: {
    token: string;
    selectedPhotoIds: string[];
    modules: ChemistrySessionModules;
    bodyPresentationConfirmed?: boolean;
  },
  options?: ChemistryApiOptions,
): Promise<ChemistryScanSessionStatusResponse> {
  return patchJSON<ChemistryScanSessionStatusResponse>(buildChemistrySessionPath(payload.token, "", options), {
    selectedPhotoIds: payload.selectedPhotoIds,
    modules: payload.modules,
    bodyPresentationConfirmed: payload.bodyPresentationConfirmed,
  });
}

export async function uploadChemistryScanPhoto(
  payload: {
    token: string;
    file: File;
  },
  options?: ChemistryApiOptions,
): Promise<{
  ok: true;
  photoId: string;
  uploaded: true;
}> {
  const formData = new FormData();
  formData.append("file", payload.file);
  return postFormData<{
    ok: true;
    photoId: string;
    uploaded: true;
  }>(buildChemistrySessionPath(payload.token, "/upload", options), formData);
}

export async function completeChemistryScanSession(
  payload: {
    token: string;
    scannedAssets: number;
    uploadedAssets: number;
  },
  options?: ChemistryApiOptions,
): Promise<{
  ok: true;
  queued: true;
}> {
  return postJSON<{
    ok: true;
    queued: true;
  }>(buildChemistrySessionPath(payload.token, "/complete", options), {
    scannedAssets: payload.scannedAssets,
    uploadedAssets: payload.uploadedAssets,
  });
}

export async function getIdAgeCheckSessionStatus(token: string): Promise<{ ok: boolean }> {
  return getJSON<{ ok: boolean }>(`/api/identity/id-age-check/session/${encodeURIComponent(token)}`, {
    cache: "no-store",
  });
}

export async function uploadSelfie(payload: {
  token: string;
  file: File;
}): Promise<{
  ok: boolean;
  status: string;
  ageGate?: IdentityStatusResponse["ageGate"];
  idAgeCheck?: IdentityStatusResponse["idAgeCheck"];
  idAgeCheckFallback?: {
    required: boolean;
    token?: string;
    captureUrl?: string;
  };
}> {
  const formData = new FormData();
  formData.append("token", payload.token);
  formData.append("file", payload.file);
  return postFormData<{
    ok: boolean;
    status: string;
    ageGate?: IdentityStatusResponse["ageGate"];
    idAgeCheck?: IdentityStatusResponse["idAgeCheck"];
    idAgeCheckFallback?: {
      required: boolean;
      token?: string;
      captureUrl?: string;
    };
  }>("/api/identity/selfie/upload", formData);
}

export async function uploadIdAgeCheck(payload: {
  token: string;
  idFront: File;
  selfie: File;
  idBack?: File | null;
  promptResponses?: string[];
}): Promise<{
  ok: boolean;
  result: {
    ageVerified: boolean;
    faceMatch: boolean;
    reasonCodes: string[];
    checkedAt: string;
  };
}> {
  const formData = new FormData();
  formData.append("token", payload.token);
  formData.append("idFront", payload.idFront);
  formData.append("selfie", payload.selfie);
  if (payload.idBack) {
    formData.append("idBack", payload.idBack);
  }
  if (payload.promptResponses?.length) {
    formData.append("promptResponses", payload.promptResponses.join(","));
  }
  return postFormData<{
    ok: boolean;
    result: {
      ageVerified: boolean;
      faceMatch: boolean;
      reasonCodes: string[];
      checkedAt: string;
    };
  }>("/api/identity/id-age-check/upload", formData);
}

export async function createFaceCheckAttempt(): Promise<{
  ok: true;
  attemptId: string;
  requiredSteps: Array<"front" | "left" | "right" | "look_up" | "look_down" | "smile">;
  optionalSteps: Array<never>;
  challengeSteps: Array<"front" | "left" | "right" | "look_up" | "look_down" | "smile">;
  expiresAt: string;
  steps: Array<{
    step: "front" | "left" | "right" | "look_up" | "look_down" | "smile";
    nonce: string;
    uploadUrl: string;
    instruction: string;
  }>;
  uploadUrls: Record<string, string>;
}> {
  return postJSON<{
    ok: true;
    attemptId: string;
    requiredSteps: Array<"front" | "left" | "right" | "look_up" | "look_down" | "smile">;
    optionalSteps: Array<never>;
    challengeSteps: Array<"front" | "left" | "right" | "look_up" | "look_down" | "smile">;
    expiresAt: string;
    steps: Array<{
      step: "front" | "left" | "right" | "look_up" | "look_down" | "smile";
      nonce: string;
      uploadUrl: string;
      instruction: string;
    }>;
    uploadUrls: Record<string, string>;
  }>("/api/identity/facecheck/attempt", {});
}

export async function uploadFaceCheckStep(payload: {
  attemptId: string;
  step: "front" | "left" | "right" | "look_up" | "look_down" | "smile";
  nonce: string;
  file: File;
}): Promise<{ ok: true; attemptId: string; step: string; uploaded: true }> {
  const formData = new FormData();
  formData.append("step", payload.step);
  formData.append("nonce", payload.nonce);
  formData.append("file", payload.file);
  return postFormData<{ ok: true; attemptId: string; step: string; uploaded: true }>(
    `/api/identity/facecheck/attempt/${encodeURIComponent(payload.attemptId)}/upload`,
    formData,
  );
}

export async function submitFaceCheckAttempt(attemptId: string): Promise<{ ok: true; queued: true; attemptId: string }> {
  return postJSON<{ ok: true; queued: true; attemptId: string }>(
    `/api/identity/facecheck/attempt/${encodeURIComponent(attemptId)}/submit`,
    {},
  );
}

export async function fetchFaceCheckStatus(): Promise<{
  ok: true;
  enabled: boolean;
  mode: "off" | "optional" | "required_for_matching" | "required_for_messaging";
  status: "not_started" | "pending" | "passed" | "failed" | "needs_retry";
  lastReason: string | null;
  passedAt: string | null;
  duplicateRiskScore: number | null;
  latestAttemptId: string | null;
  nextAction: "start" | "retry" | "wait" | "complete";
}> {
  return getJSON<{
    ok: true;
    enabled: boolean;
    mode: "off" | "optional" | "required_for_matching" | "required_for_messaging";
    status: "not_started" | "pending" | "passed" | "failed" | "needs_retry";
    lastReason: string | null;
    passedAt: string | null;
    duplicateRiskScore: number | null;
    latestAttemptId: string | null;
    nextAction: "start" | "retry" | "wait" | "complete";
  }>("/api/identity/facecheck/status", { cache: "no-store" });
}

function normalizeIdentityStatus(input: IdentityStatusResponse): IdentityStatusResponse {
  const reviewReason = typeof input.selfieReviewReason === "string" ? input.selfieReviewReason.trim() : "";
  const normalizedReason = reviewReason.toLowerCase();
  let selfieStatus = normalizeSelfieStatus(input.selfieStatus);
  selfieStatus = coerceSelfieStatus(selfieStatus, normalizedReason);
  const ageGate =
    input.ageGate && input.ageGate.enabled
      ? {
          enabled: true,
          bucket: input.ageGate.bucket ?? null,
          checkedAt: input.ageGate.checkedAt ?? null,
          reasonCodes: Array.isArray(input.ageGate.reasonCodes)
            ? input.ageGate.reasonCodes.filter((value): value is string => typeof value === "string")
            : [],
          retriesRemaining:
            typeof input.ageGate.retriesRemaining === "number" && Number.isFinite(input.ageGate.retriesRemaining)
              ? Math.max(0, Math.floor(input.ageGate.retriesRemaining))
              : 0,
          requiresIdAgeCheck: Boolean(input.ageGate.requiresIdAgeCheck),
          blocked: Boolean(input.ageGate.blocked),
        }
      : {
          enabled: false,
          bucket: null,
          checkedAt: null,
          reasonCodes: [],
          retriesRemaining: 0,
          requiresIdAgeCheck: false,
          blocked: false,
        };
  const idAgeCheck =
    input.idAgeCheck && input.idAgeCheck.enabled
      ? {
          enabled: true,
          required: Boolean(input.idAgeCheck.required),
          status: input.idAgeCheck.status ?? "required",
          ageVerified: typeof input.idAgeCheck.ageVerified === "boolean" ? input.idAgeCheck.ageVerified : null,
          faceMatch: typeof input.idAgeCheck.faceMatch === "boolean" ? input.idAgeCheck.faceMatch : null,
          checkedAt: input.idAgeCheck.checkedAt ?? null,
          reasonCodes: Array.isArray(input.idAgeCheck.reasonCodes)
            ? input.idAgeCheck.reasonCodes.filter((value): value is string => typeof value === "string")
            : [],
          providerCheckId:
            typeof input.idAgeCheck.providerCheckId === "string" ? input.idAgeCheck.providerCheckId : null,
        }
      : {
          enabled: false,
          required: false,
          status: "not_configured" as const,
          ageVerified: null,
          faceMatch: null,
          checkedAt: null,
          reasonCodes: [],
          providerCheckId: null,
        };
  const faceCheck =
    input.faceCheck && input.faceCheck.enabled
      ? {
          enabled: true,
          mode: input.faceCheck.mode ?? "optional",
          status: input.faceCheck.status ?? "not_started",
          lastReason: typeof input.faceCheck.lastReason === "string" ? input.faceCheck.lastReason : null,
          passedAt: input.faceCheck.passedAt ?? null,
          duplicateRiskScore:
            typeof input.faceCheck.duplicateRiskScore === "number" && Number.isFinite(input.faceCheck.duplicateRiskScore)
              ? input.faceCheck.duplicateRiskScore
              : null,
          latestAttemptId: input.faceCheck.latestAttemptId ?? null,
          nextAction: input.faceCheck.nextAction ?? "start",
        }
      : {
          enabled: false,
          mode: "off" as const,
          status: "not_started" as const,
          lastReason: null,
          passedAt: null,
          duplicateRiskScore: null,
          latestAttemptId: null,
          nextAction: "complete" as const,
        };

  return {
    phoneVerified: Boolean(input.phoneVerified),
    phoneVerifiedAt: input.phoneVerifiedAt ?? null,
    selfieStatus,
    selfieReviewReason: reviewReason || null,
    ageGate,
    idAgeCheck,
    faceCheck,
  };
}

function normalizeSelfieStatus(value: string | null | undefined): IdentityStatusResponse["selfieStatus"] {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  switch (normalized) {
    case "approved":
      return "approved";
    case "rejected":
      return "rejected";
    case "needs_manual_review":
      return "needs_manual_review";
    case "pending":
      return "pending";
    case "uploading":
      return "uploading";
    default:
      return "none";
  }
}

function coerceSelfieStatus(
  status: IdentityStatusResponse["selfieStatus"],
  reason: string,
): IdentityStatusResponse["selfieStatus"] {
  if (!reason) {
    return status;
  }
  if (status === "approved" || status === "rejected") {
    return status;
  }
  if (APPROVAL_REASONS.has(reason)) {
    return "approved";
  }
  if (REJECTION_REASONS.has(reason)) {
    return "rejected";
  }
  if (MANUAL_REVIEW_REASONS.has(reason)) {
    return "needs_manual_review";
  }
  return status;
}

function mergeIdentityStatuses(items: IdentityStatusResponse[]): IdentityStatusResponse {
  const sorted = [...items].sort((a, b) => statusRank(b.selfieStatus) - statusRank(a.selfieStatus));
  const top = sorted[0];
  const bestReason = sorted.find((item) => item.selfieReviewReason)?.selfieReviewReason ?? null;
  const ageGate = sorted.find((item) => item.ageGate?.enabled)?.ageGate ?? {
    enabled: false,
    bucket: null,
    checkedAt: null,
    reasonCodes: [],
    retriesRemaining: 0,
    requiresIdAgeCheck: false,
    blocked: false,
  };
  const idAgeCheck = sorted.find((item) => item.idAgeCheck?.enabled)?.idAgeCheck ?? {
    enabled: false,
    required: false,
    status: "not_configured" as const,
    ageVerified: null,
    faceMatch: null,
    checkedAt: null,
    reasonCodes: [],
    providerCheckId: null,
  };
  const faceCheck = sorted.find((item) => item.faceCheck?.enabled)?.faceCheck ?? {
    enabled: false,
    mode: "off" as const,
    status: "not_started" as const,
    lastReason: null,
    passedAt: null,
    duplicateRiskScore: null,
    latestAttemptId: null,
    nextAction: "complete" as const,
  };

  return {
    phoneVerified: items.some((item) => item.phoneVerified),
    phoneVerifiedAt: items.find((item) => item.phoneVerifiedAt)?.phoneVerifiedAt ?? null,
    selfieStatus: top?.selfieStatus ?? "none",
    selfieReviewReason: top?.selfieReviewReason ?? bestReason,
    ageGate,
    idAgeCheck,
    faceCheck,
  };
}

function statusRank(status: IdentityStatusResponse["selfieStatus"]): number {
  switch (status) {
    case "approved":
      return 5;
    case "rejected":
      return 4;
    case "needs_manual_review":
      return 3;
    case "pending":
      return 2;
    case "uploading":
      return 1;
    default:
      return 0;
  }
}
