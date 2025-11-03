import fs from "fs";
import path from "path";

export type FeedbackEvent = {
  userId: string;
  candId: string;
  event: "like" | "skip" | "reply";
  ts: number;
};

export interface TrainerOptions {
  intervalMs?: number;
  checkpointPath?: string;
  positiveRate?: number;
  replyBonusRate?: number;
  negativeRate?: number;
  regularization?: number;
  clamp?: number;
}

interface CheckpointPayload {
  version: number;
  updatedAt: number;
  userBias: Record<string, number>;
  candBias: Record<string, number>;
  pairMargins: Array<{ userId: string; candId: string; value: number }>;
}

const DEFAULT_INTERVAL_MS = Number(process.env.RECIPROCAL_MATCHER_BPR_INTERVAL_MS ?? 4000);
const DEFAULT_CHECKPOINT_PATH = process.env.RECIPROCAL_MATCHER_BPR_PATH ?? path.join(process.cwd(), "data", "reciprocal-matcher", "bpr.ckpt.json");
const CHECKPOINT_VERSION = 1;

export class BPRTrainer {
  private readonly events: FeedbackEvent[] = [];
  private readonly userBias = new Map<string, number>();
  private readonly candBias = new Map<string, number>();
  private readonly pairMargin = new Map<string, Map<string, number>>();
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;

  private intervalMs: number;
  private checkpointPath: string;
  private positiveRate: number;
  private replyBonusRate: number;
  private negativeRate: number;
  private regularization: number;
  private clamp: number;

  constructor(options?: TrainerOptions) {
    this.intervalMs = options?.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.checkpointPath = options?.checkpointPath ?? DEFAULT_CHECKPOINT_PATH;
    this.positiveRate = options?.positiveRate ?? 0.02;
    this.replyBonusRate = options?.replyBonusRate ?? 0.024;
    this.negativeRate = options?.negativeRate ?? 0.015;
    this.regularization = options?.regularization ?? 0.001;
    this.clamp = options?.clamp ?? 0.5;
    this.loadCheckpoint();
  }

  record(event: FeedbackEvent): void {
    if (!event.userId || !event.candId) return;
    const ts = typeof event.ts === "number" && Number.isFinite(event.ts) ? event.ts : Date.now();
    this.events.push({ ...event, ts });
  }

  getAdjustment(userId: string | null | undefined, candId: string | null | undefined): number {
    if (!userId || !candId) return 0;
    const userDelta = this.userBias.get(userId) ?? 0;
    const candDelta = this.candBias.get(candId) ?? 0;
    const pairDelta = this.pairMargin.get(userId)?.get(candId) ?? 0;
    return userDelta + candDelta + pairDelta;
  }

  start(): void {
    if (this.timer || this.intervalMs <= 0) return;
    this.timer = setInterval(() => {
      try {
        this.flush();
      } catch (error) {
        if (process.env.NODE_ENV !== "test") {
          console.error("[BPRTrainer] flush failed", error);
        }
      }
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  flush(): void {
    if (!this.events.length) {
      if (this.dirty) {
        this.persist();
      }
      return;
    }
    const batch = this.events.splice(0, this.events.length);
    for (const event of batch) {
      this.applyEvent(event);
    }
    this.dirty = true;
    this.persist();
  }

  resetState(): void {
    this.events.length = 0;
    this.userBias.clear();
    this.candBias.clear();
    this.pairMargin.clear();
    this.dirty = false;
  }

  configure(options: TrainerOptions): void {
    if (typeof options.intervalMs === "number") {
      this.intervalMs = options.intervalMs;
      if (this.timer) {
        this.stop();
        this.start();
      }
    }
    if (typeof options.checkpointPath === "string") {
      this.checkpointPath = options.checkpointPath;
      this.loadCheckpoint();
    }
    if (typeof options.positiveRate === "number") {
      this.positiveRate = options.positiveRate;
    }
    if (typeof options.replyBonusRate === "number") {
      this.replyBonusRate = options.replyBonusRate;
    }
    if (typeof options.negativeRate === "number") {
      this.negativeRate = options.negativeRate;
    }
    if (typeof options.regularization === "number") {
      this.regularization = options.regularization;
    }
    if (typeof options.clamp === "number") {
      this.clamp = Math.max(0.1, options.clamp);
    }
  }

  private applyEvent(event: FeedbackEvent): void {
    const direction = event.event === "skip" ? -1 : 1;
    const rate = event.event === "reply" ? this.replyBonusRate : event.event === "like" ? this.positiveRate : this.negativeRate;

    this.updateBias(this.userBias, event.userId, direction, rate);
    this.updateBias(this.candBias, event.candId, direction, rate * 0.9);

    const userSlice = this.getUserPairSlice(event.userId);
    const current = userSlice.get(event.candId) ?? 0;
    const next = this.applyStep(current, direction, rate * 1.1);
    userSlice.set(event.candId, next);
  }

  private updateBias(map: Map<string, number>, key: string, direction: number, rate: number): void {
    const current = map.get(key) ?? 0;
    const updated = this.applyStep(current, direction, rate);
    map.set(key, updated);
  }

  private applyStep(value: number, direction: number, rate: number): number {
    const regTerm = value * this.regularization;
    const next = value + rate * direction - regTerm;
    return clampValue(next, this.clamp);
  }

  private getUserPairSlice(userId: string): Map<string, number> {
    let slice = this.pairMargin.get(userId);
    if (!slice) {
      slice = new Map();
      this.pairMargin.set(userId, slice);
    }
    return slice;
  }

  private persist(): void {
    if (!this.checkpointPath) {
      this.dirty = false;
      return;
    }
    const payload: CheckpointPayload = {
      version: CHECKPOINT_VERSION,
      updatedAt: Date.now(),
      userBias: Object.fromEntries(this.userBias.entries()),
      candBias: Object.fromEntries(this.candBias.entries()),
      pairMargins: Array.from(this.pairMargin.entries()).flatMap(([userId, map]) =>
        Array.from(map.entries()).map(([candId, value]) => ({ userId, candId, value }))
      )
    };

    const dir = path.dirname(this.checkpointPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.checkpointPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), "utf8");
    fs.renameSync(tmpPath, this.checkpointPath);
    this.dirty = false;
  }

  private loadCheckpoint(): void {
    if (!this.checkpointPath) return;
    try {
      const raw = fs.readFileSync(this.checkpointPath, "utf8");
      const payload = JSON.parse(raw) as CheckpointPayload;
      if (!payload || payload.version !== CHECKPOINT_VERSION) {
        return;
      }
      this.userBias.clear();
      Object.entries(payload.userBias ?? {}).forEach(([key, value]) => {
        if (typeof value === "number" && Number.isFinite(value)) {
          this.userBias.set(key, clampValue(value, this.clamp));
        }
      });
      this.candBias.clear();
      Object.entries(payload.candBias ?? {}).forEach(([key, value]) => {
        if (typeof value === "number" && Number.isFinite(value)) {
          this.candBias.set(key, clampValue(value, this.clamp));
        }
      });
      this.pairMargin.clear();
      (payload.pairMargins ?? []).forEach((entry) => {
        if (!entry || typeof entry.userId !== "string" || typeof entry.candId !== "string") {
          return;
        }
        const slice = this.getUserPairSlice(entry.userId);
        if (typeof entry.value === "number" && Number.isFinite(entry.value)) {
          slice.set(entry.candId, clampValue(entry.value, this.clamp));
        }
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }
}

function clampValue(value: number, clamp: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value > clamp) return +clamp.toFixed(5);
  if (value < -clamp) return -Number(clamp.toFixed(5));
  return Number(value.toFixed(5));
}

let globalTrainer = new BPRTrainer();
if (process.env.RECIPROCAL_MATCHER_BPR_AUTO_START !== "0") {
  globalTrainer.start();
}

export function recordFeedback(event: FeedbackEvent): void {
  globalTrainer.record(event);
}

export function getAdjustmentDelta(userId: string | null | undefined, candId: string | null | undefined): number {
  return globalTrainer.getAdjustment(userId ?? null, candId ?? null);
}

export function __resetTrainerForTests(options?: TrainerOptions & { autoStart?: boolean }): BPRTrainer {
  globalTrainer.stop();
  globalTrainer = new BPRTrainer(options);
  if (options?.autoStart !== false) {
    globalTrainer.start();
  }
  return globalTrainer;
}

export function __getTrainerForTests(): BPRTrainer {
  return globalTrainer;
}

