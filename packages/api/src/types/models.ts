export type FirstMessagePolicy = "women_first" | "either_first" | "prompt_only";

export interface User {
  id: string;
  gender?: "woman" | "man" | "nonbinary" | "unspecified";
  incognito: boolean;
  openingMoves: string[];
  verifiedStatus: "unverified" | "pending" | "verified" | "rejected";
  verifiedReason?: string;
}

export interface Match {
  id: string;
  userA: string;
  userB: string;
  createdAt: string;
  expiresAt: string;
  extendedBy?: string;
  policy: FirstMessagePolicy;
  startedViaPrompt?: string;
  status: "pending" | "active" | "expired" | "unmatched";
}

export interface Conversation {
  id: string;
  matchId: string;
  createdAt: string;
  firstMessageAt?: string;
  state: "awaiting_first_message" | "active" | "expired";
}

export interface VerificationSession {
  id: string;
  userId: string;
  status: "pending" | "approved" | "declined";
  scores: {
    doc: number;
    face: number;
    liveness: number;
  };
  reasons?: string[];
  createdAt: string;
  ttlExpiresAt: string;
}
