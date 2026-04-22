import { prisma } from "../db/prisma";

export type IdAgeCheckState = {
  enabled: boolean;
  required: boolean;
  status: "not_configured" | "not_required" | "required" | "passed" | "failed" | "unavailable";
  ageVerified: boolean | null;
  faceMatch: boolean | null;
  checkedAt: string | null;
  reasonCodes: string[];
  providerCheckId: string | null;
};

function parseBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (typeof value !== "string") {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function normalizeReasonCodes(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function isMissingIdAgeCheckTable(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const record = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof record.code === "string" ? record.code : "";
  const table = typeof record.meta?.table === "string" ? record.meta.table.toLowerCase() : "";
  const message = typeof record.message === "string" ? record.message.toLowerCase() : "";
  if (code === "P2021" && table.includes("id_age_check_sessions")) {
    return true;
  }
  return message.includes("id_age_check_sessions") && (message.includes("does not exist") || message.includes("not found"));
}

export function idAgeCheckFallbackEnabled(): boolean {
  if (typeof process.env.ID_AGE_CHECK_ENABLED === "string") {
    return parseBooleanEnv(process.env.ID_AGE_CHECK_ENABLED, false);
  }
  return parseBooleanEnv(process.env.ENABLE_ID_AGE_CHECK_FALLBACK, false);
}

export function isIdAgeCheckPassed(state: IdAgeCheckState): boolean {
  return Boolean(state.enabled && state.status === "passed" && state.ageVerified && state.faceMatch);
}

export async function getIdAgeCheckState(input: { userId: string; required: boolean }): Promise<IdAgeCheckState> {
  const enabled = idAgeCheckFallbackEnabled();
  if (!enabled) {
    return {
      enabled: false,
      required: false,
      status: "not_configured",
      ageVerified: null,
      faceMatch: null,
      checkedAt: null,
      reasonCodes: [],
      providerCheckId: null,
    };
  }

  if (!input.required) {
    return {
      enabled: true,
      required: false,
      status: "not_required",
      ageVerified: null,
      faceMatch: null,
      checkedAt: null,
      reasonCodes: [],
      providerCheckId: null,
    };
  }

  let latestSession:
    | {
        ageVerified: boolean | null;
        faceMatch: boolean | null;
        reasonCodes: unknown;
        providerCheckId: string | null;
        completedAt: Date | null;
      }
    | null = null;
  try {
    latestSession = await prisma.idAgeCheckSession.findFirst({
      where: { userId: input.userId, status: "completed" },
      orderBy: { completedAt: "desc" },
      select: {
        ageVerified: true,
        faceMatch: true,
        reasonCodes: true,
        providerCheckId: true,
        completedAt: true,
      },
    });
  } catch (error) {
    if (!isMissingIdAgeCheckTable(error)) {
      throw error;
    }
    return {
      enabled: true,
      required: true,
      status: "unavailable",
      ageVerified: null,
      faceMatch: null,
      checkedAt: null,
      reasonCodes: ["id_age_check_table_unavailable"],
      providerCheckId: null,
    };
  }

  if (!latestSession) {
    return {
      enabled: true,
      required: true,
      status: "required",
      ageVerified: null,
      faceMatch: null,
      checkedAt: null,
      reasonCodes: [],
      providerCheckId: null,
    };
  }

  const ageVerified = latestSession.ageVerified ?? false;
  const faceMatch = latestSession.faceMatch ?? false;
  const passed = ageVerified && faceMatch;
  return {
    enabled: true,
    required: true,
    status: passed ? "passed" : "failed",
    ageVerified,
    faceMatch,
    checkedAt: latestSession.completedAt?.toISOString() ?? null,
    reasonCodes: normalizeReasonCodes(latestSession.reasonCodes),
    providerCheckId: latestSession.providerCheckId ?? null,
  };
}
