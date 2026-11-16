import { Router } from "express";
import { z } from "zod";

import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errors";
import { geocodeAddress, reverseGeocode } from "../services/geoService";

export const router = Router();

type GeocodeQuery = z.infer<typeof geocodeQuerySchema>;
type ReverseQuery = z.infer<typeof reverseQuerySchema>;

const geocodeQuerySchema = z
  .object({
    query: z.string().trim().min(2),
    limit: z.coerce.number().int().min(1).max(10).optional(),
    country: z.string().trim().length(2).optional(),
  })
  .strict();

const reverseQuerySchema = z
  .object({
    lat: z.coerce.number().finite(),
    lng: z.coerce.number().finite(),
  })
  .strict();

router.get("/geocode", validate(geocodeQuerySchema, "query"), asyncHandler(async (req, res) => {
  try {
    const { query, limit, country } = req.query as unknown as GeocodeQuery;
    const results = await geocodeAddress(query, { limit, countryCode: country });
    res.json({ ok: true, results });
  } catch (error: any) {
    console.error("geo geocode error:", error?.message || error);
    res.status(502).json({ ok: false, error: "geocode_failed" });
  }
}));

router.get("/reverse", validate(reverseQuerySchema, "query"), asyncHandler(async (req, res) => {
  try {
    const { lat, lng } = req.query as unknown as ReverseQuery;
    const result = await reverseGeocode(lat, lng);
    res.json({ ok: true, result });
  } catch (error: any) {
    console.error("geo reverse error:", error?.message || error);
    res.status(502).json({ ok: false, error: "reverse_failed" });
  }
}));
