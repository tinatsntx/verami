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
  experimentAssignment: makeModel(),
  experimentExposure: makeModel(),
  conversation: makeModel(),
  call: makeModel(),
  match: makeModel(),
  callSession: makeModel(),
  auditLog: makeModel(),
  user: makeModel()
};

vi.mock("@prisma/client", () => {
  const MatchStatus = { pending: "pending", active: "active", expired: "expired", unmatched: "unmatched" } as const;
  const CallStatus = { completed: "completed", canceled: "canceled", missed: "missed" } as const;
  const ExperimentStatus = { draft: "draft", running: "running", paused: "paused", completed: "completed" } as const;
  const ConversationState = { pending: "pending", active: "active", expired: "expired" } as const;
  const CallSignalType = { offer: "offer", answer: "answer", candidate: "candidate" } as const;
  const ProxyStatus = { open: "open", closed: "closed" } as const;
  const ModerationEventType = { text: "text", report: "report" } as const;
  return {
    Prisma: {},
    MatchStatus,
    CallStatus,
    ExperimentStatus,
    ConversationState,
    CallSignalType,
    ProxyStatus,
    ModerationEventType,
    PrismaClient: vi.fn(() => mockPrisma),
  };
});

vi.mock("../src/lib/prisma", () => ({
  prisma: mockPrisma,
}));
