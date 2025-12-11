import { buildSubmitPayload, type IntakeDraft } from "../schemas/intake";
import { postJSON } from "./http";
import type { ProfileStory } from "../lib/profileStory";

export async function fetchProfileStory(draft: IntakeDraft): Promise<ProfileStory> {
  const payload = buildSubmitPayload(draft);
  const response = await postJSON<ProfileStory>("/v1/intake/profile-story", payload);
  return response;
}
