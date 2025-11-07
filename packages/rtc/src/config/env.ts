import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  RTC_PORT: z.coerce.number().default(4200),
  RTC_SIGNALING_SECRET: z
    .string()
    .min(16, "RTC_SIGNALING_SECRET must be set and at least 16 chars")
    .default("rtc-signaling-secret"),
  HEARTBEAT_INTERVAL_MS: z.coerce.number().default(15000)
});

export const env = EnvSchema.parse(process.env);
