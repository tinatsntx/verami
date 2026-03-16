import {
  PrismaClient,
  RcfaForm,
  RcfaProfileStatus,
  RcfaSessionStatus,
  RcfaUseStatus,
} from "../prisma/generated/client";

const prisma = new PrismaClient();

const DALLAS_LAT = 32.7767;
const DALLAS_LNG = -96.797;

type QaSeedUser = {
  email: string;
  displayName: string;
  bio: string;
  values: string[];
  interests: string[];
  relationshipGoal: string;
  relationshipStructure: string;
  childrenPreference: string;
};

type ConstructScore = {
  score: number;
  count: number;
  uncertainty: number;
};

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`[qa-seed] Missing required env var: ${name}`);
  }
  return value.toLowerCase();
}

function readCliOption(name: string): string | null {
  const prefix = `--${name}=`;
  const arg = process.argv.find((entry) => entry.startsWith(prefix));
  if (!arg) return null;
  const value = arg.slice(prefix.length).trim();
  return value.length ? value : null;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value == null) return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on") {
    return true;
  }
  if (normalized === "0" || normalized === "false" || normalized === "no" || normalized === "off") {
    return false;
  }
  return fallback;
}

function daysFromNow(days: number): Date {
  const now = new Date();
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

function estimateBirthdate(age: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - age, 0, 1));
}

function buildConstructScores(seedOffset: number): Record<string, ConstructScore> {
  return {
    ES: { score: 3.6 + seedOffset * 0.02, count: 4, uncertainty: 0.2 },
    ER: { score: 3.5 + seedOffset * 0.03, count: 4, uncertainty: 0.2 },
    CR: { score: 3.7 + seedOffset * 0.01, count: 4, uncertainty: 0.2 },
    AG: { score: 3.8 + seedOffset * 0.01, count: 4, uncertainty: 0.2 },
    CO: { score: 3.4 + seedOffset * 0.02, count: 4, uncertainty: 0.2 },
    AA: { score: 2.3 + seedOffset * 0.02, count: 4, uncertainty: 0.2 },
    AV: { score: 2.2 + seedOffset * 0.01, count: 4, uncertainty: 0.2 },
    ACP: { score: 3.6 + seedOffset * 0.02, count: 4, uncertainty: 0.2 },
    EM: { score: 3.9 + seedOffset * 0.01, count: 4, uncertainty: 0.2 },
    TF: { score: 3.7 + seedOffset * 0.02, count: 4, uncertainty: 0.2 },
  };
}

function buildValidityReport() {
  return {
    attentionFailed: [],
    impressionManagement: "none" as const,
    inconsistencyPairs: [],
    responsePatternFlags: [],
    speedingFlag: false,
    dataQualityScore: 93,
    interpretability: "INTERPRETABLE" as const,
    flags: [],
  };
}

function buildProfileSummary(constructScores: Record<string, ConstructScore>) {
  const constructLabels: Record<string, string> = {
    ES: "Emotional Stability",
    ER: "Emotion Regulation",
    CR: "Conflict Repair",
    AG: "Agreeableness",
    CO: "Conscientiousness",
    AA: "Attachment Anxiety",
    AV: "Attachment Avoidance",
    ACP: "Commitment Orientation",
    EM: "Empathy Responsiveness",
    TF: "Trust Forgiveness",
  };

  return {
    constructs: Object.entries(constructScores).map(([id, record]) => ({
      id,
      name: constructLabels[id] ?? id,
      score: Number(record.score.toFixed(2)),
      normStatus: "PRE_CALIBRATION",
      uncertainty: record.uncertainty,
      summary: "QA seed profile for end-to-end match and messaging verification.",
    })),
    interpretability: "INTERPRETABLE" as const,
    dataQualityScore: 93,
  };
}

async function ensureRcfaArtifacts(userId: string, seedOffset: number) {
  const constructScores = buildConstructScores(seedOffset);
  const validityReport = buildValidityReport();
  const profileSummary = buildProfileSummary(constructScores);
  const completedAt = new Date();

  const preferenceProfile = {
    relationship_goal: "long-term committed",
    relationship_structure: "monogamy",
    children_preference: "want kids",
    relationship_timeline: "intentional this year",
    future_talk_timing: "early",
    living_arrangement_preference: "co-located",
    social_energy_preference: "balanced",
    communication_frequency_preference: "daily",
    long_distance_openness: "open if values align",
  };

  const latest = await prisma.rcfaAssessmentResult.findFirst({
    where: { userId },
    orderBy: { completedAt: "desc" },
  });

  if (!latest) {
    const session = await prisma.rcfaAssessmentSession.create({
      data: {
        userId,
        form: RcfaForm.QUICK,
        status: RcfaSessionStatus.COMPLETED,
        language: "en",
        seed: 44001 + seedOffset,
        totalItems: 44,
        responseCount: 44,
        totalResponseTimeMs: 88000,
        medianResponseTimeMs: 1800,
        completedAt,
      },
    });

    await prisma.rcfaAssessmentResult.create({
      data: {
        userId,
        sessionId: session.id,
        form: RcfaForm.QUICK,
        interpretability: "INTERPRETABLE",
        useStatus: RcfaUseStatus.ELIGIBLE,
        dataQualityScore: 93,
        normStatus: "PRE_CALIBRATION",
        constructScores: constructScores as unknown as object,
        preferenceProfile: preferenceProfile as unknown as object,
        validityReport: validityReport as unknown as object,
        profileSummary: profileSummary as unknown as object,
        completedAt,
      },
    });
    return;
  }

  await prisma.rcfaAssessmentResult.update({
    where: { id: latest.id },
    data: {
      interpretability: "INTERPRETABLE",
      useStatus: RcfaUseStatus.ELIGIBLE,
      dataQualityScore: 93,
      normStatus: "PRE_CALIBRATION",
      constructScores: constructScores as unknown as object,
      preferenceProfile: preferenceProfile as unknown as object,
      validityReport: validityReport as unknown as object,
      profileSummary: profileSummary as unknown as object,
      completedAt,
    },
  });

  await prisma.rcfaAssessmentSession.updateMany({
    where: { id: latest.sessionId },
    data: {
      status: RcfaSessionStatus.COMPLETED,
      totalItems: 44,
      responseCount: 44,
      totalResponseTimeMs: 88000,
      medianResponseTimeMs: 1800,
      completedAt,
    },
  });
}

async function upsertQaUser(config: QaSeedUser, seedOffset: number) {
  const now = new Date();
  const user = await prisma.user.upsert({
    where: { email: config.email },
    create: {
      email: config.email,
      verified: true,
      verifiedAt: now,
      intakeComplete: true,
      phoneVerified: true,
      phoneVerifiedAt: now,
      selfieStatus: "approved",
      selfieUploadedAt: now,
      launchMode: "IN_PILOT",
      launchCheckedAt: now,
      launchRiskFlags: [],
      rcfaStatus: RcfaProfileStatus.COMPLETED,
      rcfaUpdatedAt: now,
      planStatus: "inactive",
      membershipStatus: "INACTIVE",
    },
    update: {
      verified: true,
      verifiedAt: now,
      intakeComplete: true,
      phoneVerified: true,
      phoneVerifiedAt: now,
      selfieStatus: "approved",
      selfieUploadedAt: now,
      launchMode: "IN_PILOT",
      launchCheckedAt: now,
      launchRiskFlags: [],
      rcfaStatus: RcfaProfileStatus.COMPLETED,
      rcfaUpdatedAt: now,
    },
  });

  await prisma.profile.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      displayName: config.displayName,
      birthdate: estimateBirthdate(34 + seedOffset),
      bio: config.bio,
      photos: [],
      visibility: "standard",
      consentMatchmaking: true,
      consentVerification: true,
    },
    update: {
      displayName: config.displayName,
      birthdate: estimateBirthdate(34 + seedOffset),
      bio: config.bio,
      visibility: "standard",
      consentMatchmaking: true,
      consentVerification: true,
    },
  });

  await prisma.valuesMap.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      map: {
        city: "Dallas",
        state: "TX",
        zip: "75201",
        coordinates: [DALLAS_LAT, DALLAS_LNG],
        values: config.values,
        interests: config.interests,
        dealbreakers: [],
        lifestyle: {
          smoking: "no",
          drinking: "sometimes",
          wantsKids: "open",
        },
        relationship_goal: config.relationshipGoal,
        relationship_structure: config.relationshipStructure,
        children_preference: config.childrenPreference,
      },
    },
    update: {
      map: {
        city: "Dallas",
        state: "TX",
        zip: "75201",
        coordinates: [DALLAS_LAT, DALLAS_LNG],
        values: config.values,
        interests: config.interests,
        dealbreakers: [],
        lifestyle: {
          smoking: "no",
          drinking: "sometimes",
          wantsKids: "open",
        },
        relationship_goal: config.relationshipGoal,
        relationship_structure: config.relationshipStructure,
        children_preference: config.childrenPreference,
      },
    },
  });

  await prisma.preferences.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      ageMin: 29,
      ageMax: 44,
      maxDistanceKm: 50,
      dealbreakers: [],
    },
    update: {
      ageMin: 29,
      ageMax: 44,
      maxDistanceKm: 50,
      dealbreakers: [],
    },
  });

  await prisma.verificationStatus.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      provider: "selfie",
      status: "verified",
      reference: "qa-seed-match-chat",
    },
    update: {
      provider: "selfie",
      status: "verified",
      reference: "qa-seed-match-chat",
    },
  });

  await ensureRcfaArtifacts(user.id, seedOffset);
  return user;
}

async function ensureOpenMatch(userAId: string, userBId: string) {
  const now = new Date();
  const existing = await prisma.match.findFirst({
    where: {
      OR: [
        { a: userAId, b: userBId },
        { a: userBId, b: userAId },
      ],
    },
  });

  if (existing) {
    return prisma.match.update({
      where: { id: existing.id },
      data: {
        status: "chat_open",
        aChatConfirmedAt: now,
        bChatConfirmedAt: now,
        chatOpenedAt: now,
        closesAt: daysFromNow(10),
      },
    });
  }

  return prisma.match.create({
    data: {
      a: userAId,
      b: userBId,
      status: "chat_open",
      aChatConfirmedAt: now,
      bChatConfirmedAt: now,
      chatOpenedAt: now,
      closesAt: daysFromNow(10),
    },
  });
}

async function seedThread(matchId: string, userAId: string, userBId: string, resetThread: boolean) {
  if (resetThread) {
    await prisma.matchMessage.deleteMany({ where: { matchId } });
  }

  const existingCount = await prisma.matchMessage.count({ where: { matchId } });
  if (existingCount > 0) {
    return existingCount;
  }

  const firstTimestamp = new Date(Date.now() - 5 * 60 * 1000);
  const secondTimestamp = new Date(Date.now() - 4 * 60 * 1000);

  await prisma.matchMessage.create({
    data: {
      matchId,
      senderId: userAId,
      body: "Hey, glad we matched. How has your week been?",
      createdAt: firstTimestamp,
    },
  });

  await prisma.matchMessage.create({
    data: {
      matchId,
      senderId: userBId,
      body: "Good so far. I'd be up for coffee in Uptown this week.",
      createdAt: secondTimestamp,
    },
  });

  return 2;
}

async function main() {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error("[qa-seed] Missing DATABASE_URL. Run this command in an environment with backend DB access.");
  }

  const emailA = (readCliOption("a") ?? process.env.QA_MATCH_A_EMAIL ?? "").trim().toLowerCase();
  const emailB = (readCliOption("b") ?? process.env.QA_MATCH_B_EMAIL ?? "").trim().toLowerCase();
  if (!emailA) {
    requiredEnv("QA_MATCH_A_EMAIL");
  }
  if (!emailB) {
    requiredEnv("QA_MATCH_B_EMAIL");
  }

  const normalizedEmailA = emailA || requiredEnv("QA_MATCH_A_EMAIL");
  const normalizedEmailB = emailB || requiredEnv("QA_MATCH_B_EMAIL");

  if (normalizedEmailA === normalizedEmailB) {
    throw new Error("[qa-seed] QA_MATCH_A_EMAIL and QA_MATCH_B_EMAIL must be different emails.");
  }

  const resetThreadCli = readCliOption("reset-thread");
  const resetThread = parseBool(resetThreadCli ?? process.env.QA_RESET_THREAD, false);

  const userA = await upsertQaUser(
    {
      email: normalizedEmailA,
      displayName: (readCliOption("a-name") ?? process.env.QA_MATCH_A_NAME?.trim()) || "QA Avery",
      bio: "Intentional dater who values consistency, curiosity, and kindness.",
      values: ["Curiosity", "Reliability", "Growth"],
      interests: ["Coffee walks", "Live music", "Cooking"],
      relationshipGoal: "long-term committed",
      relationshipStructure: "monogamy",
      childrenPreference: "want kids",
    },
    1,
  );

  const userB = await upsertQaUser(
    {
      email: normalizedEmailB,
      displayName: (readCliOption("b-name") ?? process.env.QA_MATCH_B_NAME?.trim()) || "QA Blake",
      bio: "Looking for a grounded partner to build a real relationship with.",
      values: ["Trust", "Adventure", "Family"],
      interests: ["Museums", "Fitness", "Brunch"],
      relationshipGoal: "long-term committed",
      relationshipStructure: "monogamy",
      childrenPreference: "want kids",
    },
    2,
  );

  const match = await ensureOpenMatch(userA.id, userB.id);
  const threadCount = await seedThread(match.id, userA.id, userB.id, resetThread);

  console.log("");
  console.log("[qa-seed] Match + messaging scenario ready.");
  console.log(`- User A: ${normalizedEmailA} (${userA.id})`);
  console.log(`- User B: ${normalizedEmailB} (${userB.id})`);
  console.log(`- Match: ${match.id}`);
  console.log(`- Messages in thread: ${threadCount}`);
  console.log("");
  console.log("Manual hard-test flow:");
  console.log("1) Sign in as User A in one browser profile and open /results.");
  console.log("2) Sign in as User B in another browser profile/incognito and open /results.");
  console.log("3) Confirm the same match card appears for both users.");
  console.log("4) Open chat on both sides and send messages back and forth.");
  console.log("5) Refresh each side and verify messages persist and ordering is correct.");
  console.log("");
  console.log("Tip: set QA_RESET_THREAD=1 to wipe the thread and reseed baseline messages.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
