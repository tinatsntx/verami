import type { VerificationDocumentType } from "../schemas/verification";
import { mockProvider, type StoredStatus } from "./providers/mock";

type StartCheckInput =
  | string
  | {
      email: string;
      documentType: VerificationDocumentType;
    };

export const verificationProvider = {
  startCheck(input: StartCheckInput, documentType?: VerificationDocumentType) {
    if (typeof input === "string") {
      return mockProvider.start(input, documentType as VerificationDocumentType);
    }
    return mockProvider.start(input.email, input.documentType);
  },
  getStatus(email: string) {
    return mockProvider.getStatus(email);
  },
};

export async function startDocumentCheck(email: string, documentType: VerificationDocumentType) {
  return verificationProvider.startCheck({ email, documentType });
}

export async function getDocumentStatus(email: string): Promise<StoredStatus | null> {
  return verificationProvider.getStatus(email);
}
export type { StoredStatus };
