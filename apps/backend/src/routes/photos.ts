import { Router } from "express";
import { prisma } from "../db/prisma";
import { createResponse, parseResponseJson } from "../ai/responsesClient";

export const router = Router();

function normalizeEmail(e?: string) {
  return (e || "").trim().toLowerCase();
}

async function upsertPhotoTags(email: string, tags: any) {
  const row = await prisma.conciergeSnapshot.findUnique({ where: { email } }).catch(() => null);
  const data: any = row?.data || {};
  const next = { ...data, photoTags: { ...(data.photoTags || {}), ...tags } };
  if (row) {
    await prisma.conciergeSnapshot.update({ where: { email }, data: { data: next } });
  } else {
    await prisma.conciergeSnapshot.create({ data: { email, data: next } });
  }
}

router.post("/analyze-url", async (req, res) => {
  try {
    const { imageUrl, email } = req.body || {};
    if (!imageUrl || typeof imageUrl !== "string") {
      return res.status(400).json({ ok: false, error: "missing imageUrl" });
    }

    const resp = await createResponse({
      tag: "photo_analyze",
      model: process.env.OPENAI_MODEL || "gpt-5.2",
      temperature: 0,
      jsonSchema: {
        name: "photo_tags",
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["hair_color", "hair_length", "glasses", "beard", "smile", "dominant_colors"],
          properties: {
            hair_color: { type: ["string", "null"] },
            hair_length: { type: ["string", "null"] },
            glasses: { type: ["string", "null"] },
            beard: { type: ["string", "null"] },
            smile: { type: ["string", "null"] },
            dominant_colors: {
              type: "array",
              items: { type: "string" },
              maxItems: 5,
            },
          },
        },
      },
      input: [
        {
          role: "system",
          content:
            "You are a photo tagger for a dating app. " +
            "Allowed values: hair_color in {black,brown,blonde,red,gray,other,null}; hair_length in {short,medium,long,shaved/none,null}; " +
            "glasses in {yes,no,null}; beard in {yes,no,n/a,null}; smile in {yes,no,null}; dominant_colors up to 5 hex colors. " +
            "NEVER infer or output sensitive traits (race/ethnicity/skin tone, religion, disability, medical/biometric attributes). " +
            "If unknown, use null or [].",
        },
        {
          role: "user",
          content: [
            { type: "input_text", text: "Analyze this single-face photo with ONLY the allowed JSON keys." },
            { type: "input_image", image_url: imageUrl },
          ],
        },
      ] as any,
    });

    const out = parseResponseJson<Record<string, unknown>>(resp) ?? {};

    const clean = {
      hair_color: out.hair_color ?? null,
      hair_length: out.hair_length ?? null,
      glasses: out.glasses ?? null,
      beard: out.beard ?? null,
      smile: out.smile ?? null,
      dominant_colors: Array.isArray(out.dominant_colors) ? out.dominant_colors.slice(0, 5) : [],
    };

    const normEmail = normalizeEmail(email);
    if (normEmail) {
      await upsertPhotoTags(normEmail, clean);
    }

    res.json({ ok: true, tags: clean });
  } catch (err: any) {
    console.error("photo analyze-url error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});
