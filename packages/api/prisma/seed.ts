import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_FLAGS = [
  { name: "opening_moves_v1", description: "Initial onboarding experiments", enabled: false },
  { name: "incognito_mode_v1", description: "Incognito browsing mode", enabled: false },
  { name: "webrtc_calls_v1", description: "WebRTC audio/video calls", enabled: false },
  { name: "ai_only_idv_v1", description: "AI-only ID verification", enabled: false },
  { name: "masked_pstn_v1", description: "Masked PSTN fallback", enabled: false },
  { name: "ai_guardrails_v1", description: "AI moderation guardrails", enabled: false },
  { name: "whatsapp_concierge_v1", description: "WhatsApp concierge notifications", enabled: false }
];

async function main() {
  for (const flag of DEFAULT_FLAGS) {
    const shouldEnable =
      process.env.NODE_ENV !== "production" &&
      ["opening_moves_v1", "incognito_mode_v1", "webrtc_calls_v1", "masked_pstn_v1", "ai_guardrails_v1"].includes(flag.name)
        ? true
        : flag.enabled;
    await prisma.featureFlag.upsert({
      where: { name: flag.name },
      update: { description: flag.description, enabled: shouldEnable },
      create: { ...flag, enabled: shouldEnable }
    });
  }
}

main()
  .catch((error) => {
    console.error("Seed failed", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
