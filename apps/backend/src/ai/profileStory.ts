import type { IntakeSubmitInput } from "../schemas/intake";

export interface ProfileStoryInput {
  intake: IntakeSubmitInput;
}

export interface ProfileStory {
  summary: string;
  tagline?: string;
}

export type GenerateProfileStory = (input: ProfileStoryInput) => Promise<ProfileStory>;

export const generateProfileStoryStub: GenerateProfileStory = async ({ intake }) => {
  const intent = intake.basics.relationshipIntent;
  const goal =
    intent === "long_term" ? "find a long-term partner" : intent === "casual" ? "keep things casual" : "explore what feels right";
  const city = intake.location.city;
  const vibe =
    (intake.preferences.values && intake.preferences.values.slice(0, 2).join(", ")) ||
    (intake.preferences.interests && intake.preferences.interests.slice(0, 2).join(", ")) ||
    "values-first";
  const budget = intake.location.availability?.budget || "any";

  return {
    summary: `You want to ${goal} around ${city}, with a ${vibe} vibe. We’ll respect your budget (${budget}) and availability while proposing matches and plans that fit.`,
    tagline: "Clear intentions, curated matches."
  };
};
