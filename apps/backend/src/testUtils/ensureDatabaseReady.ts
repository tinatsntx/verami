import { prisma } from "../db/prisma";

const DEFAULT_RETRIES = 20;
const DEFAULT_DELAY_MS = 500;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function ensureDatabaseReady() {
  const retries = Number(process.env.TEST_DB_CONNECT_RETRIES ?? DEFAULT_RETRIES);
  const delayMs = Number(process.env.TEST_DB_CONNECT_DELAY_MS ?? DEFAULT_DELAY_MS);

  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await prisma.$connect();
      return;
    } catch (error) {
      lastError = error;
      await sleep(delayMs);
    }
  }

  throw lastError;
}
