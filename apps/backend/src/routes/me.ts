import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { asyncHandler, AppError } from "../middleware/errors";
import { isMembershipActive } from "../services/membershipService";
import { isPhoneVerified } from "../services/phoneVerificationState";
import { abuseGuardrailsEnabled } from "../services/abuseSignalService";
import { extractDomains, scoreSolicitation } from "../policy/solicitationScore";
import {
  applySolicitationStrike,
  buildSolicitationContext,
  recordModerationSignal,
  shouldThrottle,
  shouldWarn
} from "../services/solicitationGuardrails";

type SessionUser = {
  id: string;
  email: string | null;
  emailVerifiedAt: string | null;
  intakeComplete: boolean;
  phone: string | null;
  phoneVerifiedAt: string | null;
  state: "UNVERIFIED" | "VERIFIED_ONBOARDING" | "PENDING_REVIEW" | "ACTIVE" | "NEEDS_CHANGES" | "SUSPENDED";
  role: "USER" | "ADMIN";
  createdAt: string;
  updatedAt: string;
};

type SessionIntake = {
  id: string;
  status: "DRAFT" | "SUBMITTED";
  updatedAt: string;
  currentStep: string | null;
};

const serializeDurableIntake = (
  record: { userId: string; status: string; currentStep: string; updatedAt: Date } | null | undefined,
): SessionIntake | null => {
  if (!record) {
    return null;
  }
  return {
    id: `${record.userId}:intake-draft`,
    status: record.status === "SUBMITTED" ? "SUBMITTED" : "DRAFT",
    updatedAt: record.updatedAt.toISOString(),
    currentStep: record.currentStep,
  };
};

const extractIntakeFromValuesMap = (
  valuesMap: unknown,
  userId: string,
  intakeComplete?: boolean,
): SessionIntake | null => {
  if (!valuesMap || typeof valuesMap !== "object") {
    return null;
  }
  const record = valuesMap as Record<string, unknown>;
  const locationRaw = record.location as Record<string, unknown> | null | undefined;
  const location = locationRaw && typeof locationRaw === "object" ? (locationRaw as Record<string, unknown>) : {};
  const postalCodeCandidates = [
    record.postal_code,
    record.postalCode,
    record.zip,
    location.postal_code,
    location.postalCode,
    location.zip,
  ];
  const stateCandidates = [record.state, location.state];
  const cityCandidates = [record.city, location.city];

  const normalize = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed.length ? trimmed : null;
  };

  const matchedPostalCode = postalCodeCandidates.map(normalize).find((entry) => typeof entry === "string");
  const matchedCity = cityCandidates.map(normalize).find((entry) => typeof entry === "string");
  const matchedState = stateCandidates.map(normalize).find((entry) => typeof entry === "string");

  if (!matchedPostalCode && !matchedCity && !matchedState) {
    return null;
  }

  return {
    id: `${userId}:values-map`,
    status: intakeComplete ? "SUBMITTED" : "DRAFT",
    updatedAt: new Date().toISOString(),
    currentStep: null,
  };
};

const router = Router();

const educationLevelSchema = z.enum([
  "HS",
  "SOME_COLLEGE",
  "BACHELORS",
  "MASTERS",
  "DOCTORATE",
  "TRADE",
  "OTHER",
  "PREFER_NOT"
]);
const financialComfortSchema = z.enum(["TIGHT", "STABLE", "COMFORTABLE", "VERY_COMFORTABLE", "PREFER_NOT"]);
const spendingStyleSchema = z.enum(["SAVER", "BALANCED", "SPENDER", "PREFER_NOT"]);
const workIntensitySchema = z.enum([
  "PREDICTABLE",
  "SEASONAL",
  "STARTUP_HOURS",
  "TRAVEL_HEAVY",
  "SHIFT_WORK",
  "PREFER_NOT"
]);
const educationPreferenceSchema = z.enum(["NO_PREF", "NICE_TO_HAVE", "MUST_HAVE"]);
const industrySchema = z.enum([
  "TECH",
  "HEALTHCARE",
  "EDUCATION",
  "GOVERNMENT",
  "TRADES",
  "CREATIVE",
  "FINANCE",
  "HOSPITALITY",
  "OTHER",
  "PREFER_NOT"
]);
const workStyleSchema = z.enum(["REMOTE", "HYBRID", "ONSITE", "PREFER_NOT"]);

const profileUpdateSchema = z
  .object({
    bio: z.string().trim().max(2000).optional().nullable(),
    educationLevel: educationLevelSchema.optional().nullable(),
    financialComfort: financialComfortSchema.optional().nullable(),
    spendingStyle: spendingStyleSchema.optional().nullable(),
    workIntensity: workIntensitySchema.optional().nullable(),
    educationPreferenceStrictness: educationPreferenceSchema.optional().nullable(),
    lifestylePreferences: z.record(z.any()).optional().nullable(),
    industry: industrySchema.optional().nullable(),
    workStyle: workStyleSchema.optional().nullable()
  })
  .strict();

function deriveState(user: {
  phoneVerified: boolean;
  phoneVerifiedAt?: Date | null;
  phoneVerification?: {
    status?: string | null;
    verifiedAt?: Date | null;
  } | null;
  selfieStatus: string;
  planStatus: string;
  membershipActiveUntil: Date | null;
}): SessionUser["state"] {
  if (
    !isPhoneVerified({
      phoneVerified: user.phoneVerified,
      phoneVerifiedAt: user.phoneVerifiedAt ?? null,
      phoneVerification: user.phoneVerification ?? null,
    }) ||
    user.selfieStatus !== "approved"
  ) {
    return "UNVERIFIED";
  }
  if (isMembershipActive(user)) {
    return "ACTIVE";
  }
  return "VERIFIED_ONBOARDING";
}

router.get(
  "/me",
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    let user: any = null;
    let profileRecord: any = null;
    try {
      const full = await prisma.user.findUnique({
        where: { id: userId },
        include: {
          profile: true,
          valuesMap: true,
          intakeDraft: {
            select: {
              userId: true,
              status: true,
              currentStep: true,
              updatedAt: true,
            },
          },
        }
      });
      if (!full) {
        throw new AppError(401, "unauthorized");
      }
      user = full;
      profileRecord = full.profile ?? null;
    } catch (err: any) {
      if (err?.code === "P2021" || err?.code === "P2022") {
        const minimal = await prisma.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            email: true,
            verifiedAt: true,
            intakeComplete: true,
            phoneNumber: true,
            phone: true,
            phoneVerifiedAt: true,
            phoneVerified: true,
            phoneVerification: {
              select: {
                status: true,
                verifiedAt: true,
              },
            },
            selfieStatus: true,
            planStatus: true,
            createdAt: true,
            verificationRefreshedAt: true,
          }
        });
        if (!minimal) {
          throw new AppError(401, "unauthorized");
        }
        user = {
          ...minimal,
          membershipActiveUntil: null,
        } as typeof minimal & { membershipActiveUntil: null };
        profileRecord = null;
      } else {
        throw err;
      }
    }
    if (!user) {
      throw new AppError(401, "unauthorized");
    }

    const sessionUser: SessionUser = {
      id: user.id,
      email: user.email,
      emailVerifiedAt: user.verifiedAt ? user.verifiedAt.toISOString() : null,
      intakeComplete: Boolean(user.intakeComplete),
      phone: user.phoneNumber ?? user.phone ?? null,
      phoneVerifiedAt: user.phoneVerifiedAt ? user.phoneVerifiedAt.toISOString() : null,
      state: deriveState({
        phoneVerified: user.phoneVerified,
        phoneVerifiedAt: user.phoneVerifiedAt ?? null,
        phoneVerification: user.phoneVerification ?? null,
        selfieStatus: user.selfieStatus,
        planStatus: user.planStatus,
        membershipActiveUntil: user.membershipActiveUntil ?? null,
      }),
      role: "USER",
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.verificationRefreshedAt?.toISOString() ?? user.createdAt.toISOString()
    };

    const intake =
      serializeDurableIntake(user.intakeDraft) ??
      extractIntakeFromValuesMap(user.valuesMap?.map ?? null, user.id, user.intakeComplete);
    const profile = profileRecord
      ? {
          userId: user.id,
          displayName: profileRecord.displayName,
          birthdate: profileRecord.birthdate ? profileRecord.birthdate.toISOString() : null,
          gender: profileRecord.gender ?? null,
          bio: profileRecord.bio ?? null,
          educationLevel: profileRecord.educationLevel ?? null,
          financialComfort: profileRecord.financialComfort ?? null,
          spendingStyle: profileRecord.spendingStyle ?? null,
          workIntensity: profileRecord.workIntensity ?? null,
          educationPreferenceStrictness: profileRecord.educationPreferenceStrictness ?? null,
          lifestylePreferences: profileRecord.lifestylePreferences ?? null,
          educationLevelPublic: profileRecord.educationLevel ?? null,
          industry: profileRecord.industry ?? null,
          workStyle: profileRecord.workStyle ?? null,
          photos: Array.isArray(profileRecord.photos) ? (profileRecord.photos as string[]) : [],
          location: null,
          visible: profileRecord.visibility === "standard",
          reviewNotes: null,
          lastSubmittedAt: null,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.verificationRefreshedAt?.toISOString() ?? user.createdAt.toISOString()
        }
      : null;

    res.json({
      user: sessionUser,
      profile,
      intake,
      features: {
        canAccessIntake: true,
        canUseMessaging: true,
        canSeeDiscovery: true,
        profileStatus: sessionUser.state
      },
      nextStep: sessionUser.state === "ACTIVE" ? "READY_TO_USE" : "COMPLETE_INTAKE"
    });
  })
);

router.patch(
  "/me/profile",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }

    const payload = profileUpdateSchema.parse(req.body);
    const existing = await prisma.profile.findUnique({ where: { userId } });
    if (!existing) {
      throw new AppError(404, "profile_not_found");
    }

    const updateData: Record<string, unknown> = {};
    let safetyResult: { action: "warn" | "throttle"; score: number; reasons: string[]; signalId: string } | null =
      null;

    if (payload.bio !== undefined) {
      const normalizedBio = payload.bio ? payload.bio.trim() : null;
      if (normalizedBio && abuseGuardrailsEnabled()) {
        const domains = extractDomains(normalizedBio);
        const score = scoreSolicitation({
          bio: normalizedBio,
          outboundDomains: domains,
          messages: []
        });
        if (shouldWarn(score.score) || shouldThrottle(score.score)) {
          const signal = await recordModerationSignal({
            userId,
            kind: "job_solicitation",
            score: score.score,
            reasons: score.reasons,
            context: buildSolicitationContext({
              source: "profile",
              score,
              domains,
              messageCount: 0,
              containsLinks: domains.length > 0
            })
          });
          if (shouldThrottle(score.score)) {
            const state = await prisma.user.findUnique({
              where: { id: userId },
              select: { solicitationStrikes: true, lastSolicitationAt: true }
            });
            if (state) {
              await applySolicitationStrike({ userId, state });
            }
            updateData.visibility = "limited";
            safetyResult = {
              action: "throttle",
              score: score.score,
              reasons: score.reasons,
              signalId: signal.id
            };
          } else {
            safetyResult = {
              action: "warn",
              score: score.score,
              reasons: score.reasons,
              signalId: signal.id
            };
          }
        }
      }
      updateData.bio = normalizedBio;
    }

    if (payload.educationLevel !== undefined) updateData.educationLevel = payload.educationLevel;
    if (payload.financialComfort !== undefined) updateData.financialComfort = payload.financialComfort;
    if (payload.spendingStyle !== undefined) updateData.spendingStyle = payload.spendingStyle;
    if (payload.workIntensity !== undefined) updateData.workIntensity = payload.workIntensity;
    if (payload.educationPreferenceStrictness !== undefined) {
      updateData.educationPreferenceStrictness = payload.educationPreferenceStrictness;
    }
    if (payload.lifestylePreferences !== undefined) updateData.lifestylePreferences = payload.lifestylePreferences;
    if (payload.industry !== undefined) updateData.industry = payload.industry;
    if (payload.workStyle !== undefined) updateData.workStyle = payload.workStyle;

    const updated = await prisma.profile.update({
      where: { userId },
      data: updateData
    });
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { createdAt: true, verificationRefreshedAt: true }
    });
    const createdAt = user?.createdAt ? user.createdAt.toISOString() : new Date().toISOString();
    const updatedAt = user?.verificationRefreshedAt
      ? user.verificationRefreshedAt.toISOString()
      : createdAt;

    res.json({
      ok: true,
      profile: {
        userId,
        displayName: updated.displayName,
        birthdate: updated.birthdate ? updated.birthdate.toISOString() : null,
        gender: updated.gender ?? null,
        bio: updated.bio ?? null,
        educationLevel: updated.educationLevel ?? null,
        financialComfort: updated.financialComfort ?? null,
        spendingStyle: updated.spendingStyle ?? null,
        workIntensity: updated.workIntensity ?? null,
        educationPreferenceStrictness: updated.educationPreferenceStrictness ?? null,
        lifestylePreferences: updated.lifestylePreferences ?? null,
        educationLevelPublic: updated.educationLevel ?? null,
        industry: updated.industry ?? null,
        workStyle: updated.workStyle ?? null,
        photos: Array.isArray(updated.photos) ? (updated.photos as string[]) : [],
        location: null,
        visible: updated.visibility === "standard",
        reviewNotes: null,
        lastSubmittedAt: null,
        createdAt,
        updatedAt
      },
      safety: safetyResult ?? undefined
    });
  })
);

export { router as meRouter };
