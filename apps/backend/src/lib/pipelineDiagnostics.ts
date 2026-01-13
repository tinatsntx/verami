type PipelineEvent = {
  ts: string;
  svc: string;
  stage: string;
  corr_id: string;
  user_id: string | null;
  op_id: string | null;
  lat_ms: number | null;
  q_depth: number | null;
  payload_sz: number | null;
  err: string | null;
};

export type PipelineContext = {
  corrId: string;
  userId?: string | null;
  opId?: string | null;
};

type EmitArgs = {
  svc: string;
  stage: string;
  latMs?: number | null;
  qDepth?: number | null;
  payload?: unknown;
  payloadSize?: number | null;
  err?: unknown;
};

const SAMPLE_RATE = parseSampleRate(process.env.MATCH_DIAGNOSTICS_SAMPLE_RATE);

const hasPromise = (value: unknown): value is Promise<unknown> =>
  Boolean(value && typeof (value as Promise<unknown>).then === "function");

const normalizeError = (error: unknown): string => {
  if (!error) return "unknown_error";
  if (typeof error === "string") return error;
  if (typeof error === "object" && "message" in error && typeof (error as any).message === "string") {
    return (error as any).message;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
};

const toPayloadSize = (payload: unknown): number | null => {
  if (payload === undefined) {
    return null;
  }
  try {
    const serialized = JSON.stringify(payload);
    return Buffer.byteLength(serialized, "utf8");
  } catch {
    return null;
  }
};

export function createPipelineLogger(context: PipelineContext) {
  const corrId = context.corrId || "unknown";
  const shouldSample = pickSample(corrId, SAMPLE_RATE);

  const emit = (args: EmitArgs): void => {
    if (!shouldSample) return;
    const payloadSize = args.payloadSize ?? toPayloadSize(args.payload);
    const event: PipelineEvent = {
      ts: new Date().toISOString(),
      svc: args.svc,
      stage: args.stage,
      corr_id: corrId,
      user_id: context.userId ?? null,
      op_id: context.opId ?? null,
      lat_ms: typeof args.latMs === "number" ? Number(args.latMs.toFixed(3)) : null,
      q_depth: typeof args.qDepth === "number" ? args.qDepth : null,
      payload_sz: typeof payloadSize === "number" ? payloadSize : null,
      err: args.err ? normalizeError(args.err) : null,
    };
    console.info(JSON.stringify(event));
  };

  const measure = <T,>(args: EmitArgs, fn: () => T): T => {
    if (!shouldSample) {
      return fn();
    }
    const start = process.hrtime.bigint();
    try {
      const result = fn();
      if (hasPromise(result)) {
        return (result
          .then((value) => {
            const latMs = Number(process.hrtime.bigint() - start) / 1_000_000;
            emit({ ...args, latMs });
            return value;
          })
          .catch((error) => {
            const latMs = Number(process.hrtime.bigint() - start) / 1_000_000;
            emit({ ...args, latMs, err: error });
            throw error;
          }) as unknown) as T;
      }
      const latMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      emit({ ...args, latMs });
      return result;
    } catch (error) {
      const latMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      emit({ ...args, latMs, err: error });
      throw error;
    }
  };

  return { emit, measure };
}

function parseSampleRate(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  if (parsed >= 1) return 1;
  return parsed;
}

function pickSample(corrId: string, sampleRate: number): boolean {
  if (sampleRate <= 0) return false;
  if (sampleRate >= 1) return true;
  if (!corrId) return Math.random() < sampleRate;
  return hashToUnitInterval(corrId) < sampleRate;
}

function hashToUnitInterval(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 2 ** 32;
}
