/**
 * Exact, case-insensitive Prisma string filter for an email address.
 * Prisma 5.22 renders `{ equals, mode: 'insensitive' }` as an unescaped ILIKE, so `_` and `%`
 * would act as wildcards; we escape them (and `\`, Postgres LIKE's default escape character).
 * A DB-backed test in routes/accountDeletion.test.ts guards this: if a future Prisma stops
 * using ILIKE, the escaping must go.
 */
export function exactEmailInsensitive(email: string): { equals: string; mode: 'insensitive' } {
  const normalized = email.trim().toLowerCase();
  return { equals: normalized.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
}
