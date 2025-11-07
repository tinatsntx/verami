type RequestRecord = {
  statusCode: number;
  timestamp: number;
};

export class SLOMonitor {
  private readonly windowMs: number;
  private readonly target: number;
  private records: RequestRecord[] = [];

  constructor(target = 0.995, windowMs = 5 * 60 * 1000) {
    this.target = target;
    this.windowMs = windowMs;
  }

  record(statusCode: number) {
    const now = Date.now();
    this.records.push({ statusCode, timestamp: now });
    this.records = this.records.filter((record) => now - record.timestamp <= this.windowMs);
  }

  get errorRate() {
    if (!this.records.length) return 0;
    const errors = this.records.filter((record) => record.statusCode >= 500).length;
    return errors / this.records.length;
  }

  get errorBudgetRemaining() {
    const allowedErrorRate = 1 - this.target;
    return Math.max(0, allowedErrorRate - this.errorRate);
  }

  shouldAlert() {
    return this.errorBudgetRemaining === 0;
  }
}
