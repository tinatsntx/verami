const truthyValues = new Set(["1", "true", "yes", "on"]);
const falsyValues = new Set(["0", "false", "no", "off"]);

export function getBool(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (typeof raw !== "string") {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (truthyValues.has(normalized)) {
    return true;
  }
  if (falsyValues.has(normalized)) {
    return false;
  }
  return defaultValue;
}

export function getInt(name: string, defaultValue: number): number {
  const raw = process.env[name];
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return defaultValue;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

export function getStr(name: string, defaultValue: string): string {
  const raw = process.env[name];
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return defaultValue;
  }
  return raw.trim();
}

export function isAIMatchmakerEnabled(): boolean {
  return getBool("AI_MATCHMAKER", false);
}

export function getRerankTopK(): number {
  const value = getInt("RERANK_TOP_K", 30);
  return value > 0 ? value : 30;
}

export function getRerankModel(): string {
  return getStr("RERANK_MODEL", "gpt-5.2");
}

export function getEmbeddingsModel(): string {
  return getStr("EMBEDDINGS_MODEL", "text-embedding-3-small");
}

export function getMaxExplanationTokens(): number {
  const value = getInt("MAX_EXPLANATION_TOKENS", 240);
  return value > 0 ? value : 240;
}

export function experimentsEnabled(): boolean {
  return getBool("EXPERIMENTS_ENABLED", false);
}

export function getMatchRankingExperimentKey(): string {
  return getStr("MATCH_RANKING_EXPERIMENT_KEY", "match_ranker_v1");
}

export function rcfaEnabled(): boolean {
  return getBool("FEATURE_RCFA_ENABLED", true);
}

export function rcfaMatchRankingEnabled(): boolean {
  return getBool("FEATURE_RCFA_MATCH_RANKING_ENABLED", false);
}

export function rcfaExplanationsEnabled(): boolean {
  return getBool("FEATURE_RCFA_EXPLANATIONS_ENABLED", true);
}

export function chemistryV2Enabled(): boolean {
  return getBool("FEATURE_CHEMISTRY_V2_ENABLED", true);
}

export function chemistryV2MatchRankingEnabled(): boolean {
  return getBool("FEATURE_CHEMISTRY_V2_MATCH_RERANKING_ENABLED", false);
}
