type ProfilerSingle = { type: "single"; value: string };
type ProfilerBestWorst = { type: "bestworst"; best: string[]; worst?: string[] };
type ProfilerTriad = { type: "triad"; picks: string[] };

export type ProfilerAnswer = ProfilerSingle | ProfilerBestWorst | ProfilerTriad;

const CANONICAL: Record<string, string> = {
  humor: "humor",
  funny: "humor",
  playful: "humor",

  reliability: "reliability",
  dependable: "reliability",
  consistent: "reliability",

  adventure: "adventure",
  spontaneous: "adventure",
  explorer: "adventure",

  ambition: "ambition",
  driven: "ambition",

  empathy: "empathy",
  kindness: "empathy",

  intellect: "intellect",
  curious: "intellect",

  honesty: "honesty",
  integrity: "honesty"
};

function toCanonical(raw: string): string | null {
  const key = raw.trim().toLowerCase();
  return CANONICAL[key] ?? null;
}

export function profilerValuesAdapter(answers: ProfilerAnswer[]): { partnerValues: string[] } {
  const bag = new Set<string>();

  for (const answer of answers) {
    if (answer.type === "single") {
      const c = toCanonical(answer.value);
      if (c) bag.add(c);
      continue;
    }

    if (answer.type === "bestworst") {
      for (const pick of answer.best) {
        const c = toCanonical(pick);
        if (c) bag.add(c);
      }
      if (answer.worst) {
        for (const w of answer.worst) {
          const c = toCanonical(w);
          if (c && bag.has(c)) {
            bag.delete(c);
          }
        }
      }
      continue;
    }

    if (answer.type === "triad") {
      for (const pick of answer.picks) {
        const c = toCanonical(pick);
        if (c) bag.add(c);
      }
    }
  }

  return { partnerValues: Array.from(bag) };
}
