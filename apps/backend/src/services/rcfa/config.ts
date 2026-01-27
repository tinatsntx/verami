import fs from "fs";
import path from "path";

import type { RcfaParticipantView, RcfaScoringKey } from "./types";

const CONFIG_SUBPATH = path.join("config", "rcfa", "rcfa_v1");

type RcfaConfig = {
  participantView: RcfaParticipantView;
  scoringKey: RcfaScoringKey;
};

let cachedConfig: RcfaConfig | null = null;

function findConfigRoot(): string | null {
  const roots = [
    process.cwd(),
    path.resolve(process.cwd(), ".."),
    path.resolve(process.cwd(), "../.."),
    path.resolve(process.cwd(), "../../.."),
  ];
  for (const root of roots) {
    const candidate = path.join(root, CONFIG_SUBPATH);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function readJson<T>(filePath: string, label: string): T {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch (error) {
    throw new Error(`[rcfa] Failed to read ${label}. Expected file at ${filePath}.`);
  }
}

export function loadRcfaConfig(): RcfaConfig {
  if (cachedConfig) {
    return cachedConfig;
  }
  const root = findConfigRoot();
  if (!root) {
    throw new Error(
      `[rcfa] RCFA config not found. Place participant_view.json and scoring_key.json in ${CONFIG_SUBPATH}.`,
    );
  }
  const participantPath = path.join(root, "participant_view.json");
  const scoringPath = path.join(root, "scoring_key.json");
  const participantView = readJson<RcfaParticipantView>(participantPath, "participant_view.json");
  const scoringKey = readJson<RcfaScoringKey>(scoringPath, "scoring_key.json");
  cachedConfig = { participantView, scoringKey };
  return cachedConfig;
}

export function loadParticipantView(): RcfaParticipantView {
  return loadRcfaConfig().participantView;
}

export function loadScoringKey(): RcfaScoringKey {
  return loadRcfaConfig().scoringKey;
}

export function clearRcfaConfigCache() {
  cachedConfig = null;
}
