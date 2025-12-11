import type { CompatibilityLabel, VeramiIntake } from "./matching";
import { computeCompatibilityScore } from "./matching";

type SanityCase = {
  name: string;
  a: VeramiIntake;
  b: VeramiIntake;
  expectedLabel: CompatibilityLabel;
  reason: string;
};

const CASES: SanityCase[] = [
  {
    name: "Hard blocker: serious vs casual",
    a: {
      userId: "A1",
      relationshipGoal12Months: ["A long-term, committed relationship"],
      partnerValues: ["honesty"],
      paceOfDating: "Steady — I'm happy to meet fairly soon and see",
      emotionalAvailability: 4,
    },
    b: {
      userId: "B1",
      relationshipGoal12Months: ["Casual dating only"],
      partnerValues: ["adventure"],
      paceOfDating: "Fast — I'd rather meet quickly and decide",
      emotionalAvailability: 3,
    },
    expectedLabel: "blocked",
    reason: "Goals conflict: serious vs casual triggers hard blocker",
  },
  {
    name: "High alignment: shared values, same pace",
    a: {
      userId: "A2",
      relationshipGoal12Months: ["Committed relationship"],
      partnerValues: ["honesty", "kindness", "humor", "reliability"],
      paceOfDating: "Steady — I'm happy to meet fairly soon and see",
      emotionalAvailability: 5,
    },
    b: {
      userId: "B2",
      relationshipGoal12Months: ["Long-term partnership"],
      partnerValues: ["honesty", "kindness", "humor", "reliability"],
      paceOfDating: "Steady — I'm happy to meet fairly soon and see",
      emotionalAvailability: 5,
    },
    expectedLabel: "great",
    reason: "Strong goal alignment, 4 shared values, identical pace, high readiness",
  },
  {
    name: "Good alignment: shared values and slow pace",
    a: {
      userId: "A3",
      relationshipGoal12Months: ["Serious relationship"],
      partnerValues: ["empathy", "honesty"],
      paceOfDating: "Slowly — I like to message a bit, then meet",
      emotionalAvailability: 4,
    },
    b: {
      userId: "B3",
      relationshipGoal12Months: ["Serious relationship"],
      partnerValues: ["empathy", "honesty", "adventure"],
      paceOfDating: "Slowly — I like to message a bit, then meet",
      emotionalAvailability: 3,
    },
    expectedLabel: "good",
    reason: "Both serious, 2+ shared values, similar pace, small readiness gap",
  },
  {
    name: "Mixed: pace mismatch and few shared values",
    a: {
      userId: "A4",
      relationshipGoal12Months: ["Committed relationship"],
      partnerValues: ["reliability"],
      paceOfDating: "Fast — I'd rather meet quickly and decide",
      emotionalAvailability: 4,
    },
    b: {
      userId: "B4",
      relationshipGoal12Months: ["Committed relationship"],
      partnerValues: ["adventure"],
      paceOfDating: "Slowly — I like to message a bit, then meet",
      emotionalAvailability: 3,
    },
    expectedLabel: "mixed",
    reason: "Serious goals but conflicting pace and no shared values",
  },
  {
    name: "Mixed: readiness gap with limited value overlap",
    a: {
      userId: "A5",
      relationshipGoal12Months: ["Long-term partnership"],
      partnerValues: ["growth"],
      paceOfDating: "Fast — I'd rather meet quickly and decide",
      emotionalAvailability: 5,
    },
    b: {
      userId: "B5",
      relationshipGoal12Months: ["Long-term partnership"],
      partnerValues: ["growth", "adventure"],
      paceOfDating: "Fast — I'd rather meet quickly and decide",
      emotionalAvailability: 2,
    },
    expectedLabel: "mixed",
    reason: "Shared goal and some values but big readiness gap",
  },
  {
    name: "Blocked: many dealbreakers vs few",
    a: {
      userId: "A6",
      relationshipGoal12Months: ["Serious relationship"],
      dealbreakers: [
        "Doesn't want the same level of commitment I do",
        "Very different values around money",
        "Very different views on politics or social issues",
        "Not emotionally self-aware / unwilling to work on themselves",
        "Poor communication or conflict style",
      ],
      partnerValues: ["reliability", "honesty"],
      emotionalAvailability: 4,
    },
    b: {
      userId: "B6",
      relationshipGoal12Months: ["Serious relationship"],
      dealbreakers: ["Very different values around money"],
      partnerValues: ["reliability"],
      emotionalAvailability: 4,
    },
    expectedLabel: "blocked",
    reason: "One side has many hard dealbreakers while the other has very few",
  },
  {
    name: "Good: casual alignment with shared interests",
    a: {
      userId: "A7",
      relationshipGoal12Months: ["Casual dating only"],
      partnerValues: ["adventure", "humor", "intellect"],
      paceOfDating: "Steady — I'm happy to meet fairly soon and see",
      emotionalAvailability: 4,
    },
    b: {
      userId: "B7",
      relationshipGoal12Months: ["Let's see where it goes"],
      partnerValues: ["adventure", "humor", "intellect", "empathy"],
      paceOfDating: "Steady — I'm happy to meet fairly soon and see",
      emotionalAvailability: 4,
    },
    expectedLabel: "good",
    reason: "Both casual/exploring with overlapping values and pace",
  },
  {
    name: "Mixed: sparse data on one side",
    a: {
      userId: "A8",
      relationshipGoal12Months: ["Committed relationship"],
      partnerValues: [],
      paceOfDating: "Steady — I'm happy to meet fairly soon and see",
      emotionalAvailability: 4,
    },
    b: {
      userId: "B8",
      relationshipGoal12Months: ["Committed relationship"],
      partnerValues: ["reliability"],
      paceOfDating: "Steady — I'm happy to meet fairly soon and see",
      emotionalAvailability: 4,
    },
    expectedLabel: "mixed",
    reason: "Goals align but one profile is sparse on values",
  },
  {
    name: "Mixed: minimal fields",
    a: {
      userId: "A9",
      relationshipGoal12Months: ["Committed relationship"],
    },
    b: {
      userId: "B9",
      relationshipGoal12Months: ["Committed relationship"],
    },
    expectedLabel: "mixed",
    reason: "Serious goals but little additional info",
  },
  {
    name: "Poor: goals unclear vs serious",
    a: {
      userId: "A10",
      relationshipGoal12Months: ["I'm honestly not sure yet"],
      partnerValues: [],
      paceOfDating: "Fast — I'd rather meet quickly and decide",
      emotionalAvailability: 2,
    },
    b: {
      userId: "B10",
      relationshipGoal12Months: ["Committed relationship"],
      partnerValues: [],
      paceOfDating: "Slowly — I like to message a bit, then meet",
      emotionalAvailability: 3,
    },
    expectedLabel: "poor",
    reason: "Unclear goals, pace mismatch, low readiness",
  },
  {
    name: "Great: identical moderate profiles",
    a: {
      userId: "A11",
      relationshipGoal12Months: ["Long-term partnership"],
      partnerValues: ["honesty", "reliability", "empathy", "humor"],
      paceOfDating: "Slowly — I like to message a bit, then meet",
      emotionalAvailability: 4,
    },
    b: {
      userId: "B11",
      relationshipGoal12Months: ["Long-term partnership"],
      partnerValues: ["honesty", "reliability", "empathy", "humor"],
      paceOfDating: "Slowly — I like to message a bit, then meet",
      emotionalAvailability: 4,
    },
    expectedLabel: "great",
    reason: "Identical profiles should score at the top end",
  },
  {
    name: "Good: serious alignment with small value overlap",
    a: {
      userId: "A12",
      relationshipGoal12Months: ["Serious relationship"],
      partnerValues: ["ambition", "honesty"],
      paceOfDating: "Fast — I'd rather meet quickly and decide",
      emotionalAvailability: 3,
    },
    b: {
      userId: "B12",
      relationshipGoal12Months: ["Serious relationship"],
      partnerValues: ["ambition", "curiosity"],
      paceOfDating: "Fast — I'd rather meet quickly and decide",
      emotionalAvailability: 4,
    },
    expectedLabel: "good",
    reason: "Serious goals, 1 shared value, aligned pace, moderate readiness",
  },
];

function run() {
  let passed = 0;
  const results = CASES.map((entry) => {
    const score = computeCompatibilityScore(entry.a, entry.b);
    const ok = score.label === entry.expectedLabel;
    if (ok) passed += 1;
    return { name: entry.name, expected: entry.expectedLabel, got: score.label, ok, reason: entry.reason };
  });

  results.forEach((r) => {
    const marker = r.ok ? "[OK]" : "[X]";
    // eslint-disable-next-line no-console
    console.log(`${marker} ${r.name} — expected: ${r.expected}, got: ${r.got} (${r.reason})`);
  });

  // eslint-disable-next-line no-console
  console.log(`\n${passed}/${CASES.length} cases passed`);
}

if (require.main === module) {
  run();
}
