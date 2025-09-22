import type { VerificationDocumentType } from "../schemas/verification";
import { mockProvider, type StoredStatus } from "./providers/mock";

export async function startDocumentCheck(email: string, documentType: VerificationDocumentType) {
  return mockProvider.start(email, documentType);
}

export async function getDocumentStatus(email: string): Promise<StoredStatus | null> {
  return mockProvider.getStatus(email);
}
export type { StoredStatus };
