import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No database and no PayPal: prisma, the PayPal client and the stake status write are all mocked.
vi.mock("../db/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    stakeIntent: { findUnique: vi.fn() },
    adminAudit: { create: vi.fn() },
  },
}));
vi.mock("../services/paypalClient.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/paypalClient.js")>()),
  voidPaypalAuthorization: vi.fn(),
  getPaypalAuthorizationStatus: vi.fn(),
}));
vi.mock("../services/stakeService.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/stakeService.js")>()),
  updateStakeStatusById: vi.fn(),
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { getPaypalAuthorizationStatus, voidPaypalAuthorization } from "../services/paypalClient.js";
import { updateStakeStatusById } from "../services/stakeService.js";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const ADMIN_ID = "70000000-0000-4000-8000-0000000000ad";
const STAKE_ID = "70000000-0000-4000-8000-000000000051";
const AUTH_ID = "AUTH-SYNTHETIC-VOID1";
const STAKE = { id: STAKE_ID, provider: "paypal", status: "authorized", paypalAuthorizationId: AUTH_ID };
const VOIDED = { ...STAKE, status: "voided" };

const voidMock = vi.mocked(voidPaypalAuthorization);
const statusMock = vi.mocked(getPaypalAuthorizationStatus);
const updateMock = vi.mocked(updateStakeStatusById);
const auditCreate = prisma.adminAudit.create as unknown as ReturnType<typeof vi.fn>;

function voidStake() {
  const token = jwt.sign({ sub: ADMIN_ID, roles: ["admin"] }, JWT_SECRET);
  return request(createApp()).post(`/admin/stakes/${STAKE_ID}/void`).set("Authorization", `Bearer ${token}`);
}

describe("POST /admin/stakes/:id/void", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.user.findUnique as any).mockImplementation(async (args: any) =>
      args?.where?.id === ADMIN_ID ? { id: ADMIN_ID } : null,
    );
    (prisma.stakeIntent.findUnique as any).mockResolvedValue(STAKE);
    auditCreate.mockResolvedValue({});
    updateMock.mockResolvedValue(VOIDED as any);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("voids at PayPal, marks the stake voided and audits admin_void", async () => {
    voidMock.mockResolvedValue(undefined);

    const res = await voidStake();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, item: VOIDED });
    expect(voidMock).toHaveBeenCalledWith(AUTH_ID);
    expect(statusMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledWith(STAKE_ID, "voided");
    expect(auditCreate).toHaveBeenCalledTimes(1);
    const data = auditCreate.mock.calls[0][0].data;
    expect(data.action).toBe("stake.void");
    expect(data.notes.startsWith("admin_void | ")).toBe(true);
    expect(data.notes).toContain(JSON.stringify({ stakeId: STAKE_ID, authorizationId: AUTH_ID }));
  });

  it("treats a failed void on an authorization already VOIDED at PayPal as released", async () => {
    voidMock.mockRejectedValue(new Error("PayPal request failed (422): synthetic"));
    statusMock.mockResolvedValue("VOIDED");

    const res = await voidStake();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, item: VOIDED });
    expect(statusMock).toHaveBeenCalledWith(AUTH_ID);
    expect(updateMock).toHaveBeenCalledWith(STAKE_ID, "voided");
    expect(auditCreate).toHaveBeenCalledTimes(1);
    const data = auditCreate.mock.calls[0][0].data;
    expect(data.action).toBe("stake.void");
    expect(data.notes.startsWith("admin_void_already_voided | ")).toBe(true);
    expect(data.notes).toContain(JSON.stringify({ stakeId: STAKE_ID, authorizationId: AUTH_ID }));
  });

  it.each(["CAPTURED", "CREATED", "PARTIALLY_CAPTURED", "voided", ""])(
    "answers 502 without updating or auditing when the void fails and PayPal reports %j",
    async (paypalStatus) => {
      voidMock.mockRejectedValue(new Error("PayPal request failed (422): synthetic"));
      statusMock.mockResolvedValue(paypalStatus);

      const res = await voidStake();

      expect(res.status).toBe(502);
      expect(res.body).toEqual({ error: "void_failed" });
      expect(updateMock).not.toHaveBeenCalled();
      expect(auditCreate).not.toHaveBeenCalled();
    },
  );

  it("answers 502 without updating or auditing when the void fails and the status read fails", async () => {
    voidMock.mockRejectedValue(new Error("PayPal request failed (500): synthetic"));
    statusMock.mockRejectedValue(new Error("PayPal request failed (404): synthetic"));

    const res = await voidStake();

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: "void_failed" });
    expect(updateMock).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });
});
