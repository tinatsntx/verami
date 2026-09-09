// Run with the canonical backend environment. No recipient data is printed.
const { PrismaClient } = require('../prisma/generated/client');
const prisma = new PrismaClient();
async function main() {
  const service = require('../dist/services/emailPreferences');
  const revoke = process.argv.indexOf('--revoke-hash');
  if (revoke !== -1) {
    const hash = process.argv[revoke + 1];
    if (!/^[a-f0-9]{64}$/.test(hash || '')) throw new Error('Expected an HMAC identity');
    await service.revokeUnsubscribeTokens(hash);
    console.log('Unsubscribe tokens revoked. Privacy email remains available.');
    return;
  }
  let cursor;
  let scanned = 0;
  do {
    const rows = await prisma.waitlistEntry.findMany({ where: { email: { not: null } }, orderBy: { id: 'asc' }, take: 100, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), select: { id: true, email: true } });
    for (const row of rows) await service.ensureEmailPreference(row.email);
    scanned += rows.length;
    if (rows.length < 100) break;
    cursor = rows[rows.length - 1].id;
  } while (cursor);
  console.log(JSON.stringify({ backfillComplete: true, scanned }));
}
main().catch(() => { console.error('Email preference maintenance failed; no recipients were sent email.'); process.exitCode = 1; }).finally(async () => { await prisma.$disconnect(); process.exit(process.exitCode || 0); });
