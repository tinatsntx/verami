import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const sendConciergeMessageMock = vi.fn();
const enqueueSmsSendJobMock = vi.fn();
const getDefaultQueueMock = vi.fn(() => ({ name: "default" }));
const userFindUniqueMock = vi.fn();
const userContactPrefFindUniqueMock = vi.fn();
const userContactPrefCreateMock = vi.fn();
const userContactPrefUpdateMock = vi.fn();
const conciergeOptInUpsertMock = vi.fn();

vi.mock("../src/middleware/auth", () => ({
  authMiddleware: (req: any, _res: any, next: any) => {
    req.user = { sub: "user_self" };
    next();
  },
}));

vi.mock("../src/middleware/requireFlag", () => ({
  requireFlag: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../src/middleware/rateLimit", () => ({
  rateLimit: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../src/services/conciergeSmsService", () => ({
  SmsConciergeError: class SmsConciergeError extends Error {
    status: number;
    code: string;

    constructor(code: string, message: string, status = 400) {
      super(message);
      this.code = code;
      this.status = status;
    }
  },
  sendConciergeMessage: sendConciergeMessageMock,
}));

vi.mock("../src/jobs/smsSendJob", () => ({
  enqueueSmsSendJob: enqueueSmsSendJobMock,
}));

vi.mock("../src/lib/queues", () => ({
  getDefaultQueue: getDefaultQueueMock,
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: userFindUniqueMock,
    },
    userContactPref: {
      findUnique: userContactPrefFindUniqueMock,
      create: userContactPrefCreateMock,
      update: userContactPrefUpdateMock,
      upsert: vi.fn().mockResolvedValue({}),
    },
    conciergeOptIn: {
      upsert: conciergeOptInUpsertMock,
    },
  },
}));

vi.mock("../src/analytics/metrics", () => ({
  smsOptInCounter: { add: vi.fn() },
  smsOptOutCounter: { add: vi.fn() },
}));

describe("concierge SMS route authz", () => {
  beforeEach(() => {
    vi.resetModules();
    sendConciergeMessageMock.mockReset();
    enqueueSmsSendJobMock.mockReset();
    getDefaultQueueMock.mockClear();
    userFindUniqueMock.mockReset();
    userContactPrefFindUniqueMock.mockReset();
    userContactPrefCreateMock.mockReset();
    userContactPrefUpdateMock.mockReset();
    conciergeOptInUpsertMock.mockReset();
    sendConciergeMessageMock.mockResolvedValue({ kind: "sent", sid: "SM123" });
    userFindUniqueMock.mockResolvedValue({ phoneNumber: "+12125550155" });
    userContactPrefFindUniqueMock.mockResolvedValue(null);
    userContactPrefCreateMock.mockResolvedValue({ userId: "user_self", locale: null });
    conciergeOptInUpsertMock.mockResolvedValue({});
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test("rejects sending SMS for another user id", async () => {
    const { default: router } = await import("../src/routes/conciergeSms");
    const app = express();
    app.use(express.json());
    app.use(router);

    const response = await request(app)
      .post("/concierge/sms/send")
      .send({ userId: "user_other", templateKey: "welcome" })
      .expect(403);

    expect(response.body).toEqual({ error: "FORBIDDEN" });
    expect(sendConciergeMessageMock).not.toHaveBeenCalled();
  });

  test("binds opt-in writes to the authenticated subject", async () => {
    const { default: router } = await import("../src/routes/conciergeSms");
    const app = express();
    app.use(express.json());
    app.use(router);

    await request(app)
      .post("/concierge/optin")
      .send({ channel: "sms", phone: "+12125550155", source: "test" })
      .expect(200);

    expect(userContactPrefCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "user_self" }),
      }),
    );
    expect(conciergeOptInUpsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user_self" },
      }),
    );
  });
});
