import { prisma } from "../lib/prisma";

export type FlagName =
  | "opening_moves_v1"
  | "incognito_mode_v1"
  | "webrtc_calls_v1"
  | "ai_only_idv_v1"
  | "masked_pstn_v1"
  | "ai_guardrails_v1"
  | "whatsapp_concierge_v1"
  | "sms_concierge_v1"
  | "rcs_v1"
  | "account_deletion_self_serve_enabled";

export type FlagRecord = Record<FlagName, boolean>;

const DEFAULT_FLAGS: FlagRecord = {
  opening_moves_v1: false,
  incognito_mode_v1: false,
  webrtc_calls_v1: false,
  ai_only_idv_v1: false,
  masked_pstn_v1: false,
  ai_guardrails_v1: false,
  whatsapp_concierge_v1: false,
  sms_concierge_v1: false,
  rcs_v1: false,
  account_deletion_self_serve_enabled: false
};

const featureFlagClient = prisma.featureFlag;

export class FeatureFlagSDK {
  private cache: Map<string, boolean> = new Map(Object.entries(DEFAULT_FLAGS));
  private lastLoaded = 0;
  private readonly ttlMs: number;

  constructor(ttlMs = 30_000) {
    this.ttlMs = ttlMs;
  }

  async getAll(): Promise<FlagRecord> {
    if (Date.now() - this.lastLoaded > this.ttlMs) {
      await this.reload();
    }
    return Object.fromEntries(this.cache.entries()) as FlagRecord;
  }

  async isEnabled(flag: FlagName): Promise<boolean> {
    const killSwitch = process.env[`KILL_SWITCH_${flag.toUpperCase()}`];
    if (killSwitch && ["1", "true", "on"].includes(killSwitch.toLowerCase())) {
      return false;
    }
    const flags = await this.getAll();
    return Boolean(flags[flag]);
  }

  private async reload() {
    const records = await featureFlagClient.findMany({ select: { name: true, enabled: true } });
    if (records.length) {
      for (const record of records) {
        if (record.name in DEFAULT_FLAGS) {
          this.cache.set(record.name, Boolean(record.enabled));
        }
      }
    }
    this.lastLoaded = Date.now();
  }
}

export const featureFlags = new FeatureFlagSDK();
