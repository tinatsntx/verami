import fs from "fs/promises";
import path from "path";

import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { parseChemistryV2SessionMetadata } from "../services/chemistryV2";
import { uploadProfilePhoto } from "../services/profilePhotoStorage";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("identity chemistry session routes", () => {
  const app = createApp();
  const userId = "31000000-0000-0000-0000-000000000001";
  const token = jwt.sign({ sub: userId }, JWT_SECRET);
  let storedPhotos: string[] = [];

  beforeAll(async () => {
    await ensureDatabaseReady();
    process.env.CHEMISTRY_MODE = "on";
    storedPhotos = await Promise.all(
      ["one", "two", "three"].map((label) =>
        uploadProfilePhoto(userId, {
          buffer: Buffer.from(`test-profile-photo-${label}`),
          mimetype: "image/jpeg",
        } as Express.Multer.File),
      ),
    );

    await prisma.user.upsert({
      where: { id: userId },
      update: {},
      create: {
        id: userId,
        email: "identity-chemistry@example.com",
        planStatus: "active_paid",
      },
    });

    await prisma.profile.upsert({
      where: { userId },
      update: {
        photos: storedPhotos as any,
      },
      create: {
        userId,
        displayName: "Taylor",
        birthdate: new Date("1992-05-18"),
        photos: storedPhotos as any,
      },
    });
  });

  afterAll(async () => {
    await prisma.chemistryScanSession.deleteMany({ where: { userId } });
    await prisma.profile.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await fs.rm(path.resolve(process.cwd(), "uploads", "profile-photos", userId), {
      recursive: true,
      force: true,
    });
  });

  async function createSession() {
    const chemistryState = await request(app)
      .get("/v1/me/chemistry")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const selectedPhotoIds =
      (chemistryState.body?.chemistry?.availablePhotos as Array<{ id: string }> | undefined)?.slice(0, 2).map((photo) => photo.id) ?? [];

    const response = await request(app)
      .post("/v1/me/chemistry/mobile-session")
      .set("Authorization", `Bearer ${token}`)
      .send({
        selectedPhotoIds,
        modules: {
          visualAttraction: true,
          styleTrendFit: true,
          premiumPolishCues: false,
          bodyPresentation: false,
        },
      })
      .expect(201);

    return {
      token: response.body?.token as string,
      selectedPhotoIds,
    };
  }

  it("returns a v2 session payload with selectable profile photos", async () => {
    const session = await createSession();

    const response = await request(app).get(`/api/identity/chemistry/session/${encodeURIComponent(session.token)}`).expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.version).toBe("v2");
    expect(response.body?.selectedPhotoIds).toEqual(session.selectedPhotoIds);
    expect(response.body?.selectedPhotoCount).toBe(session.selectedPhotoIds.length);
    expect(response.body?.modules?.visualAttraction).toBe(true);
    expect(response.body?.availablePhotos?.length).toBe(3);
    expect(response.body?.availablePhotos?.[0]?.url).toContain("/uploads/profile-photos/");
  });

  it("updates selected photos and modules through the public session link", async () => {
    const session = await createSession();

    const statusResponse = await request(app)
      .get(`/api/identity/chemistry/session/${encodeURIComponent(session.token)}`)
      .expect(200);

    const availablePhotoIds =
      (statusResponse.body?.availablePhotos as Array<{ id: string }> | undefined)?.map((photo) => photo.id) ?? [];

    const updatedSelection = availablePhotoIds.slice(1, 3);
    const updateResponse = await request(app)
      .patch(`/api/identity/chemistry/session/${encodeURIComponent(session.token)}`)
      .send({
        selectedPhotoIds: updatedSelection,
        modules: {
          visualAttraction: true,
          styleTrendFit: false,
          premiumPolishCues: true,
          bodyPresentation: false,
        },
      })
      .expect(200);

    expect(updateResponse.body?.selectedPhotoIds).toEqual(updatedSelection);
    expect(updateResponse.body?.selectedPhotoCount).toBe(updatedSelection.length);
    expect(updateResponse.body?.modules?.styleTrendFit).toBe(false);
    expect(updateResponse.body?.modules?.premiumPolishCues).toBe(true);

    const persistedSession = await prisma.chemistryScanSession.findUnique({
      where: { token: session.token },
      select: { metadata: true },
    });
    const metadata = parseChemistryV2SessionMetadata(persistedSession?.metadata ?? null);
    expect(metadata?.consent.selectedPhotoIds).toEqual(updatedSelection);
    expect(metadata?.consent.modules.styleTrendFit).toBe(false);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { chemistryConsentJson: true },
    });
    expect((user?.chemistryConsentJson as { selectedPhotoIds?: string[] } | null)?.selectedPhotoIds).toEqual(updatedSelection);
  });
});
