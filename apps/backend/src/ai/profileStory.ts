import type { IntakeSubmitInput } from "../schemas/intake";
import { PROFILE_STORY_PROMPT } from "./intakePrompts";
import { openai, shouldUseStub } from "./openai";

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

export const generateProfileStory: GenerateProfileStory = async ({ intake }) => {
  if (shouldUseStub) {
    return generateProfileStoryStub({ intake });
  }

  const model =
    process.env.OPENAI_PROFILE_MODEL?.trim() ||
    process.env.OPENAI_MODEL?.trim() ||
    process.env.OPENAI_COMPAT_MODEL?.trim() ||
    "gpt-5.1";

  try {
    const resp = await openai.chat.completions.create({
      model,
      temperature: 0.3,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: PROFILE_STORY_PROMPT },
        { role: "user", content: JSON.stringify(intake, null, 2) }
      ]
    });
    const content = resp.choices[0]?.message?.content?.trim();
    if (!content) {
      return generateProfileStoryStub({ intake });
    }
    const parsed = JSON.parse(content) as Partial<ProfileStory>;
    if (parsed.summary) {
      return {
        summary: parsed.summary,
        tagline: parsed.tagline
      };
    }
    return generateProfileStoryStub({ intake });
  } catch (error) {
    return generateProfileStoryStub({ intake });
  }
};
