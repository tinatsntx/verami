import { randomBytes } from "node:crypto";

const generatedSecrets = new Map<string, string>();
const warnedSecrets = new Set<string>();

function currentNodeEnv(): string {
  return process.env.NODE_ENV?.trim() || "development";
}

function readExplicitSecret(name: string): string | null {
  const value = process.env[name];
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function issueGeneratedSecret(name: string): string {
  const existing = generatedSecrets.get(name);
  if (existing) {
    return existing;
  }

  const generated = randomBytes(32).toString("hex");
  generatedSecrets.set(name, generated);
  return generated;
}

export function readStableRuntimeSecret(name: string, fallbackEnvNames: string[] = []): string {
  for (const candidate of [name, ...fallbackEnvNames]) {
    const explicit = readExplicitSecret(candidate);
    if (explicit) {
      return explicit;
    }
  }

  const nodeEnv = currentNodeEnv();
  if (nodeEnv === "production") {
    throw new Error(`${name} must be configured in production`);
  }

  if (!warnedSecrets.has(name)) {
    warnedSecrets.add(name);
    console.warn(`[security] ${name} is not configured; using an ephemeral ${nodeEnv} secret`);
  }

  return issueGeneratedSecret(name);
}
