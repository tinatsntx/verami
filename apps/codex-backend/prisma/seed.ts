// file: prisma/seed.ts
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma';

const seed = async () => {
  const adminEmail = process.env.ADMIN_EMAIL ?? 'admin@duet.local';
  const adminPassword = process.env.ADMIN_PASSWORD ?? 'changeme';

  const passwordHash = await bcrypt.hash(adminPassword, 10);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      role: 'ADMIN',
      state: 'ACTIVE',
      passwordHash,
      emailVerifiedAt: new Date()
    },
    create: {
      email: adminEmail,
      emailVerifiedAt: new Date(),
      role: 'ADMIN',
      state: 'ACTIVE',
      passwordHash
    }
  });

  await prisma.profile.upsert({
    where: { userId: admin.id },
    update: {
      displayName: 'Administrator',
      visible: false
    },
    create: {
      userId: admin.id,
      displayName: 'Administrator',
      visible: false
    }
  });
};

seed()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
