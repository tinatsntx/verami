export type PhoneRateLimitDimension = "ip" | "device" | "email" | "phone";

type Bucket = {
  count: number;
  resetAt: number;
};

type LimitConfig = Record<PhoneRateLimitDimension, number>;

type ConsumeInput = {
  ip: string;
  device: string;
  email: string;
  phone: string;
};

type SnapshotEntry = {
  count: number;
  limit: number;
};

type ConsumeResult = {
  violation:
    | {
        reason: "phone_rate_limited";
        dimension: PhoneRateLimitDimension;
        retryAfterSeconds: number;
        count: number;
        limit: number;
      }
    | null;
  snapshot: Record<PhoneRateLimitDimension, SnapshotEntry>;
  shouldAlert: boolean;
};

const startBuckets = createBucketSet();
const checkBuckets = createBucketSet();

const START_WINDOW_MS = readPositiveInt("PHONE_START_RATE_WINDOW_MS", 10 * 60 * 1000);
const CHECK_WINDOW_MS = readPositiveInt("PHONE_CHECK_RATE_WINDOW_MS", 10 * 60 * 1000);
const ALERT_RATIO = readAlertRatio(process.env.PHONE_SIGNUP_ALERT_RATIO, 0.75);

const START_LIMITS: LimitConfig = {
  ip: readPositiveInt("PHONE_START_RATE_LIMIT_IP", 30),
  device: readPositiveInt("PHONE_START_RATE_LIMIT_DEVICE", 20),
  email: readPositiveInt("PHONE_START_RATE_LIMIT_EMAIL", 6),
  phone: readPositiveInt("PHONE_START_RATE_LIMIT_PHONE", 5),
};

const CHECK_LIMITS: LimitConfig = {
  ip: readPositiveInt("PHONE_CHECK_RATE_LIMIT_IP", 60),
  device: readPositiveInt("PHONE_CHECK_RATE_LIMIT_DEVICE", 40),
  email: readPositiveInt("PHONE_CHECK_RATE_LIMIT_EMAIL", 20),
  phone: readPositiveInt("PHONE_CHECK_RATE_LIMIT_PHONE", 12),
};

function createBucketSet(): Record<PhoneRateLimitDimension, Map<string, Bucket>> {
  return {
    ip: new Map<string, Bucket>(),
    device: new Map<string, Bucket>(),
    email: new Map<string, Bucket>(),
    phone: new Map<string, Bucket>(),
  };
}

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
}

function readAlertRatio(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed >= 1) {
    return fallback;
  }
  return parsed;
}

function normalizeKey(value: string | null | undefined): string {
  const trimmed = typeof value === "string" ? value.trim().toLowerCase() : "";
  return trimmed.length > 0 ? trimmed : "unknown";
}

function consume(
  map: Map<string, Bucket>,
  key: string,
  limit: number,
  windowMs: number,
  now: number,
): { blocked: boolean; count: number; retryAfterSeconds: number } {
  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return { blocked: false, count: 1, retryAfterSeconds: 0 };
  }
  if (existing.count >= limit) {
    return {
      blocked: true,
      count: existing.count,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return { blocked: false, count: existing.count, retryAfterSeconds: 0 };
}

function buildSnapshot(): Record<PhoneRateLimitDimension, SnapshotEntry> {
  return {
    ip: { count: 0, limit: 0 },
    device: { count: 0, limit: 0 },
    email: { count: 0, limit: 0 },
    phone: { count: 0, limit: 0 },
  };
}

function consumeAll(
  buckets: Record<PhoneRateLimitDimension, Map<string, Bucket>>,
  limits: LimitConfig,
  windowMs: number,
  rawInput: ConsumeInput,
): ConsumeResult {
  const now = Date.now();
  const snapshot = buildSnapshot();
  const input: ConsumeInput = {
    ip: normalizeKey(rawInput.ip),
    device: normalizeKey(rawInput.device),
    email: normalizeKey(rawInput.email),
    phone: normalizeKey(rawInput.phone),
  };

  const order: PhoneRateLimitDimension[] = ["ip", "device", "email", "phone"];
  let violation: ConsumeResult["violation"] = null;

  for (const dimension of order) {
    const limit = limits[dimension];
    const result = consume(buckets[dimension], input[dimension], limit, windowMs, now);
    snapshot[dimension] = { count: result.count, limit };
    if (!violation && result.blocked) {
      violation = {
        reason: "phone_rate_limited",
        dimension,
        retryAfterSeconds: result.retryAfterSeconds,
        count: result.count,
        limit,
      };
    }
  }

  const shouldAlert = order.some((dimension) => {
    const entry = snapshot[dimension];
    const threshold = Math.max(2, Math.floor(entry.limit * ALERT_RATIO));
    return entry.count >= threshold;
  });

  return { violation, snapshot, shouldAlert };
}

export function consumePhoneStartRateLimit(input: ConsumeInput): ConsumeResult {
  return consumeAll(startBuckets, START_LIMITS, START_WINDOW_MS, input);
}

export function consumePhoneCheckRateLimit(input: ConsumeInput): ConsumeResult {
  return consumeAll(checkBuckets, CHECK_LIMITS, CHECK_WINDOW_MS, input);
}

export function resetPhoneVerificationGuards(): void {
  startBuckets.ip.clear();
  startBuckets.device.clear();
  startBuckets.email.clear();
  startBuckets.phone.clear();
  checkBuckets.ip.clear();
  checkBuckets.device.clear();
  checkBuckets.email.clear();
  checkBuckets.phone.clear();
}
