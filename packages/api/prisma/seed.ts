import { ExperimentStatus, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_FLAGS = [
  { name: "opening_moves_v1", description: "Initial onboarding experiments", enabled: false },
  { name: "incognito_mode_v1", description: "Incognito browsing mode", enabled: false },
  { name: "webrtc_calls_v1", description: "WebRTC audio/video calls", enabled: false },
  { name: "ai_only_idv_v1", description: "AI-only ID verification", enabled: false },
  { name: "masked_pstn_v1", description: "Masked PSTN fallback", enabled: false },
  { name: "ai_guardrails_v1", description: "AI moderation guardrails", enabled: false },
  { name: "whatsapp_concierge_v1", description: "WhatsApp concierge notifications", enabled: false },
  { name: "sms_concierge_v1", description: "SMS concierge via Twilio A2P", enabled: true },
  { name: "rcs_v1", description: "RCS concierge pilot", enabled: false },
  { name: "account_deletion_self_serve_enabled", description: "Self-serve account deletion entry point", enabled: false }
];

type ExperimentSeed = {
  key: string;
  name: string;
  status: ExperimentStatus;
  variations: Array<{ name: string; weight: number }>;
};

const EXPERIMENT_SEEDS: ExperimentSeed[] = [
  {
    key: "opening_moves_copy",
    name: "Opening Moves Copy",
    status: ExperimentStatus.running,
    variations: [
      { name: "control", weight: 0.5 },
      { name: "miles_first", weight: 0.5 }
    ]
  },
  {
    key: "call_nudge",
    name: "Call Timer Nudge",
    status: ExperimentStatus.draft,
    variations: [
      { name: "control", weight: 0.7 },
      { name: "countdown_banner", weight: 0.3 }
    ]
  }
] as const;

const TEMPLATE_SEEDS = [
  {
    key: "verify_tips",
    body: "Verami: Finish verification to get your badge. Open the app to continue. Reply STOP to opt out, HELP for help."
  },
  {
    key: "match_reminder",
    body: "Verami: {name}, your match with {other} expires in {hours}h. Say hi to keep it! STOP to opt out."
  },
  {
    key: "support_followup",
    body: "Verami Support: We're checking in on your report. Reply here if you need anything else. STOP to opt out."
  }
] as const;

async function main() {
  for (const flag of DEFAULT_FLAGS) {
    const shouldEnable =
      process.env.NODE_ENV !== "production" &&
      [
        "opening_moves_v1",
        "incognito_mode_v1",
        "webrtc_calls_v1",
        "masked_pstn_v1",
        "ai_guardrails_v1",
        "sms_concierge_v1"
      ].includes(flag.name)
        ? true
        : flag.enabled;
    await prisma.featureFlag.upsert({
      where: { name: flag.name },
      update: { description: flag.description, enabled: shouldEnable },
      create: { ...flag, enabled: shouldEnable }
    });
  }

  for (const experiment of EXPERIMENT_SEEDS) {
    await prisma.experiment.upsert({
      where: { key: experiment.key },
      update: {
        name: experiment.name,
        status: experiment.status,
        variations: experiment.variations
      },
      create: {
        key: experiment.key,
        name: experiment.name,
        status: experiment.status,
        variations: experiment.variations
      }
    });
  }

  for (const template of TEMPLATE_SEEDS) {
    await prisma.messageTemplate.upsert({
      where: { key: template.key },
      update: { body: template.body, channel: "sms", status: "enabled" },
      create: {
        key: template.key,
        body: template.body,
        channel: "sms",
        status: "enabled"
      }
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
