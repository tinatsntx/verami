export const GENDER_IDENTITY_OPTIONS = [
  "Woman",
  "Man",
  "Non-binary",
  "Trans woman",
  "Trans man",
  "Genderqueer",
  "Genderfluid",
  "Agender",
  "Two-Spirit",
] as const;

export const SEXUAL_ORIENTATION_OPTIONS = [
  "Straight",
  "Gay",
  "Lesbian",
  "Bisexual",
  "Pansexual",
  "Queer",
  "Asexual",
  "Demisexual",
  "Questioning",
] as const;

export const RELATIONSHIP_STYLE_OPTIONS = [
  "Monogamous",
  "Non-monogamous",
  "Polyamorous",
  "Open relationship",
  "Monogamish",
  "Don't know yet",
] as const;

export type IdentityOption =
  | (typeof GENDER_IDENTITY_OPTIONS)[number]
  | (typeof SEXUAL_ORIENTATION_OPTIONS)[number]
  | (typeof RELATIONSHIP_STYLE_OPTIONS)[number];
