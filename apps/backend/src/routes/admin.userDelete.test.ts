import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No database and no PayPal: prisma and the deletion service are mocked.
vi.mock("../db/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    adminAudit: { create: vi.fn() },
  },
}));
vi.mock("../services/accountDeletionService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/accountDeletionService")>()),
  deleteAccountAsAdmin: vi.fn(),
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { deleteAccountAsAdmin } from "../services/accountDeletionService";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const ADMIN_ID = "70000000-0000-4000-8000-0000000000ad";
const TARGET_ID = "70000000-0000-4000-8000-0000000000d1";
const TARGET_EMAIL = "admin-delete-route-target@example.test";
const TARGET_PHONE = "+15550100111";
const TARGET = {
  id: TARGET_ID,
  email: TARGET_EMAIL,
  phone: TARGET_PHONE,
  phoneNumber: TARGET_PHONE,
  verified: true,
  phoneVerified: true,
  selfieStatus: "approved",
  selfieReviewReason: "synthetic free text",
  planStatus: "active_paid",
  membershipStatus: "active",
  membershipSource: "paypal",
  membershipActiveUntil: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

const deleteMock = vi.mocked(deleteAccountAsAdmin);
const auditCreate = prisma.adminAudit.create as unknown as ReturnType<typeof vi.fn>;
const token = () => jwt.sign({ sub: ADMIN_ID, roles: ["admin"] }, JWT_SECRET);

const handlers = [
  ["POST /admin/users/:id/delete", () => request(createApp()).post(`/admin/users/${TARGET_ID}/delete`)],
  [
    "POST /admin/users/delete-by-email",
    () => request(createApp()).post("/admin/users/delete-by-email").send({ email: TARGET_EMAIL.toUpperCase() }),
  ],
] as const;

function audits() {
  return auditCreate.mock.calls.map(([args]: any[]) => args.data);
}

describe.each(handlers)("%s", (_name, send) => {
  const call = () => send().set("Authorization", `Bearer ${token()}`);

  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.user.findUnique as any).mockImplementation(async (args: any) => {
      if (args?.where?.id === ADMIN_ID) return { id: ADMIN_ID };
      if (args?.where?.id === TARGET_ID || args?.where?.email === TARGET_EMAIL) {
        // Only the selected fields, as Prisma would return them.
        const select = args?.select as Record<string, boolean> | undefined;
        if (!select) return TARGET;
        return Object.fromEntries(Object.entries(TARGET).filter(([key]) => select[key]));
      }
      return null;
    });
    auditCreate.mockResolvedValue({});
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deletes through the member deletion path and audits user.delete without contact details", async () => {
    deleteMock.mockResolvedValue({ status: "deleted" });

    const res = await call();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(deleteMock).toHaveBeenCalledWith(TARGET_ID);
    const entries = audits();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: "user.delete", entityType: "user", entityId: TARGET_ID });
    expect(entries[0].before).toEqual({
      id: TARGET_ID,
      verified: true,
      phoneVerified: true,
      selfieStatus: "approved",
      planStatus: "active_paid",
      membershipStatus: "active",
      membershipSource: "paypal",
      membershipActiveUntil: null,
      createdAt: TARGET.createdAt,
    });
    const stored = JSON.stringify(entries[0]).toLowerCase();
    expect(stored).not.toContain(TARGET_EMAIL);
    expect(stored).not.toContain(TARGET_PHONE);
    expect(stored).not.toContain("synthetic free text");
  });

  it.each([
    [{ status: "open_stake" }, 409, { error: "account_deletion_open_stake" }],
    [{ status: "subscription_cancel_failed" }, 502, { error: "subscription_cancel_failed" }],
    [{ status: "failed", code: "P2003" }, 409, { error: "account_deletion_failed", code: "P2003" }],
  ] as const)("refuses %j with %i %j and audits user.delete_refused", async (result, status, body) => {
    deleteMock.mockResolvedValue(result as any);

    const res = await call();

    expect(res.status).toBe(status);
    expect(res.body).toEqual(body);
    const entries = audits();
    expect(entries.map((entry) => entry.action)).toEqual(["user.delete_refused"]);
    expect(entries[0].entityId).toBe(TARGET_ID);
    expect(entries[0].notes.startsWith(`${body.error} | `)).toBe(true);
    const stored = JSON.stringify(entries[0]).toLowerCase();
    expect(stored).not.toContain(TARGET_EMAIL);
    expect(stored).not.toContain(TARGET_PHONE);
  });

  it("answers 404 when the member is not found", async () => {
    (prisma.user.findUnique as any).mockImplementation(async (args: any) =>
      args?.where?.id === ADMIN_ID ? { id: ADMIN_ID } : null,
    );

    const res = await call();

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "not_found" });
    expect(deleteMock).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it("answers 404 when the member disappears before the deletion runs", async () => {
    deleteMock.mockResolvedValue({ status: "not_found" });

    const res = await call();

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "not_found" });
    expect(auditCreate).not.toHaveBeenCalled();
  });
});
