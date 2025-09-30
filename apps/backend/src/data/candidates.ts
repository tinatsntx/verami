export type Candidate = {
  id: string;
  name: string;
  age: number;
  distance_km: number;
  lifestyle: {
    smoking: "yes" | "no" | "sometimes" | "null";
    drinking: "yes" | "no" | "sometimes" | "null";
  };
  tags?: string[];
};

export const CANDIDATES: Candidate[] = [
  { id: "c1", name: "Alex", age: 49, distance_km: 12, lifestyle: { smoking: "no", drinking: "sometimes" }, tags: ["hiking", "art"] },
  { id: "c2", name: "Jordan", age: 54, distance_km: 18, lifestyle: { smoking: "no", drinking: "no" }, tags: ["coffee", "volunteer"] },
  { id: "c3", name: "Riley", age: 46, distance_km: 8, lifestyle: { smoking: "no", drinking: "sometimes" }, tags: ["parks", "film"] },
  { id: "c4", name: "Casey", age: 58, distance_km: 27, lifestyle: { smoking: "no", drinking: "sometimes" }, tags: ["books", "travel"] },
  { id: "c5", name: "Morgan", age: 52, distance_km: 34, lifestyle: { smoking: "no", drinking: "yes" }, tags: ["live music", "foodie"] },
];
