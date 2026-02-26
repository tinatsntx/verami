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

export * from "./schemas";
export * from "./config/payments";
export * from "./payments/providers";
export * from "./prompts/identityVerificationCopy";
export * from "./facecheck";
export * from "./chemistry";
