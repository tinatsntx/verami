const fs = require('fs');
const file = 'packages/api/tests/accountDeletionService.test.ts';
let content = fs.readFileSync(file, 'utf8');

const search = `    vi.spyOn(prisma.user, "findUnique")
      .mockResolvedValueOnce({ deletionHold: false, billingStatus: "paid" } as any)
      .mockResolvedValueOnce({ deletionHold: false, billingStatus: "paid" } as any);`;

const replace = `    vi.spyOn(prisma.user, "findMany").mockResolvedValue([
      { id: "user_a", deletionHold: false, billingStatus: "paid" },
      { id: "user_b", deletionHold: false, billingStatus: "paid" }
    ] as any);`;

content = content.replace(search, replace);
fs.writeFileSync(file, content, 'utf8');
