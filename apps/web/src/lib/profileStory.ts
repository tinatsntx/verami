import type { IntakeDraft } from "../schemas/intake";

export interface ProfileStoryInput {
  intake: IntakeDraft;
}

export interface ProfileStory {
  summary: string;
  tagline?: string;
}

export type GenerateProfileStory = (input: ProfileStoryInput) => Promise<ProfileStory>;

// Stubbed profile story generator; replace with LLM call later.
export const generateProfileStoryStub: GenerateProfileStory = async ({ intake }) => {
  const goal =
    intake.basics.relationshipIntent === "long_term"
      ? "find a long-term partner"
      : intake.basics.relationshipIntent === "casual"
        ? "enjoy something casual"
        : "explore what feels right";
  const city = intake.location.city || "your area";
  const vibe = (intake.preferences.values ?? []).slice(0, 2).join(", ") || "values-first";
  const budget = intake.location.availability?.budget || "any";

  return {
    summary: `You’re looking to ${goal} around ${city}, with a ${vibe} vibe. We’ll keep plans and matches within your budget (${budget}) and respect your availability and boundaries.`,
    tagline: "Clear intentions, curated matches."
  };
};
