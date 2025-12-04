import { vi } from "vitest";

const makeModel = () => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  upsert: vi.fn(),
  delete: vi.fn(),
});

const mockPrisma = {
  moderationEvent: makeModel(),
  proxySession: makeModel(),
  riskScore: makeModel(),
  experiment: makeModel(),
  conversation: makeModel(),
  call: makeModel(),
  match: makeModel(),
};

vi.mock("@prisma/client", () => {
  const MatchStatus = { pending: "pending", active: "active", expired: "expired", unmatched: "unmatched" } as const;
  const CallStatus = { completed: "completed", canceled: "canceled", missed: "missed" } as const;
  const ExperimentStatus = { draft: "draft", running: "running", paused: "paused", completed: "completed" } as const;
  return {
    Prisma: {},
    MatchStatus,
    CallStatus,
    ExperimentStatus,
    PrismaClient: vi.fn(() => mockPrisma),
  };
});

vi.mock("../src/lib/prisma", () => ({
  prisma: mockPrisma,
}));
