export type ValuesMap = Record<string, any>;
export type Preferences = {
  age_min?: number;
  age_max?: number;
  max_distance_km?: number;
  dealbreakers?: string[];
};
export type Candidate = {
  id: string;
  name: string;
  age: number;
  overlap: string[];
  blurb: string;
};

export const TRIAL_DAYS = 7;

export * from "./schemas";
