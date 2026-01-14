import { deletePrimaryJSON, getPrimaryJSON, postPrimaryJSON } from "./http";

export type CredentialClaimType = "education" | "employer" | "license";
export type CredentialClaimStatus = "unverified" | "pending" | "verified" | "rejected";
export type CredentialClaimMethod = "domain_email" | "self_attested";

export type CredentialClaim = {
  id: string;
  type: CredentialClaimType;
  label: string;
  domain: string | null;
  licenseState: string | null;
  licenseNumber: string | null;
  status: CredentialClaimStatus;
  method: CredentialClaimMethod;
  verificationEmail: string | null;
  verificationEmailSentAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type CredentialClaimsResponse = {
  ok?: boolean;
  items?: CredentialClaim[];
};

type CredentialClaimResponse = {
  ok?: boolean;
  claim?: CredentialClaim;
};

type CredentialVerifyResponse = {
  ok?: boolean;
  alreadyVerified?: boolean;
  status?: CredentialClaimStatus;
  verificationEmailSentAt?: string;
};

export type CreateCredentialClaimInput = {
  type: CredentialClaimType;
  label: string;
  domain?: string | null;
  licenseState?: string | null;
  licenseNumber?: string | null;
  method?: CredentialClaimMethod;
  meta?: Record<string, unknown> | null;
};

export async function listCredentialClaims(): Promise<CredentialClaim[]> {
  const data = await getPrimaryJSON<CredentialClaimsResponse>("/v1/credentials");
  return Array.isArray(data?.items) ? data.items : [];
}

export async function createCredentialClaim(payload: CreateCredentialClaimInput): Promise<CredentialClaim> {
  const data = await postPrimaryJSON<CredentialClaimResponse>("/v1/credentials", payload);
  if (!data?.claim) {
    throw new Error("credential_claim_create_failed");
  }
  return data.claim;
}

export async function deleteCredentialClaim(id: string): Promise<void> {
  await deletePrimaryJSON<{ ok?: boolean }>(`/v1/credentials/${id}`);
}

export async function sendCredentialVerification(
  id: string,
  email: string,
): Promise<CredentialVerifyResponse> {
  return postPrimaryJSON<CredentialVerifyResponse>(`/v1/credentials/${id}/send-verify`, { email });
}
