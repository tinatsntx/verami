import { PrismaClient } from "./generated/client";

import { CANDIDATES } from "../src/matchmaker/candidates";

const prisma = new PrismaClient();

function estimateBirthdate(age: number): Date {
  const now = new Date();
  const year = now.getUTCFullYear() - age;
  return new Date(Date.UTC(year, 0, 1));
}

async function upsertCandidate(email: string, data: (typeof CANDIDATES)[number]) {
  const existing = await prisma.user.findUnique({ where: { email } });

  if (!existing) {
    const created = await prisma.user.create({
      data: {
        email,
        profile: {
          create: {
            displayName: data.name,
            birthdate: estimateBirthdate(data.age),
            bio: data.about,
            photos: [],
            visibility: "standard",
            consentMatchmaking: true,
            consentVerification: false,
          },
        },
        valuesMap: {
          create: {
            map: {
              pronouns: data.pronouns,
              values: data.values,
              interests: data.interests,
              dealbreakers: data.dealbreakers,
              readyFor: data.readyFor ?? [],
              city: data.city,
              neighborhood: data.neighborhood,
              occupation: data.occupation,
              tagline: data.tagline,
              lifestyle: data.lifestyle,
            },
          },
        },
        preferences: {
          create: {
            dealbreakers: data.dealbreakers,
          },
        },
      },
    });
    return created;
  }

  await prisma.profile.upsert({
    where: { userId: existing.id },
    update: {
      displayName: data.name,
      birthdate: estimateBirthdate(data.age),
      bio: data.about,
    },
    create: {
      userId: existing.id,
      displayName: data.name,
      birthdate: estimateBirthdate(data.age),
      bio: data.about,
      photos: [],
      visibility: "standard",
      consentMatchmaking: true,
      consentVerification: false,
    },
  });

  await prisma.valuesMap.upsert({
    where: { userId: existing.id },
    update: {
      map: {
        pronouns: data.pronouns,
        values: data.values,
        interests: data.interests,
        dealbreakers: data.dealbreakers,
        readyFor: data.readyFor ?? [],
        city: data.city,
        neighborhood: data.neighborhood,
        occupation: data.occupation,
        tagline: data.tagline,
        lifestyle: data.lifestyle,
      },
    },
    create: {
      userId: existing.id,
      map: {
        pronouns: data.pronouns,
        values: data.values,
        interests: data.interests,
        dealbreakers: data.dealbreakers,
        readyFor: data.readyFor ?? [],
        city: data.city,
        neighborhood: data.neighborhood,
        occupation: data.occupation,
        tagline: data.tagline,
        lifestyle: data.lifestyle,
      },
    },
  });

  await prisma.preferences.upsert({
    where: { userId: existing.id },
    update: {
      dealbreakers: data.dealbreakers,
    },
    create: {
      userId: existing.id,
      dealbreakers: data.dealbreakers,
    },
  });

  return existing;
}

export async function main() {
  for (const candidate of CANDIDATES) {
    const email = `${candidate.id}@seed.duet`;
    await upsertCandidate(email, candidate);
  }
}

main()
  .catch((err) => {
    console.error("Seed error", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
