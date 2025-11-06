import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import {
  getIncognitoStatus,
  listFeedProfiles,
  listMutualProfiles,
  searchProfiles,
  sendLike,
  setIncognito
} from "../services/profileService";

const router = Router();

const limitSchema = z.coerce.number().int().min(1).max(100).optional();

const searchQuerySchema = z.object({
  q: z.string().min(1),
  limit: limitSchema
});

const feedQuerySchema = z.object({
  limit: limitSchema
});

const toggleSchema = z.object({
  enabled: z.boolean()
});

const likeSchema = z.object({
  toUserId: z.string(),
  curated: z.boolean().optional()
});

router.use(authMiddleware);

router.get("/profiles/me", async (req, res) => {
  const status = await getIncognitoStatus(req.user!.sub);
  res.json({ data: status });
});

router.patch("/profiles/me/incognito", requireFlag("incognito_mode_v1"), async (req, res) => {
  const payload = toggleSchema.parse(req.body);
  const status = await setIncognito(req.user!.sub, payload.enabled);
  res.json({ data: status });
});

router.get("/profiles/feed", async (req, res) => {
  const params = feedQuerySchema.safeParse(req.query);
  if (!params.success) {
    return res.status(400).json({ error: params.error.flatten().fieldErrors });
  }
  const profiles = await listFeedProfiles(req.user!.sub, {
    limit: params.data.limit
  });
  res.json({ data: profiles });
});

router.get("/profiles/search", async (req, res) => {
  const params = searchQuerySchema.safeParse(req.query);
  if (!params.success) {
    return res.status(400).json({ error: params.error.flatten().fieldErrors });
  }
  const profiles = await searchProfiles(req.user!.sub, params.data.q, {
    limit: params.data.limit
  });
  res.json({ data: profiles });
});

router.get("/profiles/mutuals", async (req, res) => {
  const profiles = await listMutualProfiles(req.user!.sub);
  res.json({ data: profiles });
});

router.post("/profiles/likes", async (req, res) => {
  const payload = likeSchema.parse(req.body);
  const result = await sendLike(req.user!.sub, payload.toUserId, { curated: payload.curated });
  res.status(201).json({ data: result });
});

export default router;
