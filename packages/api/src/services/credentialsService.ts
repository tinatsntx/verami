import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { verifyTotp } from "./totpService";

export class CredentialError extends Error {}

export async function verifySensitiveCredentials(
  userId: string,
  password?: string | null,
  totpCode?: string | null
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true, totpSecret: true }
  });
  if (!user) {
    throw new CredentialError("USER_NOT_FOUND");
  }
  if (user.passwordHash) {
    if (!password) {
      throw new CredentialError("PASSWORD_REQUIRED");
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      throw new CredentialError("PASSWORD_INVALID");
    }
  }
  if (user.totpSecret) {
    if (!verifyTotp(user.totpSecret, totpCode)) {
      throw new CredentialError("TOTP_INVALID");
    }
  }
}
