import { vi } from "vitest";

process.env.NODE_ENV ??= "test";
process.env.JWT_SECRETS ??= "test-jwt-secret";
process.env.TURN_STATIC_SECRET ??= "test-turn-static-secret";
process.env.RTC_SIGNALING_SECRET ??= "test-rtc-signaling-secret";
process.env.REAUTH_SECRET ??= "test-reauth-secret";
process.env.CSRF_SECRET ??= "test-csrf-secret";

class MockRedis {
  status = "ready";
  connect = vi.fn(async () => undefined);
  quit = vi.fn(async () => undefined);
  disconnect = vi.fn(async () => undefined);
  del = vi.fn(async () => 1);
  scan = vi.fn(async () => ["0", []] as [string, string[]]);
  unlink = vi.fn(async (...keys: string[]) => keys.length);
  on = vi.fn(() => this);
  once = vi.fn(() => this);
  duplicate = vi.fn(() => new MockRedis());
}

class MockQueue {
  name: string;
  add = vi.fn(async () => ({ id: "mock-job" }));
  waitUntilReady = vi.fn(async () => undefined);
  getJobs = vi.fn(async () => []);
  close = vi.fn(async () => undefined);

  constructor(name: string) {
    this.name = name;
  }
}

class MockWorker {
  on = vi.fn(() => this);
  close = vi.fn(async () => undefined);
}

vi.mock("ioredis", () => ({
  default: MockRedis,
  Redis: MockRedis,
}));

vi.mock("bullmq", () => ({
  Queue: MockQueue,
  Worker: MockWorker,
}));

const makeModel = () => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  createMany: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  upsert: vi.fn(),
  delete: vi.fn(),
  deleteMany: vi.fn(),
  count: vi.fn(),
  aggregate: vi.fn(),
  groupBy: vi.fn(),
});

const prismaBase: Record<string, any> = {
  $connect: vi.fn(),
  $disconnect: vi.fn(),
  $queryRaw: vi.fn(),
  $queryRawUnsafe: vi.fn(),
  $executeRaw: vi.fn(),
  $executeRawUnsafe: vi.fn(),
  $on: vi.fn(),
  $use: vi.fn(),
};

const modelCache = new Map<string, ReturnType<typeof makeModel>>();

const mockPrisma = new Proxy(prismaBase, {
  get(target, prop, receiver) {
    if (prop in target) {
      return Reflect.get(target, prop, receiver);
    }
    if (typeof prop !== "string") {
      return undefined;
    }
    if (!modelCache.has(prop)) {
      modelCache.set(prop, makeModel());
    }
    return modelCache.get(prop);
  }
}) as Record<string, any>;

mockPrisma.$transaction = vi.fn(async (input: any) => {
  if (typeof input === "function") {
    return input(mockPrisma);
  }
  if (Array.isArray(input)) {
    return Promise.all(input);
  }
  return input;
});

vi.mock("@prisma/client", async (importOriginal) => {
  const actual = await importOriginal<any>();
  const MatchStatus = actual?.MatchStatus ?? { pending: "pending", active: "active", expired: "expired", unmatched: "unmatched" } as const;
  const CallStatus = actual?.CallStatus ?? { completed: "completed", canceled: "canceled", missed: "missed" } as const;
  const ExperimentStatus = actual?.ExperimentStatus ?? { draft: "draft", running: "running", paused: "paused", completed: "completed" } as const;
  const ConversationState = actual?.ConversationState ?? { pending: "pending", active: "active", expired: "expired" } as const;
  const CallSignalType = actual?.CallSignalType ?? { offer: "offer", answer: "answer", candidate: "candidate" } as const;
  const ProxyStatus = actual?.ProxyStatus ?? { open: "open", closed: "closed" } as const;
  const ModerationEventType = actual?.ModerationEventType ?? { text: "text", report: "report" } as const;
  const VerificationStatus =
    actual?.VerificationStatus ?? { pending: "pending", approved: "approved", declined: "declined" } as const;
  return {
    ...(actual ?? {}),
    Prisma: {
      ...(actual?.Prisma ?? {}),
      InputJsonValue: Object,
      DbNull: "DbNull"
    },
    MatchStatus,
    CallStatus,
    ExperimentStatus,
    ConversationState,
    CallSignalType,
    ProxyStatus,
    ModerationEventType,
    VerificationStatus,
    PrismaClient: vi.fn(() => mockPrisma),
  };
});

vi.mock("../src/lib/prisma", () => ({
  prisma: mockPrisma,
}));
