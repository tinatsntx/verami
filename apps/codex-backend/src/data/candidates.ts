export type Candidate = {
  id: string;
  name: string;
  age: number;
  distance_km: number;
  lifestyle: {
    smoking: "yes" | "no" | "sometimes";
    drinking: "yes" | "no" | "sometimes";
  };
  tags: string[];
};

const DEV_NAMES = [
  "Alex",
  "Jordan",
  "Riley",
  "Casey",
  "Morgan",
  "Taylor",
  "Avery",
  "Jamie",
  "Drew",
  "Rowan",
  "Hayden",
  "Quinn",
  "Parker",
  "Emerson",
  "Harper",
  "Reese",
  "Skyler",
  "Dakota",
  "Blake",
  "Sage",
  "Phoenix",
  "River",
  "Sloane",
  "Marley",
  "Kendall",
  "Monroe",
  "Ellis",
  "Cassidy",
  "Lennon",
  "Rory",
  "Tatum",
  "Finley",
  "Hollis",
  "Remy",
  "London",
  "Anderson",
  "Bellamy",
  "Fallon",
  "Greer",
  "Harlow",
  "Indigo",
  "Jasper",
  "Kayden",
  "Linden",
  "Nico",
  "Oakley",
  "Paxton",
  "Rowley"
] as const;

const DEV_AGES = [32, 35, 37, 39, 41, 43, 45, 47, 49, 51, 53, 55] as const;
const DEV_DISTANCES = [4, 6, 8, 10, 12, 15, 18, 21, 24, 27, 30, 34] as const;

const DEV_LIFESTYLE: Candidate["lifestyle"][] = [
  { smoking: "no", drinking: "sometimes" },
  { smoking: "no", drinking: "no" },
  { smoking: "sometimes", drinking: "sometimes" },
  { smoking: "no", drinking: "yes" },
  { smoking: "yes", drinking: "no" },
  { smoking: "sometimes", drinking: "yes" }
];

const DEV_TAG_SETS: readonly string[][] = [
  ["hiking", "art"],
  ["coffee", "volunteer"],
  ["parks", "film"],
  ["books", "travel"],
  ["live music", "foodie"],
  ["yoga", "wellness"],
  ["games", "tech"],
  ["dance", "brunch"],
  ["photography", "outdoors"],
  ["wine", "cooking"],
  ["startups", "podcasts"],
  ["theater", "museum"],
  ["running", "triathlons"],
  ["baking", "board games"],
  ["gardening", "supper clubs"],
  ["surfing", "travel"],
  ["cycling", "art walks"],
  ["pilates", "farmers market"]
];

export const CANDIDATES: Candidate[] = DEV_NAMES.map((name, index) => {
  const age = DEV_AGES[index % DEV_AGES.length] + Math.floor(index / DEV_AGES.length);
  const baseDistance = DEV_DISTANCES[index % DEV_DISTANCES.length];
  const lifestyle = DEV_LIFESTYLE[index % DEV_LIFESTYLE.length];
  const tags = [...DEV_TAG_SETS[index % DEV_TAG_SETS.length]];

  if (index % 5 === 0) {
    tags.push("dogs");
  } else if (index % 5 === 1) {
    tags.push("cats");
  }
  if (index % 7 === 0) {
    tags.push("fitness");
  } else if (index % 7 === 3) {
    tags.push("cooking");
  }
  if (index % 9 === 2) {
    tags.push("travel");
  }

  return {
    id: `seed-${index + 1}`,
    name,
    age,
    distance_km: baseDistance + (index % 4 === 0 ? 0 : index % 4 === 1 ? 2 : index % 4 === 2 ? 5 : -1),
    lifestyle,
    tags
  };
});
