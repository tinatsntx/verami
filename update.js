const fs = require('fs');
const file = 'packages/api/src/services/accountDeletionService.ts';
let content = fs.readFileSync(file, 'utf8');

const search = `  const claimed: string[] = [];
  for (const request of due) {
    const targetUser = await prisma.user.findUnique({
      where: { id: request.userId },
      select: { deletionHold: true, deletionHoldReason: true, billingStatus: true }
    });`;

const replace = `  const targetUserIds = Array.from(new Set(due.map((r) => r.userId)));
  const targetUsers = await prisma.user.findMany({
    where: { id: { in: targetUserIds } },
    select: { id: true, deletionHold: true, deletionHoldReason: true, billingStatus: true }
  });
  const userLookup = new Map(targetUsers.map((u) => [u.id, u]));

  const claimed: string[] = [];
  for (const request of due) {
    const targetUser = userLookup.get(request.userId);`;

content = content.replace(search, replace);
fs.writeFileSync(file, content, 'utf8');
