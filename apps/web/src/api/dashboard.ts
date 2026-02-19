import {
  deleteMemberJSON,
  getJSON,
  getMemberJSON,
  patchMemberJSON,
  postJSON,
  postMemberFormData,
  postMemberJSON,
} from "./http";

export type DashboardSummary = {
  ok: true;
  user: {
    id: string;
    name: string;
    email: string | null;
  };
  launchGate: {
    mode: string | null;
    checkedAt: string | null;
  };
  intake: {
    status: "not_started" | "in_progress" | "submitted";
    lastUpdatedAt: string | null;
  };
  profileReadinessPercent: number;
  profile: {
    snapshotSummary: {
      relationshipIntent: string | null;
      ageRange: { min: number | null; max: number | null } | null;
      distanceKm: number | null;
      values: string[];
      interests: string[];
      dealbreakers: string[];
      politicsConsent: boolean;
      politics: {
        leaning: string;
        importance: string;
        openness: string;
      } | null;
    };
    photos: string[];
    photoCount: number;
    photoLimit: number;
  };
  verification: {
    phoneVerified: boolean;
    phoneVerifiedAt: string | null;
    selfieStatus: string;
    selfieReviewReason: string | null;
  };
  membership: {
    status: string;
    tier: "FREE_CORE" | "FOUNDING" | "MEMBER";
    membershipSource: "PAYPAL" | "FOUNDING" | "REFERRAL" | null;
    membershipActiveUntil: string | null;
    paypalSubscriptionId: string | null;
  };
  dateStakes: {
    pendingCount: number;
    activeCount: number;
  };
  counts: {
    unreadMessages: number;
    newMatches: number;
  };
  messages: {
    concierge: {
      threadId: string;
      lastMessage: {
        role: string;
        text: string;
        createdAt: string;
      } | null;
    } | null;
    matches: Array<{
      matchId: string;
      partnerId: string;
      partnerName: string;
      status: string;
      createdAt: string;
      unread: boolean;
      lastMessage: {
        id: string;
        text: string;
        createdAt: string;
      } | null;
    }>;
  };
  matchDrop: {
    generatedAt: string;
    nextDropAt: string;
    tier: string;
  } | null;
};

export type DashboardProfile = {
  displayName: string;
  email: string | null;
  pronouns: string | null;
  city: string | null;
  state: string | null;
  headline: string | null;
  lookingFor: string | null;
  bio: string | null;
  photos: string[];
  photoLimit: number;
  snapshotSummary: DashboardSummary["profile"]["snapshotSummary"];
};

type DashboardProfileResponse = {
  ok: true;
  profile: DashboardProfile;
};

type DashboardProfilePhotosResponse = {
  ok: true;
  photos: string[];
  limit: number;
  remaining: number;
  tier: "FREE_CORE" | "FOUNDING" | "MEMBER";
};

type ConciergeThreadResponse = {
  ok: boolean;
  thread: {
    id: string;
    messages: Array<{
      id: string;
      role: "user" | "assistant" | string;
      text: string;
      createdAt: string;
    }>;
  };
};

export type GodModeTier = "FREE_CORE" | "FOUNDING" | "MEMBER";

export type GodModeStatus = {
  ok: true;
  enabled: boolean;
  tier: GodModeTier | null;
};

type ConciergeMessageResponse = {
  ok: boolean;
  assistantText: string;
  suggestions?: string[];
  threadMessage: {
    id: string;
    role: "assistant" | string;
    text: string;
    createdAt: string;
  };
};

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  return getMemberJSON<DashboardSummary>("/v1/me/dashboard");
}

export async function fetchGodModeStatus(): Promise<GodModeStatus> {
  return getMemberJSON<GodModeStatus>("/v1/me/god-mode");
}

export async function setGodModeTier(tier: GodModeTier): Promise<GodModeStatus> {
  return postMemberJSON<GodModeStatus>("/v1/me/god-mode/tier", { tier });
}

export async function fetchDashboardProfile(): Promise<DashboardProfile> {
  const payload = await getMemberJSON<DashboardProfileResponse>("/v1/me/profile");
  return payload.profile;
}

export async function patchDashboardProfile(payload: {
  displayName?: string;
  pronouns?: string | null;
  city?: string | null;
  state?: string | null;
  headline?: string | null;
  lookingFor?: string | null;
  bio?: string | null;
}): Promise<DashboardProfile> {
  const response = await patchMemberJSON<DashboardProfileResponse>("/v1/me/profile", payload);
  return response.profile;
}

export async function fetchDashboardProfilePhotos() {
  return getMemberJSON<DashboardProfilePhotosResponse>("/v1/me/profile/photos");
}

export async function addDashboardProfilePhoto(url: string) {
  return postMemberJSON<DashboardProfilePhotosResponse>("/v1/me/profile/photos", { url });
}

export async function uploadDashboardProfilePhoto(file: File) {
  const formData = new FormData();
  formData.append("file", file);
  return postMemberFormData<DashboardProfilePhotosResponse>("/v1/me/profile/photos/upload", formData);
}

export async function removeDashboardProfilePhoto(index: number) {
  return deleteMemberJSON<DashboardProfilePhotosResponse>(`/v1/me/profile/photos/${encodeURIComponent(String(index))}`);
}

export async function fetchConciergeThread(limit?: number) {
  const query = typeof limit === "number" ? `?limit=${encodeURIComponent(String(limit))}` : "";
  return getJSON<ConciergeThreadResponse>(`/v1/concierge/thread${query}`);
}

export async function sendConciergeMessage(payload: {
  text: string;
  mode?: "coach" | "comms" | "planner" | "profile";
  context?: Record<string, unknown>;
}) {
  return postJSON<ConciergeMessageResponse>("/v1/concierge/message", payload);
}
