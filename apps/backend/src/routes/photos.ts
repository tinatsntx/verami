import { Router } from "express";
import { openai } from "../ai/openai";
import { prisma } from "../db/prisma";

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

    const system = {
      role: "system" as const,
      content:
        "You are a photo tagger for a dating app. " +
        "Return STRICT JSON with keys: {\"hair_color\":\"\",\"hair_length\":\"\",\"glasses\":\"\",\"beard\":\"\",\"smile\":\"\",\"dominant_colors\":[\"#rrggbb\"]}. " +
        "Allowed values: hair_color ∈ {black,brown,blonde,red,gray,other,null}; hair_length ∈ {short,medium,long,shaved/none,null}; " +
        "glasses ∈ {yes,no,null}; beard ∈ {yes,no,n/a,null}; smile ∈ {yes,no,null}. " +
        "dominant_colors = up to 5 hex colors. " +
        "NEVER infer or output sensitive traits (race/ethnicity/skin tone, religion, disability, medical/biometric attributes). " +
        "If unknown, use null or [].",
    };
    const user = {
      role: "user" as const,
      content: [
        { type: "text", text: "Analyze this single-face photo with ONLY the allowed JSON keys." },
        { type: "image_url", image_url: { url: imageUrl } },
      ] as any,
    };

    const resp = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: 0,
      messages: [system as any, user as any],
    });

    let out: any = {};
    try {
      out = JSON.parse(resp.choices[0]?.message?.content || "{}");
    } catch (_error) { /* ignore parse errors */ }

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
