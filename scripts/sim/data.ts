/* Synthetic data generator for users & candidates */
export type Latent =
  | "tempo"
  | "date_style"
  | "communication_cadence"
  | "conflict_style"
  | "planning_preference"
  | "stability_vs_excitement"
  | "chronotype"
  | "social_energy";

export type TraitsRec = Record<string, { value: any; confidence: number }>;

export type Candidate = {
  id: string;
  profileText: string;
  metadata: {
    distanceMiles: number;
    smoking: "no" | "yes" | "sometimes";
    tags: string[];
    ethnicity?: string[];
    height_cm?: number;
  };
  latent?: Partial<Record<Latent, any>>;
};

export type UserHidden = {
  id: string;
  true: Partial<Record<Latent | "distance_flex" | "smoking", any>>;
  intake: Record<string, any>;
};

function rand(a: number, b: number) {
  return a + Math.random() * (b - a);
}
function pick<T>(arr: T[]) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function band(d: number) {
  if (d < 5) return "dist:0-5";
  if (d < 15) return "dist:5-15";
  if (d < 30) return "dist:15-30";
  return "dist:30+";
}

export function makeCandidates(n = 200): Candidate[] {
  const tags = ["A", "B", "C", "D", "E"];
  const sm = ["no", "yes", "sometimes"] as const;
  const ds = ["lowkey", "activity", "dinner"] as const;
  const tempo = ["active", "social", "cozy"] as const;
  const chrono = ["early", "mixed", "late"] as const;
  const energy = ["intro_lean", "ambivert", "extro_lean"] as const;

  return Array.from({ length: n }, (_, i) => {
    const distanceMiles = Math.round(rand(1, 40));
    const t = pick(tags);
    const s = pick(sm);
    const cand: Candidate = {
      id: `cand_${i}`,
      profileText: `I enjoy ${pick(["hiking", "cafes", "music", "volleyball", "museum"])} and ${pick([
        "weekend trips",
        "quiet nights",
        "live shows"
      ])}.`,
      metadata: { distanceMiles, smoking: s, tags: [t, band(distanceMiles)] },
      latent: {
        date_style: pick([...ds]),
        tempo: pick([...tempo]),
        chronotype: pick([...chrono]),
        social_energy: pick([...energy]),
        communication_cadence: pick(["daily", "few_week", "weekend"]),
        conflict_style: pick(["talk_it_out", "cool_off", "avoidant"]),
        planning_preference: [0.2, 0.5, 0.8][Math.floor(Math.random() * 3)],
        stability_vs_excitement: [0.25, 0.5, 0.75][Math.floor(Math.random() * 3)]
      }
    };
    return cand;
  });
}

export function makeUsers(m = 10): UserHidden[] {
  return Array.from({ length: m }, (_, i) => {
    const dist = [10, 15, 20, 25][Math.floor(Math.random() * 4)];
    const sm = pick(["no", "any"]);
    const uh: UserHidden = {
      id: `u_${i}`,
      true: {
        distance_flex: dist,
        smoking: sm,
        date_style: pick(["lowkey", "activity", "dinner"]),
        tempo: pick(["active", "social", "cozy"]),
        chronotype: pick(["early", "mixed", "late"]),
        social_energy: pick(["intro_lean", "ambivert", "extro_lean"]),
        communication_cadence: pick(["daily", "few_week", "weekend"]),
        conflict_style: pick(["talk_it_out", "cool_off", "avoidant"]),
        planning_preference: [0.2, 0.5, 0.8][Math.floor(Math.random() * 3)],
        stability_vs_excitement: [0.25, 0.5, 0.75][Math.floor(Math.random() * 3)]
      },
      intake: {
        distance_flex: dist,
        smoking: sm === "no" ? "no" : "any",
        relationship_intent: "serious"
      }
    };
    return uh;
  });
}

/* Ground-truth relevance used to score NDCG: graded 0..3 */
export function truthRelevance(user: UserHidden, cand: Candidate): number {
  let score = 0;

  const dOK = cand.metadata.distanceMiles <= Number(user.true.distance_flex ?? 15) * 1.5;
  if (dOK) score += 1;

  const sOK = user.true.smoking === "any" || cand.metadata.smoking === "no";
  if (sOK) score += 0.5;

  const latentMatches: Array<[keyof Candidate["latent"], number]> = [
    ["tempo", 0.7],
    ["date_style", 0.7],
    ["chronotype", 0.4],
    ["social_energy", 0.4],
    ["communication_cadence", 0.4],
    ["conflict_style", 0.4]
  ];
  for (const [k, w] of latentMatches) {
    if (cand.latent?.[k] && user.true[k] && cand.latent[k] === user.true[k]) score += w;
  }

  return Math.max(0, Math.min(3, score));
}
