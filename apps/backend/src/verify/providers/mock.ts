export type VerificationInput = {
  userId: string;
  email: string;
  documentType: "id_card" | "passport" | "driver_license";
};

export type VerificationResult = {
  status: "approved" | "needs_review" | "rejected";
  reference: string;
  redactedUrl?: string;
  notes?: string;
};

export interface VerificationProvider {
  startCheck(input: VerificationInput): Promise<VerificationResult>;
}

export class MockVerificationProvider implements VerificationProvider {
  async startCheck(input: VerificationInput): Promise<VerificationResult> {
    const hash = Math.random();
    const status = hash > 0.1 ? "approved" : "needs_review";

    return {
      status,
      reference: `mock-${Date.now()}`,
      redactedUrl: status === "approved" ? `https://example.com/redacted/${input.userId}` : undefined,
      notes: status === "needs_review" ? "Mock provider suggests concierge follow-up." : undefined,
    };
  }
}