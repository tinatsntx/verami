import type { VerificationDocumentType } from "../../schemas/verification";

type StoredStatus = {
  status: "pending" | "verified" | "failed";
  redaction?: { docType: boolean; number: boolean };
  updatedAt: string;
  reference?: string | null;
  redactedUrl?: string | null;
};

type StartResult = { ok: true; started: true };

type Provider = {
  start: (email: string, documentType: VerificationDocumentType) => Promise<StartResult>;
  getStatus: (email: string) => Promise<StoredStatus | null>;
};

const statuses = new Map<string, StoredStatus>();

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const mockProvider: Provider = {
  async start(email, _documentType) {
    const key = email.toLowerCase();
    const pending: StoredStatus = { status: "pending", updatedAt: new Date().toISOString() };
    statuses.set(key, pending);

    await delay(1000);

    const verified: StoredStatus = {
      status: "verified",
      redaction: { docType: true, number: true },
      updatedAt: new Date().toISOString(),
      reference: "mock-ref",
      redactedUrl: "https://example.com/redacted",
    };
    statuses.set(key, verified);

    return { ok: true, started: true };
  },

  async getStatus(email) {
    const key = email.toLowerCase();
    return statuses.get(key) ?? null;
  },
};

export type { StoredStatus };
export { mockProvider };

