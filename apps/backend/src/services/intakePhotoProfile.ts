import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errors';
import { intakeSubmitSchema } from '../schemas/intake';

// Photos precede final submission. Use only the signed-in member's saved,
// validated basics, and leave submission and consent gates untouched.
export async function ensureIntakePhotoProfile(userId: string) {
  const draft = await prisma.intakeDraft.findUnique({ where: { userId } });
  const payload = draft?.payload as { basics?: unknown } | null;
  const basics = intakeSubmitSchema.shape.basics
    .pick({ displayName: true, birthdate: true })
    .strip()
    .safeParse(payload?.basics);
  if (!basics.success) {
    throw new AppError(
      409,
      'profile_basics_required',
      'Save your name and date of birth in Basics before adding a photo.',
    );
  }

  return prisma.profile.upsert({
    where: { userId },
    create: {
      userId,
      displayName: basics.data.displayName,
      birthdate: new Date(basics.data.birthdate),
      photos: [],
      consentMatchmaking: false,
      consentVerification: false,
    },
    update: {},
    select: { photos: true },
  });
}
