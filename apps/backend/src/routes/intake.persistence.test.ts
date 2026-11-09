import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { maybeHandleAcceptedUserMock } = vi.hoisted(() => ({
  maybeHandleAcceptedUserMock: vi.fn(),
}));

vi.mock("../services/userActivity", () => ({
  recordUserActivity: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../services/referralProgram", () => ({
  maybeHandleAcceptedUser: maybeHandleAcceptedUserMock,
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import * as faceCheckService from "../services/faceCheck";
import * as idAgeCheckService from "../services/idAgeCheck";
import * as selfieAgeGateService from "../services/selfieAgeGate";

const JWT_SECRET = "test-jwt-secret";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER_EMAIL = "owner@example.com";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();
const tokenFor = (userId: string) => jwt.sign({ sub: userId }, JWT_SECRET);

const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const deletionFindFirstMock = vi.spyOn(prisma.accountDeletionRequest, "findFirst");
const draftFindUniqueMock = vi.spyOn(prisma.intakeDraft, "findUnique");
const transactionMock = vi.spyOn(prisma, "$transaction");
const faceCheckEnabledMock = vi.spyOn(faceCheckService, "faceCheckEnabled");
const selfieAgeGateEnabledMock = vi.spyOn(selfieAgeGateService, "selfieAgeGateEnabled");
const idAgeCheckFallbackEnabledMock = vi.spyOn(idAgeCheckService, "idAgeCheckFallbackEnabled");

const txUserUpdateMock = vi.fn();
const txDraftUpsertMock = vi.fn();
const txQueryRawMock = vi.fn();
const txProfileFindMock = vi.fn();

function buildDraft(email = USER_EMAIL) {
  return {
    account: { email, otpConsent: true },
    basics: {},
    location: {},
    preferences: {},
    dealbreakers: {},
    media: {},
    review: {},
  };
}

function buildSubmission(email = USER_EMAIL) {
  return {
    account: {
      email,
      otpConsent: true,
    },
    basics: {
      displayName: "Owner",
      birthdate: "1990-01-01",
      relationshipIntent: "long_term",
      genderIdentities: ["woman"],
      sexualOrientations: ["straight"],
      relationshipStyles: ["monogamous"],
    },
    location: {
      city: "Dallas",
      state: "TX",
      availability: { timezone: "America/Chicago" },
    },
    preferences: {
      ageMin: 28,
      ageMax: 42,
    },
    dealbreakers: {
      lifestyle: {
        smoking: "no",
        drinking: "sometimes",
        wantsKids: "open",
      },
    },
    media: {
      photos: ["https://example.com/new-photo.jpg"],
    },
    review: {
      matchmakingConsent: true,
      verificationConsent: true,
      notesForMatchmaker: "Please prioritize kindness.",
    },
  };
}

function draftRecord(overrides: Record<string, unknown> = {}) {
  return {
    userId: USER_ID,
    payload: buildDraft(),
    currentStep: "preferences",
    status: "DRAFT",
    submittedAt: null,
    createdAt: new Date("2026-08-07T12:00:00.000Z"),
    updatedAt: new Date("2026-08-07T12:05:00.000Z"),
    ...overrides,
  };
}

describe("authenticated durable intake", () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset();
    deletionFindFirstMock.mockReset().mockResolvedValue(null);
    draftFindUniqueMock.mockReset();
    transactionMock.mockReset();
    txUserUpdateMock.mockReset();
    txDraftUpsertMock.mockReset();
    txQueryRawMock.mockReset();
    txProfileFindMock.mockReset().mockResolvedValue({ photos: [] });
    faceCheckEnabledMock.mockReset();
    selfieAgeGateEnabledMock.mockReset();
    idAgeCheckFallbackEnabledMock.mockReset();
    maybeHandleAcceptedUserMock.mockReset();
    maybeHandleAcceptedUserMock.mockResolvedValue(undefined);

    userFindUniqueMock.mockResolvedValue({
      id: USER_ID,
      email: USER_EMAIL,
      intakeComplete: false,
      valuesMap: { map: { existing_key: "kept" } },
      phoneVerified: true,
      phoneVerifiedAt: new Date("2026-08-07T12:00:00.000Z"),
      phoneVerification: null,
      selfieStatus: "approved",
      profile: { photos: [] },
    } as never);
    draftFindUniqueMock.mockResolvedValue(null);
    txUserUpdateMock.mockResolvedValue({ id: USER_ID });
    txDraftUpsertMock.mockImplementation(async (args: { create?: { currentStep?: string; status?: string } }) =>
      draftRecord({
        currentStep: args.create?.currentStep ?? "review",
        status: args.create?.status ?? "SUBMITTED",
      }));
    txQueryRawMock.mockResolvedValue([{ intakeComplete: false }]);
    transactionMock.mockImplementation(async (callback: unknown) => {
      if (typeof callback !== "function") {
        throw new Error("Unexpected batch transaction in intake test");
      }
      return callback({
        $queryRaw: txQueryRawMock,
        user: { update: txUserUpdateMock, findUnique: userFindUniqueMock },
        profile: { findUnique: txProfileFindMock },
        intakeDraft: { upsert: txDraftUpsertMock },
      });
    });
    faceCheckEnabledMock.mockReturnValue(false);
    selfieAgeGateEnabledMock.mockReturnValue(false);
    idAgeCheckFallbackEnabledMock.mockReturnValue(false);
  });

  it.each([
    ["GET", "/v1/intake/draft"],
    ["GET", "/v1/intake/status"],
    ["PATCH", "/v1/onboarding/intake"],
  ])("returns 401 for unauthenticated %s %s", async (method, path) => {
    const caller = request(app);
    const response = method === "PATCH"
      ? await caller.patch(path).send({ payload: buildDraft() })
      : await caller.get(path);

    expect(response.status).toBe(401);
    expect(response.body?.error?.code).toBe("UNAUTHORIZED");
  });

  it("rejects a caller-supplied email that does not match the authenticated user", async () => {
    const response = await request(app)
      .post("/v1/intake/save-draft")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send({ draft: buildDraft("someone-else@example.com"), currentStep: "basics" })
      .expect(403);

    expect(response.body?.error?.details?.reason).toBe("intake_email_mismatch");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("rejects a mismatched email before starting a submission transaction", async () => {
    const response = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send(buildSubmission("someone-else@example.com"))
      .expect(403);

    expect(response.body?.error?.details?.reason).toBe("intake_email_mismatch");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("persists and resumes a draft by userId without accepting an email key", async () => {
    const record = draftRecord();
    txDraftUpsertMock.mockResolvedValueOnce(record);

    const saveResponse = await request(app)
      .post("/v1/intake/save-draft")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send({ draft: buildDraft(), currentStep: "preferences" })
      .expect(200);

    expect(saveResponse.body.currentStep).toBe("preferences");
    expect(saveResponse.headers["cache-control"]).toBe("no-store");
    expect(txDraftUpsertMock).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: USER_ID },
      create: expect.objectContaining({ userId: USER_ID, currentStep: "preferences", status: "DRAFT" }),
      update: expect.objectContaining({ currentStep: "preferences", status: "DRAFT", submittedAt: null }),
    }));

    draftFindUniqueMock.mockResolvedValue(record as never);
    const resumeResponse = await request(app)
      .get("/v1/intake/draft")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .expect(200);

    expect(resumeResponse.body.draft.account.email).toBe(USER_EMAIL);
    expect(resumeResponse.body.currentStep).toBe("preferences");
    expect(resumeResponse.headers["cache-control"]).toBe("no-store");
  });

  it("does not let a stale save overwrite an already submitted intake", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: USER_ID,
      email: USER_EMAIL,
      intakeComplete: true,
      valuesMap: { map: { existing_key: "kept" } },
      phoneVerified: true,
      phoneVerifiedAt: new Date("2026-08-07T12:00:00.000Z"),
      phoneVerification: null,
      selfieStatus: "approved",
      profile: { photos: [] },
    } as never);

    const response = await request(app)
      .post("/v1/intake/save-draft")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send({ draft: buildDraft(), currentStep: "preferences" })
      .expect(409);

    expect(response.body?.error?.code).toBe("INTAKE_ALREADY_SUBMITTED");
    expect(response.body?.error?.details?.reason).toBe("intake_already_submitted");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("rejects a stale save when a concurrent submission commits after its precheck", async () => {
    let intakeComplete = false;
    let markSaveTransactionEntered!: () => void;
    let releaseSaveTransaction!: () => void;
    const saveTransactionEntered = new Promise<void>((resolve) => {
      markSaveTransactionEntered = resolve;
    });
    const saveTransactionRelease = new Promise<void>((resolve) => {
      releaseSaveTransaction = resolve;
    });
    const staleDraftUpsert = vi.fn();
    const submittedDraftUpsert = vi.fn().mockResolvedValue(draftRecord({ status: "SUBMITTED" }));

    userFindUniqueMock.mockImplementation((async () => ({
      id: USER_ID,
      email: USER_EMAIL,
      intakeComplete,
      valuesMap: { map: { existing_key: "kept" } },
      phoneVerified: true,
      phoneVerifiedAt: new Date("2026-08-07T12:00:00.000Z"),
      phoneVerification: null,
      selfieStatus: "approved",
    })) as never);
    transactionMock
      .mockImplementationOnce(async (callback: unknown) => {
        markSaveTransactionEntered();
        await saveTransactionRelease;
        if (typeof callback !== "function") throw new Error("Expected interactive save transaction");
        return callback({
          $queryRaw: vi.fn().mockImplementation(async () => [{ intakeComplete }]),
          intakeDraft: { upsert: staleDraftUpsert },
        });
      })
      .mockImplementationOnce(async (callback: unknown) => {
        if (typeof callback !== "function") throw new Error("Expected interactive submit transaction");
        return callback({
          $queryRaw: txQueryRawMock,
          profile: { findUnique: txProfileFindMock },
          user: {
            findUnique: userFindUniqueMock,
            update: vi.fn().mockImplementation(async () => {
              intakeComplete = true;
              return { id: USER_ID };
            }),
          },
          intakeDraft: { upsert: submittedDraftUpsert },
        });
      });

    const staleSaveResponse = request(app)
      .post("/v1/intake/save-draft")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send({ draft: buildDraft(), currentStep: "preferences" })
      .then((response) => response);

    await saveTransactionEntered;
    await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send(buildSubmission())
      .expect(200);
    releaseSaveTransaction();

    const response = await staleSaveResponse;
    expect(response.status).toBe(409);
    expect(response.body?.error?.code).toBe("INTAKE_ALREADY_SUBMITTED");
    expect(staleDraftUpsert).not.toHaveBeenCalled();
    expect(submittedDraftUpsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ status: "SUBMITTED" }),
    }));
  });

  it("reports durable progress from the saved current step", async () => {
    draftFindUniqueMock.mockResolvedValue(draftRecord() as never);

    const response = await request(app)
      .get("/v1/intake/status")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .expect(200);

    expect(response.body).toMatchObject({
      progressPercent: 44,
      nextStepPath: "/intake/preferences",
      isComplete: false,
      currentStep: "preferences",
      status: "DRAFT",
    });
  });

  it("preserves the draft marker when the profile submission fails", async () => {
    txUserUpdateMock.mockRejectedValue(new Error("profile write failed"));

    await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send(buildSubmission())
      .expect(500);

    expect(txUserUpdateMock).toHaveBeenCalledOnce();
    expect(txDraftUpsertMock).not.toHaveBeenCalled();
  });

  it("updates resubmitted photos and notes before marking the durable draft submitted", async () => {
    const response = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send(buildSubmission())
      .expect(200);

    expect(response.body).toMatchObject({
      ok: true,
      submission: { account: { email: USER_EMAIL } },
    });
    const userUpdate = txUserUpdateMock.mock.calls[0]?.[0];
    expect(userUpdate.data.profile.upsert.update.photos).toEqual(["https://example.com/new-photo.jpg"]);
    expect(userUpdate.data.valuesMap.upsert.update.map).toMatchObject({
      existing_key: "kept",
      state: "TX",
      matchmaker_notes: "Please prioritize kindness.",
    });
    expect(txDraftUpsertMock).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: USER_ID },
      update: expect.objectContaining({ status: "SUBMITTED", currentStep: "review" }),
    }));
    expect(txUserUpdateMock.mock.invocationCallOrder[0]).toBeLessThan(txDraftUpsertMock.mock.invocationCallOrder[0]);
  });

  it("preserves device-uploaded profile photos when intake is submitted", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: USER_ID,
      email: USER_EMAIL,
      intakeComplete: false,
      valuesMap: { map: { existing_key: "kept" } },
      phoneVerified: true,
      phoneVerifiedAt: new Date("2026-08-07T12:00:00.000Z"),
      phoneVerification: null,
      selfieStatus: "approved",
      profile: { photos: [] },

    } as never);

    txProfileFindMock.mockResolvedValue({ photos: [`profile-photos/${USER_ID}/mobile-upload.jpg`] });
    await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send(buildSubmission())
      .expect(200);

    const userUpdate = txUserUpdateMock.mock.calls[0]?.[0];
    expect(userUpdate.data.profile.upsert.update.photos).toEqual([
      `profile-photos/${USER_ID}/mobile-upload.jpg`,
      "https://example.com/new-photo.jpg",
    ]);
  });

  it("returns the committed intake when post-submit credit reconciliation must retry", async () => {
    maybeHandleAcceptedUserMock.mockRejectedValueOnce(new Error("temporary referral outage"));

    const response = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${tokenFor(USER_ID)}`)
      .send(buildSubmission())
      .expect(200);

    expect(response.body).toMatchObject({ ok: true });
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(maybeHandleAcceptedUserMock).toHaveBeenCalledWith(USER_ID);
  });
});
