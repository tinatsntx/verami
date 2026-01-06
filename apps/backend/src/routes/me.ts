import { Router } from "express";
import { prisma } from "../db/prisma";
import { asyncHandler, AppError } from "../middleware/errors";
import { isMembershipActive } from "../services/membershipService";

type SessionUser = {
  id: string;
  email: string | null;
  emailVerifiedAt: string | null;
  phone: string | null;
  phoneVerifiedAt: string | null;
  state: "UNVERIFIED" | "VERIFIED_ONBOARDING" | "PENDING_REVIEW" | "ACTIVE" | "NEEDS_CHANGES" | "SUSPENDED";
  role: "USER" | "ADMIN";
  createdAt: string;
  updatedAt: string;
};

const router = Router();

function deriveState(user: {
  phoneVerified: boolean;
  selfieStatus: string;
  planStatus: string;
  membershipActiveUntil: Date | null;
}): SessionUser["state"] {
  if (!user.phoneVerified || user.selfieStatus !== "approved") {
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
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, valuesMap: true }
    });
    if (!user) {
      throw new AppError(401, "unauthorized");
    }

    const sessionUser: SessionUser = {
      id: user.id,
      email: user.email,
      emailVerifiedAt: user.verifiedAt ? user.verifiedAt.toISOString() : null,
      phone: user.phoneNumber ?? null,
      phoneVerifiedAt: user.phoneVerifiedAt ? user.phoneVerifiedAt.toISOString() : null,
      state: deriveState({
        phoneVerified: user.phoneVerified,
        selfieStatus: user.selfieStatus,
        planStatus: user.planStatus,
        membershipActiveUntil: user.membershipActiveUntil ?? null,
      }),
      role: "USER",
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.verificationRefreshedAt?.toISOString() ?? user.createdAt.toISOString()
    };

    const profile = user.profile
      ? {
          userId: user.id,
          displayName: user.profile.displayName,
          birthdate: user.profile.birthdate ? user.profile.birthdate.toISOString() : null,
          gender: user.profile.gender ?? null,
          bio: user.profile.bio ?? null,
          photos: Array.isArray(user.profile.photos) ? (user.profile.photos as string[]) : [],
          location: null,
          visible: user.profile.visibility === "standard",
          reviewNotes: null,
          lastSubmittedAt: null,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.verificationRefreshedAt?.toISOString() ?? user.createdAt.toISOString()
        }
      : null;

    res.json({
      user: sessionUser,
      profile,
      intake: null,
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

export { router as meRouter };
