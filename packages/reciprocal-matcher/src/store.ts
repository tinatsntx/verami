import fs from "fs";
import path from "path";
import { CandidateInput } from "./retrieval";

export type Snapshot = {
  updatedAt: number;
  candidates: CandidateInput[];
};

export class ReciprocalMemoryStore {
  private readonly candidates = new Map<string, CandidateInput>();

  add(candidate: CandidateInput): void {
    this.candidates.set(candidate.id, candidate);
  }

  get(id: string): CandidateInput | undefined {
    return this.candidates.get(id);
  }

  values(): CandidateInput[] {
    return Array.from(this.candidates.values());
  }

  size(): number {
    return this.candidates.size;
  }

  toJSON(): Snapshot {
    return {
      updatedAt: Date.now(),
      candidates: this.values()
    };
  }

  saveToFile(filePath: string): void {
    const snapshot = this.toJSON();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), "utf8");
  }

  static fromFile(filePath: string): ReciprocalMemoryStore {
    const store = new ReciprocalMemoryStore();
    try {
      const raw = fs.readFileSync(filePath, "utf8");
      const data = JSON.parse(raw) as Snapshot;
      (data.candidates ?? []).forEach((candidate) => {
        if (candidate && candidate.id) {
          store.add(candidate);
        }
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
    return store;
  }
}
