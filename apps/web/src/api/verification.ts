import { HttpError, getJSON, postJSON } from "./http";
import type { IdentityStatusResponse } from "./identity";

export type VerificationDocumentType = "drivers_license" | "passport" | "id_card";

export type VerificationStatus = {
  status: "pending" | "verified" | "failed";
  updatedAt?: string;
  reference?: string | null;
  redactedUrl?: string | null;
  redaction?: {
    docType?: boolean;
    number?: boolean;
  } | null;
} | null;

type VerificationStartEnvelope = {
  ok: boolean;
  result?: VerificationStatus;
  error?: string;
};

type VerificationStatusEnvelope = {
  ok: boolean;
  status: VerificationStatus;
  error?: string;
};

export type VerificationStatusResponse = VerificationStatus;

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export async function startVerification(
  email: string,
  documentType: VerificationDocumentType,
): Promise<VerificationStatus> {
  const normalized = normalizeEmail(email);
  const body = {
    email: normalized,
    documentType,
  };

  try {
    const response = await postJSON<VerificationStartEnvelope>("/v1/verification/document/start", body);
    if (!response.ok) {
      throw new Error(response.error ?? "verification_start_failed");
    }
    return response.result ?? null;
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error(`verification_start_failed_${error.response.status}`);
    }
    throw error;
  }
}

export async function getVerificationStatus(email: string): Promise<VerificationStatus> {
  const normalized = normalizeEmail(email);
  try {
    const response = await getJSON<VerificationStatusEnvelope>(
      `/v1/verification/status?email=${encodeURIComponent(normalized)}`,
    );
    if (!response.ok) {
      throw new Error(response.error ?? "verification_status_failed");
    }
    return response.status ?? null;
  } catch (error) {
    if (error instanceof HttpError) {
      throw new Error(`verification_status_failed_${error.response.status}`);
    }
    throw error;
  }
}

export type VerificationLevelStatus = {
  phoneVerified: boolean;
  selfieStatus: IdentityStatusResponse["selfieStatus"];
  verificationLevel: number;
  nextSteps: string[];
};

type VerificationLevelEnvelope = VerificationLevelStatus & {
  ok: boolean;
};

export async function getVerificationLevelStatus(): Promise<VerificationLevelStatus | null> {
  try {
    const response = await getJSON<VerificationLevelEnvelope>("/v1/verification/status");
    if (!response.ok) {
      throw new Error("verification_level_failed");
    }
    return {
      phoneVerified: response.phoneVerified,
      selfieStatus: response.selfieStatus,
      verificationLevel: response.verificationLevel,
      nextSteps: Array.isArray(response.nextSteps) ? response.nextSteps : [],
    };
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.response.status === 401 || error.response.status === 403) {
        return null;
      }
      throw new Error(`verification_level_failed_${error.response.status}`);
    }
    throw error;
  }
}
